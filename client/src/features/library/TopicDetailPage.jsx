import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { Button, Icon } from '../../components/ui/controls.jsx';
import {
  collectLibraryItems,
  libraryPath,
  readLibrary,
  readSavedPage,
  saveKnowledge,
  unsaveKnowledge,
} from './library-api.js';
import { useLibraryPage, useLibraryWrite } from './library-hooks.js';
import { LibraryStatus } from './LibraryParts.jsx';
import { PillMotion } from '../../components/ui/PillMotion.jsx';
import { StudyIcon } from '../../components/ui/StudyIcon.jsx';
import { KnowledgeSaveFlight } from './KnowledgeSaveFlight.jsx';
import { useAuth } from '../auth/use-auth.js';
import { AddKnowledgeToDeck } from '../personal-decks/AddKnowledgeToDeck.jsx';
import './topic-island.css';

/** @typedef {import('./library-api.js').Knowledge} Knowledge */
/** @typedef {import('./library-api.js').SavedItem} SavedItem */

export function TopicDetailPage() {
  const { topicVersionId = '' } = useParams();
  const [params] = useSearchParams();
  return (
    <TopicDetail
      key={JSON.stringify([
        topicVersionId,
        params.get('knowledge'),
        params.get('revision'),
      ])}
      versionId={topicVersionId}
      knowledgeId={params.get('knowledge')}
      revision={params.get('revision')}
    />
  );
}

/** @param {{versionId: string, knowledgeId: string|null, revision: string|null}} props */
function TopicDetail({ versionId, knowledgeId, revision }) {
  const path = `/topic-versions/${encodeURIComponent(versionId)}`;
  return (
    <section className="ck-knowledge-panel" data-screen-id="SC-11">
      <TopicKnowledge
        path={path}
        deckVersionId={versionId}
        knowledgeId={knowledgeId}
        revision={revision}
      />
    </section>
  );
}

/** @param {{path: string, deckVersionId: string, knowledgeId: string|null, revision: string|null}} props */
function TopicKnowledge({ path, deckVersionId, knowledgeId, revision }) {
  const { hash } = useLocation();
  const heading = useRef(/** @type {HTMLDivElement | null} */ (null));

  useEffect(() => {
    if (hash === '#topic-knowledge' && heading.current) {
      heading.current.focus({ preventScroll: true });
    }
  }, [hash]);
  const loadKnowledge = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => {
      /** @param {string|null} next @param {AbortSignal} abortSignal */
      const readPage = (next, abortSignal) =>
        /** @type {Promise<import('./library-api.js').Page<Knowledge>>} */ (
          readLibrary(
            libraryPath(`${path}/knowledge`, { cursor: next }),
            abortSignal,
          )
        );
      if (revision) {
        return {
          items: await collectLibraryItems(
            readPage,
            signal,
            (item) =>
              (!knowledgeId || item.id === knowledgeId) &&
              item.versionId === revision,
          ),
        };
      }
      return { items: await collectLibraryItems(readPage, signal) };
    },
    [path, knowledgeId, revision],
  );
  const loadSaved = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items: await collectLibraryItems(readSavedPage, signal),
    }),
    [],
  );
  const savedFilter = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const flightId = useRef(0);
  const [savingCount, setSavingCount] = useState(0);
  const trackSave = useCallback((/** @type {boolean} */ active) => {
    setSavingCount((count) => count + (active ? 1 : -1));
  }, []);
  const [flights, setFlights] = useState(
    /** @type {import('./KnowledgeSaveFlight.jsx').SaveFlight[]} */ ([]),
  );
  const finishFlight = useCallback((/** @type {number} */ id) => {
    setFlights((items) => items.filter((flight) => flight.id !== id));
  }, []);
  /** @param {HTMLButtonElement} source */
  function flyToSaved(source) {
    const target = savedFilter.current;
    if (!target) return;
    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    setFlights((items) => [
      ...items,
      {
        id: ++flightId.current,
        x: from.x + from.width / 2,
        y: from.y + from.height / 2,
        targetX: to.x + to.width / 2,
        targetY: to.y + to.height / 2,
      },
    ]);
  }
  const knowledge = useLibraryPage(
    loadKnowledge,
    true,
    revision ? '' : `topic:knowledge:${deckVersionId}`,
  );
  const saved = useLibraryPage(loadSaved, false, 'saved:all');
  const byKnowledge = new Map(
    saved.data?.map((item) => [item.knowledge.id, item]),
  );

  /** @param {string} id @param {SavedItem} [entry] */
  function updateSaved(id, entry) {
    saved.setData((items) => {
      const remaining = (items ?? []).filter(
        (item) => item.knowledge.id !== id,
      );
      return entry ? [...remaining, entry] : remaining;
    });
  }

  const [chosenType, setType] = useState(/** @type {string|null} */ (null));
  const type =
    chosenType ??
    (knowledge.data?.some((item) => item.type === 'vocabulary')
      ? 'vocabulary'
      : 'grammar');
  const [savedOnly, setSavedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const filtered = (knowledge.data ?? []).filter(
    (item) =>
      (revision || item.type === type) &&
      (!savedOnly || byKnowledge.has(item.id)),
  );
  const size = type === 'grammar' || revision ? 3 : 6;
  const total = Math.ceil(filtered.length / size);
  const current = Math.min(page, Math.max(0, total - 1));
  return (
    <>
      <div className="ck-knowledge-toolbar">
        <div
          className="ck-knowledge-tabs ck-motion-group"
          role="tablist"
          aria-label="Loại kiến thức"
        >
          <PillMotion />
          {[
            ['vocabulary', 'Từ vựng'],
            ['grammar', 'Ngữ pháp'],
          ].map(([value, label]) => (
            <button
              key={value}
              role="tab"
              id={'tab-' + value}
              aria-controls="topic-knowledge"
              aria-selected={type === value}
              onClick={() => {
                setType(value);
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <Button
          buttonRef={savedFilter}
          className="ck-knowledge-saved-filter"
          size="compact"
          aria-pressed={savedOnly}
          aria-controls="topic-knowledge"
          disabled={saved.pending || Boolean(saved.error) || savingCount > 0}
          onClick={() => {
            setSavedOnly((value) => !value);
            setPage(0);
          }}
          leadingIcon={
            <svg aria-hidden="true" width="18" height="21" viewBox="0 0 25 29">
              <path
                d="M5 2h15a2 2 0 0 1 2 2v22l-9.5-6L3 26V4a2 2 0 0 1 2-2Z"
                fill={savedOnly ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
          }
        >
          Đã lưu
        </Button>
      </div>
      <div
        id="topic-knowledge"
        ref={heading}
        tabIndex={-1}
        role="tabpanel"
        style={{
          gridTemplateRows: `repeat(${Math.max(1, Math.ceil(Math.min(size, filtered.length) / (type === 'grammar' || revision ? 1 : 2)))},auto)`,
        }}
        aria-labelledby={'tab-' + type}
        className={
          'ck-knowledge-page ' +
          (type === 'grammar' || revision ? 'ck-knowledge-page--grammar' : '')
        }
      >
        {revision && <h2>Kiến thức ở bản nguồn</h2>}
        {saved.error && !savedOnly ? (
          <div role="alert">
            Không tải được trạng thái đã lưu.{' '}
            <Button onClick={saved.reload}>Thử lại</Button>
          </div>
        ) : null}
        <LibraryStatus
          {...knowledge}
          pending={knowledge.pending || (savedOnly && saved.pending)}
          error={knowledge.error || (savedOnly && saved.error)}
          empty={!filtered.length}
          retry={
            knowledge.error || !savedOnly ? knowledge.reload : saved.reload
          }
          emptyText={
            savedOnly
              ? 'Chưa có kiến thức đã lưu ở tab này.'
              : revision
                ? 'Không tìm thấy mục kiến thức trong bản nguồn này.'
                : 'Chủ đề này chưa có mục kiến thức ở tab này.'
          }
        >
          {filtered.slice(current * size, (current + 1) * size).map((item) => (
            <TopicKnowledgeCard
              key={item.id}
              item={item}
              entry={byKnowledge.get(item.id)}
              deckVersionId={deckVersionId}
              ready={Boolean(saved.data && !saved.pending && !saved.error)}
              update={updateSaved}
              refresh={saved.reload}
              onSave={flyToSaved}
              trackSave={trackSave}
            />
          ))}
        </LibraryStatus>
      </div>
      {flights.map((flight) => (
        <KnowledgeSaveFlight
          key={flight.id}
          flight={flight}
          onFinish={finishFlight}
        />
      ))}
      {total > 1 && (
        <nav className="ck-knowledge-pagination" aria-label="Trang kiến thức">
          <button
            disabled={!current}
            aria-label="Trang trước"
            onClick={() => setPage(current - 1)}
          >
            <span className="ck-chevron-left">
              <StudyIcon name="chevron" />
            </span>
          </button>
          {Array.from({ length: total }, (_, i) => (
            <button
              key={i}
              className="ck-page-dot"
              aria-label={'Trang ' + (i + 1)}
              aria-current={i === current ? 'page' : undefined}
              onClick={() => setPage(i)}
            />
          ))}
          <button
            disabled={current === total - 1}
            aria-label="Trang tiếp theo"
            onClick={() => setPage(current + 1)}
          >
            <StudyIcon name="chevron" />
          </button>
        </nav>
      )}
    </>
  );
}

/** @param {{item: Knowledge, entry?: SavedItem, deckVersionId: string, ready: boolean, update: (id: string, entry?: SavedItem) => void, refresh: () => void, onSave: (source: HTMLButtonElement) => void, trackSave: (active: boolean) => void}} props */
function TopicKnowledgeCard({
  item,
  entry,
  deckVersionId,
  ready,
  update,
  refresh,
  onSave,
  trackSave,
}) {
  const { role } = useAuth();
  const { write, pending, error } = useLibraryWrite();
  const [addingToDeck, setAddingToDeck] = useState(false);
  const deckTrigger = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const deckPickerId = useId();
  const [optimisticSaved, setOptimisticSaved] = useState(
    /** @type {boolean|null} */ (null),
  );
  const isSaved = optimisticSaved ?? Boolean(entry);
  const [stretch, setStretch] = useState(false);
  return (
    <article
      className={`ck-knowledge-card${addingToDeck ? ' ck-knowledge-card--picker-open' : ''}`}
    >
      <div className="ck-knowledge-card__word">
        <h2 lang="ja">{item.expression}</h2>
        {item.reading && <p lang="ja">{item.reading}</p>}
      </div>
      <div className="ck-knowledge-card__details">
        <div>
          <span>Ý nghĩa</span>
          <p>{item.meaning}</p>
        </div>
        <div>
          <span>Ví dụ</span>
          <div>
            {item.examples.map((example, i) => (
              <div className="ck-knowledge-example" key={i}>
                <strong lang="ja">{example.japanese}</strong>
                <p>{example.vietnamese}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      {role === 'learner' && (
        <div className="ck-knowledge-card__deck">
          <Button
            buttonRef={deckTrigger}
            size="compact"
            variant="ghost"
            leadingIcon={<Icon name="plus" size={17} />}
            aria-expanded={addingToDeck}
            aria-controls={addingToDeck ? deckPickerId : undefined}
            onClick={() => setAddingToDeck((open) => !open)}
          >
            Thêm vào bộ
          </Button>
          {addingToDeck && (
            <AddKnowledgeToDeck
              id={deckPickerId}
              knowledge={item}
              triggerRef={deckTrigger}
              onClose={() => setAddingToDeck(false)}
            />
          )}
        </div>
      )}
      <div className="ck-knowledge-card__save">
        <Button
          variant="secondary"
          size="compact"
          disabled={!ready}
          aria-pressed={isSaved}
          aria-label={`${isSaved ? 'Bỏ lưu' : 'Lưu'} ${item.expression}`}
          onClick={(event) => {
            if (pending) return;
            setOptimisticSaved(!entry);
            trackSave(true);
            if (!entry) {
              setStretch(true);
              onSave(event.currentTarget);
            }
            void write(
              entry
                ? `remove:${entry.id}:${entry.version}`
                : `save:${item.versionId}`,
              async (options) => {
                try {
                  if (entry) {
                    await unsaveKnowledge(entry, options);
                    update(item.id);
                  } else {
                    update(
                      item.id,
                      await saveKnowledge(item, deckVersionId, options),
                    );
                  }
                } finally {
                  setOptimisticSaved(null);
                }
              },
              refresh,
            ).finally(() => trackSave(false));
          }}
        >
          <svg
            className={stretch ? 'ck-bookmark-pop' : undefined}
            onAnimationEnd={() => setStretch(false)}
            aria-hidden="true"
            width="25"
            height="29"
            viewBox="0 0 25 29"
          >
            <path
              d="M5 2h15a2 2 0 0 1 2 2v22l-9.5-6L3 26V4a2 2 0 0 1 2-2Z"
              fill={isSaved ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
        </Button>
      </div>
      {error && (
        <p className="ck-library-action-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
