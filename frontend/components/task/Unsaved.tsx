'use client';

import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Unsaved.module.css';

/** Text that is typed but not saved, and what to do with it. */
export function Unsaved({ message, failed, onSave, onDiscard }: { message: string; failed: boolean; onSave?: () => void; onDiscard: () => void }) {
  const { t } = useT();
  return (
    // Pressing a button here must not count as leaving the field, which would save the text first.
    <div className={styles.unsaved} data-unsaved onMouseDown={(e) => e.preventDefault()}>
      <p className={failed ? styles.failed : styles.note} role={failed ? 'alert' : undefined}>
        {message}
      </p>
      {onSave ? (
        <Button size="small" onClick={onSave}>
          {t('common.tryAgain')}
        </Button>
      ) : null}
      <Button size="small" variant="ghost" onClick={onDiscard}>
        {t('task.discard')}
      </Button>
    </div>
  );
}
