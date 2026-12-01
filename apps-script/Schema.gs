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
    DERIVED_FIRST: DERIVED_FIRST, DERIVED_LAST: DERIVED_LAST, colIndex: colIndex, colLetter: colLetter
  };
}
