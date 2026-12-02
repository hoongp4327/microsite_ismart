/* =========================================================================
   lead-form.js — gửi form đăng ký vào Netlify Forms (form tên "lead").
   Đặc tả: SPEC-final.md mục 6.1.

   Mỗi trang giữ giao diện và kiểm tra dữ liệu riêng của mình, rồi gọi:

     ISMLeadForm.attach(formEl, {
       program: 'ipass', formId: 'ipass-main',
       fields: { parent_name: 'parentName', phone: 'phone', ... }, // tên mới -> tên ô trên trang
       honeypot: 'website',
       validate: function () { return true/false; },
       onSubmitting, onSuccess, onError(kind), onDone
     });

   Quy tắc:
   - POST application/x-www-form-urlencoded tới "/" (Netlify không nhận JSON).
   - 2xx = thành công. Lỗi mạng / quá 15 giây / 5xx / 429 -> thử lại 2 lần (2 s, 6 s)
     với CÙNG lead_id. 4xx khác -> báo lỗi, không thử lại.
   - lead_id chỉ đổi khi: gửi thành công, hoặc gửi lỗi rồi người dùng sửa form.
   - Không lưu dữ liệu cá nhân xuống trình duyệt.
   ========================================================================= */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ISMLeadForm = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FORM_NAME = 'lead';
  var TIMEOUT_MS = 15000;
  var RETRY_DELAYS_MS = [2000, 6000];
  var DEFAULT_CONSENT_VERSION = 'implicit-2026-12';
  var CANONICAL_FIELDS = ['parent_name', 'phone', 'child_name', 'child_grade', 'school', 'goal', 'request_type', 'referrer_declared'];
  var MAX_FIELD = 200;

  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    // Dự phòng cho trình duyệt cũ: UUIDv4 từ getRandomValues
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function clip(v) {
    return String(v == null ? '' : v).trim().slice(0, MAX_FIELD);
  }

  /** Dựng bộ trường gửi đi (hàm thuần, dùng cho test). */
  function buildPayload(values, meta) {
    var p = new URLSearchParams();
    p.set('form-name', FORM_NAME);
    p.set('bot-field', clip(values.__honeypot));
    p.set('lead_id', meta.leadId);
    p.set('program', meta.program);
    p.set('form_id', meta.formId);
    p.set('page_path', meta.pagePath);
    p.set('consent', 'yes');
    p.set('consent_version', meta.consentVersion || DEFAULT_CONSENT_VERSION);
    p.set('client_ts', meta.clientTs);
    CANONICAL_FIELDS.forEach(function (k) { p.set(k, clip(values[k])); });
    var ref = meta.ref || {};
    p.set('ref_touches', String(ref.ref_touches || '').slice(0, 1200));
    p.set('ref_legacy', String(ref.ref_legacy || '').slice(0, 200));
    p.set('ref_url', String(ref.ref_url || '').slice(0, 40));
    return p;
  }

  /** Phân loại phản hồi (hàm thuần). */
  function classify(status) {
    if (status >= 200 && status < 300) return 'ok';
    // 429: Netlify giới hạn số lần gửi theo IP (đo trên staging 02/12/2026). Mạng di động dùng chung IP,
    // nên coi là lỗi tạm thời và thử lại, không coi là bị từ chối.
    if (status >= 500 || status === 0 || status === 429) return 'retry';
    return 'rejected';
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function postOnce(endpoint, body, fetchImpl) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
    return fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller ? controller.signal : undefined,
      credentials: 'same-origin'
    }).then(function (res) {
      return classify(res.status);
    }, function () {
      return 'retry'; // lỗi mạng hoặc quá thời gian
    }).then(function (kind) {
      if (timer) clearTimeout(timer);
      return kind;
    });
  }

  /** Gửi có thử lại (dùng chung cho trang và test). */
  function send(body, opts) {
    opts = opts || {};
    var fetchImpl = opts.fetch || (typeof fetch !== 'undefined' ? fetch.bind(window) : null);
    var delays = opts.delays || RETRY_DELAYS_MS;
    var endpoint = opts.endpoint || '/';
    var attempt = 0;
    function go() {
      return postOnce(endpoint, body, fetchImpl).then(function (kind) {
        if (kind === 'retry' && attempt < delays.length) {
          var d = delays[attempt++];
          return (opts.sleep || sleep)(d).then(go);
        }
        return kind === 'retry' ? 'network' : kind; // 'ok' | 'rejected' | 'network'
      });
    }
    return go();
  }

  function consentVersion() {
    var m = typeof document !== 'undefined' && document.querySelector('meta[name="ism-consent-version"]');
    return (m && m.getAttribute('content')) || DEFAULT_CONSENT_VERSION;
  }

  function attach(form, cfg) {
    if (!form || form.__ismLeadForm) return;
    form.__ismLeadForm = true;

    var leadId = null;
    var failedOnce = false;
    var editedAfterFailure = false;
    var busy = false;

    form.addEventListener('input', function () { if (failedOnce) editedAfterFailure = true; });
    form.addEventListener('change', function () { if (failedOnce) editedAfterFailure = true; });

    function readValues() {
      var v = {};
      Object.keys(cfg.fields || {}).forEach(function (k) {
        var el = form.elements[cfg.fields[k]];
        if (!el) return;
        // RadioNodeList (nhóm radio) có .value; ô thường cũng có .value
        v[k] = el.value != null ? el.value : '';
      });
      var hp = cfg.honeypot && form.elements[cfg.honeypot];
      v.__honeypot = hp ? hp.value : '';
      return v;
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;
      if (cfg.validate && cfg.validate() === false) return;

      if (!leadId || editedAfterFailure) {
        leadId = uuid();
        editedAfterFailure = false;
      }

      var refApi = (typeof window !== 'undefined' && window.ISMRef) || null;
      var body = buildPayload(readValues(), {
        leadId: leadId,
        program: cfg.program,
        formId: cfg.formId,
        pagePath: location.pathname,
        consentVersion: consentVersion(),
        clientTs: new Date().toISOString(),
        ref: refApi ? refApi.formPayload() : {}
      });

      busy = true;
      if (cfg.onSubmitting) cfg.onSubmitting();

      send(body, { endpoint: cfg.endpoint }).then(function (result) {
        busy = false;
        if (result === 'ok') {
          leadId = null;          // lần gửi sau là lead mới
          failedOnce = false;
          if (cfg.onSuccess) cfg.onSuccess();
        } else {
          failedOnce = true;      // giữ lead_id; chỉ đổi nếu người dùng sửa form
          if (cfg.onError) cfg.onError(result);
        }
        if (cfg.onDone) cfg.onDone(result);
      });
    });

    // Nút gửi để `disabled` sẵn trong HTML; chỉ bật khi đã gắn xử lý ở trên.
    // Tránh trường hợp khách bấm trước khi script tải xong làm trình duyệt gửi form kiểu mặc định (mất lead).
    Array.prototype.forEach.call(form.querySelectorAll('[type="submit"]'), function (b) { b.disabled = false; });
  }

  return {
    attach: attach,
    _: { buildPayload: buildPayload, classify: classify, send: send, uuid: uuid, CANONICAL_FIELDS: CANONICAL_FIELDS, FORM_NAME: FORM_NAME }
  };
});
