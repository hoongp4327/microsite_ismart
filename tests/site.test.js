// Kiểm tra tĩnh toàn bộ site/: mọi trang nạp referral.js, không còn endpoint cũ,
// form khai báo đủ trường, các adapter trỏ đúng tên ô trên trang, SEO đã cập nhật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Lead = require('../site/shared/lead-form.js');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const read = rel => fs.readFileSync(path.join(SITE, rel), 'utf8');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
const files = walk(SITE).map(f => path.relative(SITE, f).replace(/\\/g, '/'));
const pages = files.filter(f => f.endsWith('.html') && !f.startsWith('forms/'));

test('mọi trang nạp shared/referral.js đúng một lần, đường dẫn trỏ tới file có thật', () => {
  for (const p of pages) {
    const html = read(p);
    const m = html.match(/<script src="([^"]*shared\/referral\.js)"><\/script>/g) || [];
    assert.equal(m.length, 1, p);
    const src = /src="([^"]*)"/.exec(m[0])[1];
    const target = src.startsWith('/') ? path.join(SITE, src) : path.join(SITE, path.dirname(p), src);
    assert.ok(fs.existsSync(target), p + ' -> ' + src);
  }
});

test('không còn endpoint Apps Script cũ, no-cors hay khoá ref cũ được GHI', () => {
  for (const f of files.filter(f => /\.(html|js)$/.test(f))) {
    const s = read(f);
    assert.ok(!s.includes('script.google.com'), f);
    assert.ok(!/mode:\s*'no-cors'/.test(s), f);
    assert.ok(!/localStorage\.setItem\(\s*(REF_KEY|REF_STORAGE_KEY)/.test(s), f);
  }
});

test('form khai báo (forms/lead-registry.html) có đủ mọi trường lead-form.js gửi', () => {
  const html = read('forms/lead-registry.html');
  assert.match(html, /<form name="lead"[^>]*data-netlify="true"[^>]*netlify-honeypot="bot-field"/);
  const sent = ['bot-field', 'lead_id', 'program', 'form_id', 'page_path', 'consent', 'consent_version', 'client_ts',
    'ref_touches', 'ref_legacy', 'ref_url'].concat(Lead._.CANONICAL_FIELDS);
  for (const name of sent) assert.match(html, new RegExp('name="' + name + '"'), name);
});

const ADAPTERS = [
  { page: 'ipass/index.html', adapter: 'ipass/js/form.js', formId: 'ipassForm' },
  { page: 'ilead/index.html', adapter: 'ilead/uploads/young-form.js', formId: 'youngExplorersForm' },
  { page: 'iglobal/index.html', adapter: 'iglobal/index.html', formId: 'signupForm' }
];

test('mỗi adapter trỏ tới tên ô có thật trong form của trang', () => {
  for (const a of ADAPTERS) {
    const html = read(a.page);
    const src = read(a.adapter);
    const start = html.indexOf('id="' + a.formId + '"');
    assert.ok(start > 0, a.page + ' thiếu form ' + a.formId);
    const formHtml = html.slice(start, html.indexOf('</form>', start));
    const block = /fields:\s*\{([\s\S]*?)\}/.exec(src)[1];
    const names = [...block.matchAll(/:\s*'([A-Za-z]+)'/g)].map(m => m[1]);
    assert.equal(names.length, 8, a.adapter);
    for (const n of names) assert.match(formHtml, new RegExp('name="' + n + '"'), `${a.page}: thiếu ô name="${n}"`);
    assert.match(formHtml, /name="website"/, a.page + ': thiếu honeypot');
    assert.ok(html.includes('shared/lead-form.js'), a.page + ' chưa nạp lead-form.js');
  }
});

test('hub: link chương trình là link nội bộ; chỉ link Tiếng Trung mang mã đi', () => {
  const html = read('index.html');
  assert.ok(!/href="https:\/\/(ileadonline|ipass|iglobal)\.ismart\.edu\.vn/.test(html));
  for (const p of ['ilead', 'ipass', 'iglobal']) assert.match(html, new RegExp('href="' + p + '/" data-track="program_click"'));
  const chinese = html.match(/<a [^>]*chinese\.ismart\.edu\.vn[^>]*>/g) || [];
  assert.ok(chinese.length >= 1 && chinese.every(a => a.includes('data-ref-passthrough')));
});

test('SEO: canonical/sitemap/robots khớp site.config.json', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-seo.mjs'), '--check'], { encoding: 'utf8' });
  assert.match(out, /SEO OK/);
});

test('không có file lớn hơn 25 MB (giới hạn đẩy lên GitHub qua web)', () => {
  for (const f of files) assert.ok(fs.statSync(path.join(SITE, f)).size < 25 * 1024 * 1024, f);
});

test('3 form: method=post và nút gửi bị khoá sẵn tới khi JS gắn xử lý (tránh gửi kiểu GET làm lộ dữ liệu)', () => {
  for (const a of ADAPTERS) {
    const html = read(a.page);
    const start = html.indexOf('id="' + a.formId + '"');
    const openTag = html.slice(html.lastIndexOf('<form', start), html.indexOf('>', start) + 1);
    assert.match(openTag, /method="post"/, a.page);
    const formHtml = html.slice(start, html.indexOf('</form>', start));
    assert.match(formHtml, /<button[^>]*type="submit"[^>]*disabled/, a.page);
  }
});
