# Quy tắc cho AI coding agent

Đọc `docs/SPEC-final.md` trước khi sửa. Repo này **công khai** trên GitHub.

## Không bao giờ

- Commit token, mật khẩu, ID Google Sheets, URL Apps Script, dữ liệu phụ huynh/học sinh, hay email cá nhân.
- Deploy production, đổi DNS, bật redirect ở `docs/CUTOVER.md`, nộp Change of Address, xoá dữ liệu thật, gửi lead thử vào production — trừ khi người phụ trách cho phép riêng từng lần.
- Ghi, định dạng hay xoá trên 3 Google Sheets cũ. `apps-script/Legacy.gs` chỉ được ĐỌC chúng.
- Sửa 4 repo cũ (`iGlobal-ismart`, `iLead-ismart`, `iPass-ismart`, `landingpage-chung`).
- Đưa dữ liệu cá nhân vào log, `ops_log`, email cảnh báo, commit message.
- Viết cứng quy tắc nghiệp vụ (số ngày, first/last touch…) trong code: đọc từ tab `config`.

## Khi sửa website

- Trang mới phải nạp `shared/referral.js` trong `<head>` (test `tests/site.test.js` kiểm tra).
- Form mới: dùng `ISMLeadForm.attach(...)`, nút gửi để `disabled` sẵn, form `method="post"`. Mọi tên trường gửi đi phải có trong `site/forms/lead-registry.html` (Netlify bỏ trường không khai báo).
- Không nối `?ref` vào link nội bộ. Chỉ link ra domain khác (LadiPage) mới dùng `data-ref-passthrough`.
- Giữ quy tắc số điện thoại `^(?:\+?84|0)\d{8,10}$`; không làm chặt hơn (SPEC L13).
- Đổi URL tuyệt đối/canonical: sửa `site.config.json` rồi `npm run seo`, không sửa tay.
- Trang chi tiết chương trình (`*/chuong-trinh/*`) là HTML tĩnh sinh từ công cụ ở repo cũ; sửa trực tiếp ở đây.

## Khi sửa Apps Script

- Hàm thuần đặt trong `Core.gs` (có test Node). Hàm gọi dịch vụ Google đặt ở file khác.
- Thêm/sửa cột: chỉ sửa `Schema.gs`; cột suy diễn phải nằm liền khối `household_key … attr_locked`.
- Mọi tác vụ ghi `leads` phải giữ `LockService.getScriptLock()`.

## Kiểm tra trước khi xong việc

```powershell
npm test
```

Thử bằng tay với `npm run dev` (máy chủ giả lập, không gửi dữ liệu ra ngoài). Test trên staging theo `docs/DEPLOY.md` mục 4.
