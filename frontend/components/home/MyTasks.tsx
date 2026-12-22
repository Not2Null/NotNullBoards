'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { todayKey } from '@/lib/filters';
import type { Priority } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { PriorityMark } from '@/components/board/task-bits';
import { Page } from '@/components/shell/Page';
import { useT } from '@/components/i18n/LocaleProvider';
import { useLive } from './useLive';
import styles from './home.module.css';

type MyTask = {
  id: string;
  number: number;
  title: string;
  priority: Priority;
  dueOn: string | null;
  workspace: { id: string; name: string };
  board: { id: string; name: string };
  list: { id: string; name: string };
};
type Answer = { tasks: MyTask[]; next: string | null };
type Group = 'overdue' | 'today' | 'upcoming' | 'none';

const GROUPS: Group[] = ['overdue', 'today', 'upcoming', 'none'];
const groupOf = (dueOn: string | null, today: string): Group => (!dueOn ? 'none' : dueOn < today ? 'overdue' : dueOn === today ? 'today' : 'upcoming');

export function MyTasks() {
  const { t, day } = useT();
  const [tasks, setTasks] = useState<MyTask[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // “Today” is the reader's own day, and moves at their midnight.
  const [today, setToday] = useState(() => todayKey());
  const count = useRef(0);
  const turn = useRef(0);

  /** Reads as many as are on the screen again, page by page. */
  const read = useCallback(async (at_least: number) => {
    const asked = (turn.current += 1);
    try {
      let all: MyTask[] = [];
      let after: string | null = null;
      do {
        const page: Answer = await api<Answer>('/me/tasks', { query: { limit: 100, after: after ?? undefined } });
        all = [...all, ...page.tasks];
        after = page.next;
      } while (after && all.length < at_least);
      if (asked !== turn.current) return;
      count.current = all.length;
      setTasks(all);
      setNext(after);
      setError(null);
      setToday(todayKey());
    } catch (err) {
      if (asked === turn.current) setError(describeError(err));
    }
  }, []);

  const again = useCallback(() => void read(count.current), [read]);
  useEffect(again, [again]);
  useLive(again);
  useEffect(() => {
    const clock = setInterval(() => setToday(todayKey()), 60_000);
    return () => clearInterval(clock);
  }, []);

  async function more() {
    setBusy(true);
    await read(count.current + 1);
    setBusy(false);
  }

  return (
    <Page title={t('tasks.title')} sub={tasks?.length ? t('tasks.lede') : undefined}>
      {error ? <ErrorState message={error} onRetry={again} /> : null}
      {tasks === null ? (
        error ? null : (
          <Skeleton rows={4} label={t('tasks.loading')} />
        )
      ) : tasks.length === 0 ? (
        <EmptyState
          title={t('tasks.emptyTitle')}
          action={
            <Link href="/start" className={styles.textLink}>
              {t('tasks.open')}
            </Link>
          }
        >
          {t('tasks.emptyBody')}
        </EmptyState>
      ) : (
        <div className={styles.groups}>
          {GROUPS.map((group) => {
            const rows = tasks.filter((task) => groupOf(task.dueOn, today) === group);
            if (!rows.length) return null;
            return (
              <section key={group} aria-labelledby={`tasks-${group}`} data-group={group}>
                <h2 id={`tasks-${group}`} className={`${styles.groupTitle} ${styles[group]}`}>
                  {t(`tasks.${group}`)}
                  {group === 'today' ? <span className={styles.groupDate}>{day(today)}</span> : null}
                  <span className={styles.groupCount}>{t('tasks.count', { count: rows.length })}</span>
                </h2>
                <ul className={styles.rows}>
                  {rows.map((task) => (
                    <li key={task.id}>
                      <Link href={`/w/${task.workspace.id}/b/${task.board.id}/t/${task.id}`} className={styles.task}>
                        <span className={`${styles.date} ${group === 'overdue' ? styles.late : group === 'today' ? styles.now : ''}`}>
                          {task.dueOn ? <time dateTime={task.dueOn}>{day(task.dueOn)}</time> : <span aria-hidden="true">·</span>}
                        </span>
                        <span className={styles.what}>
                          <span className={styles.taskTitle} dir="auto">
                            {task.title}
                          </span>
                          <span className={styles.where}>{t('tasks.where', { board: task.board.name, list: task.list.name, workspace: task.workspace.name })}</span>
                        </span>
                        {task.priority !== 'none' ? <PriorityMark priority={task.priority} /> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {next ? (
            <div>
              <Button busy={busy} onClick={() => void more()}>
                {t('tasks.more')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Page>
  );
}
