/**
 * Legacy.gs — nhập lead lịch sử từ 3 Google Sheets cũ. Đặc tả: SPEC-final.md mục 8.3.
 *
 * AN TOÀN: các sheet cũ chỉ được ĐỌC (getValues). Không có lệnh ghi, định dạng hay xoá nào trên chúng.
 * Cấu hình: config.legacy_sources, mỗi dòng "chương_trình|spreadsheetId|tên tab", ví dụ:
 *   ilead|1Xs4...|Leads
 * Cấu trúc 10 cột đã xác nhận từ mã Apps Script cũ:
 *   Thời gian | Phụ huynh | Số điện thoại | Họ tên con | Lớp | Trường | Mục tiêu | Nhu cầu | refCode | Trang nguồn
 */

function parseLegacySources_(cfg) {
  return String(cfg.legacy_sources || '').split(/[\n;]+/).map(function (line) {
    var p = line.split('|').map(function (s) { return s.trim(); });
    if (p.length < 3 || PROGRAMS.indexOf(p[0]) < 0 || !p[1]) return null;
    return { program: p[0], id: p[1], tab: p[2] || 'Leads' };
  }).filter(Boolean);
}

/** Đọc một sheet cũ (chỉ đọc) và chuyển thành các dòng leads mới. */
function readLegacyRows_(src) {
  var sheet = SpreadsheetApp.openById(src.id).getSheetByName(src.tab);
  if (!sheet) throw new Error('Không thấy tab ' + src.tab + ' trong nguồn ' + src.program);
  var values = sheet.getDataRange().getValues(); // CHỈ ĐỌC
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (r.every(function (v) { return v === ''; })) continue;
    out.push(legacyRowToLead(r, src.program, i + 1, householdHash));
  }
  return out;
}

/** Hàm thuần: một dòng sheet cũ -> object theo cột leads. (Có test Node.) */
function legacyRowToLead(r, program, rowNumber, hashFn) {
  var received = r[0] instanceof Date ? r[0] : new Date(Date.parse(r[0]));
  var phoneRaw = typeof r[2] === 'number' ? String(r[2]) : String(r[2] || '');
  var phone = normalizePhone(phoneRaw);
  var refCode = String(r[8] || '').trim().toLowerCase();
  var codes = [];
  if (CODE_RE.test(refCode) && refCode !== 'direct') codes.push(refCode);
  var pagePath = '';
  var url = String(r[9] || '');
  var m = /^https?:\/\/[^/]+(\/[^?#]*)?(\?[^#]*)?/i.exec(url);
  if (m) {
    pagePath = m[1] || '/';
    var q = m[2] ? m[2].slice(1).split('&') : [];
    q.forEach(function (kv) {
      var parts = kv.split('=');
      if (parts[0] === 'ref') {
        var c = decodeURIComponent(parts[1] || '').toLowerCase();
        if (CODE_RE.test(c) && codes.indexOf(c) < 0) codes.push(c); // mã trên URL lúc gửi, để đối soát
      }
    });
  }
  return {
    lead_id: 'LEG-' + program.toUpperCase() + '-' + rowNumber,
    submission_id: '',
    received_at: received,
    data_source: 'legacy_' + program,
    capture_state: 'legacy',
    program: program,
    form_id: 'legacy',
    page_path: sanitizeCell(pagePath, 200),
    parent_name: sanitizeCell(r[1], 80),
    phone_raw: sanitizeCell(phoneRaw, 40),
    phone_e164: phone.e164,
    phone_flag: phone.flag,
    child_name: sanitizeCell(r[3], 80),
    child_grade: sanitizeCell(r[4], 20),
    school: sanitizeCell(r[5], 200),
    goal: sanitizeCell(r[6], 500),
    request_type: sanitizeCell(r[7], 120),
    referrer_declared: '',
    consent_version: 'legacy',
    ref_touches_json: '',
    ref_legacy_json: codes.length ? JSON.stringify(codes) : '',
    ref_url: '',
    touches_invalid: '',
    client_env: '',
    household_key: phone.e164 && hashFn ? hashFn(phone.e164) : '',
    schema_version: SCHEMA_VERSION
  };
}

/** Chạy thử: ghi kết quả vào tab legacy_preview (tab của sổ mới), không đụng tab leads. */
function importLegacyDryRun() { return importLegacy_(true); }

/** Nhập thật: thêm vào leads những lead_id LEG-... chưa có. Chạy lại không sinh trùng. */
function importLegacyForReal() { return importLegacy_(false); }

function importLegacy_(dryRun) {
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    var cfg = readConfig();
    assertEnvironment(cfg);
    var sources = parseLegacySources_(cfg);
    if (!sources.length) return 'Chưa cấu hình config.legacy_sources.';
    var ss = getSpreadsheet_();
    var counts = {};
    var all = [];
    sources.forEach(function (src) {
      var rows = readLegacyRows_(src);
      counts[src.program] = { read: rows.length, suspect_phone: rows.filter(function (x) { return x.phone_flag === 'suspect'; }).length,
        recovered_phone: rows.filter(function (x) { return x.phone_flag === 'recovered'; }).length };
      all = all.concat(rows);
    });

    if (dryRun) {
      var pv = ss.getSheetByName(TAB.LEGACY_PREVIEW) || ss.insertSheet(TAB.LEGACY_PREVIEW);
      pv.clear();
      pv.getRange(1, 1, 1, LEADS_COLUMNS.length).setValues([LEADS_COLUMNS]).setFontWeight('bold');
      formatPlainText_(pv, LEADS_COLUMNS, DATE_COLUMNS);
      if (all.length) pv.getRange(2, 1, all.length, LEADS_COLUMNS.length).setValues(all.map(function (row) {
        return LEADS_COLUMNS.map(function (c) { return row[c] === undefined ? '' : row[c]; });
      }));
      logOps('legacy_dry_run', counts, '');
      return 'Chạy thử xong (xem tab ' + TAB.LEGACY_PREVIEW + '): ' + JSON.stringify(counts);
    }

    var leadsSh = ss.getSheetByName(TAB.LEADS);
    var existing = leadIdRowMap_(leadsSh);
    var inserted = 0, skipped = 0;
    all.forEach(function (row) {
      if (existing[row.lead_id]) { skipped++; return; }
      var rn = appendLead_(leadsSh, row, cfg.formula_guard);
      existing[row.lead_id] = { row: rn, sub: '' };
      inserted++;
    });
    counts.inserted = inserted;
    counts.skipped_existing = skipped;
    logOps('legacy_import', counts, '');
    return 'Đã nhập: ' + JSON.stringify(counts);
  } finally {
    lock.releaseLock();
  }
}

/** Bảng mã cũ × nguồn: phát hiện mã trùng giữa các chương trình (quyết định D8). */
function legacyCodeReport() {
  var cfg = readConfig();
  var sources = parseLegacySources_(cfg);
  var counts = {};
  sources.forEach(function (src) {
    readLegacyRows_(src).forEach(function (row) {
      var codes = row.ref_legacy_json ? JSON.parse(row.ref_legacy_json) : [];
      if (!codes.length) return;
      var c = codes[0];
      counts[c] = counts[c] || { ilead: 0, ipass: 0, iglobal: 0, chinese: 0 };
      counts[c][src.program]++;
    });
  });
  var ss = getSpreadsheet_();
  var known = {};
  var codesSh = ss.getSheetByName(TAB.CODES);
  if (codesSh.getLastRow() > 1) codesSh.getRange(2, 2, codesSh.getLastRow() - 1, 1).getValues().forEach(function (r) { known[String(r[0]).toLowerCase()] = true; });
  var rows = Object.keys(counts).sort().map(function (c) {
    var k = counts[c];
    var used = ['ilead', 'ipass', 'iglobal', 'chinese'].filter(function (p) { return k[p] > 0; });
    return [c, k.ilead, k.ipass, k.iglobal, k.chinese, k.ilead + k.ipass + k.iglobal + k.chinese,
      used.length > 1 ? 'TRÙNG GIỮA CHƯƠNG TRÌNH – cần Marketing xác nhận (D8)' : '', known[c] ? 'có' : 'CHƯA có trong codes'];
  });
  var sh = ss.getSheetByName(TAB.LEGACY_CODES) || ss.insertSheet(TAB.LEGACY_CODES);
  sh.clear();
  sh.getRange(1, 1, 1, 8).setValues([['code', 'ilead', 'ipass', 'iglobal', 'chinese', 'tổng lead', 'cảnh báo', 'trong tab codes']]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 8).setValues(rows);
  return 'Đã lập báo cáo ' + rows.length + ' mã (tab ' + TAB.LEGACY_CODES + ').';
}

if (typeof module !== 'undefined') module.exports = { legacyRowToLead: legacyRowToLead };
