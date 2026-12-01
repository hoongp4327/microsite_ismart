// Nạp các file Apps Script (.gs) vào một sandbox Node để test hàm thuần.
// Không giả lập dịch vụ Google; chỉ dùng cho hàm không gọi SpreadsheetApp/UrlFetchApp...
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadGas(files) {
  const ctx = vm.createContext({ console, JSON, Date, Math, String, Number, Array, Object, RegExp, Error, isNaN, encodeURIComponent, decodeURIComponent });
  for (const f of files) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  return ctx;
}

module.exports = { loadGas };
