import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { TopicStudyContext } from './topic-study-context.js';
import { useParams, useSearchParams } from 'react-router';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { ApiError } from '../../services/errors.js';
import { LibraryMore, LibraryStatus } from './LibraryParts.jsx';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { StudyIcon } from '../../components/ui/StudyIcon.jsx';
import {
  readSavedPage,
  saveKnowledge,
  unsaveKnowledge,
  collectLibraryItems,
  libraryPath,
  readLibrary,
} from './library-api.js';
import {
  libraryError,
  useLibraryPage,
  useLibraryWrite,
} from './library-hooks.js';
import { postTopicStudy, studyDate } from './topic-study-api.js';
import { StudyFrame } from './StudyFrame.jsx';
import './topic-study.css';

/** @typedef {import('./topic-study-api.js').StudyCard} StudyCard */
/** @typedef {import('./topic-study-api.js').StudyReveal} StudyReveal */
/** @typedef {import('./topic-study-api.js').ReviewReceipt} ReviewReceipt */
/** @typedef {import('./topic-study-api.js').ReviewRecord} ReviewRecord */
/** @typedef {{type: 'topic', topicVersionId: string}|{type: 'saved'}|{type: 'personalDeck', deckId: string}} StudyScope */

const ratings = { 1: 'Cần học lại', 2: 'Nhớ nhưng còn khó', 3: 'Nhớ được' };
const labels = { 1: 'Again', 2: 'Hard', 3: 'Good' };

export function TopicFlashcardPage() {
  const { topicVersionId = '' } = useParams();
  const scope = useMemo(
    () => /** @type {StudyScope} */ ({ type: 'topic', topicVersionId }),
    [topicVersionId],
  );
  return (
    <section
      className="ck-topic-study ck-topic-flashcards"
      data-screen-id="SC-14"
    >
      <StudyFlashcards
        key={topicVersionId}
        scope={scope}
        mode="all"
        versionId={topicVersionId}
      />
    </section>
  );
}

export function StudyPage() {
  const [params] = useSearchParams();
  const kind = params.get('scope');
  const deckId = params.get('deckId');
  const mode = params.get('mode') === 'due' ? 'due' : 'all';
  const scope = useMemo(() => {
    if (kind === 'saved') return /** @type {StudyScope} */ ({ type: 'saved' });
    if (kind === 'personalDeck' && /^[a-f0-9]{24}$/iu.test(deckId ?? '')) {
      return /** @type {StudyScope} */ ({
        type: 'personalDeck',
        deckId: /** @type {string} */ (deckId),
      });
    }
    return null;
  }, [kind, deckId]);
  const returnTo = kind === 'personalDeck' ? '/decks' : '/saved';
  const title = kind === 'personalDeck' ? 'Học bộ riêng' : 'Ôn thẻ đã lưu';

  return (
    <StudyFrame
      fixed
      screenId="SC-14"
      backTo={returnTo}
      backLabel={kind === 'personalDeck' ? 'Bộ riêng' : 'Ôn cá nhân'}
      title={mode === 'due' ? title + ' · Đến hạn' : title}
      icon={<AssetImage assetId="sticker_study_flashcard" alt="" />}
      actions={<span className="ck-personal-study__mode">Flashcard</span>}
    >
      <section className="ck-topic-study ck-topic-flashcards">
        {scope ? (
          <StudyFlashcards
            key={`${kind}:${deckId ?? ''}:${mode}`}
            scope={scope}
            mode={mode}
          />
        ) : (
          <p role="alert">
            Phạm vi học không hợp lệ. Hãy chọn lại từ góc ôn cá nhân.
          </p>
        )}
      </section>
    </StudyFrame>
  );
}

/** @typedef {import('./topic-study-context.js').CardSummary} CardSummary */

/** @param {CardSummary} counts @param {StudyCard['progress']} progress @param {number} now @param {number} delta */
function countProgress(counts, progress, now, delta) {
  if (progress?.state === 'new') counts.new += delta;
  else if (progress?.state === 'learning' || progress?.state === 'relearning')
    counts.learning += delta;
  else if (
    progress?.state === 'review' &&
    progress.dueAt &&
    Date.parse(progress.dueAt) <= now
  )
    counts.due += delta;
}

/** @param {{scope: StudyScope, mode: 'all'|'due', versionId?: string}} props */
function StudyFlashcards({ scope, mode, versionId = '' }) {
  const { flashcards, rememberCards } = useContext(TopicStudyContext);
  const [previous] = useState(() =>
    scope.type === 'topic' ? flashcards : undefined,
  );
  const [summary, setSummary] = useState(previous?.summary);
  const load = useCallback(
    /** @param {string|null} cursor @param {AbortSignal} signal */
    (cursor, signal) =>
      /** @type {Promise<import('./library-api.js').Page<StudyCard> & {summary?:CardSummary}>} */ (
        postTopicStudy(
          '/study/cards/query',
          {
            scope,
            mode,
            ...(scope.type === 'topic' && cursor ? { limit: 50 } : {}),
            ...(cursor ? { cursor } : {}),
          },
          { signal },
        )
      ),
    [scope, mode],
  );
  const loadAll = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items: await collectLibraryItems(load, signal),
    }),
    [load],
  );
  const loadPage = useCallback(
    /** @param {string|null} cursor @param {AbortSignal} signal */
    async (cursor, signal) => {
      const page = await load(cursor, signal);
      signal.throwIfAborted();
      if (!cursor) setSummary(page.summary);
      return page;
    },
    [load],
  );
  const cards = useLibraryPage(previous ? loadAll : loadPage);
  const { pending, error, more } = cards;
  const preview = pending && !cards.data ? previous : undefined;
  const items = cards.data ?? preview?.items;
  const hasMore = preview?.hasMore ?? cards.hasMore;
  useEffect(() => {
    if (hasMore && !pending && !error) void more();
  }, [hasMore, pending, error, more]);
  const loadSource = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items:
        scope.type === 'topic'
          ? await collectLibraryItems(
              (cursor, requestSignal) =>
                /** @type {Promise<import('./library-api.js').Page<import('./library-api.js').Knowledge>>} */ (
                  readLibrary(
                    libraryPath(
                      '/topic-versions/' +
                        encodeURIComponent(versionId) +
                        '/knowledge',
                      { cursor },
                    ),
                    requestSignal,
                  )
                ),
              signal,
            )
          : [],
    }),
    [scope, versionId],
  );
  const source = useLibraryPage(
    loadSource,
    true,
    scope.type === 'topic' ? `topic:knowledge:${versionId}` : '',
  );

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const [index, setIndex] = useState(previous?.index ?? 0);
  const card = items?.[index];
  useEffect(() => {
    if (items?.length && rememberCards)
      rememberCards({ items, index, hasMore, summary });
  }, [items, index, hasMore, summary, rememberCards]);

  const counts = useMemo(() => {
    if (hasMore) return summary;
    const result = { total: items?.length ?? 0, new: 0, learning: 0, due: 0 };
    for (const item of items ?? [])
      countProgress(result, item.progress, now, 1);
    return result;
  }, [items, hasMore, summary, now]);

  return (
    <LibraryStatus
      {...cards}
      empty={!card && (hasMore || !items?.length)}
      retry={hasMore ? more : cards.reload}
      emptyText={
        mode === 'due'
          ? 'Chưa có thẻ đến hạn.'
          : scope.type === 'personalDeck'
            ? 'Bộ riêng chưa có thẻ để ôn.'
            : 'Chưa có thẻ để ôn.'
      }
    >
      {card ? (
        <Flashcard
          key={card.cardKey}
          card={card}
          sourceError={Boolean(source.error)}
          reloadSource={source.reload}
          sourceKnowledge={source.data?.find(
            (item) => card.cardKey === 'knowledge:' + item.id,
          )}
          versionId={versionId}
          scope={scope}
          position={index + 1}
          total={counts?.total}
          counts={
            counts ? [counts.new, counts.learning, counts.due] : undefined
          }
          onPrevious={index > 0 ? () => setIndex(index - 1) : undefined}
          onReviewed={(progress) => {
            if (hasMore && summary) {
              const updated = { ...summary };
              countProgress(updated, card.progress, now, -1);
              countProgress(updated, progress, now, 1);
              setSummary(updated);
            }
            cards.setData(
              (current) =>
                (current ?? items)?.map((item) =>
                  item.cardKey === card.cardKey ? { ...item, progress } : item,
                ) ?? [],
            );
          }}
          onStale={cards.reload}
          onNext={() => setIndex(index + 1)}
        />
      ) : cards.hasMore ? (
        <LibraryMore {...cards} />
      ) : (
        <div className="ck-flashcard-complete">
          <AssetImage assetId="mascot_chiikawa_card_stack" alt="" />
          <div className="ck-flashcard-complete__content">
            <h2>Đã xem hết thẻ</h2>
            <p>Bạn đã đi qua tất cả thẻ trong lượt này.</p>
            <Button
              leadingIcon={<Icon name="repeat" size={20} />}
              onClick={() => {
                setIndex(0);
                void cards.reload();
              }}
            >
              Ôn lại
            </Button>
          </div>
        </div>
      )}
    </LibraryStatus>
  );
}

/** @param {{card: StudyCard, scope: StudyScope, sourceKnowledge?: import('./library-api.js').Knowledge, sourceError: boolean, reloadSource: ()=>void, versionId: string, position: number, total?: number, counts?: number[], onPrevious?: () => void, onReviewed: (progress: StudyCard['progress']) => void, onNext: () => void, onStale: () => void}} props */
function Flashcard({
  card,
  scope,
  sourceKnowledge,
  sourceError,
  reloadSource,
  versionId,
  position,
  total,
  counts,
  onPrevious,
  onReviewed,
  onNext,
  onStale,
}) {
  const currentSource =
    sourceKnowledge?.versionId === card.contentVersionId
      ? sourceKnowledge
      : undefined;
  const loadKnowledge = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items:
        !currentSource && card.cardKey.startsWith('knowledge:')
          ? [
              /** @type {import('./library-api.js').Knowledge} */ (
                await readLibrary(
                  libraryPath(
                    '/knowledge/' +
                      encodeURIComponent(
                        card.cardKey.slice('knowledge:'.length),
                      ),
                    { versionId: card.contentVersionId },
                  ),
                  signal,
                )
              ),
            ]
          : [],
    }),
    [card.cardKey, card.contentVersionId, currentSource],
  );
  const metadata = useLibraryPage(loadKnowledge);
  const knowledge = currentSource ?? metadata.data?.[0];
  const [reveal, setReveal] = useState(/** @type {StudyReveal|null} */ (null));
  const [receipt, setReceipt] = useState(
    /** @type {ReviewReceipt|null} */ (null),
  );
  const [requesting, setRequesting] = useState(false);
  const [revealError, setRevealError] = useState('');
  const [front, setFront] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [retryRating, setRetryRating] = useState(
    /** @type {1|2|3|null} */ (null),
  );
  const request = useRef(/** @type {AbortController|null} */ (null));
  const review = useLibraryWrite();

  useEffect(() => () => request.current?.abort(), []);

  async function revealAnswer() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setRequesting(true);
    setRevealError('');
    try {
      setReveal(
        await postTopicStudy(
          '/study/cards/reveal',
          {
            scope,
            cardKey: card.cardKey,
          },
          { signal: controller.signal },
        ),
      );
      setFront(false);
    } catch (error) {
      if (!controller.signal.aborted) {
        setFront(true);
        setRevealError(libraryError(error, 'Không mở được đáp án.'));
        if (
          error instanceof ApiError &&
          (error.isVersionConflict() || [404, 410].includes(error.status))
        )
          onStale();
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setRequesting(false);
    }
  }

  /** @param {1|2|3} rating */
  function saveRating(rating) {
    if (!reveal) return;
    void review.write(
      reveal.reviewTicket + ':' + rating,
      async (options) => {
        try {
          const savedReceipt = /** @type {ReviewReceipt} */ (
            await postTopicStudy(
              '/study/reviews',
              { reviewTicket: reveal.reviewTicket, rating },
              options,
            )
          );
          setReceipt(savedReceipt);
          onReviewed(savedReceipt.progress);
          setRetryRating(null);
        } catch (error) {
          if (
            error instanceof ApiError &&
            (error.code === 'REVIEW_TICKET_EXPIRED' ||
              error.isVersionConflict() ||
              [404, 410].includes(error.status))
          ) {
            setReveal(null);
            setFront(true);
            onStale();
          }
          setRetryRating(
            error instanceof ApiError && error.isRetryable() ? rating : null,
          );
          throw error;
        }
      },
      () => {
        setReveal(null);
        setFront(true);
      },
    );
  }

  return (
    <div className="ck-flashcard-stage">
      <div>
        {sourceError && (
          <div className="ck-flashcard-metadata-error" role="alert">
            Không tải được nguồn kiến thức để lưu.{' '}
            <Button onClick={reloadSource}>Thử lại nguồn kiến thức</Button>
          </div>
        )}
        {Boolean(metadata.error) && (
          <div className="ck-flashcard-metadata-error" role="alert">
            Không tải được nội dung bổ sung.{' '}
            <Button onClick={metadata.reload}>Thử lại</Button>
          </div>
        )}
        <div className="ck-flashcard-progress">
          <AssetImage assetId="sticker_study_flashcard" />
          <strong>
            Thẻ {position} / {total ?? '…'}
          </strong>
          <progress
            value={total ? position : undefined}
            max={total}
            aria-label="Tiến độ thẻ"
          />
        </div>
      </div>
      <div className="ck-flashcard-row">
        <button
          className="ck-round-control"
          aria-label="Thẻ trước"
          disabled={
            !onPrevious || requesting || review.pending || retryRating !== null
          }
          onClick={onPrevious}
        >
          <span className="ck-chevron-left">
            <StudyIcon name="chevron" />
          </span>
        </button>
        <div
          className="ck-flashcard-surface"
          data-long={card.front.length > 10 || undefined}
          data-face={front ? 'front' : 'back'}
        >
          {sourceKnowledge && (
            <FlashcardBookmark
              knowledge={sourceKnowledge}
              versionId={versionId}
            />
          )}
          <button
            className="ck-flashcard-flip"
            aria-label={front ? 'Mở đáp án' : 'Xem mặt trước'}
            disabled={requesting}
            onClick={() => {
              if (front) {
                if (reveal) setFront(false);
                else void revealAnswer();
              } else setFront(true);
            }}
          >
            <span
              className="ck-flashcard-face ck-flashcard-face--front"
              aria-hidden={!front}
            >
              <h2 lang="ja">{card.front}</h2>
              {knowledge?.reading && (
                <p lang="ja" className="ck-flashcard-reading">
                  {knowledge.reading}
                </p>
              )}
              <span className="ck-flashcard-hint">
                Nhấn vào thẻ để xem đáp án
              </span>
              <AssetImage
                className="ck-flashcard-mascot"
                assetId="mascot_flashcard_greeting"
              />
            </span>
            <span
              className="ck-flashcard-face ck-flashcard-face--back"
              aria-hidden={front}
            >
              {reveal && (
                <>
                  <div className="ck-flashcard-word">
                    <h2 lang="ja">{card.front}</h2>
                    {knowledge?.reading && <p lang="ja">{knowledge.reading}</p>}
                  </div>
                  <div className="ck-flashcard-answer">
                    {card.cardKey.startsWith('manual:') ? (
                      <div className="ck-flashcard-answer-line">
                        <span className="ck-answer-label">Mặt đáp</span>
                        <p>{reveal.back}</p>
                      </div>
                    ) : (
                      reveal.back
                        .split('\n\n')
                        .filter(
                          (part) =>
                            !knowledge?.reading ||
                            !part.startsWith('Cách đọc:'),
                        )
                        .map((part, i) => (
                          <div className="ck-flashcard-answer-line" key={i}>
                            <span className="ck-answer-label">
                              {i === 0 ? 'Ý nghĩa' : 'Ví dụ'}
                            </span>
                            <div>
                              {part.split('\n').map((line, j) =>
                                i === 0 ? (
                                  <p key={j}>{line}</p>
                                ) : j === 0 ? (
                                  <strong lang="ja" key={j}>
                                    {line}
                                  </strong>
                                ) : (
                                  <p lang="vi" key={j}>
                                    {line}
                                  </p>
                                ),
                              )}
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </>
              )}
            </span>
          </button>
        </div>
        <button
          className="ck-round-control"
          aria-label="Thẻ tiếp theo"
          disabled={requesting || review.pending || retryRating !== null}
          onClick={onNext}
        >
          <StudyIcon name="chevron" />
        </button>
      </div>
      <div className="ck-flashcard-footer">
        {front ? (
          <div className="ck-flashcard-counts">
            {['Mới', 'Đang học', 'Cần ôn'].map((label, i) => (
              <span
                key={label}
                tabIndex={0}
                className={'ck-flashcard-count ck-flashcard-count--' + i}
                aria-label={label + ': ' + (counts?.[i] ?? '…')}
              >
                <i aria-hidden="true" />
                {counts?.[i] ?? '…'}
                <span role="tooltip">{label}</span>
              </span>
            ))}
            <button
              className="ck-flashcard-info"
              aria-label="Lịch sử ôn thẻ"
              aria-pressed={showHistory}
              onClick={() => setShowHistory(!showHistory)}
            >
              ⓘ
            </button>
          </div>
        ) : reveal && !receipt ? (
          <div
            className="ck-flashcard-ratings"
            role="group"
            aria-label="Đánh giá mức độ ghi nhớ"
          >
            {reveal.preview.map(({ rating, dueAt }) => (
              <Button
                key={rating}
                className={'ck-rating ck-rating--' + rating}
                disabled={
                  review.pending ||
                  (retryRating !== null && retryRating !== rating)
                }
                aria-label={
                  labels[rating] +
                  ' · ' +
                  ratings[rating] +
                  ' · ' +
                  studyDate(dueAt)
                }
                onClick={() => saveRating(rating)}
              >
                <AssetImage assetId="mascot_flashcard_rating" />
                {labels[rating]}
              </Button>
            ))}
          </div>
        ) : receipt ? (
          <div role="status">
            Đã lưu. Ôn lại lúc {studyDate(receipt.progress.dueAt)}.{' '}
            <Button onClick={onNext}>Thẻ tiếp theo</Button>
          </div>
        ) : null}
      </div>
      {revealError && (
        <p role="alert">
          {revealError} <Button onClick={revealAnswer}>Thử lại</Button>
        </p>
      )}
      {!receipt && review.error && <p role="alert">{review.error}</p>}
      {showHistory && (
        <div className="ck-flashcard-history">
          <ReviewHistory
            key={receipt?.progress.dueAt ?? ''}
            cardKey={card.cardKey}
          />
        </div>
      )}
    </div>
  );
}

/** @param {{cardKey: string}} props */
function ReviewHistory({ cardKey }) {
  const load = useCallback(
    /** @param {string|null} cursor @param {AbortSignal} signal */
    (cursor, signal) =>
      /** @type {Promise<import('./library-api.js').Page<ReviewRecord>>} */ (
        readLibrary(libraryPath('/me/reviews', { cardKey, cursor }), signal)
      ),
    [cardKey],
  );
  const history = useLibraryPage(load);
  return (
    <LibraryStatus
      {...history}
      empty={!history.data?.length}
      retry={history.reload}
      emptyText="Thẻ chưa có lượt ôn."
    >
      <ul className="ck-topic-study__results">
        {history.data?.map((item) => (
          <li key={item.id}>
            <strong>{labels[item.rating]}</strong>
            <p>
              {studyDate(item.reviewedAt)} · Lịch ôn {studyDate(item.nextDueAt)}
            </p>
          </li>
        ))}
      </ul>
      <LibraryMore {...history} />
    </LibraryStatus>
  );
}

/** @param {{knowledge: import('./library-api.js').Knowledge, versionId: string}} props */
function FlashcardBookmark({ knowledge, versionId }) {
  const load = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items: await collectLibraryItems(readSavedPage, signal),
    }),
    [],
  );
  const saved = useLibraryPage(load, false, 'saved:all');
  const entry = saved.data?.find((item) => item.knowledge.id === knowledge.id);
  const action = useLibraryWrite();
  const [optimisticSaved, setOptimisticSaved] = useState(
    /** @type {boolean|null} */ (null),
  );
  const isSaved = optimisticSaved ?? Boolean(entry);
  return (
    <div className="ck-flashcard-bookmark">
      <button
        aria-label={(isSaved ? 'Bỏ lưu ' : 'Lưu ') + knowledge.expression}
        aria-pressed={isSaved}
        aria-busy={action.pending}
        disabled={saved.pending || Boolean(saved.error) || action.pending}
        onClick={() => {
          setOptimisticSaved(!entry);
          void action.write(
            entry
              ? 'remove:' + entry.id + ':' + entry.version
              : 'save:' + knowledge.versionId,
            async (options) => {
              try {
                if (entry) {
                  await unsaveKnowledge(entry, options);
                  saved.setData(
                    (items) =>
                      items?.filter((item) => item.id !== entry.id) ?? null,
                  );
                } else {
                  const created = await saveKnowledge(
                    knowledge,
                    versionId,
                    options,
                  );
                  saved.setData((items) => [created, ...(items ?? [])]);
                }
              } catch (failure) {
                if (
                  !options.signal.aborted &&
                  failure instanceof ApiError &&
                  failure.isRetryable()
                ) {
                  void saved.reload();
                }
                throw failure;
              } finally {
                setOptimisticSaved(null);
              }
            },
            saved.reload,
          );
        }}
      >
        <svg aria-hidden="true" width="25" height="29" viewBox="0 0 25 29">
          <path
            d="M5 2h15a2 2 0 0 1 2 2v22l-9.5-6L3 26V4a2 2 0 0 1 2-2Z"
            fill={isSaved ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </button>
      {saved.error ? (
        <button onClick={saved.reload}>Thử lại trạng thái lưu</button>
      ) : null}
      {action.error && <p role="alert">{action.error}</p>}
    </div>
  );
}
