'use client';

import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { boardStore } from '@/lib/board-store';
import { itemsFromText } from '@/lib/task-checklist';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Columns.module.css';
import boardStyles from './board.module.css';

const TITLE_MAX = 255;
/** As many tasks as one paste adds. */
const PASTE_MAX = 50;

type Props = { listId: string; listName: string; announce: (message: string) => void };

/**
 * The line after the last slip. Enter adds a task and stays for the next one. Several pasted lines can become
 * several tasks.
 */
export function QuickAdd({ listId, listName, announce }: Props) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<{ titles: string[]; cut: boolean } | null>(null);
  const { t } = useT();

  /** Keeps the line in view below the task it has just added. */
  const stay = () => requestAnimationFrame(() => document.getElementById(`add-${listId}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));

  // Each add is independent (optimistic, with its own mutation id), so the next title can be typed and sent while one is in flight.
  async function add() {
    const title = value.trim();
    if (!title) return;
    setError(null);
    setValue('');
    const sent = boardStore.getState().createTask(listId, title);
    stay();
    const out = await sent;
    if (out.ok) {
      announce(t('list.added', { title, name: listName }));
    } else {
      // Give the title back unless the reader has already started the next one.
      setValue((current) => current || title);
      setError(t('list.notAdded', { title, reason: out.message }));
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void add();
    }
    if (e.key === 'Escape') {
      if (!value) return e.currentTarget.blur();
      setValue('');
      setError(null);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const all = itemsFromText(e.clipboardData.getData('text'));
    if (all.length < 2) return;
    e.preventDefault();
    setError(null);
    setLines({ titles: all.slice(0, PASTE_MAX).map((item) => item.text.slice(0, TITLE_MAX)), cut: all.length > PASTE_MAX });
  }

  return (
    <div className={styles.add}>
      <label className="visually-hidden" htmlFor={`add-${listId}`}>
        {t('list.addTo', { name: listName })}
      </label>
      <input
        id={`add-${listId}`}
        className={styles.addInput}
        placeholder={t('list.addPlaceholder')}
        dir={value ? 'auto' : undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKey}
        onPaste={onPaste}
        maxLength={TITLE_MAX}
        enterKeyHint="enter"
        autoComplete="off"
        data-quick-add={listId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `add-err-${listId}` : undefined}
      />
      {error ? (
        <p id={`add-err-${listId}`} className={styles.addError} role="alert">
          {error}
        </p>
      ) : null}
      {lines ? (
        <PasteDialog
          listId={listId}
          listName={listName}
          titles={lines.titles}
          cut={lines.cut}
          announce={announce}
          onOne={() => {
            setValue(lines.titles.join(' ').slice(0, TITLE_MAX));
            setLines(null);
          }}
          onClose={() => setLines(null)}
        />
      ) : null}
    </div>
  );
}

function PasteDialog({ listId, listName, titles, cut, announce, onOne, onClose }: Props & { titles: string[]; cut: boolean; onOne: () => void; onClose: () => void }) {
  const { t } = useT();
  // What is still to be added: after a failure the rest stays here, to try again.
  const [left, setLeft] = useState(titles);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The answer most people want, not the one that comes first.
  const addButton = useRef<HTMLButtonElement>(null);

  async function addAll() {
    setBusy(true);
    setError(null);
    for (let i = 0; i < left.length; i += 1) {
      // One after the other, so that they keep their order.
      const out = await boardStore.getState().createTask(listId, left[i]!);
      if (!out.ok) {
        setLeft(left.slice(i));
        setError(t('list.pasteFailed', { count: left.length - i, reason: out.message }));
        setBusy(false);
        return;
      }
    }
    announce(t('list.pasteAdded', { count: left.length, name: listName }));
    onClose();
  }

  return (
    <Dialog open onClose={onClose} title={t('list.pasteTitle', { count: left.length })} initialFocus={addButton}>
      <div className={boardStyles.form}>
        <p className={boardStyles.hint}>{t('list.pasteBody', { name: listName })}</p>
        <ul className={styles.pasted}>
          {left.map((title, i) => (
            <li key={i} dir="auto">
              {title}
            </li>
          ))}
        </ul>
        {cut ? <p className={boardStyles.hint}>{t('list.pasteCut', { count: PASTE_MAX })}</p> : null}
        {error ? (
          <p className={styles.addError} role="alert">
            {error}
          </p>
        ) : null}
        <div className={boardStyles.actions}>
          <Button onClick={onOne} disabled={busy}>
            {t('list.pasteOne')}
          </Button>
          <Button ref={addButton} variant="primary" busy={busy} onClick={() => void addAll()}>
            {t('list.pasteAdd', { count: left.length })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
