/*  tfrog Library — app.js (panel UI) */
(function () {
  'use strict';

  const Core = window.TFCore;
  const CEP = window.TF_CEP;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const plural = (n, w, end) => n + ' ' + w + (n === 1 ? '' : (end || 's'));

  let L = null;
  const S = {
    view: { kind: 'all' }, q: '', type: 'all',
    sel: new Set(), anchor: null, list: [], cards: new Map(),
    hover: null, pd: null, ghost: null, dragSince: null, swallowClick: false,
    ai: null,        // AI search result: { q, order: [keys], score: Map }
    aiMode: false
  };
  const G = { cols: 4, gap: 8, cardH: 0, rowH: 0, nameH: 0, first: -1, last: -1, raf: 0 };

  /* ================= Start ================= */
  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    if (!Core) {
      document.body.innerHTML = '<div class="fatal">Node.js is not enabled in this panel.<br>Run install.bat again and restart After Effects.</div>';
      return;
    }
    L = new Core.Library({ extPath: CEP.extPath });
    await L.init();
    S.view = L.settings.lastView || { kind: 'all' };
    bindUI();
    applyPrefs();
    applyTheme();
    CEP.onThemeChange(() => applyTheme());
    L.on('scan-start', () => { $('#btnRefresh').classList.add('spin'); status(); });
    L.on('scan', () => { $('#btnRefresh').classList.remove('spin'); onScan(); });
    L.on('thumb', a => { refreshCard(a.key); onThumbForHover(a); });
    L.on('preview', a => onPreviewReady(a));
    L.on('progress', throttle(status, 300));
    L.on('ffmpeg', () => status());
    L.on('update', () => status());
    L.on('ai', () => { status(); renderAiButton(); });
    L.on('ai-progress', throttle(status, 400));
    L.on('idle', debounce(() => { if (L.aiShouldAutoIndex()) L.aiIndex({ auto: true }).catch(e => console.warn('[tfrog] AI index:', e.message)); }, 3000));
    L.on('error', e => console.warn('[tfrog]', e));
    window.addEventListener('beforeunload', () => { try { L.flushAll(); } catch (e) { /* ignore */ } });
    loadHost();
    render();
    if (L.settings.roots.length) await L.scanAll();
    if (!L.ff && !L.settings.ffmpegAsked) { L.settings.ffmpegAsked = true; L.saveSettings(); ffmpegDialog(); }
    else autoCheckUpdate();
  }

  function loadHost() {
    if (!CEP.available) return;
    const f = jsStr(CEP.extPath + '/jsx/host.jsx');
    CEP.evalScript('(function(){try{$.evalFile(' + f + ');return "ok";}catch(e){return "ERR " + e.toString() + " (line " + e.line + ")";}})()', res => {
      if (res !== 'ok') { S.hostError = String(res); toast('Panel script failed to load: ' + res, true); }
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
  function hostOpts() {
    const s = L.settings;
    return { projectFolder: s.projectFolder || '', mirror: !!s.mirrorFolders, aboveSelection: !!s.aboveSelection, atPlayhead: !!s.atPlayhead };
  }
  function projFolder(a) {
    const r = L.roots.find(x => x.path === a.root);
    const pre = L.roots.length > 1 && r ? r.name : '';
    return pre && a.folder ? pre + '/' + a.folder : (pre || a.folder);
  }
  function hostAsset(a, blend) {
    return {
      path: a.path, type: a.type, name: a.name, folder: projFolder(a),
      blend: blend || a.cfg.blendMode || '', fit: a.cfg.fit || L.settings.fit || 'none'
    };
  }

  function insert(assets, mode, blend) {
    if (!assets.length) return;
    return runHost('tfLib_insert', { mode: mode || 'insert', opts: hostOpts(), assets: assets.map(a => hostAsset(a, blend)) }, assets);
  }
  async function runHost(fn, payload, assets) {
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    const r = await jsx(fn, payload);
    if (!r || !r.ok) { toast('Error: ' + ((r && r.error) || 'unknown').replace(/^Error:\s*/, ''), true); return; }
    L.addRecent(assets);
    if (S.view.kind === 'recent') renderGrid(true);
    renderTreeCounts();
    if (r.nativeDrop) return; // After Effects imported the drop itself
    const parts = [];
    if (r.added) parts.push(r.added + ' added');
    if (r.replaced) parts.push(plural(r.replaced, 'layer') + ' replaced');
    if (r.imported && !r.added && !r.replaced) parts.push(r.imported + ' imported');
    if (r.applied) parts.push('preset applied to ' + plural(r.applied, 'layer'));
    const msgs = (r.msgs || []).map(m => String(m).replace(/Error:\s*/g, ''));
    const bad = !parts.length && msgs.length;
    toast((parts.join(' · ') || (bad ? '' : 'Done')) + (msgs.length ? (parts.length ? ' — ' : '') + msgs.join(' | ') : ''), bad);
  }

  /* ================= UI bindings ================= */
  function bindUI() {
    const q = $('#q');
    const doSearch = debounce(() => {
      $('.search').classList.toggle('has', !!q.value);
      if (S.aiMode) return; // AI search runs on Enter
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
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && S.aiMode) { e.preventDefault(); runAiSearch(q.value.trim()); } });

    $$('#chips button').forEach(b => b.addEventListener('click', () => {
      S.type = b.dataset.t;
      $$('#chips button').forEach(x => x.classList.toggle('on', x === b));
      renderGrid();
    }));
    $('#rec').addEventListener('change', e => { L.settings.recursive = e.target.checked; L.saveSettings(); renderGrid(); });

    $('#btnSide').addEventListener('click', () => { L.settings.sidebarOpen = !L.settings.sidebarOpen; L.saveSettings(); applyPrefs(); });
    $('#btnRefresh').addEventListener('click', () => rescan());
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnAdd').addEventListener('click', e => { e.stopPropagation(); showMenu(e.currentTarget, addMenuItems()); });
    $('#stRight').addEventListener('click', () => { if (L.update) openUpdate(L.update); else if (!L.ff) ffmpegDialog(); });

    const rz = $('#resizer');
    rz.addEventListener('mousedown', e => {
      e.preventDefault();
      const x0 = e.clientX, w0 = $('#side').offsetWidth;
      rz.classList.add('drag');
      const mv = ev => { const w = Math.max(110, Math.min(window.innerWidth - 120, w0 + ev.clientX - x0)); document.documentElement.style.setProperty('--sw', w + 'px'); };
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
      const sp = e.target.closest('span[data-rel]');
      if (sp) setView({ kind: 'folder', rootPath: sp.dataset.root, rel: sp.dataset.rel });
    });
    $('#empty').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) runAct(b.dataset.act); });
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
    $('#rec').checked = !!s.recursive;
  }

  /* ---- Look: After Effects' own panel color, highlight and font (or the tfrog look) ---- */
  const THEME_VARS = ['--bg', '--bg2', '--bg3', '--card', '--line', '--line2', '--tx', '--tx2', '--mut', '--ph', '--acc', '--acc2', '--acctx',
    '--chk1', '--chk2', '--menu', '--badge', '--font', '--fs', '--warn'];
  function applyTheme() {
    const st = document.documentElement.style;
    const ae = (L.settings.theme || 'ae') === 'ae';
    document.body.classList.toggle('t-ae', ae);
    THEME_VARS.forEach(v => st.removeProperty(v));
    if (!ae) return;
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

  /* ================= Rendering ================= */
  function onScan() {
    if (S.view.kind === 'folder' && !findNode(S.view.rootPath, S.view.rel)) S.view = { kind: 'all' };
    S.sel.forEach(k => { if (!L.get(k)) S.sel.delete(k); });
    render(true);
  }

  function render(keepScroll) { renderTree(); renderGrid(keepScroll); status(); }

  function setView(v) {
    S.view = v;
    L.settings.lastView = v;
    L.saveSettings();
    S.sel.clear();
    S.anchor = null;
    if (v.kind === 'folder') expandTo(v.rootPath, v.rel);
    render();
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
    L.settings.expanded[ekey(root, '')] = true;
    if (!rel) return;
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) L.settings.expanded[ekey(root, parts.slice(0, i).join('/'))] = true;
  }

  function renderTree() {
    const T = $('#tree');
    const v = S.view;
    let h = '';
    const special = (kind, label, ic, n) =>
      '<div class="tn' + (v.kind === kind ? ' on' : '') + '" data-v="' + kind + '" style="padding-left:8px"><span class="tw"></span><span class="ic">' + ic + '</span><span class="nm">' + label + '</span><span class="ct" data-ct="' + kind + '">' + n + '</span></div>';
    h += special('all', 'All', '◆', L.assets.length);
    h += special('fav', 'Favorites', '★', countKeys(L.settings.favorites));
    h += special('recent', 'Recently used', '↺', countKeys(L.settings.recent));
    h += '<div class="sep"></div>';
    L.roots.forEach(r => {
      if (r.error) {
        h += '<div class="tn root err" data-root="' + esc(r.path) + '" data-rel="" data-broken="1" title="' + esc(r.error) + '" style="padding-left:8px"><span class="tw"></span><span class="ic">!</span><span class="nm">' + esc(r.name) + ' (not reachable)</span></div>';
      } else h += nodeHtml(r.path, r.tree, 0);
    });
    h += '<div class="tn add" data-act="addLib" style="padding-left:8px"><span class="tw"></span><span class="ic">+</span><span class="nm">Add library folder</span></div>';
    T.innerHTML = h;
  }
  function nodeHtml(root, n, depth) {
    const open = isOpen(root, n.rel);
    const on = S.view.kind === 'folder' && S.view.rootPath === root && S.view.rel === n.rel;
    const col = n.cfg && n.cfg.color ? '<span class="dot" style="background:' + esc(n.cfg.color) + '"></span>' : '';
    const tip = [];
    if (n.cfg && n.cfg.blendMode) tip.push('Blend: ' + n.cfg.blendMode);
    if (n.cfg && n.cfg.fit && n.cfg.fit !== 'none') tip.push('Fit: ' + n.cfg.fit);
    let h = '<div class="tn' + (n.rel === '' ? ' root' : '') + (on ? ' on' : '') + '" data-root="' + esc(root) + '" data-rel="' + esc(n.rel) + '" style="padding-left:' + (8 + depth * 12) + 'px"' + (tip.length ? ' title="' + esc(tip.join(' · ')) + '"' : '') + '>' +
      '<span class="tw' + (open ? ' open' : '') + '">' + (n.children.length ? '▶' : '') + '</span>' +
      '<span class="ic">' + (n.rel === '' ? '▣' : '▤') + '</span>' + col +
      '<span class="nm">' + esc(n.name) + '</span><span class="ct">' + n.total + '</span></div>';
    if (open) for (const c of n.children) h += nodeHtml(root, c, depth + 1);
    return h;
  }
  function countKeys(keys) { let n = 0; for (const k of keys) if (L.get(k)) n++; return n; }
  function renderTreeCounts() {
    const f = $('[data-ct="fav"]'), r = $('[data-ct="recent"]');
    if (f) f.textContent = countKeys(L.settings.favorites);
    if (r) r.textContent = countKeys(L.settings.recent);
  }

  function viewAssets() {
    const v = S.view;
    let base;
    if (v.kind === 'fav') base = L.settings.favorites.map(k => L.get(k)).filter(Boolean);
    else if (v.kind === 'recent') base = L.settings.recent.map(k => L.get(k)).filter(Boolean);
    else if (v.kind === 'folder') {
      const rec = L.settings.recursive || !!S.q;
      const pre = v.rel + '/';
      base = L.assets.filter(a => a.root === v.rootPath && (a.folder === v.rel || (rec && (v.rel === '' || a.folder.indexOf(pre) === 0))));
    } else base = L.assets;
    if (S.type !== 'all') base = base.filter(a => S.type === 'other' ? (a.type === 'project' || a.type === 'preset') : a.type === S.type);
    if (S.ai) {
      const inScope = new Set(base.map(a => a.key));
      return S.ai.order.filter(k => inScope.has(k)).map(k => L.get(k)).filter(Boolean);
    }
    if (S.q) {
      const toks = norm(S.q).split(/\s+/).filter(Boolean);
      base = base.filter(a => {
        const h = a._h || (a._h = norm(a.name + ' ' + a.folder + ' ' + a.file + ' ' + a.type));
        return toks.every(t => h.indexOf(t) >= 0);
      });
    }
    return base;
  }

  /* ---- Virtual grid: only the visible rows exist as elements, so 7000+ clips stay smooth ---- */
  function renderGrid(keepScroll) {
    const wrap = $('#gridwrap');
    const st = keepScroll ? wrap.scrollTop : 0;
    S.list = viewAssets();
    S.cards.forEach(c => detachMedia(c));
    S.cards.clear();
    $('#gridIn').textContent = '';
    layoutGrid();
    renderCrumb();
    renderEmpty();
    wrap.scrollTop = st;
    renderRange(true);
    status();
  }
  function layoutGrid() {
    const grid = $('#grid');
    const W = grid.clientWidth || 1;
    G.gap = parseFloat(getComputedStyle(document.body).getPropertyValue('--gap')) || 8;
    const cardW = (W - G.gap * (G.cols - 1)) / G.cols;
    if (!G.nameH) G.nameH = Math.round((parseFloat(getComputedStyle(document.body).fontSize) || 12) * 1.35 + 9);
    G.cardH = Math.round(cardW * 9 / 16 + G.nameH + 2);
    G.rowH = G.cardH + G.gap;
    document.documentElement.style.setProperty('--cols', G.cols);
    const rows = Math.ceil(S.list.length / G.cols);
    grid.style.height = rows ? Math.max(0, rows * G.rowH - G.gap) + 'px' : '0px';
  }
  function renderRange(force) {
    const wrap = $('#gridwrap'), grid = $('#grid'), inn = $('#gridIn');
    const n = S.list.length;
    if (!n) { inn.textContent = ''; S.cards.clear(); G.first = G.last = -1; return; }
    const y0 = wrap.scrollTop - grid.offsetTop, y1 = y0 + wrap.clientHeight;
    const rows = Math.ceil(n / G.cols);
    const first = Math.max(0, Math.floor(y0 / G.rowH) - 2);
    const last = Math.min(rows - 1, Math.ceil(y1 / G.rowH) + 2);
    if (!force && first === G.first && last === G.last) return;
    G.first = first; G.last = last;
    const keep = new Map(), fresh = [];
    const frag = document.createDocumentFragment();
    for (let i = first * G.cols, to = Math.min(n, (last + 1) * G.cols); i < to; i++) {
      const a = S.list[i];
      let c = S.cards.get(a.key);
      if (!c) { c = buildCard(a); fresh.push([c, a]); }
      keep.set(a.key, c);
      frag.appendChild(c);
    }
    S.cards.forEach((c, k) => { if (!keep.has(k)) detachMedia(c); });
    inn.textContent = '';
    inn.style.transform = 'translateY(' + (first * G.rowH) + 'px)';
    inn.appendChild(frag);
    S.cards = keep;
    for (const [c, a] of fresh) {
      paintCard(c, a);
      if (L.thumbState(a) === 'pending') L.prioritize(a);
    }
    // the real card height may differ a bit from the estimate (font): measure once, then lay out again
    const c0 = inn.firstElementChild;
    if (c0 && Math.abs(c0.offsetHeight - G.cardH) > 0.5) {
      G.nameH += c0.offsetHeight - G.cardH;
      layoutGrid();
      G.first = -1;
      renderRange(true);
    }
  }
  function setCols(n) {
    n = Math.max(1, Math.min(12, n));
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
  function ensureVisible(i) {
    const wrap = $('#gridwrap');
    const y = $('#grid').offsetTop + Math.floor(i / G.cols) * G.rowH;
    if (y < wrap.scrollTop) wrap.scrollTop = y - 4;
    else if (y + G.cardH > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = y + G.cardH - wrap.clientHeight + 4;
    renderRange(false);
  }

  function typeLabel(a) { return a.type === 'sequence' ? 'SEQ' : a.ext.toUpperCase(); }
  function phLabel(a) {
    return { audio: '♪ AUDIO', project: 'AEP', preset: 'FFX', sequence: 'SEQ' }[a.type] || a.ext.toUpperCase();
  }
  function buildCard(a) {
    const c = document.createElement('div');
    c.className = 'card t-' + a.type + (S.sel.has(a.key) ? ' sel' : '');
    c.dataset.k = a.key;
    c.draggable = false;
    c.innerHTML = '<div class="th"><div class="ph">' + esc(phLabel(a)) + '</div><img alt="" draggable="false">' +
      '<span class="b b-type">' + esc(typeLabel(a)) + '</span><span class="b b-dur"></span>' +
      '<span class="b b-alpha">α</span><span class="b b-fav">★</span></div>' +
      '<div class="nm">' + esc(a.name) + '</div>';
    c._img = c.querySelector('img');
    c._img.onerror = () => { c.classList.remove('has'); c.classList.add('noth'); };
    c.addEventListener('mouseenter', () => hoverIn(c));
    c.addEventListener('mouseleave', () => hoverOut(c));
    return c;
  }
  function paintCard(c, a) {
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
    else if ((a.type === 'video' || a.type === 'audio') && m.dur) d = fmtDur(m.dur);
    else if (a.type === 'image' && m.w) d = m.w + '×' + m.h;
    c.querySelector('.b-dur').textContent = d;
    c.classList.toggle('alpha', !!m.alpha);
    c.classList.toggle('fav', L.isFav(a));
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
    const t = [a.name, (a.folder || '/') + ' · ' + (a.type === 'sequence' ? a.seq.count + ' frames (' + a.file + ' …)' : a.file)];
    const tech = [];
    if (m.w) tech.push(m.w + '×' + m.h);
    if (m.fps && a.type === 'video') tech.push(m.fps + ' fps');
    if (m.dur && a.type !== 'image' && a.type !== 'sequence') tech.push(fmtDur(m.dur));
    if (m.codec) tech.push(m.codec + (m.alpha ? ' + alpha' : ''));
    if (a.type !== 'sequence') tech.push(fmtSize(a.size));
    if (tech.length) t.push(tech.join(' · '));
    const cfg = [];
    if (a.cfg.blendMode) cfg.push('Blend: ' + a.cfg.blendMode);
    if (a.cfg.fit && a.cfg.fit !== 'none') cfg.push('Fit: ' + a.cfg.fit);
    if (cfg.length) t.push(cfg.join(' · '));
    t.push(a.type === 'preset' ? 'Double-click or drag into AE: apply to the selected layers' : 'Double-click or drag into AE: add to the active comp');
    return t.join('\n');
  }

  function renderCrumb() {
    const v = S.view, el = $('#crumb');
    if (S.ai) {
      el.innerHTML = '<b>✦ AI: “' + esc(S.ai.q) + '”</b> · ' + plural(S.list.length, 'match', 'es') + ' <span data-act="clearAi">✕ clear</span>';
      return;
    }
    if (v.kind === 'all') { el.innerHTML = '<b>All assets</b>'; return; }
    if (v.kind === 'fav') { el.innerHTML = '<b>Favorites</b>'; return; }
    if (v.kind === 'recent') { el.innerHTML = '<b>Recently used</b>'; return; }
    const r = L.roots.find(x => x.path === v.rootPath);
    const parts = v.rel ? v.rel.split('/') : [];
    let h = '', acc = '';
    const segs = [{ name: r ? r.name : '?', rel: '' }].concat(parts.map(p => { acc = acc ? acc + '/' + p : p; return { name: p, rel: acc }; }));
    segs.forEach((s, i) => {
      if (i) h += ' › ';
      h += i === segs.length - 1 ? '<b>' + esc(s.name) + '</b>' : '<span data-root="' + esc(v.rootPath) + '" data-rel="' + esc(s.rel) + '">' + esc(s.name) + '</span>';
    });
    el.innerHTML = h;
  }

  function renderEmpty() {
    const el = $('#empty');
    let h = '';
    if (!L.settings.roots.length) {
      h = '<b>No library yet.</b><br>Pick a folder with your overlays, images, green screens …<br>Its subfolders become categories.<br><button class="btn pri" data-act="addLib">Choose library folder</button>';
    } else if (L.scanning && !L.assets.length) {
      h = 'Scanning …';
    } else if (!S.list.length) {
      if (S.q) h = 'Nothing found for <b>“' + esc(S.q) + '”</b>.';
      else if (S.view.kind === 'fav') h = 'No favorites yet.<br>Right-click an asset → <b>Add to favorites</b> (or press F).';
      else if (S.view.kind === 'recent') h = 'Nothing used yet.';
      else if (S.view.kind === 'folder') h = 'This folder is empty.<br>Drop files from Explorer here<br><button class="btn" data-act="addFiles">Add files …</button> <button class="btn" data-act="openFolder">Open folder</button>';
      else h = 'No assets found.';
    }
    el.innerHTML = h;
    el.classList.toggle('on', !!h);
  }

  const throttle = (fn, ms) => { let t = null; return function () { if (t) return; t = setTimeout(() => { t = null; fn(); }, ms); }; };
  const debounce = (fn, ms) => { let t = null; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; };

  function status() {
    if (!L) return;
    let l;
    if (L.scanning) l = 'Scanning …';
    else {
      l = plural(S.list.length, 'asset');
      if (S.sel.size) l += ' · ' + S.sel.size + ' selected';
    }
    $('#stLeft').textContent = l;
    const p = L.progress();
    const right = $('#stRight');
    let r = '';
    if (p.thumbsLeft) r = 'Thumbnails · ' + p.thumbsLeft;
    else if (p.previewsLeft) r = 'Previews · ' + p.previewsLeft;
    else if (L.aiState === 'loading') r = 'AI: loading model …';
    else if (L.aiLeft) r = 'AI index · ' + L.aiLeft;
    right.classList.remove('warn', 'upd');
    if (L.update) {
      right.textContent = '⬆ Update ' + L.update.version + (r ? '  ·  ' + r : '');
      right.classList.add('upd');
      right.title = 'Click to install version ' + L.update.version;
    } else if (!L.ff) {
      right.textContent = '⚠ No ffmpeg – click to install  ·  v' + L.version;
      right.classList.add('warn');
      right.title = 'ffmpeg makes the thumbnails and hover previews – click to download it';
    } else {
      right.textContent = (r ? r + '  ·  ' : '') + 'v' + L.version;
      right.title = 'ffmpeg ' + L.ff.version + ' · ' + L.ff.path;
    }
  }

  /* ================= Selection / interaction ================= */
  const cardOf = e => e.target.closest && e.target.closest('.card');
  function selected() { return S.list.filter(a => S.sel.has(a.key)); }
  function paintSel() { S.cards.forEach((c, k) => c.classList.toggle('sel', S.sel.has(k))); }

  function onGridClick(e) {
    const c = cardOf(e);
    if (!c) return;
    const k = c.dataset.k;
    if (e.shiftKey && S.anchor) {
      const i0 = S.list.findIndex(a => a.key === S.anchor), i1 = S.list.findIndex(a => a.key === k);
      if (!(e.ctrlKey || e.metaKey)) S.sel.clear();
      if (i0 >= 0 && i1 >= 0) for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) S.sel.add(S.list[i].key);
    } else if (e.ctrlKey || e.metaKey) {
      if (S.sel.has(k)) S.sel.delete(k); else S.sel.add(k);
      S.anchor = k;
    } else {
      S.sel.clear(); S.sel.add(k); S.anchor = k;
    }
    paintSel();
    status();
  }
  function onGridDbl(e) {
    const c = cardOf(e);
    if (!c) return;
    const a = L.get(c.dataset.k);
    if (!a) return;
    const list = S.sel.has(a.key) && S.sel.size > 1 ? selected() : [a];
    insert(list, a.type === 'project' ? 'import' : 'insert');
  }

  function hoverIn(c) {
    const a = L.get(c.dataset.k);
    if (!a || (S.pd && S.pd.active)) return;
    S.hover = a.key;
    if (!c.title) c.title = tooltip(a);
    if (a.type === 'audio') { if (L.settings.audioHover) playAudio(c, a); return; }
    if (a.type !== 'video' && a.type !== 'sequence') return;
    if (L.settings.hoverMode !== 'video') {
      const st = L.stripFor(a);
      if (st) { attachStrip(c, st); return; }
      const e = L.entry(a);
      if (L.ff && (!e || e.strip === undefined)) { L.prioritize(a); return; } // strip comes with the thumbnail
    }
    const p = L.previewFor(a);
    if (p) attachVideo(c, p);
    else if (L.canPreview(a)) { c.classList.add('loading'); L.requestPreview(a); }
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
    scrubTo(c, c._fx);
  }
  function hoverOut(c) {
    if (S.hover === c.dataset.k) S.hover = null;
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
     (like a double-click). Let go on a folder on the left = move the files there. Esc cancels. */
  function onPointerDown(e) {
    if (e.button !== 0) return;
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
    const inside = isInside(e.clientX, e.clientY);
    const g = S.ghost;
    if (g) {
      g.style.display = inside ? 'block' : 'none';
      g.style.transform = 'translate(' + (e.clientX + 14) + 'px,' + (e.clientY + 10) + 'px)';
    }
    const el = inside ? document.elementFromPoint(e.clientX, e.clientY) : null;
    hiTree(el && el.closest ? el.closest('.tn[data-rel]:not([data-broken])') : null);
    document.body.classList.toggle('drag-out', !inside);
  }
  function isInside(x, y) { return x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight; }
  function beginDrag(d) {
    const k = d.card.dataset.k;
    if (!S.sel.has(k)) { S.sel.clear(); S.sel.add(k); S.anchor = k; paintSel(); status(); }
    const list = selected();
    if (!list.length) { S.pd = null; return; }
    d.active = true;
    d.list = list;
    try { $('#grid').setPointerCapture(d.id); } catch (e) { /* ignore */ } // the grid stays while the virtual grid swaps cards
    detachMedia(d.card);
    closeMenu();
    document.body.classList.add('dragging');
    const g = document.createElement('div');
    g.id = 'ghost';
    const img = d.card.querySelector('.th img');
    g.innerHTML = (img && img.src && d.card.classList.contains('has') ? '<img src="' + esc(img.src) + '" alt="">' : '<div class="gph">' + esc(phLabel(list[0])) + '</div>') +
      '<span>' + esc(list.length > 1 ? list.length + ' assets' : list[0].name) + '</span>';
    document.body.appendChild(g);
    S.ghost = g;
    S.dragSince = CEP.available ? jsx('tfLib_maxId') : null;
  }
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
    try { d.card.releasePointerCapture(d.id); } catch (x) { /* ignore */ }
    const tn = hiEl;
    endDragVisuals();
    // the click that follows the mouse-up must not change the selection
    S.swallowClick = true;
    setTimeout(() => { S.swallowClick = false; }, 60);
    const x = e && typeof e.clientX === 'number' ? e.clientX : d.lx, y = e && typeof e.clientY === 'number' ? e.clientY : d.ly;
    const pending = S.dragSince;
    S.dragSince = null;
    if (isInside(x, y)) {
      if (tn) moveAssets(d.list, nodeDir(tn));
      return;
    }
    if (!CEP.available) { toast('Only works inside After Effects.', true); return; }
    const list = d.list;
    (pending || Promise.resolve(null)).then(r => {
      const payload = { sinceId: r && r.ok && typeof r.maxId === 'number' ? r.maxId : null, cleanup: !!L.settings.dropCleanup, opts: hostOpts(), assets: list.map(a => hostAsset(a)) };
      runHost('tfLib_dropped', payload, list);
    });
  }
  function cancelDrag() {
    const d = S.pd;
    S.pd = null;
    if (d && d.active) { try { d.card.releasePointerCapture(d.id); } catch (e) { /* ignore */ } endDragVisuals(); S.dragSince = null; }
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
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (tn) { hiTree(tn); hideDZ(); } else { hiTree(null); showDZ(currentLabel()); }
  }
  async function onDocDrop(e) {
    const tn = treeNodeOf(e);
    hideDZ(); hiTree(null);
    if (!hasFiles(e)) return;
    e.preventDefault();
    const dir = tn ? nodeDir(tn) : currentDir();
    if (!dir) { toast('Pick a folder on the left first.', true); return; }
    await importDropped(e.dataTransfer, dir);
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
  async function moveAssets(list, dir) {
    try {
      const n = await L.moveInto(list, dir);
      toast(n ? plural(n, 'asset') + ' moved' : 'Nothing moved');
      if (n) await L.scanAll();
    } catch (err) { toast('Move failed: ' + err.message, true); }
  }

  /* ================= Folder tree ================= */
  function onTreeClick(e) {
    const tn = e.target.closest('.tn');
    if (!tn) return;
    if (tn.dataset.act) { runAct(tn.dataset.act); return; }
    if (tn.dataset.v) { setView({ kind: tn.dataset.v }); return; }
    if (tn.dataset.broken) { openSettings(); return; }
    if (e.target.closest('.tw') && e.target.textContent) { toggleExpand(tn.dataset.root, tn.dataset.rel); return; }
    setView({ kind: 'folder', rootPath: tn.dataset.root, rel: tn.dataset.rel });
  }
  function onTreeContext(e) {
    const tn = e.target.closest('.tn[data-rel]');
    if (!tn) return;
    e.preventDefault();
    const root = tn.dataset.root, rel = tn.dataset.rel;
    if (tn.dataset.broken) {
      showMenu(e, [{ label: 'Remove library', act: () => removeLibrary(root) }]);
      return;
    }
    const dir = nodeDir(tn);
    const items = [
      { label: 'Open in Explorer', act: () => L.openFolder(dir) },
      { label: 'New subfolder …', act: () => newFolder(dir) },
      { label: 'Add files …', act: () => addFiles(dir) },
      { sep: true },
      { label: 'Folder settings …', hint: 'blend / fit', act: () => folderSettings(root, rel) }
    ];
    if (rel === '') items.push({ sep: true }, { label: 'Remove library', hint: 'list only', act: () => removeLibrary(root) });
    showMenu(e, items);
  }

  /* ================= Grid context menu ================= */
  function onGridContext(e) {
    const c = cardOf(e);
    e.preventDefault();
    if (!c) {
      const dir = currentDir();
      showMenu(e, [
        { label: 'Add files …', act: () => addFiles(dir), dis: !dir },
        { label: 'New folder …', act: () => newFolder(dir), dis: !dir },
        { label: 'Open folder in Explorer', act: () => L.openFolder(dir), dis: !dir },
        { sep: true },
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
      items.push({ head: 'Add with blend mode' });
      [['screen', 'Screen'], ['add', 'Add'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft_light', 'Soft Light'], ['normal', 'Normal']]
        .forEach(b => items.push({ label: b[1], sub: true, act: () => insert(list, 'insert', b[0]) }));
      items.push({ sep: true });
      items.push({ label: 'Replace selected layers', act: () => insert(media.slice(0, 1), 'replace'), dis: media.length !== 1 });
      items.push({ label: 'Import to project only', act: () => insert(list, 'import') });
    }
    const allFav = list.every(x => L.isFav(x));
    items.push({ sep: true });
    items.push({ label: allFav ? 'Remove from favorites' : 'Add to favorites', hint: 'F', act: () => toggleFav(list) });
    items.push({ label: 'Show in Explorer', act: () => L.reveal(a.path), dis: n !== 1 });
    items.push({ label: 'Copy path', act: () => { copyText(list.map(x => x.path).join('\n')); toast('Path copied'); } });
    if (list.some(x => L.thumbable(x))) items.push({ label: 'Rebuild preview', act: () => { list.forEach(x => L.regenerate(x)); list.forEach(x => refreshCard(x.key)); } });
    showMenu(e, items);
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
    else if (act === 'addFiles') addFiles(dir);
    else if (act === 'openFolder' && dir) L.openFolder(dir);
  }

  /* ================= Menu ================= */
  function showMenu(at, items) {
    const m = $('#menu');
    m.innerHTML = '';
    items.forEach(it => {
      const d = document.createElement('div');
      if (it.sep) d.className = 'ms';
      else if (it.head) { d.className = 'mh'; d.textContent = it.head; }
      else {
        d.className = 'mi' + (it.dis ? ' dis' : '') + (it.sub ? ' sub' : '');
        d.innerHTML = '<span>' + esc(it.label) + '</span>' + (it.hint ? '<span class="k">' + esc(it.hint) + '</span>' : '');
        d.addEventListener('click', () => { closeMenu(); it.act(); });
      }
      m.appendChild(d);
    });
    m.classList.add('on');
    let x, y;
    if (at && at.getBoundingClientRect) { const r = at.getBoundingClientRect(); x = r.right - m.offsetWidth; y = r.bottom + 4; }
    else { x = at.clientX; y = at.clientY; }
    x = Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 4));
    y = Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 4));
    m.style.left = x + 'px';
    m.style.top = y + 'px';
  }
  function closeMenu() { $('#menu').classList.remove('on'); }
  const menuOpen = () => $('#menu').classList.contains('on');

  /* ================= Dialogs ================= */
  let modalResolve = null;
  function openModal(title, body, buttons, onOpen) {
    return new Promise(resolve => {
      const md = $('#modal');
      md.innerHTML = '<div class="dlg"><h2>' + title + '</h2><div class="dbody">' + body + '</div><div class="ft"></div></div>';
      const ft = $('.ft', md);
      (buttons || [{ label: 'Close', value: true, pri: true }]).forEach(b => {
        const btn = document.createElement('button');
        btn.className = 'btn' + (b.pri ? ' pri' : '');
        btn.textContent = b.label;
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
  function pickFiles(title) {
    const r = CEP.openDialog(true, false, title);
    if (r === null) return askText(title, 'Path').then(p => p ? [p] : []);
    return Promise.resolve(r);
  }

  async function addLibrary() {
    const p = await pickFolder('Choose library folder');
    if (!p) return;
    if (!L.addRoot(p)) { toast('Already in the list.'); return; }
    setView({ kind: 'folder', rootPath: p, rel: '' });
    await L.scanAll();
  }
  async function removeLibrary(root) {
    const ok = await openModal('Remove library?',
      '<p class="hint">“' + esc(root) + '” is only removed from the list. No files are touched.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Remove', pri: true, value: true }]);
    if (!ok) return;
    L.removeRoot(root);
    if (S.view.rootPath === root) S.view = { kind: 'all' };
    await L.scanAll();
    render();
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
    const inhB = 'inherited' + (pc.blendMode ? ' (' + lbl(Core.BLEND_MODES, pc.blendMode) + ')' : ' (Normal)');
    const inhF = 'inherited' + (pc.fit ? ' (' + lbl(Core.FIT_MODES, pc.fit) + ')' : ' (default)');
    const seqV = own.sequences === true ? 'on' : own.sequences === false ? 'off' : '';
    const body =
      '<div class="fr"><label>Blend mode</label><select id="fBlend">' + opt(Core.BLEND_MODES, own.blendMode || '', inhB) + '</select></div>' +
      '<div class="fr"><label>Scale</label><select id="fFit">' + opt(Core.FIT_MODES, own.fit || '', inhF) + '</select></div>' +
      '<div class="fr"><label>Color</label><input type="checkbox" id="fColOn"' + (own.color ? ' checked' : '') + '><input type="color" id="fCol" value="' + esc(own.color || '#c4f240') + '" style="flex:0 0 46px;padding:1px 3px;height:24px"></div>' +
      '<div class="fr"><label>Image sequences</label><select id="fSeq">' + opt([['on', 'always detect'], ['off', 'never (single images)']], seqV, 'automatic') + '</select></div>' +
      '<p class="hint">Applies to this folder and all subfolders, on double-click and after drag &amp; drop. Saved as <span class="mono">' + Core.CONFIG_FILE + '</span> in the folder.</p>';
    const res = await openModal('Folder settings · <em>' + esc(node.name) + '</em>', body,
      [{ label: 'Cancel', value: null }, {
        label: 'Save', pri: true, value: md => {
          const s = $('#fSeq', md).value;
          return Object.assign({}, own, {
            blendMode: $('#fBlend', md).value, fit: $('#fFit', md).value,
            color: $('#fColOn', md).checked ? $('#fCol', md).value : '',
            sequences: s === 'on' ? true : s === 'off' ? false : ''
          });
        }
      }]);
    if (!res) return;
    try { L.writeFolderConfig(dir, res); await L.scanAll(); toast('Folder settings saved'); }
    catch (e) { toast('Saving failed: ' + e.message, true); }
  }

  async function openSettings() {
    const s = L.settings;
    const rootsBefore = s.roots.slice();
    const ffState = () => L.ff
      ? '<span class="hint ok">✓ ffmpeg ' + esc(L.ff.version) + (L.vp9 ? '' : ' (no VP9 – previews as MP4)') + '</span><br><span class="hint mono">' + esc(L.ff.path) + '</span>'
      : '<span class="hint bad">✗ ffmpeg not found. Without ffmpeg there are only previews for PNG/JPG/SVG and no hover videos.</span>';
    const rootsHtml = () => s.roots.length
      ? s.roots.map((r, i) => '<div class="rootrow"><span title="' + esc(r) + '">' + esc(r) + '</span><button class="btn x" data-rm="' + i + '" title="Remove from list">×</button></div>').join('')
      : '<p class="hint">No folder yet.</p>';
    const body =
      '<h3>Look</h3>' +
      '<div class="fr"><label>Theme</label><select id="sTheme">' + opt([['ae', 'After Effects (colors & font from AE)'], ['tfrog', 'tfrog (dark + lime)']], s.theme || 'ae') + '</select></div>' +
      '<h3>Library folders</h3><div id="sRoots">' + rootsHtml() + '</div>' +
      '<div class="row"><button class="btn sm" id="sAddRoot">+ Add folder</button></div>' +
      '<h3>Thumbnails &amp; previews</h3>' +
      '<div class="fr"><label>Thumbnail size</label><select id="sRes">' + opt([['small', 'Small – fastest (192 px)'], ['medium', 'Medium (320 px)'], ['large', 'Large (480 px)']], s.thumbRes || 'medium') + '</select></div>' +
      '<div class="fr"><label>Hover</label><select id="sHover">' + opt([['scrub', 'Scrub through frames (fast)'], ['video', 'Play a preview video']], s.hoverMode || 'scrub') + '</select></div>' +
      '<div class="fr"><label>Thumbnail folder</label><input id="sCachePath" type="text" placeholder="inside each library (hidden .tfrog_library)" value="' + esc(s.cachePath || '') + '"><button class="btn sm" id="sCachePick">…</button></div>' +
      '<p class="hint">Thumbnails, frame strips, hover videos and the AI index go here. Empty = a hidden folder inside each library.</p>' +
      '<div class="fr"><label>Parallel jobs</label><input id="sConc" type="number" min="1" max="8" value="' + (s.concurrency || 3) + '" style="flex:0 0 60px"></div>' +
      '<h3>ffmpeg</h3>' +
      '<div class="fr"><label>ffmpeg path</label><input id="sFf" type="text" placeholder="find automatically" value="' + esc(s.ffmpeg || '') + '"><button class="btn sm" id="sFfPick">…</button><button class="btn sm" id="sFfTest">Check</button></div>' +
      '<div id="sFfState">' + ffState() + '</div>' +
      (Core.IS_WIN ? '<div class="row"><button class="btn sm" id="sFfDl">Download ffmpeg …</button></div>' : '') +
      '<label class="chk"><input type="checkbox" id="sBg"' + (s.bgPreviews ? ' checked' : '') + '> Build preview videos in the background (hover mode “video”)</label>' +
      '<label class="chk"><input type="checkbox" id="sWatch"' + (s.watch ? ' checked' : '') + '> Watch folders (pick up new files automatically)</label>' +
      '<label class="chk"><input type="checkbox" id="sAudio"' + (s.audioHover ? ' checked' : '') + '> Play audio on hover</label>' +
      '<h3>Adding to After Effects</h3>' +
      '<div class="fr"><label>Project folder</label><input id="sPf" type="text" value="' + esc(s.projectFolder || '') + '" placeholder="(empty = project root)"></div>' +
      '<label class="chk"><input type="checkbox" id="sMirror"' + (s.mirrorFolders ? ' checked' : '') + '> Rebuild the library subfolders in the project</label>' +
      '<label class="chk"><input type="checkbox" id="sAbove"' + (s.aboveSelection ? ' checked' : '') + '> Add above the selected layer</label>' +
      '<label class="chk"><input type="checkbox" id="sPlay"' + (s.atPlayhead ? ' checked' : '') + '> Start at the playhead</label>' +
      '<div class="fr"><label>Scale</label><select id="sFit">' + opt(Core.FIT_MODES, s.fit || 'none') + '</select></div>' +
      '<label class="chk"><input type="checkbox" id="sDrop"' + (s.dropCleanup ? ' checked' : '') + '> Tidy up imports (project folder, duplicates, blend/fit)</label>' +
      '<h3>AI search (SigLIP 2)</h3>' +
      '<div id="sAiState">' + aiStateHtml() + '</div>' +
      '<label class="chk"><input type="checkbox" id="sAiAuto"' + (s.aiAutoIndex ? ' checked' : '') + '> Index new clips automatically (after their thumbnails)</label>' +
      '<div class="fr"><label>Python</label><input id="sAiPy" type="text" placeholder="automatic (AMVerge Scene Scout)" value="' + esc(s.aiPython || '') + '"><button class="btn sm" id="sAiPyPick">…</button></div>' +
      '<div class="fr"><label>Model cache</label><input id="sAiHf" type="text" placeholder="automatic (HF_HOME)" value="' + esc(s.aiHfHome || '') + '"></div>' +
      '<div class="fr"><label>Unload after</label><input id="sAiIdle" type="number" min="0" max="600" value="' + (s.aiIdleMinutes == null ? 15 : s.aiIdleMinutes) + '" style="flex:0 0 60px"><span class="hint">min idle (0 = keep loaded)</span></div>' +
      '<label class="chk"><input type="checkbox" id="sAiDl"' + (s.aiAllowDownload ? ' checked' : '') + '> Allow downloading the model if it\'s missing (≈ 4.5 GB)</label>' +
      '<div class="row"><button class="btn sm" id="sAiLoad">Load model</button><button class="btn sm" id="sAiIndex">Build AI index</button><button class="btn sm" id="sAiStop">Unload</button></div>' +
      '<h3>Updates</h3>' +
      '<p class="hint">Installed: <b>v' + esc(L.version) + '</b> · from <span class="mono">github.com/' + esc(L.updateRepo) + '</span></p>' +
      '<label class="chk"><input type="checkbox" id="sAutoUpd"' + (s.autoUpdate ? ' checked' : '') + '> Check for updates when the panel opens</label>' +
      '<div class="row"><button class="btn sm" id="sUpd">Check for updates</button></div><div id="sUpdState"></div>' +
      '<h3>Maintenance</h3>' +
      '<div class="row"><button class="btn sm" id="sClear">Clear cache</button><button class="btn sm" id="sCache">Open cache folder</button><button class="btn sm" id="sReload">Reload panel</button><button class="btn sm" id="sCfg">Settings folder</button></div>' +
      '<p class="hint">Thumbnails, frame strips and the AI index live ' + (s.cachePath ? 'in <span class="mono">' + esc(s.cachePath) + '</span>' : 'in a hidden <span class="mono">' + Core.CACHE_DIR + '</span> folder inside each library') + ' and are rebuilt automatically when missing.</p>';

    await openModal('Settings', body, [{ label: 'Done', pri: true, value: true }], md => {
      const bindChk = (id, key, after) => $(id, md).addEventListener('change', e => { s[key] = e.target.checked; L.saveSettings(); if (after) after(); });
      bindChk('#sBg', 'bgPreviews', () => { if (s.bgPreviews) L.queueAll(); });
      bindChk('#sWatch', 'watch', () => L.setupWatchers());
      bindChk('#sAudio', 'audioHover');
      bindChk('#sMirror', 'mirrorFolders');
      bindChk('#sAbove', 'aboveSelection');
      bindChk('#sPlay', 'atPlayhead');
      bindChk('#sDrop', 'dropCleanup');
      bindChk('#sAutoUpd', 'autoUpdate');
      $('#sConc', md).addEventListener('change', e => { s.concurrency = Math.max(1, Math.min(8, +e.target.value || 3)); L.saveSettings(); });
      $('#sRes', md).addEventListener('change', e => { s.thumbRes = e.target.value; L.saveSettings(); L.queueAll(); toast('Thumbnails are rebuilt in the background'); });
      $('#sHover', md).addEventListener('change', e => { s.hoverMode = e.target.value; L.saveSettings(); L.queueAll(); });
      const setCache = async p => {
        p = String(p || '').trim();
        if (p === (s.cachePath || '')) return;
        closeModal(true);
        toast(p ? 'Thumbnails now go to ' + p : 'Thumbnails now go into each library');
        await L.setCachePath(p);
      };
      $('#sCachePath', md).addEventListener('change', e => setCache(e.target.value));
      $('#sCachePick', md).addEventListener('click', async () => { const p = await pickFolderInline('Choose a thumbnail folder'); if (p) setCache(p); });
      const aiRefresh = () => { const el = $('#sAiState', md); if (el) el.innerHTML = aiStateHtml(); };
      const offAi = () => aiRefresh();
      L.on('ai', offAi);
      bindChk('#sAiAuto', 'aiAutoIndex', () => { if (s.aiAutoIndex && L.aiEnv()) L.aiIndex().catch(() => {}); });
      bindChk('#sAiDl', 'aiAllowDownload');
      $('#sAiPy', md).addEventListener('change', e => { s.aiPython = e.target.value.trim(); L.saveSettings(); L.aiStop(); aiRefresh(); });
      $('#sAiPyPick', md).addEventListener('click', () => { const r = CEP.openDialog(false, false, 'Choose python.exe'); if (r && r[0]) { $('#sAiPy', md).value = r[0]; s.aiPython = r[0]; L.saveSettings(); L.aiStop(); aiRefresh(); } });
      $('#sAiHf', md).addEventListener('change', e => { s.aiHfHome = e.target.value.trim(); L.saveSettings(); L.aiStop(); aiRefresh(); });
      $('#sAiIdle', md).addEventListener('change', e => { s.aiIdleMinutes = Math.max(0, parseInt(e.target.value, 10) || 0); L.saveSettings(); });
      $('#sAiLoad', md).addEventListener('click', () => L.aiStart().catch(() => {}).then(aiRefresh));
      $('#sAiIndex', md).addEventListener('click', () => { L.aiIndex().catch(e => toast('AI index: ' + e.message, true)); setTimeout(aiRefresh, 300); });
      $('#sAiStop', md).addEventListener('click', () => { L.aiStop(); aiRefresh(); });
      md._cleanup = () => L.removeListener('ai', offAi);
      $('#sPf', md).addEventListener('change', e => { s.projectFolder = e.target.value.trim(); L.saveSettings(); });
      $('#sFit', md).addEventListener('change', e => { s.fit = e.target.value; L.saveSettings(); });
      $('#sTheme', md).addEventListener('change', e => { s.theme = e.target.value; L.saveSettings(); applyTheme(); });
      const refreshRoots = () => { $('#sRoots', md).innerHTML = rootsHtml(); };
      $('#sRoots', md).addEventListener('click', e => {
        const b = e.target.closest('[data-rm]');
        if (!b) return;
        L.removeRoot(s.roots[+b.dataset.rm]);
        refreshRoots();
      });
      $('#sAddRoot', md).addEventListener('click', async () => {
        const p = await pickFolderInline('Choose library folder');
        if (p && L.addRoot(p)) refreshRoots();
      });
      const testFf = async () => {
        s.ffmpeg = $('#sFf', md).value.trim();
        L.saveSettings();
        $('#sFfState', md).innerHTML = '<span class="hint">Searching …</span>';
        await L.detectFfmpeg();
        $('#sFfState', md).innerHTML = ffState();
        if (L.ff) L.queueAll();
        status();
      };
      $('#sFfTest', md).addEventListener('click', testFf);
      $('#sFfPick', md).addEventListener('click', () => {
        const r = CEP.openDialog(false, false, 'Choose ffmpeg.exe');
        if (r && r[0]) { $('#sFf', md).value = r[0]; testFf(); }
      });
      $('#sUpd', md).addEventListener('click', async () => {
        const st = $('#sUpdState', md);
        st.innerHTML = '<span class="hint">Checking …</span>';
        try {
          const r = await L.checkUpdate();
          if (r.newer) { closeModal(true); openUpdate(r); }
          else st.innerHTML = '<span class="hint ok">✓ Up to date (newest on GitHub: v' + esc(r.version) + ')</span>';
        } catch (e) { st.innerHTML = '<span class="hint bad">Couldn\'t check: ' + esc(e.message) + '</span>'; }
        status();
      });
      if ($('#sFfDl', md)) $('#sFfDl', md).addEventListener('click', () => { closeModal(true); ffmpegDialog(); });
      $('#sCache', md).addEventListener('click', () => {
        const v = S.view;
        const root = (v.kind === 'folder' && v.rootPath) || (L.roots.find(r => !r.error) || {}).path;
        if (!root) { toast('Add a library folder first.', true); return; }
        L.openFolder(L.cacheFor(root).dir);
      });
      $('#sClear', md).addEventListener('click', async () => { closeModal(true); toast('Rebuilding the cache …'); await L.clearCache(); });
      $('#sReload', md).addEventListener('click', reloadPanel);
      $('#sCfg', md).addEventListener('click', () => L.openFolder(L.dir));
    });

    if (JSON.stringify(rootsBefore) !== JSON.stringify(s.roots)) {
      if (S.view.kind === 'folder' && s.roots.indexOf(S.view.rootPath) < 0) S.view = { kind: 'all' };
      await L.scanAll();
    }
  }
  // folder picker from inside an open dialog (without closing it)
  function pickFolderInline(title) {
    const r = CEP.openDialog(false, true, title);
    if (r === null) { const p = window.prompt(title + ' – path:'); return Promise.resolve(p || null); }
    return Promise.resolve(r[0] || null);
  }
  function reloadPanel() {
    try { L.flushAll(); } catch (e) { /* ignore */ }
    location.reload();
  }

  /* ================= AI search (SigLIP 2, like AMVerge's Scene Scout) ================= */
  function renderAiButton() {
    const b = $('#qAi');
    if (!b) return;
    b.classList.toggle('on', S.aiMode);
    b.classList.toggle('busy', L.aiState === 'loading');
    b.title = S.aiMode ? 'AI search on – describe a scene and press Enter (click: back to name search)' : 'AI search – describe a scene, e.g. “girl crying in the rain”';
  }
  function setAiMode(on) {
    if (on && !L.settings.aiEnabled) { L.settings.aiEnabled = true; L.saveSettings(); }
    if (on && !L.aiEnv()) { aiSetupDialog(); return; }
    S.aiMode = on;
    const q = $('#q');
    q.placeholder = on ? 'Describe a scene … ↵' : 'Search …';
    document.body.classList.toggle('ai-mode', on);
    if (!on && S.ai) { S.ai = null; S.q = q.value.trim(); renderGrid(); }
    else if (!on) { S.q = q.value.trim(); renderGrid(); }
    else {
      S.q = '';
      renderGrid();
      L.aiStart().catch(() => {}); // load the model while typing
    }
    renderAiButton();
    q.focus();
  }
  function clearAi() {
    S.ai = null;
    $('#q').value = '';
    $('.search').classList.remove('has');
    renderGrid();
  }
  async function runAiSearch(text) {
    if (!text) { clearAi(); return; }
    renderAiButton();
    toast(L.aiState === 'ready' ? 'Searching …' : 'Loading the AI model … (first search takes a moment)');
    try {
      const hits = await L.aiSearch(text, 600);
      S.ai = { q: text, order: hits.map(h => h.a.key), score: new Map(hits.map(h => [h.a.key, h.score])) };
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
      '<p class="hint">Easiest: install the <b>Scene Scout</b> AI pack in AMVerge and use Scene Scout once (it downloads the model). The panel finds it automatically – nothing is downloaded twice.</p>' +
      '<p class="hint">Or point the panel to any Python with <span class="mono">torch</span> + <span class="mono">transformers</span> under ⚙ › AI search.</p>',
      [{ label: 'Settings', value: 'set' }, { label: 'OK', pri: true, value: true }]).then(v => { if (v === 'set') openSettings(); });
  }
  function aiStateHtml() {
    const env = L.aiEnv();
    let h = '';
    if (!env) h += '<p class="hint bad">No AI environment found (AMVerge Scene Scout pack or own Python).</p>';
    else {
      h += '<p class="hint">' + (env.source === 'amverge' ? 'Using AMVerge\'s Scene Scout environment' : 'Using your Python') +
        ' · model ' + (env.modelReady ? '<span class="ok">downloaded</span>' : '<span class="bad">not downloaded yet</span>') + '<br><span class="mono">' + esc(env.python) + '</span></p>';
    }
    if (L.aiState === 'ready' && L.aiInfo) h += '<p class="hint ok">✓ Ready on ' + esc(L.aiInfo.gpu || L.aiInfo.device) + (L.aiLeft ? ' · indexing ' + L.aiLeft + ' clips' : '') + '</p>';
    else if (L.aiState === 'loading') h += '<p class="hint">Loading the model …</p>';
    else if (L.aiState === 'error') h += '<p class="hint bad">' + esc(L.aiError) + '</p>';
    else h += '<p class="hint">Model not loaded (loads on the first AI search' + (L.settings.aiAutoIndex ? ' or for indexing' : '') + ').</p>';
    return h;
  }

  /* ================= ffmpeg ================= */
  function ffmpegDialog() {
    if (L.ff) { toast('ffmpeg ' + L.ff.version + ' is ready.'); return; }
    const win = Core.IS_WIN;
    const body =
      '<p>ffmpeg makes the thumbnails for videos, sequences, EXR, TIF, PSD and audio, and the hover previews. Without it you only get previews for PNG, JPG and SVG.</p>' +
      (win
        ? '<p class="hint">Download: free static build from <span class="mono">github.com/BtbN/FFmpeg-Builds</span> (≈ 200 MB download, checksum-verified). It is stored in <span class="mono">' + esc(L.ffHome || '%APPDATA%\\tfrog\\library\\ffmpeg') + '</span> and used only by this panel.</p>'
        : '<p class="hint">On macOS install it with <span class="mono">brew install ffmpeg</span>, then press “Choose ffmpeg …” or restart the panel.</p>') +
      '<p class="hint">Already have ffmpeg somewhere? Choose its ffmpeg.exe instead.</p>' +
      '<div id="ffState" class="hint"></div>';
    const btns = [
      { label: 'Choose ffmpeg …', click: async md => {
        const r = CEP.openDialog(false, false, 'Choose ffmpeg.exe');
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
  function autoCheckUpdate() {
    const s = L.settings;
    if (!s.autoUpdate || Date.now() - (s.lastUpdateCheck || 0) < 3 * 3600 * 1000) return;
    L.checkUpdate().then(r => {
      if (r.newer) toast('Update ' + r.version + ' available – click the update badge at the bottom right.');
    }).catch(() => { /* offline: try again next time */ });
  }
  function openUrl(url) {
    if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) { try { window.cep.util.openURLInDefaultBrowser(url); return; } catch (e) { /* fall through */ } }
    L.openUrl(url);
  }
  function openUpdate(upd) {
    const kind = L.installKind();
    const dev = kind === 'dev';
    if (kind === 'readonly') {
      openModal('Update available',
        '<p>Installed: <b>v' + esc(L.version) + '</b> → new: <b>v' + esc(upd.version) + '</b></p>' +
        (upd.notes ? '<p class="hint">' + esc(upd.notes) + '</p>' : '') +
        '<p class="hint">This panel was installed with the ZXP Installer into a protected folder, so it can\'t update itself. Download the new <span class="mono">tfrog-library.zxp</span> and drop it into the ZXP Installer – settings and library stay.</p>',
        [{ label: 'Later', value: null }, { label: 'Download .zxp', pri: true, click: () => { openUrl(L.zxpUrl); closeModal(true); } }]);
      return;
    }
    const body =
      '<p>Installed: <b>v' + esc(L.version) + '</b> → new: <b>v' + esc(upd.version) + '</b></p>' +
      (upd.notes ? '<p class="hint">' + esc(upd.notes) + '</p>' : '') +
      (dev ? '<p class="hint bad">This panel runs from a git checkout / linked folder. Update it with <span class="mono">git pull</span>.</p>' : '') +
      '<div id="uState" class="hint"></div>';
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
              st.innerHTML = '<span class="ok">✓ v' + esc(r.version) + ' installed.</span> Restart After Effects to finish.';
              btn.textContent = 'OK';
              btn.disabled = false;
              md._done = true;
            } else {
              st.innerHTML = '<span class="ok">✓ v' + esc(r.version) + ' installed – reloading …</span>';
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

  /* ================= Keyboard ================= */
  function gridCols() { return G.cols; }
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
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (S.pd && S.pd.active) { cancelDrag(); return; }
      if (menuOpen()) closeMenu();
      else if (modalOpen()) { if (!$('#modal')._busy) closeModal(null); }
      else if (typing && e.target.id === 'q') { if (e.target.value || S.ai) { e.target.value = ''; S.q = ''; S.ai = null; $('.search').classList.remove('has'); renderGrid(); } else e.target.blur(); }
      else { S.sel.clear(); paintSel(); status(); }
      return;
    }
    if (modalOpen()) return;
    if (e.key === 'F5' || (mod && e.key.toLowerCase() === 'r')) { e.preventDefault(); rescan(); return; }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
    if (typing) {
      if (e.key === 'ArrowDown' && e.target.id === 'q' && S.list.length) { e.preventDefault(); e.target.blur(); moveSel(0); }
      return;
    }
    if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); S.list.forEach(a => S.sel.add(a.key)); paintSel(); status(); return; }
    if (e.key === 'Enter') { e.preventDefault(); const l = selected(); if (l.length) insert(l, l.length === 1 && l[0].type === 'project' ? 'import' : 'insert'); return; }
    if (e.key.toLowerCase() === 'f' && !mod) { const l = selected(); if (l.length) toggleFav(l); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveSel(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(gridCols()); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(-gridCols()); }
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
    t.textContent = msg;
    t.classList.toggle('err', !!err);
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), err ? 4500 : 2600);
  }

  // for tests
  window.__tfrog = { S, get L() { return L; }, render, insert };
})();
