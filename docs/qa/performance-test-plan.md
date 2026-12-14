# Kiểm thử tải API và cân bằng tải

[PB-33](../design/03-product-backlog.md) kiểm chứng [NFR-13 và NFR-14](../design/02-srs.md) theo [kiến trúc thử nghiệm](../design/05-system-architecture.md). Phần gọi thật hai phòng, bốn người đã được ghi nhận theo xác nhận ngày 15/12/2026. Không chạy lại hoặc dùng kết quả HTTP để kết luận chất lượng cuộc gọi.

## Hai cấu hình

- Trực tiếp — k6 gửi yêu cầu đến API 1. API 2 và Nginx không nhận lưu lượng từ k6.
- Cân bằng tải — k6 gửi cùng chuỗi yêu cầu qua Nginx round robin đến API 1 và API 2. Hai tiến trình dùng chung MongoDB thử nghiệm. Header `X-Bench-Instance` chỉ xuất hiện trên máy chủ đo tải.

AT-15 đo riêng từng cấu hình ở 10, 25 và 50 người dùng ảo lần lượt trong 1, 2 và 3 phút. Mỗi người dùng có một tài khoản thử riêng, lặp lại ba yêu cầu GET đến `/api/v1/auth/me`, `/api/v1/topics` và `/api/v1/me/saved-items`, nghỉ một giây sau mỗi yêu cầu. Dữ liệu chỉ gồm tài khoản và phiên đăng nhập. Hai danh sách rỗng. Phạm vi đo gồm xác thực, định tuyến, đọc MongoDB và trả JSON. Không đánh giá ghi đồng thời, tìm bạn, truyền media hoặc tải tối đa.

Mỗi lượt phải có P95 ≤ 2 giây, tỷ lệ lỗi dưới 1% và không trả nhầm tài khoản. Tính mỗi yêu cầu lỗi một lần nếu timeout, HTTP khác 200, phản hồi không đúng cấu trúc, sai email hoặc thiếu mã tiến trình. Kiểm tra riêng số lần sai tài khoản.

AT-16 đối chiếu số phản hồi từ mỗi API. Cả hai phải nhận yêu cầu qua Nginx. So sánh độ trễ trung bình, P95, số yêu cầu/giây, lỗi và mẫu CPU/RAM của các container sau khoảng 25 giây. Mẫu tài nguyên là ảnh chụp tại một thời điểm. Mỗi cấu hình thay đổi đồng thời đường đi và số tiến trình nên không thể tách riêng chi phí proxy.

## Chạy bằng PowerShell từ thư mục gốc

Dùng Docker Desktop đang chạy Linux containers. Nếu chưa có image API đúng phiên bản dependency của dự án, build bằng Dockerfile phát triển.

```powershell
docker build -f docker/Dockerfile.dev -t chiikaiwa-api:latest .
```

Compose dùng mạng nội bộ, không mở cổng ra máy chủ. MongoDB dùng bộ nhớ tạm. Chỉ dùng khóa thử và tài khoản sinh cục bộ. Không nạp tệp môi trường thật, không gọi LiveKit, Vercel, Atlas hoặc Brevo. Việc tải image khi chưa có trong cache cần Internet.

```powershell
docker compose --env-file .env.example -f compose.performance.yaml up -d --wait
./tests/performance/run.ps1 -Smoke
./tests/performance/run.ps1
```

Chạy khi máy ít tác vụ nền. Lưu kết quả sáu lượt cùng phiên bản mã, cấu hình máy và ngày đo. k6 hoàn tất vòng lặp đang chạy trước khi in thống kê. Script báo lỗi cuối đợt nếu có lượt trượt ngưỡng. Sau khi lưu bằng chứng, thu dọn riêng môi trường thử và volume tài khoản thử.

```powershell
docker compose --env-file .env.example -f compose.performance.yaml --profile load down --volumes
```

Xem [kết quả thực nghiệm ngày 15/12/2026](performance-report.md).
