/**
 * Setup.gs — khởi tạo sổ mới. Chạy lại an toàn: không xoá dữ liệu, không ghi đè config đã có.
 * Chỉ làm việc trên CHÍNH file Google Sheets chứa script này.
 */

function setupWorkbook() {
  var ss = getSpreadsheet_();

  var leads = ensureSheet_(ss, TAB.LEADS, LEADS_COLUMNS);
  formatLeads_(leads);
  ensureSheet_(ss, TAB.CODES, CODES_COLUMNS);
  formatPlainText_(ss.getSheetByName(TAB.CODES), CODES_COLUMNS, ['valid_from', 'valid_to']);
  ensureSheet_(ss, TAB.LEDGER, LEDGER_COLUMNS);
  formatPlainText_(ss.getSheetByName(TAB.LEDGER), LEDGER_COLUMNS, ['synced_at', 'netlify_deleted_at']);
  ensureSheet_(ss, TAB.OPS_LOG, OPS_LOG_COLUMNS);
  viewLinksSheet_();
  seedConfig_(ss);
  setupReport_(ss);
  protectScriptAreas_(ss);

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('HOUSEHOLD_SALT')) props.setProperty('HOUSEHOLD_SALT', Utilities.getUuid());

  logOps('setup', { ok: true }, '');
  return 'Đã khởi tạo sổ. Tiếp theo: điền config (environment, sites, alert_emails, backup_folder_id) và Script Property NETLIFY_TOKEN.';
}

function ensureSheet_(ss, name, columns) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var header = sh.getRange(1, 1, 1, columns.length);
  var current = header.getValues()[0].map(String);
  var labels = columnLabels(columns, name);
  var notes = header.getNotes()[0].map(String);
  var empty = current.every(function (v) { return v === ''; });
  // Ô tiêu đề hợp lệ khi là: tên kỹ thuật (sổ tạo trước bản tiếng Việt), nhãn hiện hành, hoặc nhãn cũ có ghi chú đúng tên kỹ thuật.
  // Code đọc cột theo vị trí, nên ghi lại nhãn tiếng Việt mới nhất là an toàn.
  var known = current.every(function (v, i) {
    return v === columns[i] || v === labels[i] || notes[i].indexOf('(tên kỹ thuật: ' + columns[i] + ')') >= 0;
  });
  if (!empty && !known) {
    throw new Error('Tab "' + name + '" đã có tiêu đề khác thiết kế. Kiểm tra tay trước khi chạy lại setup.');
  }
  header.setValues([labels]);
  header.setNotes([columnNotes(columns, name)]);
  header.setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/** Cột văn bản = Plain text (chặn công thức, giữ số 0 đầu); cột ngày = định dạng ngày giờ. */
function formatPlainText_(sh, columns, dateColumns) {
  var rows = sh.getMaxRows();
  columns.forEach(function (c, i) {
    var range = sh.getRange(1, i + 1, rows, 1);
    if ((dateColumns || []).indexOf(c) >= 0) range.setNumberFormat('yyyy-mm-dd hh:mm');
    else range.setNumberFormat('@');
  });
}

function formatLeads_(sh) {
  formatPlainText_(sh, LEADS_COLUMNS, DATE_COLUMNS);
  var rows = Math.max(sh.getMaxRows() - 1, 1);
  var statusCol = colIndex(LEADS_COLUMNS, 'sales_status') + 1;
  sh.getRange(2, statusCol, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(SALES_STATUS_VI, true).setAllowInvalid(false).build());
  var dupCol = colIndex(LEADS_COLUMNS, 'dup_status_override') + 1;
  sh.getRange(2, dupCol, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(DUP_STATUS, true).setAllowInvalid(false).build());
  // Tô nền nhóm cột sửa tay để Sales dễ nhận biết
  var firstManual = colIndex(LEADS_COLUMNS, LEADS_MANUAL_COLUMNS[0]) + 1;
  sh.getRange(1, firstManual, 1, LEADS_MANUAL_COLUMNS.length).setBackground('#e5f4e4');
}

function seedConfig_(ss) {
  var sh = ss.getSheetByName(TAB.CONFIG) || ss.insertSheet(TAB.CONFIG);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, 5).setValues([['key', 'value', 'mô tả', 'người duyệt', 'ngày duyệt']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  sh.getRange(1, 2, sh.getMaxRows(), 1).setNumberFormat('@');
  var existing = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues().map(function (r) { return String(r[0]).trim(); });
  CONFIG_DEFAULTS.forEach(function (r) {
    if (existing.indexOf(r[0]) < 0) sh.appendRow([r[0], r[1], r[2], '', '']);
  });
}

/** Tab báo cáo dùng QUERY: không chứa tên hay số điện thoại. */
function setupReport_(ss) {
  var sh = ss.getSheetByName(TAB.REPORT) || ss.insertSheet(TAB.REPORT);
  if (sh.getLastRow() > 0) return; // đã có, không ghi đè chỉnh sửa của người dùng
  var L = function (name) { return colLetter(colIndex(LEADS_COLUMNS, name) + 1); };
  var last = colLetter(LEADS_COLUMNS.length);
  var src = TAB.LEADS + '!A:' + last;
  sh.getRange('A1').setValue('Lead theo chương trình và tháng (không tính nghi spam)').setFontWeight('bold');
  sh.getRange('A2').setFormula('=QUERY(' + src + ',"select ' + L('program') + ', count(' + L('lead_id') + ') where ' +
    L('lead_id') + ' is not null and ' + L('capture_state') + ' <> \'netlify_spam\' group by ' + L('program') +
    ' pivot year(' + L('received_at') + ')*100+month(' + L('received_at') + ')+1",1)');
  sh.getRange('H1').setValue('Lead theo đại sứ được ghi nhận (theo quy tắc hiện hành)').setFontWeight('bold');
  sh.getRange('H2').setFormula('=QUERY(' + src + ',"select ' + L('attr_code') + ', ' + L('attr_ambassador') + ', count(' + L('lead_id') +
    ') where ' + L('attr_reason') + ' matches \'FT_IN_WINDOW|LT_IN_WINDOW|URL_ONLY|LEGACY_LOCAL_NO_TIME|LEGACY_AS_RECORDED|MANUAL\' group by ' +
    L('attr_code') + ', ' + L('attr_ambassador') + ' pivot ' + L('program') + '",1)');
  sh.getRange('A20').setValue('Sức khoẻ tracking: số lead theo lý do ghi nhận').setFontWeight('bold');
  sh.getRange('A21').setFormula('=QUERY(' + src + ',"select ' + L('attr_reason') + ', count(' + L('lead_id') + ') where ' +
    L('lead_id') + ' is not null group by ' + L('attr_reason') + '",1)');
  sh.getRange('H20').setValue('Lead trùng / cần xem lại').setFontWeight('bold');
  sh.getRange('H21').setFormula('=QUERY(' + src + ',"select ' + L('dup_status') + ', count(' + L('lead_id') + ') where ' +
    L('lead_id') + ' is not null group by ' + L('dup_status') + '",1)');
}

/** Khoá cột do script ghi + tab ledger/ops_log/config. Chủ file (người chạy setup) vẫn sửa được. */
function protectScriptAreas_(ss) {
  var me = Session.getEffectiveUser();
  var leads = ss.getSheetByName(TAB.LEADS);
  var targets = [
    { range: leads.getRange(1, 1, leads.getMaxRows(), LEADS_SCRIPT_COLUMNS.length), desc: 'leads: cột do script ghi' },
    { range: leads.getRange(1, 1, 1, LEADS_COLUMNS.length), desc: 'leads: dòng tiêu đề' },
    { range: ss.getSheetByName(TAB.LEDGER).getDataRange(), desc: 'sync_ledger' },
    { range: ss.getSheetByName(TAB.OPS_LOG).getDataRange(), desc: 'ops_log' },
    { range: ss.getSheetByName(TAB.CONFIG).getDataRange(), desc: 'config (chỉ người được duyệt sửa)' }
  ];
  var existing = ss.getProtections(SpreadsheetApp.ProtectionType.RANGE).map(function (p) { return p.getDescription(); });
  targets.forEach(function (t) {
    if (existing.indexOf(t.desc) >= 0) return;
    var p = t.range.protect().setDescription(t.desc);
    p.addEditor(me);
    p.removeEditors(p.getEditors().filter(function (u) { return u.getEmail() !== me.getEmail(); }));
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
}
