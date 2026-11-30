# Asset Library Chiikaiwa

Asset Library cho phép nhiều màn hình dùng một hình minh họa qua một ID ổn định. Registry dùng chung giữa Node và React được xây dựng từ manifest. Ảnh được phục vụ cùng bản build. MongoDB lưu tham chiếu `landmarkAssetId` trong nội dung bộ chủ đề khi quản trị viên chọn thủ công.

## Tổ chức tài nguyên

| Thành phần                                                                | Vai trò                                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Registry](../../shared/asset-library/registry.js)                        | Tra cứu theo ID, lọc theo loại và category, tìm theo tên hoặc tag, phân giải landmark phù hợp cho một chủ đề.                                                                                  |
| [Manifest pastel-v1](../../shared/asset-library/landmarks-pastel-v1.json) | Lưu 20 ID đã duyệt, tên tệp, kích thước gốc, nhóm minh họa, phiên bản phong cách và điểm neo. Các PNG gốc nằm trong [thư mục tĩnh pastel-v1](../../client/public/assets/chiikaiwa/pastel-v1/). |
| [Metadata landmark](../../shared/asset-library/landmark-metadata.json)    | Bổ sung nhãn tiếng Việt, tag gợi ý và minh họa đi kèm theo category.                                                                                                                           |
| [Danh mục dùng chung](../../shared/asset-library/catalog.json)            | Đăng ký các asset bổ sung cho các màn hình và giữ metadata của asset đã có.                                                                                                                    |
| [Island Template](../../shared/asset-library/island-templates.json)       | Lưu điểm neo, đường đi, địa hình và tham chiếu các hình ven bờ. Số điểm neo quyết định sức chứa của một trang.                                                                                 |
| [AssetImage](../../client/src/components/assets/AssetImage.jsx)           | Hiển thị tài nguyên từ registry trên React, cùng kích thước gốc nếu manifest đã cung cấp.                                                                                                      |

Một bản ghi gồm `id`, `type`, `category`, `label`, `path`, `tags`, `status` và `styleVersion`. Kích thước, điểm neo và Asset ID của minh họa đi kèm là tùy chọn. Registry hỗ trợ `landmark`, `mascot`, `environment`, `prop`, `sticker`, `scene` và `island-template`. ID của template dẫn đến dữ liệu bố cục. Component ảnh dùng cho sáu nhóm còn lại. Trang chủ, trang giới thiệu, trang xác thực và các mascot đang dùng ở thanh điều hướng cũng tham chiếu danh mục này.

Các PNG của bộ pastel-v1 được chép nguyên từ ZIP. Điểm neo của manifest cho biết phần chân công trình nằm ở đâu trong khung ảnh trong suốt. Kho chủ đề dùng điểm đó để căn hình trên đảo và làm gốc chuyển động.

## Chọn hình cho bộ chủ đề

1. Mở **Khu vực quản trị → Quản lý chủ đề** rồi tạo hoặc mở một bộ để chỉnh sửa.
2. Trong **Minh họa landmark**, tìm theo tên hoặc ID, lọc nhóm hình và chọn một bản xem trước. Chọn **Dùng landmark tự động** để bỏ lựa chọn thủ công.
3. Lưu nháp và xuất bản khi bộ sẵn sàng. Quyền quản trị, điều kiện hợp lệ, kiểm tra phiên bản và các tham chiếu học liệu tiếp tục đi qua API quản trị nội dung.

Một lựa chọn hợp lệ được lưu trong `draftPayload.landmarkAssetId`. Khi xuất bản, API của Kho chủ đề đọc ID từ đúng revision đã xuất bản. Sửa nháp không đổi hình của revision đang hiển thị. Khi bộ đã xuất bản chưa có nháp, trình sửa nạp nội dung và các tham chiếu học liệu từ revision đang xuất bản.

Resolver ưu tiên ID thủ công, rồi đến [ánh xạ của các bộ đã phát hành](../../shared/asset-library/legacy-topic-landmarks.json) theo `contentId`. Chủ đề mới chưa có lựa chọn sẽ được gợi ý từ mã chủ đề, tiêu đề, mô tả, category và tags. Nhà sinh hoạt là hình dự phòng. Ánh xạ tương thích giúp các bộ hiện có hiển thị ngay mà vẫn giữ nguyên các revision học liệu.

## Thêm asset

1. Thêm tệp đã duyệt vào `client/public/assets/chiikaiwa/` trong thư mục của bộ thiết kế tương ứng.
2. Cấp một ID mới và thêm bản ghi vào [danh mục dùng chung](../../shared/asset-library/catalog.json). Dùng `path` bắt đầu bằng `/assets/chiikaiwa/`. Với landmark, thêm tag mô tả tình huống sử dụng và điểm neo chuẩn hóa từ 0 đến 1 nếu cần.
3. Đặt `status` là `active` để asset xuất hiện trong bộ chọn. Dùng `deprecated` để ngừng gợi ý và chọn mới trong giao diện. Giữ nguyên ID và tệp cho các revision còn tham chiếu đến asset đó. Tài nguyên dự phòng được yêu cầu là một landmark đang hoạt động.
4. Chạy `npm run check` và mở bộ chọn để kiểm tra tên, bộ lọc và ảnh xem trước.

Ví dụ một bản ghi mới trong danh mục

```json
{
  "id": "landmark_bookshop_001",
  "type": "landmark",
  "category": "bookshop",
  "label": "Hiệu sách",
  "tags": ["hiệu sách", "mua sách"],
  "status": "active",
  "styleVersion": "pastel-v2",
  "path": "/assets/chiikaiwa/pastel-v2/landmark_bookshop_001.png",
  "width": 512,
  "height": 512,
  "anchor": { "x": 0.5, "y": 0.9 }
}
```

Thêm tệp và bản ghi manifest là đủ để tài nguyên xuất hiện sau lần build tiếp theo. Template mới được đăng ký trong `island-templates.json` và chọn theo ID ở màn hình sử dụng. Với một bộ chủ đề seed mới, thêm ID vào `payload.landmarkAssetId` nếu có hình đã chọn. Chủ đề cũng có thể dùng resolver tự động khi trường này được bỏ trống.

## Hiển thị theo Asset ID

```jsx
<AssetImage assetId="landmark_cafe_001" alt="Quán cà phê" />
```

Ở Kho chủ đề, `resolveTopicLandmark(topic)` trả về bản ghi cho công trình và component ảnh hiển thị theo `id`. Tệp công trình, địa hình, mascot, biển tên và trạng thái tương tác có các thành phần riêng. Island Template quyết định điểm neo, còn Pop & Bloom áp dụng ở lớp công trình theo trang.

Minh họa trong panel đi theo `companionId` của landmark đã phân giải, không theo ID hay thứ tự bộ chủ đề seed. Với bộ pastel-v1, giá trị này lấy từ bản ghi landmark hoặc metadata của category trong `landmark-metadata.json`. Companion loại `scene` hiển thị nguyên cảnh; loại `mascot` được ghép cạnh công trình. Khi chưa có companion hợp lệ, panel chỉ hiển thị công trình. Một số landmark dùng chung scene hoặc mascot hiện có.

Khi admin đổi landmark, minh họa trong panel cũng đổi theo sau khi xuất bản revision mới. Chủ đề seed mới có thể chọn một landmark hiện có mà không sửa frontend. Khi bổ sung một landmark mới, đăng ký `companionId` nếu có hình đi kèm; nếu bỏ trống, hình công trình vẫn hiển thị được. Các ảnh trong panel giữ tỷ lệ gốc và nằm trọn trong khung, gồm cả cảnh ghép.

`visitorId` của Đảo Chiikaiwa dùng `mascot_chiikawa_peek`, cùng hình với nút bắt đầu trên Home. Khi bấm một chủ đề, nhân vật nhô lên từ góc phải nút rồi vẫy tay. Hai lớp ảnh dùng chung nguồn, cắt phần tay bằng CSS để chuyển động riêng mà không sửa tệp gốc. Bấm lại phát lại lời chào; đổi chủ đề thu nhân vật cũ xuống. Đổi trang hoặc bộ lọc xóa trạng thái chào. Chế độ giảm chuyển động hiển thị tư thế tĩnh. Công trình vẫn căn giữa độc lập với mascot.
