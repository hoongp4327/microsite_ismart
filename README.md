# Microsite iSMART Hà Nội

Một website gom 4 chương trình học trực tuyến của iSMART Hà Nội (trang chung + iLEAD + iPASS + iGLOBAL; Tiếng Trung vẫn ở LadiPage), kèm hệ thống nhận lead và ghi nhận đại sứ (mã `?ref=`).

Đây là bản **xây mới hoàn toàn**. 4 repo cũ, 3 Apps Script cũ và 3 Google Sheets cũ **không bị sửa**; các site đang chạy không bị ảnh hưởng. Thiết kế đầy đủ: [`docs/SPEC-final.md`](docs/SPEC-final.md).

## Hệ thống hoạt động thế nào

```
Phụ huynh bấm link đại sứ  ──►  site/ (Netlify)  ──►  Netlify Forms (form "lead", giữ tạm 30 ngày)
  ?ref=kol008                    shared/referral.js nhớ 5 lượt bấm
                                 shared/lead-form.js gửi form
                                                         │  mỗi 5 phút
                                                         ▼
                                  Apps Script (apps-script/) ──► Google Sheets "HN Leads"
                                  kéo về, chống trùng, mỗi đêm      tab leads / codes / config / report
                                  tính lead trùng + đại sứ
```

## Cấu trúc thư mục

| Đường dẫn | Nội dung |
|---|---|
| `site/` | Toàn bộ website (thư mục Netlify xuất bản). `index.html` = trang chung; `ilead/`, `ipass/`, `iglobal/` = trang chương trình, giữ nguyên giao diện cũ |
| `site/shared/referral.js` | Ghi nhận mã đại sứ: tối đa 5 lượt, bỏ qua bấm link nội bộ, đọc (không sửa) 3 khoá cũ |
| `site/shared/lead-form.js` | Gửi form vào Netlify Forms, thử lại khi lỗi mạng với cùng `lead_id` |
| `site/forms/lead-registry.html` | Khai báo form `lead` cho Netlify. Thêm trường mới phải thêm vào đây |
| `apps-script/` | Mã Apps Script gắn với file Sheets `HN Leads` (đồng bộ, tính đại sứ, nhập dữ liệu cũ, sao lưu, cảnh báo, trang xem số liệu qua link bí mật — [`docs/DASHBOARD.md`](docs/DASHBOARD.md)) |
| `tools/build-seo.mjs` | Cập nhật canonical / og:url / sitemap / robots theo `site.config.json` |
| `tools/dev-server.mjs` | Máy chủ thử nghiệm cục bộ, giả lập Netlify Forms |
| `tests/` | Kiểm thử tự động (Node, không cần cài gói) |
| `docs/` | Đặc tả, hướng dẫn triển khai, vận hành, chuyển đổi |

## Chạy thử trên máy

Cần Node.js 20 trở lên. Không cần cài gói nào.

```powershell
npm run dev
```

Mở http://localhost:5500. Form gửi vào máy chủ giả lập; xem các lần gửi tại http://localhost:5500/__submissions. Không có dữ liệu nào đi ra ngoài.

```powershell
npm test
```

## Đổi tên miền

Tên miền chưa được duyệt (quyết định D1). Mặc định `https://online.ismart.edu.vn`. Đổi `siteUrl` trong `site.config.json` rồi chạy:

```powershell
npm run seo
```

## Triển khai

Làm theo [`docs/DEPLOY.md`](docs/DEPLOY.md): staging trước, chạy đủ test, rồi mới production. Vận hành hằng ngày: [`docs/RUNBOOK.md`](docs/RUNBOOK.md). Chuyển link từ các subdomain cũ (bước R2): [`docs/CUTOVER.md`](docs/CUTOVER.md). Đề xuất SEO chưa làm: [`docs/SEO-BACKLOG.md`](docs/SEO-BACKLOG.md).

## Còn chờ quyết định trước khi chạy thật

- D1 tên miền; D2, D3, D5–D8 quy tắc ghi nhận đại sứ (đang để giá trị **đề xuất** trong tab `config`, có ghi chú "CHỜ DUYỆT").
- D9–D11 dữ liệu cá nhân: form hiện vẫn dùng câu đồng ý cũ (`consent_version = implicit-2026-12`), chưa có trang thông báo xử lý dữ liệu do pháp chế duyệt.
- D13: tài khoản tổ chức / Shared Drive sở hữu file Sheets và Apps Script.
