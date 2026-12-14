import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { ApiError } from '../../services/errors.js';
import { LibraryStatus } from './LibraryParts.jsx';
import { StudyIcon } from '../../components/ui/StudyIcon.jsx';
import {
  useTopicStudy,
  useTopicQuizMemory,
  useTopicQuizLock,
} from './topic-study-context.js';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { libraryPath, readLibrary } from './library-api.js';
import { useLibraryPage, useLibraryWrite } from './library-hooks.js';
import { postTopicStudy } from './topic-study-api.js';
import './topic-study.css';
import {
  createQuiz,
  takeCreateKey,
  releaseCreateKey,
  isQuizRetryableError,
  formatQuizError,
} from '../quiz/quiz-api.js';
import { useQuizLifecycle } from '../quiz/use-quiz-lifecycle.js';

/** @typedef {import('./topic-study-api.js').Quiz} Quiz */
/** @typedef {import('./topic-study-api.js').QuizAnswer} QuizAnswer */
/** @typedef {import('./topic-study-api.js').QuizResult} QuizResult */
/** @typedef {{expectedVersion: number, answers: QuizAnswer[]}} Submission */

export function TopicQuizPage() {
  const { topicVersionId = '' } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const memory = useTopicQuizMemory();
  const attemptId = params.get('attempt') ?? memory.attemptId;
  const createdRef = useRef(/** @type {Quiz|null} */ (null));
  const detailPath = '/topics/' + encodeURIComponent(topicVersionId);

  return (
    <section className="ck-topic-study" data-screen-id="SC-15">
      {attemptId ? (
        <LoadQuiz
          key={attemptId}
          createdRef={createdRef}
          attemptId={attemptId}
          deckVersionId={topicVersionId}
          detailPath={detailPath}
          onRestart={(sourceSessionId) => {
            memory.reset();
            if (sourceSessionId) {
              navigate(
                libraryPath('/quiz', {
                  deckVersionId: topicVersionId,
                  sourceSessionId,
                }),
                { replace: true },
              );
              return;
            }
            setParams({}, { replace: true, state });
          }}
        />
      ) : (
        <QuizStart
          key={topicVersionId}
          deckVersionId={topicVersionId}
          onStart={(quiz) => {
            createdRef.current = quiz;
            memory.start(quiz.id);
            setParams({ attempt: quiz.id }, { replace: true, state });
          }}
        />
      )}
    </section>
  );
}

/** @param {{deckVersionId: string, onStart: (quiz: Quiz) => void}} props */
function QuizStart({ deckVersionId, onStart }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);
  const request = useRef(/** @type {AbortController|null} */ (null));
  const callback = useRef(onStart);
  useEffect(() => {
    callback.current = onStart;
  }, [onStart]);
  const handleLifecycle = useQuizLifecycle();
  const begin = useCallback(() => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError('');
    void createQuiz(
      { deckVersionId },
      {
        idempotencyKey: takeCreateKey(deckVersionId),
        signal: controller.signal,
      },
    )
      .then((quiz) => {
        if (controller.signal.aborted) return;
        releaseCreateKey(deckVersionId);
        callback.current(quiz);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (handleLifecycle(error)) return;
        if (!isQuizRetryableError(error)) releaseCreateKey(deckVersionId);
        setError(
          formatQuizError(error, 'Không tạo được lượt Quiz. Hãy thử lại.'),
        );
      })
      .finally(() => {
        if (request.current === controller) request.current = null;
        if (!controller.signal.aborted) setPending(false);
      });
  }, [deckVersionId, handleLifecycle]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) begin();
    });
    return () => {
      active = false;
      request.current?.abort();
      request.current = null;
    };
  }, [begin]);
  if (pending)
    return (
      <div className="ck-library-state" role="status">
        Đang chuẩn bị Quiz…
      </div>
    );
  return (
    <div className="ck-topic-study__card ck-quiz-entry-state">
      <p role="alert">{error}</p>
      <Button onClick={begin}>Thử lại Quiz</Button>
    </div>
  );
}

/** @param {{createdRef: import('react').RefObject<Quiz|null>, attemptId: string, deckVersionId: string, detailPath: string, onRestart: (sourceSessionId?: string) => void}} props */
function LoadQuiz({
  createdRef,
  attemptId,
  deckVersionId,
  detailPath,
  onRestart,
}) {
  const path = '/quizzes/' + encodeURIComponent(attemptId);
  const load = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => {
      const initial = createdRef.current;
      createdRef.current = null;
      const quiz =
        initial?.id === attemptId &&
        initial.status === 'inProgress' &&
        initial.questions?.length
          ? initial
          : /** @type {Quiz} */ (await readLibrary(path, signal));
      return { items: quiz.deckVersionId === deckVersionId ? [quiz] : [] };
    },
    [createdRef, attemptId, deckVersionId, path],
  );
  const page = useLibraryPage(load);
  const memory = useTopicQuizMemory();
  const [submitted, setSubmitted] = useState(
    /** @type {QuizResult|undefined} */ (undefined),
  );
  const quiz =
    submitted ??
    page.data?.[0] ??
    (page.pending && memory.lastQuiz?.id === attemptId
      ? memory.lastQuiz
      : undefined);
  useEffect(() => {
    if (!page.pending || submitted) memory.rememberQuiz(quiz);
  }, [memory, page.pending, quiz, submitted]);
  return (
    <LibraryStatus
      {...page}
      empty={!quiz}
      retry={page.reload}
      emptyText="Không tìm thấy lượt Quiz của bộ chủ đề này."
    >
      {quiz?.status === 'submitted' ? (
        <QuizResults
          quiz={quiz}
          detailPath={detailPath}
          onRestart={() => onRestart(quiz.sourceSessionId)}
        />
      ) : quiz ? (
        <QuizQuestions
          quiz={quiz}
          path={path}
          onRefresh={page.reload}
          onSubmit={setSubmitted}
        />
      ) : null}
    </LibraryStatus>
  );
}

/** @param {{quiz: Quiz, path: string, onRefresh: () => void, onSubmit: (result: QuizResult) => void}} props */
function QuizQuestions({ quiz, path, onRefresh, onSubmit }) {
  const memory = useTopicQuizMemory();
  const [index, setIndex] = useState(memory.indices[quiz.id] ?? 0);
  const [answers, setAnswers] = useState(
    /** @type {Record<string,string>} */ (memory.answers[quiz.id] ?? {}),
  );
  useEffect(() => {
    memory.remember(quiz.id, answers, index);
  }, [memory, quiz.id, answers, index]);
  const [confirming, setConfirming] = useState(false);
  const [retry, setRetry] = useState(/** @type {Submission|null} */ (null));
  const submit = useLibraryWrite();
  const setQuizLocked = useTopicQuizLock();
  useEffect(() => {
    setQuizLocked(submit.pending || Boolean(retry));
    return () => setQuizLocked(false);
  }, [setQuizLocked, submit.pending, retry]);
  const question = quiz.questions[index];
  const values = quiz.questions.flatMap(({ questionVersionId, type }) => {
    const value = answers[questionVersionId]?.trim();
    if (!value) return [];
    return [
      type === 'multipleChoice'
        ? { questionVersionId, optionId: value }
        : { questionVersionId, text: value },
    ];
  });
  const missing = quiz.questions.length - values.length;

  /** @param {Submission} body */
  function submitAnswers(body) {
    setConfirming(false);
    void submit.write(
      JSON.stringify(body),
      async (options) => {
        try {
          const result = /** @type {QuizResult} */ (
            await postTopicStudy(path + '/submission', body, options)
          );
          onSubmit(result);
        } catch (error) {
          if (error instanceof ApiError && error.isRetryable()) setRetry(body);
          else {
            setRetry(null);
            if (
              error instanceof ApiError &&
              error.code === 'QUIZ_ALREADY_SUBMITTED'
            )
              onRefresh();
          }
          throw error;
        }
      },
      onRefresh,
    );
  }

  if (!question) return <p>Không có câu hỏi trong lượt Quiz này.</p>;

  return (
    <div className="ck-topic-study__card ck-topic-quiz-workspace">
      <QuizSidebar
        quiz={quiz}
        index={index}
        answers={answers}
        onSelect={setIndex}
      />
      <div className="ck-topic-quiz-main">
        <p className="ck-topic-study__counter">
          Câu {index + 1} / {quiz.total}
        </p>
        <fieldset
          disabled={submit.pending || Boolean(retry)}
          className="ck-quiz-question"
        >
          <legend lang="ja">{question.prompt}</legend>
          {question.type === 'multipleChoice' ? (
            question.options?.map((option) => (
              <label key={option.id} className="ck-quiz-option">
                <input
                  type="radio"
                  name={question.questionVersionId}
                  checked={answers[question.questionVersionId] === option.id}
                  onChange={() =>
                    setAnswers({
                      ...answers,
                      [question.questionVersionId]: option.id,
                    })
                  }
                />
                <span lang="ja">{option.text}</span>
              </label>
            ))
          ) : (
            <label className="ck-quiz-field">
              Câu trả lời của bạn
              <input
                value={answers[question.questionVersionId] ?? ''}
                onChange={(event) =>
                  setAnswers({
                    ...answers,
                    [question.questionVersionId]: event.target.value,
                  })
                }
                maxLength={500}
                lang="ja"
              />
            </label>
          )}
        </fieldset>
        <div className="ck-topic-study__controls">
          <Button disabled={index === 0} onClick={() => setIndex(index - 1)}>
            <span className="ck-chevron-left">
              <StudyIcon name="chevron" />
            </span>{' '}
            Trước
          </Button>
          <Button
            disabled={index === quiz.questions.length - 1}
            onClick={() => setIndex(index + 1)}
          >
            Câu tiếp theo <StudyIcon name="chevron" />
          </Button>
          <Button
            variant="primary"
            loading={submit.pending}
            onClick={() => {
              if (retry) submitAnswers(retry);
              else if (missing) setConfirming(true);
              else
                submitAnswers({
                  expectedVersion: quiz.version,
                  answers: values,
                });
            }}
          >
            {retry ? 'Thử nộp lại' : 'Nộp bài'}
          </Button>
        </div>
        {(submit.pending || retry) && (
          <p role="status">
            Đang xác nhận kết quả nộp bài. Hãy hoàn tất hoặc thử nộp lại trước
            khi chuyển mục học.
          </p>
        )}
        {submit.error && <p role="alert">{submit.error}</p>}
      </div>
      <Dialog
        open={confirming}
        title="Nộp bài Quiz"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>Tiếp tục làm</Button>
            <Button
              variant="primary"
              onClick={() =>
                submitAnswers({
                  expectedVersion: quiz.version,
                  answers: values,
                })
              }
            >
              Vẫn nộp bài
            </Button>
          </>
        }
      >
        <p>
          Bạn còn {missing} câu chưa trả lời. Câu bỏ trống được tính 0 điểm.
        </p>
      </Dialog>
    </div>
  );
}

/** @param {{quiz: QuizResult, detailPath: string, onRestart: () => void}} props */
function QuizResults({ quiz, detailPath, onRestart }) {
  const { state } = useLocation();
  const [index, setIndex] = useState(0);
  const question = quiz.questions[index];
  const result = quiz.results.find(
    (item) => item.questionVersionId === question.questionVersionId,
  );
  const answer = quiz.answers.find(
    (item) => item.questionVersionId === question.questionVersionId,
  );
  const correct =
    result?.acceptedAnswers?.join(' / ') ??
    question.options?.find((item) => item.id === result?.correctOptionId)?.text;
  return (
    <div className="ck-topic-study__card ck-topic-quiz-workspace">
      <QuizSidebar quiz={quiz} index={index} onSelect={setIndex} />
      <div className="ck-topic-quiz-main ck-topic-quiz-main--result">
        <div className="ck-quiz-question-counter">
          <strong>
            Câu {index + 1} / {quiz.total}
          </strong>
          <span>
            ✓ {quiz.score} / {quiz.total} câu đúng
          </span>
        </div>
        <h2 className="ck-quiz-prompt" lang="ja">
          {question.prompt}
        </h2>
        {question.type === 'multipleChoice' ? (
          <div className="ck-quiz-answer-grid">
            {question.options?.map((option) => {
              const isCorrect = option.id === result?.correctOptionId;
              const isWrong = option.id === answer?.optionId && !isCorrect;
              return (
                <div
                  className="ck-quiz-answer"
                  key={option.id}
                  data-result={
                    isCorrect ? 'correct' : isWrong ? 'wrong' : undefined
                  }
                >
                  <span className="ck-quiz-radio" />
                  <strong lang="ja">{option.text}</strong>
                  {(isCorrect || isWrong) && (
                    <span className="ck-quiz-result-mark">
                      {isCorrect ? '✓' : '×'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="ck-quiz-short-result">
            <p>
              Trả lời: <span lang="ja">{answer?.text ?? 'Bỏ trống'}</span>
            </p>
            <p>
              Đáp án: <span lang="ja">{correct}</span>
            </p>
            <strong>{result?.isCorrect ? '✓ Đúng' : '× Chưa đúng'}</strong>
          </div>
        )}
        <div className="ck-quiz-explanation">
          <h3>
            <AssetImage assetId="sticker_study_knowledge" />
            Giải thích
          </h3>
          <div>
            <p lang="vi">{result?.explanation}</p>
            {result?.knowledgeVersionIds.map((revision) => (
              <Link
                key={revision}
                state={state}
                to={libraryPath(detailPath, { revision }) + '#topic-knowledge'}
              >
                Kiến thức liên quan
              </Link>
            ))}
          </div>
        </div>
        <div className="ck-topic-study__controls">
          <Button disabled={!index} onClick={() => setIndex(index - 1)}>
            <span className="ck-chevron-left">
              <StudyIcon name="chevron" />
            </span>
            Trước
          </Button>
          <Button
            disabled={index === quiz.questions.length - 1}
            onClick={() => setIndex(index + 1)}
          >
            Câu tiếp theo <StudyIcon name="chevron" />
          </Button>
          <Button variant="primary" onClick={onRestart}>
            Làm lại Quiz
          </Button>
        </div>
      </div>
    </div>
  );
}

/** @param {{quiz: Quiz, index: number, answers?: Record<string,string>, onSelect: (index: number)=>void}} props */
function QuizSidebar({ quiz, index, answers = {}, onSelect }) {
  const topic = useTopicStudy();
  const navigate = useNavigate();
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const summaryPath = quiz.sourceSessionId
    ? `/sessions/${encodeURIComponent(quiz.sourceSessionId)}/summary`
    : null;
  const complete = quiz.status === 'submitted';
  const count = quiz.questions.filter((q) =>
    answers[q.questionVersionId]?.trim(),
  ).length;
  return (
    <aside className="ck-topic-quiz-sidebar">
      <header>
        <AssetImage assetId="sticker_study_quiz" />
        <div>
          <h2>Quiz ({quiz.total} câu)</h2>
          <p>{topic?.title}</p>
          {summaryPath && (
            <Link
              className="ck-button ck-button--secondary"
              to={summaryPath}
              onClick={(event) => {
                if (event.defaultPrevented) return;
                if (!complete && count > 0) {
                  event.preventDefault();
                  setConfirmingLeave(true);
                }
              }}
            >
              Về tổng kết phiên
            </Link>
          )}
        </div>
      </header>
      {complete ? (
        <strong className="ck-quiz-score">
          ✓ {quiz.score} / {quiz.total} câu đúng
        </strong>
      ) : (
        <div className="ck-quiz-completion">
          <div>
            <strong>Đã trả lời</strong>
            <strong>
              {count} / {quiz.total} câu
            </strong>
          </div>
          <progress
            value={count}
            max={quiz.total}
            aria-label="Số câu đã trả lời"
          />
        </div>
      )}
      {complete && <h3>Danh sách câu hỏi</h3>}
      <nav className="ck-quiz-steps" aria-label="Chọn câu hỏi">
        {quiz.questions.map((q, i) => {
          const result = complete
            ? quiz.results.find(
                (r) => r.questionVersionId === q.questionVersionId,
              )
            : undefined;
          return (
            <button
              type="button"
              key={q.questionVersionId}
              aria-current={index === i ? 'step' : undefined}
              aria-label={
                'Câu ' +
                (i + 1) +
                (complete
                  ? result?.isCorrect
                    ? ', đúng'
                    : ', sai'
                  : answers[q.questionVersionId]?.trim()
                    ? ', đã trả lời'
                    : ', chưa trả lời')
              }
              data-answered={Boolean(answers[q.questionVersionId]?.trim())}
              data-correct={result?.isCorrect}
              onClick={() => onSelect(i)}
            >
              {i + 1}
              {complete && (
                <span className="ck-quiz-step-mark">
                  {result?.isCorrect ? '✓' : '×'}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <AssetImage
        className="ck-quiz-study-mascot"
        assetId={
          complete
            ? 'mascot_hachiware_quiz_result'
            : 'mascot_chiikawa_quiz_study'
        }
      />
      <Dialog
        open={confirmingLeave}
        title="Rời bài quiz?"
        onClose={() => setConfirmingLeave(false)}
        footer={
          <>
            <Button onClick={() => setConfirmingLeave(false)}>
              Ở lại làm tiếp
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (summaryPath) navigate(summaryPath);
              }}
            >
              Về tổng kết phiên
            </Button>
          </>
        }
      >
        <p>Câu trả lời chưa nộp sẽ mất. Bạn có chắc chắn muốn rời bài quiz?</p>
      </Dialog>
    </aside>
  );
}
