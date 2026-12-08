/*  Library (tfrog) — tools.js: Upscale and Depth map (AMVerge's AI tools), Scene cut, Slow motion (AI frame
    interpolation for anime) and Sound in space.
    Opened from the header (Tools) or by right-clicking assets. Sources: library assets, files dropped
    from Explorer, or the selected layers of the active comp in After Effects. */
(function () {
  'use strict';

  let A = null, L = null, Core = null;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VIDEO_EXT = /\.(mp4|mov|mkv|webm|avi|m4v|mxf|wmv|flv|mpe?g|ts|m2ts|mts)$/i;
  const IMG_EXT = /\.(png|jpe?g|tiff?|bmp|webp|exr|tga|dpx|gif)$/i;
  const AUDIO_EXT = /\.(wav|mp3|m4a|aac|flac|ogg|oga|opus|aif|aiff|wma)$/i;

  const UP_MODELS = [['fallin_soft', 'Fallin Soft – cleanest'], ['fallin_strong', 'Fallin Strong – sharper'], ['shufflecugan', 'ShuffleCUGAN – general purpose']];
  const SCALES = [['2', '2×'], ['4', '4×']];
  const QUALITY = [['archival', 'Archival'], ['high', 'High'], ['balanced', 'Balanced'], ['fast', 'Fast']];
  const FIT = [['', 'No limit'], ['1920x1080', 'Max 1920×1080'], ['2560x1440', 'Max 2560×1440'], ['3840x2160', 'Max 3840×2160']];
  const DEPTH_MODELS = [['vits', 'Small – fastest'], ['vitb', 'Base'], ['vitl', 'Large – best']];
  const LOOKS = [['gray', 'Grayscale'], ['color', 'Colors']];
  const CMAPS = [['inferno', 'Inferno'], ['turbo', 'Turbo'], ['viridis', 'Viridis'], ['plasma', 'Plasma'], ['magma', 'Magma'], ['jet', 'Jet'], ['bone', 'Bone'], ['ocean', 'Ocean']];
  const DETAIL = [['518', 'Normal'], ['770', 'High'], ['1022', 'Very high (slow)']];
  const WHERE = [['sub', 'Subfolder next to the file'], ['next', 'Next to the file'], ['custom', 'Choose a folder …']];
  const AE_DO = {
    upscale: [['replace', 'Replace the layer (layers from AE)'], ['add', 'Add to the comp'], ['import', 'Import into the project'], ['none', 'Nothing']],
    depth: [['add', 'Add above the layer'], ['import', 'Import into the project'], ['none', 'Nothing']],
    sound: [['add', 'Add to the comp (original muted)'], ['import', 'Import into the project'], ['none', 'Nothing']],
    slowmo: [['replace', 'Replace the layer (layers from AE)'], ['add', 'Add above the layer'], ['import', 'Import into the project'], ['none', 'Nothing']]
  };
  const ICON = {
    up: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 6V2h4M14 10v4h-4M2 2l5 5M14 14l-5-5"/></svg>',
    depth: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 1.8 14.2 5 8 8.2 1.8 5z"/><path d="M1.8 8 8 11.2 14.2 8M1.8 11 8 14.2 14.2 11"/></svg>',
    snd: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="1.6"/><path d="M5.2 5.2a4 4 0 0 0 0 5.6M10.8 5.2a4 4 0 0 1 0 5.6M3.1 3.1a7 7 0 0 0 0 9.8M12.9 3.1a7 7 0 0 1 0 9.8"/></svg>',
    cut: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><path d="M5.5 10.6 12 2M10.5 10.6 4 2"/></svg>',
    slow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="11.5" cy="8" r="3"/><circle cx="6" cy="8" r="2.2" opacity=".6"/><circle cx="2.2" cy="8" r="1.4" opacity=".35"/></svg>'
  };
  // slow motion (AI frame interpolation for anime)
  const SM_MODEL = [['gmfss', 'Best for anime – GMFSS Fortuna'], ['rife', 'Fast – RIFE 4.6']];
  const SM_MODE = [['slow', 'Slow motion'], ['fps', 'Smoother – more frames per second']];
  const SM_FACTOR = [['2', '2× slower'], ['4', '4× slower'], ['8', '8× slower']];
  const SM_FPS = [['30', '30 fps'], ['48', '48 fps'], ['50', '50 fps'], ['60', '60 fps'], ['120', '120 fps']];
  const SM_DUP = [['3', 'Skip them (anime)'], ['6', 'Skip them – grainy video'], ['0', 'Off – every frame is new']];
  const SM_CODEC = [['prores', 'ProRes 422 HQ (.mov)'], ['h264', 'H.264 (.mp4)']];
  const SM_SCALE = [['1', 'Full'], ['0.5', 'Lower – 4K or little GPU memory']];
  const SM_TEST = 2;  // seconds the test renders
  // scene cut
  const SC_METHOD = [['ai', 'AI – TransNetV2 (like AMVerge)'], ['ffmpeg', 'Simple – no AI (ffmpeg)']];
  const SC_TH = [['0.3', 'More cuts'], ['0.5', 'Normal'], ['0.7', 'Fewer cuts']];
  const SC_MIN = [['0', 'Keep all'], ['0.25', 'Merge under 0.25 s'], ['0.5', 'Merge under 0.5 s'], ['1', 'Merge under 1 s']];
  const SC_ONE = [['del', 'Delete them'], ['keep', 'Keep them']];
  const SC_OUT = [['clips', 'Clips – one file per scene'], ['split', 'Split the layer in AE'], ['markers', 'Markers in AE']];
  const SC_CUT = [['exact', 'Exact cuts (new H.264)'], ['fast', 'Fast – no re-encode (cuts at keyframes)']];
  const SC_FLAT = [['sub', 'A folder “<name> scenes” per video'], ['flat', 'All clips directly in it']];
  const SC_AE = [['none', 'Nothing'], ['import', 'Import into the project'], ['place', 'Put them where the scenes are']];
  const SC_STEP = { detect: 'Finding cuts', cut: 'Cutting clips', ae: 'Into After Effects' };

  const T = { open: false, tab: 'upscale', items: { upscale: [], depth: [], scenes: [], slowmo: [] }, sel: { upscale: null, depth: null, scenes: null, slowmo: null }, run: null, check: null, nid: 1 };

  function O() {
    const s = L.settings;
    const d = {
      up: { model: 'fallin_soft', scale: '2', preset: 'high', fit: '' },
      depth: { model: 'vits', look: 'gray', cmap: 'inferno', size: '518' },
      sc: { method: 'ai', th: '0.5', min: '0.25', one: 'del', out: 'clips', cut: 'exact', where: 'sub', dir: '', flat: 'sub', ae: 'none' },
      sm: { model: 'gmfss', mode: 'slow', factor: '4', fps: '60', dup: '3', codec: 'prores', scale: '1' },
      where: 'sub', dir: '', ae: { upscale: 'replace', depth: 'add', sound: 'add', slowmo: 'replace' }
    };
    const o = s.tools && typeof s.tools === 'object' ? s.tools : (s.tools = {});
    // filled up in place: the objects stay the same, so a reference kept across an await still works
    ['up', 'depth', 'sc', 'sm', 'ae'].forEach(k => {
      if (!o[k] || typeof o[k] !== 'object') o[k] = {};
      Object.keys(d[k]).forEach(x => { if (o[k][x] === undefined) o[k][x] = d[k][x]; });
    });
    if (!o.where) o.where = d.where;
    if (!o.dir) o.dir = '';
    if (!Array.isArray(o.dirs)) o.dirs = o.dir ? [o.dir] : [];
    // 1.11: one chosen folder for everything
    if (o.sc.where === 'custom') { o.sc.where = o.dir ? 'dir' : 'sub'; o.sc.dir = o.dir; }
    if (o.sc.where === 'dir' && !o.sc.dir) o.sc.where = 'sub';
    return o;
  }
  // folders chosen before – picked again from the list, no dialog
  function addRecent(p) {
    const o = O();
    o.dirs = [p].concat(o.dirs.filter(x => Core.normKey(x) !== Core.normKey(p))).slice(0, 6);
  }
  const dirOpts = () => O().dirs.map((d, i) => ['dir:' + i, 'Folder: ' + (Core.path.basename(d) || d)]);
  function scWhereOpts() {
    return [['sub', 'Folder “<name> scenes” next to the file'], ['next', 'Next to the file']].concat(dirOpts(), [['pick', 'Choose a folder …']]);
  }
  function scWhereVal() {
    const o = O(), c = o.sc;
    if (c.where !== 'dir') return c.where;
    const i = o.dirs.findIndex(x => Core.normKey(x) === Core.normKey(c.dir));
    return i >= 0 ? 'dir:' + i : 'sub';
  }
  // where the clips of a video go
  function scDir(src) {
    const c = O().sc, name = Core.path.basename(src.path).replace(/\.[^.]+$/, '');
    if (c.where === 'dir' && c.dir) return c.flat === 'flat' ? c.dir : Core.path.join(c.dir, name + ' scenes');
    if (c.where === 'next') return Core.path.dirname(src.path);
    return Core.path.join(Core.path.dirname(src.path), name + ' scenes');
  }
  const sel = (id, list, v, attrs) => '<select id="' + id + '"' + (attrs || '') + '>' + list.map(o => '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
  const field = (label, ctl, tip) => '<label class="tf"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><span>' + esc(label) + '</span>' + ctl + '</label>';
  const fmtT = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return m + ':' + (s % 60).toFixed(1).padStart(4, '0'); };

  /* ================= Overlay ================= */
  function build() {
    if ($('#tools')) return;
    const el = document.createElement('div');
    el.id = 'tools';
    el.innerHTML = '<div class="tl-head"><div class="tl-tabs">' +
      '<button data-tab="upscale">' + ICON.up + 'Upscale</button>' +
      '<button data-tab="depth">' + ICON.depth + 'Depth map</button>' +
      '<button data-tab="scenes">' + ICON.cut + 'Scene cut</button>' +
      '<button data-tab="slowmo">' + ICON.slow + 'Slow motion</button>' +
      '<button data-tab="sound">' + ICON.snd + 'Sound in space</button></div>' +
      '<button class="ib tl-x" data-tip="Close (Esc)">✕</button></div><div class="tl-body" id="tlBody"></div>';
    document.body.appendChild(el);
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  }
  function open(tab, sources) {
    build();
    if (!T.open) { T.modelsP = null; T.models = null; }
    T.open = true;
    $('#tools').classList.add('on');
    if (tab) T.tab = tab;
    render();
    if (sources && sources.length) addSources(sources, T.tab);
  }
  function close() {
    if (SND.playing) sndPause();
    smVideoOff();
    T.open = false;
    const el = $('#tools');
    if (el) el.classList.remove('on');
  }
  function render() {
    $$('#tools .tl-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === T.tab));
    if (T.tab === 'sound') { renderSound(); return; }
    if (SND.playing) sndPause();
    if (T.tab !== 'slowmo') smVideoOff();
    renderAi();
  }

  function onClick(e) {
    const t = e.target;
    const tb = t.closest('.tl-tabs button');
    if (tb) { T.tab = tb.dataset.tab; render(); return; }
    if (t.closest('.tl-x')) { close(); return; }
    if (T.tab === 'sound') { sndClick(e); return; }
    const act = t.closest('[data-act]');
    if (act) { aiAct(act.dataset.act, act, e); return; }
    const rm = t.closest('[data-rm]');
    if (rm) { removeItem(+rm.closest('.tl-it').dataset.id); return; }
    const op = t.closest('[data-open]');
    if (op) { const it = findItem(+op.closest('.tl-it').dataset.id); if (it && it.out) L.reveal(it.out); return; }
    const row = t.closest('.tl-it');
    if (row) { if (T.sel[T.tab] !== +row.dataset.id) { T.sel[T.tab] = +row.dataset.id; drawItems(); drawPreview(); } }
  }
  function onChange(e) {
    if (T.tab === 'sound') { sndChange(e); return; }
    const o = O(), id = e.target.id, v = e.target.value;
    const map = { tUpModel: ['up', 'model'], tUpScale: ['up', 'scale'], tUpQ: ['up', 'preset'], tUpFit: ['up', 'fit'], tDpModel: ['depth', 'model'], tDpLook: ['depth', 'look'], tDpCmap: ['depth', 'cmap'], tDpSize: ['depth', 'size'],
      tScMethod: ['sc', 'method'], tScTh: ['sc', 'th'], tScMin: ['sc', 'min'], tScOne: ['sc', 'one'], tScOut: ['sc', 'out'], tScCut: ['sc', 'cut'], tScFlat: ['sc', 'flat'], tScAe: ['sc', 'ae'],
      tSmModel: ['sm', 'model'], tSmMode: ['sm', 'mode'], tSmFactor: ['sm', 'factor'], tSmFps: ['sm', 'fps'], tSmDup: ['sm', 'dup'], tSmCodec: ['sm', 'codec'], tSmScale: ['sm', 'scale'] };
    if (id === 'smInT' || id === 'smOutT') { smTyped(id, v); return; }
    if (id === 'tScWhere') {
      const c = o.sc;
      if (v === 'pick') { chooseDir().then(p => { if (p) { c.where = 'dir'; c.dir = p; } L.saveSettings(); render(); }); return; }
      if (v.indexOf('dir:') === 0) { c.where = 'dir'; c.dir = o.dirs[+v.slice(4)] || ''; if (!c.dir) c.where = 'sub'; }
      else c.where = v;
      L.saveSettings();
      render();
      return;
    }
    if (map[id]) {
      o[map[id][0]][map[id][1]] = v;
      if (id === 'tDpLook') $('#tDpCmap').disabled = v !== 'color';
      if (id === 'tScOut') { L.saveSettings(); render(); return; }
      if (id === 'tScMethod') { $('#tScTh').disabled = false; checkEngine().then(drawNote); }
      if (id === 'tUpModel') { L.saveSettings(); render(); return; }
      if (id === 'tSmMode') { L.saveSettings(); render(); return; }
      if (/^tSm(Factor|Fps)$/.test(id)) { const it = smItem(); if (it) it.test = null; L.saveSettings(); drawItems(); drawPreview(); return; }
      drawItems();
    }
    else if (id === 'tWhere') {
      if (v === 'pick') { chooseDir().then(p => { if (p) { o.dir = p; o.where = 'custom'; } L.saveSettings(); render(); }); return; }
      if (v.indexOf('dir:') === 0) { o.dir = o.dirs[+v.slice(4)] || ''; o.where = o.dir ? 'custom' : 'sub'; L.saveSettings(); render(); return; }
      o.where = v;
    }
    else if (id === 'tAe') o.ae[T.tab] = v;
    L.saveSettings();
  }
  async function chooseDir() {
    const p = await A.pickFolder('Where should the results go?');
    if (p) addRecent(p);
    L.saveSettings();
    return p || '';
  }
  function whereOpts() {
    return WHERE.filter(w => w[0] !== 'custom').concat(dirOpts(), [['pick', 'Choose a folder …']]);
  }
  function whereVal() {
    const o = O();
    if (o.where !== 'custom') return o.where;
    const i = o.dirs.findIndex(x => Core.normKey(x) === Core.normKey(o.dir));
    return i >= 0 ? 'dir:' + i : 'sub';
  }

  /* ================= Upscale / Depth map ================= */
  async function renderAi() {
    const o = O(), tab = T.tab, up = tab === 'upscale', sc = tab === 'scenes', sm = tab === 'slowmo';
    const bar = sm
      ? field('Model', sel('tSmModel', smModelOpts(), o.sm.model), 'GMFSS Fortuna: made for anime – the cleanest lines and the fewest warped faces, slower. RIFE 4.6: fast, good for most shots. Both come in one download (≈ 100 MB) the first time.') +
        field('Make', sel('tSmMode', SM_MODE, o.sm.mode), 'Slow motion: the clip gets 2–8× the frames. In After Effects it is stretched (Time Stretch) so it runs that much slower – without stutter. Smoother: same speed, more frames per second (24 → 60) – the comp needs that frame rate too.') +
        (o.sm.mode === 'fps' ? field('Frame rate', sel('tSmFps', SM_FPS, o.sm.fps), 'A 23.976 fps video becomes 59.94 (not 60) and so on – the NTSC rates stay NTSC. The sound stays in the file.')
          : field('Speed', sel('tSmFactor', SM_FACTOR, o.sm.factor), 'How much slower. The file has the same length, with 2–8× the frames – After Effects stretches the layer (Time Stretch 200–800 %).')) +
        field('Repeated drawings', sel('tSmDup', SM_DUP, o.sm.dup), 'Anime is mostly drawn “on twos or threes”: a drawing stays for 2–3 frames. Interpolating that as it is keeps the stutter – so repeated drawings are found and only the real changes are interpolated. A drawing that stays longer is a hold and stays still. Grainy video: for film grain or noise that changes every frame.') +
        field('Motion detail', sel('tSmScale', SM_SCALE, o.sm.scale), 'How fine the motion is measured. Lower: for 4K, or if the graphics card runs out of memory.') +
        field('File', sel('tSmCodec', SM_CODEC, o.sm.codec), 'ProRes 422 HQ: best for editing in After Effects (big files). H.264: small files.')
      : sc
      ? field('Find cuts with', sel('tScMethod', SC_METHOD, o.sc.method), 'AI: TransNetV2, the scene detection AMVerge uses – sees real cuts, ignores flashes and camera moves. Simple: ffmpeg compares the pictures – no AI needed, but misses soft cuts and splits at flashes.') +
        field('Sensitivity', sel('tScTh', SC_TH, o.sc.th), 'More cuts: also finds cuts in dark or similar-looking scenes. Fewer: only clear cuts.') +
        field('1-frame scenes', sel('tScOne', SC_ONE, o.sc.one), 'Scenes that are only one frame long (flashes, a frame left over at a cut): Delete – no clip / the piece is removed from the layer. Keep – they stay as their own scene.') +
        field('Very short scenes', sel('tScMin', SC_MIN, o.sc.min), 'Scenes shorter than this are added to the scene they touch (the one before).') +
        field('Result', sel('tScOut', SC_OUT, o.sc.out), 'Clips: one video per scene (named like AMVerge: name_0001.mp4 …) – in a library folder they show up in the library. Split the layer: the AE layer is cut at every scene change (like Ctrl+Shift+D). Markers: one marker per cut on the layer.') +
        field('Clips', sel('tScCut', SC_CUT, o.sc.cut, o.sc.out !== 'clips' ? ' disabled' : ''), 'Exact: frame-exact, new high-quality H.264 (slower). Fast: copies the video as it is – very fast, but each clip starts at the nearest keyframe.') +
        field('Save clips to', sel('tScWhere', scWhereOpts(), scWhereVal(), o.sc.out !== 'clips' ? ' disabled' : ''), o.sc.where === 'dir' && o.sc.dir ? 'Now: ' + o.sc.dir + ' – folders you chose stay in this list.' : 'Folders you choose stay in this list – pick them again without searching.') +
        field('In that folder', sel('tScFlat', SC_FLAT, o.sc.flat, o.sc.out !== 'clips' || o.sc.where !== 'dir' ? ' disabled' : ''), 'For a folder you chose: one subfolder per video, or all clips straight into it.') +
        field('Then in After Effects', sel('tScAe', SC_AE, o.sc.ae, o.sc.out !== 'clips' ? ' disabled' : ''), 'Import: the clips go into the project (in their library folder, or a bin “<name> scenes”). Put them where the scenes are: for a layer from AE every clip lands exactly where its scene is (the original layer is switched off); for a library video they go one after another from the playhead.')
      : up
      ? field('Model', sel('tUpModel', modelOpts('Upscale', UP_MODELS, 'upscale:'), o.up.model), 'Anime upscalers – ✓ = downloaded. Fallin Soft is the safe choice (no oversharpening, removes compression artifacts); Fallin Strong is sharper; ShuffleCUGAN for everything else. All of AMVerge’s upscalers are listed; one that is not downloaded yet is downloaded the first time (⚙ › Updates).') +
        field('Scale', sel('tUpScale', scaleOpts(), upScale())) +
        field('File quality', sel('tUpQ', QUALITY, o.up.preset), 'H.264 quality of the result (Archival = biggest files).') +
        field('Size limit', sel('tUpFit', FIT, o.up.fit), 'Scales the result down if it would be bigger.')
      : field('Model', sel('tDpModel', modelOpts('Depth map', DEPTH_MODELS, 'depth:'), o.depth.model), 'Depth Anything V2 – ✓ = downloaded. Small is fast, Large has the most detail (1.3 GB download the first time).') +
        field('Look', sel('tDpLook', LOOKS, o.depth.look), 'Grayscale: white = near, black = far – what effects like Displacement Map or Camera Lens Blur expect.') +
        field('Colors', sel('tDpCmap', CMAPS, o.depth.cmap, o.depth.look !== 'color' ? ' disabled' : '')) +
        field('Detail', sel('tDpSize', DETAIL, o.depth.size), 'Size the model looks at. Higher = finer edges, slower.');
    const common = sc ? '' : field('Save to', sel('tWhere', whereOpts(), whereVal()), 'Subfolder: "' + (up ? 'Upscaled' : sm ? 'Slow motion' : 'Depth maps') + '" next to each file. Folders you choose stay in the list. Results in a library folder show up in the library too.' + (o.where === 'custom' && o.dir ? ' Now: ' + o.dir : '')) +
      field('Then in After Effects', sel('tAe', AE_DO[tab], o.ae[tab]), up ? 'Replace: the layer you picked in AE gets the upscaled file – scaled so it stays the same size in the comp, with its anchor point in the middle of the clip and the clip in the middle of the comp.'
        : sm ? 'Replace: the layer gets the new clip – it starts where the layer starts, on the same frame, and runs on as slow motion (Time Stretch). Only the part of the layer you see in the comp is rendered. Add: the same, as a new layer above (same label).'
          : 'Add: the depth map goes right above the layer, same timing and position.');
    $('#tlBody').innerHTML =
      '<div class="tl-main"><div class="tl-prev" id="tlPrev"></div><div class="tl-list" id="tlList"></div></div>' +
      '<div class="tl-note" id="tlNote"></div>' +
      '<div class="tl-bar"><div class="tl-fields">' + bar + common + '</div>' +
      '<div class="tl-go"><span class="tl-stat" id="tlStat"></span>' +
      '<button class="btn" data-act="add">Add …</button>' +
      '<button class="btn pri" data-act="start" id="tlStart">' + startLabel() + '</button></div></div>';
    drawItems();
    drawPreview();
    drawStart();
    const tab0 = T.tab;
    if (!sc && !T.models) loadModels().then(() => { if (T.open && T.tab === tab0 && !T.run) render(); });
    if (sm) bindSmVideo();
    const st = await checkEngine();
    if (T.tab === tab0) drawNote(st);
  }
  /* ---- the models of the AI (✓ = downloaded) ---- */
  function loadModels() {
    if (!T.modelsP) T.modelsP = (L.aiEnv(true) ? L.aiModelCmd('list') : Promise.resolve({ models: [] }))
      .then(j => { T.models = (j && j.models) || []; return T.models; }).catch(() => { T.models = []; return T.models; });
    return T.modelsP;
  }
  function modelOpts(group, fallback, pre) {
    const list = (T.models || []).filter(m => m.group === group && m.id.indexOf(pre) === 0);
    if (!list.length) return fallback;
    const nice = {};
    fallback.forEach(f => { nice[f[0]] = f[1]; });
    return list.slice().sort((a, b) => (b.installed ? 1 : 0) - (a.installed ? 1 : 0)).map(m => {
      const k = m.id.slice(pre.length);
      const st = m.installed ? '✓ ' : '';
      const tail = m.installed ? '' : m.elsewhere ? ' (from AMVerge)' : m.missing ? ' – needs ' + m.missing : ' (downloads first)';
      return [k, st + (nice[k] || m.name) + tail];
    });
  }
  // both models come in one download – ✓ when it is there
  function smModelOpts() {
    const m = (T.models || []).find(x => x.id === 'vfi:gmfss');
    const tail = !m ? '' : m.installed ? '' : m.missing ? ' – needs ' + m.missing : ' (downloads first)';
    return SM_MODEL.map(x => [x[0], (m && m.installed ? '✓ ' : '') + x[1] + tail]);
  }
  function modelInfo(tab) {
    if (tab === 'slowmo') return (T.models || []).find(m => m.id === 'vfi:gmfss') || null;
    const o = O(), id = tab === 'upscale' ? 'upscale:' + o.up.model : 'depth:' + o.depth.model;
    return (T.models || []).find(m => m.id === id) || null;
  }
  const upScale = () => { const o = O(), l = scaleOpts(); return l.some(x => x[0] === String(o.up.scale)) ? String(o.up.scale) : l[0][0]; };
  function scaleOpts() {
    const m = modelInfo('upscale');
    const sc = m && m.scales && m.scales.length ? m.scales.map(String) : null;
    return sc ? SCALES.filter(x => sc.indexOf(x[0]) >= 0) : SCALES;
  }
  async function checkEngine(force) {
    if (!T.check || force) T.check = L.toolsCheck(force);
    return T.check;
  }
  const startLabel = () => T.tab === 'upscale' ? 'Upscale' : T.tab === 'scenes' ? 'Cut into scenes' : T.tab === 'slowmo' ? (O().sm.mode === 'fps' ? 'Make it smoother' : 'Make slow motion') : 'Make depth maps';
  function drawNote(st) {
    const el = $('#tlNote');
    if (!el) return;
    const tab = T.tab;
    if (tab === 'scenes' && O().sc.method === 'ffmpeg') { el.className = 'tl-note'; el.innerHTML = 'Simple mode works with ffmpeg alone – no AI needed.'; return; }
    if (tab === 'slowmo' && st && st.torch) {
      const m = modelInfo('slowmo');
      el.className = 'tl-note ok';
      el.innerHTML = 'Runs with ' + (st.source === 'amverge' ? 'AMVerge\'s AI (PyTorch)' : st.source === 'own' ? 'the panel\'s own AI' : 'your Python') + ' on the graphics card · ' +
        (m && m.installed ? 'GMFSS Fortuna + RIFE 4.6 are there' : 'GMFSS Fortuna + RIFE 4.6 are downloaded the first time (≈ 100 MB)') +
        ' · never across a scene cut · fast moves, smears and impact frames can show artifacts – <b>Test ' + SM_TEST + ' s</b> first.';
      return;
    }
    if (st && st.ok && st[tab]) {
      el.className = 'tl-note ok';
      el.innerHTML = 'Runs with ' + (st.source === 'amverge' ? 'AMVerge\'s AI tools' : st.source === 'own' ? 'the panel\'s own AI' : 'amverge ' + esc(st.amverge || '')) + ' on your graphics card · models are downloaded the first time' + (st.source === 'own' ? ' (⚙ › Updates).' : ' and shared with AMVerge.');
      return;
    }
    el.className = 'tl-note warn';
    if (!st || st.error === 'nopython') {
      el.innerHTML = '<b>Needs the AI.</b> <button class="btn sm pri" data-act="installai">Install AI …</button> puts everything into one folder (≈ 8 GB, independent of AMVerge). With AMVerge 2 the panel uses its AI tools instead. ' +
        '<button class="btn sm" data-act="recheck">Check again</button>';
      return;
    }
    const miss = tab === 'slowmo' ? 'PyTorch' : !st.amverge ? 'the amverge package' : tab === 'upscale' ? 'the Upscale parts (spandrel)' : tab === 'scenes' ? 'the scene detection (transnetv2-pytorch)' : 'the Depth map parts (torchvision)';
    el.innerHTML = '<b>' + esc(st.python) + '</b> is missing ' + miss + (st.error ? ' (' + esc(st.error) + ')' : '') + '. ' +
      (st.source === 'amverge' ? 'Turn on the <i>' + (tab === 'upscale' ? 'Upscale' : 'Depth map') + '</i> tool in AMVerge 2 once, or install it here: ' : '') +
      (st.source === 'own' ? '<button class="btn sm" data-act="installai">Repair: Install AI …</button>' : '<button class="btn sm" data-act="install">Install (pip install amverge[upscale,depth,ml])</button>') + ' <button class="btn sm" data-act="installai">Install own AI …</button> <button class="btn sm" data-act="recheck">Check again</button>';
  }
  function findItem(id) { return T.items.upscale.concat(T.items.depth, T.items.scenes, T.items.slowmo).find(x => x.id === id); }
  function srcInfo(s) {
    const p = [];
    if (s.w) p.push(s.w + '×' + s.h);
    if (s.type === 'sequence' && s.seq) p.push(s.seq.count ? s.seq.count + ' frames' : 'sequence');
    else if (s.dur) p.push(A.fmtDur(s.dur));
    if (s.ae) p.push('AE layer “' + s.ae.layerName + '”');
    return p.join(' · ');
  }
  function outInfo(s, it) {
    const o = O();
    if (T.tab === 'slowmo') {
      const r = it && it.rng;
      const part = r ? ' · part ' + fmtT(r.a) + '–' + fmtT(r.b) : '';
      return part + (o.sm.mode === 'fps' ? ' → ' + o.sm.fps + ' fps' : ' → ' + o.sm.factor + '× slower');
    }
    if (T.tab !== 'upscale' || !s.w) return '';
    let w = s.w * +upScale(), h = s.h * +upScale();
    if (o.up.fit) { const f = o.up.fit.split('x').map(Number); const k = Math.min(1, f[0] / w, f[1] / h); w = Math.round(w * k); h = Math.round(h * k); }
    return ' → ' + w + '×' + h;
  }
  function drawItems() {
    const el = $('#tlList');
    if (!el) return;
    const list = T.items[T.tab];
    const nSel = A.selected().filter(a => /^(video|image|sequence)$/.test(a.type)).length;
    if (!list.length) {
      el.innerHTML = '<div class="tl-drop"><div class="tl-dic">' + (T.tab === 'upscale' ? ICON.up : T.tab === 'scenes' ? ICON.cut : T.tab === 'slowmo' ? ICON.slow : ICON.depth) + '</div><b>' + (T.tab === 'scenes' ? 'Drop videos (episodes) here' : T.tab === 'slowmo' ? 'Drop clips here' : 'Drop videos or pictures here') + '</b>' +
        '<span>or take them from</span><div class="tl-src">' +
        '<button class="btn" data-act="fromLib"' + (nSel ? '' : ' disabled') + '>Library selection' + (nSel ? ' (' + nSel + ')' : '') + '</button>' +
        '<button class="btn" data-act="fromAe"' + (A.CEP.available ? '' : ' disabled') + '>Selected in After Effects</button>' +
        '<button class="btn" data-act="files">Choose files …</button></div></div>';
      return;
    }
    el.innerHTML = list.map(it => {
      const s = it.src, th = it.thumb ? '<img src="' + esc(it.thumb) + '" alt="">' : '<i>' + esc((s.type === 'sequence' ? 'SEQ' : (Core.path.basename(s.path).split('.').pop() || '').toUpperCase())) + '</i>';
      let st = '';
      if (it.state === 'run') st = it.prog ? progRow(it) : '<span class="tl-pg"><i style="width:' + (it.pct || 0) + '%"></i></span><small>' + esc(it.msg || '') + '</small>';
      else if (it.state === 'done') st = '<small class="ok">✓ ' + esc(it.doneMsg || 'Done') + '</small>' + (it.out ? ' <button class="btn sm" data-open>Show</button>' : '');
      else if (it.state === 'err') st = '<small class="err" title="' + esc(it.msg) + '">✕ ' + esc(it.msg) + '</small>';
      else if (it.state === 'stop') st = '<small>Stopped</small>';
      else st = '<small>Waiting</small>';
      return '<div class="tl-it' + (T.sel[T.tab] === it.id ? ' on' : '') + ' s-' + it.state + '" data-id="' + it.id + '"><span class="tl-th">' + th + '</span>' +
        '<span class="tl-nm"><b>' + esc(s.name) + '</b><small>' + esc(srcInfo(s) + outInfo(s, it)) + '</small></span>' +
        '<span class="tl-st">' + st + '</span>' + (it.state === 'run' ? '' : '<button class="btn x" data-rm title="Remove">×</button>') + '</div>';
    }).join('');
  }
  function drawPreview() {
    const el = $('#tlPrev');
    if (!el) return;
    if (T.tab === 'slowmo') { smPreview(el); return; }
    const list = T.items[T.tab];
    let it = list.find(x => x.id === T.sel[T.tab]) || list.find(x => x.state === 'run') || list[0];
    if (T.run && T.run.tab === T.tab && T.run.item) it = T.run.item;
    if (!it) { el.classList.remove('on'); el.innerHTML = ''; return; }
    el.classList.add('on');
    const img = it.live || it.thumb;
    el.innerHTML = img ? '<img src="' + esc(img) + '" alt="">' : '<span>' + esc(it.src.name) + '</span>';
    if (it.live) el.insertAdjacentHTML('beforeend', '<em>live</em>');
    if (T.tab === 'scenes' && it.prog && it.state === 'run') el.insertAdjacentHTML('beforeend', '<div class="sc-card" id="scCard">' + progCard(it) + '</div>');
  }
  function drawStart() {
    const b = $('#tlStart');
    if (!b) return;
    const running = T.run && T.run.tab === T.tab;
    b.textContent = running ? 'Stop' : startLabel();
    b.classList.toggle('stop', !!running);
    const st = $('#tlStat');
    if (st) {
      const list = T.items[T.tab], done = list.filter(x => x.state === 'done').length;
      st.textContent = running ? (done + 1) + ' / ' + list.length : list.length ? A.plural(list.length, 'clip') + (done ? ' · ' + done + ' done' : '') : '';
    }
  }

  async function aiAct(act, el, e) {
    if (act === 'start') { if (T.run && T.run.tab === T.tab) stopRun(); else startRun(T.tab); return; }
    if (act === 'fromLib') { addSources(A.selected().map(a => fromAsset(a)).filter(Boolean), T.tab); return; }
    if (act === 'fromAe') { addSources(await fromAe(), T.tab); return; }
    if (act === 'files') { addSources((await A.pickFiles('Videos or pictures')).map(fromPath).filter(Boolean), T.tab); return; }
    if (act === 'add') {
      const nSel = A.selected().filter(a => /^(video|image|sequence)$/.test(a.type)).length;
      A.showMenu(el, [
        { label: 'Library selection' + (nSel ? ' (' + nSel + ')' : ''), dis: !nSel, act: () => aiAct('fromLib') },
        { label: 'Selected in After Effects', dis: !A.CEP.available, act: () => aiAct('fromAe') },
        { label: 'Choose files …', act: () => aiAct('files') },
        { sep: true },
        { label: 'Remove finished', act: () => { T.items[T.tab] = T.items[T.tab].filter(x => x.state !== 'done'); drawItems(); drawPreview(); drawStart(); } },
        { label: 'Remove all', dis: !!T.run, act: () => { T.items[T.tab] = []; drawItems(); drawPreview(); drawStart(); } }
      ]);
      return;
    }
    if (act === 'recheck') { drawNote(await checkEngine(true)); return; }
    if (/^sm/.test(act)) { smAct(act); return; }
    if (act === 'install') { installTools(); return; }
    if (act === 'installai') { if (A.installAi) A.installAi(); return; }
  }
  async function installTools() {
    const el = $('#tlNote');
    el.className = 'tl-note';
    el.innerHTML = 'Installing … <span class="mono" id="tlInst"></span>';
    try {
      await L.toolsInstall(l => { const x = $('#tlInst'); if (x) x.textContent = l.slice(0, 120); });
      A.toast('Tools installed');
    } catch (err) { A.toast('Install failed: ' + err.message, true); }
    drawNote(await checkEngine(true));
  }

  /* ---- sources ---- */
  function fromAsset(a) {
    if (!/^(video|image|sequence|audio)$/.test(a.type)) return null;
    const m = L.meta(a) || {}, t = L.thumbFor(a);
    return {
      src: { path: a.path, type: a.type, name: a.name, w: m.w, h: m.h, dur: m.dur, fps: m.fps, seq: a.seq, asset: a.key, segs: A.segsFor(a), audio: L.hasSound(a) },
      thumb: t ? Core.fileUrl(t.path) + '?v=' + t.v : ''
    };
  }
  function fromPath(p) {
    const name = Core.path.basename(p).replace(/\.[^.]+$/, '');
    const a = L.get(Core.normKey(p));
    if (a) return fromAsset(a);
    const type = VIDEO_EXT.test(p) ? 'video' : IMG_EXT.test(p) ? 'image' : AUDIO_EXT.test(p) ? 'audio' : null;
    if (!type) return null;
    return { src: { path: p, type, name, audio: type === 'audio' || type === 'video' }, thumb: type === 'image' && !/\.(exr|dpx|tga|tiff?)$/i.test(p) ? Core.fileUrl(p) : '' };
  }
  async function fromAe() {
    const r = await A.jsx('tfLib_toolSources');
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return []; }
    if (!r.items.length) { A.toast('Select layers in the active comp (or footage in the Project panel) first.', true); return []; }
    return r.items.map(x => {
      let type = x.still ? 'image' : (IMG_EXT.test(x.path) ? 'sequence' : (x.video ? 'video' : 'audio'));
      let seq = null;
      if (type === 'sequence') {
        const m = /^(.*?)(\d+)(\.[^.]+)$/.exec(Core.path.basename(x.path));
        if (!m) type = 'image';
        else seq = { start: parseInt(m[2], 10), pad: m[2].length, ext: m[3].slice(1), pattern: Core.path.join(Core.path.dirname(x.path), m[1].replace(/%/g, '%%') + '%0' + m[2].length + 'd' + m[3]) };
      }
      const a = L.get(Core.normKey(x.path));
      const f = a ? fromAsset(a) : null;
      return {
        src: Object.assign({ path: x.path, type, name: x.name.replace(/\.[^.]+$/, ''), w: x.w, h: x.h, dur: x.dur, fps: x.fps, seq, audio: !!x.audio }, f ? { asset: f.src.asset, segs: f.src.segs } : {},
          x.comp ? { ae: { comp: x.comp, layer: x.layer, lid: x.lid, layerName: x.layerName, item: x.item, lin: x.lin, lout: x.lout, lst: x.lst, lsx: x.lsx, remap: x.remap, cfps: x.cfps } } : { ae: { item: x.item } }),
        thumb: f ? f.thumb : ''
      };
    });
  }
  function addSources(list, tab) {
    if (tab === 'sound') { if (list && list[0]) sndLoad(list.find(x => x.src.audio) || list[0]); return; }
    const ok = (list || []).filter(x => x && (tab === 'scenes' ? x.src.type === 'video' : tab === 'slowmo' ? /^(video|sequence)$/.test(x.src.type) : /^(video|image|sequence)$/.test(x.src.type)));
    if (list && list.length && !ok.length) { A.toast(tab === 'scenes' ? 'Only videos.' : tab === 'slowmo' ? 'Only videos and image sequences.' : 'Only videos, pictures and image sequences.', true); return; }
    const have = new Set(T.items[tab].filter(x => x.state !== 'done').map(x => x.src.path + '|' + (x.src.ae ? x.src.ae.layer + '/' + x.src.ae.comp : '')));
    let n = 0;
    ok.forEach(x => {
      const k = x.src.path + '|' + (x.src.ae ? x.src.ae.layer + '/' + x.src.ae.comp : '');
      if (have.has(k)) return;
      have.add(k);
      T.items[tab].push({ id: T.nid++, src: x.src, thumb: x.thumb, state: 'wait', pct: 0, msg: '', rng: tab === 'slowmo' ? layerRange(x.src) : null });
      n++;
    });
    if (!n && ok.length) A.toast('Already in the list.');
    if (T.tab === tab) { drawItems(); drawPreview(); drawStart(); }
  }
  function removeItem(id) {
    const tab = T.tab;
    T.items[tab] = T.items[tab].filter(x => x.id !== id || x.state === 'run');
    drawItems(); drawPreview(); drawStart();
  }
  function onDrop(e) {
    const files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []).map(f => f.path).filter(Boolean);
    if (!files.length) return;
    const list = files.map(fromPath).filter(Boolean);
    if (T.tab === 'sound') { const s = list.find(x => x.src.audio); if (s) sndLoad(s); else A.toast('No sound in that file.', true); return; }
    addSources(list, T.tab);
  }

  /* ---- running ---- */
  function cliArgs(tab) {
    const o = O();
    if (tab === 'upscale') {
      const a = ['--model', o.up.model, '--scale', upScale(), '--preset', o.up.preset];
      if (o.up.fit) { const f = o.up.fit.split('x'); a.push('--fit-w', f[0], '--fit-h', f[1]); }
      return a;
    }
    const a = ['--encoder', o.depth.model, '--input-size', String(o.depth.size), '--pred-only'];
    if (o.depth.look === 'color') a.push('--colormap', o.depth.cmap); else a.push('--grayscale');
    return a;
  }
  async function startRun(tab) {
    if (T.run) { A.toast('Another tool is still running.', true); return; }
    if (tab === 'scenes') { runScenes(); return; }
    if (tab === 'slowmo') { runSlowmo(); return; }
    const todo = T.items[tab].filter(x => x.state !== 'done');
    if (!todo.length) { A.toast(T.items[tab].length ? 'Everything is done – add more clips.' : 'Add clips first.', true); return; }
    const st = await checkEngine();
    if (!st || !st.ok || !st[tab]) { drawNote(st); A.toast('The AI tools aren\'t set up yet – see the note above.', true); return; }
    const o = O();
    // a model AMVerge already downloaded: copied over instead of downloaded again
    const mi = modelInfo(tab);
    if (mi && !mi.installed && mi.elsewhere) { try { A.toast('Copying ' + mi.name + ' from AMVerge …'); await L.aiModelCmd('download', mi.id); T.modelsP = null; T.models = null; } catch (e) { /* the tool downloads it itself */ } }
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0 };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.live = ''; });
    drawStart();
    for (const it of todo) {
      if (run.stop) break;
      run.item = it;
      it.state = 'run'; it.pct = 0; it.msg = 'Preparing …';
      redraw(tab);
      let tmp = null;
      try {
        const target = await L.toolTarget(it.src, tab, { where: o.where, dir: o.dir, suffix: tab === 'upscale' ? '_up' + upScale() + 'x' : '_depth' });
        const prep = await L.toolInput(it.src, L.toolsTmp());
        tmp = prep.tmp;
        if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
        const vid = it.src.type === 'image' ? target.replace(/\.png$/i, '') + '.tmp.mp4' : target;
        it.msg = 'Starting …';
        redraw(tab);
        const job = L.toolRun(tab, prep.input, vid, cliArgs(tab), ev => {
          if (ev.preview) { it.live = Core.fileUrl(ev.preview) + '?t=' + Date.now(); if (T.tab === tab) drawPreview(); return; }
          it.pct = ev.pct; it.msg = /^Saved:/.test(ev.msg) ? 'Saving …' : ev.msg;
          if (T.tab === tab) { const row = $('#tlList .tl-it[data-id="' + it.id + '"]'); if (row) { const b = $('.tl-pg i', row), m = $('.tl-st small', row); if (b) b.style.width = it.pct + '%'; if (m) m.textContent = it.msg; } }
        });
        run.cancel = job.cancel;
        await job.promise;
        run.cancel = null;
        it.out = it.src.type === 'image' ? await L.toolFrame(vid, target) : target;
        it.state = 'done'; it.pct = 100; run.ok++;
        await toAe(tab, [it]);
      } catch (err) {
        it.state = err.stopped ? 'stop' : 'err';
        it.msg = err.message;
        if (!err.stopped) run.fail++;
      } finally {
        if (tmp) L.removeFile(tmp);
      }
      redraw(tab);
    }
    T.run = null;
    redraw(tab);
    A.toast((tab === 'upscale' ? 'Upscale' : 'Depth maps') + ': ' + A.plural(run.ok, 'clip') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok) L.scanAll();
  }
  /* ---- scene cut ---- */
  // the scenes to keep from the cut frames (1-frame scenes out, short ones joined)
  function scenePlan(d, c) {
    return Core.planScenes(d.cutFrames, d.total, d.fps, +c.min, c.one !== 'keep');
  }
  const fmtN = n => Math.round(n || 0).toLocaleString('en-US');
  const fmtClock = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  // progress of one video: the steps, each with its share of the whole bar
  function progStart(it, steps) {
    const W = { detect: 40, cut: 58, ae: 2 };
    if (steps.indexOf('cut') < 0) { W.detect = 96; W.ae = 4; }
    const sum = steps.reduce((t, k) => t + W[k], 0);
    const w = {};
    steps.forEach(k => { w[k] = W[k] / sum; });
    it.prog = { steps, w, step: steps[0], t0: Date.now(), ts: Date.now(), sp: 0, done: 0, total: 0, found: 0, clip: 0, clips: 0, msg: '' };
    it.pct = 0;
  }
  function progEv(it, ev) {
    const P = it.prog;
    if (!P) return;
    const step = ev.phase === 'check' ? 'cut' : ev.phase;
    if (step && step !== P.step && P.steps.indexOf(step) >= 0) { P.step = step; P.ts = Date.now(); P.sp = 0; P.done = 0; P.total = 0; }
    if (ev.pct != null) P.sp = Math.max(0, Math.min(100, ev.pct));
    ['done', 'total', 'found', 'clip', 'clips'].forEach(k => { if (ev[k] != null) P[k] = ev[k]; });
    P.msg = ev.phase === 'check' ? 'Checking the clips' : ev.msg && !/^(Finding cuts|Cutting|Done)$/.test(ev.msg) ? ev.msg : '';
    let acc = 0;
    for (const k of P.steps) { if (k === P.step) { acc += P.w[k] * P.sp / 100; break; } acc += P.w[k]; }
    it.pct = Math.min(100, Math.round(acc * 1000) / 10);
    drawProg(it);
  }
  function progText(it) {
    const P = it.prog, now = Date.now(), el = (now - P.ts) / 1000;
    const fps = (it.src.fps > 0 ? it.src.fps : 0) || P.fps || 24;
    const meta = [];
    if (P.total) meta.push('Frame ' + fmtN(P.done) + ' of ' + fmtN(P.total) + ' (' + fmtClock(P.done / fps) + ' of ' + fmtClock(P.total / fps) + ')');
    if (P.done && el > 1.5) meta.push((P.done / el / fps).toFixed(1) + '× real time');
    let what = SC_STEP[P.step] || '';
    if (P.step === 'detect' && P.found) what += ' · ' + P.found + ' so far';
    if (P.step === 'cut' && P.clips) what += ' · clip ' + fmtN(P.clip) + ' of ' + fmtN(P.clips);
    if (P.msg) what += ' · ' + P.msg;
    let left = '';
    if (P.sp >= 1.5 && P.sp < 100 && el >= 2) left = 'about ' + fmtClock(el * (100 - P.sp) / P.sp) + ' left' + (P.step === 'detect' && P.steps.indexOf('cut') >= 0 ? ' for this step' : '');
    return { what, meta, left, el: (now - P.t0) / 1000, n: P.steps.indexOf(P.step) + 1 };
  }
  function progRow(it) {
    const t = progText(it), P = it.prog;
    return '<span class="tl-pg big"><i style="width:' + it.pct + '%"></i></span><small><b>' + Math.floor(it.pct) + ' %</b> · ' + (P.steps.length > 1 ? t.n + '/' + P.steps.length + ' ' : '') + esc(t.what) + (t.left ? ' · ' + esc(t.left) : '') + '</small>';
  }
  function progCard(it) {
    const P = it.prog, t = progText(it), run = T.run;
    const steps = P.steps.map((k, i) => {
      const pos = P.steps.indexOf(P.step), st = i < pos ? 'done' : i === pos ? 'run' : '';
      return '<span class="' + st + '">' + (st === 'done' ? '✓' : st === 'run' ? '◐' : '○') + ' ' + SC_STEP[k] + '</span>';
    }).join('<i>›</i>');
    let marks = '', acc = 0;
    P.steps.slice(0, -1).forEach(k => { acc += P.w[k]; marks += '<span class="mk" style="left:' + (acc * 100) + '%"></span>'; });
    const queue = run && run.todo && run.todo.length > 1 ? 'Video ' + (run.todo.indexOf(it) + 1) + ' of ' + run.todo.length + ' · ' : '';
    return '<div class="sc-steps">' + steps + '</div>' +
      '<div class="sc-big"><b>' + Math.floor(it.pct) + ' %</b><span>' + esc(t.what) + '</span></div>' +
      '<div class="sc-bar"><i style="width:' + it.pct + '%"></i>' + marks + '</div>' +
      '<div class="sc-sub"><span>This step</span><span class="sc-bar2"><i style="width:' + P.sp + '%"></i></span><span>' + Math.floor(P.sp) + ' %</span></div>' +
      (t.meta.length ? '<div class="sc-meta">' + esc(t.meta.join(' · ')) + '</div>' : '') +
      '<div class="sc-meta">' + esc(queue + 'running ' + fmtClock(t.el) + (t.left ? ' · ' + t.left : '')) + '</div>';
  }
  // only the numbers change – no full redraw
  function drawProg(it) {
    if (!T.open || T.tab !== 'scenes' || !it.prog) return;
    const row = $('#tlList .tl-it[data-id="' + it.id + '"] .tl-st');
    if (row && it.state === 'run') row.innerHTML = progRow(it);
    const card = $('#scCard');
    if (card && T.run && T.run.item === it) card.innerHTML = progCard(it);
  }
  async function runScenes() {
    const tab = 'scenes', o = O(), c = o.sc;
    const todo = T.items[tab].filter(x => x.state !== 'done');
    if (!todo.length) { A.toast(T.items[tab].length ? 'Everything is done – add more videos.' : 'Add videos first.', true); return; }
    if (c.method === 'ai') {
      const st = await checkEngine();
      if (!st || !st.ok || !st.scenes) { drawNote(st); A.toast('The AI isn\'t set up yet – see the note above (or use “Simple – no AI”).', true); return; }
    }
    const clips = c.out === 'clips';
    if (!clips && !A.CEP.available) { A.toast('Splitting and markers only work inside After Effects.', true); return; }
    const exact = c.cut !== 'fast';
    if (clips) {
      // clips of an earlier cut in the same folders would mix with the new ones
      const old = [];
      todo.forEach(it => { old.push.apply(old, L.sceneClipsIn(scDir(it.src), Core.path.basename(it.src.path).replace(/\.[^.]+$/, ''), exact, it.src.path)); });
      if (old.length && !window.confirm(A.plural(old.length, 'clip') + ' from an earlier cut of ' + (todo.length > 1 ? 'these videos' : 'this video') + ' are already there:\n' + Core.path.dirname(old[0]) + '\n\nThey are deleted and replaced by the new cut. Continue?')) return;
      old.forEach(p => L.removeFile(p));
    }
    const aeStep = clips ? (c.ae !== 'none' && A.CEP.available) : true;
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0, todo };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.out = ''; x.prog = null; });
    drawStart();
    const tick = setInterval(() => { if (run.item) drawProg(run.item); }, 1000);
    try {
      for (const it of todo) {
        if (run.stop) break;
        run.item = it;
        it.state = 'run';
        progStart(it, ['detect'].concat(clips ? ['cut'] : [], aeStep ? ['ae'] : []));
        redraw(tab);
        try {
          const det = L.sceneDetect(it.src.path, { method: c.method, threshold: +c.th, fps: it.src.fps }, ev => progEv(it, ev));
          run.cancel = det.cancel;
          const d = await det.promise;
          if (!d.fps && it.src.fps) d.fps = it.src.fps;
          it.prog.fps = d.fps;
          const plan = scenePlan(d, c);
          if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
          const extra = [];
          if (plan.dropped) extra.push(A.plural(plan.dropped, 'single-frame scene') + ' deleted');
          if (clips) {
            const name = Core.path.basename(it.src.path).replace(/\.[^.]+$/, '');
            const dir = scDir(it.src);
            progEv(it, { phase: 'cut', pct: 0, clips: plan.ranges.length, clip: 0 });
            const job = L.cutScenes(it.src.path, plan, { dir, name, exact, fps: d.fps, drop1: c.one !== 'keep' }, ev => progEv(it, ev));
            run.cancel = job.cancel;
            const res = await job.promise;
            if (!exact && res.removed) extra.push(res.removed + ' single-frame piece' + (res.removed > 1 ? 's' : '') + ' deleted');
            it.out = res.files[0] || dir;
            it.doneMsg = A.plural(res.files.length, 'clip') + (extra.length ? ' · ' + extra.join(' · ') : '');
            if (aeStep && res.files.length) {
              progEv(it, { phase: 'ae', pct: 10 });
              // After Effects plays only the first audio track: for another picked track every clip goes in as a copy
              // with that track first (or with a WAV of it under the clip – ⚙ › After Effects › Audio track)
              let trackLabel = '';
              const ft = await L.fileTracks(it.src.path).catch(() => null);
              if (ft && ft.pick) {
                trackLabel = L.trackLabel(ft.tracks[ft.pick], ft.pick);
                for (let k = 0; k < res.clips.length && !run.stop; k++) {
                  progEv(it, { phase: 'ae', pct: 10 + 20 * k / res.clips.length });
                  const cl = res.clips[k];
                  try {
                    const t = await L.trackFor(cl.path, ft.pick, ft.tracks);
                    if (t.clip) { cl.clip = t.clip; cl.itemName = Core.path.basename(cl.path) + ' · ' + trackLabel; }
                    else if (c.ae === 'place') cl.wav = t.wav;
                  } catch (e) { /* that clip keeps its first track */ }
                }
              }
              progEv(it, { phase: 'ae', pct: 30 });
              // the clips get the source's color as their AE label (clip label, else its folder's)
              const srcA = L.assetForFile(it.src.path);
              const label = L.settings.aeLabels !== false && srcA ? (L.info(srcA).label || Core.labelId(srcA.cfg && srcA.cfg.label)) : 0;
              const r = await A.jsx('tfLib_sceneClips', { mode: c.ae, items: [{ src: it.src.ae && it.src.ae.comp ? it.src.ae : null, name, bin: Core.path.basename(dir), segs: A.segsForDir ? A.segsForDir(dir) : null, fps: d.fps, clips: res.clips, trackLabel, label }] });
              if (!r || !r.ok) throw new Error('After Effects: ' + ((r && r.error) || 'no answer'));
              if (r.msgs && r.msgs.length) A.toast(r.msgs.join(' | '), true);
              it.doneMsg += c.ae === 'place' ? ' · in the comp' : ' · imported';
            }
          } else {
            progEv(it, { phase: 'ae', pct: 30 });
            const r = await A.jsx('tfLib_sceneApply', { mode: c.out, items: [{ src: it.src.ae && it.src.ae.comp ? it.src.ae : null, path: it.src.path, segs: it.src.segs || null, name: it.src.name, ranges: plan.ranges, total: plan.total, fps: d.fps }] });
            if (!r || !r.ok) throw new Error((r && r.error) || 'After Effects did not answer');
            if (r.msgs && r.msgs.length) throw new Error(r.msgs.join(' | '));
            it.doneMsg = A.plural(plan.ranges.length, 'scene') + (c.out === 'split' ? ' – layer split' : ' – markers set') + (extra.length ? ' · ' + extra.join(' · ') : '');
          }
          run.cancel = null;
          it.doneMsg += ' · ' + fmtClock((Date.now() - it.prog.t0) / 1000);
          it.state = 'done'; it.pct = 100; run.ok++;
        } catch (err) {
          it.state = err.stopped ? 'stop' : 'err';
          it.msg = err.message;
          if (!err.stopped) run.fail++;
        }
        redraw(tab);
      }
    } finally { clearInterval(tick); }
    T.run = null;
    redraw(tab);
    A.toast('Scene cut: ' + A.plural(run.ok, 'video') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok && clips) L.scanAll();
  }
  function stopRun() {
    T.items.slowmo.forEach(x => { if (x.testJob) x.testJob.cancel(); });
    if (!T.run) return;
    T.run.stop = true;
    if (T.run.cancel) T.run.cancel();
  }
  function redraw(tab) { if (T.open && T.tab === tab) { drawItems(); drawPreview(); drawStart(); } }

  // the result into After Effects (import / add above the layer / replace the layer's footage)
  async function toAe(kind, items, extra) {
    const mode = O().ae[kind];
    if (mode === 'none' || !A.CEP.available) return;
    const r = await A.jsx('tfLib_toolResult', { mode, kind, tail: extra && extra.tail || 0, items: items.map(it => ({ path: it.out, name: Core.path.basename(it.out).replace(/\.[^.]+$/, ''), src: it.src.ae || null, segs: it.src.segs || null })) });
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return; }
    if (r.msgs && r.msgs.length) A.toast(r.msgs.join(' | '), true);
  }

  /* ================= Slow motion (AI frame interpolation for anime) ================= */
  const smItem = () => { const l = T.items.slowmo; return l.find(x => x.id === T.sel.slowmo) || l[0] || null; };
  const smOpts = () => { const c = O().sm; return { model: c.model, mode: c.mode, factor: +c.factor, fps: +c.fps, dup: +c.dup, codec: c.codec, scale: +c.scale, cuts: 'auto' }; };
  const num = v => (+v).toFixed(3).replace(/\.?0+$/, '');
  // seconds: "12.5", "1:02.5" – '' = not set
  const parseT = v => { v = String(v || '').trim().replace(',', '.'); if (!v) return null; const p = v.split(':').map(Number); return p.some(x => isNaN(x)) ? NaN : p.reduce((t, x) => t * 60 + x, 0); };
  // the part of an AE layer that is seen in the comp (seconds of its file) – null: the whole clip
  function layerRange(src) {
    const a = src.ae;
    if (!a || a.lin === undefined || a.remap || !(a.lsx > 0)) return null;
    const dur = src.dur || 0;
    const x = Math.max(0, (a.lin - a.lst) * 100 / a.lsx);
    let y = (a.lout - a.lst) * 100 / a.lsx;
    if (dur) y = Math.min(dur, y);
    if (!(y > x) || (x <= 0.01 && dur && y >= dur - 0.01)) return null;
    return { a: x, b: y, layer: true };
  }
  function smInfo(res) {
    return 'Frames ' + res.in + ' → ' + res.out + ' · ' + res.keys + ' drawings' + (res.dups ? ' (' + res.dups + ' repeats skipped)' : '') +
      (res.cuts ? ' · ' + A.plural(res.cuts, 'cut') : '') + (res.device === 'cpu' ? ' · on the CPU' : '') + ' · ' + fmtClock(res.secs);
  }
  // the preview: the clip to set In / Out on (or the test result) – while it runs: the live picture
  function smPreview(el) {
    const run = T.run && T.run.tab === 'slowmo' ? T.run.item : null;
    const it = run || smItem();
    T.smShown = it;
    if (!it) { smVideoOff(); el.classList.remove('on'); el.innerHTML = ''; return; }
    el.classList.add('on');
    if (run) {
      smVideoOff();
      el.innerHTML = it.live ? '<img src="' + esc(it.live) + '" alt=""><em>live</em>' : it.thumb ? '<img src="' + esc(it.thumb) + '" alt="">' : '<span>' + esc(it.src.name) + '</span>';
      return;
    }
    const view = it.test && it.view === 'test' ? 'test' : 'src';
    const url = view === 'test' ? Core.fileUrl(it.test.path) + '?t=' + it.test.t : it.src.type === 'video' ? Core.fileUrl(it.src.path) : '';
    const r = it.rng, k = it.test && it.test.mode === 'slow' ? it.test.factor : 1;
    el.innerHTML = '<div class="sm-pv"><div class="sm-stage">' +
      (url ? '<video id="smV" src="' + esc(url) + '" muted loop playsinline' + (view === 'src' ? ' controls' : ' autoplay') + '></video>' : '') +
      (it.thumb ? '<img id="smImg" src="' + esc(it.thumb) + '" alt=""' + (url ? ' hidden' : '') + '>' : url ? '' : '<span>' + esc(it.src.name) + '</span>') +
      (view === 'test' ? '<em>test · ' + (k > 1 ? 'plays ' + k + '× slower – like in AE' : esc(it.test.fps) + ' fps') + '</em>' : '') + '</div>' +
      '<div class="sm-bar">' +
      (view === 'src'
        ? '<button class="btn sm" data-act="smIn" data-tip="The part starts at the frame shown (key I)">In</button>' +
          '<input type="text" id="smInT" class="sm-t" value="' + (r ? fmtT(r.a) : '') + '" placeholder="start" data-tip="Start of the part – seconds or m:ss.s">' +
          '<span class="sm-dash">–</span>' +
          '<input type="text" id="smOutT" class="sm-t" value="' + (r && r.b ? fmtT(r.b) : '') + '" placeholder="end" data-tip="End of the part – seconds or m:ss.s">' +
          '<button class="btn sm" data-act="smOut" data-tip="The part ends at the frame shown (key O)">Out</button>' +
          '<button class="btn sm" data-act="smAll"' + (r ? '' : ' disabled') + ' data-tip="Render the whole clip">Whole clip</button>'
        : '<span class="sm-info">' + esc(it.test.info || '') + '</span>') +
      '<span class="sm-sp"></span>' +
      (it.test ? '<button class="btn sm" data-act="smView">' + (view === 'test' ? 'Original' : 'Test result') + '</button>' : '') +
      '<button class="btn sm pri" data-act="smTest"' + (T.run || it.testing ? ' disabled' : '') + ' data-tip="Renders ' + SM_TEST + ' s from In (or from where the clip stands) with these settings – check it before the whole clip">' + (it.testing ? 'Testing …' : 'Test ' + SM_TEST + ' s') + '</button>' +
      '</div>' + (it.testing ? '<div class="sm-tp"><i style="width:' + (it.testPct || 0) + '%"></i></div>' : '') + '</div>';
    bindSmVideo();
  }
  function bindSmVideo() {
    const v = $('#smV'), it = T.smShown;
    if (!v || v._b || !it) return;
    v._b = true;
    v.addEventListener('error', () => {
      v.hidden = true;
      const im = $('#smImg');
      if (im) im.hidden = false;
      const st = $('.sm-stage');
      if (st) st.insertAdjacentHTML('beforeend', '<small class="sm-no">This file can’t play here – type the times below.</small>');
    });
    v.addEventListener('loadedmetadata', () => {
      if (it.view === 'test' && it.test) { v.playbackRate = it.test.mode === 'slow' ? 1 / it.test.factor : 1; v.play().catch(() => {}); }
      else if (it.rng) { try { v.currentTime = it.rng.a; } catch (e) { /* ignore */ } }
    });
  }
  function smVideoOff() { const v = $('#smV'); if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ } } }
  function smRangeUi(it) {
    const a = $('#smInT'), b = $('#smOutT'), w = $('[data-act="smAll"]');
    if (a) a.value = it.rng ? fmtT(it.rng.a) : '';
    if (b) b.value = it.rng && it.rng.b ? fmtT(it.rng.b) : '';
    if (w) w.disabled = !it.rng;
  }
  function setRange(it, r) {
    const dur = it.src.dur || 0;
    if (r && dur && r.b) r.b = Math.min(r.b, dur);
    if (r && r.a <= 0.0001 && (!r.b || (dur && r.b >= dur - 0.0001))) r = null;
    if (r && r.b && !(r.b > r.a)) { A.toast('The end must be after the start.', true); r = it.rng; }
    it.rng = r ? { a: r.a, b: r.b || null } : null;
    const had = !!it.test;
    if (had) { L.removeFile(it.test.path); it.test = null; it.view = 'src'; }
    smRangeUi(it);
    drawItems();
    if (had) { const tb = $('[data-act="smView"]'); if (tb) tb.remove(); }
  }
  function smTyped(id, v) {
    const it = T.smShown || smItem();
    if (!it) return;
    const t = parseT(v);
    if (t !== null && !(t >= 0)) { A.toast('Times like 12.5 or 1:02.5', true); smRangeUi(it); return; }
    const r = it.rng ? { a: it.rng.a, b: it.rng.b } : { a: 0, b: null };
    if (id === 'smInT') r.a = t || 0; else r.b = t;
    setRange(it, r);
  }
  function smAct(act) {
    const it = T.smShown || smItem();
    if (!it) return;
    const v = $('#smV');
    if (act === 'smIn' || act === 'smOut') {
      if (!v || v.hidden || !(v.duration > 0) || (it.view === 'test' && it.test)) { if (!v || v.hidden) A.toast('This clip can’t play here – type the time into the field.', true); return; }
      const t = v.currentTime, r = it.rng ? { a: it.rng.a, b: it.rng.b || v.duration } : { a: 0, b: v.duration };
      if (act === 'smIn') { r.a = t; if (r.b <= t) r.b = Math.min(v.duration, t + SM_TEST); }
      else { r.b = t; if (r.a >= t) r.a = Math.max(0, t - SM_TEST); }
      setRange(it, r);
      return;
    }
    if (act === 'smAll') { setRange(it, null); return; }
    if (act === 'smView') { it.view = it.view === 'test' ? 'src' : 'test'; drawPreview(); return; }
    if (act === 'smTest') smTest(it);
  }
  // GMFSS Fortuna + RIFE: downloaded the first time (≈ 100 MB)
  async function smModels() {
    await loadModels();
    const m = modelInfo('slowmo');
    if (m && m.installed) return true;
    if (m && m.missing) { A.toast('Slow motion needs ' + m.missing + ' in the AI Python.', true); return false; }
    const note = $('#tlNote');
    if (note) { note.className = 'tl-note'; note.innerHTML = 'Downloading GMFSS Fortuna + RIFE 4.6 (≈ 100 MB, once) … <span class="mono" id="smDl"></span>'; }
    try {
      await L.aiModelCmd('download', 'vfi:gmfss', { onEv: e => { const x = $('#smDl'); if (x) x.textContent = e.msg || ''; } });
      T.modelsP = null; T.models = null;
      await loadModels();
      return true;
    } catch (e) { A.toast('Download of the slow motion models failed: ' + e.message, true); return false; }
    finally { if (T.open && T.tab === 'slowmo') drawNote(await checkEngine()); }
  }
  async function smTest(it) {
    if (T.run || it.testing) return;
    const st = await checkEngine();
    if (!st || !st.torch) { drawNote(st); A.toast('The AI isn’t set up yet – see the note above.', true); return; }
    const v = $('#smV');
    const from = it.rng ? it.rng.a : v && !v.hidden && v.currentTime > 0 ? v.currentTime : 0;
    it.testing = true; it.testPct = 0;
    drawPreview();
    let tmp = null;
    const o = O().sm;
    try {
      if (!(await smModels())) return;
      const prep = await L.toolInput(it.src, L.toolsTmp());
      tmp = prep.tmp;
      const out = Core.path.join(L.toolsTmp(), 'slowmo-test-' + it.id + '-' + Date.now().toString(36) + '.mp4');
      const job = L.interpRun(prep.input, out, Object.assign(smOpts(), { startS: from, durS: SM_TEST, fast: true, codec: 'h264', audio: false }), ev => {
        if (ev.pct == null) return;
        it.testPct = ev.pct;
        const b = $('.sm-tp i');
        if (b) b.style.width = ev.pct + '%';
      });
      it.testJob = job;
      const res = await job.promise;
      if (it.test) L.removeFile(it.test.path);
      it.test = { path: out, t: Date.now(), mode: o.mode, factor: +o.factor, fps: num(res.fps), info: 'Test from ' + fmtT(from) + ' · ' + smInfo(res) };
      it.view = 'test';
    } catch (e) { if (!e.stopped) A.toast('Test: ' + e.message, true); }
    finally {
      it.testing = false; it.testJob = null;
      if (tmp) L.removeFile(tmp);
      if (T.open && T.tab === 'slowmo') drawPreview();
    }
  }
  async function runSlowmo() {
    const tab = 'slowmo', o = O();
    const todo = T.items[tab].filter(x => x.state !== 'done');
    if (!todo.length) { A.toast(T.items[tab].length ? 'Everything is done – add more clips.' : 'Add clips first.', true); return; }
    if (T.items[tab].some(x => x.testing)) { A.toast('A test is still running.', true); return; }
    const st = await checkEngine();
    if (!st || !st.torch) { drawNote(st); A.toast('The AI isn’t set up yet – see the note above.', true); return; }
    if (!(await smModels())) return;
    const slow = o.sm.mode !== 'fps', k = slow ? +o.sm.factor : 1;
    const suffix = slow ? '_slow' + o.sm.factor + 'x' : '_' + o.sm.fps + 'fps', ext = o.sm.codec === 'h264' ? '.mp4' : '.mov';
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0 };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.live = ''; });
    drawStart();
    for (const it of todo) {
      if (run.stop) break;
      run.item = it;
      it.state = 'run'; it.pct = 0; it.msg = 'Preparing …';
      redraw(tab);
      let tmp = null;
      const live = Core.path.join(L.toolsTmp(), 'slowmo-live-' + it.id + '.jpg');
      try {
        const target = await L.toolTarget(it.src, 'slowmo', { where: o.where, dir: o.dir, suffix, ext });
        const prep = await L.toolInput(it.src, L.toolsTmp());
        tmp = prep.tmp;
        if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
        const r = it.rng, dur = it.src.dur || 0, startS = r ? r.a : 0;
        let durS = r && r.b ? r.b - r.a : 0;
        // a layer's part: a few frames more, so its last drawings have a next one to move to (AE trims them)
        if (durS && r.layer) durS += 0.3;
        if (durS && dur && startS + durS >= dur) durS = 0;
        const t0 = Date.now();
        const job = L.interpRun(prep.input, target, Object.assign(smOpts(), { startS, durS, audio: !slow, live }), ev => {
          if (ev.preview) { it.live = Core.fileUrl(ev.preview) + '?t=' + Date.now(); if (T.tab === tab && T.run && T.run.item === it) drawPreview(); return; }
          const el = (Date.now() - t0) / 1000;
          it.pct = ev.pct;
          it.msg = ev.msg + (ev.pct > 12 && ev.pct < 100 && el > 6 ? ' · about ' + fmtClock(el * (100 - ev.pct) / ev.pct) + ' left' : '');
          if (T.tab === tab) { const row = $('#tlList .tl-it[data-id="' + it.id + '"]'); if (row) { const b = $('.tl-pg i', row), m = $('.tl-st small', row); if (b) b.style.width = it.pct + '%'; if (m) m.textContent = it.msg; } }
        });
        run.cancel = job.cancel;
        const res = await job.promise;
        run.cancel = null;
        it.out = target; it.res = res;
        it.doneMsg = smInfo(res);
        it.state = 'done'; it.pct = 100; run.ok++;
        await smToAe(it, res, k);
      } catch (err) {
        it.state = err.stopped ? 'stop' : 'err';
        it.msg = err.message;
        if (!err.stopped) run.fail++;
      } finally {
        if (tmp) L.removeFile(tmp);
        L.removeFile(live);
        it.live = '';
      }
      redraw(tab);
    }
    T.run = null;
    redraw(tab);
    A.toast((slow ? 'Slow motion' : 'Smoother') + ': ' + A.plural(run.ok, 'clip') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok) L.scanAll();
  }
  // into After Effects: replace / add above the layer with Time Stretch k × 100 %, starting on the same frame
  async function smToAe(it, res, k) {
    const mode = O().ae.slowmo;
    if (mode === 'none' || !A.CEP.available) return;
    const r = await A.jsx('tfLib_slowmoResult', { mode, items: [{ path: it.out, name: Core.path.basename(it.out).replace(/\.[^.]+$/, ''), src: it.src.ae || null, segs: it.src.segs || null, k, a: res.start_s, dur: res.dur, fps: res.fps }] });
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return; }
    if (r.msgs && r.msgs.length) A.toast(r.msgs.join(' | '), true);
    else if (r.cfps) A.toast('The comp runs at ' + num(r.cfps) + ' fps – set it to ' + num(res.fps) + ' fps (Composition Settings) to see the smoother motion.');
  }

  /* ================= Sound in space ================= */
  /* Presets. Building blocks for Advanced: what plays the sound (a device, or what muffles it) and the room around
     it. Simple has "looks" made of them: device + room + where the sound is – e.g. "TV" is a TV three metres away in
     a living room. */
  const SPEAKERS = {
    'Natural': { hp: 20, lp: 20000, pkF: 1000, pkG: 0, drive: 0, comp: 0, noise: 0, mono: false },
    'Phone call': { hp: 400, lp: 3200, pkF: 1200, pkG: 7, drive: 25, comp: 70, noise: 5, mono: true },
    'Smartphone': { hp: 550, lp: 9000, pkF: 2500, pkG: 5, drive: 10, comp: 45, noise: 0, mono: true },
    'Laptop': { hp: 250, lp: 11000, pkF: 3000, pkG: 3, drive: 5, comp: 40, noise: 0, mono: false },
    'TV': { hp: 150, lp: 7500, pkF: 2500, pkG: 3, drive: 8, comp: 40, noise: 0, mono: true },
    'Old radio': { hp: 450, lp: 3200, pkF: 1500, pkG: 6, drive: 35, comp: 60, noise: 20, mono: true },
    'Pocket radio': { hp: 300, lp: 4500, pkF: 1800, pkG: 4, drive: 20, comp: 50, noise: 10, mono: true },
    'Walkie-talkie': { hp: 600, lp: 2600, pkF: 1800, pkG: 10, drive: 65, comp: 85, noise: 30, mono: true },
    'Megaphone': { hp: 700, lp: 4000, pkF: 2000, pkG: 9, drive: 55, comp: 75, noise: 5, mono: true },
    'Gramophone': { hp: 500, lp: 4000, pkF: 1400, pkG: 6, drive: 15, comp: 30, noise: 45, mono: true },
    'Through a door': { hp: 40, lp: 1400, pkF: 500, pkG: 2, drive: 0, comp: 15, noise: 0, mono: true },
    'Through a wall': { hp: 20, lp: 500, pkF: 400, pkG: 3, drive: 0, comp: 20, noise: 0, mono: true },
    'Underwater': { hp: 20, lp: 750, pkF: 400, pkG: 5, drive: 0, comp: 35, noise: 4, mono: true }
  };
  const SP_GROUPS = [['Device', ['Natural', 'Phone call', 'Smartphone', 'Laptop', 'TV', 'Old radio', 'Pocket radio', 'Walkie-talkie', 'Megaphone', 'Gramophone']],
    ['Muffled', ['Through a door', 'Through a wall', 'Underwater']]];
  const ROOMS = {
    'Dry': { rt: 0.2, damp: 50, pre: 0, wet: 0 },
    'Car': { rt: 0.15, damp: 80, pre: 1, wet: 15 },
    'Small room': { rt: 0.4, damp: 60, pre: 4, wet: 22 },
    'Living room': { rt: 0.5, damp: 70, pre: 6, wet: 20 },
    'Office': { rt: 0.6, damp: 55, pre: 8, wet: 18 },
    'Bathroom': { rt: 1.1, damp: 20, pre: 5, wet: 38 },
    'Hallway': { rt: 1.4, damp: 40, pre: 15, wet: 34 },
    'Stairwell': { rt: 1.8, damp: 25, pre: 12, wet: 40 },
    'Tunnel': { rt: 2.0, damp: 35, pre: 10, wet: 42 },
    'Concert hall': { rt: 2.2, damp: 45, pre: 28, wet: 36 },
    'Warehouse': { rt: 2.4, damp: 30, pre: 30, wet: 40 },
    'Arena': { rt: 3.0, damp: 35, pre: 45, wet: 40 },
    'Church': { rt: 3.4, damp: 40, pre: 35, wet: 45 },
    'Cave': { rt: 2.8, damp: 55, pre: 40, wet: 50 },
    'Street': { rt: 0.6, damp: 60, pre: 18, wet: 12 },
    'Open field': { rt: 0.3, damp: 75, pre: 25, wet: 5 }
  };
  /* Looks (Simple): [name, what it sounds like, { sp: device, amt: its strength, rm: room, wet: how much room,
     d: metres away, dir: degrees (0 in front, 90 right, -90 left), far: how much distance dulls it }] */
  const SND_LOOKS = [
    ['Device', [
      ['Phone call', 'The voice on the other end of a call', { sp: 'Phone call', rm: 'Dry', wet: 0, d: 0.3 }],
      ['Speakerphone', 'A phone lying on the table', { sp: 'Smartphone', rm: 'Small room', wet: 24, d: 1.2, dir: 25 }],
      ['Radio', 'An old radio in the room', { sp: 'Old radio', rm: 'Living room', wet: 20, d: 2.5, dir: -35 }],
      ['TV', 'A TV across the room', { sp: 'TV', rm: 'Living room', wet: 26, d: 3.5 }],
      ['Walkie-talkie', 'Radio talk, crackling', { sp: 'Walkie-talkie', rm: 'Dry', wet: 0, d: 0.5 }],
      ['Megaphone', 'Shouted through a megaphone, outside', { sp: 'Megaphone', rm: 'Street', wet: 22, d: 10 }],
      ['Announcement', 'Loudspeakers in a station or an arena', { sp: 'Megaphone', amt: 55, rm: 'Arena', wet: 40, d: 25, far: 30 }],
      ['Record player', 'Old music from a gramophone', { sp: 'Gramophone', rm: 'Living room', wet: 18, d: 2, dir: 20 }]
    ]],
    ['Place', [
      ['Next room', 'Behind the wall', { sp: 'Through a wall', rm: 'Small room', wet: 28, d: 3, dir: 60 }],
      ['Behind a door', 'Muffled, close by', { sp: 'Through a door', rm: 'Small room', wet: 22, d: 2, dir: -40 }],
      ['Car', 'Inside a car', { rm: 'Car', wet: 15, d: 0.8, dir: -30 }],
      ['Bathroom', 'Tiles, a short echo', { rm: 'Bathroom', wet: 38, d: 1.5 }],
      ['Stairwell', 'Hard walls, a long echo', { rm: 'Stairwell', wet: 40, d: 4 }],
      ['Tunnel', 'Round and booming', { rm: 'Tunnel', wet: 42, d: 6 }],
      ['Big hall', 'A hall or a theatre', { rm: 'Concert hall', wet: 36, d: 8 }],
      ['Church', 'High and ringing', { rm: 'Church', wet: 45, d: 10 }],
      ['Cave', 'Deep echo', { rm: 'Cave', wet: 50, d: 6 }],
      ['Street', 'Outside between houses', { rm: 'Street', wet: 14, d: 8 }],
      ['Far away', 'Outside, across a field', { rm: 'Open field', wet: 8, d: 40, far: 85 }],
      ['Underwater', 'Below the surface', { sp: 'Underwater', rm: 'Small room', wet: 15, d: 1 }]
    ]],
    ['Mood', [
      ['As it is', 'The sound itself, a little in front of you', { rm: 'Dry', wet: 0, d: 1.5 }],
      ['Thoughts', 'An inner voice – close, with a little room', { rm: 'Small room', wet: 14, d: 0.4 }],
      ['Flashback', 'A memory – old and echoing', { sp: 'Gramophone', amt: 40, rm: 'Church', wet: 46, d: 3 }],
      ['Dream', 'Soft and floating', { sp: 'Through a door', amt: 35, rm: 'Concert hall', wet: 55, d: 4 }]
    ]]
  ];
  const LOOK = Object.create(null);
  SND_LOOKS.forEach(g => g[1].forEach(l => { LOOK[l[0]] = Object.assign({ sp: 'Natural', amt: 100, d: 1.5, dir: 0, far: 60 }, l[2], { tip: l[1] }); }));
  const F = {
    hz: v => v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : Math.round(v) + ' Hz',
    db: v => (v > 0.0001 ? '+' : '') + v.toFixed(1) + ' dB', pc: v => Math.round(v) + ' %', s: v => v.toFixed(2) + ' s', ms: v => Math.round(v) + ' ms',
    m: v => (v > 0.0001 ? '+' : '') + v.toFixed(1) + ' m'
  };
  const P = {
    hp: { l: 'Low cut', min: 20, max: 1200, log: 1, f: 'hz', g: 'r' },
    lp: { l: 'High cut', min: 300, max: 20000, log: 1, f: 'hz', g: 'r' },
    pkF: { l: 'Mid frequency', min: 400, max: 5000, log: 1, f: 'hz', g: 'r' },
    pkG: { l: 'Mid boost', min: -6, max: 12, step: 0.5, f: 'db', g: 'r' },
    drive: { l: 'Distortion', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    comp: { l: 'Compression', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    noise: { l: 'Hiss & crackle', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    pan: { l: 'Stereo width', min: 0, max: 100, step: 1, f: 'pc', g: 'p', only: 'st' },
    dist: { l: 'Quieter with distance', min: 0, max: 100, step: 1, f: 'pc', g: 'p' },
    air: { l: 'Duller with distance', min: 0, max: 100, step: 1, f: 'pc', g: 'p' },
    rt: { l: 'How long the room rings', min: 0.1, max: 4, step: 0.05, f: 's', g: 'h' },
    damp: { l: 'Soft walls (duller ring)', min: 0, max: 100, step: 1, f: 'pc', g: 'h' },
    pre: { l: 'Size (delay before the ring)', min: 0, max: 80, step: 1, f: 'ms', g: 'h' },
    // the two that are on the main page (g 's'): how much of the room, and how loud
    wet: { l: 'How much room you hear', min: 0, max: 100, step: 1, f: 'pc', g: 's' },
    vol: { l: 'Volume', min: -24, max: 12, step: 0.5, f: 'db', g: 's' }
  };
  const RANGES = [['5', '5 m'], ['10', '10 m'], ['25', '25 m'], ['50', '50 m'], ['100', '100 m']];
  const SDEF = Object.assign({}, SPEAKERS['Natural'], ROOMS['Small room'], {
    x: 1.5, y: 1.5, h: 0, pan: 70, dist: 60, air: 40, vol: 0, mode: 'st', loop: true, bits: 24, range: 10, doppler: true, tail: 'cut',
    sp: 'Natural', rm: 'Small room', animate: false, smooth: true, keys: [],
    amt: 100,      // how strongly "what plays it" colors the sound (0 = natural … 100 = the full preset)
    ui: 'simple',  // simple | adv
    look: 'As it is', str: 100,   // Simple: the look, and how strong it is
    det: ''        // Advanced: the sections whose details are open (letters p r h o)
  });
  // sliders that can be animated (the others rebuild the reverb or the distortion curve)
  const ANIM = ['hp', 'lp', 'pkF', 'pkG', 'comp', 'noise', 'pan', 'dist', 'air', 'pre', 'wet', 'vol'];
  const SND = { S: null, ctx: null, ch: null, buf: null, src: null, nsrc: null, startAt: 0, off: 0, playing: false, peaks: null, file: null, rec: false, recLast: -1, ksel: new Set(), busy: false, irT: 0, raf: 0, drag: null };

  function SS() {
    if (SND.S) return SND.S;
    const o = O().snd || {};
    const S = Object.assign({}, SDEF);
    for (const k in SDEF) if (typeof o[k] === typeof SDEF[k] && k !== 'keys') S[k] = o[k];
    if (Object.keys(o).length && o.look === undefined) S.look = '';   // saved before there were looks: its own mix
    if (S.look && !LOOK[S.look]) S.look = '';
    S.keys = [];
    S.pa = {}; // slider k is animated
    S.pk = {}; // its keyframes [{ t, v }]
    SND.S = S;
    return S;
  }
  let sndSaveT = 0;
  function sndSave() {
    clearTimeout(sndSaveT);
    sndSaveT = setTimeout(() => { const S = SS(), c = {}; for (const k in SDEF) if (k !== 'keys') c[k] = S[k]; O().snd = c; L.saveSettings(); }, 400);
  }

  /* ---- DSP: speaker → distance/air → direction → room ---- */
  const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  function geo(o) {
    const hd = Math.hypot(o.x, o.y), d = Math.max(0.5, Math.hypot(hd, o.h)), az = Math.atan2(o.x, o.y), el = Math.atan2(o.h, hd), se = Math.sin(el);
    const gain = Math.pow(1 / d, o.dist / 100), behind = Math.max(0, -Math.cos(az)) * Math.cos(el);
    return {
      d, az, el, up: Math.max(0, se), dn: Math.max(0, -se), gain, db: 20 * Math.log10(gain),
      air: 20000 * Math.exp(-d * 0.045 * o.air / 100), rearF: 20000 * Math.pow(0.25, behind),
      pan: Math.sin(az) * Math.cos(el) * o.pan / 100
    };
  }
  const curves = {};
  function curve(dr) {
    const k = 1 + dr * 29, key = Math.round(k * 10);
    if (curves[key]) return curves[key];
    const n = 2048, c = new Float32Array(n), m = Math.pow(k, 0.6);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / m; }
    return (curves[key] = c);
  }
  function makeIR(c, rt, damp) {
    const sr = c.sampleRate, len = Math.max(0.12, rt * 1.25) * sr | 0, b = c.createBuffer(2, len, sr), dm = damp / 100, er = 0.006 + Math.min(0.05, rt * 0.03);
    for (let chn = 0; chn < 2; chn++) {
      const d = b.getChannelData(chn), r = rng(11 + chn * 97), f0 = 16000 - 11000 * dm, k = (1 + dm * 5) / rt * 1.5;
      let y = 0;
      for (let i = 0; i < len; i++) { const t = i / sr, fc = Math.max(300, f0 * Math.exp(-t * k)), a = 1 - Math.exp(-2 * Math.PI * fc / sr); y += a * ((r() * 2 - 1) - y); d[i] = y * Math.exp(-6.9 * t / rt) * Math.min(1, t / 0.006); }
      for (let j = 0; j < 10; j++) { const t = 0.002 + r() * er, i = t * sr | 0; if (i < len) d[i] += (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.6) * Math.exp(-6.9 * t / rt); }
    }
    return b;
  }
  function makeNoise(c) {
    const sr = c.sampleRate, n = sr * 6 | 0, b = c.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(7);
    let p = 0, cr = 0;
    for (let i = 0; i < n; i++) { const w = r() * 2 - 1; p = 0.97 * p + 0.03 * w; if (r() < 6 / sr) cr = (0.1 + r() * 0.9) * (r() < 0.5 ? -1 : 1); d[i] = (w * 0.35 + p * 1.2 + cr) * 0.5; cr *= 0.86; }
    return b;
  }
  function buildChain(c) {
    const g = () => c.createGain(), bq = (t, q) => { const f = c.createBiquadFilter(); f.type = t; f.Q.value = q; return f; };
    const n = {
      in: g(), dop: c.createDelay(1), mono: g(), noiseG: g(), hp: bq('highpass', 0.54), hp2: bq('highpass', 1.31), lp: bq('lowpass', 0.54), lp2: bq('lowpass', 1.31),
      pk: bq('peaking', 0.9), ws: c.createWaveShaper(), comp: c.createDynamicsCompressor(), dist: g(), air: bq('lowpass', 0.707), rear: bq('lowpass', 0.707),
      elUp: bq('peaking', 1.2), elDn: bq('highshelf', 0.707), stP: c.createStereoPanner(), stG: g(), hr: c.createPanner(), hrG: g(),
      send: g(), pre: c.createDelay(0.2), conv: c.createConvolver(), wet: g(), mix: g(), lim: c.createDynamicsCompressor(), out: g()
    };
    n.mono.channelCountMode = 'explicit'; n.mono.channelInterpretation = 'speakers'; n.ws.oversample = '4x';
    n.comp.knee.value = 12; n.comp.attack.value = 0.004; n.comp.release.value = 0.18;
    n.lim.threshold.value = -1.5; n.lim.knee.value = 0; n.lim.ratio.value = 20; n.lim.attack.value = 0.002; n.lim.release.value = 0.12;
    n.hr.panningModel = 'HRTF'; n.hr.distanceModel = 'linear'; n.hr.rolloffFactor = 0;
    n.elUp.frequency.value = 8000; n.elDn.frequency.value = 3500;
    const line = (...a) => a.reduce((x, y) => (x.connect(y), y));
    line(n.in, n.dop, n.mono, n.hp, n.hp2, n.lp, n.lp2, n.pk, n.ws, n.comp, n.dist, n.air, n.rear, n.elUp, n.elDn, n.stP, n.stG, n.mix);
    n.noiseG.connect(n.hp);
    line(n.elDn, n.hr, n.hrG, n.mix);
    line(n.comp, n.send, n.pre, n.conv, n.wet, n.mix);
    line(n.mix, n.lim, n.out);
    let lastDrive = -1;
    // how: 'set' (now), 'live' (glide while playing) or a time (automation for the export)
    n.apply = (o, how, anim) => {
      const ny = c.sampleRate / 2 - 100;
      const set = (p, v) => {
        if (how === 'live') p.setTargetAtTime(v, c.currentTime, 0.03);
        else if (typeof how === 'number') p.linearRampToValueAtTime(v, how);
        else p.value = v;
      };
      // automation (a time) only touches what is animated
      const num = typeof how === 'number', w = k => !num || (anim && anim.has(k));
      if (!num) {
        n.mono.channelCount = o.mono ? 1 : 2;
        if (o.drive !== lastDrive) { n.ws.curve = o.drive > 0 ? curve(o.drive / 100) : null; lastDrive = o.drive; }
      }
      const hp = Math.min(o.hp, ny), lp = Math.min(o.lp, ny);
      if (w('hp')) { set(n.hp.frequency, hp); set(n.hp2.frequency, hp); }
      if (w('lp')) { set(n.lp.frequency, lp); set(n.lp2.frequency, lp); }
      if (w('pkF')) set(n.pk.frequency, o.pkF);
      if (w('pkG')) set(n.pk.gain, o.pkG);
      if (w('comp')) { const a = o.comp / 100; set(n.comp.threshold, -40 * a); set(n.comp.ratio, 1 + 7 * a); }
      if (w('noise')) set(n.noiseG.gain, Math.pow(o.noise / 100, 2) * 0.25);
      if (w('pre')) set(n.pre.delayTime, o.pre / 1000);
      if (w('wet')) set(n.wet.gain, o.wet / 100 * 0.9);
      if (w('vol')) set(n.out.gain, Math.pow(10, o.vol / 20));
      // what changes with the position (animated)
      const q = geo(o), bin = o.mode === 'bin';
      set(n.dop.delayTime, o.doppler ? Math.min(0.99, q.d / 343) : 0);
      set(n.dist.gain, q.gain); set(n.air.frequency, Math.min(ny, q.air)); set(n.rear.frequency, bin ? ny : Math.min(ny, q.rearF));
      const ek = bin ? 0.5 : 1; set(n.elUp.gain, 9 * q.up * ek); set(n.elDn.gain, -9 * q.dn * ek);
      set(n.stP.pan, q.pan); set(n.stG.gain, bin ? 0 : 1); set(n.hrG.gain, bin ? 1 : 0);
      let x = o.x, y = o.h, z = -o.y;
      if (Math.hypot(x, y, z) < 0.05) z = -0.05;
      if (n.hr.positionX) { set(n.hr.positionX, x); set(n.hr.positionY, y); set(n.hr.positionZ, z); }
      else n.hr.setPosition(x, y, z);
    };
    return n;
  }

  /* ---- animation: position keyframes { t, x, y, h } ---- */
  function posAt(t) {
    const S = SS(), K = S.keys;
    if (!S.animate || !K.length) return { x: S.x, y: S.y, h: S.h };
    if (t <= K[0].t) return { x: K[0].x, y: K[0].y, h: K[0].h };
    const n = K.length - 1;
    if (t >= K[n].t) return { x: K[n].x, y: K[n].y, h: K[n].h };
    let i = 0;
    while (i < n && K[i + 1].t < t) i++;
    const a = K[i], b = K[i + 1], u = (t - a.t) / Math.max(1e-6, b.t - a.t);
    if (!S.smooth) return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, h: a.h + (b.h - a.h) * u };
    // Catmull-Rom through the keys (smooth curves, passes every key)
    const p0 = K[Math.max(0, i - 1)], p3 = K[Math.min(n, i + 2)];
    const cr = (k) => {
      const m1 = (b[k] - p0[k]) / Math.max(1e-6, b.t - p0.t) * (b.t - a.t), m2 = (p3[k] - a[k]) / Math.max(1e-6, p3.t - a.t) * (b.t - a.t);
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * m2;
    };
    return { x: cr('x'), y: cr('y'), h: cr('h') };
  }
  // slider values in slider space (log for frequencies), so a sweep sounds even
  const sc = (k, v) => { const p = P[k]; return p.log ? 1000 * Math.log(v / p.min) / Math.log(p.max / p.min) : v; };
  const unsc = (k, x) => { const p = P[k]; x = Math.max(p.log ? 0 : p.min, Math.min(p.log ? 1000 : p.max, x)); return p.log ? p.min * Math.pow(p.max / p.min, x / 1000) : x; };
  function interp1(K, t, smooth) {
    if (t <= K[0].t) return K[0].s;
    const n = K.length - 1;
    if (t >= K[n].t) return K[n].s;
    let i = 0;
    while (i < n && K[i + 1].t < t) i++;
    const a = K[i], b = K[i + 1], u = (t - a.t) / Math.max(1e-6, b.t - a.t);
    if (!smooth) return a.s + (b.s - a.s) * u;
    const p0 = K[Math.max(0, i - 1)], p3 = K[Math.min(n, i + 2)];
    const m1 = (b.s - p0.s) / Math.max(1e-6, b.t - p0.t) * (b.t - a.t), m2 = (p3.s - a.s) / Math.max(1e-6, p3.t - a.t) * (b.t - a.t);
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a.s + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * b.s + (u3 - u2) * m2;
  }
  const isAnim = k => { const S = SS(); return !!(S.pa[k] && S.pk[k] && S.pk[k].length); };
  function pVal(k, t) {
    const S = SS();
    if (!isAnim(k)) return S[k];
    return unsc(k, interp1(S.pk[k].map(x => ({ t: x.t, s: sc(k, x.v) })), t, S.smooth));
  }
  const animSet = () => new Set(ANIM.filter(isAnim));
  const anyAnim = () => { const S = SS(); return (S.animate && S.keys.length > 0) || ANIM.some(isAnim); };
  function stateAt(t) {
    const o = Object.assign({}, SS(), posAt(t));
    ANIM.forEach(k => { if (isAnim(k)) o[k] = pVal(k, t); });
    return o;
  }
  function setKey(t, p) {
    const S = SS(), K = S.keys, fr = 1 / 30;
    let k = K.find(x => Math.abs(x.t - t) < fr);
    if (k) Object.assign(k, { x: p.x, y: p.y, h: p.h });
    else { k = { t: Math.max(0, t), x: p.x, y: p.y, h: p.h }; K.push(k); K.sort((a, b) => a.t - b.t); }
    return k;
  }
  function setPKey(k, t, v) {
    const S = SS(), K = S.pk[k] || (S.pk[k] = []), fr = 1 / 30;
    let x = K.find(y => Math.abs(y.t - t) < fr);
    if (x) x.v = v;
    else { x = { t: Math.max(0, t), v, p: k }; K.push(x); K.sort((a, b) => a.t - b.t); }
    return x;
  }
  /* What plays it, at a strength: 0 % is the natural sound, 100 % the full preset – everything in between is
     mixed slider by slider (frequencies in slider space, so 50 % sounds like half-way). */
  function applySpeaker(name) {
    const S = SS(), pr = SPEAKERS[name], nat = SPEAKERS['Natural'];
    if (!pr) return;
    const u = Math.max(0, Math.min(1, S.amt / 100));
    Object.keys(pr).forEach(k => {
      if (!P[k]) return;
      const v = unsc(k, sc(k, nat[k]) + (sc(k, pr[k]) - sc(k, nat[k])) * u);
      setParam(k, P[k].log ? Math.round(v) : Math.round(v / P[k].step) * P[k].step);
    });
    S.mono = !!pr.mono && u >= 0.35;
    S.sp = name;
  }
  /* A look (Simple): device, room and where the sound is. Strength scales device and room together –
     0 % is the sound as it is, 100 % the full look. */
  function applyLookMix() {
    const S = SS(), lk = LOOK[S.look];
    if (!lk) return;
    const k = Math.max(0, Math.min(1, S.str / 100));
    S.amt = Math.round(lk.amt * k);
    applySpeaker(lk.sp);
    const pr = ROOMS[lk.rm] || ROOMS['Dry'];
    Object.keys(pr).forEach(q => { if (P[q]) setParam(q, q === 'wet' ? Math.round(lk.wet * k) : pr[q]); });
    S.rm = lk.rm;
  }
  function applyLook(name) {
    const S = SS(), lk = LOOK[name];
    if (!lk) return;
    S.look = name;
    applyLookMix();
    applyFar(lk.far);
    if (!(S.animate && S.keys.length)) setPolar(lk.d, lk.dir, 0);
  }
  // where the sound is, as distance (m) and direction (degrees: 0 in front, 90 right, -90 left, ±180 behind)
  function setPolar(d, deg, h) {
    const S = SS(), r = deg * Math.PI / 180;
    d = Math.max(0.3, Math.min(100, d));
    S.range = [5, 10, 25, 50, 100].find(x => x >= d * 1.15) || 100;
    S.x = Math.round(d * Math.sin(r) * 100) / 100;
    S.y = Math.round(d * Math.cos(r) * 100) / 100;
    if (h !== undefined) S.h = h;
  }
  const distTo = v => Math.round(0.3 * Math.pow(100 / 0.3, v / 1000) * 10) / 10;           // slider 0–1000 -> 0.3–100 m
  const distFrom = d => Math.round(1000 * Math.log(Math.max(0.3, d) / 0.3) / Math.log(100 / 0.3));
  function dirWord(deg) {
    const a = Math.abs(deg);
    if (a <= 7) return 'in front';
    if (a >= 173) return 'behind';
    const side = deg > 0 ? 'right' : 'left';
    if (Math.abs(a - 90) <= 7) return side;
    return (a < 90 ? 'front ' : 'back ') + side + ' (' + Math.round(a) + '°)';
  }
  // one control for "far away sounds different": quieter, and duller (two thirds as much)
  function applyFar(v) {
    v = Math.max(0, Math.min(100, Math.round(v)));
    setParam('dist', v);
    setParam('air', Math.round(v * 2 / 3));
  }
  // a slider moved / a preset picked: a keyframe at the playhead if that slider is animated
  function setParam(k, v) {
    const S = SS();
    if (S.pa[k]) setPKey(k, sndPos(), v);
    S[k] = v;
  }
  function toggleSw(k) {
    const S = SS(), t = sndPos();
    if (S.pa[k]) {
      S[k] = pVal(k, t);
      (S.pk[k] || []).forEach(x => SND.ksel.delete(x));
      delete S.pk[k];
      S.pa[k] = false;
    } else {
      S.pa[k] = true;
      S.pk[k] = [];
      setPKey(k, t, S[k]);
    }
    sndSync(); sndKeys(); changed(k);
  }
  // every keyframe as { lane, key } – position first, then the sliders
  function allKeys() {
    const S = SS(), out = [];
    if (S.animate) S.keys.forEach(k => out.push({ lane: 'pos', key: k }));
    ANIM.forEach(k => { if (S.pa[k]) (S.pk[k] || []).forEach(x => out.push({ lane: k, key: x })); });
    return out;
  }
  function deleteKeys(set) {
    if (!set.size) return;
    const S = SS(), t = sndPos();
    const keepPos = posAt(t);
    S.keys = S.keys.filter(k => !set.has(k));
    if (!S.keys.length) { Object.assign(S, keepPos); S.animate = false; } // the last one gone: stays where it was
    ANIM.forEach(k => {
      if (!S.pk[k]) return;
      const v = pVal(k, t);
      S.pk[k] = S.pk[k].filter(x => !set.has(x));
      if (!S.pk[k].length) S[k] = v;
    });
    set.forEach(x => SND.ksel.delete(x));
    afterKeys();
  }

  /* ---- playback ---- */
  function sndEnsure() {
    if (SND.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    SND.ctx = new C();
    SND.ch = buildChain(SND.ctx);
    SND.mainG = SND.ctx.createGain(); SND.bypG = SND.ctx.createGain(); SND.bypG.gain.value = 0;
    SND.ch.out.connect(SND.mainG); SND.mainG.connect(SND.ctx.destination); SND.bypG.connect(SND.ctx.destination);
    SND.ch.conv.buffer = makeIR(SND.ctx, SS().rt, SS().damp);
    SND.ch.apply(stateAt(SND.off), 'set');
    SND.noise = makeNoise(SND.ctx);
  }
  const sndPos = () => {
    if (!SND.buf) return 0;
    if (!SND.playing) return SND.off;
    let p = SND.ctx.currentTime - SND.startAt;
    if (SS().loop) p %= SND.buf.duration;
    return Math.max(0, Math.min(p, SND.buf.duration));
  };
  function sndStopNodes() {
    SND.playing = false;
    for (const s of [SND.src, SND.nsrc]) if (s) { s.onended = null; try { s.stop(); } catch (e) { /* ignore */ } }
    SND.src = SND.nsrc = null;
    cancelAnimationFrame(SND.raf);
  }
  function sndPlay() {
    if (!SND.buf) return;
    sndEnsure();
    SND.ctx.resume();
    const c = SND.ctx;
    SND.src = c.createBufferSource(); SND.src.buffer = SND.buf; SND.src.loop = SS().loop;
    SND.src.connect(SND.ch.in); SND.src.connect(SND.bypG);
    SND.nsrc = c.createBufferSource(); SND.nsrc.buffer = SND.noise; SND.nsrc.loop = true; SND.nsrc.connect(SND.ch.noiseG);
    const t = c.currentTime + 0.03, o = SND.off >= SND.buf.duration - 0.01 ? 0 : SND.off;
    SND.ch.apply(stateAt(o), 'set');
    SND.src.start(t, o); SND.nsrc.start(t); SND.startAt = t - o; SND.playing = true;
    SND.src.onended = () => { if (SND.playing) { sndStopNodes(); SND.off = 0; recEnd(); sndUi(); } };
    sndUi();
    sndTick();
  }
  function sndPause() { SND.off = sndPos(); sndStopNodes(); recEnd(); sndUi(); }
  // recording over: nothing was dragged – then nothing moves
  function recEnd() { const S = SS(); SND.rec = false; if (S.animate && !S.keys.length) S.animate = false; sndKeys(); }
  function sndSeek(t) { const was = SND.playing; if (was) sndStopNodes(); SND.off = Math.max(0, Math.min(t, SND.buf ? SND.buf.duration : 0)); if (was) sndPlay(); else { if (SND.ch) SND.ch.apply(stateAt(SND.off), 'set'); sndUi(); sndMap(); sndSliders(SND.off); } }
  function setAB(on) {
    SND.ab = on;
    if (!SND.ctx) return;
    const t = SND.ctx.currentTime;
    SND.mainG.gain.setTargetAtTime(on ? 0 : 1, t, 0.02);
    SND.bypG.gain.setTargetAtTime(on ? 1 : 0, t, 0.02);
  }
  function sndTick() {
    const S = SS();
    if (SND.buf) {
      const p = sndPos(), f = p / SND.buf.duration * 100;
      const pl = $('#snPlayed'), ph = $('#snPh'), tm = $('#snTime');
      if (pl) pl.style.width = f + '%';
      if (ph) ph.style.left = 'calc(' + f + '% - 1px)';
      if (tm) tm.textContent = fmtT(p) + ' / ' + fmtT(SND.buf.duration);
      if (SND.playing) {
        // recording: the dragged position becomes keyframes while it plays
        if (SND.rec && SND.drag && S.animate) {
          if (p < SND.recLast) SND.recLast = -1; // looped
          if (SND.recLast < 0 || p - SND.recLast >= 1 / 15) {
            const from = SND.recLast < 0 ? p - 1e-3 : SND.recLast;
            S.keys = S.keys.filter(k => !(k.t > from && k.t <= p + 1e-4)); // the new movement replaces what was there
            S.keys.push({ t: p, x: S.x, y: S.y, h: S.h });
            S.keys.sort((a, b) => a.t - b.t);
            SND.recLast = p;
            sndKeys();
          }
        } else if (SND.rec) SND.recLast = -1;
        if (anyAnim()) {
          const st = stateAt(p);
          if (SND.rec && SND.drag) Object.assign(st, { x: S.x, y: S.y, h: S.h });
          SND.ch.apply(st, 'live');
          sndSliders(p);
        }
        sndMap(p);
      }
    }
    if (SND.playing) SND.raf = requestAnimationFrame(sndTick);
  }

  /* ---- loading ---- */
  async function sndLoad(x) {
    if (!x || !x.src) return;
    if (!x.src.audio) { A.toast('“' + x.src.name + '” has no sound.', true); return; }
    sndEnsure();
    if (SND.playing) sndPause();
    sndStatus('Loading ' + x.src.name + ' …');
    try {
      const w = await L.toolWav(x.src.path, L.toolsTmp());
      const b = await SND.ctx.decodeAudioData(L.readFileBuf(w.path));
      if (w.tmp) L.removeFile(w.tmp);
      if (x.src.mix) L.removeFile(x.src.path);   // a pre-comp's mix: it is in memory now
      SND.buf = b; SND.off = 0; SND.file = x.src; SND.peaks = peaksOf(b);
      const S0 = SS();
      S0.keys = []; S0.pk = {}; S0.pa = {}; SND.ksel.clear();
      sndStatus('');
      if (T.tab === 'sound') renderSound();
    } catch (e) { sndStatus(''); A.toast('Could not load the sound: ' + e.message, true); }
  }
  /* "After Effects": the selected layer – a clip, or a pre-comp, whose sound is mixed from its pieces first
     (host.jsx lists them, ffmpeg mixes them). The new WAV goes above that layer later, like for a clip. */
  async function sndFromAe() {
    const r = await A.jsx('tfLib_soundSource');
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return; }
    const x = r.item;
    if (!x) { A.toast(r.why || 'Select a layer with sound first.', true); return; }
    const ae = x.comp ? { comp: x.comp, layer: x.layer, lid: x.lid, layerName: x.layerName, item: x.item, lin: x.lin, lout: x.lout, lst: x.lst, lsx: x.lsx, remap: x.remap } : { item: x.item };
    if (x.kind === 'file') {
      const a = L.get(Core.normKey(x.path)), f = a ? fromAsset(a) : null;
      sndLoad({ src: Object.assign({ path: x.path, type: x.video ? 'video' : 'audio', name: String(x.name).replace(/\.[^.]+$/, ''), audio: !!x.audio, ae }, f ? { asset: f.src.asset, segs: f.src.segs } : {}) });
      return;
    }
    // a pre-comp
    if (SND.playing) sndPause();
    sndStatus('Mixing the sound of “' + x.name + '” …');
    let wav;
    try {
      wav = await L.compMix(x, L.toolsTmp(), (i, n) => { if (n > 1) sndStatus('Mixing the sound of “' + x.name + '” … ' + i + '/' + n); });
    } catch (e) { sndStatus(''); A.toast(x.name + ': ' + e.message, true); return; }
    sndStatus('');
    if (x.msgs && x.msgs.length) A.toast(x.name + ': ' + x.msgs.slice(0, 4).join(' · ') + (x.msgs.length > 4 ? ' · …' : ''), true);
    if (x.remap) A.toast('The pre-comp layer has time remapping – the new sound follows the pre-comp\'s own time, not the remapped one.', true);
    // where results go: next to the AE project (not into the temp folder the mix lies in)
    const name = String(x.name || 'Pre-comp');
    const home = x.proj ? Core.path.join(Core.path.dirname(x.proj), name + '.wav') : Core.path.join(L.userDocs(), name + '.wav');
    sndLoad({ src: { path: wav, type: 'audio', name, audio: true, mix: true, home, ae } });
  }
  function peaksOf(b) {
    const N = 1600, d0 = b.getChannelData(0), d1 = b.numberOfChannels > 1 ? b.getChannelData(1) : d0, st = Math.max(1, Math.floor(b.length / N)), p = new Float32Array(N * 2);
    let mx = 1e-6;
    for (let i = 0; i < N; i++) {
      let lo = 0, hi = 0;
      for (let j = i * st, e = Math.min(b.length, j + st); j < e; j++) { const v = (d0[j] + d1[j]) * 0.5; if (v < lo) lo = v; if (v > hi) hi = v; }
      p[2 * i] = lo; p[2 * i + 1] = hi; mx = Math.max(mx, -lo, hi);
    }
    for (let i = 0; i < p.length; i++) p[i] /= mx;
    return p;
  }
  function sndStatus(t) { const el = $('#snStatus'); if (el) el.textContent = t; }

  /* ---- export ---- */
  // how much longer than the clip the reverb (and the delay of far sounds) rings out
  function sndTail() {
    const S = SS();
    return S.wet > 0 ? Math.min(6, S.rt * 1.3 + S.pre / 1000 + 0.1) : 0.1;
  }
  async function sndRender() {
    const S = SS(), buf = SND.buf, sr = buf.sampleRate;
    // "Same as the clip": exactly as long as the sound it was made from – the reverb is faded out at the end
    const keep = S.tail === 'keep', tail = keep ? sndTail() : 0;
    const oc = new OfflineAudioContext(2, keep ? Math.ceil((buf.duration + tail) * sr) : buf.length, sr);
    const c2 = buildChain(oc);
    c2.conv.buffer = makeIR(oc, S.rt, S.damp);
    c2.apply(stateAt(0), 'set');
    if (anyAnim()) {
      const anim = animSet();
      c2.apply(stateAt(0), 0, anim); // start of the automation
      const dt = 1 / 60;
      for (let t = dt; t <= buf.duration + dt; t += dt) c2.apply(stateAt(t), t, anim);
    }
    c2.out.connect(oc.destination);
    const s = oc.createBufferSource(); s.buffer = buf; s.connect(c2.in); s.start(0);
    if (S.noise > 0) {
      const n = oc.createBufferSource(); n.buffer = makeNoise(oc); n.loop = true; n.connect(c2.noiseG); n.start(0); n.stop(buf.duration);
    }
    const r = await oc.startRendering();
    // a short fade at the very end, so the cut-off reverb doesn't click
    const nf = Math.min(r.length, Math.round(sr * (keep ? 0.25 : 0.04)));
    for (let c = 0; c < r.numberOfChannels; c++) {
      const d = r.getChannelData(c);
      for (let i = 0; i < nf; i++) d[r.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nf);
    }
    return r;
  }
  function encodeWav(a, bits) {
    const nc = a.numberOfChannels, n = a.length, by = bits / 8, bl = nc * by, out = new ArrayBuffer(44 + n * bl), v = new DataView(out);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * bl, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
    v.setUint32(24, a.sampleRate, true); v.setUint32(28, a.sampleRate * bl, true); v.setUint16(32, bl, true); v.setUint16(34, bits, true); w(36, 'data'); v.setUint32(40, n * bl, true);
    const cs = []; for (let i = 0; i < nc; i++) cs.push(a.getChannelData(i));
    let o = 44;
    for (let i = 0; i < n; i++) for (let ch = 0; ch < nc; ch++) {
      const s = Math.max(-1, Math.min(1, cs[ch][i]));
      if (bits === 16) { v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true); o += 2; }
      else { const x = Math.round(s < 0 ? s * 8388608 : s * 8388607); v.setUint8(o, x & 255); v.setUint8(o + 1, x >> 8 & 255); v.setUint8(o + 2, x >> 16 & 255); o += 3; }
    }
    return out;
  }
  async function sndExport() {
    if (!SND.buf || SND.busy) return;
    SND.busy = true; sndUi(); sndStatus('Rendering …');
    try {
      const S = SS(), o = O();
      const r = await sndRender();
      let pk = 1e-9;
      for (let c = 0; c < 2; c++) { const d = r.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; } }
      // a pre-comp's sound lies in the temp folder: "next to the file" means next to the AE project there
      const target = await L.toolTarget(Object.assign({}, SND.file, { type: 'audio' }, SND.file.mix ? { path: SND.file.home } : {}), 'sound', { where: o.where, dir: o.dir, suffix: '_space' });
      L.writeFileSync(target, encodeWav(r, S.bits));
      SND.lastOut = target;
      sndStatus('Saved ' + Core.path.basename(target) + ' · ' + r.duration.toFixed(1) + ' s · ' + S.bits + ' bit · peak ' + F.db(20 * Math.log10(pk)) + 'FS');
      await toAe('sound', [{ out: target, src: SND.file }], { tail: S.tail === 'keep' ? sndTail() : 0 });
      A.toast('Saved: ' + Core.path.basename(target));
    } catch (e) { sndStatus(''); A.toast('Export failed: ' + ((e && e.message) || e), true); }
    finally { SND.busy = false; sndUi(); }
  }

  /* ---- UI ---- */
  const toS = (k, v) => { const p = P[k]; return p.log ? Math.round(1000 * Math.log(v / p.min) / Math.log(p.max / p.min)) : v; };
  const fromS = (k, s) => { const p = P[k]; if (!p.log) return +s; const v = p.min * Math.pow(p.max / p.min, s / 1000), r = v < 1000 ? 5 : 50; return Math.round(v / r) * r; };
  const row = (k, o) => {
    const p = P[k];
    o = o || {};
    const sw = ANIM.indexOf(k) >= 0 ? '<button class="sw' + (SS().pa[k] ? ' on' : '') + '" data-sw="' + k + '" title="Animate ' + esc(o.l || p.l) + ' (keyframes at the playhead)">◷</button>' : '';
    return '<div class="sn-row" id="snr-' + k + '"' + (o.tip ? ' data-tip="' + esc(o.tip) + '"' : '') + '><label for="sn-' + k + '">' + sw + esc(o.l || p.l) + (p.only ? '<small>stereo only</small>' : '') + '</label><output id="sno-' + k + '"></output>' +
      '<input id="sn-' + k + '" type="range" data-k="' + k + '" min="' + (p.log ? 0 : p.min) + '" max="' + (p.log ? 1000 : p.max) + '" step="' + (p.log ? 1 : p.step) + '"></div>';
  };
  const rows = g => Object.keys(P).filter(k => P[k].g === g).map(k => row(k)).join('');
  // one slider that stands for several of the detailed ones
  const macro = (id, label, tip, max) => '<div class="sn-row" id="' + id + 'Row"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><label for="' + id + '">' + esc(label) + '</label><output id="' + id + 'O"></output>' +
    '<input id="' + id + '" type="range" data-m="' + id + '" min="' + (max ? max[0] : 0) + '" max="' + (max ? max[1] : 100) + '" step="' + (max ? max[2] : 1) + '"></div>';
  const chips = (attr, names, tipOf) => '<div class="sn-chips">' + names.map(n => '<button data-' + attr + '="' + esc(n) + '"' + (tipOf ? ' data-tip="' + esc(tipOf(n)) + '"' : '') + '>' + esc(n) + '</button>').join('') + '</div>';
  const step = (n, title, sub) => '<h4><i class="sn-n">' + n + '</i>' + title + '</h4>' + (sub ? '<p class="sn-sub">' + sub + '</p>' : '');
  // Advanced: every section has its details folded away until they are wanted
  const details = (key, html) => '<button class="sn-det" data-det="' + key + '"></button><div class="sn-detbox" data-detbox="' + key + '">' + html + '</div>';
  const saveRows = (o, n) => '<section class="sn-grp">' + step(n, 'Save it', '') + row('vol') +
    '<div class="sn-line"><label>Save to</label>' + sel('tWhere', whereOpts(), whereVal()) + '</div>' +
    '<div class="sn-line"><label>Then in AE</label>' + sel('tAe', AE_DO.sound, o.ae.sound) + '</div>';
  /* Two ways to use it, switched at the top (remembered):
     Simple – pick a look (phone call, TV, next room, church …), how strong, where (direction, distance), save.
     Advanced – the plan to drag the sound around (and record a movement), what plays it and the room as separate
     building blocks with their strength, and every single slider behind them in each section's details. */
  function renderSound() {
    const S = SS(), o = O(), f = SND.file, simple = S.ui !== 'adv';
    const head =
      '<div class="sn-deck">' +
      '<div class="sn-src"><i class="sn-n">1</i><span class="sn-fn" id="snFile">' + (f ? '<b>' + esc(f.name) + '</b> · ' + SND.buf.duration.toFixed(1) + ' s' + (f.mix ? ' · pre-comp' : '') : 'Pick the sound – drop a file here, or take it from') + '</span>' +
      '<button class="btn sm" data-sa="fromLib" data-tip="The clip or sound that is selected in the library">Library</button>' +
      '<button class="btn sm" data-sa="fromAe"' + (A.CEP.available ? '' : ' disabled') + ' data-tip="The layer that is selected in After Effects – a clip, or a pre-comp (its sound is mixed for you)">After Effects</button>' +
      '<button class="btn sm" data-sa="file">File …</button>' +
      '<span class="sn-ui" data-tip="Simple: pick a look and where it is. Advanced: build it yourself – every slider, movements, keyframes.">' +
      '<button data-ui="simple">Simple</button><button data-ui="adv">Advanced</button></span></div>' +
      '<div class="sn-tr"><button class="btn pri" id="snPlay" data-sa="play"' + (f ? '' : ' disabled') + '>▶ Play</button>' +
      '<button class="btn tg' + (S.loop ? ' on' : '') + '" data-sa="loop" data-tip="Play it again and again">⟲</button>' +
      '<button class="btn tg' + (SND.ab ? ' on' : '') + '" data-sa="ab" data-tip="Hear the sound as it was, to compare">Original</button>' +
      '<span class="sn-time mono" id="snTime">0:00.0 / 0:00.0</span><span class="sp"></span>' +
      '<span class="sn-st" id="snStatus"></span></div>' +
      '<div class="sn-wave" id="snWave"><canvas id="snCv"></canvas><div class="sn-played" id="snPlayed"></div><div class="sn-ph" id="snPh"></div></div>' +
      '<div class="sn-keys" id="snKeys" tabindex="0"></div><div class="sn-kt" id="snKt"></div>' +
      '</div>';
    const exp = '<div class="sn-go"><button class="btn pri" id="snExp" data-sa="export"' + (f ? '' : ' disabled') + '>Export WAV</button></div>';
    const body = simple
      ? '<div class="sn-main sn-simple">' +
        '<section class="sn-grp sn-looks">' + step(2, 'How should it sound?', 'Pick one – hover a button to see what it is.') +
        SND_LOOKS.map(g => '<div class="sn-lg"><span>' + esc(g[0]) + '</span>' + chips('look', g[1].map(l => l[0]), n => LOOK[n].tip) + '</div>').join('') +
        macro('snStr', 'How strong', '0 %: the sound as it is. 100 %: the full look.') +
        '<p class="sn-sub" id="snOwn">Your own mix from Advanced – pick a look to start from one again.</p></section>' +
        '<div class="sn-col">' +
        '<section class="sn-grp">' + step(3, 'Where is it?', '') +
        macro('snDir', 'Direction', 'Where the sound comes from: in front, left, right or behind you.', [-180, 180, 5]) +
        '<div class="sn-scale"><span>behind</span><span>left</span><span>front</span><span>right</span><span>behind</span></div>' +
        macro('snDist', 'Distance', 'How far away – further away is quieter.', [0, 1000, 1]) +
        '<div class="sn-read" id="snRead"></div>' +
        '<p class="sn-sub sn-moves" id="snMoves">It moves (set in Advanced). <button class="btn sm" data-sa="clearpos">Remove movement</button></p>' +
        '<div class="sn-line"><label>You listen on</label><div class="sn-seg"><button data-mode="st" data-tip="Left and right – sounds right everywhere">Speakers</button>' +
        '<button data-mode="bin" data-tip="Real 3D – in front, behind, above and below too. Only sounds right on headphones.">Headphones (3D)</button></div></div>' +
        '</section>' +
        saveRows(o, 4) + exp + '</section></div></div>'
      : '<div class="sn-main"><div class="sn-stage">' +
        '<section class="sn-grp">' + step(2, 'Where is the sound?', 'You are in the middle and look up. Drag the speaker; the bar on the right moves it up or down.') +
        '<div class="sn-plans"><div class="sn-fig" id="snFig"><svg id="snMap" tabindex="0"></svg>' + sel('snRange', RANGES, String(S.range), ' class="sn-zoom" data-tip="How far the plan reaches"') + '</div><div class="sn-hfig" id="snHfig"><svg id="snH" tabindex="0"></svg></div></div>' +
        '<div class="sn-read" id="snRead"></div>' +
        '<div class="sn-move"><button class="btn sm tg' + (SND.rec ? ' on rec' : '') + '" data-sa="rec"' + (f ? '' : ' disabled') + ' data-tip="The sound plays – drag the speaker around, and it moves like that in the result. Click again to stop."><i class="sn-dot"></i>Record a movement</button>' +
        '<span class="sn-kn" id="snKn"></span><span class="sp"></span>' +
        '<button class="btn sm" data-sa="clearpos" id="snClearPos" data-tip="The sound stays in one place again">Remove movement</button></div>' +
        macro('snFar', 'Far away sounds quieter and duller', '0 %: the distance changes nothing. 100 %: far away it is much quieter and muffled, like outdoors.') +
        '<div class="sn-line"><label>You listen on</label><div class="sn-seg"><button data-mode="st" data-tip="Left and right in the stereo picture – sounds right everywhere">Speakers or headphones</button>' +
        '<button data-mode="bin" data-tip="Real 3D – in front, behind, above and below too. Only sounds right on headphones.">Headphones only (3D)</button></div></div>' +
        details('p', rows('p') +
          '<label class="schk" data-tip="Moving sounds change pitch, like a passing car; far sounds arrive later."><input type="checkbox" id="snDop"' + (S.doppler ? ' checked' : '') + '><span>Doppler &amp; delay</span></label>' +
          '<div class="sn-line"><button class="btn sm" data-sa="key" data-tip="A keyframe for the position at the playhead (K). Once there is one, moving the speaker sets more.">◆ Position keyframe here</button></div>' +
          '<p class="sn-sub">◷ next to a slider gives it keyframes at the playhead, like the stopwatch in After Effects. They show up under the waveform.</p>') +
        '</section></div>' +
        '<div class="sn-ctl" id="snCtl">' +
        '<section class="sn-grp">' + step(3, 'What plays it?', '') +
        SP_GROUPS.map(g => '<div class="sn-lg"><span>' + esc(g[0]) + '</span>' + chips('sp', g[1]) + '</div>').join('') +
        macro('snAmt', 'How strong', '0 %: the sound as it is. 100 %: completely like what you picked.') +
        details('r', rows('r') + '<label class="schk" data-tip="One channel, like a single small speaker"><input type="checkbox" id="snMono"' + (S.mono ? ' checked' : '') + '><span>Mono</span></label>') + '</section>' +
        '<section class="sn-grp">' + step(4, 'Where does it play?', '') +
        chips('rm', Object.keys(ROOMS)) +
        row('wet', { l: 'How much room you hear', tip: '0 %: no room at all. More: the room rings along.' }) +
        details('h', rows('h')) + '</section>' +
        saveRows(o, 5) +
        details('o', '<div class="sn-line"><label>WAV</label>' + sel('snBits', [['16', '16 bit'], ['24', '24 bit']], String(S.bits)) + '</div>' +
          '<div class="sn-line" data-tip="Same as the clip: the WAV is exactly as long as the sound it was made from, the room is faded out at the end. Ringing out: the room is heard after the end (longer than the clip)."><label>Length</label>' + sel('snTail', [['cut', 'Same as the clip'], ['keep', 'With the room ringing out (longer)']], S.tail === 'keep' ? 'keep' : 'cut') + '</div>') +
        exp + '</section>' +
        '</div></div>';
    $('#tlBody').innerHTML = '<div class="spc ' + (simple ? 'simple' : 'adv') + '">' + head + body + '</div>';
    sndSync();
    sndUi();
    sndWave();
    sndKeys();
    bindSndPointers();
  }
  function sndSync() {
    const S = SS(), t = sndPos();
    for (const k in P) {
      const i = $('#sn-' + k);
      if (!i) continue;
      const v = ANIM.indexOf(k) >= 0 ? pVal(k, t) : S[k];
      i.value = toS(k, v);
      $('#sno-' + k).textContent = F[P[k].f](v);
      const sw = $('#snr-' + k + ' .sw');
      if (sw) sw.classList.toggle('on', !!S.pa[k]);
      const off = P[k].only && P[k].only !== S.mode;
      $('#snr-' + k).classList.toggle('off', !!off);
      i.disabled = !!off;
    }
    sndMacros();
    sndRead(); sndMap(); sndH();
  }
  // the choices and the sliders that stand for several
  function sndMacros() {
    const S = SS(), t = sndPos();
    $$('#tlBody [data-sp]').forEach(b => b.classList.toggle('on', b.dataset.sp === S.sp));
    $$('#tlBody [data-rm]').forEach(b => b.classList.toggle('on', b.dataset.rm === S.rm));
    $$('#tlBody [data-look]').forEach(b => b.classList.toggle('on', b.dataset.look === S.look));
    $$('#tlBody .sn-seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
    $$('#tlBody .sn-ui button').forEach(b => b.classList.toggle('on', b.dataset.ui === (S.ui === 'adv' ? 'adv' : 'simple')));
    const out = (id, v, txt, off) => { const i = $('#' + id); if (!i) return; if (i !== SND.slideEl) i.value = v; i.disabled = !!off; $('#' + id + 'Row').classList.toggle('off', !!off); $('#' + id + 'O').textContent = txt; };
    // Advanced: how strong the device is
    const spOff = !S.sp || S.sp === 'Natural';
    out('snAmt', S.amt, !S.sp ? 'own settings' : S.sp === 'Natural' ? 'nothing to add' : Math.round(S.amt) + ' %', spOff);
    out('snFar', Math.round(pVal('dist', t)), Math.round(pVal('dist', t)) + ' %');
    // Simple: the look's strength, direction and distance
    const own = !LOOK[S.look];
    out('snStr', S.str, own ? 'own mix' : Math.round(S.str) + ' %', own);
    const ow = $('#snOwn'); if (ow) ow.style.display = own ? '' : 'none';
    const moving = S.animate && S.keys.length > 0, q = geo(stateAt(t)), deg = Math.round(q.az * 180 / Math.PI);
    out('snDir', deg, dirWord(deg), moving);
    out('snDist', distFrom(q.d), (q.d < 10 ? q.d.toFixed(1) : Math.round(q.d)) + ' m', moving);
    const mv = $('#snMoves'); if (mv) mv.style.display = moving ? '' : 'none';
    const mo = $('#snMono'); if (mo) mo.checked = !!S.mono;
    $$('#tlBody [data-det]').forEach(b => { const on = S.det.indexOf(b.dataset.det) >= 0; b.textContent = (on ? '▾' : '▸') + ' Details'; b.classList.toggle('on', on); });
    $$('#tlBody [data-detbox]').forEach(x => x.classList.toggle('on', S.det.indexOf(x.dataset.detbox) >= 0));
  }
  function sndUi() {
    const b = $('#snPlay');
    if (b) { b.textContent = SND.playing ? '❚❚ Pause' : '▶ Play'; b.disabled = !SND.buf; }
    const e = $('#snExp');
    if (e) e.disabled = !SND.buf || SND.busy;
    const fg = $('#snFig');
    if (fg) fg.classList.toggle('playing', SND.playing);
    const r = $('[data-sa="rec"]');
    if (r) r.classList.toggle('on', !!SND.rec);
    sndTick();
  }
  function changed(k) {
    sndSave();
    if (!SND.ch) return;
    SND.ch.apply(stateAt(sndPos()), SND.playing ? 'live' : 'set');
    if (k === 'rt' || k === 'damp' || k === 'all') { clearTimeout(SND.irT); SND.irT = setTimeout(() => { if (SND.ch) SND.ch.conv.buffer = makeIR(SND.ctx, SS().rt, SS().damp); }, 140); }
  }
  function sndChange(e) {
    const S = SS(), t = e.target, id = t.id;
    if (t.dataset.k) return; // range inputs: 'input' event
    if (id === 'snInterp') { S.smooth = t.value === '1'; sndMap(); sndSliders(sndPos()); changed('pos'); }
    else if (id === 'snMono') { S.mono = t.checked; S.sp = ''; S.look = ''; sndSync(); changed('mono'); }
    else if (id === 'snRange') { S.range = +t.value; clampPos(); sndSync(); changed('pos'); }
    else if (id === 'snDop') { S.doppler = t.checked; changed('pos'); }
    else if (id === 'snBits') { S.bits = +t.value; sndSave(); }
    else if (id === 'snTail') { S.tail = t.value; sndSave(); }
    else if (id === 'tWhere') {
      const o = O(), v = t.value;
      if (v === 'pick') { chooseDir().then(p => { if (p) { o.dir = p; o.where = 'custom'; } L.saveSettings(); renderSound(); }); return; }
      if (v.indexOf('dir:') === 0) { o.dir = o.dirs[+v.slice(4)] || ''; o.where = o.dir ? 'custom' : 'sub'; } else o.where = v;
      L.saveSettings();
    }
    else if (id === 'tAe') { O().ae.sound = t.value; L.saveSettings(); }
  }
  function clampPos() {
    const S = SS(), R = S.range, d = Math.hypot(S.x, S.y);
    if (d > R) { S.x *= R / d; S.y *= R / d; }
    const HR = hRange();
    S.h = Math.max(-HR, Math.min(HR, S.h));
  }
  const hRange = () => Math.max(3, Math.min(20, SS().range / 2));
  async function sndClick(e) {
    const S = SS(), b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.sw) { toggleSw(d.sw); return; }
    if (d.ui) { if (S.ui !== d.ui) { S.ui = d.ui; sndSave(); renderSound(); } return; }
    if (d.det) { S.det = S.det.indexOf(d.det) >= 0 ? S.det.replace(d.det, '') : S.det + d.det; sndSave(); sndMacros(); sndMap(); sndH(); return; }
    if (d.look) { applyLook(d.look); sndSync(); sndKeys(); changed('all'); return; }
    if (d.sp || d.rm) {
      // a building block (Advanced): animated sliders get a keyframe at the playhead, the rest just changes.
      // It is the user's own mix from here on – no look any more.
      if (d.sp) applySpeaker(d.sp);
      else {
        const pr = ROOMS[d.rm];
        Object.keys(pr).forEach(k => { if (P[k]) setParam(k, pr[k]); else S[k] = pr[k]; });
        S.rm = d.rm;
      }
      S.look = '';
      sndSync(); sndKeys(); changed('all');
      return;
    }
    if (d.mode) { S.mode = d.mode; sndSync(); changed('mode'); return; }
    const a = d.sa;
    if (!a) return;
    if (a === 'clearpos') { deleteKeys(new Set(S.keys)); return; }
    if (a === 'play') { SND.playing ? sndPause() : sndPlay(); }
    else if (a === 'loop') { S.loop = !S.loop; b.classList.toggle('on', S.loop); sndSave(); if (SND.playing) { SND.off = sndPos(); sndStopNodes(); sndPlay(); } }
    else if (a === 'ab') { setAB(!SND.ab); b.classList.toggle('on', !!SND.ab); }
    else if (a === 'export') sndExport();
    else if (a === 'fromLib') { const s = A.selected().map(fromAsset).filter(x => x && x.src.audio); if (s.length) sndLoad(s[0]); else A.toast('Select an audio file or a video with sound in the library first.', true); }
    else if (a === 'fromAe') sndFromAe();
    else if (a === 'file') { const p = await A.pickFiles('Audio or video file'); const x = p && p[0] ? fromPath(p[0]) : null; if (x) sndLoad(x); }
    else if (a === 'key') { addKeyNow(); }
    else if (a === 'rec') {
      if (!SND.buf) return;
      SND.rec = !SND.rec;
      if (SND.rec) {
        S.animate = true;
        SND.recLast = -1;
        if (!SND.playing) sndPlay();
        A.toast('Recording – drag the speaker on the plan while it plays. Click again to stop.');
      }
      else recEnd();
      sndUi(); sndKeys();
    }
    else if (a === 'delkey') { if (SND.ksel.size) deleteKeys(new Set(SND.ksel)); else A.toast('Select keyframes first (the diamonds under the waveform) – click one, Ctrl/Shift-click more, or drag a box around them.'); }
    else if (a === 'clearkeys') { deleteKeys(new Set(allKeys().map(x => x.key))); }
  }
  function addKeyNow() {
    const S = SS();
    S.animate = true;
    const p = posAt(sndPos());
    setKey(sndPos(), p);
    afterKeys();
  }
  function afterKeys() { sndKeys(); sndMap(); sndSliders(sndPos()); sndMacros(); sndRead(); changed('pos'); }
  // animated sliders show their value at the playhead
  function sndSliders(t) {
    const S = SS();
    ANIM.forEach(k => {
      if (!S.pa[k]) return;
      const i = $('#sn-' + k), o = $('#sno-' + k);
      if (!i || i === SND.slideEl) return; // the one being dragged
      const v = pVal(k, t);
      i.value = toS(k, v);
      o.textContent = F[P[k].f](v);
    });
  }
  const DIRS = ['in front of you', 'front right', 'to your right', 'back right', 'behind you', 'back left', 'to your left', 'front left'];
  function sndRead() {
    const el = $('#snRead');
    if (!el) return;
    const q = geo(stateAt(sndPos())), deg = q.az * 180 / Math.PI;
    const dir = DIRS[((Math.round(deg / 45) % 8) + 8) % 8];
    const ed = Math.round(q.el * 180 / Math.PI), hz = Math.abs(ed) < 8 ? '' : ed > 0 ? ', above you' : ', below you';
    el.innerHTML = '<b>' + q.d.toFixed(1) + ' m</b> away, <b>' + dir + hz + '</b><span class="sn-db" data-tip="How much quieter the distance makes it">' + F.db(q.db) + '</span>';
  }

  /* ---- waveform + keyframe row ---- */
  function sndWave() {
    const cv = $('#snCv');
    if (!cv) return;
    const W = cv.clientWidth, H = cv.clientHeight, dp = (window.devicePixelRatio || 1) * (window.tfZoom ? window.tfZoom() : 1);
    if (!W) return;
    cv.width = W * dp; cv.height = H * dp;
    const g = cv.getContext('2d');
    g.scale(dp, dp); g.clearRect(0, 0, W, H);
    if (!SND.peaks) return;
    g.fillStyle = getComputedStyle(document.body).getPropertyValue('--mut') || '#888';
    const N = SND.peaks.length / 2, cy = H / 2, s = H * 0.44;
    for (let x = 0; x < W; x++) { const i = Math.min(N - 1, Math.floor(x / W * N)), lo = SND.peaks[2 * i], hi = SND.peaks[2 * i + 1]; g.fillRect(x, cy - hi * s, 1, Math.max(1, (hi - lo) * s)); }
  }
  // one row of keyframes per animated thing (position, then each slider with ◷ on)
  function sndKeys() {
    const el = $('#snKeys'), S = SS();
    if (!el) return;
    const D = SND.buf ? SND.buf.duration : 1;
    const lanes = [];
    if (S.animate && S.keys.length) lanes.push(['pos', 'Movement', S.keys]);
    ANIM.forEach(k => { if (S.pa[k]) lanes.push([k, P[k].l, S.pk[k] || []]); });
    SND.keyIx = [];
    el.style.display = lanes.length ? '' : 'none';
    el.innerHTML = lanes.length ? lanes.map(l => '<div class="sn-lane" data-lane="' + l[0] + '"><b>' + esc(l[1]) + '</b>' +
      l[2].map(k => { SND.keyIx.push(k); return '<i class="' + (SND.ksel.has(k) ? 'on' : '') + '" data-kx="' + (SND.keyIx.length - 1) + '" style="left:' + (k.t / D * 100) + '%" title="' + fmtT(k.t) + '"></i>'; }).join('') + '</div>').join('') +
      '<div class="sn-box" id="snBox"></div>' : '';
    // in words, next to "Record a movement"
    const kn = $('#snKn'), np = S.animate ? S.keys.length : 0;
    if (kn) kn.textContent = SND.rec ? 'Recording – drag the speaker' : np > 1 ? 'It moves (' + np + ' points' + (SND.ksel.size ? ', ' + SND.ksel.size + ' selected' : '') + ')' : np === 1 ? 'Start point set – go to another time and drag the speaker' : 'It stays in one place';
    const cp = $('#snClearPos');
    if (cp) cp.style.display = np ? '' : 'none';
    // what to do with the keyframes – only there when there are some
    const kt = $('#snKt'), n = allKeys().length;
    if (kt) kt.innerHTML = !n ? '' : '<span>' + A.plural(n, 'keyframe') + (SND.ksel.size ? ' · ' + SND.ksel.size + ' selected' : ' · click, Ctrl-click or drag a box to select') + '</span><span class="sp"></span>' +
      '<select id="snInterp" data-tip="How it moves between keyframes"><option value="1"' + (S.smooth ? ' selected' : '') + '>Smooth</option><option value="0"' + (S.smooth ? '' : ' selected') + '>Linear</option></select>' +
      '<button class="btn sm" data-sa="delkey"' + (SND.ksel.size ? '' : ' disabled') + '>Delete selected</button><button class="btn sm" data-sa="clearkeys">Delete all</button>';
  }
  function bindSndPointers() {
    const wave = $('#snWave'), keys = $('#snKeys'), svg = $('#snMap'), hs = $('#snH');
    $('#tlBody .spc').addEventListener('pointerdown', e => {
      if (e.target.type !== 'range') return;
      SND.slideEl = e.target;
      const up = () => { SND.slideEl = null; window.removeEventListener('pointerup', up); };
      window.addEventListener('pointerup', up);
    });
    wave.addEventListener('pointerdown', e => {
      if (!SND.buf) return;
      const r = wave.getBoundingClientRect();
      const seekX = ev => sndSeek(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * SND.buf.duration);
      seekX(e);
      const mv = ev => { if (!SND.playing) seekX(ev); };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    // keyframes: click selects (Ctrl/Shift adds), drag moves all selected, drag on empty space draws a box
    keys.addEventListener('pointerdown', e => {
      if (!SND.buf || e.button !== 0) return;
      e.preventDefault();
      keys.focus();
      const S = SS(), D = SND.buf.duration, r = keys.getBoundingClientRect(), add = e.ctrlKey || e.metaKey || e.shiftKey;
      const d = e.target.closest('[data-kx]');
      const tOf = x => Math.max(0, Math.min(D, (x - r.left) / r.width * D));
      if (d) {
        const key = SND.keyIx[+d.dataset.kx];
        if (add) { if (SND.ksel.has(key)) SND.ksel.delete(key); else SND.ksel.add(key); sndKeys(); sndMap(); return; }
        if (!SND.ksel.has(key)) { SND.ksel.clear(); SND.ksel.add(key); }
        const sel = Array.from(SND.ksel), t0 = sel.map(k => k.t), x0 = e.clientX;
        let moved = false;
        const mv = ev => {
          if (!moved && Math.abs(ev.clientX - x0) < 3) return;
          moved = true;
          let dt = (ev.clientX - x0) / r.width * D;
          dt = Math.max(dt, -Math.min.apply(null, t0)); dt = Math.min(dt, D - Math.max.apply(null, t0));
          sel.forEach((k, i) => { k.t = t0[i] + dt; });
          S.keys.sort((a, b) => a.t - b.t);
          ANIM.forEach(k => { if (S.pk[k]) S.pk[k].sort((a, b) => a.t - b.t); });
          sndKeys(); sndMap();
        };
        const up = () => {
          window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
          sndSeek(key.t);
          if (moved) changed('pos');
          sndKeys(); sndMap();
        };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        sndKeys(); sndMap();
        return;
      }
      // empty space: a box selects what is inside (a plain click jumps there)
      const x0 = e.clientX, y0 = e.clientY, before = add ? new Set(SND.ksel) : new Set();
      let boxing = false;
      const box = $('#snBox');
      const mv = ev => {
        if (!boxing && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
        boxing = true;
        const a = Math.min(x0, ev.clientX), b = Math.max(x0, ev.clientX), c = Math.min(y0, ev.clientY), dd = Math.max(y0, ev.clientY);
        const z = window.tfZoom ? window.tfZoom() : 1;   // window px -> panel px (panel scaled on big monitors)
        if (box) { box.style.display = 'block'; box.style.left = (a - r.left) / z + 'px'; box.style.width = (b - a) / z + 'px'; box.style.top = (c - r.top) / z + 'px'; box.style.height = (dd - c) / z + 'px'; }
        SND.ksel = new Set(before);
        $$('[data-kx]', keys).forEach(el => {
          const q = el.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2;
          const k = SND.keyIx[+el.dataset.kx];
          const inside = cx >= a - 4 && cx <= b + 4 && cy >= c - 4 && cy <= dd + 4;
          if (inside) SND.ksel.add(k);
          el.classList.toggle('on', SND.ksel.has(k));
        });
      };
      const up = ev => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        if (!boxing) { if (!add) SND.ksel.clear(); sndSeek(tOf(ev.clientX)); }
        sndKeys(); sndMap();
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    keys.addEventListener('contextmenu', e => {
      const d = e.target.closest('[data-kx]');
      if (!d) return;
      e.preventDefault();
      const key = SND.keyIx[+d.dataset.kx];
      if (!SND.ksel.has(key)) { SND.ksel.clear(); SND.ksel.add(key); }
      deleteKeys(new Set(SND.ksel));
    });
    if (!SND.ro) {
      SND.ro = new ResizeObserver(() => { if (T.open && T.tab === 'sound') { sndWave(); sndMap(); sndH(); } });
    }
    SND.ro.disconnect();
    [svg, hs, $('#snCv')].forEach(x => { if (x) SND.ro.observe(x); });
    if (!svg) return;   // Simple: no plan
    // plan from above
    const ZZ = () => window.tfZoom ? window.tfZoom() : 1;
    const fromPt = ev => { const r = svg.getBoundingClientRect(), z = ZZ(); place(((ev.clientX - r.left) / z - SND.M.cx) / SND.M.sc, (SND.M.cy - (ev.clientY - r.top) / z) / SND.M.sc); };
    svg.addEventListener('pointerdown', e => { SND.drag = 'map'; svg.setPointerCapture(e.pointerId); fromPt(e); });
    svg.addEventListener('pointermove', e => { if (SND.drag === 'map') fromPt(e); });
    const stop = () => { if (SND.drag) { SND.drag = null; changed('pos'); } };
    svg.addEventListener('pointerup', stop); svg.addEventListener('pointercancel', stop);
    svg.addEventListener('keydown', e => {
      const st = e.shiftKey ? 0.5 : 0.1, m = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
      if (m) { e.preventDefault(); const p = posAt(sndPos()); place(p.x + m[0], p.y + m[1]); }
    });
    const fromH = ev => { const r = hs.getBoundingClientRect(); setH((SND.HM.cy - (ev.clientY - r.top) / ZZ()) / SND.HM.sc); };
    hs.addEventListener('pointerdown', e => { SND.drag = 'h'; hs.setPointerCapture(e.pointerId); fromH(e); });
    hs.addEventListener('pointermove', e => { if (SND.drag === 'h') fromH(e); });
    hs.addEventListener('pointerup', stop); hs.addEventListener('pointercancel', stop);
    hs.addEventListener('keydown', e => { const st = e.shiftKey ? 0.5 : 0.1, m = { ArrowUp: st, ArrowDown: -st }[e.key]; if (m) { e.preventDefault(); setH(posAt(sndPos()).h + m); } });
  }
  // a new position: static, or a keyframe at the playhead when animating
  function moveTo(p) {
    const S = SS();
    S.x = p.x; S.y = p.y; S.h = p.h;
    if (S.animate && !(SND.rec && SND.playing)) { setKey(sndPos(), p); sndKeys(); }
    sndRead(); sndMap(); sndH();
    if (SND.ch) SND.ch.apply(Object.assign({}, S, p), SND.playing ? 'live' : 'set');
  }
  function place(x, y) {
    const S = SS(), R = S.range, d = Math.hypot(x, y);
    if (d > R) { x *= R / d; y *= R / d; }
    if (Math.hypot(x, y) < 0.2) { x = 0; y = 0.2; }
    const q = R > 20 ? 10 : 20;
    moveTo({ x: Math.round(x * q) / q, y: Math.round(y * q) / q, h: posAt(sndPos()).h });
  }
  function setH(h) {
    const HR = hRange(), p = posAt(sndPos());
    moveTo({ x: p.x, y: p.y, h: Math.round(Math.max(-HR, Math.min(HR, h)) * 20) / 20 });
  }
  const RINGS = { 5: [1, 2, 3, 5], 10: [1, 2, 5, 10], 25: [5, 10, 25], 50: [10, 25, 50], 100: [10, 25, 50, 100] };
  function sndMap(tNow) {
    const svg = $('#snMap');
    if (!svg) return;
    const S = SS(), W = svg.clientWidth, H = svg.clientHeight;
    if (!W) return;
    const RG = S.range, sc = (Math.min(W, H) / 2 - 22) / RG, cx = W / 2, cy = H / 2, X = m => cx + m * sc, Y = m => cy - m * sc;
    SND.M = { cx, cy, sc };
    let s = '';
    const step = RG <= 10 ? 1 : RG <= 25 ? 5 : 10;
    for (let i = -RG; i <= RG + 1e-6; i += step) s += '<line class="gr" x1="' + X(i) + '" y1="' + Y(-RG) + '" x2="' + X(i) + '" y2="' + Y(RG) + '"/><line class="gr" x1="' + X(-RG) + '" y1="' + Y(i) + '" x2="' + X(RG) + '" y2="' + Y(i) + '"/>';
    for (const r of RINGS[RG] || [RG]) s += '<circle class="ring" cx="' + cx + '" cy="' + cy + '" r="' + r * sc + '"/>' + (r * sc > 34 ? '<text class="rl" x="' + (cx - r * sc * 0.707 - 4) + '" y="' + (cy + r * sc * 0.707 + 12) + '" text-anchor="end">' + r + ' m</text>' : '');
    s += '<text class="ax" x="' + cx + '" y="14" text-anchor="middle">front</text><text class="ax" x="' + cx + '" y="' + (H - 5) + '" text-anchor="middle">back</text><text class="ax" x="6" y="' + (cy - 6) + '">left</text><text class="ax" x="' + (W - 6) + '" y="' + (cy - 6) + '" text-anchor="end">right</text>';
    // the path of the animation
    if (S.animate && S.keys.length > 1 && SND.buf) {
      const pts = [], D = SND.buf.duration, K = S.keys, t0 = K[0].t, t1 = K[K.length - 1].t;
      for (let i = 0; i <= 120; i++) { const p = posAt(t0 + (t1 - t0) * i / 120); pts.push(X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1)); }
      s += '<polyline class="path" points="' + pts.join(' ') + '"/>';
      K.forEach(k => { s += '<rect class="kd' + (SND.ksel.has(k) ? ' on' : '') + '" x="' + (X(k.x) - 3.5) + '" y="' + (Y(k.y) - 3.5) + '" width="7" height="7" transform="rotate(45 ' + X(k.x) + ' ' + Y(k.y) + ')"/>'; });
      void D;
    }
    const p = posAt(tNow !== undefined ? tNow : sndPos());
    const rx = X(p.x), ry = Y(p.y);
    s += '<line class="ray" x1="' + cx + '" y1="' + cy + '" x2="' + rx + '" y2="' + ry + '"/>';
    s += '<g transform="translate(' + cx + ' ' + cy + ')"><rect class="ear" x="-15" y="-4" width="4" height="8" rx="2"/><rect class="ear" x="11" y="-4" width="4" height="8" rx="2"/><path class="head" d="M0 -19 L6 -9 L-6 -9 Z"/><circle class="head" r="11"/></g>';
    if (Math.abs(p.h) >= 0.05) s += '<text class="rl" x="' + rx + '" y="' + (ry - 26 < 20 ? ry + 30 : ry - 26) + '" text-anchor="middle">' + F.m(p.h) + '</text>';
    s += '<g transform="translate(' + rx + ' ' + ry + ')"><circle class="pulse" r="14"/><circle class="pulse b" r="14"/><rect class="body" x="-16" y="-11" width="32" height="22" rx="5"/><circle class="grille" cx="-6" cy="0" r="6"/><line class="dial" x1="4" y1="-4" x2="12" y2="-4"/><line class="dial" x1="4" y1="0" x2="12" y2="0"/><line class="dial" x1="4" y1="4" x2="9" y2="4"/></g>';
    svg.innerHTML = s;
    if (tNow !== undefined) { sndRead(); sndH(tNow); }
  }
  function sndH(tNow) {
    const hs = $('#snH');
    if (!hs) return;
    const W = hs.clientWidth, H = hs.clientHeight;
    if (!W) return;
    const HR = hRange(), sc = (H / 2 - 30) / HR, cy = H / 2, Y = m => cy - m * sc, hx = W * 0.3, rx = W * 0.66;
    const p = posAt(tNow !== undefined ? tNow : sndPos()), ry = Y(p.h);
    SND.HM = { cy, sc };
    let s = '';
    const st = HR <= 3 ? 1 : HR <= 10 ? 2 : 5;
    for (let i = -HR; i <= HR + 1e-6; i += st) { const v = Math.round(i), y = Y(v); s += '<line class="' + (v ? 'gr' : 'zero') + '" x1="0" y1="' + y + '" x2="' + W + '" y2="' + y + '"/>' + (v && y - 3 > 24 && y < H - 18 ? '<text class="rl" x="3" y="' + (y - 3) + '">' + (v > 0 ? '+' : '') + v + '</text>' : ''); }
    s += '<text class="ax" x="' + (W / 2) + '" y="14" text-anchor="middle">up</text><text class="ax" x="' + (W / 2) + '" y="' + (H - 5) + '" text-anchor="middle">down</text>';
    s += '<line class="ray" x1="' + hx + '" y1="' + cy + '" x2="' + rx + '" y2="' + ry + '"/><circle class="head" cx="' + hx + '" cy="' + cy + '" r="7"/>';
    s += '<g transform="translate(' + rx + ' ' + ry + ')"><rect class="body" x="-11" y="-8" width="22" height="16" rx="4"/><circle class="grille" cx="-4" cy="0" r="4"/></g>';
    hs.innerHTML = s;
  }
  function sndInput(e) {
    const k = e.target.dataset && e.target.dataset.k, mm = e.target.dataset && e.target.dataset.m;
    if (mm && T.tab === 'sound' && e.target.closest('#tools')) {
      const S0 = SS(), v0 = +e.target.value;
      if (mm === 'snAmt') { S0.amt = v0; if (S0.sp) applySpeaker(S0.sp); S0.look = ''; }
      else if (mm === 'snFar') applyFar(v0);
      else if (mm === 'snStr') { S0.str = v0; applyLookMix(); }
      else if (mm === 'snDir' || mm === 'snDist') {
        const q = geo(S0);
        setPolar(mm === 'snDist' ? distTo(v0) : q.d, mm === 'snDir' ? v0 : q.az * 180 / Math.PI);
        if (SND.ch) SND.ch.apply(stateAt(sndPos()), SND.playing ? 'live' : 'set');
      }
      sndSync(); sndKeys(); changed(mm);
      return;
    }
    if (!k || T.tab !== 'sound' || !e.target.closest('#tools')) return;
    const S = SS(), v = fromS(k, e.target.value), was = S.pa[k] && S.pk[k] ? S.pk[k].length : 0;
    setParam(k, v);
    if (S.pa[k] && S.pk[k].length !== was) sndKeys();
    // a detail changed by hand: it is no longer the preset, and no longer a look
    if (P[k].g === 'r') S.sp = '';
    if (P[k].g === 'h') S.rm = '';
    if (k !== 'vol') S.look = '';
    $('#sno-' + k).textContent = F[P[k].f](v);
    sndMacros();
    if (P[k].g === 'p') { sndRead(); sndMap(); }
    changed(k);
  }

  function onKey(e) {
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Escape') { close(); return; }
    if (tag === 'input' && e.target.type === 'text' || tag === 'textarea') return;
    if (T.tab === 'slowmo' && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'i' || e.key === 'I' || e.key === 'o' || e.key === 'O')) { smAct(/i/i.test(e.key) ? 'smIn' : 'smOut'); return; }
    if (T.tab !== 'sound') return;
    if (e.key === ' ' && tag !== 'button' && tag !== 'select') { e.preventDefault(); if (SND.buf) (SND.playing ? sndPause() : sndPlay()); }
    else if ((e.key === 'k' || e.key === 'K') && SND.buf && SS().ui === 'adv') addKeyNow();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && SND.ksel.size && tag !== 'select') { e.preventDefault(); deleteKeys(new Set(SND.ksel)); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && tag !== 'select') { e.preventDefault(); SND.ksel = new Set(allKeys().map(x => x.key)); sndKeys(); sndMap(); }
  }

  window.TFTools = {
    init(api) {
      A = api; L = api.L; Core = api.Core;
      document.addEventListener('input', sndInput);
    },
    open, close, onDrop, onKey,
    isOpen: () => T.open,
    // a tool is working (also with the tools window closed) – the panel must not reload itself now
    busy: () => !!T.run || Object.keys(T.items).some(k => T.items[k].some(x => x.testing)),
    sourcesFromAssets: list => list.map(fromAsset).filter(Boolean),
    // for tests
    _T: T, _SND: SND, _posAt: posAt, _geo: geo, _render: () => sndRender(), _scenePlan: scenePlan, _scDir: scDir
  };
})();
