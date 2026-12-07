"""Library (tfrog) - the AI models: list / download / delete / check for updates.

Runs inside the AI Python (the panel's own one or AMVerge 2's). Progress goes to stderr as
PROGRESS|percent|message, the result is the last line on stdout (JSON).
The models live where the amverge package keeps them (AMVERGE_CONFIG_DIR) and in the
Hugging Face cache (HF_HOME) - the same places AMVerge uses, so nothing is downloaded twice.

  python library_models.py list
  python library_models.py download <id> [--force]
  python library_models.py delete <id>
  python library_models.py check

Slow motion (vfi:gmfss): GMFSS Fortuna + RIFE 4.6 from the vsgmfss_fortuna wheel on PyPI (MIT) - only its
network code and weights are unpacked into TFROG_VFI_DIR, nothing is installed (it is a VapourSynth plugin).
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


def cfg_dir():
    try:
        from amverge.core.infra.config import get_amverge_config_dir
        return os.path.abspath(get_amverge_config_dir())
    except Exception:
        return ""


def amv_dirs():
    """AMVerge 2's own model folders - when this runs in the panel's own AI (AMVERGE_CONFIG_DIR points
    somewhere else), models AMVerge already downloaded are copied instead of downloaded again"""
    mine = cfg_dir()
    out = []
    if not mine:
        return out
    cands = []
    try:
        from amverge.core.infra import config as C
        p = C._read_app_paths().get("ai_config_dir")
        if p:
            cands.append(os.path.abspath(os.path.expanduser(str(p))))
    except Exception:
        pass
    appdata = os.environ.get("APPDATA", "")
    cands.append(os.path.join(appdata, "com.amverge.cli") if appdata else os.path.join(os.path.expanduser("~"), ".config", "com.amverge.cli"))
    for c in cands:
        if os.path.normcase(c) != os.path.normcase(mine) and os.path.isdir(c) and c not in out:
            out.append(c)
    return out


def size_of(p):
    return dir_size(p) if os.path.isdir(p) else (os.path.getsize(p) if os.path.exists(p) else 0)


def finish(e, files):
    """installed size, or where AMVerge has it"""
    if e.get("installed"):
        e["disk"] = sum(size_of(f) for f in files)
        return e
    mine = cfg_dir()
    if not mine or not files:
        return e
    for other in amv_dirs():
        pairs = []
        for f in files:
            try:
                rel = os.path.relpath(f, mine)
            except ValueError:
                pairs = []
                break
            if rel.startswith(".."):
                pairs = []
                break
            src = os.path.join(other, rel)
            if not (os.path.isdir(src) and os.listdir(src)) and not (os.path.isfile(src) and os.path.getsize(src) > 0):
                pairs = []
                break
            pairs.append((src, f))
        if pairs:
            e["elsewhere"] = pairs[0][0]
            e["_pairs"] = pairs
            break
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
        out.append(finish(e, [p]))
    return out


def upscale_entries():
    """every upscaler AMVerge knows: PyTorch models (.pth), ArtCNN (ONNX) and the Anime4K shaders"""
    out = []
    try:
        from amverge.core.upscaling.registry import UPSCALE_REGISTRY
        from amverge.core.upscaling.weight_loader import get_weight_path
    except Exception as ex:
        for k, n in (("fallin_soft", "Fallin Soft"), ("fallin_strong", "Fallin Strong"), ("shufflecugan", "ShuffleCUGAN")):
            out.append({"id": "upscale:" + k, "group": "Upscale", "name": n, "installed": False, "missing": "amverge (%s)" % ex.__class__.__name__})
        return out
    try:
        from amverge.core.upscaling import artcnn as AC
    except Exception:
        AC = None
    try:
        from amverge.core.upscaling import anime4k as A4
    except Exception:
        A4 = None
    for k, m in UPSCALE_REGISTRY.items():
        meth = m.get("method")
        e = {"id": "upscale:" + k, "group": "Upscale", "name": m.get("name", k), "note": m.get("description", "") or m.get("credit", ""),
             "size": m.get("size_bytes") or 0, "scales": m.get("scales") or [2, 4], "method": meth, "installed": False}
        files = []
        if meth == "ml":
            p = get_weight_path(k)
            files = [p]
            e.update(path=p, hash=m.get("hash"), installed=os.path.exists(p))
        elif meth == "onnx":
            if AC is None:
                e["missing"] = "ArtCNN support in amverge"
            else:
                files = [os.path.join(AC.get_artcnn_dir(), f) for f in [m.get("file")] + ([m["chroma_file"]] if m.get("chroma_file") else []) if f]
                e.update(path=files[0] if files else "", installed=bool(files) and all(os.path.exists(f) for f in files))
                if not has("onnxruntime"):
                    e["missing"] = "onnxruntime"
        elif meth == "shader":
            if A4 is None:
                e["missing"] = "Anime4K support in amverge"
            else:
                d = A4.get_shader_dir()
                files = [d]
                e.update(path=d, installed=bool(A4.is_anime4k_downloaded()))
        else:
            continue
        out.append(finish(e, files))
    return out


# ---------- slow motion: GMFSS Fortuna + RIFE 4.6 ----------
VFI = {
    "pkg": "vsgmfss_fortuna",
    "version": "1.0.0",
    "url": "https://files.pythonhosted.org/packages/b3/85/e358dc27ea7167df25cbfc79a2d98b6ce3aaaf31b107ee83374125521b40/vsgmfss_fortuna-1.0.0-py3-none-any.whl",
    "json": "https://pypi.org/pypi/vsgmfss-fortuna/1.0.0/json",
    "sha256": "b46909bc313bf569e106c791abf040bcdd8c1a9d5127b334caf3dd6ed9e86237",
    "size": 102596686,
    "need": ["GMFSS.py", "IFNet_HDv3.py", "gmflow/gmflow.py", "models/rife.pkl", "models/flownet.pkl", "models/feat_union.pkl",
             "models/metric_union.pkl", "models/fusionnet_union.pkl"],
}


def vfi_dir():
    d = os.environ.get("TFROG_VFI_DIR")
    if d:
        return d
    base = cfg_dir() or os.path.join(os.path.expanduser("~"), ".cache", "library-for-after-effects")
    return os.path.join(base, "vfi")


def vfi_entry():
    d = os.path.join(vfi_dir(), VFI["pkg"])
    e = {"id": "vfi:gmfss", "group": "Slow motion", "name": "GMFSS Fortuna + RIFE 4.6", "size": VFI["size"],
         "note": "anime frame interpolation · vsgmfss_fortuna %s (MIT)" % VFI["version"], "path": d, "installed": False}
    if all(os.path.isfile(os.path.join(d, f)) for f in VFI["need"]):
        e["installed"] = True
        e["disk"] = dir_size(d)
    if not has("torch"):
        e["missing"] = "torch"
    return e


def _open_url(url):
    """the system's certificates first (Windows: its certificate store), else certifi's"""
    import ssl
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "Library-for-After-Effects"})
    try:
        return urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context())
    except Exception as ex:  # noqa: BLE001
        if "CERTIFICATE" not in str(ex).upper():
            raise
        import certifi
        return urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context(cafile=certifi.where()))


def download_vfi(force):
    import zipfile
    root = vfi_dir()
    os.makedirs(root, exist_ok=True)
    dst = os.path.join(root, VFI["pkg"])
    if force and os.path.isdir(dst):
        shutil.rmtree(dst, ignore_errors=True)
    whl = os.path.join(root, "download.whl.part")
    url = VFI["url"]
    try:
        _open_url(url).close()
    except Exception:  # noqa: BLE001 - the file moved: ask PyPI where it is now (same checksum)
        with _open_url(VFI["json"]) as r:
            j = json.loads(r.read().decode("utf-8"))
        url = next(u["url"] for u in j["urls"] if u["digests"]["sha256"] == VFI["sha256"])
    h = hashlib.sha256()
    got = 0
    last = 0
    with _open_url(url) as r, open(whl, "wb") as f:
        total = int(r.headers.get("Content-Length") or VFI["size"])
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
            h.update(b)
            got += len(b)
            if time.time() - last > 0.3:
                last = time.time()
                emit(got * 95.0 / max(1, total), "Downloading the slow motion models … %d / %d MB" % (got >> 20, total >> 20))
    if h.hexdigest() != VFI["sha256"]:
        os.remove(whl)
        raise RuntimeError("the download is damaged (checksum) - try again")
    emit(96, "Unpacking …")
    tmp = dst + ".part"
    shutil.rmtree(tmp, ignore_errors=True)
    with zipfile.ZipFile(whl) as z:
        for n in z.namelist():
            lic = n.endswith("/licenses/LICENSE")
            if not (n.startswith(VFI["pkg"] + "/") or lic) or n.endswith("/") or ".." in n:
                continue
            rel = "LICENSE" if lic else n[len(VFI["pkg"]) + 1:]
            if rel == "__init__.py" or rel == "softsplat.py":
                continue  # the VapourSynth / CuPy parts are not used
            p = os.path.join(tmp, *rel.split("/"))
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with z.open(n) as fi, open(p, "wb") as fo:
                shutil.copyfileobj(fi, fo)
    with open(os.path.join(tmp, "library.json"), "w", encoding="utf-8") as f:
        json.dump({"package": VFI["pkg"], "version": VFI["version"], "sha256": VFI["sha256"], "source": url}, f)
    shutil.rmtree(dst, ignore_errors=True)
    os.replace(tmp, dst)
    os.remove(whl)
    emit(100, "Slow motion models ready")


def all_models():
    return [siglip_entry(), transnet_entry()] + depth_entries() + upscale_entries() + [vfi_entry()]


def public(e):
    return {k: v for k, v in e.items() if not k.startswith("_")}


def find(mid):
    for e in all_models():
        if e["id"] == mid:
            return e
    raise SystemExit(json.dumps({"ok": False, "error": "unknown model " + mid}))


def copy_from(pairs, name):
    total = max(1, sum(size_of(s) for s, _ in pairs))
    done = 0
    for src, dst in pairs:
        if os.path.isdir(src):
            shutil.copytree(src, dst, dirs_exist_ok=True)
            done += size_of(src)
            continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        tmp = dst + ".part"
        with open(src, "rb") as fi, open(tmp, "wb") as fo:
            last = 0
            while True:
                b = fi.read(1 << 22)
                if not b:
                    break
                fo.write(b)
                done += len(b)
                if time.time() - last > 0.3:
                    last = time.time()
                    emit(done * 100.0 / total, "Copying %s from AMVerge … %d / %d MB" % (name, done >> 20, total >> 20))
        os.replace(tmp, dst)
    emit(100, name + " copied from AMVerge")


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
    if mid == "vfi:gmfss":
        return download_vfi(force)
    if e.get("_pairs") and not force and not e.get("installed"):
        return copy_from(e["_pairs"], e["name"])
    cb = lambda p, m: emit(p, m)  # noqa: E731
    if mid.startswith("upscale:") and e.get("method") == "onnx":
        from amverge.core.upscaling.artcnn import download_artcnn
        if force and e.get("path") and os.path.exists(e["path"]):
            os.remove(e["path"])
        download_artcnn(mid.split(":", 1)[1], progress_cb=cb)
        emit(100, e["name"] + " ready")
        return
    if mid.startswith("upscale:") and e.get("method") == "shader":
        from amverge.core.upscaling.anime4k import download_anime4k_shaders
        if force and e.get("path") and os.path.isdir(e["path"]):
            shutil.rmtree(e["path"], ignore_errors=True)
        download_anime4k_shaders(progress_cb=cb)
        emit(100, e["name"] + " ready")
        return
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
    if mid == "vfi:gmfss":
        if p and os.path.isdir(p):
            shutil.rmtree(p, ignore_errors=True)
        return
    if mid == "siglip":
        if p and os.path.isdir(p):
            shutil.rmtree(p, ignore_errors=True)
    elif mid.startswith("upscale:") and e.get("method") == "shader":
        if p and os.path.isdir(p):
            shutil.rmtree(p, ignore_errors=True)
    elif mid.startswith("upscale:") and e.get("method") == "onnx":
        if p and os.path.exists(p):
            os.remove(p)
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
            res = {"ok": True, "models": [public(e) for e in all_models()], "packages": {m: has(m) for m in ("torch", "transformers", "amverge", "spandrel", "transnetv2_pytorch", "cv2", "onnxruntime")}}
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
