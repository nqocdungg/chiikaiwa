import { Button } from '../../components/ui/controls.jsx';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { resolveTopicLandmark } from '../../../../shared/asset-library/registry.js';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { LevelBadge } from '../../components/ui/LevelBadge.jsx';
import { StudyIcon } from '../../components/ui/StudyIcon.jsx';
import { islandAnchors, islandTemplate } from './island-layout.js';
import { IslandWaterfront } from './IslandWaterfront.jsx';

/** @typedef {import('./library-api.js').Topic} Topic */
/** @typedef {{ key: string, slot: number, topic: Topic, phase: 'steady'|'enter'|'exit', quick: boolean, retarget?: boolean }} Landmark */

/** @param {number} slot */
function anchorStyle(slot) {
  const anchor = islandAnchors[slot];
  if (!anchor) return undefined;
  return /** @type {import('react').CSSProperties} */ ({
    '--anchor-x': anchor.x + '%',
    '--anchor-y': anchor.y + '%',
    '--anchor-narrow-x': anchor.narrowX + '%',
    '--anchor-narrow-y': anchor.narrowY + '%',
    '--anchor-depth': anchor.y,
    '--anchor-narrow-depth': anchor.narrowY,
  });
}

/** @param {Topic} topic @param {number} index */
function landmarkKey(topic, index) {
  return JSON.stringify([index, topic.id, topic.versionId]);
}

/** @param {{topics: Topic[], selectedId?: string, visitedId?: string, page: number, total: number, filterScope: string, motion: boolean, canvasRef: import('react').RefObject<HTMLDivElement|null>, onSelect: (id: string) => void, onPage: (page: number) => void, children: import('react').ReactNode}} props */
export function IslandScene({
  topics,
  selectedId,
  visitedId,
  page,
  total,
  filterScope,
  motion,
  canvasRef,
  onSelect,
  onPage,
  children,
}) {
  return (
    <div className="ck-topic-map">
      <div className="ck-topic-map__canvas" ref={canvasRef}>
        <AssetImage
          className="ck-topic-map__terrain"
          assetId={islandTemplate.terrainId}
        />
        <svg
          className="ck-topic-map__paths"
          viewBox="0 0 900 500"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={islandTemplate.paths} />
        </svg>
        <IslandWaterfront
          page={total ? page : null}
          scope={filterScope}
          artwork={islandTemplate.waterfront}
        />
        <IslandLandmarks
          topics={topics}
          selectedId={selectedId}
          visitedId={visitedId}
          page={page}
          motion={motion}
          onSelect={onSelect}
        />
        {children}
        <div className="ck-topic-portal" aria-hidden="true" />
      </div>
      {total > 0 && (
        <IslandPagination page={page} total={total} onChange={onPage} />
      )}
    </div>
  );
}

/** @param {{topics: Topic[], selectedId?: string, visitedId?: string, page: number, motion: boolean, onSelect: (id: string) => void}} props */
function IslandLandmarks({
  topics,
  selectedId,
  visitedId,
  page,
  motion,
  onSelect,
}) {
  const [scene, setScene] = useState(
    /** @type {{topics: Topic[], page: number, motion: boolean, landmarks: Landmark[]}} */ ({
      topics,
      page,
      motion,
      landmarks: topics.map((topic, slot) => ({
        key: landmarkKey(topic, slot),
        topic,
        slot,
        phase: 'steady',
        quick: true,
      })),
    }),
  );

  if (
    scene.topics !== topics ||
    scene.page !== page ||
    scene.motion !== motion
  ) {
    const current = new Map(scene.landmarks.map((item) => [item.key, item]));
    const quick = scene.page === page || !topics.length || !scene.topics.length;
    /** @type {Landmark[]} */
    const live = topics.map((topic, slot) => {
      const key = landmarkKey(topic, slot);
      const existing = current.get(key);
      current.delete(key);
      if (existing && existing.phase !== 'exit' && scene.motion === motion) {
        return existing.topic === topic ? existing : { ...existing, topic };
      }
      return {
        key,
        topic,
        slot,
        phase: motion && scene.motion ? 'enter' : 'steady',
        quick,
        retarget: existing?.phase === 'exit',
      };
    });
    const outgoing = motion
      ? Array.from(current.values(), (item) =>
          item.phase === 'exit'
            ? item
            : { ...item, phase: /** @type {const} */ ('exit'), quick },
        )
      : [];
    setScene({ topics, page, motion, landmarks: [...live, ...outgoing] });
  }

  const remove = useCallback(
    /** @param {Landmark} item */ (item) => {
      setScene((current) => ({
        ...current,
        landmarks: current.landmarks.filter((entry) => entry !== item),
      }));
    },
    [],
  );

  return (
    <ul
      className="ck-topic-map__spots"
      aria-label="Bộ chủ đề trên đảo"
      aria-hidden={!topics.length || undefined}
    >
      {scene.landmarks.map((item) => (
        <IslandLandmark
          key={item.key}
          item={item}
          active={item.topic.id === selectedId}
          visited={item.topic.id === visitedId}
          onSelect={onSelect}
          onExit={remove}
        />
      ))}
    </ul>
  );
}

/** @param {{item: Landmark, active: boolean, visited: boolean, onSelect: (id: string) => void, onExit: (item: Landmark) => void}} props */
function IslandLandmark({ item, active, visited, onSelect, onExit }) {
  const { topic, slot, phase, quick, retarget } = item;
  const leaving = phase === 'exit';
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const animation = useRef(/** @type {Animation|null} */ (null));
  const asset = resolveTopicLandmark(topic);
  const anchor = asset.anchor ?? { x: 0.5, y: 1 };
  const [greeting, setGreeting] = useState(0);
  const greetingOpen = active && visited && !leaving;

  useLayoutEffect(() => () => animation.current?.cancel(), []);

  useLayoutEffect(() => {
    const element = button.current;
    if (!element) return;
    const { opacity, transform } = getComputedStyle(element);
    const resume = retarget && animation.current?.playState === 'running';
    animation.current?.cancel();
    animation.current = null;

    if (phase === 'enter') {
      animation.current = element.animate(
        [
          resume
            ? { opacity, transform }
            : { opacity: 0, transform: 'translateY(9px) scale(.74)' },
          {
            opacity: 1,
            transform: 'translateY(-2px) scale(1.025)',
            offset: 0.8,
          },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        {
          duration: resume || quick ? 240 : 330,
          delay: resume ? 0 : quick ? 45 + slot * 12 : 110 + slot * 24,
          easing: 'cubic-bezier(.22, 1, .36, 1)',
          fill: 'backwards',
        },
      );
    }

    if (phase === 'exit') {
      const exit = element.animate(
        [
          { opacity, transform },
          { opacity: 0, transform: 'translateY(5px) scale(.8)' },
        ],
        {
          duration: quick ? 105 : 145,
          delay: slot * (quick ? 4 : 10),
          easing: 'ease-in',
          fill: 'both',
        },
      );
      animation.current = exit;
      void exit.finished.then(
        () => onExit(item),
        () => {},
      );
    }
  }, [item, onExit, phase, quick, retarget, slot]);

  return (
    <li
      className="ck-island-landmark"
      style={anchorStyle(slot)}
      data-phase={phase}
      aria-hidden={leaving || undefined}
      inert={leaving}
    >
      <Button
        buttonRef={button}
        variant="secondary"
        size="compact"
        type="button"
        className="ck-topic-spot ck-home-action"
        disabled={leaving}
        aria-label={topic.title + ', ' + topic.level}
        aria-pressed={active && !leaving}
        onClick={() => {
          setGreeting((count) => count + 1);
          onSelect(topic.id);
        }}
        onFocus={() => {
          if (phase === 'enter' && button.current?.matches(':focus-visible')) {
            animation.current?.finish();
          }
        }}
      >
        <span className="ck-topic-spot__picture" aria-hidden="true">
          <AssetImage
            className="ck-topic-spot__building"
            assetId={asset.id}
            style={
              /** @type {import('react').CSSProperties} */ ({
                '--asset-anchor-x': anchor.x * 100 + '%',
                '--asset-anchor-y': anchor.y * 100 + '%',
              })
            }
          />
        </span>
        <span className="ck-topic-spot__sign">
          <span className="ck-topic-spot__title" title={topic.title}>
            {topic.title}
          </span>
          <LevelBadge className="ck-topic-spot__level" level={topic.level} />
        </span>
      </Button>
      <span
        key={greeting}
        className="ck-topic-greeting"
        data-open={greetingOpen}
        aria-hidden="true"
      >
        <span className="ck-topic-greeting__bloom" />
        <span className="ck-topic-greeting__window">
          <span className="ck-topic-greeting__figure">
            <AssetImage
              assetId={islandTemplate.visitorId}
              className="ck-topic-greeting__body"
            />
            <AssetImage
              assetId={islandTemplate.visitorId}
              className="ck-topic-greeting__hand"
            />
          </span>
        </span>
      </span>
    </li>
  );
}

/** @param {{page: number, total: number, onChange: (page: number) => void}} props */
function IslandPagination({ page, total, onChange }) {
  const first = Math.max(1, Math.min(page - 1, total - 2));
  const pages = Array.from(
    { length: Math.min(total, 3) },
    (_, index) => first + index,
  );

  return (
    <nav className="ck-island-pages" aria-label="Phân trang đảo">
      <button
        type="button"
        aria-label="Trang đảo trước"
        onClick={() => onChange(page - 1)}
        disabled={page === 1}
      >
        <StudyIcon name="chevron" size={20} />
      </button>
      <div className="ck-island-pages__summary">
        <span className="ck-island-pages__announcement" role="status">
          Đảo {page}
        </span>
        {total > 1 && (
          <div className="ck-island-pages__dots">
            {pages.map((number) => (
              <button
                key={number}
                type="button"
                aria-label={'Trang đảo ' + number}
                aria-current={number === page ? 'page' : undefined}
                onClick={() => number !== page && onChange(number)}
              />
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label="Trang đảo tiếp theo"
        onClick={() => onChange(page + 1)}
        disabled={page === total}
      >
        <StudyIcon name="chevron" size={20} />
      </button>
    </nav>
  );
}
