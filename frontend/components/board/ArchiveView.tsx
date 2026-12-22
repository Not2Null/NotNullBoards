'use client';

import Link from 'next/link';
import { useLiveSearchParams } from '@/lib/url-filters';
import { useEffect, useState } from 'react';
import { api, describeError } from '@/lib/api';
import { boardStore, useBoard } from '@/lib/board-store';
import { toast } from '@/lib/toast-store';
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
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(describeError(err)));
    return () => {
      alive = false;
    };
  }, [boardId, attempt, liveTick]);
  const load = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (error) return <div style={{ padding: 'var(--s-6) var(--s-4)' }}><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!data) return <div style={{ padding: 'var(--s-6) var(--s-4)' }}><Skeleton rows={4} label={t('archive.loading')} /></div>;

  const archivedLists = data.lists.filter((l) => l.archived);
  if (data.tasks.length === 0 && archivedLists.length === 0) {
    return (
      <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
        <EmptyState title={t('archive.emptyTitle')}>{t('archive.emptyBody')}</EmptyState>
      </div>
    );
  }

  return (
    <div className={styles.wrap} style={{ display: 'grid', gap: 'var(--s-6)' }}>
      {data.tasks.length > 0 ? (
        <section aria-labelledby="arch-tasks">
          <h2 id="arch-tasks" style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, margin: '0 0 var(--s-2)' }}>
            {t('archive.tasks', { count: data.tasks.length })}
          </h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
            {data.tasks.map((task) => (
              <li key={task.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, borderBottom: 'var(--hairline)', padding: '4px 0', flexWrap: 'wrap' }} data-selected={selectedId === task.id ? 'true' : undefined}>
                <Link href={`/w/${workspaceId}/b/${boardId}/archive/t/${task.id}${qs ? `?${qs}` : ''}`} scroll={false} onClick={(e) => { e.preventDefault(); onOpen(task.id); }} style={{ flex: '1 1 240px', minWidth: 0, color: 'var(--ink)', textDecoration: 'none', overflowWrap: 'anywhere' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-xs)', color: 'var(--ink-3)', marginInlineEnd: 8 }}><bdi dir="ltr">#{task.number}</bdi></span>
                  <bdi>{task.title}</bdi>
                </Link>
                <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--ink-3)' }}>
                  <bdi>{lists[task.listId]?.name ?? data.lists.find((l) => l.id === task.listId)?.name ?? t('archive.itsList')}</bdi> · {ago(task.updatedAt)}
                </span>
                {canEdit ? (
                  <Button
                    size="small"
                    onClick={async () => {
                      const out = await boardStore.getState().restoreTask(task.id, task.version);
                      if (out.ok) {
                        toast(t('archive.restored', { title: task.title }));
                        void load();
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
        <section aria-labelledby="arch-lists">
          <h2 id="arch-lists" style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, margin: '0 0 var(--s-2)' }}>
            {t('archive.lists', { count: archivedLists.length })}
          </h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
            {archivedLists.map((l) => (
              <li key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-3)', minHeight: 44, borderBottom: 'var(--hairline)', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 200px' }}><bdi>{l.name}</bdi></span>
                {canEdit ? (
                  <Button
                    size="small"
                    onClick={async () => {
                      const out = await boardStore.getState().restoreList(l.id);
                      if (out.ok) void load();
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
