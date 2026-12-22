import { TaskSlip } from '@/components/board/TaskSlip';
import { DndContext } from '@dnd-kit/core';
import type { Label, List, Member, Task } from '@/lib/types';
import styles from '@/components/board/Columns.module.css';

// Made-up people and work, the same story as the demo. Drawn with the real board's styles, read only.
const members: Member[] = [
  { userId: 'maya', name: 'Maya Lindqvist', color: '#2563eb', role: 'owner' },
  { userId: 'tomas', name: 'Tomas Okafor', color: '#0f766e', role: 'admin' },
  { userId: 'priya', name: 'Priya Castellan', color: '#b45309', role: 'member' },
  { userId: 'jonah', name: 'Jonah Whitlow', color: '#7c3aed', role: 'member' },
];
const labels: Label[] = [
  { id: 'design', name: 'design', color: 'violet' },
  { id: 'copy', name: 'copy', color: 'teal' },
  { id: 'hardware', name: 'hardware', color: 'orange' },
  { id: 'blocker', name: 'blocker', color: 'red' },
];
const lists: List[] = ['To do', 'In progress', 'Review', 'Done'].map((name, i) => ({ id: name, boardId: 'sample', name, position: `a${i}`, archived: false }));
const checks = (done: number, total: number) => Array.from({ length: total }, (_, i) => ({ id: `c${i}`, text: '', done: i < done }));
/** Due dates count from today, so the picture never looks out of date. */
function dueIn(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const base = { boardId: 'sample', description: '', checklist: [], assigneeIds: [], labelIds: [], commentCount: 0, priority: 'none' as const, createdBy: 'maya', createdAt: '', updatedAt: '', archived: false, version: 1 };
type Sample = Partial<Task> & { listId: string; number: number; title: string; due?: number };
const samples: Sample[] = [
  { listId: 'To do', number: 7, title: 'Write the launch email to the waiting list', priority: 'high', due: 4, assigneeIds: ['priya'], labelIds: ['copy'], checklist: checks(1, 4) },
  { listId: 'To do', number: 12, title: 'Plan launch day hour by hour', priority: 'medium', due: 7, assigneeIds: ['maya'] },
  { listId: 'In progress', number: 10, title: 'Fix the flicker at the lowest brightness', priority: 'urgent', due: 0, assigneeIds: ['tomas'], labelIds: ['hardware', 'blocker'], checklist: checks(2, 4), commentCount: 3 },
  { listId: 'In progress', number: 5, title: 'Product photos in a real bedroom', priority: 'high', due: 3, assigneeIds: ['priya', 'jonah'], labelIds: ['design'], checklist: checks(2, 4), commentCount: 1 },
  { listId: 'Review', number: 9, title: 'Care and cleaning guide', due: 1, assigneeIds: ['priya', 'tomas'], labelIds: ['copy'], commentCount: 1 },
  { listId: 'Done', number: 1, title: 'Choose the name', assigneeIds: ['maya', 'priya'], labelIds: ['copy'] },
  { listId: 'Done', number: 2, title: 'Safety test for the charger', assigneeIds: ['tomas'], labelIds: ['hardware'], checklist: checks(3, 3) },
];

export function SampleBoard({ today }: { today: string }) {
  const tasks: Task[] = samples.map(({ due, ...t }, i) => ({ ...base, ...t, id: `s${t.number}`, position: `a${i}`, dueOn: due === undefined ? null : dueIn(today, due) }));
  return (
    <DndContext>
      <div inert aria-hidden="true" style={{ display: 'grid' }}>
        <div className={styles.columns} style={{ overflow: 'hidden' }}>
          {lists.map((l) => (
            <section key={l.id} className={styles.column} style={{ flex: '1 0 230px', width: 'auto' }}>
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
