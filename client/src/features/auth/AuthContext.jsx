import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../services/api-client.js';
import {
  clearPrivateCache,
  getIdentityEpoch,
  onClearPrivateCache,
  setIdentityKey,
} from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';
import {
  clearGuestBrowserDrafts,
  clearGuestTrialMarker,
  hasGuestTrialMarker,
  isGuestExpiryError,
  isPublicOrAuthPath,
  markGuestTrialActive,
} from '../guest/guest-expiry.js';
import { AuthContext } from './auth-context.js';

/**
 * @typedef {import('./auth-context.js').SelfUser} SelfUser
 * @typedef {import('./auth-context.js').GuestSession} GuestSession
 * @typedef {import('./auth-context.js').AuthState} AuthState
 */

/**
 * @param {Object} props
 * @param {import('react').ReactNode} props.children
 * @param {boolean} [props.skipInitialCheck] For unit testing
 */
export function AuthProvider({ children, skipInitialCheck = false }) {
  const [user, setUser] = useState(/** @type {SelfUser | null} */ (null));
  const [guest, setGuest] = useState(/** @type {GuestSession | null} */ (null));
  const [kind, setKind] = useState(
    /** @type {'user' | 'guest' | 'unauthenticated'} */ ('unauthenticated'),
  );
  const [role, setRole] = useState(
    /** @type {'learner' | 'admin' | 'guest' | 'anonymous'} */ ('anonymous'),
  );
  const [status, setStatus] = useState(
    /** @type {'active' | 'locked' | 'expired' | null} */ (null),
  );
  const [isLoading, setIsLoading] = useState(!skipInitialCheck);
  const [isCheckingAuth, setIsCheckingAuth] = useState(!skipInitialCheck);
  const [error, setError] = useState(/** @type {ApiError | null} */ (null));
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [authNotice, setAuthNotice] = useState(
    /** @type {string | null} */ (null),
  );
  const authRequestSeqRef = useRef(0);
  const accountRequestSeqRef = useRef(0);
  const loginPendingRef = useRef(false);
  const kindRef = useRef(
    /** @type {'user' | 'guest' | 'unauthenticated'} */ ('unauthenticated'),
  );
  const statusRef = useRef(
    /** @type {'active' | 'locked' | 'expired' | null} */ (null),
  );
  const [guestAccessPending, setGuestAccessPending] = useState(false);
  const [isLoginPending, setIsLoginPending] = useState(false);

  useEffect(() => onClearPrivateCache(clearGuestBrowserDrafts), []);

  const resetState = useCallback(() => {
    setGuestAccessPending(false);
    kindRef.current = 'unauthenticated';
    statusRef.current = null;
    setUser(null);
    setGuest(null);
    setKind('unauthenticated');
    setRole('anonymous');
    setStatus(null);
    setServerTimeOffsetMs(0);
    api.setCsrfToken(null);
    setIdentityKey(null);
    clearPrivateCache();
    clearGuestTrialMarker();
    clearGuestBrowserDrafts();
  }, []);

  const expireGuest = useCallback(
    (/** @type {ApiError | null} */ err = null) => {
      authRequestSeqRef.current += 1;
      kindRef.current = 'guest';
      statusRef.current = 'expired';
      setGuestAccessPending(false);
      setUser(null);
      setGuest(null);
      setKind('guest');
      setRole('guest');
      setStatus('expired');
      setServerTimeOffsetMs(0);
      setError(err);
      setIsLoading(false);
      setIsCheckingAuth(false);
      api.setCsrfToken(null);
      setIdentityKey(null);
      clearPrivateCache();
      clearGuestTrialMarker();
      clearGuestBrowserDrafts();
    },
    [],
  );

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const invalidateSession = useCallback(
    (/** @type {string | null} */ notice = null) => {
      authRequestSeqRef.current += 1;
      accountRequestSeqRef.current += 1;
      resetState();
      setError(null);
      setIsLoading(false);
      setIsCheckingAuth(false);
      setAuthNotice(notice);
    },
    [resetState],
  );

  const applyMeResponse = useCallback(
    (
      /** @type {{kind?: string, user?: SelfUser, guest?: GuestSession}} */ data,
      /** @type {number | undefined} */ responseEpoch,
      /** @type {string | undefined} */ serverTime,
    ) => {
      if (responseEpoch !== undefined && responseEpoch !== getIdentityEpoch()) {
        return;
      }
      const parsedServerTime = serverTime ? Date.parse(serverTime) : Number.NaN;
      const offsetMs = Number.isFinite(parsedServerTime)
        ? parsedServerTime - Date.now()
        : 0;
      if (data?.kind === 'user' && data.user) {
        setGuestAccessPending(false);
        clearGuestTrialMarker();
        const nextStatus = data.user.status ?? 'active';
        kindRef.current = 'user';
        statusRef.current = nextStatus;
        setUser(data.user);
        setGuest(null);
        setKind('user');
        setRole(data.user.role ?? 'learner');
        setStatus(nextStatus);
        setServerTimeOffsetMs(offsetMs);
        setIdentityKey(data.user.id);
      } else if (data?.kind === 'guest' && data.guest) {
        const expiresAt = Date.parse(data.guest.expiresAt ?? '');
        const checkedAt = Number.isFinite(parsedServerTime)
          ? parsedServerTime
          : Date.now();
        if (
          data.guest.status === 'expired' ||
          (Number.isFinite(expiresAt) && expiresAt <= checkedAt)
        ) {
          expireGuest(null);
          return;
        }
        setGuestAccessPending(false);
        markGuestTrialActive();
        kindRef.current = 'guest';
        statusRef.current = 'active';
        setGuest(data.guest);
        setUser(null);
        setKind('guest');
        setRole('guest');
        setStatus('active');
        setServerTimeOffsetMs(offsetMs);
        setIdentityKey(
          data.guest.sessionId ? `guest:${data.guest.sessionId}` : 'guest',
        );
      } else {
        resetState();
      }
    },
    [expireGuest, resetState],
  );

  const handleMeError = useCallback(
    (
      /** @type {unknown} */ err,
      /** @type {number | undefined} */ startEpoch,
    ) => {
      if (startEpoch !== undefined && startEpoch !== getIdentityEpoch()) {
        return;
      }
      if (err instanceof ApiError) {
        if (err.isGuestExpired()) {
          expireGuest(err);
        } else if (err.isCredentialInvalid()) {
          if (kindRef.current === 'guest' || hasGuestTrialMarker()) {
            expireGuest(err);
          } else {
            resetState();
          }
        } else if (err.code === 'ACCOUNT_LOCKED') {
          statusRef.current = 'locked';
          setStatus('locked');
          setError(err);
        } else {
          setError(err);
        }
      } else {
        resetState();
      }
    },
    [expireGuest, resetState],
  );

  const checkAuth = useCallback(
    async ({ silent = false, requireGuestDeadline = false } = {}) => {
      if (requireGuestDeadline) setGuestAccessPending(true);
      const requestSeq = ++authRequestSeqRef.current;
      const startEpoch = getIdentityEpoch();
      if (!silent) {
        accountRequestSeqRef.current += 1;
        setIsLoading(true);
        setIsCheckingAuth(true);
      }
      setError(null);
      try {
        const res = await api.get('/auth/me');
        if (requestSeq !== authRequestSeqRef.current) {
          return;
        }
        const data =
          /** @type {{kind?: string, user?: SelfUser, guest?: GuestSession}} */ (
            res.data
          );
        if (
          requireGuestDeadline &&
          data?.kind === 'guest' &&
          data.guest?.status !== 'expired' &&
          !Number.isFinite(Date.parse(data.guest?.expiresAt ?? ''))
        ) {
          throw new ApiError({
            status: 200,
            code: 'INVALID_RESPONSE',
            message: 'Máy chủ chưa xác nhận thời hạn học tạm.',
          });
        }
        applyMeResponse(data, res.epoch ?? startEpoch, res.meta?.serverTime);
      } catch (err) {
        if (requestSeq !== authRequestSeqRef.current) {
          return;
        }
        handleMeError(err, startEpoch);
      } finally {
        if (requestSeq === authRequestSeqRef.current && !silent) {
          setIsLoading(false);
          setIsCheckingAuth(false);
        }
      }
    },
    [applyMeResponse, handleMeError],
  );

  useEffect(() => {
    if (kind !== 'guest' || status !== 'active' || !guest?.expiresAt) return;
    const delay = Date.parse(guest.expiresAt) - Date.now() - serverTimeOffsetMs;
    const timer = setTimeout(
      () => {
        setGuestAccessPending(true);
        clearPrivateCache();
        void checkAuth({ silent: true, requireGuestDeadline: true });
      },
      Math.max(0, delay),
    );
    return () => clearTimeout(timer);
  }, [kind, status, guest?.expiresAt, serverTimeOffsetMs, checkAuth]);

  useEffect(() => {
    if (!guestAccessPending) return;
    const retry = () => {
      void checkAuth({ silent: true, requireGuestDeadline: true });
    };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [guestAccessPending, checkAuth]);

  useEffect(() => {
    return api.onError(({ path, error: apiErr, epoch }) => {
      if (epoch !== getIdentityEpoch()) {
        return;
      }
      if (isPublicOrAuthPath(path)) {
        return;
      }
      if (isGuestExpiryError(apiErr, kindRef.current)) {
        expireGuest(apiErr);
      }
    });
  }, [expireGuest]);

  useEffect(() => {
    if (skipInitialCheck) {
      return;
    }
    let isMounted = true;
    const requestSeq = ++authRequestSeqRef.current;
    const startEpoch = getIdentityEpoch();
    api
      .get('/auth/me')
      .then((res) => {
        if (!isMounted || requestSeq !== authRequestSeqRef.current) return;
        const data =
          /** @type {{kind?: string, user?: SelfUser, guest?: GuestSession}} */ (
            res.data
          );
        applyMeResponse(data, res.epoch ?? startEpoch, res.meta?.serverTime);
      })
      .catch((err) => {
        if (!isMounted || requestSeq !== authRequestSeqRef.current) return;
        handleMeError(err, startEpoch);
      })
      .finally(() => {
        if (isMounted && requestSeq === authRequestSeqRef.current) {
          setIsLoading(false);
          setIsCheckingAuth(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [applyMeResponse, handleMeError, skipInitialCheck]);

  const login = useCallback(
    /** @param {{email: string, password: string}} credentials */
    async (credentials) => {
      if (loginPendingRef.current) {
        throw new ApiError({
          status: 409,
          code: 'LOGIN_IN_PROGRESS',
          message: 'Yêu cầu đăng nhập đang được xử lý.',
        });
      }

      loginPendingRef.current = true;
      setIsLoginPending(true);
      authRequestSeqRef.current += 1;
      const requestSeq = ++accountRequestSeqRef.current;
      setIsLoading(true);
      setError(null);
      setAuthNotice(null);
      try {
        const res = await api.post('/auth/login', credentials);
        if (requestSeq !== accountRequestSeqRef.current) {
          throw new ApiError({
            status: 409,
            code: 'AUTH_SUPERSEDED',
            message: 'Yêu cầu đăng nhập đã bị thay thế bởi thao tác mới hơn.',
          });
        }
        const data = /** @type {{user: SelfUser, expiresAt: string}} */ (
          res.data
        );
        setGuestAccessPending(false);
        authRequestSeqRef.current += 1;
        const loggedInUser = data.user;
        const nextStatus = loggedInUser.status ?? 'active';
        api.setCsrfToken(null);
        clearGuestTrialMarker();
        clearGuestBrowserDrafts();
        clearPrivateCache();
        setIdentityKey(loggedInUser.id);
        kindRef.current = 'user';
        statusRef.current = nextStatus;
        setUser(loggedInUser);
        setGuest(null);
        setKind('user');
        setRole(loggedInUser.role ?? 'learner');
        setStatus(nextStatus);
        setServerTimeOffsetMs(0);
        return loggedInUser;
      } catch (err) {
        const apiErr =
          err instanceof ApiError
            ? err
            : new ApiError({
                status: 500,
                code: 'INTERNAL_ERROR',
                message: 'Đăng nhập không thành công.',
              });
        if (requestSeq === accountRequestSeqRef.current) {
          setError(apiErr);
        }
        throw apiErr;
      } finally {
        loginPendingRef.current = false;
        setIsLoginPending(false);
        if (requestSeq === accountRequestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    authRequestSeqRef.current += 1;
    const requestSeq = ++accountRequestSeqRef.current;
    setIsLoading(true);
    setError(null);
    try {
      await api.post('/auth/logout', {});
      if (requestSeq !== accountRequestSeqRef.current) {
        throw new ApiError({
          status: 409,
          code: 'AUTH_SUPERSEDED',
          message: 'Yêu cầu đăng xuất đã bị thay thế bởi thao tác mới hơn.',
        });
      }
      resetState();
    } catch (err) {
      const apiErr =
        err instanceof ApiError
          ? err
          : new ApiError({
              status: 500,
              code: 'INTERNAL_ERROR',
              message: 'Đăng xuất không thành công.',
            });
      if (requestSeq === accountRequestSeqRef.current) {
        clearPrivateCache();
        setError(apiErr);
      }
      throw apiErr;
    } finally {
      if (requestSeq === accountRequestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [resetState]);

  const register = useCallback(
    /** @param {{email: string, password: string, displayName: string}} payload */
    async (payload) => {
      authRequestSeqRef.current += 1;
      const requestSeq = ++accountRequestSeqRef.current;
      setIsLoading(true);
      setError(null);
      setAuthNotice(null);
      try {
        const res = await api.post('/auth/register', payload);
        if (requestSeq !== accountRequestSeqRef.current) {
          throw new ApiError({
            status: 409,
            code: 'AUTH_SUPERSEDED',
            message: 'Yêu cầu đăng ký đã bị thay thế bởi thao tác mới hơn.',
          });
        }
        const data = /** @type {{user: SelfUser}} */ (res.data);
        return data.user;
      } catch (err) {
        const apiErr =
          err instanceof ApiError
            ? err
            : new ApiError({
                status: 500,
                code: 'INTERNAL_ERROR',
                message: 'Đăng ký không thành công.',
              });
        if (requestSeq === accountRequestSeqRef.current) {
          setError(apiErr);
        }
        throw apiErr;
      } finally {
        if (requestSeq === accountRequestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  const updateUser = useCallback(
    /** @param {Partial<SelfUser>} partial */
    (partial) => {
      setUser((prev) => (prev ? { ...prev, ...partial } : prev));
    },
    [],
  );

  const value = useMemo(
    () => ({
      user,
      guest,
      kind,
      role,
      status,
      isLoading,
      isCheckingAuth,
      isGuestAccessPending: guestAccessPending,
      isLoginPending,
      error,
      serverTimeOffsetMs,
      authNotice,
      clearAuthNotice,
      invalidateSession,
      expireGuest,
      checkAuth,
      login,
      logout,
      register,
      updateUser,
      refreshSession: checkAuth,
    }),
    [
      user,
      guest,
      kind,
      role,
      status,
      isLoading,
      isCheckingAuth,
      guestAccessPending,
      isLoginPending,
      error,
      serverTimeOffsetMs,
      authNotice,
      clearAuthNotice,
      invalidateSession,
      expireGuest,
      checkAuth,
      login,
      logout,
      register,
      updateUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
