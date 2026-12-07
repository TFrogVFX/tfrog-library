"""Library (tfrog) - the AI models: list / download / delete / check for updates.

Runs inside the AI Python (the panel's own one or AMVerge 2's). Progress goes to stderr as
PROGRESS|percent|message, the result is the last line on stdout (JSON).
The models live where the amverge package keeps them (AMVERGE_CONFIG_DIR) and in the
Hugging Face cache (HF_HOME) - the same places AMVerge uses, so nothing is downloaded twice.

  python tfrog_models.py list
  python tfrog_models.py download <id> [--force]
  python tfrog_models.py delete <id>
  python tfrog_models.py check
"""
import hashlib
import importlib.util
import json
import os
import shutil
import sys
import threading
import time

SIGLIP = os.environ.get("TFROG_AI_MODEL") or "google/siglip2-so400m-patch16-naflex"


def emit(pct, msg):
    print("PROGRESS|%d|%s" % (max(0, min(100, int(pct))), msg), file=sys.stderr, flush=True)


def has(mod):
    try:
        return importlib.util.find_spec(mod) is not None
    except Exception:
        return False


def dir_size(p):
    n = 0
    for root, _dirs, files in os.walk(p):
        for f in files:
            try:
                n += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return n


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------- the models ----------
def hf_dir(repo):
    from huggingface_hub import constants
    return os.path.join(constants.HF_HUB_CACHE, "models--" + repo.replace("/", "--"))


def siglip_entry():
    e = {"id": "siglip", "group": "AI search", "name": "SigLIP 2 (so400m)", "note": SIGLIP, "size": 4500000000, "installed": False, "path": ""}
    if not has("huggingface_hub"):
        e["missing"] = "transformers / huggingface_hub"
        return e
    d = hf_dir(SIGLIP)
    snaps = os.path.join(d, "snapshots")
    ok = False
    if os.path.isdir(snaps):
        for s in os.listdir(snaps):
            sd = os.path.join(snaps, s)
            if any(f.endswith(".safetensors") or f.endswith(".bin") for f in os.listdir(sd)):
                ok = True
    e["path"] = d
    if ok:
        e["installed"] = True
        e["disk"] = dir_size(os.path.join(d, "blobs"))
        try:
            with open(os.path.join(d, "refs", "main")) as f:
                e["rev"] = f.read().strip()
        except OSError:
            pass
    return e


def transnet_entry():
    e = {"id": "transnet", "group": "Scene cut", "name": "TransNetV2", "note": "comes with the transnetv2-pytorch package", "size": 30500000, "installed": False, "bundled": True}
    spec = importlib.util.find_spec("transnetv2_pytorch") if has("transnetv2_pytorch") else None
    if spec and spec.origin:
        d = os.path.dirname(spec.origin)
        w = [f for f in os.listdir(d) if f.endswith(".pth")]
        e["installed"] = bool(w)
        e["path"] = d
        e["disk"] = sum(os.path.getsize(os.path.join(d, f)) for f in w)
    else:
        e["missing"] = "transnetv2-pytorch"
    return e


def depth_entries():
    out = []
    try:
        from amverge.core.depth.registry import MODEL_CONFIGS, _get_model_path
    except Exception as ex:  # amverge missing
        for k, n in (("vits", "Small"), ("vitb", "Base"), ("vitl", "Large")):
            out.append({"id": "depth:" + k, "group": "Depth map", "name": "Depth Anything V2 " + n, "installed": False, "missing": "amverge (%s)" % ex.__class__.__name__})
        return out
    for k, c in MODEL_CONFIGS.items():
        p = _get_model_path(k)
        e = {"id": "depth:" + k, "group": "Depth map", "name": "Depth Anything V2 " + c.get("label", k), "note": c.get("summary", ""), "size": c.get("size_bytes", 0), "path": p, "installed": os.path.exists(p) and os.path.getsize(p) > 0}
        if e["installed"]:
            e["disk"] = os.path.getsize(p)
        out.append(e)
    return out


def upscale_entries():
    out = []
    try:
        from amverge.core.upscaling.registry import get_ml_models
        from amverge.core.upscaling.weight_loader import get_weight_path
    except Exception as ex:
        for k, n in (("fallin_soft", "Fallin Soft"), ("fallin_strong", "Fallin Strong"), ("shufflecugan", "ShuffleCUGAN")):
            out.append({"id": "upscale:" + k, "group": "Upscale", "name": n, "installed": False, "missing": "amverge (%s)" % ex.__class__.__name__})
        return out
    for k, m in get_ml_models().items():
        p = get_weight_path(k)
        e = {"id": "upscale:" + k, "group": "Upscale", "name": m.get("name", k), "note": m.get("description", ""), "size": m.get("size_bytes", 0), "path": p, "hash": m.get("hash"), "installed": os.path.exists(p)}
        if e["installed"]:
            e["disk"] = os.path.getsize(p)
        out.append(e)
    return out


def all_models():
    return [siglip_entry(), transnet_entry()] + depth_entries() + upscale_entries()


def find(mid):
    for e in all_models():
        if e["id"] == mid:
            return e
    raise SystemExit(json.dumps({"ok": False, "error": "unknown model " + mid}))


# ---------- download ----------
def download_siglip(force):
    from huggingface_hub import HfApi, snapshot_download
    d = hf_dir(SIGLIP)
    total = 0
    try:
        info = HfApi().model_info(SIGLIP, files_metadata=True)
        total = sum((s.size or 0) for s in info.siblings)
    except Exception:
        total = 4500000000
    done = threading.Event()
    err = []

    def work():
        try:
            snapshot_download(SIGLIP, force_download=bool(force))
        except Exception as ex:  # noqa
            err.append(ex)
        done.set()

    t = threading.Thread(target=work, daemon=True)
    t.start()
    base = dir_size(os.path.join(d, "blobs")) if force else 0
    while not done.wait(1.0):
        got = max(0, dir_size(os.path.join(d, "blobs")) - base)
        if total:
            emit(got * 100.0 / total * 0.99, "Downloading SigLIP 2 … %d / %d MB" % (got >> 20, total >> 20))
    if err:
        raise err[0]
    emit(100, "SigLIP 2 ready")


def download(mid, force):
    e = find(mid)
    if e.get("missing"):
        raise RuntimeError("needs " + e["missing"])
    if mid == "siglip":
        return download_siglip(force)
    if mid == "transnet":
        emit(100, "TransNetV2 comes with its package")
        return
    cb = lambda p, m: emit(p, m)  # noqa: E731
    if mid.startswith("depth:"):
        from amverge.core.depth.depth_map import download_model
        if force and e.get("installed"):
            os.remove(e["path"])
        download_model(mid.split(":", 1)[1], progress_cb=cb)
    elif mid.startswith("upscale:"):
        from amverge.core.upscaling.weight_loader import download_weights
        if not download_weights(mid.split(":", 1)[1], force=bool(force), progress_cb=cb):
            raise RuntimeError("download failed")
    emit(100, e["name"] + " ready")


def delete(mid):
    e = find(mid)
    if mid == "transnet":
        raise RuntimeError("TransNetV2 is part of its package - it goes with the AI environment")
    p = e.get("path")
    if mid == "siglip":
        if p and os.path.isdir(p):
            shutil.rmtree(p, ignore_errors=True)
    elif mid.startswith("upscale:"):
        if p and os.path.exists(p):
            shutil.rmtree(os.path.dirname(p), ignore_errors=True)
    elif p and os.path.exists(p):
        os.remove(p)


# ---------- updates ----------
def check():
    out = {}
    for e in all_models():
        if not e.get("installed"):
            continue
        st = {"update": False}
        try:
            if e["id"] == "siglip":
                from huggingface_hub import HfApi
                sha = HfApi().model_info(SIGLIP).sha
                st["update"] = bool(sha and e.get("rev") and sha != e["rev"])
                st["latest"] = sha
            elif e["id"].startswith("upscale:") and e.get("hash"):
                st["update"] = sha256(e["path"]) != e["hash"]
            elif e["id"].startswith("depth:") and e.get("size"):
                st["update"] = e.get("disk") != e["size"]
        except Exception as ex:
            st["error"] = str(ex)[:200]
        out[e["id"]] = st
    return out


def main():
    a = sys.argv[1:]
    cmd = a[0] if a else "list"
    try:
        if cmd == "list":
            res = {"ok": True, "models": all_models(), "packages": {m: has(m) for m in ("torch", "transformers", "amverge", "spandrel", "transnetv2_pytorch", "cv2")}}
            try:
                import importlib.metadata as md
                res["versions"] = {}
                for pk in ("torch", "transformers", "amverge", "spandrel", "transnetv2-pytorch", "huggingface_hub"):
                    try:
                        res["versions"][pk] = md.version(pk)
                    except Exception:
                        pass
            except Exception:
                pass
        elif cmd == "download":
            download(a[1], "--force" in a)
            res = {"ok": True}
        elif cmd == "delete":
            delete(a[1])
            res = {"ok": True}
        elif cmd == "check":
            res = {"ok": True, "models": check()}
        else:
            res = {"ok": False, "error": "unknown command " + cmd}
    except Exception as ex:
        res = {"ok": False, "error": "%s: %s" % (ex.__class__.__name__, ex)}
    sys.stdout.write(json.dumps(res) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
