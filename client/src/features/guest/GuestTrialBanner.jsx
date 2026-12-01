import { useCallback, useContext, useRef } from 'react';
import { Countdown } from '../../components/ui/Countdown.jsx';
import { Badge } from '../../components/ui/surfaces.jsx';
import { AuthContext } from '../auth/auth-context.js';
import './guest-expiry.css';

/**
 * Displays the server-authoritative 15-minute guest trial window on summary/study/quiz views.
 *
 * @param {{ compact?: boolean, className?: string }} props
 */
export function GuestTrialBanner({ compact = false, className = '' }) {
  const auth = useContext(AuthContext);
  const syncedExpiryRef = useRef('');

  const isGuestActive = auth?.kind === 'guest' && auth?.status === 'active';
  const expiresAt = auth?.guest?.expiresAt ?? '';
  const serverTimeOffsetMs = auth?.serverTimeOffsetMs ?? 0;

  const handleExpire = useCallback(() => {
    if (!expiresAt || syncedExpiryRef.current === expiresAt) {
      return;
    }
    syncedExpiryRef.current = expiresAt;
    void auth?.refreshSession?.({ silent: true });
  }, [auth, expiresAt]);

  if (!isGuestActive) {
    return null;
  }

  if (compact) {
    return (
      <div
        className={`ck-guest-pill ${className}`.trim()}
        data-testid="guest-trial-pill"
        title="Quyền học tạm của khách có hạn tối đa 15 phút sau phiên và không chuyển sang tài khoản đăng ký."
      >
        <span>Quyền tạm</span>
        {expiresAt ? (
          <Countdown
            expiresAt={expiresAt}
            serverTimeOffsetMs={serverTimeOffsetMs}
            prefix="· Còn"
            onExpire={handleExpire}
          />
        ) : (
          <span>· Đang đồng bộ</span>
        )}
      </div>
    );
  }

  return (
    <aside
      className={`ck-guest-banner ${className}`.trim()}
      aria-label="Thông tin quyền học tạm của khách"
      data-testid="guest-trial-banner"
    >
      <div className="ck-guest-banner__info">
        <span
          className="ck-expired-emblem ck-expired-emblem--sm"
          aria-hidden="true"
        >
          <span lang="ja">時</span>
        </span>
        <div className="ck-guest-banner__copy">
          <Badge tone="warning">Quyền học tạm</Badge>
          <p className="ck-guest-banner__text">
            Bạn có tối đa 15 phút sau phiên để xem tổng kết và ôn tập. Dữ liệu
            dùng thử không chuyển sang tài khoản mới.
          </p>
        </div>
      </div>
      <div className="ck-guest-banner__timer">
        {expiresAt ? (
          <Countdown
            expiresAt={expiresAt}
            serverTimeOffsetMs={serverTimeOffsetMs}
            prefix="Còn"
            onExpire={handleExpire}
          />
        ) : (
          <span role="status">Đang đồng bộ thời hạn…</span>
        )}
      </div>
    </aside>
  );
}
