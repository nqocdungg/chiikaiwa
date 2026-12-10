import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button, IconButton } from '../../components/ui/controls.jsx';
import { ApiError } from '../../services/errors.js';
import { collectLibraryItems } from '../library/library-api.js';
import { useLibraryPage, useLibraryWrite } from '../library/library-hooks.js';
import { LibraryMore, LibraryStatus } from '../library/LibraryParts.jsx';
import {
  addDeckCard,
  readDeckCardPage,
  readDeckPage,
} from './personal-decks-api.js';
import './personal-decks.css';

/** @param {{deck: import('./personal-decks-api.js').Deck, cardKey: string, added: boolean, pending: boolean, onAdd: () => void}} props */
function DeckPickerRow({ deck, cardKey, added, pending, onAdd }) {
  const [membership, setMembership] = useState('loading');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function checkMembership() {
      setMembership('loading');
      try {
        const matches = await collectLibraryItems(
          (cursor, signal) => readDeckCardPage(deck.id, cursor, signal),
          controller.signal,
          (card) => card.cardKey === cardKey,
        );
        if (!controller.signal.aborted)
          setMembership(matches.length ? 'added' : 'available');
      } catch (error) {
        if (controller.signal.aborted) return;
        setMembership(
          error instanceof ApiError && [404, 410].includes(error.status)
            ? 'unavailable'
            : 'error',
        );
      }
    }
    void checkMembership();
    return () => controller.abort();
  }, [deck.id, deck.version, cardKey, retry]);

  const isAdded = added || membership === 'added';
  return (
    <li className="ck-personal-source-row">
      <span className="ck-personal-source-row__name">{deck.name}</span>
      {membership === 'error' && !added ? (
        <Button
          size="compact"
          variant="secondary"
          disabled={pending}
          onClick={() => setRetry((value) => value + 1)}
        >
          Thử lại
        </Button>
      ) : membership === 'unavailable' && !added ? (
        <span className="ck-personal-source-row__status">Không khả dụng</span>
      ) : (
        <IconButton
          name={isAdded ? 'check' : 'plus'}
          label={
            isAdded
              ? `Đã có trong bộ ${deck.name}`
              : membership === 'loading'
                ? `Đang kiểm tra bộ ${deck.name}`
                : `Thêm vào bộ ${deck.name}`
          }
          className={isAdded ? 'ck-personal-source-row__added' : ''}
          disabled={pending || isAdded || membership !== 'available'}
          onClick={onAdd}
        />
      )}
    </li>
  );
}

/** @param {{knowledge: import('../library/library-api.js').Knowledge, onClose: () => void, id?: string, triggerRef?: import('react').RefObject<HTMLButtonElement|null>}} props */
export function AddKnowledgeToDeck({ knowledge, onClose, id, triggerRef }) {
  const decks = useLibraryPage(readDeckPage);
  const { write, pending, error } = useLibraryWrite();
  const [already, setAlready] = useState(() => new Set());
  const [above, setAbove] = useState(false);
  const pickerRef = useRef(/** @type {HTMLElement|null} */ (null));
  const cardKey = `knowledge:${knowledge.id}`;

  useEffect(() => {
    function updatePlacement() {
      const trigger = triggerRef?.current?.getBoundingClientRect();
      const height = pickerRef.current?.offsetHeight;
      if (!trigger || !height) return;
      setAbove(
        trigger.bottom + height + 8 > window.innerHeight - 16 &&
          trigger.top - height - 8 >= 16,
      );
    }
    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    window.addEventListener('scroll', updatePlacement, true);
    return () => {
      window.removeEventListener('resize', updatePlacement);
      window.removeEventListener('scroll', updatePlacement, true);
    };
  }, [decks.data, decks.pending, triggerRef]);

  useEffect(() => {
    /** @param {PointerEvent} event */
    function closeOutside(event) {
      if (
        !pending &&
        event.target instanceof Node &&
        !pickerRef.current?.contains(event.target) &&
        !triggerRef?.current?.contains(event.target)
      )
        onClose();
    }

    /** @param {KeyboardEvent} event */
    function closeOnEscape(event) {
      if (event.key !== 'Escape' || pending) return;
      event.preventDefault();
      onClose();
      triggerRef?.current?.focus();
    }

    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [onClose, pending, triggerRef]);

  /** @param {import('./personal-decks-api.js').Deck} deck */
  function add(deck) {
    void write(
      `add:${deck.id}:${deck.version}:${cardKey}`,
      async (options) => {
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
    <section
      ref={pickerRef}
      id={id}
      className={`ck-personal-source-picker${above ? ' ck-personal-source-picker--above' : ''}`}
      aria-label={`Thêm ${knowledge.expression} vào bộ riêng`}
    >
      <div className="ck-personal-source-picker__heading">
        <strong>Chọn bộ cho {knowledge.expression}</strong>
        <IconButton
          name="close"
          label="Đóng danh sách bộ"
          disabled={pending}
          onClick={() => {
            onClose();
            triggerRef?.current?.focus();
          }}
        />
      </div>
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
            <DeckPickerRow
              key={deck.id}
              deck={deck}
              cardKey={cardKey}
              added={already.has(deck.id)}
              pending={pending}
              onAdd={() => add(deck)}
            />
          ))}
        </ul>
      </LibraryStatus>
      <LibraryMore {...decks} />
      <Link className="ck-library-text-link" to="/decks" onClick={onClose}>
        Quản lý bộ riêng ›
      </Link>
    </section>
  );
}
