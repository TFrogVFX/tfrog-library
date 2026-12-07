#!/usr/bin/env python3
"""Library (tfrog) - AI search worker (SigLIP 2).

The panel starts this script with a Python that has torch + transformers + pillow
(by default the Scene Scout environment of AMVerge, which already has SigLIP 2 downloaded)
and talks to it with one JSON line per request on stdin / one JSON line per reply on stdout.

  {"id":1,"cmd":"load","model":"google/siglip2-so400m-patch16-naflex","allowDownload":false}
  {"id":2,"cmd":"known","index":"<cache dir>/ai"}             -> {"items":{"<ck>":"<sig>",...}}
  {"id":3,"cmd":"embed","index":"...","items":[{"ck","sig","images":[thumb],"strip":{"path","n"}}]}
  {"id":4,"cmd":"prune","index":"...","keep":["<ck>",...]}
  {"id":5,"cmd":"save","index":"..."}
  {"id":6,"cmd":"search","indexes":["...",...],"text":"girl crying in the rain","limit":500}
                                                               -> {"hits":[[indexNo,"<ck>",score],...]}
Every reply carries the request id and "ok". One index per library folder: index.json + vectors.f16.
"""
import json
import os
import sys
import time

OUT = sys.stdout
sys.stdout = sys.stderr  # stray prints from libraries must not break the protocol

os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

FAKE = os.environ.get("TFROG_AI_FAKE") == "1"  # tests without torch: colour-based fake embeddings
FAKE_DIM = 16

STATE = {"model": None, "proc": None, "device": "cpu", "dtype": None, "model_id": None, "dim": None}
INDEXES = {}


def send(obj):
    OUT.write(json.dumps(obj, ensure_ascii=True) + "\n")
    OUT.flush()


def log(msg):
    sys.stderr.write("[tfrog-ai] " + str(msg) + "\n")
    sys.stderr.flush()


# ---------------------------------------------------------------- model

def _features(out):
    import torch
    if torch.is_tensor(out):
        return out
    for key in ("pooler_output", "image_embeds", "text_embeds"):
        val = getattr(out, key, None)
        if val is not None:
            return val
    return out[0]


def _fake_image(im):
    small = np.asarray(im.convert("RGB").resize((4, 4)), dtype=np.float32).reshape(-1, 3).mean(0)
    v = np.zeros(FAKE_DIM, np.float32)
    v[:3] = small / 255.0
    v[3] = 0.05
    return v / (np.linalg.norm(v) + 1e-9)


def _fake_text(text):
    v = np.zeros(FAKE_DIM, np.float32)
    for i, word in enumerate(("red", "green", "blue")):
        if word in text.lower():
            v[i] = 1.0
    v[3] = 0.05
    return v / (np.linalg.norm(v) + 1e-9)


def load_model(model_id, allow_download):
    if STATE["model_id"] == model_id and (STATE["model"] is not None or FAKE):
        return info()
    if FAKE:
        STATE.update(model_id=model_id, dim=FAKE_DIM, device="fake")
        return info()
    import torch
    from transformers import AutoModel, AutoProcessor

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    def _load(local_only):
        proc = AutoProcessor.from_pretrained(model_id, local_files_only=local_only)
        try:
            model = AutoModel.from_pretrained(model_id, local_files_only=local_only, torch_dtype=dtype)
        except TypeError:
            model = AutoModel.from_pretrained(model_id, local_files_only=local_only)
        return proc, model

    t0 = time.time()
    try:
        proc, model = _load(True)
    except Exception as exc:  # noqa: BLE001
        if not allow_download:
            raise RuntimeError(
                "The SigLIP 2 model isn't downloaded yet (%s). Use Scene Scout in AMVerge once, "
                "or allow the model download in the panel settings." % str(exc).splitlines()[0][:160])
        log("downloading %s ..." % model_id)
        proc, model = _load(False)
    model = model.to(device=device, dtype=dtype).eval()
    STATE.update(model=model, proc=proc, device=device, dtype=dtype, model_id=model_id)
    STATE["dim"] = int(text_vectors(["test"]).shape[1])
    log("loaded %s on %s in %.1fs" % (model_id, device, time.time() - t0))
    return info()


def info():
    gpu = ""
    if STATE["device"] == "cuda":
        import torch
        gpu = torch.cuda.get_device_name(0)
    return {"device": STATE["device"], "gpu": gpu, "model": STATE["model_id"], "dim": STATE["dim"]}


def image_vectors(images):
    if FAKE:
        return np.stack([_fake_image(im) for im in images]).astype(np.float32)
    import torch
    proc, model = STATE["proc"], STATE["model"]
    batch = 32 if STATE["device"] == "cuda" else 8
    outs = []
    for i in range(0, len(images), batch):
        inputs = proc(images=images[i:i + batch], return_tensors="pt")
        inputs = {k: (v.to(STATE["device"], dtype=STATE["dtype"]) if v.is_floating_point() else v.to(STATE["device"]))
                  for k, v in inputs.items()}
        with torch.inference_mode():
            f = _features(model.get_image_features(**inputs))
        outs.append(torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy())
    return np.concatenate(outs).astype(np.float32)


def text_vectors(texts):
    if FAKE:
        return np.stack([_fake_text(t) for t in texts]).astype(np.float32)
    import torch
    proc, model = STATE["proc"], STATE["model"]
    inputs = proc(text=[t.lower() for t in texts], return_tensors="pt", padding="max_length", max_length=64, truncation=True)
    inputs = {k: v.to(STATE["device"]) for k, v in inputs.items() if k in ("input_ids", "attention_mask", "position_ids")}
    with torch.inference_mode():
        f = _features(model.get_text_features(**inputs))
    return torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy().astype(np.float32)


# ---------------------------------------------------------------- index

class Index:
    def __init__(self, folder):
        self.dir = folder
        self.items = {}  # ck -> (sig, float16 array k x dim)
        self.dirty = False
        self._mat = None
        self._load()

    def _load(self):
        meta = os.path.join(self.dir, "index.json")
        vec = os.path.join(self.dir, "vectors.f16")
        if not (os.path.isfile(meta) and os.path.isfile(vec)):
            return
        try:
            with open(meta, "r", encoding="utf-8") as fh:
                j = json.load(fh)
            if j.get("model") != STATE["model_id"] or int(j.get("dim", 0)) != STATE["dim"]:
                log("index %s was built with another model - starting fresh" % self.dir)
                return
            arr = np.fromfile(vec, dtype=np.float16).reshape(-1, j["dim"])
            for ck, sig, start, count in j["rows"]:
                self.items[ck] = (sig, arr[start:start + count])
        except Exception as exc:  # noqa: BLE001
            log("index %s unreadable (%s) - starting fresh" % (self.dir, exc))
            self.items = {}

    def save(self):
        if not self.dirty:
            return
        os.makedirs(self.dir, exist_ok=True)
        rows, mats, off = [], [], 0
        for ck, (sig, vecs) in self.items.items():
            rows.append([ck, sig, off, int(len(vecs))])
            mats.append(vecs)
            off += len(vecs)
        dim = STATE["dim"]
        arr = np.concatenate(mats).astype(np.float16) if mats else np.zeros((0, dim), np.float16)
        vec_tmp = os.path.join(self.dir, "vectors.f16.tmp")
        meta_tmp = os.path.join(self.dir, "index.json.tmp")
        arr.tofile(vec_tmp)
        with open(meta_tmp, "w", encoding="utf-8") as fh:
            json.dump({"v": 1, "model": STATE["model_id"], "dim": dim, "rows": rows}, fh)
        os.replace(vec_tmp, os.path.join(self.dir, "vectors.f16"))
        os.replace(meta_tmp, os.path.join(self.dir, "index.json"))
        self.dirty = False

    def put(self, ck, sig, vecs):
        self.items[ck] = (sig, vecs.astype(np.float16))
        self.dirty = True
        self._mat = None

    def prune(self, keep):
        keep = set(keep)
        gone = [ck for ck in self.items if ck not in keep]
        for ck in gone:
            del self.items[ck]
        if gone:
            self.dirty = True
            self._mat = None
        return len(gone)

    def matrix(self):
        if self._mat is None:
            cks, starts, mats, off = [], [], [], 0
            for ck, (_, vecs) in self.items.items():
                if not len(vecs):
                    continue
                cks.append(ck)
                starts.append(off)
                mats.append(vecs)
                off += len(vecs)
            if not mats:
                self._mat = (None, [], None)
            else:
                self._mat = (np.concatenate(mats).astype(np.float32), cks, np.array(starts, dtype=np.int64))
        return self._mat


def get_index(folder):
    folder = os.path.normpath(folder)
    ix = INDEXES.get(folder)
    if ix is None:
        ix = INDEXES[folder] = Index(folder)
    return ix


def frames_for(item):
    """the thumbnail plus two frames from the hover strip"""
    out = []
    for p in item.get("images") or []:
        try:
            with Image.open(p) as im:
                out.append(im.convert("RGB"))
        except Exception:  # noqa: BLE001
            pass
    strip = item.get("strip")
    if strip and strip.get("path"):
        try:
            with Image.open(strip["path"]) as im:
                im = im.convert("RGB")
                n = max(1, int(strip.get("n") or 10))
                tw = im.width // n
                if tw > 8:
                    for idx in sorted({int(round((n - 1) * 0.15)), int(round((n - 1) * 0.85))}):
                        out.append(im.crop((idx * tw, 0, (idx + 1) * tw, im.height)))
        except Exception:  # noqa: BLE001
            pass
    return out


def embed(folder, items):
    ix = get_index(folder)
    pics, owner = [], []
    for n, item in enumerate(items):
        frames = frames_for(item)
        pics.extend(frames)
        owner.extend([n] * len(frames))
    done = 0
    if pics:
        vecs = image_vectors(pics)
        owner = np.array(owner)
        for n, item in enumerate(items):
            mine = vecs[owner == n]
            if len(mine):
                ix.put(item["ck"], item["sig"], mine)
                done += 1
    return done


def query_vectors(text="", like=None, images=None):
    """What to look for: a text, the frames of a clip in the index ("similar scenes") or pictures."""
    if like:
        it = get_index(like["index"]).items.get(like["ck"])
        if not it:
            raise RuntimeError("this clip is not in the AI index yet")
        q = it[1].astype(np.float32)
        return q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6)
    if images:
        ims = []
        for p in images:
            with Image.open(p) as im:
                ims.append(im.convert("RGB"))
        return image_vectors(ims)
    return text_vectors([text])


def dedupe(hits, folders, thr):
    """Near-identical clips (the opening in every episode, a recap …): only the best match stays, the others
    get its position as a 4th value. Two clips count as the same when every frame of each has a near copy
    in the other (SigLIP picture vectors, cosine >= thr)."""
    if not hits or not thr:
        return hits
    vecs, owner = [], []
    for i, h in enumerate(hits):
        it = get_index(folders[h[0]]).items.get(h[1])
        v = it[1].astype(np.float32) if it is not None and len(it[1]) else np.zeros((1, STATE["dim"] or 1), np.float32)
        v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
        vecs.append(v)
        owner.extend([i] * len(v))
    F = np.concatenate(vecs)
    counts = np.array([len(v) for v in vecs], dtype=np.float32)
    starts = np.concatenate([[0], np.cumsum(counts[:-1])]).astype(np.int64)
    S = F @ F.T
    best = np.maximum.reduceat(S, starts, axis=1)              # frame x clip: its closest frame in that clip
    A = np.add.reduceat(best, starts, axis=0) / counts[:, None]  # clip x clip: on average
    sim = np.minimum(A, A.T)
    leaders = []
    out = []
    for i, h in enumerate(hits):
        lead = -1
        if leaders:
            s = sim[i, leaders]
            j = int(np.argmax(s))
            if s[j] >= thr:
                lead = leaders[j]
        if lead < 0:
            leaders.append(i)
        out.append([h[0], h[1], h[2], lead])
    return out


def search(folders, text, limit, only=None, like=None, images=None, dup=0):
    q = query_vectors(text, like, images)  # k x dim
    skip = None
    if like:
        skip = (os.path.normpath(like["index"]), like["ck"])
    hits = []
    for no, folder in enumerate(folders):
        mat, cks, starts = get_index(folder).matrix()
        if mat is None:
            continue
        allowed = None
        if only and no < len(only) and only[no] is not None:
            allowed = set(only[no])  # search only some subfolders of this library folder
        # best frame per clip for every query vector, then the average over the query vectors
        best = np.maximum.reduceat(mat @ q.T, starts, axis=0).mean(axis=1)
        for ck, score in zip(cks, best.tolist()):
            if skip and ck == skip[1] and os.path.normpath(folder) == skip[0]:
                continue  # "similar scenes": not the clip itself
            if allowed is None or ck in allowed:
                hits.append([no, ck, round(float(score), 5)])
    hits.sort(key=lambda h: -h[2])
    hits = hits[:max(1, int(limit))]
    if dup:
        try:
            hits = dedupe(hits, folders, float(dup))
        except Exception as exc:  # noqa: BLE001
            log("dedupe failed: %s" % exc)
    return hits


# ---------------------------------------------------------------- loop

def handle(req):
    cmd = req.get("cmd")
    if cmd == "ping":
        return {"pong": True}
    if cmd == "load":
        return load_model(req.get("model") or "google/siglip2-so400m-patch16-naflex", bool(req.get("allowDownload")))
    if STATE["model_id"] is None:
        raise RuntimeError("model not loaded")
    if cmd == "known":
        ix = get_index(req["index"])
        return {"items": {ck: sig for ck, (sig, _) in ix.items.items()}}
    if cmd == "embed":
        return {"done": embed(req["index"], req.get("items") or [])}
    if cmd == "prune":
        return {"removed": get_index(req["index"]).prune(req.get("keep") or [])}
    if cmd == "save":
        get_index(req["index"]).save()
        return {}
    if cmd == "search":
        return {"hits": search(req.get("indexes") or [], str(req.get("text") or ""), req.get("limit") or 500, req.get("only"),
                               req.get("like"), req.get("images"), req.get("dedupe") or 0)}
    raise RuntimeError("unknown command: %s" % cmd)


def main():
    send({"ev": "started", "python": sys.version.split()[0], "fake": FAKE})
    stdin = sys.stdin.buffer
    while True:
        line = stdin.readline()
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line.decode("utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if req.get("cmd") == "quit":
            break
        try:
            res = handle(req)
            res.update(id=req.get("id"), ok=True)
        except Exception as exc:  # noqa: BLE001
            res = {"id": req.get("id"), "ok": False, "error": str(exc)[:600]}
        send(res)
    for ix in INDEXES.values():
        try:
            ix.save()
        except Exception:  # noqa: BLE001
            pass


if __name__ == "__main__":
    main()
