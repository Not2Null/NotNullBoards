'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, ApiError, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import styles from './auth.module.css';

/** Where to go after signing in. Only same-site paths are allowed. */
export function safeNext(raw: string | null, fallback = '/start'): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return fallback;
  return raw;
}

export function AuthShell({ title, lede, children, footer }: { title: string; lede?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link href="/" className={styles.wordmark}>
          Tickln
        </Link>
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
  const notice = sp.get('reason') === 'expired' ? 'Your session ended. Sign in again to continue.' : null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    if (!email.trim()) fields.email = 'Enter the email you registered with.';
    if (!password) fields.password = 'Enter your password.';
    setErrors(fields);
    setFormError(null);
    if (Object.keys(fields).length) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_CREDENTIALS') setFormError('Email or password is wrong. Check both and try again.');
      else setFormError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      footer={
        <>
          New to Tickln?{' '}
          <Link href={`/register${next !== '/start' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
        </>
      }
    >
      {notice ? <p className={styles.alt}>{notice}</p> : null}
      <form className={styles.form} onSubmit={submit} noValidate>
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} autoFocus />
        <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <div className={styles.row}>
          <Button type="submit" variant="primary" busy={busy}>
            Sign in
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    if (!name.trim()) fields.name = 'Enter the name your team will see.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fields.email = 'Enter a valid email address.';
    if (password.length < 8) fields.password = 'Use at least 8 characters.';
    setErrors(fields);
    setFormError(null);
    if (Object.keys(fields).length) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/auth/register', { method: 'POST', body: { name: name.trim(), email: email.trim(), password } });
      await useSession.getState().setSignedIn(r.user);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && (err.fields || err.code === 'EMAIL_TAKEN')) {
        setErrors({ ...(err.fields ?? {}), ...(err.code === 'EMAIL_TAKEN' && !err.fields ? { email: 'That email already has an account. Sign in instead.' } : {}) });
      } else {
        setFormError(describeError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      lede="You'll start with no workspace. Create one, or join a team with an invitation link."
      footer={
        <>
          Already have an account? <Link href={`/sign-in${next !== '/start' ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link>
        </>
      }
    >
      <form className={styles.form} onSubmit={submit} noValidate>
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        <TextField label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} maxLength={80} autoFocus />
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
        <TextField label="Password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 8 characters." />
        <div className={styles.row}>
          <Button type="submit" variant="primary" busy={busy}>
            Create account
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
