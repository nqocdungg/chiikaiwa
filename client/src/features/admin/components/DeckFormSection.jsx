import { Input, Select } from '../../../components/ui/forms.jsx';
import { Card } from '../../../components/ui/surfaces.jsx';
import { CONTENT_LEVELS } from '../admin-content-api.js';
import { LandmarkPicker } from '../LandmarkPicker.jsx';
import { TextareaField } from './TextareaField.jsx';
import { VersionReferencePicker } from './VersionReferencePicker.jsx';

/**
 * Form fields for `deck` drafts (06 §7.1–7.2).
 * Uses exact schema fields (`title`, `topicKey`, `level`, `description`, `*VersionIds`).
 *
 * @param {{
 *   form: Record<string, any>,
 *   itemId?: string,
 *   onChange: (updater: (prev: Record<string, any>) => Record<string, any>, clearErrorPath?: string) => void,
 *   fieldErrors?: Record<string, string>,
 *   disabled?: boolean,
 *   onAuthOrPermissionError?: (err: unknown) => boolean,
 * }} props
 */
export function DeckFormSection({
  form,
  itemId,
  onChange,
  fieldErrors = {},
  disabled = false,
  onAuthOrPermissionError,
}) {
  return (
    <>
      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            01
          </span>
          <div>
            <h2 className="ck-admin-section__title">Thông tin cơ bản</h2>
            <p className="ck-admin-section__desc">
              Thông tin hiển thị trong kho chủ đề cho người học.
            </p>
          </div>
        </div>

        <div className="ck-admin-grid-2">
          <Input
            label="Tên bộ chủ đề (title)"
            required
            value={form.title ?? ''}
            disabled={disabled}
            error={fieldErrors['draftPayload.title']}
            placeholder="Ví dụ: Ở quán cà phê"
            onChange={(event) =>
              onChange(
                (prev) => ({ ...prev, title: event.target.value }),
                'draftPayload.title',
              )
            }
          />

          <Input
            label="Mã chủ đề (topicKey)"
            required
            value={form.topicKey ?? ''}
            disabled={disabled}
            error={fieldErrors['draftPayload.topicKey']}
            helperText="Chuỗi định danh chủ đề (ví dụ: cafe, campus, part-time)"
            placeholder="cafe"
            onChange={(event) =>
              onChange(
                (prev) => ({ ...prev, topicKey: event.target.value }),
                'draftPayload.topicKey',
              )
            }
          />
        </div>

        <Select
          label="Trình độ (level)"
          required
          value={form.level ?? 'N5'}
          disabled={disabled}
          error={fieldErrors['draftPayload.level']}
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, level: event.target.value }),
              'draftPayload.level',
            )
          }
        >
          {CONTENT_LEVELS.map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </Select>

        <TextareaField
          label="Mô tả bộ chủ đề (description)"
          required
          value={form.description ?? ''}
          disabled={disabled}
          error={fieldErrors['draftPayload.description']}
          placeholder="Luyện gọi món và hỏi nhân viên về đồ uống..."
          onChange={(event) =>
            onChange(
              (prev) => ({ ...prev, description: event.target.value }),
              'draftPayload.description',
            )
          }
        />
        <LandmarkPicker
          topic={{
            id: itemId,
            title: form.title,
            topicKey: form.topicKey,
            description: form.description,
          }}
          value={form.landmarkAssetId}
          onChange={(landmarkAssetId) =>
            onChange(
              (prev) => ({ ...prev, landmarkAssetId }),
              'draftPayload.landmarkAssetId',
            )
          }
          disabled={disabled}
        />
        {fieldErrors['draftPayload.landmarkAssetId'] && (
          <p className="ck-field__message--error" role="alert">
            {fieldErrors['draftPayload.landmarkAssetId']}
          </p>
        )}
      </Card>

      <Card className="ck-admin-section">
        <div className="ck-admin-section__head">
          <span className="ck-admin-section__num" aria-hidden="true">
            02
          </span>
          <div>
            <h2 className="ck-admin-section__title">
              Tình huống &amp; học liệu của bộ
            </h2>
            <p className="ck-admin-section__desc">
              Gắn phiên bản đã xuất bản của tình huống, kiến thức hoặc câu hỏi.
              Khi xuất bản bộ, server sẽ hợp nhất kiến thức và câu hỏi từ các
              tình huống đã chọn.
            </p>
          </div>
        </div>

        <VersionReferencePicker
          kind="scenario"
          label="Tình huống trong bộ (scenarioVersionIds)"
          value={form.scenarioVersionIds ?? []}
          basePath="draftPayload.scenarioVersionIds"
          fieldErrors={fieldErrors}
          minPublishCount={1}
          disabled={disabled}
          onAuthOrPermissionError={onAuthOrPermissionError}
          onChange={(nextIds) =>
            onChange(
              (prev) => ({ ...prev, scenarioVersionIds: nextIds }),
              'draftPayload.scenarioVersionIds',
            )
          }
        />

        <VersionReferencePicker
          kind="knowledge"
          label="Kiến thức bổ sung trực tiếp (knowledgeVersionIds — tùy chọn)"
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
          label="Câu hỏi bổ sung trực tiếp (questionVersionIds — tùy chọn)"
          value={form.questionVersionIds ?? []}
          basePath="draftPayload.questionVersionIds"
          fieldErrors={fieldErrors}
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
