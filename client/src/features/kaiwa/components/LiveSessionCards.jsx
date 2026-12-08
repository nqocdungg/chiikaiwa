import { useState } from 'react';
import { Button } from '../../../components/ui/controls.jsx';
import { TopicLevelFilter } from '../../../components/ui/TopicLevelFilter.jsx';
import { DeckPicker } from './DeckPicker.jsx';
import { CardTable } from './CardTable.jsx';
import { ConsentBanner } from './ConsentBanner.jsx';
import { RoleCard } from './RoleCard.jsx';

/** @param {{session: import('../session-api.js').Session|null, cards: ReturnType<typeof import('../use-session-cards.js').useSessionCards>, identity: string, paused: boolean}} props */
export function LiveSessionCards({ session, cards, identity, paused }) {
  const [translated, setTranslated] = useState(false);
  const [level, setLevel] = useState('');
  const [enteredWithDeck] = useState(Boolean(session?.deckVersionId));
  if (!session) return null;
  const disabled = paused || cards.pending || session.status !== 'active';
  const controller = !!identity && session.controllerKey === identity;
  const current = session.currentCard;
  const pending = session.pendingAction;
  const partner = session.members.find(
    (member) => member.actorKey !== identity,
  );
  const slots = session.slots ?? [];
  const available = slots
    .filter((slot) => slot.status === 'faceDown')
    .map((slot) => slot.slot);
  const command = cards.command;
  const visibleDecks = level
    ? cards.decks.filter((deck) => deck.level === level)
    : cards.decks;
  const canTranslate = [
    current?.titleVietnamese,
    current?.contextVietnamese,
    current?.objectiveVietnamese,
    current?.myRoleVietnamese,
  ].some((text) => text?.trim());
  const actions = {
    swapRoles: 'swap',
    skip: 'skip',
    completeAndNext: 'complete',
  };
  return (
    <div className="ck-live-card" aria-busy={cards.pending || cards.loading}>
      {cards.error && (
        <div role="alert">
          <p>{cards.error}</p>
          {!session.deckVersionId && (
            <Button disabled={cards.loading} onClick={cards.retryLoad}>
              Tải lại danh sách
            </Button>
          )}
        </div>
      )}
      {!session.deckVersionId ? (
        <>
          {session.firstDrawExpired && (
            <p role="status">
              Chưa có thẻ nào được bốc. Hai bạn có thể chọn lại chủ đề.
            </p>
          )}
          {cards.decks.length > 0 && (
            <div className="ck-deck-filters">
              <TopicLevelFilter level={level} onChange={setLevel} />
            </div>
          )}
          {cards.loading && <p role="status">Đang tải bộ hội thoại…</p>}
          {!cards.loading && !cards.error && visibleDecks.length === 0 && (
            <p>
              {level
                ? `Chưa có bộ hội thoại ở trình độ ${level}.`
                : 'Chưa có bộ hội thoại có thể chọn.'}
            </p>
          )}
          <DeckPicker
            decks={visibleDecks.map((deck) => ({
              ...deck,
              count: deck.scenarioCount,
            }))}
            disabled={
              disabled || !controller || session.selectionRemainingMs <= 0
            }
            onSelect={(versionId) =>
              command('deck-selection', { deckVersionId: versionId })
            }
          />
        </>
      ) : current ? (
        <>
          {pending && pending.cardId === current.id && (
            <ConsentBanner
              consent={{
                action: /** @type {'swap'|'skip'|'complete'} */ (
                  actions[pending.kind]
                ),
                incoming: pending.proposedBy !== identity,
              }}
              partnerName={partner?.displayName?.trim() || 'Người kia'}
              scenarioTitle={current.title}
              disabled={disabled}
              onRespond={(accepted) =>
                command(`actions/${encodeURIComponent(pending.id)}/responses`, {
                  decision: accepted ? 'accept' : 'reject',
                })
              }
            />
          )}
          <RoleCard
            privateRole
            canTranslate={canTranslate}
            key={current.id}
            scenario={{
              title: current.title,
              vietnameseTitle: current.titleVietnamese,
              background: current.context,
              backgroundVi: current.contextVietnamese,
              sharedGoal: current.objective,
              sharedGoalVi: current.objectiveVietnamese,
              roles: [
                {
                  name: 'Vai của bạn',
                  nameVi: 'Vai của bạn',
                  situation: current.myRole,
                  situationVi: current.myRoleVietnamese,
                  goal: current.objective,
                  goalVi: current.objectiveVietnamese,
                  starter: '',
                },
              ],
            }}
            roleIndex={0}
            translated={translated && canTranslate}
            onTranslate={() => setTranslated((value) => !value)}
            longContent={false}
          />
        </>
      ) : available.length ? (
        <CardTable
          count={slots.length}
          slots={available}
          used={[]}
          disabled={
            disabled || !controller || session.firstDrawRemainingMs === 0
          }
          animateDeal={!enteredWithDeck && available.length === slots.length}
          onDraw={(slot) => command('draws', { slot })}
        />
      ) : (
        <div className="ck-empty">
          <h2>Đã đi hết bộ tình huống.</h2>
          <p>Hai bạn vẫn có thể trò chuyện hoặc rời phòng để xem tổng kết.</p>
        </div>
      )}
    </div>
  );
}
