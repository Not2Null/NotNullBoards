'use client';

import { IconClose } from './icons';
import { useToasts } from '@/lib/toast-store';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Toaster.module.css';

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  const { t: say } = useT();
  return (
    <div className={styles.region} role="region" aria-label={say('common.notifications')}>
      <div aria-live="polite" className={styles.region} style={{ position: 'static', width: 'auto', padding: 0, margin: 0, display: 'grid', gap: 8, pointerEvents: 'none' }}>
        {toasts.map((t) => (
          <div key={t.id} className={`${styles.toast} ${t.tone === 'error' ? styles.error : ''}`} role={t.tone === 'error' ? 'alert' : 'status'}>
            <span className={styles.message}>{t.message}</span>
            {t.action ? (
              <button
                type="button"
                className={styles.action}
                onClick={async () => {
                  dismiss(t.id);
                  await t.action!.run();
                }}
              >
                {t.action.label}
              </button>
            ) : null}
            <button type="button" className={styles.dismiss} aria-label={say('common.dismiss')} onClick={() => dismiss(t.id)}>
              <IconClose size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
