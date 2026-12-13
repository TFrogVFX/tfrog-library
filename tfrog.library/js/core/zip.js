/*  Library (tfrog) — core/zip.js
    ZIP files (scene packs): reading, writing, unpacking – stored entries, ZIP64 for big files, UTF-8 names.
    A part of core.js that lives in its own file (see core.js: part()). In the panel it is a <script> before core.js
    and waits in window.TFCoreParts; in plain Node (tests, tools) core.js reads it from disk. */
(function (factory) {
  if (typeof window !== 'undefined' && window.document) (window.TFCoreParts = window.TFCoreParts || {}).zip = factory;
  else if (typeof module === 'object' && module.exports) module.exports = factory;
})(function (require) {
  'use strict';
  const fs = require('fs');
  const fsp = fs.promises;
  const path = require('path');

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

  return { crc32, ZipOut, zipList, zipRead, zipExtract };
});
