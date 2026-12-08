import { Button } from '../../../components/ui/controls.jsx';
const actionNames = {
  swap: 'Đổi vai',
  skip: 'Bỏ qua tình huống',
  complete: 'Hoàn thành và tiếp tục',
};

/** @param {{consent: {action: 'swap'|'skip'|'complete', incoming: boolean}, scenarioTitle: string, onRespond: (accepted: boolean) => void, onCancel?: () => void, disabled?: boolean, partnerName?: string}} props */
export function ConsentBanner({
  consent,
  scenarioTitle,
  onRespond,
  onCancel,
  disabled = false,
  partnerName = 'Haru',
}) {
  return (
    <div className="ck-consent" role="status">
      <div>
        <strong>
          {consent.incoming ? `${partnerName} đề nghị` : 'Bạn đề nghị'}:{' '}
          {actionNames[consent.action]}
        </strong>
        <p>
          {scenarioTitle} ·{' '}
          {consent.incoming
            ? 'Chờ phản hồi của bạn.'
            : `Đang chờ ${partnerName} đồng ý.`}
        </p>
      </div>
      {consent.incoming ? (
        <div className="ck-actions">
          <Button disabled={disabled} onClick={() => onRespond(false)}>
            Từ chối
          </Button>
          <Button
            disabled={disabled}
            variant="primary"
            onClick={() => onRespond(true)}
          >
            Đồng ý
          </Button>
        </div>
      ) : onCancel ? (
        <button className="ck-text-button" onClick={onCancel}>
          Hủy
        </button>
      ) : null}
    </div>
  );
}
