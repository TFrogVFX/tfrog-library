#!/usr/bin/env python3
"""Prepare a release of the Library (tfrog) panel.

    python tools/release.py 1.2.0 "What changed"

Version numbers: the number people see is not the number inside (manifest, version.json). The release and its tag
carry the number people see ("Library 1.2.0", tag v1.2.0 - GitHub makes them, see .github/workflows/zxp.yml). Inside
it only ever goes up, because After Effects loads the higher of two installed copies and panels only update to a
higher number: shown x.y.z is (x+1).y.z inside (1.1.1 -> 2.1.1, 1.2.0 -> 2.2.0). Before that the shown numbers
1.0.0 – 1.3.0 were 1.19.0 – 1.22.0 inside; when the shown numbers were put in order (1.1.1, 1.2.0 again) the number
inside went on to 2.x. Give this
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

Signed updates: version.json is signed with a private key that is only on the developer's computer
(version.json.sig). A panel that has the matching public key (UPDATE_KEYS in js/core.js and js/boot.js) installs
only updates with a valid signature - whoever can change the repository still can't make an update.

    python tools/release.py --make-key     once: makes the key pair, keeps the private key in the home folder
                                           (~/.library-for-after-effects/release-key.pem, or where the environment
                                           variable LIBRARY_RELEASE_KEY points) and puts the public key into the panel

From then on a release is signed by itself. MAKE A BACKUP of the private key file: without it no update can be
signed, and panels that know the key refuse everything else. The dev channel is not signed (it needs the token).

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
SKIP_DIRS = {".git", "__pycache__", ".tfrog_library", ".previous", ".previous.part"}
# .debug opens a remote debugging port (with Node) – only for development, never shipped
SKIP_FILES = {".DS_Store", "Thumbs.db", ".debug"}

VERSION_JSON = os.path.join(ROOT, "version.json")
SIGN_JS = os.path.join(ROOT, "tools", "sign.js")
# the private key updates are signed with: on the developer's computer only, never in the repository
KEY_FILE = os.environ.get("LIBRARY_RELEASE_KEY") or os.path.join(os.path.expanduser("~"), ".library-for-after-effects", "release-key.pem")
# where the public keys are in the panel (the same list in both files)
KEYS_IN = {os.path.join(EXT, "js", "core.js"): r"(const UPDATE_KEYS = )\[([^\]]*)\];",
           os.path.join(EXT, "js", "boot.js"): r"(var UPDATE_KEYS = )\[([^\]]*)\];"}


def panel_keys():
    """The public keys the panel takes signed updates from ([] = updates are not signed yet)."""
    found = []
    for p, rx in KEYS_IN.items():
        with open(p, encoding="utf-8") as f:
            m = re.search(rx, f.read())
        if not m:
            sys.exit(f"{os.path.relpath(p, ROOT)}: UPDATE_KEYS not found")
        found.append(re.findall(r"'([A-Za-z0-9+/=]+)'", m.group(2)))
    if found[0] != found[1]:
        sys.exit("js/core.js and js/boot.js list different UPDATE_KEYS - they have to be the same (tools/release.py --make-key writes both)")
    return found[0]


def set_panel_keys(keys):
    lit = "[" + ", ".join("'" + k + "'" for k in keys) + "]"
    for p, rx in KEYS_IN.items():
        with open(p, "rb") as f:
            raw = f.read().decode("utf-8")
        new, n = re.subn(rx, lambda m: m.group(1) + lit + ";", raw, count=1)
        if n != 1:
            sys.exit(f"{os.path.relpath(p, ROOT)}: UPDATE_KEYS not found")
        with open(p, "wb") as f:  # keep the file's own line endings
            f.write(new.encode("utf-8"))


def need_node():
    node = shutil.which("node")
    if not node:
        sys.exit("Node.js is needed for signing (https://nodejs.org)")
    return node


def make_key():
    """Once: a key pair for signing updates - the private key stays on this computer, the public one goes into the panel."""
    node = need_node()
    keys = panel_keys()
    if os.path.isfile(KEY_FILE):
        r = subprocess.run([node, SIGN_JS, "public", KEY_FILE], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit(f"{KEY_FILE} can't be read as a private key: {r.stderr.strip()}")
        pub = r.stdout.strip()
        if pub in keys:
            print(f"Already set up: the panel has the public key of {KEY_FILE}.")
            return
        print(f"Using the private key that is there: {KEY_FILE}")
    else:
        r = subprocess.run([node, SIGN_JS, "make-key", KEY_FILE], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit(f"Making the key failed: {r.stderr.strip()}")
        pub = r.stdout.strip()
        print(f"New private key: {KEY_FILE}")
    set_panel_keys(keys + [pub])
    print("Its public key is in tfrog.library/js/core.js and js/boot.js now (UPDATE_KEYS).")
    print()
    print("  1. Make a BACKUP of the private key file (USB stick, password manager). Without it no update can be")
    print("     signed any more - panels that know this key refuse every update that isn't signed with it.")
    print("  2. Never put it into the repository and never send it to anyone.")
    print("  3. Release as usual: tools/release.py signs version.json from now on (version.json.sig).")
    print("     Panels that install that release take only signed updates from then on.")


def files_match():
    """Does version.json list the panel files as they are right now (= a release exactly as it was made)?"""
    try:
        with open(VERSION_JSON, encoding="utf-8") as f:
            info = json.load(f)
        for x in info["files"]:
            with open(os.path.join(EXT, *x["path"].split("/")), "rb") as f:
                if hashlib.sha256(f.read()).hexdigest() != x["sha256"]:
                    return False
        return True
    except Exception:
        return False


def check_signature(node):
    """With public keys in the panel, version.json has to carry the signature of one of them."""
    keys = panel_keys()
    if not keys:
        return
    if not os.path.isfile(VERSION_JSON + ".sig"):
        if files_match():
            sys.exit("version.json is not signed (version.json.sig is missing), but the panel takes only signed updates.\n"
                     "Run tools/release.py again on the computer that has the private key.")
        print("NOTE: version.json has no signature yet - the next release (tools/release.py <version>) signs it.")
        return
    r = subprocess.run([node, SIGN_JS, "verify", VERSION_JSON] + keys, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"{r.stderr.strip()}\n(Was version.json changed after tools/release.py ran? Run it again.)")


def sign_release():
    """Signs the version.json that was just written (when the panel has public keys)."""
    keys = panel_keys()
    sig = VERSION_JSON + ".sig"
    if not keys:
        if os.path.isfile(sig):
            os.remove(sig)
        print("NOTE: this update is not signed - 'python tools/release.py --make-key' sets signing up (once).")
        return
    node = need_node()
    if not os.path.isfile(KEY_FILE):
        sys.exit("The panel takes only signed updates (UPDATE_KEYS), but the private key is not on this computer:\n"
                 f"  {KEY_FILE}\n(the environment variable LIBRARY_RELEASE_KEY can point to where it is)")
    r = subprocess.run([node, SIGN_JS, "sign", KEY_FILE, VERSION_JSON], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"Signing failed: {r.stderr.strip()}")
    r = subprocess.run([node, SIGN_JS, "verify", VERSION_JSON] + keys, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"The key on this computer is not one the panel knows (UPDATE_KEYS): {r.stderr.strip()}")
    print("version.json is signed (version.json.sig).")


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


def note_old_pins():
    """The ffmpeg build the panel downloads is a month-end build that GitHub keeps for about two years: say when it gets old."""
    import datetime
    with open(os.path.join(EXT, "js", "core.js"), encoding="utf-8") as f:
        m = re.search(r"FFMPEG_PIN = \{ tag: 'autobuild-(\d{4})-(\d\d)-(\d\d)-", f.read())
    if not m:
        sys.exit("js/core.js: FFMPEG_PIN (the fixed ffmpeg build) not found")
    age = (datetime.date.today() - datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))).days
    if age > 500:
        print(f"NOTE: the ffmpeg build in js/core.js (FFMPEG_PIN) is {age // 30} months old - BtbN removes month-end builds after")
        print("      about two years. Pick a newer one: tag, file name and sha256 (from that release's checksums.sha256).")


def check_panel(tests=True):
    """Everything that must hold before a version goes out. Exits with a message on the first problem."""
    note_old_pins()
    for dp, _, fn in os.walk(os.path.join(EXT, "jsx")):
        for name in fn:
            if name.endswith((".jsx", ".js")):
                check_jsx(os.path.join(dp, name))
    panel_keys()  # core.js and boot.js have to list the same keys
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
    check_signature(node)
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
    """The shown number -> the number inside (manifest, version.json, tag): one more in front."""
    a, b, c = (int(x) for x in shown.split("."))
    return f"{a + 1}.{b}.{c}"


def shown_version(ver):
    """Like shownVer() in js/core.js: 2.x.y -> 1.x.y · 1.19.x - 1.22.x -> 1.0.x - 1.3.x (the numbering before)."""
    a, b, c = (int(x) for x in ver.split("."))
    if a >= 2:
        return f"{a - 1}.{b}.{c}"
    return f"1.{b - VER_SHIFT}.{c}" if a == 1 and b >= VER_SHIFT else ver


def vtuple(v):
    return tuple(int(x) for x in v.split("."))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    if "--make-key" in flags:
        make_key()
        return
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

    # a release that could not be signed at the end would be half made: is the key there?
    if panel_keys() and not os.path.isfile(KEY_FILE):
        sys.exit("The panel takes only signed updates (UPDATE_KEYS), but the private key is not on this computer:\n"
                 f"  {KEY_FILE}\n(the environment variable LIBRARY_RELEASE_KEY can point to where it is)")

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
    sign_release()

    print(f"Library {shown_version(old.group(1)) if old else '?'} -> {shown}  (inside {ver}, {len(files)} files)")
    print(f'Next: git add -A && git commit -m "v{shown}" && git push')


if __name__ == "__main__":
    main()
