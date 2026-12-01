/**
 * Alerts.gs — nhật ký vận hành và email cảnh báo.
 * KHÔNG đưa dữ liệu cá nhân (tên, số điện thoại) vào nhật ký hay email.
 */

function logOps(job, counts, error) {
  try {
    var sh = getSpreadsheet_().getSheetByName(TAB.OPS_LOG);
    if (sh) sh.appendRow([new Date(), job, JSON.stringify(counts || {}), String(error || '').slice(0, 500)]);
  } catch (e) {
    console.error('Không ghi được ops_log: ' + e.message);
  }
}

/** Gửi email cảnh báo; cùng một tiêu đề chỉ gửi lại sau `quietHours` giờ (mặc định 6). */
function alert_(subject, body, quietHours) {
  try {
    var cfg = readConfig();
    var to = String(cfg.alert_emails || '').trim();
    var cache = CacheService.getScriptCache();
    var key = 'alert_' + Utilities.base64EncodeWebSafe(subject).slice(0, 200);
    if (cache.get(key)) return;
    cache.put(key, '1', Math.min((quietHours || 6) * 3600, 21600));
    logOps('alert', { subject: subject }, '');
    if (!to) return;
    var ss = getSpreadsheet_();
    MailApp.sendEmail(to, '[iSMART Leads][' + cfg.environment + '] ' + subject,
      body + '\n\nSổ: ' + ss.getUrl() + '\nHướng dẫn xử lý: docs/RUNBOOK.md trong repo microsite_ismart.');
  } catch (e) {
    console.error('Không gửi được cảnh báo: ' + e.message);
  }
}
