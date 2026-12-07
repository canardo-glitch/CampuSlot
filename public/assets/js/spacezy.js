/* Spacezy interactions: landing page, user topbar, admin shell.
   Plain JavaScript, no libraries. Respects prefers-reduced-motion. */
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function ready(fn) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); }

  /* ======================= LANDING NAVBAR ======================= */
  function initLandingNav() {
    var header = $('#lpHeader'); if (!header) return;
    var authPage = document.body.classList.contains('auth-page');
    var ham = $('#lpHamburger'), nav = $('#lpNav');
    if (ham && nav) ham.addEventListener('click', function () {
      var open = nav.classList.toggle('open'); ham.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    if (nav) $$('a', nav).forEach(function (a) { a.addEventListener('click', function () { nav.classList.remove('open'); }); });

    function onScroll() { header.classList.toggle('scrolled', window.scrollY > 24); }
    if (!authPage) { window.addEventListener('scroll', onScroll, { passive: true }); onScroll(); }

    var links = $$('.lp-nav-link');
    var sections = $$('[data-nav-section]');
    function setActive(id) { links.forEach(function (l) { l.classList.toggle('active', l.dataset.section === id); }); }
    function spy() {
      if (!sections.length) { setActive('home'); return; }
      var marker = window.scrollY + 140, cur = 'home';
      sections.forEach(function (s) { if (s.offsetTop <= marker) cur = s.getAttribute('data-nav-section'); });
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) cur = 'contact';
      setActive(cur);
    }
    if (!authPage) { window.addEventListener('scroll', spy, { passive: true }); window.addEventListener('resize', spy); spy(); }
  }

  /* ======================= HERO ======================= */
  function initHero() {
    var bg = $('.sz-hero-bg'); if (!bg || reduce) return;
    var hero = bg.parentElement, ticking = false;
    window.addEventListener('scroll', function () {
      if (ticking) return; ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY, h = hero.offsetHeight;
        if (y < h) bg.style.transform = 'translate3d(0,' + (y * 0.22).toFixed(1) + 'px,0)';
        ticking = false;
      });
    }, { passive: true });
  }

  /* ======================= COUNTERS ======================= */
  function initCounters() {
    var els = $$('[data-count]'); if (!els.length) return;
    function run(el) {
      var target = parseFloat(el.getAttribute('data-count')) || 0;
      var suffix = el.getAttribute('data-suffix') || '';
      if (reduce || target === 0) { el.textContent = target + suffix; return; }
      var t0 = null, dur = 1300;
      function step(t) {
        if (!t0) t0 = t; var p = Math.min(1, (t - t0) / dur), eased = 1 - Math.pow(1 - p, 4);
        el.textContent = Math.round(target * eased) + suffix;
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }
    if (!('IntersectionObserver' in window)) { els.forEach(run); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { run(en.target); io.unobserve(en.target); } });
    }, { threshold: 0.5 });
    els.forEach(function (e) { io.observe(e); });
  }

  /* ======================= SERVICE CARDS ======================= */
  function initCards() {
    if (!finePointer || reduce) return;
    $$('.sz-svc').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
        card.style.transform = 'perspective(900px) rotateX(' + ((0.5 - y) * 5).toFixed(2) + 'deg) rotateY(' + ((x - 0.5) * 6).toFixed(2) + 'deg) translateY(-3px)';
      });
      card.addEventListener('pointerleave', function () { card.style.transform = ''; });
    });
  }

  /* ======================= HOW IT WORKS ======================= */
  function initHow() {
    var section = $('#how'); var stack = $('#szStack'); if (!section || !stack) return;
    var steps = $$('.sz-step', section), fill = $('.sz-steps-fill', section), floats = $$('.sz-float', stack), bar = $('#szSearchBar'), typed = $('#szTyped');
    var scenes = $$('.sz-scene', stack), tag = $('#szStageTag'), stepNames = ['Search', 'Select room', 'Reserve', 'Confirm'];
    var timer = null, interacted = false, current = 0, typeTimer = null;
    var phrase = 'Laboratory \u00B7 30 people \u00B7 tomorrow, 2:00 PM';

    function fitStage() {
      var scene = scenes[current - 1], image = scene && $('img', scene), frame = scene && $('.sz-win', scene);
      if (!image || !frame || !image.naturalWidth) return;
      var bar = $('.sz-win-bar', frame);
      var imageHeight = frame.clientWidth * image.naturalHeight / image.naturalWidth;
      stack.style.height = Math.ceil(imageHeight + (bar ? bar.offsetHeight : 0) + stack.clientWidth * .084) + 'px';
    }

    $$('img', stack).forEach(function (image) { image.addEventListener('load', fitStage); });
    window.addEventListener('resize', fitStage);

    function typeText() {
      clearInterval(typeTimer); if (!typed) return;
      if (reduce) { typed.textContent = phrase; return; }
      var i = 0; typed.textContent = '';
      typeTimer = setInterval(function () { typed.textContent = phrase.slice(0, ++i); if (i >= phrase.length) clearInterval(typeTimer); }, 38);
    }
    function activate(n) {
      current = n;
      steps.forEach(function (li, i) { li.classList.toggle('done', i < n - 1); li.classList.toggle('on', i === n - 1); });
      var li = steps[n - 1], list = li.parentElement;
      if (fill) fill.style.height = Math.max(0, li.offsetTop + 16) + 'px';
      stack.setAttribute('data-step', n);
      scenes.forEach(function (s, i) { s.classList.toggle('on', i === n - 1); });
      fitStage();
      if (tag) tag.textContent = 'Step ' + n + ' \u00B7 ' + stepNames[n - 1];
      floats.forEach(function (f) { f.classList.toggle('on', (f.getAttribute('data-for') || '').split(' ').indexOf(String(n)) > -1); });
      if (bar) { bar.classList.toggle('on', n === 1); if (n === 1) typeText(); }
    }
    function autoplay() {
      var n = 1; activate(1);
      timer = setInterval(function () {
        if (interacted) { clearInterval(timer); return; }
        n++; if (n > steps.length) { clearInterval(timer); return; } activate(n);
      }, reduce ? 99999 : 4800);
    }
    steps.forEach(function (li, i) {
      li.addEventListener('click', function () { interacted = true; clearInterval(timer); activate(i + 1); });
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); li.click(); } });
    });
    if (reduce) { activate(steps.length); return; }
    if ('IntersectionObserver' in window) {
      var started = false;
      new IntersectionObserver(function (en, io) {
        if (en[0].isIntersecting && !started) { started = true; autoplay(); io.disconnect(); }
      }, { threshold: 0.35 }).observe(stack);
      activate(1); // visible state before the observer fires
    } else { activate(1); }
    window.addEventListener('resize', function () { activate(current || 1); });
  }

  /* ======================= USER TOPBAR ======================= */
  function initUserNav() {
    var nav = $('#uNav'); if (!nav) return;
    var ind = $('#uNavInd'), links = $$('.u-nav-link', nav), toggle = $('#uToggle');
    function active() { return links.filter(function (l) { return l.classList.contains('active'); })[0] || null; }
    function moveTo(l) {
      if (!ind) return;
      if (!l || getComputedStyle(ind).display === 'none') { ind.classList.remove('ready'); return; }
      ind.style.width = l.offsetWidth + 'px'; ind.style.transform = 'translateX(' + l.offsetLeft + 'px)'; ind.classList.add('ready');
    }
    function settle() { moveTo(active()); }
    // the first placement should not slide in from the left
    if (ind) { ind.style.transition = 'none'; settle(); requestAnimationFrame(function () { requestAnimationFrame(function () { ind.style.transition = ''; }); }); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (ind) { ind.style.transition = 'none'; settle(); requestAnimationFrame(function () { ind.style.transition = ''; }); } });
    window.addEventListener('resize', settle);
    if (toggle) toggle.addEventListener('click', function () { var o = nav.classList.toggle('open'); toggle.setAttribute('aria-expanded', o ? 'true' : 'false'); });

    // account menu
    var btn = $('#uAccountBtn'), menu = $('#uAccountDropdown');
    if (btn && menu) {
      function set(open) { menu.classList.toggle('open', open); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
      btn.addEventListener('click', function (e) { e.stopPropagation(); set(!menu.classList.contains('open')); });
      document.addEventListener('click', function (e) { if (!menu.contains(e.target)) set(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
    }
  }

  /* ======================= USER: building floor scrollers ======================= */
  function initPublicFloorScroll() {
    var floorFilter = $('#publicFloorFilter');
    var floorSections = $$('.public-building-detail [data-public-floor]');
    if (floorFilter && floorSections.length) {
      floorFilter.addEventListener('change', function () {
        floorSections.forEach(function (section) {
          section.hidden = floorFilter.value !== 'all' && section.dataset.publicFloor !== floorFilter.value;
        });
      });
    }

    var scrollers = $$('.public-building-detail .public-floor-room-list[id]');
    if (!scrollers.length) return;

    scrollers.forEach(function (scroller) {
      var controls = $('[data-public-floor-controls="' + scroller.id + '"]');
      if (!controls) return;
      var buttons = $$('[data-public-floor-target="' + scroller.id + '"]', controls);
      var previous = buttons.filter(function (button) { return button.dataset.publicFloorScroll === '-1'; })[0];
      var next = buttons.filter(function (button) { return button.dataset.publicFloorScroll === '1'; })[0];

      function update() {
        var maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        controls.hidden = maxScroll <= 1;
        if (previous) previous.disabled = scroller.scrollLeft <= 4;
        if (next) next.disabled = scroller.scrollLeft >= maxScroll - 4;
      }

      buttons.forEach(function (button) {
        button.addEventListener('click', function () {
          scroller.scrollBy({
            left: Number(button.dataset.publicFloorScroll) * Math.max(scroller.clientWidth * 0.82, 240),
            behavior: reduce ? 'auto' : 'smooth'
          });
        });
      });
      scroller.addEventListener('scroll', update, { passive: true });
      scroller.addEventListener('wheel', function (event) {
        if (!event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        var maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        if (!maxScroll || (event.deltaY < 0 && scroller.scrollLeft <= 1) || (event.deltaY > 0 && scroller.scrollLeft >= maxScroll - 1)) return;
        var distance = event.deltaY;
        if (event.deltaMode === 1) distance *= 40;
        else if (event.deltaMode === 2) distance *= scroller.clientWidth;
        event.preventDefault();
        scroller.scrollLeft += distance;
      }, { passive: false });
      window.addEventListener('resize', update);
      if ('ResizeObserver' in window) new ResizeObserver(update).observe(scroller);
      update();
    });
  }

  /* ======================= ADMIN SHELL ======================= */
  function initAdmin() {
    var side = $('#szSidebar'); if (!side) return;
    var path = location.pathname;
    var best = null, bestLen = -1;
    $$('.sz-nav-link', side).forEach(function (a) {
      var matches = (a.getAttribute('data-match') || a.getAttribute('href')).split(/\s+/);
      matches.forEach(function (m) { if (m === path && m.length > bestLen) { best = a; bestLen = m.length; } });
    });
    if (best) { best.classList.add('active'); best.setAttribute('aria-current', 'page'); }


    /* breadcrumb: Spacezy Admin > Section */
    var crumb = $('#szCrumb');
    if (crumb && best) {
      var grp = ''; var n = best.previousElementSibling;
      while (n) { if (n.classList.contains('sz-nav-label')) { grp = n.textContent.trim(); break; } n = n.previousElementSibling; }
      if (grp && grp !== 'Overview') {
        var sep = document.createElement('span'); sep.className = 'sep'; sep.textContent = '\u203A';
        var g = document.createElement('span'); g.className = 'grp'; g.textContent = grp;
        crumb.appendChild(sep); crumb.appendChild(g);
      }
    }

    /* quick find: filter the sidebar links; "/" focuses it, Enter opens the first match */
    var find = $('#szFind'), emptyMsg = $('#szFindEmpty');
    if (find) {
      var navLinks = $$('.admin-side-nav .sz-nav-link', side), labels = $$('.admin-side-nav .sz-nav-label', side);
      function applyFind() {
        var q = find.value.trim().toLowerCase(), shown = 0;
        navLinks.forEach(function (a) {
          var hit = !q || a.textContent.toLowerCase().indexOf(q) > -1; a.hidden = !hit; if (hit) shown++;
        });
        labels.forEach(function (l) {
          var el = l.nextElementSibling, any = false;
          while (el && !el.classList.contains('sz-nav-label')) { if (el.classList.contains('sz-nav-link') && !el.hidden) any = true; el = el.nextElementSibling; }
          l.hidden = !any;
        });
        if (emptyMsg) emptyMsg.hidden = !(q && shown === 0);
      }
      find.addEventListener('input', applyFind);
      find.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { find.value = ''; applyFind(); find.blur(); }
        if (e.key === 'Enter') { var first = navLinks.filter(function (a) { return !a.hidden; })[0]; if (first) window.location.href = first.getAttribute('href'); }
      });
      document.addEventListener('keydown', function (e) {
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag) && !(document.activeElement && document.activeElement.isContentEditable)) {
          e.preventDefault(); document.body.classList.remove('sz-rail'); find.focus();
        }
      });
    }

    /* user menu */
    var ub = $('#szUserBtn'), um = $('#szUserMenu');
    if (ub && um) {
      function setUm(open) { um.classList.toggle('open', open); ub.setAttribute('aria-expanded', open ? 'true' : 'false'); }
      ub.addEventListener('click', function (e) { e.stopPropagation(); setUm(!um.classList.contains('open')); });
      document.addEventListener('click', function (e) { if (!um.contains(e.target)) setUm(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setUm(false); });
    }

    var mq = window.matchMedia('(max-width: 980px)');
    try { if (!mq.matches && localStorage.getItem('szRail') === '1') document.body.classList.add('sz-rail'); } catch (e) {}
    var btn = $('#szMenuBtn'), scrim = $('#szScrim');
    if (btn) btn.addEventListener('click', function () {
      if (mq.matches) document.body.classList.toggle('sz-drawer');
      else { var on = document.body.classList.toggle('sz-rail'); try { localStorage.setItem('szRail', on ? '1' : '0'); } catch (e) {} }
    });
    if (scrim) scrim.addEventListener('click', function () { document.body.classList.remove('sz-drawer'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') document.body.classList.remove('sz-drawer'); });
    $$('.sz-nav-link', side).forEach(function (a) { a.addEventListener('click', function () { document.body.classList.remove('sz-drawer'); }); });

    var dt = $('#szDate'); if (dt) dt.textContent = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }


  /* ======================= USER PAGES: reveal on scroll ======================= */
  function initReveal() {
    var isAdmin = document.body.classList.contains('admin-dashboard-body');
    if ((!document.body.classList.contains('user-body') && !isAdmin) || reduce || !('IntersectionObserver' in window)) return;
    var targets = isAdmin ? $$('.ad-card, .reservation-summary-panel, .reservations-records-panel, .reference-metric-card, .report-data-section, .admin-management-page .table-wrap') : $$('.public-building-card, .availability-card, .public-floor-column, .user-data-panel, .ud-card, .ud-stat, .user-notification, .reserve-room, .reserve-note, .room-facts, .room-desc');
    targets.forEach(function (el) {
      var sibs = el.parentElement ? Array.prototype.slice.call(el.parentElement.children) : [el];
      el.style.setProperty('--rd', (Math.min(sibs.indexOf(el), 6) * 0.07).toFixed(2) + 's');
      el.classList.add('sz-reveal');
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target; io.unobserve(el); el.classList.add('in');
        // drop the helper classes afterwards so hover effects on cards work normally
        setTimeout(function () { el.classList.remove('sz-reveal', 'in'); el.style.removeProperty('--rd'); }, 1100);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    targets.forEach(function (el) { io.observe(el); });
  }

  /* ======================= ADMIN: icons for old glyph badges + reveal ======================= */
  var GLYPH_ICONS = {
    '\u2302': '<path d="M4 21V6l8-3 8 3v15"/><path d="M9 21v-5h6v5"/><path d="M8 9h.01M12 9h.01M16 9h.01"/>',
    '\u2697': '<path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/><path d="M7.5 15h9"/>',
    '\u25A3': '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m9 15.5 2 2 4-4"/>',
    '%': '<path d="M4 18a9 9 0 1 1 16 0"/><path d="m12 14 4-5"/><circle cx="12" cy="14" r="1.2"/>',
    '\u25A4': '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
    '\u00D7': '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    '\u2713': '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/>',
    '\u25F7': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    '!': '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>'
  };
  function initAdminIcons() {
    if (!document.body.classList.contains('admin-dashboard-body')) return;
    $$('.metric-symbol').forEach(function (el) {
      var g = (el.textContent || '').trim(), p = GLYPH_ICONS[g];
      if (p) el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
    });
  }

  ready(function () {
    initLandingNav(); initHero(); initCounters(); initCards(); initHow(); initUserNav(); initPublicFloorScroll(); initAdmin(); initAdminIcons(); initReveal();
  });
})();
