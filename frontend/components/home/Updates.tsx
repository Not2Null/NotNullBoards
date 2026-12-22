'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { newId } from '@/lib/ids';
import { toast } from '@/lib/toast-store';
import { useUnread } from '@/lib/updates-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { MentionText } from '@/components/task/MentionText';
import { Page } from '@/components/shell/Page';
import { useT } from '@/components/i18n/LocaleProvider';
import { useLive } from './useLive';
import styles from './home.module.css';

type Update = {
  id: string;
  kind: 'assigned' | 'mentioned' | 'commented';
  read: boolean;
  createdAt: string;
  actorId: string;
  workspace: { id: string; name: string };
  board: { id: string; name: string; archived: boolean };
  task: { id: string; number: number; title: string; archived: boolean };
  comment: { id: string; excerpt: string } | null;
};
type Person = { userId: string; name: string; color: string };
type Answer = { updates: Update[]; people: Person[]; unread: number; next: string | null };

const plain = (name: string) => name.replace(/^Sample:\s*/, '');

/** By task, with the task of the newest update first. */
function byTask(updates: Update[]): Update[][] {
  const groups = new Map<string, Update[]>();
  for (const u of updates) {
    const group = groups.get(u.task.id);
    if (group) group.push(u);
    else groups.set(u.task.id, [u]);
  }
  return [...groups.values()];
}

export function Updates() {
  const { t, rich, ago } = useT();
  const unread = useUnread((s) => s.unread);
  const [updates, setUpdates] = useState<Update[] | null>(null);
  const [everybody, setPeople] = useState<Person[]>([]);
  // Whoever deleted their account has no name left.
  const people = useMemo(() => everybody.map((p) => ({ ...p, name: p.name || t('common.deletedAccount') })), [everybody, t]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const count = useRef(0);
  const turn = useRef(0);

  /** Reads as many as are on the screen again, newest first. */
  const read = useCallback(async (at_least: number) => {
    const asked = (turn.current += 1);
    try {
      let all: Update[] = [];
      const who = new Map<string, Person>();
      let after: string | null = null;
      let first: number | null = null;
      do {
        const page: Answer = await api<Answer>('/updates', { query: { limit: 30, after: after ?? undefined } });
        all = [...all, ...page.updates];
        page.people.forEach((p) => who.set(p.userId, p));
        after = page.next;
        first ??= page.unread;
      } while (after && all.length < at_least);
      if (asked !== turn.current) return;
      count.current = all.length;
      setUpdates(all);
      setPeople([...who.values()].map((p) => ({ ...p, name: plain(p.name) })));
      setNext(after);
      setError(null);
      useUnread.getState().set(first ?? 0);
    } catch (err) {
      if (asked === turn.current) setError(describeError(err));
    }
  }, []);

  const again = useCallback(() => void read(count.current), [read]);
  useEffect(again, [again]);
  useLive(again);

  /** Marks what is on the screen; what arrives at the same moment stays unread. */
  async function markRead(taskId: string | null) {
    const upTo = updates?.[0]?.id;
    if (!upTo) return;
    const mine = (u: Update) => taskId === null || u.task.id === taskId;
    setUpdates((now) => now?.map((u) => (mine(u) ? { ...u, read: true } : u)) ?? null);
    try {
      const answer = await api<{ unread: number }>('/updates/read', { method: 'POST', body: { ...(taskId ? { taskId } : { all: true }), upTo }, mutationId: newId() });
      useUnread.getState().set(answer.unread);
    } catch (err) {
      toast(describeError(err), { tone: 'error' });
      again();
    }
  }

  async function more() {
    setBusy(true);
    await read(count.current + 1);
    setBusy(false);
  }

  const person = (id: string) => people.find((p) => p.userId === id);
  const anyUnread = unread > 0 || !!updates?.some((u) => !u.read);

  return (
    <Page
      title={t('updates.title')}
      sub={updates?.length ? t('updates.lede') : undefined}
      actions={
        anyUnread && updates?.length ? (
          <Button size="small" onClick={() => void markRead(null)}>
            {t('updates.markAll')}
          </Button>
        ) : null
      }
    >
      {error ? <ErrorState message={error} onRetry={again} /> : null}
      {updates === null ? (
        error ? null : (
          <Skeleton rows={4} label={t('updates.loading')} />
        )
      ) : updates.length === 0 ? (
        <EmptyState title={t('updates.emptyTitle')}>{t('updates.emptyBody')}</EmptyState>
      ) : (
        <div className={styles.groups}>
          <ul className={styles.threads}>
            {byTask(updates).map((group) => {
              const { task, board, workspace } = group[0]!;
              const fresh = group.filter((u) => !u.read).length;
              const href = `/w/${workspace.id}/b/${board.id}${board.archived || task.archived ? '/archive' : ''}/t/${task.id}`;
              return (
                <li key={task.id} className={styles.thread} data-unread={fresh > 0 || undefined}>
                  <div className={styles.threadHead}>
                    <span className={styles.dot} aria-hidden="true" />
                    <span className={styles.what}>
                      <h2 className={styles.threadTitle}>
                        <Link href={href} className={styles.threadLink} onClick={() => fresh && void markRead(task.id)}>
                          <span dir="auto">{task.title}</span>
                        </Link>
                        {fresh ? <span className="visually-hidden"> {t('updates.unreadCount', { count: fresh })}</span> : null}
                      </h2>
                      <span className={styles.where}>
                        <bdi dir="ltr">#{task.number}</bdi> · {t('updates.where', { board: board.name, workspace: workspace.name })}
                        {task.archived ? ` · ${t('updates.archived')}` : ''}
                      </span>
                    </span>
                    {fresh ? (
                      <Button variant="ghost" size="small" aria-label={t('updates.markReadLabel', { title: task.title })} onClick={() => void markRead(task.id)}>
                        {t('updates.markRead')}
                      </Button>
                    ) : null}
                  </div>
                  <ul className={styles.entries}>
                    {group.map((u) => {
                      const who = person(u.actorId);
                      const name = <bdi className={styles.who}>{who?.name ?? t('updates.someone')}</bdi>;
                      const sentence = u.kind === 'assigned' ? 'updates.assigned' : u.kind === 'commented' ? 'updates.commented' : u.comment ? 'updates.mentionedComment' : 'updates.mentionedDescription';
                      return (
                        <li key={u.id} className={styles.entry} data-unread={!u.read || undefined}>
                          <Avatar name={who?.name ?? '?'} color={who?.color ?? 'var(--ink-3)'} />
                          <div className={styles.what}>
                            <p className={styles.sentence}>
                              <span>{rich(sentence, { name })}</span>
                              <time className={styles.when} dateTime={u.createdAt}>
                                {ago(u.createdAt)}
                              </time>
                              {!u.read ? <span className="visually-hidden">{t('updates.unreadMark')}</span> : null}
                            </p>
                            {u.comment ? (
                              <p className={styles.excerpt} dir="auto">
                                <MentionText text={u.comment.excerpt} people={people} />
                              </p>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
          {next ? (
            <div>
              <Button busy={busy} onClick={() => void more()}>
                {t('updates.more')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Page>
  );
}
