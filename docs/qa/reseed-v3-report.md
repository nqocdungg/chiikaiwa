# Chuyển học liệu Chiikaiwa sang seed v3

Ngày kiểm chứng local 29/11/2026. Seed demo v3 có đủ N1, N2, N3, N4 và N5. Mỗi cấp có 4 bộ và 12 tình huống.

## Quyết định chuyển đổi

Áp dụng nhánh B. Database thử có phiên đang hoạt động, quiz chưa nộp, mục đã lưu, tiến độ FSRS và ghi chú. Lệnh đổi con trỏ xuất bản trong transaction, giữ các revision cũ. Với các mục chỉ có trong seed legacy, lệnh chuyển sang `hidden` khi xác nhận được bộ ba contentId, versionId và kind. Bản nháp của Admin được giữ khi khác bản seed đã xuất bản. Lệnh ghi yêu cầu replica set local một node, đúng tên database, Admin hoạt động và đường dẫn backup mới nằm ngoài repo.

Validator chạy đạt với manifest phát hành v1, v2 và v3. V3 giữ 753 contentId v2, trong đó 225 đến từ v1. Có 472 mục đổi versionId và 231 mục mới. So với release v2, repo có thêm biến thể versionId riêng. Bảng chuyển v3 khác versionId trước đó của 154 mục trong v2 tại HEAD và 435 mục trong bản v2 đang sửa. Các ID nguồn vẫn khớp. Lệnh đối chiếu cả hai bảng migration, manifest v2 của repo và danh sách versionId legacy. Các ID legacy riêng vẫn giữ nguyên cho lịch sử và tiến độ, kể cả khi có từ cùng cách viết trong v3.

## Số liệu nạp thử

Database `chiikaiwa_test_reseed_v3_evidence` chạy trên replica set MongoDB local tạm. Trước chuyển, dữ liệu gồm manifest v2 của repo và ba bộ legacy sample, N1, N3 dùng để kiểm tra ẩn seed cũ.

| Hạng mục seed                      | Trước chuyển | Sau chuyển |
| ---------------------------------- | -----------: | ---------: |
| Bộ đang xuất bản                   |           23 |         20 |
| Tình huống đang xuất bản           |           71 |         60 |
| Từ vựng đang xuất bản              |          242 |        323 |
| Ngữ pháp đang xuất bản             |           86 |         80 |
| Quiz trắc nghiệm đang xuất bản     |          271 |        383 |
| Quiz điền ngắn đang xuất bản       |          129 |        118 |
| Tổng mục seed đang xuất bản        |          822 |        984 |
| Tổng revision seed, gồm cả lịch sử |          822 |      1.525 |
| Bản dịch tình huống theo revision  |            0 |        120 |

Dry-run dự kiến tạo 703 revision, giữ 281 revision đang dùng và ẩn 69 mục legacy. Lần nạp thứ hai tạo 0 revision và ẩn thêm 0 mục. Sau cả hai lượt, 1 phiên, 1 quiz chưa nộp, 1 ghi chú, 1 mục đã lưu và 1 tiến độ trong fixture vẫn tồn tại. 120 bản dịch gồm 60 revision v2 và 60 revision v3. Kiểm thử phiên xác nhận người gọi chỉ nhận vai của mình và bản dịch tương ứng, cùng trạng thái slot. Gợi ý tiếp tục được trả qua API của thẻ đã bốc.

## Backup và phục hồi

Bản backup tổng hợp được lưu ngoài repository tại `C:/Users/Admin/Desktop/CNW/tmp/reseed-v3-evidence-cIU5bM/before.ejson`. Đã nạp lại 822 mục, 822 revision và ghi chú thử vào database phục hồi riêng. Ca kiểm thử integration tạo lỗi ghi sidecar có chủ đích và xác nhận rollback cả con trỏ, bản mới và sidecar. Lệnh nạp xác minh backup EJSON và kiểm tra snapshot lần nữa trước khi ghi trong transaction.

## Kiểm thử

- Python `validate_chiikaiwa_seed.py` với manifest v3 trong repo và hai manifest release v1/v2 đạt. Kiểm tra đủ 501 câu, chữ Nhật trong đề và đáp án, lời giải Việt, liên kết version và hợp knowledge/question của từng bộ.
- Các ca seed local kiểm tra dry-run, backup/restore, rollback, chuyển danh mục theo từng cấp, và chạy lại. Bốn đáp án `公正性`, `こうせいせい`, `公平性`, `こうへいせい` được chấm đúng sau khi trim. `透明性` bị chấm sai.
- Chrome qua Playwright kiểm tra build với DTO mẫu lấy từ manifest v3. Câu `quiz/knowledge/7b4eeb13aeea1e7aaed03da8` xuống ba dòng ở khung 1.024 px, có cấu hình font Nhật và không tràn ngang. Đề và đáp án có `lang="ja"`, lời giải `lang="vi"` chỉ xuất hiện sau nộp. Kết quả này kiểm tra giao diện với dữ liệu mẫu, còn MongoDB và service được kiểm tra riêng.
- `npm run build` đạt. Đã rà build frontend và không tìm thấy định danh format manifest hay trường metadata server-only. Vite có cảnh báo kích thước chunk.
- Các ca mục tiêu của seed và giao diện đạt 13/13. Ca nạp v3 kiểm tra một lượt quiz có 5 câu khác nhau, có cả hai dạng, không gửi đáp án hoặc lời giải trước nộp và trả cùng kết quả khi retry. Kiểm tra contract OpenAPI đạt 18/18.
- `npm test` đạt 626/626 ca server và client. Format, ESLint và typecheck đạt ở bước đầu của `npm run check`. Ba ca seed legacy dùng revision thực tế trong fixture để kiểm tra đúng hành vi bảo toàn revision, phục hồi item và giữ bản nháp sau khi seed cũ đã tăng revision.
- `npm run test:integration` trong `npm run check` đạt 402/403 ở lần chạy đầu. Ca migration động trong `tests/integration/database.test.js` lỗi khi Vitest import từ đường dẫn temp Windows có ký tự đặc biệt. Chạy lại toàn bộ file đó với thư mục tạm riêng có đường dẫn đơn giản đạt 6/6. Như vậy 403 ca đã đạt qua hai lượt. Build được chạy riêng và đạt.
- Kiểm tra CLI từ chối `--apply-demo` với tên database được bảo vệ trước khi kết nối hoặc tạo backup. Chạy kiểm tra trên Node 24.22.3, npm 11.21.1 và MongoDB replica set local.

## File chính

- Dữ liệu và đối chiếu ID: `server/persistence/seed/topic-content-v3.json`, `server/persistence/seed/legacy-seed-version-ids.json`.
- Kiểm kê, chuyển revision và CLI: `server/persistence/seed/topic-content-v3.js`, `scripts/seed.js`, `scripts/seed-topics.js`.
- Vai và giao diện quiz: `server/modules/sessions/session-projection.js`, `docs/api/openapi.yaml`, `client/src/features/kaiwa/{session-api.js,KaiwaRoom.jsx}`, `client/src/features/library/{TopicQuizPage.jsx,topic-study.css}`.
- Kiểm thử: `tests/integration/{topic-content-v3.integration.test.js,seed-idempotency.integration.test.js}`, `tests/client/library.test.jsx`.
- Hướng dẫn và bàn giao: `README.md`, `docs/development/{local.md,content-seed-checklist.md}`, `docs/PROGRESS-TRACKER.md` và báo cáo này.

## Nạp trên Atlas development

Lần kiểm tra lại kết nối được replica set Atlas ngoài sandbox, với cấu hình development và database `chiikaiwa_dev`. Dry-run xác nhận có Admin hoạt động, 0 xung đột và đủ unique index theo kiểm tra riêng. Transaction đã commit và kết quả bên dưới được xác nhận bằng một lượt đọc độc lập.

| Hạng mục seed                   | Atlas trước | Atlas sau |
| ------------------------------- | ----------: | --------: |
| Bộ đang xuất bản                |           2 |        20 |
| Tình huống đang xuất bản        |           6 |        60 |
| Kiến thức đang xuất bản         |          12 |       403 |
| Quiz đang xuất bản              |          18 |       501 |
| Tổng mục đang xuất bản          |          38 |       984 |
| Tổng revision seed, gồm lịch sử |          38 |     1.022 |

N1, N2, N3, N4 và N5 đều có 4 bộ và 12 tình huống. Dịch vụ danh mục đọc được danh sách từng cấp và chi tiết của cả 20 bộ trên Atlas. Có 323 từ vựng, 80 mẫu ngữ pháp, 383 câu trắc nghiệm, 118 câu điền ngắn và 60 bản dịch tình huống. Đã ẩn 38 mục seed legacy và đối chiếu đủ 38 revision cũ nguyên vẹn. Bốn mục đã lưu, bốn nguồn đã lưu và sáu lượt quiz, gồm hai lượt đang làm, khớp bản backup. Dry-run sau commit dự kiến 0 mục cần ghi hoặc ẩn thêm.

Bản backup Atlas được lưu ngoài repo tại `C:/Users/Admin/Desktop/CNW/tmp/chiikaiwa-atlas-dev-v3-Rn9DP2/atlas-before-reseed.ejson`. Dữ liệu trong backup khớp bản đã phục hồi thử trên MongoDB local. Chế độ `--apply-atlas-dev` đối chiếu định danh cụm và snapshot với backup. Các ghi mới được gom theo loại nội dung trong transaction, còn thao tác ẩn legacy giữ kiểm tra version hiện có. Hai ca integration mục tiêu gồm chặn ghi sai đích và backup, rollback, chạy lặp, bảo toàn dữ liệu.

`npm run check` sau khi bổ sung luồng Atlas đạt format, lint, typecheck, 626 ca server/client, 404 ca integration và build. Vite vẫn báo cảnh báo kích thước chunk. Ca kiểm tra riêng xác nhận lệnh backup và apply từ chối tên database production trước khi kết nối.

## Phần còn lại

- V3 vẫn ở trạng thái nháp để duyệt chuyên môn. Hồi quy `deck/n1/technology/ai-policy/quiz-3` đạt. Chưa có phát hiện ngôn ngữ đủ căn cứ để sửa thêm manifest. Phiếu đi kèm ưu tiên duyệt N1/N2, độ tự nhiên, ngữ vực, tính đầy đủ của đáp án và nguy cơ gợi ý tiết lộ dữ kiện của vai.
- Các mục có versionId, owner hoặc trạng thái hiện hành ngoài chuỗi seed cần Admin đối chiếu trước khi ghi. Các mục được xác nhận có định danh riêng giữ nguyên tiến độ cũ.

Lệnh mặc định là `npm run db:seed -- chiikaiwa_dev` để kiểm kê, với tên đã xác minh khớp `MONGODB_DB_NAME`. Để nạp demo local, dùng `npm run db:seed -- chiikaiwa_dev --apply-demo --backup ../tmp/chiikaiwa-before-v3.ejson`. Xem [quy trình seed và phục hồi](../development/content-seed-checklist.md#4-bộ-học-liệu-n5n1-v3).
