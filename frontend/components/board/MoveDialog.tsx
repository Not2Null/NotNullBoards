'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { boardStore, useBoard } from '@/lib/board-store';
import { listsInOrder, tasksInList } from '@/lib/board-core';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Sheet } from '@/components/ui/Sheet';
import { SelectField } from '@/components/ui/Field';
import { useT } from '@/components/i18n/LocaleProvider';
import { useIsPhone } from './use-phone';
import styles from './board.module.css';

type Props = {
  /** The task to move, or null while closed. */
  taskId: string | null;
  onClose: () => void;
  /** After a move was sent: where the task went, so that focus can follow it. */
  onMoved: (taskId: string, fromList: string, toList: string) => void;
};

/** “Move to…”: a list and a place in it, by tap or by keyboard. */
export function MoveDialog({ taskId, onClose, onMoved }: Props) {
  const { t } = useT();
  const phone = useIsPhone();
  const Modal = phone ? Sheet : Dialog;
  return (
    <Modal open={taskId !== null} onClose={onClose} title={t('move.title')}>
      {taskId ? <MoveForm key={taskId} taskId={taskId} onClose={onClose} onMoved={onMoved} /> : null}
    </Modal>
  );
}

function MoveForm({ taskId, onClose, onMoved }: { taskId: string; onClose: () => void; onMoved: Props['onMoved'] }) {
  const { t, number } = useT();
  const task = useBoard((s) => s.tasks[taskId]);
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const ordered = useMemo(() => listsInOrder({ ...boardStore.getState(), lists }), [lists]);
  const [chosenList, setList] = useState<string | null>(null);
  const [chosenAt, setAt] = useState<number | null>(null);

  const listId = chosenList && lists[chosenList] ? chosenList : (task?.listId ?? '');
  const all = useMemo(() => tasksInList({ ...boardStore.getState(), tasks }, listId), [tasks, listId]);
  const siblings = all.filter((x) => x.id !== taskId);
  if (!task) return <p>{t('move.gone')}</p>;

  const same = listId === task.listId;
  const current = same ? all.findIndex((x) => x.id === taskId) : -1;
  const at = chosenAt !== null && chosenAt <= siblings.length ? chosenAt : same ? current : siblings.length;

  const label = (i: number) => {
    const position = number(i + 1);
    if (i === current) return t('move.current', { position });
    if (siblings.length === 0) return t('move.only', { position });
    if (i === siblings.length) return t('move.end', { position });
    return i === 0 ? t('move.top', { position }) : t('move.before', { position, title: siblings[i]!.title });
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const from = task!.listId;
    onClose();
    if (same && at === current) return;
    // On the screen at once; the message that follows says how it went and offers to undo it.
    void boardStore.getState().moveTask(taskId, listId, at > 0 ? siblings[at - 1]!.id : null, 'always');
    onMoved(taskId, from, listId);
  }

  return (
    <form onSubmit={submit} noValidate className={styles.form}>
      <p className={styles.subject} dir="auto">
        {task.title}
      </p>
      <SelectField
        label={t('move.list')}
        value={listId}
        data-autofocus
        onChange={(e) => {
          setList(e.target.value);
          setAt(null);
        }}
      >
        {ordered.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </SelectField>
      <SelectField label={t('move.position')} value={String(at)} onChange={(e) => setAt(Number(e.target.value))}>
        {Array.from({ length: siblings.length + 1 }, (_, i) => (
          <option key={i} value={i}>
            {label(i)}
          </option>
        ))}
      </SelectField>
      <div className={styles.actions}>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary">
          {t('move.confirm')}
        </Button>
      </div>
    </form>
  );
}
