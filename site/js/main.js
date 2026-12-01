/* iSMART Online Hub – main.js (không phụ thuộc thư viện) */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var body = doc.body;
  var PHONE = '0967417895';

  window.dataLayer = window.dataLayer || [];
  root.classList.add('js-panels'); // bật chế độ panel ngang (CSS chỉ áp dụng khi JS chạy)

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ---------- Lớp đang được gợi ý qua hash #lop-N ---------- */
  function currentGrade() {
    var m = /^#lop-([1-9])$/.exec(window.location.hash || '');
    return m ? parseInt(m[1], 10) : null;
  }

  /* ---------- 1. Header: nền mờ khi cuộn ---------- */
  var header = $('#site-header');
  function onScroll() {
    if (header) header.classList.toggle('is-scrolled', window.pageYOffset > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- 2. Menu hamburger ---------- */
  var toggle = $('#menu-toggle');
  var nav = $('#site-nav');
  function setMenu(open) {
    body.classList.toggle('menu-open', open);
    if (toggle) {
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
    }
  }
  if (toggle && nav) {
    toggle.addEventListener('click', function () { setMenu(!body.classList.contains('menu-open')); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && body.classList.contains('menu-open')) { setMenu(false); toggle.focus(); }
    });
    window.addEventListener('resize', function () { if (window.innerWidth >= 1100) setMenu(false); });
  }

  /* ---------- 3. Gợi ý chương trình theo lớp ---------- */
  var cards = $$('.prog-card[data-grade-from][data-grade-to]');
  var banner = $('#grade-banner');
  var bannerText = $('#grade-banner-text');
  var section = $('#chuong-trinh');

  /* Panel chương trình: 1 panel mở, rê chuột / focus / bấm để đổi */
  function setActive(card) {
    if (!card || card.classList.contains('is-active')) return;
    cards.forEach(function (c) { c.classList.toggle('is-active', c === card); });
  }
  cards.forEach(function (card) {
    card.addEventListener('mouseenter', function () { setActive(card); });
    card.addEventListener('focusin', function () { setActive(card); });
    card.addEventListener('click', function () { setActive(card); });
  });

  /* Bản đồ tuyến ở hero */
  var map = $('#route-map');
  var lines = $$('.mline', map || doc);
  var guides = $$('.guides line', map || doc);
  var gbtns = $$('.gbtn', map || doc);
  var scrollDelay = 0;

  function paintMap(grade) {
    if (!map) return;
    map.classList.toggle('has-grade', grade !== null);
    lines.forEach(function (ln) {
      var from = parseInt(ln.getAttribute('data-from'), 10);
      var to = parseInt(ln.getAttribute('data-to'), 10);
      var match = grade !== null && grade >= from && grade <= to;
      ln.classList.toggle('is-match', match);
      $$('.mline__st circle', ln).forEach(function (c, i) {
        c.classList.toggle('is-here', match && i === grade - from);
      });
    });
    guides.forEach(function (g) {
      g.classList.toggle('is-on', grade !== null && parseInt(g.getAttribute('data-g'), 10) === grade);
    });
  }
  function markButtons() {
    var grade = currentGrade();
    gbtns.forEach(function (b) {
      var on = parseInt(b.getAttribute('data-grade'), 10) === grade;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function clearGrade() {
    if (window.history && history.replaceState) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } else {
      window.location.hash = '';
    }
    applyGrade(false);
    updateProgramLinks();
  }
  gbtns.forEach(function (b) {
    var g = parseInt(b.getAttribute('data-grade'), 10);
    b.addEventListener('mouseenter', function () { paintMap(g); });
    b.addEventListener('focus', function () { paintMap(g); });
    b.addEventListener('mouseleave', function () { paintMap(currentGrade()); });
    b.addEventListener('blur', function () { paintMap(currentGrade()); });
    b.addEventListener('click', function (e) {
      if (currentGrade() === g) { e.preventDefault(); clearGrade(); return; } // bấm lại để bỏ chọn
      scrollDelay = 750; // cho ba mẹ kịp thấy các tuyến sáng lên rồi mới cuộn
    });
  });
  lines.forEach(function (ln) {
    ln.addEventListener('click', function (e) {
      var card = doc.getElementById('card-' + ln.getAttribute('data-line'));
      if (!card) return;
      // Tự cuộn thay vì đổi hash, để không làm mất lớp đang chọn (#lop-N)
      e.preventDefault();
      setActive(card);
      (section || card).scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
  });

  /* Quầng sáng đi theo con trỏ ở hero */
  var heroEl = $('#hero');
  var glow = $('.hero__glow');
  if (heroEl && glow && !reducedMotion()) {
    heroEl.addEventListener('pointermove', function (e) {
      var r = heroEl.getBoundingClientRect();
      glow.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      glow.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  }

  function applyGrade(scroll) {
    var grade = currentGrade();
    var firstMatch = null;
    paintMap(grade);
    markButtons();
    cards.forEach(function (card) {
      var from = parseInt(card.getAttribute('data-grade-from'), 10);
      var to = parseInt(card.getAttribute('data-grade-to'), 10);
      var match = grade !== null && grade >= from && grade <= to;
      var badge = $('.prog-card__match', card);
      card.classList.toggle('is-match', match);
      if (match && !firstMatch) firstMatch = card;
      card.classList.toggle('is-dim', grade !== null && !match);
      if (badge) {
        badge.hidden = !match;
        badge.textContent = match ? 'Phù hợp lớp ' + grade : '';
      }
    });
    if (banner) {
      banner.hidden = grade === null;
      if (grade !== null && bannerText) bannerText.textContent = 'Gợi ý chương trình cho con lớp ' + grade;
    }
    if (firstMatch) setActive(firstMatch);
    if (grade !== null && scroll && section) {
      var delay = scrollDelay;
      scrollDelay = 0;
      window.setTimeout(function () {
        section.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }, delay);
    }
  }

  var clearBtn = $('#grade-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', clearGrade);
  }

  /* ---------- 4. Mã giới thiệu đại sứ ----------
     Microsite chung một địa chỉ: mã đại sứ do shared/referral.js ghi nhận ngay khi vào trang
     (tối đa 5 lượt, xem SPEC-final.md mục 6.2). Link sang iLEAD/iPASS/iGLOBAL là link nội bộ,
     KHÔNG nối thêm ?ref nữa (nối lại sẽ làm "làm mới" thời điểm của mã cũ).
     Chỉ link sang trang Tiếng Trung (LadiPage, domain khác) có data-ref-passthrough để mang mã theo. */
  var activeRef = (window.ISMRef && window.ISMRef.latestCode()) || null;

  function updateProgramLinks() { /* giữ tên hàm để mã gọi phía dưới không lỗi; không còn việc gì để làm */ }

  /* ---------- 5. Tracking: 1 hàm lắng nghe chung theo data-track ---------- */
  doc.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-track]') : null;
    if (!el) return;
    var name = el.getAttribute('data-track');
    var payload = { event: name, ref: activeRef };
    if (name === 'program_click') {
      var g = currentGrade();
      payload.program = el.getAttribute('data-program');
      payload.grade = g !== null ? 'lop-' + g : null;
    } else if (name === 'zalo_click' || name === 'hotline_click') {
      payload.position = el.getAttribute('data-position');
    }
    window.dataLayer.push(payload);
  });

  /* ---------- 6. Sao chép số điện thoại ---------- */
  function legacyCopy(text) {
    var ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = doc.execCommand('copy'); } catch (err) { ok = false; }
    body.removeChild(ta);
    return ok;
  }

  var copyBtn = $('#copy-phone');
  if (copyBtn) {
    var label = $('.copy-label', copyBtn);
    var original = label ? label.textContent : '';
    var timer = null;
    var showDone = function () {
      if (!label) return;
      label.textContent = 'Đã sao chép ✓';
      clearTimeout(timer);
      timer = setTimeout(function () { label.textContent = original; }, 2000);
    };
    copyBtn.addEventListener('click', function () {
      var text = copyBtn.getAttribute('data-copy') || PHONE;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(showDone, function () {
          if (legacyCopy(text)) showDone();
        });
      } else if (legacyCopy(text)) {
        showDone();
      }
    });
  }

  /* ---------- 7. Thanh liên hệ nổi (mobile) – hiện sau khi cuộn qua hero ---------- */
  var sticky = $('#sticky-bar');
  var hero = $('#hero');
  function setSticky(show) {
    if (!sticky) return;
    sticky.classList.toggle('is-visible', show);
    sticky.setAttribute('aria-hidden', show ? 'false' : 'true');
    $$('a', sticky).forEach(function (a) {
      if (show) a.removeAttribute('tabindex'); else a.setAttribute('tabindex', '-1');
    });
  }
  if (sticky && hero) {
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        setSticky(!entries[0].isIntersecting);
      }, { threshold: 0 }).observe(hero);
    } else {
      window.addEventListener('scroll', function () {
        setSticky(window.pageYOffset > hero.offsetHeight);
      }, { passive: true });
    }
  }

  /* ---------- 8. Fade-up khi cuộn ---------- */
  var revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && root.classList.contains('js-reveal') && !reducedMotion()) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealEls.forEach(function (el) { io.observe(el); });
    window.__revealReady = true;
  } else {
    root.classList.remove('js-reveal');
  }

  /* ---------- Khởi tạo ---------- */
  updateProgramLinks();
  applyGrade(false);
  if (currentGrade() !== null) {
    // Chờ layout ổn định rồi mới cuộn tới phần chương trình
    // (setTimeout thay vì requestAnimationFrame để vẫn chạy khi tab mở ở nền)
    window.setTimeout(function () { applyGrade(true); }, 80);
  }
  window.addEventListener('hashchange', function () {
    applyGrade(true);
    updateProgramLinks();
  });
})();

/* Vật thể 3D: trôi nhẹ theo cuộn trang (parallax) */
(function () {
  'use strict';
  var items = Array.prototype.slice.call(document.querySelectorAll('.deco'));
  if (!items.length || !window.requestAnimationFrame) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var ticking = false;
  function update() {
    ticking = false;
    var vh = window.innerHeight;
    items.forEach(function (el, i) {
      var r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      var speed = (i % 2 ? -1 : 1) * (0.06 + (i % 3) * 0.03);
      var offset = (r.top + r.height / 2 - vh / 2) * speed;
      el.style.setProperty('--py', offset.toFixed(1) + 'px');
    });
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; window.requestAnimationFrame(update); }
  }, { passive: true });
})();

/* Section chọn lớp: bắt đầu vẽ bản đồ khi cuộn tới */
(function () {
  'use strict';
  var sec = document.getElementById('chon-lop');
  if (!sec) return;
  if (!('IntersectionObserver' in window)) { sec.classList.add('is-in'); return; }
  var io = new IntersectionObserver(function (entries) {
    if (entries[0].isIntersecting) { sec.classList.add('is-in'); io.disconnect(); }
  }, { threshold: 0.25 });
  io.observe(sec);
})();

/* Video nền hero: chỉ phát khi hero còn trên màn hình; tắt khi người dùng chọn giảm chuyển động */
(function () {
  'use strict';
  var v = document.getElementById('hero-video');
  if (!v) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    v.removeAttribute('autoplay'); v.pause(); return;
  }
  var play = function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      if (es[0].isIntersecting) play(); else v.pause();
    }).observe(v);
  }
})();

/* Video nền các section: chỉ tải và phát khi cuộn tới, dừng khi cuộn qua */
(function () {
  'use strict';
  var vids = Array.prototype.slice.call(document.querySelectorAll('video[data-bg-video]'));
  if (!vids.length) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var play = function (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
  if (!('IntersectionObserver' in window)) { vids.forEach(play); return; }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var v = e.target;
      if (e.isIntersecting) { if (v.preload === 'none') { v.preload = 'auto'; } play(v); }
      else if (!v.paused) v.pause();
    });
  }, { rootMargin: '200px 0px' });
  vids.forEach(function (v) { io.observe(v); });
})();

/* Dự phòng: kiểm tra video nền theo sự kiện cuộn (phòng khi IntersectionObserver bị trì hoãn) */
(function () {
  'use strict';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var vids = Array.prototype.slice.call(document.querySelectorAll('video[data-bg-video], #hero-video'));
  if (!vids.length) return;
  var timer = null;
  function check() {
    timer = null;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    vids.forEach(function (v) {
      var box = (v.parentElement || v).getBoundingClientRect();
      var near = box.bottom > -200 && box.top < vh + 200;
      if (near && v.paused) {
        if (v.preload === 'none') v.preload = 'auto';
        var p = v.play(); if (p && p.catch) p.catch(function () {});
      } else if (!near && !v.paused) {
        v.pause();
      }
    });
  }
  function schedule() { if (!timer) timer = setTimeout(check, 150); }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  document.addEventListener('visibilitychange', schedule);
  check();
})();
