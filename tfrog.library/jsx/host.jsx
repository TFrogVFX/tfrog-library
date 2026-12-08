/*  Library (tfrog) — host.jsx (ExtendScript / ES3)
    Import, insert into the active comp, replace, presets, clean-up after drag & drop. */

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
    var f, parts, i;
    // own structure from the panel: list of folders below the project root ([] = project root)
    if (segs && (segs instanceof Array)) {
        f = app.project.rootFolder;
        for (i = 0; i < segs.length; i++) { if (segs[i]) f = _tfLevel(f, segs[i], apply); }
        return f;
    }
    if (!opts.projectFolder) return app.project.rootFolder;
    f = _tfChildFolder(app.project.rootFolder, opts.projectFolder);
    if (opts.mirror && rel) {
        parts = String(rel).split('/');
        for (i = 0; i < parts.length; i++) { if (parts[i]) f = _tfChildFolder(f, parts[i]); }
    }
    return f;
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
        if (a.type === 'sequence') { io.sequence = true; io.forceAlphabetical = false; }
    }
    item = app.project.importFile(io);
    try { item.parentFolder = _tfTargetFolder(opts, a.folder, a.segs); } catch (e2) {}
    if (a.itemName) { try { item.name = a.itemName; } catch (e3) {} }
    if (item instanceof FootageItem) {
        if (!map[key]) map[key] = [];
        map[key].push(item);
    }
    return { item: item, reused: false };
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
    var bm;
    if (a.blend && a.blend !== 'normal') {
        bm = _tfBlend(a.blend);
        if (bm !== null) { try { layer.blendingMode = bm; } catch (e) {} }
    }
    if (a.fit && a.fit !== 'none') _tfFit(layer, comp, item, a.fit);
}

function _tfAddLayer(comp, item, a, opts, target, at) {
    var L = comp.layers.add(item), t, still = false;
    if (at !== undefined && at !== null) {
        // "one after another": this layer starts where the previous one ends
        try { L.startTime = at - (L.inPoint - L.startTime); } catch (e4) {}
    } else if (opts.atPlayhead) {
        t = comp.time;
        try { still = (item instanceof FootageItem) && item.mainSource.isStill; } catch (e) {}
        try {
            if (still) { if (t < L.outPoint - comp.frameDuration) L.inPoint = t; }
            else L.startTime = t;
        } catch (e2) {}
    }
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

// a layer (and its footage, when it has no label yet) gets the clip's / folder's label
function _tfLabel(L, item, n) {
    if (!n) return;
    try { L.label = n; } catch (e) {}
    try { if (item && !item.label) item.label = n; } catch (e2) {}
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
var TFLIB_HOST_VERSION = "1.17.5";
function tfLib_ping() {
    return _tfJSON({ ok: true, ae: app.version, host: TFLIB_HOST_VERSION });
}

function tfLib_maxId() {
    try {
        var m = 0, items = app.project.items, i, id;
        for (i = 1; i <= items.length; i++) { id = items[i].id; if (id > m) m = id; }
        return _tfJSON({ ok: true, maxId: m });
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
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
            if (a0.track && a0.track.clip) { a0 = _tfWithClip(a0); r.fused++; }
            r.label = a0.label || 0;
            res0 = _tfImport(a0, opts, map);
            if (res0.reused) r.reused++; else r.imported++;
            for (i = 0; i < sel.length; i++) {
                Lq = sel[i];
                try {
                    if (Lq.source) { Lq.replaceSource(res0.item, true); r.replaced++; _tfLabel(Lq, res0.item, a0.label); }
                } catch (e1) { r.msgs.push(Lq.name + ": " + e1.toString()); }
            }
        } else {
            if (mode !== 'import' && !comp) r.msgs.push("No active composition - imported only.");
            target = null;
            if (comp && opts.aboveSelection) {
                sel = comp.selectedLayers;
                for (i = 0; i < sel.length; i++) { if (!target || sel[i].index < target.index) target = sel[i]; }
            }
            added = [];
            var seqT = (comp && opts.sequence) ? comp.time : null, prev = null, Ln;
            for (j = 0; j < assets.length; j++) {
                a = assets[j];
                try {
                    if (a.type === 'preset') {
                        if (mode !== 'import') r.applied += _tfApplyPreset(a, comp, r);
                        continue;
                    }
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
                        _tfLabel(Ln, res.item, a.label);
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

/* After a native drag & drop: move new items into the library project folder,
   merge duplicates, apply blend/fit to the freshly dropped layers. */
function tfLib_postDrop(json) {
    _tfTags = null;
    var r = { ok: true, merged: 0, moved: 0, styled: 0 };
    var p, opts, since, map, comp, i, j, n, u, l, s, a, list, olds, news, canon, it, used, cc, L, sel, L2;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    opts = p.opts || {};
    since = p.sinceId;
    if (since === undefined || since === null) return _tfJSON({ ok: false, error: "sinceId missing" });

    app.beginUndoGroup("Library: Drop");
    try {
        map = _tfFootageMap();
        comp = _tfActiveComp();
        for (i = 0; i < p.assets.length; i++) {
            a = p.assets[i];
            list = map[_tfNorm(a.path)];
            if (!list) continue;
            olds = []; news = [];
            for (j = 0; j < list.length; j++) { if (list[j].id > since) news.push(list[j]); else if (_tfSameKind(list[j], a)) olds.push(list[j]); }
            if (!news.length) continue;
            canon = olds.length ? olds[0] : null;
            for (n = 0; n < news.length; n++) {
                it = news[n];
                if (canon) {
                    used = it.usedIn;
                    for (u = 0; u < used.length; u++) {
                        cc = used[u];
                        for (l = 1; l <= cc.numLayers; l++) {
                            L = cc.layer(l);
                            try { if (L.source && L.source.id === it.id) L.replaceSource(canon, false); } catch (e1) {}
                        }
                    }
                    try { it.remove(); r.merged++; } catch (e2) {}
                } else {
                    canon = it;
                    try { it.parentFolder = _tfTargetFolder(opts, a.folder, a.segs); r.moved++; } catch (e3) {}
                    // a dropped sequence arrives as its first frame (still) -> turn it into the sequence
                    if (a.type === 'sequence') {
                        try { if (it.mainSource.isStill) { it.replaceWithSequence(new File(a.path), false); r.sequenced = (r.sequenced || 0) + 1; } } catch (e5) {}
                    }
                }
            }
            if (comp && canon && ((a.blend && a.blend !== 'normal') || (a.fit && a.fit !== 'none'))) {
                sel = comp.selectedLayers;
                for (s = 0; s < sel.length; s++) {
                    L2 = sel[s];
                    try {
                        if (L2.source && L2.source.id === canon.id && L2.blendingMode === BlendingMode.NORMAL) {
                            _tfStyle(L2, comp, canon, a);
                            r.styled++;
                        }
                    } catch (e4) {}
                }
            }
        }
    } catch (e) {
        r.ok = false;
        r.error = e.toString();
    }
    app.endUndoGroup();
    return _tfJSON(r);
}

/* Drag released outside the panel. If After Effects imported the files itself (native drop),
   only clean up; otherwise insert them like a double-click. */
function tfLib_dropped(json) {
    var p, map, i, j, list, aeImported = false, r;
    try { p = _tfParse(json); } catch (e0) { return _tfJSON({ ok: false, error: "Payload: " + e0.toString() }); }
    if (p.sinceId !== null && p.sinceId !== undefined) {
        try {
            map = _tfFootageMap();
            for (i = 0; i < p.assets.length && !aeImported; i++) {
                list = map[_tfNorm(p.assets[i].path)];
                if (!list) continue;
                for (j = 0; j < list.length; j++) { if (list[j].id > p.sinceId) { aeImported = true; break; } }
            }
        } catch (e1) {}
    }
    if (aeImported) {
        r = p.cleanup ? _tfParse(tfLib_postDrop(json)) : { ok: true };
        r.nativeDrop = true;
        r.tracks = _tfDropTracks(p);
        return _tfJSON(r);
    }
    return tfLib_insert(json);
}

/* After a native drop: the picked audio tracks under the freshly dropped (selected) layers */
function _tfDropTracks(p) {
    var n = 0, comp, sel, i, s, a, L, f, map, fold;
    comp = _tfActiveComp();
    if (!comp) return 0;
    app.beginUndoGroup("Library: Audio track");
    try {
        map = _tfFootageMap();
        sel = comp.selectedLayers;
        for (i = 0; i < p.assets.length; i++) {
            a = p.assets[i];
            // the dropped layers get the clip's / folder's label
            if (a.label) {
                for (s = 0; s < sel.length; s++) {
                    f = null;
                    try { f = sel[s].source && sel[s].source.file; } catch (eL) {}
                    if (f && _tfNorm(f.fsName) === _tfNorm(a.path)) _tfLabel(sel[s], sel[s].source, a.label);
                }
            }
            if (!a.track || !(a.track.wav || a.track.clip)) continue;
            fold = null;
            try { fold = _tfTargetFolder(p.opts || {}, a.folder, a.segs); } catch (e0) {}
            for (s = 0; s < sel.length; s++) {
                L = sel[s];
                f = null;
                try { f = L.source && L.source.file; } catch (e1) {}
                if (!f || _tfNorm(f.fsName) !== _tfNorm(a.path)) continue;
                try { if (!L.audioEnabled) continue; } catch (e2) {}
                try {
                    if (a.track.clip) L.replaceSource(_tfWavItem(a.track.clip, map, fold, a.track.itemName), false);
                    else _tfTrackUnder(comp, L, _tfWavItem(a.track.wav, map, fold, a.name + " \u00B7 " + a.track.label), a.track.label);
                    n++;
                } catch (e3) {}
            }
        }
    } catch (e) {}
    app.endUndoGroup();
    return n;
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
   when the project hasn't changed since (Project.revision goes up with every change), only { same: true } comes back */
function tfLib_project(json) {
    var p = {}, rev = null, f = '', sig = null, out, items, i, it, fl, t, st;
    try { p = _tfParse(json) || {}; } catch (e0) { p = {}; }
    try { rev = app.project.revision; } catch (e1) { rev = null; }
    try { f = app.project.file ? String(app.project.file.fsName) : ''; } catch (e2) { f = ''; }
    try { if (rev !== null && rev !== undefined) sig = String(rev) + '|' + app.project.numItems + '|' + f; } catch (e3) { sig = null; }
    if (sig !== null && p.sig === sig) return _tfJSON({ ok: true, same: true, sig: sig });
    out = { ok: true, sig: sig, footage: [], tagged: [] };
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
    var p, r = { ok: true, moved: 0, removed: 0 }, byId = {}, items, i, it, m, olds = [], f, k;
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
        items = app.project.items;
        for (i = 1; i <= items.length; i++) {
            it = items[i];
            if (!byId.hasOwnProperty(String(it.id))) continue;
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
/* What to work on: the selected layers of the active comp (their files), else footage selected in the Project panel */
function tfLib_toolSources() {
    var out = [], comp = _tfActiveComp(), sel, i, L, src, o;
    try {
        if (comp) {
            sel = comp.selectedLayers;
            for (i = 0; i < sel.length; i++) {
                L = sel[i];
                src = null;
                try { src = L.source; } catch (e1) {}
                if (!src || !(src instanceof FootageItem)) continue;
                try { if (!src.file) continue; } catch (e2) { continue; }
                o = _tfSrcInfo(src, { comp: comp.id, layer: L.index, layerName: L.name });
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
                if (!(src instanceof FootageItem)) continue;
                try { if (!src.file) continue; } catch (e4) { continue; }
                out.push(_tfSrcInfo(src, {}));
            }
        }
    } catch (e) { return _tfJSON({ ok: false, error: e.toString() }); }
    return _tfJSON({ ok: true, items: out });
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
/* A tool's result into the project: { mode: import|add|replace, kind, items: [{ path, name, src: { comp, layer, lid, layerName, item }, segs }] } */
function tfLib_toolResult(json) {
    var p, r = { ok: true, imported: 0, added: 0, replaced: 0, msgs: [] }, map, i, x, it, srcItem, L, comp, nl, ratio, io, f, oldW;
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
                    L.replaceSource(it, false);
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
                        try { nl.startTime = L.startTime; } catch (e4) {}
                        // only the part of the original that is used - plus the reverb tail if it was kept
                        try { if (L.inPoint > nl.inPoint) nl.inPoint = L.inPoint; } catch (e8) {}
                        try { if (L.outPoint + (p.tail || 0) < nl.outPoint) nl.outPoint = L.outPoint + (p.tail || 0); } catch (e9) {}
                        try { L.audioEnabled = false; } catch (e5) {}
                    } else _tfMatchLayer(nl, L, ratio);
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
    var p, r = { ok: true, layers: 0, cuts: 0, removed: 0, msgs: [] }, i, j, x, L, comp, it, map, f, io, cur, nl, tm, rg, b, bs, t, mv, pieces, fd, mid, sn;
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
                    sn = 1;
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
    var p, r = { ok: true, imported: 0, placed: 0, tracks: 0, fused: 0, msgs: [] }, i, j, x, L, comp, map, fold, items, c, it, f, tm, a, b, nl, prev, t0, srcFold, muted, wl;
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
                    if (c.clip) {
                        // a copy whose first audio track is the picked one
                        it = _tfWavItem(c.clip, map, fold, c.itemName || null);
                        r.fused++;
                    } else if (map[_tfNorm(c.path)]) it = map[_tfNorm(c.path)][0];
                    else {
                        f = new File(c.path);
                        if (!f.exists) throw new Error("File not found: " + c.path);
                        it = app.project.importFile(new ImportOptions(f));
                        r.imported++;
                    }
                    try { if (it.parentFolder !== fold) it.parentFolder = fold; } catch (e2) {}
                    items.push(it);
                    try { if (x.label && !it.label) it.label = x.label; } catch (eLb) {}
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
