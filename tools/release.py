#!/usr/bin/env python3
"""Prepare a release of the Library (tfrog) panel.

    python tools/release.py 1.2.0 "What changed"

Version numbers: the number people see started again at 1.0.0 (that was 1.18.2). Inside – manifest, version.json,
the release tag – it counts on from there: shown 1.x.y is 1.(x+19).y inside (1.0.0 -> 1.19.0, 1.1.0 -> 1.20.0),
because After Effects loads the higher of two installed copies and panels only update to a higher number. Give this
script the shown number; version.json gets both ("version" inside, "shown"). The panel's CHANGELOG.md
(tfrog.library/CHANGELOG.md, shown in Settings › What's new) needs a "## <shown number>" section.

Checks the panel first (every script is read by Node, host.jsx is checked for things ExtendScript doesn't know,
the tests in tools/tests run), then sets the version in tfrog.library/CSXS/manifest.xml and writes version.json
(version, notes, every panel file with its sha256). Then commit and push to main:

    git add -A && git commit -m "v1.2.0" && git push

GitHub runs the same checks, builds the ZXP and makes the release "v1.2.0" - installed panels update from that
release (not from the main branch), so a push that fails the checks never reaches anyone.
Run this script AFTER your last change - the panel checks every file against its sha256.

Dev versions (not released, only for the developer's own panel) go to the PRIVATE repo TFrogVFX/tfrog-library-dev:

    python tools/release.py --check && git push <dev-remote> HEAD:main

A panel switched to the dev channel (Settings › About › click the version 5 times, enter a GitHub token with read
access to that repo) loads its newest commit – no version.json needed, every file is checked against git's own hash.
Without such a token GitHub gives nothing. "Back to release" in About returns to the release.

    python tools/release.py --check        only the checks, nothing is changed
    python tools/release.py 1.2.0 "..." --no-tests   without the tests (the syntax checks stay)
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "tfrog.library")
MANIFEST = os.path.join(EXT, "CSXS", "manifest.xml")
SKIP_DIRS = {".git", "__pycache__", ".tfrog_library"}
# .debug opens a remote debugging port (with Node) – only for development, never shipped
SKIP_FILES = {".DS_Store", "Thumbs.db", ".debug"}


ES3_RESERVED = ("abstract boolean byte char class const debugger double enum export extends final float goto "
                "implements import int interface let long native package private protected public short static "
                "super synchronized throws transient volatile yield").split()


def check_jsx(path):
    """ExtendScript is ES3: reserved words like 'native' or 'class' break the whole file."""
    src = open(path, encoding="utf-8").read()
    src = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
    src = re.sub(r"//[^\n]*", " ", src)
    src = re.sub(r'"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'', '""', src)
    bad = sorted({w for w in ES3_RESERVED if re.search(r"(?<![\w$])" + w + r"(?![\w$])", src)})
    # classes After Effects doesn't expose to scripts (instanceof on them throws "... is undefined")
    bad += [w for w in ("AVItem",) if re.search(r"(?<![\w$])" + w + r"(?![\w$])", src)]
    for kw in ("=>", "`"):
        if kw in src:
            bad.append(kw)
    if bad:
        sys.exit(f"{os.path.relpath(path, ROOT)}: not valid ExtendScript (ES3): {', '.join(bad)}")


def check_panel(tests=True):
    """Everything that must hold before a version goes out. Exits with a message on the first problem."""
    for dp, _, fn in os.walk(os.path.join(EXT, "jsx")):
        for name in fn:
            if name.endswith((".jsx", ".js")):
                check_jsx(os.path.join(dp, name))
    node = shutil.which("node")
    if not node:
        print("NOTE: Node.js not found - the scripts were not syntax-checked and the tests did not run here.")
        print("      (GitHub runs them before it makes the release. Node.js: https://nodejs.org)")
        return
    # a script with a syntax error leaves the panel empty: every .js must at least be readable
    for dp, _, fn in os.walk(os.path.join(EXT, "js")):
        for name in sorted(fn):
            if name.endswith(".js"):
                p = os.path.join(dp, name)
                r = subprocess.run([node, "--check", p], capture_output=True, text=True)
                if r.returncode != 0:
                    sys.exit(f"{os.path.relpath(p, ROOT)}: syntax error\n{r.stderr.strip()}")
    # host.jsx is ES3 - Node reads a superset of it, so this only finds plain syntax errors
    host = os.path.join(EXT, "jsx", "host.jsx")
    r = subprocess.run([node, "-e", "new Function(require('fs').readFileSync(process.argv[1],'utf8'))", host], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"jsx/host.jsx: syntax error\n{r.stderr.strip()[-600:]}")
    if not tests:
        print("Syntax checks passed (tests skipped).")
        return
    tdir = os.path.join(ROOT, "tools", "tests")
    for name in sorted(os.listdir(tdir)) if os.path.isdir(tdir) else []:
        if not (name.startswith("test_") and name.endswith(".js")):
            continue
        print(f"  {name} ...", flush=True)
        r = subprocess.run([node, os.path.join(tdir, name)], capture_output=True, text=True, cwd=ROOT)
        if r.returncode != 0:
            # every failed check with the lines that explain it (up to the next check)
            bad, take = [], False
            for ln in r.stdout.splitlines():
                if ln.startswith("FAIL"):
                    take = True
                elif ln.startswith(("ok   ", "all checks", "skip")) or ln.startswith("[tfrog]"):
                    take = False if not ln.startswith("[tfrog]") else take
                    if not ln.startswith("[tfrog]"):
                        continue
                if take and not ln.startswith("[tfrog]"):
                    bad.append(ln)
            bad = bad[:80] or r.stdout.splitlines()[-15:]
            sys.exit(f"tools/tests/{name} failed:\n" + "\n".join(bad) + ("\n" + r.stderr.strip()[-600:] if r.stderr.strip() else ""))
    print("Checks passed.")


VER_SHIFT = 19  # like shownVer() in js/core.js


def internal_version(shown):
    """The shown number -> the number inside (manifest, version.json, tag)."""
    a, b, c = (int(x) for x in shown.split("."))
    return f"1.{b + VER_SHIFT}.{c}" if a == 1 else shown


def shown_version(ver):
    a, b, c = (int(x) for x in ver.split("."))
    return f"1.{b - VER_SHIFT}.{c}" if a == 1 and b >= VER_SHIFT else ver


def vtuple(v):
    return tuple(int(x) for x in v.split("."))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    if "--check" in flags:
        check_panel(tests="--no-tests" not in flags)
        return
    if len(args) < 1:
        print(__doc__)
        sys.exit(1)
    shown = args[0].lstrip("vV")
    notes = args[1] if len(args) > 1 else ""
    if not re.fullmatch(r"\d+\.\d+\.\d+", shown):
        sys.exit("Version must look like 1.2.3")
    ver = internal_version(shown)
    with open(MANIFEST, encoding="utf-8") as f:
        now = re.search(r'ExtensionBundleVersion="([^"]*)"', f.read())
    if now and re.fullmatch(r"\d+\.\d+\.\d+", now.group(1)) and vtuple(ver) < vtuple(now.group(1)):
        sys.exit(f"{shown} is {ver} inside - lower than the panel's {now.group(1)} (shown {shown_version(now.group(1))}). Give the shown number, e.g. 1.0.1.")
    log = os.path.join(EXT, "CHANGELOG.md")
    if os.path.isfile(log):
        with open(log, encoding="utf-8") as f:
            if not re.search(r"^##\s+v?" + re.escape(shown) + r"\b", f.read(), re.M):
                sys.exit(f'tfrog.library/CHANGELOG.md has no "## {shown}" section - Settings › What\'s new shows it')

    check_panel(tests="--no-tests" not in flags)

    with open(MANIFEST, "rb") as f:
        raw = f.read()
    text = raw.decode("utf-8")
    old = re.search(r'ExtensionBundleVersion="([^"]*)"', text)
    text = re.sub(r'ExtensionBundleVersion="[^"]*"', f'ExtensionBundleVersion="{ver}"', text, count=1)
    text = re.sub(r'(<Extension\s+Id="[^"]*"\s+Version=)"[^"]*"', rf'\g<1>"{ver}"', text, count=1)
    with open(MANIFEST, "wb") as f:  # keep the file's own line endings
        f.write(text.encode("utf-8"))

    # the ExtendScript part knows its version, so the panel sees when AE still runs an older one
    host = os.path.join(EXT, "jsx", "host.jsx")
    with open(host, "rb") as f:
        hsrc = f.read().decode("utf-8")
    hsrc2 = re.sub(r'var TFLIB_HOST_VERSION = "[^"]*";', f'var TFLIB_HOST_VERSION = "{ver}";', hsrc, count=1)
    if hsrc2 == hsrc and f'"{ver}"' not in hsrc:
        sys.exit("host.jsx: TFLIB_HOST_VERSION not found")
    with open(host, "wb") as f:
        f.write(hsrc2.encode("utf-8"))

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

    out = {"version": ver, "shown": shown, "notes": notes, "files": files}
    with open(os.path.join(ROOT, "version.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"Library {shown_version(old.group(1)) if old else '?'} -> {shown}  (inside {ver}, {len(files)} files)")
    print(f'Next: git add -A && git commit -m "v{shown}" && git push')


if __name__ == "__main__":
    main()
