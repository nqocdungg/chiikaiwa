import { Link } from 'react-router';
import { useAuth } from '../auth/use-auth.js';
import { GuestAccessCheck } from './GuestAccessCheck.jsx';
import './guest-expiry.css';

export function ExpiredPage() {
  const { kind, role, status, guest, isCheckingAuth, isGuestAccessPending } =
    useAuth();

  if (isGuestAccessPending) return <GuestAccessCheck />;

  if (isCheckingAuth) {
    return (
      <section className="ck-expired-page" data-screen-id="SC-20">
        <div className="ck-expired-card" role="status" aria-live="polite">
          <div className="ck-expired-card__body">
            <p className="ck-expired-description">
              Đang kiểm tra trạng thái truy cập…
            </p>
          </div>
        </div>
      </section>
    );
  }

  if ((kind === 'user' || kind === 'guest') && status === 'active') {
    const homeTarget =
      kind === 'guest'
        ? guest?.sessionId
          ? `/sessions/${guest.sessionId}/summary`
          : '/invitation'
        : role === 'admin'
          ? '/admin'
          : '/home';
    return (
      <section className="ck-expired-page" data-screen-id="SC-20">
        <article className="ck-expired-card">
          <header className="ck-expired-card__header">
            <span className="ck-expired-card__eyebrow">ACCESS UNAVAILABLE</span>
            <span className="ck-expired-card__label">Không thể truy cập</span>
          </header>
          <div className="ck-expired-card__body">
            <p className="ck-expired-code" aria-hidden="true">
              403
            </p>
            <h1 className="ck-expired-title">Bạn không thể xem trang này</h1>
            <p className="ck-expired-description">
              Tài khoản hiện tại không có quyền truy cập nội dung này hoặc đường
              dẫn không còn hiệu lực.
            </p>
            <div className="ck-expired-actions">
              <Link to={homeTarget} className="ck-button ck-button--primary">
                Về trang chính
              </Link>
            </div>
          </div>
        </article>
      </section>
    );
  }

  return (
    <section className="ck-expired-page" data-screen-id="SC-20">
      <article className="ck-expired-card">
        <header className="ck-expired-card__header">
          <span className="ck-expired-card__eyebrow">GUEST ACCESS EXPIRED</span>
          <span className="ck-expired-card__label">Hết quyền truy cập tạm</span>
        </header>
        <div className="ck-expired-card__body ck-expired-card__body--guest">
          <div className="ck-expired-emblem" aria-hidden="true">
            <span lang="ja">時</span>
          </div>
          <div className="ck-expired-copy">
            <h1 className="ck-expired-title">Phiên dùng thử đã kết thúc</h1>
            <p className="ck-expired-description">
              Quyền xem tổng kết và ôn tập tạm thời trong 15 phút sau phiên đã
              hết hạn. Dữ liệu dùng thử đã được gỡ khỏi giao diện và không còn
              khả dụng.
            </p>
          </div>
          <div className="ck-expired-notice" role="note">
            <strong>Lưu ý khi tạo tài khoản:</strong> Đăng ký tài khoản để luyện
            tập lâu dài và lưu tiến độ riêng. Dữ liệu của lượt dùng thử (ghi
            chú, kiến thức đã lưu tạm, kết quả quiz và tiến độ ôn) sẽ{' '}
            <strong>không được chuyển</strong> sang tài khoản mới.
          </div>
          <div className="ck-expired-actions">
            <Link
              to="/register"
              state={{ fromGuestExpired: true }}
              className="ck-button ck-button--primary"
            >
              Đăng ký tài khoản
            </Link>
            <Link to="/login" className="ck-button ck-button--secondary">
              Đăng nhập
            </Link>
            <Link to="/" className="ck-button ck-button--ghost">
              Về trang chủ
            </Link>
          </div>
        </div>
      </article>
    </section>
  );
}
