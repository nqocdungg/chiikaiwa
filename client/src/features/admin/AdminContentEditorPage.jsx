import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { Badge, Card } from '../../components/ui/surfaces.jsx';
import { createIdempotencyKey } from '../../services/api-client.js';
import { getIdentityEpoch } from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';
import { useAuth } from '../auth/use-auth.js';
import {
  CONTENT_KINDS,
  KIND_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  createAdminDraft,
  formatAdminContentError,
  getAdminContentDetail,
  hideAdminContent,
  publishAdminContent,
  resolveContentTitle,
  updateAdminDraft,
} from './admin-content-api.js';
import {
  buildDraftPayload,
  createEmptyDraftForm,
  hydrateDraftForm,
  validateDraftFormClient,
} from './admin-content-validation.js';
import { DeckFormSection } from './components/DeckFormSection.jsx';
import { KnowledgeFormSection } from './components/KnowledgeFormSection.jsx';
import { QuestionFormSection } from './components/QuestionFormSection.jsx';
import { ScenarioFormSection } from './components/ScenarioFormSection.jsx';

const SESSION_EXPIRED_NOTICE =
  'Phiên đăng nhập đã hết hạn hoặc không còn hiệu lực. Vui lòng đăng nhập lại.';

const KIND_DESCRIPTIONS = {
  deck: 'Gồm tên bộ, mã chủ đề, trình độ N5–N1, mô tả và danh sách tình huống/học liệu.',
  scenario:
    'Gồm bối cảnh, mục tiêu giao tiếp, hai vai A/B, gợi ý và câu hỏi quiz.',
  knowledge:
    'Từ vựng hoặc mẫu câu kèm cách đọc, giải nghĩa và ví dụ Nhật–Việt.',
  question:
    'Câu hỏi trắc nghiệm hoặc điền ngắn kèm đáp án chuẩn và giải thích.',
};

/**
 * SC-19 Admin content editor supporting draft creation, draft updates (OCC expectedVersion),
 * publishing immutable revisions, hiding content, and conflict/validation recovery
 * (04 SC-19, UF-12, 06 §7, 07 §10).
 */
export function AdminContentEditorPage() {
  const { id: routeId } = useParams();
  const isNewMode = !routeId;
  const location = useLocation();
  const navigate = useNavigate();
  const listReturn = {
    pathname: '/admin/content',
    search: location.state?.listSearch ?? '',
  };
  const listState = {
    contentCursors: location.state?.contentCursors,
    contentSearch: location.state?.contentSearch,
  };
  const auth = useAuth();
  const isMountedRef = useRef(true);

  const locationState =
    /** @type {{ notice?: string } | null} */ (location.state) ?? null;

  const [item, setItem] = useState(
    /** @type {import('./admin-content-api.js').ContentItem | null} */ (null),
  );
  const [selectedKind, setSelectedKind] = useState(
    /** @type {import('./admin-content-api.js').ContentKind} */ ('deck'),
  );
  const [formState, setFormState] = useState(() =>
    createEmptyDraftForm('deck'),
  );
  const [baselineJson, setBaselineJson] = useState(() =>
    JSON.stringify(buildDraftPayload('deck', createEmptyDraftForm('deck'))),
  );

  const [loading, setLoading] = useState(!isNewMode);
  const [loadError, setLoadError] = useState(
    /** @type {string | null} */ (null),
  );
  const [reloadToken, setReloadToken] = useState(0);

  const [fieldErrors, setFieldErrors] = useState(
    /** @type {Record<string, string>} */ ({}),
  );
  const [bannerError, setBannerError] = useState(
    /** @type {{ action: 'save' | 'publish' | 'hide', message: string, retryable: boolean, details: Array<{ path: string, code: string, message: string }> } | null} */ (
      null
    ),
  );
  const [conflictState, setConflictState] = useState(
    /** @type {{ message: string, currentVersion: number | null } | null} */ (
      null
    ),
  );
  const [localEdits, setLocalEdits] = useState(
    /** @type {Record<string, any> | null} */ (null),
  );
  const [successNotice, setSuccessNotice] = useState(
    /** @type {string | null} */ (locationState?.notice ?? null),
  );
  const routeIdentity = isNewMode ? 'new' : routeId;
  const [previousRouteIdentity, setPreviousRouteIdentity] =
    useState(routeIdentity);
  const [previousRouteKey, setPreviousRouteKey] = useState(location.key);

  if (routeIdentity !== previousRouteIdentity) {
    setPreviousRouteIdentity(routeIdentity);
    setLocalEdits(null);
    const empty = createEmptyDraftForm('deck');
    setItem(null);
    setSelectedKind('deck');
    setFormState(empty);
    setBaselineJson(JSON.stringify(buildDraftPayload('deck', empty)));
    setLoading(!isNewMode);
    setLoadError(null);
    setFieldErrors({});
    setBannerError(null);
    setConflictState(null);
  }

  if (location.key !== previousRouteKey) {
    setPreviousRouteKey(location.key);
    setSuccessNotice(locationState?.notice ?? null);
  }

  const [pendingAction, setPendingAction] = useState(
    /** @type {'save' | 'publish' | 'hide' | null} */ (null),
  );
  const [confirmAction, setConfirmAction] = useState(
    /** @type {'publish' | 'hide' | null} */ (null),
  );
  const pendingRef = useRef(false);
  const intentRef = useRef(
    /** @type {{ signature: string, idempotencyKey: string | null }} */ ({
      signature: '',
      idempotencyKey: null,
    }),
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleAuthOrPermissionError = useCallback(
    (/** @type {unknown} */ err) => {
      if (!(err instanceof ApiError)) return false;
      if (err.isAuthRequired()) {
        auth.invalidateSession?.(SESSION_EXPIRED_NOTICE);
        navigate('/login', { replace: true });
        return true;
      }
      if (err.code === 'ACCOUNT_LOCKED') {
        auth.updateUser?.({ status: 'locked' });
        return false;
      }
      if (err.isForbidden() && err.code !== 'CSRF_INVALID') {
        navigate('/home', { replace: true });
        return true;
      }
      return false;
    },
    [auth, navigate],
  );

  const applyLoadedItem = useCallback(
    (/** @type {import('./admin-content-api.js').ContentItem} */ loaded) => {
      const hydrated = hydrateDraftForm(
        loaded.kind,
        loaded.draftPayload ?? loaded.publishedPayload,
      );
      setItem(loaded);
      setSelectedKind(loaded.kind);
      setFormState(hydrated);
      setBaselineJson(JSON.stringify(buildDraftPayload(loaded.kind, hydrated)));
      setLoadError(null);
      setFieldErrors({});
      setBannerError(null);
      setConflictState(null);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const startEpoch = getIdentityEpoch();
    intentRef.current = { signature: '', idempotencyKey: null };

    if (isNewMode) {
      queueMicrotask(() => {
        if (!active || startEpoch !== getIdentityEpoch()) return;
        const empty = createEmptyDraftForm('deck');
        setItem(null);
        setSelectedKind('deck');
        setFormState(empty);
        setBaselineJson(JSON.stringify(buildDraftPayload('deck', empty)));
        setLoading(false);
        setLoadError(null);
        setFieldErrors({});
        setBannerError(null);
        setConflictState(null);
        intentRef.current = { signature: '', idempotencyKey: null };
      });
      return () => {
        active = false;
      };
    }

    const loadDetail = async () => {
      if (!active) return;
      setLoading(true);
      setLoadError(null);
      try {
        const res = await getAdminContentDetail(routeId, {
          signal: controller.signal,
        });
        if (!active || startEpoch !== getIdentityEpoch()) return;
        applyLoadedItem(res.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!active || startEpoch !== getIdentityEpoch()) return;
        if (handleAuthOrPermissionError(err)) return;
        const formatted = formatAdminContentError(
          err,
          'Không thể tải chi tiết học liệu. Vui lòng thử lại.',
        );
        setLoadError(formatted.message);
      } finally {
        if (active && startEpoch === getIdentityEpoch()) {
          setLoading(false);
        }
      }
    };

    queueMicrotask(() => {
      if (active) void loadDetail();
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    applyLoadedItem,
    handleAuthOrPermissionError,
    isNewMode,
    reloadToken,
    routeId,
  ]);

  const activeKind = item?.kind ?? selectedKind;
  const serializedCurrent = useMemo(
    () => JSON.stringify(buildDraftPayload(activeKind, formState)),
    [activeKind, formState],
  );
  const hasUnsavedChanges = isNewMode
    ? true
    : serializedCurrent !== baselineJson;

  const updateForm = (
    /** @type {(prev: Record<string, any>) => Record<string, any>} */ updater,
    /** @type {string | undefined} */ clearErrorPath = undefined,
  ) => {
    setFormState((prev) => updater(prev));
    if (clearErrorPath) {
      setFieldErrors((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        /** @type {Record<string, string>} */
        const next = {};
        let changed = false;
        const dotPrefix = `${clearErrorPath}.`;
        const bracketPrefix = `${clearErrorPath}[`;
        for (const key of keys) {
          const matchesTarget =
            key === clearErrorPath ||
            key.startsWith(dotPrefix) ||
            key.startsWith(bracketPrefix) ||
            (clearErrorPath === 'draftPayload.scenarioVersionIds' &&
              key.startsWith('scenario['));
          if (matchesTarget) {
            changed = true;
          } else {
            next[key] = prev[key];
          }
        }
        return changed ? next : prev;
      });
    }
    if (successNotice) setSuccessNotice(null);
  };

  const handleSelectKind = (
    /** @type {import('./admin-content-api.js').ContentKind} */ nextKind,
  ) => {
    if (!isNewMode || pendingRef.current || nextKind === selectedKind) return;
    const nextForm = createEmptyDraftForm(nextKind);
    setSelectedKind(nextKind);
    setFormState(nextForm);
    setBaselineJson(JSON.stringify(buildDraftPayload(nextKind, nextForm)));
    setFieldErrors({});
    setBannerError(null);
    setSuccessNotice(null);
    intentRef.current = { signature: '', idempotencyKey: null };
  };

  const getStableIdempotencyKey = (/** @type {string} */ signature) => {
    if (
      intentRef.current.signature === signature &&
      intentRef.current.idempotencyKey
    ) {
      return intentRef.current.idempotencyKey;
    }
    const key = createIdempotencyKey();
    intentRef.current = { signature, idempotencyKey: key };
    return key;
  };

  const rememberLocalEdits = () => {
    if (!item || !hasUnsavedChanges) return;
    const original = hydrateDraftForm(
      item.kind,
      item.draftPayload ?? item.publishedPayload,
    );
    const changed = Object.entries(formState).filter(
      ([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(original[field]),
    );
    setLocalEdits(Object.fromEntries(changed));
  };

  const handleSaveDraft = async () => {
    if (pendingRef.current || conflictState || localEdits) return;

    const draftPayload = buildDraftPayload(activeKind, formState);
    const clientErrors = validateDraftFormClient(activeKind, draftPayload);
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setBannerError({
        action: 'save',
        message: 'Vui lòng hoàn thiện các trường bắt buộc trước khi lưu nháp.',
        retryable: false,
        details: Object.entries(clientErrors).map(([path, message]) => ({
          path,
          code: 'VALIDATION_FAILED',
          message,
        })),
      });
      setSuccessNotice(null);
      return;
    }

    const signature = isNewMode
      ? `create:${activeKind}:${JSON.stringify(draftPayload)}`
      : `patch:${item?.id}:${item?.version}:${JSON.stringify(draftPayload)}`;
    const idempotencyKey = getStableIdempotencyKey(signature);
    const startEpoch = getIdentityEpoch();

    pendingRef.current = true;
    setPendingAction('save');
    setFieldErrors({});
    setBannerError(null);
    setSuccessNotice(null);

    try {
      if (isNewMode) {
        const res = await createAdminDraft(
          { kind: activeKind, draftPayload },
          { idempotencyKey },
        );
        if (!isMountedRef.current || startEpoch !== getIdentityEpoch()) return;
        intentRef.current = { signature: '', idempotencyKey: null };
        navigate(`/admin/content/${encodeURIComponent(res.data.id)}`, {
          replace: true,
          state: { notice: 'Đã tạo bản nháp học liệu mới.' },
        });
      } else if (item) {
        const res = await updateAdminDraft(
          item.id,
          { expectedVersion: item.version, draftPayload },
          { idempotencyKey },
        );
        if (!isMountedRef.current || startEpoch !== getIdentityEpoch()) return;
        intentRef.current = { signature: '', idempotencyKey: null };
        applyLoadedItem(res.data);
        setSuccessNotice(
          res.data.publishedVersionId
            ? `Đã lưu bản nháp ở v${res.data.version}. Bản đã xuất bản hiện hành (rev ${res.data.latestRevision}) của người học vẫn được giữ nguyên cho tới khi bạn bấm Xuất bản lại.`
            : `Đã lưu bản nháp thành công (v${res.data.version}).`,
        );
      }
    } catch (err) {
      if (!isMountedRef.current || startEpoch !== getIdentityEpoch()) return;
      if (handleAuthOrPermissionError(err)) return;

      const formatted = formatAdminContentError(
        err,
        'Chưa lưu được bản nháp. Vui lòng thử lại.',
      );
      if (!formatted.retryable) {
        intentRef.current = { signature: '', idempotencyKey: null };
      }

      if (formatted.isConflict) {
        rememberLocalEdits();
        setConflictState({
          message: formatted.message,
          currentVersion: formatted.currentVersion,
        });
      } else {
        setFieldErrors(formatted.fieldErrors);
        setBannerError({
          action: 'save',
          message: formatted.message,
          retryable: formatted.retryable,
          details: formatted.fieldDetails,
        });
      }
    } finally {
      pendingRef.current = false;
      if (isMountedRef.current && startEpoch === getIdentityEpoch()) {
        setPendingAction(null);
      }
    }
  };

  const runPublishOrHide = async (/** @type {'publish' | 'hide'} */ action) => {
    if (!item || pendingRef.current || conflictState || localEdits) return;

    const signature = `${action}:${item.id}:${item.version}`;
    const idempotencyKey = getStableIdempotencyKey(signature);
    const startEpoch = getIdentityEpoch();

    pendingRef.current = true;
    setPendingAction(action);
    setBannerError(null);
    setFieldErrors({});
    setSuccessNotice(null);

    try {
      const res =
        action === 'publish'
          ? await publishAdminContent(
              item.id,
              { expectedVersion: item.version },
              { idempotencyKey },
            )
          : await hideAdminContent(
              item.id,
              { expectedVersion: item.version },
              { idempotencyKey },
            );

      if (!isMountedRef.current || startEpoch !== getIdentityEpoch()) return;
      intentRef.current = { signature: '', idempotencyKey: null };
      setConfirmAction(null);
      if (action === 'hide' && hasUnsavedChanges) {
        setItem(res.data);
        setLoadError(null);
        setFieldErrors({});
        setBannerError(null);
        setConflictState(null);
      } else {
        applyLoadedItem(res.data);
      }
      setSuccessNotice(
        action === 'publish'
          ? `Đã xuất bản học liệu thành công (revision ${res.data.latestRevision}, v${res.data.version}).`
          : `Đã ẩn học liệu (v${res.data.version}). Người học không còn chọn mới được, nhưng các phiên/mục đã lưu/lịch sử quiz trước đó vẫn giữ nguyên bản đã xuất bản.${hasUnsavedChanges ? ' Các chỉnh sửa nháp chưa lưu trên màn hình vẫn được giữ nguyên.' : ''}`,
      );
    } catch (err) {
      if (!isMountedRef.current || startEpoch !== getIdentityEpoch()) return;
      if (handleAuthOrPermissionError(err)) return;

      const formatted = formatAdminContentError(
        err,
        action === 'publish'
          ? 'Chưa xuất bản được học liệu. Vui lòng kiểm tra lại.'
          : 'Chưa ẩn được học liệu. Vui lòng thử lại.',
      );
      if (!formatted.retryable) {
        intentRef.current = { signature: '', idempotencyKey: null };
      }

      setConfirmAction(null);
      if (formatted.isConflict) {
        rememberLocalEdits();
        setConflictState({
          message: formatted.message,
          currentVersion: formatted.currentVersion,
        });
      } else {
        setFieldErrors(formatted.fieldErrors);
        setBannerError({
          action,
          message: formatted.message,
          retryable: formatted.retryable,
          details: formatted.fieldDetails,
        });
      }
    } finally {
      pendingRef.current = false;
      if (isMountedRef.current && startEpoch === getIdentityEpoch()) {
        setPendingAction(null);
      }
    }
  };

  if (loading) {
    return (
      <Card>
        <div className="ck-admin-state" role="status" aria-live="polite">
          Đang tải dữ liệu học liệu...
        </div>
      </Card>
    );
  }

  if (loadError && !isNewMode && !item) {
    return (
      <section className="ck-admin-section">
        <Link to={listReturn} state={listState} className="ck-admin-back-link">
          ← Quay lại danh sách
        </Link>
        <Card>
          <div className="ck-admin-state" role="alert">
            <p className="ck-field__message--error">{loadError}</p>
            <Button
              variant="secondary"
              size="compact"
              onClick={() => setReloadToken((c) => c + 1)}
            >
              Thử lại
            </Button>
          </div>
        </Card>
      </section>
    );
  }

  const isBusy = pendingAction !== null;
  const controlsDisabled = isBusy || Boolean(conflictState || localEdits);

  return (
    <section
      aria-labelledby="admin-editor-heading"
      className="ck-admin-section"
    >
      <div>
        <Link to={listReturn} state={listState} className="ck-admin-back-link">
          ← Quay lại danh sách
        </Link>
      </div>

      <header className="ck-admin-page-head">
        <div>
          <p className="ck-admin-eyebrow">Quản lý nội dung</p>
          <h1 id="admin-editor-heading" className="ck-admin-title">
            {isNewMode
              ? 'Tạo nháp học liệu mới'
              : `Chỉnh sửa ${KIND_LABELS[activeKind]?.toLowerCase() ?? 'học liệu'}`}
          </h1>
          <p className="ck-admin-subtitle">
            {isNewMode
              ? KIND_DESCRIPTIONS[activeKind]
              : `${resolveContentTitle(item)} · ${KIND_DESCRIPTIONS[activeKind] ?? ''}`}
          </p>
        </div>

        <div className="ck-admin-meta-bar">
          <Badge tone="accent">{KIND_LABELS[activeKind]}</Badge>
          {item ? (
            <>
              <Badge tone={STATUS_TONES[item.status] ?? 'neutral'}>
                {STATUS_LABELS[item.status] ?? item.status}
              </Badge>
              <Badge>Phiên bản dữ liệu: v{item.version}</Badge>
              <Badge>
                {item.latestRevision > 0
                  ? `Revision đã xuất bản: rev ${item.latestRevision}`
                  : 'Chưa có bản xuất bản'}
              </Badge>
            </>
          ) : null}
        </div>
      </header>

      {item?.publishedVersionId ? (
        <div className="ck-admin-alert ck-admin-alert--info" role="status">
          <div>
            Bản xuất bản đang áp dụng cho người học:{' '}
            <span className="ck-admin-mono">{item.publishedVersionId}</span>{' '}
            (rev {item.latestRevision}). Sửa và lưu nháp sẽ không tự thay đổi
            bản đang phát hành cho đến khi bạn xác nhận{' '}
            <strong>Xuất bản lại</strong>.
          </div>
        </div>
      ) : null}

      {successNotice ? (
        <div className="ck-admin-alert ck-admin-alert--success" role="status">
          {successNotice}
        </div>
      ) : null}

      {loadError ? (
        <div className="ck-admin-alert ck-admin-alert--error" role="alert">
          <strong>{loadError}</strong>
          <div>
            <Button
              variant="secondary"
              size="compact"
              onClick={() => setReloadToken((c) => c + 1)}
            >
              Thử tải lại
            </Button>
          </div>
        </div>
      ) : null}

      {localEdits && !conflictState ? (
        <div className="ck-admin-alert ck-admin-alert--warning">
          <p>
            Đã tải bản mới nhất. Bạn có thể áp dụng lại các trường đã sửa bên
            dưới hoặc giữ giá trị đang hiển thị trên biểu mẫu.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {JSON.stringify(localEdits, null, 2)}
          </pre>
          <Button
            variant="secondary"
            disabled={isBusy}
            onClick={() => {
              setFormState((current) => ({ ...current, ...localEdits }));
              setLocalEdits(null);
            }}
          >
            Áp dụng lại phần vừa sửa
          </Button>
          <Button
            variant="ghost"
            disabled={isBusy}
            onClick={() => setLocalEdits(null)}
          >
            Bỏ phần sửa đã giữ
          </Button>
        </div>
      ) : null}

      {conflictState ? (
        <div className="ck-admin-alert ck-admin-alert--warning" role="alert">
          <strong>Xung đột phiên bản dữ liệu</strong>
          <p>{conflictState.message}</p>
          <p>
            Các chỉnh sửa bạn vừa nhập vẫn đang được giữ trên màn hình để đối
            chiếu. Bấm tải lại trạng thái mới nhất từ server trước khi tiếp tục
            lưu hoặc xuất bản.
          </p>
          <div>
            <Button
              variant="secondary"
              size="compact"
              onClick={() => {
                intentRef.current = { signature: '', idempotencyKey: null };
                setReloadToken((c) => c + 1);
              }}
            >
              Tải trạng thái mới nhất
            </Button>
          </div>
        </div>
      ) : null}

      {bannerError ? (
        <div className="ck-admin-alert ck-admin-alert--error" role="alert">
          <strong>{bannerError.message}</strong>
          {bannerError.details.length > 0 ? (
            <ul className="ck-admin-alert__list">
              {bannerError.details.map((detail, idx) => (
                <li key={`${detail.path}-${idx}`}>{detail.message}</li>
              ))}
            </ul>
          ) : null}
          {bannerError.retryable ? (
            <div>
              <Button
                variant="secondary"
                size="compact"
                disabled={controlsDisabled}
                onClick={() => {
                  if (pendingAction !== null) return;
                  if (bannerError.action === 'save') {
                    handleSaveDraft();
                  } else {
                    runPublishOrHide(bannerError.action);
                  }
                }}
              >
                Thử gửi lại với cùng khóa thao tác
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {isNewMode ? (
        <Card className="ck-admin-section">
          <div className="ck-admin-section__head">
            <span className="ck-admin-section__num" aria-hidden="true">
              00
            </span>
            <div>
              <h2 className="ck-admin-section__title">Chọn loại học liệu</h2>
              <p className="ck-admin-section__desc">
                Loại học liệu (`kind`) được cố định sau khi tạo bản nháp đầu
                tiên.
              </p>
            </div>
          </div>

          <div
            className="ck-admin-kind-grid"
            role="group"
            aria-label="Chọn loại học liệu"
          >
            {CONTENT_KINDS.map((kind) => (
              <Card
                key={kind}
                interactive
                selected={selectedKind === kind}
                disabled={isBusy}
                onClick={() => handleSelectKind(kind)}
              >
                <strong>{KIND_LABELS[kind]}</strong>
                <div className="ck-admin-item-sub">({kind})</div>
              </Card>
            ))}
          </div>
        </Card>
      ) : null}

      <form
        className="ck-admin-section"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          handleSaveDraft();
        }}
      >
        {activeKind === 'deck' ? (
          <DeckFormSection
            itemId={item?.id}
            form={formState}
            onChange={updateForm}
            fieldErrors={fieldErrors}
            disabled={controlsDisabled}
            onAuthOrPermissionError={handleAuthOrPermissionError}
          />
        ) : activeKind === 'scenario' ? (
          <ScenarioFormSection
            form={formState}
            onChange={updateForm}
            fieldErrors={fieldErrors}
            disabled={controlsDisabled}
            onAuthOrPermissionError={handleAuthOrPermissionError}
          />
        ) : activeKind === 'knowledge' ? (
          <KnowledgeFormSection
            form={formState}
            onChange={updateForm}
            fieldErrors={fieldErrors}
            disabled={controlsDisabled}
          />
        ) : (
          <QuestionFormSection
            form={formState}
            onChange={updateForm}
            fieldErrors={fieldErrors}
            disabled={controlsDisabled}
            onAuthOrPermissionError={handleAuthOrPermissionError}
          />
        )}

        <div className="ck-admin-actions-bar">
          <div>
            {!isNewMode && hasUnsavedChanges ? (
              <p className="ck-field__message">
                Đang có chỉnh sửa nháp chưa lưu — bấm <strong>Lưu nháp</strong>{' '}
                trước khi xuất bản.
              </p>
            ) : item ? (
              <p className="ck-field__message ck-admin-mono">ID: {item.id}</p>
            ) : (
              <p className="ck-field__message">
                Tạo mới ở trạng thái nháp; sau khi lưu có thể kiểm tra và xuất
                bản.
              </p>
            )}
          </div>

          <div className="ck-admin-actions-group">
            <Button
              type="submit"
              variant="primary"
              loading={pendingAction === 'save'}
              disabled={controlsDisabled}
            >
              <Icon name="check" size={18} />
              {isNewMode ? 'Tạo bản nháp' : 'Lưu nháp'}
            </Button>

            {item ? (
              <Button
                type="button"
                variant="secondary"
                loading={pendingAction === 'publish'}
                disabled={controlsDisabled || hasUnsavedChanges}
                onClick={() => setConfirmAction('publish')}
              >
                {item.latestRevision > 0 ? 'Xuất bản lại' : 'Xuất bản'}
              </Button>
            ) : null}

            {item && item.status === 'published' ? (
              <Button
                type="button"
                variant="danger"
                loading={pendingAction === 'hide'}
                disabled={controlsDisabled}
                onClick={() => setConfirmAction('hide')}
              >
                Ẩn học liệu
              </Button>
            ) : null}
          </div>
        </div>
      </form>

      <Dialog
        open={confirmAction !== null}
        onClose={() => {
          if (!pendingRef.current) setConfirmAction(null);
        }}
        closeDisabled={isBusy}
        title={
          confirmAction === 'publish'
            ? item?.latestRevision
              ? 'Xác nhận xuất bản revision mới?'
              : 'Xác nhận xuất bản học liệu?'
            : 'Xác nhận ẩn học liệu?'
        }
        description={
          confirmAction === 'publish'
            ? 'Hệ thống sẽ kiểm tra đầy đủ nội dung và liên kết tham chiếu trước khi tạo revision bất biến mới cho người học chọn mới.'
            : `Học liệu sẽ không xuất hiện trong danh sách chọn mới của người học, nhưng các phiên đang chạy, mục đã lưu và kết quả quiz trước đó vẫn giữ nguyên bản đã xuất bản.${hasUnsavedChanges ? ' Biểu mẫu đang có chỉnh sửa nháp chưa lưu; thao tác ẩn vẫn giữ nguyên các chỉnh sửa này để bạn tiếp tục lưu sau.' : ''}`
        }
        footer={
          <>
            <Button
              variant="secondary"
              disabled={isBusy}
              onClick={() => setConfirmAction(null)}
            >
              Hủy
            </Button>
            <Button
              variant={confirmAction === 'hide' ? 'danger' : 'primary'}
              loading={pendingAction === confirmAction}
              disabled={isBusy}
              onClick={() =>
                confirmAction ? runPublishOrHide(confirmAction) : undefined
              }
            >
              {confirmAction === 'publish'
                ? 'Xác nhận xuất bản'
                : 'Xác nhận ẩn'}
            </Button>
          </>
        }
      >
        <p>
          <strong>Học liệu:</strong> {resolveContentTitle(item)} (v
          {item?.version ?? 0})
        </p>
      </Dialog>
    </section>
  );
}
