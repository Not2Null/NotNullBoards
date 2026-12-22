'use client';

// What has happened to the task, folded away until it is asked for. Newest first.
import { useState } from 'react';
import { IconChevronDown, IconChevronRight } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import type { Translator } from '@/lib/i18n/core';
import type { Activity, List, Priority } from '@/lib/types';
import { fieldWord, isField } from './field-words';
import styles from './History.module.css';

type Props = { activity: Activity[]; loaded: boolean; nameOf: (id: string) => string; lists: Record<string, List>; created: { by: string; on: string } };

export function History({ activity, loaded, nameOf, lists, created }: Props) {
  const tx = useT();
  const { t } = tx;
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.section}>
      <h3>
        <button type="button" className={styles.fold} aria-expanded={open} aria-controls={open ? 'history' : undefined} onClick={() => setOpen((now) => !now)}>
          {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          {t('task.history')}
        </button>
      </h3>
      {open ? (
        <div id="history">
          {!loaded ? <Skeleton rows={2} label={t('task.loadingActivity')} /> : null}
          {loaded && activity.length === 0 ? <p className={styles.none}>{t('task.noActivity')}</p> : null}
          <ul className={styles.list}>
            {[...activity]
              // The server sends the newest first; the order is made sure of here.
              .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
              .map((a) => (
                <li key={a.id}>
                  <span>{describe(tx, a, nameOf, lists)}</span> <span className={styles.when}>{tx.ago(a.createdAt)}</span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      <p className={styles.created}>{t('task.createdBy', { name: created.by, date: tx.longDay(created.on.slice(0, 10)) })}</p>
    </section>
  );
}

const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

function describe(tx: Translator, a: Activity, nameOf: (id: string) => string, lists: Record<string, List>): string {
  const name = nameOf(a.userId);
  const text = (key: string) => (typeof a.data[key] === 'string' ? (a.data[key] as string) : undefined);
  switch (a.kind) {
    case 'created':
      return tx.t('activity.created', { name });
    case 'moved': {
      const to = text('toName') ?? lists[text('to') ?? '']?.name;
      return to ? tx.t('activity.movedTo', { name, list: to }) : tx.t('activity.moved', { name });
    }
    case 'archived':
      return tx.t('activity.archived', { name });
    case 'restored':
      return tx.t('activity.restored', { name });
    case 'commented':
      return tx.t('activity.commented', { name });
    case 'edited': {
      const fields = Array.isArray(a.data['fields']) ? (a.data['fields'] as string[]) : [];
      const names = fields.filter(isField).map((f) => fieldWord(tx, f));
      return names.length ? tx.t('activity.changedFields', { name, fields: tx.list(names) }) : tx.t('activity.edited', { name });
    }
    case 'priority': {
      const to = PRIORITIES.find((p) => p === a.data['to']);
      return to ? tx.t('activity.priorityTo', { name, priority: tx.t(`priority.${to}`) }) : tx.t('activity.priority', { name });
    }
    case 'due': {
      const to = text('to');
      if (to) return tx.t('activity.dueTo', { name, date: tx.longDay(to) });
      return tx.t(a.data['to'] === null ? 'activity.dueCleared' : 'activity.due', { name });
    }
    // The kinds the server writes (docs/API.md, "History").
    case 'title':
    case 'assignees':
    case 'labels':
    case 'description':
      return tx.t(`activity.${a.kind as 'title'}`, { name });
    case 'checklist': {
      const done = typeof a.data['done'] === 'number' ? a.data['done'] : null;
      const total = typeof a.data['total'] === 'number' ? a.data['total'] : null;
      return done !== null && total !== null ? tx.t('activity.checked', { name, done, total }) : tx.t('activity.checklist', { name });
    }
    default:
      return tx.t('activity.other', { name });
  }
}
