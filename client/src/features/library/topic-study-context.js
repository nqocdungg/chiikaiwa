import { createContext, useContext } from 'react';
export class TopicQuizMemory {
  /** @type {import('./topic-study-api.js').Quiz|undefined} */ lastQuiz;
  /** @param {import('./topic-study-api.js').Quiz|undefined} quiz */
  rememberQuiz(quiz) {
    this.lastQuiz = quiz;
  }
  /** @type {string|undefined} */ attemptId;
  /** @type {Record<string,Record<string,string>>} */ answers = {};
  /** @type {Record<string,number>} */ indices = {};
  /** @param {string} id */ start(id) {
    this.attemptId = id;
  }
  reset() {
    this.attemptId = undefined;
    this.lastQuiz = undefined;
  }
  /** @param {string} id @param {Record<string,string>} answers @param {number} index */
  remember(id, answers, index) {
    this.attemptId = id;
    this.answers[id] = answers;
    this.indices[id] = index;
  }
}
/** @typedef {{total:number, new:number, learning:number, due:number}} CardSummary */
/** @typedef {{items: import('./topic-study-api.js').StudyCard[], index: number, hasMore: boolean, summary?: CardSummary}} FlashcardSnapshot */
/** @typedef {{topic?: import('./library-api.js').TopicDetail, quiz: TopicQuizMemory, setQuizLocked: (locked: boolean)=>void, flashcards?: FlashcardSnapshot, rememberCards?: (snapshot: FlashcardSnapshot)=>void}} TopicStudyContextValue */
export const TopicStudyContext = createContext(
  /** @type {TopicStudyContextValue} */ ({
    quiz: new TopicQuizMemory(),
    setQuizLocked: () => {},
  }),
);
export function useTopicStudy() {
  return useContext(TopicStudyContext).topic;
}
export function useTopicQuizMemory() {
  return useContext(TopicStudyContext).quiz;
}
export function useTopicQuizLock() {
  return useContext(TopicStudyContext).setQuizLocked;
}
