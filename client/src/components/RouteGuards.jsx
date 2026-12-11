import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { resolvePostLoginRedirect } from '../features/auth/auth-validation.js';
import { useAuth } from '../features/auth/use-auth.js';
import { GuestAccessCheck } from '../features/guest/GuestAccessCheck.jsx';
import {
  isCredentialInvalidError,
  isGuestExpiryError,
} from '../features/guest/guest-expiry.js';
import { api } from '../services/api-client.js';
import { getIdentityEpoch } from '../services/cache.js';
import { ApiError } from '../services/errors.js';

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
 * Note: Session membership ('M') is NOT granted by identity alone; use SessionMemberRoute
 * so that membership of a specific :sessionId is verified by the backend.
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

  if (isCheckingAuth || isLoading) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="text-muted">Đang kiểm tra quyền truy cập...</span>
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

/**
 * Route guard for Session Member ('M') routes (07 §2.1 & §6).
 * Being logged in ('U') or having a guest identity ('G') is necessary but NOT sufficient
 * to prove membership in a specific session. Membership must be confirmed by the backend
 * via GET /sessions/:sessionId.
 *
 * @param {Object} props
 * @param {import('react').ReactNode} [props.children]
 */
export function SessionMemberRoute({ children }) {
  const {
    kind,
    role,
    status,
    guest,
    isGuestAccessPending,
    isLoading,
    isCheckingAuth,
    expireGuest,
    invalidateSession,
  } = useAuth();
  const { sessionId } = useParams();
  const location = useLocation();
  const [verification, setVerification] = useState(
    /** @type {{ sessionId: string | null, status: 'pending' | 'verified' | 'unauthenticated' | 'denied' }} */ ({
      sessionId: null,
      status: 'pending',
    }),
  );
  const authActionsRef = useRef({ kind, expireGuest, invalidateSession });

  useEffect(() => {
    authActionsRef.current = { kind, expireGuest, invalidateSession };
  }, [expireGuest, invalidateSession, kind]);

  const isAuthBusy = isCheckingAuth || isLoading || isGuestAccessPending;
  const hasValidIdentity =
    !isAuthBusy &&
    status === 'active' &&
    (role === 'learner' || role === 'admin' || role === 'guest');
  const isValidSessionId = Boolean(
    sessionId && OBJECT_ID_REGEX.test(sessionId),
  );
  const isGuestSessionMismatch =
    kind === 'guest' &&
    Boolean(guest?.sessionId) &&
    guest?.sessionId !== sessionId;

  useEffect(() => {
    if (
      !hasValidIdentity ||
      !isValidSessionId ||
      isGuestSessionMismatch ||
      !sessionId
    ) {
      return;
    }

    let cancelled = false;
    const startEpoch = getIdentityEpoch();

    (async () => {
      try {
        const res = await api.get(`/sessions/${encodeURIComponent(sessionId)}`);
        if (
          cancelled ||
          res.epoch !== getIdentityEpoch() ||
          startEpoch !== getIdentityEpoch()
        ) {
          return;
        }
        setVerification({ sessionId, status: 'verified' });
      } catch (err) {
        if (cancelled || startEpoch !== getIdentityEpoch()) {
          return;
        }
        const {
          kind: currentKind,
          expireGuest: expGuest,
          invalidateSession: invSession,
        } = authActionsRef.current;
        if (isGuestExpiryError(err, currentKind)) {
          expGuest?.(err instanceof ApiError ? err : null);
          setVerification({ sessionId, status: 'denied' });
          return;
        }
        if (isCredentialInvalidError(err)) {
          invSession?.('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
          setVerification({ sessionId, status: 'unauthenticated' });
          return;
        }
        setVerification({ sessionId, status: 'denied' });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasValidIdentity, isGuestSessionMismatch, isValidSessionId, sessionId]);

  if (isGuestAccessPending) return <GuestAccessCheck />;

  if (isAuthBusy) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="text-muted">Đang kiểm tra quyền truy cập...</span>
      </div>
    );
  }

  if (status === 'expired') {
    return <Navigate to="/expired" replace />;
  }

  if (status === 'locked') {
    return <AccountLockedNotice />;
  }

  if (kind === 'unauthenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!isValidSessionId || isGuestSessionMismatch) {
    return <Navigate to="/expired" replace />;
  }

  if (
    verification.sessionId !== sessionId ||
    verification.status === 'pending'
  ) {
    return (
      <div
        className="flex min-h-[50vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="text-muted">
          Đang xác thực quyền thành viên phiên...
        </span>
      </div>
    );
  }

  if (verification.status === 'unauthenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (verification.status !== 'verified') {
    return <Navigate to="/expired" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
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
        <span className="text-muted">Đang kiểm tra quyền truy cập...</span>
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
