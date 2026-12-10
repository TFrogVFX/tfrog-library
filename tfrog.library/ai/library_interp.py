"""Library (tfrog) - AI slow motion / smoother motion for anime (frame interpolation).

  python library_interp.py <input> <output> --ffmpeg <ffmpeg> [options]

Models (one download, library_models.py download vfi:gmfss):
  rife   RIFE 4.6 - fast
  gmfss  GMFSS Fortuna (union) - best for anime, slower
Both come from the vsgmfss_fortuna package (MIT, HolyWu; GMFSS_Fortuna by 98mxr, RIFE by hzwer, GMFlow by
Haofei Xu). Only its network code and weights are used - not its VapourSynth part, not CuPy.

Anime is drawn "on twos / threes": a drawing stays for 2-3 frames. Interpolating such a video as it is keeps
the stutter. So:
  1. repeated drawings are found (they are not new pictures),
  2. only the real changes are interpolated (with the right in-between times),
  3. the result is made at the new frame rate / slow motion factor.
Never across a scene cut (TransNetV2 when installed, plus a picture comparison). A drawing that stays longer
than a few frames is a hold - it stays still and only moves in the last steps before the next drawing.

Options
  --model rife|gmfss
  --models <dir>           the folder with vsgmfss_fortuna/ in it
  --mode slow|fps          slow: factor x the frames, same length (After Effects stretches the layer)
                           fps: a new frame rate (24 -> 60), same length
  --factor 2|4|8           --fps 60
  --start <frame>          --frames <n>        only that part of the input (frames counted from 0)
  --start-s <sec>          --dur-s <sec>       the same in seconds
  --dup <float>            how different a picture must be to be a new drawing (0 = every frame counts)
  --hold <n>               a drawing that stays longer than n frames is a hold (default fps/6)
  --cuts auto|simple|none  auto: TransNetV2 if installed + picture comparison
  --codec prores|h264      --crf 14     --fast (quick H.264 for a test)
  --audio                  keep the sound (fps mode)
  --scale 1.0              resolution of the motion estimation (0.5 for 4K)
  --fp16 auto|0|1          --cpu
  --live <jpg>             a picture of the result every few seconds

stderr: PROGRESS|<percent>|<message>, FRAMES|<done>|<total>, PREVIEW_FRAME|0|<jpg>|<n>
stdout: the result as the last line - {"ok": true, ...}

  python library_interp.py --serve
One job after another, the model stays loaded in between (a queue of clips, test runs): a job per line on stdin
{"id": 1, "args": ["<input>", "<output>", "--ffmpeg", ...]}, its result on stdout {"id": 1, "ok": true, ...}
(progress on stderr as above). {"cmd": "quit"} or the end of stdin ends it.
"""
import bisect
import json
import math
import os
import subprocess
import sys
import time
import types
from fractions import Fraction

import numpy as np

PKG = "vsgmfss_fortuna"
STATE = {"t": 0.0}
SERVE = {"on": False, "tn": None}   # --serve: the TransNetV2 model is kept too
ENGINES = {}                         # --serve: the interpolation model of the last job


def out(pct, msg):
    print("PROGRESS|%d|%s" % (max(0, min(100, int(pct))), msg), file=sys.stderr, flush=True)


def frames_line(done, total):
    print("FRAMES|%d|%d" % (done, total), file=sys.stderr, flush=True)


def log(msg):
    print(str(msg), file=sys.stderr, flush=True)


def arg(a, name, default=None, cast=str):
    if name in a:
        i = a.index(name)
        if i + 1 < len(a):
            return cast(a[i + 1])
    return default


# ------------------------------------------------------------------ probe
def snap_fps(f):
    """23.98 -> 24000/1001 and so on (ffmpeg prints rounded rates)"""
    for k in (24, 25, 30, 48, 50, 60, 120):
        q = Fraction(k * 1000, 1001)
        if abs(float(f) - float(q)) < 0.006:
            return q
        if abs(float(f) - k) < 0.006:
            return Fraction(k)
    return Fraction(f).limit_denominator(1001)


def probe(ffprobe, ffmpeg, path):
    info = {"w": 0, "h": 0, "fps": Fraction(24000, 1001), "nb": 0, "dur": 0.0, "space": "", "range": "", "audio": False}
    if ffprobe:
        try:
            r = subprocess.run([ffprobe, "-v", "error", "-show_entries",
                                "stream=codec_type,width,height,r_frame_rate,avg_frame_rate,nb_frames,color_space,color_range:format=duration",
                                "-of", "json", path], capture_output=True, timeout=120)
            j = json.loads(r.stdout.decode("utf-8", "replace") or "{}")
            vs = [s for s in j.get("streams", []) if s.get("codec_type") == "video"]
            info["audio"] = any(s.get("codec_type") == "audio" for s in j.get("streams", []))
            if vs:
                s = vs[0]
                info["w"], info["h"] = int(s.get("width") or 0), int(s.get("height") or 0)
                for k in ("r_frame_rate", "avg_frame_rate"):
                    v = s.get(k) or ""
                    try:
                        f = Fraction(v)
                        if 1 <= f <= 1000:
                            info["fps"] = snap_fps(f)
                            break
                    except (ValueError, ZeroDivisionError):
                        pass
                try:
                    info["nb"] = int(s.get("nb_frames") or 0)
                except ValueError:
                    pass
                info["space"] = s.get("color_space") or ""
                info["range"] = s.get("color_range") or ""
            try:
                info["dur"] = float((j.get("format") or {}).get("duration") or 0)
            except ValueError:
                pass
        except Exception as ex:  # noqa: BLE001
            log("ffprobe: %s" % ex)
    if not info["w"]:
        import re
        r = subprocess.run([ffmpeg, "-hide_banner", "-i", path], capture_output=True, timeout=120)
        txt = r.stderr.decode("utf-8", "replace")
        m = re.search(r"Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})", txt)
        if m:
            info["w"], info["h"] = int(m.group(1)), int(m.group(2))
        m = re.search(r"([\d.]+) fps", txt) or re.search(r"([\d.]+) tbr", txt)
        if m:
            info["fps"] = snap_fps(Fraction(m.group(1)))
        m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", txt)
        if m:
            info["dur"] = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
        info["audio"] = bool(re.search(r"Stream #[^\n]*Audio:", txt))
    if not info["w"]:
        raise RuntimeError("Could not read the video")
    return info


def matrix_of(info):
    s = info["space"]
    if s in ("bt709",):
        return "bt709"
    if s in ("bt470bg", "smpte170m", "bt601"):
        return "bt601"
    if s.startswith("bt2020"):
        return "bt2020"
    return "bt709" if info["h"] >= 600 else "bt601"


def seek_args(start, fps):
    if start <= 0:
        return []
    # half a frame early: that frame is in, the one before is not
    return ["-ss", "%.6f" % max(0.0, (start - 0.5) / float(fps))]


# ------------------------------------------------------------------ pass 1: what changes where
def analyse(a, ffmpeg, path, info, start, count, dup_th, cut_mode, device):
    w, h = info["w"], info["h"]
    aw = min(320, w - w % 2)
    ah = max(2, int(round(h * aw / float(w) / 2)) * 2)
    cmd = [ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error"] + seek_args(start, info["fps"]) + ["-i", path]
    if count:
        cmd += ["-frames:v", str(count)]
    cmd += ["-an", "-sn", "-dn", "-vf", "scale=%d:%d:flags=area" % (aw, ah), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=10 ** 7)
    nbytes = aw * ah * 3
    try:
        import cv2  # noqa
    except Exception:  # noqa: BLE001
        cv2 = None
    want_tn = cut_mode == "auto"
    small, mad_prev, hist_d, key_d = [], [], [], []
    g_prev, h_prev, g_key = None, None, None
    bs = 16
    hb, wb = ah // bs * bs, aw // bs * bs
    expect = count or max(1, int(round(info["dur"] * float(info["fps"])))) or 1
    n = 0
    while True:
        buf = p.stdout.read(nbytes)
        if not buf or len(buf) < nbytes:
            break
        rgb = np.frombuffer(buf, np.uint8).reshape(ah, aw, 3)
        g = rgb.astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)
        hist = np.histogram(g, bins=32, range=(0, 256))[0].astype(np.float32)
        hist /= max(1.0, hist.sum())
        if want_tn:
            if cv2 is not None:
                small.append(cv2.resize(rgb, (48, 27), interpolation=cv2.INTER_AREA))
            else:
                ys = (np.arange(27) * ah // 27)
                xs = (np.arange(48) * aw // 48)
                small.append(rgb[ys][:, xs])
        if g_prev is None:
            mad_prev.append(255.0)
            hist_d.append(1.0)
            key_d.append(255.0)
            g_key = g
        else:
            mad_prev.append(float(np.abs(g - g_prev).mean()))
            hist_d.append(float(np.abs(hist - h_prev).sum() * 0.5))
            d = np.abs(g[:hb, :wb] - g_key[:hb, :wb]).reshape(hb // bs, bs, wb // bs, bs).mean(axis=(1, 3))
            kd = float(d.max()) if d.size else float(np.abs(g - g_key).mean())
            key_d.append(kd)
            if kd > dup_th:
                g_key = g
        g_prev, h_prev = g, hist
        n += 1
        if n % 25 == 0:
            out(8.0 * min(1.0, n / float(expect)), "Looking at the frames")
            frames_line(n, max(n, expect))
    p.wait()
    if n == 0:
        err = p.stderr.read().decode("utf-8", "replace").strip().splitlines()
        raise RuntimeError("Could not read the video: %s" % (err[-1] if err else "no frames"))

    mad_prev = np.array(mad_prev, np.float32)
    hist_d = np.array(hist_d, np.float32)
    key_d = np.array(key_d, np.float32)

    # scene cuts: a big change of the whole picture (and of its brightness distribution)
    cuts = set()
    if cut_mode != "none":
        for i in range(1, n):
            if (hist_d[i] > 0.45 and mad_prev[i] > 20) or mad_prev[i] > 55:
                cuts.add(i)
    tn_used = False
    if want_tn and n > 1:
        tn = transnet_cuts(np.stack(small), device)
        if tn is not None:
            tn_used = True
            # TransNetV2 sees the real cuts - the comparison only adds very hard changes (flash frames)
            cuts = set(i for i in cuts if mad_prev[i] > 55) | tn
    out(10, "Planning the in-between frames")
    new = key_d > dup_th if dup_th > 0 else np.ones(n, bool)
    new[0] = True
    for c in cuts:
        new[c] = True
    return {"n": n, "new": new, "cuts": sorted(cuts), "tn": tn_used}


def transnet_cuts(frames, device):
    try:
        import importlib.util
        if importlib.util.find_spec("transnetv2_pytorch") is None:
            return None
        import torch
        from transnetv2_pytorch import TransNetV2
        out(8, "Finding scene cuts (TransNetV2)")
        old = sys.stdout
        sys.stdout = sys.stderr  # it prints - stdout is for the result
        m = None
        try:
            dev = "cuda" if device == "cuda" else "cpu"
            if SERVE["on"] and SERVE["tn"] and SERVE["tn"][0] == dev:
                m = SERVE["tn"][1]
            else:
                m = TransNetV2(device=dev)
                m.eval()
                if SERVE["on"]:
                    SERVE["tn"] = (dev, m)
            with torch.no_grad():
                pred, _ = m.predict_frames(torch.from_numpy(frames).to(m.device), quiet=True)
            p = pred.float().cpu().numpy()
        finally:
            sys.stdout = old
            if not SERVE["on"]:
                m = None
            torch.use_deterministic_algorithms(False)
            torch.backends.cudnn.deterministic = False
            torch.backends.cudnn.benchmark = True
            if device == "cuda":
                torch.cuda.empty_cache()
        scenes = TransNetV2.predictions_to_scenes(p, 0.5)
        return set(int(s[0]) for s in scenes[1:] if int(s[0]) > 0)
    except Exception as ex:  # noqa: BLE001
        log("TransNetV2 not used: %s" % ex)
        return None


# ------------------------------------------------------------------ the timing
class Plan:
    """For a position u (in input frames, float): which two drawings and how far between them."""

    def __init__(self, n, new, cuts, hold):
        self.n = n
        starts = [0] + [c for c in cuts if 0 < c < n]
        starts = sorted(set(starts))
        self.starts = starts
        self.keys = []
        self.step = []
        for si, s in enumerate(starts):
            e = starts[si + 1] if si + 1 < len(starts) else n
            k = [i for i in range(s, e) if new[i]]
            if not k or k[0] != s:
                k = [s] + k
            gaps = [b - a for a, b in zip(k, k[1:]) if b - a <= hold]
            st = int(np.median(gaps)) if gaps else 1
            self.keys.append(k)
            self.step.append(max(1, st))
        self.hold = hold

    def at(self, u):
        u = min(max(0.0, u), self.n - 1)
        i = int(math.floor(u + 1e-6))
        si = bisect.bisect_right(self.starts, i) - 1
        K = self.keys[si]
        p = bisect.bisect_right(K, u + 1e-6) - 1
        ka = K[max(0, p)]
        if p + 1 >= len(K):
            return ka, ka, 0.0          # last drawing of the scene: stays
        kb = K[p + 1]
        g = kb - ka
        if g <= self.hold:
            t = (u - ka) / float(g)
        else:                           # a hold: still, then moves in the last steps
            st = min(self.step[si], g)
            t0 = kb - st
            t = 0.0 if u <= t0 else (u - t0) / float(st)
        if t < 1e-3:
            return ka, ka, 0.0
        if t > 1 - 1e-3:
            return kb, kb, 0.0
        return ka, kb, t


# ------------------------------------------------------------------ soft splatting in plain PyTorch
def _splat(x, flow):
    """forward-warps x (B,C,H,W) by flow (B,2,H,W) - bilinear, summed"""
    import torch
    b, c, h, w = x.shape
    out = x.new_zeros(b, h * w, c)
    gy, gx = torch.meshgrid(torch.arange(h, device=x.device, dtype=x.dtype), torch.arange(w, device=x.device, dtype=x.dtype), indexing="ij")
    for bi in range(b):
        fx = gx + flow[bi, 0]
        fy = gy + flow[bi, 1]
        x0 = torch.floor(fx)
        y0 = torch.floor(fy)
        src = x[bi].reshape(c, -1).t()
        for dx in (0, 1):
            for dy in (0, 1):
                xi = x0 + dx
                yi = y0 + dy
                wt = (1 - (fx - xi).abs()) * (1 - (fy - yi).abs())
                ok = (xi >= 0) & (xi < w) & (yi >= 0) & (yi < h) & (wt > 0)
                ok = ok.reshape(-1)
                if not bool(ok.any()):
                    continue
                idx = (yi * w + xi).reshape(-1)[ok].long()
                out[bi].index_add_(0, idx, src[ok] * wt.reshape(-1)[ok].unsqueeze(1))
    return out.permute(0, 2, 1).reshape(b, c, h, w)


def softsplat(tenIn, tenFlow, tenMetric, strMode):
    mode = strMode.split("-")
    dt = tenIn.dtype
    x = tenIn.float()
    f = tenFlow.float()
    if mode[0] == "avg":
        x = torch_cat([x, x.new_ones([x.shape[0], 1, x.shape[2], x.shape[3]])])
    elif mode[0] == "linear":
        m = tenMetric.float()
        x = torch_cat([x * m, m])
    elif mode[0] == "soft":
        m = tenMetric.float().clamp(max=60).exp()
        x = torch_cat([x * m, m])
    o = _splat(x, f)
    if mode[0] in ("avg", "linear", "soft"):
        nrm = o[:, -1:]
        sub = mode[1] if len(mode) > 1 else "addeps"
        if sub == "zeroeps":
            nrm = nrm.masked_fill(nrm == 0, 1.0)
        elif sub == "clipeps":
            nrm = nrm.clip(1e-7, None)
        else:
            nrm = nrm + 1e-7
        o = o[:, :-1] / nrm
    return o.to(dt)


def torch_cat(lst):
    import torch
    return torch.cat(lst, 1)


# ------------------------------------------------------------------ the models
def load_pkg(models):
    d = os.path.join(models, PKG)
    if not os.path.isfile(os.path.join(d, "GMFSS.py")) or not os.path.isfile(os.path.join(d, "models", "rife.pkl")):
        raise RuntimeError("The slow motion models are not downloaded yet")
    m = types.ModuleType(PKG)
    m.__path__ = [d]
    m.__file__ = os.path.join(d, "__init__.py")
    sys.modules[PKG] = m          # its __init__ (VapourSynth, TensorRT) is never run
    s = types.ModuleType(PKG + ".softsplat")
    s.softsplat = softsplat       # instead of the CuPy version
    sys.modules[PKG + ".softsplat"] = s
    return d


class Engine:
    def __init__(self, kind, models, device, fp16, scale):
        import torch
        import torch.nn.functional as F
        self.torch, self.F = torch, F
        self.kind = kind
        self.dev = torch.device(device)
        self.fp16 = fp16
        self.dtype = torch.half if fp16 else torch.float
        self.scale = scale
        d = load_pkg(models)
        md = os.path.join(d, "models")
        if kind == "gmfss":
            from vsgmfss_fortuna.GMFSS import GMFSS
            self.net = GMFSS(md, "union", scale, False)
            if scale != 1.0:
                self.net.ifnet.scale_list = [x / scale for x in self.net.ifnet.scale_list]
        else:
            from vsgmfss_fortuna.IFNet_HDv3 import IFNet
            self.net = IFNet(False)
            self.net.load_state_dict(torch.load(os.path.join(md, "rife.pkl"), map_location="cpu"))
            if scale != 1.0:
                self.net.scale_list = [x / scale for x in self.net.scale_list]
        self.net.eval().to(self.dev)
        if fp16:
            self.net.half()
        self.mult = max(64, int(64 / scale))
        self._reuse = None

    def tensor(self, rgb):
        t = self.torch.from_numpy(np.ascontiguousarray(rgb)).to(self.dev).permute(2, 0, 1).unsqueeze(0)
        t = t.to(self.dtype) / 255.0
        h, w = rgb.shape[:2]
        ph = int(math.ceil(h / float(self.mult)) * self.mult)
        pw = int(math.ceil(w / float(self.mult)) * self.mult)
        if ph != h or pw != w:
            t = self.F.pad(t, (0, pw - w, 0, ph - h), mode="replicate")
        return t

    def frames(self, ta, tb, ts, pair, h, w):
        """the pictures between ta and tb at the times ts (0..1)"""
        torch = self.torch
        res = []
        with torch.inference_mode():
            if self.kind == "gmfss":
                if self._reuse is None or self._reuse[0] != pair:
                    self._reuse = (pair, self.net.reuse(ta, tb))
                r = self._reuse[1]
            for t in ts:
                tt = torch.full((1, 1, 1, 1), float(t), device=self.dev, dtype=self.dtype)
                if self.kind == "gmfss":
                    o = gmfss_at(self.net, ta, tb, tt, r)
                else:
                    o = self.net(ta, tb, tt)
                o = (o[0, :, :h, :w].float().clamp(0, 1) * 255.0 + 0.5).byte().permute(1, 2, 0).contiguous().cpu().numpy()
                res.append(o)
        return res


def gmfss_at(net, img0, img1, timestep, reuse):
    """GMFSS.forward with the flows and features of the pair made once (reuse) - for several times"""
    import torch.nn.functional as F
    import torch
    warp = softsplat
    flow01, flow10, metric0, metric1, fe0, fe1 = reuse
    feat11, feat12, feat13 = fe0
    feat21, feat22, feat23 = fe1
    F1t = timestep * flow01
    F2t = (1 - timestep) * flow10
    Z1t = timestep * metric0
    Z2t = (1 - timestep) * metric1
    i0 = F.interpolate(img0, scale_factor=0.5, mode="bilinear")
    I1t = warp(i0, F1t, Z1t, "soft")
    i1 = F.interpolate(img1, scale_factor=0.5, mode="bilinear")
    I2t = warp(i1, F2t, Z2t, "soft")
    rife = net.ifnet(i0, i1, timestep) if net.model_type == "union" else None
    feat1t1 = warp(feat11, F1t, Z1t, "soft")
    feat2t1 = warp(feat21, F2t, Z2t, "soft")
    F1td = F.interpolate(F1t, scale_factor=0.5, mode="bilinear") * 0.5
    Z1d = F.interpolate(Z1t, scale_factor=0.5, mode="bilinear")
    feat1t2 = warp(feat12, F1td, Z1d, "soft")
    F2td = F.interpolate(F2t, scale_factor=0.5, mode="bilinear") * 0.5
    Z2d = F.interpolate(Z2t, scale_factor=0.5, mode="bilinear")
    feat2t2 = warp(feat22, F2td, Z2d, "soft")
    F1tdd = F.interpolate(F1t, scale_factor=0.25, mode="bilinear") * 0.25
    Z1dd = F.interpolate(Z1t, scale_factor=0.25, mode="bilinear")
    feat1t3 = warp(feat13, F1tdd, Z1dd, "soft")
    F2tdd = F.interpolate(F2t, scale_factor=0.25, mode="bilinear") * 0.25
    Z2dd = F.interpolate(Z2t, scale_factor=0.25, mode="bilinear")
    feat2t3 = warp(feat23, F2tdd, Z2dd, "soft")
    x = torch.cat([i0, I1t, I2t, i1] if net.model_type == "base" else [I1t, rife, I2t], dim=1)
    o = net.fusionnet(x, torch.cat([feat1t1, feat2t1], dim=1), torch.cat([feat1t2, feat2t2], dim=1), torch.cat([feat1t3, feat2t3], dim=1))
    return torch.clamp(o, 0, 1)


# ------------------------------------------------------------------ main
def engine(kind, models, device, fp16, scale):
    """the interpolation model - with --serve the one of the last job again when it is the same"""
    key = (kind, os.path.normpath(models or ""), device, bool(fp16), float(scale))
    eng = ENGINES.get(key)
    if eng is None:
        if ENGINES:
            ENGINES.clear()  # one model on the graphics card at a time
            free_gpu()
        eng = Engine(kind, models, device, fp16, scale)
        if SERVE["on"]:
            ENGINES[key] = eng
    else:
        log("%s still loaded - no loading" % kind)
    eng._reuse = None
    return eng


def free_gpu():
    try:
        import gc
        gc.collect()
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001
        pass


def main():
    if "--serve" in sys.argv[1:]:
        serve()
        return
    res = run_job(sys.argv[1:])
    sys.stdout.write(json.dumps(res) + "\n")
    sys.stdout.flush()


def serve():
    SERVE["on"] = True
    reply = sys.stdout
    sys.stdout = sys.stderr  # stray prints must not break the replies
    stdin = sys.stdin.buffer
    while True:
        line = stdin.readline()
        if not line:
            break
        try:
            req = json.loads(line.decode("utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if req.get("cmd") == "quit":
            break
        STATE["t"] = 0.0
        res = run_job([str(x) for x in req.get("args") or []])
        res["id"] = req.get("id")
        for eng in ENGINES.values():
            eng._reuse = None  # the model stays, the pictures of the job go
        free_gpu()
        reply.write(json.dumps(res) + "\n")
        reply.flush()


def run_job(a):
    src, dst = a[0], a[1]
    ffmpeg = arg(a, "--ffmpeg", "ffmpeg")
    ffprobe = arg(a, "--ffprobe", "")
    model = arg(a, "--model", "gmfss")
    models = arg(a, "--models", "")
    mode = arg(a, "--mode", "slow")
    factor = max(1, arg(a, "--factor", 2, int))
    tfps = arg(a, "--fps", "60")
    start = max(0, arg(a, "--start", 0, int))
    count = max(0, arg(a, "--frames", 0, int))
    dup_th = arg(a, "--dup", 3.0, float)
    cut_mode = arg(a, "--cuts", "auto")
    codec = arg(a, "--codec", "prores")
    crf = arg(a, "--crf", "14")
    fast = "--fast" in a
    audio = "--audio" in a
    scale = arg(a, "--scale", 1.0, float)
    fp16o = arg(a, "--fp16", "auto")
    live = arg(a, "--live", "")
    res = {"ok": False}
    enc = dec = None
    try:
        import torch
        device = "cuda" if torch.cuda.is_available() and "--cpu" not in a else "cpu"
        if device == "cuda":
            torch.backends.cudnn.benchmark = True
            torch.backends.cuda.matmul.allow_tf32 = True
            torch.backends.cudnn.allow_tf32 = True
        fp16 = device == "cuda" if fp16o == "auto" else fp16o == "1"

        out(0, "Reading the video")
        info = probe(ffprobe, ffmpeg, src)
        fps = info["fps"]
        # a part given in seconds (In / Out in the panel, the part of an AE layer)
        ss, ds = arg(a, "--start-s", None, float), arg(a, "--dur-s", None, float)
        if ss is not None and ss > 0:
            start = int(round(ss * float(fps)))
        if ds is not None and ds > 0:
            count = max(2, int(round(ds * float(fps))))
        hold = arg(a, "--hold", max(3, int(round(float(fps) / 6.0))), int)
        an = analyse(a, ffmpeg, src, info, start, count, dup_th, cut_mode, device)
        n = an["n"]
        plan = Plan(n, an["new"], an["cuts"], hold)

        if mode == "fps":
            try:
                tf = Fraction(tfps).limit_denominator(1001)
            except ValueError:
                tf = Fraction(60)
            # 23.976 -> 59.94 (not 60): NTSC rates stay NTSC
            if fps.denominator == 1001 and tf.denominator == 1:
                tf = tf * Fraction(1000, 1001)
            ofps = tf
        else:
            ofps = fps * factor
        m_out = int(math.floor(n * ofps / fps + 1e-6))
        step_u = fps / ofps

        w, h = info["w"], info["h"]
        mat = matrix_of(info)
        rng = "pc" if info["range"] in ("pc", "jpeg") else "tv"
        dec = subprocess.Popen([ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error"] + seek_args(start, fps) + ["-i", src] +
                               (["-frames:v", str(n)] if count or start else []) +
                               ["-an", "-sn", "-dn", "-vf", "scale=in_color_matrix=%s:in_range=%s:flags=accurate_rnd+full_chroma_int,format=rgb24" % (mat, rng),
                                "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=10 ** 8)
        ocmd = [ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
                "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (w, h), "-r", "%d/%d" % (ofps.numerator, ofps.denominator), "-i", "-"]
        keep_audio = audio and info["audio"] and mode == "fps"
        if keep_audio:
            ocmd += seek_args(start, fps) + ["-t", "%.6f" % (n / float(fps)), "-i", src, "-map", "0:v", "-map", "1:a?"]
        omat = "bt709" if mat in ("bt709", "bt2020") else "bt601"
        vf = "scale=out_color_matrix=%s:out_range=tv:flags=accurate_rnd+full_chroma_int" % omat
        tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"] if omat == "bt709" else \
            ["-colorspace", "smpte170m", "-color_primaries", "smpte170m", "-color_trc", "smpte170m"]
        if codec == "prores" and not fast:
            ocmd += ["-vf", vf + ",format=yuv422p10le", "-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le"]
            if keep_audio:
                ocmd += ["-c:a", "pcm_s16le"]
        else:
            ocmd += ["-vf", vf + ",format=yuv420p", "-c:v", "libx264", "-preset", "veryfast" if fast else "medium", "-crf", "18" if fast else str(crf),
                     "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
            if keep_audio:
                ocmd += ["-c:a", "aac", "-b:a", "256k"]
        ocmd += tags + [dst]
        enc = subprocess.Popen(ocmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=10 ** 8)

        out(10, "Loading %s" % ("GMFSS Fortuna" if model == "gmfss" else "RIFE"))
        eng = engine(model, models, device, fp16, scale)
        if device != "cuda":
            log("no CUDA graphics card - this runs on the CPU and is very slow")

        nbytes = w * h * 3
        cache = {}          # input frame -> picture (only the drawings are kept, not their repeats)
        tens = {}           # input frame -> tensor
        need = set(k for K in plan.keys for k in K)
        nxt = [0]

        def frame(i):
            while nxt[0] <= i:
                buf = dec.stdout.read(nbytes)
                if not buf or len(buf) < nbytes:
                    raise RuntimeError("the video ended early (frame %d of %d)" % (nxt[0], n))
                if nxt[0] in need or nxt[0] == i:
                    cache[nxt[0]] = np.frombuffer(bytearray(buf), np.uint8).reshape(h, w, 3)
                nxt[0] += 1
            return cache[i]

        def tensor(i):
            if i not in tens:
                tens[i] = eng.tensor(frame(i))
            return tens[i]

        t0 = time.time()
        last_live = 0.0
        made = 0
        j = 0
        while j < m_out:
            u = float(j * step_u)
            ka, kb, t = plan.at(u)
            # every output frame between the same two drawings in one go
            js, ts = [j], [t]
            while j + len(js) < m_out:
                ja, jb, jt = plan.at(float((j + len(js)) * step_u))
                if (ja, jb) != (ka, kb) or (ka == kb):
                    break
                js.append(j + len(js))
                ts.append(jt)
            lo = min(ka, kb)
            for k in [k for k in cache if k < lo]:
                del cache[k]
            for k in [k for k in tens if k < lo]:
                del tens[k]
            if ka == kb:
                pics = [frame(ka)]
            else:
                pics = eng.frames(tensor(ka), tensor(kb), ts, (ka, kb), h, w)
                made += len(pics)
            for pic in pics:
                enc.stdin.write(pic.tobytes())
            j += len(pics)
            now = time.time()
            if now - STATE["t"] > 0.4 or j >= m_out:
                STATE["t"] = now
                out(10 + 90 * j / float(m_out), "Frame %d of %d" % (j, m_out))
                frames_line(j, m_out)
            if live and now - last_live > 2.5:
                last_live = now
                try:
                    import cv2
                    tmp = live + ".tmp.jpg"
                    cv2.imwrite(tmp, pics[-1][:, :, ::-1], [int(cv2.IMWRITE_JPEG_QUALITY), 85])
                    os.replace(tmp, live)
                    print("PREVIEW_FRAME|0|%s|%d" % (live, j), file=sys.stderr, flush=True)
                except Exception:  # noqa: BLE001
                    pass
        enc.stdin.close()
        rc = enc.wait()
        if rc != 0:
            err = enc.stderr.read().decode("utf-8", "replace").strip().splitlines()
            raise RuntimeError("Saving failed: %s" % (err[-1] if err else "ffmpeg exit code %d" % rc))
        enc = None
        out(100, "Done")
        dups = int(n - int(np.count_nonzero(an["new"])))
        res = {"ok": True, "in": n, "out": m_out, "made": made, "fps": float(ofps), "fps_q": "%d/%d" % (ofps.numerator, ofps.denominator),
               "src_fps": float(fps), "start": start, "start_s": start / float(fps), "dur": n / float(fps), "keys": int(np.count_nonzero(an["new"])),
               "dups": dups, "cuts": len(an["cuts"]), "tn": an["tn"], "step": int(np.median(plan.step)) if plan.step else 1,
               "w": w, "h": h, "device": device, "secs": round(time.time() - t0, 1), "audio": keep_audio}
    except Exception as ex:  # noqa: BLE001
        msg = str(ex)
        if "out of memory" in msg.lower():
            msg = "The graphics card ran out of memory - try “Motion detail: Lower” (or close other programs that use the GPU)"
        res = {"ok": False, "error": msg if isinstance(ex, RuntimeError) else "%s: %s" % (ex.__class__.__name__, msg)}
    finally:
        for p in (dec, enc):
            if p is not None:
                try:
                    p.kill()
                except Exception:  # noqa: BLE001
                    pass
    if not res.get("ok"):
        try:
            if os.path.exists(dst):
                os.remove(dst)
        except OSError:
            pass
    return res


if __name__ == "__main__":
    main()
