'use client';

import { Menu, MenuItem } from '@/components/ui/Menu';
import { Switch } from '@/components/ui/Switch';
import { IconGlobe } from '@/components/ui/icons';
import { LANGUAGE_NAMES, LOCALES } from '@/lib/i18n/locale';
import { useLocale, useT } from './LocaleProvider';

/** Both languages side by side, each under its own name. For public pages and the account page. */
export function LanguageSwitch() {
  const { locale, setLocale } = useLocale();
  const { t } = useT();
  return <Switch label={t('common.language')} value={locale} onChange={setLocale} options={LOCALES.map((l) => ({ value: l, label: LANGUAGE_NAMES[l], lang: l }))} />;
}

/** The same behind one button, where space is short: beside the account link. */
export function LanguageMenu() {
  const { locale, setLocale } = useLocale();
  const { t } = useT();
  return (
    <Menu label={t('common.language')} trigger={<IconGlobe />}>
      {LOCALES.map((l) => (
        <MenuItem key={l} checked={l === locale} lang={l} onSelect={() => setLocale(l)}>
          {LANGUAGE_NAMES[l]}
        </MenuItem>
      ))}
    </Menu>
  );
}
