import { TaskSlip } from '@/components/board/TaskSlip';
import { DndContext } from '@dnd-kit/core';
import type { Label, List, Member, Task } from '@/lib/types';
import styles from '@/components/board/Columns.module.css';

// Fictional people, fictional work. Rendered by the same slip and column styles as the real board, read only.
const members: Member[] = [
  { userId: 'a', name: 'Sample: Alex Reid', color: '#b0401a', role: 'owner' },
  { userId: 'b', name: 'Sample: Priya Nair', color: '#1f4e86', role: 'admin' },
  { userId: 'c', name: 'Sample: Tomas Berg', color: '#2d5f1b', role: 'member' },
];
const labels: Label[] = [
  { id: 'red', name: 'Bug', color: 'red' },
  { id: 'blue', name: 'Design', color: 'blue' },
  { id: 'green', name: 'Customer', color: 'green' },
  { id: 'violet', name: 'Ops', color: 'violet' },
];
const lists: List[] = [
  { id: 'l1', boardId: 'sample', name: 'Backlog', position: 'a0', archived: false },
  { id: 'l2', boardId: 'sample', name: 'Doing', position: 'a1', archived: false },
  { id: 'l3', boardId: 'sample', name: 'Review', position: 'a2', archived: false },
];
const base = { boardId: 'sample', description: '', dueOn: null, checklist: [], createdBy: 'a', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', archived: false, version: 1 };
const tasks: Task[] = [
  { ...base, id: 's1', number: 12, listId: 'l1', position: 'a0', title: 'Customer export fails on large accounts', priority: 'urgent', dueOn: '2026-12-24', assigneeIds: ['a'], labelIds: ['red', 'green'], commentCount: 3 },
  { ...base, id: 's2', number: 13, listId: 'l1', position: 'a1', title: 'Check colour contrast on the invoice page', priority: 'medium', assigneeIds: [], labelIds: ['blue'], commentCount: 0 },
  { ...base, id: 's3', number: 14, listId: 'l2', position: 'a0', title: 'Build invitation links', priority: 'high', dueOn: '2026-12-28', assigneeIds: ['a', 'b'], labelIds: ['violet'], commentCount: 1, checklist: [{ id: 'k1', text: 'Token', done: true }, { id: 'k2', text: 'Expiry', done: false }] },
  { ...base, id: 's4', number: 15, listId: 'l2', position: 'a1', title: 'Fix duplicate reminders', priority: 'low', assigneeIds: ['c'], labelIds: ['red'], commentCount: 0 },
  { ...base, id: 's5', number: 16, listId: 'l3', position: 'a0', title: 'Review the new empty states', priority: 'medium', dueOn: '2026-12-22', assigneeIds: ['b'], labelIds: ['blue'], commentCount: 2 },
];

export function SampleBoard({ today }: { today: string }) {
  return (
    <DndContext>
      <div inert aria-hidden="true" style={{ display: 'grid' }}>
        <div className={styles.columns} style={{ overflow: 'hidden' }}>
          {lists.map((l) => (
            <section key={l.id} className={styles.column} style={{ flex: '0 0 220px', width: 220 }}>
              <header className={styles.head}>
                <h3 className={styles.name}>{l.name}</h3>
                <span className={styles.count}>{tasks.filter((t) => t.listId === l.id).length}</span>
              </header>
              <div className={styles.body}>
                {tasks
                  .filter((t) => t.listId === l.id)
                  .map((t) => (
                    <TaskSlip key={t.id} task={t} labels={labels} members={members} today={today} listId={l.id} onOpen={() => {}} dragDisabled />
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </DndContext>
  );
}
