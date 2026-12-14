import { useState, useCallback } from 'react';
import { NavLink, useLocation } from 'react-router';
import visibleBounds from '../../../../shared/asset-library/landmark-visible-bounds.json' with { type: 'json' };
import { resolveTopicLandmark } from '../../../../shared/asset-library/registry.js';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { LevelBadge } from '../../components/ui/LevelBadge.jsx';
import { PillMotion } from '../../components/ui/PillMotion.jsx';
import { useLibraryPage } from './library-hooks.js';
import { readLibrary } from './library-api.js';
import { StudyFrame } from './StudyFrame.jsx';

import { TopicStudyContext, TopicQuizMemory } from './topic-study-context.js';

/** @param {{versionId: string, children: import('react').ReactNode}} props */
export function TopicStudyShell({ versionId, children }) {
  const { state, pathname } = useLocation();
  const fixed = /\/(flashcard|quiz)$/.test(pathname);
  const [quiz] = useState(() => new TopicQuizMemory());
  const [flashcards, rememberCards] = useState(
    /** @type {import('./topic-study-context.js').FlashcardSnapshot|undefined} */ (
      undefined
    ),
  );
  const [quizLocked, setQuizLocked] = useState(false);
  const load = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items: [
        await readLibrary(
          '/topic-versions/' + encodeURIComponent(versionId),
          signal,
        ),
      ],
    }),
    [versionId],
  );
  const page = useLibraryPage(load, true, `topic:info:${versionId}`);
  const topic =
    /** @type {import('./library-api.js').TopicDetail|undefined} */ (
      page.data?.[0]
    );
  const landmark = topic ? resolveTopicLandmark(topic) : null;
  const bounds = landmark
    ? /** @type {Record<string,{x:number,y:number,width:number,height:number}>} */ (
        visibleBounds
      )[landmark.id]
    : undefined;
  const root = '/topics/' + encodeURIComponent(versionId);
  return (
    <StudyFrame
      backTo={{
        pathname: '/topics',
        search:
          typeof state?.topicSearch === 'string' && state.topicSearch
            ? '?' + state.topicSearch
            : '',
      }}
      backState={state}
      backLabel="Kho chủ đề"
      title={topic?.title ?? 'Bộ chủ đề'}
      fixed={fixed}
      quizLocked={quizLocked}
      icon={
        <span
          className="ck-level-badge ck-classroom__landmark"
          data-level={topic?.level}
        >
          {landmark && (
            <AssetImage
              assetId={landmark.id}
              className="ck-classroom__landmark-direct"
              style={
                bounds
                  ? {
                      transform: `translate(${(0.5 - bounds.x) * 100}%, ${(0.5 - bounds.y) * 100}%) scale(${0.8 / Math.max(bounds.width, bounds.height)})`,
                    }
                  : undefined
              }
            />
          )}
        </span>
      }
      level={topic && <LevelBadge level={topic.level} />}
      actions={
        <nav
          className="ck-classroom__tabs ck-motion-group"
          aria-label="Học theo chủ đề"
        >
          <PillMotion />
          {[
            ['knowledge', 'Kiến thức', ''],
            ['flashcard', 'Flashcard', '/flashcard'],
            ['quiz', 'Quiz', '/quiz'],
          ].map(([id, label, suffix]) => (
            <NavLink end key={id} to={root + suffix} state={state}>
              <AssetImage assetId={'sticker_study_' + id} data-pill-icon="" />
              {label}
            </NavLink>
          ))}
        </nav>
      }
    >
      <TopicStudyContext.Provider
        value={{ topic, quiz, setQuizLocked, flashcards, rememberCards }}
      >
        {Boolean(page.error) && (
          <div role="alert" className="ck-classroom-error">
            Không tải được thông tin bộ chủ đề.{' '}
            <button onClick={page.reload}>Thử lại thông tin chủ đề</button>
          </div>
        )}
        {page.pending && !topic && (
          <span role="status" className="sr-only">
            Đang tải thông tin bộ chủ đề…
          </span>
        )}
        {children}
      </TopicStudyContext.Provider>
    </StudyFrame>
  );
}
