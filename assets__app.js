/* arba v4 front-end: progressive enhancement. Every form also works without JavaScript. */
(function () {
  'use strict';
  var T = {}; try { T = JSON.parse(document.getElementById('app-t').textContent) || {}; } catch (x) {}
  var BASE = document.documentElement.dataset.base || '';
  var HDR = {'X-Requested-With': 'fetch', 'X-Lang': document.documentElement.lang || ''};   // X-Lang: server messages come back in the page's language
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* JSON from the server, tolerant of free hosts that append their own HTML/analytics snippet to responses. */
  function parseJSON(txt) {
    try { return JSON.parse(txt); }
    catch (e) { var a = txt.indexOf('{'), b = txt.lastIndexOf('}'); if (a >= 0 && b > a) return JSON.parse(txt.slice(a, b + 1)); throw e; }
  }
  function asJSON(r) { return r.text().then(parseJSON); }
  window.arbaJSON = asJSON;

  /* ---------- toasts (flash banners become toasts when JS is on) ---------- */
  function toast(msg, type) {
    var box = $('#toasts'); if (!box || !msg) return;
    var d = document.createElement('div');
    d.className = 'toast' + (type === 'err' ? ' err' : '');
    d.textContent = msg; box.appendChild(d);
    setTimeout(function () { d.classList.add('out'); setTimeout(function () { d.remove(); }, 320); }, 3400);
  }
  $$('.flash[data-toast]').forEach(function (f) { toast(f.textContent.trim(), f.classList.contains('err') ? 'err' : 'ok'); });

  /* ---------- theme ---------- */
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-theme-toggle]')) return;
    var cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('arba-theme', next); } catch (x) {}
  });

  /* ---------- dialogs ---------- */
  function confirmBox(msg) {
    return new Promise(function (res) {
      var d = $('#confirmdlg');
      if (!d || !d.showModal) { res(window.confirm(msg)); return; }
      $('#confirm-msg').textContent = msg; d.returnValue = '';
      d.addEventListener('close', function h() { d.removeEventListener('close', h); res(d.returnValue === 'ok'); });
      d.showModal();
    });
  }
  document.addEventListener('click', function (e) {
    var dlg = e.target;
    if (dlg.tagName === 'DIALOG') {                                   // click on the backdrop only (not the dialog's own padding)
      var r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
    }
    var c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close();
  });

  /* ---------- menus (<details>) ---------- */
  function closeMenus(except) { $$('details.menu[open]').forEach(function (m) { if (m !== except) m.removeAttribute('open'); }); }
  document.addEventListener('click', function (e) {
    var m = e.target.closest('details.menu');
    closeMenus(m);
    if (m && e.target.closest('.dd-i') && !e.target.closest('form')) m.removeAttribute('open');
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenus(); });

  /* ---------- forms: confirm + AJAX ---------- */
  var handlers = {
    like: function (f, d) {
      var card = f.closest('.post'), b = f.querySelector('.pbtn');
      b.classList.toggle('liked', d.liked);
      if (d.liked) { b.classList.add('pop'); setTimeout(function () { b.classList.remove('pop'); }, 350); }
      card.querySelector('.lc').textContent = d.likes;
      card.querySelector('.lk').classList.toggle('hide', !d.likes);
      syncCounts(card);
    },
    comment: function (f, d) {
      var card = f.closest('.post');
      card.querySelector('.cm-list').insertAdjacentHTML('beforeend', d.html);
      card.querySelector('.cc').textContent = d.count_text;
      f.querySelector('input[name=body]').value = '';
      syncCounts(card);
    },
    post: function (f, d) {
      var posts = $('#posts'), empty = $('#feed-empty'); if (empty) empty.remove();
      posts.insertAdjacentHTML('afterbegin', d.html);
      if (posts.firstElementChild) posts.firstElementChild.classList.add('fresh');
      f.reset(); clearPhoto(f); clearPdf(f); autosize($('textarea', f)); updateCount(f);
    },
    delete: function (f, d) {
      var act = f.querySelector('[name=action]').value;
      if (act === 'delete_comment') {
        var cm = f.closest('.cm'), card = f.closest('.post');
        cm.remove();
        if (card) { card.querySelector('.cc').textContent = d.count_text || ''; syncCounts(card); }
      } else {
        var post = f.closest('.post');
        if (/post\.php$/.test(location.pathname)) { location.href = BASE + 'index.php'; return; }
        post.classList.add('removing'); setTimeout(function () { post.remove(); }, 260);
      }
    },
    edit: function (f, d) {
      var card = f.closest('.post'), p = card.querySelector('.pbody');
      p.innerHTML = d.body_html; p.hidden = d.body === ''; p.classList.toggle('big', !!d.big);
      f.hidden = true;
      var meta = card.querySelector('.pmeta small');
      if (meta && meta.textContent.indexOf(T.edited) < 0) meta.insertAdjacentHTML('beforeend', ' · ' + T.edited);
    },
    follow: function (f, d) {
      var a = f.querySelector('[name=action]'), b = f.querySelector('button');
      a.value = d.following ? 'unfollow' : 'follow';
      b.textContent = d.following ? f.dataset.tUnfollow : f.dataset.tFollow;
      b.classList.toggle('ghost', d.following);
    },
    report: function (f, d) { f.closest('dialog').close(); toast(d.msg); },
    reload: function () { location.reload(); }
  };
  function syncCounts(card) {
    var has = card.querySelector('.lc').textContent !== '0' || card.querySelector('.cc').textContent.trim() !== '';
    card.querySelector('.pcounts').classList.toggle('none', !has);
  }
  function ajaxSubmit(f) {
    if (f.dataset.busy) return;
    f.dataset.busy = 1;
    var btn = f.querySelector('button:not([type=button])'); if (btn) btn.classList.add('loading');
    fetch(f.getAttribute('action'), {method: 'POST', body: new FormData(f), headers: HDR, credentials: 'same-origin'})
      .then(function (r) { if (r.status === 401) { location.href = BASE + 'login.php'; throw 0; } return asJSON(r); })
      .then(function (d) {
        if (!d.ok) { if (d.msg) toast(d.msg, 'err'); return; }
        handlers[f.dataset.ajax](f, d);
      })
      .catch(function (e) { if (e !== 0) toast(T.net, 'err'); })
      .then(function () { delete f.dataset.busy; if (btn) btn.classList.remove('loading'); });
  }
  function go(f) { if (f.dataset.ajax && handlers[f.dataset.ajax]) ajaxSubmit(f); else f.submit(); }
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!(f instanceof HTMLFormElement)) return;
    if (f.dataset.confirm) {
      e.preventDefault();
      confirmBox(f.dataset.confirm).then(function (ok) { if (ok) go(f); });
    } else if (f.dataset.ajax && handlers[f.dataset.ajax]) {
      e.preventDefault(); ajaxSubmit(f);
    }
  });

  /* ---------- click helpers ---------- */
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-focus]'))) { var i = $(el.dataset.focus); if (i) i.focus(); }

    if ((el = e.target.closest('.view-all'))) {                      // load every comment of a post
      el.disabled = true;
      fetch(BASE + 'comments.php?id=' + el.dataset.post, {headers: HDR, credentials: 'same-origin'})
        .then(function (r) { return r.text(); })
        .then(function (h) { el.closest('.cm-list').innerHTML = h; })
        .catch(function () { el.disabled = false; });
    }
    if ((el = e.target.closest('.more a'))) { e.preventDefault(); loadMore(el.closest('.more')); }

    if ((el = e.target.closest('[data-copy]'))) {
      var url = new URL(el.dataset.copy, location.href).href;
      var done = function () { toast(T.copied); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, done);
      else { var ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (x) {} ta.remove(); done(); }
    }
    if ((el = e.target.closest('[data-edit]'))) {
      var card = el.closest('.post'), form = $('.edit-form', card);
      $('.pbody', card).hidden = true; form.hidden = false;
      var ta2 = $('textarea', form); autosize(ta2); ta2.focus(); ta2.setSelectionRange(ta2.value.length, ta2.value.length);
    }
    if ((el = e.target.closest('[data-edit-cancel]'))) {
      var c2 = el.closest('.post'), p = $('.pbody', c2);
      el.closest('form').hidden = true; p.hidden = p.innerHTML.trim() === '';
    }
    if ((el = e.target.closest('[data-report]'))) {
      var d = $('#reportdlg'); if (!d) return;
      d.querySelector('[name=kind]').value = el.dataset.report;
      d.querySelector('[name=id]').value = el.dataset.id;
      d.querySelector('[name=note]').value = '';
      var evS = '', evF = '', bb = el.dataset.report === 'dm' ? el.closest('.bubble') : null;   // a report about an encrypted message carries the reporter's proof
      if (bb) { evS = bb.dataset.evS || ''; evF = bb.dataset.evF || ''; }
      d.querySelector('[name=ev_s]').value = evS; d.querySelector('[name=ev_f]').value = evF;
      d.showModal();
    }
    if ((el = e.target.closest('.pimg'))) {                          // lightbox
      var lb = $('#lightbox'); if (lb && lb.showModal) { lb.querySelector('img').src = el.dataset.full || el.src; lb.showModal(); }
    }
    if ((el = e.target.closest('[data-expand]'))) {                  // "read more" on long stories
      var pb = el.previousElementSibling; pb.classList.toggle('open');
      el.textContent = pb.classList.contains('open') ? el.dataset.less : el.dataset.more;
    }
    if ((el = e.target.closest('[data-toggle-pass]'))) {
      var inp = el.closest('.pass').querySelector('input'); inp.type = inp.type === 'password' ? 'text' : 'password';
    }
    if ((el = e.target.closest('[data-clear-photo]'))) clearPhoto(el.closest('form'));
    if ((el = e.target.closest('[data-copy-code]'))) {               // copy the recovery code
      var src = document.getElementById(el.dataset.copyCode);
      if (src && navigator.clipboard) navigator.clipboard.writeText(src.textContent); el.textContent = '\u2713';
    }
    if ((el = e.target.closest('[data-refresh-captcha]'))) { var ci = el.previousElementSibling; if (ci) ci.src = 'captcha.php?r=' + Date.now(); }
    if ((el = e.target.closest('.tabbar .plus')) && $('#compose')) {   // already on the feed: just focus the composer
      e.preventDefault(); window.scrollTo({top: 0, behavior: 'smooth'}); $('#compose textarea').focus();
    }
  });
  if (location.hash === '#compose' && $('#compose textarea')) setTimeout(function () { $('#compose textarea').focus(); }, 150);

  /* ---------- composer: auto-grow, counter, photo preview, client-side shrink ---------- */
  function autosize(t) { if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 320) + 'px'; }
  function updateCount(f) {
    var t = $('textarea', f), c = $('[data-count]', f); if (!t || !c) return;
    var n = t.value.length; c.hidden = n < 8000; c.textContent = n + '/10000';
  }
  document.addEventListener('input', function (e) {
    if (e.target.matches('.compose textarea, .edit-form textarea')) { autosize(e.target); updateCount(e.target.closest('form')); }
  });
  function clearPhoto(f) {
    var fi = $('input[type=file]', f), pv = $('.preview', f); if (!fi) return;
    fi.value = ''; f.classList.remove('has-file');
    if (pv) { pv.hidden = true; var im = $('img', pv); if (im.src) URL.revokeObjectURL(im.src); im.removeAttribute('src'); }
    var n = $('#fname', f); if (n && n.dataset.label) n.textContent = n.dataset.label;
  }
  function clearPdf(f) { var n = $('#pdfname', f); if (n && n.dataset.label) n.textContent = n.dataset.label; }
  // Phones take 4-8 MB photos: shrink them in the browser first, so uploads are fast on mobile data.
  function shrink(file, max) {
    return new Promise(function (res) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !window.DataTransfer) { res(file); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        // JPEGs are always re-drawn: that drops the hidden GPS position / camera data. (Private chat photos are encrypted, so the server cannot clean them.)
        if (s === 1 && file.size < 1500000 && file.type !== 'image/jpeg') { res(file); return; }
        var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { res(b && (b.size < file.size || file.type === 'image/jpeg') ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', {type: 'image/jpeg'}) : file); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); res(file); };
      img.src = url;
    });
  }
  document.addEventListener('change', function (e) {
    var fi = e.target;
    if (!fi.matches('input[type=file][accept^=image]')) return;
    var f = fi.closest('form'), file = fi.files[0]; if (!file) { f.classList.remove('has-file'); if ($('.preview', f)) clearPhoto(f); return; }
    shrink(file, 1600).then(function (out) {
      if (out !== file) { var dt = new DataTransfer(); dt.items.add(out); fi.files = dt.files; }
      if (out.size > 3 * 1024 * 1024) { toast(T.img, 'err'); fi.value = ''; return; }
      f.classList.add('has-file');
      var pv = $('.preview', f);
      if (pv) { $('img', pv).src = URL.createObjectURL(out); pv.hidden = false; }
      var n = $('#fname', f); if (n) { if (!n.dataset.label) n.dataset.label = n.textContent; n.textContent = out.name.slice(0, 22); }
    });
  });

  document.addEventListener('change', function (e) {             // PDF for books and stories
    var fi = e.target;
    if (!fi.matches('input[type=file][name=file]')) return;
    var f = fi.closest('form'), file = fi.files[0], n = $('#pdfname', f);
    if (!file) { if (n) n.textContent = n.dataset.label; return; }
    if (file.size > 8 * 1024 * 1024) { toast(T.pdf, 'err'); fi.value = ''; if (n) n.textContent = n.dataset.label; return; }
    if (n) n.textContent = file.name.slice(0, 22);
  });

  /* ---------- infinite scroll ---------- */
  function loadMore(box) {
    if (!box || box.dataset.busy) return;
    box.dataset.busy = 1; box.classList.add('loading');
    var url = box.dataset.next + (box.dataset.next.indexOf('?') < 0 ? '?' : '&') + 'frag=1';
    fetch(url, {headers: HDR, credentials: 'same-origin'})
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(function (h) {
        var parent = box.parentNode;
        box.insertAdjacentHTML('afterend', h); box.remove();
        watch(parent.querySelector('.more'));
      })
      .catch(function () { delete box.dataset.busy; box.classList.remove('loading'); });
  }
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); loadMore(en.target); } });
  }, {rootMargin: '700px 0px'}) : null;
  function watch(el) { if (io && el) io.observe(el); }
  watch($('.more'));

  /* ---------- message times (computed in the reader's own time zone) ---------- */
  function stamp(root) {
    $$('time.bt[data-age]', root).forEach(function (t) {
      if (t.textContent) return;
      t.textContent = new Date(Date.now() - (+t.dataset.age) * 1000).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
    });
  }

  /* ---------- chat thread: incremental polling ---------- */
  var thread = $('#thread');
  if (thread) {
    var id = thread.dataset.with, last = parseInt(thread.dataset.last, 10) || 0;
    var url = thread.dataset.url || ('messages.php?with=' + id);   // private chat by default, or e.g. group.php?id=5
    var delay = 4000, idle = 0, timer = null, busy = false, again = false;
    var toBottom = function () { thread.scrollTop = thread.scrollHeight; };
    var isNear = function () { return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140; };
    stamp(thread); toBottom();

    var schedule = function () {
      clearTimeout(timer);
      if (document.hidden) return;                       // no polling while the tab is in the background
      timer = setTimeout(function () { refresh(false); }, delay);
    };
    var refresh = function (force) {
      if (busy) { again = again || force; return; }
      busy = true;
      fetch(BASE + url + '&poll=1&after=' + last, {headers: HDR, credentials: 'same-origin'})
        .then(function (r) { return asJSON(r); })
        .then(function (d) {
          if (d.html) {
            var near = isNear(), ph = $('.center-msg', thread); if (ph) ph.remove();
            thread.insertAdjacentHTML('beforeend', d.html); stamp(thread);
            if (thread.dataset.e2ee && window.E2EE_DOM) E2EE_DOM.decrypt(thread);
            last = d.last; idle = 0; delay = 4000;
            if (near || force) toBottom();
          } else { idle++; delay = Math.min(4000 + idle * 2000, 20000); }   // nothing new: back off up to 20 s
        })
        .catch(function () { delay = Math.min(delay * 2, 30000); })
        .then(function () { busy = false; if (again) { again = false; refresh(true); } else schedule(); });
    };
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { delay = 4000; idle = 0; refresh(false); } else clearTimeout(timer);
    });
    schedule();

    thread.addEventListener('click', function (e) {
      var del = e.target.closest('.mdel');                     // delete my own message
      if (del) {
        confirmBox(del.dataset.msg).then(function (ok) {
          if (!ok) return;
          // The CSRF token must come from a POST form. The message form is missing when the other person cannot receive messages yet,
          // and falling back to "the first form" picked the search box (no token), so the server refused and the page said "connection problem".
          var src = $('#msgform') || $('#e2ee-token') || $('form[method=post]'), fd = new FormData(src);
          ['body', 'image', 'do', 'back', 'blob', 'ct', 'iv', 'commit', 'enc'].forEach(function (k) { fd.delete(k); });
          fd.set('action', 'msg_delete'); fd.set('kind', del.dataset.del); fd.set('id', del.dataset.id);
          fetch(BASE + 'actions.php', {method: 'POST', body: fd, headers: HDR, credentials: 'same-origin'})
            .then(function (r) { return r.text(); })
            .then(function (txt) { return parseJSON(txt); })
            .then(function (d) {
              if (d.ok) { var b = del.closest('.gmsg') || del.closest('.bubble'); if (b) b.remove(); }
              else toast(d.msg || T.generic || T.net, 'err');
            })
            .catch(function () { toast(T.net, 'err'); });
        });
        return;
      }
      var btn = e.target.closest('.older'); if (!btn) return;          // earlier messages
      btn.disabled = true;
      fetch(BASE + url + '&history=1&before=' + btn.dataset.first, {headers: HDR, credentials: 'same-origin'})
        .then(function (r) { return asJSON(r); })
        .then(function (d) {
          var h0 = thread.scrollHeight;
          btn.insertAdjacentHTML('afterend', d.html); stamp(thread);
          if (thread.dataset.e2ee && window.E2EE_DOM) E2EE_DOM.decrypt(thread);
          thread.scrollTop += thread.scrollHeight - h0;       // keep the reader where they were
          if (d.more) { btn.dataset.first = d.first; btn.disabled = false; } else btn.remove();
        })
        .catch(function () { btn.disabled = false; });
    });

    var form = $('#msgform');
    if (form) {
      var fileIn = form.querySelector('input[type=file]');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = form.querySelector('input[name=body]');
        var hasFile = fileIn && fileIn.files && fileIn.files.length;
        if ((!input.value.trim() && !hasFile) || form.dataset.busy) return;
        form.dataset.busy = 1; form.classList.add('sending');
        // Private chats are encrypted here, before anything is sent. If the encryption script is missing the message is NOT sent in the clear.
        var bodyP;
        if (!thread.dataset.e2ee) bodyP = Promise.resolve(new FormData(form));
        else if (window.E2EE_DOM && typeof E2EE_DOM.prepare === 'function') bodyP = E2EE_DOM.prepare(form);
        else bodyP = Promise.reject(new Error('noscript'));
        bodyP.then(function (fd) { return fetch(form.getAttribute('action'), {method: 'POST', body: fd, headers: HDR, credentials: 'same-origin'}); })
          .then(function (r) { return asJSON(r); })
          .then(function (d) {
            if (!d.ok) { if (d.msg) toast(d.msg, 'err'); return; }
            input.value = ''; clearPhoto(form);
            delay = 4000; idle = 0; refresh(true);
          })
          .catch(function (er) { var m = er && er.message, E2 = window.E2T || {};
            if (m === 'noscript' && window.E2DIAG) { toast('[' + window.E2DIAG + ']', 'err'); return; }
            toast(m === 'changed' ? E2.changed_block : m === 'nokey' ? E2.nopeer : m === 'cancel' ? E2.locked : m === 'noscript' ? ((window.E2EE_DOM && E2EE_DOM.insecure && E2.https) || (window.E2EE_DOM && E2EE_DOM.unsupported && E2.unsupported) || E2.noscript || T.net) : T.net, 'err'); })
          .then(function () { delete form.dataset.busy; form.classList.remove('sending'); input.focus(); });
      });
    }
  }

  /* ---------- installable app + faster repeat visits ---------- */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register(BASE + 'sw.js').catch(function () {}); });
  }
})();
