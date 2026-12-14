import { Link } from 'react-router';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { Avatar, Badge, Card } from '../../components/ui/surfaces.jsx';
import { useAuth } from '../auth/use-auth.js';
import {
  resolvePartnerDisplayName,
  resolveSessionPartner,
} from '../safety/safety-api.js';
import { readQuizHistory, readSessionHistory } from './history-api.js';
import { useHistoryPage } from './use-history-page.js';
import './history.css';

const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const endReasons = {
  left: 'Một thành viên đã rời phòng',
  connection_timeout: 'Hết thời gian kết nối lại',
  selection_timeout: 'Chưa chọn bộ trong thời gian cho phép',
  blocked: 'Phiên kết thúc do chặn thành viên',
  account_locked: 'Tài khoản không còn quyền tiếp tục',
  system_error: 'Phiên kết thúc do lỗi hệ thống',
};

/** @param {string} value */
function displayDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Không rõ ngày'
    : dateFormat.format(date);
}

/** @param {number} milliseconds */
function displayDuration(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${Math.floor(seconds / 60)} phút ${String(seconds % 60).padStart(2, '0')} giây`;
}

/** @param {{page: ReturnType<typeof useHistoryPage>, visibleCount: number, emptyText: string, emptyMascot: string, moreLabel: string}} props */
function HistoryState({
  page,
  visibleCount,
  emptyText,
  emptyMascot,
  moreLabel,
}) {
  if (!page.loaded && !page.error) {
    return (
      <p className="ck-history-state" role="status">
        Đang tải…
      </p>
    );
  }
  if (!page.loaded && page.error) {
    return (
      <div className="ck-history-state">
        <p role="alert">Không tải được lịch sử. Vui lòng thử lại.</p>
        <Button onClick={page.retry}>Thử lại</Button>
      </div>
    );
  }
  return (
    <>
      {visibleCount === 0 && !page.hasMore ? (
        <div className="ck-history-state ck-history-state--empty">
          <AssetImage assetId={emptyMascot} alt="" />
          <p>{emptyText}</p>
        </div>
      ) : null}
      {page.error ? (
        <p className="ck-history-page-error" role="alert">
          Không tải được trang tiếp theo. Hãy thử lại.
        </p>
      ) : null}
      {page.hasMore ? (
        <Button
          className="ck-history-more"
          loading={page.pending}
          onClick={page.error ? page.retry : page.more}
        >
          {page.error ? 'Thử tải lại' : moreLabel}
        </Button>
      ) : null}
    </>
  );
}

/** @param {{userId: string}} props */
function SessionHistory({ userId }) {
  const page = useHistoryPage(readSessionHistory, 'history:sessions');
  const sessions = page.items.filter((item) => item.status === 'ended');

  return (
    <>
      <header className="ck-history-intro">
        <div>
          <p lang="ja">会話の履歴</p>
          <h1>Lịch sử luyện tập</h1>
          <p>Xem lại các phiên luyện nói và kết quả quiz của bạn.</p>
        </div>
        <div className="ck-history-intro__art">
          <AssetImage assetId="mascot_kurimanju_notebook" alt="" />
          {page.totalCount !== null ? (
            <div
              className="ck-history-total"
              aria-label={`${page.totalCount} phiên đã kết thúc`}
            >
              <strong>{page.totalCount}</strong>
              <span>phiên đã kết thúc</span>
            </div>
          ) : null}
        </div>
      </header>
      <section
        className="ck-history-section"
        aria-labelledby="history-sessions"
      >
        <div className="ck-history-section__heading">
          <h2 id="history-sessions">Phiên luyện nói</h2>
          <p>Các buổi đã kết thúc, kể cả khi bị gián đoạn.</p>
        </div>
        <div className="ck-history-list">
          {sessions.map((session) => {
            const partner = resolveSessionPartner(session.members, {
              kind: 'user',
              userId,
            });
            const partnerName = resolvePartnerDisplayName(partner);
            const reason = session.endReason
              ? endReasons[
                  /** @type {keyof typeof endReasons} */ (session.endReason)
                ]
              : undefined;
            return (
              <Card className="ck-history-row" key={session.id}>
                <time
                  dateTime={session.startedAt}
                  className="ck-history-row__date"
                >
                  {displayDate(session.startedAt)}
                </time>
                <Avatar
                  name={partnerName}
                  size={48}
                  toneKey={partner?.actorKey}
                />
                <div className="ck-history-row__content">
                  <h3>{partnerName}</h3>
                  <p>{reason ?? 'Phiên đã kết thúc'}</p>
                </div>
                <span className="ck-history-row__duration">
                  {displayDuration(session.activeDurationMs)}
                </span>
                <Link
                  className="ck-history-row__link"
                  to={`/sessions/${encodeURIComponent(session.id)}/summary`}
                  aria-label={`Xem tổng kết phiên với ${partnerName} ngày ${displayDate(session.startedAt)}`}
                >
                  <Icon name="arrow" />
                </Link>
              </Card>
            );
          })}
        </div>
        {page.loaded && sessions.length === 0 && page.hasMore ? (
          <p className="ck-history-state">
            Chưa có phiên đã kết thúc trong các trang đã tải.
          </p>
        ) : null}
        <HistoryState
          page={page}
          visibleCount={sessions.length}
          emptyText="Bạn chưa có phiên luyện nói nào đã kết thúc."
          emptyMascot="mascot_usagi_notebook_jump"
          moreLabel="Xem thêm phiên"
        />
      </section>
    </>
  );
}

function QuizHistory() {
  const page = useHistoryPage(readQuizHistory, 'history:quizzes');
  const quizzes = page.items.filter((item) => item.status === 'submitted');

  return (
    <section className="ck-history-section" aria-labelledby="history-quizzes">
      <div className="ck-history-section__heading">
        <h2 id="history-quizzes">Kết quả quiz</h2>
        <p>Gồm cả quiz bạn làm độc lập với phiên luyện nói.</p>
      </div>
      <div className="ck-history-list">
        {quizzes.map((quiz) => (
          <Card className="ck-history-row" key={quiz.id}>
            <time
              dateTime={quiz.submittedAt ?? quiz.createdAt}
              className="ck-history-row__date"
            >
              {displayDate(quiz.submittedAt ?? quiz.createdAt)}
            </time>
            <div className="ck-history-row__quiz-icon" aria-hidden="true">
              <Icon name="book" />
            </div>
            <div className="ck-history-row__content">
              <h3>Quiz đã hoàn thành</h3>
              <p>
                {quiz.sourceSessionId ? 'Từ phiên luyện nói' : 'Quiz độc lập'}
              </p>
            </div>
            <Badge tone="accent" className="ck-history-row__score">
              {quiz.score}/{quiz.total} câu đúng
            </Badge>
            <Link
              className="ck-history-row__link"
              to={`/quiz/${encodeURIComponent(quiz.id)}`}
              aria-label={`Xem kết quả quiz ngày ${displayDate(quiz.submittedAt ?? quiz.createdAt)}`}
            >
              <Icon name="arrow" />
            </Link>
          </Card>
        ))}
      </div>
      {page.loaded && quizzes.length === 0 && page.hasMore ? (
        <p className="ck-history-state">
          Chưa có kết quả đã nộp trong các trang đã tải.
        </p>
      ) : null}
      <HistoryState
        page={page}
        visibleCount={quizzes.length}
        emptyText="Bạn chưa có kết quả quiz nào đã nộp."
        emptyMascot="mascot_hachiware_quiz_result"
        moreLabel="Xem thêm kết quả"
      />
    </section>
  );
}

export function HistoryPage() {
  const { user } = useAuth();
  return (
    <div className="ck-history-page" data-screen-id="SC-16">
      <div className="ck-history">
        <SessionHistory key={`sessions:${user?.id}`} userId={user?.id ?? ''} />
        <QuizHistory key={`quizzes:${user?.id}`} />
      </div>
    </div>
  );
}
