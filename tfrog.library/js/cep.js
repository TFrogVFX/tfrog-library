/* tfrog Library — minimal CEP shim (instead of CSInterface.js) */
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
    // file/folder dialog via CEP (window.cep.fs)
    openDialog: function (multi, dirs, title, initial) {
      var fsx = window.cep && window.cep.fs;
      if (!fsx) return null;
      var r = fsx.showOpenDialogEx
        ? fsx.showOpenDialogEx(!!multi, !!dirs, title || '', initial || '', [])
        : fsx.showOpenDialog(!!multi, !!dirs, title || '', initial || '', []);
      if (!r || r.err || !r.data) return [];
      return r.data;
    }
  };
})();
