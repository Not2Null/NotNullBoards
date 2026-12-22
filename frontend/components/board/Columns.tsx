'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type DragOverEvent, type DragStartEvent } from '@dnd-kit/core';
import { boardStore, useBoard } from '@/lib/board-store';
import { compareTasks, listsInOrder, tasksInList } from '@/lib/board-core';
import { dropFor, isNoop, type DropTarget } from '@/lib/drop';
import { matches, todayKey, type Filters } from '@/lib/filters';
import type { Label, Member, Task } from '@/lib/types';
import { EmptyState } from '@/components/ui/States';
import { Connections, holdOver, holdTask, letGo } from './dragging';
import { ListColumn, AddListButton } from './ListColumn';
import { TaskSlip } from './TaskSlip';
import { boardCollisions, boardKeyboardCoordinates, useEdgeScroll } from './sideways';
import { useIsPhone } from './use-phone';
import styles from './Columns.module.css';
import boardStyles from './board.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = {
  filters: Filters;
  filtering: boolean;
  canEdit: boolean;
  /** False for viewers and while offline: nothing can be moved. */
  canMove: boolean;
  members: Member[];
  labels: Label[];
  selectedId: string | null;
  onOpen: (taskId: string) => void;
  onMove: (taskId: string) => void;
  announce: (msg: string) => void;
  /** On a phone: the list to show first, and word of which one is in view. */
  startList: string | null;
  onListInView: (listId: string) => void;
};

const NONE: Task[] = [];

function positionIn(listId: string, movingId: string, afterId: string | null): { pos: number; count: number } {
  const siblings = tasksInList(boardStore.getState(), listId).filter((t) => t.id !== movingId);
  const idx = afterId ? siblings.findIndex((t) => t.id === afterId) : -1;
  return { pos: idx + 2, count: siblings.length + 1 };
}

const targetOf = (over: NonNullable<DragEndEvent['over']>): DropTarget | null => {
  const d = over.data.current as { type?: string; listId?: string } | undefined;
  if (!d?.listId) return null;
  return d.type === 'task' ? { kind: 'task', id: String(over.id), listId: d.listId } : { kind: 'list', listId: d.listId };
};

export function Columns({ filters, filtering, canEdit, canMove, members, labels, selectedId, onOpen, onMove, announce, startList, onListInView }: Props) {
  const { t, dir } = useT();
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const marks = useBoard((s) => s.marks);
  const [activeId, setActiveId] = useState<string | null>(null);
  const today = todayKey();
  const phone = useIsPhone();

  const ordered = useMemo(() => listsInOrder({ ...boardStore.getState(), lists }), [lists]);

  const byList = useMemo(() => {
    const m: Record<string, Task[]> = {};
    for (const t of Object.values(tasks)) (m[t.listId] ||= []).push(t);
    for (const k of Object.keys(m)) m[k]!.sort(compareTasks);
    return m;
  }, [tasks]);

  const finished = useMemo(() => new Set(ordered.filter((l) => l.finished).map((l) => l.id)), [ordered]);
  const shown = useMemo(() => {
    if (!filtering) return byList;
    const m: Record<string, Task[]> = {};
    for (const [id, all] of Object.entries(byList)) m[id] = all.filter((task) => task.id === activeId || matches(task, filters, today, finished));
    return m;
  }, [byList, filtering, filters, today, activeId, finished]);

  const dragDisabled = !canMove || filtering;
  const row = useRef<HTMLDivElement>(null);
  useEdgeScroll(row, dir === 'rtl' && activeId !== null);

  // Somebody else can move the slip that has the focus: it is drawn anew in another list. Take the focus along.
  const held = useRef<string | null>(null);
  useEffect(
    () =>
      boardStore.subscribe((s, before) => {
        if (s.tasks === before.tasks) return;
        const on = document.activeElement as HTMLElement | null;
        held.current = on && row.current?.contains(on) ? (on.dataset.slip ?? null) : null;
      }),
    [],
  );
  useLayoutEffect(() => {
    const id = held.current;
    held.current = null;
    if (id && document.activeElement === document.body) row.current?.querySelector<HTMLElement>(`[data-slip="${id}"]`)?.focus({ preventScroll: true });
  }, [tasks]);

  // On a phone: open on the list seen last, then say which one the reader swipes to.
  const listIds = ordered.map((l) => l.id).join();
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!phone || started.current || !listIds) return;
    started.current = true;
    if (startList) document.getElementById(`column-${startList}`)?.scrollIntoView({ block: 'nearest', inline: 'start', behavior: 'instant' });
  }, [phone, listIds, startList]);
  useEffect(() => {
    if (!phone || !row.current) return;
    const seen = new IntersectionObserver(
      (entries) => {
        const here = entries.find((e) => e.intersectionRatio >= 0.6);
        if (here) onListInView((here.target as HTMLElement).dataset.list!);
      },
      { root: row.current, threshold: 0.6 },
    );
    row.current.querySelectorAll('[data-list]').forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [phone, listIds, onListInView]);

  const sensors = useSensors(
    // Not the pointer sensor: it would also take touches, and lose them as soon as the browser starts to scroll.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Hold to pick up; a quick swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    // Space picks up. Not Enter, which the library would take too: Enter opens the task.
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] } }),
  );

  // Read out by screen readers. Names in the other writing direction are isolated like everywhere else.
  const titleOf = useCallback((id: string) => boardStore.getState().tasks[id]?.title ?? t('dnd.someTask'), [t]);
  const listName = (id: string) => lists[id]?.name ?? t('dnd.someList');

  // Where the task was dropped. Counted before it moves, since the announcement comes after.
  const landed = useRef<{ listId: string; pos: number; count: number } | null>(null);
  const announcements: Announcements = {
    onDragStart({ active }) {
      const task = tasks[String(active.id)];
      return task ? t('dnd.pickedUp', { number: task.number, title: task.title, list: listName(task.listId) }) : t('dnd.pickedUpUnknown');
    },
    onDragOver({ active, over }) {
      if (!over) return t('dnd.notOver');
      const target = targetOf(over);
      const drop = target && dropFor(boardStore.getState(), String(active.id), target);
      if (!drop) return undefined;
      const { pos, count } = positionIn(drop.listId, String(active.id), drop.afterId);
      return t('dnd.over', { list: listName(drop.listId), position: pos, total: count });
    },
    onDragEnd({ active, over }) {
      if (!over) return t('dnd.cancelled', { title: titleOf(String(active.id)) });
      const place = landed.current;
      if (!place) return undefined;
      return t('dnd.dropped', { title: titleOf(String(active.id)), list: listName(place.listId), position: place.pos, total: place.count });
    },
    onDragCancel({ active }) {
      return t('dnd.cancelled', { title: titleOf(String(active.id)) });
    },
  };

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    setActiveId(id);
    holdTask(id, tasks[id]?.listId ?? '');
  }

  function onDragOver({ over }: DragOverEvent) {
    const target = over && targetOf(over);
    holdOver(target?.listId ?? null, target?.kind === 'task' ? target.id : null);
  }

  function release() {
    setActiveId(null);
    letGo();
  }
  useEffect(() => letGo, []); // the board can go away while something is held

  function onDragEnd(e: DragEndEvent) {
    release();
    landed.current = null;
    const { active, over } = e;
    if (!over) return;
    const id = String(active.id);
    const state = boardStore.getState();
    const target = targetOf(over);
    const drop = target && dropFor(state, id, target);
    if (target) landed.current = { listId: target.listId, ...positionIn(target.listId, id, drop?.afterId ?? null) };
    if (!drop || isNoop(state, id, drop)) return;
    void state.moveTask(id, drop.listId, drop.afterId);
  }

  const activeTask = activeId ? tasks[activeId] : undefined;

  if (ordered.length === 0) {
    return (
      <div className={boardStyles.blank}>
        <EmptyState title={t('columns.emptyTitle')} center>
          {t(canEdit ? 'columns.emptyBody' : 'columns.emptyViewer')}
        </EmptyState>
        {canEdit ? (
          <div className={boardStyles.blankAction}>
            <AddListButton />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <div ref={row} className={`${styles.columns} ${styles.paged}`} data-testid="columns" data-held={activeId ? 'true' : undefined}>
        {ordered.map((l) => (
          <ListColumn
            key={l.id}
            list={l}
            tasks={shown[l.id] ?? NONE}
            total={byList[l.id]?.length ?? 0}
            filtering={filtering}
            labels={labels}
            members={members}
            today={today}
            canEdit={canEdit}
            dragDisabled={dragDisabled}
            selectedId={selectedId}
            marks={marks}
            onOpen={onOpen}
            onMove={canMove ? onMove : undefined}
            announce={announce}
          />
        ))}
        {canEdit ? <AddListButton /> : null}
      </div>
      {/* Beside the lists, not around them: dragging.tsx says why. */}
      <DndContext
        id="tickln-board"
        sensors={sensors}
        collisionDetection={boardCollisions}
        autoScroll={dir === 'rtl' ? { canScroll: (element) => element !== row.current } : true}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t('dnd.instructions') } }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={release}
      >
        {dragDisabled ? null : <Connections lists={ordered} tasks={shown} />}
        {/* As wide as the slip that was picked up: a wider one would stick out to the left in Arabic and measure wrong. */}
        <DragOverlay dropAnimation={null}>
          {activeTask ? (
            <TaskSlip task={activeTask} labels={labels} members={members} today={today} listId={activeTask.listId} finished={finished.has(activeTask.listId)} onOpen={onOpen} overlay />
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}
