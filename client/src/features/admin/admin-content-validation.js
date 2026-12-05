import {
  CONTENT_LEVELS,
  KNOWLEDGE_TYPES,
  QUESTION_TYPES,
} from './admin-content-api.js';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/u;

/** @param {unknown} value */
function asString(value) {
  return typeof value === 'string' ? value : '';
}

/** @param {unknown} value @returns {string[]} */
function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) =>
    typeof item === 'string' ? item : String(item ?? ''),
  );
}

/**
 * Creates default draft form state matching 06 §7.2 for the given content kind.
 *
 * @param {import('./admin-content-api.js').ContentKind} kind
 * @returns {Record<string, any>}
 */
export function createEmptyDraftForm(kind) {
  switch (kind) {
    case 'knowledge':
      return {
        type: 'vocabulary',
        expression: '',
        reading: '',
        meaning: '',
        examples: [{ japanese: '', vietnamese: '' }],
      };
    case 'question':
      return {
        type: 'multipleChoice',
        prompt: '',
        options: [
          { id: 'a', text: '' },
          { id: 'b', text: '' },
        ],
        correctOptionId: 'a',
        acceptedAnswers: [''],
        explanation: '',
        knowledgeVersionIds: [],
      };
    case 'scenario':
      return {
        title: '',
        context: '',
        objective: '',
        roleA: '',
        roleB: '',
        hints: [''],
        knowledgeVersionIds: [],
        questionVersionIds: [],
      };
    case 'deck':
      return {
        title: '',
        topicKey: '',
        landmarkAssetId: '',
        level: 'N5',
        description: '',
        scenarioVersionIds: [],
        knowledgeVersionIds: [],
        questionVersionIds: [],
      };
    default:
      return {};
  }
}

/**
 * Hydrates form state from an existing server ContentItem.draftPayload.
 * Preserves existing values untouched so editing never drops server fields.
 *
 * @param {import('./admin-content-api.js').ContentKind} kind
 * @param {Record<string, any> | undefined} draftPayload
 * @returns {Record<string, any>}
 */
export function hydrateDraftForm(kind, draftPayload) {
  const fallback = createEmptyDraftForm(kind);
  const src =
    draftPayload && typeof draftPayload === 'object' ? draftPayload : {};

  if (kind === 'knowledge') {
    const rawExamples = Array.isArray(src.examples) ? src.examples : [];
    const examples =
      rawExamples.length > 0
        ? rawExamples.map((ex) => ({
            japanese: asString(ex?.japanese),
            vietnamese: asString(ex?.vietnamese),
          }))
        : fallback.examples;
    return {
      type: KNOWLEDGE_TYPES.includes(src.type) ? src.type : fallback.type,
      expression: asString(src.expression),
      reading: asString(src.reading),
      meaning: asString(src.meaning),
      examples,
    };
  }

  if (kind === 'question') {
    const rawOptions = Array.isArray(src.options) ? src.options : [];
    const options =
      rawOptions.length > 0
        ? rawOptions.map((opt, idx) => ({
            id: asString(opt?.id) || String.fromCharCode(97 + idx),
            text: asString(opt?.text),
          }))
        : fallback.options;
    const rawAnswers = Array.isArray(src.acceptedAnswers)
      ? src.acceptedAnswers.map(asString)
      : [];
    const acceptedAnswers =
      rawAnswers.length > 0 ? rawAnswers : fallback.acceptedAnswers;
    return {
      type: QUESTION_TYPES.includes(src.type) ? src.type : fallback.type,
      prompt: asString(src.prompt),
      options,
      correctOptionId:
        typeof src.correctOptionId === 'string'
          ? src.correctOptionId
          : (options[0]?.id ?? ''),
      acceptedAnswers,
      explanation: asString(src.explanation),
      knowledgeVersionIds: asStringArray(src.knowledgeVersionIds),
    };
  }

  if (kind === 'scenario') {
    const rawHints = Array.isArray(src.hints) ? src.hints.map(asString) : [];
    return {
      title: asString(src.title),
      context: asString(src.context),
      objective: asString(src.objective),
      roleA: asString(src.roleA),
      roleB: asString(src.roleB),
      hints: rawHints.length > 0 ? rawHints : fallback.hints,
      knowledgeVersionIds: asStringArray(src.knowledgeVersionIds),
      questionVersionIds: asStringArray(src.questionVersionIds),
    };
  }

  if (kind === 'deck') {
    return {
      title: asString(src.title),
      topicKey: asString(src.topicKey),
      landmarkAssetId: asString(src.landmarkAssetId),
      level: CONTENT_LEVELS.includes(src.level) ? src.level : fallback.level,
      description: asString(src.description),
      scenarioVersionIds: asStringArray(src.scenarioVersionIds),
      knowledgeVersionIds: asStringArray(src.knowledgeVersionIds),
      questionVersionIds: asStringArray(src.questionVersionIds),
    };
  }

  return fallback;
}

/**
 * Serializes form state into exact contract draftPayload shape (06 §7.2).
 * Does NOT strip/alter user-entered text beyond omitting optional empty `reading`
 * and picking only the active question type's answer fields.
 *
 * @param {import('./admin-content-api.js').ContentKind} kind
 * @param {Record<string, any>} form
 * @returns {Record<string, any>}
 */
export function buildDraftPayload(kind, form) {
  if (kind === 'knowledge') {
    /** @type {Record<string, any>} */
    const payload = {
      type: form.type,
      expression: form.expression,
      meaning: form.meaning,
      examples: (form.examples ?? []).map((/** @type {any} */ ex) => ({
        japanese: ex?.japanese ?? '',
        vietnamese: ex?.vietnamese ?? '',
      })),
    };
    if (typeof form.reading === 'string' && form.reading.trim().length > 0) {
      payload.reading = form.reading;
    }
    return payload;
  }

  if (kind === 'question') {
    /** @type {Record<string, any>} */
    const payload = {
      type: form.type,
      prompt: form.prompt,
      explanation: form.explanation,
      knowledgeVersionIds: asStringArray(form.knowledgeVersionIds),
    };
    if (form.type === 'multipleChoice') {
      payload.options = (form.options ?? []).map((/** @type {any} */ opt) => ({
        id: opt?.id ?? '',
        text: opt?.text ?? '',
      }));
      payload.correctOptionId = form.correctOptionId ?? '';
    } else {
      payload.acceptedAnswers = asStringArray(form.acceptedAnswers);
    }
    return payload;
  }

  if (kind === 'scenario') {
    return {
      title: form.title,
      context: form.context,
      objective: form.objective,
      roleA: form.roleA,
      roleB: form.roleB,
      hints: asStringArray(form.hints),
      knowledgeVersionIds: asStringArray(form.knowledgeVersionIds),
      questionVersionIds: asStringArray(form.questionVersionIds),
    };
  }

  if (kind === 'deck') {
    return {
      title: form.title,
      topicKey: form.topicKey,
      ...(form.landmarkAssetId
        ? { landmarkAssetId: form.landmarkAssetId }
        : {}),
      level: form.level,
      description: form.description,
      scenarioVersionIds: asStringArray(form.scenarioVersionIds),
      knowledgeVersionIds: asStringArray(form.knowledgeVersionIds),
      questionVersionIds: asStringArray(form.questionVersionIds),
    };
  }

  return {};
}

/**
 * Validates draft payload before submitting, mirroring backend `validateContentItemDraftInput`
 * while letting reference IDs with syntactically valid format be verified on server too.
 *
 * @param {import('./admin-content-api.js').ContentKind} kind
 * @param {Record<string, any>} payload
 * @returns {Record<string, string>}
 */
export function validateDraftFormClient(kind, payload) {
  /** @type {Record<string, string>} */
  const errors = {};

  /** @param {unknown} ids @param {string} path */
  const checkIdArray = (ids, path) => {
    if (!Array.isArray(ids)) {
      errors[path] = 'Danh sách tham chiếu phải là một mảng ID.';
      return;
    }
    const seen = new Set();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (typeof id !== 'string' || !OBJECT_ID_REGEX.test(id)) {
        errors[`${path}[${i}]`] =
          'ID phải đúng định dạng ObjectId 24 ký tự hex.';
      } else {
        const lower = id.toLowerCase();
        if (seen.has(lower)) {
          errors[`${path}[${i}]`] = 'ID tham chiếu bị trùng lặp.';
        }
        seen.add(lower);
      }
    }
  };

  if (kind === 'knowledge') {
    if (!KNOWLEDGE_TYPES.includes(payload.type)) {
      errors['draftPayload.type'] =
        'Loại kiến thức phải là Từ vựng hoặc Ngữ pháp.';
    }
    if (typeof payload.expression !== 'string' || !payload.expression.trim()) {
      errors['draftPayload.expression'] =
        'Không được để trống từ hoặc cấu trúc tiếng Nhật.';
    }
    if (typeof payload.meaning !== 'string' || !payload.meaning.trim()) {
      errors['draftPayload.meaning'] =
        'Không được để trống giải nghĩa tiếng Việt.';
    }
    if (!Array.isArray(payload.examples) || payload.examples.length === 0) {
      errors['draftPayload.examples'] = 'Cần ít nhất một ví dụ minh họa.';
    } else {
      payload.examples.forEach(
        (/** @type {any} */ ex, /** @type {number} */ i) => {
          if (typeof ex?.japanese !== 'string' || !ex.japanese.trim()) {
            errors[`draftPayload.examples[${i}].japanese`] =
              'Câu ví dụ tiếng Nhật không được để trống.';
          }
          if (typeof ex?.vietnamese !== 'string' || !ex.vietnamese.trim()) {
            errors[`draftPayload.examples[${i}].vietnamese`] =
              'Nghĩa tiếng Việt của ví dụ không được để trống.';
          }
        },
      );
    }
  } else if (kind === 'question') {
    if (!QUESTION_TYPES.includes(payload.type)) {
      errors['draftPayload.type'] =
        'Loại câu hỏi phải là Trắc nghiệm hoặc Điền ngắn.';
    }
    if (typeof payload.prompt !== 'string' || !payload.prompt.trim()) {
      errors['draftPayload.prompt'] = 'Câu hỏi không được để trống.';
    }
    if (
      typeof payload.explanation !== 'string' ||
      !payload.explanation.trim()
    ) {
      errors['draftPayload.explanation'] =
        'Giải thích đáp án không được để trống.';
    }
    if (payload.type === 'multipleChoice') {
      const optionIds = new Set();
      if (!Array.isArray(payload.options) || payload.options.length < 2) {
        errors['draftPayload.options'] =
          'Câu trắc nghiệm cần ít nhất 2 lựa chọn.';
      } else {
        payload.options.forEach(
          (/** @type {any} */ opt, /** @type {number} */ i) => {
            const optId = typeof opt?.id === 'string' ? opt.id : '';
            if (!optId.trim()) {
              errors[`draftPayload.options[${i}].id`] =
                'Mã lựa chọn không được trống.';
            } else {
              if (optionIds.has(optId)) {
                errors[`draftPayload.options[${i}].id`] =
                  `Mã lựa chọn '${optId}' bị trùng.`;
              }
              optionIds.add(optId);
            }
            if (typeof opt?.text !== 'string' || !opt.text.trim()) {
              errors[`draftPayload.options[${i}].text`] =
                'Nội dung lựa chọn không được trống.';
            }
          },
        );
        if (
          typeof payload.correctOptionId !== 'string' ||
          !payload.correctOptionId.trim() ||
          !optionIds.has(payload.correctOptionId)
        ) {
          errors['draftPayload.correctOptionId'] =
            'Hãy chọn một đáp án đúng hợp lệ trong danh sách lựa chọn.';
        }
      }
    } else if (payload.type === 'shortAnswer') {
      if (
        !Array.isArray(payload.acceptedAnswers) ||
        payload.acceptedAnswers.length === 0
      ) {
        errors['draftPayload.acceptedAnswers'] =
          'Câu điền ngắn cần ít nhất một đáp án chấp nhận.';
      } else {
        payload.acceptedAnswers.forEach(
          (/** @type {any} */ ans, /** @type {number} */ i) => {
            if (typeof ans !== 'string' || !ans.trim()) {
              errors[`draftPayload.acceptedAnswers[${i}]`] =
                'Đáp án chấp nhận không được trống.';
            }
          },
        );
      }
    }
    if (payload.knowledgeVersionIds !== undefined) {
      checkIdArray(
        payload.knowledgeVersionIds,
        'draftPayload.knowledgeVersionIds',
      );
    }
  } else if (kind === 'scenario') {
    if (typeof payload.title !== 'string' || !payload.title.trim()) {
      errors['draftPayload.title'] = 'Tiêu đề tình huống không được trống.';
    }
    if (typeof payload.context !== 'string' || !payload.context.trim()) {
      errors['draftPayload.context'] = 'Bối cảnh không được trống.';
    }
    if (typeof payload.objective !== 'string' || !payload.objective.trim()) {
      errors['draftPayload.objective'] = 'Mục tiêu giao tiếp không được trống.';
    }
    if (typeof payload.roleA !== 'string' || !payload.roleA.trim()) {
      errors['draftPayload.roleA'] = 'Vai A không được trống.';
    }
    if (typeof payload.roleB !== 'string' || !payload.roleB.trim()) {
      errors['draftPayload.roleB'] = 'Vai B không được trống.';
    }
    if (!Array.isArray(payload.hints) || payload.hints.length === 0) {
      errors['draftPayload.hints'] =
        'Tình huống phải có ít nhất một gợi ý diễn đạt.';
    } else {
      payload.hints.forEach(
        (/** @type {any} */ hint, /** @type {number} */ i) => {
          if (typeof hint !== 'string' || !hint.trim()) {
            errors[`draftPayload.hints[${i}]`] =
              'Gợi ý diễn đạt không được trống.';
          }
        },
      );
    }
    if (payload.knowledgeVersionIds !== undefined) {
      checkIdArray(
        payload.knowledgeVersionIds,
        'draftPayload.knowledgeVersionIds',
      );
    }
    if (payload.questionVersionIds !== undefined) {
      checkIdArray(
        payload.questionVersionIds,
        'draftPayload.questionVersionIds',
      );
    }
  } else if (kind === 'deck') {
    if (typeof payload.title !== 'string' || !payload.title.trim()) {
      errors['draftPayload.title'] = 'Tên bộ chủ đề không được trống.';
    }
    if (typeof payload.topicKey !== 'string' || !payload.topicKey.trim()) {
      errors['draftPayload.topicKey'] =
        'Mã chủ đề (topicKey) không được trống.';
    }
    if (!CONTENT_LEVELS.includes(payload.level)) {
      errors['draftPayload.level'] = 'Trình độ phải thuộc N5–N1.';
    }
    if (
      typeof payload.description !== 'string' ||
      !payload.description.trim()
    ) {
      errors['draftPayload.description'] = 'Mô tả bộ chủ đề không được trống.';
    }
    if (payload.scenarioVersionIds !== undefined) {
      checkIdArray(
        payload.scenarioVersionIds,
        'draftPayload.scenarioVersionIds',
      );
    }
    if (payload.knowledgeVersionIds !== undefined) {
      checkIdArray(
        payload.knowledgeVersionIds,
        'draftPayload.knowledgeVersionIds',
      );
    }
    if (payload.questionVersionIds !== undefined) {
      checkIdArray(
        payload.questionVersionIds,
        'draftPayload.questionVersionIds',
      );
    }
  }

  return errors;
}

/**
 * Finds the first error targeting a base path or any indexed sub-path (e.g. `draftPayload.examples`).
 *
 * @param {Record<string, string>} fieldErrors
 * @param {string} basePath
 * @returns {string | undefined}
 */
export function pickGroupError(fieldErrors, basePath) {
  if (fieldErrors[basePath]) return fieldErrors[basePath];
  const prefix = `${basePath}[`;
  for (const [path, message] of Object.entries(fieldErrors)) {
    if (path.startsWith(prefix) && message) {
      return message;
    }
  }
  return undefined;
}
