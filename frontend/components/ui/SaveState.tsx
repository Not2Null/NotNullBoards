'use client';

import { useT } from '@/components/i18n/LocaleProvider';
import styles from './SaveState.module.css';

/** What happened to a change, next to the field it belongs to. Always mounted, so that screen readers hear it. */
export function SaveState({ state, onRetry }: { state: 'idle' | 'saving' | 'saved' | 'failed'; onRetry?: () => void }) {
  const { t } = useT();
  return (
    <span className={`${styles.state} ${state === 'failed' ? styles.failed : ''}`} role="status">
      {state === 'saving' ? t('common.saving') : state === 'saved' ? t('common.saved') : state === 'failed' ? t('common.notSaved') : null}
      {state === 'failed' && onRetry ? (
        <button type="button" className={styles.retry} onClick={onRetry}>
          {t('common.retry')}
        </button>
      ) : null}
    </span>
  );
}
