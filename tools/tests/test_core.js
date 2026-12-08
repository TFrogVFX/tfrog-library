// Checks for the changed parts of core.js: scan snapshot round trip, empty-folder guard,
// thumbnail queue order, background save of the thumbnail index.
// usage: node tools/tests/test_core.js   (from the repo folder; another core.js can be given as argument)
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const Core = require(path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const touch = (p, txt) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt || ''); };
let failed = 0;
const check = (name, fn) => Promise.resolve().then(fn).then(() => console.log('ok   ' + name), e => { failed++; console.log('FAIL ' + name + ': ' + (e && e.message)); });

// what the panel reads of an asset / a folder – without object identity
const plainAsset = a => { const o = {}; Object.keys(a).sort().forEach(k => { if (k !== 'cfg' && k !== '_h') o[k] = a[k]; }); o.cfg = JSON.parse(JSON.stringify(a.cfg || {})); return o; };
const plainTree = n => ({ name: n.name, rel: n.rel, path: n.path, cfg: n.cfg, own: n.own, total: n.total, error: n.error, assets: n.assets.map(a => a.key), children: n.children.map(plainTree) });

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'libtest-'));
  const lib = path.join(base, 'My Library'), cfgDir = path.join(base, 'cfg'), thumbs = path.join(base, 'thumbs');
  // clips with a picture of the same name, a folder setting, an image sequence, a sequence folder with own settings
  for (let i = 0; i < 12; i++) { touch(path.join(lib, 'show', 'ep01', 'clip_' + String(i).padStart(4, '0') + '.mp4'), 'v' + i); touch(path.join(lib, 'show', 'ep01', 'clip_' + String(i).padStart(4, '0') + '.jpg'), 'j'); }
  touch(path.join(lib, 'show', '_library.json'), JSON.stringify({ blendMode: 'screen', label: 3 }));
  for (let i = 1; i <= 12; i++) touch(path.join(lib, 'overlays', 'leak_' + String(i).padStart(4, '0') + '.png'), 'p');
  touch(path.join(lib, 'overlays', 'leak.preview.jpg'), 'p');
  for (let i = 1; i <= 5; i++) touch(path.join(lib, 'renders', 'shotA', 'shotA_' + String(i).padStart(4, '0') + '.exr'), 'x');
  touch(path.join(lib, 'renders', 'shotA', '_library.json'), JSON.stringify({ fit: 'cover' }));
  touch(path.join(lib, 'sfx', 'whoosh 01.wav'), 'w');
  touch(path.join(lib, 'single.png'), 'p');

  const mk = async () => {
    const L = new Core.Library({ settingsDir: cfgDir });
    await L.init();
    L.settings.roots = [lib];
    L.settings.cacheMode = 'central';
    L.settings.cachePath = thumbs;
    L.settings.watch = false;
    return L;
  };

  const A = await mk();
  await A.scanAll();
  assert.ok(A.assets.length > 0, 'scan found nothing');
  const snapFile = path.join(A.cacheFor(lib).dir, 'scan.json');

  await check('scan is saved a few seconds later', async () => {
    assert.ok(!fs.existsSync(snapFile), 'written too early');
    await sleep(5600);
    assert.ok(fs.existsSync(snapFile), 'scan.json missing');
    assert.ok(!fs.existsSync(snapFile + '.tmp'), 'temp file left behind');
  });

  await check('a new panel shows the same library from the saved scan', async () => {
    const B = await mk();
    let events = 0;
    B.on('scan', () => events++);
    assert.strictEqual(await B.loadSnapshots(), true);
    assert.strictEqual(events, 1);
    assert.strictEqual(B.assets.length, A.assets.length);
    assert.deepStrictEqual(B.assets.map(plainAsset), A.assets.map(plainAsset));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(plainTree(B.roots[0].tree))), JSON.parse(JSON.stringify(plainTree(A.roots[0].tree))));
    assert.deepStrictEqual(Array.from(B.map.keys()).sort(), Array.from(A.map.keys()).sort());
    // the clips of a folder share its settings object, like after a scan
    const ep = B.roots[0].tree.children.find(c => c.name === 'show').children[0];
    assert.strictEqual(ep.assets[0].cfg, ep.cfg);
    assert.strictEqual(ep.cfg.blendMode, 'screen');
    // the scan that follows replaces it
    await B.scanAll();
    assert.deepStrictEqual(B.assets.map(plainAsset), A.assets.map(plainAsset));
    assert.strictEqual(await B.loadSnapshots(), false, 'must not load over a scan');
  });

  await check('a damaged or foreign scan file is ignored', async () => {
    const good = fs.readFileSync(snapFile, 'utf8');
    try {
      for (const bad of ['{', '{"v":1}', good.replace('"v":1', '"v":99'), good.replace(/"file":"single\.png"/, '"file":"..\\\\..\\\\x.png"'),
        JSON.stringify(Object.assign(JSON.parse(good), { root: path.join(base, 'other') }))]) {
        fs.writeFileSync(snapFile, bad);
        const C = await mk();
        assert.strictEqual(await C.loadSnapshots(), false, 'loaded: ' + bad.slice(0, 40));
        assert.strictEqual(C.assets.length, 0);
      }
    } finally { fs.writeFileSync(snapFile, good); }
  });

  await check('thumbnail index: saved in the background, flush() wins over an older background save', async () => {
    const c = A.cacheFor(lib), a = A.assets[0];
    c.patch(a, { thumb: 'thumbs/x.jpg', tv: 1 });
    assert.ok(c._t, 'no save scheduled');
    const p = c.flushLater();
    c.patch(a, { thumb: 'thumbs/y.jpg', tv: 2 });
    c.flush();                                  // written at once, newer than the background save on its way
    await p;
    const onDisk = JSON.parse(fs.readFileSync(c.file, 'utf8'));
    assert.strictEqual(onDisk.items[a.ck].thumb, 'thumbs/y.jpg');
    assert.ok(!fs.existsSync(c.file + '.bg.tmp'), 'temp file left behind');
    c.patch(a, { thumb: 'thumbs/z.jpg', tv: 3 });
    await c.flushLater();
    assert.strictEqual(JSON.parse(fs.readFileSync(c.file, 'utf8')).items[a.ck].thumb, 'thumbs/z.jpg');
    delete c.items[a.ck]; c.flush();
  });

  await check('visible cards: newest request first, scrolled-past ones go back', async () => {
    const Q = await mk();
    Q.settings.cachePath = path.join(base, 'thumbs-queue');   // an empty thumbnail folder: everything is still to make
    Q.ff = null;
    Q._pump = () => {};                          // nothing runs: only the order is looked at
    await Q.scanAll();
    Q.ff = { path: 'none', version: 'test' };
    const vids = Q.assets.filter(a => a.type === 'audio' || a.type === 'image' || a.type === 'sequence');
    assert.ok(vids.length >= 3, 'need 3 assets that want a thumbnail, have ' + vids.length);
    const [x, y, z] = vids;
    Q.queueAll();                                // all three wait in the background queue
    const total0 = Q.batch.total;
    Q.visible([x, y]);
    assert.strictEqual(Q._next().a.key, x.key, 'top left card first');
    Q.hi.push(Q.jobs.get('thumb|' + x.key));     // put it back for the next step
    Q.visible([z]);                              // scrolled on: x and y are not visible any more
    assert.deepStrictEqual(Q.hi.filter(j => j.state === 'queued').map(j => j.a.key), [z.key]);
    assert.strictEqual(Q.jobs.get('thumb|' + y.key).hi, false);
    assert.ok(Q.lo.indexOf(Q.jobs.get('thumb|' + y.key)) >= 0, 'y must still wait in the background queue');
    assert.strictEqual(Q.batch.total, total0, 'background jobs are not counted twice or dropped');
    // a card that was never queued in the background (folder set to "later") is dropped again when it scrolls away
    Q.jobs.clear(); Q.hi = []; Q.lo = []; Q.batch = { total: 0, done: 0, t0: Date.now() };
    Q.visible([x]);
    assert.strictEqual(Q.jobs.size, 1);
    Q.visible([]);
    assert.strictEqual(Q.jobs.size, 0);
    assert.strictEqual(Q.batch.total, 0);
    // asked for by hand (hover): stays, and comes before the visible ones
    Q.visible([y, z]);
    Q.prioritize(x);
    Q.visible([z]);
    assert.strictEqual(Q._next().a.key, x.key);
  });

  await check('a library folder that is suddenly empty keeps its thumbnails', async () => {
    const E = await mk();
    await E.scanAll();
    const c = E.cacheFor(lib), a = E.assets[0];
    c.patch(a, { thumb: 'thumbs/keep.jpg', tv: 1 });
    c.flush();
    const moved = lib + ' (away)';
    fs.renameSync(lib, moved);
    fs.mkdirSync(lib);                           // the folder is there, its content is not
    try {
      await E.scanAll();
      assert.strictEqual(E.assets.length, 0);
      assert.ok(c.items[a.ck] && c.items[a.ck].thumb === 'thumbs/keep.jpg', 'thumbnail entry was dropped');
      assert.strictEqual(E.roots[0].emptied, true);
    } finally { fs.rmdirSync(lib); fs.renameSync(moved, lib); }
    await E.scanAll();
    assert.ok(E.assets.length > 0 && !E.roots[0].emptied);
    assert.ok(c.items[a.ck], 'entry gone after the folder came back');
    // a file that is really deleted still loses its entry
    fs.unlinkSync(a.path);
    await E.scanAll();
    assert.ok(!c.items[a.ck], 'entry of a deleted file stayed');
  });

  await check('unreachable folder is read again when it is back', async () => {
    const R = await mk();
    const gone = path.join(base, 'Later');
    R.settings.roots = [lib, gone];
    await R.scanAll();
    assert.ok(R.roots.find(r => r.path === gone).error, 'missing folder should be an error');
    assert.ok(R._rT, 'no retry scheduled');
    touch(path.join(gone, 'a.wav'), 'w');
    R._retryLater(true);
    await sleep(600);
    const r = R.roots.find(x => x.path === gone);
    assert.ok(!r.error && r.assets.length === 1, 'folder was not picked up');
    assert.ok(!R._rT, 'nothing left to look for, but a retry is still waiting');
  });

  await check('a watcher that fails is set up again', async () => {
    const W = await mk();
    W.settings.watch = true;
    await W.scanAll();
    assert.strictEqual(W.watchers.length, 1, 'no watcher');
    const first = W.watchers[0];
    first.emit('error', new Error('EPERM: drive gone'));
    await sleep(3600);
    assert.strictEqual(W.watchers.length, 1);
    assert.notStrictEqual(W.watchers[0], first, 'the dead watcher was kept');
    assert.strictEqual(W._wFail.get(lib), 1);
    // it works: a new file is noticed
    let scans = 0;
    W.on('scan', () => scans++);
    touch(path.join(lib, 'sfx', 'new one.wav'), 'w');
    await sleep(2200);
    assert.ok(scans >= 1, 'the new watcher did not notice a change');
    assert.ok(W.assets.some(a => a.file === 'new one.wav'));
    // a watcher that fails again and again is given up until the next full scan
    for (let i = 0; i < 3; i++) { if (W.watchers[0]) W.watchers[0].emit('error', new Error('again')); await sleep(3600); }
    assert.strictEqual(W.watchers.length, 0, 'still watching a folder that keeps failing');
    await W.scanAll();
    assert.strictEqual(W.watchers.length, 1, 'a full scan should watch it again');
    W.watchers.forEach(w => w.close());
    clearTimeout(W._wT);
  });

  fs.rmSync(base, { recursive: true, force: true });
  console.log(failed ? failed + ' check(s) FAILED' : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('test crashed:', e); process.exit(2); });
