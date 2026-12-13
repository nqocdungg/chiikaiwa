import { Icon } from '../../../components/ui/controls.jsx';
import { Badge, Card } from '../../../components/ui/surfaces.jsx';

/** @param {{decks: Array<{title: string, level: string, count: number, versionId: string}>, disabled: boolean, onSelect: (versionId: string) => void}} props */
export function DeckPicker({ decks, disabled, onSelect }) {
  return (
    <>
      <div className="ck-deck-list">
        {decks.map((deck) => (
          <Card
            key={deck.versionId}
            className="ck-conversation-set"
            interactive
            disabled={disabled}
            onClick={() => onSelect(deck.versionId)}
          >
            <Badge>{deck.level}</Badge>
            <div className="ck-deck-cover" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <h3>{deck.title}</h3>
            <div className="ck-deck-card-footer">
              <strong>{deck.count} tình huống</strong>
              <Icon name="arrow" size={16} />
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
