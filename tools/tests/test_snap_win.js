// The saved-scan code with Windows path rules (it can't be run against a real Windows folder here):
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
process.exit(failed ? 1 : 0);
