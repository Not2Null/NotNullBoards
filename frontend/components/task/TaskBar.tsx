'use client';

// The panel's header: where the task is, the way to its neighbours, its link, archiving, and the way out.
import Link from 'next/link';
import { useState } from 'react';
import { boardStore } from '@/lib/board-store';
import { toast } from '@/lib/toast-store';
import { IconButton } from '@/components/ui/IconButton';
import { IconArchive, IconChevronDown, IconChevronLeft, IconClose, IconLink } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import type { Task } from '@/lib/types';
import styles from './TaskBar.module.css';

type Props = {
  task: Task | null;
  listName: string;
  canEdit: boolean;
  boardUrl: string;
  href: string | null;
  previous: string | null;
  next: string | null;
  onGo: (which: 'previous' | 'next') => void;
  onClose: () => void;
};

export function TaskBar({ task, listName, canEdit, boardUrl, href, previous, next, onGo, onClose }: Props) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const readOnly = !!task && (!canEdit || task.archived);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${href}`);
      toast(t('task.linkCopied'));
    } catch {
      toast(t('task.linkNotCopied'), { tone: 'error' });
    }
  }

  return (
    <div className={styles.bar}>
      <Link href={boardUrl} scroll={false} className={styles.back} aria-label={t('task.back')}>
        <IconChevronLeft size={16} />
        <span>{t('task.backShort')}</span>
      </Link>
      <span className={styles.crumb}>
        {task ? (
          <>
            {listName ? <bdi className={`cut ${styles.list}`}>{listName}</bdi> : null}
            <bdi dir="ltr" className={styles.number}>
              #{task.number}
            </bdi>
            {task.archived ? <span className={styles.tag}>{t('task.archived')}</span> : null}
            {!canEdit ? <span className={styles.tag}>{t('task.readOnly')}</span> : null}
          </>
        ) : (
          t('task.untitled')
        )}
      </span>
      {previous || next ? (
        <>
          <IconButton label={t('task.previous')} size="small" id="task-previous" disabled={!previous} aria-keyshortcuts="K" onClick={() => onGo('previous')}>
            <IconChevronDown className={styles.up} />
          </IconButton>
          <IconButton label={t('task.next')} size="small" id="task-next" disabled={!next} aria-keyshortcuts="J" onClick={() => onGo('next')}>
            <IconChevronDown />
          </IconButton>
        </>
      ) : null}
      {task && href ? (
        <IconButton label={t('task.copyLink')} size="small" onClick={() => void copy()}>
          <IconLink />
        </IconButton>
      ) : null}
      {task && !readOnly ? (
        <IconButton
          label={t('task.archiveButton')}
          size="small"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            // The message that follows has the way back.
            await boardStore.getState().archiveTask(task.id);
            setBusy(false);
            onClose();
          }}
        >
          <IconArchive />
        </IconButton>
      ) : null}
      <IconButton label={t('task.close')} size="small" className={styles.close} onClick={onClose}>
        <IconClose />
      </IconButton>
    </div>
  );
}
