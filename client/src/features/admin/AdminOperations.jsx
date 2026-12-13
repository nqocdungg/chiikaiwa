import { useAuth } from '../auth/use-auth.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/controls.jsx';
import { Select, FormField } from '../../components/ui/forms.jsx';
import { Card, Badge } from '../../components/ui/surfaces.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { api, createIdempotencyKey } from '../../services/api-client.js';
import { ApiError } from '../../services/errors.js';
import { getIdentityEpoch } from '../../services/cache.js';
import { counters, readAdmin, readStatistics } from './admin-operations-api.js';
import { buildAdminContentPath } from './admin-content-api.js';

/** @typedef {import('./admin-operations-api.js').AdminRecord} AdminRecord */
/** @type {Record<string,string>} */
const labels = {
  active: 'Đang hoạt động',
  locked: 'Đã khóa',
  new: 'Mới',
  inProgress: 'Đang xử lý',
  resolved: 'Đã xử lý',
  rejected: 'Bác bỏ',
};
const userStatuses = ['active', 'locked'];
const reportStatuses = ['new', 'inProgress', 'resolved', 'rejected'];
function useOperationError() {
  const { invalidateSession, updateUser } = useAuth();
  return useCallback(
    (/** @type {unknown} */ error, read = true) => {
      if (error instanceof ApiError) {
        if (error.isAuthRequired() || (read && error.code === 'FORBIDDEN'))
          invalidateSession?.(error.message);
        if (error.code === 'ACCOUNT_LOCKED') updateUser({ status: 'locked' });
        if (error.isRateLimited() && error.retryAfter)
          return (
            'Thao tác quá nhanh. Vui lòng thử lại sau ' +
            error.retryAfter +
            ' giây.'
          );
      }
      return error instanceof Error
        ? error.message
        : 'Yêu cầu không thành công.';
    },
    [invalidateSession, updateUser],
  );
}
/** @param {{error:string,retry:()=>void}} props */
function Retry({ error, retry }) {
  return (
    <div role="alert">
      {error}{' '}
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </div>
  );
}

/** @template T @param {(signal:AbortSignal)=>Promise<T>} load */
function useResource(load) {
  const message = useOperationError();
  const [result, setResult] = useState(
    /** @type {{data?:T,error?:string}} */ ({}),
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ error: message(error) });
      });
    return () => controller.abort();
  }, [load, attempt, message]);
  return {
    ...result,
    retry: () => {
      setResult({});
      setAttempt((n) => n + 1);
    },
  };
}

export function AdminStatistics() {
  const { data, error, retry } = useResource(readStatistics);
  return (
    <section className="ck-admin-section">
      <h1 className="ck-admin-title">Thống kê tổng hợp</h1>
      <p>Toàn thời gian</p>
      {error ? (
        <Retry error={error} retry={retry} />
      ) : data ? (
        <div className="ck-admin-counters">
          {Object.entries(counters).map(([key, label]) => (
            <Card key={key}>
              <p>{label}</p>
              <strong>{data[key].toLocaleString('vi-VN')}</strong>
            </Card>
          ))}
        </div>
      ) : (
        <p role="status">Đang tải thống kê…</p>
      )}
    </section>
  );
}

/** @param {{users:boolean}} props */
export function AdminOperations({ users }) {
  const [filter, setFilter] = useState('');
  const [revision, setRevision] = useState(0);
  const filterRef = useRef(/** @type {HTMLSelectElement|null} */ (null));
  const [restore, setRestore] = useState(
    /** @type {{id:string,pages:number}|null} */ (null),
  );
  const [notice, setNotice] = useState('');
  return (
    <section className="ck-admin-section">
      <h1 className="ck-admin-title">
        {users ? 'Danh sách tài khoản' : 'Báo cáo vi phạm'}
      </h1>
      <Select
        label="Lọc theo trạng thái"
        ref={filterRef}
        value={filter}
        onChange={(e) => {
          setRestore(null);
          setFilter(e.target.value);
          setNotice('');
        }}
      >
        <option value="">Tất cả trạng thái</option>
        {(users ? userStatuses : reportStatuses).map((s) => (
          <option key={s} value={s}>
            {labels[s]}
          </option>
        ))}
      </Select>
      {notice && <p role="status">{notice}</p>}
      <RecordList
        key={filter + revision}
        users={users}
        filter={filter}
        restore={restore}
        filterRef={filterRef}
        refresh={(msg, id, pages) => {
          setRestore({ id, pages });
          setNotice(msg);
          setRevision((n) => n + 1);
        }}
      />
    </section>
  );
}

/** @param {{users:boolean,filter:string,restore:{id:string,pages:number}|null,filterRef:import('react').RefObject<HTMLSelectElement|null>,refresh:(msg:string,id:string,pages:number)=>void}} props */
function RecordList({ users, filter, refresh, restore, filterRef }) {
  const message = useOperationError();
  const { user } = useAuth();
  const path = users ? '/admin/users' : '/admin/reports';
  const [items, setItems] = useState(/** @type {AdminRecord[]} */ ([]));
  const [cursor, setCursor] = useState('');
  const [next, setNext] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selected, select] = useState(/** @type {AdminRecord|null} */ (null));
  const actionRef = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const focusPending = useRef(Boolean(restore));
  const loadedPages = useRef(0);
  useEffect(() => {
    if (busy || !focusPending.current) return;
    focusPending.current = false;
    if (document.activeElement === document.body)
      (actionRef.current ?? filterRef.current)?.focus();
  }, [busy, filterRef]);
  useEffect(() => {
    const controller = new AbortController();
    async function loadPages() {
      let pageCursor = cursor;
      const rows = /** @type {AdminRecord[]} */ ([]);
      let count = 0;
      do {
        const page =
          /** @type {{items:AdminRecord[],nextCursor:string|null}} */ (
            await readAdmin(
              buildAdminContentPath(path, {
                status: filter,
                cursor: pageCursor,
                limit: 20,
              }),
              controller.signal,
            )
          );
        if (controller.signal.aborted) return;
        if (!Array.isArray(page?.items))
          throw new Error('Danh sách không hợp lệ.');
        rows.push(...page.items);
        pageCursor = page.nextCursor ?? '';
        count++;
      } while (
        !cursor &&
        restore &&
        pageCursor &&
        count < restore.pages &&
        !rows.some((row) => row.id === restore.id)
      );
      loadedPages.current = cursor ? loadedPages.current + count : count;
      setItems((previous) =>
        cursor
          ? [
              ...previous,
              ...rows.filter(
                (row) => !previous.some((existing) => existing.id === row.id),
              ),
            ]
          : rows,
      );
      setNext(pageCursor);
      setBusy(false);
    }
    loadPages().catch((err) => {
      if (!controller.signal.aborted) {
        setError(message(err));
        setBusy(false);
      }
    });
    return () => controller.abort();
  }, [path, filter, cursor, attempt, message, restore]);
  return (
    <>
      <ul className="ck-admin-records">
        {items.map((row) => (
          <li key={row.id}>
            <div>
              <strong>{users ? row.displayName : row.reason}</strong>
              {users && <p>{row.email}</p>}
              {users && row.id === user?.id && <small>Tài khoản của bạn</small>}
            </div>
            <Badge>{labels[row.status]}</Badge>
            <Button
              size="compact"
              variant="secondary"
              buttonRef={restore?.id === row.id ? actionRef : undefined}
              onClick={() => select(row)}
            >
              {users ? 'Xem chi tiết' : 'Xem báo cáo'}
            </Button>
          </li>
        ))}
      </ul>
      {busy ? (
        <p role="status">Đang tải danh sách…</p>
      ) : error ? (
        <Retry
          error={error}
          retry={() => {
            setBusy(true);
            setError('');
            setAttempt((n) => n + 1);
          }}
        />
      ) : next ? (
        <Button
          onClick={() => {
            setBusy(true);
            setCursor(next);
          }}
        >
          Xem thêm
        </Button>
      ) : !items.length ? (
        <p>Không có kết quả.</p>
      ) : null}
      {selected &&
        (users ? (
          <AccountDetail
            record={selected}
            self={selected.id === user?.id}
            close={() => select(null)}
            refresh={(msg) => refresh(msg, selected.id, loadedPages.current)}
          />
        ) : (
          <ReportDetail
            id={selected.id}
            close={() => select(null)}
            refresh={(msg) => refresh(msg, selected.id, loadedPages.current)}
          />
        ))}
    </>
  );
}

/** @param {{record:AdminRecord,self:boolean,close:()=>void,refresh:(msg:string)=>void}} props */
function AccountDetail({ record, self, close, refresh }) {
  const [confirm, setConfirm] = useState(false);
  if (confirm && !self)
    return <EditRecord record={record} users close={close} refresh={refresh} />;
  return (
    <Dialog
      open
      title="Chi tiết tài khoản"
      onClose={close}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Đóng
          </Button>
          {!self && (
            <Button onClick={() => setConfirm(true)}>
              {record.status === 'locked' ? 'Mở khóa' : 'Khóa'}
            </Button>
          )}
        </>
      }
    >
      <dl className="ck-admin-detail">
        <div>
          <dt>Tên hiển thị</dt>
          <dd>{record.displayName}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{record.email}</dd>
        </div>
        <div>
          <dt>Mã tài khoản</dt>
          <dd>{record.id}</dd>
        </div>
        <div>
          <dt>Trạng thái</dt>
          <dd>
            <Badge>{labels[record.status]}</Badge>
          </dd>
        </div>
      </dl>
    </Dialog>
  );
}

/** @param {{id:string,close:()=>void,refresh:(msg:string)=>void}} props */
function ReportDetail({ id, close, refresh }) {
  const [load] = useState(
    () => async (/** @type {AbortSignal} */ signal) =>
      /** @type {AdminRecord} */ (
        await readAdmin('/admin/reports/' + encodeURIComponent(id), signal)
      ),
  );
  const { data, error, retry } = useResource(load);
  if (data)
    return (
      <EditRecord record={data} users={false} close={close} refresh={refresh} />
    );
  return (
    <Dialog open onClose={close} title="Chi tiết báo cáo">
      {error ? (
        <Retry error={error} retry={retry} />
      ) : (
        <p role="status">Đang tải báo cáo…</p>
      )}
    </Dialog>
  );
}

/** @param {{record:AdminRecord,users:boolean,close:()=>void,refresh:(msg:string)=>void}} props */
function EditRecord({ record, users, close, refresh }) {
  const message = useOperationError();
  const [status, setStatus] = useState(
    users ? (record.status === 'locked' ? 'active' : 'locked') : record.status,
  );
  const [resolution, setResolution] = useState(record.resolution ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resolutionError, setResolutionError] = useState('');
  const [retryDelay, setRetryDelay] = useState(0);
  const [retryOriginal, setRetryOriginal] = useState(false);
  useEffect(() => {
    if (!retryDelay) return;
    const timer = setTimeout(() => setRetryDelay(0), retryDelay * 1000);
    return () => clearTimeout(timer);
  }, [retryDelay]);
  const operation = useRef({ signature: '', key: '' });
  const active = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const action = users
    ? status === 'active'
      ? 'Mở khóa'
      : 'Khóa'
    : 'Lưu kết quả';
  async function save() {
    if (active.current || retryDelay) return;
    if (
      !users &&
      ((resolution && !resolution.trim()) ||
        (record.resolution && !resolution.trim()) ||
        [...resolution].length > 2000)
    ) {
      setResolutionError(
        'Kết quả xử lý phải có nội dung và tối đa 2.000 ký tự.',
      );
      return;
    }
    const body = {
      expectedVersion: record.version,
      status,
      ...(!users && resolution ? { resolution } : {}),
    };
    const signature = JSON.stringify(body);
    if (operation.current.signature !== signature)
      operation.current = { signature, key: createIdempotencyKey() };
    const epoch = getIdentityEpoch();
    active.current = true;
    setBusy(true);
    setError('');
    try {
      await api.patch(
        '/admin/' +
          (users ? 'users/' : 'reports/') +
          encodeURIComponent(record.id) +
          (users ? '/status' : ''),
        body,
        { idempotencyKey: operation.current.key },
      );
      if (mounted.current && epoch === getIdentityEpoch())
        refresh(users ? 'Đã cập nhật tài khoản.' : 'Đã cập nhật báo cáo.');
    } catch (err) {
      if (!mounted.current || epoch !== getIdentityEpoch()) return;
      if (
        err instanceof ApiError &&
        (err.isVersionConflict() || err.code === 'IDEMPOTENCY_CONFLICT')
      ) {
        refresh(
          'Dữ liệu đã thay đổi. Hãy mở lại bản ghi mới nhất trước khi xác nhận.',
        );
        return;
      }
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.code === 'FORBIDDEN')
      ) {
        refresh(message(err, false));
        return;
      }
      if (err instanceof ApiError) {
        if (err.isRateLimited())
          setRetryDelay(Math.max(0, err.retryAfter ?? 0));
        if (err.isRetryable()) setRetryOriginal(true);
        if (err.isValidationError())
          setResolutionError(err.getFieldErrors().resolution ?? '');
      }
      setError(message(err, false));
    } finally {
      active.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title={users ? action + ' tài khoản' : 'Chi tiết báo cáo'}
      onClose={close}
      closeDisabled={busy}
      closeOnBackdrop={!busy}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={close}>
            Hủy
          </Button>
          <Button loading={busy} disabled={!!retryDelay} onClick={save}>
            {action}
          </Button>
        </>
      }
    >
      <div className="ck-admin-detail">
        {users ? (
          <p>
            Xác nhận {action.toLowerCase()} tài khoản{' '}
            <strong>{record.displayName}</strong> ({record.email})?
          </p>
        ) : (
          <>
            <dl>
              {Object.entries({
                'Lý do': record.reason,
                'Mô tả': record.description,
                'Người gửi': record.reporterKey,
                'Đối tượng được báo cáo': record.reportedKey,
                Phiên: record.sessionId,
                'Ngày gửi': record.createdAt,
                'Người xử lý': record.handledBy,
                'Thời điểm xử lý': record.handledAt,
              }).map(([label, value]) =>
                value ? (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <Select
              label="Trạng thái báo cáo"
              disabled={busy || retryOriginal}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {reportStatuses.map((s) => (
                <option key={s} value={s}>
                  {labels[s]}
                </option>
              ))}
            </Select>
            <FormField
              label="Kết quả xử lý"
              htmlFor="report-resolution"
              error={resolutionError}
            >
              <textarea
                className="ck-input"
                id="report-resolution"
                aria-invalid={!!resolutionError}
                aria-describedby={
                  resolutionError ? 'report-resolution-error' : undefined
                }
                value={resolution}
                disabled={busy || retryOriginal}
                onChange={(e) => {
                  setResolutionError('');
                  setResolution(e.target.value);
                }}
              />
            </FormField>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
