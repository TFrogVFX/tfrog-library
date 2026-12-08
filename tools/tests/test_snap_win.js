// Code that handles paths, with Windows path rules (it can't be run against a real Windows folder here):
// the saved scan, the saved lists and tags, a library folder with a new path.
// The saved scan:
// builds scan results the way scanRoot builds them (path.join on Windows paths), saves and restores them.
// usage: node tools/tests/test_snap_win.js   (from the repo folder; another core.js can be given as argument)
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '..', '..', 'tfrog.library', 'js', 'core.js'), 'utf8');
const a = src.indexOf("  const SNAP_FILE = 'scan.json';"), b = src.indexOf('  /* ---------- File operations ---------- */');
assert.ok(a > 0 && b > a, 'snapshot block not found');
const path = require('path').win32;
const normKey = p => path.resolve(p).replace(/\\/g, '/').toLowerCase();
const make = new Function('path', 'normKey', src.slice(a, b) + '\nreturn { snapOf, snapRestore };');
const { snapOf, snapRestore } = make(path, normKey);

function fakeScan(rootPath) {
  const mk = (node, o) => Object.assign(o, { root: rootPath, key: normKey(o.path), relp: path.relative(rootPath, o.path).replace(/\\/g, '/'), ck: 'ck' + o.file, cfg: node.cfg });
  const tree = { name: 'lib', rel: '', path: rootPath, children: [], assets: [], cfg: {}, own: null, total: 0 };
  const sub = { name: 'show ep.01', rel: 'show ep.01', path: path.join(rootPath, 'show ep.01'), children: [], assets: [], cfg: { blendMode: 'screen' }, own: { blendMode: 'screen' }, total: 0 };
  tree.children.push(sub);
  const clip = p => mk(sub, { name: 'clip..a', file: 'clip..a.mp4', ext: 'mp4', type: 'video', path: path.join(sub.path, 'clip..a.mp4'), dir: sub.path, folder: sub.rel, size: 5, mtime: 1733650000000.25, sig: '5-1', side: { thumb: path.join(sub.path, 'clip..a.jpg'), pair: true }, seq: null });
  sub.assets.push(clip());
  // an image sequence in the root, and a sequence folder moved up into the root (its frames lie in their own folder)
  tree.assets.push(mk(tree, { name: 'leak', file: 'leak_0001.png', ext: 'png', type: 'sequence', path: path.join(rootPath, 'leak_0001.png'), dir: rootPath, folder: '', size: 1, mtime: 2, sig: 's',
    side: null, seq: { start: 1, end: 9, count: 9, pad: 4, ext: 'png', prefix: 'leak_', mid: path.join(rootPath, 'leak_0005.png'), pattern: path.join(rootPath, 'leak_%04d.png') } }));
  const child = path.join(rootPath, 'shotA');
  const sf = mk(tree, { name: 'shotA', file: 'shotA_0001.exr', ext: 'exr', type: 'sequence', path: path.join(child, 'shotA_0001.exr'), dir: child, folder: '', size: 1, mtime: 2, sig: 's',
    side: { thumb: path.join(child, 'preview.png') }, seq: { start: 1, end: 5, count: 5, pad: 4, ext: 'exr', prefix: 'shotA_', mid: path.join(child, 'shotA_0003.exr'), pattern: path.join(child, 'shotA_%04d.exr') }, seqFolder: true, cfgOwn: true });
  sf.cfg = { fit: 'cover' };
  tree.assets.push(sf);
  const all = tree.assets.concat(sub.assets);
  sub.total = 1; tree.total = 3;
  return { path: rootPath, tree, assets: all, partial: [] };
}
const strip = x => JSON.parse(JSON.stringify(x));
let failed = 0;
for (const root of ['F:/Lib', 'F:\\Lib', 'F:\\Lib\\', 'F:\\', '\\\\nas\\share\\lib', '\\\\nas\\share\\']) {
  try {
    const r = fakeScan(root);
    const back = snapRestore(root, JSON.parse(JSON.stringify(snapOf(r))));
    assert.ok(back, 'rejected its own saved scan');
    const flat = t => [t.assets, ...t.children.map(c => c.assets)].reduce((x, y) => x.concat(y), []);
    assert.deepStrictEqual(strip(flat(back.tree)), strip(flat(r.tree)));
    assert.strictEqual(back.tree.children[0].path, r.tree.children[0].path);
    assert.strictEqual(back.tree.children[0].assets[0].cfg, back.tree.children[0].cfg);
    // paths that lead out of the library folder are refused
    const evil = JSON.parse(JSON.stringify(snapOf(r)));
    evil.tree.assets[1].dir = 'C:\\Windows';
    assert.strictEqual(snapRestore(root, evil), null, 'took a folder outside the library');
    const evil2 = JSON.parse(JSON.stringify(snapOf(r)));
    evil2.tree.children[0].name = '..\\..';
    assert.strictEqual(snapRestore(root, evil2), null, 'took a folder name with ..');
    const evil3 = JSON.parse(JSON.stringify(snapOf(r)));
    evil3.tree.assets[0].seq.mid = 'C:\\secret.png';
    assert.strictEqual(snapRestore(root, evil3), null, 'took a frame outside the library');
    console.log('ok   ' + root);
  } catch (e) { failed++; console.log('FAIL ' + root + ': ' + e.message); }
}

// ---- the saved lists and tags, and a library folder with a new path, with Windows path rules ----
const a2 = src.indexOf('  /* ---------- What the panel knows about clips, as it is saved ----------'), b2 = src.indexOf('  /* ---------- Library ---------- */');
assert.ok(a2 > 0 && b2 > a2, 'saved-keys block not found');
const K = new Function('path', 'normKey', src.slice(a2, b2) + '\nreturn { keyCodec, listsOut, listsIn, pathMapper };')(path, normKey);
const tryIt = (name, fn) => { try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message); } };
tryIt('keys of clips: inside a library folder, a folder inside another, a drive, a share', () => {
  const roots = ['F:\\Footage', 'F:\\Footage\\Inner', '\\\\nas\\share\\lib', 'D:\\'];
  const c = K.keyCodec(roots);
  const cases = [
    ['F:\\Footage\\Show\\Ep 01\\Clip.MP4', '0|show/ep 01/clip.mp4'],
    ['F:\\Footage\\Inner\\x.mp4', '1|x.mp4'],
    ['\\\\nas\\share\\lib\\a\\b.mov', '2|a/b.mov'],
    ['D:\\top.mp4', '3|top.mp4'],
    ['D:\\deep\\er\\clip.mov', '3|deep/er/clip.mov'],
    ['F:\\Footage2\\y.mp4', '*|f:/footage2/y.mp4'],
    ['E:\\other\\z.mp4', '*|e:/other/z.mp4']
  ];
  for (const [p, want] of cases) {
    assert.strictEqual(c.enc(normKey(p)), want, p);
    assert.strictEqual(c.dec(want), normKey(p), 'back: ' + want);
  }
  assert.strictEqual(c.dec('9|x.mp4'), null);
});
tryIt('the lists survive saving and reading', () => {
  const roots = ['F:\\Footage', 'D:\\'];
  const k = p => normKey(p);
  const st = {
    favorites: [k('F:\\Footage\\a\\1.mp4'), k('C:\\elsewhere\\2.mp4')], recent: [k('D:\\r.mov')],
    placed: { [k('F:\\Footage\\a\\1.mp4')]: { root: 'D:\\', rel: 'x/y' }, [k('D:\\r.mov')]: { root: 'F:\\Footage', rel: '' } },
    collections: [{ id: 'c1', name: 'A', keys: [k('F:\\Footage\\a\\1.mp4')], folders: ['F:\\Footage\na'], cfg: { blendMode: 'add' } }, { id: 'c2', name: 'B', parent: 'c1' }],
    packs: [{ id: 'p1', name: 'P', keys: [k('D:\\r.mov'), k('F:\\Footage\\a\\1.mp4')], base: 'F:\\Footage\\a' }]
  };
  const out = JSON.parse(JSON.stringify(K.listsOut(st, K.keyCodec(roots))));
  assert.deepStrictEqual(out.favorites, ['0|a/1.mp4', '*|c:/elsewhere/2.mp4']);
  assert.deepStrictEqual(out.placed, { '0|a/1.mp4': { root: 1, rel: 'x/y' }, '1|r.mov': { root: 0, rel: '' } });
  assert.deepStrictEqual(K.listsIn(out), st);
  assert.strictEqual(K.listsIn({ v: 1 }), null);
  // a clip whose library folder is no longer in the file's list is dropped, the rest stays
  out.favorites.push('5|gone.mp4');
  assert.deepStrictEqual(K.listsIn(out).favorites, st.favorites);
});
tryIt('a library folder with a new path: every way the old one is written down', () => {
  const m = K.pathMapper('F:\\Footage', 'G:\\Media\\Footage');
  const cases = [
    ['F:\\Footage', 'G:\\Media\\Footage'], ['F:\\Footage\\Show\\a.mp4', 'G:\\Media\\Footage\\Show\\a.mp4'],
    ['f:/footage/show/a.mp4', 'g:/media/footage/show/a.mp4'], ['f:/footage|a/b', 'g:/media/footage|a/b'], ['=f:/footage|a', '=g:/media/footage|a'],
    ['F:\\Footage\na/b', 'G:\\Media\\Footage\na/b'], ['F:\\Footage|a', 'G:\\Media\\Footage|a'],
    ['F:\\Footage2\\x.mp4', 'F:\\Footage2\\x.mp4'], ['f:/footage2|a', 'f:/footage2|a'], ['E:\\F:\\Footage', 'E:\\F:\\Footage'], ['screen', 'screen']
  ];
  for (const [from, want] of cases) assert.strictEqual(m.str(from), want, JSON.stringify(from));
  const deep = m.deep({ roots: ['F:\\Footage', 'D:\\'], rootOpts: { 'f:/footage': { scan: true }, 'd:': {} }, lastView: { kind: 'folder', rootPath: 'F:\\Footage', rel: 'a' }, n: 3, on: true, nil: null });
  assert.deepStrictEqual(deep, { roots: ['G:\\Media\\Footage', 'D:\\'], rootOpts: { 'g:/media/footage': { scan: true }, 'd:': {} }, lastView: { kind: 'folder', rootPath: 'G:\\Media\\Footage', rel: 'a' }, n: 3, on: true, nil: null });
  // a whole drive that got another letter, a folder saved with a backslash at its end
  const d = K.pathMapper('D:\\', 'E:\\');
  assert.strictEqual(d.str('D:\\clips\\a.mp4'), 'E:\\clips\\a.mp4');
  assert.strictEqual(d.str('d:/clips/a.mp4'), 'e:/clips/a.mp4');
  assert.strictEqual(d.str('d:|clips'), 'e:|clips');
  const t = K.pathMapper('F:\\Lib\\', 'G:\\Lib');
  assert.strictEqual(t.str('F:\\Lib\\sub\\a.mp4'), 'G:\\Lib\\sub\\a.mp4');
  assert.strictEqual(t.str('f:/lib/sub/a.mp4'), 'g:/lib/sub/a.mp4');
});
process.exit(failed ? 1 : 0);
