import { splitByLang } from './quiz-text.js';

/** @param {{ text: string | null | undefined }} props */
export function QuizText({ text }) {
  return (
    <>
      {splitByLang(text).map((part, index) =>
        part.lang ? (
          <span key={`${index}-${part.text}`} lang={part.lang}>
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
