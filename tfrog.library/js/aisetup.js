/*  Library (tfrog) — aisetup.js: "Install AI" (the panel's own AI, independent of AMVerge) and the
    AI part of Settings › AI (environment, packages, every model: download / update / delete). */
(function () {
  'use strict';

  let A = null, L = null, Core = null;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round((n || 0) / 1e3)) + ' KB';
  const ago = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };

  // what can be put in when installing (TransNetV2 for scene cut comes with its package)
  const PICK = [
    ['siglip', 'AI search – SigLIP 2', '4.5 GB', true],
    ['depth:vits', 'Depth map – Small (fast)', '99 MB', true],
    ['depth:vitb', 'Depth map – Base', '390 MB', false],
    ['depth:vitl', 'Depth map – Large (best)', '1.3 GB', false],
    ['upscale:fallin_soft', 'Upscale – Fallin Soft', '6 MB', true],
    ['upscale:fallin_strong', 'Upscale – Fallin Strong', '6 MB', true],
    ['upscale:shufflecugan', 'Upscale – ShuffleCUGAN', '6 MB', true],
    ['vfi:gmfss', 'Slow motion – GMFSS Fortuna + RIFE 4.6', '100 MB', true]
  ];
  const STEPS = [['gpu', 'Graphics card'], ['uv', 'Installer (uv)'], ['python', 'Python 3.12'], ['torch', 'PyTorch for the graphics card (≈ 2.5 GB)'], ['packs', 'AI parts: search, upscale, depth map, scene cut'], ['ffprobe', 'ffprobe']];

  // the running install (survives closing the dialog)
  const INST = { running: false, steps: [], cur: '', line: '', bytes: 0, t0: 0, error: '', done: false, gpu: null };

  /* ================= Install dialog ================= */
  function installDialog() {
    if (INST.running) { progressDialog(); return; }
    const own = L.aiOwn(), env = L.aiEnv(true);
    const amv = env && env.source === 'amverge';
    const root = own ? own.root : L.aiRoot();
    const body =
      '<p>Installs everything the AI features need into <b>one folder</b> – Python, PyTorch for your graphics card and the AI parts for <b>AI search, Upscale, Depth map, Scene cut and Slow motion</b>. Independent of AMVerge and of any other Python on the PC. Nothing is changed outside that folder.</p>' +
      (amv ? '<p class="hint">AMVerge 2 is installed – the panel can already use its AI. Install this only to be independent of AMVerge (it is used instead of AMVerge’s afterwards).</p>' : '') +
      (own ? '<p class="hint ok">Already installed in this folder – running it again repairs it and adds the models you tick.</p>' : '') +
      '<div class="fr"><label>Graphics card</label><span id="aiGpu" class="hint">checking …</span></div>' +
      '<div class="fr"><label>Folder</label><input id="aiRoot" type="text" value="' + esc(root) + '"><button class="btn sm" id="aiRootPick">…</button></div>' +
      '<p class="hint" id="aiFree"></p>' +
      '<h3>Models</h3><div class="ai-pick">' + PICK.map(p => '<label class="schk"><input type="checkbox" data-m="' + p[0] + '"' + (p[3] ? ' checked' : '') + '><span>' + esc(p[1]) + ' <small class="hint">' + p[2] + '</small></span></label>').join('') +
      '<p class="hint">Scene cut (TransNetV2) comes with the AI parts. Models can be added or removed later in ⚙ › AI.</p></div>' +
      '<p class="hint">Total about <b id="aiTotal"></b> · takes 5–20 minutes depending on your internet.</p>';
    A.openModal('Install AI', body, [{ label: 'Cancel', value: null }, {
      label: 'Install', pri: true, value: md => ({ root: $('#aiRoot', md).value.trim() || L.aiDefaultRoot(), models: $$('[data-m]', md).filter(x => x.checked).map(x => x.dataset.m) })
    }], md => {
      md.querySelector('.dlg').classList.add('wide');
      const total = () => {
        const sz = { siglip: 4.5, 'depth:vits': 0.1, 'depth:vitb': 0.39, 'depth:vitl': 1.34, 'vfi:gmfss': 0.11 };
        let t = 3.3; // python + torch + packages
        $$('[data-m]', md).forEach(x => { if (x.checked) t += sz[x.dataset.m] || 0.006; });
        $('#aiTotal', md).textContent = t.toFixed(1) + ' GB';
        const free = L.freeSpace($('#aiRoot', md).value.trim() || L.aiDefaultRoot());
        const el = $('#aiFree', md);
        el.className = 'hint' + (free !== null && free < t * 1.15e9 ? ' bad' : '');
        el.textContent = free === null ? '' : 'Free on that drive: ' + gb(free) + (free < t * 1.15e9 ? ' – not enough' : '');
      };
      md.addEventListener('change', total);
      $('#aiRoot', md).addEventListener('input', total);
      $('#aiRootPick', md).addEventListener('click', async () => { const p = await A.pickFolder('Where should the AI go?'); if (p) { $('#aiRoot', md).value = Core.path.join(p, 'Library AI'); total(); } });
      total();
      L.detectGpu().then(g => {
        INST.gpu = g;
        const el = $('#aiGpu', md);
        if (!el) return;
        el.innerHTML = g.name ? esc(g.name) + ' · driver ' + esc(g.driver) + ' → PyTorch <b>' + esc(g.torch === 'cpu' ? 'CPU' : 'CUDA ' + g.torch.replace('cu', '').replace(/(\d+)(\d)$/, '$1.$2')) + '</b>' + (g.torch === 'cpu' ? ' <span class="bad">(driver too old – update it for GPU speed)</span>' : '')
          : '<span class="bad">No NVIDIA card found</span> – the AI then runs on the CPU (works, but slowly).';
      });
    }).then(res => { if (res) startInstall(res); });
  }
  async function startInstall(o) {
    Object.assign(INST, { running: true, steps: STEPS.map(s => ({ id: s[0], label: s[1], state: 'wait', detail: '' })).concat(o.models.map(m => ({ id: 'model:' + m, label: (PICK.find(p => p[0] === m) || [m, m])[1], state: 'wait', detail: '' }))), cur: '', line: '', bytes: 0, t0: Date.now(), error: '', done: false });
    progressDialog();
    const tick = setInterval(drawProgress, 1000);
    try {
      await L.aiInstall({ root: o.root, models: o.models, torch: INST.gpu ? INST.gpu.torch : undefined }, ev => {
        const st = INST.steps.find(x => x.id === ev.step);
        if (st) {
          if (ev.done) { st.state = 'done'; st.detail = ev.warn ? '⚠ ' + ev.warn : ''; }
          else { st.state = 'run'; INST.cur = ev.step; }
          if (ev.msg) st.detail = ev.msg;
          if (ev.pct !== undefined) st.pct = ev.pct;
          if (ev.gpu && ev.gpu.name) st.detail = ev.gpu.name + ' → ' + ev.gpu.torch;
        }
        if (ev.line) INST.line = ev.line;
        if (ev.bytes !== undefined) INST.bytes = ev.bytes;
        if (ev.step === 'done') INST.done = true;
        drawProgress();
      });
      L.settings.aiAllowDownload = true; // a model left out can still come later
      L.saveSettings();
      A.toast('AI installed – AI search, Upscale, Depth map and Scene cut use it now.');
    } catch (e) {
      INST.error = e.stopped ? 'Stopped. Run Install AI again to continue – what is done stays.' : e.message;
      const st = INST.steps.find(x => x.state === 'run');
      if (st) st.state = 'err';
    } finally {
      INST.running = false;
      clearInterval(tick);
      drawProgress();
      if (A.onAiChange) A.onAiChange();
    }
  }
  function progressHtml() {
    const icon = s => s === 'done' ? '<i class="ok">✓</i>' : s === 'run' ? '<i class="run">◐</i>' : s === 'err' ? '<i class="bad">✕</i>' : '<i>○</i>';
    return '<div class="ai-steps">' + INST.steps.map(s => '<div class="ai-st s-' + s.state + '">' + icon(s.state) + '<span>' + esc(s.label) +
      (s.detail ? '<small>' + esc(s.detail) + '</small>' : '') + (s.state === 'run' && s.pct !== undefined ? '<span class="tl-pg"><i style="width:' + s.pct + '%"></i></span>' : '') + '</span></div>').join('') + '</div>' +
      '<p class="hint mono ai-line">' + esc(INST.line || '') + '</p>' +
      '<p class="hint">' + (INST.running ? 'Running for ' + ago(Date.now() - INST.t0) + (INST.bytes ? ' · downloaded ' + gb(INST.bytes) : '') + ' – you can close this, it keeps going.' : '') + '</p>' +
      (INST.error ? '<p class="hint bad">' + esc(INST.error) + '</p>' : INST.done ? '<p class="hint ok">✓ Done in ' + ago(Date.now() - INST.t0) + '.</p>' : '');
  }
  function drawProgress() {
    const el = $('#aiProg');
    if (el) el.innerHTML = progressHtml();
    const b = $('#aiStopBtn');
    if (b) b.style.display = INST.running ? '' : 'none';
  }
  function progressDialog() {
    A.openModal('Install AI', '<div id="aiProg">' + progressHtml() + '</div>', [
      { label: 'Stop', id: 'aiStopBtn', click: () => { if (INST.running && window.confirm('Stop the install? What is done stays – Install AI continues from there.')) L.aiInstallStop(); } },
      { label: 'Close', pri: true, value: true }
    ], md => { md.querySelector('.dlg').classList.add('wide'); drawProgress(); });
  }

  /* ================= Settings › AI ================= */
  const MS = { list: null, check: null, outdated: null, busy: {}, err: '' };
  function envLine() {
    const own = L.aiOwn(), env = L.aiEnv(true);
    if (INST.running) return '<p class="hint">Install running … <button class="btn sm" data-ai="progress">Show</button></p>';
    if (!env) return '<p class="hint bad">No AI installed.</p><div class="row"><button class="btn sm pri" data-ai="install">Install AI …</button></div>';
    let h = '';
    if (env.source === 'own') {
      const i = own && own.info || {};
      h += '<p class="hint">Own AI <span class="ok">✓ installed</span>' + (i.date ? ' ' + esc(String(i.date).slice(0, 10)) : '') + (i.gpu ? ' · ' + esc(i.gpu) : '') + (i.torch ? ' · PyTorch ' + esc(i.torch) : '') + '<br><span class="mono">' + esc(own ? own.root : env.python) + '</span></p>';
    } else if (env.source === 'amverge') {
      h += '<p class="hint">Using <b>AMVerge 2’s AI</b> (its Python and models – AMVerge keeps its packages up to date).<br><span class="mono">' + esc(env.python) + '</span></p>';
    } else h += '<p class="hint">Using your own Python: <span class="mono">' + esc(env.python) + '</span></p>';
    const vers = MS.list && MS.list.versions ? Object.keys(MS.list.versions).map(k => k + ' ' + MS.list.versions[k]).join(' · ') : '';
    if (vers) h += '<p class="hint mono">' + esc(vers) + '</p>';
    // amverge changes often: say when this Python has another one than the panel was tested with
    const amv = MS.list && MS.list.versions && MS.list.versions.amverge, pin = Core.AMVERGE_PIN;
    if (amv && pin && amv !== pin) h += '<p class="hint warn">amverge ' + esc(amv) + ' – the panel is tested with ' + esc(pin) + '. ' +
      (env.source === 'own' ? '“Update packages” sets it to ' + esc(pin) + '.' : env.source === 'amverge' ? 'AMVerge 2 updates its own. If a tool stops working, install the own AI – it stays on ' + esc(pin) + '.' : 'If a tool stops working: pip install amverge==' + esc(pin)) + '</p>';
    if (MS.outdated && MS.outdated.length) h += '<p class="hint warn">Newer: ' + MS.outdated.map(x => esc(x.name + ' ' + x.version + ' → ' + x.latest)).join(' · ') + '</p>';
    else if (MS.outdated) h += '<p class="hint ok">✓ Packages are up to date.</p>';
    h += '<div class="row">' +
      '<button class="btn sm" data-ai="check"' + (MS.busy.check ? ' disabled' : '') + '>' + (MS.busy.check ? 'Checking …' : 'Check for updates') + '</button>' +
      (own ? '<button class="btn sm" data-ai="update"' + (MS.busy.update ? ' disabled' : '') + '>' + (MS.busy.update ? 'Updating …' : 'Update packages') + '</button><button class="btn sm" data-ai="open">Open folder</button><button class="btn sm" data-ai="remove">Remove …</button>'
        : '<button class="btn sm" data-ai="install">Install own AI …</button>') + '</div>';
    if (own && env.source === 'own' && L.aiEnv(true) && amvAvailable()) h += schkPrefer();
    return h;
  }
  function amvAvailable() { try { return !!Core.findAiEnv(Object.assign({}, L.settings, { aiPython: '', aiRoot: '/nonexistent' })); } catch (e) { return false; } }
  function schkPrefer() {
    return '<label class="schk"><input type="checkbox" id="aiPreferAmv"' + (L.settings.aiPrefer === 'amverge' ? ' checked' : '') + '><span>Use AMVerge’s AI instead of the own one</span></label>';
  }
  function modelsHtml() {
    if (MS.err) return '<p class="hint bad">' + esc(MS.err) + '</p>';
    if (!MS.list) return '<p class="hint">' + (L.aiEnv(true) ? 'Reading the models …' : '') + '</p>';
    const groups = {};
    MS.list.models.forEach(m => { (groups[m.group] = groups[m.group] || []).push(m); });
    return '<div class="ai-models">' + Object.keys(groups).map(g => '<div class="ai-g"><b>' + esc(g) + '</b>' + groups[g].map(m => {
      const chk = MS.check && MS.check[m.id];
      const busy = MS.busy[m.id];
      const size = m.installed && m.disk ? gb(m.disk) : m.size ? '≈ ' + gb(m.size) : '';
      let st = m.installed ? (chk && chk.update ? '<span class="warn">⬆ update</span>' : '<span class="ok">✓</span>') : m.missing ? '<span class="bad">needs ' + esc(m.missing) + '</span>' : m.elsewhere ? '<span class="hint" title="' + esc(m.elsewhere) + '">AMVerge has it</span>' : '<span class="hint">not downloaded</span>';
      if (busy) st = '<span class="tl-pg"><i style="width:' + (busy.pct || 0) + '%"></i></span><small>' + esc(busy.msg || '…') + '</small>';
      const btn = busy ? '' : m.bundled ? '' : m.missing ? '' : m.installed
        ? (chk && chk.update ? '<button class="btn sm" data-dl="' + m.id + '" data-force="1">Update</button>' : '<button class="btn sm" data-dl="' + m.id + '" data-force="1" title="Download it again">Re-download</button>') + '<button class="btn x" data-del="' + m.id + '" title="Delete">×</button>'
        : m.elsewhere ? '<button class="btn sm" data-dl="' + m.id + '" title="Copies AMVerge’s file – no download">Copy from AMVerge</button>' : '<button class="btn sm" data-dl="' + m.id + '">Download</button>';
      return '<div class="ai-m" title="' + esc(m.note || '') + '"><span class="ai-mn">' + esc(m.name) + '</span><span class="hint">' + size + '</span><span class="ai-ms">' + st + '</span><span class="ai-mb">' + btn + '</span></div>';
    }).join('') + '</div>').join('') + '</div>';
  }
  let box = null;
  function draw() {
    if (!box || !document.body.contains(box)) return;
    box.innerHTML = '<div class="ai-env">' + envLine() + '</div>' + modelsHtml();
  }
  async function loadList() {
    MS.err = '';
    if (!L.aiEnv(true)) { MS.list = null; draw(); return; }
    try { MS.list = await L.aiModelCmd('list'); } catch (e) { MS.list = null; MS.err = 'Could not read the models: ' + e.message; }
    draw();
  }
  function renderInto(el) {
    box = el;
    draw();
    if (!el._bound) {
      el._bound = true;
      el.addEventListener('click', onClick);
      el.addEventListener('change', e => { if (e.target.id === 'aiPreferAmv') { L.settings.aiPrefer = e.target.checked ? 'amverge' : ''; L.saveSettings(); L.aiStop(); if (A.onAiChange) A.onAiChange(); loadList(); } });
    }
    loadList();
  }
  // the tools window reads the model list again (✓ in its model menus)
  function toolsStale() { const T = window.TFTools && window.TFTools._T; if (T) { T.models = null; T.modelsP = null; } }
  async function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.ai;
    if (a === 'install') { installDialog(); return; }
    if (a === 'progress') { progressDialog(); return; }
    if (a === 'open') { const o = L.aiOwn(); if (o) L.openFolder(o.root); return; }
    if (a === 'check') {
      MS.busy.check = true; draw();
      try {
        const [c, o] = await Promise.all([L.aiModelCmd('check').catch(err => ({ models: {}, error: err.message })), L.aiOutdated().catch(() => null)]);
        MS.check = c.models; MS.outdated = o;
        const n = Object.keys(c.models).filter(k => c.models[k].update).length + (o ? o.length : 0);
        A.toast(n ? n + (n === 1 ? ' update' : ' updates') + ' available' : 'Everything is up to date');
      } finally { MS.busy.check = false; draw(); }
      return;
    }
    if (a === 'update') {
      MS.busy.update = true; draw();
      try { await L.aiUpdatePackages(ev => { if (ev.line) { MS.busy.update = true; } }); MS.outdated = []; A.toast('AI packages updated'); }
      catch (err) { A.toast('Update failed: ' + err.message, true); }
      finally { MS.busy.update = false; loadList(); }
      return;
    }
    if (a === 'remove') {
      const own = L.aiOwn();
      if (!own || !window.confirm('Delete the own AI with all its models?\n' + own.root + '\n\n' + (amvAvailable() ? 'The panel then uses AMVerge’s AI again.' : 'AI search and the AI tools stop working until you install it again.'))) return;
      try { await L.aiUninstall(); A.toast('AI removed'); } catch (err) { A.toast('Could not remove it: ' + err.message, true); }
      MS.list = null; MS.check = null; MS.outdated = null;
      if (A.onAiChange) A.onAiChange();
      return;
    }
    const dl = b.dataset.dl, del = b.dataset.del;
    if (dl) {
      MS.busy[dl] = { pct: 0, msg: 'Starting …' }; draw();
      try {
        await L.aiModelCmd('download', dl, { force: !!b.dataset.force, onEv: ev => { MS.busy[dl] = ev; draw(); } });
        if (MS.check) delete MS.check[dl];
        A.toast('Model ready');
      } catch (err) { A.toast('Download failed: ' + err.message, true); }
      delete MS.busy[dl];
      toolsStale();
      loadList();
      return;
    }
    if (del) {
      try { await L.aiModelCmd('delete', del); } catch (err) { A.toast(err.message, true); }
      toolsStale();
      loadList();
    }
  }

  window.TFAI = {
    init(api) { A = api; L = api.L; Core = api.Core; },
    installDialog, renderInto,
    installing: () => INST.running,
    _INST: INST, _MS: MS
  };
})();
