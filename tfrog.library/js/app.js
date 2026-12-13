/*  Library (tfrog) — app.js (panel UI) */
(function () {
  'use strict';

  const Core = window.TFCore;
  const CEP = window.TF_CEP;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const plural = (n, w, end) => n + ' ' + w + (n === 1 ? '' : (end || 's'));
  // where a deleted file goes – the Recycle Bin (Windows), the Trash (macOS): a mistake can be undone there
  const BIN = Core && Core.IS_WIN ? 'Recycle Bin' : Core && Core.IS_MAC ? 'Trash' : '';
  /* On a Mac things have other names: ⌘ where Windows has Ctrl, ⌥ for Alt, Finder for Explorer. The texts of the
     panel are written once (with the Windows names); what is shown goes through OSX (plain text) or OSXH (HTML –
     only what is read, not the tags). */
  const MAC = !!(Core && Core.IS_MAC);
  const macText = s => String(s).replace(/\bCtrl\s*\+\s*/g, '⌘').replace(/\bCtrl-/g, '⌘-').replace(/\bCtrl\b/g, '⌘').replace(/\bAlt\s*\+\s*/g, '⌥').replace(/\bExplorer\b/g, 'Finder').replace(/\bDel\b/g, '⌘⌫');
  const macHtml = h => String(h).replace(/(^|>)([^<]+)/g, (m, a, t) => a + macText(t)).replace(/((?:title|data-tip)=")([^"]*)"/g, (m, a, t) => a + macText(t) + '"');
  const OSX = MAC ? macText : s => s, OSXH = MAC ? macHtml : h => h;
  /* The keys the panel uses, as After Effects on a Mac has to be told (cep.js: keyInterest) – by the number of the
     key on a Mac keyboard, each with the modifier keys it is used with. */
  const MAC_KEYS = (() => {
    const K = { A: 0, F: 3, H: 4, Z: 6, R: 15, Y: 16, T: 17, I: 34, O: 31, K: 40, 0: 29, 1: 18, 2: 19, 3: 20, 4: 21, 5: 23, '/': 44, Enter: 36, Tab: 48, Space: 49, Backspace: 51, Esc: 53, F5: 96, Del: 117, Home: 115, Left: 123, Right: 124, Down: 125, Up: 126 };
    const out = [], add = (names, mods) => names.forEach(n => out.push(Object.assign({ keyCode: K[n] }, mods)));
    // (⌫ alone too: it does nothing in the panel – and must not reach After Effects, where it deletes the selected layer)
    add(['Esc', 'Enter', 'Space', 'Del', 'Backspace', 'F5', 'Home', 'Left', 'Right', 'Down', 'Up', 'F', 'H', 'T', 'I', 'O', 'K', 0, 1, 2, 3, 4, 5, '/'], {});
    add(['Enter', '/', 'Left', 'Right', 'Down', 'Up'], { shiftKey: true });
    add(['A', 'F', 'K', 'R', 'Z', 'Y', 'Enter', 'Backspace'], { metaKey: true });
    add(['Z'], { metaKey: true, shiftKey: true });
    return out;
  })();

  let L = null;
  const S = {
    view: { kind: 'all' }, q: '', type: 'all',
    showHidden: false, nHidden: 0,   // hidden clips: shown (dimmed) only while this is on – S.nHidden: how many the view has
    sel: new Set(), anchor: null, list: [], cards: new Map(),
    hover: null, pd: null, ghost: null, swallowClick: false, vars: new Map(), varOpen: new Set(),
    fsel: new Set(), // folders selected in the left bar (Ctrl/Shift-click)
    fanchor: null,
    ai: null,        // AI search result: { q, order: [keys], score: Map }
    aiMode: false,
    filt: new Set(), // filter buttons that are on ('unused' + own filters)
    inProj: new Set() // keys of assets that are in the open AE project
  };
  /* ---- Black box: what the panel did last, in a small log next to the settings (library-log.txt; the session
     before is kept as library-log-previous.txt). When the panel goes white or stops, the end of the previous log
     says what happened right before: memory every 15 s, menus, dialogs, searches, drags, errors, stalls. ---- */
  const BB = { file: null, buf: [], fs: null, n: 0, tick: 0 };
  function blog(msg) {
    const line = new Date().toISOString().slice(11, 23) + '  ' + String(msg).replace(/\s+/g, ' ').slice(0, 500);
    if (!BB.file) { if (BB.buf.length < 300) BB.buf.push(line); return; }
    try {
      BB.fs.appendFileSync(BB.file, line + '\n');
      // a long session keeps its last megabyte
      if (++BB.n % 250 === 0 && BB.fs.statSync(BB.file).size > 2e6) BB.fs.writeFileSync(BB.file, BB.fs.readFileSync(BB.file, 'utf8').slice(-1e6));
    } catch (e) { /* the log never gets in the way */ }
  }
  const blogView = v => !v ? '?' : v.kind === 'folder' ? 'folder ' + (v.rel || '(top)') : v.kind + (v.id ? ' ' + v.id : '');
  function blogMem() {
    const mb = v => Math.round(v / 1048576);
    const pm = window.performance && performance.memory;
    let rss = '';
    try { if (typeof process !== 'undefined' && process.memoryUsage) rss = ' · rss ' + mb(process.memoryUsage().rss) + ' MB'; } catch (e) { /* ignore */ }
    blog('mem: js ' + (pm ? mb(pm.usedJSHeapSize) + ' / ' + mb(pm.jsHeapSizeLimit) + ' MB' : '?') + rss +
      ' · dom ' + document.getElementsByTagName('*').length + ' · videos ' + document.getElementsByTagName('video').length +
      ' · cards ' + S.cards.size + ' · list ' + S.list.length + ' · sel ' + S.sel.size + ' · ' + blogView(S.view) +
      (S.ai ? ' · AI "' + S.ai.q + '"' : '') + (window.TFTools && window.TFTools.isOpen() ? ' · tools open' : ''));
  }
  function blogStart() {
    try {
      BB.fs = (window.cep_node && window.cep_node.require ? window.cep_node.require : require)('fs');
      const f = Core.path.join(L.dir, 'library-log.txt'), prev = Core.path.join(L.dir, 'library-log-previous.txt');
      let last = '';
      if (BB.fs.existsSync(f)) {
        const old = BB.fs.readFileSync(f, 'utf8');
        last = old.trim().split('\n').pop() || '';
        BB.fs.writeFileSync(prev, old);
      }
      BB.fs.writeFileSync(f, '');
      BB.file = f;
      blog('=== Library ' + verLabel(L.version) + ' (' + L.version + ') · ' + new Date().toString() + ' · ' + L.assets.length + ' assets in ' + L.settings.roots.length + ' library folders · hover ' + (L.settings.hoverMode || 'scrub') + ' · AI ' + (L.settings.aiEnabled === false ? 'off' : 'on'));
      if (last && !/panel closed/.test(last)) blog('!! the session before did not end normally (no "panel closed") – its last line: ' + last);
      BB.buf.forEach(l => { try { BB.fs.appendFileSync(f, l + '\n'); } catch (e) { /* ignore */ } });
      BB.buf = [];
    } catch (e) { BB.file = null; return; }
    setInterval(blogMem, 15000);
    // a stall: the panel did not get to run for a while (something heavy, or the system swapping)
    BB.tick = Date.now();
    setInterval(() => { const now = Date.now(), d = now - BB.tick - 1000; BB.tick = now; if (d > 1500) blog('stall: the panel was blocked ' + (d / 1000).toFixed(1) + ' s'); }, 1000);
  }
  window.addEventListener('error', e => blog('error: ' + ((e && e.message) || 'script error') + (e && e.filename ? ' @ ' + String(e.filename).split('/').pop() + ':' + e.lineno : '')));
  window.addEventListener('unhandledrejection', e => { const r = e && e.reason; blog('unhandled: ' + ((r && (r.stack || r.message)) || r)); });
  ['warn', 'error'].forEach(k => {
    const orig = console[k];
    console[k] = function () {
      try { blog(k + ': ' + Array.prototype.map.call(arguments, x => x && x.message ? x.message : typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ')); } catch (e) { /* ignore */ }
      return orig.apply(console, arguments);
    };
  });

  // colors = After Effects' 16 labels: [number, name, color] – names and colors are read from AE (readAeLabels)
  let LABELS = Core.AE_LABELS.map(l => l.slice());
  const labelColor = id => { const l = LABELS[Core.labelId(id) - 1]; return l ? l[2] : ''; };
  const labelName = id => { const l = LABELS[Core.labelId(id) - 1]; return l ? l[1] : ''; };
  let lblAt = 0;
  async function readAeLabels(quiet) {
    if (!CEP.available) return false;
    lblAt = Date.now();
    try {
      const r = await jsx('tfLib_labels');
      const list = r && r.ok && Array.isArray(r.labels) ? r.labels : [];
      if (list.length !== 16) { if (!quiet) toast('Couldn\'t read the labels from After Effects – using AE\'s defaults.', true); return false; }
      // a color AE didn't give us keeps the default one
      const next = list.map((x, i) => [i + 1, String(x.name || '').trim() || Core.AE_LABELS[i][1], /^#[0-9a-f]{6}$/.test(x.color || '') ? x.color : Core.AE_LABELS[i][2]]);
      const bad = list.filter(x => !/^#[0-9a-f]{6}$/.test(x.color || '')).length;
      if (bad && !quiet) toast(bad + ' label color' + (bad > 1 ? 's' : '') + ' couldn\'t be read from After Effects – using AE\'s defaults for ' + (bad > 1 ? 'them' : 'it') + '.', true);
      if (JSON.stringify(next) === JSON.stringify(LABELS)) { if (!quiet) toast('Label colors are up to date'); return true; }
      LABELS = next;
      L.setLabelPalette(LABELS);
      renderTree();
      S.cards.forEach((c, k) => refreshCard(k));
      if (!quiet) toast('Label colors read from After Effects');
      return true;
    } catch (e) { return false; }
  }
  const G = { cols: 4, gap: 8, cardH: 0, rowH: 0, nameH: 0, first: -1, last: -1, raf: 0 };

  /* ================= Start ================= */
  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    if (!Core) {
      document.body.innerHTML = '<div class="fatal">Node.js is not enabled in this panel.<br>Install it again (see github.com/TFrogVFX/tfrog-library) and restart After Effects.</div>';
      return;
    }
    // boot.js watches the start: from here on the panel's scripts are known to run
    if (window.TF_BOOT) window.TF_BOOT.alive();
    L = new Core.Library({ extPath: CEP.extPath });
    L.imageThumb = imageThumb;
    await L.init();
    blogStart();
    // 1.14: the panel's folder is "Library for After Effects" (was "tfrog.library") – copy over once, then restart AE
    let moved = null;
    try { moved = L.relocatePanel(); if (!moved) L.removeOldPanelFolder(); } catch (e) { console.warn('[library] move:', e.message); }
    if (moved && moved.moved) setTimeout(() => toast('Library moved to its new folder “' + Core.APP_NAME + '” – restart After Effects once to finish.', true), 1500);
    // the label colors and names as set in AE › Preferences › Labels
    setTimeout(() => readAeLabels(true), 800);
    S.view = L.settings.lastView || { kind: 'all' };
    if (S.view.kind === 'pack' && !packGet(S.view.id)) S.view = { kind: 'packs' };
    initZoom();
    initDropdowns();
    bindUI();
    applyPrefs();
    undoStart();
    applyTheme();
    CEP.onThemeChange(() => applyTheme());
    L.on('scan-start', () => { $('#btnRefresh').classList.add('spin'); status(); });
    L.on('scan', () => {
      $('#btnRefresh').classList.remove('spin');
      // the watcher woke the scan, but nothing in the library is different: nothing to draw, nothing to ask AE
      if (L.lastScan && L.lastScan.partial && !L.lastScan.changed) { status(); return; }
      blog('scan: ' + L.assets.length + ' assets' + (L.lastScan && L.lastScan.partial ? ' (one folder read again)' : ''));
      labelsChanged(); onScan(); refreshAeNames(true); refreshInProject(true); charAfterScan();
    });
    window.addEventListener('focus', () => { pollProject(false, true); if (Date.now() - lblAt > 1500) readAeLabels(true); L.retryUnreachable(); });
    document.documentElement.addEventListener('mouseenter', () => { refreshAeNames(); refreshInProject(); });
    L.on('info', onInfo);
    L.on('thumb', a => { refreshCard(a.key); onThumbForHover(a); if (S.view.kind === 'packs') packsLater(); });
    L.on('meta', a => refreshCard(a.key));
    L.on('preview', a => onPreviewReady(a));
    L.on('progress', throttle(status, 250));
    L.on('ffmpeg', () => { status(); WB.stats = null; webpBoxes(); });
    L.on('webp', throttle(() => { status(); webpBoxes(); }, 300));
    L.on('update', () => status());
    L.on('ai', () => { status(); renderAiButton(); });
    L.on('ai-progress', throttle(status, 400));
    L.on('idle', debounce(() => { if (L.aiShouldAutoIndex()) L.aiIndex({ auto: true }).catch(e => console.warn('[tfrog] AI index:', e.message)); }, 3000));
    L.on('error', e => console.warn('[tfrog]', e));
    // reading the library stopped with an error: the next one can start (F5) – the button stops turning
    L.on('scan-failed', e => { $('#btnRefresh').classList.remove('spin'); blog('scan failed: ' + ((e && (e.stack || e.message)) || e)); status(); });
    L.on('recovered', storeNotesLater);
    window.addEventListener('beforeunload', () => { blog('panel closed'); try { L.flushAll(); } catch (e) { /* ignore */ } });
    loadHost();
    bindTips();
    bindProgress();
    bindPlayer();
    bindTreeDrag();
    bindCharDrag();
    if (window.TFTools) window.TFTools.init(toolApi());
    if (window.TFAI) window.TFAI.init(toolApi());
    if (MAC) {
      // the texts that stand in the page itself, and the keys After Effects should leave to the panel
      $$('[title]').forEach(x => { x.title = OSX(x.title); });
      blog('macOS: keys for the panel ' + (CEP.keyInterest && CEP.keyInterest(MAC_KEYS) ? 'registered (' + MAC_KEYS.length + ')' : 'not registered'));
    }
    render();
    if (window.TF_BOOT) window.TF_BOOT.started();
    if (L.recovered.length) storeNotesLater();
    if (L.settings.justUpdated) {
      toast('Library updated to ' + verLabel(L.settings.justUpdated) + (L.settings.justUpdatedNotes ? ' – ' + L.settings.justUpdatedNotes : '') + ' · Settings › What\'s new shows what changed');
      delete L.settings.justUpdated; delete L.settings.justUpdatedNotes; L.saveSettings();
    }
    // the update check doesn't wait for the scan: a scan that hangs (network drive) must not keep a fix away
    const askFf = !L.ff && !L.settings.ffmpegAsked;
    if (!askFf) autoCheckUpdate();
    setInterval(memCheck, 10000);
    if (L.settings.roots.length) {
      // the library as the last scan left it is on screen at once; the scan then corrects what changed meanwhile
      try { await L.loadSnapshots(); } catch (e) { console.warn('[library] last scan:', e.message); }
      memRestore();
      await L.scanAll();
    } else memRestore();
    if (askFf) { L.settings.ffmpegAsked = true; L.saveSettings(); ffmpegDialog(); }
  }

  /* ---- A settings / lists / tags file that could not be read when the panel opened (cut off or empty – a power cut,
     a full disk): Core put it aside and read its last backup instead (readStore in core.js). Said once, a moment after
     the start, and written into the log with the name the damaged file has now. ---- */
  const STORE_NAMES = { 'library-settings.json': 'settings', 'library-lists.json': 'favorites, My folders and scene packs', 'library-tags.json': 'tags and ratings' };
  let storeT = 0, storeSaid = 0;
  function storeNotesLater() { clearTimeout(storeT); storeT = setTimeout(storeNotes, 2500); }
  function storeNotes() {
    const list = L.recovered.slice(storeSaid);
    storeSaid = L.recovered.length;
    if (!list.length) return;
    list.forEach(n => blog('!! ' + n.file + ' could not be read – ' + (n.from === 'bak' ? 'its backup (.bak) was loaded' : 'no backup either, it starts empty') +
      (n.kept ? ' · the damaged file is kept as ' + n.kept : ' · the damaged file could not be put aside: nothing is saved over it in this session')));
    const bak = list.every(n => n.from === 'bak');
    toast('The file with your ' + list.map(n => STORE_NAMES[n.file] || n.file).join(' / ') + ' was damaged – ' +
      (bak ? 'the last backup was loaded.' : 'and no backup could be read, so that starts empty.') +
      ' The damaged file is kept in the settings folder (Settings › System › Settings folder).', true);
  }

  /* ---- Memory guard. A CEP panel that runs out of memory goes white. Every 10 s the panel looks at its memory:
     getting full -> it lets go of what it can make again (undo steps beyond the last few, the open hover media,
     pictures are no longer decoded in the panel); almost full -> it reloads itself as soon as nothing is going on,
     and comes back where it was: folder, search, selection, scroll position, the open tool. ---- */
  const MG = { level: 0, t: 0, freed: 0, waiting: false, last: null };
  const GB = 1073741824;
  function memNow() {
    const pm = window.performance && performance.memory;
    let rss = 0;
    try { if (typeof process !== 'undefined' && process.memoryUsage) rss = process.memoryUsage().rss; } catch (e) { /* ignore */ }
    return { heap: pm ? pm.usedJSHeapSize : 0, limit: pm ? pm.jsHeapSizeLimit : 0, rss };
  }
  // what the reload keeps – a small file next to the settings (a panel page may have no session storage)
  const mgFile = () => Core.path.join(L.dir, 'library-reload.json');
  const mgFs = () => (window.cep_node && window.cep_node.require ? window.cep_node.require : require)('fs');
  function mgRead() { try { return JSON.parse(mgFs().readFileSync(mgFile(), 'utf8')); } catch (e) { return null; } }
  function mgWrite(o) { try { mgFs().writeFileSync(mgFile(), JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function memLevel(m) {
    const s = L.settings, soft = (+s.memSoftGB || 1.4) * GB, hard = (+s.memHardGB || 2.4) * GB, h = m.limit ? m.heap / m.limit : 0;
    if (m.rss > hard || h > 0.82) return 2;
    if (m.rss > soft || h > 0.6) return 1;
    return 0;
  }
  const mgBusy = () => (window.TFTools && window.TFTools.busy()) || L.packBusy() || L.aiInstallRunning() || !!L._modelJob || L.scanning;
  function memFree() {
    let n = 0;
    n += L.undoShrink(5);
    S.cards.forEach(c => { if (c._media && S.hover !== c.dataset.k) { detachMedia(c); n++; } });
    if (window.TFTools && window.TFTools.freeMemory) n += window.TFTools.freeMemory() || 0;
    return n;
  }
  function memCheck() {
    if (!L || L.settings.memGuard === false) return;
    const m = memNow(), lv = memLevel(m);
    MG.last = m;
    if (lv !== MG.level) blog('memory: level ' + MG.level + ' -> ' + lv + ' (rss ' + Math.round(m.rss / 1048576) + ' MB, js ' + Math.round(m.heap / 1048576) + ' MB)');
    MG.level = lv;
    if (lv >= 1 && Date.now() - MG.freed > 30000) { MG.freed = Date.now(); const n = memFree(); if (n) blog('memory: let go of ' + n + ' things'); }
    if (lv < 2) { MG.waiting = false; return; }
    // a reload a moment ago did not help: no loop – say it once
    const prev = (mgRead() || {}).at || 0;
    if (Date.now() - prev < 180000) { if (!MG.warned) { MG.warned = true; toast('The panel is low on memory. Close other panels or restart After Effects if it goes white.', true); } return; }
    if (modalOpen() || S.pd || menuOpen() || mgBusy() || QL.a) {
      if (!MG.waiting) { MG.waiting = true; toast('Memory is almost full – the panel reloads itself when this is done (your view stays).', true); }
      return;
    }
    memReload();
  }
  function memReload() {
    const st = {
      at: Date.now(), q: $('#q').value, aiMode: !!S.aiMode, sel: Array.from(S.sel).slice(0, 2000), anchor: S.anchor,
      scroll: $('#gridwrap').scrollTop, tool: window.TFTools && window.TFTools.isOpen() ? window.TFTools.tab() : null
    };
    mgWrite(st);
    blog('memory: reloading the panel to free its memory');
    toast('Memory almost full – reloading the panel …', true);
    setTimeout(reloadPanel, 900);
  }
  function memRestore() {
    const st = mgRead();
    // only right after such a reload – the time stays in the file (no reload loop), the state is used once
    if (!st || st.used || Date.now() - st.at > 120000) return;
    mgWrite({ at: st.at, used: true });
    if (st.q) { const q = $('#q'); q.value = st.q; S.q = st.q.trim(); $('.search').classList.add('has'); }
    S.sel = new Set((st.sel || []).filter(k => L.get(k)));
    S.anchor = st.anchor && L.get(st.anchor) ? st.anchor : null;
    render();
    requestAnimationFrame(() => { $('#gridwrap').scrollTop = st.scroll || 0; renderRange(true); });
    if (st.tool && window.TFTools) { window.TFTools.open(st.tool); markTools(st.tool); }
    toast('The panel was reloaded to free memory – everything is where it was.');
  }

  /* Thumbnails of PNG, JPG and BMP: the panel scales the picture itself (the browser inside it reads these
     formats) – no ffmpeg start per picture. -> { data, w, h, alpha, png } or null (ffmpeg does it then). */
  function imageThumb(file, size) {
    // memory getting short: ffmpeg makes it (its own process) – decoding a big picture here costs the panel's memory
    if (MG.level) return Promise.resolve(null);
    return new Promise(resolve => {
      const img = new Image();
      let done = false, cv = null;
      const end = v => { if (done) return; done = true; clearTimeout(t); img.onload = img.onerror = null; img.src = ''; if (cv) { cv.width = cv.height = 0; cv = null; } resolve(v); };
      const t = setTimeout(() => end(null), 30000);
      img.onerror = () => end(null);
      img.onload = () => {
        try {
          const w = img.naturalWidth, h = img.naturalHeight;
          if (!(w > 0) || !(h > 0) || w > 16000 || h > 16000) { end(null); return; }
          const k = Math.min(1, size / Math.max(w, h)), tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
          cv = document.createElement('canvas');
          cv.width = tw; cv.height = th;
          const g = cv.getContext('2d');
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, tw, th);
          // see-through anywhere? then a PNG (like ffmpeg does it), else a JPG
          let alpha = false;
          if (!/\.jpe?g$/i.test(file)) {
            const d = g.getImageData(0, 0, tw, th).data;
            for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
          }
          cv.toBlob(b => {
            if (!b) { end(null); return; }
            const fr = new FileReader();
            fr.onload = () => end({ data: new Uint8Array(fr.result), w, h, alpha, png: alpha, ext: b.type === 'image/webp' ? '.webp' : '.jpg' });
            fr.onerror = () => end(null);
            fr.readAsArrayBuffer(b);
          }, alpha ? 'image/png' : L.thumbWebp ? 'image/webp' : 'image/jpeg', 0.88);
        } catch (e) { end(null); }
      };
      img.src = Core.fileUrl(file) + '?t=' + Date.now();
    });
  }

  // the panel's ExtendScript part. Loaded at the top level on purpose: $.evalFile inside a function puts the
  // functions into that function's scope, so After Effects kept running the version from its start (after updates)
  function loadHost() {
    if (!CEP.available) return;
    const f = jsStr(CEP.extPath + '/jsx/host.jsx');
    CEP.evalScript('try { $.evalFile(' + f + '); "ok"; } catch (e) { "ERR " + e.toString() + " (line " + e.line + ")"; }', res => {
      if (res !== 'ok') { S.hostError = String(res); toast('Panel script failed to load: ' + res, true); return; }
      jsx('tfLib_ping').then(r => {
        if (r && r.ok && r.host !== L.version) {
          S.hostError = 'old panel script ' + (r.host || '?');
          toast('After Effects still runs the panel script of an older version – restart After Effects once.', true);
        }
      });
    });
  }

  /* ================= ExtendScript bridge ================= */
  function jsStr(s) {
    return JSON.stringify(String(s)).replace(/[\u007f-￿]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
  }
  function jsx(fn, payload) {
    return new Promise(resolve => {
      if (!CEP.available) { resolve({ ok: false, error: 'Only works inside After Effects.' }); return; }
      const call = '(typeof ' + fn + ' === "function") ? ' + fn + '(' + (payload === undefined ? '' : jsStr(JSON.stringify(payload))) + ') : "{\\"ok\\":false,\\"error\\":\\"NOHOST\\"}"';
      CEP.evalScript(call, res => {
        if (!res || res === 'EvalScript error.' || res === 'undefined') { resolve({ ok: false, error: 'ExtendScript error (' + fn + ')' }); return; }
        if (res.indexOf('NOHOST') >= 0) { resolve({ ok: false, error: 'The panel script isn\'t loaded (' + (S.hostError || fn + ' missing') + '). Reload the panel or restart After Effects.' }); return; }
        try { resolve(JSON.parse(res)); } catch (e) { resolve({ ok: false, error: String(res) }); }
      });
    });
  }
  // length of a still image when clips go in one after another (seconds; 0 = as long as After Effects makes it)
  function stillSecs() { const v = parseFloat(L.settings.stillSeconds); return v >= 0 ? Math.min(600, v) : 2; }
  // a frame rate After Effects takes for footage (1–99), else 0 = not set
  function seqFpsSet(v) { v = parseFloat(v); return v >= 1 ? Math.min(99, Math.round(v * 1000) / 1000) : 0; }
  // the frame rate an image sequence gets in After Effects: its folder's setting, else the one in the settings,
  // else 0 = After Effects' own (Preferences › Import › Sequence Footage)
  function seqFps(a) { return a.type === 'sequence' ? (seqFpsSet((a.cfg || {}).fps) || seqFpsSet(L.settings.seqFps)) : 0; }
  // over: over the layer(s) selected in the comp, as long as they are (Shift+Enter)
  function hostOpts(seq, over) {
    const s = L.settings;
    return { aboveSelection: !!s.aboveSelection, atPlayhead: !!s.atPlayhead, sequence: !!seq, still: stillSecs(), over: !!over };
  }
  // a folder setting as it counts for a clip right now
  function cfgPick(a) {
    // added while one of My folders is open: its settings (blend, scale, color) come first; in a library folder
    // that sits inside one of My folders, the folder's own settings come first and My folder's fill the gaps
    const own = a.cfg || {};
    let v = {}, first = false;
    if (S.view.kind === 'coll') { v = vfCfg(S.view.id); first = true; }
    else if (S.view.kind === 'folder') { const id = vfOfFolder(S.view.rootPath, S.view.rel); if (id) v = vfCfg(id); }
    return k => first ? (v[k] || own[k]) : (own[k] || v[k]);
  }
  /* Folder setting "Effect": 'key' = key out the green / blue screen (Keylight, its Screen Colour from the clip),
     a path = an animation preset (.ffx) the layer gets, 'none' = nothing (also not what a folder above sets). */
  const KEY_GREEN = [0, 0.69, 0.25];
  const FX_TYPES = /^(video|sequence|image)$/;
  function fxOf(a) { const v = FX_TYPES.test(a.type) ? cfgPick(a)('fx') : ''; return v && v !== 'none' ? String(v) : ''; }
  // the colour of the screen in a clip, from its thumbnail – found once, kept with the clip while the panel is open
  function keyColorOf(a) {
    if (a._kc !== undefined) return Promise.resolve(a._kc);
    const t = L.thumbFor(a);
    return new Promise(res => {
      let over = false;
      const end = v => { if (over) return; over = true; a._kc = v; res(v); };
      if (!t) { res(null); return; }
      const img = new Image();
      img.onload = () => {
        try {
          const w = Math.min(160, img.naturalWidth || 0), h = w ? Math.round(w * img.naturalHeight / img.naturalWidth) : 0;
          if (!w || !h) { end(null); return; }
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const g = cv.getContext('2d');
          g.drawImage(img, 0, 0, w, h);
          end(Core.screenColor(g.getImageData(0, 0, w, h).data, w * h));
        } catch (e) { end(null); }
      };
      img.onerror = () => end(null);
      img.src = Core.fileUrl(t.path) + '?v=' + t.v;
      setTimeout(() => { if (!over) { over = true; res(null); } }, 1500);   // never waits long for a picture
    });
  }
  // exact: this very file, also when its card stands for several sizes
  function hostAsset(a, blend, over, exact) {
    const pick = cfgPick(a);
    const inf = L.info(a);
    const lb = L.settings.aeLabels !== false ? (inf.label || Core.labelId(pick('label'))) : 0;
    const h = {
      path: a.path, type: a.type, name: a.name, folder: aRel(a), segs: segsFor(a),
      blend: blend || pick('blendMode') || '', fit: pick('fit') || L.settings.fit || 'none', label: lb || 0, fps: seqFps(a)
    };
    if (a.seq && a.seq.gaps) h.gaps = true;
    const sizes = exact ? null : sizesFor(a);
    if (sizes) h.vars = sizes;
    // folder settings: how After Effects reads the file (alpha, loops) and how the layer comes in
    const al = pick('alpha'), lp = parseInt(pick('loop'), 10), op = parseFloat(pick('opacity'));
    if (al === 'straight' || al === 'premul' || al === 'ignore') h.alpha = al;
    if (lp > 1) h.loop = Math.min(9999, lp);
    if (op >= 0 && op < 100) h.opacity = op;
    const fl = pick('fill');
    if (over || fl === 'layer') h.fill = 'layer'; else if (fl === true) h.fill = true;
    const fx = fxOf(a);
    if (fx === 'key') h.fx = { key: a._kc || KEY_GREEN };
    else if (/\.ffx$/i.test(fx)) h.fx = { ffx: fx };
    // In/Out set in the panel: only that part goes onto the timeline
    if (inf.io && TRIMMABLE.test(a.type)) { h.tin = inf.io[0]; h.tout = inf.io[1]; }
    return h;
  }
  const TRIMMABLE = /^(video|audio|sequence)$/;

  // seq: several clips one after another on the timeline (hold Ctrl)
  // over: over the layer(s) selected in the comp and as long as they are
  async function insert(assets, mode, blend, seq, over, exact) {
    if (!assets.length) return;
    over = !!over && (mode || 'insert') === 'insert' && !seq;
    blog('to AE: ' + assets.length + ' clip(s), ' + (mode || 'insert') + (blend ? ' ' + blend : '') + (seq ? ', one after another' : '') + (over ? ', over the selected layer' : '') + ', from ' + new Set(assets.map(a => a.root + '|' + (a.folder || ''))).size + ' folder(s)');
    const tracks = mode === 'import' ? {} : await prepTracks(assets, mode === 'replace');
    // a folder that keys its clips: the colour of the screen, from each clip's thumbnail
    if ((mode || 'insert') === 'insert' && CEP.available) await Promise.all(assets.filter(a => fxOf(a) === 'key').map(keyColorOf));
    return runHost('tfLib_insert', { mode: mode || 'insert', opts: hostOpts(seq && assets.length > 1, over), assets: assets.map(a => withTrack(hostAsset(a, blend, over, exact), tracks, a)) }, assets);
  }
  /* Audio tracks: After Effects plays only the first audio track of a file. For clips where another track is picked
     (right-click › Audio track, or Settings › After Effects › Audio track) the panel makes, once:
     - a copy of the clip with that track first (picture and sound copied, not re-encoded) – one layer in AE, or
     - a WAV of that track, which After Effects puts under the clip (the clip's own sound muted).
     Returns { key: { clip | wav, label, n, itemName } }. Replacing a layer: only copies. */
  async function prepTracks(assets, clipOnly) {
    const out = {};
    if (!L.ff || !CEP.available) return out;
    for (const a of assets) {
      if (a.type !== 'video' || !L.hasSound(a)) continue;
      let tr;
      try { tr = await L.audioTracks(a); } catch (e) { continue; }
      const ti = L.pickTrack(tr, a.key);
      if (!ti) continue;
      const label = L.trackLabel(tr[ti], ti);
      // a long episode takes a moment the first time – say so if it isn't done right away
      const slow = setTimeout(() => toast('Preparing audio track ' + (ti + 1) + ' of “' + a.name + '” …'), 400);
      try {
        const t = await L.trackFor(a.path, ti, tr);
        if (t.clip || !clipOnly) out[a.key] = Object.assign(t, { label: label, n: ti + 1, itemName: a.file + ' · ' + label });
      } catch (e) { toast('Audio track ' + (ti + 1) + ' of “' + a.name + '” failed: ' + e.message + ' – added with track 1', true); }
      clearTimeout(slow);
    }
    return out;
  }
  function withTrack(h, tracks, a) { if (tracks[a.key]) h.track = tracks[a.key]; return h; }
  const chLabel = t => !t ? '' : t.ch === 1 ? 'mono' : t.ch === 2 ? 'stereo' : t.ch === 6 ? '5.1' : t.ch === 8 ? '7.1' : t.ch + ' ch';
  function trackRuleText() {
    const r = L.settings.audioTrack || {};
    if (r.mode === 'number') return 'track ' + (parseInt(r.n, 10) || 1);
    if (r.mode === 'name' && String(r.text || '').trim()) return '“' + String(r.text).trim() + '”';
    return 'first track';
  }
  // the right-click entries: one per track + Automatic (the rule in the settings)
  function trackItems(list, tr) {
    const a = list[0], man = L.trackChoice(a), auto = L.pickTrack(tr, null);
    const items = [{ head: 'Audio track in After Effects' }];
    tr.forEach((t, i) => items.push({ label: (man === i ? '✓ ' : '    ') + (i + 1) + ' · ' + L.trackLabel(t, i), hint: chLabel(t), sub: true, act: () => setTrack(list, i) }));
    items.push({ label: (man === undefined ? '✓ ' : '    ') + 'Automatic → ' + (auto + 1), hint: trackRuleText(), sub: true, act: () => setTrack(list, null) });
    return items;
  }
  async function trackMenu(e, list) {
    let tr;
    try { tr = await L.audioTracks(list[0]); } catch (x) { toast('Can\'t read the audio tracks: ' + x.message, true); return; }
    list.forEach(x => refreshCard(x.key));
    if (tr.length < 2) { toast(tr.length ? 'This clip has only one audio track.' : 'This clip has no audio track.'); return; }
    showMenu(e, trackItems(list, tr));
  }
  function setXl(list, layer) {
    const n = L.setExrChoice(list, layer);
    list.forEach(x => refreshCard(x.key));
    toast('Preview: ' + (layer === null ? 'automatic' : L.exrLayerName(layer)) + (n ? ' – ' + plural(n, 'preview') + ' being made again' : ''));
  }
  function setTrack(list, idx) {
    L.setTrackChoice(list, idx);
    list.forEach(x => refreshCard(x.key));
    const tr = L.tracksOf(list[0]) || [], ti = L.trackOf(list[0]);
    toast((list.length > 1 ? plural(list.length, 'clip') + ': ' : '') + 'audio track ' + (ti + 1) + (tr[ti] ? ' · ' + L.trackLabel(tr[ti], ti) : '') + (idx === null ? ' (automatic)' : '') + ' – used when adding to After Effects');
    // the player plays the picked track
    if (P.a && list.some(x => x.key === P.a.key)) { const a = P.a, was = P.el && !P.el.paused; stopSound(true); if (was) playSound(a); else stopSound(); }
  }
  async function runHost(fn, payload, assets) {
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    const r = await jsx(fn, payload);
    blog('AE answered ' + fn + ': ' + (r && r.ok ? 'ok' : 'error ' + ((r && r.error) || 'none')));
    if (!r || !r.ok) { toast('Error: ' + ((r && r.error) || 'unknown').replace(/^Error:\s*/, ''), true); return; }
    L.addRecent(assets);
    if (S.view.kind === 'recent') renderGrid(true);
    renderTreeCounts();
    setTimeout(() => refreshInProject(true), 400);
    const parts = [];
    if (r.added) parts.push(r.added + ' added');
    if (r.fused) parts.push(plural(r.fused, 'clip') + ' with another audio track');
    if (r.tracks) parts.push(plural(r.tracks, 'audio track') + ' under the clip' + (r.tracks > 1 ? 's' : ''));
    if (r.replaced) parts.push(plural(r.replaced, 'layer') + ' replaced');
    if (r.imported && !r.added && !r.replaced) parts.push(r.imported + ' imported');
    if (r.applied) parts.push('preset applied to ' + plural(r.applied, 'layer'));
    if (r.fx) parts.push('effect on ' + plural(r.fx, 'layer'));
    if (r.sized) parts.push('the size that fits the comp');
    const msgs = (r.msgs || []).map(m => String(m).replace(/Error:\s*/g, ''));
    const bad = !parts.length && msgs.length;
    toast((parts.join(' · ') || (bad ? '' : 'Done')) + (msgs.length ? (parts.length ? ' — ' : '') + msgs.join(' | ') : ''), bad);
  }

  /* ================= UI bindings ================= */
  function bindUI() {
    const q = $('#q');
    const doSearch = debounce(() => {
      $('.search').classList.toggle('has', !!q.value);
      if (q.value) closeTools();   // the results are in the clip grid
      if (S.aiMode) { if (q.value.trim().length > 2) L.aiWarm(['text']); return; } // AI search runs on Enter; the model's text part loads while typing
      S.q = q.value.trim();
      renderGrid();
    }, 120);
    q.addEventListener('input', doSearch);
    $('#qx').addEventListener('click', () => { q.value = ''; S.q = ''; S.ai = null; $('.search').classList.remove('has'); renderGrid(); q.focus(); });

    $('#colMinus').addEventListener('click', () => setCols(G.cols - 1));
    $('#colPlus').addEventListener('click', () => setCols(G.cols + 1));
    $('#gridwrap').addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setCols(G.cols + (e.deltaY > 0 ? 1 : -1));
    }, { passive: false });
    $('#gridwrap').addEventListener('scroll', () => {
      if (!G.raf) G.raf = requestAnimationFrame(() => { G.raf = 0; renderRange(false); });
    }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(debounce(() => { layoutGrid(); renderRange(true); }, 60)).observe($('#gridwrap'));
    $('#qAi').addEventListener('click', () => setAiMode(!S.aiMode));
    $('#qName').addEventListener('click', () => { if (S.aiMode) setAiMode(false); else q.focus(); });
    q.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      if (S.aiMode) { e.preventDefault(); runAiSearch(q.value.trim()); return; }
      // typed command: "color correct" (or "cc") + Enter
      if (/^\s*(colou?r ?correct(ion)?|cc)\s*$/i.test(q.value)) { e.preventDefault(); q.value = ''; S.q = ''; $('.search').classList.remove('has'); renderGrid(); colorCorrect(false); }
    });
    q.addEventListener('paste', e => {
      const cd = e.clipboardData;
      if (cd && cd.files && cd.files.length && /^image\//.test(cd.files[0].type)) { e.preventDefault(); searchByPicture(cd); }
    });

    $$('#chips button[data-t]').forEach(b => b.addEventListener('click', () => {
      closeTools();
      S.type = b.dataset.t;
      $$('#chips button[data-t]').forEach(x => x.classList.toggle('on', x === b));
      renderGrid();
    }));
    $('#rec').addEventListener('change', e => setSubOn(e.target.checked));
    $('#sortBtn').addEventListener('click', e => { e.stopPropagation(); sortMenu(e.currentTarget); });
    renderSortBtn();
    $('#btnView').addEventListener('click', () => setViewMode(L.settings.viewMode === 'list' ? 'grid' : 'list'));
    $('#lhead').addEventListener('click', e => {
      const c = e.target.closest('[data-sort]');
      if (!c) return;
      const by = c.dataset.sort;
      if ((L.settings.sortBy || 'path') === by) L.settings.sortRev = !L.settings.sortRev; else { L.settings.sortBy = by; L.settings.sortRev = false; }
      L.saveSettings(); renderSortBtn(); renderViewBtn(); renderGrid(true);
    });
    renderViewBtn();
    renderFilterChips();
    $('#fchips').addEventListener('click', e => {
      const b = e.target.closest('button[data-f]');
      if (!b) return;
      const id = b.dataset.f;
      if (id === '+') { editFilter(null); return; }
      if (S.filt.has(id)) S.filt.delete(id); else S.filt.add(id);
      renderFilterChips();
      if (id === 'unused' && S.filt.has(id)) refreshInProject(true);
      renderGrid();
    });
    $('#fchips').addEventListener('contextmenu', e => {
      const b = e.target.closest('button[data-f]');
      const f = b && L.settings.filters.find(x => x.id === b.dataset.f);
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      showMenu(e, [{ label: 'Edit filter …', act: () => editFilter(f) }, { label: 'Delete filter', act: () => deleteFilter(f) }]);
    });
    document.addEventListener('mousedown', e => { if (!e.target.closest('#pop') && !e.target.closest('[data-act="aiScope"]') && !e.target.closest('[data-act="chScope"]')) closePop(); });

    $('#btnSide').addEventListener('click', () => { L.settings.sidebarOpen = !L.settings.sidebarOpen; L.saveSettings(); applyPrefs(); });
    $('#btnRefresh').addEventListener('click', () => rescan());
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnTools').addEventListener('click', e => { e.stopPropagation(); showMenu(e.currentTarget, toolMenuItems(null)); });
    $('#toolBar').addEventListener('click', e => {
      const b = e.target.closest('[data-tool]');
      if (!b) return;
      const t = b.dataset.tool;
      blog('tools: ' + t + ' (header)');
      qlClose();
      if (t === 'packs') setView({ kind: 'packs' }); else window.TFTools.open(t);
      markTools(t);
    });
    if (window.ResizeObserver) new ResizeObserver(() => { if (!fitTop.raf) fitTop.raf = requestAnimationFrame(() => { fitTop.raf = 0; fitTop(); }); }).observe($('#top'));
    fitTop();
    $('#btnAdd').addEventListener('click', e => { e.stopPropagation(); showMenu(e.currentTarget, addMenuItems()); });
    $('#stRight').addEventListener('click', () => { if (L.update) openUpdate(L.update); else if (!L.ff) ffmpegDialog(); });
    $('#stLeft').addEventListener('click', e => { if (e.target.closest('[data-act="hidTog"]')) setShowHidden(!S.showHidden); });
    $('#crumb').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'unhideSel') { const l = selected(); if (!l.length) { toast('Select the clips to show again first.'); return; } setHidden(l, false); renderTree(); }
      else if (act === 'unhideAll') { const l = L.assets.filter(a => L.isHidden(a)); if (l.length) { setHidden(l, false); renderTree(); } }
      else if (act === 'dupHide') dupHide();
      else if (act === 'cleanTab') { L.settings.cleanTab = b.dataset.v; L.saveSettings(); setView({ kind: b.dataset.v }); }
      else if (act === 'hidDelAll') deleteClips(L.assets.filter(a => L.isHidden(a)));
      else if (act === 'dupDel') dupDelete();
      else if (act === 'dupBack') setView({ kind: 'dups' });
      else if (act === 'dupGHide') dupGroupHide();
      else if (act === 'dupGDel') dupGroupDelete(false);
      else if (act === 'dupGAll') dupGroupDelete(true);
      else if (act === 'dupGKeepAll') dupGroupKeepAll();
      else if (act === 'dupAgain') findDups(true);
      else if (act === 'dupScope') dupScopeMenu(b);
      else if (act === 'chBack') { S.activeChar = null; S.ai = null; setView({ kind: 'chars' }); }
      else if (act === 'chLv') { L.settings.charLevel = b.dataset.v; L.saveSettings(); renderGrid(); }
      else if (act === 'chSort') { L.settings.charSort = b.dataset.v; L.saveSettings(); renderGrid(); }
      else if (act === 'chEdit') charMenu(b, S.view.refs || S.ai.char.id);
      else if (act === 'chAll') charOpen(b.dataset.id);
      else if (act === 'chsView') { L.settings.chView = b.dataset.v === 'all' ? 'all' : 'series'; L.saveSettings(); charsChanged(); }
      else if (act === 'chsSort') { e.stopPropagation(); charSortMenu(b); }
      else if (act === 'chsNew') charSeriesNew();
    });
    $('#stJobs').addEventListener('click', e => jobsMenu(e.currentTarget));

    const rz = $('#resizer');
    rz.addEventListener('mousedown', e => {
      e.preventDefault();
      const x0 = e.clientX, w0 = $('#side').offsetWidth;
      rz.classList.add('drag');
      const mv = ev => { const w = Math.max(110, Math.min(zx(window.innerWidth) - 120, w0 + zx(ev.clientX - x0))); document.documentElement.style.setProperty('--sw', w + 'px'); };
      const up = () => { rz.classList.remove('drag'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); L.settings.sidebarWidth = $('#side').offsetWidth; L.saveSettings(); };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
    rz.addEventListener('dblclick', () => { L.settings.sidebarOpen = false; L.saveSettings(); applyPrefs(); });

    const tree = $('#tree');
    tree.addEventListener('click', onTreeClick);
    tree.addEventListener('dblclick', e => { const tn = e.target.closest('.tn[data-rel]'); if (tn && !e.target.closest('.tw')) toggleExpand(tn.dataset.root, tn.dataset.rel); });
    tree.addEventListener('contextmenu', onTreeContext);

    const grid = $('#grid'), wrap = $('#gridwrap');
    grid.addEventListener('click', onGridClick);
    grid.addEventListener('dblclick', onGridDbl);
    wrap.addEventListener('contextmenu', onGridContext);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target === grid || e.target.id === 'crumb') { S.sel.clear(); paintSel(); status(); } });
    $('#crumb').addEventListener('click', e => {
      if (e.target.closest('[data-act="clearAi"]')) { clearAi(); return; }
      if (e.target.closest('[data-act="aiDup"]')) { if (S.ai) { S.ai.all = !S.ai.all; S.ai.open.clear(); renderGrid(); } return; }
      if (e.target.closest('[data-act="aiBack"]')) { backToAi(); return; }
      const pa = e.target.closest('[data-pact]');
      if (pa) { packAct(pa.dataset.pact); return; }
      const sc = e.target.closest('[data-act="aiScope"]');
      if (sc) { if ($('#pop').classList.contains('on')) closePop(); else openAiScope(sc); return; }
      // a character's own folders – the AI search's don't count for it
      const cs = e.target.closest('[data-act="chScope"]');
      if (cs) { if ($('#pop').classList.contains('on')) closePop(); else charScopePick(cs, S.view.refs || (S.ai && S.ai.char && S.ai.char.id)); return; }
      const sp = e.target.closest('span[data-rel]');
      if (sp) setView({ kind: 'folder', rootPath: sp.dataset.root, rel: sp.dataset.rel });
    });
    $('#empty').addEventListener('click', e => { const b = e.target.closest('[data-pact]'); if (b) packAct(b.dataset.pact); });
    $('#empty').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) runAct(b.dataset.act); });
    const pk = $('#packs');
    pk.addEventListener('click', e => { const c = e.target.closest('.pkc'); S.pkSel = c ? c.dataset.pk : null; pk.querySelectorAll('.pkc').forEach(x => x.classList.toggle('sel', x.dataset.pk === S.pkSel)); });
    pk.addEventListener('dblclick', e => { const c = e.target.closest('.pkc'); if (c) openPack(c.dataset.pk); });
    const chEl = $('#chars');
    chEl.addEventListener('click', e => {
      // a group line folds its characters away (remembered)
      const g = e.target.closest('.chg');
      if (g) { const sh = new Set(L.settings.charShut || []), k = g.dataset.chg; if (sh.has(k)) sh.delete(k); else sh.add(k); L.settings.charShut = Array.from(sh); L.saveSettings(); renderPacks(); return; }
      const c = e.target.closest('.chc'); if (c) charOpen(c.dataset.ch);
    });
    chEl.addEventListener('contextmenu', e => {
      const c = e.target.closest('.chc'), g = c ? null : e.target.closest('.chg');
      if (!c && !g) return;
      e.preventDefault(); e.stopPropagation();
      if (c) charMenu(e, c.dataset.ch); else charSeriesMenu(e, g.dataset.chg);
    });
    $('#chbar').addEventListener('click', e => {
      const b = e.target.closest('[data-ep]');
      if (!b) return;
      const x = charEps()[+b.dataset.ep];
      const i = x ? S.list.findIndex(a => a.key === x.first) : -1;
      if (i >= 0) { const wrap = $('#gridwrap'); wrap.scrollTop = $('#grid').offsetTop + Math.floor(i / G.vc) * G.rowH - topH() - 4; renderRange(false); }
    });
    grid.addEventListener('pointerdown', onPointerDown);
    grid.addEventListener('mousemove', onGridMove);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', cancelDrag);
    window.addEventListener('blur', () => { if (S.pd && !S.pd.active) S.pd = null; });
    document.addEventListener('click', e => { if (S.swallowClick) { S.swallowClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
    grid.addEventListener('dragstart', e => e.preventDefault()); // no browser drag (it shows the 🚫 cursor over AE)

    // cards are painted when the virtual grid renders them

    document.addEventListener('dragover', onDocDragOver);
    document.addEventListener('dragleave', e => { if (!e.relatedTarget || e.relatedTarget === document.documentElement) { hideDZ(); hiTree(null); } });
    document.addEventListener('drop', onDocDrop);

    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) closeMenu(); });
    window.addEventListener('blur', closeMenu);
    document.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  }

  function applyPrefs() {
    const s = L.settings;
    document.body.classList.toggle('noside', !s.sidebarOpen);
    G.cols = Math.max(1, Math.min(12, parseInt(s.gridCols, 10) || 4));
    $('#colLbl').textContent = G.cols + (G.cols === 1 ? ' col' : ' cols');
    document.documentElement.style.setProperty('--sw', (s.sidebarWidth || 190) + 'px');
    syncSubChip();
  }

  /* ---- Look: After Effects' own panel color, highlight and font ---- */
  const THEME_VARS = ['--bg', '--bg2', '--bg3', '--card', '--line', '--line2', '--tx', '--tx2', '--mut', '--ph', '--acc', '--acc2', '--acctx',
    '--chk1', '--chk2', '--menu', '--badge', '--font', '--fs', '--warn'];
  function applyTheme() {
    const st = document.documentElement.style;
    document.body.classList.add('t-ae');
    THEME_VARS.forEach(v => st.removeProperty(v));
    const sk = CEP.skin ? CEP.skin() : null;
    const bg = (sk && sk.bg) || [35, 35, 35];
    const lum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
    const dark = lum < 140;
    const sh = d => 'rgb(' + bg.map(v => Math.max(0, Math.min(255, Math.round(v + (dark ? d : -d * 1.4))))).join(',') + ')';
    let hl = sk && sk.highlight;
    if (!hl || Math.max.apply(null, hl) - Math.min.apply(null, hl) < 50) hl = [45, 140, 235]; // AE blue if the host color is grey
    const hls = hl.join(',');
    const set = (k, v) => st.setProperty(k, v);
    set('--bg', sh(0));
    set('--bg2', sh(-4));
    set('--bg3', sh(9));
    set('--card', sh(5));
    set('--line', sh(14));
    set('--line2', sh(28));
    set('--chk1', sh(3));
    set('--chk2', sh(10));
    set('--menu', sh(6));
    set('--tx', dark ? '#d2d2d2' : '#1e1e1e');
    set('--tx2', dark ? '#bdbdbd' : '#333');
    set('--mut', dark ? '#8a8a8a' : '#666');
    set('--ph', dark ? '#5e5e5e' : '#999');
    set('--badge', dark ? 'rgba(0,0,0,.62)' : 'rgba(0,0,0,.55)');
    set('--acc', 'rgb(' + hls + ')');
    set('--acc2', 'rgba(' + hls + ',.22)');
    set('--acctx', '#fff');
    set('--warn', '#e8a33d');
    set('--font', (sk && sk.font ? '"' + sk.font.replace(/"/g, '') + '", ' : '') + '"Segoe UI", "Adobe Clean", system-ui, sans-serif');
    set('--fs', Math.max(10, Math.min(13, Math.round((sk && sk.size) || 11))) + 'px');
  }

  async function rescan() {
    if (!L.settings.roots.length) { addLibrary(); return; }
    await L.scanAll();
  }

  /* ================= Same size on every monitor =================
     On a monitor with more pixels (4K) text in a panel gets smaller than on a Full HD one. The whole panel (body) is
     scaled with a CSS transform so it's as big as there. Where mouse / window coordinates become positions inside the
     panel they are divided by UZ.z (zx). Per monitor it can be set by hand: Settings › General › Panel size. */
  const UZ = { z: 1, sig: '', m: null };
  const zx = v => v / UZ.z;
  window.tfZoom = () => UZ.z;
  function monitorInfo() {
    const dpr = window.devicePixelRatio || 1;
    let msf = NaN;
    try { const cep = window.__adobe_cep__; if (cep && cep.getMonitorScaleFactor) msf = Number(cep.getMonitorScaleFactor()); } catch (e) { /* not there */ }
    // if the panel isn't scaled with the monitor's Windows scaling by itself: count that in
    const sc = msf > dpr + 0.05 && msf < 5 ? msf : dpr;
    const sw = screen.width || 0, sh = screen.height || 0;
    return { dpr, msf, sc, sw, sh, px: Math.round(Math.max(sw, sh) * dpr), sig: Math.round(sw * dpr) + 'x' + Math.round(sh * dpr) + '@' + Math.round(sc * 100) };
  }
  // automatic: as big as on the monitor with the fewest pixels seen (there it stays 100 %) – a single monitor stays at 100 %
  function autoZoom(m) {
    if (!(m.px > 0)) return 1;
    const s = L.settings;
    let ref = s.uiRef;
    if (!ref || !(ref.px > 0) || m.px < ref.px || ref.sig === m.sig) {
      if (!ref || ref.sig !== m.sig || ref.px !== m.px || ref.eff !== m.sc) { s.uiRef = { px: m.px, eff: m.sc, sig: m.sig }; L.saveSettings(); }
      ref = s.uiRef;
    }
    let z = (m.px / ref.px) * ref.eff / m.dpr;
    if (m.sc > m.dpr) z = Math.max(z, m.sc / m.dpr);   // at least the monitor's own scaling
    z = Math.max(0.5, Math.min(3, Math.round(z * 20) / 20));
    return Math.abs(z - 1) < 0.04 ? 1 : z;
  }
  // 100 % unless a size was picked for this monitor – or “Automatic”
  function zoomFor(m) {
    const man = (L.settings.uiZoom || {})[m.sig], z = man === 'auto' ? autoZoom(m) : man > 0 ? man : 1;
    return z > 0 && isFinite(z) ? z : 1;
  }
  function sizeBody() {
    const b = document.body.style;
    document.documentElement.style.setProperty('--vh', (window.innerHeight / UZ.z / 100) + 'px');
    if (UZ.z === 1) { b.width = ''; b.height = ''; return; }
    b.width = (window.innerWidth / UZ.z) + 'px';
    b.height = (window.innerHeight / UZ.z) + 'px';
  }
  function applyZoom(force) {
    const m = monitorInfo();
    // minimized (After Effects in the taskbar): no size, and the monitor it reports is not a real one – nothing changes
    if (!force && (window.innerWidth < 40 || window.innerHeight < 40 || document.hidden || !(m.sw > 0))) return;
    /* another monitor: only when it stays so for a moment. Restoring After Effects from the taskbar reports another
       monitor for about a second – the panel jumped to that size (e.g. 200 %) and back. */
    if (!force && UZ.sig && m.sig !== UZ.sig) {
      if (UZ.wait !== m.sig) { UZ.wait = m.sig; clearTimeout(UZ.waitT); UZ.waitT = setTimeout(() => { UZ.wait = ''; const n = monitorInfo(); if (n.sig === m.sig) applyZoom(true); else sizeBody(); }, 1200); }
      sizeBody();
      return;
    }
    UZ.wait = ''; clearTimeout(UZ.waitT);
    const z = zoomFor(m);
    UZ.m = m;
    if (!force && z === UZ.z && m.sig === UZ.sig) { sizeBody(); return; }
    UZ.z = z; UZ.sig = m.sig;
    const b = document.body.style;
    document.documentElement.classList.toggle('uz', z !== 1);
    b.transformOrigin = '0 0';
    b.transform = z === 1 ? '' : 'scale(' + z + ')';
    sizeBody();
  }
  // the header in the width it has: tools with their names → only icons → one "Tools" menu → the shortest labels
  function fitTop() {
    const top = $('#top');
    if (!top) return;
    const steps = ['ti', 'tm', 'tx'];
    top.classList.remove.apply(top.classList, steps);
    for (const c of steps) { if (top.scrollWidth <= top.clientWidth + 1) break; top.classList.add(c); }
  }
  function initZoom() {
    applyZoom(true);
    window.addEventListener('resize', () => applyZoom());
    // moved to another monitor: no event for that – look every 1.5 s (cheap)
    setInterval(() => { const m = monitorInfo(); if (!UZ.m || m.sig !== UZ.m.sig || m.dpr !== UZ.m.dpr) applyZoom(); }, 1500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) applyZoom(); });
  }

  /* ================= Rendering ================= */
  function onScan() {
    if (S.view.kind === 'folder' && !findNode(S.view.rootPath, S.view.rel)) S.view = { kind: 'all' };
    S.sel.forEach(k => { if (!L.get(k)) S.sel.delete(k); });
    /* A change somewhere else in the library (the watcher read one folder): the folder list is drawn again (its
       numbers), the clips only when what is on screen is no longer what the library holds. Clips that didn't change
       are the same objects after such a scan, so comparing the two lists is all it takes. */
    // the library as shown (the last scan when the panel opened) is what is there: nothing to draw again
    if (L.lastScan && L.lastScan.same && !L.lastScan.moved) { status(); return; }
    if (L.lastScan && L.lastScan.partial) {
      const now = viewAssets();
      if (now.length === S.list.length && now.every((a, i) => a === S.list[i])) { renderTree(); if (S.view.kind === 'packs') renderPacks(); status(); return; }
    }
    render(true);
  }

  function render(keepScroll) { renderTree(); renderGrid(keepScroll); status(); }

  /* ---- "Show in its folder": from AI/search results, favorites … jump to the asset in its folder, so the
     scenes around it (e.g. the rest of the episode) are visible. "← AI results" in the breadcrumb goes back. ---- */
  function revealAsset(a) {
    if (!a) return;
    const wrap = $('#gridwrap');
    if (S.ai) S.aiBack = { ai: S.ai, q: $('#q').value, view: S.view, type: S.type, top: wrap.scrollTop, key: a.key };
    S.ai = null;
    if (S.aiMode) { S.aiMode = false; document.body.classList.remove('ai-mode'); $('#q').placeholder = 'Search'; renderAiButton(); }
    $('#q').value = ''; S.q = ''; $('.search').classList.remove('has');
    S.fsel = new Set();
    if (L.isHidden(a)) S.showHidden = true;
    setView({ kind: 'folder', rootPath: aRoot(a), rel: aRel(a) });
    let i = S.list.findIndex(x => x.key === a.key);
    if (i < 0 && S.type !== 'all') {
      S.type = 'all';
      $$('#chips button[data-t]').forEach(x => x.classList.toggle('on', x.dataset.t === 'all'));
      renderGrid();
      i = S.list.findIndex(x => x.key === a.key);
    }
    if (i < 0) { toast('Not in this folder view (Subfolders switch?)', true); return; }
    S.sel.clear(); S.sel.add(a.key); S.anchor = a.key;
    // the scene in the middle of the panel, its neighbours around it
    wrap.scrollTop = Math.max(0, $('#grid').offsetTop + Math.floor(i / G.vc) * G.rowH - (wrap.clientHeight - G.cardH) / 2);
    renderRange(true);
    paintSel();
    status();
    const c = S.cards.get(a.key);
    if (c) { c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1400); }
  }
  function backToAi() {
    const b = S.aiBack;
    if (!b) return;
    S.aiBack = null;
    S.view = b.view;
    S.type = b.type;
    $$('#chips button[data-t]').forEach(x => x.classList.toggle('on', x.dataset.t === b.type));
    S.ai = b.ai;
    S.aiMode = true;
    document.body.classList.add('ai-mode');
    $('#q').placeholder = 'Describe a scene … ↵';
    $('#q').value = b.q;
    $('.search').classList.toggle('has', !!b.q);
    renderAiButton();
    renderTree();
    renderGrid();
    $('#gridwrap').scrollTop = b.top;
    renderRange(true);
    S.sel.clear(); S.sel.add(b.key); S.anchor = b.key; paintSel(); status();
  }

  // the header's tool buttons: the open tool – or Scene packs while they are shown
  function markTools(tab) {
    const t = tab || (!(window.TFTools && window.TFTools.isOpen()) && S.view && S.view.kind === 'packs' ? 'packs' : '');
    $$('#toolBar [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  }
  const closeTools = () => { if (window.TFTools && window.TFTools.isOpen()) window.TFTools.close(); };
  function setView(v) {
    closeTools();
    qlClose();
    S.activeChar = null;
    // the scenes of a character belong to the Characters view – going elsewhere leaves them
    if (S.ai && S.ai.char) S.ai = null;
    blog('view: ' + blogView(v));
    S.view = v;
    L.settings.lastView = v;
    L.saveSettings();
    S.sel.clear();
    S.anchor = null;
    if (v.kind === 'folder') expandTo(v.rootPath, v.rel);
    syncSubChip();
    render();
    if (v.kind === 'dups' && !DUP.groups && !DUP.busy) findDups();
    markTools(null);
    $('#gridwrap').scrollTop = 0;
  }

  function findNode(rootPath, rel) {
    const r = L.roots.find(x => x.path === rootPath);
    if (!r || !r.tree) return null;
    if (!rel) return r.tree;
    let n = r.tree;
    for (const part of rel.split('/')) {
      n = n.children.find(c => c.name === part);
      if (!n) return null;
    }
    return n;
  }
  const ekey = (root, rel) => root + '|' + rel;
  function isOpen(root, rel) { const v = L.settings.expanded[ekey(root, rel)]; return rel === '' ? v !== false : !!v; }
  function toggleExpand(root, rel) {
    L.settings.expanded[ekey(root, rel)] = !isOpen(root, rel);
    L.saveSettings();
    renderTree();
  }
  function expandTo(root, rel) {
    // open every folder above it – as the left bar shows them (folders can sit inside others there)
    const chain = vChain(root, rel);
    chain.slice(0, -1).forEach(x => { L.settings.expanded[ekey(x.root, x.rel)] = true; });
    L.settings.expanded[ekey(chain[0].root, '')] = true;
    // inside one of My folders: open those too
    const id = vfOfFolder(root, rel);
    if (id) vfChain(id).forEach(c => { c.open = true; });
  }

  /* ---- The left bar shows the After Effects structure: a folder dragged onto another one sits inside it here
     and in AE – on disk nothing moves. Computed from the AE structure (⚙ › After Effects). ---- */
  const VT = { t: null, roots: null, nodes: new Map(), moved: new Map(), into: new Map() };
  function vtree() {
    const t = L.settings.importMode === 'custom' ? aeTree() : null;
    if (VT.t === t && VT.roots === L.roots && VT.nodes.size) return VT;
    VT.t = t; VT.roots = L.roots;
    VT.nodes = new Map(); VT.moved = new Map(); VT.into = new Map(); VT.dparent = new Map();
    eachFolder((r, n, parentRel) => {
      const k = fk(r.path, n.rel);
      VT.nodes.set(k, { root: r.path, n });
      VT.dparent.set(k, parentRel === null ? null : fk(r.path, parentRel));
    });
    if (!t || !t.nodes.length) return VT;
    let ix = IXC.get(t);
    if (!ix) { ix = treeIndex(t); IXC.set(t, ix); }
    const own = new Map(); // AE folder id -> the library folder it belongs to
    VT.nodes.forEach((x, k) => { const nd = ix.bySrc.get(fkey(x.root, x.n.rel)); if (nd && !own.has(nd.id)) own.set(nd.id, k); });
    VT.nodes.forEach((x, k) => {
      const nd = ix.bySrc.get(fkey(x.root, x.n.rel));
      if (!nd || !nd.parent) return;
      const pk = VT.dparent.get(k);
      const pnd = pk ? ix.bySrc.get(fkey(VT.nodes.get(pk).root, VT.nodes.get(pk).n.rel)) : null;
      if (pk && !pnd) return;            // the folder above has no AE folder of its own
      if (pnd && pnd.id === nd.parent) return;
      const tk = own.get(nd.parent);
      if (!tk || tk === k) return;       // inside a folder that only exists in AE: stays where it is here
      VT.moved.set(k, tk);
    });
    // never inside itself
    VT.moved.forEach((tk, k) => {
      const seen = new Set([k]);
      for (let x = tk; x; x = VT.moved.get(x) || VT.dparent.get(x)) { if (seen.has(x)) { VT.moved.delete(k); return; } seen.add(x); }
    });
    VT.moved.forEach((tk, k) => { if (!VT.into.has(tk)) VT.into.set(tk, []); VT.into.get(tk).push(k); });
    return VT;
  }
  const vParent = k => { if (vfPlaced().has(k)) return null; const v = vtree(); return v.moved.get(k) || v.dparent.get(k) || null; };
  // folders shown inside k: its own subfolders (minus those moved elsewhere) + those moved into it
  function vChildren(k) {
    const v = vtree(), x = v.nodes.get(k);
    if (!x) return [];
    const pl = vfPlaced();
    const out = x.n.children.map(c => fk(x.root, c.rel)).filter(ck => !v.moved.has(ck) && !pl.has(ck)).concat((v.into.get(k) || []).filter(ck => !pl.has(ck)));
    const lbl = ck => { const y = v.nodes.get(ck); return folderLabel(y.root, y.n.rel, y.n.name); };
    // an order set by dragging comes first (folders that came later: after them, A–Z)
    const ord = (L.settings.folderOrder || {})[k], pos = Array.isArray(ord) ? new Map(ord.map((x, i) => [x, i])) : null;
    return out.sort((a, b) => {
      if (pos) { const ia = pos.has(a) ? pos.get(a) : 1e9, ib = pos.has(b) ? pos.get(b) : 1e9; if (ia !== ib) return ia - ib; }
      return lbl(a).localeCompare(lbl(b), undefined, { numeric: true, sensitivity: 'base' });
    });
  }
  // the library folders in the order the left bar shows them (dragged into an order, else as added)
  function rootsInOrder() {
    const ord = (L.settings.folderOrder || {})[''];
    if (!Array.isArray(ord) || !ord.length) return L.roots;
    const pos = new Map(ord.map((x, i) => [x, i]));
    return L.roots.map((r, i) => [r, i]).sort((a, b) => ((pos.has(a[0].path) ? pos.get(a[0].path) : 1e9) - (pos.has(b[0].path) ? pos.get(b[0].path) : 1e9)) || a[1] - b[1]).map(x => x[0]);
  }
  // where a library folder is shown: 'top', 'c:<id>' (in one of My folders) or 'f:<key>' (in another library folder)
  function parOf(k) {
    const c = vfPlaced().get(k);
    if (c) return 'c:' + c;
    const p = vParent(k);
    return p ? 'f:' + p : 'top';
  }
  // clips per library folder, counted where they are shown (dragged into another folder: there)
  const FC = { a: null, v: -1, h: -1, sh: false, m: null };
  function folderCounts() {
    if (FC.a === L.assets && FC.v === L.placedV && FC.h === L.hiddenV && FC.sh === S.showHidden) return FC.m;
    const m = new Map();
    for (const a of L.assets) { if (!shown(a)) continue; const k = fk(aRoot(a), aRel(a)); m.set(k, (m.get(k) || 0) + 1); }
    FC.a = L.assets; FC.v = L.placedV; FC.h = L.hiddenV; FC.sh = S.showHidden; FC.m = m;
    return m;
  }
  function vTotal(k, memo) {
    if (memo.has(k)) return memo.get(k);
    const x = vtree().nodes.get(k);
    let t = x ? folderCounts().get(k) || 0 : 0;
    for (const c of vChildren(k)) t += vTotal(c, memo);
    memo.set(k, t);
    return t;
  }
  // every folder shown in k (k included)
  function vDescendants(k, out) {
    out = out || new Set();
    if (out.has(k)) return out;
    out.add(k);
    vChildren(k).forEach(c => vDescendants(c, out));
    return out;
  }
  // the folders above (root, rel) as the left bar shows them, top first, itself last
  function vChain(root, rel) {
    const out = [];
    const seen = new Set();
    for (let k = fk(root, rel); k && !seen.has(k); k = vParent(k)) { seen.add(k); out.unshift(fkSplit(k)); }
    return out.length ? out : [{ root, rel }];
  }

  function renderTree() {
    const T = $('#tree');
    const v = S.view;
    let h = '';
    const special = (kind, label, ic, n) =>
      '<div class="tn' + (v.kind === kind ? ' on' : '') + '" data-v="' + kind + '" style="padding-left:8px"><span class="tw"></span><span class="ic">' + ic + '</span><span class="nm">' + label + '</span><span class="ct" data-ct="' + kind + '">' + n + '</span></div>';
    h += special('all', 'All', '◆', S.showHidden ? L.assets.length : L.assets.length - L.hiddenCount());
    h += special('fav', 'Favorites', '★', countKeys(L.settings.favorites));
    h += special('recent', 'Recently used', '↺', countKeys(L.settings.recent));
    // duplicates and hidden clips: one place to clean up (switch between them above the clips)
    h += '<div class="tn' + (v.kind === 'dups' || v.kind === 'hidden' ? ' on' : '') + '" data-v="clean" style="padding-left:8px"' + TIP('Duplicates and hidden clips – keep, hide, show again or delete them, clip by clip') + '><span class="tw"></span><span class="ic">⧉</span><span class="nm">Duplicates & hidden</span><span class="ct">' + (L.hiddenCount() || '') + '</span></div>';
    if (chars().length || L.settings.aiEnabled !== false) h += special('chars', 'Characters', '☺', chars().length || '');
    // the two add rows stay up here – what they make is listed below with the other folders
    h += '<div class="tn add" data-act="newVf" style="padding-left:8px"' + TIP('A folder that exists only in Library – nothing is created on disk. Drag clips or library folders into it.') + '><span class="tw"></span><span class="ic">+</span><span class="nm">New folder (only in Library)</span></div>';
    h += '<div class="tn add" data-act="addLib" style="padding-left:8px"><span class="tw"></span><span class="ic">+</span><span class="nm">Add library folder</span></div>';
    h += '<div class="sep"></div>';
    const memo = new Map(), vt = vtree(), pl = vfPlaced();
    // My folders (only in Library) stand with the library folders – library folders can go inside them
    vfKids(null).forEach(c => { h += vfHtml(c, 0, memo); });
    rootsInOrder().forEach(r => {
      if (r.error) {
        h += '<div class="tn root err" data-root="' + esc(r.path) + '" data-rel="" data-broken="1" title="' + esc(r.error) + '" style="padding-left:8px"><span class="tw"></span><span class="ic">!</span><span class="nm">' + esc(r.name) + ' (not reachable)</span></div>';
      } else if (!vt.moved.has(fk(r.path, '')) && !pl.has(fk(r.path, ''))) h += nodeHtml(r.path, r.tree, 0, memo);
    });
    T.innerHTML = h;
  }
  /* Folder settings are inherited setting by setting: what a folder doesn't set itself comes from the nearest folder
     above that sets it, else from the general settings. Nothing is written into the subfolders – they only use it. */
  const CFG_KEYS = [['blendMode', 'Blend mode'], ['fit', 'Scale'], ['label', 'Color'], ['sequences', 'Image sequences'], ['fps', 'Sequence fps'],
    ['fill', 'Layer length'], ['fx', 'Effect'], ['loop', 'Repeat'], ['opacity', 'Opacity'], ['alpha', 'Alpha'], ['exrLayers', 'EXR preview layer']];
  const cfgSet = (o, k) => !!o && o[k] !== undefined && o[k] !== '' && o[k] !== null && !(k === 'label' && !o[k]) && !(k === 'loop' && !(parseInt(o[k], 10) > 1));
  const cfgName = k => (CFG_KEYS.find(x => x[0] === k) || [k, k])[1];
  // -> { own: [keys], from: [{ rel, name, keys }] } – from: the folders above, nearest first
  function cfgSources(root, rel) {
    const chain = [];
    for (let r = rel; ; r = r.indexOf('/') >= 0 ? r.slice(0, r.lastIndexOf('/')) : '') {
      const n = findNode(root, r);
      if (n) chain.push(n);
      if (r === '') break;
    }
    const own = [], from = [];
    for (const [k] of CFG_KEYS) {
      const i = chain.findIndex(n => cfgSet(n.own, k));
      if (i === 0) own.push(k);
      else if (i > 0) {
        let e = from.find(x => x.rel === chain[i].rel);
        if (!e) { e = { rel: chain[i].rel, name: folderLabel(root, chain[i].rel, diskName(root, chain[i].rel)), keys: [] }; from.push(e); }
        e.keys.push(k);
      }
    }
    return { own, from };
  }
  // does any folder of this library folder have settings of its own (else no folder needs a look)
  function cfgAny(root) {
    const r = L.roots.find(x => x.path === root);
    if (!r || !r.tree) return false;
    if (r._cfgAny === undefined) { let any = false; (function walk(n) { if (any) return; if (n.own && CFG_KEYS.some(k => cfgSet(n.own, k[0]))) any = true; else n.children.forEach(walk); })(r.tree); r._cfgAny = any; }
    return r._cfgAny;
  }
  // the little ⚙ in the folder list: own settings (blue) or the ones of a folder above (grey) – a click opens them
  function cfgBadge(root, rel) {
    if (!cfgAny(root)) return '';
    const src = cfgSources(root, rel);
    if (!src.own.length && !src.from.length) return '';
    const lines = [];
    if (src.own.length) lines.push('Own folder settings: ' + src.own.map(cfgName).join(', '));
    src.from.forEach(f => lines.push('From “' + f.name + '”: ' + f.keys.map(cfgName).join(', ')));
    lines.push('Everything else: the general settings');
    lines.push(src.own.length ? 'Click: open the settings of this folder' : 'Click: open the settings of “' + src.from[0].name + '”');
    return '<span class="cfgb' + (src.own.length ? ' own' : '') + '" data-cfg="' + esc(src.own.length ? rel : src.from[0].rel) + '"' + TIP(lines.join('\n')) + '>' + (src.own.length ? '⚙' : '↰⚙') + '</span>';
  }
  function nodeHtml(root, n, depth, memo) {
    // a folder with nothing but one folder in it (Suzume › scenes): one row – it stands for the inner one
    const top = n, chain = [];
    if (L.settings.tidyNames !== false && n.rel !== '') {
      for (let g = 0; g < 6; g++) {
        const k0 = fk(root, n.rel), ks = vChildren(k0);
        if (ks.length !== 1 || (folderCounts().get(k0) || 0) > 0) break;
        const x = vtree().nodes.get(ks[0]);
        if (!x || x.root !== root) break;
        chain.push(folderLabel(root, n.rel, n.name));
        n = x.n;
      }
    }
    const lbl = chain.concat(folderLabel(root, n.rel, n.name)).join(' › ');
    const k = fk(root, n.rel), kids = vChildren(k), moved = vtree().moved.has(k) || (top !== n && vtree().moved.has(fk(root, top.rel)));
    const open = isOpen(root, n.rel);
    const on = S.view.kind === 'folder' && S.view.rootPath === root && (S.view.rel === n.rel || (top !== n && S.view.rel === top.rel));
    const col = n.cfg && n.cfg.label ? '<span class="dot" style="background:' + esc(labelColor(n.cfg.label)) + '"' + TIP(labelName(n.cfg.label) + ' – AE label ' + n.cfg.label) + '></span>' : '';
    const tip = [];
    if (n.cfg && n.cfg.blendMode) tip.push('Blend: ' + n.cfg.blendMode);
    if (n.cfg && n.cfg.fit && n.cfg.fit !== 'none') tip.push('Fit: ' + n.cfg.fit);
    const fs = S.fsel.size > 1 && S.fsel.has(fk(root, n.rel));
    let h = '<div class="tn' + (n.rel === '' ? ' root' : '') + (on ? ' on' : '') + (fs ? ' fsel' : '') + '" data-root="' + esc(root) + '" data-rel="' + esc(n.rel) + '"' + (top !== n ? ' data-top="' + esc(top.rel) + '"' : '') + ' style="padding-left:' + (8 + depth * 12) + 'px"' + (tip.length ? ' title="' + esc(tip.join(' · ')) + '"' : '') + '>' +
      '<span class="tw' + (open ? ' open' : '') + '">' + (kids.length ? '▶' : '') + '</span>' +
      '<span class="ic">' + (n.rel === '' ? '▣' : '▤') + '</span>' + col +
      '<span class="nm"' + (lbl !== n.name || moved ? ' data-tip="On disk: ' + esc(diskPath(root, n.rel)) + '"' : '') + '>' + esc(lbl) + '</span>' + cfgBadge(root, n.rel) + '<span class="ct">' + vTotal(k, memo) + '</span></div>';
    if (open) for (const ck of kids) { const x = vtree().nodes.get(ck); h += nodeHtml(x.root, x.n, depth + 1, memo); }
    return h;
  }
  /* ---- My folders (stored as the collections): folders only in the panel, with subfolders and own settings ---- */
  const vfs = () => L.settings.collections;
  const vfGet = id => vfs().find(c => c.id === id);
  const vfKids = id => vfs().filter(c => (c.parent || null) === (id || null) && (c.parent ? !!vfGet(c.parent) : true))
    .concat(id ? [] : vfs().filter(c => c.parent && !vfGet(c.parent)));   // a parent that is gone: top level
  function vfDesc(id) { const out = []; const walk = i => vfKids(i).forEach(c => { if (out.indexOf(c) < 0) { out.push(c); walk(c.id); } }); walk(id); return out; }
  // library folders put into one of My folders: folder key -> its id (a folder is in one at most)
  function vfPlaced() {
    const m = new Map(), nodes = vtree().nodes;
    vfs().forEach(c => (c.folders || []).forEach(k => { if (!m.has(k) && nodes.has(k)) m.set(k, c.id); }));
    return m;
  }
  const vfFolders = c => { const nodes = vtree().nodes, pl = vfPlaced(); return (c.folders || []).filter(k => nodes.has(k) && pl.get(k) === c.id); };
  // its clips, those of its subfolders and of the library folders inside
  function vfKeys(id) {
    const c = vfGet(id);
    if (!c) return [];
    const seen = new Set(), fset = new Set();
    [c].concat(vfDesc(id)).forEach(x => {
      (x.keys || []).forEach(k => seen.add(k));
      vfFolders(x).forEach(k => vDescendants(k).forEach(d => fset.add(d)));
    });
    if (fset.size) L.assets.forEach(a => { if (fset.has(fk(aRoot(a), aRel(a)))) seen.add(a.key); });
    return Array.from(seen);
  }
  // put library folders into one of My folders (only in Library – on disk and in AE nothing changes)
  function vfPlace(id, list) {
    const c = vfGet(id);
    if (!c) return;
    const keys = list.map(x => fk(x.root, x.rel));
    vfs().forEach(o => { if (o.folders) o.folders = o.folders.filter(k => keys.indexOf(k) < 0); });
    c.folders = (c.folders || []).concat(keys);
    c.open = true;
    L.saveSettings();
    renderTree();
    const one = list[0];
    toast((list.length > 1 ? list.length + ' folders' : '“' + folderLabel(one.root, one.rel, diskName(one.root, one.rel)) + '”') + ' → ' + vfChain(id).map(x => x.name).join(' › ') + ' (only in Library)');
  }
  // back to their own place in the left bar
  function vfUnplace(keys) {
    let n = 0;
    vfs().forEach(o => { if (o.folders) { const b = o.folders.length; o.folders = o.folders.filter(k => keys.indexOf(k) < 0); n += b - o.folders.length; if (!o.folders.length) delete o.folders; } });
    if (n) { L.saveSettings(); renderTree(); }
    return n;
  }
  // the one of My folders a library folder is shown in (directly or through the folders above it)
  function vfOfFolder(root, rel) {
    const pl = vfPlaced();
    for (const x of vChain(root, rel)) { const id = pl.get(fk(x.root, x.rel)); if (id) return id; }
    return null;
  }
  function vfChain(id) { const out = []; for (let c = vfGet(id), g = 0; c && g < 50; c = c.parent ? vfGet(c.parent) : null, g++) out.unshift(c); return out; }
  // blend, scale, color: own settings, else the parent's
  function vfCfg(id) {
    const out = {};
    vfChain(id).forEach(c => { const g = c.cfg || {}; Object.keys(g).forEach(k => { if (g[k]) out[k] = g[k]; }); });
    return out;
  }
  function vfHtml(c, depth, memo) {
    const kids = vfKids(c.id), folders = vfFolders(c), on = S.view.kind === 'coll' && S.view.id === c.id, g = c.cfg || {};
    const tip = ['Only in Library – no folder on disk. Drag clips or library folders into it'];
    if (g.blendMode) tip.push('Blend: ' + g.blendMode);
    if (g.fit && g.fit !== 'none') tip.push('Fit: ' + g.fit);
    const dot = g.label ? '<span class="dot" style="background:' + esc(labelColor(g.label)) + '"></span>' : '';
    let h = '<div class="tn coll vf' + (on ? ' on' : '') + '" data-coll="' + esc(c.id) + '" style="padding-left:' + (8 + depth * 12) + 'px"' + TIP(tip.join(' · ')) + '>' +
      '<span class="tw' + (c.open ? ' open' : '') + '">' + (kids.length || folders.length ? '▶' : '') + '</span><span class="ic">▦</span>' + dot +
      '<span class="nm">' + esc(c.name) + '</span><span class="ct" data-ct="c:' + esc(c.id) + '">' + countKeys(vfKeys(c.id)) + '</span></div>';
    if (c.open) {
      kids.forEach(k => { h += vfHtml(k, depth + 1, memo); });
      folders.forEach(k => { const x = vtree().nodes.get(k); if (x) h += nodeHtml(x.root, x.n, depth + 1, memo || new Map()); });
    }
    return h;
  }
  function diskPath(root, rel) {
    const r = L.roots.find(x => x.path === root);
    return (r ? r.name : root) + (rel ? ' / ' + rel.split('/').join(' / ') : '');
  }
  function countKeys(keys) { let n = 0; for (const k of keys) { const a = L.get(k); if (a && shown(a)) n++; } return n; }
  function renderTreeCounts() {
    const f = $('[data-ct="fav"]'), r = $('[data-ct="recent"]');
    if (f) f.textContent = countKeys(L.settings.favorites);
    if (r) r.textContent = countKeys(L.settings.recent);
    L.settings.collections.forEach(c => { const e = $('[data-ct="c:' + c.id + '"]'); if (e) e.textContent = countKeys(vfKeys(c.id)); });
  }

  // AE names of the folders an asset is in (only those that differ from the disk names)
  function aliasPath(a) {
    const out = [];
    let rel = aRel(a);
    for (;;) {
      const nm = rel ? rel.split('/').pop() : '';
      const r = rel ? null : L.roots.find(x => x.path === aRoot(a));
      const lb = folderLabel(aRoot(a), rel, rel ? nm : (r ? r.name : ''));
      if (lb !== (rel ? nm : (r ? r.name : ''))) out.push(lb);
      if (!rel) break;
      rel = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '';
    }
    return out.join(' ');
  }
  // what the grid shows: hidden clips only while "show hidden" is on (S.nHidden counts them for the status bar)
  function viewAssets() {
    const all = viewAll();
    let n = 0, twice = 0, ex = null;
    const out = [], seen = new Set();
    for (const a of all) {
      // a clip that comes twice (AI results from two indexes of the same file …) would share one card – the grid
      // then loses a slot and every card after it jumps one place while scrolling: each clip once
      if (seen.has(a.key)) { twice++; ex = ex || a; continue; }
      seen.add(a.key);
      // the overview of hidden clips and the duplicates show hidden clips too
      if (L.isHidden(a) && S.view.kind !== 'hidden' && S.view.kind !== 'dups') { n++; if (S.showHidden) out.push(a); } else out.push(a);
    }
    if (twice) blog('list: ' + twice + ' clip(s) came twice and are shown once – e.g. ' + ex.path);
    S.nHidden = n;
    return sizeGroups(out);
  }
  /* The same clip in several sizes (leak_01_1080p.mov, leak_01_4K.mov) shows as one card – the biggest, its badge
     names the sizes. Added to a comp it is the size that fits that comp (host.jsx: _tfPickVar). A click on the badge
     shows them all as their own clips. S.vars: key -> the clips of its group (the biggest first) */
  const sizeName = a => { const m = L.meta(a) || {}; return m.h > 0 ? Core.sizeLabel(Math.max(m.h, Math.round(m.w * 9 / 16))) : '?'; };
  function sizeGroups(list) {
    S.vars = new Map();
    if (L.settings.sizeGroups === false || S.view.kind === 'dups' || S.view.kind === 'hidden' || list.length < 2) return list;
    const gs = Core.sizeVariants(list, a => L.meta(a));
    if (!gs.length) return list;
    const drop = new Set();
    gs.forEach(g => {
      S.vars.set(g[0].key, g);
      const open = S.varOpen.has(g[0].key);
      g.slice(1).forEach(a => { if (open) S.vars.set(a.key, g); else drop.add(a.key); });
    });
    if (!drop.size) return list;
    // a clip that is not shown is not selected either
    drop.forEach(k => { if (S.sel.delete(k) && S.anchor === k) S.anchor = null; });
    return list.filter(a => !drop.has(a.key));
  }
  // the sizes of a card that stands for several, for After Effects to pick from
  function sizesFor(a) {
    const g = S.vars && S.vars.get(a.key);
    if (!g || g[0] !== a || S.varOpen.has(a.key)) return null;
    return g.map(x => { const m = L.meta(x) || {}; return { path: x.path, name: x.name, w: m.w || 0, h: m.h || 0 }; });
  }
  const shown = a => S.showHidden || !L.isHidden(a);
  function viewAll() {
    const v = S.view;
    let base;
    if (S.ai) {
      // AI results: the folders were picked in "in: …" – only the type chips filter here
      const byType = a => S.type === 'all' || (S.type === 'other' ? (a.type === 'project' || a.type === 'preset') : a.type === S.type);
      const fp0 = filterPred();
      const keys = [];
      S.ai.order.forEach(k => { keys.push(k); const d = S.ai.dups && S.ai.dups.get(k); if (d && (S.ai.all || S.ai.open.has(k))) keys.push.apply(keys, d); });
      if (S.ai.char) return charList(keys).filter(a => byType(a) && (!fp0 || fp0(a)));
      return keys.map(k => L.get(k)).filter(a => a && byType(a) && (!fp0 || fp0(a)));
    }
    if (v.kind === 'fav') base = L.settings.favorites.map(k => L.get(k)).filter(Boolean);
    else if (v.kind === 'coll') base = vfKeys(v.id).map(k => L.get(k)).filter(Boolean);
    else if (v.kind === 'chars' && v.refs) { const c = chars().find(x => x.id === v.refs); base = c ? c.refs.map(k => L.get(k)).filter(Boolean) : []; }
    else if (v.kind === 'packs' || v.kind === 'chars') return [];
    else if (v.kind === 'pack') base = packGet(v.id) ? packClips(packGet(v.id)) : [];
    else if (v.kind === 'recent') base = L.settings.recent.map(k => L.get(k)).filter(Boolean);
    else if (v.kind === 'hidden') base = L.assets.filter(a => L.isHidden(a));
    else if (v.kind === 'dups') {
      // an open group: all its copies, the ones that are kept first · else one card per group (a stack)
      const g = v.g ? dupGroupOf(v.g) : null;
      let keys;
      if (g) { const kept = dupKept(g); keys = kept.concat(g.filter(k => kept.indexOf(k) < 0)); }
      else keys = (DUP.groups || []).map(x => dupKept(x)[0]);
      return keys.map(k => L.get(k)).filter(a => a && (S.type === 'all' || a.type === S.type));
    }
    else if (v.kind === 'folder') {
      const rec = subOn(v) || !!S.q;
      if (rec) {
        const ks = vDescendants(fk(v.rootPath, v.rel));
        base = L.assets.filter(a => ks.has(fk(aRoot(a), aRel(a))));
      } else base = L.assets.filter(a => aRoot(a) === v.rootPath && aRel(a) === v.rel);
    } else base = L.assets;
    if (S.type !== 'all') base = base.filter(a => S.type === 'other' ? (a.type === 'project' || a.type === 'preset') : a.type === S.type);
    if (S.q) {
      const all = norm(S.q).split(/\s+/).filter(Boolean);
      const toks = all.filter(t => t[0] !== '#' || t.length < 2), tags = all.filter(t => t[0] === '#' && t.length > 1).map(t => t.slice(1));
      base = base.filter(a => {
        const inf = L.info(a);
        const h = a._h || (a._h = norm(a.name + ' ' + aRel(a) + ' ' + a.file + ' ' + a.type + ' ' + aliasPath(a) + ' ' + inf.tags.join(' ')));
        if (!toks.every(t => h.indexOf(t) >= 0)) return false;
        return !tags.length || tags.every(t => inf.tags.some(g => norm(g).indexOf(t) === 0));
      });
    }
    const fp = filterPred();
    if (fp) base = base.filter(fp);
    return sortList(base);
  }
  /* ---- Sort (the bar under the header): folder & name (as on disk), name, length, newest, rating, size, random ---- */
  const SORTS = [['path', 'Folder & name'], ['name', 'Name'], ['dur', 'Length'], ['new', 'Newest'], ['rating', 'Rating'], ['size', 'Size'], ['random', 'Random']];
  const SORT_DESC = { new: true, rating: true, size: true };   // what comes first by default: the newest, best, biggest
  const COLL = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  function sortList(list) {
    const by = L.settings.sortBy || 'path', rev = !!L.settings.sortRev;
    if (by === 'path' && !rev) return list;
    const a = list.slice();
    if (by === 'random') {
      if (!S.rseed) S.rseed = 1 + Math.floor(Math.random() * 1e9);
      const h = x => { let v = S.rseed ^ 0x9e3779b9; for (let i = 0; i < x.length; i++) v = Math.imul(v ^ x.charCodeAt(i), 0x01000193); return v >>> 0; };
      const r = new Map(a.map(x => [x.key, h(x.key)]));
      a.sort((p, q) => r.get(p.key) - r.get(q.key));
    } else if (by !== 'path') {
      const val = by === 'name' ? null : by === 'dur' ? x => (L.meta(x) || {}).dur || (x.type === 'sequence' ? x.seq.count / 24 : 0)
        : by === 'new' ? x => x.mtime || 0 : by === 'rating' ? x => L.info(x).rating || 0 : x => x.size || 0;
      const desc = !!SORT_DESC[by];
      if (val) {
        const v = new Map(a.map(x => [x.key, val(x)]));
        a.sort((p, q) => { const d = desc ? v.get(q.key) - v.get(p.key) : v.get(p.key) - v.get(q.key); return d || COLL.compare(p.name, q.name); });
      } else a.sort((p, q) => COLL.compare(p.name, q.name) || COLL.compare(p.path, q.path));
    }
    if (rev) a.reverse();
    return a;
  }
  function renderSortBtn() {
    const b = $('#sortBtn');
    if (!b) return;
    const by = L.settings.sortBy || 'path', o = SORTS.find(x => x[0] === by) || SORTS[0];
    b.querySelector('span').textContent = o[1];
    b.querySelector('i').textContent = by === 'random' ? '⤨' : (!!SORT_DESC[by] !== !!L.settings.sortRev ? '↓' : '↑');
    b.classList.toggle('on', by !== 'path' || !!L.settings.sortRev);
  }
  function sortMenu(at) {
    const by = L.settings.sortBy || 'path';
    const set = (k, rev) => { L.settings.sortBy = k; L.settings.sortRev = rev; L.saveSettings(); renderSortBtn(); renderViewBtn(); renderGrid(); };
    showMenu(at, [{ head: 'Sort by' }].concat(SORTS.map(x => ({ label: (x[0] === by ? '✓ ' : '\u2003') + x[1], act: () => set(x[0], false) })), [
      { sep: true },
      by === 'random' ? { label: 'Shuffle again', act: () => { S.rseed = 0; renderGrid(); } } : { label: (L.settings.sortRev ? '✓ ' : '\u2003') + 'Reverse order', act: () => set(by, !L.settings.sortRev) }
    ]));
  }

  /* ---- How bright each frame of a clip is, from its hover strip (measured once, in the background, cards on
     screen first): a card whose thumbnail is black shows the clip's best frame instead, and black / empty
     clips (scene cut leftovers) can be found. ---- */
  const LUM = { q: [], set: new Set(), busy: 0, cv: null, t: 0 };
  const lumWanted = a => (a.type === 'video' || a.type === 'sequence') && !!L.stripFor(a) && !L.lumOf(a);
  function lumQueue(list, first) {
    for (const a of list) if (!LUM.set.has(a.key) && lumWanted(a)) { LUM.set.add(a.key); if (first) LUM.q.unshift(a); else LUM.q.push(a); }
    lumKick();
  }
  function lumKick() {
    if (LUM.t || !LUM.q.length) return;
    LUM.t = setTimeout(lumRun, 30);
  }
  async function lumRun() {
    LUM.t = 0;
    while (LUM.busy < 4 && LUM.q.length) {
      const a = LUM.q.shift();
      LUM.busy++;
      lumMeasure(a).then(r => {
        LUM.busy--; LUM.set.delete(a.key);
        if (r) { L.setLum(a, r); const c = S.cards.get(a.key); if (c) paintCard(c, a); }
        lumKick();
      });
    }
  }
  function lumMeasure(a) {
    const st = L.stripFor(a);
    if (!st) return Promise.resolve(null);
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        try {
          const n = st.n || 10, W = n * 8, H = 6;
          const cv = LUM.cv || (LUM.cv = document.createElement('canvas'));
          cv.width = W; cv.height = H;
          const g = cv.getContext('2d', { willReadFrequently: true });
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, W, H);
          const d = g.getImageData(0, 0, W, H).data, m = [], sd = [];
          for (let f = 0; f < n; f++) {
            let sum = 0, sq = 0, k = 0;
            for (let y = 0; y < H; y++) for (let x = f * 8; x < f * 8 + 8; x++) { const i = (y * W + x) * 4, l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; sq += l * l; k++; }
            const mu = sum / k;
            m.push(Math.round(mu)); sd.push(Math.round(Math.sqrt(Math.max(0, sq / k - mu * mu))));
          }
          res({ m, s: sd, ar: Math.round(img.naturalWidth / n / img.naturalHeight * 1000) / 1000, h: dhashes(img, n) });
        } catch (e) { res(null); }
      };
      img.onerror = () => res(null);
      img.src = Core.fileUrl(st.path) + '?v=' + st.v;
    });
  }
  /* a fingerprint of each frame (dHash: 9×8 grey, is each pixel brighter than its right neighbour) – the same picture
     at another size, quality or codec gives (nearly) the same 64 bits */
  function dhashes(img, n) {
    const W = n * 9, H = 8, cv = LUM.hcv || (LUM.hcv = document.createElement('canvas'));
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data, out = [];
    for (let f = 0; f < n; f++) {
      let hi = 0, lo = 0, bit = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < 8; x++, bit++) {
        const i = (y * W + f * 9 + x) * 4, l = d[i] * 3 + d[i + 1] * 6 + d[i + 2], r = d[i + 4] * 3 + d[i + 5] * 6 + d[i + 6];
        if (l > r) { if (bit < 32) hi |= 1 << bit; else lo |= 1 << (bit - 32); }
      }
      out.push((hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0'));
    }
    return out;
  }
  // black / white / one flat color all through (every frame of the strip)
  function blankKind(a) {
    const r = L.lumOf(a);
    if (!r) return null;
    const mx = Math.max.apply(null, r.m), mn = Math.min.apply(null, r.m), ds = Math.max.apply(null, r.s);
    if (ds > 9) return null;
    if (mx < 22) return 'black';
    if (mn > 233) return 'white';
    if (mx - mn < 6 && ds < 4) return 'flat';
    return null;
  }
  // the frame a card shows when its thumbnail is (nearly) black or flat: -1 = the thumbnail is fine
  function bestFrame(a) {
    const r = L.lumOf(a);
    if (!r || blankKind(a)) return -1;
    const n = r.m.length, t = (r.m[2] + r.m[3]) / 2, ts = (r.s[2] + r.s[3]) / 2;
    if (t >= 24 && ts >= 6) return -1;
    let best = -1, bs = 0;
    for (let i = 0; i < n; i++) { if (r.m[i] < 25 || r.m[i] > 235) continue; const sc = r.s[i] - Math.abs(i - (n - 1) / 2) * 0.4; if (sc > bs) { bs = sc; best = i; } }
    return best >= 0 && r.s[best] >= Math.max(10, ts * 2) ? best : -1;
  }

  /* ---- Virtual grid: only the visible rows exist as elements, so 7000+ clips stay smooth ---- */
  function renderGrid(keepScroll) {
    const wrap = $('#gridwrap');
    const st = keepScroll ? wrap.scrollTop : 0;
    S.list = viewAssets();
    const types = new Set(), folders = new Set();
    for (const a of S.list) { types.add(typeLabel(a)); if (folders.size < 2) folders.add(aRoot(a) + '\n' + aRel(a)); }
    S.multiF = folders.size > 1;
    $('#grid').classList.toggle('onetype', types.size <= 1);
    S.cards.forEach(c => detachMedia(c));
    S.cards.clear();
    $('#gridIn').textContent = '';
    layoutGrid();
    renderCrumb();
    renderEmpty();
    wrap.scrollTop = st;
    renderRange(true);
    renderPacks();
    status();
  }
  const isList = () => L.settings.viewMode === 'list' && S.view.kind !== 'packs' && !(S.view.kind === 'chars' && !S.ai && !S.view.refs);
  function layoutGrid() {
    const grid = $('#grid');
    const W = grid.clientWidth || 1;
    document.body.classList.toggle('listv', isList());
    if (isList()) {
      // the list: one row per clip
      G.vc = 1; G.gap = 0; G.cardW = W; G.cardH = G.listH || 24; G.rowH = G.cardH;
      document.documentElement.style.setProperty('--cols', 1);
      grid.style.height = S.list.length ? S.list.length * G.rowH + 'px' : '0px';
      return;
    }
    G.vc = G.cols;
    G.gap = parseFloat(getComputedStyle(document.body).getPropertyValue('--gap')) || 8;
    const cardW = (W - G.gap * (G.cols - 1)) / G.cols;
    G.cardW = cardW;
    if (!G.nameH) G.nameH = Math.round((parseFloat(getComputedStyle(document.body).fontSize) || 12) * 1.35 + 9);
    G.cardH = Math.round(cardW * 9 / 16 + G.nameH + 2);
    G.rowH = G.cardH + G.gap;
    document.documentElement.style.setProperty('--cols', G.cols);
    const rows = Math.ceil(S.list.length / G.cols);
    grid.style.height = rows ? Math.max(0, rows * G.rowH - G.gap) + 'px' : '0px';
  }
  function renderRange(force, fix) {
    const wrap = $('#gridwrap'), grid = $('#grid'), inn = $('#gridIn');
    const n = S.list.length;
    if (!n) { inn.textContent = ''; S.cards.clear(); G.first = G.last = -1; L.visible([]); return; }
    const y0 = wrap.scrollTop - grid.offsetTop, y1 = y0 + wrap.clientHeight;
    const rows = Math.ceil(n / G.vc);
    const first = Math.max(0, Math.floor(y0 / G.rowH) - 2);
    const last = Math.min(rows - 1, Math.ceil(y1 / G.rowH) + 2);
    if (!force && first === G.first && last === G.last) return;
    G.first = first; G.last = last;
    const keep = new Map(), fresh = [];
    const frag = document.createDocumentFragment();
    const list = isList();
    for (let i = first * G.vc, to = Math.min(n, (last + 1) * G.vc); i < to; i++) {
      const a = S.list[i];
      let c = S.cards.get(a.key);
      if (c && !!c._row !== list) c = null;
      if (!c) { c = list ? buildRow(a) : buildCard(a); fresh.push([c, a]); }
      keep.set(a.key, c);
      frag.appendChild(c);
    }
    S.cards.forEach((c, k) => { if (!keep.has(k)) detachMedia(c); });
    inn.textContent = '';
    inn.style.transform = 'translateY(' + (first * G.rowH) + 'px)';
    inn.appendChild(frag);
    S.cards = keep;
    for (const [c, a] of fresh) paintCard(c, a);
    // the cards on screen that still wait for a thumbnail are made first – what scrolled away goes back in the queue
    const waiting = [];
    for (let i = first * G.vc, to = Math.min(n, (last + 1) * G.vc); i < to; i++) { if (L.thumbState(S.list[i]) === 'pending') waiting.push(S.list[i]); }
    L.visible(waiting);
    lumQueue(S.list.slice(first * G.vc, Math.min(n, (last + 1) * G.vc)), true);
    if (P.a && fresh.some(x => x[1].key === P.a.key)) paintPlayer();
    // the real card height may differ a bit from the estimate (font): measure once, then lay out again
    // (not while the panel is hidden – everything measures 0 there – and at most twice in a row)
    const c0 = inn.firstElementChild;
    if (c0 && c0.offsetHeight > 0 && (fix || 0) < 2 && Math.abs(c0.offsetHeight - G.cardH) > 0.5) {
      if (list) G.listH = c0.offsetHeight; else G.nameH += c0.offsetHeight - G.cardH;
      layoutGrid();
      G.first = -1;
      renderRange(true, (fix || 0) + 1);
    }
  }
  function setCols(n) {
    n = Math.max(1, Math.min(12, n));
    if (isList()) { setViewMode('grid'); return; }   // − / + in the list: back to the cards
    if (n === G.cols) return;
    const wrap = $('#gridwrap');
    const topIndex = G.rowH ? Math.floor(Math.max(0, wrap.scrollTop - $('#grid').offsetTop) / G.rowH) * G.cols : 0;
    G.cols = n;
    L.settings.gridCols = n;
    L.saveSettings();
    $('#colLbl').textContent = n + (n === 1 ? ' col' : ' cols');
    layoutGrid();
    wrap.scrollTop = $('#grid').offsetTop + Math.floor(topIndex / n) * G.rowH;
    G.first = -1;
    renderRange(true);
  }
  // the height of the line above the clips (it stays at the top while scrolling, over the clips)
  function topH() { const t = $('#topbar'); return t ? Math.max(0, t.offsetHeight - 8) : 0; }
  function ensureVisible(i) {
    const wrap = $('#gridwrap');
    const y = $('#grid').offsetTop + Math.floor(i / G.vc) * G.rowH;
    if (y < wrap.scrollTop + topH()) wrap.scrollTop = y - topH() - 4;
    else if (y + G.cardH > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = y + G.cardH - wrap.clientHeight + 4;
    renderRange(false);
  }

  function typeLabel(a) { return a.type === 'sequence' ? 'SEQ' : a.ext.toUpperCase(); }
  function phLabel(a) {
    return { audio: '♪ AUDIO', project: 'AEP', preset: 'FFX', sequence: 'SEQ' }[a.type] || a.ext.toUpperCase();
  }
  function buildCard(a) {
    const c = document.createElement('div');
    const sn = selNum(a.key);
    c.className = 'card t-' + a.type + (S.sel.has(a.key) ? ' sel' : '') + (sn ? ' num' : '');
    c.dataset.k = a.key;
    c.draggable = false;
    c.innerHTML = '<div class="th"><div class="ph">' + esc(phLabel(a)) + '</div><img alt="" draggable="false"><div class="bfr"><i></i></div>' +
      '<span class="b b-type">' + esc(typeLabel(a)) + '</span><span class="b b-dur"></span>' +
      '<span class="bl"><span class="b b-alpha">α</span><span class="b b-trk"></span><span class="b b-xl"></span><span class="b b-ae">AE</span><span class="b b-rate"></span><span class="b b-var"></span><span class="b b-dup"></span><span class="b b-hid">hidden</span><span class="b b-dm"></span></span><span class="qa"></span><span class="br"><span class="b b-fav">★</span><span class="b b-num">' + (sn || '') + '</span></span>' +
      '<button class="pbtn" tabindex="-1">▶</button><div class="aprog"><i></i></div></div>' +
      '<div class="nm"><span class="nmt">' + esc(a.name) + '</span><span class="nmf"></span></div>';
    c._img = c.querySelector('img');
    c._num = c.querySelector('.b-num');
    c._img.onerror = () => { c.classList.remove('has'); c.classList.add('noth'); };
    c.addEventListener('mouseenter', () => hoverIn(c));
    c.addEventListener('mouseleave', () => hoverOut(c));
    return c;
  }
  function paintCard(c, a) {
    if (c._row) { paintRow(c, a); return; }
    const t = L.thumbFor(a);
    c.classList.remove('has', 'pending', 'noth');
    if (t) {
      const u = Core.fileUrl(t.path) + '?v=' + t.v;
      if (c._img._u !== u) { c._img._u = u; c._img.src = u; }
      c.classList.add('has');
    } else c.classList.add(L.thumbState(a) === 'pending' ? 'pending' : 'noth');
    const m = L.meta(a) || {};
    let d = '';
    if (a.type === 'sequence') d = a.seq.count + 'f';
    else if (a.type === 'video' && m.dur && m.dur < 0.5) d = Math.max(1, Math.round(m.dur * (m.fps || 24))) + 'f'; // a few frames: count them
    else if ((a.type === 'video' || a.type === 'audio') && m.dur) d = fmtDur(m.dur);
    else if (a.type === 'image' && m.w) d = m.w + '×' + m.h;
    // In/Out set: the length of the part that goes to After Effects
    const io0 = TRIMMABLE.test(a.type) ? L.info(a).io : null;
    if (io0) d = '✂ ' + fmtDur(io0[1] - io0[0]);
    c.querySelector('.b-dur').textContent = d;
    c.classList.toggle('trim', !!io0);
    c.classList.toggle('alpha', !!m.alpha);
    const tr = a.type === 'video' ? L.tracksOf(a) : null, many = !!(tr && tr.length > 1);
    c.classList.toggle('trk', many);
    if (many) c.querySelector('.b-trk').textContent = '♪' + (L.trackOf(a) + 1) + '/' + tr.length;
    // EXR: the render layer the preview shows (when the file has several)
    const xls = L.isExr(a) ? L.exrLayersOf(a) : null, xl = xls && xls.length > 1 ? L.exrLayerOf(a) : null;
    c.classList.toggle('xl', xl !== null);
    if (xl !== null) c.querySelector('.b-xl').textContent = L.exrLayerName(xl).split('.').pop();
    c.classList.toggle('fav', L.isFav(a));
    const inf = L.info(a), lc = labelColor(inf.label);
    c.classList.toggle('hid', inf.hidden);
    c.querySelector('.b-rate').textContent = inf.rating ? '★'.repeat(inf.rating) : '';
    c.classList.toggle('lab', !!lc);
    if (lc) c.style.setProperty('--lbl', lc);
    c.classList.toggle('inproj', S.inProj.has(a.key));
    c.querySelector('.nm').title = inf.tags.length ? '#' + inf.tags.join('  #') : '';
    // its folder next to the name, where clips of several folders are together (All, search, AI, favorites …)
    c.querySelector('.nmf').textContent = S.multiF ? shortFolder(a) : '';
    // a (nearly) black thumbnail: the best frame of the hover strip instead
    const bf = L.thumbFor(a) ? bestFrame(a) : -1, bx = c.querySelector('.bfr');
    c.classList.toggle('bframe', bf >= 0);
    if (bf >= 0 && bx) {
      // sized in % of the card (the column count can change without painting the card again)
      const st = L.stripFor(a), r = L.lumOf(a), n = st.n || 10, ar = r.ar || 16 / 9, wide = ar >= 16 / 9;
      Object.assign(bx.firstChild.style, { width: wide ? '100%' : 'auto', height: wide ? 'auto' : '100%', aspectRatio: String(ar),
        backgroundImage: 'url("' + Core.fileUrl(st.path) + '?v=' + st.v + '")', backgroundSize: (n * 100) + '% 100%', backgroundPosition: (n > 1 ? bf / (n - 1) * 100 : 0) + '% 0' });
    }
    c.classList.toggle('blank', !!blankKind(a));
    c.classList.toggle('snd', canSound(a));
    c.classList.toggle('aplay', !!(P.a && P.a.key === a.key));
    // Duplicates: one stack per clip (how many copies) – opened, every copy with what happens to it
    const inDups = S.view.kind === 'dups' && !S.ai && DUP.role, dk = inDups ? DUP.role.get(a.key) : null, open = inDups && !!S.view.g;
    const stack = !!dk && !open;
    c.classList.toggle('dstack', stack);
    c.classList.toggle('dkeep', !!dk && open && dk.keep);
    c.classList.toggle('ddup', !!dk && open && !dk.keep);
    if (dk) c.style.setProperty('--dg', DUP_COL[dk.g % DUP_COL.length]);
    const dm = c.querySelector('.b-dm');
    if (dm) dm.textContent = !dk ? '' : stack ? '⧉ ' + dk.n + (dk.go ? ' · ' + dk.go + ' to go' : ' · all kept') : dk.keep ? '' : dk.exact ? 'same file · goes' : 'duplicate · goes';
    if (stack) c.title = dk.n + ' copies of this clip – click to see them and choose which stay';
    // Duplicates (opened) & hidden: keep · hide / show · delete, right on the clip
    const qa = c.querySelector('.qa'), clean = !S.ai && ((S.view.kind === 'dups' && open) || S.view.kind === 'hidden'), hid = inf.hidden;
    c.classList.toggle('hasqa', clean);
    if (qa) qa.innerHTML = !clean ? '' :
      (open && dk ? (dk.keep ? '<b class="qk on" data-qa="unkeep"' + TIP(dk.nk > 1 ? 'Stays – click: let this one go too' : 'This one stays') + '>✓ Stays</b>'
        : '<b class="qk" data-qa="keep"' + TIP('Keep this one instead – the others go') + '>Keep instead</b><b data-qa="keep2"' + TIP('Keep this one too') + '>+ Keep</b>') : '') +
      (hid ? '<b data-qa="show"' + TIP('Show it again everywhere') + '>Show</b>' : '<b data-qa="hide"' + TIP('Hide it everywhere (the file stays)') + '>Hide</b>') +
      '<b class="qd" data-qa="del"' + TIP('Delete the file' + (BIN ? ' (' + BIN + ')' : '') + ' with its thumbnail') + '>Delete</b>';
    // an opened group: what tells the copies apart
    if (open && dk) { const nf = c.querySelector('.nmf'); if (nf) nf.textContent = dupFacts(a); }
    const vg = S.vars.get(a.key), vb = c.querySelector('.b-var');
    c.classList.toggle('hasvar', !!vg);
    if (vb && vg) {
      const vo = S.varOpen.has(vg[0].key);
      vb.textContent = vo ? sizeName(a) + (vg[0] === a ? ' −' : '') : vg.map(sizeName).join(' · ');
      vb.title = vo ? 'One of ' + vg.length + ' sizes of the same clip – click: show them as one again' : 'The same clip in ' + vg.length + ' sizes (' + vg.map(x => { const m = L.meta(x) || {}; return m.w + '×' + m.h; }).join(', ') + ').\nAdded to a comp it is the size that fits the comp.\nClick: show every size as its own clip · right-click: add one size';
    }
    const dl = S.ai && S.ai.dups ? S.ai.dups.get(a.key) : null, db = c.querySelector('.b-dup');
    c.classList.toggle('hasdup', !!(dl && dl.length));
    c.classList.toggle('isdup', !!(S.ai && S.ai.dups && !S.ai.order.includes(a.key) && S.ai.score.has(a.key)));
    if (db) {
      db.textContent = dl && dl.length ? (S.ai.all || S.ai.open.has(a.key) ? '⧉ −' : '⧉ +' + dl.length) : '';
      db.title = dl && dl.length ? (S.ai.all || S.ai.open.has(a.key) ? 'Hide the look-alikes again' : dl.length + ' more that look the same (e.g. the opening in other episodes) – click to show them') : '';
    }
  }
  /* ---- List view: one row per clip with its details in columns (click a column name to sort by it) ---- */
  const LCOLS = [['th', ''], ['name', 'Name', 'name'], ['folder', 'Folder', 'path'], ['dur', 'Length', 'dur'], ['res', 'Size'], ['fps', 'fps'], ['codec', 'Codec'],
    ['bytes', 'File', 'size'], ['date', 'Modified', 'new'], ['rate', 'Rating', 'rating'], ['tags', 'Tags']];
  function setViewMode(m) {
    L.settings.viewMode = m === 'list' ? 'list' : 'grid';
    L.saveSettings();
    renderViewBtn();
    renderGrid(true);
  }
  function renderViewBtn() {
    const b = $('#btnView');
    if (!b) return;
    const list = L.settings.viewMode === 'list';
    b.innerHTML = list ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>'
      : '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5.5 3.5h9M5.5 8h9M5.5 12.5h9"/><circle cx="2.4" cy="3.5" r=".9" fill="currentColor"/><circle cx="2.4" cy="8" r=".9" fill="currentColor"/><circle cx="2.4" cy="12.5" r=".9" fill="currentColor"/></svg>';
    b.title = list ? 'Cards (grid)' : 'List with details';
    const h = $('#lhead');
    if (h) {
      const by = L.settings.sortBy || 'path', arrow = !!SORT_DESC[by] !== !!L.settings.sortRev ? ' ↓' : ' ↑';
      h.innerHTML = LCOLS.map(c => '<span class="lc c-' + c[0] + (c[2] ? ' srtable' : '') + (c[2] && c[2] === by ? ' on' : '') + '"' + (c[2] ? ' data-sort="' + c[2] + '"' : '') + '>' + esc(c[1]) + (c[2] && c[2] === by && by !== 'random' ? arrow : '') + '</span>').join('');
    }
  }
  function buildRow(a) {
    const c = document.createElement('div');
    c.className = 'card lrow t-' + a.type + (S.sel.has(a.key) ? ' sel' : '');
    c.dataset.k = a.key;
    c._row = true;
    c.innerHTML = LCOLS.map(x => '<span class="lc c-' + x[0] + '">' + (x[0] === 'th' ? '<img alt="" draggable="false">' : '') + '</span>').join('') + '<span class="b-num"></span>';
    c._img = c.querySelector('img');
    c._num = c.querySelector('.b-num');
    c._img.onerror = () => { c._img.style.visibility = 'hidden'; };
    c.addEventListener('mouseenter', () => { if (!c.title) c.title = tooltip(a); });
    return c;
  }
  function paintRow(c, a) {
    const t = L.thumbFor(a), m = L.meta(a) || {}, inf = L.info(a), q = k => c.querySelector('.c-' + k);
    if (t) { const u = Core.fileUrl(t.path) + '?v=' + t.v; if (c._img._u !== u) { c._img._u = u; c._img.src = u; c._img.style.visibility = ''; } }
    else c._img.style.visibility = 'hidden';
    q('name').textContent = a.name + (a.type === 'sequence' ? ' [' + a.seq.count + 'f]' : '');
    q('folder').textContent = shortFolder(a);
    const io0 = TRIMMABLE.test(a.type) ? inf.io : null, d = durOf(a, m);
    q('dur').textContent = io0 ? '✂ ' + fmtDur(io0[1] - io0[0]) : d ? fmtDur(d) : '';
    q('res').textContent = m.w ? m.w + '×' + m.h : '';
    q('fps').textContent = m.fps ? (Math.round(m.fps * 100) / 100) : a.type === 'sequence' && seqFps(a) ? seqFps(a) : '';
    q('codec').textContent = (m.codec || a.ext || '').toUpperCase() + (m.alpha ? ' α' : '');
    q('bytes').textContent = a.size ? fmtBytes(a.size) : '';
    const dt = a.mtime ? new Date(a.mtime) : null;
    q('date').textContent = dt ? dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0') + ' ' + String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0') : '';
    q('rate').textContent = inf.rating ? '★'.repeat(inf.rating) : '';
    q('tags').textContent = inf.tags.length ? '#' + inf.tags.join(' #') : '';
    const lc = labelColor(inf.label);
    c.classList.toggle('lab', !!lc);
    if (lc) c.style.setProperty('--lbl', lc);
    c.classList.toggle('fav', L.isFav(a));
    c.classList.toggle('hid', inf.hidden);
    c.classList.toggle('inproj', S.inProj.has(a.key));
    c.classList.toggle('blank', !!blankKind(a));
  }

  // the folder a clip comes from, short: its own – or the one above when it is called “scenes”, “clips” …
  const GENERIC = /^(scenes?|clips?|shots?|cuts?|frames?|renders?|output|out|export|files?|video|videos|images?|seq|sequence|sequences)$/i;
  function shortFolder(a) {
    const root = aRoot(a), rel = aRel(a);
    if (!rel) { const r = L.roots.find(x => x.path === root); return r ? r.name : ''; }
    const segs = rel.split('/');
    let i = segs.length - 1, name = folderLabel(root, segs.slice(0, i + 1).join('/'), segs[i]);
    while (GENERIC.test(name) && i > 0) { i--; name = folderLabel(root, segs.slice(0, i + 1).join('/'), segs[i]); }
    if (GENERIC.test(name) && i === 0) { const r = L.roots.find(x => x.path === root); if (r) name = folderLabel(root, '', r.name); }
    return name;
  }
  function refreshCard(key) {
    const c = S.cards.get(key), a = L.get(key);
    if (c && a) paintCard(c, a);
  }
  function fmtDur(s) {
    if (s < 10) return s.toFixed(1) + 's';
    const m = Math.floor(s / 60), r = Math.round(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function fmtSize(b) {
    if (b > 1e9) return (b / 1e9).toFixed(2) + ' GB';
    if (b > 1e6) return (b / 1e6).toFixed(1) + ' MB';
    return Math.max(1, Math.round(b / 1e3)) + ' KB';
  }
  function tooltip(a) {
    const m = L.meta(a) || {};
    const t = [a.name, (aRel(a) || '/') + ' · ' + (a.type === 'sequence' ? a.seq.count + ' frames (' + a.file + ' …)' : a.file)];
    const en = L.entry(a);
    if (en && en.thumb === null && en.err) t.push('Thumbnail failed: ' + en.err);
    if (a.vroot) t.push('On disk: ' + diskPath(a.root, a.folder || '') + ' (moved only in Library)');
    const tech = [];
    if (m.w) tech.push(m.w + '×' + m.h);
    if (m.fps && a.type === 'video') tech.push(m.fps + ' fps');
    if (m.dur && a.type !== 'image' && a.type !== 'sequence') tech.push(fmtDur(m.dur));
    if (m.codec) tech.push(m.codec + (m.alpha ? ' + alpha' : ''));
    if (a.type !== 'sequence') tech.push(fmtSize(a.size));
    if (tech.length) t.push(tech.join(' · '));
    const tr = a.type === 'video' ? L.tracksOf(a) : null;
    if (tr && tr.length > 1) {
      const ti = L.trackOf(a);
      tr.forEach((x, i) => t.push((i === ti ? '♪ ' : '   ') + 'Track ' + (i + 1) + ': ' + L.trackLabel(x, i) + ' · ' + chLabel(x) + (i === ti ? '  ← in After Effects' : '')));
    }
    const cfg = [];
    if (a.cfg.blendMode) cfg.push('Blend: ' + a.cfg.blendMode);
    if (a.cfg.fit && a.cfg.fit !== 'none') cfg.push('Fit: ' + a.cfg.fit);
    if (cfg.length) t.push(cfg.join(' · '));
    t.push(a.type === 'preset' ? 'Double-click or drag into AE: apply to the selected layers' : 'Double-click or drag into AE: add to the active comp');
    return t.join('\n');
  }

  function renderCrumb() {
    const v = S.view, el = $('#crumb');
    const scope = '<span class="scope" data-act="aiScope"' + TIP('Which folders AI search looks in – pick several or everything') + '>in: ' + esc(aiScopeLabel()) + ' ▾</span>';
    const sv = '';
    if (S.ai) {
      const nd = S.ai.nDup || 0;
      const dup = nd ? ' <span class="scope" data-act="aiDup"' + TIP(S.ai.all ? 'Hide clips that look the same as a better match again' : 'Clips that look the same as a better match (the opening in every episode …) are hidden – the “+N” on a card shows them. Click to show all.') + '>' + (S.ai.all ? '⧉ hide look-alikes' : '⧉ ' + nd + ' look-alike' + (nd > 1 ? 's' : '') + ' hidden') + '</span>' : '';
      if (S.ai.char) { el.innerHTML = charCrumb(); return; }
      el.innerHTML = (S.ai.query && S.ai.query.likes ? '<b>' + esc(S.ai.q) + '</b> <span class="hint">– character (AI)</span>' : '<b>✦ AI' + (S.ai.query ? '' : ':') + ' “' + esc(S.ai.q) + '”</b>') + ' · ' + plural(S.list.length, 'match', 'es') + ' ' + scope + dup + ' <span data-act="clearAi">✕ clear</span>' + sv;
      return;
    }
    if (S.aiMode && v.kind !== 'chars') {
      el.innerHTML = '<b>✦ AI search</b> ' + scope + ' <span class="hint">– describe a scene and press Enter</span>';
      return;
    }
    if (v.kind === 'all') { el.innerHTML = '<b>All assets</b>' + sv; return; }
    if (v.kind === 'fav') { el.innerHTML = '<b>Favorites</b>' + sv; return; }
    if (v.kind === 'recent') { el.innerHTML = '<b>Recently used</b>' + sv; return; }
    if (v.kind === 'hidden') {
      el.innerHTML = cleanSwitch('hidden') + ' <span class="hint">– not shown anywhere else</span>' + (S.list.length ? ' <span data-act="unhideAll">Show all again</span>' + (S.list.length > 1 ? ' <span data-act="hidDelAll" class="bad">Delete all …</span>' : '') : '');
      return;
    }
    if (v.kind === 'dups') { el.innerHTML = dupCrumb(); return; }
    if (v.kind === 'chars' && v.refs) { el.innerHTML = charRefsCrumb(v.refs); return; }
    if (v.kind === 'chars') { el.innerHTML = charsCrumb(); return; }
    if (v.kind === 'packs') {
      el.innerHTML = '<b>▣ Scene packs</b> <span class="hint">– ' + plural(packs().length, 'pack') + ', only in Library</span> <span data-pact="new">+ New …</span> <span data-pact="import">Import …</span>';
      return;
    }
    if (v.kind === 'pack') {
      const p = packGet(v.id), n = p ? packClips(p).length : 0, miss = p ? p.keys.length - n : 0;
      el.innerHTML = '<span data-pact="list">▣ Scene packs</span> › <b>' + esc(p ? p.name : '–') + '</b>' + (p ? ' <span class="hint">· ' + plural(n, 'clip') + (p.by ? ' · by ' + esc(p.by) : '') + '</span>' : '') +
        (miss ? ' <span data-pact="clean"' + TIP(plural(miss, 'clip') + ' of this pack are not in the library right now (moved, renamed, deleted – or its library folder is not loaded). Click to take them out of the pack.') + '>⚠ ' + miss + ' not found</span>' : '') +
        (p ? ' <span data-pact="export"' + TIP('Make a .scenepack file of it to share') + '>⇪ Export …</span>' : '');
      return;
    }
    if (v.kind === 'coll') { const ch = vfChain(v.id); el.innerHTML = '<b>▦ ' + (ch.length ? ch.map(c => esc(c.name)).join(' › ') : 'Folder') + '</b> <span class="hint">– only in Library</span>' + sv; return; }
    let h = '';
    const segs = vChain(v.rootPath, v.rel).map(x => ({ root: x.root, rel: x.rel, name: folderLabel(x.root, x.rel, diskName(x.root, x.rel)) }));
    segs.forEach((s, i) => {
      if (i) h += ' › ';
      h += i === segs.length - 1 ? '<b>' + esc(s.name) + '</b>' : '<span data-root="' + esc(s.root) + '" data-rel="' + esc(s.rel) + '">' + esc(s.name) + '</span>';
    });
    if (S.aiBack) h = '<span class="back" data-act="aiBack"' + TIP('Back to the AI search “' + S.aiBack.q + '”') + '>← AI results</span> ' + h;
    el.innerHTML = h + sv;
  }

  function renderEmpty() {
    const el = $('#empty');
    let h = '';
    if (!L.settings.roots.length) {
      h = S.starter ? 'Making the starter library …<br><b>' + esc(S.starter) + '</b>'
        : '<b>No library yet.</b><br>Pick a folder with your overlays, images, green screens …<br>Its subfolders become categories.<br><button class="btn pri" data-act="addLib">Choose library folder</button>' +
          '<br><span class="hint">Nothing at hand? A few overlays to try the panel with – light leaks, film grain, dust, a flash, a vignette, letterbox bars – are made on this computer in a moment.</span><br><button class="btn" data-act="starter">Make a starter library</button>';
    } else if (L.scanning && !L.assets.length) {
      h = 'Scanning …';
    } else if (!S.list.length) {
      if (S.nHidden && !S.showHidden && S.view.kind !== 'packs') h = (S.q ? 'Nothing found for <b>“' + esc(S.q) + '”</b> – ' : '') + plural(S.nHidden, 'clip') + ' here ' + (S.nHidden === 1 ? 'is' : 'are') + ' hidden.<br><button class="btn" data-act="showHidden">Show hidden clips</button>';
      else if (S.q) h = 'Nothing found for <b>“' + esc(S.q) + '”</b>.';
      else if (S.view.kind === 'fav') h = 'No favorites yet.<br>Right-click an asset → <b>Add to favorites</b> (or press F).';
      else if (S.view.kind === 'recent') h = 'Nothing used yet.';
      else if (S.view.kind === 'hidden') h = 'Nothing is hidden.';
      else if (S.view.kind === 'chars') h = '';
      else if (S.view.kind === 'dups') h = DUP.busy ? 'Looking for duplicates … <b>' + DUP.pct + ' %</b><br><span class="hint">' + esc(DUP.msg || '') + '</span>' : DUP.groups ? 'No duplicates found.' + (DUP.miss ? '<br><span class="hint">' + plural(DUP.miss, 'clip') + ' without a hover strip yet were only compared as files.</span>' : '') : '';
      else if (S.filt.size) h = 'Nothing matches the filter buttons that are on.';
      else if (S.view.kind === 'packs') h = packs().length ? '' : 'No scene packs yet.<br>Make one, then right-click clips anywhere in the library › <b>Add to scene pack</b>.<br><button class="btn pri" data-pact="new">New scene pack …</button> <button class="btn" data-pact="import">Import scene pack …</button>';
      else if (S.view.kind === 'pack') h = 'This scene pack is empty.<br>Right-click clips anywhere in the library › <b>Add to scene pack</b>.';
      else if (S.view.kind === 'coll') h = 'This folder is empty.<br>Drag clips onto it on the left,<br>or right-click clips → <b>Add to My folders</b>.';
      else if (S.view.kind === 'folder') h = 'This folder is empty.<br>Drop files from Explorer here<br><button class="btn" data-act="addFiles">Add files …</button> <button class="btn" data-act="openFolder">Open folder</button>';
      else h = 'No assets found.';
    }
    el.innerHTML = OSXH(h);
    el.classList.toggle('on', !!h);
  }

  const throttle = (fn, ms) => { let t = null; return function () { if (t) return; t = setTimeout(() => { t = null; fn(); }, ms); }; };
  const debounce = (fn, ms) => { let t = null; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; };

  function status() {
    if (!L) return;
    let l;
    if (L.scanning) l = 'Scanning …';
    else {
      l = S.view.kind === 'packs' && !S.ai ? plural(packs().length, 'scene pack') : plural(S.list.length, 'asset');
      if (S.sel.size) l += ' · ' + S.sel.size + ' selected';
    }
    // hidden clips in this view: a click shows them (dimmed) or hides them again
    const nh = L.scanning || (S.view.kind === 'packs' && !S.ai) ? 0 : S.nHidden;
    $('#stLeft').innerHTML = esc(l) + (nh ? ' · <span class="hidlnk' + (S.showHidden ? ' on' : '') + '" data-act="hidTog"' +
      TIP(S.showHidden ? 'Hidden clips are shown dimmed – click to hide them again. Right-click one › Show again to bring it back for good.' : 'Clips you hid here (right-click › Hide, or H) – click to show them') + '>' +
      (S.showHidden ? nh + ' hidden shown' : nh + ' hidden') + '</span>' : '');
    const p = L.progress();
    renderProgress(p);
    const right = $('#stRight');
    let r = '';
    if (p.previewsLeft && !p.thumbsLeft) r = 'Previews · ' + p.previewsLeft;
    else if (L.webpJob) r = (L.webpJob.to === 'jpg' ? 'JPG' : 'WebP') + ' · ' + L.webpJob.done + ' / ' + L.webpJob.total;
    else if (L.aiLoading) r = 'AI: loading model …';
    else if (L.aiLeft) r = 'AI index · ' + L.aiLeft;
    right.classList.remove('warn', 'upd');
    const dev = L.devChannel ? '  ·  DEV ' + (L.devOnDisk().slice(0, 7) || '…') : '';
    if (S.restartPending) {
      right.textContent = '↻ ' + verLabel(S.restartPending) + ' installed – restart After Effects';
      right.classList.add('upd');
      right.title = 'The update is installed. It is active after restarting After Effects.';
    } else if (L.update) {
      right.textContent = '⬆ Update ' + verLabel(L.update.version) + (r ? '  ·  ' + r : '');
      right.classList.add('upd');
      right.title = 'Click to install ' + verLabel(L.update.version);
    } else if (!L.ff) {
      right.textContent = '⚠ No ffmpeg – click to install  ·  ' + verLabel(L.version) + dev;
      right.classList.add('warn');
      right.title = 'ffmpeg makes the thumbnails and hover previews – click to download it';
    } else {
      right.textContent = (r ? r + '  ·  ' : '') + verLabel(L.version) + dev;
      right.title = (dev ? 'Dev channel: updates come from the dev branch (Settings › About)\n' : '') + 'ffmpeg ' + L.ff.version + ' · ' + L.ff.path;
    }
  }

  /* ---- Tools at work (tools.js): the one running, the queue, finished ones not looked at yet – in the status bar
     and as marks on the header's tool buttons. They go on with the tools closed. ---- */
  let jobsT = null;
  const agoTxt = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; };
  function renderJobs() {
    const J = window.TFTools && window.TFTools.jobs ? window.TFTools.jobs() : null;
    $$('#toolBar [data-tool]').forEach(b => {
      const t = b.dataset.tool, r = J && J.run && J.run.tab === t, d = J && J.recent.find(x => x.tab === t);
      b.classList.toggle('jrun', !!r);
      if (r) b.style.setProperty('--jp', J.run.pct.toFixed(1) + '%');
      b.classList.toggle('jq', !r && !!(J && J.queue.some(q => q.tab === t)));
      b.classList.toggle('jdone', !r && !!d && !d.fail);
      b.classList.toggle('jerr', !r && !!d && !!d.fail);
    });
    const el = $('#stJobs');
    if (!el) return;
    if (!J || (!J.run && !J.queue.length && !J.recent.length)) {
      el.classList.remove('on'); el.innerHTML = '';
      if (jobsT) { clearInterval(jobsT); jobsT = null; }
      return;
    }
    let h = '';
    if (J.run) h = '<i class="jb-sp"></i><span>' + esc(J.run.name) + (J.run.n ? ' ' + J.run.i + '/' + J.run.n + ' · ' + Math.floor(J.run.pct) + ' %' : ' …') + '</span><span class="jb-bar"><i style="width:' + J.run.pct.toFixed(1) + '%"></i></span>';
    if (J.queue.length) h += '<span class="jb-q">+' + J.queue.length + ' in the queue</span>';
    if (!J.run && J.recent.length) {
      const r = J.recent[0];
      h += '<span class="' + (r.fail ? 'jb-err' : 'jb-ok') + '">' + (r.fail ? '⚠ ' : '✓ ') + esc(r.name) + ' · ' + r.ok + ' done' + (r.fail ? ' · ' + r.fail + ' failed' : '') + (r.stop ? ' · stopped' : '') + '</span>' +
        (J.recent.length > 1 ? '<span class="jb-q">+' + (J.recent.length - 1) + '</span>' : '');
    }
    el.innerHTML = h;
    el.classList.add('on');
    if (J.run && !jobsT) jobsT = setInterval(renderJobs, 1000);
    else if (!J.run && jobsT) { clearInterval(jobsT); jobsT = null; }
  }
  function jobsMenu(at) {
    const T = window.TFTools;
    if (!T || !T.jobs) return;
    const J = T.jobs(), items = [];
    const go = tab => () => { qlClose(); T.open(tab); markTools(tab); };
    if (J.run) {
      items.push({ head: 'Working' });
      items.push({ label: J.run.name + (J.run.n ? ' – clip ' + J.run.i + ' of ' + J.run.n : ''), hint: Math.floor(J.run.pct) + ' %', act: go(J.run.tab) });
      items.push({ label: 'Stop ' + J.run.name, act: () => T.stop(J.run.tab) });
    }
    if (J.queue.length) {
      items.push({ head: 'In the queue – start by themselves' });
      J.queue.forEach(q => {
        items.push({ label: q.name, hint: plural(q.n, 'clip'), act: go(q.tab) });
        items.push({ label: 'Take ' + q.name + ' (' + plural(q.n, 'clip') + ') out of the queue', act: () => T.unqueue(q.id) });
      });
    }
    if (J.recent.length) {
      items.push({ head: 'Finished' });
      J.recent.forEach(r => items.push({ label: (r.fail ? '⚠ ' : '✓ ') + r.name + ' – ' + r.ok + ' done' + (r.fail ? ', ' + r.fail + ' failed' : '') + (r.stop ? ', stopped' : ''), hint: agoTxt(r.at), act: go(r.tab) }));
      items.push({ sep: true }, { label: 'Clear finished', act: () => T.seenAll() });
    }
    showMenu(at, items);
  }

  /* ================= Selection / interaction ================= */
  const cardOf = e => e.target.closest && e.target.closest('.card');
  // selection in the order it was clicked (that is also the order on the timeline for "one after another")
  function selected() {
    if (!S.sel.size) return [];
    const inList = new Set(S.list.map(a => a.key));
    return Array.from(S.sel).filter(k => inList.has(k)).map(k => L.get(k)).filter(Boolean);
  }
  function selNum(k) {
    if (S.sel.size < 2 || !S.sel.has(k)) return 0;
    let i = 0;
    for (const x of S.sel) { i++; if (x === k) return i; }
    return 0;
  }
  function paintSel() {
    const order = S.sel.size > 1 ? new Map(Array.from(S.sel).map((k, i) => [k, i + 1])) : null;
    S.cards.forEach((c, k) => {
      c.classList.toggle('sel', S.sel.has(k));
      const n = order ? order.get(k) || 0 : 0;
      c.classList.toggle('num', !!n);
      c._num.textContent = n ? String(n) : '';
    });
  }

  function onGridClick(e) {
    const c = cardOf(e);
    if (!c) return;
    const k = c.dataset.k;
    if (e.target.closest('.pbtn')) { e.stopPropagation(); playSound(L.get(k)); return; }
    const qb = e.target.closest('[data-qa]');
    if (qb) { e.stopPropagation(); cleanAct(qb.dataset.qa, L.get(k)); return; }
    if (S.view.kind === 'dups' && !S.view.g && !S.ai && !e.shiftKey && !e.ctrlKey && !e.metaKey && DUP.role && DUP.role.has(k)) { dupOpen(k); return; }
    if (e.target.closest('.b-var') && S.vars.get(k)) { e.stopPropagation(); const rk = S.vars.get(k)[0].key; if (S.varOpen.has(rk)) S.varOpen.delete(rk); else S.varOpen.add(rk); renderGrid(true); return; }
    if (e.target.closest('.b-dup') && S.ai) { e.stopPropagation(); if (S.ai.all) { S.ai.all = false; S.ai.open.clear(); } else if (S.ai.open.has(k)) S.ai.open.delete(k); else S.ai.open.add(k); renderGrid(); return; }
    // click into the waveform of the sound that is playing: jump there
    if (P.a && P.a.key === k && P.a.type === 'audio' && e.target.closest('.th') && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const r = c.querySelector('.th').getBoundingClientRect();
      seekSound((e.clientX - r.left) / (r.width || 1));
    }
    if (e.shiftKey && S.anchor) {
      const i0 = S.list.findIndex(a => a.key === S.anchor), i1 = S.list.findIndex(a => a.key === k);
      if (!(e.ctrlKey || e.metaKey)) S.sel.clear();
      if (i0 >= 0 && i1 >= 0) for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) S.sel.add(S.list[i].key);
    } else if (e.ctrlKey || e.metaKey) {
      if (e.detail === 2 && S.selPrev) S.sel = new Set(S.selPrev); // 2nd click of Ctrl+double-click: keep the selection as it was
      else {
        S.selPrev = Array.from(S.sel);
        if (S.sel.has(k)) S.sel.delete(k); else S.sel.add(k);
      }
      S.anchor = k;
    } else {
      S.sel.clear(); S.sel.add(k); S.anchor = k;
    }
    paintSel();
    status();
    blog('select: ' + S.sel.size + (e.shiftKey ? ' (shift)' : e.ctrlKey || e.metaKey ? ' (ctrl)' : ''));
  }
  function onGridDbl(e) {
    if (e.target.closest && e.target.closest('.pbtn')) return;
    if (S.view.kind === 'dups' && !S.ai) return; // a click opens a group, a click on a button acts
    const c = cardOf(e);
    if (!c) return;
    const a = L.get(c.dataset.k);
    if (!a) return;
    const list = S.sel.has(a.key) && S.sel.size > 1 ? selected() : [a];
    blog('double-click');
    insert(list, a.type === 'project' ? 'import' : 'insert', undefined, e.ctrlKey || e.metaKey);
  }

  function hoverIn(c) {
    const a = L.get(c.dataset.k);
    if (!a || (S.pd && S.pd.active)) return;
    S.hover = a.key;
    if (!c.title) c.title = tooltip(a);
    if (a.type === 'audio') { if (L.settings.audioHover) playAudio(c, a); return; }
    if (a.type !== 'video' && a.type !== 'sequence') return;
    if (L.settings.hoverMode === 'clip' && L.clipPlayable(a)) { hoverLater(c, () => attachClip(c, a)); return; }
    if (L.settings.hoverMode !== 'video') {
      const st = L.stripFor(a);
      if (st) { attachStrip(c, st); return; }
      const e = L.entry(a);
      if (L.ff && (!e || e.strip === undefined)) { L.prioritize(a); return; } // strip comes with the thumbnail
    }
    const p = L.previewFor(a);
    if (p) hoverLater(c, () => attachVideo(c, p));
    else if (L.canPreview(a)) { c.classList.add('loading'); L.requestPreview(a); }
  }
  // a video is only opened once the mouse rests on the card for a moment: moving across the grid must not open
  // (and start to decode) one file per card it passes
  function hoverLater(c, fn) {
    clearTimeout(c._hT);
    c._hT = setTimeout(() => {
      c._hT = 0;
      if (S.hover === c.dataset.k && c.isConnected && !c._media && !(S.pd && S.pd.active)) fn();
    }, 90);
  }
  // hover mode "clip": the file itself plays in the card (no extra files); the mouse position jumps in the clip
  function attachClip(c, a) {
    detachMedia(c);
    const th = c.querySelector('.th');
    const v = document.createElement('video');
    v.className = 'hv clipv';
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
    v.onerror = () => {
      if (c._media !== v) return;
      detachMedia(c);
      L.clipFailed(a); // can't be played here (e.g. HEVC) -> a frame strip is made for it
      c.classList.add('loading');
    };
    v.onloadeddata = () => { if (c._media === v) { v.classList.add('on'); const p = v.play(); if (p && p.catch) p.catch(() => {}); } };
    v.src = Core.fileUrl(a.path);
    th.appendChild(v);
    c._media = v;
  }
  // hover strip: 10 frames of the clip, the mouse position picks the frame (no video decoding)
  function attachStrip(c, st) {
    detachMedia(c);
    const th = c.querySelector('.th');
    const box = document.createElement('div');
    box.className = 'strip';
    box.innerHTML = '<div class="sf"></div><i class="sbar"></i>';
    const sf = box.firstChild;
    const url = Core.fileUrl(st.path) + '?v=' + st.v;
    box._n = st.n;
    const img = new Image();
    img.onload = () => {
      if (c._media !== box) return;
      const tw = img.naturalWidth / st.n, tht = img.naturalHeight;
      const bw = th.clientWidth, bh = th.clientHeight, ar = tw / tht;
      let w = bw, h = bw / ar;
      if (h > bh) { h = bh; w = bh * ar; }
      Object.assign(sf.style, {
        width: w + 'px', height: h + 'px', left: (bw - w) / 2 + 'px', top: (bh - h) / 2 + 'px',
        backgroundImage: 'url("' + url + '")', backgroundSize: (w * st.n) + 'px ' + h + 'px'
      });
      box._w = w;
      box.classList.add('on');
      scrubTo(c, c._fx == null ? 0.5 : c._fx);
    };
    img.src = url;
    th.appendChild(box);
    c._media = box;
  }
  function scrubTo(c, fx) {
    const box = c._media;
    if (!box || !box.classList || !box.classList.contains('strip') || !box._w) return;
    const n = box._n, i = Math.min(n - 1, Math.max(0, Math.floor(fx * n)));
    box.firstChild.style.backgroundPosition = (-i * box._w) + 'px 0';
    box.lastChild.style.width = ((i + 1) / n * 100) + '%';
  }
  function onGridMove(e) {
    const c = cardOf(e);
    if (!c) return;
    const r = c.getBoundingClientRect();
    c._fx = (e.clientX - r.left) / (r.width || 1);
    const m = c._media;
    if (m && m.classList && m.classList.contains('clipv')) {
      // move the mouse = jump through the clip (only every 60 ms, seeking is not free)
      const now = Date.now();
      if (m.duration && (!m._t || now - m._t > 60)) { m._t = now; m.currentTime = Math.max(0, Math.min(0.999, c._fx)) * m.duration; }
      return;
    }
    scrubTo(c, c._fx);
  }
  function hoverOut(c) {
    if (S.hover === c.dataset.k) S.hover = null;
    clearTimeout(c._hT);
    c._hT = 0;
    c.classList.remove('loading');
    detachMedia(c);
  }
  function onThumbForHover(a) {
    const c = S.cards.get(a.key);
    if (c && S.hover === a.key && !c._media && L.settings.hoverMode !== 'video') { const st = L.stripFor(a); if (st) attachStrip(c, st); }
  }
  function onPreviewReady(a) {
    const c = S.cards.get(a.key);
    if (!c) return;
    c.classList.remove('loading');
    if (S.hover === a.key && !c._media) { const p = L.previewFor(a); if (p) attachVideo(c, p); }
  }
  function attachVideo(c, p) {
    detachMedia(c);
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.autoplay = true;
    v.setAttribute('playsinline', '');
    v.src = Core.fileUrl(p.path) + '?v=' + p.v;
    v.onerror = () => detachMedia(c);
    c.querySelector('.th').appendChild(v);
    const pr = v.play();
    if (pr && pr.catch) pr.catch(() => {});
    c._media = v;
  }
  /* ================= Sound player: listen to audio files and the sound of videos =================
     ▶ on a card (or Space) plays it in the bar at the bottom: pause, seek, loop, volume.
     WAV/MP3 play directly, AIFF/M4A and video sound are converted once by ffmpeg (small OGG in the thumbnail folder). */
  const P = { a: null, el: null, raf: 0 };
  function fmtT(s) { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + (r < 10 ? '0' : '') + r; }
  function canSound(a) { return !!a && L.hasSound(a); }
  function playSound(a, frac) {
    if (!canSound(a)) return;
    if (P.a && P.a.key === a.key && P.el) {
      if (frac !== undefined) seekSound(frac);
      else if (P.el.paused) P.el.play().catch(() => {}); else P.el.pause();
      return;
    }
    stopSound(true);
    S.cards.forEach(c => { if (c._media && c._media instanceof Audio) detachMedia(c); });
    P.a = a;
    showPlayer(a, 'loading');
    const go = src => {
      if (P.a !== a) return;
      const el = new Audio(Core.fileUrl(src.path));
      el.volume = L.settings.playerVolume == null ? 0.8 : L.settings.playerVolume;
      el.loop = !!L.settings.playerLoop;
      el.preload = 'auto';
      P.el = el;
      el.addEventListener('play', paintPlayer);
      el.addEventListener('pause', paintPlayer);
      el.addEventListener('loadedmetadata', () => { if (frac !== undefined && el.duration) el.currentTime = frac * el.duration; paintPlayer(); });
      // at the end the bar stays full – Play starts from the beginning again
      el.addEventListener('ended', () => { paintPlayer(); });
      el.addEventListener('error', () => {
        if (P.el !== el) return;
        if (src.direct) { L.directFailed(a); P.el = null; L.requestAudio(a).then(go).catch(fail); }
        else fail(new Error('the file can\'t be played'));
      });
      el.play().catch(() => { /* error event handles it */ });
      tick();
    };
    const fail = e => { if (P.a === a) { toast('Can\'t play “' + a.name + '”: ' + (e && e.message || e), true); stopSound(); } };
    const src = L.audioFor(a);
    if (src) go(src);
    else L.requestAudio(a).then(go).catch(fail);
  }
  function seekSound(frac) {
    if (!P.el || !P.el.duration) return;
    P.el.currentTime = Math.max(0, Math.min(1, frac)) * P.el.duration;
    if (P.el.paused) P.el.play().catch(() => {});
    paintPlayer();
  }
  function stopSound(keepBar) {
    cancelAnimationFrame(P.raf);
    if (P.el) { try { P.el.pause(); P.el.removeAttribute('src'); P.el.load(); } catch (e) { /* ignore */ } }
    const old = P.a;
    P.el = null; P.a = null;
    if (old) { const c = S.cards.get(old.key); if (c) c.classList.remove('aplay', 'apaused'); }
    if (!keepBar) document.body.classList.remove('player');
  }
  function showPlayer(a, state) {
    document.body.classList.add('player');
    $('#plName').textContent = a.name + (a.type === 'video' ? ' (sound)' : '');
    $('#plName').dataset.tip = a.path;
    $('#plTime').textContent = state === 'loading' ? 'loading …' : '';
    $('#plSeek').value = 0;
    rangeFill($('#plSeek'));
    paintPlayer();
  }
  function paintPlayer() {
    const el = P.el, a = P.a;
    const playing = !!(el && !el.paused);
    $('#plPlay').textContent = playing ? '❚❚' : '▶';
    if (el && el.duration) {
      $('#plTime').textContent = fmtT(el.currentTime) + ' / ' + fmtT(el.duration);
      if (!P.seeking) { const sk = $('#plSeek'); sk.value = Math.round(el.currentTime / el.duration * 1000); rangeFill(sk); }
    }
    $('#plLoop').classList.toggle('on', !!L.settings.playerLoop);
    if (a) {
      const c = S.cards.get(a.key);
      if (c) {
        c.classList.add('aplay');
        c.classList.toggle('apaused', !playing);
        const bar = c.querySelector('.aprog i');
        if (bar && el && el.duration) bar.style.left = (el.currentTime / el.duration * 100).toFixed(2) + '%';
      }
    }
  }
  function paintVol() {
    const v = +$('#plVol').value, ic = $('.plv .vi');
    if (ic) ic.textContent = v === 0 ? '🔇' : v < 40 ? '🔈' : v < 75 ? '🔉' : '🔊';
    $('.plv').dataset.tip = 'Volume ' + v + ' % – click the speaker to mute, scroll to change';
  }
  /* Range sliders that always reach both ends: the knob follows the pointer even beyond the slider
     (After Effects ends the drag at the panel border), the last pixels at either end snap to it,
     the mouse wheel moves it. */
  // the filled part of the player sliders (CSS --p, 0..1)
  function rangeFill(inp) {
    const min = +inp.min || 0, max = inp.max === '' ? 100 : +inp.max;
    inp.style.setProperty('--p', Math.max(0, Math.min(1, (+inp.value - min) / ((max - min) || 1))).toFixed(4));
  }
  function edgeRange(inp, wheelStep) {
    inp.addEventListener('input', () => rangeFill(inp));
    rangeFill(inp);
    const set = x => {
      const r = inp.getBoundingClientRect(), pad = 5 * UZ.z; // half the knob: its centre goes from 5 px to width − 5 px
      const t = Math.max(0, Math.min(1, (x - r.left - pad) / Math.max(1, r.width - 2 * pad)));
      const min = +inp.min || 0, max = inp.max === '' ? 100 : +inp.max;
      const v = String(Math.round(min + t * (max - min)));
      if (v !== inp.value) { inp.value = v; inp.dispatchEvent(new Event('input')); }
    };
    inp.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      try { inp.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      inp._drag = true;
      set(e.clientX);
    });
    inp.addEventListener('pointermove', e => { if (inp._drag) set(e.clientX); });
    const end = e => {
      if (!inp._drag) return;
      inp._drag = false;
      try { inp.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      inp.dispatchEvent(new Event('change'));
    };
    inp.addEventListener('pointerup', end);
    inp.addEventListener('pointercancel', end);
    inp.addEventListener('lostpointercapture', end);
    if (wheelStep) inp.addEventListener('wheel', e => {
      e.preventDefault();
      const min = +inp.min || 0, max = +inp.max || 100;
      inp.value = String(Math.max(min, Math.min(max, +inp.value + (e.deltaY < 0 ? wheelStep : -wheelStep))));
      inp.dispatchEvent(new Event('input'));
      inp.dispatchEvent(new Event('change'));
    }, { passive: false });
  }
  function tick() {
    cancelAnimationFrame(P.raf);
    const f = () => { paintPlayer(); if (P.el && !P.el.paused) P.raf = requestAnimationFrame(f); };
    P.raf = requestAnimationFrame(f);
  }
  function bindPlayer() {
    $('#plPlay').addEventListener('click', () => { if (P.el) { if (P.el.paused) { P.el.play().catch(() => {}); tick(); } else P.el.pause(); } else if (P.a) playSound(P.a); });
    $('#plClose').addEventListener('click', () => stopSound());
    $('#plLoop').addEventListener('click', () => { L.settings.playerLoop = !L.settings.playerLoop; L.saveSettings(); if (P.el) P.el.loop = L.settings.playerLoop; paintPlayer(); });
    const sk = $('#plSeek');
    edgeRange(sk);
    sk.addEventListener('input', () => { P.seeking = true; if (P.el && P.el.duration) $('#plTime').textContent = fmtT(sk.value / 1000 * P.el.duration) + ' / ' + fmtT(P.el.duration); });
    sk.addEventListener('change', () => { P.seeking = false; seekSound(sk.value / 1000); tick(); });
    const vol = $('#plVol');
    vol.value = Math.round((L.settings.playerVolume == null ? 0.8 : L.settings.playerVolume) * 100);
    edgeRange(vol, 5);
    vol.addEventListener('input', () => { const v = vol.value / 100; if (P.el) P.el.volume = v; L.settings.playerVolume = v; L.saveSettings(); paintVol(); });
    // the speaker: mute / back to the volume before
    $('.plv .vi').addEventListener('click', () => {
      if (+vol.value > 0) { P.lastVol = +vol.value; vol.value = 0; } else vol.value = P.lastVol || 80;
      vol.dispatchEvent(new Event('input'));
    });
    paintVol();
    $('#plName').addEventListener('click', () => { if (P.a) { const i = S.list.findIndex(x => x.key === P.a.key); if (i >= 0) { S.sel.clear(); S.sel.add(P.a.key); S.anchor = P.a.key; paintSel(); ensureVisible(i); } } });
  }

  function playAudio(c, a) {
    detachMedia(c);
    const au = new Audio(Core.fileUrl(a.path));
    au.volume = 0.8;
    const pr = au.play();
    if (pr && pr.catch) pr.catch(() => {});
    c._media = au;
    c.classList.add('playing');
  }
  function detachMedia(c) {
    const m = c._media;
    if (m) {
      try { m.pause(); m.removeAttribute('src'); m.load(); } catch (e) { /* ignore */ }
      if (m.parentNode) m.parentNode.removeChild(m);
      c._media = null;
    }
    c.classList.remove('playing');
  }

  /* ---- Drag a card into After Effects ----
     AE doesn't accept drags from extension panels (it would show the 🚫 cursor). So this is no browser
     drag-and-drop: the panel keeps the mouse while the button is down, shows its own ghost inside
     the panel and a "copy" cursor everywhere. Let go outside the panel = add to the active comp
     (like a double-click). Let go on a folder on the left = the clips are shown there (only in Library, the files stay). Esc cancels. */
  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (e.target.closest && e.target.closest('.pbtn, [data-qa]')) return;
    const c = cardOf(e);
    if (!c) return;
    S.pd = { x: e.clientX, y: e.clientY, id: e.pointerId, card: c, active: false };
  }
  function onPointerMove(e) {
    const d = S.pd;
    if (!d) return;
    if (!(e.buttons & 1)) { // button was released where we didn't hear about it -> use the last known position
      if (d.active) finishDrag(null); else S.pd = null;
      return;
    }
    if (!d.active) {
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
      beginDrag(d);
      if (!d.active) return;
    }
    d.lx = e.clientX; d.ly = e.clientY;
    d.seq = !!(e.ctrlKey || e.metaKey) && d.list.length > 1;
    if (S.ghost) S.ghost.classList.toggle('seq', d.seq);
    const inside = isInside(e.clientX, e.clientY);
    const g = S.ghost;
    if (g) {
      g.style.display = inside ? 'block' : 'none';
      g.style.transform = 'translate(' + (zx(e.clientX) + 14) + 'px,' + (zx(e.clientY) + 10) + 'px)';
    }
    const el = inside ? document.elementFromPoint(e.clientX, e.clientY) : null;
    hiTree(el && el.closest ? el.closest('.tn[data-rel]:not([data-broken]), .tn[data-coll]') : null);
    if (g) g.classList.toggle('over', !!(hiEl && !hiEl.dataset.coll));
    document.body.classList.toggle('drag-out', !inside);
  }
  function isInside(x, y) { return x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight; }
  function beginDrag(d) {
    const k = d.card.dataset.k;
    if (!S.sel.has(k)) { S.sel.clear(); S.sel.add(k); S.anchor = k; paintSel(); status(); }
    const list = selected();
    if (!list.length) { S.pd = null; return; }
    blog('drag: ' + list.length + ' clip(s)');
    d.active = true;
    d.list = list;
    d.cap = $('#grid');
    try { d.cap.setPointerCapture(d.id); } catch (e) { /* ignore */ } // the grid stays while the virtual grid swaps cards
    detachMedia(d.card);
    closeMenu();
    document.body.classList.add('dragging');
    const g = document.createElement('div');
    g.id = 'ghost';
    const img = d.card.querySelector('.th img');
    g.innerHTML = (img && img.src && d.card.classList.contains('has') ? '<img src="' + esc(img.src) + '" alt="">' : '<div class="gph">' + esc(phLabel(list[0])) + '</div>') +
      '<span>' + esc(list.length > 1 ? list.length + ' assets' : list[0].name) + '</span>' +
      (list.length > 1 ? '<em>one after another</em>' : '') + '<i class="gin">only in Library – not on disk</i>';
    document.body.appendChild(g);
    S.ghost = g;
  }
  // the grid took the mouse for the drag (beginDrag) – it gives it back, not the card
  function releaseDrag(d) { try { if (d.cap) d.cap.releasePointerCapture(d.id); } catch (e) { /* ignore */ } }
  function endDragVisuals() {
    document.body.classList.remove('dragging', 'drag-out');
    if (S.ghost) { S.ghost.remove(); S.ghost = null; }
    hiTree(null);
  }
  function onPointerUp(e) {
    const d = S.pd;
    if (!d) return;
    if (!d.active) { S.pd = null; return; }
    e.preventDefault();
    finishDrag(e);
  }
  function finishDrag(e) {
    const d = S.pd;
    S.pd = null;
    if (!d || !d.active) return;
    releaseDrag(d);
    const tn = hiEl;
    endDragVisuals();
    // the click that follows the mouse-up must not change the selection
    S.swallowClick = true;
    setTimeout(() => { S.swallowClick = false; }, 60);
    const x = e && typeof e.clientX === 'number' ? e.clientX : d.lx, y = e && typeof e.clientY === 'number' ? e.clientY : d.ly;
    blog('drop: ' + (isInside(x, y) ? (tn ? 'on a folder in the panel' : 'inside the panel') : 'into After Effects') + (e ? '' : ' (mouse-up not seen)'));
    if (isInside(x, y)) {
      if (tn && tn.dataset.coll) addToColl(tn.dataset.coll, d.list);
      else if (tn) placeAssets(d.list, tn.dataset.root, tn.dataset.rel || '');
      return;
    }
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    const list = d.list;
    const seq = e && typeof e.ctrlKey === 'boolean' ? !!(e.ctrlKey || e.metaKey) && list.length > 1 : !!d.seq;
    // let go outside the panel: into the active comp, like a double-click
    insert(list, 'insert', undefined, seq);
  }
  function cancelDrag() {
    const d = S.pd;
    S.pd = null;
    if (d && d.active) { releaseDrag(d); endDragVisuals(); }
  }

  /* ---- Files from Explorer / moving assets ---- */
  const hasFiles = e => { const t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; };
  const treeNodeOf = e => e.target.closest && e.target.closest('.tn[data-rel]:not([data-broken])');
  function nodeDir(tn) { const rel = tn.dataset.rel; return rel ? Core.path.join(tn.dataset.root, ...rel.split('/')) : tn.dataset.root; }
  function currentDir() {
    const v = S.view;
    if (v.kind === 'folder') return v.rel ? Core.path.join(v.rootPath, ...v.rel.split('/')) : v.rootPath;
    const ok = L.roots.filter(r => !r.error);
    return ok.length === 1 ? ok[0].path : null;
  }
  function currentLabel() {
    const v = S.view;
    if (v.kind === 'folder') { const r = L.roots.find(x => x.path === v.rootPath); return (r ? r.name : '') + (v.rel ? ' / ' + v.rel.split('/').join(' / ') : ''); }
    const ok = L.roots.filter(r => !r.error);
    return ok.length === 1 ? ok[0].name : '';
  }
  let hiEl = null;
  function hiTree(tn) { if (hiEl && hiEl !== tn) hiEl.classList.remove('drop'); hiEl = tn; if (tn) tn.classList.add('drop'); }
  function showDZ(label) { $('#dzTarget').textContent = label ? '→ ' + label : 'Pick a folder on the left first'; document.body.classList.add('dz'); }
  function hideDZ() { document.body.classList.remove('dz'); }

  function onDocDragOver(e) {
    const tn = treeNodeOf(e);
    if (!hasFiles(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'; return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (window.TFTools && window.TFTools.isOpen() && !tn) { hiTree(null); return; }
    if (tn) { hiTree(tn); hideDZ(); } else { hiTree(null); showDZ(currentLabel()); }
  }
  async function onDocDrop(e) {
    const tn = treeNodeOf(e);
    hideDZ(); hiTree(null);
    e.preventDefault();
    if (!hasFiles(e)) { blog('drop of something that is not a file – ignored'); return; }
    // a scene pack: the import dialog (dropped on a folder: that folder is offered first)
    const pack = Array.prototype.slice.call(e.dataTransfer.files || []).map(f => f.path).find(p => p && /\.scenepack$/i.test(p));
    if (pack) { importPackFile(pack, tn && !tn.dataset.coll && tn.dataset.rel !== undefined ? nodeDir(tn) : null); return; }
    if (window.TFTools && window.TFTools.isOpen() && !tn) { window.TFTools.onDrop(e); return; }
    if (e.target.closest && e.target.closest('.search')) { searchByPicture(e.dataTransfer); return; }
    const dir = tn ? nodeDir(tn) : currentDir();
    if (!dir) { toast('Pick a folder on the left first.', true); return; }
    await importDropped(e.dataTransfer, dir);
  }
  // ✦ AI: drop a picture on the search field or paste one (Ctrl+V) -> scenes that look like it
  async function searchByPicture(dt) {
    const files = Array.prototype.slice.call((dt && dt.files) || []);
    const f = files.find(x => /^image\//.test(x.type) || /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(x.name || ''));
    if (!f) { toast('Drop or paste a picture (PNG/JPG) to search by picture.', true); return; }
    let p = f.path || null;
    if (!p) {
      try { p = L.saveTempImage(await readBuf(f), (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')); }
      catch (err) { toast('Couldn\'t read the picture: ' + err.message, true); return; }
    }
    runAiSearch('', { images: [p] }, 'like ' + (f.path ? f.name : 'pasted picture'));
  }
  function readBuf(f) {
    if (f.arrayBuffer) return f.arrayBuffer();
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(f); });
  }
  async function importDropped(dt, dir) {
    const files = Array.prototype.slice.call(dt.files || []);
    let uris = [];
    try { uris = (dt.getData('text/uri-list') || '').split(/\r?\n/).filter(s => s && s[0] !== '#'); } catch (e) { /* ignore */ }
    const items = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      let p = f.path || null;
      if (!p && uris[i]) p = Core.uriToPath(uris[i]);
      if (p) items.push({ path: p });
      else { try { items.push({ name: f.name, data: await readBuf(f) }); } catch (e) { /* folder etc. */ } }
    }
    if (!items.length) { toast('No files recognized.', true); return; }
    try {
      const done = await L.copyInto(items, dir);
      toast(done.length ? plural(done.length, 'item') + ' added' : 'Nothing copied (already there)');
      await L.scanAll();
    } catch (err) { toast('Copy failed: ' + err.message, true); }
  }
  /* clips dropped on a library folder: shown there from now on (and imported into its AE folder) – only in Library,
     the files stay where they are on disk. Dropped back on their own folder (or right-click › Back to its own folder): undone */
  function placeAssets(list, root, rel) {
    const n = L.place(list, root, rel);
    if (!n) { toast('Already in there'); return; }
    const where = vChain(root, rel).map(x => folderLabel(x.root, x.rel, diskName(x.root, x.rel))).join(' › ');
    toast((n === 1 && list.length === 1 ? '“' + list[0].name + '”' : plural(n, 'asset')) + ' → ' + where + ' (only in Library – on disk nothing changes)');
    render(true);
  }
  function unplaceAssets(list) {
    const n = L.unplace(list);
    if (!n) return;
    toast(plural(n, 'asset') + ' back in their own folder');
    render(true);
  }

  /* ================= Folder tree ================= */
  function onTreeClick(e) {
    const tn = e.target.closest('.tn');
    if (!tn) return;
    const cb = e.target.closest('.cfgb');
    if (cb && tn.dataset.root) { e.stopPropagation(); folderSettings(tn.dataset.root, cb.dataset.cfg); return; }
    if (tn.dataset.act) { runAct(tn.dataset.act); return; }
    if (tn.dataset.char) { charOpen(tn.dataset.char); return; }
    if (tn.dataset.v === 'clean') { S.fsel = new Set(); setView({ kind: L.settings.cleanTab === 'hidden' ? 'hidden' : 'dups' }); return; }
    if (tn.dataset.v) { S.fsel = new Set(); setView({ kind: tn.dataset.v }); return; }
    if (tn.dataset.vroot) return;
    if (tn.dataset.coll) {
      const c = vfGet(tn.dataset.coll);
      if (c && e.target.closest('.tw') && e.target.textContent) { c.open = !c.open; L.saveSettings(); renderTree(); return; }
      S.fsel = new Set(); setView({ kind: 'coll', id: tn.dataset.coll }); return;
    }
    if (tn.dataset.rel !== undefined && !tn.dataset.broken && !(e.target.closest('.tw') && e.target.textContent) && treeSelectClick(e, tn)) return;
    if (tn.dataset.broken) { openSettings('folders'); return; }
    if (e.target.closest('.tw') && e.target.textContent) { toggleExpand(tn.dataset.root, tn.dataset.rel); return; }
    setView({ kind: 'folder', rootPath: tn.dataset.root, rel: tn.dataset.rel });
  }
  function onTreeContext(e) {
    const cn = e.target.closest('.tn[data-coll]');
    if (cn) {
      e.preventDefault();
      const c = vfGet(cn.dataset.coll);
      if (c) showMenu(e, [
        { head: 'Only in Library – nothing on disk' },
        { label: 'New subfolder …', act: () => newVfAsk(c.id) },
        { label: 'Rename …', act: () => renameColl(c) },
        { label: 'Folder settings …', hint: 'blend / scale / color', act: () => vfSettings(c) },
        { label: 'Add to scene pack …', act: () => packMenu(e, vfKeys(c.id).map(k => L.get(k)).filter(Boolean), { name: c.name }) },
        { label: 'Move to the top', act: () => vfMove(c.id, null), dis: !c.parent },
        { sep: true },
        { label: 'Delete folder', hint: 'files stay', act: () => deleteColl(c) }
      ]);
      return;
    }
    const tn = e.target.closest('.tn[data-rel]');
    if (!tn) return;
    e.preventDefault();
    const root = tn.dataset.root, rel = tn.dataset.rel;
    if (tn.dataset.broken) {
      showMenu(e, [{ label: 'Folder moved or renamed …', hint: 'keeps tags & thumbnails', act: () => relocateLibrary(root) }, { label: 'Look again', act: () => L.scanAll([root]) }, { sep: true }, { label: 'Remove library', act: () => removeLibrary(root) }]);
      return;
    }
    const dir = nodeDir(tn);
    const inVf = vfPlaced().get(fk(root, rel));
    const items = [
      { label: 'Open in Explorer', act: () => L.openFolder(dir) },
      { label: 'New subfolder …', act: () => newFolder(dir) },
      { label: 'Add files …', act: () => addFiles(dir) },
      { label: 'Add to scene pack …', act: () => packMenu(e, folderAssetsOnDisk(root, rel).filter(shown), { base: dir, name: folderLabel(root, rel, diskName(root, rel)) }) },
      { label: 'Import scene pack …', hint: 'into this folder', act: () => pickPackFile(dir) },
      { sep: true },
      { label: 'Folder settings …', hint: 'blend / fit', act: () => folderSettings(root, rel) },
      ...(inVf ? [{ label: 'Take out of “' + ((vfGet(inVf) || {}).name || '') + '”', hint: 'back to its place', act: () => vfUnplace([fk(root, rel)]) }] : []),
      { label: 'Name in After Effects …', hint: 'only in AE', act: () => renameInAe(root, rel) }
    ];
    const selList = S.fsel.size > 1 && S.fsel.has(fk(root, rel)) ? Array.from(S.fsel).map(fkSplit) : [{ root, rel }];
    items.push({ label: 'Delete 1-frame clips …' + (selList.length > 1 ? ' (' + selList.length + ' folders)' : ''), hint: 'scene cut leftovers', act: () => deleteOneFrame(selList) });
    items.push({ label: 'Find black / empty clips …' + (selList.length > 1 ? ' (' + selList.length + ' folders)' : ''), hint: 'black, white, one color', act: () => findBlank(selList) });
    items.push({ label: 'Find duplicates …', hint: 'the same clip twice', act: () => dupIn({ root: selList[0].root, rel: selList[0].rel }) });
    if (selList.some(x => aePlacement(x.root, x.rel) || aeLabel(x.root, x.rel, diskName(x.root, x.rel)) !== diskName(x.root, x.rel)))
      items.push({ label: 'Back to library structure in AE' + (selList.length > 1 ? ' (' + selList.length + ')' : ''), act: () => resetAePlacement(selList) });
    if (rel === '') {
      const o = L.rootOpt(root), miss = L.thumbsMissing(root);
      items.push({ sep: true },
        { label: (o.scan ? '✓ ' : '    ') + 'Include subfolders', act: () => L.setRootOpt(root, { scan: !o.scan }) },
        { head: 'Thumbnails' + (miss ? ' · ' + fmtN(miss) + ' missing' : '') },
        { label: (o.thumbs === 'fast' ? '✓ ' : '    ') + 'Create now (fast)', sub: true, act: () => { L.startThumbs(root, 'fast'); status(); } },
        { label: (o.thumbs === 'slow' ? '✓ ' : '    ') + 'In the background (slow)', sub: true, act: () => { L.startThumbs(root, 'slow'); status(); } },
        { label: (o.thumbs === 'later' ? '✓ ' : '    ') + 'Later / stop', sub: true, act: () => { L.setRootOpt(root, { thumbs: 'later' }); status(); } },
        { sep: true },
        { label: 'Folder moved or renamed …', hint: 'new path, keeps everything', act: () => relocateLibrary(root) },
        { label: 'Remove from library …', hint: 'deletes thumbnails', act: () => removeLibrary(root) });
    }
    showMenu(e, items);
  }

  /* ================= Grid context menu ================= */
  function onGridContext(e) {
    e.preventDefault();
    if (S.view.kind === 'packs' && !S.ai) { packsContext(e); return; }
    const c = cardOf(e);
    if (!c) {
      const dir = currentDir();
      showMenu(e, [
        { label: 'Add files …', act: () => addFiles(dir), dis: !dir },
        { label: 'New folder …', act: () => newFolder(dir), dis: !dir },
        { label: 'Open folder in Explorer', act: () => L.openFolder(dir), dis: !dir },
        { sep: true },
        { label: S.showHidden ? 'Don’t show hidden clips' : 'Show hidden clips', hint: S.nHidden ? String(S.nHidden) : '', act: () => setShowHidden(!S.showHidden), dis: !S.nHidden && !S.showHidden },
        { label: 'Rescan', hint: 'F5', act: rescan }
      ]);
      return;
    }
    const k = c.dataset.k;
    if (!S.sel.has(k)) { S.sel.clear(); S.sel.add(k); S.anchor = k; paintSel(); status(); }
    const list = selected();
    const a = L.get(k);
    const n = list.length;
    const media = list.filter(x => x.type !== 'preset' && x.type !== 'project');
    const items = [];
    if (a.type === 'preset' && n === 1) items.push({ label: 'Apply to selected layers', hint: '↵', act: () => insert(list) });
    else if (a.type === 'project' && n === 1) items.push({ label: 'Import project', hint: '↵', act: () => insert(list, 'import') });
    else {
      items.push({ label: n > 1 ? 'Add ' + n + ' assets to comp' : 'Add to comp', hint: '↵', act: () => insert(list) });
      if (n > 1) items.push({ label: 'Add one after another', hint: 'Ctrl+↵', act: () => insert(list, 'insert', undefined, true) });
      items.push({ label: 'Add over the selected layer', hint: 'Shift+↵', act: () => insert(list, 'insert', undefined, false, true) });
      // one card for several sizes: one of them on purpose, or all of them as their own clips
      const vg = n === 1 ? S.vars.get(k) : null;
      if (vg) {
        const vo = S.varOpen.has(vg[0].key);
        items.push({ head: 'Sizes' + (vo ? '' : ' – “Add to comp” takes the one that fits') });
        if (!vo) vg.forEach(x => { const m = L.meta(x) || {}; items.push({ label: 'Add ' + sizeName(x), hint: m.w + '×' + m.h, sub: true, act: () => insert([x], 'insert', undefined, false, false, true) }); });
        items.push({ label: vo ? 'Show the sizes as one clip' : 'Show every size as its own clip', sub: true, act: () => { if (vo) S.varOpen.delete(vg[0].key); else S.varOpen.add(vg[0].key); renderGrid(true); } });
      }
      if (n === 1 && /^(video|sequence|image)$/.test(a.type) && L.settings.aiEnabled !== false) items.push({ label: 'Find similar scenes', hint: '✦ AI', act: () => runAiSearch('', { like: a }, 'like ' + a.name) });
      // characters: these clips show someone – find every scene with them
      const vis = list.filter(x => /^(video|sequence|image)$/.test(x.type));
      if (vis.length && L.settings.aiEnabled !== false) {
        items.push({ label: 'New character from ' + (vis.length > 1 ? 'these ' + vis.length + ' clips' : 'this clip') + ' …', hint: '☺ AI', act: () => charNew(vis) });
        const cv = S.view.kind === 'chars' ? chars().find(x => x.id === (S.view.refs || (S.ai && S.ai.char && S.ai.char.id))) : null;
        if (S.view.kind === 'chars' && S.view.refs) { if (cv) items.push({ label: 'Doesn\'t show “' + cv.name + '”', hint: '☺ take out', sub: true, act: () => charRemove(cv.id, vis) }); }
        else items.push.apply(items, charShowsItems(e, vis));
        // the picture of the character shown: this clip
        if (cv && vis.length === 1) items.push({ label: 'Use as picture of “' + cv.name + '”', hint: '☺', sub: true, act: () => { charPicSet(cv, { key: vis[0].key }); toast('“' + cv.name + '”: picture from ' + vis[0].name); } });
      }
      if (L.isExr(a) && list.every(x => L.isExr(x))) {
        const ls = L.exrLayersOf(a) || [];
        if (ls.length > 1) {
          const man = L.exrChoice(a);
          const layerItems = () => ls.map(l => ({ label: (man === l ? '✓ ' : '    ') + L.exrLayerName(l), sub: true, act: () => setXl(list, l) }))
            .concat([{ label: (man === undefined ? '✓ ' : '    ') + 'Automatic → ' + L.exrLayerName(L.exrLayerOf(a, true)), hint: 'folder / settings list', sub: true, act: () => setXl(list, null) }]);
          // many layers (Blender: 20+): their own list instead of a menu longer than the panel
          if (ls.length > 6) items.push({ label: 'Preview layer: ' + L.exrLayerName(L.exrLayerOf(a)) + ' …', hint: ls.length + ' layers', act: () => showMenu(e, [{ head: 'Preview layer (only in the panel)' }].concat(layerItems())) });
          else { items.push({ head: 'Preview layer (only in the panel)' }); items.push.apply(items, layerItems()); }
        }
      }
      if (a.type === 'video' && L.hasSound(a) && list.every(x => x.type === 'video')) {
        const tr = L.tracksOf(a);
        if (!tr) items.push({ label: 'Audio track …', hint: 'for AE', act: () => trackMenu(e, [a].concat(list.filter(x => x !== a))) });
        else if (tr.length > 1) items.push.apply(items, trackItems([a].concat(list.filter(x => x !== a)), tr));
      }
      if (TRIMMABLE.test(a.type)) {
        const io = L.info(a).io, trimmed = list.filter(x => TRIMMABLE.test(x.type) && L.info(x).io);
        if (n === 1) items.push({ label: 'In / Out …', hint: io ? '✂ ' + tcOf(io[0]) + ' – ' + tcOf(io[1]) : 'only a part to AE', act: () => inOutDialog(a) });
        if (trimmed.length) items.push({ label: 'Whole clip again' + (trimmed.length > 1 ? ' (' + trimmed.length + ')' : ''), hint: 'clears In / Out', act: () => { L.setInfo(trimmed, { io: null }); toast('In / Out cleared'); } });
      }
      if (window.TFTools) items.push.apply(items, [{ head: 'Tools' }].concat(toolMenuItems(list).map(x => Object.assign(x, { sub: true }))));
      items.push({ head: 'Add with blend mode' });
      [['screen', 'Screen'], ['add', 'Add'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft_light', 'Soft Light'], ['normal', 'Normal']]
        .forEach(b => items.push({ label: b[1], sub: true, act: () => insert(list, 'insert', b[0]) }));
      items.push({ sep: true });
      items.push({ label: 'Replace selected layers', act: () => insert(media.slice(0, 1), 'replace'), dis: media.length !== 1 });
      items.push({ label: 'Import to project only', act: () => insert(list, 'import') });
    }
    const allFav = list.every(x => L.isFav(x));
    const inFolder = !S.ai && S.view.kind === 'folder' && S.view.rootPath === aRoot(a) && S.view.rel === aRel(a);
    if (!inFolder) items.push({ sep: true }, { label: 'Show in its folder', hint: 'scenes around it', act: () => revealAsset(a), dis: n !== 1 });
    items.push({ sep: true });
    items.push({ label: allFav ? 'Remove from favorites' : 'Add to favorites', hint: 'F', act: () => toggleFav(list) });
    const dk = S.view.kind === 'dups' && !S.ai && DUP.role ? DUP.role.get(a.key) : null;
    if (dk && n === 1 && !S.view.g) {
      const gl = dupGoing(dupGroupOf(a.key));
      items.push({ sep: true }, { label: 'Show its ' + dk.n + ' copies', act: () => dupOpen(a.key) });
      if (gl.length) items.push({ label: 'Hide its duplicates (' + gl.length + ')', act: () => { setHidden(gl, true); renderTree(); renderCrumb(); } },
        { label: 'Delete its duplicates (' + gl.length + ') …', cls: 'bad', act: () => deleteClips(gl) });
    } else if (dk && n === 1 && !dk.keep) items.push({ sep: true }, { label: 'Keep this one instead', hint: 'the others go', act: () => cleanAct('keep', a) }, { label: 'Keep this one too', act: () => cleanAct('keep2', a) });
    else if (dk && n === 1 && dk.nk > 1) items.push({ sep: true }, { label: 'Let this one go too', act: () => cleanAct('unkeep', a) });
    const allHid = list.every(x => L.isHidden(x));
    items.push({ label: allHid ? 'Show again' + (n > 1 ? ' (' + n + ')' : '') : 'Hide' + (n > 1 ? ' ' + n + ' clips' : ''), hint: 'H', act: () => setHidden(list, !allHid) });
    items.push({ label: 'Delete from disk …' + (n > 1 ? ' (' + n + ')' : ''), hint: 'Del', cls: 'bad', act: () => deleteClips(list) });
    const inf0 = L.info(a);
    items.push({ label: 'Rating', row: [1, 2, 3, 4, 5].map(i => ({ t: '★', on: inf0.rating >= i, tip: plural(i, 'star') + ' (key ' + i + ')', act: () => setRating(list, n === 1 && inf0.rating === i ? 0 : i) })).concat([{ t: '✕', tip: 'No rating (key 0)', act: () => setRating(list, 0) }]) });
    const ldot = l => ({ cls: 'dot', color: l[2], on: inf0.label === l[0], tip: l[1] + ' (AE label ' + l[0] + ')', act: () => setLabel(list, n === 1 && inf0.label === l[0] ? 0 : l[0]) });
    items.push({ label: 'Label', row: LABELS.slice(0, 8).map(ldot).concat([{ t: '✕', tip: 'No label', act: () => setLabel(list, 0) }]) });
    items.push({ label: '', row: LABELS.slice(8).map(ldot) });
    items.push({ label: 'Tags …', hint: 'T', act: () => tagsDialog(list) });
    items.push({ label: 'Add to My folders …', hint: 'only in Library', act: () => collMenu(e, list) });
    items.push({ label: 'Add to scene pack …', hint: packs().length ? String(packs().length) : '', act: () => packMenu(e, list) });
    if (S.view.kind === 'pack' && !S.ai) items.push({ label: 'Remove from this scene pack', hint: 'file stays', act: () => removeFromPack(S.view.id, list) });
    if (S.view.kind === 'coll' && !S.ai) items.push({ label: 'Remove from this folder', hint: 'file stays', act: () => removeFromColl(S.view.id, list) });
    const placed = list.filter(x => x.vroot);
    if (placed.length) items.push({ label: 'Back to its own folder', hint: 'where it is on disk', act: () => unplaceAssets(placed) });
    items.push({ label: 'Show in Explorer', act: () => L.reveal(a.path), dis: n !== 1 });
    items.push({ label: 'Copy path', act: () => { copyText(list.map(x => x.path).join('\n')); toast('Path copied'); } });
    if (list.some(x => L.thumbable(x))) items.push({ label: 'Rebuild preview', act: () => { list.forEach(x => L.regenerate(x)); list.forEach(x => refreshCard(x.key)); } });
    showMenu(e, items);
  }

  /* ---- In / Out: only a part of a clip goes to After Effects (whole episodes, long recordings). Kept with the
     clip like its tags; adding it to a comp – double-click, drag, one after another – puts just that part on the
     timeline. The file itself is not touched. ---- */
  const tcOf = t => { t = Math.max(0, +t || 0); const m = Math.floor(t / 60), sec = t - m * 60; return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(2); };
  function tcParse(v) {
    const p = String(v).trim().replace(',', '.').split(':').map(x => parseFloat(x));
    if (!p.length || p.some(x => !(x >= 0))) return NaN;
    return p.reduce((t, x) => t * 60 + x, 0);
  }
  async function inOutDialog(a) {
    const m = L.meta(a) || {}, D = durOf(a, m);
    if (!(D > 0)) { toast('The length of “' + a.name + '” isn\'t known yet – wait until its thumbnail is there.', true); return; }
    const fd = 1 / (a.type === 'sequence' ? (seqFps(a) || m.fps || 24) : (m.fps || 24));
    const cur = L.info(a).io;
    let tin = cur ? Math.min(cur[0], D) : 0, tout = cur ? Math.min(cur[1], D) : D, ph = tin;
    const playable = (a.type === 'video' && L.clipPlayable(a, m)) || (a.type === 'audio' && /^(wav|mp3|m4a|aac)$/.test(a.ext));
    const st = a.type !== 'audio' && !(a.type === 'video' && playable) ? L.stripFor(a) : null, th = L.thumbFor(a);
    const media = !playable ? '' : a.type === 'audio' ? '<audio id="ioV" src="' + esc(Core.fileUrl(a.path)) + '" preload="auto"></audio>' : '<video id="ioV" src="' + esc(Core.fileUrl(a.path)) + '" preload="auto" playsinline></video>';
    const still = a.type === 'video' && playable ? '' : st ? '<div class="io-strip" id="ioS" style="background-image:url(&quot;' + esc(Core.fileUrl(st.path)) + '?v=' + st.v + '&quot;);background-size:' + (st.n * 100) + '% 100%"></div>'
      : th ? '<img class="io-img" src="' + esc(Core.fileUrl(th.path)) + '?v=' + th.v + '" alt="">' : '<div class="io-none">' + esc(a.name) + '</div>';
    const body =
      '<div class="io-view' + (a.type === 'audio' ? ' snd' : '') + '">' + media + still + '</div>' +
      '<div class="io-bar" id="ioBar"' + TIP('Click or drag: look through the clip. Drag the two handles: In and Out.') + '><div class="io-sel" id="ioSel"></div><i class="io-ph" id="ioPh"></i><i class="io-h" id="ioHi"></i><i class="io-h" id="ioHo"></i></div>' +
      '<div class="io-row">' + (playable ? '<button class="btn sm" id="ioPlay"' + TIP('Play the part between In and Out (Space)') + '>▶</button>' : '') + '<span class="mono" id="ioT"></span><span class="sp"></span><span class="hint" id="ioLen"></span></div>' +
      '<div class="io-row"><button class="btn sm" id="ioSetIn"' + TIP('In = where you are in the clip (I)') + '>In here</button><input type="text" class="mono" id="ioIn" spellcheck="false">' +
      '<span class="sp"></span><input type="text" class="mono" id="ioOut" spellcheck="false"><button class="btn sm" id="ioSetOut"' + TIP('Out = where you are in the clip (O)') + '>Out here</button></div>' +
      '<p class="hint">Only the part between In and Out goes onto the timeline when you add this clip to a comp. The file stays as it is' +
      (playable || st ? '' : ' – no moving preview for this file, set the times by hand') + '.</p>';
    const res = await openModal('In / Out · <em>' + esc(a.name) + '</em>', body,
      [{ label: 'Cancel', value: null }, { label: 'Whole clip', value: 'clear' }, { label: 'Save', pri: true, value: () => ({ tin, tout }) }], md => {
        md.querySelector('.dlg').classList.add('wide');
        const v = $('#ioV', md), bar = $('#ioBar', md), strip = $('#ioS', md);
        const snap = t => Math.max(0, Math.min(D, Math.round(t / fd) * fd));
        const paint = () => {
          const pc = t => (t / D * 100) + '%';
          $('#ioSel', md).style.left = pc(tin); $('#ioSel', md).style.width = pc(tout - tin);
          $('#ioHi', md).style.left = pc(tin); $('#ioHo', md).style.left = pc(tout); $('#ioPh', md).style.left = pc(ph);
          $('#ioT', md).textContent = tcOf(ph) + ' / ' + tcOf(D);
          $('#ioLen', md).textContent = tin <= 0 && tout >= D ? 'whole clip' : 'part: ' + fmtDur(tout - tin) + ' of ' + fmtDur(D);
          if (document.activeElement !== $('#ioIn', md)) $('#ioIn', md).value = tcOf(tin);
          if (document.activeElement !== $('#ioOut', md)) $('#ioOut', md).value = tcOf(tout);
          if (strip && st) strip.style.backgroundPosition = (st.n > 1 ? Math.min(st.n - 1, Math.floor(ph / D * st.n)) / (st.n - 1) * 100 : 0) + '% 0';
        };
        const seek = t => { ph = Math.max(0, Math.min(D, t)); if (v) { try { v.currentTime = Math.min(ph, Math.max(0, (v.duration || D) - 0.001)); } catch (e) { /* not ready */ } } paint(); };
        const setIn = t => { tin = snap(Math.min(t, D - fd)); if (tout <= tin) tout = Math.min(D, tin + fd); paint(); };
        const setOut = t => { tout = snap(Math.max(t, fd)); if (tin >= tout) tin = Math.max(0, tout - fd); paint(); };
        const stopAt = () => { if (v && !v.paused && v.currentTime >= tout) { v.pause(); } };
        let raf = 0;
        const tick = () => { if (v && !v.paused) { ph = v.currentTime; stopAt(); paint(); raf = requestAnimationFrame(tick); } };
        const play = () => {
          if (!v) return;
          if (!v.paused) { v.pause(); return; }
          if (ph < tin || ph >= tout - fd) seek(tin);
          v.play().then(() => { raf = requestAnimationFrame(tick); }).catch(() => {});
        };
        if (v) { v.addEventListener('pause', () => { const b = $('#ioPlay', md); if (b) b.textContent = '▶'; }); v.addEventListener('play', () => { const b = $('#ioPlay', md); if (b) b.textContent = '❚❚'; }); }
        bar.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault();
          const r = bar.getBoundingClientRect(), at = ev => Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * D;
          const what = e.target.id === 'ioHi' ? 'in' : e.target.id === 'ioHo' ? 'out' : 'ph';
          if (v && !v.paused) v.pause();
          const mv = ev => { const t = at(ev); if (what === 'in') { setIn(t); seek(tin); } else if (what === 'out') { setOut(t); seek(tout); } else seek(t); };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
          mv(e);
        });
        const typed = (id, set) => $(id, md).addEventListener('change', e => { const t = tcParse(e.target.value); if (t >= 0) set(t); e.target.blur(); paint(); });
        typed('#ioIn', t => { setIn(t); seek(tin); }); typed('#ioOut', t => { setOut(t); seek(tout); });
        $('#ioSetIn', md).addEventListener('click', () => setIn(ph));
        $('#ioSetOut', md).addEventListener('click', () => setOut(ph));
        if ($('#ioPlay', md)) $('#ioPlay', md).addEventListener('click', play);
        const key = e => {
          const tag = (e.target.tagName || '').toLowerCase();
          if (tag === 'input') { if (e.key === 'Enter') e.target.blur(); return; }
          const k = e.key.toLowerCase();
          if (k === 'i') setIn(ph);
          else if (k === 'o') setOut(ph);
          else if (k === ' ') { e.preventDefault(); play(); }
          else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); if (v && !v.paused) v.pause(); seek(snap(ph + (k === 'arrowleft' ? -1 : 1) * fd * (e.shiftKey ? 10 : 1))); }
          else return;
          e.stopPropagation();
        };
        document.addEventListener('keydown', key, true);
        md._cleanup = () => { document.removeEventListener('keydown', key, true); cancelAnimationFrame(raf); if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ } } };
        if (v) v.addEventListener('loadedmetadata', () => seek(ph), { once: true });
        paint();
      });
    if (!res) return;
    if (res === 'clear' || (res.tin <= 0 && res.tout >= D - fd / 2)) { L.setInfo([a], { io: null }); toast('“' + a.name + '”: the whole clip goes to After Effects'); }
    else { L.setInfo([a], { io: [res.tin, res.tout] }); toast('“' + a.name + '”: ' + tcOf(res.tin) + ' – ' + tcOf(res.tout) + ' (' + fmtDur(res.tout - res.tin) + ') goes to After Effects'); }
  }

  /* ---- Tools (tools.js): upscale, depth map, scene cut, slow motion, sound in space ---- */
  function toolMenuItems(list) {
    const vis = list ? list.filter(x => /^(video|image|sequence)$/.test(x.type)) : null;
    const snd = list ? list.filter(x => L.hasSound(x)) : null;
    const go = (tab, l) => () => { blog('tools: ' + tab + (l ? ' with ' + l.length + ' clip(s)' : '')); window.TFTools.open(tab, l ? window.TFTools.sourcesFromAssets(l) : null); };
    return [
      { label: 'Upscale …', hint: list ? '' : 'AI', act: go('upscale', vis), dis: !!list && !vis.length },
      { label: 'Depth map …', hint: list ? '' : 'AI', act: go('depth', vis), dis: !!list && !vis.length },
      { label: 'Scene cut …', hint: list ? '' : 'AI', act: go('scenes', list ? list.filter(x => x.type === 'video') : null), dis: !!list && !list.some(x => x.type === 'video') },
      { label: 'Slow motion …', hint: list ? '' : 'AI', act: go('slowmo', list ? list.filter(x => /^(video|sequence)$/.test(x.type)) : null), dis: !!list && !list.some(x => /^(video|sequence)$/.test(x.type)) },
      { label: 'Sound in space …', act: go('sound', snd && snd.slice(0, 1)), dis: !!list && !snd.length }
    ].concat(list ? [] : [
      { sep: true },
      { label: 'Color correct selected layers', hint: 'beta', act: () => colorCorrect(false) },
      { label: 'Find duplicates …', hint: 'the same clip twice', act: () => dupIn(null) },
      { label: 'Command palette', hint: 'Ctrl+K', act: () => cmdOpen() },
      { label: 'Keyboard shortcuts', hint: '?', act: () => showKeys() },
      { head: 'Scene packs' },
      { label: 'My scene packs', hint: String(packs().length), sub: true, act: () => setView({ kind: 'packs' }) },
      { label: 'New scene pack …', sub: true, act: () => newPackAsk() },
      { label: 'Import scene pack …', sub: true, act: () => pickPackFile(null) }
    ]);
  }

  /* ================= Scene packs: clips + tags/ratings/labels/thumbnails (+ AI index) in one file to share ================= */
  const bytesTxt = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round((n || 0) / 1e3)) + ' KB';
  function folderAssetsOnDisk(root, rel) { return L.assets.filter(a => a.root === root && (!rel || a.folder === rel || String(a.folder || '').indexOf(rel + '/') === 0)); }
  function packNameFor(list) {
    const v = S.view;
    if (v.kind === 'folder') return folderLabel(v.rootPath, v.rel, diskName(v.rootPath, v.rel));
    if (v.kind === 'coll') { const c = vfGet(v.id); if (c) return c.name; }
    if (v.kind === 'pack') { const p = packGet(v.id); if (p) return p.name; }
    const a = list[0];
    return a ? (Core.path.basename(a.dir) || a.name) : 'Scene pack';
  }
  // a modal with a progress bar; set(pct, what, meta), close()
  function progressModal(title, onStop) {
    openModal(esc(title), '<div class="pk-prog"><div class="pk-what" id="pkWhat">Starting …</div><span class="tl-pg big"><i id="pkBar" style="width:0%"></i></span><div class="hint mono" id="pkMeta"></div></div>',
      [{ label: 'Stop', click: () => onStop() }], md => { md._busy = true; });
    return {
      set(pct, what, meta) {
        const b = $('#pkBar'), w = $('#pkWhat'), m = $('#pkMeta');
        if (b && pct != null) b.style.width = Math.max(0, Math.min(100, pct)) + '%';
        if (w && what != null) w.textContent = what;
        if (m && meta != null) m.textContent = meta;
      },
      close() { if (modalOpen() && $('#pkBar')) closeModal(null); }
    };
  }
  async function createPack(list, o) {
    if (L.packBusy()) { toast('A scene pack is being made or unpacked already.', true); return; }
    const items = L.packItems(list || [], o.base || null);
    if (!items.length) { toast('No clips to pack – videos, pictures, image sequences and sounds go in.', true); return; }
    const inf = L.packInfoOf(items), s = L.settings;
    const name0 = Core.path.basename(String(o.name || 'Scene pack')) || 'Scene pack';
    const file0 = Core.path.join(L.packDefaultDir(), (String(name0).replace(/[\\/:*?"<>|]/g, '_').trim() || 'Scene pack') + Core.PACK_EXT);
    const vids = items.filter(x => x.a.type === 'video').length;
    const radio = (v, label, hint, on) => '<label class="schk radio"><input type="radio" name="pkSize" value="' + v + '"' + (on ? ' checked' : '') + '><span>' + label + ' <span class="hint">' + hint + '</span></span></label>';
    const res = await openModal('Create scene pack',
      '<div class="fr"><label>Name</label><input id="pkName" type="text" value="' + esc(name0) + '"></div>' +
      '<div class="fr"><label>Made by</label><input id="pkBy" type="text" value="' + esc(s.packCreator || '') + '" placeholder="your name"></div>' +
      '<div class="fr"><label>Tags</label><input id="pkTags" type="text" value="' + esc((o.tags || []).join(', ')) + '" placeholder="e.g. violet evergarden, rain, letters"></div>' +
      '<p class="hint">' + plural(inf.n, 'clip') + ' · ' + bytesTxt(inf.bytes) + (inf.ai ? ' · ' + inf.ai + ' in the AI index' : '') + ' – with their tags, ratings, labels, audio track names and thumbnails.' + (o.missing ? ' <b>' + o.missing + ' not found</b> – not in the library right now, they stay out.' : '') + '</p>' +
      '<h3>Size</h3>' +
      radio('orig', 'Original files', '– exact copies (' + bytesTxt(inf.bytes) + '). Videos hardly get smaller in a ZIP.', true) +
      radio('small', 'Smaller', vids ? '– the ' + plural(vids, 'video') + ' become H.264 while packing: smaller file, a bit lower quality, takes a while.' : '– nothing to make smaller here', false) +
      '<label class="schk"' + TIP('The AI search vectors of the clips go along – AI search finds them right away for whoever imports the pack, without indexing them again (if they use the same AI model).') + '><input type="checkbox" id="pkAi"' + (inf.ai ? ' checked' : ' disabled') + '><span>Include the AI search index <span class="hint">' + (inf.ai ? '(' + inf.ai + ' of ' + inf.n + ')' : '(none of these clips is indexed yet)') + '</span></span></label>' +
      '<h3>Save as</h3><div class="fr"><input id="pkFile" type="text" value="' + esc(file0) + '"><button class="btn sm" id="pkPick">…</button></div>' +
      '<p class="hint">Share the file itself – Discord, Google Drive … A short note goes into every pack: the clips belong to their owners (shared for editing practice, not to sell).</p>',
      [{ label: 'Cancel', value: null }, {
        label: 'Create pack', pri: true, value: md => ({
          name: $('#pkName', md).value.trim() || name0, by: $('#pkBy', md).value.trim(), tags: $('#pkTags', md).value.split(/[,;]/).map(t => t.trim()).filter(Boolean),
          small: ($('input[name=pkSize]:checked', md) || {}).value === 'small', ai: $('#pkAi', md).checked, file: $('#pkFile', md).value.trim()
        })
      }], md => {
        md.querySelector('.dlg').classList.add('wide');
        if (!vids) { const r = $('input[value=small]', md); if (r) r.disabled = true; }
        $('#pkPick', md).addEventListener('click', async () => {
          const cur = $('#pkFile', md).value.trim();
          const p = await saveFileAs('Save the scene pack as', cur, [['Scene pack', 'scenepack']], 'scenepack');
          if (p) { $('#pkFile', md).value = /\.scenepack$/i.test(p) ? p : p + Core.PACK_EXT; $('#pkFile', md).dispatchEvent(new Event('input')); }
        });
        // the file name follows the pack's name until it was changed by hand
        let touched = false;
        $('#pkFile', md).addEventListener('input', () => { touched = true; });
        $('#pkName', md).addEventListener('input', () => {
          if (touched) return;
          const f = $('#pkFile', md), nm = $('#pkName', md).value.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Scene pack';
          f.value = Core.path.join(Core.path.dirname(f.value), nm + Core.PACK_EXT);
        });
      });
    if (!res) return;
    let file = res.file || file0;
    if (!/\.scenepack$/i.test(file)) file += Core.PACK_EXT;
    if (Core.path.basename(file) === file) file = Core.path.join(L.packDefaultDir(), file);
    if (L.fileExists(file) && !window.confirm(Core.path.basename(file) + ' is already there. Replace it?')) return;
    s.packCreator = res.by;
    s.packDir = Core.path.dirname(file);
    L.saveSettings();
    const pm = progressModal('Creating scene pack', () => L.packStop());
    const t0 = Date.now();
    try {
      const r = await L.packCreate({ file, name: res.name, creator: res.by, tags: res.tags, items, folders: o.folders || [], smaller: res.small, ai: res.ai }, ev => {
        if (ev.phase === 'convert') pm.set(ev.pct, 'Making it smaller: ' + ev.name, 'video ' + (ev.i + 1) + ' of ' + ev.n);
        else if (ev.phase === 'pack') {
          const el = (Date.now() - t0) / 1000, pct = ev.total ? ev.done / ev.total * 100 : 0;
          pm.set(pct, ev.name ? 'Packing ' + ev.name : 'Packing …', bytesTxt(ev.done) + ' of ' + bytesTxt(ev.total) + (pct > 3 && el > 3 ? ' · about ' + Math.max(1, Math.round(el * (100 - pct) / pct)) + ' s left' : ''));
        }
      });
      pm.close();
      if (o.done) o.done(res, file);
      const go = await openModal('Scene pack ready',
        '<p><b>' + esc(res.name) + '</b> – ' + plural(r.count, 'clip') + ' · ' + bytesTxt(r.bytes) + (r.ai ? ' · AI index for ' + r.ai : '') + '</p><p class="hint mono">' + esc(file) + '</p>' +
        '<p class="hint">Whoever gets it drops the file on their Library panel (or right-click a folder › Import scene pack).</p>',
        [{ label: 'Show in Explorer', value: 'show' }, { label: 'Close', pri: true, value: null }]);
      if (go === 'show') L.reveal(file);
    } catch (e) {
      pm.close();
      if (e.stopped) toast('Scene pack stopped – nothing was saved.');
      else toast('Scene pack: ' + e.message, true);
    }
  }
  async function pickPackFile(dir) {
    const r = await openFiles('Import a scene pack', { multi: false, filter: [['Scene packs', 'scenepack']] });
    if (r[0]) importPackFile(r[0], dir);
  }
  async function importPackFile(file, preferDir) {
    if (L.packBusy()) { toast('A scene pack is being made or unpacked already.', true); return; }
    let pk;
    try { pk = await L.packOpen(file); } catch (e) { toast('Scene pack: ' + e.message, true); return; }
    const info = pk.info, s = L.settings;
    // every clip of the pack is listed (its picture is unpacked when it scrolls into view); a click leaves one out
    const clips = info.clips.map((c, i) => ({ c, i })).filter(x => x.c._ok !== false);
    const sizeOf = c => (c.files || [c.file]).reduce((t, f) => { const e = pk.by.get(f); return t + (e ? e.usize : 0); }, 0);
    const sizes = new Map(clips.map(x => [x.i, sizeOf(x.c)]));
    const skip = new Set();
    const clipTip = c => [c.name, [c.type === 'sequence' ? 'sequence' : '', c.dur ? fmtDur(c.dur) : '', c.w ? c.w + '×' + c.h : '', c.rating ? '★'.repeat(c.rating) : ''].filter(Boolean).join(' · '),
      Array.isArray(c.tags) && c.tags.length ? '#' + c.tags.join('  #') : ''].filter(Boolean).join('\n');
    const roots = L.roots.filter(r => !r.error).map(r => r.path);
    const dirs = [];
    [preferDir, s.packImportDir].concat(roots).forEach(d => { if (d && !dirs.some(x => Core.normKey(x) === Core.normKey(d))) dirs.push(d); });
    const dopt = (d, i) => '<option value="' + i + '">' + esc(Core.path.basename(d) || d) + (roots.some(r => Core.normKey(r) === Core.normKey(d)) ? ' (library folder)' : '') + ' – ' + esc(d) + '</option>';
    const nAi = info.ai && info.ai.rows ? info.ai.rows.length : 0, aiOk = nAi && info.ai.model === L.aiModel();
    const when = info.created ? new Date(info.created).toLocaleDateString() : '';
    const res = await openModal('Import scene pack',
      '<div class="pk-head"><b>' + esc(info.name || 'Scene pack') + '</b><span class="hint">' + [info.creator ? 'by ' + esc(info.creator) : '', when, plural(info.clips.length, 'clip'), bytesTxt(pk.bytes), info.smaller ? 'made smaller (H.264)' : ''].filter(Boolean).join(' · ') + '</span></div>' +
      (info.tags && info.tags.length ? '<div class="pk-tags">' + info.tags.map(t => '<span class="pk-tag">' + esc(t) + '</span>').join('') + '</div>' : '') +
      (info.description ? '<p>' + esc(info.description) + '</p>' : '') +
      '<div class="pk-bar"><b id="pkCount"></b><span class="sp"></span>' +
      (clips.length > 12 ? '<input type="text" id="pkFind" placeholder="Find a clip or #tag …" spellcheck="false">' : '') +
      '<button class="btn sm" id="pkAll"' + TIP('Take every clip') + '>All</button><button class="btn sm" id="pkNone"' + TIP('Leave every clip out – then click the ones you want') + '>None</button></div>' +
      '<div class="pk-clips" id="pkClips">' + clips.map(x => '<div class="pk-clip" data-i="' + x.i + '"' + TIP(clipTip(x.c)) + '><span class="pk-th"><img alt="" draggable="false">' +
        (x.c.label ? '<i style="background:' + esc(labelColor(x.c.label)) + '"></i>' : '') + (x.c.dur ? '<u>' + esc(fmtDur(x.c.dur)) + '</u>' : '') + '</span><span class="pk-nm">' + esc(x.c.name) + '</span></div>').join('') + '</div>' +
      '<p class="hint">All clips of the pack. Click a clip to leave it out (click again: back in).' + (pk.blocked ? ' <span class="bad">' + (pk.blocked > 1 ? pk.blocked + ' entries of this pack are no clips, pictures or sounds and stay out.' : '1 entry of this pack is no clip, picture or sound and stays out.') + '</span>' : '') + '</p>' +
      '<h3>Where</h3>' +
      '<div class="fr"><label>Into</label><select id="pkDir">' + dirs.map(dopt).join('') + '<option value="pick">Choose a folder …</option></select></div>' +
      '<div class="fr"><label>New folder</label><input id="pkSub" type="text" value="' + esc(String(info.name || 'Scene pack').replace(/[\\/:*?"<>|]/g, '_').trim()) + '" placeholder="(none – straight into it)"></div>' +
      '<p class="hint" id="pkWhere"></p>' +
      '<label class="schk"' + TIP('The clips go into your library either way. With this it also shows up under Tools › Scene packs – to add more clips or share it again.') + '><input type="checkbox" id="pkMine" checked><span>Also put it in my scene packs <span class="hint">(Tools › Scene packs)</span></span></label>' +
      '<label class="schk"><input type="checkbox" id="pkMeta" checked><span>Tags, ratings, labels and the picked audio tracks</span></label>' +
      (nAi ? '<label class="schk"' + TIP(aiOk ? 'AI search finds these clips right away – no indexing.' : 'The pack was indexed with another AI model (' + info.ai.model + ') – AI search indexes the clips again.') + '><input type="checkbox" id="pkAi"' + (aiOk ? ' checked' : ' disabled') + '><span>AI search index <span class="hint">' + (aiOk ? '(' + nAi + ' clips)' : '– another AI model, indexed again') + '</span></span></label>' : '') +
      '<p class="hint pk-note">' + esc(info.note || Core.PACK_NOTE) + '</p>',
      [{ label: 'Cancel', value: null }, {
        label: 'Import', pri: true, click: md => {
          const v = $('#pkDir', md).value, dir = dirs[+v];
          if (skip.size >= clips.length) { toast('No clip is picked – click the clips you want.', true); return; }
          if (!dir) { toast('Choose where the clips should go.', true); return; }
          closeModal({ dir, sub: $('#pkSub', md).value.replace(/[\\/:*?"<>|]/g, '_').trim(), meta: $('#pkMeta', md).checked, mine: $('#pkMine', md).checked, ai: !!($('#pkAi', md) && $('#pkAi', md).checked) });
        }
      }], md => {
        md.querySelector('.dlg').classList.add('wide', 'pk');
        const box = $('#pkClips', md);
        const count = () => {
          let bytes = 0;
          clips.forEach(x => { if (!skip.has(x.i)) bytes += sizes.get(x.i) || 0; });
          const n = clips.length - skip.size;
          $('#pkCount', md).textContent = (skip.size ? n + ' of ' + plural(clips.length, 'clip') : plural(clips.length, 'clip')) + ' · ' + bytesTxt(bytes);
        };
        box.addEventListener('click', e => {
          const el = e.target.closest('.pk-clip');
          if (!el) return;
          const i = +el.dataset.i;
          if (skip.has(i)) skip.delete(i); else skip.add(i);
          el.classList.toggle('off', skip.has(i));
          count();
        });
        const setAll = off => { $$('.pk-clip', box).forEach(el => { if (el.style.display === 'none') return; const i = +el.dataset.i; if (off) skip.add(i); else skip.delete(i); el.classList.toggle('off', off); }); count(); };
        $('#pkAll', md).addEventListener('click', () => setAll(false));
        $('#pkNone', md).addEventListener('click', () => setAll(true));
        const find = $('#pkFind', md);
        if (find) find.addEventListener('input', () => {
          const toks = norm(find.value).split(/\s+/).filter(Boolean);
          $$('.pk-clip', box).forEach(el => {
            const c = info.clips[+el.dataset.i], h = norm(c.name + ' ' + (Array.isArray(c.tags) ? c.tags.map(t => '#' + t).join(' ') : ''));
            el.style.display = toks.every(t => h.indexOf(t) >= 0) ? '' : 'none';
          });
        });
        // pictures: only for the clips in view, a few at a time
        let alive = true, running = 0;
        const queue = [];
        const pump = () => {
          while (alive && running < 4 && queue.length) {
            const el = queue.shift();
            running++;
            L.packThumb(pk, +el.dataset.i).then(p => { if (alive && p) { const im = el.querySelector('img'); im.src = Core.fileUrl(p); el.classList.add('has'); } }).catch(() => {}).then(() => { running--; pump(); });
          }
        };
        const io = new IntersectionObserver(ents => {
          ents.forEach(en => { if (en.isIntersecting && !en.target._q) { en.target._q = true; io.unobserve(en.target); queue.push(en.target); } });
          pump();
        }, { root: box, rootMargin: '200px' });
        $$('.pk-clip', box).forEach(el => io.observe(el));
        md._cleanup = () => { alive = false; io.disconnect(); };
        count();
        const where = () => {
          const v = $('#pkDir', md).value, dir = dirs[+v], sub = $('#pkSub', md).value.replace(/[\\/:*?"<>|]/g, '_').trim();
          const el = $('#pkWhere', md);
          if (!dir) { el.textContent = ''; return; }
          const dest = sub ? Core.path.join(dir, sub) : dir;
          const inLib = roots.some(r => { const a = Core.normKey(r), b = Core.normKey(dest); return b === a || b.indexOf(a + '/') === 0; });
          el.textContent = dest + (inLib ? '' : ' – becomes a library folder');
        };
        $('#pkDir', md).addEventListener('change', async () => {
          const sel = $('#pkDir', md);
          if (sel.value !== 'pick') { where(); return; }
          const p = await pickFolderInline('Where should the clips go?');
          if (p) { dirs.push(p); const o = document.createElement('option'); o.value = String(dirs.length - 1); o.textContent = (Core.path.basename(p) || p) + ' – ' + p; sel.insertBefore(o, sel.lastElementChild); sel.value = o.value; }
          else sel.value = '0';
          where();
        });
        $('#pkSub', md).addEventListener('input', where);
        where();
      });
    if (!res) { L.packPrevClear(pk); return; }
    const dest = res.sub ? Core.path.join(res.dir, res.sub) : res.dir;
    s.packImportDir = res.dir;
    L.saveSettings();
    const pm = progressModal('Importing scene pack', () => L.packStop());
    const t0 = Date.now();
    try {
      const r = await L.packImport(pk, { dest, meta: res.meta, ai: res.ai, skip }, ev => {
        if (ev.phase === 'unpack') {
          const el = (Date.now() - t0) / 1000, pct = ev.total ? ev.done / ev.total * 100 : 0;
          pm.set(pct, 'Unpacking ' + (ev.name || ''), bytesTxt(ev.done) + ' of ' + bytesTxt(ev.total) + (pct > 3 && el > 3 ? ' · about ' + Math.max(1, Math.round(el * (100 - pct) / pct)) + ' s left' : ''));
        } else if (ev.phase === 'finish') pm.set(100, 'Tags, thumbnails, AI index …', '');
      });
      pm.close();
      await L.scanAll();
      const mine = res.mine ? packFromImport(info, r.files || [], dest) : null;
      if (r.root) {
        const rel0 = Core.path.relative(r.root, dest).replace(/\\/g, '/'), rel = rel0 === '.' ? '' : rel0;
        if (rel === '' || L.roots.some(x => x.path === r.root)) {
          // every clip of the pack is on screen: also those that went into subfolders of it
          if (!subOn({ kind: 'folder', rootPath: r.root, rel })) L.settings.subView[Core.normKey(r.root) + '|' + rel] = true;
          S.q = ''; $('#q').value = ''; $('.search').classList.remove('has');
          if (S.type !== 'all') { S.type = 'all'; $$('#chips button[data-t]').forEach(x => x.classList.toggle('on', x.dataset.t === 'all')); }
          setView({ kind: 'folder', rootPath: r.root, rel });
        }
      }
      toast(plural(r.count, 'clip') + ' imported' + (skip.size ? ' (' + skip.size + ' left out)' : '') + (r.skipped ? ' (' + r.skipped + ' file' + (r.skipped > 1 ? 's were' : ' was') + ' there already)' : '') + (r.added ? ' – new library folder' : '') + (mine ? ' · also in Tools › Scene packs' : ''));
    } catch (e) {
      pm.close();
      if (e.stopped) { toast('Import stopped – what was unpacked stays in ' + dest + '.'); L.scanAll(); }
      else toast('Scene pack: ' + e.message, true);
    }
    L.packPrevClear(pk);
  }

  /* ---- My scene packs (Tools › Scene packs): lists of clips, only in Library – independent of the library folders.
     Add clips any time (it says when one is in it already), open one with a double-click, export it as a .scenepack to share. ---- */
  const packs = () => L.settings.packs || (L.settings.packs = []);
  const packGet = id => packs().find(p => p.id === id) || null;
  const packClips = p => p.keys.map(k => L.get(k)).filter(Boolean);
  const PACKABLE = /^(video|image|sequence|audio)$/;
  // the same clip: the same file – or a copy of it somewhere else (same name, size and time; a copy keeps the time)
  const sameClip = a => (a.file + '|' + (a.type === 'sequence' && a.seq ? a.seq.count + 'f|' : '') + a.size + '|' + Math.floor(a.mtime / 1000)).toLowerCase();
  function newPackObj(name, o) {
    const p = Object.assign({ id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: String(name).trim() || 'Scene pack', keys: [], created: Date.now() }, o || {});
    packs().push(p);
    L.saveSettings();
    return p;
  }
  async function newPackAsk(list, o) {
    o = o || {};
    const nm = await askText('New scene pack', 'Name', o.name || (list && list.length ? packNameFor(list) : ''));
    if (!nm || !nm.trim()) return null;
    const p = newPackObj(nm, o.base ? { base: o.base } : null);
    if (list && list.length) addToPack(p.id, list);
    else openPack(p.id);
    return p;
  }
  function addToPack(id, list) {
    const p = packGet(id);
    if (!p) return;
    const ks = new Set(p.keys), same = new Set(packClips(p).map(sameClip));
    const dup = [];
    let n = 0, other = 0;
    for (const a of list) {
      if (!PACKABLE.test(a.type)) { other++; continue; }
      if (ks.has(a.key) || same.has(sameClip(a))) { dup.push(a); continue; }
      p.keys.push(a.key); ks.add(a.key); same.add(sameClip(a)); n++;
    }
    if (n) { L.saveSettings(); if (S.view.kind === 'pack' && S.view.id === id) renderGrid(true); if (S.view.kind === 'packs') renderPacks(); }
    const to = '“' + p.name + '”';
    let t;
    if (n) t = (n === 1 && list.length === 1 ? '“' + list[0].name + '”' : plural(n, 'clip')) + ' added to ' + to + (dup.length ? ' – ' + dup.length + ' ' + (dup.length > 1 ? 'were' : 'was') + ' in it already' : '');
    else if (dup.length === 1) t = '“' + dup[0].name + '” is in ' + to + ' already';
    else if (dup.length) t = 'All ' + dup.length + ' are in ' + to + ' already';
    else t = 'Only videos, pictures, image sequences and sounds go into a scene pack.';
    if (other && (n || dup.length)) t += ' (' + plural(other, 'preset/project') + ' can\'t go in)';
    toast(t, !n);
  }
  function removeFromPack(id, list) {
    const p = packGet(id);
    if (!p) return;
    const ks = new Set(list.map(a => a.key));
    p.keys = p.keys.filter(k => !ks.has(k));
    L.saveSettings();
    S.sel.clear();
    renderGrid(true);
    toast(plural(list.length, 'clip') + ' taken out of “' + p.name + '” – the files stay');
  }
  // right-click › Add to scene pack: the packs (✓ = in it already) + a new one
  function packMenu(e, list, o) {
    o = o || {};
    list = list.filter(a => PACKABLE.test(a.type));
    if (!list.length) { toast('Only videos, pictures, image sequences and sounds go into a scene pack.', true); return; }
    const items = [{ head: 'Add ' + (list.length > 1 ? list.length + ' clips ' : '') + 'to a scene pack' }];
    packs().forEach(p => {
      const ks = new Set(p.keys), inN = list.filter(a => ks.has(a.key)).length;
      items.push({ label: (inN === list.length ? '✓ ' : '    ') + p.name, sub: true, hint: inN && inN < list.length ? inN + ' of ' + list.length + ' in it' : plural(p.keys.length, 'clip'), act: () => addToPack(p.id, list) });
    });
    if (packs().length) items.push({ sep: true });
    items.push({ label: 'New scene pack …', act: () => newPackAsk(list, o) });
    showMenu(e, items);
  }
  function openPack(id) { S.pkSel = id; setView({ kind: 'pack', id }); }
  function exportPack(p) {
    const list = packClips(p);
    if (!list.length) { toast('“' + p.name + '” has no clips' + (p.keys.length ? ' that are in the library right now' : '') + '.', true); return; }
    const base = p.base && L.fileExists(p.base) ? p.base : null;   // made from a folder: its subfolders + folder settings go along
    createPack(list, {
      name: p.name, base, folders: base ? L.packFolderCfgs(base) : [], tags: p.tags, missing: p.keys.length - list.length,
      done: (res, file) => { p.tags = res.tags; p.file = file; p.exported = Date.now(); L.saveSettings(); }
    });
  }
  async function renamePack(p) {
    const nm = await askText('Rename scene pack', 'Name', p.name);
    if (!nm || !nm.trim()) return;
    p.name = nm.trim();
    L.saveSettings();
    renderCrumb();
    renderPacks();
  }
  async function deletePack(p) {
    const ok = await openModal('Delete scene pack', 'Delete the scene pack <b>' + esc(p.name) + '</b>?<br><span class="hint">Only the list in the Library – the clips and exported .scenepack files stay.</span>',
      [{ label: 'Cancel', value: false }, { label: 'Delete', pri: true, value: true }]);
    if (!ok) return;
    L.settings.packs = packs().filter(x => x !== p);
    L.saveSettings();
    if (S.view.kind === 'pack' && S.view.id === p.id) setView({ kind: 'packs' }); else renderGrid(true);
  }
  function packAct(act) {
    const p = S.view.kind === 'pack' ? packGet(S.view.id) : null;
    if (act === 'list') setView({ kind: 'packs' });
    else if (act === 'new') newPackAsk();
    else if (act === 'import') pickPackFile(null);
    else if (act === 'export' && p) exportPack(p);
    else if (act === 'clean' && p) {
      const n0 = p.keys.length;
      p.keys = p.keys.filter(k => L.get(k));
      L.saveSettings();
      renderGrid(true);
      toast(plural(n0 - p.keys.length, 'clip') + ' that were not found taken out of “' + p.name + '”');
    }
  }
  function packsContext(e) {
    const c = e.target.closest && e.target.closest('.pkc');
    const p = c && packGet(c.dataset.pk);
    if (!p) {
      showMenu(e, [{ label: 'New scene pack …', act: () => newPackAsk() }, { label: 'Import scene pack …', act: () => pickPackFile(null) }]);
      return;
    }
    S.pkSel = p.id;
    $('#packs').querySelectorAll('.pkc').forEach(x => x.classList.toggle('sel', x.dataset.pk === p.id));
    showMenu(e, [
      { label: 'Open', hint: 'double-click', act: () => openPack(p.id) },
      { label: 'Export …', hint: 'to share', act: () => exportPack(p) },
      ...(p.file && L.fileExists(p.file) ? [{ label: 'Show last export in Explorer', act: () => L.reveal(p.file) }] : []),
      { sep: true },
      { label: 'Rename …', act: () => renamePack(p) },
      { label: 'Delete …', hint: 'clips stay', act: () => deletePack(p) }
    ]);
  }
  // the packs as cards: up to 4 clips as the cover
  function renderChars() {
    const el = $('#chars'), bar = $('#chbar');
    const on = S.view.kind === 'chars' && !S.ai && !S.view.refs;
    el.classList.toggle('on', on);
    // the scenes of one character: a chip per episode (folder) – a click jumps there
    const cs = S.ai && S.ai.char ? charEps() : null;
    bar.classList.toggle('on', !!(cs && cs.length > 1));
    bar.innerHTML = cs && cs.length > 1 ? cs.map(x => '<button data-ep="' + x.i + '"' + TIP(x.full) + '>' + esc(x.label) + '<i>' + x.n + '</i></button>').join('') : '';
    if (!on) { if (el.firstChild) el.textContent = ''; return; }
    const q = norm(S.q || '').trim();
    const list = chars().filter(c => !q || norm(c.name).indexOf(q) >= 0);
    const flat = chFlat(), shut = new Set(L.settings.charShut || []);
    // the series made by hand are there while nothing is searched for – also empty, to drop characters onto
    const gs = charGroups(list, !q), many = gs.length > 1 || gs.some(g => g.own);
    const card = c => {
      const refs = c.refs.map(k => L.get(k)).filter(Boolean), pu = charPicUrl(c);
      const cov = pu ? '<img src="' + esc(pu) + '" alt="" draggable="false">' : refs.slice(0, 4).map(a => {
        const t = L.thumbFor(a);
        if (!t && L.thumbState(a) === 'pending') L.prioritize(a);
        return t ? '<img src="' + esc(Core.fileUrl(t.path) + '?v=' + t.v) + '" alt="" draggable="false">' : '<i>' + esc(phLabel(a)) + '</i>';
      }).join('');
      const last = c.last ? plural(c.last.n, 'scene') + (c.last.eps > 1 ? ' in ' + c.last.eps + ' folders' : '') : 'not searched yet';
      return '<div class="card pkc chc" data-ch="' + esc(c.id) + '"' + TIP(c.name + '\nFrom ' + plural(refs.length, 'clip') + ' that show them\nClick: every scene with them · right-click: picture, series, add clips, rename, delete\nDrag: onto the line of a series, or before / after another character (your own order)') + '><div class="th"><div class="pk-cov n' + (pu ? 1 : Math.min(4, refs.length)) + '">' + cov + '</div>' +
        '<span class="b b-type">☺</span><span class="b b-dur">' + refs.length + '</span></div><div class="nm"><b>' + esc(c.name) + '</b><small>' + esc(last + (flat ? ' · ' + charGroup(c) : '')) + '</small></div></div>';
    };
    const head = g => '<div class="chg' + (shut.has(g.g) && !q ? ' shut' : '') + (g.own ? ' own' : '') + '" data-chg="' + esc(g.g) + '"' + TIP('Click: fold / unfold · drop a character here: into this series · right-click: rename, delete, new series') + '><span class="tw">▶</span>' + esc(g.g) +
      ' <span class="hint">' + g.list.length + (g.own && !g.list.length ? ' · drag characters here' : '') + '</span></div>';
    // all side by side – or by series: a line each, folded away on a click (remembered)
    el.innerHTML = '<p class="hint">Click a character: every scene with them. New one: select clips that show someone › right-click › <b>New character from these clips …</b></p>' +
      (flat ? charSorted(list).map(card).join('') : gs.map(g => (many ? head(g) : '') + (many && shut.has(g.g) && !q ? '' : g.list.map(card).join(''))).join(''));
    if (!chars().length) el.innerHTML = '<p class="hint">No characters yet.<br>Select a few clips that show someone (different shots are best) › right-click › <b>New character from these clips …</b><br>Then a click here shows every scene with them (AI).</p>';
    else if (q && !list.length) el.innerHTML = '<p class="hint">No character called “' + esc(S.q) + '”.</p>';
  }
  function renderPacks() {
    renderChars();
    const el = $('#packs');
    const on = S.view.kind === 'packs' && !S.ai;
    el.classList.toggle('on', on);
    if (!on) { if (el.firstChild) el.textContent = ''; return; }
    const q = norm(S.q || '').trim();
    const list = packs().filter(p => !q || norm(p.name + ' ' + (p.by || '') + ' ' + (p.tags || []).join(' ')).indexOf(q) >= 0);
    el.innerHTML = list.map(p => {
      const cl = packClips(p), miss = p.keys.length - cl.length;
      const cov = cl.slice(0, 4).map(a => {
        const t = L.thumbFor(a);
        if (!t && L.thumbState(a) === 'pending') L.prioritize(a);
        return t ? '<img src="' + esc(Core.fileUrl(t.path) + '?v=' + t.v) + '" alt="" draggable="false">' : '<i>' + esc(phLabel(a)) + '</i>';
      }).join('');
      const tip = [p.name, plural(cl.length, 'clip') + (miss ? ' · ' + miss + ' not found' : ''), p.by ? 'by ' + p.by : '', p.exported ? 'Exported ' + new Date(p.exported).toLocaleDateString() : '', 'Double-click: open · right-click: export, rename, delete'].filter(Boolean).join('\n');
      return '<div class="card pkc' + (S.pkSel === p.id ? ' sel' : '') + '" data-pk="' + esc(p.id) + '"' + TIP(tip) + '><div class="th"><div class="pk-cov n' + Math.min(4, cl.length) + '">' + cov + '</div>' +
        '<span class="b b-type">PACK</span><span class="b b-dur">' + cl.length + (miss ? ' ⚠' : '') + '</span></div><div class="nm">' + esc(p.name) + '</div></div>';
    }).join('');
    if (q && !list.length) el.innerHTML = '<p class="hint">No scene pack called “' + esc(S.q) + '”.</p>';
  }
  const packsLater = debounce(() => { if (S.view.kind === 'packs') renderPacks(); }, 400);
  // an imported pack, also as one of my scene packs (imported again: the same one gets the new clips)
  function packFromImport(info, files, dest) {
    const keys = [];
    files.forEach(f => { const a = L.get(Core.normKey(f)); if (a && keys.indexOf(a.key) < 0) keys.push(a.key); });
    if (!keys.length) return null;
    const name = String(info.name || 'Scene pack').trim();
    const lc = name.toLowerCase(), sameName = x => { const n = x.name.toLowerCase(); return n === lc || (n.indexOf(lc + ' (') === 0 && /^ \(\d+\)$/.test(n.slice(lc.length))); };
    let p = packs().find(x => sameName(x) && x.keys.some(k => keys.indexOf(k) >= 0));
    if (p) { keys.forEach(k => { if (p.keys.indexOf(k) < 0) p.keys.push(k); }); L.saveSettings(); }
    else {
      let nm = name, i = 2;
      while (packs().some(x => x.name.toLowerCase() === nm.toLowerCase())) nm = name + ' (' + i++ + ')';
      p = newPackObj(nm, { keys, base: dest, by: info.creator || '', tags: (info.tags || []).slice(), from: 'import' });
    }
    return p;
  }

  /* ---- Color correct (experimental): Levels (Individual Controls) on the selected layers, R/G/B input
     black + white moved to where each channel really starts and ends (0–100 in Lumetri's RGB parade) ---- */
  async function colorCorrect(frameOnly) {
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    if (!L.ff) { ffmpegDialog(); return; }
    const r = await jsx('tfLib_ccFrames', { frame: !!frameOnly, n: 10 });
    if (!r || !r.ok) { toast('Color correct: ' + ((r && r.error) || 'no answer'), true); return; }
    if (!r.items.length) { toast('Select a footage layer in the comp first.', true); return; }
    const items = r.items.filter(x => !x.error);
    const msgs = r.items.filter(x => x.error).map(x => x.layerName + ': ' + x.error);
    if (!items.length) { toast('Color correct – ' + msgs.join(' | '), true); return; }
    toast('Color correct: measuring ' + plural(items.length, 'layer') + ' …');
    const out = [];
    for (const x of items) {
      try {
        const lv = await L.analyzeLevels(x.times.map(t => ccFrame(x, t)));
        out.push({ comp: x.comp, layer: x.layer, lid: x.lid, layerName: x.layerName, lv });
      } catch (e) { msgs.push(x.layerName + ': ' + e.message); }
    }
    if (out.length) {
      const a = await jsx('tfLib_ccApply', { items: out });
      if (!a || !a.ok) { toast('Color correct: ' + ((a && a.error) || 'no answer'), true); return; }
      (a.msgs || []).forEach(m => msgs.push(m));
      if (a.done) {
        const pc = v => Math.round(v * 100);
        const lv = out[0].lv, rng = (c, k) => c + ' ' + pc(lv[k][0]) + '–' + pc(lv[k][1]);
        toast((a.done === 1 ? 'Levels set – ' + [rng('R', 'r'), rng('G', 'g'), rng('B', 'b')].join(' · ') + ' → 0–100' : 'Levels set on ' + plural(a.done, 'layer')) + (msgs.length ? ' (' + msgs.join(' | ') + ')' : ''), false);
        return;
      }
    }
    toast('Color correct – ' + msgs.join(' | '), true);
  }
  // an image sequence: the file of that frame
  function ccFrame(x, t) {
    const base = Core.path.basename(x.path);
    const m = !x.still && /\.(png|jpe?g|tiff?|bmp|exr|tga|dpx|webp)$/i.test(base) ? /^(.*?)(\d+)(\.[^.]+)$/.exec(base) : null;
    if (m) {
      const n = parseInt(m[2], 10) + Math.round(t * (x.fps || 24));
      return { path: Core.path.join(Core.path.dirname(x.path), m[1] + String(n).padStart(m[2].length, '0') + m[3]), t: 0 };
    }
    return { path: x.path, t: x.still ? 0 : t };
  }
  function toolApi() {
    return {
      get L() { return L; }, Core, CEP, jsx, toast, esc, plural, fmtDur, showMenu, openModal, selected, segsFor, OSX, OSXH,
      pickFolder, pickFiles, renderGrid, fmtBytes, openSettings,
      // AE folders for a folder on disk inside the library (null outside it)
      segsForDir: dir => {
        for (const r of L.roots) {
          const rel = Core.path.relative(r.path, dir).replace(/\\/g, '/');
          if (rel === '..' || rel.indexOf('../') === 0 || /^[a-z]:/i.test(rel) || Core.path.isAbsolute(rel)) continue;
          return segsFor({ root: r.path, folder: rel === '' ? '' : rel, type: 'video', ext: 'mp4', name: 'clip' });
        }
        return null;
      },
      installAi: () => window.TFAI && window.TFAI.installDialog(),
      toolShown: tab => markTools(tab),
      jobsChanged: () => renderJobs(),
      onAiChange: () => { L.aiStop(); if (window.TFTools && window.TFTools._T) window.TFTools._T.check = null; status(); renderAiButton(); }
    };
  }

  /* ---- Hidden clips: not shown in the grid, the counts, search and AI results – the file stays where it is.
     "N hidden" in the status bar shows them dimmed for a while, to bring one back (Show again). ---- */
  function setHidden(list, on) {
    if (!list.length) return;
    L.setInfo(list, { hidden: on });
    if (on && !S.showHidden) list.forEach(a => S.sel.delete(a.key));
    renderTree();
    renderGrid(true);
    toast(on ? plural(list.length, 'clip') + ' hidden' + (S.showHidden ? '' : ' – “hidden” in the status bar shows ' + (list.length === 1 ? 'it' : 'them')) : plural(list.length, 'clip') + ' shown again');
  }
  function setShowHidden(on) {
    S.showHidden = !!on;
    renderTree();
    renderGrid(true);
  }
  function toggleFav(list) {
    L.toggleFav(list);
    list.forEach(a => refreshCard(a.key));
    renderTreeCounts();
    if (S.view.kind === 'fav') renderGrid(true);
  }

  function addMenuItems() {
    const dir = currentDir();
    return [
      { label: 'Add files …', hint: dir ? '' : 'pick a folder', act: () => addFiles(dir), dis: !dir },
      { label: 'New folder …', act: () => newFolder(dir), dis: !dir },
      { label: 'Open current folder in Explorer', act: () => L.openFolder(dir), dis: !dir },
      { sep: true },
      { label: 'Add library folder …', act: addLibrary }
    ];
  }

  function runAct(act) {
    const dir = currentDir();
    if (act === 'addLib') addLibrary();
    else if (act === 'newVf') newVfAsk(null);
    else if (act === 'addFiles') addFiles(dir);
    else if (act === 'openFolder' && dir) L.openFolder(dir);
    else if (act === 'showHidden') setShowHidden(true);
    else if (act === 'starter') makeStarter();
  }
  /* A starter library: a few overlays made here with ffmpeg (core.js: makeStarter), in Documents – added as a
     library folder. Its folders are set up (blend mode, scale, length), so adding a clip shows what those do. */
  async function makeStarter() {
    if (S.starter) return;
    if (!L.ff) { toast('The starter library is made with ffmpeg – get ffmpeg first, then click again.', true); ffmpegDialog(); return; }
    const dir = L.starterDir();
    S.starter = 'starting …';
    renderEmpty();
    try {
      const r = await L.makeStarter(dir, (i, n, name) => { S.starter = i + ' / ' + n + ' · ' + name; if (!L.settings.roots.length) renderEmpty(); });
      const isNew = L.addRoot(dir);
      S.starter = '';
      setView({ kind: 'folder', rootPath: dir, rel: '' });
      await L.scanAll();
      toast('Starter library: ' + plural(r.files, 'clip') + (isNew ? '' : ' (it was a library folder already)') + ' – in ' + dir + '. Your own folders: + Add library folder.');
      blog('starter library made: ' + r.made + ' new of ' + r.files + ' in ' + dir);
    } catch (e) { S.starter = ''; toast('Starter library: ' + e.message, true); }
    S.starter = '';
    renderEmpty();
  }

  /* ================= Menu ================= */
  function showMenu(at, items) {
    const m = $('#menu');
    m.innerHTML = '';
    items.forEach(it => {
      const d = document.createElement('div');
      if (it.sep) d.className = 'ms';
      else if (it.head) { d.className = 'mh'; d.textContent = OSX(it.head); }
      else if (it.row) {
        d.className = 'mi mrow';
        d.innerHTML = '<span>' + esc(OSX(it.label)) + '</span><span class="opts"></span>';
        it.row.forEach(o => {
          const b = document.createElement('b');
          b.className = (o.cls || '') + (o.on ? ' on' : '');
          b.textContent = o.t || '';
          if (o.tip) b.title = o.tip;
          if (o.color) b.style.background = o.color;
          b.addEventListener('click', ev => { ev.stopPropagation(); closeMenu(); blog('menu: ' + it.label + ' ' + (o.tip || o.t || '')); o.act(); });
          d.lastChild.appendChild(b);
        });
      }
      else {
        d.className = 'mi' + (it.dis ? ' dis' : '') + (it.sub ? ' sub' : '') + (it.cls ? ' ' + it.cls : '');
        d.innerHTML = '<span>' + esc(OSX(it.label)) + '</span>' + (it.hint ? '<span class="k">' + esc(OSX(it.hint)) + '</span>' : '');
        d.addEventListener('click', () => { closeMenu(); blog('menu: ' + it.label + ' (' + S.sel.size + ' selected)'); it.act(); });
      }
      m.appendChild(d);
    });
    // taller than the panel (e.g. many render layers): it scrolls
    m.style.maxHeight = Math.max(120, zx(window.innerHeight) - 8) + 'px';
    m.style.overflowY = 'auto';
    m.scrollTop = 0;
    m.classList.add('on');
    let x, y;
    if (at && at.getBoundingClientRect) { const r = at.getBoundingClientRect(); x = zx(r.right) - m.offsetWidth; y = zx(r.bottom) + 4; }
    else { x = zx(at.clientX); y = zx(at.clientY); }
    x = Math.max(4, Math.min(x, zx(window.innerWidth) - m.offsetWidth - 4));
    y = Math.max(4, Math.min(y, zx(window.innerHeight) - m.offsetHeight - 4));
    m.style.left = x + 'px';
    m.style.top = y + 'px';
  }
  function closeMenu() { $('#menu').classList.remove('on'); }

  /* ================= Drop-down lists =================
     A <select>'s list opens as the panel's own list right under it. Chromium's own list lands elsewhere on the screen
     in After Effects (a docked panel on a scaled 4K monitor, several monitors: at the top of the window). The <select>
     stays what it is – its value, the change event, arrow keys – only the list is ours. */
  const DD = { box: null, sel: null, items: [], hi: -1, find: '', findT: 0 };
  function ddClose(focus) {
    if (!DD.box) return;
    const s = DD.sel;
    DD.box.remove();
    DD.box = null; DD.sel = null; DD.items = []; DD.hi = -1;
    if (s) { s.classList.remove('dd-open'); if (focus) { try { s.focus({ preventScroll: true }); } catch (e) { s.focus(); } } }
  }
  function ddPick(i) {
    const s = DD.sel, it = DD.items[i];
    if (!s || !it || it.dis) return;
    ddClose(true);
    if (s.selectedIndex === it.idx) return;
    s.selectedIndex = it.idx;
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function ddHi(i, scroll) {
    if (!DD.box) return;
    DD.hi = i;
    $$('.ddo', DD.box).forEach(el => el.classList.toggle('hi', +el.dataset.i === i));
    const el = DD.box.querySelector('.ddo[data-i="' + i + '"]');
    if (el && scroll) {
      if (el.offsetTop < DD.box.scrollTop) DD.box.scrollTop = el.offsetTop - 4;
      else if (el.offsetTop + el.offsetHeight > DD.box.scrollTop + DD.box.clientHeight) DD.box.scrollTop = el.offsetTop + el.offsetHeight - DD.box.clientHeight + 4;
    }
  }
  function ddOpen(s) {
    ddClose();
    if (!s || s.disabled) return;
    const items = [];
    let html = '';
    const add = o => {
      if (o.hidden || o.style.display === 'none') return;
      // a disabled line of dashes is how a list sets groups apart
      if (o.disabled && /^[─—–-]{3,}$/.test(o.text.trim())) { html += '<div class="dds"></div>'; return; }
      const i = items.length;
      items.push({ idx: o.index, dis: o.disabled, t: o.text.trim().toLowerCase() });
      html += '<div class="ddo' + (o.disabled ? ' dis' : '') + (o.index === s.selectedIndex ? ' on' : '') + '" data-i="' + i + '">' + esc(o.text) + '</div>';
    };
    Array.from(s.children).forEach(c => {
      if (c.tagName === 'OPTGROUP') { html += c.label ? '<div class="ddg">' + esc(c.label) + '</div>' : '<div class="dds"></div>'; Array.from(c.children).forEach(add); }
      else if (c.tagName === 'OPTION') add(c);
    });
    if (!items.length) return;
    const box = document.createElement('div');
    box.className = 'ddl';
    box.innerHTML = html;
    box.style.fontSize = getComputedStyle(s).fontSize;
    document.body.appendChild(box);
    DD.box = box; DD.sel = s; DD.items = items;
    s.classList.add('dd-open');
    // under the field, as wide as it – above it when there is more room there
    const r = s.getBoundingClientRect(), W = zx(window.innerWidth), H = zx(window.innerHeight);
    const top = zx(r.top), bot = zx(r.bottom), below = H - bot - 6, above = top - 6;
    box.style.minWidth = Math.max(80, zx(r.width)) + 'px';
    box.style.maxWidth = Math.max(zx(r.width), Math.min(420, W - 8)) + 'px';
    const h = box.offsetHeight, up = h > below && above > below;
    box.style.maxHeight = Math.max(80, up ? above : below) + 'px';
    box.style.top = (up ? Math.max(4, top - 2 - Math.min(h, above)) : bot + 2) + 'px';
    box.style.left = Math.max(4, Math.min(zx(r.left), W - box.offsetWidth - 4)) + 'px';
    const cur = items.findIndex(x => x.idx === s.selectedIndex);
    ddHi(cur, false);
    const onEl = box.querySelector('.ddo.on');
    if (onEl) box.scrollTop = Math.max(0, onEl.offsetTop - box.clientHeight / 2 + onEl.offsetHeight / 2);
    box.addEventListener('mousedown', e => e.preventDefault());   // the field keeps the focus
    box.addEventListener('click', e => { const o = e.target.closest('.ddo'); if (o) ddPick(+o.dataset.i); });
    box.addEventListener('mousemove', e => { const o = e.target.closest('.ddo'); if (o && +o.dataset.i !== DD.hi) ddHi(+o.dataset.i, false); });
  }
  function ddKey(e) {
    const n = DD.items.length, step = d => { let i = DD.hi; for (let k = 0; k < n; k++) { i = Math.max(0, Math.min(n - 1, i + d)); if (!DD.items[i].dis) break; } return i; };
    const k = e.key;
    if (k === 'Escape' || k === 'Tab') { e.preventDefault(); e.stopPropagation(); ddClose(true); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); if (e.altKey) { ddPick(DD.hi); return; } ddHi(DD.hi < 0 ? step(1) : step(k === 'ArrowDown' ? 1 : -1), true); return; }
    if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); e.stopPropagation(); ddHi(step(k === 'PageDown' ? 8 : -8), true); return; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); e.stopPropagation(); DD.hi = k === 'Home' ? -1 : n; ddHi(step(k === 'Home' ? 1 : -1), true); return; }
    if (k === 'Enter' || k === ' ' || k === 'F4') { e.preventDefault(); e.stopPropagation(); if (DD.hi >= 0) ddPick(DD.hi); else ddClose(true); return; }
    // typing: the next entry that starts with it
    if (k.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation();
      const now = Date.now();
      DD.find = now - DD.findT < 800 ? DD.find + k.toLowerCase() : k.toLowerCase();
      DD.findT = now;
      for (let j = 1; j <= n; j++) {
        const i = (DD.hi + (DD.find.length > 1 ? 0 : 1) + j - 1 + n) % n;
        if (!DD.items[i].dis && DD.items[i].t.indexOf(DD.find) === 0) { ddHi(i, true); break; }
      }
    }
  }
  function initDropdowns() {
    document.addEventListener('mousedown', e => {
      const s = e.target && e.target.closest ? e.target.closest('select') : null;
      if (DD.box && DD.box.contains(e.target)) return;
      const same = !!s && s === DD.sel;
      if (DD.box) ddClose();
      if (!s || s.multiple || s.size > 1 || e.button !== 0) return;
      e.preventDefault();               // no list of Chromium's own
      if (same || s.disabled) return;   // a second click on the field closes it
      try { s.focus({ preventScroll: true }); } catch (x) { s.focus(); }
      ddOpen(s);
    }, true);
    document.addEventListener('keydown', e => {
      if (DD.box) { ddKey(e); return; }
      const s = e.target;
      if (!s || s.tagName !== 'SELECT' || s.multiple || s.size > 1) return;
      if ((e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) || e.key === 'F4' || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ddOpen(s); }
    }, true);
    // scrolled, resized, the panel lost the focus: the list closes (it would hang in the air)
    document.addEventListener('scroll', e => { if (DD.box && !(e.target && e.target.nodeType === 1 && DD.box.contains(e.target))) ddClose(); }, true);
    window.addEventListener('resize', () => ddClose());
    window.addEventListener('blur', () => ddClose());
  }
  const menuOpen = () => $('#menu').classList.contains('on');

  /* ================= Dialogs ================= */
  let modalResolve = null;
  function openModal(title, body, buttons, onOpen) {
    blog('dialog: ' + String(title).replace(/<[^>]*>/g, ''));
    return new Promise(resolve => {
      const md = $('#modal');
      md.innerHTML = '<div class="dlg"><h2>' + title + '</h2><div class="dbody">' + OSXH(body) + '</div><div class="ft"></div></div>';
      const ft = $('.ft', md);
      (buttons || [{ label: 'Close', value: true, pri: true }]).forEach(b => {
        const btn = document.createElement('button');
        btn.className = 'btn' + (b.pri ? ' pri' : '');
        btn.textContent = OSX(b.label);
        if (b.id) btn.id = b.id;
        btn.addEventListener('click', () => {
          if (b.click) { b.click(md, btn); return; }
          closeModal(typeof b.value === 'function' ? b.value(md) : b.value);
        });
        ft.appendChild(btn);
      });
      md.classList.add('on');
      md.onmousedown = e => { if (e.target === md && !md._busy) closeModal(null); };
      modalResolve = resolve;
      if (onOpen) onOpen(md);
    });
  }
  function closeModal(v) {
    const md = $('#modal');
    if (md._cleanup) { try { md._cleanup(); } catch (e) { /* ignore */ } md._cleanup = null; }
    md.classList.remove('on');
    md.innerHTML = '';
    md._busy = false;
    const r = modalResolve;
    modalResolve = null;
    if (r) r(v === undefined ? null : v);
  }
  const modalOpen = () => $('#modal').classList.contains('on');

  async function askText(title, label, def) {
    const v = await openModal(esc(title),
      '<div class="fr"><label>' + esc(label) + '</label><input id="askIn" type="text" value="' + esc(def || '') + '"></div>',
      [{ label: 'Cancel', value: null }, { label: 'OK', pri: true, value: md => $('#askIn', md).value }],
      md => {
        const i = $('#askIn', md);
        i.focus(); i.select();
        i.addEventListener('keydown', e => { if (e.key === 'Enter') closeModal(i.value); });
      });
    return v === null ? null : String(v).trim();
  }

  function pickFolder(title) {
    const r = CEP.openDialog(false, true, title);
    if (r === null) return askText(title, 'Path');
    return Promise.resolve(r[0] || null);
  }
  /* Files: the modern Windows dialog (Explorer style – CEP's own one is the old Windows-95 style), else CEP's.
     o: { multi, filter: [[label, 'mp4;mov']], dir } -> [paths] */
  async function openFiles(title, o) {
    o = o || {};
    const r = await L.fileDialog({ title, multi: o.multi !== false, filter: o.filter, dir: o.dir || L.settings.lastFileDir || '' });
    if (r) {
      if (r[0]) { L.settings.lastFileDir = Core.path.dirname(r[0]); L.saveSettings(); }
      return r;
    }
    const c = CEP.openDialog(o.multi !== false, false, title, '', (o.filter || []).reduce((t, f) => t.concat(String(f[1]).split(';')), []));
    if (c === null) { const p = await askText(title, 'Path'); return p ? [p] : []; }
    return c;
  }
  // "Save as": the modern Windows dialog, else CEP's – the path or ''
  async function saveFileAs(title, file, filter, ext) {
    const r = await L.fileDialog({ title, save: true, dir: Core.path.dirname(file), name: Core.path.basename(file), filter, ext, noAll: true });
    if (r) return r[0] || '';
    return CEP.saveDialog(title, Core.path.dirname(file), [ext], Core.path.basename(file)) || '';
  }
  const MEDIA_FILTER = [['Videos, pictures and sounds', Core.TYPES.video.concat(Core.TYPES.image, Core.TYPES.audio, ['gif', 'webp']).join(';')]];
  function pickFiles(title, filter) { return openFiles(title, { filter: filter === undefined ? MEDIA_FILTER : filter }); }

  /* ---- library folders: add (with options) / remove (deletes the thumbnails) ---- */
  async function addFolderOptions(p) {
    const s = L.settings;
    const name = Core.path.basename(String(p).replace(/[\\/]+$/, '')) || p;
    let subs = 0;
    try { subs = L.subdirCount(p); } catch (e) { /* ignore */ }
    const mode = s.newFolderThumbs || 'fast';
    const radio = (v, label, hint) => '<label class="schk radio"><input type="radio" name="nfT" value="' + v + '"' + (v === mode ? ' checked' : '') + '><span>' + label + ' <span class="hint">' + hint + '</span></span></label>';
    return openModal('Add library folder · <em>' + esc(name) + '</em>',
      '<p class="hint mono">' + esc(p) + '</p>' +
      '<label class="schk"' + TIP('Off: only the files directly in this folder are used, its subfolders are ignored.') + '><input type="checkbox" id="nfSub" checked><span>Include subfolders' + (subs ? ' <span class="hint">(' + subs + ')</span>' : '') + '</span></label>' +
      '<h3>Thumbnails</h3>' +
      radio('fast', 'Create now', '– fastest, uses all CPU cores') +
      radio('slow', 'In the background', '– one file at a time, low priority') +
      radio('later', 'Later', '– only for what you scroll to; start any time with right-click on the folder') +
      '<p class="hint">You can pause or stop it at the bottom of the panel.</p>',
      [{ label: 'Cancel', value: null }, {
        label: 'Add', pri: true, value: md => ({ scan: $('#nfSub', md).checked, thumbs: (md.querySelector('input[name=nfT]:checked') || {}).value || 'fast' })
      }]);
  }
  async function addLibrary() {
    const p = await pickFolder('Choose library folder');
    if (!p) return;
    if (L.settings.roots.some(r => Core.normKey(r) === Core.normKey(p))) { toast('Already in the list.'); return; }
    const o = await addFolderOptions(p);
    if (!o) return;
    L.addRoot(p, o);
    setView({ kind: 'folder', rootPath: p, rel: '' });
    await L.scanAll();
  }
  async function dropRoot(root) {
    L.removeRoot(root);
    if (S.view.rootPath === root) S.view = { kind: 'all' };
    if (S.ai) S.ai = null;
    await L.scanAll();
    render();
  }
  /* The folder was moved or renamed (or the drive has another letter): point the library at where it is now.
     Tags, ratings, favorites, My folders, scene packs and – with the thumbnails in the central folder – thumbnails
     and the AI index come along. */
  async function relocateLibrary(root) {
    const name = Core.path.basename(String(root).replace(/[\\/]+$/, '')) || root;
    const p = await pickFolder('Where is “' + name + '” now?');
    if (!p) return false;
    if (Core.normKey(p) === Core.normKey(root)) { toast('That is where the folder is already.'); return false; }
    // the same folder? a look at what is in it
    let hint = '';
    try {
      const r = L.roots.find(x => x.path === root);
      const had = r && r.tree ? r.tree.children.map(c => c.name) : [];
      const now = new Set((L.dirNames(p) || []).map(x => x.toLowerCase()));
      const hit = had.filter(n => now.has(n.toLowerCase())).length;
      if (had.length && !hit) hint = '<p class="hint bad">None of the ' + plural(had.length, 'subfolder') + ' the library knows from “' + esc(name) + '” is in there. Tags and thumbnails only fit when the folders and files inside have the names they had.</p>';
    } catch (e) { /* can't look: ask anyway */ }
    const ok = await openModal('“' + esc(name) + '” is here now?',
      '<p class="hint mono">' + esc(root) + '</p><p>→</p><p class="hint mono">' + esc(p) + '</p>' + hint +
      '<p>The library points at the new place. <b>Tags, ratings, labels, favorites, My folders and scene packs stay</b>, thumbnails and the AI index too. Nothing in the folder is changed.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Use this folder', pri: true, value: true }]);
    if (!ok) return false;
    try {
      const r = await L.relocateRoot(root, p);
      S.view = L.settings.lastView || { kind: 'all' };
      S.fsel = new Set(); S.sel.clear(); S.ai = null;
      render();
      toast('“' + name + '” is now ' + p + (r.cache ? '' : ' – its thumbnails are made again'));
      return true;
    } catch (e) { toast('Could not change the folder: ' + e.message, true); return false; }
  }
  async function exportInfoAsk() {
    const d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const file = await saveFileAs('Save tags and ratings', Core.path.join(L.settings.lastFileDir || L.dir, 'Library tags ' + stamp + '.json'), [['Tags and ratings', 'json']], 'json');
    if (!file) return;
    try { const r = L.exportInfo(file); toast('Saved: tags, ratings, labels and favorites of ' + plural(r.clips, 'clip') + ' → ' + Core.path.basename(file)); }
    catch (e) { toast('Saving failed: ' + e.message, true); }
  }
  async function importInfoAsk() {
    const f = await openFiles('Tags and ratings from a file', { multi: false, filter: [['Tags and ratings', 'json']] });
    if (!f[0]) return;
    try {
      const r = L.importInfo(f[0]);
      render(true);
      toast(plural(r.clips, 'clip') + ' taken over' + (r.found < r.clips ? ' (' + (r.clips - r.found) + ' of them are not in the library right now)' : '') +
        (r.skipped.length ? ' – no library folder here for: ' + r.skipped.join(', ') : ''), !r.clips && r.skipped.length > 0);
    } catch (e) { toast('Could not read the file: ' + e.message, true); }
  }

  async function removeLibrary(root) {
    const name = Core.path.basename(String(root).replace(/[\\/]+$/, '')) || root;
    const ok = await openModal('Remove “' + esc(name) + '”?',
      '<p class="hint mono">' + esc(root) + '</p>' +
      '<p>The folder is removed from the library and its <b>thumbnails, frame strips, preview videos and AI index are deleted</b> <span class="hint" id="rmSize"></span>.</p>' +
      '<p class="hint">Your files in the folder are not touched.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Remove', pri: true, value: true }],
      md => { L.cacheSizeAsync(root).then(n => { const el = $('#rmSize', md); if (el) el.textContent = '(' + fmtBytes(n) + ')'; }).catch(() => {}); });
    if (!ok) return;
    await dropRoot(root);
    toast('“' + name + '” removed');
  }

  /* ---- "Subfolders" chip: show the content of subfolders – remembered per folder, inherited by its subfolders ---- */
  function subOn(v) {
    v = v || S.view;
    if (!v || v.kind !== 'folder') return true;
    const k = Core.normKey(v.rootPath);
    let rel = v.rel || '';
    for (;;) {
      const x = L.settings.subView[k + '|' + rel];
      if (x !== undefined) return !!x;
      if (!rel) return true;
      rel = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '';
    }
  }
  function setSubOn(on) {
    const v = S.view;
    if (v.kind !== 'folder') return;
    const k = Core.normKey(v.rootPath);
    L.settings.subView[k + '|' + (v.rel || '')] = !!on;
    L.saveSettings();
    renderGrid();
  }
  function syncSubChip() {
    const r = $('#rec');
    const folder = S.view.kind === 'folder';
    r.checked = subOn();
    r.disabled = !folder;
    $('#recLbl').classList.toggle('dis', !folder);
  }

  /* ---- thumbnail progress (status bar): pause / fast-slow / stop ---- */
  function fmtN(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fmtEta(s) {
    if (!s || !isFinite(s)) return '';
    if (s < 60) return '< 1 min';
    if (s < 3600) return Math.round(s / 60) + ' min';
    return Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min';
  }
  function renderProgress(p) {
    const box = $('#stProg');
    const on = p.thumbsLeft > 0;
    box.classList.toggle('on', on);
    box.classList.toggle('paused', !!p.paused);
    document.body.classList.toggle('thumbing', on);
    if (!on) return;
    const pct = p.total ? Math.min(100, p.done / p.total * 100) : 0;
    $('#pgTxt').innerHTML = '<span class="pgL">' + (p.paused ? 'Paused ' : 'Thumbnails ') + '</span>' + fmtN(p.done) + ' / ' + fmtN(p.total) +
      (!p.paused && p.eta ? '<span class="pgE"> · ' + fmtEta(p.eta) + '</span>' : '');
    box.dataset.tip = (p.paused ? 'Paused – ' : 'Creating thumbnails – ') + fmtN(p.done) + ' of ' + fmtN(p.total) + ' done' + (p.eta ? ', about ' + fmtEta(p.eta) + ' left' : '');
    $('#pgBar i').style.width = pct.toFixed(1) + '%';
    const pb = $('#pgPause');
    pb.textContent = p.paused ? '▶' : '❚❚';
    pb.dataset.tip = p.paused ? 'Continue' : 'Pause (what is running finishes, nothing new starts)';
    const sb = $('#pgSpeed');
    sb.textContent = p.slow ? 'Background' : 'Fast';
    sb.dataset.tip = p.slow ? 'Running slowly in the background (one file, low priority). Click: fast' : 'Running fast (all cores). Click: slowly in the background so you can keep working';
  }
  function bindProgress() {
    $('#pgPause').addEventListener('click', () => { if (L.paused) L.resume(); else L.pause(); status(); });
    $('#pgSpeed').addEventListener('click', () => {
      const to = L.progress().slow ? 'fast' : 'slow';
      L.settings.roots.forEach(r => { if (L.rootOpt(r).thumbs !== 'later') L.setRootOpt(r, { thumbs: to }); });
      L.paused = false;
      L.queueAll();
      status();
    });
    $('#pgStop').addEventListener('click', () => {
      L.stopThumbs();
      status();
      toast('Stopped. Continue any time: right-click a library folder › Thumbnails.');
    });
  }

  /* ---- AI search: which folders – the same tree as the left bar (folders inside folders, AE names) ---- */
  const scopeKey = (root, rel) => Core.normKey(root) + '|' + rel;
  function scopeNode(x) {
    const i = x.indexOf('|'), k = x.slice(0, i), rel = x.slice(i + 1);
    const r = L.roots.find(rr => Core.normKey(rr.path) === k);
    return r ? { root: r.path, rel, name: rel ? folderLabel(r.path, rel, rel.split('/').pop()) : folderLabel(r.path, '', r.name) } : null;
  }
  function aiScopeLabel(list) {
    const sc = list || L.settings.aiScope || [];
    if (!sc.length) return 'all folders';
    const names = sc.map(x => { const n = scopeNode(x); return n ? n.name : '?'; });
    return names.length <= 2 ? names.join(', ') : names.length + ' folders';
  }
  // what the search really looks in: every picked folder with all folders shown inside it in the left bar
  function aiScopeKeys(list) {
    const sc = list || L.settings.aiScope || [];
    if (!sc.length) return [];
    const out = new Set(), v = vtree();
    sc.forEach(x => {
      const n = scopeNode(x);
      if (!n) return;
      vDescendants(fk(n.root, n.rel)).forEach(d => { const y = v.nodes.get(d); if (y) out.add('=' + scopeKey(y.root, y.n.rel)); });
    });
    return Array.from(out);
  }
  /* o (characters have their own): { get: () => keys, set: keys => …, ok: () => … } – else the AI search's */
  function openAiScope(anchor, o) {
    o = o || { get: () => L.settings.aiScope || [], set: keys => { L.settings.aiScope = keys; }, ok: () => { if (S.ai) runAiSearch(S.ai.query ? '' : S.ai.q, S.ai.query, S.ai.query ? S.ai.q : undefined); else $('#q').focus(); } };
    const pop = $('#pop');
    const sc = new Set(o.get());
    const v = vtree(), memo = new Map();
    const picked = k => { const y = v.nodes.get(k); return !!y && sc.has(scopeKey(y.root, y.n.rel)); };
    const below = k => { for (const d of vDescendants(k)) if (d !== k && picked(d)) return true; return false; };
    let h = '<label class="schk"><input type="checkbox" data-all="1"' + (sc.size ? '' : ' checked') + '><span><b>Everything</b></span></label><div class="ms"></div><div class="plist sctree">';
    const walk = (k, d) => {
      const x = v.nodes.get(k);
      if (!x) return;
      const kids = vChildren(k), open = kids.length && (d === 0 && kids.length <= 12 || below(k));
      h += '<div class="scn" style="padding-left:' + (d * 14) + 'px"><span class="tw' + (open ? ' open' : '') + '">' + (kids.length ? '▶' : '') + '</span>' +
        '<label class="schk"><input type="checkbox" data-k="' + esc(scopeKey(x.root, x.n.rel)) + '"' + (picked(k) ? ' checked' : '') + '><span>' + esc(folderLabel(x.root, x.n.rel, x.n.rel ? x.n.name : (L.roots.find(r => r.path === x.root) || {}).name || x.n.name)) + ' <span class="hint">' + vTotal(k, memo) + '</span></span></label></div>';
      if (kids.length) { h += '<div class="sck"' + (open ? '' : ' hidden') + '>'; kids.forEach(c => walk(c, d + 1)); h += '</div>'; }
    };
    L.roots.forEach(r => { if (r.tree && !v.moved.has(fk(r.path, ''))) walk(fk(r.path, ''), 0); });
    h += '</div><div class="row" style="justify-content:flex-end"><button class="btn sm pri" data-ok="1">Search</button></div>';
    pop.innerHTML = h;
    pop.classList.add('on');
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(6, Math.min(zx(r.left), zx(window.innerWidth) - pop.offsetWidth - 6)) + 'px';
    pop.style.top = Math.min(zx(r.bottom) + 4, zx(window.innerHeight) - pop.offsetHeight - 6) + 'px';
    const save = () => {
      const keys = $$('input[data-k]', pop).filter(i => i.checked).map(i => i.dataset.k);
      o.set(keys);
      L.saveSettings();
      $('input[data-all]', pop).checked = !keys.length;
      renderCrumb();
    };
    pop.onchange = e => {
      if (e.target.dataset.all) { if (e.target.checked) $$('input[data-k]', pop).forEach(i => { i.checked = false; }); }
      save();
    };
    pop.onclick = e => {
      const tw = e.target.closest('.scn .tw');
      if (tw && tw.textContent) { const kids = tw.parentNode.nextElementSibling; if (kids && kids.classList.contains('sck')) { kids.hidden = !kids.hidden; tw.classList.toggle('open', !kids.hidden); } return; }
      if (e.target.closest('[data-ok]')) { closePop(); o.ok(); }
    };
  }
  function closePop() { const p = $('#pop'); if (p) p.classList.remove('on'); }

  // clips with a single frame (left over from cutting into scenes) in these folders and all shown inside them
  async function deleteOneFrame(folders) {
    const keys = new Set();
    folders.forEach(f => vDescendants(fk(f.root, f.rel)).forEach(k => keys.add(k)));
    const assets = L.assets.filter(a => a.type === 'video' && keys.has(fk(aRoot(a), aRel(a))));
    if (!assets.length) { toast('No videos in there.'); return; }
    toast('Looking at ' + plural(assets.length, 'video') + ' …');
    const found = await L.oneFrameClips(assets);
    const where = folders.length > 1 ? folders.length + ' folders' : '“' + folderLabel(folders[0].root, folders[0].rel, diskName(folders[0].root, folders[0].rel)) + '”';
    if (!found.length) { toast('No 1-frame clips in ' + where + '.'); return; }
    const inAe = found.filter(x => S.inProj.has(x.a.key)).length;
    const names = found.slice(0, 14).map(x => esc(x.a.name)).join('<br>') + (found.length > 14 ? '<br>… and ' + (found.length - 14) + ' more' : '');
    const v = await openModal('Delete 1-frame clips',
      '<p>' + plural(found.length, 'clip') + ' in ' + esc(where) + ' ' + (found.length > 1 ? 'have' : 'has') + ' only a single frame:</p>' +
      '<p class="hint mono" style="max-height:180px;overflow:auto">' + names + '</p>' +
      '<p class="hint">' + (BIN ? 'They go to the ' + BIN + '.' : 'They are deleted.') + ' The other clips keep their names.' +
      (inAe ? ' <b class="bad">' + inAe + ' of them ' + (inAe > 1 ? 'are' : 'is') + ' used in the open After Effects project</b> and will be missing there.' : '') + '</p>',
      [{ label: 'Select them', value: 'sel' }, { label: 'Cancel', value: false }, { label: 'Delete', pri: true, value: true }]);
    if (v === 'sel') {
      // show them: the folder with its subfolders, the 1-frame clips selected
      const f = folders[0];
      setView({ kind: 'folder', rootPath: f.root, rel: f.rel });
      S.sel.clear();
      found.forEach(x => S.sel.add(x.a.key));
      paintSel(); status();
      const i = S.list.findIndex(a => S.sel.has(a.key));
      if (i >= 0) ensureVisible(i);
      return;
    }
    if (!v) return;
    const n = await L.trashFiles(found.map(x => x.a.path));
    toast(plural(n, 'clip') + (BIN ? ' moved to the ' + BIN : ' deleted') + (n < found.length ? ' · ' + (found.length - n) + ' could not be removed (open in another program?)' : ''), n < found.length);
    L.scanAll();
  }
  // clips that are black, white or one flat color all through (from the brightness of their hover strip)
  async function findBlank(folders) {
    const keys = new Set();
    folders.forEach(f => vDescendants(fk(f.root, f.rel)).forEach(k => keys.add(k)));
    const assets = L.assets.filter(a => (a.type === 'video' || a.type === 'sequence') && keys.has(fk(aRoot(a), aRel(a))));
    if (!assets.length) { toast('No videos in there.'); return; }
    const noStrip = assets.filter(a => !L.stripFor(a)).length, todo = assets.filter(lumWanted);
    if (todo.length) {
      toast('Looking at ' + plural(todo.length, 'clip') + ' …');
      await Promise.all(todo.map(a => lumMeasure(a).then(r => { if (r) L.setLum(a, r); })));
    }
    const found = assets.filter(a => blankKind(a)), where = folders.length > 1 ? folders.length + ' folders' : '“' + folderLabel(folders[0].root, folders[0].rel, diskName(folders[0].root, folders[0].rel)) + '”';
    const miss = noStrip ? ' (' + plural(noStrip, 'clip') + ' without a hover strip yet – not looked at)' : '';
    if (!found.length) { toast('No black or empty clips in ' + where + '.' + miss); return; }
    const kind = { black: 'black', white: 'white', flat: 'one color' };
    const inAe = found.filter(a => S.inProj.has(a.key)).length;
    const names = found.slice(0, 14).map(a => esc(a.name) + ' <span class="hint">· ' + kind[blankKind(a)] + '</span>').join('<br>') + (found.length > 14 ? '<br>… and ' + (found.length - 14) + ' more' : '');
    const v = await openModal('Black / empty clips',
      '<p>' + plural(found.length, 'clip') + ' in ' + esc(where) + ' ' + (found.length > 1 ? 'are' : 'is') + ' black, white or one color all the way through' + esc(miss) + ':</p>' +
      '<p class="hint mono" style="max-height:180px;overflow:auto">' + names + '</p>' +
      '<p class="hint"><b>Hide</b> keeps the files (right-click › Show again brings them back). <b>Delete</b>: ' + (BIN ? 'to the ' + BIN + '.' : 'deleted.') +
      (inAe ? ' <b class="bad">' + inAe + ' of them ' + (inAe > 1 ? 'are' : 'is') + ' used in the open After Effects project.</b>' : '') + '</p>',
      [{ label: 'Select them', value: 'sel' }, { label: 'Cancel', value: false }, { label: 'Hide them', value: 'hide' }, { label: 'Delete', pri: true, value: true }]);
    if (v === 'sel') {
      const f = folders[0];
      setView({ kind: 'folder', rootPath: f.root, rel: f.rel });
      S.sel.clear(); found.forEach(a => S.sel.add(a.key));
      paintSel(); status();
      const i = S.list.findIndex(a => S.sel.has(a.key));
      if (i >= 0) ensureVisible(i);
      return;
    }
    if (v === 'hide') { setHidden(found, true); return; }
    if (!v) return;
    const n = await L.trashFiles(found.map(a => a.path));
    toast(plural(n, 'clip') + (BIN ? ' moved to the ' + BIN : ' deleted') + (n < found.length ? ' · ' + (found.length - n) + ' could not be removed (open in another program?)' : ''), n < found.length);
    L.scanAll();
  }
  async function newFolder(dir) {
    if (!dir) { toast('Pick a folder on the left first.', true); return; }
    const n = await askText('New folder', 'Name', '');
    if (!n) return;
    try { await L.mkdir(dir, n); await L.scanAll(); toast('Folder created'); }
    catch (e) { toast(e.message, true); }
  }
  async function addFiles(dir) {
    if (!dir) { toast('Pick a folder on the left first.', true); return; }
    const files = await pickFiles('Add files to the library');
    if (!files || !files.length) return;
    try {
      const done = await L.copyInto(files.map(p => ({ path: p })), dir);
      toast(plural(done.length, 'file') + ' added');
      await L.scanAll();
    } catch (e) { toast('Copy failed: ' + e.message, true); }
  }

  function opt(list, cur, inheritLabel) {
    let h = inheritLabel !== undefined ? '<option value="">' + esc(inheritLabel) + '</option>' : '';
    list.forEach(o => { h += '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; });
    return h;
  }

  async function folderSettings(root, rel) {
    const node = findNode(root, rel);
    if (!node) return;
    const dir = rel ? Core.path.join(root, ...rel.split('/')) : root;
    const own = L.readFolderConfig(dir);
    const parentRel = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const parent = rel ? findNode(root, parentRel) : null;
    const pc = parent ? parent.cfg : {};
    const lbl = (list, v) => { const f = list.find(o => o[0] === v); return f ? f[1] : v; };
    // an empty choice takes the setting from the nearest folder above that sets it (named), else the general settings
    const ps = rel ? cfgSources(root, parentRel) : { own: [], from: [] };
    const srcOf = k => ps.own.indexOf(k) >= 0 ? folderLabel(root, parentRel, diskName(root, parentRel)) : ((ps.from.find(f => f.keys.indexOf(k) >= 0) || {}).name || '');
    const inhT = k => srcOf(k) ? 'from “' + srcOf(k) + '”' : 'inherited';
    const inhB = (srcOf('blendMode') ? inhT('blendMode') : 'inherited') + (pc.blendMode ? ' (' + lbl(Core.BLEND_MODES, pc.blendMode) + ')' : ' (Normal)');
    const inhF = (srcOf('fit') ? inhT('fit') : 'general') + (pc.fit ? ' (' + lbl(Core.FIT_MODES, pc.fit) + ')' : ' (' + lbl(Core.FIT_MODES, L.settings.fit || 'none') + ')');
    const seqV = own.sequences === true ? 'on' : own.sequences === false ? 'off' : '';
    const inhL = pc.label ? inhT('label') + ' (' + labelName(pc.label) + ')' : 'none';
    const inhFps = seqFpsSet(pc.fps) ? inhT('fps') + ' (' + seqFpsSet(pc.fps) + ')' : seqFpsSet(L.settings.seqFps) ? 'general settings (' + seqFpsSet(L.settings.seqFps) + ')' : 'as in After Effects';
    const ALPHA = [['straight', 'Straight (unmatted)'], ['premul', 'Premultiplied (matted with black)'], ['ignore', 'Ignore']];
    const inhA = pc.alpha ? inhT('alpha') + ' (' + lbl(ALPHA, pc.alpha).split(' ')[0] + ')' : 'as After Effects reads it';
    const inhLoop = parseInt(pc.loop, 10) > 1 ? inhT('loop') + ' (' + parseInt(pc.loop, 10) + '×)' : '1×';
    const inhOp = parseFloat(pc.opacity) >= 0 && parseFloat(pc.opacity) < 100 ? inhT('opacity') + ' (' + parseFloat(pc.opacity) + ' %)' : '100 %';
    const fillOf = v => v === true ? 'on' : v === 'layer' ? 'layer' : v === false ? 'off' : '';
    const fillV = fillOf(own.fill);
    // the empty choice is what the folder does without a setting of its own – the list offers the others
    const FILLS = [['off', 'As long as the clip'], ['on', 'Until the end of the comp (repeats)'], ['layer', 'As long as the selected layer (repeats)']];
    const fillInh = fillOf(pc.fill) || 'off';
    const fillList = FILLS.filter(o => o[0] !== fillInh || o[0] === fillV);
    // an effect the layers get: a key (Keylight) or an animation preset
    const fxName = v => v === 'key' ? 'Key out the green / blue screen' : v === 'none' ? 'None' : v ? Core.path.basename(v) : '';
    const fxV = own.fx || '';
    const fxList = [['key', 'Key out the green / blue screen (Keylight)']].concat(/\.ffx$/i.test(fxV) ? [[fxV, 'Preset: ' + Core.path.basename(fxV)]] : [], [['pick', 'Choose a preset (.ffx) …']], pc.fx && pc.fx !== 'none' ? [['none', 'None']] : []);
    // EXR render layers in this folder (and its subfolders) – how many files have which
    const fAssets = L.assets.filter(a => a.root === root && (!rel || a.folder === rel || (a.folder || '').indexOf(rel + '/') === 0));
    const xc = fAssets.some(a => L.isExr(a)) ? await L.exrLayerCounts(fAssets) : null;
    const xRow = xc && xc.layers.length
      ? '<div class="fr"' + TIP(pc.exrLayers && srcOf('exrLayers') ? 'Empty: the list of “' + srcOf('exrLayers') + '” (shown in grey)' : 'Empty: the list of Settings › Thumbnails (shown in grey)') + '><label>EXR preview layer</label><input type="text" id="fXl" spellcheck="false" placeholder="' + esc(pc.exrLayers || L.settings.exrLayers || 'C, Combined, beauty') + '" value="' + esc(own.exrLayers || '') + '"></div>' +
        '<div class="xlc">' + xc.layers.map(x => '<button class="chip" data-xl="' + esc(L.exrLayerName(x[0])) + '"' + TIP('Click: put first in the list') + '>' + esc(L.exrLayerName(x[0])) + ' <i>×' + x[1] + '</i></button>').join('') + '</div>' +
        '<p class="hint">Render layers in ' + plural(xc.files, 'EXR file') + ' here. The thumbnail shows the first name of the list that a file has (empty: Settings › Thumbnails). Only for the preview – After Effects gets the EXR as it is.</p>'
      : '';
    // what this folder uses now: its own settings, those of folders above (a click opens them), the general ones
    const ms = cfgSources(root, rel), node0 = findNode(root, rel);
    const srcLine = '<div class="fsrc">' +
      (ms.own.length ? '<span><b>Own:</b> ' + esc(ms.own.map(cfgName).join(', ')) + '</span>' : '') +
      ms.from.map(f => '<span><b>From</b> <a data-fsrc="' + esc(f.rel) + '"' + TIP('Open the settings of “' + f.name + '”') + '>“' + esc(f.name) + '”</a>: ' + esc(f.keys.map(cfgName).join(', ')) + '</span>').join('') +
      '<span><b>' + (ms.own.length || ms.from.length ? 'Everything else' : 'Everything') + ':</b> <a data-fsrc="*"' + TIP('Open the general settings') + '>general settings</a></span>' +
      (node0 && node0.children.length ? '<span class="hint">Subfolders take what is set here, unless they set it themselves – nothing is written into them.</span>' : '') + '</div>';
    const body = srcLine +
      '<div class="fr"><label>Blend mode</label><select id="fBlend">' + opt(Core.BLEND_MODES, own.blendMode || '', inhB) + '</select></div>' +
      '<div class="fr"><label>Scale</label><select id="fFit">' + opt(Core.FIT_MODES, own.fit || '', inhF) + '</select></div>' +
      '<div class="fr"><label>Color</label>' + labelSelect('fLbl', own.label || 0, inhL) + '</div>' +
      '<div class="fr"><label>Image sequences</label><select id="fSeq">' + opt([['on', 'always detect'], ['off', 'never (single images)']], seqV, 'automatic') + '</select></div>' +
      '<div class="fr"' + TIP('The frame rate image sequences from this folder get in After Effects (1–99). Empty: inherited, else Settings › After Effects, else After Effects\' own (Preferences › Import – 30 by default).') + '><label>Sequence fps</label><input type="number" id="fFps" min="0" max="99" step="0.001" placeholder="' + esc(inhFps) + '" value="' + (seqFpsSet(own.fps) || '') + '"></div>' +
      '<h3>In After Effects</h3>' +
      '<div class="fr"' + TIP('For overlays that should cover the whole comp (light leaks, grain, dust): the layer lasts from where it starts to the end of the comp – a clip that is shorter is repeated until there (Interpret Footage › Loop).') + '><label>Layer length</label><select id="fFill">' + opt(fillList, fillV, (FILLS.find(o => o[0] === fillInh) || FILLS[0])[1] + (fillOf(pc.fill) ? ' (' + inhT('fill') + ')' : '')) + '</select></div>' +
      '<div class="fr"' + TIP('What every layer from this folder gets when it comes into a comp. Key out the green / blue screen: Keylight, with its Screen Colour set to the colour found in the clip – fine-tune it in After Effects. A preset: any animation preset you saved in After Effects (Animation › Save Animation Preset) – your own key, a glow, a look.') + '><label>Effect</label><select id="fFx">' + opt(fxList, fxV, pc.fx && pc.fx !== 'none' ? fxName(pc.fx) + ' (' + inhT('fx') + ')' : 'None') + '</select></div>' +
      '<div class="fr"' + TIP('How often the clip plays in a row (Interpret Footage › Loop). Empty: inherited, else once.') + '><label>Repeat</label><input type="number" id="fLoop" min="1" max="999" step="1" placeholder="' + esc(inhLoop) + '" value="' + (parseInt(own.loop, 10) > 1 ? parseInt(own.loop, 10) : '') + '"> ×</div>' +
      '<div class="fr"' + TIP('Opacity the layer gets (0–100). Empty: inherited, else 100 %.') + '><label>Opacity</label><input type="number" id="fOp" min="0" max="100" step="1" placeholder="' + esc(inhOp) + '" value="' + (parseFloat(own.opacity) >= 0 && parseFloat(own.opacity) < 100 ? parseFloat(own.opacity) : '') + '"> %</div>' +
      '<div class="fr"' + TIP('How After Effects reads the alpha channel of clips from here (Interpret Footage › Alpha) – for clips with see-through parts that come in with a dark or bright edge. Only for files that are new in the project.') + '><label>Alpha</label><select id="fAlpha">' + opt(ALPHA, own.alpha || '', inhA) + '</select></div>' +
      xRow +
      '<p class="hint">Applies to this folder and all subfolders, on double-click and after drag &amp; drop. The color is an After Effects label: layers from here get it in AE. Saved as <span class="mono">' + Core.CONFIG_FILE + '</span> in the folder.</p>';
    const res = await openModal('Folder settings · <em>' + esc(node.name) + '</em>', body,
      [{ label: 'Cancel', value: null }, {
        label: 'Save', pri: true, value: md => {
          const s = $('#fSeq', md).value, xl = $('#fXl', md), fl = $('#fFill', md).value;
          const lp = parseInt($('#fLoop', md).value, 10), op = parseFloat($('#fOp', md).value);
          return Object.assign({}, own, {
            blendMode: $('#fBlend', md).value, fit: $('#fFit', md).value,
            label: Core.labelId($('#fLbl', md).value), color: '',
            sequences: s === 'on' ? true : s === 'off' ? false : '',
            fps: seqFpsSet($('#fFps', md).value) || '',
            fill: fl === 'on' ? true : fl === 'off' ? false : fl === 'layer' ? 'layer' : '',
            fx: $('#fFx', md).value === 'pick' ? (own.fx || '') : $('#fFx', md).value,
            loop: lp > 1 ? Math.min(999, lp) : '',
            opacity: op >= 0 && op < 100 ? op : '',
            alpha: $('#fAlpha', md).value,
            exrLayers: xl ? Core.splitNames(xl.value).join(', ') : (own.exrLayers || '')
          });
        }
      }], md => {
        // "Choose a preset …": the file – it takes the place of that line in the list
        const fxSel = $('#fFx', md);
        let fxWas = fxSel.value;
        fxSel.addEventListener('change', async () => {
          if (fxSel.value !== 'pick') { fxWas = fxSel.value; return; }
          const f = (await openFiles('Animation preset for the layers from “' + node.name + '”', { multi: false, filter: [['Animation presets', 'ffx']], dir: dir }))[0];
          if (!f || !/\.ffx$/i.test(f)) { fxSel.value = fxWas; if (f) toast('That is not an animation preset (.ffx).', true); return; }
          let o = Array.prototype.slice.call(fxSel.options).find(x => x.value === f);
          if (!o) { o = document.createElement('option'); o.value = f; fxSel.insertBefore(o, fxSel.options[fxSel.options.length - 1]); }
          o.textContent = 'Preset: ' + Core.path.basename(f);
          fxSel.value = fxWas = f;
        });
        // where a setting comes from: open that folder's settings (or the general ones)
        $$('[data-fsrc]', md).forEach(a => a.addEventListener('click', () => {
          const r2 = a.dataset.fsrc;
          closeModal(null);
          setTimeout(() => { if (r2 === '*') openSettings('ae'); else folderSettings(root, r2); }, 50);
        }));
        // a layer name clicked: first in this folder's list
        $$('[data-xl]', md).forEach(b => b.addEventListener('click', () => {
          const inp = $('#fXl', md), nm = b.dataset.xl;
          const cur = Core.splitNames(inp.value || inp.placeholder).filter(x => x.toLowerCase() !== nm.toLowerCase());
          inp.value = [nm].concat(cur).join(', ');
        }));
      });
    if (!res) return;
    try {
      L.writeFolderConfig(dir, res);
      await L.scanAll();
      const n = L.refreshExrPreviews();
      toast('Folder settings saved' + (n ? ' – ' + plural(n, 'EXR preview') + ' made again' : ''));
    } catch (e) { toast('Saving failed: ' + e.message, true); }
  }
  const labelPalHtml = () => LABELS.map(l => '<i class="ldot" style="background:' + l[2] + '"' + TIP(l[0] + ' · ' + l[1]) + '></i>').join('');
  // a select with the AE labels (colored dot in front)
  function labelSelect(id, cur, none) {
    let h = '<select id="' + id + '" class="lblsel"><option value="0">' + esc(none || 'none') + '</option>';
    LABELS.forEach(l => { h += '<option value="' + l[0] + '"' + (Core.labelId(cur) === l[0] ? ' selected' : '') + ' style="color:' + l[2] + '">● ' + esc(l[1]) + '</option>'; });
    return h + '</select>';
  }

  /* ================= Settings (tabs, every option explained on hover) ================= */
  const TIP = t => ' data-tip="' + esc(OSX(t)) + '"';
  const srow = (label, ctl, tip, cls) => '<div class="srow' + (cls ? ' ' + cls : '') + '"' + (tip ? TIP(tip) : '') + '><label>' + label + (tip ? '<i class="qm">?</i>' : '') + '</label><div class="sctl">' + ctl + '</div></div>';
  const schk = (id, on, label, tip) => '<label class="schk"' + (tip ? TIP(tip) : '') + '><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + label + '</span>' + (tip ? '<i class="qm">?</i>' : '') + '</label>';
  const sgroup = (title, html, tip) => '<div class="sgrp"><h3' + (tip ? TIP(tip) : '') + '>' + title + (tip ? '<i class="qm">?</i>' : '') + '</h3>' + html + '</div>';
  const sadv = html => '<details class="sadv"><summary>Advanced</summary>' + html + '</details>';
  const THUMB_MODES = [['fast', 'Create now (fast)'], ['slow', 'In the background (slow)'], ['later', 'Later (only what you look at)']];
  const IMPORT_PRESETS = [
    ['Library/{root}/{folder}', 'Library › library folder › subfolders'],
    ['Library/{folder}', 'Library › subfolders'],
    ['Library/{type}', 'Library › type (Videos, Images …)'],
    ['Library/{root}/{type}', 'Library › library folder › type'],
    ['Library', 'One folder “Library”'],
    ['', 'No folder (project root)']
  ];
  const TYPE_NAMES = { video: 'Videos', image: 'Images', sequence: 'Sequences', audio: 'Audio', project: 'Projects', preset: 'Presets' };
  function importSegs(a, pattern) {
    const pat = String(pattern === undefined ? (L.settings.importPattern || '') : pattern).trim();
    if (!pat) return [];
    const r = L.roots.find(x => x.path === aRoot(a));
    const folder = aRel(a);
    const map = {
      root: r ? r.name : '', folder, top: folder.split('/')[0] || '', type: TYPE_NAMES[a.type] || 'Other',
      ext: String(a.type === 'sequence' ? a.seq.ext : a.ext).toUpperCase()
    };
    return pat.replace(/\{(\w+)\}/g, (m, k) => Object.prototype.hasOwnProperty.call(map, k) ? map[k] : m)
      .split(/[\\/]+/).map(x => x.trim()).filter(Boolean);
  }
  function fmtBytes(n) { return n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? Math.round(n / 1e6) + ' MB' : Math.round(n / 1e3) + ' KB'; }

  /* Settings › Thumbnails › Format and System › ffmpeg › WebP: can this ffmpeg write WebP, how many thumbnails are
     still JPG – and converting them (in the background, the status bar shows how far) */
  const WB = { stats: null, busy: false };
  function webpBoxes() {
    const caps = document.querySelectorAll('.webpcap'), boxes = document.querySelectorAll('.webpbox');
    if (!caps.length && !boxes.length) { WB.stats = null; return; }
    // System › ffmpeg: can it write WebP
    const cap = !L.ff ? '<span class="hint bad">No ffmpeg yet.</span>'
      : L.canWebp ? '<span class="hint ok">✓ Yes – this ffmpeg can write WebP</span><span class="hint"> (Thumbnails › Format: ' + (L.thumbFormat === 'jpg' ? 'JPG picked' : 'WebP') + ')</span>'
      : '<span class="hint bad">✗ No – this ffmpeg can\'t write WebP</span><span class="hint"> – thumbnails are JPG. <b>Download ffmpeg …</b> gets one that can.</span>';
    caps.forEach(b => { b.innerHTML = cap; });
    // Thumbnails › Format: what new ones are, the ones made before in the other format, converting them
    const j = L.webpJob, last = L.webpLast, to = L.thumbFormat, TO = to === 'jpg' ? 'JPG' : 'WebP', FROM = to === 'jpg' ? 'WebP' : 'JPG';
    let h;
    if (!L.ff) h = '';
    else if (to === 'webp' && !L.canWebp) h = '<span class="hint bad">This ffmpeg can\'t write WebP – new thumbnails are JPG.</span><span class="hint"> <b>Download ffmpeg …</b> under System gets one that can.</span>';
    else {
      h = '<span class="hint">New thumbnails and hover strips are <b>' + TO + '</b>' + (to === 'webp' ? ' – about half the size of a JPG' : '') + '.</span>';
      if (j) {
        h += '<div class="row"><span class="hint">Converting to ' + (j.to === 'jpg' ? 'JPG' : 'WebP') + ' … <b>' + j.done + ' / ' + j.total + '</b>' + (j.before ? ' · ' + fmtBytes(j.before) + ' → ' + fmtBytes(j.after) : '') + '</span><button class="btn sm" data-wb="stop">Stop</button></div>';
      } else {
        if (!WB.stats && !WB.busy) { WB.busy = true; L.webpStats().then(st => { WB.stats = st; WB.busy = false; webpBoxes(); }, () => { WB.busy = false; }); }
        const st = WB.stats && WB.stats.to === to ? WB.stats : null;
        if (!st) h += '<div class="hint">Counting the ' + FROM + ' ones …</div>';
        else if (st.n) h += '<div class="row"><span class="hint">' + (st.n > 1 ? st.n + ' thumbnails and hover strips made before are' : '1 thumbnail made before is') + ' still ' + FROM + ' (' + fmtBytes(st.bytes) + ')</span>' +
          '<button class="btn sm" data-wb="go"' + TIP('Converts them to ' + TO + ' in the background – the same pictures' + (to === 'webp' ? ', about half the space' : '') + '. The clips keep everything else (fingerprints, AI index).') + '>Convert to ' + TO + '</button></div>';
        else h += '<div class="hint">All thumbnails are ' + TO + (to === 'webp' ? ' (or PNG with see-through parts)' : '') + '.</div>';
        if (last && last.done) h += '<div class="hint">Last conversion: ' + plural(last.done - last.failed, 'file') + ' to ' + (last.to === 'jpg' ? 'JPG' : 'WebP') + (last.before ? ', ' + fmtBytes(last.before) + ' → ' + fmtBytes(last.after) : '') + (last.stop ? ' (stopped)' : '') + '</div>';
      }
    }
    boxes.forEach(b => { b.innerHTML = h; });
  }
  async function webpGo() {
    WB.stats = null;
    const p = L.convertWebp();
    webpBoxes(); status();
    try { const j = await p; toast((j.to === 'jpg' ? 'JPG' : 'WebP') + ': ' + plural(j.done - j.failed, 'file') + ' converted' + (j.before ? ' – ' + fmtBytes(j.before) + ' → ' + fmtBytes(j.after) : '')); }
    catch (e) { toast('Converting: ' + e.message, true); }
    WB.stats = null; webpBoxes(); status();
  }
  async function openSettings(tab) {
    const s = L.settings;
    const rootsBefore = s.roots.slice();
    const ffState = () => L.ff
      ? '<span class="hint ok">✓ ffmpeg ' + esc(L.ff.version) + (L.vp9 ? '' : ' (no VP9 – preview videos as MP4)') +
        (L.caps && L.caps.hwaccels && L.caps.hwaccels.length ? ' · GPU: ' + esc(L.caps.hwaccels.join(', ')) : ' · no GPU decoding') + '</span><br><span class="hint mono">' + esc(L.ff.path) + '</span>'
      : '<span class="hint bad">✗ ffmpeg not found – without it there are only previews for PNG/JPG/SVG.</span>';
    const rootsHtml = () => { const missAll = L.thumbsMissingAll ? L.thumbsMissingAll() : null; return !s.roots.length ? '<p class="hint">No folder yet.</p>' : s.roots.map((rp, i) => {
      const o = L.rootOpt(rp), r = L.roots.find(x => x.path === rp);
      const n = r && !r.error ? (r.assets || []).length || r.tree.total || 0 : 0, miss = missAll ? (missAll.get(rp) || 0) : L.thumbsMissing(rp);
      return '<div class="lroot" data-i="' + i + '">' +
        '<div class="lr1"><b>' + esc(r ? r.name : rp) + '</b><span class="hint mono" title="' + esc(rp) + '">' + esc(rp) + '</span>' +
        '<button class="btn sm" data-open="' + i + '" title="' + OSX('Open in Explorer') + '">Open</button>' +
        '<button class="btn sm' + (r && r.error ? ' pri' : '') + '" data-mv="' + i + '" title="The folder was moved or renamed, or its drive has another letter: choose where it is now. Tags, ratings, favorites and thumbnails stay.">Moved …</button>' +
        '<button class="btn x" data-rm="' + i + '" title="Remove from the library (deletes its thumbnails, never your files)">×</button></div>' +
        '<div class="lr2">' +
        '<label class="schk"' + TIP('Off: only the files directly in this folder – its subfolders are ignored (no thumbnails, not in the list).') + '><input type="checkbox" data-scan="' + i + '"' + (o.scan ? ' checked' : '') + '><span>Include subfolders</span></label>' +
        '<span' + TIP('Fast: all CPU cores now. Background: one file at a time with low priority – you can keep working. Later: only the thumbnails you scroll to.') + '>Thumbnails <select data-thumbs="' + i + '">' + opt(THUMB_MODES, o.thumbs) + '</select></span>' +
        '<span class="hint">' + (r && r.error ? '<span class="bad">not reachable</span>' : plural(n, 'asset') + (miss ? ' · ' + miss + ' without thumbnail' : '')) + ' · <span data-size="' + i + '">…</span></span>' +
        '</div></div>';
    }).join(''); };
    const updMode = s.autoUpdate === true ? 'auto' : s.autoUpdate === false ? 'off' : (s.autoUpdate || 'auto');
    const kind = L.installKind();
    const pat = s.importPattern == null ? 'Library/{root}/{folder}' : s.importPattern;
    const presetVal = IMPORT_PRESETS.some(p => p[0] === pat) ? pat : '*';
    const sample = L.assets.find(a => a.folder) || L.assets[0];

    // the long explanations are in the tooltips (hover a row, or its ?) – the page shows only what to set
    const tabs = [
      ['general', 'General', '⚙',
        sgroup('Look',
          srow('Hover on videos', '<select id="sHover">' + opt([['scrub', 'Scrub through frames (fast)'], ['clip', 'Play the clip itself'], ['video', 'Play a preview video']], s.hoverMode || 'scrub') + '</select>',
            'Scrub: moving the mouse over a clip shows 10 frames of it (a small strip image per clip, ≈ 35 KB) – instant, even with thousands of clips. Play the clip itself: plays the original file in the card, the mouse position jumps in it – no extra files on disk; clips the panel can\'t play (ProRes, HEVC, alpha) still get a strip. Preview video: a small video per clip, made on first hover.') +
          schk('sAudio', s.audioHover, 'Play audio on hover', 'Plays audio files (and the sound of preview videos) while the mouse is over them.') +
          (() => {
            const m = monitorInfo(), man = (s.uiZoom || {})[m.sig], au = autoZoom(m), pc = z => Math.round(z * 100) + ' %';
            const sizes = [0.75, 0.9, 1, 1.1, 1.25, 1.33, 1.5, 1.75, 2, 2.25, 2.5];
            if (man > 0 && sizes.indexOf(man) < 0) sizes.push(man);
            return srow('Panel size', '<select id="sZoom">' + opt([['auto', 'Automatic – ' + pc(au) + ' here']].concat(sizes.sort((a, b) => a - b).map(z => [String(z), pc(z)])), man === 'auto' ? 'auto' : man > 0 ? String(man) : '1') + '</select>',
              '100 % to start with. Automatic: the same text size on every monitor – on a monitor with more pixels (4K) the panel is scaled up so it\'s as big as on your Full HD monitor. What you pick here is only for this monitor (' + m.sig.replace('@', ', Windows scaling ') + ' %) and remembered.');
          })() +
          schk('sTidy', s.tidyNames !== false, 'Tidy folder names', 'Only in the panel: no ID at the end (Suzume_7d1a172f → Suzume), not the name of the folder above again (YourLieInApril_E05 → E05), spaces for underscores – and a folder that holds nothing but one folder shares its row (Suzume › scenes). On disk and in After Effects the names stay.')) +
        sgroup('Library',
          schk('sWatch', s.watch, 'Watch folders for changes', 'New, changed or deleted files in your library folders are picked up automatically. Off: press F5 to rescan.') +
          schk('sPair', s.pairThumbs !== false, 'A picture with the same name is the clip\'s thumbnail', 'clip_0001.mp4 + clip_0001.jpg: the JPG is not shown as an extra asset or image sequence – it becomes the thumbnail of the clip, so no second thumbnail is made (saves disk space). Scene cutters like AMVerge save such a picture for every scene.'))],
      ['folders', 'Library folders', '▤',
        sgroup('Library folders', '<div id="sRoots">' + rootsHtml() + '</div><div class="row"><button class="btn sm pri" id="sAddRoot">+ Add folder …</button></div>') +
        sgroup('New folders',
          srow('Thumbnails', '<select id="sNewThumbs">' + opt(THUMB_MODES, s.newFolderThumbs || 'fast') + '</select>', 'What happens when you add a folder (you\'re also asked each time).'))],
      ['thumbs', 'Thumbnails', '▦',
        sgroup('Thumbnails',
          srow('Size', '<select id="sRes">' + opt([['small', 'Small – fastest (192 px)'], ['medium', 'Medium (320 px)'], ['large', 'Large (480 px)']], s.thumbRes || 'medium') + '</select>', 'Size of the thumbnail images. Small is fastest and needs the least disk space; Large looks sharper with few columns. Changing it rebuilds all thumbnails in the background.') +
          srow('Stored', '<select id="sCacheMode">' + opt([['central', 'In one thumbnail folder (recommended)'], ['library', 'Inside each library folder (hidden)']], s.cacheMode === 'library' ? 'library' : 'central') + '</select>',
            'One thumbnail folder: everything in one place, with one subfolder per library folder (e.g. “030_Grunge-1a2b3c4d”) – your library folders stay clean. Inside each library folder: a hidden “' + Core.CACHE_DIR + '” folder that moves along with the library (e.g. on a shared drive). Switching moves the existing thumbnails, nothing is made twice.') +
          '<div id="sCacheBox"' + (s.cacheMode === 'library' ? ' style="display:none"' : '') + '>' +
          srow('Folder', '<input id="sCachePath" type="text" placeholder="' + esc(L.defaultThumbDir()) + '" value="' + esc(s.cachePath || '') + '"><button class="btn sm" id="sCachePick">…</button><button class="btn sm" id="sCacheOpen">Open</button>',
            'Empty = the default folder shown in grey (on your system drive, not synced). Pick e.g. a fast SSD – existing thumbnails move along.') + '</div>' +
          srow('Format', '<select id="sThFmt">' + opt([['webp', 'WebP – small (recommended)'], ['jpg', 'JPG']], L.thumbFormat) + '</select><div class="webpbox"></div>',
            'What thumbnails and hover strips are saved as. WebP: about half the size of a JPG with the same picture (needs an ffmpeg that can write it – else JPG). Ones with see-through parts stay PNG. Thumbnails made before stay as they are until you convert them.') +
          '<div class="row"><button class="btn sm" id="sThumbAll"' + TIP('Creates all missing thumbnails now (also for folders set to “later”).') + '>Create all missing now</button>' +
          '<button class="btn sm" id="sCacheClean"' + TIP('Deletes thumbnails of folders that are no longer in the library.') + '>Clean up</button>' +
          '<button class="btn sm" id="sClear"' + TIP('Deletes all thumbnails, strips and preview videos and builds them again.') + '>Rebuild all</button></div>' +
          sadv(srow('Parallel jobs', '<select id="sConc">' + opt([['0', 'Automatic (' + L.autoConcurrency() + ')']].concat([1, 2, 3, 4, 6, 8].map(n => [String(n), String(n)])), String(s.concurrency || 0)) + '</select>', 'How many files ffmpeg works on at the same time in “fast” mode. More = faster, but busier CPU. “Background” mode always uses one.') +
            srow('GPU decoding', '<select id="sGpu">' + opt([['auto', 'Automatic (big & long clips)'], ['on', 'Always'], ['off', 'Off (CPU only)']], s.gpuDecode || 'auto') + '</select>', 'Decodes H.264/HEVC/AV1 on the graphics card (NVIDIA/AMD/Intel). Automatic: for 4K and long clips. Always: also for short clips – worth trying with many short scenes, because the GPU starts once per batch of 8 clips. Falls back to the CPU by itself if a file doesn\'t work on the GPU.') +
            schk('sBatch', s.batchThumbs !== false, 'Several short clips per ffmpeg run', 'Up to 8 clips under a minute are done in one ffmpeg run instead of one run each – starting ffmpeg (and the GPU) once instead of 8 times. Broken files are retried one by one.') +
            schk('sBg', s.bgPreviews, 'Make preview videos in advance', 'Only for hover mode “Play a preview video”: makes the small videos for all clips in advance instead of on the first hover.'))) +
        sgroup('EXR preview',
          srow('Preferred layers', '<input id="sXl" type="text" spellcheck="false" placeholder="C, Combined, beauty" value="' + esc(s.exrLayers || '') + '">',
            'Multi-layer EXRs (Karma, Blender, Redshift …): the thumbnail and hover preview show the first of these render layers that a file has – e.g. “C, Albedo, Combined”. “Combined” also finds “ViewLayer.Combined”; “RGBA” is the plain R/G/B. None found: the plain RGBA, else the first layer. Folder settings can have their own list, right-click › Preview layer picks one per file. Only the panel\'s preview – After Effects gets the EXR as it is.'))],
      ['ae', 'After Effects', '◩',
        sgroup('Adding layers',
          schk('sAbove', s.aboveSelection, 'Above the selected layer', 'New layers go directly above the selected layer instead of on top of the comp.') +
          schk('sPlay', s.atPlayhead, 'At the playhead', 'New layers start at the current time instead of at 0.') +
          schk('sSizes', s.sizeGroups !== false, 'One card for the sizes of a clip', 'The same clip in several sizes in one folder (leak_01_1080p.mov, leak_01_4K.mov – same length, same shape) shows as one card. Added to a comp it is the smallest size that doesn\'t have to be scaled up there: no 4K file in a 1080p comp. Click the badge on the card to see every size.') +
          srow('Scale', '<select id="sFit">' + opt(Core.FIT_MODES, s.fit || 'none') + '</select>', 'Scales new layers to the comp. Folder settings (right-click a folder) can override this per folder.') +
          srow('Still images', '<input id="sStill" type="number" min="0" max="600" step="0.1" value="' + stillSecs() + '"><span class="unit">s</span>',
            'One after another (Ctrl): a still image gets this length, so the next clip follows right after it. 0 = the length After Effects gives it (as long as the comp).') +
          srow('Image sequences', '<input id="sSeqFps" type="number" min="0" max="99" step="0.001" value="' + (seqFpsSet(s.seqFps) || 0) + '"><span class="unit">fps</span>',
            'Image sequences (PNG, EXR …) come into After Effects with this frame rate. 0 = the one set in After Effects (Preferences › Import › Sequence Footage – 30 by default). Folder settings (right-click a folder) can set it per folder.')) +
        sgroup('Labels',
          schk('sAeLbl', s.aeLabels !== false, 'Colors become layer labels', 'The color of a clip (right-click › Label) or of its folder (Folder settings) is the same label in After Effects: the layer – and the footage in the project panel – get it when you add the clip. Clip color first, then folder.') +
          '<div class="srow"' + TIP('The panel uses After Effects\' 16 label colors and names (AE › Preferences › Labels). Changed them in AE? Read them again – they are also read every time the panel opens.') + '><label>Label colors<i class="qm">?</i></label><div class="sctl"><span id="sLblPal" class="lblpal">' + labelPalHtml() + '</span><button class="btn sm" id="sLblRead">Read from AE</button></div></div>') +
        sgroup('Audio tracks',
          srow('Track', '<select id="sTrkMode">' + opt([['first', 'First track (as After Effects does)'], ['number', 'Track number …'], ['name', 'Track whose name contains …']], (s.audioTrack && s.audioTrack.mode) || 'first') + '</select>' +
            '<input id="sTrkN" type="number" min="1" max="32" value="' + ((s.audioTrack && s.audioTrack.n) || 2) + '">' +
            '<input id="sTrkText" type="text" spellcheck="false" placeholder="e.g. no music, dialogue" value="' + esc((s.audioTrack && s.audioTrack.text) || '') + '">',
            'After Effects plays only the first audio track of a video. For clips with several tracks (e.g. from RawPrep: the AI version, the original, other languages) the panel can use another one. Track number: e.g. 2 = always the second track. Name: the first track whose name or language contains one of the words (comma-separated, e.g. “no music, japanese”). Right-click a clip › Audio track picks one for that clip.') +
          srow('Comes in as', '<select id="sTrkHow">' + opt([['clip', 'One clip – a copy with that track first'], ['wav', 'The clip + a WAV of the track under it']], s.audioTrackHow || 'clip') + '</select>',
            'One clip: the panel copies the clip once with the picked track as its first track (picture and sound copied, not re-encoded – takes a few seconds and the clip\'s size on disk). In After Effects it is one normal layer. MOV and MP4; other files get the WAV. The clip + a WAV: the track as a WAV right under the clip, the clip\'s own sound muted – saves disk space with long episodes.') +
          srow('Copies folder', '<input id="sTrkPath" type="text" placeholder="' + esc(L.defaultTrackDir()) + '" value="' + esc(s.trackPath || '') + '"><button class="btn sm" id="sTrkPick">…</button><button class="btn sm" id="sTrkOpen">Open</button>',
            'Where those copies and WAVs are kept. You can delete them any time to free space: the panel makes them again when you add such a clip next time (projects that use them show them as missing until then). Empty = the default folder shown in grey; another folder: new copies go there, the existing ones stay.') +
          '<div class="row"><span class="hint" id="sTrkSize">…</span><button class="btn sm" id="sTrkClear"' + TIP('Deletes all copies and WAVs in this folder.') + '>Delete all copies</button></div>') +
        sgroup('Folders in the project panel',
          srow('Folders', '<select id="sImpMode">' + opt([['pattern', 'Automatic (by pattern)'], ['custom', 'Own structure (edit yourself)']], s.importMode === 'custom' ? 'custom' : 'pattern') + '</select>',
            'Automatic: the folders in the project panel follow a rule (pattern) and change by themselves when your library changes. Own structure: you build the folder tree yourself – new folders, other names (only in AE, not on disk), different order.') +
          '<div id="sImpPatBox"' + (s.importMode === 'custom' ? ' style="display:none"' : '') + '>' +
          srow('Preset', '<select id="sImpPreset">' + opt(IMPORT_PRESETS.concat([['*', 'Custom pattern …']]), presetVal) + '</select>', 'Ready-made patterns – the field below shows the pattern it uses.') +
          srow('Pattern', '<input id="sImpPat" type="text" value="' + esc(pat) + '" spellcheck="false">', 'Folders separated by /. Placeholders: {root} = name of the library folder · {folder} = its subfolders (several levels) · {top} = only the first subfolder · {type} = Videos / Images / Sequences / Audio · {ext} = file type (MOV, EXR …). Text without { } is a fixed folder name. Empty = project root.') +
          '</div>' +
          '<p class="hint" id="sImpPrev"></p>' +
          '<div class="row"><button class="btn sm" id="sStruct"' + TIP('Shows the folder tree for the project panel: create folders, rename them (only in AE), drag them to rearrange. Saving switches to “own structure”.') + '>Edit structure …</button>' +
          '<button class="btn sm" id="sOrganize"' + TIP('Moves everything that was already imported from your library into the current structure (one undo step). Empty folders left behind are removed.') + '>Sort imported items now</button></div>')],
      ['ai', 'AI', '✦',
        sgroup('AI search', '<div id="sAiState"><p class="hint">Checking …</p></div>' +
          schk('sAiAuto', s.aiAutoIndex, 'Index new clips by themselves', 'After the thumbnails are made, the AI looks at them once and remembers what is in each clip. Needed for AI search; runs on the GPU.') +
          srow('Look-alikes', '<select id="sAiDup">' + opt([['0', 'Show all'], ['0.97', 'Hide only identical ones'], ['0.95', 'Hide look-alikes (openings …)'], ['0.92', 'Hide very similar ones too']], String(s.aiDedupe == null ? 0.95 : s.aiDedupe)) + '</select>', 'The same scene several times – the opening or ending of every episode, a recap – is shown once in AI results, the best match. “+N” on its card shows the others.') +
          '<div class="row"><button class="btn sm" id="sAiLoad"' + TIP('Loads both parts of the model now (words and pictures). Normally they load by themselves when needed.') + '>Load model</button><button class="btn sm" id="sAiIndex">Build AI index now</button><button class="btn sm" id="sAiStop">Unload</button></div>' +
          sadv(srow('Unload after', '<input id="sAiIdle" type="number" min="0" max="600" value="' + (s.aiIdleMinutes == null ? 15 : s.aiIdleMinutes) + '"><span class="unit">min</span>', 'The model loads in two parts, only when needed: words (text search) and pictures (indexing, search by picture – goes again after 2 min). After this long without a search the AI frees its graphics memory and RAM completely. 0 = keep it loaded.') +
            srow('Python', '<input id="sAiPy" type="text" placeholder="automatic (own AI or AMVerge)" value="' + esc(s.aiPython || '') + '"><button class="btn sm" id="sAiPyPick">…</button>', 'Empty: the panel\'s own AI (installed below) or AMVerge\'s Scene Scout. Or any python.exe with torch, transformers, pillow and numpy.') +
            srow('Model cache', '<input id="sAiHf" type="text" placeholder="automatic" value="' + esc(s.aiHfHome || '') + '">', 'Folder with the downloaded model (HF_HOME). Empty = AMVerge\'s or the default Hugging Face folder.') +
            schk('sAiDl', s.aiAllowDownload, 'Download the model if it\'s missing (≈ 4.5 GB)', 'Only needed without AMVerge: downloads google/siglip2-so400m from Hugging Face once.')),
          'Which folders AI search looks in: switch on ✦ AI in the search field, then click “in: …” above the results.') +
        sgroup('AI install and models', '<div id="sAiBox"></div>', 'Search, Upscale, Depth map, Scene cut and Slow motion use one AI folder (≈ 8 GB, independent of AMVerge) – or AMVerge 2\'s AI tools when they are there.')],
      ['system', 'System', '⛭',
        sgroup('Updates',
          srow('New versions', '<select id="sUpdMode">' + opt([['auto', 'Install automatically'], ['notify', 'Only show a notice'], ['off', 'Don\'t check']], updMode) + '</select>', 'Install automatically: when the panel opens it checks GitHub (at most once an hour), installs a new version and reloads itself – no new installation, settings and library stay.') +
          '<div class="row"><span class="hint">Installed: <b>' + esc(verLabel(L.version)) + '</b></span><button class="btn sm" id="sUpd">Check now</button><button class="btn sm" id="sNewsGo"' + TIP('What changed in each version – and what an update brings') + '>What\'s new</button></div><div id="sUpdState"></div>' + prevRow(),
          kind === 'dev' ? 'This copy runs from a git checkout – update it with git pull.' : kind === 'readonly' ? 'This copy is write-protected (ZXP Installer). The next update is installed into your user folder; from then on updates install themselves.' : 'Panel folder: ' + (CEP.extPath || '')) +
        sgroup('ffmpeg',
          '<div id="sFfState">' + ffState() + '</div>' +
          (Core.IS_WIN ? '<div class="row"><button class="btn sm" id="sFfDl">Download ffmpeg …</button></div>' : '') +
          srow('WebP', '<div class="webpcap"></div>', 'Whether this ffmpeg can write WebP pictures. With it, thumbnails and hover strips take about half the space (Thumbnails › Format).') +
          sadv(srow('ffmpeg path', '<input id="sFf" type="text" placeholder="find automatically" value="' + esc(s.ffmpeg || '') + '"><button class="btn sm" id="sFfPick">…</button><button class="btn sm" id="sFfTest">Check</button>', 'ffmpeg makes all thumbnails and previews. Empty = found automatically (PATH, WinGet, Scoop, the panel\'s own download).')),
          'ffmpeg makes the thumbnails, hover strips and preview videos.') +
        sgroup('Backup of tags, ratings, favorites',
          '<div class="row"><button class="btn sm" id="sInfoOut"' + TIP('Writes tags, ratings, labels, In/Out and favorites of all clips into one file – a backup, or to take them to another computer. Clips are named by their path inside the library folder, so the file fits wherever the folders lie there.') + '>Save to a file …</button>' +
          '<button class="btn sm" id="sInfoIn"' + TIP('Reads such a file: tags are added to the ones a clip has, ratings and labels from the file replace them. A folder of the file goes to the library folder with the same path – or the same name.') + '>Read from a file …</button></div>') +
        sgroup('Panel',
          schk('sMemGuard', s.memGuard !== false, 'Memory guard', 'When the panel\'s memory gets full (that makes a panel go white), it lets go of what it can make again – and if that is not enough, it reloads itself as soon as nothing is going on. Folder, search, selection and the open tool stay.') +
          '<p class="hint" id="sMem"></p>' +
          '<div class="row"><button class="btn sm" id="sReload"' + TIP('Reloads the panel (like closing and opening it).') + '>Reload panel</button><button class="btn sm" id="sCfg"' + TIP('Opens the folder with the settings, the tags and the downloaded ffmpeg.') + '>Settings folder</button><button class="btn sm" id="sLog"' + TIP('The panel keeps a small log of what it did last (library-log.txt) and of the session before (library-log-previous.txt). If the panel went white or stopped, send library-log-previous.txt to the developer.') + '>Show log</button></div>')],
      ['news', 'What\'s new' + (newsUnseen() ? '<span class="wn-dot"></span>' : ''), '✦', '<div class="wn" id="sNews"><div id="sNewsUpd"></div>' + newsHtml(L.readChangelog()) + '</div>'],
      ['about', 'About', 'ⓘ',
        sgroup(esc(Core.APP_NAME),
          '<p>Version <b id="sVer">' + esc(Core.shownVer(L.version)) + '</b>' + (L.devChannel ? ' <span class="hint mono">· dev ' + esc(L.devOnDisk().slice(0, 7) || '…') + '</span>' : '') + '</p>' +
          '<p>Made by <b>tfrog</b> – <a href="#" data-url="https://tfrog.de">tfrog.de</a></p>' +
          '<p>Source code and updates: <a href="#" data-url="https://github.com/' + esc(L.updateRepo) + '">github.com/' + esc(L.updateRepo) + '</a></p>',
          'Free to use. Built with ffmpeg; the AI tools use AMVerge\'s open AI tools, SigLIP 2, TransNetV2 and Depth Anything V2. Fonts: Space Grotesk and JetBrains Mono (SIL Open Font License).') +
        (L.devChannel ? sgroup('Dev channel',
          '<div class="row"><button class="btn sm pri" id="sDevGet">Load newest dev version</button><button class="btn sm" id="sDevOff">Back to release</button></div><div id="sDevState"></div>',
          'This panel loads unreleased versions from the private repo ' + L.devRepo + ' with the token saved on this computer. Other panels only get releases.') : '')]
    ];
    const old = { updates: 'system' };
    let cur = old[tab] || (typeof tab === 'string' && tab) || old[S.settingsTab] || S.settingsTab || 'general';
    if (!tabs.some(t => t[0] === cur)) cur = 'general';
    const body = '<div class="stabs"><input type="search" id="sFind" placeholder="Search settings" spellcheck="false" autocomplete="off">' +
      tabs.map(t => '<button data-tab="' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '><i>' + t[2] + '</i>' + t[1] + '</button>').join('') + '</div>' +
      '<div class="spanes">' + tabs.map(t => '<div class="spane' + (t[0] === cur ? ' on' : '') + '" data-pane="' + t[0] + '"><div class="spt">' + t[1] + '</div>' + t[3] + '</div>').join('') + '<p class="snone hint">Nothing found.</p></div>';

    await openModal('Settings', body, [{ label: 'Done', pri: true, value: true }], md => {
      md.querySelector('.dlg').classList.add('settings');
      if (window.TFAI && $('#sAiBox', md)) window.TFAI.renderInto($('#sAiBox', md));
      $('.stabs', md).addEventListener('click', e => {
        const b = e.target.closest('[data-tab]');
        if (!b) return;
        S.settingsTab = b.dataset.tab;
        if (b.dataset.tab === 'news') newsSeen(b);
        const f = $('#sFind', md); if (f.value) { f.value = ''; sFind(''); }
        $$('.stabs button', md).forEach(x => x.classList.toggle('on', x === b));
        $$('.spane', md).forEach(p => p.classList.toggle('on', p.dataset.pane === b.dataset.tab));
      });
      // search: every page at once, only the rows (and groups) whose name or explanation has the words
      const sFind = q => {
        const db = $('.dbody', md), words = norm(q).split(/\s+/).filter(Boolean);
        db.classList.toggle('finding', !!words.length);
        let any = false;
        $$('.spane', md).forEach(p => {
          let paneHit = false;
          $$('.sgrp', p).forEach(g => {
            const h3 = g.querySelector('h3'), gt = norm((h3 ? h3.textContent + ' ' + (h3.dataset.tip || '') : ''));
            const gHit = words.length && words.every(w => gt.indexOf(w) >= 0);
            let n = 0;
            $$('.srow, .schk', g).forEach(r => {
              const t = norm(r.textContent + ' ' + (r.dataset.tip || '') + ' ' + Array.from(r.querySelectorAll('option')).map(o => o.textContent).join(' '));
              const hit = !words.length || gHit || words.every(w => t.indexOf(w) >= 0);
              r.classList.toggle('fhide', !hit);
              if (hit) n++;
            });
            const show = !words.length || gHit || n > 0;
            g.classList.toggle('fhide', !show);
            if (show) { paneHit = true; if (words.length) $$('details.sadv', g).forEach(d => { if (d.querySelector('.srow:not(.fhide), .schk:not(.fhide)')) d.open = true; }); }
          });
          p.classList.toggle('fhit', !!words.length && paneHit);
          if (paneHit) any = true;
        });
        $('.snone', md).style.display = words.length && !any ? 'block' : 'none';
      };
      $('#sFind', md).addEventListener('input', e => sFind(e.target.value));
      const bindChk = (id, key, after) => $(id, md).addEventListener('change', e => { s[key] = e.target.checked; L.saveSettings(); if (after) after(); });
      const bindSel = (id, key, after) => $(id, md).addEventListener('change', e => { s[key] = e.target.value; L.saveSettings(); if (after) after(e.target.value); });
      bindChk('#sBg', 'bgPreviews', () => { if (s.bgPreviews) L.queueAll(); });
      bindChk('#sWatch', 'watch', () => L.setupWatchers());
      bindChk('#sAudio', 'audioHover');
      bindChk('#sTidy', 'tidyNames', () => { labelsChanged(); renderTree(); renderCrumb(); renderGrid(true); });
      bindChk('#sPair', 'pairThumbs', () => L.scanAll());
      bindChk('#sBatch', 'batchThumbs');
      bindChk('#sAbove', 'aboveSelection');
      bindChk('#sSizes', 'sizeGroups', () => { S.varOpen.clear(); renderGrid(true); });
      bindChk('#sPlay', 'atPlayhead');
      $('#sStill', md).addEventListener('change', e => { const v = parseFloat(e.target.value); s.stillSeconds = v >= 0 ? Math.min(600, v) : 2; e.target.value = s.stillSeconds; L.saveSettings(); });
      $('#sSeqFps', md).addEventListener('change', e => { s.seqFps = seqFpsSet(e.target.value); e.target.value = s.seqFps; L.saveSettings(); });
      bindSel('#sHover', 'hoverMode', () => L.queueAll());
      $('#sZoom', md).addEventListener('change', e => {
        const m = monitorInfo(), map = s.uiZoom || (s.uiZoom = {});
        if (e.target.value === '1') delete map[m.sig]; else map[m.sig] = e.target.value === 'auto' ? 'auto' : +e.target.value;
        L.saveSettings();
        applyZoom(true);
      });
      bindSel('#sFit', 'fit');
      bindSel('#sTrkHow', 'audioTrackHow');
      $('#sXl', md).addEventListener('change', e => {
        s.exrLayers = Core.splitNames(e.target.value).join(', ');
        e.target.value = s.exrLayers;
        L.saveSettings();
        const n = L.refreshExrPreviews();
        if (n) toast(plural(n, 'EXR preview') + ' being made again');
      });
      // labels
      $('#sAeLbl', md).addEventListener('change', e => { s.aeLabels = e.target.checked; L.saveSettings(); });
      $('#sLblRead', md).addEventListener('click', async () => { if (await readAeLabels(false)) $('#sLblPal', md).innerHTML = labelPalHtml(); });
      const trk = () => {
        const mode = $('#sTrkMode', md).value;
        $('#sTrkN', md).style.display = mode === 'number' ? '' : 'none';
        $('#sTrkText', md).style.display = mode === 'name' ? '' : 'none';
        return mode;
      };
      const saveTrk = () => {
        s.audioTrack = { mode: trk(), n: Math.max(1, parseInt($('#sTrkN', md).value, 10) || 1), text: $('#sTrkText', md).value.trim() };
        L.saveSettings();
        S.cards.forEach((c, k) => refreshCard(k));
      };
      trk();
      $('#sTrkMode', md).addEventListener('change', saveTrk);
      $('#sTrkN', md).addEventListener('change', saveTrk);
      $('#sTrkText', md).addEventListener('change', saveTrk);
      bindSel('#sNewThumbs', 'newFolderThumbs');
      bindSel('#sGpu', 'gpuDecode');
      bindSel('#sUpdMode', 'autoUpdate');
      $('#sConc', md).addEventListener('change', e => { s.concurrency = parseInt(e.target.value, 10) || 0; L.saveSettings(); L.queueAll(); });
      bindSel('#sRes', 'thumbRes', () => { L.queueAll(); toast('Thumbnails are rebuilt in the background'); });

      // library folders
      // sizes are counted in the background (tens of thousands of files) – the dialog can be used right away
      const sizes = async () => {
        for (let i = 0; i < s.roots.length; i++) {
          const n = await L.cacheSizeAsync(s.roots[i]).catch(() => null);
          const el = md.querySelector('[data-size="' + i + '"]');
          if (el && n !== null) el.textContent = fmtBytes(n) + ' thumbnails';
          if (!md.classList.contains('on')) return;
        }
      };
      const refreshRoots = () => { $('#sRoots', md).innerHTML = rootsHtml(); sizes(); };
      setTimeout(sizes, 300);
      $('#sRoots', md).addEventListener('click', async e => {
        const rm = e.target.closest('[data-rm]'), op = e.target.closest('[data-open]'), mv = e.target.closest('[data-mv]');
        const yes = e.target.closest('[data-rmyes]'), no = e.target.closest('[data-rmno]');
        if (op) L.openFolder(s.roots[+op.dataset.open]);
        // (another dialog opens on top: the settings close, the answer is shown in the panel)
        if (mv) { const root = L.settings.roots[+mv.dataset.mv]; closeModal(true); relocateLibrary(root); return; }
        if (rm) {
          const i = +rm.dataset.rm;
          md.querySelector('.lroot[data-i="' + i + '"] .lr2').innerHTML = '<span class="hint bad">Remove from the library? Its thumbnails are deleted – your files stay.</span>' +
            '<button class="btn sm pri" data-rmyes="' + i + '">Remove</button><button class="btn sm" data-rmno="1">Cancel</button>';
        }
        if (no) refreshRoots();
        if (yes) { await dropRoot(s.roots[+yes.dataset.rmyes]); refreshRoots(); }
      });
      $('#sRoots', md).addEventListener('change', async e => {
        const sc = e.target.closest('[data-scan]'), th = e.target.closest('[data-thumbs]');
        if (sc) { await L.setRootOpt(s.roots[+sc.dataset.scan], { scan: sc.checked }); refreshRoots(); }
        if (th) { L.setRootOpt(s.roots[+th.dataset.thumbs], { thumbs: th.value }); status(); }
      });
      $('#sAddRoot', md).addEventListener('click', async () => {
        const p = await pickFolderInline('Choose library folder');
        if (!p) return;
        if (!L.addRoot(p, { scan: true, thumbs: s.newFolderThumbs || 'fast' })) { toast('Already in the list.'); return; }
        await L.scanAll();
        refreshRoots();
      });

      // thumbnails
      const setCache = async (mode, p) => {
        p = String(p || '').trim();
        if (mode === (s.cacheMode === 'library' ? 'library' : 'central') && p === (s.cachePath || '')) return;
        closeModal(true);
        toast('Moving thumbnails …');
        const r = await L.setCacheLocation(mode, p);
        toast(mode === 'library' ? 'Thumbnails are now inside each library folder' : 'Thumbnails are now in ' + r.base + (r.moved ? ' (' + plural(r.moved, 'folder') + ' moved)' : ''));
      };
      $('#sCacheMode', md).addEventListener('change', e => setCache(e.target.value, s.cachePath));
      $('#sCachePath', md).addEventListener('change', e => setCache('central', e.target.value));
      $('#sCachePick', md).addEventListener('click', async () => { const p = await pickFolderInline('Choose a thumbnail folder'); if (p) setCache('central', p); });
      $('#sCacheOpen', md).addEventListener('click', () => L.openThumbFolder());
      $('#sCacheClean', md).addEventListener('click', () => { const r = L.cleanThumbFolder(); toast(r.n ? plural(r.n, 'old thumbnail folder') + ' deleted (' + fmtBytes(r.bytes) + ')' : 'Nothing to clean up'); });
      $('#sThumbAll', md).addEventListener('click', () => { L.startThumbs(null, 'fast'); toast('Creating ' + L.progress().thumbsLeft + ' thumbnails'); refreshRoots(); });
      $('#sClear', md).addEventListener('click', async () => { closeModal(true); toast('Rebuilding all thumbnails …'); await L.clearCache(); });
      const testFf = async () => {
        s.ffmpeg = $('#sFf', md).value.trim();
        L.saveSettings();
        $('#sFfState', md).innerHTML = '<span class="hint">Searching …</span>';
        await L.detectFfmpeg();
        $('#sFfState', md).innerHTML = ffState();
        WB.stats = null; webpBoxes();
        if (L.ff) L.queueAll();
        status();
      };
      $('#sFfTest', md).addEventListener('click', testFf);
      $('#sFfPick', md).addEventListener('click', async () => {
        const r = await openFiles('Choose ffmpeg.exe', { multi: false, filter: [['ffmpeg', 'ffmpeg.exe'], ['Programs', 'exe']] });
        if (r && r[0]) { $('#sFf', md).value = r[0]; testFf(); }
      });
      if ($('#sFfDl', md)) $('#sFfDl', md).addEventListener('click', () => { closeModal(true); ffmpegDialog(); });

      // AI
      const aiRefresh = () => { const el = $('#sAiState', md); if (el) el.innerHTML = aiStateHtml(); };
      setTimeout(aiRefresh, 120); // looking for the AI environment touches many paths -> after the dialog is shown
      $('#sAiState', md).addEventListener('click', e => { if (e.target.closest('[data-act="installAi"]') && window.TFAI) window.TFAI.installDialog(); });
      const offAi = () => aiRefresh();
      L.on('ai', offAi);
      md._cleanup = () => L.removeListener('ai', offAi);
      WB.stats = null;
      webpBoxes();
      $('#sThFmt', md).addEventListener('change', e => {
        if (L.webpJob) { e.target.value = L.thumbFormat; toast('Wait until the conversion is done (or stop it).', true); return; }
        L.setThumbFormat(e.target.value); WB.stats = null; webpBoxes();
      });
      md.addEventListener('click', e => {
        const b = e.target.closest('[data-wb]');
        if (!b) return;
        if (b.dataset.wb === 'go') webpGo();
        else if (b.dataset.wb === 'stop') { L.stopWebp(); toast('Stopping after the files being converted …'); }
      });
      bindChk('#sAiAuto', 'aiAutoIndex', () => { if (s.aiAutoIndex && L.aiEnv()) L.aiIndex({ auto: true }).catch(() => {}); });
      bindChk('#sAiDl', 'aiAllowDownload');
      $('#sAiPy', md).addEventListener('change', e => { s.aiPython = e.target.value.trim(); L.saveSettings(); L.aiStop(); aiRefresh(); });
      $('#sAiPyPick', md).addEventListener('click', async () => { const r = await openFiles('Choose python.exe', { multi: false, filter: [['Python', 'python.exe'], ['Programs', 'exe']] }); if (r && r[0]) { $('#sAiPy', md).value = r[0]; s.aiPython = r[0]; L.saveSettings(); L.aiStop(); aiRefresh(); } });
      $('#sAiHf', md).addEventListener('change', e => { s.aiHfHome = e.target.value.trim(); L.saveSettings(); L.aiStop(); aiRefresh(); });
      $('#sAiIdle', md).addEventListener('change', e => { s.aiIdleMinutes = Math.max(0, parseInt(e.target.value, 10) || 0); L.saveSettings(); });
      $('#sAiDup', md).addEventListener('change', e => { s.aiDedupe = +e.target.value; L.saveSettings(); });
      $('#sAiLoad', md).addEventListener('click', () => { L.aiWarm(['text', 'vision']); setTimeout(aiRefresh, 300); });
      $('#sAiIndex', md).addEventListener('click', () => { L.aiIndex().catch(e => toast('AI index: ' + e.message, true)); setTimeout(aiRefresh, 300); });
      $('#sAiStop', md).addEventListener('click', () => { L.aiStop(); aiRefresh(); });

      // After Effects: project structure
      const impPrev = () => {
        const segs = sample ? segsFor(sample).map(x => x.n) : [];
        $('#sImpPrev', md).innerHTML = sample
          ? 'Example: <span class="mono">' + esc(sample.file) + '</span> → <b>' + (segs.length ? esc(segs.join(' › ')) : 'project root') + '</b>'
          : '';
      };
      $('#sImpMode', md).addEventListener('change', e => {
        if (e.target.value === 'custom' && !(s.aeTree && s.aeTree.nodes && s.aeTree.nodes.length)) { closeModal(true); openStructure(); return; }
        s.importMode = e.target.value; L.saveSettings();
        labelsChanged(); renderTree();
        $('#sImpPatBox', md).style.display = e.target.value === 'custom' ? 'none' : '';
        impPrev();
      });
      $('#sStruct', md).addEventListener('click', () => { closeModal(true); openStructure(); });
      impPrev();
      $('#sImpPreset', md).addEventListener('change', e => {
        if (e.target.value === '*') { $('#sImpPat', md).focus(); return; }
        $('#sImpPat', md).value = e.target.value;
        s.importPattern = e.target.value; L.saveSettings(); impPrev();
      });
      $('#sImpPat', md).addEventListener('input', () => {
        const v = $('#sImpPat', md).value.trim();
        s.importPattern = v; L.saveSettings(); impPrev();
        $('#sImpPreset', md).value = IMPORT_PRESETS.some(p => p[0] === v) ? v : '*';
      });
      $('#sOrganize', md).addEventListener('click', organizeProject);

      // updates · What's new (and what an update that is there brings)
      $('#sNewsGo', md).addEventListener('click', () => { const b = $('.stabs [data-tab="news"]', md); if (b) b.click(); });
      if (cur === 'news') newsSeen($('.stabs [data-tab="news"]', md));
      if (L.update) updateNews(L.update).then(secs => {
        const el = $('#sNewsUpd', md);
        if (!el || !secs.length) return;
        el.innerHTML = '<div class="wn-upd"><div class="row"><span>Update <b>' + esc(verLabel(L.update.version)) + '</b> is there – not installed yet</span><button class="btn sm pri" id="sNewsInst">Install …</button></div>' + newsList(secs, 'new') + '</div>';
        $('#sNewsInst', el).addEventListener('click', () => { const u = L.update; closeModal(true); if (u) openUpdate(u); });
        bindUrls(el);
      }).catch(() => { /* offline */ });
      $('#sUpd', md).addEventListener('click', async () => {
        const st = $('#sUpdState', md);
        st.innerHTML = '<span class="hint">Checking …</span>';
        try {
          const r = await L.checkUpdate({ manual: true });
          if (r.newer) { closeModal(true); openUpdate(r); }
          else if (r.dev) st.innerHTML = '<span class="hint ok">✓ Newest dev version is installed (' + esc(r.version) + ')</span>';
          else st.innerHTML = r.pending ? '<span class="hint ok">✓ Up to date (the next version is not released yet)</span>' : '<span class="hint ok">✓ Up to date (newest release on GitHub: ' + esc(verLabel(r.version)) + ')</span>';
        } catch (e) { st.innerHTML = '<span class="hint bad">Couldn\'t check: ' + esc(e.message) + '</span>'; }
        status();
      });
      if ($('#sBack', md)) $('#sBack', md).addEventListener('click', () => { closeModal(true); goBackAsk(); });
      // dev channel: click the version 5 times
      let verClicks = 0, verT = 0;
      $('#sVer', md).addEventListener('click', () => {
        clearTimeout(verT);
        verT = setTimeout(() => { verClicks = 0; }, 1500);
        if (++verClicks < 5) return;
        verClicks = 0;
        closeModal(true);
        askDevToken();
      });
      if ($('#sDevGet', md)) $('#sDevGet', md).addEventListener('click', async () => {
        const st = $('#sDevState', md);
        st.innerHTML = '<span class="hint">Asking GitHub …</span>';
        try {
          const r = await L.checkUpdate({ manual: true });
          if (!r.newer) { st.innerHTML = '<span class="hint ok">✓ Newest dev version is installed (' + esc(r.version) + (r.notes ? ' – ' + esc(r.notes) : '') + ')</span>'; status(); return; }
          st.innerHTML = '<span class="hint">Loading ' + esc(r.version) + ' …</span>';
          closeModal(true);
          installQuietly(r);
        } catch (e) { st.innerHTML = '<span class="hint bad">' + esc(e.message) + '</span>'; }
      });
      if ($('#sDevOff', md)) $('#sDevOff', md).addEventListener('click', () => {
        L.setDevChannel(false);
        closeModal(true);
        status();
        devUpdate(false);
      });
      $('#sReload', md).addEventListener('click', reloadPanel);
      bindChk('#sMemGuard', 'memGuard');
      const memTxt = () => { const m = memNow(), mb = v => Math.round(v / 1048576); const el = $('#sMem', md); if (el) el.textContent = 'Now: ' + (m.rss ? mb(m.rss) + ' MB in use' : '') + (m.limit ? ' · scripts ' + mb(m.heap) + ' of ' + mb(m.limit) + ' MB' : '') + (MG.level ? ' · ' + (MG.level > 1 ? 'almost full' : 'getting full') : ' · fine'); };
      memTxt();
      $('#sLog', md).addEventListener('click', () => { const pv = Core.path.join(L.dir, 'library-log-previous.txt'); L.reveal(BB.fs && BB.fs.existsSync(pv) ? pv : Core.path.join(L.dir, 'library-log.txt')); });
      $('#sInfoOut', md).addEventListener('click', () => { closeModal(true); exportInfoAsk(); });
      $('#sInfoIn', md).addEventListener('click', () => { closeModal(true); importInfoAsk(); });
      $('#sCfg', md).addEventListener('click', () => L.openFolder(L.dir));
      // About, What's new: links open in the browser
      bindUrls(md);
      // audio track copies
      const trkSize = async () => {
        const el = $('#sTrkSize', md);
        if (!el) return;
        const r = await L.trackDirSize();
        el.textContent = r.n ? plural(r.n, 'file') + ' · ' + fmtBytes(r.bytes) : 'Empty';
      };
      setTimeout(trkSize, 200);
      const setTrkPath = v => { s.trackPath = String(v || '').trim(); L.saveSettings(); trkSize(); };
      $('#sTrkPath', md).addEventListener('change', e => setTrkPath(e.target.value));
      $('#sTrkPick', md).addEventListener('click', async () => { const p = await pickFolderInline('Folder for audio track copies'); if (p) { $('#sTrkPath', md).value = p; setTrkPath(p); } });
      $('#sTrkOpen', md).addEventListener('click', () => L.openTrackDir());
      $('#sTrkClear', md).addEventListener('click', async () => {
        const r0 = await L.trackDirSize();
        if (!r0.n) { toast('Nothing to delete'); return; }
        if (!window.confirm('Delete ' + plural(r0.n, 'file') + ' (' + fmtBytes(r0.bytes) + ')?\n\nAfter Effects projects that use them show them as missing until you add the clips again – the panel makes them again then.')) return;
        const r = L.clearTrackDir();
        toast(r.n ? plural(r.n, 'file') + ' deleted (' + fmtBytes(r.bytes) + ')' : 'Nothing deleted – files in use?');
        trkSize();
      });
    });
    hideTip();
    if (JSON.stringify(rootsBefore) !== JSON.stringify(s.roots)) {
      if (S.view.kind === 'folder' && s.roots.indexOf(S.view.rootPath) < 0) S.view = { kind: 'all' };
      render();
    }
  }

  /* ================= Project structure in After Effects =================
     Automatic: a pattern ({root}/{folder} …). Own structure: a tree of AE folders the user arranges –
     folders can be created, renamed (only in AE, never on disk), moved and deleted. Every folder the panel
     makes in AE is tagged with an id in its comment, so renaming/moving it in AE itself is kept too. */
  function hid(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  const fkey = (root, rel) => Core.normKey(root) + '|' + (rel || '');
  const patId = names => 'p' + hid(names.join('/').toLowerCase());
  function patternNames(a, pattern, noType) {
    let pat = String(pattern === undefined ? (L.settings.importPattern || '') : pattern).trim();
    if (noType) pat = pat.replace(/\{(type|ext)\}/g, '');
    return importSegs(a, pat);
  }
  const IXC = new WeakMap();
  function aeTree() {
    const t = L.settings.aeTree;
    return t && Array.isArray(t.nodes) ? t : { nodes: [], n: 0 };
  }
  function treeIndex(t) {
    const byId = new Map(), bySrc = new Map();
    t.nodes.forEach(n => { byId.set(n.id, n); (n.srcs || []).forEach(k => bySrc.set(k, n)); });
    return { byId, bySrc };
  }
  function nodeChain(t, ix, n) {
    const out = [];
    const seen = new Set();
    while (n && !seen.has(n.id)) { seen.add(n.id); out.unshift({ n: n.name, id: n.id }); n = n.parent ? ix.byId.get(n.parent) : null; }
    return out;
  }
  // AE folders for an asset: [{ n: name, id: tag }]
  function segsFor(a) {
    if (L.settings.importMode === 'custom') {
      const t = aeTree();
      let ix = IXC.get(t);
      if (!ix) { ix = treeIndex(t); IXC.set(t, ix); }
      let rel = aRel(a);
      const rest = [];
      for (;;) {
        const nd = ix.bySrc.get(fkey(aRoot(a), rel));
        if (nd) {
          const segs = nodeChain(t, ix, nd);
          if (!nd.flat) { let prev = nd.id; rest.reverse().forEach(nm => { const id = 'a' + hid(prev + '/' + nm.toLowerCase()); segs.push({ n: nm, id }); prev = id; }); }
          return segs;
        }
        if (!rel) break;
        const i = rel.lastIndexOf('/');
        rest.push(rel.slice(i + 1));
        rel = i >= 0 ? rel.slice(0, i) : '';
      }
    }
    const names = patternNames(a);
    return names.map((n, i) => ({ n, id: patId(names.slice(0, i + 1)) }));
  }
  function eachFolder(fn) {
    L.roots.forEach(r => {
      if (!r.tree) return;
      (function walk(n, parentRel) { fn(r, n, parentRel); n.children.forEach(c => walk(c, n.rel)); })(r.tree, null);
    });
  }
  // the pattern turned into an editable tree (ids = the pattern's ids, so folders already in AE are found again)
  function treeFromPattern(pattern, base) {
    const t = base ? JSON.parse(JSON.stringify(base)) : { nodes: [], n: 0 };
    const ix = treeIndex(t);
    const nodeFor = names => {
      let parent = '', node = null;
      for (let i = 0; i < names.length; i++) {
        const id = patId(names.slice(0, i + 1));
        node = ix.byId.get(id);
        if (!node) { node = { id, name: names[i], parent, srcs: [] }; t.nodes.push(node); ix.byId.set(id, node); }
        parent = id;
      }
      return node;
    };
    eachFolder((r, n, parentRel) => {
      const k = fkey(r.path, n.rel);
      if (ix.bySrc.has(k)) return;
      const names = patternNames({ root: r.path, folder: n.rel, type: 'video', ext: 'mov' }, pattern, true);
      const pnames = parentRel === null ? null : patternNames({ root: r.path, folder: parentRel, type: 'video', ext: 'mov' }, pattern, true);
      if (!names.length) return;
      if (pnames && pnames.join('/') === names.join('/')) {
        const pn = ix.bySrc.get(fkey(r.path, parentRel));
        if (pn) pn.flat = true;
        return;
      }
      const nd = nodeFor(names);
      nd.srcs = (nd.srcs || []).concat([k]);
      ix.bySrc.set(k, nd);
    });
    return t;
  }
  // library folders that came later: add them where segsFor would put them
  function syncTree(t) {
    if (!t.nodes.length) return treeFromPattern(L.settings.importPattern || '', null);
    const ix = treeIndex(t);
    eachFolder((r, n, parentRel) => {
      const k = fkey(r.path, n.rel);
      if (ix.bySrc.has(k)) return;
      if (parentRel === null) { // a whole new library folder: from the pattern
        const add = treeFromPattern(L.settings.importPattern || '', t);
        t.nodes = add.nodes;
        Object.assign(ix, treeIndex(t));
        return;
      }
      const pn = ix.bySrc.get(fkey(r.path, parentRel));
      if (!pn || pn.flat) return;
      const id = 'a' + hid(pn.id + '/' + n.name.toLowerCase());
      let nd = ix.byId.get(id);
      if (!nd) { nd = { id, name: n.name, parent: pn.id, srcs: [] }; t.nodes.push(nd); ix.byId.set(id, nd); }
      nd.srcs.push(k);
      ix.bySrc.set(k, nd);
    });
    return t;
  }
  function saveTree(t) {
    const clean = { n: t.n || 0, nodes: t.nodes.map(n => { const o = { id: n.id, name: n.name, parent: n.parent || '' }; if (n.srcs && n.srcs.length) o.srcs = n.srcs; if (n.flat) o.flat = true; return o; }) };
    L.settings.aeTree = clean;
    L.settings.importMode = 'custom';
    L.saveSettings();
    labelsChanged();
  }
  async function aeNames(t) {
    // names changed in After Effects itself win (only in AE)
    if (!CEP.available) return 0;
    const r = await jsx('tfLib_tagged');
    if (!r || !r.ok) return 0;
    const m = new Map((r.items || []).map(x => [x.id, x.name]));
    let n = 0;
    t.nodes.forEach(nd => { const nm = m.get(nd.id); if (nm && nm !== nd.name) { nd.name = nm; n++; } });
    return n;
  }
  const srcLabel = k => {
    const i = k.indexOf('|'), rk = k.slice(0, i), rel = k.slice(i + 1);
    const r = L.roots.find(x => Core.normKey(x.path) === rk);
    return (r ? r.name : '?') + (rel ? '/' + rel : '');
  };

  /* ---- AE names in the panel: a folder renamed for After Effects (here or in AE itself) shows that name
     in the left bar, the breadcrumb and the search – the folder on disk keeps its name ---- */
  const AEN = { names: new Map(), t: 0, busy: false, cache: new Map() };
  /* The name a folder is shown with: its name in After Effects, else its own name, tidied (⚙ › General ›
     Tidy folder names): no ID at the end (Suzume_7d1a172f → Suzume), not the folder above's name again
     (YourLieInApril_E05 in “Your Lie In April” → E05), spaces for underscores. Only here – disk and AE keep theirs. */
  function folderLabel(root, rel, disk) {
    const l = aeLabel(root, rel, disk);
    if (l !== disk || L.settings.tidyNames === false || !rel) return l;   // library folders themselves keep their name
    const k = 't|' + fkey(root, rel);
    if (AEN.cache.has(k)) return AEN.cache.get(k);
    const up = rel ? (rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')).split('/').pop() : ((L.roots.find(r => r.path === root) || {}).name || '')) : '';
    const t = tidyName(disk, up);
    AEN.cache.set(k, t);
    return t;
  }
  function tidyName(n, parent) {
    const noId = x => { const m = /^(.*?)[ _.-]+([0-9a-f]{8})$/i.exec(x); return m && m[1] && /[a-f]/i.test(m[2]) && /\d/.test(m[2]) ? m[1] : x; };
    let s = noId(String(n));
    const p = noId(String(parent || '')).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (p.length >= 3) {
      // the parent's letters in front, separators ignored: cut them off (if something is left)
      let i = 0, j = 0;
      const low = s.toLowerCase();
      while (i < low.length && j < p.length) { if (/[a-z0-9]/.test(low[i])) { if (low[i] !== p[j]) break; j++; } i++; }
      if (j === p.length) { const rest = s.slice(i).replace(/^[ _.\-–—:]+/, ''); if (/[a-z0-9]/i.test(rest)) s = rest; }
    }
    if (s.indexOf(' ') < 0 && s.indexOf('_') >= 0) s = s.replace(/_+/g, ' ');
    return s.trim() || String(n);
  }
  function aeLabel(root, rel, diskName) {
    const k = fkey(root, rel);
    if (AEN.cache.has(k)) return AEN.cache.get(k);
    let label = diskName;
    if (L.settings.importMode === 'custom') {
      const t = aeTree();
      let ix = IXC.get(t);
      if (!ix) { ix = treeIndex(t); IXC.set(t, ix); }
      const n = ix.bySrc.get(k);
      if (n && (n.srcs || []).length === 1) label = AEN.names.get(n.id) || n.name || diskName;
    } else {
      const segs = segsFor({ root, folder: rel, type: 'video', ext: 'mov', name: '' });
      const last = segs[segs.length - 1];
      if (last && last.n === diskName && AEN.names.has(last.id)) label = AEN.names.get(last.id);
    }
    AEN.cache.set(k, label);
    return label;
  }
  function labelsChanged() {
    AEN.cache.clear();
    L.assets.forEach(a => { delete a._h; });
  }
  // folder names as they are in the open AE project (renamed there by hand → shows up here too)
  /* The AE project, looked at in ONE pass: its footage (the "AE" badge, the Unused filter) and the names of the
     panel's folders in it. Nothing is gone through while the project hasn't changed (its revision number) –
     moving the mouse over the panel no longer walks through every item of a big project. */
  const PJ = { sig: null, t: 0, busy: null, again: false, full: 0, n: null, f: null };
  // force: go through the project in any case (after a scan, after adding something)
  // full: not a lazy look (the panel got the focus) – see tfLib_project
  function pollProject(force, full) {
    if (!CEP.available) return Promise.resolve();
    if (PJ.busy) { if (force && !PJ.forced) PJ.again = true; return PJ.busy; }
    if (!force && Date.now() - PJ.t < 1500) return Promise.resolve();
    PJ.forced = !!force;
    // the mouse moving over the panel: only "did items come or go?" – a full look every 20 s at most
    const lazy = !force && !full && PJ.n !== null && Date.now() - PJ.full < 20000;
    PJ.busy = (async () => {
      try {
        let r = await jsx('tfLib_project', { sig: force ? null : PJ.sig, lazy: lazy, n: PJ.n, f: PJ.f });
        PJ.t = Date.now();
        if (r && r.ok && r.same) { if (!r.lazy) PJ.full = Date.now(); return; }
        if (!r || !r.ok) {
          // an older panel script in AE (restart pending): the two separate passes
          const [tg, ft] = [await jsx('tfLib_tagged'), await jsx('tfLib_footage')];
          r = { ok: !!(tg && tg.ok && ft && ft.ok), tagged: tg && tg.items, footage: ft && ft.items, sig: null };
          if (!r.ok) return;
        }
        PJ.sig = r.sig || null;
        PJ.n = typeof r.n === 'number' ? r.n : null;
        PJ.f = typeof r.f === 'string' ? r.f : null;
        PJ.full = Date.now();
        applyAeNames(r.tagged || []);
        applyInProject(r.footage || []);
      } finally {
        PJ.busy = null;
        if (PJ.again) { PJ.again = false; pollProject(true); }
      }
    })();
    return PJ.busy;
  }
  function refreshAeNames(force) { return pollProject(force); }
  function applyAeNames(items) {
    const m = new Map(items.map(x => [x.id, x.name]));
    let changed = m.size !== AEN.names.size;
    if (!changed) for (const [k, v] of m) if (AEN.names.get(k) !== v) { changed = true; break; }
    if (!changed) return;
    AEN.names = m;
    // own structure: take the AE names over, so new imports and the editor use them too
    if (L.settings.importMode === 'custom') {
      const t = JSON.parse(JSON.stringify(aeTree()));
      let n = 0;
      t.nodes.forEach(nd => { const nm = m.get(nd.id); if (nm && nm !== nd.name) { nd.name = nm; n++; } });
      if (n) saveTree(t);
    }
    labelsChanged();
    renderTree();
    renderCrumb();
  }

  // right-click a library folder › "Name in After Effects …"
  async function renameInAe(root, rel) {
    let t = JSON.parse(JSON.stringify(L.settings.importMode === 'custom' ? aeTree() : treeFromPattern(L.settings.importPattern || '', null)));
    t = syncTree(t);
    await aeNames(t);
    const ix = treeIndex(t);
    const nd = ix.bySrc.get(fkey(root, rel));
    if (!nd) { toast('This folder has no own folder in the project structure (Settings › After Effects).', true); return; }
    const nm = await askText('Name in After Effects', '“' + (rel ? rel.split('/').pop() : srcLabel(fkey(root, rel))) + '” is called (in AE and in this list – on disk it stays)', nd.name);
    if (!nm || nm === nd.name) return;
    nd.name = nm;
    const wasPattern = L.settings.importMode !== 'custom';
    saveTree(t);
    AEN.names.set(nd.id, nm);
    labelsChanged();
    renderTree();
    renderCrumb();
    if (CEP.available) {
      const r = await jsx('tfLib_organize', { items: [], apply: true, rename: [{ id: nd.id, name: nm }] });
      if (r && r.ok && r.renamed) { toast('Renamed in After Effects – the folder on disk keeps its name'); return; }
    }
    toast('Saved – new imports go into “' + nm + '”' + (wasPattern ? ' (project structure is now “own structure”)' : ''));
  }

  async function openStructure() {
    const fromPattern = L.settings.importMode !== 'custom';
    let t = JSON.parse(JSON.stringify(fromPattern ? treeFromPattern(L.settings.importPattern || '', null) : aeTree()));
    t = syncTree(t);
    const synced = await aeNames(t);
    let sel = null, edit = null;
    const kids = pid => t.nodes.filter(n => (n.parent || '') === pid).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
    const collapsed = new Set();
    const rowsHtml = () => {
      let h = '';
      const walk = (pid, d) => kids(pid).forEach(n => {
        const ch = kids(n.id).length;
        const src = (n.srcs || []).map(srcLabel);
        h += '<div class="sn' + (n.id === sel ? ' on' : '') + '" data-id="' + esc(n.id) + '" style="padding-left:' + (6 + d * 16) + 'px">' +
          '<span class="tw' + (ch && !collapsed.has(n.id) ? ' open' : '') + '">' + (ch ? '▶' : '') + '</span>' +
          '<span class="fi">▤</span>' +
          (edit === n.id ? '<input class="snIn" value="' + esc(n.name) + '">' : '<span class="snm">' + esc(n.name) + '</span>') +
          (src.length ? '<span class="src" title="' + esc(src.join('\n')) + '">← ' + esc(src[0]) + (src.length > 1 ? ' +' + (src.length - 1) : '') + '</span>' : '<span class="src own">own folder</span>') +
          (n.flat ? '<span class="src">· subfolders flat</span>' : '') + '</div>';
        if (!collapsed.has(n.id)) walk(n.id, d + 1);
      });
      walk('', 0);
      return h || '<p class="hint">No folders – everything goes into the project root.</p>';
    };
    const selNode = () => t.nodes.find(n => n.id === sel);
    const optsHtml = () => {
      const n = selNode();
      if (!n) return '<span class="hint">Select a folder.</span>';
      return '<label class="schk"' + TIP('On: files from subfolders of its library folder go directly into this folder. Off: their subfolders are made below it.') + '><input type="checkbox" id="stFlat"' + (n.flat ? ' checked' : '') + '><span>Files of subfolders directly in here</span></label>';
    };
    const body =
      '<p class="hint">How your library looks in the After Effects project panel. Names here are <b>only for After Effects</b> – the folders on disk stay as they are. Drag folders to move them, double-click to rename.' +
      (fromPattern ? ' Starting from your current pattern.' : '') + (synced ? ' ' + plural(synced, 'name') + ' taken over from After Effects.' : '') + '</p>' +
      '<div class="row"><button class="btn sm" id="stNew">+ New folder</button><button class="btn sm" id="stRen">Rename</button><button class="btn sm" id="stDel">Delete</button>' +
      '<span class="sp"></span><select id="stReset" title="Start again from a preset">' + opt([['', 'Start again from …']].concat(IMPORT_PRESETS.filter(p => p[0] && !/\{type\}/.test(p[0])))) + '</select></div>' +
      '<div class="ste" id="stTree">' + rowsHtml() + '</div>' +
      '<div id="stOpts" class="row">' + optsHtml() + '</div>';
    const ok = await openModal('Project structure in After Effects', body, [
      { label: 'Cancel', value: false },
      { label: 'Save', pri: true, value: true }
    ], md => {
      md.querySelector('.dlg').classList.add('wide');
      const tree = $('#stTree', md);
      const redraw = () => { tree.innerHTML = rowsHtml(); $('#stOpts', md).innerHTML = optsHtml(); const i = $('.snIn', md); if (i) { i.focus(); i.select(); } };
      const commitEdit = () => {
        const i = $('.snIn', md);
        if (!i) return;
        const v = i.value.trim().replace(/[\\/]/g, '-');
        const n = t.nodes.find(x => x.id === edit);
        if (n && v) n.name = v;
        edit = null;
        redraw();
      };
      tree.addEventListener('click', e => {
        if (e.target.closest('.snIn')) return;
        const r = e.target.closest('.sn');
        if (edit) commitEdit();
        const mark = () => { $$('.sn', tree).forEach(x => x.classList.toggle('on', x.dataset.id === sel)); $('#stOpts', md).innerHTML = optsHtml(); };
        if (!r) { sel = null; mark(); return; }
        sel = r.dataset.id;
        if (e.target.closest('.tw') && e.target.textContent) { const id = r.dataset.id; if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id); redraw(); return; }
        mark(); // no redraw here, or the double-click would land on a replaced row
      });
      tree.addEventListener('dblclick', e => { const r = e.target.closest('.sn'); if (r && !e.target.closest('.tw')) { sel = edit = r.dataset.id; redraw(); } });
      tree.addEventListener('keydown', e => {
        if (!e.target.classList.contains('snIn')) return;
        if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); edit = null; redraw(); }
      });
      tree.addEventListener('focusout', e => { if (e.target.classList.contains('snIn')) setTimeout(commitEdit, 0); });
      $('#stNew', md).addEventListener('click', () => {
        t.n = (t.n || 0) + 1;
        const id = 'u' + Date.now().toString(36) + t.n;
        t.nodes.push({ id, name: 'New folder', parent: sel || '', srcs: [] });
        if (sel) collapsed.delete(sel);
        sel = edit = id;
        redraw();
      });
      $('#stRen', md).addEventListener('click', () => { if (sel) { edit = sel; redraw(); } });
      $('#stDel', md).addEventListener('click', () => {
        const n = selNode();
        if (!n) return;
        // children move up, library folders of this one go where their parent folder goes
        t.nodes.forEach(x => { if (x.parent === n.id) x.parent = n.parent || ''; });
        t.nodes = t.nodes.filter(x => x !== n);
        sel = null;
        redraw();
      });
      $('#stReset', md).addEventListener('change', e => {
        if (!e.target.value) return;
        t = treeFromPattern(e.target.value, null);
        e.target.value = '';
        sel = null;
        redraw();
      });
      $('#stOpts', md).addEventListener('change', e => { if (e.target.id === 'stFlat') { const n = selNode(); if (n) n.flat = e.target.checked; redraw(); } });
      // drag a folder onto another one (or onto the empty area = project root)
      let dr = null;
      tree.addEventListener('mousedown', e => {
        const r = e.target.closest('.sn');
        if (!r || e.button !== 0 || e.target.closest('.snIn') || e.target.closest('.tw')) return;
        dr = { id: r.dataset.id, x: e.clientX, y: e.clientY, on: false };
      });
      const over = e => {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        return el && el.closest ? el.closest('#stTree .sn') : null;
      };
      md.addEventListener('mousemove', e => {
        if (!dr) return;
        if (!dr.on && Math.abs(e.clientX - dr.x) + Math.abs(e.clientY - dr.y) < 5) return;
        dr.on = true;
        tree.classList.add('dragging');
        $$('.sn.drop', tree).forEach(x => x.classList.remove('drop'));
        const r = over(e);
        if (r && r.dataset.id !== dr.id) r.classList.add('drop');
        tree.classList.toggle('droproot', !r && !!e.target.closest('#stTree'));
      });
      md.addEventListener('mouseup', e => {
        if (!dr) return;
        const d = dr; dr = null;
        tree.classList.remove('dragging', 'droproot');
        if (!d.on) return;
        const r = over(e);
        const target = r ? r.dataset.id : (e.target.closest('#stTree') ? '' : null);
        if (target === null || target === d.id) { redraw(); return; }
        // no folder into its own subfolder
        for (let p = target; p; p = (t.nodes.find(x => x.id === p) || {}).parent) if (p === d.id) { redraw(); return; }
        const n = t.nodes.find(x => x.id === d.id);
        n.parent = target;
        collapsed.delete(target);
        sel = n.id;
        redraw();
      });
    });
    hideTip();
    if (!ok) return;
    saveTree(t);
    renderTree();
    renderCrumb();
    toast('Project structure saved');
    if (CEP.available) organizeProject(true);
  }

  /* ---- Folders in the left bar: Ctrl/Shift-click selects several, dragging them onto another folder
     rearranges the After Effects project only (disk unchanged) ---- */
  const TD = { d: null };
  const fk = (root, rel) => root + '\n' + rel;
  // where a clip is in the library: a library folder it was dragged into (only in Library), else where it is on disk
  const aRoot = a => a.vroot || a.root, aRel = a => a.vroot ? a.vrel : (a.folder || '');
  const diskName = (root, rel) => rel ? rel.split('/').pop() : ((L.roots.find(r => r.path === root) || {}).name || '');
  const fkSplit = k => { const i = k.indexOf('\n'); return { root: k.slice(0, i), rel: k.slice(i + 1) }; };
  function paintFsel() {
    const multi = S.fsel.size > 1;
    $$('#tree .tn[data-rel]').forEach(x => x.classList.toggle('fsel', multi && S.fsel.has(fk(x.dataset.root, x.dataset.rel))));
  }
  // folder click with Ctrl (toggle) / Shift (range); true = handled
  function treeSelectClick(e, tn) {
    const k = fk(tn.dataset.root, tn.dataset.rel);
    if (e.ctrlKey || e.metaKey) {
      if (!S.fsel.size && S.view.kind === 'folder') S.fsel.add(fk(S.view.rootPath, S.view.rel));
      if (S.fsel.has(k)) S.fsel.delete(k); else S.fsel.add(k);
      S.fanchor = k;
      paintFsel();
      return true;
    }
    if (e.shiftKey) {
      const nodes = $$('#tree .tn[data-rel]:not([data-broken])');
      const anchor = S.fanchor || (S.view.kind === 'folder' ? fk(S.view.rootPath, S.view.rel) : null);
      const i0 = nodes.findIndex(x => fk(x.dataset.root, x.dataset.rel) === anchor), i1 = nodes.indexOf(tn);
      if (i0 < 0) return false;
      S.fsel = new Set();
      for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) S.fsel.add(fk(nodes[i].dataset.root, nodes[i].dataset.rel));
      paintFsel();
      return true;
    }
    S.fsel = new Set([k]);
    S.fanchor = k;
    return false;
  }
  function bindTreeDrag() {
    const tree = $('#tree');
    bindVfDrag(tree);
    tree.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tn = e.target.closest('.tn[data-rel]');
      if (!tn || tn.dataset.broken || e.target.closest('.tw')) return;
      const k = fk(tn.dataset.root, tn.dataset.top !== undefined ? tn.dataset.top : tn.dataset.rel);
      const list = S.fsel.size > 1 && S.fsel.has(fk(tn.dataset.root, tn.dataset.rel)) ? Array.from(S.fsel).map(fkSplit) : [fkSplit(k)];
      TD.d = { list, x: e.clientX, y: e.clientY, on: false, id: e.pointerId, el: tn };
    });
    document.addEventListener('pointermove', e => {
      const d = TD.d;
      if (!d) return;
      if (!d.on) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
        d.on = true;
        try { tree.setPointerCapture(d.id); } catch (x) { /* ignore */ }
        document.body.classList.add('treedrag');
        const g = document.createElement('div');
        g.id = 'tghost';
        const one = d.list[0];
        g.innerHTML = '▤ ' + esc(d.list.length > 1 ? d.list.length + ' folders' : folderLabel(one.root, one.rel, one.rel ? one.rel.split('/').pop() : d.el.querySelector('.nm').textContent)) + ' <i>here + in AE, not on disk</i>';
        document.body.appendChild(g);
        d.g = g;
      }
      d.g.style.transform = 'translate(' + (zx(e.clientX) + 12) + 'px,' + (zx(e.clientY) + 10) + 'px)';
      const t = treeTarget(e);
      dropMark(t ? t.row : null, t ? (t.mode === 'into' ? 'aedrop' : 'd' + t.mode) : '');
      const out = !t && outOfVf(e);
      d.g.classList.toggle('no', !t && !out);
      const hint = d.g.querySelector('i');
      const keys = d.list.map(x => fk(x.root, x.rel));
      if (hint) hint.textContent = !t ? (out ? 'back to its place' : 'here + in AE, not on disk')
        : t.row.dataset.coll || (t.par && t.par.indexOf('c:') === 0) ? 'only in Library'
        : t.mode !== 'into' && keys.every(k => parOf(k) === t.par) ? 'new order – only in Library'
        : 'here + in AE, not on disk';
    });
    const end = e => {
      const d = TD.d;
      if (!d) return;
      const t = d.on && e && e.type === 'pointerup' ? treeTarget(e) : null;
      TD.d = null;
      if (!d.on) return;
      S.swallowClick = true;
      setTimeout(() => { S.swallowClick = false; }, 50);
      document.body.classList.remove('treedrag');
      if (d.g) d.g.remove();
      dropMark(null);
      const keys = d.list.map(x => fk(x.root, x.rel));
      if (t && t.mode !== 'into') dropBetween(d.list, t);
      else if (t && t.row.dataset.coll) vfPlace(t.row.dataset.coll, d.list);
      else if (t) { vfUnplace(keys); aeMoveFolders(d.list, t.row.dataset.root, t.row.dataset.rel); }
      else if (e && e.type === 'pointerup' && outOfVf(e)) { const n = vfUnplace(keys); if (n) toast('Back to its place in the left bar'); }
    };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    // dropped on free space in the left bar: folders that are in one of My folders go back to their place
    function outOfVf(e) {
      if (!TD.d || !TD.d.list.some(x => vfPlaced().has(fk(x.root, x.rel)))) return false;
      const r = tree.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      return !(el && el.closest && el.closest('#tree .tn'));
    }
    // into a folder (middle of its row), or between two (upper / lower part of a row: before / after it)
    function treeTarget(e) {
      const s = dropSpot(e);
      if (!s) return null;
      if (s.row.dataset.coll) return { row: s.row, mode: 'into' };   // My folders: library folders go inside
      // not onto one of the dragged folders or into one of their subfolders (as the left bar shows them)
      const tk = fk(s.row.dataset.root, s.row.dataset.rel);
      if (TD.d.list.some(x => vDescendants(fk(x.root, x.rel)).has(tk))) return null;
      if (s.zone === 'into') return { row: s.row, mode: 'into' };
      const tt = s.row.dataset.top !== undefined ? fk(s.row.dataset.root, s.row.dataset.top) : tk;
      if (tt !== tk && TD.d.list.some(x => vDescendants(fk(x.root, x.rel)).has(tt))) return null;
      const par = parOf(tt);
      // only library folders themselves stand at the top – a subfolder dropped there goes inside instead
      if (par === 'top' && TD.d.list.some(x => x.rel !== '')) return { row: s.row, mode: 'into' };
      return { row: s.row, mode: s.zone, par, tk: tt };
    }
  }
  // My folders: drag one onto another to put it inside, onto "My folders" for the top level
  function bindVfDrag(tree) {
    let d = null;
    const TOP = { top: true, classList: { add() {}, remove() {} }, dataset: { vroot: '1' } };
    // a My folder goes into another one, between two (before / after), or next to the library folders at the top
    const target = e => {
      if (!d) return null;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const s = dropSpot(e);
      if (!s) {
        // free space in the left bar: to the top level
        const r = tree.getBoundingClientRect(), inTree = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        return inTree && !(el && el.closest && el.closest('#tree .tn')) && (vfGet(d.id) || {}).parent ? { row: TOP, top: true, mode: 'into' } : null;
      }
      if (s.row.dataset.coll) {
        const id = s.row.dataset.coll;
        if (id === d.id || vfDesc(d.id).some(x => x.id === id)) return null;
        return { row: s.row, mode: s.zone, id };
      }
      // a library folder at the top: My folders stand above them – this one goes last among them
      if (parOf(fk(s.row.dataset.root, s.row.dataset.rel)) !== 'top') return null;
      return { row: s.row, mode: s.zone === 'after' ? 'after' : 'before', lib: true };
    };
    tree.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tn = e.target.closest('.tn[data-coll]');
      if (!tn || e.target.closest('.tw')) return;
      d = { id: tn.dataset.coll, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId };
    });
    document.addEventListener('pointermove', e => {
      if (!d) return;
      if (!d.on) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
        d.on = true;
        try { tree.setPointerCapture(d.pid); } catch (x) { /* ignore */ }
        const g = document.createElement('div');
        g.id = 'tghost';
        g.innerHTML = '▦ ' + esc((vfGet(d.id) || {}).name || '') + ' <i>only in Library</i>';
        document.body.appendChild(g);
        d.g = g;
      }
      d.g.style.transform = 'translate(' + (zx(e.clientX) + 12) + 'px,' + (zx(e.clientY) + 10) + 'px)';
      const t = target(e);
      dropMark(t && !t.top ? t.row : null, t ? (t.mode === 'into' ? 'vdrop' : 'd' + t.mode) : '');
      d.g.classList.toggle('no', !t);
    });
    const end = e => {
      if (!d) return;
      const cur = d, t = cur.on && e && e.type === 'pointerup' ? target(e) : null;
      d = null;
      if (!cur.on) return;
      S.swallowClick = true;
      setTimeout(() => { S.swallowClick = false; }, 50);
      if (cur.g) cur.g.remove();
      dropMark(null);
      if (!t) return;
      if (t.top) vfMove(cur.id, null);
      else if (t.mode === 'into') vfMove(cur.id, t.id);
      else vfBetween(cur.id, t);
    };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  }

  /* ---- dropping into the left bar: where, and the line that shows it ---- */
  function dropSpot(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const row = el && el.closest ? el.closest('#tree .tn[data-coll], #tree .tn[data-rel]') : null;
    if (!row || row.dataset.broken) return null;
    const r = row.getBoundingClientRect(), f = (e.clientY - r.top) / Math.max(1, r.height);
    return { row, zone: f < 0.3 ? 'before' : f > 0.7 ? 'after' : 'into' };
  }
  function dropMark(row, cls) {
    $$('#tree .tn.aedrop, #tree .tn.vdrop, #tree .tn.dbefore, #tree .tn.dafter').forEach(x => { if (x !== row || !x.classList.contains(cls)) x.classList.remove('aedrop', 'vdrop', 'dbefore', 'dafter'); });
    if (row && cls) { row.style.setProperty('--ind', (parseFloat(row.style.paddingLeft) || 8) + 14 + 'px'); row.classList.add(cls); }
  }
  // `sibs` with the ones in `keys` moved before / after `anchor`
  function reordered(sibs, keys, anchor, after) {
    const rest = sibs.filter(k => keys.indexOf(k) < 0);
    let i = rest.indexOf(anchor);
    i = i < 0 ? rest.length : i + (after ? 1 : 0);
    rest.splice.apply(rest, [i, 0].concat(keys.filter(k => sibs.indexOf(k) >= 0)));
    return rest;
  }
  function setFolderOrder(pkey, list) {
    if (!L.settings.folderOrder || typeof L.settings.folderOrder !== 'object') L.settings.folderOrder = {};
    L.settings.folderOrder[pkey] = list;
  }
  /* library folders dropped between two folders: they go where those are (in the left bar and in AE, like a drop
     into their parent) and stand there in that order – the order itself is only in Library (AE sorts by name) */
  async function dropBetween(list, t) {
    const keys = list.map(x => fk(x.root, x.rel)), after = t.mode === 'after', par = t.par;
    if (par.indexOf('c:') === 0) {
      const id = par.slice(2), c = vfGet(id);
      if (!c) return;
      if (!keys.every(k => parOf(k) === par)) vfPlace(id, list);
      c.folders = reordered((c.folders || []).slice(), keys, t.tk, after);
      L.saveSettings(); renderTree();
      return;
    }
    if (!keys.every(k => parOf(k) === par)) {
      vfUnplace(keys);
      if (!keys.every(k => parOf(k) === par)) {
        if (par === 'top') await aeMoveFolders(list, null, null, { beside: fkSplit(t.tk) });
        else { const p = fkSplit(par.slice(2)); await aeMoveFolders(list, p.root, p.rel); }
      }
      if (!keys.every(k => parOf(k) === par)) return;   // it could not go there (the toast said why)
    }
    if (par === 'top') {
      const sibs = rootsInOrder().map(r => r.path), paths = list.map(x => x.root);
      setFolderOrder('', reordered(sibs, paths, fkSplit(t.tk).root, after));
    } else setFolderOrder(par.slice(2), reordered(vChildren(par.slice(2)), keys, t.tk, after));
    L.saveSettings();
    renderTree();
  }
  // a My folder dropped between two: into their parent, at that place
  function vfBetween(id, t) {
    const c = vfGet(id);
    if (!c) return;
    const anchor = t.lib ? null : vfGet(t.id), parent = anchor ? anchor.parent || null : null;
    if ((c.parent || null) !== parent && !vfMove(id, parent)) return;
    const arr = vfs(), from = arr.indexOf(c);
    if (from < 0) return;
    arr.splice(from, 1);
    let i = anchor ? arr.indexOf(anchor) : -1;
    i = i < 0 ? arr.length : i + (t.mode === 'after' ? 1 : 0);
    arr.splice(i, 0, c);
    L.saveSettings();
    renderTree();
  }

  /* the AE folders of the library folders in `list` go inside the AE folder of (droot, drel) –
     o.beside: next to that folder instead (same AE parent, the top level if it has none) */
  async function aeMoveFolders(list, droot, drel, o) {
    let t = JSON.parse(JSON.stringify(L.settings.importMode === 'custom' ? aeTree() : treeFromPattern(L.settings.importPattern || '', null)));
    t = syncTree(t);
    let ix = treeIndex(t);
    const bn = o && o.beside ? ix.bySrc.get(fkey(o.beside.root, o.beside.rel)) : null;
    if (o && o.beside && !bn) { toast('That folder has no folder of its own in the AE structure (Settings › After Effects).', true); return; }
    const dn = bn ? (bn.parent ? ix.byId.get(bn.parent) || null : null) : ix.bySrc.get(fkey(droot, drel));
    if (!dn && !bn) { toast('That folder has no folder of its own in the AE structure (Settings › After Effects).', true); return; }
    // a selected subfolder of another selected folder moves along with it anyway
    const top = list.filter(s => !list.some(o => o !== s && !(o.root === s.root && o.rel === s.rel) && vDescendants(fk(o.root, o.rel)).has(fk(s.root, s.rel))));
    const done = [], skipped = [];
    for (const s of top) {
      const nm = s.rel ? s.rel.split('/').pop() : (L.roots.find(r => r.path === s.root) || {}).name;
      const sn = ix.bySrc.get(fkey(s.root, s.rel));
      if (!sn || sn === dn || (dn ? sn.parent === dn.id : !sn.parent)) { skipped.push(nm); continue; }
      let cyc = false;
      for (let p = dn; p; p = p.parent ? ix.byId.get(p.parent) : null) if (p === sn) { cyc = true; break; }
      if (cyc) { skipped.push(nm); continue; }
      if ((sn.srcs || []).length > 1) {
        // other library folders shared this AE folder: they stay, this one gets its own
        const k = fkey(s.root, s.rel);
        sn.srcs = sn.srcs.filter(x => x !== k);
        t.n = (t.n || 0) + 1;
        t.nodes.push({ id: 'u' + Date.now().toString(36) + t.n, name: nm, parent: dn ? dn.id : '', srcs: [k] });
        ix = treeIndex(t);
      } else sn.parent = dn ? dn.id : '';
      done.push(folderLabel(s.root, s.rel, nm));
    }
    if (!done.length) { toast(skipped.length ? 'Already there in After Effects.' : 'Nothing to move.'); return; }
    saveTree(t);
    renderTree();
    const into = dn ? nodeChain(t, treeIndex(t), dn).map(x => x.n).join(' › ') : 'top level';
    toast((done.length > 1 ? done.length + ' folders' : '“' + done[0] + '”') + ' → ' + into + ' (here and in After Effects – on disk nothing changes)');
    if (CEP.available) organizeProject(true);
  }
  function aeMoveFolder(root, rel, droot, drel) { return aeMoveFolders([{ root, rel }], droot, drel); }
  // left bar: folders that look different in AE (moved / renamed) get a small "AE" mark
  function aePlacement(root, rel) {
    if (L.settings.importMode !== 'custom') return null;
    const t = aeTree();
    let ix = IXC.get(t);
    if (!ix) { ix = treeIndex(t); IXC.set(t, ix); }
    const n = ix.bySrc.get(fkey(root, rel));
    if (!n) return null;
    const name = rel ? rel.split('/').pop() : (L.roots.find(r => r.path === root) || {}).name;
    let moved = false;
    if (rel) {
      const prel = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '';
      const pn = ix.bySrc.get(fkey(root, prel));
      moved = !!pn && n.parent !== pn.id && n !== pn;
    }
    if (!moved && n.name === name) return null;
    return nodeChain(t, ix, n).map(x => x.n).join(' › ');
  }
  function resetAePlacement(list) {
    const t = JSON.parse(JSON.stringify(aeTree()));
    const ix = treeIndex(t);
    let n = 0;
    for (const s of list) {
      const nd = ix.bySrc.get(fkey(s.root, s.rel));
      if (!nd) continue;
      nd.name = s.rel ? s.rel.split('/').pop() : (L.roots.find(r => r.path === s.root) || {}).name;
      if (s.rel) {
        const prel = s.rel.indexOf('/') >= 0 ? s.rel.slice(0, s.rel.lastIndexOf('/')) : '';
        const pn = ix.bySrc.get(fkey(s.root, prel));
        if (pn && pn !== nd) nd.parent = pn.id;
      }
      AEN.names.delete(nd.id);
      n++;
    }
    if (!n) return;
    saveTree(t);
    renderTree();
    renderCrumb();
    toast((n > 1 ? n + ' folders are' : 'The folder is') + ' back in the library\'s structure in After Effects');
    if (CEP.available) {
      jsx('tfLib_organize', { items: [], apply: true, rename: t.nodes.filter(x => list.some(s => (x.srcs || []).indexOf(fkey(s.root, s.rel)) >= 0)).map(x => ({ id: x.id, name: x.name })) })
        .then(() => organizeProject(true));
    }
  }


  // sort everything imported from the library into the project structure
  async function organizeProject(quiet) {
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    const r = await jsx('tfLib_footage');
    if (!r || !r.ok) { toast('Error: ' + ((r && r.error) || 'unknown'), true); return; }
    const items = [];
    for (const it of r.items) {
      const a = L.assetForFile(it.path);
      if (a) items.push({ id: it.id, segs: segsFor(a) });
    }
    if (!items.length) { if (quiet !== true) toast('Nothing from the library is in this project yet.'); return; }
    const res = await jsx('tfLib_organize', { items, apply: L.settings.importMode === 'custom' });
    if (!res || !res.ok) { toast('Error: ' + ((res && res.error) || 'unknown'), true); return; }
    if (quiet !== true) toast(res.moved ? plural(res.moved, 'item') + ' sorted' + (res.removed ? ' · ' + plural(res.removed, 'empty folder') + ' removed' : '') : 'Everything is already in place');
  }

  /* ---- hover explanations ---- */
  let tipT = null, tipEl = null;
  function bindTips() {
    document.addEventListener('mouseover', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t === tipEl) return;
      hideTip();
      if (!t) return;
      tipEl = t;
      tipT = setTimeout(() => showTip(t), t.querySelector && t.querySelector('.qm') && e.target.closest('.qm') ? 60 : 450);
    });
    document.addEventListener('mousedown', hideTip);
  }
  function showTip(t) {
    const box = $('#tipbox');
    box.textContent = t.dataset.tip;
    box.classList.add('on');
    const r = t.getBoundingClientRect(), W = zx(window.innerWidth), H = zx(window.innerHeight);
    const w = Math.min(320, W - 16);
    box.style.maxWidth = w + 'px';
    let x = zx(r.left), y = zx(r.bottom) + 6;
    if (x + box.offsetWidth > W - 8) x = W - box.offsetWidth - 8;
    if (y + box.offsetHeight > H - 8) y = zx(r.top) - box.offsetHeight - 6;
    box.style.left = Math.max(8, x) + 'px';
    box.style.top = Math.max(8, y) + 'px';
  }
  function hideTip() { clearTimeout(tipT); tipEl = null; const b = $('#tipbox'); if (b) b.classList.remove('on'); }

  // folder picker from inside an open dialog (without closing it)
  function pickFolderInline(title) {
    const r = CEP.openDialog(false, true, title);
    if (r === null) { const p = window.prompt(title + ' – path:'); return Promise.resolve(p || null); }
    return Promise.resolve(r[0] || null);
  }
  function reloadPanel() {
    // the AI worker (a Python process with the model in the graphics card's memory) would outlive the page
    try { if (L.ai) L.aiStop(); } catch (e) { /* ignore */ }
    try { L.flushAll(); } catch (e) { /* ignore */ }
    location.reload();
  }

  /* ================= AI search (SigLIP 2, like AMVerge's Scene Scout) ================= */
  function renderAiButton() {
    const b = $('#qAi');
    if (!b) return;
    b.classList.toggle('on', S.aiMode);
    b.classList.toggle('busy', L.aiLoading);
    const nb = $('#qName');
    if (nb) nb.classList.toggle('on', !S.aiMode);
    b.title = S.aiMode ? 'AI search on – describe a scene and press Enter (click: back to name search)' : 'AI search – describe a scene, e.g. “girl crying in the rain”';
  }
  function setAiMode(on) {
    if (on && !L.settings.aiEnabled) { L.settings.aiEnabled = true; L.saveSettings(); }
    if (on && !L.aiEnv()) { aiSetupDialog(); return; }
    S.aiMode = on;
    closePop();
    const q = $('#q');
    q.placeholder = on ? 'Describe a scene … ↵' : 'Search';
    document.body.classList.toggle('ai-mode', on);
    if (!on && S.ai) { S.ai = null; S.q = q.value.trim(); renderGrid(); }
    else if (!on) { S.q = q.value.trim(); renderGrid(); }
    else {
      S.q = '';
      renderGrid();
      L.aiStart().catch(() => {}); // quick: the model's parts load when needed (the text part while typing)
    }
    renderAiButton();
    renderCrumb();
    q.focus();
  }
  function clearAi() {
    S.ai = null;
    $('#q').value = '';
    $('.search').classList.remove('has');
    renderGrid();
  }
  // text search, or query = { like: asset } ("similar scenes") / { images: [path] } ("search by picture")
  async function runAiSearch(text, query, label) {
    if (!text && !query) { clearAi(); return; }
    closeTools();
    if (!S.aiMode) {
      if (!L.aiEnv()) { aiSetupDialog(); return; }
      S.aiMode = true;
      document.body.classList.add('ai-mode');
      $('#q').placeholder = 'Describe a scene … ↵';
    }
    if (query) { $('#q').value = ''; $('.search').classList.remove('has'); }
    renderAiButton();
    toast(text && !query && L.aiParts.text !== 'ready' ? 'Searching … (new words load the AI model first – a few seconds)' : 'Searching …');
    try {
      const dd = L.settings.aiDedupe == null ? 0.95 : +L.settings.aiDedupe;
      const scope = query && query.scope ? query.scope : null;
      blog('AI search: ' + (text ? '"' + text + '"' : query && query.like ? 'similar to ' + query.like.name : query && query.likes ? 'character ' + label + ' (' + query.likes.length + ' clips)' : 'by picture') + ' in ' + aiScopeLabel(scope || undefined));
      const ch = query && query.likes && S.activeChar ? S.activeChar : null;
      const hits = await L.aiSearch(text, ch ? 2500 : 600, aiScopeKeys(scope || undefined), query, { dedupe: dd });
      blog('AI results: ' + hits.length);
      // look-alikes (the opening in every episode …) sit behind the best one: “+3” on its card
      // each clip once: the same file can come from two indexes (a library folder inside another one)
      const dups = new Map(), order = [], seen = new Set();
      let nDup = 0;
      hits.forEach(h => {
        const k = h.a.key;
        if (seen.has(k) || h.dupOf === k) return;
        seen.add(k);
        if (h.dupOf) { if (!dups.has(h.dupOf)) dups.set(h.dupOf, []); dups.get(h.dupOf).push(k); nDup++; }
        else order.push(k);
      });
      if (seen.size < hits.length) blog('AI results: ' + (hits.length - seen.size) + ' came twice (same file in two indexes)');
      S.ai = { q: label || text, query: query || null, order, dups, open: new Set(), all: false, nDup, score: new Map(hits.map(h => [h.a.key, h.score])) };
      if (ch) charResults(ch, hits);
      S.aiBack = null;
      $('#gridwrap').scrollTop = 0;
      renderGrid();
      if (!hits.length) toast('No AI index yet – it is built in the background after the thumbnails (see status bar).', true);
      else if (L.aiLeft) toast('Still indexing ' + L.aiLeft + ' clips – results get more complete.');
      if (!L.aiLeft && L.aiShouldAutoIndex()) L.aiIndex({ auto: true }).catch(() => {});
    } catch (e) {
      toast('AI search failed: ' + e.message, true);
    }
    renderAiButton();
  }
  function aiSetupDialog() {
    openModal('AI search',
      '<p>AI search finds clips by describing them – “girl crying in the rain”, “close-up of eyes”, “city at night”. It uses Google\'s <b>SigLIP 2</b>, the same model as Scene Scout in AMVerge, and runs on your graphics card.</p>' +
      '<p class="hint bad">No AI environment found.</p>' +
      '<p class="hint"><b>Install AI</b> puts everything into one folder with one click (≈ 8 GB, independent of AMVerge). If you use AMVerge 2 with Scene Scout, the panel finds that by itself instead.</p>' +
      '<p class="hint">Or point the panel to any Python with <span class="mono">torch</span> + <span class="mono">transformers</span> under ⚙ › AI search.</p>',
      [{ label: 'Settings', value: 'set' }, { label: 'Install AI …', pri: true, value: 'install' }]).then(v => { if (v === 'set') openSettings('ai'); else if (v === 'install' && window.TFAI) window.TFAI.installDialog(); });
  }
  function aiStateHtml() {
    const env = L.aiEnv();
    let h = '';
    if (!env) h += '<p class="hint bad">No AI installed. <button class="btn sm" data-act="installAi">Install AI …</button></p>';
    else {
      h += '<p class="hint">' + (env.source === 'amverge' ? 'Using AMVerge\'s Scene Scout environment' : env.source === 'own' ? 'Using the panel\'s own AI' : 'Using your Python') +
        ' · model ' + (env.modelReady ? '<span class="ok">downloaded</span>' : '<span class="bad">not downloaded yet</span>') + '<br><span class="mono">' + esc(env.python) + '</span></p>';
    }
    if (L.aiState === 'ready' && L.aiInfo) {
      const dev = L.aiInfo.gpu || (L.aiInfo.device && L.aiInfo.device !== 'fake' ? L.aiInfo.device : '');
      const pn = { text: 'words', vision: 'pictures' };
      const part = k => L.aiParts[k] === 'loading' ? pn[k] + ' (loading …)' : L.aiParts[k] === 'ready' ? pn[k] : '';
      const inMem = ['text', 'vision'].map(part).filter(Boolean);
      h += '<p class="hint ok">✓ Ready' + (dev ? ' on ' + esc(dev) : '') + (L.aiLeft ? ' · indexing ' + L.aiLeft + ' clips' : '') + '</p>' +
        '<p class="hint">' + (inMem.length ? 'Model in memory: ' + inMem.join(', ') : 'Model not in memory – it loads when needed (a few seconds). Characters, similar scenes and words searched before don\'t need it.') + '</p>';
    } else if (L.aiState === 'loading') h += '<p class="hint">Starting …</p>';
    else if (L.aiState === 'error') h += '<p class="hint bad">' + esc(L.aiError) + '</p>';
    else h += '<p class="hint">Not running – starts in a moment with the first AI search' + (L.settings.aiAutoIndex ? ' or for indexing' : '') + '. The model loads only when needed.</p>';
    return h;
  }

  /* ================= ffmpeg ================= */
  function ffmpegDialog() {
    if (L.ff) { toast('ffmpeg ' + L.ff.version + ' is ready.'); return; }
    const win = Core.IS_WIN;
    const body =
      '<p>ffmpeg makes the thumbnails for videos, sequences, EXR, TIF, PSD and audio, and the hover previews. Without it you only get previews for PNG, JPG and SVG.</p>' +
      (win
        ? '<p class="hint">Download: free static build from <span class="mono">github.com/BtbN/FFmpeg-Builds</span> (≈ 200 MB download, checksum-verified). It is stored in <span class="mono">' + esc(L.ffHome || Core.path.join(L.dir, 'ffmpeg')) + '</span> and used only by this panel.</p>'
        : '<p class="hint">On macOS install it with <span class="mono">brew install ffmpeg</span>, then press “Choose ffmpeg …” or restart the panel.</p>') +
      '<p class="hint">Already have ffmpeg somewhere? Choose its ffmpeg.exe instead.</p>' +
      '<div id="ffState" class="hint"></div>';
    const btns = [
      { label: 'Choose ffmpeg …', click: async md => {
        const r = await openFiles('Choose ffmpeg.exe', { multi: false, filter: [['ffmpeg', 'ffmpeg.exe'], ['Programs', 'exe']] });
        if (!r || !r[0]) return;
        L.settings.ffmpeg = r[0]; L.saveSettings();
        await L.detectFfmpeg();
        if (L.ff) { closeModal(true); toast('ffmpeg ' + L.ff.version + ' found – building thumbnails …'); L.queueAll(); }
        else $('#ffState', md).innerHTML = '<span class="bad">That file doesn\'t work as ffmpeg.</span>';
        status();
      } },
      { label: 'Later', value: null }
    ];
    if (win) btns.push({
      label: 'Download', pri: true, click: async (md, btn) => {
        if (md._done) { closeModal(true); return; }
        btn.disabled = true;
        md._busy = true;
        const st = $('#ffState', md);
        try {
          const r = await L.downloadFfmpeg((stage, got, total) => {
            if (stage === 'check') st.textContent = 'Looking for the newest build …';
            else if (stage === 'download') st.textContent = 'Downloading ' + Math.round(got / 1e6) + (total ? ' / ' + Math.round(total / 1e6) : '') + ' MB …';
            else if (stage === 'unpack') st.textContent = 'Unpacking …';
          });
          md._busy = false;
          if (!L.ff) throw new Error('downloaded, but it doesn\'t start (' + r.path + ')');
          st.innerHTML = '<span class="ok">✓ ffmpeg ' + esc(L.ff.version) + ' installed – building thumbnails …</span>';
          md._done = true;
          btn.textContent = 'OK';
          btn.disabled = false;
          status();
          render(true);
        } catch (e) {
          md._busy = false;
          btn.disabled = false;
          st.innerHTML = '<span class="bad">Download failed: ' + esc(e.message) + '</span>';
        }
      }
    });
    openModal('ffmpeg for previews', body, btns);
  }

  /* ================= Updates ================= */
  // on panel start: look for a new version on GitHub (at most once an hour) and – if wanted – install it right away
  function autoCheckUpdate() {
    const s = L.settings;
    const mode = s.autoUpdate === true ? 'auto' : s.autoUpdate === false ? 'off' : (s.autoUpdate || 'auto');
    if (mode === 'off' || (!L.devChannel && Date.now() - (s.lastUpdateCheck || 0) < 3600 * 1000)) return;
    L.checkUpdate().then(r => {
      if (!r.newer) return;
      if (mode === 'auto' && !r.skipped && L.installKind() !== 'dev') installQuietly(r);
      else toast('Update ' + verLabel(r.version) + ' available' + (r.skipped ? ' (the version you went back from)' : '') + ' – click the update badge at the bottom right.');
    }).catch(() => { /* offline: try again next time */ });
  }
  // the dev channel needs a GitHub token that may read the private dev repo – without it GitHub gives nothing
  async function askDevToken() {
    const had = !!L.settings.devToken;
    const tok = await openModal('Dev channel',
      '<p class="hint">Loads unreleased versions from the private repo <span class="mono">' + esc(L.devRepo) + '</span>. Needs a GitHub token with read access to it – it stays in the settings on this computer.</p>' +
      '<div class="fr"><label>GitHub token</label><input id="devTok" type="password" spellcheck="false" autocomplete="off" placeholder="' + (had ? 'saved – leave empty to keep it' : 'github_pat_…') + '"></div>',
      [{ label: 'Cancel', value: null }].concat(had ? [{ label: 'Forget token', value: '\u0000forget' }] : []).concat([{ label: 'Use dev channel', pri: true, value: md => $('#devTok', md).value.trim() || (had ? '\u0000keep' : '') }]),
      md => { const i = $('#devTok', md); i.focus(); i.addEventListener('keydown', e => { if (e.key === 'Enter') $('.ft .pri', md).click(); }); });
    if (tok === null || tok === '') return;
    if (tok === '\u0000forget') { L.setDevChannel(false, ''); status(); devUpdate(false); return; }
    L.setDevChannel(true, tok === '\u0000keep' ? undefined : tok);
    status();
    devUpdate(true);
  }
  // a version as people see it: v1.0.0 (inside it is 1.19.0 – see Core.shownVer), dev versions as they are
  function verLabel(v) { return /^v?\d/.test(String(v)) ? 'v' + Core.shownVer(v) : String(v); }
  // switched to the dev channel (on) or back to releases (off): load that version right away
  async function devUpdate(on) {
    toast(on ? 'Dev channel on – loading the newest dev version …' : 'Dev channel off – loading the newest release …');
    try {
      const r = await L.checkUpdate(on ? { manual: true } : { exact: true });
      if (r.newer) { installQuietly(r); return; }
      toast(on ? 'The newest dev version is already installed' : (r.pending ? 'The newest release is not ready yet – try again in a few minutes' : 'Release ' + verLabel(r.version) + ' is installed'));
    } catch (e) {
      // switching on didn't work (wrong token, no access, offline): the panel stays on releases
      if (on) L.setDevChannel(false, /token|access/i.test(e.message) ? '' : undefined);
      toast((on ? 'Dev channel: ' : 'Release: ') + e.message, true);
    }
    status();
  }
  async function installQuietly(upd) {
    try {
      const r = await L.installUpdate(upd);
      if (r.restart) {
        S.restartPending = r.version;
        status();
        toast('Library ' + verLabel(r.version) + ' is installed – restart After Effects to use it.');
        return;
      }
      L.settings.justUpdated = r.version;
      L.settings.justUpdatedNotes = upd.notes || '';
      L.flushSettings();
      // reload when nothing is going on (no dialog, no drag, the tools window closed, no tool, scene pack or AI
      // install at work – a reload would stop them half-way)
      const working = () => (window.TFTools && (window.TFTools.isOpen() || window.TFTools.busy())) || L.packBusy() || L.aiInstallRunning() || !!L._modelJob;
      const go = () => { if (modalOpen() || S.pd || menuOpen() || working()) { setTimeout(go, 2000); return; } reloadPanel(); };
      setTimeout(go, 800);
    } catch (e) {
      toast('Automatic update failed: ' + e.message, true);
      status();
    }
  }
  function openUrl(url) {
    if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) { try { window.cep.util.openURLInDefaultBrowser(url); return; } catch (e) { /* fall through */ } }
    L.openUrl(url);
  }
  function openUpdate(upd) {
    const kind = L.installKind();
    const dev = kind === 'dev';
    const body =
      '<p>Installed: <b>' + esc(verLabel(L.version)) + '</b> → new: <b>' + esc(verLabel(upd.version)) + '</b></p>' +
      '<div id="uNews" class="wn">' + (upd.notes ? '<p class="hint">' + esc(upd.notes) + '</p>' : '') + '</div>' +
      (dev ? '<p class="hint bad">This panel runs from a git checkout / linked folder. Update it with <span class="mono">git pull</span>.</p>' : '') +
      (upd.skipped ? '<p class="hint">You went back from this version – that is why it was not installed by itself.</p>' : '') +
      (kind === 'readonly' ? '<p class="hint">This copy was installed with the ZXP Installer into a write-protected folder. The update goes into your user folder instead – After Effects uses the newer one, and from then on updates install themselves. Restart After Effects afterwards.</p>' : '') +
      '<div id="uState" class="hint"></div>';
    updateNews(upd).then(secs => { const el = $('#uNews'); if (el && secs.length) { el.innerHTML = '<h3>What\'s new</h3>' + newsList(secs); bindUrls(el); } }).catch(() => { /* the notes stay */ });
    openModal('Update available', body, [
      { label: 'Later', value: null },
      {
        label: 'Install update', pri: true, id: 'uGo', click: async (md, btn) => {
          if (md._done) { closeModal(true); return; }
          if (dev) return;
          btn.disabled = true;
          md._busy = true;
          const st = $('#uState', md);
          try {
            const r = await L.installUpdate(upd, (i, n) => { st.textContent = 'Downloading ' + i + ' / ' + n + ' …'; });
            md._busy = false;
            if (r.restart) {
              S.restartPending = r.version;
              st.innerHTML = '<span class="ok">✓ ' + esc(verLabel(r.version)) + ' installed.</span> Restart After Effects to finish.';
              btn.textContent = 'OK';
              btn.disabled = false;
              md._done = true;
            } else {
              st.innerHTML = '<span class="ok">✓ ' + esc(verLabel(r.version)) + ' installed – reloading …</span>';
              L.settings.justUpdated = r.version; L.flushSettings();
              setTimeout(reloadPanel, 700);
            }
          } catch (e) {
            md._busy = false;
            btn.disabled = false;
            st.innerHTML = '<span class="bad">Update failed: ' + esc(e.message) + '</span>';
          }
          status();
        }
      }
    ]);
  }

  /* ---- Go back: an update keeps the panel as it was (".previous" in the panel's folder) – boot.js puts it back,
     here and on the "Library did not start" screen. The version left is not installed again by itself. ---- */
  const prevName = pv => verLabel(pv.version) + (pv.dev ? ' (dev ' + pv.dev + ')' : '');
  function prevRow() {
    const pv = L.previousVersion();
    if (!pv || !window.TF_BOOT || !window.TF_BOOT.goBack) return '';
    return '<div class="row"><span class="hint">Before the last update: <b>' + esc(prevName(pv)) + '</b></span><button class="btn sm" id="sBack"' +
      TIP('Puts the panel as it was before the last update in place again – it is still on this computer. The version you leave is not installed again by itself; “Check now” still offers it.') + '>Go back to it …</button></div>';
  }
  async function goBackAsk() {
    const pv = L.previousVersion();
    if (!pv || !window.TF_BOOT || !window.TF_BOOT.goBack) { toast('There is no version before on this computer.', true); return; }
    const ok = await openModal('Go back to ' + esc(prevName(pv)),
      '<p>The panel as it was before the last update is put in place again.</p>' +
      '<p class="hint">The version you leave – ' + esc(verLabel(L.version)) + ' – is not installed again by itself. Settings › System › <b>Check now</b> still offers it. Your library folders, tags and settings stay as they are.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Go back', pri: true, value: true }]);
    if (!ok) return;
    try {
      try { L.flushAll(); } catch (e) { /* ignore */ }
      const r = await window.TF_BOOT.goBack({ require: window.cep_node && window.cep_node.require ? window.cep_node.require : require, dir: CEP.extPath });
      blog('went back to ' + r.version + (r.restart ? ' (After Effects has to restart)' : ''));
      if (r.restart) { S.restartPending = pv.version; status(); toast('Version ' + r.version + ' is back – restart After Effects to use it.'); return; }
      toast('Version ' + r.version + ' is back – reloading …');
      setTimeout(reloadPanel, 800);
    } catch (e) { toast('Could not go back: ' + ((e && e.message) || e), true); }
  }

  /* ================= What's new ================= */
  // the panel's CHANGELOG.md as a list per version; an update's own list shows what it brings before it is installed
  const bindUrls = el => $$('[data-url]', el).forEach(a => { if (a._u) return; a._u = 1; a.addEventListener('click', e => { e.preventDefault(); openUrl(a.dataset.url); }); });
  function mdInline(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![*\w])/g, '$1<i>$2</i>')
      .replace(/`([^`]+)`/g, '<span class="mono">$1</span>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="#" data-url="$2">$1</a>');
  }
  function newsList(secs, tag) {
    const cur = Core.shownVer(L.version);
    return secs.map(x => '<div class="wn-v' + (tag ? ' new' : '') + '"><h4>' + esc(x.dev ? 'In development (dev)' : x.title) +
      (tag ? '<span class="wn-tag">' + esc(tag) + '</span>' : !L.devChannel && !x.old && x.ver === cur ? '<span class="wn-tag cur">installed</span>' : L.devChannel && x.dev ? '<span class="wn-tag cur">installed</span>' : '') + '</h4>' +
      '<ul>' + x.items.map(i => '<li' + (/^ {2}/.test(i) ? ' class="sub"' : '') + '>' + mdInline(i.trim()) + '</li>').join('') + '</ul></div>').join('');
  }
  function newsHtml(md) {
    const all = Core.parseChangelog(md).filter(x => x.items.length);
    if (!all.length) return '<p class="hint">This version has no list of changes.</p>';
    // what isn't released yet only for the dev channel; the old numbering folded away
    const now = all.filter(x => !x.old && (!x.dev || L.devChannel)), old = all.filter(x => x.old);
    return newsList(now) + (old.length ? '<details class="wn-old"><summary>Earlier versions – the old numbering (' + esc(old[old.length - 1].ver || '') + ' – ' + esc(old[0].ver || '') + ')</summary>' + newsList(old) + '</details>' : '');
  }
  // what an update brings: the versions in its list that the installed one doesn't have – for the dev channel the new points
  async function updateNews(upd) {
    const mine = Core.parseChangelog(L.readChangelog());
    const theirs = Core.parseChangelog(await L.updateChangelog(upd)).filter(x => !x.old && x.items.length);
    if (upd.dev) {
      const had = new Set([].concat.apply([], mine.filter(x => x.dev).map(x => x.items)));
      return theirs.filter(x => x.dev).map(x => Object.assign({}, x, { items: x.items.filter(i => !had.has(i)) })).filter(x => x.items.length);
    }
    const have = new Set(mine.filter(x => !x.dev && !x.old).map(x => x.ver || x.title));
    return theirs.filter(x => !x.dev && !have.has(x.ver || x.title));
  }
  // a dot on the tab until it was looked at once in this version
  const newsKey = () => L.version + (L.devChannel ? '+' + L.devOnDisk().slice(0, 7) : '');
  const newsUnseen = () => L.settings.newsSeen !== newsKey() && Core.parseChangelog(L.readChangelog()).some(x => x.items.length);
  function newsSeen(btn) {
    if (L.settings.newsSeen === newsKey()) return;
    L.settings.newsSeen = newsKey(); L.saveSettings();
    $$('.wn-dot').forEach(x => x.remove());
  }

  /* ================= Keyboard ================= */
  function gridCols() { return G.vc || G.cols; }
  function moveSel(d) {
    if (!S.list.length) return;
    let i = S.anchor ? S.list.findIndex(a => a.key === S.anchor) : -1;
    i = i < 0 ? 0 : Math.max(0, Math.min(S.list.length - 1, i + d));
    const a = S.list[i];
    S.sel.clear(); S.sel.add(a.key); S.anchor = a.key;
    paintSel();
    ensureVisible(i);
    status();
  }
  function onKey(e) {
    if ($('#cmdk.on')) return;   // the palette's input has its own keys
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!modalOpen()) cmdOpen(); return; }
    if (QL.a && !modalOpen() && !menuOpen()) { qlKey(e); return; }
    if (window.TFTools && window.TFTools.isOpen()) {
      if (e.key === 'Escape' && (menuOpen() || modalOpen())) { if (menuOpen()) closeMenu(); else if (!$('#modal')._busy) closeModal(null); return; }
      if (!modalOpen() && !menuOpen()) window.TFTools.onKey(e);
      return;
    }
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (S.pd && S.pd.active) { cancelDrag(); return; }
      if (menuOpen()) closeMenu();
      else if (modalOpen()) { if (!$('#modal')._busy) closeModal(null); }
      else if (typing && e.target.id === 'q') { if (e.target.value || S.ai) { e.target.value = ''; S.q = ''; S.ai = null; $('.search').classList.remove('has'); renderGrid(); } else e.target.blur(); }
      else { if (S.fsel.size > 1) { S.fsel = new Set(); paintFsel(); } S.sel.clear(); paintSel(); status(); }
      return;
    }
    if (modalOpen()) return;
    if (!typing && !/^(Arrow|Shift|Control|Alt|Meta)/.test(e.key)) blog('key: ' + (mod ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + e.key + ' (' + S.sel.size + ' selected)');
    if (e.key === 'F5' || (mod && e.key.toLowerCase() === 'r')) { e.preventDefault(); rescan(); return; }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
    if (typing) {
      if (e.key === 'ArrowDown' && e.target.id === 'q' && S.list.length) { e.preventDefault(); e.target.blur(); moveSel(0); }
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true); return; }
    if (e.key === '?') { e.preventDefault(); showKeys(); return; }
    if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); S.list.forEach(a => S.sel.add(a.key)); paintSel(); status(); return; }
    if (e.key === 'Enter') { e.preventDefault(); const l = selected(); if (l.length) insert(l, l.length === 1 && l[0].type === 'project' ? 'import' : 'insert', undefined, e.ctrlKey || e.metaKey, e.shiftKey && !e.ctrlKey && !e.metaKey); return; }
    if (e.key.toLowerCase() === 'f' && !mod) { const l = selected(); if (l.length) toggleFav(l); return; }
    if (e.key.toLowerCase() === 'h' && !mod && !e.altKey) { const l = selected(); if (l.length) setHidden(l, !l.every(x => L.isHidden(x))); return; }
    // (a Mac has no Del key next to the letters: ⌘⌫, as in Finder)
    if (((e.key === 'Delete' && !mod) || (MAC && e.key === 'Backspace' && e.metaKey)) && !e.altKey) { e.preventDefault(); const l = selected(); if (l.length) deleteClips(l, false, true); return; }
    if (/^[0-5]$/.test(e.key) && !mod && !e.altKey) { const l = selected(); if (l.length) { setRating(l, +e.key); toast(+e.key ? '★'.repeat(+e.key) + ' · ' + plural(l.length, 'asset') : 'Rating removed'); } return; }
    if (e.key.toLowerCase() === 't' && !mod) { const l = selected(); if (l.length) tagsDialog(l); return; }
    if (e.key === ' ') {
      e.preventDefault();
      const a = S.anchor ? L.get(S.anchor) : null;
      if (a && qlCan(a) && !(P.a && P.a.key === a.key)) { qlOpen(a); return; }
      if (a && canSound(a) && !(P.a && P.a.key === a.key)) playSound(a);
      else if (P.a) playSound(P.a);
      return;
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveSel(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(gridCols()); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-gridCols()); }
  }

  /* ================= Duplicates: the same clip more than once in the library =================
     Same file (size + 3 × 64 KB) – or the same picture: the 10 frames of the hover strips have (nearly) the same
     fingerprint and the length is the same (another size, codec or quality, a copy in an episode folder …).
     In each group one is kept: the biggest picture, then the best quality (bytes per second), then the first path. */
  const DUP = { groups: null, role: null, extra: 0, busy: false, pct: 0, msg: '', miss: 0, scope: null, keepOver: {} };
  const DUP_COL = ['#4a9eff', '#e6a23c', '#2fbf4a', '#d96bd9', '#e5482f', '#38c4c4'];
  const popc = x => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; };
  function dupSig(a) {
    const r = L.lumOf(a);
    const hs = r && L.lumHashes(r.h);
    if (!hs) return null;
    const fr = hs.map((h, i) => ({ hi: parseInt(h.slice(0, 8), 16) | 0, lo: parseInt(h.slice(8), 16) | 0, ok: (r.s[i] || 0) >= 5 }));
    return fr.filter(f => f.ok).length >= 4 ? fr : null;
  }
  function sigDist(p, q) {
    let n = 0, sum = 0, mx = 0;
    for (let i = 0; i < Math.min(p.length, q.length); i++) {
      if (!p[i].ok || !q[i].ok) continue;
      const d = popc(p[i].hi ^ q[i].hi) + popc(p[i].lo ^ q[i].lo);
      n++; sum += d; if (d > mx) mx = d;
    }
    return n >= 4 ? { mean: sum / n, max: mx } : null;
  }
  function dupScopeAssets() {
    const sc = DUP.scope;
    let list = L.assets.filter(a => /^(video|sequence|image)$/.test(a.type));
    if (sc) { const ks = vDescendants(fk(sc.root, sc.rel)); list = list.filter(a => ks.has(fk(aRoot(a), aRel(a)))); }
    return list;
  }
  async function findDups(again) {
    if (DUP.busy) return;
    DUP.busy = true; DUP.pct = 0; DUP.msg = '';
    const upd = () => { if (S.view.kind === 'dups') { renderEmpty(); renderCrumb(); } };
    upd();
    try {
      const all = dupScopeAssets(), vids = all.filter(a => a.type !== 'image');
      // 1. fingerprints of the clips that don't have one yet (from their hover strips)
      const todo = vids.filter(a => L.stripFor(a) && !(L.lumOf(a) && L.lumOf(a).h));
      let done = 0;
      DUP.msg = todo.length ? 'Looking at ' + plural(todo.length, 'clip') : '';
      const work = todo.slice();
      await Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
        while (work.length) {
          const a = work.shift();
          const r = await lumMeasure(a);
          if (r) L.setLum(a, r);
          done++;
          if (done % 25 === 0) { DUP.pct = Math.round(done / todo.length * 70); upd(); }
        }
      }));
      // 2. pictures: the fingerprint of their thumbnail (kept while the panel is open)
      const imgs = all.filter(a => a.type === 'image' && L.thumbFor(a));
      DUP.imgH = DUP.imgH || new Map();
      for (let i = 0; i < imgs.length; i++) {
        const a = imgs[i], t = L.thumbFor(a), k = t.path + '?' + t.v;
        if (!DUP.imgH.has(k)) DUP.imgH.set(k, await imgHash(Core.fileUrl(t.path) + '?v=' + t.v));
        if (i % 40 === 0) { DUP.pct = 70 + Math.round(i / imgs.length * 10); upd(); }
      }
      // 3. same files: same size, then the quick hash
      DUP.msg = 'Comparing files'; DUP.pct = 80; upd();
      const par = new Map(), find = k => { while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
      const join = (x, y) => { if (!par.has(x)) par.set(x, x); if (!par.has(y)) par.set(y, y); const a = find(x), b = find(y); if (a !== b) par.set(a, b); };
      const exact = new Set(), bySize = new Map();
      all.concat([]).forEach(a => { if (a.size > 0 && a.type !== 'sequence') { const l = bySize.get(a.size) || []; l.push(a); bySize.set(a.size, l); } });
      for (const l of bySize.values()) {
        if (l.length < 2) continue;
        const hs = new Map();
        for (const a of l) { try { const h = await L.quickHash(a.path); const o = hs.get(h); if (o) { join(o.key, a.key); exact.add(a.key); exact.add(o.key); } else hs.set(h, a); } catch (e) { /* unreadable: skip */ } }
      }
      // 4. same picture: clips of (nearly) the same length, frame by frame
      DUP.msg = 'Comparing pictures'; DUP.pct = 90; upd();
      const sv = [];
      let miss = 0;
      for (const a of vids) {
        const sig = dupSig(a), m = L.meta(a) || {}, dur = a.type === 'sequence' ? (a.seq.count || 0) / 24 : m.dur || 0;
        if (blankKind(a)) continue;
        if (!sig || !dur) { if (!L.stripFor(a)) miss++; continue; }
        sv.push({ a, sig, dur });
      }
      sv.sort((p, q) => p.dur - q.dur);
      for (let i = 0; i < sv.length; i++) {
        const p = sv[i], tol = Math.max(0.12, p.dur * 0.02);
        for (let j = i + 1; j < sv.length && sv[j].dur - p.dur <= tol; j++) {
          const d = sigDist(p.sig, sv[j].sig);
          if (d && d.mean <= 6 && d.max <= 16) join(p.a.key, sv[j].a.key);
        }
      }
      const iv = imgs.map(a => { const t = L.thumbFor(a); return { a, h: DUP.imgH.get(t.path + '?' + t.v) }; }).filter(x => x.h);
      for (let i = 0; i < iv.length; i++) for (let j = i + 1; j < iv.length; j++) {
        if (popc(iv[i].h.hi ^ iv[j].h.hi) + popc(iv[i].h.lo ^ iv[j].h.lo) <= 4) join(iv[i].a.key, iv[j].a.key);
      }
      // 5. the groups, the one to keep first
      const gm = new Map();
      for (const k of par.keys()) { const r = find(k); const l = gm.get(r) || []; l.push(k); gm.set(r, l); }
      const score = k => { const a = L.get(k), m = L.meta(a) || {}; return [(m.w || 0) * (m.h || 0), a.size && m.dur ? a.size / m.dur : a.size || 0]; };
      const groups = Array.from(gm.values()).filter(g => g.length > 1).map(g => {
        g.sort((x, y) => { const p = score(x), q = score(y); return (q[0] - p[0]) || (q[1] - p[1]) || COLL.compare(L.get(x).path, L.get(y).path); });
        const over = g.find(k => DUP.keepOver[k]);
        if (over) { g.splice(g.indexOf(over), 1); g.unshift(over); }
        return g;
      });
      groups.sort((x, y) => COLL.compare(L.get(x[0]).path, L.get(y[0]).path));
      dupSet(groups, exact);
      DUP.miss = miss;
      blog('duplicates: ' + groups.length + ' groups, ' + DUP.extra + ' duplicates' + (miss ? ', ' + miss + ' clips without a strip' : ''));
      if (again || S.view.kind !== 'dups') toast(groups.length ? plural(DUP.extra, 'duplicate') + ' of ' + plural(groups.length, 'clip') : 'No duplicates found.');
    } catch (e) { toast('Duplicates: ' + e.message, true); }
    DUP.busy = false;
    renderTree();
    if (S.view.kind === 'dups') renderGrid(true);
  }
  // the copies of a clip that stay: the ones picked by hand (several are fine), else the best one
  function dupKept(g) { const k = g.filter(x => DUP.keepOver[x]); return k.length ? k : [g[0]]; }
  const dupGroupOf = k => (DUP.groups || []).find(g => g.indexOf(k) >= 0) || null;
  const dupGoing = g => g ? g.filter(k => dupKept(g).indexOf(k) < 0).map(k => L.get(k)).filter(Boolean) : [];
  function dupSet(groups, exact) {
    DUP.groups = groups;
    DUP.exact = exact || DUP.exact || new Set();
    DUP.role = new Map();
    DUP.extra = 0;
    groups.forEach((g, i) => {
      const kept = dupKept(g), go = g.length - kept.length;
      g.forEach(k => DUP.role.set(k, { g: i, keep: kept.indexOf(k) >= 0, exact: DUP.exact.has(k) && DUP.exact.has(kept[0]), n: g.length, nk: kept.length, go }));
      DUP.extra += go;
    });
  }
  // what tells the copies of a clip apart: size of the picture, file size, folder
  function dupFacts(a) {
    const m = L.meta(a) || {};
    return [m.w ? m.w + '×' + m.h : '', a.size ? bytesTxt(a.size) : '', shortFolder(a)].filter(Boolean).join(' · ');
  }
  function dupOpen(k) { setView({ kind: 'dups', g: k }); }
  function imgHash(url) {
    return new Promise(res => {
      const img = new Image();
      img.onload = () => { try { const h = dhashes(img, 1)[0]; res({ hi: parseInt(h.slice(0, 8), 16) | 0, lo: parseInt(h.slice(8), 16) | 0 }); } catch (e) { res(null); } };
      img.onerror = () => res(null);
      img.src = url;
    });
  }
  const dupList = () => (DUP.groups || []).reduce((o, g) => o.concat(dupGoing(g)), []);
  // Duplicates | Hidden – one place, two lists
  function cleanSwitch(cur) {
    const nh = L.hiddenCount();
    return '<span class="seg big"><span data-act="cleanTab" data-v="dups" class="' + (cur === 'dups' ? 'on' : '') + '">⧉ Duplicates' + (DUP.groups ? ' · ' + DUP.extra : '') + '</span>' +
      '<span data-act="cleanTab" data-v="hidden" class="' + (cur === 'hidden' ? 'on' : '') + '">◌ Hidden' + (nh ? ' · ' + nh : '') + '</span></span>';
  }
  function dupCrumb() {
    if (S.view.g && dupGroupOf(S.view.g)) return dupGroupCrumb(dupGroupOf(S.view.g));
    const where = DUP.scope ? '“' + folderLabel(DUP.scope.root, DUP.scope.rel, diskName(DUP.scope.root, DUP.scope.rel)) + '”' : 'the whole library';
    const scope = '<span class="scope" data-act="dupScope"' + TIP('Where to look') + '>in: ' + esc(where) + ' ▾</span>';
    if (DUP.busy) return cleanSwitch('dups') + ' ' + scope + ' <span class="hint">– looking … ' + DUP.pct + ' %</span>';
    if (!DUP.groups) return cleanSwitch('dups') + ' ' + scope;
    const d = dupList(), nh = d.filter(a => !L.isHidden(a)).length;
    return cleanSwitch('dups') + ' ' + scope + ' <span class="hint">– ' + (DUP.groups.length ? plural(DUP.extra, 'duplicate') + ' of ' + plural(DUP.groups.length, 'clip') + ' · click a clip to see its copies' : 'none') + '</span>' +
      (nh ? ' <span data-act="dupHide"' + TIP('All that are not kept are hidden everywhere (the files stay) – ◌ Hidden shows them') + '>Hide all duplicates (' + nh + ')</span>' : '') +
      (d.length ? ' <span data-act="dupDel" class="bad"' + TIP('Deletes all that are not kept' + (BIN ? ' (to the ' + BIN + ')' : '') + ', with their thumbnails') + '>Delete all duplicates …</span>' : '') +
      ' <span data-act="dupAgain"' + TIP('Look again (after new clips came in)') + '>↻ Look again</span>';
  }
  // one clip opened: its copies, which stay, which go
  function dupGroupCrumb(g) {
    const kept = dupKept(g), go = dupGoing(g), a = L.get(kept[0]);
    return '<span data-act="dupBack"' + TIP('Back to all duplicates') + '>← Duplicates</span> <b>' + esc(a ? a.name : '') + '</b>' +
      ' <span class="hint">– ' + g.length + ' copies: ' + (go.length ? kept.length + ' ' + (kept.length > 1 ? 'stay' : 'stays') + ', ' + go.length + ' ' + (go.length > 1 ? 'go' : 'goes') : 'all stay') + '</span>' +
      (go.length ? ' <span data-act="dupGDel" class="bad"' + TIP('Deletes the ones marked “goes”' + (BIN ? ' (' + BIN + ')' : '') + ' with their thumbnails') + '>Delete the ' + (go.length > 1 ? go.length + ' duplicates' : 'duplicate') + ' …</span>' : '') +
      (go.some(x => !L.isHidden(x)) ? ' <span data-act="dupGHide"' + TIP('Hides the ones marked “goes” – the files stay') + '>Hide ' + (go.length > 1 ? 'them' : 'it') + '</span>' : '') +
      (go.length ? ' <span data-act="dupGKeepAll"' + TIP('They are not the same after all – keep every copy') + '>Keep all</span>' : '') +
      ' <span data-act="dupGAll" class="bad"' + TIP('Deletes every copy, the ones that stay too') + '>Delete all ' + g.length + ' …</span>';
  }
  function dupGroupHide() {
    const g = dupGroupOf(S.view.g), d = dupGoing(g).filter(a => !L.isHidden(a));
    if (!d.length) return;
    setHidden(d, true);
    renderTree(); renderCrumb();
  }
  async function dupGroupDelete(all) {
    const g = dupGroupOf(S.view.g);
    if (!g) return;
    const list = all ? g.map(k => L.get(k)).filter(Boolean) : dupGoing(g);
    if (list.length) await deleteClips(list);
  }
  function dupGroupKeepAll() {
    const g = dupGroupOf(S.view.g);
    if (!g) return;
    g.forEach(k => { DUP.keepOver[k] = true; });
    dupSet(DUP.groups);
    renderGrid(true); renderCrumb(); renderTree();
  }
  function dupScopeMenu(at) {
    const go = sc => () => dupIn(sc);
    showMenu(at, [{ label: 'The whole library', act: go(null) }, { head: 'Library folders' }].concat(L.roots.map(r => ({ label: diskName(r.path, ''), sub: true, act: go({ root: r.path, rel: '' }) })),
      [{ sep: true }, { label: 'A folder: right-click it › Find duplicates …', dis: true }]));
  }
  // the duplicates of the whole library (null) or of a folder
  function dupIn(sc) {
    DUP.scope = sc; DUP.groups = null;
    if (S.view.kind === 'dups') { renderGrid(); findDups(); } else setView({ kind: 'dups' });
  }
  // how: 'instead' (only this one stays), 'too' (this one stays as well), 'not' (this one goes after all)
  function dupKeep(k, how) {
    const g = dupGroupOf(k);
    if (!g) return false;
    const kept = dupKept(g);
    if (how === 'not') {
      if (kept.length < 2 || kept.indexOf(k) < 0) { toast('One copy stays – “Delete all …” deletes every copy.'); return false; }
      kept.forEach(x => { DUP.keepOver[x] = true; });
      delete DUP.keepOver[k];
    } else if (how === 'too') {
      kept.forEach(x => { DUP.keepOver[x] = true; });
      DUP.keepOver[k] = true;
    } else {
      g.forEach(x => { delete DUP.keepOver[x]; });
      DUP.keepOver[k] = true;
      g.splice(g.indexOf(k), 1); g.unshift(k);
    }
    dupSet(DUP.groups);
    renderGrid(true); renderCrumb(); renderTree();
    return true;
  }
  function dupHide() {
    const d = dupList().filter(a => !L.isHidden(a));
    if (!d.length) return;
    setHidden(d, true);
    renderTree(); renderCrumb();
  }
  async function dupDelete() {
    const d = dupList();
    if (!d.length) return;
    const inAe = d.filter(a => S.inProj.has(a.key)).length, bytes = d.reduce((t, a) => t + (a.size || 0), 0);
    const v = await openModal('Delete the duplicates',
      '<p>' + plural(d.length, 'file') + ' (' + bytesTxt(bytes) + ') ' + (BIN ? 'go to the ' + BIN : 'are deleted') + ' – of every clip the copies marked <b>stays</b> stay.</p>' +
      (inAe ? '<p class="bad"><b>' + inAe + ' of them ' + (inAe > 1 ? 'are' : 'is') + ' used in the open After Effects project</b> – AE will miss ' + (inAe > 1 ? 'them' : 'it') + '.</p>' : '') +
      '<p class="hint">Not sure? <b>Hide</b> them instead – the files stay.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Hide them', value: 'hide' }, { label: 'Delete ' + d.length, pri: true, value: true }]);
    if (v === 'hide') { dupHide(); return; }
    if (!v) return;
    await deleteClips(d, true);
  }
  function cleanAct(q, a) {
    if (!a) return;
    if (q === 'keep' || q === 'keep2') { if (L.isHidden(a)) L.setInfo([a], { hidden: false }); if (dupKeep(a.key, q === 'keep' ? 'instead' : 'too')) toast('“' + a.name + '” stays'); return; }
    if (q === 'unkeep') { dupKeep(a.key, 'not'); return; }
    if (q === 'hide' || q === 'show') { setHidden([a], q === 'hide'); renderTree(); renderCrumb(); return; }
    if (q === 'del') deleteClips([a]);
  }
  // a group after deletes: gone clips out, a clip without duplicates is no group any more
  function dupPrune() {
    if (!DUP.groups) return;
    dupSet(DUP.groups.map(g => g.filter(k => L.get(k))).filter(g => g.length > 1));
    // an opened clip that has no copies left: back to all duplicates
    if (S.view.kind === 'dups' && S.view.g && !dupGroupOf(S.view.g)) { S.view = { kind: 'dups' }; L.settings.lastView = S.view; }
  }
  /* ---- Delete from disk: the files (Recycle Bin on Windows) with what belongs to them – the picture next to a clip
     (AMVerge's clip_0001.jpg, name.preview.jpg), its preview video; the panel's own thumbnails go with the next scan. ---- */
  // key: the Del key. That one always asks, and its question can't be switched off: after a click the panel keeps the
  // keyboard, and Del is the key that removes a layer in After Effects – pressed for a layer, it must not take a file.
  async function deleteClips(list, asked, key) {
    list = list.filter(Boolean);
    if (!list.length) return false;
    if (!asked && (key || !S.noDelAsk)) {
      const extra = list.reduce((t, a) => t + L.filesOfAsset(a).length - (a.type === 'sequence' ? 0 : 1), 0);
      const inAe = list.filter(a => S.inProj.has(a.key)).length, bytes = list.reduce((t, a) => t + (a.size || 0), 0);
      const one = list.length === 1;
      const v = await openModal(one ? 'Delete “' + esc(list[0].name) + '”' : 'Delete ' + list.length + ' clips',
        '<p>' + (one ? esc(list[0].file || list[0].name) : plural(list.length, 'clip')) + (bytes ? ' (' + bytesTxt(bytes) + ')' : '') + (BIN ? ' go' + (one ? 'es' : '') + ' to the ' + BIN : (one ? ' is' : ' are') + ' deleted') +
        (extra ? ', with ' + plural(extra, 'picture or preview') + ' next to ' + (one ? 'it' : 'them') + ' (AMVerge thumbnails …)' : '') + ' – their thumbnails in the panel too.</p>' +
        (inAe ? '<p class="bad"><b>' + inAe + ' of them ' + (inAe > 1 ? 'are' : 'is') + ' used in the open After Effects project.</b></p>' : '') +
        (key ? '' : '<label class="schk"><input type="checkbox" id="delNoAsk"><span>Don\'t ask again until the panel is closed</span></label>'),
        [{ label: 'Cancel', value: false }, { label: 'Delete', pri: true, value: () => ({ ok: true, no: !!(document.getElementById('delNoAsk') || {}).checked }) }]);
      if (!v || !v.ok) return false;
      if (v.no) S.noDelAsk = true;
    }
    if (P.a && list.some(a => a.key === P.a.key)) stopSound();
    if (QL.a && list.some(a => a.key === QL.a.key)) qlClose();
    const r = await L.deleteAssets(list);
    blog('deleted ' + r.n + ' of ' + r.files + ' files (' + list.length + ' clips)');
    toast(plural(list.length, 'clip') + (BIN ? ' moved to the ' + BIN : ' deleted') + (r.files > list.length ? ' (' + r.n + ' files with their thumbnails)' : '') +
      (r.gone.length < list.length ? ' · ' + (list.length - r.gone.length) + ' could not be removed (open in another program?)' : ''), r.gone.length < list.length);
    const gone = new Set(r.gone);
    list.forEach(a => { if (gone.has(a.key)) S.sel.delete(a.key); });
    await L.scanAll();
    dupPrune();
    // characters: the deleted clips come out, the number of their scenes is counted again
    charPrune(gone);
    if (chars().length) charRecount(chars().filter(c => c.last));
    renderTree();
    renderGrid(true);
    return true;
  }

  /* ================= Characters: a few clips that show someone → every scene with them (AI) ================= */
  const chars = () => L.settings.chars || (L.settings.chars = []);
  async function charNew(list) {
    const name = await askText('New character', 'Name', '');
    if (!name) return;
    const c = { id: 'c' + Date.now().toString(36), name, refs: list.map(a => a.key) };
    L.settings.chars = chars().concat([c]);
    L.saveSettings();
    renderTree();
    toast('Character “' + name + '” – under ☺ Characters on the left. More clips that show them make it better.');
    charOpen(c.id);
  }
  function charAdd(id, list) {
    const c = chars().find(x => x.id === id);
    if (!c) return;
    const add = list.map(a => a.key).filter(k => c.refs.indexOf(k) < 0);
    c.refs = c.refs.concat(add);
    L.saveSettings();
    renderTree();
    toast(add.length ? '“' + c.name + '”: ' + plural(c.refs.length, 'clip') + ' show them now' : 'Already part of “' + c.name + '”');
  }
  /* Where the AI looks for a character: its own folders (everything to start with) – the AI search's folders don't count */
  function charScopeChip(c) {
    return '<span class="scope" data-act="chScope"' + TIP('Which folders to look for ' + c.name + ' in – only for this character') + '>in: ' + esc(aiScopeLabel(c.scope || [])) + ' ▾</span>';
  }
  function charScopePick(anchor, id) {
    const c = chars().find(x => x.id === id);
    if (!c) return;
    openAiScope(anchor, {
      get: () => c.scope || [],
      set: keys => { c.scope = keys; renderCrumb(); },
      ok: () => { if (S.view.refs) { L.saveSettings(); renderCrumb(); } else charOpen(id); }
    });
  }
  /* A character's picture: one chosen from the library (a clip's thumbnail) or uploaded – else its first clips */
  function charPicUrl(c) {
    const p = c && c.pic;
    if (!p) return '';
    if (p.file) return L.fileExists(p.file) ? Core.fileUrl(p.file) + '?v=' + (p.v || 0) : '';
    const a = p.key && L.get(p.key), t = a && L.thumbFor(a);
    if (a && !t && L.thumbState(a) === 'pending') L.prioritize(a);
    return t ? Core.fileUrl(t.path) + '?v=' + t.v : '';
  }
  const charAvatar = c => { const u = charPicUrl(c); return u ? '<img class="chav" src="' + esc(u) + '" alt="" draggable="false">' : '<b>☺</b> '; };
  function charPicSet(c, pic) {
    if (c.pic && c.pic.file) L.charPicDrop(c.pic.file);
    if (pic) c.pic = pic; else delete c.pic;
    L.saveSettings();
    renderTree(); renderCrumb();
    if (S.view.kind === 'chars' && !S.ai && !S.view.refs) renderPacks();
  }
  async function charPicUpload(c) {
    const f = await openFiles('Picture for “' + c.name + '”', { multi: false, filter: [['Pictures', 'jpg;jpeg;png;webp;bmp;gif']] });
    if (!f || !f[0]) return;
    try { charPicSet(c, { file: L.charPicSave(c.id, f[0]), v: Date.now() }); toast('“' + c.name + '” has its own picture now'); } catch (e) { toast('Could not use that picture: ' + e.message, true); }
  }
  /* Groups (the series): set by hand, else the folder its clips share (generic ones like “scenes”, “Episodes”,
     “… scenes” left out) – keeps the list of characters short */
  const CH_GENERIC = /(^|\s)scenes?$|^(episodes?|movies?|films?|season\s*\d+|s\d+|clips?)$/i;
  function charGroup(c) {
    if (c.group) return c.group;
    const chains = c.refs.map(k => L.get(k)).filter(Boolean).map(a => vChain(aRoot(a), aRel(a)));
    if (!chains.length) return 'Other';
    let n = 0;
    while (chains.every(ch => ch.length > n && fk(ch[n].root, ch[n].rel) === fk(chains[0][n].root, chains[0][n].rel))) n++;
    const label = x => folderLabel(x.root, x.rel, x.rel ? x.rel.split('/').pop() : ((L.roots.find(r => r.path === x.root) || {}).name || ''));
    // clips from several series (only the library folder in common): the series most of them come from
    if (chains.length > 1 && n <= 1) {
      const votes = new Map();
      c.refs.forEach(k => { const g = charGroup({ refs: [k] }); votes.set(g, (votes.get(g) || 0) + 1); });
      return Array.from(votes.entries()).sort((x, y) => y[1] - x[1] || COLL.compare(x[0], y[0]))[0][0];
    }
    for (let i = n - 1; i >= 0; i--) { const l = label(chains[0][i]); if (l && !CH_GENERIC.test(l.trim())) return l; }
    return 'Other';
  }
  /* ---- The overview of the characters: by series or all side by side, their order, series of your own ----
     chView: 'series' (a line per series, its characters under it) | 'all' (every character side by side, no lines)
     chOrder: { by: name | scenes | clips | new | hand, rev } – "hand" is the order of settings.chars itself (dragged)
     charSeries: the names of the series made by hand – they are there also while nothing is in them */
  const CH_SORTS = [['name', 'Name', 'A – Z'], ['scenes', 'Scenes found', 'most first'], ['clips', 'Clips that show them', 'most first'], ['new', 'Newest', 'newest first'], ['hand', 'My own order', 'drag them']];
  const chOrder = () => { const o = L.settings.chOrder || {}; return { by: CH_SORTS.some(x => x[0] === o.by) ? o.by : 'name', rev: o.by !== 'hand' && !!o.rev }; };
  const chFlat = () => L.settings.chView === 'all';
  const chOverview = () => S.view.kind === 'chars' && !S.ai && !S.view.refs;
  const charSeries = () => Array.isArray(L.settings.charSeries) ? L.settings.charSeries : (L.settings.charSeries = []);
  const charBorn = c => parseInt(String(c.id).slice(1), 36) || 0;   // the id is made from the time it was created
  function charSorted(list) {
    const o = chOrder(), all = chars();
    const val = { scenes: c => (c.last && c.last.n) || 0, clips: c => c.refs.length, new: charBorn, hand: c => all.indexOf(c) }[o.by];
    const desc = o.by === 'scenes' || o.by === 'clips' || o.by === 'new';
    const out = list.slice().sort((p, q) => (val ? (desc ? val(q) - val(p) : val(p) - val(q)) : 0) || COLL.compare(p.name, q.name));
    return o.rev ? out.reverse() : out;
  }
  // the characters by series – the series in order (natural: E2 before E10, "Other" last), the characters as sorted.
  // own: the series made by hand are there even when empty (the overview)
  function charGroups(list, own) {
    const m = new Map(), mine = charSeries();
    if (own) mine.forEach(g => m.set(g, []));
    (list || chars()).forEach(c => { const g = charGroup(c); if (!m.has(g)) m.set(g, []); m.get(g).push(c); });
    return Array.from(m.entries()).sort((x, y) => (x[0] === 'Other') - (y[0] === 'Other') || COLL.compare(x[0], y[0]))
      .map(([g, l]) => ({ g, own: mine.indexOf(g) >= 0, list: charSorted(l) }));
  }
  function charsChanged() { renderTree(); renderCrumb(); if (chOverview()) renderPacks(); }
  // a series of your own with that name (the one that is there when only capitals differ) -> its name
  function charSeriesAdd(name) {
    name = String(name || '').trim();
    if (!name) return '';
    const hit = charSeries().find(x => x.toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    L.settings.charSeries = charSeries().concat([name]);
    return name;
  }
  // the characters `ids` into the series `name` · '' = back to the series of their folder -> how many moved
  function charSetSeries(ids, name) {
    const n = name ? charSeriesAdd(name) : '';
    let k = 0;
    chars().forEach(c => { if (ids.indexOf(c.id) < 0 || (c.group || '') === n) return; if (n) c.group = n; else delete c.group; k++; });
    L.saveSettings();
    charsChanged();
    return k;
  }
  function charSeriesRename(old, nu) {
    nu = String(nu || '').trim();
    if (!nu || nu === old) return false;
    // everyone in it – also the ones that were there by their folder – is in the renamed one now
    chars().filter(c => charGroup(c) === old).forEach(c => { c.group = nu; });
    L.settings.charSeries = charSeries().filter(x => x !== old);
    nu = charSeriesAdd(nu);
    L.settings.charShut = (L.settings.charShut || []).map(x => x === old ? nu : x);
    L.saveSettings();
    charsChanged();
    return true;
  }
  // a series of your own goes: its characters are back in the series of their folder
  function charSeriesDelete(name) {
    if (charSeries().indexOf(name) < 0) return false;
    chars().forEach(c => { if (c.group === name) delete c.group; });
    L.settings.charSeries = charSeries().filter(x => x !== name);
    L.saveSettings();
    charsChanged();
    return true;
  }
  // "My own order" starts from the order they are shown in right now
  function charBake() { if (chOrder().by !== 'hand') L.settings.chars = charSorted(chars()); }
  // the characters `ids` before (after) the character `refId` in the saved order
  function charMove(ids, refId, after) {
    const all = chars(), mv = all.filter(c => ids.indexOf(c.id) >= 0), rest = all.filter(c => ids.indexOf(c.id) < 0);
    let i = rest.findIndex(c => c.id === refId);
    if (i < 0 || !mv.length) return false;
    if (after) i++;
    L.settings.chars = rest.slice(0, i).concat(mv, rest.slice(i));
    return true;
  }
  /* a character dropped · t: { g: series } onto the line of a series, or { c: id, after } onto another character:
     before / after it in "My own order" – and, where they are shown by series, into the series of that one */
  function charDrop(id, t) {
    const c = chars().find(x => x.id === id);
    if (!c || !t) return false;
    const into = g => {
      if (charGroup(c) === g) return false;
      // the series its clips' folder gives it anyway: no name set by hand needed
      const own = charGroup({ refs: c.refs }) === g && charSeries().indexOf(g) < 0;
      if (own) delete c.group; else c.group = charSeriesAdd(g);
      return true;
    };
    if (t.g !== undefined) {
      if (!into(t.g)) return false;
      L.saveSettings(); charsChanged();
      toast('“' + c.name + '” → ' + t.g);
      return true;
    }
    const ref = chars().find(x => x.id === t.c);
    if (!ref || ref === c) return false;
    const first = chOrder().by !== 'hand';
    if (first) { charBake(); L.settings.chOrder = { by: 'hand', rev: false }; }
    if (!chFlat()) into(charGroup(ref));
    charMove([id], t.c, !!t.after);
    L.saveSettings(); charsChanged();
    if (first) toast('My own order – Sort ▾ above the characters changes it back');
    return true;
  }
  async function charSeriesNew(ids) {
    const n = await askText('New series', 'Name – e.g. the anime', '');
    if (!n) return;
    const name = charSeriesAdd(n);
    L.settings.chView = 'series';
    if (ids && ids.length) charSetSeries(ids, name); else { L.saveSettings(); charsChanged(); }
    toast(ids && ids.length ? 'In the series “' + name + '” now' : 'Series “' + name + '” – drag characters onto its line (or right-click one › Series)');
  }
  function charSortMenu(at) {
    const o = chOrder();
    const set = (by, rev) => { if (by === 'hand') charBake(); L.settings.chOrder = { by, rev: by !== 'hand' && !!rev }; L.saveSettings(); charsChanged(); };
    showMenu(at, [{ head: 'Sort the characters by' }].concat(CH_SORTS.map(x => ({ label: (x[0] === o.by ? '✓ ' : '\u2003') + x[1], hint: x[2], act: () => set(x[0], false) })),
      o.by === 'hand' ? [] : [{ sep: true }, { label: (o.rev ? '✓ ' : '\u2003') + 'Reverse order', act: () => set(o.by, !o.rev) }]));
  }
  // right-click the line of a series
  function charSeriesMenu(e, g) {
    const own = charSeries().indexOf(g) >= 0, n = chars().filter(c => charGroup(c) === g).length;
    showMenu(e, [
      { head: g },
      { label: 'Rename …', act: async () => { const nu = await askText('Rename series', 'Name', g); if (nu) charSeriesRename(g, nu); } },
      { label: 'Delete this series', hint: own ? (n ? 'its characters go back to their folder\'s' : '') : 'comes from the folders', dis: !own, act: () => charSeriesDelete(g) },
      { sep: true },
      { label: 'New series …', act: () => charSeriesNew() }
    ]);
  }
  // right-click a character › Series: the series of your own, the one of its folder, a new one
  function charSeriesPick(e, ids) {
    const c = chars().find(x => x.id === ids[0]);
    if (!c) return;
    const cur = c.group || '', auto = charGroup({ refs: c.refs });
    showMenu(e, [{ head: 'Series of “' + c.name + '”' }]
      .concat(charSeries().slice().sort(COLL.compare).map(n => ({ label: (cur === n ? '✓ ' : '\u2003') + n, act: () => charSetSeries(ids, n) })))
      .concat([{ label: (!cur ? '✓ ' : '\u2003') + 'By its folder', hint: auto, act: () => charSetSeries(ids, '') }, { sep: true }, { label: 'New series …', act: () => charSeriesNew(ids) }]));
  }
  // the line above the characters: how they are laid out, their order, a new series
  function charsCrumb() {
    const o = chOrder(), flat = chFlat(), nm = (CH_SORTS.find(x => x[0] === o.by) || CH_SORTS[0])[1];
    const seg = [['series', 'By series', 'A line per series (anime), its characters under it'], ['all', 'All', 'Every character side by side – no series lines']]
      .map(x => '<span data-act="chsView" data-v="' + x[0] + '" class="' + ((x[0] === 'all') === flat ? 'on' : '') + '"' + TIP(x[2]) + '>' + x[1] + '</span>').join('');
    return '<b>☺ Characters</b> <span class="hint">– ' + plural(chars().length, 'character') + '</span><span class="seg">' + seg + '</span>' +
      ' <span class="scope" data-act="chsSort"' + TIP('The order of the characters – by name, by how many scenes were found, the newest first, or your own (drag them)') + '>Sort: ' + esc(nm) + (o.rev ? ' ↓' : '') + ' ▾</span>' +
      ' <span data-act="chsNew"' + TIP('A series (anime) of your own: drag characters onto its line, or right-click a character › Series') + '>+ New series …</span>';
  }
  /* Dragging a character: onto the line of a series = into that series · onto another character = before / after it
     (that is "My own order"). Like the clips, no browser drag: the panel keeps the mouse while the button is down. */
  function bindCharDrag() {
    const el = $('#chars');
    let d = null;
    const clear = () => $$('.drop, .dbefore, .dafter', el).forEach(x => x.classList.remove('drop', 'dbefore', 'dafter'));
    const target = e => {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      if (!t || !t.closest || !el.contains(t)) return null;
      const g = t.closest('.chg');
      if (g) return { g: g.dataset.chg, el: g };
      const c = t.closest('.chc');
      if (!c || c.dataset.ch === d.id) return null;
      const r = c.getBoundingClientRect();
      return { c: c.dataset.ch, after: e.clientX > r.left + r.width / 2, el: c };
    };
    const end = e => {
      const cur = d;
      d = null;
      if (!cur || !cur.on) return;
      try { el.releasePointerCapture(cur.pid); } catch (x) { /* ignore */ }
      document.body.classList.remove('dragging');
      if (cur.ghost) cur.ghost.remove();
      clear();
      // the click that follows the mouse-up must not open the character
      S.swallowClick = true;
      setTimeout(() => { S.swallowClick = false; }, 50);
      if (e && e.type === 'pointerup' && cur.t) { blog('character dropped ' + (cur.t.g !== undefined ? 'on a series' : 'on a character')); charDrop(cur.id, cur.t); }
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const c = e.target.closest && e.target.closest('.chc');
      if (c) d = { id: c.dataset.ch, x: e.clientX, y: e.clientY, pid: e.pointerId, on: false, t: null, ghost: null };
    });
    document.addEventListener('pointermove', e => {
      if (!d) return;
      if (!(e.buttons & 1)) { end(null); return; }
      if (!d.on) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
        const c = chars().find(x => x.id === d.id);
        if (!c) { d = null; return; }
        d.on = true;
        try { el.setPointerCapture(d.pid); } catch (x) { /* ignore */ }
        closeMenu();
        document.body.classList.add('dragging');
        const g = document.createElement('div'), u = charPicUrl(c);
        g.id = 'ghost';
        g.innerHTML = (u ? '<img src="' + esc(u) + '" alt="">' : '<div class="gph">☺</div>') + '<span>' + esc(c.name) + '</span>';
        document.body.appendChild(g);
        d.ghost = g;
      }
      d.ghost.style.transform = 'translate(' + (zx(e.clientX) + 14) + 'px,' + (zx(e.clientY) + 10) + 'px)';
      clear();
      d.t = target(e);
      if (d.t) d.t.el.classList.add(d.t.g !== undefined ? 'drop' : d.t.after ? 'dafter' : 'dbefore');
    });
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  }
  /* the clip menu: “Shows …” – a few inline, more in their own menu by group (the clip's group first) */
  function charShowsItems(e, vis) {
    const all = chars();
    if (!all.length) return [];
    if (all.length <= 3) return all.map(c => ({ label: 'Shows “' + c.name + '”', hint: '☺ add', sub: true, act: () => charAdd(c.id, vis) }));
    return [{ label: 'Shows a character …', hint: '☺ ' + all.length, sub: true, act: () => {
      const here = vis[0] ? vChain(aRoot(vis[0]), aRel(vis[0])).map(x => fk(x.root, x.rel)) : [];
      const mine = g => g.list.some(c => c.refs.some(k => { const a = L.get(k); return a && here.indexOf(fk(aRoot(a), aRel(a))) >= 0; }));
      const gs = charGroups().sort((x, y) => mine(y) - mine(x));
      const items = [];
      gs.forEach(g => { items.push({ head: g.g }); g.list.forEach(c => items.push({ label: c.name, hint: c.refs.indexOf(vis[0] && vis[0].key) >= 0 ? '✓' : '', act: () => charAdd(c.id, vis) })); });
      showMenu(e, items);
    } }];
  }
  function charOpen(id) {
    const c = chars().find(x => x.id === id);
    if (!c) return;
    const refs = c.refs.map(k => L.get(k)).filter(Boolean);
    if (!refs.length) { toast('The clips of “' + c.name + '” are not in the library any more.', true); return; }
    qlClose();
    if (S.view.kind !== 'chars' || S.view.refs) { S.view = { kind: 'chars' }; L.settings.lastView = S.view; }
    S.activeChar = id;
    runAiSearch('', { likes: refs, scope: c.scope || [] }, '☺ ' + c.name).then(() => { renderTree(); });
  }
  /* which results really show them: the scores against the rest (robust z: median and MAD of all scores) –
     sure ≥ 3.5, likely ≥ 2.3; the clips that define them always */
  function charZ(c, hits) {
    const sc = hits.map(h => h.score).sort((x, y) => x - y), med = sc[Math.floor(sc.length / 2)] || 0;
    const dev = sc.map(x => Math.abs(x - med)).sort((x, y) => x - y), mad = (dev[Math.floor(dev.length / 2)] || 0) * 1.4826 + 1e-4;
    const z = new Map(hits.map(h => [h.a.key, (h.score - med) / mad]));
    (c ? c.refs : []).forEach(k => z.set(k, 99));
    return z;
  }
  function charResults(id, hits) {
    const c = chars().find(x => x.id === id);
    const z = charZ(c, hits);
    S.ai.char = { id, name: c ? c.name : '', z };
    if (c) {
      const l = charList(S.ai.order);
      c.last = { n: l.length, eps: new Set(l.map(a => aRoot(a) + '\n' + aRel(a))).size, at: Date.now() };
      L.saveSettings();
    }
  }
  const CH_LV = { sure: 3.5, likely: 2.3, all: -1e9 };
  function charList(keys) {
    const z = S.ai.char.z, min = CH_LV[L.settings.charLevel || 'likely'];
    const out = keys.map(k => L.get(k)).filter(a => a && (z.get(a.key) == null ? -1e9 : z.get(a.key)) >= min);
    // by episode: folder by folder, the scenes in their order (natural: E2 before E10, clip_0002 before clip_0010)
    if ((L.settings.charSort || 'ep') === 'ep') out.sort((p, q) => COLL.compare(aRoot(p) + '/' + aRel(p), aRoot(q) + '/' + aRel(q)) || COLL.compare(p.name, q.name));
    return out;
  }
  // the folders (episodes) of the shown scenes, in the order of the list
  function charEps() {
    const out = [], idx = new Map();
    for (const a of S.list) {
      const k = aRoot(a) + '\n' + aRel(a);
      if (!idx.has(k)) { idx.set(k, out.length); out.push({ i: out.length, label: shortFolder(a) || diskName(aRoot(a), aRel(a)), full: aliasPath(a) || aRel(a), n: 0, first: a.key }); }
      out[idx.get(k)].n++;
    }
    return out;
  }
  function charCrumb() {
    const lv = L.settings.charLevel || 'likely', so = L.settings.charSort || 'ep', eps = new Set(S.list.map(a => aRoot(a) + '\n' + aRel(a))).size;
    const seg = (act, cur, opts) => '<span class="seg">' + opts.map(o => '<span data-act="' + act + '" data-v="' + o[0] + '" class="' + (o[0] === cur ? 'on' : '') + '"' + TIP(o[2]) + '>' + o[1] + '</span>').join('') + '</span>';
    const c = chars().find(x => x.id === S.ai.char.id);
    return '<span data-act="chBack"' + TIP('All characters') + '>← Characters</span> ' + charAvatar(c) + '<b>' + esc(S.ai.char.name) + '</b> <span class="hint">· ' + plural(S.list.length, 'scene') + (eps > 1 ? ' in ' + eps + ' folders' : '') + '</span>' +
      (c ? ' ' + charScopeChip(c) : '') +
      seg('chLv', lv, [['sure', 'Sure', 'Only scenes where the AI is quite sure it is them'], ['likely', 'Likely', 'Scenes that most likely show them'], ['all', 'All', 'Everything the AI found, also weak matches']]) +
      seg('chSort', so, [['ep', 'By folder', 'Folder by folder (episode by episode), the scenes in their order'], ['best', 'Best first', 'The surest matches first']]) +
      ' <span data-act="chEdit"' + TIP('Picture, group, add the selected clips, rename, delete') + '>Edit ▾</span>';
  }
  /* Clips of a character that are deleted come out of it – a character with none left goes too (Ctrl+Z brings it
     back). gone: the keys just deleted in the panel, or null: every clip that is gone from the library for good. */
  function charPrune(gone) {
    const touched = [];
    for (const c of chars()) {
      const keep = c.refs.filter(k => !(gone ? gone.has(k) : L.goneForGood(k)));
      if (keep.length !== c.refs.length) { c.refs = keep; touched.push(c); }
    }
    if (!touched.length) return [];
    const empty = touched.filter(c => !c.refs.length);
    if (empty.length) {
      L.settings.chars = chars().filter(c => c.refs.length);
      if (S.ai && S.ai.char && empty.some(c => c.id === S.ai.char.id)) { S.ai = null; S.activeChar = null; S.view = { kind: 'chars' }; }
      if (S.view.kind === 'chars' && S.view.refs && empty.some(c => c.id === S.view.refs)) S.view = { kind: 'chars' };
      toast(empty.length > 1 ? empty.length + ' characters removed – none of their clips are left' : 'Character “' + empty[0].name + '” removed – none of its clips are left');
    }
    L.saveSettings();
    renderTree();
    if (S.view.kind === 'chars') renderGrid(true);
    return touched.filter(c => c.refs.length);
  }
  // how many scenes each character has, counted again (deleted clips are no scenes any more) – no AI model needed
  async function charRecount(list) {
    if (!list.length || !L.aiEnv() || L.settings.aiEnabled === false) return;
    const dd = L.settings.aiDedupe == null ? 0.95 : +L.settings.aiDedupe, min = CH_LV[L.settings.charLevel || 'likely'];
    for (const c of list) {
      const refs = c.refs.map(k => L.get(k)).filter(Boolean);
      if (!refs.length) continue;
      try {
        const hits = await L.aiSearch('', 2500, aiScopeKeys(c.scope || []), { likes: refs }, { dedupe: dd });
        const z = charZ(c, hits), seen = new Set(), keys = [];
        hits.forEach(h => { if (!h.dupOf && !seen.has(h.a.key)) { seen.add(h.a.key); keys.push(h.a.key); } });
        const l = keys.map(k => L.get(k)).filter(a => a && (z.get(a.key) == null ? -1e9 : z.get(a.key)) >= min);
        c.last = { n: l.length, eps: new Set(l.map(a => aRoot(a) + '\n' + aRel(a))).size, at: Date.now() };
      } catch (e) { /* counted the next time it is opened */ }
    }
    L.saveSettings();
    if (S.view.kind === 'chars' && !S.ai) renderPacks();
  }
  // after a scan: clips of characters that are gone (deleted in Explorer) – a moment later, when it is sure
  const charAfterScan = debounce(() => {
    if (L.scanning || !chars().some(c => c.refs.some(k => !L.get(k)))) return;
    charRecount(charPrune(null));
    // some may still be on their way to another folder: look once more when that is clear
    clearTimeout(S.charT);
    if (chars().some(c => c.refs.some(k => !L.get(k) && L.goneRecently(k)))) S.charT = setTimeout(() => charAfterScan(), 65000);
  }, 2500);
  // only the clips that define a character (the ones it was made from and added to it)
  function charRefsCrumb(id) {
    const c = chars().find(x => x.id === id);
    if (!c) return '<span data-act="chBack">← Characters</span>';
    return '<span data-act="chBack"' + TIP('All characters') + '>← Characters</span> ' + charAvatar(c) + '<b>' + esc(c.name) + '</b> <span class="hint">· ' + plural(S.list.length, 'clip') + ' that define them – right-click one › Doesn\'t show them</span>' +
      ' <span data-act="chAll" data-id="' + esc(id) + '"' + TIP('Every scene with them (AI)') + '>Show every scene</span>' +
      ' <span data-act="chEdit"' + TIP('Add the selected clips, rename, delete') + '>Edit ▾</span>';
  }
  function charRemove(id, list) {
    const c = chars().find(x => x.id === id);
    if (!c) return;
    const out = new Set(list.map(a => a.key)), left = c.refs.filter(k => !out.has(k));
    if (!left.length) { toast('A character needs at least one clip – delete the character instead.', true); return; }
    c.refs = left;
    L.saveSettings();
    renderTree(); renderGrid(true);
    toast('“' + c.name + '”: ' + plural(left.length, 'clip') + ' define them now');
  }
  function charMenu(e, id) {
    const c = chars().find(x => x.id === id);
    if (!c) return;
    const sel = selected();
    showMenu(e, [
      { label: 'Show every scene with them', act: () => charOpen(id) },
      { label: 'Add the selected clips' + (sel.length ? ' (' + sel.length + ')' : ''), dis: !sel.length, act: () => charAdd(id, sel) },
      { label: 'Show the clips that define them (' + c.refs.length + ')', act: () => { S.ai = null; setView({ kind: 'chars', refs: id }); } },
      { label: 'Rename …', act: async () => { const n = await askText('Rename character', 'Name', c.name); if (n) { c.name = n; if (S.ai && S.ai.char && S.ai.char.id === id) { S.ai.char.name = n; S.ai.q = '☺ ' + n; } L.saveSettings(); renderTree(); renderGrid(true); } } },
      { label: 'Series …', hint: charGroup(c), act: () => charSeriesPick(e, [id]) },
      { head: 'Picture' },
      { label: 'From the selected clip' + (sel.length === 1 ? ' (' + sel[0].name + ')' : ''), sub: true, dis: sel.length !== 1, act: () => charPicSet(c, { key: sel[0].key }) },
      { label: 'Upload a picture …', sub: true, act: () => charPicUpload(c) },
      { label: 'Automatic (its first clips)', sub: true, dis: !c.pic, act: () => charPicSet(c, null) },
      { sep: true },
      { label: 'Delete', act: () => { if (c.pic && c.pic.file) L.charPicDrop(c.pic.file); L.settings.chars = chars().filter(x => x.id !== id); L.saveSettings(); if (S.ai && S.ai.char && S.ai.char.id === id) { S.ai = null; S.activeChar = null; } renderTree(); renderGrid(); } }
    ]);
  }

  /* ================= Command palette (Ctrl+K): every folder, tool, action – and clips by name ================= */
  const CK = { items: [], sel: 0, shown: [] };
  function cmdItems() {
    const out = [], add = (grp, label, act, o) => out.push(Object.assign({ grp, label, act, low: label.toLowerCase(), low2: (grp + ' ' + label).toLowerCase() }, o || {}));
    add('Go to', 'All assets', () => setView({ kind: 'all' }));
    add('Go to', 'Favorites', () => setView({ kind: 'fav' }));
    add('Go to', 'Recently used', () => setView({ kind: 'recent' }));
    add('Go to', 'Scene packs', () => setView({ kind: 'packs' }));
    chars().forEach(c => add('Character', c.name, () => charOpen(c.id), { hint: '☺ ' + c.refs.length }));
    vfs().forEach(c => add('My folder', vfChain(c.id).map(x => x.name).join(' › '), () => setView({ kind: 'coll', id: c.id })));
    eachFolder((r, n) => { const ch = vChain(r.path, n.rel).map(x => folderLabel(x.root, x.rel, diskName(x.root, x.rel))).join(' › '); add('Folder', ch, () => setView({ kind: 'folder', rootPath: r.path, rel: n.rel })); });
    [['upscale', 'Upscale'], ['depth', 'Depth map'], ['scenes', 'Scene cut'], ['slowmo', 'Slow motion'], ['sound', 'Sound in space']].forEach(t => add('Tool', t[1], () => { window.TFTools.open(t[0]); markTools(t[0]); }));
    add('Tool', 'Color correct selected layers', () => colorCorrect(false), { hint: 'beta' });
    const sel = selected();
    add('Action', 'Find duplicates in the library', () => dupIn(null));
    if (L.hiddenCount()) add('Action', 'Show all hidden clips', () => setView({ kind: 'hidden' }));
    add('Action', 'Undo', () => undo(false), { key: 'Ctrl+Z' });
    add('Action', 'Redo', () => undo(true), { key: 'Ctrl+Y' });
    add('Action', L.settings.viewMode === 'list' ? 'Show as cards' : 'Show as list', () => setViewMode(L.settings.viewMode === 'list' ? 'grid' : 'list'));
    SORTS.forEach(x => add('Action', 'Sort by ' + x[1].toLowerCase(), () => { L.settings.sortBy = x[0]; L.settings.sortRev = false; L.saveSettings(); renderSortBtn(); renderViewBtn(); renderGrid(); }));
    add('Action', 'AI search', () => setAiMode(true));
    if (sel.length === 1 && qlCan(sel[0])) add('Action', 'Quick look “' + sel[0].name + '”', () => qlOpen(sel[0]), { key: 'Space' });
    if (S.view.kind === 'folder') add('Action', 'Find black / empty clips in this folder …', () => findBlank([{ root: S.view.rootPath, rel: S.view.rel }]));
    add('Action', 'Rescan the library', () => rescan(), { key: 'F5' });
    add('Action', 'Add library folder …', () => runAct('addLib'));
    add('Action', 'Make a starter library (a few overlays, made here)', () => runAct('starter'));
    add('Action', 'New folder (only in Library) …', () => runAct('newVf'));
    add('Action', 'Show / hide the folder bar', () => { L.settings.sidebarOpen = !L.settings.sidebarOpen; L.saveSettings(); applyPrefs(); });
    add('Action', 'Settings', openSettings);
    add('Action', 'Keyboard shortcuts', showKeys, { key: '?' });
    add('Action', 'Reload the panel', reloadPanel);
    return out;
  }
  // a fuzzy match: the letters in order; whole words and starts of words count more
  function cmdScore(low, q) {
    if (!q) return 1;
    const at = low.indexOf(q);
    if (at >= 0) return 1000 - at + (at === 0 || /[\s›/_-]/.test(low[at - 1]) ? 200 : 0);
    let i = 0, sc = 0, run = 0;
    for (let j = 0; j < low.length && i < q.length; j++) {
      if (low[j] === q[i]) { i++; run++; sc += run * 2 + (j === 0 || /[\s›/_-]/.test(low[j - 1]) ? 6 : 0); } else run = 0;
    }
    return i === q.length ? sc : 0;
  }
  function cmdOpen() {
    closeMenu(); hideTip();
    let el = $('#cmdk');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cmdk';
      el.innerHTML = '<div class="ck-box"><input id="ckIn" type="text" spellcheck="false" autocomplete="off" placeholder="Go to a folder, run a tool or an action, find a clip …"><div class="ck-list" id="ckList"></div><div class="ck-foot">↑ ↓ choose · Enter run · Esc close</div></div>';
      document.body.appendChild(el);
      el.addEventListener('mousedown', e => { if (e.target === el) cmdClose(); });
      $('#ckIn', el).addEventListener('input', cmdRender);
      $('#ckIn', el).addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cmdClose(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); CK.sel = Math.max(0, Math.min(CK.shown.length - 1, CK.sel + (e.key === 'ArrowDown' ? 1 : -1))); cmdPaint(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); cmdRun(CK.sel); }
      });
      $('#ckList', el).addEventListener('mousemove', e => { const r = e.target.closest('[data-i]'); if (r && +r.dataset.i !== CK.sel) { CK.sel = +r.dataset.i; cmdPaint(); } });
      $('#ckList', el).addEventListener('click', e => { const r = e.target.closest('[data-i]'); if (r) cmdRun(+r.dataset.i); });
    }
    CK.items = cmdItems();
    el.classList.add('on');
    const inp = $('#ckIn', el);
    inp.value = '';
    cmdRender();
    inp.focus();
  }
  function cmdClose() { const el = $('#cmdk'); if (el) el.classList.remove('on'); }
  function cmdRender() {
    const q = $('#ckIn').value.trim().toLowerCase();
    // the name first; the group in front counts too (“folder c”, “tool sound”)
    let list = CK.items.map(x => ({ x, sc: Math.max(cmdScore(x.low, q), cmdScore(x.low2, q) * 0.8) })).filter(y => y.sc > 0);
    if (q) list.sort((a, b) => b.sc - a.sc);
    list = list.slice(0, 60).map(y => y.x);
    // clips by name (from 2 letters on): show them in their folder
    if (q.length >= 2) {
      const clips = [];
      for (const a of L.assets) { if (clips.length >= 20) break; if (shown(a) && a.name.toLowerCase().indexOf(q) >= 0) clips.push(a); }
      clips.forEach(a => list.push({ grp: 'Clip', label: a.name, hint: shortFolder(a), act: () => revealAsset(a) }));
    }
    CK.shown = list;
    CK.sel = 0;
    let last = '';
    $('#ckList').innerHTML = list.length ? list.map((x, i) => { const g = x.grp !== last ? '<div class="ck-g">' + esc(x.grp) + '</div>' : ''; last = x.grp; return g + '<div class="ck-i" data-i="' + i + '"><span>' + esc(x.label) + '</span>' + (x.hint ? '<i>' + esc(x.hint) + '</i>' : '') + (x.key ? '<kbd>' + esc(OSX(x.key)) + '</kbd>' : '') + '</div>'; }).join('') : '<div class="ck-none">Nothing found</div>';
    cmdPaint();
  }
  function cmdPaint() {
    $$('#ckList .ck-i').forEach(r => r.classList.toggle('on', +r.dataset.i === CK.sel));
    const r = $('#ckList .ck-i.on');
    if (r) r.scrollIntoView({ block: 'nearest' });
  }
  function cmdRun(i) {
    const x = CK.shown[i];
    if (!x) return;
    cmdClose();
    blog('command: ' + x.grp + ' › ' + x.label);
    try { x.act(); } catch (e) { toast(e.message, true); }
  }
  // ? – every keyboard shortcut
  function showKeys() {
    const K = [
      ['Panel', [['Ctrl+K', 'Command palette – folders, tools, actions, clips'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+F or /', 'Search'], ['F5 / Ctrl+R', 'Rescan'], ['?', 'This list']]],
      ['Clips', [['Space', 'Quick look (sound: play / pause)'], ['Enter', 'Add to the active comp (Ctrl: one after another · Shift: over the selected layer, as long as it is)'], ['← → ↑ ↓', 'Select the next clip'], ['Ctrl+A', 'Select all'], ['1 – 5 / 0', 'Rating / none'], ['F', 'Favorite'], ['T', 'Tags'], ['H', 'Hide / show'], ['Esc', 'Clear the selection']]],
      ['Quick look', [['Space', 'Play / pause'], ['← →', 'Clip before / after'], ['I / O', 'In / Out'], ['Enter', 'Add to the comp'], ['Esc', 'Close']]],
      ['Grid', [['Ctrl + mouse wheel', 'Fewer / more columns'], ['Ctrl + double-click', 'Keep the click order']]],
      ['Sound in space', [['Space', 'Play / pause'], ['K', 'Position keyframe'], ['Home', 'To the start'], ['Del', 'Delete selected keyframes']]]
    ];
    openModal('Keyboard shortcuts', '<div class="keys">' + K.map(g => '<h3>' + esc(g[0]) + '</h3>' + g[1].map(k => '<div class="kr"><kbd>' + esc(k[0]) + '</kbd><span>' + esc(k[1]) + '</span></div>').join('')).join('') + '</div>', [{ label: 'Close', pri: true, value: true }]);
  }

  /* ================= Quick look (Space): the clip big, with sound =================
     ← → the clip before / after, Space play / pause, I / O In and Out (saved at once), Enter adds it to the comp,
     Esc closes. Over the clips like the tools – the left bar stays. */
  const QL = { a: null, el: null, raf: 0 };
  const qlCan = a => !!a && /^(video|image|sequence)$/.test(a.type);
  function qlEl() {
    if (QL.el) return QL.el;
    const el = document.createElement('div');
    el.id = 'ql';
    ($('#main') || document.body).appendChild(el);
    el.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) qlAct(b.dataset.q); });
    el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
    QL.el = el;
    return el;
  }
  function qlOpen(a) {
    if (!qlCan(a)) return;
    closeTools();
    const el = qlEl();
    qlStop();
    QL.a = a;
    const m = L.meta(a) || {}, D = durOf(a, m), i = S.list.findIndex(x => x.key === a.key);
    const playable = a.type === 'video' && L.clipPlayable(a, m), pv = !playable && a.type !== 'image' ? L.previewFor(a) : null;
    const src = playable ? a.path : pv ? pv.path : null, st = !src && a.type !== 'image' ? L.stripFor(a) : null, th = L.thumbFor(a);
    if (!src && !st && a.type !== 'image' && L.canPreview(a)) L.requestPreview(a);
    const info = [shortFolder(a), m.w ? m.w + '×' + m.h : '', m.fps ? Math.round(m.fps * 100) / 100 + ' fps' : '', D ? fmtDur(D) : '', (m.codec || '').toUpperCase(), a.size ? fmtBytes(a.size) : ''].filter(Boolean).join(' · ');
    const img = a.type === 'image' ? (/^(png|jpe?g|gif|webp|bmp|svg)$/i.test(a.ext) ? Core.fileUrl(a.path) : th ? Core.fileUrl(th.path) + '?v=' + th.v : '') : '';
    el.innerHTML = '<div class="ql-head"><b>' + esc(a.name) + '</b><span>' + esc(info) + '</span><span class="sp"></span>' +
      '<button class="ib" data-q="prev" data-tip="Clip before (←)">◀</button><span class="ql-n mono">' + (i + 1) + ' / ' + S.list.length + '</span><button class="ib" data-q="next" data-tip="Clip after (→)">▶</button>' +
      '<button class="ib" data-q="close" data-tip="Close (Esc or Space on a paused clip)">✕</button></div>' +
      '<div class="ql-view">' + (src ? '<video id="qlV" src="' + esc(Core.fileUrl(src)) + '" preload="auto" playsinline loop></video>'
        : st ? '<div class="ql-strip" id="qlS" style="background-image:url(&quot;' + esc(Core.fileUrl(st.path)) + '?v=' + st.v + '&quot;);background-size:' + (st.n * 100) + '% 100%"></div>'
        : img ? '<img src="' + esc(img) + '" alt="">' : '<div class="io-none">No picture yet</div>') + '</div>' +
      // like In / Out: the bar over the whole width with its two handles, under it the times – nothing moves when In / Out change
      (a.type === 'image' ? '' : '<div class="ql-tl"><div class="io-bar" id="qlBar" data-tip="Click or drag: look through the clip · drag the handles: In and Out"><div class="io-sel" id="qlSel"></div><i class="io-ph" id="qlPh"></i>' +
        (TRIMMABLE.test(a.type) ? '<i class="io-h" id="qlHi"></i><i class="io-h" id="qlHo"></i>' : '') + '</div></div>' +
        '<div class="ql-bar"><button class="btn sm ql-play" data-q="play" id="qlPlay"' + (src ? '' : ' disabled') + ' data-tip="Play / pause (Space)">▶</button><span class="mono ql-t" id="qlT"></span><span class="sp"></span>' +
        (TRIMMABLE.test(a.type) ? '<button class="btn sm" data-q="in" data-tip="In = where you are (I)">In here</button><input type="text" class="mono ql-tc" id="qlIn" spellcheck="false" data-tip="In – type a time (m:ss.ff) and Enter">' +
          '<span class="ql-dash">–</span><input type="text" class="mono ql-tc" id="qlOut" spellcheck="false" data-tip="Out – type a time and Enter"><button class="btn sm" data-q="out" data-tip="Out = where you are (O)">Out here</button>' +
          '<span class="hint ql-len" id="qlLen"></span><button class="btn sm" data-q="whole" data-tip="The whole clip again (clears In / Out)">Whole clip</button>' : '') +
        '<span class="sp"></span><button class="btn sm pri" data-q="add" data-tip="Add to the active comp (Enter)">Add to comp</button></div>');
    el.classList.add('on');
    const g = $('#gridwrap');
    if (g) el.style.left = g.offsetLeft + 'px';
    QL.D = D; QL.ph = 0; QL.v = $('#qlV', el); QL.st = st; QL.drag = null;
    QL.fd = 1 / (a.type === 'sequence' ? (seqFps(a) || m.fps || 24) : (m.fps || 24));
    const bar = $('#qlBar', el);
    if (bar) bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !QL.D) return;
      e.preventDefault();
      const r = bar.getBoundingClientRect(), at = ev => Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * QL.D;
      const what = e.target.id === 'qlHi' ? 'in' : e.target.id === 'qlHo' ? 'out' : 'ph';
      if (QL.v && !QL.v.paused) QL.v.pause();
      // a handle: the new In / Out while dragging, saved when let go
      if (what !== 'ph') QL.drag = qlIo().slice();
      const mv = ev => { const t = at(ev); if (what === 'ph') { qlSeek(t); return; } qlSetIo(what, t, true); qlSeek(what === 'in' ? QL.drag[0] : QL.drag[1]); };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (QL.drag) { const d = QL.drag; QL.drag = null; qlSaveIo(d); } };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      mv(e);
    });
    const typed = (id, k) => { const x = $(id, el); if (x) x.addEventListener('change', ev => { const t = tcParse(ev.target.value); if (t >= 0) qlSetIo(k, t); ev.target.blur(); qlPaint(); }); };
    typed('#qlIn', 'in'); typed('#qlOut', 'out');
    if (QL.v) {
      QL.v.volume = L.settings.playerVolume == null ? 0.8 : L.settings.playerVolume;
      QL.v.addEventListener('play', () => { $('#qlPlay').textContent = '❚❚'; qlTick(); });
      QL.v.addEventListener('pause', () => { $('#qlPlay').textContent = '▶'; });
      QL.v.addEventListener('loadedmetadata', () => { if (!QL.D) QL.D = QL.v.duration; qlPaint(); });
      const io = L.info(a).io;
      QL.v.addEventListener('loadeddata', () => { if (io && QL.a === a) qlSeek(io[0]); QL.v.play().catch(() => {}); }, { once: true });
    }
    qlPaint();
  }
  function qlClose() { qlStop(); QL.a = null; if (QL.el) { QL.el.classList.remove('on'); QL.el.innerHTML = ''; } }
  function qlStop() { cancelAnimationFrame(QL.raf); if (QL.v) { try { QL.v.pause(); QL.v.removeAttribute('src'); QL.v.load(); } catch (e) { /* ignore */ } } QL.v = null; }
  function qlTick() { cancelAnimationFrame(QL.raf); const f = () => { if (!QL.v || QL.v.paused) return; QL.ph = QL.v.currentTime; qlPaint(); QL.raf = requestAnimationFrame(f); }; f(); }
  function qlSeek(t) {
    QL.ph = Math.max(0, Math.min(QL.D || 0, t));
    if (QL.v) { try { QL.v.currentTime = Math.min(QL.ph, Math.max(0, (QL.v.duration || QL.D) - 0.001)); } catch (e) { /* not ready */ } }
    qlPaint();
  }
  // In / Out now: while a handle is dragged the dragged one, else the saved one (or the whole clip)
  const qlIo = () => QL.drag || L.info(QL.a).io || [0, QL.D || 0];
  function qlSetIo(k, t, live) {
    const D = QL.D || 0, fd = QL.fd || 1 / 24, snap = x => Math.max(0, Math.min(D, Math.round(x / fd) * fd));
    const io = (QL.drag || qlIo()).slice();
    if (k === 'in') { io[0] = snap(Math.min(t, D - fd)); if (io[1] <= io[0]) io[1] = Math.min(D, io[0] + fd); }
    else { io[1] = snap(Math.max(t, fd)); if (io[0] >= io[1]) io[0] = Math.max(0, io[1] - fd); }
    if (live) { QL.drag = io; qlPaint(); } else qlSaveIo(io);
  }
  function qlSaveIo(io) {
    const D = QL.D || 0;
    L.setInfo([QL.a], { io: io[0] <= 0.001 && io[1] >= D - (QL.fd || 0.04) / 2 ? null : [io[0], io[1]] });
    qlPaint();
  }
  function qlPaint() {
    const el = QL.el, a = QL.a;
    if (!el || !a || !$('#qlBar', el)) return;
    const D = QL.D || 0, saved = L.info(a).io, io = qlIo(), part = !!QL.drag || !!saved, pc = t => (D ? t / D * 100 : 0) + '%';
    $('#qlPh', el).style.left = pc(QL.ph);
    const sel = $('#qlSel', el);
    sel.style.left = pc(io[0]); sel.style.width = pc(io[1] - io[0]);
    sel.classList.toggle('whole', !part);
    const hi = $('#qlHi', el), ho = $('#qlHo', el);
    if (hi) { hi.style.left = pc(io[0]); ho.style.left = pc(io[1]); }
    $('#qlT', el).textContent = tcOf(QL.ph) + ' / ' + tcOf(D);
    const fi = $('#qlIn', el), fo = $('#qlOut', el), ln = $('#qlLen', el);
    if (fi && document.activeElement !== fi) fi.value = tcOf(io[0]);
    if (fo && document.activeElement !== fo) fo.value = tcOf(io[1]);
    if (ln) ln.textContent = part ? 'part: ' + fmtDur(io[1] - io[0]) : 'whole clip';
    const sp = $('#qlS', el);
    if (sp && QL.st && D) sp.style.backgroundPosition = (QL.st.n > 1 ? Math.min(QL.st.n - 1, Math.floor(QL.ph / D * QL.st.n)) / (QL.st.n - 1) * 100 : 0) + '% 0';
  }
  function qlAct(q) {
    const a = QL.a;
    if (!a) return;
    if (q === 'close') qlClose();
    else if (q === 'prev' || q === 'next') { moveSel(q === 'prev' ? -1 : 1); const b = S.anchor ? L.get(S.anchor) : null; if (b && qlCan(b) && b.key !== a.key) qlOpen(b); }
    else if (q === 'play') { if (QL.v) { if (QL.v.paused) QL.v.play().catch(() => {}); else QL.v.pause(); } }
    else if (q === 'in' || q === 'out') {
      if (!TRIMMABLE.test(a.type) || !QL.D) return;
      qlSetIo(q, QL.ph);
    }
    else if (q === 'whole') { L.setInfo([a], { io: null }); qlPaint(); }
    else if (q === 'add') { qlClose(); insert([a], 'insert'); }
  }
  function qlKey(e) {
    const k = e.key;
    // typing a time into In / Out
    if ((e.target.tagName || '').toLowerCase() === 'input') { if (k === 'Enter' || k === 'Escape') e.target.blur(); return; }
    if (k === ',' || k === '.') { e.preventDefault(); if (QL.v && !QL.v.paused) QL.v.pause(); qlSeek(QL.ph + (k === ',' ? -1 : 1) * (QL.fd || 1 / 24)); return; }
    if (k === 'Escape') { qlClose(); return; }
    if (k === ' ') { e.preventDefault(); if (QL.v) qlAct('play'); else qlClose(); return; }
    if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); qlAct('prev'); return; }
    if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); qlAct('next'); return; }
    if (k === 'i' || k === 'I') { qlAct('in'); return; }
    if (k === 'o' || k === 'O') { qlAct('out'); return; }
    if (k === 'Enter') { e.preventDefault(); qlAct('add'); return; }
  }

  /* ================= Undo (Ctrl+Z) / Redo (Ctrl+Y, Ctrl+Shift+Z) =================
     What you did in the panel: ratings, labels, tags, hidden, In / Out, favorites, My folders, scene packs,
     filters, characters and their series, the order and the places of folders (left bar and the AE structure).
     Files on disk (delete, import, scene cut …) are not part of it. Changes within a moment (several keys in a
     row) are one step, and a step holds only what changed – Core keeps them (undoStart / undoCommit / undoBack). */
  const UNDO = { t: 0, busy: false };
  const UKEYS = ['favorites', 'collections', 'packs', 'folderOrder', 'aeTree', 'importMode', 'filters', 'chars', 'charSeries'];
  const UNAMES = { favorites: 'favorites', collections: 'My folders', packs: 'scene packs', folderOrder: 'folder order', aeTree: 'folders (left bar / AE)', importMode: 'folders (left bar / AE)',
    filters: 'filters', chars: 'characters', charSeries: 'characters' };
  function undoStart() {
    L.undoStart({ keys: UKEYS, names: UNAMES });
    const save = L.saveSettings.bind(L);
    L.saveSettings = function () { save(); undoLater(); };
    L.on('info', undoLater);
  }
  // a step is closed 350 ms after its first change (not after the last one: background saves would keep it open)
  function undoLater() { if (UNDO.busy || UNDO.t) return; UNDO.t = setTimeout(undoCommit, 350); }
  function undoCommit() {
    clearTimeout(UNDO.t); UNDO.t = 0;
    if (!UNDO.busy) L.undoCommit();
  }
  function undo(redo) {
    if (UNDO.t) undoCommit();
    let r = null;
    UNDO.busy = true;
    try { r = L.undoBack(redo); } finally { UNDO.busy = false; }
    if (!r) { toast(redo ? 'Nothing to redo' : 'Nothing to undo'); return; }
    labelsChanged();
    if (S.view.kind === 'coll' && !vfGet(S.view.id)) S.view = { kind: 'all' };
    if (S.view.kind === 'pack' && !packGet(S.view.id)) S.view = { kind: 'packs' };
    render(true);
    if (CEP.available && r.keys.indexOf('aeTree') >= 0) organizeProject(true);
    blog((redo ? 'redo: ' : 'undo: ') + r.what);
    toast((redo ? 'Redone: ' : 'Undone: ') + r.what);
  }

  /* ================= Rating, labels, tags, collections ================= */
  function onInfo(list) {
    (list || []).forEach(a => { delete a._h; refreshCard(a.key); });
    if (!list || !list.length) L.assets.forEach(a => { delete a._h; });
    if (S.filt.size || /#/.test(S.q)) renderGrid(true);
  }
  function setRating(list, r) { L.setInfo(list, { rating: r }); }
  function setLabel(list, l) { L.setInfo(list, { label: l }); }
  async function tagsDialog(list) {
    const who = list.length > 1 ? list.length + ' assets' : list[0].name;
    await openModal('Tags · <em>' + esc(who) + '</em>',
      '<div class="tagbox" id="tgBox"></div>' +
      '<div class="fr"><input id="tgIn" type="text" placeholder="New tag … ↵   (comma for several)" list="tgList"><datalist id="tgList"></datalist></div>' +
      '<div class="tagsugg" id="tgSugg"></div>' +
      '<p class="hint">The search field finds tags too – <span class="mono">#fire</span> shows only assets with that tag. Kept on this computer, the files are not changed.</p>',
      [{ label: 'Done', pri: true, value: true }],
      md => {
        const body = $('.dbody', md), inp = $('#tgIn', md);
        const draw = () => {
          const cnt = new Map();
          list.forEach(a => L.info(a).tags.forEach(t => { const k = t.toLowerCase(); const x = cnt.get(k) || { name: t, n: 0 }; x.n++; cnt.set(k, x); }));
          $('#tgBox', md).innerHTML = Array.from(cnt.values()).map(x => '<span class="tg2' + (x.n < list.length ? ' part' : '') + '" data-tag="' + esc(x.name) + '"' + (x.n < list.length ? ' title="Only on ' + x.n + ' of ' + list.length + ' – click to give it to all"' : '') + '>' + esc(x.name) + (list.length > 1 ? ' <small>' + x.n + '</small>' : '') + '<i data-rm title="Remove">×</i></span>').join('') || '<span class="hint">No tags yet.</span>';
          const rest = L.allTags().filter(t => !cnt.has(t.name.toLowerCase()));
          $('#tgList', md).innerHTML = rest.map(t => '<option value="' + esc(t.name) + '">').join('');
          $('#tgSugg', md).innerHTML = rest.slice(0, 40).map(t => '<span data-tag="' + esc(t.name) + '">+ ' + esc(t.name) + '</span>').join('');
        };
        inp.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          e.preventDefault(); e.stopPropagation();
          const v = inp.value.split(',').map(x => x.trim().replace(/^#+/, '')).filter(Boolean);
          if (!v.length) { closeModal(true); return; }
          L.setInfo(list, { addTags: v });
          inp.value = '';
          draw();
        });
        body.addEventListener('click', e => {
          const t = e.target.closest('[data-tag]');
          if (!t) return;
          if (e.target.closest('[data-rm]')) L.setInfo(list, { removeTags: [t.dataset.tag] });
          else if (t.closest('#tgSugg') || t.classList.contains('part')) L.setInfo(list, { addTags: [t.dataset.tag] });
          else return;
          draw();
        });
        draw();
        inp.focus();
      });
  }

  function collMenu(e, list) {
    const items = [{ head: 'Add ' + (list.length > 1 ? list.length + ' assets ' : '') + 'to My folders (only in Library)' }];
    const walk = (id, d) => vfKids(id).forEach(c => { items.push({ label: '    '.repeat(d) + c.name, sub: true, hint: String(countKeys(c.keys)), act: () => addToColl(c.id, list) }); walk(c.id, d + 1); });
    walk(null, 0);
    if (vfs().length) items.push({ sep: true });
    items.push({ label: 'New folder …', act: async () => { const nm = await askText('New folder (only in Library)', 'Name', ''); if (nm && nm.trim()) addToColl(newColl(nm).id, list); } });
    showMenu(e, items);
  }
  function newColl(name, parent) {
    const c = { id: 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: String(name).trim(), keys: [] };
    if (parent) { c.parent = parent; const p = vfGet(parent); if (p) p.open = true; }
    L.settings.collections.push(c);
    L.saveSettings();
    renderTree();
    return c;
  }
  async function newVfAsk(parent) {
    const p = parent ? vfGet(parent) : null;
    const nm = await askText(p ? 'New folder in “' + p.name + '”' : 'New folder (only in Library)', 'Name', '');
    if (nm && nm.trim()) { const c = newColl(nm, parent); setView({ kind: 'coll', id: c.id }); }
  }
  // put a folder inside another (null = top level) – not into itself or one of its subfolders
  function vfMove(id, parent) {
    const c = vfGet(id);
    if (!c || (c.parent || null) === (parent || null)) return false;
    if (parent && (parent === id || vfDesc(id).some(x => x.id === parent))) { toast('A folder can\'t go inside itself.', true); return false; }
    if (parent) { c.parent = parent; const p = vfGet(parent); if (p) p.open = true; } else delete c.parent;
    L.saveSettings();
    renderTree();
    toast('“' + c.name + '” → ' + (parent ? vfChain(parent).map(x => x.name).join(' › ') : 'top level'));
    return true;
  }
  async function vfSettings(c) {
    const g = c.cfg || {}, pc = c.parent ? vfCfg(c.parent) : {};
    const lbl = (list, v) => { const f = list.find(o => o[0] === v); return f ? f[1] : v; };
    const body =
      '<div class="fr"><label>Blend mode</label><select id="vBlend">' + opt(Core.BLEND_MODES, g.blendMode || '', pc.blendMode ? 'inherited (' + lbl(Core.BLEND_MODES, pc.blendMode) + ')' : 'from the clip\'s folder') + '</select></div>' +
      '<div class="fr"><label>Scale</label><select id="vFit">' + opt(Core.FIT_MODES, g.fit || '', pc.fit ? 'inherited (' + lbl(Core.FIT_MODES, pc.fit) + ')' : 'from the clip\'s folder') + '</select></div>' +
      '<div class="fr"><label>Color</label>' + labelSelect('vLbl', g.label || 0, pc.label ? 'inherited (' + labelName(pc.label) + ')' : 'none') + '</div>' +
      '<p class="hint">Used when you add clips to After Effects while this folder is open – before the settings of the clip\'s own folder. Also for its subfolders. The color is an After Effects label.</p>';
    const res = await openModal('Folder settings · <em>' + esc(c.name) + '</em> <span class="hint">(only in Library)</span>', body,
      [{ label: 'Cancel', value: null }, { label: 'Save', pri: true, value: md => ({ blendMode: $('#vBlend', md).value, fit: $('#vFit', md).value, label: Core.labelId($('#vLbl', md).value) }) }]);
    if (!res) return;
    const clean = {};
    Object.keys(res).forEach(k => { if (res[k]) clean[k] = res[k]; });
    if (Object.keys(clean).length) c.cfg = clean; else delete c.cfg;
    L.saveSettings();
    renderTree();
    toast('Folder settings saved');
  }
  function addToColl(id, list) {
    const c = L.settings.collections.find(x => x.id === id);
    if (!c) return;
    let n = 0;
    list.forEach(a => { if (c.keys.indexOf(a.key) < 0) { c.keys.push(a.key); n++; } });
    L.saveSettings();
    renderTreeCounts();
    if (S.view.kind === 'coll' && S.view.id === id) renderGrid(true);
    toast(n ? plural(n, 'asset') + ' added to “' + c.name + '”' : 'Already in “' + c.name + '”');
  }
  function removeFromColl(id, list) {
    const c = L.settings.collections.find(x => x.id === id);
    if (!c) return;
    const ks = new Set(list.map(a => a.key));
    c.keys = c.keys.filter(k => !ks.has(k));
    L.saveSettings();
    S.sel.clear();
    renderTreeCounts();
    renderGrid(true);
  }
  async function renameColl(c) {
    const nm = await askText('Rename folder', 'Name', c.name);
    if (!nm || !nm.trim()) return;
    c.name = nm.trim();
    L.saveSettings();
    renderTree();
    renderCrumb();
  }
  async function deleteColl(c) {
    const sub = vfDesc(c.id);
    const ok = await openModal('Delete folder', 'Delete the folder <b>' + esc(c.name) + '</b>' + (sub.length ? ' and its ' + plural(sub.length, 'subfolder') : '') + '?<br><span class="hint">Only in Library – the files stay where they are.</span>',
      [{ label: 'Cancel', value: false }, { label: 'Delete', pri: true, value: true }]);
    if (!ok) return;
    const gone = new Set([c].concat(sub));
    L.settings.collections = L.settings.collections.filter(x => !gone.has(x));
    L.saveSettings();
    if (S.view.kind === 'coll' && !vfGet(S.view.id)) setView({ kind: 'all' }); else renderTree();
  }

  /* ---- filter buttons next to Video / Image …: "Unused" + own filters ---- */
  function renderFilterChips() {
    const el = $('#fchips');
    if (!el) return;
    const ids = new Set(['unused'].concat(L.settings.filters.map(f => f.id)));
    S.filt.forEach(id => { if (!ids.has(id)) S.filt.delete(id); });
    let h = CEP.available ? '<button class="fc' + (S.filt.has('unused') ? ' on' : '') + '" data-f="unused"' + TIP('Only what is not in the open After Effects project yet. Assets that are in it have a green AE badge.') + '>Unused</button>' : '';
    L.settings.filters.forEach(f => { h += '<button class="fc' + (S.filt.has(f.id) ? ' on' : '') + '" data-f="' + esc(f.id) + '"' + TIP((filterDesc(f) || 'everything') + ' – right-click to edit') + '>' + esc(f.name) + '</button>'; });
    h += '<button class="add" data-f="+"' + TIP('Make your own filter button: length, resolution, sound, alpha, rating, label, tag …') + '>+</button>';
    el.innerHTML = h;
  }
  function durOf(a, m) { return a.type === 'sequence' ? a.seq.count / (seqFps(a) || (m && m.fps) || 24) : (m && m.dur) || 0; }
  function passFilter(f, a) {
    if (f.type && (f.type === 'other' ? !(a.type === 'project' || a.type === 'preset') : a.type !== f.type)) return false;
    const m = L.meta(a) || {};
    if (f.dmin || f.dmax) {
      if (!/^(video|audio|sequence)$/.test(a.type)) return false;
      const d = durOf(a, m);
      if ((f.dmin && d < f.dmin) || (f.dmax && d > f.dmax)) return false;
    }
    if (f.res && Math.max(m.w || 0, m.h || 0) < f.res) return false;
    if (f.orient) {
      if (!m.w || !m.h) return false;
      if ((m.w > m.h * 1.05 ? 'land' : m.h > m.w * 1.05 ? 'port' : 'square') !== f.orient) return false;
    }
    if (f.audio && (f.audio === 'yes') !== L.hasSound(a)) return false;
    if (f.alpha && (f.alpha === 'yes') !== !!m.alpha) return false;
    if (f.rmin || f.label || f.tag) {
      const inf = L.info(a);
      if (f.rmin && inf.rating < f.rmin) return false;
      if (f.label && inf.label !== Core.labelId(f.label)) return false;
      if (f.tag && !inf.tags.some(t => t.toLowerCase() === f.tag.toLowerCase())) return false;
    }
    return true;
  }
  function filterPred() {
    if (!S.filt.size) return null;
    const fs = L.settings.filters.filter(f => S.filt.has(f.id));
    const unused = S.filt.has('unused');
    return a => (!unused || !S.inProj.has(a.key)) && fs.every(f => passFilter(f, a));
  }
  const RES_OPTS = [['', 'any'], ['1280', '720p or more'], ['1920', '1080p or more'], ['2560', '1440p / 2K or more'], ['3840', '4K or more']];
  const FTYPE_OPTS = [['', 'any'], ['video', 'Video'], ['image', 'Image'], ['sequence', 'Sequence'], ['audio', 'Audio'], ['other', 'AEP/FFX']];
  function filterDesc(f) {
    const p = [];
    const lb = (o, v) => { const x = o.find(y => y[0] === String(v)); return x ? x[1] : v; };
    if (f.type) p.push(lb(FTYPE_OPTS, f.type));
    if (f.dmin && f.dmax) p.push(f.dmin + '–' + f.dmax + ' s'); else if (f.dmin) p.push('≥ ' + f.dmin + ' s'); else if (f.dmax) p.push('≤ ' + f.dmax + ' s');
    if (f.res) p.push(lb(RES_OPTS, f.res));
    if (f.orient) p.push({ land: 'landscape', port: 'portrait', square: 'square' }[f.orient]);
    if (f.audio) p.push(f.audio === 'yes' ? 'with sound' : 'no sound');
    if (f.alpha) p.push(f.alpha === 'yes' ? 'with alpha' : 'no alpha');
    if (f.rmin) p.push('★'.repeat(f.rmin) + (f.rmin < 5 ? '+' : ''));
    if (f.label) p.push(labelName(f.label) + ' label');
    if (f.tag) p.push('#' + f.tag);
    return p.join(' · ');
  }
  async function editFilter(f) {
    const x = f || {};
    const sel = (id, opts, v) => '<select id="' + id + '">' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (String(v || '') === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
    const body = '<div class="fgrid">' +
      '<label>Name</label><input id="ffN" type="text" value="' + esc(x.name || '') + '" placeholder="e.g. Short 4K">' +
      '<label>Type</label>' + sel('ffT', FTYPE_OPTS, x.type) +
      '<label>Length</label><div class="two"><input id="ffD0" type="number" min="0" step="0.5" placeholder="min s" value="' + (x.dmin || '') + '"> – <input id="ffD1" type="number" min="0" step="0.5" placeholder="max s" value="' + (x.dmax || '') + '"><span class="hint">seconds</span></div>' +
      '<label>Resolution</label>' + sel('ffR', RES_OPTS, x.res) +
      '<label>Format</label>' + sel('ffO', [['', 'any'], ['land', 'Landscape'], ['port', 'Portrait (9:16 …)'], ['square', 'Square']], x.orient) +
      '<label>Sound</label>' + sel('ffA', [['', 'any'], ['yes', 'with sound'], ['no', 'without sound']], x.audio) +
      '<label>Alpha</label>' + sel('ffX', [['', 'any'], ['yes', 'transparent (alpha)'], ['no', 'no alpha']], x.alpha) +
      '<label>Rating</label>' + sel('ffS', [['', 'any'], ['1', '★ or more'], ['2', '★★ or more'], ['3', '★★★ or more'], ['4', '★★★★ or more'], ['5', '★★★★★']], x.rmin) +
      '<label>Label</label>' + sel('ffL', [['', 'any']].concat(LABELS.map(l => [String(l[0]), l[1]])), x.label ? String(Core.labelId(x.label)) : '') +
      '<label>Tag</label><input id="ffG" type="text" list="ffGl" value="' + esc(x.tag || '') + '" placeholder="any"><datalist id="ffGl">' + L.allTags().map(t => '<option value="' + esc(t.name) + '">').join('') + '</datalist>' +
      '</div><p class="hint">Becomes a button next to Video, Image … Several buttons can be on at once – then everything has to match.</p>';
    const btns = [{ label: 'Cancel', value: null }, {
      label: f ? 'Save' : 'Add filter', pri: true, value: md => {
        const num = id => Math.max(0, parseFloat($(id, md).value) || 0);
        const o = {
          id: x.id || 'f' + Date.now().toString(36),
          type: $('#ffT', md).value, dmin: num('#ffD0'), dmax: num('#ffD1'), res: parseInt($('#ffR', md).value, 10) || 0,
          orient: $('#ffO', md).value, audio: $('#ffA', md).value, alpha: $('#ffX', md).value,
          rmin: parseInt($('#ffS', md).value, 10) || 0, label: Core.labelId($('#ffL', md).value), tag: $('#ffG', md).value.trim().replace(/^#+/, '')
        };
        Object.keys(o).forEach(k => { if (!o[k]) delete o[k]; });
        o.name = $('#ffN', md).value.trim() || filterDesc(o) || 'Filter';
        return o;
      }
    }];
    if (f) btns.unshift({ label: 'Delete', value: 'del' });
    const res = await openModal(f ? 'Edit filter' : 'New filter button', body, btns, md => $('#ffN', md).focus());
    if (!res) return;
    if (res === 'del') { deleteFilter(f); return; }
    const i = L.settings.filters.findIndex(y => y.id === res.id);
    if (i >= 0) L.settings.filters[i] = res; else { L.settings.filters.push(res); S.filt.add(res.id); }
    L.saveSettings();
    renderFilterChips();
    renderGrid();
  }
  function deleteFilter(f) {
    L.settings.filters = L.settings.filters.filter(y => y.id !== f.id);
    S.filt.delete(f.id);
    L.saveSettings();
    renderFilterChips();
    renderGrid();
  }

  /* ---- what is already in the open AE project (green AE badge, "Unused" button) ---- */
  const IP = { sig: null };
  function refreshInProject(force) { return pollProject(force); }
  function applyInProject(items) {
    const set = new Set();
    // a still of a sequence's first frame isn't the sequence
    items.forEach(it => { const a = L.assetForFile(it.path); if (a && !(a.type === 'sequence' && it.still === true)) set.add(a.key); });
    const sig = Array.from(set).sort().join('|');
    if (sig === IP.sig) return;
    IP.sig = sig;
    S.inProj = set;
    if (S.filt.has('unused')) renderGrid(true);
    else S.cards.forEach((c, k) => c.classList.toggle('inproj', set.has(k)));
  }

  /* ================= Misc ================= */
  function copyText(t) {
    const ta = document.createElement('textarea');
    ta.value = t;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  let toastT = null;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = OSX(msg);
    t.classList.toggle('err', !!err);
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), err ? 4500 : 2600);
  }

  // for tests
  window.__tfrog = { S, get L() { return L; }, MG, memCheck, memRestore, UNDO, render, insert, segsFor, refreshAeNames, aeTree, refreshInProject, editFilter, tagsDialog, importPackFile, openSettings, openUpdate, status, goBackAsk, hostAsset, folderSettings, makeStarter, macText, macHtml, MAC_KEYS,
    chars: { groups: charGroups, sorted: charSorted, setSeries: charSetSeries, rename: charSeriesRename, del: charSeriesDelete, move: charMove, drop: charDrop, crumb: charsCrumb, sortMenu: charSortMenu, seriesMenu: charSeriesMenu, pick: charSeriesPick, menu: charMenu, newSeries: charSeriesNew } };
})();
