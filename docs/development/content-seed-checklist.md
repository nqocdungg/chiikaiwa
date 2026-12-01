# Checklist Biên soạn & Rà soát Học liệu Seed (PB-31 / DATA-001)

Tài liệu này xác định các tiêu chí bắt buộc khi biên soạn dữ liệu học liệu seed (N5–N1) trước khi xuất bản vào cơ sở dữ liệu. Được sử dụng cho các đợt biên soạn `DATA-001`, `DATA-002`, `DATA-003`, `DATA-004`, `DATA-005`.

## 1. Tiêu chí số lượng tối thiểu (PB-31 & Tổng quan §5.1)

- [ ] **Tổng số tình huống:** Tối thiểu **25 tình huống** toàn hệ thống.
- [ ] **Phân bổ theo cấp độ JLPT:**
  - [ ] **N5:** Tối thiểu 5 tình huống hoàn chỉnh.
  - [ ] **N4:** Tối thiểu 5 tình huống hoàn chỉnh.
  - [ ] **N3:** Tối thiểu 5 tình huống hoàn chỉnh.
  - [ ] **N2:** Tối thiểu 5 tình huống hoàn chỉnh.
  - [ ] **N1:** Tối thiểu 5 tình huống hoàn chỉnh.
- [ ] **Tỷ lệ Quiz:** Mỗi tình huống bắt buộc có ít nhất **3 câu hỏi quiz** (tổng cộng tối thiểu 75 câu quiz toàn hệ thống).
- [ ] **Bộ chủ đề (Deck):** Mỗi cấp độ có ít nhất 1 bộ chủ đề; bộ dùng cho demo bốc bài có nhiều tình huống.

---

## 2. Tiêu chí chất lượng & cấu trúc dữ liệu (Database Design §7.1 & §7.2)

### Quy chuẩn định danh (Content Item & Content Version)

- [ ] Mỗi record có `contentId` (hoặc `_id` item): chuỗi ObjectId 24 ký tự hex đại diện cho định danh bền vững của học liệu (`content_items`).
- [ ] Mỗi record có `versionId`: chuỗi ObjectId 24 ký tự hex đại diện cho bản xuất bản (`content_versions`), với `revision` nguyên dương (bắt đầu từ `1`).
- [ ] Các mối quan hệ liên kết giữa các bản xuất bản trỏ tới `versionId` của bản ghi đích theo đúng hợp đồng Database Design §7.2 (`knowledgeVersionIds`, `questionVersionIds`, `scenarioVersionIds`).

### Thẻ tình huống (Scenario)

- [ ] Có bối cảnh (`context`) rõ ràng, mô tả tình huống giao tiếp đời thực.
- [ ] Có mục tiêu giao tiếp (`objective`) cụ thể để hai người học đo lường mức độ hoàn thành khi kết thúc.
- [ ] Có 2 vai độc lập (`roleA`, `roleB`), thể hiện rõ vai trò của từng người (người mua / người bán, bạn bè, đồng nghiệp...), không để trống hoặc sao chép nguyên văn vai của nhau.
- [ ] Có ít nhất 1 gợi ý diễn đạt (`hints`).
- [ ] Chứa tối thiểu 3 ID câu hỏi quiz (`questionVersionIds`) liên quan trực tiếp đến tình huống.
- [ ] Liên kết đúng với các mục kiến thức (`knowledgeVersionIds`) tương ứng.

### Kiến thức (Knowledge)

- [ ] Phân loại đúng loại: `vocabulary` (từ vựng) hoặc `grammar` (cấu trúc ngữ pháp).
- [ ] Có cách đọc (`reading`), giải nghĩa tiếng Việt (`meaning`) chuẩn xác.
- [ ] Có ít nhất 1 câu ví dụ song ngữ Nhật - Việt (`examples`) minh họa cách dùng trong ngữ cảnh.

### Câu hỏi Quiz (Question)

- [ ] **Trắc nghiệm (`multipleChoice`):**
  - Có mảng `options` chứa ít nhất 2 phương án lựa chọn.
  - Mỗi option có `id` duy nhất và nội dung `text` không rỗng.
  - Có `correctOptionId` hợp lệ và bắt buộc phải nằm trong danh sách `options`.
- [ ] **Điền ngắn (`shortAnswer`):**
  - Có mảng `acceptedAnswers` chứa ít nhất 1 đáp án được chấp nhận.
- [ ] Có giải thích (`explanation`) chi tiết vì sao đáp án đó đúng.
- [ ] Liên kết đúng tới `knowledgeVersionIds` nguồn nếu câu hỏi kiểm tra kiến thức đó.

### Bộ chủ đề (Deck)

- [ ] Tiêu đề (`title`) và khóa chủ đề (`topicKey`) rõ ràng.
- [ ] Cấp độ (`level`) thuộc một trong các cấp: `N5`, `N4`, `N3`, `N2`, `N1`.
- [ ] Mô tả (`description`) khái quát mục tiêu của bộ.
- [ ] Mảng `scenarioVersionIds` chứa ít nhất 1 tình huống hợp lệ.
- [ ] Danh sách `knowledgeVersionIds` và `questionVersionIds` được hợp nhất đầy đủ từ các tình huống trong bộ.

---

## 3. Quy trình rà soát học liệu (Review Workflow)

1. **Biên soạn:** Nhóm biên soạn nhập liệu vào file module dữ liệu JavaScript hoặc JSON.
2. **Kiểm tra tự động (Automated Quality Gate):**
   - Chạy hàm `validateSeedDataset(dataset)` từ `server/modules/content/content-validator.js`.
   - Kết quả phải đạt `isValid = true` và mảng `errors` rỗng trước khi chuyển sang bước tiếp theo.
3. **Kiểm tra nghiệp vụ tiếng Nhật:**
   - Người review chuyên môn kiểm tra tính tự nhiên của câu thoại, độ chính xác của ngữ pháp và từ vựng, mức độ phân loại phù hợp với cấp độ JLPT (N5–N1).
4. **Nghiệm thu & Seed:**
   - Sau khi review đạt, dữ liệu được chuyển giao cho script seed `DATA-002` để nạp an toàn vào cơ sở dữ liệu.

## 4. Bộ học liệu N5–N1 v3

[Manifest v3](../../server/persistence/seed/topic-content-v3.json) gồm 20 bộ, 60 tình huống, 323 từ vựng, 80 mẫu ngữ pháp và 501 câu quiz. Phiếu nguồn và review nằm trong `metadata.scenarioReviewBySeedKey`. Trạng thái phát hành là draft và cần duyệt độc lập về tiếng Nhật, bản dịch, cấp độ, gợi ý và phương án nhiễu trước khi xuất bản chính thức.

### Kiểm kê và nạp bản demo local

1. Trỏ cấu hình tới replica set local một node, chạy `npm run db:migrate`, rồi kiểm tra `npm run db:status`. Cần sẵn Admin hoạt động. Có thể tạo tài khoản mẫu local bằng `npm run db:seed -- --fixtures-only`. Đặt mật khẩu trong cấu hình local theo `.env.example`.
2. Chạy `npm run db:seed -- chiikaiwa_dev` với đúng tên trong `MONGODB_DB_NAME`. Báo cáo JSON cho biết số mục đang xuất bản, số revision, các tham chiếu và hành động theo ID. Dừng để đối chiếu các bản ghi `conflict` và `preserve`.
3. Với database demo local đã kiểm tra, dùng lệnh dưới đây và thay tên backup bằng đường dẫn mới trong thư mục có sẵn, nằm ngoài repository. `db:seed:topics` nhận cùng tham số.

```sh
npm run db:seed -- chiikaiwa_dev --apply-demo --backup ../tmp/chiikaiwa-before-v3.ejson
```

Backup dùng MongoDB Extended JSON để giữ kiểu BSON. Giữ file ở nơi chỉ người vận hành có quyền đọc vì có thể chứa học liệu riêng, ghi chú và dữ liệu học. Khi kiểm tra phục hồi, dùng một database riêng có migration, nhập `items` vào `content_items`, `versions` vào `content_versions`, `localizations` vào `scenario_translations` và `related` vào collection tương ứng. Hai mục `custom_content_items` và `custom_content_versions` thuộc các collection học liệu tương ứng. Đối chiếu revision, con trỏ và tham chiếu trước khi dùng bản phục hồi.

Lệnh giữ tất cả revision cũ. Với các ID có trong v3, lệnh tạo revision kế tiếp theo dữ liệu đang có và đổi con trỏ trong cùng transaction. Với seed đời trước có định danh riêng, lệnh chỉ ẩn bản ghi có con trỏ và version được xác nhận thuộc seed. Bản nháp của Admin được bảo toàn. Bản dịch nằm ở `scenario_translations`, dùng `_id` chính là ObjectId của revision tình huống. Kiểm thử [reseed v3](../../tests/integration/topic-content-v3.integration.test.js) chạy trên replica set tạm, thử rollback, restore và nạp lại.

### Đối chiếu lịch sử trước khi duyệt phát hành

Hai bảng migration trong manifest mô tả các bản phát hành v1 → v2 → v3. [Manifest v2 của repo](../../server/persistence/seed/topic-content-v2.json) và [bảng ID legacy](../../server/persistence/seed/legacy-seed-version-ids.json) bổ sung bằng chứng cho các revision trong nhánh ứng dụng và importer cũ. Việc xác định ID dùng cả contentId, versionId và kind. Các mục seed cũ có định danh riêng giữ ID nguồn lịch sử, kể cả khi cách viết từ vựng trùng với mục v3.

### Nạp v3 lên Atlas development

Dùng `--apply-atlas-dev` cho replica set Atlas của nhóm với `MONGODB_DB_NAME=chiikaiwa_dev`, `NODE_ENV=development` và URI Atlas dạng `mongodb+srv://`. Xác nhận môi trường và rà kế hoạch trước khi ghi.

```sh
npm run db:seed -- chiikaiwa_dev --backup ../tmp/chiikaiwa-atlas-dev-before-v3.ejson
```

Phục hồi thử file backup vào database local cách ly theo hướng dẫn trên. Sau khi đối chiếu dữ liệu phục hồi, chạy lệnh sau với cùng file.

```sh
npm run db:seed -- chiikaiwa_dev --apply-atlas-dev --backup ../tmp/chiikaiwa-atlas-dev-before-v3.ejson
```

Lệnh đối chiếu SRV hostname, tên replica set và dữ liệu với backup trước khi ghi. Transaction dừng nếu phát hiện thay đổi đồng thời. Nếu gặp trường hợp này, kiểm kê lại và tạo bản backup mới. Sau commit, chạy lại dry-run để đối chiếu số lượng, revision và tham chiếu. Atlas development dùng v3 để kiểm thử. Xuất bản chính thức cần duyệt học liệu độc lập và quy trình phát hành riêng.
