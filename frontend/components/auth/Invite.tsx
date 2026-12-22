'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import type { InvitePreview } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { AuthShell } from './AuthForm';
import { useT } from '@/components/i18n/LocaleProvider';

export function Invite({ token }: { token: string }) {
  const router = useRouter();
  const { t, rich } = useT();
  const status = useSession((s) => s.status);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<unknown>(null);

  useEffect(() => {
    if (status === 'loading') void useSession.getState().load();
  }, [status]);

  useEffect(() => {
    let alive = true;
    api<InvitePreview>(`/invites/${encodeURIComponent(token)}`)
      .then((p) => alive && setPreview(p))
      .catch((err: unknown) => alive && setError(err));
    return () => {
      alive = false;
    };
  }, [token]);

  const next = `/invite/${encodeURIComponent(token)}`;

  if (error) {
    return (
      <AuthShell title={t('invite.failedTitle')}>
        <ErrorState title={t('invite.invalid')} message={t('invite.askAgain', { reason: describeError(error) })} />
      </AuthShell>
    );
  }
  if (!preview) {
    return (
      <AuthShell title={t('invite.loading')}>
        <Skeleton rows={2} label={t('invite.loading')} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t('invite.join', { name: preview.workspaceName })}
      lede={t(`invite.as.${preview.role}`, { name: preview.workspaceName })}
    >
      {status === 'authed' ? (
        <div style={{ display: 'grid', gap: 'var(--s-3)' }}>
          {joinError ? (
            <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
              {describeError(joinError)}
            </p>
          ) : null}
          <div>
            <Button
              variant="primary"
              busy={busy}
              onClick={async () => {
                setBusy(true);
                setJoinError(null);
                try {
                  const r = await api<{ workspaceId: string }>(`/invites/${encodeURIComponent(token)}`, { method: 'POST', body: {} });
                  await useSession.getState().refreshWorkspaces();
                  router.replace(`/w/${r.workspaceId}`);
                } catch (err) {
                  setJoinError(err);
                  setBusy(false);
                }
              }}
            >
              {t('invite.joinButton')}
            </Button>
          </div>
        </div>
      ) : status === 'anon' ? (
        <div style={{ display: 'grid', gap: 'var(--s-3)', justifyItems: 'start' }}>
          <Button variant="primary" onClick={() => router.push(`/sign-in?next=${encodeURIComponent(next)}`)}>
            {t('invite.signInToJoin')}
          </Button>
          <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>
            {rich('invite.noAccount', { link: <Link href={`/register?next=${encodeURIComponent(next)}`}>{t('invite.createOne')}</Link> })}
          </p>
        </div>
      ) : (
        <Skeleton rows={1} label={t('invite.checking')} />
      )}
    </AuthShell>
  );
}
