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
import { Page, Section } from '@/components/shell/Page';
import { PasswordField, tooShort } from '@/components/auth/PasswordField';
import { AddressNote } from './AddressNote';
import { DeleteAccount, Download, Sessions } from './OwnData';
import { useAccountDetails } from './useAccountDetails';
import styles from './account.module.css';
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
  const account = useAccountDetails();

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
    <Page
      title={t('account.title')}
      size="form"
      sub={
        <>
          <bdi dir="ltr">{user.email}</bdi>
          {user.demo ? ` · ${t('account.demo')}` : ''}
        </>
      }
    >
      {!user.demo && account.details?.emailConfirmed === false ? <AddressNote /> : null}
      <Section id="profile-h" title={t('account.profile')}>
        <form onSubmit={saveName} noValidate className={styles.inline}>
          <TextField className={styles.grow} label={t('account.name')} value={name} onChange={(e) => setName(e.target.value)} error={nameError} maxLength={80} autoComplete="name" />
          <Button type="submit" busy={savingName} disabled={name.trim() === user.name}>
            {t('account.saveName')}
          </Button>
        </form>
        <fieldset className={styles.colours}>
          <legend className={styles.legend}>{t('account.colourHint')}</legend>
          <div className={styles.swatches}>
            {PERSON_COLOURS.map((c) => (
              <label key={c} className={styles.swatch}>
                <input type="radio" name="person-colour" checked={user.color === c} aria-label={t(`colour.${PERSON_COLOUR_NAMES[c]}`)} onChange={() => void saveColour(c)} />
                <span className={styles.dot} style={{ background: c }} aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>
        <p className={styles.preview}>
          <Avatar name={user.name} color={user.color} size="lg" />
          {t('account.colourPreview')}
        </p>
      </Section>

      <PasswordSection />

      <Section id="theme-h" title={t('account.appearance')} hint={t('account.appearanceHint')}>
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
      </Section>

      <Section id="language-h" title={t('common.language')} hint={t('account.languageHint')}>
        <div>
          <LanguageSwitch />
        </div>
      </Section>

      <Sessions {...account} />

      <Section id="session-h" title={t('account.session')}>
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
      </Section>

      <Download />
      {user.demo ? null : <DeleteAccount details={account.details} read={account.read} correct={account.correct} />}
    </Page>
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
    if (tooShort(next)) f.next = t('auth.passwordShort');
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
    <Section id="pw-h" title={t('account.password')}>
      <form onSubmit={submit} noValidate className={styles.password}>
        <PasswordField label={t('account.currentPassword')} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
        <PasswordField label={t('account.newPassword')} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} hint={t('auth.passwordHint')} />
        <PasswordField label={t('account.repeatPassword')} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <div>
          <Button type="submit" busy={busy}>
            {t('account.changePassword')}
          </Button>
        </div>
      </form>
    </Section>
  );
}