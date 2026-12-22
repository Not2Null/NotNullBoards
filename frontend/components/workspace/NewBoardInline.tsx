'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { create, describeError } from '@/lib/api';
import { useWorkspaces } from '@/lib/workspace-store';
import type { BoardSummary } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useT } from '@/components/i18n/LocaleProvider';

export function NewBoardInline({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const { t } = useT();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('workspace.boardNameMissing'));
      return;
    }
    setBusy(true);
    try {
      const r = await create<{ board: BoardSummary }>(`/workspaces/${workspaceId}/boards`, { name: name.trim() });
      await useWorkspaces.getState().load(workspaceId);
      router.replace(`/w/${workspaceId}/b/${r.board.id}`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-3)', width: '100%', maxWidth: 360 }}>
      <TextField label={t('workspace.boardName')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('workspace.boardPlaceholder')} maxLength={80} autoFocus />
      <div>
        <Button type="submit" variant="primary" busy={busy}>
          {t('workspace.createBoard')}
        </Button>
      </div>
    </form>
  );
}
