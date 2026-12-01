/* =========================================================
   FORM ĐĂNG KÝ TƯ VẤN iPASS — kiểm tra dữ liệu + gửi qua Netlify Forms
   Phần gửi dùng chung: ../shared/lead-form.js (form "lead").
   Mã đại sứ do ../shared/referral.js ghi nhận, không xử lý ở đây.
   ========================================================= */

(function () {
  'use strict';

  var form = document.getElementById('ipassForm');
  if (!form || !window.ISMLeadForm) return;

  var statusBox = form.querySelector('.cta__status');
  var submitBtn = form.querySelector('.cta__submit');
  var originalButtonHtml = submitBtn ? submitBtn.innerHTML : '';
  // Giữ đúng quy tắc số điện thoại đang dùng trên site cũ (SPEC L13: không chặt hơn).
  var PHONE_RE = /^(?:\+?84|0)\d{8,10}$/;
  var HOTLINE = '0967 417 895';

  function setError(field, message) {
    var input = field.querySelector('.cta__input, .cta__select, .cta__textarea');
    var slot = field.querySelector('.cta__error');
    if (slot) slot.textContent = message || '';
    if (input) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
    return !message;
  }

  function say(kind, message) {
    statusBox.className = 'cta__status' + (kind ? ' cta__status--' + kind : '');
    statusBox.textContent = message || '';
  }

  function validate() {
    say('', '');
    var ok = true;
    var nameField = form.querySelector('[data-field="name"]');
    var phoneField = form.querySelector('[data-field="phone"]');
    var name = nameField.querySelector('input').value.trim();
    var phone = phoneField.querySelector('input').value.replace(/[^\d+]/g, '');

    ok = setError(nameField, name.length < 2 ? 'Vui lòng nhập họ tên phụ huynh.' : '') && ok;
    ok = setError(
      phoneField,
      !phone
        ? 'Vui lòng nhập số điện thoại.'
        : (!PHONE_RE.test(phone) ? 'Số điện thoại chưa đúng định dạng (VD: 0901234567).' : '')
    ) && ok;

    if (!ok) {
      say('err', 'Vui lòng kiểm tra lại các ô còn thiếu hoặc chưa đúng.');
      var firstBad = form.querySelector('[aria-invalid="true"]');
      if (firstBad) firstBad.focus();
    }
    return ok;
  }

  window.ISMLeadForm.attach(form, {
    program: 'ipass',
    formId: 'ipass-main',
    honeypot: 'website',
    fields: {
      parent_name: 'parentName',
      phone: 'phone',
      child_name: 'childName',
      child_grade: 'grade',
      school: 'school',
      goal: 'goal',
      request_type: 'request',
      referrer_declared: 'referrerDeclared'
    },
    validate: validate,
    onSubmitting: function () {
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-busy', 'true');
      submitBtn.textContent = 'Đang gửi thông tin...';
    },
    onSuccess: function () {
      form.reset();
      say('ok', 'Đã gửi thông tin thành công. iPass sẽ liên hệ với ba mẹ trong thời gian sớm nhất.');
    },
    onError: function (kind) {
      say('err', kind === 'rejected'
        ? 'Hệ thống chưa nhận được thông tin. Ba mẹ vui lòng gọi hoặc nhắn Zalo ' + HOTLINE + ' để được hỗ trợ.'
        : 'Gửi chưa thành công do kết nối. Ba mẹ vui lòng bấm gửi lại, hoặc gọi/nhắn Zalo ' + HOTLINE + '.');
    },
    onDone: function () {
      submitBtn.disabled = false;
      submitBtn.removeAttribute('aria-busy');
      submitBtn.innerHTML = originalButtonHtml;
    }
  });

  // Khi người dùng sửa ô lỗi, xoá cảnh báo của riêng ô đó.
  form.addEventListener('input', function (event) {
    var field = event.target.closest('[data-field]');
    if (field && event.target.getAttribute('aria-invalid') === 'true') setError(field, '');
  });

  /* Người dùng tới từ trang chi tiết (chuong-trinh/ipass-n/) thì link mang ?lop=n — chọn sẵn lớp. */
  (function preselectGrade() {
    var raw = new URLSearchParams(window.location.search).get('lop');
    if (!raw) return;
    var select = document.getElementById('f-grade');
    if (!select) return;
    var ok = Array.prototype.some.call(select.options, function (o) { return o.value === raw; });
    if (ok) select.value = raw;
  })();
})();
