/**
 * Dashboard.gs — tính số liệu cho 2 trang xem qua link bí mật (hàm thuần, test được bằng Node).
 *
 *  - Trang đại sứ: chỉ lead được ghi nhận cho mã của đại sứ đó. Tên phụ huynh đầy đủ, số điện thoại che một phần.
 *  - Trang quản lý: chỉ số tổng, KHÔNG có tên hay số điện thoại.
 *
 * Phần đọc sheet / trả trang web nằm ở Web.gs.
 */

var VN_OFFSET_MS = 7 * 3600 * 1000; // Asia/Ho_Chi_Minh, không có giờ mùa hè
var STATUS_ORDER = ['new', 'contacted', 'qualified', 'enrolled', 'lost', 'invalid'];
var STATUS_LABEL = {
  new: 'Mới', contacted: 'Đã liên hệ', qualified: 'Có nhu cầu', enrolled: 'Đã đăng ký học',
  lost: 'Không thành công', invalid: 'Không hợp lệ'
};
var PROGRAM_LABEL = { ilead: 'iLEAD', ipass: 'iPASS', iglobal: 'iGLOBAL', chinese: 'Tiếng Trung', hub: 'Trang chung' };
var REVIEW_REASONS = ['NEEDS_REVIEW', 'UNKNOWN_CODE', 'INACTIVE_CODE', 'EXPIRED', 'LEGACY_NEEDS_REVIEW', 'DUPLICATE',
  'SELF_REFERRAL', 'CROSS_PROGRAM_NO_CREDIT'];
var MAX_AMBASSADOR_ROWS = 300;

/** Khoá xem: 40 ký tự hex. Kiểm tra dạng trước khi tra sheet. */
function isViewTokenShape(k) {
  return /^[a-f0-9]{40}$/.test(String(k || ''));
}

/** Chuỗi JSON đặt được thẳng vào thẻ <script> (chặn "</script>", "<!--", U+2028/2029). */
function safeJsonForScript(json) {
  return String(json).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** "+84912345678" | "0912345678" -> "0912 xxx 678". Số lạ -> chỉ giữ 3 số cuối. */
function maskPhone(phone) {
  var d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.indexOf('84') === 0 && d.length >= 10) d = '0' + d.slice(2);
  if (d.length < 7) return 'xxx ' + d.slice(-2);
  return d.slice(0, 4) + ' xxx ' + d.slice(-3);
}

function vnMonth(ms) { return new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 7); }
function vnDate(ms) {
  var s = new Date(ms + VN_OFFSET_MS).toISOString();
  return s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4);
}
/** Thứ Hai đầu tuần (giờ VN), dạng YYYY-MM-DD. */
function vnWeekStart(ms) {
  var d = new Date(ms + VN_OFFSET_MS);
  var dow = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow)).toISOString().slice(0, 10);
}
/** N tháng gần nhất (cũ -> mới), tính cả tháng hiện tại. */
function lastMonths(nowMs, n) {
  var d = new Date(nowMs + VN_OFFSET_MS);
  var out = [];
  for (var i = n - 1; i >= 0; i--) {
    out.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  }
  return out;
}
function lastWeeks(nowMs, n) {
  var out = [];
  var start = Date.parse(vnWeekStart(nowMs) + 'T00:00:00Z');
  for (var i = n - 1; i >= 0; i--) out.push(new Date(start - i * 7 * 86400000).toISOString().slice(0, 10));
  return out;
}

function statusOf(l) {
  var s = String(l.sales_status || '').trim().toLowerCase();
  return STATUS_ORDER.indexOf(s) >= 0 ? s : 'new';
}
function isCounted(l) { return l.lead_id && l.capture_state !== 'netlify_spam'; }
function isCredited(l) { return CREDITED_REASONS.indexOf(String(l.attr_reason || '')) >= 0; }

/**
 * Lead có thuộc nhóm mã của đại sứ không.
 * matchers: [{ match_code, match_program }] lấy từ tab codes (match_program rỗng = mọi chương trình).
 */
function leadMatchesCodes(l, matchers) {
  var code = String(l.attr_code || '').toLowerCase();
  if (!code) return false;
  var prog = String(l.attr_touch_program || l.program || '').toLowerCase();
  return matchers.some(function (m) {
    return m.match_code === code && (!m.match_program || m.match_program === prog);
  });
}

function emptyCounts(keys) { var o = {}; keys.forEach(function (k) { o[k] = 0; }); return o; }
function programKeys(leads) {
  var keys = ['ilead', 'ipass', 'iglobal'];
  leads.forEach(function (l) { if (l.program && keys.indexOf(l.program) < 0) keys.push(l.program); });
  return keys;
}

/**
 * Số liệu trang đại sứ.
 * leads: [{ lead_id, received_ms, program, capture_state, parent_name, phone, child_grade,
 *           attr_code, attr_touch_program, attr_reason, sales_status }]
 */
function buildAmbassadorView(leads, link, matchers, nowMs) {
  var mine = leads.filter(function (l) { return isCounted(l) && isCredited(l) && leadMatchesCodes(l, matchers); })
    .sort(function (a, b) { return b.received_ms - a.received_ms; });
  var months = lastMonths(nowMs, 6);
  var thisMonth = months[months.length - 1], prevMonth = months[months.length - 2];
  var byMonth = emptyCounts(months);
  var byProgram = emptyCounts(programKeys(mine));
  var byStatus = emptyCounts(STATUS_ORDER);
  mine.forEach(function (l) {
    var m = vnMonth(l.received_ms);
    if (m in byMonth) byMonth[m]++;
    byProgram[l.program] = (byProgram[l.program] || 0) + 1;
    byStatus[statusOf(l)]++;
  });
  return {
    kind: 'ambassador',
    title: link.label || 'Đại sứ',
    codes: matchers.map(function (m) { return m.match_code + (m.match_program ? ' (' + m.match_program + ')' : ''); }),
    total: mine.length,
    this_month: byMonth[thisMonth] || 0,
    prev_month: byMonth[prevMonth] || 0,
    enrolled: byStatus.enrolled,
    by_month: months.map(function (m) { return [m, byMonth[m]]; }),
    by_program: Object.keys(byProgram).map(function (p) { return [p, byProgram[p]]; }),
    by_status: STATUS_ORDER.map(function (s) { return [s, byStatus[s]]; }),
    leads: mine.slice(0, MAX_AMBASSADOR_ROWS).map(function (l) {
      return {
        date: vnDate(l.received_ms),
        program: l.program,
        parent_name: String(l.parent_name || ''),
        phone: maskPhone(l.phone),
        grade: String(l.child_grade || ''),
        status: statusOf(l)
      };
    }),
    truncated: mine.length > MAX_AMBASSADOR_ROWS
  };
}

/**
 * Số liệu trang quản lý — chỉ con số tổng, không chứa tên / số điện thoại.
 * health: { last_sync_at, last_sync_error, last_recompute_at } (ms hoặc null)
 */
function buildManagerView(leads, nowMs, health) {
  var all = leads.filter(isCounted);
  var months = lastMonths(nowMs, 6);
  var weeks = lastWeeks(nowMs, 12);
  var thisMonth = months[months.length - 1], prevMonth = months[months.length - 2];
  var programs = programKeys(all);

  var monthProg = {};
  months.forEach(function (m) { monthProg[m] = emptyCounts(programs); });
  var byWeek = emptyCounts(weeks);
  var byStatus = emptyCounts(STATUS_ORDER);
  var source = { ambassador: 0, review: 0, none: 0, pending: 0 };
  var amb = {};
  var dup = { possible_duplicate: 0, needs_review: 0 };
  var spam = leads.filter(function (l) { return l.lead_id && l.capture_state === 'netlify_spam'; }).length;
  var monthTotals = emptyCounts(months);

  all.forEach(function (l) {
    var m = vnMonth(l.received_ms);
    if (monthProg[m]) { monthProg[m][l.program] = (monthProg[m][l.program] || 0) + 1; monthTotals[m]++; }
    var w = vnWeekStart(l.received_ms);
    if (w in byWeek) byWeek[w]++;
    var st = statusOf(l);
    byStatus[st]++;
    var d = String(l.dup_status_override || l.dup_status || '');
    if (d in dup) dup[d]++;

    if (isCredited(l)) {
      source.ambassador++;
      var key = String(l.attr_ambassador || l.attr_code || '').trim() || '(chưa đặt tên)';
      var a = amb[key] || (amb[key] = { name: key, total: 0, this_month: 0, enrolled: 0, by_program: {} });
      a.total++;
      if (m === thisMonth) a.this_month++;
      if (st === 'enrolled') a.enrolled++;
      a.by_program[l.program] = (a.by_program[l.program] || 0) + 1;
    } else if (!l.attr_reason) {
      source.pending++; // mới đồng bộ, chưa chạy bước tính đại sứ
    } else if (REVIEW_REASONS.indexOf(String(l.attr_reason || '')) >= 0) {
      source.review++;
    } else {
      source.none++;
    }
  });

  var leaderboard = Object.keys(amb).map(function (k) { return amb[k]; })
    .sort(function (x, y) { return y.total - x.total || y.enrolled - x.enrolled || (x.name < y.name ? -1 : 1); });

  return {
    kind: 'manager',
    title: 'Tổng hợp lead',
    total: all.length,
    this_month: monthTotals[thisMonth] || 0,
    prev_month: monthTotals[prevMonth] || 0,
    enrolled: byStatus.enrolled,
    ambassador_share: all.length ? Math.round(source.ambassador * 100 / all.length) : 0,
    programs: programs,
    by_month_program: months.map(function (m) { return [m, programs.map(function (p) { return monthProg[m][p] || 0; })]; }),
    by_week: weeks.map(function (w) { return [w, byWeek[w]]; }),
    by_status: STATUS_ORDER.map(function (s) { return [s, byStatus[s]]; }),
    source: source,
    leaderboard: leaderboard,
    health: {
      last_sync_at: health && health.last_sync_at || null,
      last_sync_error: health && health.last_sync_error || '',
      last_recompute_at: health && health.last_recompute_at || null,
      possible_duplicate: dup.possible_duplicate,
      needs_review: dup.needs_review + source.review,
      spam: spam
    }
  };
}

/* ---------------- Bộ link cho đại sứ ---------------- */

/** Cùng quy tắc với site/shared/referral.js (CODE_RE): mã lạ sẽ bị trang web bỏ qua. */
function isValidRefCode(c) {
  return /^[a-z0-9_-]{2,40}$/.test(String(c || ''));
}

/**
 * Link giới thiệu cho một dòng codes.
 * Mã gắn chương trình (match_program) chỉ có link trang chương trình đó: bấm từ trang chung sẽ không khớp.
 */
function buildReferralLinks(siteUrl, matchCode, matchProgram) {
  var base = String(siteUrl || '').trim().replace(/\/+$/, '');
  var q = '?ref=' + encodeURIComponent(matchCode);
  var all = [['hub', 'Trang chung (phụ huynh tự chọn)', '/'], ['ilead', 'iLEAD', '/ilead/'],
    ['ipass', 'iPASS', '/ipass/'], ['iglobal', 'iGLOBAL', '/iglobal/']];
  return all.filter(function (p) { return !matchProgram || p[0] === matchProgram; })
    .map(function (p) { return { program: p[0], label: p[1], url: base + p[2] + q }; });
}

/** Tin nhắn mẫu gửi đại sứ (một bản cho mỗi link giới thiệu). */
function buildAmbassadorMessage(name, refLink, viewUrl) {
  var who = String(name || '').trim() || 'anh/chị';
  var lines = [
    'Chào ' + who + ', iSMART gửi ' + who + ' 2 đường link:',
    '',
    '1. Link giới thiệu (chia sẻ cho phụ huynh, đăng Facebook/Zalo thoải mái):',
    refLink.url,
    'Phụ huynh đăng ký qua link này sẽ được ghi nhận là do ' + who + ' giới thiệu. Vui lòng giữ nguyên link, không xoá phần "?ref=...".'
  ];
  if (viewUrl) {
    lines.push('', '2. Link xem kết quả (chỉ dành riêng cho ' + who + ', vui lòng không chia sẻ):', viewUrl,
      'Mở link này để xem số phụ huynh đã đăng ký và tình trạng tư vấn. Số liệu cập nhật sau khoảng 10 phút.');
  }
  lines.push('', 'Nếu phụ huynh đăng ký mà không bấm qua link, nhờ phụ huynh ghi tên ' + who + ' vào ô "Người giới thiệu" trên form.');
  return lines.join('\n');
}

if (typeof module !== 'undefined') {
  module.exports = {
    isViewTokenShape: isViewTokenShape, safeJsonForScript: safeJsonForScript, maskPhone: maskPhone, vnMonth: vnMonth, vnWeekStart: vnWeekStart,
    lastMonths: lastMonths, leadMatchesCodes: leadMatchesCodes, buildAmbassadorView: buildAmbassadorView,
    buildManagerView: buildManagerView, isValidRefCode: isValidRefCode, buildReferralLinks: buildReferralLinks,
    buildAmbassadorMessage: buildAmbassadorMessage
  };
}
