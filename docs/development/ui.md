# UI Chiikaiwa

## Các màn hình

- **Trang chính:** lời mời luyện, tìm bạn, mã mời và góc học cá nhân. Hai cột ngang trên desktop, căn giữa theo chiều cao; footer ở cuối màn. Cửa sổ rộng tối đa 650px chuyển một cột.
- **Phòng hội thoại:** hai người luyện bên trái, thẻ tình huống ở giữa, gợi ý/ghi chú/chat bên phải và có thể ẩn. Danh sách và nội dung dài cuộn trong từng vùng; desktop không cuộn toàn trang. Cửa sổ hẹp mở công cụ thay vùng thẻ.
- **Thẻ vai:** tiếng Nhật, gồm tên vai, bối cảnh, tình huống, mục đích; có nút xem tiếng Việt. Vai riêng chỉ người được giao thấy. Đổi vai, bỏ qua và hoàn thành cần hai người đồng ý.
- **Tổng kết:** tình huống đã luyện, kiến thức đã lưu, ghi chú và hình minh họa trong khung hồng.

## Quy tắc thiết kế

- Dùng Nunito tự host, fallback tiếng Nhật; giữ giấy phép trong `client/src/assets/fonts/`.
- Dùng biến màu trong `client/src/styles/ui.css`: nền kem, chữ nâu, nút chính màu mận, vùng minh họa hồng và điểm nhấn xanh dịu. Không tạo bảng màu riêng ở từng màn.
- Nội dung ngắn, mỗi vùng có một mục đích. Giữ chữ Nhật dễ đọc, không thu nhỏ để ép nội dung vừa khung.
- Icon SVG cùng nét. Nút icon phải có tên truy cập và tooltip; nút bật/tắt có `aria-pressed`. Hành động quan trọng vẫn có nhãn chữ.
- Giữ focus bàn phím, trạng thái disabled/error/empty và reduced motion. Dialog trả focus về nơi mở; Escape hủy.
- Sao ở góc từng mục kiến thức để lưu/bỏ lưu. Minh họa dùng ở trang chủ và tổng kết, avatar chữ cái dùng cho người luyện.

## Component và cách dùng

Source chia theo chức năng:

```text
client/src/
├── components/         Friends và ui/controls dùng chung
├── features/
│   ├── home/           Home.jsx
│   ├── kaiwa/          KaiwaRoom.jsx và components/ của phòng
│   └── session-summary/ SessionSummary.jsx
├── demo/               ComponentPreview và fixture của phòng hội thoại
├── styles/ui.css       Màu, font, style và responsive dùng chung
└── assets/             Minh họa, font và giấy phép
```

Component chỉ dùng trong phòng ở `features/kaiwa/components/`; component dùng giữa các chức năng ở `components/`. Không đưa trang chủ hoặc tổng kết vào thư mục phòng.

| Component          | Cách dùng                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `Button`           | Hành động có chữ; `variant`: `primary`, `secondary` (mặc định), `danger`. Nhận `onClick`, `disabled`, `children`. |
| `Icon`             | Icon trang trí từ `name`, tùy chọn `size`; tên truy cập đặt trên nút chứa.                                        |
| `IconButton`       | Truyền `name`, `label`, `onClick`; `pressed` cho bật/tắt, `disabled` khi chưa thể thao tác.                       |
| `Home`             | Trang chủ và điểm vào luồng luyện.                                                                                |
| `ParticipantVideo` | Khung người luyện; nhận `name`, `self`, `camera`, `paused`. Hiện chỉ mô phỏng thiết bị.                           |
| `RoleCard`         | Thẻ Nhật/Việt; dữ liệu `scenario`, `roleIndex`, `translated`, `onTranslate`, `longContent`.                       |
| `KnowledgeItem`    | Một mục gợi ý; `item`, `saved`, `onToggle`; state do màn cha giữ.                                                 |
| `LeaveDialog`      | Xác nhận kết thúc; `onCancel`, `onConfirm`; tự quản lý focus.                                                     |
| `SessionSummary`   | Kết quả phiên qua props; không tự gọi API.                                                                        |
| `DeckPicker`       | Danh sách chủ đề; nhận `decks`, `disabled`, `onSelect`.                                                           |
| `CardTable`        | Bàn thẻ úp; nhận `count`, `used`, `disabled`, `onDraw`.                                                           |
| `ConsentBanner`    | Đề nghị đồng thuận; `consent`, `scenarioTitle`, `onRespond`, `onCancel`.                                          |
| `PrivateTools`     | Panel riêng; nhận dữ liệu/callback cho gợi ý, ghi chú và đóng panel. State do phòng giữ.                          |
| `Friends`          | Hình minh họa trang trí, alt rỗng.                                                                                |

```jsx
import { Button, Icon } from '../../components/ui/controls.jsx';

<Button variant="primary" onClick={onStart}>
  Tìm bạn luyện <Icon name="arrow" />
</Button>;
```

Dùng lại component hiện có trước khi tạo mới. Component nhận dữ liệu/callback qua props; màn cha quản lý trạng thái dùng chung. Không chép markup hoặc CSS của nút sang từng màn. Style giữ tiền tố `ck-` và nằm trong `client/src/styles/ui.css`; khi gắn vào ứng dụng thật cần import stylesheet này một lần.

`KaiwaRoom` điều phối trạng thái phiên; `demo/kaiwa-fixtures.js` chỉ chứa dữ liệu demo. Phòng hiện còn dùng fixture và state mô phỏng; đây chưa phải tích hợp nghiệp vụ. Khi tích hợp, lấy dữ liệu theo contract API, chỉ gửi vai được phép xem xuống client; không đưa toàn bộ fixture hai vai vào sản phẩm.

## Thiết kế và xem thử

Đối chiếu giao diện với thiết kế Figma của nhóm và [Design System](../frontend/design-system.md). Chạy `npm run dev --workspace client`, rồi mở `http://127.0.0.1:5173/__dev/components` để xem các trạng thái của component nền. Kiểm tra màn hình qua route thực tế và làm theo [testing guide](testing.md) khi thay đổi hành vi.

## Giới hạn demo

Chỉ bộ cà phê có ba tình huống tương tác. Chat, ghép bạn, mã mời, học liệu và thiết bị chưa kết nối dịch vụ. Ghi chú/kiến thức lưu trong bộ nhớ, reload sẽ mất. Hình minh họa là asset demo; cần xác nhận quyền sử dụng trước phát hành sản phẩm.

Yêu cầu sản phẩm đầy đủ: [UI/UX](../design/04-ui-ux-design.md), [SRS](../design/02-srs.md), [API](../design/07-api-specification.md).

## Học theo chủ đề

`/topics/:topicVersionId` mở thẳng Kiến thức. Ba lối Kiến thức, Flashcard và Quiz dùng chung breadcrumb, tiêu đề, badge và các sticker trong Asset Library. Tab dùng `PillMotion` để giữ hiệu ứng bong bóng và chế độ giảm chuyển động.

- Kiến thức tách Từ vựng/Ngữ pháp, phân trang trong khung desktop. Mỗi card giữ cách đọc, nghĩa, toàn bộ ví dụ song ngữ và trạng thái lưu. Bookmark tô màu và co giãn ngay khi bấm, không hiện spinner; bóng sáng bay theo vòng cung về nút Đã lưu, để lại đuôi chấm. Lỗi lưu hoàn lại trạng thái; thao tác đang gửi không tạo yêu cầu trùng. Chế độ giảm chuyển động bỏ các hiệu ứng này. Nút Đã lưu ở góc phải lọc theo trạng thái lưu trong tab đang chọn; bỏ lưu sẽ loại mục khỏi danh sách đang lọc. Liên kết nguồn vẫn đọc đúng revision.
- Flashcard bấm trực tiếp để lật 3D theo trục dọc, hai mặt dùng chung kích thước; reduced motion chuyển mặt tức thời. Ba số hiển thị thẻ mới, đang học/học lại và thẻ review đã đến hạn trong tập chủ đề. Mở đáp án và đánh giá tiếp tục dùng vé và lịch do server cấp; chỉ đánh giá mới ghi tiến độ. Again/Hard/Good nằm ngoài thẻ, với mô tả và hạn ôn trong tên truy cập.
- Quiz dùng sidebar chứa tiến độ và các số câu có thể chọn trực tiếp. Trước, Câu tiếp theo và Nộp bài luôn nằm ở cuối vùng câu hỏi. Nộp toàn bài một lần theo contract; kết quả cho xem từng câu, đáp án đúng, đáp án đã chọn và giải thích. Không chấm ở trình duyệt. Đáp án nháp và vị trí câu được giữ trong bộ nhớ khi chuyển giữa các tab của cùng bộ chủ đề; tải lại trang không cam kết phục hồi đáp án chưa nộp.

Áp dụng [quy tắc responsive chung](../frontend/design-system.md#63-quy-tắc-responsive-cho-web) và [kiểm tra trên desktop, tablet và mobile](testing.md#kiểm-tra-responsive). Kiến thức có chiều cao theo nội dung. Trên desktop, Flashcard và Quiz dùng phần chiều cao còn lại dưới header, giữ điều hướng trong khung. Khi cửa sổ thấp hoặc hẹp, cho cuộn theo nội dung. Header dùng landmark trên ô pastel theo trình độ, breadcrumb không lặp badge. Từ vựng/Ngữ pháp dùng một pill switch, các nút chuyển nội dung dùng hồng flat.

## Thành phần dùng chung khi học và ôn

- [StudyFrame](../../client/src/features/library/StudyFrame.jsx) quản lý đường dẫn quay lại, tiêu đề và chiều cao vùng học theo header thực tế. Kho chủ đề truyền các tab học, Ôn cá nhân truyền nhãn chế độ và đường dẫn về danh sách tương ứng.
- [LibraryKnowledge](../../client/src/features/library/LibraryParts.jsx) hiển thị từ hoặc mẫu câu, cách đọc, nghĩa và các ví dụ song ngữ nếu có. Kho chủ đề giữ nút lưu và thêm vào bộ. Danh sách đã lưu giữ loại kiến thức, xem nguồn và bỏ lưu.
- [Flashcard](../../client/src/features/library/TopicFlashcardPage.jsx) dùng chung cho chủ đề, mục đã lưu và bộ riêng. [CSS của thẻ](../../client/src/features/library/topic-classroom.css) giới hạn chiều cao ở 34rem và dùng `cqi`, `cqb` theo khung thẻ để điều chỉnh chữ. Mặt hỏi dài hơn 10 ký tự dùng cỡ nhỏ hơn. Dưới 40rem chiều rộng thẻ, mặt đáp xếp dọc. Dưới 26rem, nhãn đứng trên nội dung. Giữ cuộn trong từng mặt với nội dung dài.

## Bộ riêng và thẻ thủ công

`/decks` dành cho người học có tài khoản, mở từ Ôn cá nhân. Hai vùng Bộ riêng và Thẻ thủ công có danh sách phân trang, trạng thái tải/rỗng/lỗi riêng. Người học tạo, đổi tên và xóa bộ; tạo, sửa và xóa thẻ thủ công; chọn thẻ đã lưu hoặc thẻ thủ công để thêm vào bộ. Một mục kiến thức trong Kho chủ đề có nút dấu cộng mở danh sách bộ ngay tại card để thêm nhanh. Danh sách kiểm tra từng bộ, hiện dấu cộng khi có thể thêm và dấu kiểm khi thẻ đã nằm trong bộ; một thẻ vẫn có thể thuộc nhiều bộ.

Ôn cá nhân luôn có lối vào Bộ riêng và Thẻ thủ công cho người học có tài khoản. Khi chưa lưu kiến thức nguồn, màn hình hướng người học tới Kho chủ đề; ô tìm kiếm chỉ hiện khi có mục đã lưu hoặc đang lọc. Bộ rỗng đặt hành động Thêm thẻ cạnh hướng dẫn, còn danh sách thẻ thủ công trình bày mặt hỏi và mặt đáp theo cặp.

Ôn cá nhân đặt Kiến thức đã lưu và Bộ thẻ tự tạo trong hai card rộng bằng nhau trên desktop, cùng kiểu tiêu đề và đường phân cách; màn hẹp xếp hai card thành một cột. `/saved` và `/decks` dùng nền chuyển hồng sang kem đồng bộ với các màn học tập khác.

Trên `/decks`, thanh hai tab chia đều bề ngang và có nút về Ôn cá nhân; header vẫn đánh dấu Ôn cá nhân khi xem bộ hoặc học ở `/study`. Các hộp thoại quản lý bộ/thẻ và chọn thẻ dùng `Dialog` mặc định với nút đóng hoặc hủy ở footer. Nút tạo, sửa và xóa trên thanh công cụ/thẻ dùng icon có tên truy cập và tooltip; nút tạo chỉ nổi bật khi hover hoặc focus.

Xác nhận xóa phân biệt xóa bộ, xóa thẻ thủ công và chỉ bỏ quan hệ bộ–thẻ. Sau phản hồi `202 deleting`, giao diện hiển thị trạng thái đang xóa và khóa thao tác mới trên tài nguyên đó. Các thao tác gửi `expectedVersion` và khóa idempotency; lỗi version tải lại trạng thái, còn lỗi mạng giữ ý định để thử lại. Liên kết học bộ trỏ tới `/study` theo phạm vi `personalDeck`; màn ôn thẻ đã lưu và học bộ riêng dùng chung bố cục flashcard của Kho chủ đề với nhãn phạm vi và lối về nguồn. Nghiệm thu học bộ cần màn SC-14 và API BE-035 hoàn tất.

## Lịch sử luyện tập

`/history` dành cho người học có tài khoản, hiển thị phiên đã kết thúc từ `GET /me/sessions` và kết quả quiz đã nộp từ `GET /me/quizzes`, gồm cả quiz độc lập. Ô thống kê lấy `totalCount` của phiên ended từ server, không suy ra từ số mục đã tải. Hai danh sách có nút tải thêm và cursor riêng. Một phiên mở lại `/sessions/:sessionId/summary`; kết quả quiz mở `/quiz/:id`. Trạng thái đang tải, rỗng và lỗi được hiển thị riêng cho từng danh sách. Khách không có lịch sử tài khoản.

Màn tổng kết phiên dùng chung cho lúc vừa kết thúc và khi mở lại từ lịch sử. Phần đầu nhấn vào thành viên và thời lượng; lý do kết thúc, bộ hội thoại, tình huống, mục đã lưu, ghi chú riêng và tự đánh giá vẫn lấy từ summary thật. Phiên kết thúc trước khi bốc tình huống dùng lời dẫn trung tính. Người học có nút quay lại lịch sử ở đầu màn; khách chỉ xem tổng kết trong thời hạn được cấp.

API danh sách hiện chưa hỗ trợ tìm kiếm hoặc lọc theo thời gian trên toàn bộ lịch sử, nên màn này chưa có hai control đó. Danh sách rút gọn cũng chưa trả tên bộ chủ đề hoặc tổng số kết quả quiz; không suy ra các giá trị này từ một trang dữ liệu đã tải.

## Luyện nói

`/match` mở màn thiết lập hai cột theo luồng luyện nói: tiêu chí ở trái, mascot và hướng dẫn ngắn ở phải. Tab mã mời dùng cùng phần giới thiệu và cột mascot; phần trái chia hai cách tạo/nhập mã cho người học, còn khách chỉ nhập mã. Trong lúc chờ trạng thái điều phối từ server, hai route hiển thị ngay khung trang và placeholder ở vùng nội dung; các thao tác tạo lượt chỉ xuất hiện sau khi xác nhận trạng thái. Bộ lọc bổ sung mở trong khung bo góc thông thường và giữ các ưu tiên hồ sơ ở bên trong. Sau khi bắt đầu, các bước đang tìm, đề nghị ghép, chờ đối phương, chờ lâu và hết hạn hiển thị thành màn tập trung trên nền hồng; tiêu chí, quyền và mốc thời gian vẫn do server quyết định. Sau hai phút, người học có thể tiếp tục, sửa tiêu chí, chuyển sang mã mời hoặc ôn tập; chuyển cách chỉ sau khi hủy lượt tìm được xác nhận. Hủy, từ chối hoặc hết hạn không tự tìm lại. Trang không tự khởi tạo lượt tìm hoặc yêu cầu quyền micro khi chỉ mở `/match`.
