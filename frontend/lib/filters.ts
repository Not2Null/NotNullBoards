// Search, filters and sort. Kept in the URL so a link to a filtered view works and Back behaves.
import type { Priority, Task } from './types';

export type Due = 'any' | 'overdue' | 'today' | 'week' | 'none';
export type SortKey = 'manual' | 'number' | 'title' | 'due' | 'priority' | 'list';

export type Filters = {
  q: string;
  person: string;
  label: string;
  priority: Priority | '';
  due: Due;
  sort: SortKey;
  dir: 'asc' | 'desc';
};

const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];
const DUES: Due[] = ['any', 'overdue', 'today', 'week', 'none'];
const SORTS: SortKey[] = ['manual', 'number', 'title', 'due', 'priority', 'list'];

export function readFilters(sp: URLSearchParams): Filters {
  const pick = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T =>
    v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  return {
    q: sp.get('q') ?? '',
    person: sp.get('person') ?? '',
    label: sp.get('label') ?? '',
    priority: pick<Priority | ''>(sp.get('priority'), ['', ...PRIORITIES], ''),
    due: pick(sp.get('due'), DUES, 'any'),
    sort: pick(sp.get('sort'), SORTS, 'manual'),
    dir: sp.get('dir') === 'desc' ? 'desc' : 'asc',
  };
}

/** Write filters back to the URL: defaults are removed so clean links stay clean. */
export function writeFilters(base: URLSearchParams, patch: Partial<Filters>): URLSearchParams {
  const out = new URLSearchParams(base);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const isDefault = v === '' || v === 'any' || v === 'manual' || (k === 'dir' && v === 'asc');
    if (isDefault) out.delete(k);
    else out.set(k, String(v));
  }
  return out;
}

export function isFiltering(f: Filters): boolean {
  return f.q.trim() !== '' || f.person !== '' || f.label !== '' || f.priority !== '' || f.due !== 'any';
}

export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** `finished`: the lists for finished work, whose tasks are never overdue. */
export function matches(t: Task, f: Filters, today: string, finished?: ReadonlySet<string>): boolean {
  if (f.q.trim()) {
    const needle = f.q.trim().toLowerCase();
    const hay = `${t.title}\n${t.description}\n#${t.number}`.toLowerCase();
    if (!hay.includes(needle)) return false;
  }
  if (f.person && !t.assigneeIds.includes(f.person)) return false;
  if (f.label && !t.labelIds.includes(f.label)) return false;
  if (f.priority && t.priority !== f.priority) return false;
  switch (f.due) {
    case 'any':
      break;
    case 'none':
      if (t.dueOn) return false;
      break;
    case 'overdue':
      if (!t.dueOn || t.dueOn >= today || finished?.has(t.listId)) return false;
      break;
    case 'today':
      if (t.dueOn !== today) return false;
      break;
    case 'week':
      if (!t.dueOn || t.dueOn < today || t.dueOn > addDays(today, 6)) return false;
      break;
  }
  return true;
}

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

/** Sort for the list view. Ties break on task number so the order is stable. Missing dates go last. */
export function sortTasks<T extends Task & { listName?: string }>(tasks: T[], sort: SortKey, dir: 'asc' | 'desc'): T[] {
  if (sort === 'manual') return tasks;
  const sign = dir === 'desc' ? -1 : 1;
  const cmp = (a: T, b: T): number => {
    switch (sort) {
      case 'number':
        return a.number - b.number;
      case 'title':
        return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
      case 'due': {
        if (a.dueOn === b.dueOn) return 0;
        if (!a.dueOn) return 1;
        if (!b.dueOn) return -1;
        return a.dueOn < b.dueOn ? -1 : 1;
      }
      case 'priority':
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      case 'list': {
        const x = a.listName ?? '';
        const y = b.listName ?? '';
        return x < y ? -1 : x > y ? 1 : 0;
      }
    }
  };
  return [...tasks].sort((a, b) => {
    // Missing dates stay last whichever way the list is sorted.
    if (sort === 'due' && (!a.dueOn || !b.dueOn) && a.dueOn !== b.dueOn) return a.dueOn ? -1 : 1;
    return sign * cmp(a, b) || a.number - b.number;
  });
}
