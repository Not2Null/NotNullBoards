'use client';

import { useT } from '@/components/i18n/LocaleProvider';
import type { Key } from '@/lib/i18n/messages';
import { TaskSlip } from '@/components/board/TaskSlip';
import { DndContext } from '@dnd-kit/core';
import type { Label, List, Member, Task } from '@/lib/types';
import styles from '@/components/board/Columns.module.css';

// Made-up people and work, the same story as the demo. Drawn with the real board's styles, read only.
const members: Member[] = [
  { userId: 'maya', name: 'sample.maya', color: '#2563eb', role: 'owner' },
  { userId: 'tomas', name: 'sample.tomas', color: '#0f766e', role: 'admin' },
  { userId: 'priya', name: 'sample.priya', color: '#b45309', role: 'member' },
  { userId: 'jonah', name: 'sample.jonah', color: '#7c3aed', role: 'member' },
];
const labels: Label[] = [
  { id: 'design', name: 'sample.design', color: 'violet' },
  { id: 'copy', name: 'sample.copy', color: 'teal' },
  { id: 'hardware', name: 'sample.hardware', color: 'orange' },
  { id: 'blocker', name: 'sample.blocker', color: 'red' },
];
const lists: List[] = ['todo', 'progress', 'review', 'done'].map((id, i) => ({ id, boardId: 'sample', name: `sample.${id}`, position: `a${i}`, archived: false }));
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
  { listId: 'todo', number: 7, title: 'sample.email', priority: 'high', due: 4, assigneeIds: ['priya'], labelIds: ['copy'], checklist: checks(1, 4) },
  { listId: 'todo', number: 12, title: 'sample.plan', priority: 'medium', due: 7, assigneeIds: ['maya'] },
  { listId: 'progress', number: 10, title: 'sample.flicker', priority: 'urgent', due: 0, assigneeIds: ['tomas'], labelIds: ['hardware', 'blocker'], checklist: checks(2, 4), commentCount: 3 },
  { listId: 'progress', number: 5, title: 'sample.photos', priority: 'high', due: 3, assigneeIds: ['priya', 'jonah'], labelIds: ['design'], checklist: checks(2, 4), commentCount: 1 },
  { listId: 'review', number: 9, title: 'sample.guide', due: 1, assigneeIds: ['priya', 'tomas'], labelIds: ['copy'], commentCount: 1 },
  { listId: 'done', number: 1, title: 'sample.name', assigneeIds: ['maya', 'priya'], labelIds: ['copy'] },
  { listId: 'done', number: 2, title: 'sample.safety', assigneeIds: ['tomas'], labelIds: ['hardware'], checklist: checks(3, 3) },
];

export function SampleBoard({ today }: { today: string }) {
  const { t } = useT();
  // The names and titles above are catalogue keys: the made-up story is told in the reader's language.
  const said = (key: string) => t(key as Extract<Key, `sample.${string}`>);
  const people = members.map((m) => ({ ...m, name: said(m.name) }));
  const tags = labels.map((l) => ({ ...l, name: said(l.name) }));
  const tasks: Task[] = samples.map(({ due, ...s }, i) => ({ ...base, ...s, title: said(s.title), id: `s${s.number}`, position: `a${i}`, dueOn: due === undefined ? null : dueIn(today, due) }));
  return (
    <DndContext accessibility={{ screenReaderInstructions: { draggable: t('dnd.instructions') } }}>
      <div inert aria-hidden="true" style={{ display: 'grid' }}>
        <div className={styles.columns} style={{ overflow: 'hidden' }}>
          {lists.map((l) => (
            <section key={l.id} className={styles.column} style={{ flex: '1 0 230px', width: 'auto' }}>
              <header className={styles.head}>
                <h3 className={styles.name}>{said(l.name)}</h3>
                <span className={styles.count}>{tasks.filter((task) => task.listId === l.id).length}</span>
              </header>
              <div className={styles.body}>
                {tasks
                  .filter((task) => task.listId === l.id)
                  .map((task) => (
                    <TaskSlip key={task.id} task={task} labels={tags} members={people} today={today} listId={l.id} onOpen={() => {}} dragDisabled />
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </DndContext>
  );
}
