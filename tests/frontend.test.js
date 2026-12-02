// Test site/shared/referral.js và site/shared/lead-form.js (SPEC-final.md 6.1, 6.2; F01, F17–F19, F23).
const test = require('node:test');
const assert = require('node:assert/strict');
const Ref = require('../site/shared/referral.js');
const Lead = require('../site/shared/lead-form.js');

const R = Ref._;
const NOW = Date.parse('2027-03-01T03:00:00Z');

function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const loc = (path, search) => ({ pathname: path, search: search || '', origin: 'https://online.ismart.edu.vn' });

test('normalizeCode và programFromPath', () => {
  assert.equal(R.normalizeCode(' KOL008 '), 'kol008');
  assert.equal(R.normalizeCode('<script>'), '');
  assert.equal(R.normalizeCode('a'), '');
  assert.equal(R.programFromPath('/ipass/chuong-trinh/ipass-3/'), 'ipass');
  assert.equal(R.programFromPath('/'), 'hub');
  assert.equal(R.programFromPath('/khac/'), 'hub');
});

test('addTouch: giữ lượt đầu + 4 gần nhất, bỏ trùng trong 30 phút', () => {
  let list = [];
  for (let i = 0; i < 8; i++) list = R.addTouch(list, { c: 'c' + i, p: 'ipass', t: 1000 + i * 4000 });
  assert.deepEqual(list.map(t => t.c), ['c0', 'c4', 'c5', 'c6', 'c7']);
  const same = R.addTouch(list, { c: 'c7', p: 'ipass', t: 1000 + 7 * 4000 + 60 });
  assert.equal(same.length, 5);
  assert.equal(same[4].t, 1000 + 7 * 4000);
  assert.equal(R.addTouch([], { c: 'BAD CODE', p: 'ipass', t: 1 }).length, 0);
});

test('init: ghi lượt khi vào từ ngoài, KHÔNG ghi khi bấm link nội bộ', () => {
  const st = memStorage();
  const s1 = Ref.init({ location: loc('/ilead/', '?ref=t-amb1&utm_source=Zalo'), storage: st, referrer: '', now: NOW, skipDom: true });
  assert.equal(s1.touches.length, 1);
  assert.deepEqual(s1.touches[0], { c: 't-amb1', p: 'ilead', t: Math.floor(NOW / 1000), s: 'zalo' });
  // Link nội bộ còn mang ?ref (ví dụ ilead-nav.js nối tham số) -> không tạo lượt mới
  const s2 = Ref.init({ location: loc('/ilead/chuong-trinh/ilead-1/', '?ref=t-amb1'), storage: st, referrer: 'https://online.ismart.edu.vn/ilead/', now: NOW + 3600e3, skipDom: true });
  assert.equal(s2.touches.length, 1);
  // Vào lại từ Zalo với mã khác -> thêm lượt
  const s3 = Ref.init({ location: loc('/ipass/', '?ref=t-amb2'), storage: st, referrer: 'https://zalo.me/', now: NOW + 7200e3, skipDom: true });
  assert.deepEqual(s3.touches.map(t => t.c), ['t-amb1', 't-amb2']);
  assert.equal(Ref.latestCode(), 't-amb2');
});

test('init: đọc 3 khoá localStorage cũ, không sửa chúng', () => {
  const st = memStorage({ ismartIpassReferralCode: 'KOL008', ismartReferralCode: 'direct' });
  Ref.init({ location: loc('/ipass/'), storage: st, referrer: '', now: NOW, skipDom: true });
  const p = Ref.formPayload();
  assert.deepEqual(JSON.parse(p.ref_legacy), { ismartReferralCode: null, ismartIpassReferralCode: 'kol008', ismartYoungExplorersReferralCode: null });
  assert.equal(st._m.get('ismartIpassReferralCode'), 'KOL008'); // khoá cũ giữ nguyên
  assert.equal(p.ref_touches, '');
});

test('F23: localStorage bị chặn -> vẫn dùng mã trên URL hiện tại', () => {
  const s = Ref.init({ location: loc('/ipass/', '?ref=t-amb1'), storage: blocked, referrer: '', now: NOW, skipDom: true });
  assert.equal(s.touches.length, 1);
  assert.equal(Ref.formPayload().ref_url, 't-amb1');
});

test('buildPayload: đúng tên trường form "lead", cắt độ dài', () => {
  const p = Lead._.buildPayload(
    { parent_name: ' Nguyễn Văn A ', phone: '0900000001', goal: 'x'.repeat(500), __honeypot: '' },
    { leadId: 'id-1', program: 'ipass', formId: 'ipass-main', pagePath: '/ipass/', clientTs: 't', ref: { ref_touches: '[]', ref_legacy: '{}', ref_url: '' } });
  assert.equal(p.get('form-name'), 'lead');
  assert.equal(p.get('parent_name'), 'Nguyễn Văn A');
  assert.equal(p.get('goal').length, 200);
  assert.equal(p.get('consent'), 'yes');
  assert.equal(p.get('consent_version'), 'implicit-2026-12');
  for (const k of Lead._.CANONICAL_FIELDS) assert.ok(p.has(k), 'thiếu ' + k);
});

test('classify: 2xx ok, 4xx rejected, 5xx/0 retry', () => {
  assert.equal(Lead._.classify(200), 'ok');
  assert.equal(Lead._.classify(404), 'rejected'); // form chưa bật nhận diện (L28, F26)
  assert.equal(Lead._.classify(503), 'retry');
  assert.equal(Lead._.classify(429), 'retry'); // Netlify giới hạn theo IP (đo trên staging)
  assert.equal(Lead._.classify(0), 'retry');
});

test('F01/F17: lỗi mạng thì thử lại với CÙNG nội dung (cùng lead_id), rồi thành công', async () => {
  const bodies = [];
  let n = 0;
  const fakeFetch = async (url, opts) => {
    bodies.push(opts.body);
    n++;
    if (n === 1) throw new TypeError('network');
    if (n === 2) return { status: 502 };
    return { status: 200 };
  };
  const body = new URLSearchParams({ 'form-name': 'lead', lead_id: 'same-id' });
  const r = await Lead._.send(body, { fetch: fakeFetch, delays: [1, 1], sleep: () => Promise.resolve() });
  assert.equal(r, 'ok');
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every(b => b === bodies[0]));
});

test('hết lượt thử -> network; 4xx -> rejected không thử lại', async () => {
  let calls = 0;
  const down = async () => { calls++; throw new TypeError('x'); };
  assert.equal(await Lead._.send(new URLSearchParams(), { fetch: down, delays: [1, 1], sleep: () => Promise.resolve() }), 'network');
  assert.equal(calls, 3);
  calls = 0;
  const reject = async () => { calls++; return { status: 404 }; };
  assert.equal(await Lead._.send(new URLSearchParams(), { fetch: reject, delays: [1, 1], sleep: () => Promise.resolve() }), 'rejected');
  assert.equal(calls, 1);
});

test('uuid đúng định dạng v4', () => {
  assert.match(Lead._.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
