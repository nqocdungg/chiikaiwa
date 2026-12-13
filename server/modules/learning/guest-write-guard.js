import { AppError } from '../../middleware/http-error.js';

export const TRIAL_GRACE_MS = 15 * 60 * 1000;

export function guestExpired() {
  return new AppError({
    status: 410,
    code: 'GUEST_EXPIRED',
    message: 'Quyền truy cập tạm của khách đã hết hạn.',
  });
}

function notFound() {
  return new AppError({
    status: 404,
    code: 'RESOURCE_NOT_FOUND',
    message: 'Tài nguyên không tồn tại hoặc ngoài phạm vi truy cập.',
  });
}

/**
 * Computes the effective guest trial expiration deadline:
 * `min(trial.endedAt + 15 minutes, guest.expiresAt)`.
 *
 * @param {Record<string, any> | null | undefined} guest
 * @param {Record<string, any> | null | undefined} trial
 * @returns {Date | undefined}
 */
export function resolveGuestTrialDeadline(guest, trial) {
  const endsAt =
    trial?.endedAt instanceof Date
      ? trial.endedAt.getTime() + TRIAL_GRACE_MS
      : Infinity;
  const guestExpires =
    guest?.expiresAt instanceof Date ? guest.expiresAt.getTime() : Infinity;
  const expires = Math.min(endsAt, guestExpires);
  return Number.isFinite(expires) ? new Date(expires) : undefined;
}

/**
 * Checks whether a waiting guest still has an open invitation and pending request.
 *
 * @param {any} db
 * @param {any} guest
 * @param {string} actorKey
 * @param {Date} at
 * @param {any} [session]
 */
export async function isWaitingGuestActive(db, guest, actorKey, at, session) {
  if (
    guest?.status !== 'waiting' ||
    guest.revokedAt ||
    guest.practiceSessionId ||
    (guest.expiresAt instanceof Date && guest.expiresAt <= at) ||
    !guest.invitationId
  ) {
    return false;
  }
  const [invitation, request] = await Promise.all([
    db.collection('invitations').findOne(
      {
        _id: guest.invitationId,
        status: 'open',
        expiresAt: { $gt: at },
      },
      { session, projection: { _id: 1 } },
    ),
    db.collection('invite_requests').findOne(
      {
        invitationId: guest.invitationId,
        requesterKey: actorKey,
        status: 'pending',
        expiresAt: { $gt: at },
      },
      { session, projection: { _id: 1 } },
    ),
  ]);
  return Boolean(invitation && request);
}

/**
 * Kiểm tra quyền khách, hạn dùng và cập nhật CAS version khi ghi học tập (06 §11.2, 06 §12.2).
 *
 * @param {any} db
 * @param {any} identity
 * @param {any} [session]
 * @param {boolean} [write]
 * @param {Date} [now]
 * @returns {Promise<{ sessionId: any, deckVersionId: any, purgeAt?: Date } | null>}
 */
export async function guestAccess(db, identity, session, write = false, now) {
  if (identity.kind !== 'guest') return null;
  const checkedAt = () => now ?? new Date();
  const guests = db.collection('guest_sessions');
  const guest = await guests.findOne({ _id: identity.guestId }, { session });
  if (
    guest &&
    (await isWaitingGuestActive(
      db,
      guest,
      identity.actorKey,
      checkedAt(),
      session,
    ))
  ) {
    throw new AppError({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Khách chưa được nhận vào phiên để sử dụng dữ liệu học tập.',
    });
  }
  if (
    !guest ||
    guest.revokedAt ||
    !['active', 'summary'].includes(guest.status) ||
    !guest.practiceSessionId
  ) {
    throw guestExpired();
  }
  const trial = await db.collection('practice_sessions').findOne(
    {
      _id: guest.practiceSessionId,
      'members.actorKey': identity.actorKey,
    },
    { session },
  );
  if (!trial) throw guestExpired();
  const deadline = resolveGuestTrialDeadline(guest, trial);
  if (
    (guest.status === 'summary' && !deadline) ||
    (deadline && deadline.getTime() <= checkedAt().getTime())
  ) {
    throw guestExpired();
  }
  if (!trial.deckVersionId) throw notFound();
  if (write) {
    const result = await guests.updateOne(
      {
        _id: guest._id,
        version: guest.version,
        status: { $in: ['active', 'summary'] },
        revokedAt: { $exists: false },
        ...(deadline && { $expr: { $lt: ['$$NOW', deadline] } }),
      },
      { $inc: { version: 1 } },
      { session },
    );
    if (!result.matchedCount) throw guestExpired();
  }
  return {
    sessionId: trial._id,
    deckVersionId: /** @type {any} */ (trial.deckVersionId),
    purgeAt: deadline,
  };
}
