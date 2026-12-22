'use client';

// A searchable list of choices inside a flyout. Type to narrow it, arrows to move, Enter to choose.
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { IconCheck } from '@/components/ui/icons';
import { matchPeople } from '@/lib/mentions';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Choices.module.css';

export type Choice = { id: string; name: string; checked: boolean; lead?: ReactNode };

type Props = {
  label: string;
  searchLabel: string;
  choices: Choice[];
  /** Several can be chosen; the list stays open. */
  multiple?: boolean;
  onPick: (id: string) => void;
  /** Said when there is nothing to choose from at all. */
  empty: string;
};

export function Choices({ label, searchLabel, choices, multiple, onPick, empty }: Props) {
  const { t } = useT();
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(() => Math.max(0, choices.findIndex((c) => c.checked && !multiple)));
  const shown = matchPeople(choices, query);
  const at = Math.min(active, shown.length - 1);
  const activeId = shown[at] ? `${id}-${shown[at]!.id}` : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if (e.key === 'Enter' || (e.key === ' ' && e.currentTarget.getAttribute('role') === 'listbox')) {
      e.preventDefault();
      if (shown[at]) onPick(shown[at]!.id);
    }
  }

  if (choices.length === 0) {
    return (
      <p className={styles.empty} data-first tabIndex={-1}>
        {empty}
      </p>
    );
  }

  return (
    <div className={styles.choices}>
      <input
        type="search"
        className={styles.search}
        aria-label={searchLabel}
        placeholder={searchLabel}
        role="combobox"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={activeId}
        dir={query ? 'auto' : undefined}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKey}
        data-first
      />
      <ul id={id} className={styles.list} role="listbox" aria-label={label} aria-multiselectable={multiple || undefined} tabIndex={0} onKeyDown={onKey} aria-activedescendant={activeId} data-first-touch>
        {shown.map((c, i) => (
          <li
            key={c.id}
            id={`${id}-${c.id}`}
            role="option"
            aria-selected={c.checked}
            className={styles.option}
            data-active={i === at || undefined}
            onPointerMove={() => setActive(i)}
            onClick={() => {
              setActive(i);
              onPick(c.id);
            }}
          >
            <span className={styles.mark} aria-hidden="true">
              {c.checked ? <IconCheck size={14} /> : null}
            </span>
            {c.lead}
            <bdi className="cut">{c.name}</bdi>
          </li>
        ))}
      </ul>
      {shown.length === 0 ? (
        <p className={styles.empty} role="status">
          {t('task.noMatch')}
        </p>
      ) : null}
    </div>
  );
}
