/* EXRs that ffmpeg can't decode (DWAA / DWAB – e.g. Blender's lossy EXRs): the panel decodes the picked render layer
   itself (js/exr.js) and writes it as a small, uncompressed EXR that ffmpeg reads for thumbnails and hover strips.
   Runs in a worker thread when there is one (the panel stays smooth), else right here. */
'use strict';
const fs = require('fs');

// the layer (or the part's plain R/G/B) as RGBA floats, top row first, at most maxSide pixels on the long side
function decodeSmall(file, part, layer, maxSide) {
  const { EXRLoader, FloatType } = require('./exr.js');
  const b = fs.readFileSync(file);
  const L = new EXRLoader();
  L.type = FloatType;
  L.part = part || 0;
  L.layer = layer || null;
  const r = L.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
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
function writeExr(out, w, h, rgba) {
  const attrs = [];
  const attr = (name, type, data) => attrs.push(Buffer.from(name + '\0' + type + '\0', 'latin1'), i32(data.length), data);
  const i32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v, 0); return b; };
  const f32 = v => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };
  const box = (a, b2, c, d) => Buffer.concat([i32(a), i32(b2), i32(c), i32(d)]);
  const chans = ['A', 'B', 'G', 'R'];
  attr('channels', 'chlist', Buffer.concat(chans.map(c => Buffer.concat([Buffer.from(c + '\0', 'latin1'), i32(2), Buffer.from([0, 0, 0, 0]), i32(1), i32(1)])).concat([Buffer.from([0])])));
  attr('compression', 'compression', Buffer.from([0]));
  attr('dataWindow', 'box2i', box(0, 0, w - 1, h - 1));
  attr('displayWindow', 'box2i', box(0, 0, w - 1, h - 1));
  attr('lineOrder', 'lineOrder', Buffer.from([0]));
  attr('pixelAspectRatio', 'float', f32(1));
  attr('screenWindowCenter', 'v2f', Buffer.concat([f32(0), f32(0)]));
  attr('screenWindowWidth', 'float', f32(1));
  const head = Buffer.concat([Buffer.from([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0])].concat(attrs, [Buffer.from([0])]));
  const lineBytes = 8 + w * 4 * 4;
  const offs = Buffer.alloc(h * 8), body = Buffer.alloc(h * lineBytes);
  const ord = [3, 2, 1, 0];                            // A B G R -> index in RGBA
  for (let y = 0; y < h; y++) {
    const at = y * lineBytes;
    offs.writeBigUInt64LE(BigInt(head.length + offs.length + at), y * 8);
    body.writeInt32LE(y, at);
    body.writeInt32LE(w * 16, at + 4);
    let p = at + 8;
    for (const c of ord) for (let x = 0; x < w; x++, p += 4) body.writeFloatLE(rgba[(y * w + x) * 4 + c], p);
  }
  fs.writeFileSync(out, Buffer.concat([head, offs, body]));
}

function convert(job) {
  const r = decodeSmall(job.file, job.part, job.layer, job.maxSide);
  writeExr(job.out, r.w, r.h, r.rgba);
  return { w: r.fullW, h: r.fullH };
}

// worker side
let wt = null;
try { wt = require('worker_threads'); } catch (e) { wt = null; }
if (wt && !wt.isMainThread && wt.parentPort) {
  wt.parentPort.on('message', job => {
    try { wt.parentPort.postMessage({ id: job.id, ok: true, res: convert(job) }); }
    catch (e) { wt.parentPort.postMessage({ id: job.id, ok: false, err: String(e && e.message || e) }); }
  });
}

// panel side: one worker for all jobs; no worker possible -> decode here (between jobs the panel gets a breath)
let W = null, Wbroken = false, seq = 0;
const waiting = new Map();
function worker() {
  if (W || Wbroken || !wt || !wt.Worker) return W;
  try {
    W = new wt.Worker(__filename);
    W.on('message', m => { const p = waiting.get(m.id); if (!p) return; waiting.delete(m.id); if (m.ok) p.resolve(m.res); else p.reject(new Error(m.err)); });
    const fail = e => { Wbroken = true; W = null; for (const p of waiting.values()) p.retry(); waiting.clear(); if (e) console.warn('[exr] worker:', e.message || e); };
    W.on('error', fail);
    W.on('exit', code => { if (code) fail(new Error('exit ' + code)); else W = null; });
    if (W.unref) W.unref();
  } catch (e) { Wbroken = true; W = null; }
  return W;
}
function toFile(job) {
  return new Promise((resolve, reject) => {
    const here = () => setImmediate(() => { try { resolve(convert(job)); } catch (e) { reject(e); } });
    const w = worker();
    if (!w) { here(); return; }
    const id = ++seq;
    waiting.set(id, { resolve, reject, retry: here });
    w.postMessage(Object.assign({ id }, job));
  });
}

module.exports = { toFile, decodeSmall, writeExr };
