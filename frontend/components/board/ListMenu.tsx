'use client';

import { useState, type FormEvent } from 'react';
import { boardStore } from '@/lib/board-store';
import { listsInOrder } from '@/lib/board-core';
import type { List } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/Menu';
import { IconDots } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './board.module.css';

/** What can be done with a list. Beside its name, and on a phone beside the list navigator. */
export function ListMenu({ list, triggerClassName }: { list: List; triggerClassName?: string }) {
  const { t, dir } = useT();
  const [renaming, setRenaming] = useState(false);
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
    <>
      <Menu label={t('list.options', { name: list.name })} trigger={<IconDots />} triggerClassName={triggerClassName}>
        <MenuItem onSelect={() => setRenaming(true)}>{t('list.rename')}</MenuItem>
        <MenuItem onSelect={() => move(toLeft)}>{t('list.moveLeft')}</MenuItem>
        <MenuItem onSelect={() => move(toLeft === 1 ? -1 : 1)}>{t('list.moveRight')}</MenuItem>
        <MenuItem onSelect={() => void boardStore.getState().setListFinished(list.id, !list.finished)}>{t(list.finished ? 'list.unmarkFinished' : 'list.markFinished')}</MenuItem>
        <MenuSeparator />
        <MenuItem danger onSelect={() => void boardStore.getState().archiveList(list.id)}>
          {t('list.archive')}
        </MenuItem>
      </Menu>
      {renaming ? <RenameListDialog onClose={() => setRenaming(false)} list={list} /> : null}
    </>
  );
}

function RenameListDialog({ onClose, list }: { onClose: () => void; list: List }) {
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
    <Dialog open onClose={onClose} title={t('list.rename')}>
      <form onSubmit={submit} noValidate className={styles.form}>
        <TextField label={t('list.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} maxLength={60} autoFocus />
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
