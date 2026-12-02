# Hướng dẫn triển khai

Làm **staging trước**, chạy đủ mục 4, rồi mới lặp lại cho production. Không bước nào đụng tới 3 site cũ, 3 Apps Script cũ hay 3 sheet cũ.

## 1. Site Netlify

**Staging đã có (02/12/2026):** `ismart-microsite-staging` (team ISM-MKT), https://ismart-microsite-staging.netlify.app — đã bật form detection, chặn index (noindex + robots Disallow). Deploy lại bản mới:

```powershell
npm run build:staging
```

```powershell
netlify deploy --prod --dir dist-staging --site ismart-microsite-staging
```

Các bước dưới đây dùng khi tạo site mới (production, hoặc staging nối Git).

1. Netlify → Add new project → Import from Git → chọn repo `microsite_ismart`.
   - Branch: `main`. Build command: để trống. Publish directory: `site` (đã khai báo trong `netlify.toml`).
   - Staging: đặt tên kiểu `ismart-microsite-staging`, dùng địa chỉ `*.netlify.app`, **không** gắn tên miền thật.
2. **Bật nhận diện form** (bắt buộc, site mới mặc định tắt — SPEC L28): Project configuration → Forms → Enable form detection. Deploy lại một lần.
3. Kiểm tra: Forms → thấy form tên `lead` với 19 trường.
4. Tắt email thông báo của Netlify Forms (nếu có) — email đó chứa dữ liệu cá nhân (SPEC 7.6).
5. Ghi lại **Project ID** (Site configuration → Project information) để điền vào `config.sites`.

## 2. Google Sheets + Apps Script

1. Tạo file Google Sheets mới, **trong Shared Drive của công ty** nếu có (D13).
   - Staging: tên phải chứa `STAGING`, ví dụ `HN Leads – STAGING`. Production: `HN Leads` (không có chữ STAGING).
2. Extensions → Apps Script. Tạo các file và dán nội dung tương ứng từ thư mục `apps-script/` (giữ đúng tên file). Project Settings → bật "Show appsscript.json" → dán `appsscript.json`.
   - Hoặc dùng `clasp` nếu quen: `clasp create --type sheets`, sau đó `clasp push` từ thư mục `apps-script/`.
3. Chạy hàm `setupWorkbook` một lần (Run) và cấp quyền. Tải lại file Sheets → có menu **iSMART Leads**.
4. Điền tab `config`:
   - `environment`: `staging` hoặc `production`.
   - `sites`: Project ID của site Netlify ở mục 1.
   - `alert_emails`: email nhận cảnh báo.
   - `backup_folder_id`: ID thư mục Drive chỉ admin truy cập.
   - `token_expires_at`: ngày hết hạn token ở bước 5.
   - Các dòng ghi "ĐỀ XUẤT – CHỜ DUYỆT": giữ nguyên cho staging; production chỉ đổi khi đã duyệt, ghi người duyệt và ngày.
5. Netlify → User settings → Applications → **Personal access tokens** → New token, có ngày hết hạn (đề xuất 12 tháng), tạo dưới tài khoản tổ chức. Dán vào Apps Script → Project Settings → Script Properties → `NETLIFY_TOKEN`. **Không** dán token vào sheet.
6. Menu iSMART Leads → **Kiểm tra cấu hình**. Mọi dòng phải đúng.
7. Menu → **Cài trigger tự động** (đồng bộ 5 phút/lần, tác vụ đêm 02:00, ghi người sửa override).
8. Tab `codes`: thêm đại sứ. Staging chỉ dùng mã bắt đầu bằng `t-`. Production **không** được có mã `t-`.
9. **Trang xem số liệu** (đại sứ + quản lý, xem `docs/DASHBOARD.md`):
   - Deploy → New deployment → Web app; Execute as **Me**, Who has access **Anyone**. Hoặc `clasp deploy` từ `apps-script/`.
   - Copy địa chỉ `…/exec` vào tab `config`, dòng `dashboard_url` (chưa có dòng thì chạy lại menu "Khởi tạo / sửa cấu trúc sổ").
   - **Mỗi lần sửa code** phải cập nhật bản deploy cũ, giữ nguyên địa chỉ: `clasp deploy -i <deploymentId> -d "mô tả"` (hoặc Manage deployments → Edit → New version). Tạo deployment mới sẽ đổi địa chỉ, làm hỏng mọi link đã gửi.

## 3. Nhập dữ liệu cũ (chỉ đọc 3 sheet cũ)

1. `config.legacy_sources`, mỗi dòng: `chương_trình|ID sheet cũ|Leads`, ví dụ `ilead|<ID>|Leads`. ID lấy từ URL sheet cũ. Tài khoản chạy script cần quyền **xem** sheet cũ là đủ.
2. Menu → **Báo cáo mã đại sứ cũ** → tab `legacy_codes_report`. Marketing xác nhận các mã bị đánh dấu trùng giữa chương trình (D8) và thêm vào `codes` (`match_program` cho mã trùng khác người).
3. Menu → **Nhập dữ liệu cũ — chạy thử** → kiểm tra tab `legacy_preview`: số dòng, 20 dòng ngẫu nhiên, số điện thoại.
4. Menu → **Nhập dữ liệu cũ — nhập thật**. Chạy lại bao nhiêu lần cũng không sinh dòng trùng.

## 4. Kiểm thử trên staging (trước production)

Dùng mã thử `t-…` và dữ liệu giả. Mỗi mục ghi kết quả + ảnh chụp.

| Test | Cách làm | Đạt khi |
|---|---|---|
| F18 tải đồng thời | Gửi 50 form trong 10 giây vào site staging | 50 dòng trong `leads`, không trùng |
| F01 gửi lại | Chặn phản hồi bằng DevTools sau khi request đi, bấm gửi lại | 1 dòng; ledger có `inserted` + `dup_lead_id` |
| F02 dừng giữa chừng | Tạm thêm `throw` ngay sau `appendLead_` trong Sync.gs, chạy, gỡ, chạy lại | Không trùng dòng; ledger có `ledger_recovered` |
| F03 chồng lần chạy | Bấm "Đồng bộ ngay" khi trigger đang chạy | `ops_log` ghi `locked` |
| F06 token hỏng | Đổi `NETLIFY_TOKEN` thành giá trị sai | Email cảnh báo; khôi phục token thì đồng bộ đủ |
| F07/F27 spam | Gửi nội dung giống spam | Có dòng `capture_state = netlify_spam` |
| **F08 công thức** | Họ tên `=HYPERLINK("http://x","a")`, mục tiêu `+1+1`, trường `@SUM(A1)` | Ô hiện đúng chuỗi, **không** thành công thức. Nếu không đạt: đặt `config.formula_guard = apostrophe` |
| F10/F11 đại sứ | Theo SPEC mục 11 | `attr_code` đúng |
| F16 nhầm môi trường | Đặt `environment = production` trên file STAGING | Script dừng, báo lỗi |
| F19 không JS | Tắt JavaScript | Nút gửi bị khoá; trang vẫn đọc được, có hotline |
| F20 xoá Netlify | Đặt `netlify_retention_days = 0`, chạy `purgeNetlifySubmissions` | Chỉ xoá submission đã có trong ledger |
| F25 im lặng | Hạ `silence_min_daily_avg`, tắt trigger 24 giờ | Email cảnh báo |
| F26 form chưa bật | Thử trên một site chưa bật form detection | Khách thấy lỗi + hotline (không báo thành công giả) |
| Thiết bị thật | iPhone Safari, Android Chrome, Zalo, Facebook trên cả hai | Gửi được; `client_env` đúng; mã đại sứ ghi đúng |

## 5. Production

1. Lặp lại mục 1–3 với site và file production. Quy tắc trong `config` phải là bản đã duyệt.
2. Gắn tên miền đã duyệt (D1) cho site production; kiểm tra HTTPS.
3. Nếu tên miền khác `online.ismart.edu.vn`: sửa `site.config.json`, `npm run seo`, commit, deploy.
4. Theo dõi 14 ngày: mỗi submission trên Netlify đều có dòng trong `leads` (đối chiếu số lượng hằng ngày).
5. Chuyển link các subdomain cũ: **chưa làm** ở bước này — theo `docs/CUTOVER.md` (R2), sau khi production chạy ổn.
