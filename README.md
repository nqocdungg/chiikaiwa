# Chiikaiwa

Chiikaiwa là ứng dụng web giúp người học tiếng Nhật luyện nói theo chủ đề. Người học có thể ôn từ vựng trước buổi học, tìm bạn luyện nói và xem lại kết quả sau mỗi phiên.

## Tính năng chính

- Chọn học liệu theo chủ đề và trình độ từ N5 đến N1.
- Tạo bộ thẻ cá nhân, ôn tập theo lịch và làm bài trắc nghiệm.
- Ghép cặp hoặc mời bạn vào phòng hội thoại để luyện nói theo tình huống.
- Xem lịch sử học tập và tổng kết từng phiên hội thoại.

## Công nghệ sử dụng

| Thành phần             | Công nghệ                               |
| ---------------------- | --------------------------------------- |
| Frontend               | React, React Router, Vite, Tailwind CSS |
| Backend                | Node.js, Express, JWT                   |
| Cơ sở dữ liệu          | MongoDB replica set, Mongoose           |
| Hội thoại trực tuyến   | LiveKit                                 |
| Email                  | Brevo                                   |
| Môi trường phát triển  | npm workspaces, Docker Compose          |
| Kiểm thử               | Vitest, Testing Library, Supertest      |
| Tích hợp và triển khai | GitHub Actions (CI), Vercel (hosting)   |

## Cấu trúc thư mục

```text
chiikaiwa/
├── client/src/
│   ├── components/     # Thành phần giao diện dùng chung
│   └── features/       # Giao diện theo chức năng
├── server/
│   ├── modules/        # Xử lý nghiệp vụ
│   ├── middleware/     # Xử lý yêu cầu HTTP
│   ├── integrations/   # Kết nối dịch vụ bên ngoài
│   └── persistence/    # Kết nối MongoDB và quản lý migration
├── shared/             # Mã và tài nguyên dùng chung
├── api/                # Điểm vào của Vercel Function
├── docker/             # Cấu hình image cho môi trường phát triển
├── scripts/            # Công cụ quản lý dữ liệu và chạy local
├── tests/              # Kiểm thử frontend, backend và tích hợp
├── docs/               # Thiết kế và hướng dẫn phát triển
├── compose.yaml
├── package.json
└── vercel.json
```

## Hướng dẫn cài đặt

### 1. Chuẩn bị môi trường

Chạy các lệnh từ thư mục gốc của dự án. Chọn một trong hai cách sau.

- **Docker Compose** dùng Docker Desktop với Linux containers hoặc Docker Engine có Compose v2.
- **npm** cần Node.js 24.x và npm 11.21.1. Lệnh `npm run db:dev` tự tải MongoDB trong lần chạy đầu.

### 2. Cấu hình môi trường

Nếu chưa có `.env`, sao chép [`.env.example`](.env.example) thành `.env`. Không đưa `.env` vào Git.

Để luyện nói trực tuyến, cấu hình LiveKit theo [hướng dẫn chạy local](docs/development/local.md). Nếu cần tài khoản thử, đặt `SEED_ADMIN_PASSWORD` trước khi khởi động.

### 3. Khởi chạy ứng dụng

Hai cách chạy dùng cổng và dữ liệu MongoDB riêng nên có thể chạy song song.

| Môi trường     | Frontend                                | API                                                      | MongoDB local |
| -------------- | --------------------------------------- | -------------------------------------------------------- | ------------- |
| Docker Compose | [127.0.0.1:5174](http://127.0.0.1:5174) | `3001` · [Kiểm tra](http://127.0.0.1:5174/api/v1/health) | `27019`       |
| npm            | [127.0.0.1:5173](http://127.0.0.1:5173) | `3000` · [Kiểm tra](http://127.0.0.1:5173/api/v1/health) | `27018`       |

#### Cách 1. Docker Compose

```sh
docker compose up --build -d
docker compose ps
```

Compose tự chạy migration trước khi mở API. API luôn dùng `chiikaiwa_dev` trong container MongoDB, kể cả khi `.env` trỏ đến Atlas.

- Xem log bằng `docker compose logs -f api client`.
- Chạy lại lệnh `up` ở trên khi đổi dependency hoặc `.env`.
- Dừng bằng `docker compose down`. Dữ liệu vẫn nằm trong volume `mongo-data`.

#### Cách 2. npm

Trong terminal thứ nhất, cài dependency và khởi động MongoDB replica set.

```sh
npm ci
npm run db:dev
```

Nếu dùng **MongoDB Atlas**, chỉ bật một `MONGODB_URI` trong `.env`, đặt `MONGODB_DB_NAME=chiikaiwa_dev` và bỏ qua `npm run db:dev`. Giữ `chiikaiwa_demo` riêng.

Khi database sẵn sàng, mở terminal thứ hai tại thư mục gốc để chạy migration và khởi động ứng dụng.

```sh
npm run db:migrate
npm run dev
```

### 4. Khởi tạo dữ liệu mẫu (tùy chọn)

Để tạo tài khoản thử trên MongoDB local, chạy lệnh tương ứng sau khi ứng dụng khởi động.

- **Docker Compose** — `docker compose exec api npm run db:seed -- --fixtures-only`
- **npm** — `npm run db:seed -- --fixtures-only`

Mặc định, `npm run db:seed` chỉ kiểm kê học liệu. Xem [hướng dẫn nạp học liệu N5–N1](docs/development/content-seed-checklist.md#4-bộ-học-liệu-n5n1-v3) để sao lưu và nạp dữ liệu demo.

## Các lệnh thường dùng

| Lệnh                 | Mục đích                                        |
| -------------------- | ----------------------------------------------- |
| `npm run dev`        | Chạy frontend và backend ở chế độ phát triển    |
| `npm run db:status`  | Xem trạng thái migration                        |
| `npm run db:migrate` | Áp dụng migration còn thiếu                     |
| `npm run lint`       | Kiểm tra mã nguồn bằng ESLint                   |
| `npm run typecheck`  | Kiểm tra kiểu dữ liệu trong JavaScript và JSDoc |
| `npm run build`      | Build frontend và kiểm tra cú pháp backend      |

## Kiểm thử

Sau khi cài dependency bằng `npm ci`, chạy `npm run check` để kiểm tra định dạng, lint, kiểu dữ liệu, chạy toàn bộ test và build dự án.

- `npm test` chạy các bài kiểm thử đơn vị, HTTP và giao diện.
- `npm run test:integration` chạy kiểm thử tích hợp trên MongoDB replica set tạm, độc lập với `.env`.

## Triển khai trên Vercel

Vercel build từ thư mục gốc theo [vercel.json](vercel.json) với Node.js 24.x. Frontend và API dùng chung origin. Docker Compose chỉ phục vụ phát triển trên máy cá nhân.

Cấu hình biến môi trường phía server, đặt `APP_ORIGIN` thành URL HTTPS và dùng database riêng cho Preview. Chạy migration trên database đích trước khi cho phép ghi dữ liệu.

## Tài liệu

- [Thiết kế hệ thống và tài liệu dự án](docs/README.md)
- [Tài liệu API và Swagger](docs/api/README.md)
- [Quản lý migration](server/persistence/migrations/README.md)
- [Hướng dẫn kiểm thử](docs/development/testing.md)
