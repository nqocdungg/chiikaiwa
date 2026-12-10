import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { collectLibraryItems } from '../library/library-api.js';
import { useLibraryPage, useLibraryWrite } from '../library/library-hooks.js';
import { LibraryMore, LibraryStatus } from '../library/LibraryParts.jsx';
import {
  addDeckCard,
  readDeckCardPage,
  readDeckPage,
} from './personal-decks-api.js';
import './personal-decks.css';

/** @param {{knowledge: import('../library/library-api.js').Knowledge, onClose: () => void}} props */
export function AddKnowledgeToDeck({ knowledge, onClose }) {
  const decks = useLibraryPage(readDeckPage);
  const { write, pending, error } = useLibraryWrite();
  const [already, setAlready] = useState(() => new Set());
  const cardKey = `knowledge:${knowledge.id}`;

  /** @param {import('./personal-decks-api.js').Deck} deck */
  function add(deck) {
    void write(
      `add:${deck.id}:${deck.version}:${cardKey}`,
      async (options) => {
        const cards = await collectLibraryItems(
          (cursor, signal) => readDeckCardPage(deck.id, cursor, signal),
          options.signal,
        );
        if (cards.some((card) => card.cardKey === cardKey)) {
          setAlready((ids) => new Set(ids).add(deck.id));
          return;
        }
        const updated = await addDeckCard(deck, cardKey, options);
        decks.setData(
          (items) =>
            items?.map((item) => (item.id === updated.id ? updated : item)) ??
            null,
        );
        setAlready((ids) => new Set(ids).add(deck.id));
      },
      decks.reload,
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={pending}
      title="Thêm kiến thức vào bộ"
      description={knowledge.expression}
      footer={
        <Button variant="secondary" disabled={pending} onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {error && (
        <p role="alert" className="ck-personal-alert">
          {error}
        </p>
      )}
      <LibraryStatus
        {...decks}
        empty={!decks.data?.length}
        retry={decks.reload}
        emptyText="Bạn chưa có bộ riêng. Tạo bộ trước khi thêm thẻ."
      >
        <ul className="ck-personal-picker-list">
          {decks.data?.map((deck) => (
            <li key={deck.id}>
              <span>{deck.name}</span>
              <Button
                size="compact"
                disabled={pending || already.has(deck.id)}
                onClick={() => add(deck)}
              >
                {already.has(deck.id) ? 'Đã trong bộ' : 'Thêm'}
              </Button>
            </li>
          ))}
        </ul>
      </LibraryStatus>
      <LibraryMore {...decks} />
      <Link className="ck-library-text-link" to="/decks" onClick={onClose}>
        Quản lý bộ riêng ›
      </Link>
    </Dialog>
  );
}
