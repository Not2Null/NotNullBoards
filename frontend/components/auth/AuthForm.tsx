'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { Key } from '@/lib/i18n/messages';
import { api, ApiError, describeError, fieldErrors } from '@/lib/api';
import { safeNext } from '@/lib/safe-next';
import { useSession } from '@/lib/session-store';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import styles from './auth.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageSwitch } from '@/components/i18n/LanguageSwitch';

/**
 * What is wrong with a field or with the whole form. Kept as what happened, not as a sentence, so that it is said
 * again in the new language when somebody changes it.
 */
type Problem = Extract<Key, `auth.${string}Missing` | 'auth.emailInvalid' | 'auth.passwordShort'>;

export function AuthShell({ title, lede, children, footer }: { title: string; lede?: string; children: React.ReactNode; footer?: React.ReactNode }) {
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
          <h1 className={styles.heading}>{title}</h1>
          {lede ? <p className={styles.lede}>{lede}</p> : null}
          {children}
          {footer ? <div className={styles.alt}>{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}

export function SignInForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const { t, rich } = useT();
  const notice = sp.get('reason') === 'expired' ? t('auth.sessionEnded') : null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: Problem; password?: Problem }>({});
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: { email?: Problem; password?: Problem } = {};
    if (!email.trim()) fields.email = 'auth.emailMissing';
    if (!password) fields.password = 'auth.passwordMissing';
    setErrors(fields);
    setFailure(null);
    if (Object.keys(fields).length) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t('auth.signIn')}
      footer={rich('auth.newTo', { link: <Link href={`/register${next !== '/start' ? `?next=${encodeURIComponent(next)}` : ''}`}>{t('auth.createAnAccount')}</Link> })}
    >
      {notice ? <p className={styles.alt}>{notice}</p> : null}
      <form className={styles.form} onSubmit={submit} noValidate>
        {failure ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <TextField label={t('auth.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email && t(errors.email)} autoFocus />
        <TextField label={t('auth.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password && t(errors.password)} />
        <div className={styles.row}>
          <Button type="submit" variant="primary" busy={busy}>
            {t('auth.signIn')}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: Problem; email?: Problem; password?: Problem }>({});
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { t, rich } = useT();
  // What the server found wrong: with single fields, or with the request as a whole.
  const refused = fieldErrors(failure) ?? (failure instanceof ApiError && failure.code === 'EMAIL_TAKEN' ? { email: describeError(failure) } : null);
  const fieldError = (field: 'name' | 'email' | 'password') => (errors[field] ? t(errors[field]) : refused?.[field]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: { name?: Problem; email?: Problem; password?: Problem } = {};
    if (!name.trim()) fields.name = 'auth.nameMissing';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fields.email = 'auth.emailInvalid';
    if (password.length < 8) fields.password = 'auth.passwordShort';
    setErrors(fields);
    setFailure(null);
    if (Object.keys(fields).length) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/register', { method: 'POST', body: { name: name.trim(), email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t('auth.registerTitle')}
      lede={t('auth.registerLede')}
      footer={rich('auth.haveAccount', { link: <Link href={`/sign-in${next !== '/start' ? `?next=${encodeURIComponent(next)}` : ''}`}>{t('auth.signIn')}</Link> })}
    >
      <form className={styles.form} onSubmit={submit} noValidate>
        {failure && !refused ? (
          <p className={styles.formError} role="alert">
            {describeError(failure)}
          </p>
        ) : null}
        <TextField label={t('auth.yourName')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={fieldError('name')} maxLength={80} autoFocus />
        <TextField label={t('auth.email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldError('email')} />
        <TextField label={t('auth.password')} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fieldError('password')} hint={t('auth.passwordHint')} />
        <div className={styles.row}>
          <Button type="submit" variant="primary" busy={busy}>
            {t('auth.createAccount')}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
