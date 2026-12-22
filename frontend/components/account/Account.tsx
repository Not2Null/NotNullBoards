'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, describeError, fieldErrors } from '@/lib/api';
import { newId } from '@/lib/ids';
import { PERSON_COLOUR_NAMES, PERSON_COLOURS } from '@/lib/person-colours';
import { useSession } from '@/lib/session-store';
import { toast } from '@/lib/toast-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import styles from '@/components/workspace/workspace.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageSwitch } from '@/components/i18n/LanguageSwitch';
import { Switch } from '@/components/ui/Switch';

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
  const { t } = useT();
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

  function setTheme(next: Theme) {
    setThemeState(next);
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the choice holds for this visit */
    }
    if (next === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', next);
  }

  if (!user) return null;

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError(t('account.nameMissing'));
      return;
    }
    setSavingName(true);
    try {
      const r = await api<{ user: typeof user }>('/me', { method: 'PATCH', body: { name: name.trim() }, mutationId: newId() });
      setUser(r.user);
      setNameError(null);
      toast(t('account.nameSaved'));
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
      toast(t('account.colourSaved'));
    } catch (err) {
      toast(t('account.colourFailed', { reason: describeError(err) }), { tone: 'error' });
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.h1}>{t('account.title')}</h1>
        <p className={styles.sub}><bdi dir="ltr">{user.email}</bdi>{user.demo ? ` · ${t('account.demo')}` : ''}</p>
      </div>

      <section className={styles.section} aria-labelledby="profile-h">
        <h2 id="profile-h" className={styles.h2}>
          {t('account.profile')}
        </h2>
        <form onSubmit={saveName} noValidate style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <TextField label={t('account.name')} value={name} onChange={(e) => setName(e.target.value)} error={nameError} maxLength={80} autoComplete="name" style={{ flex: '1 1 260px' }} />
          <Button type="submit" busy={savingName} disabled={name.trim() === user.name}>
            {t('account.saveName')}
          </Button>
        </form>
        <div>
          <p id="colour-h" className={styles.hint} style={{ marginBottom: 'var(--s-2)' }}>
            {t('account.colourHint')}
          </p>
          <div role="radiogroup" aria-labelledby="colour-h" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {PERSON_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={user.color === c}
                aria-label={t(`colour.${PERSON_COLOUR_NAMES[c]}`)}
                className={styles.swatch}
                style={{ background: c, width: 28, height: 28 }}
                onClick={() => void saveColour(c)}
              />
            ))}
          </div>
          <div style={{ marginTop: 'var(--s-3)', display: 'flex', alignItems: 'center', gap: 'var(--s-3)' }}>
            <Avatar name={user.name} color={user.color} size="lg" />
            <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>{t('account.colourPreview')}</span>
          </div>
        </div>
      </section>

      <PasswordSection />

      <section className={styles.section} aria-labelledby="theme-h">
        <h2 id="theme-h" className={styles.h2}>
          {t('account.appearance')}
        </h2>
        <p className={styles.hint}>{t('account.appearanceHint')}</p>
        <div>
          <Switch
            label={t('account.appearance')}
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: t('account.themeSystem') },
              { value: 'light', label: t('account.themeLight') },
              { value: 'dark', label: t('account.themeDark') },
            ]}
          />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="language-h">
        <h2 id="language-h" className={styles.h2}>
          {t('common.language')}
        </h2>
        <p className={styles.hint}>{t('account.languageHint')}</p>
        <div>
          <LanguageSwitch />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="session-h">
        <h2 id="session-h" className={styles.h2}>
          {t('account.session')}
        </h2>
        <div>
          <Button
            onClick={async () => {
              try {
                await signOut();
                router.replace('/');
              } catch (err) {
                toast(t('account.stillSignedIn', { reason: describeError(err) }), { tone: 'error' });
              }
            }}
          >
            {t('account.signOut')}
          </Button>
        </div>
      </section>
    </div>
  );
}

function PasswordSection() {
  const { t } = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!current) f.current = t('account.currentMissing');
    if (next.length < 8) f.next = t('auth.passwordShort');
    if (confirm !== next) f.confirm = t('account.mismatch');
    setErrors(f);
    if (Object.keys(f).length) return;
    setBusy(true);
    try {
      await api('/me/password', { method: 'POST', body: { current, next }, mutationId: newId() });
      setCurrent('');
      setNext('');
      setConfirm('');
      toast(t('account.passwordChanged'));
    } catch (err) {
      setErrors(fieldErrors(err) ?? { current: describeError(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="pw-h">
      <h2 id="pw-h" className={styles.h2}>
        {t('account.password')}
      </h2>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 'var(--s-3)', maxWidth: 380 }}>
        <TextField label={t('account.currentPassword')} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
        <TextField label={t('account.newPassword')} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} hint={t('auth.passwordHint')} />
        <TextField label={t('account.repeatPassword')} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <div>
          <Button type="submit" busy={busy}>
            {t('account.changePassword')}
          </Button>
        </div>
      </form>
    </section>
  );
}
