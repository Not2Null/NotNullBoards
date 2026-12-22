'use client';

import Link from 'next/link';
import { useLiveSearchParams } from '@/lib/url-filters';
import { useMemo } from 'react';
import { useBoard } from '@/lib/board-store';
import { todayKey, isFiltering, matches, sortTasks, type Filters, type SortKey } from '@/lib/filters';
import { updateUrl } from '@/lib/url-filters';
import { useWorkspaces } from '@/lib/workspace-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { LabelChip } from '@/components/ui/LabelChip';
import { EmptyState } from '@/components/ui/States';
import { IconChevronDown } from '@/components/ui/icons';
import { DueText, PriorityMark } from './task-bits';
import styles from './ListView.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  workspaceId: string;
  boardId: string;
  filters: Filters;
  canEdit: boolean;
  selectedId: string | null;
  onOpen: (taskId: string) => void;
  onNewTask: () => void;
};

const COLS = [
  { key: 'number', label: 'table.number', cls: 'num' },
  { key: 'title', label: 'table.task', cls: 'title' },
  { key: 'list', label: 'table.list', cls: 'list' },
  { key: 'priority', label: 'table.priority', cls: 'pri' },
  { key: 'due', label: 'table.due', cls: 'due' },
] as const satisfies readonly { key: SortKey; label: string; cls: string }[];

export function ListView({ workspaceId, boardId, filters, canEdit, selectedId, onOpen, onNewTask }: Props) {
  const { t, number } = useT();
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const ws = useWorkspaces((s) => s.byId[workspaceId]?.data);
  const members = ws?.members ?? [];
  const labels = ws?.labels ?? [];
  const sp = useLiveSearchParams();
  const qs = sp.toString();
  const today = todayKey();
  const filtering = isFiltering(filters);

  const rows = useMemo(() => {
    const listOrder = Object.values(lists).sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    const rank = new Map(listOrder.map((l, i) => [l.id, i]));
    const all = Object.values(tasks).map((task) => ({ ...task, listName: lists[task.listId]?.name ?? '', listRank: rank.get(task.listId) ?? 0 }));
    const visible = all.filter((task) => matches(task, filters, today));
    // Manual order means the board's order: list first, then position inside it.
    const manual = [...visible].sort((a, b) => a.listRank - b.listRank || (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    return filters.sort === 'manual' ? manual : sortTasks(visible, filters.sort, filters.dir);
  }, [lists, tasks, filters, today]);

  const totalTasks = Object.keys(tasks).length;

  function sortBy(key: SortKey) {
    if (filters.sort === key) updateUrl({ dir: filters.dir === 'asc' ? 'desc' : 'asc' });
    else updateUrl({ sort: key, dir: 'asc' });
  }

  const ariaSort = (key: SortKey) => (filters.sort === key ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none');

  if (totalTasks === 0) {
    return (
      <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
        <EmptyState title={t('table.emptyTitle')} action={canEdit ? <Button variant="primary" onClick={onNewTask}>{t('table.addFirst')}</Button> : undefined}>
          {t(canEdit ? 'table.emptyBody' : 'table.emptyViewer')}
        </EmptyState>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
        <EmptyState title={t('table.noMatchTitle')} action={<Button onClick={() => updateUrl({ q: '', person: '', label: '', priority: '', due: 'any' })}>{t('table.clearFilters')}</Button>}>
          {t('table.noMatchBody')}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <table className={styles.table} aria-label={t('table.label')}>
        <caption className="visually-hidden">
          {t(filtering ? 'table.captionFiltered' : 'table.caption', { count: rows.length })}
        </caption>
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.key} scope="col" className={styles[c.cls]} aria-sort={ariaSort(c.key)}>
                <button type="button" className={styles.sortBtn} onClick={() => sortBy(c.key)}>
                  {t(c.label)}
                  {filters.sort === c.key ? (filters.dir === 'asc' ? <IconChevronDown size={12} /> : <IconChevronDown size={12} style={{ transform: 'rotate(180deg)' }} />) : null}
                </button>
              </th>
            ))}
            <th scope="col" className={styles.people}>
              {t('table.people')}
            </th>
            <th scope="col" className={styles.labels}>
              {t('table.labels')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => {
            const people = members.filter((m) => task.assigneeIds.includes(m.userId));
            const ls = labels.filter((l) => task.labelIds.includes(l.id));
            return (
              <tr key={task.id} data-selected={selectedId === task.id ? 'true' : undefined}>
                <td className={styles.num}>{task.number}</td>
                <td className={styles.title}>
                  <Link href={`/w/${workspaceId}/b/${boardId}/list/t/${task.id}${qs ? `?${qs}` : ''}`} scroll={false} className={styles.link} onClick={(e) => { e.preventDefault(); onOpen(task.id); }} dir="auto">
                    {task.title}
                  </Link>
                </td>
                <td className={styles.list}><bdi>{task.listName}</bdi></td>
                <td className={styles.pri}>{task.priority !== 'none' ? <PriorityMark priority={task.priority} withWord /> : <span className={styles.muted}>{t('table.none')}</span>}</td>
                <td className={styles.due}>{task.dueOn ? <DueText dueOn={task.dueOn} today={today} /> : <span className={styles.muted}>{t('table.noDate')}</span>}</td>
                <td className={styles.people}>
                  <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                    {people.map((p) => (
                      <Avatar key={p.userId} name={p.name} color={p.color} />
                    ))}
                  </span>
                </td>
                <td className={styles.labels}>
                  <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                    {ls.map((l) => (
                      <LabelChip key={l.id} name={l.name} colour={l.color} />
                    ))}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={styles.foot}>
        {t('table.shown', { shown: number(rows.length), count: totalTasks })}
      </p>
    </div>
  );
}
