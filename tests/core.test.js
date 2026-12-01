// Test hàm thuần trong apps-script/Core.gs và Legacy.gs (SPEC-final.md mục 11: F08–F14, F21, F22).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-loader');

const G = loadGas(['Core.gs', 'Schema.gs', 'Legacy.gs']);
const DAY = 24 * 3600 * 1000;
const T0 = Date.parse('2027-03-01T03:00:00Z');
const sec = ms => Math.floor(ms / 1000);
const hash = p => 'h:' + p;
const deq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b); // đối tượng từ sandbox vm khác prototype

test('sanitizeCell: bỏ ký tự điều khiển, xuống dòng, cắt độ dài', () => {
  assert.equal(G.sanitizeCell('  a\tb\r\nc\u0007 '), 'a b c');
  assert.equal(G.sanitizeCell('x'.repeat(900), 80).length, 80);
  assert.equal(G.sanitizeCell(null), '');
});

test('guardFormula (F08): chuỗi giống công thức được thêm dấu nháy', () => {
  for (const s of ['=HYPERLINK("http://x","a")', '+1+1', '@SUM(A1)', '-2+3']) assert.equal(G.guardFormula(s), "'" + s);
  assert.equal(G.guardFormula('Nguyễn Văn A'), 'Nguyễn Văn A');
});

test('normalizePhone (F09, L13): giữ quy tắc cũ, không từ chối số lạ', () => {
  deq(G.normalizePhone('0901 234 567'), { e164: '+84901234567', flag: '' });
  deq(G.normalizePhone('+84 900 000 007'), { e164: '+84900000007', flag: '' });
  deq(G.normalizePhone('84901234567'), { e164: '+84901234567', flag: '' });
  deq(G.normalizePhone('090123456'), { e164: '+8490123456', flag: '' }); // 0 + 8 số: site cũ vẫn nhận
  deq(G.normalizePhone(901234567), { e164: '+84901234567', flag: 'recovered' }); // mất số 0 (L22)
  assert.equal(G.normalizePhone('0123456').flag, 'suspect');
  assert.equal(G.normalizePhone('').flag, 'suspect');
});

test('normalizeName: bỏ dấu, chữ thường', () => {
  assert.equal(G.normalizeName('  Nguyễn  Bảo   Châu '), 'nguyen bao chau');
  assert.equal(G.normalizeName('Đặng Đức'), 'dang duc');
});

test('classifyEnv: nhận diện trình duyệt trong app', () => {
  assert.equal(G.classifyEnv('Mozilla/5.0 (iPhone) ... Zalo iOS'), 'zalo_inapp');
  assert.equal(G.classifyEnv('Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/450]'), 'fb_inapp');
  assert.equal(G.classifyEnv('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1'), 'safari_ios');
  assert.equal(G.classifyEnv('Mozilla/5.0 (Linux; Android 14) Chrome/120'), 'android');
});

test('parseTouches (F12): lọc dữ liệu giả, giới hạn 5', () => {
  const recv = sec(T0);
  const good = { c: 't-amb1', p: 'ilead', t: recv - 3600 };
  deq(G.parseTouches(JSON.stringify([good]), recv, 0), { touches: [{ ...good, s: '' }], invalid: false });
  const r1 = G.parseTouches(JSON.stringify([good, { c: 'X Y', p: 'ilead', t: recv }, { c: 'ok-1', p: 'ilead', t: recv + 99999 }]), recv, 0);
  assert.equal(r1.touches.length, 1);
  assert.equal(r1.invalid, true);
  const many = Array.from({ length: 50 }, (_, i) => ({ c: 'c' + i, p: 'ipass', t: recv - 100 * (50 - i) }));
  const r2 = G.parseTouches(JSON.stringify(many), recv, 0);
  assert.equal(r2.invalid, true);
  assert.equal(r2.touches.length, 5);
  assert.equal(r2.touches[0].c, 'c0'); // giữ lượt đầu tiên
  assert.equal(G.parseTouches('{hỏng', recv, 0).invalid, true);
  assert.equal(G.parseTouches(JSON.stringify([{ c: 'old', p: 'ilead', t: 100 }]), recv, 1767225600).touches.length, 0);
});

test('submissionToRow: map trường Netlify, không chép IP, lead_id dự phòng', () => {
  const sub = {
    id: 'abc123', created_at: new Date(T0).toISOString(),
    data: {
      lead_id: '11111111-1111-4111-8111-111111111111', program: 'ipass', form_id: 'ipass-main', page_path: '/ipass/',
      parent_name: '=HACK()', phone: '0900000001', child_name: 'Bé', child_grade: '6', ref_touches: '[]',
      ref_legacy: '{"ismartIpassReferralCode":"kol008","ismartReferralCode":null}', ref_url: 'KOL008',
      ip: '1.2.3.4', user_agent: 'Zalo'
    }
  };
  const row = G.submissionToRow(sub, { state: 'spam', hashFn: hash, minEpoch: 0 });
  assert.equal(row.lead_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(row.capture_state, 'netlify_spam');
  assert.equal(row.phone_e164, '+84900000001');
  assert.equal(row.parent_name, '=HACK()'); // an toàn nhờ cột Plain text; chế độ apostrophe dùng guardFormula
  assert.equal(row.ref_legacy_json, '["kol008"]');
  assert.equal(row.ref_url, 'kol008');
  assert.equal(row.client_env, 'zalo_inapp');
  assert.equal(row.household_key, 'h:+84900000001');
  assert.ok(!Object.values(row).includes('1.2.3.4'), 'không được lưu IP (L29)');
  const noId = G.submissionToRow({ ...sub, data: { ...sub.data, lead_id: 'xyz', program: 'evil' } }, { state: 'verified', hashFn: hash });
  assert.equal(noId.lead_id, 'NF-abc123');
  assert.equal(noId.program, 'unknown');
});

test('computeDupStatuses (F22, F21): nhiều con, nhiều chương trình, gửi trùng', () => {
  const base = { household_key: 'h1', parent_name: 'Nguyễn Văn A' };
  const leads = [
    { ...base, lead_id: 'a', received_ms: T0, program: 'ipass', child_name: 'Bé An' },
    { ...base, lead_id: 'b', received_ms: T0 + DAY, program: 'ipass', child_name: 'Bé Bình' },
    { ...base, lead_id: 'c', received_ms: T0 + 2 * DAY, program: 'ilead', child_name: 'be an' },
    { ...base, lead_id: 'd', received_ms: T0 + 3 * DAY, program: 'ipass', child_name: 'Bé An' },
    { ...base, lead_id: 'e', received_ms: T0 + 200 * DAY, program: 'ipass', child_name: 'Bé An' },
    { ...base, lead_id: 'f', received_ms: T0 + 201 * DAY, program: 'ipass', child_name: '', child_grade: '' },
    { household_key: 'h2', parent_name: 'X', lead_id: 'g', received_ms: T0, program: 'ipass', child_name: '' },
    { household_key: '', parent_name: 'Y', lead_id: 'h', received_ms: T0, program: 'ipass', child_name: 'Z' }
  ];
  const r = G.computeDupStatuses(leads, 90);
  assert.equal(r.a.dup_status, 'unique');
  assert.equal(r.b.dup_status, 'sibling');
  assert.equal(r.c.dup_status, 'multi_program');
  deq({ ...r.d }, { dup_status: 'possible_duplicate', dup_of: 'a' });
  assert.equal(r.e.dup_status, 're_engaged');
  assert.equal(r.f.dup_status, 'needs_review');
  assert.equal(r.g.dup_status, 'unique');
  assert.equal(r.h.dup_status, 'needs_review'); // không có số điện thoại hợp lệ
});

const CODES = [
  { code: 't-amb1', match_code: 't-amb1', match_program: '', ambassador_name: 'Đại sứ A', status: 'active', valid_from: null, valid_to: null },
  { code: 't-amb2', match_code: 't-amb2', match_program: '', ambassador_name: 'Đại sứ B', status: 'active', valid_from: null, valid_to: null, ambassador_phone_e164: '+84911111111' },
  { code: 't-paused', match_code: 't-paused', match_program: '', ambassador_name: 'C', status: 'paused' },
  { code: 'kol008@ilead', match_code: 'kol008', match_program: 'ilead', ambassador_name: 'Người iLEAD', status: 'active' },
  { code: 'kol008@ipass', match_code: 'kol008', match_program: 'ipass', ambassador_name: 'Người iPASS', status: 'active' }
];
const P1 = { version: 'P1', model: 'first_touch', window_days: 60, cross_program: 'credit' };
const lead = (extra) => ({ received_ms: T0, program: 'ipass', data_source: 'live', touches: [], legacy_codes: [], ref_url: '', dup_effective: 'unique', phone_e164: '+84900000001', ...extra });

test('attribution F10 (L8): mã sai đứng trước mã đúng -> ghi cho mã đúng', () => {
  const a = G.computeAttribution(lead({ touches: [{ c: 't-khongco', p: 'ipass', t: sec(T0 - 3 * DAY) }, { c: 't-amb1', p: 'ipass', t: sec(T0 - DAY) }] }), CODES, P1);
  assert.equal(a.attr_code, 't-amb1');
  assert.equal(a.attr_reason, 'FT_IN_WINDOW');
});

test('attribution F11 (L7): first-touch hết hạn không chặn mã mới trong hạn', () => {
  const a = G.computeAttribution(lead({ touches: [{ c: 't-amb2', p: 'ipass', t: sec(T0 - 75 * DAY) }, { c: 't-amb1', p: 'ipass', t: sec(T0 - 10 * DAY) }] }), CODES, P1);
  assert.equal(a.attr_code, 't-amb1');
  const b = G.computeAttribution(lead({ touches: [{ c: 't-amb2', p: 'ipass', t: sec(T0 - 75 * DAY) }] }), CODES, P1);
  assert.equal(b.attr_reason, 'EXPIRED');
});

test('attribution: first vs last touch, xuyên chương trình, hub trung lập', () => {
  const touches = [{ c: 't-amb1', p: 'ilead', t: sec(T0 - 10 * DAY) }, { c: 't-amb2', p: 'hub', t: sec(T0 - 2 * DAY) }];
  const f = G.computeAttribution(lead({ touches }), CODES, P1);
  assert.equal(f.attr_code, 't-amb1');
  assert.equal(f.attr_cross_program, 'TRUE');
  const l = G.computeAttribution(lead({ touches }), CODES, { ...P1, model: 'last_touch' });
  assert.equal(l.attr_code, 't-amb2');
  assert.equal(l.attr_cross_program, ''); // touch từ hub không tính là khác chương trình
  const nc = G.computeAttribution(lead({ touches: touches.slice(0, 1) }), CODES, { ...P1, cross_program: 'no_credit' });
  assert.equal(nc.attr_reason, 'CROSS_PROGRAM_NO_CREDIT');
});

test('attribution: trùng, tự giới thiệu, mã tạm dừng, không mã, override', () => {
  const t = [{ c: 't-amb2', p: 'ipass', t: sec(T0 - DAY) }];
  assert.equal(G.computeAttribution(lead({ touches: t, dup_effective: 'possible_duplicate' }), CODES, P1).attr_reason, 'DUPLICATE');
  assert.equal(G.computeAttribution(lead({ touches: t, phone_e164: '+84911111111' }), CODES, P1).attr_reason, 'SELF_REFERRAL');
  assert.equal(G.computeAttribution(lead({ touches: [{ c: 't-paused', p: 'ipass', t: sec(T0) }] }), CODES, P1).attr_reason, 'INACTIVE_CODE');
  assert.equal(G.computeAttribution(lead({}), CODES, P1).attr_reason, 'NO_CODE');
  const o = G.computeAttribution(lead({ override_code: 't-amb1' }), CODES, P1);
  assert.equal(o.attr_reason, 'MANUAL');
  assert.equal(o.attr_ambassador, 'Đại sứ A');
});

test('attribution: chỉ có mã trên URL lúc gửi, hoặc chỉ có khoá localStorage cũ', () => {
  assert.equal(G.computeAttribution(lead({ ref_url: 't-amb1' }), CODES, P1).attr_reason, 'URL_ONLY');
  const lg = G.computeAttribution(lead({ legacy_codes: ['t-amb1'] }), CODES, P1);
  assert.equal(lg.attr_reason, 'LEGACY_LOCAL_NO_TIME');
});

test('attribution F14: mã cũ trùng giữa chương trình tách theo match_program', () => {
  const a = G.computeAttribution(lead({ touches: [{ c: 'kol008', p: 'ilead', t: sec(T0 - DAY) }] }), CODES, P1);
  assert.equal(a.attr_ambassador, 'Người iLEAD');
  const b = G.computeAttribution(lead({ touches: [{ c: 'kol008', p: 'ipass', t: sec(T0 - DAY) }] }), CODES, P1);
  assert.equal(b.attr_ambassador, 'Người iPASS');
  const c = G.computeAttribution(lead({ touches: [{ c: 'kol008', p: 'iglobal', t: sec(T0 - DAY) }] }), CODES, P1);
  assert.equal(c.attr_reason, 'UNKNOWN_CODE');
});

test('legacyRowToLead F13: dòng sheet cũ -> lead LEG, ghi nhận theo mã đã có', () => {
  const r = [new Date(T0), 'Phụ huynh', 901234567, 'Con', '6', 'Trường', 'Mục tiêu', 'Nhu cầu', 'KOL008',
    'https://iglobal.ismart.edu.vn/chuong-trinh/?ref=kol009&utm_source=zalo'];
  const row = G.legacyRowToLead(r, 'iglobal', 17, hash);
  assert.equal(row.lead_id, 'LEG-IGLOBAL-17');
  assert.equal(row.phone_e164, '+84901234567');
  assert.equal(row.phone_flag, 'recovered');
  assert.equal(row.ref_legacy_json, '["kol008","kol009"]');
  assert.equal(row.page_path, '/chuong-trinh/');
  assert.equal(row.data_source, 'legacy_iglobal');
  const direct = G.legacyRowToLead([new Date(T0), 'A', '0900000002', '', '', '', '', '', 'direct', ''], 'ilead', 2, hash);
  assert.equal(direct.ref_legacy_json, '');
  const att = G.computeAttribution({ ...lead({}), data_source: 'legacy_ilead', program: 'ilead', legacy_code: 'kol008' }, CODES, P1);
  assert.equal(att.attr_reason, 'LEGACY_AS_RECORDED');
  assert.equal(att.attr_ambassador, 'Người iLEAD');
  const unk = G.computeAttribution({ ...lead({}), data_source: 'legacy_ilead', program: 'ilead', legacy_code: 'zzz' }, CODES, P1);
  assert.equal(unk.attr_reason, 'LEGACY_NEEDS_REVIEW');
});

test('Schema: cột suy diễn liền khối, không trùng tên', () => {
  const cols = G.LEADS_COLUMNS;
  assert.equal(new Set(cols).size, cols.length);
  const a = cols.indexOf(G.DERIVED_FIRST), b = cols.indexOf(G.DERIVED_LAST);
  assert.ok(a > 0 && b > a && b < G.LEADS_SCRIPT_COLUMNS.length);
  assert.equal(G.colLetter(1), 'A');
  assert.equal(G.colLetter(27), 'AA');
});
