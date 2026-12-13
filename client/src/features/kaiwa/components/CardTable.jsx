import { Button, Icon } from '../../../components/ui/controls.jsx';

/** @param {{count: number, used: number[], disabled: boolean, onDraw: (index: number) => void, slots?: number[], animateDeal?: boolean}} props */
export function CardTable({
  count,
  used,
  disabled,
  onDraw,
  slots,
  animateDeal = false,
}) {
  const available = (
    slots ?? Array.from({ length: count }, (_, index) => index)
  ).filter((slot) => !used.includes(slot));
  return (
    <div className="ck-draw">
      <div
        className={`ck-card-table${animateDeal ? ' ck-card-table--deal' : ''}`}
      >
        {available.map((slot, index) => (
          <div
            className="ck-card-slot"
            key={slot}
            style={
              animateDeal
                ? /** @type {import('react').CSSProperties} */ ({
                    '--deal-index': index,
                    '--deal-offset': (available.length - 1) / 2 - index,
                  })
                : undefined
            }
          >
            <Button
              variant="primary"
              className="ck-card-back"
              aria-label={`Bốc lá ${slot + 1}`}
              disabled={disabled}
              onClick={() => onDraw(slot)}
            >
              <span lang="ja">ち</span>
              <Icon name="diamond" size={34} />
            </Button>
          </div>
        ))}
      </div>
      <p className="ck-muted">
        Nội dung mở sau khi bốc. Vai của mỗi người được giữ riêng.
      </p>
    </div>
  );
}
