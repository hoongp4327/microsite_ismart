/**
 * Nightly.gs — chạy mỗi đêm (02:00): tính lại lead trùng + đại sứ, sao lưu, xoá bản tạm trên Netlify,
 * kiểm tra token sắp hết hạn và "im lặng bất thường", dọn nhật ký.
 */

function nightly() {
  var steps = [
    ['recompute', recomputeDerived],
    ['backup', backupWorkbook],
    ['purge_netlify', purgeNetlifySubmissions],
    ['token_expiry', checkTokenExpiry],
    ['silence', checkSilence],
    ['prune_logs', pruneOpsLog]
  ];
  var cfg = readConfig();
  assertEnvironment(cfg);
  steps.forEach(function (s) {
    try { s[1](); } catch (e) { logOps('nightly:' + s[0], {}, e.message); alert_('Lỗi tác vụ đêm: ' + s[0], e.message); }
  });
}

/* ---------- Lead trùng + đại sứ (cột suy diễn, tính lại được bất kỳ lúc nào) ---------- */

function recomputeDerived() {
  var lock = LockService.getScriptLock();
  lock.waitLock(60000); // không chạy song song với đồng bộ
  try {
    var cfg = readConfig();
    var policy = policyFromConfig(cfg);
    var ss = getSpreadsheet_();
    var sh = ss.getSheetByName(TAB.LEADS);
    var n = sh.getLastRow() - 1;
    if (n < 1) return;
    var data = sh.getRange(2, 1, n, LEADS_COLUMNS.length).getValues();
    var C = {};
    LEADS_COLUMNS.forEach(function (c, i) { C[c] = i; });
    var codes = readCodes_(ss, cfg);

    var leads = data.map(function (r) {
      var received = r[C.received_at] instanceof Date ? r[C.received_at].getTime() : Date.parse(r[C.received_at]);
      var legacyCodes = [];
      try { legacyCodes = r[C.ref_legacy_json] ? JSON.parse(r[C.ref_legacy_json]) : []; } catch (e) { legacyCodes = []; }
      var touches = [];
      try { touches = r[C.ref_touches_json] ? JSON.parse(r[C.ref_touches_json]) : []; } catch (e) { touches = []; }
      return {
        lead_id: String(r[C.lead_id]),
        received_ms: received || 0,
        program: String(r[C.program]),
        data_source: String(r[C.data_source]),
        household_key: String(r[C.household_key]),
        parent_name: r[C.parent_name], child_name: r[C.child_name], child_grade: r[C.child_grade],
        phone_e164: String(r[C.phone_e164]),
        touches: touches, legacy_codes: legacyCodes, legacy_code: legacyCodes[0] || '',
        ref_url: String(r[C.ref_url] || ''),
        override_code: String(r[C.attr_override_code] || '').trim(),
        dup_override: String(r[C.dup_status_override] || '').trim(),
        locked: String(r[C.attr_locked]).toUpperCase() === 'TRUE'
      };
    });

    var dups = computeDupStatuses(leads, policy.duplicate_window_days);
    var first = C[DERIVED_FIRST];
    var last = C[DERIVED_LAST];
    var now = new Date();
    var block = data.map(function (r, i) {
      var l = leads[i];
      var d = dups[l.lead_id] || { dup_status: '', dup_of: '' };
      l.dup_effective = l.dup_override || d.dup_status;
      var out = r.slice(first, last + 1);
      var set = function (name, v) { out[C[name] - first] = v; };
      set('dup_status', d.dup_status);
      set('dup_of', d.dup_of);
      if (!l.locked) {
        var a = computeAttribution(l, codes, policy);
        set('attr_code', a.attr_code);
        set('attr_ambassador', a.attr_ambassador);
        set('attr_touch_program', a.attr_touch_program);
        set('attr_reason', a.attr_reason);
        set('attr_cross_program', a.attr_cross_program);
        set('attr_policy_version', policy.version);
        set('attr_computed_at', now);
      }
      return out;
    });
    sh.getRange(2, first + 1, n, last - first + 1).setValues(block);
    logOps('recompute', { rows: n, policy: policy.version }, '');
    // Đổi "thế hệ" bộ đệm -> các trang xem số liệu lấy số mới ngay lần mở tiếp theo
    CacheService.getScriptCache().put('view_gen', String(Date.now()), 21600);
  } finally {
    lock.releaseLock();
  }
}

/** Đọc tab codes. Ngày dạng Date hoặc YYYY-MM-DD. Mã thử "t-" bị bỏ qua ở production (SPEC 7.5, F17). */
function readCodes_(ss, cfg) {
  var sh = ss.getSheetByName(TAB.CODES);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var toMs = function (v) {
    if (v instanceof Date) return v.getTime();
    var t = Date.parse(String(v || ''));
    return isNaN(t) ? null : t;
  };
  var rows = sh.getRange(2, 1, n, CODES_COLUMNS.length).getValues().map(function (r) {
    var o = {};
    CODES_COLUMNS.forEach(function (c, i) { o[c] = r[i]; });
    o.code = String(o.code || '').trim().toLowerCase();
    o.match_code = String(o.match_code || o.code).trim().toLowerCase();
    o.match_program = String(o.match_program || '').trim().toLowerCase();
    o.valid_from = toMs(o.valid_from);
    o.valid_to = toMs(o.valid_to);
    o.ambassador_phone_e164 = o.ambassador_phone_e164 ? normalizePhone(o.ambassador_phone_e164).e164 : '';
    return o;
  }).filter(function (o) { return o.code; });
  if (cfg.environment === 'production') {
    var testCodes = rows.filter(function (o) { return /^t-/.test(o.match_code); });
    if (testCodes.length) {
      alert_('Có mã thử (t-) trong tab codes production', testCodes.length + ' mã bắt đầu bằng "t-" đã bị bỏ qua khi tính đại sứ.');
      rows = rows.filter(function (o) { return !/^t-/.test(o.match_code); });
    }
  }
  return rows;
}

/* ---------- Sao lưu ---------- */

function backupWorkbook() {
  var cfg = readConfig();
  if (!cfg.backup_folder_id) { logOps('backup', { skipped: 'no_folder' }, ''); return; }
  var folder = DriveApp.getFolderById(cfg.backup_folder_id);
  var ss = getSpreadsheet_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + ' — backup ' + stamp, folder);

  var keepMs = (Number(cfg.backup_retention_days) || 35) * DAY_MS;
  var files = folder.getFiles();
  var trashed = 0;
  while (files.hasNext()) {
    var f = files.next();
    if (f.getName().indexOf(ss.getName() + ' — backup ') === 0 && Date.now() - f.getDateCreated().getTime() > keepMs) {
      f.setTrashed(true); // vào thùng rác Drive, còn khôi phục được 30 ngày
      trashed++;
    }
  }
  logOps('backup', { created: stamp, trashed: trashed }, '');
}

/* ---------- Xoá bản tạm trên Netlify (SPEC 7.6) ---------- */

function purgeNetlifySubmissions() {
  var cfg = readConfig();
  var keepMs = (Number(cfg.netlify_retention_days) || 30) * DAY_MS;
  var sh = getSpreadsheet_().getSheetByName(TAB.LEDGER);
  var n = sh.getLastRow() - 1;
  if (n < 1) return;
  var C = {};
  LEDGER_COLUMNS.forEach(function (c, i) { C[c] = i; });
  var values = sh.getRange(2, 1, n, LEDGER_COLUMNS.length).getValues();
  var deleted = 0;
  for (var i = 0; i < values.length && deleted < 200; i++) {
    var r = values[i];
    if (r[C.netlify_deleted_at]) continue;
    var synced = r[C.synced_at] instanceof Date ? r[C.synced_at].getTime() : Date.parse(r[C.synced_at]);
    if (!synced || Date.now() - synced < keepMs) continue;
    // Chỉ xoá submission ĐÃ có trong ledger, tức đã vào sổ (test F20)
    deleteSubmission(String(r[C.submission_id]));
    sh.getRange(i + 2, C.netlify_deleted_at + 1).setValue(new Date());
    deleted++;
  }
  logOps('purge_netlify', { deleted: deleted }, '');
}

/* ---------- Cảnh báo ---------- */

function checkTokenExpiry() {
  var cfg = readConfig();
  if (!cfg.token_expires_at) { alert_('Chưa ghi ngày hết hạn Netlify token', 'Điền config.token_expires_at (YYYY-MM-DD) để được nhắc trước 30 ngày.', 7 * 24); return; }
  var exp = cfg.token_expires_at instanceof Date ? cfg.token_expires_at.getTime() : Date.parse(cfg.token_expires_at);
  var days = Math.floor((exp - Date.now()) / DAY_MS);
  if (days <= 30) alert_('Netlify token sắp hết hạn', 'Còn ' + days + ' ngày. Tạo token mới và cập nhật Script Property NETLIFY_TOKEN theo docs/RUNBOOK.md.', 24);
}

function checkSilence() {
  var cfg = readConfig();
  var sh = getSpreadsheet_().getSheetByName(TAB.LEADS);
  var n = sh.getLastRow() - 1;
  if (n < 1) return;
  var recvCol = colIndex(LEADS_COLUMNS, 'received_at') + 1;
  var srcCol = colIndex(LEADS_COLUMNS, 'data_source') + 1;
  var recv = sh.getRange(2, recvCol, n, 1).getValues();
  var src = sh.getRange(2, srcCol, n, 1).getValues();
  var now = Date.now();
  var last24 = 0, prior28 = 0;
  for (var i = 0; i < n; i++) {
    if (src[i][0] !== 'live') continue;
    var t = recv[i][0] instanceof Date ? recv[i][0].getTime() : 0;
    if (now - t <= DAY_MS) last24++;
    else if (now - t <= 29 * DAY_MS) prior28++;
  }
  var avg = prior28 / 28;
  if (last24 === 0 && avg > (Number(cfg.silence_min_daily_avg) || 3)) {
    alert_('24 giờ không có lead mới', 'Trung bình 28 ngày trước: ' + avg.toFixed(1) + ' lead/ngày. Kiểm tra form trên website và nhật ký đồng bộ.', 12);
  }
  logOps('silence', { last24: last24, avg28: Number(avg.toFixed(2)) }, '');
}

function pruneOpsLog() {
  var cfg = readConfig();
  var keepMs = (Number(cfg.ops_log_retention_days) || 180) * DAY_MS;
  var sh = getSpreadsheet_().getSheetByName(TAB.OPS_LOG);
  var n = sh.getLastRow() - 1;
  if (n < 1) return;
  var at = sh.getRange(2, 1, n, 1).getValues();
  var k = 0;
  while (k < at.length && at[k][0] instanceof Date && Date.now() - at[k][0].getTime() > keepMs) k++;
  if (k > 0) sh.deleteRows(2, k);
}
