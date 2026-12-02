/**
 * Web.gs — trang xem số liệu qua link bí mật (web app Apps Script, không cần đăng nhập).
 *
 *   .../exec?k=<khoá 40 ký tự>
 *
 * Tab view_links giữ các khoá:
 *   label | codes | token | status | created_at | created_by | last_viewed_at | view_count
 *   - codes = "*"           -> trang quản lý (chỉ số tổng, không có dữ liệu cá nhân)
 *   - codes = "t-amb1, ..." -> trang đại sứ (giá trị cột `code` trong tab codes)
 *   - status = revoked      -> link chết ngay
 *
 * Khoá xem KHÔNG phải mã giới thiệu: mã ?ref= ai cũng thấy, khoá xem phải bí mật.
 */

var VIEW_LINKS_TAB = 'view_links';
var VIEW_LINKS_COLUMNS = ['label', 'codes', 'token', 'status', 'created_at', 'created_by', 'last_viewed_at', 'view_count'];
var VIEW_CACHE_SECONDS = 300;

function doGet(e) {
  var k = String((e && e.parameter && e.parameter.k) || '').trim().toLowerCase();
  if (!isViewTokenShape(k)) return renderPage_(null, 'Link không hợp lệ hoặc đã hết hiệu lực.');
  var link = findViewLink_(k);
  if (!link) return renderPage_(null, 'Link không hợp lệ hoặc đã hết hiệu lực.');

  var cache = CacheService.getScriptCache();
  var cacheKey = 'view:' + (cache.get('view_gen') || '0') + ':' + k; // đổi sau mỗi lần tính lại
  var json = cache.get(cacheKey);
  if (!json) {
    var view = buildViewForLink_(link);
    json = JSON.stringify(view);
    if (json.length < 90000) cache.put(cacheKey, json, VIEW_CACHE_SECONDS);
  }
  touchViewLink_(link.row);
  return renderPage_(json, '');
}

function renderPage_(json, error) {
  var t = HtmlService.createTemplateFromFile('DashboardPage');
  var cfg = {};
  try { cfg = readConfig(); } catch (err) { cfg = {}; }
  // Chèn JSON an toàn vào thẻ <script>: chặn "</script>" và ký tự xuống dòng đặc biệt.
  t.payload = safeJsonForScript(json || 'null');
  t.errorJson = safeJsonForScript(JSON.stringify(error || ''));
  t.env = cfg.environment === 'production' ? 'production' : 'staging';
  return t.evaluate()
    .setTitle(error ? 'iSMART' : 'iSMART – Số liệu lead')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/* ---------------- Đọc dữ liệu ---------------- */

function buildViewForLink_(link) {
  var ss = getSpreadsheet_();
  var cfg = readConfig();
  var leads = readLeadsForView_(ss);
  var now = Date.now();
  var view;
  if (link.codes === '*') {
    view = buildManagerView(leads, now, readHealth_(ss));
  } else {
    var wanted = link.codes.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(String);
    var matchers = readCodes_(ss, cfg).filter(function (r) { return wanted.indexOf(r.code) >= 0; })
      .map(function (r) { return { match_code: r.match_code, match_program: r.match_program }; });
    view = buildAmbassadorView(leads, link, matchers, now);
  }
  view.updated_at = now;
  view.policy_version = cfg.policy_version;
  return view;
}

function readLeadsForView_(ss) {
  var sh = ss.getSheetByName(TAB.LEADS);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var C = {};
  LEADS_COLUMNS.forEach(function (c, i) { C[c] = i; });
  return sh.getRange(2, 1, n, LEADS_COLUMNS.length).getValues().map(function (r) {
    var rec = r[C.received_at];
    return {
      lead_id: String(r[C.lead_id] || ''),
      received_ms: rec instanceof Date ? rec.getTime() : (Date.parse(rec) || 0),
      program: String(r[C.program] || '').toLowerCase(),
      capture_state: String(r[C.capture_state] || ''),
      parent_name: String(r[C.parent_name] || ''),
      phone: String(r[C.phone_e164] || r[C.phone_raw] || ''),
      child_grade: String(r[C.child_grade] || ''),
      attr_code: String(r[C.attr_code] || '').toLowerCase(),
      attr_ambassador: String(r[C.attr_ambassador] || ''),
      attr_touch_program: String(r[C.attr_touch_program] || '').toLowerCase(),
      attr_reason: String(r[C.attr_reason] || ''),
      sales_status: String(r[C.sales_status] || ''),
      dup_status: String(r[C.dup_status] || ''),
      dup_status_override: String(r[C.dup_status_override] || '')
    };
  });
}

/** Lần đồng bộ / tính lại gần nhất, lấy từ ops_log (200 dòng cuối). */
function readHealth_(ss) {
  var h = { last_sync_at: null, last_sync_error: '', last_recompute_at: null };
  var sh = ss.getSheetByName(TAB.OPS_LOG);
  if (!sh || sh.getLastRow() < 2) return h;
  var n = Math.min(sh.getLastRow() - 1, 200);
  var rows = sh.getRange(sh.getLastRow() - n + 1, 1, n, OPS_LOG_COLUMNS.length).getValues();
  for (var i = rows.length - 1; i >= 0; i--) {
    var at = rows[i][0] instanceof Date ? rows[i][0].getTime() : Date.parse(rows[i][0]);
    var job = String(rows[i][1]);
    if (job === 'sync' && !h.last_sync_at && String(rows[i][2]).indexOf('skipped') < 0) {
      h.last_sync_at = at;
      h.last_sync_error = rows[i][3] ? 'Lần đồng bộ gần nhất bị lỗi' : ''; // không đưa nội dung lỗi ra ngoài
    }
    if (job === 'recompute' && !h.last_recompute_at) h.last_recompute_at = at;
    if (h.last_sync_at && h.last_recompute_at) break;
  }
  return h;
}

/* ---------------- Tab view_links ---------------- */

function viewLinksSheet_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(VIEW_LINKS_TAB);
  if (!sh) {
    sh = ensureSheet_(ss, VIEW_LINKS_TAB, VIEW_LINKS_COLUMNS);
    formatPlainText_(sh, VIEW_LINKS_COLUMNS, ['created_at', 'last_viewed_at']);
    var statusCol = VIEW_LINKS_COLUMNS.indexOf('status') + 1;
    sh.getRange(2, statusCol, sh.getMaxRows() - 1, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['active', 'revoked'], true).setAllowInvalid(false).build());
  }
  return sh;
}

function findViewLink_(token) {
  var sh = getSpreadsheet_().getSheetByName(VIEW_LINKS_TAB);
  if (!sh || sh.getLastRow() < 2) return null;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, VIEW_LINKS_COLUMNS.length).getValues();
  var C = {};
  VIEW_LINKS_COLUMNS.forEach(function (c, i) { C[c] = i; });
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][C.token]) === token && String(rows[i][C.status]).trim().toLowerCase() === 'active') {
      return { row: i + 2, label: String(rows[i][C.label] || ''), codes: String(rows[i][C.codes] || '').trim() };
    }
  }
  return null;
}

/** Ghi lần xem gần nhất + đếm lượt xem. Bỏ qua nếu đang bận (không chặn trang). */
function touchViewLink_(row) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1500)) return;
  try {
    var sh = getSpreadsheet_().getSheetByName(VIEW_LINKS_TAB);
    var c1 = VIEW_LINKS_COLUMNS.indexOf('last_viewed_at') + 1;
    var cnt = sh.getRange(row, c1 + 1).getValue();
    sh.getRange(row, c1, 1, 2).setValues([[new Date(), String((Number(cnt) || 0) + 1)]]);
  } catch (e) {
    console.error('Không ghi được lượt xem: ' + e.message);
  } finally {
    lock.releaseLock();
  }
}

function newViewToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase().slice(0, 40);
}

function webAppUrl_() {
  var cfg = readConfig();
  var url = String(cfg.dashboard_url || '').trim();
  if (!url) { try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { url = ''; } }
  return url;
}

/** Tạo link mới; nếu replace = true thì thu hồi các link đang chạy có cùng `codes`. */
function createViewLink_(label, codes, replace) {
  var sh = viewLinksSheet_();
  var C = {};
  VIEW_LINKS_COLUMNS.forEach(function (c, i) { C[c] = i; });
  var revoked = 0;
  if (replace && sh.getLastRow() > 1) {
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, VIEW_LINKS_COLUMNS.length).getValues();
    rows.forEach(function (r, i) {
      if (String(r[C.codes]).trim() === codes && String(r[C.status]).trim() === 'active') {
        sh.getRange(i + 2, C.status + 1).setValue('revoked'); // doGet kiểm tra khoá trước bộ đệm -> chết ngay
        revoked++;
      }
    });
  }
  var token = newViewToken_();
  var who = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '';
  sh.appendRow([label, codes, token, 'active', new Date(), who, '', '0']);
  logOps('view_link', { created: 1, revoked: revoked, kind: codes === '*' ? 'manager' : 'ambassador' }, '');
  return { token: token, revoked: revoked };
}

/* ---------------- Menu ---------------- */

function menuCreateAmbassadorLink() { promptAmbassadorLink_(false); }
function menuRotateAmbassadorLink() { promptAmbassadorLink_(true); }

function promptAmbassadorLink_(replace) {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt(replace ? 'Đổi link xem của đại sứ' : 'Tạo link xem cho đại sứ',
    'Nhập mã ở cột "code" của tab codes. Một đại sứ có nhiều mã thì cách nhau dấu phẩy.\nVí dụ: t-amb1   hoặc   kol008@ilead, kol008@ipass',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var wanted = r.getResponseText().split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(String);
  if (!wanted.length) return;
  var ss = getSpreadsheet_();
  var all = readCodes_(ss, readConfig());
  var found = all.filter(function (c) { return wanted.indexOf(c.code) >= 0; });
  var missing = wanted.filter(function (w) { return !found.some(function (c) { return c.code === w; }); });
  if (missing.length) { ui.alert('Không tìm thấy mã trong tab codes: ' + missing.join(', ')); return; }
  var names = found.map(function (c) { return String(c.ambassador_name || '').trim(); }).filter(String);
  var label = names[0] || wanted[0];
  var res = createViewLink_(label, wanted.join(', '), replace);
  showLinkDialog_(label, res);
}

/**
 * Bộ link cho đại sứ: chọn một dòng ở tab codes rồi bấm menu.
 * Hiện link giới thiệu (kèm QR), link xem số liệu (dùng lại link đang chạy nếu có) và tin nhắn mẫu để copy.
 */
function menuAmbassadorKit() {
  var ui = SpreadsheetApp.getUi();
  var ss = getSpreadsheet_();
  var cfg = readConfig();
  var key = '';
  var sh = ss.getActiveSheet();
  if (sh.getName() === TAB.CODES && sh.getActiveRange() && sh.getActiveRange().getRow() >= 2) {
    key = String(sh.getRange(sh.getActiveRange().getRow(), CODES_COLUMNS.indexOf('code') + 1).getValue()).trim().toLowerCase();
  }
  if (!key) {
    var r = ui.prompt('Tạo bộ link cho đại sứ', 'Nhập mã ở cột "code" (hoặc chọn dòng của đại sứ ở tab codes rồi bấm lại menu).', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    key = r.getResponseText().trim().toLowerCase();
  }
  if (!key) return;

  var row = readCodes_(ss, cfg).filter(function (c) { return c.code === key; })[0];
  if (!row) { ui.alert('Không tìm thấy mã "' + key + '" trong tab codes' + (cfg.environment === 'production' ? ' (mã thử t- bị bỏ qua ở production).' : '.')); return; }
  if (!isValidRefCode(row.match_code)) {
    ui.alert('Mã "' + row.match_code + '" không dùng được trên link.',
      'Mã trên link chỉ gồm chữ thường không dấu, số, "-" hoặc "_", dài 2–40 ký tự (ví dụ: lan-nguyen). Sửa cột match_code hoặc code rồi thử lại.', ui.ButtonSet.OK);
    return;
  }
  var siteUrl = String(cfg.site_url || '').trim();
  if (!/^https:\/\//.test(siteUrl)) {
    ui.alert('Chưa có địa chỉ website', 'Điền dòng site_url trong tab config (ví dụ staging: https://ismart-microsite-staging.netlify.app). Chưa có dòng này thì chạy menu "Khởi tạo / sửa cấu trúc sổ".', ui.ButtonSet.OK);
    return;
  }
  var status = String(row.status || '').toLowerCase();

  // Link xem số liệu: dùng lại link đang chạy của đúng mã này, chưa có thì tạo mới
  var token = activeViewToken_(key);
  var created = false;
  if (!token) { token = createViewLink_(String(row.ambassador_name || '').trim() || key, key, false).token; created = true; }
  var base = webAppUrl_();
  var viewUrl = base ? base + '?k=' + token : '';

  var name = String(row.ambassador_name || '').trim();
  var links = buildReferralLinks(siteUrl, row.match_code, row.match_program);
  var t = HtmlService.createTemplateFromFile('AmbassadorKit');
  t.data = safeJsonForScript(JSON.stringify({
    name: name, code: key, status: status, created: created, viewUrl: viewUrl,
    links: links.map(function (l) { return { label: l.label, url: l.url, message: buildAmbassadorMessage(name, l, viewUrl) }; })
  }));
  ui.showModalDialog(t.evaluate().setWidth(640).setHeight(620), 'Bộ link cho ' + (name || key));
}

/** Khoá xem đang chạy có đúng `codes` = key (một mã). */
function activeViewToken_(key) {
  var sh = getSpreadsheet_().getSheetByName(VIEW_LINKS_TAB);
  if (!sh || sh.getLastRow() < 2) return '';
  var C = {};
  VIEW_LINKS_COLUMNS.forEach(function (c, i) { C[c] = i; });
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, VIEW_LINKS_COLUMNS.length).getValues();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][C.codes]).trim().toLowerCase() === key && String(rows[i][C.status]).trim() === 'active') return String(rows[i][C.token]);
  }
  return '';
}

function menuCreateManagerLink() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Tạo link trang tổng hợp (quản lý)',
    'Ghi chú link này dành cho ai (ví dụ: Giám đốc). Trang chỉ có số tổng, không có tên hay số điện thoại phụ huynh.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var label = r.getResponseText().trim() || 'Quản lý';
  showLinkDialog_(label, createViewLink_(label, '*', false));
}

function showLinkDialog_(label, res) {
  var base = webAppUrl_();
  var t = HtmlService.createTemplate(
    '<div style="font:14px Arial,sans-serif">' +
    '<p>Link cho <b><?= label ?></b>:</p>' +
    '<? if (url) { ?><input id="u" style="width:100%;padding:6px" readonly value="<?= url ?>" onclick="this.select()">' +
    '<p><button onclick="var u=document.getElementById(\'u\');u.select();document.execCommand(\'copy\');this.textContent=\'Đã copy\'">Copy link</button></p>' +
    '<? } else { ?><p style="color:#b00">Chưa có địa chỉ web app. Điền <b>dashboard_url</b> trong tab config rồi mở lại link ở tab view_links.</p>' +
    '<p>Khoá: <code><?= token ?></code></p><? } ?>' +
    '<? if (revoked) { ?><p>Đã thu hồi <?= revoked ?> link cũ.</p><? } ?>' +
    '<p style="color:#666">Gửi riêng cho người nhận. Ai có link đều xem được, nên đừng đăng vào nhóm. Lộ link: dùng menu "Đổi link xem".</p></div>');
  t.label = label;
  t.token = res.token;
  t.url = base ? base + '?k=' + res.token : '';
  t.revoked = res.revoked;
  SpreadsheetApp.getUi().showModalDialog(t.evaluate().setWidth(520).setHeight(260), 'Link xem số liệu');
}
