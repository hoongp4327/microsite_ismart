/* =========================================================
   FORM ĐĂNG KÝ iLEAD (Young Explorers) — kiểm tra dữ liệu + gửi qua Netlify Forms
   Phần gửi dùng chung: ../shared/lead-form.js (form "lead").
   Mã đại sứ do ../shared/referral.js ghi nhận, không xử lý ở đây.
   ========================================================= */
(() => {
  const HOTLINE = '0967 417 895';
  // Giữ đúng quy tắc số điện thoại đang dùng trên site cũ (SPEC L13: không chặt hơn).
  const PHONE_RE = /^(?:\+?84|0)\d{8,10}$/;

  const initializeYoungForm = () => {
    const form = document.getElementById('youngExplorersForm');
    const done = document.getElementById('youngFormDone');
    const resetButton = document.getElementById('youngFormReset');
    const message = document.getElementById('youngFormMessage');

    if (!form || !done || !resetButton || !message || !window.ISMLeadForm) return false;
    if (form.dataset.youngFormReady === 'true') return true;
    form.dataset.youngFormReady = 'true';
    form.hidden = false;
    done.hidden = true;
    message.hidden = true;

    const rules = {
      parentName: value => value.trim().length >= 2,
      phone: value => PHONE_RE.test(value.replace(/[^\d+]/g, ''))
    };

    const check = input => {
      const field = input.closest('.young-form-field');
      const isValid = rules[input.name](input.value);
      field.toggleAttribute('data-invalid', !isValid);
      input.setAttribute('aria-invalid', String(!isValid));
      return isValid;
    };

    Object.keys(rules).forEach(name => {
      const input = form.elements[name];
      input.addEventListener('blur', () => check(input));
      input.addEventListener('input', () => {
        if (input.closest('.young-form-field').hasAttribute('data-invalid')) check(input);
      });
    });

    const showError = text => {
      message.textContent = text;
      message.hidden = false;
    };

    const submitButton = form.querySelector('button[type="submit"]');
    const originalButtonText = submitButton.textContent;

    window.ISMLeadForm.attach(form, {
      program: 'ilead',
      formId: 'ilead-main',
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
      validate: () => {
        message.hidden = true;
        let firstInvalid = null;
        Object.keys(rules).forEach(name => {
          const input = form.elements[name];
          if (!check(input) && !firstInvalid) firstInvalid = input;
        });
        if (firstInvalid) {
          firstInvalid.focus();
          return false;
        }
        return true;
      },
      onSubmitting: () => {
        submitButton.disabled = true;
        submitButton.setAttribute('aria-busy', 'true');
        submitButton.textContent = 'Đang gửi thông tin...';
      },
      onSuccess: () => {
        form.reset();
        form.hidden = true;
        done.hidden = false;
        done.focus();
      },
      onError: kind => {
        showError(kind === 'rejected'
          ? `Hệ thống chưa nhận được thông tin. Ba mẹ vui lòng gọi hoặc nhắn Zalo ${HOTLINE} để được hỗ trợ.`
          : `Gửi chưa thành công do kết nối. Ba mẹ vui lòng bấm gửi lại, hoặc gọi/nhắn Zalo ${HOTLINE}.`);
      },
      onDone: () => {
        submitButton.disabled = false;
        submitButton.removeAttribute('aria-busy');
        submitButton.textContent = originalButtonText;
      }
    });

    resetButton.addEventListener('click', () => {
      done.hidden = true;
      form.hidden = false;
      form.reset();
      message.hidden = true;
      form.elements.parentName.focus();
    });

    return true;
  };

  initializeYoungForm();

  // support.js có thể dựng lại phần này sau lần hiển thị đầu tiên.
  // Tiếp tục theo dõi để gắn xử lý cho form được thay thế.
  const observer = new MutationObserver(() => initializeYoungForm());
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
