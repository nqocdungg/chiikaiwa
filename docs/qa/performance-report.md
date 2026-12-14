# Kết quả tải API và cân bằng tải ngày 15/12/2026

**AT-15 và AT-16 đạt trong phạm vi API đọc cục bộ.** Với 50 người dùng ảo, Nginx phân phối 4.500 yêu cầu đến mỗi API. P95 đo được là 19,73 ms qua Nginx và 221,59 ms khi gọi trực tiếp. Thông lượng tăng khoảng 3,5%. Chưa đủ dữ liệu để quy mức cải thiện này cho riêng Nginx hoặc dự đoán sức chứa tối đa.

## Độ trễ và phân phối tải

Theo [kế hoạch PB-33](performance-test-plan.md), mỗi mức chạy một lần trên mỗi cấu hình. Cột API 1 và API 2 đếm phản hồi theo tiến trình. Độ trễ tính bằng mili giây, thông lượng tính bằng yêu cầu mỗi giây.

| Cấu hình  | Người | Phút | API 1 | API 2 | Trung bình |    P95 | Thông lượng | Lỗi |
| --------- | ----: | ---: | ----: | ----: | ---------: | -----: | ----------: | --: |
| Trực tiếp |    10 |    1 |   600 |     0 |       5,94 |  19,50 |        9,11 |   0 |
| Nginx     |    10 |    1 |   300 |   300 |       6,51 |  14,49 |        9,10 |   0 |
| Trực tiếp |    25 |    2 | 2.931 |     0 |      34,57 | 122,03 |       21,89 |   0 |
| Nginx     |    25 |    2 | 1.500 | 1.500 |       5,95 |  14,01 |       22,77 |   0 |
| Trực tiếp |    50 |    3 | 8.685 |     0 |      46,64 | 221,59 |       43,64 |   0 |
| Nginx     |    50 |    3 | 4.500 | 4.500 |       8,99 |  19,73 |       45,19 |   0 |

Cả sáu lượt có P95 dưới 2 giây, không phát hiện lỗi hay trả nhầm tài khoản trong 24.816 yêu cầu. P95 không bảo đảm mọi yêu cầu đều nhanh. Lượt Nginx 50 người có một giá trị cực đại 5,68 giây. Với khoảng nghỉ cố định giữa các yêu cầu, thông lượng phụ thuộc cả tốc độ tạo tải.

## Tài nguyên

Mỗi ô ghi CPU (%) và RAM (MiB) do Docker Stats lấy một lần sau khoảng 25 giây. Hai tiến trình đều tồn tại trong suốt phép đo. Ở cấu hình trực tiếp chỉ API 1 nhận yêu cầu nghiệp vụ.

| Cấu hình  | Người |          API 1 |        API 2 |        Nginx |
| --------- | ----: | -------------: | -----------: | -----------: |
| Trực tiếp |    10 |   2,22 / 64,47 | 0,15 / 56,12 |     0 / 9,91 |
| Nginx     |    10 |  1,14 / 159,40 | 0,54 / 62,65 | 0,52 / 10,71 |
| Trực tiếp |    25 |   5,24 / 78,00 | 0,12 / 58,70 |     0 / 9,91 |
| Nginx     |    25 |  2,03 / 159,40 | 1,86 / 70,52 | 0,93 / 10,88 |
| Trực tiếp |    50 | 11,32 / 103,30 | 0,14 / 58,82 |     0 / 9,91 |
| Nginx     |    50 |  5,03 / 159,50 | 3,47 / 94,31 | 2,04 / 11,08 |

## Điều kiện và giới hạn

- Mã ứng dụng tại `157d5fe` cùng bộ thử trong thư mục `tests/performance`. Docker Desktop có 12 CPU và 7,60 GiB RAM. Node 24.24.0, MongoDB 8.2.7, nginx:1.28-alpine và k6 0.53.0.
- Lượt thăm dò ban đầu ở 10 người gọi trực tiếp có 405 yêu cầu, 0 lỗi, P95 2,21 giây, vượt ngưỡng. Sau khi giảm tần suất healthcheck từ 3 giây xuống 5 phút khi đã sẵn sàng, nhóm chạy lại cả hai cấu hình. Chưa xác định nguyên nhân duy nhất của biến động.
- Các lượt trực tiếp chạy trước, kế đến là các lượt qua Nginx. Tài nguyên máy dùng chung và trạng thái bộ nhớ đệm có thể thay đổi giữa các lượt. Kết quả chứng minh phân phối tải, chưa chứng minh mức tăng tốc ổn định.
- Chỉ đọc hồ sơ, danh sách chủ đề và mục đã lưu với 50 tài khoản thử, hai danh sách trống. Không suy ra khả năng phục vụ 50 người gọi video, tải ghi hoặc hiệu năng triển khai online.
