#!/usr/bin/env python3
"""Prepare a release of the tfrog Library panel.

    python tools/release.py 1.2.0 "What changed"

Sets the version in tfrog.library/CSXS/manifest.xml and writes version.json
(version, notes, every panel file with its sha256). Then commit and push to main:

    git add -A && git commit -m "v1.2.0" && git push

Installed panels see the higher version number and offer the update.
Run this script AFTER your last change - the panel checks every file against its sha256.
"""
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "tfrog.library")
MANIFEST = os.path.join(EXT, "CSXS", "manifest.xml")
SKIP_DIRS = {".git", "__pycache__", ".tfrog_library"}
SKIP_FILES = {".DS_Store", "Thumbs.db"}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    ver = sys.argv[1].lstrip("vV")
    notes = sys.argv[2] if len(sys.argv) > 2 else ""
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
        sys.exit("Version must look like 1.2.3")

    with open(MANIFEST, "rb") as f:
        raw = f.read()
    text = raw.decode("utf-8")
    old = re.search(r'ExtensionBundleVersion="([^"]*)"', text)
    text = re.sub(r'ExtensionBundleVersion="[^"]*"', f'ExtensionBundleVersion="{ver}"', text, count=1)
    text = re.sub(r'(<Extension\s+Id="[^"]*"\s+Version=)"[^"]*"', rf'\g<1>"{ver}"', text, count=1)
    with open(MANIFEST, "wb") as f:  # keep the file's own line endings
        f.write(text.encode("utf-8"))

    files = []
    for dp, dn, fn in os.walk(EXT):
        dn[:] = sorted(d for d in dn if d not in SKIP_DIRS)
        for name in sorted(fn):
            if name in SKIP_FILES:
                continue
            p = os.path.join(dp, name)
            with open(p, "rb") as f:
                data = f.read()
            rel = os.path.relpath(p, EXT).replace(os.sep, "/")
            files.append({"path": rel, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)})

    out = {"version": ver, "notes": notes, "files": files}
    with open(os.path.join(ROOT, "version.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"tfrog Library {old.group(1) if old else '?'} -> {ver}  ({len(files)} files)")
    print(f'Next: git add -A && git commit -m "v{ver}" && git push')


if __name__ == "__main__":
    main()
