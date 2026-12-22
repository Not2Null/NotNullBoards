'use client';

import { memo, useMemo, useState, type FormEvent } from 'react';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { boardStore } from '@/lib/board-store';
import { clearFilters } from '@/lib/url-filters';
import type { Label, List, Member, Task } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { IconPlus } from '@/components/ui/icons';
import { TaskSlip } from './TaskSlip';
import { ListMenu } from './ListMenu';
import { QuickAdd } from './QuickAdd';
import { IconFinished } from './icons';
import { useIsPhone } from './use-phone';
import styles from './Columns.module.css';
import boardStyles from './board.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  list: List;
  /** The tasks that pass the filters, in order. */
  tasks: Task[];
  /** How many there are without filters. */
  total: number;
  filtering: boolean;
  labels: Label[];
  members: Member[];
  today: string;
  canEdit: boolean;
  dragDisabled: boolean;
  selectedId: string | null;
  marks: Record<string, true>;
  onOpen: (taskId: string) => void;
  onMove?: (taskId: string) => void;
  announce: (msg: string) => void;
};

export const ListColumn = memo(function ListColumn({ list, tasks, total, filtering, labels, members, today, canEdit, dragDisabled, selectedId, marks, onOpen, onMove, announce }: Props) {
  // The whole column takes drops, down to the bottom of the board.
  const { setNodeRef } = useDroppable({ id: `list:${list.id}`, data: { type: 'list', listId: list.id }, disabled: dragDisabled });
  const { active, over } = useDndContext();
  const { t, number } = useT();
  const phone = useIsPhone();
  const items = useMemo(() => tasks.map((task) => task.id), [tasks]);

  const overData = over?.data.current as { type?: string; listId?: string } | undefined;
  const isOver = !dragDisabled && overData?.listId === list.id;
  // Coming from another list, a task lands before the slip under it; the slips of its own list make room by themselves.
  const fromElsewhere = isOver && (active?.data.current as { listId?: string } | undefined)?.listId !== list.id;
  const hidden = filtering && tasks.length < total;

  return (
    <section ref={setNodeRef} id={`column-${list.id}`} data-list={list.id} className={styles.column} data-over={isOver ? 'true' : undefined} aria-labelledby={`list-${list.id}`}>
      <header className={styles.head}>
        <h2 id={`list-${list.id}`} className={styles.name} title={list.name}>
          <bdi className="cut">{list.name}</bdi>
        </h2>
        {list.finished ? (
          <span className={styles.finished} title={t('list.finished')}>
            <IconFinished size={14} />
            <span className="visually-hidden">{t('list.finished')}</span>
          </span>
        ) : null}
        <span className={styles.count}>
          <span aria-hidden="true" dir="ltr">
            {hidden ? t('list.ofCount', { shown: number(tasks.length), count: total }) : number(tasks.length)}
          </span>
          <span className="visually-hidden">{hidden ? t('list.shownOf', { shown: number(tasks.length), count: total }) : t('list.taskCount', { count: total })}</span>
        </span>
        {/* On a phone the menu is beside the list navigator; here it would be out of sight. */}
        {canEdit && !phone ? <ListMenu list={list} triggerClassName={styles.menu} /> : null}
      </header>
      <div className={styles.body}>
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          {tasks.map((task, i) => (
            <TaskSlip
              key={task.id}
              task={task}
              labels={labels}
              members={members}
              today={today}
              listId={list.id}
              finished={list.finished}
              selected={selectedId === task.id}
              changed={marks[task.id]}
              insert={fromElsewhere && over?.id === task.id}
              dragDisabled={dragDisabled}
              onOpen={onOpen}
              onMove={onMove}
              position={t('list.position', { name: list.name, position: i + 1, total: tasks.length })}
            />
          ))}
        </SortableContext>
        {fromElsewhere && overData?.type === 'list' ? <div className={styles.landing} aria-hidden="true" /> : null}
        {filtering && tasks.length === 0 && total > 0 ? (
          <div className={styles.note}>
            <p>{t('table.noMatchTitle')}</p>
            <button type="button" className={styles.clear} onClick={clearFilters}>
              {t('table.clearFilters')}
            </button>
          </div>
        ) : null}
        {!canEdit && total === 0 ? <p className={styles.note}>{t('list.emptyViewer')}</p> : null}
        {canEdit ? <QuickAdd listId={list.id} listName={list.name} announce={announce} /> : null}
      </div>
    </section>
  );
});

export function AddListButton() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('list.nameMissing'));
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().createList(name.trim());
    setBusy(false);
    if (out.ok) {
      setName('');
      setError(null);
      setOpen(false);
    } else {
      setError(out.message);
    }
  }

  return (
    <div className={styles.newList}>
      <Button variant="ghost" className={styles.newListButton} onClick={() => setOpen(true)}>
        <IconPlus size={14} /> {t('list.add')}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('list.new')}>
        <form onSubmit={submit} noValidate className={boardStyles.form}>
          <TextField label={t('list.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('list.placeholder')} maxLength={60} autoFocus />
          <div className={boardStyles.actions}>
            <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" busy={busy}>
              {t('list.add')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
