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

const ROLE: Record<string, string> = { admin: 'an admin', member: 'a member', viewer: 'a viewer (read only)', owner: 'an owner' };

export function Invite({ token }: { token: string }) {
  const router = useRouter();
  const status = useSession((s) => s.status);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'loading') void useSession.getState().load();
  }, [status]);

  useEffect(() => {
    let alive = true;
    api<InvitePreview>(`/invites/${encodeURIComponent(token)}`)
      .then((p) => alive && setPreview(p))
      .catch((err) => alive && setError(describeError(err)));
    return () => {
      alive = false;
    };
  }, [token]);

  const next = `/invite/${encodeURIComponent(token)}`;

  if (error) {
    return (
      <AuthShell title="This invitation didn't work">
        <ErrorState title="No longer valid" message={`${error} Ask the person who sent it for a new link.`} />
      </AuthShell>
    );
  }
  if (!preview) {
    return (
      <AuthShell title="Loading invitation">
        <Skeleton rows={2} label="Loading invitation" />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={`Join ${preview.workspaceName}`}
      lede={`You've been invited to ${preview.workspaceName} as ${ROLE[preview.role] ?? preview.role}.`}
    >
      {status === 'authed' ? (
        <div style={{ display: 'grid', gap: 'var(--s-3)' }}>
          {joinError ? (
            <p role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fs-sm)' }}>
              {joinError}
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
                  setJoinError(describeError(err));
                  setBusy(false);
                }
              }}
            >
              Join workspace
            </Button>
          </div>
        </div>
      ) : status === 'anon' ? (
        <div style={{ display: 'grid', gap: 'var(--s-3)', justifyItems: 'start' }}>
          <Button variant="primary" onClick={() => router.push(`/sign-in?next=${encodeURIComponent(next)}`)}>
            Sign in to join
          </Button>
          <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>
            No account yet? <Link href={`/register?next=${encodeURIComponent(next)}`}>Create one</Link>, then you&rsquo;ll join straight away.
          </p>
        </div>
      ) : (
        <Skeleton rows={1} label="Checking your session" />
      )}
    </AuthShell>
  );
}
