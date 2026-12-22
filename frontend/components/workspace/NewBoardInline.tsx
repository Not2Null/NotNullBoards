'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { create, describeError, fieldErrors } from '@/lib/api';
import { useWorkspaces } from '@/lib/workspace-store';
import type { BoardSummary } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useT } from '@/components/i18n/LocaleProvider';
import { freshStarters, StarterLists, starterName, startersToSend } from './StarterLists';

type Errors = { name?: string; lists?: string };

/** A new board in a team that exists: its name and the lists to start with. Then on to its first task. */
export function NewBoardInline({ workspaceId, onDone, onCancel }: { workspaceId: string; onDone?: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const { t } = useT();
  const [name, setName] = useState('');
  const [starters, setStarters] = useState(freshStarters);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Errors = {};
    if (!name.trim()) found.name = t('workspace.boardNameMissing');
    if (starters.some((s) => s.on && !starterName(s, t).trim())) found.lists = t('starter.nameMissing');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const lists = startersToSend(starters, t);
      const r = await create<{ board: BoardSummary }>(`/workspaces/${workspaceId}/boards`, { name: name.trim(), ...(lists.length ? { lists } : {}) });
      await useWorkspaces.getState().load(workspaceId);
      onDone?.();
      router.push(`/w/${workspaceId}/b/${r.board.id}?first=1`);
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields?.name || fields?.lists ? fields : { name: describeError(err) });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)', width: '100%', maxWidth: 440 }}>
      <TextField label={t('workspace.boardName')} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder={t('workspace.boardPlaceholder')} maxLength={80} autoComplete="off" autoFocus />
      <StarterLists value={starters} onChange={setStarters} error={errors.lists} />
      <div style={{ display: 'flex', gap: 'var(--s-2)', justifyContent: onCancel ? 'flex-end' : 'flex-start' }}>
        {onCancel ? <Button onClick={onCancel}>{t('common.cancel')}</Button> : null}
        <Button type="submit" variant="primary" busy={busy}>
          {t('workspace.createBoard')}
        </Button>
      </div>
    </form>
  );
}
