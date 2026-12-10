#!/usr/bin/env python3
"""Library (tfrog) - AI search worker (SigLIP 2).

The panel starts this script with a Python that has torch + transformers + pillow
(by default the Scene Scout environment of AMVerge, which already has SigLIP 2 downloaded)
and talks to it with one JSON line per request on stdin / one JSON line per reply on stdout.

  {"id":1,"cmd":"load","model":"google/siglip2-so400m-patch16-naflex","allowDownload":false,"cacheDir":"<dir>"}
        Quick: torch isn't even imported. The model loads in two parts, each only when it is needed:
        "text" for the words of a search, "vision" for pictures (indexing, search by picture).
        Characters and "similar scenes" need no model at all, nor do words searched before
        (their vectors are kept in cacheDir/queries-*.json).
  {"id":2,"cmd":"warm","parts":["text"]}                      load a part in the background (while typing)
  {"id":3,"cmd":"unload","parts":["vision"]}                  free a part (graphics memory)
  {"id":4,"cmd":"known","index":"<cache dir>/ai"}             -> {"items":{"<ck>":"<sig>",...}}
  {"id":5,"cmd":"embed","index":"...","items":[{"ck","sig","images":[thumb],"strip":{"path","n"}}]}
  {"id":6,"cmd":"prune","index":"...","keep":["<ck>",...]}
  {"id":7,"cmd":"save","index":"..."}
  {"id":8,"cmd":"search","indexes":["...",...],"text":"girl crying in the rain","limit":500}
                                                               -> {"hits":[[indexNo,"<ck>",score],...]}
  {"id":9,"cmd":"search","indexes":[...],"likes":[{"index","ck"},...]}   (a character: several clips that show it)
  {"id":10,"cmd":"autotag","indexes":[...],"tags":[{"name","group","prompts":[...]}]}
                                                               -> {"tags":[{"<ck>":["night","rain"]},...]} per index
Every reply carries the request id and "ok". Events have no id:
  {"ev":"part","part":"text","state":"loading|ready|off|error","secs":3.1}
One index per library folder: index.json + vectors.f16 (float16). The vectors are read through a memory map:
they stay in the file, the system pages in what a search touches and can drop it again.
"""
import base64
import gc
import hashlib
import json
import os
import queue
import sys
import threading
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
PARTS = ("text", "vision")
BLOCK = 4096    # index rows (frames) scored at once - only these are copied to float32
QMAX = 1500     # words kept in the query cache

STATE = {"model_id": None, "allow": False, "cache": None, "dim": None, "torch": False, "device": "", "gpu": "",
         "dtype": None, "proc": None, "text": None, "vision": None, "kind": {}, "scale": None, "bias": None,
         "logit_read": False, "warming": set()}
LOCKS = {"text": threading.Lock(), "vision": threading.Lock(), "proc": threading.Lock(), "meta": threading.Lock()}
SEND_LOCK = threading.Lock()
INDEXES = {}
QCACHE = {"file": None, "q": None, "dim": None}

NOT_THERE = ("The SigLIP 2 model isn't downloaded yet (%s). Use Scene Scout in AMVerge once, "
             "or allow the model download in the panel settings.")


def send(obj):
    with SEND_LOCK:
        OUT.write(json.dumps(obj, ensure_ascii=True) + "\n")
        OUT.flush()


def log(msg):
    sys.stderr.write("[tfrog-ai] " + str(msg) + "\n")
    sys.stderr.flush()


def _write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(obj, fh)
    _replace(tmp, path)


def _replace(src, dst, tries=15):
    for i in range(tries):
        try:
            os.replace(src, dst)
            return
        except OSError:
            if i == tries - 1:
                raise
            time.sleep(0.1)


# ---------------------------------------------------------------- what is known about the model (cacheDir/models.json)

def _meta_file():
    return os.path.join(STATE["cache"], "models.json") if STATE["cache"] else None


def _meta_read():
    try:
        with open(_meta_file(), "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:  # noqa: BLE001
        return {}


def _meta_save(**kw):
    f = _meta_file()
    if not f or not STATE["model_id"]:
        return
    with LOCKS["meta"]:
        try:
            allm = _meta_read()
            m = allm.get(STATE["model_id"]) or {}
            m.update({k: v for k, v in kw.items() if v is not None})
            allm[STATE["model_id"]] = m
            os.makedirs(os.path.dirname(f), exist_ok=True)
            _write_json(f, allm)
        except Exception as exc:  # noqa: BLE001
            log("couldn't save the model info: %s" % exc)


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


def load_model(model_id, allow_download, cache_dir=None, parts=None):
    """Quick: remembers which model to use. Its parts load when a request needs them."""
    if STATE["model_id"] != model_id:
        if STATE["model_id"]:
            unload(PARTS)
            with LOCKS["proc"]:
                STATE["proc"] = None
        INDEXES.clear()
        QCACHE.update(file=None, q=None, dim=None)
        STATE.update(model_id=model_id, dim=None, scale=None, bias=None, logit_read=False)
    STATE["allow"] = bool(allow_download)
    if cache_dir:
        STATE["cache"] = cache_dir
    if FAKE:
        STATE.update(dim=FAKE_DIM, device="fake")
    else:
        meta = _meta_read().get(model_id) or {}
        if STATE["dim"] is None and meta.get("dim"):
            STATE["dim"] = int(meta["dim"])
        if not STATE["torch"]:
            STATE["device"], STATE["gpu"] = meta.get("device") or "", meta.get("gpu") or ""
        if meta.get("scale") is not None and STATE["scale"] is None:
            STATE["scale"], STATE["bias"], STATE["logit_read"] = float(meta["scale"]), float(meta.get("bias") or 0.0), True
    for p in parts or []:
        need(p)
    return info()


def info():
    return {"device": STATE["device"], "gpu": STATE["gpu"], "model": STATE["model_id"], "dim": STATE["dim"],
            "parts": {p: STATE[p] is not None for p in PARTS}}


def _torch():
    import torch
    if not STATE["torch"]:
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        STATE.update(torch=True, device=dev, dtype=torch.float16 if dev == "cuda" else torch.float32,
                     gpu=torch.cuda.get_device_name(0) if dev == "cuda" else "")
    return torch


def _pretrained(cls, local_only):
    """A model straight onto the graphics card in half precision, with what this transformers version offers."""
    import transformers
    dev, dt, mid = STATE["device"], STATE["dtype"], STATE["model_id"]
    dk = "dtype" if int(transformers.__version__.split(".")[0]) >= 5 else "torch_dtype"
    tries = []
    if dev == "cuda":
        tries.append({dk: dt, "device_map": {"": dev}})
    tries += [{dk: dt, "low_cpu_mem_usage": True}, {dk: dt}, {}]
    last = None
    for kw in tries:
        try:
            res = cls.from_pretrained(mid, local_files_only=local_only, output_loading_info=True, **kw)
        except OSError:
            raise  # files missing - not a question of the options
        except Exception as exc:  # noqa: BLE001
            last = exc
            continue
        model, inf = res if isinstance(res, tuple) else (res, {})
        missing = [k for k in (inf or {}).get("missing_keys") or [] if not k.endswith("position_ids")]
        if missing:
            raise RuntimeError("%d weights missing (%s …)" % (len(missing), missing[0]))
        return model.to(device=dev, dtype=dt).eval()
    raise last


def _part_model(part, local_only):
    """(model, "part" | "full"): only the text or the vision tower of SigLIP; the whole model if that doesn't work"""
    import transformers
    other = "vision" if part == "text" else "text"
    if STATE["kind"].get(other) == "full" and STATE[other] is not None:
        return STATE[other], "full"
    try:
        kind = transformers.AutoConfig.from_pretrained(STATE["model_id"], local_files_only=local_only).model_type
    except OSError:
        raise
    except Exception:  # noqa: BLE001
        kind = ""
    names = {"siglip2": ("Siglip2TextModel", "Siglip2VisionModel"),
             "siglip": ("SiglipTextModel", "SiglipVisionModel")}.get(kind)
    cls = getattr(transformers, names[0 if part == "text" else 1], None) if names else None
    if cls is not None:
        try:
            return _pretrained(cls, local_only), "part"
        except OSError:
            raise
        except Exception as exc:  # noqa: BLE001
            log("loading only the %s part didn't work (%s) - loading the whole model" % (part, str(exc)[:200]))
    return _pretrained(transformers.AutoModel, local_only), "full"


def _processor(local_only):
    with LOCKS["proc"]:
        if STATE["proc"] is None:
            from transformers import AutoProcessor
            STATE["proc"] = AutoProcessor.from_pretrained(STATE["model_id"], local_files_only=local_only)
        return STATE["proc"]


def _load_part(part):
    if FAKE:
        time.sleep(float(os.environ.get("TFROG_AI_FAKE_LOAD") or 0))
        return "fake", "fake"

    def go(local_only):
        _processor(local_only)
        return _part_model(part, local_only)

    _torch()
    try:
        return go(True)
    except Exception as exc:  # noqa: BLE001
        if not STATE["allow"]:
            raise RuntimeError(NOT_THERE % str(exc).splitlines()[0][:160])
        log("downloading %s ..." % STATE["model_id"])
        return go(False)


def need(part):
    """the text or the vision part of the model, loaded now if it isn't"""
    if STATE[part] is not None:
        return STATE[part]
    with LOCKS[part]:
        if STATE[part] is None:
            send({"ev": "part", "part": part, "state": "loading"})
            t0 = time.time()
            try:
                model, kind = _load_part(part)
                STATE["kind"][part] = kind
                STATE[part] = model
                if part == "text":
                    _text_raw(["test"])  # warm-up, and how many numbers a vector has
            except Exception as exc:
                STATE[part] = None
                send({"ev": "part", "part": part, "state": "error", "error": str(exc)[:300]})
                raise
            secs = time.time() - t0
            log("%s part of %s ready on %s in %.1fs%s" % (part, STATE["model_id"], STATE["device"], secs,
                                                          " (whole model)" if STATE["kind"].get(part) == "full" else ""))
            if not FAKE:
                _meta_save(device=STATE["device"], gpu=STATE["gpu"], dim=STATE["dim"])
            send({"ev": "part", "part": part, "state": "ready", "secs": round(secs, 1)})
    return STATE[part]


def _warm(part):
    try:
        need(part)
    except Exception as exc:  # noqa: BLE001
        log("couldn't load the %s part: %s" % (part, exc))
    finally:
        STATE["warming"].discard(part)


def warm(parts):
    started = []
    for p in parts:
        if p in PARTS and STATE[p] is None and p not in STATE["warming"]:
            STATE["warming"].add(p)
            threading.Thread(target=_warm, args=(p,), daemon=True).start()
            started.append(p)
    return started


def unload(parts):
    gone = []
    for p in parts:
        if p not in PARTS:
            continue
        with LOCKS[p]:
            if STATE[p] is None:
                continue
            STATE[p] = None
            STATE["kind"].pop(p, None)
            gone.append(p)
    if all(STATE[p] is None for p in PARTS):
        with LOCKS["proc"]:
            STATE["proc"] = None
    if gone:
        gc.collect()
        if STATE["torch"]:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        for p in gone:
            send({"ev": "part", "part": p, "state": "off"})
    return gone


def _set_dim(d):
    d = int(d)
    if STATE["dim"] != d:
        if STATE["dim"] is not None:
            log("the model gives %d numbers per picture, the indexes have %d - reading them again" % (d, STATE["dim"]))
            INDEXES.clear()
        STATE["dim"] = d
        if not FAKE:
            _meta_save(dim=d)


def _run(part, inputs):
    m = STATE[part]
    if STATE["kind"].get(part) == "full":
        return _features(m.get_text_features(**inputs) if part == "text" else m.get_image_features(**inputs))
    return _features(m(**inputs))


def _batch():
    return 32 if STATE["device"] == "cuda" else 8


def _vision_inputs(images):
    """pictures -> what the model reads (on the CPU; runs in the loading thread)"""
    if FAKE:
        return images
    return STATE["proc"](images=images, return_tensors="pt")


def _vision_run(inputs):
    """-> vectors (n x dim, float32) of prepared pictures, on the graphics card"""
    if FAKE:
        return np.stack([_fake_image(im) for im in inputs]).astype(np.float32)
    torch = _torch()
    inputs = {k: (v.to(STATE["device"], dtype=STATE["dtype"]) if v.is_floating_point() else v.to(STATE["device"]))
              for k, v in inputs.items()}
    with torch.inference_mode():
        f = _run("vision", inputs)
    out = torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy().astype(np.float32)
    _set_dim(out.shape[1])
    return out


def _ahead(gen, prep):
    """the batches of gen, prepared (prep) in a thread one or two ahead - pictures are read from disk and made
    ready while the graphics card works on the ones before"""
    q, stop = queue.Queue(maxsize=2), threading.Event()

    def work():
        try:
            for b in gen:
                item = ("ok", prep(b))
                while not stop.is_set():
                    try:
                        q.put(item, timeout=0.5)
                        break
                    except queue.Full:
                        pass
                if stop.is_set():
                    return
            q.put(("end", None))
        except Exception as exc:  # noqa: BLE001
            q.put(("err", exc))

    threading.Thread(target=work, daemon=True).start()
    try:
        while True:
            kind, v = q.get()
            if kind == "end":
                return
            if kind == "err":
                raise v
            yield v
    finally:
        stop.set()


def image_vectors(images):
    need("vision")
    b = _batch()
    outs = [_vision_run(_vision_inputs(images[i:i + b])) for i in range(0, len(images), b)]
    return np.concatenate(outs).astype(np.float32)


def _text_raw(texts):
    if FAKE:
        return np.stack([_fake_text(t) for t in texts]).astype(np.float32)
    torch = _torch()
    proc = STATE["proc"]
    inputs = proc(text=texts, return_tensors="pt", padding="max_length", max_length=64, truncation=True)
    inputs = {k: v.to(STATE["device"]) for k, v in inputs.items() if k in ("input_ids", "attention_mask", "position_ids")}
    with torch.inference_mode():
        f = _run("text", inputs)
    out = torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy().astype(np.float32)
    _set_dim(out.shape[1])
    return out


# ---------------------------------------------------------------- words searched before (no model needed for them)

def _qfile():
    if not STATE["cache"]:
        return None
    return os.path.join(STATE["cache"], "queries-%s.json" % hashlib.sha1(STATE["model_id"].encode("utf-8")).hexdigest()[:10])


def _qload():
    if QCACHE["q"] is not None:
        return QCACHE["q"]
    QCACHE["q"], QCACHE["file"] = {}, _qfile()
    if QCACHE["file"]:
        try:
            with open(QCACHE["file"], "r", encoding="utf-8") as fh:
                j = json.load(fh)
            if j.get("model") == STATE["model_id"]:
                QCACHE["q"], QCACHE["dim"] = j.get("q") or {}, j.get("dim")
        except Exception:  # noqa: BLE001
            pass
    return QCACHE["q"]


def _qsave():
    if not QCACHE["file"]:
        return
    q = QCACHE["q"]
    if len(q) > QMAX:
        for k in sorted(q, key=lambda k: q[k][1])[:len(q) - QMAX]:
            del q[k]
    try:
        os.makedirs(os.path.dirname(QCACHE["file"]), exist_ok=True)
        _write_json(QCACHE["file"], {"v": 1, "model": STATE["model_id"], "dim": QCACHE["dim"], "q": q})
    except Exception as exc:  # noqa: BLE001
        log("couldn't save the query cache: %s" % exc)


def text_vectors(texts):
    """one vector per text; words searched before come from the cache - float16 either way, so a search gives the
    same scores the first time and every time after"""
    keys = [" ".join(str(t).lower().split()) for t in texts]
    q = _qload()
    got = {}
    now = int(time.time())
    if QCACHE["dim"] and (STATE["dim"] is None or QCACHE["dim"] == STATE["dim"]):
        for k in keys:
            hit = q.get(k)
            if hit and k not in got:
                try:
                    got[k] = np.frombuffer(base64.b64decode(hit[0]), dtype=np.float16).astype(np.float32)
                    hit[1] = now
                except Exception:  # noqa: BLE001
                    pass
    miss = [k for k in dict.fromkeys(keys) if k not in got]
    if miss:
        need("text")
        vecs = _text_raw(miss).astype(np.float16)
        if QCACHE["dim"] != vecs.shape[1]:
            q.clear()
            QCACHE["dim"] = int(vecs.shape[1])
        for k, v in zip(miss, vecs):
            q[k] = [base64.b64encode(v.tobytes()).decode("ascii"), now]
            got[k] = v.astype(np.float32)
        _qsave()
    return np.stack([got[k] for k in keys]).astype(np.float32)


# ---------------------------------------------------------------- index

class Index:
    """index.json (rows: ck, sig, first row, number of rows) + the vectors file (float16, rows x dim), read through a
    memory map. Vectors added since the last save are in RAM."""

    def __init__(self, folder):
        self.dir = folder
        self.items = {}      # ck -> (sig, float16 array k x dim)
        self.dirty = False
        self._map = None     # the memory map of the vectors file
        self._plain = None   # (cks, starts) when the items are the file as it is: then the map is the matrix itself
        self._mat = None
        self._file = "vectors.f16"
        self._load()

    def _load(self):
        meta = os.path.join(self.dir, "index.json")
        if not os.path.isfile(meta):
            return
        try:
            with open(meta, "r", encoding="utf-8") as fh:
                j = json.load(fh)
            if j.get("model") != STATE["model_id"]:
                log("index %s was built with another model - starting fresh" % self.dir)
                return
            dim = int(j.get("dim", 0))
            if STATE["dim"] is None and dim > 0:
                STATE["dim"] = dim
            if dim != STATE["dim"]:
                log("index %s was built with another model - starting fresh" % self.dir)
                return
            self._file = os.path.basename(j.get("file") or "vectors.f16")
            if not os.path.isfile(os.path.join(self.dir, self._file)):
                return
            self._attach(j.get("rows") or [], dim)
        except Exception as exc:  # noqa: BLE001
            log("index %s unreadable (%s) - starting fresh" % (self.dir, exc))
            self.items, self._map, self._plain, self._mat = {}, None, None, None

    def _attach(self, rows, dim):
        vec = os.path.join(self.dir, self._file)
        n = os.path.getsize(vec) // (2 * dim)
        if n:
            try:
                arr = np.memmap(vec, dtype=np.float16, mode="r", shape=(n, dim))
            except Exception:  # noqa: BLE001
                arr = np.fromfile(vec, dtype=np.float16, count=n * dim).reshape(n, dim)
        else:
            arr = np.zeros((0, dim), np.float16)
        items, cks, starts, off, plain = {}, [], [], 0, True
        for ck, sig, start, count in rows:
            if start + count > n:
                raise ValueError("the vectors file is shorter than index.json says")
            items[ck] = (sig, arr[start:start + count])
            if count:
                plain = plain and start == off
                cks.append(ck)
                starts.append(start)
                off = start + count
        self.items, self._map, self._mat = items, arr, None
        self._plain = (cks, np.array(starts, dtype=np.int64)) if plain and off == n and len(items) == len(rows) else None

    def save(self):
        if not self.dirty:
            return
        os.makedirs(self.dir, exist_ok=True)
        rows, mats, off = [], [], 0
        for ck, (sig, vecs) in self.items.items():
            rows.append([ck, sig, off, int(len(vecs))])
            mats.append(vecs)
            off += len(vecs)
        dim = STATE["dim"] or 1
        arr = np.ascontiguousarray(np.concatenate(mats), dtype=np.float16) if mats else np.zeros((0, dim), np.float16)
        # the new vectors are in arr: let go of the map, Windows can't replace a file that is mapped
        self.items = {r[0]: (r[1], arr[r[2]:r[2] + r[3]]) for r in rows}
        self._map, self._plain, self._mat = None, None, None
        name = "vectors.f16"
        tmp = os.path.join(self.dir, name + ".tmp")
        arr.tofile(tmp)
        try:
            _replace(tmp, os.path.join(self.dir, name))
        except OSError:
            # still mapped by another worker (a second After Effects): a file of its own, named in index.json
            name = "vectors-%d.f16" % int(time.time() * 1000)
            _replace(tmp, os.path.join(self.dir, name))
        j = {"v": 1, "model": STATE["model_id"], "dim": dim, "rows": rows}
        if name != "vectors.f16":
            j["file"] = name
        _write_json(os.path.join(self.dir, "index.json"), j)
        self._file = name
        self.dirty = False
        for f in os.listdir(self.dir):  # vectors files of earlier saves that couldn't be replaced then
            if f != name and f.startswith("vectors") and f.endswith(".f16"):
                try:
                    os.remove(os.path.join(self.dir, f))
                except OSError:
                    pass
        try:
            self._attach(rows, dim)
        except Exception as exc:  # noqa: BLE001
            log("index %s: keeping the vectors in memory (%s)" % (self.dir, exc))

    def put(self, ck, sig, vecs):
        self.items[ck] = (sig, vecs.astype(np.float16))
        self.dirty = True
        self._plain = self._mat = None

    def prune(self, keep):
        keep = set(keep)
        gone = [ck for ck in self.items if ck not in keep]
        for ck in gone:
            del self.items[ck]
        if gone:
            self.dirty = True
            self._plain = self._mat = None
        return len(gone)

    def matrix(self):
        """(all vectors, float16 rows x dim; the clip of each block of rows; where each block starts)"""
        if self._plain is not None:
            cks, starts = self._plain
            return (self._map, cks, starts) if cks else (None, [], None)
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
                self._mat = (np.concatenate(mats).astype(np.float16, copy=False), cks, np.array(starts, dtype=np.int64))
        return self._mat


def get_index(folder):
    folder = os.path.normpath(folder)
    ix = INDEXES.get(folder)
    if ix is None:
        ix = INDEXES[folder] = Index(folder)
    return ix


def _blocks(mat, starts, rows=BLOCK):
    """the matrix in blocks of whole clips: (first clip, after the last clip, clip starts in the block, float32 rows)"""
    n, total, i = len(starts), len(mat), 0
    while i < n:
        s0 = int(starts[i])
        j = max(i + 1, int(np.searchsorted(starts, s0 + rows, side="left")))
        e = int(starts[j]) if j < n else total
        yield i, j, starts[i:j] - s0, np.asarray(mat[s0:e], dtype=np.float32)
        i = j


def _best(mat, starts, q):
    """clips x query vectors: the best frame of every clip for each query vector"""
    out = np.empty((len(starts), q.shape[0]), np.float32)
    for i, j, rel, blk in _blocks(mat, starts):
        out[i:j] = np.maximum.reduceat(blk @ q.T, rel, axis=0)
    return out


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
    need("vision")
    size = _batch()

    def batches():
        """the frames of the clips, a batch at a time (read in the loading thread)"""
        pics, owner = [], []
        for n, item in enumerate(items):
            frames = frames_for(item)
            pics.extend(frames)
            owner.extend([n] * len(frames))
            while len(pics) >= size:
                yield pics[:size], owner[:size]
                pics, owner = pics[size:], owner[size:]
        if pics:
            yield pics, owner

    vecs, owners = [], []
    for inputs, owner in _ahead(batches(), lambda b: (_vision_inputs(b[0]), b[1])):
        vecs.append(_vision_run(inputs))
        owners.extend(owner)
    done = 0
    if vecs:
        vecs = np.concatenate(vecs)
        ix = get_index(folder)
        owners = np.array(owners)
        for n, item in enumerate(items):
            mine = vecs[owners == n]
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
    vecs = []
    for h in hits:
        it = get_index(folders[h[0]]).items.get(h[1])
        v = it[1].astype(np.float32) if it is not None and len(it[1]) else np.zeros((1, STATE["dim"] or 1), np.float32)
        vecs.append(v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6))
    F = np.concatenate(vecs)
    counts = np.array([len(v) for v in vecs], dtype=np.float32)
    starts = np.concatenate([[0], np.cumsum(counts[:-1])]).astype(np.int64)
    A = np.empty((len(hits), len(hits)), np.float32)
    for i, j, rel, blk in _blocks(F, starts, 1024):  # in blocks: frames x frames of 2500 hits would be ~1 GB
        best = np.maximum.reduceat(blk @ F.T, starts, axis=1)         # frame x clip: its closest frame in that clip
        A[i:j] = np.add.reduceat(best, rel, axis=0) / counts[i:j, None]  # clip x clip: on average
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


def _likes_vectors(likes):
    """The frames of every reference clip, one block per clip (a character: clips that show it)."""
    out = []
    for lk in likes:
        it = get_index(lk["index"]).items.get(lk["ck"])
        if it and len(it[1]):
            q = it[1].astype(np.float32)
            out.append(q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6))
    if not out:
        raise RuntimeError("the clips that show it are not in the AI index yet")
    return out


def search(folders, text, limit, only=None, like=None, images=None, dup=0, likes=None):
    refs = _likes_vectors(likes) if likes else None
    q = None if refs else query_vectors(text, like, images)  # k x dim
    if refs:
        R = np.concatenate(refs)
        rcount = np.array([len(r) for r in refs], dtype=np.float32)
        rstart = np.concatenate([[0], np.cumsum(rcount[:-1])]).astype(np.int64)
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
        if refs:
            # every reference clip on its own (best frame per clip for each of its frames, averaged), then:
            # half the best reference, half all of them – one good match counts, several count more
            per = np.add.reduceat(_best(mat, starts, R), rstart, axis=1) / rcount
            best = 0.5 * per.max(axis=1) + 0.5 * per.mean(axis=1)
        else:
            # best frame per clip for every query vector, then the average over the query vectors
            best = _best(mat, starts, q).mean(axis=1)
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


def _ckpt_file(name):
    mid = STATE["model_id"]
    if os.path.isdir(mid):
        p = os.path.join(mid, name)
        return p if os.path.isfile(p) else None
    try:
        from huggingface_hub import try_to_load_from_cache
        p = try_to_load_from_cache(mid, name)
        return p if isinstance(p, str) else None
    except Exception:  # noqa: BLE001
        return None


def _logit():
    """SigLIP's learned scale and bias (its probability) - read once from the model file, no model needed"""
    if STATE["logit_read"] or FAKE:
        return STATE["scale"], STATE["bias"]
    STATE["logit_read"] = True
    try:
        f = _ckpt_file("model.safetensors")
        if not f:
            idx = _ckpt_file("model.safetensors.index.json")
            if idx:
                with open(idx, "r", encoding="utf-8") as fh:
                    name = (json.load(fh).get("weight_map") or {}).get("logit_scale")
                f = _ckpt_file(name) if name else None
        if f:
            from safetensors import safe_open
            try:
                fh = safe_open(f, framework="numpy")
            except Exception:  # noqa: BLE001
                fh = safe_open(f, framework="pt")
            with fh:
                keys = list(fh.keys())
                sk = next((k for k in keys if k.split(".")[-1] == "logit_scale"), None)
                bk = next((k for k in keys if k.split(".")[-1] == "logit_bias"), None)

                def val(k):
                    t = fh.get_tensor(k)
                    return float(np.asarray(t.float() if hasattr(t, "float") and not isinstance(t, np.ndarray) else t,
                                            dtype=np.float32).reshape(-1)[0])
                if sk:
                    STATE["scale"] = float(np.exp(val(sk)))
                    STATE["bias"] = val(bk) if bk else 0.0
                    _meta_save(scale=STATE["scale"], bias=STATE["bias"])
    except Exception as exc:  # noqa: BLE001
        log("couldn't read the model's scale: %s" % exc)
    return STATE["scale"], STATE["bias"]


def autotag(folders, tags, z_min=2.0):
    """Tags from words, for every clip of the indexes. A tag's text is compared with every clip (its best frame);
    how much a clip stands out from the whole library decides (z-score), and with SigLIP's own probability as a
    floor, a tag nothing in the library shows is not given out. Tags of one group (day / evening / night …): only
    the clearest one, if it is clear enough."""
    prompts, owner = [], []
    for i, t in enumerate(tags):
        for p in t.get("prompts") or [t["name"]]:
            prompts.append(p)
            owner.append(i)
    pv = text_vectors(prompts)  # prompts x dim
    owner = np.array(owner)
    tv = np.stack([pv[owner == i].mean(axis=0) for i in range(len(tags))])
    tv = tv / np.maximum(np.linalg.norm(tv, axis=1, keepdims=True), 1e-6)
    blocks = []
    for folder in folders:
        mat, cks, starts = get_index(folder).matrix()
        if mat is None:
            blocks.append(([], None))
            continue
        blocks.append((cks, _best(mat, starts, tv)))  # clips x tags
    allv = [b for _, b in blocks if b is not None]
    out = [{} for _ in folders]
    if not allv:
        return out
    every = np.concatenate(allv)
    mu, sd = every.mean(axis=0), np.maximum(every.std(axis=0), 1e-6)
    scale, bias = _logit()
    groups = {}
    for i, t in enumerate(tags):
        if t.get("group"):
            groups.setdefault(t["group"], []).append(i)
    solo = [i for i, t in enumerate(tags) if not t.get("group")]
    for no, (cks, sims) in enumerate(blocks):
        if sims is None:
            continue
        z = (sims - mu) / sd
        prob = 1.0 / (1.0 + np.exp(-(sims * scale + bias))) if scale is not None else None
        for r, ck in enumerate(cks):
            got = []
            for i in solo:
                if z[r, i] >= z_min and (prob is None or prob[r, i] >= 0.02):
                    got.append(tags[i]["name"])
            for ids in groups.values():
                zz = sorted(((z[r, i], i) for i in ids), reverse=True)
                if zz[0][0] >= 0.5 and (len(zz) < 2 or zz[0][0] - zz[1][0] >= 0.35):
                    got.append(tags[zz[0][1]]["name"])
            if got:
                out[no][ck] = got
    return out


# ---------------------------------------------------------------- loop

def handle(req):
    cmd = req.get("cmd")
    if cmd == "ping":
        return {"pong": True}
    if cmd == "load":
        return load_model(req.get("model") or "google/siglip2-so400m-patch16-naflex", bool(req.get("allowDownload")),
                          req.get("cacheDir"), req.get("parts"))
    if STATE["model_id"] is None:
        raise RuntimeError("model not loaded")
    if cmd == "info":
        return info()
    if cmd == "warm":
        return {"warming": warm(req.get("parts") or ["text"])}
    if cmd == "unload":
        unload(req.get("parts") or PARTS)
        return info()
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
                               req.get("like"), req.get("images"), req.get("dedupe") or 0, req.get("likes"))}
    if cmd == "autotag":
        return {"tags": autotag(req.get("indexes") or [], req.get("tags") or [], float(req.get("z") or 2.0))}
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
