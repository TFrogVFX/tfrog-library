/*  Library (tfrog) — boot.js
    Loaded first and on its own (it needs none of the panel's other scripts): when the panel does not start – a
    damaged file, a script error at the start – it says what happened and can install the newest release again,
    file by file with its checksum, like the updater does. Without it a broken start is an empty grey panel. */
(function () {
  'use strict';
  var REPO = 'TFrogVFX/tfrog-library';
  var HOSTS = { api: 'https://api.github.com/repos/', raw: 'https://raw.githubusercontent.com/' };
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
        var mod = /^http:/.test(url) ? req('http') : req('https');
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
        // without GitHub's API: the version on the main branch names the release
        return get(hosts.raw + repo + '/main/version.json?t=' + Date.now()).then(function (b) {
          var v = JSON.parse(String(b)).version;
          if (!/^\d+\.\d+\.\d+$/.test(String(v))) throw new Error('version.json on GitHub is invalid');
          return 'v' + v;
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
      info = JSON.parse(String(b));
      if (!info || !info.version || !Array.isArray(info.files) || !info.files.length) throw new Error('version.json on GitHub is invalid');
      files = info.files.map(function (f) {
        var rel = String(f.path || '').replace(/\\/g, '/');
        if (!rel || rel.split('/').indexOf('..') >= 0 || rel[0] === '/' || /^[a-z]:/i.test(rel)) throw new Error('Bad path in version.json: ' + rel);
        return { rel: rel, sha256: f.sha256 };
      });
      var i = 0;
      function next() {
        if (i >= files.length) return null;
        var f = files[i];
        return get(base + 'tfrog.library/' + f.rel.split('/').map(encodeURIComponent).join('/')).then(function (buf) {
          if (f.sha256 && crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new Error('Checksum mismatch: ' + f.rel);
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
    if (alive && !errors.length) {
      var b3 = el('button', btn, 'Keep waiting');
      b3.onclick = function () { shown = false; box.parentNode.removeChild(box); setTimeout(function () { if (!started) show(); }, 60000); };
      row.appendChild(b3);
    }
    box.appendChild(row);
    box.appendChild(state);
    box.appendChild(el('div', 'margin-top:14px;color:#888', (req
      ? 'Installing again loads the newest release from GitHub and checks every file. Your library folders, tags and settings are not touched. '
      : 'Node.js is not enabled in this panel, so it can\'t repair itself. ') +
      'From outside After Effects, Update-Library.bat does the same: github.com/' + REPO + '/releases/latest'));
    document.body.appendChild(box);
  }

  window.TF_BOOT = {
    // app.js: its scripts were read and run · the panel is up
    alive: function () { alive = true; },
    started: function () { started = true; var b = document.getElementById('bootFail'); if (b && !busy) { b.parentNode.removeChild(b); shown = false; } },
    install: install
  };
  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () { if (!alive) show(); }, 6000);       // the scripts never ran
    setTimeout(function () { if (!started) show(); }, 60000);    // they ran, but the panel never came up
  });
})();
