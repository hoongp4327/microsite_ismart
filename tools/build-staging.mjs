// Tạo bản dựng staging trong dist-staging/: giống hệt site/ nhưng chặn Google index.
//   node tools/build-staging.mjs
//   netlify deploy --prod --dir dist-staging --site <STAGING_SITE_ID>
// Không dùng cho production.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'site');
const OUT = path.join(ROOT, 'dist-staging');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

// Chặn index toàn bộ staging
fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(OUT, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
// Không đưa sitemap production lên staging
fs.rmSync(path.join(OUT, 'sitemap.xml'), { force: true });

console.log('Đã tạo dist-staging/ (noindex). Deploy: netlify deploy --prod --dir dist-staging --site <STAGING_SITE_ID>');
