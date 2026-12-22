'use client';

import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { boardStore } from '@/lib/board-store';
import { listsInOrder } from '@/lib/board-core';
import type { Label, List, Member, Task } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { IconDots } from '@/components/ui/icons';
import { TaskSlip } from './TaskSlip';
import styles from './Columns.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  list: List;
  tasks: Task[];
  labels: Label[];
  members: Member[];
  today: string;
  canEdit: boolean;
  dragDisabled: boolean;
  selectedId: string | null;
  onOpen: (taskId: string) => void;
  announce: (msg: string) => void;
};

export function ListColumn({ list, tasks, labels, members, today, canEdit, dragDisabled, selectedId, onOpen, announce }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: `list:${list.id}`, data: { type: 'list', listId: list.id }, disabled: dragDisabled });
  const [renaming, setRenaming] = useState(false);
  const { t } = useT();

  return (
    <section className={`${styles.column} ${isOver && !dragDisabled ? styles.columnOver : ''}`} aria-labelledby={`list-${list.id}`}>
      <header className={styles.head}>
        <h2 id={`list-${list.id}`} className={styles.name} title={list.name}>
          <bdi className="cut">{list.name}</bdi>
        </h2>
        <span className={styles.count} aria-label={t('list.taskCount', { count: tasks.length })}>
          {tasks.length}
        </span>
        {canEdit ? <ListMenu list={list} onRename={() => setRenaming(true)} /> : null}
      </header>
      <div ref={setNodeRef} className={styles.body}>
        <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
          {tasks.length === 0 ? <div className={styles.empty}>{t(canEdit ? 'list.empty' : 'list.emptyViewer')}</div> : null}
          {tasks.map((task, i) => (
            <TaskSlip
              key={task.id}
              task={task}
              labels={labels}
              members={members}
              today={today}
              listId={list.id}
              selected={selectedId === task.id}
              dragDisabled={dragDisabled}
              onOpen={onOpen}
              position={t('list.position', { name: list.name, position: i + 1, total: tasks.length })}
            />
          ))}
        </SortableContext>
      </div>
      {canEdit ? <QuickAdd listId={list.id} listName={list.name} announce={announce} /> : null}
      {renaming ? <RenameListDialog open onClose={() => setRenaming(false)} list={list} /> : null}
    </section>
  );
}

function ListMenu({ list, onRename }: { list: List; onRename: () => void }) {
  const { t, dir } = useT();
  // Lists run from right to left in Arabic, so “left” is further on there.
  const toLeft = dir === 'rtl' ? 1 : -1;
  const move = (delta: -1 | 1) => {
    const ord = listsInOrder(boardStore.getState());
    const idx = ord.findIndex((l) => l.id === list.id);
    const target = idx + delta;
    if (target < 0 || target >= ord.length) return;
    // afterId is the list that should sit before the moved list: two places left, or one place right
    const afterId = delta === -1 ? (ord[idx - 2]?.id ?? null) : (ord[idx + 1]?.id ?? null);
    void boardStore.getState().moveList(list.id, afterId);
  };

  return (
    <Menu label={t('list.options', { name: list.name })} trigger={<IconDots />} triggerClassName={styles.menuBtn}>
      <MenuItem onSelect={onRename}>{t('list.rename')}</MenuItem>
      <MenuItem onSelect={() => move(toLeft)}>{t('list.moveLeft')}</MenuItem>
      <MenuItem onSelect={() => move(toLeft === 1 ? -1 : 1)}>{t('list.moveRight')}</MenuItem>
      <MenuSeparator />
      <MenuItem danger onSelect={() => void boardStore.getState().archiveList(list.id)}>
        {t('list.archive')}
      </MenuItem>
    </Menu>
  );
}

function QuickAdd({ listId, listName, announce }: { listId: string; listName: string; announce: (m: string) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { t } = useT();

  // Each add is independent (optimistic, with its own mutation id), so the next title can be typed and sent while one is in flight.
  async function add() {
    const title = value.trim();
    if (!title) return;
    setError(null);
    setValue('');
    const out = await boardStore.getState().createTask(listId, title);
    if (out.ok) {
      announce(t('list.added', { title, name: listName }));
    } else {
      // Give the title back unless the reader has already started the next one.
      setValue((current) => current || title);
      setError(t('list.notAdded', { title, reason: out.message }));
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void add();
    }
    if (e.key === 'Escape') {
      setValue('');
      setError(null);
    }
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
        maxLength={255}
        data-quick-add={listId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `add-err-${listId}` : undefined}
      />
      {error ? (
        <p id={`add-err-${listId}`} className={styles.addError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RenameListDialog({ open, onClose, list }: { open: boolean; onClose: () => void; list: List }) {
  const { t } = useT();
  const [name, setName] = useState(list.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('list.nameMissing'));
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().renameList(list.id, name.trim());
    setBusy(false);
    if (out.ok) onClose();
    else setError(out.message);
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('list.rename')}>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label={t('list.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={60} autoFocus />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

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
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('list.add')}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('list.new')}>
        <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <TextField label={t('list.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('list.placeholder')} maxLength={60} autoFocus />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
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
