/**
 * Menu.gs — menu trong Google Sheets, cài trigger, ghi người sửa cột override.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('iSMART Leads')
    .addItem('Đồng bộ ngay', 'menuSyncNow')
    .addItem('Tính lại lead trùng + đại sứ', 'menuRecompute')
    .addSeparator()
    .addItem('Tạo bộ link cho đại sứ (dòng đang chọn ở tab codes)', 'menuAmbassadorKit')
    .addItem('Tạo link xem cho đại sứ…', 'menuCreateAmbassadorLink')
    .addItem('Đổi link xem của đại sứ (link cũ chết)…', 'menuRotateAmbassadorLink')
    .addItem('Tạo link trang tổng hợp (quản lý)…', 'menuCreateManagerLink')
    .addSeparator()
    .addItem('Nhập dữ liệu cũ — chạy thử', 'menuLegacyDryRun')
    .addItem('Nhập dữ liệu cũ — nhập thật', 'menuLegacyForReal')
    .addItem('Báo cáo mã đại sứ cũ', 'menuLegacyCodes')
    .addSeparator()
    .addItem('Khởi tạo / sửa cấu trúc sổ', 'menuSetup')
    .addItem('Cài trigger tự động', 'menuInstallTriggers')
    .addItem('Kiểm tra cấu hình', 'menuCheck')
    .addToUi();
}

function toast_(msg) { SpreadsheetApp.getActiveSpreadsheet().toast(String(msg).slice(0, 300), 'iSMART Leads', 8); }
function menuSyncNow() { toast_(syncNow()); }
function menuRecompute() { recomputeDerived(); toast_('Đã tính lại.'); }
function menuLegacyDryRun() { toast_(importLegacyDryRun()); }
function menuLegacyForReal() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Nhập dữ liệu cũ vào tab leads?', 'Các sheet cũ chỉ được đọc. Chạy lại không tạo dòng trùng.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  toast_(importLegacyForReal());
}
function menuLegacyCodes() { toast_(legacyCodeReport()); }
function menuSetup() { toast_(setupWorkbook()); }
function menuInstallTriggers() { toast_(installTriggers()); }

/** Tạo (lại) trigger: đồng bộ 5 phút/lần, tác vụ đêm 02:00, ghi người sửa override. */
function installTriggers() {
  var cfg = readConfig();
  assertEnvironment(cfg);
  var handlers = ['syncNow', 'nightly', 'stampOverride'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncNow').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('nightly').timeBased().atHour(2).everyDays(1).inTimezone('Asia/Ho_Chi_Minh').create();
  ScriptApp.newTrigger('stampOverride').forSpreadsheet(getSpreadsheet_()).onEdit().create();
  logOps('install_triggers', { ok: true }, '');
  return 'Đã cài 3 trigger.';
}

/** Installable onEdit: ai sửa attr_override_code / reason thì ghi email + thời điểm (SPEC 7.4). */
function stampOverride(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() !== TAB.LEADS || e.range.getRow() < 2) return;
  var codeCol = colIndex(LEADS_COLUMNS, 'attr_override_code') + 1;
  var reasonCol = colIndex(LEADS_COLUMNS, 'attr_override_reason') + 1;
  var byCol = colIndex(LEADS_COLUMNS, 'attr_override_by') + 1;
  var c1 = e.range.getColumn(), c2 = e.range.getLastColumn();
  if (c2 < codeCol || c1 > reasonCol) return;
  var who = (e.user && e.user.getEmail && e.user.getEmail()) || Session.getActiveUser().getEmail() || 'không xác định';
  var stamp = who + ' ' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm');
  for (var r = e.range.getRow(); r <= e.range.getLastRow(); r++) sh.getRange(r, byCol).setValue(stamp);
}

/** Kiểm tra nhanh cấu hình, không ghi gì. */
function menuCheck() {
  var cfg = readConfig();
  var msgs = [];
  try { assertEnvironment(cfg); msgs.push('Môi trường: ' + cfg.environment + ' (khớp tên file)'); } catch (e) { msgs.push('LỖI: ' + e.message); }
  msgs.push('Sites: ' + (cfg.sites || '(chưa có)'));
  msgs.push('Netlify token: ' + (PropertiesService.getScriptProperties().getProperty('NETLIFY_TOKEN') ? 'đã có' : 'CHƯA có'));
  msgs.push('Email cảnh báo: ' + (cfg.alert_emails || '(chưa có)'));
  msgs.push('Thư mục sao lưu: ' + (cfg.backup_folder_id ? 'đã có' : 'CHƯA có'));
  msgs.push('Quy tắc: ' + cfg.policy_version + ' / ' + cfg.attr_model + ' / ' + cfg.attr_window_days + ' ngày');
  msgs.push('Trigger: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
  SpreadsheetApp.getUi().alert('Kiểm tra cấu hình', msgs.join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}
