# Testing

## Các nhóm kiểm thử

| Nhóm        | Vị trí               | Phạm vi                                                               |
| ----------- | -------------------- | --------------------------------------------------------------------- |
| Unit/HTTP   | `tests/server/`      | Logic độc lập, validation, HTTP status và response contract           |
| Component   | `tests/client/`      | Hành vi giao diện qua thao tác và nội dung người dùng nhìn thấy       |
| Integration | `tests/integration/` | MongoDB thật: connection, index, transaction và các ràng buộc dữ liệu |

File test dùng hậu tố `.test.js` hoặc `.test.jsx`. Dùng Vitest; component tests chạy trong jsdom, HTTP tests dùng Supertest. `vitest.config.js` tại root quản lý các nhóm và môi trường chạy.

## Chạy kiểm tra

```sh
npm test
npm run test:integration
npm run check
```

`npm run check` gồm format check, lint, typecheck, unit/HTTP/component tests, integration tests và build sản phẩm. Chạy tại root repository với runtime theo README.

Integration tests tự khởi động replica set tạm, dùng database thử và dọn sau khi chạy; không đọc `.env`. Lần đầu cần tải binary MongoDB. Nếu sử dụng `mongod` đã cài, đặt `MONGOMS_SYSTEM_BINARY` trong environment của terminal. Không dùng MongoDB standalone để kết luận transaction hoạt động.

Để kiểm chứng transaction trên Atlas sau khi đã áp migration, đặt `.env` trỏ tới `chiikaiwa_dev` rồi chạy `npm run db:verify-atlas-transaction`. Lệnh chỉ chấp nhận URI Atlas và đúng database `chiikaiwa_dev`; nó ghi hai bản ghi có ID riêng trong transaction, cố ý gây lỗi, xác nhận cả hai đã rollback rồi dọn bản ghi thử nếu còn. Lệnh này cần được chạy riêng, không nằm trong CI hoặc `npm run check` vì cần thông tin kết nối Atlas.

## Chọn kiểm tra theo thay đổi

| Thay đổi                 | Bằng chứng cần có                                                                 |
| ------------------------ | --------------------------------------------------------------------------------- |
| Chỉ tài liệu             | Format các file thay đổi, kiểm tra liên kết, tên lệnh và đường dẫn                |
| Logic/validation         | Input hợp lệ, không hợp lệ và các ranh giới có ý nghĩa                            |
| API/quyền                | Status/body theo contract, truy cập trái quyền, lỗi và xung đột liên quan         |
| Database/migration       | Dữ liệu thật, unique index, commit/rollback, chạy lại và tranh chấp nếu liên quan |
| Giao diện                | Hành vi người dùng, loading/empty/error, bàn phím và layout liên quan             |
| Tooling/build            | Các lệnh bị ảnh hưởng và khả năng cài/chạy tái lập khi có thay đổi dependency     |
| Dịch vụ ngoài/deployment | Kiểm tra trên môi trường thật và điều kiện nghiệm thu tương ứng trong thiết kế    |

Chạy kiểm tra mục tiêu khi phát triển, rồi `npm run check` trước PR có thay đổi code/tooling. CI chạy lại cùng bộ check. PR chỉ sửa tài liệu vẫn phải có kết quả kiểm tra tài liệu và chờ CI; không cần thêm test ứng dụng để kiểm tra một sửa đổi văn bản.

## Kiểm tra responsive

- Kiểm tra hai phía của mốc 1080 px trên trang giới thiệu, khu học tập và quản trị. Mở menu, thử Escape, chạm nền, chọn liên kết và đổi chiều màn hình khi menu đang mở.
- Với Kho chủ đề, kéo qua 62rem và kiểm tra cả vùng bản đồ rộng 23.5rem và 37.5rem. Đối chiếu năm bảng tên, đường đi, thuyền, cầu cảng và phân trang. Thử tìm kiếm, mở lại cùng chủ đề, tên dài, chuyển trang đảo và vào học từ bảng giới thiệu. Đảm bảo không còn khóa cuộn sau khi đóng.

Áp dụng [quy tắc bố cục web](../frontend/design-system.md#63-quy-tắc-responsive-cho-web) cho các màn bị ảnh hưởng. Đo vùng nội dung trình duyệt bằng CSS px.

| Trường hợp            | Viewport gợi ý                       | Kiểm tra                                                              |
| --------------------- | ------------------------------------ | --------------------------------------------------------------------- |
| Desktop               | 1366×768, 1440×900, 1920×1080        | Khung học, header, phòng gọi, khoảng trống và độ dài dòng             |
| Cửa sổ thấp và tablet | 1024×576, 820×460, 768×1024, 683×384 | Đổi kích thước liên tục, giữ trạng thái, đọc và cuộn đến mọi thao tác |
| Điện thoại dọc        | 320×568, 360×800, 390×844            | Tên dài, tab, bộ lọc, thẻ, form, modal, chạm và bàn phím              |
| Điện thoại ngang      | 568×320, 844×390                     | Xoay máy giữa thao tác, kiểm tra vùng cuộn và nút thoát               |

1. Thử cả hai phía của điểm chuyển bố cục vừa sửa. Kiểm tra trang không tràn ngang bằng `document.documentElement.scrollWidth <= window.innerWidth`. Quan sát thêm phần tử bên trong để phát hiện nội dung bị che hoặc vùng cuộn cao 0 px.
2. Thử chữ Việt và Nhật dài, dữ liệu rỗng, đang tải và lỗi. Phóng to trình duyệt 200% và thử riêng tăng cỡ chữ. Dùng Tab để kiểm tra focus và chạm thử khi mô phỏng điện thoại.
3. Với màn học, đổi tab, lật thẻ, đánh giá, chọn đáp án, chuyển câu và mở hộp xác nhận nộp bài. Với Room, mở rồi đóng chat, cuộn tin dài, nhập tin và kiểm tra nút rời phòng.
4. Ghi trình duyệt, kích thước, dữ liệu mẫu hay thật, thao tác và kết quả. Tách kết quả mô phỏng khỏi kiểm thử thiết bị thật, nhất là bàn phím ảo, camera và micro.

## Continuous integration

[Workflow CI](../../.github/workflows/ci.yml) chạy trên pull request, push vào `main`/`develop` và khi được kích hoạt thủ công. Job `check` dùng Node theo `.nvmrc`, cài npm theo `packageManager` trong `package.json`, chạy `npm ci` rồi `npm run check`. Giữ cùng bộ kiểm tra cho PR của thành viên và Dependabot.

Hai job bảo mật chạy độc lập với `check`:

- `Dependency audit`: cài dependency theo lockfile rồi chạy `npm run audit:ci`. Lệnh in báo cáo đầy đủ của `npm audit --audit-level=high --include=dev --json` và chặn lỗi registry, báo cáo lỗi và các phát hiện high/critical.
  - Ngoại lệ tạm thời áp dụng riêng cho [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) trên `picomatch@4.0.7` và các package bị báo high do advisory này, khi tất cả node liên quan thuộc cây dev trong lockfile. Ngoại lệ hết hiệu lực lúc 00:00 ngày 03/12/2026 (UTC+7). Khi có bản vá, cập nhật lockfile và bỏ ngoại lệ.
- `Secret scan`: Gitleaks quét các commit trong `base..head` của pull request hoặc `before..after` của lần push. Khi chạy CI thủ công, tạo nhánh hoặc thiếu commit `before` sau force-push, job quét lịch sử của nhánh được chọn. Mỗi lần push có lượt chạy riêng để giữ đủ các khoảng commit cần quét.

[Repository secret audit](../../.github/workflows/secret-audit.yml) chạy thủ công từ tab Actions khi workflow đã có trên nhánh mặc định. Workflow này quét với `--all` để kiểm tra lịch sử của các nhánh và tag đã tải. Cả hai lượt quét đều che giá trị trong log và dùng cùng [action cài Gitleaks](../../.github/actions/scan-secrets/action.yml) với phiên bản và SHA-256 đã ghim.

`.gitleaksignore` ghi từng fingerprint đã xác minh theo commit/file/rule/dòng. Các phát hiện mới cần được review riêng. Khi phát hiện secret thật, thu hồi hoặc xoay vòng secret đó.

Actions bên ngoài được pin bằng commit SHA. Khi cập nhật, xác minh SHA từ repository chính thức. Khi nâng Gitleaks, cập nhật cả phiên bản và checksum của archive Linux x64. Dependabot theo dõi Actions, còn phiên bản Gitleaks được rà soát riêng. Reviewer đối chiếu quy ước tên branch, commit và tiêu đề PR theo [Git workflow](git-workflow.md).

CI chỉ cần quyền đọc source, không cần secret, Atlas hoặc dịch vụ thật. Integration tests tự tải binary MongoDB và tạo replica set tạm trên runner; lỗi tải binary cần được phân biệt với lỗi test. Không bỏ integration tests hoặc cấp thêm quyền để làm PR của bot pass.

Khi thay đổi dependency hoặc workflow, kiểm tra cài mới bằng `npm ci` và toàn bộ `npm run check`; thay đổi bảo mật cần kiểm audit/secret scan tương ứng. Kết quả local không thay thế lần chạy Actions trên GitHub; trước merge cần `check`, `Dependency audit` và `Secret scan` thành công trên PR. Required checks phải được cấu hình riêng trong ruleset sau khi xác nhận tên job; sửa YAML không tự bật điều kiện chặn merge. CI không tự triển khai sản phẩm và không chứng minh các tích hợp trên Vercel hoặc dịch vụ ngoài đã được nghiệm thu.

## Nguyên tắc viết test

- Kiểm tra hành vi và bất biến, không sao chép implementation thành expected result.
- Ca sửa lỗi cần thất bại với hành vi cũ và thành công với bản sửa khi có thể tái hiện tự động.
- Mỗi test tự chuẩn bị dữ liệu cần dùng; không phụ thuộc thứ tự chạy hoặc dữ liệu development của thành viên.
- Mock ở ranh giới dịch vụ ngoài cho test độc lập; không dùng mock làm bằng chứng MongoDB, LiveKit hoặc email thật đã hoạt động.
- Dùng thời điểm cố định/điều khiển thời gian khi kiểm tra deadline, tránh sleep dài và assert theo tốc độ máy.
- Dọn connection, process và dữ liệu thử; không log secret hoặc ghi dữ liệu thử vào source.
- Không thêm test chỉ để tăng số lượng hoặc coverage. Không tự hạ assertion hay skip test để làm CI xanh.

## Báo cáo kết quả

Ghi kết quả vào `Evidence / PR` của Task Tracker và các ca liên quan trong `Test Cases` theo [quản lý công việc](scrum.md). Kèm Task ID, Test ID, build/commit, environment, ngày chạy, actual result và bằng chứng đủ để tái hiện. Chỉ ghi Passed khi đạt đầy đủ Expected Result; ca chưa chạy giữ Not Run. Lỗi có bước tái hiện và task sửa, sau đó retest bản sửa.

Ghi lệnh đã chạy, kết quả và giới hạn. Phân biệt lỗi implementation với việc chưa đủ môi trường kiểm thử; không ghi pass cho phần chưa chạy. Khi lỗi, giữ bằng chứng tái hiện và xử lý nguyên nhân trước khi chạy lại.

Unit/component tests hoặc build local không chứng minh các ca nghiệm thu toàn hệ thống đã đạt. Kiểm tra online, nhiều phòng và dịch vụ thật theo [SRS](../design/02-srs.md) và [kiểm chứng kiến trúc](../design/05-system-architecture.md).

Với PB-33, chạy AT-15 và AT-16 theo [kế hoạch kiểm thử tải API cục bộ](../qa/performance-test-plan.md). Tách kết quả này khỏi nghiệm thu cuộc gọi online và không gửi tải tới dịch vụ thật.
