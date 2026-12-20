/* Runs on every page for signed-in people: makes sure this account has end-to-end encryption keys, silently and without any question,
   so that anybody can receive private messages from the moment they have visited the site once. Needs assets/e2ee.js first. */
(function () {
  'use strict';
  var E = window.E2EE, el = document.getElementById('e2ee-boot');
  if (!E || !el || !window.crypto || !window.crypto.subtle || !window.indexedDB) return;
  var ME = parseInt(el.dataset.me, 10), BASE = document.documentElement.dataset.base || '', FLAG = 'arba-e2ee-ok-' + ME;
  var json = function (r) { return window.arbaJSON ? window.arbaJSON(r) : r.json(); };
  try { if (sessionStorage.getItem(FLAG)) return; } catch (x) { /* private mode: just check again next time */ }
  function done() { try { sessionStorage.setItem(FLAG, '1'); } catch (x) {} }
  var H = {'X-Requested-With': 'fetch', 'X-Lang': document.documentElement.lang || ''};

  E.loadLocal(ME).then(function (rec) {
    if (rec) return done();                                            // this browser already has its key
    return fetch(BASE + 'e2ee.php?do=me', {credentials: 'same-origin', headers: H}).then(json).then(function (me) {
      if (me.pub) return done();                                       // keys live elsewhere: the Messages page explains the options
      return E.generateDevice().then(function (k) {
        var fd = new FormData(document.getElementById('e2ee-token'));
        fd.set('do', 'setup'); fd.set('pub', k.pub);
        return fetch(BASE + 'e2ee.php', {method: 'POST', body: fd, credentials: 'same-origin', headers: H}).then(json).then(function (r) {
          if (r.ok) return E.saveLocal(ME, k.priv, k.pub).then(done);   // only keep the key once the server accepted the matching public key
        });
      });
    });
  }).catch(function () { /* best effort: the Messages page tries again */ });
})();
