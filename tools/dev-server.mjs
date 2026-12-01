// Máy chủ thử nghiệm cục bộ, không cần cài gói nào.
// - Phục vụ thư mục site/ giống Netlify (thư mục -> index.html, 404.html).
// - Giả lập Netlify Forms: POST form "lead" -> 200 và in ra màn hình; sai form-name -> 404 (như Netlify thật, C7).
// - Giả lập sự cố: đặt biến môi trường FORM_MODE=fail (luôn 503) hoặc FORM_MODE=flaky (lần đầu lỗi, lần sau ok).
// KHÔNG gửi dữ liệu đi đâu cả. Dùng: node tools/dev-server.mjs  (mặc định cổng 5500)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const PORT = Number(process.env.PORT || 5500);
const MODE = process.env.FORM_MODE || 'ok';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webm': 'video/webm', '.mp4': 'video/mp4', '.ico': 'image/x-icon',
  '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
const received = [];
let flakyCount = 0;

function send(res, status, file) {
  res.writeHead(status, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const p = new URLSearchParams(body);
      if (p.get('form-name') !== 'lead') { res.writeHead(404); return res.end('Form not found'); }
      if (MODE === 'fail' || (MODE === 'flaky' && flakyCount++ % 2 === 0)) { res.writeHead(503); return res.end('Giả lập lỗi'); }
      const rec = Object.fromEntries(p.entries());
      received.push(rec);
      console.log('[form lead] #' + received.length, JSON.stringify(rec));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><p>OK (giả lập Netlify Forms)</p>');
    });
    return;
  }
  if (url.pathname === '/__submissions') { // xem nhanh các lần gửi trong phiên thử
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(received, null, 2));
  }
  let file = path.join(SITE, decodeURIComponent(url.pathname));
  if (!file.startsWith(SITE)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (fs.existsSync(file)) return send(res, 200, file);
  return send(res, 404, path.join(SITE, '404.html'));
}).listen(PORT, () => console.log(`Microsite thử nghiệm: http://localhost:${PORT}  (FORM_MODE=${MODE})`));
