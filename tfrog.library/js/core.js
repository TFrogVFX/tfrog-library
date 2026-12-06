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
  const THUMB = 400;   // max edge of a thumbnail
  const PREV = 360;    // max edge of a hover preview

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
    thumbSize: 150,
    recursive: true,
    bgPreviews: true,
    concurrency: 2,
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
    nativeDragBeta: false,   // experimental native drag helper (Windows), off by default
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

  async function genThumb(ff, a, meta, dir, ck) {
    await fsp.mkdir(path.join(dir, 'thumbs'), { recursive: true });
    const png = !!(meta.alpha || meta.pix === 'pal8' || a.type === 'audio');
    const rel = 'thumbs/' + ck + (png ? '.png' : '.jpg');
    const out = path.join(dir, rel);
    try { fs.unlinkSync(out); } catch (e) { /* ignore */ }
    // JPG: full-range YUV (correct blacks), no deprecated yuvj formats -> works with old and new ffmpeg
    const enc = png ? ['-pix_fmt', 'rgba'] : ['-q:v', '3', '-strict', 'unofficial'];
    const vf = scaleF(THUMB) + (png ? '' : ':out_range=full');
    let tries;
    if (a.type === 'audio') {
      tries = [PRE.concat(['-i', a.path, '-filter_complex',
        'aformat=channel_layouts=mono,showwavespic=s=480x160:colors=0xc4f240', '-frames:v', '1', '-update', '1', out])];
    } else {
      let inp;
      if (a.type === 'video') {
        const t = meta.dur > 1 ? Math.max(0, Math.min(meta.dur * 0.3, meta.dur - 0.5)) : 0;
        inp = [t > 0 ? ['-ss', t.toFixed(3), '-i', a.path] : ['-i', a.path], ['-i', a.path]];
      } else if (a.type === 'sequence') inp = [trc(a.seq.ext).concat(['-i', a.seq.mid])];
      else inp = [trc(a.ext).concat(['-i', a.path])];
      tries = inp.map(i => PRE.concat(i, ['-frames:v', '1', '-vf', vf], enc, ['-update', '1', out]));
    }
    let r = null;
    for (const args of tries) {
      r = await run(ff, args, 90000);
      if (exists(out) && fs.statSync(out).size > 0) return rel;
    }
    throw new Error(lastLine(r && r.err));
  }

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
    constructor(rootPath, fallbackBase) {
      this.root = rootPath;
      const primary = path.join(rootPath, CACHE_DIR);
      try {
        const isNew = !exists(primary);
        fs.mkdirSync(primary, { recursive: true });
        const probeFile = path.join(primary, '.w');
        fs.writeFileSync(probeFile, '1');
        fs.unlinkSync(probeFile);
        this.dir = primary;
        if (IS_WIN && isNew) { try { cp.spawn('attrib', ['+h', primary], { windowsHide: true }).on('error', () => {}); } catch (e) { /* ignore */ } }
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
      ['thumb', 'preview'].forEach(k => {
        if (e[k] && (!keep || keep[k] !== e[k])) { try { fs.unlinkSync(path.join(this.dir, e[k])); } catch (x) { /* ignore */ } }
      });
    }
    invalidate(a) { const e = this.items[a.ck]; if (e) { this._unlinkFiles(e); delete this.items[a.ck]; this.save(); } }
    save() { clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 1500); }
    flush() {
      clearTimeout(this._t);
      try { writeJsonSync(this.file, { v: CACHE_VER, items: this.items }); } catch (e) { /* ignore */ }
    }
    clear() {
      clearTimeout(this._t);
      try { rmrf(path.join(this.dir, 'thumbs')); } catch (e) { /* ignore */ }
      try { rmrf(path.join(this.dir, 'previews')); } catch (e) { /* ignore */ }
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

  /* ---------- Native drag helper (Windows) ----------
     helper/dragdrop.ps1 runs as one long-lived process. A drag command makes it start a real Windows
     file drag (CF_HDROP + thumbnail), so After Effects handles the drop itself (layer order, start time). */
  class NativeDrag extends EventEmitter {
    constructor(extPath) {
      super();
      this.extPath = extPath;
      this.proc = null;
      this.ok = false;
      this.broken = false;
      this.pending = null;
      this.buf = '';
      this.lastErr = '';
    }
    get available() { return IS_WIN && !!this.extPath && exists(path.join(this.extPath, 'helper', 'dragdrop.ps1')); }
    get ready() { return this.ok && !this.broken && !this.pending && !!this.proc; }
    start() {
      if (this.proc || !this.available) return;
      const script = path.join(path.resolve(this.extPath), 'helper', 'dragdrop.ps1');
      try {
        this.proc = cp.spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script],
          { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (e) { this.lastErr = String(e); this.proc = null; return; }
      this.proc.stdout.on('data', d => {
        this.buf += d;
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim();
          this.buf = this.buf.slice(i + 1);
          if (line) this._msg(line);
        }
      });
      this.proc.stderr.on('data', d => { this.lastErr = (this.lastErr + String(d)).slice(-600); });
      this.proc.on('error', e => { this.lastErr = String(e); });
      this.proc.on('exit', () => {
        this.ok = false;
        this.proc = null;
        if (this.pending) { const p = this.pending; this.pending = null; p({ ev: 'error', message: 'drag helper stopped' }); }
        this.emit('exit');
      });
    }
    _msg(line) {
      let m;
      try { m = JSON.parse(line); } catch (e) { return; }
      if (m.ev === 'ready') { this.ok = true; this.emit('ready'); return; }
      if (m.ev === 'error' && !this.pending) { this.lastErr = m.message || ''; this.broken = true; this.emit('broken', this.lastErr); return; }
      if (this.pending) { const p = this.pending; this.pending = null; p(m); }
    }
    drag(files, image) {
      return new Promise(resolve => {
        if (!this.ready) { resolve(null); return; }
        this.pending = resolve;
        // ASCII-only JSON: no console code-page trouble with umlauts in paths
        const line = JSON.stringify({ cmd: 'drag', files, image: image || '' })
          .replace(/[\u007f-\uffff]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
        try { this.proc.stdin.write(line + '\n'); }
        catch (e) { this.pending = null; resolve({ ev: 'error', message: String(e) }); }
      });
    }
    stop() {
      if (!this.proc) return;
      try { this.proc.stdin.write('{"cmd":"quit"}\n'); } catch (e) { /* ignore */ }
      try { this.proc.kill(); } catch (e) { /* ignore */ }
      this.proc = null;
      this.ok = false;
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
      if (!c) { c = new Cache(rootPath, this.dir); this.caches.set(rootPath, c); }
      return c;
    }
    entry(a) { const c = this.caches.get(a.root); return c ? c.get(a) : null; }
    meta(a) { const e = this.entry(a); return e && e.meta ? e.meta : null; }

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
      if (!this.thumbable(a) && !(a.side && a.side.thumb)) return false;
      const e = this.entry(a);
      if (a.side && a.side.thumb) return !(e && e.meta) && this.thumbable(a);
      return !(e && e.thumb !== undefined);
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
      const conc = Math.max(1, Math.min(6, parseInt(this.settings.concurrency, 10) || 2));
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
        if (this.ff && this.settings.bgPreviews && !this._bgDone) {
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
      if (a.type === 'video' || a.type === 'sequence') this._enqueue('preview', a, true);
      this._pump();
    }

    async _runThumb(a) {
      if (!this.ff) return;
      const c = this.cacheFor(a.root);
      const cur = c.get(a) || {};
      const f = {};
      try {
        if (!cur.meta && this.thumbable(a)) f.meta = await probe(this.ff.path, a);
        if (!(a.side && a.side.thumb) && this.thumbable(a)) {
          f.thumb = await genThumb(this.ff.path, a, f.meta || cur.meta || {}, c.dir, a.ck);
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
      if (this.isDevInstall()) throw new Error('This panel runs from a git checkout or a linked folder – update it with "git pull".');
      const dst = path.resolve(this.extPath);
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
        this.update = null;
        return { version: upd.version, restart };
      } finally {
        try { rmrf(stage); } catch (e) { /* ignore */ }
      }
    }
  }

  return {
    FALLBACK_VERSION, UPDATE_REPO, IS_WIN, CACHE_DIR, CONFIG_FILE, BLEND_MODES, FIT_MODES, TYPES,
    Library, NativeDrag, scanRoot, detectSeq, parseProbe, findFfmpeg, fileUrl, uriToPath, normKey, cmpVer, path
  };
});
