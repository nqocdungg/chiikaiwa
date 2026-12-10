import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Icon } from '../../../components/ui/controls.jsx';
import { FormField, Input } from '../../../components/ui/forms.jsx';
import { Badge } from '../../../components/ui/surfaces.jsx';
import { getIdentityEpoch } from '../../../services/cache.js';
import {
  KIND_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  collectPublishableReferences,
  formatAdminContentError,
  resolveContentTitle,
} from '../admin-content-api.js';

/**
 * Reusable reference picker for child publishedVersionIds (`scenarioVersionIds`,
 * `knowledgeVersionIds`, `questionVersionIds`) per 06 §7.2.
 * Supports picking published/hidden revisions from `/admin/content?kind=...` and
 * manually entering a 24-hex ObjectId without discarding invalid input on server errors.
 *
 * @param {{
 *   kind: import('../admin-content-api.js').ContentKind,
 *   label: string,
 *   helperText?: string,
 *   value: string[],
 *   onChange: (nextIds: string[]) => void,
 *   basePath: string,
 *   fieldErrors?: Record<string, string>,
 *   minPublishCount?: number,
 *   disabled?: boolean,
 *   onAuthOrPermissionError?: (err: unknown) => boolean,
 * }} props
 */
export function VersionReferencePicker({
  kind,
  label,
  helperText,
  value,
  onChange,
  basePath,
  fieldErrors = {},
  minPublishCount = 0,
  disabled = false,
  onAuthOrPermissionError,
}) {
  const inputId = useId();
  const manualId = useId();
  const authErrorHandlerRef = useRef(onAuthOrPermissionError);
  useEffect(() => {
    authErrorHandlerRef.current = onAuthOrPermissionError;
  }, [onAuthOrPermissionError]);
  const [options, setOptions] = useState(
    /** @type {import('../admin-content-api.js').ContentItem[]} */ ([]),
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(
    /** @type {string | null} */ (null),
  );
  const [reloadCount, setReloadCount] = useState(0);
  const [query, setQuery] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState(
    /** @type {string | null} */ (null),
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const startEpoch = getIdentityEpoch();

    const loadReferences = async () => {
      if (!active) return;
      setLoading(true);
      setLoadError(null);

      try {
        const list = await collectPublishableReferences(kind, {
          signal: controller.signal,
        });
        if (!active || startEpoch !== getIdentityEpoch()) return;
        setOptions(list);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!active || startEpoch !== getIdentityEpoch()) return;
        if (authErrorHandlerRef.current?.(err)) return;
        const formatted = formatAdminContentError(
          err,
          `Không tải được danh sách ${KIND_LABELS[kind] ?? kind} đã xuất bản.`,
        );
        setLoadError(formatted.message);
      } finally {
        if (active && startEpoch === getIdentityEpoch()) {
          setLoading(false);
        }
      }
    };

    queueMicrotask(() => {
      if (active) void loadReferences();
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [kind, reloadCount]);

  const byPublishedVersionId = useMemo(() => {
    /** @type {Map<string, import('../admin-content-api.js').ContentItem>} */
    const map = new Map();
    for (const item of options) {
      if (item.publishedVersionId) {
        map.set(item.publishedVersionId.toLowerCase(), item);
      }
    }
    return map;
  }, [options]);

  const selectedLowerSet = useMemo(
    () => new Set(value.map((id) => String(id).toLowerCase())),
    [value],
  );

  const normalizedQuery = query.trim().normalize('NFC').toLowerCase();
  const availableOptions = useMemo(() => {
    return options.filter((item) => {
      if (!item.publishedVersionId) return false;
      if (selectedLowerSet.has(item.publishedVersionId.toLowerCase())) {
        return false;
      }
      if (!normalizedQuery) return true;
      const title = resolveContentTitle(item).normalize('NFC').toLowerCase();
      return (
        title.includes(normalizedQuery) ||
        item.publishedVersionId.toLowerCase().includes(normalizedQuery) ||
        item.id.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [normalizedQuery, options, selectedLowerSet]);

  const handleAdd = useCallback(
    (/** @type {string} */ versionId) => {
      const normalized = versionId.trim();
      if (!normalized) return;
      if (selectedLowerSet.has(normalized.toLowerCase())) {
        setManualError('Phiên bản này đã có trong danh sách đã chọn.');
        return;
      }
      setManualError(null);
      onChange([...value, normalized]);
    },
    [onChange, selectedLowerSet, value],
  );

  const handleRemove = (/** @type {number} */ index) => {
    onChange(value.filter((_, idx) => idx !== index));
  };

  const groupError = fieldErrors[basePath];
  const scenarioChildErrors = Object.entries(fieldErrors).filter(
    ([path]) =>
      kind === 'scenario' &&
      path.startsWith('scenario[') &&
      path.includes('VersionIds'),
  );

  return (
    <FormField
      label={label}
      htmlFor={inputId}
      helperText={helperText}
      error={groupError}
    >
      <div className="ck-admin-picker">
        <div className="ck-admin-meta-bar">
          <Badge tone="accent">Đã chọn: {value.length}</Badge>
          {minPublishCount > 0 ? (
            <Badge
              tone={value.length >= minPublishCount ? 'success' : 'warning'}
            >
              Ngưỡng xuất bản: tối thiểu {minPublishCount}{' '}
              {KIND_LABELS[kind]?.toLowerCase() ?? kind}
            </Badge>
          ) : null}
        </div>

        {value.length > 0 ? (
          <div
            className="ck-admin-picker__selected"
            aria-label={`Danh sách ${label} đã chọn`}
          >
            {value.map((versionId, index) => {
              const matched = byPublishedVersionId.get(
                String(versionId).toLowerCase(),
              );
              const itemError = fieldErrors[`${basePath}[${index}]`];
              return (
                <div
                  key={`${versionId}-${index}`}
                  className="ck-admin-picker__row"
                >
                  <div className="ck-admin-picker__row-main">
                    <div className="ck-admin-item-title">
                      {matched
                        ? `Tên bản nháp: ${resolveContentTitle(matched)}`
                        : `${KIND_LABELS[kind] ?? kind} (chưa đối chiếu được từ danh sách)`}
                    </div>
                    <div className="ck-admin-item-sub ck-admin-mono">
                      versionId: {versionId}
                      {matched
                        ? ` · ${STATUS_LABELS[matched.status] ?? matched.status} (rev ${matched.latestRevision})`
                        : ''}
                    </div>
                    {itemError ? (
                      <p className="ck-field__message ck-field__message--error">
                        {itemError}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={disabled}
                    aria-label={`Bỏ tham chiếu ${versionId}`}
                    onClick={() => handleRemove(index)}
                  >
                    <Icon name="close" size={16} /> Bỏ
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="ck-field__message">
            Chưa chọn {KIND_LABELS[kind]?.toLowerCase() ?? kind} nào.
          </p>
        )}

        {scenarioChildErrors.length > 0 ? (
          <div className="ck-admin-alert ck-admin-alert--error" role="alert">
            {scenarioChildErrors.map(([path, message]) => (
              <div key={path}>{message}</div>
            ))}
          </div>
        ) : null}

        <Input
          id={inputId}
          label={`Tìm ${KIND_LABELS[kind]?.toLowerCase() ?? kind} đã xuất bản để thêm`}
          type="search"
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nhập tên bản nháp, mã học liệu hoặc versionId..."
        />

        {loading ? (
          <p className="ck-field__message" role="status">
            Đang tải danh sách {KIND_LABELS[kind]?.toLowerCase() ?? kind} đã
            xuất bản...
          </p>
        ) : loadError ? (
          <div className="ck-admin-alert ck-admin-alert--error" role="alert">
            <span>{loadError}</span>
            <div>
              <Button
                variant="secondary"
                size="compact"
                onClick={() => setReloadCount((c) => c + 1)}
              >
                Thử tải lại
              </Button>
            </div>
          </div>
        ) : availableOptions.length === 0 ? (
          <p className="ck-field__message">
            {options.length === 0
              ? `Chưa có ${KIND_LABELS[kind]?.toLowerCase() ?? kind} nào được xuất bản. Hãy tạo và xuất bản mục con trước khi gắn vào đây.`
              : 'Không còn mục phù hợp chưa chọn.'}
          </p>
        ) : (
          <div className="ck-admin-picker__options">
            {availableOptions.slice(0, 8).map((item) => (
              <div key={item.id} className="ck-admin-picker__row">
                <div className="ck-admin-picker__row-main">
                  <div className="ck-admin-item-title">
                    Tên bản nháp: {resolveContentTitle(item)}
                  </div>
                  <div className="ck-admin-item-sub ck-admin-mono">
                    versionId: {item.publishedVersionId} · rev{' '}
                    {item.latestRevision}
                  </div>
                </div>
                <Badge tone={STATUS_TONES[item.status] ?? 'neutral'}>
                  {STATUS_LABELS[item.status] ?? item.status}
                </Badge>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={disabled}
                  onClick={() =>
                    item.publishedVersionId &&
                    handleAdd(item.publishedVersionId)
                  }
                >
                  Thêm
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="ck-admin-picker__manual">
          <Input
            id={manualId}
            label="Hoặc nhập/dán versionId thủ công"
            value={manualInput}
            disabled={disabled}
            error={manualError ?? undefined}
            onChange={(event) => {
              setManualInput(event.target.value);
              if (manualError) setManualError(null);
            }}
            placeholder="ObjectId 24 ký tự hex (content_versions._id)"
          />
          <Button
            variant="secondary"
            size="compact"
            disabled={disabled || !manualInput.trim()}
            onClick={() => {
              const trimmed = manualInput.trim();
              if (!trimmed) return;
              if (selectedLowerSet.has(trimmed.toLowerCase())) {
                setManualError('Phiên bản này đã có trong danh sách đã chọn.');
                return;
              }
              handleAdd(trimmed);
              setManualInput('');
            }}
          >
            Gắn ID
          </Button>
        </div>
      </div>
    </FormField>
  );
}
