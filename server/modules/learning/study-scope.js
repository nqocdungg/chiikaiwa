import mongoose from 'mongoose';
import { toKnowledgeItemDto } from '../content/content-dto.js';
import {
  findContentVersionById,
  findContentVersionsByIds,
} from '../content/content-repository.js';
import {
  assertDeckVersionSourceAccess,
  assertKnowledgeSourceAccess,
} from '../content/content-service.js';
import { AppError } from '../../middleware/http-error.js';
import {
  guestExpired,
  isWaitingGuestActive,
  resolveGuestTrialDeadline,
} from './guest-write-guard.js';
import { listSavedItems } from './saved-item-repository.js';
import { studyCardKeyPattern } from './study-card-service.js';

/** @typedef {import('mongoose').mongo.Db} Db */
/** @typedef {import('mongoose').ClientSession} ClientSession */
/** @typedef {import('mongoose').Types.ObjectId} ObjectId */
/** @typedef {Awaited<ReturnType<typeof import('../identity/identity-service.js').resolveIdentityFromCookies>>} Identity */
/** @typedef {import('./study-card-service.js').StudyScope} StudyScope */
/** @typedef {import('./study-card-service.js').StudyCard} StudyCard */
/** @typedef {import('./study-card-service.js').StudyPosition} StudyPosition */

const { ObjectId } = mongoose.Types;

/** @param {ObjectId} id @param {Date | undefined} date @returns {StudyPosition} */
function positionFor(id, date) {
  return { time: (date ?? id.getTimestamp()).getTime(), id: id.toHexString() };
}

function studyNotFound() {
  return new AppError({
    status: 404,
    code: 'RESOURCE_NOT_FOUND',
    message: 'Không tìm thấy phạm vi học.',
  });
}

/** @param {Db} db @param {Extract<Identity, {kind: 'guest'}>} identity @param {Date} now @param {ClientSession} [transaction] */
async function readGuestTrial(db, identity, now, transaction) {
  const guest = await db
    .collection('guest_sessions')
    .findOne({ _id: identity.guestId }, { session: transaction });
  if (
    guest &&
    (await isWaitingGuestActive(db, guest, identity.actorKey, now, transaction))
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
    !guest.practiceSessionId ||
    (guest.expiresAt && guest.expiresAt <= now)
  ) {
    throw guestExpired();
  }
  const session = await db
    .collection('practice_sessions')
    .findOne(
      { _id: guest.practiceSessionId, 'members.actorKey': identity.actorKey },
      { session: transaction },
    );
  if (!session) throw guestExpired();
  const expiresAt = resolveGuestTrialDeadline(guest, session);
  if (
    (guest.status === 'summary' && !expiresAt) ||
    (expiresAt && expiresAt <= now)
  ) {
    throw guestExpired();
  }
  if (!session.deckVersionId) throw studyNotFound();
  return { deckVersionId: String(session.deckVersionId), expiresAt };
}

/** @param {Db} db @param {string} versionId @param {Identity} identity @param {ClientSession} [session] */
async function readTopicKnowledge(db, versionId, identity, session) {
  const deck = await findContentVersionById(db, versionId, { session });
  if (deck?.kind !== 'deck') throw studyNotFound();
  const parent = await db.collection('content_items').findOne(
    {
      _id: deck.contentId,
      kind: 'deck',
      status: { $in: ['published', 'hidden'] },
    },
    { session },
  );
  if (!parent) throw studyNotFound();
  try {
    await assertDeckVersionSourceAccess(db, {
      identity,
      deckVersionId: deck._id,
      parentItem: parent,
      allowAdmin: false,
      session,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'FORBIDDEN')
      throw studyNotFound();
    throw error;
  }
  const refs = deck.payload?.knowledgeVersionIds ?? [];
  return (await findContentVersionsByIds(db, refs, { session })).filter(
    (version) => version.kind === 'knowledge',
  );
}

/** @param {ReturnType<typeof toKnowledgeItemDto>} knowledge @param {StudyPosition} position */
function knowledgeCard(knowledge, position) {
  const { id, versionId, expression, meaning, reading, examples } = knowledge;
  return {
    cardKey: `knowledge:${id}`,
    contentVersionId: versionId,
    position,
    front: expression,
    back: [
      meaning,
      reading && `Cách đọc: ${reading}`,
      ...examples.map(
        ({ japanese, vietnamese }) => `${japanese}\n${vietnamese}`,
      ),
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}

/** @param {Db} db @param {Identity} identity @param {import('mongoose').mongo.WithId<import('mongoose').mongo.Document>} item @param {ClientSession} [session] */
async function findReadableHiddenVersion(db, identity, item, session) {
  const versions = db
    .collection('content_versions')
    .find({ contentId: item._id, kind: 'knowledge' }, { session })
    .sort({ revision: -1 });
  for await (const version of versions) {
    try {
      await assertKnowledgeSourceAccess(db, {
        identity,
        knowledgeId: item._id,
        knowledgeVersionId: version._id,
        parentItem: item,
        allowAdmin: false,
        session,
      });
      return version;
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'FORBIDDEN'))
        throw error;
    }
  }
  return null;
}

/**
 * @param {Db} db
 * @param {Identity} identity
 * @param {ObjectId[]} knowledgeIds
 * @param {ReadonlyMap<string, StudyPosition>} positions
 * @param {import('mongoose').mongo.Document[]} source
 * @param {ClientSession} [session]
 */
async function readKnowledgeCards(
  db,
  identity,
  knowledgeIds,
  positions,
  source,
  session,
) {
  if (!knowledgeIds.length) return [];
  const items = await db
    .collection('content_items')
    .find(
      {
        _id: { $in: knowledgeIds },
        kind: 'knowledge',
        status: { $in: ['published', 'hidden'] },
        publishedVersionId: { $type: 'objectId' },
      },
      { session },
    )
    .toArray();
  const byVersionId = new Map(
    source.map((version) => [String(version._id), version]),
  );
  const missing = items
    .filter(
      (item) =>
        item.status === 'published' &&
        !byVersionId.has(String(item.publishedVersionId)),
    )
    .map((item) => item.publishedVersionId);
  if (missing.length) {
    const versions = await findContentVersionsByIds(db, missing, { session });
    for (const version of versions)
      byVersionId.set(String(version._id), version);
  }
  /** @type {StudyCard[]} */
  const cards = [];
  for (const item of items) {
    const version =
      item.status === 'hidden'
        ? await findReadableHiddenVersion(db, identity, item, session)
        : byVersionId.get(String(item.publishedVersionId));
    if (version?.kind !== 'knowledge' || !item._id.equals(version.contentId))
      continue;
    const position =
      positions.get(`knowledge:${item._id}`) ??
      positionFor(item._id, item.createdAt);
    cards.push(knowledgeCard(toKnowledgeItemDto(version), position));
  }
  return cards;
}

/** @param {Db} db @param {string} ownerKey @param {string} deckId @param {ClientSession} [session] */
async function readPersonalDeck(db, ownerKey, deckId, session) {
  const _id = new ObjectId(deckId);
  const deck = await db
    .collection('personal_decks')
    .findOne({ _id, ownerKey }, { session });
  if (deck?.status === 'deleting') {
    throw new AppError({
      status: 410,
      code: 'RESOURCE_DELETING',
      message: 'Bộ thẻ đang được xóa.',
    });
  }
  if (deck?.status !== 'active') throw studyNotFound();
  const entries = await db
    .collection('deck_entries')
    .find(
      { ownerKey, deckId: _id },
      { projection: { cardKey: 1, createdAt: 1 }, session },
    )
    .toArray();
  const positions = new Map(
    entries
      .filter(
        ({ cardKey }) =>
          typeof cardKey === 'string' && studyCardKeyPattern.test(cardKey),
      )
      .map((entry) => [entry.cardKey, positionFor(entry._id, entry.createdAt)]),
  );
  const keys = [...positions.keys()];
  const manualIds = keys
    .filter((key) => key.startsWith('manual:'))
    .map((key) => new ObjectId(key.slice('manual:'.length)));
  const manual = manualIds.length
    ? await db
        .collection('manual_cards')
        .find(
          {
            _id: { $in: manualIds },
            ownerKey,
            status: 'active',
          },
          { session },
        )
        .toArray()
    : [];
  return {
    positions,
    knowledgeIds: keys
      .filter((key) => key.startsWith('knowledge:'))
      .map((key) => new ObjectId(key.slice('knowledge:'.length))),
    manualCards: manual.flatMap(({ _id, front, back, version }) => {
      const cardKey = `manual:${_id}`;
      const position = positions.get(cardKey);
      return position
        ? [{ cardKey, front, back, manualVersion: version, position }]
        : [];
    }),
  };
}

/** @param {Db} db @param {Identity} identity @param {StudyScope} scope @param {Date} now @param {ClientSession} [session] */
export async function resolveStudySet(db, identity, scope, now, session) {
  const ownerKey = identity.actorKey;
  const guest =
    identity.kind === 'guest'
      ? await readGuestTrial(db, identity, now, session)
      : null;
  if (
    guest &&
    (scope.type === 'personalDeck' ||
      (scope.type === 'topic' && scope.topicVersionId !== guest.deckVersionId))
  ) {
    throw studyNotFound();
  }
  const topicVersionId =
    scope.type === 'topic' ? scope.topicVersionId : guest?.deckVersionId;
  const source = topicVersionId
    ? await readTopicKnowledge(db, topicVersionId, identity, session)
    : [];
  const sourceContentIds = new Set(
    source.map((version) => String(version.contentId)),
  );
  /** @type {ObjectId[]} */
  let knowledgeIds;
  /** @type {StudyCard[]} */
  let manualCards = [];
  /** @type {Map<string, StudyPosition>} */
  let positions = new Map();
  if (scope.type === 'topic') {
    knowledgeIds = source.map((version) => version.contentId);
  } else if (scope.type === 'saved') {
    const saved = await listSavedItems(ownerKey)
      .session(session ?? null)
      .select('knowledgeId savedAt')
      .lean();
    const eligible = saved.filter(
      ({ knowledgeId }) => !guest || sourceContentIds.has(String(knowledgeId)),
    );
    knowledgeIds = eligible.map(({ knowledgeId, _id, savedAt }) => {
      positions.set(`knowledge:${knowledgeId}`, positionFor(_id, savedAt));
      return knowledgeId;
    });
  } else {
    ({ knowledgeIds, manualCards, positions } = await readPersonalDeck(
      db,
      ownerKey,
      scope.deckId,
      session,
    ));
  }
  const cards = await readKnowledgeCards(
    db,
    identity,
    knowledgeIds,
    positions,
    source,
    session,
  );
  return {
    ownerKey,
    scope,
    now,
    cards: [...cards, ...manualCards],
    guestExpiresAt: guest?.expiresAt,
  };
}
