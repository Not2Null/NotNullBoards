'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { boardStore, useBoard } from '@/lib/board-store';
import { listsInOrder } from '@/lib/board-core';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import styles from './board.module.css';

export function NewTaskDialog({ open, onClose, initialListId }: { open: boolean; onClose: () => void; initialListId?: string | null }) {
  const lists = useBoard((s) => s.lists);
  const ordered = listsInOrder({ ...boardStore.getState(), lists });
  const [title, setTitle] = useState('');
  const [listId, setListId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = listId && lists[listId] ? listId : (initialListId && lists[initialListId] ? initialListId : ordered[0]?.id ?? '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) {
      setError('Give the task a title.');
      return;
    }
    if (!chosen) {
      setError('Add a list to the board first.');
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().createTask(chosen, t);
    setBusy(false);
    if (out.ok) {
      setTitle('');
      setError(null);
      onClose();
    } else {
      setError(out.message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="New task">
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} error={error} maxLength={255} autoFocus placeholder="What needs doing?" />
        <SelectField label="List" value={chosen} onChange={(e) => setListId(e.target.value)}>
          {ordered.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </SelectField>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--s-2)' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Add task
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function RenameBoardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const current = useBoard((s) => s.board?.name ?? '');
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the board a name.');
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().renameBoard(name.trim());
    setBusy(false);
    if (out.ok) onClose();
    else setError(out.message);
  }

  return (
    <Dialog open={open} onClose={onClose} title="Rename board">
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label="Board name" value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={80} autoFocus />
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

export function ArchiveBoardDialog({ open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId: string }) {
  const router = useRouter();
  const name = useBoard((s) => s.board?.name ?? 'this board');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={`Archive “${name}”?`}>
      <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <p style={{ color: 'var(--ink-2)' }}>The board disappears from the sidebar. Everyone in the workspace keeps its tasks, and an admin can restore it from workspace settings.</p>
        {error ? <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>{error}</p> : null}
        <div className={styles.row} style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              const out = await boardStore.getState().setBoardArchived(true);
              setBusy(false);
              if (out.ok) {
                onClose();
                router.push(`/w/${workspaceId}`);
              } else setError(out.message);
            }}
          >
            Archive board
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const SHORTCUTS: [string, string][] = [
  ['/', 'Search tasks'],
  ['n', 'New task'],
  ['?', 'Show this list'],
  ['Esc', 'Close a panel or dialog; clear search'],
  ['Space', 'Pick up a focused task, then arrows to move, Space to drop, Esc to cancel'],
  ['Enter', 'Open a focused task'],
  ['Ctrl+Enter', 'Post a comment'],
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: 'var(--s-2) var(--s-4)', margin: 0 }}>
        {SHORTCUTS.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt>
              <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', border: '1px solid var(--line-strong)', borderRadius: 3, padding: '1px 6px' }}>{k}</kbd>
            </dt>
            <dd style={{ margin: 0, color: 'var(--ink-2)' }}>{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
