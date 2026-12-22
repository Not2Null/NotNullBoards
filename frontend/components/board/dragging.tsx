'use client';

// Dragging on a board with hundreds of tasks. dnd-kit tells everybody who asks it about every change of the place under
// the pointer, and React looks through everything inside its component on every movement. So the board isn't inside it:
// dnd-kit sits beside the lists (`Connections`), a slip says where its elements are while it is near the view, and what
// slips and lists show during a drag comes from a small store.
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import { useDroppable, type DraggableSyntheticListeners } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { create } from 'zustand';
import type { List, Task } from '@/lib/types';

type Drag = {
  /** The task that is held, and the list it comes from. */
  id: string | null;
  from: string | null;
  /** What is under it: a list, and the task there, if any. */
  overList: string | null;
  overTask: string | null;
  /** Held last. After a drop in another list its slip is a new one, and dnd-kit gives it the focus back. */
  last: string | null;
};

export const useDrag = create<Drag>(() => ({ id: null, from: null, overList: null, overTask: null, last: null }));
export const holdTask = (id: string, from: string) => useDrag.setState({ id, from, overList: null, overTask: null, last: id });
export const holdOver = (overList: string | null, overTask: string | null) => useDrag.setState({ overList, overTask });
export const letGo = () => useDrag.setState({ id: null, from: null, overList: null, overTask: null });

/** A slip that can be picked up: the box that moves, the part that is held, and where its listeners go. */
type Part = { id: string; listId: string; slot: HTMLElement; slip: HTMLElement; listen: (listeners: DraggableSyntheticListeners) => void };
const useParts = create<{ slips: ReadonlyMap<string, Part>; columns: ReadonlyMap<string, HTMLElement> }>(() => ({ slips: new Map(), columns: new Map() }));

function put<K extends 'slips' | 'columns'>(kind: K, id: string, part: Part | HTMLElement) {
  useParts.setState((s) => ({ [kind]: new Map<string, Part | HTMLElement>(s[kind]).set(id, part) }));
  return () =>
    useParts.setState((s) => {
      if (s[kind].get(id) !== part) return s; // the same task has a new slip in another list
      const rest = new Map<string, Part | HTMLElement>(s[kind]);
      rest.delete(id);
      return { [kind]: rest };
    });
}

type Watch = (el: Element, tell: (near: boolean) => void) => () => void;
const Near = createContext<Watch | null>(null);
export const NearProvider = Near.Provider;

/** Tells the slips in a scrolling box whether they are in view, or a few slips away from it. */
export function watcher(box: () => HTMLElement | null): Watch {
  let seen: IntersectionObserver | null = null;
  const all = new Map<Element, (near: boolean) => void>();
  return (el, tell) => {
    seen ??= new IntersectionObserver((entries) => entries.forEach((e) => all.get(e.target)?.(e.isIntersecting)), { root: box(), rootMargin: '400px 0px' });
    all.set(el, tell);
    seen.observe(el);
    return () => {
      all.delete(el);
      seen?.unobserve(el);
    };
  };
}

type Slip = { id: string; listId: string; slotRef: RefObject<HTMLElement | null>; slipRef: RefObject<HTMLElement | null>; listenersRef: RefObject<DraggableSyntheticListeners>; on: boolean; early: boolean };

/** Connects a slip to dnd-kit while it is near the view or held. `far` says that nobody can see it. */
export function useSlip({ id, listId, slotRef, slipRef, listenersRef, on, early }: Slip) {
  const watch = useContext(Near);
  const [near, setNear] = useState(() => early || useDrag.getState().last === id);
  const held = useDrag((s) => on && s.id === id);
  const connected = on && (near || held);
  useEffect(() => (on && watch && slotRef.current ? watch(slotRef.current, setNear) : undefined), [on, watch, slotRef]);
  useLayoutEffect(() => {
    const [slot, slip] = [slotRef.current, slipRef.current];
    if (!connected || !slot || !slip) return;
    return put('slips', id, { id, listId, slot, slip, listen: (listeners) => void (listenersRef.current = listeners) });
  }, [connected, id, listId, slotRef, slipRef, listenersRef]);
  return { held, far: on && !near && !held, come: () => setNear(true) };
}

/** The whole column takes drops, down to the bottom of the board. */
export function useColumn(listId: string, column: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => (column.current ? put('columns', listId, column.current) : undefined), [listId, column]);
}

const Grip = memo(function Grip({ part }: { part: Part }) {
  const { id, listId, slot, slip, listen } = part;
  const data = useMemo(() => ({ type: 'task', listId }), [listId]);
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition } = useSortable({ id, data });
  useLayoutEffect(() => {
    setNodeRef(slot);
    setActivatorNodeRef(slip);
    return () => {
      setNodeRef(null);
      setActivatorNodeRef(null);
    };
  }, [setNodeRef, setActivatorNodeRef, slot, slip]);
  useLayoutEffect(() => {
    listen(listeners);
    return () => listen(undefined);
  }, [listeners, listen]);

  const place = transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : '';
  useLayoutEffect(() => {
    slot.style.setProperty('transition', transition ?? '');
    slot.style.setProperty('transform', place);
  }, [place, transition, slot]);
  useLayoutEffect(
    () => () => {
      slot.style.removeProperty('transition');
      slot.style.removeProperty('transform');
    },
    [slot],
  );
  return null;
});

const ColumnDrop = memo(function ColumnDrop({ listId, column }: { listId: string; column: HTMLElement }) {
  const { setNodeRef } = useDroppable({ id: `list:${listId}`, data: { type: 'list', listId } });
  useLayoutEffect(() => {
    setNodeRef(column);
    return () => setNodeRef(null);
  }, [setNodeRef, column]);
  return null;
});

const ListConnections = memo(function ListConnections({ listId, tasks, parts, column }: { listId: string; tasks: Task[]; parts: Part[]; column: HTMLElement | undefined }) {
  const items = useMemo(() => tasks.map((task) => task.id), [tasks]);
  return (
    <>
      {column ? <ColumnDrop listId={listId} column={column} /> : null}
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {parts.map((part) => (
          <Grip key={part.id} part={part} />
        ))}
      </SortableContext>
    </>
  );
});

const NONE: Task[] = [];
const NO_PARTS: Part[] = [];

/** What dnd-kit knows of the board. Draws nothing. */
export const Connections = memo(function Connections({ lists, tasks }: { lists: List[]; tasks: Record<string, Task[]> }) {
  const { slips, columns } = useParts();
  const parts = useMemo(() => {
    const m = new Map<string, Part[]>();
    for (const part of slips.values()) m.set(part.listId, [...(m.get(part.listId) ?? []), part]);
    return m;
  }, [slips]);
  return lists.map((l) => <ListConnections key={l.id} listId={l.id} tasks={tasks[l.id] ?? NONE} parts={parts.get(l.id) ?? NO_PARTS} column={columns.get(l.id)} />);
});
