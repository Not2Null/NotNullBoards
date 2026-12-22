'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { create, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/States';
import styles from './workspace.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

/** Landing page after sign-in: go to your first workspace, or create one if you have none. */
export function Start() {
  const router = useRouter();
  const { t } = useT();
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
        <Skeleton rows={2} label={t('start.opening')} />
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t('start.nameMissing'));
      return;
    }
    setBusy(true);
    try {
      const r = await create<{ workspace: { id: string } }>('/workspaces', { name: name.trim() });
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
        <h1 className={styles.h1}>{t('start.title')}</h1>
        <p className={styles.sub}>{t('start.lede')}</p>
      </div>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <TextField label={t('workspace.name')} value={name} onChange={(e) => setName(e.target.value)} error={error} placeholder={t('start.placeholder')} maxLength={80} autoFocus />
        <div>
          <Button type="submit" variant="primary" busy={busy}>
            {t('workspace.create')}
          </Button>
        </div>
      </form>
      <p className={styles.hint}>{t('start.inviteHint')}</p>
    </div>
  );
}
