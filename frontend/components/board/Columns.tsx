'use client';

import { useCallback, useMemo, useState } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCorners, useSensor, useSensors, type Announcements, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { boardStore, useBoard } from '@/lib/board-store';
import { compareTasks, listsInOrder, tasksInList } from '@/lib/board-core';
import { dropFor, isNoop, type DropTarget } from '@/lib/drop';
import { matches, type Filters } from '@/lib/filters';
import { todayKey } from '@/lib/filters';
import type { Label, Member, Task } from '@/lib/types';
import { EmptyState } from '@/components/ui/States';
import { ListColumn, AddListButton } from './ListColumn';
import { TaskSlip } from './TaskSlip';
import styles from './Columns.module.css';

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
      return filtering ? all.filter((t) => t.id === activeId || matches(t, filters, today)) : all;
    },
    [byList, filtering, filters, today, activeId],
  );

  const dragDisabled = !canEdit || filtering;

  const sensors = useSensors(
    // Not the pointer sensor: it would also take touches, and lose them as soon as the browser starts to scroll.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Hold to pick up; a quick swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const titleOf = (id: string) => tasks[id]?.title ?? 'task';
  const listName = (id: string) => lists[id]?.name ?? 'list';

  const announcements: Announcements = {
    onDragStart({ active }) {
      const id = String(active.id);
      const t = tasks[id];
      return t ? `Picked up task ${t.number}, ${t.title}, in ${listName(t.listId)}. Use arrow keys to move. Space drops, Escape cancels.` : 'Picked up a task.';
    },
    onDragOver({ active, over }) {
      if (!over) return 'No longer over a list.';
      const d = over.data.current as { type?: string; listId?: string } | undefined;
      if (!d?.listId) return undefined;
      const target: DropTarget = d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId };
      const drop = dropFor(boardStore.getState(), String(active.id), target);
      if (!drop) return undefined;
      const { pos, count } = positionIn(d.listId, String(active.id), drop.afterId);
      return `Over ${listName(d.listId)}, position ${pos} of ${count}.`;
    },
    onDragEnd({ active, over }) {
      if (!over) return `Move cancelled. ${titleOf(String(active.id))} stayed where it was.`;
      const d = over.data.current as { type?: string; listId?: string } | undefined;
      if (!d?.listId) return undefined;
      const { pos, count } = positionIn(d.listId, String(active.id), dropFor(boardStore.getState(), String(active.id), d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId })?.afterId ?? null);
      return `Dropped ${titleOf(String(active.id))} in ${listName(d.listId)}, position ${pos} of ${count}.`;
    },
    onDragCancel({ active }) {
      return `Move cancelled. ${titleOf(String(active.id))} stayed where it was.`;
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
        <EmptyState title="This board has no lists" center>
          {canEdit ? 'Add a list such as “To do”, “Doing” and “Done”, then add tasks to it.' : 'Ask a board editor to add a list.'}
        </EmptyState>
        {canEdit ? <div style={{ display: 'flex', justifyContent: 'center' }}><AddListButton /></div> : null}
      </div>
    );
  }

  return (
    <DndContext id="tickln-board" sensors={sensors} collisionDetection={closestCorners} accessibility={{ announcements }} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className={styles.columns} data-testid="columns">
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
      <DragOverlay dropAnimation={null}>
        {activeTask ? (
          <div style={{ width: 'var(--column-w)', maxWidth: '80vw' }}>
            <TaskSlip task={activeTask} labels={labels} members={members} today={today} listId={activeTask.listId} onOpen={() => {}} overlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
