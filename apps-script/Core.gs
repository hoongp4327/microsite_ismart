/**
 * Core.gs — hàm thuần (không gọi dịch vụ Google), dùng chung cho Apps Script và test Node.
 * Đặc tả: SPEC-final.md mục 6.3–6.6, 7.1.
 */

var PROGRAMS = ['ilead', 'ipass', 'iglobal', 'chinese'];
var CODE_RE = /^[a-z0-9_-]{2,40}$/;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
var DAY_MS = 24 * 60 * 60 * 1000;

/* ---------------- Làm sạch dữ liệu ---------------- */

/** Chuỗi an toàn để ghi vào ô (cột đã định dạng Plain text): bỏ ký tự điều khiển, cắt độ dài. */
function sanitizeCell(value, maxLen) {
  var s = value === null || value === undefined ? '' : String(value);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[\r\n\t]+/g, ' ').trim();
  return s.slice(0, maxLen || 500);
}

/** Thêm dấu ' trước chuỗi bắt đầu bằng = + - @ (dùng khi xuất CSV hoặc khi config formula_guard = apostrophe). */
function guardFormula(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/**
 * Chuẩn hoá số điện thoại Việt Nam.
 * Trả về { e164, flag }: flag = '' (đúng), 'suspect' (sai định dạng, vẫn ghi), 'recovered' (thêm lại số 0 bị mất).
 * Quy tắc hợp lệ giữ nguyên site cũ: (+84|84|0) + 8–10 chữ số (SPEC L13).
 */
function normalizePhone(raw) {
  var flag = '';
  var s = raw === null || raw === undefined ? '' : String(raw).trim();
  var digits = s.replace(/[^\d+]/g, '');
  if (/^\d{9}$/.test(digits) && /^[1-9]/.test(digits)) { // số 0 đầu bị Sheets cũ xoá (SPEC L22)
    digits = '0' + digits;
    flag = 'recovered';
  }
  var national = null;
  if (/^\+84\d+$/.test(digits)) national = digits.slice(3);
  else if (/^84\d{9,11}$/.test(digits)) national = digits.slice(2);
  else if (/^0\d+$/.test(digits)) national = digits.slice(1);
  if (national !== null && /^\d{8,10}$/.test(national)) return { e164: '+84' + national, flag: flag };
  return { e164: '', flag: 'suspect' };
}

/** Bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng — dùng để so tên. */
function normalizeName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'd')
    .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Nhóm môi trường trình duyệt từ User-Agent (không lưu UA đầy đủ). */
function classifyEnv(ua) {
  ua = String(ua || '');
  if (!ua) return '';
  if (/Zalo/i.test(ua)) return 'zalo_inapp';
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua)) return 'fb_inapp';
  if (/TikTok|musical_ly|Bytedance/i.test(ua)) return 'tiktok_inapp';
  if (/iPhone|iPad|iPod/i.test(ua)) return /CriOS/i.test(ua) ? 'chrome_ios' : 'safari_ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop_other';
}

/* ---------------- Touches (lượt truy cập có mã) ---------------- */

function isProgramOrHub(p) { return p === 'hub' || PROGRAMS.indexOf(p) >= 0; }

/**
 * Đọc ref_touches (JSON từ trình duyệt, KHÔNG tin cậy).
 * Trả về { touches: [...hợp lệ], invalid: bool }.
 */
function parseTouches(json, receivedSec, minEpoch) {
  var out = { touches: [], invalid: false };
  if (!json) return out;
  var arr;
  try { arr = JSON.parse(String(json)); } catch (e) { out.invalid = true; return out; }
  if (!Array.isArray(arr)) { out.invalid = true; return out; }
  if (arr.length > 5) { out.invalid = true; arr = arr.slice(0, 1).concat(arr.slice(-4)); }
  arr.forEach(function (t) {
    var ok = t && typeof t === 'object' &&
      CODE_RE.test(String(t.c || '')) && isProgramOrHub(t.p) &&
      typeof t.t === 'number' && t.t >= (minEpoch || 0) && t.t <= receivedSec + 600;
    if (ok) out.touches.push({ c: String(t.c), p: t.p, t: t.t, s: String(t.s || '').slice(0, 30) });
    else out.invalid = true;
  });
  return out;
}

/** Đọc ref_legacy: JSON 3 khoá cũ -> danh sách mã hợp lệ, không trùng. */
function parseLegacy(json) {
  var codes = [];
  try {
    var obj = JSON.parse(String(json || '{}'));
    Object.keys(obj || {}).forEach(function (k) {
      var c = String(obj[k] || '').toLowerCase();
      if (CODE_RE.test(c) && c !== 'direct' && codes.indexOf(c) < 0) codes.push(c);
    });
  } catch (e) { /* bỏ qua */ }
  return codes;
}

/* ---------------- Submission Netlify -> dòng leads ---------------- */

/**
 * sub: bản ghi từ GET /api/v1/sites/{id}/submissions  ({ id, created_at, data: {...} })
 * ctx: { state: 'verified'|'spam', hashFn: function(phoneE164)->string, minEpoch }
 * Trả về object theo tên cột (xem Schema.gs).
 */
function submissionToRow(sub, ctx) {
  var d = (sub && sub.data) || {};
  var receivedMs = Date.parse(sub.created_at);
  var receivedSec = Math.floor(receivedMs / 1000);
  var phone = normalizePhone(d.phone);
  var tp = parseTouches(d.ref_touches, receivedSec, ctx.minEpoch);
  var program = PROGRAMS.indexOf(String(d.program)) >= 0 ? String(d.program) : 'unknown';
  var leadId = UUID_RE.test(String(d.lead_id || '')) ? String(d.lead_id).toLowerCase() : 'NF-' + sub.id;
  var refUrl = String(d.ref_url || '').toLowerCase();

  return {
    lead_id: leadId,
    submission_id: String(sub.id),
    received_at: new Date(receivedMs),
    data_source: 'live',
    capture_state: ctx.state === 'spam' ? 'netlify_spam' : 'verified',
    program: program,
    form_id: sanitizeCell(d.form_id, 40),
    page_path: sanitizeCell(d.page_path, 200),
    parent_name: sanitizeCell(d.parent_name, 80),
    phone_raw: sanitizeCell(d.phone, 40),
    phone_e164: phone.e164,
    phone_flag: phone.flag,
    child_name: sanitizeCell(d.child_name, 80),
    child_grade: sanitizeCell(d.child_grade, 20),
    school: sanitizeCell(d.school, 200),
    goal: sanitizeCell(d.goal, 500),
    request_type: sanitizeCell(d.request_type, 120),
    referrer_declared: sanitizeCell(d.referrer_declared, 80),
    consent_version: sanitizeCell(d.consent_version, 40),
    ref_touches_json: tp.touches.length ? JSON.stringify(tp.touches) : '',
    ref_legacy_json: parseLegacy(d.ref_legacy).length ? JSON.stringify(parseLegacy(d.ref_legacy)) : '',
    ref_url: CODE_RE.test(refUrl) ? refUrl : '',
    touches_invalid: tp.invalid ? 'TRUE' : '',
    client_env: classifyEnv(d.user_agent),
    household_key: phone.e164 && ctx.hashFn ? ctx.hashFn(phone.e164) : ''
    // Cố ý KHÔNG chép d.ip (SPEC L29)
  };
}

/* ---------------- Lead trùng (SPEC 6.4) ---------------- */

/**
 * leads: [{ lead_id, received_ms, program, household_key, parent_name, child_name, child_grade }]
 * Trả về { lead_id: { dup_status, dup_of } }.
 */
function computeDupStatuses(leads, windowDays) {
  var result = {};
  var windowMs = (windowDays || 90) * DAY_MS;
  var byHouse = {};
  leads.slice().sort(function (a, b) { return a.received_ms - b.received_ms; }).forEach(function (l) {
    if (!l.household_key) { result[l.lead_id] = { dup_status: 'needs_review', dup_of: '' }; return; }
    var prior = byHouse[l.household_key] || (byHouse[l.household_key] = []);
    var status = 'unique';
    var dupOf = '';
    if (prior.length) {
      var childKey = childKeyOf(l);
      var parents = {};
      prior.concat([l]).forEach(function (p) { var n = normalizeName(p.parent_name); if (n) parents[n] = 1; });
      if (!childKey || Object.keys(parents).length >= 3) {
        status = 'needs_review';
      } else {
        var sameChild = prior.filter(function (p) { return childKeyOf(p) === childKey; });
        var dupWithin = sameChild.filter(function (p) { return p.program === l.program && l.received_ms - p.received_ms <= windowMs; });
        if (dupWithin.length) { status = 'possible_duplicate'; dupOf = dupWithin[0].lead_id; }
        else if (sameChild.some(function (p) { return p.program === l.program; })) status = 're_engaged';
        else if (sameChild.length) status = 'multi_program';
        else status = 'sibling';
      }
    }
    result[l.lead_id] = { dup_status: status, dup_of: dupOf };
    prior.push(l);
  });
  return result;
}

function childKeyOf(l) {
  var n = normalizeName(l.child_name);
  if (n) return 'n:' + n;
  var g = String(l.child_grade || '').trim().toLowerCase();
  return g ? 'g:' + g : '';
}

/* ---------------- Attribution (SPEC 6.6) ---------------- */

/** Một dòng mã có hiệu lực tại thời điểm atMs không. */
function codeActiveAt(row, atMs) {
  if (String(row.status || '').toLowerCase() === 'paused') return false;
  if (row.valid_from && atMs < row.valid_from) return false;
  if (row.valid_to && atMs > row.valid_to + DAY_MS - 1) return false; // valid_to tính hết ngày
  if (String(row.status || '').toLowerCase() === 'ended' && !row.valid_to) return false;
  return true;
}

/**
 * Tìm đại sứ cho mã trên URL. codes: [{ code, match_code, match_program, ambassador_name, status, valid_from, valid_to, ambassador_phone_e164 }]
 * Trả về { kind: 'ok'|'unknown'|'inactive'|'ambiguous', row }.
 */
function resolveCode(codes, urlCode, touchProgram, atMs) {
  var rows = codes.filter(function (r) {
    var mc = String(r.match_code || r.code || '').toLowerCase();
    var mp = String(r.match_program || '').toLowerCase();
    return mc === urlCode && (!mp || mp === touchProgram);
  });
  if (!rows.length) return { kind: 'unknown' };
  var specific = rows.filter(function (r) { return r.match_program; });
  if (specific.length) rows = specific; // dòng gắn chương trình cụ thể được ưu tiên
  if (rows.length > 1) return { kind: 'ambiguous' };
  return codeActiveAt(rows[0], atMs) ? { kind: 'ok', row: rows[0] } : { kind: 'inactive', row: rows[0] };
}

/**
 * lead: { received_ms, program, data_source, touches:[{c,p,t}], legacy_codes:[...], ref_url, legacy_code,
 *         dup_effective, phone_e164, override_code }
 * policy: { version, model, window_days, cross_program }
 * Trả về { attr_code, attr_ambassador, attr_touch_program, attr_reason, attr_cross_program }
 */
function computeAttribution(lead, codes, policy) {
  var res = { attr_code: '', attr_ambassador: '', attr_touch_program: '', attr_reason: '', attr_cross_program: '' };

  if (lead.override_code) {
    var o = String(lead.override_code).toLowerCase();
    var ro = resolveCode(codes, o, lead.program, lead.received_ms);
    res.attr_code = o;
    res.attr_ambassador = ro.row ? String(ro.row.ambassador_name || '') : '';
    res.attr_reason = 'MANUAL';
    return res;
  }

  if (String(lead.data_source || '').indexOf('legacy_') === 0) {
    if (!lead.legacy_code) { res.attr_reason = 'NO_CODE'; return res; }
    var rl = resolveCode(codes, lead.legacy_code, lead.program, lead.received_ms);
    res.attr_code = lead.legacy_code;
    res.attr_touch_program = lead.program;
    if (rl.kind === 'ok' || rl.kind === 'inactive') {
      res.attr_ambassador = String(rl.row.ambassador_name || '');
      res.attr_reason = 'LEGACY_AS_RECORDED';
    } else {
      res.attr_reason = 'LEGACY_NEEDS_REVIEW';
    }
    return res;
  }

  var windowMs = (Number(policy.window_days) || 60) * DAY_MS;
  var candidates = (lead.touches || []).map(function (t) {
    return { code: t.c, program: t.p, at: t.t * 1000, timed: true };
  });
  if (!candidates.length && lead.ref_url) {
    candidates.push({ code: lead.ref_url, program: lead.program, at: lead.received_ms, timed: true, urlOnly: true });
  }
  var useLegacyLocal = !candidates.length && (lead.legacy_codes || []).length;
  if (useLegacyLocal) {
    lead.legacy_codes.forEach(function (c) { candidates.push({ code: c, program: lead.program, at: lead.received_ms, timed: false }); });
  }
  if (!candidates.length) { res.attr_reason = 'NO_CODE'; return res; }

  var seen = { expired: false, unknown: false, inactive: false, ambiguous: false };
  var valid = [];
  candidates.forEach(function (c) {
    if (c.timed && lead.received_ms - c.at > windowMs) { seen.expired = true; return; }
    var r = resolveCode(codes, c.code, c.program, c.at);
    if (r.kind === 'ok') valid.push({ c: c, row: r.row });
    else seen[r.kind] = true;
  });

  if (!valid.length) {
    res.attr_code = candidates[candidates.length - 1].code;
    res.attr_reason = seen.ambiguous ? 'NEEDS_REVIEW' : seen.expired ? 'EXPIRED' : seen.unknown ? 'UNKNOWN_CODE' : 'INACTIVE_CODE';
    return res;
  }

  valid.sort(function (a, b) { return a.c.at - b.c.at; });
  var pick = policy.model === 'last_touch' ? valid[valid.length - 1] : valid[0];
  res.attr_code = pick.c.code;
  res.attr_ambassador = String(pick.row.ambassador_name || '');
  res.attr_touch_program = pick.c.program;
  res.attr_reason = useLegacyLocal ? 'LEGACY_LOCAL_NO_TIME'
    : pick.c.urlOnly ? 'URL_ONLY'
    : policy.model === 'last_touch' ? 'LT_IN_WINDOW' : 'FT_IN_WINDOW';

  var cross = pick.c.program !== 'hub' && pick.c.program !== lead.program;
  res.attr_cross_program = cross ? 'TRUE' : '';
  if (cross && policy.cross_program === 'no_credit') res.attr_reason = 'CROSS_PROGRAM_NO_CREDIT';
  if (lead.dup_effective === 'possible_duplicate') res.attr_reason = 'DUPLICATE';
  if (pick.row.ambassador_phone_e164 && pick.row.ambassador_phone_e164 === lead.phone_e164) res.attr_reason = 'SELF_REFERRAL';
  return res;
}

/** Lý do nào thì lead được tính cho đại sứ. */
var CREDITED_REASONS = ['FT_IN_WINDOW', 'LT_IN_WINDOW', 'URL_ONLY', 'LEGACY_LOCAL_NO_TIME', 'LEGACY_AS_RECORDED', 'MANUAL'];

if (typeof module !== 'undefined') {
  module.exports = {
    sanitizeCell: sanitizeCell, guardFormula: guardFormula, normalizePhone: normalizePhone, normalizeName: normalizeName,
    classifyEnv: classifyEnv, parseTouches: parseTouches, parseLegacy: parseLegacy, submissionToRow: submissionToRow,
    computeDupStatuses: computeDupStatuses, resolveCode: resolveCode, codeActiveAt: codeActiveAt,
    computeAttribution: computeAttribution, CREDITED_REASONS: CREDITED_REASONS, PROGRAMS: PROGRAMS
  };
}
