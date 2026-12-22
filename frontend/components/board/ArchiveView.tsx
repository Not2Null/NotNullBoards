'use client';

import Link from 'next/link';
import { useEffect, useState, type MouseEvent } from 'react';
import { api, describeError } from '@/lib/api';
import { boardStore, useBoard } from '@/lib/board-store';
import { toast } from '@/lib/toast-store';
import { useLiveSearchParams } from '@/lib/url-filters';
import type { List, Task } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { IconUndo } from '@/components/ui/icons';
import styles from './ListView.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = { workspaceId: string; boardId: string; canEdit: boolean; selectedId: string | null; onOpen: (taskId: string) => void };
type Data = { lists: List[]; tasks: Task[] };

export function ArchiveView({ workspaceId, boardId, canEdit, selectedId, onOpen }: Props) {
  const { t, ago } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sp = useLiveSearchParams();
  const qs = sp.toString();
  const lists = useBoard((s) => s.lists);
  // Changes that come in live (a task archived or restored by someone else) refresh this view.
  const liveTick = useBoard((s) => s.seq);

  // Loads once per board, again after a retry, and whenever the board changes live.
  useEffect(() => {
    let alive = true;
    api<Data>(`/boards/${boardId}/archive`)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((err) => alive && setError(describeError(err)));
    return () => {
      alive = false;
    };
  }, [boardId, attempt, liveTick]);
  const load = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  // A refresh that fails leaves what is on the screen.
  if (error && !data)
    return (
      <div className={styles.wrap}>
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  if (!data)
    return (
      <div className={styles.wrap}>
        <Skeleton rows={4} label={t('archive.loading')} />
      </div>
    );

  const archivedLists = data.lists.filter((l) => l.archived);
  if (data.tasks.length === 0 && archivedLists.length === 0) {
    return (
      <div className={styles.wrap}>
        <EmptyState title={t('archive.emptyTitle')}>{t('archive.emptyBody')}</EmptyState>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      {data.tasks.length > 0 ? (
        <section className={styles.section} aria-labelledby="arch-tasks">
          <h2 id="arch-tasks" className={styles.heading}>
            {t('archive.tasks', { count: data.tasks.length })}
          </h2>
          <ul className={styles.archived}>
            {data.tasks.map((task) => (
              <li key={task.id} data-selected={selectedId === task.id ? 'true' : undefined}>
                <div className={styles.what}>
                  <Link
                    href={`/w/${workspaceId}/b/${boardId}/archive/t/${task.id}${qs ? `?${qs}` : ''}`}
                    scroll={false}
                    className={styles.link}
                    onClick={(e: MouseEvent) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                      e.preventDefault();
                      onOpen(task.id);
                    }}
                    dir="auto"
                  >
                    {task.title}
                  </Link>
                  <div className={styles.facts}>
                    <span className={styles.number}>
                      <bdi dir="ltr">#{task.number}</bdi>
                    </span>
                    <bdi className={styles.inList}>{lists[task.listId]?.name ?? data.lists.find((l) => l.id === task.listId)?.name ?? t('archive.itsList')}</bdi>
                    <span>{ago(task.updatedAt)}</span>
                  </div>
                </div>
                {canEdit ? (
                  <Button
                    size="small"
                    onClick={async () => {
                      const out = await boardStore.getState().restoreTask(task.id, task.version);
                      if (out.ok) {
                        toast(t('archive.restored', { title: task.title }));
                        load();
                      } else toast(out.message, { tone: 'error' });
                    }}
                  >
                    <IconUndo size={14} /> {t('common.restore')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {archivedLists.length > 0 ? (
        <section className={styles.section} aria-labelledby="arch-lists">
          <h2 id="arch-lists" className={styles.heading}>
            {t('archive.lists', { count: archivedLists.length })}
          </h2>
          <ul className={styles.archived}>
            {archivedLists.map((l) => (
              <li key={l.id}>
                <div className={styles.what}>
                  <bdi>{l.name}</bdi>
                </div>
                {canEdit ? (
                  <Button
                    size="small"
                    onClick={async () => {
                      const out = await boardStore.getState().restoreList(l.id);
                      if (out.ok) load();
                      else toast(out.message, { tone: 'error' });
                    }}
                  >
                    <IconUndo size={14} /> {t('common.restore')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
