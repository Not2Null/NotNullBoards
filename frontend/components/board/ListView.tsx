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
import { IconChevronDown, IconChevronRight } from '@/components/ui/icons';
import { DueText, PriorityMark } from './task-bits';
import styles from './ListView.module.css';

type Props = {
  workspaceId: string;
  boardId: string;
  filters: Filters;
  canEdit: boolean;
  selectedId: string | null;
  onOpen: (taskId: string) => void;
  onNewTask: () => void;
};

const COLS: { key: SortKey; label: string; cls: string }[] = [
  { key: 'number', label: '#', cls: 'num' },
  { key: 'title', label: 'Task', cls: 'title' },
  { key: 'list', label: 'List', cls: 'list' },
  { key: 'priority', label: 'Priority', cls: 'pri' },
  { key: 'due', label: 'Due', cls: 'due' },
];

export function ListView({ workspaceId, boardId, filters, canEdit, selectedId, onOpen, onNewTask }: Props) {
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
    const all = Object.values(tasks).map((t) => ({ ...t, listName: lists[t.listId]?.name ?? '', listRank: rank.get(t.listId) ?? 0 }));
    const visible = all.filter((t) => matches(t, filters, today));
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
        <EmptyState title="No tasks yet" action={canEdit ? <Button variant="primary" onClick={onNewTask}>Add the first task</Button> : undefined}>
          {canEdit ? 'Tasks from every list appear here, in one table you can sort and filter.' : 'Tasks from every list appear here once someone adds them.'}
        </EmptyState>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
        <EmptyState title="No tasks match these filters" action={<Button onClick={() => updateUrl({ q: '', person: '', label: '', priority: '', due: 'any' })}>Clear filters</Button>}>
          Try a shorter search, or remove a filter.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <table className={styles.table} aria-label="Tasks on this board">
        <caption className="visually-hidden">
          {rows.length} tasks{filtering ? ', filtered' : ''}. Select a column heading to sort.
        </caption>
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.key} scope="col" className={styles[c.cls]} aria-sort={ariaSort(c.key)}>
                <button type="button" className={styles.sortBtn} onClick={() => sortBy(c.key)}>
                  {c.label}
                  {filters.sort === c.key ? (filters.dir === 'asc' ? <IconChevronDown size={12} /> : <IconChevronDown size={12} style={{ transform: 'rotate(180deg)' }} />) : null}
                </button>
              </th>
            ))}
            <th scope="col" className={styles.people}>
              People
            </th>
            <th scope="col" className={styles.labels}>
              Labels
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const people = members.filter((m) => t.assigneeIds.includes(m.userId));
            const ls = labels.filter((l) => t.labelIds.includes(l.id));
            return (
              <tr key={t.id} data-selected={selectedId === t.id ? 'true' : undefined}>
                <td className={styles.num}>{t.number}</td>
                <td className={styles.title}>
                  <Link href={`/w/${workspaceId}/b/${boardId}/list/t/${t.id}${qs ? `?${qs}` : ''}`} scroll={false} className={styles.link} onClick={(e) => { e.preventDefault(); onOpen(t.id); }}>
                    {t.title}
                  </Link>
                </td>
                <td className={styles.list}>{t.listName}</td>
                <td className={styles.pri}>{t.priority !== 'none' ? <PriorityMark priority={t.priority} withWord /> : <span className={styles.muted}>None</span>}</td>
                <td className={styles.due}>{t.dueOn ? <DueText dueOn={t.dueOn} today={today} /> : <span className={styles.muted}>No date</span>}</td>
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
        <IconChevronRight size={12} aria-hidden="true" /> {rows.length} of {totalTasks} tasks shown. Manual order follows the board.
      </p>
    </div>
  );
}
