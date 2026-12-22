'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useLinkToken } from '@/lib/link-token';
import { withNext } from '@/lib/safe-next';
import { useSession } from '@/lib/session-store';
import type { Role } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import { AuthShell } from './AuthForm';
import styles from './auth.module.css';

/** POST /invites/preview: what somebody with the link may know before joining. */
type Preview = { inviterName: string; workspaceName: string; boardName: string | null; role: Role; expiresAt: string };
type Joined = { workspaceId: string; boardId: string | null };

const boardPath = (j: Joined) => (j.boardId ? `/w/${j.workspaceId}/b/${j.boardId}` : `/w/${j.workspaceId}`);
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The secret stands behind # in the address, or in the path for links from before. */
export function Invite({ fromPath }: { fromPath?: string }) {
  const behind = useLinkToken();
  const token = fromPath ?? behind;
  return <Invitation key={token} token={token} />;
}

/** `token` is null until the page runs. */
function Invitation({ token }: { token: string | null }) {
  const router = useRouter();
  const { t, rich, longDay } = useT();
  const status = useSession((s) => s.status);
  const user = useSession((s) => s.user);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState<unknown>(null);
  // Joining somewhere one already is changes nothing; the server answers as for anybody.
  const [already, setAlready] = useState<Joined | null>(null);

  const read = useCallback(() => {
    if (token !== null) api<Preview>('/invites/preview', { method: 'POST', body: { token }, readsOnly: true }).then(setPreview, setError);
  }, [token]);
  useEffect(read, [read]);

  useEffect(() => {
    if (status === 'loading') void useSession.getState().load();
  }, [status]);

  const next = `/invite#${token}`;
  const inviter = preview?.inviterName.replace(/^Sample:\s*/, '') ?? '';

  async function join() {
    setBusy(true);
    setJoinError(null);
    const mine = useSession.getState().workspaces.map((w) => w.id);
    try {
      const joined = await api<Joined>('/invites/join', { method: 'POST', body: { token }, mutationId: newId() });
      await useSession.getState().refreshWorkspaces();
      if (mine.includes(joined.workspaceId)) {
        setAlready(joined);
        setBusy(false);
      } else router.replace(boardPath(joined));
    } catch (err) {
      setJoinError(err);
      setBusy(false);
    }
  }

  async function changeAccount() {
    try {
      await useSession.getState().signOut();
      setJoinError(null);
    } catch (err) {
      setJoinError(err);
    }
  }

  if (error) {
    // Only the server's own “no such invitation” says the link is dead. Anything else says nothing about it.
    const gone = error instanceof ApiError && error.status === 404;
    return gone ? (
      <AuthShell title={t('invite.goneTitle')} lede={t('invite.goneBody')}>
        <div>
          <Button onClick={() => router.push(status === 'authed' ? '/start' : '/')}>{t(status === 'authed' ? 'invite.goBoards' : 'invite.goHome')}</Button>
        </div>
      </AuthShell>
    ) : (
      <AuthShell title={t('invite.failedTitle')}>
        <ErrorState
          message={describeError(error)}
          onRetry={() => {
            setError(null);
            read();
          }}
        />
      </AuthShell>
    );
  }
  if (!preview) {
    return (
      <AuthShell title={t('invite.loading')}>
        <Skeleton rows={3} label={t('invite.loading')} />
      </AuthShell>
    );
  }
  if (already) {
    return (
      <AuthShell title={t('invite.alreadyTitle')} lede={t('invite.alreadyBody', { name: preview.workspaceName })}>
        <div>
          <Button variant="primary" onClick={() => router.replace(boardPath(already))}>
            {t(already.boardId ? 'invite.openBoard' : 'invite.openTeam')}
          </Button>
        </div>
      </AuthShell>
    );
  }

  const demoRefused = joinError instanceof ApiError && joinError.reason === 'DEMO_CANT_JOIN';

  return (
    <AuthShell eyebrow={rich('invite.from', { name: <bdi>{inviter}</bdi> })} title={t('invite.join', { name: preview.workspaceName })}>
      <dl className={styles.facts}>
        {preview.boardName ? (
          <div className={styles.fact}>
            <dt>{t('invite.board')}</dt>
            <dd>
              <bdi>{preview.boardName}</bdi>
            </dd>
          </div>
        ) : null}
        <div className={styles.fact}>
          <dt>{t('invite.yourRole')}</dt>
          <dd>
            {t(`role.${preview.role}`)}
            {preview.role === 'owner' ? null : <span className={styles.roleNote}>{t(`invite.can.${preview.role}`)}</span>}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{t('invite.validUntil')}</dt>
          <dd>{longDay(localDay(preview.expiresAt))}</dd>
        </div>
      </dl>

      {joinError ? (
        <p role="alert" className={styles.formError}>
          {describeError(joinError)}
        </p>
      ) : null}

      {status === 'authed' && user ? (
        <div className={styles.stack}>
          <div className={styles.who}>
            <Avatar name={user.name} color={user.color} size="lg" />
            <div className={styles.whoText}>
              <span className={styles.whoName}>
                <bdi>{user.name.replace(/^Sample:\s*/, '')}</bdi>
              </span>
              {user.demo ? <span>{t('invite.demoAccount')}</span> : <bdi dir="ltr">{user.email}</bdi>}
            </div>
          </div>
          {demoRefused ? (
            <Button
              variant="primary"
              onClick={async () => {
                await changeAccount();
                router.push(withNext('/register', next));
              }}
            >
              {t('invite.makeAccount')}
            </Button>
          ) : (
            <Button variant="primary" busy={busy} onClick={() => void join()}>
              {t('invite.joinButton')}
            </Button>
          )}
          <button type="button" className={styles.plainButton} onClick={() => void changeAccount()}>
            {t('invite.otherAccount')}
          </button>
        </div>
      ) : status === 'anon' ? (
        <div className={styles.stack}>
          <Button variant="primary" onClick={() => router.push(withNext('/sign-in', next))}>
            {t('invite.signInToJoin')}
          </Button>
          <p className={styles.alt}>{rich('invite.noAccount', { link: <Link href={withNext('/register', next)}>{t('invite.createOne')}</Link> })}</p>
        </div>
      ) : status === 'offline' ? (
        <ErrorState message={t('shell.unreachable')} onRetry={() => void useSession.getState().load()} />
      ) : (
        <Skeleton rows={1} label={t('invite.checking')} />
      )}
    </AuthShell>
  );
}
