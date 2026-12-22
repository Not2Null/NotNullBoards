'use client';

import { useMemo } from 'react';
import { useBoard } from '@/lib/board-store';
import { compareTasks, listsInOrder } from '@/lib/board-core';
import { matches, readFilters, sortTasks, todayKey } from '@/lib/filters';

export type View = 'board' | 'list' | 'archive';

/** The tasks before and after this one, in the order the view behind the panel shows them. */
export function useNeighbours(taskId: string, view: View, params: URLSearchParams) {
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  return useMemo(() => {
    const none = { previous: null as string | null, next: null as string | null };
    if (view === 'archive') return none;
    const filters = readFilters(params);
    const today = todayKey();
    const rank = new Map(listsInOrder({ lists } as Parameters<typeof listsInOrder>[0]).map((l, i) => [l.id, i]));
    let shown = Object.values(tasks)
      .filter((task) => rank.has(task.listId) && !task.id.startsWith('tmp-') && (task.id === taskId || matches(task, filters, today)))
      .sort((a, b) => rank.get(a.listId)! - rank.get(b.listId)! || compareTasks(a, b));
    if (view === 'list' && filters.sort !== 'manual') {
      shown = sortTasks(shown.map((task) => ({ ...task, listName: lists[task.listId]?.name ?? '' })), filters.sort, filters.dir);
    }
    const at = shown.findIndex((task) => task.id === taskId);
    return at < 0 ? none : { previous: shown[at - 1]?.id ?? null, next: shown[at + 1]?.id ?? null };
  }, [lists, tasks, taskId, view, params]);
}
