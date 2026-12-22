'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { boardStore, useBoard } from '@/lib/board-store';
import { listsInOrder } from '@/lib/board-core';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Sheet } from '@/components/ui/Sheet';
import { SelectField, TextField } from '@/components/ui/Field';
import styles from './board.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { useIsPhone } from './use-phone';

export function NewTaskDialog({ open, onClose, initialListId }: { open: boolean; onClose: () => void; initialListId?: string | null }) {
  const { t } = useT();
  const phone = useIsPhone();
  const lists = useBoard((s) => s.lists);
  const ordered = listsInOrder({ ...boardStore.getState(), lists });
  const [title, setTitle] = useState('');
  const [listId, setListId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = listId && lists[listId] ? listId : (initialListId && lists[initialListId] ? initialListId : ordered[0]?.id ?? '');
  const Modal = phone ? Sheet : Dialog;

  // The next time it opens on the list in view again. What was typed stays.
  function close() {
    setListId('');
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = title.trim();
    if (!name) {
      setError(t('newTask.titleMissing'));
      return;
    }
    if (!chosen) {
      setError(t('newTask.noList'));
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().createTask(chosen, name);
    setBusy(false);
    if (out.ok) {
      setTitle('');
      setError(null);
      close();
    } else {
      setError(out.message);
    }
  }

  return (
    <Modal open={open} onClose={close} title={t('newTask.title')}>
      <form onSubmit={submit} noValidate className={styles.form}>
        <TextField label={t('newTask.name')} value={title} onChange={(e) => setTitle(e.target.value)} error={error} maxLength={255} autoFocus placeholder={t('newTask.placeholder')} />
        <SelectField label={t('newTask.list')} value={chosen} onChange={(e) => setListId(e.target.value)}>
          {ordered.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </SelectField>
        <div className={styles.actions}>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t('newTask.add')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function RenameBoardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const current = useBoard((s) => s.board?.name ?? '');
  const [name, setName] = useState(current);
  const [seen, setSeen] = useState(open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Every opening starts from the name as it is now.
  if (open !== seen) {
    setSeen(open);
    if (open) {
      setName(current);
      setError(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('board.nameMissing'));
      return;
    }
    setBusy(true);
    const out = await boardStore.getState().renameBoard(name.trim());
    setBusy(false);
    if (out.ok) onClose();
    else setError(out.message);
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('board.rename')}>
      <form onSubmit={submit} noValidate className={styles.form}>
        <TextField label={t('board.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={80} autoFocus />
        <div className={styles.actions}>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ArchiveBoardDialog({ open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId: string }) {
  const router = useRouter();
  const { t } = useT();
  const name = useBoard((s) => s.board?.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={name ? t('archiveBoard.title', { name }) : t('archiveBoard.titleUnnamed')}>
      <div className={styles.form}>
        <p className={styles.hint}>{t('archiveBoard.body')}</p>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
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
            {t('board.archive')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// The keys as printed on a keyboard, and what each one does.
const SHORTCUTS = [
  ['/', 'shortcuts.search'],
  ['n', 'shortcuts.newTask'],
  ['?', 'shortcuts.help'],
  ['Esc', 'shortcuts.escape'],
  ['Space', 'shortcuts.space'],
  ['Enter', 'shortcuts.open'],
  ['m', 'shortcuts.move'],
  ['j / Alt+↓', 'shortcuts.nextTask'],
  ['k / Alt+↑', 'shortcuts.previousTask'],
  ['Ctrl+Enter', 'shortcuts.comment'],
] as const;

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('shortcuts.title')}>
      <dl className={styles.keys}>
        {SHORTCUTS.map(([k, v]) => (
          <div key={k}>
            <dt>
              <kbd dir="ltr">{k}</kbd>
            </dt>
            <dd>{t(v)}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
