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

function _tfImport(a, opts, map) {
    var key = _tfNorm(a.path), list = map[key], f, io, item;
    if (list && list.length) return { item: list[0], reused: true };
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
function tfLib_ping() {
    return _tfJSON({ ok: true, ae: app.version });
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
    var r = { ok: true, added: 0, imported: 0, reused: 0, replaced: 0, applied: 0, msgs: [] };
    var p, opts, mode, assets, map, comp, target, sel, i, j, k, a, res, added, sl, a0, res0, Lq;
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
            res0 = _tfImport(a0, opts, map);
            if (res0.reused) r.reused++; else r.imported++;
            for (i = 0; i < sel.length; i++) {
                Lq = sel[i];
                try {
                    if (Lq.source) { Lq.replaceSource(res0.item, true); r.replaced++; }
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
            for (j = 0; j < list.length; j++) { if (list[j].id > since) news.push(list[j]); else olds.push(list[j]); }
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
        if (!p.cleanup) return _tfJSON({ ok: true, nativeDrop: true });
        r = _tfParse(tfLib_postDrop(json));
        r.nativeDrop = true;
        return _tfJSON(r);
    }
    return tfLib_insert(json);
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
