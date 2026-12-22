'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useWorkspaces } from '@/lib/workspace-store';
import type { BoardSummary } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';

export function NewBoardInline({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the board a name.');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ board: BoardSummary }>(`/workspaces/${workspaceId}/boards`, { method: 'POST', body: { name: name.trim() }, mutationId: newId() });
      await useWorkspaces.getState().load(workspaceId);
      router.replace(`/w/${workspaceId}/b/${r.board.id}`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-3)', width: '100%', maxWidth: 360 }}>
      <TextField label="Board name" value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder="Sprint 14" maxLength={80} autoFocus />
      <div>
        <Button type="submit" variant="primary" busy={busy}>
          Create board
        </Button>
      </div>
    </form>
  );
}
