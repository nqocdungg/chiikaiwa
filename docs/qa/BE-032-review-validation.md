# BE-032 — Kiểm chứng sửa review PR #80

Review nguồn: [Yến Nhi, 28/11/2026](https://github.com/nqocdungg/chiikaiwa/pull/80#issuecomment-7237534374).
Base kiểm chứng: `311af41`; nhánh `feature/BE-032-guest-access-expiration`.
Ngày kiểm chứng cuối: 2026-11-30.

## Các điểm đã sửa

| Review       | Thay đổi                                                                                                                                                                                                                                                                           | Bằng chứng hồi quy                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Should fix 1 | Router truyền identity cho list/delete block. Service kiểm quyền khách kể cả gọi trực tiếp; createPairBlock kiểm cả khi thiếu sessionId. Ghi/replay cập nhật CAS guest version trong transaction, dùng giờ kiểm tra mới sau truy vấn. Giữ phạm vi chờ hợp lệ cho chức năng safety. | Direct service hết hạn; HTTP vượt deadline sau middleware; xóa block cạnh tranh revocation và receipt rollback. |
| Should fix 2 | endSession lấy min(hạn cũ, endedAt + 15 phút) trong transaction; hạn đã qua chuyển expired, không chuyển summary để cấp thêm thời gian.                                                                                                                                            | Hạn cũ sớm hơn; hạn đã qua; retry end; consumer hiện diện phát hiện khách hết hạn.                              |
| Should fix 3 | Đọc deadline hiệu lực từ assertGuestScope và chiếu vào guestSession của identity trong bộ nhớ. GET auth/me trả deadline đúng mà không ghi hoặc gia hạn gốc DB.                                                                                                                     | Gốc còn active, thiếu expiresAt hoặc lưu hạn trễ/sớm hơn; reload và kiểm ranh chính xác.                        |
| Should fix 4 | Case 4B kiểm phiên được cấp và deadline hiệu lực trước replay/ACTOR_BUSY; authorize có CAS chống revocation đồng thời. Summary thiếu deadline bị từ chối.                                                                                                                          | Public guest-trials với cookie cũ và cùng/key mới, trước/tại/sau deadline khi gốc khách chưa đồng bộ.           |
| Nit          | guestAccess trả 403 FORBIDDEN cho khách waiting còn mã/yêu cầu hợp lệ; flow đã hết hạn vẫn trả 410.                                                                                                                                                                                | auth/me vẫn 200 cho waiting hợp lệ, guard học 403; tại hạn guard trả 410.                                       |

## Question — SavedSource cũ chưa có purgeAt

BE-033 tại [commit 83714f9](https://github.com/nqocdungg/chiikaiwa/commit/83714f9b20c193c6b244698789d8e019b4c27eed)
kiểm kê `saved_sources` theo ownerKey, gồm các bản ghi đã tồn tại mà thiếu
purgeAt: trước hạn gán deadline, sau hạn xóa theo owner dù TTL chưa chạy.
Không cần đổi contextKey hoặc tạo nguồn trùng để cleanup được nguồn cũ.
Các ca trong `tests/integration/maintenance.integration.test.js` kiểm gán hạn
cho document hiện có thiếu TTL, cleanup sau hạn, giữ nguồn của tài khoản,
lỗi giữa lô và chạy lại. Kiểm tích hợp dùng worktree riêng ghép BE-032/BE-033;
không đưa source BE-033 vào PR #80.

## Kết quả

- Bảy ca hồi quy được chạy trên implementation trước review trong worktree
  riêng: **7 failed như dự kiến**, bao gồm 201 thay vì 410 khi replay,
  204 thay vì 410 khi xóa block và gia hạn khách sau hết hạn.
- Bộ BE-032 sau sửa: 14/14 ca đạt, gồm Nit waiting và summary thiếu deadline.
- Bốn suite liên quan đạt 81/81 ca; ghép BE-033 trong worktree riêng đạt
  30/30 ca; `npm run openapi:check` đạt 18/18.
- Lượt npm run check trước bị gián đoạn qua ngày 30/11 và có lỗi khởi động
  MongoDB tạm. Chạy lại BE-032, content-admin và invitations đạt 45/45 ca;
  không tăng timeout hoặc bỏ test để vượt lỗi môi trường.
- `npm run check` trên bản cuối **PASS**: format, lint, typecheck, 46 file /
  623 ca unit-HTTP-component, 29 file / 416 ca integration và production build.
  Lượt này chạy ngoài sandbox để tránh lỗi import migration từ thư mục tạm
  của sandbox Windows đã được xác nhận trước đó. Build còn cảnh báo chunk
  JavaScript lớn hơn 500 kB; không có lỗi build.
- `git diff --check` PASS. Không sửa expected result cũ, tăng timeout hoặc
  thêm skip vào các suite để làm xanh kiểm tra.

Môi trường: Node 24.22.3, npm 11.21.1, MongoDB 8.2.7 replica set tạm;
test dùng thời gian điều khiển được và không đọc .env. Không có kiểm chứng
LiveKit Cloud hoặc vận hành production trong lần sửa này. Kết quả local không
thay cho CI, review độc lập hoặc nghiệm thu online; chưa đánh dấu Done.
