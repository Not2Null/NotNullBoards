'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { toast } from '@/lib/toast-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import styles from '@/components/workspace/workspace.module.css';

const USER_COLOURS = ['#b0401a', '#1f4e86', '#2d5f1b', '#5b3788', '#0f5e58', '#8a3d0b', '#7a6a00', '#55504a'];
type Theme = 'system' | 'light' | 'dark';
const THEME_KEY = 'tickln-theme';

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

export function Account() {
  const router = useRouter();
  const user = useSession((s) => s.user);
  const signOut = useSession((s) => s.signOut);
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState(user?.name ?? '');
  const [seenName, setSeenName] = useState(user?.name ?? '');
  if ((user?.name ?? '') !== seenName) {
    setSeenName(user?.name ?? '');
    setName(user?.name ?? '');
  }
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [theme, setThemeState] = useState<Theme>(readTheme);

  function setTheme(t: Theme) {
    setThemeState(t);
    try {
      if (t === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, t);
    } catch {
      /* private mode: the choice holds for this visit */
    }
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
  }

  if (!user) return null;

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError('Enter a name.');
      return;
    }
    setSavingName(true);
    try {
      const r = await api<{ user: typeof user }>('/me', { method: 'PATCH', body: { name: name.trim() }, mutationId: newId() });
      setUser(r.user);
      setNameError(null);
      toast('Name saved.');
    } catch (err) {
      setNameError(describeError(err));
    } finally {
      setSavingName(false);
    }
  };

  const saveColour = async (c: string) => {
    try {
      const r = await api<{ user: typeof user }>('/me', { method: 'PATCH', body: { color: c }, mutationId: newId() });
      setUser(r.user);
      toast('Colour saved.');
    } catch (err) {
      toast(`Couldn't save the colour. ${describeError(err)}`, { tone: 'error' });
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.h1}>Account</h1>
        <p className={styles.sub}>{user.email}{user.demo ? ' · Demo account, deleted after 24 hours.' : ''}</p>
      </div>

      <section className={styles.section} aria-labelledby="profile-h">
        <h2 id="profile-h" className={styles.h2}>
          Profile
        </h2>
        <form onSubmit={saveName} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={nameError} maxLength={80} autoComplete="name" style={{ flex: '1 1 260px' }} />
          <Button type="submit" busy={savingName} disabled={name.trim() === user.name}>
            Save name
          </Button>
        </form>
        <div>
          <p id="colour-h" className={styles.hint} style={{ marginBottom: 'var(--s-2)' }}>
            Colour, shown behind your initials
          </p>
          <div role="radiogroup" aria-labelledby="colour-h" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {USER_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={user.color === c}
                aria-label={`Colour ${c}`}
                className={styles.swatch}
                style={{ background: c, width: 28, height: 28 }}
                onClick={() => void saveColour(c)}
              />
            ))}
          </div>
          <div style={{ marginTop: 'var(--s-3)', display: 'flex', alignItems: 'center', gap: 'var(--s-3)' }}>
            <Avatar name={user.name} color={user.color} size="lg" />
            <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>How your initials look on tasks and in presence.</span>
          </div>
        </div>
      </section>

      <PasswordSection />

      <section className={styles.section} aria-labelledby="theme-h">
        <h2 id="theme-h" className={styles.h2}>
          Appearance
        </h2>
        <p className={styles.hint}>Follows your system unless you choose here. Saved on this device only.</p>
        <div className={styles.theme} role="radiogroup" aria-labelledby="theme-h">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => setTheme(t)}>
              {t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="session-h">
        <h2 id="session-h" className={styles.h2}>
          Session
        </h2>
        <div>
          <Button
            onClick={async () => {
              try {
                await signOut();
                router.replace('/');
              } catch (err) {
                toast(`You're still signed in. ${describeError(err)}`, { tone: 'error' });
              }
            }}
          >
            Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!current) f.current = 'Enter your current password.';
    if (next.length < 8) f.next = 'Use at least 8 characters.';
    if (confirm !== next) f.confirm = 'The two new passwords do not match.';
    setErrors(f);
    if (Object.keys(f).length) return;
    setBusy(true);
    try {
      await api('/me/password', { method: 'POST', body: { current, next }, mutationId: newId() });
      setCurrent('');
      setNext('');
      setConfirm('');
      toast('Password changed.');
    } catch (err) {
      const fields = (err as { fields?: Record<string, string> }).fields;
      setErrors(fields ?? { current: describeError(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="pw-h">
      <h2 id="pw-h" className={styles.h2}>
        Password
      </h2>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-3)', maxWidth: 380 }}>
        <TextField label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
        <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} hint="At least 8 characters." />
        <TextField label="Repeat new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <div>
          <Button type="submit" busy={busy}>
            Change password
          </Button>
        </div>
      </form>
    </section>
  );
}
