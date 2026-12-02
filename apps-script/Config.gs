/**
 * Config.gs — đọc tab "config" và Script Properties.
 *
 * Tab config: key | value | mô tả | người duyệt | ngày duyệt
 * Script Properties (KHÔNG để trong sheet): NETLIFY_TOKEN, HOUSEHOLD_SALT
 */

var CONFIG_DEFAULTS = [
  // key, value, mô tả
  ['environment', 'staging', 'staging hoặc production. Tên file phải chứa "STAGING" khi là staging (chống ghi nhầm môi trường).'],
  ['sites', '', 'Danh sách Netlify site_id, cách nhau dấu phẩy. Chỉ site MỚI của microsite.'],
  ['watermark', '', 'Do script tự ghi: thời điểm submission mới nhất đã đồng bộ.'],
  ['policy_version', 'P1-DRAFT', 'ĐỀ XUẤT – CHỜ DUYỆT. Tăng số khi đổi bất kỳ quy tắc nào bên dưới.'],
  ['attr_model', 'first_touch', 'ĐỀ XUẤT – CHỜ DUYỆT (D2). first_touch hoặc last_touch.'],
  ['attr_window_days', '60', 'ĐỀ XUẤT – CHỜ DUYỆT (D3). Số ngày từ lần bấm link tới lúc đăng ký.'],
  ['cross_program', 'credit', 'ĐỀ XUẤT – CHỜ DUYỆT (D5). credit hoặc no_credit khi đăng ký khác chương trình của link.'],
  ['duplicate_window_days', '90', 'ĐỀ XUẤT – CHỜ DUYỆT (D7). Cùng con + cùng chương trình trong N ngày = nghi trùng.'],
  ['credit_basis', 'qualified', 'ĐỀ XUẤT – CHỜ DUYỆT (D4). Cơ sở tính quyền lợi khi có chính sách thưởng.'],
  ['netlify_retention_days', '30', 'Xoá submission trên Netlify sau N ngày kể từ khi đã vào sổ.'],
  ['min_touch_epoch', '1767225600', 'Lượt truy cập trước mốc này (01/01/2026) bị coi là không hợp lệ.'],
  ['token_expires_at', '', 'Ngày hết hạn Netlify token (YYYY-MM-DD). Cảnh báo trước 30 ngày.'],
  ['alert_emails', '', 'Email nhận cảnh báo, cách nhau dấu phẩy. Cảnh báo không chứa dữ liệu cá nhân.'],
  ['legacy_sources', '', 'Nguồn dữ liệu cũ, mỗi dòng: chương_trình|spreadsheetId|tên tab. Script CHỈ ĐỌC.'],
  ['backup_folder_id', '', 'Thư mục Google Drive chứa bản sao lưu hằng đêm (chỉ admin truy cập).'],
  ['backup_retention_days', '35', 'Giữ bản sao lưu bao nhiêu ngày.'],
  ['ops_log_retention_days', '180', 'Giữ nhật ký bao nhiêu ngày.'],
  ['silence_min_daily_avg', '3', 'Cảnh báo nếu 24 giờ không có lead mà trung bình 28 ngày trước > N lead/ngày.'],
  ['site_url', '', 'Địa chỉ website dùng để tạo link giới thiệu (staging: địa chỉ netlify.app; production: tên miền đã chốt D1).'],
  ['dashboard_url', '', 'Địa chỉ web app (…/exec) của trang xem số liệu. Điền sau khi Deploy > Web app.'],
  ['formula_guard', 'plain_text', 'plain_text (cột định dạng văn bản) hoặc apostrophe (thêm dấu \'). Đổi nếu test F08 không đạt.']
];

var POLICY_KEYS = ['policy_version', 'attr_model', 'attr_window_days', 'cross_program', 'duplicate_window_days', 'credit_basis'];

function getSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function readConfig() {
  var sh = getSpreadsheet_().getSheetByName(TAB.CONFIG);
  if (!sh) throw new Error('Chưa có tab config. Chạy "Khởi tạo sổ" trước.');
  var values = sh.getDataRange().getValues();
  var cfg = {};
  CONFIG_DEFAULTS.forEach(function (r) { cfg[r[0]] = r[1]; });
  for (var i = 1; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    if (k) cfg[k] = values[i][1] instanceof Date ? values[i][1] : String(values[i][1]);
  }
  return cfg;
}

function setConfigValue(key, value) {
  var sh = getSpreadsheet_().getSheetByName(TAB.CONFIG);
  var values = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === key) {
      sh.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sh.appendRow([key, value, '', '', '']);
}

function policyFromConfig(cfg) {
  return {
    version: cfg.policy_version,
    model: cfg.attr_model === 'last_touch' ? 'last_touch' : 'first_touch',
    window_days: Number(cfg.attr_window_days) || 60,
    cross_program: cfg.cross_program === 'no_credit' ? 'no_credit' : 'credit',
    duplicate_window_days: Number(cfg.duplicate_window_days) || 90
  };
}

/** Chặn chạy nhầm môi trường (SPEC 7.5, test F16). */
function assertEnvironment(cfg) {
  var name = getSpreadsheet_().getName();
  var isStagingFile = /STAGING/i.test(name);
  if (cfg.environment === 'production' && isStagingFile) {
    throw new Error('config.environment = production nhưng tên file có STAGING. Dừng để tránh ghi nhầm.');
  }
  if (cfg.environment !== 'production' && !isStagingFile) {
    throw new Error('config.environment = ' + cfg.environment + ' nhưng tên file không có STAGING. Dừng để tránh ghi nhầm.');
  }
}

function getSecret(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('Thiếu Script Property: ' + name);
  return v;
}

/** Hash số điện thoại để gom lead cùng hộ gia đình (không lộ số trong báo cáo). */
function householdHash(phoneE164) {
  var salt = getSecret('HOUSEHOLD_SALT');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + phoneE164, Utilities.Charset.UTF_8);
  return bytes.slice(0, 8).map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}
