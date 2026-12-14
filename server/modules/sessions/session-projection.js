import mongoose from 'mongoose';
import { connectDatabase } from '../../persistence/database.js';
import {
  SELECTION_REMINDER_MS,
  SELECTION_TIMEOUT_MS,
  sessionClocks,
} from './session-clock.js';

const { ObjectId } = mongoose.Types;

/** @param {any[]} docs @param {import('mongoose').ClientSession} [session] */
export async function projectMemberLists(docs, session) {
  const ids = new Set();
  for (const doc of docs) {
    for (const member of doc.members) {
      if (member.kind !== 'guest') ids.add(member.actorKey.slice(5));
    }
  }
  const db = await connectDatabase();
  const users = ids.size
    ? await db
        .collection('users')
        .find(
          { _id: { $in: [...ids].map((id) => new ObjectId(id)) } },
          { session, projection: { displayName: 1, avatarKey: 1, profile: 1 } },
        )
        .toArray()
    : [];
  const byId = new Map(users.map((user) => [String(user._id), user]));
  return docs.map((doc) => {
    const members = [];
    for (const member of doc.members) {
      if (member.kind === 'guest') {
        members.push({ actorKey: member.actorKey, displayName: 'Khách' });
        continue;
      }
      const user = byId.get(member.actorKey.slice(5));
      const profile = Object.fromEntries(
        [
          'level',
          'nativeLanguageCode',
          'goal',
          'interests',
          'countryCode',
          'ageGroup',
          'gender',
        ]
          .filter((key) => user?.profile?.[key] !== undefined)
          .map((key) => [key, user?.profile[key]]),
      );
      members.push({
        actorKey: member.actorKey,
        displayName: user?.displayName ?? 'Người học',
        ...(user?.avatarKey ? { avatarKey: user.avatarKey } : {}),
        profile,
      });
    }
    return members;
  });
}

/** @param {any} doc @param {string} actorKey @param {Date} at @param {import('mongoose').ClientSession} [session] */
export async function projectSession(doc, actorKey, at, session) {
  const db = await connectDatabase();
  const [members] = await projectMemberLists([doc], session);
  const cards = await db
    .collection('session_cards')
    .find({ sessionId: doc._id }, { session })
    .sort({ slot: 1 })
    .toArray();
  const { firstDrawRemainingMs, ...clocks } = sessionClocks(doc, at);
  /** @type {Record<string, any>} */
  const result = {
    id: String(doc._id),
    status: doc.status,
    version: doc.version,
    members,
    ...clocks,
    slots: cards.map((card) => ({ slot: card.slot, status: card.status })),
    screenShare: {
      state: doc.screenShare.state,
      ...(doc.screenShare.ownerKey
        ? { ownerKey: doc.screenShare.ownerKey }
        : {}),
    },
  };
  for (const key of [
    'controllerKey',
    'endReason',
    'leftByActorKey',
    'suggestedMinutes',
  ])
    if (doc[key] !== undefined) result[key] = doc[key];
  for (const key of ['startedAt', 'endedAt'])
    if (doc[key]) result[key] = doc[key].toISOString();
  if (doc.deckVersionId) result.deckVersionId = String(doc.deckVersionId);
  if (doc.status !== 'ended' && typeof firstDrawRemainingMs === 'number') {
    if (doc.deckVersionId) result.firstDrawRemainingMs = firstDrawRemainingMs;
    else result.firstDrawExpired = true;
  }
  if (
    doc.status === 'active' &&
    !doc.deckVersionId &&
    clocks.selectionRemainingMs <= SELECTION_TIMEOUT_MS - SELECTION_REMINDER_MS
  )
    result.selectionReminderDue = true;
  const deadlines = (doc.presence ?? [])
    .filter(
      (/** @type {any} */ p) =>
        !p.connected && p.reconnectUntil instanceof Date,
    )
    .map((/** @type {any} */ p) => p.reconnectUntil.getTime());
  if (doc.status !== 'ended' && deadlines.length)
    result.reconnectUntil = new Date(Math.min(...deadlines)).toISOString();
  if (doc.pendingAction) {
    const { id, kind, cardId, proposedBy, proposedAt } = doc.pendingAction;
    result.pendingAction = {
      id: String(id),
      kind,
      cardId: String(cardId),
      proposedBy,
      proposedAt: proposedAt.toISOString(),
    };
  }
  const current = cards.find(
    (card) => String(card._id) === String(doc.currentCardId),
  );
  if (
    current &&
    (current.roleAKey === actorKey || current.roleBKey === actorKey)
  ) {
    const revision = await db
      .collection('content_versions')
      .findOne(
        { _id: current.scenarioVersionId, kind: 'scenario' },
        { session },
      );
    if (!revision) throw new Error('Missing scenario revision');
    const payload = revision.payload;
    const role = current.roleAKey === actorKey ? 'roleA' : 'roleB';
    const translation = await db.collection('scenario_translations').findOne(
      { _id: current.scenarioVersionId },
      {
        session,
        projection: { title: 1, context: 1, objective: 1, [role]: 1 },
      },
    );
    result.currentCard = {
      id: String(current._id),
      scenarioVersionId: String(current.scenarioVersionId),
      title: payload.title,
      context: payload.context,
      objective: payload.objective,
      myRole: payload[role],
      ...(translation?.title ? { titleVietnamese: translation.title } : {}),
      ...(translation?.context
        ? { contextVietnamese: translation.context }
        : {}),
      ...(translation?.objective
        ? { objectiveVietnamese: translation.objective }
        : {}),
      ...(translation?.[role] ? { myRoleVietnamese: translation[role] } : {}),
      status: current.status,
    };
  }
  return result;
}
