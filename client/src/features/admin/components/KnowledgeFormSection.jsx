import { Button, Icon } from '../../../components/ui/controls.jsx';
import { Input, Select } from '../../../components/ui/forms.jsx';
import { Card } from '../../../components/ui/surfaces.jsx';
import {
  KNOWLEDGE_TYPES,
  KNOWLEDGE_TYPE_LABELS,
} from '../admin-content-api.js';
import { pickGroupError } from '../admin-content-validation.js';
import { TextareaField } from './TextareaField.jsx';

/**
 * Form fields for `knowledge` drafts (06 §7.2).
 *
 * @param {{
 *   form: Record<string, any>,
 *   onChange: (updater: (prev: Record<string, any>) => Record<string, any>, clearErrorPath?: string) => void,
 *   fieldErrors?: Record<string, string>,
 *   disabled?: boolean,
 * }} props
 */
export function KnowledgeFormSection({
  form,
  onChange,
  fieldErrors = {},
  disabled = false,
}) {
  const examples = Array.isArray(form.examples) ? form.examples : [];
  const examplesError = pickGroupError(fieldErrors, 'draftPayload.examples');

  return (
    <>
      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            01
          </span>
          <div>
            <h2 className="ck-admin-section__title">Thông tin kiến thức</h2>
            <p className="ck-admin-section__desc">
              Từ vựng hoặc mẫu câu kèm cách đọc và nghĩa tiếng Việt.
            </p>
          </div>
        </div>

        <div className="ck-admin-grid-2">
          <Select
            label="Phân loại kiến thức"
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
            {KNOWLEDGE_TYPES.map((type) => (
              <option key={type} value={type}>
                {KNOWLEDGE_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>

          <Input
            label="Cách đọc (reading — tùy chọn)"
            lang="ja"
            value={form.reading ?? ''}
            disabled={disabled}
            error={fieldErrors['draftPayload.reading']}
            placeholder="Ví dụ: これをおねがいします"
            onChange={(event) =>
              onChange(
                (prev) => ({ ...prev, reading: event.target.value }),
                'draftPayload.reading',
              )
            }
          />
        </div>

        <Input
          label="Biểu thức / từ vựng tiếng Nhật (expression)"
          lang="ja"
          required
          value={form.expression ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.expression']}
          placeholder="Ví dụ: これをお願いします"
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, expression: event.target.value }),
              'draftPayload.expression',
            )
          }
        />

        <TextareaField
          label="Giải nghĩa tiếng Việt (meaning)"
          required
          value={form.meaning ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.meaning']}
          placeholder="Nhập giải nghĩa rõ ràng cho người học..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, meaning: event.target.value }),
              'draftPayload.meaning',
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
            <h2 className="ck-admin-section__title">Ví dụ minh họa</h2>
            <p className="ck-admin-section__desc">
              Cần ít nhất một ví dụ gồm câu tiếng Nhật và bản dịch tiếng Việt.
            </p>
          </div>
        </div>

        {fieldErrors['draftPayload.examples'] || examplesError ? (
          <p
            className="ck-field__message ck-field__message--error"
            role="alert"
          >
            {fieldErrors['draftPayload.examples'] || examplesError}
          </p>
        ) : null}

        <div className="ck-admin-list-editor">
          {examples.map(
            (/** @type {any} */ example, /** @type {number} */ index) => (
              <div key={index} className="ck-admin-subcard">
                <div className="ck-admin-subcard__bar">
                  <strong>Ví dụ {index + 1}</strong>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={disabled || examples.length <= 1}
                    aria-label={`Xóa ví dụ ${index + 1}`}
                    onClick={() =>
                      onChange(
                        (prev) => ({
                          ...prev,
                          examples: prev.examples.filter(
                            (/** @type {any} */ _, /** @type {number} */ idx) =>
                              idx !== index,
                          ),
                        }),
                        'draftPayload.examples',
                      )
                    }
                  >
                    <Icon name="close" size={16} /> Xóa
                  </Button>
                </div>

                <Input
                  label={`Câu tiếng Nhật (ví dụ ${index + 1})`}
                  lang="ja"
                  required
                  value={example?.japanese ?? ''}
                  disabled={disabled}
                  error={
                    fieldErrors[`draftPayload.examples[${index}].japanese`]
                  }
                  placeholder="コーヒーを一つお願いします。"
                  onChange={(event) =>
                    onChange(
                      (prev) => ({
                        ...prev,
                        examples: prev.examples.map(
                          (
                            /** @type {any} */ entry,
                            /** @type {number} */ idx,
                          ) =>
                            idx === index
                              ? { ...entry, japanese: event.target.value }
                              : entry,
                        ),
                      }),
                      `draftPayload.examples[${index}].japanese`,
                    )
                  }
                />

                <Input
                  label={`Nghĩa tiếng Việt (ví dụ ${index + 1})`}
                  required
                  value={example?.vietnamese ?? ''}
                  disabled={disabled}
                  error={
                    fieldErrors[`draftPayload.examples[${index}].vietnamese`]
                  }
                  placeholder="Cho tôi một ly cà phê."
                  onChange={(event) =>
                    onChange(
                      (prev) => ({
                        ...prev,
                        examples: prev.examples.map(
                          (
                            /** @type {any} */ entry,
                            /** @type {number} */ idx,
                          ) =>
                            idx === index
                              ? { ...entry, vietnamese: event.target.value }
                              : entry,
                        ),
                      }),
                      `draftPayload.examples[${index}].vietnamese`,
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
                  examples: [
                    ...(prev.examples ?? []),
                    { japanese: '', vietnamese: '' },
                  ],
                }),
                'draftPayload.examples',
              )
            }
          >
            + Thêm ví dụ
          </Button>
        </div>
      </Card>
    </>
  );
}
