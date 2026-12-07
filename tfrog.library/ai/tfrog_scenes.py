"""Library (tfrog) - where the scenes of a video change, with TransNetV2 (the same as AMVerge).

  python tfrog_scenes.py <video> [--threshold 0.5]

Progress on stderr (PROGRESS|percent|message), the result as the last line on stdout:
{"ok": true, "scenes": [[start, end], ...], "fps": 23.976}
"""
import json
import sys


def main():
    a = sys.argv[1:]
    path = a[0]
    th = 0.5
    if "--threshold" in a:
        th = float(a[a.index("--threshold") + 1])
    try:
        from amverge.core.detection.ai_scene_detection import decode_and_detect_scenes
        r = decode_and_detect_scenes(path, th)
        secs = r[0] if isinstance(r, tuple) else r
        scenes = [[float(s), float(e)] for s, e in list(secs)]
        fps = None
        try:
            from amverge.core.video.probe_utils import probe_video_fps
            fps = float(probe_video_fps(path))
        except Exception:
            pass
        res = {"ok": True, "scenes": scenes, "fps": fps}
    except ImportError as ex:
        res = {"ok": False, "error": "Scene cut needs the AI parts (amverge[ml]): %s" % ex}
    except Exception as ex:
        res = {"ok": False, "error": "%s: %s" % (ex.__class__.__name__, ex)}
    sys.stdout.write(json.dumps(res) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
