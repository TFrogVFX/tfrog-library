/*  Library (tfrog) — core/pictures.js
    What is read from the names and pictures of clips: the same clip in several sizes, the colour of a green screen.
    A part of core.js that lives in its own file (see core.js: part()). In the panel it is a <script> before core.js
    and waits in window.TFCoreParts; in plain Node (tests, tools) core.js reads it from disk. */
(function (factory) {
  if (typeof window !== 'undefined' && window.document) (window.TFCoreParts = window.TFCoreParts || {}).pictures = factory;
  else if (typeof module === 'object' && module.exports) module.exports = factory;
})(function (require) {
  'use strict';

  /* ---------- The same clip in several sizes (leak_01_1080p.mov, leak_01_4K.mov) ----------
     sizeStem(name) -> { stem, h } when the name carries a size (h: the height that size stands for), else null.
     sizeVariants(list, metaOf) -> [[asset, …], …]: the clips of `list` that are one clip in several sizes – same
     folder, same kind, the same name without the size, each size once – the biggest first. Only when the pictures
     are known: their sizes differ, have the same shape and are the size the name says, and the clips have the same
     length – a name alone ("Naruto 480" and "Naruto 720" are two episodes) doesn't make two clips one. */
  const SIZE_TOKEN = /(^|[ _\-.(\[])(\d{3,4}x\d{3,4}|\d{3,4}p|[248]k|uhd|fhd|qhd|hd|sd|4320|2160|1440|1080|720|480)(?=$|[ _\-.)\]])/i;
  const SIZE_H = { '8k': 4320, '4k': 2160, uhd: 2160, '2k': 1440, qhd: 1440, fhd: 1080, hd: 720, sd: 480 };
  function sizeStem(name) {
    const m = SIZE_TOKEN.exec(String(name || ''));
    if (!m) return null;
    const t = m[2].toLowerCase();
    const h = SIZE_H[t] || (t.indexOf('x') > 0 ? +t.split('x')[1] : parseInt(t, 10));
    if (!(h >= 240 && h <= 8640)) return null;
    const stem = (name.slice(0, m.index) + m[1] + name.slice(m.index + m[0].length)).replace(/\(\s*\)|\[\s*\]/g, '').replace(/[ _\-.]+/g, ' ').trim().toLowerCase();
    return stem ? { stem, h } : null;
  }
  function sizeVariants(list, metaOf) {
    const by = new Map(), plain = new Map();
    for (const a of list) {
      if (!/^(video|image|sequence)$/.test(a.type)) continue;
      // the name as it is on disk (the name shown may be tidied) – a sequence: what stands before its numbers
      const nm = a.type === 'sequence' && a.seq && a.seq.prefix ? String(a.seq.prefix).replace(/[ _\-.]+$/, '') : a.file ? String(a.file).replace(/\.[^.]+$/, '') : String(a.name);
      if (a._ss === undefined) a._ss = sizeStem(nm);
      const k0 = a.root + '|' + (a.folder || '') + '|' + a.type + '|';
      if (a._ss) { const k = k0 + a._ss.stem; if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
      else plain.set(k0 + nm.replace(/[ _\-.]+/g, ' ').trim().toLowerCase(), a);
    }
    // only what is known: every picture's size (different, the same shape, the size its name says) and – for
    // clips – the same length. -> the clips, the biggest first, or null
    const one = all => {
      if (all.length < 2 || all.length > 6) return null;
      const ms = all.map(a => (metaOf && metaOf(a)) || null);
      if (!ms.every(m => m && m.w > 0 && m.h > 0)) return null;
      const shape = ms[0].w / ms[0].h;
      if (new Set(ms.map(m => m.w + 'x' + m.h)).size !== all.length) return null;
      if (ms.some(m => Math.abs(m.w / m.h - shape) > shape * 0.03)) return null;
      // ("Naruto 480" in 1080p is episode 480)
      if (all.some((a, i) => { if (!a._ss) return false; const real = Math.max(ms[i].h, Math.round(ms[i].w * 9 / 16)); return Math.abs(real - a._ss.h) > a._ss.h * 0.12; })) return null;
      const ds = ms.map(m => m.dur).filter(d => d > 0);
      if (all[0].type !== 'image' && (ds.length !== all.length || Math.max.apply(null, ds) - Math.min.apply(null, ds) > 0.15)) return null;
      return all.map((a, i) => [a, ms[i].w * ms[i].h]).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    };
    const out = [];
    by.forEach((g, k) => {
      if (new Set(g.map(a => a._ss.h)).size !== g.length) return;   // the same size twice: not told apart by size
      // the clip without a size in its name is one of them (the original) – when it fits; else the others alone
      const p = plain.get(k);
      const r = (p && one(g.concat([p]))) || one(g);
      if (r) out.push(r);
    });
    return out;
  }
  // what a size is called on a card: 4K, 1080p … (h: the height of the picture, or of the name)
  const sizeLabel = h => h >= 4000 ? '8K' : h >= 2000 ? '4K' : h >= 1400 && h < 1700 ? '1440p' : h + 'p';

  /* The colour of a green or blue screen in a picture (RGBA bytes, e.g. a thumbnail): the pixels that are clearly
     green (or clearly blue) – when they are a good part of the picture, their middle colour. -> [r, g, b] (0..1) or null */
  function screenColor(data, n) {
    const G = [0, 0, 0, 0], B = [0, 0, 0, 0];
    let seen = 0;
    const step = Math.max(1, Math.floor(n / 20000));
    for (let i = 0; i < n; i += step) {
      const k = i * 4, r = data[k], g = data[k + 1], b = data[k + 2];
      if (data[k + 3] < 128) continue;
      seen++;
      if (g > 60 && g > r * 1.35 && g > b * 1.35) { G[0] += r; G[1] += g; G[2] += b; G[3]++; }
      else if (b > 60 && b > r * 1.5 && b > g * 1.2) { B[0] += r; B[1] += g; B[2] += b; B[3]++; }
    }
    const best = G[3] >= B[3] ? G : B;
    if (!seen || best[3] < seen * 0.15) return null;
    return [best[0] / best[3] / 255, best[1] / best[3] / 255, best[2] / best[3] / 255].map(v => Math.round(v * 1000) / 1000);
  }

  return { sizeStem, sizeVariants, sizeLabel, screenColor };
});
