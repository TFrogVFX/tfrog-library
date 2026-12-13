/* Library (tfrog) — minimal CEP shim (instead of CSInterface.js) */
(function () {
  'use strict';
  var cep = window.__adobe_cep__ || null;

  function extPath() {
    var p = decodeURIComponent(location.pathname || '');
    p = p.replace(/\/[^\/]*$/, '');            // strip index.html
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); // /C:/... -> C:/...
    return p;
  }

  window.TF_CEP = {
    available: !!cep,
    extPath: extPath(),
    evalScript: function (script, cb) {
      if (!cep) { if (cb) cb('EvalScript error.'); return; }
      cep.evalScript(script, cb || function () {});
    },
    // After Effects' own UI colors and font (Preferences > Appearance)
    skin: function () {
      if (!cep || !cep.getHostEnvironment) return null;
      try {
        var env = JSON.parse(cep.getHostEnvironment());
        var s = env.appSkinInfo || {};
        var rgb = function (o) {
          o = o && (o.color || o);
          return o && typeof o.red === 'number' ? [Math.round(o.red), Math.round(o.green), Math.round(o.blue)] : null;
        };
        return {
          bg: rgb(s.panelBackgroundColor), appBar: rgb(s.appBarBackgroundColor), highlight: rgb(s.systemHighlightColor),
          font: s.baseFontFamily || '', size: s.baseFontSize || 0
        };
      } catch (e) { return null; }
    },
    /* macOS: the keys the panel wants for itself while it has the keyboard – without this After Effects takes most
       of them first (list: [{ keyCode, shiftKey, metaKey … }], keyCode = the key's number on a Mac keyboard).
       -> true when After Effects took the list */
    keyInterest: function (list) {
      if (!cep || !cep.registerKeyEventsInterest) return false;
      try { cep.registerKeyEventsInterest(JSON.stringify(list)); return true; } catch (e) { return false; }
    },
    onThemeChange: function (cb) {
      if (cep && cep.addEventListener) {
        try { cep.addEventListener('com.adobe.csxs.events.ThemeColorChanged', cb); } catch (e) { /* ignore */ }
      }
    },
    // file/folder dialog via CEP (window.cep.fs)
    openDialog: function (multi, dirs, title, initial, types) {
      var fsx = window.cep && window.cep.fs;
      if (!fsx) return null;
      var r = fsx.showOpenDialogEx
        ? fsx.showOpenDialogEx(!!multi, !!dirs, title || '', initial || '', types || [])
        : fsx.showOpenDialog(!!multi, !!dirs, title || '', initial || '', types || []);
      if (!r || r.err || !r.data) return [];
      return r.data;
    },
    // "Save as" – the chosen path, '' when cancelled, null without CEP
    saveDialog: function (title, initial, types, name) {
      var fsx = window.cep && window.cep.fs;
      if (!fsx || !fsx.showSaveDialogEx) return null;
      var r = fsx.showSaveDialogEx(title || '', initial || '', types || [], name || '');
      if (!r || r.err || !r.data) return '';
      return String(r.data);
    }
  };
})();
