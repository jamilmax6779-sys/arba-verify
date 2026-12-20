/* Connects assets/e2ee.js to the private chat page: key set-up dialog, decrypting bubbles, encrypting before sending. */
(function () {
  'use strict';
  var E = window.E2EE, rootEl = document.getElementById('e2ee-root');
  if (!rootEl) return;
  var S = {}, ME = parseInt(rootEl.dataset.me, 10);
  var $ = function (s, r) { return (r || document).querySelector(s); };
  try { S = JSON.parse(document.getElementById('e2ee-t').textContent) || {}; } catch (x) {}
  window.E2T = S;
  var state = {rec: null, asking: null};
  var DOM = window.E2EE_DOM = {};
  var supported = !!(E && window.crypto && window.crypto.subtle && window.indexedDB);
  if (!supported) {                                                  // browsers switch encryption off on pages opened with http:// instead of https://
    var ub = $('#e2ee-unsupported'); DOM.unsupported = true; DOM.insecure = window.isSecureContext === false;
    if (ub) { if (DOM.insecure && S.https) ub.textContent = S.https; ub.hidden = false; }
    return;
  }

  function json(r) { return window.arbaJSON ? window.arbaJSON(r) : r.json(); }
  function api(params) {
    var fd = new FormData($('#e2ee-token'));
    Object.keys(params).forEach(function (k) { fd.set(k, params[k]); });
    return fetch('e2ee.php', {method: 'POST', body: fd, credentials: 'same-origin', headers: {'X-Requested-With': 'fetch', 'X-Lang': document.documentElement.lang || ''}}).then(json);
  }
  function getMe() {
    return fetch('e2ee.php?do=me', {credentials: 'same-origin', headers: {'X-Requested-With': 'fetch', 'X-Lang': document.documentElement.lang || ''}}).then(json);
  }

  /** The normal case: new keys are made silently, no question asked. The private key never leaves this browser. */
  function autoSetup() {
    return E.generateDevice().then(function (k) {
      return api({'do': 'setup', pub: k.pub}).then(function (r) {
        if (!r.ok) throw new Error('setup');
        return E.saveLocal(ME, k.priv, k.pub).then(function () { return {uid: ME, priv: k.priv, pub: k.pub}; });
      });
    }).catch(function (e) {                                          // another tab of this browser may have just done it
      return E.loadLocal(ME).then(function (rec) { if (rec) return rec; throw e; });
    });
  }

  /** Asks the person only when it is really needed:
   *   'restore' - the key is backed up with a passphrase: enter it to unlock this device.
   *   'lost'    - the key lives in another browser and was never backed up: the only way forward is new keys.
   *   'backup'  - optional: protect the current key with a passphrase (rec = the current key). */
  function dialog(mode, me, rec) {
    return new Promise(function (resolve, reject) {
      var d = $('#e2eedlg'), pass = $('#e2ee-pass'), pass2 = $('#e2ee-pass2'), err = $('#e2ee-err'), go = $('#e2ee-go'), reset = $('#e2ee-reset'), done = false;
      var needPass = mode !== 'lost';
      $('#e2ee-title').textContent = S[mode + '_title']; $('#e2ee-text').textContent = S[mode + '_text']; go.textContent = S[mode + '_go'];
      pass.hidden = !needPass; pass2.hidden = mode !== 'backup'; reset.hidden = mode !== 'restore';
      pass.value = ''; pass2.value = ''; err.hidden = true; go.disabled = false;
      pass.autocomplete = mode === 'backup' ? 'new-password' : 'current-password';
      function fail(msg) { err.textContent = msg; err.hidden = false; go.disabled = false; }
      function finish(out) { done = true; d.close(); resolve(out); }
      go.onclick = function (ev) {
        ev.preventDefault(); err.hidden = true; go.disabled = true;
        var p = pass.value;
        if (mode === 'restore') {
          E.unwrap(me.wrapped, p).then(function (priv) {
            return E.saveLocal(ME, priv, me.pub).then(function () { return {uid: ME, priv: priv, pub: me.pub}; });
          }).then(finish, function () { fail(S.wrong); });
        } else if (mode === 'lost') {
          api({'do': 'reset'}).then(autoSetup).then(finish, function () { fail(S.error); });
        } else {
          if (p.length < 10) return fail(S.short);
          if (p !== pass2.value) return fail(S.mismatch);
          E.wrapPrivate(rec.priv, p).then(function (w) { return api({'do': 'backup', wrapped: w}); })
            .then(function (r) { if (!r.ok) throw new Error('backup'); finish(true); }, function () { fail(S.error); });
        }
      };
      reset.onclick = function () {
        if (!window.confirm(S.reset_confirm)) return;
        api({'do': 'reset'}).then(autoSetup).then(finish, function () { fail(S.error); });
      };
      d.addEventListener('close', function () { if (!done) reject(new Error('cancel')); }, {once: true});
      d.showModal();
    });
  }

  function ask() {
    return getMe().then(function (me) {
      if (!me.pub) return autoSetup();                               // no keys yet: create them silently
      return dialog(me.wrapped ? 'restore' : 'lost', me);
    });
  }

  function ensureKeys() {
    if (state.rec) return Promise.resolve(state.rec);
    if (state.asking) return state.asking;
    var mine = rootEl.dataset.myPub || '';                           // the public key the server holds for me
    state.asking = E.loadLocal(ME).then(function (rec) {
      if (rec && mine && rec.pub === mine) { state.rec = rec; return rec; }   // otherwise this browser's key is out of date (keys were reset elsewhere)
      return ask();
    }).then(function (r) { state.rec = r; state.asking = null; return r; }, function (e) { state.asking = null; throw e; });
    return state.asking;
  }

  var MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  function showImage(el, i) {
    var img = document.createElement('img');
    img.className = 'pimg mimg'; img.alt = '';
    el.insertBefore(img, el.firstChild);
    fetch(el.dataset.blob, {credentials: 'same-origin'}).then(function (r) { return r.arrayBuffer(); })
      .then(function (buf) { return E.openBlob(buf, i.k, i.iv); })
      .then(function (plain) {
        var url = URL.createObjectURL(new Blob([plain], {type: MIMES.indexOf(i.m) >= 0 ? i.m : 'image/jpeg'}));
        img.src = url; img.dataset.full = url;
      }).catch(function () { img.remove(); });
  }
  function fill(el, r) {
    var span = el.querySelector('.bt-text'), t = r.content.t || '';
    if (span) { if (t) { span.textContent = t; span.classList.remove('enc-pending'); } else span.remove(); }
    el.dataset.evS = r.S; el.dataset.evF = r.f;                    // kept in the page so a report can prove what was said
    if (!r.verified) { el.classList.add('unverified'); el.title = S.unverified; }
    if (r.content.i && el.dataset.blob) showImage(el, r.content.i);
  }
  function fail(el) {
    var span = el.querySelector('.bt-text');
    if (span) { span.textContent = S.cant; span.classList.add('enc-failed'); }
  }

  DOM.decrypt = function (thread) {
    var list = thread.querySelectorAll('.bubble[data-enc="1"]:not([data-done])');
    if (!list.length) return Promise.resolve();
    var peerPub = thread.dataset.peerPub, peer = parseInt(thread.dataset.peer, 10);
    if (!peerPub) { Array.prototype.forEach.call(list, function (el) { el.dataset.done = '1'; fail(el); }); return Promise.resolve(); }
    return ensureKeys().then(function (rec) { return E.convKey(rec.priv, peerPub, ME, peer); }).then(function (key) {
      return Promise.all(Array.prototype.map.call(list, function (el) {
        if (el.dataset.done) return null;
        el.dataset.done = '1';
        return E.open(key, el.dataset.ct, el.dataset.iv, el.dataset.commit).then(function (r) { fill(el, r); }, function () { fail(el); });
      }));
    }).catch(function () { var b = $('#e2ee-banner'); if (b) b.hidden = false; });
  };

  /** Builds the form data to send: the server only ever receives ciphertext. */
  DOM.prepare = function (form) {
    var thread = document.getElementById('thread'), peerPub = thread.dataset.peerPub, peer = parseInt(thread.dataset.peer, 10);
    if (!peerPub) return Promise.reject(new Error('nokey'));
    if (thread.dataset.keyChanged) return Promise.reject(new Error('changed'));
    var text = form.querySelector('input[name=body]').value.trim();
    var fileIn = form.querySelector('input[type=file][name=image]'), file = fileIn && fileIn.files && fileIn.files[0];
    return ensureKeys().then(function (rec) { return E.convKey(rec.priv, peerPub, ME, peer); }).then(function (key) {
      var content = {t: text}, blobData = null, p = Promise.resolve();
      if (file) p = file.arrayBuffer().then(function (buf) { return E.sealBlob(buf); }).then(function (sb) { content.i = {k: sb.k, iv: sb.iv, m: file.type || 'image/jpeg'}; blobData = sb.data; });
      return p.then(function () { return E.seal(key, content); }).then(function (sealed) {
        var fd = new FormData();
        Array.prototype.forEach.call(form.querySelectorAll('input[type=hidden]'), function (h) { fd.append(h.name, h.value); });
        fd.append('enc', '1'); fd.append('ct', sealed.ct); fd.append('iv', sealed.iv); fd.append('commit', sealed.commit);
        if (blobData) fd.append('blob', new Blob([blobData], {type: 'application/octet-stream'}), 'x.bin');
        return fd;
      });
    });
  };

  DOM.init = function (thread) {
    ensureKeys().then(function () { return DOM.decrypt(thread); }).catch(function () { var b = $('#e2ee-banner'); if (b) b.hidden = false; });
    var peer = parseInt(thread.dataset.peer, 10), pub = thread.dataset.peerPub;
    if (pub) {                                                       // warn when the other person's key changed since we last saw it
      try {
        var k = 'e2ee-peer-' + peer, old = localStorage.getItem(k);
        if (!old) localStorage.setItem(k, pub);                      // first time: remember (pin) this key
        else if (old !== pub) { thread.dataset.keyChanged = '1'; var w = $('#e2ee-changed'); if (w) w.hidden = false; }   // changed: sending stays paused until the person confirms
      } catch (e) { /* private mode */ }
    }
  };

  function verifiedKey(thread) { try { return localStorage.getItem('e2ee-ok-' + thread.dataset.peer) || ''; } catch (e) { return ''; } }
  function markLock(thread) {
    var b = document.querySelector('[data-e2ee-info]');
    if (b && thread) b.classList.toggle('verified', !thread.dataset.keyChanged && verifiedKey(thread) === thread.dataset.peerPub);
  }

  /** Safety-number sheet; also tells whether the key is backed up and offers the backup. */
  function openInfo() {
    var thread = document.getElementById('thread'), pub = thread && thread.dataset.peerPub, rec0 = null;
    ensureKeys().then(function (rec) { rec0 = rec; return Promise.all([pub ? E.fingerprint(rec.pub, pub) : S.nokey, getMe()]); }).then(function (x) {
      $('#e2ee-fp').hidden = !thread;
      $('#e2ee-fp').textContent = x[0];
      var vb = $('#e2ee-verify'), vs = $('#e2ee-verified-state'), isV = thread && pub && verifiedKey(thread) === pub;
      if (vs) { vs.hidden = !thread; vs.textContent = isV ? S.verified : S.not_verified; }
      if (vb) vb.hidden = !thread || !pub || isV || !!thread.dataset.keyChanged;
      var bk = $('#e2ee-backup'), st = $('#e2ee-backup-state'), backed = !!x[1].wrapped;
      st.textContent = S.backup_on; st.hidden = !backed;
      bk.hidden = backed || !(rec0 && rec0.priv && rec0.priv.extractable);
      $('#e2eeinfo').showModal();
    }).catch(function () {});
  }

  /** Compares the scripts this site really serves with the public fingerprints (integrity.json on GitHub). */
  function checkCode(btn) {
    var out = $('#e2ee-code-state'); if (!out || !btn) return;
    out.hidden = false; out.className = 'muted'; out.textContent = S.code_wait;
    var base = document.documentElement.dataset.base || '';
    fetch(btn.dataset.url, {cache: 'no-store'}).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (ref) {
      var names = Object.keys(ref.files || {});
      return Promise.all(names.map(function (n) {
        return fetch(base + n, {cache: 'no-store', credentials: 'omit'}).then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); })
          .then(function (buf) { return crypto.subtle.digest('SHA-256', buf); })
          .then(function (d) { return E.hex(d) === ref.files[n]; });
      }));
    }).then(function (res) {
      var ok = res.length && res.every(Boolean);
      out.textContent = ok ? S.code_ok : S.code_bad; out.className = ok ? 'flash' : 'flash err';
    }).catch(function () { out.textContent = S.code_err; out.className = 'muted'; });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-e2ee-info]');
    if (el) openInfo();
    if (e.target.closest('#e2ee-backup')) {
      var info = $('#e2eeinfo'); info.close();
      ensureKeys().then(function (rec) { return dialog('backup', null, rec); }).then(openInfo, function () {});
    }
    if (e.target.closest('#e2ee-accept')) {                          // the person confirms the new key: remember it, forget old "verified"
      var th = document.getElementById('thread');
      try { localStorage.setItem('e2ee-peer-' + th.dataset.peer, th.dataset.peerPub); localStorage.removeItem('e2ee-ok-' + th.dataset.peer); } catch (x) {}
      delete th.dataset.keyChanged; var ch = $('#e2ee-changed'); if (ch) ch.hidden = true; markLock(th);
    }
    if (e.target.closest('#e2ee-verify')) {
      var th2 = document.getElementById('thread');
      try { localStorage.setItem('e2ee-ok-' + th2.dataset.peer, th2.dataset.peerPub); } catch (x) {}
      $('#e2eeinfo').close(); markLock(th2); openInfo();
    }
    if (e.target.closest('#e2ee-code')) checkCode($('#e2ee-code'));
    if (e.target.closest('#e2ee-unlock')) { ensureKeys().then(function () { var b = $('#e2ee-banner'); if (b) b.hidden = true; var t = document.getElementById('thread'); if (t) return DOM.decrypt(t); }).catch(function () {}); }
  });

  document.addEventListener('DOMContentLoaded', function () {
    var t = document.getElementById('thread');
    if (t && t.dataset.e2ee) { DOM.init(t); markLock(t); }
    else E.loadLocal(ME).then(function (rec) { if (!rec) { var b = $('#e2ee-banner'); if (b) b.hidden = false; } }).catch(function () {});
  });
})();
