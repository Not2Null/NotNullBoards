'use client';

// Somebody else changed the same thing. Both versions, side by side where there is room, with what differs marked.
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import { plainText, type NameOf } from '@/lib/mentions';
import { diffWords, type Piece } from '@/lib/text-diff';
import type { CheckItem, Label, Priority, Task } from '@/lib/types';
import { fieldWord } from './field-words';
import type { Conflict } from './useTaskSave';
import styles from './Conflict.module.css';

type Props = {
  task: Task;
  conflict: Conflict;
  mine: Partial<Task>;
  busy: boolean;
  nameOf: NameOf;
  labels: Label[];
  onKeep: () => void;
  onTake: () => void;
};

export function ConflictNotice({ task, conflict, mine, busy, nameOf, labels, onKeep, onTake }: Props) {
  const tx = useT();
  const { t } = tx;
  const fields = Object.keys(conflict.patch);
  const labelOf = (id: string) => labels.find((l) => l.id === id)?.name ?? t('task.deletedLabel');

  /** Both sides of one field, each as a list of pieces or of lines, with what differs marked. */
  function sides(field: string): [Piece[][], Piece[][]] {
    const theirs = task[field as keyof Task];
    const ours = mine[field as keyof Task];
    if (field === 'title' || field === 'description') {
      const [a, b] = diffWords(plainText(theirs as string, nameOf), plainText(ours as string, nameOf));
      const empty: Piece[] = [{ text: t('task.emptyValue'), changed: false }];
      return [[a.length ? a : empty], [b.length ? b : empty]];
    }
    if (field === 'checklist') {
      const line = (c: CheckItem, other: CheckItem[]): Piece[] => {
        const match = other.find((o) => o.id === c.id);
        return [{ text: `${c.done ? '☑' : '☐'} ${c.text}`, changed: !match || match.text !== c.text || match.done !== c.done }];
      };
      const [a, b] = [theirs as CheckItem[], ours as CheckItem[]];
      const none: Piece[][] = [[{ text: t('task.noItems'), changed: false }]];
      return [a.length ? a.map((c) => line(c, b)) : none, b.length ? b.map((c) => line(c, a)) : none];
    }
    if (field === 'assigneeIds' || field === 'labelIds') {
      const word = field === 'assigneeIds' ? nameOf : labelOf;
      const none = t(field === 'assigneeIds' ? 'task.nobody' : 'task.noneLabels');
      const side = (ids: string[], other: string[]) => (ids.length ? ids.map((id) => [{ text: word(id), changed: !other.includes(id) }]) : [[{ text: none, changed: true }]]);
      return [side(theirs as string[], ours as string[]), side(ours as string[], theirs as string[])];
    }
    const say = (value: unknown) => (field === 'priority' ? t(`priority.${value as Priority}`) : value ? tx.longDay(value as string) : t('task.noDate'));
    const changed = theirs !== ours;
    return [[[{ text: say(theirs), changed }]], [[{ text: say(ours), changed }]]];
  }

  return (
    <div className={styles.conflict} role="alert">
      <p className={styles.title}>{t('task.conflictTitle')}</p>
      <p>
        {t('task.conflictFields', { fields: tx.list(fields.map((f) => fieldWord(tx, f))) })}{' '}
        {fields.some((f) => f === 'title' || f === 'description') ? t('task.conflictTextKept') : t('task.conflictUnsaved')} {t('task.differences')}
      </p>
      {fields.map((field) => {
        const [theirs, ours] = sides(field);
        const list = field === 'checklist';
        return (
          <div key={field} className={styles.versions}>
            <Version name={t(list ? 'task.theirList' : 'task.theirs')} lines={theirs} />
            <Version name={t(list ? 'task.yourList' : 'task.yours')} lines={ours} mine />
          </div>
        );
      })}
      <div className={styles.actions}>
        <Button variant="primary" busy={busy} onClick={onKeep}>
          {t('task.keepMine')}
        </Button>
        <Button onClick={onTake}>{t('task.useTheirs')}</Button>
      </div>
    </div>
  );
}

type TextProps = { title: string; theirs: string; mine: string; nameOf: NameOf; busy: boolean; onKeep: () => void; onTake: () => void };

/** The same two sides for one piece of text that is not a field of the task: a comment. */
export function TextConflict({ title, theirs, mine, nameOf, busy, onKeep, onTake }: TextProps) {
  const { t } = useT();
  const [a, b] = diffWords(plainText(theirs, nameOf), plainText(mine, nameOf));
  return (
    <div className={styles.conflict} role="alert">
      <p className={styles.title}>{title}</p>
      <p>
        {t('task.conflictTextKept')} {t('task.differences')}
      </p>
      <div className={styles.versions}>
        <Version name={t('task.theirs')} lines={[a]} />
        <Version name={t('task.yours')} lines={[b]} mine />
      </div>
      <div className={styles.actions}>
        <Button variant="primary" busy={busy} onClick={onKeep}>
          {t('task.keepMine')}
        </Button>
        <Button onClick={onTake}>{t('task.useTheirs')}</Button>
      </div>
    </div>
  );
}

function Version({ name, lines, mine }: { name: string; lines: Piece[][]; mine?: boolean }) {
  return (
    <section className={`${styles.version} ${mine ? styles.mine : ''}`}>
      <h4>{name}</h4>
      {/* Reachable by keyboard, so that a long text can be scrolled. */}
      <div className={styles.text} tabIndex={0} dir="auto">
        {lines.map((line, i) => (
          <div key={i} dir="auto">
            {line.map((piece, j) => (piece.changed ? <mark key={j}>{piece.text}</mark> : <span key={j}>{piece.text}</span>))}
          </div>
        ))}
      </div>
    </section>
  );
}
