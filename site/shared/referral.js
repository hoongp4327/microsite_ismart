/* =========================================================================
   referral.js — ghi nhận lượt truy cập có mã đại sứ (?ref=) cho microsite.
   Đặc tả: SPEC-final.md mục 6.2.

   - Mỗi lượt vào trang từ BÊN NGOÀI (không phải bấm link nội bộ) có ?ref hợp lệ
     được thêm vào danh sách "touches" trong localStorage `ism.ref.v2`.
   - Giữ tối đa 5 lượt: lượt ĐẦU TIÊN + 4 lượt GẦN NHẤT.
   - Bỏ qua nếu lượt cuối cùng có cùng mã và cách nhau dưới 30 phút.
   - Đọc (không sửa, không xoá) 3 khoá cũ của các site trước đây.
   - Mọi dữ liệu ở đây là KHÔNG TIN CẬY; Apps Script kiểm tra lại khi đồng bộ.
   ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ISMRef = api;
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && !api.__noAutoInit) {
    api.init();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_KEY = 'ism.ref.v2';
  var LEGACY_KEYS = ['ismartReferralCode', 'ismartIpassReferralCode', 'ismartYoungExplorersReferralCode'];
  var CODE_RE = /^[a-z0-9_-]{2,40}$/;
  var MAX_TOUCHES = 5;
  var DEDUPE_SECONDS = 30 * 60;
  var PROGRAMS = ['ilead', 'ipass', 'iglobal', 'chinese'];

  /* ---------- Hàm thuần (dùng cho test) ---------- */

  function normalizeCode(raw) {
    var c = String(raw == null ? '' : raw).trim().toLowerCase();
    return CODE_RE.test(c) ? c : '';
  }

  function programFromPath(pathname) {
    var seg = String(pathname || '/').split('/').filter(Boolean)[0] || '';
    return PROGRAMS.indexOf(seg) >= 0 ? seg : 'hub';
  }

  function cleanSource(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30);
  }

  function isValidTouch(t) {
    return !!t && typeof t === 'object' &&
      CODE_RE.test(String(t.c || '')) &&
      typeof t.t === 'number' && isFinite(t.t) && t.t > 0 &&
      (t.p === 'hub' || PROGRAMS.indexOf(t.p) >= 0);
  }

  /** Thêm một lượt vào danh sách theo quy tắc giữ "đầu tiên + 4 gần nhất". */
  function addTouch(touches, touch) {
    var list = (Array.isArray(touches) ? touches : []).filter(isValidTouch);
    if (!isValidTouch(touch)) return list;
    var last = list[list.length - 1];
    if (last && last.c === touch.c && touch.t - last.t < DEDUPE_SECONDS && touch.t >= last.t) {
      return list;
    }
    list.push(touch);
    while (list.length > MAX_TOUCHES) list.splice(1, 1); // giữ phần tử đầu tiên
    return list;
  }

  /** Lượt truy cập có phải đến từ bên ngoài site không (không tính bấm link nội bộ). */
  function isExternalArrival(referrer, origin) {
    if (!referrer) return true;
    try {
      return new URL(referrer).origin !== origin;
    } catch (e) {
      return true;
    }
  }

  /* ---------- Lưu trữ an toàn ---------- */

  function readStore(storage) {
    try {
      var raw = storage && storage.getItem(STORAGE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      if (data && data.v === 1 && Array.isArray(data.touches)) {
        return { v: 1, touches: data.touches.filter(isValidTouch).slice(0, MAX_TOUCHES) };
      }
    } catch (e) { /* storage bị chặn hoặc hỏng: coi như rỗng */ }
    return { v: 1, touches: [] };
  }

  function writeStore(storage, data) {
    try { storage && storage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* bỏ qua */ }
  }

  function readLegacy(storage) {
    var out = {};
    LEGACY_KEYS.forEach(function (k) {
      try {
        var v = normalizeCode(storage && storage.getItem(k));
        out[k] = v && v !== 'direct' ? v : null;
      } catch (e) {
        out[k] = null;
      }
    });
    return out;
  }

  /* ---------- Trạng thái trong trang ---------- */

  var state = { touches: [], legacy: {}, urlCode: '', ready: false };

  /**
   * Khởi tạo: đọc ?ref trên URL, ghi lượt truy cập nếu đến từ bên ngoài.
   * env cho phép test truyền location/storage/referrer/now giả.
   */
  function init(env) {
    env = env || {};
    var loc = env.location || (typeof location !== 'undefined' ? location : { search: '', pathname: '/', origin: '' });
    var storage = env.storage !== undefined ? env.storage : (function () {
      try { return window.localStorage; } catch (e) { return null; }
    })();
    var referrer = env.referrer !== undefined ? env.referrer : (typeof document !== 'undefined' ? document.referrer : '');
    var nowSec = Math.floor((env.now || Date.now()) / 1000);

    var params;
    try { params = new URLSearchParams(loc.search || ''); } catch (e) { params = null; }
    var code = normalizeCode(params && params.get('ref'));
    var store = readStore(storage);

    if (code && isExternalArrival(referrer, loc.origin)) {
      store.touches = addTouch(store.touches, {
        c: code,
        p: programFromPath(loc.pathname),
        t: nowSec,
        s: cleanSource(params.get('utm_source'))
      });
      writeStore(storage, store);
    }

    state.touches = store.touches;
    state.legacy = readLegacy(storage);
    state.urlCode = code;
    state.ready = true;

    if (typeof document !== 'undefined' && !env.skipDom) {
      var run = function () { decorateExternalLinks(); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
      else run();
    }
    return state;
  }

  /** Mã gần nhất (để nối vào link sang trang Tiếng Trung trên LadiPage). */
  function latestCode() {
    var t = state.touches[state.touches.length - 1];
    return (t && t.c) || state.urlCode || '';
  }

  /** Link ra trang Tiếng Trung (LadiPage, domain khác) mang theo mã gần nhất. */
  function decorateExternalLinks() {
    var code = latestCode();
    if (!code) return;
    var links = document.querySelectorAll('a[data-ref-passthrough]');
    Array.prototype.forEach.call(links, function (a) {
      try {
        var url = new URL(a.getAttribute('href'), location.href);
        if (!url.searchParams.has('ref')) url.searchParams.set('ref', code);
        a.setAttribute('href', url.toString());
      } catch (e) { /* bỏ qua link lỗi */ }
    });
  }

  /** Dữ liệu gửi kèm form (chuỗi JSON, có giới hạn độ dài). */
  function formPayload() {
    var touches = JSON.stringify(state.touches.slice(0, MAX_TOUCHES));
    if (touches.length > 1200) touches = JSON.stringify(state.touches.slice(0, 1).concat(state.touches.slice(-1)));
    return {
      ref_touches: state.touches.length ? touches : '',
      ref_legacy: JSON.stringify(state.legacy).slice(0, 200),
      ref_url: state.urlCode
    };
  }

  return {
    init: init,
    formPayload: formPayload,
    latestCode: latestCode,
    // các hàm thuần, xuất ra để test
    _: {
      normalizeCode: normalizeCode,
      programFromPath: programFromPath,
      addTouch: addTouch,
      isValidTouch: isValidTouch,
      isExternalArrival: isExternalArrival,
      readStore: readStore,
      readLegacy: readLegacy,
      cleanSource: cleanSource,
      STORAGE_KEY: STORAGE_KEY,
      LEGACY_KEYS: LEGACY_KEYS
    },
    __noAutoInit: typeof module === 'object' && !!module.exports
  };
});
