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

  return (
    <section className={`${styles.column} ${isOver && !dragDisabled ? styles.columnOver : ''}`} aria-labelledby={`list-${list.id}`}>
      <header className={styles.head}>
        <h2 id={`list-${list.id}`} className={styles.name} title={list.name}>
          {list.name}
        </h2>
        <span className={styles.count} aria-label={`${tasks.length} tasks`}>
          {tasks.length}
        </span>
        {canEdit ? <ListMenu list={list} onRename={() => setRenaming(true)} /> : null}
      </header>
      <div ref={setNodeRef} className={styles.body}>
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.length === 0 ? <div className={styles.empty}>{canEdit ? 'Drop a task here, or add one below.' : 'No tasks in this list.'}</div> : null}
          {tasks.map((t, i) => (
            <TaskSlip
              key={t.id}
              task={t}
              labels={labels}
              members={members}
              today={today}
              listId={list.id}
              selected={selectedId === t.id}
              dragDisabled={dragDisabled}
              onOpen={onOpen}
              position={`${list.name}, position ${i + 1} of ${tasks.length}`}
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
    <Menu label={`Options for list ${list.name}`} trigger={<IconDots />} triggerClassName={styles.menuBtn}>
      <MenuItem onSelect={onRename}>Rename list</MenuItem>
      <MenuItem onSelect={() => move(-1)}>Move left</MenuItem>
      <MenuItem onSelect={() => move(1)}>Move right</MenuItem>
      <MenuSeparator />
      <MenuItem danger onSelect={() => void boardStore.getState().archiveList(list.id)}>
        Archive list
      </MenuItem>
    </Menu>
  );
}

function QuickAdd({ listId, listName, announce }: { listId: string; listName: string; announce: (m: string) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Each add is independent (optimistic, with its own mutation id), so the next title can be typed and sent while one is in flight.
  async function add() {
    const title = value.trim();
    if (!title) return;
    setError(null);
    setValue('');
    const out = await boardStore.getState().createTask(listId, title);
    if (out.ok) {
      announce(`Added “${title}” to ${listName}.`);
    } else {
      // Give the title back unless the reader has already started the next one.
      setValue((current) => current || title);
      setError(`“${title}” wasn’t added. ${out.message}`);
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
        Add a task to {listName}
      </label>
      <input
        id={`add-${listId}`}
        className={styles.addInput}
        placeholder="+ Add a task"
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
  const [name, setName] = useState(list.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the list a name.');
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().renameList(list.id, name.trim());
    setBusy(false);
    if (out.ok) onClose();
    else setError(out.message);
  }

  return (
    <Dialog open={open} onClose={onClose} title="Rename list">
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label="List name" value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={60} autoFocus />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AddListButton() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the list a name.');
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
        Add list
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="New list">
        <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
          <TextField label="List name" value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder="Backlog, In progress, Done…" maxLength={60} autoFocus />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" busy={busy}>
              Add list
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
