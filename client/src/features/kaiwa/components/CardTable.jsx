import { Icon } from '../../../components/ui/controls.jsx';

/** @param {{count: number, used: number[], disabled: boolean, onDraw: (index: number) => void, slots?: number[], title?: string}} props */
export function CardTable({
  count,
  used,
  disabled,
  onDraw,
  slots,
  title = 'Một buổi hẹn cà phê',
}) {
  return (
    <div className="ck-draw">
      <h2>Chọn một câu chuyện.</h2>
      <p>{title}</p>
      <div className="ck-card-table">
        {(slots ?? Array.from({ length: count }, (_, index) => index)).map(
          (slot) =>
            !used.includes(slot) && (
              <button
                type="button"
                key={slot}
                aria-label={`Bốc lá ${slot + 1}`}
                disabled={disabled}
                onClick={() => onDraw(slot)}
              >
                <span lang="ja">ち</span>
                <Icon name="cards" size={27} />
              </button>
            ),
        )}
      </div>
      <p className="ck-muted">
        Nội dung mở sau khi bốc. Vai của mỗi người được giữ riêng.
      </p>
    </div>
  );
}
