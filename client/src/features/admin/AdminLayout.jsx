import { ResponsiveMenu } from '../../components/layout/ResponsiveMenu.jsx';
import { chiikawa, hachiware, usagi } from '../../assets/mascots/mascots.js';
import { Suspense, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import chiiLogo from '../../assets/brand/chii-logo.svg';
import { AccountMenu } from '../../components/layout/AccountMenu.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { Avatar } from '../../components/ui/surfaces.jsx';
import { useAuth } from '../auth/use-auth.js';
import { activeLocationRef } from '../home/navigation-tracker.js';
import './admin.css';

/** @type {Record<string,{stillSrc:string}>} */
const accountAvatars = { chiikawa, hachiware, usagi };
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

  const [profileOpen, setProfileOpen] = useState(false);
  const accountTrigger = useRef(/** @type {HTMLButtonElement|null} */ (null));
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
              <h2 className="ck-admin-sidebar__title">Quản lý</h2>
            </div>
          </div>

          <ResponsiveMenu>
            <nav className="ck-admin-nav" aria-label="Danh mục quản trị">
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
          </ResponsiveMenu>
        </div>
      </aside>

      <main className="ck-admin-main">
        <div className="ck-admin-main__inner">
          <div className="ck-admin-account-bar">
            <AccountMenu
              displayName={adminName}
              busy={isLoggingOut}
              triggerRef={accountTrigger}
              onProfile={() => setProfileOpen(true)}
              onLogout={handleLogout}
            />
            <Dialog
              open={profileOpen}
              onClose={() => setProfileOpen(false)}
              title="Hồ sơ của tôi"
            >
              <div className="ck-admin-detail">
                <Avatar
                  name={adminName}
                  size={48}
                  src={accountAvatars[user?.avatarKey ?? '']?.stillSrc}
                />
                <dl className="ck-admin-profile-fields">
                  <dt>Tên hiển thị:</dt>
                  <dd>{adminName}</dd>
                  <dt>Email:</dt>
                  <dd>{adminEmail}</dd>
                  <dt>Vai trò:</dt>
                  <dd>
                    {user?.role === 'admin' ? 'Quản trị viên' : user?.role}
                  </dd>
                </dl>
              </div>
            </Dialog>
            {logoutError ? (
              <div
                className="ck-admin-alert ck-admin-alert--error"
                role="alert"
              >
                Chưa đăng xuất được. Hãy thử lại.
              </div>
            ) : null}
          </div>
          <Suspense fallback={<p role="status">Đang tải…</p>}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
