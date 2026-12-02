import { Button, Icon } from '../../../components/ui/controls.jsx';
import { Input } from '../../../components/ui/forms.jsx';
import { Card } from '../../../components/ui/surfaces.jsx';
import { pickGroupError } from '../admin-content-validation.js';
import { TextareaField } from './TextareaField.jsx';
import { VersionReferencePicker } from './VersionReferencePicker.jsx';

/**
 * Form fields for `scenario` drafts (06 §7.2, FR-ADM-02, FR-ADM-03).
 * Enforces objective, two roles (roleA/roleB), hints, and references (`knowledgeVersionIds`, `questionVersionIds`).
 *
 * @param {{
 *   form: Record<string, any>,
 *   onChange: (updater: (prev: Record<string, any>) => Record<string, any>, clearErrorPath?: string) => void,
 *   fieldErrors?: Record<string, string>,
 *   disabled?: boolean,
 *   onAuthOrPermissionError?: (err: unknown) => boolean,
 * }} props
 */
export function ScenarioFormSection({
  form,
  onChange,
  fieldErrors = {},
  disabled = false,
  onAuthOrPermissionError,
}) {
  const hints = Array.isArray(form.hints) ? form.hints : [];
  const hintsError = pickGroupError(fieldErrors, 'draftPayload.hints');

  return (
    <>
      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            01
          </span>
          <div>
            <h2 className="ck-admin-section__title">
              Bối cảnh, mục tiêu &amp; hai vai
            </h2>
            <p className="ck-admin-section__desc">
              Mỗi tình huống cần đầy đủ bối cảnh, mục tiêu giao tiếp và nội dung
              riêng cho hai vai A/B.
            </p>
          </div>
        </div>

        <Input
          label="Tiêu đề tình huống (title)"
          lang="ja"
          required
          value={form.title ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.title']}
          placeholder="Ví dụ: 注文する · Gọi món ở quán cà phê"
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, title: event.target.value }),
              'draftPayload.title',
            )
          }
        />

        <TextareaField
          label="Bối cảnh chung (context)"
          required
          value={form.context ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.context']}
          placeholder="Mô tả hoàn cảnh hội thoại..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, context: event.target.value }),
              'draftPayload.context',
            )
          }
        />

        <TextareaField
          label="Mục tiêu giao tiếp (objective)"
          required
          value={form.objective ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.objective']}
          placeholder="Điều hai người luyện cần hoàn thành trong tình huống..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, objective: event.target.value }),
              'draftPayload.objective',
            )
          }
        />

        <div className="ck-admin-grid-2">
          <TextareaField
            label="Vai A (roleA)"
            required
            value={form.roleA ?? ''}
            disabled={disabled}
            error={fieldErrors['draftPayload.roleA']}
            placeholder="Nhiệm vụ và thông tin riêng cho vai A..."
            onChange={(event) =>
              onChange(
                (prev) => ({ ...prev, roleA: event.target.value }),
                'draftPayload.roleA',
              )
            }
          />

          <TextareaField
            label="Vai B (roleB)"
            required
            value={form.roleB ?? ''}
            disabled={disabled}
            error={fieldErrors['draftPayload.roleB']}
            placeholder="Nhiệm vụ và thông tin riêng cho vai B..."
            onChange={(event) =>
              onChange(
                (prev) => ({ ...prev, roleB: event.target.value }),
                'draftPayload.roleB',
              )
            }
          />
        </div>
      </Card>

      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            02
          </span>
          <div>
            <h2 className="ck-admin-section__title">Gợi ý diễn đạt (hints)</h2>
            <p className="ck-admin-section__desc">
              Hiển thị trong vùng gợi ý cá nhân của phòng luyện nói. Cần tối
              thiểu 1 gợi ý không rỗng.
            </p>
          </div>
        </div>

        {fieldErrors['draftPayload.hints'] || hintsError ? (
          <p
            className="ck-field__message ck-field__message--error"
            role="alert"
          >
            {fieldErrors['draftPayload.hints'] || hintsError}
          </p>
        ) : null}

        <div className="ck-admin-list-editor">
          {hints.map(
            (/** @type {string} */ hint, /** @type {number} */ index) => (
              <div key={index} className="ck-admin-subcard">
                <div className="ck-admin-subcard__bar">
                  <strong>Gợi ý {index + 1}</strong>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={disabled || hints.length <= 1}
                    aria-label={`Xóa gợi ý ${index + 1}`}
                    onClick={() =>
                      onChange(
                        (prev) => ({
                          ...prev,
                          hints: prev.hints.filter(
                            (
                              /** @type {string} */ _,
                              /** @type {number} */ idx,
                            ) => idx !== index,
                          ),
                        }),
                        'draftPayload.hints',
                      )
                    }
                  >
                    <Icon name="close" size={16} /> Xóa
                  </Button>
                </div>

                <Input
                  label={`Nội dung gợi ý #${index + 1}`}
                  required
                  value={hint}
                  disabled={disabled}
                  error={fieldErrors[`draftPayload.hints[${index}]`]}
                  placeholder="Ví dụ: ホットコーヒーをお願いします。"
                  onChange={(event) =>
                    onChange(
                      (prev) => ({
                        ...prev,
                        hints: prev.hints.map(
                          (
                            /** @type {string} */ item,
                            /** @type {number} */ idx,
                          ) => (idx === index ? event.target.value : item),
                        ),
                      }),
                      `draftPayload.hints[${index}]`,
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
                  hints: [...(prev.hints ?? []), ''],
                }),
                'draftPayload.hints',
              )
            }
          >
            + Thêm gợi ý
          </Button>
        </div>
      </Card>

      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            03
          </span>
          <div>
            <h2 className="ck-admin-section__title">
              Liên kết kiến thức &amp; câu hỏi quiz
            </h2>
            <p className="ck-admin-section__desc">
              Chọn bản đã xuất bản (`publishedVersionId`). Để xuất bản tình
              huống, bắt buộc có tối thiểu 3 câu hỏi quiz khác nhau.
            </p>
          </div>
        </div>

        <VersionReferencePicker
          kind="knowledge"
          label="Kiến thức gắn với tình huống (knowledgeVersionIds)"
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

        <VersionReferencePicker
          kind="question"
          label="Câu hỏi quiz của tình huống (questionVersionIds)"
          value={form.questionVersionIds ?? []}
          basePath="draftPayload.questionVersionIds"
          fieldErrors={fieldErrors}
          minPublishCount={3}
          disabled={disabled}
          onAuthOrPermissionError={onAuthOrPermissionError}
          onChange={(nextIds) =>
            onChange(
              (prev) => ({ ...prev, questionVersionIds: nextIds }),
              'draftPayload.questionVersionIds',
            )
          }
        />
      </Card>
    </>
  );
}
