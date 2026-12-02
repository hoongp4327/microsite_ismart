/**
 * Schema.gs — tên tab và thứ tự cột. Sửa ở đây là đủ, các file khác đọc theo tên cột.
 * Đặc tả: SPEC-final.md mục 6.5.
 */

var TAB = {
  LEADS: 'leads',
  CODES: 'codes',
  CONFIG: 'config',
  LEDGER: 'sync_ledger',
  OPS_LOG: 'ops_log',
  LEGACY_PREVIEW: 'legacy_preview',
  LEGACY_CODES: 'legacy_codes_report',
  REPORT: 'report'
};

/** Cột do script ghi (bị khoá với người dùng). Thứ tự = thứ tự trên sheet. */
var LEADS_SCRIPT_COLUMNS = [
  'lead_id', 'submission_id', 'received_at', 'data_source', 'capture_state',
  'program', 'form_id', 'page_path',
  'parent_name', 'phone_raw', 'phone_e164', 'phone_flag', 'child_name', 'child_grade', 'school', 'goal', 'request_type',
  'referrer_declared', 'consent_version',
  'ref_touches_json', 'ref_legacy_json', 'ref_url', 'touches_invalid', 'client_env',
  // --- cột suy diễn, tính lại mỗi đêm ---
  'household_key', 'dup_status', 'dup_of',
  'attr_code', 'attr_ambassador', 'attr_touch_program', 'attr_reason', 'attr_cross_program',
  'attr_policy_version', 'attr_computed_at', 'attr_locked',
  'schema_version'
];

/** Cột Sales / Marketing được sửa tay. */
var LEADS_MANUAL_COLUMNS = [
  'sales_status', 'owner', 'sales_note', 'dup_status_override',
  'attr_override_code', 'attr_override_reason', 'attr_override_by'
];

var LEADS_COLUMNS = LEADS_SCRIPT_COLUMNS.concat(LEADS_MANUAL_COLUMNS);

/** Khối cột suy diễn (liền nhau) — nightly chỉ ghi lại khối này. */
var DERIVED_FIRST = 'household_key';
var DERIVED_LAST = 'attr_locked';

/** Cột dạng ngày giờ; các cột còn lại định dạng Plain text để chặn công thức và giữ số 0 đầu. */
var DATE_COLUMNS = ['received_at', 'attr_computed_at'];

var SALES_STATUS = ['new', 'contacted', 'qualified', 'enrolled', 'lost', 'invalid'];
/** Giá trị Sales chọn trong danh sách thả xuống (cùng thứ tự với SALES_STATUS). */
var SALES_STATUS_VI = ['Mới', 'Đã liên hệ', 'Có nhu cầu', 'Đã đăng ký học', 'Không thành công', 'Không hợp lệ'];

/** "Đã liên hệ" | "contacted" -> "contacted"; giá trị lạ hoặc trống -> "new". */
function salesStatusKey(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if (SALES_STATUS.indexOf(s) >= 0) return s;
  for (var i = 0; i < SALES_STATUS_VI.length; i++) if (SALES_STATUS_VI[i].toLowerCase() === s) return SALES_STATUS[i];
  return 'new';
}

/**
 * Tiêu đề tiếng Việt + ghi chú (hiện khi rê chuột vào ô tiêu đề) cho người dùng Sheets.
 * Code đọc cột theo VỊ TRÍ (thứ tự trong *_COLUMNS), không theo chữ tiêu đề, nên đổi chữ ở đây không ảnh hưởng dữ liệu.
 * Cột không có trong bảng này giữ tên kỹ thuật.
 */
var COLUMN_LABELS = {
  // ---- leads ----
  lead_id: ['Mã lead', 'Mã riêng của mỗi lượt đăng ký, hệ thống tự tạo.'],
  submission_id: ['Mã Netlify', 'Mã lượt gửi trên Netlify, dùng để đối chiếu.'],
  received_at: ['Thời điểm gửi', 'Lúc phụ huynh bấm gửi form (giờ Việt Nam).'],
  data_source: ['Nguồn dữ liệu', 'netlify = form mới · legacy_ilead / legacy_ipass / legacy_iglobal = nhập từ sheet cũ.'],
  capture_state: ['Trạng thái nhận', 'verified = hợp lệ · netlify_spam = bị bộ lọc spam chặn (vẫn lưu, cần xem nhanh) · legacy = dữ liệu cũ.'],
  program: ['Chương trình', 'ilead / ipass / iglobal.'],
  form_id: ['Mã form', 'Form nào trên trang đã gửi lead.'],
  page_path: ['Trang gửi form', 'Đường dẫn trang lúc gửi.'],
  parent_name: ['Tên phụ huynh', ''],
  phone_raw: ['SĐT gốc', 'Số điện thoại đúng như phụ huynh gõ.'],
  phone_e164: ['SĐT chuẩn', 'Dạng +84…, dùng để gọi và để xét trùng.'],
  phone_flag: ['Cảnh báo SĐT', 'Trống = bình thường · suspect = số lạ, cần kiểm tra · recovered = số bị mất số 0 đầu, đã khôi phục.'],
  child_name: ['Tên con', ''],
  child_grade: ['Lớp', ''],
  school: ['Trường', ''],
  goal: ['Mục tiêu', ''],
  request_type: ['Nhu cầu', 'Loại yêu cầu phụ huynh chọn trên form.'],
  referrer_declared: ['Người giới thiệu (tự khai)', 'Ô phụ huynh tự ghi trên form. Dùng để đối chiếu khi lead không có mã đại sứ.'],
  consent_version: ['Phiên bản đồng ý', 'Phiên bản thông báo xử lý dữ liệu phụ huynh đã đồng ý.'],
  ref_touches_json: ['Lượt bấm link (kỹ thuật)', 'Lịch sử mã đại sứ trình duyệt ghi lại. Không cần đọc.'],
  ref_legacy_json: ['Mã cũ (kỹ thuật)', 'Mã đại sứ từ site cũ còn trong trình duyệt. Không cần đọc.'],
  ref_url: ['Mã trên link lúc gửi', 'Mã ?ref= có trên địa chỉ trang đúng lúc gửi form.'],
  touches_invalid: ['Lượt bấm lỗi', 'Số lượt bấm bị loại vì sai định dạng / sai thời gian.'],
  client_env: ['Thiết bị / trình duyệt', 'Ví dụ: safari_ios, chrome_android, fb_inapp (trong Facebook), zalo_inapp (trong Zalo), desktop_other.'],
  household_key: ['Mã hộ gia đình', 'Mã hoá từ số điện thoại để xét trùng. Không phải số điện thoại.'],
  dup_status: ['Kết luận trùng', 'unique = lead mới · sibling = cùng phụ huynh, con khác · multi_program = cùng con, chương trình khác · possible_duplicate = nghi trùng, KHÔNG gọi lặp · re_engaged = quay lại sau 90 ngày · needs_review = xem tay.'],
  dup_of: ['Trùng với lead', 'Mã lead gốc mà lead này bị coi là trùng.'],
  attr_code: ['Mã đại sứ ghi nhận', ''],
  attr_ambassador: ['Đại sứ ghi nhận', 'Tên đại sứ được tính cho lead này.'],
  attr_touch_program: ['Chương trình của link bấm', ''],
  attr_reason: ['Lý do ghi nhận', 'ĐƯỢC TÍNH cho đại sứ: FT_IN_WINDOW, LT_IN_WINDOW, URL_ONLY, MANUAL (gán tay), LEGACY_… · KHÔNG tính: NO_CODE (tự tìm đến), EXPIRED (link quá hạn), UNKNOWN_CODE (mã lạ), INACTIVE_CODE (mã đã dừng), DUPLICATE (trùng), SELF_REFERRAL (tự giới thiệu), CROSS_PROGRAM_NO_CREDIT, NEEDS_REVIEW (xem tay).'],
  attr_cross_program: ['Khác chương trình', 'TRUE = bấm link chương trình này nhưng đăng ký chương trình khác.'],
  attr_policy_version: ['Phiên bản quy tắc', 'Quy tắc trong tab config đã dùng để tính.'],
  attr_computed_at: ['Tính lúc', 'Lần tính đại sứ gần nhất.'],
  attr_locked: ['Khoá ghi nhận', 'TRUE = không tính lại (dữ liệu cũ giữ nguyên như đã ghi).'],
  schema_version: ['Phiên bản cấu trúc', 'Kỹ thuật.'],
  sales_status: ['Tình trạng tư vấn', 'SALES ĐIỀN. Chọn trong danh sách: Mới / Đã liên hệ / Có nhu cầu / Đã đăng ký học / Không thành công / Không hợp lệ.'],
  owner: ['Người phụ trách', 'SALES ĐIỀN. Ai đang chăm sóc lead này.'],
  sales_note: ['Ghi chú Sales', 'SALES ĐIỀN.'],
  dup_status_override: ['Sửa kết luận trùng', 'MARKETING ĐIỀN, chỉ khi máy đoán sai. Chọn giá trị giống cột "Kết luận trùng".'],
  attr_override_code: ['Gán đại sứ (mã)', 'MARKETING ĐIỀN. Mã đại sứ đúng để gán lead này cho họ. Sau đó bấm menu "Tính lại".'],
  attr_override_reason: ['Lý do gán tay', 'MARKETING ĐIỀN. Ví dụ: phụ huynh khai người giới thiệu là chị Lan.'],
  attr_override_by: ['Người gán (tự ghi)', 'Hệ thống tự ghi email + thời điểm người sửa 2 cột gán tay.'],
  // ---- codes ----
  code: ['Mã (khoá)', 'Chữ thường, không trùng. Mã cũ bị trùng giữa các chương trình viết dạng kol008@ilead.'],
  match_code: ['Mã trên link', 'Mã thật trên link ?ref=. Bỏ trống = giống cột "Mã (khoá)". Chỉ chữ thường không dấu, số, - và _.'],
  match_program: ['Chỉ áp dụng cho', 'Trống = mọi chương trình · ilead / ipass / iglobal = chỉ chương trình đó.'],
  ambassador_name: ['Tên đại sứ', ''],
  manager: ['Người quản lý', 'Người phụ trách đại sứ này.'],
  status: ['Trạng thái', 'active = đang chạy · paused = tạm dừng (trong lúc dừng, cả lead cũ cũng không tính) · ended = kết thúc (điền "Đến ngày" để giữ lead cũ). Không xoá dòng.'],
  valid_from: ['Từ ngày', 'Ngày bắt đầu tính (YYYY-MM-DD). Trống = không giới hạn.'],
  valid_to: ['Đến ngày', 'Ngày cuối cùng được tính (YYYY-MM-DD). Trống = không giới hạn.'],
  origin: ['Nguồn mã', 'new = đại sứ mới · legacy = từ site cũ · test = mã thử (bắt đầu bằng t-, chỉ dùng ở STAGING).'],
  ambassador_phone_e164: ['SĐT đại sứ', 'Để phát hiện đại sứ tự giới thiệu chính mình.'],
  note: ['Ghi chú', ''],
  // ---- view_links ----
  label: ['Dành cho', 'Tên người nhận link.'],
  codes: ['Mã đại sứ', 'Mã ở tab codes (nhiều mã cách nhau dấu phẩy) · * = trang tổng hợp cho quản lý.'],
  token: ['Khoá link (bí mật)', 'Phần cuối của link xem. Không gửi lẻ khoá này cho ai.'],
  created_at: ['Tạo lúc', ''],
  created_by: ['Người tạo', ''],
  last_viewed_at: ['Xem gần nhất', ''],
  view_count: ['Số lượt xem', 'Tăng bất thường = link có thể bị chuyển tiếp → đổi link.']
};

/** Cột trùng tên ở tab khác nghĩa. */
var COLUMN_LABELS_BY_TAB = {
  view_links: { status: ['Trạng thái', 'active = link đang chạy · revoked = đã thu hồi, link chết ngay.'] }
};

function columnLabel_(c, tab) {
  return (COLUMN_LABELS_BY_TAB[tab] && COLUMN_LABELS_BY_TAB[tab][c]) || COLUMN_LABELS[c];
}

/** Tiêu đề hiển thị cho một danh sách cột. */
function columnLabels(columns, tab) {
  return columns.map(function (c) { var d = columnLabel_(c, tab); return d ? d[0] : c; });
}

/** Ghi chú ô tiêu đề: giải thích + tên kỹ thuật. */
function columnNotes(columns, tab) {
  return columns.map(function (c) {
    var d = columnLabel_(c, tab);
    return d ? (d[1] ? d[1] + '\n\n' : '') + '(tên kỹ thuật: ' + c + ')' : '';
  });
}
var DUP_STATUS = ['unique', 'possible_duplicate', 'sibling', 'multi_program', 're_engaged', 'needs_review'];

var CODES_COLUMNS = [
  'code', 'match_code', 'match_program', 'ambassador_name', 'manager', 'status',
  'valid_from', 'valid_to', 'origin', 'ambassador_phone_e164', 'note'
];

var LEDGER_COLUMNS = ['submission_id', 'lead_id', 'action', 'site_id', 'synced_at', 'netlify_deleted_at'];
var OPS_LOG_COLUMNS = ['at', 'job', 'counts_json', 'error'];

var SCHEMA_VERSION = '2';

function colIndex(columns, name) {
  var i = columns.indexOf(name);
  if (i < 0) throw new Error('Không có cột: ' + name);
  return i;
}

/** Chữ cái cột A1 (1 -> A, 27 -> AA). */
function colLetter(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

if (typeof module !== 'undefined') {
  module.exports = {
    TAB: TAB, LEADS_COLUMNS: LEADS_COLUMNS, LEADS_SCRIPT_COLUMNS: LEADS_SCRIPT_COLUMNS,
    LEADS_MANUAL_COLUMNS: LEADS_MANUAL_COLUMNS, CODES_COLUMNS: CODES_COLUMNS, LEDGER_COLUMNS: LEDGER_COLUMNS,
    DERIVED_FIRST: DERIVED_FIRST, DERIVED_LAST: DERIVED_LAST, colIndex: colIndex, colLetter: colLetter,
    columnLabels: columnLabels, columnNotes: columnNotes, salesStatusKey: salesStatusKey, SALES_STATUS_VI: SALES_STATUS_VI
  };
}
