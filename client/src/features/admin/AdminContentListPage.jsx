import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { Input, Select } from '../../components/ui/forms.jsx';
import { Badge, Card } from '../../components/ui/surfaces.jsx';
import { getIdentityEpoch } from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';
import { useAuth } from '../auth/use-auth.js';
import {
  ADMIN_CONTENT_PAGE_LIMIT,
  CONTENT_KINDS,
  CONTENT_LEVELS,
  CONTENT_STATUSES,
  KIND_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  buildAdminContentPath,
  formatAdminContentError,
  listAdminContent,
  resolveContentTitle,
} from './admin-content-api.js';

const SESSION_EXPIRED_NOTICE =
  'Phiên đăng nhập đã hết hạn hoặc không còn hiệu lực. Vui lòng đăng nhập lại.';

/** @param {string | null} value @param {readonly string[]} allowed */
function safeParam(value, allowed) {
  return value && allowed.includes(value) ? value : '';
}

/** @param {string | undefined} iso */
function formatDate(iso) {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

/**
 * SC-19 Admin content list, filter, and cursor pagination (04 SC-19, 07 §10).
 */
export function AdminContentListPage() {
  const location = useLocation();
  return <ContentList key={location.search} />;
}
function ContentList() {
  const location = useLocation();
  const tableStart = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [initialCursors] = useState(
    () => /** @type {string[]} */ (location.state?.contentCursors ?? []),
  );
  const [cursors, setCursors] = useState(initialCursors);
  const navigate = useNavigate();
  const auth = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const listController = useRef(/** @type {AbortController | null} */ (null));

  const kindFilter = safeParam(searchParams.get('kind'), CONTENT_KINDS);
  const statusFilter = safeParam(searchParams.get('status'), CONTENT_STATUSES);
  const rawLevelFilter = safeParam(searchParams.get('level'), CONTENT_LEVELS);
  const levelAllowed = !kindFilter || kindFilter === 'deck';
  const levelFilter = levelAllowed ? rawLevelFilter : '';
  const searchText = String(location.state?.contentSearch ?? '');
  const remember = (
    /** @type {string[]} */ stack,
    /** @type {string} */ search,
  ) =>
    navigate(location.pathname + location.search, {
      replace: true,
      preventScrollReset: true,
      state: { contentCursors: stack, contentSearch: search },
    });

  const [items, setItems] = useState(
    /** @type {import('./admin-content-api.js').ContentItem[]} */ ([]),
  );
  const [nextCursor, setNextCursor] = useState(
    /** @type {string | null} */ (null),
  );
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState(
    /** @type {string | null} */ (null),
  );
  const [loadMoreError, setLoadMoreError] = useState(
    /** @type {string | null} */ (null),
  );
  const [reloadToken, setReloadToken] = useState(0);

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

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    listController.current = controller;
    const startEpoch = getIdentityEpoch();

    const loadList = async () => {
      if (!active) return;
      setLoading(true);
      setLoadingMore(false);
      setListError(null);
      setLoadMoreError(null);

      try {
        const res = await listAdminContent({
          kind: kindFilter || undefined,
          status: statusFilter || undefined,
          level: levelFilter || undefined,
          limit: ADMIN_CONTENT_PAGE_LIMIT,
          cursor: initialCursors.at(-1),
          signal: controller.signal,
        });
        if (!active || startEpoch !== getIdentityEpoch()) return;
        setItems(res.data.items);
        setNextCursor(res.data.nextCursor);
        setListError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!active || startEpoch !== getIdentityEpoch()) return;
        if (handleAuthOrPermissionError(err)) return;
        const formatted = formatAdminContentError(
          err,
          'Không thể tải danh sách học liệu. Vui lòng thử lại.',
        );
        setListError(formatted.message);
      } finally {
        if (active && startEpoch === getIdentityEpoch()) {
          setLoading(false);
        }
      }
    };

    queueMicrotask(() => {
      if (active) void loadList();
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    handleAuthOrPermissionError,
    initialCursors,
    kindFilter,
    levelFilter,
    reloadToken,
    statusFilter,
  ]);

  const updateFilter = (
    /** @type {{ kind?: string, status?: string, level?: string }} */ patch,
  ) => {
    const nextKind = patch.kind !== undefined ? patch.kind : kindFilter;
    const nextStatus = patch.status !== undefined ? patch.status : statusFilter;
    const nextLevel =
      !nextKind || nextKind === 'deck'
        ? patch.level !== undefined
          ? patch.level
          : levelFilter
        : '';
    const query = buildAdminContentPath('', {
      kind: nextKind,
      status: nextStatus,
      level: nextLevel,
    });
    setSearchParams(query.startsWith('?') ? query.slice(1) : '');
  };

  const changePage = async (/** @type {string[]} */ target) => {
    const signal = listController.current?.signal;
    if (!signal || signal.aborted || loading || loadingMore) return;
    const startEpoch = getIdentityEpoch();
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const res = await listAdminContent({
        kind: kindFilter || undefined,
        status: statusFilter || undefined,
        level: levelFilter || undefined,
        limit: ADMIN_CONTENT_PAGE_LIMIT,
        cursor: target.at(-1),
        signal,
      });
      if (signal.aborted || startEpoch !== getIdentityEpoch()) return;
      setItems(res.data.items);
      setCursors(target);
      remember(target, searchText);
      tableStart.current?.scrollIntoView?.({ block: 'start' });
      setNextCursor(res.data.nextCursor);
    } catch (err) {
      if (signal.aborted || startEpoch !== getIdentityEpoch()) return;
      if (handleAuthOrPermissionError(err)) return;
      const formatted = formatAdminContentError(
        err,
        'Không thể chuyển trang học liệu. Vui lòng thử lại.',
      );
      setLoadMoreError(formatted.message);
    } finally {
      if (!signal.aborted && startEpoch === getIdentityEpoch()) {
        setLoadingMore(false);
      }
    }
  };

  const normalizedSearch = searchText.trim().normalize('NFC').toLowerCase();
  const visibleItems = useMemo(() => {
    if (!normalizedSearch) return items;
    return items.filter((item) => {
      const haystack = [
        item.id,
        item.title,
        item.draftPayload?.title,
        item.draftPayload?.topicKey,
        item.draftPayload?.expression,
        item.draftPayload?.meaning,
        item.draftPayload?.prompt,
      ]
        .filter((v) => typeof v === 'string')
        .join(' ')
        .normalize('NFC')
        .toLowerCase();
      return haystack.includes(normalizedSearch);
    });
  }, [items, normalizedSearch]);

  const hasFilters = Boolean(
    kindFilter || statusFilter || levelFilter || normalizedSearch,
  );

  const emptyCatalog =
    !hasFilters && !cursors.length && !items.length && !nextCursor;
  return (
    <section
      aria-labelledby="admin-content-heading"
      className="ck-admin-section"
    >
      <header className="ck-admin-page-head">
        <div>
          <p className="ck-admin-eyebrow">Quản lý nội dung</p>
          <h1 id="admin-content-heading" className="ck-admin-title">
            Kho học liệu quản trị
          </h1>
          <p className="ck-admin-subtitle">
            Soạn nháp, kiểm tra liên kết, xuất bản revision mới và ẩn học liệu
            theo bốn loại nội dung.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => navigate('/admin/content/new')}
        >
          Tạo học liệu mới <Icon name="arrow" />
        </Button>
      </header>

      <Card>
        <div className="ck-admin-filters">
          <Select
            label="Loại học liệu"
            value={kindFilter}
            onChange={(event) => updateFilter({ kind: event.target.value })}
          >
            <option value="">Tất cả loại</option>
            {CONTENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </option>
            ))}
          </Select>

          <Select
            label="Trạng thái"
            value={statusFilter}
            onChange={(event) => updateFilter({ status: event.target.value })}
          >
            <option value="">Tất cả trạng thái</option>
            {CONTENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </Select>

          <Select
            label="Trình độ (Bộ chủ đề)"
            value={levelFilter}
            disabled={!levelAllowed}
            helperText={levelAllowed ? undefined : 'Chỉ áp dụng cho bộ chủ đề'}
            onChange={(event) => updateFilter({ level: event.target.value })}
          >
            <option value="">Tất cả trình độ</option>
            {CONTENT_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </Select>

          <Input
            label="Lọc trong trang này"
            disabled={loadingMore}
            type="search"
            value={searchText}

            onChange={(event) => remember(cursors, event.target.value)}
            placeholder="Tên, từ tiếng Nhật, ID..."
          />
        </div>
      </Card>

      <div ref={tableStart}>
        <Card>
          {loading ? (
            <div className="ck-admin-state" role="status" aria-live="polite">
              Đang tải danh sách học liệu...
            </div>
          ) : listError ? (
            <div className="ck-admin-state" role="alert">
              <p className="ck-field__message--error">{listError}</p>
              <Button
                variant="secondary"
                size="compact"
                onClick={() => setReloadToken((c) => c + 1)}
              >
                Thử lại
              </Button>
            </div>
          ) : (
            <>
              {visibleItems.length === 0 ? (
                <div className="ck-admin-state">
                  <p>
                    {normalizedSearch
                      ? 'Chưa có học liệu khớp từ khóa trong trang này. Hãy chuyển trang hoặc xóa bộ lọc.'
                      : hasFilters
                        ? 'Không có học liệu nào khớp điều kiện đang lọc.'
                        : emptyCatalog
                          ? 'Chưa có học liệu nào trong hệ thống.'
                          : 'Trang này chưa có học liệu.'}
                  </p>
                  <div className="ck-admin-actions-group">
                    {hasFilters ? (
                      <Button
                        variant="secondary"
                        size="compact"
                        disabled={loadingMore}
                        onClick={() => {
                          if (location.search) setSearchParams('');
                          else remember(cursors, '');
                        }}
                      >
                        Xóa bộ lọc
                      </Button>
                    ) : null}
                    {emptyCatalog && (
                      <Button
                        variant="primary"
                        size="compact"
                        onClick={() => navigate('/admin/content/new')}
                      >
                        Tạo học liệu đầu tiên
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="ck-admin-table-wrap">
                  <table className="ck-admin-table ck-admin-table--content">
                    <thead>
                      <tr>
                        <th scope="col">Học liệu</th>
                        <th scope="col">Loại</th>
                        <th scope="col">Trình độ</th>
                        <th scope="col">Trạng thái</th>
                        <th scope="col">Phiên bản</th>
                        <th scope="col">Cập nhật</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleItems.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div
                              className="ck-admin-item-title"
                              lang={
                                item.kind === 'knowledge' ? 'ja' : undefined
                              }
                            >
                              {resolveContentTitle(item)}
                            </div>
                            <div className="ck-admin-item-sub ck-admin-mono">
                              ID: {item.id}
                              {item.publishedVersionId
                                ? ` · Bản xuất bản: ${item.publishedVersionId}`
                                : ''}
                            </div>
                          </td>
                          <td>
                            <Badge tone="accent">
                              {KIND_LABELS[item.kind] ?? item.kind}
                            </Badge>
                          </td>
                          <td>{item.level || '—'}</td>
                          <td>
                            <Badge
                              tone={STATUS_TONES[item.status] ?? 'neutral'}
                            >
                              {STATUS_LABELS[item.status] ?? item.status}
                            </Badge>
                          </td>
                          <td>
                            <div>v{item.version}</div>
                            <div className="ck-admin-item-sub">
                              {item.latestRevision > 0
                                ? `rev ${item.latestRevision}`
                                : 'Chưa xuất bản'}
                            </div>
                          </td>
                          <td>
                            {formatDate(item.updatedAt || item.createdAt)}
                          </td>
                          <td>
                            <Link
                              className="ck-button ck-button--secondary ck-button--compact"
                              to={`/admin/content/${encodeURIComponent(item.id)}`}
                              state={{
                                listSearch: location.search,
                                contentCursors: cursors,
                                contentSearch: searchText,
                              }}
                            >
                              Chỉnh sửa
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <nav
                className="ck-admin-pagination"
                aria-label="Phân trang học liệu"
              >
                {loadMoreError && <p role="alert">{loadMoreError}</p>}
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={loadingMore || !cursors.length}
                  onClick={() => changePage(cursors.slice(0, -1))}
                >
                  Trước
                </Button>
                <span aria-live="polite">
                  {loadingMore
                    ? 'Đang chuyển trang…'
                    : 'Trang ' + (cursors.length + 1)}
                </span>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={loadingMore || !nextCursor}
                  onClick={() =>
                    nextCursor && changePage([...cursors, nextCursor])
                  }
                >
                  Sau
                </Button>
              </nav>
            </>
          )}
        </Card>
      </div>
    </section>
  );
}
