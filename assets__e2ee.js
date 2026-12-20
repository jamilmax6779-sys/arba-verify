/*
 * arba end-to-end encryption for private messages.
 *
 *  - Every person has an ECDH P-256 key pair made in THEIR browser, automatically and silently on their first visit, so anybody can
 *    be written to straight away. The server stores only the public key. The private key stays in the browser (IndexedDB).
 *  - Optional: the person can back the private key up with a passphrase (AES-GCM, PBKDF2 600k rounds; the passphrase never leaves the
 *    browser) to read their messages on another device or after clearing the browser.
 *  - Two people derive the same AES-256-GCM key from ECDH(my private, their public) + HKDF. The server only ever sees ciphertext.
 *  - Franking: each message carries a random franking key inside the encrypted part, and a commitment HMAC(key, content) outside it.
 *    If the RECEIVER reports a message, their browser reveals the content and the key, and the server can verify them against the
 *    commitment: the report cannot be forged and nothing else in the conversation is exposed.
 *  - Photos are encrypted in the browser with a one-time key stored inside the message.
 */
(function (root) {
  'use strict';
  var subtle = root.crypto && root.crypto.subtle;
  var enc = new TextEncoder(), dec = new TextDecoder();
  var EC = {name: 'ECDH', namedCurve: 'P-256'};
  var E = {};

  function b64(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
  function unb64(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function rnd(n) { return root.crypto.getRandomValues(new Uint8Array(n)); }
  E.b64 = b64; E.unb64 = unb64; E.hex = hex;

  /* ---------- passphrase wrapping of the private key ---------- */
  var ROUNDS = 600000;   // new backups; the count is stored inside each backup, so older 300k backups still open
  function pbkdf(pass, salt, rounds) {
    return subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return subtle.deriveKey({name: 'PBKDF2', salt: salt, iterations: rounds || 300000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    });
  }
  function wrap(plain, pass) {
    var salt = rnd(16), iv = rnd(12);
    return pbkdf(pass, salt, ROUNDS).then(function (key) { return subtle.encrypt({name: 'AES-GCM', iv: iv}, key, plain); })
      .then(function (ct) { return {v: 1, i: ROUNDS, s: b64(salt), iv: b64(iv), ct: b64(ct)}; });
  }

  /** New key pair. Returns {pub: base64, wrapped: json string, priv: non-extractable CryptoKey}. */
  E.generate = function (pass) {
    var out = {};
    return subtle.generateKey(EC, true, ['deriveBits']).then(function (kp) {
      return Promise.all([subtle.exportKey('raw', kp.publicKey), subtle.exportKey('pkcs8', kp.privateKey)]);
    }).then(function (ex) {
      out.pub = b64(ex[0]);
      return wrap(ex[1], pass).then(function (w) { out.wrapped = JSON.stringify(w); return subtle.importKey('pkcs8', ex[1], EC, false, ['deriveBits']); });
    }).then(function (priv) { out.priv = priv; return out; });
  };
  /** Wrong passphrase => the promise rejects. */
  E.unwrap = function (wrappedJson, pass) {
    var w = JSON.parse(wrappedJson);
    return pbkdf(pass, unb64(w.s), parseInt(w.i, 10) || 300000).then(function (key) { return subtle.decrypt({name: 'AES-GCM', iv: unb64(w.iv)}, key, unb64(w.ct)); })
      .then(function (pkcs8) { return subtle.importKey('pkcs8', pkcs8, EC, true, ['deriveBits']); });
  };

  /** Silent set-up (no passphrase): new key pair, the private key stays in THIS browser. Returns {pub: base64, priv: CryptoKey}.
   *  The private key is extractable only so the person can later back it up with a passphrase (E.wrapPrivate); it never leaves the browser otherwise. */
  E.generateDevice = function () {
    return subtle.generateKey(EC, true, ['deriveBits']).then(function (kp) {
      return subtle.exportKey('raw', kp.publicKey).then(function (raw) { return {pub: b64(raw), priv: kp.privateKey}; });
    });
  };
  /** Optional backup: the private key wrapped with a passphrase (JSON string), safe to store on the server. */
  E.wrapPrivate = function (priv, pass) {
    return subtle.exportKey('pkcs8', priv).then(function (p8) { return wrap(p8, pass); }).then(function (w) { return JSON.stringify(w); });
  };

  /* ---------- keys kept in this browser (IndexedDB) ---------- */
  function idb() {
    return new Promise(function (res, rej) {
      var r = root.indexedDB.open('arba-e2ee', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('keys', {keyPath: 'uid'}); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  E.loadLocal = function (uid) {
    return idb().then(function (db) { return new Promise(function (res, rej) { var q = db.transaction('keys').objectStore('keys').get(uid); q.onsuccess = function () { res(q.result || null); }; q.onerror = function () { rej(q.error); }; }); });
  };
  E.saveLocal = function (uid, priv, pub) {
    return idb().then(function (db) { return new Promise(function (res, rej) { var q = db.transaction('keys', 'readwrite').objectStore('keys').put({uid: uid, priv: priv, pub: pub}); q.onsuccess = function () { res(); }; q.onerror = function () { rej(q.error); }; }); });
  };

  /* ---------- the key two people share ---------- */
  var cache = {};
  E.convKey = function (priv, peerPubB64, a, b) {
    var ck = peerPubB64 + ':' + a + ':' + b;
    if (cache[ck]) return Promise.resolve(cache[ck]);
    return subtle.importKey('raw', unb64(peerPubB64), EC, false, []).then(function (pub) {
      return subtle.deriveBits({name: 'ECDH', public: pub}, priv, 256);
    }).then(function (bits) { return subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']); })
      .then(function (hk) {
        return subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: enc.encode(Math.min(a, b) + ':' + Math.max(a, b)), info: enc.encode('arba-dm-v1')}, hk, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
      }).then(function (k) { cache[ck] = k; return k; });
  };

  function hmac(keyBytes, text) {
    return subtle.importKey('raw', keyBytes, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']).then(function (k) { return subtle.sign('HMAC', k, enc.encode(text)); });
  }

  /** content = {t: text, i?: {k, iv, m}}  =>  {ct, iv, commit} */
  E.seal = function (key, content) {
    var S = JSON.stringify(content), fk = rnd(32), iv = rnd(12);
    return hmac(fk, S).then(function (mac) {
      var plain = enc.encode(JSON.stringify({s: S, f: b64(fk)}));
      return subtle.encrypt({name: 'AES-GCM', iv: iv}, key, plain).then(function (ct) { return {ct: b64(ct), iv: b64(iv), commit: hex(mac)}; });
    });
  };
  /** => {content, S, f, verified}. verified=false means the sender's commitment does not match the content. */
  E.open = function (key, ctB64, ivB64, commitHex) {
    return subtle.decrypt({name: 'AES-GCM', iv: unb64(ivB64)}, key, unb64(ctB64)).then(function (plain) {
      var o = JSON.parse(dec.decode(plain));
      return hmac(unb64(o.f), o.s).then(function (mac) { return {content: JSON.parse(o.s), S: o.s, f: o.f, verified: hex(mac) === commitHex}; });
    });
  };

  /* ---------- photos ---------- */
  E.sealBlob = function (bytes) {
    var k = rnd(32), iv = rnd(12);
    return subtle.importKey('raw', k, {name: 'AES-GCM'}, false, ['encrypt']).then(function (key) { return subtle.encrypt({name: 'AES-GCM', iv: iv}, key, bytes); })
      .then(function (ct) { return {data: ct, k: b64(k), iv: b64(iv)}; });
  };
  E.openBlob = function (bytes, kB64, ivB64) {
    return subtle.importKey('raw', unb64(kB64), {name: 'AES-GCM'}, false, ['decrypt']).then(function (key) { return subtle.decrypt({name: 'AES-GCM', iv: unb64(ivB64)}, key, bytes); });
  };

  /** Safety number: both people see the same digits when nobody is in the middle. */
  E.fingerprint = function (pubA, pubB) {
    var l = [pubA, pubB].sort();
    return subtle.digest('SHA-256', enc.encode(l[0] + '|' + l[1])).then(function (d) {
      var h = hex(d).slice(0, 40), out = [];
      for (var i = 0; i < h.length; i += 5) out.push(h.slice(i, i + 5));
      return out.join(' ');
    });
  };

  root.E2EE = E;
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);
