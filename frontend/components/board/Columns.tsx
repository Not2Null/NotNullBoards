'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { boardStore, useBoard } from '@/lib/board-store';
import { compareTasks, listsInOrder, tasksInList } from '@/lib/board-core';
import { dropFor, isNoop, type DropTarget } from '@/lib/drop';
import { matches, type Filters } from '@/lib/filters';
import { todayKey } from '@/lib/filters';
import type { Label, Member, Task } from '@/lib/types';
import { EmptyState } from '@/components/ui/States';
import { ListColumn, AddListButton } from './ListColumn';
import { TaskSlip } from './TaskSlip';
import { boardCollisions, boardKeyboardCoordinates, useEdgeScroll } from './sideways';
import styles from './Columns.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  filters: Filters;
  filtering: boolean;
  canEdit: boolean;
  members: Member[];
  labels: Label[];
  selectedId: string | null;
  onOpen: (taskId: string) => void;
  announce: (msg: string) => void;
};

function positionIn(listId: string, movingId: string, afterId: string | null): { pos: number; count: number } {
  const siblings = tasksInList(boardStore.getState(), listId).filter((t) => t.id !== movingId);
  const idx = afterId ? siblings.findIndex((t) => t.id === afterId) : -1;
  return { pos: idx + 2, count: siblings.length + 1 };
}

export function Columns({ filters, filtering, canEdit, members, labels, selectedId, onOpen, announce }: Props) {
  const { t, dir } = useT();
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const [activeId, setActiveId] = useState<string | null>(null);
  const today = todayKey();

  const ordered = useMemo(() => listsInOrder({ ...boardStore.getState(), lists }), [lists]);

  const byList = useMemo(() => {
    const m: Record<string, Task[]> = {};
    for (const t of Object.values(tasks)) (m[t.listId] ||= []).push(t);
    for (const k of Object.keys(m)) m[k]!.sort(compareTasks);
    return m;
  }, [tasks]);

  const shown = useCallback(
    (listId: string) => {
      const all = byList[listId] ?? [];
      return filtering ? all.filter((task) => task.id === activeId || matches(task, filters, today)) : all;
    },
    [byList, filtering, filters, today, activeId],
  );

  const dragDisabled = !canEdit || filtering;
  const row = useRef<HTMLDivElement>(null);
  useEdgeScroll(row, dir === 'rtl' && activeId !== null);

  const sensors = useSensors(
    // Not the pointer sensor: it would also take touches, and lose them as soon as the browser starts to scroll.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Hold to pick up; a quick swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );

  // Read out by screen readers. Names in the other writing direction are isolated like everywhere else.
  const titleOf = (id: string) => tasks[id]?.title ?? t('dnd.someTask');
  const listName = (id: string) => lists[id]?.name ?? t('dnd.someList');

  const announcements: Announcements = {
    onDragStart({ active }) {
      const id = String(active.id);
      const task = tasks[id];
      return task ? t('dnd.pickedUp', { number: task.number, title: task.title, list: listName(task.listId) }) : t('dnd.pickedUpUnknown');
    },
    onDragOver({ active, over }) {
      if (!over) return t('dnd.notOver');
      const d = over.data.current as { type?: string; listId?: string } | undefined;
      if (!d?.listId) return undefined;
      const target: DropTarget = d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId };
      const drop = dropFor(boardStore.getState(), String(active.id), target);
      if (!drop) return undefined;
      const { pos, count } = positionIn(d.listId, String(active.id), drop.afterId);
      return t('dnd.over', { list: listName(d.listId), position: pos, total: count });
    },
    onDragEnd({ active, over }) {
      if (!over) return t('dnd.cancelled', { title: titleOf(String(active.id)) });
      const d = over.data.current as { type?: string; listId?: string } | undefined;
      if (!d?.listId) return undefined;
      const { pos, count } = positionIn(d.listId, String(active.id), dropFor(boardStore.getState(), String(active.id), d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId })?.afterId ?? null);
      return t('dnd.dropped', { title: titleOf(String(active.id)), list: listName(d.listId), position: pos, total: count });
    },
    onDragCancel({ active }) {
      return t('dnd.cancelled', { title: titleOf(String(active.id)) });
    },
  };

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const d = over.data.current as { type?: string; listId?: string } | undefined;
    if (!d?.listId) return;
    const id = String(active.id);
    const state = boardStore.getState();
    const target: DropTarget = d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId };
    const drop = dropFor(state, id, target);
    if (!drop || isNoop(state, id, drop)) return;
    void state.moveTask(id, drop.listId, drop.afterId);
  }

  const activeTask = activeId ? tasks[activeId] : undefined;

  if (ordered.length === 0) {
    return (
      <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
        <EmptyState title={t('columns.emptyTitle')} center>
          {t(canEdit ? 'columns.emptyBody' : 'columns.emptyViewer')}
        </EmptyState>
        {canEdit ? <div style={{ display: 'flex', justifyContent: 'center' }}><AddListButton /></div> : null}
      </div>
    );
  }

  return (
    <DndContext id="tickln-board" sensors={sensors} collisionDetection={boardCollisions} autoScroll={dir === 'rtl' ? { canScroll: (element) => element !== row.current } : true} accessibility={{ announcements, screenReaderInstructions: { draggable: t('dnd.instructions') } }} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div ref={row} className={styles.columns} data-testid="columns">
        {ordered.map((l) => (
          <ListColumn
            key={l.id}
            list={l}
            tasks={shown(l.id)}
            labels={labels}
            members={members}
            today={today}
            canEdit={canEdit}
            dragDisabled={dragDisabled}
            selectedId={selectedId}
            onOpen={onOpen}
            announce={announce}
          />
        ))}
        {canEdit ? <AddListButton /> : null}
      </div>
      {/* As wide as the slip that was picked up: a wider one would stick out to the left in Arabic and measure wrong. */}
      <DragOverlay dropAnimation={null}>
        {activeTask ? (
          <div>
            <TaskSlip task={activeTask} labels={labels} members={members} today={today} listId={activeTask.listId} onOpen={() => {}} overlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
