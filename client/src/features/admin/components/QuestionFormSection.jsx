import { Button, Icon } from '../../../components/ui/controls.jsx';
import { Input, Select } from '../../../components/ui/forms.jsx';
import { Card } from '../../../components/ui/surfaces.jsx';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from '../admin-content-api.js';
import { pickGroupError } from '../admin-content-validation.js';
import { TextareaField } from './TextareaField.jsx';
import { VersionReferencePicker } from './VersionReferencePicker.jsx';

/**
 * Form fields for `question` drafts (`multipleChoice` / `shortAnswer`, 06 §7.2).
 * Only editable by Admin; never exposed via learner endpoints.
 *
 * @param {{
 *   form: Record<string, any>,
 *   onChange: (updater: (prev: Record<string, any>) => Record<string, any>, clearErrorPath?: string) => void,
 *   fieldErrors?: Record<string, string>,
 *   disabled?: boolean,
 *   onAuthOrPermissionError?: (err: unknown) => boolean,
 * }} props
 */
export function QuestionFormSection({
  form,
  onChange,
  fieldErrors = {},
  disabled = false,
  onAuthOrPermissionError,
}) {
  const options = Array.isArray(form.options) ? form.options : [];
  const acceptedAnswers = Array.isArray(form.acceptedAnswers)
    ? form.acceptedAnswers
    : [];

  const optionsError = pickGroupError(fieldErrors, 'draftPayload.options');
  const answersError = pickGroupError(
    fieldErrors,
    'draftPayload.acceptedAnswers',
  );

  return (
    <>
      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            01
          </span>
          <div>
            <h2 className="ck-admin-section__title">Nội dung câu hỏi quiz</h2>
            <p className="ck-admin-section__desc">
              Chọn dạng trắc nghiệm hoặc điền ngắn và nhập giải thích đáp án.
            </p>
          </div>
        </div>

        <Select
          label="Dạng câu hỏi"
          value={form.type}
          required
          disabled={disabled}
          error={fieldErrors['draftPayload.type']}
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, type: event.target.value }),
              'draftPayload.type',
            )
          }
        >
          {QUESTION_TYPES.map((type) => (
            <option key={type} value={type}>
              {QUESTION_TYPE_LABELS[type]}
            </option>
          ))}
        </Select>

        <TextareaField
          label="Đề bài / câu hỏi (prompt)"
          required
          value={form.prompt ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.prompt']}
          placeholder="Nhập nội dung câu hỏi quiz..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, prompt: event.target.value }),
              'draftPayload.prompt',
            )
          }
        />

        <TextareaField
          label="Giải thích sau khi nộp (explanation)"
          required
          value={form.explanation ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.explanation']}
          placeholder="Giải thích lý do đáp án đúng..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, explanation: event.target.value }),
              'draftPayload.explanation',
            )
          }
        />
      </Card>

      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            02
          </span>
          <div>
            <h2 className="ck-admin-section__title">
              {form.type === 'multipleChoice'
                ? 'Các lựa chọn & Đáp án đúng'
                : 'Đáp án chấp nhận'}
            </h2>
            <p className="ck-admin-section__desc">
              {form.type === 'multipleChoice'
                ? 'Tối thiểu 2 lựa chọn và chọn đúng 1 đáp án chuẩn.'
                : 'Hệ thống trim khoảng trắng đầu/cuối và so khớp chính xác với một trong các đáp án dưới đây.'}
            </p>
          </div>
        </div>

        {form.type === 'multipleChoice' ? (
          <>
            {fieldErrors['draftPayload.options'] || optionsError ? (
              <p
                className="ck-field__message ck-field__message--error"
                role="alert"
              >
                {fieldErrors['draftPayload.options'] || optionsError}
              </p>
            ) : null}

            {fieldErrors['draftPayload.correctOptionId'] ? (
              <p
                className="ck-field__message ck-field__message--error"
                role="alert"
              >
                {fieldErrors['draftPayload.correctOptionId']}
              </p>
            ) : null}

            <div className="ck-admin-list-editor">
              {options.map(
                (/** @type {any} */ opt, /** @type {number} */ index) => {
                  const optionIdValue = opt?.id ?? '';
                  const isCorrectOption =
                    Boolean(optionIdValue) &&
                    form.correctOptionId === optionIdValue &&
                    options.findIndex(
                      (/** @type {any} */ candidate) =>
                        candidate?.id === form.correctOptionId,
                    ) === index;
                  return (
                    <div key={index} className="ck-admin-subcard">
                      <div className="ck-admin-subcard__bar">
                        <label className="ck-admin-meta-bar">
                          <input
                            type="radio"
                            name="correctOptionId"
                            value={optionIdValue}
                            checked={isCorrectOption}
                            disabled={disabled}
                            onChange={() =>
                              onChange(
                                (prev) => ({
                                  ...prev,
                                  correctOptionId: optionIdValue,
                                }),
                                'draftPayload.correctOptionId',
                              )
                            }
                          />
                          <span>Đáp án đúng (Lựa chọn {index + 1})</span>
                        </label>

                        <Button
                          variant="ghost"
                          size="compact"
                          disabled={disabled || options.length <= 2}
                          aria-label={`Xóa lựa chọn ${index + 1}`}
                          onClick={() =>
                            onChange((prev) => {
                              const nextOptions = prev.options.filter(
                                (
                                  /** @type {any} */ _,
                                  /** @type {number} */ idx,
                                ) => idx !== index,
                              );
                              const stillHasCorrect = nextOptions.some(
                                (/** @type {any} */ item) =>
                                  item.id === prev.correctOptionId,
                              );
                              return {
                                ...prev,
                                options: nextOptions,
                                correctOptionId: stillHasCorrect
                                  ? prev.correctOptionId
                                  : (nextOptions[0]?.id ?? ''),
                              };
                            }, 'draftPayload.options')
                          }
                        >
                          <Icon name="close" size={16} /> Xóa
                        </Button>
                      </div>

                      <div className="ck-admin-grid-2">
                        <Input
                          label={`Mã lựa chọn (id #${index + 1})`}
                          required
                          value={optionIdValue}
                          disabled={disabled}
                          error={
                            fieldErrors[`draftPayload.options[${index}].id`]
                          }
                          onChange={(event) => {
                            const nextId = event.target.value;
                            onChange((prev) => {
                              const hasOtherWithCurrentCorrect =
                                prev.options.some(
                                  (
                                    /** @type {any} */ item,
                                    /** @type {number} */ idx,
                                  ) =>
                                    idx !== index &&
                                    item.id === prev.correctOptionId,
                                );
                              return {
                                ...prev,
                                correctOptionId:
                                  prev.correctOptionId === optionIdValue &&
                                  !hasOtherWithCurrentCorrect
                                    ? nextId
                                    : prev.correctOptionId,
                                options: prev.options.map(
                                  (
                                    /** @type {any} */ item,
                                    /** @type {number} */ idx,
                                  ) =>
                                    idx === index
                                      ? { ...item, id: nextId }
                                      : item,
                                ),
                              };
                            }, 'draftPayload.options');
                          }}
                        />

                        <Input
                          label={`Nội dung lựa chọn #${index + 1}`}
                          required
                          value={opt?.text ?? ''}
                          disabled={disabled}
                          error={
                            fieldErrors[`draftPayload.options[${index}].text`]
                          }
                          onChange={(event) =>
                            onChange(
                              (prev) => ({
                                ...prev,
                                options: prev.options.map(
                                  (
                                    /** @type {any} */ item,
                                    /** @type {number} */ idx,
                                  ) =>
                                    idx === index
                                      ? { ...item, text: event.target.value }
                                      : item,
                                ),
                              }),
                              `draftPayload.options[${index}].text`,
                            )
                          }
                        />
                      </div>
                    </div>
                  );
                },
              )}
            </div>

            <div>
              <Button
                variant="secondary"
                size="compact"
                disabled={disabled}
                onClick={() =>
                  onChange((prev) => {
                    const nextIndex = (prev.options ?? []).length;
                    const candidateId = String.fromCharCode(
                      97 + Math.min(nextIndex, 25),
                    );
                    const used = new Set(
                      (prev.options ?? []).map((/** @type {any} */ o) => o.id),
                    );
                    const uniqueId = used.has(candidateId)
                      ? `opt${nextIndex + 1}`
                      : candidateId;
                    return {
                      ...prev,
                      options: [
                        ...(prev.options ?? []),
                        { id: uniqueId, text: '' },
                      ],
                    };
                  }, 'draftPayload.options')
                }
              >
                + Thêm lựa chọn
              </Button>
            </div>
          </>
        ) : (
          <>
            {fieldErrors['draftPayload.acceptedAnswers'] || answersError ? (
              <p
                className="ck-field__message ck-field__message--error"
                role="alert"
              >
                {fieldErrors['draftPayload.acceptedAnswers'] || answersError}
              </p>
            ) : null}

            <div className="ck-admin-list-editor">
              {acceptedAnswers.map(
                (/** @type {string} */ ans, /** @type {number} */ index) => (
                  <div key={index} className="ck-admin-subcard">
                    <div className="ck-admin-subcard__bar">
                      <strong>Đáp án chấp nhận {index + 1}</strong>
                      <Button
                        variant="ghost"
                        size="compact"
                        disabled={disabled || acceptedAnswers.length <= 1}
                        aria-label={`Xóa đáp án ${index + 1}`}
                        onClick={() =>
                          onChange(
                            (prev) => ({
                              ...prev,
                              acceptedAnswers: prev.acceptedAnswers.filter(
                                (
                                  /** @type {string} */ _,
                                  /** @type {number} */ idx,
                                ) => idx !== index,
                              ),
                            }),
                            'draftPayload.acceptedAnswers',
                          )
                        }
                      >
                        <Icon name="close" size={16} /> Xóa
                      </Button>
                    </div>

                    <Input
                      label={`Đáp án #${index + 1}`}
                      required
                      value={ans}
                      disabled={disabled}
                      error={
                        fieldErrors[`draftPayload.acceptedAnswers[${index}]`]
                      }
                      placeholder="Nhập chuỗi đáp án chuẩn..."
                      onChange={(event) =>
                        onChange(
                          (prev) => ({
                            ...prev,
                            acceptedAnswers: prev.acceptedAnswers.map(
                              (
                                /** @type {string} */ item,
                                /** @type {number} */ idx,
                              ) => (idx === index ? event.target.value : item),
                            ),
                          }),
                          `draftPayload.acceptedAnswers[${index}]`,
                        )
                      }
                    />
                  </div>
                ),
              )}
            </div>

            <div>
              <Button
                variant="secondary"
                size="compact"
                disabled={disabled}
                onClick={() =>
                  onChange(
                    (prev) => ({
                      ...prev,
                      acceptedAnswers: [...(prev.acceptedAnswers ?? []), ''],
                    }),
                    'draftPayload.acceptedAnswers',
                  )
                }
              >
                + Thêm đáp án chấp nhận
              </Button>
            </div>
          </>
        )}
      </Card>

      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            03
          </span>
          <div>
            <h2 className="ck-admin-section__title">Kiến thức liên kết</h2>
            <p className="ck-admin-section__desc">
              Hiển thị đường dẫn ôn lại kiến thức trong kết quả quiz (nếu có).
            </p>
          </div>
        </div>

        <VersionReferencePicker
          kind="knowledge"
          label="Mục kiến thức liên quan (knowledgeVersionIds)"
          value={form.knowledgeVersionIds ?? []}
          basePath="draftPayload.knowledgeVersionIds"
          fieldErrors={fieldErrors}
          disabled={disabled}
          onAuthOrPermissionError={onAuthOrPermissionError}
          onChange={(nextIds) =>
            onChange(
              (prev) => ({ ...prev, knowledgeVersionIds: nextIds }),
              'draftPayload.knowledgeVersionIds',
            )
          }
        />
      </Card>
    </>
  );
}
