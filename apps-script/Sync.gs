/**
 * Sync.gs — mỗi 5 phút kéo submission (cả hợp lệ lẫn nghi spam) từ Netlify về tab leads.
 * Đặc tả: SPEC-final.md mục 6.3. Chống trùng theo submission_id (ledger) và lead_id.
 */

var SYNC_TIME_BUDGET_MS = 4 * 60 * 1000;
var WATERMARK_OVERLAP_MS = 48 * 60 * 60 * 1000;

function syncNow() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) { logOps('sync', { skipped: 'locked' }, ''); return 'Đang có lần đồng bộ khác chạy.'; }
  var started = Date.now();
  var counts = { read: 0, inserted: 0, dup_lead_id: 0, already: 0, sites: 0 };
  try {
    var cfg = readConfig();
    assertEnvironment(cfg);
    var sites = String(cfg.sites || '').split(',').map(function (s) { return s.trim(); }).filter(String);
    if (!sites.length) { logOps('sync', { skipped: 'no_sites' }, ''); return 'Chưa cấu hình sites.'; }

    var ss = getSpreadsheet_();
    var leadsSh = ss.getSheetByName(TAB.LEADS);
    var ledgerSh = ss.getSheetByName(TAB.LEDGER);
    var seenSubs = columnSet_(ledgerSh, 1);
    var leadRows = leadIdRowMap_(leadsSh);

    var watermarkMs = cfg.watermark ? Date.parse(cfg.watermark) : 0;
    var stopBefore = watermarkMs ? watermarkMs - WATERMARK_OVERLAP_MS : 0;

    // 1. Đọc hết mọi site trước; site nào lỗi thì KHÔNG tăng watermark (SPEC 6.3 bước 7)
    var subs = [];
    sites.forEach(function (site) {
      subs = subs.concat(listSubmissionsSince(site, 'verified', stopBefore));
      subs = subs.concat(listSubmissionsSince(site, 'spam', stopBefore));
      counts.sites++;
    });
    subs.sort(function (a, b) { return Date.parse(a.created_at) - Date.parse(b.created_at); });
    counts.read = subs.length;

    var minEpoch = Number(cfg.min_touch_epoch) || 0;
    var maxProcessed = watermarkMs;
    var finishedAll = true;

    for (var i = 0; i < subs.length; i++) {
      if (Date.now() - started > SYNC_TIME_BUDGET_MS) { finishedAll = false; break; } // để phần còn lại cho lần sau
      var s = subs[i];
      var subId = String(s.id);
      if (seenSubs[subId]) { counts.already++; maxProcessed = Math.max(maxProcessed, Date.parse(s.created_at)); continue; }

      var row = submissionToRow(s, { state: s._state, hashFn: householdHash, minEpoch: minEpoch });
      row.schema_version = SCHEMA_VERSION;
      var existingRow = leadRows[row.lead_id];

      if (existingRow) {
        // Cùng submission đã ghi nhưng thiếu ledger (script dừng giữa chừng) -> chỉ bổ sung ledger (SPEC L2, F02).
        // Khác submission, cùng lead_id = khách bấm gửi lại -> không tạo dòng mới (SPEC L6, F01).
        var action = existingRow.sub === subId ? 'ledger_recovered' : 'dup_lead_id';
        appendLedger_(ledgerSh, subId, row.lead_id, action, s._site, existingRow.row);
        counts[action] = (counts[action] || 0) + 1;
      } else {
        var rowNumber = appendLead_(leadsSh, row, cfg.formula_guard);
        leadRows[row.lead_id] = { row: rowNumber, sub: subId };
        // Nếu chết đúng tại đây (sau leads, trước ledger): lần sau thấy lead_id đã có -> chỉ bổ sung ledger (SPEC L2)
        appendLedger_(ledgerSh, subId, row.lead_id, 'inserted', s._site, rowNumber);
        counts.inserted++;
      }
      seenSubs[subId] = true;
      maxProcessed = Math.max(maxProcessed, Date.parse(s.created_at));
    }

    if (finishedAll && maxProcessed > watermarkMs) setConfigValue('watermark', new Date(maxProcessed).toISOString());
    counts.finished = finishedAll;
    counts.ms = Date.now() - started;
    logOps('sync', counts, '');
    resetFailureCount_('sync');
    return 'Đồng bộ xong: ' + JSON.stringify(counts);
  } catch (e) {
    logOps('sync', counts, e.message);
    if (e.authError) alert_('Netlify token bị từ chối', 'Đồng bộ lead dừng vì Netlify từ chối token. Dữ liệu vẫn nằm an toàn trên Netlify. Hãy tạo token mới theo docs/RUNBOOK.md.');
    else if (bumpFailureCount_('sync') >= 3) alert_('Đồng bộ lead lỗi 3 lần liên tiếp', 'Lỗi gần nhất: ' + e.message);
    throw e;
  } finally {
    lock.releaseLock();
    // Có lead mới -> tính lại lead trùng + đại sứ ngay, để trang xem số liệu cập nhật trong vài phút
    // thay vì chờ tác vụ đêm. Bỏ qua nếu lần chạy đã gần hết giới hạn 6 phút; tác vụ đêm sẽ bù.
    if (counts.inserted > 0 && Date.now() - started < RECOMPUTE_AFTER_SYNC_MAX_ELAPSED_MS) {
      try { recomputeDerived(); } catch (re) { logOps('recompute_after_sync', {}, re.message); }
    }
  }
}

var RECOMPUTE_AFTER_SYNC_MAX_ELAPSED_MS = 4.5 * 60 * 1000;

/** Ghi một dòng lead. Toàn bộ dòng ghi bằng một lệnh để không có dòng ghi dở. */
function appendLead_(sh, row, formulaGuard) {
  var values = LEADS_COLUMNS.map(function (c) {
    var v = row[c] === undefined ? '' : row[c];
    if (v instanceof Date) return v;
    v = String(v);
    return formulaGuard === 'apostrophe' ? guardFormula(v) : v;
  });
  var rowNumber = sh.getLastRow() + 1;
  if (rowNumber > sh.getMaxRows()) {
    sh.insertRowsAfter(sh.getMaxRows(), 500);
    formatPlainText_(sh, LEADS_COLUMNS, DATE_COLUMNS);
  }
  sh.getRange(rowNumber, 1, 1, LEADS_COLUMNS.length).setValues([values]);
  return rowNumber;
}

function appendLedger_(sh, subId, leadId, action, site, row) {
  sh.appendRow([subId, leadId, action, site || '', new Date(), '']);
}

/** Tập giá trị của một cột (bỏ tiêu đề). */
function columnSet_(sh, col) {
  var set = {};
  var n = sh.getLastRow();
  if (n < 2) return set;
  sh.getRange(2, col, n - 1, 1).getValues().forEach(function (r) { if (r[0] !== '') set[String(r[0])] = true; });
  return set;
}

/** lead_id -> { row, sub } (cột A = lead_id, cột B = submission_id). */
function leadIdRowMap_(sh) {
  var map = {};
  var n = sh.getLastRow();
  if (n < 2) return map;
  sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r, i) {
    if (r[0] !== '') map[String(r[0])] = { row: i + 2, sub: String(r[1]) };
  });
  return map;
}

function bumpFailureCount_(job) {
  var p = PropertiesService.getScriptProperties();
  var n = Number(p.getProperty('FAIL_' + job) || 0) + 1;
  p.setProperty('FAIL_' + job, String(n));
  return n;
}

function resetFailureCount_(job) {
  PropertiesService.getScriptProperties().deleteProperty('FAIL_' + job);
}
