import { useState } from 'react';
import { Button } from '../../../components/ui/controls.jsx';
import { useSessionCards } from '../use-session-cards.js';
import { DeckPicker } from './DeckPicker.jsx';
import { CardTable } from './CardTable.jsx';
import { ConsentBanner } from './ConsentBanner.jsx';
import { RoleCard } from './RoleCard.jsx';

/** @param {{live: ReturnType<typeof import('../use-session-room.js').useSessionRoom>, identity: string, paused: boolean}} props */
export function LiveSessionCards({ live, identity, paused }) {
  const session = live.session;
  const cards = useSessionCards(session, live.refresh);
  const [translated, setTranslated] = useState(false);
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
  const actions = {
    swapRoles: 'swap',
    skip: 'skip',
    completeAndNext: 'complete',
  };
  return (
    <div className="ck-live-card" aria-busy={cards.pending || cards.loading}>
      {!controller && (
        <Button disabled={disabled} onClick={() => command('control/claim')}>
          Lấy quyền điều khiển
        </Button>
      )}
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
          {cards.loading && <p role="status">Đang tải bộ hội thoại…</p>}
          {!cards.loading && !cards.error && cards.decks.length === 0 && (
            <p>Chưa có bộ hội thoại có thể chọn.</p>
          )}
          <DeckPicker
            decks={cards.decks.map((deck) => ({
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
          <RoleCard
            privateRole
            canTranslate={!!current.myRoleVietnamese}
            key={current.id}
            scenario={{
              title: current.title,
              vietnameseTitle: current.title,
              background: current.context,
              backgroundVi: current.context,
              sharedGoal: current.objective,
              sharedGoalVi: current.objective,
              roles: [
                {
                  name: 'Vai của bạn',
                  nameVi: 'Vai của bạn',
                  situation: current.myRole,
                  situationVi: current.myRoleVietnamese ?? current.myRole,
                  goal: current.objective,
                  goalVi: current.objective,
                  starter: '',
                },
              ],
            }}
            roleIndex={0}
            translated={translated && !!current.myRoleVietnamese}
            onTranslate={() => setTranslated((value) => !value)}
            longContent={false}
          />
          <div className="ck-scenario-actions">
            <Button
              disabled={disabled || !!pending}
              onClick={() =>
                command('actions', { kind: 'swapRoles', cardId: current.id })
              }
            >
              Đề nghị đổi vai
            </Button>
            <Button
              disabled={disabled || !!pending}
              onClick={() =>
                command('actions', { kind: 'skip', cardId: current.id })
              }
            >
              Bỏ qua tình huống
            </Button>
            <Button
              variant="primary"
              disabled={disabled || !!pending}
              onClick={() =>
                command('actions', {
                  kind: 'completeAndNext',
                  cardId: current.id,
                })
              }
            >
              Hoàn thành và tiếp tục
            </Button>
          </div>
          {pending && pending.cardId === current.id && (
            <ConsentBanner
              consent={{
                action: /** @type {'swap'|'skip'|'complete'} */ (
                  actions[pending.kind]
                ),
                incoming: pending.proposedBy !== identity,
              }}
              partnerName={partner?.displayName ?? 'Bạn luyện'}
              scenarioTitle={current.title}
              disabled={disabled}
              onRespond={(accepted) =>
                command(`actions/${encodeURIComponent(pending.id)}/responses`, {
                  decision: accepted ? 'accept' : 'reject',
                })
              }
            />
          )}
        </>
      ) : available.length ? (
        <CardTable
          count={slots.length}
          slots={available}
          used={[]}
          disabled={disabled || !controller}
          title="Bộ hội thoại đã chọn"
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
