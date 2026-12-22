'use client';

import { useRef } from 'react';
import { IconClose } from './icons';
import { useToasts, type Toast } from '@/lib/toast-store';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Toaster.module.css';

/** Short messages at the bottom of the screen, with an action such as Undo. They wait while someone is on them. */
export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  const hold = useToasts((s) => s.hold);
  const { t } = useT();
  // Where focus was before it came here, so that it can go back when the message it is on goes away.
  const from = useRef<HTMLElement | null>(null);

  function close(toast: Toast) {
    const focused = document.activeElement?.closest(`[data-toast="${toast.id}"]`);
    dismiss(toast.id);
    if (!focused) return;
    const back = from.current && document.contains(from.current) ? from.current : document.getElementById('main');
    back?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.region} role="region" aria-label={t('common.notifications')}>
      <div
        aria-live="polite"
        className={styles.list}
        onFocus={(e) => {
          if (e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget;
          hold(true);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) hold(false);
        }}
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
      >
        {toasts.map((toast) => (
          <div key={toast.id} data-toast={toast.id} className={`${styles.toast} ${toast.tone === 'error' ? styles.error : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
            <span className={styles.message}>{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                className={styles.action}
                onClick={async () => {
                  close(toast);
                  await toast.action!.run();
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
            <button type="button" className={styles.dismiss} aria-label={t('common.dismiss')} onClick={() => close(toast)}>
              <IconClose size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
