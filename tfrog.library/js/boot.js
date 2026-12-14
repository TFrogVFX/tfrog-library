/*  Library (tfrog) — boot.js
    Loaded first and on its own (it needs none of the panel's other scripts): when the panel does not start – a
    damaged file, a script error at the start – it says what happened and can install the newest release again,
    file by file with its checksum, like the updater does. Without it a broken start is an empty grey panel. */
(function () {
  'use strict';
  var REPO = 'TFrogVFX/tfrog-library';
  var HOSTS = { api: 'https://api.github.com/repos/', raw: 'https://raw.githubusercontent.com/' };
  // the public keys the list of an update (version.json) has to be signed with – the same list as UPDATE_KEYS in
  // core.js (tools/release.py keeps them the same). None: not signed yet – the files are checked by their checksums.
  var UPDATE_KEYS = [];
  function signedBy(crypto, buf, sig, keys) {
    var sg = Buffer.from(String(sig || '').replace(/\s+/g, ''), 'base64'), i, pem;
    if (!sg.length) return false;
    for (i = 0; i < keys.length; i++) {
      pem = '-----BEGIN PUBLIC KEY-----\n' + String(keys[i]).replace(/\s+/g, '').replace(/(.{64})/g, '$1\n').replace(/\n$/, '') + '\n-----END PUBLIC KEY-----\n';
      try { if (crypto.createVerify('RSA-SHA256').update(buf).verify(pem, sg)) return true; } catch (e) { /* not this key */ }
    }
    return false;
  }
  var errors = [], alive = false, started = false, shown = false, busy = false;

  function note(msg) { if (!started && msg && errors.indexOf(msg) < 0 && errors.length < 6) errors.push(String(msg).slice(0, 300)); }
  window.addEventListener('error', function (e) {
    if (started) return;
    var f = e && e.filename ? ' (' + String(e.filename).split('/').pop() + (e.lineno ? ':' + e.lineno : '') + ')' : '';
    note(((e && e.message) || 'Script error') + f);
    // a script that can't be read at all (syntax error, cut-off file): nothing more will come
    setTimeout(function () { if (!alive) show(); }, 1500);
  });
  window.addEventListener('unhandledrejection', function (e) {
    if (started) return;
    var r = e && e.reason;
    note((r && (r.message || r)) || 'Error at start');
    setTimeout(show, 300);
  });

  function nodeRequire() { return window.cep_node && window.cep_node.require ? window.cep_node.require : null; }
  function extDir() {
    var p = decodeURIComponent(location.pathname || '').replace(/\/[^\/]*$/, '');
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    return p;
  }

  /* ---- the newest release, straight from GitHub ----
     o: { require, dir: the panel's folder, repo, hosts: { api, raw }, onStep(done, total, name) }
     -> Promise({ version, files }) – every file is downloaded and checked first, then they are put in place */
  function install(o) {
    var req = o.require, fs = req('fs'), path = req('path'), os = req('os'), crypto = req('crypto');
    var hosts = o.hosts || HOSTS, repo = o.repo || REPO;
    function get(url, hops) {
      return new Promise(function (resolve, reject) {
        // only https – also where a redirect leads (plain http only to this computer itself: the tests' server)
        var mod = /^https:/i.test(url) ? req('https') : /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:\/]/i.test(url) ? req('http') : null;
        if (!mod) { reject(new Error('Not loaded: only https is allowed')); return; }
        var rq = mod.get(url, { headers: { 'User-Agent': 'tfrog-library', 'Cache-Control': 'no-cache' } }, function (res) {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
            res.resume();
            resolve(get(new (req('url').URL)(res.headers.location, url).toString(), (hops || 0) + 1));
            return;
          }
          if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
          var chunks = [], want = parseInt(res.headers['content-length'], 10) || 0;
          res.on('data', function (c) { chunks.push(c); });
          res.on('aborted', function () { reject(new Error('Download interrupted')); });
          res.on('error', reject);
          res.on('end', function () {
            var b = Buffer.concat(chunks);
            if (want && b.length !== want) reject(new Error('Download incomplete')); else resolve(b);
          });
        });
        rq.on('error', reject);
        rq.setTimeout(30000, function () { rq.destroy(new Error('Timeout')); });
      });
    }
    function latestTag() {
      return get(hosts.api + repo + '/releases/latest').then(function (b) {
        var t = JSON.parse(String(b)).tag_name;
        if (!/^v\d+\.\d+\.\d+$/.test(String(t))) throw new Error('no release');
        return t;
      }).catch(function () {
        // without GitHub's API: the version on the main branch names the release – tagged with the shown number
        // (v1.2.0), the releases made before that with the number inside (v2.2.0)
        return get(hosts.raw + repo + '/main/version.json?t=' + Date.now()).then(function (b) {
          var j = JSON.parse(String(b)), v = j.version, sh = String(j.shown || '');
          if (!/^\d+\.\d+\.\d+$/.test(String(v))) throw new Error('version.json on GitHub is invalid');
          if (!/^\d+\.\d+\.\d+$/.test(sh) || sh === String(v)) return 'v' + v;
          return get(hosts.raw + repo + '/v' + sh + '/version.json').then(function (t) {
            return String(JSON.parse(String(t)).version) === String(v) ? 'v' + sh : 'v' + v;
          }, function () { return 'v' + v; });
        });
      });
    }
    var dir = path.resolve(o.dir), stage = path.join(os.tmpdir(), 'aelib-boot-' + Date.now());
    function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
    // a git checkout or a linked folder is the developer's: never written over
    try {
      if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(path.dirname(dir), '.git')) ||
          path.resolve(fs.realpathSync(dir)).toLowerCase() !== dir.toLowerCase()) {
        return Promise.reject(new Error('This panel runs from a git checkout or a linked folder – update it with "git pull".'));
      }
    } catch (e) { return Promise.reject(new Error('The panel\'s folder can\'t be read: ' + e.message)); }
    var base, info, files;
    return latestTag().then(function (tag) {
      base = hosts.raw + repo + '/' + tag + '/';
      return get(base + 'version.json');
    }).then(function (b) {
      // signed by the maker of the panel, exactly as it came? (o.keys: for the tests)
      var keys = o.keys || UPDATE_KEYS;
      if (!keys.length) return b;
      return get(base + 'version.json.sig').then(function (sig) { return sig; }, function () { return null; }).then(function (sig) {
        if (!sig || !signedBy(crypto, b, String(sig), keys)) throw new Error('The release on GitHub is not signed by the maker of the panel – nothing was installed');
        return b;
      });
    }).then(function (b) {
      info = JSON.parse(String(b));
      if (!info || !info.version || !Array.isArray(info.files) || !info.files.length) throw new Error('version.json on GitHub is invalid');
      files = info.files.map(function (f) {
        var rel = String(f.path || '').replace(/\\/g, '/');
        if (!rel || rel.split('/').indexOf('..') >= 0 || rel[0] === '/' || /^[a-z]:/i.test(rel)) throw new Error('Bad path in version.json: ' + rel);
        // every file is checked against its checksum – a list without one is not installed
        if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) throw new Error('version.json has no checksum for ' + rel);
        return { rel: rel, sha256: f.sha256 };
      });
      var i = 0;
      function next() {
        if (i >= files.length) return null;
        var f = files[i];
        return get(base + 'tfrog.library/' + f.rel.split('/').map(encodeURIComponent).join('/')).then(function (buf) {
          if (crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new Error('Checksum mismatch: ' + f.rel);
          var out = path.join.apply(path, [stage].concat(f.rel.split('/')));
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, buf);
          i++;
          if (o.onStep) o.onStep(i, files.length, f.rel);
          return next();
        });
      }
      return next();
    }).then(function () {
      if (!fs.existsSync(path.join(stage, 'CSXS', 'manifest.xml'))) throw new Error('The release is missing CSXS/manifest.xml');
      files.forEach(function (f) {
        var out = path.join.apply(path, [dir].concat(f.rel.split('/')));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.copyFileSync(path.join.apply(path, [stage].concat(f.rel.split('/'))), out);
      });
      rmrf(stage);
      // the number people see (1.0.0 = 1.19.0 inside)
      return { version: String(info.shown || info.version), files: files.length };
    }, function (e) { rmrf(stage); throw e; });
  }

  /* ---- the version before ----
     An update keeps the panel as it was in "<panel>/.previous" (core.js: installUpdate). goBack puts those files back –
     also when the new version doesn't start – and notes the version it left in ".skip-update", so the updater
     doesn't install that one again by itself (Settings › System › Updates still offers it).
     o: { require, dir } · previous(o) -> { version, shown, dev, at, files } or null · goBack(o) -> Promise({ version, restart }) */
  var PREV = '.previous', SKIP = '.skip-update';
  function previous(o) {
    try {
      var j = JSON.parse(String(o.require('fs').readFileSync(o.require('path').join(o.dir, PREV, 'previous.json'), 'utf8')));
      return j && j.version && Array.isArray(j.files) && j.files.length ? j : null;
    } catch (e) { return null; }
  }
  function goBack(o) {
    var req = o.require, fs = req('fs'), path = req('path');
    return new Promise(function (resolve) {
      var dir = path.resolve(o.dir), prev = path.join(dir, PREV), info = previous(o);
      if (!info) throw new Error('There is no version before on this computer.');
      if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(path.dirname(dir), '.git')) || path.resolve(fs.realpathSync(dir)).toLowerCase() !== dir.toLowerCase()) {
        throw new Error('This panel runs from a git checkout or a linked folder – go back with git.');
      }
      var at = function (root, rel) { return path.join.apply(path, [root].concat(rel.split('/'))); };
      var text = function (p) { try { return String(fs.readFileSync(p, 'utf8')); } catch (e) { return ''; } };
      var plain = function (m) { return m.replace(/ExtensionBundleVersion="[^"]*"/, '').replace(/(<Extension\s+Id="[^"]*"\s+Version=)"[^"]*"/, '$1""'); };
      // all of the version before has to be there before anything is touched
      var keep = {};
      info.files.forEach(function (rel) {
        rel = String(rel);
        if (!rel || rel.split('/').indexOf('..') >= 0 || rel[0] === '/' || /^[a-z]:/i.test(rel)) throw new Error('Bad path in the copy of the version before: ' + rel);
        if (!fs.existsSync(at(prev, rel))) throw new Error('The copy of the version before is incomplete (' + rel + ' is missing).');
        keep[rel.toLowerCase()] = true;
      });
      if (!keep['csxs/manifest.xml']) throw new Error('The copy of the version before is incomplete (no manifest).');
      var nowM = text(path.join(dir, 'CSXS', 'manifest.xml')), left = /ExtensionBundleVersion="([^"]+)"/.exec(nowM);
      // files only the newer version has: they go
      (function walk(d, rel) {
        fs.readdirSync(d).forEach(function (n) {
          var r = rel ? rel + '/' + n : n, p = path.join(d, n);
          if (r === PREV || r === PREV + '.part' || r === '.debug') return;
          if (fs.statSync(p).isDirectory()) walk(p, r);
          else if (!keep[r.toLowerCase()]) { try { fs.unlinkSync(p); } catch (e) { /* in use: it stays */ } }
        });
      })(dir, '');
      info.files.forEach(function (rel) {
        var out = at(dir, rel);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.copyFileSync(at(prev, rel), out);
      });
      if (left) { try { fs.writeFileSync(path.join(dir, SKIP), JSON.stringify({ version: left[1], at: Date.now(), back: String(info.devSha || '') })); } catch (e) { /* ignore */ } }
      try { fs.rmSync(prev, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      resolve({ version: String(info.shown || info.version), restart: plain(nowM) !== plain(text(path.join(dir, 'CSXS', 'manifest.xml'))) });
    });
  }

  /* ---- what the user sees ---- */
  function el(tag, css, text) { var x = document.createElement(tag); if (css) x.style.cssText = css; if (text !== undefined) x.textContent = text; return x; }
  function show() {
    if (shown || started || !document.body) return;
    shown = true;
    var req = nodeRequire();
    var box = el('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;background:#232323;color:#ddd;font:12px/1.5 "Segoe UI",system-ui,sans-serif;padding:18px;overflow:auto;-webkit-user-select:text;user-select:text');
    box.id = 'bootFail';
    box.appendChild(el('div', 'font-size:14px;font-weight:600;margin-bottom:6px', 'Library did not start'));
    box.appendChild(el('div', 'color:#aaa;margin-bottom:10px', errors.length
      ? 'A script of the panel stopped with an error:'
      : (alive ? 'The panel is taking very long to start.' : 'The panel\'s scripts were not loaded – a file may be damaged or missing.')));
    errors.forEach(function (m) { box.appendChild(el('div', 'font-family:Consolas,monospace;font-size:11px;color:#e88;margin:2px 0;word-break:break-word', m)); });
    var row = el('div', 'margin-top:14px;display:flex;gap:8px;flex-wrap:wrap');
    var btn = 'font:inherit;color:#eee;background:#3a3a3a;border:1px solid #555;border-radius:4px;padding:5px 12px;cursor:pointer';
    var b1 = el('button', btn, 'Try again');
    b1.onclick = function () { location.reload(); };
    row.appendChild(b1);
    var state = el('div', 'margin-top:10px;color:#aaa');
    if (req) {
      var b2 = el('button', btn + ';background:#2d6cdf;border-color:#2d6cdf', 'Install the newest version again');
      b2.onclick = function () {
        if (busy) return;
        busy = true;
        b2.disabled = true;
        state.style.color = '#aaa';
        state.textContent = 'Asking GitHub …';
        install({ require: req, dir: extDir(), onStep: function (i, n, name) { state.textContent = 'Loading ' + i + ' of ' + n + ' – ' + name; } }).then(function (r) {
          state.textContent = 'Version ' + r.version + ' is installed – starting …';
          setTimeout(function () { location.reload(); }, 800);
        }, function (e) {
          busy = false;
          b2.disabled = false;
          state.style.color = '#e88';
          state.textContent = 'That did not work: ' + ((e && e.message) || e);
        });
      };
      row.appendChild(b2);
    }
    // the version before the last update is still on this computer: one click puts it back
    var pv = req ? previous({ require: req, dir: extDir() }) : null;
    if (pv) {
      var b4 = el('button', btn, 'Go back to version ' + (pv.shown || pv.version) + (pv.dev ? ' (dev ' + pv.dev + ')' : ''));
      b4.onclick = function () {
        if (busy) return;
        busy = true;
        b4.disabled = true;
        state.style.color = '#aaa';
        state.textContent = 'Putting the version before back …';
        goBack({ require: req, dir: extDir() }).then(function (r) {
          state.textContent = 'Version ' + r.version + ' is back' + (r.restart ? ' – restart After Effects to use it.' : ' – starting …');
          if (!r.restart) setTimeout(function () { location.reload(); }, 800);
        }, function (e) {
          busy = false;
          b4.disabled = false;
          state.style.color = '#e88';
          state.textContent = 'That did not work: ' + ((e && e.message) || e);
        });
      };
      row.appendChild(b4);
    }
    if (alive && !errors.length) {
      var b3 = el('button', btn, 'Keep waiting');
      b3.onclick = function () { shown = false; box.parentNode.removeChild(box); setTimeout(function () { if (!started) show(); }, 60000); };
      row.appendChild(b3);
    }
    box.appendChild(row);
    box.appendChild(state);
    box.appendChild(el('div', 'margin-top:14px;color:#888', (req
      ? 'Installing again loads the newest release from GitHub and checks every file. ' + (pv ? 'Going back puts the version from before the last update in place again – it is not updated by itself to the version you left. ' : '') + 'Your library folders, tags and settings are not touched. '
      : 'Node.js is not enabled in this panel, so it can\'t repair itself. ') +
      'From outside After Effects, Update-Library.bat does the same: github.com/' + REPO + '/releases/latest'));
    document.body.appendChild(box);
  }

  window.TF_BOOT = {
    // app.js: its scripts were read and run · the panel is up
    alive: function () { alive = true; },
    started: function () { started = true; var b = document.getElementById('bootFail'); if (b && !busy) { b.parentNode.removeChild(b); shown = false; } },
    install: install,
    previous: previous,
    goBack: goBack
  };
  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () { if (!alive) show(); }, 6000);       // the scripts never ran
    setTimeout(function () { if (!started) show(); }, 60000);    // they ran, but the panel never came up
  });
})();
