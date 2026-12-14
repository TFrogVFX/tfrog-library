// Checks for core.js: sequences with gaps, partial scans (watcher), moved files, the saved lists and tags,
// a library folder that gets another path, export/import of tags, scene pack limits, the thumbnail queue,
// the update check.
// usage: node tools/tests/test_library.js   (from the repo folder; another core.js can be given as argument)
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert'), zlib = require('zlib'), http = require('http');
const Core = require(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const touch = (p, txt) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt === undefined ? '' : txt); };
let failed = 0;
const check = (name, fn) => Promise.resolve().then(fn).then(() => console.log('ok   ' + name), e => { failed++; console.log('FAIL ' + name + ': ' + (e && (e.stack || e.message))); });
const pad = (i, n) => String(i).padStart(n || 4, '0');

// what the panel reads of a clip / a folder – without object identity
const plainAsset = a => { const o = {}; Object.keys(a).sort().forEach(k => { if (k !== 'cfg' && k !== '_h' && k !== 'diskCfg') o[k] = a[k]; }); o.cfg = JSON.parse(JSON.stringify(a.diskCfg || a.cfg || {})); return JSON.parse(JSON.stringify(o)); };
const plainTree = n => JSON.parse(JSON.stringify({ name: n.name, rel: n.rel, path: n.path, cfg: n.cfg, own: n.own || null, total: n.total, error: n.error, assets: n.assets.map(a => a.key), children: n.children.map(plainTree) }));

// a ZIP with deflated entries; lie: { name: bytes the directory claims the file unpacks to }
function makeZip(file, entries, lie) {
  const parts = [], cd = [];
  let off = 0;
  for (const [name, data] of entries) {
    const nb = Buffer.from(name, 'utf8'), raw = Buffer.from(data), z = zlib.deflateRawSync(raw);
    const usize = lie && lie[name] !== undefined ? lie[name] : raw.length;
    let c = ~0;
    for (let i = 0; i < raw.length; i++) { c ^= raw[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
    const crc = (~c) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(usize, 22); h.writeUInt16LE(nb.length, 26);
    parts.push(h, nb, z);
    const d = Buffer.alloc(46);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt16LE(0x0800, 8); d.writeUInt16LE(8, 10);
    d.writeUInt32LE(crc, 16); d.writeUInt32LE(z.length, 20); d.writeUInt32LE(usize, 24); d.writeUInt16LE(nb.length, 28); d.writeUInt32LE(off, 42);
    cd.push(d, nb);
    off += 30 + nb.length + z.length;
  }
  const cdb = Buffer.concat(cd), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdb.length, 12); end.writeUInt32LE(off, 16);
  fs.writeFileSync(file, Buffer.concat(parts.concat([cdb, end])));
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'libtest2-'));
  let n = 0;
  const mk = async (lib, o) => {
    const cfgDir = (o && o.cfgDir) || path.join(base, 'cfg' + (n++));
    const L = new Core.Library({ settingsDir: cfgDir });
    await L.init();
    if (lib) L.settings.roots = Array.isArray(lib) ? lib : [lib];
    L.settings.cacheMode = 'central';
    L.settings.cachePath = (o && o.thumbs) || path.join(base, 'thumbs');
    L.settings.watch = false;
    if (!(o && o.ff)) { L.ff = null; }                         // no ffmpeg runs unless a check asks for them
    return L;
  };
  const stop = L => { L.watchers.forEach(w => w.close()); clearTimeout(L._wT); clearTimeout(L._rT); clearTimeout(L._sT); clearTimeout(L._mT); if (L._snapT) L._snapT.forEach(t => clearTimeout(t)); L.caches.forEach(c => clearTimeout(c._t)); };

  await check('"always detect": numbered files with gaps are one sequence, automatic keeps them apart', async () => {
    const lib = path.join(base, 'seq');
    for (let i = 1; i <= 199; i += 2) touch(path.join(lib, 'twos', 'shot_' + pad(i) + '.png'), 'p');
    touch(path.join(lib, 'twos', '_library.json'), JSON.stringify({ sequences: true }));
    for (let i = 1; i <= 199; i += 2) touch(path.join(lib, 'auto', 'shot_' + pad(i) + '.png'), 'p');
    for (let i = 1; i <= 30; i++) touch(path.join(lib, 'dense', 'a_' + pad(i) + '.png'), 'p');
    const r = await Core.scanRoot(lib, {});
    const by = k => r.assets.filter(a => a.relp.indexOf(k + '/') === 0 || a.dir.endsWith(k));
    const tw = by('twos');
    assert.strictEqual(tw.length, 1, 'forced: one sequence');
    assert.strictEqual(tw[0].type, 'sequence');
    assert.strictEqual(tw[0].seq.count, 100);
    assert.strictEqual(tw[0].seq.gaps, true);
    assert.strictEqual(by('auto').length, 100, 'automatic: single pictures');
    const de = by('dense');
    assert.strictEqual(de.length, 1);
    assert.strictEqual(de[0].seq.gaps, undefined, 'no gaps: no flag');
    // ffmpeg gets the frames with gaps as a list (the name pattern would stop at the first missing number)
    const made = [];
    const inp = await Core.seqInput(tw[0], 24, [], made);
    assert.deepStrictEqual(inp.slice(0, 4), ['-f', 'concat', '-safe', '0']);
    const txt = fs.readFileSync(made[0], 'utf8');
    assert.strictEqual((txt.match(/^file /gm) || []).length, 100);
    assert.ok(txt.indexOf("shot_0003.png'") > txt.indexOf("shot_0001.png'"));
    fs.unlinkSync(made[0]);
    const inp2 = await Core.seqInput(de[0], 24, [], []);
    assert.deepStrictEqual(inp2.slice(0, 2), ['-f', 'image2']);
  });

  await check('GIF is a clip', async () => {
    const lib = path.join(base, 'gif');
    touch(path.join(lib, 'loop.gif'), 'g'); touch(path.join(lib, 'comp.aep'), 'a'); touch(path.join(lib, 'comp.preview.gif'), 'g');
    const r = await Core.scanRoot(lib, {});
    assert.deepStrictEqual(r.assets.map(a => a.file + ':' + a.type).sort(), ['comp.aep:project', 'loop.gif:video']);
    assert.ok(r.assets.find(a => a.file === 'comp.aep').side.thumb.endsWith('comp.preview.gif'), 'a preview GIF next to a project stays its preview');
  });

  /* ---------- partial scans ---------- */
  const lib = path.join(base, 'My Library');
  const build = () => {
    // every clip its own size: files made within the same millisecond would otherwise look the same (same name,
    // size and time – the panel then rightly doesn't guess which one moved where)
    for (let s = 1; s <= 3; s++) for (let e = 1; e <= 4; e++) for (let i = 0; i < 6; i++) touch(path.join(lib, 'show' + s, 'ep' + pad(e, 2), 'clip_' + pad(i) + '.mp4'), 'v'.repeat(10 + s * 100 + e * 10 + i));
    touch(path.join(lib, 'show1', '_library.json'), JSON.stringify({ blendMode: 'screen' }));
    for (let i = 1; i <= 5; i++) touch(path.join(lib, 'renders', 'shotA', 'shotA_' + pad(i) + '.exr'), 'x');
    for (let i = 1; i <= 5; i++) touch(path.join(lib, 'renders', 'shotB', 'shotB_' + pad(i) + '.exr'), 'y');
    touch(path.join(lib, 'sfx', 'whoosh.wav'), 'w');
    touch(path.join(lib, 'top.png'), 'p');
  };
  build();
  const same = async (res, label) => {
    const full = await Core.scanRoot(lib, {});
    assert.deepStrictEqual(res.assets.map(plainAsset), full.assets.map(plainAsset), label + ': clips differ from a full scan');
    assert.deepStrictEqual(plainTree(res.tree), plainTree(full.tree), label + ': folders differ from a full scan');
    assert.deepStrictEqual(res.partial.slice().sort(), full.partial.slice().sort(), label + ': unread folders differ');
    return full;
  };

  await check('partial scan: only the changed folder is read, the result is that of a full scan', async () => {
    let cur = await Core.scanRoot(lib, {});
    const totalDirs = cur.read;
    assert.ok(totalDirs >= 19, 'full scan reads every folder (' + totalDirs + ')');
    // a new clip
    touch(path.join(lib, 'show2', 'ep03', 'new.mp4'), 'n');
    let r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['show2/ep03/new.mp4', 'show2/ep03'] } });
    assert.ok(r.read <= 2, 'read ' + r.read + ' folders for one new file');
    await same(r, 'new clip');
    // untouched folders keep their clips (the same objects), so the panel sees that nothing changed there
    const idOf = (res, file, dir) => res.assets.find(a => a.file === file && a.relp.indexOf(dir) === 0);
    assert.strictEqual(idOf(r, 'clip_0000.mp4', 'show1/ep01'), idOf(cur, 'clip_0000.mp4', 'show1/ep01'));
    // also in the folder that was read again: the clips that are the same stay the same objects
    assert.strictEqual(idOf(r, 'clip_0002.mp4', 'show2/ep03'), idOf(cur, 'clip_0002.mp4', 'show2/ep03'));
    cur = r;
    // a clip deleted, one changed
    fs.unlinkSync(path.join(lib, 'show3', 'ep01', 'clip_0001.mp4'));
    await sleep(15);
    touch(path.join(lib, 'show3', 'ep02', 'clip_0001.mp4'), 'changed and longer');
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['show3/ep01/clip_0001.mp4', 'show3/ep01', 'show3/ep02/clip_0001.mp4', 'show3/ep02'] } });
    assert.ok(r.read <= 3, 'read ' + r.read);
    await same(r, 'deleted + changed');
    cur = r;
    // a new folder with subfolders, a folder deleted
    touch(path.join(lib, 'show4', 'ep01', 'a.mp4'), 'a'); touch(path.join(lib, 'show4', 'ep01', 'extras', 'b.mp4'), 'b');
    fs.rmSync(path.join(lib, 'sfx'), { recursive: true });
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['show4', '', 'show4/ep01', 'show4/ep01/a.mp4', 'sfx'] } });
    await same(r, 'new and deleted folder');
    assert.ok(r.read <= 5, 'read ' + r.read);
    cur = r;
    // a sequence folder gets a second kind of file: it is a folder now – and back
    touch(path.join(lib, 'renders', 'shotA', 'notes.png'), 'n');
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['renders/shotA/notes.png', 'renders/shotA'] } });
    await same(r, 'sequence folder becomes a folder');
    cur = r;
    fs.unlinkSync(path.join(lib, 'renders', 'shotA', 'notes.png'));
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['renders/shotA/notes.png', 'renders/shotA'] } });
    await same(r, 'folder becomes a sequence folder again');
    assert.strictEqual(idOf(r, 'shotB_0001.exr', 'renders/shotB'), idOf(cur, 'shotB_0001.exr', 'renders/shotB'), 'the other sequence folder was left alone');
    cur = r;
    // folder settings changed: everything below inherits them
    touch(path.join(lib, 'show1', '_library.json'), JSON.stringify({ blendMode: 'add', fit: 'cover' }));
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['show1/_library.json', 'show1'] } });
    await same(r, 'folder settings');
    assert.strictEqual(idOf(r, 'clip_0000.mp4', 'show1/ep02').cfg.blendMode, 'add');
    assert.strictEqual(idOf(r, 'clip_0000.mp4', 'show2/ep02'), idOf(cur, 'clip_0000.mp4', 'show2/ep02'));
    cur = r;
    // an event without any change
    r = await Core.scanRoot(lib, { reuse: { tree: cur.tree, dirs: ['show2/ep01/x.tmp', 'show2/ep01'] } });
    await same(r, 'nothing changed');
    for (let i = 0; i < r.assets.length; i++) assert.strictEqual(r.assets[i], cur.assets[i], 'clip ' + i + ' is another object');
  });

  await check('the watcher: one new file reads one folder, an event without a change leaves the library as it is', async () => {
    const L = await mk(lib);
    L.settings.watch = true;
    await L.scanAll();
    const rootBefore = L.roots[0], clip = L.assets.find(a => a.relp === 'show1/ep01/clip_0000.mp4');
    let scans = 0;
    L.on('scan', () => scans++);
    touch(path.join(lib, 'show1', 'ep01', 'fresh.mp4'), 'f');
    await sleep(2600);
    assert.ok(scans >= 1, 'no scan after a new file');
    assert.ok(L.assets.some(a => a.file === 'fresh.mp4'));
    assert.strictEqual(L.lastScan.partial, true);
    assert.strictEqual(L.lastScan.changed, true);
    assert.notStrictEqual(L.roots[0], rootBefore);
    assert.strictEqual(L.assets.find(a => a.relp === 'show1/ep01/clip_0000.mp4'), clip, 'the other clips are the same objects');
    // a temp file that comes and goes: a scan runs, but nothing is replaced
    const rootNow = L.roots[0];
    scans = 0;
    touch(path.join(lib, 'show1', 'ep01', 'x.txt'), 't');
    await sleep(2600);
    assert.ok(scans >= 1);
    assert.strictEqual(L.lastScan.changed, false);
    assert.strictEqual(L.roots[0], rootNow);
    fs.unlinkSync(path.join(lib, 'show1', 'ep01', 'x.txt'));
    fs.unlinkSync(path.join(lib, 'show1', 'ep01', 'fresh.mp4'));
    await sleep(2600);
    stop(L);
  });

  /* ---------- moved files, saved lists ---------- */
  await check('a folder renamed in Explorer: thumbnails, tags, hidden, favorites, My folders and scene packs go along', async () => {
    const L = await mk(lib);
    await L.scanAll();
    const c = L.cacheFor(lib);
    const clips = L.assets.filter(a => a.relp.indexOf('show3/ep04/') === 0);
    assert.strictEqual(clips.length, 6);
    clips.forEach(a => { touch(path.join(c.dir, 'thumbs', a.ck + '.jpg'), 'T' + a.file); touch(path.join(c.dir, 'strips', a.ck + '.jpg'), 'S'); c.patch(a, { meta: { w: 1920, h: 1080, dur: 3 }, thumb: 'thumbs/' + a.ck + '.jpg', tsz: 320, strip: 'strips/' + a.ck + '.jpg', sn: 10, tv: 1 }); });
    const a0 = clips[0], a1 = clips[1];
    L.setInfo([a0], { rating: 4, addTags: ['fight', 'night'] });
    L.setInfo([a1], { label: 5, io: [1.5, 3.25], hidden: true });
    L.toggleFav([a0]);
    L.addRecent([a1]);
    L.settings.collections.push({ id: 'c1', name: 'Best', keys: [a0.key, a1.key] });
    L.settings.packs.push({ id: 'p1', name: 'Pack', keys: [a1.key] });
    const other = L.assets.find(a => a.relp === 'show2/ep01/clip_0000.mp4');
    L.place([a0], lib, 'show2');
    // rename the folder, and one file in another one
    fs.renameSync(path.join(lib, 'show3', 'ep04'), path.join(lib, 'show3', 'finale'));
    L.setInfo([other], { addTags: ['renamed'] });
    fs.renameSync(other.path, path.join(lib, 'show2', 'ep01', 'opening.mp4'));
    await L.scanAll();
    assert.strictEqual(L.lastScan.moved, 7);
    const b0 = L.assets.find(a => a.relp === 'show3/finale/' + a0.file), b1 = L.assets.find(a => a.relp === 'show3/finale/' + a1.file);
    assert.ok(b0 && b1);
    const e = c.get(b0);
    assert.ok(e && e.thumb === 'thumbs/' + b0.ck + '.jpg' && e.strip === 'strips/' + b0.ck + '.jpg', 'the thumbnail entry did not move');
    assert.strictEqual(fs.readFileSync(c.abs(e.thumb), 'utf8'), 'T' + a0.file);
    assert.ok(!fs.existsSync(path.join(c.dir, 'thumbs', a0.ck + '.jpg')), 'the old thumbnail is still there');
    assert.strictEqual(L._needs(b0).thumb, false, 'it would be made again');
    assert.deepStrictEqual(L.info(b0), { tags: ['fight', 'night'], rating: 4, label: 0, io: null, hidden: false });
    assert.deepStrictEqual(L.info(b1).io, [1.5, 3.25]);
    assert.strictEqual(L.info(b1).label, 5);
    assert.ok(L.isHidden(b1) && !L.isHidden(b0), 'a hidden clip shows up again after its folder was renamed');
    assert.strictEqual(L.hiddenCount(), 1);
    assert.ok(L.isFav(b0) && !L.settings.favorites.includes(a0.key));
    assert.deepStrictEqual(L.settings.recent, [b1.key]);
    assert.deepStrictEqual(L.settings.collections[0].keys, [b0.key, b1.key]);
    assert.deepStrictEqual(L.settings.packs[0].keys, [b1.key]);
    assert.deepStrictEqual(L.settings.placed[b0.key], { root: lib, rel: 'show2' });
    assert.strictEqual(b0.vrel, 'show2', 'it is still shown in the folder it was put into');
    assert.deepStrictEqual(L.info(L.assets.find(a => a.file === 'opening.mp4')).tags, ['renamed'], 'a renamed file lost its tags');
    await c.settle();

    // saved: small settings, the lists and tags with paths inside the library folder
    L.flushAll();
    const sj = JSON.parse(fs.readFileSync(path.join(L.dir, 'library-settings.json'), 'utf8'));
    ['favorites', 'recent', 'placed', 'collections', 'packs'].forEach(k => assert.strictEqual(sj[k], undefined, k + ' is still in the settings file'));
    const lj = JSON.parse(fs.readFileSync(path.join(L.dir, 'library-lists.json'), 'utf8'));
    assert.deepStrictEqual(lj.roots, [lib]);
    assert.deepStrictEqual(lj.favorites, ['0|show3/finale/' + a0.file.toLowerCase()].map(x => Core.IS_WIN ? x : '0|show3/finale/' + a0.file));
    const tj = JSON.parse(fs.readFileSync(path.join(L.dir, 'library-tags.json'), 'utf8'));
    assert.deepStrictEqual(Object.keys(tj.items).sort(), ['0|show2/ep01/opening.mp4', '0|show3/finale/' + a0.file, '0|show3/finale/' + a1.file].sort());
    // a second look at the lists doesn't write them again
    const mt = fs.statSync(path.join(L.dir, 'library-lists.json')).mtimeMs;
    await sleep(30);
    L.settings.gridCols = 6;
    L.flushSettings();
    assert.strictEqual(fs.statSync(path.join(L.dir, 'library-lists.json')).mtimeMs, mt, 'the lists were written for a setting');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(L.dir, 'library-settings.json'), 'utf8')).gridCols, 6);

    // a new panel reads them back
    const M = await mk(null, { cfgDir: L.dir });
    assert.deepStrictEqual(M.settings.roots, [lib]);
    await M.scanAll();
    const m0 = M.get(b0.key);
    assert.deepStrictEqual(M.info(m0), { tags: ['fight', 'night'], rating: 4, label: 0, io: null, hidden: false });
    assert.ok(M.isHidden(M.get(b1.key)), 'hidden is not read back');
    assert.ok(M.isFav(m0));
    assert.deepStrictEqual(M.settings.collections[0].keys, [b0.key, b1.key]);
    assert.deepStrictEqual(M.settings.placed[b0.key], { root: lib, rel: 'show2' });
    stop(L); stop(M);
    // back, for the checks that follow
    fs.renameSync(path.join(lib, 'show3', 'finale'), path.join(lib, 'show3', 'ep04'));
    fs.renameSync(path.join(lib, 'show2', 'ep01', 'opening.mp4'), other.path);
  });

  await check('the files of 1.17 are read once and stay as they are', async () => {
    const cfgDir = path.join(base, 'old-cfg');
    const k = rel => Core.normKey(path.join(lib, rel));
    const oldSettings = { roots: [lib], gridCols: 5, favorites: [k('show1/ep01/clip_0000.mp4')], recent: [], collections: [{ id: 'c9', name: 'Old', keys: [k('show1/ep01/clip_0001.mp4')] }], packs: [], placed: { [k('top.png')]: { root: lib, rel: 'show1' } }, filters: [{ id: 'f1' }] };
    const oldMeta = { v: 1, items: { [k('show1/ep01/clip_0000.mp4')]: { t: ['old'], r: 5 }, 'x:/elsewhere/file.mp4': { r: 2 } } };
    touch(path.join(cfgDir, 'settings.json'), JSON.stringify(oldSettings, null, 2));
    touch(path.join(cfgDir, 'library-meta.json'), JSON.stringify(oldMeta, null, 2));
    const before = [fs.readFileSync(path.join(cfgDir, 'settings.json'), 'utf8'), fs.readFileSync(path.join(cfgDir, 'library-meta.json'), 'utf8')];
    const L = await mk(null, { cfgDir });
    assert.strictEqual(L.settings.gridCols, 5);
    await L.scanAll();
    const a = L.get(k('show1/ep01/clip_0000.mp4'));
    assert.deepStrictEqual(L.info(a).tags, ['old']);
    assert.ok(L.isFav(a));
    assert.strictEqual(L.get(k('top.png')).vrel, 'show1');
    L.setInfo([a], { rating: 3 });
    L.flushAll();
    assert.strictEqual(fs.readFileSync(path.join(cfgDir, 'settings.json'), 'utf8'), before[0], 'settings.json of the old version was changed');
    assert.strictEqual(fs.readFileSync(path.join(cfgDir, 'library-meta.json'), 'utf8'), before[1], 'library-meta.json of the old version was changed');
    const M = await mk(null, { cfgDir });
    await M.scanAll();
    assert.strictEqual(M.info(M.get(a.key)).rating, 3, 'the new files were not read');
    assert.deepStrictEqual(M.settings.collections.map(c => c.id), ['c9']);
    assert.deepStrictEqual(M.settings.filters, [{ id: 'f1' }]);
    assert.strictEqual(M._metaStore().items['x:/elsewhere/file.mp4'].r, 2, 'a file outside the library folders lost its rating');
    stop(L); stop(M);
  });

  await check('a library folder with a new path takes everything along', async () => {
    const src = path.join(base, 'Moving', 'Footage'), dst = path.join(base, 'Moved here', 'Footage 2');
    for (let i = 0; i < 4; i++) touch(path.join(src, 'a', 'b', 'clip' + i + '.mp4'), 'c' + i);
    touch(path.join(src, 'solo.wav'), 's');
    const thumbs = path.join(base, 'thumbs-move');
    const L = await mk([src, lib], { thumbs });
    await L.scanAll();
    const a = L.assets.find(x => x.file === 'clip2.mp4'), solo = L.assets.find(x => x.file === 'solo.wav'), keep = L.assets.find(x => x.relp === 'show1/ep01/clip_0000.mp4');
    const c = L.cacheFor(src);
    touch(path.join(c.dir, 'thumbs', a.ck + '.jpg'), 'TH');
    c.patch(a, { meta: { w: 10, h: 10, dur: 1 }, thumb: 'thumbs/' + a.ck + '.jpg', tsz: 320, tv: 1 });
    touch(path.join(c.dir, 'ai', 'index.json'), JSON.stringify({ v: 1, model: 'm', dim: 2, rows: [[a.ck, a.sig, 0, 1]] }));
    const oldCache = c.dir;
    L.setInfo([a], { addTags: ['keep me'], rating: 2 });
    L.setInfo([keep], { addTags: ['other folder'] });
    L.toggleFav([a, solo]);
    L.place([solo], src, 'a/b');
    L.settings.collections.push({ id: 'c1', name: 'X', keys: [a.key, keep.key], folders: [src + '\n' + 'a'] });
    L.settings.packs.push({ id: 'p1', name: 'P', keys: [a.key], base: path.join(src, 'a') });
    L.settings.rootOpts[Core.normKey(src)] = { scan: true, thumbs: 'slow' };
    L.settings.subView[Core.normKey(src) + '|a'] = true;
    L.settings.expanded[src + '|a/b'] = true;
    L.settings.aiScope = [Core.normKey(src) + '|a', '=' + Core.normKey(src) + '|a/b', Core.normKey(lib) + '|show1'];
    L.settings.lastView = { kind: 'folder', rootPath: src, rel: 'a/b' };
    L.flushAll();
    await assert.rejects(L.relocateRoot(src, path.join(base, 'nowhere')), /not found/i);
    await assert.rejects(L.relocateRoot(src, lib), /already/i);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    const r = await L.relocateRoot(src, dst);
    assert.strictEqual(r.cache, true);
    assert.deepStrictEqual(L.settings.roots, [dst, lib]);
    const b = L.assets.find(x => x.file === 'clip2.mp4'), solo2 = L.assets.find(x => x.file === 'solo.wav');
    assert.strictEqual(b.root, dst);
    assert.deepStrictEqual(L.info(b), { tags: ['keep me'], rating: 2, label: 0, io: null, hidden: false });
    assert.deepStrictEqual(L.info(L.get(keep.key)).tags, ['other folder']);
    assert.ok(L.isFav(b) && L.isFav(solo2));
    assert.strictEqual(L.settings.favorites.length, 2);
    assert.deepStrictEqual(L.settings.placed[solo2.key], { root: dst, rel: 'a/b' });
    assert.strictEqual(solo2.vrel, 'a/b');
    assert.deepStrictEqual(L.settings.collections[0], { id: 'c1', name: 'X', keys: [b.key, keep.key], folders: [dst + '\n' + 'a'] });
    assert.strictEqual(L.settings.packs[0].base, path.join(dst, 'a'));
    assert.deepStrictEqual(L.settings.rootOpts[Core.normKey(dst)], { scan: true, thumbs: 'slow' });
    assert.strictEqual(L.settings.rootOpts[Core.normKey(src)], undefined);
    assert.strictEqual(L.settings.subView[Core.normKey(dst) + '|a'], true);
    assert.strictEqual(L.settings.expanded[dst + '|a/b'], true);
    assert.deepStrictEqual(L.settings.aiScope, [Core.normKey(dst) + '|a', '=' + Core.normKey(dst) + '|a/b', Core.normKey(lib) + '|show1']);
    assert.deepStrictEqual(L.settings.lastView, { kind: 'folder', rootPath: dst, rel: 'a/b' });
    // thumbnails and the AI index lie under the folder's new name
    const c2 = L.cacheFor(dst);
    assert.notStrictEqual(c2.dir, oldCache);
    assert.ok(!fs.existsSync(oldCache), 'the old thumbnail folder is still there');
    assert.strictEqual(c2.get(b).thumb, 'thumbs/' + b.ck + '.jpg');
    assert.strictEqual(fs.readFileSync(c2.abs(c2.get(b).thumb), 'utf8'), 'TH');
    assert.ok(fs.existsSync(path.join(c2.dir, 'ai', 'index.json')));
    // and it is saved that way
    const M = await mk(null, { cfgDir: L.dir, thumbs });
    await M.scanAll();
    assert.deepStrictEqual(M.info(M.get(b.key)).tags, ['keep me']);
    assert.ok(M.isFav(M.get(solo2.key)));
    stop(L); stop(M);
  });

  await check('tags, ratings and hidden clips as a file: out of one library, into another (other path, same folder name)', async () => {
    const one = path.join(base, 'pc1', 'Clips'), two = path.join(base, 'pc2', 'Clips');
    for (const d of [one, two]) { touch(path.join(d, 'ep', 'a.mp4'), 'a'); touch(path.join(d, 'ep', 'b.mp4'), 'b'); touch(path.join(d, 'c.mp4'), 'c'); }
    const A = await mk(one), B = await mk([two, lib]);
    await A.scanAll(); await B.scanAll();
    const g = (L, f) => L.assets.find(x => x.file === f && x.root !== lib);
    A.setInfo([g(A, 'a.mp4')], { rating: 5, addTags: ['one', 'two'], label: 3 });
    A.setInfo([g(A, 'b.mp4')], { io: [2, 4], hidden: true });
    A.toggleFav([g(A, 'c.mp4')]);
    B.setInfo([g(B, 'a.mp4')], { addTags: ['mine'], rating: 1 });
    const file = path.join(base, 'tags.json');
    assert.deepStrictEqual(A.exportInfo(file), { clips: 3, folders: 1 });
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepStrictEqual(Object.keys(j.folders[0].clips).sort(), ['c.mp4', 'ep/a.mp4', 'ep/b.mp4']);
    // a clip named with a path that leads out of the folder is not taken
    j.folders[0].clips['../../evil.mp4'] = { rating: 5 };
    j.folders.push({ name: 'Unknown folder', path: 'Q:/nope', clips: { 'x.mp4': { rating: 1 } } });
    fs.writeFileSync(file, JSON.stringify(j));
    const r = B.importInfo(file);
    assert.deepStrictEqual(r, { clips: 3, found: 3, folders: 1, skipped: ['Unknown folder'] });
    assert.deepStrictEqual(B.info(g(B, 'a.mp4')), { tags: ['mine', 'one', 'two'], rating: 5, label: 3, io: null, hidden: false });
    assert.deepStrictEqual(B.info(g(B, 'b.mp4')).io, [2, 4]);
    assert.ok(B.isHidden(g(B, 'b.mp4')) && B.hiddenCount() === 1, 'hidden did not come along');
    B.setInfo([g(B, 'b.mp4')], { hidden: false, io: null });
    assert.ok(!B.isHidden(g(B, 'b.mp4')) && !B._metaStore().items[g(B, 'b.mp4').key], 'shown again: nothing is left of it');
    assert.ok(B.isFav(g(B, 'c.mp4')));
    assert.strictEqual(Object.keys(B._metaStore().items).some(k => k.indexOf('evil') >= 0), false);
    assert.throws(() => B.importInfo(path.join(lib, 'top.png')), /Not a file with tags/);
    stop(A); stop(B);
  });

  /* ---------- scene packs ---------- */
  await check('scene pack: every clip has its picture, clips can stay in the pack, only clips come out', async () => {
    const src = path.join(base, 'packsrc');
    for (let i = 0; i < 5; i++) touch(path.join(src, 'scene' + i + '.mp4'), 'clip number ' + i);
    const L = await mk(src);
    await L.scanAll();
    const c = L.cacheFor(src);
    L.assets.forEach(a => { touch(path.join(c.dir, 'thumbs', a.ck + '.jpg'), 'thumb of ' + a.file); c.patch(a, { meta: { w: 4, h: 4, dur: 2, codec: 'h264', tracks: [] }, thumb: 'thumbs/' + a.ck + '.jpg', tsz: 320, tv: 1 }); });
    L.setInfo([L.assets[1]], { addTags: ['packed'], rating: 3 });
    const file = path.join(base, 'My.scenepack');
    await L.packCreate({ file, name: 'My pack', creator: 'me', tags: [], items: L.packItems(L.assets, null), folders: [] }, () => {});
    const pk = await L.packOpen(file);
    assert.strictEqual(pk.info.clips.length, 5);
    assert.strictEqual(pk.blocked, 0);
    for (let i = 0; i < 5; i++) { const p = await L.packThumb(pk, i); assert.ok(p && fs.readFileSync(p, 'utf8').indexOf('thumb of scene') === 0, 'no picture for clip ' + i); }
    assert.strictEqual(await L.packThumb(pk, 99), null);
    const dest = path.join(base, 'packdest');
    const r = await L.packImport(pk, { dest, meta: true, skip: new Set([0, 3]) }, () => {});
    assert.strictEqual(r.count, 3);
    assert.deepStrictEqual(fs.readdirSync(dest).filter(f => /\.mp4$/.test(f)).sort(), ['scene1.mp4', 'scene2.mp4', 'scene4.mp4']);
    await L.scanAll();
    assert.deepStrictEqual(L.info(L.assets.find(a => a.root === dest && a.file === 'scene1.mp4')).tags, ['packed']);
    L.packPrevClear(pk);
    stop(L);

    // a pack that names things that are no clips
    const info = { format: 'library-scenepack', v: 1, name: 'Bad', clips: [
      { file: 'clips/good.mp4', name: 'good', type: 'video', thumb: 'thumbs/0.jpg', meta: { w: 2, h: 2, evil: '<img onerror=x>', codec: { a: 1 } } },
      { file: 'clips/run-me.bat', name: 'bat', type: 'video' },
      { file: 'clips/plugin.jsx', name: 'jsx', type: 'image', thumb: '../../x.jpg' },
      { file: 'clips/seq_0001.png', files: ['clips/seq_0001.png', 'clips/seq_0002.exe'], name: 'seq', type: 'sequence' }
    ], folders: ['clips/_library.json', 'clips/evil.cmd'] };
    const bad = path.join(base, 'Bad.scenepack');
    makeZip(bad, [['scenepack.json', JSON.stringify(info)], ['clips/good.mp4', 'video'], ['clips/run-me.bat', 'echo'], ['clips/plugin.jsx', 'alert'], ['clips/seq_0001.png', 'p'], ['clips/seq_0002.exe', 'MZ'],
      ['clips/_library.json', '{"blendMode":"add"}'], ['clips/evil.cmd', 'x'], ['thumbs/0.jpg', 'J']]);
    const N = await mk(null);
    const pb = await N.packOpen(bad);
    assert.strictEqual(pb.blocked, 3);
    const d2 = path.join(base, 'baddest');
    const r2 = await N.packImport(pb, { dest: d2, meta: true }, () => {});
    assert.strictEqual(r2.count, 1);
    assert.deepStrictEqual(fs.readdirSync(d2).sort(), ['_library.json', 'good.mp4']);
    const e = N.cacheFor(d2).items[Object.keys(N.cacheFor(d2).items)[0]];
    assert.deepStrictEqual(e.meta, { codec: undefined, pix: undefined, w: 2, h: 2, alpha: false, tracks: [] });
    stop(N);

    // a file that unpacks to more than the pack says: not written out
    const bomb = path.join(base, 'Bomb.scenepack');
    const big = Buffer.alloc(3 * 1024 * 1024, 65);
    makeZip(bomb, [['scenepack.json', JSON.stringify({ format: 'library-scenepack', v: 1, name: 'B', clips: [{ file: 'clips/big.mp4', name: 'big', type: 'video' }] })], ['clips/big.mp4', big]], { 'clips/big.mp4': 1000 });
    const O = await mk(null);
    const pz = await O.packOpen(bomb);
    const d3 = path.join(base, 'bombdest');
    await assert.rejects(O.packImport(pz, { dest: d3 }, () => {}), /Damaged file/);
    assert.deepStrictEqual(fs.existsSync(d3) ? fs.readdirSync(d3) : [], [], 'something was left on disk');
    // … and the info of a pack that claims to be small but is not
    const bomb2 = path.join(base, 'Bomb2.scenepack');
    makeZip(bomb2, [['scenepack.json', JSON.stringify({ format: 'library-scenepack', v: 1, name: 'B', pad: 'x'.repeat(400000), clips: [] })]], { 'scenepack.json': 50 });
    await assert.rejects(O.packOpen(bomb2), /can't be read/);
    stop(O);
  });

  /* ---------- thumbnails ---------- */
  await check('cards on screen share ffmpeg runs when there are more of them than free runs', async () => {
    const L = await mk(lib);
    await L.scanAll();
    L.ff = { path: 'none' };                       // jobs are only queued here, nothing runs
    L._pump = () => {};
    L.settings.concurrency = 2;
    const vids = L.assets.filter(a => a.type === 'video').slice(0, 12);
    L.visible(vids.slice(0, 2));
    let job = L._next();
    job.state = 'running'; L.running = 1;
    assert.strictEqual(L._batchWith(job).length, 1, 'two cards, two runs: one each');
    L.running = 0; L.jobs.clear(); L.hi = []; L.lo = [];
    L.visible(vids);
    job = L._next();
    job.state = 'running'; L.running = 1;
    const g = L._batchWith(job);
    assert.strictEqual(g.length, 6, '12 cards, 2 runs: 6 per run (got ' + g.length + ')');
    assert.strictEqual(g[0].a, vids[0], 'the first card is in the first run');
    assert.ok(g.every(j => j.state === 'running'));
    L.batch = { total: 0, done: 0, t0: 0 };
    stop(L);
  });

  const ffmpeg = await Core.findFfmpeg('', []);
  if (ffmpeg) {
    await check('pictures: the panel\'s own scaler is used for PNG/JPG, the others share one ffmpeg run', async () => {
      const cp = require('child_process');
      const dir = path.join(base, 'pics');
      fs.mkdirSync(dir, { recursive: true });
      const mkImg = (name, color) => cp.execFileSync(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=' + color + ':s=640x360', '-frames:v', '1', path.join(dir, name)]);
      mkImg('a.tga', 'red'); mkImg('b.tif', 'green'); mkImg('c.tga', 'blue'); mkImg('d.png', 'yellow'); mkImg('e.jpg', 'white');
      touch(path.join(dir, 'broken.tga'), 'not a picture');
      const L = await mk(dir, { ff: true, thumbs: path.join(base, 'thumbs-pics') });
      L.settings.concurrency = 1;
      const asked = [];
      L.imageThumb = async (p, size) => { asked.push(path.basename(p) + '@' + size); return { data: Buffer.from('made by the panel'), w: 640, h: 360, alpha: false, png: false }; };
      const done = new Promise(res => L.once('idle', res));
      await L.scanAll();
      await done;
      const c = L.cacheFor(dir), by = f => L.assets.find(a => a.file === f);
      assert.deepStrictEqual(asked.sort(), ['d.png@320', 'e.jpg@320']);
      assert.strictEqual(fs.readFileSync(c.abs(c.get(by('d.png')).thumb), 'utf8'), 'made by the panel');
      assert.deepStrictEqual(c.get(by('e.jpg')).meta, { codec: 'mjpeg', w: 640, h: 360, alpha: false, tracks: [] });
      for (const f of ['a.tga', 'b.tif', 'c.tga']) {
        const e = c.get(by(f));
        assert.ok(e && e.thumb && fs.statSync(c.abs(e.thumb)).size > 100, 'no thumbnail for ' + f);
        assert.strictEqual(e.meta.w, 640);
        assert.strictEqual(e.meta.dur, undefined);
      }
      assert.strictEqual(c.get(by('broken.tga')).thumb, null, 'a broken picture is marked, not tried forever');
      stop(L);
    });
  } else console.log('skip pictures (no ffmpeg here)');

  /* ---------- updates ---------- */
  await check('updates come from the newest release, not from the main branch', async () => {
    const hits = [];
    let api = { tag_name: 'v2.0.0' }, apiOk = true, tags = { 'v2.0.0': '2.0.0' }, main = '2.1.0', mainShown = '';
    const srv = http.createServer((q, s) => {
      hits.push(q.url.replace(/\?.*$/, ''));
      const send = (code, body) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(body); };
      const u = q.url.replace(/\?.*$/, '');
      if (u === '/api/o/r/releases/latest') return apiOk ? send(200, JSON.stringify(api)) : send(403, '{}');
      const m = /^\/raw\/o\/r\/([^/]+)\/version\.json$/.exec(u);
      if (m && m[1] === 'main') return send(200, JSON.stringify(Object.assign({ version: main, notes: 'on main', files: [{ path: 'x', sha256: '' }] }, mainShown ? { shown: mainShown } : {})));
      if (m && tags[m[1]]) return send(200, JSON.stringify({ version: tags[m[1]], notes: 'released', files: [{ path: 'x', sha256: '' }] }));
      send(404, 'not found');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const L = await mk(null);
    L.version = '1.0.0';
    L.settings.updateRepo = 'o/r';
    L._updHosts = { api: 'http://127.0.0.1:' + port + '/api/', raw: 'http://127.0.0.1:' + port + '/raw/' };
    let r = await L.checkUpdate();
    assert.strictEqual(r.version, '2.0.0');
    assert.strictEqual(r.newer, true);
    assert.strictEqual(r.base, 'http://127.0.0.1:' + port + '/raw/o/r/v2.0.0/');
    assert.ok(hits.indexOf('/raw/o/r/main/version.json') < 0, 'main was read although the release is known');
    // GitHub's API says no (rate limit): the version on main names the release – which is not made yet
    apiOk = false; hits.length = 0;
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, false);
    assert.strictEqual(r.pending, true);
    assert.strictEqual(L.update, null);
    // … and now it is
    tags['v2.1.0'] = '2.1.0';
    r = await L.checkUpdate();
    assert.strictEqual(r.version, '2.1.0');
    assert.strictEqual(r.base, 'http://127.0.0.1:' + port + '/raw/o/r/v2.1.0/');
    // releases are tagged with the shown number (2.2.1 inside = v1.2.1): without the API that tag is found …
    main = '2.2.1'; mainShown = '1.2.1'; tags['v1.2.1'] = '2.2.1';
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.version, r.base], ['2.2.1', 'http://127.0.0.1:' + port + '/raw/o/r/v1.2.1/']);
    // … a tag with that name that holds another version is not taken (the one with the number inside is)
    tags['v1.2.1'] = '2.0.5'; tags['v2.2.1'] = '2.2.1';
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.version, r.base], ['2.2.1', 'http://127.0.0.1:' + port + '/raw/o/r/v2.2.1/']);
    // … and a release that isn't made yet under either name: not released yet
    main = '2.3.0'; mainShown = '1.3.0';
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.pending], [false, true]);
    // with the API: whatever the newest release is called
    apiOk = true; api = { tag_name: 'v1.2.1' }; tags['v1.2.1'] = '2.2.1';
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.version, r.newer], ['2.2.1', true]);
    srv.close();
    stop(L);
  });

  await check('dev channel: only a panel with a token for the private dev repo loads it – by commit, checked with git\'s hash, back to the release', async () => {
    const crypto = require('crypto');
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const blob = t => { const b = Buffer.from(t); return crypto.createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex'); };
    const rel = { 'index.html': 'release', 'CSXS/manifest.xml': '<m ExtensionBundleVersion="2.0.0"/>', 'js/app.js': 'app 2.0.0' };
    let dev = { 'index.html': 'release', 'CSXS/manifest.xml': '<m ExtensionBundleVersion="2.0.0"/>', 'js/app.js': 'app dev 1', 'js/new.js': 'new', '.debug': 'port' };
    let devSha = 'a'.repeat(40), lie = false;
    const TOKEN = 'github_pat_right', D = '/api/TFrogVFX/tfrog-library-dev';
    const hits = [], auths = [];
    const srv = http.createServer((q, res) => {
      const u = decodeURIComponent(q.url.replace(/\?.*$/, ''));
      hits.push(u);
      const send = (c, b) => { res.writeHead(c); res.end(b); };
      if (u.indexOf(D) === 0) {
        auths.push(q.headers.authorization || '');
        if (!q.headers.authorization) return send(404, '{"message":"Not Found"}');   // private: without a token it doesn't exist
        if (q.headers.authorization !== 'Bearer ' + TOKEN) return send(401, '{"message":"Bad credentials"}');
        if (u === D + '/commits/main') return send(200, JSON.stringify({ sha: devSha, commit: { message: 'Faster scan\n\nmore text', tree: { sha: 't' + devSha.slice(1) } } }));
        if (u === D + '/git/trees/t' + devSha.slice(1)) return send(200, JSON.stringify({ truncated: false, tree: [{ path: 'README.md', type: 'blob', sha: blob('r') }, { path: 'tfrog.library', type: 'tree', sha: 'x' }]
          .concat(Object.keys(dev).map(f => ({ path: 'tfrog.library/' + f, type: 'blob', sha: blob(dev[f]) }))) }));
        const m = /\/git\/blobs\/([0-9a-f]{40})$/.exec(u);
        const f = m && Object.keys(dev).find(k => blob(dev[k]) === m[1]);
        if (f) { const body = lie && f === 'js/app.js' ? 'tampered' : dev[f]; return send(200, JSON.stringify({ sha: m[1], encoding: 'base64', content: Buffer.from(body).toString('base64').replace(/(.{60})/g, '$1\n') })); }
        return send(404, '{}');
      }
      if (u === '/api/o/r/releases/latest') return send(200, JSON.stringify({ tag_name: 'v2.0.0' }));
      if (u === '/raw/o/r/v2.0.0/version.json') return send(200, JSON.stringify({ version: '2.0.0', files: Object.keys(rel).map(f => ({ path: f, sha256: sha(rel[f]) })) }));
      const m = /^\/raw\/o\/r\/v2\.0\.0\/tfrog\.library\/(.+)$/.exec(u);
      if (m && rel[m[1]] !== undefined) return send(200, rel[m[1]]);
      send(404, 'no');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const ext = path.join(base, 'devpanel');
    for (const f of Object.keys(rel)) touch(path.join(ext, ...f.split('/')), rel[f]);
    const L = await mk(null);
    L.extPath = ext; L.version = '2.0.0';
    L.settings.updateRepo = 'o/r';
    L._updHosts = { api: 'http://127.0.0.1:' + port + '/api/', raw: 'http://127.0.0.1:' + port + '/raw/' };
    // a normal panel: the release, never the dev repo – and switched on without a token, still nothing
    let r = await L.checkUpdate();
    assert.strictEqual(r.newer, false);
    assert.strictEqual(L.setDevChannel(true), false, 'no token, no dev channel');
    L.settings.devChannel = true; L.saveSettings();                       // even forced in settings.json
    r = await L.checkUpdate();
    assert.strictEqual(r.dev, undefined);
    assert.ok(!hits.some(h => h.indexOf(D) === 0), 'a panel without a token asked for the dev repo');
    // a wrong token: GitHub says no
    L.setDevChannel(true, 'github_pat_wrong');
    await assert.rejects(L.checkUpdate(), /token is wrong or expired/);
    // the right one: the newest dev commit
    assert.strictEqual(L.setDevChannel(true, TOKEN), true);
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, true);
    assert.strictEqual(r.version, 'dev aaaaaaa');
    assert.strictEqual(r.notes, 'Faster scan');
    assert.deepStrictEqual(r.info.files.map(f => f.path).sort(), ['CSXS/manifest.xml', 'index.html', 'js/app.js', 'js/new.js'], '.debug is never installed');
    // a file that doesn't match git's hash: nothing is put in place
    lie = true;
    await assert.rejects(L.installUpdate(r), /Checksum mismatch: js\/app\.js/);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), 'app 2.0.0');
    lie = false; hits.length = 0;
    await L.installUpdate(r);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), 'app dev 1');
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'new.js'), 'utf8'), 'new');
    assert.ok(!fs.existsSync(path.join(ext, '.debug')));
    assert.strictEqual(L.settings.devCommit, devSha);
    assert.strictEqual(hits.filter(h => /\/git\/blobs\//.test(h)).length, 2, 'only the two changed files are downloaded');
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, false, 'the installed dev version counts as up to date');
    // the panel was repaired back to the release (boot.js): on its own it doesn't load the same dev commit again …
    fs.writeFileSync(path.join(ext, 'js', 'app.js'), 'app 2.0.0');
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, false);
    // … asked for, it does; and a new dev commit always does
    r = await L.checkUpdate({ manual: true });
    assert.strictEqual(r.newer, true);
    devSha = 'b'.repeat(40); dev = Object.assign({}, dev, { 'js/app.js': 'app dev 2' });
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, true);
    await L.installUpdate(r);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), 'app dev 2');
    // Go back on the dev channel: the commit before is in place and named – the one that was left is offered,
    // but not installed by itself again; the commit after it is a normal update
    assert.deepStrictEqual([L.previousVersion().dev, L.devOnDisk()], ['aaaaaaa', devSha]);
    const bwin = { addEventListener() {}, location: { pathname: '/x/index.html', reload() {} } };
    require('vm').runInContext(fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), 'boot.js'), 'utf8'),
      require('vm').createContext({ window: bwin, document: { addEventListener() {}, body: null, getElementById: () => null }, location: bwin.location, setTimeout, Buffer, decodeURIComponent, encodeURIComponent, console }));
    await bwin.TF_BOOT.goBack({ require, dir: ext });
    // (what was on disk before that update: commit a… with the app.js this test wrote over it above)
    assert.deepStrictEqual([fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), fs.existsSync(path.join(ext, 'js', 'new.js')), L.devOnDisk(), L.settings.devCommit], ['app 2.0.0', true, 'a'.repeat(40), devSha]);
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.skipped, r.version], [true, true, 'dev bbbbbbb']);
    devSha = 'c'.repeat(40); dev = Object.assign({}, dev, { 'js/app.js': 'app dev 3' });
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.skipped], [true, false]);
    await L.installUpdate(r);
    assert.deepStrictEqual([fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), L.devOnDisk(), L.skippedUpdate()], ['app dev 3', devSha, null]);
    // back to the release: same version number, other files -> the release is installed exactly
    L.setDevChannel(false);
    assert.strictEqual(L.settings.devToken, TOKEN, 'the token is kept for next time');
    r = await L.checkUpdate();
    assert.strictEqual(r.newer, false, 'by version number nothing is newer');
    r = await L.checkUpdate({ exact: true });
    assert.strictEqual(r.newer, true);
    await L.installUpdate(r);
    for (const f of Object.keys(rel)) assert.strictEqual(fs.readFileSync(path.join(ext, ...f.split('/')), 'utf8'), rel[f]);
    assert.ok(!fs.existsSync(path.join(ext, 'js', 'new.js')), 'a file only the dev version had is gone');
    assert.strictEqual(L.settings.devCommit, '');
    // the token only ever went to GitHub's API, never to the release downloads
    assert.ok(auths.length && auths.every(a => /^Bearer /.test(a) || a === ''), 'odd auth header');
    srv.close();
    stop(L);
  });

  await check('a token is never sent on to another host by a redirect', async () => {
    const got = [];
    const b2 = http.createServer((q, res) => { got.push(q.headers.authorization || ''); res.writeHead(200); res.end('ok'); });
    await new Promise(r => b2.listen(0, '127.0.0.1', r));
    const a1 = http.createServer((q, res) => {
      got.push(q.headers.authorization || '');
      if (q.url === '/same') { res.writeHead(302, { Location: '/end' }); return res.end(); }
      if (q.url === '/other') { res.writeHead(302, { Location: 'http://localhost:' + b2.address().port + '/x' }); return res.end(); }
      res.writeHead(200); res.end('ok');
    });
    await new Promise(r => a1.listen(0, '127.0.0.1', r));
    const L = await mk(null);
    L.settings.devToken = 'secret';
    L._updHosts = { api: 'http://127.0.0.1:' + a1.address().port + '/', raw: '' };
    await L._devGet('http://127.0.0.1:' + a1.address().port + '/same');
    assert.deepStrictEqual(got, ['Bearer secret', 'Bearer secret']);
    got.length = 0;
    await L._devGet('http://127.0.0.1:' + a1.address().port + '/other');
    assert.deepStrictEqual(got, ['Bearer secret', '']);
    a1.close(); b2.close();
    stop(L);
  });

  await check('boot.js: a panel that does not start can load the newest release again (checked file by file)', async () => {
    const vm = require('vm'), crypto = require('crypto');
    const bootSrc = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), 'boot.js'), 'utf8');
    const win = { addEventListener() {}, location: { pathname: '/x/index.html', reload() {} } };
    const ctx = vm.createContext({ window: win, document: { addEventListener() {}, body: null, getElementById: () => null, createElement: () => ({ style: {}, appendChild() {} }) }, location: win.location, setTimeout, Buffer, decodeURIComponent, encodeURIComponent, console });
    vm.runInContext(bootSrc, ctx);
    assert.strictEqual(typeof win.TF_BOOT.install, 'function');
    const files = { 'index.html': '<html>new</html>', 'CSXS/manifest.xml': '<x ExtensionBundleVersion="9.9.9"/>', 'js/app.js': 'console.log("new app")', 'js/with space.js': '1' };
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    let lie = false, apiOk = true, noSum = false, shownTag = false;
    const srv = http.createServer((q, res) => {
      const u = decodeURIComponent(q.url.replace(/\?.*$/, ''));
      const send = (c, b) => { res.writeHead(c); res.end(b); };
      if (u === '/api/o/r/releases/latest') return apiOk ? send(200, JSON.stringify({ tag_name: 'v9.9.9' })) : send(403, '{}');
      if (u === '/raw/o/r/main/version.json') return send(200, JSON.stringify(shownTag ? { version: '9.9.9', shown: '8.9.9' } : { version: '9.9.9' }));
      if (shownTag && u === '/raw/o/r/v8.9.9/version.json') return send(200, JSON.stringify({ version: '9.9.9', files: Object.keys(files).map(f => ({ path: f, sha256: sha(files[f]) })) }));
      const ms = shownTag && /^\/raw\/o\/r\/v8\.9\.9\/tfrog\.library\/(.+)$/.exec(u);
      if (ms && files[ms[1]] !== undefined) return send(200, files[ms[1]]);
      if (u === '/raw/o/r/v9.9.9/version.json') return send(200, JSON.stringify({ version: '9.9.9', files: Object.keys(files).map(f => ({ path: f, sha256: noSum && f === 'js/app.js' ? '' : sha(files[f]) })) }));
      const m = /^\/raw\/o\/r\/v9\.9\.9\/tfrog\.library\/(.+)$/.exec(u);
      if (m && files[m[1]] !== undefined) return send(200, lie && m[1] === 'js/app.js' ? 'tampered' : files[m[1]]);
      send(404, 'no');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const hosts = { api: 'http://127.0.0.1:' + srv.address().port + '/api/', raw: 'http://127.0.0.1:' + srv.address().port + '/raw/' };
    const dir = path.join(base, 'panel');
    touch(path.join(dir, 'js', 'app.js'), 'broken('); touch(path.join(dir, 'js', 'keep-me.js'), 'k'); touch(path.join(dir, 'index.html'), 'old');
    // a file that doesn't match its checksum: nothing is put in place
    lie = true;
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts }), /Checksum mismatch: js\/app\.js/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'js', 'app.js'), 'utf8'), 'broken(');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), 'old');
    lie = false;
    // a list that names a file without a checksum: nothing is loaded at all · plain http to another computer: not asked
    noSum = true;
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts }), /no checksum for js\/app\.js/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), 'old');
    noSum = false;
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts: { api: 'http://192.0.2.1/api/', raw: 'http://192.0.2.1/raw/' } }), /only https/);
    const steps = [];
    const r = await win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts, onStep: (i, n) => steps.push(i + '/' + n) });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { version: '9.9.9', files: 4 });
    assert.deepStrictEqual(steps, ['1/4', '2/4', '3/4', '4/4']);
    for (const f of Object.keys(files)) assert.strictEqual(fs.readFileSync(path.join(dir, ...f.split('/')), 'utf8'), files[f]);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'js', 'keep-me.js'), 'utf8'), 'k');
    // GitHub's API says no: the version on main names the release
    apiOk = false;
    fs.writeFileSync(path.join(dir, 'index.html'), 'old again');
    await win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts });
    assert.strictEqual(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), files['index.html']);
    // … also when the release carries the shown number (v8.9.9 for 9.9.9 inside) – and only that tag exists
    shownTag = true;
    const rs = await win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts });
    assert.strictEqual(rs.version, '9.9.9');
    shownTag = false;
    // a developer's checkout is never written over
    fs.mkdirSync(path.join(dir, '.git'));
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts }), /git checkout/);
    srv.close();
  });

  await check('pre-comp sound: host.jsx lists the pieces (timing, stretch, levels, mute, solo, nesting), ffmpeg mixes them', async () => {
    const vm = require('vm');
    // a small After Effects: comps with layers whose sources are files or other comps
    class CompItem { constructor(o) { Object.assign(this, o); this.layers = []; } get numLayers() { return this.layers.length; } layer(i) { return this.layers[i - 1]; } }
    class FootageItem { constructor(o) { Object.assign(this, o); } }
    const file = p => ({ fsName: p });
    const lay = (src, o) => Object.assign({ source: src, name: 'L', hasAudio: true, audioEnabled: true, solo: false, guideLayer: false, timeRemapEnabled: false, startTime: 0, inPoint: 0, outPoint: src.duration, stretch: 100,
      property(g) { const db = this._db || [0, 0], keys = this._keys; return g === 'ADBE Audio Group' ? { property: () => ({ numKeys: keys ? 1 : 0, value: db, valueAtTime: () => keys }) } : null; } }, o);
    const host = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), '..', 'jsx', 'host.jsx'), 'utf8');
    const app = { project: { activeItem: null, selection: [], file: file('/proj/My edit.aep') } };
    const ctx = vm.createContext({ app, CompItem, FootageItem, File: function (p) { this.fsName = p; }, ViewerType: {} });
    vm.runInContext(host, ctx);
    const dir = path.join(base, 'mix'); fs.mkdirSync(dir, { recursive: true });
    const voice = new FootageItem({ name: 'voice.wav', duration: 4, hasAudio: true, file: file(path.join(dir, 'voice.wav')) });
    const sfx = new FootageItem({ name: 'sfx.wav', duration: 2, hasAudio: true, file: file(path.join(dir, 'sfx.wav')) });
    const pic = new FootageItem({ name: 'pic.png', duration: 0, hasAudio: false, file: file(path.join(dir, 'pic.png')) });
    const inner = new CompItem({ name: 'Inner', duration: 3, id: 2 });
    inner.layers.push(lay(sfx, { name: 'sfx', startTime: 0.5, inPoint: 0.5, outPoint: 2.5, _db: [-6, -6] }));
    inner.layers.push(lay(voice, { name: 'muted', audioEnabled: false }));
    const pre = new CompItem({ name: 'Dialog', duration: 8, id: 3 });
    pre.layers.push(lay(voice, { name: 'voice', startTime: 1, inPoint: 1.5, outPoint: 4, _db: [-3, -1] }));           // 0.5..3 s of the file, at 1.5 s
    pre.layers.push(lay(inner, { name: 'inner', startTime: 4, inPoint: 4, outPoint: 10, stretch: 200, _db: [-2, -2] })); // twice as slow, cut at 8 s
    pre.layers.push(lay(voice, { name: 'remapped', timeRemapEnabled: true }));
    pre.layers.push(lay(voice, { name: 'backwards', stretch: -100 }));
    pre.layers.push(lay(pic, { name: 'picture', hasAudio: false }));
    pre.layers.push({ name: 'camera' });
    const main = new CompItem({ name: 'Main', duration: 20, id: 1 });
    const preLayer = lay(pre, { name: 'Dialog', id: 77, index: 1, startTime: 2, inPoint: 2, outPoint: 10, selected: true });
    main.layers.push(preLayer);
    main.selectedLayers = [preLayer];
    app.project.activeItem = main;
    const r = JSON.parse(vm.runInContext('tfLib_soundSource()', ctx));
    assert.ok(r.ok && r.item, JSON.stringify(r));
    const x = r.item;
    assert.strictEqual(x.kind, 'comp'); assert.strictEqual(x.name, 'Dialog'); assert.strictEqual(x.dur, 8);
    assert.strictEqual(x.comp, 1); assert.strictEqual(x.lid, 77); assert.strictEqual(x.proj, '/proj/My edit.aep');
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    assert.strictEqual(x.pieces.length, 2, JSON.stringify(x.pieces));
    const v = x.pieces[0], f = x.pieces[1];
    assert.ok(near(v.at, 1.5) && near(v.from, 0.5) && near(v.len, 2.5) && near(v.rate, 1), JSON.stringify(v));
    assert.deepStrictEqual(v.db, [-3, -1]);
    // sfx: inner 0.5..2.5 -> main comp 4 + 2 * 0.5 = 5 s, 2x slower, levels added up, the end cut by the pre-comp's 8 s
    assert.ok(near(f.at, 5) && near(f.from, 0) && near(f.rate, 0.5), JSON.stringify(f));
    assert.ok(near(f.len, 1.5), 'cut at the end of the pre-comp: ' + f.len);
    assert.deepStrictEqual(f.db, [-8, -8]);
    assert.ok(x.msgs.some(m => /remapped: time remap/.test(m)) && x.msgs.some(m => /backwards: plays backwards/.test(m)), JSON.stringify(x.msgs));
    // solo: only the soloed layer
    pre.layers[1].solo = true;
    const r2 = JSON.parse(vm.runInContext('tfLib_soundSource()', ctx));
    assert.deepStrictEqual(r2.item.pieces.map(p => p.name), ['sfx']);
    pre.layers[1].solo = false;
    // a layer without sound selected
    main.selectedLayers = [lay(pic, { name: 'pic', hasAudio: false })];
    assert.strictEqual(JSON.parse(vm.runInContext('tfLib_soundSource()', ctx)).why, 'The selected layer has no sound.');
    // a file layer
    main.selectedLayers = [lay(voice, { name: 'v', id: 5, index: 2 })];
    const r3 = JSON.parse(vm.runInContext('tfLib_soundSource()', ctx));
    assert.strictEqual(r3.item.kind, 'file'); assert.strictEqual(r3.item.path, path.join(dir, 'voice.wav')); assert.strictEqual(r3.item.lid, 5);
    // ffmpeg mixes the plan
    const ff = await Core.findFfmpeg('', []);
    if (!ff) { console.log('     (mix skipped: no ffmpeg)'); return; }
    const cp = require('child_process');
    cp.execFileSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=4:r=48000', path.join(dir, 'voice.wav')]);
    cp.execFileSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=1000:d=2:r=48000', path.join(dir, 'sfx.wav')]);
    const L = await mk(null, { ff: true });
    const wav = await L.compMix(x, path.join(dir, 'out'));
    const info = cp.spawnSync(L.ff.path, ['-hide_banner', '-i', wav], { encoding: 'utf8' }).stderr;
    assert.ok(/Duration: 00:00:08\.00/.test(info) && /48000 Hz, stereo/.test(info), info.split('\n').filter(l => /Duration|Audio/.test(l)).join(' '));
    const rms = cp.spawnSync(L.ff.path, ['-hide_banner', '-i', wav, '-af', 'pan=mono|c0=c0,asetnsamples=48000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const sec = (rms.match(/RMS_level=(-?[\d.]+|-inf)/g) || []).map(t => t.split('=')[1]);
    // silent before 1.5 s, the voice until 4 s, silent until 5 s, the sfx from 5 s on, silent at the end
    assert.strictEqual(sec[0], '-inf', 'second 0: ' + sec.join(' '));
    assert.ok(+sec[2] > -40 && +sec[3] > -40, 'voice: ' + sec.join(' '));
    assert.strictEqual(sec[4], '-inf', 'second 4: ' + sec.join(' '));
    assert.ok(+sec[5] > -40 && +sec[6] > -40, 'sfx: ' + sec.join(' '));
    stop(L);
  });

  await check('pre-comps for the tools: host.jsx lists them, renders one with the render queue (what waits there is left alone) and puts a part back on the same frames', async () => {
    const vm = require('vm');
    const dir = path.join(base, 'prerender'); fs.mkdirSync(dir, { recursive: true });
    // a small After Effects: comps, layers, files and folders on the real disk, a render queue that writes files
    class CompItem { constructor(o) { Object.assign(this, { displayStartTime: 0, workAreaStart: 0 }, o); this.layers = []; } get numLayers() { return this.layers.length; } layer(i) { return this.layers[i - 1]; } }
    class FootageItem { constructor(o) { Object.assign(this, o); } }
    class File { constructor(p) { this.fsName = path.resolve(String(p)); } get name() { return encodeURI(path.basename(this.fsName)); } get exists() { return fs.existsSync(this.fsName); } get length() { try { return fs.statSync(this.fsName).size; } catch (e) { return 0; } } }
    class Folder { constructor(p) { this.fsName = path.resolve(String(p)); } get exists() { return fs.existsSync(this.fsName); } create() { fs.mkdirSync(this.fsName, { recursive: true }); return true; }
      getFiles() { return fs.readdirSync(this.fsName).map(n => { const q = path.join(this.fsName, n); return fs.statSync(q).isDirectory() ? new Folder(q) : new File(q); }); } }
    const RQItemStatus = { QUEUED: 1, DONE: 2, USER_STOPPED: 3, UNQUEUED: 4 };
    const rendered = [];
    let stopIt = false, seqTpl = false;
    const rq = {
      list: [],
      get numItems() { return this.list.length; },
      item(i) { return this.list[i - 1]; },
      items: { add(c) {
        const om = { name: 'Lossless', templates: ['Lossless', 'High Quality', 'H.264 - Match Render Settings - 15 Mbps', 'TIFF Sequence with Alpha', '_HIDDEN X-Factor 8'], file: new File(path.join(dir, 'default out', c.name + '.avi')),
          applyTemplate(n) { if (this.templates.indexOf(n) < 0) throw new Error('no template ' + n); this.name = n; const e = n === 'High Quality' ? '.mov' : /^H\.264/.test(n) ? '.mp4' : /TIFF/.test(n) ? '_[#####].tif' : '.avi'; this.file = new File(path.join(dir, 'default out', c.name + e)); } };
        const it = { comp: c, render: true, status: RQItemStatus.QUEUED, timeSpanStart: c.displayStartTime + c.workAreaStart, timeSpanDuration: 1, om, outputModule() { return om; }, remove() { rq.list.splice(rq.list.indexOf(it), 1); it.gone = true; } };
        rq.list.push(it);
        return it;
      } },
      render() {
        rq.list.forEach(it => {
          if (!it.render || it.status !== RQItemStatus.QUEUED) return;
          if (stopIt) { it.status = RQItemStatus.USER_STOPPED; return; }
          rendered.push(it.comp.name + ' ' + it.timeSpanStart + '+' + it.timeSpanDuration + ' ' + it.om.name);
          if (seqTpl) for (let k = 0; k < 5; k++) fs.writeFileSync(it.om.file.fsName.replace(/(\.[^.]+)$/, '_' + k + '$1'), 'frame');
          else fs.writeFileSync(it.om.file.fsName, 'movie ' + it.comp.name);
          it.status = RQItemStatus.DONE; it.render = false;
        });
      }
    };
    const lay = (src, o) => Object.assign({ source: src, name: 'L', stretch: 100, startTime: 0, inPoint: 0, outPoint: src.duration, timeRemapEnabled: false, replaceSource(it) { this.source = it; this.outPoint = Math.min(this.outPoint, this.startTime + it.duration); } }, o);
    const host = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), '..', 'jsx', 'host.jsx'), 'utf8');
    const pre = new CompItem({ name: 'Fight', id: 11, width: 1920, height: 1080, duration: 60, frameRate: 24 });
    const clip = new FootageItem({ name: 'ep01.mkv', id: 12, width: 1280, height: 720, duration: 100, hasVideo: true, hasAudio: true, file: new File(path.join(dir, 'ep01.mkv')), mainSource: { isStill: false, conformFrameRate: 0 }, frameRate: 23.976 });
    const main = new CompItem({ name: 'Main', id: 1, width: 1920, height: 1080, duration: 200, frameRate: 24 });
    const preL = lay(pre, { name: 'Fight', id: 71, index: 1, startTime: 10, inPoint: 14, outPoint: 17 }), clipL = lay(clip, { name: 'ep01', id: 72, index: 2 });
    main.layers.push(preL, clipL);
    main.selectedLayers = [preL, clipL];
    const app = { project: { activeItem: main, selection: [main, pre], file: new File(path.join(dir, 'My edit.aep')), renderQueue: rq, itemByID: id => [main, pre, clip].find(x => x.id === id) || null, items: { length: 0 } }, beginSuppressDialogs() {}, endSuppressDialogs() {}, beginUndoGroup() {}, endUndoGroup() {} };
    const ctx = vm.createContext({ app, CompItem, FootageItem, File, Folder, RQItemStatus, ViewerType: {}, decodeURI });
    vm.runInContext(host, ctx);
    const call = (fn, o) => JSON.parse(vm.runInContext(fn + '(' + (o === undefined ? '' : JSON.stringify(JSON.stringify(o))) + ')', ctx));
    // the selected layers: the pre-comp (no file – its comp, size, length and where the layer shows it) and the clip
    let r = call('tfLib_toolSources');
    assert.deepStrictEqual(r.items.map(x => [x.kind || 'file', x.name, x.item, x.layer]), [['comp', 'Fight', 11, 1], ['file', 'ep01.mkv', 12, 2]]);
    const c0 = r.items[0];
    assert.deepStrictEqual([c0.path, c0.w, c0.h, c0.dur, c0.fps, c0.lin, c0.lout, c0.lst, c0.lsx, c0.remap, c0.proj], [undefined, 1920, 1080, 60, 24, 14, 17, 10, 100, false, path.join(dir, 'My edit.aep')]);
    // no layer selected: what is selected in the Project panel – but never the comp that is open
    main.selectedLayers = [];
    r = call('tfLib_toolSources');
    assert.deepStrictEqual(r.items.map(x => x.name), ['Fight']);
    // the templates of this After Effects (the hidden ones are not offered)
    r = call('tfLib_renderTemplates', { item: 11 });
    assert.deepStrictEqual([r.def, r.templates.length, r.templates.indexOf('_HIDDEN X-Factor 8'), rq.numItems], ['Lossless', 4, -1, 0]);
    // something waits in the user's render queue – and one item is done already
    const waiting = rq.items.add(main), done = rq.items.add(main);
    done.status = RQItemStatus.DONE; done.render = false;
    const out1 = path.join(dir, 'tmp', 'pre-1');
    r = call('tfLib_renderComp', { item: 11, from: 4, dur: 3.5, dir: out1, tpl: '' });
    assert.ok(r.ok, r.error);
    assert.deepStrictEqual(rendered, ['Fight 4+3.5 High Quality'], 'only the pre-comp is rendered – its part, with High Quality');
    assert.deepStrictEqual([r.path, r.tpl, r.from, r.dur, r.fps, fs.readFileSync(r.path, 'utf8')], [path.join(out1, 'pre.mov'), 'High Quality', 4, 3.5, 24, 'movie Fight']);
    assert.deepStrictEqual([rq.numItems, waiting.render, waiting.status, done.render], [2, true, RQItemStatus.QUEUED, false], 'the render queue is not as it was before');
    // the whole comp (not the work area a new item starts with), a template that is named, a start timecode
    pre.workAreaStart = 5; pre.displayStartTime = 3600;
    r = call('tfLib_renderComp', { item: 11, from: 0, dur: 0, dir: path.join(dir, 'tmp', 'pre-2'), tpl: 'H.264 - Match Render Settings - 15 Mbps' });
    assert.deepStrictEqual([r.ok, rendered[1], path.basename(r.path)], [true, 'Fight 3600+60 H.264 - Match Render Settings - 15 Mbps', 'pre.mp4']);
    pre.workAreaStart = 0; pre.displayStartTime = 0;
    // a template that is gone: said, and rendered with the automatic one
    r = call('tfLib_renderComp', { item: 11, from: 0, dur: 2, dir: path.join(dir, 'tmp', 'pre-3'), tpl: 'My old template' });
    assert.ok(r.ok && /My old template/.test(r.note) && r.tpl === 'High Quality', JSON.stringify(r));
    // an image sequence template: refused before anything is rendered · stopped in After Effects: said, the queue as before
    const n0 = rendered.length;
    r = call('tfLib_renderComp', { item: 11, from: 0, dur: 2, dir: path.join(dir, 'tmp', 'pre-4'), tpl: 'TIFF Sequence with Alpha' });
    assert.ok(!r.ok && /image sequence/.test(r.error) && rendered.length === n0, JSON.stringify(r));
    stopIt = true;
    r = call('tfLib_renderComp', { item: 11, from: 0, dur: 2, dir: path.join(dir, 'tmp', 'pre-5'), tpl: '' });
    assert.ok(!r.ok && /did not finish/.test(r.error), JSON.stringify(r));
    assert.deepStrictEqual([rq.numItems, waiting.render], [2, true]);
    stopIt = false;
    r = call('tfLib_renderComp', { item: 99, from: 0, dur: 0, dir: path.join(dir, 'tmp', 'pre-6'), tpl: '' });
    assert.ok(!r.ok && /not in the project/.test(r.error));
    // the result of a part (seconds 4–7.5 of the pre-comp) replaces the layer: the same frames at the same times
    const res = new FootageItem({ name: 'Fight_up2x.mp4', id: 30, width: 1920, height: 1080, duration: 3.5, file: new File(path.join(dir, 'Fight_up2x.mp4')) });
    fs.writeFileSync(res.file.fsName, 'x');
    app.project.importFile = () => res;
    ctx.ImportOptions = function () {};
    main.selectedLayers = [preL];
    r = call('tfLib_toolResult', { mode: 'replace', kind: 'depth', items: [{ path: res.file.fsName, name: 'Fight_up2x', src: { comp: 1, layer: 1, lid: 71, layerName: 'Fight', item: 11 }, off: 4 }] });
    assert.ok(r.ok && r.replaced === 1, JSON.stringify(r));
    // before: start 10, in 14 = second 4 of the pre-comp. Now the file starts at second 4: start 14, in and out as they were
    assert.deepStrictEqual([preL.source.id, preL.startTime, preL.inPoint, preL.outPoint], [30, 14, 14, 17]);
    // what After Effects writes: "Lossless" on Windows is an uncompressed AVI – for upscale / depth map it becomes the
    // lossless video the tools are known to read (same frames); ProRes ("High Quality") stays as it is
    const ff = await Core.findFfmpeg('', []);
    if (!ff) { console.log('     (the rendered files skipped: no ffmpeg)'); return; }
    const cp = require('child_process');
    const avi = path.join(dir, 'lossless.avi'), mov = path.join(dir, 'hq.mov'), wav = path.join(dir, 'only sound.wav');
    cp.execFileSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=24:d=1', '-c:v', 'rawvideo', '-pix_fmt', 'bgr24', avi]);
    cp.execFileSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=24:d=1', '-c:v', 'prores_ks', '-profile:v', '3', mov]);
    cp.execFileSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1', wav]);
    const L = await mk(null, { ff: true });
    const mA = await L.fileMeta(avi), mM = await L.fileMeta(mov), mW = await L.fileMeta(wav);
    assert.deepStrictEqual([mA.codec, mA.w, mA.h, mM.codec, mM.w, mW.w, (mW.tracks || []).length], ['rawvideo', 160, 90, 'prores', 160, undefined, 1]);
    assert.strictEqual(await L.toolReadable(mov, dir, mM), mov);
    const made = await L.toolReadable(avi, dir, mA);
    const mF = await L.fileMeta(made);
    assert.deepStrictEqual([path.extname(made), mF.codec, mF.w, mF.h, fs.existsSync(avi)], ['.mkv', 'ffv1', 160, 90, false]);
    const frames = f => +(/frame=(\d+)\s[\s\S]*progress=end/.exec(String(cp.spawnSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-i', f, '-map', '0:v', '-f', 'null', '-progress', 'pipe:1', '-'], { encoding: 'utf8' }).stdout).split('frame=').slice(-1).map(x => 'frame=' + x)[0]) || [0, -1])[1];
    assert.strictEqual(frames(made), 24);
    // only inside the tools' own temp folder is anything removed
    const keep = path.join(dir, 'keep me.txt'); fs.writeFileSync(keep, 'x');
    L.removeTmp(keep); L.removeTmp(dir); L.removeTmp(L.toolsTmp()); L.removeTmp('');
    assert.ok(fs.existsSync(keep) && fs.existsSync(dir));
    const own = path.join(L.toolsTmp(), 'pre-test-' + Date.now()); fs.mkdirSync(own, { recursive: true }); fs.writeFileSync(path.join(own, 'pre.mov'), 'x');
    L.removeTmp(own);
    assert.ok(!fs.existsSync(own));
    stop(L);
  });

  await check('adding clips: over the selected layer and as long as it is, a key or a preset per folder – and the folder setting keeps a preset by its place', async () => {
    const vm = require('vm');
    const dir = path.join(base, 'fxlib'); fs.mkdirSync(path.join(dir, 'Greenscreen', 'presets'), { recursive: true });
    // the colour of a screen in a picture: mostly green, mostly blue, no screen
    const pic = (n, f) => { const d = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const c = f(i); d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = c[3] === undefined ? 255 : c[3]; } return d; };
    const g = Core.screenColor(pic(4000, i => i % 4 ? [20, 180, 60] : [200, 150, 120]), 4000);
    assert.ok(g && g[1] > 0.69 && g[1] < 0.72 && g[0] < 0.1 && g[2] < 0.25, JSON.stringify(g));
    const bl = Core.screenColor(pic(4000, i => i % 3 ? [10, 60, 200] : [90, 80, 70]), 4000);
    assert.ok(bl && bl[2] > 0.75 && bl[1] < 0.3, JSON.stringify(bl));
    assert.strictEqual(Core.screenColor(pic(4000, i => i % 10 ? [120, 110, 100] : [20, 180, 60]), 4000), null, 'a little green is no green screen');
    assert.strictEqual(Core.screenColor(pic(4000, () => [20, 180, 60, 0]), 4000), null, 'see-through pixels do not count');
    // the folder setting: a preset inside the folder is written by its place in it and read with its whole path
    const L = await mk(null);
    const gs = path.join(dir, 'Greenscreen'), ffx = path.join(gs, 'presets', 'My key.ffx');
    fs.writeFileSync(ffx, 'ffx');
    L.writeFolderConfig(gs, { fx: ffx, fill: 'layer' });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(gs, '_library.json'), 'utf8')), { fx: 'presets/My key.ffx', fill: 'layer' });
    assert.deepStrictEqual(L.readFolderConfig(gs), { fx: ffx, fill: 'layer' });
    const outside = path.join(base, 'elsewhere', 'Glow.ffx');
    L.writeFolderConfig(gs, { fx: outside });
    assert.strictEqual(L.readFolderConfig(gs).fx, outside);
    L.writeFolderConfig(gs, { fx: 'key' });
    assert.strictEqual(L.readFolderConfig(gs).fx, 'key');
    stop(L);
    // a small After Effects
    class CompItem { constructor(o) { Object.assign(this, o); this.all = []; const me = this; this.layers = { add(it) { const l = lay(it, me); me.all.unshift(l); return l; } }; } get numLayers() { return this.all.length; } layer(i) { return this.all[i - 1]; } get selectedLayers() { return this.all.filter(l => l.selected); } }
    class FootageItem { constructor(o) { Object.assign(this, o); } }
    class File { constructor(p) { this.fsName = path.resolve(String(p)); } get name() { return encodeURI(path.basename(this.fsName)); } get exists() { return fs.existsSync(this.fsName); } }
    const PropertyValueType = { COLOR: 1, OneD: 2 };
    const applied = [];
    function lay(it, comp) {
      const fxs = [];
      const l = { source: it, containingComp: comp, name: it.name, selected: false, stretch: 100, startTime: 0, inPoint: 0, label: 0,
        get index() { return comp.all.indexOf(l) + 1; },
        moveBefore(o) { comp.all.splice(comp.all.indexOf(l), 1); comp.all.splice(comp.all.indexOf(o), 0, l); },
        applyPreset(f) { applied.push([comp.selectedLayers.map(x => x.name).join('+'), path.basename(f.fsName)]); },
        property(n) {
          if (n !== 'ADBE Effect Parade') return { property() { return { value: [100, 100, 100], setValue() {}, numKeys: 0 }; } };
          return { addProperty(m) {
            if (m !== 'Keylight 906' || comp.noKeylight) throw new Error('no such effect');
            const props = [{ name: 'View', propertyValueType: PropertyValueType.OneD }, { name: 'Unpremultiply Result', propertyValueType: PropertyValueType.OneD }, { name: comp.otherNames ? 'Farbe' : 'Screen Colour', propertyValueType: PropertyValueType.COLOR, setValue(v) { this.value = v; } }, { name: 'Screen Gain', propertyValueType: PropertyValueType.OneD }];
            const fx = { matchName: m, numProperties: props.length, property(k) { return typeof k === 'number' ? props[k - 1] : props.find(q => q.name === k) || null; }, props };
            fxs.push(fx);
            return fx;
          } };
        }, fxs };
      // (After Effects: a clip that is looped is as long as all its repeats)
      Object.defineProperty(l, 'outPoint', { get() { return l._out !== undefined ? l._out : l.startTime + it.duration * ((it.mainSource && it.mainSource.loop) || 1); }, set(v) { const max = l.startTime + it.duration * ((it.mainSource && it.mainSource.loop) || 1); if (v > max + 1e-6 && !(it.mainSource && it.mainSource.isStill)) throw new Error('out point beyond the footage'); l._out = v; } });
      return l;
    }
    const foot = (name, dur, id) => new FootageItem({ name, id, duration: dur, width: 1920, height: 1080, file: new File(path.join(gs, name)), mainSource: { isStill: false, loop: 1, hasAlpha: false } });
    const leak = foot('leak.mov', 2, 21), actor = foot('actor.mp4', 6, 22), base0 = foot('ep01.mkv', 100, 23);
    [leak, actor, base0].forEach(f => fs.writeFileSync(f.file.fsName, 'x'));
    const comp = new CompItem({ name: 'Main', id: 1, width: 1920, height: 1080, duration: 60, frameDuration: 1 / 24, time: 30, pixelAspect: 1 });
    const under = comp.layers.add(base0), clipL = comp.layers.add(base0);
    Object.assign(clipL, { startTime: 5, inPoint: 12, _out: 19, selected: true, name: 'the cut' });
    const items = { length: 3, 1: leak, 2: actor, 3: base0 };
    const app = { project: { activeItem: comp, items, itemByID: id => [comp, leak, actor, base0].find(x => x.id === id) || null, selection: [] }, beginUndoGroup() {}, endUndoGroup() {} };
    const host = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), '..', 'jsx', 'host.jsx'), 'utf8');
    const ctx = vm.createContext({ app, CompItem, FootageItem, File, Folder: function () {}, PropertyValueType, ViewerType: {}, BlendingMode: { SCREEN: 5 }, decodeURI });
    vm.runInContext(host, ctx);
    const insert = (assets, opts) => JSON.parse(vm.runInContext('tfLib_insert(' + JSON.stringify(JSON.stringify({ mode: 'insert', opts: Object.assign({ aboveSelection: false, atPlayhead: true }, opts), assets })) + ')', ctx));
    const A = (f, o) => Object.assign({ path: f.file.fsName, type: 'video', name: f.name, folder: 'Greenscreen', segs: [] }, o);
    // a 2 s light leak over the 7 s cut that is selected: from 12 to 19, looped 4x, right above the cut
    let r = insert([A(leak, { fill: 'layer', blend: 'screen' })], { over: true });
    assert.ok(r.ok && r.added === 1 && !r.msgs.length, JSON.stringify(r));
    let nl = comp.selectedLayers[0];
    assert.deepStrictEqual([nl.source.id, nl.startTime, nl.inPoint, nl.outPoint, leak.mainSource.loop, nl.index, clipL.index, nl.blendingMode], [21, 12, 12, 19, 4, 1, 2, 5]);
    // nothing selected in the comp: said, and it comes in as usual (at the playhead)
    comp.all.forEach(l => { l.selected = false; });
    r = insert([A(actor, { fill: 'layer' })], { over: true });
    nl = comp.selectedLayers[0];
    assert.ok(/No layer selected/.test(r.msgs.join(' ')) && nl.startTime === 30 && nl.outPoint === 36, JSON.stringify([r.msgs, nl.startTime, nl.outPoint]));
    // a folder that keys: Keylight on the layer, its Screen Colour the colour of the clip
    r = insert([A(actor, { fx: { key: [0.08, 0.7, 0.24] } })]);
    nl = comp.selectedLayers[0];
    assert.deepStrictEqual(JSON.parse(JSON.stringify([r.fx, nl.fxs.length, nl.fxs[0].matchName, nl.fxs[0].props[2].value])), [1, 1, 'Keylight 906', [0.08, 0.7, 0.24, 1]]);
    // (its colour is found also where it has another name) · no Keylight: said, the layer is there
    comp.otherNames = true;
    r = insert([A(actor, { fx: { key: [0, 0.6, 0.2] } })]);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(comp.selectedLayers[0].fxs[0].props[2].value)), [0, 0.6, 0.2, 1]);
    comp.noKeylight = true;
    r = insert([A(actor, { fx: { key: [0, 0.6, 0.2] } })]);
    assert.ok(r.added === 1 && /Keylight is not there/.test(r.msgs.join(' ')), JSON.stringify(r));
    // a preset: applied to the new layer alone (After Effects applies a preset to whatever is selected)
    under.selected = true; clipL.selected = true;
    r = insert([A(actor, { fx: { ffx: ffx } })]);
    assert.deepStrictEqual([r.fx, applied], [1, [['actor.mp4', 'My key.ffx']]]);
    r = insert([A(actor, { fx: { ffx: path.join(gs, 'gone.ffx') } })]);
    assert.ok(r.added === 1 && /gone\.ffx is not there any more/.test(r.msgs.join(' ')) && applied.length === 1, JSON.stringify(r));
  });

  await check('the same clip in several sizes: found by name and by what the pictures are, the comp picks the one that fits', async () => {
    const vm = require('vm');
    const meta = new Map();
    const A = (name, w, h, dur, o) => { const a = Object.assign({ key: name, name, type: 'video', root: 'R', folder: 'Overlays' }, o); meta.set(a, w ? { w, h, dur } : null); return a; };
    const list = [
      A('leak_01_1080p', 1920, 1080, 4.0), A('leak_01_4K', 3840, 2160, 4.04), A('leak_01_720p', 1280, 720, 4.0),      // one clip, three sizes
      A('dust', 1920, 1080, 10), A('dust (4k)', 3840, 2160, 10),                                                        // the original has no size in its name
      A('Naruto 480', 1920, 1080, 1420), A('Naruto 720', 1920, 1080, 1420),                                             // episodes: the pictures are the same size
      A('ep 720', 1280, 720, 1420), A('ep 1080', 1920, 1080, 1432),                                                     // two sizes, but not the same length
      A('grain_1080p', 1920, 1080, 5), A('grain_1080p ', 1920, 1080, 5), A('grain_4k', 3840, 2160, 5),                  // a size twice: not told apart
      A('flare_1080p', 0, 0, 0), A('flare_4k', 3840, 2160, 3),                                                          // one not looked at yet
      A('wide_1080p', 1920, 1080, 3), A('wide_4k', 3840, 1600, 3),                                                      // another shape
      A('smoke_1080p', 1920, 1080, 6, { folder: 'A' }), A('smoke_4k', 3840, 2160, 6, { folder: 'B' }),                  // other folders
      A('tex_2k', 2560, 1440, 0, { type: 'image' }), A('tex_4k', 3840, 2160, 0, { type: 'image' }),                     // pictures: no length
      A('scope_1080p', 1920, 804, 8), A('scope_4k', 3840, 1608, 8)                                                      // 2.39:1 – "1080p" by its width
    ];
    const gs = Core.sizeVariants(list, a => meta.get(a)).map(g => g.map(a => a.name));
    assert.deepStrictEqual(gs, [['leak_01_4K', 'leak_01_1080p', 'leak_01_720p'], ['dust (4k)', 'dust'], ['tex_4k', 'tex_2k'], ['scope_4k', 'scope_1080p']]);
    assert.deepStrictEqual([2160, 1080, 1440, 720, 4320, 804].map(Core.sizeLabel), ['4K', '1080p', '1440p', '720p', '8K', '804p']);
    // After Effects: the smallest one that fills the comp, else the biggest
    const host = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), '..', 'jsx', 'host.jsx'), 'utf8');
    const ctx = vm.createContext({ app: { project: {} }, File: function (p) { this.fsName = p; }, CompItem: function () {}, FootageItem: function () {}, ViewerType: {} });
    vm.runInContext(host, ctx);
    const vars = [{ path: '/l/leak_4K.mov', name: 'leak_4K', w: 3840, h: 2160 }, { path: '/l/leak_1080p.mov', name: 'leak_1080p', w: 1920, h: 1080 }, { path: '/l/leak_720p.mov', name: 'leak_720p', w: 1280, h: 720 }];
    const pick = (comp, a) => { ctx._a = Object.assign({ path: '/l/leak_4K.mov', name: 'leak_4K', type: 'video', vars }, a); ctx._c = comp; return JSON.parse(vm.runInContext('_tfJSON((function () { var b = _tfPickVar(_a, _c); return [b.name, !!b.picked]; })())', ctx)); };
    assert.deepStrictEqual(pick({ width: 1920, height: 1080 }), ['leak_1080p', true]);
    assert.deepStrictEqual(pick({ width: 3840, height: 2160 }), ['leak_4K', false]);
    assert.deepStrictEqual(pick({ width: 1280, height: 720 }), ['leak_720p', true]);
    // a vertical comp: the one that fills its width – to cover it (folder setting Scale) the one that is high enough too
    assert.deepStrictEqual(pick({ width: 1080, height: 1920 }), ['leak_720p', true]);
    assert.deepStrictEqual(pick({ width: 1080, height: 1920 }, { fit: 'cover' }), ['leak_4K', false]);
    assert.deepStrictEqual(pick({ width: 1080, height: 1920 }, { fit: 'height' }), ['leak_4K', false]);
    assert.deepStrictEqual(pick({ width: 1920, height: 1080 }, { fit: 'cover' }), ['leak_1080p', true]);
    assert.deepStrictEqual(pick({ width: 7680, height: 4320 }), ['leak_4K', false], 'none is big enough: the biggest');
    assert.deepStrictEqual(pick(null), ['leak_4K', false], 'no comp (import only): the one that was picked in the panel');
    assert.deepStrictEqual(pick({ width: 1920, height: 1080 }, { track: { clip: '/tmp/leak_4K track 2.mkv' } }), ['leak_4K', false], 'with another audio track: the copy made for it');
  });

  await check('starter library: made with ffmpeg – overlays, a vignette, letterbox bars, each folder set up; what is there is left alone', async () => {
    const ff = await Core.findFfmpeg('', []);
    if (!ff) { console.log('     (skipped: no ffmpeg)'); return; }
    const dir = path.join(base, 'Starter library');
    const L = await mk(null, { ff: true });
    const steps = [];
    let r = await L.makeStarter(dir, (i, n, name) => steps.push(i + '/' + n), { size: [320, 180], secs: 0.25 });
    assert.deepStrictEqual([r.files, r.made, steps.length, steps[0], steps[9]], [10, 10, 10, '1/10', '10/10']);
    const m = async rel => L.fileMeta(path.join(dir, ...rel.split('/')));
    for (const f of ['Overlays/Light leaks/leak_warm.mp4', 'Overlays/Light leaks/leak_cool.mp4', 'Overlays/Light leaks/leak_sweep.mp4', 'Overlays/Film grain/grain_fine.mp4', 'Overlays/Film grain/grain_coarse.mp4', 'Overlays/Dust/dust.mp4', 'Overlays/Flashes/flash_white.mp4']) {
      const x = await m(f);
      assert.deepStrictEqual([x.codec, x.w, x.h, x.dur > 0.2], ['h264', 320, 180, true], f + ': ' + JSON.stringify(x));
    }
    const lb = await m('Letterbox/letterbox 2.39.png'), vg = await m('Vignette/vignette.png');
    assert.deepStrictEqual([lb.w, lb.h, lb.alpha, vg.w, !!vg.alpha], [320, 180, true, 320, false], JSON.stringify([lb, vg]));
    // the bars: the top line is black and there, the middle line is see-through
    const cp = require('child_process');
    const px = (y) => cp.spawnSync(ff.path, ['-hide_banner', '-loglevel', 'error', '-i', path.join(dir, 'Letterbox', 'letterbox 2.39.png'), '-vf', 'crop=1:1:160:' + y, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']).stdout;
    assert.deepStrictEqual([Array.from(px(2)), px(90)[3]], [[0, 0, 0, 255], 0]);
    assert.deepStrictEqual([L.readFolderConfig(path.join(dir, 'Overlays')), L.readFolderConfig(path.join(dir, 'Overlays', 'Film grain')), L.readFolderConfig(path.join(dir, 'Vignette'))],
      [{ blendMode: 'screen', fit: 'cover' }, { blendMode: 'overlay', fill: true }, { blendMode: 'multiply', fit: 'cover' }]);
    assert.ok(!fs.readdirSync(path.join(dir, 'Overlays', 'Dust')).some(n => /\.part\./.test(n)), 'a half-made file was left behind');
    // again: nothing is made twice, a folder setting that was changed stays
    L.writeFolderConfig(path.join(dir, 'Overlays'), { blendMode: 'add' });
    fs.unlinkSync(path.join(dir, 'Overlays', 'Dust', 'dust.mp4'));
    r = await L.makeStarter(dir, null, { size: [320, 180], secs: 0.25 });
    assert.deepStrictEqual([r.made, L.readFolderConfig(path.join(dir, 'Overlays')), fs.existsSync(path.join(dir, 'Overlays', 'Dust', 'dust.mp4'))], [1, { blendMode: 'add' }, true]);
    // as a library folder: 10 assets, the grain comes in with Overlay until the end of the comp
    L.settings.roots = [dir];
    await L.scanAll();
    const g = L.assets.find(a => a.file === 'grain_fine.mp4');
    assert.deepStrictEqual([L.assets.length, g.cfg.blendMode, g.cfg.fill], [10, 'overlay', true]);
    stop(L);
    const N = await mk(null);
    await assert.rejects(N.makeStarter(path.join(base, 'no starter')), /ffmpeg is needed/);
    stop(N);
  });

  await check('version numbers: the shown one for every numbering there was – and a number shown again still counts as newer', async () => {
    const shown = { '1.18.2': '1.18.2', '1.19.0': '1.0.0', '1.20.2': '1.1.2', '1.21.0': '1.2.0', '1.22.0': '1.3.0', '2.1.1': '1.1.1', '2.2.0': '1.2.0', '2.10.3': '1.10.3', '3.0.0': '2.0.0', 'v2.2.0': '1.2.0', 'dev abc1234': 'dev abc1234', '': '' };
    for (const v of Object.keys(shown)) assert.strictEqual(Core.shownVer(v), shown[v], v);
    // the new 1.1.1 and 1.2.0 are newer than everything that was installed before – also than the versions that were shown as 1.2.0 and 1.3.0
    for (const old of ['1.20.1', '1.20.2', '1.21.0', '1.21.1', '1.22.0']) assert.ok(Core.cmpVer('2.1.1', old) > 0 && Core.cmpVer('2.2.0', '2.1.1') > 0, old);
  });

  await check('moved files: what looks the same twice is not guessed', async () => {
    const A = (file, sig, k) => ({ type: 'video', ext: 'mp4', file, sig, size: 4, key: k });
    // two clip_0000.mp4 of the same size and time are gone, two are new: nothing is paired
    let p = Core.matchMoved([A('clip_0000.mp4', '4-1-1', 'a'), A('clip_0000.mp4', '4-1-1', 'b')], [A('clip_0000.mp4', '4-1-1', 'c'), A('opening.mp4', '4-1-1', 'd')]);
    assert.deepStrictEqual(p, []);
    // one by name, one renamed
    p = Core.matchMoved([A('clip_0000.mp4', '4-1-1', 'a'), A('clip_0001.mp4', '5-1-1', 'b')], [A('clip_0000.mp4', '4-1-1', 'c'), A('opening.mp4', '5-1-1', 'd')]);
    assert.deepStrictEqual(p.map(x => x.from.key + '>' + x.to.key), ['a>c', 'b>d']);
  });

  await check('keys as they are saved', async () => {
    const A = path.resolve(base, 'Lib'), B = path.join(A, 'Inner');
    const c = Core.keyCodec([A, B]);
    const k = p => Core.normKey(p);
    assert.strictEqual(c.enc(k(path.join(A, 'x', 'y.mp4'))), '0|x/y.mp4');
    assert.strictEqual(c.enc(k(path.join(B, 'z.mp4'))), '1|z.mp4', 'a library folder inside another: the inner one');
    assert.strictEqual(c.enc(k(path.join(base, 'Library', 'q.mp4'))), '*|' + k(path.join(base, 'Library', 'q.mp4')), 'a name that only starts the same');
    for (const p of [path.join(A, 'x', 'y|z.mp4'), path.join(B, 'z.mp4'), path.join(base, 'other', 'q.mp4')]) assert.strictEqual(c.dec(c.enc(k(p))), k(p));
    assert.strictEqual(c.dec('7|x.mp4'), null);
    assert.strictEqual(c.dec('nonsense'), null);
    const m = Core.pathMapper(A, path.join(base, 'New'));
    assert.strictEqual(m.str(A + 'rary'), A + 'rary', 'a longer name is another folder');
    assert.strictEqual(m.str(path.join(A, 'sub')), path.join(base, 'New', 'sub'));
    assert.strictEqual(m.str(k(A) + '|a/b'), k(path.join(base, 'New')) + '|a/b');
  });

  await check('settings, lists and tags: a damaged file is put aside and its backup is read – nothing is written over it', async () => {
    const cfgDir = path.join(base, 'safe-cfg');
    const f = n => path.join(cfgDir, n), read = n => fs.readFileSync(f(n), 'utf8');
    const L = await mk(null, { cfgDir });
    L.settings.gridCols = 7;
    L._metaStore().items['x:/elsewhere/a.mp4'] = { r: 4 };
    L.flushSettings(); L.flushMeta();
    assert.ok(!fs.existsSync(f('library-settings.json.bak')), 'nothing was there before: no backup yet');
    L.settings.gridCols = 8;
    L._metaStore().items['x:/elsewhere/a.mp4'] = { r: 5 };
    L.flushSettings(); L.flushMeta();
    assert.strictEqual(JSON.parse(read('library-settings.json.bak')).gridCols, 7, 'the file before did not become the backup');
    assert.strictEqual(JSON.parse(read('library-settings.json')).gridCols, 8);
    // a moment later: the backup stays as it is (it is not just the save before)
    L.settings.gridCols = 9;
    L.flushSettings();
    assert.strictEqual(JSON.parse(read('library-settings.json.bak')).gridCols, 7);
    stop(L);
    // a power cut: the settings cut off, the tags empty
    const cut = read('library-settings.json').slice(0, 40);
    fs.writeFileSync(f('library-settings.json'), cut);
    fs.writeFileSync(f('library-tags.json'), '');
    const M = await mk(null, { cfgDir });
    assert.strictEqual(M.settings.gridCols, 7, 'the backup of the settings was not read');
    assert.strictEqual(M._metaStore().items['x:/elsewhere/a.mp4'].r, 4, 'the backup of the tags was not read');
    assert.deepStrictEqual(M.recovered.map(x => x.file + ':' + x.from).sort(), ['library-settings.json:bak', 'library-tags.json:bak']);
    const kept = M.recovered.find(x => x.file === 'library-settings.json').kept;
    assert.strictEqual(fs.readFileSync(kept, 'utf8'), cut, 'the damaged file is not kept as it was');
    M.settings.gridCols = 11;
    M.flushAll();
    assert.strictEqual(JSON.parse(read('library-settings.json')).gridCols, 11);
    assert.strictEqual(fs.readFileSync(kept, 'utf8'), cut);
    stop(M);
    // damaged and no backup: it starts empty – and the damaged file is still there after the next save
    const cfg2 = path.join(base, 'safe-cfg2');
    touch(path.join(cfg2, 'library-tags.json'), '{"v":2,"roots":["x"],"items":{"0|a.mp4":{"r":');
    const N = await mk(null, { cfgDir: cfg2 });
    assert.deepStrictEqual(N._metaStore().items, {});
    assert.strictEqual(N.recovered.length, 1);
    assert.strictEqual(N.recovered[0].from, 'lost');
    N._metaStore().items['x:/elsewhere/b.mp4'] = { r: 1 };
    N.flushMeta();
    assert.ok(/"r":$/.test(fs.readFileSync(N.recovered[0].kept, 'utf8')), 'the damaged tags file was written over');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(cfg2, 'library-tags.json'), 'utf8')).v, 2);
    stop(N);
  });

  await check('downloads: only https (also where a redirect leads), and an update that lists a file without a checksum is not installed', async () => {
    const srv = http.createServer((q, res) => {
      if (/^\/hop\//.test(q.url)) { res.writeHead(302, { Location: 'http://192.0.2.1/elsewhere/version.json' }); res.end(); return; }
      res.writeHead(404); res.end('no');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const ext = path.join(base, 'httpspanel');
    touch(path.join(ext, 'CSXS', 'manifest.xml'), '<m ExtensionBundleVersion="1.0.0"/>');
    const L = await mk(null);
    L.extPath = ext; L.version = '1.0.0';
    // plain http to another computer: not even asked
    L.settings.updateBase = 'http://192.0.2.1/base/';
    await assert.rejects(L.checkUpdate(), /only https/);
    // … and not where a redirect leads
    L.settings.updateBase = 'http://127.0.0.1:' + port + '/hop/';
    await assert.rejects(L.checkUpdate(), /only https/);
    // a list that names a file without a checksum: nothing is installed
    const before = fs.readFileSync(path.join(ext, 'CSXS', 'manifest.xml'), 'utf8');
    const upd = { version: '9.9.9', base: 'http://127.0.0.1:' + port + '/raw/', info: { version: '9.9.9', files: [{ path: 'CSXS/manifest.xml', sha256: '' }, { path: 'js/app.js' }] } };
    await assert.rejects(L.installUpdate(upd), /no checksum/);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'CSXS', 'manifest.xml'), 'utf8'), before);
    assert.ok(!fs.existsSync(path.join(ext, 'js', 'app.js')));
    srv.close();
    stop(L);
  });

  await check('ffmpeg and uv are fixed builds: what is downloaded has to be the file with the checksum written in the panel', async () => {
    const crypto = require('crypto');
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const hits = [];
    const srv = http.createServer((q, res) => { hits.push(q.url); res.writeHead(200); res.end('not the real file'); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const baseUrl = 'http://127.0.0.1:' + srv.address().port + '/ff/';
    const L = await mk(null);
    // no checksum: not even asked for · another file than the checksum says: nothing is installed
    await assert.rejects(L.downloadFfmpeg(null, { test: true, base: baseUrl, name: 'ffmpeg.zip' }), /no checksum/);
    assert.deepStrictEqual(hits, []);
    await assert.rejects(L.downloadFfmpeg(null, { test: true, base: baseUrl, name: 'ffmpeg.zip', sha256: sha('the real file') }), /Checksum mismatch/);
    assert.deepStrictEqual(hits, ['/ff/ffmpeg.zip']);
    assert.ok(!fs.existsSync(path.join(L.dir, 'ffmpeg')), 'something was installed although the checksum is wrong');
    // the builds written in the panel: a tag that stays (not "latest") and a whole sha256 each
    assert.ok(/^autobuild-\d{4}-\d\d-\d\d-\d\d-\d\d$/.test(Core.FFMPEG_PIN.tag) && /win64-gpl.*\.zip$/.test(Core.FFMPEG_PIN.name) && /^[0-9a-f]{64}$/.test(Core.FFMPEG_PIN.sha256));
    assert.ok(/^\d+\.\d+\.\d+$/.test(Core.UV_PIN.version));
    for (const k of Object.keys(Core.UV_PIN.files)) {
      const a = Core.uvAsset(k);
      assert.ok(a.url.indexOf('/releases/download/' + Core.UV_PIN.version + '/') > 0 && a.url.indexOf('latest') < 0 && /^[0-9a-f]{64}$/.test(a.sha256), 'uv for ' + k + ' is not fixed');
    }
    assert.ok(/apple-darwin/.test(Core.uvAsset('darwin-x64').name) && /x86_64/.test(Core.uvAsset('darwin-x64').name) && /aarch64/.test(Core.uvAsset('darwin-arm64').name), 'an Intel Mac and an Apple-silicon Mac need different files');
    assert.strictEqual(Core.uvAsset('sunos-x64'), null);
    // uv: a file that is not the one the checksum names is neither unpacked nor kept
    const root = path.join(base, 'uv-root');
    hits.length = 0;
    await assert.rejects(L._getUv(root, { uvAsset: { url: baseUrl + 'uv.zip', name: 'uv.zip', sha256: sha('the real uv') } }), /Checksum mismatch/);
    assert.deepStrictEqual([hits, fs.existsSync(path.join(root, 'uv'))], [['/ff/uv.zip'], false]);
    srv.close();
    stop(L);
  });

  await check('amverge is held on the tested version: install, Update packages and the tools never just take the newest', async () => {
    const pin = Core.AMVERGE_PIN;
    assert.ok(/^\d+\.\d+\.\d+$/.test(pin), 'no fixed amverge version');
    assert.ok(Core.AI_PACKS.endsWith('==' + pin) && /^amverge\[[^\]]*ml[^\]]*\]==/.test(Core.AI_PACKS), 'Install AI asks for another amverge: ' + Core.AI_PACKS);
    // a newer amverge on PyPI is no update; an older installed one goes up to the pin, not to PyPI's newest
    assert.deepStrictEqual(Core.outdatedOf([
      { name: 'amverge', version: pin, latest_version: '99.0.0' }, { name: 'torch', version: '2.5.0', latest_version: '2.6.0' }, { name: 'requests', version: '1', latest_version: '2' }
    ]), [{ name: 'torch', version: '2.5.0', latest: '2.6.0' }]);
    assert.deepStrictEqual(Core.outdatedOf([{ name: 'amverge', version: '0.1.0', latest_version: '99.0.0' }]), [{ name: 'amverge', version: '0.1.0', latest: pin }]);
    // AMVerge 2's own Python keeps its amverge (AMVerge has to keep working) – every other Python gets the pin
    assert.strictEqual(Core.amvergeWanted('amverge', '99.1.0'), '99.1.0');
    assert.strictEqual(Core.amvergeWanted('amverge', '?'), pin);
    assert.strictEqual(Core.amvergeWanted('own', '99.1.0'), pin);
    assert.strictEqual(Core.amvergeWanted('custom', ''), pin);
    // Update packages: asks for AI_PACKS and does not lift amverge
    const L = await mk(null);
    const root = path.join(base, 'ai-pin');
    fs.mkdirSync(root, { recursive: true });
    const calls = [];
    L.aiOwn = () => ({ root, python: path.join(root, 'py'), info: { torch: 'cpu' } });
    L._getUv = async () => path.join(root, 'no-uv');
    L._uv = async (r, uv, args) => { calls.push(args); };
    await L.aiUpdatePackages();
    const packs = calls.find(a => a.indexOf(Core.AI_PACKS) >= 0);
    assert.ok(packs, 'Update packages did not ask for ' + Core.AI_PACKS);
    assert.ok(!calls.some(a => a.some((x, i) => x === '--upgrade-package' && /^amverge/i.test(a[i + 1] || ''))), 'Update packages still lifts amverge to the newest');
    // the tools' Install: the pinned version into a Python that is not AMVerge's
    if (!Core.IS_WIN) {
      const fake = path.join(root, 'fakepy.sh'), said = path.join(root, 'args.txt');
      fs.writeFileSync(fake, '#!/bin/sh\necho "$@" > "' + said + '"\n', { mode: 0o755 });
      L.settings.toolsPython = fake;
      await L.toolsInstall();
      assert.strictEqual(fs.readFileSync(said, 'utf8').trim(), '-m pip install amverge[upscale,depth,ml]==' + pin);
    }
    stop(L);
  });

  await check('a scan that stops with an error does not block the next one', async () => {
    const lib5 = path.join(base, 'scanfail');
    touch(path.join(lib5, 'a.png'), 'x');
    const L = await mk(lib5);
    let said = 0;
    L.on('scan-failed', () => { said++; });
    L.cacheBase = () => { throw new Error('boom'); };
    await assert.rejects(L.scanAll(), /boom/);
    assert.strictEqual(L.scanning, false, 'the scan flag stayed set');
    assert.strictEqual(said, 1);
    delete L.cacheBase;
    await L.scanAll();
    assert.strictEqual(L.assets.length, 1);
    stop(L);
  });

  await check('AI › Remove takes only what Install AI put there – a folder that holds other things keeps them', async () => {
    const py = root => path.join(root, 'venv', Core.IS_WIN ? path.join('Scripts', 'python.exe') : path.join('bin', 'python'));
    const root = path.join(base, 'ai-typed');
    touch(py(root), ''); touch(path.join(root, 'install.json'), '{}'); touch(path.join(root, 'hf', 'hub', 'm.bin'), 'x'); touch(path.join(root, 'vfi', 'w.pth'), 'x');
    touch(path.join(root, 'my project', 'notes.txt'), 'mine');
    const L = await mk(null);
    L.settings.aiRoot = root;                 // (always a folder of this test – never the AI installed on this computer)
    assert.ok(L.aiOwn() && L.aiOwn().root === root, 'the install was not found');
    assert.strictEqual(await L.aiUninstall(), true);
    assert.deepStrictEqual(fs.readdirSync(root), ['my project']);
    assert.strictEqual(fs.readFileSync(path.join(root, 'my project', 'notes.txt'), 'utf8'), 'mine');
    // a folder of its own (nothing else in it) goes completely
    const own = path.join(base, 'ai-own');
    touch(py(own), ''); touch(path.join(own, 'install.json'), '{}');
    L.settings.aiRoot = own;
    assert.ok(L.aiOwn() && L.aiOwn().root === own);
    await L.aiUninstall();
    assert.ok(!fs.existsSync(own));
    stop(L);
  });

  await check('macOS trash: files are moved there, a file of the same name in it is never replaced, what can\'t be moved stays', async () => {
    const d = path.join(base, 'mactrash'), tr = path.join(d, 'Trash');
    const a = path.join(d, 'a', 'clip.mp4'), b = path.join(d, 'b', 'clip.mp4'), c = path.join(d, 'c', 'keep.mp4');
    touch(a, 'one'); touch(b, 'two'); touch(c, 'three');
    let asked = [];
    const n = await Core.macTrash([a, b, c], p => /keep/.test(p) ? null : tr, async list => { asked = list; });
    assert.strictEqual(n, 2);
    assert.strictEqual(fs.readFileSync(path.join(tr, 'clip.mp4'), 'utf8'), 'one');
    assert.strictEqual(fs.readFileSync(path.join(tr, 'clip 2.mp4'), 'utf8'), 'two');
    assert.deepStrictEqual(asked, [c], 'what has no trash folder was not handed to Finder');
    assert.ok(fs.existsSync(c), 'a file that could not go to a trash was deleted');
  });

  await check('undo: a step holds only what changed – clip info and lists go back and forth, the rest stays as it is', async () => {
    const lib9 = path.join(base, 'undo-lib');
    for (let i = 0; i < 30; i++) touch(path.join(lib9, 'clip_' + pad(i) + '.mp4'));
    const L = await mk(lib9);
    await L.scanAll();
    const A = L.assets;
    // many clips have info already – none of that is part of a step
    L.setInfo(A.slice(0, 20), { rating: 2 });
    L.settings.favorites = [A[0].key];
    L.undoStart({ keys: ['favorites', 'chars'], names: { favorites: 'favorites', chars: 'characters' } });
    assert.strictEqual(L.undoCommit(), null, 'nothing changed: no step');
    L.setInfo([A[1]], { rating: 5 }); L.setInfo([A[1]], { addTags: ['x'] });
    let st = L.undoCommit();
    assert.deepStrictEqual(st.i.map(x => x[0]), [A[1].key], 'the step holds more than the one clip that changed');
    assert.deepStrictEqual([st.what, st.s], ['rating, tags · 1 clip', {}]);
    L.settings.favorites.push(A[2].key);
    st = L.undoCommit();
    assert.deepStrictEqual([Object.keys(st.s), st.i.length, st.what], [['favorites'], 0, 'favorites']);
    // what Undo doesn't cover (the picked audio track) changes on the same clip meanwhile: it stays
    L.setTrackChoice([A[1]], 1);
    L.setInfo([A[5]], { hidden: true });
    L.undoCommit();
    assert.strictEqual(L.undoPast.length, 3);
    L.undoBack();
    assert.strictEqual(L.isHidden(A[5]), false, 'hide was not taken back');
    let r = L.undoBack();
    assert.deepStrictEqual([r.keys, r.what, L.settings.favorites], [['favorites'], 'favorites', [A[0].key]]);
    r = L.undoBack();
    assert.deepStrictEqual([r.clips, L.info(A[1]).rating, L.info(A[1]).tags, L.trackChoice(A[1])], [1, 2, [], 1], 'rating and tags back, the audio track as it is now');
    assert.strictEqual(L.info(A[3]).rating, 2, 'a clip that was not part of the step changed');
    assert.strictEqual(L.undoBack(), null, 'nothing left to undo');
    // redo: the same steps the other way
    L.undoBack(true);
    assert.deepStrictEqual([L.info(A[1]).rating, L.info(A[1]).tags], [5, ['x']]);
    L.undoBack(true);
    assert.deepStrictEqual(L.settings.favorites, [A[0].key, A[2].key]);
    assert.strictEqual(L.undoFuture.length, 1);
    // a new change: nothing to redo any more
    L.setInfo([A[7]], { rating: 1 });
    L.undoCommit();
    assert.strictEqual(L.undoFuture.length, 0);
    // tags renamed everywhere: one step with every clip that had it
    L.setInfo([A[10], A[11]], { addTags: ['old'] }); L.undoCommit();
    L.renameTag('old', 'new');
    st = L.undoCommit();
    assert.strictEqual(st.i.length, 2);
    L.undoBack();
    assert.deepStrictEqual([L.info(A[10]).tags, L.info(A[11]).tags], [['old'], ['old']]);
    // a character's last search result is no step of its own – and stays when its name goes back
    L.settings.chars = [{ id: 'c1', name: 'A', refs: [] }];
    L.undoCommit();
    L.settings.chars[0].last = { n: 3 };
    assert.strictEqual(L.undoCommit(), null);
    L.settings.chars[0].name = 'B';
    L.undoCommit();
    L.undoBack();
    assert.deepStrictEqual(L.settings.chars, [{ id: 'c1', name: 'A', refs: [], last: { n: 3 } }]);
    // memory getting short: only the last steps stay
    const before = L.undoPast.length, redo = L.undoFuture.length;
    assert.ok(before > 2 && redo === 1);
    assert.strictEqual(L.undoShrink(2), before - 2 + redo);
    assert.deepStrictEqual([L.undoPast.length, L.undoFuture.length], [2, 0]);
    // files renamed in Explorer: the steps before name clips that are gone – they are forgotten, nothing is put back wrong
    L._rekey([[A[9].key, A[9].key + '.moved']]);
    assert.deepStrictEqual([L.undoPast.length, L.undoFuture.length, L.undoCommit()], [0, 0, null]);
    stop(L);
  });

  await check('go back: an update keeps the version before, boot.js puts it back, and the version left is not installed again by itself', async () => {
    const vm = require('vm'), crypto = require('crypto');
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const man = v => '<m ExtensionBundleVersion="' + v + '"><Extension Id="x" Version="' + v + '" /></m>';
    const v1 = { 'index.html': 'one', 'CSXS/manifest.xml': man('1.0.0'), 'js/app.js': 'app 1', 'js/only-in-1.js': 'gone in 2' };
    let rel = { tag: 'v2.0.0', files: { 'index.html': 'two', 'CSXS/manifest.xml': man('2.0.0'), 'js/app.js': 'app 2 (broken)', 'js/only-in-2.js': 'new in 2' } };
    const srv = http.createServer((q, res) => {
      const u = decodeURIComponent(q.url.replace(/\?.*$/, ''));
      const send = (c, b) => { res.writeHead(c); res.end(b); };
      if (u === '/api/o/r/releases/latest') return send(200, JSON.stringify({ tag_name: rel.tag }));
      if (u === '/raw/o/r/' + rel.tag + '/version.json') return send(200, JSON.stringify({ version: rel.tag.slice(1), files: Object.keys(rel.files).map(f => ({ path: f, sha256: sha(rel.files[f]) })) }));
      const m = new RegExp('^/raw/o/r/' + rel.tag.replace(/\./g, '\\.') + '/tfrog\\.library/(.+)$').exec(u);
      if (m && rel.files[m[1]] !== undefined) return send(200, rel.files[m[1]]);
      send(404, 'no');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const ext = path.join(base, 'backpanel'), at = f => path.join(ext, ...f.split('/')), read = f => fs.readFileSync(at(f), 'utf8');
    for (const f of Object.keys(v1)) touch(at(f), v1[f]);
    const L = await mk(null);
    L.extPath = ext; L.version = '1.0.0';
    L.settings.updateRepo = 'o/r';
    L._updHosts = { api: 'http://127.0.0.1:' + port + '/api/', raw: 'http://127.0.0.1:' + port + '/raw/' };
    assert.strictEqual(L.previousVersion(), null, 'nothing to go back to before the first update');
    let r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.skipped], [true, false]);
    await L.installUpdate(r);
    assert.deepStrictEqual([read('js/app.js'), fs.existsSync(at('js/only-in-1.js')), read('js/only-in-2.js')], ['app 2 (broken)', false, 'new in 2']);
    // the version before is still there, complete
    const pv = L.previousVersion();
    assert.deepStrictEqual([pv.version, pv.files.slice().sort()], ['1.0.0', Object.keys(v1).sort()]);
    for (const f of Object.keys(v1)) assert.strictEqual(read('.previous/' + f), v1[f]);
    // boot.js – the part that still runs when the panel doesn't start – puts it back
    const bootSrc = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), 'boot.js'), 'utf8');
    const win = { addEventListener() {}, location: { pathname: '/x/index.html', reload() {} } };
    vm.runInContext(bootSrc, vm.createContext({ window: win, document: { addEventListener() {}, body: null, getElementById: () => null }, location: win.location, setTimeout, Buffer, decodeURIComponent, Promise, JSON, Date, Error, parseInt, String, Array, RegExp }));
    assert.strictEqual(win.TF_BOOT.previous({ require, dir: ext }).version, '1.0.0');
    const back = await win.TF_BOOT.goBack({ require, dir: ext });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(back)), { version: '1.0.0', restart: false });
    for (const f of Object.keys(v1)) assert.strictEqual(read(f), v1[f], f + ' is not back');
    assert.ok(!fs.existsSync(at('js/only-in-2.js')), 'a file only the newer version had is still there');
    assert.ok(!fs.existsSync(at('.previous')), 'the copy of the version before should be gone once it is in place');
    assert.strictEqual(win.TF_BOOT.previous({ require, dir: ext }), null);
    await assert.rejects(win.TF_BOOT.goBack({ require, dir: ext }), /no version before/);
    // the version that was left: offered, but marked – the panel does not install it by itself again
    L.version = '1.0.0';
    assert.strictEqual(L.skippedUpdate().version, '2.0.0');
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.skipped], [true, true]);
    // … the one after it is a normal update again, and installing it clears the mark
    rel = { tag: 'v2.0.1', files: Object.assign({}, rel.files, { 'CSXS/manifest.xml': man('2.0.1'), 'js/app.js': 'app 2 fixed' }) };
    r = await L.checkUpdate();
    assert.deepStrictEqual([r.version, r.newer, r.skipped], ['2.0.1', true, false]);
    await L.installUpdate(r);
    assert.deepStrictEqual([read('js/app.js'), L.skippedUpdate(), L.previousVersion().version], ['app 2 fixed', null, '1.0.0']);
    // a copy that is not complete is not put back half
    fs.unlinkSync(at('.previous/js/app.js'));
    await assert.rejects(win.TF_BOOT.goBack({ require, dir: ext }), /incomplete/);
    assert.strictEqual(read('js/app.js'), 'app 2 fixed');
    srv.close();
    stop(L);
  });

  await check('signed updates: only a list signed with a key of the panel is taken – in the panel and on the start-failed screen', async () => {
    const crypto = require('crypto'), vm = require('vm');
    const mkKey = () => { const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); return { priv: kp.privateKey, pub: kp.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; };
    const mine = mkKey(), other = mkKey();
    const sign = (kp, txt) => crypto.createSign('RSA-SHA256').update(Buffer.from(txt)).sign(kp.priv).toString('base64') + '\n';
    const sha = t => crypto.createHash('sha256').update(t).digest('hex');
    const files = { 'index.html': 'three', 'CSXS/manifest.xml': '<m ExtensionBundleVersion="3.0.0"/>', 'js/app.js': 'app 3' };
    const list = JSON.stringify({ version: '3.0.0', files: Object.keys(files).map(f => ({ path: f, sha256: sha(files[f]) })) });
    let body = list, sig = sign(mine, list);   // what GitHub hands out as version.json / version.json.sig (null: there is none)
    const srv = http.createServer((q, res) => {
      const u = decodeURIComponent(q.url.replace(/\?.*$/, ''));
      const send = (c, b) => { res.writeHead(c); res.end(b); };
      if (u === '/api/o/r/releases/latest') return send(200, JSON.stringify({ tag_name: 'v3.0.0' }));
      if (u === '/raw/o/r/v3.0.0/version.json') return send(200, body);
      if (u === '/raw/o/r/v3.0.0/version.json.sig') return sig === null ? send(404, 'no') : send(200, sig);
      const m = /^\/raw\/o\/r\/v3\.0\.0\/tfrog\.library\/(.+)$/.exec(u);
      if (m && files[m[1]] !== undefined) return send(200, files[m[1]]);
      send(404, 'no');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const hosts = { api: 'http://127.0.0.1:' + srv.address().port + '/api/', raw: 'http://127.0.0.1:' + srv.address().port + '/raw/' };
    const ext = path.join(base, 'signpanel');
    touch(path.join(ext, 'CSXS', 'manifest.xml'), '<m ExtensionBundleVersion="1.0.0"/>'); touch(path.join(ext, 'js', 'app.js'), 'app 1');
    const L = await mk(null);
    L.extPath = ext; L.version = '1.0.0'; L.settings.updateRepo = 'o/r'; L._updHosts = hosts;
    assert.deepStrictEqual(Core.UPDATE_KEYS.filter(x => typeof x !== 'string' || x.length < 100), [], 'UPDATE_KEYS in core.js holds something that is no key');
    // a panel without a key takes the list as it comes (as before) – one with a key only a signed one
    sig = null;
    assert.strictEqual((await L.checkUpdate()).signed, Core.UPDATE_KEYS.length > 0);
    L._updKeys = [mine.pub];
    await assert.rejects(L.checkUpdate(), /not signed/, 'a list without a signature was taken');
    sig = sign(other, list);
    await assert.rejects(L.checkUpdate(), /not signed/, 'a list signed by someone else was taken');
    sig = sign(mine, list); body = list.replace(sha(files['js/app.js']), sha('other code'));
    await assert.rejects(L.checkUpdate(), /not signed/, 'a list that was changed after signing was taken');
    body = list;
    let r = await L.checkUpdate();
    assert.deepStrictEqual([r.newer, r.signed], [true, true]);
    // a list that never went through that check is not installed
    await assert.rejects(L.installUpdate({ version: '3.0.0', base: hosts.raw + 'o/r/v3.0.0/', info: JSON.parse(list) }), /not checked against its signature/);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), 'app 1');
    await L.installUpdate(r);
    assert.strictEqual(fs.readFileSync(path.join(ext, 'js', 'app.js'), 'utf8'), 'app 3');
    // a second key (a new one comes while the old one still counts)
    L._updKeys = [other.pub, mine.pub]; L.version = '1.0.0';
    assert.strictEqual((await L.checkUpdate()).signed, true);
    assert.ok(Core.signedBy(Buffer.from('a'), sign(mine, 'a'), [mine.pub]) && !Core.signedBy(Buffer.from('b'), sign(mine, 'a'), [mine.pub]) && !Core.signedBy(Buffer.from('a'), '', [mine.pub]) && !Core.signedBy(Buffer.from('a'), sign(mine, 'a'), ['no key']));
    // the same on the "Library did not start" screen (boot.js has its own copy of the check)
    const bootSrc = fs.readFileSync(path.join(path.dirname(require.resolve(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')))), 'boot.js'), 'utf8');
    const win = { addEventListener() {}, location: { pathname: '/x/index.html', reload() {} } };
    vm.runInContext(bootSrc, vm.createContext({ window: win, document: { addEventListener() {}, body: null, getElementById: () => null }, location: win.location, setTimeout, Buffer, decodeURIComponent, encodeURIComponent, Promise, JSON, Date, Error, parseInt, String, Array, RegExp }));
    const dir = path.join(base, 'signboot');
    touch(path.join(dir, 'js', 'app.js'), 'broken(');
    sig = null;
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts, keys: [mine.pub] }), /not signed/);
    sig = sign(other, list);
    await assert.rejects(win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts, keys: [mine.pub] }), /not signed/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'js', 'app.js'), 'utf8'), 'broken(', 'something was installed although the list is not signed');
    sig = sign(mine, list);
    await win.TF_BOOT.install({ require, dir, repo: 'o/r', hosts, keys: [mine.pub] });
    assert.strictEqual(fs.readFileSync(path.join(dir, 'js', 'app.js'), 'utf8'), 'app 3');
    // tools/sign.js – what tools/release.py signs with – makes signatures the panel takes
    const cp = require('child_process'), signJs = path.join(__dirname, '..', 'sign.js'), kf = path.join(base, 'keys', 'release-key.pem'), vf = path.join(base, 'keys', 'version.json');
    const run = a => cp.spawnSync(process.execPath, [signJs].concat(a), { encoding: 'utf8' });
    const pub = run(['make-key', kf]).stdout.trim();
    assert.ok(pub.length > 300 && /BEGIN PRIVATE KEY/.test(fs.readFileSync(kf, 'utf8')), 'no key was made');
    assert.notStrictEqual(run(['make-key', kf]).status, 0, 'a key that is there was written over');
    assert.strictEqual(run(['public', kf]).stdout.trim(), pub);
    fs.writeFileSync(vf, list);
    assert.strictEqual(run(['sign', kf, vf]).status, 0);
    assert.ok(Core.signedBy(Buffer.from(list), fs.readFileSync(vf + '.sig', 'utf8'), [pub]), 'the panel does not take a signature of tools/sign.js');
    assert.strictEqual(run(['verify', vf, other.pub, pub]).status, 0);
    assert.notStrictEqual(run(['verify', vf, other.pub]).status, 0);
    fs.writeFileSync(vf, list + ' ');
    assert.notStrictEqual(run(['verify', vf, pub]).status, 0, 'a changed file still counts as signed');
    srv.close();
    stop(L);
  });

  fs.rmSync(base, { recursive: true, force: true });
  console.log(failed ? failed + ' check(s) FAILED' : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('test crashed:', e); process.exit(2); });
