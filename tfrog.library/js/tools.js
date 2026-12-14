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

  const T = { open: false, tab: 'upscale', items: { upscale: [], depth: [], scenes: [], slowmo: [] }, sel: { upscale: null, depth: null, scenes: null, slowmo: null }, run: null, check: null, nid: 1, busy: null, queue: [], recent: [] };

  /* The tools' settings: OS() the ones for all clips (saved), O() the ones the right column shows and changes – the
     selected clip's own settings (“Only this one”), or, when it waits in the queue / works, the ones it goes with. */
  function OS() { const s = L.settings; return normO(s.tools && typeof s.tools === 'object' ? s.tools : (s.tools = {}), true); }
  const itemTabs = { upscale: 1, depth: 1, scenes: 1, slowmo: 1 };
  const selItem = () => itemTabs[T.tab] ? T.items[T.tab].find(x => x.id === T.sel[T.tab]) || null : null;
  function O() {
    const it = selItem();
    if (it && it.jo) return it.jo;
    if (it && it.o) return normO(it.o);
    return OS();
  }
  // a clip's own settings: only what the tools use (not the folder list, sound presets …)
  const pickO = o => JSON.parse(JSON.stringify({ up: o.up, depth: o.depth, sc: o.sc, sm: o.sm, where: o.where, dir: o.dir, ae: o.ae }));
  function normO(o, shared) {
    const d = {
      up: { model: 'fallin_soft', scale: '2', preset: 'high', fit: '' },
      depth: { model: 'vits', look: 'gray', cmap: 'inferno', size: '518' },
      sc: { method: 'ai', th: '0.5', min: '0.25', one: 'del', out: 'clips', cut: 'exact', where: 'sub', dir: '', flat: 'sub', ae: 'none' },
      sm: { model: 'gmfss', mode: 'slow', factor: '4', fps: '60', dup: '3', codec: 'prores', scale: '1' },
      where: 'sub', dir: '', ae: { upscale: 'replace', depth: 'add', sound: 'add', slowmo: 'replace' }
    };
    // filled up in place: the objects stay the same, so a reference kept across an await still works
    ['up', 'depth', 'sc', 'sm', 'ae'].forEach(k => {
      if (!o[k] || typeof o[k] !== 'object') o[k] = {};
      Object.keys(d[k]).forEach(x => { if (o[k][x] === undefined) o[k][x] = d[k][x]; });
    });
    if (!o.where) o.where = d.where;
    if (!o.dir) o.dir = '';
    if (shared && !Array.isArray(o.dirs)) o.dirs = o.dir ? [o.dir] : [];
    // 1.11: one chosen folder for everything
    if (o.sc.where === 'custom') { o.sc.where = o.dir ? 'dir' : 'sub'; o.sc.dir = o.dir; }
    if (o.sc.where === 'dir' && !o.sc.dir) o.sc.where = 'sub';
    return o;
  }
  // folders chosen before – picked again from the list, no dialog
  function addRecent(p) {
    const o = OS();
    o.dirs = [p].concat(o.dirs.filter(x => Core.normKey(x) !== Core.normKey(p))).slice(0, 6);
  }
  // a folder used before: its name, then where it is (shortened)
  const dirLabel = d => { const n = Core.path.basename(d) || d, up = Core.path.dirname(d); return n + '   ·   ' + (up.length > 42 ? '…' + up.slice(-40) : up); };
  const dirOpts = () => OS().dirs.map((d, i) => ['dir:' + i, dirLabel(d)]);
  // the options of “Save to” in groups: next to the file · folders used before · choose another
  const whereGroups = first => [[null, first]].concat(OS().dirs.length ? [['Folders used before', dirOpts()]] : [], [[null, [['pick', 'Choose a folder …']].concat(OS().dirs.length ? [['forget', 'Forget the folders used before']] : [])]]);
  function scWhereOpts() {
    return whereGroups([['sub', 'Folder “<name> scenes” next to the file'], ['next', 'Next to the file']]);
  }
  function scWhereVal() {
    const o = O(), c = o.sc;
    if (c.where !== 'dir') return c.where;
    const i = OS().dirs.findIndex(x => Core.normKey(x) === Core.normKey(c.dir));
    return i >= 0 ? 'dir:' + i : 'sub';
  }
  // where the clips of a video go
  function scDir(src, o) {
    const c = (o || O()).sc, name = Core.path.basename(src.path).replace(/\.[^.]+$/, '');
    if (c.where === 'dir' && c.dir) return c.flat === 'flat' ? c.dir : Core.path.join(c.dir, name + ' scenes');
    if (c.where === 'next') return Core.path.dirname(src.path);
    return Core.path.join(Core.path.dirname(src.path), name + ' scenes');
  }
  const opt1 = (o, v) => '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
  // list: [value, text] options – or groups [label | null, [options]] (a label: an own group, set apart)
  const sel = (id, list, v, attrs) => '<select id="' + id + '"' + (attrs || '') + '>' + list.map(o => Array.isArray(o[1])
    ? (o[0] ? '<optgroup label="' + esc(o[0]) + '">' + o[1].map(x => opt1(x, v)).join('') + '</optgroup>' : o[1].map(x => opt1(x, v)).join('') + (o[1].length ? '<option disabled>──────────</option>' : ''))
    : opt1(o, v)).join('').replace(/<option disabled>──────────<\/option>(?=<\/select>|$)/, '') + '</select>';
  // (a Mac names some keys and things differently – app.js: OSX)
  const osx = s => A && A.OSX ? A.OSX(s) : s;
  const field = (label, ctl, tip) => '<label class="tf"' + (tip ? ' data-tip="' + esc(osx(tip)) + '"' : '') + '><span>' + esc(label) + '</span>' + ctl + '</label>';
  const fmtT = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return m + ':' + (s % 60).toFixed(1).padStart(4, '0'); };

  /* ================= Overlay ================= */
  /* The tools open in the main area, where the clips are – the header and the folders stay (like scene packs).
     The header's tool buttons switch between them, a folder on the left goes back to the clips. */
  const TITLE = {
    upscale: [ICON.up, 'Upscale', 'AI · 2× or 4× with anime models'],
    depth: [ICON.depth, 'Depth map', 'AI · for fog, depth of field and 3D camera moves'],
    scenes: [ICON.cut, 'Scene cut', 'AI · one clip per scene of an episode'],
    slowmo: [ICON.slow, 'Slow motion', 'AI frame interpolation for anime'],
    sound: [ICON.snd, 'Sound in space', 'devices, rooms and where the sound is']
  };
  function build() {
    if ($('#tools')) return;
    const el = document.createElement('div');
    el.id = 'tools';
    el.innerHTML = '<div class="tl-head"><span class="tl-ttl" id="tlTtl"></span><span class="sp"></span>' +
      '<button class="ib tl-x" data-tip="Back to the clips (Esc)">✕</button></div><div class="tl-body" id="tlBody"></div>';
    const main = $('#main');
    (main || document.body).appendChild(el);
    if (main) {
      el.classList.add('docked');
      const ro = new ResizeObserver(dock);
      ro.observe(main); if ($('#gridwrap')) ro.observe($('#gridwrap'));
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    // right-click in a tool never reaches the clip grid's menu
    el.addEventListener('contextmenu', e => { e.stopPropagation(); if (!e.target.closest('input, textarea')) e.preventDefault(); });
    el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  }
  // over the clips, exactly (the folder bar can be resized or hidden) – and its width decides the layout
  function dock() {
    const el = $('#tools'), g = $('#gridwrap');
    if (!el || !T.open) return;
    if (el.classList.contains('docked') && g) el.style.left = g.offsetLeft + 'px';
    const w = el.clientWidth;
    el.classList.toggle('w-md', w < 860);
    el.classList.toggle('w-sm', w < 620);
  }
  function open(tab, sources) {
    build();
    if (!T.open) { T.modelsP = null; T.models = null; }
    T.open = true;
    $('#tools').classList.add('on');
    if (tab) T.tab = tab;
    dock();
    render();
    if (sources && sources.length) addSources(sources, T.tab);
  }
  function close() {
    if (SND.playing) sndPause();
    smVideoOff();
    T.open = false;
    const el = $('#tools');
    if (el) el.classList.remove('on');
    if (A.toolShown) A.toolShown(null);
  }
  function render() {
    const tt = TITLE[T.tab];
    if (tt && $('#tlTtl')) $('#tlTtl').innerHTML = tt[0] + '<b>' + esc(tt[1]) + '</b><span>' + esc(tt[2]) + '</span>';
    if (A.toolShown) A.toolShown(T.tab);
    seen(T.tab);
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
    const eg = t.closest('.eg[data-atw]');
    if (eg) {
      const k = T.tab + '.' + eg.dataset.atw, shut = aiTw().filter(Boolean), i = shut.indexOf(k);
      if (i >= 0) shut.splice(i, 1); else shut.push(k);
      OS().aiTw = shut.join('|');
      eg.classList.toggle('open', i >= 0);
      eg.nextElementSibling.classList.toggle('on', i >= 0);
      L.saveSettings();
      return;
    }
    const act = t.closest('[data-act]');
    if (act) { aiAct(act.dataset.act, act, e); return; }
    const uq = t.closest('[data-unq]');
    if (uq) { if (uq.dataset.unq) unqueue(+uq.dataset.unq); return; }
    const rm = t.closest('[data-rm]');
    if (rm) { removeItem(+rm.closest('.tl-it').dataset.id); return; }
    const fr = t.closest('[data-fresh]');
    if (fr) {
      const it = findItem(+fr.closest('.tl-it').dataset.id);
      if (it && window.confirm('Start “' + it.src.name + '” over? What was cut so far is deleted.')) { L.sceneDiscard(it.src.path, scDir(it.src, itemO(it))); T.rv = (T.rv || 0) + 1; drawItems(); }
      return;
    }
    const op = t.closest('[data-open]');
    if (op) { const it = findItem(+op.closest('.tl-it').dataset.id); if (it && it.out) L.reveal(it.out); return; }
    const row = t.closest('.tl-it');
    if (row) { if (T.sel[T.tab] !== +row.dataset.id) { T.sel[T.tab] = +row.dataset.id; drawItems(); drawPreview(); drawEc(); } }
  }
  function onChange(e) {
    if (T.tab === 'sound') { sndChange(e); return; }
    const o = O(), id = e.target.id, v = e.target.value;
    const map = { tUpModel: ['up', 'model'], tUpScale: ['up', 'scale'], tUpQ: ['up', 'preset'], tUpFit: ['up', 'fit'], tDpModel: ['depth', 'model'], tDpLook: ['depth', 'look'], tDpCmap: ['depth', 'cmap'], tDpSize: ['depth', 'size'],
      tScMethod: ['sc', 'method'], tScTh: ['sc', 'th'], tScMin: ['sc', 'min'], tScOne: ['sc', 'one'], tScOut: ['sc', 'out'], tScCut: ['sc', 'cut'], tScFlat: ['sc', 'flat'], tScAe: ['sc', 'ae'],
      tSmModel: ['sm', 'model'], tSmMode: ['sm', 'mode'], tSmFactor: ['sm', 'factor'], tSmFps: ['sm', 'fps'], tSmDup: ['sm', 'dup'], tSmCodec: ['sm', 'codec'], tSmScale: ['sm', 'scale'] };
    if (id === 'smInT' || id === 'smOutT') { smTyped(id, v); return; }
    if (id === 'tPreTpl') {
      // the list of templates is asked from After Effects only when it is wanted (asking puts an item into its render queue for a moment)
      if (v === 'load') { const it = T.items[T.tab].find(x => x.src.pre); e.target.value = L.settings.toolPreTpl || ''; if (it) preTemplates(it.src.pre.item); return; }
      L.settings.toolPreTpl = v; L.saveSettings();
      return;
    }
    if ((id === 'tScWhere' || id === 'tWhere') && v === 'forget') {
      OS().dirs = [];
      if (o.where === 'custom') { o.where = 'sub'; o.dir = ''; }
      if (o.sc.where === 'dir') { o.sc.where = 'sub'; o.sc.dir = ''; }
      L.saveSettings(); render(); A.toast('The folders used before are forgotten');
      return;
    }
    if (id === 'tScWhere') {
      const c = o.sc;
      if (v === 'pick') { chooseDir().then(p => { if (p) { c.where = 'dir'; c.dir = p; } L.saveSettings(); render(); }); return; }
      if (v.indexOf('dir:') === 0) { c.where = 'dir'; c.dir = OS().dirs[+v.slice(4)] || ''; if (!c.dir) c.where = 'sub'; }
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
      if (v.indexOf('dir:') === 0) { o.dir = OS().dirs[+v.slice(4)] || ''; o.where = o.dir ? 'custom' : 'sub'; L.saveSettings(); render(); return; }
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
    return whereGroups(WHERE.filter(w => w[0] !== 'custom'));
  }
  function whereVal() {
    const o = O();
    if (o.where !== 'custom') return o.where;
    const i = OS().dirs.findIndex(x => Core.normKey(x) === Core.normKey(o.dir));
    return i >= 0 ? 'dir:' + i : 'sub';
  }

  /* ================= Upscale / Depth map ================= */
  /* Laid out like After Effects: sources left (Project), the picture in the middle (Composition),
     the settings right (Effect Controls, twirl-down groups) – the start button under them. */
  const ln = (lbl, ctl, tip, off) => '<div class="ep' + (off ? ' off' : '') + '"' + (tip ? ' data-tip="' + esc(osx(tip)) + '"' : '') + '><span class="ep-s"></span><span class="ep-l">' + esc(lbl) + '</span><span class="ep-v">' + ctl + '</span></div>';
  const aiTw = () => { const o = OS(); if (typeof o.aiTw !== 'string') o.aiTw = ''; return o.aiTw.split('|'); };
  const tw = (key, title, body) => { const shut = aiTw().indexOf(T.tab + '.' + key) >= 0; return '<div class="eg' + (shut ? '' : ' open') + '" data-atw="' + key + '"><i class="tw">▶</i><span>' + esc(title) + '</span></div><div class="eg-b' + (shut ? '' : ' on') + '">' + body + '</div>'; };
  function aiGroups() {
    T.ecSrc = O();
    const o = O(), tab = T.tab, up = tab === 'upscale', sc = tab === 'scenes', sm = tab === 'slowmo';
    const pre = !sc && T.items[tab].some(x => x.src.pre);
    const out = (first) => tw('out', 'Output', (first || '') +
      (pre ? ln('Pre-comp', sel('tPreTpl', preTplOpts(), L.settings.toolPreTpl || ''), 'A pre-comp has no file: After Effects renders it first (render queue) – only the part of the layer you see – into a temporary file that is deleted afterwards. This is the output module template it is rendered with. Automatic: “High Quality” or “Lossless” where After Effects has them, else the template a new render queue item starts with. Lossless files get big (1080p: about 9 GB a minute). While it renders, After Effects is busy; what waits in your render queue is not rendered along.') : '') +
      (sc ? '' : ln('Save to', sel('tWhere', whereOpts(), whereVal()), 'Subfolder: "' + (up ? 'Upscaled' : sm ? 'Slow motion' : 'Depth maps') + '" next to each file. Folders you choose stay in the list. Results in a library folder show up in the library too.' + (o.where === 'custom' && o.dir ? ' Now: ' + o.dir : '')) +
        ln('Then in AE', sel('tAe', AE_DO[tab], o.ae[tab]), up ? 'Replace: the layer you picked in AE gets the upscaled file – scaled so it stays the same size in the comp, with its anchor point in the middle of the clip and the clip in the middle of the comp.'
          : sm ? 'Replace: the layer gets the new clip – it starts where the layer starts, on the same frame, and runs on as slow motion (Time Stretch). Only the part of the layer you see in the comp is rendered. Add: the same, as a new layer above (same label).'
            : 'Add: the depth map goes right above the layer, same timing and position.')));
    if (sm) return tw('m', 'Interpolation',
      ln('Model', sel('tSmModel', smModelOpts(), o.sm.model), 'GMFSS Fortuna: made for anime – the cleanest lines and the fewest warped faces, slower. RIFE 4.6: fast, good for most shots. Both come in one download (≈ 100 MB) the first time.') +
      ln('Make', sel('tSmMode', SM_MODE, o.sm.mode), 'Slow motion: the clip gets 2–8× the frames. In After Effects it is stretched (Time Stretch) so it runs that much slower – without stutter. Smoother: same speed, more frames per second (24 → 60) – the comp needs that frame rate too.') +
      (o.sm.mode === 'fps' ? ln('Frame rate', sel('tSmFps', SM_FPS, o.sm.fps), 'A 23.976 fps video becomes 59.94 (not 60) and so on – the NTSC rates stay NTSC. The sound stays in the file.')
        : ln('Speed', sel('tSmFactor', SM_FACTOR, o.sm.factor), 'How much slower. The file has the same length, with 2–8× the frames – After Effects stretches the layer (Time Stretch 200–800 %).')) +
      ln('Repeated drawings', sel('tSmDup', SM_DUP, o.sm.dup), 'Anime is mostly drawn “on twos or threes”: a drawing stays for 2–3 frames. Interpolating that as it is keeps the stutter – so repeated drawings are found and only the real changes are interpolated. A drawing that stays longer is a hold and stays still. Grainy video: for film grain or noise that changes every frame.') +
      ln('Motion detail', sel('tSmScale', SM_SCALE, o.sm.scale), 'How fine the motion is measured. Lower: for 4K, or if the graphics card runs out of memory.')) +
      out(ln('File', sel('tSmCodec', SM_CODEC, o.sm.codec), 'ProRes 422 HQ: best for editing in After Effects (big files). H.264: small files.'));
    if (sc) {
      const nc = o.sc.out !== 'clips';
      return tw('d', 'Detection',
        ln('Find cuts with', sel('tScMethod', SC_METHOD, o.sc.method), 'AI: TransNetV2, the scene detection AMVerge uses – sees real cuts, ignores flashes and camera moves. Simple: ffmpeg compares the pictures – no AI needed, but misses soft cuts and splits at flashes.') +
        ln('Sensitivity', sel('tScTh', SC_TH, o.sc.th), 'More cuts: also finds cuts in dark or similar-looking scenes. Fewer: only clear cuts.') +
        ln('1-frame scenes', sel('tScOne', SC_ONE, o.sc.one), 'Scenes that are only one frame long (flashes, a frame left over at a cut): Delete – no clip / the piece is removed from the layer. Keep – they stay as their own scene.') +
        ln('Very short scenes', sel('tScMin', SC_MIN, o.sc.min), 'Scenes shorter than this are added to the scene they touch (the one before).')) +
        tw('r', 'Result',
          ln('Result', sel('tScOut', SC_OUT, o.sc.out), 'Clips: one video per scene (named like AMVerge: name_0001.mp4 …) – in a library folder they show up in the library. Split the layer: the AE layer is cut at every scene change (like Ctrl+Shift+D). Markers: one marker per cut on the layer.') +
          ln('Clips', sel('tScCut', SC_CUT, o.sc.cut, nc ? ' disabled' : ''), 'Exact: frame-exact, new high-quality H.264 (slower). Fast: copies the video as it is – very fast, but each clip starts at the nearest keyframe.', nc) +
          ln('Save clips to', sel('tScWhere', scWhereOpts(), scWhereVal(), nc ? ' disabled' : ''), o.sc.where === 'dir' && o.sc.dir ? 'Now: ' + o.sc.dir + ' – folders you chose stay in this list.' : 'Folders you choose stay in this list – pick them again without searching.', nc) +
          ln('In that folder', sel('tScFlat', SC_FLAT, o.sc.flat, nc || o.sc.where !== 'dir' ? ' disabled' : ''), 'For a folder you chose: one subfolder per video, or all clips straight into it.', nc || o.sc.where !== 'dir') +
          ln('Then in AE', sel('tScAe', SC_AE, o.sc.ae, nc ? ' disabled' : ''), 'Import: the clips go into the project (in their library folder, or a bin “<name> scenes”). Put them where the scenes are: for a layer from AE every clip lands exactly where its scene is (the original layer is switched off); for a library video they go one after another from the playhead.', nc));
    }
    if (up) return tw('m', 'Upscale',
      ln('Model', sel('tUpModel', modelOpts('Upscale', UP_MODELS, 'upscale:'), o.up.model), 'Anime upscalers – ✓ = downloaded. Fallin Soft is the safe choice (no oversharpening, removes compression artifacts); Fallin Strong is sharper; ShuffleCUGAN for everything else. All of AMVerge’s upscalers are listed; one that is not downloaded yet is downloaded the first time (⚙ › AI).') +
      ln('Scale', sel('tUpScale', scaleOpts(), upScale())) +
      ln('Size limit', sel('tUpFit', FIT, o.up.fit), 'Scales the result down if it would be bigger.')) +
      out(ln('File quality', sel('tUpQ', QUALITY, o.up.preset), 'H.264 quality of the result (Archival = biggest files).'));
    return tw('m', 'Depth map',
      ln('Model', sel('tDpModel', modelOpts('Depth map', DEPTH_MODELS, 'depth:'), o.depth.model), 'Depth Anything V2 – ✓ = downloaded. Small is fast, Large has the most detail (1.3 GB download the first time).') +
      ln('Detail', sel('tDpSize', DETAIL, o.depth.size), 'Size the model looks at. Higher = finer edges, slower.')) +
      tw('l', 'Look',
        ln('Look', sel('tDpLook', LOOKS, o.depth.look), 'Grayscale: white = near, black = far – what effects like Displacement Map or Camera Lens Blur expect.') +
        ln('Colors', sel('tDpCmap', CMAPS, o.depth.cmap, o.depth.look !== 'color' ? ' disabled' : ''), '', o.depth.look !== 'color')) +
      out();
  }
  async function renderAi() {
    const tab = T.tab, sc = tab === 'scenes', sm = tab === 'slowmo';
    const tt = TITLE[tab];
    $('#tlBody').innerHTML =
      '<div class="ai-main">' +
      '<div class="sn-col ai-src"><div class="col-h">Sources<span class="ai-n" id="tlCount"></span><span class="sp"></span>' +
      '<button class="ib sm" data-act="add" data-tip="Add clips: library selection, layers selected in After Effects (clips or pre-comps), files – or drop them here">＋</button></div>' +
      '<div class="tl-list" id="tlList"></div></div>' +
      '<div class="sn-col ai-pv"><div class="col-h"><span class="ai-pvn" id="tlPvn">Preview</span></div>' +
      '<div class="tl-prev" id="tlPrev"></div><div class="tl-note" id="tlNote"></div></div>' +
      '<div class="sn-col ai-ec"><div class="col-h"><span class="ai-fx">fx</span>' + esc(tt ? tt[1] : '') + '<span class="sp"></span>' +
      '<button class="lnk" data-act="aiReset" data-tip="These settings back to the start">Reset</button></div>' +
      '<div class="ai-scope" id="tlScope">' + scopeHtml() + '</div>' +
      '<div class="ec-b' + (scopeLocked() ? ' locked' : '') + '" id="tlEc">' + aiGroups() + '</div>' +
      '<div class="ai-go"><span class="tl-stat" id="tlStat"></span><button class="btn" data-act="queue" id="tlQueue" hidden data-tip="These clips go into the queue with the settings and folder as they are now – they start by themselves after the ones before">Add to the queue</button><button class="btn pri" data-act="start" id="tlStart">' + startLabel() + '</button></div></div>' +
      '</div>';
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
  function modelInfo(tab, o) {
    if (tab === 'slowmo') return (T.models || []).find(m => m.id === 'vfi:gmfss') || null;
    o = o || O();
    const id = tab === 'upscale' ? 'upscale:' + o.up.model : 'depth:' + o.depth.model;
    return (T.models || []).find(m => m.id === id) || null;
  }
  const upScale = o => { o = o || O(); const l = scaleOpts(o); return l.some(x => x[0] === String(o.up.scale)) ? String(o.up.scale) : l[0][0]; };
  function scaleOpts(o) {
    const m = modelInfo('upscale', o);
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
    // all fine: no note (it is only there when something is missing – with what to do)
    if ((tab === 'scenes' && O().sc.method === 'ffmpeg') || (tab === 'slowmo' && st && st.torch) || (st && st.ok && st[tab])) { el.className = 'tl-note'; el.innerHTML = ''; return; }
    el.className = 'tl-note warn';
    if (!st || st.error === 'nopython') {
      el.innerHTML = '<b>Needs the AI.</b> <button class="btn sm pri" data-act="installai">Install AI …</button> puts everything into one folder (≈ 8 GB, independent of AMVerge). With AMVerge 2 the panel uses its AI tools instead. ' +
        '<button class="btn sm" data-act="recheck">Check again</button>';
      return;
    }
    const miss = tab === 'slowmo' ? 'PyTorch' : !st.amverge ? 'the amverge package' : tab === 'upscale' ? 'the Upscale parts (spandrel)' : tab === 'scenes' ? 'the scene detection (transnetv2-pytorch)' : 'the Depth map parts (torchvision)';
    el.innerHTML = '<b>' + esc(st.python) + '</b> is missing ' + miss + (st.error ? ' (' + esc(st.error) + ')' : '') + '. ' +
      (st.source === 'amverge' ? 'Turn on the <i>' + (tab === 'upscale' ? 'Upscale' : 'Depth map') + '</i> tool in AMVerge 2 once, or install it here: ' : '') +
      (st.source === 'own' ? '<button class="btn sm" data-act="installai">Repair: Install AI …</button>' : '<button class="btn sm" data-act="install">Install (pip install amverge[upscale,depth,ml]==' + esc(Core.amvergeWanted(st.source, st.amverge)) + ')</button>') + ' <button class="btn sm" data-act="installai">Install own AI …</button> <button class="btn sm" data-act="recheck">Check again</button>';
  }
  function findItem(id) { return T.items.upscale.concat(T.items.depth, T.items.scenes, T.items.slowmo).find(x => x.id === id); }
  function srcInfo(s) {
    const p = [];
    if (s.w) p.push(s.w + '×' + s.h);
    if (s.type === 'sequence' && s.seq) p.push(s.seq.count ? s.seq.count + ' frames' : 'sequence');
    else if (s.dur) p.push(A.fmtDur(s.dur));
    if (s.pre) p.push('pre-comp');
    if (s.ae && s.ae.layerName) p.push('AE layer “' + s.ae.layerName + '”');
    return p.join(' · ');
  }
  // the settings a clip goes with: its job's (working or in the queue), else the ones shown now
  const jobOf = it => it && it.job ? (T.cur && T.cur.id === it.job ? T.cur : T.queue.find(j => j.id === it.job)) || null : null;
  const itemO = it => it && it.jo ? it.jo : it && it.o ? normO(it.o) : OS();
  // where the result of a clip goes – shown for clips that wait in the queue (each job has its own folder)
  function whereInfo(it) {
    const o = itemO(it);
    if (T.tab === 'scenes') { const c = o.sc; return c.out !== 'clips' ? '' : c.where === 'dir' && c.dir ? Core.path.basename(c.dir) : c.where === 'next' ? 'next to the file' : '“… scenes” next to the file'; }
    const by = it && it.src.pre ? (it.src.pre.saved ? 'the project' : 'Documents (the project is not saved)') : 'the file';
    return o.where === 'custom' && o.dir ? Core.path.basename(o.dir) : o.where === 'next' ? 'next to ' + by : 'subfolder next to ' + by;
  }
  function outInfo(s, it) {
    const o = itemO(it);
    if (T.tab === 'slowmo') {
      const r = it && it.rng;
      const part = r ? ' · part ' + fmtT(r.a) + '–' + fmtT(r.b) : '';
      return part + (o.sm.mode === 'fps' ? ' → ' + o.sm.fps + ' fps' : ' → ' + o.sm.factor + '× slower');
    }
    if (T.tab !== 'upscale' || !s.w) return '';
    let w = s.w * +upScale(o), h = s.h * +upScale(o);
    if (o.up.fit) { const f = o.up.fit.split('x').map(Number); const k = Math.min(1, f[0] / w, f[1] / h); w = Math.round(w * k); h = Math.round(h * k); }
    return ' → ' + w + '×' + h;
  }
  const tabIcon = () => T.tab === 'upscale' ? ICON.up : T.tab === 'scenes' ? ICON.cut : T.tab === 'slowmo' ? ICON.slow : ICON.depth;
  function drawItems() {
    const el = $('#tlList');
    if (!el) return;
    const list = T.items[T.tab];
    const nSel = A.selected().filter(a => /^(video|image|sequence)$/.test(a.type)).length;
    const cnt = $('#tlCount');
    if (cnt) cnt.textContent = list.length ? String(list.length) : '';
    if (!list.length) {
      el.innerHTML = '<div class="tl-drop"><span>' + (T.tab === 'scenes' ? 'Drop episodes here' : 'Drop clips here') + ', or take them from</span>' +
        '<button class="btn sm" data-act="fromLib"' + (nSel ? '' : ' disabled') + '>Library selection' + (nSel ? ' (' + nSel + ')' : '') + '</button>' +
        '<button class="btn sm" data-act="fromAe"' + (A.CEP.available ? '' : ' disabled') + '>Selected in After Effects</button>' +
        '<button class="btn sm" data-act="files">Files …</button></div>';
      return;
    }
    el.innerHTML = list.map(it => {
      const s = it.src, th = it.thumb ? '<img src="' + esc(it.thumb) + '" alt="">' : '<i>' + esc((s.pre ? 'COMP' : s.type === 'sequence' ? 'SEQ' : (Core.path.basename(s.path).split('.').pop() || '').toUpperCase())) + '</i>';
      let st = '';
      if (it.state === 'run') st = it.prog ? progRow(it) : '<span class="tl-pg"><i style="width:' + (it.pct || 0) + '%"></i></span><small>' + esc(it.msg || '') + '</small>';
      else if (it.state === 'done') st = '<small class="ok">✓ ' + esc(it.doneMsg || 'Done') + '</small>' + (it.out ? '<button class="lnk" data-open>Show</button>' : '');
      else if (it.state === 'err') st = '<small class="err" title="' + esc(it.msg) + '">✕ ' + esc(it.msg) + '</small>';
      else if (it.state === 'stop') st = '<small>Stopped</small>';
      // an unfinished cut: Start goes on there
      const rs = T.tab === 'scenes' && it.state !== 'run' ? scResume(it) : null;
      if (rs && it.state !== 'queue') st = (it.state === 'err' ? st + '<br>' : '') + '<small class="tl-rs">⏸ Stopped at ' + Math.floor(rs.pct) + ' % – Start goes on from there</small><button class="lnk" data-fresh>Start over</button>';
      else if (it.state === 'queue') { const j = jobOf(it), n = j ? T.queue.indexOf(j) + 1 : 0; st = '<small>In the queue' + (n ? ' · ' + n + '.' : '') + ' → ' + esc(whereInfo(it)) + '</small><button class="lnk" data-unq="' + (j ? j.id : '') + '">Take out</button>'; }
      else if (T.busy && !it.job && it.state !== 'done') st = '<small>New – “Add to the queue” below</small>';
      return '<div class="tl-it' + (T.sel[T.tab] === it.id ? ' on' : '') + ' s-' + it.state + '" data-id="' + it.id + '"><span class="tl-th">' + th + '</span>' +
        '<span class="tl-nm"><b>' + esc(s.name) + '</b>' + (it.o && !it.jo && it.state !== 'done' ? '<em class="tl-own" data-tip="Has settings of its own – select it to see them">own settings</em>' : '') + '<small>' + esc(srcInfo(s) + outInfo(s, it)) + '</small>' + (st ? '<span class="tl-st">' + st + '</span>' : '') + '</span>' +
        (it.state === 'run' ? '' : '<button class="tl-x2" data-rm title="Remove">×</button>') + '</div>';
    }).join('');
  }
  /* Whose settings the right column shows: “For all” (every clip without settings of its own) or “Only this one”
     (the selected clip gets its own) – a clip in the queue keeps the ones it was queued with (changes count for it),
     the one that works can't be changed. */
  const unitN = () => T.tab === 'scenes' ? 'videos' : 'clips';
  const scopeLocked = () => { const it = selItem(); return !!(it && it.state === 'run'); };
  function scopeHtml() {
    const it = selItem(), list = itemTabs[T.tab] ? T.items[T.tab] : [];
    if (!list.length) return '';
    const nm = it ? '“' + esc(it.src.name) + '”' : '';
    if (it && it.state === 'run') return '<span class="sc-t">Settings of ' + nm + ' – working, they stay as they are</span>';
    if (it && it.jo) return '<span class="sc-t">Settings of ' + nm + ' in the queue – changes count for it</span>';
    const nAll = list.filter(x => !x.o && !x.jo && x.state !== 'done').length;
    return '<span class="seg">' +
      '<span data-act="scAll" class="' + (it && it.o ? '' : 'on') + '" data-tip="These settings are for every ' + (T.tab === 'scenes' ? 'video' : 'clip') + ' without settings of its own">For all ' + unitN() + (nAll ? ' (' + nAll + ')' : '') + '</span>' +
      '<span data-act="scOwn" class="' + (it && it.o ? 'on' : '') + (it ? '' : ' dis') + '" data-tip="' + (it ? 'Settings only for ' + esc(it.src.name) + ' (e.g. another folder)' : 'Select one on the left first') + '">Only ' + (it ? nm : 'this one') + '</span></span>' +
      (it && it.o ? ' <button class="lnk" data-act="scToAll" data-tip="Make these the settings for all ' + unitN() + '">Use for all</button>' : '');
  }
  function drawEc() {
    const sc = $('#tlScope'), ec = $('#tlEc');
    if (sc) sc.innerHTML = scopeHtml();
    if (ec) { ec.innerHTML = aiGroups(); ec.classList.toggle('locked', scopeLocked()); }
    drawStart();
  }
  function drawPreview() {
    const el = $('#tlPrev');
    if (!el) return;
    const list = T.items[T.tab];
    let it = list.find(x => x.id === T.sel[T.tab]) || list.find(x => x.state === 'run') || list[0];
    if (T.run && T.run.tab === T.tab && T.run.item) it = T.run.item;
    const nm = $('#tlPvn');
    if (nm) nm.textContent = it ? it.src.name : 'Preview';
    if (!it) {
      if (T.tab === 'slowmo') smVideoOff();
      el.classList.add('on', 'empty');
      el.innerHTML = '<div class="tl-hint"><div class="tl-dic">' + tabIcon() + '</div><b>' + (T.tab === 'scenes' ? 'Drop videos (episodes) here' : T.tab === 'slowmo' ? 'Drop clips here' : 'Drop videos or pictures here') + '</b>' +
        '<span>or add them on the left – from the library, After Effects or files</span></div>';
      return;
    }
    el.classList.remove('empty');
    if (T.tab === 'slowmo') { smPreview(el); return; }
    el.classList.add('on');
    const img = it.live || it.thumb;
    el.innerHTML = img ? '<img src="' + esc(img) + '" alt="">' : '<span>' + esc(it.src.name) + (it.src.pre ? '<small class="pre-note">' + esc(preNote(it)) + '</small>' : '') + '</span>';
    if (it.live) el.insertAdjacentHTML('beforeend', '<em>live</em>');
    if (T.tab === 'scenes' && it.prog && it.state === 'run') el.insertAdjacentHTML('beforeend', '<div class="sc-card" id="scCard">' + progCard(it) + '</div>');
  }
  function drawStart() {
    const b = $('#tlStart'), q = $('#tlQueue');
    if (!b) return;
    // working: Stop – and for clips added meanwhile “Add to the queue” (with the settings as they are now)
    const running = T.busy === T.tab, nFree = freeItems(T.tab).length, nQ = T.queue.filter(j => j.tab === T.tab).length;
    const addQ = !!T.busy && nFree > 0;
    b.textContent = running ? 'Stop' : addQ ? 'Add to the queue (' + nFree + ')' : nQ ? 'In the queue  ✕' : startLabel();
    b.classList.toggle('stop', running);
    b.classList.toggle('queued', !running && !addQ && nQ > 0);
    b.dataset.tip = running ? 'Stops after the clip that is working now is cleaned up'
      : addQ ? jobName(T.busy) + ' is working – these ' + A.plural(nFree, 'clip') + ' go into the queue with the settings and folder as they are now, and start by itself after it'
      : nQ ? 'Starts by itself when the one before is done – click to take it out of the queue' : '';
    if (q) {
      q.hidden = !(running && nFree > 0);
      q.textContent = 'Add to the queue (' + nFree + ')';
    }
    const st = $('#tlStat');
    if (st) {
      const list = T.items[T.tab], done = list.filter(x => x.state === 'done').length;
      const j = running && jobs().run;
      st.textContent = j && j.n ? j.i + ' / ' + j.n + ' · ' + Math.floor(j.pct) + ' %' : list.length ? A.plural(list.length, 'clip') + (done ? ' · ' + done + ' done' : '') : '';
    }
  }

  async function aiAct(act, el, e) {
    if (act === 'start') {
      if (T.busy === T.tab) stopRun();
      else if (!freeItems(T.tab).length && T.queue.some(j => j.tab === T.tab)) unqueue(T.tab);
      else startRun(T.tab);
      return;
    }
    if (act === 'queue') { startRun(T.tab); return; }
    if (act === 'scOwn') { const it = selItem(); if (!it || it.o || it.jo) return; it.o = pickO(OS()); drawEc(); drawItems(); return; }
    if (act === 'scAll') { const it = selItem(); if (!it || !it.o) return; delete it.o; drawEc(); drawItems(); A.toast('“' + it.src.name + '” uses the settings for all again'); return; }
    if (act === 'scToAll') { const it = selItem(); if (!it || !it.o) return; Object.assign(OS(), pickO(normO(it.o))); delete it.o; L.saveSettings(); drawEc(); drawItems(); A.toast('These are the settings for all ' + unitN() + ' now'); return; }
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
        { label: 'Remove all', dis: T.busy === T.tab, act: () => { T.items[T.tab] = []; dropEmptyJobs(); drawItems(); drawPreview(); drawStart(); } }
      ]);
      return;
    }
    if (act === 'recheck') { drawNote(await checkEngine(true)); return; }
    if (act === 'aiReset') {
      const o = O(), k = { upscale: 'up', depth: 'depth', scenes: 'sc', slowmo: 'sm' }[T.tab];
      if (k) { o[k] = {}; if (T.tab !== 'scenes') delete o.ae[T.tab]; O(); L.saveSettings(); render(); A.toast('Settings back to the start'); }
      return;
    }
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
      // a pre-comp: no file yet – After Effects renders it when the tool starts (preInput). Results go next to the project.
      if (x.kind === 'comp') {
        const name = String(x.name || 'Pre-comp');
        return {
          src: Object.assign({ path: Core.path.join(x.proj ? Core.path.dirname(x.proj) : L.userDocs(), 'pre-comp-' + x.item + '.mov'), type: 'video', name, w: x.w, h: x.h, dur: x.dur, fps: x.fps, audio: false, pre: { item: x.item, saved: !!x.proj } },
            x.comp ? { ae: { comp: x.comp, layer: x.layer, lid: x.lid, layerName: x.layerName, item: x.item, lin: x.lin, lout: x.lout, lst: x.lst, lsx: x.lsx, remap: x.remap, cfps: x.cfps } } : { ae: { item: x.item } }),
          thumb: ''
        };
      }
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
    if (tab === 'sound') { if (list && list[0] && !sndLoadMany(list)) sndLoad(list[0]); return; }
    const ok = (list || []).filter(x => x && (tab === 'scenes' ? x.src.type === 'video' && !x.src.pre : tab === 'slowmo' ? /^(video|sequence)$/.test(x.src.type) : /^(video|image|sequence)$/.test(x.src.type)));
    if (list && list.length && !ok.length) { A.toast(tab === 'scenes' ? (list.some(x => x && x.src.pre) ? 'Scene cut works on video files – not on pre-comps.' : 'Only videos.') : tab === 'slowmo' ? 'Only videos, image sequences and pre-comps.' : 'Only videos, pictures, image sequences and pre-comps.', true); return; }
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
    if (T.tab === tab) { drawItems(); drawPreview(); drawStart(); if (n && ok.some(x => x.src.pre)) drawEc(); }
  }
  // a job in the queue whose clips were all removed from the list goes too
  function dropEmptyJobs() {
    const n = T.queue.length;
    T.queue = T.queue.filter(j => j.items.some(x => T.items[j.tab].indexOf(x) >= 0));
    if (T.queue.length !== n) jobsChanged();
  }
  function removeItem(id) {
    const tab = T.tab;
    const hadPre = T.items[tab].some(x => x.src.pre);
    T.items[tab] = T.items[tab].filter(x => x.id !== id || x.state === 'run');
    dropEmptyJobs();
    drawItems(); drawPreview(); drawStart();
    if (hadPre && !T.items[tab].some(x => x.src.pre)) drawEc();
  }
  function onDrop(e) {
    const files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []).map(f => f.path).filter(Boolean);
    if (!files.length) return;
    const list = files.map(fromPath).filter(Boolean);
    if (T.tab === 'sound') { if (!sndLoadMany(list)) A.toast('No sound in that file.', true); return; }
    addSources(list, T.tab);
  }

  /* ---- pre-comps: After Effects renders them first ----
     A pre-comp has no file. When a tool starts, After Effects renders it with its render queue (host.jsx:
     tfLib_renderComp) into a folder of its own in the tools' temp folder – only the part that is needed, cut to whole
     frames of the pre-comp. That file is what the tool reads; it is deleted when the tool is done.
     -> { input, tmp, off }: off = the second of the pre-comp where the file starts (0 for a file) */
  const preNote = it => 'Pre-comp – After Effects renders ' + (layerRange(it.src) || it.rng ? 'the part that is used' : 'it') + ' when you start';
  async function preInput(it, from, dur, tab) {
    if (!it.src.pre) { const p = await L.toolInput(it.src, L.toolsTmp()); return { input: p.input, tmp: p.tmp, off: 0 }; }
    if (!A.CEP.available) throw new Error('A pre-comp can only be rendered inside After Effects');
    const fps = it.src.fps || 24, total = it.src.dur || 0;
    let a = 0, d = 0;
    if (dur > 0) {
      a = Math.max(0, Math.floor(from * fps + 1e-4) / fps);
      d = (Math.ceil((from + dur) * fps - 1e-4) + 1) / fps - a;
      if (total && a + d > total) d = total - a;
      if (a <= 0 && total && d >= total - 0.5 / fps) d = 0;   // that is all of it
    }
    it.msg = 'After Effects renders the pre-comp' + (d ? ' (' + fmtT(a) + '–' + fmtT(a + d) + ')' : '') + ' …';
    redraw(tab);
    const dir = Core.path.join(L.toolsTmp(), 'pre-' + it.id + '-' + Date.now().toString(36));
    const r = await A.jsx('tfLib_renderComp', { item: it.src.pre.item, from: a, dur: d, dir, tpl: L.settings.toolPreTpl || '' });
    if (!r || !r.ok) { L.removeTmp(dir); throw new Error(String((r && r.error) || 'After Effects gave no answer').replace(/^Error:\s*/, '')); }
    // a template without a picture (sound only) is no use here
    const info = await L.fileMeta(r.path).catch(() => null);
    if (info && !info.w && (info.tracks || []).length) { L.removeTmp(dir); throw new Error('The output template “' + (r.tpl || '?') + '” makes a file without a picture – choose another one (Output › Pre-comp)'); }
    if (r.note) A.toast(r.note + ' – rendered with “' + (r.tpl || 'the default') + '”.', true);
    // upscale and depth map read it with AMVerge's tools: an uncompressed AVI and the like become a video they know
    let input = r.path;
    if (tab !== 'slowmo') {
      try { input = await L.toolReadable(r.path, dir, info); } catch (e) { L.removeTmp(dir); throw e; }
    }
    return { input, tmp: dir, off: d ? a : 0, tpl: r.tpl };
  }
  // the output module templates of this After Effects – asked once, when the list is wanted ("Other templates …")
  function preTemplates(item) {
    if (T.preTpls || T.preTplsP) return;
    T.preTplsP = A.jsx('tfLib_renderTemplates', { item }).then(r => {
      T.preTplsP = null;
      if (!r || !r.ok) { A.toast('After Effects: ' + String((r && r.error) || 'no answer').replace(/^Error:\s*/, ''), true); return; }
      T.preTpls = { list: r.templates || [], def: r.def || '' };
      if (T.open && itemTabs[T.tab] && T.tab !== 'scenes') drawEc();
    });
  }
  function preTplOpts() {
    const t = T.preTpls, cur = L.settings.toolPreTpl || '';
    const list = t ? t.list.slice() : [];
    if (cur && list.indexOf(cur) < 0) list.unshift(cur);
    return [['', 'Automatic' + (!t ? '' : t.list.indexOf('High Quality') >= 0 ? ' (High Quality)' : t.list.indexOf('Lossless') >= 0 ? ' (Lossless)' : t.def ? ' (' + t.def + ')' : '')]].concat(list.map(n => [n, n]), t ? [] : [['load', 'Other templates of this After Effects …']]);
  }

  /* ---- running ---- */
  function cliArgs(tab, o) {
    o = o || O();
    if (tab === 'upscale') {
      const a = ['--model', o.up.model, '--scale', upScale(o), '--preset', o.up.preset];
      if (o.up.fit) { const f = o.up.fit.split('x'); a.push('--fit-w', f[0], '--fit-h', f[1]); }
      return a;
    }
    const a = ['--encoder', o.depth.model, '--input-size', String(o.depth.size), '--pred-only'];
    if (o.depth.look === 'color') a.push('--colormap', o.depth.cmap); else a.push('--grayscale');
    return a;
  }
  /* ---- jobs: one tool works at a time, the others wait in a queue and start by themselves.
     A job is the clips of a tool that weren't part of one yet, with the settings as they were when it was started
     or put into the queue – so while one works, more clips can be added, other settings and another folder picked
     and that put into the queue too (also for the same tool). They go on with the tools closed; the status bar shows
     them (app.js), done ones until they are looked at. ---- */
  const jobName = tab => (TITLE[tab] || [0, tab])[1];
  function jobsChanged() { if (A && A.jobsChanged) A.jobsChanged(); }
  // the clips of a tool that are in no job yet (added after one started, or new)
  const freeItems = tab => T.items[tab].filter(x => !x.job && x.state !== 'done' && x.state !== 'run' && x.state !== 'queue');
  function makeJob(tab) {
    const items = freeItems(tab);
    if (!items.length) return null;
    const job = { id: (T.jid = (T.jid || 0) + 1), tab, items, o: pickO(OS()) };
    // each clip goes with its own settings, or the ones for all – as they are now
    items.forEach(x => { x.job = job.id; x.jo = pickO(x.o ? normO(x.o) : OS()); });
    return job;
  }
  async function startRun(tab) {
    const job = makeJob(tab);
    if (!job) { A.toast(T.items[tab].length ? 'Everything is done or waiting – add more clips.' : 'Add clips first.', true); return; }
    if (T.busy) { queueJob(job); return; }
    runJob(job);
  }
  async function runJob(job) {
    T.busy = job.tab;
    T.cur = job;
    try {
      if (job.tab === 'scenes') await runScenes(job);
      else if (job.tab === 'slowmo') await runSlowmo(job);
      else await runAi(job.tab, job);
    } finally {
      job.items.forEach(x => { if (x.job === job.id) { delete x.job; delete x.jo; if (x.state === 'queue') x.state = 'wait'; } });
      T.busy = null;
      T.run = null;
      T.cur = null;
      redraw(job.tab);
      if (T.open) drawStart();
      jobsChanged();
      setTimeout(nextJob, 0);
    }
  }
  function nextJob() {
    if (T.busy || !T.queue.length) return;
    const job = T.queue.shift();
    job.items.forEach(x => { if (x.state === 'queue') x.state = 'wait'; });
    runJob(job);
  }
  function queueJob(job) {
    T.queue.push(job);
    job.items.forEach(x => { x.state = 'queue'; });
    redraw(job.tab);
    A.toast(jobName(job.tab) + ': ' + A.plural(job.items.length, 'clip') + ' in the queue – starts by itself when ' + (T.queue.length > 1 ? 'the ones before are' : jobName(T.busy) + ' is') + ' done, with the settings as they are now.');
    jobsChanged();
  }
  // a job (its id) or all jobs of a tool (its name) out of the queue
  function unqueue(which) {
    const out = T.queue.filter(j => j.id === which || j.tab === which);
    if (!out.length) return;
    T.queue = T.queue.filter(j => out.indexOf(j) < 0);
    // what was changed for a clip while it waited stays its own setting
    out.forEach(j => { j.items.forEach(x => { if (x.job === j.id) { if (x.o || JSON.stringify(x.jo) !== JSON.stringify(pickO(OS()))) x.o = x.jo; delete x.job; delete x.jo; if (x.state === 'queue') x.state = 'wait'; } }); redraw(j.tab); });
    A.toast(out.length > 1 ? out.length + ' jobs taken out of the queue.' : jobName(out[0].tab) + ' (' + A.plural(out[0].items.length, 'clip') + ') taken out of the queue.');
    jobsChanged();
  }
  // a run is over: kept for the status bar until it is looked at
  function endRun(run) {
    T.run = null;
    T.recent = [{ tab: run.tab, ok: run.ok, fail: run.fail, stop: run.stop, at: Date.now(), seen: T.open && T.tab === run.tab }].concat(T.recent.filter(x => x.tab !== run.tab)).slice(0, 6);
    jobsChanged();
  }
  function jobs() {
    const out = { run: null, queue: T.queue.map(j => ({ id: j.id, tab: j.tab, name: jobName(j.tab), n: j.items.filter(x => T.items[j.tab].indexOf(x) >= 0).length })), recent: T.recent.filter(x => !x.seen).map(x => Object.assign({ name: jobName(x.tab) }, x)) };
    const r = T.run;
    if (r) {
      const todo = r.todo || [], fin = todo.filter(x => /^(done|err|stop)$/.test(x.state)).length;
      const cur = r.item && r.item.state === 'run' ? (r.item.pct || 0) : 0;
      out.run = { tab: r.tab, name: jobName(r.tab), n: todo.length, i: Math.min(todo.length, fin + 1), pct: todo.length ? Math.min(100, (fin + cur / 100) / todo.length * 100) : 0, item: r.item ? r.item.src.name : '' };
    } else if (T.busy) out.run = { tab: T.busy, name: jobName(T.busy), n: 0, i: 0, pct: 0, item: 'starting …' };
    return out;
  }
  function seen(tab) { let ch = false; T.recent.forEach(x => { if (x.tab === tab && !x.seen) { x.seen = true; ch = true; } }); if (ch) jobsChanged(); }
  async function runAi(tab, job) {
    const todo = job.items.filter(x => x.state !== 'done' && T.items[tab].indexOf(x) >= 0);
    if (!todo.length) return;
    const st = await checkEngine();
    if (!st || !st.ok || !st[tab]) { drawNote(st); A.toast('The AI tools aren\'t set up yet – see the note above.', true); return; }
    // a model AMVerge already downloaded: copied over instead of downloaded again (every model the clips use)
    const copied = new Set();
    for (const it of todo) {
      const mi = modelInfo(tab, it.jo || job.o);
      if (mi && !mi.installed && mi.elsewhere && !copied.has(mi.id)) { copied.add(mi.id); try { A.toast('Copying ' + mi.name + ' from AMVerge …'); await L.aiModelCmd('download', mi.id); T.modelsP = null; T.models = null; } catch (e) { /* the tool downloads it itself */ } }
    }
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0, todo };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.live = ''; });
    jobsChanged();
    drawStart();
    for (const it of todo) {
      if (run.stop) break;
      run.item = it;
      it.state = 'run'; it.pct = 0; it.msg = 'Preparing …';
      redraw(tab);
      let tmp = null;
      const o = it.jo || job.o;
      try {
        const target = await L.toolTarget(it.src, tab, { where: o.where, dir: o.dir, suffix: tab === 'upscale' ? '_up' + upScale(o) + 'x' : '_depth' });
        // a pre-comp layer: only the part of the pre-comp the layer shows is rendered (and worked on)
        const part = it.src.pre ? layerRange(it.src) : null;
        const prep = await preInput(it, part ? part.a : 0, part ? part.b - part.a : 0, tab);
        tmp = prep.tmp;
        it.off = prep.off || 0;
        if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
        const vid = it.src.type === 'image' ? target.replace(/\.png$/i, '') + '.tmp.mp4' : target;
        it.msg = 'Starting …';
        redraw(tab);
        const job = L.toolRun(tab, prep.input, vid, cliArgs(tab, o), ev => {
          if (ev.preview) { it.live = Core.fileUrl(ev.preview) + '?t=' + Date.now(); if (T.tab === tab) drawPreview(); return; }
          it.pct = ev.pct; it.msg = /^Saved:/.test(ev.msg) ? 'Saving …' : ev.msg;
          if (T.tab === tab) { const row = $('#tlList .tl-it[data-id="' + it.id + '"]'); if (row) { const b = $('.tl-pg i', row), m = $('.tl-st small', row); if (b) b.style.width = it.pct + '%'; if (m) m.textContent = it.msg; } }
        });
        run.cancel = job.cancel;
        await job.promise;
        run.cancel = null;
        it.out = it.src.type === 'image' ? await L.toolFrame(vid, target) : target;
        it.state = 'done'; it.pct = 100; run.ok++;
        await toAe(tab, [it], null, o);
      } catch (err) {
        it.state = err.stopped ? 'stop' : 'err';
        it.msg = err.message;
        if (!err.stopped) run.fail++;
      } finally {
        if (tmp) L.removeTmp(tmp);
      }
      redraw(tab);
    }
    endRun(run);
    redraw(tab);
    A.toast((tab === 'upscale' ? 'Upscale' : 'Depth maps') + ': ' + A.plural(run.ok, 'clip') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok) L.scanAll();
  }
  /* ---- scene cut ---- */
  // the scenes to keep from the cut frames (1-frame scenes out, short ones joined)
  /* A cut that stopped goes on where it stopped (Core: sceneResume): the same video with the same settings for the
     pieces – where the clips go and what happens in AE don't count. */
  const scKey = c => { const k = {}; Object.keys(c).sort().forEach(x => { if (['where', 'dir', 'flat', 'ae', 'out'].indexOf(x) < 0) k[x] = c[x]; }); return JSON.stringify(k); };
  // an unfinished cut of a video in the list (for its row) – looked up again after every run
  function scResume(it) {
    if (T.tab !== 'scenes' && !T.items.scenes.includes(it)) return null;
    const o = itemO(it), c = o.sc;
    if (c.out !== 'clips' || it.state === 'run' || it.state === 'done' || it.state === 'queue') return null;
    const k = scDir(it.src, o) + '|' + scKey(c) + '|' + (T.rv || 0);
    if (it._rk !== k) { it._rk = k; try { it._rs = L.sceneResume ? L.sceneResume(it.src.path, scDir(it.src, o), scKey(c)) : null; } catch (e) { it._rs = null; } }
    return it._rs;
  }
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
    if (step && step !== P.step && P.steps.indexOf(step) >= 0) { P.step = step; P.ts = Date.now(); P.sp = 0; P.done = 0; P.total = 0; P.sp0 = null; P.d0 = null; }
    if (ev.pct != null) P.sp = Math.max(0, Math.min(100, ev.pct));
    ['done', 'total', 'found', 'clip', 'clips'].forEach(k => { if (ev[k] != null) P[k] = ev[k]; });
    if (P.sp0 == null && ev.pct != null) P.sp0 = P.sp;
    if (P.d0 == null && ev.done != null) P.d0 = P.done;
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
    if (P.done > (P.d0 || 0) && el > 1.5) meta.push(((P.done - (P.d0 || 0)) / el / fps).toFixed(1) + '× real time');
    let what = SC_STEP[P.step] || '';
    if (P.step === 'detect' && P.found) what += ' · ' + P.found + ' so far';
    if (P.step === 'cut' && P.clips) what += ' · clip ' + fmtN(P.clip) + ' of ' + fmtN(P.clips);
    if (P.msg) what += ' · ' + P.msg;
    let left = '';
    const sp = P.sp - (P.sp0 || 0);
    if (sp >= 1.5 && P.sp < 100 && el >= 2) left = 'about ' + fmtClock(el * (100 - P.sp) / sp) + ' left' + (P.step === 'detect' && P.steps.indexOf('cut') >= 0 ? ' for this step' : '');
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
  async function runScenes(job) {
    const tab = 'scenes', oOf = it => it.jo || job.o;
    let todo = job.items.filter(x => x.state !== 'done' && T.items[tab].indexOf(x) >= 0);
    if (!todo.length) return;
    if (todo.some(it => oOf(it).sc.method === 'ai')) {
      const st = await checkEngine();
      if (!st || !st.ok || !st.scenes) { drawNote(st); A.toast('The AI isn\'t set up yet – see the note above (or use “Simple – no AI”).', true); return; }
    }
    // splitting a layer / markers: only inside After Effects
    if (!A.CEP.available) {
      const no = todo.filter(it => oOf(it).sc.out !== 'clips');
      no.forEach(it => { it.state = 'err'; it.msg = 'Splitting and markers only work inside After Effects'; });
      todo = todo.filter(it => no.indexOf(it) < 0);
      if (!todo.length) { redraw(tab); A.toast('Splitting and markers only work inside After Effects.', true); return; }
    }
    // clips of an earlier cut in the same folders would mix with the new ones
    const old = [];
    todo.forEach(it => { const c = oOf(it).sc; if (c.out === 'clips') old.push.apply(old, L.sceneClipsIn(scDir(it.src, oOf(it)), Core.path.basename(it.src.path).replace(/\.[^.]+$/, ''), c.cut !== 'fast', it.src.path)); });
    if (old.length && !window.confirm(A.plural(old.length, 'clip') + ' from an earlier cut of ' + (todo.length > 1 ? 'these videos' : 'this video') + ' are already there:\n' + Core.path.dirname(old[0]) + '\n\nThey are deleted and replaced by the new cut. Continue?')) return;
    old.forEach(p => L.removeFile(p));
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0, todo };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.out = ''; x.prog = null; });
    jobsChanged();
    drawStart();
    const tick = setInterval(() => { if (run.item) drawProg(run.item); }, 1000);
    try {
      for (const it of todo) {
        if (run.stop) break;
        // every video with its own settings (or the ones for all, as they were when it was started / queued)
        const o = oOf(it), c = o.sc, clips = c.out === 'clips', exact = c.cut !== 'fast';
        const aeStep = clips ? (c.ae !== 'none' && A.CEP.available) : true;
        run.item = it;
        // stopped before with these settings: the cuts it found are kept – no new search, the cut goes on
        const key = scKey(c), rs = clips && L.sceneResume ? L.sceneResume(it.src.path, scDir(it.src, o), key) : null;
        it.state = 'run';
        progStart(it, (rs ? [] : ['detect']).concat(clips ? ['cut'] : [], aeStep ? ['ae'] : []));
        redraw(tab);
        try {
          let d, plan;
          if (rs) { d = { fps: rs.fps, total: rs.total }; plan = rs.plan; it.prog.fps = d.fps; }
          else {
            const det = L.sceneDetect(it.src.path, { method: c.method, threshold: +c.th, fps: it.src.fps }, ev => progEv(it, ev));
            run.cancel = det.cancel;
            d = await det.promise;
            if (!d.fps && it.src.fps) d.fps = it.src.fps;
            it.prog.fps = d.fps;
            plan = scenePlan(d, c);
          }
          if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
          const extra = [];
          if (plan.dropped) extra.push(A.plural(plan.dropped, 'single-frame scene') + ' deleted');
          if (clips) {
            const name = Core.path.basename(it.src.path).replace(/\.[^.]+$/, '');
            const dir = scDir(it.src, o);
            progEv(it, { phase: 'cut', pct: rs ? rs.pct : 0, done: rs ? rs.frame : 0, total: rs ? rs.total : 0, clips: plan.ranges.length, clip: 0 });
            const job = L.cutScenes(it.src.path, plan, { dir, name, exact, fps: d.fps, drop1: c.one !== 'keep', key }, ev => progEv(it, ev));
            run.cancel = job.cancel;
            const res = await job.promise;
            if (!exact && res.removed) extra.push(res.removed + ' single-frame piece' + (res.removed > 1 ? 's' : '') + ' deleted');
            it.out = res.files[0] || dir;
            if (res.resumed) extra.push('went on at ' + Math.floor(res.resumed / Math.max(1, plan.total) * 100) + ' %');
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
    T.rv = (T.rv || 0) + 1;   // the rows look again for unfinished cuts
    endRun(run);
    redraw(tab);
    A.toast('Scene cut: ' + A.plural(run.ok, 'video') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok && todo.some(it => oOf(it).sc.out === 'clips')) L.scanAll();
  }
  function stopRun() {
    T.items.slowmo.forEach(x => { if (x.testJob) x.testJob.cancel(); });
    if (!T.run) return;
    T.run.stop = true;
    if (T.run.cancel) T.run.cancel();
  }
  function redraw(tab) { if (T.open && T.tab === tab) { drawItems(); drawPreview(); drawScope(); drawStart(); } }
  function drawScope() {
    const sc = $('#tlScope'), ec = $('#tlEc');
    if (!sc || !ec) return;
    const h = scopeHtml();
    if (sc.innerHTML !== h) sc.innerHTML = h;
    ec.classList.toggle('locked', scopeLocked());
    if (T.ecSrc !== O() && !ec.contains(document.activeElement)) ec.innerHTML = aiGroups();
  }

  // the result into After Effects (import / add above the layer / replace the layer's footage)
  async function toAe(kind, items, extra, o) {
    const mode = (o || O()).ae[kind];
    if (mode === 'none' || !A.CEP.available) return;
    const r = await A.jsx('tfLib_toolResult', { mode, kind, tail: extra && extra.tail || 0, items: items.map(it => ({ path: it.out, name: Core.path.basename(it.out).replace(/\.[^.]+$/, ''), src: it.src.ae || null, segs: it.src.segs || null, off: it.off || 0 })) });
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return; }
    if (r.msgs && r.msgs.length) A.toast(r.msgs.join(' | '), true);
  }

  /* ================= Slow motion (AI frame interpolation for anime) ================= */
  const smItem = () => { const l = T.items.slowmo; return l.find(x => x.id === T.sel.slowmo) || l[0] || null; };
  const smOpts = o => { const c = (o || O()).sm; return { model: c.model, mode: c.mode, factor: +c.factor, fps: +c.fps, dup: +c.dup, codec: c.codec, scale: +c.scale, cuts: 'auto' }; };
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
    const url = view === 'test' ? Core.fileUrl(it.test.path) + '?t=' + it.test.t : it.src.type === 'video' && !it.src.pre ? Core.fileUrl(it.src.path) : '';
    const r = it.rng, k = it.test && it.test.mode === 'slow' ? it.test.factor : 1;
    el.innerHTML = '<div class="sm-pv"><div class="sm-stage">' +
      (url ? '<video id="smV" src="' + esc(url) + '" muted loop playsinline' + (view === 'src' ? ' controls' : ' autoplay') + '></video>' : '') +
      (it.thumb ? '<img id="smImg" src="' + esc(it.thumb) + '" alt=""' + (url ? ' hidden' : '') + '>' : url ? '' : '<span>' + esc(it.src.name) + (it.src.pre ? '<small class="pre-note">' + esc(preNote(it)) + '</small>' : '') + '</span>') +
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
      // (a pre-comp: After Effects renders just the test's part – the file starts there)
      const prep = await preInput(it, from, SM_TEST + 0.3, 'slowmo');
      tmp = prep.tmp;
      const out = Core.path.join(L.toolsTmp(), 'slowmo-test-' + it.id + '-' + Date.now().toString(36) + '.mp4');
      const job = L.interpRun(prep.input, out, Object.assign(smOpts(), { startS: from - (prep.off || 0), durS: SM_TEST, fast: true, codec: 'h264', audio: false }), ev => {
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
      if (tmp) L.removeTmp(tmp);
      if (T.open && T.tab === 'slowmo') drawPreview();
    }
  }
  async function runSlowmo(job) {
    const tab = 'slowmo';
    const todo = job.items.filter(x => x.state !== 'done' && T.items[tab].indexOf(x) >= 0);
    if (!todo.length) return;
    if (T.items[tab].some(x => x.testing)) { A.toast('A test is still running.', true); return; }
    const st = await checkEngine();
    if (!st || !st.torch) { drawNote(st); A.toast('The AI isn’t set up yet – see the note above.', true); return; }
    if (!(await smModels())) return;
    const slow0 = todo.every(it => (it.jo || job.o).sm.mode !== 'fps');
    const run = T.run = { tab, stop: false, cancel: null, item: null, ok: 0, fail: 0, todo };
    todo.forEach(x => { x.state = 'wait'; x.msg = ''; x.pct = 0; x.live = ''; });
    jobsChanged();
    drawStart();
    for (const it of todo) {
      if (run.stop) break;
      run.item = it;
      it.state = 'run'; it.pct = 0; it.msg = 'Preparing …';
      redraw(tab);
      let tmp = null;
      const live = Core.path.join(L.toolsTmp(), 'slowmo-live-' + it.id + '.jpg');
      const o = it.jo || job.o, slow = o.sm.mode !== 'fps', k = slow ? +o.sm.factor : 1;
      const suffix = slow ? '_slow' + o.sm.factor + 'x' : '_' + o.sm.fps + 'fps', ext = o.sm.codec === 'h264' ? '.mp4' : '.mov';
      try {
        const target = await L.toolTarget(it.src, 'slowmo', { where: o.where, dir: o.dir, suffix, ext });
        const r = it.rng, dur = it.src.dur || 0;
        let startS = r ? r.a : 0, durS = r && r.b ? r.b - r.a : 0;
        // a layer's part: a few frames more, so its last drawings have a next one to move to (AE trims them)
        if (durS && r.layer) durS += 0.3;
        if (durS && dur && startS + durS >= dur) durS = 0;
        // a pre-comp: After Effects renders that part (to its end when there is no end) – the file starts there
        const prep = await preInput(it, startS, durS || (startS > 0 && dur ? dur - startS : 0), 'slowmo');
        tmp = prep.tmp;
        it.off = prep.off || 0;
        if (it.src.pre) { startS = Math.max(0, startS - it.off); durS = 0; }
        if (run.stop) throw Object.assign(new Error('Stopped'), { stopped: true });
        const t0 = Date.now();
        const job = L.interpRun(prep.input, target, Object.assign(smOpts(o), { startS, durS, audio: !slow && !it.src.pre, live }), ev => {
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
        await smToAe(it, res, k, o);
      } catch (err) {
        it.state = err.stopped ? 'stop' : 'err';
        it.msg = err.message;
        if (!err.stopped) run.fail++;
      } finally {
        if (tmp) L.removeTmp(tmp);
        L.removeFile(live);
        it.live = '';
      }
      redraw(tab);
    }
    endRun(run);
    redraw(tab);
    A.toast((slow0 ? 'Slow motion' : 'Smoother') + ': ' + A.plural(run.ok, 'clip') + ' done' + (run.fail ? ' · ' + run.fail + ' failed' : '') + (run.stop ? ' · stopped' : ''), !!run.fail && !run.ok);
    if (run.ok) L.scanAll();
  }
  // into After Effects: replace / add above the layer with Time Stretch k × 100 %, starting on the same frame
  async function smToAe(it, res, k, o) {
    const mode = (o || O()).ae.slowmo;
    if (mode === 'none' || !A.CEP.available) return;
    const r = await A.jsx('tfLib_slowmoResult', { mode, items: [{ path: it.out, name: Core.path.basename(it.out).replace(/\.[^.]+$/, ''), src: it.src.ae || null, segs: it.src.segs || null, k, a: (it.off || 0) + res.start_s, dur: res.dur, fps: res.fps }] });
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
    'Car radio': { hp: 120, lp: 9000, pkF: 1800, pkG: 3, drive: 6, comp: 45, noise: 0, mono: false },
    'Old TV': { hp: 250, lp: 5000, pkF: 2000, pkG: 5, drive: 18, comp: 50, noise: 12, mono: true },
    'Video call': { hp: 200, lp: 7000, pkF: 2200, pkG: 4, drive: 5, comp: 60, noise: 2, mono: true },
    'Intercom': { hp: 500, lp: 3000, pkF: 1600, pkG: 8, drive: 40, comp: 75, noise: 15, mono: true },
    'Cassette': { hp: 80, lp: 8000, pkF: 900, pkG: 2, drive: 12, comp: 35, noise: 25, mono: false },
    'Headphones (leak)': { hp: 1200, lp: 7000, pkF: 3500, pkG: 6, drive: 10, comp: 40, noise: 0, mono: false },
    'PA system': { hp: 350, lp: 5000, pkF: 2200, pkG: 6, drive: 25, comp: 70, noise: 4, mono: true },
    'Film projector': { hp: 300, lp: 4500, pkF: 1200, pkG: 4, drive: 20, comp: 40, noise: 35, mono: true },
    'Through a door': { hp: 40, lp: 1400, pkF: 500, pkG: 2, drive: 0, comp: 15, noise: 0, mono: true },
    'Through a wall': { hp: 20, lp: 500, pkF: 400, pkG: 3, drive: 0, comp: 20, noise: 0, mono: true },
    'Underwater': { hp: 20, lp: 750, pkF: 400, pkG: 5, drive: 0, comp: 35, noise: 4, mono: true },
    'Through the floor': { hp: 20, lp: 320, pkF: 400, pkG: 8, drive: 0, comp: 30, noise: 0, mono: true },
    'In a closet': { hp: 20, lp: 2000, pkF: 700, pkG: 2, drive: 0, comp: 10, noise: 0, mono: false }
  };
  const SP_GROUPS = [['Device', ['Natural', 'Phone call', 'Smartphone', 'Video call', 'Laptop', 'TV', 'Old TV', 'Car radio', 'Old radio', 'Pocket radio', 'Walkie-talkie', 'Intercom',
    'Megaphone', 'PA system', 'Gramophone', 'Cassette', 'Film projector', 'Headphones (leak)']],
    ['Muffled', ['Through a door', 'Through a wall', 'Through the floor', 'In a closet', 'Underwater']]];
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
    'Open field': { rt: 0.3, damp: 75, pre: 25, wet: 5 },
    'Classroom': { rt: 0.8, damp: 45, pre: 10, wet: 24 },
    'Gym': { rt: 2.2, damp: 30, pre: 25, wet: 38 },
    'Train': { rt: 0.35, damp: 70, pre: 3, wet: 16 },
    'Elevator': { rt: 0.3, damp: 25, pre: 2, wet: 26 },
    'Closet': { rt: 0.15, damp: 85, pre: 1, wet: 20 },
    'Parking garage': { rt: 2.6, damp: 20, pre: 18, wet: 42 },
    'Swimming pool': { rt: 2.8, damp: 15, pre: 15, wet: 44 },
    'Shrine': { rt: 1.6, damp: 50, pre: 20, wet: 30 },
    'Forest': { rt: 0.9, damp: 80, pre: 30, wet: 14 },
    'Mountains': { rt: 3.6, damp: 70, pre: 75, wet: 30 },
    'Rooftop': { rt: 0.4, damp: 70, pre: 30, wet: 8 },
    'Snow': { rt: 0.2, damp: 95, pre: 20, wet: 4 }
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
      ['Record player', 'Old music from a gramophone', { sp: 'Gramophone', rm: 'Living room', wet: 18, d: 2, dir: 20 }],
      ['Video call', 'A voice in a video call', { sp: 'Video call', rm: 'Dry', wet: 0, d: 0.6 }],
      ['Old TV', 'An old tube TV in a quiet room', { sp: 'Old TV', rm: 'Living room', wet: 22, d: 3, dir: -20 }],
      ['Car radio', 'Music from the car speakers, sitting inside', { sp: 'Car radio', rm: 'Car', wet: 12, d: 0.8, dir: 30 }],
      ['Intercom', 'A door intercom or an old buzzer', { sp: 'Intercom', rm: 'Dry', wet: 0, d: 0.4 }],
      ['Cassette', 'A walkman or a tape recording', { sp: 'Cassette', rm: 'Dry', wet: 0, d: 0.5 }],
      ['School PA', 'An announcement over the school speakers', { sp: 'PA system', rm: 'Hallway', wet: 34, d: 8, far: 40 }],
      ['Old film', 'The soundtrack of an old film projector', { sp: 'Film projector', rm: 'Small room', wet: 12, d: 2 }],
      ['Headphones leak', 'Music leaking from someone else\'s headphones', { sp: 'Headphones (leak)', rm: 'Train', wet: 10, d: 1, dir: 40 }]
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
      ['Underwater', 'Below the surface', { sp: 'Underwater', rm: 'Small room', wet: 15, d: 1 }],
      ['Classroom', 'A school classroom', { rm: 'Classroom', wet: 24, d: 4 }],
      ['Gym', 'A sports hall', { rm: 'Gym', wet: 38, d: 10 }],
      ['Train', 'Inside a train or a subway', { rm: 'Train', wet: 16, d: 1.5, dir: 30 }],
      ['Elevator', 'A small metal box', { rm: 'Elevator', wet: 26, d: 1 }],
      ['Parking garage', 'Concrete, a long booming echo', { rm: 'Parking garage', wet: 42, d: 8 }],
      ['Swimming pool', 'An indoor pool hall', { rm: 'Swimming pool', wet: 44, d: 6 }],
      ['Shrine', 'A wooden shrine or temple hall', { rm: 'Shrine', wet: 30, d: 5 }],
      ['Forest', 'Outside among trees', { rm: 'Forest', wet: 14, d: 8, far: 50 }],
      ['Mountains', 'Calling across a valley', { rm: 'Mountains', wet: 30, d: 60, far: 70 }],
      ['Rooftop', 'Up on a roof under the open sky', { rm: 'Rooftop', wet: 8, d: 4 }],
      ['Snow', 'Dead quiet – snow swallows the sound', { rm: 'Snow', wet: 4, d: 3, far: 80 }],
      ['In a closet', 'Hiding in a closet, close and muffled', { sp: 'In a closet', rm: 'Closet', wet: 20, d: 0.6 }],
      ['Party next door', 'Only the bass comes through the floor', { sp: 'Through the floor', rm: 'Small room', wet: 20, d: 4, dir: 70 }]
    ]],
    ['Mood', [
      ['As it is', 'The sound itself, a little in front of you', { rm: 'Dry', wet: 0, d: 1.5 }],
      ['Thoughts', 'An inner voice – close, with a little room', { rm: 'Small room', wet: 14, d: 0.4 }],
      ['Flashback', 'A memory – old and echoing', { sp: 'Gramophone', amt: 40, rm: 'Church', wet: 46, d: 3 }],
      ['Dream', 'Soft and floating', { sp: 'Through a door', amt: 35, rm: 'Concert hall', wet: 55, d: 4 }],
      ['Memory fading', 'A memory that slips away', { sp: 'Through a door', amt: 50, rm: 'Church', wet: 55, d: 5 }],
      ['Slow-motion moment', 'The world goes muffled and far away', { sp: 'Through a wall', amt: 60, rm: 'Concert hall', wet: 45, d: 3 }],
      ['Dazed', 'Muffled, as if knocked down', { sp: 'Underwater', amt: 70, rm: 'Small room', wet: 30, d: 1 }],
      ['Ghost', 'A spirit voice – thin, hollow and far', { sp: 'Phone call', amt: 35, rm: 'Cave', wet: 60, d: 6 }],
      ['Telepathy', 'A voice right inside your head', { sp: 'Laptop', amt: 25, rm: 'Bathroom', wet: 28, d: 0.3 }],
      ['Echo of a name', 'A call that rings out far away', { rm: 'Mountains', wet: 50, d: 30, far: 60 }]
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
    hp: { l: 'Low Cut', min: 20, max: 1200, log: 1, f: 'hz', g: 'r' },
    lp: { l: 'High Cut', min: 300, max: 20000, log: 1, f: 'hz', g: 'r' },
    pkF: { l: 'Presence', min: 400, max: 5000, log: 1, f: 'hz', g: 'r' },
    pkG: { l: 'Presence Gain', min: -6, max: 12, step: 0.5, f: 'db', g: 'r' },
    drive: { l: 'Drive', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    comp: { l: 'Compression', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    noise: { l: 'Noise', min: 0, max: 100, step: 1, f: 'pc', g: 'r' },
    pan: { l: 'Stereo Width', min: 0, max: 100, step: 1, f: 'pc', g: 'p', only: 'st' },
    dist: { l: 'Distance Falloff', min: 0, max: 100, step: 1, f: 'pc', g: 'p' },
    air: { l: 'Air Absorption', min: 0, max: 100, step: 1, f: 'pc', g: 'p' },
    rt: { l: 'Decay', min: 0.1, max: 4, step: 0.05, f: 's', g: 'h' },
    damp: { l: 'Damping', min: 0, max: 100, step: 1, f: 'pc', g: 'h' },
    pre: { l: 'Pre-delay', min: 0, max: 80, step: 1, f: 'ms', g: 'h' },
    // the two that are on the main page (g 's'): how much of the room, and how loud
    wet: { l: 'Room Mix', min: 0, max: 100, step: 1, f: 'pc', g: 's' },
    vol: { l: 'Gain', min: -24, max: 36, step: 0.5, f: 'db', g: 's' }
  };
  const RANGES = [['5', '5 m'], ['10', '10 m'], ['25', '25 m'], ['50', '50 m'], ['100', '100 m']];
  const SDEF = Object.assign({}, SPEAKERS['Natural'], ROOMS['Small room'], {
    x: 1.5, y: 1.5, h: 0, pan: 70, dist: 60, air: 40, vol: 0, mode: 'st', loop: true, bits: 24, range: 10, doppler: true, tail: 'cut',
    sp: 'Natural', rm: 'Small room', animate: false, smooth: true, keys: [],
    amt: 100,      // how strongly "what plays it" colors the sound (0 = natural … 100 = the full preset)
    ui: 'simple',  // simple | adv
    look: 'As it is', str: 100,   // Simple: the look, and how strong it is
    det: '',       // (before 1.19)
    tw: 'psro',    // twirl-down groups that are open: p position, s source, f its character, r room, o output
    pgc: '',       // preset groups that are folded (names, separated by |)
    upre: '',      // your own preset that is set
    ir: ''         // your own impulse response (a file) instead of the room
  });
  // sliders that can be animated (the others rebuild the reverb or the distortion curve)
  const ANIM = ['str', 'hp', 'lp', 'pkF', 'pkG', 'comp', 'noise', 'pan', 'dist', 'air', 'pre', 'wet', 'vol'];
  // what the Strength of a look changes (animated Strength: these follow it)
  const STR_KEYS = ['hp', 'lp', 'pkF', 'pkG', 'comp', 'noise', 'wet'];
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
  // the output never goes over ~-0.2 dBFS: straight up to -0.9 dB, then a soft knee
  const CEIL = (() => {
    const n = 4097, c = new Float32Array(n), k = 0.9, r = 0.0977;
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1, a = Math.abs(x); c[i] = a <= k ? x : Math.sign(x) * (k + r * Math.tanh((a - k) / r)); }
    return c;
  })();
  function curve(dr) {
    const k = 1 + dr * 29, key = Math.round(k * 10);
    if (curves[key]) return curves[key];
    const n = 2048, c = new Float32Array(n), m = Math.pow(k, 0.6);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / m; }
    return (curves[key] = c);
  }
  /* The room's impulse response: early reflections from its real shape (image sources of a box room – the walls,
     floor and ceiling, up to the 3rd–6th bounce, each one later, quieter and duller), then the diffuse tail.
     A room size [length, width, height in m]; o = open sky (only the ground and walls), g = only the ground,
     f = trees around, m = far echoes from mountain sides. */
  const ROOM_DIM = {
    'Car': [2.6, 1.5, 1.2], 'Small room': [3.6, 3, 2.5], 'Living room': [5.5, 4.2, 2.6], 'Office': [7, 5.5, 2.9], 'Bathroom': [2.6, 2.1, 2.5],
    'Hallway': [14, 1.8, 2.7], 'Stairwell': [4, 3, 14], 'Tunnel': [60, 5, 4.5], 'Concert hall': [40, 25, 16], 'Warehouse': [45, 30, 10],
    'Arena': [80, 60, 25], 'Church': [45, 18, 20], 'Cave': [30, 15, 10], 'Street': [80, 14, 0, 'o'], 'Open field': [0, 0, 0, 'g'],
    'Classroom': [9, 7, 3], 'Gym': [30, 18, 9], 'Train': [20, 2.8, 2.3], 'Elevator': [2, 1.6, 2.4], 'Closet': [1.2, 0.8, 2.4],
    'Parking garage': [50, 30, 2.6], 'Swimming pool': [30, 15, 7], 'Shrine': [10, 8, 6], 'Forest': [0, 0, 0, 'f'], 'Mountains': [0, 0, 0, 'm'],
    'Rooftop': [0, 0, 0, 'g'], 'Snow': [0, 0, 0, 'g']
  };
  // a box room for a reverb time (when the values are your own): Sabine, a cube a bit longer than wide
  function roomFor(rm, rt, dm) {
    const pr = ROOMS[rm], d = ROOM_DIM[rm];
    if (d && pr && Math.abs(rt - pr.rt) <= pr.rt * 0.5) return d;
    if (rm === 'Dry') return null;
    const al = 0.08 + 0.6 * dm, a = Math.max(1.2, Math.min(40, rt * 6 * al / 0.161));
    return [a * 1.4, a, Math.max(2.2, a * 0.6)];
  }
  function earlyRefl(c, rt, dm, rm, len) {
    const sr = c.sampleRate, out = [new Float32Array(len), new Float32Array(len)], D = roomFor(rm, rt, dm);
    if (!D) return { out, tmix: 0.006, n: 0 };
    const beta = Math.sqrt(1 - Math.min(0.92, 0.06 + 0.72 * dm));
    let n = 0, tmix = 0.02;
    const tap = (t, amp, az, ord) => {
      // a reflection: later by its way, from its side (level + 0.33 ms between the ears), duller each bounce
      const sn = Math.sin(az), rear = Math.cos(az) < 0 ? 0.8 : 1, tau = 0.00004 + 0.00009 * ord * (0.4 + dm);
      for (let ch = 0; ch < 2; ch++) {
        const g = Math.sqrt(0.5 * (1 + (ch ? -sn : sn))) * amp * rear, t0 = t + (ch ? Math.max(0, sn) : Math.max(0, -sn)) * 0.00033;
        const i0 = Math.round(t0 * sr), w = Math.max(1, Math.round(tau * sr * 4)), d = out[ch];
        for (let j = 0; j < w && i0 + j < len; j++) d[i0 + j] += g * Math.exp(-j / (tau * sr)) / (tau * sr);
      }
      n++;
    };
    const f = D[3];
    if (f === 'g' || f === 'f' || f === 'm') {
      // the ground under you: source 3 m in front, 1.5 m high, ears at 1.6 m
      const dd = Math.hypot(3, 0.1), dg = Math.hypot(3, 3.1);
      tap((dg - dd) / 343, 0.7 * beta * dd / dg, 0, 1);
      const r = rng(331);
      if (f === 'f') for (let k = 0; k < 26; k++) { const t = 0.02 + Math.pow(r(), 1.6) * 0.22; tap(t, (0.35 + r() * 0.3) * Math.exp(-t * 9) * beta, (r() * 2 - 1) * Math.PI, 3); }
      if (f === 'm') for (let k = 0; k < 4; k++) { const t = 0.35 + k * 0.32 + r() * 0.15; tap(t, (0.55 - k * 0.11) * beta, (r() * 2 - 1) * 1.3, 6); }
      return { out, tmix: f === 'm' ? 0.06 : 0.03, n };
    }
    const [Lx, Ly, Lz] = D, open = f === 'o';
    // in the room: ears 1.6 m high (lower in a car), the source in front of you, 2.5 m away or less
    const R = [Lx * 0.5 - Math.min(1.25, Lx * 0.2), Ly * 0.45, open ? 1.6 : Math.min(1.6, Lz * 0.6)];
    const Sx = [Lx * 0.5 + Math.min(1.25, Lx * 0.2), Ly * 0.55, open ? 1.5 : Math.min(1.5, Lz * 0.5)];
    const d0 = Math.hypot(Sx[0] - R[0], Sx[1] - R[1], Sx[2] - R[2]);
    const tmax = Math.min(len / sr - 0.002, 0.06 + Math.min(0.12, rt * 0.04));
    const img = (k, s, L) => (k % 2 === 0 ? k * L + s : (k + 1) * L - s);
    const N = k => Math.min(8, Math.ceil(tmax * 343 / Math.max(0.5, k)) + 1);
    const nx = N(Lx), ny = N(Ly), nz = open ? 1 : N(Lz);
    for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) for (let k = open ? -1 : -nz; k <= (open ? 0 : nz); k++) {
      const ord = Math.abs(i) + Math.abs(j) + Math.abs(k);
      if (!ord || ord > 12) continue;
      const v = [img(i, Sx[0], Lx) - R[0], img(j, Sx[1], Ly) - R[1], (open ? (k ? -Sx[2] : Sx[2]) : img(k, Sx[2], Lz)) - R[2]];
      const dist = Math.hypot(v[0], v[1], v[2]), t = (dist - d0) / 343;
      if (t <= 0 || t > tmax) continue;
      const amp = Math.pow(beta, ord) * d0 / dist;
      if (amp < 0.004) continue;
      tap(t, amp, Math.atan2(v[1], v[0]), ord);
    }
    // where single echoes turn into the diffuse tail: about √(volume) ms
    tmix = Math.max(0.006, Math.min(0.15, Math.sqrt(Lx * Ly * Math.max(3, Lz || 3)) / 1000));
    return { out, tmix, n };
  }
  function makeIR(c, rt, damp, rm) {
    const sr = c.sampleRate, len = Math.max(0.12, rt * 1.25) * sr | 0, b = c.createBuffer(2, len, sr), dm = damp / 100;
    const ER = earlyRefl(c, rt, dm, rm === undefined ? SS().rm : rm, len);
    // the tail takes over where the reflections thin out, as loud as they are there (their RMS just before)
    let tl = 1;
    const tm = ER.n ? ER.tmix : 0.006;
    if (ER.n) {
      const i0 = Math.max(1, Math.round(tm * 0.5 * sr)), i1 = Math.min(len, Math.max(i0 + 8, Math.round(tm * 1.1 * sr)));
      let e2 = 0;
      for (let ch = 0; ch < 2; ch++) { const e = ER.out[ch]; for (let i = i0; i < i1; i++) e2 += e[i] * e[i]; }
      const erRms = Math.sqrt(e2 / (2 * (i1 - i0)));
      tl = Math.max(0.02, Math.min(1.5, erRms / (0.5 * Math.exp(-6.9 * tm / rt))));
    }
    for (let chn = 0; chn < 2; chn++) {
      const d = b.getChannelData(chn), r = rng(11 + chn * 97), f0 = 16000 - 11000 * dm, k = (1 + dm * 5) / rt * 1.5, e = ER.out[chn];
      let y = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr, fc = Math.max(300, f0 * Math.exp(-t * k)), a = 1 - Math.exp(-2 * Math.PI * fc / sr), fi = Math.min(1, t / tm);
        y += a * ((r() * 2 - 1) - y);
        d[i] = y * Math.exp(-6.9 * t / rt) * fi * fi * tl + e[i];
      }
      if (!ER.n) {
        const er = 0.006 + Math.min(0.05, rt * 0.03);
        for (let j = 0; j < 10; j++) { const t = 0.002 + r() * er, i = t * sr | 0; if (i < len) d[i] += (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.6) * Math.exp(-6.9 * t / rt); }
      }
    }
    return b;
  }
  /* your own impulse response (a WAV of a real room, a spring, a cabinet …): decoded for each audio context
     (the live one and the export's – the sample rates can differ) */
  async function irBuffer(c) {
    const S = SS();
    if (!S.ir) return makeIR(c, S.rt, S.damp);
    try {
      if (!SND.irRaw || SND.irRaw.path !== S.ir) SND.irRaw = { path: S.ir, ab: L.readFileBuf(S.ir) };
      return await c.decodeAudioData(SND.irRaw.ab.slice(0));
    } catch (e) {
      A.toast('The impulse response could not be read: ' + Core.path.basename(S.ir) + ' – the room is used instead.', true);
      S.ir = ''; sndSave();
      return makeIR(c, S.rt, S.damp);
    }
  }
  async function setIR() {
    if (!SND.ch) return;
    const b = await irBuffer(SND.ctx);
    if (SND.ch) SND.ch.conv.buffer = b;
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
      send: g(), pre: c.createDelay(0.2), conv: c.createConvolver(), wet: g(), mix: g(), gain: g(), lim: c.createDynamicsCompressor(), ceil: c.createWaveShaper(), out: g()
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
    // Gain goes into the limiter (so a lot of it gets loud, not distorted); the soft ceiling catches what is too fast for it
    n.ceil.curve = CEIL; n.ceil.oversample = '4x';
    line(n.mix, n.gain, n.lim, n.ceil, n.out);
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
      if (w('vol')) set(n.gain.gain, Math.pow(10, o.vol / 20));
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
  const sc = (k, v) => { const p = P[k] || HOT[k]; return p.log ? 1000 * Math.log(v / p.min) / Math.log(p.max / p.min) : v; };
  const unsc = (k, x) => { const p = P[k] || HOT[k]; x = Math.max(p.log ? 0 : p.min, Math.min(p.log ? 1000 : p.max, x)); return p.log ? p.min * Math.pow(p.max / p.min, x / 1000) : x; };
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
  // animated Strength moves what the look's device and room do, so those are automated too
  const animSet = () => { const s0 = new Set(ANIM.filter(isAnim)); if (s0.has('str') && LOOK[SS().look]) STR_KEYS.forEach(k => s0.add(k)); return s0; };
  const anyAnim = () => { const S = SS(); return (S.animate && S.keys.length > 0) || ANIM.some(isAnim); };
  function stateAt(t) {
    const o = Object.assign({}, SS(), posAt(t));
    ANIM.forEach(k => { if (isAnim(k)) o[k] = pVal(k, t); });
    // Strength with keyframes: the look's device and room at that strength (other keyframed sliders win)
    const lk = LOOK[o.look];
    if (lk && isAnim('str')) {
      const k = Math.max(0, Math.min(1, o.str / 100)), mx = speakerMix(lk.sp, Math.max(0, Math.min(1, lk.amt * k / 100)));
      Object.keys(mx).forEach(q => { if (STR_KEYS.indexOf(q) >= 0 && !isAnim(q)) o[q] = mx[q]; });
      if (!isAnim('wet')) o.wet = Math.round(lk.wet * k);
    }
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
  // a device at a strength (0–1): every slider between natural and the preset
  function speakerMix(name, u) {
    const pr = SPEAKERS[name], nat = SPEAKERS['Natural'], out = {};
    if (!pr) return out;
    Object.keys(pr).forEach(k => {
      if (!P[k]) return;
      const v = unsc(k, sc(k, nat[k]) + (sc(k, pr[k]) - sc(k, nat[k])) * u);
      out[k] = P[k].log ? Math.round(v) : Math.round(v / P[k].step) * P[k].step;
    });
    return out;
  }
  function applySpeaker(name) {
    const S = SS(), pr = SPEAKERS[name];
    if (!pr) return;
    const u = Math.max(0, Math.min(1, S.amt / 100)), mx = speakerMix(name, u);
    Object.keys(mx).forEach(k => setParam(k, mx[k]));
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
      if (k === 'str') applyLookMix();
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
    // the meter listens to what you hear (the effect or, with fx off, the original)
    const mon = SND.ctx.createGain(), split = SND.ctx.createChannelSplitter(2);
    SND.mainG.connect(mon); SND.bypG.connect(mon); mon.connect(split);
    SND.anL = SND.ctx.createAnalyser(); SND.anR = SND.ctx.createAnalyser(); SND.anL.fftSize = SND.anR.fftSize = 1024;
    split.connect(SND.anL, 0); split.connect(SND.anR, 1);
    SND.ch.conv.buffer = makeIR(SND.ctx, SS().rt, SS().damp);
    if (SS().ir) setIR();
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
      if (tm) tm.textContent = fmtT2(p);
      if (SND.playing) meterTick();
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
  /* "After Effects": the selected layers – clips, or pre-comps, whose sound is mixed from their pieces first
     (host.jsx lists them, ffmpeg mixes them). The new WAV goes above each layer later, like for a clip.
     Several layers: the first one is heard here, all of them are exported with the same settings. */
  function aeSrc(x) {
    const ae = x.comp ? { comp: x.comp, layer: x.layer, lid: x.lid, layerName: x.layerName, item: x.item, lin: x.lin, lout: x.lout, lst: x.lst, lsx: x.lsx, remap: x.remap } : { item: x.item };
    if (x.kind === 'file') {
      const a = L.get(Core.normKey(x.path)), f = a ? fromAsset(a) : null;
      return { src: Object.assign({ path: x.path, type: x.video ? 'video' : 'audio', name: String(x.name).replace(/\.[^.]+$/, ''), audio: !!x.audio, ae }, f ? { asset: f.src.asset, segs: f.src.segs } : {}) };
    }
    return { mixOf: x, ae, name: String(x.name || 'Pre-comp') + (x.layerName && x.layerName !== x.name ? ' (' + x.layerName + ')' : '') };
  }
  // a pre-comp's sound as one WAV (temp folder) – results go next to the AE project
  async function mixSrc(m, quiet) {
    const x = m.mixOf;
    const wav = await L.compMix(x, L.toolsTmp(), (i, n) => { if (n > 1 && !quiet) sndStatus('Mixing the sound of “' + x.name + '” … ' + i + '/' + n); });
    if (!quiet) {
      if (x.msgs && x.msgs.length) A.toast(x.name + ': ' + x.msgs.slice(0, 4).join(' · ') + (x.msgs.length > 4 ? ' · …' : ''), true);
      if (x.remap) A.toast('The pre-comp layer has time remapping – the new sound follows the pre-comp\'s own time, not the remapped one.', true);
    }
    const name = String(x.name || 'Pre-comp');
    const home = x.proj ? Core.path.join(Core.path.dirname(x.proj), name + '.wav') : Core.path.join(L.userDocs(), name + '.wav');
    return { path: wav, type: 'audio', name, audio: true, mix: true, home, ae: m.ae };
  }
  async function sndFromAe() {
    const r = await A.jsx('tfLib_soundSource');
    if (!r || !r.ok) { A.toast('After Effects: ' + ((r && r.error) || 'no answer'), true); return; }
    const list = (r.items && r.items.length ? r.items : r.item ? [r.item] : []).map(aeSrc);
    if (!list.length) { A.toast(r.why || 'Select a layer with sound first.', true); return; }
    SND.batch = list.slice(1);
    const first = list[0];
    if (first.src) { sndLoad(first); return; }
    if (SND.playing) sndPause();
    sndStatus('Mixing the sound of “' + first.mixOf.name + '” …');
    let src;
    try { src = await mixSrc(first); } catch (e) { sndStatus(''); A.toast(first.mixOf.name + ': ' + e.message, true); return; }
    sndStatus('');
    sndLoad({ src });
  }
  // the library selection / files: the first is heard, the others are exported with it
  function sndLoadMany(list) {
    list = (list || []).filter(x => x && x.src && x.src.audio);
    if (!list.length) return false;
    SND.batch = list.slice(1).map(x => ({ src: x.src }));
    sndLoad(list[0]);
    return true;
  }
  const batchName = m => m.src ? m.src.name + (m.src.ae && m.src.ae.layerName && m.src.ae.layerName !== m.src.name ? ' (' + m.src.ae.layerName + ')' : '') : m.name;
  function batchMenu(at) {
    const B = SND.batch || [];
    A.showMenu(at, [{ head: 'Exported with the same settings' }].concat(B.map((m, i) => ({ label: batchName(m), hint: 'remove', act: () => { SND.batch.splice(i, 1); renderSound(); } })),
      [{ sep: true }, { label: 'Only the one you hear', act: () => { SND.batch = []; renderSound(); } }]));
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
  async function sndRender(buf0) {
    const S = SS(), buf = buf0 || SND.buf, sr = buf.sampleRate;
    // "Same as the clip": exactly as long as the sound it was made from – the reverb is faded out at the end
    const keep = S.tail === 'keep', tail = keep ? sndTail() : 0;
    const oc = new OfflineAudioContext(2, keep ? Math.ceil((buf.duration + tail) * sr) : buf.length, sr);
    const c2 = buildChain(oc);
    c2.conv.buffer = await irBuffer(oc);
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
      const B = (SND.batch || []).slice(), fails = [];
      let ok = 1;
      for (let i = 0; i < B.length; i++) {
        const m = B[i], nm = batchName(m);
        sndStatus('Rendering ' + (i + 2) + ' of ' + (B.length + 1) + ' – ' + nm + ' …');
        const tmps = [];
        try {
          const src = m.src || await mixSrc(m, true);
          if (src.mix) tmps.push(src.path);
          const w = await L.toolWav(src.path, L.toolsTmp());
          if (w.tmp) tmps.push(w.tmp);
          const buf = await SND.ctx.decodeAudioData(L.readFileBuf(w.path));
          const rr = await sndRender(buf);
          const tg = await L.toolTarget(Object.assign({}, src, { type: 'audio' }, src.mix ? { path: src.home } : {}), 'sound', { where: o.where, dir: o.dir, suffix: '_space' });
          L.writeFileSync(tg, encodeWav(rr, S.bits));
          await toAe('sound', [{ out: tg, src }], { tail: S.tail === 'keep' ? sndTail() : 0 });
          ok++;
        } catch (e) { fails.push(nm + ': ' + ((e && e.message) || e)); }
        finally { tmps.forEach(f => L.removeFile(f)); }
      }
      if (B.length) sndStatus('Saved ' + ok + ' of ' + (B.length + 1) + ' · ' + S.bits + ' bit');
      if (fails.length) A.toast('Not exported: ' + fails.slice(0, 3).join(' | ') + (fails.length > 3 ? ' …' : ''), true);
      else A.toast(B.length ? 'Saved ' + ok + ' WAVs with the same settings' : 'Saved: ' + Core.path.basename(target));
    } catch (e) { sndStatus(''); A.toast('Export failed: ' + ((e && e.message) || e), true); }
    finally { SND.busy = false; sndUi(); }
  }

  /* ---- UI (1.19) – laid out like After Effects: a timeline (ruler, waveform, keyframes) on top, the presets like
     the Effects & Presets panel, the plan in the middle, and every control as hot text in twirl-down groups like the
     Effect Controls panel (drag a value, or click it and type). Stopwatches give a control keyframes. ---- */
  const toS = (k, v) => { const p = P[k]; return p.log ? Math.round(1000 * Math.log(v / p.min) / Math.log(p.max / p.min)) : v; };
  // controls that are not one slider of the chain: where the sound is, and the strengths
  const HOT = {
    dir: { l: 'Direction', min: -180, max: 180, step: 1, tip: 'Where the sound comes from: 0° in front, 90° right, −90° left, 180° behind.' },
    dst: { l: 'Distance', min: 0.3, max: 100, log: 1, tip: 'How far away it is. Further away is quieter (Distance Falloff) and duller (Air Absorption).' },
    hgt: { l: 'Height', min: -20, max: 20, step: 0.05, tip: 'Above (+) or below (−) your ears.' },
    amt: { l: 'Amount', min: 0, max: 100, step: 1, tip: '0 %: the sound as it is. 100 %: completely like the device.' },
    str: { l: 'Strength', min: 0, max: 100, step: 1, tip: '0 %: the sound as it is. 100 %: the full preset.' }
  };
  const TIPS = {
    hp: 'Removes the lows below this frequency – small speakers have no bass.',
    lp: 'Removes the highs above this frequency – muffled, far, through a wall.',
    pkF: 'Where the device rings – the honk of a phone, the bite of a megaphone.',
    pkG: 'How much that frequency is boosted (or cut).',
    drive: 'Distortion of an overdriven little speaker.',
    comp: 'Squashes loud and quiet together, like radio and phone lines.',
    noise: 'Hiss and crackle of old devices and records.',
    pan: 'How far left / right the direction pans it (Stereo only).',
    dist: 'How much quieter it gets with distance. 0 %: distance changes nothing.',
    air: 'How much duller it gets with distance – air swallows the highs.',
    rt: 'How long the room rings.',
    damp: 'Soft walls (carpet, curtains) ring duller than tiles and stone.',
    pre: 'The gap before the room answers – bigger rooms answer later.',
    wet: 'How much of the room you hear. 0 %: no room.',
    vol: 'The level of the result.'
  };
  const pspec = k => P[k] || HOT[k];
  const label = k => (P[k] && P[k].ll) || pspec(k).l;
  const fmt = (k, v) => {
    if (k === 'dir') return Math.round(v) + '°';
    if (k === 'dst') return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' m';
    if (k === 'hgt') return F.m(v);
    if (k === 'amt' || k === 'str') return Math.round(v) + ' %';
    return F[P[k].f](v);
  };
  // the value of a control at time t
  function hotGet(k, t) {
    const S = SS();
    if (P[k]) return ANIM.indexOf(k) >= 0 ? pVal(k, t) : S[k];
    if (k === 'amt') return S.amt;
    if (k === 'str') return isAnim('str') ? pVal('str', t) : S.str;
    const st = stateAt(t), q = geo(st);
    if (k === 'dir') return q.az * 180 / Math.PI;
    if (k === 'dst') return Math.hypot(st.x, st.y, st.h);
    return st.h;
  }
  // a value typed or dragged – with what goes with it (a preset turns into your own mix, keyframes at the playhead)
  function hotSet(k, v) {
    const S = SS(), sp = pspec(k);
    v = Math.max(k === 'hgt' ? -hRange() : sp.min, Math.min(k === 'hgt' ? hRange() : sp.max, v));
    if (P[k]) {
      v = P[k].log ? Math.round(v) : Math.round(v / P[k].step) * P[k].step;
      const was = S.pk[k] ? S.pk[k].length : 0;
      setParam(k, v);
      if (S.pa[k] && S.pk[k].length !== was) sndKeys();
      if (P[k].g === 'r') S.sp = '';
      if (P[k].g === 'h') S.rm = '';
      if (k !== 'vol') S.look = '';
    } else if (k === 'amt') { S.amt = Math.round(v); if (S.sp) applySpeaker(S.sp); S.look = ''; }
    else if (k === 'str') {
      if (S.pa.str) { const was = (S.pk.str || []).length; setPKey('str', sndPos(), Math.round(v)); if (S.pk.str.length !== was) sndKeys(); }
      else { S.str = Math.round(v); applyLookMix(); }
    }
    else if (k === 'hgt') setH(v);
    else {
      const t = sndPos(), st = stateAt(t), q = geo(st);
      const d = k === 'dst' ? v : Math.hypot(st.x, st.y), deg = k === 'dir' ? v : q.az * 180 / Math.PI, r = deg * Math.PI / 180;
      const hd = k === 'dst' ? Math.sqrt(Math.max(0.09, d * d - st.h * st.h)) : d;
      if (hd * 1.05 > S.range) S.range = [5, 10, 25, 50, 100].find(x => x >= hd * 1.15) || 100;
      moveTo({ x: Math.round(hd * Math.sin(r) * 100) / 100, y: Math.round(hd * Math.cos(r) * 100) / 100, h: st.h });
      const rg = $('#snRange'); if (rg) rg.value = String(S.range);
    }
    sndSync();
    changed(k);
  }
  const sw = (k, on) => '<button class="sw' + (on ? ' on' : '') + '" ' + (k === 'pos' ? 'data-swpos="1"' : 'data-sw="' + k + '"') + ' data-tip="Keyframes for ' + esc(k === 'pos' ? 'the position' : label(k)) + ' at the playhead – like the stopwatch in After Effects"><svg viewBox="0 0 12 12"><circle cx="6" cy="6.6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6 4.4v2.4l1.6 1M4.6 1h2.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></button>';
  // one property row: [stopwatch] name ........ value (hot text) [extra]
  const prop = (k, o) => {
    o = o || {};
    const anim = ANIM.indexOf(k) >= 0;
    return '<div class="ep' + (o.sub ? ' sub' : '') + '" data-row="' + k + '" data-tip="' + esc(o.tip || TIPS[k] || pspec(k).tip || '') + '">' +
      '<span class="ep-s">' + (anim ? sw(k, SS().pa[k]) : '') + '</span><span class="ep-l">' + esc(o.l || label(k)) + '</span>' +
      '<span class="ep-v"><span class="hot" data-hot="' + k + '" tabindex="0"></span><span class="ep-x" id="epx-' + k + '"></span></span></div>';
  };
  const line = (lbl, ctl, tip, sub) => '<div class="ep' + (sub ? ' sub' : '') + '"' + (tip ? ' data-tip="' + esc(osx(tip)) + '"' : '') + '><span class="ep-s"></span><span class="ep-l">' + esc(lbl) + '</span><span class="ep-v">' + ctl + '</span></div>';
  const check = (id, lbl, on, tip, sub) => '<div class="ep' + (sub ? ' sub' : '') + '" data-tip="' + esc(tip) + '"><span class="ep-s"></span><span class="ep-l">' + esc(lbl) + '</span><span class="ep-v"><label class="ep-c"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '></label></span></div>';
  const twirl = (key, title, body, extra) => '<div class="eg" data-tw="' + key + '"><i class="tw">▶</i><span>' + esc(title) + '</span>' + (extra || '') + '</div><div class="eg-b" data-twb="' + key + '">' + body + '</div>';
  const grouped = (groups, sel, extra) => groups.map(g => '<optgroup label="' + esc(g[0]) + '">' + g[1].map(n => '<option value="' + esc(n) + '"' + (n === sel ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</optgroup>').join('') + (extra || '');
  const ICO = {
    play: '<svg viewBox="0 0 12 12"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 12 12"><path d="M2.6 2h2.3v8H2.6zM7.1 2h2.3v8H7.1z" fill="currentColor"/></svg>',
    loop: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 6V5a2 2 0 0 1 2-2h5.5M8 1.5 9.5 3 8 4.5M10 6v1a2 2 0 0 1-2 2H2.5M4 7.5 2.5 9 4 10.5"/></svg>',
    start: '<svg viewBox="0 0 12 12"><path d="M2 2h1.4v8H2zM10 2v8L4 6z" fill="currentColor"/></svg>',
    key: '<svg viewBox="0 0 12 12"><path d="M6 1.5 10.5 6 6 10.5 1.5 6z" fill="currentColor"/></svg>',
    save: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 2h6.5L10 3.5V10H2z"/><path d="M4 2v2.5h3.5V2M4 10V7h4v3"/></svg>'
  };

  /* memory guard (app.js): what can be made again goes – a closed Sound in space keeps its file and settings,
     the decoded sound is loaded again when it opens */
  function freeMemory() {
    let n = 0;
    if (!T.open || T.tab !== 'slowmo') smVideoOff();
    if ((!T.open || T.tab !== 'sound') && SND.buf && SND.file && !SND.file.mix && !SND.busy) {
      if (SND.playing) sndPause();
      SND.buf = null; SND.peaks = null; SND.gone = true; n++;
    }
    return n;
  }
  async function sndBack() {
    const f = SND.file;
    if (!f || SND.backing) return;
    SND.backing = true;
    try {
      sndEnsure();
      const w = await L.toolWav(f.path, L.toolsTmp());
      const b = await SND.ctx.decodeAudioData(L.readFileBuf(w.path));
      if (w.tmp) L.removeFile(w.tmp);
      SND.buf = b; SND.peaks = peaksOf(b);
    } catch (e) { SND.file = null; A.toast('Could not load the sound again: ' + e.message, true); }
    SND.gone = false; SND.backing = false;
    if (T.open && T.tab === 'sound') renderSound();
  }
  function renderSound() {
    if (SND.gone && SND.file && !SND.buf) sndBack();
    const S = SS(), o = O(), f = SND.buf ? SND.file : null;
    const user = o.sndUser || [];
    const presets = SND_LOOKS.concat(user.length ? [['My presets', user.map(u => [u.name, 'Your own preset', null, true])]] : []);
    const hdr =
      '<div class="sn-bar">' +
      '<span class="sn-fn" id="snFile">' + (f ? '<b>' + esc(f.name) + '</b><span>' + SND.buf.duration.toFixed(2) + ' s · ' + Math.round(SND.buf.sampleRate / 100) / 10 + ' kHz' + (f.mix ? ' · pre-comp mix' : '') + '</span>' : '<span>No sound loaded – drop a file here, or take it from</span>') + '</span>' +
      '<button class="btn sm" data-sa="fromLib" data-tip="The clip or sound that is selected in the library">Library</button>' +
      '<button class="btn sm" data-sa="fromAe"' + (A.CEP.available ? '' : ' disabled') + ' data-tip="The layers that are selected in After Effects – clips, or pre-comps (their sound is mixed for you). Several layers: you hear the first one, all of them are exported with the same settings.">After Effects</button>' +
      '<button class="btn sm" data-sa="file">File …</button>' +
      ((SND.batch || []).length && f ? '<button class="btn sm sn-more" data-sa="batch" data-tip="These are exported with the same settings, each with its own sound – each one above its layer in AE. Click: the list">+ ' + A.plural(SND.batch.length, SND.batch.some(m => m.ae || (m.src && m.src.ae)) ? 'layer' : 'clip') + '</button>' : '') +
      '<span class="sp"></span><span class="sn-st" id="snStatus"></span>' +
      '<button class="btn pri" id="snExp" data-sa="export"' + (f ? '' : ' disabled') + ' data-tip="Render the result as a WAV (Output: where it goes and what happens in AE)">' + ((SND.batch || []).length && f ? 'Export ' + (SND.batch.length + 1) + ' WAVs' : 'Export WAV') + '</button></div>' +
      '<div class="sn-tp">' +
      '<button class="tpb" data-sa="start" data-tip="To the start (Home)">' + ICO.start + '</button>' +
      '<button class="tpb pl" id="snPlay" data-sa="play"' + (f ? '' : ' disabled') + ' data-tip="Play / pause (Space)">' + ICO.play + '</button>' +
      '<button class="tpb' + (S.loop ? ' on' : '') + '" data-sa="loop" data-tip="Loop">' + ICO.loop + '</button>' +
      '<span class="sn-tc mono" id="snTime">0:00.00</span><span class="sn-dur mono" id="snDur"></span>' +
      '<button class="fxb' + (SND.ab ? '' : ' on') + '" data-sa="ab" data-tip="Effect on / off – off plays the original sound, to compare (A/B)">fx</button>' +
      '<span class="sp"></span>' +
      '<div class="sn-mt" data-tip="Output level (peak, dBFS). The dot turns red when it clips – lower the Gain. Click it to reset."><span class="mt-c" id="snClip"></span>' +
      '<div class="mt-bars"><div class="mt-r"><i>L</i><b><s id="snML"></s><u id="snHL"></u></b></div><div class="mt-r"><i>R</i><b><s id="snMR"></s><u id="snHR"></u></b></div></div>' +
      '<span class="mt-v mono" id="snMP">−∞</span><span class="mt-l" id="snLim" data-tip="LIMIT: the limiter holds the level down, so the Gain makes it louder without clipping. Lit all the time: less Gain sounds cleaner.">LIMIT</span></div></div>' +
      '<div class="sn-tl"><div class="tl-l"><div class="tl-rh"></div><div class="tl-wl">Audio</div><div id="snKl"></div></div>' +
      '<div class="tl-r" id="snTlR"><div class="sn-ruler" id="snRuler"></div>' +
      '<div class="sn-wave" id="snWave"><canvas id="snCv"></canvas><div class="sn-played" id="snPlayed"></div></div>' +
      '<div class="sn-keys" id="snKeys" tabindex="0"></div><div class="sn-ph" id="snPh"><i></i></div></div></div>' +
      '<div class="sn-kt" id="snKt"></div>';
    // left: presets (Effects & Presets)
    const shut = S.pgc ? S.pgc.split('|') : [];
    const pres = '<div class="sn-col sn-ps"><div class="col-h">Presets<span class="sp"></span><button class="ib sm" data-sa="savepre" data-tip="Save the current settings as your own preset">' + ICO.save + '</button></div>' +
      '<div class="ps-q"><input id="snPreQ" type="text" placeholder="Search presets" spellcheck="false" autocomplete="off"></div>' +
      '<div class="ps-l" id="snPreL">' + presets.map(g => '<div class="ps-g' + (shut.indexOf(g[0]) >= 0 ? '' : ' open') + '" data-pg="' + esc(g[0]) + '"><i class="tw">▶</i>' + esc(g[0]) + '<span class="ps-n">' + g[1].length + '</span></div>' +
        '<div class="ps-gb" data-pgb="' + esc(g[0]) + '">' + g[1].map(l =>
        '<div class="pi" ' + (l[3] ? 'data-upre="' + esc(l[0]) + '"' : 'data-look="' + esc(l[0]) + '"') + ' data-tip="' + esc(l[1]) + '" data-q="' + esc((l[0] + ' ' + l[1] + ' ' + g[0]).toLowerCase()) + '"><span class="pi-n">' + esc(l[0]) + '</span>' +
        (l[3] ? '<button class="pi-x" data-updel="' + esc(l[0]) + '" data-tip="Delete this preset">×</button>' : '') + '</div>').join('') + '</div>').join('') +
      '<div class="ps-none">No preset found</div></div>' +
      '<div class="ps-f">' + prop('str', { l: 'Strength' }) + '</div></div>';
    // middle: the plan from above + the height
    const plan = '<div class="sn-col sn-pn"><div class="col-h">Position<span class="sp"></span>' + sel('snRange', RANGES, String(S.range), ' class="sm" data-tip="How far the plan reaches"') + '</div>' +
      '<div class="sn-plans"><div class="sn-fig" id="snFig"><svg id="snMap" tabindex="0"></svg></div><div class="sn-hfig" id="snHfig"><svg id="snH" tabindex="0"></svg></div></div>' +
      '<div class="sn-read" id="snRead"></div>' +
      '<div class="pn-f"><button class="btn sm tg' + (SND.rec ? ' on rec' : '') + '" data-sa="rec"' + (f ? '' : ' disabled') + ' data-tip="The sound plays – drag the speaker on the plan, and it moves like that in the result. Click again to stop."><i class="sn-dot"></i>Record path</button>' +
      '<button class="btn sm" data-sa="key"' + (f ? '' : ' disabled') + ' data-tip="A position keyframe at the playhead (K). From then on, moving the speaker sets more.">' + ICO.key + 'Keyframe</button>' +
      '<span class="sn-kn" id="snKn"></span></div></div>';
    // right: Effect Controls
    const dev = '<select id="snDev">' + (S.sp && SPEAKERS[S.sp] ? '' : '<option value="" selected>Custom</option>') + grouped(SP_GROUPS, S.sp) + '</select>';
    const irs = o.irs || [];
    const room = '<select id="snRoom">' + (S.ir || (S.rm && ROOMS[S.rm]) ? '' : '<option value="" selected>Custom</option>') + '<optgroup label="Rooms">' + Object.keys(ROOMS).map(n => '<option' + (!S.ir && n === S.rm ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</optgroup>' +
      '<optgroup label="Impulse response (file)">' + irs.map((p, i) => '<option value="ir:' + i + '"' + (S.ir === p ? ' selected' : '') + '>' + esc(Core.path.basename(p).replace(/\.[^.]+$/, '')) + '</option>').join('') + '<option value="irpick">Load IR file …</option></optgroup></select>';
    const ctl = '<div class="sn-col sn-ec"><div class="col-h"><button class="fxb' + (SND.ab ? '' : ' on') + '" data-sa="ab" data-tip="Effect on / off (A/B)">fx</button>Sound in Space<span class="sp"></span><button class="lnk" data-sa="reset" data-tip="Everything back to the start: no preset, in front of you, no keyframes">Reset</button></div><div class="ec-b">' +
      twirl('p', 'Position',
        '<div class="ep" data-tip="The speaker on the plan. Its stopwatch: a movement (keyframes) – then dragging it at another time sets another keyframe."><span class="ep-s">' + sw('pos', S.animate && S.keys.length) + '</span><span class="ep-l">Position</span><span class="ep-v"><span class="ep-ro" id="snPosTxt"></span></span></div>' +
        prop('dir', { sub: 1 }) + prop('dst', { sub: 1 }) + prop('hgt', { sub: 1 }) +
        line('Panning', '<select id="snPan"><option value="st"' + (S.mode !== 'bin' ? ' selected' : '') + '>Stereo</option><option value="bin"' + (S.mode === 'bin' ? ' selected' : '') + '>Binaural 3D – headphones</option></select>', 'Stereo: left / right – sounds right everywhere. Binaural 3D: in front, behind, above and below too – only on headphones.') +
        prop('pan') + prop('dist') + prop('air') +
        check('snDop', 'Doppler & Delay', S.doppler, 'Moving sounds change pitch, like a passing car; far sounds arrive later.')) +
      twirl('s', 'Source',
        line('Device', dev, 'What plays the sound – or what muffles it.') + prop('amt') +
        twirl('f', 'Character',
          prop('hp', { sub: 1 }) + prop('lp', { sub: 1 }) + prop('pkF', { sub: 1 }) + prop('pkG', { sub: 1 }) + prop('drive', { sub: 1 }) + prop('comp', { sub: 1 }) + prop('noise', { sub: 1 }) +
          check('snMono', 'Mono', S.mono, 'One channel, like a single small speaker', 1))) +
      twirl('r', 'Room', line('Room', room, 'The room around the sound. The rooms are built from their real size: the first reflections come from the walls, floor and ceiling of a room that big, then the reverb tail. Impulse response: a WAV of a real room (or a spring, a cabinet …) – its sound is used as it is.') + prop('wet') + prop('rt') + prop('damp') + prop('pre')) +
      twirl('o', 'Output', prop('vol') +
        line('Format', sel('snBits', [['16', 'WAV 16-bit'], ['24', 'WAV 24-bit']], String(S.bits))) +
        line('Length', sel('snTail', [['cut', 'Same as the clip'], ['keep', 'Clip + room tail']], S.tail === 'keep' ? 'keep' : 'cut'), 'Same as the clip: exactly as long as the sound it was made from, the room fades out at the end. Clip + room tail: the room is heard after the end.') +
        line('Save to', sel('tWhere', whereOpts(), whereVal())) +
        line('Then in AE', sel('tAe', AE_DO.sound, o.ae.sound))) +
      '</div></div>';
    $('#tlBody').innerHTML = '<div class="spc">' + hdr + '<div class="sn-main">' + pres + plan + ctl + '</div></div>';
    sndTw();
    sndSync();
    sndUi();
    sndRuler();
    sndWave();
    sndKeys();
    bindSndPointers();
  }
  // twirl-down groups open / closed (remembered)
  function sndTw() {
    const S = SS();
    $$('#tlBody [data-tw]').forEach(x => { const on = S.tw.indexOf(x.dataset.tw) >= 0; x.classList.toggle('open', on); const b = $('[data-twb="' + x.dataset.tw + '"]'); if (b) b.classList.toggle('on', on); });
  }
  // every value as the playhead has it
  function sndVals() {
    const S = SS(), t = sndPos();
    $$('#tlBody [data-hot]').forEach(h => {
      const k = h.dataset.hot;
      if (h === SND.hotEl) return;   // the one being dragged / typed
      h.textContent = fmt(k, hotGet(k, t));
      const off = (k === 'pan' && S.mode === 'bin') || (k === 'amt' && (!S.sp || S.sp === 'Natural')) || (k === 'str' && !LOOK[S.look]) || ((k === 'rt' || k === 'damp') && !!S.ir);
      h.closest('.ep').classList.toggle('off', !!off);
      const swb = h.closest('.ep').querySelector('.sw');
      if (swb) swb.classList.toggle('on', !!S.pa[k]);
    });
    const q = geo(stateAt(t)), deg = Math.round(q.az * 180 / Math.PI);
    const x = id => $('#epx-' + id);
    if (x('dir')) x('dir').textContent = dirWord(deg).replace(/ \(\d+°\)$/, '');
    if (x('amt')) x('amt').textContent = !S.sp ? 'custom' : S.sp === 'Natural' ? '' : S.sp;
    if (x('str')) x('str').textContent = LOOK[S.look] ? S.look : 'own mix';
    if (x('dst')) x('dst').textContent = F.db(q.db);
    const pt = $('#snPosTxt'), moving = S.animate && S.keys.length > 0;
    if (pt) pt.textContent = moving ? 'moves · ' + A.plural(S.keys.length, 'keyframe') : 'fixed';
    const ps = $('[data-swpos]');
    if (ps) ps.classList.toggle('on', moving);
  }
  function sndSync() {
    const S = SS();
    $$('#tlBody [data-look]').forEach(b => b.classList.toggle('on', b.dataset.look === S.look));
    $$('#tlBody [data-upre]').forEach(b => b.classList.toggle('on', !S.look && b.dataset.upre === S.upre));
    const dv = $('#snDev'), rm = $('#snRoom');
    if (dv && dv.value !== (S.sp || '')) { if (!S.sp && !dv.querySelector('option[value=""]')) dv.insertAdjacentHTML('afterbegin', '<option value="">Custom</option>'); dv.value = S.sp || ''; }
    const irI = S.ir ? (O().irs || []).indexOf(S.ir) : -1, rv = irI >= 0 ? 'ir:' + irI : S.rm || '';
    if (rm && rm.value !== rv) { if (!rv && !rm.querySelector('option[value=""]')) rm.insertAdjacentHTML('afterbegin', '<option value="">Custom</option>'); rm.value = rv; }
    const pn = $('#snPan'); if (pn) pn.value = S.mode === 'bin' ? 'bin' : 'st';
    const mo = $('#snMono'); if (mo) mo.checked = !!S.mono;
    const dp = $('#snDop'); if (dp) dp.checked = !!S.doppler;
    const rg = $('#snRange'); if (rg) rg.value = String(S.range);
    sndVals();
    sndRead(); sndMap(); sndH();
  }
  const sndMacros = () => { sndSync(); };
  const sndSliders = () => { sndVals(); };
  function sndUi() {
    const b = $('#snPlay');
    if (b) { b.innerHTML = SND.playing ? ICO.pause : ICO.play; b.disabled = !SND.buf; b.classList.toggle('on', SND.playing); }
    const e = $('#snExp');
    if (e) e.disabled = !SND.buf || SND.busy;
    const fg = $('#snFig');
    if (fg) fg.classList.toggle('playing', SND.playing);
    const r = $('[data-sa="rec"]');
    if (r) r.classList.toggle('on', !!SND.rec);
    $$('#tlBody .fxb').forEach(x => x.classList.toggle('on', !SND.ab));
    const du = $('#snDur'); if (du) du.textContent = SND.buf ? '/ ' + fmtT2(SND.buf.duration) : '';
    if (!SND.playing) meterReset();
    sndTick();
  }
  const fmtT2 = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return m + ':' + (s % 60).toFixed(2).padStart(5, '0'); };
  function changed(k) {
    sndSave();
    if (!SND.ch) return;
    SND.ch.apply(stateAt(sndPos()), SND.playing ? 'live' : 'set');
    if (k === 'rt' || k === 'damp' || k === 'all' || k === 'ir') { clearTimeout(SND.irT); SND.irT = setTimeout(setIR, 140); }
  }
  async function pickIR(v) {
    const S = SS(), o = O();
    let p = '';
    if (v === 'irpick') { const l = await A.pickFiles('Impulse response (WAV, AIFF …)'); p = l && l[0] ? l[0] : ''; }
    else p = (o.irs || [])[+v.slice(3)] || '';
    if (!p) { sndSync(); return; }
    o.irs = [p].concat((o.irs || []).filter(x => Core.normKey(x) !== Core.normKey(p))).slice(0, 10);
    S.ir = p; S.look = '';
    L.saveSettings(); sndSave();
    await setIR();
    if (S.ir) A.toast('Impulse response: ' + Core.path.basename(p) + ' – Reverb Time and Damping come from the file now.');
    renderSound();
  }
  function sndChange(e) {
    const S = SS(), t = e.target, id = t.id;
    if (id === 'snInterp') { S.smooth = t.value === '1'; sndMap(); sndVals(); changed('pos'); }
    else if (id === 'snMono') { S.mono = t.checked; S.sp = ''; S.look = ''; sndSync(); changed('mono'); }
    else if (id === 'snRange') { S.range = +t.value; clampPos(); sndSync(); changed('pos'); }
    else if (id === 'snDop') { S.doppler = t.checked; changed('pos'); }
    else if (id === 'snPan') { S.mode = t.value === 'bin' ? 'bin' : 'st'; sndSync(); changed('mode'); }
    else if (id === 'snDev') { if (t.value) { applySpeaker(t.value); S.look = ''; sndSync(); sndKeys(); changed('all'); } }
    else if (id === 'snRoom') {
      if (!t.value) return;
      if (t.value === 'irpick' || t.value.indexOf('ir:') === 0) { pickIR(t.value); return; }
      const hadIr = !!S.ir;
      S.ir = '';
      if (hadIr) changed('ir');
      const pr = ROOMS[t.value];
      Object.keys(pr).forEach(k => { if (P[k]) setParam(k, pr[k]); else S[k] = pr[k]; });
      S.rm = t.value; S.look = '';
      sndSync(); sndKeys(); changed('all');
    }
    else if (id === 'snBits') { S.bits = +t.value; sndSave(); }
    else if (id === 'snTail') { S.tail = t.value; sndSave(); }
    else if (id === 'tWhere') {
      const o = O(), v = t.value;
      if (v === 'forget') { o.dirs = []; if (o.where === 'custom') { o.where = 'sub'; o.dir = ''; } L.saveSettings(); renderSound(); A.toast('The folders used before are forgotten'); return; }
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
  // what a preset of your own keeps: the whole mix, not the sound file or where results go
  const UKEEP = ['hp', 'lp', 'pkF', 'pkG', 'drive', 'comp', 'noise', 'mono', 'pan', 'dist', 'air', 'rt', 'damp', 'pre', 'wet', 'vol', 'x', 'y', 'h', 'mode', 'range', 'doppler', 'sp', 'rm', 'amt'];
  async function savePreset() {
    const S = SS(), o = O();
    const name = await A.openModal('Save preset', '<div class="fr"><label>Name</label><input id="snPreName" type="text" value="' + esc(S.upre || '') + '" spellcheck="false"></div><p class="hint">Keeps the whole mix: device, room, where the sound is and every control. Keyframes are not part of it.</p>',
      [{ label: 'Cancel', value: null }, { label: 'Save', pri: true, value: md => $('#snPreName', md).value.trim() }],
      md => { const i = $('#snPreName', md); i.focus(); i.select(); i.addEventListener('keydown', e => { if (e.key === 'Enter') $('.ft .pri', md).click(); }); });
    if (!name) return;
    const v = {};
    UKEEP.forEach(k => { v[k] = ANIM.indexOf(k) >= 0 ? pVal(k, sndPos()) : S[k]; });
    o.sndUser = (o.sndUser || []).filter(u => u.name.toLowerCase() !== name.toLowerCase()).concat([{ name, v }]);
    S.look = ''; S.upre = name;
    L.saveSettings(); sndSave();
    renderSound();
    A.toast('Preset “' + name + '” saved');
  }
  function applyUser(name) {
    const S = SS(), u = (O().sndUser || []).find(x => x.name === name);
    if (!u) return;
    UKEEP.forEach(k => { if (u.v[k] === undefined) return; if (P[k]) setParam(k, u.v[k]); else if (!(S.animate && S.keys.length && /^[xyh]$/.test(k))) S[k] = u.v[k]; });
    S.look = ''; S.upre = name;
  }
  function sndReset() {
    const S = SS();
    Object.keys(SDEF).forEach(k => { if (['keys', 'ui', 'tw', 'loop', 'bits', 'tail'].indexOf(k) < 0) S[k] = SDEF[k]; });
    S.keys = []; S.pa = {}; S.pk = {}; S.upre = ''; SND.ksel.clear();
    applyLook('As it is');
    renderSound(); changed('all');
  }
  async function sndClick(e) {
    const S = SS(), tw = e.target.closest('[data-tw]');
    if (tw) { const k = tw.dataset.tw; S.tw = S.tw.indexOf(k) >= 0 ? S.tw.replace(k, '') : S.tw + k; sndSave(); sndTw(); return; }
    const pg = e.target.closest('[data-pg]');
    if (pg) {
      const shut = S.pgc ? S.pgc.split('|') : [], n = pg.dataset.pg, i = shut.indexOf(n);
      if (i >= 0) shut.splice(i, 1); else shut.push(n);
      S.pgc = shut.join('|');
      pg.classList.toggle('open', i >= 0);
      sndSave();
      return;
    }
    const pi = e.target.closest('[data-look], [data-upre]');
    const del = e.target.closest('[data-updel]');
    if (del) {
      const n = del.dataset.updel;
      if (!window.confirm('Delete the preset “' + n + '”?')) return;
      O().sndUser = (O().sndUser || []).filter(u => u.name !== n);
      if (S.upre === n) S.upre = '';
      L.saveSettings(); renderSound();
      return;
    }
    if (pi && !e.target.closest('button')) {
      if (pi.dataset.look) applyLook(pi.dataset.look); else applyUser(pi.dataset.upre);
      sndSync(); sndKeys(); changed('all');
      return;
    }
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.sw) { toggleSw(d.sw); return; }
    if (d.swpos) { if (S.animate && S.keys.length) deleteKeys(new Set(S.keys)); else if (SND.buf) addKeyNow(); return; }
    const a = d.sa;
    if (!a) return;
    if (a === 'play') { SND.playing ? sndPause() : sndPlay(); }
    else if (a === 'start') sndSeek(0);
    else if (a === 'loop') { S.loop = !S.loop; b.classList.toggle('on', S.loop); sndSave(); if (SND.playing) { SND.off = sndPos(); sndStopNodes(); sndPlay(); } }
    else if (a === 'ab') { setAB(!SND.ab); sndUi(); }
    else if (a === 'batch') batchMenu(b);
    else if (a === 'export') sndExport();
    else if (a === 'reset') sndReset();
    else if (a === 'savepre') savePreset();
    else if (a === 'fromLib') { if (!sndLoadMany(A.selected().map(fromAsset))) A.toast('Select an audio file or a video with sound in the library first.', true); }
    else if (a === 'fromAe') sndFromAe();
    else if (a === 'file') { const p = await A.pickFiles('Audio or video files'); sndLoadMany((p || []).map(fromPath)); }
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
    else if (a === 'delkey') { if (SND.ksel.size) deleteKeys(new Set(SND.ksel)); }
    else if (a === 'clearkeys') { deleteKeys(new Set(allKeys().map(x => x.key))); }
  }
  function addKeyNow() {
    const S = SS();
    S.animate = true;
    const p = posAt(sndPos());
    setKey(sndPos(), p);
    afterKeys();
  }
  function afterKeys() { sndKeys(); sndMap(); sndVals(); sndRead(); changed('pos'); }
  const DIRS = ['in front of you', 'front right', 'to your right', 'back right', 'behind you', 'back left', 'to your left', 'front left'];
  function sndRead() {
    const el = $('#snRead');
    if (!el) return;
    const q = geo(stateAt(sndPos())), deg = q.az * 180 / Math.PI;
    const dir = DIRS[((Math.round(deg / 45) % 8) + 8) % 8];
    const ed = Math.round(q.el * 180 / Math.PI), hz = Math.abs(ed) < 8 ? '' : ed > 0 ? ', above you' : ', below you';
    el.innerHTML = '<b>' + q.d.toFixed(1) + ' m</b> ' + dir + hz + '<span class="sn-db">' + F.db(q.db) + '</span>';
  }

  /* ---- output meter (peak per channel, a hold line, the clip dot) ---- */
  const MT = { l: 0, r: 0, hl: -99, hr: -99, ht: 0, clip: false };
  const dbPct = db => Math.max(0, Math.min(100, (db + 48) / 48 * 100));
  function meterReset() {
    MT.l = MT.r = 0; MT.hl = MT.hr = -99;
    [['#snML', 100], ['#snMR', 100]].forEach(x => { const el = $(x[0]); if (el) el.style.width = '100%'; });
    ['#snHL', '#snHR'].forEach(x => { const el = $(x); if (el) el.style.display = 'none'; });
    const v = $('#snMP'); if (v) v.textContent = '−∞';
    const li = $('#snLim'); if (li) li.classList.remove('on');
  }
  function meterTick() {
    if (!SND.anL || !$('#snML')) return;
    const buf = SND.mtBuf || (SND.mtBuf = new Float32Array(SND.anL.fftSize));
    const peak = an => { an.getFloatTimeDomainData(buf); let m = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > m) m = a; } return m > 1e-6 ? 20 * Math.log10(m) : -99; };
    const now = performance.now(), dl = peak(SND.anL), dr = peak(SND.anR);
    // falls back slowly (like AE's meter), rises at once
    MT.l = Math.max(dl, MT.l - 0.9); MT.r = Math.max(dr, MT.r - 0.9);
    if (dl > MT.hl || dr > MT.hr || now - MT.ht > 1500) { MT.hl = Math.max(dl, now - MT.ht > 1500 ? -99 : MT.hl); MT.hr = Math.max(dr, now - MT.ht > 1500 ? -99 : MT.hr); MT.ht = now; }
    if (dl > -0.1 || dr > -0.1) MT.clip = true;
    $('#snML').style.width = (100 - dbPct(MT.l)) + '%';
    $('#snMR').style.width = (100 - dbPct(MT.r)) + '%';
    const hl = $('#snHL'), hr = $('#snHR');
    hl.style.display = MT.hl > -48 ? '' : 'none'; hl.style.left = dbPct(MT.hl) + '%';
    hr.style.display = MT.hr > -48 ? '' : 'none'; hr.style.left = dbPct(MT.hr) + '%';
    const mx = Math.max(MT.hl, MT.hr);
    $('#snMP').textContent = mx > -60 ? (mx > -0.05 ? '+' : '') + mx.toFixed(1) : '−∞';
    $('#snClip').classList.toggle('on', MT.clip);
    const gr = SND.ch && SND.ch.lim ? (typeof SND.ch.lim.reduction === 'number' ? SND.ch.lim.reduction : SND.ch.lim.reduction.value) : 0;
    $('#snLim').classList.toggle('on', !SND.ab && gr < -1);
  }

  /* ---- timeline: ruler, waveform, keyframe lanes ---- */
  function sndRuler() {
    const el = $('#snRuler');
    if (!el) return;
    const W = el.clientWidth, D = SND.buf ? SND.buf.duration : 0;
    if (!W || !D) { el.innerHTML = ''; return; }
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find(s => s / D * W >= 64) || 120;
    let h = '';
    for (let t = 0; t <= D + 1e-6; t += step / 5) {
      const big = Math.abs(t / step - Math.round(t / step)) < 1e-6, x = t / D * 100;
      const lab = D >= 60 ? Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0') : (step < 1 ? t.toFixed(step < 0.5 ? 2 : 1) : Math.round(t)) + 's';
      h += '<i class="' + (big ? 'mj' : '') + '" style="left:' + x + '%"></i>' + (big && x < 97 ? '<span style="left:' + x + '%">' + lab + '</span>' : '');
    }
    el.innerHTML = h;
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
  // one lane per animated thing (position, then each control with its stopwatch on) – names on the left like AE
  function sndKeys() {
    const el = $('#snKeys'), kl = $('#snKl'), S = SS();
    if (!el) return;
    const D = SND.buf ? SND.buf.duration : 1;
    const lanes = [];
    if (S.animate && S.keys.length) lanes.push(['pos', 'Position', S.keys]);
    ANIM.forEach(k => { if (S.pa[k]) lanes.push([k, label(k), S.pk[k] || []]); });
    SND.keyIx = [];
    el.innerHTML = lanes.map(l => '<div class="sn-lane" data-lane="' + l[0] + '">' +
      l[2].map(k => { SND.keyIx.push(k); return '<i class="' + (SND.ksel.has(k) ? 'on' : '') + '" data-kx="' + (SND.keyIx.length - 1) + '" style="left:' + (k.t / D * 100) + '%" title="' + fmtT2(k.t) + '"></i>'; }).join('') + '</div>').join('') +
      '<div class="sn-box" id="snBox"></div>';
    if (kl) kl.innerHTML = lanes.map(l => '<div class="tl-kl"><span class="ep-s">' + sw(l[0], true) + '</span><span class="tl-kn">' + esc(l[1]) + '</span>' +
      '<span class="kn"><button data-knav="-1" data-lane="' + l[0] + '" data-tip="Previous keyframe">◀</button><button data-knav="0" data-lane="' + l[0] + '" data-tip="Add or remove a keyframe at the playhead">◆</button><button data-knav="1" data-lane="' + l[0] + '" data-tip="Next keyframe">▶</button></span></div>').join('');
    const kn = $('#snKn'), np = S.animate ? S.keys.length : 0;
    if (kn) kn.textContent = SND.rec ? 'Recording – drag the speaker' : np === 1 ? 'Go to another time and move it' : '';
    const kt = $('#snKt'), n = allKeys().length;
    if (kt) kt.innerHTML = !n ? '' : '<span>' + A.plural(n, 'keyframe') + (SND.ksel.size ? ' · ' + SND.ksel.size + ' selected' : '') + '</span><span class="sp"></span>' +
      '<span class="hint">' + osx('Click, Ctrl-click or drag a box to select · drag to move · Delete') + '</span>' +
      '<select id="snInterp" class="sm" data-tip="How it moves between keyframes"><option value="1"' + (S.smooth ? ' selected' : '') + '>Auto Bezier</option><option value="0"' + (S.smooth ? '' : ' selected') + '>Linear</option></select>' +
      '<button class="btn sm" data-sa="delkey"' + (SND.ksel.size ? '' : ' disabled') + '>Delete selected</button><button class="btn sm" data-sa="clearkeys">Delete all</button>';
  }
  // keyframe navigator (◀ ◆ ▶): to the previous / next keyframe of a lane, or one at the playhead in or out
  function keyNav(lane, dir) {
    const S = SS(), t = sndPos(), K = lane === 'pos' ? S.keys : S.pk[lane] || [];
    if (dir) {
      const k = dir < 0 ? K.filter(x => x.t < t - 1e-3).pop() : K.find(x => x.t > t + 1e-3);
      if (k) sndSeek(k.t);
      return;
    }
    const at = K.find(x => Math.abs(x.t - t) < 1 / 30);
    if (at) { deleteKeys(new Set([at])); return; }
    if (lane === 'pos') addKeyNow();
    else { setPKey(lane, t, pVal(lane, t)); afterKeys(); }
  }
  // hot text: typed in
  function hotEdit(h) {
    const k = h.dataset.hot, v = hotGet(k, sndPos()), sp = pspec(k);
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'hot-in'; inp.spellcheck = false;
    inp.value = sp.log ? String(Math.round(v * 10) / 10) : String(Math.round(v * 100) / 100);
    h.style.display = 'none';
    h.parentNode.insertBefore(inp, h);
    inp.focus(); inp.select();
    let done = false;
    const end = ok => {
      if (done) return;
      done = true;
      if (ok) {
        const m = /(-?\d+(?:[.,]\d+)?)\s*(k)?/i.exec(inp.value);
        if (m) hotSet(k, parseFloat(m[1].replace(',', '.')) * (m[2] ? 1000 : 1));
      }
      inp.remove(); h.style.display = ''; sndVals();
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); end(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
    });
    inp.addEventListener('blur', () => end(true));
  }
  function bindSndPointers() {
    const root = $('#tlBody .spc'), wave = $('#snWave'), ruler = $('#snRuler'), keys = $('#snKeys'), svg = $('#snMap'), hs = $('#snH');
    const ZZ = () => window.tfZoom ? window.tfZoom() : 1;
    // hot text: drag left / right (Shift: 10×, Ctrl: fine), click to type, arrow keys on a focused value
    root.addEventListener('pointerdown', e => {
      const h = e.target.closest('[data-hot]');
      if (!h || e.button !== 0 || h.closest('.ep.off')) return;
      e.preventDefault();
      const k = h.dataset.hot, sp = pspec(k), x0 = e.clientX, v0 = hotGet(k, sndPos());
      const s0 = sp.log ? 1000 * Math.log(v0 / sp.min) / Math.log(sp.max / sp.min) : v0, st = sp.log ? 2 : sp.step || 1;
      let moved = false;
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      SND.hotEl = h;
      const mv = ev => {
        const dx = (ev.clientX - x0) / ZZ();
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        h.classList.add('drag');
        const s = s0 + dx * st * (ev.shiftKey ? 10 : (ev.ctrlKey || ev.metaKey) ? 0.1 : 1);
        const v = sp.log ? sp.min * Math.pow(sp.max / sp.min, Math.max(0, Math.min(1000, s)) / 1000) : s;
        SND.hotEl = null; hotSet(k, v); SND.hotEl = h;
        h.textContent = fmt(k, hotGet(k, sndPos()));
      };
      const up = () => {
        h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        h.classList.remove('drag');
        SND.hotEl = null;
        if (!moved) hotEdit(h); else sndVals();
      };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
    root.addEventListener('keydown', e => {
      const h = e.target.closest && e.target.closest('[data-hot]');
      if (!h) return;
      if (e.key === 'Enter') { e.preventDefault(); hotEdit(h); return; }
      const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const k = h.dataset.hot, sp = pspec(k), v = hotGet(k, sndPos()), m = e.shiftKey ? 10 : 1;
      hotSet(k, sp.log ? v * Math.pow(sp.max / sp.min, d * m * 4 / 1000) : v + d * m * (sp.step || 1));
    });
    // the ruler and the waveform: click / drag moves the playhead
    [wave, ruler].forEach(el => el.addEventListener('pointerdown', e => {
      if (!SND.buf) return;
      const r = el.getBoundingClientRect();
      const seekX = ev => sndSeek(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * SND.buf.duration);
      seekX(e);
      const mv = ev => { if (!SND.playing) seekX(ev); };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    }));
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
        const z = ZZ();   // window px -> panel px (panel scaled on big monitors)
        if (box) { box.style.display = 'block'; box.style.left = (a - r.left) / z + 'px'; box.style.width = (b - a) / z + 'px'; box.style.top = (c - r.top) / z + 'px'; box.style.height = (dd - c) / z + 'px'; }
        SND.ksel = new Set(before);
        $$('[data-kx]', keys).forEach(el => {
          const q = el.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2;
          const k = SND.keyIx[+el.dataset.kx];
          if (cx >= a - 4 && cx <= b + 4 && cy >= c - 4 && cy <= dd + 4) SND.ksel.add(k);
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
    if (!SND.ro) SND.ro = new ResizeObserver(() => { if (T.open && T.tab === 'sound') { sndWave(); sndRuler(); sndMap(); sndH(); } });
    SND.ro.disconnect();
    [svg, hs, $('#snCv'), ruler].forEach(x => { if (x) SND.ro.observe(x); });
    // plan from above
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
    $('#snClip').addEventListener('click', () => { MT.clip = false; $('#snClip').classList.remove('on'); });
    // presets: type to find one (name, what it sounds like, its group) – Esc clears
    const pq = $('#snPreQ'), pl = $('#snPreL');
    const filter = () => {
      const words = pq.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      pl.classList.toggle('q', words.length > 0);
      let any = 0;
      $$('.ps-gb', pl).forEach(gb => {
        let n = 0;
        $$('.pi', gb).forEach(x => { const on = !words.length || words.every(w => x.dataset.q.indexOf(w) >= 0); x.style.display = on ? '' : 'none'; if (on) n++; });
        const h = gb.previousElementSibling;
        h.style.display = n ? '' : 'none'; gb.style.display = n ? '' : 'none';
        any += n;
      });
      pl.classList.toggle('none', !any);
    };
    pq.addEventListener('input', filter);
    pq.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (pq.value) { pq.value = ''; filter(); } else pq.blur(); }
      else if (e.key === 'Enter') { const first = $$('.pi', pl).find(x => x.style.display !== 'none'); if (first) first.click(); }
    });
  }
  // a new position: static, or a keyframe at the playhead when animating
  function moveTo(p) {
    const S = SS();
    S.x = p.x; S.y = p.y; S.h = p.h;
    if (S.animate && !(SND.rec && SND.playing)) { setKey(sndPos(), p); sndKeys(); }
    sndRead(); sndMap(); sndH(); sndVals();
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
  function onKey(e) {
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Escape') { close(); return; }
    if (tag === 'input' && e.target.type === 'text' || tag === 'textarea') return;
    if (T.tab === 'slowmo' && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'i' || e.key === 'I' || e.key === 'o' || e.key === 'O')) { smAct(/i/i.test(e.key) ? 'smIn' : 'smOut'); return; }
    if (T.tab !== 'sound') return;
    if (e.key === ' ' && tag !== 'button' && tag !== 'select') { e.preventDefault(); if (SND.buf) (SND.playing ? sndPause() : sndPlay()); }
    else if ((e.key === 'k' || e.key === 'K') && SND.buf && tag !== 'select') addKeyNow();
    else if (e.key === 'Home' && SND.buf && tag !== 'select') { e.preventDefault(); sndSeek(0); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && SND.ksel.size && tag !== 'select') { e.preventDefault(); deleteKeys(new Set(SND.ksel)); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && tag !== 'select') { e.preventDefault(); SND.ksel = new Set(allKeys().map(x => x.key)); sndKeys(); sndMap(); }
  }

  window.TFTools = {
    init(api) {
      A = api; L = api.L; Core = api.Core;
    },
    open, close, onDrop, onKey,
    isOpen: () => T.open,
    tab: () => T.tab,
    // a tool is working (also with the tools window closed) – the panel must not reload itself now
    busy: () => !!T.busy || Object.keys(T.items).some(k => T.items[k].some(x => x.testing)),
    jobs, stop: tab => { if (T.busy === tab) stopRun(); }, unqueue,
    seenAll: () => { T.recent.forEach(x => { x.seen = true; }); jobsChanged(); },
    freeMemory,
    sourcesFromAssets: list => list.map(fromAsset).filter(Boolean),
    // for tests
    _T: T, _api: () => A, _fromAe: fromAe, _addSources: addSources, _startRun: startRun, _SND: SND, _makeIR: makeIR, _posAt: posAt, _stateAt: t => stateAt(t), _geo: geo, _render: () => sndRender(), _scenePlan: scenePlan, _scDir: scDir
  };
})();
