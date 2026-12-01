import { useEffect, useId, useRef, useState } from 'react';
import { Button, Icon } from '../../components/ui/controls.jsx';

/** @param {{level: string, levels: string[], query: string, onChange: (level: string, query: string) => void}} props */
export function TopicCatalogControls({ level, levels, query, onChange }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const search = useRef(/** @type {HTMLDivElement|null} */ (null));
  const trigger = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  const searchId = useId();

  useEffect(() => {
    if (!searchOpen) return;
    input.current?.focus();

    /** @param {PointerEvent} event */
    function dismissOutside(event) {
      if (
        event.target instanceof Node &&
        !search.current?.contains(event.target)
      ) {
        setSearchOpen(false);
      }
    }

    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [searchOpen]);

  function closeSearch() {
    setSearchOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="ck-topic-island__controls">
      <div className="ck-topic-levels" role="group" aria-label="Trình độ">
        {['', ...levels].map((item) => (
          <Button
            key={item}
            variant="secondary"
            size="compact"
            className="ck-topic-filter"
            type="button"
            aria-pressed={level === item}
            onClick={() => {
              setSearchOpen(false);
              if (item !== level) onChange(item, query);
            }}
          >
            {item || 'Tất cả'}
          </Button>
        ))}
      </div>
      <div
        className="ck-topic-search"
        data-expanded={searchOpen}
        data-active={Boolean(query)}
        ref={search}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && searchOpen) {
            event.preventDefault();
            closeSearch();
          }
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            setSearchOpen(false);
          }
        }}
      >
        <div className="ck-topic-search__pill">
          <button
            type="button"
            className="ck-topic-search__trigger"
            ref={trigger}
            aria-label="Tìm bộ chủ đề"
            aria-expanded={searchOpen}
            aria-controls={searchId}
            title={query || undefined}
            onClick={() => {
              if (searchOpen) {
                closeSearch();
              } else {
                if (input.current) input.current.value = query;
                setSearchOpen(true);
              }
            }}
          >
            <Icon name={searchOpen ? 'close' : 'search'} size={18} />
          </button>
          <form
            id={searchId}
            inert={!searchOpen}
            aria-hidden={!searchOpen}
            className="ck-topic-search__form"
            role="search"
            aria-label="Tìm bộ chủ đề"
            onSubmit={(event) => {
              event.preventDefault();
              const next = input.current?.value.trim() ?? '';
              if (next !== query) onChange(level, next);
              closeSearch();
            }}
          >
            <input
              key={query}
              ref={input}
              name="q"
              type="search"
              aria-label="Từ khóa"
              placeholder="Tìm chủ đề…"
              defaultValue={query}
            />
            <button type="submit">Tìm</button>
          </form>
        </div>
      </div>
    </div>
  );
}
