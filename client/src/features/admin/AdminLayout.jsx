import { useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import chiiLogo from '../../assets/brand/chii-logo.svg';
import { Button } from '../../components/ui/controls.jsx';
import { Avatar } from '../../components/ui/surfaces.jsx';
import { useAuth } from '../auth/use-auth.js';
import { activeLocationRef } from '../home/navigation-tracker.js';
import './admin.css';

const ADMIN_NAV_ITEMS = [
  {
    to: '/admin/content',
    matchPaths: ['/admin', '/admin/content'],
    label: 'Học liệu',
    description: 'Soạn nháp, xuất bản và ẩn',
  },
  {
    to: '/admin/users',
    matchPaths: ['/admin/users'],
    label: 'Tài khoản',
    description: 'Danh sách và khóa/mở khóa',
  },
  {
    to: '/admin/reports',
    matchPaths: ['/admin/reports'],
    label: 'Báo cáo',
    description: 'Xử lý phản ánh an toàn',
  },
  {
    to: '/admin/statistics',
    matchPaths: ['/admin/statistics'],
    label: 'Thống kê',
    description: 'Số liệu hoạt động tổng hợp',
  },
];

/**
 * SC-19 Admin layout shell (04 SC-19, 04 §7.2).
 * Separates admin area cleanly from learner navigation and omits playful mascots/demo banners.
 */
export function AdminLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [previousLocation, setPreviousLocation] = useState(location);
  const [logoutError, setLogoutError] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutInFlightRef = useRef(false);

  if (location !== previousLocation) {
    setPreviousLocation(location);
    setLogoutError(false);
  }

  const adminName = user?.displayName || 'Quản trị viên';
  const adminEmail = user?.email || '';

  const handleLogout = async () => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    setIsLoggingOut(true);
    setLogoutError(false);

    const originKey = location.key;
    const originPathname = location.pathname;
    let success = false;

    try {
      await logout();
      success = true;
    } catch (err) {
      const code = /** @type {{ code?: string } | null} */ (
        err && typeof err === 'object' ? err : null
      )?.code;
      if (code === 'AUTH_SUPERSEDED') return;
      const current = activeLocationRef.current;
      if (
        current &&
        (current.key !== originKey || current.pathname !== originPathname)
      ) {
        return;
      }
      setLogoutError(true);
    } finally {
      logoutInFlightRef.current = false;
      setIsLoggingOut(false);
    }

    if (success) {
      const current = activeLocationRef.current;
      if (!current || current.key === originKey) {
        navigate('/login', { replace: true });
      }
    }
  };

  return (
    <div data-screen-id="SC-19" className="ck-admin-shell">
      <aside className="ck-admin-sidebar" aria-label="Điều hướng quản trị">
        <div className="ck-admin-sidebar__top">
          <div className="ck-admin-brand">
            <img
              src={chiiLogo}
              alt=""
              width="38"
              height="42"
              className="ck-admin-brand__logo"
            />
            <div>
              <p className="ck-admin-brand__name">Chiikaiwa</p>
              <h2 className="ck-admin-sidebar__title">Khu vực quản trị</h2>
            </div>
          </div>

          <nav className="ck-admin-nav" aria-label="Danh mục quản trị">
            <p className="ck-admin-nav__label">Quản lý</p>
            {ADMIN_NAV_ITEMS.map((item) => {
              const isContentRoot =
                item.to === '/admin/content' &&
                (location.pathname === '/admin' ||
                  location.pathname === '/admin/' ||
                  location.pathname.startsWith('/admin/content'));
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `ck-admin-nav__link ${isActive || isContentRoot ? 'ck-admin-nav__link--active' : ''}`.trim()
                  }
                >
                  <strong>{item.label}</strong>
                  <small>{item.description}</small>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="ck-admin-sidebar__account">
          <div className="ck-admin-account-row">
            <Avatar name={adminName} size={40} />
            <div className="ck-admin-account-meta">
              <strong>{adminName}</strong>
              {adminEmail ? <span>{adminEmail}</span> : null}
            </div>
          </div>

          {logoutError ? (
            <div className="ck-admin-alert ck-admin-alert--error" role="alert">
              Chưa đăng xuất được. Hãy thử lại.
            </div>
          ) : null}

          <Button
            variant="secondary"
            size="compact"
            fullWidth
            loading={isLoggingOut}
            onClick={handleLogout}
          >
            {isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
          </Button>
        </div>
      </aside>

      <main className="ck-admin-main">
        <div className="ck-admin-main__inner">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
