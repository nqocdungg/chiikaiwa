import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { FormField, Input, Select } from '../../components/ui/forms.jsx';
import { api } from '../../services/api-client.js';
import { ApiError } from '../../services/errors.js';
import { ensureLibraryIdentity } from '../library/library-api.js';
import { useLibraryWrite } from '../library/library-hooks.js';
import { LandmarkPicker } from './LandmarkPicker.jsx';

/** @typedef {import('./AdminTopics.jsx').TopicContentItem} TopicContentItem */

const referenceFields = [
  { name: 'scenarioVersionIds', label: 'Phiên bản tình huống' },
  { name: 'knowledgeVersionIds', label: 'Phiên bản kiến thức' },
  { name: 'questionVersionIds', label: 'Phiên bản câu hỏi' },
];

const levels = ['N5', 'N4', 'N3', 'N2', 'N1'];
const topicsPath = '/admin/content/topics';
const contentPath = '/admin/content';

/** @param {TopicContentItem} [item] */
function editablePayload(item) {
  return item?.draftPayload ?? item?.publishedPayload ?? {};
}

/** @param {TopicContentItem} [item] */
function readDraftFields(item) {
  const payload = editablePayload(item);
  return {
    title:
      typeof payload.title === 'string' ? payload.title : (item?.title ?? ''),
    topicKey: typeof payload.topicKey === 'string' ? payload.topicKey : '',
    level:
      typeof payload.level === 'string' ? payload.level : (item?.level ?? 'N5'),
    description:
      typeof payload.description === 'string' ? payload.description : '',
    landmarkAssetId:
      typeof payload.landmarkAssetId === 'string'
        ? payload.landmarkAssetId
        : '',
    references: Object.fromEntries(
      referenceFields.map(({ name }) => [
        name,
        Array.isArray(payload[name]) ? payload[name].join('\n') : '',
      ]),
    ),
  };
}

/**
 * @param {ReturnType<typeof readDraftFields>} fields
 * @param {Record<string, unknown>} [previous]
 */
function makeDraftPayload(fields, previous = {}) {
  const payload = {
    ...previous,
    title: fields.title.trim(),
    topicKey: fields.topicKey.trim(),
    level: fields.level,
    description: fields.description.trim(),
  };

  for (const { name } of referenceFields) {
    const ids = fields.references[name]?.split(/[\s,]+/u).filter(Boolean) ?? [];
    if (ids.length || Object.hasOwn(previous, name)) {
      Reflect.set(payload, name, ids);
    }
  }

  if (fields.landmarkAssetId) {
    Reflect.set(payload, 'landmarkAssetId', fields.landmarkAssetId);
  } else {
    Reflect.deleteProperty(payload, 'landmarkAssetId');
  }

  return payload;
}

/** @param {unknown} error */
function isAmbiguousWrite(error) {
  return (
    error instanceof ApiError &&
    (error.isRetryable() ||
      error.status >= 500 ||
      error.code === 'INVALID_RESPONSE')
  );
}

/** @param {unknown} data */
function readUpdatedTopic(data) {
  const topic = /** @type {TopicContentItem | null | undefined} */ (data);
  if (
    !topic ||
    topic.kind !== 'deck' ||
    typeof topic.id !== 'string' ||
    !/^[0-9a-f]{24}$/iu.test(topic.id) ||
    !Number.isInteger(topic.version) ||
    topic.version < 0
  ) {
    throw new ApiError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Phản hồi chưa xác nhận được thao tác trên chủ đề.',
    });
  }
  return topic;
}

/** @param {{initialItem?: TopicContentItem, reload?: () => void, reloading?: boolean}} props */
export function TopicDraftEditor({ initialItem, reload, reloading = false }) {
  const navigate = useNavigate();
  const [item, setItem] = useState(initialItem);
  const [fields, setFields] = useState(() => readDraftFields(initialItem));
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [uncertainCreate, setUncertainCreate] = useState(false);
  const [fieldErrors, setFieldErrors] = useState(
    /** @type {Record<string, string>} */ ({}),
  );
  /** @param {unknown} error */
  const keepCreateIntent = (error) =>
    !item && (uncertainCreate || isAmbiguousWrite(error));
  const { write, pending, error } = useLibraryWrite(keepCreateIntent);
  const fieldsLocked = pending || reloading || uncertainCreate;
  const dirty =
    JSON.stringify(fields) !== JSON.stringify(readDraftFields(item));
  const hasDraft = Boolean(item?.draftPayload);
  const canSave = !hasDraft || dirty;
  const canPublish = hasDraft && !dirty;

  /** @param {'save'|'publish'} action */
  function submit(action) {
    if (conflict || reloading) return;
    if (action === 'publish' && !canPublish) return;
    if (action === 'save' && !canSave) return;

    const draftPayload = makeDraftPayload(fields, editablePayload(item));
    const itemPath = item
      ? contentPath + '/' + encodeURIComponent(item.id)
      : contentPath;
    const path = action === 'publish' ? itemPath + '/publish' : itemPath;
    const body =
      action === 'publish'
        ? { expectedVersion: item?.version }
        : item
          ? { expectedVersion: item.version, draftPayload }
          : { kind: 'deck', draftPayload };

    setNotice('');
    setFieldErrors({});
    void write(
      JSON.stringify([action, path, body]),
      async (options) => {
        try {
          const response =
            action === 'save' && item
              ? await api.patch(path, body, options)
              : await api.post(path, body, options);
          ensureLibraryIdentity(response.epoch);
          options.signal.throwIfAborted();
          const updated = readUpdatedTopic(response.data);
          if (!item) {
            await navigate(topicsPath + '/' + encodeURIComponent(updated.id), {
              replace: true,
            });
            return;
          }
          setItem(updated);
          setFields(readDraftFields(updated));
          setNotice(
            action === 'publish' ? 'Đã xuất bản chủ đề.' : 'Đã lưu bản nháp.',
          );
        } catch (err) {
          if (!options.signal.aborted) {
            if (err instanceof ApiError) setFieldErrors(err.getFieldErrors());
            if (keepCreateIntent(err)) setUncertainCreate(true);
          }
          throw err;
        }
      },
      () => setConflict(true),
    );
  }

  return (
    <div className="ck-admin-topics">
      <div className="ck-admin-topics__toolbar">
        <Link to={topicsPath} className="ck-admin-topics__back">
          Danh sách chủ đề
        </Link>
        <h2>{item ? 'Chỉnh sửa chủ đề' : 'Tạo chủ đề'}</h2>
      </div>
      <form
        className="ck-admin-topics__form ck-card"
        onSubmit={(event) => {
          event.preventDefault();
          submit('save');
        }}
      >
        <fieldset className="ck-admin-topics__fields" disabled={fieldsLocked}>
          <Input
            label="Tên chủ đề"
            required
            value={fields.title}
            error={fieldErrors['draftPayload.title']}
            onChange={(event) =>
              setFields({ ...fields, title: event.target.value })
            }
          />
          <Input
            label="Mã chủ đề"
            required
            value={fields.topicKey}
            error={fieldErrors['draftPayload.topicKey']}
            onChange={(event) =>
              setFields({ ...fields, topicKey: event.target.value })
            }
          />
          <Select
            label="Cấp độ"
            required
            value={fields.level}
            error={fieldErrors['draftPayload.level']}
            onChange={(event) =>
              setFields({ ...fields, level: event.target.value })
            }
          >
            {levels.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </Select>
          <DraftTextarea
            className="ck-admin-topics__description"
            label="Mô tả"
            required
            value={fields.description}
            error={fieldErrors['draftPayload.description']}
            onChange={(description) => setFields({ ...fields, description })}
          />
        </fieldset>

        <LandmarkPicker
          topic={{
            id: item?.id,
            title: fields.title,
            topicKey: fields.topicKey,
            description: fields.description,
          }}
          value={fields.landmarkAssetId}
          onChange={(landmarkAssetId) =>
            setFields({ ...fields, landmarkAssetId })
          }
          disabled={fieldsLocked}
        />
        <details className="ck-admin-topics__references">
          <summary>Tham chiếu học liệu</summary>
          <p>Mỗi dòng một ID phiên bản.</p>
          <fieldset className="ck-admin-topics__fields" disabled={fieldsLocked}>
            {referenceFields.map(({ name, label }) => (
              <DraftTextarea
                key={name}
                label={label}
                value={fields.references[name] ?? ''}
                error={fieldErrors['draftPayload.' + name]}
                onChange={(value) =>
                  setFields({
                    ...fields,
                    references: { ...fields.references, [name]: value },
                  })
                }
              />
            ))}
          </fieldset>
        </details>

        {error ? (
          <div role="alert" className="ck-admin-topics__error">
            <p>
              {conflict
                ? 'Chủ đề đã thay đổi. Tải bản mới để tiếp tục chỉnh sửa.'
                : error}
            </p>
            {Object.keys(fieldErrors).length ? (
              <ul>
                {Object.entries(fieldErrors).map(([path, message]) => (
                  <li key={path}>{message}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {notice ? <p role="status">{notice}</p> : null}
        <div className="ck-admin-topics__actions">
          <Button
            variant="primary"
            type="submit"
            loading={pending}
            disabled={conflict || reloading || !canSave}
          >
            {uncertainCreate ? 'Thử lưu lại' : 'Lưu bản nháp'}
          </Button>
          {item ? (
            <Button
              disabled={!canPublish || pending || reloading || conflict}
              onClick={() => submit('publish')}
            >
              Xuất bản
            </Button>
          ) : null}
          {conflict && reload ? (
            <Button loading={reloading} onClick={reload}>
              Tải bản mới
            </Button>
          ) : null}
        </div>
        {item && !canPublish && !conflict ? (
          <p className="ck-field__message">Lưu bản nháp trước khi xuất bản.</p>
        ) : null}
      </form>
    </div>
  );
}

/** @param {{className?:string,label:string,required?:boolean,value:string,error?:string,onChange:(value:string)=>void}} props */
function DraftTextarea({ className, label, required, value, error, onChange }) {
  const id = useId();
  return (
    <FormField
      className={className}
      label={label}
      htmlFor={id}
      required={required}
      error={error}
    >
      <textarea
        id={id}
        className="ck-input"
        rows={3}
        required={required}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + '-error' : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </FormField>
  );
}
