/* CampuSlot assistant: browser side. Renders structured replies from POST /api/chatbot. */
(function () {
  'use strict';
  var root = document.getElementById('szChat');
  if (!root) return;

  var launch = document.getElementById('szcLaunch');
  var panel = document.getElementById('szcPanel');
  var log = document.getElementById('szcLog');
  var chipsEl = document.getElementById('szcChips');
  var form = document.getElementById('szcForm');
  var input = document.getElementById('szcInput');
  var badge = document.getElementById('szcBadge');
  var loggedIn = root.getAttribute('data-logged-in') === '1';

  var LOG_KEY = 'szc_log_v1';
  var DRAFT_KEY = 'szc_draft_v1';
  var SEEN_KEY = 'szc_seen_v1';
  var busy = false;
  var transcript = [];       // [{who:'me'|'bot', text?, blocks?:[]}]
  var lastChips = [];

  function store(key, val) { try { sessionStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function load(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch (e) { return null; } }

  /* ---------- safe text formatting ---------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmt(text) {
    var lines = esc(text).split('\n'), out = '', inList = false;
    lines.forEach(function (line) {
      var li = /^- (.*)$/.exec(line);
      if (li) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + inline(li[1]) + '</li>'; }
      else { if (inList) { out += '</ul>'; inList = false; } out += (out && !/<\/ul>$/.test(out) ? '<br>' : '') + inline(line); }
    });
    if (inList) out += '</ul>';
    return out;
  }
  function inline(s) {
    return s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, function (m, label, href) {
        if (href.indexOf('//') === 0) return label;
        return '<a href="' + href + '">' + label + '</a>';
      });
  }
  function safeImg(src) { return typeof src === 'string' && /^\/[A-Za-z0-9._\-\/]+$/.test(src) && src.indexOf('//') !== 0 ? src : ''; }

  /* ---------- rendering ---------- */
  function scrollDown() { log.scrollTop = log.scrollHeight; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function addUser(text, silent) {
    log.appendChild(el('div', 'szc-msg me', esc(text)));
    if (!silent) { transcript.push({ who: 'me', text: text }); store(LOG_KEY, transcript.slice(-40)); }
    scrollDown();
  }

  function renderBlock(b) {
    var node;
    if (b.type === 'text') {
      node = el('div', 'szc-msg bot', fmt(b.text));
    } else if (b.type === 'rooms') {
      node = el('div', 'szc-rooms');
      b.rooms.forEach(function (r) {
        var img = safeImg(r.image);
        var card = el('div', 'szc-room');
        var ph = el('div', 'ph');
        if (img) ph.style.backgroundImage = 'url("' + img + '")';
        else ph.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 21V6l8-3 8 3v15"/><path d="M9 21v-5h6v5"/></svg>';
        var info = el('div', '', '<b>' + esc(r.name) + '</b><small>' + esc(r.sub) + '</small>');
        var btn = el('button', '', 'Reserve'); btn.type = 'button';
        btn.addEventListener('click', function () { send({ action: 'pick_room', value: r.id }, 'Reserve ' + r.name); });
        card.appendChild(ph); card.appendChild(info); card.appendChild(btn);
        node.appendChild(card);
      });
    } else if (b.type === 'summary') {
      node = el('div', 'szc-summary');
      var html = '<h4>' + esc(b.title) + '</h4><dl>';
      b.rows.forEach(function (r) { html += '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; });
      node = el('div', 'szc-summary', html + '</dl>');
    } else if (b.type === 'list') {
      node = el('div', 'szc-list');
      b.rows.forEach(function (r) {
        node.appendChild(el('div', '', '<span><strong>' + esc(r.title) + '</strong><small>' + esc(r.sub) + '</small></span><em class="' + esc(r.status) + '">' + esc(r.status) + '</em>'));
      });
    }
    return node;
  }

  function renderChips(chips) {
    chipsEl.innerHTML = '';
    lastChips = chips || [];
    lastChips.forEach(function (c) {
      var b = el('button', 'szc-chip' + (c.kind ? ' ' + c.kind : ''), esc(c.label));
      b.type = 'button';
      b.addEventListener('click', function () {
        if (c.href) { window.location.href = c.href; return; }
        if (c.action) { send({ action: c.action, value: c.value }, c.kind === 'danger' || c.action === 'confirm' || c.action === 'cancel_pick' ? c.label : null); return; }
        if (c.message) send({ message: c.message });
      });
      chipsEl.appendChild(b);
    });
  }

  function showReply(res, silent) {
    (res.replies || []).forEach(function (b) {
      var n = renderBlock(b); if (n) log.appendChild(n);
    });
    renderChips(res.chips);
    if (!silent) {
      transcript.push({ who: 'bot', replies: res.replies || [], chips: res.chips || [] });
      store(LOG_KEY, transcript.slice(-40));
    }
    scrollDown();
  }

  function typing(on) {
    var t = document.getElementById('szcTyping');
    if (on && !t) {
      t = el('div', 'szc-typing', '<i></i><i></i><i></i>'); t.id = 'szcTyping'; log.appendChild(t); scrollDown();
    } else if (!on && t) t.remove();
  }

  /* ---------- network ---------- */
  function post(payload) {
    return fetch('/api/chatbot', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); });
  }

  function send(payload, userLabel) {
    if (busy) return;
    var label = userLabel != null ? userLabel : (payload.message || null);
    if (label) addUser(label);
    chipsEl.innerHTML = '';
    busy = true; typing(true);
    var started = Date.now();
    post(payload).then(function (res) {
      var wait = Math.max(0, 350 - (Date.now() - started)); // keep the typing dots visible for a beat
      setTimeout(function () {
        typing(false); busy = false;
        if (res.draft) store(DRAFT_KEY, res.draft); else if (res.draft === null) store(DRAFT_KEY, null);
        showReply(res);
        input.focus();
      }, wait);
    }).catch(function () {
      typing(false); busy = false;
      showReply({ replies: [{ type: 'text', text: 'I can\u2019t reach the server right now. Please check your connection and try again.' }], chips: lastChips });
    });
  }

  /* ---------- open / close ---------- */
  function setOpen(open) {
    root.classList.toggle('open', open);
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
    launch.setAttribute('aria-expanded', open ? 'true' : 'false');
    launch.setAttribute('aria-label', open ? 'Close CampuSlot assistant' : 'Open CampuSlot assistant');
    if (open) {
      badge.classList.remove('on'); store(SEEN_KEY, 1);
      if (!log.childNodes.length) boot();
      setTimeout(function () { input.focus(); scrollDown(); }, 280);
    }
  }
  function boot() {
    var saved = load(LOG_KEY);
    if (saved && saved.length) {
      transcript = saved;
      saved.forEach(function (m) {
        if (m.who === 'me') addUser(m.text, true);
        else showReply(m, true);
      });
      var draft = load(DRAFT_KEY);
      if (loggedIn && draft && draft.date) {
        var chips = (lastChips || []).slice();
        chips.unshift({ label: 'Continue booking', kind: 'primary', action: 'resume', value: draft });
        renderChips(chips);
      }
    } else {
      busy = true; typing(true);
      post({ action: 'init' }).then(function (res) {
        typing(false); busy = false; showReply(res);
      }).catch(function () {
        typing(false); busy = false;
        showReply({ replies: [{ type: 'text', text: 'Hi! I\u2019m the CampuSlot assistant. I can\u2019t connect right now, but you can still use the Availability page.' }], chips: [{ label: 'Open availability', href: '/search.php' }] });
      });
    }
  }

  launch.addEventListener('click', function () { setOpen(!root.classList.contains('open')); });
  document.getElementById('szcClose').addEventListener('click', function () { setOpen(false); launch.focus(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root.classList.contains('open')) { setOpen(false); launch.focus(); } });
  document.getElementById('szcReset').addEventListener('click', function () {
    store(LOG_KEY, null); store(DRAFT_KEY, null); transcript = []; log.innerHTML = ''; chipsEl.innerHTML = '';
    busy = false; post({ action: 'reset' }).then(function () { boot(); }).catch(boot);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value.trim(); if (!v) return;
    input.value = ''; send({ message: v });
  });

  // other buttons on the page can open the chat: <a data-open-chat>
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-open-chat]');
    if (t) { e.preventDefault(); setOpen(true); var m = t.getAttribute('data-chat-message'); if (m) setTimeout(function () { send({ message: m }); }, 450); }
  });
  window.CampuSlotChat = window.SpacezyChat = { open: function () { setOpen(true); }, close: function () { setOpen(false); } };

  // a gentle nudge once per browser session
  if (!load(SEEN_KEY)) setTimeout(function () { if (!root.classList.contains('open')) badge.classList.add('on'); }, 4000);
})();
