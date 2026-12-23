'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import type { Key } from '@/lib/i18n/messages';
import { api, ApiError, describeError, fieldErrors } from '@/lib/api';
import { useLinkToken } from '@/lib/link-token';
import { safeNext, withNext } from '@/lib/safe-next';
import { useSession } from '@/lib/session-store';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useReady } from '@/components/ui/useEarlyTyping';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageSwitch } from '@/components/i18n/LanguageSwitch';
import { PasswordField, tooShort } from './PasswordField';
import styles from './auth.module.css';

/**
 * What is wrong with a field or with the whole form. Kept as what happened, not as a sentence, so that it is said
 * again in the new language when somebody changes it.
 */
type Problem = Extract<Key, `auth.${string}Missing` | 'auth.emailInvalid' | 'auth.passwordShort'>;

export function AuthShell({ eyebrow, title, lede, children, footer }: { eyebrow?: ReactNode; title: ReactNode; lede?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link href="/" className={styles.wordmark}>
          Tickln
        </Link>
        <LanguageSwitch />
      </header>
      <main id="main" className={styles.center}>
        <div className={styles.card}>
          <div className={styles.head}>
            {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
            <h1 className={styles.heading}>{title}</h1>
            {lede ? <p className={styles.lede}>{lede}</p> : null}
          </div>
          {children}
          {footer ? <p className={styles.alt}>{footer}</p> : null}
        </div>
      </main>
    </div>
  );
}

/** Puts the cursor in the first field that was refused, once it is marked. */
function useFocusFirstWrong(form: RefObject<HTMLFormElement | null>, attempt: number) {
  useEffect(() => {
    if (attempt) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [form, attempt]);
}

/** When the way in was opened from an invitation, say that it is kept, and for which team. */
function useInvitedTo(next: string): string | null {
  const [team, setTeam] = useState<string | null>(null);
  const token = next.match(/^\/invite[/#]([^/?#]+)$/)?.[1];
  useEffect(() => {
    if (!token) return;
    let alive = true;
    api<{ workspaceName: string }>('/invites/preview', { method: 'POST', body: { token }, readsOnly: true }).then(
      (p) => alive && setTeam(p.workspaceName),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [token]);
  return token ? team : null;
}

/** Where to go when this is done. An invitation has its secret behind # (see withNext). */
function useNext(): string {
  const next = safeNext(useSearchParams().get('next'));
  const secret = useLinkToken();
  return next === '/invite' && secret ? `/invite#${secret}` : next;
}

export function SignInForm() {
  const ready = useReady(); // before that, sending would only reload the page and lose what is typed
  const router = useRouter();
  const sp = useSearchParams();
  const next = useNext();
  const { t, rich } = useT();
  const invitedTo = useInvitedTo(next);
  const reason = sp.get('reason');
  const notice = reason === 'reset' ? t('auth.passwordReset') : reason === 'deleted' ? t('account.deleted') : reason === 'expired' ? t('auth.sessionEnded') : invitedTo ? t('auth.invitedSignIn', { name: invitedTo }) : null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: Problem; password?: Problem }>({});
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstWrong(form, attempt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: { email?: Problem; password?: Problem } = {};
    if (!email.trim()) fields.email = 'auth.emailMissing';
    if (!password) fields.password = 'auth.passwordMissing';
    setErrors(fields);
    setFailure(null);
    if (Object.keys(fields).length) return setAttempt((n) => n + 1);
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      setFailure(err);
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('auth.signIn')} footer={rich('auth.newTo', { link: <Link href={withNext('/register', next)}>{t('auth.createAnAccount')}</Link> })}>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
      <form ref={form} className={styles.form} onSubmit={submit} noValidate>
        {failure ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <TextField label={t('auth.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email && t(errors.email)} autoFocus />
        <PasswordField label={t('auth.password')} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password && t(errors.password)} />
        <Button type="submit" variant="primary" busy={busy} disabled={!ready}>
          {t('auth.signIn')}
        </Button>
        <p className={styles.alt}>
          <Link href="/forgot-password">{t('auth.forgot')}</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterForm() {
  const ready = useReady(); // before that, sending would only reload the page and lose what is typed
  const router = useRouter();
  const next = useNext();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: Problem; email?: Problem; password?: Problem }>({});
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstWrong(form, attempt);
  const { t, rich } = useT();
  const invitedTo = useInvitedTo(next);
  // What the server found wrong: with single fields, or with the request as a whole.
  const refused = fieldErrors(failure) ?? (failure instanceof ApiError && failure.code === 'EMAIL_TAKEN' ? { email: describeError(failure) } : null);
  const fieldError = (field: 'name' | 'email' | 'password') => (errors[field] ? t(errors[field]) : refused?.[field]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: { name?: Problem; email?: Problem; password?: Problem } = {};
    if (!name.trim()) fields.name = 'auth.nameMissing';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fields.email = 'auth.emailInvalid';
    if (tooShort(password)) fields.password = 'auth.passwordShort';
    setErrors(fields);
    setFailure(null);
    if (Object.keys(fields).length) return setAttempt((n) => n + 1);
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/register', { method: 'POST', body: { name: name.trim(), email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      setFailure(err);
      setBusy(false);
      setAttempt((n) => n + 1);
    }
  }

  return (
    <AuthShell
      title={t('auth.registerTitle')}
      lede={invitedTo ? t('auth.invitedRegister', { name: invitedTo }) : t('auth.registerLede')}
      footer={rich('auth.haveAccount', { link: <Link href={withNext('/sign-in', next)}>{t('auth.signIn')}</Link> })}
    >
      <form ref={form} className={styles.form} onSubmit={submit} noValidate>
        {failure && !refused ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <TextField label={t('auth.yourName')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={fieldError('name')} maxLength={80} autoFocus />
        <TextField label={t('auth.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldError('email')} />
        <PasswordField label={t('auth.password')} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fieldError('password')} hint={t('auth.passwordHint')} />
        <Button type="submit" variant="primary" busy={busy} disabled={!ready}>
          {t('auth.createAccount')}
        </Button>
      </form>
    </AuthShell>
  );
}
