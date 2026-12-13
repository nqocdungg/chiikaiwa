import { Link } from 'react-router';
import { useAuth } from '../auth/use-auth.js';
import './guest-expiry.css';

export function GuestAccessCheck() {
  const { error, refreshSession } = useAuth();
  return (
    <section className="ck-expired-page">
      <div
        className="ck-expired-card ck-expired-card__body"
        role="status"
        aria-live="polite"
      >
        <p>Đang xác minh quyền truy cập tạm. Nội dung đã được ẩn.</p>
        {error && (
          <>
            <p>Chưa xác minh được thời hạn. Vui lòng thử lại.</p>
            <button
              className="ck-button ck-button--primary"
              type="button"
              onClick={() => {
                void refreshSession({
                  silent: true,
                  requireGuestDeadline: true,
                });
              }}
            >
              Thử lại
            </button>
          </>
        )}
        <div className="ck-expired-actions">
          <Link className="ck-button ck-button--secondary" to="/register">
            Đăng ký tài khoản
          </Link>
          <Link className="ck-button ck-button--ghost" to="/login">
            Đăng nhập
          </Link>
        </div>
      </div>
    </section>
  );
}
