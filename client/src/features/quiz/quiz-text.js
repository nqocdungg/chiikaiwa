const JAPANESE_CHAR =
  /[\u3005-\u3007\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/;
const LATIN_LETTER = /\p{Script=Latin}/u;
const JAPANESE_RUN =
  /(?:[\u301c\uff5e](?=[\u3005-\u3007\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f])|[\u3005-\u3007\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f])[\u3000-\u303f\u3005-\u3007\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff0f\uff1a-\uff20\uff5e\uff66-\uff9f]*/g;

/**
 * Returns `'ja'` when Japanese characters make up at least half of all script letters.
 *
 * @param {string | null | undefined} text
 * @returns {'ja' | undefined}
 */
export function textLang(text) {
  if (typeof text !== 'string' || !text) return undefined;
  let japanese = 0;
  let latin = 0;
  for (const char of text) {
    if (JAPANESE_CHAR.test(char)) japanese += 1;
    else if (LATIN_LETTER.test(char)) latin += 1;
  }
  return japanese > 0 && japanese >= latin ? 'ja' : undefined;
}

/**
 * Splits mixed-language text into contiguous Japanese runs and non-Japanese segments.
 *
 * @param {string | null | undefined} text
 * @returns {{ text: string, lang?: 'ja' }[]}
 */
export function splitByLang(text) {
  if (typeof text !== 'string' || !text) return [];
  /** @type {{ text: string, lang?: 'ja' }[]} */
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(JAPANESE_RUN)) {
    if (match.index > last) {
      parts.push({ text: text.slice(last, match.index) });
    }
    parts.push({ text: match[0], lang: 'ja' });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last) });
  }
  return parts;
}
