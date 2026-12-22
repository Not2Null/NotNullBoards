'use client';

import type { Priority } from '@/lib/types';
import { dueState } from '@/lib/format';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './task-bits.module.css';

/** Three bars, filled by level. Urgent uses the accent; the words are always present for screen readers. */
export function PriorityMark({ priority, withWord = false }: { priority: Priority; withWord?: boolean }) {
  const level = { none: 0, low: 1, medium: 2, high: 3, urgent: 3 }[priority];
  const { t } = useT();
  return (
    <span className={`${styles.priority} ${priority === 'urgent' ? styles.urgent : ''}`} title={t(`priority.long.${priority}`)}>
      <svg data-mirror width="12" height="10" viewBox="0 0 12 10" aria-hidden="true" focusable="false">
        {[0, 1, 2].map((i) => (
          <rect key={i} x={i * 4} y={6 - i * 3} width="3" height={4 + i * 3} rx="0.5" fill={i < level ? 'currentColor' : 'var(--line-strong)'} opacity={i < level ? 1 : 0.5} />
        ))}
      </svg>
      {priority === 'urgent' ? <span aria-hidden="true">!</span> : null}
      {withWord ? <span>{t(`priority.${priority}`)}</span> : <span className="visually-hidden">{t(`priority.long.${priority}`)}</span>}
    </span>
  );
}

/** A due date. In the list for finished work it is only a date: nothing there is late. */
export function DueText({ dueOn, today, finished = false }: { dueOn: string | null; today: string; finished?: boolean }) {
  const { t, day } = useT();
  if (!dueOn) return null;
  const state = finished ? 'later' : dueState(dueOn, today);
  const label = state === 'today' ? t('due.todayLong') : state === 'overdue' ? t('due.overdueLong', { date: day(dueOn) }) : t('due.on', { date: day(dueOn) });
  return (
    <time dateTime={dueOn} className={`${styles.due} ${styles[state]}`} title={label}>
      <span aria-hidden="true">{state === 'today' ? t('due.today') : day(dueOn)}</span>
      <span className="visually-hidden">{label}</span>
    </time>
  );
}
