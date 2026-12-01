# Vận hành hằng ngày

## Lịch kiểm tra

| Khi nào | Ai | Việc |
|---|---|---|
| Hằng ngày | Sales | Lọc `leads`: `capture_state = netlify_spam` (bộ lọc có thể bắt nhầm khách thật) và `dup_status = needs_review`. Cập nhật `sales_status` |
| Hằng tuần | Người phụ trách | Netlify → Usage: credit đã dùng (auto-recharge đang **tắt**, D17). Quá 70% trước ngày 20 → nạp tay hoặc giảm tải |
| Hằng tuần | Người phụ trách | Tab `ops_log`: đồng bộ chạy đều, không có lỗi lặp lại. Tab `report`: số lead tuần này so với tuần trước |
| Cuối tháng | Marketing | Tab `report`: lead theo đại sứ. Xử lý lead có `referrer_declared` mà không có mã: điền `attr_override_code` + `attr_override_reason` |

## Ý nghĩa các cột cần nhớ

| Cột | Giá trị | Ý nghĩa |
|---|---|---|
| `capture_state` | `verified` / `netlify_spam` / `legacy` | Hợp lệ / bộ lọc Netlify nghi spam (vẫn có thể là khách thật) / nhập từ sheet cũ |
| `dup_status` | `unique`, `possible_duplicate`, `sibling`, `multi_program`, `re_engaged`, `needs_review` | Xem SPEC 6.4. Sửa bằng cột `dup_status_override`, không sửa cột gốc |
| `attr_reason` | `FT_IN_WINDOW`, `EXPIRED`, `UNKNOWN_CODE`, `DUPLICATE`, `MANUAL`… | Vì sao lead được / không được tính cho đại sứ (SPEC 6.6) |
| `phone_flag` | `suspect` / `recovered` | Số lạ cần gọi kiểm tra / số cũ đã được thêm lại số 0 đầu |

## Khi nhận email cảnh báo

| Cảnh báo | Làm gì |
|---|---|
| Netlify token bị từ chối / sắp hết hạn | Netlify → User settings → Applications → tạo token mới (có ngày hết hạn) → Apps Script → Project Settings → Script Properties → thay `NETLIFY_TOKEN` → cập nhật `config.token_expires_at` → menu "Đồng bộ ngay" → thu hồi token cũ. Dữ liệu không mất: lead vẫn nằm ở Netlify (xoá sau 30 ngày kể từ khi đã vào sổ, chưa vào sổ thì không bị xoá) |
| Đồng bộ lỗi 3 lần liên tiếp | Xem `ops_log` cột `error`. Thường do Google/Netlify tạm lỗi; nếu kéo dài hơn 2 giờ, kiểm tra trigger và quyền |
| 24 giờ không có lead mới | Mở website, gửi thử một form ở staging; kiểm tra site production có bị tạm dừng vì hết credit không |
| Có mã thử (t-) trong codes production | Xoá dòng mã `t-` khỏi tab `codes` production |
| Lỗi tác vụ đêm | Xem bước nào trong tiêu đề; chạy lại hàm tương ứng từ Apps Script |

## Khôi phục dữ liệu (không bao giờ ghi đè cả sổ — SPEC 8.4)

1. Mở bản sao lưu gần nhất **trước** thời điểm hỏng (thư mục `backup_folder_id`).
2. Dòng bị sửa sai: chép lại từ bản sao theo `lead_id`. Dòng bị xoá nhầm: thêm lại từ bản sao.
3. Lead phát sinh sau bản sao mà cũng bị hỏng: xoá dòng tương ứng trong `sync_ledger` → "Đồng bộ ngay" (Netlify còn giữ trong 30 ngày).
4. Cột Sales sửa tay sau bản sao: File → Version history.
5. Menu → "Tính lại lead trùng + đại sứ".

## Quay lại khi có sự cố

| Lớp | Cách quay lại |
|---|---|
| Website | Netlify → Deploys → chọn bản trước → Publish deploy |
| Apps Script | Deploy không dùng; sửa code lỗi thì quay lại phiên bản trước trong Apps Script → Project history, hoặc dán lại file từ commit trước |
| Quy tắc đại sứ | Sửa tab `config`, tăng `policy_version`, "Tính lại". Cột suy diễn luôn tính lại được |
| Đồng bộ | Xoá trigger `syncNow` (Apps Script → Triggers). Lead vẫn chờ trên Netlify |
