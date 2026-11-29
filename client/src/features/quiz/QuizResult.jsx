import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { Badge } from '../../components/ui/surfaces.jsx';
import { libraryPath } from '../library/library-api.js';
import { QuizLayout } from './QuizLayout.jsx';
import { QuizText } from './QuizText.jsx';
import { useQuizKnowledge } from './use-quiz-knowledge.js';
import {
  clearQuizLeaveMarker,
  hasActiveQuizMarker,
  hasPendingQuizMarkerClear,
} from './use-quiz-leave-guard.js';

/** @typedef {import('./quiz-api.js').QuizResult} QuizResult */

/**
 * @param {{
 *   result: QuizResult,
 *   autoFocusScore?: boolean,
 *   notice?: string,
 * }} props
 */
export function QuizResultView({
  result,
  autoFocusScore = false,
  notice = '',
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const scoreHeadingRef = useRef(
    /** @type {HTMLHeadingElement | null} */ (null),
  );
  const isMountedRef = useRef(true);
  const navigatingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (autoFocusScore) {
      scoreHeadingRef.current?.focus();
    }
  }, [autoFocusScore]);

  // Gộp danh sách các knowledgeVersionIds để tải danh mục học liệu và trạng thái lưu một lần
  const allKnowledgeVersionIds = Array.from(
    new Set(result.results.flatMap((item) => item.knowledgeVersionIds ?? [])),
  );

  const { knowledgeMap, savedIds, loading, error, reload } = useQuizKnowledge(
    result.deckVersionId,
    allKnowledgeVersionIds.length > 0,
  );

  const navigateSafely = async (/** @type {string} */ targetPath) => {
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    try {
      const routeKey = location.pathname;
      if (hasActiveQuizMarker(routeKey) || hasPendingQuizMarkerClear()) {
        await clearQuizLeaveMarker(routeKey);
      }
      if (isMountedRef.current) {
        navigate(targetPath);
      }
    } finally {
      navigatingRef.current = false;
    }
  };

  const handleRetryQuiz = () => {
    void navigateSafely(
      libraryPath('/quiz', {
        deckVersionId: result.deckVersionId,
        sourceSessionId: result.sourceSessionId,
      }),
    );
  };

  return (
    <QuizLayout
      deckVersionId={result.deckVersionId}
      sourceSessionId={result.sourceSessionId}
      hasDraft={false}
      clearStaleMarker
    >
      <div className="ck-quiz-result">
        <section className="ck-quiz-result-hero">
          <h2
            ref={scoreHeadingRef}
            className="ck-quiz-result-score"
            tabIndex={-1}
          >
            Đúng {result.score}/{result.total} câu
          </h2>
          <p className="ck-quiz-result-disclaimer">
            Kết quả quiz không phải chứng nhận trình độ.
          </p>
        </section>

        {notice ? (
          <div className="ck-quiz-banner ck-quiz-banner--info" role="status">
            <span>{notice}</span>
          </div>
        ) : null}

        {allKnowledgeVersionIds.length > 0 && loading ? (
          <div className="ck-quiz-banner" role="status" aria-live="polite">
            <span>Đang tải học liệu liên quan…</span>
          </div>
        ) : null}

        {allKnowledgeVersionIds.length > 0 && !loading && error ? (
          <div className="ck-quiz-banner ck-quiz-banner--error" role="alert">
            <span>{error}</span>
            <Button variant="secondary" size="compact" onClick={reload}>
              Thử lại
            </Button>
          </div>
        ) : null}

        <section
          className="ck-quiz-result-items"
          aria-label="Chi tiết kết quả từng câu"
        >
          <h3 className="ck-sr-only">Chi tiết từng câu hỏi</h3>
          {result.questions.map((question, idx) => {
            const itemResult = result.results.find(
              (r) => r.questionVersionId === question.questionVersionId,
            );
            const userAnswer = result.answers.find(
              (a) => a.questionVersionId === question.questionVersionId,
            );
            const isCorrect = Boolean(itemResult?.isCorrect);

            // User answer text
            let userText = 'Bạn chưa trả lời';
            if (question.type === 'multipleChoice') {
              if (userAnswer?.optionId) {
                const opt = question.options?.find(
                  (o) => o.id === userAnswer.optionId,
                );
                userText = opt?.text ?? userAnswer.optionId;
              }
            } else if (userAnswer?.text?.trim()) {
              userText = userAnswer.text.trim();
            }

            // Correct answer text
            let correctText = '';
            if (question.type === 'multipleChoice') {
              const opt = question.options?.find(
                (o) => o.id === itemResult?.correctOptionId,
              );
              correctText = opt?.text ?? itemResult?.correctOptionId ?? '';
            } else if (itemResult?.acceptedAnswers?.length) {
              correctText = itemResult.acceptedAnswers.join(', ');
            }

            const questionKnowledgeIds = Array.from(
              new Set(itemResult?.knowledgeVersionIds ?? []),
            );
            const resolvedQuestionKnowledge = questionKnowledgeIds
              .map((kVerId) => knowledgeMap.get(kVerId))
              .filter(
                /** @returns {k is import('../library/library-api.js').Knowledge} */ (
                  k,
                ) => Boolean(k),
              );

            return (
              <article
                key={question.questionVersionId}
                className={`ck-quiz-result-item ${isCorrect ? 'is-correct' : 'is-incorrect'}`}
              >
                <div className="ck-quiz-result-item-header">
                  <span className="ck-quiz-question-type">Câu {idx + 1}</span>
                  <span
                    className={`ck-quiz-result-badge ${isCorrect ? 'ck-quiz-result-badge--correct' : 'ck-quiz-result-badge--incorrect'}`}
                  >
                    {isCorrect ? 'Đúng (+1 điểm)' : 'Sai (0 điểm)'}
                  </span>
                </div>

                <h4 className="ck-quiz-prompt">
                  <QuizText text={question.prompt} />
                </h4>

                <div className="ck-quiz-result-answers">
                  <p>
                    <strong>Bạn chọn: </strong>
                    <span
                      className={
                        isCorrect
                          ? 'ck-quiz-answer--correct'
                          : 'ck-quiz-answer--incorrect'
                      }
                    >
                      <QuizText text={userText} />
                    </span>
                  </p>
                  {!isCorrect && correctText && (
                    <p>
                      <strong>Đáp án đúng: </strong>
                      <span className="ck-quiz-answer--correct">
                        <QuizText text={correctText} />
                      </span>
                    </p>
                  )}
                </div>

                {itemResult?.explanation && (
                  <div className="ck-quiz-result-explanation">
                    <strong>Giải thích: </strong>
                    <span>
                      <QuizText text={itemResult.explanation} />
                    </span>
                  </div>
                )}

                {questionKnowledgeIds.length > 0 && !loading && !error ? (
                  <div
                    className="ck-quiz-item-knowledge"
                    role="group"
                    aria-label={`Học liệu liên quan câu ${idx + 1}`}
                  >
                    <h5 className="ck-quiz-item-knowledge-title">
                      Học liệu liên quan
                    </h5>
                    {resolvedQuestionKnowledge.length === 0 ? (
                      <p className="ck-quiz-knowledge-empty">
                        Không có thông tin học liệu tương ứng để hiển thị.
                      </p>
                    ) : (
                      <div className="ck-quiz-knowledge-list">
                        {resolvedQuestionKnowledge.map((k) => {
                          const isSaved = savedIds.has(k.id);

                          return (
                            <div
                              key={`${question.questionVersionId}-${k.versionId}`}
                              className="ck-quiz-knowledge-item"
                            >
                              <div className="ck-quiz-knowledge-info">
                                <strong lang="ja">{k.expression}</strong>
                                {k.reading && (
                                  <span lang="ja"> ({k.reading})</span>
                                )}
                                <p>{k.meaning}</p>
                              </div>

                              <div className="ck-quiz-knowledge-actions">
                                <Badge tone={isSaved ? 'success' : 'neutral'}>
                                  {isSaved ? 'Đã lưu' : 'Chưa lưu'}
                                </Badge>
                                <Link
                                  to={libraryPath(
                                    `/topics/${encodeURIComponent(result.deckVersionId)}`,
                                    { knowledge: k.id, revision: k.versionId },
                                  )}
                                  className="ck-button ck-button--secondary ck-button--compact"
                                >
                                  Mở học liệu
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>

        <footer className="ck-quiz-result-actions">
          <Button variant="primary" onClick={handleRetryQuiz}>
            Làm lại bài quiz
          </Button>
          {allKnowledgeVersionIds.length > 0 ? (
            <Link
              to={libraryPath('/study', {
                scope: 'topic',
                topicVersionId: result.deckVersionId,
                mode: 'all',
              })}
              className="ck-button ck-button--secondary"
            >
              Ôn flashcard chủ đề
            </Link>
          ) : null}
          <Button
            variant="secondary"
            onClick={() =>
              void navigateSafely(
                `/topics/${encodeURIComponent(result.deckVersionId)}`,
              )
            }
          >
            Về trang chủ đề
          </Button>
          {result.sourceSessionId ? (
            <Button
              variant="secondary"
              onClick={() =>
                void navigateSafely(
                  `/sessions/${encodeURIComponent(result.sourceSessionId ?? '')}/summary`,
                )
              }
            >
              Về tổng kết phiên
            </Button>
          ) : null}
        </footer>
      </div>
    </QuizLayout>
  );
}
