# Tái chạy QA-007 trên source lưu trữ

Dùng Node 24, npm 11 và chạy `npm ci` tại root checkout branch `docs/QA-007-learning-content`. Harness yêu cầu source `client/src`, `server`, `package.json`, `package-lock.json` khớp commit `c604fbc`; các thay đổi tài liệu không ảnh hưởng. Đây là kiểm chứng source lưu trữ, không thay cho QA develop mới nhất.

Chạy tại root repo bằng PowerShell, chọn thư mục output mới cho mỗi lượt:

```powershell
$qaRepo = (Get-Location).Path
$qaOutput = Join-Path $env:TEMP ('chiikaiwa-qa007-' + [guid]::NewGuid())
node docs/qa/reproduce/local-stack.mjs "$qaRepo" "$qaOutput" --http
```

Cần cổng 3019 và 5189 trống. `mongodb-memory-server` tải MongoDB 8.2.7 nếu chưa cache (cần mạng); có thể đặt `MONGOMS_SYSTEM_BINARY` tới binary tương ứng. Express và Vite chạy thật, MongoDB replica set tạm tạo riêng, ba migration chạy trước seed. Lệnh thoát khác 0 khi assertion thất bại và dừng stack sau khi chạy. Đọc `http-results.json` trong output; `stack-state.json` chỉ dùng local, không commit hoặc dùng lại sau khi stack dừng.

Harness HTTP chỉ chấp nhận URI MongoDB loopback, database `chiikaiwa_qa007_test` và marker khớp UUID/build của bootstrap trước khi reset dữ liệu learning fixture. Không dùng URI hay tài khoản dịch vụ ngoài. Evidence chỉ ghi status, mã lỗi và kết quả assertion, không ghi cookie/token.

Để kiểm UI thủ công, bỏ `--http`, mở `http://127.0.0.1:5189`. Tài khoản fixture `learner@qa007.example.test`, `partner@qa007.example.test`, `admin@qa007.example.test` cùng mật khẩu test `Qa007TestPass2026!`. Gõ `stop` rồi Enter ở terminal để dừng. Khi stack còn chạy, terminal khác có thể gọi `node docs/qa/reproduce/http-qa.mjs "$qaOutput"`; lệnh này reset dữ liệu learning fixture, vì vậy không chạy đồng thời khi thu evidence UI.

Lượt 11/12 gồm 11 nhóm assertion: catalog/RBAC, save dedupe, owner isolation, preview không ghi, FSRS idempotency, progress chung, quiz không lộ đáp án, publish không đủ ngưỡng, revision kiến thức, revision đáp án câu hỏi và quyền lịch sử sau hide. Fixture đổi đáp án chỉ phục vụ kiểm snapshot, không phải học liệu để xuất bản cho người học. Không bao phủ UI saved-study, LiveKit, Preview hoặc toàn bộ AT-08/09/13.
