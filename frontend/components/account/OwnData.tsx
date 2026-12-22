'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, ApiError, describeError, fieldErrors } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { toast } from '@/lib/toast-store';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { Section } from '@/components/shell/Page';
import { PasswordField } from '@/components/auth/PasswordField';
import { useT } from '@/components/i18n/LocaleProvider';
import type { AccountDetails, Fate, OpenSession } from './useAccountDetails';
import styles from './account.module.css';

/** Where somebody is signed in. */
export function Sessions({ details, error, read }: { details: AccountDetails | null; error: unknown; read: () => Promise<void> }) {
  const { t, ago } = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const nameOf = (s: OpenSession) => (s.browser && s.system ? t('account.device', { browser: s.browser, system: s.system }) : (s.browser ?? s.system ?? t('account.unknownDevice')));

  async function end(id: string) {
    setBusy(id);
    try {
      if (id === 'others') await api('/me/sessions/end-others', { method: 'POST', body: {} });
      else await api(`/me/sessions/${id}`, { method: 'DELETE' });
      toast(t(id === 'others' ? 'account.othersEnded' : 'account.sessionEnded'));
    } catch (err) {
      toast(describeError(err), { tone: 'error' });
    }
    await read();
    setBusy(null);
  }

  return (
    <Section id="devices-h" title={t('account.devices')} hint={t('account.devicesHint')}>
      {details ? (
        <>
          <ul className={styles.rows}>
            {details.sessions.map((s) => (
              <li key={s.id} className={styles.device}>
                <span className={styles.deviceText}>
                  <span>{nameOf(s)}</span>
                  <span className={styles.quiet}>{s.current ? t('account.thisDevice') : t('account.lastSeen', { ago: ago(s.seenAt) })}</span>
                </span>
                {s.current ? null : (
                  <Button size="small" busy={busy === s.id} aria-label={t('account.endNamed', { name: nameOf(s) })} onClick={() => void end(s.id)}>
                    {t('account.end')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {details.sessions.length > 1 ? (
            <div>
              <Button busy={busy === 'others'} onClick={() => void end('others')}>
                {t('account.endOthers')}
              </Button>
            </div>
          ) : null}
        </>
      ) : error ? (
        <ErrorState message={describeError(error)} onRetry={() => void read()} />
      ) : (
        <Skeleton rows={2} />
      )}
    </Section>
  );
}

export function Download() {
  const { t } = useT();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const data = await api<unknown>('/me/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tickln-data.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      toast(describeError(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section id="data-h" title={t('account.data')} hint={t('account.dataHint')}>
      <div>
        <Button busy={busy} onClick={() => void save()}>
          {t('account.download')}
        </Button>
      </div>
    </Section>
  );
}

export function DeleteAccount({ details, read, correct }: { details: AccountDetails | null; read: () => Promise<void>; correct: (now: Fate[]) => void }) {
  const router = useRouter();
  const { t, list } = useT();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const teams = (fate: Fate['fate']) => details?.ifDeleted.filter((x) => x.fate === fate) ?? [];
  const blocked = teams('blocked');
  const refused = fieldErrors(failure)?.password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMissing(!password);
    setFailure(null);
    if (!password) return;
    setBusy(true);
    try {
      // The server deletes what is on the screen and nothing else.
      const ids = (fate: Fate['fate']) => teams(fate).map((x) => x.id);
      await api('/me/delete', { method: 'POST', body: { password, deletes: ids('deleted'), leaves: ids('left') } });
      const exit = '/sign-in?reason=deleted';
      useSession.getState().forget(exit);
      router.replace(exit);
    } catch (err) {
      setFailure(err);
      setBusy(false);
      if (err instanceof ApiError && Array.isArray(err.current)) {
        correct(err.current as Fate[]);
        setPassword(''); // so that nobody confirms the new list without having looked
      } else void read();
    }
  }

  const close = () => {
    setOpen(false);
    setPassword('');
    setFailure(null);
    setMissing(false);
  };
  return (
    <Section id="delete-h" title={t('account.delete')} hint={t('account.deleteHint')}>
      <div>
        <Button variant="danger" disabled={!details} onClick={() => setOpen(true)}>
          {t('account.delete')}
        </Button>
      </div>
      <Dialog open={open} onClose={close} title={t('account.deleteTitle')}>
        {blocked.length ? (
          <div className={styles.dialog}>
            <p>{t('account.blocked')}</p>
            <ul className={styles.rows}>
              {blocked.map((team) => (
                <li key={team.id} className={styles.device}>
                  <bdi className={styles.deviceText}>{team.name}</bdi>
                  <Link href={`/w/${team.id}/settings`}>{t('account.openSettings')}</Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <form className={styles.dialog} onSubmit={submit} noValidate>
            <ul className={styles.points}>
              {teams('deleted').length ? <li>{t('account.willDelete', { names: list(teams('deleted').map((x) => x.name)) })}</li> : null}
              {teams('left').length ? <li>{t('account.willLeave', { names: list(teams('left').map((x) => x.name)) })}</li> : null}
              <li>{t('account.cantUndo')}</li>
            </ul>
            {failure && !refused ? (
              <p role="alert" className={styles.problem}>
                {describeError(failure)}
              </p>
            ) : null}
            <PasswordField
              label={t('account.currentPassword')}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={missing ? t('account.currentMissing') : refused}
            />
            <div className={styles.dialogActions}>
              <Button onClick={close}>{t('account.keep')}</Button>
              <Button type="submit" variant="danger" busy={busy}>
                {t('account.deleteForever')}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </Section>
  );
}
