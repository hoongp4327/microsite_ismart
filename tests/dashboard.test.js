// Test số liệu trang đại sứ / trang quản lý (apps-script/Dashboard.gs).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGas } = require('./gas-loader');

const G = loadGas(['Core.gs', 'Schema.gs', 'Dashboard.gs']);
const J = x => JSON.parse(JSON.stringify(x));
const NOW = Date.parse('2027-03-15T05:00:00Z'); // 15/03/2027 12:00 giờ VN
const at = iso => Date.parse(iso);

function lead(o) {
  return Object.assign({
    lead_id: 'L' + Math.random(), received_ms: at('2027-03-10T03:00:00Z'), program: 'ilead', capture_state: 'verified',
    parent_name: 'Nguyễn Thị Lan', phone: '+84912345678', child_grade: '5',
    attr_code: '', attr_ambassador: '', attr_touch_program: '', attr_reason: 'NO_CODE', sales_status: '',
    dup_status: 'unique', dup_status_override: ''
  }, o);
}

test('isViewTokenShape: chỉ nhận 40 ký tự hex thường', () => {
  assert.equal(G.isViewTokenShape('a'.repeat(40)), true);
  assert.equal(G.isViewTokenShape('A'.repeat(40)), false);
  assert.equal(G.isViewTokenShape('a'.repeat(39)), false);
  assert.equal(G.isViewTokenShape("'; DROP"), false);
  assert.equal(G.isViewTokenShape(undefined), false);
});

test('maskPhone: giữ 4 số đầu + 3 số cuối', () => {
  assert.equal(G.maskPhone('+84912345678'), '0912 xxx 678');
  assert.equal(G.maskPhone('0912345678'), '0912 xxx 678');
  assert.equal(G.maskPhone('+8490123456'), '0901 xxx 456');
  assert.equal(G.maskPhone('12345'), 'xxx 45');
  assert.equal(G.maskPhone(''), '');
  assert.ok(!G.maskPhone('+84912345678').includes('2345'));
});

test('tháng / tuần tính theo giờ Việt Nam', () => {
  assert.equal(G.vnMonth(at('2027-02-28T18:00:00Z')), '2027-03'); // 01:00 ngày 01/03 giờ VN
  assert.equal(G.vnWeekStart(at('2027-03-15T05:00:00Z')), '2027-03-15'); // thứ Hai
  assert.equal(G.vnWeekStart(at('2027-03-14T18:00:00Z')), '2027-03-15'); // 01:00 thứ Hai giờ VN
  assert.deepEqual(J(G.lastMonths(NOW, 3)), ['2027-01', '2027-02', '2027-03']);
});

test('leadMatchesCodes: khớp mã + chương trình (rỗng = mọi chương trình)', () => {
  const l = lead({ attr_code: 'kol008', attr_touch_program: 'ipass', program: 'ipass' });
  assert.equal(G.leadMatchesCodes(l, [{ match_code: 'kol008', match_program: '' }]), true);
  assert.equal(G.leadMatchesCodes(l, [{ match_code: 'kol008', match_program: 'ilead' }]), false);
  assert.equal(G.leadMatchesCodes(l, [{ match_code: 'kol008', match_program: 'ipass' }]), true);
  // MANUAL: không có chương trình của lượt bấm -> dùng chương trình của lead
  assert.equal(G.leadMatchesCodes(lead({ attr_code: 'kol008', program: 'ilead' }), [{ match_code: 'kol008', match_program: 'ilead' }]), true);
});

test('trang đại sứ: chỉ lead được ghi nhận của mã mình, che số, bỏ spam', () => {
  const leads = [
    lead({ attr_code: 't-amb1', attr_touch_program: 'ilead', attr_reason: 'FT_IN_WINDOW', sales_status: 'enrolled' }),
    lead({ attr_code: 't-amb1', attr_touch_program: 'ipass', program: 'ipass', attr_reason: 'FT_IN_WINDOW', received_ms: at('2027-02-02T03:00:00Z') }),
    lead({ attr_code: 't-amb1', attr_reason: 'DUPLICATE' }),               // không được ghi nhận
    lead({ attr_code: 't-amb1', attr_reason: 'FT_IN_WINDOW', capture_state: 'netlify_spam' }), // spam
    lead({ attr_code: 't-amb2', attr_reason: 'FT_IN_WINDOW', parent_name: 'Người Khác' }),     // đại sứ khác
    lead({ attr_code: 't-amb1', attr_reason: 'MANUAL', program: 'iglobal', parent_name: 'Trần Văn B', phone: '0987654321' })
  ];
  const v = J(G.buildAmbassadorView(leads, { label: 'Đại sứ thử 1' }, [{ match_code: 't-amb1', match_program: '' }], NOW));
  assert.equal(v.total, 3);
  assert.equal(v.this_month, 2);
  assert.equal(v.prev_month, 1);
  assert.equal(v.enrolled, 1);
  assert.ok(!v.leads.some(l => l.parent_name === 'Người Khác'));
  assert.deepEqual(v.leads.map(l => l.phone).sort(), ['0912 xxx 678', '0912 xxx 678', '0987 xxx 321']);
  assert.ok(!JSON.stringify(v).includes('+849'), 'không lộ số đầy đủ');
  assert.deepEqual(v.by_status.find(s => s[0] === 'new'), ['new', 2]);
});

test('trang quản lý: không chứa tên / số điện thoại; đếm nguồn, xếp hạng, sức khoẻ', () => {
  const leads = [
    lead({ attr_code: 't-amb1', attr_ambassador: 'Đại sứ A', attr_reason: 'FT_IN_WINDOW', sales_status: 'enrolled' }),
    lead({ attr_code: 't-amb1', attr_ambassador: 'Đại sứ A', attr_reason: 'FT_IN_WINDOW' }),
    lead({ attr_code: 't-amb2', attr_ambassador: 'Đại sứ B', attr_reason: 'URL_ONLY', program: 'ipass' }),
    lead({ attr_code: 'xx', attr_reason: 'UNKNOWN_CODE', dup_status: 'possible_duplicate' }),
    lead({ attr_reason: 'NO_CODE', received_ms: at('2027-02-10T03:00:00Z') }),
    lead({ capture_state: 'netlify_spam' })
  ];
  const v0 = J(G.buildManagerView(leads.concat([lead({ attr_reason: '' })]), NOW, {}));
  assert.equal(v0.source.pending, 1, 'lead chưa tính đại sứ không bị coi là tự tìm đến');
  const v = J(G.buildManagerView(leads, NOW, { last_sync_at: NOW - 60000 }));
  const s = JSON.stringify(v);
  assert.ok(!s.includes('Nguyễn') && !s.includes('912345'), 'không có dữ liệu cá nhân');
  assert.equal(v.total, 5);
  assert.equal(v.this_month, 4);
  assert.equal(v.prev_month, 1);
  assert.deepEqual(v.source, { ambassador: 3, review: 1, none: 1, pending: 0 });
  assert.equal(v.ambassador_share, 60);
  assert.deepEqual(v.leaderboard.map(a => [a.name, a.total, a.enrolled]), [['Đại sứ A', 2, 1], ['Đại sứ B', 1, 0]]);
  assert.equal(v.health.spam, 1);
  assert.equal(v.health.possible_duplicate, 1);
  const march = v.by_month_program.find(r => r[0] === '2027-03')[1];
  assert.equal(march[v.programs.indexOf('ilead')], 3);
});

test('bộ link đại sứ: mã hợp lệ giống referral.js, link theo chương trình, tin nhắn mẫu', () => {
  const ref = require('../site/shared/referral.js');
  for (const c of ['lan-nguyen', 'kol015', 't-amb1', 'Lan Nguyen', 'kol008@ilead', 'a', 'lan.nguyen']) {
    assert.equal(G.isValidRefCode(c), ref._.normalizeCode(c) === c, c);
  }
  const all = J(G.buildReferralLinks('https://online.ismart.edu.vn/', 'lan-nguyen', ''));
  assert.deepEqual(all.map(l => l.url), [
    'https://online.ismart.edu.vn/?ref=lan-nguyen', 'https://online.ismart.edu.vn/ilead/?ref=lan-nguyen',
    'https://online.ismart.edu.vn/ipass/?ref=lan-nguyen', 'https://online.ismart.edu.vn/iglobal/?ref=lan-nguyen']);
  const one = J(G.buildReferralLinks('https://x.test', 'kol008', 'ipass'));
  assert.deepEqual(one.map(l => l.url), ['https://x.test/ipass/?ref=kol008']);
  const msg = G.buildAmbassadorMessage('chị Lan', all[2], 'https://script.google.com/x/exec?k=abc');
  assert.ok(msg.includes('https://online.ismart.edu.vn/ipass/?ref=lan-nguyen'));
  assert.ok(msg.includes('exec?k=abc') && msg.includes('không chia sẻ'));
  assert.ok(!G.buildAmbassadorMessage('', all[0], '').includes('Link xem kết quả'));
});

test('tiêu đề tiếng Việt: đủ nhãn, không trùng trong một tab, ghi chú có tên kỹ thuật; tình trạng tiếng Việt', () => {
  const S = G;
  for (const [tab, cols] of [['leads', S.LEADS_COLUMNS], ['codes', S.CODES_COLUMNS]]) {
    const labels = J(S.columnLabels(cols, tab));
    assert.equal(labels.length, cols.length);
    assert.equal(new Set(labels).size, labels.length, tab + ': nhãn trùng');
    const notes = J(S.columnNotes(cols, tab));
    cols.forEach((c, i) => { if (labels[i] !== c) assert.ok(notes[i].includes('(tên kỹ thuật: ' + c + ')'), c); });
  }
  const vl = ['label', 'codes', 'token', 'status', 'created_at', 'created_by', 'last_viewed_at', 'view_count'];
  assert.ok(J(S.columnNotes(vl, 'view_links'))[3].includes('revoked'));
  assert.equal(S.salesStatusKey('Đã liên hệ'), 'contacted');
  assert.equal(S.salesStatusKey(' đã đăng ký học '), 'enrolled');
  assert.equal(S.salesStatusKey('enrolled'), 'enrolled');
  assert.equal(S.salesStatusKey(''), 'new');
  const v = J(G.buildAmbassadorView([{ lead_id: 'a', received_ms: NOW, program: 'ilead', capture_state: 'verified', attr_code: 'x', attr_reason: 'MANUAL', sales_status: 'Đã đăng ký học' }], {}, [{ match_code: 'x', match_program: '' }], NOW));
  assert.equal(v.enrolled, 1);
});
