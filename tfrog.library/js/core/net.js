/*  Library (tfrog) — core/net.js
    Loading over the network: a text (httpGet) or a file with its sha256 (httpDownload) – https only.
    A part of core.js that lives in its own file (see core.js: part()). In the panel it is a <script> before core.js
    and waits in window.TFCoreParts; in plain Node (tests, tools) core.js reads it from disk. */
(function (factory) {
  if (typeof window !== 'undefined' && window.document) (window.TFCoreParts = window.TFCoreParts || {}).net = factory;
  else if (typeof module === 'object' && module.exports) module.exports = factory;
})(function (require) {
  'use strict';
  const fs = require('fs');
  const crypto = require('crypto');
  const https = require('https');
  const http = require('http');
  const { URL } = require('url');

  /* Everything the panel loads comes over https – also where a redirect leads. Plain http only to this computer
     itself (127.0.0.1 / localhost: the little servers of the tests), which never leaves the machine. */
  const LOOPBACK = /^(?:127\.0\.0\.1|localhost|\[::1\])$/i;
  function netModule(u) {
    if (u.protocol === 'https:') return https;
    if (u.protocol === 'http:' && LOOPBACK.test(u.hostname)) return http;
    throw new Error('Not loaded: only https is allowed (' + u.protocol + '//' + u.host + ')');
  }
  function httpGet(url, headers, timeoutMs, hops) {
    return new Promise((resolve, reject) => {
      let u, mod;
      try { u = new URL(url); mod = netModule(u); } catch (e) { reject(e); return; }
      const req = mod.get(u, { headers: Object.assign({ 'User-Agent': 'tfrog-library', 'Cache-Control': 'no-cache' }, headers || {}) }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 5) {
          res.resume();
          const next = new URL(res.headers.location, url);
          // a token is only ever sent to the host it was meant for
          let h = headers;
          if (h && h.Authorization && next.host !== u.host) { h = Object.assign({}, h); delete h.Authorization; }
          resolve(httpGet(next.toString(), h, timeoutMs, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const chunks = [], want = parseInt(res.headers['content-length'], 10) || 0;
        res.on('data', c => chunks.push(c));
        // a connection that breaks off: an error, not half a file
        res.on('aborted', () => reject(new Error('Download interrupted (' + u.host + ')')));
        res.on('end', () => {
          const b = Buffer.concat(chunks);
          if (want && b.length !== want) reject(new Error('Download incomplete (' + u.host + ') – try again'));
          else resolve(b);
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(timeoutMs || 20000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }
  function httpDownload(url, dest, onProgress, hops) {
    return new Promise((resolve, reject) => {
      let u, mod;
      try { u = new URL(url); mod = netModule(u); } catch (e) { reject(e); return; }
      const req = mod.get(u, { headers: { 'User-Agent': 'tfrog-library' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 6) {
          res.resume();
          resolve(httpDownload(new URL(res.headers.location, url).toString(), dest, onProgress, (hops || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode + ' (' + u.host + ')')); return; }
        const total = parseInt(res.headers['content-length'], 10) || 0;
        const hash = crypto.createHash('sha256');
        out = fs.createWriteStream(dest);
        let got = 0;
        res.on('data', c => { got += c.length; hash.update(c); if (onProgress) onProgress(got, total); });
        res.on('error', fail);
        res.on('aborted', () => fail(new Error('Download interrupted (' + u.host + ') – try again')));
        out.on('error', fail);
        out.on('finish', () => {
          if (failed) return;
          if (total && got !== total) { fail(new Error('Download incomplete (' + u.host + ') – try again')); return; }
          resolve({ size: got, sha256: hash.digest('hex') });
        });
        res.pipe(out);
      });
      // a broken download closes its file and removes the half of it (else the temp folder can't be cleaned up)
      let out = null, failed = false;
      const fail = e => {
        if (failed) return;
        failed = true;
        try { req.destroy(); } catch (x) { /* ignore */ }
        if (out) { try { out.destroy(); } catch (x) { /* ignore */ } out.on('close', () => fs.unlink(dest, () => {})); fs.unlink(dest, () => {}); }
        reject(e);
      };
      req.on('error', fail);
      req.setTimeout(60000, () => req.destroy(new Error('Timeout (' + u.host + ')')));
    });
  }

  return { httpGet, httpDownload };
});
