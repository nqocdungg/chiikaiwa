import { Button } from '../../../components/ui/controls.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';

/** @param {{onCancel: () => void, onConfirm: () => void, pending?: boolean, partnerName?: string, hasPendingNote?: boolean}} props */
export function LeaveDialog({
  onCancel,
  onConfirm,
  pending = false,
  partnerName,
  hasPendingNote = false,
}) {
  return (
    <Dialog
      open
      appearance="sticker"
      align="center"
      footerClassName="ck-leave-actions"
      onClose={onCancel}
      title="Rời phòng cho cả hai?"
      description={
        partnerName
          ? `Phiên luyện của bạn và ${partnerName} sẽ kết thúc.`
          : 'Phiên luyện sẽ kết thúc cho cả hai.'
      }
      footer={
        <>
          <Button
            appearance="sticker"
            variant="secondary"
            size="compact"
            onClick={onCancel}
          >
            Ở lại phòng
          </Button>
          <Button
            appearance="sticker"
            variant="danger"
            size="compact"
            onClick={onConfirm}
            loading={pending}
          >
            {pending ? 'Đang rời phòng…' : 'Rời và xem tổng kết'}
          </Button>
        </>
      }
    >
      <p>Hành động này không thể hoàn tác sau khi đã xác nhận.</p>
      {hasPendingNote && (
        <p>
          Bản ghi chú chưa lưu sẽ được lưu trước khi mở tổng kết. Nếu lưu lỗi,
          bạn có thể thử lại tại tổng kết.
        </p>
      )}
    </Dialog>
  );
}
