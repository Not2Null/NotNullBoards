'use client';

import { useT } from '@/components/i18n/LocaleProvider';
import type { FieldStatus } from './useTaskSave';
import styles from './FieldState.module.css';

/** Saving, saved or failed, next to the field it belongs to. Always there, so that screen readers hear it change. */
export function FieldState({ status }: { status: FieldStatus | undefined }) {
  const { t } = useT();
  return (
    <span className={`${styles.state} ${status?.kind === 'failed' ? styles.failed : ''}`} role="status" data-state={status?.kind}>
      {status?.kind === 'saving' ? t('common.saving') : status?.kind === 'saved' ? t('common.saved') : null}
      {status?.kind === 'failed' ? (
        <>
          <span className={styles.what}>{t('common.notSaved')}</span>
          <span className={styles.why}>{status.message}</span>
          <button type="button" className={styles.retry} onClick={status.retry}>
            {t('common.tryAgain')}
          </button>
        </>
      ) : null}
    </span>
  );
}
