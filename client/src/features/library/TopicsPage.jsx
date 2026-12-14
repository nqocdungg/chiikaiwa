import { Dialog } from '../../components/ui/Dialog.jsx';
import { useCompactDialog } from '../../components/ui/use-compact-dialog.js';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { resolveTopicLandmark } from '../../../../shared/asset-library/registry.js';
import { StudyIcon } from '../../components/ui/StudyIcon.jsx';
import { LevelBadge } from '../../components/ui/LevelBadge.jsx';
import { useAuth } from '../auth/use-auth.js';
import {
  collectLibraryItems,
  libraryPath,
  matchesLibraryText,
  readLibrary,
} from './library-api.js';
import { useLibraryPage } from './library-hooks.js';
import { IslandScene } from './IslandScene.jsx';
import { topicsPerIsland } from './island-layout.js';
import { useIslandMotion } from './island-motion.js';
import { LibraryStatus } from './LibraryParts.jsx';
import { TopicCatalogControls } from './TopicCatalogControls.jsx';
import { TopicActions, TopicArtwork } from './TopicPresentation.jsx';
import '../../components/ui/study-studio.css';
import './topic-island.css';

/** @typedef {import('./library-api.js').Topic} Topic */
const levels = ['N5', 'N4', 'N3', 'N2', 'N1'];

/** @param {string} level */
function levelOrder(level) {
  const index = levels.indexOf(level);
  return index === -1 ? levels.length : index;
}

export function TopicsPage() {
  const { kind, guest } = useAuth();
  const isTrial = kind === 'guest';

  return (
    <TopicCatalog
      key={JSON.stringify([isTrial, guest?.sessionId])}
      isTrial={isTrial}
      sessionId={guest?.sessionId}
    />
  );
}

/** @param {{isTrial: boolean, sessionId?: string}} props */
function TopicCatalog({ isTrial, sessionId }) {
  const [params, setParams] = useSearchParams();
  const requestedLevel = params.get('level') ?? '';
  const level =
    !isTrial && levels.includes(requestedLevel) ? requestedLevel : '';
  const query = isTrial ? '' : (params.get('q')?.trim() ?? '');
  const [visitedId, setVisitedId] = useState(
    /** @type {string|undefined} */ (undefined),
  );
  const motion = useIslandMotion();
  const canvas = useRef(/** @type {HTMLDivElement|null} */ (null));

  const load = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => {
      if (isTrial) {
        if (!sessionId) return { items: [] };
        const session = /** @type {{deckVersionId?: string}} */ (
          await readLibrary(
            '/sessions/' + encodeURIComponent(sessionId),
            signal,
          )
        );
        if (!session.deckVersionId) return { items: [] };
        const topic = /** @type {import('./library-api.js').TopicDetail} */ (
          await readLibrary(
            '/topic-versions/' + encodeURIComponent(session.deckVersionId),
            signal,
          )
        );
        return {
          items: [{ ...topic, versionId: topic.id, id: topic.contentId }],
        };
      }

      const items = await collectLibraryItems(
        (cursor, requestSignal) =>
          /** @type {Promise<import('./library-api.js').Page<Topic>>} */ (
            readLibrary(
              libraryPath('/topics', { level, cursor }),
              requestSignal,
            )
          ),
        signal,
      );
      if (!level)
        items.sort((a, b) => levelOrder(a.level) - levelOrder(b.level));
      return { items };
    },
    [isTrial, level, sessionId],
  );

  const catalog = useLibraryPage(load, true, isTrial ? '' : `topics:${level}`);
  const matches = useMemo(
    () =>
      query
        ? (catalog.data?.filter(({ title, description }) =>
            matchesLibraryText({ filter: query, values: [title, description] }),
          ) ?? [])
        : (catalog.data ?? []),
    [catalog.data, query],
  );
  const total = Math.ceil(matches.length / topicsPerIsland);
  const rawPage = params.get('page') ?? '';
  const page =
    !isTrial && /^\d+$/u.test(rawPage)
      ? Math.max(1, Math.min(Number(rawPage), total))
      : 1;
  const start = (page - 1) * topicsPerIsland;
  const topics = useMemo(
    () => matches.slice(start, start + topicsPerIsland),
    [matches, start],
  );
  const sheet = useCompactDialog('(width < 62rem)');
  const selected =
    topics.find(({ id }) => id === params.get('topic')) ?? topics[0];

  /** @param {string} nextLevel @param {string} nextQuery */
  function changeFilters(nextLevel, nextQuery) {
    const keepSelection =
      selected &&
      (!nextLevel || selected.level === nextLevel) &&
      (!nextQuery ||
        matchesLibraryText({
          filter: nextQuery,
          values: [selected.title, selected.description],
        }));
    setVisitedId(undefined);
    setParams(
      libraryPath('', {
        level: nextLevel,
        q: nextQuery,
        topic: keepSelection ? selected.id : null,
      }).slice(1),
    );
  }

  /** @param {number} next */
  function changePage(next) {
    setVisitedId(undefined);
    setParams((previous) => {
      const values = new URLSearchParams(previous);
      if (next > 1) values.set('page', String(next));
      else values.delete('page');
      values.delete('topic');
      return values;
    });
  }

  /** @param {string} id */
  function selectTopic(id) {
    if (sheet.compact) sheet.setOpen(true);
    setVisitedId(id);
    if (id === selected?.id) return;
    setParams(
      (previous) => {
        const values = new URLSearchParams(previous);
        values.set('topic', id);
        return values;
      },
      { replace: true },
    );
  }

  return (
    <section className="ck-topic-island" data-screen-id="SC-11">
      <header className="ck-topic-island__header">
        <div className="ck-topic-island__intro">
          <h1>Khám phá đảo Chiikaiwa!</h1>
          <p>
            {isTrial
              ? 'Bộ hội thoại của lượt thử'
              : 'Hôm nay chúng mình sẽ ghé thăm đâu nhỉ?'}
          </p>
        </div>
        {!isTrial && (
          <TopicCatalogControls
            level={level}
            query={query}
            onChange={changeFilters}
          />
        )}
      </header>
      <IslandScene
        topics={topics}
        selectedId={selected?.id}
        visitedId={visitedId}
        page={page}
        total={isTrial ? 0 : total}
        filterScope={JSON.stringify([level, query])}
        motion={motion}
        canvasRef={canvas}
        onSelect={selectTopic}
        onPage={changePage}
      >
        <LibraryStatus
          {...catalog}
          empty={!selected}
          retry={catalog.reload}
          emptyText={
            query
              ? 'Không tìm thấy bộ chủ đề phù hợp.'
              : isTrial
                ? 'Lượt thử chưa có bộ chủ đề.'
                : 'Chưa có bộ chủ đề ở trình độ này.'
          }
        />
      </IslandScene>
      {sheet.compact ? (
        <Dialog
          open={sheet.open && Boolean(selected)}
          onClose={() => sheet.setOpen(false)}
          className="ck-topic-sheet"
          title="Bộ chủ đề"
          closeLabel="Đóng giới thiệu chủ đề"
        >
          <TopicPreview
            topic={selected}
            topicSearch={params.toString()}
            canvas={canvas}
            motion={false}
          />
        </Dialog>
      ) : (
        <TopicPreview
          topic={selected}
          topicSearch={params.toString()}
          canvas={canvas}
          motion={motion}
        />
      )}
    </section>
  );
}

/** @param {{topic?: Topic, topicSearch: string, canvas: import('react').RefObject<HTMLDivElement|null>, motion: boolean}} props */
function TopicPreview({ topic, topicSearch, canvas, motion }) {
  const navigate = useNavigate();
  const visual = useRef(/** @type {HTMLDivElement|null} */ (null));
  const entrance = useRef(/** @type {Animation[]} */ ([]));
  const detailPath = topic
    ? '/topics/' + encodeURIComponent(topic.versionId)
    : '';
  const state = { topicSearch };

  useLayoutEffect(
    () => () => {
      entrance.current.forEach((animation) => animation.cancel());
      entrance.current = [];
    },
    [detailPath, topicSearch],
  );

  useLayoutEffect(() => {
    if (!motion) entrance.current[0]?.finish();
  }, [motion]);

  /** @param {import('react').MouseEvent<HTMLAnchorElement>} event */
  function startStudy(event) {
    if (
      !motion ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;

    const landmark = canvas.current?.querySelector(
      '.ck-topic-spot[aria-pressed="true"] .ck-topic-spot__picture',
    );
    const position = landmark?.getBoundingClientRect();
    const useMap =
      position &&
      position.top >= 0 &&
      position.bottom <= window.innerHeight &&
      position.width > 0;
    const frame = useMap ? canvas.current : visual.current;
    const artwork = useMap ? landmark : visual.current?.firstElementChild;
    const portal = frame?.querySelector('.ck-topic-portal');
    if (!frame || !artwork || !portal) return;
    const bounds = frame.getBoundingClientRect();
    const centerY = bounds.top + bounds.height / 2;
    if (!useMap && (centerY < 0 || centerY > window.innerHeight)) return;
    event.preventDefault();
    if (entrance.current.length) return;

    const origin = useMap
      ? {
          x: position.left + position.width / 2 - bounds.left,
          y: position.top + position.height * 0.77 - bounds.top,
        }
      : { x: bounds.width / 2, y: bounds.height / 2 };
    const radius = Math.hypot(
      Math.max(origin.x, bounds.width - origin.x),
      Math.max(origin.y, bounds.height - origin.y),
    );
    const center = origin.x + 'px ' + origin.y + 'px';
    const options = {
      duration: 500,
      easing: 'cubic-bezier(.4, 0, .25, 1)',
      fill: /** @type {const} */ ('forwards'),
    };
    const reveal = portal.animate(
      [
        { clipPath: 'circle(0px at ' + center + ')', opacity: 0 },
        {
          clipPath: 'circle(27px at ' + center + ')',
          opacity: 0.68,
          offset: 0.28,
        },
        { clipPath: 'circle(' + radius + 'px at ' + center + ')', opacity: 1 },
      ],
      options,
    );
    entrance.current = [
      reveal,
      artwork.animate([{ scale: '1' }, { scale: '1.16' }], options),
    ];
    void reveal.finished.then(
      () => navigate(detailPath, { state }),
      () => {},
    );
  }

  const landmark = topic ? resolveTopicLandmark(topic) : null;

  return (
    <aside
      className="ck-topic-preview"
      aria-label="Bộ chủ đề đã chọn"
      hidden={!topic}
    >
      <span className="ck-topic-preview__announcement" role="status">
        {topic?.title}
      </span>
      {topic && landmark && (
        <>
          <div key={topic.versionId} className="ck-topic-preview__content">
            <div className="ck-topic-preview__visual" ref={visual}>
              <TopicArtwork landmark={landmark} />
              <div className="ck-topic-portal" aria-hidden="true" />
            </div>
            <div className="ck-topic-preview__intro">
              <div className="ck-topic-preview__heading">
                <h2>{topic.title}</h2>
                {'\u00a0'}
                <LevelBadge
                  className="ck-topic-preview__level"
                  level={topic.level}
                />
              </div>
              {topic.description && <p>{topic.description}</p>}
            </div>
          </div>
          <TopicActions detailPath={detailPath} state={state} />
          <div className="ck-topic-start">
            <Link
              className="ck-button ck-button--primary ck-button--hero ck-home-action ck-home-action--main"
              to={detailPath}
              state={state}
              onClick={startStudy}
            >
              <span className="ck-button__content">
                <StudyIcon name="chat" size={26} />
                Bắt đầu học
                <StudyIcon name="chevron" size={20} />
              </span>
            </Link>
          </div>
        </>
      )}
    </aside>
  );
}
