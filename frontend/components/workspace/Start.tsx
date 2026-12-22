'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/States';
import styles from './workspace.module.css';

/** Landing page after sign-in: go to your first workspace, or create one if you have none. */
export function Start() {
  const router = useRouter();
  const status = useSession((s) => s.status);
  const workspaces = useSession((s) => s.workspaces);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'authed' && workspaces.length > 0) router.replace(`/w/${workspaces[0]!.id}`);
  }, [status, workspaces, router]);

  if (status !== 'authed' || workspaces.length > 0) {
    return (
      <div className={styles.page}>
        <Skeleton rows={2} label="Opening your workspace" />
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give the workspace a name, such as your team or company.');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ workspace: { id: string } }>('/workspaces', { method: 'POST', body: { name: name.trim() }, mutationId: newId() });
      await useSession.getState().refreshWorkspaces();
      router.replace(`/w/${r.workspace.id}`);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }

  return (
    <div className={styles.page} style={{ maxWidth: 520 }}>
      <div className={styles.head}>
        <h1 className={styles.h1}>Create a workspace</h1>
        <p className={styles.sub}>A workspace holds your boards and the people on them. You can invite others from its settings.</p>
      </div>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label="Workspace name" value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder="Northwind team" maxLength={80} autoFocus />
        <div>
          <Button type="submit" variant="primary" busy={busy}>
            Create workspace
          </Button>
        </div>
      </form>
      <p className={styles.hint}>Have an invitation link instead? Open it in this browser and you&rsquo;ll join the workspace from there.</p>
    </div>
  );
}
