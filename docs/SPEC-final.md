# SPEC-final — Microsite & Referral iSMART HN

Ngày: 01/12/2026 · Trạng thái: chờ xác nhận điều kiện ở mục 10 trước khi viết code
Thay thế: `SPEC-critical-architecture-review.md` (giữ lại để tham chiếu, không dùng để triển khai)

## Tóm tắt

SPEC trước đúng về mục tiêu nhưng quá phức tạp cho một đội Marketing tự bảo trì: 6 thành phần chạy độc lập (Edge Function, Function, Scheduled Function, Blobs, Apps Script, 9 tab Sheets). Nó cũng có 2 lỗi logic nghiêm trọng: có thể báo "đã nhận" khi lead chưa được lưu, và có thể làm đại sứ mất quyền lợi vì first-touch hết hạn hoặc mã sai vẫn chiếm chỗ.

Kiến trúc cuối cùng còn **2 thành phần có code của mình**:

1. **Netlify Forms** nhận form và lưu bền vững. Đây là dịch vụ có sẵn của Netlify: không phải tự viết API, hàng chờ hay retry.
2. **Một Apps Script** chạy định kỳ: kéo submission từ Netlify API về Google Sheets, chống trùng theo ID và tính attribution.

Tracking đại sứ chạy hoàn toàn ở trình duyệt. `referral.js` lưu tối đa 5 lượt truy cập có mã, sau đó Apps Script chọn mã hợp lệ đầu tiên còn trong thời hạn. Mã sai hoặc đã hết hạn không còn chặn được mã đúng.

Điều kiện tiên quyết: tài khoản Netlify phải ở gói **credit-based**, vì gói Legacy giới hạn 100 submission/site/tháng. **Đã đáp ứng (01/12/2026):** người phụ trách xác nhận đang dùng gói Pro 3.000 credit, tức gói credit-based. Netlify Forms dùng được, không giới hạn số submission. Phương án dự phòng B (mục 3.3) không cần dùng.

Quy ước trạng thái thông tin trong tài liệu:

- **[XÁC NHẬN]**: đã kiểm chứng từ code hoặc tài liệu chính thức.
- **[GIẢ ĐỊNH]**: chưa kiểm chứng.
- **[CẦN KIỂM TRA]**: phải xác minh trước khi viết code (mục 10).

---

## 1. Danh sách lỗi và phương án xử lý

Mức độ: **Nghiêm trọng** = có thể mất lead hoặc ghi nhận sai đại sứ mà không ai biết. **Trung bình** = sai dữ liệu nhưng phát hiện và sửa được. **Thấp** = ảnh hưởng nhỏ hoặc chỉ là lỗi test.

### 1.1 Mười hai tình huống được yêu cầu kiểm tra

| # | Tình huống | Có phải lỗi thật? | Mức độ | Xử lý trong SPEC-final |
|---|---|---|---|---|
| L1 | Function tạo `idem` xong, chết trước khi ghi outbox; request retry nhận 202 dù payload chưa lưu | **Có.** `idem` ghi trạng thái "received" trước khi dữ liệu bền vững, nên lần retry tin rằng đã lưu. Lead mất hoàn toàn mà khách thấy "thành công" | Nghiêm trọng | **Loại bỏ cả `idem` lẫn outbox.** Netlify Forms lưu submission trong một bước, không có trạng thái trung gian. (Nếu dùng phương án B: bản ghi outbox chính là khóa idempotency, ghi một lần duy nhất bằng `onlyIfNew`, không có bản ghi `idem` tách riêng) |
| L2 | Apps Script ghi `leads` xong nhưng lỗi trước khi ghi `touches` / `attribution` | **Có.** Sheets không có transaction nhiều tab | Trung bình | Mỗi lead = **một dòng duy nhất**, ghi bằng một lệnh `appendRow`, chứa luôn touches (JSON). Attribution là cột **suy diễn**, tính lại được bất kỳ lúc nào, không phải dữ liệu gốc. Sổ `sync_ledger` ghi **sau** dòng lead; nếu thiếu thì lần chạy sau tự bù (mục 6.3) |
| L3 | Hai worker cùng xử lý một lead đang chờ | **Có** trong SPEC cũ (đường thuận và outbox-retry chạy song song) | Trung bình | Chỉ còn một worker: trigger Apps Script, bọc trong `LockService.getScriptLock().tryLock(0)`. Lần chạy thứ hai thấy đang khóa thì thoát ngay. Ngoài ra chống trùng theo `submission_id` và `lead_id` |
| L4 | Scheduled Function tối đa 30 s nhưng mỗi request Apps Script timeout 8 s | **Có.** Mỗi lần chạy chỉ xử lý được khoảng 3 lead tuần tự; nếu bị ngắt giữa chừng sau khi Apps Script đã ghi thì retry an toàn, nhưng backlog thoát rất chậm | Trung bình | **Loại bỏ.** Apps Script tự chạy (giới hạn 6 phút mỗi lần chạy [XÁC NHẬN]), kéo theo trang, xử lý theo lô, dừng sau 4 phút và để phần còn lại cho lần sau |
| L5 | Rate limit 10 req/phút/IP mâu thuẫn với T22 (50 lead / 10 s) | **Có, hai vấn đề:** (a) test không thể đạt; (b) nghiêm trọng hơn, nhà mạng di động Việt Nam dùng NAT dùng chung IP, nên 10/phút có thể chặn phụ huynh thật trong giờ cao điểm quảng cáo | Trung bình | **Bỏ rate limit tự cấu hình.** Chống spam bằng honeypot + Akismet của Netlify Forms [XÁC NHẬN]. Test tải chạy trên site staging |
| L6 | Client tạo `lead_id` mới khi gặp 409 → ghi trùng | **Có.** Nếu lần đầu thực ra đã lưu, lần sau thành lead thứ hai | Thấp | **Bỏ khái niệm 409.** `lead_id` chỉ được tạo lại khi người dùng **sửa nội dung form** sau một lần lỗi, hoặc sau khi gửi thành công. Retry tự động luôn giữ nguyên `lead_id`. Trùng thật sự do người dùng sửa rồi gửi lại được bắt bởi dedupe nghiệp vụ (mục 6.4) |
| L7 | First-touch hết hạn nhưng cookie vẫn còn | **Có, và nghiêm trọng hơn mô tả.** Cookie FT chỉ được đặt khi chưa có, nên một click hợp lệ của đại sứ B trong thời hạn bị bỏ qua: **không ai được ghi nhận** | Nghiêm trọng | Không còn "ô first-touch cố định". Lưu **danh sách tối đa 5 lượt**; attribution chọn **lượt hợp lệ đầu tiên còn trong thời hạn** tính từ thời điểm gửi form |
| L8 | Mã không tồn tại chiếm vị trí first-touch trước mã hợp lệ | **Có.** Edge Function chỉ kiểm tra định dạng, không tra danh sách | Nghiêm trọng | Như L7: mã không có trong `codes` bị bỏ qua khi chọn, mã hợp lệ tiếp theo được ghi nhận. Mã lạ vẫn được lưu lại để đối soát |
| L9 | Attribution lịch sử không có thời điểm click | **Có.** Không áp được thời hạn | Thấp | Lead lịch sử nhận lý do `LEGACY_AS_RECORDED` (ghi nhận theo mã đã có lúc gửi, đúng như luật cũ), bị **khóa** ngay khi import và không tính lại theo chính sách mới |
| L10 | Cookie bridge bị ghi đè khi vào nhiều chương trình | **Có.** 3 site cũ cùng ghi một tên cookie trên `.ismart.edu.vn`, site vào sau cùng thắng | Trung bình | **Loại bỏ cookie bridge** (xem 5.2: lợi ích nhỏ, chi phí bảo mật và độ phức tạp lớn). Bù bằng ô "Người giới thiệu" và đối soát |
| L11 | `touches` lưu 10 lượt nhưng chưa rõ lưu ở đâu, xác thực thế nào | **Có.** Thiếu đặc tả | Trung bình | Đặc tả đầy đủ ở mục 6.2: tối đa 5 lượt, định dạng cố định, giới hạn độ dài, kiểm tra hợp lệ ở server, và coi là **dữ liệu không tin cậy** |
| L12 | Rollback từ backup làm mất giao dịch phát sinh sau backup | **Có.** Khôi phục đè toàn bộ sheet là mất dữ liệu | Trung bình | **Không bao giờ khôi phục đè.** Khôi phục bằng cách gộp theo `lead_id`, rồi chạy lại đồng bộ từ Netlify, nơi submission được giữ 30 ngày trước khi xóa (mục 8.4) |

### 1.2 Lỗi tự phát hiện thêm

| # | Lỗi | Mức độ | Xử lý |
|---|---|---|---|
| L13 | Regex số điện thoại mới (`\d{9,10}`) chặt hơn regex đang chạy (`\d{8,10}`) [XÁC NHẬN]. Số trước đây được nhận nay có thể bị từ chối, tức **mất lead** | Nghiêm trọng | Client giữ đúng regex hiện tại. Sheets **không từ chối** số lạ, chỉ gắn cờ `phone_suspect` |
| L14 | Formula injection: chuỗi bắt đầu bằng `=`, `+`, `-`, `@` bị Sheets hiểu là công thức. Số chuẩn hóa `+84…` cũng bắt đầu bằng `+` | Nghiêm trọng (bảo mật + hỏng dữ liệu) | Mục 7.1 |
| L15 | Edge cookie `HttpOnly` không đọc được bằng JS. Nếu sau này chuyển sang Netlify Forms (POST urlencoded tới `/`), hidden field không lấy được mã | Trung bình | Bỏ Edge cookie khỏi MVP. Nếu thêm sau MVP thì không đặt `HttpOnly` |
| L16 | "Ghi song song qua Apps Script cũ" và "dual-write" trong SPEC cũ tạo thêm một đường ghi thứ ba khó kiểm soát | Trung bình | Thay bằng **import tăng dần** từ 3 sheet cũ theo ID xác định (`LEG-…`), chạy lại bao nhiêu lần cũng không trùng |
| L17 | Netlify PAT là token cấp người dùng, có quyền trên mọi site người đó truy cập được. Lộ token là lộ toàn bộ tài khoản | Trung bình | Mục 7.6: tài khoản riêng, có hạn dùng, lưu trong Script Properties, xoay vòng |
| L18 | Netlify Forms không công bố mã HTTP trả về khi thành công, cũng không nói đã lưu trước khi trả lời hay chưa [XÁC NHẬN: không tài liệu hóa] | Trung bình | Kiểm chứng trên staging (điều kiện C7). Client coi mọi `2xx` là thành công. Đường đồng bộ đối chiếu `lead_id` để phát hiện lệch |
| L19 | Akismet có thể đánh dấu nhầm form tiếng Việt là spam [GIẢ ĐỊNH, tài liệu không nêu tỷ lệ] | Trung bình | Đồng bộ **cả** submission spam về sheet với `capture_state = netlify_spam` để Sales xem, không bỏ đi |
| L20 | Submission bị honeypot từ chối thì không lấy lại được [XÁC NHẬN] | Thấp | Đặt tên trường honeypot sao cho trình tự động điền (autofill) không điền vào: `bot-field`, `autocomplete="off"`, `tabindex="-1"`, ẩn bằng CSS |

### 1.3 Lỗi tìm thấy trong 3 Apps Script đang chạy (đọc mã nguồn ngày 01/12/2026)

| # | Lỗi | Site | Mức độ | Xử lý |
|---|---|---|---|---|
| L21 | **Mất lead im lặng đã được xác nhận trong code.** `lock.waitLock(10000)` hết giờ, hoặc server từ chối dữ liệu, thì `doPost` trả `{success:false}`. Client gửi bằng `no-cors` nên không đọc được phản hồi, vẫn báo "thành công" | Cả 3 | Nghiêm trọng | Thay đổi bắt buộc của R1 (mục 4). Trong lúc chờ: không có biện pháp an toàn nào khác, vì client không biết lỗi |
| L22 | iGLOBAL ghi số điện thoại bằng `appendRow` mà không đặt định dạng text cho ô. Số `09…` có thể bị Sheets đổi thành số `9…` và mất số 0 đầu, trừ khi cột C đã được định dạng text bằng tay. iLEAD và iPASS đặt `setNumberFormat('@')` cho ô nên an toàn | iGLOBAL | Trung bình | Người phụ trách quyết định (01/12) không kiểm tra cột C. Script import vẫn áp quy tắc an toàn: giá trị dạng số có 9 chữ số → thêm `0` phía trước và gắn `phone_recovered`; nếu cột đã đúng thì quy tắc không tác động |
| L23 | iGLOBAL không kiểm tra định dạng số điện thoại phía server (chỉ kiểm tra không rỗng). iLEAD và iPASS có kiểm tra | iGLOBAL | Thấp | Khi import: số không đúng định dạng thì gắn `phone_suspect`, không loại |
| L24 | Script iPASS là bản sao của iLEAD: hàm `setupYoungExplorersSheet`, `doGet` trả "Young Explorers form endpoint". Dễ nhầm khi bảo trì. `doGet` công khai cho biết endpoint đang chạy | iPASS, iLEAD | Thấp | Không sửa code cũ; ghi chú trong tài liệu bàn giao. Script mới không có `doGet` |
| L25 | `safeValue` chỉ chặn `= + - @` ở đầu chuỗi, không chặn tab và xuống dòng | Cả 3 | Thấp | Script mới dùng `sanitizeCell` ở mục 7.1 |
| L26 | Không script nào lưu `submittedAt` hay `lead_id`, nên không phát hiện được lead gửi trùng do retry | Cả 3 | Thấp | Kiến trúc mới đã xử lý (6.3) |

### 1.4 Phát hiện từ thử nghiệm Netlify Forms (C7/C8, ngày 01/12/2026, site thử riêng)

| # | Phát hiện | Mức độ | Xử lý |
|---|---|---|---|
| L27 | **Akismet đánh dấu nhầm một submission bình thường là spam** (tên "Test C7 Path", số điện thoại hợp lệ). Ngược lại, chuỗi thử spam chuẩn của Akismet lại lọt vào danh sách hợp lệ. Bộ lọc không đáng tin để tự động loại lead | Nghiêm trọng nếu chỉ đồng bộ danh sách hợp lệ | Đồng bộ **bắt buộc** kéo cả `?state=spam`, ghi `capture_state = netlify_spam`; Sales xem hằng ngày. Đây không còn là tùy chọn (L19 đã được xác nhận) |
| L28 | Site Netlify mới tạo có `processing_settings.ignore_html_forms = true` (tắt nhận diện form). Nếu quên bật, mọi POST trả `404` | Nghiêm trọng khi R2 tạo site mới | Bật qua API hoặc UI ngay khi tạo site; thêm vào tiêu chí nghiệm thu R2 và test F26 |
| L29 | Netlify lưu `ip`, `user_agent`, `referrer` của người gửi trong submission (dữ liệu cá nhân) | Trung bình | Không chép `ip` sang Sheets; chỉ suy ra `client_env` từ `user_agent`. Việc xóa submission sau 30 ngày (7.6) cũng xóa các trường này |
| L30 | Giá trị trông như công thức (`=HYPERLINK…`, `+1+1`, `@SUM…`) bị Akismet đưa vào spam | Thấp | Vẫn đồng bộ được nhờ L27; `sanitizeCell` vẫn bắt buộc |
| L31 | **Netlify giới hạn số form gửi từ một IP** (đo trên staging 02/12/2026): gửi 50 form trong 1 giây thì 49 form nhận `429`; sau đó cả nhịp 1 form/giây cũng bị chặn, kéo dài khoảng 4–5 phút, không có header `Retry-After`. Mạng di động Việt Nam dùng chung IP nên có thể ảnh hưởng khách thật khi chạy quảng cáo lớn | Trung bình | `lead-form.js` coi `429` là lỗi tạm thời, thử lại 2 lần (2 s, 6 s) cùng `lead_id`; hết lượt thì báo lỗi + hotline. Thử lại tự động không vượt được khoảng chặn vài phút. Theo dõi: báo cáo hằng tuần so sánh số lượt bấm Gửi (GTM) với số lead; nếu lệch đáng kể, cân nhắc đường gửi dự phòng (phương án B, mục 3.3). Test tải F18 phải gửi giãn cách hoặc từ nhiều IP |

Đánh giá chung: 3 script viết cẩn thận (có lock, honeypot, chống formula injection cơ bản). Lỗi gốc nằm ở phía client (`no-cors`), không phải ở script.

---

## 2. Các kiến trúc đã đánh giá lại

### 2.1 Tiêu chí và trọng số

| Tiêu chí | Trọng số |
|---|---|
| Toàn vẹn lead (không mất, không trùng, phát hiện được lỗi) | 30% |
| Bảo trì và bàn giao cho nhân sự Marketing | 25% |
| Tổng chi phí sở hữu 2 năm | 15% |
| Thời gian phát triển | 15% |
| Bảo mật và quyền riêng tư | 15% |

### 2.2 So sánh

| Phương án | Thành phần cần tự bảo trì | Toàn vẹn lead | Bàn giao | TCO 2 năm (ước tính) | Ngày công MVP | Bảo mật | Điểm |
|---|---|---|---|---|---|---|---|
| **A. SPEC cũ**: Edge + Function + Scheduled + Blobs + Apps Script | 6 | Tốt khi đúng, nhưng có L1, L3, L4 | Kém: Deno + Node + Apps Script + Blobs beta | Hosting + 30–40 ngày công + bảo trì cao | 25–35 | Tốt (secret ở server) | 5,6 |
| **B. Function đồng bộ → Apps Script**, không có hàng chờ | 2 (Function + Apps Script) | Trung bình: Apps Script lỗi thì khách phải gửi lại; nếu khách bỏ đi thì mất lead | Trung bình | Hosting + ~18 ngày công | 15–20 | Tốt | 6,4 |
| **C. Netlify Forms + Apps Script kéo về (chọn)** | 1 (Apps Script) + JS tĩnh | Tốt: Netlify lưu trước, đồng bộ tự phục hồi, Netlify giữ bản sao 30 ngày | **Tốt nhất**: một nơi code server, là công cụ Marketing đã quen | Hosting + ~15 ngày công; Forms miễn phí trên gói credit [XÁC NHẬN] | 12–18 | Tốt; PII nằm thêm ở Netlify tối đa 30 ngày | **7,9** |
| D. Form SaaS bên ngoài (Formspree, Tally, Google Forms nhúng) | 1 | Tốt | Tốt | Phí thuê bao theo số submission; Google Forms miễn phí nhưng phá vỡ giao diện | 8–12 | PII ở thêm một bên thứ ba; Google Forms không có hidden field động dễ dàng | 6,2 |
| E. Postgres (Supabase) + Edge/Function + trang quản trị | 3–4 | Rất tốt (transaction, ràng buộc) | **Kém**: cần lập trình viên để sửa dữ liệu hoặc phải xây trang admin | 0–25 USD/tháng + 35–50 ngày công | 30–45 | Rất tốt (RLS) nếu làm đúng | 5,3 |
| F. Form của CRM sẵn có (nếu công ty đã có CRM) | 0–1 | Phụ thuộc CRM | Tốt nếu CRM đã được dùng | Đã trả phí CRM | 5–10 | Theo CRM | **Chưa chấm được**: phụ thuộc điều kiện C10 |

Cách tính điểm: mỗi tiêu chí chấm 1–10, nhân trọng số. Điểm phản ánh nhận định của tác giả dựa trên các giả định ở mục 9, không phải số đo.

### 2.3 Kết luận so sánh

- **A bị loại**: độ phức tạp sinh ra chính các lỗi L1–L4, và sáu thành phần là quá nhiều cho người bảo trì không chuyên.
- **E bị loại cho giai đoạn này**: lợi thế toàn vẹn dữ liệu không đáng với 30+ ngày công và việc Marketing không tự sửa được dữ liệu. Xem xét lại khi chạm ngưỡng ở mục 5.4.
- **D không vượt C**: C cũng dùng dịch vụ form có sẵn, nhưng không thêm nhà cung cấp mới và không tốn phí theo submission.
- **F có thể thắng tất cả** nếu công ty đã có CRM nhận form. Đây là câu hỏi phải trả lời trước tiên (C10).
- **B là phương án dự phòng** cho C nếu không chuyển được sang gói credit-based (mục 3.3).

---

## 3. Kiến trúc cuối cùng

### 3.1 Thành phần

| Thành phần | Vai trò | Ai sửa được |
|---|---|---|
| Site tĩnh (HTML/CSS/JS) | Hub + trang chương trình; form khai báo `data-netlify="true"` | Người phụ trách + AI agent |
| `referral.js` | Ghi tối đa 5 lượt truy cập có `?ref` vào localStorage của origin hiện tại; đọc 3 khóa cũ; điền hidden field khi gửi form | Như trên |
| `lead-form.js` | Validate, tạo `lead_id`, POST urlencoded tới `/`, retry, hiển thị trạng thái | Như trên |
| Netlify Forms | Nhận, lọc spam, lưu submission | Cấu hình trên Netlify UI |
| Apps Script `ismart-leads-sync` (gắn với workbook `HN Leads`) | Mỗi 5 phút: kéo submission (verified + spam) từ các site đang cấu hình → làm sạch → ghi `leads` + `sync_ledger`. Mỗi đêm: tính attribution, dedupe, sao lưu, xóa submission cũ trên Netlify | Người phụ trách (Apps Script quen thuộc) |
| Workbook `HN Leads` | Các tab `leads`, `codes`, `config`, `sync_ledger`, `ops_log`, `monthly_close` | Theo phân quyền ở 7.3 |

Không còn: Edge Function, Netlify Function, Scheduled Function, Netlify Blobs, cookie `.ismart.edu.vn`, rate limit tự cấu hình, tab `touches`, `attribution`, `policies` và `audit` riêng.

### 3.2 Vì sao chọn

- **Toàn vẹn lead:** Netlify lưu submission ngay khi nhận, Apps Script kéo về theo kiểu tự phục hồi: lần chạy hỏng thì lần sau làm lại, không có trạng thái trung gian để sai. Netlify còn giữ bản sao 30 ngày, đóng vai trò nhật ký phát lại.
- **Quyền lợi đại sứ:** lịch sử 5 lượt truy cập + quy tắc "lượt hợp lệ đầu tiên trong thời hạn" sửa được L7 và L8, đồng thời giữ được tinh thần first-touch.
- **Bàn giao:** code phía server chỉ nằm ở một Apps Script; cấu hình nghiệp vụ nằm trong tab `config` mà Marketing đọc được.
- **Chạy không cần JS:** form HTML vẫn gửi được qua Netlify Forms khi trình duyệt tắt JS (chỉ thiếu dữ liệu mã đại sứ).

### 3.3 Phương án dự phòng B, dùng khi phải ở gói Legacy

Một Netlify Function `POST /api/leads` gọi đồng bộ Apps Script `doPost`. Apps Script ghi bằng cùng các hàm làm sạch, ghi `leads` và chống trùng của phương án C. Khi Apps Script lỗi: trả 503, client hiện hotline/Zalo kèm nút gửi lại với **cùng `lead_id`**.

Không có hàng chờ, nên chấp nhận rủi ro mất lead nếu khách bỏ đi lúc Google lỗi. Đổi lại, kiến trúc đơn giản, và rủi ro này được theo dõi qua log lỗi của Function.

---

## 4. Phạm vi triển khai

Hai mốc phát hành:

- **R1 – Ổn định:** làm trên 3 site hiện tại, chưa hợp nhất.
- **R2 – Microsite MVP:** hợp nhất về một host.

| Hạng mục | Phân loại | Mốc | Lý do |
|---|---|---|---|
| Xác minh gói Netlify, mức dùng, chủ sở hữu (C1–C4) | **Bắt buộc để hệ thống tiếp tục chạy** | Trước R1 | Hết credit thì toàn bộ site bị tạm dừng |
| Chuyển repo/Netlify/Apps Script/Sheets về tài khoản tổ chức | Bắt buộc | R1 | Nếu không, rủi ro mất quyền truy cập |
| Bỏ `no-cors`, chuyển form sang Netlify Forms + đồng bộ | Bắt buộc | R1 | Lead có thể đang mất im lặng |
| Chống formula injection, số điện thoại lưu dạng text | Bắt buộc | R1 | Hỏng dữ liệu, rủi ro bảo mật |
| Thông báo xử lý dữ liệu cá nhân + `consent_version` | Bắt buộc | R1 | Nghĩa vụ pháp lý |
| Sửa canonical, thêm robots + sitemap | Bắt buộc | R1 | Lỗi SEO đang tồn tại, sửa rẻ |
| `referral.js` dùng chung (5 lượt, đọc khóa cũ) | **MVP** | R1 | Nền tảng cho quyền lợi đại sứ |
| Tab `codes` + `config` + attribution hằng đêm + dedupe | MVP | R1 | Mục đích gốc của tracking |
| Import lead lịch sử 3 sheet + xử lý mã trùng | MVP | R1 | Có báo cáo liên tục, không đứt quãng |
| Báo cáo pivot trong Sheets (lead theo mã × chương trình × tháng) | MVP | R1 | Đủ cho Marketing, không cần Looker |
| Cảnh báo đồng bộ (lỗi, token sắp hết hạn, không có lead mới bất thường) | MVP | R1 | Phát hiện lỗi im lặng |
| Hợp nhất 3 site vào `/ilead/ /ipass/ /iglobal/` + redirect 301 | MVP | R2 | Định hướng quản trị đã nêu trong email |
| Go-live hub trên domain đã chốt | MVP | R2 | |
| Ô "Người giới thiệu" trên form | MVP | R1 | Rẻ, bù cho các giới hạn của tracking ở trình duyệt |
| `monthly_close` (chốt số theo tháng) | **Sau MVP**, trừ khi D4 xác nhận có thưởng hoặc hoa hồng | — | Chỉ cần khi có quyền lợi tài chính |
| Menu Apps Script: thêm đại sứ, tạo link + QR | Sau MVP | — | Giai đoạn đầu có thể thêm dòng tay vào `codes` |
| Cookie do server đặt (Edge Function, không `HttpOnly`) | Sau MVP, chỉ khi có số liệu | — | Ngưỡng kích hoạt ở 5.1 |
| Looker Studio | Sau MVP | — | Pivot trong Sheets đủ dùng lúc đầu |
| Dựng lại trang Tiếng Trung trong microsite | Sau MVP | — | Còn phụ thuộc kết quả kiểm tra LadiPage (C9) |
| AppSheet cho Sales | Sau MVP | — | Còn phụ thuộc Workspace edition |
| Cookie bridge `.ismart.edu.vn` | **Không triển khai** | — | Mục 5.2 |
| Netlify Blobs / outbox / idempotency server | Không triển khai | — | Netlify Forms thay thế |
| Postgres, CRM mới, tài khoản đại sứ, affiliate | Không triển khai | — | Chưa có căn cứ (5.4) |
| Graphify | Không triển khai | — | Đã đánh giá ở 2 báo cáo trước |
| Rate limit tự cấu hình, Turnstile | Không triển khai, trừ khi spam vượt ngưỡng | — | Kích hoạt khi spam > 5% submission trong 2 tuần |

---

## 5. Các chức năng hoãn triển khai và điều kiện kích hoạt

### 5.1 Cookie do server đặt (Edge Function)

- **Lợi ích:** Safari xóa mọi storage do script ghi sau 7 ngày dùng Safari mà không tương tác với site [XÁC NHẬN WebKit]. Cookie do server đặt qua `Set-Cookie` first-party không bị giới hạn này khi không có cloaking [XÁC NHẬN].
- **Vì sao hoãn:** chưa có số liệu cho thấy bao nhiêu lead bị mất mã vì lý do này. Phần lớn phụ huynh mở link trong Zalo/Facebook và đăng ký ngay trong phiên đó.
- **Kích hoạt khi** sau 8 tuần chạy R1 có một trong hai dấu hiệu:
  - Hơn 10% lead có `referrer_declared` (khách tự khai người giới thiệu) mà không có touch nào.
  - Trong số lead đến từ Safari iOS mà có touch, hơn 15% có touch đầu cách lúc gửi form quá 7 ngày. Đây là con số tham chiếu: nhóm bị mất mã thì không quan sát được trực tiếp.
- **Nếu làm:** cookie không `HttpOnly` (để JS điền vào hidden field), host-only, tiền tố `__Host-`, có chữ ký HMAC.

### 5.2 Vì sao loại bỏ cookie bridge

- **Đối tượng được lợi:** người đã vào site cũ bằng link có mã, chưa gửi form, quay lại sau ngày hợp nhất bằng URL **không** có `?ref`, **và** không dùng Safari (vì cookie do JS ghi cũng bị giới hạn 7 ngày).
- **Đổi lại phải chịu:** một cookie cấp domain mà mọi subdomain đọc và ghi được, lỗi ghi đè L10, và thêm code trên 3 site cũ.
- **Giảm thiểu thay thế:**
  - Hợp nhất từng site một, chọn thời điểm ít chiến dịch.
  - Nhắc đại sứ dùng link mới.
  - Ô "Người giới thiệu".
  - Đối soát thủ công các lead có `referrer_declared`.

### 5.3 Monthly close, menu quản trị, Looker Studio, AppSheet, trang Tiếng Trung

Xem cột "Lý do" ở mục 4. Mỗi hạng mục sẽ có spec riêng khi được kích hoạt.

### 5.4 Ngưỡng chuyển sang database chuyên dụng

Chuyển khi xảy ra một trong các điều sau:

- Hơn 100.000 dòng trong `leads`.
- Cần phân quyền theo dòng (Sales chỉ thấy lead của mình).
- Có cổng tự phục vụ cho đại sứ.
- Có trên 3 người sửa dữ liệu cùng lúc thường xuyên.
- Thời gian đồng bộ vượt 2 phút mỗi lần chạy.

Schema ở mục 6.5 ánh xạ thẳng sang bảng SQL.

---

## 6. Data flow và API contract đã sửa

### 6.1 Gửi form (trình duyệt → Netlify Forms)

Form HTML có các thuộc tính `name="lead"`, `method="POST"`, `data-netlify="true"`, `netlify-honeypot="bot-field"`. Hidden input `form-name="lead"` do build tự chèn, hoặc khai báo sẵn. Mọi trang dùng **cùng một tên form `lead`**; chương trình phân biệt bằng trường `program`.

Khi gửi bằng JS: `POST /` với `Content-Type: application/x-www-form-urlencoded` [XÁC NHẬN: Netlify Forms không nhận JSON].

| Trường | Bắt buộc | Nguồn | Giới hạn |
|---|---|---|---|
| `form-name` | Có | Cố định `lead` | |
| `bot-field` | — | Honeypot, phải rỗng | |
| `lead_id` | Có | `crypto.randomUUID()` | UUIDv4 |
| `program` | Có | Hidden, theo trang | `ilead` \| `ipass` \| `iglobal` \| `chinese` |
| `form_id` | Có | Hidden | `[a-z0-9-]{1,40}` |
| `page_path` | Có | `location.pathname` | Không kèm query string |
| `consent` | Có | Checkbox | `yes` |
| `consent_version` | Có | Hidden | ví dụ `2027-01-v1` |
| `parent_name` | Có | Input | 2–80 ký tự |
| `phone` | Có | Input | Giữ nguyên regex hiện tại `^(?:\+?84\|0)\d{8,10}$` sau khi bỏ ký tự không phải số |
| `child_name`, `child_grade`, `school`, `goal`, `request_type` | Tùy D9 | Input | ≤ 200 ký tự mỗi trường |
| `referrer_declared` | Không | Input "Người giới thiệu (nếu có)" | ≤ 80 ký tự |
| `ref_touches` | Không | `referral.js` | JSON, tối đa 5 phần tử, ≤ 1.200 ký tự |
| `ref_legacy` | Không | `referral.js` | JSON 3 khóa cũ, ≤ 200 ký tự |
| `client_ts` | Không | `new Date().toISOString()` | Chỉ để tham khảo |

**Hành vi của client:**

1. `lead_id` được tạo khi người dùng bấm gửi lần đầu và lưu trong biến của trang. Mọi retry tự động dùng lại nó. Chỉ tạo `lead_id` mới khi (a) gửi thành công rồi mở form mới, hoặc (b) gửi thất bại **và** người dùng sửa ít nhất một trường trước khi bấm lại.
2. `2xx` → hiện "Đã nhận thông tin" và vô hiệu hóa nút. Mã trả về chính xác cần kiểm chứng trên staging (C7).
3. Lỗi mạng, timeout 15 s, `5xx` → retry tối đa 2 lần (chờ 2 s, rồi 5 s) với **cùng `lead_id`**. Hết retry: hiện lỗi, nút "Gửi lại" và hotline/Zalo (hiển thị số dạng văn bản). Không lưu dữ liệu cá nhân xuống localStorage.
4. `4xx` → hiện lỗi chung kèm hotline, không retry.
5. Nút gửi bị khóa trong lúc đang gửi.
6. Không có JS: form gửi bằng HTML thường, Netlify chuyển tới trang cảm ơn mặc định hoặc tùy chỉnh (khai báo `action="/cam-on/"`).

### 6.2 Đặc tả `ref_touches` (referral.js)

- **Mỗi lượt có mã** (URL chứa `ref` đúng định dạng `^[a-z0-9_-]{2,40}$` sau khi chuyển chữ thường) thêm một phần tử dạng `{"c":"kol008","p":"ilead","t":1767225600,"s":"zalo"}`.
  - `c` là mã, `p` là chương trình của trang, `t` là epoch giây phía client, `s` là `utm_source` (≤ 30 ký tự).
- Không thêm nếu phần tử cuối có cùng `c` và cách nhau dưới 30 phút.
- Giữ **phần tử đầu tiên** và **4 phần tử gần nhất**. Khi vượt 5, bỏ phần tử thứ hai. Cách này giữ được first-touch mà vẫn lưu được các lượt gần đây.
- Lưu trong localStorage khóa `ism.ref.v2`, bọc `try/catch`. Nếu storage bị chặn, chỉ dùng `?ref` trên URL hiện tại.
- `ref_legacy` đọc 3 khóa `ismartReferralCode`, `ismartIpassReferralCode`, `ismartYoungExplorersReferralCode`. Chỉ đọc được khóa **cùng origin** với trang hiện tại [XÁC NHẬN: localStorage gắn với origin].
- Trong giai đoạn còn subdomain riêng: hub và các trang chương trình tiếp tục nối `?ref=<mã của phần tử cuối>` vào link sang chương trình khác (giữ hành vi hiện tại).
- **Tất cả là dữ liệu không tin cậy.** Apps Script kiểm tra lại toàn bộ (6.3, bước 4).

### 6.3 Đồng bộ (Apps Script, trigger mỗi 5 phút)

1. `LockService.getScriptLock().tryLock(0)`. Không lấy được khóa thì thoát và ghi `ops_log`. Cách này xử lý L3: hai lần chạy không bao giờ cùng xử lý.
2. Với mỗi `site_id` trong `config.sites`, gọi `GET /api/v1/sites/{site_id}/submissions` và `...?state=spam` theo trang (`per_page=100`). Đọc tới khi gặp submission có `created_at` nhỏ hơn `watermark - 48h`, hoặc hết trang.
   - Thứ tự sắp xếp và phân trang của endpoint này chưa được tài liệu hóa cụ thể (C8). Nếu phát hiện không sắp theo thời gian, đọc toàn bộ: submission bị xóa sau 30 ngày nên tổng số luôn nhỏ.
3. Nạp tập `submission_id` đã có trong `sync_ledger` và tập `lead_id` đã có trong `leads` vào bộ nhớ.
4. Với mỗi submission:
   - Đã có trong ledger → bỏ qua.
   - Làm sạch (7.1).
   - Kiểm tra:
     - Chuẩn hóa `phone_e164`; không đúng định dạng thì gắn `phone_suspect`, **vẫn ghi**.
     - Đọc `ref_touches`: hỏng JSON, quá 5 phần tử, quá dài, có `t` lớn hơn `received_at + 10 phút` hoặc nhỏ hơn `config.min_touch_epoch` → gắn `touches_invalid`; chỉ giữ phần tử đúng định dạng.
   - `lead_id` **đã có** trong `leads` (khách retry) → **không** ghi dòng mới; chỉ ghi ledger `action=dup_lead_id` kèm `lead_row`.
   - `lead_id` thiếu hoặc sai định dạng → dùng `NF-<submission_id>`.
   - Ngược lại: `appendRow` **một dòng duy nhất** vào `leads`, rồi ghi ledger `action=inserted`.
5. Nếu lỗi xảy ra giữa bước ghi `leads` và ghi ledger, lần chạy sau thấy `lead_id` đã có nên chỉ bổ sung ledger. Không trùng, không mất (L2).
6. Dừng xử lý khi đã chạy 4 phút; phần còn lại để lần sau (L4).
7. Chỉ khi mọi site được đọc thành công mới cập nhật `watermark` = `created_at` lớn nhất đã xử lý.
8. Ghi `ops_log`: thời điểm, số đã đọc, số đã ghi, số trùng, lỗi. Không ghi dữ liệu cá nhân.
9. Lỗi HTTP `401`/`403` → email cảnh báo ngay (token). Lỗi khác 3 lần liên tiếp → email cảnh báo.

**Trigger mỗi đêm (02:00):**

- Tính lại các cột suy diễn (dedupe 6.4, attribution 6.6) cho các dòng `attr_locked = FALSE`.
- Sao lưu workbook (8.4).
- Xóa trên Netlify các submission đã có trong ledger quá `config.netlify_retention_days` (30): `DELETE /api/v1/submissions/{id}`.
- Kiểm tra token sắp hết hạn: `config.token_expires_at - 30 ngày`.
- Kiểm tra "im lặng bất thường": không có lead mới trong 24 giờ, trong khi trung bình 4 tuần trước > 3 lead/ngày.

### 6.4 Dedupe nghiệp vụ (cột suy diễn, sửa tay được)

Quy tắc giữ nguyên như SPEC trước. So với các lead trước có cùng `household_key`, theo thứ tự ưu tiên:

| Thứ tự | Điều kiện | `dup_status` |
|---|---|---|
| 1 | Cùng chương trình, cùng con (tên chuẩn hóa hoặc lớp khi không có tên), trong `config.duplicate_window_days` | `possible_duplicate` (+ `dup_of`) |
| 2 | Khác tên con, hoặc khác lớp khi không có tên | `sibling` |
| 3 | Cùng con, khác chương trình | `multi_program` |
| 4 | Cùng con, cùng chương trình, ngoài cửa sổ | `re_engaged` |
| 5 | Thiếu cả tên con lẫn lớp; hoặc từ 3 tên phụ huynh khác nhau trở lên trên cùng số | `needs_review` |
| 6 | Không có lead trước cùng số | `unique` |

Sales sửa `dup_status_override`, không sửa cột tính tự động. Không bao giờ xóa lead.

### 6.5 Schema workbook `HN Leads` (thay cho 9 tab cũ)

**Tab `leads`**: một dòng cho mỗi lead. Cột A–Z chỉ script ghi (khóa bảo vệ); các cột "SỬA TAY" mở cho Sales.

| Nhóm | Cột |
|---|---|
| Định danh | `lead_id`, `submission_id`, `received_at` (từ `created_at` của Netlify), `data_source` (`live` \| `legacy_ilead` \| `legacy_ipass` \| `legacy_iglobal`), `capture_state` (`verified` \| `netlify_spam` \| `legacy`) |
| Form | `program`, `form_id`, `page_path`, `parent_name`, `phone_raw`, `phone_e164`, `phone_suspect`, `child_name`, `child_grade`, `school`, `goal`, `request_type`, `referrer_declared`, `consent_version` |
| Tracking gốc | `ref_touches_json` (đã lọc), `ref_legacy_json`, `touches_invalid`, `client_env` (nhóm trình duyệt suy từ `user_agent` của submission, không lưu UA đầy đủ) |
| Suy diễn (script) | `household_key`, `dup_status`, `dup_of`, `attr_code`, `attr_program_of_touch`, `attr_reason`, `attr_cross_program`, `attr_policy_version`, `attr_computed_at`, `attr_locked` |
| SỬA TAY | `sales_status` (danh sách thả xuống), `owner`, `sales_note`, `dup_status_override`, `attr_override_code`, `attr_override_reason`, `attr_override_by` |

**Tab `codes`**: `code` (khóa, chữ thường; mã cũ bị trùng dùng dạng `kol008@ilead`), `match_code` (mã thực tế trên URL), `match_program` (rỗng = mọi chương trình), `ambassador_name`, `manager`, `status` (`active` \| `paused` \| `ended`), `valid_from`, `valid_to`, `origin`, `note`.

**Tab `config`**: cặp `key | value | mô tả | người duyệt | ngày duyệt`. Các khóa:

- Chính sách: `policy_version`, `attr_model`, `attr_window_days`, `cross_program`, `duplicate_window_days`, `credit_basis`.
- Kỹ thuật: `sites` (danh sách `site_id`), `watermark`, `netlify_retention_days`, `min_touch_epoch`, `token_expires_at`, `alert_emails`.

Chỉ Trưởng Marketing sửa nhóm chính sách. Mỗi lần đổi chính sách phải tăng `policy_version`.

**Tab `sync_ledger`**: `submission_id`, `lead_id`, `action` (`inserted` \| `dup_lead_id` \| `rejected`), `lead_row`, `synced_at`. Chỉ script ghi.

**Tab `ops_log`**: `at`, `job`, `counts_json`, `error`. Không chứa dữ liệu cá nhân. Giữ 180 ngày.

**Tab `monthly_close`** (sau MVP): bản chụp `lead_id`, `attr_code`, `attr_reason`, `period`, `closed_at`, `closed_by`.

### 6.6 Thuật toán attribution (chạy mỗi đêm, dòng chưa khóa)

1. Có `attr_override_code` → dùng nó, lý do `MANUAL`.
2. Dòng lịch sử → dùng mã đã ghi lúc gửi, lý do `LEGACY_AS_RECORDED`, khóa ngay khi import (L9).
3. Ứng viên = các touch hợp lệ định dạng, cộng với mã đọc từ `ref_legacy` (không có thời điểm, xếp sau mọi touch có thời điểm).
4. Lọc các touch còn trong thời hạn: `received_at - t <= attr_window_days`. Touch từ `ref_legacy` chỉ được dùng nếu không có touch nào có thời điểm, và có lý do riêng `LEGACY_LOCAL_NO_TIME`.
5. Ánh xạ mã → đại sứ qua `codes`:
   - Khớp `match_code` và `match_program` (rỗng = mọi chương trình).
   - Trạng thái `active` tại thời điểm `t`, hoặc tại `received_at` nếu không có `t`.
   - Touch không ánh xạ được thì bỏ qua (L8), nhưng ghi nhận lý do nếu không còn ứng viên nào.
6. `attr_model = first_touch` → chọn ứng viên **sớm nhất** còn lại; `last_touch` → chọn **muộn nhất** (L7).
7. Không còn ứng viên → lý do theo thứ tự: `NO_CODE`, `EXPIRED`, `UNKNOWN_CODE`, `INACTIVE_CODE`.
8. Chương trình của touch khác `program` → `attr_cross_program = TRUE`. Áp `config.cross_program`: `credit` | `no_credit`.
9. `dup_status` (hoặc bản sửa tay) là `possible_duplicate` → lý do `DUPLICATE`, không ghi nhận.
10. Số điện thoại lead trùng số của đại sứ → `SELF_REFERRAL`. Cột số điện thoại đại sứ để ở mục sau MVP; trước đó Sales kiểm tra tay.

---

## 7. Bảo mật

### 7.1 Formula injection và kiểu dữ liệu

- Khi tạo tab `leads`: đặt **mọi cột văn bản** sang định dạng Plain text (`setNumberFormat('@')`) trước khi có dữ liệu.
- Hàm `sanitizeCell(v)`:
  - Ép kiểu sang chuỗi, cắt độ dài tối đa.
  - Bỏ ký tự điều khiển.
  - Nếu ký tự đầu là `=`, `+`, `-`, `@`, `\t`, `\r` hoặc `\n` thì thêm tiền tố `'`.
  - Áp cho **mọi** giá trị đến từ người dùng, kể cả `phone_e164` (`+84…`).
- Không dùng `setFormula`/`setFormulas` cho dữ liệu người dùng. Báo cáo dùng công thức ở tab riêng, tham chiếu sang.
- Bảng xuất CSV cho Excel cũng dùng cùng quy tắc tiền tố.

### 7.2 Dữ liệu attribution từ client

- Mọi trường `ref_*` có thể bị làm giả (một đại sứ tự gửi form với mã của mình). Kỹ thuật không chứng minh được click là thật.
- **Biện pháp:**
  - Kiểm tra định dạng, độ dài và mốc thời gian như ở 6.3.
  - `received_at` lấy từ thời gian của Netlify, không lấy giờ client.
  - Quyền lợi tài chính chỉ tính trên `credit_basis` = lead đã được Sales xác minh (`qualified` hoặc `enrolled`) (D4).
  - Báo cáo bất thường hằng tuần: một mã có từ 5 lead trở lên trong 1 giờ; nhiều lead cùng mã có cùng `household_key`; tỷ lệ `phone_suspect` cao theo mã.

### 7.3 Phân quyền Google Sheets

| Vai trò | Quyền |
|---|---|
| Tài khoản tổ chức chạy script (chủ sở hữu) | Chủ sở hữu file, chạy trigger |
| Người phụ trách hệ thống + 1 admin dự phòng | Editor |
| Trưởng Marketing | Editor; có quyền sửa nhóm chính sách trong `config` và các cột override attribution |
| Sales | Editor nhưng **protected ranges** chặn mọi cột trừ nhóm SỬA TAY |
| Người xem báo cáo | Viewer trên workbook báo cáo riêng, không có dữ liệu cá nhân |

- Chia sẻ chỉ trong domain công ty; không bật "Anyone with the link".
- Tắt tải xuống, in và sao chép với Viewer.
- Protected ranges đặt bằng script lúc khởi tạo, để có thể tạo lại.

### 7.4 Audit log

- **Thay đổi tay:** dựa vào Version history của Google Sheets (ai sửa, lúc nào) cùng 3 cột bắt buộc `attr_override_reason`/`attr_override_by`.
- Một **installable onEdit trigger** điền `attr_override_by` bằng email người sửa. Việc lấy email người sửa trong cùng domain Workspace cần kiểm chứng (C11).
- **Thay đổi bởi script:** ghi `ops_log` (số lượng, không có dữ liệu cá nhân) và `sync_ledger`.
- **Thay đổi chính sách:** mỗi khóa trong `config` có `người duyệt` + `ngày duyệt`; đổi `policy_version` khi đổi bất kỳ khóa chính sách nào.
- Tab `audit` riêng: sau MVP, chỉ khi có menu quản trị.

### 7.5 Tách staging và production

| | Staging | Production |
|---|---|---|
| Netlify site | Site riêng (ví dụ `ismart-online-staging`), domain `*.netlify.app`, có `noindex` | Site chính |
| Netlify Forms | Của site staging | Của site chính |
| Workbook | `HN Leads – STAGING` | `HN Leads` |
| Apps Script | Project riêng, gắn workbook staging | Project riêng |
| Token Netlify | Token riêng của tài khoản chỉ có quyền trên site staging (nếu Netlify cho phép theo vai trò — C6) | Token riêng |
| Mã đại sứ thử | Tiền tố `t-` | Không được có tiền tố `t-` (script từ chối) |

Script đọc `config.environment`. Nếu khác tên workbook thực tế thì dừng và cảnh báo, để ngăn token staging ghi vào production và ngược lại.

### 7.6 Lưu trữ và xóa dữ liệu cá nhân

| Nơi chứa | Dữ liệu cá nhân | Thời hạn | Cơ chế xóa |
|---|---|---|---|
| Netlify Forms | Có | 30 ngày sau khi đã vào ledger | Trigger đêm gọi `DELETE` |
| Email thông báo của Netlify | Có | — | **Tắt** thông báo email của Netlify Forms; cảnh báo của script không chứa dữ liệu cá nhân |
| `leads` | Có | Theo D10 (đề xuất: lead không chuyển đổi được ẩn danh sau 24 tháng) | Trigger tháng: xóa trắng các cột cá nhân, giữ `household_key` và số liệu |
| Bản sao lưu | Có | 35 ngày, xoay vòng | Trigger đêm xóa bản quá hạn trong thư mục backup |
| `ops_log`, `sync_ledger` | Không | 180 ngày / vĩnh viễn | — |
| Sheet cũ (snapshot) | Có | Theo D10 | Ẩn danh cùng đợt với `leads` |

Yêu cầu xóa của một phụ huynh: tìm theo số điện thoại trên mọi nơi ở bảng trên (kể cả backup còn hạn) và ghi nhận vào sổ yêu cầu.

### 7.7 Secret hết hạn hoặc bị đổi

- **Netlify PAT:**
  - Tạo với ngày hết hạn 12 tháng [XÁC NHẬN: PAT có ngày hết hạn]; tạo dưới tài khoản tổ chức, không phải tài khoản cá nhân.
  - Lưu trong Script Properties, không lưu trong sheet.
  - Ghi ngày hết hạn vào `config.token_expires_at`.
  - Đổi mật khẩu tài khoản Netlify làm mọi PAT mất hiệu lực [XÁC NHẬN].
- **Khi token hết hạn hoặc bị đổi:**
  - Đồng bộ nhận `401` → email ngay.
  - Dữ liệu **không mất** vì nằm ở Netlify cho tới khi đồng bộ được (vẫn còn trong hạn 30 ngày trước khi bị xóa).
  - Quy trình xoay: tạo token mới → cập nhật Script Properties → chạy "Sync now" → thu hồi token cũ.
- **Thời hạn khắc phục bắt buộc:** dưới 7 ngày. Nếu quá, tạm dừng việc xóa submission trên Netlify (trigger đêm chỉ xóa khi ledger có bản ghi) — điều kiện này đã nằm sẵn trong logic.

---

## 8. Kế hoạch migration và rollback

### 8.1 R1 — Ổn định (trên 3 site hiện tại)

1. Kiểm tra điều kiện mục 10. Chuyển tài khoản về tổ chức.
2. Tạo workbook staging, Apps Script staging, site staging. Chạy toàn bộ test mục 11 của tài liệu này.
3. Bật form detection trên 3 site production.
4. Triển khai lần lượt từng site (site ít lead nhất trước):
   - Form chuyển sang Netlify Forms; `referral.js` và `lead-form.js` mới.
   - **Không xóa** Apps Script cũ: tab trình duyệt cũ hoặc bản cache cũ vẫn gửi được vào sheet cũ.
5. Thêm `site_id` vào `config.sites`. Theo dõi 3 ngày rồi mới chuyển site tiếp theo.
6. Import lịch sử (8.3). Chạy lại import mỗi ngày trong 14 ngày để bắt các lead lẻ vẫn đi vào sheet cũ (ID xác định nên không trùng).
7. Sau 14 ngày không có lead mới vào sheet cũ: đặt sheet cũ chỉ đọc. Giữ deployment Apps Script cũ thêm 30 ngày rồi mới tắt.
8. Sửa canonical, thêm robots và sitemap trên 3 site.

### 8.2 R2 — Microsite MVP

Giữ kế hoạch URL của SPEC trước (mục 9.3), với các thay đổi sau:

- Bỏ bước cookie bridge.
- Site hợp nhất dùng **cùng tên form `lead`**; thêm `site_id` của site mới vào `config.sites`; giữ `site_id` cũ trong cấu hình thêm 30 ngày.
- Các bước:
  1. Bảng ánh xạ URL đầy đủ.
  2. Redirect `https://<cũ>/* https://<mới>/<prefix>/:splat 301!` cho từng domain alias. Netlify tự chuyển tiếp query string [XÁC NHẬN].
  3. Sửa `data-ilead-root` và `404.html` của iLEAD.
  4. Chuyển từng site cách nhau ít nhất 1 tuần.
  5. Change of Address trong Search Console chỉ sau 2 tuần redirect ổn định, và chỉ khi có traffic tự nhiên đáng kể.

### 8.3 Import lead lịch sử

1. Sao chép 3 sheet cũ thành snapshot chỉ đọc.
    - **Cấu trúc đã xác nhận từ mã Apps Script:** cả 3 sheet có tab `Leads`, 10 cột theo cùng thứ tự: `Thời gian` (A, do server ghi bằng `new Date()`), `Phụ huynh`, `Số điện thoại`, `Họ tên con`, `Lớp`, `Trường`, `Mục tiêu`, `Nhu cầu`, `refCode` (`direct` khi không có mã), `Trang nguồn` (URL đầy đủ của trang lúc gửi).
    - Script iGLOBAL gắn trực tiếp vào sheet; iLEAD và iPASS mở sheet theo ID.
2. `lead_id = LEG-<ILEAD|IPASS|IGLOBAL>-<số dòng>`. `received_at` = cột A (thời gian server), luôn có. Không script nào lưu `submittedAt`, nên không dùng trường này.
    - Cột `Trang nguồn` là URL đầy đủ, có thể chứa `?ref=` và `utm_*`. Tách lấy `page_path`. Nếu URL có `ref` hợp lệ khác với `refCode` thì ghi vào `ref_legacy_json` để đối soát (refCode là mã đầu tiên lưu trong trình duyệt; ref trên URL là lượt truy cập lúc gửi).
    - Số điện thoại iGLOBAL: áp quy tắc khôi phục số 0 ở L22.
3. Áp `sanitizeCell` và chuẩn hóa số điện thoại giống đồng bộ.
4. `refCode = direct` → rỗng. Mã khác → ghi `attr_code` theo `LEGACY_AS_RECORDED`, `attr_locked = TRUE`.
5. Bảng mã × sheet. Mã xuất hiện ở nhiều sheet → danh sách cho Marketing xác nhận (D8):
   - Cùng người → một dòng `codes` với `match_program` rỗng.
   - Khác người → dòng `kol008@ilead` và `kol008@ipass` có `match_program`.
   - Chưa xác nhận → lead lịch sử có `attr_reason = LEGACY_NEEDS_REVIEW`.
6. Chạy thử trên bản sao. Đối chiếu: số dòng vào = số dòng ra + số dòng loại (có lý do); số lead theo mã khớp bản cũ; kiểm tay 20 dòng ngẫu nhiên.

### 8.4 Sao lưu và rollback

**Sao lưu:** mỗi đêm `DriveApp.getFileById(...).makeCopy()` vào thư mục backup chỉ admin truy cập, giữ 35 ngày.

**Khôi phục không đè dữ liệu (L12):**

1. Không bao giờ copy toàn bộ bản backup đè lên `leads`.
2. Mở bản backup gần nhất **trước** thời điểm hỏng.
3. Với các dòng có `lead_id` bị hỏng: thay dòng hiện tại bằng dòng trong backup (giữ các dòng mới hơn).
4. Dòng bị xóa nhầm: thêm lại từ backup theo `lead_id`.
5. Lead phát sinh sau thời điểm backup mà cũng bị hỏng: xóa bản ghi tương ứng trong `sync_ledger` rồi chạy đồng bộ lại. Netlify vẫn còn submission (dưới 30 ngày).
6. Cột SỬA TAY phát sinh sau backup: lấy lại từ Version history của Sheets.
7. Chạy lại tính attribution.

**Rollback theo lớp:**

| Lớp | Cách quay lại | Thời gian | Mất lead? |
|---|---|---|---|
| Website | Netlify: publish lại deploy trước | 1–2 phút | Không |
| Đường ghi form (R1) | Deploy lại bản form cũ gửi Apps Script cũ (deployment cũ còn chạy theo 8.1) | 1 deploy | Không; submission đã vào Netlify vẫn được đồng bộ |
| Đồng bộ Apps Script | Tắt trigger; quay về version trước | 2 phút | Không, dữ liệu chờ ở Netlify |
| Attribution / dedupe | Sửa `config` hoặc code rồi chạy lại; cột suy diễn tính lại được | Vài phút | Không |
| Redirect (R2) | Gỡ rule + alias; site cũ còn deploy | 1–2 phút | Không |
| DNS | Trỏ về site cũ; hạ TTL xuống 300 s trước 1 tuần | 5 phút + TTL | Không |
| Search Console | Hủy Change of Address; gỡ redirect | Vài ngày để Google đọc lại | Không liên quan |
| Dữ liệu | Khôi phục bằng gộp, như trên | 15–60 phút | Không |

---

## 9. Ước tính chi phí và ngày công

### 9.1 Chi phí vận hành (tham chiếu tháng 12/2026, phải kiểm lại theo tài khoản thực)

| Hạng mục | Chi phí | Ghi chú |
|---|---|---|
| Netlify, gói credit-based | Free 0 USD (300 credit); Personal 9 USD/tháng (1.000 credit); Pro 20 USD/tháng [XÁC NHẬN bảng giá] | Băng thông 20 credit/GB. Chọn gói theo số liệu dùng thực tế 3 tháng (C2). Hết credit thì **mọi site bị tạm dừng** |
| Netlify Forms | 0 trên gói credit-based ("free and unlimited") [XÁC NHẬN]; Legacy: 100 submission/site/tháng [XÁC NHẬN] | |
| Netlify API | 0; giới hạn 500 request/phút [XÁC NHẬN] | Đồng bộ dùng vài chục request mỗi giờ |
| Google Workspace (Apps Script, Sheets, Drive) | Đã có [GIẢ ĐỊNH] | Apps Script miễn phí trong hạn mức |
| Không còn cần | Blobs, Function, Edge Function | |

**Hiện trạng (xác nhận 01/12/2026):** đang dùng Pro 3.000 credit/tháng, không phát sinh thêm chi phí hosting. Còn phải kiểm tra:

- Auto-recharge có đang bật không. Nếu tắt, hết credit thì mọi site bị tạm dừng.
- Mức dùng credit 3 tháng gần nhất, để đặt cảnh báo ở 70%.

### 9.2 Ngày công (một người, có AI coding agent hỗ trợ)

| Hạng mục | Ngày công |
|---|---|
| Kiểm tra điều kiện, chuyển tài khoản, dựng staging | 1–2 |
| `lead-form.js` + `referral.js` + thay form trên 3 site | 2–3 |
| Apps Script đồng bộ + làm sạch + ledger + cảnh báo + xóa trên Netlify + sao lưu | 3–4 |
| Dedupe + attribution + `codes`/`config` + báo cáo pivot | 2–3 |
| Import lịch sử + xử lý mã trùng | 1–2 |
| SEO: canonical, robots, sitemap | 0,5 |
| Test (mục 11 + thiết bị thật) | 2 |
| **Tổng R1** | **12–17** |
| R2: hợp nhất, redirect, sửa đường dẫn, hub go-live, test | 6–9 |
| **Tổng MVP (R1 + R2)** | **18–26** |
| Sau MVP: menu quản trị + QR | 3–4 |
| Sau MVP: monthly close | 1 |
| Sau MVP: Edge cookie | 2 |
| Sau MVP: Looker Studio | 1 |

So với SPEC cũ: MVP giảm khoảng 25–35% ngày công, số thành phần tự bảo trì giảm từ 6 xuống 2 (JS tĩnh + Apps Script).

---

## 10. Điều kiện cần xác nhận trước khi viết code

### 10.1 Tài khoản và hạ tầng — lấy từ tài khoản thực tế

| ID | Thông tin | Ở đâu | Ảnh hưởng nếu khác giả định |
|---|---|---|---|
| C1 | Tên team Netlify sở hữu 3 site; owner là ai; tài khoản cá nhân hay tổ chức | Netlify → Team settings | **Đã rõ (01/12):** người phụ trách là Owner, team đã có thêm một Owner khác |
| C2 | Gói: **Legacy hay credit-based**; tên gói; mức dùng credit hoặc băng thông 3 tháng gần nhất; auto-recharge; phương thức và người thanh toán | Netlify → Billing / Usage | **Đã rõ (01/12):** Pro, credit-based, 3.000 credit/tháng; mức dùng gần đây thấp; công ty thanh toán. **Auto-recharge giữ TẮT theo quyết định D17**: nếu credit hết (quảng cáo tăng đột biến, bot), cả 3 site bị tạm dừng; biện pháp theo dõi ở D17 |
| C3 | Hạn mức form hiện tại và số submission/tháng (nếu Legacy) | Netlify → Forms → Usage | **Không còn áp dụng:** gói credit-based được dùng form miễn phí, không giới hạn |
| C4 | Ai quản lý DNS `ismart.edu.vn`; ai đang trỏ `online.ismart.edu.vn` (đang lỗi SSL) | Bộ phận IT | R2 |
| C5 | Tài khoản Google Workspace của tổ chức sẽ sở hữu Apps Script và workbook; edition Workspace | IT | **Một phần đã rõ (01/12):** Sheets và Apps Script do tài khoản Workspace của người phụ trách sở hữu. Đề xuất: đặt workbook mới `HN Leads` (kèm script gắn với nó) trong **Shared Drive** của công ty, để quyền sở hữu thuộc tổ chức chứ không thuộc một người. Còn thiếu: edition Workspace có Shared Drive không. Trigger và Netlify token sẽ chạy dưới tài khoản nào cũng phải ghi rõ trong tài liệu bàn giao |
| C6 | Netlify có cho tạo thành viên giới hạn quyền theo site để PAT chỉ có quyền tối thiểu không | Netlify → Team members / roles | Nếu không: tài khoản riêng, chỉ nằm trong team chứa đúng các site cần |

### 10.2 Hành vi kỹ thuật — kiểm chứng trên staging

| ID | Thông tin | Ảnh hưởng nếu khác giả định |
|---|---|---|
| C7 | Netlify Forms qua AJAX trả mã gì khi thành công / lỗi; submission có xuất hiện qua API ngay sau khi trả lời không | **Đã kiểm chứng (01/12, site thử riêng):** thành công → `200`, không redirect, body là HTML của trang `action`. Sai hoặc thiếu `form-name`, hoặc gửi JSON → `404`. Honeypot bị điền → vẫn `200` nhưng không lưu ở đâu cả. Gửi bằng `fetch` từ trình duyệt mất khoảng 0,35 giây; submission xuất hiện qua API sau khoảng 1 giây. Tiếng Việt được lưu đúng. Client: `response.ok` = thành công, mọi mã khác = lỗi |
| C8 | Endpoint submissions: phân trang, thứ tự sắp xếp, trường `created_at`, `id`, dữ liệu trường form nằm ở khóa nào; submission spam có cùng cấu trúc không | **Đã kiểm chứng (01/12):** `GET /api/v1/sites/{id}/submissions` sắp xếp mới nhất trước; `per_page` + `page` hoạt động; có header `Link`. Mỗi bản ghi có `id`, `number`, `created_at`, `form_id`, `form_name`; trường form nằm trong `data.*`. Netlify tự thêm `data.ip`, `data.user_agent`, `data.referrer`. `?state=spam` trả danh sách spam cùng cấu trúc. **`netlify api` (CLI) bỏ qua tham số `state`** nên Apps Script phải gọi REST trực tiếp. Xem L27–L29 |
| C9 | LadiPage có lấy được `?ref` vào trường ẩn không | Trang Tiếng Trung trong R1 |
| C11 | Installable onEdit có lấy được email người sửa trong cùng domain không | Audit cột override |

### 10.3 Nghiệp vụ và dữ liệu

| ID | Thông tin | Ảnh hưởng nếu khác giả định |
|---|---|---|
| C10 | **Công ty đã có CRM nhận lead chưa**; nếu có, CRM có form/API không | **Đã rõ (01/12):** chưa có CRM nhận lead. Loại phương án F; Google Sheets là nơi lưu lead |
| C12 | Số đại sứ đang hoạt động; số mã đã phát; có thưởng/hoa hồng không, tính theo lead hay theo học viên nhập học | `monthly_close`, `credit_basis`, mức chặt của chống gian lận |
| C13 | Số lead/tháng thực tế mỗi chương trình và đỉnh khi chạy quảng cáo | Hạn mức, gói Netlify, ngưỡng cảnh báo "im lặng" |
| C14 | Danh sách link đại sứ và QR đang lưu hành (gồm dạng path nếu có) | Bảng redirect R2 |
| C15 | Mã Apps Script cũ và cấu trúc 3 sheet cũ | **Đã rõ (01/12):** đã đọc mã 3 script; cấu trúc ở 8.3, lỗi ở 1.3. Kiểm tra cột C sheet iGLOBAL: bỏ qua theo quyết định của người phụ trách (L22) |

### 10.3b Quyết định mới phát sinh

- **D17 — Auto-recharge Netlify: ĐÃ QUYẾT (01/12) giữ TẮT.** Hệ quả phải chấp nhận: nếu dùng hết 3.000 credit trong tháng, cả 3 site và microsite bị tạm dừng tới kỳ sau hoặc tới khi nạp tay. Biện pháp bù bắt buộc:
    - Bật thông báo mức dùng của Netlify (nếu có) gửi tới 2 Owner.
    - Có người kiểm tra trang Usage hằng tuần, hằng ngày trong tuần đầu mỗi chiến dịch quảng cáo lớn.
    - Ngưỡng hành động: dùng quá 70% credit trước ngày 20 của chu kỳ → nạp tay hoặc giảm tải (nén ảnh/video, tạm dừng quảng cáo).
    - Video nền của hub phải được nén hoặc chuyển ra nơi lưu khác trước R2, vì băng thông là nguồn tiêu credit lớn nhất (20 credit/GB).

### 10.4 Quyết định nghiệp vụ tối thiểu cho R1

Giữ ID của SPEC trước:

- **D2** mô hình attribution
- **D3** thời hạn
- **D5** xuyên chương trình
- **D6** nhiều con / nhiều chương trình
- **D7** cửa sổ trùng
- **D8** mã cũ trùng
- **D9** trường dữ liệu trẻ em
- **D10** thời hạn lưu
- **D11** thông báo xử lý dữ liệu
- **D13** tài khoản tổ chức

R2 cần thêm **D1** (tên domain) và **D14** (trang Tiếng Trung). **D4** chỉ cần trước khi tính thưởng.

---

## 11. Test case mới cho các failure scenario

Chạy trên staging. Mã thử có tiền tố `t-`. Không gửi lead thử vào production.

| ID | Tình huống | Cách tạo | Kết quả đúng |
|---|---|---|---|
| F01 | Netlify đã lưu nhưng client mất phản hồi, rồi retry | Chặn response bằng DevTools hoặc proxy sau khi request đã đi | 2 submission cùng `lead_id`; đồng bộ ra **1 dòng** `leads`, ledger có `inserted` + `dup_lead_id` |
| F02 | Script chết giữa ghi `leads` và ghi ledger | Cờ test ném lỗi ngay sau `appendRow` | Lần chạy sau chỉ bổ sung ledger; không trùng dòng |
| F03 | Hai lần đồng bộ chồng nhau | Chạy tay "Sync now" khi trigger đang chạy | Lần thứ hai thoát vì khóa; `ops_log` ghi `locked` |
| F04 | Đồng bộ vượt 4 phút | Tạo 1.000 submission staging | Dừng đúng hạn; lần sau xử lý tiếp; watermark chỉ tăng khi đọc đủ |
| F05 | API lỗi 5xx / timeout giữa chừng phân trang | Cờ test giả lỗi ở trang 2 | Watermark không đổi; dữ liệu trang 1 đã ghi không bị ghi lại |
| F06 | Token hết hạn / bị thu hồi | Dùng token đã thu hồi | Email cảnh báo; không xóa gì trên Netlify; sau khi đổi token, đồng bộ đủ |
| F07 | Submission bị Akismet coi là spam | Gửi nội dung giống spam | Có dòng với `capture_state = netlify_spam` |
| F08 | Formula injection | `parent_name = =HYPERLINK("http://x","a")`, `goal = +1+1`, `school = @SUM(A1)`, `-2+3` | Hiển thị đúng chuỗi, không thành công thức |
| F09 | Số điện thoại `+84…` và số lạ | `+84 901 234 567`; `0123456` | `phone_e164` là text; số lạ được ghi kèm `phone_suspect` |
| F10 | Mã sai đứng trước mã đúng (L8) | Mở `?ref=t-khongco`, rồi `?ref=t-amb1`, gửi | `attr_code = t-amb1` |
| F11 | First-touch hết hạn (L7) | Đặt `attr_window_days = 1`; touch A với `t` cách 3 ngày, touch B hôm nay | Ghi nhận B |
| F12 | Touches bị làm giả | `ref_touches` có 50 phần tử, `t` ở tương lai, JSON hỏng | `touches_invalid = TRUE`; chỉ giữ phần tử hợp lệ |
| F13 | Lead lịch sử | Import mẫu | `LEGACY_AS_RECORDED`, `attr_locked = TRUE`; chạy lại attribution không đổi |
| F14 | Mã cũ trùng giữa chương trình | `kol008` ở sheet iLEAD và iPASS, khác người | Tách đúng theo `match_program` |
| F15 | Khôi phục sau sự cố | Xóa nhầm 10 dòng, sửa sai 5 dòng, sau đó có 3 lead mới | Khôi phục theo 8.4; đủ 10 + 5 + 3, không mất cột SỬA TAY |
| F16 | Staging ghi nhầm production | Chạy script staging với `config.environment = production` | Script dừng và cảnh báo |
| F17 | Mã `t-` ở production | Đưa mã `t-` vào `codes` production | Script từ chối, cảnh báo |
| F18 | 50 submission trong 10 giây | Script gửi tới site staging | 50 dòng, không mất, không trùng |
| F19 | Không có JavaScript | Tắt JS, gửi form | Netlify lưu; dòng có `ref_touches_json` rỗng |
| F20 | Xóa trên Netlify | `netlify_retention_days = 0` trên staging | Chỉ xóa submission đã có ledger; submission chưa đồng bộ không bị xóa |
| F21 | Người dùng sửa form sau lỗi rồi gửi lại (L6) | Lỗi mạng → sửa số điện thoại → gửi | `lead_id` mới; nếu lần đầu thực ra đã lưu thì có 2 dòng, dòng sau `possible_duplicate` |
| F22 | Phụ huynh nhiều con / nhiều chương trình | 3 lead cùng số: con A iPASS, con B iPASS, con A iLEAD | `unique`, `sibling`, `multi_program` |
| F23 | localStorage bị chặn | Safari Private hoặc chặn storage | Lead vẫn gửi được; touch chỉ từ URL hiện tại |
| F24 | Redirect giữ mã (R2) | Mọi URL trong bảng ánh xạ có `?ref=t-amb1&utm_source=zalo` | 301 một bước, giữ đủ query |
| F25 | Im lặng bất thường | Tắt trigger đồng bộ 24 giờ trên staging (đặt ngưỡng thấp) | Email cảnh báo |
| F26 | Site mới chưa bật nhận diện form (L28) | Gửi form tới site có `ignore_html_forms = true` | Client nhận `404`, hiện lỗi + hotline; checklist triển khai phát hiện trước go-live |
| F27 | Lead hợp lệ bị Akismet coi là spam (L27) | Lấy submission thật đã bị đưa vào spam trên staging | Có dòng `capture_state = netlify_spam` trong `leads` |

Giữ lại các test T01–T15, T21, T23, T25–T27 của SPEC trước, đổi cách kiểm từ `/api/leads` sang Netlify Forms + đồng bộ. Bỏ T09 (cookie chữ ký), T16 (bridge), T18–T20 (outbox), T22 (thay bằng F18), T24 (rate limit).

---

## 12. Tiêu chí nghiệm thu MVP

Chỉ gồm những gì nằm trong phạm vi MVP ở mục 4.

**R1**

- [ ] C1, C2 (phần còn thiếu), C5, C7, C8, C10, C15 đã có câu trả lời bằng văn bản. D2, D3, D5–D11, D13 đã duyệt và nằm trong `config`.
- [ ] Repo, Netlify, Apps Script, workbook thuộc tài khoản tổ chức, có 2 admin.
- [ ] Netlify ở gói credit-based (hoặc đã chuyển sang phương án B), có cảnh báo mức dùng.
- [ ] F01–F23 đạt trên staging; T01–T08, T10–T12, T21, T23, T25–T27 đạt.
- [ ] Production chạy 14 ngày: mọi submission trong Netlify đều có dòng trong `leads` (đối chiếu số lượng hằng ngày); 0 dòng trùng `lead_id`.
- [ ] Không còn `no-cors` trong code; không còn canonical trỏ `github.io` / `netlify.app`; có robots và sitemap.
- [ ] Thông báo xử lý dữ liệu có link tại mọi form; email thông báo của Netlify Forms đã tắt; trigger xóa và sao lưu đã chạy ít nhất 1 lần.
- [ ] Import lịch sử khớp đối chiếu; mọi mã cũ trùng đã được xác nhận hoặc ở `LEGACY_NEEDS_REVIEW`.

**R2**

- [ ] D1, D14 đã duyệt; C4, C14 đã có.
- [ ] F24 đạt với 100% URL trong bảng ánh xạ và danh sách QR.
- [ ] Site hợp nhất đã bật nhận diện form (`ignore_html_forms = false`), F26 đạt; một submission thử trên deploy preview xuất hiện trong `leads`.
- [ ] 14 ngày sau mỗi lần chuyển: số lead/ngày không giảm quá 20% so với 4 tuần trước (đã điều chỉnh theo chi tiêu quảng cáo); 0 lỗi 404 với URL trong bảng ánh xạ.

**Không thuộc tiêu chí MVP:** Looker Studio, monthly close, menu quản trị, Edge cookie, trang Tiếng Trung dựng lại, AppSheet, điểm Lighthouse. Điểm Lighthouse được giữ làm mục tiêu nhưng không chặn go-live, vì R1 không thay đổi giao diện.

---

## 13. Ràng buộc cho AI Coding Agent

- Chỉ bắt đầu khi mục 10 và mục 12 (dòng đầu R1) đã được người phụ trách xác nhận.
- Làm trên staging. Deploy production, đổi DNS, Change of Address, xóa dữ liệu thật, gửi lead thật: chỉ khi người phụ trách cho phép riêng từng lần.
- Không commit token, secret hay URL Apps Script vào repo.
- Không ghi dữ liệu cá nhân vào log, `ops_log`, email cảnh báo hay commit message.
- Không đổi giao diện trang trừ phần form (thêm ô "Người giới thiệu", checkbox đồng ý, thông báo trạng thái).
- Mọi giá trị nghiệp vụ đọc từ `config`, không viết cứng trong code.
- Cập nhật `AGENTS.md` của repo với cấu trúc, quy trình chạy staging và quy trình xoay token.
