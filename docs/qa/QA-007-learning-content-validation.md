# QA-007 — Kiểm chứng học tập và học liệu

Ngày chạy: 2026-12-06 (Asia/Saigon). Người kiểm tra: Hạnh Nhi, thực hiện qua agent.
Build: `c604fbc` trên `origin/develop`, checkout `docs/QA-007-learning-content`.
Reviewer theo Task Handoff: Yến Nhi.

## Kết luận

Đã kiểm phần kho/đã lưu, flashcard chủ đề và Admin soạn nháp/xuất bản/ẩn bằng UI và HTTP thật trên database test local. Các phần đã chạy bên dưới đạt, nhưng **QA-007 chưa đủ điều kiện Done**: đường ôn từ phần đã lưu vẫn dẫn tới placeholder `/study`; chưa nghiệm thu AT-08/AT-09 đầy đủ hoặc AT-13 toàn hệ thống.

Không dùng component mock làm bằng chứng E2E. Không ghi lên Atlas, database demo hay production. Không đánh dấu toàn bộ Test Cases online Passed.

## Môi trường và bằng chứng

- Node 24.22.3; MongoDB 8.2.7 replica set tạm, database riêng `chiikaiwa_qa007_test`.
- Vite tại `http://127.0.0.1:5187`, Express thật tại `http://127.0.0.1:3017`; UI gọi API qua proxy. Database và các tài khoản learner/partner/Admin chỉ là fixtures test, không dùng tài khoản thật.
- Áp đủ ba migration hiện có trước seed: design indexes, FSRS config, lifetime statistics. Seed `sampleDataset` của repo; không dùng dataset mẫu để kết luận đủ số lượng học liệu N5–N1.
- Browser: in-app Chromium. Luồng chính kiểm ở viewport desktop 1366×768; không kết luận QA responsive/accessibility toàn bộ từ lượt này.
- [Kết quả HTTP và status từng request](evidence/qa007-20261206/http-results.json): 10/10 nhóm kiểm tra đạt trên API và MongoDB thật, gồm kiểm tra dữ liệu sau transaction.
- [Đối chiếu MongoDB sau thao tác UI](evidence/qa007-20261206/ui-db-verification.json): review Good đã có log; học liệu tạo từ UI ở trạng thái hidden/v4/rev2, rev1 và rev2 giữ nghĩa riêng.
- [Log unit/component](evidence/qa007-20261206/unit-component.txt): 5 file, 133/133 ca đạt. Đây là bằng chứng bổ sung, component tests có mock API.
- [Log integration](evidence/qa007-20261206/integration.txt): 5 file, 73/73 ca đạt trên MongoDB replica set thật.

## Kết quả thực tế

| Phần kiểm                                | Kết quả                        | Actual result / phạm vi                                                                                                                                                          |
| ---------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kho/kiến thức đã xuất bản                | Passed trong phạm vi local     | Learner đăng nhập qua UI, xem chủ đề và nội dung Nhật–Việt, lưu `おすすめ`; mục xuất hiện trong Ôn cá nhân.                                                                      |
| Nguồn đã lưu                             | Passed                         | UI hiển thị nguồn “Từ kho chủ đề” và link bản nguồn; HTTP kiểm một saved item/một source khi lưu lặp bằng hai operation ID. Không tạo nguồn phiên giả.                           |
| Cách ly owner và vai                     | Passed trong phạm vi đã chạy   | Partner thấy danh sách đã lưu rỗng; gọi nguồn của learner trả 404. Learner gọi API Admin trả 403.                                                                                |
| Preview/reveal                           | Passed                         | Query và reveal qua topic/saved trả thẻ và ba lựa chọn rating; không tạo progress/log hoặc tăng reviewCount trước review.                                                        |
| Ghi FSRS qua API                         | Passed                         | Good trả 201; replay cùng operation ID trả cùng kết quả, chỉ một log và một lần tăng reviewCount; ticket cũ với operation ID mới trả 409.                                        |
| Ghi FSRS qua UI                          | Passed                         | Mở flashcard chủ đề → mở đáp án → Good → UI hiện “Đã lưu. Ôn lại lúc …”; MongoDB có đúng log Good cho thẻ vừa thao tác.                                                          |
| Tiến độ topic/saved và bỏ lưu/lưu lại    | Passed ở API                   | Hai scope trả cùng progress; bỏ lưu trả 204, lưu lại không đổi document progress. **Luồng UI từ saved chưa học được**, xem defect bên dưới.                                      |
| Nháp chưa đủ ngưỡng xuất bản             | Passed                         | Scenario có đủ trường draft nhưng thiếu câu quiz: tạo draft 201, publish 422 và không có immutable revision phát sinh. UI nháp kiến thức trống hiển thị lỗi các trường bắt buộc. |
| Admin create/publish/edit/republish/hide | Passed trong phạm vi kiến thức | UI tạo `QA007 予約`: draft v0 → publish rev1/v1 → lưu nháp v2 vẫn giữ rev1 → republish rev2/v3 → hide v4. MongoDB giữ cả hai revision với nghĩa khác nhau.                       |
| DB-T09: đổi revision sau lưu/quiz        | Passed trên local HTTP/DB      | Publish revision kiến thức mới: reveal flashcard dùng nghĩa mới, source vẫn trỏ revision cũ, snapshot quiz đã tạo và FSRS progress không đổi.                                    |
| Ẩn bộ và quyền nguồn lịch sử             | Passed trong phạm vi API       | Bộ biến mất khỏi catalog. Partner không có nguồn gọi tạo quiz từ bản ẩn trả 404; learner có saved source vẫn được dùng bản lịch sử và đọc quiz cũ, đúng contract API §7.         |

## AV-06 — FSRS-6

`server/package.json` ghim `ts-fsrs` 6.0.0. Cấu hình thực tế trong `scheduler_configs` có model `FSRS-6`, libraryVersion `6.0.0`, ID `7b85ae5ab4827b7b355ec04e657eb4e31fbc3b87894c9838772f19a6f40d266d`.

Suite `tests/server/fsrs.test.js` đã đạt, đối chiếu fixture `tests/fixtures/fsrs-reference.json` có công thức FSRS-6 độc lập và step policy được ghi rõ; không lấy output runtime làm expected. Preview không ghi và retry không nhân đôi được kiểm thêm qua HTTP/database thật trong lượt này. Kết quả AV-06 trong phạm vi local đạt; chưa cập nhật dòng Test Cases online.

## Defect cần xử lý trong FE-017: ôn từ phần đã lưu chưa triển khai

Mức ảnh hưởng: chặn nghiệm thu phần UI saved-study của QA-007, AT-08 và AT-09.

1. Đăng nhập learner trên build `c604fbc`.
2. Vào kho chủ đề, lưu một kiến thức, mở **Ôn cá nhân**.
3. Chọn **Bắt đầu ôn tập**.
4. URL chuyển sang `/study?scope=saved&mode=all`.

Expected: tải thẻ đã lưu, mở đáp án, chọn Again/Hard/Good, dùng chung tiến độ với topic.

Actual: chỉ có heading **Ôn tập Flashcard**; không có thẻ, nút mở đáp án hoặc đánh giá. Đã tái hiện bằng browser; source `client/src/App.jsx` khai báo `/study` bằng `RouteShell`, trong khi `SavedPage.jsx` dẫn nút ôn tới URL này. API scope saved đã hoạt động, nên phần thiếu nằm ở tích hợp UI.

Theo phân công hiện có, phần này thuộc FE-017 (owner Ngọc Dung), liên quan tích hợp FE-026; không tự tạo Task ID, đổi thiết kế hoặc triển khai thay chức năng ngoài phạm vi QA. Cần owner sửa, reviewer xác nhận rồi chạy lại bước trên và đối chiếu cùng cardKey/progress với topic.

## Phần chưa nghiệm thu và bước tiếp theo

- AT-08: chưa chạy trọn luồng cuộc gọi → nhiều nguồn tình huống → note → kết thúc → summary/history, chưa mô phỏng lỗi mạng lưu trên UI thật trong lượt này. Không kết luận toàn bộ AT-08 Passed.
- AT-09: phần saved-study UI bị chặn như trên; personal decks/manual cards còn thuộc BE-035 và QA-015. Chỉ kết luận các phần API/topic đã chạy.
- AT-13: đã kiểm lifecycle nội dung và revision, chưa kiểm dataset N5–N1 đủ số lượng, toàn bộ thống kê hoặc phiên đang chạy. Các phần đó cần QA-026/QA-015 và bản tích hợp tương ứng.
- Chưa nghiệm thu deployment HTTPS/Preview hoặc LiveKit thật; không dùng lượt local để thay kết quả online.
- Chờ reviewer Yến Nhi kiểm tra evidence. Kết quả trên Task Tracker và Test Cases phải phản ánh đúng phạm vi đã chạy; QA-007 chưa Done.

## Lệnh đã chạy

```text
node node_modules/vitest/vitest.mjs run --project server tests/server/fsrs.test.js tests/server/content-publishing.test.js tests/server/content-admin.test.js --project client tests/client/library.test.jsx tests/client/admin-content.test.jsx
node node_modules/vitest/vitest.mjs run --project integration tests/integration/saved-items.test.js tests/integration/saved-item-api.test.js tests/integration/study-cards.test.js tests/integration/content-admin.integration.test.js tests/integration/content-publishing.integration.test.js
```

Đã chạy thêm harness HTTP local với login/CSRF/idempotency thật; request status và kết luận nằm trong JSON evidence. Harness và bootstrap đã được đưa vào [hướng dẫn tái chạy](reproduce/README.md); reviewer không cần thư mục riêng của người kiểm tra. QA không thay code ứng dụng, dependency hoặc migration; kiểm tra tài liệu bằng Prettier, JSON parse và `git diff --check`.

Lưu ý môi trường: lần UI Good đầu tiên gặp 500 vì bootstrap QA thiếu migration lifetime. Đã xác định log `counter=reviewCount reason=document-missing`, khởi tạo lại database tạm với đủ migration và retest UI thành công; đây là lỗi setup QA, không ghi thành defect sản phẩm.

## Rà soát PR #93 ngày 2026-12-11

Đã sửa tên branch trong báo cáo và đưa harness vào source để tái hiện độc lập. [Lượt HTTP/DB chạy lại](evidence/qa007-20261211/http-results.json) đạt **11/11 nhóm** trên cùng source ứng dụng `c604fbc`, không phải nghiệm thu develop hiện tại. Harness kiểm tra diff source trước khi chạy, tạo replica set riêng, áp migration và seed mới; chỉ reset dữ liệu fixture khi marker của lượt chạy khớp.

DB-T09 được bổ sung thao tác đổi đáp án đúng và xuất bản revision câu hỏi qua Admin API. Kiểm tra trực tiếp MongoDB xác nhận revision mới mang đáp án mới, revision cũ và toàn bộ snapshot quiz cũ không đổi; GET quiz cũ vẫn trả cùng nội dung. Các evidence ngày 06/12 được giữ nguyên. Không chạy lại UI, LiveKit hoặc Preview trong lượt 11/12; các giới hạn và blocker phía trên vẫn còn hiệu lực.
