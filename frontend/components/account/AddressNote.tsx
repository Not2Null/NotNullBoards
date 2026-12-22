'use client';

import { useEffect, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { toast } from '@/lib/toast-store';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './account.module.css';

/** Says that the address isn't confirmed yet. It goes away by itself when somebody comes back from the link. */
export function AddressNote() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const look = () =>
      api<{ emailConfirmed: boolean }>('/me/account').then(
        (a) => alive && setOpen(!a.emailConfirmed),
        () => {}, // nothing on this page depends on it
      );
    void look();
    window.addEventListener('focus', look);
    return () => {
      alive = false;
      window.removeEventListener('focus', look);
    };
  }, []);

  if (!open) return null;
  async function again() {
    setBusy(true);
    try {
      await api('/me/confirm', { method: 'POST', body: {} });
      toast(t('account.confirmSent'));
    } catch (err) {
      toast(describeError(err), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.note}>
      <p>{t('account.unconfirmed')}</p>
      <Button size="small" busy={busy} onClick={() => void again()}>
        {t('account.confirmAgain')}
      </Button>
    </div>
  );
}
