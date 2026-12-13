/*  Library (tfrog) — core.js
    Node side: folder scan, sequence detection, cache, ffmpeg thumbnails/previews,
    settings, file operations, GitHub updater. Runs inside the CEP panel (mixed context) and in plain Node (tests). */
(function (root, factory) {
  var req = null;
  if (typeof window !== 'undefined' && window.cep_node && window.cep_node.require) req = window.cep_node.require;
  else if (typeof require === 'function') req = require;
  var api = null;
  try { api = req ? factory(req) : null; } catch (e) { api = null; if (typeof console !== 'undefined') console.error(e); }
  if (typeof window !== 'undefined' && window.document) { if (api) window.TFCore = api; }
  else if (typeof module === 'object' && module.exports) module.exports = api;
})(this, function (require) {
  'use strict';

  const fs = require('fs');
  const fsp = fs.promises;
  const path = require('path');
  const os = require('os');
  const cp = require('child_process');
  const crypto = require('crypto');
  const EventEmitter = require('events');
  const https = require('https');
  const http = require('http');
  const { URL } = require('url');

  const FALLBACK_VERSION = '1.1.0';               // only used if the manifest can't be read
  const UPDATE_REPO = 'TFrogVFX/tfrog-library';   // updates come from this GitHub repo (its newest release)
  // the panel's folders are named after the panel – the maker (tfrog) is only in Settings › About
  const APP_NAME = 'Library for After Effects';
  const EXT_DIR = APP_NAME;                       // the panel in Adobe\CEP\extensions
  const OLD_EXT_DIR = 'tfrog.library';            // before 1.14
  const DEV_REPO = 'TFrogVFX/tfrog-library-dev';   // dev channel: unreleased versions in a PRIVATE repo (needs a token)
  const DEV_BRANCH = 'main';
  const REPO_PANEL_DIR = 'tfrog.library';          // the panel's folder in the repo
  const PREV_DIR = '.previous';                    // inside the panel's folder: the version before the last update ("Go back")
  const SKIP_FILE = '.skip-update';                // … and the version that was left with "Go back": not installed again by itself
  const CACHE_DIR = '.library_thumbnails';         // thumbnails inside a library folder (setting "Inside each library folder")
  const OLD_CACHE_DIR = '.tfrog_library';
  const CACHE_VER = 1;
  const CONFIG_FILE = '_library.json';             // folder settings
  const OLD_CONFIG_FILE = '_tfrog.json';
  const IS_WIN = process.platform === 'win32';
  const IS_MAC = process.platform === 'darwin';
  const THUMB_SIZES = { small: 192, medium: 320, large: 480 }; // max edge of a thumbnail
  const STRIP_N = 10;                                          // frames in a hover strip
  const STRIP_W = { small: 160, medium: 200, large: 240 };    // width of one strip frame
  const PREV = 360;    // max edge of a hover video (hover mode "video")
  const AI_MODEL = 'google/siglip2-so400m-patch16-naflex';     // same model as AMVerge's Scene Scout
  const AI_TYPES = new Set(['video', 'sequence', 'image']);

  const TYPES = {
    video: ['mov', 'mp4', 'm4v', 'avi', 'mxf', 'mpg', 'mpeg', 'mts', 'm2ts', 'wmv', 'mkv', 'webm', 'gif'],
    image: ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'exr', 'tga', 'dpx', 'bmp', 'svg', 'ai', 'eps', 'pdf'],
    audio: ['wav', 'mp3', 'aif', 'aiff', 'm4a', 'aac'],
    project: ['aep'],
    preset: ['ffx']
  };
  const TYPE_BY_EXT = {};
  Object.keys(TYPES).forEach(t => TYPES[t].forEach(e => { TYPE_BY_EXT[e] = t; }));
  const SEQ_EXT = new Set(['png', 'jpg', 'jpeg', 'tif', 'tiff', 'exr', 'tga', 'dpx', 'bmp']);
  const FF_IMG = new Set(['png', 'jpg', 'jpeg', 'tif', 'tiff', 'psd', 'exr', 'tga', 'dpx', 'bmp']);
  const BROWSER_IMG = new Set(['png', 'jpg', 'jpeg', 'bmp', 'svg', 'gif', 'webp']);
  const SIDE_IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
  const SIDE_VID = new Set(['webm', 'mp4']);
  const IMG_BATCH = new Set(['png', 'jpg', 'jpeg', 'bmp', 'tif', 'tiff', 'tga', 'dpx', 'psd']); // several pictures per ffmpeg run (EXR goes its own way: layers, parts)
  const CANVAS_IMG = new Set(['png', 'jpg', 'jpeg', 'bmp']);  // the panel scales these itself – no ffmpeg at all
  const CANVAS_MAX = 80 * 1024 * 1024;                        // bigger files go to ffmpeg (memory of the panel)
  const PAIR_IMG = new Set(['jpg', 'jpeg', 'png', 'webp']); // clip.mp4 + clip.jpg (AMVerge, many cutters): the image is the clip's thumbnail
  // files being written right now (tools, downloads, scene packs: "clip.part.mov", "clip.mp4.part") – not clips (yet)
  const TEMP_FILE = /\.(?:part|tmp)(?:\.[a-z0-9]{1,5})?$/i;

  const BLEND_MODES = [
    ['normal', 'Normal'], ['screen', 'Screen'], ['add', 'Add'], ['lighten', 'Lighten'],
    ['color_dodge', 'Color Dodge'], ['linear_dodge', 'Linear Dodge'], ['multiply', 'Multiply'],
    ['darken', 'Darken'], ['overlay', 'Overlay'], ['soft_light', 'Soft Light'],
    ['hard_light', 'Hard Light'], ['difference', 'Difference'], ['luminosity', 'Luminosity']
  ];
  const FIT_MODES = [['none', 'None'], ['contain', 'Fit (contain)'], ['cover', 'Fill (cover)'], ['width', 'Fit width'], ['height', 'Fit height']];

  const DEFAULTS = {
    roots: [],
    ffmpeg: '',
    gridCols: 4,
    thumbRes: 'medium',      // small | medium | large
    hoverMode: 'scrub',      // scrub (frame strip) | clip (play the file itself, no extra files) | video (webm)
    cacheMode: 'central',    // central = one thumbnail folder with a subfolder per library folder | library = hidden folder inside each library folder
    cachePath: '',           // central thumbnail folder, '' = default (%LOCALAPPDATA%\Library for After Effects\Thumbnails)
    trackPath: '',           // copies / WAVs of picked audio tracks, '' = default (%LOCALAPPDATA%\Library for After Effects\Audio track copies)
    rootOpts: {},            // per library folder (normKey): { scan: include subfolders, thumbs: 'fast' | 'slow' | 'later' }
    subView: {},             // "show subfolder contents" per folder ('<rootKey>|<rel>'), inherited by subfolders
    newFolderThumbs: 'fast', // thumbnails for newly added folders: fast | slow | later
    pairThumbs: true,        // clip.mp4 + clip.jpg: the image is the clip's thumbnail, not an asset (AMVerge)
    batchThumbs: true,       // several short clips per ffmpeg run
    gpuDecode: 'auto',       // auto (big/long clips) | on | off
    bgPreviews: false,       // hover videos in the background (only for hoverMode "video")
    concurrency: 0,          // parallel ffmpeg jobs, 0 = automatic
    aiEnabled: true,
    aiAutoIndex: true,
    aiPython: '',            // '' = find AMVerge's Scene Scout environment
    aiHfHome: '',
    aiModel: '',
    aiAllowDownload: false,
    aiIdleMinutes: 15,
    thumbFormat: 'webp',     // thumbnails and hover strips: webp (when ffmpeg can) | jpg
    watch: true,
    importPattern: 'Library/{root}/{folder}', // folders in the AE project; tokens {root} {folder} {top} {type} {ext}
    aiScope: [],             // AI search in: [] = everything, else ['<rootKey>|<rel>', …]
    aiDedupe: 0.95,          // AI results: near-identical clips (openings …) only once – 0 = show all
    aboveSelection: true,
    atPlayhead: true,
    audioTrack: { mode: 'first', n: 2, text: '' }, // which audio track of a video goes to AE (AE plays only the first)
    audioTrackHow: 'clip',   // clip: a copy of the clip with that track first (one layer) · wav: a WAV of it under the clip
    aeLabels: true,          // colors (labels) of clips / folders become the layer's label color in AE
    exrLayers: 'C, Combined, beauty', // EXR: preferred render layers for the panel's preview (first match wins)
    fit: 'none',
    stillSeconds: 2,         // "one after another": length of a still image in the comp (0 = as long as After Effects makes it)
    seqFps: 0,               // frame rate image sequences get in After Effects (0 = AE's own: Preferences › Import); per folder: "fps" in _library.json
    audioHover: false,
    sidebarOpen: true,
    sidebarWidth: 190,
    favorites: [],
    recent: [],
    expanded: {},
    lastView: null,
    autoUpdate: 'auto',      // auto (install + reload) | notify | off
    ffmpegAsked: false,
    lastUpdateCheck: 0,
    updateRepo: '',
    devChannel: false,       // only the developer's panel: updates from the private dev repo instead of releases (Settings › About)
    devToken: '',            // GitHub token with read access to that private repo – without it there is no dev channel
    devCommit: '',           // the dev commit that is installed
    folderOrder: {}          // left bar: an order dragged by hand – parent folder key ('' = the top) -> its folders in order
  };

  /* ---------- Helpers ---------- */
  let COLL;
  try { COLL = new Intl.Collator('de', { numeric: true, sensitivity: 'base' }); } catch (e) { COLL = null; }
  const ncmp = (a, b) => COLL ? COLL.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0);
  const extOf = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
  const stem = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(0, i) : n; };
  const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
  function normKey(p) { const s = path.resolve(p).replace(/\\/g, '/'); return IS_WIN ? s.toLowerCase() : s; }
  function readJson(p, def) { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return def; } }
  function writeJsonSync(p, obj, pretty) {
    const txt = JSON.stringify(obj, null, pretty ? 2 : 0);
    try { fs.writeFileSync(p + '.tmp', txt, 'utf8'); fs.renameSync(p + '.tmp', p); }
    catch (e) { fs.writeFileSync(p, txt, 'utf8'); try { fs.unlinkSync(p + '.tmp'); } catch (x) { /* ignore */ } }
  }
  function writeTextSync(p, txt) {
    try { fs.writeFileSync(p + '.tmp', txt, 'utf8'); fs.renameSync(p + '.tmp', p); }
    catch (e) { fs.writeFileSync(p, txt, 'utf8'); try { fs.unlinkSync(p + '.tmp'); } catch (x) { /* ignore */ } }
  }
  /* ---------- What the user made – settings, lists, tags – is read and written with a safety net ----------
     A file that is there but can't be read (cut off, empty, not JSON – a power cut, a full disk) is never written
     over: it is put aside as "<name>.damaged-<time>" and the last good copy ("<name>.bak") is read instead.
     Before a file is replaced, the one on disk becomes its ".bak" – only when it can be read, and at most every
     BAK_EVERY, so the backup is never the copy of a damaged file and never just a moment old. */
  const BAK_EVERY = 10 * 60 * 1000;
  // -> { j: the object } | { none: true } (no such file) | { bad: true } (there, but not readable as JSON)
  function parseStore(f) {
    let txt = null;
    for (let i = 0; i < 2 && txt === null; i++) {
      try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return { none: true }; }
    }
    if (txt === null) return { bad: true };
    try { const j = JSON.parse(txt.replace(/^\uFEFF/, '')); return j && typeof j === 'object' ? { j } : { bad: true }; } catch (e) { return { bad: true }; }
  }
  // -> { data, state, kept } · state: 'ok' | 'none' (no file) | 'bak' (read from the backup) | 'lost' (no backup either)
  //    kept: where the damaged file is now – '' when it could not be put aside (then it must not be written over)
  function readStore(p) {
    const a = parseStore(p);
    if (a.j) return { data: a.j, state: 'ok', kept: '' };
    if (a.none) return { data: null, state: 'none', kept: '' };
    let kept = p + '.damaged-' + Date.now().toString(36);
    try { fs.renameSync(p, kept); } catch (e) { kept = ''; }
    const b = parseStore(p + '.bak');
    return b.j ? { data: b.j, state: 'bak', kept } : { data: null, state: 'lost', kept };
  }
  // at: { <file>: when its backup was made last } – kept by the caller
  function writeStore(p, txt, at) {
    if (!at[p] || Date.now() - at[p] > BAK_EVERY) {
      try {
        const cur = fs.readFileSync(p, 'utf8');
        JSON.parse(cur.replace(/^\uFEFF/, ''));
        writeTextSync(p + '.bak', cur);
        at[p] = Date.now();
      } catch (e) { /* no file yet, or not readable: the backup that is there stays */ }
    }
    writeTextSync(p, txt);
  }
  /* ---------- Undo: only what changed (see Library.undoStart) ---------- */
  const UNDO_FIELDS = ['t', 'r', 'c', 'io', 'h'];   // of a clip's info: tags, rating, label, In/Out, hidden
  // the part of a clip's info that Undo covers, as text ('' = none of it)
  function infoPart(x) {
    if (!x) return '';
    const o = {};
    let n = 0;
    UNDO_FIELDS.forEach(f => { if (x[f] !== undefined) { o[f] = x[f]; n++; } });
    return n ? JSON.stringify(o) : '';
  }
  const undoSize = st => Object.keys(st.s).reduce((t, k) => t + k.length + st.s[k].length, 0) + st.i.reduce((t, x) => t + x[0].length + x[1].length, 0);
  // what a step was, in words · nowI: [[clip key, its info after]]
  function undoWhat(st, nowI, names) {
    const out = [];
    if (st.i.length) {
      const f = { r: 0, c: 0, t: 0, h: 0, io: 0 }, after = new Map(nowI);
      st.i.forEach(x => {
        const p = x[1] ? JSON.parse(x[1]) : {}, a = after.get(x[0]), q = a ? JSON.parse(a) : {};
        for (const g in f) if (JSON.stringify(p[g]) !== JSON.stringify(q[g])) f[g]++;
      });
      const nm = { r: 'rating', c: 'label', t: 'tags', h: 'hide / show', io: 'In / Out' };
      const what = Object.keys(f).filter(g => f[g]).map(g => nm[g]);
      if (what.length) out.push(what.join(', ') + ' · ' + st.i.length + ' clip' + (st.i.length === 1 ? '' : 's'));
    }
    const what = [];
    Object.keys(st.s).forEach(k => { const n = (names && names[k]) || k; if (what.indexOf(n) < 0) what.push(n); });
    if (what.length) out.push(what.join(', '));
    return out.join(' · ') || 'change';
  }
  const exists = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
  function rmrf(p) {
    let st; try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(p)) rmrf(path.join(p, n)); fs.rmdirSync(p); }
    else fs.unlinkSync(p);
  }
  function roamingBase() {
    if (IS_WIN) return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support');
    return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  }
  const oldAppDataDir = () => path.join(roamingBase(), 'tfrog', 'library');
  // settings, favorites, ratings … – the old folder only while it couldn't be moved yet (see migrateFolders)
  function appDataDir() {
    const nu = path.join(roamingBase(), IS_WIN || process.platform === 'darwin' ? APP_NAME : 'library-for-after-effects');
    return !exists(path.join(nu, 'settings.json')) && !exists(path.join(nu, 'library-settings.json')) && exists(path.join(oldAppDataDir(), 'settings.json')) ? oldAppDataDir() : nu;
  }
  /* Thumbnails, the AI, the audio track copies: one folder for the panel's big local data.
     Windows %LOCALAPPDATA%\Library for After Effects – the old %LOCALAPPDATA%\tfrog\Library only while it couldn't be moved yet */
  function localBaseNew() {
    if (IS_WIN) return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), APP_NAME);
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', APP_NAME);
    return path.join(os.homedir(), '.cache', 'library-for-after-effects');
  }
  function localBaseOld() {
    if (IS_WIN) return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'tfrog', 'Library');
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'tfrog Library');
    return path.join(os.homedir(), '.cache', 'tfrog-library');
  }
  function localBase() { const nu = localBaseNew(), old = localBaseOld(); return !exists(nu) && exists(old) ? old : nu; }
  // a folder inside a library folder that may still have its old name (renamed on the way)
  function inLibDir(rp, name, oldName) {
    const nu = path.join(rp, name), old = path.join(rp, oldName);
    if (exists(nu) || !exists(old)) return nu;
    try { fs.renameSync(old, nu); return nu; } catch (e) { return old; }
  }
  // the panel's old folders (before 1.14 they were named after tfrog) move to the new names – once, quietly.
  // A folder that is in use (another After Effects) stays where it is and keeps working; the next start tries again.
  function migrateFolders() {
    const moved = [];
    const mv = (from, to) => {
      if (!exists(from) || exists(to)) return false;
      try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); moved.push([from, to]); return true; } catch (e) { return false; }
    };
    const rmEmpty = d => { try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch (e) { /* not empty / gone */ } };
    // settings
    const oldCfg = oldAppDataDir();
    const newCfg = path.join(roamingBase(), IS_WIN || process.platform === 'darwin' ? APP_NAME : 'library-for-after-effects');
    if (mv(oldCfg, newCfg)) rmEmpty(path.dirname(oldCfg));
    // thumbnails, AI, audio track copies
    const oldLocal = localBaseOld(), newLocal = localBaseNew();
    if (mv(oldLocal, newLocal)) rmEmpty(path.dirname(oldLocal));
    else if (exists(oldLocal) && exists(newLocal)) {
      ['Thumbnails', 'AI'].forEach(n => mv(path.join(oldLocal, n), path.join(newLocal, n)));
      rmEmpty(oldLocal); rmEmpty(path.dirname(oldLocal));
    }
    if (!IS_WIN) { mv(path.join(os.homedir(), '.tfrog-library', 'AI'), path.join(newLocal, 'AI')); rmEmpty(path.join(os.homedir(), '.tfrog-library')); }
    // 1.13: "Audio tracks" -> "Audio track copies"
    const base = exists(newLocal) ? newLocal : oldLocal;
    mv(path.join(base, 'Audio tracks'), path.join(base, 'Audio track copies'));
    // the AI's Python knows where it was installed: tell it the new place
    const ai = path.join(base, 'AI');
    for (const [from, to] of moved) {
      const cfg = path.join(ai, 'venv', 'pyvenv.cfg');
      if (!exists(cfg)) continue;
      try {
        const t = fs.readFileSync(cfg, 'utf8');
        const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), IS_WIN ? 'gi' : 'g');
        if (re.test(t)) fs.writeFileSync(cfg, t.replace(re, to.replace(/\$/g, '$$$$')));
      } catch (e) { /* the AI check offers a repair */ }
    }
    return moved;
  }
  function fileUrl(p) {
    const s = String(p).replace(/\\/g, '/');
    if (/^\/\/[^/]/.test(s)) return 'file:' + s.split('/').map((seg, i) => i < 2 ? seg : encodeURIComponent(seg)).join('/');
    const out = s.split('/').map((seg, i) => (i === 0 && /^[A-Za-z]:$/.test(seg)) ? seg : encodeURIComponent(seg)).join('/');
    return 'file:///' + out.replace(/^\/+/, '');
  }
  function uriToPath(u) {
    let s = String(u).trim();
    if (!/^file:/i.test(s)) return null;
    s = decodeURIComponent(s.replace(/^file:\/\//i, ''));
    if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
    else if (s[0] !== '/') s = '//' + s; // UNC
    return path.normalize(s);
  }
  // the frames where a scene cut's pieces start: exact – every scene's start and end (dropped frames are pieces of their own)
  function cutBounds(plan, exact) {
    const ranges = ((plan && plan.ranges) || []).filter(r => r[1] > r[0]);
    const total = (plan && plan.total) || (ranges.length ? ranges[ranges.length - 1][1] : 0);
    const B = Array.from(new Set(exact ? [].concat.apply([], ranges.map(r => [r[0], r[1]])) : ranges.map(r => r[0])))
      .filter(f => f > 0 && f < total).sort((x, y) => x - y);
    return { ranges, total, B, starts: [0].concat(B) };
  }
  const safeName = n => String(n).replace(/[\\/:*?"<>|]/g, '_').replace(/^\s+|\s+$/g, '').replace(/[. ]+$/, '');

  /* ---------- macOS: into the Trash ----------
     Deleting in the panel never deletes for good. A file on the disk the home folder is on is moved into ~/.Trash,
     one on another disk into that disk's own trash (<disk>/.Trashes/<user id> – when the disk has one). Where that
     isn't possible (a network share has no trash, or macOS doesn't let the panel in) Finder is asked to do it.
     A file that can't go to a trash stays where it is and counts as not removed.
     NOT TRIED ON A MAC YET (the check in tools/tests moves files into a stand-in folder, Finder is not asked there):
     try it on one before a release – a clip on the system disk, one on an external disk, one on a network share. */
  function macTrashDir(p) {
    const home = os.homedir();
    let dev, homeDev;
    try { dev = fs.lstatSync(p).dev; homeDev = fs.statSync(home).dev; } catch (e) { return null; }
    if (dev === homeDev) return path.join(home, '.Trash');
    // where the disk is mounted: the topmost folder that is still on the same device
    let d = path.dirname(path.resolve(p));
    for (;;) {
      const up = path.dirname(d);
      if (up === d) break;
      let ud;
      try { ud = fs.statSync(up).dev; } catch (e) { break; }
      if (ud !== dev) break;
      d = up;
    }
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (uid === null || !exists(path.join(d, '.Trashes'))) return null;
    return path.join(d, '.Trashes', String(uid));
  }
  // Finder moves them (it knows every kind of disk, and "Put Back" works) – the paths go in as arguments, not as text
  // of the script, so no name can change what the script does
  async function finderTrash(paths) {
    const lines = ['on run argv', 'set fl to {}', 'repeat with p in argv', 'set end of fl to (POSIX file (p as text))', 'end repeat',
      'tell application "Finder" to delete fl', 'end run'];
    const args = [];
    lines.forEach(l => { args.push('-e', l); });
    for (let i = 0; i < paths.length; i += 200) await run('osascript', args.concat(paths.slice(i, i + 200)), 120000);
  }
  // -> how many of the files are gone from where they were · dirOf / finder: for the tests
  async function macTrash(paths, dirOf, finder) {
    const rest = [];
    for (const p of paths) {
      let ok = false;
      const dir = (dirOf || macTrashDir)(p);
      if (dir) {
        try {
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          const base = path.basename(p), ext = path.extname(base), st = base.slice(0, base.length - ext.length);
          for (let i = 0; i < 100 && !ok; i++) {
            // a file of that name in the trash is never replaced: the name is taken first ("wx" fails when it exists)
            const dst = path.join(dir, i ? st + ' ' + (i + 1) + ext : base);
            let fd;
            try { fd = fs.openSync(dst, 'wx'); } catch (e) { if (e && e.code === 'EEXIST') continue; throw e; }
            fs.closeSync(fd);
            try { fs.renameSync(p, dst); ok = true; } catch (e) { try { fs.unlinkSync(dst); } catch (x) { /* ignore */ } throw e; }
          }
        } catch (e) { ok = false; }
      }
      if (!ok) rest.push(p);
    }
    if (rest.length) { try { await (finder || finderTrash)(rest); } catch (e) { /* they stay */ } }
    return paths.filter(p => !exists(p)).length;
  }

  /* ---------- Processes / ffmpeg ---------- */
  function run(bin, args, timeoutMs, prio) { return runEnv(bin, args, null, timeoutMs, prio); }
  function runEnv(bin, args, env, timeoutMs, prio) {
    return new Promise(resolve => {
      let out = '', err = '', done = false, child;
      try { child = cp.spawn(bin, args, env ? { windowsHide: true, env } : { windowsHide: true }); }
      catch (e) { resolve({ code: -1, out: '', err: String(e) }); return; }
      // background jobs run with lower process priority, so After Effects stays responsive
      if (prio !== undefined && child.pid) { try { os.setPriority(child.pid, prio); } catch (e) { /* ignore */ } }
      const t = setTimeout(() => { if (!done) { try { child.kill(); } catch (e) { /* ignore */ } } }, timeoutMs || 120000);
      child.stdout.on('data', d => { if (out.length < 200000) out += d; });
      child.stderr.on('data', d => { if (err.length < 200000) err += d; });
      child.on('error', e => { if (done) return; done = true; clearTimeout(t); resolve({ code: -1, out, err: err + String(e) }); });
      child.on('close', code => { if (done) return; done = true; clearTimeout(t); resolve({ code, out, err }); });
    });
  }
  // like run(), but stdout as raw bytes (frames from ffmpeg)
  function runBuf(bin, args, timeoutMs) {
    return new Promise((resolve, reject) => {
      let child, err = '';
      const parts = [];
      try { child = cp.spawn(bin, args, { windowsHide: true }); } catch (e) { reject(e); return; }
      const t = setTimeout(() => { try { child.kill(); } catch (e) { /* ignore */ } }, timeoutMs || 60000);
      child.stdout.on('data', d => parts.push(d));
      child.stderr.on('data', d => { if (err.length < 20000) err += d; });
      child.on('error', e => { clearTimeout(t); reject(e); });
      child.on('close', code => { clearTimeout(t); const b = Buffer.concat(parts); if (code !== 0 && !b.length) reject(new Error(lastLine(err))); else resolve(b); });
    });
  }
  const PRIO = (os.constants && os.constants.priority) || {};
  const PRIO_FAST = PRIO.PRIORITY_BELOW_NORMAL !== undefined ? PRIO.PRIORITY_BELOW_NORMAL : 10;
  const PRIO_SLOW = PRIO.PRIORITY_LOW !== undefined ? PRIO.PRIORITY_LOW : 19;

  async function checkFfmpeg(p) {
    if (!p) return null;
    try { if (!fs.statSync(p).isFile()) return null; } catch (e) { return null; }
    const r = await run(p, ['-hide_banner', '-version'], 10000);
    const m = /ffmpeg version (\S+)/.exec(r.out + r.err);
    return m ? { path: p, version: m[1] } : null;
  }

  async function findFfmpeg(custom, extra) {
    const exe = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
    const c = [];
    (extra || []).forEach(p => c.push(p));
    if (custom) {
      c.push(custom);
      if (!/ffmpeg(\.exe)?$/i.test(custom)) c.push(path.join(custom, exe), path.join(custom, 'bin', exe));
    }
    (process.env.PATH || process.env.Path || '').split(path.delimiter).forEach(d => {
      d = d.trim().replace(/^"|"$/g, '');
      if (d) c.push(path.join(d, exe));
    });
    if (IS_WIN) {
      const la = process.env.LOCALAPPDATA || '';
      const pd = process.env.ProgramData || 'C:\\ProgramData';
      const up = process.env.USERPROFILE || os.homedir();
      c.push('C:\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\tools\\ffmpeg\\bin\\ffmpeg.exe',
        path.join(la, 'Microsoft', 'WinGet', 'Links', exe), path.join(pd, 'chocolatey', 'bin', exe),
        path.join(up, 'scoop', 'shims', exe), path.join(up, 'scoop', 'apps', 'ffmpeg', 'current', 'bin', exe));
      try {
        const pk = path.join(la, 'Microsoft', 'WinGet', 'Packages');
        fs.readdirSync(pk).filter(n => /ffmpeg/i.test(n)).forEach(n => {
          try { fs.readdirSync(path.join(pk, n)).forEach(s => c.push(path.join(pk, n, s, 'bin', exe))); } catch (e) { /* ignore */ }
        });
      } catch (e) { /* ignore */ }
    } else {
      c.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg');
    }
    const seen = new Set();
    for (const p of c) {
      const k = p.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const r = await checkFfmpeg(p);
      if (r) return r;
    }
    return null;
  }

  function splitTop(s) {
    const out = []; let depth = 0, cur = '';
    for (const ch of s) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function parseProbe(txt) {
    const m = {};
    const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt);
    if (d) m.dur = (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]);
    for (const ln of txt.split(/\r?\n/)) {
      const i = ln.indexOf('Video: ');
      if (i >= 0 && !m.w && ln.indexOf('attached pic') < 0) {
        const parts = splitTop(ln.slice(i + 7));
        m.codec = (parts[0] || '').split(' ')[0];
        m.pix = (parts[1] || '').split('(')[0].trim();
        for (let k = 1; k < parts.length; k++) { const r = /^(\d{1,5})x(\d{1,5})(?:\s|$)/.exec(parts[k]); if (r) { m.w = +r[1]; m.h = +r[2]; break; } }
        const f = /([\d.]+) fps/.exec(ln) || /([\d.]+) tbr/.exec(ln);
        if (f) m.fps = Math.round(parseFloat(f[1]) * 1000) / 1000;
        m.alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16|ayuv)/.test(m.pix);
      }
      if (ln.indexOf('Audio: ') >= 0) m.audio = true;
    }
    m.tracks = parseTracks(txt);
    return m;
  }

  /* The audio tracks of a file, from ffmpeg's text: [{ lang, name, ch, bits, codec }] in stream order.
     Names come from "title" (MKV, MP4) or "handler_name" (MOV) – generic handler names are ignored. */
  const GENERIC_HANDLER = /^(?:.*(?:sound|audio)\s*(?:media\s*)?handler|core media audio|soun|.*iso media.*|.*gpac.*|.*l-smash.*)$/i;
  function chCount(s) {
    s = String(s || '').trim();
    const n = /^(\d+) channels?/.exec(s);
    if (n) return +n[1];
    if (/^mono/.test(s)) return 1;
    if (/^stereo|^downmix/.test(s)) return 2;
    if (/^2\.1/.test(s)) return 3;
    if (/^(quad|4\.0)/.test(s)) return 4;
    if (/^(4\.1|5\.0)/.test(s)) return 5;
    if (/^(5\.1|6\.0)/.test(s)) return 6;
    if (/^(6\.1|7\.0)/.test(s)) return 7;
    if (/^7\.1/.test(s)) return 8;
    return 2;
  }
  function parseTracks(txt) {
    const out = [];
    let cur = null;
    for (const ln of String(txt || '').split(/\r?\n/)) {
      if (/^\s*Stream #/.test(ln)) {
        cur = null;
        const m = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([A-Za-z]{2,3})\))?(?:\[[^\]]*\])?: Audio: ([^,\s]+)[^,]*(?:, (\d+) Hz)?(?:, ([^,]+))?(?:, ([^,]+))?/.exec(ln);
        if (m) {
          const lang = (m[1] || '').toLowerCase();
          cur = { lang: lang === 'und' ? '' : lang, name: '', ch: chCount(m[4]), bits: /24 bit|s32/.test(ln) ? 24 : 16, codec: m[2] };
          out.push(cur);
        }
        continue;
      }
      if (!cur) continue;
      const t = /^\s+(title|handler_name)\s*:\s*(.*)$/i.exec(ln);
      if (t) {
        const v = t[2].trim(), isTitle = t[1].toLowerCase() === 'title';
        if (v && (isTitle || !GENERIC_HANDLER.test(v)) && (isTitle || !cur.name)) cur.name = v;
      } else if (/^\s*(Stream|Chapter|Input|Output|Duration)/.test(ln)) cur = null;
    }
    return out;
  }
  const LANGS = { jpn: 'Japanese', ja: 'Japanese', eng: 'English', en: 'English', ger: 'German', deu: 'German', de: 'German', fre: 'French',
    fra: 'French', fr: 'French', spa: 'Spanish', es: 'Spanish', ita: 'Italian', it: 'Italian', kor: 'Korean', ko: 'Korean', chi: 'Chinese',
    zho: 'Chinese', zh: 'Chinese', por: 'Portuguese', pt: 'Portuguese', rus: 'Russian', ru: 'Russian', pol: 'Polish', dut: 'Dutch', nld: 'Dutch',
    swe: 'Swedish', tur: 'Turkish', ara: 'Arabic', hin: 'Hindi', tha: 'Thai', vie: 'Vietnamese', ind: 'Indonesian' };
  // how a track is shown: its name, else its language, else "Track N"
  function trackLabel(t, i) {
    if (!t) return 'Track ' + (i + 1);
    const lang = LANGS[t.lang] || (t.lang ? t.lang.toUpperCase() : '');
    if (t.name) return t.name.indexOf(lang) >= 0 || !lang ? t.name : t.name + ' (' + lang + ')';
    return lang || 'Track ' + (i + 1);
  }
  // default folder of the copies / WAVs of picked audio tracks (Settings › Thumbnails › Audio track copies)
  function defaultTrackDir() { return path.join(localBase(), 'Audio track copies'); }

  /* --- Colors: After Effects' 16 labels. The panel's colors ARE these labels (number 1–16), so a color in the panel
     is the same label in AE. These are AE's default colors/names; the panel reads the user's own ones from AE. --- */
  const AE_LABELS = [[1, 'Red', '#b53838'], [2, 'Yellow', '#e4d84c'], [3, 'Aqua', '#a9cbc7'], [4, 'Pink', '#e5bcc9'],
    [5, 'Lavender', '#a9a9ca'], [6, 'Peach', '#e7c19e'], [7, 'Sea Foam', '#b3c7b3'], [8, 'Blue', '#677de0'],
    [9, 'Green', '#4aa44c'], [10, 'Purple', '#8e2c9a'], [11, 'Orange', '#e8920d'], [12, 'Brown', '#7f452a'],
    [13, 'Fuchsia', '#f46dd6'], [14, 'Cyan', '#3da2a5'], [15, 'Sandstone', '#a89677'], [16, 'Dark Green', '#1e401e']];
  // the 7 colors of versions before 1.15 -> the closest AE label
  const OLD_LABELS = { red: 1, orange: 11, yellow: 2, green: 9, blue: 8, purple: 10, gray: 15 };
  function labelId(v) {
    if (v === undefined || v === null || v === '' || v === 0) return 0;
    const n = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= 16) return n;
    return OLD_LABELS[String(v).toLowerCase()] || 0;
  }
  function hexRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  // a free color (folder colors before 1.15) -> the AE label that looks most like it
  function nearestLabel(hex, pal) {
    const c = hexRgb(hex);
    if (!c) return 0;
    let best = 0, bd = Infinity;
    (pal || AE_LABELS).forEach(l => {
      const q = hexRgb(l[2]);
      if (!q) return;
      const d = 2 * (c[0] - q[0]) ** 2 + 4 * (c[1] - q[1]) ** 2 + 3 * (c[2] - q[2]) ** 2;
      if (d < bd) { bd = d; best = l[0]; }
    });
    return best;
  }
  // folder settings as read from disk: the old free "color" becomes a label
  function normCfg(o) {
    if (!o || typeof o !== 'object') return o;
    if (o.label === undefined && o.color) o.label = nearestLabel(o.color);
    if (o.label !== undefined) o.label = labelId(o.label);
    return o;
  }

  /* --- EXR render layers. The header lists the channels (C.R, C.G, diffuse.R …); a layer is a group of channels
     with colors – "" is the plain R/G/B. Only the panel's preview uses another layer; After Effects gets the file as is. --- */
  // the header(s): multi-part EXRs (Blender 4+/5 writes its render layers as parts) have one header per part
  // parse an EXR header from the start of the file (buf, n bytes read); throws EXR_MORE when it needs more bytes
  const EXR_MORE = new Error('more');
  function exrParse(buf, n) {
    const need = len => { if (len > n) throw EXR_MORE; return true; };
    if (n < 8 || buf.readUInt32LE(0) !== 20000630) return null;
    const ver = buf.readUInt32LE(4), multi = !!(ver & 0x1000);
    if (ver & 0x800 && !multi) return null;                  // deep data: no picture to show
    let p = 8;
    const cstr = () => {
      let e = p;
      for (;;) { if (!need(e + 1)) return null; if (buf[e] === 0) break; e++; }
      const v = buf.toString('latin1', p, e);
      p = e + 1;
      return v;
    };
    const parts = [];
    for (let pi = 0; pi < 2000; pi++) {
      const part = { attrs: [], chans: null, name: '', type: '', chunks: 0 };
      for (let guard = 0; guard < 1000; guard++) {
        const s0 = p;
        const name = cstr();
        if (name === null) return null;
        if (name === '') break;                               // end of this header
        const type = cstr();
        if (type === null || !need(p + 4)) return null;
        const size = buf.readInt32LE(p);
        p += 4;
        if (size < 0 || !need(p + size)) return null;
        part.attrs.push({ name, s0, e: p + size });
        if (name === 'channels' && type === 'chlist') {
          const chans = [];
          let q = p;
          const end = p + size;
          while (q < end && buf[q] !== 0) {
            let e = q;
            while (e < end && buf[e] !== 0) e++;
            chans.push(buf.toString('latin1', q, e));
            q = e + 1 + 16;                                   // pixel type, pLinear, reserved, x/y sampling
          }
          part.chans = chans;
        } else if (name === 'name' && type === 'string') part.name = buf.toString('latin1', p, p + size);
        else if (name === 'type' && type === 'string') part.type = buf.toString('latin1', p, p + size);
        else if (name === 'chunkCount' && size === 4) part.chunks = buf.readInt32LE(p);
        else if (name === 'compression' && size === 1) part.comp = buf[p];
        else if (name === 'dataWindow' && size === 16) part.dw = [buf.readInt32LE(p), buf.readInt32LE(p + 4), buf.readInt32LE(p + 8), buf.readInt32LE(p + 12)];
        p += size;
      }
      if (!part.attrs.length) break;                          // the empty header that ends the list (multi-part)
      parts.push(part);
      if (!multi) break;
      if (!need(p + 1)) return null;
      if (buf[p] === 0) { p++; break; }
    }
    if (!parts.length) return null;
    // layer names: a group of channels with colors ("" = plain R/G/B); in a multi-part file a part's plain R/G/B is
    // called like the part (Blender: "ViewLayer.Combined"). The same name twice: the part's name in front
    const layers = [], seen = new Set();
    parts.forEach((pt, i) => {
      if (/deep/i.test(pt.type) || !pt.chans) return;
      for (const g of exrGroup(pt.chans)) {
        let nm = multi && g === '' ? (pt.name || 'part ' + (i + 1)) : g;
        if (seen.has(nm)) nm = (pt.name || 'part ' + (i + 1)) + (g ? ' · ' + g : '');
        if (seen.has(nm)) continue;
        seen.add(nm);
        const ac = (g ? g + '.' : '') + 'a';
        layers.push({ name: nm, part: i, ff: g, a: pt.chans.some(c => c.toLowerCase() === ac.toLowerCase()) });
      }
    });
    return { multi, long: !!(ver & 0x400), parts, layers, tableAt: p, head: multi ? Buffer.from(buf.slice(0, p)) : null };
  }
  // header info per file (path + size + time) – read once, the thumbnail jobs ask often
  const EXR_SEEN = new Set();
  const exrInfoKnown = file => EXR_SEEN.has(file);
  const EXR_INFO = new Map(), EXR_MAX = 16 << 20;
  const exrRemember = (k, v) => { EXR_SEEN.add(k.slice(0, k.indexOf('|'))); EXR_INFO.set(k, v); if (EXR_INFO.size > 4000) EXR_INFO.delete(EXR_INFO.keys().next().value); return v; };
  function exrInfo(file) {
    let st;
    try { st = fs.statSync(file); } catch (e) { return null; }
    const k = file + '|' + st.size + '|' + st.mtimeMs;
    if (EXR_INFO.has(k)) return EXR_INFO.get(k);
    let fd;
    try { fd = fs.openSync(file, 'r'); } catch (e) { return null; }
    try {
      for (let size = 65536; ; size *= 4) {
        const buf = Buffer.alloc(Math.min(size, EXR_MAX)), n = fs.readSync(fd, buf, 0, buf.length, 0);
        try { return exrRemember(k, exrParse(buf, n)); } catch (e) { if (e !== EXR_MORE || n < buf.length || buf.length >= EXR_MAX) return exrRemember(k, null); }
      }
    } catch (e) { return null; } finally { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
  }
  // the same without blocking the panel (network drives …)
  async function exrInfoA(file) {
    let st;
    try { st = await fsp.stat(file); } catch (e) { return null; }
    const k = file + '|' + st.size + '|' + st.mtimeMs;
    if (EXR_INFO.has(k)) return EXR_INFO.get(k);
    let fh;
    try { fh = await fsp.open(file, 'r'); } catch (e) { return null; }
    try {
      for (let size = 65536; ; size *= 4) {
        const buf = Buffer.alloc(Math.min(size, EXR_MAX)), n = (await fh.read(buf, 0, buf.length, 0)).bytesRead;
        try { return exrRemember(k, exrParse(buf, n)); } catch (e) { if (e !== EXR_MORE || n < buf.length || buf.length >= EXR_MAX) return exrRemember(k, null); }
      }
    } catch (e) { return null; } finally { try { await fh.close(); } catch (e) { /* ignore */ } }
  }
  function exrLayersOfFile(file) {
    const x = exrInfo(file);
    return x ? x.layers.map(l => l.name) : null;
  }
  /* ffmpeg reads only single-part EXRs: the part with the wanted layer is copied into a single-part file in the
     temp folder – just its header and its (still compressed) data, nothing is decoded. Returns what to give ffmpeg. */
  const EXR_TMP = path.join(os.tmpdir(), 'aelib-exr');
  // the panel's window: DWAA/DWAB EXRs are decoded in its Web Workers (outside the panel – tests – none)
  const PANEL_WIN = typeof window !== 'undefined' && window.document ? window : null;
  let JS_DIR = typeof __dirname === 'string' && /[\\/]js$/.test(__dirname) ? __dirname : '';   // set by the Library (extPath/js)
  const EXR_SELF = new Set([8, 9]);                               // DWAA, DWAB: ffmpeg decodes them wrong or not at all
  const exrTmpName = () => path.join(EXR_TMP, process.pid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.exr');
  // the layer with this name – or what is shown without a pick: plain R/G/B, Combined / beauty, else the first
  const exrPick = (x, layer) => (layer !== null && layer !== undefined && x.layers.find(l => l.name === layer)) ||
    x.layers.find(l => l.ff === '' && !x.multi) || x.layers.find(l => /combined|beauty|^c$|rgba/i.test(l.name)) || x.layers[0];
  async function exrForFF(file, layer, made) {
    const x = await exrInfoA(file);
    if (!x || (!x.multi && !EXR_SELF.has(x.parts[0].comp))) return { path: file, layer };
    const L = exrPick(x, layer);
    if (!L) return { path: file, layer: null };
    const pt = x.parts[L.part], tiled = /tile/i.test(pt.type);
    if (EXR_SELF.has(pt.comp)) {
      // decoded by the panel itself, the layer as a small plain EXR
      try {
        await fsp.mkdir(EXR_TMP, { recursive: true });
        const out = exrTmpName();
        await require(path.join(JS_DIR, 'exrtool.js')).toFile({ file, part: L.part, layer: L.ff || null, out, maxSide: 1024 }, PANEL_WIN, JS_DIR);
        if (made) made.push(out);
        return { path: out, layer: null };
      } catch (e) { log('EXR ' + path.basename(file) + ': ' + (e && e.message || e)); return { path: file, layer }; }
    }
    if (!x.multi) return { path: file, layer };
    if (!(pt.chunks > 0)) return { path: file, layer: null };
    let fh;
    try {
      fh = await fsp.open(file, 'r');   // all of it without blocking the panel
      // offset tables of all parts follow the headers
      let tab = x.tableAt;
      for (let i = 0; i < L.part; i++) tab += x.parts[i].chunks * 8;
      const tb = Buffer.alloc(pt.chunks * 8);
      await fh.read(tb, 0, tb.length, tab);
      const hdrParts = [];
      const v = Buffer.alloc(8);
      v.writeUInt32LE(20000630, 0);
      v.writeUInt32LE(2 | (tiled ? 0x200 : 0) | (x.long ? 0x400 : 0), 4);
      hdrParts.push(v);
      for (const at of pt.attrs) if (!/^(name|type|chunkCount|version)$/.test(at.name)) hdrParts.push(x.head.slice(at.s0, at.e));
      hdrParts.push(Buffer.from([0]));
      const hdr = Buffer.concat(hdrParts);
      const chunks = [], offs = Buffer.alloc(pt.chunks * 8);
      let pos = hdr.length + offs.length;
      const pre = tiled ? 16 : 4;                               // after the part number: tile x,y,lx,ly or y – then the size
      const h = Buffer.alloc(4 + pre + 4);
      for (let i = 0; i < pt.chunks; i++) {
        const at = Number(tb.readBigUInt64LE(i * 8));
        if ((await fh.read(h, 0, h.length, at)).bytesRead < h.length) throw new Error('short');
        const size = h.readInt32LE(4 + pre);
        if (size < 0 || size > (512 << 20)) throw new Error('bad chunk');
        const c = Buffer.alloc(pre + 4 + size);
        h.copy(c, 0, 4, 4 + pre + 4);
        await fh.read(c, pre + 4, size, at + h.length);
        offs.writeBigUInt64LE(BigInt(pos), i * 8);
        pos += c.length;
        chunks.push(c);
      }
      await fsp.mkdir(EXR_TMP, { recursive: true });
      const out = exrTmpName();
      await fsp.writeFile(out, Buffer.concat([hdr, offs].concat(chunks)));
      if (made) made.push(out);
      return { path: out, layer: L.ff || null };
    } catch (e) { return { path: file, layer: null }; } finally { try { if (fh) await fh.close(); } catch (e) { /* ignore */ } }
  }
  const unlinkAll = list => { for (const f of list || []) try { fs.unlinkSync(f); } catch (e) { /* ignore */ } };
  function exrGroup(chans) {
    const m = new Map();
    for (const c of chans) {
      const i = c.lastIndexOf('.');
      const layer = i >= 0 ? c.slice(0, i) : '', ch = (i >= 0 ? c.slice(i + 1) : c).toUpperCase();
      if (!m.has(layer)) m.set(layer, new Set());
      m.get(layer).add(ch);
    }
    const out = [];
    m.forEach((set, layer) => { if ((set.has('R') && set.has('G') && set.has('B')) || set.has('Y')) out.push(layer); });
    return out;
  }
  const exrLayerName = l => l === '' ? 'RGBA' : l;
  // the first wanted name the file has – the full name or its last part ("Combined" finds "ViewLayer.Combined");
  // "RGBA" / "default" = the plain R/G/B. Nothing wanted found: null
  function matchExrLayer(layers, wanted) {
    if (!layers || !layers.length) return null;
    const low = layers.map(l => ({ l, full: l.toLowerCase(), last: l.slice(l.lastIndexOf('.') + 1).toLowerCase() }));
    for (const w0 of wanted || []) {
      let w = String(w0 || '').trim().toLowerCase();
      if (!w) continue;
      if (w === 'rgba' || w === 'rgb' || w === 'default') w = '';
      const hit = low.find(x => x.full === w) || (w ? low.find(x => x.last === w) : null);
      if (hit) return hit.l;
    }
    return null;
  }
  const splitNames = v => (Array.isArray(v) ? v : String(v || '').split(/[,;|]/)).map(x => String(x).trim()).filter(Boolean);
  // what versions before 1.15 showed (so their thumbnails aren't made again for nothing)
  const exrOldPick = layers => !layers || !layers.length ? null : layers.indexOf('') >= 0 ? '' : matchExrLayer(layers, ['C', 'rgba', 'beauty', 'Beauty']);

  const scaleF = n => `scale='min(${n},iw)':'min(${n},ih)':force_original_aspect_ratio=decrease`;
  // what the ffmpeg build can do (filled by Library.detectFfmpeg)
  const CAPS = { trc: true, zscale: false, hwaccels: [], opus: true, vorbis: true, webp: false };
  /* Thumbnails and hover strips as WebP when this ffmpeg can (libwebp): with drawn pictures (anime) about half the
     size of a JPG of the same quality. Ones made before stay JPG – Settings › Thumbnails › Convert existing ones.
     Pictures with see-through parts stay PNG. */
  // Settings › Thumbnails › Format: WebP (the default, when this ffmpeg can) or JPG
  const useWebp = () => !!CAPS.webp && CAPS.fmt !== 'jpg';
  const stripExt = () => useWebp() ? '.webp' : '.jpg';
  const stripEnc = () => useWebp() ? ['-c:v', 'libwebp', '-quality', '80', '-compression_level', '4'] : ['-q:v', '4', '-strict', 'unofficial'];
  const thumbExt = png => png ? '.png' : useWebp() ? '.webp' : '.jpg';
  // JPG: full-range YUV (correct blacks), no deprecated yuvj formats -> works with old and new ffmpeg
  const thumbEnc = png => png ? ['-pix_fmt', 'rgba'] : useWebp() ? ['-c:v', 'libwebp', '-quality', '85', '-compression_level', '4'] : ['-q:v', '3', '-strict', 'unofficial'];
  // a thumbnail made again: the ones of the other kinds go
  const unlinkThumbs = (dir, ck, keep) => ['.jpg', '.png', '.webp'].forEach(x => { if (x !== keep) { try { fs.unlinkSync(path.join(dir, 'thumbs', ck + x)); } catch (e) { /* none */ } } });
  /* Brightness and fingerprint of every strip frame, made in the same ffmpeg run as the strip: a tiny copy of it
     (9×8 per frame, RGB) is all it takes – the panel doesn't load the strip again for that (black thumbnails,
     duplicates). -> { m: mean brightness, s: its spread, h: dHash (16 hex digits) } per frame, like app.js made it. */
  const LUM_W = 9, LUM_H = 8;
  const lumChain = n => 'scale=' + (n * LUM_W) + ':' + LUM_H + ':flags=area,format=rgb24';
  function lumFromRaw(buf, n) {
    const W = n * LUM_W, m = [], sd = [], h = [];
    if (!buf || buf.length < W * LUM_H * 3) return null;
    for (let f = 0; f < n; f++) {
      let sum = 0, sq = 0, k = 0, hi = 0, lo = 0, bit = 0;
      for (let y = 0; y < LUM_H; y++) {
        for (let x = 0; x < LUM_W; x++) {
          const i = (y * W + f * LUM_W + x) * 3;
          const l = 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2];
          sum += l; sq += l * l; k++;
          if (x < 8) {
            const a = buf[i] * 3 + buf[i + 1] * 6 + buf[i + 2], b = buf[i + 3] * 3 + buf[i + 4] * 6 + buf[i + 5];
            if (a > b) { if (bit < 32) hi |= 1 << bit; else lo |= 1 << (bit - 32); }
            bit++;
          }
        }
      }
      const mu = sum / k;
      m.push(Math.round(mu)); sd.push(Math.round(Math.sqrt(Math.max(0, sq / k - mu * mu))));
      h.push((hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0'));
    }
    return { m, s: sd, h };
  }
  function readLum(file, n) {
    let buf = null;
    try { buf = fs.readFileSync(file); } catch (e) { return null; }
    try { fs.unlinkSync(file); } catch (e) { /* ignore */ }
    return lumFromRaw(buf, n);
  }
  // the shape of one strip frame (as the panel shows it)
  const stripAr = (meta, stripW) => { const w = meta && meta.w, h = meta && meta.h; if (!(w > 0 && h > 0)) return 16 / 9; const sh = Math.max(2, Math.round(stripW * h / w / 2) * 2); return Math.round(stripW / sh * 1000) / 1000; };
  // a strip made again: the one of the other kind goes
  const unlinkStrips = (dir, ck) => ['.jpg', '.webp'].forEach(x => { try { fs.unlinkSync(path.join(dir, 'strips', ck + x)); } catch (e) { /* none */ } });
  // EXR is linear light: ffmpeg <= 8 converts with -apply_trc, newer builds need zscale
  const trc = ext => (ext === 'exr' && CAPS.trc) ? ['-apply_trc', 'iec61966_2_1'] : [];
  const lin = ext => (ext === 'exr' && !CAPS.trc && CAPS.zscale) ? 'zscale=tin=linear:t=iec61966-2-1:pin=bt709:p=bt709,' : '';
  const PRE = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'];
  const lastLine = s => (String(s || '').trim().split(/\r?\n/).pop() || 'ffmpeg error').slice(0, 240);
  const HW_CODECS = new Set(['h264', 'hevc', 'av1', 'vp9', 'vp8', 'mpeg2video', 'vc1', 'mpeg4']);
  // GPU decoding pays off for big/long clips; short HD clips decode faster on the CPU (no GPU start-up per file)
  function wantHw(mode, a, meta) {
    if (mode === 'off' || a.type !== 'video' || !CAPS.hwaccels.length || !HW_CODECS.has(meta.codec)) return false;
    if (mode === 'on') return true;
    const px = (meta.w || 0) * (meta.h || 0);
    return px >= 2560 * 1440 || ((meta.dur || 0) >= 30 && px >= 1280 * 720);
  }

  async function probe(ff, a, prio) {
    const src = a.type === 'sequence' ? a.seq.mid : a.path;
    const ext = a.type === 'sequence' ? a.seq.ext : a.ext, made = [];
    if (ext === 'exr') {
      // EXR: size and alpha straight from the header – no decoding (DWAA would mean decoding a frame twice)
      const x = await exrInfoA(src), L = x && exrPick(x, null), dw = L && x.parts[L.part].dw;
      if (dw) {
        const m = { codec: 'exr', w: dw[2] - dw[0] + 1, h: dw[3] - dw[1] + 1, alpha: !!L.a, tracks: [] };
        m.pix = m.alpha ? 'gbrapf32le' : 'gbrpf32le';
        if (a.type === 'sequence') { m.frames = a.seq.count; m.dur = a.seq.count / 24; }
        return m;
      }
    }
    let r;
    try { r = await run(ff, ['-hide_banner', '-nostdin'].concat(ext === 'exr' ? await exrIn(ext, src, null, made) : ['-i', src]), 30000, prio); } finally { unlinkAll(made); }
    const m = parseProbe(r.err);
    if (a.type === 'sequence') { m.frames = a.seq.count; m.dur = a.seq.count / 24; }
    if (a.type === 'image') delete m.dur;
    return m;
  }

  // n frames of an image sequence, evenly spread (only these files are decoded, not the whole sequence)
  function seqFrames(a, n) {
    const s = a.seq, out = [];
    const name = k => path.join(a.dir, s.prefix + (s.pad ? String(k).padStart(s.pad, '0') : String(k)) + '.' + s.ext);
    let last = null;
    for (let i = 0; i < n; i++) {
      const target = n === 1 ? s.start : Math.round(s.start + i * (s.end - s.start) / (n - 1));
      let f = null;
      for (let d = 0; d <= 4 && !f; d++) {
        if (exists(name(target + d))) f = name(target + d);
        else if (d && exists(name(target - d))) f = name(target - d);
      }
      f = f || last;
      if (f) { out.push(f); last = f; }
    }
    return out;
  }

  // an EXR input for ffmpeg: a multi-part file goes in as a single-part copy of the part with the layer
  const exrIn = async (ext, f, layer, made) => {
    if (ext !== 'exr') return ['-i', f];
    // the same frame twice (short sequences fill the strip with repeats): made once
    const k = f + '\n' + layer, memo = made && (made.memo || (made.memo = new Map()));
    const r = memo && memo.has(k) ? memo.get(k) : await exrForFF(f, layer, made);
    if (memo) memo.set(k, r);
    return trc(ext).concat(r.layer ? ['-layer', r.layer] : [], ['-i', r.path]);
  };
  async function genThumb(ff, a, meta, dir, ck, size, stripW, o) {
    const made = [];
    try { return await genThumbIn(ff, a, meta, dir, ck, size, stripW, o, made); } finally { unlinkAll(made); }
  }
  async function genThumbIn(ff, a, meta, dir, ck, size, stripW, o, made) {
    o = o || {};
    const wantT = o.thumb !== false, wantS = o.strip !== false && (a.type === 'video' || a.type === 'sequence');
    await fsp.mkdir(path.join(dir, 'thumbs'), { recursive: true });
    const png = !!(meta.alpha || meta.pix === 'pal8' || a.type === 'audio');
    const rel = 'thumbs/' + ck + thumbExt(png);
    const out = path.join(dir, rel);
    // only when the thumbnail is made again (a strip alone leaves the thumbnail as it is)
    if (wantT) unlinkThumbs(dir, ck);
    const enc = thumbEnc(png);
    const ext = a.type === 'sequence' ? a.seq.ext : a.ext;
    const vfT = lin(ext) + scaleF(size) + (png ? '' : ':out_range=full');
    const sS = lin(ext) + 'scale=' + stripW + ':-2:out_range=full';
    const hw = o.hw ? ['-hwaccel', 'auto'] : [];
    const res = { thumb: null, strip: null, sn: 0, hw: !!o.hw };
    const ok = p => { try { return fs.statSync(p).size > 0; } catch (e) { return false; } };

    // videos + sequences: thumbnail and hover strip in ONE ffmpeg run (or only one of them)
    if (wantS) {
      await fsp.mkdir(path.join(dir, 'strips'), { recursive: true });
      const srel = 'strips/' + ck + stripExt();
      const sout = path.join(dir, srel);
      unlinkStrips(dir, ck);
      const dur = a.type === 'sequence' ? a.seq.count / 24 : (meta.dur || 0);
      let inp = [], fc, nS = STRIP_N;
      const stack = (n, base) => {
        let f = '';
        for (let i = 0; i < n; i++) f += '[' + (base + i) + ':v]' + sS + ',trim=end_frame=1,setpts=0[s' + i + '];';
        if (n === 1) return f + '[s0]null[s];';
        for (let i = 0; i < n; i++) f += '[s' + i + ']';
        return f + 'hstack=inputs=' + n + '[s];';
      };
      if (a.type === 'sequence') {
        // only the frames we need – a 4K EXR sequence isn't decoded completely
        const fr = seqFrames(a, STRIP_N);
        nS = fr.length;
        for (const f of fr) inp = inp.concat(await exrIn(ext, f, o.layer, made));
        fc = stack(fr.length, 0);
        if (wantT) { inp = inp.concat(await exrIn(ext, a.seq.mid, o.layer, made)); fc += '[' + fr.length + ':v]' + vfT + '[t]'; }
      } else if (dur > 60) {
        // long clips: jump to 10 points instead of reading the whole file
        for (let i = 0; i < STRIP_N; i++) inp = inp.concat(hw, ['-noaccurate_seek', '-ss', (dur * (i + 0.5) / STRIP_N).toFixed(3), '-i', a.path]);
        fc = stack(STRIP_N, 0);
        if (wantT) { inp = inp.concat(hw, ['-ss', (dur * 0.3).toFixed(3), '-i', a.path]); fc += '[' + STRIP_N + ':v]' + vfT + '[t]'; }
      } else {
        inp = hw.concat(['-skip_frame', 'noref', '-i', a.path]); // B-frames aren't needed for 10 frames
        const fps = dur > 0 ? Math.max(0.01, STRIP_N / dur) : 2;
        const mid = Math.floor(STRIP_N * 0.3);
        fc = wantT
          ? '[0:v]fps=' + fps.toFixed(5) + ',split=2[a][b];' +
            '[a]scale=' + stripW + ':-2:out_range=full,tile=' + STRIP_N + 'x1[s];' +
            "[b]select='eq(n\\," + mid + ")'," + vfT + '[t]'
          : '[0:v]fps=' + fps.toFixed(5) + ',scale=' + stripW + ':-2:out_range=full,tile=' + STRIP_N + 'x1[s]';
      }
      // the strip goes out twice: as the picture, and tiny for its brightness / fingerprint
      const lout = path.join(dir, 'strips', ck + '.lum');
      fc = fc.replace(/;$/, '') + ';[s]split=2[sj][sm];[sm]' + lumChain(Math.max(1, nS)) + '[sl]';
      const r = await run(ff, PRE.concat(inp, ['-filter_complex', fc],
        wantT ? ['-map', '[t]', '-frames:v', '1'].concat(enc, ['-update', '1', out]) : [],
        ['-map', '[sj]', '-frames:v', '1'].concat(stripEnc(), ['-update', '1', sout]),
        ['-map', '[sl]', '-frames:v', '1', '-f', 'rawvideo', lout]), 180000, o.prio);
      if (ok(sout)) {
        res.strip = srel; res.sn = Math.max(1, nS);
        const l = readLum(lout, res.sn);
        if (l) res.lum = Object.assign(l, { ar: stripAr(meta, stripW) });
      } else { try { fs.unlinkSync(lout); } catch (e) { /* none */ } }
      if (!wantT && res.strip) return res;
      if (wantT && ok(out) && (res.strip || !o.hw)) { res.thumb = rel; return res; }
      if (r.code !== 0 && !res.strip) log('strip/thumb failed for ' + a.file + ': ' + lastLine(r.err));
      if (o.hw) { const e = new Error(lastLine(r.err)); e.hw = true; throw e; } // caller retries without GPU
      if (!wantT) throw new Error(lastLine(r.err));
    }
    if (!wantT) return res;

    let tries;
    if (a.type === 'audio') {
      tries = [PRE.concat(['-i', a.path, '-filter_complex',
        'aformat=channel_layouts=mono,showwavespic=s=480x160:colors=0x9aa0a6', '-frames:v', '1', '-update', '1', out])];
    } else {
      let inp;
      if (a.type === 'video') {
        const t = meta.dur > 1 ? Math.max(0, Math.min(meta.dur * 0.3, meta.dur - 0.5)) : 0;
        inp = [t > 0 ? ['-ss', t.toFixed(3), '-i', a.path] : ['-i', a.path], ['-i', a.path]];
      } else {
        const src = a.type === 'sequence' ? a.seq.mid : a.path;
        inp = [];
        // EXR: the picked render layer first (Settings › Thumbnails › EXR preview layer)
        if (ext === 'exr' && o.layer) inp.push(await exrIn(ext, src, o.layer, made));
        inp.push(ext === 'exr' ? await exrIn(ext, src, null, made) : ['-i', src]);
        // multi-layer EXRs (Karma/Mantra/Redshift AOVs): try the usual beauty layer names
        if (ext === 'exr') ['C', 'rgba', 'beauty', 'Beauty'].forEach(l => inp.push(trc(ext).concat(['-layer', l, '-i', src])));
      }
      tries = inp.map(i => PRE.concat(i, ['-frames:v', '1', '-vf', vfT], enc, ['-update', '1', out]));
    }
    let r = null;
    for (const args of tries) {
      r = await run(ff, args, 90000, o.prio);
      if (ok(out)) { res.thumb = rel; return res; }
    }
    throw new Error(lastLine(r && r.err));
  }
  const log = m => { if (typeof console !== 'undefined') console.warn('[tfrog]', m); };
  /* --- batches: up to 8 short clips in ONE ffmpeg run. Starting ffmpeg (and the GPU decoder) costs more than
     decoding a 3-second clip, so for thousands of short scenes (e.g. from AMVerge) this is much faster. --- */
  const BATCH = 8;
  async function probeMany(ff, list, prio) {
    const args = ['-hide_banner', '-nostdin'];
    list.forEach(a => { args.push('-i', a.path); });
    const r = await run(ff, args, 30000 + 5000 * list.length, prio);
    const out = list.map(() => null);
    const parts = String(r.err).split(/^(?=Input #\d+,)/m);
    for (const p of parts) {
      const m = /^Input #(\d+),/.exec(p);
      if (!m || +m[1] >= list.length) continue;
      const meta = parseProbe(p);
      if (meta.w) out[+m[1]] = meta;
    }
    return out;
  }
  async function genThumbBatch(ff, items, size, stripW, o) {
    const hw = o.hw ? ['-hwaccel', 'auto'] : [];
    const inp = [], fc = [], outs = [], res = [];
    const mid = Math.floor(STRIP_N * 0.3);
    for (let k = 0; k < items.length; k++) {
      const { a, meta, dir } = items[k];
      const wT = items[k].need.thumb, wS = items[k].need.strip;
      await fsp.mkdir(path.join(dir, 'thumbs'), { recursive: true });
      await fsp.mkdir(path.join(dir, 'strips'), { recursive: true });
      const png = !!(meta.alpha || meta.pix === 'pal8');
      const rel = 'thumbs/' + a.ck + thumbExt(png), srel = 'strips/' + a.ck + stripExt();
      const out = path.join(dir, rel), sout = path.join(dir, srel);
      if (wT) unlinkThumbs(dir, a.ck);
      if (wS) unlinkStrips(dir, a.ck);
      inp.push(...hw, '-i', a.path);
      const fps = Math.max(0.01, STRIP_N / meta.dur);
      const tChain = "select='eq(n\\," + mid + ")'," + scaleF(size) + (png ? '' : ':out_range=full') + '[t' + k + ']';
      const sChain = 'scale=' + stripW + ':-2:out_range=full,tile=' + STRIP_N + 'x1,split=2[s' + k + '][m' + k + '];[m' + k + ']' + lumChain(STRIP_N) + '[l' + k + ']';
      const lout = path.join(dir, 'strips', a.ck + '.lum');
      const head = '[' + k + ':v]fps=' + fps.toFixed(5);
      fc.push(wT && wS ? head + ',split=2[a' + k + '][b' + k + '];[a' + k + ']' + sChain + ';[b' + k + ']' + tChain
        : wT ? head + ',' + tChain : head + ',' + sChain);
      if (wT) outs.push('-map', '[t' + k + ']', '-frames:v', '1', ...thumbEnc(png), '-update', '1', out);
      if (wS) outs.push('-map', '[s' + k + ']', '-frames:v', '1', ...stripEnc(), '-update', '1', sout, '-map', '[l' + k + ']', '-frames:v', '1', '-f', 'rawvideo', lout);
      res.push({ rel, srel, out, sout, lout, wT, wS, ar: stripAr(meta, stripW) });
    }
    const r = await run(ff, PRE.concat(inp, ['-filter_complex', fc.join(';')], outs), 120000 + 20000 * items.length, o.prio);
    const ok = p => { try { return fs.statSync(p).size > 0; } catch (e) { return false; } };
    return {
      code: r.code, err: r.err,
      items: res.map(x => {
        const l = x.wS ? readLum(x.lout, STRIP_N) : null;
        if (!((!x.wT || ok(x.out)) && (!x.wS || ok(x.sout)))) return null;
        return { thumb: x.wT ? x.rel : undefined, strip: x.wS ? x.srel : undefined, sn: STRIP_N, lum: l ? Object.assign(l, { ar: x.ar }) : null };
      })
    };
  }
  /* pictures: up to 8 in ONE ffmpeg run (TIFF, TGA, PSD, DPX … – PNG/JPG/BMP are scaled by the panel itself).
     -> per item the thumbnail's path inside the cache folder, or null when that one didn't come out */
  async function genImageBatch(ff, items, size, o) {
    const inp = [], fc = [], outs = [], res = [];
    for (let k = 0; k < items.length; k++) {
      const { a, meta, dir } = items[k];
      await fsp.mkdir(path.join(dir, 'thumbs'), { recursive: true });
      const png = !!(meta.alpha || meta.pix === 'pal8');
      const rel = 'thumbs/' + a.ck + thumbExt(png), out = path.join(dir, rel);
      unlinkThumbs(dir, a.ck);
      inp.push('-i', a.path);
      fc.push('[' + k + ':v]' + scaleF(size) + (png ? '' : ':out_range=full') + '[t' + k + ']');
      outs.push('-map', '[t' + k + ']', '-frames:v', '1', ...thumbEnc(png), '-update', '1', out);
      res.push({ rel, out });
    }
    await run(ff, PRE.concat(inp, ['-filter_complex', fc.join(';')], outs), 60000 + 15000 * items.length, o && o.prio);
    const ok = p => { try { return fs.statSync(p).size > 0; } catch (e) { return false; } };
    return res.map(x => ok(x.out) ? x.rel : null);
  }

  // the frame files of an image sequence, in order
  function seqFilesOf(a) {
    if (a.type !== 'sequence' || !a.seq) return [a.path];
    const q = t => String(t || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + q(a.seq.prefix) + '(\\d+)\\.' + q(a.seq.ext) + '$', 'i');
    let names = [];
    const dir = a.dir || path.dirname(a.path);
    try { names = fs.readdirSync(dir); } catch (e) { return [a.path]; }
    const hit = [];
    for (const n of names) {
      const m = re.exec(n);
      if (!m) continue;
      const k = parseInt(m[1], 10);
      if (k >= a.seq.start && k <= a.seq.end && (!a.seq.pad || m[1].length === a.seq.pad)) hit.push([k, n]);
    }
    return hit.sort((x, y) => x[0] - y[0] || ncmp(x[1], y[1])).map(x => path.join(dir, x[1]));
  }
  /* The frames of an image sequence as an ffmpeg input. Numbers that follow each other: the name pattern. With
     gaps (renders on twos, "always detect") ffmpeg's image reader would stop at the first missing number – the
     frames then go in as a list, one after another. extra: options for the decoder (EXR). */
  let SEQ_LIST_N = 0;
  async function seqInput(a, fps, extra, made) {
    const s = a.seq;
    if (!s.gaps) return ['-f', 'image2', '-framerate', String(fps), '-start_number', String(s.start)].concat(extra || [], ['-i', s.pattern]);
    const files = seqFilesOf(a);
    const list = path.join(os.tmpdir(), 'aelib-seq-' + process.pid + '-' + Date.now().toString(36) + '-' + (SEQ_LIST_N++) + '.txt');
    const d = (1 / fps).toFixed(6);
    const line = f => "file '" + f.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'\nduration " + d;
    await fsp.writeFile(list, 'ffconcat version 1.0\n' + files.map(line).join('\n') + '\n', 'utf8');
    if (made) made.push(list);
    return ['-f', 'concat', '-safe', '0'].concat(extra || [], ['-i', list]);
  }

  async function genPreview(ff, vp9, a, meta, dir, ck, prio, layer) {
    const made = [];
    try { return await genPreviewIn(ff, vp9, a, meta, dir, ck, prio, layer, made); } finally { unlinkAll(made); try { if (made.dir) fs.rmdirSync(made.dir); } catch (e) { /* ignore */ } }
  }
  async function genPreviewIn(ff, vp9, a, meta, dir, ck, prio, layer, made) {
    await fsp.mkdir(path.join(dir, 'previews'), { recursive: true });
    const rel = 'previews/' + ck + (vp9 ? '.webm' : '.mp4');
    const out = path.join(dir, rel);
    try { fs.unlinkSync(out); } catch (e) { /* ignore */ }
    let inp, dur, ext = a.ext;
    if (a.type === 'sequence') {
      ext = a.seq.ext;
      dur = a.seq.count / 24;
      const mp = ext === 'exr' && await exrInfoA(a.seq.mid);
      if (mp && (mp.multi || EXR_SELF.has(mp.parts[0].comp))) {
        // multi-part EXRs: every frame as a single-part copy of the part with the layer (only that part's data)
        const d = made.dir = path.join(EXR_TMP, 'seq-' + process.pid + '-' + Date.now().toString(36));
        await fsp.mkdir(d, { recursive: true });
        const s = a.seq, name = k => path.join(a.dir, s.prefix + (s.pad ? String(k).padStart(s.pad, '0') : String(k)) + '.' + s.ext);
        let n = 0, ffl = null;
        for (let k = s.start; k <= s.end; k++) {
          if (!exists(name(k))) continue;
          const r = await exrForFF(name(k), layer, made);
          if (r.path === name(k)) continue;
          const to = path.join(d, 'f_' + String(n++).padStart(6, '0') + '.exr');
          await fsp.rename(r.path, to);
          made.push(to);
          ffl = r.layer;
        }
        inp = ['-f', 'image2', '-framerate', '24', '-start_number', '0'].concat(trc(ext), ffl ? ['-layer', ffl] : [], ['-i', path.join(d, 'f_%06d.exr')]);
      } else inp = await seqInput(a, 24, trc(ext).concat(ext === 'exr' && layer ? ['-layer', layer] : []), made);
    } else {
      dur = meta.dur || 0;
      inp = (dur > 120 ? ['-t', '120'] : []).concat(['-i', a.path]);
      dur = Math.min(dur, 120);
    }
    const vf = [];
    if (dur > 8) vf.push('setpts=PTS*' + (6 / dur).toFixed(6)); // long clips become a 6 s time-lapse
    vf.push('fps=15', lin(ext) + scaleF(PREV) + ':force_divisible_by=2');
    const enc = vp9
      ? ['-c:v', 'libvpx-vp9', '-pix_fmt', meta.alpha ? 'yuva420p' : 'yuv420p', '-b:v', '0', '-crf', '40',
         '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0']
      : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '30', '-movflags', '+faststart'];
    const r = await run(ff, PRE.concat(inp, ['-an', '-vf', vf.join(',')], enc, [out]), 600000, prio);
    if (exists(out) && fs.statSync(out).size > 0) return rel;
    throw new Error(lastLine(r.err));
  }

  // sound preview for the player: Opus/Vorbis in OGG (plays in the panel), else plain WAV; at most 15 min
  async function genAudio(ff, a, dir, ck, ti) {
    await fsp.mkdir(path.join(dir, 'audio'), { recursive: true });
    const ogg = CAPS.opus || CAPS.vorbis;
    const rel = 'audio/' + ck + (ti ? '_t' + ti : '') + (ogg ? '.ogg' : '.wav');
    const out = path.join(dir, rel);
    try { fs.unlinkSync(out); } catch (e) { /* ignore */ }
    const enc = CAPS.opus ? ['-c:a', 'libopus', '-b:a', '128k'] : CAPS.vorbis ? ['-c:a', 'libvorbis', '-q:a', '5'] : ['-c:a', 'pcm_s16le'];
    const r = await run(ff, PRE.concat(['-i', a.path, '-vn', '-map', '0:a:' + (ti || 0), '-ac', '2', '-ar', '48000', '-t', '900'], enc, [out]), 300000);
    if (exists(out) && fs.statSync(out).size > 0) return rel;
    throw new Error(lastLine(r.err));
  }

  /* ---------- Scan ---------- */
  function detectSeq(cands, force) {
    const groups = new Map();
    const singles = [];
    for (const c of cands) {
      if (c.type !== 'image' || !SEQ_EXT.has(c.ext)) { singles.push(c); continue; }
      const m = /^(.*?)(\d+)$/.exec(stem(c.name));
      if (!m) { singles.push(c); continue; }
      const key = m[1].toLowerCase() + '|' + c.ext;
      let g = groups.get(key);
      if (!g) { g = { prefix: m[1], ext: c.ext, items: [] }; groups.set(key, g); }
      g.items.push({ c, n: parseInt(m[2], 10), len: m[2].length, zero: m[2].length > 1 && m[2][0] === '0' });
    }
    // same prefix but different digit counts: unpadded numbers (1 … 240) are one sequence, padded ones are split by length
    for (const [key, g] of Array.from(groups)) {
      const lens = new Set(g.items.map(i => i.len));
      if (lens.size === 1) { g.pad = g.items[0].len; continue; }
      if (!g.items.some(i => i.zero)) { g.pad = 0; continue; }
      groups.delete(key);
      for (const L of lens) groups.set(key + '|' + L, { prefix: g.prefix, ext: g.ext, pad: L, items: g.items.filter(i => i.len === L) });
    }
    const seqs = [];
    for (const g of groups.values()) {
      const cnt = g.items.length;
      g.items.sort((x, y) => x.n - y.n);
      const span = g.items[cnt - 1].n - g.items[0].n + 1;
      const rend = g.ext === 'exr' || g.ext === 'dpx';   // render formats: short renders (a few frames) are sequences too
      // automatic: only numbers that (nearly) follow each other, and enough of them. "always detect" (force) takes
      // every group of numbered files – also with gaps (renders on twos, frames that were deleted)
      const dense = span <= cnt * 1.1 + 1;
      const ok = cnt >= 2 && (force || (dense &&
        ((g.pad >= 4 && cnt >= (rend ? 3 : 8)) || (g.pad >= 3 && cnt >= (rend ? 8 : 24)) || (g.pad === 0 && cnt >= (rend ? 8 : 24)))));
      if (ok) { g.gaps = span > cnt; seqs.push(g); } else g.items.forEach(i => singles.push(i.c));
    }
    return { singles, seqs };
  }

  // the same file as at the last scan (name, size, time, what lies next to it)
  function sameAsset(a, b) {
    return a.sig === b.sig && a.file === b.file && a.type === b.type && a.size === b.size && a.mtime === b.mtime &&
      JSON.stringify(a.side || null) === JSON.stringify(b.side || null) && JSON.stringify(a.seq || null) === JSON.stringify(b.seq || null);
  }
  // a scan that found exactly what the last one found
  // the folder as the last scan left it (scan.json, shown when the panel opened) is what is there now
  function sameAsSnap(o, r) {
    if (!o || !o.snap || !o.tree || !r.tree || o.assets.length !== r.assets.length) return false;
    const js = x => x ? JSON.stringify(x) : '';
    for (let i = 0; i < r.assets.length; i++) {
      const p = o.assets[i], q = r.assets[i];
      if (p.key !== q.key || p.sig !== q.sig || p.type !== q.type || p.name !== q.name || p.ck !== q.ck || js(p.side) !== js(q.side) || js(p.seq) !== js(q.seq) || js(p.cfg) !== js(q.cfg)) return false;
    }
    const sig = t => { const out = []; (function w(n) { out.push(n.rel, n.error || '', n.own ? JSON.stringify(n.own) : '', n.assets.length); n.children.forEach(w); })(t); return out.join('\n'); };
    return sig(o.tree) === sig(r.tree) && JSON.stringify(o.partial || []) === JSON.stringify(r.partial || []);
  }
  function sameScan(o, r) {
    if (!o || !o.tree || !r.tree || o.assets.length !== r.assets.length) return false;
    for (let i = 0; i < r.assets.length; i++) if (o.assets[i] !== r.assets[i]) return false;
    const sig = t => { const out = []; (function w(n) { out.push(n.rel, n.error || '', n.own ? JSON.stringify(n.own) : ''); n.children.forEach(w); })(t); return out.join('\n'); };
    return sig(o.tree) === sig(r.tree) && JSON.stringify(o.partial || []) === JSON.stringify(r.partial || []);
  }
  /* Files that are gone from where they were and lie somewhere else now: moved (same name, size and time) or
     renamed (same kind, size and time – and nothing else that looks the same). -> [{ from, to }] */
  function matchMoved(gone, fresh) {
    const pairs = [];
    const pass = (keyOf) => {
      const g = new Map(), f = new Map();
      const add = (m, a) => { const k = keyOf(a); if (k === null) return; const l = m.get(k); if (l) l.push(a); else m.set(k, [a]); };
      gone.forEach(a => { if (!a._mv) add(g, a); });
      fresh.forEach(a => { if (!a._mv) add(f, a); });
      g.forEach((gl, k) => {
        const fl = f.get(k);
        if (!fl || gl.length !== 1 || fl.length !== 1) return;
        gl[0]._mv = fl[0]._mv = true;
        pairs.push({ from: gl[0], to: fl[0] });
      });
    };
    pass(a => a.type + '|' + String(a.file).toLowerCase() + '|' + a.sig);
    pass(a => a.type === 'sequence' || !(a.size > 0) ? null : a.type + '|' + a.ext + '|' + a.sig);
    gone.forEach(a => { delete a._mv; });
    fresh.forEach(a => { delete a._mv; });
    return pairs;
  }
  function findMoved(oldAssets, newAssets, partial) {
    const nk = new Set(newAssets.map(a => a.key)), ok = new Set(oldAssets.map(a => a.key));
    const unknown = (partial || []).map(r => (IS_WIN ? String(r).toLowerCase() : String(r)).replace(/\\/g, '/'));
    const hidden = a => unknown.some(r => { const p = IS_WIN ? String(a.relp || '').toLowerCase() : String(a.relp || ''); return r === '' || p.indexOf(r + '/') === 0; });
    const gone = oldAssets.filter(a => !nk.has(a.key) && !hidden(a));
    const fresh = newAssets.filter(a => !ok.has(a.key));
    return { gone, fresh, pairs: gone.length && fresh.length ? matchMoved(gone, fresh) : [] };
  }

  /* opts.reuse = { tree: the tree of the last scan, dirs: [rel, …] folders in which something changed } – the
     watcher's way in: only those folders (and the folder above each – what a folder is shown as can change) are read
     again; everything else is taken over from the last scan as it is. A folder whose settings file changed is read
     again with everything below it (the settings are inherited). -> { tree, assets, partial, read: folders read } */
  async function scanRoot(rootPath, opts) {
    opts = opts || {};
    const st = await fsp.stat(rootPath);
    if (!st.isDirectory()) throw new Error('Not a folder: ' + rootPath);
    const rootName = path.basename(rootPath.replace(/[\\/]+$/, '')) || rootPath;
    const tree = { name: rootName, rel: '', path: rootPath, children: [], assets: [], cfg: {}, own: null, total: 0 };
    const all = [];
    // folders whose content is unknown this time (subfolders switched off, unreadable): their thumbnails stay
    const partial = [];
    let read = 0;

    const lc = v => IS_WIN ? String(v).toLowerCase() : String(v);
    const upOf = d => d.indexOf('/') >= 0 ? d.slice(0, d.lastIndexOf('/')) : '';
    const reuse = opts.reuse && opts.reuse.tree && Array.isArray(opts.reuse.dirs) && !opts.noSub ? opts.reuse : null;
    // dirty: read this folder again · onPath: dirty, or something below it is
    const dirty = new Set(), onPath = new Set();
    if (reuse) {
      for (let d of reuse.dirs) {
        d = lc(String(d).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));
        if (d === '.') d = '';
        dirty.add(d);
        if (d !== '') dirty.add(upOf(d));
        for (let x = d; ; x = upOf(x)) { onPath.add(x); if (x === '') break; }
      }
      // folders that couldn't be read last time are tried again
      (function errs(n) {
        if (n.error) { const d = lc(n.rel); dirty.add(d); for (let x = d; ; x = upOf(x)) { onPath.add(x); if (x === '') break; } }
        n.children.forEach(errs);
      })(reuse.tree);
    }
    // a folder of the last scan in which (and below which) nothing happened: taken over as it is
    const keep = old => old;
    const newNode = (name, rel, p, parentCfg, old, full) => ({ name, rel, path: p, children: [], assets: [], cfg: {}, own: null, total: 0, parentCfg, _old: old || null, _full: !!full });

    const mk = (o, cfg) => {
      o.root = rootPath;
      o.key = normKey(o.path);
      const relp = path.relative(rootPath, o.path).replace(/\\/g, '/');
      o.relp = relp;
      o.ck = sha(IS_WIN ? relp.toLowerCase() : relp);
      o.cfg = cfg;
      return o;
    };
    // a folder that only holds one image sequence is shown as that sequence, in the folder above
    const asSeq = (child, node, side) => {
      const a = child.assets[0];
      a.name = child.name;
      a.folder = node.rel;
      a.cfg = child.own ? child.cfg : node.cfg;
      if (child.own) a.cfgOwn = true;
      a.side = a.side || (side && side[child.name.toLowerCase()]) || null;
      a.seqFolder = true;
      return a;
    };

    async function walk(node) {
      const old = node._old, full = node._full;
      delete node._old; delete node._full;

      // nothing happened in this folder itself, only somewhere below: its own clips stay, only the way down is walked
      if (old && !full && !dirty.has(lc(node.rel))) {
        node.own = old.own; node.cfg = old.cfg;
        delete node.parentCfg;
        node.assets = old.assets.slice();
        const kids = old.children.map(ch => onPath.has(lc(ch.rel)) ? newNode(ch.name, ch.rel, ch.path, node.cfg, ch, false) : keep(ch));
        await Promise.all(kids.map(k => k.parentCfg !== undefined ? walk(k) : null));
        for (const child of kids) {
          if (child.seqFolder) node.assets.push(asSeq(child, node, null));   // (an event got lost: shown right anyway)
          else node.children.push(child);
        }
        if (node.children.length !== kids.length) node.assets.sort((x, y) => ncmp(x.name, y.name));
        return;
      }

      read++;
      let ents;
      try { ents = await fsp.readdir(node.path, { withFileTypes: true }); }
      catch (e) { node.error = e.message; partial.push(node.rel); return; }
      const files = [], dirs = [];
      for (const e of ents) {
        const n = e.name;
        if (n[0] === '.' || n === CACHE_DIR) continue;
        let isDir = e.isDirectory(), isFile = e.isFile();
        if (isFile && TEMP_FILE.test(n)) continue;
        if (e.isSymbolicLink()) {
          try { const s = await fsp.stat(path.join(node.path, n)); isDir = s.isDirectory(); isFile = s.isFile(); }
          catch (x) { continue; }
        }
        if (isDir) dirs.push(n); else if (isFile) files.push(n);
      }
      node.own = normCfg(files.indexOf(CONFIG_FILE) >= 0 ? readJson(path.join(node.path, CONFIG_FILE), null)
        : files.indexOf(OLD_CONFIG_FILE) >= 0 ? readJson(path.join(node.path, OLD_CONFIG_FILE), null) : null);
      node.cfg = Object.assign({}, node.parentCfg || {}, node.own || {});
      delete node.parentCfg;
      // what lies below may be taken over only when it still inherits the same settings
      const same = !!old && !full && JSON.stringify(old.own || null) === JSON.stringify(node.own || null);

      const side = {};
      let cands = [];
      for (const f of files) {
        const low = f.toLowerCase();
        let sm = /^(.+)\.preview\.([a-z0-9]+)$/.exec(low), sk = sm ? sm[1] : null;
        if (!sm) { sm = /^_?preview\.([a-z0-9]+)$/.exec(low); if (sm) { sk = '@'; sm = [sm[0], '@', sm[1]]; } }
        if (sm) {
          const s = side[sk] || (side[sk] = {});
          if (SIDE_IMG.has(sm[2])) s.thumb = path.join(node.path, f);
          else if (SIDE_VID.has(sm[2])) s.video = path.join(node.path, f);
          continue;
        }
        const ext = extOf(f), type = TYPE_BY_EXT[ext];
        if (type) cands.push({ name: f, ext, type });
      }
      // an image with the same name as a clip (clip_0001.mp4 + clip_0001.jpg, e.g. AMVerge) is not an asset of its own
      // (and no image sequence) – it is used as that clip's thumbnail, so no second thumbnail is made
      if (opts.pairThumbs !== false && node.cfg.pairThumbs !== false) {
        const vids = new Set(cands.filter(c => c.type === 'video').map(c => stem(c.name).toLowerCase()));
        if (vids.size) {
          cands = cands.filter(c => {
            const k = stem(c.name).toLowerCase();
            if (c.type !== 'image' || !PAIR_IMG.has(c.ext) || !vids.has(k)) return true;
            const sd = side[k] || (side[k] = {});
            if (!sd.thumb) { sd.thumb = path.join(node.path, c.name); sd.pair = true; }
            return false;
          });
        }
      }

      const seqMode = node.cfg.sequences;
      let singles = cands, seqs = [];
      if (seqMode !== false) { const r = detectSeq(cands, seqMode === true); singles = r.singles; seqs = r.seqs; }

      await Promise.all(singles.map(async c => {
        const p = path.join(node.path, c.name);
        let s; try { s = await fsp.stat(p); } catch (e) { return; }
        const nm = stem(c.name);
        node.assets.push(mk({
          name: nm, file: c.name, ext: c.ext, type: c.type, path: p, dir: node.path, folder: node.rel,
          size: s.size, mtime: s.mtimeMs, sig: s.size + '-' + Math.floor(s.mtimeMs) + '-' + CACHE_VER,
          side: side[nm.toLowerCase()] || null, seq: null
        }, node.cfg));
      }));

      for (const g of seqs) {
        const first = g.items[0], last = g.items[g.items.length - 1], mid = g.items[Math.floor(g.items.length / 2)];
        const fp = path.join(node.path, first.c.name);
        let s1, s2;
        try { s1 = await fsp.stat(fp); s2 = await fsp.stat(path.join(node.path, last.c.name)); } catch (e) { continue; }
        const nm = g.prefix.replace(/[\s._\-]+$/, '') || node.name;
        const seq = {
          start: first.n, end: last.n, count: g.items.length, pad: g.pad, ext: g.ext, prefix: g.prefix,
          mid: path.join(node.path, mid.c.name),
          pattern: path.join(node.path, g.prefix.replace(/%/g, '%%') + (g.pad ? '%0' + g.pad + 'd.' : '%d.') + g.ext)
        };
        if (g.gaps) seq.gaps = true;             // numbers are missing in between
        node.assets.push(mk({
          name: nm, file: first.c.name, ext: g.ext, type: 'sequence', path: fp, dir: node.path, folder: node.rel,
          size: s1.size, mtime: Math.max(s1.mtimeMs, s2.mtimeMs),
          sig: g.items.length + '-' + first.n + '-' + Math.floor(Math.max(s1.mtimeMs, s2.mtimeMs)) + '-' + CACHE_VER,
          side: side[nm.toLowerCase()] || side[g.prefix.toLowerCase()] || side['@'] || null,
          seq
        }, node.cfg));
      }

      // a folder that only holds one image sequence becomes a single asset in its parent
      if (node.rel !== '' && dirs.length === 0 && singles.length === 0 && seqs.length === 1 && node.assets.length === 1) {
        node.seqFolder = true;
        return;
      }

      // read again, but the same as before: the clip stays the one it was (the panel sees that nothing changed)
      if (same) {
        const byKey = new Map();
        for (const a of old.assets) if (!a.seqFolder) byKey.set(a.key, a);
        node.assets = node.assets.map(a => { const b = byKey.get(a.key); return b && sameAsset(a, b) ? b : a; });
      }

      dirs.sort(ncmp);
      if (opts.noSub) dirs.forEach(dn => partial.push(node.rel ? node.rel + '/' + dn : dn));
      // the folders of the last scan by name, and the sequences that were shown instead of a folder
      const oldDir = new Map(), oldSeq = new Map();
      if (same) {
        old.children.forEach(ch => oldDir.set(lc(ch.name), ch));
        old.assets.forEach(a => { if (a.seqFolder && a.dir) oldSeq.set(lc(path.basename(a.dir)), a); });
      }
      const kept = [];
      // subfolders are read side by side (Node's file threads do several at once – much faster on network drives and HDDs)
      const kids = [];
      for (const dn of (opts.noSub ? [] : dirs)) {
        const rel = node.rel ? node.rel + '/' + dn : dn, p = path.join(node.path, dn), k = lc(dn);
        const od = oldDir.get(k), os_ = oldSeq.get(k), touched = !same || onPath.has(lc(rel));
        if (od && !touched) kids.push(keep(od));
        else if (os_ && !touched) kept.push(os_);
        else kids.push(newNode(dn, rel, p, node.cfg, same ? od : null, !same || !od));
      }
      await Promise.all(kids.map(k => k.parentCfg !== undefined ? walk(k) : null));
      for (const child of kids) {
        if (child.seqFolder) node.assets.push(asSeq(child, node, side));
        else node.children.push(child);
      }
      for (const a of kept) node.assets.push(a);
      node.assets.sort((x, y) => ncmp(x.name, y.name));
    }

    tree._old = reuse ? reuse.tree : null;
    tree._full = !reuse;
    await walk(tree);
    (function collect(n) {
      let t = n.assets.length;
      for (const a of n.assets) all.push(a);
      for (const ch of n.children) t += collect(ch);
      n.total = t;
      return t;
    })(tree);
    return { tree, assets: all, partial, read };
  }

  /* ---------- Cache ---------- */
  // one subfolder per library folder: "<folder name>-<8 hex>" (the hex part tells folders with the same name apart)
  const cacheDirName = rootPath => (safeName(path.basename(String(rootPath).replace(/[\\/]+$/, ''))) || 'library') + '-' + sha(normKey(rootPath)).slice(0, 8);
  function defaultThumbDir() { return path.join(localBase(), 'Thumbnails'); }
  function setHidden(p, on) {
    if (!IS_WIN) return;
    try { cp.spawn('attrib', [on ? '+h' : '-h', p], { windowsHide: true }).on('error', () => {}); } catch (e) { /* ignore */ }
  }
  /* The thumbnail index of a library folder, as it is written: "index2.json" (since 1.19). In memory nothing changed;
     on disk the picture names are only their ending (they are named after the clip: "thumbs/<ck>.jpg" -> ".jpg"),
     the same file details (codec, size, fps, audio tracks …) are written once for all clips that share them, and a
     clip's picture fingerprints are one base64 text. About half the size of the old index.json – which stays as it
     was, so an older version of the panel still finds its thumbnails. */
  const CACHE_FILE = 'index2.json', CACHE_FILE_OLD = 'index.json';
  const CACHE_PATHS = { thumb: 'thumbs/', strip: 'strips/', preview: 'previews/', audio: 'audio/' };
  const hasCacheIndex = dir => exists(path.join(dir, CACHE_FILE)) || exists(path.join(dir, CACHE_FILE_OLD));
  // what a clip's details / fingerprints look like written – remembered per object (they are replaced, never changed)
  const ENC_META = new WeakMap(), ENC_LUM = new WeakMap();
  function cacheEncode(items) {
    const metas = [], mi = new Map(), out = {};
    for (const ck in items) {
      const e = items[ck], o = {};
      for (const k in e) {
        const v = e[k], dir = CACHE_PATHS[k];
        if (dir && typeof v === 'string') o[k] = v.length > dir.length + ck.length && v.indexOf(dir + ck) === 0 && v.indexOf('/', dir.length) < 0 ? v.slice(dir.length + ck.length) : v;
        else if (k === 'meta' && v && typeof v === 'object' && !Array.isArray(v)) {
          let key = ENC_META.get(v);
          if (key === undefined) { const rest = Object.assign({}, v); delete rest.dur; key = JSON.stringify(rest); ENC_META.set(v, key); }
          let i = mi.get(key);
          if (i === undefined) { i = metas.length; metas.push(key); mi.set(key, i); }
          o.meta = v.dur !== undefined ? [i, v.dur] : [i];
        } else if (k === 'lum' && v && Array.isArray(v.h)) {
          let l = ENC_LUM.get(v);
          if (!l) {
            l = v.h.every(h => typeof h === 'string' && h.length === 16) ? Object.assign({}, v, { h: Buffer.from(v.h.join(''), 'hex').toString('base64') }) : v;
            ENC_LUM.set(v, l);
          }
          o.lum = l;
        } else if (k === 'at' && v && typeof v === 'object') {
          const at = {};
          for (const t in v) at[t] = typeof v[t] === 'string' && v[t].indexOf('audio/' + ck) === 0 && v[t].indexOf('/', 6) < 0 && v[t].length > 6 + ck.length ? v[t].slice(6 + ck.length) : v[t];
          o.at = at;
        } else o[k] = v;
      }
      out[ck] = o;
    }
    return '{"v":2,"metas":' + JSON.stringify(metas) + ',"items":' + JSON.stringify(out) + '}';
  }
  // -> the items as they are in memory, from either file (old: as they are). Clips with the same details share one
  // object for them; a clip's fingerprints (lum.h) stay one base64 text until duplicates are looked for
  function cacheDecode(j) {
    if (!j || !j.items || typeof j.items !== 'object') return {};
    if (j.v === CACHE_VER) return j.items;
    if (j.v !== 2) return {};
    const keys = Array.isArray(j.metas) ? j.metas : [], objs = [];
    const metaOf = i => {
      if (objs[i] === undefined) { try { objs[i] = JSON.parse(keys[i]); } catch (x) { objs[i] = {}; } ENC_META.set(objs[i], keys[i]); }
      return objs[i];
    };
    for (const ck in j.items) {
      const e = j.items[ck];
      if (!e || typeof e !== 'object') { delete j.items[ck]; continue; }
      const t = e.thumb, st = e.strip;
      if (typeof t === 'string' && t.indexOf('/') < 0) e.thumb = 'thumbs/' + ck + t;
      if (typeof st === 'string' && st.indexOf('/') < 0) e.strip = 'strips/' + ck + st;
      if (typeof e.preview === 'string' && e.preview.indexOf('/') < 0) e.preview = 'previews/' + ck + e.preview;
      if (typeof e.audio === 'string' && e.audio.indexOf('/') < 0) e.audio = 'audio/' + ck + e.audio;
      if (e.at && typeof e.at === 'object') for (const t in e.at) if (typeof e.at[t] === 'string' && e.at[t].indexOf('/') < 0) e.at[t] = 'audio/' + ck + e.at[t];
      if (Array.isArray(e.meta)) {
        const i = e.meta[0], base = metaOf(i);
        if (e.meta.length > 1) { const m = Object.assign({}, base, { dur: e.meta[1] }); ENC_META.set(m, keys[i]); e.meta = m; }
        else e.meta = base;
      }
    }
    return j.items;
  }
  // a clip's picture fingerprints as a list (16 hex digits per frame) – they can be one base64 text (as saved)
  function lumHashes(h) {
    if (typeof h !== 'string') return h || null;
    const hx = Buffer.from(h, 'base64').toString('hex'), out = [];
    for (let i = 0; i + 16 <= hx.length; i += 16) out.push(hx.slice(i, i + 16));
    return out;
  }

  class Cache {
    // pre: the index file, already read (the panel reads it while it opens, next to scan.json)
    constructor(rootPath, fallbackBase, customBase, pre) {
      this.root = rootPath;
      const primary = customBase ? path.join(customBase, cacheDirName(rootPath)) : inLibDir(rootPath, CACHE_DIR, OLD_CACHE_DIR);
      try {
        const isNew = !exists(primary);
        fs.mkdirSync(primary, { recursive: true });
        const probeFile = path.join(primary, '.w');
        fs.writeFileSync(probeFile, '1');
        fs.unlinkSync(probeFile);
        this.dir = primary;
        if (IS_WIN && isNew && !customBase) { try { cp.spawn('attrib', ['+h', primary], { windowsHide: true }).on('error', () => {}); } catch (e) { /* ignore */ } }
      } catch (e) {
        this.dir = path.join(fallbackBase, 'cache', sha(normKey(rootPath)));
        fs.mkdirSync(this.dir, { recursive: true });
      }
      this.file = path.join(this.dir, CACHE_FILE);
      this.items = cacheDecode(pre && pre.dir === this.dir ? pre.j : exists(this.file) ? readJson(this.file, null) : readJson(path.join(this.dir, CACHE_FILE_OLD), null));
    }
    get(a) { const e = this.items[a.ck]; return e && e.sig === a.sig ? e : null; }
    patch(a, fields) {
      let cur = this.items[a.ck];
      if (!cur || cur.sig !== a.sig) cur = { sig: a.sig };
      Object.assign(cur, fields);
      if (a.relp) cur.p = a.relp;
      this.items[a.ck] = cur;
      this.save();
    }
    /* after each scan: drop entries whose file changed or is gone.
       partial: folders (rel) that weren't read this time (subfolders off, unreadable) – what may lie in them stays,
       so switching subfolders off and on again (or a network drive that hiccups) doesn't make everything again */
    sync(assets, partial) {
      const valid = new Map(assets.map(a => [a.ck, a.sig]));
      let ch = false;
      // entries of older versions learn where their file is
      for (const a of assets) { const e = this.items[a.ck]; if (e && !e.p && a.relp && e.sig === a.sig) { e.p = a.relp; ch = true; } }
      const unknown = (partial || []).map(r => String(r).replace(/\\/g, '/'));
      const inUnknown = e => {
        if (!unknown.length) return false;
        if (!e.p) return true;                                   // from before 1.16.3: can't tell where it lies -> keep
        const p = IS_WIN ? e.p.toLowerCase() : e.p;
        return unknown.some(r => { r = IS_WIN ? r.toLowerCase() : r; return r === '' || p.indexOf(r + '/') === 0; });
      };
      const later = [];
      for (const k of Object.keys(this.items)) {
        const sig = valid.get(k), e = this.items[k];
        if (sig === e.sig) continue;
        if (sig === undefined && inUnknown(e)) continue;
        // the file changed: its pictures go at once (the new ones get the same names) · the file is gone: in the
        // background (a deleted folder with thousands of clips must not make the panel wait)
        if (sig === undefined) later.push(e); else this._unlinkFiles(e);
        delete this.items[k]; ch = true;
      }
      if (later.length) this._unlinkLater(later);
      if (ch) this.save();
    }
    _filesOf(e) {
      const out = [];
      ['thumb', 'preview', 'strip', 'audio'].forEach(k => { if (e[k]) out.push(e[k]); });
      Object.keys(e.at || {}).forEach(i => { if (e.at[i]) out.push(e.at[i]); });
      return out;
    }
    _unlinkLater(entries) {
      const q = this._del || (this._del = []);
      for (const e of entries) for (const f of this._filesOf(e)) q.push(f);
      if (this._delRun || !q.length) return;
      this._delRun = (async () => {
        while (q.length && !this.dead) {
          // a clip that is back meanwhile keeps its pictures (they are named after where the clip lies)
          await Promise.all(q.splice(0, 48).map(f => this.items[path.basename(f).slice(0, 16)] ? null : fsp.unlink(path.join(this.dir, f)).catch(() => {})));
        }
        this._delRun = null;
      })();
    }
    /* Files that were moved or renamed inside the library folder ([{ from, to }], clips of the last and of this
       scan): thumbnail, hover strip, preview and sound preview are named after where the file lies – they get their
       new names instead of being made again. -> how many clips kept theirs */
    async adopt(pairs) {
      const jobs = [];
      let n = 0;
      for (const { from, to } of pairs) {
        const e = this.items[from.ck];
        if (!e || e.sig !== from.sig || e.sig !== to.sig || from.ck === to.ck || this.items[to.ck]) continue;
        const ne = Object.assign({}, e, { p: to.relp });
        const nameOf = rel => rel.slice(0, rel.lastIndexOf('/') + 1) + path.basename(rel).replace(from.ck, to.ck);
        ['thumb', 'preview', 'strip', 'audio'].forEach(k => { if (e[k]) { ne[k] = nameOf(e[k]); jobs.push({ a: e[k], b: ne[k], undo: () => { delete ne[k]; } }); } });
        if (e.at) {
          ne.at = {};
          Object.keys(e.at).forEach(i => { if (e.at[i]) { ne.at[i] = nameOf(e.at[i]); jobs.push({ a: e.at[i], b: ne.at[i], undo: () => { delete ne.at[i]; } }); } else ne.at[i] = e.at[i]; });
        }
        delete this.items[from.ck];
        this.items[to.ck] = ne;
        n++;
      }
      // a picture that can't be renamed is made again
      for (let i = 0; i < jobs.length; i += 32) await Promise.all(jobs.slice(i, i + 32).map(j => fsp.rename(this.abs(j.a), this.abs(j.b)).catch(() => j.undo())));
      if (n) this.save();
      return n;
    }
    abs(rel) { return rel ? path.join(this.dir, rel) : null; }
    _unlinkFiles(e, keep) {
      ['thumb', 'preview', 'strip', 'audio'].forEach(k => {
        if (e[k] && (!keep || keep[k] !== e[k])) { try { fs.unlinkSync(path.join(this.dir, e[k])); } catch (x) { /* ignore */ } }
      });
      const ka = (keep && keep.at) || {};
      Object.keys(e.at || {}).forEach(i => {
        if (e.at[i] && ka[i] !== e.at[i]) { try { fs.unlinkSync(path.join(this.dir, e.at[i])); } catch (x) { /* ignore */ } }
      });
    }
    invalidate(a) { const e = this.items[a.ck]; if (e) { this._unlinkFiles(e); delete this.items[a.ck]; this.save(); } }
    /* The index is one file – megabytes with tens of thousands of clips. While thumbnails are being made it is
       saved in the background (the panel doesn't wait for the disk) and at most every 30 seconds; flush() writes
       it at once (closing the panel, moving the thumbnail folder). */
    save() { if (!this._t) this._t = setTimeout(() => this.flushLater(), 30000); }
    flushLater() {
      clearTimeout(this._t);
      this._t = null;
      if (this.dead) return Promise.resolve();
      if (this._w) { this._wAgain = true; return this._w; }
      const gen = this._gen = (this._gen || 0) + 1, tmp = this.file + '.bg.tmp';
      let txt;
      try { txt = cacheEncode(this.items); } catch (e) { return Promise.resolve(); }
      this._w = (async () => {
        try {
          await fsp.writeFile(tmp, txt, 'utf8');
          // written in full meanwhile (flush) or the folder is gone: this copy is the older one
          if (this.dead || this._gen !== gen) await fsp.unlink(tmp).catch(() => {});
          else await fsp.rename(tmp, this.file);
        } catch (e) { await fsp.unlink(tmp).catch(() => {}); }
        this._w = null;
        if (this._wAgain) { this._wAgain = false; if (!this.dead) this.save(); }
      })();
      return this._w;
    }
    // a background save that is on its way (wait for it before the thumbnail folder is moved)
    settle() { return Promise.all([this._w, this._delRun]); }
    flush() {
      clearTimeout(this._t);
      this._t = null;
      this._gen = (this._gen || 0) + 1;   // a background save still on its way is older than this one
      if (this.dead) return;
      try { writeTextSync(this.file, cacheEncode(this.items)); } catch (e) { /* ignore */ }
    }
    clear() {
      clearTimeout(this._t);
      try { rmrf(path.join(this.dir, 'thumbs')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'previews')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'strips')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'audio')); } catch (e) { /* ignore */ }
      try { fs.unlinkSync(path.join(this.dir, CACHE_FILE_OLD)); } catch (e) { /* none */ }
      this.items = {};
      this.flush();
    }
  }

  /* ---------- The last scan, kept on disk ----------
     What a scan found is saved next to the folder's thumbnails ("scan.json"). When the panel opens, the library is
     shown from it at once – the real scan then runs behind it and corrects what changed meanwhile. A clip's own
     path, its folder and the settings it inherits are not saved: they are worked out again from the tree. */
  const SNAP_FILE = 'scan.json';
  const SNAP_VER = 1;
  const SNAP_SKIP = new Set(['root', 'cfg', 'diskCfg', 'vroot', 'vrel', '_h', 'path', 'folder']);
  function snapOf(r) {
    const node = n => ({
      name: n.name, own: n.own || null, error: n.error || undefined,
      assets: n.assets.map(a => {
        const o = {};
        for (const k of Object.keys(a)) { if (!SNAP_SKIP.has(k)) o[k] = a[k]; }
        if (a.dir === n.path) delete o.dir;      // only the frames of a sequence folder lie somewhere else
        if (a.cfgOwn) o.cfg = a.cfg;             // a sequence folder with settings of its own
        return o;
      }),
      children: n.children.map(node)
    });
    return { v: SNAP_VER, root: r.path, partial: r.partial || [], tree: node(r.tree) };
  }
  // -> { tree, assets, partial } like scanRoot, or null when the file is not a scan of this folder (any more)
  function snapRestore(rootPath, j) {
    if (!j || j.v !== SNAP_VER || !j.tree || typeof j.root !== 'string' || normKey(j.root) !== normKey(rootPath)) return null;
    const all = [];
    const str = v => typeof v === 'string';
    // names of files and folders as a scan gives them: one level, nothing that leads out of the library folder
    const plain = v => str(v) && v !== '' && v !== '.' && v !== '..' && !/[\\/]/.test(v);
    // v is a file (or folder) directly in the folder whose path – with the separator after it – is base
    const under = (v, base) => str(v) && v.slice(0, base.length) === base && plain(v.slice(base.length));
    const maybe = (v, b1, b2) => v === undefined || v === null || under(v, b1) || under(v, b2);
    const bad = () => { throw new Error('bad scan file'); };
    const node = (s, rel, p, parentCfg) => {
      if (!s || !str(s.name) || !Array.isArray(s.assets) || !Array.isArray(s.children)) bad();
      const n = { name: s.name, rel, path: p, children: [], assets: [], cfg: Object.assign({}, parentCfg || {}, s.own || {}), own: s.own || null, total: 0 };
      if (s.error) n.error = String(s.error);
      const pre = path.join(p, 'x').slice(0, -1);
      for (const x of s.assets) {
        if (!x || !str(x.key) || !str(x.ck) || !str(x.sig) || !plain(x.file) || !str(x.name) || !str(x.type) || !str(x.ext)) bad();
        // paths in the file may only point at what lies in this folder (or in the clip's own sequence folder)
        if (x.dir !== undefined && !under(x.dir, pre)) bad();
        const dpre = x.dir !== undefined ? path.join(x.dir, 'x').slice(0, -1) : pre;
        if (x.type === 'sequence' && !(x.seq && typeof x.seq === 'object' && under(x.seq.mid, dpre) && under(x.seq.pattern, dpre))) bad();
        if (x.side && !(typeof x.side === 'object' && maybe(x.side.thumb, pre, dpre) && maybe(x.side.video, pre, dpre))) bad();
        const a = Object.assign({}, x);
        a.root = rootPath;
        if (!str(a.dir)) a.dir = p;
        a.path = path.join(a.dir, a.file);
        a.folder = rel;
        if (!a.cfgOwn || !a.cfg || typeof a.cfg !== 'object') a.cfg = n.cfg;
        if (a.side === undefined) a.side = null;
        if (a.seq === undefined) a.seq = null;
        n.assets.push(a);
        all.push(a);
      }
      let t = n.assets.length;
      for (const c of s.children) {
        if (!c || !plain(c.name)) bad();
        const ch = node(c, rel ? rel + '/' + c.name : c.name, path.join(p, c.name), n.cfg);
        n.children.push(ch);
        t += ch.total;
      }
      n.total = t;
      return n;
    };
    try { return { tree: node(j.tree, '', rootPath, null), assets: all, partial: Array.isArray(j.partial) ? j.partial.filter(str) : [] }; }
    catch (e) { return null; }
  }

  /* ---------- File operations ---------- */
  async function uniquePath(dir, name) {
    let p = path.join(dir, name);
    if (!exists(p)) return p;
    const st = stem(name), ex = name.slice(st.length);
    for (let i = 2; i < 10000; i++) { p = path.join(dir, st + '_' + i + ex); if (!exists(p)) return p; }
    throw new Error('No free file name for ' + name);
  }
  async function copyDir(src, dst) {
    await fsp.mkdir(dst, { recursive: true });
    for (const e of await fsp.readdir(src, { withFileTypes: true })) {
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) await copyDir(s, d); else await fsp.copyFile(s, d);
    }
  }
  async function movePath(src, dst) {
    try { await fsp.rename(src, dst); }
    catch (e) {
      if (e.code !== 'EXDEV') throw e;
      const st = await fsp.stat(src);
      if (st.isDirectory()) { await copyDir(src, dst); rmrf(src); }
      else { await fsp.copyFile(src, dst); await fsp.unlink(src); }
    }
  }
  const isInside = (child, parent) => {
    const rel = path.relative(parent, child);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };

  /* ---------- File dialogs: the modern Windows one (Explorer style) ----------
     CEP's own file dialog is the old Windows-95 style one (and ExtendScript's too) – Windows Forms' dialog,
     run by PowerShell, is the real Explorer dialog. o: { title, multi, save, dir, name, filter: [[label, 'mp4;mov'], …], ext }
     -> [paths] ([] = cancelled), or null when it can't run (the caller falls back to CEP's dialog). */
  const psQ = v => "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'";
  let dlgBusy = false;
  function winFileDialog(o) {
    o = o || {};
    if (!IS_WIN) return Promise.resolve(null);
    if (dlgBusy) return Promise.resolve([]);
    const filter = (o.filter || []).map(f => f[0] + '|' + String(f[1]).split(';').map(e => e === '*' ? '*.*' : /^[\w-]+\.\w+$/.test(e) ? e : '*.' + e).join(';'))
      .concat(o.noAll ? [] : ['All files|*.*']).join('|');
    const script = [
      '$ErrorActionPreference = "Stop"',
      '[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false',
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '[Windows.Forms.Application]::EnableVisualStyles()',
      // an invisible, always-on-top owner in the middle of the screen with the mouse: the dialog opens there, in front of After Effects
      '$sc = [Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea',
      '$ow = New-Object Windows.Forms.Form',
      '$ow.TopMost = $true; $ow.ShowInTaskbar = $false; $ow.FormBorderStyle = "None"; $ow.StartPosition = "Manual"; $ow.Opacity = 0',
      '$ow.Bounds = New-Object Drawing.Rectangle -ArgumentList @([int]($sc.X + $sc.Width / 2), [int]($sc.Y + $sc.Height / 2), 1, 1)',
      '$ow.Show(); $ow.Activate()',
      '$d = New-Object Windows.Forms.' + (o.save ? 'SaveFileDialog' : 'OpenFileDialog'),
      '$d.AutoUpgradeEnabled = $true',
      '$d.Title = ' + psQ(o.title || (o.save ? 'Save as' : 'Open')),
      filter ? '$d.Filter = ' + psQ(filter) : '',
      o.dir ? 'if (Test-Path -LiteralPath ' + psQ(o.dir) + ') { $d.InitialDirectory = ' + psQ(o.dir) + ' }' : '',
      o.name ? '$d.FileName = ' + psQ(o.name) : '',
      o.save ? '$d.OverwritePrompt = $false; $d.AddExtension = $true' + (o.ext ? '; $d.DefaultExt = ' + psQ(o.ext) : '') : '$d.Multiselect = ' + (o.multi ? '$true' : '$false'),
      '$r = $d.ShowDialog($ow)',
      '$ow.Close()',
      'if ($r -eq [Windows.Forms.DialogResult]::OK) { foreach ($n in $d.FileNames) { [Console]::Out.WriteLine($n) } }',
      '[Console]::Out.WriteLine("::done")'
    ].filter(Boolean).join('\n');
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    dlgBusy = true;
    return new Promise(resolve => {
      let out = '', p;
      const done = v => { dlgBusy = false; resolve(v); };
      try { p = cp.spawn(exists(ps) ? ps : 'powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true }); }
      catch (e) { done(null); return; }
      p.stdout.on('data', d => { out += d.toString('utf8'); });
      p.on('error', () => done(null));
      p.on('close', () => {
        const lines = out.replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        if (lines.indexOf('::done') < 0) { done(null); return; }   // PowerShell didn't run it: CEP's dialog instead
        done(lines.filter(x => x !== '::done'));
      });
    });
  }

  /* ---------- Scene packs ---------- */
  const PACK_EXT = '.scenepack';
  const PACK_FORMAT = 'library-scenepack';
  const PACK_NOTE = 'The clips in this scene pack are excerpts from other people\'s work (for example anime episodes). ' +
    'They are shared for editing practice – AMVs, edits, fan videos. All rights belong to their owners: don\'t sell the clips ' +
    'or use them commercially, and take them down if the owners ask.';

  /* ---------- ZIP (scene packs): stored entries, ZIP64 for big files, UTF-8 names ----------
     Videos hardly get smaller with ZIP compression, so everything is stored – fast and exact.
     Reading also takes deflated entries (a pack someone zipped again). */
  let CRC_T = null;
  function crc32(buf, crc) {
    const zl = require('zlib');
    if (typeof zl.crc32 === 'function') return zl.crc32(buf, crc >>> 0) >>> 0;
    if (!CRC_T) {
      CRC_T = new Int32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c; }
    }
    let c = ~(crc >>> 0);
    for (let i = 0, L = buf.length; i < L; i++) c = CRC_T[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return ~c >>> 0;
  }
  const u64 = (b, o, v) => { b.writeUInt32LE(v % 0x100000000, o); b.writeUInt32LE(Math.floor(v / 0x100000000), o + 4); };
  const r64 = (b, o) => b.readUInt32LE(o) + b.readUInt32LE(o + 4) * 0x100000000;
  function dosTime(d) {
    d = d || new Date();
    return { t: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2), d: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  const BIG = 0xFFFFFFFF;
  class ZipOut {
    constructor(file) { this.file = file; this.fh = null; this.pos = 0; this.list = []; }
    async open() { this.fh = await fsp.open(this.file, 'w'); }
    async _w(buf) { let off = 0; while (off < buf.length) { const r = await this.fh.write(buf, off, buf.length - off, this.pos); off += r.bytesWritten; this.pos += r.bytesWritten; } }
    async _head(name, size, date) {
      const nb = Buffer.from(name, 'utf8'), z64 = size >= BIG, dt = dosTime(date);
      const h = Buffer.alloc(30 + nb.length + (z64 ? 20 : 0));
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(z64 ? 45 : 20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
      h.writeUInt16LE(dt.t, 10); h.writeUInt16LE(dt.d, 12); h.writeUInt32LE(0, 14);
      h.writeUInt32LE(z64 ? BIG : size, 18); h.writeUInt32LE(z64 ? BIG : size, 22);
      h.writeUInt16LE(nb.length, 26); h.writeUInt16LE(z64 ? 20 : 0, 28); nb.copy(h, 30);
      if (z64) { const o = 30 + nb.length; h.writeUInt16LE(1, o); h.writeUInt16LE(16, o + 2); u64(h, o + 4, size); u64(h, o + 12, size); }
      const e = { name, nb, size, off: this.pos, crc: 0, dt };
      await this._w(h);
      return e;
    }
    async _crc(e) { const b = Buffer.alloc(4); b.writeUInt32LE(e.crc >>> 0, 0); await this.fh.write(b, 0, 4, e.off + 14); this.list.push(e); }
    async addBuffer(name, buf, date) {
      const e = await this._head(name, buf.length, date);
      e.crc = crc32(buf, 0);
      await this._w(buf);
      await this._crc(e);
    }
    // a file, read in pieces; onBytes(n) after every piece, guard() throws when stopped
    async addFile(name, src, onBytes, guard) {
      const st = await fsp.stat(src);
      const e = await this._head(name, st.size, st.mtime);
      const fh = await fsp.open(src, 'r');
      const buf = Buffer.allocUnsafe(4 << 20);
      let crc = 0, left = st.size;
      try {
        while (left > 0) {
          if (guard) guard();
          const r = await fh.read(buf, 0, Math.min(buf.length, left), null);
          if (!r.bytesRead) throw new Error('File got shorter while packing: ' + src);
          const piece = r.bytesRead === buf.length ? buf : buf.subarray(0, r.bytesRead);
          crc = crc32(piece, crc);
          await this._w(piece);
          left -= r.bytesRead;
          if (onBytes) onBytes(r.bytesRead);
        }
      } finally { await fh.close(); }
      e.crc = crc;
      await this._crc(e);
    }
    async finish() {
      const cdStart = this.pos, parts = [];
      for (const e of this.list) {
        const z = [];
        if (e.size >= BIG) z.push(e.size, e.size);
        if (e.off >= BIG) z.push(e.off);
        const h = Buffer.alloc(46 + e.nb.length + (z.length ? 4 + z.length * 8 : 0));
        h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(45, 4); h.writeUInt16LE(z.length ? 45 : 20, 6); h.writeUInt16LE(0x0800, 8); h.writeUInt16LE(0, 10);
        h.writeUInt16LE(e.dt.t, 12); h.writeUInt16LE(e.dt.d, 14); h.writeUInt32LE(e.crc >>> 0, 16);
        h.writeUInt32LE(e.size >= BIG ? BIG : e.size, 20); h.writeUInt32LE(e.size >= BIG ? BIG : e.size, 24);
        h.writeUInt16LE(e.nb.length, 28); h.writeUInt16LE(z.length ? 4 + z.length * 8 : 0, 30);
        h.writeUInt32LE(e.off >= BIG ? BIG : e.off, 42); e.nb.copy(h, 46);
        if (z.length) { const o = 46 + e.nb.length; h.writeUInt16LE(1, o); h.writeUInt16LE(z.length * 8, o + 2); z.forEach((v, i) => u64(h, o + 4 + i * 8, v)); }
        parts.push(h);
      }
      const cd = Buffer.concat(parts);
      await this._w(cd);
      const n = this.list.length, z64 = n >= 0xFFFF || cd.length >= BIG || cdStart >= BIG;
      if (z64) {
        const r = Buffer.alloc(56 + 20), at = this.pos;
        r.writeUInt32LE(0x06064b50, 0); u64(r, 4, 44); r.writeUInt16LE(45, 12); r.writeUInt16LE(45, 14);
        u64(r, 24, n); u64(r, 32, n); u64(r, 40, cd.length); u64(r, 48, cdStart);
        r.writeUInt32LE(0x07064b50, 56); u64(r, 64, at); r.writeUInt32LE(1, 72);
        await this._w(r);
      }
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(z64 ? 0xFFFF : n, 8); end.writeUInt16LE(z64 ? 0xFFFF : n, 10);
      end.writeUInt32LE(z64 ? BIG : cd.length, 12); end.writeUInt32LE(z64 ? BIG : cdStart, 16);
      await this._w(end);
      await this.fh.close();
      this.fh = null;
    }
    async abort() { try { if (this.fh) await this.fh.close(); } catch (e) { /* ignore */ } this.fh = null; try { fs.unlinkSync(this.file); } catch (e) { /* ignore */ } }
  }
  async function readAt(fh, pos, len) {
    const b = Buffer.alloc(len);
    let got = 0;
    while (got < len) { const r = await fh.read(b, got, len - got, pos + got); if (!r.bytesRead) break; got += r.bytesRead; }
    return got === len ? b : b.subarray(0, got);
  }
  // the entries of a ZIP: [{ name, method, csize, usize, crc, off }]
  async function zipList(file) {
    const fh = await fsp.open(file, 'r');
    try {
      const size = (await fh.stat()).size;
      const tailLen = Math.min(size, 65557), tail = await readAt(fh, size - tailLen, tailLen);
      let i = tail.length - 22;
      while (i >= 0 && tail.readUInt32LE(i) !== 0x06054b50) i--;
      if (i < 0) throw new Error('Not a scene pack (no ZIP directory found)');
      let n = tail.readUInt16LE(i + 10), cdSize = tail.readUInt32LE(i + 12), cdOff = tail.readUInt32LE(i + 16);
      if (n === 0xFFFF || cdSize === BIG || cdOff === BIG) {
        const locAt = size - tailLen + i - 20;
        const loc = await readAt(fh, locAt, 20);
        if (loc.readUInt32LE(0) !== 0x07064b50) throw new Error('Damaged pack (ZIP64 locator)');
        const rec = await readAt(fh, r64(loc, 8), 56);
        if (rec.readUInt32LE(0) !== 0x06064b50) throw new Error('Damaged pack (ZIP64 directory)');
        n = r64(rec, 32); cdSize = r64(rec, 40); cdOff = r64(rec, 48);
      }
      const cd = await readAt(fh, cdOff, cdSize);
      const out = [];
      let o = 0;
      for (let k = 0; k < n && o + 46 <= cd.length; k++) {
        if (cd.readUInt32LE(o) !== 0x02014b50) throw new Error('Damaged pack (directory)');
        const flags = cd.readUInt16LE(o + 8), method = cd.readUInt16LE(o + 10), crc = cd.readUInt32LE(o + 16);
        let csize = cd.readUInt32LE(o + 20), usize = cd.readUInt32LE(o + 24), off = cd.readUInt32LE(o + 42);
        const nl = cd.readUInt16LE(o + 28), xl = cd.readUInt16LE(o + 30), cl = cd.readUInt16LE(o + 32);
        // names: UTF-8 (flag 11, or valid UTF-8 anyway), Info-ZIP's Unicode path field, else the old code page
        let name = cd.toString('utf8', o + 46, o + 46 + nl);
        if (!(flags & 0x800) && name.indexOf('\uFFFD') >= 0) name = cd.toString('latin1', o + 46, o + 46 + nl);
        let x = o + 46 + nl;
        const xe = x + xl;
        while (x + 4 <= xe) {
          const id = cd.readUInt16LE(x), len = cd.readUInt16LE(x + 2);
          if (id === 0x7075 && len > 5 && cd[x + 4] === 1) name = cd.toString('utf8', x + 9, x + 4 + len);
          if (id === 1) {
            let q = x + 4;
            if (usize === BIG) { usize = r64(cd, q); q += 8; }
            if (csize === BIG) { csize = r64(cd, q); q += 8; }
            if (off === BIG) { off = r64(cd, q); q += 8; }
          }
          x += 4 + len;
        }
        out.push({ name: name.replace(/\\/g, '/'), method, csize, usize, crc, off });
        o = xe + cl;
      }
      return out;
    } finally { await fh.close(); }
  }
  async function zipDataStart(fh, e) {
    const h = await readAt(fh, e.off, 30);
    if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error('Damaged pack (' + e.name + ')');
    return e.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  }
  // one entry -> Buffer (small files: the info, thumbnails). max: the most it may hold – a file that unpacks to
  // more than the pack's directory says (or than max) is not read into memory
  async function zipRead(file, e, max) {
    if (e.method !== 0 && e.method !== 8) throw new Error('Unknown compression in ' + e.name);
    const cap = Math.min(max > 0 ? max : 1536 * 1024 * 1024, 1536 * 1024 * 1024);
    if (e.usize > cap || e.csize > cap) throw new Error('Too big to read: ' + e.name);
    const fh = await fsp.open(file, 'r');
    try {
      const raw = await readAt(fh, await zipDataStart(fh, e), e.csize);
      let buf;
      try { buf = e.method === 8 ? require('zlib').inflateRawSync(raw, { maxOutputLength: Math.max(1, e.usize) }) : raw; }
      catch (x) { throw new Error('Damaged file in the pack: ' + e.name); }
      if (crc32(buf, 0) !== (e.crc >>> 0)) throw new Error('Damaged file in the pack: ' + e.name);
      return buf;
    } finally { await fh.close(); }
  }
  // one entry -> a file (written as <dest>.part first); onBytes(n) per piece of the pack read
  async function zipExtract(file, e, dest, onBytes, guard) {
    const fh = await fsp.open(file, 'r');
    const tmp = dest + '.part';
    let out = null;
    try {
      const start = await zipDataStart(fh, e);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      out = await fsp.open(tmp, 'w');
      const buf = Buffer.allocUnsafe(4 << 20);
      let left = e.csize, pos = start, crc = 0;
      const inflater = e.method === 8 ? require('zlib').createInflateRaw() : null;
      if (e.method !== 0 && !inflater) throw new Error('Unknown compression in ' + e.name);
      const pend = [];
      if (inflater) inflater.on('data', d => pend.push(Buffer.from(d)));
      // never more on disk than the pack's directory says the file holds (a pack made to fill the disk)
      let wrote = 0;
      const flush = async () => {
        while (pend.length) {
          const d = pend.shift();
          wrote += d.length;
          if (wrote > e.usize) throw new Error('Damaged file in the pack: ' + e.name);
          crc = crc32(d, crc); await out.write(d, 0, d.length);
        }
      };
      while (left > 0) {
        if (guard) guard();
        const r = await fh.read(buf, 0, Math.min(buf.length, left), pos);
        if (!r.bytesRead) throw new Error('The pack ends too early (' + e.name + ')');
        const piece = buf.subarray(0, r.bytesRead);
        pos += r.bytesRead; left -= r.bytesRead;
        if (inflater) { await new Promise((res, rej) => inflater.write(Buffer.from(piece), err => err ? rej(err) : res())); await flush(); }
        else { crc = crc32(piece, crc); let off = 0; while (off < piece.length) { const w = await out.write(piece, off, piece.length - off); off += w.bytesWritten; } }
        if (onBytes) onBytes(r.bytesRead);
      }
      if (inflater) { await new Promise((res, rej) => { inflater.once('end', res); inflater.once('error', rej); inflater.end(); }); await flush(); }
      await out.close(); out = null;
      if (crc >>> 0 !== e.crc >>> 0) throw new Error('Damaged file in the pack: ' + e.name);
      try { fs.unlinkSync(dest); } catch (x) { /* ignore */ }
      fs.renameSync(tmp, dest);
    } catch (err) {
      if (out) { try { await out.close(); } catch (x) { /* ignore */ } }
      try { fs.unlinkSync(tmp); } catch (x) { /* ignore */ }
      throw err;
    } finally { await fh.close(); }
  }
  // what a scene pack may bring: clips, pictures, sound – nothing that runs (scripts, programs, projects, presets)
  const PACK_EXTS = new Set(TYPES.video.concat(TYPES.image, TYPES.audio));
  const PACK_MAX_CLIPS = 200000;
  // what a pack says ffmpeg found in a clip: only the fields the panel knows, as numbers and short texts
  function packMeta(m) {
    if (!m || typeof m !== 'object' || !(m.w > 0) || !(m.h > 0)) return null;
    const num = v => typeof v === 'number' && isFinite(v) && v >= 0 ? v : undefined, txt = v => typeof v === 'string' ? v.slice(0, 80) : undefined;
    const o = { codec: txt(m.codec), pix: txt(m.pix), w: Math.round(num(m.w)), h: Math.round(num(m.h)), alpha: !!m.alpha, tracks: [] };
    if (num(m.dur) !== undefined) o.dur = m.dur;
    if (num(m.fps) !== undefined) o.fps = m.fps;
    if (m.audio) o.audio = true;
    if (Array.isArray(m.tracks)) o.tracks = m.tracks.slice(0, 64).filter(t => t && typeof t === 'object').map(t => ({ lang: txt(t.lang) || '', name: txt(t.name) || '', ch: num(t.ch) || 2, bits: num(t.bits) || 0, codec: txt(t.codec) || '' }));
    return o;
  }
  const packFileOk = f => typeof f === 'string' && PACK_EXTS.has(extOf(f.replace(/\\/g, '/').split('/').pop()));
  // a name inside a pack -> a safe relative path (no absolute paths, no "..")
  function packRel(n) {
    const parts = String(n).replace(/\\/g, '/').split('/').filter(x => x && x !== '.');
    if (parts.some(x => x === '..' || /^[a-zA-Z]:$/.test(x))) return null;
    return parts.map(x => safeName(x) || '_').join('/');
  }

  /* ---------- HTTP / updates ---------- */
  /* Everything the panel loads comes over https – also where a redirect leads. Plain http only to this computer
     itself (127.0.0.1 / localhost: the little servers of the tests), which never leaves the machine. */
  const LOOPBACK = /^(?:127\.0\.0\.1|localhost|\[::1\])$/i;
  function netModule(u) {
    if (u.protocol === 'https:') return https;
    if (u.protocol === 'http:' && LOOPBACK.test(u.hostname)) return http;
    throw new Error('Not loaded: only https is allowed (' + u.protocol + '//' + u.host + ')');
  }
  function httpGet(url, headers, timeoutMs, hops) {
    return new Promise((resolve, reject) => {
      let u, mod;
      try { u = new URL(url); mod = netModule(u); } catch (e) { reject(e); return; }
      const req = mod.get(u, { headers: Object.assign({ 'User-Agent': 'tfrog-library', 'Cache-Control': 'no-cache' }, headers || {}) }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
          res.resume();
          const next = new URL(res.headers.location, url);
          // a token is only ever sent to the host it was meant for
          let h = headers;
          if (h && h.Authorization && next.host !== u.host) { h = Object.assign({}, h); delete h.Authorization; }
          resolve(httpGet(next.toString(), h, timeoutMs, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const chunks = [], want = parseInt(res.headers['content-length'], 10) || 0;
        res.on('data', c => chunks.push(c));
        // a connection that breaks off: an error, not half a file
        res.on('aborted', () => reject(new Error('Download interrupted (' + u.host + ')')));
        res.on('end', () => {
          const b = Buffer.concat(chunks);
          if (want && b.length !== want) reject(new Error('Download incomplete (' + u.host + ') – try again'));
          else resolve(b);
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(timeoutMs || 20000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }
  function httpDownload(url, dest, onProgress, hops) {
    return new Promise((resolve, reject) => {
      let u, mod;
      try { u = new URL(url); mod = netModule(u); } catch (e) { reject(e); return; }
      const req = mod.get(u, { headers: { 'User-Agent': 'tfrog-library' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 6) {
          res.resume();
          resolve(httpDownload(new URL(res.headers.location, url).toString(), dest, onProgress, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const total = parseInt(res.headers['content-length'], 10) || 0;
        const hash = crypto.createHash('sha256');
        out = fs.createWriteStream(dest);
        let got = 0;
        res.on('data', c => { got += c.length; hash.update(c); if (onProgress) onProgress(got, total); });
        res.on('error', fail);
        res.on('aborted', () => fail(new Error('Download interrupted (' + u.host + ') – try again')));
        out.on('error', fail);
        out.on('finish', () => {
          if (failed) return;
          if (total && got !== total) { fail(new Error('Download incomplete (' + u.host + ') – try again')); return; }
          resolve({ size: got, sha256: hash.digest('hex') });
        });
        res.pipe(out);
      });
      // a broken download closes its file and removes the half of it (else the temp folder can't be cleaned up)
      let out = null, failed = false;
      const fail = e => {
        if (failed) return;
        failed = true;
        try { req.destroy(); } catch (x) { /* ignore */ }
        if (out) { try { out.destroy(); } catch (x) { /* ignore */ } out.on('close', () => fs.unlink(dest, () => {})); fs.unlink(dest, () => {}); }
        reject(e);
      };
      req.on('error', fail);
      req.setTimeout(60000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }
  /* Updates are signed. version.json – the list of an update's files with their checksums – comes with a signature
     (version.json.sig, made by tools/release.py with the maker's private key; that key is not in the repository).
     A panel with public keys here installs only what one of them signed: whoever can change the repository, or gets
     between the panel and GitHub, still can't make an update. No key here (yet): updates are taken as before –
     checked by their checksums only.   python tools/release.py --make-key   puts the public key here and into
     boot.js (both lists have to be the same; release.py checks that).
     The dev channel is not part of this: it needs the developer's own token for a private repository. */
  const UPDATE_KEYS = [];
  const keyPem = line => '-----BEGIN PUBLIC KEY-----\n' + String(line).replace(/\s+/g, '').replace(/(.{64})/g, '$1\n').replace(/\n$/, '') + '\n-----END PUBLIC KEY-----\n';
  // is sig (base64 text) the signature of buf by one of the keys?
  function signedBy(buf, sig, keys) {
    const sg = Buffer.from(String(sig || '').trim(), 'base64');
    if (!sg.length) return false;
    return (keys || []).some(k => { try { return crypto.createVerify('RSA-SHA256').update(buf).verify(keyPem(k), sg); } catch (e) { return false; } });
  }
  /* The programs the panel downloads and then starts are fixed: one version each, with the sha256 of the file
     written here – what arrives is exactly the file that was looked at when it was picked, whoever serves it.
     ffmpeg (Windows): a month-end build of github.com/BtbN/FFmpeg-Builds. Those stay for about two years; the
     "latest" builds are made new every day and can't be fixed. A newer one: tag, name and sha256 together (the
     sha256 stands in that release's checksums.sha256) – tools/release.py says when the build gets old. */
  const FF_BUILDS = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/';
  const FFMPEG_PIN = { tag: 'autobuild-2026-11-30-12-45', name: 'ffmpeg-n9.1-7-gb19b76de55-win64-gpl-9.1.zip', sha256: '9eed0a1d7afe36f2ecb44c03104a545c62ef87cc017f7d862ea18bffe0204a14' };
  /* uv – what "Install AI" installs Python and the packages with: one version, a sha256 per kind of computer
     (from that release's own .sha256 files). A newer one: the version and all the checksums together. */
  const UV_PIN = { version: '0.13.15', base: 'https://github.com/astral-sh/uv/releases/download/', files: {
    'win32-x64': ['uv-x86_64-pc-windows-msvc.zip', 'acd56d3aa1f34368c52f7f5d3230abdf3e17f43247c396c0096821f5219b5c6c'],
    'win32-arm64': ['uv-x86_64-pc-windows-msvc.zip', 'acd56d3aa1f34368c52f7f5d3230abdf3e17f43247c396c0096821f5219b5c6c'],
    'darwin-arm64': ['uv-aarch64-apple-darwin.tar.gz', 'fd5de59c5e2bb987ee79ecfc4176973a0ad0befa8a8833e2dbf09a17678a6c21'],
    'darwin-x64': ['uv-x86_64-apple-darwin.tar.gz', '75e3ab5a3697d6dcc63c1a164d22e1737b7f3d14f81ee0a139eae6727f95def5'],
    'linux-x64': ['uv-x86_64-unknown-linux-gnu.tar.gz', '0bfe1e1319fcf977189b2cae1e39de6525f9412714a580b5c6d209d03e7dceab'] } };
  // the uv for this computer -> { url, name, sha256 } or null (o: "platform-arch", for the tests)
  function uvAsset(o) {
    const f = UV_PIN.files[o || (process.platform + '-' + process.arch)];
    return f ? { url: UV_PIN.base + UV_PIN.version + '/' + f[0], name: f[0], sha256: f[1] } : null;
  }
  const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
  // what git (and GitHub's tree API) calls a file: sha1 of "blob <size>\0<bytes>" – panel files are stored as they are (-text)
  const gitBlobSha = buf => crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
  function cmpVer(a, b) {
    const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  function manifestVersion(extPath) {
    if (!extPath) return null;
    const m = /ExtensionBundleVersion="([^"]+)"/.exec(readText(path.join(extPath, 'CSXS', 'manifest.xml')));
    return m ? m[1] : null;
  }
  function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; } }
  /* The number people see is not the number inside (manifest, version.json, release tags). Inside it only ever goes
     up: After Effects loads the higher of two installed copies (e.g. an old one from the ZXP Installer), and panels
     only update to a higher number. Three numberings so far:
       up to 1.18.x     shown as it is (the old numbering)
       1.19.x – 1.22.x  shown as 1.0.x – 1.3.x (19 less in the middle): the shown number started again at 1.0.0
       from 2.0.0 on    one less in front: 2.1.1 is shown as 1.1.1, 2.2.0 as 1.2.0
     The last step put the shown numbers in order (several small versions became one 1.1.1, the next one is 1.2.0):
     numbers that older versions were shown with are used again – inside they are higher, so every installed panel
     still takes them as newer. */
  const VER_SHIFT = 19;
  function shownVer(v) {
    const t = String(v == null ? '' : v).replace(/^v/, ''), m = /^(\d+)\.(\d+)\.(\d+)$/.exec(t);
    if (!m) return t;
    if (+m[1] >= 2) return (+m[1] - 1) + '.' + m[2] + '.' + m[3];
    return +m[1] === 1 && +m[2] >= VER_SHIFT ? '1.' + (+m[2] - VER_SHIFT) + '.' + m[3] : t;
  }
  /* CHANGELOG.md → [{ title, ver, dev, old, items }]: "## 1.2.0" a version (shown numbers), "## Unreleased (dev)" what
     isn't released yet, everything after "# Before 1.0.0" the old numbering. items: the lines (markdown) of its list. */
  function parseChangelog(md) {
    const out = [];
    let old = false, cur = null;
    String(md || '').replace(/\r/g, '').split('\n').forEach(l => {
      let m = /^#\s+(.+)$/.exec(l);
      if (m) { if (out.length || /before/i.test(m[1])) { old = old || /before/i.test(m[1]); cur = null; } return; }
      m = /^##\s+(.+)$/.exec(l);
      if (m) {
        const t = m[1].trim(), v = /^v?(\d+\.\d+\.\d+)/.exec(t);
        cur = { title: t, ver: v ? v[1] : '', dev: !v && /unreleased|\bdev\b/i.test(t), old, items: [] };
        out.push(cur);
        return;
      }
      if (!cur || !l.trim()) return;
      // a point under a point (indented) keeps two spaces in front
      if (/^\s*[-*]\s+/.test(l)) cur.items.push((/^\s{2,}/.test(l) ? '  ' : '') + l.replace(/^\s*[-*]\s+/, '').trim());
      else if (cur.items.length) cur.items[cur.items.length - 1] += ' ' + l.trim();
      else cur.items.push(l.trim());
    });
    return out;
  }
  // manifest without its version numbers: if that changed, AE has to restart
  const manifestCore = s => String(s).replace(/ExtensionBundleVersion="[^"]*"/, '').replace(/(<Extension\s+Id="[^"]*"\s+Version=)"[^"]*"/, '$1""');
  function userExtRoot() {
    return IS_WIN
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Adobe', 'CEP', 'extensions')
      : path.join(os.homedir(), 'Library', 'Application Support', 'Adobe', 'CEP', 'extensions');
  }
  function listFiles(dir, out) {
    out = out || [];
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) listFiles(p, out); else out.push(p);
    }
    return out;
  }

  /* ---------- AI search: SigLIP 2 in a Python worker (ai/tfrog_ai.py) ---------- */
  function hfModelDir(hfHome, model) {
    let hub;
    if (hfHome) hub = path.join(hfHome, 'hub');
    else if (process.env.HF_HUB_CACHE) hub = process.env.HF_HUB_CACHE;
    else if (process.env.HF_HOME) hub = path.join(process.env.HF_HOME, 'hub');
    else hub = path.join(os.homedir(), '.cache', 'huggingface', 'hub');
    return path.join(hub, 'models--' + String(model).replace(/\//g, '--'));
  }
  /* The panel's own AI environment ("Install AI" – independent of AMVerge): <root>/venv with PyTorch + amverge,
     models in <root>/hf (Hugging Face) and <root>/amverge (depth, upscale). */
  function aiRootOf(settings) {
    if (settings && settings.aiRoot) return settings.aiRoot;
    return path.join(localBase(), 'AI');
  }
  const venvPython = root => path.join(root, 'venv', IS_WIN ? path.join('Scripts', 'python.exe') : path.join('bin', 'python'));
  // everything "Install AI" puts into <root> – and so everything "Remove" takes out of it again (install.json last:
  // as long as it is there the panel still knows the install and Remove can be tried again)
  const AI_OWN_PARTS = ['cache', 'hf', 'amverge', 'vfi', 'python', 'uv', 'venv', 'packages.txt', 'install.json'];
  function ownAiEnv(settings) {
    const root = aiRootOf(settings), py = venvPython(root);
    if (!exists(py) || !exists(path.join(root, 'install.json'))) return null;
    return { python: py, hfHome: path.join(root, 'hf'), amvCfg: path.join(root, 'amverge'), root, source: 'own' };
  }
  // environment for the AI processes: where the models are, utf-8, ffmpeg/ffprobe on the PATH
  function aiProcEnv(env, binDirs) {
    const e = Object.assign({}, process.env, {
      PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', TOKENIZERS_PARALLELISM: 'false',
      TRANSFORMERS_VERBOSITY: 'error', HF_HUB_DISABLE_PROGRESS_BARS: '1', HF_HUB_DISABLE_TELEMETRY: '1'
    });
    if (env && env.hfHome) { e.HF_HOME = env.hfHome; e.HF_HUB_CACHE = path.join(env.hfHome, 'hub'); delete e.TRANSFORMERS_CACHE; }
    if (env && env.amvCfg) e.AMVERGE_CONFIG_DIR = env.amvCfg;
    if (env && env.model) e.TFROG_AI_MODEL = env.model;
    // slow motion models (GMFSS Fortuna + RIFE): in the own AI's folder, else next to where it would be
    e.TFROG_VFI_DIR = path.join(env && env.root ? env.root : path.join(localBase(), 'AI'), 'vfi');
    const dirs = (binDirs || []).filter(Boolean);
    if (dirs.length) { const k = Object.keys(e).find(x => x.toUpperCase() === 'PATH') || 'PATH'; e[k] = dirs.join(path.delimiter) + path.delimiter + (e[k] || ''); }
    return e;
  }
  // a process whose output comes line by line (onLine(line, stream)); returns { promise, cancel }
  function runLines(bin, args, opts, onLine) {
    let child = null, cancelled = false;
    const promise = new Promise((resolve, reject) => {
      try { child = cp.spawn(bin, args, { windowsHide: true, env: opts.env || process.env, cwd: opts.cwd }); } catch (e) { reject(e); return; }
      let out = '', tail = '';
      const feed = (st) => { let buf = ''; return d => { buf += d; let i; while ((i = buf.search(/\r?\n|\r/)) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1).replace(/^\n/, ''); if (l.trim()) { if (st === 'err') tail = (tail + '\n' + l).slice(-4000); if (onLine) onLine(l, st); } } if (st === 'out') out = (out + String(d)).slice(-200000); }; };
      child.stdout.on('data', feed('out'));
      child.stderr.on('data', feed('err'));
      child.on('error', e => reject(e));
      child.on('close', code => {
        if (cancelled) { reject(Object.assign(new Error('Stopped'), { stopped: true })); return; }
        resolve({ code, out, tail });
      });
    });
    const cancel = () => {
      cancelled = true;
      if (!child || !child.pid) return;
      if (IS_WIN) { try { cp.spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {}); } catch (x) { /* ignore */ } }
      else { try { child.kill('SIGTERM'); } catch (x) { /* ignore */ } }
    };
    return { promise, cancel };
  }
  async function dirSizeAsync(p) {
    let n = 0;
    const walk = async d => {
      let list;
      try { list = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { return; }
      for (const x of list) {
        const q = path.join(d, x.name);
        if (x.isDirectory()) await walk(q);
        else { try { n += (await fsp.stat(q)).size; } catch (e) { /* ignore */ } }
      }
    };
    await walk(p);
    return n;
  }
  // NVIDIA card + driver -> which PyTorch build (CUDA 12.8 needs driver 570+)
  async function detectGpu() {
    const cands = IS_WIN ? ['nvidia-smi', path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'), 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'] : ['nvidia-smi'];
    for (const c of cands) {
      const r = await run(c, ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader'], 15000);
      if (r.code !== 0) continue;
      const parts = String(r.out).trim().split(/\r?\n/)[0].split(',').map(x => x.trim());
      if (!parts[0]) continue;
      const drv = parseFloat(parts[1]) || 0;
      const cuda = drv >= 570 ? 'cu128' : drv >= 528 ? 'cu126' : drv >= 452 ? 'cu118' : '';
      return { name: parts[0], driver: parts[1], vram: parts[2] || '', torch: cuda || 'cpu' };
    }
    return { name: '', driver: '', torch: 'cpu' };
  }
  const TORCH_INDEX = 'https://download.pytorch.org/whl/';
  const AI_PACKS = 'amverge[ml,upscale,depth,scout]';

  // Python with torch + transformers: own setting, else the panel's own AI, else AMVerge's Scene Scout environment
  function findAiEnv(settings) {
    const model = settings.aiModel || AI_MODEL;
    const exe = IS_WIN ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
    const found = [];
    const add = (python, hfHome, source) => {
      if (!python || !exists(python) || found.some(f => f.python.toLowerCase() === python.toLowerCase())) return;
      const hf = hfHome && exists(hfHome) ? hfHome : '';
      found.push({ python, hfHome: hf, source, modelReady: exists(hfModelDir(hf, model)) || exists(hfModelDir('', model)) });
    };
    if (settings.aiPython) add(settings.aiPython, settings.aiHfHome || '', 'custom');
    const own = ownAiEnv(settings);
    if (own) {
      add(own.python, own.hfHome, 'own');
      const f = found.find(x => x.source === 'own');
      // its own model folders, even before the first model is there
      if (f) { f.amvCfg = own.amvCfg; f.root = own.root; f.hfHome = own.hfHome; f.modelReady = exists(hfModelDir(own.hfHome, model)); }
    }
    const home = os.homedir();
    const la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const ad = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    // AMVerge 2 writes where its AI runtime is: %APPDATA%\app.amverge\extension_sync\paths.json
    const pj = readJson(path.join(ad, 'app.amverge', 'extension_sync', 'paths.json'), null);
    if (pj && pj.runtime_dir) {
      const hf = pj.hf_home_dir || path.join(path.dirname(pj.runtime_dir), 'hf-cache');
      add(path.join(pj.runtime_dir, 'pyenv', exe), hf, 'amverge');
      add(path.join(pj.runtime_dir, 'runtime', 'pyenv', exe), hf, 'amverge');
    }
    const roots = [];
    const custom = readText(path.join(ad, 'app.amverge', 'ai_storage_path.txt')).trim();
    if (custom) roots.push(custom);
    if (IS_WIN) {
      roots.push(path.join(la, 'AMVerge'), path.join(la, 'AMVerge', 'ai'), path.join(la, 'Programs', 'AMVerge', 'ai'));
      // other drives only if nothing was found yet (checking network drives can be slow)
      if (!found.length) 'CDEFGH'.split('').forEach(d => roots.push(d + ':\\AMVerge\\ai'));
    } else {
      roots.push(path.join(home, 'Library', 'Application Support', 'AMVerge'), path.join(home, '.local', 'share', 'AMVerge'));
    }
    roots.push(path.join(ad, 'app.amverge'));
    for (const r of roots) {
      add(path.join(r, 'runtime', 'pyenv', exe), path.join(r, 'hf-cache'), 'amverge');
      add(path.join(r, 'pyenv', exe), path.join(r, 'hf-cache'), 'amverge');
    }
    const rank = x => x.source === 'custom' ? 3 : x.source === 'own' ? (settings.aiPrefer === 'amverge' ? 0 : 2) : 1;
    found.sort((x, y) => rank(y) - rank(x) || y.modelReady - x.modelReady);
    return found[0] || null;
  }

  class AiWorker extends EventEmitter {
    constructor(script) {
      super();
      this.script = script;
      this.proc = null;
      this.buf = '';
      this.nextId = 1;
      this.waiting = new Map();
      this.errTail = '';
    }
    get running() { return !!this.proc; }
    start(env) {
      if (this.proc) return;
      const e = aiProcEnv(env);
      if (env.fake) e.TFROG_AI_FAKE = '1';
      this.errTail = '';
      this.proc = cp.spawn(env.python, ['-u', this.script], { env: e, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      // writing to a worker that died (EPIPE) is an error event of the pipe – unhandled it would crash the panel's Node part;
      // the waiting requests end with the exit below
      this.proc.stdin.on('error', err => { this.errTail = (this.errTail + '\n' + String(err && err.message || err)).slice(-3000); });
      this.proc.stdout.on('data', d => {
        this.buf += d;
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim();
          this.buf = this.buf.slice(i + 1);
          if (!line) continue;
          let m;
          try { m = JSON.parse(line); } catch (x) { continue; }
          if (m.ev && m.id == null) { this.emit('event', m); continue; }
          const w = m.id != null && this.waiting.get(m.id);
          if (!w) continue;
          this.waiting.delete(m.id);
          clearTimeout(w.t);
          if (m.ok) w.resolve(m); else w.reject(new Error(m.error || 'AI worker error'));
        }
      });
      this.proc.stderr.on('data', d => { this.errTail = (this.errTail + String(d)).slice(-3000); });
      this.proc.on('error', err => { this.errTail += '\n' + String(err); });
      this.proc.on('exit', code => {
        this.proc = null;
        const why = (this.errTail.trim().split(/\r?\n/).filter(l => !/^\s*$/.test(l)).pop() || ('exit code ' + code)).slice(0, 300);
        this.waiting.forEach(w => { clearTimeout(w.t); w.reject(new Error('AI worker stopped: ' + why)); });
        this.waiting.clear();
        this.emit('exit', why);
      });
    }
    request(cmd, data, timeoutMs) {
      return new Promise((resolve, reject) => {
        if (!this.proc) { reject(new Error('AI worker isn\'t running')); return; }
        const id = this.nextId++;
        const t = setTimeout(() => { this.waiting.delete(id); reject(new Error('AI worker timeout (' + cmd + ')')); }, timeoutMs || 120000);
        this.waiting.set(id, { resolve, reject, t });
        const line = JSON.stringify(Object.assign({ id, cmd }, data || {}))
          .replace(/[\u007f-\uffff]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
        try {
          if (!this.proc.stdin.writable) throw new Error('AI worker stopped: ' + (this.errTail.trim().split(/\r?\n/).pop() || 'its input is closed'));
          this.proc.stdin.write(line + '\n');
        } catch (e) { clearTimeout(t); this.waiting.delete(id); reject(e); }
      });
    }
    stop() {
      if (!this.proc) return;
      try { if (this.proc.stdin.writable) this.proc.stdin.write('{"cmd":"quit"}\n'); } catch (e) { /* ignore */ }
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch (e) { /* ignore */ } }, 4000);
    }
  }

  /* ---------- What the panel knows about clips, as it is saved ----------
     In the panel a clip is known by its full path. Saved, it is "<n>|<path inside library folder n>" – n counts
     through the list of library folders saved in the same file ("*|<full path>" for a file in none of them). So the
     files stay small, and a library folder that gets another path takes everything along.
       library-settings.json  the settings and the state of the panel (small, written on every change)
       library-lists.json     favorites, recently used, My folders, scene packs, clips shown in another folder
       library-tags.json      tags, rating, label, picked audio track / EXR layer, In/Out, hidden – per clip
     Before 1.18 it was settings.json (settings and lists in one) and library-meta.json (full paths). Both are read
     once, at the first start of 1.18, and never written again – an older version of the panel still finds
     everything as it left it. */
  const LIST_KEYS = ['favorites', 'recent', 'placed', 'collections', 'packs'];
  const SETTINGS_FILE = 'library-settings.json', OLD_SETTINGS_FILE = 'settings.json';
  const LISTS_FILE = 'library-lists.json', TAGS_FILE = 'library-tags.json', OLD_TAGS_FILE = 'library-meta.json';
  const rootKeyOf = r => normKey(r).replace(/\/+$/, '');
  function keyCodec(roots) {
    const rk = (roots || []).map(rootKeyOf);
    const order = rk.map((k, i) => i).sort((a, b) => rk[b].length - rk[a].length);   // a library folder inside another: the inner one
    return {
      roots: (roots || []).slice(),
      enc(key) {
        key = String(key);
        for (const i of order) { const p = rk[i]; if (key.length > p.length + 1 && key.charCodeAt(p.length) === 47 && key.slice(0, p.length) === p) return i + '|' + key.slice(p.length + 1); }
        return '*|' + key;
      },
      dec(v) {
        v = String(v);
        const i = v.indexOf('|');
        if (i < 1) return null;
        const h = v.slice(0, i), t = v.slice(i + 1);
        if (!t) return null;
        if (h === '*') return t;
        return /^\d+$/.test(h) && rk[+h] !== undefined ? rk[+h] + '/' + t : null;
      },
      encRoot(r) { const i = (roots || []).indexOf(r); return i >= 0 ? i : r; },
      decRoot(v) { return typeof v === 'number' ? (roots || [])[v] : v; }
    };
  }
  function listsOut(st, c) {
    const keys = l => (Array.isArray(l) ? l : []).map(k => c.enc(k));
    const withKeys = l => (Array.isArray(l) ? l : []).map(x => Array.isArray(x.keys) ? Object.assign({}, x, { keys: keys(x.keys) }) : x);
    const placed = {};
    Object.keys(st.placed || {}).forEach(k => { const v = st.placed[k]; if (v) placed[c.enc(k)] = { root: c.encRoot(v.root), rel: v.rel }; });
    return { v: 2, roots: c.roots, favorites: keys(st.favorites), recent: keys(st.recent), placed, collections: withKeys(st.collections), packs: withKeys(st.packs) };
  }
  function listsIn(j) {
    if (!j || j.v !== 2 || !Array.isArray(j.roots)) return null;
    const c = keyCodec(j.roots);
    const keys = l => (Array.isArray(l) ? l : []).map(k => c.dec(k)).filter(Boolean);
    const withKeys = l => (Array.isArray(l) ? l : []).filter(x => x && typeof x === 'object').map(x => Array.isArray(x.keys) ? Object.assign({}, x, { keys: keys(x.keys) }) : x);
    const placed = {};
    Object.keys(j.placed && typeof j.placed === 'object' ? j.placed : {}).forEach(k => {
      const key = c.dec(k), v = j.placed[k], root = v && c.decRoot(v.root);
      if (key && typeof root === 'string' && typeof v.rel === 'string') placed[key] = { root, rel: v.rel };
    });
    return { favorites: keys(j.favorites), recent: keys(j.recent), placed, collections: withKeys(j.collections), packs: withKeys(j.packs) };
  }
  // a path that starts with a library folder gets the folder's new path. All the forms the settings use: the path
  // itself, its key (lower case, forward slashes), with "|rel", "\nrel" or a path after it, "=" in front (AI search)
  function pathMapper(from, to) {
    const forms = [[from, to], [rootKeyOf(from), rootKeyOf(to)]];
    if (from.replace(/[\\/]+$/, '') !== from) forms.push([from.replace(/[\\/]+$/, ''), to.replace(/[\\/]+$/, '')]);
    const SEP = new Set(['/', '\\', '|', '\n']);
    const one = v => {
      for (const [a, b] of forms) {
        if (v === a) return b;
        if (v.length > a.length && v.slice(0, a.length) === a && SEP.has(v[a.length])) return b + v.slice(a.length);
      }
      return v;
    };
    const str = v => v[0] === '=' ? '=' + one(v.slice(1)) : one(v);
    const deep = v => {
      if (typeof v === 'string') return str(v);
      if (Array.isArray(v)) return v.map(deep);
      if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach(k => { o[str(k)] = deep(v[k]); }); return o; }
      return v;
    };
    return { str, deep };
  }

  /* ---------- Library ---------- */
  class Library extends EventEmitter {
    constructor(opts) {
      super();
      opts = opts || {};
      this._ownDir = !!opts.settingsDir;
      this.dir = opts.settingsDir || appDataDir();
      this.extPath = opts.extPath || null;
      if (this.extPath) JS_DIR = path.join(this.extPath, 'js');
      this.version = manifestVersion(this.extPath) || FALLBACK_VERSION;
      this.update = null;
      this.ai = null;            // AiWorker
      this.aiState = 'off';      // off | loading | ready | error
      this.aiInfo = null;
      this.aiError = '';
      this.aiLeft = 0;           // clips still to index
      this.aiParts = {};         // the model's parts in the worker: text (words) / vision (pictures) -> loading | ready | off | error
      this._aiPartT = {};
      this.settings = JSON.parse(JSON.stringify(DEFAULTS));
      this.roots = [];
      this.assets = [];
      this.map = new Map();
      this.ff = null;
      this.vp9 = true;
      this.caches = new Map();
      this.jobs = new Map();
      this.hi = [];
      this.lo = [];
      this.running = 0;
      this.paused = false;
      this.batch = { total: 0, done: 0, t0: Date.now() };
      this.watchers = [];
      this.scanning = false;
      this._bgDone = false;
      this.recovered = [];       // settings / lists / tags that could not be read at the start: { file, from: 'bak' | 'lost', kept }
      this._noSave = new Set();  // … and could not be put aside either: not written over in this session
      this._bakAt = {};
    }

    /* The panel's own files (settings, lists, tags) – see readStore / writeStore. What could not be read is noted
       for the panel: this.recovered and the event 'recovered'. */
    _readStore(name) {
      const r = readStore(path.join(this.dir, name));
      if (r.state === 'bak' || r.state === 'lost') {
        if (!r.kept) this._noSave.add(name);
        const note = { file: name, from: r.state, kept: r.kept };
        this.recovered.push(note);
        this.emit('recovered', note);
      }
      return r.data;
    }
    _writeStore(name, txt) {
      if (this._noSave.has(name)) return false;
      writeStore(path.join(this.dir, name), txt, this._bakAt);
      return true;
    }

    async init() {
      // 1.14: the folders are named after the panel, no longer after tfrog – move them once
      let moved = [];
      if (!this._ownDir) {
        try { moved = migrateFolders(); } catch (e) { moved = []; }
        this.dir = appDataDir();
      }
      this.migrated = moved;
      try { fs.mkdirSync(this.dir, { recursive: true }); } catch (e) { /* ignore */ }
      const sFile = exists(path.join(this.dir, SETTINGS_FILE)) ? SETTINGS_FILE : OLD_SETTINGS_FILE;
      // a damaged library-settings.json is put aside and its backup is read (never the defaults written over it)
      const s = (sFile === SETTINGS_FILE ? this._readStore(sFile) : readJson(path.join(this.dir, sFile), {})) || {};
      // paths in the settings that pointed into a moved folder
      if (moved.length && s && typeof s === 'object') {
        const fix = v => {
          if (typeof v !== 'string' || !v) return v;
          for (const [from, to] of moved) {
            if (normKey(v) === normKey(from) || normKey(v).indexOf(normKey(from) + '/') === 0) return to + v.slice(from.length);
          }
          return v;
        };
        ['ffmpeg', 'cachePath', 'aiRoot', 'aiPython', 'aiHfHome', 'trackPath'].forEach(k => { if (s[k]) s[k] = fix(s[k]); });
        const reg = readJson(path.join(this.dir, 'audio-tracks.json'), null);
        if (reg && reg.m) {
          const m = {};
          Object.keys(reg.m).forEach(k => { let nk = k; for (const [from, to] of moved) { const f = normKey(from); if (nk.indexOf(f + '/') === 0) nk = normKey(to) + nk.slice(f.length); } m[nk] = reg.m[k]; });
          try { writeJsonSync(path.join(this.dir, 'audio-tracks.json'), { v: 1, m }); } catch (e) { /* ignore */ }
        }
        try { writeJsonSync(path.join(this.dir, sFile), s); } catch (e) { /* saved later */ }
      }
      this.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), s && typeof s === 'object' ? s : {});
      // favorites, My folders, scene packs …: a file of their own since 1.18 (before: part of settings.json)
      const lists = listsIn(this._readStore(LISTS_FILE));
      if (lists) Object.assign(this.settings, lists);
      ['favorites', 'recent', 'roots', 'collections', 'filters', 'packs'].forEach(k => { if (!Array.isArray(this.settings[k])) this.settings[k] = []; });
      if (!this.settings.placed || typeof this.settings.placed !== 'object') this.settings.placed = {};
      if (!this.settings.expanded || typeof this.settings.expanded !== 'object') this.settings.expanded = {};
      ['rootOpts', 'subView'].forEach(k => { if (!this.settings[k] || typeof this.settings[k] !== 'object') this.settings[k] = {}; });
      if (!Array.isArray(this.settings.aiScope)) this.settings.aiScope = [];
      delete this.settings.theme; // 1.15.2: always AE's look (the dark + lime one is gone)
      ['autoTags', 'autoTagV', 'autoTagAt'].forEach(k => { delete this.settings[k]; }); // 1.1.2: AI tags are gone
      // settings from 1.3 and older
      if (s.importPattern === undefined && (s.projectFolder !== undefined || s.mirrorFolders !== undefined)) {
        let pf = String(s.projectFolder === undefined ? 'tfrog Library' : s.projectFolder).trim();
        if (pf === 'tfrog Library') pf = 'Library';
        this.settings.importPattern = !pf ? '' : (s.mirrorFolders === false ? pf : pf + '/{root}/{folder}');
      }
      if (s.recursive === false && !Object.keys(this.settings.subView).length) this.settings.roots.forEach(r => { this.settings.subView[normKey(r) + '|'] = false; });
      if (s.cacheMode === undefined) this.settings.cacheMode = 'central'; // 1.5: one central thumbnail folder (old caches move in)
      if (this.settings.autoUpdate === true) this.settings.autoUpdate = 'auto';
      else if (this.settings.autoUpdate === false) this.settings.autoUpdate = 'off';
      ['projectFolder', 'mirrorFolders', 'recursive'].forEach(k => { delete this.settings[k]; });
    this.ffHome = path.join(this.dir, 'ffmpeg');
      await this.detectFfmpeg();
    }

    saveSettings() {
      clearTimeout(this._sT);
      this._sT = setTimeout(() => this.flushSettings(), 400);
    }
    /* library-settings.json holds the settings and the state of the panel – small, and written whenever one of
       them changes. The lists that grow with the library are a file of their own, written only when they changed. */
    flushSettings() {
      clearTimeout(this._sT);
      try {
        const st = this.settings, small = {};
        for (const k of Object.keys(st)) if (LIST_KEYS.indexOf(k) < 0) small[k] = st[k];
        const txt = JSON.stringify(small, null, 2);
        if (txt !== this._sTxt) { this._writeStore(SETTINGS_FILE, txt); this._sTxt = txt; }
        const lt = JSON.stringify(listsOut(st, keyCodec(st.roots)));
        if (lt !== this._lTxt) { this._writeStore(LISTS_FILE, lt); this._lTxt = lt; }
      } catch (e) { this.emit('error', e); }
    }

    async detectFfmpeg() {
      const exe = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
      this.ff = await findFfmpeg(this.settings.ffmpeg, [path.join(this.dir, 'ffmpeg', exe)]);
      this.vp9 = true;
      if (this.ff) {
        const [enc, flt, dec, hw] = await Promise.all([
          run(this.ff.path, ['-hide_banner', '-encoders'], 15000),
          run(this.ff.path, ['-hide_banner', '-filters'], 15000),
          run(this.ff.path, ['-hide_banner', '-h', 'decoder=exr'], 15000),
          run(this.ff.path, ['-hide_banner', '-hwaccels'], 15000)
        ]);
        this.vp9 = (enc.out + enc.err).indexOf('libvpx-vp9') >= 0;
        CAPS.opus = (enc.out + enc.err).indexOf('libopus') >= 0;
        CAPS.vorbis = (enc.out + enc.err).indexOf('libvorbis') >= 0;
        CAPS.webp = / libwebp /.test(enc.out + enc.err);
        CAPS.fmt = this.thumbFormat;
        CAPS.zscale = / zscale /.test(flt.out + flt.err);
        CAPS.trc = (dec.out + dec.err).indexOf('apply_trc') >= 0;
        CAPS.hwaccels = (hw.out + hw.err).split(/\r?\n/).map(x => x.trim()).filter(x => /^(cuda|d3d11va|dxva2|qsv|videotoolbox|vaapi|vulkan|d3d12va)$/.test(x));
        this.caps = Object.assign({}, CAPS);
      }
      this.emit('ffmpeg', this.ff);
      return this.ff;
    }

    // where thumbnails live: one central folder (default) or a hidden folder inside each library folder
    cacheBase() { return this.settings.cacheMode === 'library' ? '' : (String(this.settings.cachePath || '').trim() || defaultThumbDir()); }
    defaultThumbDir() { return defaultThumbDir(); }
    cacheDirFor(rp, base) { return base ? path.join(base, cacheDirName(rp)) : inLibDir(rp, CACHE_DIR, OLD_CACHE_DIR); }
    // thumbnails inside a library folder, under its current or its old name
    _inLibCache(rp) { const nu = path.join(rp, CACHE_DIR); return exists(nu) ? nu : path.join(rp, OLD_CACHE_DIR); }
    cacheFor(rootPath, pre) {
      let c = this.caches.get(rootPath);
      if (!c) {
        this._adoptLegacy(rootPath);
        c = new Cache(rootPath, this.dir, this.cacheBase(), pre);
        this.caches.set(rootPath, c);
      }
      return c;
    }
    // thumbnails from older versions (hidden .tfrog_library inside the library folder) move into the central folder
    _adoptLegacy(rp) {
      const base = this.cacheBase();
      if (!base) return;
      const from = this._inLibCache(rp), to = this.cacheDirFor(rp, base);
      if (exists(to) || !hasCacheIndex(from)) return;
      try {
        fs.mkdirSync(base, { recursive: true });
        fs.renameSync(from, to);
        setHidden(to, false);
      } catch (e) { /* other drive: scanAll copies it before the cache is opened */ }
    }
    async _moveCacheDir(from, to, hidden) {
      if (!exists(from) || exists(to) || path.resolve(from) === path.resolve(to)) return false;
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await movePath(from, to);
      setHidden(to, !!hidden);
      return true;
    }
    entry(a) { const c = this.caches.get(a.root); return c ? c.get(a) : null; }
    meta(a) { const e = this.entry(a); return e && e.meta ? e.meta : null; }

    thumbSize() { return THUMB_SIZES[this.settings.thumbRes] || THUMB_SIZES.medium; }
    stripWidth() { return STRIP_W[this.settings.thumbRes] || STRIP_W.medium; }
    stripFor(a) {
      const e = this.entry(a);
      return e && e.strip ? { path: this.cacheFor(a.root).abs(e.strip), v: e.tv || 0, n: e.sn || STRIP_N } : null;
    }
    /* how bright every frame of the hover strip is (measured by the panel, once): m = mean, s = spread (0–255),
       ar = the frame's aspect ratio. Belongs to that strip – a new strip is measured again. */
    lumOf(a) {
      const e = this.entry(a);
      return e && e.strip && e.lum && e.lum.v === (e.tv || 0) ? e.lum : null;
    }
    lumHashes(h) { return lumHashes(h); }
    /* a clip that is gone from the library for good: its library folder was read completely and it isn't in it – not
       a drive that is away, a folder that wasn't read, or a file that may turn up somewhere else (moved) */
    // gone in the last minute: it may still turn up in another folder (moved in Explorer)
    goneRecently(key) { const g = this._gone && this._gone.get(key); return !!(g && Date.now() - g.t < 60000); }
    goneForGood(key) {
      if (!key || this.map.has(key) || this.scanning) return false;
      if (this.goneRecently(key)) return false;
      const low = x => IS_WIN ? x.toLowerCase() : x;
      for (const r of this.roots) {
        const rk = rootKeyOf(r.path);
        if (key.indexOf(rk + '/') !== 0) continue;
        if (r.error || r.snap) return false;
        const rel = low(key.slice(rk.length + 1));
        return !(r.partial || []).some(pt => pt === '' || rel.indexOf(low(String(pt)).replace(/\\/g, '/') + '/') === 0);
      }
      return false;   // in no library folder (one that was taken out): left alone
    }
    get canWebp() { return !!CAPS.webp; }                 // this ffmpeg can write WebP
    get thumbWebp() { return useWebp(); }                 // new thumbnails are WebP
    get thumbFormat() { return this.settings.thumbFormat === 'jpg' ? 'jpg' : 'webp'; }
    setThumbFormat(f) { this.settings.thumbFormat = f === 'jpg' ? 'jpg' : 'webp'; CAPS.fmt = this.settings.thumbFormat; this.saveSettings(); }

    /* ---------- Thumbnails and hover strips made before in the other format -> the one picked (Settings › Thumbnails)
       JPG -> WebP: the same pictures, smaller files (or WebP -> JPG). A batch of files per ffmpeg run, a few runs at
       once; a file whose clip got a new thumbnail meanwhile is left alone. webpJob: { done, total, before, after, to }. */
    _webpTodo() {
      const out = [], from = this.thumbFormat === 'jpg' ? /\.webp$/i : /\.jpe?g$/i;
      for (const c of this.caches.values()) {
        if (c.dead) continue;
        for (const ck in c.items) {
          const e = c.items[ck];
          for (const k of ['thumb', 'strip']) if (typeof e[k] === 'string' && from.test(e[k])) out.push({ c, ck, k, rel: e[k] });
        }
      }
      return out;
    }
    async webpStats() {
      const t = this._webpTodo();
      let bytes = 0;
      for (let i = 0; i < t.length; i += 64) {
        const st = await Promise.all(t.slice(i, i + 64).map(x => fsp.stat(x.c.abs(x.rel)).then(s => s.size, () => 0)));
        st.forEach(n => { bytes += n; });
      }
      return { n: t.length, bytes, can: !!(this.ff && CAPS.webp), to: this.thumbFormat };
    }
    stopWebp() { if (this.webpJob) this.webpJob.stop = true; }
    async convertWebp() {
      const to = this.thumbFormat;
      if (!this.ff) throw new Error('ffmpeg is needed');
      if (to === 'webp' && !CAPS.webp) throw new Error('This ffmpeg can\'t write WebP – download a newer one under Settings › System');
      if (this._webpRun) return this._webpRun;
      const todo = this._webpTodo();
      const job = this.webpJob = { done: 0, total: todo.length, before: 0, after: 0, failed: 0, stop: false, to };
      this.emit('webp', job);
      const byCk = new Map();
      for (const a of this.assets) byCk.set(a.root + '\n' + a.ck, a);
      const ok = p => { try { return fs.statSync(p).size > 0; } catch (e) { return false; } };
      const one = async list => {
        const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'];
        list.forEach(x => args.push('-i', x.c.abs(x.rel)));
        list.forEach((x, i) => {
          x.nrel = x.rel.replace(/\.(jpe?g|webp)$/i, to === 'jpg' ? '.jpg' : '.webp');
          const enc = to === 'jpg' ? ['-vf', 'scale=out_range=full', '-q:v', x.k === 'strip' ? '4' : '3', '-strict', 'unofficial']
            : ['-c:v', 'libwebp', '-quality', x.k === 'strip' ? '80' : '85', '-compression_level', '4'];
          args.push('-map', i + ':v', '-frames:v', '1', ...enc, x.c.abs(x.nrel));
        });
        await run(this.ff.path, args, 120000 + 10000 * list.length, PRIO_SLOW);
        for (const x of list) {
          const e = x.c.items[x.ck], src = x.c.abs(x.rel), dst = x.c.abs(x.nrel);
          let b0 = 0;
          try { b0 = fs.statSync(src).size; } catch (er) { /* gone */ }
          // the clip got a new picture meanwhile, or this one didn't come out: leave it
          if (!e || e[x.k] !== x.rel || !ok(dst)) { if (!e || e[x.k] !== x.nrel) { try { fs.unlinkSync(dst); } catch (er) { /* none */ } } job.failed++; continue; }
          const now = Date.now();
          const ne = Object.assign({}, e, { [x.k]: x.nrel, tv: now });
          if (e.lum && e.lum.v === e.tv) ne.lum = Object.assign({}, e.lum, { v: now });
          x.c.items[x.ck] = ne;
          job.before += b0;
          job.after += fs.statSync(dst).size;
          try { fs.unlinkSync(src); } catch (er) { /* ignore */ }
          const a = byCk.get(x.c.root + '\n' + x.ck);
          if (a) this.emit('thumb', a);
        }
      };
      this._webpRun = (async () => {
        try {
          const q = todo.slice(), par = Math.max(1, Math.min(4, Math.round(this.autoConcurrency() / 2)));
          await Promise.all(Array.from({ length: par }, async () => {
            while (q.length && !job.stop) {
              const b = q.splice(0, 12);
              try { await one(b); } catch (er) { job.failed += b.length; }
              job.done += b.length;
              this.emit('webp', job);
              b.forEach(x => x.c.save());
            }
          }));
        } finally {
          this.caches.forEach(c => { try { c.flush(); } catch (er) { /* ignore */ } });
          this.webpJob = null;
          this.webpLast = job;
          this._webpRun = null;
          this.emit('webp', null, job);
        }
        return job;
      })();
      return this._webpRun;
    }
    setLum(a, r) {
      const e = this.entry(a), c = this.caches.get(a.root);
      if (!e || !e.strip || !c || !r) return;
      c.patch(a, { lum: Object.assign({ v: e.tv || 0, m: r.m, s: r.s, ar: r.ar }, r.h ? { h: r.h } : {}) });
    }
    // thumbnail folder changed: existing thumbnails move along (nothing is made twice), then scan again
    async setCacheLocation(mode, p, onProgress) {
      const oldBase = this.cacheBase();
      const open = Array.from(this.caches.values());
      open.forEach(c => c.flush());
      // a background save still writing into a folder would keep Windows from moving that folder
      await Promise.all(open.map(c => c.settle()));
      await this._snapSettle();
      // jobs still running keep their old index object: it must not be written over the moved one later
      open.forEach(c => { clearTimeout(c._t); c._t = null; c.dead = true; });
      this.caches.clear();
      this.jobs.clear(); this.hi = []; this.lo = [];
      this.batch = { total: 0, done: 0, t0: Date.now() };
      if (this.ai) this.aiStop();
      this.settings.cacheMode = mode === 'library' ? 'library' : 'central';
      this.settings.cachePath = String(p || '').trim();
      this.saveSettings();
      const newBase = this.cacheBase();
      let moved = 0;
      if (oldBase !== newBase) {
        for (const rp of this.settings.roots) {
          if (onProgress) onProgress(rp);
          try { if (await this._moveCacheDir(this.cacheDirFor(rp, oldBase), this.cacheDirFor(rp, newBase), !newBase)) moved++; }
          catch (e) { this.emit('error', e); }
        }
      }
      await this.scanAll();
      return { moved, base: newBase };
    }
    setCachePath(p) { return this.setCacheLocation('central', p); }

    // CPU vs GPU on a few videos of this library (thumbnails into a temp folder) -> seconds per clip
    async benchmark(onProgress) {
      if (!this.ff) throw new Error('ffmpeg is missing');
      const vids = this.assets.filter(a => a.type === 'video');
      if (!vids.length) throw new Error('There are no videos in the library yet');
      const n = Math.min(6, vids.length), pick = [];
      for (let i = 0; i < n; i++) pick.push(vids[Math.floor((i + 0.5) * vids.length / n)]);
      const tmp = path.join(os.tmpdir(), 'aelib-bench-' + Date.now());
      const size = this.thumbSize(), sw = this.stripWidth();
      let tc = 0, tg = 0, gpuOk = 0, dur = 0, px = 0;
      try {
        for (let i = 0; i < n; i++) {
          const a = pick[i];
          const meta = this.meta(a) || await probe(this.ff.path, a);
          dur += meta.dur || 0; px += (meta.h || 0);
          // read the file once so both runs find it in the disk cache
          try { if (fs.statSync(a.path).size < 400e6) fs.readFileSync(a.path); } catch (e) { /* ignore */ }
          let t = Date.now();
          await genThumb(this.ff.path, a, meta, tmp, 'c' + i, size, sw, { hw: false }).catch(() => null);
          tc += Date.now() - t;
          if (CAPS.hwaccels.length) {
            t = Date.now();
            const r = await genThumb(this.ff.path, a, meta, tmp, 'g' + i, size, sw, { hw: true }).catch(() => null);
            tg += Date.now() - t;
            if (r && r.thumb) gpuOk++;
          }
          if (onProgress) onProgress(i + 1, n);
        }
      } finally { try { rmrf(tmp); } catch (e) { /* ignore */ } }
      return { n, cpu: tc / n / 1000, gpu: gpuOk === n ? tg / n / 1000 : null, gpus: CAPS.hwaccels.slice(), dur: dur / n, h: Math.round(px / n) };
    }
    openThumbFolder() {
      const b = this.cacheBase();
      if (!b) return;
      try { fs.mkdirSync(b, { recursive: true }); } catch (e) { /* ignore */ }
      this.openFolder(b);
    }
    // central folder: subfolders of library folders that are no longer in the list
    cleanThumbFolder() {
      const base = this.cacheBase();
      if (!base) return { n: 0, bytes: 0 };
      const keep = new Set(this.settings.roots.map(cacheDirName).map(x => x.toLowerCase()));
      let n = 0, bytes = 0, names = [];
      try { names = fs.readdirSync(base); } catch (e) { return { n, bytes }; }
      for (const d of names) {
        const dir = path.join(base, d);
        if (keep.has(d.toLowerCase()) || !/-[0-9a-f]{8}$/.test(d) || !hasCacheIndex(dir)) continue;
        for (const f of listFiles(dir)) { try { bytes += fs.statSync(f).size; } catch (e) { /* ignore */ } }
        try { rmrf(dir); n++; } catch (e) { /* ignore */ }
      }
      return { n, bytes };
    }
    cacheDirs() { return this.roots.filter(r => !r.error).map(r => ({ root: r.name, dir: this.cacheFor(r.path).dir })); }

    thumbable(a) {
      return a.type === 'video' || a.type === 'sequence' || a.type === 'audio' || (a.type === 'image' && FF_IMG.has(a.ext));
    }
    thumbFor(a) {
      if (a.side && a.side.thumb) return { path: a.side.thumb, v: Math.floor(a.mtime) };
      const e = this.entry(a);
      if (e && e.thumb) return { path: this.cacheFor(a.root).abs(e.thumb), v: e.tv || 0 };
      if (a.type === 'image' && a.ext === 'svg') return { path: a.path, v: Math.floor(a.mtime) };
      if (a.type === 'image' && BROWSER_IMG.has(a.ext) && (!this.ff || (e && e.thumb === null))) return { path: a.path, v: Math.floor(a.mtime) };
      if (a.type === 'sequence' && !this.ff && BROWSER_IMG.has(a.seq.ext)) return { path: a.seq.mid, v: Math.floor(a.mtime) };
      return null;
    }
    thumbState(a) {
      if (this.thumbFor(a)) return 'ready';
      if (!this.ff || !this.thumbable(a)) return 'none';
      const e = this.entry(a);
      return e && e.thumb === null ? 'none' : 'pending';
    }
    previewFor(a) {
      if (a.side && a.side.video) return { path: a.side.video, v: Math.floor(a.mtime) };
      const e = this.entry(a);
      if (e && e.preview) return { path: this.cacheFor(a.root).abs(e.preview), v: e.pv || 0 };
      return null;
    }
    canPreview(a) {
      if (a.type !== 'video' && a.type !== 'sequence') return false;
      if (this.previewFor(a)) return true;
      if (!this.ff) return false;
      const e = this.entry(a);
      return !(e && e.preview === null);
    }
    // what is still missing for an asset: meta (probe), own thumbnail, hover strip
    // - a clip with its own picture next to it (AMVerge, *.preview.jpg) gets no second thumbnail
    // - hover mode "clip" plays the file itself: no strip for clips the panel can play
    _needs(a, meta) {
      const e = this.entry(a) || {};
      const m = meta || e.meta;
      const vid = a.type === 'video' || a.type === 'sequence';
      let strip = vid;
      if (strip && this.settings.hoverMode === 'clip' && this.clipPlayable(a, m)) strip = false;
      if (strip && a.side && a.side.video) strip = false;
      const own = !(a.side && a.side.thumb);
      return {
        meta: !m,
        thumb: own && (e.thumb === undefined || (!!e.thumb && e.tsz !== undefined && e.tsz !== this.thumbSize())),
        strip: strip && e.strip === undefined
      };
    }
    _needsThumb(a) {
      if (!this.ff) return false;
      if (!this.thumbable(a)) return false;
      const e = this.entry(a);
      // failed before - don't retry every scan (EXRs once more: multi-part EXRs work since 1.17.2)
      if (e && e.thumb === null && !(this.isExr(a) && e.xr !== 2)) return false;
      const n = this._needs(a);
      return n.meta || n.thumb || n.strip;
    }
    // can the panel play this clip itself (hover mode "clip")? H.264/VP8/VP9/AV1 without alpha
    clipPlayable(a, m) {
      m = m || this.meta(a);
      return a.type === 'video' && !!m && /^(h264|vp8|vp9|av1)$/.test(m.codec || '') && !m.alpha && !(this._noClip && this._noClip.has(a.key));
    }
    clipFailed(a) { (this._noClip || (this._noClip = new Set())).add(a.key); this.prioritize(a); }
    /* --- Sound preview (player) --- */
    hasSound(a) {
      if (a.type === 'audio') return true;
      if (a.type !== 'video') return false;
      const m = this.meta(a);
      return !!(m && m.audio);
    }
    // WAV/MP3 play directly; everything else (AIFF, M4A, sound of videos) gets a small OGG made by ffmpeg once.
    // Videos with several audio tracks: the player plays the picked track (see pickTrack)
    audioFor(a) {
      const ti = this.trackOf(a);
      if (!ti && a.type === 'audio' && (a.ext === 'wav' || a.ext === 'mp3') && !(this._noDirect && this._noDirect.has(a.key))) return { path: a.path, direct: true };
      const e = this.entry(a);
      const rel = e ? (ti ? e.at && e.at[ti] : e.audio) : null;
      return rel ? { path: this.cacheFor(a.root).abs(rel), direct: false } : null;
    }
    directFailed(a) { (this._noDirect || (this._noDirect = new Set())).add(a.key); }
    requestAudio(a) {
      const cur = this.audioFor(a);
      if (cur) return Promise.resolve(cur);
      if (!this.ff) return Promise.reject(new Error('ffmpeg is needed to play this file'));
      this._aud = this._aud || new Map();
      const go = async () => {
        if (a.type === 'video' && !this.tracksOf(a)) await this.audioTracks(a).catch(() => []);
        const ti = this.trackOf(a), done = this.audioFor(a);
        if (done) return done;
        const k = a.key + '#' + ti;
        if (this._aud.has(k)) return this._aud.get(k);
        const c = this.cacheFor(a.root);
        const p = genAudio(this.ff.path, a, c.dir, a.ck, ti)
          .then(rel => {
            const e = c.get(a) || {};
            c.patch(a, ti ? { at: Object.assign({}, e.at, { [ti]: rel }) } : { audio: rel });
            return { path: c.abs(rel), direct: false };
          })
          .finally(() => this._aud.delete(k));
        this._aud.set(k, p);
        return p;
      };
      return go();
    }

    /* --- Audio tracks: After Effects plays only the first audio track of a file. For another track the panel
       makes a WAV of it once, puts it under the video layer and mutes the video's own sound. --- */
    // the tracks as far as known (null = not probed with this version yet)
    tracksOf(a) {
      if (a.type !== 'video') return [];
      const m = this.meta(a);
      return m && Array.isArray(m.tracks) ? m.tracks : null;
    }
    async audioTracks(a) {
      const known = this.tracksOf(a);
      if (known) return known;
      if (!this.ff) return [];
      const m = await probe(this.ff.path, a);
      if (this.caches.has(a.root)) {
        const c = this.cacheFor(a.root), cur = c.get(a) || {};
        c.patch(a, { meta: Object.assign({}, cur.meta || {}, m) });
      }
      return m.tracks || [];
    }
    trackLabel(t, i) { return trackLabel(t, i); }
    // clips thumbnailed before 1.13 don't know their audio tracks yet: read them quietly in the background
    // (one small ffmpeg call per clip, low priority) – cards with several tracks then get their ♪ badge
    _probeTracksLater() {
      if (this._trkRun || !this.ff) return;
      const todo = this.assets.filter(a => a.type === 'video' && this.tracksOf(a) === null && (this.meta(a) || {}).audio);
      if (!todo.length) return;
      this._trkRun = true;
      (async () => {
        for (const a of todo) {
          if (!this.ff || !this.caches.has(a.root) || this.tracksOf(a) !== null) continue;
          try {
            const m = await probe(this.ff.path, a, PRIO_SLOW);
            const c = this.cacheFor(a.root), cur = c.get(a);
            if (cur && cur.meta) {
              c.patch(a, { meta: Object.assign({}, cur.meta, { tracks: m.tracks || [] }) });
              if ((m.tracks || []).length > 1) this.emit('meta', a);
            }
          } catch (e) { /* next scan */ }
          await new Promise(r => setTimeout(r, 10));
        }
      })().finally(() => { this._trkRun = false; });
    }
    // the track picked for this asset by hand (0-based), or undefined
    trackChoice(a) {
      const x = this._metaStore().items[a.key];
      return x && Number.isInteger(x.at) ? x.at : undefined;
    }
    setTrackChoice(list, idx) {
      const items = this._metaStore().items;
      for (const a of list) {
        const x = items[a.key] || (items[a.key] = {});
        if (idx === null || idx === undefined) delete x.at; else x.at = idx;
        if (!Object.keys(x).length) delete items[a.key];
      }
      this.flushMeta();
      // the player's sound follows the track
      this.emit('tracks', list);
    }
    /* Which track goes to After Effects (0-based): picked by hand, else Settings › After Effects › Audio track:
       a number, or the first track whose name or language contains one of the words (comma-separated). */
    pickTrack(tracks, key) {
      if (!tracks || tracks.length < 2) return 0;
      const x = key ? this._metaStore().items[key] : null;
      if (x && Number.isInteger(x.at) && x.at >= 0 && x.at < tracks.length) return x.at;
      const r = this.settings.audioTrack || {};
      if (r.mode === 'number') {
        const n = (parseInt(r.n, 10) || 1) - 1;
        return n >= 0 && n < tracks.length ? n : 0;
      }
      if (r.mode === 'name') {
        const words = String(r.text || '').toLowerCase().split(/[,;|]/).map(w => w.trim()).filter(Boolean);
        for (const w of words) {
          const i = tracks.findIndex((t, k) => (trackLabel(t, k) + ' ' + (t.lang || '')).toLowerCase().indexOf(w) >= 0);
          if (i >= 0) return i;
        }
      }
      return 0;
    }
    trackOf(a) { return a.type === 'video' ? this.pickTrack(this.tracksOf(a), a.key) : 0; }

    /* --- EXR preview layer: which render layer the thumbnail, hover strip and AI index show (only in the panel).
       Order: picked by hand (right-click › Preview layer) › the folder's list › Settings › Thumbnails list ›
       the plain RGBA › the first layer of the file. --- */
    isExr(a) { return (a.type === 'image' && a.ext === 'exr') || (a.type === 'sequence' && a.seq && a.seq.ext === 'exr'); }
    exrLayersOf(a, wait) {
      if (!this.isExr(a)) return null;
      this._xlc = this._xlc || new Map();
      const k = a.key + '|' + a.ck;
      if (this._xlc.has(k)) return this._xlc.get(k);
      const m = this.meta(a);
      let l = m && Array.isArray(m.exrLayers) ? m.exrLayers : null;
      if (!l) {
        const file = a.type === 'sequence' ? a.seq.mid : a.path;
        // not read yet and asked while drawing the cards: read it in the background (a network drive must not
        // stop the panel), the card is drawn again then
        if (!wait && !exrInfoKnown(file)) {
          if (!this._xlBusy) this._xlBusy = new Set();
          if (!this._xlBusy.has(k)) {
            this._xlBusy.add(k);
            exrInfoA(file).then(() => { this._xlBusy.delete(k); this.emit('thumb', a); }, () => this._xlBusy.delete(k));
          }
          return null;
        }
        l = exrLayersOfFile(file);
        if (l && m && this.caches.has(a.root)) { const c = this.cacheFor(a.root), cur = c.get(a); if (cur && cur.meta) c.patch(a, { meta: Object.assign({}, cur.meta, { exrLayers: l }) }); }
      }
      this._xlc.set(k, l);
      return l;
    }
    exrChoice(a) { const x = this._metaStore().items[a.key]; return x && typeof x.xl === 'string' ? x.xl : undefined; }
    exrLayerOf(a, auto) {
      const layers = this.exrLayersOf(a, true);
      if (!layers || !layers.length) return null;
      const man = auto ? undefined : this.exrChoice(a);
      if (man !== undefined && layers.indexOf(man) >= 0) return man;
      // (written without "??": an After Effects with an older browser inside can't read that and loads nothing of this file)
      let hit = matchExrLayer(layers, splitNames((a.diskCfg || a.cfg || {}).exrLayers));
      if (hit === null || hit === undefined) hit = matchExrLayer(layers, splitNames(this.settings.exrLayers));
      if (hit !== null && hit !== undefined) return hit;
      return layers.indexOf('') >= 0 ? '' : layers[0];
    }
    exrLayerName(l) { return exrLayerName(l); }
    // the layer the current thumbnail shows (thumbnails from before 1.15: what the old code picked)
    exrShown(a) {
      const e = this.entry(a);
      if (!e || !e.thumb) return undefined;
      return typeof e.xl === 'string' ? e.xl : exrOldPick(this.exrLayersOf(a, true));
    }
    setExrChoice(list, layer) {
      const items = this._metaStore().items;
      for (const a of list) {
        const x = items[a.key] || (items[a.key] = {});
        if (layer === null || layer === undefined) delete x.xl; else x.xl = layer;
        if (!Object.keys(x).length) delete items[a.key];
      }
      this.flushMeta();
      return this.refreshExrPreviews(list);
    }
    // thumbnails whose layer no longer is the one to show are made again (after a change of choice / list)
    refreshExrPreviews(list) {
      let n = 0;
      for (const a of list || this.assets) {
        if (!this.isExr(a)) continue;
        const shown = this.exrShown(a), e = this.entry(a);
        if (e && e.thumb === null) { this.regenerate(a); n++; continue; }   // it failed: try again with the new layer
        if (shown === undefined) continue;                      // no thumbnail yet – it is made with the right layer
        const want = this.exrLayerOf(a);
        if ((want || '') !== (shown || '')) { this.regenerate(a); n++; }
      }
      return n;
    }
    // every layer name in a folder (with its subfolders) and how many EXR files have it – for its folder settings
    async exrLayerCounts(assets) {
      const count = new Map();
      let files = 0;
      for (const a of assets) {
        if (!this.isExr(a)) continue;
        await exrInfoA(a.type === 'sequence' ? a.seq.mid : a.path);
        const l = this.exrLayersOf(a, true);
        if (!l) continue;
        files++;
        l.forEach(x => count.set(x, (count.get(x) || 0) + 1));
        if (files % 50 === 0) await new Promise(r => setTimeout(r, 0));
      }
      return { files, layers: Array.from(count.entries()).sort((x, y) => y[1] - x[1] || ncmp(exrLayerName(x[0]), exrLayerName(y[0]))) };
    }

    /* --- Colors = After Effects' labels (1–16). The names and colors come from AE (Settings › After Effects). --- */
    setLabelPalette(list) {
      const ok = Array.isArray(list) && list.length === 16 && list.every(l => Array.isArray(l) && hexRgb(l[2]));
      this.labels = ok ? list : AE_LABELS.slice();
      this.emit('labels', this.labels);
    }
    labelOf(n) { n = labelId(n); return n ? (this.labels || AE_LABELS)[n - 1] : null; }
    // the tracks of any video file (in the library or not) and the one to use in After Effects
    async fileTracks(file) {
      const a = this.get(normKey(file));
      if (a && a.type === 'video') { const tr = await this.audioTracks(a); return { tracks: tr, pick: this.pickTrack(tr, a.key) }; }
      if (!this.ff) return { tracks: [], pick: 0 };
      const m = await probe(this.ff.path, { type: 'video', path: file, ext: path.extname(file).slice(1).toLowerCase() });
      const tr = m.tracks || [];
      return { tracks: tr, pick: this.pickTrack(tr, null) };
    }
    /* A WAV of one audio track (made once, kept for After Effects): stereo at most (AE plays mono/stereo),
       24 bit when the source is, else 16 bit. t = the track's probe entry (channels, bits) if known. */
    trackWav(file, idx, t) {
      if (!this.ff) return Promise.reject(new Error('ffmpeg is needed'));
      this._wav = this._wav || new Map();
      const key = normKey(file) + '#' + idx;
      if (this._wav.has(key)) return this._wav.get(key);
      const p = (async () => {
        const st = fs.statSync(file);
        const h = sha(normKey(file) + '|' + st.size + '|' + Math.round(st.mtimeMs)).slice(0, 8);
        const dir = this.trackDir();
        await fsp.mkdir(dir, { recursive: true });
        const out = path.join(dir, safeName(stem(path.basename(file))) + ' [track ' + (idx + 1) + '] ' + h + '.wav');
        if (exists(out) && fs.statSync(out).size > 44) return out;
        const tmp = out + '.part';
        const enc = ['-c:a', t && t.bits === 24 ? 'pcm_s24le' : 'pcm_s16le'].concat(!t || t.ch > 2 ? ['-ac', '2'] : []);
        const r = await run(this.ff.path, PRE.concat(['-i', file, '-map', '0:a:' + idx, '-vn', '-sn', '-dn'], enc, ['-rf64', 'auto', '-f', 'wav', tmp]), 30 * 60000);
        if (r.code !== 0 || !exists(tmp)) { try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ } throw new Error(lastLine(r.err)); }
        try { fs.unlinkSync(out); } catch (e) { /* not there */ }
        fs.renameSync(tmp, out);
        this._trkRegSet(out, file);
        return out;
      })().finally(() => this._wav.delete(key));
      this._wav.set(key, p);
      return p;
    }
    /* A copy of a clip with the picked audio track as its FIRST track – picture and sound copied, not re-encoded,
       the other tracks follow. After Effects then plays that track and the clip stays one layer.
       Only MOV / MP4 (what After Effects imports and what takes the copied streams); else an error. */
    trackClip(file, idx, tracks) {
      if (!this.ff) return Promise.reject(new Error('ffmpeg is needed'));
      const ext = path.extname(file).toLowerCase();
      const fmt = { '.mov': 'mov', '.mp4': 'mp4', '.m4v': 'mp4' }[ext];
      if (!fmt) return Promise.reject(Object.assign(new Error('only MOV / MP4 can be copied with another first track'), { noClip: true }));
      this._clip = this._clip || new Map();
      const key = normKey(file) + '#' + idx;
      if (this._clip.has(key)) return this._clip.get(key);
      const p = (async () => {
        const st = fs.statSync(file);
        const h = sha(normKey(file) + '|' + st.size + '|' + Math.round(st.mtimeMs)).slice(0, 8);
        const dir = this.trackDir();
        await fsp.mkdir(dir, { recursive: true });
        const out = path.join(dir, safeName(stem(path.basename(file))) + ' [track ' + (idx + 1) + '] ' + h + ext);
        if (exists(out) && fs.statSync(out).size > 0) { this._trkRegSet(out, file); return out; }
        const n = Math.max((tracks || []).length, idx + 1);
        const maps = ['-map', '0:V:0', '-map', '0:a:' + idx];
        for (let j = 0; j < n; j++) if (j !== idx) maps.push('-map', '0:a:' + j + '?');
        const tmp = out + '.part';
        const r = await run(this.ff.path, PRE.concat(['-i', file], maps, ['-c', 'copy', '-map_metadata', '0', '-disposition:a', '0', '-disposition:a:0', 'default', '-f', fmt, tmp]), 30 * 60000);
        if (r.code !== 0 || !exists(tmp)) { try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ } throw new Error(lastLine(r.err)); }
        try { fs.unlinkSync(out); } catch (e) { /* not there */ }
        fs.renameSync(tmp, out);
        this._trkRegSet(out, file);
        return out;
      })().finally(() => this._clip.delete(key));
      this._clip.set(key, p);
      return p;
    }
    // what After Effects gets for a picked track: { clip } (one layer) or { wav } (under the clip) – see audioTrackHow
    async trackFor(file, idx, tracks) {
      if (this.settings.audioTrackHow !== 'wav') {
        try { return { clip: await this.trackClip(file, idx, tracks) }; }
        catch (e) { if (!e.noClip) console.warn('[tfrog] track clip:', e.message); }
      }
      return { wav: await this.trackWav(file, idx, tracks && tracks[idx]) };
    }
    // which library file a track copy / WAV was made from (so the AE badge and "Sort imported items" know it)
    _trkReg() {
      if (!this._tr) {
        const j = readJson(path.join(this.dir, 'audio-tracks.json'), null);
        this._tr = j && j.m && typeof j.m === 'object' ? j : { v: 1, m: {} };
      }
      return this._tr;
    }
    _trkRegSet(out, src) {
      const reg = this._trkReg(), k = normKey(out);
      if (reg.m[k] === src) return;
      reg.m[k] = src;
      clearTimeout(this._trT);
      this._trT = setTimeout(() => this._trkFlush(), 1000);
    }
    _trkFlush() {
      clearTimeout(this._trT);
      this._trT = null;
      if (!this._tr) return;
      for (const k of Object.keys(this._tr.m)) if (!exists(k)) delete this._tr.m[k];
      try { writeJsonSync(path.join(this.dir, 'audio-tracks.json'), this._tr); } catch (e) { /* ignore */ }
    }
    trackSource(p) { return this._trkReg().m[normKey(p)] || null; }
    // the library asset of a file in the AE project – also for the copies / WAVs of a picked track
    assetForFile(p) {
      const a = this.get(normKey(p));
      if (a) return a;
      const src = this.trackSource(p);
      return src ? this.get(normKey(src)) || null : null;
    }
    // Settings › Thumbnails › Audio track copies: where they go, how big, open, delete
    trackDir() { return String(this.settings.trackPath || '').trim() || defaultTrackDir(); }
    defaultTrackDir() { return defaultTrackDir(); }
    async trackDirSize() {
      let n = 0, bytes = 0, names = [];
      try { names = await fsp.readdir(this.trackDir()); } catch (e) { return { n, bytes }; }
      for (const f of names) { try { const st = await fsp.stat(path.join(this.trackDir(), f)); if (st.isFile()) { n++; bytes += st.size; } } catch (e) { /* gone */ } }
      return { n, bytes };
    }
    openTrackDir() { const d = this.trackDir(); try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* ignore */ } this.openFolder(d); }
    // deletes every copy / WAV in the folder (After Effects projects that use them show them as missing)
    clearTrackDir() {
      const d = this.trackDir();
      let n = 0, bytes = 0, names = [];
      try { names = fs.readdirSync(d); } catch (e) { return { n, bytes }; }
      for (const f of names) {
        const p = path.join(d, f);
        try { const st = fs.statSync(p); if (!st.isFile()) continue; fs.unlinkSync(p); n++; bytes += st.size; } catch (e) { /* in use */ }
      }
      this._trkFlush();
      return { n, bytes };
    }

    _needsPreview(a) {
      if (a.type !== 'video' && a.type !== 'sequence') return false;
      if (a.side && a.side.video) return false;
      const e = this.entry(a);
      return !(e && e.preview !== undefined);
    }

    /* --- Library folder options --- */
    // the key of a library folder (normKey resolves the path – remembered, it's asked for every queued clip)
    _rk(rp) {
      const m = this._rkC || (this._rkC = new Map());
      let k = m.get(rp);
      if (k === undefined) { k = normKey(rp); m.set(rp, k); }
      return k;
    }
    rootOpt(rp) {
      const o = this.settings.rootOpts[this._rk(rp)] || {};
      return { scan: o.scan !== false, thumbs: o.thumbs === 'slow' || o.thumbs === 'later' ? o.thumbs : 'fast' };
    }
    // thumbnail mode of a library folder, asked once per folder for a whole pass over the queue
    _modes() { const m = new Map(); return rp => { let v = m.get(rp); if (v === undefined) { v = this.rootOpt(rp).thumbs; m.set(rp, v); } return v; }; }
    setRootOpt(rp, patch) {
      const k = normKey(rp);
      const before = this.rootOpt(rp);
      this.settings.rootOpts[k] = Object.assign({}, this.settings.rootOpts[k] || {}, patch);
      this.saveSettings();
      const now = this.rootOpt(rp);
      if (before.scan !== now.scan) return this.scanAll();
      if (before.thumbs !== now.thumbs) {
        if (now.thumbs === 'later') this.stopThumbs(rp, true); else { this.paused = false; this.queueAll(); }
      }
    }

    progress() {
      let t = 0, p = 0;
      for (const j of this.jobs.values()) { if (j.kind === 'thumb') t++; else p++; }
      const b = this.batch, secs = (Date.now() - b.t0) / 1000;
      const rate = b.done && secs > 2 ? b.done / secs : 0;
      return {
        thumbsLeft: t, previewsLeft: p, running: this.running, paused: this.paused,
        total: Math.max(b.total, b.done + t), done: b.done, rate, eta: rate ? t / rate : 0,
        slow: t > 0 && !this._fastQueued()
      };
    }
    _fastQueued() {
      if (this.hi.length) return true;
      const mode = this._modes();
      for (const j of this.lo) if (j.state === 'queued' && mode(j.a.root) === 'fast') return true;
      return false;
    }
    autoConcurrency() { return Math.max(2, Math.min(8, Math.floor((os.cpus() || []).length / 2) || 2)); }
    concurrency() { return Math.max(1, Math.min(8, parseInt(this.settings.concurrency, 10) || this.autoConcurrency())); }

    /* --- Queue --- */
    _enqueue(kind, a, hi) {
      const id = kind + '|' + a.key;
      let j = this.jobs.get(id);
      if (j) {
        if (hi && j.state === 'queued' && !j.hi) { j.hi = true; this.hi.push(j); }
        return;
      }
      if (kind === 'thumb') {
        if (!this.running && !this.jobs.size) this.batch = { total: 0, done: 0, t0: Date.now() };
        this.batch.total++;
      }
      j = { id, kind, a, state: 'queued', hi: !!hi, inLo: !hi };
      this.jobs.set(id, j);
      (hi ? this.hi : this.lo).push(j);
    }
    /* The cards the grid shows right now (those still waiting for a thumbnail), top left first. They come before
       everything else, and what was only asked for because it scrolled past goes back to where it was – so after
       scrolling through a big folder the thumbnails where you stopped come first, not last. */
    visible(list) {
      const want = new Set();
      for (const a of list) want.add('thumb|' + a.key);
      let ch = false;
      for (let i = this.hi.length - 1; i >= 0; i--) {
        const j = this.hi[i];
        if (j.state !== 'queued') { this.hi.splice(i, 1); continue; }
        if (!j.vis || want.has(j.id)) continue;
        this.hi.splice(i, 1);
        j.hi = false; j.vis = false; ch = true;
        if (j.inLo) continue;                       // waits in the background queue again
        j.state = 'cancelled';
        if (this.jobs.get(j.id) === j) this.jobs.delete(j.id);
        if (j.kind === 'thumb') this.batch.total = Math.max(this.batch.done, this.batch.total - 1);
      }
      // the newest request is done first (see _next): the last card goes in first, the first card last
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i], id = 'thumb|' + a.key, was = this.jobs.get(id);
        if ((was && was.hi) || !this._needsThumb(a)) continue;
        this._enqueue('thumb', a, true);
        const j = this.jobs.get(id);
        if (j && j.hi && j.state === 'queued') { j.vis = true; ch = true; }
      }
      if (ch) { this._progress(); this._pump(); }
    }
    // asked for by hand or visible cards first (the newest request first), then folders set to "fast", then (one at
    // a time) folders set to "slow"
    _next() {
      while (this.hi.length) { const j = this.hi.pop(); if (j.state === 'queued') return j; }
      if (this.paused) return null;
      let slowRunning = 0;
      for (const j of this.jobs.values()) if (j.state === 'running' && j.slow) { slowRunning++; break; }
      const modeOf = this._modes();
      for (let i = 0; i < this.lo.length; i++) {
        const j = this.lo[i];
        if (j.state !== 'queued') { this.lo.splice(i--, 1); continue; }
        const mode = modeOf(j.a.root);
        if (mode === 'later') continue;
        if (mode === 'slow') { if (slowRunning) continue; j.slow = true; }
        this.lo.splice(i, 1);
        return j;
      }
      return null;
    }
    _pump() {
      const conc = this.concurrency();
      while (this.running < conc) {
        const job = this._next();
        if (!job) break;
        job.state = 'running';
        this.running++;
        const group = this._batchWith(job);
        let p;
        if (group.length > 1) p = this._runThumbBatch(group.map(j => j.a), job.slow);
        else p = job.kind === 'thumb' ? this._runThumb(job.a, job.slow) : this._runPreview(job.a, job.slow);
        p.catch(e => this.emit('error', e)).then(() => {
          this.running--;
          for (const j of group) {
            j.state = 'done';
            if (this.jobs.get(j.id) === j) this.jobs.delete(j.id);
            if (j.kind === 'thumb') this.batch.done++;
          }
          this._progress();
          this._pump();
        });
      }
      if (!this.running && !this.hi.length && !this._queuedLo()) {
        if (this.ff && this.settings.bgPreviews && this.settings.hoverMode === 'video' && !this._bgDone && !this.paused) {
          this._bgDone = true;
          let n = 0;
          for (const a of this.assets) if (this._needsPreview(a) && this.rootOpt(a.root).thumbs !== 'later') { this._enqueue('preview', a, false); n++; }
          if (n) { this._progress(); this._pump(); return; }
        }
        this.emit('idle');
      }
    }
    // what goes together into one ffmpeg run: 'v' short clips (or clips not probed yet), 'i' pictures, '' alone
    _batchKind(a) {
      if (a.type === 'video') { const m = this.meta(a); return !m || (m.dur > 0 && m.dur <= 60) ? 'v' : ''; }
      if (a.type === 'image' && IMG_BATCH.has(a.ext) && !this._canvasOk(a)) return 'i';
      return '';
    }
    _batchWith(job) {
      const group = [job];
      const kind = job.kind === 'thumb' && this.settings.batchThumbs !== false ? this._batchKind(job.a) : '';
      if (!kind) return group;
      if (job.hi) {
        /* Cards on screen. A few of them: one ffmpeg each, side by side – the first picture is there sooner.
           More than there are free runs: they share runs, so the whole screen is done sooner. */
        let q = 0;
        for (const j of this.hi) if (j.state === 'queued' && j.kind === 'thumb') q++;
        const free = Math.max(1, this.concurrency() - this.running + 1);     // this job's run counts as free
        const size = Math.min(BATCH, Math.ceil((q + 1) / free));
        for (let i = this.hi.length - 1; i >= 0 && group.length < size; i--) {
          const j = this.hi[i];
          if (j.state !== 'queued') { this.hi.splice(i, 1); continue; }
          if (j.kind !== 'thumb' || this._batchKind(j.a) !== kind) continue;
          j.state = 'running';
          group.push(j);
          this.hi.splice(i, 1);
        }
        return group;
      }
      const modeOf = this._modes(), mode = modeOf(job.a.root);
      for (let i = 0; i < this.lo.length && group.length < BATCH; i++) {
        const j = this.lo[i];
        if (j.state !== 'queued' || j.kind !== 'thumb' || modeOf(j.a.root) !== mode || this._batchKind(j.a) !== kind) continue;
        j.state = 'running';
        j.slow = job.slow;
        group.push(j);
        this.lo.splice(i--, 1);
      }
      return group;
    }
    /* PNG, JPG and BMP: the panel scales them itself (app.js sets imageThumb: path, size -> { data, w, h, alpha,
       png }) – no ffmpeg start per picture. Not available (plain Node, tests) or too big: ffmpeg as before. */
    _canvasOk(a) {
      return !!this.imageThumb && a.type === 'image' && CANVAS_IMG.has(a.ext) && a.size > 0 && a.size <= CANVAS_MAX && !(this._noCanvas && this._noCanvas.has(a.key));
    }
    async _canvasThumb(a, c) {
      const size = this.thumbSize();
      let r = null;
      try { r = await this.imageThumb(a.path, size); } catch (e) { r = null; }
      if (!r || !r.data || !(r.w > 0) || !(r.h > 0)) { (this._noCanvas || (this._noCanvas = new Set())).add(a.key); return null; }
      const ext = r.png ? '.png' : r.ext === '.webp' ? '.webp' : '.jpg', rel = 'thumbs/' + a.ck + ext;
      await fsp.mkdir(path.join(c.dir, 'thumbs'), { recursive: true });
      unlinkThumbs(c.dir, a.ck, ext);
      await fsp.writeFile(path.join(c.dir, rel), Buffer.from(r.data));
      return { meta: { codec: a.ext === 'jpg' || a.ext === 'jpeg' ? 'mjpeg' : a.ext, w: r.w, h: r.h, alpha: !!r.alpha, tracks: [] }, thumb: rel, tsz: size, tv: Date.now() };
    }
    async _runImageBatch(list, slow) {
      const prio = slow ? PRIO_SLOW : PRIO_FAST;
      const items = list.map(a => { const c = this.cacheFor(a.root); return { a, c, dir: c.dir, cur: c.get(a) || {}, meta: null, fresh: false }; });
      const need = items.filter(x => !x.cur.meta);
      if (need.length) {
        const metas = await probeMany(this.ff.path, need.map(x => x.a), prio);
        need.forEach((x, i) => { x.meta = metas[i]; x.fresh = !!metas[i]; if (x.meta) delete x.meta.dur; });
      }
      items.forEach(x => { if (!x.meta) x.meta = x.cur.meta || null; });
      const ok = [], rest = [];
      for (const x of items) {
        if (!x.meta || !x.meta.w) { rest.push(x); continue; }
        x.need = this._needs(x.a, x.meta);
        if (x.need.thumb) { ok.push(x); continue; }
        if (x.fresh && this.caches.has(x.a.root)) { x.c.patch(x.a, { meta: x.meta }); this.emit('thumb', x.a); }
      }
      if (ok.length) {
        const size = this.thumbSize();
        const r = await genImageBatch(this.ff.path, ok, size, { prio });
        ok.forEach((x, i) => {
          if (!r[i]) { rest.push(x); return; }
          if (!this.caches.has(x.a.root)) return;
          const f = { tv: Date.now(), thumb: r[i], tsz: size };
          if (x.fresh) f.meta = x.meta;
          x.c.patch(x.a, f);
          this.emit('thumb', x.a);
        });
      }
      // what the run couldn't do (a broken file …): one by one as before
      for (const x of rest) {
        if (x.fresh && x.meta && this.caches.has(x.a.root)) x.c.patch(x.a, { meta: x.meta });
        await this._runThumb(x.a, slow);
      }
    }
    async _runThumbBatch(list, slow) {
      if (!this.ff) return;
      if (list[0].type === 'image') return this._runImageBatch(list, slow);
      const prio = slow ? PRIO_SLOW : PRIO_FAST;
      const items = list.map(a => { const c = this.cacheFor(a.root); return { a, c, dir: c.dir, cur: c.get(a) || {}, meta: null, fresh: false }; });
      const need = items.filter(x => !x.cur.meta);
      if (need.length) {
        const metas = await probeMany(this.ff.path, need.map(x => x.a), prio);
        need.forEach((x, i) => { x.meta = metas[i]; x.fresh = !!metas[i]; });
      }
      items.forEach(x => { if (!x.meta) x.meta = x.cur.meta || null; });
      const ok = [], rest = [];
      for (const x of items) {
        if (!x.meta || !x.meta.w || !(x.meta.dur > 0) || x.meta.dur > 60) { rest.push(x); continue; }
        x.need = this._needs(x.a, x.meta);
        if (x.need.thumb || x.need.strip) { ok.push(x); continue; }
        // nothing to make (own thumbnail next to the clip + played directly on hover): just remember the probe
        if (x.fresh && this.caches.has(x.a.root)) { x.c.patch(x.a, { meta: x.meta }); this.emit('thumb', x.a); }
      }
      if (ok.length) {
        const size = this.thumbSize(), stripW = this.stripWidth();
        const hw = !this._hwOff && ok.every(x => wantHw(this.settings.gpuDecode, x.a, x.meta));
        let r = await genThumbBatch(this.ff.path, ok, size, stripW, { prio, hw });
        if (hw && r.items.some(x => !x)) {
          this._hwFail = (this._hwFail || 0) + 1;
          if (this._hwFail >= 4 && !this._hwOk) this._hwOff = true;
          r = await genThumbBatch(this.ff.path, ok, size, stripW, { prio, hw: false });
        } else if (hw) this._hwOk = (this._hwOk || 0) + 1;
        ok.forEach((x, i) => {
          const g = r.items[i];
          if (!g) { rest.push(x); return; }
          if (!this.caches.has(x.a.root)) return;
          const f = { tv: Date.now() };
          if (x.need.thumb) { f.thumb = g.thumb; f.tsz = size; }
          if (x.need.strip) { f.strip = g.strip; f.sn = g.sn; if (g.lum) f.lum = Object.assign({ v: f.tv }, g.lum); }
          if (x.fresh) f.meta = x.meta;
          x.c.patch(x.a, f);
          this.emit('thumb', x.a);
        });
      }
      // anything the batch couldn't do (broken file, long clip, no video stream …): one by one as before
      for (const x of rest) {
        if (x.fresh && this.caches.has(x.a.root)) x.c.patch(x.a, { meta: x.meta }); // no second probe
        await this._runThumb(x.a, slow);
      }
    }
    _queuedLo() {
      if (this.paused) return false;
      const mode = this._modes();
      for (const j of this.lo) if (j.state === 'queued' && mode(j.a.root) !== 'later') return true;
      return false;
    }
    _progress() {
      // at most 5 updates per second – 7000 finished jobs shouldn't redraw the panel 7000 times
      if (this._pT) return;
      this._pT = setTimeout(() => { this._pT = null; this.emit('progress', this.progress()); }, 200);
    }
    queueAll() {
      this._bgDone = false;
      const mode = this._modes();
      for (const a of this.assets) if (mode(a.root) !== 'later' && this._needsThumb(a)) this._enqueue('thumb', a, false);
      this._progress();
      this._pump();
    }
    // thumbnails for one folder (or all) now – also for folders set to "later"
    startThumbs(rp, mode) {
      if (rp && mode) this.settings.rootOpts[normKey(rp)] = Object.assign({}, this.settings.rootOpts[normKey(rp)] || {}, { thumbs: mode });
      else if (!rp && mode) this.settings.roots.forEach(r => { this.settings.rootOpts[normKey(r)] = Object.assign({}, this.settings.rootOpts[normKey(r)] || {}, { thumbs: mode }); });
      this.saveSettings();
      this.paused = false;
      this.queueAll();
    }
    pause() { this.paused = true; this._progress(); }
    resume() { this.paused = false; this.queueAll(); }
    // stop the background work (running jobs finish); the folders stay on "later" until started again
    stopThumbs(rp, keepMode) {
      const k = rp ? normKey(rp) : null;
      for (const j of this.lo) {
        if (j.state !== 'queued' || (k && normKey(j.a.root) !== k)) continue;
        j.state = 'cancelled';
        this.jobs.delete(j.id);
      }
      this.lo = this.lo.filter(j => j.state === 'queued');
      if (!keepMode) (rp ? [rp] : this.settings.roots).forEach(r => {
        this.settings.rootOpts[normKey(r)] = Object.assign({}, this.settings.rootOpts[normKey(r)] || {}, { thumbs: 'later' });
      });
      this.saveSettings();
      this.batch = { total: this.batch.done + this.jobs.size, done: this.batch.done, t0: this.batch.t0 };
      this._progress();
    }
    // missing thumbnails of all library folders in one pass
    thumbsMissingAll() {
      const m = new Map();
      for (const a of this.assets) if (this._needsThumb(a)) m.set(a.root, (m.get(a.root) || 0) + 1);
      return m;
    }
    thumbsMissing(rp) {
      let n = 0;
      for (const a of this.assets) if ((!rp || a.root === rp) && this._needsThumb(a)) n++;
      return n;
    }
    prioritize(a) { if (this._needsThumb(a)) { this._enqueue('thumb', a, true); this._pump(); } }
    requestPreview(a) { if (this.ff && this._needsPreview(a)) { this._enqueue('preview', a, true); this._pump(); } }
    regenerate(a) {
      const c = this.caches.get(a.root);
      if (c) c.invalidate(a);
      this._enqueue('thumb', a, true);
      if ((a.type === 'video' || a.type === 'sequence') && this.settings.hoverMode === 'video') this._enqueue('preview', a, true);
      this._pump();
    }

    async _runThumb(a, slow) {
      if (!this.ff) return;
      const c = this.cacheFor(a.root);
      const cur = c.get(a) || {};
      const f = {};
      const prio = slow ? PRIO_SLOW : PRIO_FAST;
      let need = { thumb: true, strip: true };
      if (this._canvasOk(a) && this._needs(a, cur.meta).thumb) {
        let r = null;
        try { r = await this._canvasThumb(a, c); } catch (e) { r = null; }
        if (r) {
          if (!this.caches.has(a.root)) return;
          c.patch(a, r);
          this.emit('thumb', a);
          return;
        }
      }
      try {
        if (this.isExr(a)) await exrInfoA(a.type === 'sequence' ? a.seq.mid : a.path);   // header read without blocking
        if (!cur.meta && this.thumbable(a)) f.meta = await probe(this.ff.path, a, prio);
        if (this.thumbable(a)) {
          const size = this.thumbSize(), meta = f.meta || cur.meta || {};
          need = this._needs(a, meta);
          if (need.thumb || need.strip) {
            const o = { prio, hw: !this._hwOff && wantHw(this.settings.gpuDecode, a, meta), thumb: need.thumb, strip: need.strip };
            // the asset as it is now (its folder settings may have changed while it waited in the queue)
            if (this.isExr(a)) { o.layer = this.exrLayerOf(this.get(a.key) || a); f.xl = o.layer || ''; f.xr = 2; }
            let r;
            try { r = await genThumb(this.ff.path, a, meta, c.dir, a.ck, size, this.stripWidth(), o); }
            catch (e) {
              if (!e.hw) throw e;
              // GPU decoding failed for this file -> CPU; after a few failures without any success: CPU only
              this._hwFail = (this._hwFail || 0) + 1;
              if (this._hwFail >= 4 && !this._hwOk) this._hwOff = true;
              r = await genThumb(this.ff.path, a, meta, c.dir, a.ck, size, this.stripWidth(), Object.assign({}, o, { hw: false }));
            }
            if (r.hw) this._hwOk = (this._hwOk || 0) + 1;
            if (need.thumb) { f.thumb = r.thumb; f.tsz = size; }
            if (need.strip) { f.strip = r.strip; f.sn = r.sn; }
            f.tv = Date.now();
            if (need.strip && r.lum) f.lum = Object.assign({ v: f.tv }, r.lum);
          }
        }
      } catch (err) {
        if (need.thumb) f.thumb = null; else f.strip = null; // don't try again on every scan
        f.err = String(err && err.message || err).slice(0, 300);
      }
      if (!this.caches.has(a.root)) return; // folder was removed meanwhile
      c.patch(a, f);
      this.emit('thumb', a);
      // the wanted EXR layer changed while this one was being made: once more
      if (f.xl !== undefined && f.thumb) { const now = this.get(a.key); if (now && (this.exrLayerOf(now) || '') !== f.xl) this.regenerate(now); }
    }
    async _runPreview(a, slow) {
      if (!this.ff) return;
      const c = this.cacheFor(a.root);
      const cur = c.get(a) || {};
      if (cur.preview !== undefined) { this.emit('preview', a); return; }
      const f = {};
      const prio = slow ? PRIO_SLOW : PRIO_FAST;
      try {
        const meta = cur.meta || (f.meta = await probe(this.ff.path, a, prio));
        f.preview = await genPreview(this.ff.path, this.vp9, a, meta, c.dir, a.ck, prio, this.isExr(a) ? this.exrLayerOf(a) : null);
        f.pv = Date.now();
      } catch (err) {
        f.preview = null;
        f.perr = String(err && err.message || err).slice(0, 300);
      }
      if (!this.caches.has(a.root)) return;
      c.patch(a, f);
      this.emit('preview', a);
    }

    /* --- Scan --- */
    /* only: [library folder paths] – read just those again (the watcher: one folder changed); nothing = all.
       dirs: Map(library folder -> [rel, …]) – only these folders inside it changed: the rest is taken over from the
       last scan (see scanRoot). After it, lastScan says what it was: { partial, changed, moved }. */
    async scanAll(only, dirs) {
      const want = only && only.length ? new Set(only) : null;
      if (this.scanning) {
        if (!want) this._againAll = true;
        else {
          // library folder -> the folders that changed in it (null: read all of it)
          const m = this._againSet || (this._againSet = new Map());
          want.forEach(r => {
            const d = dirs && dirs.get(r), cur = m.get(r);
            if (!d || cur === null) m.set(r, null);
            else { const set = cur || new Set(); d.forEach(x => set.add(x)); m.set(r, set); }
          });
        }
        return;
      }
      this.scanning = true;
      let changed;
      try { changed = await this._scanRead(want, dirs); }
      catch (e) {
        // whatever went wrong while reading: the next scan must be able to start. (The flag used to stay set –
        // then nothing was read again until the panel was reloaded: F5 and the watchers did nothing.)
        this.scanning = false;
        this.emit('scan-failed', e);
        throw e;
      }
      this.scanning = false;
      if (!want) this._wFail = null;   // a full scan: folders whose watcher kept failing are watched again
      this.setupWatchers();
      if (changed) this.queueAll();
      this.emit('scan', this);
      if (this._againAll || this._againSet) {
        const all = this._againAll, set = this._againSet;
        this._againAll = false; this._againSet = null;
        if (all) return this.scanAll();
        const dm = new Map();
        set.forEach((v, k) => { if (v) dm.set(k, Array.from(v)); });
        return this.scanAll(Array.from(set.keys()), dm);
      }
      this._retryLater();
      this._probeTracksLater();
    }
    // the reading part of scanAll: this.roots / assets / lastScan as the folders are now -> changed (see lastScan)
    async _scanRead(want, dirs) {
      this.emit('scan-start');
      const old = new Map(this.roots.map(r => [r.path, r]));
      const todo = this.settings.roots.filter(rp => !want || want.has(rp) || !old.has(rp));
      // thumbnails of older versions (inside the library folders) move into the central thumbnail folder
      const base = this.cacheBase();
      if (base) {
        for (const rp of todo) {
          if (this.caches.has(rp)) continue;
          const from = this._inLibCache(rp), to = this.cacheDirFor(rp, base);
          if (exists(to) || !hasCacheIndex(from)) continue;
          this.emit('scan-start', 'Moving thumbnails of ' + path.basename(rp) + ' …');
          try { await this._moveCacheDir(from, to, false); } catch (e) { this.emit('error', e); }
        }
      }
      const scanned = new Map();
      const moved = [];   // clips that lie somewhere else in their library folder now: { from, to }
      const left = [];    // per folder read: what is gone and what is new (for files that went to another library folder)
      await Promise.all(todo.map(async rp => {
        const r = { path: rp, name: path.basename(String(rp).replace(/[\\/]+$/, '')) || rp, tree: null, assets: [], error: null, partial: [] };
        const o = old.get(rp);
        try {
          const dl = dirs && dirs.get(rp);
          const reuse = dl && o && o.tree && !o.error && !o.snap && !o.emptied ? { tree: o.tree, dirs: Array.from(dl) } : null;
          const res = await scanRoot(rp, { noSub: !this.rootOpt(rp).scan, pairThumbs: this.settings.pairThumbs !== false, reuse });
          r.tree = res.tree;
          r.tree.name = r.name;
          r.assets = res.assets;
          r.partial = res.partial || [];
          const c = this.cacheFor(rp);
          // A library folder that can be read but is completely empty all of a sudden (a drive that is mounted
          // before its content is there, a share that lost its files): its thumbnails, AI vectors and the places
          // of its clips stay. They only go when the folder is removed from the library.
          if (!r.assets.length && !r.tree.children.length && !r.partial.length && Object.keys(c.items).length) { r.partial = ['']; r.emptied = true; }
          // the watcher woke us, but what is there is what was there: the folder stays as it is shown
          if (reuse && !r.emptied && sameScan(o, r)) { scanned.set(rp, o); return; }
          // the panel opened with the last scan, and nothing changed since: that one stays (no second drawing)
          if (!r.emptied && sameAsSnap(o, r)) { o.snap = false; c.sync(o.assets, o.partial); scanned.set(rp, o); return; }
          // moved or renamed in Explorer: the clips keep their thumbnails, hover strips and AI vectors
          if (o && o.tree && !o.error && !r.emptied) {
            const m = findMoved(o.assets, r.assets, r.partial);
            if (m.pairs.length) {
              try { if (await c.adopt(m.pairs)) this._aiMoved(rp, m.pairs); } catch (e) { /* made again */ }
              for (const x of m.pairs) moved.push(x);
            }
            left.push(m);
          }
          c.sync(r.assets, r.partial);
          if (!r.emptied) this._snapLater(rp, r);
        } catch (e) {
          r.error = e.message;
          if (o && o.error === r.error) { scanned.set(rp, o); return; }   // still not there
        }
        scanned.set(rp, r);
      }));
      // a folder removed meanwhile is not brought back
      const roots = this.settings.roots.map(rp => scanned.get(rp) || old.get(rp)).filter(Boolean);
      const same = roots.length === this.roots.length && roots.every((r, i) => r === this.roots[i]);
      const changed = !want || !same;
      this.lastScan = { partial: !!want, changed, same, moved: moved.length };
      if (changed) {
        this.roots = roots;
        this.assets = [];
        roots.forEach(r => { for (const a of r.assets) this.assets.push(a); });
        this.map = new Map(this.assets.map(a => [a.key, a]));
        // what the panel knows about a clip (tags, rating, favorite, My folders …) goes with it
        this.lastScan.moved = this._metaMoved(moved, left);
        this._prunePlaced(Array.from(scanned.values()));
        this._applyPlaced();
        // queued jobs of files that are gone
        for (const [id, j] of this.jobs) if (j.state === 'queued' && !this.map.has(j.a.key)) { j.state = 'cancelled'; this.jobs.delete(id); }
      }
      return changed;
    }

    /* --- The last scan of a library folder, saved next to its thumbnails (scan.json) --- */
    // written a few seconds after a scan, in the background; a newer scan of the folder replaces the waiting one
    _snapLater(rp, r) {
      const m = this._snapT || (this._snapT = new Map());
      clearTimeout(m.get(rp));
      m.set(rp, setTimeout(() => {
        m.delete(rp);
        const c = this.caches.get(rp);
        if (!c || c.dead || this.roots.indexOf(r) < 0) return;   // removed, or read again meanwhile
        let txt;
        try { txt = JSON.stringify(snapOf(r)); } catch (e) { return; }
        const f = path.join(c.dir, SNAP_FILE), tmp = f + '.tmp';
        const w = fsp.writeFile(tmp, txt, 'utf8').then(() => fsp.rename(tmp, f)).catch(() => fsp.unlink(tmp).catch(() => {}));
        const set = this._snapW || (this._snapW = new Set());
        set.add(w);
        w.then(() => set.delete(w));
      }, 5000));
    }
    // nothing of it may be on its way while the thumbnail folders are moved
    async _snapSettle() {
      if (this._snapT) { this._snapT.forEach(t => clearTimeout(t)); this._snapT.clear(); }
      await Promise.all(Array.from(this._snapW || []));
    }
    /* When the panel opens: show the library as the last scan left it – at once, before a single folder is read.
       The scan that follows (scanAll) replaces it. -> true when there was something to show */
    async loadSnapshots() {
      if (this.roots.length || this.scanning) return false;
      const base = this.cacheBase();
      const got = await Promise.all(this.settings.roots.map(async rp => {
        try {
          const dir = this.cacheDirFor(rp, base);
          // the thumbnail index is read from disk at the same time (not one after the other, and the panel doesn't wait)
          const idx = (async () => {
            for (const f of [CACHE_FILE, CACHE_FILE_OLD]) { try { return { dir, j: JSON.parse((await fsp.readFile(path.join(dir, f), 'utf8')).replace(/^\uFEFF/, '')) }; } catch (e) { /* next */ } }
            return null;
          })();
          const [txt, pre] = await Promise.all([fsp.readFile(path.join(dir, SNAP_FILE), 'utf8'), idx]);
          const res = snapRestore(rp, JSON.parse(txt));
          if (!res) return null;
          return { path: rp, name: path.basename(String(rp).replace(/[\\/]+$/, '')) || rp, tree: res.tree, assets: res.assets, error: null, partial: res.partial, snap: true, pre };
        } catch (e) { return null; }
      }));
      if (this.roots.length || this.scanning) return false;      // a scan started meanwhile: it is the newer one
      const roots = got.filter(Boolean);
      if (!roots.length) return false;
      for (const r of roots) {
        r.tree.name = r.name;
        try { this.cacheFor(r.path, r.pre); } catch (e) { /* no thumbnails until the scan */ }
        delete r.pre;
      }
      this.roots = roots;
      this.assets = [];
      roots.forEach(r => { for (const a of r.assets) this.assets.push(a); });
      this._applyPlaced();
      this.map = new Map(this.assets.map(a => [a.key, a]));
      this.emit('scan', this);
      return true;
    }

    /* Library folders that can't be reached (a network drive that isn't there yet, an external disk): looked at
       again by themselves – after 30 s, then less and less often (5 min at most) – and read as soon as they are
       back. Only one cheap look per folder, nothing is scanned while they are gone. */
    _retryLater(now) {
      if (this._rT && !now) return;                // already waiting (scans in between don't start the wait anew)
      clearTimeout(this._rT);
      this._rT = null;
      if (!this.roots.some(r => r.error)) { this._rN = 0; return; }
      const wait = now ? 0 : Math.min(300000, 30000 * Math.pow(2, Math.min(4, this._rN || 0)));
      this._rT = setTimeout(async () => {
        this._rT = null;
        if (this._rBusy) return;
        const bad = this.roots.filter(r => r.error).map(r => r.path);
        if (!bad.length) { this._rN = 0; return; }
        this._rBusy = true;
        const back = [];
        try {
          for (const rp of bad) {
            try { if ((await fsp.stat(rp)).isDirectory()) back.push(rp); } catch (e) { /* still gone */ }
          }
        } finally { this._rBusy = false; }
        this._rN = (this._rN || 0) + 1;
        const still = back.filter(rp => this.settings.roots.indexOf(rp) >= 0);
        if (still.length) { this._rN = 0; this.scanAll(still); } else this._retryLater();
      }, wait);
    }
    // the panel got the focus: look for folders that were not reachable right away (at most every 20 s)
    retryUnreachable() {
      if (this.scanning || this._rBusy || !this.roots.some(r => r.error)) return;
      if (Date.now() - (this._rAt || 0) < 20000) return;
      this._rAt = Date.now();
      this._retryLater(true);
    }

    // one watcher per library folder; a change there reads that folder again (not the whole library)
    setupWatchers() {
      const off = this._wFail || new Map();
      const live = this.settings.watch ? this.roots.filter(r => !r.error && !(off.get(r.path) >= 3)).map(r => r.path) : [];
      const key = live.join('\n');
      if (key === this._watchKey && this.watchers.length === live.length) return;
      this._watchKey = key;
      this.watchers.forEach(w => { try { w.close(); } catch (e) { /* ignore */ } });
      this.watchers = [];
      for (const rp of live) {
        try {
          const w = fs.watch(rp, { recursive: true }, (ev, fn) => {
            let f = null;
            if (fn) {
              f = String(fn).replace(/\\/g, '/');
              if (f.indexOf(CACHE_DIR) === 0 || f.indexOf('/' + CACHE_DIR) >= 0 || f.indexOf(OLD_CACHE_DIR) >= 0 || TEMP_FILE.test(f)) return;
            }
            /* Which folders changed: the file's folder – and the name itself, which may be a folder. Only those are
               read again (scanRoot). No name, or changes all over the place: the whole library folder. */
            const m = this._wRoots || (this._wRoots = new Map());
            let set = m.get(rp);
            if (set === undefined) { set = new Set(); m.set(rp, set); }
            if (set) {
              if (f === null) m.set(rp, null);
              else { set.add(f); set.add(f.indexOf('/') >= 0 ? f.slice(0, f.lastIndexOf('/')) : ''); if (set.size > 400) m.set(rp, null); }
            }
            clearTimeout(this._wT);
            this._wT = setTimeout(() => {
              const got = this._wRoots || new Map();
              this._wRoots = null;
              const list = Array.from(got.keys()), dm = new Map();
              got.forEach((v, k) => { if (v) dm.set(k, Array.from(v)); });
              this.emit('changed', list);
              this.scanAll(list, dm);
            }, 1200);
          });
          // A watcher that fails (the drive was gone for a moment) is dead – Node closes it. Read the folder
          // again shortly after and watch it anew; a folder whose watcher keeps failing is left alone until the
          // next full scan (F5).
          w.on('error', () => {
            const m = this._wFail || (this._wFail = new Map());
            m.set(rp, (m.get(rp) || 0) + 1);
            try { w.close(); } catch (e) { /* ignore */ }
            this._watchKey = null;
            (this._wBad = this._wBad || new Set()).add(rp);
            clearTimeout(this._wE);
            this._wE = setTimeout(() => {
              const list = Array.from(this._wBad || []).filter(p => this.settings.roots.indexOf(p) >= 0);
              this._wBad = null;
              if (list.length) this.scanAll(list);
            }, 3000);
          });
          this.watchers.push(w);
        } catch (e) { /* recursive watch not available */ }
      }
    }

    get(key) { return this.map.get(key); }

    /* --- Tags, rating, color label (per file, in "library-tags.json" next to the settings) --- */
    _metaStore() {
      if (!this._ms) {
        // library-tags.json (1.18: keys inside the library folders); before that library-meta.json (full paths),
        // which is read once and then stays as it is
        const t = this._readStore(TAGS_FILE);
        if (t && t.v === 2 && Array.isArray(t.roots) && t.items && typeof t.items === 'object') {
          const c = keyCodec(t.roots), items = {};
          Object.keys(t.items).forEach(k => { const key = c.dec(k), x = t.items[k]; if (key && x && typeof x === 'object') items[key] = x; });
          this._ms = { v: 1, items };
        } else {
          const j = readJson(path.join(this.dir, OLD_TAGS_FILE), null);
          this._ms = { v: 1, items: j && typeof j === 'object' && j.items && typeof j.items === 'object' ? j.items : {} };
          if (Object.keys(this._ms.items).length) { clearTimeout(this._mT); this._mT = setTimeout(() => this.flushMeta(), 400); }
        }
        // 1.15: colors are AE's labels (numbers) – the 7 old colors move to the closest label once
        // 1.1.2: AI tags are gone – the ones a clip got (x.a) are removed
        let changed = false;
        Object.keys(this._ms.items).forEach(k => {
          const x = this._ms.items[k];
          if (x && x.a !== undefined) { delete x.a; changed = true; if (!Object.keys(x).length) { delete this._ms.items[k]; return; } }
          if (x && x.c !== undefined && typeof x.c !== 'number') { const n = labelId(x.c); if (n) x.c = n; else delete x.c; changed = true; if (!Object.keys(x).length) delete this._ms.items[k]; }
        });
        if (changed) { clearTimeout(this._mT); this._mT = setTimeout(() => this.flushMeta(), 400); }
      }
      return this._ms;
    }
    info(a) {
      const x = this._metaStore().items[a.key];
      return { tags: (x && x.t) || [], rating: (x && x.r) || 0, label: labelId(x && x.c), io: x && Array.isArray(x.io) && x.io.length === 2 ? x.io : null, hidden: !!(x && x.h) };
    }
    // hidden clips: not shown in the panel (the file stays where it is) – kept with the clip like its tags
    isHidden(a) { const x = a && this._metaStore().items[a.key]; return !!(x && x.h); }
    hiddenCount() {
      const items = this._metaStore().items;
      let n = 0;
      for (const a of this.assets) { const x = items[a.key]; if (x && x.h) n++; }
      return n;
    }
    // patch: { rating } | { label } | { addTags: [...] } | { removeTags: [...] } | { io: [in, out] seconds, or null } | { hidden }
    setInfo(list, patch) {
      const items = this._metaStore().items;
      for (const a of list) {
        this._infoTouch(a.key);
        const x = Object.assign({}, items[a.key] || {});
        if (patch.rating !== undefined) { if (patch.rating) x.r = patch.rating; else delete x.r; }
        if (patch.label !== undefined) { const n = labelId(patch.label); if (n) x.c = n; else delete x.c; }
        if (patch.addTags || patch.removeTags) {
          const rm = (patch.removeTags || []).map(g => String(g).trim().toLowerCase());
          const t = (x.t || []).filter(g => rm.indexOf(g.toLowerCase()) < 0);
          (patch.addTags || []).forEach(g => { g = String(g).trim(); if (g && !t.some(y => y.toLowerCase() === g.toLowerCase())) t.push(g); });
          if (t.length) x.t = t; else delete x.t;
        }
        if (patch.io !== undefined) {
          const io = patch.io, a0 = io && Math.max(0, +io[0] || 0), b0 = io && +io[1];
          if (io && b0 > a0) x.io = [Math.round(a0 * 1000) / 1000, Math.round(b0 * 1000) / 1000]; else delete x.io;
        }
        if (patch.hidden !== undefined) { if (patch.hidden) x.h = 1; else delete x.h; }
        if (Object.keys(x).length) items[a.key] = x; else delete items[a.key];
      }
      if (patch.hidden !== undefined) this.hiddenV = (this.hiddenV || 0) + 1;
      this._tagCache = null;
      clearTimeout(this._mT);
      this._mT = setTimeout(() => this.flushMeta(), 400);
      this.emit('info', list);
    }
    /* --- Undo / Redo – only what changed. A step holds what the changed things were BEFORE: per clip the part of
       its info that Undo covers (tags, rating, label, In/Out, hidden – as text), per list of the settings its text.
       Not a copy of everything: before, every step wrote out the info of every clip in the library and all lists.
         undoStart({ keys, names })  once – keys: the lists of the settings that are part of it, names: what to call them
         undoCommit()                closes a step -> the step, or null when nothing changed since the last one
         undoBack(redo)              takes the last step back (or does it again) -> { what, keys, clips } or null
       What is put back is only what a step changed – what happened to other clips since stays as it is. --- */
    undoStart(o) {
      this._uKeys = ((o && o.keys) || []).slice();
      this._uNames = (o && o.names) || {};
      this._uLast = {};
      this._uKeys.forEach(k => { this._uLast[k] = this._uText(k); });
      this._uJournal = new Map();
      this.undoPast = [];
      this.undoFuture = [];
    }
    // a list of the settings as text ('' = not there) – a character's last search result is no step of its own
    _uText(k) {
      let v = this.settings[k];
      if (k === 'chars' && Array.isArray(v)) v = v.map(c => { if (!c || !c.last) return c; const x = Object.assign({}, c); delete x.last; return x; });
      return v === undefined ? '' : JSON.stringify(v);
    }
    // called before a clip's info changes: what Undo would put back (the first time in a step counts)
    _infoTouch(key) {
      const j = this._uJournal;
      if (!j || this._uBusy || j.has(key)) return;
      j.set(key, infoPart(this._metaStore().items[key]));
    }
    undoCommit() {
      if (!this._uKeys || this._uBusy) return null;
      const st = { s: {}, i: [], what: '' }, nowI = [];
      this._uKeys.forEach(k => { const t = this._uText(k); if (t !== this._uLast[k]) { st.s[k] = this._uLast[k]; this._uLast[k] = t; } });
      const items = this._metaStore().items;
      this._uJournal.forEach((before, key) => { const after = infoPart(items[key]); if (after !== before) { st.i.push([key, before]); nowI.push([key, after]); } });
      this._uJournal = new Map();
      if (!Object.keys(st.s).length && !st.i.length) return null;
      st.what = undoWhat(st, nowI, this._uNames);
      this.undoPast.push(st);
      this.undoFuture = [];
      // at most 40 steps and ~30 M characters of them
      let size = 0;
      for (let i = this.undoPast.length - 1; i >= 0; i--) {
        size += undoSize(this.undoPast[i]);
        if (i < this.undoPast.length - 40 || size > 3e7) { this.undoPast.splice(0, i + 1); break; }
      }
      return st;
    }
    undoBack(redo) {
      if (!this._uKeys) return null;
      const from = redo ? this.undoFuture : this.undoPast, to = redo ? this.undoPast : this.undoFuture;
      const st = from.pop();
      if (!st) return null;
      // what is there now goes onto the other pile: that is the same step the other way
      const inv = { s: {}, i: [], what: st.what };
      this._uBusy = true;
      try {
        Object.keys(st.s).forEach(k => {
          inv.s[k] = this._uText(k);
          const lastOf = k === 'chars' ? new Map((this.settings.chars || []).filter(c => c && c.last).map(c => [c.id, c.last])) : null;
          if (st.s[k] === '') delete this.settings[k]; else this.settings[k] = JSON.parse(st.s[k]);
          if (lastOf && Array.isArray(this.settings.chars)) this.settings.chars = this.settings.chars.map(c => c && lastOf.has(c.id) ? Object.assign({}, c, { last: lastOf.get(c.id) }) : c);
          this._uLast[k] = this._uText(k);
        });
        if (st.i.length) {
          const items = this._metaStore().items;
          st.i.forEach(e => {
            const key = e[0], cur = items[key], b = e[1] ? JSON.parse(e[1]) : {};
            inv.i.push([key, infoPart(cur)]);
            // only the part Undo covers – the picked audio track, the EXR layer … of the clip stay as they are now
            const x = Object.assign({}, cur || {});
            UNDO_FIELDS.forEach(f => { if (b[f] !== undefined) x[f] = b[f]; else delete x[f]; });
            if (Object.keys(x).length) items[key] = x; else delete items[key];
          });
          this.hiddenV = (this.hiddenV || 0) + 1;
          this._tagCache = null;
          clearTimeout(this._mT);
          this._mT = setTimeout(() => this.flushMeta(), 400);
        }
      } finally { this._uBusy = false; }
      to.push(inv);
      if (Object.keys(st.s).length) this.saveSettings();
      if (st.i.length) this.emit('info', null);
      return { what: st.what, keys: Object.keys(st.s), clips: st.i.length };
    }
    // memory getting short: only the last few steps stay -> how many went
    undoShrink(keep) {
      if (!this._uKeys) return 0;
      const n = Math.max(0, this.undoPast.length - keep) + this.undoFuture.length;
      if (this.undoPast.length > keep) this.undoPast.splice(0, this.undoPast.length - keep);
      this.undoFuture = [];
      return n;
    }
    /* Clips got other names for the panel (moved or renamed files, a library folder with a new path): the steps
       before name clips that are not there under that name any more – they go, and what the lists are now is
       where the next step starts from. */
    undoForget() {
      if (!this._uKeys) return;
      this.undoPast = [];
      this.undoFuture = [];
      this._uJournal = new Map();
      this._uKeys.forEach(k => { this._uLast[k] = this._uText(k); });
    }
    flushMeta() {
      clearTimeout(this._mT);
      if (!this._ms) return;
      try {
        const c = keyCodec(this.settings.roots), items = {}, src = this._ms.items;
        Object.keys(src).forEach(k => { items[c.enc(k)] = src[k]; });
        this._writeStore(TAGS_FILE, JSON.stringify({ v: 2, roots: c.roots, items }));
      } catch (e) { this.emit('error', e); }
    }
    // all tags with how many assets of the library have them
    allTags() {
      if (this._tagCache) return this._tagCache;
      const m = new Map(), items = this._metaStore().items;
      for (const k in items) {
        if (!items[k].t || !this.map.has(k)) continue;
        for (const g of items[k].t) { const lk = g.toLowerCase(); const e = m.get(lk) || { name: g, n: 0 }; e.n++; m.set(lk, e); }
      }
      this._tagCache = Array.from(m.values()).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
      return this._tagCache;
    }
    renameTag(from, to) {
      const items = this._metaStore().items, f = String(from).toLowerCase();
      to = String(to || '').trim();
      for (const k in items) {
        const t = items[k].t;
        if (!t || !t.some(g => g.toLowerCase() === f)) continue;
        this._infoTouch(k);
        let n = t.filter(g => g.toLowerCase() !== f);
        if (to && !n.some(g => g.toLowerCase() === to.toLowerCase())) n.push(to);
        if (n.length) items[k].t = n; else delete items[k].t;
        if (!Object.keys(items[k]).length) delete items[k];
      }
      this._tagCache = null;
      this.flushMeta();
      this.emit('info', []);
    }
    // a file moved inside the panel keeps its tags/rating/label/favorite
    /* --- Clips put into another library folder – only in the panel: the files stay where they are on disk ---
       settings.placed: { clip key: { root, rel } }. The clip is shown in that folder, takes its settings and goes into
       its folder in AE; a.vroot / a.vrel say where it is shown, a.root / a.folder stay where it is on disk. */
    placeOf(a) { return a.vroot ? { root: a.vroot, rel: a.vrel } : { root: a.root, rel: a.folder || '' }; }
    place(assets, root, rel) {
      const pl = this.settings.placed || (this.settings.placed = {});
      let n = 0;
      for (const a of assets) {
        const cur = this.placeOf(a);
        if (cur.root === root && cur.rel === rel) continue;
        if (a.root === root && (a.folder || '') === rel) delete pl[a.key];   // back where it is on disk
        else pl[a.key] = { root, rel };
        n++;
      }
      if (n) { this.saveSettings(); this._applyPlaced(); }
      return n;
    }
    unplace(assets) {
      const pl = this.settings.placed || {};
      let n = 0;
      for (const a of assets) if (pl[a.key]) { delete pl[a.key]; n++; }
      if (n) { this.saveSettings(); this._applyPlaced(); }
      return n;
    }
    _applyPlaced() {
      const pl = this.settings.placed || {};
      const nodes = new Map();
      for (const r of this.roots) if (r.tree) (function walk(n) { nodes.set(r.path + '\n' + n.rel, n); n.children.forEach(walk); })(r.tree);
      for (const a of this.assets) {
        if (a.diskCfg) { a.cfg = a.diskCfg; delete a.diskCfg; }
        delete a.vroot; delete a.vrel; delete a._h;
        const p = pl[a.key], nd = p && nodes.get(p.root + '\n' + p.rel);
        if (!nd || (p.root === a.root && p.rel === (a.folder || ''))) continue;   // its folder is gone (for now): shown where it is
        a.vroot = p.root; a.vrel = p.rel;
        if (!a.cfgOwn) { a.diskCfg = a.cfg; a.cfg = nd.cfg; }
      }
      this.placedV = (this.placedV || 0) + 1;
    }
    // clips that are gone from a library folder that was read completely: their place is forgotten
    _prunePlaced(scanned) {
      const pl = this.settings.placed;
      if (!pl) return;
      const have = new Set(this.assets.map(a => a.key));
      const full = scanned.filter(r => !r.error && !(r.partial && r.partial.length)).map(r => normKey(r.path).replace(/\/+$/, '') + '/');
      let ch = false;
      for (const k of Object.keys(pl)) if (!have.has(k) && full.some(rk => k.indexOf(rk) === 0)) { delete pl[k]; ch = true; }
      if (ch) this.saveSettings();
    }

    /* --- Moved or renamed files keep what the panel knows about them --- */
    // moved: [{ from, to }] found inside the library folders · left: [{ gone, fresh }] per folder read – for files
    // that went from one library folder to another (also a moment later: what is gone is remembered for 10 minutes)
    _metaMoved(moved, left) {
      const now = Date.now(), G = this._gone || (this._gone = new Map());
      for (const [k, v] of G) if (now - v.t > 600000 || this.map.has(k)) G.delete(k);
      const from = new Set(moved.map(p => p.from)), to = new Set(moved.map(p => p.to));
      const gone = [], fresh = [];
      for (const m of left) {
        for (const a of m.gone) if (!from.has(a)) gone.push(a);
        for (const a of m.fresh) if (!to.has(a)) fresh.push(a);
      }
      let extra = [];
      if (fresh.length && (gone.length || G.size)) {
        const pool = gone.concat(Array.from(G.values()).map(v => v.a));
        extra = matchMoved(pool, fresh);
        for (const p of extra) G.delete(p.from.key);
      }
      const taken = new Set(extra.map(p => p.from));
      for (const a of gone) if (!taken.has(a)) G.set(a.key, { a, t: now });
      if (G.size > 20000) this._gone = new Map();
      const all = moved.concat(extra);
      if (all.length) this._rekey(all.map(p => [p.from.key, p.to.key]));
      return all.length;
    }
    // pairs: [[old key, new key]] – tags, rating, label, picked audio track / EXR layer, In/Out, favorite, recently
    // used, the place in My folders, scene packs and "shown in another folder"
    _rekey(pairs) {
      const m = new Map(pairs.filter(p => p[0] && p[1] && p[0] !== p[1]));
      if (!m.size) return 0;
      let n = 0, st = false;
      const items = this._metaStore().items;
      m.forEach((nk, ok) => { if (items[ok] && !items[nk]) { items[nk] = items[ok]; delete items[ok]; n++; } });
      if (n) { this._tagCache = null; this.hiddenV = (this.hiddenV || 0) + 1; clearTimeout(this._mT); this._mT = setTimeout(() => this.flushMeta(), 400); }
      const s = this.settings;
      const swap = list => {
        if (!Array.isArray(list)) return null;
        let ch = false;
        const out = list.map(k => { const t = m.get(k); if (t === undefined) return k; ch = true; return t; });
        return ch ? Array.from(new Set(out)) : null;
      };
      ['favorites', 'recent'].forEach(k => { const r = swap(s[k]); if (r) { s[k] = r; st = true; } });
      (s.chars || []).forEach(c => { const r = swap(c.refs); if (r) { c.refs = r; st = true; } });
      (s.collections || []).concat(s.packs || []).forEach(c => { const r = swap(c.keys); if (r) { c.keys = r; st = true; } });
      if (s.placed) m.forEach((nk, ok) => { if (s.placed[ok] && !s.placed[nk]) { s.placed[nk] = s.placed[ok]; delete s.placed[ok]; st = true; } });
      if (st) this.saveSettings();
      if (n || st) { this.undoForget(); this.emit('info', []); }
      return n + (st ? 1 : 0);
    }
    // the AI search index of a library folder names its clips by where they lie: moved clips keep their vectors
    _aiMoved(rp, pairs) {
      if (this._aiIndexing) return;                           // being written right now: those clips are indexed again
      try {
        const ij = path.join(this.aiIndexDir(rp), 'index.json');
        if (!exists(ij)) return;
        const j = readJson(ij, null);
        if (!j || !Array.isArray(j.rows)) return;
        const m = new Map(pairs.map(p => [p.from.ck, p.to.ck])), have = new Set(j.rows.map(r => r[0]));
        let n = 0;
        for (const r of j.rows) { const t = m.get(r[0]); if (t && !have.has(t)) { r[0] = t; n++; } }
        if (!n) return;
        this.aiStop();                                        // the worker holds the index in memory – it reads it again
        writeJsonSync(ij, j);
      } catch (e) { /* indexed again */ }
    }

    /* --- Favorites / recent --- */
    isFav(a) { return this.settings.favorites.indexOf(a.key) >= 0; }
    toggleFav(list) {
      const all = list.every(a => this.isFav(a));
      const keys = list.map(a => a.key);
      if (all) this.settings.favorites = this.settings.favorites.filter(k => keys.indexOf(k) < 0);
      else keys.forEach(k => { if (this.settings.favorites.indexOf(k) < 0) this.settings.favorites.push(k); });
      this.saveSettings();
      return !all;
    }
    addRecent(list) {
      const keys = list.map(a => a.key);
      this.settings.recent = keys.concat(this.settings.recent.filter(k => keys.indexOf(k) < 0)).slice(0, 60);
      this.saveSettings();
    }

    /* --- Library folders --- */
    addRoot(p, opts) {
      const k = normKey(p);
      if (this.settings.roots.some(r => normKey(r) === k)) return false;
      this.settings.roots.push(p);
      if (opts) this.settings.rootOpts[k] = Object.assign({}, this.settings.rootOpts[k] || {}, opts);
      this.saveSettings();
      return true;
    }
    // removes the folder from the library and deletes its thumbnails, frame strips, previews and AI index (never the files)
    removeRoot(p, keepCache) {
      this.stopThumbs(p, true);
      for (const [id, j] of this.jobs) if (j.a.root === p) { j.state = 'cancelled'; this.jobs.delete(id); }
      this.hi = this.hi.filter(j => j.state === 'queued');
      const c = this.caches.get(p) || (keepCache ? null : this.cacheFor(p));
      this.caches.delete(p);
      if (c && !keepCache) {
        clearTimeout(c._t);
        c._t = null;
        c.dead = true;
        const d = path.resolve(c.dir), rp = path.resolve(p);
        if (d !== rp && !isInside(rp, d)) { try { rmrf(d); } catch (e) { /* ignore */ } }
      }
      const k = normKey(p);
      this.settings.roots = this.settings.roots.filter(r => r !== p);
      delete this.settings.rootOpts[k];
      Object.keys(this.settings.subView).forEach(x => { if (x.indexOf(k + '|') === 0) delete this.settings.subView[x]; });
      this.settings.aiScope = this.settings.aiScope.filter(x => x.indexOf(k + '|') !== 0);
      this.saveSettings();
      return c ? c.dir : null;
    }
    /* A library folder that lies somewhere else now (moved, renamed, another drive letter): the library points at
       the new place and keeps everything – tags, ratings, favorites, My folders, scene packs, folder views, and (with
       the thumbnails in the central folder) thumbnails, hover strips and the AI index. Nothing on disk is moved but
       the folder with its thumbnails. -> { cache: its thumbnails came along } */
    async relocateRoot(from, to) {
      const st = this.settings;
      if (st.roots.indexOf(from) < 0) throw new Error('Not a library folder: ' + from);
      to = path.resolve(String(to || ''));
      let dst;
      try { dst = await fsp.stat(to); } catch (e) { dst = null; }
      if (!dst || !dst.isDirectory()) throw new Error('Folder not found: ' + to);
      if (rootKeyOf(to) === rootKeyOf(from)) throw new Error('That is where the folder is already.');
      if (st.roots.some(r => rootKeyOf(r) === rootKeyOf(to))) throw new Error('That folder is in the library already.');
      // nothing of the old place may be on its way
      for (const [id, j] of this.jobs) if (j.a.root === from && j.state === 'queued') { j.state = 'cancelled'; this.jobs.delete(id); }
      this.hi = this.hi.filter(j => j.state === 'queued');
      this.aiStop();
      const c = this.caches.get(from);
      const base = this.cacheBase();
      const dirFrom = c ? c.dir : this.cacheDirFor(from, base);
      if (c) { c.flush(); await c.settle(); c.dead = true; clearTimeout(c._t); c._t = null; }
      await this._snapSettle();
      this.caches.delete(from);
      // thumbnails in the central folder are named after the library folder's path: the folder gets its new name
      // (thumbnails inside the library folder moved with it)
      let cache = false;
      const inLib = isInside(dirFrom, from) || path.resolve(dirFrom) === path.resolve(from);
      if (inLib) cache = exists(this._inLibCache(to));
      else if (exists(dirFrom)) {
        const dirTo = base ? this.cacheDirFor(to, base) : path.join(path.dirname(dirFrom), sha(normKey(to)));
        try { fs.unlinkSync(path.join(dirFrom, SNAP_FILE)); } catch (e) { /* none */ }
        if (!exists(dirTo)) { try { await movePath(dirFrom, dirTo); cache = true; } catch (e) { cache = false; } }
      }
      // every place the old path is written down
      this.flushSettings();
      const map = pathMapper(from, to);
      const keep = this.settings.roots.slice();
      this.settings = map.deep(this.settings);
      this.settings.roots = keep.map(r => r === from ? to : r);
      const ms = this._metaStore(), items = {};
      Object.keys(ms.items).forEach(k => { items[map.str(k)] = ms.items[k]; });
      ms.items = items;
      this.undoForget();
      this._tagCache = null;
      const reg = this._trkReg();
      Object.keys(reg.m).forEach(k => { if (typeof reg.m[k] === 'string') reg.m[k] = map.str(reg.m[k]); });
      this._trkFlush();
      this._rkC = null;
      this.roots = this.roots.filter(r => r.path !== from);
      this.flushSettings();
      this.flushMeta();
      await this.scanAll();
      return { cache };
    }

    /* --- Tags, ratings, labels and favorites as a file: a backup, or to take to another computer. Clips are named
       by their path inside the library folder, so the file fits wherever the folders lie there. --- */
    exportInfo(file) {
      const items = this._metaStore().items, fav = new Set(this.settings.favorites);
      const folders = this.settings.roots.map(r => ({ name: path.basename(String(r).replace(/[\\/]+$/, '')) || r, path: r, clips: {} }));
      const c = keyCodec(this.settings.roots);
      let n = 0;
      const put = (key, fill) => {
        const e = c.enc(key), i = e.indexOf('|'), h = e.slice(0, i);
        if (h === '*') return;
        // the path as it is written on disk (keys are lower case on Windows) – so the file also fits on a Mac
        const a = this.map.get(key), at = a && a.root === this.settings.roots[+h] && a.relp;
        const f = folders[+h], rel = at && (IS_WIN ? at.toLowerCase() : at) === e.slice(i + 1) ? at : e.slice(i + 1);
        fill(f.clips[rel] || (f.clips[rel] = {}));
      };
      Object.keys(items).forEach(k => {
        const x = items[k];
        if (!x || !(x.t || x.r || x.c || x.io || x.h)) return;
        put(k, o => { if (x.t && x.t.length) o.tags = x.t.slice(); if (x.r) o.rating = x.r; if (x.c) o.label = x.c; if (x.io) o.inOut = x.io.slice(); if (x.h) o.hidden = true; n++; });
      });
      fav.forEach(k => put(k, o => { if (!Object.keys(o).length) n++; o.favorite = true; }));
      const out = { format: 'library-clip-info', v: 1, app: APP_NAME + ' ' + this.version, exported: new Date().toISOString(), folders: folders.filter(f => Object.keys(f.clips).length) };
      writeTextSync(file, JSON.stringify(out, null, 1));
      return { clips: n, folders: out.folders.length };
    }
    // -> { clips: entries taken over, found: of those, clips that are in the library now, folders, skipped: [folder names without a library folder here] }
    importInfo(file) {
      const j = readJson(file, null);
      if (!j || j.format !== 'library-clip-info' || !Array.isArray(j.folders)) throw new Error('Not a file with tags and ratings from this panel');
      const roots = this.settings.roots, items = this._metaStore().items;
      const nameOf = r => (path.basename(String(r).replace(/[\\/]+$/, '')) || r).toLowerCase();
      const res = { clips: 0, found: 0, folders: 0, skipped: [] };
      const favs = new Set(this.settings.favorites);
      let favCh = false;
      for (const f of j.folders) {
        if (!f || typeof f !== 'object' || !f.clips || typeof f.clips !== 'object') continue;
        // the same folder: the same path, else the only library folder with that name
        let root = roots.find(r => typeof f.path === 'string' && rootKeyOf(r) === rootKeyOf(f.path));
        if (!root) { const same = roots.filter(r => nameOf(r) === String(f.name || '').toLowerCase()); if (same.length === 1) root = same[0]; }
        if (!root) { res.skipped.push(String(f.name || f.path || '?')); continue; }
        res.folders++;
        const rk = rootKeyOf(root);
        for (const rel of Object.keys(f.clips)) {
          const o = f.clips[rel], r2 = String(rel).replace(/\\/g, '/');
          // a path inside the folder: nothing absolute, nothing that leads out of it
          if (!o || typeof o !== 'object' || !r2 || r2[0] === '/' || /^[a-zA-Z]:/.test(r2) || r2.split('/').some(x => !x || x === '.' || x === '..')) continue;
          const key = rk + '/' + (IS_WIN ? r2.toLowerCase() : r2);
          this._infoTouch(key);
          const x = Object.assign({}, items[key] || {});
          if (Array.isArray(o.tags)) { const t = (x.t || []).slice(); o.tags.forEach(g => { g = String(g).trim(); if (g && !t.some(y => y.toLowerCase() === g.toLowerCase())) t.push(g); }); if (t.length) x.t = t; }
          if (o.rating > 0 && o.rating <= 5) x.r = Math.round(o.rating);
          if (labelId(o.label)) x.c = labelId(o.label);
          if (Array.isArray(o.inOut) && o.inOut.length === 2 && +o.inOut[1] > +o.inOut[0] && +o.inOut[0] >= 0) x.io = [+o.inOut[0], +o.inOut[1]];
          if (o.hidden === true) x.h = 1;
          if (Object.keys(x).length) items[key] = x;
          if (o.favorite === true && !favs.has(key)) { favs.add(key); favCh = true; }
          res.clips++;
          if (this.map.has(key)) res.found++;
        }
      }
      if (favCh) { this.settings.favorites = Array.from(favs); this.saveSettings(); }
      this._tagCache = null;
      this.hiddenV = (this.hiddenV || 0) + 1;
      this.flushMeta();
      this.emit('info', []);
      return res;
    }

    // the names in a folder, or null when it can't be read
    dirNames(p) { try { return fs.readdirSync(p); } catch (e) { return null; } }
    subdirCount(p) {
      try { return fs.readdirSync(p, { withFileTypes: true }).filter(d => d.isDirectory() && d.name[0] !== '.' && d.name !== CACHE_DIR).length; }
      catch (e) { return 0; }
    }
    // size of a folder's thumbnails without blocking the panel (tens of thousands of files take seconds on Windows)
    async cacheSizeAsync(rp) {
      this._sizeC = this._sizeC || new Map();
      const hit = this._sizeC.get(rp);
      if (hit && Date.now() - hit.t < 120000) return hit.n;
      let n = 0;
      const walk = async d => {
        let ents;
        try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { return; }
        const files = ents.filter(e => !e.isDirectory());
        for (let i = 0; i < files.length; i += 128) {
          const st = await Promise.all(files.slice(i, i + 128).map(f => fsp.stat(path.join(d, f.name)).catch(() => null)));
          for (const x of st) if (x) n += x.size;
        }
        for (const e of ents) if (e.isDirectory()) await walk(path.join(d, e.name));
      };
      await walk(this.cacheFor(rp).dir);
      this._sizeC.set(rp, { n, t: Date.now() });
      return n;
    }
    cacheSize(rp) {
      const c = this.cacheFor(rp);
      let n = 0;
      for (const f of listFiles(c.dir)) { try { n += fs.statSync(f).size; } catch (e) { /* ignore */ } }
      return n;
    }

    /* --- File operations --- */
    async copyInto(items, destDir) {
      const done = [];
      for (const it of items) {
        if (it.path) {
          const st = await fsp.stat(it.path);
          if (path.resolve(path.dirname(it.path)) === path.resolve(destDir)) continue;
          if (st.isDirectory() && isInside(destDir, it.path)) continue;
          const dst = await uniquePath(destDir, path.basename(it.path));
          if (st.isDirectory()) await copyDir(it.path, dst); else await fsp.copyFile(it.path, dst);
          done.push(dst);
        } else if (it.data) {
          const dst = await uniquePath(destDir, safeName(it.name) || 'file');
          await fsp.writeFile(dst, Buffer.from(it.data));
          done.push(dst);
        }
      }
      return done;
    }

    async mkdir(parentDir, name) {
      const n = safeName(name);
      if (!n) throw new Error('Invalid name');
      const p = path.join(parentDir, n);
      if (exists(p)) throw new Error('Folder already exists');
      await fsp.mkdir(p);
      return p;
    }

    readFolderConfig(dir) {
      const p = path.join(dir, CONFIG_FILE);
      return normCfg(readJson(exists(p) ? p : path.join(dir, OLD_CONFIG_FILE), {}) || {});
    }
    writeFolderConfig(dir, cfg) {
      const clean = {};
      Object.keys(cfg).forEach(k => { const v = cfg[k]; if (v !== '' && v !== null && v !== undefined && !(k === 'label' && !v)) clean[k] = v; });
      delete clean.color;                                       // the label replaces the free color of older versions
      const p = path.join(dir, CONFIG_FILE);
      try { fs.unlinkSync(path.join(dir, OLD_CONFIG_FILE)); } catch (e) { /* none (any more) */ }
      if (!Object.keys(clean).length) { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } return; }
      writeJsonSync(p, clean, true);
    }

    reveal(p) {
      try {
        if (IS_WIN) cp.spawn('explorer.exe', ['/select,', path.normalize(p)], { windowsHide: false, detached: true }).on('error', () => {});
        else if (process.platform === 'darwin') cp.spawn('open', ['-R', p]).on('error', () => {});
        else cp.spawn('xdg-open', [path.dirname(p)]).on('error', () => {});
      } catch (e) { /* ignore */ }
    }
    openFolder(p) {
      try {
        if (IS_WIN) cp.spawn('explorer.exe', [path.normalize(p)], { windowsHide: false, detached: true }).on('error', () => {});
        else cp.spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [p]).on('error', () => {});
      } catch (e) { /* ignore */ }
    }

    async clearCache() {
      this.jobs.clear(); this.hi = []; this.lo = [];
      this.batch = { total: 0, done: 0, t0: Date.now() };
      for (const r of this.roots) { try { this.cacheFor(r.path).clear(); } catch (e) { /* ignore */ } }
      await this.scanAll();
    }

    /* --- AI search --- */
    // looking for Python/AMVerge touches many paths -> remembered for a minute
    aiEnv(fresh) {
      const k = [this.settings.aiPython, this.settings.aiHfHome, this.settings.aiModel].join('|');
      const c = this._envC;
      if (!fresh && c && c.k === k && Date.now() - c.t < 60000) return c.v;
      const v = findAiEnv(this.settings);
      this._envC = { k, v, t: Date.now() };
      return v;
    }
    aiModel() { return String(this.settings.aiModel || AI_MODEL).trim(); }

    /* ---------- Tools: upscale + depth maps with AMVerge's AI tools (python -m amverge … --ipc) ----------
       The same Python AMVerge 2 uses for its Upscale/Depth tools, so models are shared (no second download). */
    toolsPython() {
      if (this.settings.toolsPython) return { python: this.settings.toolsPython, source: 'custom' };
      return this.aiEnv() || null;
    }
    // ffmpeg + ffprobe for the AI tools
    binDirs() { return [this.ff ? path.dirname(this.ff.path) : '', this.ffHome || path.join(this.dir, 'ffmpeg')]; }
    // { ok, python, source, amverge: version, upscale, depth, error }
    async toolsCheck(force) {
      const env = this.toolsPython();
      if (!env) return { ok: false, error: 'nopython' };
      const c = this._toolC;
      if (!force && c && c.python === env.python && Date.now() - c.t < 120000) return c.v;
      const code = 'import json,importlib.util as u\n' +
        'f=lambda m: u.find_spec(m) is not None\n' +
        'v=None\n' +
        'try:\n import importlib.metadata as md; v=md.version("amverge")\nexcept Exception: pass\n' +
        'print(json.dumps({"amverge": (v or "?") if f("amverge") else None, "torch": f("torch"), "cv2": f("cv2"), "spandrel": f("spandrel"), "torchvision": f("torchvision"), "transnet": f("transnetv2_pytorch")}))';
      const r = await runEnv(env.python, ['-c', code], aiProcEnv(env), 60000);
      let j = null;
      try { j = JSON.parse(String(r.out).trim().split(/\r?\n/).pop()); } catch (e) { /* ignore */ }
      const v = j ? {
        ok: !!(j.amverge && j.torch && j.cv2), python: env.python, source: env.source, amverge: j.amverge,
        upscale: !!(j.amverge && j.torch && j.cv2 && j.spandrel), depth: !!(j.amverge && j.torch && j.cv2 && j.torchvision), scenes: !!(j.amverge && j.torch && j.transnet),
        slowmo: !!j.torch, torch: !!j.torch
      } : { ok: false, python: env.python, source: env.source, error: lastLine(r.err) || 'Python did not start' };
      this._toolC = { python: env.python, t: Date.now(), v };
      return v;
    }
    // pip install amverge's upscale + depth parts into that Python (when AMVerge 2 isn't there)
    toolsInstall(onLine) {
      const env = this.toolsPython();
      if (!env) return Promise.reject(new Error('No Python set'));
      return new Promise((resolve, reject) => {
        const p = cp.spawn(env.python, ['-m', 'pip', 'install', '--upgrade', 'amverge[upscale,depth]'], { windowsHide: true, env: Object.assign({}, process.env, { PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' }) });
        let tail = '';
        const on = d => { String(d).split(/\r?\n/).forEach(l => { if (l.trim()) { tail = (tail + '\n' + l).slice(-2000); if (onLine) onLine(l); } }); };
        p.stdout.on('data', on); p.stderr.on('data', on);
        p.on('error', e => reject(e));
        p.on('close', code => { this._toolC = null; if (code === 0) resolve(); else reject(new Error(lastLine(tail))); });
      });
    }
    // where a tool's result goes: subfolder next to the file ('sub'), next to it ('next') or a chosen folder ('custom')
    async toolTarget(src, kind, opt) {
      const sub = { upscale: 'Upscaled', depth: 'Depth maps', sound: 'Spatial audio', slowmo: 'Slow motion' }[kind] || 'Tools';
      const dir = opt.where === 'custom' && opt.dir ? opt.dir : opt.where === 'next' ? path.dirname(src.path) : path.join(path.dirname(src.path), sub);
      await fsp.mkdir(dir, { recursive: true });
      let base = src.name || stem(path.basename(src.path));
      if (src.type === 'sequence') base = base.replace(/[_.\- ]+$/, '') || 'sequence';
      const ext = opt.ext || (kind === 'sound' ? '.wav' : src.type === 'image' ? '.png' : '.mp4');
      return uniquePath(dir, safeName(base + (opt.suffix || '')) + ext);
    }
    // images and image sequences become a lossless video first (the AMVerge tools read videos)
    async toolInput(src, tmpDir) {
      if (src.type === 'video') return { input: src.path, tmp: null };
      if (!this.ff) throw new Error('ffmpeg is needed for pictures and image sequences');
      await fsp.mkdir(tmpDir, { recursive: true });
      const out = path.join(tmpDir, 'in-' + Date.now().toString(36) + '.mkv');
      let inp, ext;
      const made = [];
      if (src.type === 'sequence') {
        ext = String(src.seq.ext || '').toLowerCase();
        inp = await seqInput(src, src.fps || 24, trc(ext), made);
      } else {
        ext = path.extname(src.path).slice(1).toLowerCase();
        inp = trc(ext).concat(['-i', src.path, '-frames:v', '1']);
      }
      const lf = lin(ext);
      const args = PRE.concat(inp, lf ? ['-vf', lf.replace(/,$/, '')] : [], ['-an', '-c:v', 'ffv1', '-pix_fmt', 'bgr0', out]);
      let r;
      try { r = await run(this.ff.path, args, 30 * 60000); } finally { unlinkAll(made); }
      if (r.code !== 0 || !exists(out)) throw new Error('Could not prepare the input: ' + lastLine(r.err));
      return { input: out, tmp: out };
    }
    // one run of the AMVerge CLI. onEv({ pct, msg } | { preview }) – returns { promise, cancel }
    toolRun(kind, input, output, args, onEv) {
      let child = null, cancelled = false;
      const promise = (async () => {
        const env = this.toolsPython();
        if (!env) throw new Error('No Python for the tools');
        const cmd = kind === 'depth' ? 'depth-map' : 'upscale';
        const e = aiProcEnv(env, this.binDirs());
        await fsp.mkdir(path.dirname(output), { recursive: true });
        const tmpOut = output + '.part.mp4';
        try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ }
        return new Promise((resolve, reject) => {
          child = cp.spawn(env.python, ['-m', 'amverge', cmd, input, '--output', tmpOut, '--ipc'].concat(args || []), { windowsHide: true, env: e });
          let buf = '', tail = '';
          const line = l => {
            if (!l.trim()) return;
            let m = /^PROGRESS\|(\d+)\|(.*)$/.exec(l);
            if (m) { if (onEv) onEv({ pct: +m[1], msg: m[2] }); if (/^Error:/.test(m[2])) tail += '\n' + m[2]; return; }
            m = /^PREVIEW_FRAME\|[^|]*\|(.*)\|\d+\s*$/.exec(l);
            if (m) { if (onEv) onEv({ preview: m[1] }); return; }
            tail = (tail + '\n' + l).slice(-3000);
          };
          const feed = d => { buf += d; let i; while ((i = buf.search(/\r?\n/)) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1).replace(/^\n/, ''); } };
          child.stderr.on('data', feed);
          child.stdout.on('data', d => { tail = (tail + String(d)).slice(-3000); });
          child.on('error', err => reject(err));
          child.on('close', code => {
            if (buf) line(buf);
            if (cancelled) { try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ } reject(Object.assign(new Error('Stopped'), { stopped: true })); return; }
            if (code === 0 && exists(tmpOut)) {
              try { fs.renameSync(tmpOut, output); } catch (x) { reject(x); return; }
              resolve(output);
              return;
            }
            try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ }
            const msg = String(tail).split(/\r?\n/).map(x => x.trim()).filter(x => x && !/^\s*(Traceback|File ")/.test(x)).pop() || ('exit code ' + code);
            reject(new Error(msg.replace(/^Error:\s*/, '').slice(0, 300)));
          });
        });
      })();
      const cancel = () => {
        cancelled = true;
        if (!child || !child.pid) return;
        if (IS_WIN) { try { cp.spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {}); } catch (x) { /* ignore */ } }
        else { try { child.kill('SIGTERM'); } catch (x) { /* ignore */ } }
      };
      return { promise, cancel };
    }
    /* ---------- Slow motion (AI frame interpolation for anime): ai/library_interp.py ----------
       opts: { model: 'rife'|'gmfss', mode: 'slow'|'fps', factor, fps, start, frames | startS, durS, dup, cuts, codec, audio, scale, fast, live }
       onEv({ pct, msg, done, total } | { preview }) – returns { promise (-> the script's result), cancel } */
    interpRun(input, output, opts, onEv) {
      let job = null, stopped = false;
      const promise = (async () => {
        const env = this.toolsPython();
        if (!env) throw new Error('No AI installed – Settings › AI › Install AI');
        if (!this.ff) throw new Error('ffmpeg is needed');
        let ffprobe = '';
        try { ffprobe = await this.ensureFfprobe(); } catch (e) { /* the script reads ffmpeg's output instead */ }
        const e = aiProcEnv(env, this.binDirs());
        const script = path.join(this.extPath || '', 'ai', 'library_interp.py');
        await fsp.mkdir(path.dirname(output), { recursive: true });
        const tmpOut = output.replace(/(\.[^.\\/]+)$/, '.part$1');
        try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ }
        const o = opts || {};
        const args = [input, tmpOut, '--ffmpeg', this.ff.path, '--models', e.TFROG_VFI_DIR,
          '--model', o.model || 'gmfss', '--mode', o.mode || 'slow', '--factor', String(o.factor || 2), '--fps', String(o.fps || 60),
          '--dup', String(o.dup !== undefined ? o.dup : 3), '--cuts', o.cuts || 'auto', '--codec', o.codec || 'prores', '--scale', String(o.scale || 1)];
        if (ffprobe) args.push('--ffprobe', ffprobe);
        if (o.start) args.push('--start', String(Math.max(0, Math.round(o.start))));
        if (o.frames) args.push('--frames', String(Math.max(2, Math.round(o.frames))));
        if (o.startS > 0) args.push('--start-s', o.startS.toFixed(4));
        if (o.durS > 0) args.push('--dur-s', o.durS.toFixed(4));
        if (o.audio) args.push('--audio');
        if (o.fast) args.push('--fast');
        if (o.live) args.push('--live', o.live);
        let fr = null;
        const onLine = l => {
          if (!onEv) return;
          let m = /^FRAMES\|(\d+)\|(\d+)/.exec(l);
          if (m) { fr = { done: +m[1], total: +m[2] }; return; }
          m = /^PROGRESS\|(\d+)\|(.*)$/.exec(l);
          if (m) { onEv(Object.assign({ pct: +m[1], msg: m[2] }, fr || {})); return; }
          m = /^PREVIEW_FRAME\|[^|]*\|(.*)\|\d+\s*$/.exec(l);
          if (m) onEv({ preview: m[1] });
        };
        // the Python that keeps the model between clips (a queue, test runs) – busy: a Python of its own for this one
        const w = this._interpFree(env, e, script);
        let j = null;
        try {
          if (w) {
            job = { cancel: () => this._interpStop(w, true) };
            if (stopped) job.cancel();
            j = await this._interpJob(w, args, onLine);
          } else {
            job = runLines(env.python, ['-u', script].concat(args), { env: e }, (l, stream) => { if (stream === 'err') onLine(l); });
            if (stopped) job.cancel();
            const r = await job.promise;
            try { j = JSON.parse(String(r.out).trim().split(/\r?\n/).pop()); } catch (x) { /* ignore */ }
            if (!j) throw new Error(lastLine(r.tail) || 'Slow motion did not answer');
          }
        } catch (err) { try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ } throw err; }
        if (!j.ok) { try { fs.unlinkSync(tmpOut); } catch (x) { /* ignore */ } throw new Error(j.error || 'failed'); }
        try { fs.unlinkSync(output); } catch (x) { /* ignore */ }
        fs.renameSync(tmpOut, output);
        j.path = output;
        return j;
      })();
      return { promise, cancel: () => { stopped = true; if (job) job.cancel(); } };
    }
    /* One Python for slow motion that stays between jobs: RIFE / GMFSS (and TransNetV2) are loaded once for a queue
       of clips or several test runs. It goes 3 minutes after the last job (graphics memory and RAM are free again). */
    _interpFree(env, e, script) {
      const key = [env.python, script, e.TFROG_VFI_DIR, e.PATH || e.Path || ''].join('\n');
      let w = this._iw;
      if (w && (!w.alive || w.key !== key)) { if (!w.cur) this._interpStop(w); w = null; }
      if (w) return w.cur ? null : w;
      let child;
      try { child = cp.spawn(env.python, ['-u', script, '--serve'], { windowsHide: true, env: e }); } catch (x) { return null; }
      w = this._iw = { key, child, alive: true, cur: null, next: 1, tail: '', t: null };
      const feed = st => { let buf = ''; return d => { buf += d; let i; while ((i = buf.search(/\r?\n|\r/)) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1).replace(/^\n/, ''); if (l.trim()) line(l, st); } }; };
      const line = (l, st) => {
        if (st === 'err') { w.tail = (w.tail + '\n' + l).slice(-4000); if (w.cur && w.cur.onLine) w.cur.onLine(l); return; }
        let m;
        try { m = JSON.parse(l); } catch (x) { return; }
        if (w.cur && m.id === w.cur.id) { const c = w.cur; w.cur = null; c.resolve(m); }
      };
      child.stdout.on('data', feed('out'));
      child.stderr.on('data', feed('err'));
      child.stdin.on('error', () => {});
      child.on('error', err => { w.tail += '\n' + err; });
      child.on('close', code => {
        w.alive = false;
        clearTimeout(w.t);
        if (this._iw === w) this._iw = null;
        if (w.cur) { const c = w.cur; w.cur = null; c.reject(w.stopped ? Object.assign(new Error('Stopped'), { stopped: true }) : new Error(lastLine(w.tail) || 'Slow motion stopped (exit code ' + code + ')')); }
      });
      return w;
    }
    _interpJob(w, args, onLine) {
      clearTimeout(w.t);
      return new Promise((resolve, reject) => {
        const id = w.next++;
        w.cur = { id, onLine, resolve, reject };
        try { w.child.stdin.write(JSON.stringify({ id, args }) + '\n'); }
        catch (x) { w.cur = null; reject(x); }
      }).finally(() => {
        clearTimeout(w.t);
        if (w.alive) w.t = setTimeout(() => { if (!w.cur) this._interpStop(w); }, 3 * 60000);
      });
    }
    _interpStop(w, now) {
      w = w || this._iw;
      if (!w || !w.child) return;
      clearTimeout(w.t);
      if (this._iw === w) this._iw = null;
      w.stopped = !!now;
      const kill = () => {
        if (!w.alive || !w.child.pid) return;
        if (IS_WIN) { try { cp.spawn('taskkill', ['/PID', String(w.child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {}); } catch (x) { /* ignore */ } }
        else { try { w.child.kill('SIGTERM'); } catch (x) { /* ignore */ } }
      };
      if (now) { kill(); return; }
      try { w.child.stdin.write('{"cmd":"quit"}\n'); } catch (x) { /* ignore */ }
      setTimeout(kill, 4000);
    }
    // a picture comes back from the video the tool made
    async toolFrame(video, png) {
      const r = await run(this.ff.path, PRE.concat(['-i', video, '-frames:v', '1', png]), 120000);
      if (r.code !== 0 || !exists(png)) throw new Error('Could not save the picture: ' + lastLine(r.err));
      try { fs.unlinkSync(video); } catch (e) { /* ignore */ }
      return png;
    }
    // sound of a clip as WAV for "Sound in space" (the panel's audio engine reads WAV)
    async toolWav(src, tmpDir) {
      const ext = path.extname(src).slice(1).toLowerCase();
      if (ext === 'wav') return { path: src, tmp: null };
      if (!this.ff) throw new Error('ffmpeg is needed to read this file');
      await fsp.mkdir(tmpDir, { recursive: true });
      const out = path.join(tmpDir, 'snd-' + Date.now().toString(36) + '.wav');
      // a video with several audio tracks: the picked one (the one the player plays and After Effects gets)
      let pick = [];
      try { const ft = await this.fileTracks(src); if (ft.tracks.length > 1) pick = ['-map', '0:a:' + ft.pick]; } catch (e) { /* ffmpeg's choice */ }
      const r = await run(this.ff.path, PRE.concat(['-i', src, '-vn'], pick, ['-c:a', 'pcm_s24le', out]), 10 * 60000);
      if (r.code !== 0 || !exists(out)) throw new Error(/does not contain any stream|matches no streams/i.test(r.err) ? 'This file has no sound' : 'Could not read the sound: ' + lastLine(r.err));
      return { path: out, tmp: out };
    }
    toolsTmp() { return path.join(os.tmpdir(), 'aelib-tools'); }
    // where results go when their source is no file (a pre-comp of a project that isn't saved yet)
    userDocs() { return path.join(os.homedir(), 'Documents'); }
    /* The sound of a pre-comp as one WAV (Sound in space): plan = { dur, pieces: [{ path, at, from, len, rate, db: [l, r] }] }
       from host.jsx (tfLib_soundSource). Every piece is cut out of its file, made faster/slower like a stretched
       layer (pitch changes with it, as in After Effects), set to its level, put at its time – and all are mixed.
       Many pieces are mixed in groups first (a command line has a length limit on Windows). -> the WAV's path */
    async compMix(plan, tmpDir, onStep) {
      if (!this.ff) throw new Error('ffmpeg is needed for the sound of a pre-comp');
      const dur = Math.max(0.05, Math.min(4 * 3600, +plan.dur || 0));
      const pieces = (plan.pieces || []).filter(x => x && typeof x.path === 'string' && x.len > 0.0005 && x.at < dur && exists(x.path));
      if (!pieces.length) throw new Error('No sound plays in this pre-comp');
      await fsp.mkdir(tmpDir, { recursive: true });
      const tag = 'mix-' + Date.now().toString(36);
      const out = path.join(tmpDir, tag + '.wav'), made = [];
      const lin = d => Math.pow(10, (+d || 0) / 20);
      const piece = (x, i) => {
        let f = '[' + i + ':a:0]aformat=sample_fmts=fltp:channel_layouts=stereo,aresample=48000';
        const r = +x.rate || 1;
        if (Math.abs(r - 1) > 1e-4) f += ',asetrate=' + Math.max(1000, Math.round(48000 * r)) + ',aresample=48000';
        const g = Array.isArray(x.db) ? x.db : [0, 0];
        if (Math.abs(g[0]) > 0.01 || Math.abs(g[1]) > 0.01) f += ',pan=stereo|c0=' + lin(g[0]).toFixed(6) + '*c0|c1=' + lin(g[1]).toFixed(6) + '*c1';
        const ms = Math.max(0, Math.round(x.at * 1000));
        if (ms > 0) f += ',adelay=' + ms + '|' + ms;
        return f + '[p' + i + ']';
      };
      const inputOf = x => ['-ss', Math.max(0, x.from).toFixed(4), '-t', Math.max(0.001, x.len).toFixed(4), '-i', x.path];
      let norm = true;   // amix's "normalize" came with ffmpeg 4.4 – older ones scale by the number of inputs
      const mix = async (inputs, filters, n, dest) => {
        const tail = 'apad=whole_dur=' + dur.toFixed(4) + ',atrim=0:' + dur.toFixed(4) + '[out]';
        const run1 = async nm => {
          const labels = Array.from({ length: n }, (_, i) => '[p' + i + ']').join('');
          const fc = filters.join(';') + ';' + (n > 1 ? labels + 'amix=inputs=' + n + ':duration=longest:dropout_transition=0' + (nm ? ':normalize=0' : '') + (nm ? '' : ',volume=' + n) + ',' : '[p0]') + tail;
          return run(this.ff.path, PRE.concat(inputs, ['-filter_complex', fc, '-map', '[out]', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s24le', dest]), 30 * 60000);
        };
        let r = await run1(norm);
        if (r.code !== 0 && norm && /normalize/i.test(r.err)) { norm = false; r = await run1(false); }
        if (r.code !== 0 || !exists(dest)) throw new Error('Could not mix the sound of the pre-comp: ' + lastLine(r.err));
      };
      try {
        const G = 48;
        const groups = [];
        for (let i = 0; i < pieces.length; i += G) groups.push(pieces.slice(i, i + G));
        const parts = [];
        for (let gi = 0; gi < groups.length; gi++) {
          if (onStep) onStep(gi + 1, groups.length + (groups.length > 1 ? 1 : 0));
          const g = groups[gi], dest = groups.length === 1 ? out : path.join(tmpDir, tag + '-' + gi + '.wav');
          if (dest !== out) made.push(dest);
          // pieces of the same file share nothing – each one is read on its own (they may be anywhere in it)
          await mix([].concat.apply([], g.map(inputOf)), g.map(piece), g.length, dest);
          parts.push(dest);
        }
        if (parts.length > 1) {
          if (onStep) onStep(groups.length + 1, groups.length + 1);
          await mix([].concat.apply([], parts.map(p => ['-i', p])), parts.map((p, i) => '[' + i + ':a:0]anull[p' + i + ']'), parts.length, out);
        }
        return out;
      } finally { unlinkAll(made); }
    }

    /* ---------- Own AI environment: "Install AI" (uv → Python 3.12 → PyTorch for the GPU → amverge + models) ---------- */
    aiRoot() { return aiRootOf(this.settings); }
    aiDefaultRoot() { return aiRootOf({}); }
    aiOwn() {
      const e = ownAiEnv(this.settings);
      if (!e) return null;
      return Object.assign(e, { info: readJson(path.join(e.root, 'install.json'), {}) || {} });
    }
    detectGpu() { return detectGpu(); }
    freeSpace(p) {
      try {
        let q = p;
        while (q && !exists(q)) q = path.dirname(q);
        if (!fs.statfsSync) return null;
        const st = fs.statfsSync(q);   // old-ok: Node 18.15+ – the Node in After Effects (CEP 11, 12) has none, then nothing is known (null, the line above)
        return st.bavail * st.bsize;
      } catch (e) { return null; }
    }
    async ensureFfprobe(onProgress) {
      const exe = IS_WIN ? 'ffprobe.exe' : 'ffprobe';
      for (const d of this.binDirs()) if (d && exists(path.join(d, exe))) return path.join(d, exe);
      const r = await run(exe, ['-version'], 10000);
      if (r.code === 0) return exe;
      if (!IS_WIN) throw new Error('ffprobe is missing – install ffmpeg');
      return (await this.downloadFfmpeg(onProgress, { probeOnly: true })).path;
    }
    async _getUv(root, opts) {
      const exe = path.join(root, 'uv', IS_WIN ? 'uv.exe' : 'uv');
      if (exists(exe)) return exe;
      if (opts && opts.uvPath) return opts.uvPath;
      const tmp = path.join(os.tmpdir(), 'aelib-uv-' + Date.now());
      fs.mkdirSync(tmp, { recursive: true });
      try {
        // one fixed version, checked against its sha256 (UV_PIN) before anything of it is unpacked or started
        const pin = (opts && opts.uvAsset) || uvAsset();
        if (!pin) throw new Error('There is no installer (uv) for this kind of computer (' + process.platform + ' ' + process.arch + ')');
        const arc = path.join(tmp, pin.name);
        const dl = await httpDownload(pin.url, arc);
        if (!/^[0-9a-f]{64}$/.test(String(pin.sha256 || '')) || dl.sha256 !== pin.sha256) throw new Error('Checksum mismatch for ' + pin.name + ' – nothing was installed');
        const out = path.join(tmp, 'x');
        fs.mkdirSync(out);
        const tar = IS_WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
        const r = await run(tar, ['-xf', arc, '-C', out], 300000);
        const f = listFiles(out).find(p => path.basename(p).toLowerCase() === path.basename(exe).toLowerCase());
        if (!f) throw new Error('uv not found in the download (' + lastLine(r.err) + ')');
        fs.mkdirSync(path.dirname(exe), { recursive: true });
        fs.copyFileSync(f, exe);
        try { fs.chmodSync(exe, 0o755); } catch (e) { /* ignore */ }
        return exe;
      } finally { try { rmrf(tmp); } catch (e) { /* ignore */ } }
    }
    _uvEnv(root) {
      return Object.assign({}, process.env, {
        UV_PYTHON_INSTALL_DIR: path.join(root, 'python'), UV_CACHE_DIR: path.join(root, 'cache'),
        UV_PYTHON_PREFERENCE: 'only-managed', UV_NO_PROGRESS: '1', VIRTUAL_ENV: '', PYTHONUTF8: '1'
      });
    }
    // runs uv; ev({ step, line }) and the download cache size every few seconds ({ step, bytes })
    async _uv(root, uv, args, id, ev) {
      const st = this._aiJob;
      if (st && st.stopped) throw Object.assign(new Error('Stopped'), { stopped: true });
      const cache = path.join(root, 'cache');
      let busy = false;
      const poll = setInterval(async () => { if (busy) return; busy = true; try { ev({ step: id, bytes: await dirSizeAsync(cache) }); } finally { busy = false; } }, 3000);
      const job = runLines(uv, args, { env: this._uvEnv(root) }, l => ev({ step: id, line: l.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '') }));
      if (st) st.cancel = job.cancel;
      try {
        const r = await job.promise;
        if (r.code !== 0) throw new Error(lastLine(r.tail) || ('uv exit code ' + r.code));
        return r;
      } finally { clearInterval(poll); if (st) st.cancel = null; }
    }
    /* opts: { root, models: ['siglip', 'depth:vits', …], torch: 'cu128' | 'cpu' …, uvPath, packages }
       onEv({ step, msg, line, bytes, pct, gpu, done }) – steps: gpu, uv, python, torch, packs, ffprobe, model:<id>, done */
    async aiInstall(opts, onEv) {
      opts = opts || {};
      const ev = o => { if (onEv) try { onEv(o); } catch (e) { /* ignore */ } };
      if (this._aiJob) throw new Error('An AI install is already running');
      const st = this._aiJob = { stopped: false, cancel: null };
      const guard = () => { if (st.stopped) throw Object.assign(new Error('Stopped'), { stopped: true }); };
      const root = opts.root || this.aiRoot();
      try {
        await fsp.mkdir(root, { recursive: true });
        const free = this.freeSpace(root);
        if (free !== null && free < (opts.needBytes || 9e9)) throw new Error('Not enough space on that drive (' + (free / 1e9).toFixed(1) + ' GB free, about ' + Math.round((opts.needBytes || 9e9) / 1e9) + ' GB needed)');
        ev({ step: 'gpu', msg: 'Looking at the graphics card …' });
        const gpu = opts.torch ? { name: '', driver: '', torch: opts.torch } : await detectGpu();
        ev({ step: 'gpu', done: true, gpu });
        guard();
        ev({ step: 'uv', msg: 'Getting the installer (uv) …' });
        const uv = await this._getUv(root, opts);
        ev({ step: 'uv', done: true });
        const py = venvPython(root);
        guard();
        ev({ step: 'python', msg: 'Python 3.12 …' });
        if (!exists(py)) await this._uv(root, uv, ['venv', path.join(root, 'venv'), '--python', '3.12'], 'python', ev);
        ev({ step: 'python', done: true });
        guard();
        ev({ step: 'torch', msg: 'PyTorch' + (gpu.torch === 'cpu' ? ' (CPU – no NVIDIA card found)' : ' for ' + (gpu.name || 'the GPU') + ' (' + gpu.torch + ')') + ' – the big part, ≈ 2.5 GB …' });
        await this._uv(root, uv, ['pip', 'install', '--python', py].concat(opts.torchPackages || ['torch', 'torchvision'], ['--index-url', opts.torchIndex || TORCH_INDEX + gpu.torch]), 'torch', ev);
        ev({ step: 'torch', done: true });
        guard();
        ev({ step: 'packs', msg: 'AI parts (search, upscale, depth map, scene cut) …' });
        await this._uv(root, uv, ['pip', 'install', '--python', py].concat(opts.packages || [AI_PACKS, 'huggingface_hub']), 'packs', ev);
        writeJsonSync(path.join(root, 'install.json'), { date: new Date().toISOString(), torch: gpu.torch, gpu: gpu.name, driver: gpu.driver, panel: this.version });
        await this._aiNotePackages(root, uv, py);
        if (root !== aiRootOf({})) { this.settings.aiRoot = root; this.saveSettings(); }
        this._envC = null; this._toolC = null;
        ev({ step: 'packs', done: true });
        guard();
        ev({ step: 'ffprobe', msg: 'ffprobe …' });
        try { await this.ensureFfprobe(); ev({ step: 'ffprobe', done: true }); } catch (e) { ev({ step: 'ffprobe', done: true, warn: e.message }); }
        for (const id of opts.models || []) {
          guard();
          ev({ step: 'model:' + id, msg: 'Model ' + id + ' …' });
          await this.aiModelCmd('download', id, { onEv: e => ev(Object.assign({ step: 'model:' + id }, e)) });
          ev({ step: 'model:' + id, done: true });
        }
        if (!opts.keepCache) { ev({ step: 'clean', msg: 'Tidying up …' }); try { rmrf(path.join(root, 'cache')); } catch (e) { /* ignore */ } }
        ev({ step: 'done', done: true });
        this.emit('ai');
        return { root, gpu };
      } finally {
        this._aiJob = null;
      }
    }
    aiInstallRunning() { return !!this._aiJob; }
    aiInstallStop() {
      const st = this._aiJob || this._modelJob;
      if (!st) return;
      st.stopped = true;
      if (st.cancel) st.cancel();
    }
    // the models (list / download <id> / delete <id> / check) – in whichever AI Python is used
    async aiModelCmd(cmd, id, opts) {
      opts = opts || {};
      const env = opts.env || this.aiEnv(true);
      if (!env) throw new Error('No AI installed');
      const script = path.join(this.extPath || '', 'ai', 'library_models.py');
      const args = ['-u', script, cmd].concat(id ? [id] : [], opts.force ? ['--force'] : []);
      const job = runLines(env.python, args, { env: aiProcEnv(Object.assign({}, env, { model: this.aiModel() }), this.binDirs()) }, (l, stream) => {
        const m = stream === 'err' && /^PROGRESS\|(\d+)\|(.*)$/.exec(l);
        if (m && opts.onEv) opts.onEv({ pct: +m[1], msg: m[2] });
      });
      const prev = this._aiJob;
      if (prev) prev.cancel = job.cancel; else this._modelJob = { stopped: false, cancel: job.cancel };
      try {
        const r = await job.promise;
        let j = null;
        try { j = JSON.parse(String(r.out).trim().split(/\r?\n/).pop()); } catch (e) { /* ignore */ }
        if (!j) throw new Error(lastLine(r.tail) || 'The AI Python did not answer');
        if (!j.ok) throw new Error(j.error || 'failed');
        if (cmd !== 'list' && cmd !== 'check') { this._envC = null; this._toolC = null; }
        return j;
      } finally { if (!prev) this._modelJob = null; }
    }
    // own environment only: which packages have newer versions
    async aiOutdated() {
      const own = this.aiOwn();
      if (!own) return null;
      const uv = path.join(own.root, 'uv', IS_WIN ? 'uv.exe' : 'uv');
      if (!exists(uv)) return null;
      const r = await runEnv(uv, ['pip', 'list', '--outdated', '--format', 'json', '--python', own.python], this._uvEnv(own.root), 120000);
      let list = [];
      try { list = JSON.parse(String(r.out).trim() || '[]'); } catch (e) { throw new Error(lastLine(r.err) || 'uv pip list failed'); }
      const care = /^(torch|torchvision|transformers|amverge|spandrel|transnetv2-pytorch|huggingface-hub|huggingface_hub|opencv-python-headless|onnxruntime)$/i;
      return list.filter(x => care.test(x.name)).map(x => ({ name: x.name, version: x.version, latest: x.latest_version }));
    }
    // own environment only: newer PyTorch (same CUDA build) and newer AI parts
    /* Which packages (and versions) the AI really has: written into <root>/packages.txt after an install or an
       update. Nothing reads it yet – it is what a fixed, checksummed list of the AI's packages can be made from. */
    async _aiNotePackages(root, uv, py) {
      try {
        const r = await runEnv(uv, ['pip', 'freeze', '--python', py], this._uvEnv(root), 120000);
        if (r.code === 0 && r.out.trim()) writeTextSync(path.join(root, 'packages.txt'), r.out);
      } catch (e) { /* only a note */ }
    }
    async aiUpdatePackages(onEv) {
      const own = this.aiOwn();
      if (!own) throw new Error('Only the panel\'s own AI can be updated here (AMVerge updates its own)');
      if (this._aiJob) throw new Error('An AI install is already running');
      const ev = o => { if (onEv) onEv(o); };
      this._aiJob = { stopped: false, cancel: null };
      try {
        const uv = await this._getUv(own.root);
        const flavor = (own.info && own.info.torch) || (await detectGpu()).torch;
        ev({ step: 'torch', msg: 'PyTorch …' });
        await this._uv(own.root, uv, ['pip', 'install', '--upgrade', '--python', own.python, 'torch', 'torchvision', '--index-url', TORCH_INDEX + flavor], 'torch', ev);
        ev({ step: 'packs', msg: 'AI parts …' });
        await this._uv(own.root, uv, ['pip', 'install', '--python', own.python, AI_PACKS, 'huggingface_hub', '--upgrade-package', 'amverge', '--upgrade-package', 'transformers', '--upgrade-package', 'huggingface_hub', '--upgrade-package', 'spandrel', '--upgrade-package', 'transnetv2-pytorch'], 'packs', ev);
        try { rmrf(path.join(own.root, 'cache')); } catch (e) { /* ignore */ }
        await this._aiNotePackages(own.root, uv, own.python);
        const info = Object.assign({}, own.info, { updated: new Date().toISOString() });
        writeJsonSync(path.join(own.root, 'install.json'), info);
        this._envC = null; this._toolC = null;
        ev({ step: 'done', done: true });
      } finally { this._aiJob = null; }
    }
    /* Only what "Install AI" put there goes, not the folder as a whole: it can be a folder that was typed in and
       holds other things too. The folder itself goes when nothing else is left in it. */
    async aiUninstall() {
      const own = this.aiOwn();
      if (!own) return false;
      this.aiStop();
      await new Promise(r => setTimeout(r, 500));
      for (const n of AI_OWN_PARTS) rmrf(path.join(own.root, n));
      try { fs.rmdirSync(own.root); } catch (e) { /* something else is in it: that stays */ }
      if (this.settings.aiRoot) { delete this.settings.aiRoot; this.saveSettings(); }
      this._envC = null; this._toolC = null;
      this.emit('ai');
      return true;
    }

    /* ---------- Scene cut: where the scenes change (TransNetV2 like AMVerge, or ffmpeg's scene filter) ----------
       Everything in frame numbers (counted from 0 the way ffmpeg decodes them) – seconds get rounded, and a cut
       one frame off leaves a 1-frame clip. Result: { cutFrames: [first frame of every scene but the first], total, fps, duration } */
    sceneDetect(file, opts, onEv) {
      opts = opts || {};
      if (opts.method === 'ffmpeg') return this._sceneFf(file, opts, onEv);
      const env = this.toolsPython();
      let job = null, stopped = false;
      const promise = (async () => {
        if (!env) throw new Error('No AI installed – Settings › AI › Install AI, or use “Simple (no AI)”');
        const script = path.join(this.extPath || '', 'ai', 'library_scenes.py');
        let fr = null;
        job = runLines(env.python, ['-u', script, file, '--threshold', String(opts.threshold || 0.5)], { env: aiProcEnv(env, this.binDirs()) }, (l, stream) => {
          if (stream !== 'err' || !onEv) return;
          let m = /^FRAMES\|(\d+)\|(\d+)/.exec(l);
          if (m) { fr = { done: +m[1], total: +m[2] }; return; }
          m = /^PROGRESS\|(\d+)\|(.*)$/.exec(l);
          if (m) onEv(Object.assign({ phase: 'detect', pct: +m[1], msg: m[2] }, fr || {}));
        });
        if (stopped) job.cancel();
        const r = await job.promise;
        let j = null;
        try { j = JSON.parse(String(r.out).trim().split(/\r?\n/).pop()); } catch (e) { /* ignore */ }
        if (!j) throw new Error(lastLine(r.tail) || 'Scene detection did not answer');
        if (!j.ok) throw new Error(j.error);
        const fps = j.fps || opts.fps || 0;
        const scenes = j.scenes || [];
        const duration = scenes.length ? scenes[scenes.length - 1][1] : 0;
        let cutFrames, total = j.total || 0;
        if (j.frames && j.frames.length) {
          cutFrames = j.frames.slice(1).map(x => x[0]);
          if (!total) total = j.frames[j.frames.length - 1][1] + 1;
        } else {
          cutFrames = scenes.slice(1).map(x => Math.round(x[0] * (fps || 24)));
          if (!total) total = Math.round(duration * (fps || 24));
        }
        return { cutFrames, total, fps, duration: duration || (fps ? total / fps : 0) };
      })();
      return { promise, cancel: () => { stopped = true; if (job) job.cancel(); } };
    }
    _sceneFf(file, opts, onEv) {
      const th = opts.threshold ? Math.max(0.1, Math.min(0.9, 0.15 + opts.threshold * 0.4)) : 0.35;
      let dur = 0, fps = 0, frame = 0, last = 0;
      const cuts = [];
      // setpts=N: showinfo's pts is then the frame number itself
      // every frame goes on (frame= counts them all), the selected ones are printed on the side
      const fc = '[0:v:0]setpts=N,split[a][b];[a]select=\'gt(scene\\,' + th.toFixed(2) + ')\',showinfo,nullsink;[b]null[o]';
      const job = runLines(this.ff ? this.ff.path : 'ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-filter_complex', fc, '-map', '[o]', '-f', 'null', '-', '-progress', 'pipe:1', '-nostats'], {}, (l, st) => {
        let m;
        if (st === 'err') {
          if (!dur && (m = /Duration: (\d+):(\d+):([\d.]+)/.exec(l))) dur = +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]);
          if (!fps && /Stream #.*Video:/.test(l) && (m = /([\d.]+) fps/.exec(l) || /([\d.]+) tbr/.exec(l))) fps = parseFloat(m[1]);
          if ((m = /\bn:\s*\d+\s+pts:\s*(\d+)/.exec(l))) cuts.push(+m[1]);
          return;
        }
        if ((m = /^frame=(\d+)/.exec(l))) {
          frame = +m[1];
          const now = Date.now();
          if (onEv && now - last > 200) {
            last = now;
            const total = dur && fps ? Math.round(dur * fps) : 0;
            onEv({ phase: 'detect', pct: total ? Math.min(99, frame / total * 100) : 0, msg: 'Finding cuts', done: frame, total, found: cuts.length });
          }
        }
      });
      const promise = job.promise.then(r => {
        if (r.code !== 0) throw new Error(lastLine(r.tail));
        const total = frame || (dur && fps ? Math.round(dur * fps) : 0);
        return { cutFrames: cuts.filter(f => f > 0), total, fps, duration: dur || (fps ? total / fps : 0) };
      });
      return { promise, cancel: job.cancel };
    }
    // videos among these assets that have only one frame (or none) – scene cut leftovers
    async oneFrameClips(list) {
      const out = [];
      let i = 0;
      for (const a of list) {
        if (a.type !== 'video') continue;
        let n = videoFrameCount(a.path);
        if (n === null) { const m = this.meta(a) || {}; if (m.dur > 0) n = Math.round(m.dur * (m.fps || 24)); }
        if (n !== null && n <= 1) out.push({ a, frames: n });
        if (++i % 40 === 0) await new Promise(r => setTimeout(r, 0)); // the panel stays responsive
      }
      return out;
    }
    // into the Recycle Bin on Windows / the Trash on macOS (a mistake can be undone there)
    // the same file twice (copied, other name): its size + 3 × 64 KB (start, middle, end) – fast, also over the network
    async quickHash(p) {
      const fd = await fsp.open(p, 'r');
      try {
        const st = await fd.stat(), n = 65536, h = crypto.createHash('sha1');
        h.update(String(st.size));
        for (const pos of [0, Math.max(0, Math.floor(st.size / 2) - n / 2), Math.max(0, st.size - n)]) {
          const b = Buffer.alloc(Math.max(0, Math.min(n, st.size - pos)));
          if (b.length) { await fd.read(b, 0, b.length, pos); h.update(b); }
        }
        return h.digest('hex');
      } finally { await fd.close(); }
    }
    /* every file of an asset on disk: the file (each frame of a sequence) and what lies beside it for it only – its
       picture (AMVerge: clip_0001.jpg next to clip_0001.mp4, or name.preview.jpg) and its preview video */
    filesOfAsset(a) {
      const out = [];
      if (a.type === 'sequence' && a.seq && a.seq.pattern) {
        for (let n = a.seq.start; n <= a.seq.end; n++) {
          const f = a.seq.pattern.replace(/%0?(\d*)d/, (m, w) => String(n).padStart(+w || 0, '0')).replace(/%%/g, '%');
          if (exists(f)) out.push(f);
        }
      } else out.push(a.path);
      const mine = p => { const b = path.basename(p).toLowerCase(), st = stem(path.basename(a.path)).toLowerCase(), nm = String(a.name || '').toLowerCase(); return b.indexOf(st + '.') === 0 || (!!nm && b.indexOf(nm + '.') === 0); };
      if (a.side) ['thumb', 'video'].forEach(k => { if (a.side[k] && mine(a.side[k]) && out.indexOf(a.side[k]) < 0) out.push(a.side[k]); });
      return out;
    }
    // deleted from disk (Recycle Bin on Windows, Trash on macOS) with what belongs to them; their thumbnails in the panel's own
    // folder go after the next scan by themselves -> { files, n, gone: [keys] }
    async deleteAssets(list) {
      const files = [];
      list.forEach(a => this.filesOfAsset(a).forEach(f => { if (files.indexOf(f) < 0) files.push(f); }));
      const n = await this.trashFiles(files);
      return { files: files.length, n, gone: list.filter(a => !exists(a.type === 'sequence' && a.seq ? a.seq.mid : a.path)).map(a => a.key) };
    }
    async trashFiles(paths) {
      paths = paths.filter(p => exists(p));
      if (!paths.length) return 0;
      if (IS_MAC) return macTrash(paths);
      // (Linux: no After Effects there – only the tests come by here)
      if (!IS_WIN) { let n = 0; paths.forEach(p => { try { fs.unlinkSync(p); n++; } catch (e) { /* ignore */ } }); return n; }
      const list = path.join(os.tmpdir(), 'aelib-trash-' + Date.now() + '.txt');
      fs.writeFileSync(list, paths.join('\r\n'), 'utf8');
      try {
        const ps = "$ErrorActionPreference='Continue'; Add-Type -AssemblyName Microsoft.VisualBasic; $n=0; " +
          "foreach ($p in [IO.File]::ReadAllLines('" + list.replace(/'/g, "''") + "', [Text.Encoding]::UTF8)) { if ($p -and (Test-Path -LiteralPath $p)) { " +
          "try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin'); $n++ } catch { } } }; Write-Output $n";
        const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 600000);
        const n = parseInt(String(r.out).trim().split(/\r?\n/).pop(), 10);
        return isNaN(n) ? paths.filter(p => !exists(p)).length : n;
      } finally { try { fs.unlinkSync(list); } catch (e) { /* ignore */ } }
    }
    /* A scene cut that stopped (Stop, an error, After Effects closed) continues where it stopped. It works in a
       folder next to the clips (.library-cut-<name>-<id>, hidden) that keeps the cuts it found and every finished
       piece; the next run with the same video and settings cuts on from the first piece that isn't finished –
       pieces ffmpeg is still writing are not in its list yet. Other settings, or another file: it starts again. */
    sceneWorkDir(file, dir) {
      return path.join(dir, '.library-cut-' + safeName(stem(path.basename(file))).slice(0, 40) + '-' + crypto.createHash('sha1').update(normKey(file)).digest('hex').slice(0, 8));
    }
    _cutState(w, file, key) {
      let st = null, f = null;
      try { st = JSON.parse(fs.readFileSync(path.join(w, 'state.json'), 'utf8')); f = fs.statSync(file); } catch (e) { return null; }
      if (!st || st.v !== 1 || st.key !== key || st.size !== f.size || Math.round(st.mtime) !== Math.round(f.mtimeMs) || !st.plan || !Array.isArray(st.runs)) return null;
      return st;
    }
    _cutSave(w, st) { fs.writeFileSync(path.join(w, 'state.json'), JSON.stringify(st)); }
    // how far the runs before got: the pieces 1 … n are there -> { n, frame } (frame: where the next run starts)
    _cutDone(w, st, starts, total) {
      const have = new Set();
      st.runs.forEach(r => {
        let t = '';
        try { t = fs.readFileSync(path.join(w, r.list), 'utf8'); } catch (e) { return; }
        t.split(/\r?\n/).forEach(l => { const m = /(?:^|[\\/])p_(\d+)\.[^,]*,/.exec(l); if (m) have.add(+m[1]); });
      });
      let n = 0;
      const size = k => { try { return fs.statSync(path.join(w, 'p_' + String(k).padStart(5, '0') + st.ext)).size; } catch (e) { return 0; } };
      while (n < starts.length && have.has(n + 1) && size(n + 1) > 0) n++;
      /* the last one can be cut short: an ffmpeg that is asked to stop (not killed) closes the piece it writes and
         lists it – it is made again unless it has all its frames */
      for (let k = 0; k < 2 && n > 0; k++) {
        const want = (n < starts.length ? starts[n] : total) - starts[n - 1], got = videoFrameCount(path.join(w, 'p_' + String(n).padStart(5, '0') + st.ext));
        if (got === want) break;
        n--;
      }
      return { n, frame: n < starts.length ? starts[n] : total };
    }
    // an unfinished cut of this video with these settings -> { plan, fps, frame, total, pct } or null
    sceneResume(file, dir, key) {
      const w = this.sceneWorkDir(file, dir), st = this._cutState(w, file, key);
      if (!st) return null;
      const b = cutBounds(st.plan, st.exact), d = st.exact ? this._cutDone(w, st, b.starts, b.total) : { n: 0, frame: 0 };
      return { plan: st.plan, fps: st.fps, frame: d.frame, total: b.total, pct: b.total ? Math.min(99, d.frame / b.total * 100) : 0 };
    }
    // start over: the unfinished cut goes
    sceneDiscard(file, dir) { try { rmrf(this.sceneWorkDir(file, dir)); } catch (e) { /* not there */ } }
    // clips already there from an earlier cut of this video (name_0001.mp4 …)
    sceneClipsIn(dir, name, exact, file) {
      const ext = exact === false ? (path.extname(file || '') || '.mp4') : '.mp4';
      const base = safeName(name);
      const re = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_\\d{4,}' + ext.replace('.', '\\.') + '$', 'i');
      try { return fs.readdirSync(dir).filter(n => re.test(n)).map(n => path.join(dir, n)); } catch (e) { return []; }
    }
    /* One file per scene. plan: { ranges: [[first, end), …] the scenes to keep in frames, total }.
       Exact: new H.264 with a keyframe on every cut frame, split by frame number – dropped frames (1-frame scenes)
       become their own pieces and are deleted. Fast: copied, the cuts land on the next keyframe.
       All audio tracks of the source are kept, with their names and languages.
       Returns { files, removed } – the clips are numbered name_0001 … without gaps. */
    cutScenes(file, plan, opts, onEv) {
      opts = opts || {};
      let job = null, stopped = false;
      const promise = (async () => {
        if (!this.ff) throw new Error('ffmpeg is needed');
        const exact = opts.exact !== false;
        const fps = opts.fps || 24;
        const { ranges, total, B, starts } = cutBounds(plan, exact);
        await fsp.mkdir(opts.dir, { recursive: true });
        const ext = exact ? '.mp4' : (path.extname(file) || '.mp4');
        const base = safeName(opts.name || stem(path.basename(file)));
        /* with opts.key: the work folder stays when the cut stops, and a run with the same key goes on from there
           (stream copy can't start on a cut – it only keeps the cuts it found) */
        let tmp, st = null, from = 0, ok = false;
        if (opts.key) {
          tmp = this.sceneWorkDir(file, opts.dir);
          st = this._cutState(tmp, file, opts.key);
          if (st && (!exact || !st.exact || JSON.stringify(st.plan.ranges) !== JSON.stringify(plan.ranges))) st = null;
          if (st) from = this._cutDone(tmp, st, starts, total).frame;
          else {
            rmrf(tmp);
            await fsp.mkdir(tmp, { recursive: true });
            setHidden(tmp, true);
            const f = fs.statSync(file);
            st = { v: 1, key: opts.key, size: f.size, mtime: f.mtimeMs, fps, exact, ext, plan, runs: [] };
            this._cutSave(tmp, st);
          }
        } else tmp = await fsp.mkdtemp(path.join(opts.dir, '.library-cut-'));
        if (from && onEv) onEv({ phase: 'cut', pct: total ? Math.min(99, from / total * 100) : 0, msg: 'Continuing where it stopped', done: from, total, resumed: from });
        try {
          /* A video longer than an hour is cut in parts of at most about an hour (a 2-hour film: 2 × 1 hour), each
             starting exactly on a cut – decoded from the keyframe before, so it stays frame-exact – and numbering its
             pieces on from the part before. A part with very many cuts is split further: Windows allows a command
             line of 32 767 characters, and the list of its cut frames would be longer (“spawn ENAMETOOLONG”). */
          const tree = t => t.length === 1 ? t[0] : '(' + tree(t.slice(0, t.length >> 1)) + '+' + tree(t.slice(t.length >> 1)) + ')';
          const runArgs = (vs, part, kfMode) => {
            const Bp = B.filter(f => f > part.s && f < part.e).map(f => f - part.s);
            // a keyframe on every cut frame. ffmpeg 7+ allows expressions only 100 levels deep, so the sum of
            // eq(n,…) is built as a balanced tree ((a+b)+(c+d)) – a plain a+b+c+… fails with "Cannot allocate memory"
            const kfExpr = Bp.length ? 'expr:' + tree(Bp.map(f => 'eq(n,' + f + ')')) : '';
            // the other way: a list of times, half a frame early so each lands on its frame
            const kfTimes = Bp.map(f => ((f - 0.5) / fps).toFixed(5)).join(',');
            const kf = kfMode === 'times' || kfExpr.length + Bp.length * 7 > 26000 ? kfTimes : kfExpr;
            const enc = exact
              ? ['-c:v', 'libx264', '-preset', opts.preset || 'medium', '-crf', String(opts.crf || 16), '-pix_fmt', 'yuv420p'].concat(kf ? ['-force_key_frames', kf] : [], ['-c:a', 'aac', '-b:a', '192k'])
              : ['-c', 'copy'];
            const seek = part.s > 0 ? ['-ss', ((part.s - 0.25) / fps).toFixed(6)] : [];
            const lim = part.e < total ? ['-frames:v', String(part.e - part.s), '-t', ((part.e - part.s) / fps).toFixed(6)] : [];
            // every audio track goes along (e.g. RawPrep's AI version + original + other languages), with its name and language
            return { kfExpr, args: ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'].concat(seek, ['-i', file, '-map', '0:v:0', '-map', '0:a?'], vs, enc, lim,
              ['-f', 'segment', '-segment_list', part.list, '-segment_list_type', 'csv', '-reset_timestamps', '1', '-segment_start_number', String(part.no)],
              Bp.length ? ['-segment_frames', Bp.join(',')] : ['-segment_time', '999999'],
              ['-progress', 'pipe:1', '-nostats', path.join(tmp, 'p_%05d' + ext)]) };
          };
          const cmdLen = a => a.reduce((t, x) => t + String(x).length + 3, 0);
          const HOUR = Math.round(3600 * fps);
          let bounds = [from];
          // stream copy can't start a part exactly on a cut – it stays one run
          if (exact && total - from > HOUR && B.length) {
            const n = Math.ceil((total - from) / HOUR);
            for (let k = 1; k < n; k++) {
              const t = from + Math.round((total - from) * k / n), prev = bounds[bounds.length - 1];
              let best = null;   // the cut nearest to it, so every scene stays whole
              for (const f of B) if (f > prev && (best === null || Math.abs(f - t) < Math.abs(best - t))) best = f;
              if (best !== null) bounds.push(best);
            }
          }
          bounds = Array.from(new Set(bounds)).sort((x, y) => x - y);
          let parts = from >= total ? [] : bounds.map((b, i) => ({ s: b, e: i + 1 < bounds.length ? bounds[i + 1] : total }));
          if (exact) {
            // a part whose list of cuts would make the command too long: in pieces of a few hundred cuts
            const fine = [];
            for (const pt of parts) {
              const st = starts.filter(f => f >= pt.s && f < pt.e);
              if (cmdLen(runArgs([], { s: pt.s, e: pt.e, no: 1, list: 'x' }).args) <= 24000) { fine.push(pt); continue; }
              let per = 400;
              while (per > 25 && st.length > per && cmdLen(runArgs([], { s: st[0], e: st[per], no: 1, list: 'x' }).args) > 24000) per >>= 1;
              for (let i = 0; i < st.length; i += per) fine.push({ s: st[i], e: i + per < st.length ? st[i + per] : pt.e });
            }
            parts = fine;
          }
          // the pieces of each part are numbered on from the part before
          const run0 = st ? st.runs.length : 0;
          parts.forEach((pt, i) => { pt.no = starts.indexOf(pt.s) + 1; pt.list = path.join(tmp, st ? 'list_' + (run0 + i) + '.csv' : parts.length > 1 ? 'list_' + i + '.csv' : 'list.csv'); });
          let last = 0;
          const go = (vs, part, kfMode) => {
            job = runLines(this.ff.path, runArgs(vs, part, kfMode).args, {}, (l, st) => {
              const m = st === 'out' && /^frame=(\d+)/.exec(l);
              if (!m || !onEv) return;
              const fr = part.s + +m[1], now = Date.now();
              if (now - last < 200) return;
              last = now;
              let clip = 0;
              for (let i = 0; i < ranges.length && ranges[i][0] <= fr; i++) clip = i + 1;
              onEv({ phase: 'cut', pct: total ? Math.min(99, fr / total * 100) : 0, msg: 'Cutting', done: fr, total, clip: Math.max(1, clip), clips: ranges.length });
            });
            if (stopped) job.cancel();
            return job.promise;
          };
          let vs = exact ? ['-fps_mode', 'passthrough'] : [], kfMode = '';
          for (const part of parts) {
            if (stopped) throw Object.assign(new Error('Stopped'), { stopped: true });
            // noted before it starts: what it finished counts for the next run, even if this one is cut off
            if (st) { st.runs.push({ s: part.s, no: part.no, list: path.basename(part.list) }); this._cutSave(tmp, st); }
            let r = await go(vs, part, kfMode);
            if (r.code !== 0 && exact && /fps_mode/.test(r.tail)) { vs = ['-vsync', 'passthrough']; r = await go(vs, part, kfMode); } // ffmpeg before 5.1
            // an ffmpeg that doesn't take the expression: the list of times
            if (r.code !== 0 && exact && !kfMode && !stopped && /force_key_frames|expression|allocate memory/i.test(r.tail)) { kfMode = 'times'; r = await go(vs, part, kfMode); }
            if (r.code !== 0) throw new Error(lastLine(r.tail));
          }
          if (onEv) onEv({ phase: 'check', pct: 100, msg: 'Checking the clips', done: total, total });
          // the pieces, in order, with their length (times of a later run count from where it started)
          let segs = [];
          if (st && exact) {
            // a cut that can go on over several runs: piece n is the scene (or dropped frames) from starts[n-1]
            starts.forEach((s0, i) => { const name = 'p_' + String(i + 1).padStart(5, '0') + ext; if (exists(path.join(tmp, name))) segs.push({ name, s: s0, e: i + 1 < starts.length ? starts[i + 1] : total, len: (i + 1 < starts.length ? starts[i + 1] : total) - s0 }); });
          } else try {
            for (const part of parts) {
              segs = segs.concat(fs.readFileSync(part.list, 'utf8').split(/\r?\n/).filter(Boolean).map(l => {
                const c = l.split(','), e = parseFloat(c.pop()), s = parseFloat(c.pop());
                return { name: c.join(','), s: part.s + Math.round(s * fps), e: part.s + Math.round(e * fps), len: Math.round((e - s) * fps) };
              }));
            }
          } catch (e) { segs = []; /* no list: by the files */ }
          if (!segs.length) segs = fs.readdirSync(tmp).filter(n => /^p_\d+/.test(n)).sort().map(n => ({ name: n, len: 99 }));
          const byPlan = exact && segs.length === starts.length;
          const keep = [], gone = [];
          segs.forEach((g, i) => {
            const p = path.join(tmp, g.name);
            if (!exists(p)) return;
            // exact: a piece is a scene to keep when it starts where one starts; dropped frames are pieces of their own
            const sc = byPlan ? ranges.find(x => x[0] === starts[i]) : null;
            let ok = byPlan ? !!sc : true;
            if (opts.drop1 && g.len <= 1) ok = false;
            // and what really is in the file: a clip with a single frame goes, whatever the plan said
            if (ok && opts.drop1) { const n = videoFrameCount(p); if (n !== null && n <= 1) ok = false; }
            if (ok) keep.push({ p, s: sc ? sc[0] : g.s, e: sc ? sc[1] : g.e }); else gone.push(p);
          });
          gone.forEach(p => { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } });
          const clips = [];
          keep.forEach((k, i) => {
            const dst = path.join(opts.dir, base + '_' + String(i + 1).padStart(4, '0') + ext);
            try { fs.unlinkSync(dst); } catch (e) { /* not there */ }
            fs.renameSync(k.p, dst);
            clips.push({ path: dst, s: k.s, e: k.e });
          });
          ok = true;
          return { files: clips.map(c => c.path), clips, removed: gone.length, resumed: from };
        } finally {
          // stopped or failed with a key: everything stays for the next run
          if (ok || !opts.key) { try { rmrf(tmp); } catch (e) { /* ignore */ } }
        }
      })();
      return { promise, cancel: () => { stopped = true; if (job) job.cancel(); } };
    }

    /* ---------- Color correct: where each of R, G, B really starts and ends (for a Levels effect) ----------
       frames: [{ path, t }] (t = seconds in the file). Returns { r: [lo, hi], g, b } as 0..1 plus the pixel count.
       tail: share of the pixels on each end that may be cut (a few stray pixels shouldn't decide). */
    async analyzeLevels(frames, tail) {
      if (!this.ff) throw new Error('ffmpeg is needed for Color correct');
      const H = [new Float64Array(256), new Float64Array(256), new Float64Array(256)];
      let total = 0, usedFrames = 0;
      const info = async p => {
        // the same RGB After Effects shows: HD video as Rec.709, TV range expanded to full
        const r = await run(this.ff.path, ['-hide_banner', '-nostdin', '-i', p], 20000);
        const line = (/Stream #[^\n]*Video:[^\n]*/.exec(r.err) || [''])[0];
        const d = /[ ,](\d{2,5})x(\d{2,5})(?=[\s,\[]|$)/.exec(line);
        if (!d) throw new Error(lastLine(r.err) || 'Could not read the picture');
        const iw = +d[1], ih = +d[2];
        // analysed at most 960 px wide; nearest neighbour keeps the pixel values as they are
        const w = Math.max(2, Math.min(960, iw) & ~1), h = Math.max(2, Math.round(ih * w / iw / 2) * 2);
        let vf = 'scale=' + w + ':' + h + ':flags=neighbor';
        const m = /\b(yuv[a-z0-9]*|nv12|p010\w*)\(([^)]*)\)/.exec(line);
        if (m) {
          const tags = m[2];
          const mat = /bt2020/.test(tags) ? 'bt2020' : /bt709/.test(tags) ? 'bt709' : /bt470bg|smpte170m|bt601/.test(tags) ? 'bt601' : (ih >= 720 ? 'bt709' : 'bt601');
          const rng = /\bpc\b/.test(tags) || /^yuvj/.test(m[1]) ? 'full' : 'tv';
          vf += ':in_color_matrix=' + mat + ':in_range=' + rng + ':out_range=full';
        }
        return { vf: vf + ',format=rgb24', w, h };
      };
      const infos = new Map();
      const DARK = 24;
      const dark = (b, i) => b[i] <= DARK && b[i + 1] <= DARK && b[i + 2] <= DARK;
      const one = async f => {
        if (!infos.has(f.path)) infos.set(f.path, info(f.path));
        const { vf, w, h } = await infos.get(f.path);
        const args = ['-hide_banner', '-nostdin', '-loglevel', 'error'].concat(f.t > 0.001 ? ['-ss', f.t.toFixed(3)] : [], ['-i', f.path, '-frames:v', '1', '-vf', vf, '-f', 'rawvideo', 'pipe:1']);
        const buf = await runBuf(this.ff.path, args, 60000);
        if (buf.length < w * h * 3) throw new Error('Could not read the picture');
        // a black frame (fade, flash cut) says nothing about the colours: skipped
        let nd = 0;
        for (let i = 0; i < w * h * 3; i += 3) if (dark(buf, i)) nd++;
        if (nd > w * h * 0.9) return;
        // black bars at the edges (letterbox, pillarbox, the dark line many encodes have): not part of the picture
        const rowBar = y => { let n = 0; for (let x = 0; x < w; x++) if (dark(buf, (y * w + x) * 3)) n++; return n >= w * 0.97; };
        let top = 0, bot = 0;
        while (top < h * 0.3 && rowBar(top)) top++;
        while (bot < h * 0.3 && rowBar(h - 1 - bot)) bot++;
        const colBar = x => { let n = 0; for (let y = top; y < h - bot; y++) if (dark(buf, (y * w + x) * 3)) n++; return n >= (h - top - bot) * 0.97; };
        let lef = 0, rig = 0;
        while (lef < w * 0.3 && colBar(lef)) lef++;
        while (rig < w * 0.3 && colBar(w - 1 - rig)) rig++;
        // next to a bar the picture rings (compression, scaling): a few more rows/columns left out
        const M = 3;
        if (top) top += M; if (bot) bot += M; if (lef) lef += M; if (rig) rig += M;
        if (top + bot >= h - 4 || lef + rig >= w - 4) return;
        for (let y = top; y < h - bot; y++) {
          for (let x = lef, i = (y * w + lef) * 3; x < w - rig; x++, i += 3) { H[0][buf[i]]++; H[1][buf[i + 1]]++; H[2][buf[i + 2]]++; }
        }
        total += (h - top - bot) * (w - lef - rig);
        usedFrames++;
      };
      const list = frames.slice(), workers = [];
      for (let w = 0; w < 3; w++) workers.push((async () => { while (list.length) await one(list.shift()); })());
      await Promise.all(workers);
      if (!total) throw new Error(frames.length ? 'Only black frames there' : 'Could not read the picture');
      const cut = total * (tail === undefined ? 0.0002 : tail);
      // where a channel starts/ends: a small group of pixels cut off from the rest by empty values
      // (a burnt-in black line, a few clipped pixels) does not count
      const GAP = 6, SMALL = 0.004, FLAT = 0.03;
      const ends = h => {
        const from = (dir) => {
          let v = dir > 0 ? 0 : 255, acc = 0;
          for (; v >= 0 && v <= 255; v += dir) { acc += h[v]; if (acc > cut) break; }
          for (let guard = 0; guard < 3; guard++) {
            let n = 0, empty = 0, x = v, body = -1, last = v;
            for (; x >= 0 && x <= 255; x += dir) {
              if (h[x] > 0) { if (empty >= GAP) { body = x; break; } n += h[x]; empty = 0; last = x; } else empty++;
            }
            // tiny, or a few values only (a bar/line has one colour) – but never most of the picture
            const span = Math.abs(last - v) + 1;
            if (body < 0 || !(n <= total * SMALL || (span <= 4 && n <= total * FLAT))) break;
            v = body;
          }
          return Math.max(0, Math.min(255, v));
        };
        let lo = from(1), hi = from(-1);
        if (hi <= lo) { lo = 0; hi = 255; }
        return [lo / 255, hi / 255];
      };
      return { r: ends(H[0]), g: ends(H[1]), b: ends(H[2]), pixels: total, frames: usedFrames };
    }
    writeFileSync(p, buf) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(buf)); }
    readFileBuf(p) { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
    /* ---------- Scene packs: clips + their info (tags, ratings, labels, audio track names), thumbnails and
       optionally the AI search index in one file (a ZIP) to share. ---------- */
    // the frame files of an image sequence
    seqFiles(a) { return seqFilesOf(a); }
    /* what goes into a pack: [{ a, files: [{ src, rel }] }] – inside a folder (baseDir) the clips keep their
       subfolders, else they lie side by side (sequences in a folder of their own) */
    packItems(list, baseDir) {
      const used = new Set(), out = [];
      const uniq = rel => {
        let r = rel, i = 2;
        const st = stem(rel), ex = rel.slice(st.length);
        while (used.has(r.toLowerCase())) r = st + '_' + i++ + ex;
        used.add(r.toLowerCase());
        return r;
      };
      for (const a of list) {
        if (!/^(video|image|sequence|audio)$/.test(a.type)) continue;
        const inBase = baseDir && isInside(a.path, baseDir);
        if (a.type === 'sequence') {
          const files = this.seqFiles(a);
          let dir = inBase ? path.relative(baseDir, a.dir).replace(/\\/g, '/') : '';
          if (!inBase || !a.seqFolder) dir = (dir ? dir + '/' : '') + safeName(a.name || 'sequence');
          dir = uniq('clips/' + dir);
          out.push({ a, files: files.map(f => ({ src: f, rel: dir + '/' + path.basename(f) })) });
        } else {
          const rel = uniq('clips/' + (inBase ? path.relative(baseDir, a.path).replace(/\\/g, '/') : path.basename(a.path)));
          out.push({ a, files: [{ src: a.path, rel }] });
        }
      }
      return out;
    }
    // the folder settings (_library.json) inside a folder, for a pack of that folder
    packFolderCfgs(dir) {
      const out = [];
      const walk = (d, rel) => {
        let ents = [];
        try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
        for (const e of ents) {
          if (e.name[0] === '.' || e.name === CACHE_DIR) continue;
          if (e.isDirectory()) walk(path.join(d, e.name), rel ? rel + '/' + e.name : e.name);
          else if (e.name === CONFIG_FILE) out.push({ src: path.join(d, e.name), rel: 'clips/' + (rel ? rel + '/' : '') + CONFIG_FILE });
        }
      };
      walk(dir, '');
      return out;
    }
    // the AI index of a library folder: { model, dim, rows: Map ck -> [sig, start, count], vec }
    _aiIndexOf(root) {
      const dir = this.aiIndexDir(root);
      const j = readJson(path.join(dir, 'index.json'), null);
      if (!j || !Array.isArray(j.rows) || !j.dim) return null;
      const rows = new Map();
      j.rows.forEach(r => rows.set(r[0], [r[1], r[2], r[3]]));
      return { model: j.model, dim: j.dim, rows, vec: path.join(dir, path.basename(j.file || 'vectors.f16')) };
    }
    packInfoOf(items) {
      let bytes = 0, ai = 0;
      const idx = new Map();
      for (const x of items) {
        for (const f of x.files) { try { bytes += fs.statSync(f.src).size; } catch (e) { /* ignore */ } }
        if (!idx.has(x.a.root)) idx.set(x.a.root, this._aiIndexOf(x.a.root));
        const ix = idx.get(x.a.root), r = ix && ix.model === this.aiModel() && ix.rows.get(x.a.ck);
        if (r && r[0] === x.a.sig && r[2] > 0) ai++;
      }
      return { bytes, ai, n: items.length };
    }
    /* o: { file, name, creator, description, tags: [], items (packItems), folders: [{ src, rel }], smaller, ai }
       onEv({ phase: 'convert'|'pack', i, n, name, pct, done, total }) */
    async packCreate(o, onEv) {
      if (this._packJob) throw new Error('A scene pack is being made or unpacked already');
      const ev = x => { if (onEv) try { onEv(x); } catch (e) { /* ignore */ } };
      const job = this._packJob = { stopped: false, cancel: null };
      const guard = () => { if (job.stopped) throw Object.assign(new Error('Stopped'), { stopped: true }); };
      const tmpDir = path.join(os.tmpdir(), 'aelib-pack-' + Date.now().toString(36));
      const zip = new ZipOut(o.file + '.part');
      try {
        const items = o.items.map(x => ({ a: x.a, files: x.files.slice() }));
        // smaller: videos as H.264 first (all audio tracks stay, with their names)
        if (o.smaller) {
          if (!this.ff) throw new Error('ffmpeg is needed for “smaller”');
          fs.mkdirSync(tmpDir, { recursive: true });
          const vids = items.filter(x => x.a.type === 'video');
          for (let i = 0; i < vids.length; i++) {
            guard();
            const x = vids[i], dur = (this.meta(x.a) || {}).dur || 0, out = path.join(tmpDir, i + '.mp4');
            ev({ phase: 'convert', i, n: vids.length, name: x.a.name, pct: 0 });
            const args = PRE.concat(['-i', x.a.path, '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
              '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', out]);
            const r = runLines(this.ff.path, args, {}, l => { const m = /^out_time_(?:ms|us)=(\d+)/.exec(l); if (m && dur) ev({ phase: 'convert', i, n: vids.length, name: x.a.name, pct: Math.min(100, +m[1] / 1e6 / dur * 100) }); });
            job.cancel = r.cancel;
            const res = await r.promise;
            job.cancel = null;
            guard();
            if (res.code !== 0 || !exists(out)) throw new Error('Could not convert ' + x.a.name + ': ' + lastLine(res.tail));
            x.files[0] = { src: out, rel: x.files[0].rel.replace(/\.[^./]+$/, '.mp4'), conv: true };
          }
        }
        guard();
        const clips = [], extra = [], aiRows = [], aiBufs = [];
        let aiDim = 0, aiOff = 0;
        const idx = new Map();
        const model = this.aiModel();
        items.forEach((x, i) => {
          const a = x.a, inf = this.info(a), meta = this.meta(a);
          const conv = x.files[0].conv;
          let size = 0;
          x.files.forEach(f => { try { size += fs.statSync(f.src).size; } catch (e) { /* ignore */ } });
          const c = { file: x.files[0].rel, name: a.name, type: a.type, size };
          if (a.type === 'sequence') c.files = x.files.map(f => f.rel);
          if (inf.tags.length) c.tags = inf.tags;
          if (inf.rating) c.rating = inf.rating;
          const lab = inf.label || labelId(a.cfg && a.cfg.label);
          if (lab) { c.label = lab; const L0 = this.labelOf(lab); if (L0) { c.labelName = L0[1]; c.labelColor = L0[2]; } }
          if (this.isFav(a)) c.fav = true;
          const ti = this.trackChoice(a);
          if (ti !== undefined) c.track = ti;
          if (meta) {
            if (meta.dur) c.dur = meta.dur;
            if (meta.w) { c.w = meta.w; c.h = meta.h; }
            if (meta.fps) c.fps = meta.fps;
            if (Array.isArray(meta.tracks) && meta.tracks.length) c.tracks = meta.tracks.map((t, k) => trackLabel(t, k));
            if (!conv) c.meta = meta;
          }
          const th = this.thumbFor(a);
          if (th && th.path && exists(th.path) && /\.(jpe?g|png|webp)$/i.test(th.path)) { c.thumb = 'thumbs/' + i + path.extname(th.path).toLowerCase(); extra.push({ src: th.path, rel: c.thumb }); }
          const sp = this.stripFor(a);
          if (sp && exists(sp.path)) { c.strip = 'strips/' + i + (/\.webp$/i.test(sp.path) ? '.webp' : '.jpg'); c.sn = sp.n; extra.push({ src: sp.path, rel: c.strip }); }
          if (o.ai) {
            if (!idx.has(a.root)) idx.set(a.root, this._aiIndexOf(a.root));
            const ix = idx.get(a.root), r = ix && ix.model === model && ix.rows.get(a.ck);
            if (r && r[0] === a.sig && r[2] > 0 && (!aiDim || aiDim === ix.dim)) {
              aiDim = ix.dim;
              const len = r[2] * ix.dim * 2, b = Buffer.alloc(len);
              let fd = null;
              try { fd = fs.openSync(ix.vec, 'r'); if (fs.readSync(fd, b, 0, len, r[1] * ix.dim * 2) === len) { aiRows.push([i, aiOff, r[2]]); aiBufs.push(b); aiOff += r[2]; } }
              catch (e) { /* not in the file (yet) */ } finally { if (fd !== null) fs.closeSync(fd); }
            }
          }
          clips.push(c);
        });
        const files = [].concat.apply([], items.map(x => x.files));
        const total = files.concat(extra, o.folders || []).reduce((t, f) => { try { return t + fs.statSync(f.src).size; } catch (e) { return t; } }, 0);
        const info = {
          format: PACK_FORMAT, v: 1, name: o.name || 'Scene pack', creator: o.creator || '', created: new Date().toISOString(), app: APP_NAME + ' ' + this.version,
          description: o.description || '', tags: o.tags || [], smaller: !!o.smaller, note: PACK_NOTE, count: clips.length,
          bytes: files.reduce((t, f) => { try { return t + fs.statSync(f.src).size; } catch (e) { return t; } }, 0),
          clips, folders: (o.folders || []).map(f => f.rel),
          ai: aiRows.length ? { model, dim: aiDim, file: 'ai/vectors.f16', rows: aiRows } : null
        };
        await fsp.mkdir(path.dirname(o.file), { recursive: true });
        await zip.open();
        await zip.addBuffer('scenepack.json', Buffer.from(JSON.stringify(info, null, 1), 'utf8'));
        await zip.addBuffer('READ ME.txt', Buffer.from(info.name + (info.creator ? ' – by ' + info.creator : '') + '\r\n\r\n' + PACK_NOTE + '\r\n\r\n' +
          'Open it with Library for After Effects (drop the file on the panel), or unzip it like any ZIP file.\r\n', 'utf8'));
        if (aiBufs.length) await zip.addBuffer('ai/vectors.f16', Buffer.concat(aiBufs));
        let done = 0, last = 0;
        const tick = name => n => { done += n; const now = Date.now(); if (now - last > 120) { last = now; ev({ phase: 'pack', done, total, name }); } };
        for (const f of extra.concat(o.folders || [])) { guard(); await zip.addFile(f.rel, f.src, tick(''), guard); }
        for (const x of items) for (const f of x.files) { guard(); await zip.addFile(f.rel, f.src, tick(x.a.name), guard); }
        ev({ phase: 'pack', done: total, total, name: '' });
        await zip.finish();
        try { fs.unlinkSync(o.file); } catch (e) { /* ignore */ }
        fs.renameSync(o.file + '.part', o.file);
        return { file: o.file, count: clips.length, bytes: fs.statSync(o.file).size, ai: aiRows.length };
      } catch (e) {
        await zip.abort();
        throw e;
      } finally {
        try { rmrf(tmpDir); } catch (e) { /* ignore */ }
        this._packJob = null;
      }
    }
    packDefaultDir() {
      const d = this.settings.packDir;
      if (d && exists(d)) return d;
      const desk = path.join(os.homedir(), 'Desktop');
      return exists(desk) ? desk : os.homedir();
    }
    packStop() { const j = this._packJob; if (!j) return; j.stopped = true; if (j.cancel) j.cancel(); }
    packBusy() { return !!this._packJob; }
    // { file, info, entries, size, bytes (of the clips) }
    async packOpen(file) {
      const entries = await zipList(file);
      const by = new Map(entries.map(e => [e.name, e]));
      const je = by.get('scenepack.json');
      if (!je) throw new Error('Not a scene pack (scenepack.json is missing)');
      let info;
      try { info = JSON.parse((await zipRead(file, je, 256 * 1024 * 1024)).toString('utf8')); } catch (e) { throw new Error('The pack\'s info can\'t be read: ' + e.message); }
      if (!info || info.format !== PACK_FORMAT || !Array.isArray(info.clips)) throw new Error('Not a scene pack of this panel');
      if (info.clips.length > PACK_MAX_CLIPS) throw new Error('This pack lists more clips than a pack can hold (' + info.clips.length + ')');
      /* Only clips, pictures and sound come out of a pack. An entry that names anything else (a script, a program,
         a project) is left out – "blocked" says how many. */
      let bytes = 0, blocked = 0;
      info.clips = info.clips.map(c => c && typeof c === 'object' ? c : { file: '', name: '' });   // (the AI index counts the clips: the list keeps its order)
      info.clips.forEach(c => {
        const files = Array.isArray(c.files) && c.files.length ? c.files : [c.file];
        c._ok = files.every(packFileOk) && files.length <= 1000000;
        if (!c._ok) { blocked++; return; }
        files.forEach(f => { const e = by.get(f); if (e) bytes += e.usize; });
        c.name = String(c.name === undefined ? '' : c.name).slice(0, 300);
        if (typeof c.thumb !== 'string' || !/^thumbs\/[^\\/]+\.(jpe?g|png|webp)$/i.test(c.thumb)) delete c.thumb;
        if (typeof c.strip !== 'string' || !/^strips\/[^\\/]+\.jpe?g$/i.test(c.strip)) delete c.strip;
      });
      return { file, info, by, size: fs.statSync(file).size, bytes, blocked };
    }
    _packPrevDir(pk) { return path.join(os.tmpdir(), 'aelib-packprev-' + sha(pk.file + pk.size)); }
    // the thumbnail of clip i, unpacked into a temp folder (the list of clips before importing) -> its path, or null
    async packThumb(pk, i) {
      const c = pk.info.clips[i], e = c && c._ok !== false && c.thumb && pk.by.get(c.thumb);
      if (!e || e.usize > 8 * 1024 * 1024) return null;
      const dir = this._packPrevDir(pk), p = path.join(dir, i + path.extname(c.thumb).toLowerCase());
      if (exists(p)) return p;
      try { await fsp.mkdir(dir, { recursive: true }); await zipExtract(pk.file, e, p); return p; } catch (x) { return null; }
    }
    // the first n thumbnails (for the preview before importing)
    async packThumbs(pk, n) {
      const out = [];
      for (let i = 0; i < pk.info.clips.length && out.length < n; i++) {
        const p = await this.packThumb(pk, i);
        if (p) out.push({ path: p, name: pk.info.clips[i].name, label: pk.info.clips[i].label || 0, i });
      }
      return out;
    }
    packPrevClear(pk) { try { rmrf(this._packPrevDir(pk)); } catch (e) { /* ignore */ } }
    /* o: { dest: folder the clips go into, meta: tags/ratings/labels, ai: AI index, addRoot: add dest as a library folder
       when it is in none, skip: Set of clip numbers that stay in the pack }
       onEv({ phase: 'unpack', done, total, name } | { phase: 'finish' }) */
    async packImport(pk, o, onEv) {
      if (this._packJob) throw new Error('A scene pack is being made or unpacked already');
      const ev = x => { if (onEv) try { onEv(x); } catch (e) { /* ignore */ } };
      const job = this._packJob = { stopped: false, cancel: null };
      const guard = () => { if (job.stopped) throw Object.assign(new Error('Stopped'), { stopped: true }); };
      try {
        const info = pk.info, dest = o.dest;
        await fsp.mkdir(dest, { recursive: true });
        const target = rel => { const r = packRel(String(rel).replace(/^clips\//, '')); return r ? path.join.apply(path, [dest].concat(r.split('/'))) : null; };
        let done = 0, last = 0;
        const skip = o.skip && o.skip.size ? o.skip : null;
        const takes = (c, i) => c._ok !== false && !(skip && skip.has(i));
        let total = 0;
        info.clips.forEach((c, i) => { if (takes(c, i)) (c.files || [c.file]).forEach(f => { const e = pk.by.get(f); if (e) total += e.usize; }); });
        // the disk must hold what the pack says it brings
        const free = this.freeSpace(dest);
        if (free !== null && free < total + 64 * 1024 * 1024) throw new Error('Not enough space in ' + dest + ' (the clips need ' + Math.ceil(total / 1048576) + ' MB)');
        total = total || 1;
        const placed = [];   // per clip: its file on disk (first file)
        let skipped = 0, n = 0;
        for (let ci = 0; ci < info.clips.length; ci++) {
          const c = info.clips[ci];
          guard();
          if (!takes(c, ci)) { placed.push(null); continue; }
          const list = (c.files || [c.file]).map(f => ({ e: pk.by.get(f), p: target(f) })).filter(x => x.e && x.p && PACK_EXTS.has(extOf(x.p)));
          if (!list.length) { placed.push(null); continue; }
          for (const x of list) {
            guard();
            // imported before (same size): stays, nothing is unpacked again
            let same = false;
            try { same = fs.statSync(x.p).size === x.e.usize; } catch (e) { /* not there */ }
            if (same) { done += x.e.usize; skipped++; continue; }
            if (exists(x.p)) x.p = await uniquePath(path.dirname(x.p), path.basename(x.p));
            await zipExtract(pk.file, x.e, x.p, b => { done += b; const now = Date.now(); if (now - last > 120) { last = now; ev({ phase: 'unpack', done, total, name: c.name }); } }, guard);
            if (c.mtime) { try { fs.utimesSync(x.p, new Date(), new Date(c.mtime)); } catch (e) { /* ignore */ } }
          }
          placed.push(list[0].p);
          n++;
        }
        // folder settings (blend mode, scale, color of the folders)
        for (const f of info.folders || []) {
          const e = pk.by.get(f), p = typeof f === 'string' ? target(f) : null;
          if (e && p && e.usize <= 1024 * 1024 && path.basename(p) === CONFIG_FILE && !exists(p)) { try { await zipExtract(pk.file, e, p); } catch (x) { /* ignore */ } }
        }
        ev({ phase: 'finish' });
        // a library folder for them
        let root = this.settings.roots.find(r => isInside(dest, r)) || null, added = false;
        if (!root && o.addRoot !== false) { this.addRoot(dest, { scan: true, thumbs: this.settings.newFolderThumbs || 'fast' }); root = dest; added = true; }
        // tags, ratings, labels, the picked audio track
        if (o.meta !== false) {
          const items = this._metaStore().items;
          info.clips.forEach((c, i) => {
            const p = placed[i];
            if (!p) return;
            const k = normKey(p), x = Object.assign({}, items[k] || {});
            if (Array.isArray(c.tags) && c.tags.length) { const t = (x.t || []).slice(); c.tags.forEach(g => { g = String(g).trim(); if (g && !t.some(y => y.toLowerCase() === g.toLowerCase())) t.push(g); }); x.t = t; }
            if (c.rating > 0 && c.rating <= 5) x.r = c.rating;
            if (labelId(c.label)) x.c = labelId(c.label);
            if (Number.isInteger(c.track) && c.track >= 0) x.at = c.track;
            if (Object.keys(x).length) items[k] = x;
          });
          this._tagCache = null;
          this.flushMeta();
        }
        // thumbnails, hover strips and what the probe knew: straight into the thumbnail cache
        if (root) {
          const cache = this.cacheFor(root);
          for (let i = 0; i < info.clips.length; i++) {
            const c = info.clips[i], p = placed[i];
            if (!p || c.type === 'sequence') continue;
            let st;
            try { st = fs.statSync(p); } catch (e) { continue; }
            const rel = path.relative(root, p).replace(/\\/g, '/');
            const ck = sha(IS_WIN ? rel.toLowerCase() : rel), sig = st.size + '-' + Math.floor(st.mtimeMs) + '-' + CACHE_VER;
            const f = { sig, tv: Date.now(), p: rel };
            const pm = packMeta(c.meta);
            if (pm) f.meta = pm;
            const te = c.thumb && pk.by.get(c.thumb);
            if (te && te.usize <= 8 * 1024 * 1024) { const r = 'thumbs/' + ck + (/\.(png|webp)$/i.test(c.thumb) ? path.extname(c.thumb).toLowerCase() : '.jpg'); try { await zipExtract(pk.file, te, cache.abs(r)); f.thumb = r; f.tsz = this.thumbSize(); } catch (e) { /* made again */ } }
            const se = c.strip && pk.by.get(c.strip);
            if (se && se.usize <= 16 * 1024 * 1024 && f.thumb) { const r = 'strips/' + ck + (/\.webp$/i.test(c.strip) ? '.webp' : '.jpg'); try { await zipExtract(pk.file, se, cache.abs(r)); f.strip = r; f.sn = c.sn || STRIP_N; } catch (e) { /* made again */ } }
            if (f.thumb || f.meta) { cache.items[ck] = f; c._ck = ck; c._sig = sig; }
          }
          cache.flush();
          // the AI search index: the vectors go into the folder's index (same model only)
          const ai = info.ai;
          const ae = ai && o.ai !== false && ai.model === this.aiModel() && pk.by.get(ai.file);
          if (ae) {
            try {
              const dir = this.aiIndexDir(root), ij = path.join(dir, 'index.json'), vf = path.join(dir, 'vectors.f16');
              const cur = readJson(ij, null);
              if (!cur || (cur.model === ai.model && cur.dim === ai.dim)) {
                await this.aiStopped();   // the worker reads the vectors through a memory map: it has to be gone
                const add = await zipRead(pk.file, ae);
                let old = Buffer.alloc(0);
                try { old = fs.readFileSync(cur && cur.file ? path.join(dir, path.basename(cur.file)) : vf); } catch (e) { /* new index */ }
                const rows = cur && Array.isArray(cur.rows) ? cur.rows.slice() : [];
                const base = Math.floor(old.length / (ai.dim * 2));
                const news = [];
                ai.rows.forEach(r => { const c = info.clips[r[0]]; if (c && c._ck) news.push([c._ck, c._sig, base + r[1], r[2]]); });
                const gone = new Set(news.map(r => r[0]));
                await fsp.mkdir(dir, { recursive: true });
                fs.writeFileSync(vf + '.tmp', Buffer.concat([old.subarray(0, base * ai.dim * 2), add]));
                fs.writeFileSync(ij + '.tmp', JSON.stringify({ v: 1, model: ai.model, dim: ai.dim, rows: rows.filter(r => !gone.has(r[0])).concat(news) }));
                fs.renameSync(vf + '.tmp', vf);
                fs.renameSync(ij + '.tmp', ij);
                if (cur && cur.file && path.basename(cur.file) !== 'vectors.f16') { try { fs.unlinkSync(path.join(dir, path.basename(cur.file))); } catch (e) { /* ignore */ } }
              }
            } catch (e) { this.emit('error', new Error('AI index of the pack: ' + e.message)); }
          }
        }
        return { dest, root, added, count: n, skipped, files: placed.filter(Boolean) };
      } finally { this._packJob = null; }
    }
    removeFile(p) { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } }
    fileExists(p) { return !!p && exists(p); }
    fileDialog(o) { return winFileDialog(o); }
    _aiTouch() {
      clearTimeout(this._aiIdle);
      const min = parseFloat(this.settings.aiIdleMinutes);
      if (min > 0) this._aiIdle = setTimeout(() => { if (!this._aiIndexing) this.aiStop(); }, min * 60000);
    }
    get aiLoading() { return this.aiState === 'loading' || Object.keys(this.aiParts).some(k => this.aiParts[k] === 'loading'); }
    // The model is in two parts, each loaded only when needed: text (words of a search) and vision (pictures: indexing,
    // search by picture). A part that wasn't used for a while goes again – vision after 2 min, text after “Unload after”.
    // Without parts the worker is small (no torch); characters, similar scenes and words searched before need no part.
    _aiPartUsed(part) {
      clearTimeout(this._aiPartT[part]);
      const idle = parseFloat(this.settings.aiIdleMinutes);
      if (!(idle > 0)) return;
      const min = part === 'vision' ? Math.min(2, idle) : idle;
      this._aiPartT[part] = setTimeout(() => this._aiPartIdle(part), min * 60000);
    }
    _aiPartIdle(part) {
      if (!this.ai || !this.ai.running || this.aiParts[part] !== 'ready') return;
      if (this._aiIndexing) { this._aiPartUsed(part); return; }
      const other = part === 'text' ? 'vision' : 'text';
      // the last part: the whole worker goes – with torch loaded it keeps about 1 GB even without the model
      if (this.aiParts[other] === 'ready' || this.aiParts[other] === 'loading') this.ai.request('unload', { parts: [part] }, 60000).catch(() => {});
      else this.aiStop();
    }
    // load a part in the background, e.g. the text part while a search is typed
    aiWarm(parts) {
      parts = (parts || ['text']).filter(p => !this.aiParts[p] || this.aiParts[p] === 'off' || this.aiParts[p] === 'error');
      if (!parts.length || !this.aiEnv()) return;
      this.aiStart().then(() => {
        parts.forEach(p => this._aiPartUsed(p));
        return this.ai.request('warm', { parts }, 30000);
      }).catch(() => {});
    }
    async aiStart(envOverride) {
      if (this.aiState === 'ready' && this.ai && this.ai.running) { this._aiTouch(); return this.aiInfo; }
      if (this._aiStarting) return this._aiStarting;
      const env = envOverride || this.aiEnv();
      if (!env) {
        this.aiState = 'error';
        this.aiError = 'No AI environment found. Install the Scene Scout AI pack in AMVerge, or set a Python with torch + transformers in the settings.';
        this.emit('ai');
        throw new Error(this.aiError);
      }
      const script = path.join(this.extPath || '', 'ai', 'library_ai.py');
      if (!exists(script)) throw new Error('ai/library_ai.py is missing – reinstall the panel');
      if (!this.ai) {
        this.ai = new AiWorker(script);
        this.ai.on('exit', why => {
          if (this.aiState === 'loading') { this.aiState = 'error'; this.aiError = why; }
          else if (this.aiState === 'ready') this.aiState = 'off';
          this.aiParts = {};
          Object.keys(this._aiPartT).forEach(k => clearTimeout(this._aiPartT[k]));
          this.emit('ai');
        });
        this.ai.on('event', m => {
          if (m.ev !== 'part' || !m.part) return;
          this.aiParts[m.part] = m.state;
          if (m.state === 'ready') this._aiPartUsed(m.part);
          if (m.state === 'ready' && this.aiInfo) this.aiInfo.parts = Object.assign({}, this.aiInfo.parts, { [m.part]: true });
          if (m.state === 'off' && this.aiInfo) this.aiInfo.parts = Object.assign({}, this.aiInfo.parts, { [m.part]: false });
          if (m.state === 'ready' && m.secs != null) console.log('[tfrog] AI ' + m.part + ' part loaded in ' + m.secs + ' s');
          this.emit('ai');
        });
      }
      this._aiStarting = (async () => {
        this.aiState = 'loading';
        this.aiError = '';
        this.emit('ai');
        this.aiParts = {};
        this.ai.start(env);
        // quick: the worker only notes the model – its parts load when a request needs them
        const r = await this.ai.request('load', { model: this.aiModel(), allowDownload: !!this.settings.aiAllowDownload, cacheDir: path.join(this.dir, 'ai') }, 5 * 60000);
        this.aiInfo = { device: r.device, gpu: r.gpu, model: r.model, dim: r.dim, parts: r.parts || {}, python: env.python, source: env.source };
        this.aiState = 'ready';
        this.emit('ai');
        this._aiTouch();
        return this.aiInfo;
      })();
      try { return await this._aiStarting; }
      catch (e) {
        this.aiState = 'error';
        this.aiError = e.message;
        this.emit('ai');
        if (this.ai) this.ai.stop();
        throw e;
      } finally { this._aiStarting = null; }
    }
    // stop the worker and wait until it is gone (at most 6 s)
    aiStopped() {
      const p = this.ai && this.ai.proc;
      this.aiStop();
      if (!p || p.exitCode !== null) return Promise.resolve();
      return new Promise(res => { const t = setTimeout(res, 6000); p.once('exit', () => { clearTimeout(t); res(); }); });
    }
    aiStop() {
      clearTimeout(this._aiIdle);
      Object.keys(this._aiPartT).forEach(k => clearTimeout(this._aiPartT[k]));
      if (this.ai) this.ai.stop();
      this.aiState = 'off';
      this.aiParts = {};
      this.emit('ai');
    }
    aiIndexDir(rootPath) { return path.join(this.cacheFor(rootPath).dir, 'ai'); }
    _aiItem(a) {
      if (!AI_TYPES.has(a.type)) return null;
      const t = this.thumbFor(a);
      if (!t || /\.svg$/i.test(t.path)) return null;
      const item = { ck: a.ck, sig: a.sig, images: [t.path] };
      const st = this.stripFor(a);
      if (st) item.strip = { path: st.path, n: st.n };
      return item;
    }
    // what the saved index already holds (read here, so auto-indexing doesn't load the model for nothing)
    _aiKnownOnDisk(dir) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
        if (j.model !== this.aiModel()) return null;
        const m = {};
        for (const r of j.rows || []) m[r[0]] = r[1];
        return m;
      } catch (e) { return {}; }
    }
    aiPending() {
      let n = 0, stale = false;
      for (const r of this.roots) {
        if (r.error) continue;
        const known = this._aiKnownOnDisk(this.aiIndexDir(r.path));
        if (!known) return { n: 1, stale: true };
        const keys = new Set();
        for (const a of r.assets) {
          keys.add(a.ck);
          if (known[a.ck] !== a.sig && this._aiItem(a)) n++;
        }
        if (!(r.partial && r.partial.length)) for (const k in known) if (!keys.has(k)) { stale = true; break; }
      }
      return { n, stale };
    }
    // embed every clip that has a thumbnail but isn't in the index yet (runs again by itself if called meanwhile)
    async aiIndex(opts) {
      opts = opts || {};
      if (this._aiIndexing) { this._aiAgain = true; return; }
      if (opts.auto && this.aiState !== 'ready') {
        const p = this.aiPending();
        if (!p.n && !p.stale) return;
      }
      this._aiIndexing = true;
      try {
        await this.aiStart();
        const jobs = [];
        for (const r of this.roots) {
          if (r.error) continue;
          const dir = this.aiIndexDir(r.path);
          const known = (await this.ai.request('known', { index: dir }, 60000)).items || {};
          const todo = [];
          for (const a of r.assets) {
            if (known[a.ck] === a.sig) continue;
            const it = this._aiItem(a);
            if (it) todo.push(it);
          }
          jobs.push({ r, dir, todo });
        }
        this.aiLeft = jobs.reduce((n, j) => n + j.todo.length, 0);
        this.emit('ai');
        for (const j of jobs) {
          // a folder that wasn't read completely (subfolders off, unreadable) keeps its vectors
          if (!(j.r.partial && j.r.partial.length)) await this.ai.request('prune', { index: j.dir, keep: j.r.assets.map(a => a.ck) }, 60000);
          // 64 clips per request: the worker reads the pictures of the next batch while the graphics card works
          const B = 64;
          for (let i = 0; i < j.todo.length; i += B) {
            const batch = j.todo.slice(i, i + B);
            await this.ai.request('embed', { index: j.dir, items: batch }, 15 * 60000);
            this._aiPartUsed('vision');
            this.aiLeft = Math.max(0, this.aiLeft - batch.length);
            this.emit('ai-progress', this.aiLeft);
            if ((i / B) % 8 === 7) await this.ai.request('save', { index: j.dir }, 120000);
            this._aiTouch();
          }
          await this.ai.request('save', { index: j.dir }, 120000);
        }
      } finally {
        this._aiIndexing = false;
        this.aiLeft = 0;
        this.emit('ai');
        if (this._aiAgain) { this._aiAgain = false; setTimeout(() => this.aiIndex().catch(() => {}), 1500); }
      }
    }
    // -> [{ a, score }] best first
    // scope: [] = everything, else ['<rootKey>|<rel>', …] (a folder includes its subfolders)
    // AI search in: '<rootKey>|<rel>' = that folder with everything below it on disk, '=<rootKey>|<rel>' = only that folder
    aiScopeFilter(scope) {
      scope = (scope || []).filter(Boolean);
      if (!scope.length) return null;
      const by = new Map();
      for (const x0 of scope) {
        const ex = x0[0] === '=', x = ex ? x0.slice(1) : x0;
        const i = x.indexOf('|'), k = x.slice(0, i), rel = x.slice(i + 1);
        if (!by.has(k)) by.set(k, { rels: [], exact: new Set() });
        if (ex) by.get(k).exact.add(rel); else by.get(k).rels.push(rel);
      }
      return by;
    }
    inAiScope(a, by) {
      if (!by) return true;
      const at = this.placeOf(a);
      const s = by.get(normKey(at.root));
      if (!s) return false;
      const f = at.rel;
      return s.exact.has(f) || s.rels.some(rel => rel === '' || f === rel || f.indexOf(rel + '/') === 0);
    }
    // query: text, or { like: asset } (similar scenes), or { images: [paths] } (search by picture)
    // opts.dedupe: near-identical clips (cosine 0.9–0.99) come back as dupOf the best one
    async aiSearch(text, limit, scope, query, opts) {
      query = query || {};
      opts = opts || {};
      await this.aiStart();
      const by = this.aiScopeFilter(scope);
      const roots = this.roots.filter(r => !r.error && (!by || by.has(normKey(r.path))));
      const only = roots.map(r => (!by || by.get(normKey(r.path)).rels.indexOf('') >= 0) ? null : r.assets.filter(a => this.inAiScope(a, by)).map(a => a.ck));
      const req = { indexes: roots.map(r => this.aiIndexDir(r.path)), only, text: text || '', limit: limit || 600 };
      if (query.like) req.like = { index: this.aiIndexDir(query.like.root), ck: query.like.ck };
      if (query.likes) req.likes = query.likes.map(a => ({ index: this.aiIndexDir(a.root), ck: a.ck }));
      if (query.images) req.images = query.images;
      if (opts.dedupe) req.dedupe = opts.dedupe;
      // a part of the model may have to load first (words not searched before: text, a picture: vision)
      const res = await this.ai.request('search', req, 10 * 60000);
      this._aiTouch();
      if (query.images) this._aiPartUsed('vision');
      else if (!query.like && !query.likes) this._aiPartUsed('text');
      const maps = roots.map(r => new Map(r.assets.map(a => [a.ck, a])));
      const raw = (res.hits || []).map(h => ({ a: maps[h[0]] && maps[h[0]].get(h[1]), score: h[2], lead: h.length > 3 ? h[3] : -1 }));
      const out = raw.map(x => ({ a: x.a, score: x.score, dupOf: x.lead >= 0 && raw[x.lead] && raw[x.lead].a ? raw[x.lead].a.key : null }));
      return out.filter(x => x.a && !(query.like && x.a.key === query.like.key));
    }
    // a picture pasted/dropped for "search by picture" (the AI worker reads files)
    saveTempImage(buf, ext) {
      const p = path.join(os.tmpdir(), 'aelib-ai-query-' + Date.now() + '.' + (String(ext || 'png').replace(/[^a-z0-9]/gi, '') || 'png'));
      fs.writeFileSync(p, Buffer.from(buf));
      return p;
    }
    aiShouldAutoIndex() {
      if (!this.settings.aiEnabled || !this.settings.aiAutoIndex || this.aiState === 'error' || this.aiState === 'loading') return false;
      const env = this.aiEnv();
      return !!(env && (env.modelReady || this.settings.aiAllowDownload));
    }

    flushAll() {
      this.flushSettings();
      this.flushMeta();
      if (this._trT) this._trkFlush();
      this.caches.forEach(c => c.flush());
    }

    /* --- ffmpeg download (Windows): static GPL build from github.com/BtbN/FFmpeg-Builds --- */
    async downloadFfmpeg(onProgress, opts) {
      opts = opts || {};
      if (!IS_WIN && !opts.test) throw new Error('Automatic download is for Windows. On macOS: brew install ffmpeg');
      const prog = (stage, a, b) => { if (onProgress) onProgress(stage, a, b); };
      prog('check');
      // one fixed build with its checksum (FFMPEG_PIN) · opts.base + name + sha256: the tests' own server
      const pin = opts.base ? { url: opts.base + opts.name, name: opts.name, sha256: opts.sha256 }
        : { url: FF_BUILDS + FFMPEG_PIN.tag + '/' + FFMPEG_PIN.name, name: FFMPEG_PIN.name, sha256: FFMPEG_PIN.sha256 };
      const name = String(pin.name || ''), want = String(pin.sha256 || '');
      // a program the panel is going to start is only installed when its download can be checked
      if (!name || !/^[0-9a-f]{64}$/.test(want)) throw new Error('There is no checksum for the ffmpeg download – nothing is loaded');
      const tmp = path.join(os.tmpdir(), 'aelib-ffmpeg-' + Date.now());
      fs.mkdirSync(tmp, { recursive: true });
      try {
        const zip = path.join(tmp, name);
        let dl;
        try { dl = await httpDownload(pin.url, zip, (g, t) => prog('download', g, t)); }
        catch (e) {
          if (/^HTTP 404/.test(String(e && e.message))) throw new Error('This ffmpeg build is not on GitHub any more (' + FFMPEG_PIN.tag + ') – update the panel, or choose an ffmpeg you already have');
          throw e;
        }
        if (dl.sha256 !== want) throw new Error('Checksum mismatch for ' + name + ' – nothing was installed');
        prog('unpack');
        const out = path.join(tmp, 'x');
        fs.mkdirSync(out);
        let r;
        if (IS_WIN) {
          r = await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', out], 600000);
          if (r.code !== 0) {
            const q = s => "'" + String(s).replace(/'/g, "''") + "'";
            r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath ' + q(zip) + ' -DestinationPath ' + q(out) + ' -Force'], 900000);
          }
        } else r = await run('unzip', ['-q', '-o', zip, '-d', out], 600000);
        const exe = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
        const all = listFiles(out);
        const found = all.filter(p => path.basename(p).toLowerCase() === exe || (opts.test && path.basename(p).toLowerCase() === 'ffmpeg.exe'));
        const probe = all.find(p => /^ffprobe(\.exe)?$/i.test(path.basename(p)));
        if (!found.length) throw new Error('ffmpeg not found in the download (' + lastLine(r.err) + ')');
        const home = this.ffHome || path.join(this.dir, 'ffmpeg');
        // only ffprobe (the AI tools need it), the ffmpeg in use stays
        if (opts.probeOnly) {
          if (!probe) throw new Error('ffprobe not found in the download');
          fs.mkdirSync(home, { recursive: true });
          const pt = path.join(home, path.basename(probe));
          fs.copyFileSync(probe, pt);
          try { fs.chmodSync(pt, 0o755); } catch (e) { /* ignore */ }
          return { path: pt, name, checked: !!want };
        }
        try { rmrf(home); } catch (e) { /* ignore */ }
        fs.mkdirSync(home, { recursive: true });
        const target = path.join(home, exe);
        fs.copyFileSync(found[0], target);
        try { fs.chmodSync(target, 0o755); } catch (e) { /* ignore */ }
        if (probe) { try { fs.copyFileSync(probe, path.join(home, path.basename(probe))); } catch (e) { /* ignore */ } }
        if (!opts.test) {
          this.settings.ffmpeg = target;
          this.saveSettings();
          await this.detectFfmpeg();
          if (this.ff) this.queueAll();
        }
        return { path: target, name, checked: !!want, ff: this.ff };
      } finally {
        try { rmrf(tmp); } catch (e) { /* ignore */ }
      }
    }

    /* --- Updates from GitHub (version.json in the repo, same as tfrog's other tools) --- */
    get updateRepo() { return String(this.settings.updateRepo || UPDATE_REPO).trim(); }

    // true when the panel folder is a git checkout or a junction/symlink to one -> update with git instead
    isDevInstall() {
      if (!this.extPath) return true;
      try {
        const real = fs.realpathSync(this.extPath);
        if (path.resolve(real).toLowerCase() !== path.resolve(this.extPath).toLowerCase()) return true;
        return exists(path.join(real, '.git')) || exists(path.join(path.dirname(real), '.git'));
      } catch (e) { return true; }
    }

    // where updates can go: 'dev' (git/linked), 'readonly' (e.g. installed by ZXP Installer into Program Files), 'ok'
    installKind() {
      if (this.isDevInstall()) return 'dev';
      try {
        const probe = path.join(this.extPath, '.write-test');
        fs.writeFileSync(probe, '1');
        fs.unlinkSync(probe);
        return 'ok';
      } catch (e) { return 'readonly'; }
    }
    get zxpUrl() { return 'https://github.com/' + this.updateRepo + '/releases/latest/download/tfrog-library.zxp'; }

    // a signed (ZXP) install that gets updated in place loses its signature -> CEP must accept unsigned panels
    enableDebugMode() {
      try {
        if (IS_WIN) {
          for (let v = 9; v <= 16; v++) {
            cp.spawn('reg', ['add', 'HKCU\\Software\\Adobe\\CSXS.' + v, '/v', 'PlayerDebugMode', '/t', 'REG_SZ', '/d', '1', '/f'], { windowsHide: true }).on('error', () => {});
          }
        } else if (process.platform === 'darwin') {
          for (let v = 9; v <= 16; v++) cp.spawn('defaults', ['write', 'com.adobe.CSXS.' + v, 'PlayerDebugMode', '1']).on('error', () => {});
        }
      } catch (e) { /* ignore */ }
    }

    openUrl(url) {
      try {
        if (IS_WIN) cp.spawn('explorer.exe', [url], { detached: true, windowsHide: true }).on('error', () => {});
        else cp.spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]).on('error', () => {});
      } catch (e) { /* ignore */ }
    }

    /* The newest release of the panel on GitHub: its tag ("v1.2.3"). Updates come from a release, not from whatever
       is on the main branch at that moment – GitHub makes a release only after the checks passed (workflow), and
       the files under a tag belong together and never change. null: the version on main is not released (yet). */
    _updHost() { return this._updHosts || { api: 'https://api.github.com/repos/', raw: 'https://raw.githubusercontent.com/' }; }
    // the public keys an update has to be signed with (none: not signed yet – see UPDATE_KEYS)
    _keys() { return this._updKeys || UPDATE_KEYS; }
    async _latestTag(repo) {
      const H = this._updHost(), raw = H.raw + repo + '/';
      try {
        const j = JSON.parse(String(await httpGet(H.api + repo + '/releases/latest', { Accept: 'application/vnd.github+json' }, 10000)));
        if (j && /^v\d+\.\d+\.\d+$/.test(String(j.tag_name || ''))) return j.tag_name;
      } catch (e) { /* API limit / offline: ask without it */ }
      const v = JSON.parse(String(await httpGet(raw + 'main/version.json?t=' + Date.now(), null, 15000)));
      if (!v || !/^\d+\.\d+\.\d+$/.test(String(v.version))) throw new Error('version.json on GitHub is invalid');
      const tag = 'v' + v.version;
      try { await httpGet(raw + tag + '/version.json', null, 15000); return tag; }
      catch (e) { if (/^HTTP 404/.test(String(e && e.message))) return null; throw e; }
    }
    /* --- Dev channel (only the developer's own panel): the newest commit of a PRIVATE repo instead of the newest
       release. Only a panel with a GitHub token that may read that repo gets anything – GitHub refuses everyone
       else, so the switch in Settings › About (click the version 5 times) is useless without it. Releases never come
       from there. Files are fetched by commit and checked against git's own hash of each file (no version.json). */
    get devChannel() { return !!(this.settings.devChannel && this.settings.devToken); }
    get devRepo() { return DEV_REPO; }
    setDevChannel(on, token) {
      if (token !== undefined) this.settings.devToken = String(token || '').trim();
      this.settings.devChannel = !!on && !!this.settings.devToken;
      this.settings.devCommit = '';
      this.settings.lastUpdateCheck = 0;
      this.update = null;
      this.saveSettings();
      this.emit('update', null);
      return this.settings.devChannel;
    }
    async _devGet(url, json) {
      const H = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.settings.devToken, 'X-GitHub-Api-Version': '2022-11-28' };
      try { return await httpGet(url, H, 30000); }
      catch (e) {
        const m = String(e && e.message);
        if (/^HTTP 401/.test(m)) throw new Error('The dev token is wrong or expired – enter a new one (Settings › About, click the version 5 times)');
        if (/^HTTP 404/.test(m)) throw new Error('No access to ' + DEV_REPO + ' with this token (or the repo is empty)');
        if (/^HTTP 403/.test(m)) throw new Error('GitHub refused the dev token (no read access to ' + DEV_REPO + ', or the hourly limit)');
        throw e;
      }
    }
    async _devTree() {
      const api = this._updHost().api + DEV_REPO;
      const c = JSON.parse(String(await this._devGet(api + '/commits/' + DEV_BRANCH)));
      const sha = String((c && c.sha) || ''), tree = c && c.commit && c.commit.tree && c.commit.tree.sha;
      if (!/^[0-9a-f]{40}$/.test(sha) || !tree) throw new Error('GitHub sent no commit for the dev repo');
      const t = JSON.parse(String(await this._devGet(api + '/git/trees/' + tree + '?recursive=1')));
      if (!t || !Array.isArray(t.tree) || t.truncated) throw new Error('GitHub sent no file list for the dev repo');
      const pre = REPO_PANEL_DIR + '/';
      const files = t.tree.filter(e => e.type === 'blob' && String(e.path).indexOf(pre) === 0)
        .map(e => ({ path: String(e.path).slice(pre.length), git: String(e.sha) }))
        // like tools/release.py: nothing that is only for development
        .filter(f => { const seg = f.path.split('/'); return ['.debug', '.DS_Store', 'Thumbs.db'].indexOf(seg[seg.length - 1]) < 0 && !seg.some(x => x === '.git' || x === '__pycache__' || x === '.tfrog_library'); });
      if (!files.some(f => f.path === 'CSXS/manifest.xml')) throw new Error('The dev repo has no panel (tfrog.library/CSXS/manifest.xml missing)');
      const msg = String((c.commit && c.commit.message) || '').split('\n')[0].slice(0, 200);
      return { sha, msg, files };
    }
    // one file of the dev repo, by its git hash
    async _devBlob(git) {
      const j = JSON.parse(String(await this._devGet(this._updHost().api + DEV_REPO + '/git/blobs/' + git)));
      if (!j || j.encoding !== 'base64' || typeof j.content !== 'string') throw new Error('GitHub sent no file');
      return Buffer.from(j.content.replace(/\s+/g, ''), 'base64');
    }
    // files of an update that differ from the installed panel (missing ones count)
    _changedFiles(files) {
      const dir = this.extPath ? path.resolve(this.extPath) : null;
      return files.filter(f => {
        if (!dir) return true;
        let buf;
        try { buf = fs.readFileSync(path.join(dir, ...String(f.path).split('/'))); } catch (e) { return true; }
        return f.git ? gitBlobSha(buf) !== f.git : f.sha256 ? sha256(buf) !== f.sha256 : true;
      });
    }
    // o.manual: asked for in the panel – any difference counts. On its own (panel start) only a new commit does,
    // so a dev version that was replaced by a release (boot.js repair) isn't loaded again until a fix is pushed.
    async _checkDev(o) {
      const d = await this._devTree();
      this.settings.lastUpdateCheck = Date.now();
      this.saveSettings();
      const changed = this._changedFiles(d.files).length;
      // "Go back" left this commit: it is offered, but not installed by itself again (a commit after it is)
      const left = changed > 0 && d.sha === this.settings.devCommit && !!this.skippedUpdate();
      const newer = changed > 0 && (!!(o && o.manual) || d.sha !== this.settings.devCommit || left);
      const r = { version: 'dev ' + d.sha.slice(0, 7), notes: d.msg, newer, changed, skipped: left, dev: { sha: d.sha }, base: '', info: { version: 'dev ' + d.sha.slice(0, 7), files: d.files } };
      if (!changed && d.sha !== this.settings.devCommit) { this.settings.devCommit = d.sha; this.saveSettings(); }
      this.update = newer ? r : null;
      this.emit('update', this.update);
      return r;
    }

    // What's new: the CHANGELOG.md of the installed panel …
    readChangelog() { return this.extPath ? readText(path.join(this.extPath, 'CHANGELOG.md')) : ''; }
    // … and the one an update brings (from GitHub – empty when it has none, e.g. an old release)
    async updateChangelog(upd) {
      upd = upd || this.update;
      if (!upd) return '';
      try {
        if (upd.dev) { const f = ((upd.info && upd.info.files) || []).find(x => x.path === 'CHANGELOG.md'); return f ? String(await this._devBlob(f.git)) : ''; }
        return upd.base ? String(await httpGet(upd.base + REPO_PANEL_DIR + '/CHANGELOG.md?t=' + Date.now(), null, 15000)) : '';
      } catch (e) { return ''; }
    }

    /* a character's own picture: a copy next to the settings (the picture it came from can move or go) */
    charPicSave(id, src) {
      const d = path.join(this.dir, 'characters');
      fs.mkdirSync(d, { recursive: true });
      const ext = (path.extname(src) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
      const dst = path.join(d, safeName(String(id)) + '-' + Date.now().toString(36) + ext);
      fs.copyFileSync(src, dst);
      return dst;
    }
    // only the panel's own copies go
    charPicDrop(p) { try { if (p && normKey(path.dirname(p)) === normKey(path.join(this.dir, 'characters'))) fs.unlinkSync(p); } catch (e) { /* gone already */ } }

    // o.manual: from the panel · o.exact: "newer" means "other files than installed" (back from the dev channel)
    async checkUpdate(o) {
      if (this.devChannel) return this._checkDev(o);
      const repo = this.updateRepo;
      let base = this.settings.updateBase || '';
      if (!base) {
        const tag = await this._latestTag(repo);
        if (!tag) {
          this.settings.lastUpdateCheck = Date.now();
          this.saveSettings();
          this.update = null;
          this.emit('update', null);
          return { version: this.version, notes: '', newer: false, base: '', info: null, pending: true };
        }
        base = this._updHost().raw + repo + '/' + tag + '/';
      }
      const raw = await httpGet(base + 'version.json?t=' + Date.now(), null, 15000);
      // the list has to be signed by the maker of the panel, exactly as it came (see UPDATE_KEYS)
      const keys = this._keys();
      if (keys.length) {
        let sig = null;
        try { sig = await httpGet(base + 'version.json.sig?t=' + Date.now(), null, 15000); }
        catch (e) { if (!/^HTTP 404/.test(String(e && e.message))) throw e; }
        if (!sig || !signedBy(raw, String(sig), keys)) throw new Error('The update on GitHub is not signed by the maker of the panel – it is not installed');
      }
      const info = JSON.parse(String(raw));
      if (!info || !info.version || !Array.isArray(info.files) || !info.files.length) throw new Error('version.json on GitHub is invalid');
      this.settings.lastUpdateCheck = Date.now();
      this.saveSettings();
      const newer = o && o.exact ? this._changedFiles(info.files).length > 0 : cmpVer(info.version, this.version) > 0;
      // the version "Go back" left: it is offered, but never installed by itself again (skipped)
      const skip = newer ? this.skippedUpdate() : null;
      const r = { version: String(info.version), shown: String(info.shown || shownVer(info.version)), notes: String(info.notes || ''), newer, base, info, skipped: !!(skip && String(skip.version) === String(info.version)), signed: keys.length > 0 };
      this.update = r.newer ? r : null;
      this.emit('update', this.update);
      return r;
    }

    /* 1.14: the panel's folder in Adobe\CEP\extensions is "Library for After Effects" (was "tfrog.library").
       An installed panel can't rename its own folder while it runs: it copies itself there and switches off the old
       folder's manifest – after the next start of After Effects the new folder runs and removes the old one. */
    relocatePanel() {
      if (!this.extPath || this.installKind() !== 'ok') return null;
      const here = path.resolve(this.extPath), root = userExtRoot(), dst = path.join(root, EXT_DIR);
      if (path.basename(here) !== OLD_EXT_DIR || path.resolve(path.dirname(here)).toLowerCase() !== path.resolve(root).toLowerCase()) return null;
      if (exists(path.join(dst, 'CSXS', 'manifest.xml')) && cmpVer(manifestVersion(dst) || '0', this.version) >= 0) {
        this._retireOld(here);
        return { moved: true, dst, restart: true };
      }
      const part = dst + '.part';
      try {
        rmrf(part);
        for (const f of listFiles(here)) {
          const rel = path.relative(here, f);
          if (/^\.git/.test(rel)) continue;
          const out = path.join(part, rel);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.copyFileSync(f, out);
        }
        if (!exists(path.join(part, 'CSXS', 'manifest.xml'))) throw new Error('copy incomplete');
        rmrf(dst);
        fs.renameSync(part, dst);
      } catch (e) { try { rmrf(part); } catch (x) { /* ignore */ } return { moved: false, error: e.message }; }
      this._retireOld(here);
      return { moved: true, dst, restart: true };
    }
    // the old folder no longer counts as a panel (its manifest is renamed); it's deleted on the next start
    _retireOld(dir) {
      const m = path.join(dir, 'CSXS', 'manifest.xml');
      try { if (exists(m)) fs.renameSync(m, m + '.moved'); } catch (e) { /* in use: next start */ }
    }
    // running from the new folder: the old one goes
    removeOldPanelFolder() {
      if (!this.extPath || path.basename(path.resolve(this.extPath)) === OLD_EXT_DIR) return false;
      const old = path.join(userExtRoot(), OLD_EXT_DIR);
      if (!exists(old)) return false;
      const m = readText(path.join(old, 'CSXS', 'manifest.xml')) || readText(path.join(old, 'CSXS', 'manifest.xml.moved'));
      if (!/ExtensionBundleId="de\.tfrog\.library"/.test(m || '')) return false;
      try { if (fs.lstatSync(old).isSymbolicLink()) return false; } catch (e) { return false; }
      try { rmrf(old); return true; } catch (e) { return false; }
    }

    // older copies of this panel in the user's extension folder (e.g. from the ZXP Installer) compete with the updated one
    _removeOtherCopies(keep) {
      const k = keep.map(p => path.resolve(p).toLowerCase());
      const root = userExtRoot();
      let names = [];
      try { names = fs.readdirSync(root); } catch (e) { return; }
      for (const n of names) {
        const dir = path.join(root, n);
        if (k.indexOf(path.resolve(dir).toLowerCase()) >= 0) continue;
        if (/ExtensionBundleId="de\.tfrog\.library"/.test(readText(path.join(dir, 'CSXS', 'manifest.xml')))) {
          try { rmrf(dir); } catch (e) { /* in use / no rights */ }
        }
      }
    }

    /* The version before. An update copies the installed panel into "<panel>/.previous" first (with a list of its
       files); boot.js puts it back ("Go back": TF_BOOT.goBack – also when the panel doesn't start any more) and
       notes the version it left in ".skip-update", so that one isn't installed again by itself. */
    _keepPrevious(dst) {
      const prev = path.join(dst, PREV_DIR), part = prev + '.part';
      try {
        if (!exists(path.join(dst, 'CSXS', 'manifest.xml'))) return false;
        rmrf(part);
        const files = [];
        for (const f of listFiles(dst)) {
          const rel = path.relative(dst, f).replace(/\\/g, '/'), top = rel.split('/')[0];
          if (top === PREV_DIR || top === PREV_DIR + '.part' || top === 'META-INF' || rel === '.debug' || rel === '.write-test' || rel === SKIP_FILE) continue;
          const out = path.join(part, ...rel.split('/'));
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.copyFileSync(f, out);
          files.push(rel);
        }
        const v = manifestVersion(dst) || this.version;
        writeJsonSync(path.join(part, 'previous.json'), { version: v, shown: shownVer(v), dev: this.devChannel ? String(this.settings.devCommit || '').slice(0, 7) : '', devSha: this.devChannel ? String(this.settings.devCommit || '') : '', at: Date.now(), files });
        rmrf(prev);
        fs.renameSync(part, prev);
        return true;
      } catch (e) {
        // no room, a file in use …: the update goes on – the copy made by the update before (if any) stays
        try { rmrf(part); } catch (x) { /* ignore */ }
        return false;
      }
    }
    // -> { version, shown, dev, at, files } of the version "Go back" would bring, or null
    previousVersion() {
      const j = this.extPath ? readJson(path.join(this.extPath, PREV_DIR, 'previous.json'), null) : null;
      return j && j.version && Array.isArray(j.files) && j.files.length ? j : null;
    }
    // -> { version, at, back }: the version that was left with "Go back" (back: the dev commit that was put back), or null
    skippedUpdate() {
      const j = this.extPath ? readJson(path.join(this.extPath, SKIP_FILE), null) : null;
      return j && j.version ? j : null;
    }
    // the dev commit whose files are installed (after "Go back": the one that was put back, not the newest one seen)
    devOnDisk() {
      const j = this.skippedUpdate();
      return String((j && j.back) || this.settings.devCommit || '');
    }

    async installUpdate(upd, onProgress) {
      if (!upd || !upd.info) throw new Error('No update data');
      const kind = this.installKind();
      if (kind === 'dev') throw new Error('This panel runs from a git checkout or a linked folder – update it with "git pull".');
      // only a list that checkUpdate found signed is installed (the dev channel has its own way in: the token)
      if (this._keys().length && !upd.dev && !upd.signed) throw new Error('This update was not checked against its signature – check for updates again');
      // write-protected install (ZXP Installer into Program Files): install the new version into the user's
      // extension folder instead – CEP loads the higher version, and from then on the panel updates itself
      const moved = kind === 'readonly';
      const dst = moved ? path.join(userExtRoot(), EXT_DIR) : path.resolve(this.extPath);
      const wasSigned = moved || exists(path.join(dst, 'META-INF', 'signatures.xml'));
      const files = upd.info.files.map(f => {
        const rel = String(f.path || '').replace(/\\/g, '/');
        if (!rel || rel.split('/').indexOf('..') >= 0 || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new Error('Bad path in version.json: ' + rel);
        // every file is checked against its checksum (a release: sha256, the dev channel: git's hash) – an update
        // that lists a file without one is not installed
        if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || '')) && !/^[0-9a-f]{40}$/.test(String(f.git || ''))) throw new Error('The update has no checksum for ' + rel + ' – not installed');
        return { rel, sha256: f.sha256, git: f.git };
      });
      const ok = (buf, f) => f.sha256 ? sha256(buf) === f.sha256 : f.git ? gitBlobSha(buf) === f.git : false;
      const stage = path.join(os.tmpdir(), 'aelib-update-' + Date.now());
      try {
        let i = 0;
        for (const f of files) {
          // a file the panel already has, byte for byte, isn't downloaded again
          let buf = null;
          if (f.sha256 || f.git) { try { buf = fs.readFileSync(path.join(dst, ...f.rel.split('/'))); } catch (e) { buf = null; } }
          if (!buf || !ok(buf, f)) {
            buf = upd.dev ? await this._devBlob(f.git) : await httpGet(upd.base + REPO_PANEL_DIR + '/' + f.rel.split('/').map(encodeURIComponent).join('/'), null, 60000);
            if (!ok(buf, f)) throw new Error('Checksum mismatch: ' + f.rel + ' (try again in a minute)');
          }
          const out = path.join(stage, ...f.rel.split('/'));
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, buf);
          if (onProgress) onProgress(++i, files.length);
        }
        if (!exists(path.join(stage, 'CSXS', 'manifest.xml'))) throw new Error('Update is missing CSXS/manifest.xml');
        const restart = moved || manifestCore(readText(path.join(dst, 'CSXS', 'manifest.xml'))) !== manifestCore(readText(path.join(stage, 'CSXS', 'manifest.xml')));
        // the panel as it is installed now stays on disk – "Go back" (Settings › System, or the "Library did not start"
        // screen) puts it back when the new version doesn't work
        this._keepPrevious(dst);
        // everything downloaded and checked -> copy over the installed panel
        const keep = new Set();
        for (const f of files) {
          const out = path.join(dst, ...f.rel.split('/'));
          keep.add(out.toLowerCase());
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.copyFileSync(path.join(stage, ...f.rel.split('/')), out);
        }
        const prevDir = path.join(dst, PREV_DIR).toLowerCase() + path.sep;
        for (const p of listFiles(dst)) { if (!keep.has(p.toLowerCase()) && p.toLowerCase().indexOf(prevDir) !== 0) { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } } }
        if (wasSigned) {
          // the ZXP signature no longer matches the updated files -> drop it and let CEP load the panel unsigned
          try { rmrf(path.join(dst, 'META-INF')); } catch (e) { /* ignore */ }
          this.enableDebugMode();
        }
        this.update = null;
        if (upd.dev) this.settings.devCommit = upd.dev.sha;
        else if (!this.devChannel) this.settings.devCommit = '';
        this.saveSettings();
        this._removeOtherCopies([dst, path.resolve(this.extPath)]);
        return { version: upd.version, restart, unsigned: wasSigned, moved: moved ? dst : null };
      } finally {
        try { rmrf(stage); } catch (e) { /* ignore */ }
      }
    }
  }

  /* Frames of the video track of an MP4/MOV, read from the file's own index (moov › trak › mdia › minf › stbl › stsz):
     a few KB, no ffprobe. null when it can't tell (other containers, fragmented MP4, unreadable). */
  function videoFrameCount(p) {
    let fd;
    try {
      fd = fs.openSync(p, 'r');
      const size = fs.fstatSync(fd).size;
      const rd = (pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.subarray(0, n); };
      const head = (buf, i, end) => {
        let len = buf.readUInt32BE(i), hdr = 8;
        if (len === 1) { len = Number(buf.readBigUInt64BE(i + 8)); hdr = 16; } else if (len === 0) len = end - i;
        return { t: buf.toString('latin1', i + 4, i + 8), len, hdr };
      };
      let pos = 0, moov = null;
      while (pos + 8 <= size) {
        const h = rd(pos, 16);
        if (h.length < 8) break;
        const b = head(h, 0, size - pos);
        if (b.len < b.hdr) break;
        if (b.t === 'moov') { if (b.len > 64 * 1024 * 1024) return null; moov = rd(pos + b.hdr, b.len - b.hdr); break; }
        pos += b.len;
      }
      if (!moov) return null;
      const boxes = (s0, e0) => {
        const out = [];
        for (let i = s0; i + 8 <= e0;) {
          const b = head(moov, i, e0);
          if (b.len < b.hdr || i + b.len > e0) break;
          out.push({ t: b.t, s: i + b.hdr, e: i + b.len });
          i += b.len;
        }
        return out;
      };
      const find = (box, t) => boxes(box.s, box.e).find(b => b.t === t);
      const top = { s: 0, e: moov.length };
      if (find(top, 'mvex')) return null; // fragmented: the samples are elsewhere
      for (const tr of boxes(0, moov.length).filter(b => b.t === 'trak')) {
        const mdia = find(tr, 'mdia');
        const hdlr = mdia && find(mdia, 'hdlr');
        if (!hdlr || moov.toString('latin1', hdlr.s + 8, hdlr.s + 12) !== 'vide') continue;
        const minf = find(mdia, 'minf'), stbl = minf && find(minf, 'stbl');
        const sz = stbl && (find(stbl, 'stsz') || find(stbl, 'stz2'));
        return sz ? moov.readUInt32BE(sz.s + 8) : null;
      }
      return null;
    } catch (e) { return null; } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch (x) { /* ignore */ } } }
  }

  /* Scene cut: which scenes to keep, as frame ranges [first, end) – from the cut frames of the detection.
     drop1: scenes of a single frame are left out (a gap; in clips/AE they are deleted).
     minSec: shorter scenes are added to the scene they touch (the one before, else the one after). */
  function planScenes(cutFrames, total, fps, minSec, drop1) {
    total = Math.max(0, Math.round(total || 0));
    const b = [0].concat(Array.from(new Set((cutFrames || []).map(f => Math.round(f)).filter(f => f > 0 && f < total))).sort((x, y) => x - y), [total]);
    let sc = [];
    for (let i = 0; i < b.length - 1; i++) if (b[i + 1] > b[i]) sc.push([b[i], b[i + 1]]);
    const dropped = drop1 ? sc.filter(x => x[1] - x[0] <= 1).length : 0;
    if (drop1) sc = sc.filter(x => x[1] - x[0] > 1);
    const minF = Math.round((+minSec || 0) * (fps || 24));
    let merged = 0;
    if (minF > 1 && sc.length > 1) {
      const out = [];
      for (const x of sc) {
        const p = out[out.length - 1];
        if (x[1] - x[0] < minF && p && p[1] === x[0]) { p[1] = x[1]; merged++; continue; }
        out.push([x[0], x[1]]);
      }
      for (let i = 0; i < out.length - 1; i++) {
        if (out[i][1] - out[i][0] < minF && out[i][1] === out[i + 1][0]) { out[i + 1][0] = out[i][0]; out.splice(i, 1); merged++; i--; }
      }
      sc = out;
    }
    return { ranges: sc, total, dropped, merged };
  }

  return {
    FALLBACK_VERSION, UPDATE_REPO, UPDATE_KEYS, signedBy, FFMPEG_PIN, UV_PIN, uvAsset, IS_WIN, IS_MAC, macTrash, readStore, writeStore, APP_NAME, CACHE_DIR, CONFIG_FILE, BLEND_MODES, FIT_MODES, TYPES,
    AE_LABELS, labelId, nearestLabel, exrLayersOfFile, exrInfo, exrForFF, matchExrLayer, splitNames,
    PACK_EXT, PACK_NOTE, zipList, zipRead, ZipOut, crc32,
    Library, AiWorker, findAiEnv, planScenes, videoFrameCount, parseTracks, AI_MODEL, THUMB_SIZES, CAPS, scanRoot, detectSeq, parseProbe, findFfmpeg, fileUrl, uriToPath, normKey, cmpVer, shownVer, parseChangelog, path,
    keyCodec, pathMapper, matchMoved, seqInput, zipExtract
  };
});
