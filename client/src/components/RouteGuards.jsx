import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { resolvePostLoginRedirect } from '../features/auth/auth-validation.js';
import { useAuth } from '../features/auth/use-auth.js';
import { GuestAccessCheck } from '../features/guest/GuestAccessCheck.jsx';
import { getIdentityEpoch } from '../services/cache.js';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/u;

function AccountLockedNotice() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-bold text-ink">Tài khoản đã bị khóa</h1>
      <p className="mt-4 text-muted">
        Tài khoản của bạn hiện đang bị khóa. Vui lòng liên hệ quản trị viên để
        được hỗ trợ.
      </p>
    </div>
  );
}

/**
 * Route guard that restricts access based on authentication state and allowed identity roles.
 *
 * Role mapping according to 07 §2.1:
 * - 'U': Active user (learner or admin)
 * - 'G': Active guest trial
 * - 'A': Active admin
 *
 * Session pages use SessionRoute and verify membership through their own backend requests.
 *
 * @param {Object} props
 * @param {Array<'U' | 'G' | 'A'>} [props.allowedRoles]
 * @param {boolean} [props.learnerOnly] Restrict the U role to learners for learner-specific routes.
 * @param {import('react').ReactNode} [props.children]
 */
export function ProtectedRoute({
  allowedRoles = ['U'],
  learnerOnly = false,
  children,
}) {
  const {
    kind,
    role,
    status,
    isLoading,
    isCheckingAuth,
    isGuestAccessPending,
  } = useAuth();
  const location = useLocation();

  if (isGuestAccessPending) return <GuestAccessCheck />;

  if (kind === 'unauthenticated' && (isCheckingAuth || isLoading)) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="ck-button__spinner" aria-hidden="true" />
        <span className="sr-only">Đang mở trang...</span>
      </div>
    );
  }

  // Expired guest session -> redirect to SC-20 (/expired)
  if (status === 'expired') {
    return <Navigate to="/expired" replace />;
  }

  // Locked accounts are stopped immediately
  if (status === 'locked') {
    return <AccountLockedNotice />;
  }

  // Not logged in -> redirect to login
  if (kind === 'unauthenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Check role authorization
  let isAllowed = false;
  for (const allowed of allowedRoles) {
    if (
      allowed === 'U' &&
      (role === 'learner' || (role === 'admin' && !learnerOnly))
    ) {
      isAllowed = true;
      break;
    }
    if (allowed === 'G' && role === 'guest') {
      isAllowed = true;
      break;
    }
    if (allowed === 'A' && role === 'admin') {
      isAllowed = true;
      break;
    }
  }

  if (!isAllowed) {
    if (role === 'admin') {
      return <Navigate to="/admin" replace />;
    }
    if (role === 'learner') {
      return <Navigate to="/home" replace />;
    }
    if (role === 'guest') {
      return <Navigate to="/invitation" replace />;
    }
    return <Navigate to="/" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

/** Session routes admit a known identity; each page loads its data through a membership-protected API. */
export function SessionRoute() {
  const {
    kind,
    role,
    status,
    guest,
    isLoading,
    isCheckingAuth,
    isGuestAccessPending,
  } = useAuth();
  const { sessionId } = useParams();
  const location = useLocation();

  if (isGuestAccessPending) return <GuestAccessCheck />;

  if (kind === 'unauthenticated' && (isCheckingAuth || isLoading)) return null;
  if (status === 'locked') return <AccountLockedNotice />;
  if (status === 'expired') return <Navigate to="/expired" replace />;
  if (kind === 'unauthenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (
    status !== 'active' ||
    !['learner', 'admin', 'guest'].includes(role) ||
    !sessionId ||
    !OBJECT_ID_REGEX.test(sessionId) ||
    (kind === 'guest' && guest?.sessionId && guest.sessionId !== sessionId)
  ) {
    return <Navigate to="/expired" replace />;
  }

  return <Outlet key={`${getIdentityEpoch()}:${sessionId}`} />;
}
/**
 * Route guard that redirects already logged-in users away from guest/auth routes (e.g. login, register).
 *
 * @param {Object} props
 * @param {import('react').ReactNode} [props.children]
 */
export function PublicOnlyRoute({ children }) {
  const { kind, role, status, isCheckingAuth } = useAuth();
  const location = useLocation();

  if (isCheckingAuth) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="text-muted">Đang tải...</span>
      </div>
    );
  }

  // Recovery links must remain usable even when a browser has an active session.
  if (
    location.pathname === '/forgot-password' ||
    location.pathname === '/reset-password'
  ) {
    return children ? <>{children}</> : <Outlet />;
  }

  if (kind === 'user' && status !== 'locked') {
    const rawFrom =
      /** @type {{from?: string | {pathname?: string, search?: string, hash?: string}}} */ (
        location.state
      )?.from;
    const target = resolvePostLoginRedirect(rawFrom, role);
    return <Navigate to={target} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

/**
 * Route guard for SC-06 (/invitation).
 * Allows unauthenticated visitors ('P') to open the invitation entry screen for POST /guest-trials,
 * as well as authenticated learners ('U') and active guests ('G'), while still enforcing
 * expired guest redirects and locked account restrictions.
 *
 * @param {Object} props
 * @param {import('react').ReactNode} [props.children]
 */
export function InvitationRoute({ children }) {
  const { status, isLoading, isCheckingAuth, isGuestAccessPending } = useAuth();

  if (isGuestAccessPending) return <GuestAccessCheck />;

  if (isCheckingAuth || isLoading) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="ck-button__spinner" aria-hidden="true" />
        <span className="sr-only">Đang mở trang...</span>
      </div>
    );
  }

  if (status === 'expired') {
    return <Navigate to="/expired" replace />;
  }

  if (status === 'locked') {
    return <AccountLockedNotice />;
  }

  return children ? <>{children}</> : <Outlet />;
}
