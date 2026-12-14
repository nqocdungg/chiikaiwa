# Kiểm tra bố cục web ngày 15/12/2026

Chrome headless trên Windows, mô phỏng cảm ứng và thay đổi viewport bằng Playwright. Dữ liệu xác thực và phản hồi API được mô phỏng. Không kết nối phòng thật.

## Phạm vi đã kiểm tra

- Kiểm tra chiều rộng trang ở 320 × 640, 360 × 800, 390 × 844, 768 × 1024, 1024 × 768, 844 × 390 và 1366 × 768 CSS px. Không phát hiện trang rộng hơn viewport.
- 22 trang hoặc trạng thái gồm trang giới thiệu, đăng nhập, đăng ký, quên mật khẩu, phòng chọn bộ, phòng chat dài, chia sẻ màn hình, tìm bạn, trang chủ, hồ sơ, chủ đề, bộ cá nhân, lịch sử, danh sách chặn, lời mời, quiz thiếu thông tin và sáu trang quản trị (trang chính, người dùng, báo cáo, thống kê, tạo học liệu, tạo chủ đề).
- Kiểm tra lại phòng và bộ cá nhân ở 320 × 568, 360 × 800, 568 × 320, 844 × 390, 768 × 1024, 1024 × 768 và 1366 × 768. Nhập tiếng Nhật, cuộn tới nút Gửi và kiểm tra vị trí so với thanh điều khiển. Không gửi tin nhắn thật.

## Kết quả và giới hạn

Tiêu đề chọn bộ có thể xuống hàng riêng với thanh điều khiển. Trang bộ cá nhân ẩn minh họa trang trí ở màn hình hẹp để không che mô tả. Chat dùng khoảng cách nhỏ hơn và cho cuộn đến ô nhập, nút Gửi và thanh rời phòng.

Kiểm tra chiều rộng không chứng minh mọi trạng thái đều sử dụng được. Một số trang chỉ hiển thị danh sách rỗng hoặc lỗi với dữ liệu mô phỏng. Chưa nghiệm thu toàn bộ [NFR-01](../design/02-srs.md#L576), đặc biệt là quiz đang làm, bộ học liệu đầy đủ, phóng to chữ và bàn phím ảo, camera, micro trên thiết bị thật.
