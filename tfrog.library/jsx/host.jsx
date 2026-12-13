/*  Library (tfrog) — host.jsx (ExtendScript / ES3)
    Import, insert into the active comp, replace, presets, sorting the project, results of the tools. */

/* ---------- JSON (ExtendScript has none) ---------- */
function _tfQ(s) {
    s = String(s);
    var out = '"', i, c, code, h;
    for (i = 0; i < s.length; i++) {
        c = s.charAt(i);
        code = s.charCodeAt(i);
        if (c === '"') out += '\\"';
        else if (c === '\\') out += '\\\\';
        else if (code < 32 || code > 126) {
            h = code.toString(16);
            while (h.length < 4) h = '0' + h;
            out += '\\u' + h;
        } else out += c;
    }
    return out + '"';
}
function _tfJSON(v) {
    var t = typeof v, a, i, k;
    if (v === null || v === undefined) return 'null';
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return _tfQ(v);
    if (v instanceof Array) {
        a = [];
        for (i = 0; i < v.length; i++) a.push(_tfJSON(v[i]));
        return '[' + a.join(',') + ']';
    }
    a = [];
    for (k in v) { if (v.hasOwnProperty(k)) a.push(_tfQ(k) + ':' + _tfJSON(v[k])); }
    return '{' + a.join(',') + '}';
}
function _tfParse(s) { return eval('(' + s + ')'); }

/* ---------- Helpers ---------- */
function _tfNorm(p) {
    var s;
    try { s = String(new File(p).fsName); } catch (e) { s = String(p); }
    return s.replace(/\//g, '\\').toLowerCase();
}

function _tfActiveComp() {
    var c = app.project.activeItem;
    if (c && (c instanceof CompItem)) return c;
    try {
        if (app.activeViewer && app.activeViewer.type === ViewerType.VIEWER_COMPOSITION) {
            app.activeViewer.setActive();
            c = app.project.activeItem;
            if (c && (c instanceof CompItem)) return c;
        }
    } catch (e) {}
    return null;
}

function _tfChildFolder(parent, name) {
    var i, it, f;
    for (i = 1; i <= parent.numItems; i++) {
        it = parent.item(i);
        if ((it instanceof FolderItem) && it.name === name) return it;
    }
    f = app.project.items.addFolder(name);
    f.parentFolder = parent;
    return f;
}

/* Folders the panel creates carry a tag in their comment ("[lib:<id>]"). Renaming or moving such a folder in
   After Effects is respected: the next import finds it by its tag, not by its name. */
var _tfTags = null;
function _tfTagOf(it) {
    var m;
    try { m = /\[lib:([^\]]+)\]/.exec(String(it.comment || '')); } catch (e) { m = null; }
    return m ? m[1] : null;
}
function _tfTagMap() {
    var m = {}, items = app.project.items, i, it, t;
    for (i = 1; i <= items.length; i++) {
        it = items[i];
        if (!(it instanceof FolderItem)) continue;
        t = _tfTagOf(it);
        if (t && !m[t]) m[t] = it;
    }
    return m;
}
function _tfSetTag(f, id) {
    var c = '';
    try { c = String(f.comment || ''); } catch (e) {}
    c = c.replace(/\s*\[lib:[^\]]+\]/g, '');
    try { f.comment = (c ? c + ' ' : '') + '[lib:' + id + ']'; } catch (e2) {}
}
// one level: tagged folder (wherever it is now) > folder with that name in parent > new folder
function _tfLevel(parent, seg, apply) {
    var name = (typeof seg === 'string') ? seg : String(seg.n), id = (typeof seg === 'string') ? null : seg.id, f = null, i, it;
    if (id) {
        if (!_tfTags) _tfTags = _tfTagMap();
        f = _tfTags[id] || null;
        if (f) {
            try { if (f.parentFolder === undefined) f = null; } catch (e0) { f = null; } // deleted meanwhile
        }
        if (f && apply) {
            if (f.name !== name) { try { f.name = name; } catch (e1) {} }
            if (f.parentFolder !== parent) { try { f.parentFolder = parent; } catch (e2) {} }
        }
        if (f) return f;
    }
    for (i = 1; i <= parent.numItems; i++) {
        it = parent.item(i);
        if ((it instanceof FolderItem) && it.name === name && (!id || !_tfTagOf(it) || _tfTagOf(it) === id)) { f = it; break; }
    }
    if (!f) {
        f = app.project.items.addFolder(name);
        f.parentFolder = parent;
    }
    if (id) { _tfSetTag(f, id); if (_tfTags) _tfTags[id] = f; }
    return f;
}

function _tfTargetFolder(opts, rel, segs, apply) {
    var f, i;
    // own structure from the panel: list of folders below the project root ([] = project root)
    if (segs && (segs instanceof Array)) {
        f = app.project.rootFolder;
        for (i = 0; i < segs.length; i++) { if (segs[i]) f = _tfLevel(f, segs[i], apply); }
        return f;
    }
    return app.project.rootFolder;
}

function _tfFootageMap() {
    var m = {}, items = app.project.items, i, it, f, k;
    for (i = 1; i <= items.length; i++) {
        it = items[i];
        if (!(it instanceof FootageItem)) continue;
        f = null;
        try { f = it.file; } catch (e) {}
        if (!f) continue;
        k = _tfNorm(f.fsName);
        if (!m[k]) m[k] = [];
        m[k].push(it);
    }
    return m;
}

// an item already in the project for this file – but only of the same kind: a still of a sequence's first frame
// (e.g. imported before the frames counted as a sequence) is not the sequence
function _tfSameKind(it, a) {
    var still = true;
    if (a.type !== 'sequence' && a.type !== 'image') return true;
    try { still = it.mainSource.isStill; } catch (e) { return true; }
    return a.type === 'sequence' ? !still : still;
}

function _tfImport(a, opts, map) {
    var key = _tfNorm(a.path), list = map[key], f, io, item, i;
    if (list) for (i = 0; i < list.length; i++) { if (_tfSameKind(list[i], a)) return { item: list[i], reused: true }; }
    f = new File(a.path);
    if (!f.exists) throw new Error("File not found: " + a.path);
    io = new ImportOptions(f);
    if (a.type === 'project') {
        io.importAs = ImportAsType.PROJECT;
    } else {
        try { if (io.canImportAs(ImportAsType.FOOTAGE)) io.importAs = ImportAsType.FOOTAGE; } catch (e1) {}
        // numbers missing in between (renders on twos, "always detect"): the frames follow each other in the order
        // of their names – no placeholders for the missing ones
        if (a.type === 'sequence') { io.sequence = true; io.forceAlphabetical = !!a.gaps; }
    }
    item = app.project.importFile(io);
    try { item.parentFolder = _tfTargetFolder(opts, a.folder, a.segs); } catch (e2) {}
    if (a.itemName) { try { item.name = a.itemName; } catch (e3) {} }
    // an image sequence comes in with the frame rate from AE's preferences (Import > Sequence Footage, 30 by default):
    // with a frame rate set in the panel (folder settings, or Settings > After Effects) it gets that one
    if (a.type === 'sequence' && a.fps > 0) { try { item.mainSource.conformFrameRate = a.fps; } catch (e4) {} }
    _tfInterpret(item, a);
    if (item instanceof FootageItem) {
        if (!map[key]) map[key] = [];
        map[key].push(item);
    }
    return { item: item, reused: false };
}

// folder settings that are part of how After Effects reads the file (Interpret Footage): alpha and loops.
// Only for footage that was imported just now – what is in the project already stays as it was set there.
function _tfInterpret(item, a) {
    var ms, n;
    if (!(item instanceof FootageItem)) return;
    try { ms = item.mainSource; } catch (e) { return; }
    if (a.alpha) {
        try {
            if (ms.hasAlpha) {
                if (a.alpha === 'straight') ms.alphaMode = AlphaMode.STRAIGHT;
                else if (a.alpha === 'premul') ms.alphaMode = AlphaMode.PREMULTIPLIED;
                else if (a.alpha === 'ignore') ms.alphaMode = AlphaMode.IGNORE;
            }
        } catch (e1) {}
    }
    n = parseInt(a.loop, 10);
    if (n > 1) { try { if (!ms.isStill) ms.loop = Math.min(9999, n); } catch (e2) {} }
}

function _tfBlend(name) {
    var k = String(name).toUpperCase().replace(/[\s\-]/g, '_'), v;
    try { v = BlendingMode[k]; } catch (e) { return null; }
    return (v === undefined || v === null) ? null : v;
}

function _tfFit(layer, comp, item, mode) {
    var w, h, rx, ry, s, sc, v;
    if (!mode || mode === 'none' || !item.width || !item.height) return;
    w = item.width * (item.pixelAspect || 1) / (comp.pixelAspect || 1);
    h = item.height;
    rx = comp.width / w * 100;
    ry = comp.height / h * 100;
    if (mode === 'contain') s = Math.min(rx, ry);
    else if (mode === 'cover') s = Math.max(rx, ry);
    else if (mode === 'width') s = rx;
    else if (mode === 'height') s = ry;
    else return;
    try {
        sc = layer.property("ADBE Transform Group").property("ADBE Scale");
        v = sc.value;
        v[0] = s; v[1] = s;
        sc.setValue(v);
    } catch (e) {}
}

function _tfStyle(layer, comp, item, a) {
    var bm, op;
    if (a.blend && a.blend !== 'normal') {
        bm = _tfBlend(a.blend);
        if (bm !== null) { try { layer.blendingMode = bm; } catch (e) {} }
    }
    if (a.fit && a.fit !== 'none') _tfFit(layer, comp, item, a.fit);
    op = parseFloat(a.opacity);
    if (op >= 0 && op < 100) { try { layer.property("ADBE Transform Group").property("ADBE Opacity").setValue(op); } catch (e2) {} }
}

// In/Out set in the panel: only that part of the clip is on the timeline, starting at t
function _tfTrim(L, item, a, t) {
    var a0 = parseFloat(a.tin), b0 = parseFloat(a.tout), still = false;
    if (!(b0 > a0) || !(a0 >= 0)) return false;
    try { still = (item instanceof FootageItem) && item.mainSource.isStill; } catch (e) {}
    if (still) return false;
    try {
        if (item.duration > 0) b0 = Math.min(b0, item.duration);
        if (!(b0 > a0)) return false;
        L.startTime = t - a0;
        L.inPoint = t;
        L.outPoint = t + (b0 - a0);
        return true;
    } catch (e2) { return false; }
}

// folder setting "until the end of the comp": the layer lasts from where it starts to the comp's end – footage
// that is shorter is looped (Interpret Footage > Loop), so it plays again and again until there
function _tfFill(L, comp, item) {
    var need, still = false, ms, n;
    try {
        need = comp.duration - L.inPoint;
        if (!(need > 0)) return;
        try { ms = item.mainSource; still = ms.isStill; } catch (e) { ms = null; }
        if (ms && !still && item.duration > 0 && (L.outPoint - L.inPoint) < need - comp.frameDuration / 2) {
            n = Math.ceil((need + (L.inPoint - L.startTime)) / (item.duration / Math.max(1, ms.loop)));
            if (n > ms.loop) ms.loop = Math.min(9999, n);
        }
        L.outPoint = comp.duration;
    } catch (e2) {}
}

/* "As long as the selected layer": the new layer lies exactly over what was selected in the comp – from where the
   (first) selected layer starts to where the (last) one ends. Footage that is shorter is looped until there. */
function _tfSelSpan(comp) {
    var sel, i, a = null, b = null;
    try {
        sel = comp.selectedLayers;
        for (i = 0; i < sel.length; i++) {
            if (a === null || sel[i].inPoint < a) a = sel[i].inPoint;
            if (b === null || sel[i].outPoint > b) b = sel[i].outPoint;
        }
    } catch (e) { return null; }
    return (a !== null && b > a) ? { a: a, b: b } : null;
}
function _tfSpan(L, comp, item, sp) {
    var need = sp.b - sp.a, still = false, ms = null, n;
    try {
        try { ms = item.mainSource; still = ms.isStill; } catch (e) { ms = null; }
        if (ms && !still && item.duration > 0 && item.duration < need - comp.frameDuration / 2) {
            n = Math.ceil(need / (item.duration / Math.max(1, ms.loop)));
            if (n > ms.loop) ms.loop = Math.min(9999, n);
        }
        if (!still) L.startTime = sp.a;
        if (sp.a >= L.outPoint) { L.outPoint = sp.b; L.inPoint = sp.a; }
        else { L.inPoint = sp.a; L.outPoint = sp.b; }
        return true;
    } catch (e2) { return false; }
}
/* What a layer gets right when it comes in (folder setting "Effect"): an animation preset (.ffx), or a key for a
   green / blue screen – Keylight with its Screen Colour set to the colour the panel found in the clip.
   a.fx: { ffx: path } | { key: [r, g, b] (0..1) } */
function _tfLayerFx(L, a, r) {
    var fx, f, i, p, done = false;
    if (!a.fx) return;
    try {
        if (a.fx.ffx) {
            f = new File(a.fx.ffx);
            if (!f.exists) { r.msgs.push(a.name + ": the preset " + decodeURI(f.name) + " is not there any more"); return; }
            // (applyPreset works on the selected layers – this one alone for the moment)
            _tfOnly(L);
            L.applyPreset(f);
            r.fx = (r.fx || 0) + 1;
            return;
        }
        if (a.fx.key) {
            fx = null;
            try { fx = L.property("ADBE Effect Parade").addProperty("Keylight 906"); } catch (e1) { fx = null; }
            if (!fx) { r.msgs.push(a.name + ": Keylight is not there in this After Effects - not keyed"); return; }
            // Screen Colour: by its name, else the first colour of the effect
            try { p = fx.property("Screen Colour"); if (p) { p.setValue([a.fx.key[0], a.fx.key[1], a.fx.key[2], 1]); done = true; } } catch (e2) { done = false; }
            if (!done) {
                for (i = 1; i <= fx.numProperties && !done; i++) {
                    try { p = fx.property(i); if (p.propertyValueType === PropertyValueType.COLOR) { p.setValue([a.fx.key[0], a.fx.key[1], a.fx.key[2], 1]); done = true; } } catch (e3) {}
                }
            }
            if (!done) r.msgs.push(a.name + ": Keylight is on the layer - pick its Screen Colour yourself");
            r.fx = (r.fx || 0) + 1;
        }
    } catch (e) { r.msgs.push(a.name + ": " + e.toString()); }
}
function _tfOnly(L) {
    var sl, k;
    try {
        sl = L.containingComp.selectedLayers;
        for (k = 0; k < sl.length; k++) sl[k].selected = false;
        L.selected = true;
    } catch (e) {}
}
function _tfAddLayer(comp, item, a, opts, target, at) {
    var L = comp.layers.add(item), t, still = false, fd, n, seqMode = (at !== undefined && at !== null);
    if (a.fill === 'layer' && opts._span && !seqMode && !(parseFloat(a.tout) > parseFloat(a.tin)) && _tfSpan(L, comp, item, opts._span)) {
        // over the selected layer(s), as long as they are
    } else if (_tfTrim(L, item, a, seqMode ? at : (opts.atPlayhead ? comp.time : 0))) {
        // only the part between In and Out, where the layer would have started
    } else if (seqMode) {
        // "one after another": this layer starts where the previous one ends
        try { L.startTime = at - (L.inPoint - L.startTime); } catch (e4) {}
        // a still image has no length of its own – After Effects makes it as long as the comp, so the next one would
        // start at the end of the comp. It gets the length from the settings (whole frames of the comp).
        try {
            if (opts.still > 0 && (item instanceof FootageItem) && item.mainSource.isStill) {
                fd = comp.frameDuration;
                n = Math.max(1, Math.round(opts.still / fd));
                L.outPoint = L.inPoint + n * fd;
            }
        } catch (e5) {}
    } else if (opts.atPlayhead) {
        t = comp.time;
        try { still = (item instanceof FootageItem) && item.mainSource.isStill; } catch (e) {}
        try {
            if (still) { if (t < L.outPoint - comp.frameDuration) L.inPoint = t; }
            else L.startTime = t;
        } catch (e2) {}
    }
    if (a.fill === true && !seqMode && !(parseFloat(a.tout) > parseFloat(a.tin))) _tfFill(L, comp, item);
    if (target) { try { L.moveBefore(target); } catch (e3) {} }
    _tfStyle(L, comp, item, a);
    return L;
}

/* Audio tracks: After Effects plays only the first audio track of a file. For another track the panel hands over
   a WAV of it - it goes right under the video layer with the same timing, and the video's own sound is muted. */
/* Labels: the panel's colors are AE's 16 label colors. Names and colors come from AE's preferences
   (Preferences > Labels) - when that can't be read, the panel keeps AE's default colors. */
// AE keeps a label color as 4 raw bytes (alpha, red, green, blue) – read as Windows-1252 text, so characters
// like "ž" have to go back to their byte (158). Some AE versions give hex text ("FFB53838") – that works too.
var _TF_CP1252 = { 338: 140, 339: 156, 352: 138, 353: 154, 376: 159, 381: 142, 382: 158, 402: 131, 710: 136, 732: 152, 8211: 150, 8212: 151,
    8216: 145, 8217: 146, 8218: 130, 8220: 147, 8221: 148, 8222: 132, 8224: 134, 8225: 135, 8226: 149, 8230: 133, 8240: 137, 8249: 139,
    8250: 155, 8364: 128, 8482: 153 };
function _tfLabelHex(c) {
    var s = String(c || "").replace(/^"([0-9a-fA-F]{6}|[0-9a-fA-F]{8})"$/, "$1"), j, b, h = "", t;
    if (/^[0-9a-fA-F]{8}$/.test(s) || /^[0-9a-fA-F]{6}$/.test(s)) return "#" + s.slice(s.length - 6).toLowerCase();
    if (s.length < 3) return "";
    t = s.slice(s.length - 3); // the last 3 bytes: red, green, blue
    for (j = 0; j < 3; j++) {
        b = t.charCodeAt(j);
        if (b > 255) b = _TF_CP1252[b];
        if (b === undefined || b === null || b > 255 || b === 65533) return "";
        h += (b < 16 ? "0" : "") + b.toString(16);
    }
    return "#" + h.toLowerCase();
}
function tfLib_labels() {
    var out = [], i, c, n, enc = $.appEncoding;
    try { $.appEncoding = "CP1252"; } catch (e0) {}
    try {
        for (i = 1; i <= 16; i++) {
            c = ""; n = "";
            try { c = app.preferences.getPrefAsString("Label Preference Color Section 5", "Label Color ID 2 # " + i, PREFType.PREF_Type_MACHINE_INDEPENDENT); } catch (e) {
                try { c = app.preferences.getPrefAsString("Label Preference Color Section 5", "Label Color ID 2 # " + i); } catch (e1) {}
            }
            try { n = app.preferences.getPrefAsString("Label Preference Text Section 7", "Label Text ID 2 # " + i, PREFType.PREF_Type_MACHINE_INDEPENDENT); } catch (e2) {
                try { n = app.preferences.getPrefAsString("Label Preference Text Section 7", "Label Text ID 2 # " + i); } catch (e3) {}
            }
            out.push({ n: i, color: _tfLabelHex(c), name: String(n || "").replace(/^"|"$/g, "") });
        }
    } finally {
        try { $.appEncoding = enc; } catch (e4) {}
    }
    return _tfJSON({ ok: true, labels: out });
}

// a layer gets the clip's / folder's label – and so does its footage in the Project panel when it was imported just
// now (fresh). After Effects gives every new footage item a label of its own (Preferences > Labels > Label Defaults),
// so "has no label yet" was almost never true and the footage kept that one. Footage that was in the project before
// keeps the label it has there, unless it has none.
function _tfLabel(L, item, n, fresh) {
    if (!n) return;
    try { L.label = n; } catch (e) {}
    try { if (item && (fresh || !item.label)) item.label = n; } catch (e2) {}
}

// the asset with the copy of the clip whose first audio track is the picked one (one layer in AE)
function _tfWithClip(a) {
    var b = {}, k;
    for (k in a) { if (a.hasOwnProperty(k)) b[k] = a[k]; }
    b.path = a.track.clip;
    b.itemName = a.track.itemName || null;
    b.track = null;
    return b;
}

function _tfWavItem(wav, map, fold, nm) {
    var k = _tfNorm(wav), it, f;
    if (map[k] && map[k].length) return map[k][0];
    f = new File(wav);
    if (!f.exists) throw new Error("File not found: " + wav);
    it = app.project.importFile(new ImportOptions(f));
    try { if (fold) it.parentFolder = fold; } catch (e) {}
    try { if (nm) it.name = nm; } catch (e2) {}
    if (!map[k]) map[k] = [];
    map[k].push(it);
    return it;
}

function _tfTrackUnder(comp, V, item, label) {
    var L = comp.layers.add(item);
    try { if (V.stretch !== 100) L.stretch = V.stretch; } catch (e0) {}
    L.startTime = V.startTime;
    L.inPoint = V.inPoint;
    L.outPoint = V.outPoint;
    L.moveAfter(V);
    try { L.name = V.name + " \u00B7 " + label; } catch (e1) {}
    try { L.label = V.label; } catch (e2) {}
    try { V.audioEnabled = false; } catch (e3) {}
    return L;
}

function _tfApplyPreset(a, comp, r) {
    var sel, f, i, n = 0;
    if (!comp) { r.msgs.push(a.name + ": no active composition"); return 0; }
    sel = comp.selectedLayers;
    if (!sel.length) { r.msgs.push(a.name + ": select layers first"); return 0; }
    f = new File(a.path);
    for (i = 0; i < sel.length; i++) {
        try { sel[i].applyPreset(f); n++; } catch (e) { r.msgs.push(sel[i].name + ": " + e.toString()); }
    }
    return n;
}

/* ---------- API for the panel ---------- */
var TFLIB_HOST_VERSION = "2.2.0";
function tfLib_ping() {
    return _tfJSON({ ok: true, ae: app.version, host: TFLIB_HOST_VERSION });
}

/* The same clip in several sizes (a.vars: [{ path, name, w, h }]): the smallest one that doesn't have to be scaled
   up in this comp – a 4K file is not put into a 1080p comp when there is a 1080p one – else the biggest.
   "Not scaled up" follows the folder's Scale setting: to cover the comp both sides have to be big enough, else one. */
function _tfPickVar(a, comp) {
    var i, v, best = null, big = null, b, k, okW, okH, ok;
    if (!a.vars || !a.vars.length || !comp || (a.track && a.track.clip)) return a;
    for (i = 0; i < a.vars.length; i++) {
        v = a.vars[i];
        if (!(v.h > 0) || !(v.w > 0)) continue;
        if (!big || v.w * v.h > big.w * big.h) big = v;
        okW = v.w >= comp.width - 1;
        okH = v.h >= comp.height - 1;
        ok = a.fit === 'cover' ? (okW && okH) : a.fit === 'width' ? okW : a.fit === 'height' ? okH : (okW || okH);
        if (ok && (!best || v.w * v.h < best.w * best.h)) best = v;
    }
    v = best || big;
    if (!v || _tfNorm(v.path) === _tfNorm(a.path)) return a;
    b = {};
    for (k in a) { if (a.hasOwnProperty(k)) b[k] = a[k]; }
    b.path = v.path;
    if (v.name) b.name = v.name;
    b.picked = true;
    return b;
}
/* mode: insert | import | replace */
function tfLib_insert(json) {
    _tfTags = null;
    var r = { ok: true, added: 0, imported: 0, reused: 0, replaced: 0, applied: 0, tracks: 0, fused: 0, msgs: [] };
    var p, opts, mode, assets, map, comp, target, sel, i, j, k, a, res, added, sl, a0, res0, Lq, La;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    opts = p.opts || {};
    mode = p.mode || 'insert';
    assets = p.assets || [];

    app.beginUndoGroup("Library");
    try {
        map = _tfFootageMap();
        comp = (mode === 'import') ? null : _tfActiveComp();

        if (mode === 'replace') {
            if (!comp) throw new Error("No active composition.");
            sel = comp.selectedLayers;
            if (!sel.length) throw new Error("No layers selected.");
            a0 = assets[0];
            if (!a0 || a0.type === 'preset' || a0.type === 'project') throw new Error("This asset can't replace a layer.");
            a0 = _tfPickVar(a0, comp);
            if (a0.track && a0.track.clip) { a0 = _tfWithClip(a0); r.fused++; }
            r.label = a0.label || 0;
            res0 = _tfImport(a0, opts, map);
            if (res0.reused) r.reused++; else r.imported++;
            for (i = 0; i < sel.length; i++) {
                Lq = sel[i];
                try {
                    if (Lq.source) { Lq.replaceSource(res0.item, true); r.replaced++; _tfLabel(Lq, res0.item, a0.label, !res0.reused); }
                } catch (e1) { r.msgs.push(Lq.name + ": " + e1.toString()); }
            }
        } else {
            if (mode !== 'import' && !comp) r.msgs.push("No active composition - imported only.");
            target = null;
            // what is selected in the comp now – adding a layer changes it
            opts._span = comp ? _tfSelSpan(comp) : null;
            if (comp && (opts.aboveSelection || opts.over)) {
                sel = comp.selectedLayers;
                for (i = 0; i < sel.length; i++) { if (!target || sel[i].index < target.index) target = sel[i]; }
            }
            if (opts.over && !opts._span) r.msgs.push("No layer selected in the comp - added as usual");
            added = [];
            var seqT = (comp && opts.sequence) ? comp.time : null, prev = null, Ln;
            for (j = 0; j < assets.length; j++) {
                a = assets[j];
                try {
                    if (a.type === 'preset') {
                        if (mode !== 'import') r.applied += _tfApplyPreset(a, comp, r);
                        continue;
                    }
                    a = _tfPickVar(a, comp);
                    if (a.picked) r.sized = (r.sized || 0) + 1;
                    if (a.track && a.track.clip) { a = _tfWithClip(a); r.fused++; }
                    res = _tfImport(a, opts, map);
                    if (res.reused) r.reused++; else r.imported++;
                    if (comp && a.type !== 'project' && ((res.item instanceof FootageItem) || (res.item instanceof CompItem))) {
                        Ln = _tfAddLayer(comp, res.item, a, opts, prev ? null : target, seqT);
                        if (seqT !== null) {
                            if (prev) { try { Ln.moveAfter(prev); } catch (e5) {} } // first clip on top, the next ones below
                            seqT = Ln.outPoint;
                            prev = Ln;
                        }
                        added.push(Ln);
                        r.added++;
                        _tfLabel(Ln, res.item, a.label, !res.reused);
                        _tfLayerFx(Ln, a, r);
                        if (a.track && a.track.wav) {
                            try {
                                La = _tfTrackUnder(comp, Ln, _tfWavItem(a.track.wav, map, _tfTargetFolder(opts, a.folder, a.segs), a.name + " \u00B7 " + a.track.label), a.track.label);
                                added.push(La);
                                r.tracks++;
                                if (seqT !== null) prev = La;
                            } catch (e6) { r.msgs.push(a.name + ": audio track - " + e6.toString()); }
                        }
                    }
                } catch (e2) { r.msgs.push(a.name + ": " + e2.toString()); }
            }
            if (added.length) {
                sl = comp.selectedLayers;
                for (k = 0; k < sl.length; k++) sl[k].selected = false;
                for (k = 0; k < added.length; k++) added[k].selected = true;
            }
        }
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* Footage in the project that comes from files (for "Sort imported items now") */
function tfLib_footage() {
    var out = [], items = app.project.items, i, it, f;
    try {
        for (i = 1; i <= items.length; i++) {
            it = items[i];
            if (!(it instanceof FootageItem)) continue;
            f = null;
            try { f = it.file; } catch (e1) {}
            if (!f) continue;
            out.push({ id: it.id, path: String(f.fsName) });
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, items: out });
}

/* The project in one pass: its footage files and the panel's (tagged) folders. { sig } from the last answer:
   when the project hasn't changed since (Project.revision goes up with every change), only { same: true } comes back.
   { lazy, n, f }: the revision goes up with everything done in After Effects, so while you work every look would be
   a full pass. A lazy look (the mouse moves over the panel) only asks whether items came or went: same number of
   items (n) in the same project file (f) as at the last full pass -> { same: true } without going through them.
   The panel asks without "lazy" when it gets the focus, after it added something and every 20 seconds at most. */
function tfLib_project(json) {
    var p = {}, rev = null, f = '', sig = null, n = null, out, items, i, it, fl, t, st;
    try { p = _tfParse(json) || {}; } catch (e0) { p = {}; }
    try { rev = app.project.revision; } catch (e1) { rev = null; }
    try { f = app.project.file ? String(app.project.file.fsName) : ''; } catch (e2) { f = ''; }
    try { n = app.project.numItems; } catch (e6) { n = null; }
    if (rev !== null && rev !== undefined && n !== null) sig = String(rev) + '|' + n + '|' + f;
    if (sig !== null && p.sig === sig) return _tfJSON({ ok: true, same: true, sig: sig, n: n, f: f });
    if (p.lazy && n !== null && p.n === n && p.f === f) return _tfJSON({ ok: true, same: true, lazy: true });
    out = { ok: true, sig: sig, n: n, f: f, footage: [], tagged: [] };
    try {
        items = app.project.items;
        for (i = 1; i <= items.length; i++) {
            it = items[i];
            if (it instanceof FootageItem) {
                fl = null;
                try { fl = it.file; } catch (e4) {}
                if (fl) { st = true; try { st = it.mainSource.isStill; } catch (e5) {} out.footage.push({ id: it.id, path: String(fl.fsName), still: st }); }
            } else if (it instanceof FolderItem) {
                t = _tfTagOf(it);
                if (t) out.tagged.push({ id: t, name: it.name });
            }
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON(out);
}

/* Move project items into folders: [{ id, segs: [...] }]; empty folders left behind are removed */
function tfLib_organize(json) {
    _tfTags = null;
    var p, r = { ok: true, moved: 0, removed: 0 }, byId = {}, items, i, it, m, olds = [], f, k, list;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: Sort imported items");
    try {
        p.items = p.items || [];
        for (i = 0; i < p.items.length; i++) byId[String(p.items[i].id)] = p.items[i].segs;
        // folder names changed in the panel (only in AE)
        if (p.rename && p.rename.length) {
            if (!_tfTags) _tfTags = _tfTagMap();
            for (i = 0; i < p.rename.length; i++) {
                f = _tfTags[p.rename[i].id];
                if (f && f.name !== p.rename[i].name) { try { f.name = String(p.rename[i].name); r.renamed = (r.renamed || 0) + 1; } catch (e3) {} }
            }
        }
        // collect first, move then: moving an item (or making a folder) changes the order of the project's item
        // list, so walking it by number while moving could skip items
        items = app.project.items;
        list = [];
        for (i = 1; i <= items.length; i++) {
            it = items[i];
            if (byId.hasOwnProperty(String(it.id))) list.push(it);
        }
        for (i = 0; i < list.length; i++) {
            it = list[i];
            f = _tfTargetFolder({}, '', byId[String(it.id)], p.apply === true);
            if (it.parentFolder !== f) {
                if (it.parentFolder !== app.project.rootFolder) olds.push(it.parentFolder);
                it.parentFolder = f;
                r.moved++;
            }
        }
        // remove folders that became empty (and their empty parents)
        for (k = 0; k < olds.length; k++) {
            f = olds[k];
            while (f && f !== app.project.rootFolder) {
                m = null;
                try { if (f.numItems === 0) { m = f.parentFolder; f.remove(); r.removed++; } } catch (e2) { m = null; }
                f = m;
            }
        }
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* Names of the folders the panel made (so renames done in After Effects show up in the panel's structure editor) */
function tfLib_tagged() {
    var out = [], items, i, it, t;
    try {
        items = app.project.items;
        for (i = 1; i <= items.length; i++) {
            it = items[i];
            if (!(it instanceof FolderItem)) continue;
            t = _tfTagOf(it);
            if (t) out.push({ id: t, name: it.name });
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, items: out });
}

/* ---------- Tools (upscale, depth map, sound in space) ---------- */
function _tfSrcInfo(it, o) {
    o.path = String(it.file.fsName);
    o.name = it.name;
    o.item = it.id;
    try { o.w = it.width; o.h = it.height; } catch (e1) {}
    try { o.video = it.hasVideo; o.audio = it.hasAudio; } catch (e2) {}
    try { o.dur = it.duration; } catch (e3) {}
    try { o.still = it.mainSource.isStill; } catch (e4) { o.still = false; }
    try { o.fps = it.mainSource.conformFrameRate || it.frameRate; } catch (e5) {}
    return o;
}
// a pre-comp as something to work on: it has no file – tfLib_renderComp renders it when a tool starts
function _tfCompSrc(c, o) {
    o.kind = 'comp';
    o.name = c.name;
    o.item = c.id;
    try { o.w = c.width; o.h = c.height; o.dur = c.duration; o.fps = c.frameRate; } catch (e1) {}
    o.video = true;
    o.audio = false;
    o.still = false;
    try { o.proj = app.project.file ? String(app.project.file.fsName) : ''; } catch (e2) { o.proj = ''; }
    return o;
}
/* What to work on: the selected layers of the active comp (their files – or, for a pre-comp layer, the pre-comp),
   else footage or comps selected in the Project panel (not the comp that is open: that would be the whole edit) */
function tfLib_toolSources() {
    var out = [], comp = _tfActiveComp(), sel, i, L, src, o;
    try {
        if (comp) {
            sel = comp.selectedLayers;
            for (i = 0; i < sel.length; i++) {
                L = sel[i];
                src = null;
                try { src = L.source; } catch (e1) {}
                if (!src) continue;
                if (src instanceof CompItem) o = _tfCompSrc(src, { comp: comp.id, layer: L.index, layerName: L.name });
                else {
                    if (!(src instanceof FootageItem)) continue;
                    try { if (!src.file) continue; } catch (e2) { continue; }
                    o = _tfSrcInfo(src, { comp: comp.id, layer: L.index, layerName: L.name });
                }
                try { o.lid = L.id; } catch (e3) {}
                // the part of the file the layer shows (slow motion renders only that part)
                try { o.lin = L.inPoint; o.lout = L.outPoint; o.lst = L.startTime; o.lsx = L.stretch; o.remap = !!L.timeRemapEnabled; o.cfps = comp.frameRate; } catch (e6) {}
                out.push(o);
            }
        }
        if (!out.length) {
            sel = app.project.selection;
            for (i = 0; i < sel.length; i++) {
                src = sel[i];
                if (src instanceof CompItem) { if (!comp || src.id !== comp.id) out.push(_tfCompSrc(src, {})); continue; }
                if (!(src instanceof FootageItem)) continue;
                try { if (!src.file) continue; } catch (e4) { continue; }
                out.push(_tfSrcInfo(src, {}));
            }
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, items: out });
}
/* ---------- A pre-comp as a file: rendered with the render queue ----------
   The tools (upscale, depth map, slow motion) read files. A pre-comp is rendered into a folder of its own first –
   only the part that is asked for – with an output module template: the one that is named, else "High Quality" /
   "Lossless" where After Effects has them under those names, else the one a new render queue item starts with
   (After Effects' own default – the template names are in the language After Effects runs in).
   What already waits in the render queue is not rendered along: it is switched off for the moment and on again after. */
function _tfHas(list, name) {
    var i;
    if (!list) return false;
    for (i = 0; i < list.length; i++) { if (String(list[i]) === name) return true; }
    return false;
}
// seconds of a comp -> the time the render queue counts in (it may start at the comp's start timecode)
function _tfRqTime(c, rqi, t) {
    var dst = 0, d, was;
    try { dst = c.displayStartTime || 0; } catch (e1) { dst = 0; }
    if (!dst) return t;
    try {
        d = rqi.timeSpanStart;
        was = c.workAreaStart;
        if (Math.abs(d - dst) < 0.0005 || Math.abs(d - (was + dst)) < 0.0005) return t + dst;
    } catch (e2) {}
    return t;
}
// the output module templates a pre-comp can be rendered with (and the one a new item starts with)
function tfLib_renderTemplates(json) {
    var p, c, rqi = null, om, list, out = [], i, def = '';
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    try {
        c = _tfItemById(p.item);
        if (!c || !(c instanceof CompItem)) return _tfJSON({ ok: false, error: "The pre-comp is not in the project any more." });
        rqi = app.project.renderQueue.items.add(c);
        om = rqi.outputModule(1);
        try { def = String(om.name); } catch (e1) {}
        list = om.templates;
        for (i = 0; i < list.length; i++) { if (String(list[i]).indexOf("_HIDDEN") !== 0) out.push(String(list[i])); }
    } catch (e) {
        try { if (rqi) rqi.remove(); } catch (e2) {}
        return _tfJSON({ ok: false, error: e.toString() });
    }
    try { rqi.remove(); } catch (e3) {}
    return _tfJSON({ ok: true, templates: out, def: def });
}
/* { item: comp id, from, dur (0 = the whole comp), dir: an empty folder for the file, tpl: template name or '' }
   -> { ok, path, tpl, from, dur, fps } */
function tfLib_renderComp(json) {
    var p, c, rq, rqi = null, om, i, it, held = [], r = { ok: false }, list, want, ext = '', f, k, nm, folder, files, best = null, n = 0, from, dur, err = null;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    try {
        c = _tfItemById(p.item);
        if (!c || !(c instanceof CompItem)) return _tfJSON({ ok: false, error: "The pre-comp is not in the project any more." });
        folder = new Folder(p.dir);
        if (!folder.exists && !folder.create()) return _tfJSON({ ok: false, error: "Could not make the folder " + p.dir });
        rq = app.project.renderQueue;
        for (i = 1; i <= rq.numItems; i++) {
            it = rq.item(i);
            try { if (it.render) { it.render = false; held.push(i); } } catch (e1) {}
        }
        rqi = rq.items.add(c);
        // the part: counted from the start of the comp (a new item starts with the work area)
        from = p.dur > 0 ? Math.max(0, p.from || 0) : 0;
        dur = p.dur > 0 ? Math.min(p.dur, c.duration - from) : c.duration;
        if (!(dur > 0)) throw new Error("Nothing to render (" + c.name + ")");
        k = _tfRqTime(c, rqi, from);
        rqi.timeSpanStart = k;
        rqi.timeSpanDuration = dur;
        om = rqi.outputModule(1);
        list = om.templates;
        want = p.tpl && _tfHas(list, p.tpl) ? p.tpl : _tfHas(list, "High Quality") ? "High Quality" : _tfHas(list, "Lossless") ? "Lossless" : '';
        if (p.tpl && want !== p.tpl) r.note = "The output template \u201C" + p.tpl + "\u201D is not there any more";
        if (want) om.applyTemplate(want);
        try { r.tpl = String(om.name); } catch (e2) { r.tpl = want; }
        // the file: named by us, with the ending the template gives it
        try {
            f = om.file;
            if (f) {
                nm = decodeURI(String(f.name));
                if (nm.indexOf("[#") >= 0) throw new Error("SEQ");
                k = nm.lastIndexOf(".");
                if (k > 0) ext = nm.slice(k);
            }
        } catch (e3) { if (String(e3.message) === "SEQ") throw new Error("The output template \u201C" + r.tpl + "\u201D makes an image sequence \u2013 choose one that makes a movie (Tools \u203A Output \u203A Pre-comp)"); }
        om.file = new File(folder.fsName + "/pre" + ext);
        try { app.beginSuppressDialogs(); } catch (e4) {}
        try { rq.render(); } catch (e5) { err = e5; }
        try { app.endSuppressDialogs(false); } catch (e6) {}
        if (err) throw err;
        try { if (rqi.status !== RQItemStatus.DONE) throw new Error("STOP"); } catch (e7) { if (String(e7.message) === "STOP") throw new Error("After Effects did not finish rendering \u201C" + c.name + "\u201D (stopped, or an error in the render queue)"); }
        files = folder.getFiles();
        for (i = 0; i < files.length; i++) {
            if (!(files[i] instanceof File)) continue;
            n++;
            if (!best || files[i].length > best.length) best = files[i];
        }
        if (!best || !(best.length > 0)) throw new Error("After Effects rendered no file for \u201C" + c.name + "\u201D");
        if (n > 3) throw new Error("The output template \u201C" + r.tpl + "\u201D makes an image sequence \u2013 choose one that makes a movie (Tools \u203A Output \u203A Pre-comp)");
        r.ok = true;
        r.path = String(best.fsName);
        r.from = from;
        r.dur = dur;
        r.fps = c.frameRate;
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    // our item goes; what waited in the queue waits again (it stood before ours, so its place is the same)
    try { if (rqi) rqi.remove(); } catch (e8) {}
    for (i = 0; i < held.length; i++) { try { rq.item(held[i]).render = true; } catch (e9) {} }
    return _tfJSON(r);
}
/* ---------- Sound in space: the sound of a pre-comp ----------
   After Effects can't hand out the mixed sound of a comp without rendering it. The panel mixes it itself: this
   lists every piece of sound that plays in the comp (also in comps inside it) – which file, where it starts in the
   comp, which part of the file, how fast, how loud – and ffmpeg puts them together.
   Taken into account: in/out, start time, time stretch, audio levels (their value where the piece starts), mute,
   solo, nested comps. Left out (and said so): time remapping, reversed layers, effects on the sound. */
function _tfAudioDb(L, t, info) {
    var p = null, v;
    try { p = L.property("ADBE Audio Group").property("ADBE Audio Levels"); } catch (e) { p = null; }
    if (!p) return [0, 0];
    try {
        if (p.numKeys > 0) { info.keys = true; v = p.valueAtTime(t, false); }
        else v = p.value;
        return [v[0], v[1]];
    } catch (e2) { return [0, 0]; }
}
// A + B * t: where time t of this comp lies in the comp the sound is made for · w0..w1: the part of this comp that
// is heard · g: levels (dB) of the layers it lies in
function _tfMixWalk(comp, A, B, w0, w1, g, depth, out, info) {
    var i, L, n, solo = false, src, k, v0, v1, s0, s1, db;
    if (depth > 10) { info.msgs.push(comp.name + ": comps nested too deep – left out"); return; }
    n = comp.numLayers;
    for (i = 1; i <= n; i++) { try { if (comp.layer(i).solo) { solo = true; break; } } catch (e0) {} }
    for (i = 1; i <= n; i++) {
        L = comp.layer(i);
        try {
            if (L.hasAudio !== true || !L.audioEnabled) continue;
            if (solo && !L.solo) continue;
            try { if (L.guideLayer) continue; } catch (e1) {}
            src = L.source;
            if (!src) continue;
            if (L.timeRemapEnabled) { info.msgs.push(L.name + ": time remap – left out"); continue; }
            k = L.stretch;
            if (!(k > 0)) { info.msgs.push(L.name + ": plays backwards – left out"); continue; }
            v0 = Math.max(L.inPoint, w0, 0);
            v1 = Math.min(L.outPoint, w1, comp.duration);
            if (!(v1 > v0 + 0.0005)) continue;
            db = _tfAudioDb(L, v0, info);
            s0 = (v0 - L.startTime) * 100 / k;
            s1 = (v1 - L.startTime) * 100 / k;
            if (src instanceof CompItem) {
                _tfMixWalk(src, A + B * L.startTime, B * k / 100, s0, s1, [g[0] + db[0], g[1] + db[1]], depth + 1, out, info);
                continue;
            }
            if (!(src instanceof FootageItem)) continue;
            try { if (!src.file || !src.hasAudio) continue; } catch (e2) { continue; }
            if (out.length >= 400) { info.more = true; return; }
            out.push({ path: String(src.file.fsName), at: A + B * v0, from: Math.max(0, s0), len: s1 - s0, rate: 100 / (k * B), db: [g[0] + db[0], g[1] + db[1]], name: L.name });
        } catch (e) { info.msgs.push(L.name + ": " + e.toString()); }
    }
}
function _tfCompMix(c, o) {
    var pieces = [], info = { msgs: [], keys: false, more: false };
    _tfMixWalk(c, 0, 1, 0, c.duration, [0, 0], 0, pieces, info);
    if (info.keys) info.msgs.push("audio levels with keyframes: their value where each piece starts is used");
    if (info.more) info.msgs.push("more than 400 pieces of sound – the rest is left out");
    o.kind = 'comp';
    o.name = c.name;
    o.item = c.id;
    o.dur = c.duration;
    o.pieces = pieces;
    o.msgs = info.msgs;
    try { o.proj = app.project.file ? String(app.project.file.fsName) : ''; } catch (e) { o.proj = ''; }
    return o;
}
/* What Sound in space works on: the first selected layer with sound in the active comp – a file, or a pre-comp (then
   its sound is listed piece by piece, see above). Nothing selected there: footage or a comp selected in the Project panel. */
function tfLib_soundSource() {
    // every selected layer with sound (clips and pre-comps) – the panel plays the first, exports all of them
    var comp = _tfActiveComp(), sel, i, L, src, o, noSnd = 0, items = [];
    try {
        sel = comp ? comp.selectedLayers : [];
        for (i = 0; i < sel.length; i++) {
            L = sel[i];
            src = null;
            try { src = L.source; } catch (e1) {}
            if (!src) continue;
            if (L.hasAudio !== true) { noSnd++; continue; }
            o = { comp: comp.id, layer: L.index, layerName: L.name };
            try { o.lid = L.id; o.lin = L.inPoint; o.lout = L.outPoint; o.lst = L.startTime; o.lsx = L.stretch; o.remap = !!L.timeRemapEnabled; } catch (e2) {}
            if (src instanceof CompItem) { items.push(_tfCompMix(src, o)); continue; }
            if (src instanceof FootageItem) {
                try { if (!src.file) continue; } catch (e3) { continue; }
                o.kind = 'file';
                items.push(_tfSrcInfo(src, o));
            }
        }
        if (items.length) return _tfJSON({ ok: true, item: items[0], items: items });
        if (sel.length) return _tfJSON({ ok: true, item: null, items: [], why: noSnd ? 'The selected layer has no sound.' : 'Select a layer with sound (a clip or a pre-comp).' });
        sel = app.project.selection;
        for (i = 0; i < sel.length; i++) {
            src = sel[i];
            if (src instanceof CompItem) { items.push(_tfCompMix(src, {})); continue; }
            if (src instanceof FootageItem) {
                try { if (!src.file || !src.hasAudio) continue; } catch (e4) { continue; }
                items.push(_tfSrcInfo(src, { kind: 'file' }));
            }
        }
        if (items.length) return _tfJSON({ ok: true, item: items[0], items: items });
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, item: null, items: [], why: 'Select a layer with sound in the comp – a clip or a pre-comp – (or footage / a comp in the Project panel) first.' });
}

function _tfItemById(id) {
    var items = app.project.items, i;
    try { return app.project.itemByID(id); } catch (e) {}
    for (i = 1; i <= items.length; i++) { if (items[i].id === id) return items[i]; }
    return null;
}
function _tfFindLayer(s) {
    var comp, i, L;
    if (!s || !s.comp) return null;
    comp = _tfItemById(s.comp);
    if (!comp || !(comp instanceof CompItem)) return null;
    if (s.lid !== undefined && s.lid !== null) {
        for (i = 1; i <= comp.numLayers; i++) { try { if (comp.layer(i).id === s.lid) return comp.layer(i); } catch (e) { break; } }
    }
    if (s.layer && s.layer <= comp.numLayers) { L = comp.layer(s.layer); if (L.name === s.layerName) return L; }
    for (i = 1; i <= comp.numLayers; i++) { if (comp.layer(i).name === s.layerName) return comp.layer(i); }
    return null;
}
// multiply a spatial property (all keyframes or the value) – x/y only, z stays
function _tfScaleProp(p, k) {
    var i, v, f = function (a) { var b = [], j; if (typeof a === 'number') return a * k; for (j = 0; j < a.length; j++) b.push(j < 2 ? a[j] * k : a[j]); return b; };
    if (!p) return;
    try {
        if (p.numKeys > 0) { for (i = 1; i <= p.numKeys; i++) p.setValueAtKey(i, f(p.keyValue(i))); }
        else { v = p.value; p.setValue(f(v)); }
    } catch (e) {}
}
// the new layer where the old one is: same timing, same place (a bigger file is scaled down)
function _tfMatchLayer(dst, src, ratio) {
    var tg = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z", "ADBE Orientation", "ADBE Rotate X", "ADBE Rotate Y"], i, sp, dp, animated = false;
    try { dst.startTime = src.startTime; } catch (e1) {}
    try { if (src.stretch !== 100) dst.stretch = src.stretch; } catch (e2) {}
    try { dst.inPoint = src.inPoint; dst.outPoint = src.outPoint; } catch (e3) {}
    try { if (src.threeDLayer) dst.threeDLayer = true; } catch (e4) {}
    for (i = 0; i < tg.length; i++) {
        try { sp = src.property("ADBE Transform Group").property(tg[i]); if (sp && (sp.numKeys > 0 || sp.expressionEnabled)) animated = true; } catch (e5) {}
    }
    if (animated) {
        // follows the original: parented, sitting exactly on it
        try {
            dst.parent = src;
            sp = src.property("ADBE Transform Group").property("ADBE Anchor Point").value;
            dst.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([sp[0] * ratio, sp[1] * ratio, sp.length > 2 ? sp[2] : 0]);
            dst.property("ADBE Transform Group").property("ADBE Position").setValue(sp);
            dst.property("ADBE Transform Group").property("ADBE Scale").setValue([100 / ratio, 100 / ratio, 100]);
            dst.property("ADBE Transform Group").property("ADBE Rotate Z").setValue(0);
        } catch (e6) {}
        return;
    }
    for (i = 0; i < tg.length; i++) {
        try {
            sp = src.property("ADBE Transform Group").property(tg[i]);
            dp = dst.property("ADBE Transform Group").property(tg[i]);
            if (sp && dp) dp.setValue(sp.value);
        } catch (e7) {}
    }
    if (ratio !== 1) {
        _tfScaleProp(dst.property("ADBE Transform Group").property("ADBE Anchor Point"), ratio);
        _tfScaleProp(dst.property("ADBE Transform Group").property("ADBE Scale"), 1 / ratio);
    }
}
// anchor point in the middle of the clip, the layer in the middle of the comp (not when they are animated)
function _tfCenter(L, comp, item) {
    var tg, ap, pos, v, x, y;
    if (!L || !comp || !item || !item.width || !item.height) return false;
    try {
        tg = L.property("ADBE Transform Group");
        ap = tg.property("ADBE Anchor Point");
        pos = tg.property("ADBE Position");
        if (ap.numKeys > 0 || ap.expressionEnabled) return false;
        if (pos.dimensionsSeparated) {
            x = tg.property("ADBE Position_0");
            y = tg.property("ADBE Position_1");
            if (x.numKeys > 0 || y.numKeys > 0 || x.expressionEnabled || y.expressionEnabled) return false;
            x.setValue(comp.width / 2);
            y.setValue(comp.height / 2);
        } else {
            if (pos.numKeys > 0 || pos.expressionEnabled) return false;
            v = pos.value;
            pos.setValue(v.length > 2 ? [comp.width / 2, comp.height / 2, v[2]] : [comp.width / 2, comp.height / 2]);
        }
        v = ap.value;
        ap.setValue(v.length > 2 ? [item.width / 2, item.height / 2, v[2]] : [item.width / 2, item.height / 2]);
        return true;
    } catch (e) { return false; }
}
/* The new file starts at second `off` of what the layer showed before (a pre-comp, rendered only where the layer
   shows it): the layer starts that much later, its in and out stay where they were – the same frames at the same times. */
function _tfShiftSource(L, off, inP, outP) {
    var st;
    if (!off) return;
    try {
        st = L.stretch || 100;
        L.startTime = L.startTime + off * st / 100;
        if (inP >= L.outPoint) { L.outPoint = outP; L.inPoint = inP; }
        else { L.inPoint = inP; L.outPoint = outP; }
    } catch (e) {}
}
/* A tool's result into the project: { mode: import|add|replace, kind, items: [{ path, name, src: { comp, layer, lid, layerName, item }, segs,
   off: for a pre-comp – the second of it where the file starts }] } */
function tfLib_toolResult(json) {
    var p, r = { ok: true, imported: 0, added: 0, replaced: 0, msgs: [] }, map, i, x, it, srcItem, L, comp, nl, ratio, io, f, oldW, inP, outP;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: " + (p.kind === 'upscale' ? 'Upscale' : p.kind === 'depth' ? 'Depth map' : 'Sound in space'));
    try {
        map = _tfFootageMap();
        for (i = 0; i < p.items.length; i++) {
            x = p.items[i];
            try {
                f = new File(x.path);
                if (!f.exists) throw new Error("File not found: " + x.path);
                srcItem = x.src && x.src.item ? _tfItemById(x.src.item) : null;
                L = x.src ? _tfFindLayer(x.src) : null;
                if (map[_tfNorm(x.path)]) it = map[_tfNorm(x.path)][0];
                else {
                    io = new ImportOptions(f);
                    it = app.project.importFile(io);
                    r.imported++;
                    // next to the original in the Project panel (or where the library puts it)
                    try {
                        if (srcItem) it.parentFolder = srcItem.parentFolder;
                        else if (x.segs) it.parentFolder = _tfTargetFolder({}, '', x.segs);
                    } catch (e1) {}
                }
                if (p.mode === 'import') continue;
                if (p.mode === 'replace' && L && p.kind !== 'sound') {
                    oldW = 0;
                    try { oldW = L.source.width; } catch (e2) {}
                    inP = L.inPoint; outP = L.outPoint;
                    L.replaceSource(it, false);
                    if (x.off) _tfShiftSource(L, x.off, inP, outP);
                    ratio = (oldW && it.width) ? it.width / oldW : 1;
                    if (ratio !== 1) {
                        // bigger file, same size in the comp
                        _tfScaleProp(L.property("ADBE Transform Group").property("ADBE Anchor Point"), ratio);
                        _tfScaleProp(L.property("ADBE Transform Group").property("ADBE Scale"), 1 / ratio);
                    }
                    // upscaled: anchor point in the middle of the clip, the clip in the middle of the comp
                    if (p.kind === 'upscale' && _tfCenter(L, L.containingComp, it)) r.centered = (r.centered || 0) + 1;
                    r.replaced++;
                    continue;
                }
                // add: above the original layer, else into the active comp at the playhead
                comp = L ? L.containingComp : _tfActiveComp();
                if (!comp) { r.msgs.push("No active composition - imported only."); continue; }
                nl = comp.layers.add(it);
                if (L) {
                    nl.moveBefore(L);
                    ratio = 1;
                    try { if (L.source.width && it.width) ratio = it.width / L.source.width; } catch (e3) {}
                    if (p.kind === 'sound') {
                        // as fast as the original (the WAV is the file's – or the pre-comp's – sound at normal speed)
                        try { if (L.stretch > 0 && L.stretch !== 100) nl.stretch = L.stretch; } catch (e10) {}
                        try { nl.startTime = L.startTime; } catch (e4) {}
                        // only the part of the original that is used - plus the reverb tail if it was kept
                        try { if (L.inPoint > nl.inPoint) nl.inPoint = L.inPoint; } catch (e8) {}
                        try { if (L.outPoint + (p.tail || 0) < nl.outPoint) nl.outPoint = L.outPoint + (p.tail || 0); } catch (e9) {}
                        try { L.audioEnabled = false; } catch (e5) {}
                    } else {
                        _tfMatchLayer(nl, L, ratio);
                        if (x.off) _tfShiftSource(nl, x.off, L.inPoint, L.outPoint);
                    }
                } else {
                    try { nl.startTime = comp.time; } catch (e6) {}
                }
                if (p.kind === 'upscale' && !nl.parent) _tfCenter(nl, comp, it);
                r.added++;
            } catch (e7) { r.msgs.push(String(x.name || "") + ": " + e7.toString()); }
        }
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* ---------- Slow motion: the interpolated clip into the comp ----------
   { mode: replace|add|import, items: [{ path, name, src, segs, k: stretch factor (4 = 4x slow motion, 1 = smoother only),
     a: second of the original where the file starts, dur: its length in seconds, fps }] }
   Replace / add: the clip starts where the layer starts and shows the same frame there - with slow motion it
   then runs k times longer (Time Stretch k x 100 %). */
function _tfSlowTiming(L, x) {
    var st = L.stretch, s0 = L.startTime, I = L.inPoint, O = L.outPoint, srcI, srcO, from, to, ns, cFrom, a = x.a || 0, b = (x.a || 0) + (x.dur || 0);
    if (!st || st < 0) return null;
    srcI = (I - s0) * 100 / st;
    srcO = (O - s0) * 100 / st;
    from = Math.max(srcI, a);
    to = Math.min(srcO, b);
    if (to <= from) { from = a; to = b; }
    ns = st * (x.k || 1);
    cFrom = I + (from - srcI) * st / 100;
    return { stretch: ns, start: cFrom - (from - a) * ns / 100, inP: cFrom, outP: cFrom + (to - from) * ns / 100 };
}
function _tfSlowApply(nl, tm) {
    if (!tm) return;
    nl.stretch = tm.stretch;
    nl.startTime = tm.start;
    // out before in when the layer moves right (an in point after the out point is refused)
    if (tm.inP >= nl.outPoint) { nl.outPoint = tm.outP; nl.inPoint = tm.inP; }
    else { nl.inPoint = tm.inP; nl.outPoint = tm.outP; }
}
function tfLib_slowmoResult(json) {
    var p, r = { ok: true, imported: 0, added: 0, replaced: 0, msgs: [] }, map, i, x, f, it, io, srcItem, L, comp, nl, tm;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: Slow motion");
    try {
        map = _tfFootageMap();
        for (i = 0; i < p.items.length; i++) {
            x = p.items[i];
            try {
                f = new File(x.path);
                if (!f.exists) throw new Error("File not found: " + x.path);
                srcItem = x.src && x.src.item ? _tfItemById(x.src.item) : null;
                L = x.src ? _tfFindLayer(x.src) : null;
                if (map[_tfNorm(x.path)]) it = map[_tfNorm(x.path)][0];
                else {
                    io = new ImportOptions(f);
                    it = app.project.importFile(io);
                    r.imported++;
                    try {
                        if (srcItem) it.parentFolder = srcItem.parentFolder;
                        else if (x.segs) it.parentFolder = _tfTargetFolder({}, '', x.segs);
                    } catch (e1) {}
                }
                if (p.mode === 'import') continue;
                if (L && (p.mode === 'replace' || p.mode === 'add')) {
                    comp = L.containingComp;
                    tm = L.timeRemapEnabled ? null : _tfSlowTiming(L, x);
                    if (p.mode === 'replace') {
                        L.replaceSource(it, false);
                        nl = L;
                        r.replaced++;
                    } else {
                        nl = comp.layers.add(it);
                        nl.moveBefore(L);
                        _tfMatchLayer(nl, L, 1);
                        try { nl.label = L.label; } catch (e2) {}
                        r.added++;
                    }
                    if (tm) _tfSlowApply(nl, tm);
                    else r.msgs.push(L.name + ": Time Remap is on (or the layer runs backwards) - the timing is left as it is");
                    // slowed-down sound is no use - the clip itself has none in slow motion
                    if ((x.k || 1) !== 1) { try { nl.audioEnabled = false; } catch (e3) {} }
                } else {
                    comp = _tfActiveComp();
                    if (!comp) { r.msgs.push("No active composition - imported only."); continue; }
                    nl = comp.layers.add(it);
                    if ((x.k || 1) !== 1) { try { nl.stretch = 100 * x.k; } catch (e4) {} }
                    try { nl.startTime = comp.time; } catch (e5) {}
                    r.added++;
                }
                if ((x.k || 1) === 1 && x.fps && comp && comp.frameRate < x.fps - 0.5) r.cfps = comp.frameRate;
            } catch (e7) { r.msgs.push(String(x.name || "") + ": " + e7.toString()); }
        }
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* ---------- Color correct (experimental): a Levels (Individual Controls) per layer that stretches
   R, G and B each from where it starts to where it ends ---------- */
var TF_CC_NAME = "Color correct (Library)";
// the selected footage layers and the times (in their files) to look at
function tfLib_ccFrames(json) {
    var p, comp = _tfActiveComp(), out = [], sel, i, j, L, src, o, n, t, st, tr, dur;
    try { p = _tfParse(json); } catch (e0) { p = {}; }
    if (!comp) return _tfJSON({ ok: false, error: "No active composition." });
    try {
        sel = comp.selectedLayers;
        for (i = 0; i < sel.length; i++) {
            L = sel[i];
            src = null;
            try { src = L.source; } catch (e1) {}
            if (!src || !(src instanceof FootageItem)) { out.push({ layerName: L.name, error: "not a footage layer" }); continue; }
            try { if (!src.file) { out.push({ layerName: L.name, error: "no file (solid?)" }); continue; } } catch (e2) { continue; }
            o = _tfSrcInfo(src, { comp: comp.id, layer: L.index, layerName: L.name, times: [] });
            try { o.lid = L.id; } catch (e3) {}
            tr = null;
            try { if (L.timeRemapEnabled) tr = L.property("ADBE Time Remapping"); } catch (e4) {}
            dur = o.duration = src.duration || 0;
            n = (p.frame || o.still) ? 1 : (p.n || 10);
            for (j = 0; j < n; j++) {
                // the comp time: now, or spread over the visible part of the layer
                t = n === 1 ? comp.time : L.inPoint + (L.outPoint - L.inPoint) * (j + 0.5) / n;
                if (tr) st = tr.valueAtTime(t, false);
                else st = (t - L.startTime) * 100 / (L.stretch || 100);
                if (dur > 0) st = Math.max(0, Math.min(st, dur - (src.frameDuration || 0.04)));
                else st = 0;
                o.times.push(st);
            }
            out.push(o);
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, items: out });
}
function _tfLeaves(g, out) {
    var i, p;
    for (i = 1; i <= g.numProperties; i++) {
        p = g.property(i);
        if (p.propertyType === PropertyType.PROPERTY) out.push(p);
        else _tfLeaves(p, out);
    }
    return out;
}
// [red in black, red in white, green …, blue …] – by English name, else by AE's fixed order (RGB, red, green, blue, alpha)
function _tfLevelsParams(fx) {
    var leaves = _tfLeaves(fx, []), want = ["Red Input Black", "Red Input White", "Green Input Black", "Green Input White", "Blue Input Black", "Blue Input White"];
    var got = [], i, j, k, one = [], vals = [], pat = [0, 1, 1, 0, 1], ok;
    for (i = 0; i < want.length; i++) {
        got[i] = null;
        for (j = 0; j < leaves.length; j++) { if (leaves[j].name === want[i]) { got[i] = leaves[j]; break; } }
    }
    if (got[0] && got[1] && got[2] && got[3] && got[4] && got[5]) return got;
    for (j = 0; j < leaves.length; j++) {
        try { if (leaves[j].propertyValueType === PropertyValueType.OneD) { one.push(leaves[j]); vals.push(leaves[j].value); } } catch (e) {}
    }
    for (i = 0; i + 25 <= one.length; i++) {
        ok = true;
        for (k = 0; k < 25 && ok; k++) { if (Math.abs(vals[i + k] - pat[k % 5]) > 0.0001) ok = false; }
        if (ok) return [one[i + 5], one[i + 6], one[i + 10], one[i + 11], one[i + 15], one[i + 16]];
    }
    return null;
}
function _tfSetV(p, v, t) {
    if (p.numKeys > 0) p.setValueAtTime(t, v); else p.setValue(v);
}
/* { items: [{ comp, layer, lid, layerName, lv: { r: [black, white], g, b } }] } */
function tfLib_ccApply(json) {
    var p, r = { ok: true, done: 0, msgs: [] }, i, x, L, fx, fxs, j, prm, ch, lv, comp, made;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: Color correct");
    try {
        for (i = 0; i < p.items.length; i++) {
            x = p.items[i];
            try {
                L = _tfFindLayer(x);
                if (!L) throw new Error("layer not found");
                comp = L.containingComp;
                fxs = L.property("ADBE Effect Parade");
                fx = null; made = false;
                for (j = 1; j <= fxs.numProperties; j++) { if (fxs.property(j).name === TF_CC_NAME) { fx = fxs.property(j); break; } }
                if (!fx) {
                    fx = fxs.addProperty("ADBE Pro Levels2");
                    made = true;
                    try { fx.name = TF_CC_NAME; } catch (e1) {}
                }
                prm = _tfLevelsParams(fx);
                if (!prm && !made) {
                    // an older one that was changed by hand: a fresh one instead
                    fx.remove();
                    fx = fxs.addProperty("ADBE Pro Levels2");
                    made = true;
                    try { fx.name = TF_CC_NAME; } catch (e4) {}
                    prm = _tfLevelsParams(fx);
                }
                if (!prm) {
                    fx.remove();
                    throw new Error("can't find the Levels controls");
                }
                ch = ["r", "g", "b"];
                for (j = 0; j < 3; j++) {
                    lv = x.lv[ch[j]];
                    if (!lv || !(lv[1] > lv[0])) continue; // flat channel: leave it
                    _tfSetV(prm[j * 2], lv[0], comp.time);
                    _tfSetV(prm[j * 2 + 1], lv[1], comp.time);
                }
                // first in the stack: it works on the footage itself, like it was measured
                try { if (fx.propertyIndex !== 1) fx.moveTo(1); } catch (e2) {}
                r.done++;
            } catch (e3) { r.msgs.push(String(x.layerName || "") + ": " + e3.toString()); }
        }
    } catch (e) { r.ok = false; r.error = e.toString(); }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* ---------- Scene cut in After Effects: split the layer at every cut, or put markers there ----------
   { mode: split|markers, items: [{ src: { comp, layer, lid, layerName } | null, path, segs, cuts: [seconds in the file] }] } */
// scene frames of the file -> times on the layer (comp time, on comp frames)
function _tfSceneTimes(L, x) {
    var sfd = 0, st = 1, fd = 0.04, st0 = L.startTime;
    try { sfd = L.source.frameDuration; } catch (e) {}
    if (!(sfd > 0)) sfd = x.fps ? 1 / x.fps : 1 / 24;
    try { st = (L.stretch || 100) / 100; } catch (e2) {}
    try { fd = L.containingComp.frameDuration || 0.04; } catch (e3) {}
    return {
        fd: fd, st: st, sfd: sfd,
        at: function (f) { return Math.round((st0 + f * sfd * st) / fd) * fd; },
        frameAt: function (t) { return (t - st0) / (sfd * st); }
    };
}

// the scenes to keep as frame ranges [[first, end), ...] - older payloads send cut times in seconds
function _tfSceneRanges(x, tm) {
    var rg = [], j, prev = 0, f;
    if (x.ranges && x.ranges.length) return x.ranges;
    for (j = 0; j < (x.cuts || []).length; j++) {
        f = Math.round(x.cuts[j] / tm.sfd);
        if (f > prev) { rg.push([prev, f]); prev = f; }
    }
    rg.push([prev, 1e9]);
    return rg;
}

function _tfInRanges(rg, f) {
    var k;
    for (k = 0; k < rg.length; k++) { if (f >= rg[k][0] && f < rg[k][1]) return true; }
    return false;
}

function tfLib_sceneApply(json) {
    var p, r = { ok: true, layers: 0, cuts: 0, removed: 0, msgs: [] }, i, j, x, L, comp, it, map, f, io, cur, nl, tm, rg, b, bs, t, mv, pieces, fd, mid;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: Scene cut");
    try {
        map = _tfFootageMap();
        for (i = 0; i < p.items.length; i++) {
            x = p.items[i];
            try {
                L = x.src ? _tfFindLayer(x.src) : null;
                if (!L) {
                    // a clip from the library: into the active comp at the playhead first
                    comp = _tfActiveComp();
                    if (!comp) throw new Error("No active composition.");
                    if (map[_tfNorm(x.path)]) it = map[_tfNorm(x.path)][0];
                    else {
                        f = new File(x.path);
                        if (!f.exists) throw new Error("File not found: " + x.path);
                        io = new ImportOptions(f);
                        it = app.project.importFile(io);
                        try { if (x.segs) it.parentFolder = _tfTargetFolder({}, '', x.segs); } catch (e1) {}
                    }
                    L = comp.layers.add(it);
                    try { L.startTime = comp.time; } catch (e2) {}
                }
                comp = L.containingComp;
                try { if (L.timeRemapEnabled) throw new Error("time remapping is on - can't place the cuts"); } catch (e3) { if (String(e3).indexOf("time remapping") >= 0) throw e3; }
                tm = _tfSceneTimes(L, x);
                fd = tm.fd;
                rg = _tfSceneRanges(x, tm);
                // every start and end of a scene to keep, on a comp frame, inside the visible part of the layer
                b = [];
                for (j = 0; j < rg.length; j++) { b.push(tm.at(rg[j][0])); if (rg[j][1] < 1e9) b.push(tm.at(rg[j][1])); }
                b.sort(function (u, v) { return u - v; });
                bs = [];
                for (j = 0; j < b.length; j++) {
                    t = b[j];
                    if (t <= L.inPoint + fd * 0.5 || t >= L.outPoint - fd * 0.5) continue;
                    if (bs.length && Math.abs(t - bs[bs.length - 1]) < fd * 0.5) continue;
                    bs.push(t);
                }
                if (p.mode === 'markers') {
                    mv = L.property("ADBE Marker");
                    for (j = 0; j < rg.length; j++) {
                        t = tm.at(rg[j][0]);
                        if (t <= L.inPoint + fd * 0.5 || t >= L.outPoint - fd * 0.5) continue;
                        mv.setValueAtTime(t, new MarkerValue("Scene " + (j + 1)));
                        r.cuts++;
                    }
                } else {
                    cur = L;
                    pieces = [L];
                    for (j = 0; j < bs.length; j++) {
                        nl = cur.duplicate();
                        cur.outPoint = bs[j];
                        nl.inPoint = bs[j];
                        pieces.push(nl);
                        cur = nl;
                    }
                    r.cuts += bs.length;
                    // pieces between two scenes to keep are dropped frames (1-frame scenes): they go
                    for (j = 0; j < pieces.length; j++) {
                        mid = (pieces[j].inPoint + pieces[j].outPoint) / 2;
                        if (!_tfInRanges(rg, tm.frameAt(mid))) { pieces[j].remove(); r.removed++; }
                    }
                }
                r.layers++;
            } catch (e5) { r.msgs.push(String((x.src && x.src.layerName) || x.name || "") + ": " + e5.toString()); }
        }
    } catch (e) { r.ok = false; r.error = e.toString(); }
    app.endUndoGroup();
    return _tfJSON(r);
}

// Scene cut clips into AE: import into a bin (the clips' library folder, else "<name> scenes"), and with
// mode "place" put them where the scenes are on the layer (the original is switched off) or one after another
// at the playhead (library videos).
function tfLib_sceneClips(json) {
    var p, r = { ok: true, imported: 0, placed: 0, tracks: 0, fused: 0, msgs: [] }, i, j, x, L, comp, map, fold, items, c, it, f, tm, a, b, nl, prev, t0, srcFold, muted, wl, fresh;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    app.beginUndoGroup("Library: Scene cut clips");
    try {
        map = _tfFootageMap();
        for (i = 0; i < p.items.length; i++) {
            x = p.items[i];
            try {
                L = x.src ? _tfFindLayer(x.src) : null;
                fold = null;
                if (x.segs && x.segs.length) fold = _tfTargetFolder({}, '', x.segs);
                if (!fold) {
                    srcFold = app.project.rootFolder;
                    try { if (L && L.source && L.source.parentFolder) srcFold = L.source.parentFolder; } catch (e1) {}
                    fold = _tfChildFolder(srcFold, x.bin || ((x.name || "Clips") + " scenes"));
                }
                items = [];
                for (j = 0; j < x.clips.length; j++) {
                    c = x.clips[j];
                    fresh = false;
                    if (c.clip) {
                        // a copy whose first audio track is the picked one
                        fresh = !(map[_tfNorm(c.clip)] && map[_tfNorm(c.clip)].length);
                        it = _tfWavItem(c.clip, map, fold, c.itemName || null);
                        r.fused++;
                    } else if (map[_tfNorm(c.path)]) it = map[_tfNorm(c.path)][0];
                    else {
                        f = new File(c.path);
                        if (!f.exists) throw new Error("File not found: " + c.path);
                        it = app.project.importFile(new ImportOptions(f));
                        r.imported++;
                        fresh = true;
                    }
                    try { if (it.parentFolder !== fold) it.parentFolder = fold; } catch (e2) {}
                    items.push(it);
                    // imported just now: the clips' label (see _tfLabel) – footage that was there keeps its own
                    try { if (x.label && (fresh || !it.label)) it.label = x.label; } catch (eLb) {}
                }
                if (p.mode !== 'place') continue;
                if (L) {
                    comp = L.containingComp;
                    muted = false;
                    try { muted = L.hasAudio && !L.audioEnabled; } catch (eM) {}
                    tm = _tfSceneTimes(L, x);
                    if (tm.st < 0) throw new Error("the layer plays backwards - clips imported, not placed");
                    for (j = 0; j < items.length; j++) {
                        c = x.clips[j];
                        a = tm.at(c.s);
                        b = tm.at(c.e);
                        if (b <= L.inPoint + tm.fd * 0.5 || a >= L.outPoint - tm.fd * 0.5) continue;
                        nl = comp.layers.add(items[j]);
                        if (tm.st !== 1) { try { nl.stretch = tm.st * 100; } catch (e3) {} }
                        nl.startTime = a;
                        nl.inPoint = Math.max(a, L.inPoint);
                        nl.outPoint = Math.min(b, L.outPoint);
                        nl.moveBefore(L);
                        r.placed++;
                        _tfLabel(nl, items[j], x.label || L.label);
                        // the layer's sound was off (e.g. a picked track plays below it): the clips stay silent too
                        if (muted) { try { nl.audioEnabled = false; } catch (eA) {} }
                        else if (c.wav) {
                            try { _tfTrackUnder(comp, nl, _tfWavItem(c.wav, map, fold, null), x.trackLabel || "audio"); r.tracks++; }
                            catch (eW) { r.msgs.push(c.path + ": audio track - " + eW.toString()); }
                        }
                    }
                    if (r.placed) {
                        try { L.enabled = false; } catch (e4) {}
                        try { L.audioEnabled = false; } catch (e5) {}
                    }
                } else {
                    comp = _tfActiveComp();
                    if (!comp) throw new Error("No active composition - clips imported, not placed.");
                    t0 = comp.time;
                    prev = null;
                    for (j = 0; j < items.length; j++) {
                        nl = comp.layers.add(items[j]);
                        nl.startTime = t0;
                        t0 = nl.outPoint;
                        if (prev) nl.moveAfter(prev);
                        prev = nl;
                        r.placed++;
                        _tfLabel(nl, items[j], x.label);
                        if (x.clips[j].wav) {
                            try { wl = _tfTrackUnder(comp, nl, _tfWavItem(x.clips[j].wav, map, fold, null), x.trackLabel || "audio"); prev = wl; r.tracks++; }
                            catch (eW2) { r.msgs.push(x.clips[j].path + ": audio track - " + eW2.toString()); }
                        }
                    }
                }
            } catch (e6) { r.msgs.push(String((x.src && x.src.layerName) || x.name || "") + ": " + e6.toString()); }
        }
    } catch (e) { r.ok = false; r.error = e.toString(); }
    app.endUndoGroup();
    return _tfJSON(r);
}
