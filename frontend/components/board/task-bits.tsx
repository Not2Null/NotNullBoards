import type { Priority } from '@/lib/types';
import { dueState, formatDay } from '@/lib/format';
import styles from './task-bits.module.css';

const PRIORITY_LABEL: Record<Priority, string> = { none: 'No priority', low: 'Low priority', medium: 'Medium priority', high: 'High priority', urgent: 'Urgent' };

/** Three bars, filled by level. Urgent uses the accent; the words are always present for screen readers. */
export function PriorityMark({ priority, withWord = false }: { priority: Priority; withWord?: boolean }) {
  const level = { none: 0, low: 1, medium: 2, high: 3, urgent: 3 }[priority];
  return (
    <span className={`${styles.priority} ${priority === 'urgent' ? styles.urgent : ''}`} title={PRIORITY_LABEL[priority]}>
      <svg width="12" height="10" viewBox="0 0 12 10" aria-hidden="true" focusable="false">
        {[0, 1, 2].map((i) => (
          <rect key={i} x={i * 4} y={6 - i * 3} width="3" height={4 + i * 3} rx="0.5" fill={i < level ? 'currentColor' : 'var(--line-strong)'} opacity={i < level ? 1 : 0.5} />
        ))}
      </svg>
      {withWord ? <span>{PRIORITY_LABEL[priority].replace(' priority', '')}</span> : <span className="visually-hidden">{PRIORITY_LABEL[priority]}</span>}
    </span>
  );
}

export function DueText({ dueOn, today }: { dueOn: string | null; today: string }) {
  if (!dueOn) return null;
  const state = dueState(dueOn, today);
  const label = state === 'today' ? 'Due today' : state === 'overdue' ? `Overdue, was due ${formatDay(dueOn)}` : `Due ${formatDay(dueOn)}`;
  return (
    <time dateTime={dueOn} className={`${styles.due} ${styles[state]}`} title={label}>
      {state === 'today' ? 'Today' : formatDay(dueOn)}
      <span className="visually-hidden"> ({label})</span>
    </time>
  );
}
