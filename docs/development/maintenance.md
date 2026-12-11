# Bảo trì và đối soát — BE-033

## Cấu hình và gọi

- `MAINTENANCE_SECRET`: secret ngẫu nhiên riêng, ít nhất 32 ký tự, dành cho
  `POST /api/v1/maintenance/reconcile`.
- `CRON_SECRET`: secret ngẫu nhiên riêng của nền tảng, ít nhất 32 ký tự, dành cho
  `GET /api/v1/maintenance/cron`. Vercel gửi `Authorization: Bearer <secret>`.
- Không dùng JWT secret, cookie Admin hoặc query string làm credential. Không
  ghi secret vào source, log hoặc bằng chứng. Thiếu/sai cấu hình trả 503;
  credential không đúng trả 401 trước khi truy cập database.
- `vercel.json` khai báo cron `0 18 * * *` (18:00 UTC, tức 01:00 hôm sau tại
  Việt Nam). Lịch chạy phụ thuộc nền tảng; quyền hết hạn vẫn do API kiểm tra.

Hai endpoint gọi cùng `reconcileMaintenance`. Công cụ vận hành gửi Bearer secret
qua header, không cần body, CSRF hoặc Idempotency-Key. Chỉ chạy trên môi trường
được phép; source không tự chạy bảo trì khi import hoặc khởi động server.

## Giới hạn và kết quả

Response giữ envelope `{data: {processed, remaining}, meta}`:

- Một lượt dành tối đa 100 bước cho tất cả nhóm công việc, kể cả bước thất bại.
  Mỗi document học riêng được gán hạn/xóa là một bước; mỗi tài nguyên điều phối
  hoặc phiên là một bước cùng transaction guard/giải phóng giữ chỗ liên quan.
  Một mã mời có nhiều yêu cầu không được xử lý bằng cascade không giới hạn.
- `processed` đếm bước không phát sinh lỗi. Bước đã được lượt chạy khác hoàn tất
  có thể thành no-op hợp lệ. `remaining` kiểm kê các bước còn cần làm sau commit;
  đây không phải snapshot nguyên tử khi request/cron khác đang chạy.
- Bước lỗi ghi `MAINTENANCE_RESOURCE_FAILED`, không ghi lỗi thô, credential hoặc
  nội dung riêng. Log tổng `MAINTENANCE_RECONCILED` chứa số xử lý/còn lại/lỗi.
  HTTP 200 không khẳng định mọi side effect LiveKit đã thành công; phải xem
  `remaining`, log và `mediaCleanup.state`.
- Khi còn việc, gọi lại endpoint có xác thực. Không reset deadline, version,
  trạng thái cuối hoặc bộ đếm thống kê để thử lại. Dữ liệu đã xóa và marker đã
  cập nhật là điểm tiếp tục bền vững; không phụ thuộc bộ nhớ của Function.

## Dữ liệu được xử lý

1. Giải phóng lease tìm kiếm hết hạn; hết hạn proposal/mã mời/yêu cầu vào phòng;
   sửa giữ chỗ còn sót theo nguồn. Chỉ giải phóng đúng mode/resource hiện tại,
   không tự đưa người dùng trở lại tìm kiếm.
2. Đối soát phiên mở với LiveKit qua service hiện có, xử lý deadline logic và
   screen-share, thử lại thu hồi media của phiên ended. Không tính thời gian
   offline thành thời lượng luyện tập. Lỗi media giữ trạng thái chờ xử lý.
3. Cố định hạn khách từ `endedAt + 15 phút`, không kéo dài hạn đã ngắn hơn.
   Gán `purgeAt` cho dữ liệu riêng trước hạn (receipt có retention ngắn hơn
   được giữ hạn ngắn hơn); sau hạn cleanup theo owner cả document thiếu TTL.
   Danh mục: `session_personal`, `saved_items`, `saved_sources`,
   `personal_decks`, `deck_entries`, `manual_cards`, `card_progress`,
   `review_logs`, `quiz_attempts`, `operation_receipts`.
4. Chỉ xóa gốc khách sau khi không còn dữ liệu riêng và giữ chỗ đã được giải
   phóng. Không xóa `practice_sessions`, `session_cards`, report hoặc dữ liệu
   tài khoản. Cookie gốc đã xóa không dùng lại được.
5. Bộ `deleting`: xóa entry rồi gốc, giữ thẻ và tiến độ. Thẻ thủ công
   `deleting`: xóa entry/tiến độ/log/receipt liên quan rồi gốc. Không giảm
   thống kê tích lũy. Guard gốc trong transaction phối hợp với request ghi.
6. Dọn token/phiên xác thực, rate limit và receipt đã hết retention khi TTL
   chưa xử lý. Không dùng xóa vật lý để quyết định quyền.

## Kiểm chứng và nghiệm thu

Chạy `npm run openapi:check`, bộ test
`tests/integration/maintenance.integration.test.js` và `npm run check`.
Integration dùng MongoDB replica set tạm, tắt TTL monitor để chứng minh cleanup
không phụ thuộc TTL; không đọc `.env` hoặc ghi lên database thật.

Đối chiếu DB-T12/14/15/17 và AV-07 trên bản tích hợp có BE-032 trước khi ghi
Done. Kiểm adapter cron bằng request có xác thực trên Preview được cấu hình
secret đúng; lịch cron tự động của Vercel chỉ chạy cho production. Đối chiếu build,
processed/remaining, lỗi giữa lô và request lặp; kiểm LiveKit thật khi thu hồi
media. Reviewer theo Task Handoff: Yến Nhi. CI và review độc lập vẫn là điều
kiện bàn giao của repo.

Giao thức cron đối chiếu [tài liệu Vercel](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs).
