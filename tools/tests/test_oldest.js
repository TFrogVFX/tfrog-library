/* Does the panel use anything the oldest After Effects it says it runs in doesn't have?

   node tools/tests/test_oldest.js          (no After Effects, nothing to install)

   CSXS/manifest.xml names the oldest CEP (RequiredRuntime CSXS). A CEP is a fixed browser and a fixed Node:
     CEP 11 = Chromium 88 + Node 15.9   (After Effects 18.4 – 2021)
     CEP 12 = Chromium 99 + Node 17.7   (After Effects 2023 …)
   The scripts are read without their comments and texts, and every line is held against a list of things that
   came later than that (RULES below: what, and since when). The CSS and index.html too.

   Something newer that is used on purpose – the panel also works without it – gets "old-ok" and why in a
   comment on its line:   const st = fs.statfsSync(q);   // old-ok: checked above, an older Node gives null

   What this is NOT: a run in that old browser. It knows the things in its list – nothing else. The tests that
   run the panel (test_library.js, test_panel.js) started with Node 15.9 are the other half: GitHub does that
   (see the workflow), because V8 of Node 15.9 is older than the one in Chromium 88.

   LIBPANEL_EXT=<folder>: check another panel folder. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const EXT = process.env.LIBPANEL_EXT || path.join(__dirname, '..', '..', 'tfrog.library');
const CEPS = { 11: { chr: 88, node: 15.9, ae: '18.4 (2021)' }, 12: { chr: 99, node: 17.7, ae: '2023' } };

/* since: chr = the first Chromium that has it, node = the first Node that has it (as major.minor).
   The language and its built-ins come from the browser in both halves of a panel (one V8); node: only what Node itself adds. */
const JS_RULES = [
  [/\bstatic\s*\{/, 'a "static { … }" block in a class', { chr: 94 }],
  [/#[A-Za-z_$][\w$]*\s+in\b/, '"#field in object"', { chr: 91 }],
  [/\.at\(/, '.at()', { chr: 92 }],
  [/\.(findLast|findLastIndex)\(/, '.findLast() / .findLastIndex()', { chr: 97 }],
  [/\.(toSorted|toReversed|toSpliced)\(/, '.toSorted() / .toReversed() / .toSpliced()', { chr: 110 }],
  [/\bObject\.hasOwn\(/, 'Object.hasOwn()', { chr: 93 }],
  [/\bstructuredClone\(/, 'structuredClone()', { chr: 98 }],
  [/\b(Object|Map)\.groupBy\(/, 'Object.groupBy() / Map.groupBy()', { chr: 117 }],
  [/\bArray\.fromAsync\(/, 'Array.fromAsync()', { chr: 121 }],
  [/\bPromise\.withResolvers\(/, 'Promise.withResolvers()', { chr: 119 }],
  [/\bAbortSignal\.(timeout|any)\(/, 'AbortSignal.timeout() / .any()', { chr: 103 }],
  [/\.(isWellFormed|toWellFormed)\(/, '.isWellFormed() / .toWellFormed()', { chr: 111 }],
  [/\.userAgentData\b/, 'navigator.userAgentData', { chr: 90 }],
  [/\.(showPicker|checkVisibility)\(/, '.showPicker() / .checkVisibility()', { chr: 99 }],
  [/\bscheduler\.(postTask|yield)\(/, 'scheduler.postTask()', { chr: 94 }],
  [/\.(cpSync|cp)\(/, 'fs.cp() / fs.cpSync()', { node: 16.7 }],
  [/\breaddir(Sync)?\([^\n]*\brecursive\b/, 'fs.readdir(…, { recursive }) – an older Node reads only the one folder, without an error', { node: 18.17 }],
  [/\.(statfs|statfsSync)\(/, 'fs.statfs()', { node: 18.15 }],
  [/\.(globSync|glob)\(/, 'fs.glob()', { node: 22 }],
  [/\bos\.(availableParallelism|machine)\(/, 'os.availableParallelism() / os.machine()', { node: 18.9 }],
  [/\butil\.(parseArgs|styleText)\(/, 'util.parseArgs() / util.styleText()', { node: 18.3 }],
  [/\bcrypto\.hash\(/, 'crypto.hash()', { node: 20.12 }]
];
// held against the scripts as they are written (texts included)
const RAW_RULES = [
  [/\brequire\(\s*['"]node:/, 'require(\'node:…\')', { node: 16 }],
  [/\brequire\(\s*['"]readline\/promises['"]/, 'require(\'readline/promises\')', { node: 17 }]
];
const CSS_RULES = [
  [/:has\(/, ':has()', { chr: 105 }],
  [/@container\b/, '@container', { chr: 105 }],
  [/@layer\b/, '@layer', { chr: 99 }],
  [/@starting-style\b/, '@starting-style', { chr: 117 }],
  [/\bcolor-mix\(/, 'color-mix()', { chr: 111 }],
  [/\b(oklch|oklab|lch|lab|hwb)\(/, 'oklch() / oklab() / lch() / lab() / hwb()', { chr: 101 }],
  [/\baccent-color\s*:/, 'accent-color', { chr: 93 }],
  [/\d(dvh|svh|lvh|dvw|svw|lvw)\b/, 'the units dvh / svh / lvh …', { chr: 108 }],
  [/\boverflow(-[xy])?\s*:\s*clip\b/, 'overflow: clip', { chr: 90 }],
  [/\bscrollbar-gutter\s*:/, 'scrollbar-gutter', { chr: 94 }],
  [/\btext-wrap\s*:/, 'text-wrap', { chr: 114 }],
  [/\btext-decoration-thickness\s*:/, 'text-decoration-thickness', { chr: 89 }],
  [/\bsubgrid\b/, 'subgrid', { chr: 117 }],
  [/(^|[;{\s])(translate|rotate|scale)\s*:/, 'translate / rotate / scale as properties of their own', { chr: 104 }],
  [/@media[^{]*[<>]/, '@media (width >= …)', { chr: 104 }],
  [/\b(animation-timeline|view-transition-name)\s*:/, 'animation-timeline / view-transition-name', { chr: 111 }]
];
// CSS that scripts write into the page (selectors, style="…"): looked for in their texts
const TEXT_RULES = CSS_RULES.filter(r => /^(:has|@container|color-mix|oklch|accent-color|text-wrap|the units)/.test(r[1]));
const HTML_RULES = [
  [/<[^>]*\spopover\b/, 'the popover attribute', { chr: 114 }],
  [/<[^>]*\sinert\b/, 'the inert attribute', { chr: 102 }]
];

/* A script without its comments, texts ('' "" ``) and regular expressions – the lines stay where they are.
   -> { code, texts: [[line, text]], flags: [[line, flags]] } */
function strip(src) {
  const n = src.length, texts = [], flags = [], ends = [];
  let out = '', i = 0, line = 1, depth = 0;
  const put = s => { out += s; for (let k = 0; k < s.length; k++) if (s[k] === '\n') line++; };
  const last = () => { const m = /([A-Za-z_$][\w$]*|\S)\s*$/.exec(out.slice(-60)); return m ? m[1] : ''; };
  const reHere = () => { const t = last(); return !t || /^[(,=:[!&|?{};+\-*%<>~^]$/.test(t) || /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/.test(t); };
  const tpl = () => {   // inside a `…`: up to its end, or up to a ${ (what stands in there is script again)
    let s = '';
    const at = line;
    while (i < n) {
      const c = src[i];
      if (c === '\\') { s += src.substr(i, 2); i += 2; continue; }
      if (c === '`') { i++; texts.push([at, s]); put('`'); return; }
      if (c === '$' && src[i + 1] === '{') { i += 2; texts.push([at, s]); put('${'); ends.push(depth); depth++; return; }
      if (c === '\n') put('\n');
      s += c; i++;
    }
  };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { let e = src.indexOf('*/', i + 2); e = e < 0 ? n : e + 2; put(src.slice(i, e).replace(/[^\n]/g, '') || ' '); i = e; continue; }
    if (c === '"' || c === '\'') {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { s += src.substr(j, 2); j += 2; } else s += src[j++]; }
      texts.push([line, s]); put(c + c); i = j + 1; continue;
    }
    if (c === '`') { i++; put('`'); tpl(); continue; }
    if (c === '{') { depth++; put(c); i++; continue; }
    if (c === '}') {
      depth--; put(c); i++;
      if (ends.length && ends[ends.length - 1] === depth) { ends.pop(); tpl(); }
      continue;
    }
    if (c === '/' && reHere()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') {
        const ch = src[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '[') cls = true; else if (ch === ']') cls = false; else if (ch === '/' && !cls) break;
        j++;
      }
      const f = /^[a-z]*/.exec(src.slice(j + 1, j + 12))[0];
      flags.push([line, f]); put('/x/' + f.replace(/[^gimsuy]/g, '')); i = j + 1 + f.length; continue;
    }
    put(c); i++;
  }
  return { code: out, texts, flags };
}

function main() {
  const man = fs.readFileSync(path.join(EXT, 'CSXS', 'manifest.xml'), 'utf8');
  const m = /<RequiredRuntime\s+Name="CSXS"\s+Version="(\d+)/.exec(man);
  if (!m) throw new Error('CSXS/manifest.xml: no RequiredRuntime CSXS');
  const floor = CEPS[m[1]];
  if (!floor) throw new Error('CSXS/manifest.xml asks for CEP ' + m[1] + ' – this check knows CEP ' + Object.keys(CEPS).join(' and ') + ' (add it to CEPS)');
  const late = since => (since.chr && since.chr > floor.chr) || (since.node && since.node > floor.node);
  const when = since => since.chr ? 'Chromium ' + since.chr : 'Node ' + since.node;
  const found = [];
  let raw = [];   // the lines of the file as written: "old-ok" on a line = used on purpose
  const hold = (file, lineNo, text, rules) => {
    if (/\bold-ok\b/.test(raw[lineNo - 1] || '')) return;
    for (const r of rules) if (late(r[2]) && r[0].test(text)) found.push(file + ':' + lineNo + '  ' + r[1] + ' – only since ' + when(r[2]));
  };
  const lines = (file, text, rules) => text.split('\n').forEach((l, k) => hold(file, k + 1, l, rules));

  // the check checks itself first: every rule finds its own example, and an ordinary line finds nothing
  const sample = strip('const a = `x ${ b.at(-1) /* c */ } y`, r = /["\'`]\\/[/]/d, s = "c.at(1) // not a comment"; // d.at(2)\nlet q = a / 2 / r;');
  if (!/b\.at\(-1\)/.test(sample.code) || /c\.at|d\.at/.test(sample.code) || sample.flags.length !== 1 || sample.flags[0][1] !== 'd' || !/a \/ 2 \/ r/.test(sample.code)) {
    throw new Error('the reading of a script (strip) is broken:\n' + sample.code);
  }

  // every script of the panel, also the ones in folders below js/ (the parts of core.js)
  const js = [];
  (function walk(d, rel) { fs.readdirSync(d).sort().forEach(n => { const q = path.join(d, n); if (fs.statSync(q).isDirectory()) walk(q, rel + n + '/'); else if (/\.js$/.test(n)) js.push(rel + n); }); })(path.join(EXT, 'js'), '');
  for (const f of js) {
    const file = 'js/' + f, src = fs.readFileSync(path.join(EXT, 'js', ...f.split('/')), 'utf8');
    const s = strip(src);
    raw = src.split('\n');
    // read right? Without its texts a script still has to be a script
    try { new vm.Script(s.code, { filename: file }); } catch (e) {
      throw new Error(file + ' could not be read for this check (' + e.message + ', near line ' + ((/:(\d+)/.exec(String(e.stack).split('\n')[0]) || [])[1] || '?') + ') – tools/tests/test_oldest.js › strip() needs a look');
    }
    lines(file, s.code, JS_RULES);
    lines(file, src, RAW_RULES);
    s.texts.forEach(t => hold(file, t[0], t[1], TEXT_RULES));
    s.flags.forEach(t => {
      if (/\bold-ok\b/.test(raw[t[0] - 1] || '')) return;
      if (t[1].indexOf('d') >= 0 && floor.chr < 90) found.push(file + ':' + t[0] + '  a regular expression with the flag d – only since Chromium 90');
      if (t[1].indexOf('v') >= 0 && floor.chr < 112) found.push(file + ':' + t[0] + '  a regular expression with the flag v – only since Chromium 112');
    });
  }
  const cssDir = path.join(EXT, 'css');
  for (const f of fs.readdirSync(cssDir).filter(x => /\.css$/.test(x)).sort()) {
    const src = fs.readFileSync(path.join(cssDir, f), 'utf8'), css = src.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ''));
    raw = src.split('\n');
    lines('css/' + f, css, CSS_RULES);
  }
  const page = fs.readFileSync(path.join(EXT, 'index.html'), 'utf8'), html = page.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  raw = page.split('\n');
  lines('index.html', html, HTML_RULES.concat(TEXT_RULES));

  if (found.length) {
    console.error('FAIL The panel says it runs in After Effects ' + floor.ae + ' (CEP ' + m[1] + ' = Chromium ' + floor.chr + ', Node ' + floor.node + '), but uses what came later:\n  ' + found.join('\n  ') +
      '\n  Write it another way, or raise the oldest After Effects in CSXS/manifest.xml.');
    process.exit(1);
  }
  console.log('ok   nothing in ' + js.length + ' scripts, the CSS and index.html that CEP ' + m[1] + ' (Chromium ' + floor.chr + ', Node ' + floor.node + ') doesn\'t have – of the ' +
    (JS_RULES.length + RAW_RULES.length + CSS_RULES.length + HTML_RULES.length + 2) + ' things this check knows');
}

try { main(); } catch (e) { console.error('FAIL ' + (e && e.message || e)); process.exit(1); }
