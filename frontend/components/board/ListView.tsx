'use client';

import Link from 'next/link';
import { useMemo, type MouseEvent } from 'react';
import { clearFilters, updateUrl, useLiveSearchParams } from '@/lib/url-filters';
import { useBoard } from '@/lib/board-store';
import { todayKey, isFiltering, matches, sortTasks, type Filters, type SortKey } from '@/lib/filters';
import { useWorkspaces } from '@/lib/workspace-store';
import { Avatar, AvatarStack } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { LabelChip } from '@/components/ui/LabelChip';
import { EmptyState } from '@/components/ui/States';
import { IconChevronDown } from '@/components/ui/icons';
import { DueText, PriorityMark } from './task-bits';
import { useIsPhone } from './use-phone';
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
  const phone = useIsPhone();
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const marks = useBoard((s) => s.marks);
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
    const finished = new Set(listOrder.filter((l) => l.finished).map((l) => l.id));
    const all = Object.values(tasks)
      .filter((task) => lists[task.listId])
      .map((task) => ({ ...task, listName: lists[task.listId]!.name, listRank: rank.get(task.listId) ?? 0, finished: finished.has(task.listId) }));
    const visible = all.filter((task) => matches(task, filters, today, finished));
    // Manual order means the board's order: list first, then position inside it.
    const manual = [...visible].sort((a, b) => a.listRank - b.listRank || (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    return filters.sort === 'manual' ? manual : sortTasks(visible, filters.sort, filters.dir);
  }, [lists, tasks, filters, today]);

  const totalTasks = Object.values(tasks).filter((task) => lists[task.listId]).length;

  function sortBy(key: SortKey) {
    if (filters.sort === key) updateUrl({ dir: filters.dir === 'asc' ? 'desc' : 'asc' });
    else updateUrl({ sort: key, dir: 'asc' });
  }

  const ariaSort = (key: SortKey) => (filters.sort === key ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none');

  const link = (task: (typeof rows)[number]) => (
    <Link
      href={`/w/${workspaceId}/b/${boardId}/list/t/${task.id}${qs ? `?${qs}` : ''}`}
      scroll={false}
      className={styles.link}
      onClick={(e: MouseEvent) => {
        // A click that asks for a new tab stays the browser's.
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpen(task.id);
      }}
      dir="auto"
    >
      {task.title}
    </Link>
  );
  const peopleOf = (ids: string[]) => members.filter((m) => ids.includes(m.userId));
  const labelsOf = (ids: string[]) => labels.filter((l) => ids.includes(l.id));

  if (totalTasks === 0) {
    return (
      <div className={styles.wrap}>
        <EmptyState title={t('table.emptyTitle')} action={canEdit ? <Button variant="primary" onClick={onNewTask}>{t('table.addFirst')}</Button> : undefined}>
          {t(canEdit ? 'table.emptyBody' : 'table.emptyViewer')}
        </EmptyState>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className={styles.wrap}>
        <EmptyState title={t('table.noMatchTitle')} action={<Button onClick={clearFilters}>{t('table.clearFilters')}</Button>}>
          {t('table.noMatchBody')}
        </EmptyState>
      </div>
    );
  }

  const caption = t(filtering ? 'table.captionFiltered' : 'table.caption', { count: rows.length });
  const foot = <p className={styles.foot}>{t('table.shown', { shown: number(rows.length), count: totalTasks })}</p>;

  if (phone) {
    return (
      <div className={styles.wrap}>
        <div className={styles.sort}>
          <label htmlFor="list-sort">{t('table.sortBy')}</label>
          <select id="list-sort" className={styles.select} value={filters.sort} onChange={(e) => updateUrl({ sort: e.target.value as SortKey, dir: 'asc' })}>
            <option value="manual">{t('table.manual')}</option>
            {COLS.map((c) => (
              <option key={c.key} value={c.key}>
                {t(c.label)}
              </option>
            ))}
          </select>
          {filters.sort !== 'manual' ? (
            <button type="button" className={styles.reverse} aria-pressed={filters.dir === 'desc'} aria-label={t('table.reverse')} onClick={() => sortBy(filters.sort)}>
              <IconChevronDown style={filters.dir === 'desc' ? { transform: 'rotate(180deg)' } : undefined} />
            </button>
          ) : null}
        </div>
        <ul className={styles.rows} aria-label={t('table.label')}>
          {rows.map((task) => (
            <li key={task.id} data-selected={selectedId === task.id ? 'true' : undefined} data-changed={marks[task.id] ? 'true' : undefined}>
              {link(task)}
              <div className={styles.facts}>
                <span className={styles.number}>
                  <bdi dir="ltr">#{task.number}</bdi>
                </span>
                <bdi className={styles.inList}>{task.listName}</bdi>
                {task.priority !== 'none' ? <PriorityMark priority={task.priority} withWord /> : null}
                <DueText dueOn={task.dueOn} today={today} finished={task.finished} />
                {labelsOf(task.labelIds).map((l) => (
                  <LabelChip key={l.id} name={l.name} colour={l.color} />
                ))}
                {task.assigneeIds.length ? (
                  <span className={styles.faces}>
                    <AvatarStack people={peopleOf(task.assigneeIds)} max={3} />
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {foot}
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <table className={styles.table} aria-label={t('table.label')}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {COLS.map((c) => (
              <th key={c.key} scope="col" className={styles[c.cls]} aria-sort={ariaSort(c.key)}>
                <button type="button" className={styles.sortBtn} onClick={() => sortBy(c.key)}>
                  {t(c.label)}
                  {filters.sort === c.key ? <IconChevronDown size={12} style={filters.dir === 'desc' ? { transform: 'rotate(180deg)' } : undefined} /> : null}
                </button>
              </th>
            ))}
            <th scope="col">{t('table.people')}</th>
            <th scope="col">{t('table.labels')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => (
            <tr key={task.id} data-selected={selectedId === task.id ? 'true' : undefined} data-changed={marks[task.id] ? 'true' : undefined}>
              <td className={styles.num}>
                <bdi dir="ltr">{task.number}</bdi>
              </td>
              <td className={styles.title}>{link(task)}</td>
              <td className={styles.list}>
                <bdi>{task.listName}</bdi>
              </td>
              <td className={styles.pri}>{task.priority !== 'none' ? <PriorityMark priority={task.priority} withWord /> : <span className="visually-hidden">{t('table.none')}</span>}</td>
              <td className={styles.due}>{task.dueOn ? <DueText dueOn={task.dueOn} today={today} finished={task.finished} /> : <span className="visually-hidden">{t('table.noDate')}</span>}</td>
              <td>
                <span className={styles.group}>
                  {peopleOf(task.assigneeIds).map((p) => (
                    <Avatar key={p.userId} name={p.name} color={p.color} />
                  ))}
                </span>
              </td>
              <td>
                <span className={styles.group}>
                  {labelsOf(task.labelIds).map((l) => (
                    <LabelChip key={l.id} name={l.name} colour={l.color} />
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {foot}
    </div>
  );
}
