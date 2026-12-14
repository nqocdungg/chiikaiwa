import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { Button, Icon, IconButton } from '../../components/ui/controls.jsx';
import '../../components/ui/study-studio.css';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { Input } from '../../components/ui/forms.jsx';
import { ApiError } from '../../services/errors.js';
import { createIdempotencyKey } from '../../services/api-client.js';
import { collectLibraryItems, readSavedPage } from '../library/library-api.js';
import { useLibraryPage, useLibraryWrite } from '../library/library-hooks.js';
import { LibraryMore, LibraryStatus } from '../library/LibraryParts.jsx';
import {
  addDeckCard,
  createDeck,
  createManualCard,
  deleteDeck,
  deleteManualCard,
  editManualCard,
  readDeckById,
  readDeckCardPage,
  readDeckPage,
  readManualCardById,
  readManualCardPage,
  removeDeckCard,
  renameDeck,
} from './personal-decks-api.js';
import './personal-decks.css';

/** @typedef {import('./personal-decks-api.js').Deck} Deck */
/** @typedef {import('./personal-decks-api.js').ManualCard} ManualCard */
/** @typedef {import('./personal-decks-api.js').DeckCard} DeckCard */
/** @typedef {{kind: 'createDeck'|'renameDeck'|'createManual'|'createManualInDeck'|'editManual'|'deleteDeck'|'deleteManual'|'removeCard', card?: ManualCard, entry?: DeckCard}} Action */

const mascots = [
  'mascot_chiikawa_card_stack',
  'mascot_hachiware_show_card',
  'mascot_usagi_notebook_jump',
];

/** @param {unknown} error */
function isGone(error) {
  return error instanceof ApiError && [404, 410].includes(error.status);
}

/** @param {DeckCard} item */
function cardText(item) {
  return 'expression' in item.content
    ? [item.content.expression, item.content.meaning]
    : [item.content.front, item.content.back];
}

export function PersonalDecksPage() {
  const decks = useLibraryPage(readDeckPage, false, 'decks');
  const manuals = useLibraryPage(readManualCardPage, false, 'manuals');
  const [tab, setTab] = useState(/** @type {'decks'|'manuals'} */ ('decks'));
  const [activeDeck, setActiveDeck] = useState(/** @type {Deck|null} */ (null));
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [deletingDecks, setDeletingDecks] = useState(() => new Set());
  const [deletingManuals, setDeletingManuals] = useState(() => new Set());
  const [action, setAction] = useState(/** @type {Action|null} */ (null));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [fields, setFields] = useState(
    /** @type {Record<string,string>} */ ({}),
  );
  const createdForDeck = useRef(/** @type {ManualCard|null} */ (null));
  const addCreatedKey = useRef(/** @type {string|null} */ (null));
  const [manualCreatedForDeck, setManualCreatedForDeck] = useState(false);
  const { write, pending, error } = useLibraryWrite();

  /** @param {Action} next */
  function openAction(next) {
    createdForDeck.current = null;
    addCreatedKey.current = null;
    setManualCreatedForDeck(false);
    setName(next.kind === 'renameDeck' ? (activeDeck?.name ?? '') : '');
    setFront(next.card?.front ?? '');
    setBack(next.card?.back ?? '');
    setFields({});
    setAction(next);
  }

  /** @param {Deck} deck */
  function updateDeck(deck) {
    setActiveDeck((current) => (current?.id === deck.id ? deck : current));
    decks.setData(
      (items) =>
        items?.map((item) => (item.id === deck.id ? deck : item)) ?? null,
    );
  }

  /** @param {string} id @param {AbortSignal} signal */
  async function refreshDeck(id, signal) {
    const deck = await readDeckById(id, signal);
    if (deck) updateDeck(deck);
    else {
      setActiveDeck((current) => (current?.id === id ? null : current));
      decks.reload();
    }
  }

  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  function submit(event) {
    event.preventDefault();
    if (!action || pending) return;
    const deck = activeDeck;
    const trimmedName = name.trim();
    const problems = {};
    if (['createDeck', 'renameDeck'].includes(action.kind)) {
      if (!trimmedName || [...trimmedName].length > 100)
        problems.name = 'Tên bộ cần có 1–100 ký tự.';
    }
    if (
      ['createManual', 'createManualInDeck', 'editManual'].includes(action.kind)
    ) {
      if (!front.trim() || [...front].length > 2000)
        problems.front = 'Mặt hỏi cần có 1–2.000 ký tự.';
      if (!back.trim() || [...back].length > 2000)
        problems.back = 'Mặt đáp cần có 1–2.000 ký tự.';
    }
    setFields(problems);
    if (Object.keys(problems).length) return;
    const intent = JSON.stringify([
      action.kind,
      deck?.id,
      deck?.version,
      action.card?.id,
      action.card?.version,
      action.entry?.cardKey,
      trimmedName,
      front,
      back,
    ]);
    void write(
      intent,
      async (options) => {
        try {
          if (action.kind === 'createDeck') {
            const created = await createDeck(trimmedName, options);
            decks.setData((items) => [created, ...(items ?? [])]);
            setTab('decks');
          } else if (action.kind === 'renameDeck' && deck) {
            updateDeck(await renameDeck(deck, trimmedName, options));
          } else if (action.kind === 'deleteDeck' && deck) {
            await deleteDeck(deck, options);
            setDeletingDecks((ids) => new Set(ids).add(deck.id));
            void decks.reload().then(() => {
              setActiveDeck((current) =>
                current?.id === deck.id ? null : current,
              );
            });
          } else if (action.kind === 'createManual') {
            const created = await createManualCard({ front, back }, options);
            manuals.setData((items) => [created, ...(items ?? [])]);
            setTab('manuals');
          } else if (action.kind === 'createManualInDeck' && deck) {
            let created = createdForDeck.current;
            if (!created) {
              const newCard = await createManualCard({ front, back }, options);
              created = newCard;
              createdForDeck.current = newCard;
              setManualCreatedForDeck(true);
              manuals.setData((items) => [newCard, ...(items ?? [])]);
            }
            const addKey = addCreatedKey.current ?? createIdempotencyKey();
            addCreatedKey.current = addKey;
            try {
              updateDeck(
                await addDeckCard(deck, created.cardKey, {
                  ...options,
                  idempotencyKey: addKey,
                }),
              );
              setDetailRefresh((value) => value + 1);
              createdForDeck.current = null;
              addCreatedKey.current = null;
              setManualCreatedForDeck(false);
            } catch (cause) {
              if (cause instanceof ApiError && cause.isVersionConflict())
                addCreatedKey.current = null;
              throw cause;
            }
          } else if (action.kind === 'editManual' && action.card) {
            const updated = await editManualCard(
              action.card,
              { front, back },
              options,
            );
            manuals.setData(
              (items) =>
                items?.map((item) =>
                  item.id === updated.id ? updated : item,
                ) ?? null,
            );
          } else if (action.kind === 'deleteManual' && action.card) {
            const card = action.card;
            await deleteManualCard(card, options);
            setDeletingManuals((ids) => new Set(ids).add(card.id));
            void manuals.reload();
          } else if (action.kind === 'removeCard' && action.entry && deck) {
            await removeDeckCard(deck, action.entry.cardKey, options);
            await refreshDeck(deck.id, options.signal);
          }
          setAction(null);
        } catch (cause) {
          if (cause instanceof ApiError) setFields(cause.getFieldErrors());
          if (deck && isGone(cause) && action.kind !== 'removeCard') {
            setActiveDeck(null);
            decks.reload();
            if (action.kind === 'createManualInDeck') {
              setAction(null);
              setTab('manuals');
            }
          }
          if (action.kind === 'removeCard' && isGone(cause)) {
            setAction(null);
            setDetailRefresh((value) => value + 1);
          }
          if (action.card && isGone(cause)) {
            setAction(null);
            manuals.reload();
          }
          throw cause;
        }
      },
      () => {
        decks.reload();
        manuals.reload();
        if (deck) {
          void readDeckById(deck.id, new AbortController().signal)
            .then((fresh) => {
              setActiveDeck((current) =>
                current?.id === deck.id ? fresh : current,
              );
              if (action.kind === 'removeCard')
                setDetailRefresh((value) => value + 1);
            })
            .catch((cause) => {
              if (isGone(cause))
                setActiveDeck((current) =>
                  current?.id === deck.id ? null : current,
                );
            });
        }
        if (action.card) {
          const cardId = action.card.id;
          void readManualCardById(cardId, new AbortController().signal)
            .then((fresh) => {
              setAction((current) =>
                current?.card?.id === fresh.id
                  ? { ...current, card: fresh }
                  : current,
              );
              manuals.setData(
                (items) =>
                  items?.map((item) => (item.id === fresh.id ? fresh : item)) ??
                  null,
              );
            })
            .catch((cause) => {
              if (isGone(cause))
                setAction((current) =>
                  current?.card?.id === cardId ? null : current,
                );
            });
        }
      },
    );
  }

  return (
    <section className="ck-personal" data-screen-id="SC-13">
      <div className="ck-personal-hero">
        <div>
          <Link
            className="ck-button ck-button--ghost ck-personal-back"
            to="/saved"
          >
            ‹ Về Ôn cá nhân
          </Link>
          <h1>Góc thẻ của mình</h1>
          <p>Cùng xếp thẻ, viết câu hỏi và ôn mỗi ngày nhé!</p>
        </div>
        <div className="ck-personal-hero-art" aria-hidden="true">
          <AssetImage assetId="mascot_momonga_flashcard" alt="" />
          <AssetImage assetId="mascot_kurimanju_notebook" alt="" />
        </div>
      </div>

      <div className="ck-personal-panel">
        <div className="ck-personal-toolbar">
          <div className="ck-personal-toolbar-main">
            <div
              className="ck-personal-tabs"
              role="tablist"
              aria-label="Góc thẻ"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'decks'}
                onClick={() => {
                  setTab('decks');
                  setActiveDeck(null);
                }}
              >
                Bộ riêng
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'manuals'}
                onClick={() => {
                  setTab('manuals');
                  setActiveDeck(null);
                }}
              >
                Thẻ thủ công
              </button>
            </div>
            <p>
              {tab === 'decks'
                ? 'Sắp thẻ đã lưu và thẻ thủ công vào bộ để học cùng nhau.'
                : 'Viết mặt hỏi và mặt đáp theo cách bạn dễ nhớ nhất.'}
            </p>
          </div>
          <div className="ck-personal-toolbar-actions">
            <Button
              variant="ghost"
              leadingIcon={<Icon name="plus" size={18} />}
              className="ck-personal-create"
              disabled={pending}
              onClick={() =>
                openAction({
                  kind: tab === 'decks' ? 'createDeck' : 'createManual',
                })
              }
            >
              {tab === 'decks' ? 'Tạo bộ mới' : 'Tạo thẻ mới'}
            </Button>
            {(decks.data?.some((deck) => deletingDecks.has(deck.id)) ||
              manuals.data?.some((card) => deletingManuals.has(card.id))) && (
              <Button
                variant="ghost"
                onClick={() => {
                  decks.reload();
                  manuals.reload();
                }}
              >
                Tải lại danh sách
              </Button>
            )}
          </div>
        </div>

        {error && (
          <p className="ck-personal-alert" role="alert">
            {error}
          </p>
        )}
        {tab === 'decks' ? (
          activeDeck ? (
            <DeckDetail
              key={`${activeDeck.id}:${activeDeck.version}:${detailRefresh}`}
              deck={activeDeck}
              deleting={deletingDecks.has(activeDeck.id)}
              deletingManuals={deletingManuals}
              busy={pending}
              onBack={() => setActiveDeck(null)}
              onAction={openAction}
              onAdd={() => setAdding(true)}
              onGone={() => {
                setActiveDeck(null);
                decks.reload();
              }}
            />
          ) : (
            <>
              <h2>Bộ của bạn</h2>
              <LibraryStatus
                {...decks}
                empty={!decks.data?.length}
                retry={decks.reload}
                emptyText="Bạn chưa có bộ riêng. Tạo một bộ để sắp xếp thẻ muốn học."
              >
                <div className="ck-personal-deck-grid">
                  {decks.data?.map((deck, index) => (
                    <button
                      className="ck-personal-deck"
                      type="button"
                      key={deck.id}
                      disabled={deletingDecks.has(deck.id)}
                      onClick={() => setActiveDeck(deck)}
                    >
                      <AssetImage
                        assetId={mascots[index % mascots.length]}
                        alt=""
                      />
                      <strong>{deck.name}</strong>
                      <span>
                        {deletingDecks.has(deck.id) ? 'Đang xóa…' : 'Mở bộ ›'}
                      </span>
                    </button>
                  ))}
                </div>
              </LibraryStatus>
              <LibraryMore {...decks} />
            </>
          )
        ) : (
          <>
            <h2>Thẻ của bạn</h2>
            <LibraryStatus
              {...manuals}
              empty={!manuals.data?.length}
              retry={manuals.reload}
              emptyText="Bạn chưa viết thẻ nào. Tạo thẻ với mặt hỏi và mặt đáp của riêng mình."
            >
              <div className="ck-personal-manual-list">
                {manuals.data?.map((card) => (
                  <article key={card.id} className="ck-personal-manual">
                    <div>
                      <small>Mặt hỏi</small>
                      <strong>{card.front}</strong>
                    </div>
                    <div>
                      <small>Mặt đáp</small>
                      <p>{card.back}</p>
                    </div>
                    <div className="ck-personal-row-actions">
                      {deletingManuals.has(card.id) ? (
                        <span role="status">Đang xóa…</span>
                      ) : (
                        <>
                          <IconButton
                            name="edit"
                            label="Sửa"
                            disabled={pending}
                            onClick={() =>
                              openAction({ kind: 'editManual', card })
                            }
                          />
                          <IconButton
                            name="trash"
                            label="Xóa"
                            className="ck-personal-delete-icon"
                            disabled={pending}
                            onClick={() =>
                              openAction({ kind: 'deleteManual', card })
                            }
                          />
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </LibraryStatus>
            <LibraryMore {...manuals} />
          </>
        )}
      </div>

      {activeDeck && adding && !deletingDecks.has(activeDeck.id) && (
        <AddCardDialog
          deck={activeDeck}
          deletingManuals={deletingManuals}
          onClose={() => setAdding(false)}
          onAdded={updateDeck}
          onGone={() => {
            setActiveDeck(null);
            decks.reload();
          }}
          onCreateManual={() => {
            setAdding(false);
            openAction({ kind: 'createManualInDeck' });
          }}
        />
      )}
      {action && (
        <Dialog
          open
          onClose={() => setAction(null)}
          closeDisabled={pending}
          size={
            ['createManual', 'createManualInDeck', 'editManual'].includes(
              action.kind,
            )
              ? 'form'
              : 'compact'
          }
          title={
            {
              createDeck: 'Tạo bộ mới',
              renameDeck: 'Đổi tên bộ',
              createManual: 'Tạo thẻ thủ công',
              createManualInDeck: 'Tạo thẻ và thêm vào bộ',
              editManual: 'Sửa thẻ thủ công',
              deleteDeck: 'Xóa bộ riêng?',
              deleteManual: 'Xóa thẻ thủ công?',
              removeCard: 'Bỏ thẻ khỏi bộ?',
            }[action.kind]
          }
          footer={
            <>
              <Button onClick={() => setAction(null)} disabled={pending}>
                Hủy
              </Button>
              <Button
                type="submit"
                form="personal-action-form"
                variant={
                  action.kind.startsWith('delete') ? 'danger' : 'primary'
                }
                loading={pending}
              >
                {action.kind === 'createManualInDeck' && manualCreatedForDeck
                  ? 'Thử thêm vào bộ'
                  : {
                      createDeck: 'Tạo bộ',
                      renameDeck: 'Lưu tên',
                      createManual: 'Lưu thẻ',
                      createManualInDeck: 'Tạo và thêm vào bộ',
                      editManual: 'Lưu thay đổi',
                      deleteDeck: 'Xóa bộ',
                      deleteManual: 'Xóa thẻ',
                      removeCard: 'Bỏ khỏi bộ',
                    }[action.kind]}
              </Button>
            </>
          }
        >
          <form id="personal-action-form" onSubmit={submit}>
            {['createDeck', 'renameDeck'].includes(action.kind) && (
              <Input
                id="personal-deck-name"
                label="Tên bộ"
                value={name}
                onChange={(event) => setName(event.target.value)}
                error={fields.name}
                required
              />
            )}
            {['createManual', 'createManualInDeck', 'editManual'].includes(
              action.kind,
            ) && (
              <div className="ck-personal-fields">
                <label>
                  Mặt hỏi
                  <textarea
                    value={front}
                    onChange={(event) => setFront(event.target.value)}
                    disabled={
                      action.kind === 'createManualInDeck' &&
                      manualCreatedForDeck
                    }
                    aria-invalid={Boolean(fields.front)}
                    aria-describedby={fields.front ? 'front-error' : undefined}
                    required
                  />
                </label>
                {fields.front && (
                  <p id="front-error" role="alert">
                    {fields.front}
                  </p>
                )}
                <label>
                  Mặt đáp
                  <textarea
                    value={back}
                    onChange={(event) => setBack(event.target.value)}
                    disabled={
                      action.kind === 'createManualInDeck' &&
                      manualCreatedForDeck
                    }
                    aria-invalid={Boolean(fields.back)}
                    aria-describedby={fields.back ? 'back-error' : undefined}
                    required
                  />
                </label>
                {fields.back && (
                  <p id="back-error" role="alert">
                    {fields.back}
                  </p>
                )}
              </div>
            )}
            {action.kind === 'createManualInDeck' &&
              manualCreatedForDeck &&
              !pending && (
                <p role="status">
                  Thẻ đã được lưu. Chưa thêm được vào bộ; bấm lại để thử tiếp.
                </p>
              )}
            {action.kind === 'deleteDeck' && (
              <p>
                Chỉ xóa bộ “{activeDeck?.name}” và quan hệ với các thẻ. Thẻ gốc
                và tiến độ ôn vẫn được giữ.
              </p>
            )}
            {action.kind === 'deleteManual' && (
              <p>
                Xóa thẻ này cùng log và tiến độ ôn của chính nó, kể cả khi thẻ
                nằm trong nhiều bộ. Số lượt ôn tổng hợp vẫn được giữ.
              </p>
            )}
            {action.kind === 'removeCard' && (
              <p>
                Chỉ bỏ thẻ này khỏi bộ “{activeDeck?.name}”. Thẻ và tiến độ ôn
                vẫn được giữ.
              </p>
            )}
            {error && (
              <p className="ck-personal-alert" role="alert">
                {error}
              </p>
            )}
          </form>
        </Dialog>
      )}
    </section>
  );
}

/** @param {{deck: Deck, deleting: boolean, deletingManuals: Set<string>, busy: boolean, onBack: () => void, onAction: (action: Action) => void, onAdd: () => void, onGone: () => void}} props */
function DeckDetail({
  deck,
  deleting,
  deletingManuals,
  busy,
  onBack,
  onAction,
  onAdd,
  onGone,
}) {
  const load = useCallback(
    (/** @type {string|null} */ cursor, /** @type {AbortSignal} */ signal) =>
      readDeckCardPage(deck.id, cursor, signal),
    [deck.id],
  );
  const cards = useLibraryPage(load);
  const gone = isGone(cards.error);
  const resourceDeleting =
    cards.error instanceof ApiError && cards.error.status === 410;
  const containsDeletingCard = cards.data?.some(
    (item) =>
      item.cardKey.startsWith('manual:') &&
      deletingManuals.has(item.cardKey.slice('manual:'.length)),
  );

  return (
    <div className="ck-personal-detail">
      <Button variant="ghost" onClick={onBack}>
        ‹ Tất cả bộ
      </Button>
      <div className="ck-personal-detail-head">
        <div>
          <span className="ck-personal-detail-label">Bộ riêng của bạn</span>
          <h2>{deck.name}</h2>
          {deleting && (
            <p role="status">
              Đang xóa bộ… Không thể thêm thẻ hoặc bắt đầu học.
            </p>
          )}
        </div>
        <div className="ck-personal-row-actions">
          <IconButton
            name="edit"
            label="Đổi tên"
            disabled={busy || deleting || gone}
            onClick={() => onAction({ kind: 'renameDeck' })}
          />
          <IconButton
            name="trash"
            label="Xóa bộ"
            className="ck-personal-delete-icon"
            disabled={busy || deleting || gone}
            onClick={() => onAction({ kind: 'deleteDeck' })}
          />
        </div>
      </div>
      {!deleting && !gone && (
        <>
          {(cards.pending || cards.error || Boolean(cards.data?.length)) && (
            <div className="ck-personal-detail-actions">
              <Button
                variant="primary"
                className="ck-home-action ck-home-action--main ck-personal-add-cta"
                leadingIcon={
                  <Icon name="plus" size={18} className="ck-home-glyph" />
                }
                disabled={busy}
                onClick={onAdd}
              >
                Thêm thẻ vào bộ
              </Button>
              {containsDeletingCard ? (
                <span role="status">
                  Có thẻ đang xóa; tải lại bộ trước khi học.
                </span>
              ) : cards.data?.length ? (
                <Link
                  className="ck-button ck-button--secondary"
                  to={`/study?scope=personalDeck&deckId=${encodeURIComponent(deck.id)}&mode=all`}
                >
                  Học bộ này
                </Link>
              ) : null}
            </div>
          )}
          {!cards.pending && !cards.error && !cards.data?.length ? (
            <div className="ck-personal-empty">
              <AssetImage assetId="mascot_hachiware_show_card" alt="" />
              <div>
                <h3>Bộ này còn trống</h3>
                <p>Chọn thẻ đã lưu hoặc thẻ thủ công để bắt đầu học bộ.</p>
                <Button
                  variant="primary"
                  className="ck-home-action ck-home-action--main ck-personal-add-cta"
                  leadingIcon={
                    <Icon name="plus" size={18} className="ck-home-glyph" />
                  }
                  disabled={busy}
                  onClick={onAdd}
                >
                  Thêm thẻ vào bộ
                </Button>
              </div>
            </div>
          ) : (
            <LibraryStatus
              {...cards}
              empty={!cards.data?.length}
              retry={cards.reload}
              emptyText="Bộ này chưa có thẻ. Thêm thẻ nguồn hoặc thẻ thủ công để bắt đầu."
            >
              <div className="ck-personal-manual-list">
                {cards.data?.map((item) => {
                  const [front, back] = cardText(item);
                  return (
                    <article className="ck-personal-manual" key={item.cardKey}>
                      <div>
                        <small>
                          {item.cardKey.startsWith('manual:')
                            ? 'Thẻ thủ công'
                            : 'Từ học liệu'}
                        </small>
                        <strong lang="ja">{front}</strong>
                      </div>
                      <div>
                        <small>Mặt đáp / nghĩa</small>
                        <p>{back}</p>
                      </div>
                      <div className="ck-personal-row-actions">
                        {item.cardKey.startsWith('manual:') &&
                        deletingManuals.has(
                          item.cardKey.slice('manual:'.length),
                        ) ? (
                          <span role="status">Thẻ đang xóa…</span>
                        ) : (
                          <Button
                            variant="ghost"
                            size="compact"
                            leadingIcon={<Icon name="trash" size={16} />}
                            disabled={busy}
                            onClick={() =>
                              onAction({ kind: 'removeCard', entry: item })
                            }
                          >
                            Bỏ khỏi bộ
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </LibraryStatus>
          )}
          <LibraryMore {...cards} />
        </>
      )}
      {gone && !deleting && (
        <div className="ck-personal-state" role="status">
          <p>
            {resourceDeleting
              ? 'Bộ hoặc thẻ trong bộ đang được xóa. Hãy tải lại để xem trạng thái mới.'
              : 'Bộ hoặc thẻ trong bộ không còn truy cập được.'}
          </p>
          {resourceDeleting && (
            <Button onClick={cards.reload}>Tải lại bộ</Button>
          )}
          <Button onClick={onGone}>Về danh sách bộ</Button>
        </div>
      )}
      {deleting && (
        <div className="ck-personal-state">
          <AssetImage assetId="mascot_hachiware_show_card" alt="" />
          <p>Đang xóa bộ. Thẻ và tiến độ ôn của bạn được giữ.</p>
          <Button onClick={onBack}>Về danh sách bộ</Button>
        </div>
      )}
    </div>
  );
}

/** @param {{deck: Deck, deletingManuals: Set<string>, onClose: () => void, onAdded: (deck: Deck) => void, onGone: () => void, onCreateManual: () => void}} props */
function AddCardDialog({
  deck,
  deletingManuals,
  onClose,
  onAdded,
  onGone,
  onCreateManual,
}) {
  const saved = useLibraryPage(readSavedPage);
  const manuals = useLibraryPage(readManualCardPage);
  const loadCards = useCallback(
    async (
      /** @type {string|null} */ _cursor,
      /** @type {AbortSignal} */ signal,
    ) => ({
      items: await collectLibraryItems(
        (cursor, requestSignal) =>
          readDeckCardPage(deck.id, cursor, requestSignal),
        signal,
      ),
    }),
    [deck.id],
  );
  const current = useLibraryPage(loadCards);
  const [source, setSource] = useState(
    /** @type {'saved'|'manual'} */ ('saved'),
  );
  const [added, setAdded] = useState(() => new Set());
  const { write, pending, error } = useLibraryWrite();
  const keys = new Set([
    ...(current.data?.map((item) => item.cardKey) ?? []),
    ...added,
  ]);
  const page = source === 'saved' ? saved : manuals;

  /** @param {string} key */
  function add(key) {
    void write(
      `add:${deck.id}:${deck.version}:${key}`,
      async (options) => {
        onAdded(await addDeckCard(deck, key, options));
        setAdded((items) => new Set(items).add(key));
        current.reload();
      },
      () => {
        current.reload();
        void readDeckById(deck.id, new AbortController().signal)
          .then((fresh) => {
            if (fresh) onAdded(fresh);
            else onGone();
            onClose();
          })
          .catch(onClose);
      },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={pending}
      title="Thêm thẻ vào bộ"
      description={`Bộ: ${deck.name}`}
      size="form"
      footer={
        <Button variant="secondary" disabled={pending} onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <div className="ck-personal-picker-tabs">
        <Button
          variant="ghost"
          aria-pressed={source === 'saved'}
          onClick={() => setSource('saved')}
        >
          Kiến thức đã lưu
        </Button>
        <Button
          variant="ghost"
          aria-pressed={source === 'manual'}
          onClick={() => setSource('manual')}
        >
          Thẻ thủ công
        </Button>
      </div>
      {source === 'manual' && (
        <Button
          variant="ghost"
          leadingIcon={<Icon name="plus" size={18} />}
          disabled={pending}
          onClick={onCreateManual}
        >
          Tạo thẻ mới và thêm vào bộ
        </Button>
      )}
      {error && (
        <p className="ck-personal-alert" role="alert">
          {error}
        </p>
      )}
      <LibraryStatus
        {...page}
        empty={!page.data?.length}
        retry={page.reload}
        emptyText={
          source === 'saved'
            ? 'Bạn chưa lưu kiến thức nào. Hãy lưu một mục từ kho chủ đề trước.'
            : 'Bạn chưa có thẻ thủ công.'
        }
      >
        <ul className="ck-personal-picker-list">
          {(source === 'saved' ? (saved.data ?? []) : (manuals.data ?? [])).map(
            (item) => {
              const key =
                'knowledge' in item
                  ? `knowledge:${item.knowledge.id}`
                  : item.cardKey;
              const title =
                'knowledge' in item ? item.knowledge.expression : item.front;
              return (
                <li key={key}>
                  <span lang="ja">{title}</span>
                  {key.startsWith('manual:') &&
                  deletingManuals.has(key.slice('manual:'.length)) ? (
                    <span>Đang xóa</span>
                  ) : (
                    <IconButton
                      name={keys.has(key) ? 'check' : 'plus'}
                      label={
                        keys.has(key)
                          ? `Đã trong bộ: ${title}`
                          : `Thêm ${title} vào bộ`
                      }
                      className={
                        keys.has(key) ? 'ck-personal-picker-added' : ''
                      }
                      disabled={
                        pending ||
                        current.pending ||
                        Boolean(current.error) ||
                        keys.has(key)
                      }
                      onClick={() => add(key)}
                    />
                  )}
                </li>
              );
            },
          )}
        </ul>
      </LibraryStatus>
      {Boolean(current.error) && (
        <p className="ck-personal-alert" role="alert">
          Không kiểm tra được thẻ đang có trong bộ.{' '}
          <Button onClick={current.reload}>Thử lại</Button>
        </p>
      )}
      <LibraryMore {...page} />
      {source === 'saved' && (
        <p className="ck-personal-picker-foot">
          <Link to="/topics" onClick={onClose}>
            Khám phá kho chủ đề
          </Link>
        </p>
      )}
    </Dialog>
  );
}
