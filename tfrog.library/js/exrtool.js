/* EXRs that ffmpeg can't decode (DWAA / DWAB – e.g. Blender's lossy EXRs): the picked render layer is decoded by
   js/exr.js and written as a small, uncompressed EXR that ffmpeg reads for thumbnails and hover strips.
   In the panel this always runs in Web Workers (a few in parallel) – never on the panel's own thread, so the panel
   can't freeze, however many EXR sequences there are. Outside the panel (tests) in a worker thread or right here. */
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

/* ---------- pure JS: runs in the Web Worker too (copied into it as text) ---------- */

// the layer (or the part's plain R/G/B) as RGBA floats, top row first, at most maxSide pixels on the long side
function decodeSmall(lib, ab, part, layer, maxSide) {
  const L = new lib.EXRLoader();
  L.type = lib.FloatType;
  L.part = part || 0;
  L.layer = layer || null;
  const r = L.parse(ab);
  const W = r.width, H = r.height, src = r.data;     // rows bottom-up
  const k = Math.max(1, Math.ceil(Math.max(W, H) / (maxSide || 1024)));
  const w = Math.max(1, Math.floor(W / k)), h = Math.max(1, Math.floor(H / k));
  const out = new Float32Array(w * h * 4);
  const n = k * k;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let yy = 0; yy < k; yy++) {
        const row = H - 1 - (y * k + yy);
        let i = (row * W + x * k) * 4;
        for (let xx = 0; xx < k; xx++, i += 4) { s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3]; }
      }
      const o = (y * w + x) * 4;
      out[o] = s0 / n; out[o + 1] = s1 / n; out[o + 2] = s2 / n; out[o + 3] = s3 / n;
    }
  }
  return { w, h, rgba: out, fullW: W, fullH: H };
}

// a plain single-part scanline EXR: channels A, B, G, R as 32-bit float, no compression
function exrBytes(w, h, rgba) {
  const parts = [];
  const str = s => { const u = new Uint8Array(s.length + 1); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const num = (fn, vals) => { const u = new Uint8Array(vals.length * 4), dv = new DataView(u.buffer); vals.forEach((v, i) => dv[fn](i * 4, v, true)); return u; };
  const i32 = (...v) => num('setInt32', v), f32 = (...v) => num('setFloat32', v);
  const attr = (name, type, data) => { parts.push(str(name), str(type), i32(data.length), data); };
  const cat = list => { let n = 0; list.forEach(u => { n += u.length; }); const o = new Uint8Array(n); let p = 0; list.forEach(u => { o.set(u, p); p += u.length; }); return o; };
  const chans = ['A', 'B', 'G', 'R'];
  attr('channels', 'chlist', cat(chans.map(c => cat([str(c), i32(2), new Uint8Array(4), i32(1, 1)])).concat([new Uint8Array(1)])));
  attr('compression', 'compression', new Uint8Array([0]));
  attr('dataWindow', 'box2i', i32(0, 0, w - 1, h - 1));
  attr('displayWindow', 'box2i', i32(0, 0, w - 1, h - 1));
  attr('lineOrder', 'lineOrder', new Uint8Array([0]));
  attr('pixelAspectRatio', 'float', f32(1));
  attr('screenWindowCenter', 'v2f', f32(0, 0));
  attr('screenWindowWidth', 'float', f32(1));
  const head = cat([new Uint8Array([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0])].concat(parts, [new Uint8Array(1)]));
  const lineBytes = 8 + w * 16, tableAt = head.length, dataAt = tableAt + h * 8;
  const out = new Uint8Array(dataAt + h * lineBytes);
  out.set(head, 0);
  const dv = new DataView(out.buffer);
  const ord = [3, 2, 1, 0];                            // A B G R -> index in RGBA
  for (let y = 0; y < h; y++) {
    const at = dataAt + y * lineBytes;
    dv.setUint32(tableAt + y * 8, at, true);           // files stay far below 4 GB: high word 0
    dv.setUint32(tableAt + y * 8 + 4, 0, true);
    dv.setInt32(at, y, true);
    dv.setInt32(at + 4, w * 16, true);
    let p = at + 8;
    for (const c of ord) for (let x = 0; x < w; x++, p += 4) dv.setFloat32(p, rgba[(y * w + x) * 4 + c], true);
  }
  return out;
}

function convertBuffer(lib, ab, job) {
  const r = decodeSmall(lib, ab, job.part, job.layer, job.maxSide);
  return { bytes: exrBytes(r.w, r.h, r.rgba), fullW: r.fullW, fullH: r.fullH };
}

/* ---------- Web Workers (the panel) ---------- */

let WSRC = null;
function workerSource(jsDir) {
  if (WSRC) return WSRC;
  const rd = f => fs.readFileSync(path.join(jsDir, f), 'utf8');
  const own = t => '(function () {\n' + t + '\n})();';   // each file in its own scope (both have an unzlibSync)
  WSRC = [own(rd('fflate.js')), own(rd('exr.js')), decodeSmall.toString(), exrBytes.toString(), convertBuffer.toString(),
    `self.onmessage = e => {
      const j = e.data;
      try { const r = convertBuffer(self.EXRLib, j.ab, j); self.postMessage({ id: j.id, ok: true, bytes: r.bytes, fullW: r.fullW, fullH: r.fullH }, [r.bytes.buffer]); }
      catch (err) { self.postMessage({ id: j.id, ok: false, err: String(err && err.message || err) }); }
    };`].join('\n;\n');
  return WSRC;
}

const POOL = { list: [], queue: [], broken: false, url: null, seq: 0 };
function poolSize(win) {
  const n = (win.navigator && win.navigator.hardwareConcurrency) || 4;
  return Math.max(1, Math.min(4, Math.floor(n / 2)));
}
function startWorker(win, jsDir) {
  if (!POOL.url) POOL.url = win.URL.createObjectURL(new win.Blob([workerSource(jsDir)], { type: 'text/javascript' }));
  const w = { worker: new win.Worker(POOL.url), job: null };
  w.worker.onmessage = e => {
    w.ok = true;
    const j = w.job;
    w.job = null;
    if (j && j.timer) clearTimeout(j.timer);
    if (j) { if (e.data.ok) j.resolve(e.data); else j.reject(new Error(e.data.err)); }
    pump(win, jsDir);
  };
  w.worker.onerror = e => {
    try { e.preventDefault(); } catch (x) { /* ignore */ }
    const j = w.job;
    w.job = null;
    if (j) j.reject(new Error('EXR worker: ' + (e.message || 'failed')));
    try { w.worker.terminate(); } catch (x) { /* ignore */ }
    POOL.list = POOL.list.filter(x => x !== w);
    if (!w.ok) POOL.broken = true;         // never worked (can't start here): no workers in this panel
    pump(win, jsDir);
  };
  POOL.list.push(w);
  return w;
}
function pump(win, jsDir) {
  while (POOL.queue.length) {
    let w = POOL.list.find(x => !x.job);
    if (!w && POOL.list.length < poolSize(win) && !POOL.broken) {
      try { w = startWorker(win, jsDir); } catch (e) { POOL.broken = true; }
    }
    if (!w) {
      if (!POOL.list.length) { const err = new Error('EXR (DWAA/DWAB): no background worker in this panel'); POOL.queue.splice(0).forEach(j => j.reject(err)); }
      return;
    }
    const j = POOL.queue.shift();
    w.job = j;
    // a frame that takes more than 3 minutes: that worker is replaced
    j.timer = setTimeout(() => {
      if (w.job !== j) return;
      w.job = null;
      try { w.worker.terminate(); } catch (x) { /* ignore */ }
      POOL.list = POOL.list.filter(x => x !== w);
      j.reject(new Error('EXR took too long'));
      pump(win, jsDir);
    }, 180000);
    w.worker.postMessage({ id: ++POOL.seq, ab: j.ab, part: j.part, layer: j.layer, maxSide: j.maxSide }, [j.ab]);
    j.ab = null;
  }
}

/* ---------- worker_threads / here (outside the panel) ---------- */

let wt = null;
try { wt = require('worker_threads'); } catch (e) { wt = null; }
if (wt && !wt.isMainThread && wt.parentPort) {
  wt.parentPort.on('message', job => {
    try {
      const b = fs.readFileSync(job.file);
      const r = convertBuffer(require('./exr.js'), b.buffer.slice(b.byteOffset, b.byteOffset + b.length), job);
      fs.writeFileSync(job.out, r.bytes);
      wt.parentPort.postMessage({ id: job.id, ok: true, res: { w: r.fullW, h: r.fullH } });
    } catch (e) { wt.parentPort.postMessage({ id: job.id, ok: false, err: String(e && e.message || e) }); }
  });
}
let NW = null, NWbroken = false, nseq = 0;
const waiting = new Map();
function nodeWorker() {
  if (NW || NWbroken || !wt || !wt.Worker) return NW;
  try {
    NW = new wt.Worker(__filename);
    NW.on('message', m => { const p = waiting.get(m.id); if (!p) return; waiting.delete(m.id); if (m.ok) p.resolve(m.res); else p.reject(new Error(m.err)); });
    const fail = e => { NWbroken = true; NW = null; for (const p of waiting.values()) p.reject(e || new Error('worker stopped')); waiting.clear(); };
    NW.on('error', fail);
    NW.on('exit', code => { if (code) fail(new Error('exit ' + code)); else NW = null; });
    if (NW.unref) NW.unref();
  } catch (e) { NWbroken = true; NW = null; }
  return NW;
}

/* ---------- the one entry point ---------- */

// job: { file, part, layer, out, maxSide }; win: the panel's window (Web Workers) or null
async function toFile(job, win, jsDir) {
  if (win && win.Worker && win.Blob && win.URL) {
    const b = await fsp.readFile(job.file);
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    const r = await new Promise((resolve, reject) => { POOL.queue.push({ ab, part: job.part, layer: job.layer, maxSide: job.maxSide, resolve, reject }); pump(win, jsDir || __dirname); });
    await fsp.writeFile(job.out, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength));
    return { w: r.fullW, h: r.fullH };
  }
  if (win) throw new Error('EXR (DWAA/DWAB): no background worker in this panel');   // never on the panel's own thread
  const w = nodeWorker();
  if (w) return new Promise((resolve, reject) => { const id = ++nseq; waiting.set(id, { resolve, reject }); w.postMessage(Object.assign({ id }, job)); });
  const b = await fsp.readFile(job.file);
  const r = convertBuffer(require('./exr.js'), b.buffer.slice(b.byteOffset, b.byteOffset + b.length), job);
  await fsp.writeFile(job.out, r.bytes);
  return { w: r.fullW, h: r.fullH };
}

module.exports = { toFile, decodeSmall, exrBytes };
