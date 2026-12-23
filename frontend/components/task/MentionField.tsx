'use client';

// A text field where typing @ offers the members of the workspace. It shows names and gives back ids
// (lib/mentions.ts). The list sits above or below the field, so that it works with a finger and in both directions.
import { useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { useT } from '@/components/i18n/LocaleProvider';
import { applyEdit, insertMention, matchPeople, project, queryAt, toWire, type NameOf } from '@/lib/mentions';
import styles from './MentionField.module.css';

export type Mentionable = { userId: string; name: string; color: string };
export type MentionHandle = { focus: () => void; mention: () => void };

type Props = {
  /** The stored form, with `@[user id]`. */
  value: string;
  onChange: (value: string) => void;
  /** Who can be mentioned: members only. */
  people: Mentionable[];
  nameOf: NameOf;
  label: string;
  /** The list of people opens above the field, for a field at the bottom of the screen. */
  above?: boolean;
  id?: string;
  placeholder?: string;
  maxLength: number;
  rows?: number;
  className?: string;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onSubmit?: () => void;
  onFocus?: () => void;
  onBlur?: (e: FocusEvent<HTMLTextAreaElement>) => void;
  onEscape?: () => void;
  handle?: Ref<MentionHandle>;
};

export function MentionField(p: Props) {
  const { t } = useT();
  const listId = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const wantedCaret = useRef<number | null>(null);
  const shown = useMemo(() => project(p.value, p.nameOf), [p.value, p.nameOf]);

  const at = focused ? queryAt(shown, caret) : null;
  const found = at ? matchPeople(p.people, at.query).slice(0, 6) : [];
  const open = at !== null && at.from !== dismissed && found.length > 0;
  const current = Math.min(active, found.length - 1);

  useImperativeHandle(p.handle, () => ({
    focus: () => box.current?.focus(),
    /** Types the @ for someone who doesn't know about it, or has no such key at hand. */
    mention: () => {
      const el = box.current;
      if (!el) return;
      const from = el.selectionStart;
      const gap = from > 0 && !/\s/.test(shown.text[from - 1]!) ? ' ' : '';
      const next = shown.text.slice(0, from) + gap + '@' + shown.text.slice(el.selectionEnd);
      const edit = applyEdit(shown, next, from + gap.length + 1);
      wantedCaret.current = edit.caret;
      setCaret(edit.caret);
      setDismissed(null);
      el.focus();
      p.onChange(toWire(edit.projection));
    },
  }));

  // The field grows with its text, and the caret goes where an edit of ours left it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    if (wantedCaret.current !== null) {
      el.setSelectionRange(wantedCaret.current, wantedCaret.current);
      wantedCaret.current = null;
    }
  });

  useEffect(() => {
    if (open) list.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  function choose(person: Mentionable) {
    if (!at) return;
    const edit = insertMention(shown, at.from, caret, person.userId, person.name);
    wantedCaret.current = edit.caret;
    setCaret(edit.caret);
    box.current?.focus();
    p.onChange(toWire(edit.projection));
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (open && !e.metaKey && !e.ctrlKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        choose(found[current]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(at!.from);
        return;
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && p.onSubmit) {
      e.preventDefault();
      p.onSubmit();
    } else if (e.key === 'Escape' && p.onEscape) {
      e.preventDefault();
      e.stopPropagation();
      p.onEscape();
    }
  }

  return (
    <div className={styles.wrap}>
      <textarea
        ref={box}
        id={p.id}
        className={`${styles.box} ${p.className ?? ''}`}
        aria-label={p.label}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        aria-invalid={p.invalid || undefined}
        aria-describedby={p.describedBy}
        dir={shown.text ? 'auto' : undefined}
        rows={p.rows ?? 1}
        value={shown.text}
        placeholder={p.placeholder}
        maxLength={p.maxLength}
        autoFocus={p.autoFocus}
        onChange={(e) => {
          const edit = applyEdit(shown, e.target.value, e.target.selectionStart);
          if (edit.projection.text !== e.target.value) wantedCaret.current = edit.caret;
          setCaret(edit.caret);
          setActive(0);
          setDismissed((now) => (now !== null && edit.projection.text[now] !== '@' ? null : now));
          p.onChange(toWire(edit.projection));
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKey}
        onFocus={(e) => {
          setFocused(true);
          setCaret(e.currentTarget.selectionStart);
          p.onFocus?.();
        }}
        onBlur={(e) => {
          setFocused(false);
          p.onBlur?.(e);
        }}
      />
      {open ? (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={t('task.mentionList')}
          className={`${styles.list} ${p.above ? styles.above : styles.below}`}
          // Keeps the focus, and with it the keyboard of a phone, in the field. Only on mousedown, which a tap sends too: WebKit
          // would drop the click of a tap whose pointerdown was refused.
          onMouseDown={(e) => e.preventDefault()}
        >
          {found.map((person, i) => (
            <li key={person.userId} id={`${listId}-${i}`} role="option" aria-selected={i === current} className={styles.option} onPointerMove={() => setActive(i)} onClick={() => choose(person)}>
              <Avatar name={person.name} color={person.color} />
              <bdi className="cut">{person.name}</bdi>
            </li>
          ))}
        </ul>
      ) : null}
      <span className="visually-hidden" role="status">
        {open ? t('task.mentionCount', { count: found.length }) : ''}
      </span>
    </div>
  );
}
