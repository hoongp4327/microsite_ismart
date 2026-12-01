/**
 * Netlify.gs — gọi Netlify REST API (không dùng `netlify api` vì CLI bỏ qua tham số state, SPEC C8).
 * Token: Script Property NETLIFY_TOKEN (Personal access token, tạo dưới tài khoản tổ chức, có ngày hết hạn).
 */

var NETLIFY_API = 'https://api.netlify.com/api/v1';

function netlifyFetch_(path, method) {
  var res = UrlFetchApp.fetch(NETLIFY_API + path, {
    method: method || 'get',
    headers: { Authorization: 'Bearer ' + getSecret('NETLIFY_TOKEN') },
    muteHttpExceptions: true,
    followRedirects: true
  });
  var code = res.getResponseCode();
  if (code === 401 || code === 403) {
    var err = new Error('Netlify từ chối token (HTTP ' + code + '). Token có thể đã hết hạn hoặc bị thu hồi.');
    err.authError = true;
    throw err;
  }
  if (code >= 300) throw new Error('Netlify API lỗi HTTP ' + code + ' tại ' + path);
  var text = res.getContentText();
  return text ? JSON.parse(text) : null;
}

/**
 * Đọc submission của một site, mới nhất trước, dừng khi gặp bản ghi cũ hơn stopBeforeMs.
 * state: 'verified' hoặc 'spam'. Trả về mảng submission (có kèm _state).
 */
function listSubmissionsSince(siteId, state, stopBeforeMs, maxPages) {
  var out = [];
  for (var page = 1; page <= (maxPages || 50); page++) {
    var q = '/sites/' + encodeURIComponent(siteId) + '/submissions?per_page=100&page=' + page + (state === 'spam' ? '&state=spam' : '');
    var items = netlifyFetch_(q, 'get') || [];
    if (!items.length) break;
    var reachedOld = false;
    items.forEach(function (s) {
      var t = Date.parse(s.created_at);
      if (stopBeforeMs && t < stopBeforeMs) { reachedOld = true; return; }
      s._state = state;
      s._site = siteId;
      out.push(s);
    });
    if (reachedOld || items.length < 100) break;
  }
  return out;
}

/** Xoá một submission trên Netlify. Đã bị xoá từ trước (404) cũng coi là xong. */
function deleteSubmission(submissionId) {
  try {
    netlifyFetch_('/submissions/' + encodeURIComponent(submissionId), 'delete');
  } catch (e) {
    if (!/HTTP 404/.test(e.message)) throw e;
  }
}
