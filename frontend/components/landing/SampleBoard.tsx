'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DndContext } from '@dnd-kit/core';
import { useT } from '@/components/i18n/LocaleProvider';
import type { Key } from '@/lib/i18n/messages';
import { TaskSlip } from '@/components/board/TaskSlip';
import type { Label, List, Member, Task } from '@/lib/types';
import board from '@/components/board/Columns.module.css';
import styles from './landing.module.css';

// Made-up people and work, the same story as the demo. Drawn with the real board's own slips and columns, read only.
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
const lists: List[] = ['todo', 'progress', 'review', 'done'].map((id, i) => ({ id, boardId: 'sample', name: `sample.${id}`, position: `a${i}`, archived: false, finished: id === 'done' }));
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

/** What happens on the sample board, once: two colleagues each move a task on. */
const MOVES = [
  { number: 9, to: 'done', who: 'priya' },
  { number: 5, to: 'review', who: 'jonah' },
] as const;
const PAUSE = [1600, 3200];
const MARK = 900;

export function SampleBoard({ today }: { today: string }) {
  const { t, rich } = useT();
  // The names and titles above are catalogue keys: the made-up story is told in the reader's language.
  const said = (key: string) => t(key as Extract<Key, `sample.${string}`>);
  const [moved, setMoved] = useState(0);
  const [marked, setMarked] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<string, DOMRect>());

  // Nothing moves for somebody who asked for less movement: they see the board as it stands.
  useEffect(() => {
    if (moved >= MOVES.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setTimeout(() => {
      root.current?.querySelectorAll<HTMLElement>('[data-sample]').forEach((el) => places.current.set(el.dataset.sample!, el.getBoundingClientRect()));
      setMoved((n) => n + 1);
      setMarked(true);
    }, PAUSE[moved]);
    return () => clearTimeout(timer);
  }, [moved]);

  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(false), MARK);
    return () => clearTimeout(timer);
  }, [marked, moved]);

  // Each slip that changed place slides there from where it was.
  useLayoutEffect(() => {
    root.current?.querySelectorAll<HTMLElement>('[data-sample]').forEach((el) => {
      const before = places.current.get(el.dataset.sample!);
      if (!before) return;
      const now = el.getBoundingClientRect();
      const [x, y] = [before.left - now.left, before.top - now.top];
      if (x || y) el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
    places.current.clear();
  }, [moved]);

  const people = members.map((m) => ({ ...m, name: said(m.name) }));
  const tags = labels.map((l) => ({ ...l, name: said(l.name) }));
  const done = MOVES.slice(0, moved);
  const tasks = samples.map(({ due, ...s }, i) => {
    const move = done.find((m) => m.number === s.number);
    const task: Task = { ...base, ...s, listId: move?.to ?? s.listId, title: said(s.title), id: `s${s.number}`, position: `a${i}`, dueOn: due === undefined ? null : dueIn(today, due) };
    return { task, order: move ? -1 : i };
  });
  const last = done.at(-1);
  const lastTask = last ? tasks.find((x) => x.task.number === last.number)?.task : null;

  return (
    <>
      <p className={styles.story}>
        {last && lastTask
          ? rich('landing.moved', {
              name: <bdi className={styles.who}>{said(`sample.${last.who}`)}</bdi>,
              title: <bdi>{lastTask.title}</bdi>,
              list: <bdi>{said(`sample.${last.to}`)}</bdi>,
            })
          : t('landing.sampleCaption')}
      </p>
      <div className={styles.frame} tabIndex={0} role="group" aria-label={t('landing.sampleLabel')}>
        <DndContext accessibility={{ screenReaderInstructions: { draggable: t('dnd.instructions') } }}>
          <div ref={root} inert aria-hidden="true" className={styles.spread}>
            <div className={`${board.columns} ${styles.columns}`}>
              {lists.map((l) => {
                const here = tasks.filter((x) => x.task.listId === l.id).sort((a, b) => a.order - b.order);
                return (
                  <section key={l.id} className={`${board.column} ${styles.column}`}>
                    <header className={board.head}>
                      <h3 className={board.name}>{said(l.name)}</h3>
                      <span className={board.count}>{here.length}</span>
                    </header>
                    <div className={board.body}>
                      {here.map(({ task }) => (
                        <div key={task.id} data-sample={task.id}>
                          <TaskSlip task={task} labels={tags} members={people} today={today} listId={l.id} finished={l.finished} changed={marked && last?.number === task.number} onOpen={() => {}} dragDisabled />
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </DndContext>
      </div>
    </>
  );
}
