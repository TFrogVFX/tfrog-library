"""Library (tfrog) - where the scenes of a video change, with TransNetV2 (the same as AMVerge).

  python library_scenes.py <video> [--threshold 0.5]

On stderr while it runs:
  PROGRESS|<percent>|<message>      0-100 for the whole detection
  FRAMES|<done>|<total>              frames looked at so far (total is an estimate until the end)
The result is the last line on stdout:
  {"ok": true, "frames": [[first, last], ...], "scenes": [[start_s, end_s], ...], "fps": 23.976, "total": 34100}
"frames" are frame numbers (counted from 0 like ffmpeg decodes them) - cutting by frame number is exact,
seconds are rounded.
"""
import json
import sys
import time

STATE = {"last": 0.0, "done": 0, "total": 0}


def out(pct, msg):
    print("PROGRESS|%d|%s" % (max(0, min(100, int(pct))), msg), file=sys.stderr, flush=True)


def frames_line(done, total):
    print("FRAMES|%d|%d" % (done, total), file=sys.stderr, flush=True)


def patch(M):
    """amverge reports 20-30 % for the whole decode - report the real share instead, with frame counts"""
    def emit(pct, msg):
        m = str(msg or "")
        if "frame info" in m:
            out(1, "Reading the video …")
        elif "Loading" in m:
            out(2, "Loading TransNetV2 …")
        elif m.startswith("Decoding"):
            out(95, "Last frames …")
        else:
            out(min(96, max(3, pct)), m)

    def loop(processed, total, base, span, prefix, last):
        tot = max(1, int(total) if total else 1)
        STATE["done"], STATE["total"] = int(processed), tot
        now = time.time()
        if now - STATE["last"] >= 0.25 or processed >= tot:
            STATE["last"] = now
            frames_line(processed, tot)
            out(3 + 92 * min(1.0, processed / tot), "Finding cuts")
        return last

    if hasattr(M, "emit_progress"):
        M.emit_progress = emit
    if hasattr(M, "_emit_loop_progress"):
        M._emit_loop_progress = loop
    if hasattr(M, "probe_video_frame_pts"):
        orig = M.probe_video_frame_pts

        def pts(*a, **k):
            out(96, "Reading the frame times …")
            return orig(*a, **k)
        M.probe_video_frame_pts = pts


def main():
    a = sys.argv[1:]
    path = a[0]
    th = 0.5
    if "--threshold" in a:
        th = float(a[a.index("--threshold") + 1])
    try:
        import amverge.core.detection.ai_scene_detection as M
        try:
            patch(M)
        except Exception:  # an amverge without these helpers: its own progress lines still come
            pass
        r = M.decode_and_detect_scenes(path, th)
        secs = r[0] if isinstance(r, tuple) else r
        frames = r[1] if isinstance(r, tuple) and len(r) > 1 else None
        fps = None
        try:
            fps = float(M.probe_video_fps(path))
        except Exception:
            try:
                from amverge.core.video.probe_utils import probe_video_fps
                fps = float(probe_video_fps(path))
            except Exception:
                pass
        res = {"ok": True, "scenes": [[float(s), float(e)] for s, e in list(secs)], "fps": fps}
        if frames is not None:
            res["frames"] = [[int(s), int(e)] for s, e in list(frames)]
        total = STATE["done"]
        if not total and res.get("frames"):
            total = res["frames"][-1][1] + 1
        if total:
            res["total"] = int(total)
        out(100, "Done")
    except ImportError as ex:
        res = {"ok": False, "error": "Scene cut needs the AI parts (amverge[ml]): %s" % ex}
    except Exception as ex:
        res = {"ok": False, "error": "%s: %s" % (ex.__class__.__name__, ex)}
    sys.stdout.write(json.dumps(res) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
