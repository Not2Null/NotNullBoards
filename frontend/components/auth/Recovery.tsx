'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { api, ApiError, describeError, fieldErrors } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import { AuthShell } from './AuthForm';
import { PasswordField } from './PasswordField';
import styles from './auth.module.css';

const onHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};
/** The secret of a link from a message. It stands after #, which no browser sends to a server. Null until the page runs. */
const useLinkToken = () =>
  useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
  );

const isDead = (err: unknown) => err instanceof ApiError && err.reason === 'LINK_INVALID';

export function ForgotForm() {
  const { t, rich } = useT();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const address = email.trim();
    const wrong = !/^\S+@\S+\.\S+$/.test(address);
    setInvalid(wrong);
    setFailure(null);
    if (wrong) return;
    setBusy(true);
    try {
      await api('/auth/forgot', { method: 'POST', body: { email: address } });
      setSentTo(address);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  const back = <Link href="/sign-in">{t('recovery.backToSignIn')}</Link>;
  if (sentTo) {
    // The server doesn't say whether there is such an account, so neither does this page.
    return (
      <AuthShell title={t('recovery.sentTitle')} footer={back}>
        <div className={styles.stack} role="status">
          <p>{rich('recovery.sentBody', { email: <bdi dir="ltr">{sentTo}</bdi> })}</p>
          <p className={styles.alt}>{t('recovery.sentHint')}</p>
        </div>
        <button type="button" className={styles.plainButton} onClick={() => setSentTo(null)}>
          {t('recovery.otherAddress')}
        </button>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('recovery.forgotTitle')} lede={t('recovery.forgotLede')} footer={back}>
      <form className={styles.form} onSubmit={submit} noValidate>
        {failure ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <TextField label={t('auth.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={invalid ? t('auth.emailInvalid') : null} autoFocus />
        <Button type="submit" variant="primary" busy={busy}>
          {t('recovery.sendLink')}
        </Button>
      </form>
    </AuthShell>
  );
}

export function ResetForm() {
  const token = useLinkToken();
  // Another link opened in the same tab starts again from the beginning.
  return token === null ? <Checking /> : <ResetWith key={token} token={token} />;
}

function Checking() {
  const { t } = useT();
  return (
    <AuthShell title={t('recovery.resetTitle')}>
      <Skeleton rows={2} label={t('recovery.checking')} />
    </AuthShell>
  );
}

function ResetWith({ token }: { token: string }) {
  const router = useRouter();
  const { t } = useT();
  const [works, setWorks] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [tooShort, setTooShort] = useState(false);
  const [busy, setBusy] = useState(false);

  // Asked first, so that nobody thinks of a password for a link that is used up.
  const look = useCallback(() => {
    api('/auth/reset/check', { method: 'POST', body: { token } }).then(() => setWorks(true), setProblem);
  }, [token]);
  useEffect(look, [look]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const short = password.length < 8;
    setTooShort(short);
    setFailure(null);
    if (short) return;
    setBusy(true);
    try {
      await api('/auth/reset', { method: 'POST', body: { token, password } });
      // Whoever was signed in here may be signed out now.
      if (useSession.getState().status !== 'loading') await useSession.getState().load();
      router.replace('/sign-in?reason=reset');
    } catch (err) {
      if (isDead(err)) setProblem(err);
      else setFailure(err);
      setBusy(false);
    }
  }

  if (isDead(problem)) {
    return (
      <AuthShell title={t('recovery.deadTitle')} lede={t('recovery.deadReset')}>
        <div>
          <Button variant="primary" onClick={() => router.push('/forgot-password')}>
            {t('recovery.newLink')}
          </Button>
        </div>
      </AuthShell>
    );
  }
  if (problem) {
    return (
      <AuthShell title={t('recovery.resetTitle')}>
        <ErrorState
          message={describeError(problem)}
          onRetry={() => {
            setProblem(null);
            look();
          }}
        />
      </AuthShell>
    );
  }
  if (!works) return <Checking />;

  const refused = fieldErrors(failure)?.password;
  return (
    <AuthShell title={t('recovery.resetTitle')} lede={t('recovery.resetLede')}>
      <form className={styles.form} onSubmit={submit} noValidate>
        {failure && !refused ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <PasswordField
          label={t('account.newPassword')}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={tooShort ? t('auth.passwordShort') : refused}
          hint={t('auth.passwordHint')}
          autoFocus
        />
        <Button type="submit" variant="primary" busy={busy}>
          {t('recovery.savePassword')}
        </Button>
      </form>
    </AuthShell>
  );
}

/** Confirming takes a click: programs that open every link in a message to look for harm must not do it. */
export function ConfirmAddress() {
  const router = useRouter();
  const token = useLinkToken();
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);

  async function confirm() {
    setBusy(true);
    setFailure(null);
    try {
      await api('/auth/confirm', { method: 'POST', body: { token } });
      setDone(true);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  if (done || isDead(failure)) {
    return (
      <AuthShell title={t(done ? 'recovery.confirmedTitle' : 'recovery.deadTitle')} lede={t(done ? 'recovery.confirmedBody' : 'recovery.deadConfirm')}>
        <div>
          <Button variant="primary" onClick={() => router.push(done ? '/start' : '/account')}>
            {t(done ? 'invite.goBoards' : 'recovery.toAccount')}
          </Button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('recovery.confirmTitle')} lede={t('recovery.confirmLede')}>
      {failure ? (
        <p className={styles.formError} role="alert">
          {describeError(failure)}
        </p>
      ) : null}
      <div>
        <Button variant="primary" busy={busy} disabled={token === null} onClick={() => void confirm()}>
          {t('recovery.confirmButton')}
        </Button>
      </div>
    </AuthShell>
  );
}
