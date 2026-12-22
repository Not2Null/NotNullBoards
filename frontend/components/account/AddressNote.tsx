'use client';

import { useState } from 'react';
import { api, describeError } from '@/lib/api';
import { toast } from '@/lib/toast-store';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './account.module.css';

/** Says that the address isn't confirmed yet. */
export function AddressNote() {
  const { t } = useT();
  const [busy, setBusy] = useState(false);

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
