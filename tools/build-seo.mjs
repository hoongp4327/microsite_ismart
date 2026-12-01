// Cập nhật canonical, og:url, các URL tuyệt đối trỏ host cũ, sitemap.xml và robots.txt
// theo site.config.json. Chạy lại bao nhiêu lần cũng được (idempotent).
//   node tools/build-seo.mjs          -> ghi file
//   node tools/build-seo.mjs --check  -> chỉ kiểm tra, báo lỗi nếu còn host cũ (dùng trong test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const CONFIG_PATH = path.join(ROOT, 'site.config.json');
const CHECK = process.argv.includes('--check');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const siteUrl = String(config.siteUrl || '').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(siteUrl)) throw new Error('siteUrl không hợp lệ: ' + siteUrl);

// Host cũ -> tiền tố đường dẫn trong microsite. Thêm host vào đây nếu phát hiện thêm.
const HOST_MAP = [
  ['https://hoongp4327.github.io/iPass-ismart', '/ipass'],
  ['https://ilead-ismart.netlify.app', '/ilead'],
  ['https://ileadonline.ismart.edu.vn', '/ilead'],
  ['https://ipass.ismart.edu.vn', '/ipass'],
  ['https://iglobal.ismart.edu.vn', '/iglobal'],
  ['https://online.ismart.edu.vn', '']
];
if (config.appliedSiteUrl && config.appliedSiteUrl !== siteUrl) HOST_MAP.push([config.appliedSiteUrl, '']);

// Trang không đưa vào sitemap / không đặt canonical
const EXCLUDE = [/^forms\//, /^ilead\/uploads\//, /404\.html$/];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

function pageUrl(rel) {
  const p = rel.replace(/\\/g, '/').replace(/index\.html$/, '');
  return siteUrl + '/' + p;
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

const pages = walk(SITE).filter(f => f.endsWith('.html')).map(f => path.relative(SITE, f).replace(/\\/g, '/'));
const problems = [];
const sitemapUrls = [];

for (const rel of pages) {
  const file = path.join(SITE, rel);
  let html = fs.readFileSync(file, 'utf8');
  const before = html;

  // 1. Đổi mọi URL tuyệt đối của host cũ sang microsite (giữ phần đường dẫn phía sau)
  for (const [oldBase, prefix] of HOST_MAP) {
    html = html.replace(new RegExp(escapeRe(oldBase) + '(?=[/"\'\\s<])', 'g'), siteUrl + prefix);
  }
  // Dòng hiển thị tên miền trên thẻ chương trình ở hub
  html = html.replace(/(<span class="prog-card__domain">)(ileadonline|ipass|iglobal)\.ismart\.edu\.vn(<\/span>)/g,
    (m, a, sub, b) => a + siteUrl.replace(/^https:\/\//, '') + '/' + (sub === 'ileadonline' ? 'ilead' : sub) + b);

  if (!EXCLUDE.some(re => re.test(rel))) {
    const url = pageUrl(rel);
    sitemapUrls.push(url);
    // 2. canonical: thay nếu có, chèn nếu chưa có
    if (/<link rel="canonical"[^>]*>/.test(html)) {
      html = html.replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}">`);
    } else {
      html = html.replace('</head>', `<link rel="canonical" href="${url}">\n</head>`);
    }
    // 3. og:url
    html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`);
  }

  for (const [oldBase] of HOST_MAP.slice(0, 5)) {
    if (html.includes(oldBase)) problems.push(`${rel}: còn ${oldBase}`);
  }
  if (html !== before) {
    if (CHECK) problems.push(`${rel}: chưa chạy build-seo`);
    else fs.writeFileSync(file, html);
  }
}

const today = new Date().toISOString().slice(0, 10);
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemapUrls.sort().map(u => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>`).join('\n') + '\n</urlset>\n';
const robots = `User-agent: *\nAllow: /\nDisallow: /forms/\n\nSitemap: ${siteUrl}/sitemap.xml\n`;

if (CHECK) {
  const sm = fs.existsSync(path.join(SITE, 'sitemap.xml')) ? fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8') : '';
  for (const u of sitemapUrls) if (!sm.includes(`<loc>${u}</loc>`)) problems.push('sitemap.xml thiếu ' + u);
  const rb = fs.existsSync(path.join(SITE, 'robots.txt')) ? fs.readFileSync(path.join(SITE, 'robots.txt'), 'utf8') : '';
  if (rb !== robots) problems.push('robots.txt chưa cập nhật');
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`SEO OK: ${sitemapUrls.length} trang, ${siteUrl}`);
} else {
  fs.writeFileSync(path.join(SITE, 'sitemap.xml'), sitemap);
  fs.writeFileSync(path.join(SITE, 'robots.txt'), robots);
  config.appliedSiteUrl = siteUrl;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
  if (problems.length) console.warn('Cảnh báo:\n' + problems.join('\n'));
  console.log(`Đã cập nhật ${pages.length} file HTML, sitemap ${sitemapUrls.length} URL, siteUrl=${siteUrl}`);
}
