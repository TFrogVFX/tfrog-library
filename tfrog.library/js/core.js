/*  tfrog Library — core.js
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
  const UPDATE_REPO = 'TFrogVFX/tfrog-library';   // updates come from this GitHub repo (branch main)
  const CACHE_DIR = '.tfrog_library';
  const CACHE_VER = 1;
  const CONFIG_FILE = '_tfrog.json';
  const IS_WIN = process.platform === 'win32';
  const THUMB_SIZES = { small: 192, medium: 320, large: 480 }; // max edge of a thumbnail
  const STRIP_N = 10;                                          // frames in a hover strip
  const STRIP_W = { small: 160, medium: 200, large: 240 };    // width of one strip frame
  const PREV = 360;    // max edge of a hover video (hover mode "video")
  const AI_MODEL = 'google/siglip2-so400m-patch16-naflex';     // same model as AMVerge's Scene Scout
  const AI_TYPES = new Set(['video', 'sequence', 'image']);

  const TYPES = {
    video: ['mov', 'mp4', 'm4v', 'avi', 'mxf', 'mpg', 'mpeg', 'mts', 'm2ts', 'wmv'],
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
    hoverMode: 'scrub',      // scrub (frame strip) | video (webm)
    cachePath: '',           // '' = hidden .tfrog_library inside each library, else own thumbnail folder
    recursive: true,
    bgPreviews: false,       // hover videos in the background (only for hoverMode "video")
    concurrency: 3,
    aiEnabled: true,
    aiAutoIndex: true,
    aiPython: '',            // '' = find AMVerge's Scene Scout environment
    aiHfHome: '',
    aiModel: '',
    aiAllowDownload: false,
    aiIdleMinutes: 15,
    watch: true,
    projectFolder: 'tfrog Library',
    mirrorFolders: true,
    aboveSelection: true,
    atPlayhead: true,
    fit: 'none',
    dropCleanup: true,
    audioHover: false,
    sidebarOpen: true,
    sidebarWidth: 190,
    favorites: [],
    recent: [],
    expanded: {},
    lastView: null,
    autoUpdate: true,
    ffmpegAsked: false,
    theme: 'ae',             // 'ae' = After Effects colors/font, 'tfrog' = tfrog look
    lastUpdateCheck: 0,
    updateRepo: ''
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
  const exists = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
  function rmrf(p) {
    let st; try { st = fs.lstatSync(p); } catch (e) { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(p)) rmrf(path.join(p, n)); fs.rmdirSync(p); }
    else fs.unlinkSync(p);
  }
  function appDataDir() {
    let base;
    if (IS_WIN) base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    else if (process.platform === 'darwin') base = path.join(os.homedir(), 'Library', 'Application Support');
    else base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    return path.join(base, 'tfrog', 'library');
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
  const safeName = n => String(n).replace(/[\\/:*?"<>|]/g, '_').replace(/^\s+|\s+$/g, '').replace(/[. ]+$/, '');

  /* ---------- Processes / ffmpeg ---------- */
  function run(bin, args, timeoutMs) {
    return new Promise(resolve => {
      let out = '', err = '', done = false, child;
      try { child = cp.spawn(bin, args, { windowsHide: true }); }
      catch (e) { resolve({ code: -1, out: '', err: String(e) }); return; }
      const t = setTimeout(() => { if (!done) { try { child.kill(); } catch (e) { /* ignore */ } } }, timeoutMs || 120000);
      child.stdout.on('data', d => { if (out.length < 200000) out += d; });
      child.stderr.on('data', d => { if (err.length < 200000) err += d; });
      child.on('error', e => { if (done) return; done = true; clearTimeout(t); resolve({ code: -1, out, err: err + String(e) }); });
      child.on('close', code => { if (done) return; done = true; clearTimeout(t); resolve({ code, out, err }); });
    });
  }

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
    return m;
  }

  const scaleF = n => `scale='min(${n},iw)':'min(${n},ih)':force_original_aspect_ratio=decrease`;
  const trc = ext => ext === 'exr' ? ['-apply_trc', 'iec61966_2_1'] : [];
  const PRE = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'];
  const lastLine = s => (String(s || '').trim().split(/\r?\n/).pop() || 'ffmpeg error').slice(0, 240);

  async function probe(ff, a) {
    const src = a.type === 'sequence' ? a.seq.mid : a.path;
    const r = await run(ff, ['-hide_banner', '-nostdin'].concat(trc(a.type === 'sequence' ? a.seq.ext : a.ext), ['-i', src]), 30000);
    const m = parseProbe(r.err);
    if (a.type === 'sequence') { m.frames = a.seq.count; m.dur = a.seq.count / 24; }
    if (a.type === 'image') delete m.dur;
    return m;
  }

  async function genThumb(ff, a, meta, dir, ck, size, stripW) {
    await fsp.mkdir(path.join(dir, 'thumbs'), { recursive: true });
    const png = !!(meta.alpha || meta.pix === 'pal8' || a.type === 'audio');
    const rel = 'thumbs/' + ck + (png ? '.png' : '.jpg');
    const out = path.join(dir, rel);
    try { fs.unlinkSync(out); } catch (e) { /* ignore */ }
    // JPG: full-range YUV (correct blacks), no deprecated yuvj formats -> works with old and new ffmpeg
    const enc = png ? ['-pix_fmt', 'rgba'] : ['-q:v', '3', '-strict', 'unofficial'];
    const vfT = scaleF(size) + (png ? '' : ':out_range=full');
    const res = { thumb: null, strip: null, sn: 0 };

    // videos + sequences: thumbnail and hover strip from ONE decode pass
    if (a.type === 'video' || a.type === 'sequence') {
      await fsp.mkdir(path.join(dir, 'strips'), { recursive: true });
      const srel = 'strips/' + ck + '.jpg';
      const sout = path.join(dir, srel);
      try { fs.unlinkSync(sout); } catch (e) { /* ignore */ }
      let inp, dur;
      if (a.type === 'sequence') {
        dur = a.seq.count / 24;
        inp = ['-f', 'image2', '-framerate', '24', '-start_number', String(a.seq.start)].concat(trc(a.seq.ext), ['-i', a.seq.pattern]);
      } else {
        dur = meta.dur || 0;
        inp = (dur > 90 ? ['-skip_frame', 'nokey'] : []).concat(['-i', a.path]); // long clips: keyframes are enough
      }
      const fps = dur > 0 ? Math.max(0.01, STRIP_N / dur) : 2;
      const mid = Math.floor(STRIP_N * 0.3);
      const fc = '[0:v]fps=' + fps.toFixed(5) + ',split=2[a][b];' +
        '[a]scale=' + stripW + ':-2:out_range=full,tile=' + STRIP_N + 'x1[s];' +
        "[b]select='eq(n\\," + mid + ")'," + vfT + '[t]';
      const r = await run(ff, PRE.concat(inp, ['-filter_complex', fc,
        '-map', '[t]', '-frames:v', '1'], enc, ['-update', '1', out,
        '-map', '[s]', '-frames:v', '1', '-q:v', '4', '-strict', 'unofficial', '-update', '1', sout]), 180000);
      if (exists(sout) && fs.statSync(sout).size > 0) { res.strip = srel; res.sn = STRIP_N; }
      if (exists(out) && fs.statSync(out).size > 0) { res.thumb = rel; return res; }
      if (r.code !== 0 && !res.strip) log('strip/thumb failed for ' + a.file + ': ' + lastLine(r.err));
    }

    let tries;
    if (a.type === 'audio') {
      tries = [PRE.concat(['-i', a.path, '-filter_complex',
        'aformat=channel_layouts=mono,showwavespic=s=480x160:colors=0x9aa0a6', '-frames:v', '1', '-update', '1', out])];
    } else {
      let inp;
      if (a.type === 'video') {
        const t = meta.dur > 1 ? Math.max(0, Math.min(meta.dur * 0.3, meta.dur - 0.5)) : 0;
        inp = [t > 0 ? ['-ss', t.toFixed(3), '-i', a.path] : ['-i', a.path], ['-i', a.path]];
      } else if (a.type === 'sequence') inp = [trc(a.seq.ext).concat(['-i', a.seq.mid])];
      else inp = [trc(a.ext).concat(['-i', a.path])];
      tries = inp.map(i => PRE.concat(i, ['-frames:v', '1', '-vf', vfT], enc, ['-update', '1', out]));
    }
    let r = null;
    for (const args of tries) {
      r = await run(ff, args, 90000);
      if (exists(out) && fs.statSync(out).size > 0) { res.thumb = rel; return res; }
    }
    throw new Error(lastLine(r && r.err));
  }
  const log = m => { if (typeof console !== 'undefined') console.warn('[tfrog]', m); };

  async function genPreview(ff, vp9, a, meta, dir, ck) {
    await fsp.mkdir(path.join(dir, 'previews'), { recursive: true });
    const rel = 'previews/' + ck + (vp9 ? '.webm' : '.mp4');
    const out = path.join(dir, rel);
    try { fs.unlinkSync(out); } catch (e) { /* ignore */ }
    let inp, dur;
    if (a.type === 'sequence') {
      dur = a.seq.count / 24;
      inp = ['-f', 'image2', '-framerate', '24', '-start_number', String(a.seq.start)].concat(trc(a.seq.ext), ['-i', a.seq.pattern]);
    } else {
      dur = meta.dur || 0;
      inp = (dur > 120 ? ['-t', '120'] : []).concat(['-i', a.path]);
      dur = Math.min(dur, 120);
    }
    const vf = [];
    if (dur > 8) vf.push('setpts=PTS*' + (6 / dur).toFixed(6)); // long clips become a 6 s time-lapse
    vf.push('fps=15', scaleF(PREV) + ':force_divisible_by=2');
    const enc = vp9
      ? ['-c:v', 'libvpx-vp9', '-pix_fmt', meta.alpha ? 'yuva420p' : 'yuv420p', '-b:v', '0', '-crf', '40',
         '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0']
      : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '30', '-movflags', '+faststart'];
    const r = await run(ff, PRE.concat(inp, ['-an', '-vf', vf.join(',')], enc, [out]), 600000);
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
      const key = m[1].toLowerCase() + '|' + c.ext + '|' + m[2].length;
      let g = groups.get(key);
      if (!g) { g = { prefix: m[1], ext: c.ext, pad: m[2].length, items: [] }; groups.set(key, g); }
      g.items.push({ c, n: parseInt(m[2], 10) });
    }
    const seqs = [];
    for (const g of groups.values()) {
      const cnt = g.items.length;
      g.items.sort((x, y) => x.n - y.n);
      const span = g.items[cnt - 1].n - g.items[0].n + 1;
      const ok = cnt >= 2 && span <= cnt * 1.1 + 1 &&
        (force || (g.pad >= 4 && cnt >= 8) || (g.pad >= 3 && cnt >= 24));
      if (ok) seqs.push(g); else g.items.forEach(i => singles.push(i.c));
    }
    return { singles, seqs };
  }

  async function scanRoot(rootPath) {
    const st = await fsp.stat(rootPath);
    if (!st.isDirectory()) throw new Error('Not a folder: ' + rootPath);
    const rootName = path.basename(rootPath.replace(/[\\/]+$/, '')) || rootPath;
    const tree = { name: rootName, rel: '', path: rootPath, children: [], assets: [], cfg: {}, own: null, total: 0 };
    const all = [];

    const mk = (o, cfg) => {
      o.root = rootPath;
      o.key = normKey(o.path);
      const relp = path.relative(rootPath, o.path).replace(/\\/g, '/');
      o.ck = sha(IS_WIN ? relp.toLowerCase() : relp);
      o.cfg = cfg;
      return o;
    };

    async function walk(node) {
      let ents;
      try { ents = await fsp.readdir(node.path, { withFileTypes: true }); }
      catch (e) { node.error = e.message; return; }
      const files = [], dirs = [];
      for (const e of ents) {
        const n = e.name;
        if (n[0] === '.' || n === CACHE_DIR) continue;
        let isDir = e.isDirectory(), isFile = e.isFile();
        if (e.isSymbolicLink()) {
          try { const s = await fsp.stat(path.join(node.path, n)); isDir = s.isDirectory(); isFile = s.isFile(); }
          catch (x) { continue; }
        }
        if (isDir) dirs.push(n); else if (isFile) files.push(n);
      }
      node.own = files.indexOf(CONFIG_FILE) >= 0 ? readJson(path.join(node.path, CONFIG_FILE), null) : null;
      node.cfg = Object.assign({}, node.parentCfg || {}, node.own || {});
      delete node.parentCfg;

      const side = {};
      const cands = [];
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
        node.assets.push(mk({
          name: nm, file: first.c.name, ext: g.ext, type: 'sequence', path: fp, dir: node.path, folder: node.rel,
          size: s1.size, mtime: Math.max(s1.mtimeMs, s2.mtimeMs),
          sig: g.items.length + '-' + first.n + '-' + Math.floor(Math.max(s1.mtimeMs, s2.mtimeMs)) + '-' + CACHE_VER,
          side: side[nm.toLowerCase()] || side[g.prefix.toLowerCase()] || side['@'] || null,
          seq: {
            start: first.n, end: last.n, count: g.items.length, pad: g.pad, ext: g.ext, prefix: g.prefix,
            mid: path.join(node.path, mid.c.name),
            pattern: path.join(node.path, g.prefix.replace(/%/g, '%%') + '%0' + g.pad + 'd.' + g.ext)
          }
        }, node.cfg));
      }

      // a folder that only holds one image sequence becomes a single asset in its parent
      if (node.rel !== '' && dirs.length === 0 && singles.length === 0 && seqs.length === 1 && node.assets.length === 1) {
        node.seqFolder = true;
        return;
      }

      dirs.sort(ncmp);
      for (const dn of dirs) {
        const child = {
          name: dn, rel: node.rel ? node.rel + '/' + dn : dn, path: path.join(node.path, dn),
          children: [], assets: [], cfg: {}, own: null, total: 0, parentCfg: node.cfg
        };
        await walk(child);
        if (child.seqFolder) {
          const a = child.assets[0];
          a.name = dn;
          a.folder = node.rel;
          a.cfg = child.own ? child.cfg : node.cfg;
          a.side = a.side || side[dn.toLowerCase()] || null;
          a.seqFolder = true;
          node.assets.push(a);
        } else node.children.push(child);
      }
      node.assets.sort((x, y) => ncmp(x.name, y.name));
    }

    await walk(tree);
    (function collect(n) {
      let t = n.assets.length;
      for (const a of n.assets) all.push(a);
      for (const ch of n.children) t += collect(ch);
      n.total = t;
      return t;
    })(tree);
    return { tree, assets: all };
  }

  /* ---------- Cache ---------- */
  class Cache {
    constructor(rootPath, fallbackBase, customBase) {
      this.root = rootPath;
      const primary = customBase
        ? path.join(customBase, (safeName(path.basename(String(rootPath).replace(/[\\/]+$/, ''))) || 'library') + '-' + sha(normKey(rootPath)).slice(0, 8))
        : path.join(rootPath, CACHE_DIR);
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
      this.file = path.join(this.dir, 'index.json');
      const idx = readJson(this.file, null);
      this.items = idx && idx.v === CACHE_VER && idx.items ? idx.items : {};
    }
    get(a) { const e = this.items[a.ck]; return e && e.sig === a.sig ? e : null; }
    patch(a, fields) {
      let cur = this.items[a.ck];
      if (!cur || cur.sig !== a.sig) cur = { sig: a.sig };
      Object.assign(cur, fields);
      this.items[a.ck] = cur;
      this.save();
    }
    // after each scan: drop entries whose file changed or is gone
    sync(assets) {
      const valid = new Map(assets.map(a => [a.ck, a.sig]));
      let ch = false;
      for (const k of Object.keys(this.items)) {
        const sig = valid.get(k);
        if (sig === undefined || this.items[k].sig !== sig) { this._unlinkFiles(this.items[k]); delete this.items[k]; ch = true; }
      }
      if (ch) this.save();
    }
    abs(rel) { return rel ? path.join(this.dir, rel) : null; }
    _unlinkFiles(e, keep) {
      ['thumb', 'preview', 'strip'].forEach(k => {
        if (e[k] && (!keep || keep[k] !== e[k])) { try { fs.unlinkSync(path.join(this.dir, e[k])); } catch (x) { /* ignore */ } }
      });
    }
    invalidate(a) { const e = this.items[a.ck]; if (e) { this._unlinkFiles(e); delete this.items[a.ck]; this.save(); } }
    save() { if (!this._t) this._t = setTimeout(() => this.flush(), 4000); }
    flush() {
      clearTimeout(this._t);
      this._t = null;
      try { writeJsonSync(this.file, { v: CACHE_VER, items: this.items }); } catch (e) { /* ignore */ }
    }
    clear() {
      clearTimeout(this._t);
      try { rmrf(path.join(this.dir, 'thumbs')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'previews')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'strips')); } catch (e) { /* ignore */ }
      this.items = {};
      this.flush();
    }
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

  /* ---------- HTTP / updates ---------- */
  function httpGet(url, headers, timeoutMs, hops) {
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(url); } catch (e) { reject(e); return; }
      const mod = u.protocol === 'http:' ? http : https;
      const req = mod.get(u, { headers: Object.assign({ 'User-Agent': 'tfrog-library', 'Cache-Control': 'no-cache' }, headers || {}) }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
          res.resume();
          resolve(httpGet(new URL(res.headers.location, url).toString(), headers, timeoutMs, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(timeoutMs || 20000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }
  function httpDownload(url, dest, onProgress, hops) {
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(url); } catch (e) { reject(e); return; }
      const mod = u.protocol === 'http:' ? http : https;
      const req = mod.get(u, { headers: { 'User-Agent': 'tfrog-library' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 6) {
          res.resume();
          resolve(httpDownload(new URL(res.headers.location, url).toString(), dest, onProgress, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const total = parseInt(res.headers['content-length'], 10) || 0;
        const hash = crypto.createHash('sha256');
        const out = fs.createWriteStream(dest);
        let got = 0;
        res.on('data', c => { got += c.length; hash.update(c); if (onProgress) onProgress(got, total); });
        res.on('error', reject);
        out.on('error', reject);
        out.on('finish', () => resolve({ size: got, sha256: hash.digest('hex') }));
        res.pipe(out);
      });
      req.on('error', reject);
      req.setTimeout(60000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }
  const FF_BUILDS = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/';
  const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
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
  // manifest without its version numbers: if that changed, AE has to restart
  const manifestCore = s => String(s).replace(/ExtensionBundleVersion="[^"]*"/, '').replace(/(<Extension\s+Id="[^"]*"\s+Version=)"[^"]*"/, '$1""');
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
  // Python with torch + transformers: own setting, else AMVerge's Scene Scout environment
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
    const home = os.homedir();
    const la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const ad = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const roots = [];
    const custom = readText(path.join(ad, 'app.amverge', 'ai_storage_path.txt')).trim();
    if (custom) roots.push(custom);
    if (IS_WIN) {
      roots.push(path.join(la, 'AMVerge'), path.join(la, 'AMVerge', 'ai'), path.join(la, 'Programs', 'AMVerge', 'ai'));
      'CDEFGH'.split('').forEach(d => roots.push(d + ':\\AMVerge\\ai'));
    } else {
      roots.push(path.join(home, 'Library', 'Application Support', 'AMVerge'), path.join(home, '.local', 'share', 'AMVerge'));
    }
    roots.push(path.join(ad, 'app.amverge'));
    for (const r of roots) {
      add(path.join(r, 'runtime', 'pyenv', exe), path.join(r, 'hf-cache'), 'amverge');
      add(path.join(r, 'pyenv', exe), path.join(r, 'hf-cache'), 'amverge');
    }
    found.sort((x, y) => (y.source === 'custom') - (x.source === 'custom') || y.modelReady - x.modelReady);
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
      const e = Object.assign({}, process.env, {
        PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', TOKENIZERS_PARALLELISM: 'false',
        TRANSFORMERS_VERBOSITY: 'error', HF_HUB_DISABLE_PROGRESS_BARS: '1'
      });
      if (env.hfHome) { e.HF_HOME = env.hfHome; e.HF_HUB_CACHE = path.join(env.hfHome, 'hub'); delete e.TRANSFORMERS_CACHE; }
      if (env.fake) e.TFROG_AI_FAKE = '1';
      this.errTail = '';
      this.proc = cp.spawn(env.python, ['-u', this.script], { env: e, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc.stdout.on('data', d => {
        this.buf += d;
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim();
          this.buf = this.buf.slice(i + 1);
          if (!line) continue;
          let m;
          try { m = JSON.parse(line); } catch (x) { continue; }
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
        try { this.proc.stdin.write(line + '\n'); }
        catch (e) { clearTimeout(t); this.waiting.delete(id); reject(e); }
      });
    }
    stop() {
      if (!this.proc) return;
      try { this.proc.stdin.write('{"cmd":"quit"}\n'); } catch (e) { /* ignore */ }
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch (e) { /* ignore */ } }, 4000);
    }
  }

  /* ---------- Library ---------- */
  class Library extends EventEmitter {
    constructor(opts) {
      super();
      opts = opts || {};
      this.dir = opts.settingsDir || appDataDir();
      this.extPath = opts.extPath || null;
      this.version = manifestVersion(this.extPath) || FALLBACK_VERSION;
      this.update = null;
      this.ai = null;            // AiWorker
      this.aiState = 'off';      // off | loading | ready | error
      this.aiInfo = null;
      this.aiError = '';
      this.aiLeft = 0;           // clips still to index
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
      this.watchers = [];
      this.scanning = false;
      this._bgDone = false;
    }

    async init() {
      try { fs.mkdirSync(this.dir, { recursive: true }); } catch (e) { /* ignore */ }
      const s = readJson(path.join(this.dir, 'settings.json'), {});
      this.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), s && typeof s === 'object' ? s : {});
      ['favorites', 'recent', 'roots'].forEach(k => { if (!Array.isArray(this.settings[k])) this.settings[k] = []; });
      if (!this.settings.expanded || typeof this.settings.expanded !== 'object') this.settings.expanded = {};
    this.ffHome = path.join(this.dir, 'ffmpeg');
      await this.detectFfmpeg();
    }

    saveSettings() {
      clearTimeout(this._sT);
      this._sT = setTimeout(() => this.flushSettings(), 400);
    }
    flushSettings() {
      clearTimeout(this._sT);
      try { writeJsonSync(path.join(this.dir, 'settings.json'), this.settings, true); }
      catch (e) { this.emit('error', e); }
    }

    async detectFfmpeg() {
      const exe = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
      this.ff = await findFfmpeg(this.settings.ffmpeg, [path.join(this.dir, 'ffmpeg', exe)]);
      this.vp9 = true;
      if (this.ff) {
        const r = await run(this.ff.path, ['-hide_banner', '-encoders'], 15000);
        this.vp9 = (r.out + r.err).indexOf('libvpx-vp9') >= 0;
      }
      this.emit('ffmpeg', this.ff);
      return this.ff;
    }

    cacheFor(rootPath) {
      let c = this.caches.get(rootPath);
      if (!c) { c = new Cache(rootPath, this.dir, String(this.settings.cachePath || '').trim()); this.caches.set(rootPath, c); }
      return c;
    }
    entry(a) { const c = this.caches.get(a.root); return c ? c.get(a) : null; }
    meta(a) { const e = this.entry(a); return e && e.meta ? e.meta : null; }

    thumbSize() { return THUMB_SIZES[this.settings.thumbRes] || THUMB_SIZES.medium; }
    stripWidth() { return STRIP_W[this.settings.thumbRes] || STRIP_W.medium; }
    stripFor(a) {
      const e = this.entry(a);
      return e && e.strip ? { path: this.cacheFor(a.root).abs(e.strip), v: e.tv || 0, n: e.sn || STRIP_N } : null;
    }
    // thumbnail folder changed: forget the open caches, scan again (thumbnails are rebuilt in the new place)
    async setCachePath(p) {
      this.caches.forEach(c => c.flush());
      this.caches.clear();
      this.jobs.clear(); this.hi = []; this.lo = [];
      this.settings.cachePath = p || '';
      this.saveSettings();
      if (this.ai) this.aiStop();
      await this.scanAll();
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
    _needsThumb(a) {
      if (!this.ff) return false;
      if (!this.thumbable(a)) return false;
      const e = this.entry(a);
      if (!e || e.thumb === undefined) return true;
      if (e.thumb === null) return false;                                    // failed before - don't retry every scan
      if (e.tsz !== undefined && e.tsz !== this.thumbSize()) return true;    // thumbnail size changed
      if ((a.type === 'video' || a.type === 'sequence') && e.strip === undefined) return true; // no hover strip yet
      return false;
    }
    _needsPreview(a) {
      if (a.type !== 'video' && a.type !== 'sequence') return false;
      if (a.side && a.side.video) return false;
      const e = this.entry(a);
      return !(e && e.preview !== undefined);
    }

    progress() {
      let t = 0, p = 0;
      this.jobs.forEach(j => { if (j.kind === 'thumb') t++; else p++; });
      return { thumbsLeft: t, previewsLeft: p, running: this.running };
    }

    /* --- Queue --- */
    _enqueue(kind, a, hi) {
      const id = kind + '|' + a.key;
      let j = this.jobs.get(id);
      if (j) {
        if (hi && j.state === 'queued' && !j.hi) { j.hi = true; this.hi.push(j); }
        return;
      }
      j = { id, kind, a, state: 'queued', hi: !!hi };
      this.jobs.set(id, j);
      (hi ? this.hi : this.lo).push(j);
    }
    _next() {
      while (this.hi.length) { const j = this.hi.shift(); if (j.state === 'queued') return j; }
      while (this.lo.length) { const j = this.lo.shift(); if (j.state === 'queued') return j; }
      return null;
    }
    _pump() {
      const conc = Math.max(1, Math.min(8, parseInt(this.settings.concurrency, 10) || 3));
      while (this.running < conc) {
        const job = this._next();
        if (!job) break;
        job.state = 'running';
        this.running++;
        const p = job.kind === 'thumb' ? this._runThumb(job.a) : this._runPreview(job.a);
        p.catch(e => this.emit('error', e)).then(() => {
          job.state = 'done';
          this.running--;
          this.jobs.delete(job.id);
          this.emit('progress', this.progress());
          this._pump();
        });
      }
      if (!this.running && !this.hi.length && !this.lo.length) {
        if (this.ff && this.settings.bgPreviews && this.settings.hoverMode === 'video' && !this._bgDone) {
          this._bgDone = true;
          let n = 0;
          for (const a of this.assets) if (this._needsPreview(a)) { this._enqueue('preview', a, false); n++; }
          if (n) { this.emit('progress', this.progress()); this._pump(); return; }
        }
        this.emit('idle');
      }
    }
    queueAll() {
      this._bgDone = false;
      for (const a of this.assets) if (this._needsThumb(a)) this._enqueue('thumb', a, false);
      this.emit('progress', this.progress());
      this._pump();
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

    async _runThumb(a) {
      if (!this.ff) return;
      const c = this.cacheFor(a.root);
      const cur = c.get(a) || {};
      const f = {};
      try {
        if (!cur.meta && this.thumbable(a)) f.meta = await probe(this.ff.path, a);
        if (this.thumbable(a)) {
          const size = this.thumbSize();
          const r = await genThumb(this.ff.path, a, f.meta || cur.meta || {}, c.dir, a.ck, size, this.stripWidth());
          f.thumb = r.thumb;
          f.tsz = size;
          f.strip = r.strip;
          f.sn = r.sn;
          f.tv = Date.now();
        }
      } catch (err) {
        f.thumb = null;
        f.err = String(err && err.message || err).slice(0, 300);
      }
      c.patch(a, f);
      this.emit('thumb', a);
    }
    async _runPreview(a) {
      if (!this.ff) return;
      const c = this.cacheFor(a.root);
      const cur = c.get(a) || {};
      if (cur.preview !== undefined) { this.emit('preview', a); return; }
      const f = {};
      try {
        const meta = cur.meta || (f.meta = await probe(this.ff.path, a));
        f.preview = await genPreview(this.ff.path, this.vp9, a, meta, c.dir, a.ck);
        f.pv = Date.now();
      } catch (err) {
        f.preview = null;
        f.perr = String(err && err.message || err).slice(0, 300);
      }
      c.patch(a, f);
      this.emit('preview', a);
    }

    /* --- Scan --- */
    async scanAll() {
      if (this.scanning) { this._again = true; return; }
      this.scanning = true;
      this.emit('scan-start');
      const roots = [];
      for (const rp of this.settings.roots) {
        const r = { path: rp, name: path.basename(String(rp).replace(/[\\/]+$/, '')) || rp, tree: null, assets: [], error: null };
        try {
          const res = await scanRoot(rp);
          r.tree = res.tree;
          r.tree.name = r.name;
          r.assets = res.assets;
          const c = this.cacheFor(rp);
          c.sync(r.assets);
        } catch (e) { r.error = e.message; }
        roots.push(r);
      }
      this.roots = roots;
      this.assets = [];
      roots.forEach(r => { for (const a of r.assets) this.assets.push(a); });
      this.map = new Map(this.assets.map(a => [a.key, a]));
      this.scanning = false;
      this.setupWatchers();
      this.queueAll();
      this.emit('scan', this);
      if (this._again) { this._again = false; return this.scanAll(); }
    }

    setupWatchers() {
      this.watchers.forEach(w => { try { w.close(); } catch (e) { /* ignore */ } });
      this.watchers = [];
      if (!this.settings.watch) return;
      for (const r of this.roots) {
        if (r.error) continue;
        try {
          const w = fs.watch(r.path, { recursive: true }, (ev, fn) => {
            if (fn) {
              const f = String(fn).replace(/\\/g, '/');
              if (f.indexOf(CACHE_DIR) === 0 || f.indexOf('/' + CACHE_DIR) >= 0 || /\.tmp$/i.test(f)) return;
            }
            clearTimeout(this._wT);
            this._wT = setTimeout(() => { this.emit('changed'); this.scanAll(); }, 1200);
          });
          w.on('error', () => { /* ignore */ });
          this.watchers.push(w);
        } catch (e) { /* recursive watch not available */ }
      }
    }

    get(key) { return this.map.get(key); }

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
    addRoot(p) {
      const k = normKey(p);
      if (this.settings.roots.some(r => normKey(r) === k)) return false;
      this.settings.roots.push(p);
      this.saveSettings();
      return true;
    }
    removeRoot(p) {
      this.settings.roots = this.settings.roots.filter(r => r !== p);
      this.caches.delete(p);
      this.saveSettings();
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

    async moveInto(assets, destDir) {
      let n = 0;
      const dest = path.resolve(destDir);
      for (const a of assets) {
        if (a.seqFolder) {
          if (path.resolve(path.dirname(a.dir)) === dest || isInside(dest, a.dir)) continue;
          await movePath(a.dir, await uniquePath(dest, path.basename(a.dir)));
          n++;
          continue;
        }
        if (path.resolve(a.dir) === dest) continue;
        const files = [];
        if (a.type === 'sequence') {
          const re = new RegExp('^' + a.seq.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\d{' + a.seq.pad + '}\\.' + a.seq.ext + '$', 'i');
          for (const f of await fsp.readdir(a.dir)) if (re.test(f)) files.push(f);
        } else files.push(a.file);
        if (a.side) ['thumb', 'video'].forEach(k => { if (a.side[k] && path.dirname(a.side[k]) === a.dir) files.push(path.basename(a.side[k])); });
        for (const f of files) {
          const dst = path.join(dest, f);
          if (exists(dst)) throw new Error('Already exists in target: ' + f);
        }
        for (const f of files) await movePath(path.join(a.dir, f), path.join(dest, f));
        n++;
      }
      return n;
    }

    async mkdir(parentDir, name) {
      const n = safeName(name);
      if (!n) throw new Error('Invalid name');
      const p = path.join(parentDir, n);
      if (exists(p)) throw new Error('Folder already exists');
      await fsp.mkdir(p);
      return p;
    }

    readFolderConfig(dir) { return readJson(path.join(dir, CONFIG_FILE), {}) || {}; }
    writeFolderConfig(dir, cfg) {
      const clean = {};
      Object.keys(cfg).forEach(k => { const v = cfg[k]; if (v !== '' && v !== null && v !== undefined) clean[k] = v; });
      const p = path.join(dir, CONFIG_FILE);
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
      for (const r of this.roots) { try { this.cacheFor(r.path).clear(); } catch (e) { /* ignore */ } }
      await this.scanAll();
    }

    /* --- AI search --- */
    aiEnv() { return findAiEnv(this.settings); }
    aiModel() { return String(this.settings.aiModel || AI_MODEL).trim(); }
    _aiTouch() {
      clearTimeout(this._aiIdle);
      const min = parseInt(this.settings.aiIdleMinutes, 10);
      if (min > 0) this._aiIdle = setTimeout(() => { if (!this._aiIndexing) this.aiStop(); }, min * 60000);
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
      const script = path.join(this.extPath || '', 'ai', 'tfrog_ai.py');
      if (!exists(script)) throw new Error('ai/tfrog_ai.py is missing – reinstall the panel');
      if (!this.ai) {
        this.ai = new AiWorker(script);
        this.ai.on('exit', why => {
          if (this.aiState === 'loading') { this.aiState = 'error'; this.aiError = why; }
          else if (this.aiState === 'ready') this.aiState = 'off';
          this.emit('ai');
        });
      }
      this._aiStarting = (async () => {
        this.aiState = 'loading';
        this.aiError = '';
        this.emit('ai');
        this.ai.start(env);
        const r = await this.ai.request('load', { model: this.aiModel(), allowDownload: !!this.settings.aiAllowDownload }, 20 * 60000);
        this.aiInfo = { device: r.device, gpu: r.gpu, model: r.model, dim: r.dim, python: env.python, source: env.source };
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
    aiStop() {
      clearTimeout(this._aiIdle);
      if (this.ai) this.ai.stop();
      this.aiState = 'off';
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
        for (const k in known) if (!keys.has(k)) { stale = true; break; }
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
          await this.ai.request('prune', { index: j.dir, keep: j.r.assets.map(a => a.ck) }, 60000);
          for (let i = 0; i < j.todo.length; i += 24) {
            const batch = j.todo.slice(i, i + 24);
            await this.ai.request('embed', { index: j.dir, items: batch }, 15 * 60000);
            this.aiLeft = Math.max(0, this.aiLeft - batch.length);
            this.emit('ai-progress', this.aiLeft);
            if ((i / 24) % 20 === 19) await this.ai.request('save', { index: j.dir }, 120000);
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
    async aiSearch(text, limit) {
      await this.aiStart();
      const roots = this.roots.filter(r => !r.error);
      const res = await this.ai.request('search', { indexes: roots.map(r => this.aiIndexDir(r.path)), text, limit: limit || 600 }, 120000);
      this._aiTouch();
      const maps = roots.map(r => new Map(r.assets.map(a => [a.ck, a])));
      return (res.hits || []).map(h => ({ a: maps[h[0]] && maps[h[0]].get(h[1]), score: h[2] })).filter(x => x.a);
    }
    aiShouldAutoIndex() {
      if (!this.settings.aiEnabled || !this.settings.aiAutoIndex || this.aiState === 'error' || this.aiState === 'loading') return false;
      const env = this.aiEnv();
      return !!(env && (env.modelReady || this.settings.aiAllowDownload));
    }

    flushAll() {
      this.flushSettings();
      this.caches.forEach(c => c.flush());
    }

    /* --- ffmpeg download (Windows): static GPL build from github.com/BtbN/FFmpeg-Builds --- */
    async downloadFfmpeg(onProgress, opts) {
      opts = opts || {};
      if (!IS_WIN && !opts.test) throw new Error('Automatic download is for Windows. On macOS: brew install ffmpeg');
      const prog = (stage, a, b) => { if (onProgress) onProgress(stage, a, b); };
      prog('check');
      // newest release build listed in checksums.sha256 (fallback: master build)
      let name = 'ffmpeg-master-latest-win64-gpl.zip', want = null;
      const base = opts.base || FF_BUILDS;
      try {
        const lines = String(await httpGet(base + 'checksums.sha256', null, 20000)).split(/\r?\n/);
        const sums = {};
        lines.forEach(l => { const m = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(l.trim()); if (m) sums[m[2]] = m[1]; });
        const rel = Object.keys(sums).filter(n => /^ffmpeg-n\d+\.\d+-latest-win64-gpl-\d+\.\d+\.zip$/.test(n))
          .sort((a, b) => cmpVer(/n(\d+\.\d+)/.exec(b)[1], /n(\d+\.\d+)/.exec(a)[1]));
        if (opts.name) name = opts.name; else if (rel.length) name = rel[0];
        want = sums[name] || null;
      } catch (e) { /* no checksum list -> download unchecked master build */ }
      const tmp = path.join(os.tmpdir(), 'tfrog-ffmpeg-' + Date.now());
      fs.mkdirSync(tmp, { recursive: true });
      try {
        const zip = path.join(tmp, name);
        const dl = await httpDownload(base + name, zip, (g, t) => prog('download', g, t));
        if (want && dl.sha256 !== want) throw new Error('Checksum mismatch for ' + name + ' – try again later');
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
        const found = listFiles(out).filter(p => path.basename(p).toLowerCase() === exe || (opts.test && path.basename(p).toLowerCase() === 'ffmpeg.exe'));
        if (!found.length) throw new Error('ffmpeg not found in the download (' + lastLine(r.err) + ')');
        const home = this.ffHome || path.join(this.dir, 'ffmpeg');
        try { rmrf(home); } catch (e) { /* ignore */ }
        fs.mkdirSync(home, { recursive: true });
        const target = path.join(home, exe);
        fs.copyFileSync(found[0], target);
        try { fs.chmodSync(target, 0o755); } catch (e) { /* ignore */ }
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
        const probe = path.join(this.extPath, '.tfrog-write-test');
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

    async checkUpdate() {
      const repo = this.updateRepo;
      let base = this.settings.updateBase || ('https://raw.githubusercontent.com/' + repo + '/main/');
      if (!this.settings.updateBase) {
        // pin to the newest commit: 'main' on raw.githubusercontent can be cached for minutes
        try {
          const sha = String(await httpGet('https://api.github.com/repos/' + repo + '/commits/main', { Accept: 'application/vnd.github.sha' }, 10000)).trim();
          if (/^[0-9a-f]{40}$/.test(sha)) base = 'https://raw.githubusercontent.com/' + repo + '/' + sha + '/';
        } catch (e) { /* API limit / offline -> plain main */ }
      }
      const info = JSON.parse(String(await httpGet(base + 'version.json?t=' + Date.now(), null, 15000)));
      if (!info || !info.version || !Array.isArray(info.files) || !info.files.length) throw new Error('version.json on GitHub is invalid');
      this.settings.lastUpdateCheck = Date.now();
      this.saveSettings();
      const r = { version: String(info.version), notes: String(info.notes || ''), newer: cmpVer(info.version, this.version) > 0, base, info };
      this.update = r.newer ? r : null;
      this.emit('update', this.update);
      return r;
    }

    async installUpdate(upd, onProgress) {
      if (!upd || !upd.info) throw new Error('No update data');
      const kind = this.installKind();
      if (kind === 'dev') throw new Error('This panel runs from a git checkout or a linked folder – update it with "git pull".');
      if (kind === 'readonly') throw new Error('The panel folder is write-protected (installed with the ZXP Installer). Download the new .zxp instead.');
      const dst = path.resolve(this.extPath);
      const wasSigned = exists(path.join(dst, 'META-INF', 'signatures.xml'));
      const files = upd.info.files.map(f => {
        const rel = String(f.path || '').replace(/\\/g, '/');
        if (!rel || rel.split('/').indexOf('..') >= 0 || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new Error('Bad path in version.json: ' + rel);
        return { rel, sha256: f.sha256 };
      });
      const stage = path.join(os.tmpdir(), 'tfrog-library-update-' + Date.now());
      try {
        let i = 0;
        for (const f of files) {
          const buf = await httpGet(upd.base + 'tfrog.library/' + f.rel.split('/').map(encodeURIComponent).join('/'), null, 60000);
          if (f.sha256 && sha256(buf) !== f.sha256) throw new Error('Checksum mismatch: ' + f.rel + ' (try again in a minute)');
          const out = path.join(stage, ...f.rel.split('/'));
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, buf);
          if (onProgress) onProgress(++i, files.length);
        }
        if (!exists(path.join(stage, 'CSXS', 'manifest.xml'))) throw new Error('Update is missing CSXS/manifest.xml');
        const restart = manifestCore(readText(path.join(dst, 'CSXS', 'manifest.xml'))) !== manifestCore(readText(path.join(stage, 'CSXS', 'manifest.xml')));
        // everything downloaded and checked -> copy over the installed panel
        const keep = new Set();
        for (const f of files) {
          const out = path.join(dst, ...f.rel.split('/'));
          keep.add(out.toLowerCase());
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.copyFileSync(path.join(stage, ...f.rel.split('/')), out);
        }
        for (const p of listFiles(dst)) { if (!keep.has(p.toLowerCase())) { try { fs.unlinkSync(p); } catch (e) { /* ignore */ } } }
        if (wasSigned) {
          // the ZXP signature no longer matches the updated files -> drop it and let CEP load the panel unsigned
          try { rmrf(path.join(dst, 'META-INF')); } catch (e) { /* ignore */ }
          this.enableDebugMode();
        }
        this.update = null;
        return { version: upd.version, restart, unsigned: wasSigned };
      } finally {
        try { rmrf(stage); } catch (e) { /* ignore */ }
      }
    }
  }

  return {
    FALLBACK_VERSION, UPDATE_REPO, IS_WIN, CACHE_DIR, CONFIG_FILE, BLEND_MODES, FIT_MODES, TYPES,
    Library, AiWorker, findAiEnv, AI_MODEL, THUMB_SIZES, scanRoot, detectSeq, parseProbe, findFfmpeg, fileUrl, uriToPath, normKey, cmpVer, path
  };
});
