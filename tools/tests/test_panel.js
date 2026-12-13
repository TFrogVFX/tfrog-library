// Starts the whole panel in a made-up page – no After Effects, no browser, nothing to install. Every script of the
// panel is run, init() goes through with a small library, and the main views and dialogs are built once.
// It fails when anything throws on the way (a name that doesn't exist, a function called on nothing …): the kind of
// mistake that leaves the panel grey after an update.
//
// The made-up page is not a real one: an element exists for whatever is asked for and keeps what is written into
// it, but nothing is laid out and the HTML written into an element is not read back (querySelectorAll finds
// nothing). So this is a check for "does it start and build its views", not for how it looks or what a click does.
// When the panel starts to use a function of the page that isn't here yet, the check says "… is not a function":
// add it to FakeEl below.
//
// The panel runs in a child process whose APPDATA / LOCALAPPDATA / HOME point into the temp folder – the settings,
// thumbnails and library of the computer this runs on are never touched.
// usage: node tools/tests/test_panel.js
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process'), vm = require('vm'), assert = require('assert');
// (another panel folder can be given: LIBPANEL_EXT=<folder with index.html>)
const EXT = path.resolve(process.env.LIBPANEL_EXT || path.join(__dirname, '..', '..', 'tfrog.library'));

if (process.argv[2] !== '--child') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'libpanel-'));
  const home = path.join(base, 'home');
  const env = Object.assign({}, process.env, {
    APPDATA: path.join(base, 'appdata'), LOCALAPPDATA: path.join(base, 'local'), ProgramData: path.join(base, 'programdata'),
    USERPROFILE: home, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), LIBPANEL_BASE: base,
    PATH: '', Path: ''   // no ffmpeg, no Python found by chance: the clips of the check are no real videos
  });
  ['APPDATA', 'LOCALAPPDATA', 'ProgramData', 'HOME'].forEach(k => fs.mkdirSync(env[k], { recursive: true }));
  const r = cp.spawnSync(process.execPath, [__filename, '--child'], { env, stdio: 'inherit', timeout: 180000 });
  try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  process.exit(r.status === null ? 2 : r.status);
}

/* ---------- the made-up page ---------- */
const byId = new Map();
// the ids the page has: the ones of index.html, the ones in HTML the panel wrote, and elements it added with an id
const known = new Set((fs.readFileSync(path.join(EXT, 'index.html'), 'utf8').match(/\bid="[\w-]+"/g) || []).map(s => s.slice(4, -1)));
const idsIn = html => { (String(html).match(/\bid="[\w-]+"/g) || []).forEach(s => known.add(s.slice(4, -1))); };
class FakeEvent {
  constructor(type, init) { this.type = type; Object.assign(this, init || {}); this.defaultPrevented = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() {}
  stopImmediatePropagation() {}
}
const STATE = /:checked|:hover|:focus|:not\(|\[[^\]]*=|\.on\b|\.drop\b|\.sel\b/;   // "only when it is in that state": not there
class FakeEl {
  constructor(tag, id) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.id = id || '';
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this._html = ''; this._text = ''; this._l = {}; this._q = {}; this._cls = new Set();
    const st = {};
    Object.defineProperty(st, 'setProperty', { value: (k, v) => { st[k] = v; } });
    Object.defineProperty(st, 'removeProperty', { value: k => { delete st[k]; } });
    Object.defineProperty(st, 'getPropertyValue', { value: k => st[k] || '' });
    this.style = st;
    const cls = this._cls;
    this.classList = {
      add() { for (const c of arguments) cls.add(c); }, remove() { for (const c of arguments) cls.delete(c); },
      contains: c => cls.has(c),
      toggle: (c, on) => { const v = on === undefined ? !cls.has(c) : !!on; if (v) cls.add(c); else cls.delete(c); return v; }
    };
    Object.assign(this, { value: '', checked: false, title: '', disabled: false, hidden: false, scrollTop: 0, scrollLeft: 0, clientWidth: 0, clientHeight: 0,
      offsetTop: 0, offsetLeft: 0, offsetWidth: 0, offsetHeight: 0, scrollHeight: 0, scrollWidth: 0, naturalWidth: 0, naturalHeight: 0, selectedIndex: 0,
      options: [], files: [], volume: 1, currentTime: 0, paused: true, muted: false, isConnected: true, draggable: false, tabIndex: -1 });
  }
  get className() { return Array.from(this._cls).join(' '); }
  set className(v) { this._cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => this._cls.add(c)); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._text = ''; this.children = []; this._q = {}; idsIn(v); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this._html = ''; this.children = []; this._q = {}; }
  get innerText() { return this._text; }
  set innerText(v) { this.textContent = v; }
  get firstChild() { return this.children[0] || (this._html ? this.querySelector('*first') : null); }
  get lastChild() { return this.children[this.children.length - 1] || (this._html ? this.querySelector('*last') : null); }
  get firstElementChild() { return this.firstChild; }
  get lastElementChild() { return this.lastChild; }
  get childNodes() { return this.children; }
  get parentElement() { return this.parentNode; }
  get nextElementSibling() { return null; }
  get previousElementSibling() { return null; }
  appendChild(c) { if (c && c._frag) { c.children.slice().forEach(x => this.appendChild(x)); c.children = []; return c; } if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; if (c.id) { known.add(c.id); byId.set(c.id, c); } return c; }
  insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); c.parentNode = this; return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; if (c.id && byId.get(c.id) === c) { byId.delete(c.id); known.delete(c.id); } return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  insertAdjacentHTML(pos, html) { this._html += String(html); idsIn(html); }
  contains(x) { for (let p = x; p; p = p.parentNode) if (p === this) return true; return false; }
  closest() { return null; }
  matches() { return false; }
  querySelector(sel) { return find(sel, this); }
  querySelectorAll() { return []; }
  getElementsByTagName() { return []; }
  addEventListener(t, fn) { (this._l[t] || (this._l[t] = [])).push(fn); }
  removeEventListener(t, fn) { const l = this._l[t]; if (l && l.indexOf(fn) >= 0) l.splice(l.indexOf(fn), 1); }
  dispatchEvent(ev) { if (!ev.target) { try { ev.target = this; } catch (e) { /* ignore */ } } (this._l[ev.type] || []).slice().forEach(fn => fn.call(this, ev)); return true; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
  setAttribute(k, v) { (this._a || (this._a = {}))[k] = String(v); }
  getAttribute(k) { return this._a && this._a[k] !== undefined ? this._a[k] : null; }
  removeAttribute(k) { if (this._a) delete this._a[k]; }
  hasAttribute(k) { return !!(this._a && this._a[k] !== undefined); }
  getContext() { return null; }
  focus() {} blur() {} select() {} click() { this.dispatchEvent(new FakeEvent('click')); } scrollIntoView() {} scrollTo() {}
  setPointerCapture() {} releasePointerCapture() {} play() { return Promise.resolve(); } pause() {} load() {} setSelectionRange() {}
}
// an element for a selector: "#id" is the one element with that id (made when first asked for); "#id.state" only when
// it has that class; anything that asks for a state or an exact attribute is not there; the rest is there (one per selector)
function find(sel, from) {
  sel = String(sel).trim();
  let m = /^#([\w-]+)((?:\.[\w-]+)*)(?:\s+(.+))?$/.exec(sel);
  if (m) {
    let el = byId.get(m[1]);
    if (!el && !known.has(m[1])) return null;
    if (!el) { el = new FakeEl('div', m[1]); el.parentNode = body; byId.set(m[1], el); }
    if (m[2] && !m[2].slice(1).split('.').every(c => el._cls.has(c))) return null;
    return m[3] ? find(m[3], el) : el;
  }
  if (STATE.test(sel)) return null;
  return from._q[sel] || (from._q[sel] = new FakeEl(/^[a-z]+\b/.test(sel) ? /^[a-z]+/.exec(sel)[0] : 'div'));
}
const body = new FakeEl('body'), html = new FakeEl('html');
const docL = {}, winL = {};
const errors = [];
const fail = (what, e) => { errors.push(what + ': ' + ((e && (e.stack || e.message)) || e)); };
const document = {
  body, documentElement: html, activeElement: body, readyState: 'interactive', hidden: false,
  getElementById: id => find('#' + id, body), querySelector: sel => find(sel, body), querySelectorAll: () => [], getElementsByTagName: () => [],
  createElement: tag => new FakeEl(tag), createDocumentFragment: () => { const f = new FakeEl('#fragment'); f._frag = true; return f; },
  createTextNode: t => { const x = new FakeEl('#text'); x._text = String(t); return x; },
  addEventListener: (t, fn) => { (docL[t] || (docL[t] = [])).push(fn); }, removeEventListener: () => {},
  dispatchEvent: ev => { (docL[ev.type] || []).slice().forEach(fn => fn(ev)); return true; },
  elementFromPoint: () => null, execCommand: () => true
};
const extUrl = '/' + EXT.replace(/\\/g, '/').replace(/^\//, '').split('/').map((s, i) => i === 0 && /^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)).join('/') + '/index.html';
const window = {
  document, innerWidth: 900, innerHeight: 700, devicePixelRatio: 1, screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040, availLeft: 0, availTop: 0 },
  screenX: 0, screenY: 0, outerWidth: 900, outerHeight: 700,
  location: { pathname: extUrl, href: 'file://' + extUrl, reload() { fail('the panel reloaded itself', 'location.reload()'); } },
  cep_node: { require }, navigator: { platform: process.platform, userAgent: 'made-up page' },
  addEventListener: (t, fn) => { (winL[t] || (winL[t] = [])).push(fn); }, removeEventListener: () => {},
  dispatchEvent: ev => { (winL[ev.type] || []).slice().forEach(fn => fn(ev)); return true; },
  getComputedStyle: () => ({ getPropertyValue: () => '', fontSize: '12px' }),
  requestAnimationFrame: fn => setTimeout(() => fn(Date.now()), 0), cancelAnimationFrame: id => clearTimeout(id),
  performance: { now: () => Date.now() }, confirm: () => false, alert() {}, prompt: () => null, open() {},
  Image: class extends FakeEl { constructor() { super('img'); } }, Audio: class extends FakeEl { constructor() { super('audio'); } },
  FileReader: class { readAsArrayBuffer() {} }, Event: FakeEvent,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }
};
window.window = window;
// the scripts of the panel see the page as a browser shows it: its names are simply there
['window', 'document'].forEach(k => { global[k] = k === 'window' ? window : document; });
['location', 'navigator', 'screen', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  'Image', 'Audio', 'FileReader', 'ResizeObserver', 'confirm', 'alert'].forEach(k => { Object.defineProperty(global, k, { get: () => window[k], set: v => { window[k] = v; }, configurable: true }); });
global.Event = FakeEvent;
// what the panel only notes (console.warn – a thumbnail that could not be made …) is not shown; an error is
console.warn = () => {};
process.on('uncaughtException', e => fail('error', e));
process.on('unhandledRejection', e => fail('error in a promise', e));

/* ---------- a small library and its settings, all in the temp folder ---------- */
const base = process.env.LIBPANEL_BASE;
const lib = path.join(base, 'Library');
const touch = (p, txt) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt === undefined ? 'x' : txt); };
['Your Lie in April/E01/scene_0001.mp4', 'Your Lie in April/E01/scene_0002.mp4', 'Your Lie in April/E02/scene_0001.mp4', 'A Silent Voice/film/scene_0001.mp4',
  'A Silent Voice/film/scene_0002.mp4', 'Overlays/LightLeaks/leak_01.mov', 'SFX/hit.wav', 'Presets/glow.ffx', 'Textures/grunge.svg']
  .forEach(f => touch(path.join(lib, ...f.split('/'))));
touch(path.join(lib, 'Overlays', '_library.json'), JSON.stringify({ blendMode: 'screen', label: 9 }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > (ms || 30000)) throw new Error('waited too long for: ' + what); await sleep(50); } };
const run = f => vm.runInThisContext(fs.readFileSync(path.join(EXT, 'js', f), 'utf8'), { filename: f });

(async () => {
  let step = 'the scripts';
  try {
    // the scripts in the order of index.html
    const order = (fs.readFileSync(path.join(EXT, 'index.html'), 'utf8').match(/<script src="js\/[^"]+"/g) || []).map(s => s.slice(16, -1));
    if (order.length < 4) throw new Error('index.html lists no scripts');
    order.slice(0, order.indexOf('core.js') + 1).forEach(run);
    const Core = window.TFCore;
    if (!Core) throw new Error('core.js did not load (window.TFCore is missing)');
    // where this computer's settings would be – here: in the temp folder (see the top)
    const dir = new Core.Library({ extPath: EXT }).dir;
    if (path.resolve(dir).indexOf(path.resolve(base)) !== 0) throw new Error('the settings folder is not in the temp folder: ' + dir);
    const k = rel => Core.normKey(path.join(lib, ...rel.split('/')));
    touch(path.join(dir, 'library-settings.json'), JSON.stringify({
      roots: [lib], autoUpdate: 'off', ffmpegAsked: true, aiEnabled: false, watch: false, ffmpeg: path.join(base, 'no-ffmpeg-here'),
      chars: [{ id: 'c1', name: 'Kaori', refs: [k('Your Lie in April/E01/scene_0001.mp4'), k('Your Lie in April/E02/scene_0001.mp4')] },
        { id: 'c2', name: 'Shoko', refs: [k('A Silent Voice/film/scene_0001.mp4'), k('A Silent Voice/film/scene_0002.mp4')], last: { n: 7, eps: 1 } },
        { id: 'c3', name: 'Arima', refs: [k('Your Lie in April/E02/scene_0001.mp4')], group: 'Piano' }]
    }));
    order.slice(order.indexOf('core.js') + 1).forEach(run);
    const T = window.__tfrog;
    if (!T) throw new Error('app.js did not load (window.__tfrog is missing)');

    step = 'the start (init)';
    let started = false;
    const up = window.TF_BOOT.started;
    window.TF_BOOT.started = function () { started = true; return up.apply(this, arguments); };
    document.dispatchEvent(new FakeEvent('DOMContentLoaded'));
    await until('the panel to say it is up (TF_BOOT.started)', () => started || errors.length);
    if (errors.length) throw new Error('stopped while starting');
    await until('the first scan', () => !T.L.scanning && T.L.assets.length > 0);
    if (T.L.assets.length !== 9) throw new Error('the library has ' + T.L.assets.length + ' assets, not 9');
    if (body.children.some(c => c.id === 'bootFail')) throw new Error('the "Library did not start" screen is up');
    await sleep(300);

    // the parts of core.js came as scripts of the page (index.html lists them before core.js)
    const parts = fs.readdirSync(path.join(EXT, 'js', 'core')).filter(f => /\.js$/.test(f)).map(f => f.slice(0, -3)).sort();
    assert.deepStrictEqual([Object.keys(window.TFCoreParts || {}).sort(), parts.every(n => typeof (window.TFCoreParts || {})[n] === 'function')], [parts, true], 'a part of core.js is not in index.html (or did not load)');

    step = 'the views';
    const views = [{ kind: 'all' }, { kind: 'fav' }, { kind: 'recent' }, { kind: 'hidden' }, { kind: 'dups' }, { kind: 'packs' }, { kind: 'chars' },
      { kind: 'folder', rootPath: lib, rel: '' }, { kind: 'folder', rootPath: lib, rel: 'Your Lie in April/E01' }];
    for (const v of views) { step = 'the view ' + JSON.stringify(v); T.S.view = v; T.render(); await sleep(20); }
    step = 'the list view';
    T.L.settings.viewMode = 'list'; T.S.view = { kind: 'all' }; T.render(); await sleep(20);
    T.L.settings.viewMode = 'grid'; T.render();

    step = 'a search';
    T.S.q = 'scene #x'; T.render(); T.S.q = ''; T.render();

    step = 'ratings, tags and undo';
    const a = T.L.get(k('Your Lie in April/E01/scene_0001.mp4'));
    if (!a) throw new Error('a clip of the library is missing');
    T.L.setInfo([a], { rating: 4 }); T.L.setInfo([a], { addTags: ['piano'] });
    T.L.settings.favorites.push(a.key); T.L.saveSettings();
    await sleep(700);
    if (!T.L.undoPast.length) throw new Error('the changes made no undo step');

    step = 'the settings dialog';
    for (const tab of [undefined, 'general', 'folders', 'thumbs', 'ae', 'ai', 'system', 'about', 'news']) { step = 'the settings dialog (' + (tab || 'first page') + ')'; T.openSettings(tab); await sleep(20); }

    step = 'keys';
    const key = (kk, o) => document.dispatchEvent(new FakeEvent('keydown', Object.assign({ key: kk, target: body, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, o || {})));
    key('Escape'); key('ArrowRight'); key('ArrowDown'); key('f'); key('3'); key('?'); key('Escape');
    // the command palette: typing in it finds things, Enter runs the first, Esc in its field closes it
    key('k', { ctrlKey: true });
    const ck = find('#ckIn', body);
    if (!ck || !find('#cmdk.on', body)) throw new Error('Ctrl+K did not open the command palette');
    ck.value = 'sort'; ck.dispatchEvent(new FakeEvent('input'));
    ck.dispatchEvent(new FakeEvent('keydown', { key: 'ArrowDown' })); ck.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    if (find('#cmdk.on', body)) throw new Error('Esc did not close the command palette');
    await sleep(500);   // what the keys above changed is a step by now
    // (compared without the order the fields happen to be in)
    const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, kk) => { o[kk] = canon(v[kk]); return o; }, {}) : v;
    const steps = T.L.undoPast.length, was = () => JSON.stringify(canon([T.L._metaStore().items, T.L.settings.favorites])), state = was();
    key('z', { ctrlKey: true });
    if (T.L.undoPast.length !== steps - 1 || T.L.undoFuture.length !== 1 || was() === state) throw new Error('Ctrl+Z took no step back');
    key('z', { ctrlKey: true }); key('y', { ctrlKey: true }); key('y', { ctrlKey: true });
    if (was() !== state || T.L.undoPast.length !== steps) throw new Error('Ctrl+Y did not bring the changes back');
    await sleep(500);

    /* ---- characters: by series / all side by side, their order, series of your own, dropping them ---- */
    step = 'characters';
    const C = T.chars, st = T.L.settings, eq = assert.deepStrictEqual;
    const chr = id => st.chars.find(c => c.id === id);
    const series = () => C.groups(null, true).map(g => g.g + (g.own ? '*' : '') + ': ' + g.list.map(c => c.name).join(', '));
    const chHtml = () => find('#chars', body).innerHTML;
    const menuClick = label => { const it = find('#menu', body).children.find(d => d._html.indexOf(label) >= 0); if (!it) throw new Error('no menu entry “' + label + '”'); it.dispatchEvent(new FakeEvent('click')); };
    const at = { clientX: 5, clientY: 5 };
    T.S.q = ''; T.S.view = { kind: 'chars' }; T.render();
    eq(series(), ['A Silent Voice: Shoko', 'Piano: Arima', 'Your Lie in April: Kaori'], 'the series as the folders give them (and one set by hand before)');
    assert.ok(/data-chg="Piano"/.test(chHtml()) && /data-ch="c1"/.test(chHtml()), 'by series: a line per series and the cards');
    assert.ok(/data-act="chsSort"/.test(C.crumb()) && /data-act="chsView"/.test(C.crumb()) && /data-act="chsNew"/.test(C.crumb()));
    step = 'characters: all side by side';
    st.chView = 'all'; T.render();
    assert.ok(!/class="chg/.test(chHtml()), 'all side by side still has series lines');
    assert.ok(['c1', 'c2', 'c3'].every(id => chHtml().indexOf('data-ch="' + id + '"') >= 0), 'all side by side: a character is missing');
    st.chView = 'series'; T.render();
    step = 'characters: order';
    st.chOrder = { by: 'new' }; eq(C.sorted(st.chars).map(c => c.id), ['c3', 'c2', 'c1']);
    st.chOrder = { by: 'scenes' }; eq(C.sorted(st.chars)[0].id, 'c2');
    st.chOrder = { by: 'name', rev: true }; eq(C.sorted(st.chars).map(c => c.name), ['Shoko', 'Kaori', 'Arima']);
    st.chOrder = { by: 'name' };
    C.sortMenu(body); menuClick('Scenes found'); eq(st.chOrder, { by: 'scenes', rev: false });
    C.sortMenu(body); menuClick('Reverse order'); eq(st.chOrder, { by: 'scenes', rev: true });
    C.sortMenu(body); menuClick('Name'); eq(st.chOrder, { by: 'name', rev: false });
    step = 'characters: a series of your own';
    eq(C.setSeries(['c2'], 'Favourites'), 1);
    eq(st.charSeries, ['Favourites']);
    eq(series(), ['Favourites*: Shoko', 'Piano: Arima', 'Your Lie in April: Kaori']);
    assert.ok(C.rename('Favourites', 'Best'));
    eq([chr('c2').group, st.charSeries], ['Best', ['Best']]);
    assert.ok(C.del('Best'));
    eq([chr('c2').group, st.charSeries, series()[0]], [undefined, [], 'A Silent Voice: Shoko'], 'a deleted series: its characters are back in their folder\'s');
    st.charSeries = ['Empty one']; T.render();
    assert.ok(/data-chg="Empty one"/.test(chHtml()) && /drag characters here/.test(chHtml()), 'an empty series of your own has no line');
    st.charSeries = [];
    step = 'characters: dropping them';
    assert.ok(C.drop('c1', { c: 'c3', after: true }), 'dropped on another character');
    eq([st.chOrder.by, st.chars.map(c => c.id), chr('c1').group, st.charSeries], ['hand', ['c3', 'c1', 'c2'], 'Piano', ['Piano']], 'after it, in my own order, in its series');
    assert.ok(C.drop('c2', { c: 'c3', after: false }));
    eq([st.chars.map(c => c.id), chr('c2').group], [['c2', 'c3', 'c1'], 'Piano']);
    assert.ok(C.drop('c1', { g: 'Your Lie in April' }), 'dropped on a series line');
    assert.ok(!('group' in chr('c1')), 'back in the series of its folder: no name set by hand');
    assert.ok(!C.drop('c1', { g: 'Your Lie in April' }), 'it is in there already');
    assert.ok(C.drop('c1', { g: 'New by drop' }));
    eq([chr('c1').group, st.charSeries], ['New by drop', ['Piano', 'New by drop']]);
    step = 'characters: the menus';
    C.seriesMenu(at, 'Piano'); menuClick('Delete this series');
    eq([st.charSeries, chr('c2').group, chr('c3').group], [['New by drop'], undefined, undefined]);
    C.pick(at, ['c1']); menuClick('By its folder'); assert.ok(!('group' in chr('c1')));
    C.menu(at, 'c1'); menuClick('Series …');
    // "+ New series …": the name is typed into the dialog
    const asked = C.newSeries(['c3']);
    find('#askIn', body).value = 'Typed in';
    find('#modal', body)._q['.ft'].children.find(x => x.textContent === 'OK').dispatchEvent(new FakeEvent('click'));
    await asked;
    eq([chr('c3').group, st.charSeries, st.chView], ['Typed in', ['New by drop', 'Typed in'], 'series']);
    step = 'characters: the drag itself';
    const charsEl = find('#chars', body), cardStub = new FakeEl('div'), lineStub = new FakeEl('div'), hit = new FakeEl('span');
    cardStub.dataset.ch = 'c1'; lineStub.dataset.chg = 'Typed in'; lineStub.parentNode = charsEl; hit.parentNode = lineStub;
    hit.closest = sel => sel === '.chg' ? lineStub : null;
    document.elementFromPoint = () => hit;
    charsEl.dispatchEvent(new FakeEvent('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerId: 1, target: { closest: sel => sel === '.chc' ? cardStub : null } }));
    document.dispatchEvent(new FakeEvent('pointermove', { buttons: 1, clientX: 12, clientY: 11 }));
    assert.ok(!body.children.some(x => x.id === 'ghost'), 'a drag started before the mouse really moved');
    document.dispatchEvent(new FakeEvent('pointermove', { buttons: 1, clientX: 60, clientY: 40 }));
    assert.ok(body.children.some(x => x.id === 'ghost'), 'no picture follows the mouse');
    assert.ok(lineStub.classList.contains('drop'), 'the series line under the mouse is not marked');
    document.dispatchEvent(new FakeEvent('pointerup', { clientX: 60, clientY: 40 }));
    eq(chr('c1').group, 'Typed in', 'dragged onto a series line');
    assert.ok(!body.children.some(x => x.id === 'ghost'), 'the picture of the drag is still there');
    document.elementFromPoint = () => null;
    T.render();
    await sleep(500);

    step = 'folder settings: layer length and effect';
    const yl = path.join(lib, 'Your Lie in April');
    T.L.writeFolderConfig(yl, { fill: 'layer', fx: 'key' });
    await T.L.scanAll();
    T.S.view = { kind: 'all' };
    const inYl = T.L.get(k('Your Lie in April/E01/scene_0001.mp4'));
    let ha = T.hostAsset(inYl);
    eq([ha.fill, ha.fx], ['layer', { key: [0, 0.69, 0.25] }], 'a clip takes the length and the key of the folder above');
    eq(T.hostAsset(T.L.assets.find(x => x.type === 'audio') || inYl, '', true).fill, 'layer', 'Shift+Enter: over the selected layer');
    T.folderSettings(lib, 'Your Lie in April/E01');
    await sleep(60);
    assert.ok(find('#fFx', body) && find('#fFill', body), 'the folder settings have no “Layer length” / “Effect”');
    key('Escape');
    await sleep(30);
    T.L.writeFolderConfig(yl, { fx: path.join(yl, 'E01', 'Key.ffx') });
    await T.L.scanAll();
    ha = T.hostAsset(T.L.get(k('Your Lie in April/E01/scene_0001.mp4')));
    eq([ha.fill, ha.fx], [undefined, { ffx: path.join(yl, 'E01', 'Key.ffx') }]);
    T.L.writeFolderConfig(yl, {});
    await T.L.scanAll();
    T.render();

    step = 'the sizes of a clip as one card';
    const ov = path.join(lib, 'Overlays');
    fs.mkdirSync(ov, { recursive: true });
    const ovNew = ['leak_01_1080p.mp4', 'leak_01_4K.mp4', 'dust.mp4'];
    T.S.view = { kind: 'folder', rootPath: lib, rel: 'Overlays' };
    T.render(); await sleep(30);
    const ovOld = T.S.list.map(x => x.file);   // what the folder shows before
    for (const n of ovNew) fs.writeFileSync(path.join(ov, n), 'x');
    await T.L.scanAll();
    const realMeta = T.L.meta;
    T.L.meta = a => /leak_01_4K/.test(a.file) ? { w: 3840, h: 2160, dur: 4 } : /leak_01_1080p/.test(a.file) ? { w: 1920, h: 1080, dur: 4 } : realMeta.call(T.L, a);
    try {
      T.S.view = { kind: 'folder', rootPath: lib, rel: 'Overlays' };
      T.S.sel.clear();
      T.S.sel.add(k('Overlays/leak_01_1080p.mp4'));
      T.render(); await sleep(30);
      eq(T.S.list.map(x => x.file).sort(), ovOld.concat(['dust.mp4', 'leak_01_4K.mp4']).sort(), 'two sizes of one clip are not one card');
      assert.ok(!T.S.sel.has(k('Overlays/leak_01_1080p.mp4')), 'a clip that is not shown is still selected');
      const big = T.S.list.find(x => /4K/.test(x.file));
      eq(T.hostAsset(big).vars.map(v => [v.path, v.w, v.h]), [[path.join(ov, 'leak_01_4K.mp4'), 3840, 2160], [path.join(ov, 'leak_01_1080p.mp4'), 1920, 1080]], 'After Effects is not given the sizes to pick from');
      eq([T.hostAsset(big, '', false, true).vars, T.hostAsset(T.S.list.find(x => x.file === 'dust.mp4')).vars], [undefined, undefined]);
      // opened (a click on the badge): every size its own clip – and each is added as it is
      T.S.varOpen.add(big.key); T.render(); await sleep(30);
      eq([T.S.list.length, T.hostAsset(big).vars], [ovOld.length + 3, undefined]);
      T.S.varOpen.clear();
      T.L.settings.sizeGroups = false; T.render(); await sleep(30);
      eq(T.S.list.length, ovOld.length + 3, 'switched off in the settings, the sizes are still one card');
    } finally { T.L.meta = realMeta; T.L.settings.sizeGroups = true; }
    for (const n of ovNew) fs.unlinkSync(path.join(ov, n));
    await T.L.scanAll();
    T.S.view = { kind: 'all' }; T.render();

    step = 'macOS: the names of keys and things, the keys the panel asks After Effects for';
    eq(T.macText('Ctrl+K · Ctrl + mouse wheel · Ctrl-click · (Ctrl: one after another) · Alt+↓ · Show in Explorer · Del'), '⌘K · ⌘mouse wheel · ⌘-click · (⌘: one after another) · ⌥↓ · Show in Finder · ⌘⌫');
    eq(T.macText('Controls of the Explorers Delete model'), 'Controls of the Explorers Delete model', 'words that only start like a key name are changed');
    eq(T.macHtml('<div class="Ctrl" id="sCtrl" data-tip="Ctrl+F" title="Open in Explorer"><kbd>Ctrl+Z / Ctrl+Y</kbd><span>Undo</span></div>'), '<div class="Ctrl" id="sCtrl" data-tip="⌘F" title="Open in Finder"><kbd>⌘Z / ⌘Y</kbd><span>Undo</span></div>', 'only what is read changes, not the tags');
    assert.ok(T.MAC_KEYS.length > 30 && T.MAC_KEYS.every(x => Number.isInteger(x.keyCode) && x.keyCode >= 0 && x.keyCode < 128), 'a key of the list has no number');
    assert.ok(T.MAC_KEYS.some(x => x.keyCode === 51 && x.metaKey) && T.MAC_KEYS.some(x => x.keyCode === 6 && x.metaKey && x.shiftKey) && T.MAC_KEYS.some(x => x.keyCode === 36 && x.shiftKey && !x.metaKey), '⌘⌫, ⌘⇧Z or ⇧↵ is missing');
    eq(new Set(T.MAC_KEYS.map(x => JSON.stringify(x))).size, T.MAC_KEYS.length, 'a key is in the list twice');

    step = 'the starter library (first run)';
    const stDir = path.join(base, 'Starter'), realStarter = T.L.makeStarter, realStarterDir = T.L.starterDir, realFf = T.L.ff;
    T.L.starterDir = () => stDir;
    T.L.makeStarter = async (dir, onStep) => { onStep(1, 1, 'leak.mp4'); fs.mkdirSync(path.join(dir, 'Overlays'), { recursive: true }); fs.writeFileSync(path.join(dir, 'Overlays', 'leak.mp4'), 'x'); return { dir, files: 1, made: 1 }; };
    T.L.ff = T.L.ff || { path: 'ffmpeg' };
    try {
      await T.makeStarter();
      eq([T.L.settings.roots.indexOf(stDir) >= 0, T.S.view.kind, T.S.view.rootPath, T.L.assets.some(x => x.file === 'leak.mp4')], [true, 'folder', stDir, true], 'the starter library is not a library folder afterwards');
    } finally { T.L.makeStarter = realStarter; T.L.starterDir = realStarterDir; T.L.ff = realFf; }
    T.L.removeRoot(stDir);
    await T.L.scanAll();
    T.S.view = { kind: 'all' }; T.render();

    step = 'the tools window';
    const TT = window.TFTools;
    if (!TT) throw new Error('tools.js did not load (window.TFTools is missing)');
    for (const tab of ['upscale', 'depth', 'scenes', 'slowmo']) { step = 'the tools window (' + tab + ')'; TT.open(tab); await sleep(30); }
    /* a pre-comp layer goes through Slow motion and Upscale: After Effects (made up) renders the part the layer shows,
       the tool (made up) reads that file, the result goes back with the second of the pre-comp where the file starts */
    step = 'tools: a pre-comp as a source';
    const api = TT._api(), tl = TT._T, calls = [], ran = [];
    const realJsx = api.jsx, realCEP = api.CEP, realRun = T.L.toolRun, realInterp = T.L.interpRun;
    api.CEP = Object.assign({}, realCEP, { available: true });
    api.jsx = async (fn, p) => {
      calls.push([fn, p]);
      if (fn === 'tfLib_toolSources') return { ok: true, items: [{ kind: 'comp', name: 'Fight', item: 11, w: 1920, h: 1080, dur: 60, fps: 24, video: true, audio: false, still: false, proj: path.join(base, 'proj', 'My edit.aep'), comp: 1, layer: 1, lid: 71, layerName: 'Fight', lin: 14, lout: 17, lst: 10, lsx: 100, remap: false, cfps: 24 }] };
      if (fn === 'tfLib_renderTemplates') return { ok: true, templates: ['Lossless', 'High Quality'], def: 'Lossless' };
      if (fn === 'tfLib_renderComp') { fs.mkdirSync(p.dir, { recursive: true }); fs.writeFileSync(path.join(p.dir, 'pre.mov'), 'rendered'); return { ok: true, path: path.join(p.dir, 'pre.mov'), tpl: 'High Quality', from: p.from, dur: p.dur || 60, fps: 24 }; }
      return { ok: true, msgs: [] };
    };
    T.L.toolRun = (kind, input, out, args) => ({ cancel() {}, promise: (async () => { ran.push([kind, input, fs.readFileSync(input, 'utf8')]); fs.writeFileSync(out, 'result'); })() });
    T.L.interpRun = (input, out, o) => ({ cancel() {}, promise: (async () => { ran.push(['slowmo', input, fs.readFileSync(input, 'utf8'), o.startS, o.durS]); fs.writeFileSync(out, 'result'); return { start_s: o.startS, dur: 3.3, fps: 96, in: 80, out: 320, keys: 60, dups: 0, cuts: 0, device: 'cuda', secs: 2 }; })() });
    tl.check = Promise.resolve({ ok: true, upscale: true, depth: true, torch: true });
    tl.models = [{ id: 'vfi:gmfss', group: 'Slow motion', installed: true }];
    tl.modelsP = Promise.resolve(tl.models);
    try {
      const got = await TT._fromAe();
      eq([got.length, got[0].src.type, !!got[0].src.pre, got[0].src.pre.item, path.dirname(got[0].src.path)], [1, 'video', true, 11, path.join(base, 'proj')]);
      TT.open('scenes'); TT._addSources(got, 'scenes');
      eq(tl.items.scenes.length, 0, 'scene cut took a pre-comp');
      TT.open('slowmo'); TT._addSources(got, 'slowmo');
      const smIt = tl.items.slowmo[0];
      eq([smIt.rng.a, smIt.rng.b, smIt.rng.layer], [4, 7, true], 'the part of the pre-comp the layer shows');
      await sleep(30);
      assert.ok(find('#tPreTpl', body), 'no “Pre-comp” line in the output settings');
      assert.ok(!calls.some(c => c[0] === 'tfLib_renderTemplates'), 'After Effects was asked for its templates before anyone wanted the list');
      tl.sel.slowmo = smIt.id;
      await TT._startRun('slowmo');
      await until('slow motion of the pre-comp', () => smIt.state === 'done' || smIt.state === 'err', 15000);
      eq([smIt.state, smIt.msg || ''], ['done', smIt.state === 'done' ? (smIt.msg || '') : '']);
      let rc = calls.filter(c => c[0] === 'tfLib_renderComp');
      eq([rc.length, rc[0][1].item, rc[0][1].from, Math.round(rc[0][1].dur * 24), rc[0][1].tpl], [1, 11, 4, 81, ''], 'rendered: from second 4, the 3 s of the layer + 0.3 s + a frame');
      eq([ran[0][0], ran[0][2], ran[0][3], ran[0][4]], ['slowmo', 'rendered', 0, 0], 'the tool read something else than the rendered part');
      assert.ok(!fs.existsSync(rc[0][1].dir), 'the rendered pre-comp was not deleted afterwards');
      let back = calls.filter(c => c[0] === 'tfLib_slowmoResult')[0][1];
      eq([back.items[0].a, back.items[0].src.lid, back.items[0].src.item, path.basename(path.dirname(back.items[0].path))], [4, 71, 11, 'Slow motion'], 'the result names the second of the pre-comp it starts at, and lies next to the project');
      // upscale: the same part, the result says where it starts
      TT.open('upscale'); TT._addSources(got, 'upscale');
      const upIt = tl.items.upscale[0];
      await TT._startRun('upscale');
      await until('upscale of the pre-comp', () => upIt.state === 'done' || upIt.state === 'err', 15000);
      eq([upIt.state, upIt.state === 'err' ? upIt.msg : ''], ['done', '']);
      rc = calls.filter(c => c[0] === 'tfLib_renderComp');
      eq([rc.length, rc[1][1].from, Math.round(rc[1][1].dur * 24)], [2, 4, 73], 'upscale renders the 3 s the layer shows (+ a frame)');
      back = calls.filter(c => c[0] === 'tfLib_toolResult')[0][1];
      eq([back.kind, back.items[0].off, back.items[0].src.lid], ['upscale', 4, 71]);
      // After Effects says no (stopped, a template that makes pictures …): the clip says why, nothing is left behind
      api.jsx = async (fn, p) => fn === 'tfLib_renderComp' ? { ok: false, error: 'Error: After Effects did not finish rendering “Fight”' } : { ok: true, msgs: [] };
      TT.open('depth'); TT._addSources(got, 'depth');
      const dpIt = tl.items.depth[0];
      await TT._startRun('depth');
      await until('the depth map that fails', () => dpIt.state === 'done' || dpIt.state === 'err', 15000);
      eq([dpIt.state, /did not finish rendering/.test(dpIt.msg), /^Error:/.test(dpIt.msg)], ['err', true, false]);
    } finally { api.jsx = realJsx; api.CEP = realCEP; T.L.toolRun = realRun; T.L.interpRun = realInterp; tl.check = null; tl.models = null; tl.modelsP = null; }
    TT.close();
    await sleep(100);

    if (T.extraChecks) { step = 'the extra checks of app.js'; await T.extraChecks(); }
    step = 'the end';
    await sleep(300);
  } catch (e) { fail(step, e); }
  if (errors.length) {
    console.log('FAIL the panel in a made-up page – at ' + step + ':');
    errors.slice(0, 8).forEach(e => console.log(String(e).split('\n').slice(0, 7).join('\n') + '\n'));
    process.exit(1);
  }
  console.log('ok   the panel starts in a made-up page: every script runs, the library is read, the views, the settings dialog and the keys go through');
  console.log('all checks passed');
  process.exit(0);
})();
