import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { Avatar, Badge, Card } from '../../components/ui/surfaces.jsx';
import { Friends } from '../../components/Friends.jsx';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { libraryPath } from '../library/library-api.js';

const confidenceLabels = [
  'Chưa tự tin',
  'Còn khá khó',
  'Tạm ổn',
  'Khá tự tin',
  'Rất tự tin',
];

const cardStatus = {
  completed: 'Đã hoàn thành',
  skipped: 'Đã bỏ qua',
  unfinished: 'Chưa hoàn thành',
  current: 'Chưa hoàn thành',
};

const endReasons = {
  left: 'Một thành viên đã rời phòng',
  connection_timeout: 'Hết thời gian kết nối lại',
  selection_timeout: 'Chưa chọn bộ trong thời gian cho phép',
  blocked: 'Phiên kết thúc do chặn thành viên',
  account_locked: 'Tài khoản không còn quyền tiếp tục',
  system_error: 'Phiên kết thúc do lỗi hệ thống',
};

/** @param {number} milliseconds */
function duration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes} phút ${String(seconds % 60).padStart(2, '0')} giây`;
}

/** @param {{sessionId?: string, summary?: import('../kaiwa/session-learning-api.js').SessionSummaryData, knowledgeStatus?: string, onRetryKnowledge?: () => void, savedKnowledge?: import('../library/library-api.js').Knowledge[], assessment?: {confidence: number|null, comment: string}, assessmentStatus?: string, assessmentError?: string, noteError?: string, personalWritePending?: boolean, showHistoryLink?: boolean, onNoteChange?: (value: string) => void, onNoteSave?: () => void, onNoteDelete?: () => void, onRefreshPersonal?: () => void, onAssessmentChange?: (value: {confidence: number|null, comment: string}) => void, onAssessmentSave?: () => void, safetyNotice?: string, onOpenSafety?: () => void, phase?: import('../../demo/kaiwa-fixtures.js').Phase, scenarioTitle?: string, outcomes?: {title: string, result: string}[], note: string, noteStatus: string, saved?: string[], knowledge?: typeof import('../../demo/kaiwa-fixtures.js').knowledge, onHome: () => void}} props */
export function SessionSummary({
  sessionId: propSessionId,
  summary,
  savedKnowledge = [],
  knowledgeStatus = 'ready',
  onRetryKnowledge,
  assessment = { confidence: null, comment: '' },
  assessmentStatus = 'idle',
  assessmentError = '',
  noteError = '',
  personalWritePending = false,
  onNoteChange,
  onNoteSave,
  onNoteDelete,
  onRefreshPersonal,
  onAssessmentChange,
  onAssessmentSave,
  safetyNotice = '',
  onOpenSafety,
  showHistoryLink = false,
  phase,
  scenarioTitle = '',
  outcomes = [],
  note,
  noteStatus,
  saved = [],
  knowledge = [],
  onHome,
}) {
  const [hoveredConfidence, setHoveredConfidence] = useState(
    /** @type {number|null} */ (null),
  );
  if (!summary)
    return (
      <DemoSummary
        phase={phase ?? 'selecting'}
        scenarioTitle={scenarioTitle}
        outcomes={outcomes}
        note={note}
        noteStatus={noteStatus}
        saved={saved}
        knowledge={knowledge}
        onHome={onHome}
      />
    );

  const { session, drawnCards, personal } = summary;
  const members = session.members ?? [];
  const leaver =
    session.endReason === 'left' && session.leftByActorKey
      ? members.find((member) => member.actorKey === session.leftByActorKey)
      : null;
  const deckVersionId = session.deckVersionId;
  const sessionId = propSessionId ?? '';
  const hasPractice = drawnCards.length > 0;
  return (
    <main className="ck-summary ck-scroll-region" data-screen-id="SC-10">
      {showHistoryLink ? (
        <Link className="ck-summary-back" to="/history">
          <span aria-hidden="true">←</span> Quay lại lịch sử
        </Link>
      ) : null}
      <header
        className={`ck-summary-hero${hasPractice ? ' ck-summary-hero--celebration' : ''}`}
      >
        <div className="ck-summary-art" aria-hidden="true">
          {hasPractice ? (
            <AssetImage
              className="ck-summary-mascot"
              assetId="mascot_flashcard_greeting"
            />
          ) : (
            <Friends />
          )}
        </div>
        <div className="ck-summary-hero__copy">
          <p className="ck-summary-kicker" lang="ja">
            おつかれさま！
          </p>
          <h1>
            {leaver
              ? `${leaver.displayName} đã rời phòng`
              : hasPractice
                ? 'Một cuộc trò chuyện thật vui!'
                : 'Buổi luyện đã kết thúc'}
          </h1>
          <p>
            {hasPractice
              ? 'Cùng nhìn lại những điều bạn đã luyện và lưu lại.'
              : 'Bạn có thể xem lại lý do kết thúc và ghi chú của mình.'}
          </p>
        </div>
      </header>

      {safetyNotice ? (
        <div className="ck-safety-notice" role="status" aria-live="polite">
          <p>{safetyNotice}</p>
        </div>
      ) : null}

      <Card className="ck-summary-overview">
        <div className="ck-summary-members">
          <div className="ck-summary-avatars" aria-hidden="true">
            {members.slice(0, 2).map((member) => (
              <Avatar
                key={member.actorKey}
                name={member.displayName}
                size={48}
                toneKey={member.actorKey}
              />
            ))}
          </div>
          <div>
            <span>Cùng tham gia phiên</span>
            <strong>
              {members.map((member) => member.displayName).join(' · ')}
            </strong>
          </div>
        </div>
        <dl>
          <div className="ck-summary-overview__duration">
            <dt>Thời lượng thực tế</dt>
            <dd>{duration(session.activeDurationMs)}</dd>
          </div>
          <div>
            <dt>Kết thúc phiên</dt>
            <dd>
              {endReasons[
                /** @type {keyof typeof endReasons} */ (session.endReason)
              ] ?? 'Đã kết thúc'}
            </dd>
          </div>
          <div>
            <dt>Bộ hội thoại</dt>
            <dd>
              {deckVersionId
                ? 'Đã chọn bộ hội thoại'
                : 'Chưa chọn bộ hội thoại'}
            </dd>
          </div>
        </dl>
      </Card>

      <div className="ck-summary-grid">
        <Card className="ck-summary-section">
          <header>
            <Badge tone="accent">01</Badge>
            <div>
              <h2>Tình huống đã luyện</h2>
              <p>Những phần hai bạn đã cùng thực hành.</p>
            </div>
          </header>
          {drawnCards.length ? (
            <ul className="ck-summary-list">
              {drawnCards.map((card) => (
                <li key={card.id}>
                  <Icon
                    name={card.status === 'completed' ? 'check' : 'cards'}
                    size={18}
                  />
                  <div>
                    <strong>{card.title}</strong>
                    <span>{cardStatus[card.status] ?? card.status}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ck-summary-empty">
              Phiên kết thúc trước khi bốc tình huống.
            </p>
          )}
        </Card>

        <Card className="ck-summary-section">
          <header>
            <Badge tone="accent">02</Badge>
            <div>
              <h2>Đã lưu trong buổi này</h2>
              <p>Kiến thức và ghi chú riêng để xem lại.</p>
            </div>
          </header>
          {knowledgeStatus === 'loading' ? (
            <p className="ck-summary-empty" role="status">
              Đang tải kiến thức đã lưu…
            </p>
          ) : knowledgeStatus === 'error' ? (
            <div role="alert">
              <p>Chưa tải được kiến thức đã lưu trong phiên này.</p>
              <Button
                variant="secondary"
                size="compact"
                onClick={onRetryKnowledge}
              >
                Thử lại kiến thức
              </Button>
            </div>
          ) : savedKnowledge.length ? (
            <ul className="ck-summary-knowledge">
              {savedKnowledge.map((item) => (
                <li key={item.versionId}>
                  <strong lang="ja">{item.expression}</strong>
                  <span>{item.meaning}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ck-summary-empty">
              Bạn chưa lưu kiến thức trong phiên này.
            </p>
          )}
          <div className="ck-summary-note-editor">
            <label htmlFor="ck-summary-note">Ghi chú riêng</label>
            <textarea
              id="ck-summary-note"
              value={note}
              maxLength={10000}
              onChange={(event) => onNoteChange?.(event.target.value)}
              placeholder="Ghi lại điều bạn muốn xem lại…"
            />
            <p
              className={
                noteStatus === 'error' || noteStatus === 'conflict'
                  ? 'ck-error'
                  : 'ck-muted'
              }
              role="status"
            >
              {noteStatus === 'saving'
                ? 'Đang lưu…'
                : noteStatus === 'saved'
                  ? 'Đã lưu riêng tư.'
                  : noteError || 'Thay đổi chưa được lưu.'}
            </p>
            <div className="ck-actions">
              <Button
                size="compact"
                loading={noteStatus === 'saving'}
                disabled={
                  personalWritePending ||
                  noteStatus === 'saved' ||
                  noteStatus === 'conflict'
                }
                onClick={onNoteSave}
              >
                Lưu ghi chú
              </Button>
              {personal.note !== undefined && (
                <Button
                  size="compact"
                  variant="ghost"
                  disabled={personalWritePending || noteStatus !== 'saved'}
                  onClick={onNoteDelete}
                >
                  Xóa ghi chú
                </Button>
              )}
              {noteStatus === 'conflict' && (
                <Button
                  size="compact"
                  variant="secondary"
                  disabled={personalWritePending}
                  onClick={onRefreshPersonal}
                >
                  Tải version mới
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card className="ck-summary-assessment">
        <header>
          <Badge tone="accent">03</Badge>
          <div>
            <h2>Tự đánh giá sau buổi luyện</h2>
            <p>Bạn cảm thấy mức độ tự tin của mình thế nào?</p>
          </div>
        </header>
        <fieldset
          onMouseLeave={() => setHoveredConfidence(null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setHoveredConfidence(null);
          }}
        >
          <legend className="ck-sr-only">Mức độ tự tin từ 1 đến 5</legend>
          <div className="ck-confidence-options">
            {confidenceLabels.map((label, index) => {
              const value = index + 1;
              return (
                <label
                  key={value}
                  onMouseEnter={() => setHoveredConfidence(value)}
                  className={
                    value <= (hoveredConfidence ?? assessment.confidence ?? 0)
                      ? 'ck-confidence-option--filled'
                      : ''
                  }
                >
                  <input
                    type="radio"
                    name="confidence"
                    aria-label={`${value} sao, ${label}`}
                    value={value}
                    checked={assessment.confidence === value}
                    onChange={() =>
                      onAssessmentChange?.({ ...assessment, confidence: value })
                    }
                    onFocus={() => setHoveredConfidence(value)}
                  />
                  <span className="ck-confidence-star">
                    <svg
                      width="40"
                      height="40"
                      viewBox="0 0 32 32"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M14.7 5.1Q16 2.5 17.3 5.1L20.2 10.8 26.5 11.7Q29.4 12.1 27.3 14.2L22.8 18.6 23.9 24.9Q24.4 27.8 21.8 26.4L16 23.4 10.2 26.4Q7.6 27.8 8.1 24.9L9.2 18.6 4.7 14.2Q2.6 12.1 5.5 11.7L11.8 10.8Z" />
                    </svg>
                  </span>
                  <strong className="ck-sr-only">{value} sao</strong>
                  <span className="ck-confidence-caption">{label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <label htmlFor="ck-assessment-comment">
          Điều bạn muốn cải thiện ở lần sau <span>(không bắt buộc)</span>
        </label>
        <textarea
          id="ck-assessment-comment"
          value={assessment.comment}
          maxLength={1000}
          onChange={(event) =>
            onAssessmentChange?.({ ...assessment, comment: event.target.value })
          }
          placeholder="Ví dụ: luyện phản xạ nhanh hơn khi gọi món…"
        />
        <div className="ck-summary-assessment-footer">
          <p
            className={
              assessmentStatus === 'error' || assessmentStatus === 'conflict'
                ? 'ck-error'
                : 'ck-muted'
            }
            role="status"
          >
            {assessmentStatus === 'saving'
              ? 'Đang lưu tự đánh giá…'
              : assessmentStatus === 'saved'
                ? 'Đã lưu tự đánh giá.'
                : assessmentError || 'Chọn một mức độ để lưu tự đánh giá.'}
          </p>
          <Button
            variant="primary"
            loading={assessmentStatus === 'saving'}
            disabled={
              personalWritePending ||
              assessment.confidence === null ||
              assessmentStatus === 'saved'
            }
            onClick={onAssessmentSave}
          >
            Lưu tự đánh giá
          </Button>
          {assessmentStatus === 'conflict' && (
            <Button
              variant="secondary"
              disabled={personalWritePending}
              onClick={onRefreshPersonal}
            >
              Tải version mới
            </Button>
          )}
        </div>
      </Card>

      <nav className="ck-summary-actions" aria-label="Học tiếp sau phiên">
        <section className="ck-summary-next">
          <h2>Tiếp tục học</h2>
          <div className="ck-summary-actions__study">
            {deckVersionId && (
              <>
                <Link
                  className="ck-button ck-button--secondary"
                  to={`/topics/${encodeURIComponent(deckVersionId)}`}
                >
                  <Icon name="book" />
                  Xem chủ đề
                </Link>
                <Link
                  className="ck-button ck-button--primary"
                  to={`/topics/${encodeURIComponent(deckVersionId)}/flashcard`}
                >
                  <Icon name="cards" />
                  Ôn flashcard
                </Link>
                <Link
                  className="ck-button ck-button--secondary"
                  to={libraryPath('/quiz', {
                    deckVersionId,
                    sourceSessionId: sessionId,
                  })}
                >
                  <Icon name="note" />
                  Luyện quiz
                </Link>
              </>
            )}
            <Link className="ck-button ck-button--secondary" to="/saved">
              <Icon name="star" />
              Kiến thức đã lưu
            </Link>
          </div>
        </section>
        <div className="ck-summary-actions__other">
          {onOpenSafety ? (
            <button
              type="button"
              className="ck-summary-utility-action"
              onClick={onOpenSafety}
            >
              <Icon name="shield" size={16} />
              Báo cáo / Chặn đối tác
            </button>
          ) : null}
          <button
            type="button"
            className="ck-summary-utility-action"
            onClick={onHome}
          >
            Về trang chính
          </button>
        </div>
      </nav>
    </main>
  );
}

/** @param {{phase: import('../../demo/kaiwa-fixtures.js').Phase, scenarioTitle: string, outcomes: {title: string, result: string}[], note: string, noteStatus: string, saved: string[], knowledge: typeof import('../../demo/kaiwa-fixtures.js').knowledge, onHome: () => void}} props */
function DemoSummary({
  phase,
  scenarioTitle,
  outcomes,
  note,
  noteStatus,
  saved,
  knowledge,
  onHome,
}) {
  return (
    <main className="ck-summary ck-summary--demo">
      <section>
        <h2>Hẹn một câu chuyện khác.</h2>
        <p>Phiên mẫu đã kết thúc cho cả hai.</p>
        <dl>
          <div>
            <dt>Thời gian cùng kết nối</dt>
            <dd>08:24 · mẫu</dd>
          </div>
          <div>
            <dt>Tình huống</dt>
            <dd>
              {phase === 'selecting'
                ? 'Chưa chọn bộ chủ đề.'
                : phase === 'drawing'
                  ? 'Chưa bốc thẻ tiếp theo.'
                  : phase === 'exhausted'
                    ? 'Đã đi hết bộ tình huống.'
                    : `${scenarioTitle} · Chưa hoàn thành`}
            </dd>
          </div>
          {outcomes.map((item, index) => (
            <div key={index}>
              <dt>{item.title}</dt>
              <dd>{item.result}</dd>
            </div>
          ))}
          <div>
            <dt>Kiến thức đã lưu</dt>
            <dd>
              {saved.length
                ? knowledge
                    .filter((item) => saved.includes(item.id))
                    .map((item) => item.word)
                    .join(' · ')
                : 'Chưa lưu mục nào.'}
            </dd>
          </div>
        </dl>
        <section className="ck-summary-note">
          <h3>Ghi chú riêng</h3>
          <p>{note || 'Chưa có ghi chú.'}</p>
          <small>
            {noteStatus === 'error' ? 'Chưa lưu được ghi chú.' : 'Dữ liệu mẫu.'}
          </small>
        </section>
        <Button onClick={onHome}>Về trang chính</Button>
      </section>
      <aside>
        <div className="ck-summary-art">
          <Friends />
        </div>
        <p lang="ja">また話そうね。</p>
      </aside>
    </main>
  );
}
