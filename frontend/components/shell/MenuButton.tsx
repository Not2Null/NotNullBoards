'use client';

import { useUi } from '@/lib/ui-store';
import { useUnread } from '@/lib/updates-store';
import { Button } from '@/components/ui/Button';
import { IconList } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './MenuButton.module.css';

/** Opens the sidebar on a phone. A dot says that something is unread in there. */
export function MenuButton() {
  const { t } = useT();
  const open = useUi((s) => s.drawer);
  const setDrawer = useUi((s) => s.setDrawer);
  const unread = useUnread((s) => s.unread);
  return (
    <span className={styles.wrap}>
      <Button variant="ghost" icon aria-label={unread ? t('nav.menuUnread', { count: unread }) : t('nav.menu')} aria-expanded={open} aria-controls="sidebar" onClick={() => setDrawer(true)}>
        <IconList />
      </Button>
      {unread ? <span className={styles.dot} aria-hidden="true" /> : null}
    </span>
  );
}
