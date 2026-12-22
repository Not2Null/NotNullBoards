// Moving tasks between lists, in both writing directions. dnd-kit assumes a page that scrolls rightwards from zero,
// and its arrow keys and collision rule lose a task between a tall empty list and the list it came from. So: the
// list is chosen by where it is on screen, the arrow keys move slip by slip and list by list, and in right-to-left
// the edge scrolling is ours.
import { useEffect, type RefObject } from 'react';
import { closestCorners, type CollisionDetection, type DroppableContainer, type KeyboardCoordinateGetter } from '@dnd-kit/core';

type Data = { type?: 'task' | 'list'; listId?: string } | undefined;
const dataOf = (c: DroppableContainer) => c.data.current as Data;

/** Up and down go to the next slip, left and right to the list on that side. */
export const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { code } = event;
  if (code !== 'ArrowLeft' && code !== 'ArrowRight' && code !== 'ArrowUp' && code !== 'ArrowDown') return;
  event.preventDefault();
  const { collisionRect, droppableRects, droppableContainers, over, active } = args.context;
  if (!collisionRect) return;
  const centre = collisionRect.left + collisionRect.width / 2;
  const enabled = droppableContainers.getEnabled();
  const lists = enabled.flatMap((c) => {
    const rect = droppableRects.get(c.id);
    return rect && dataOf(c)?.type === 'list' ? [{ id: c.id, node: c.node.current, listId: dataOf(c)!.listId, rect }] : [];
  });
  const slipsOf = (listId: string | undefined) =>
    enabled
      .flatMap((c) => {
        const rect = droppableRects.get(c.id);
        const data = dataOf(c);
        return rect && data?.type === 'task' && data.listId === listId ? [{ id: c.id, node: c.node.current, rect }] : [];
      })
      .sort((a, b) => a.rect.top - b.rect.top);

  if (code === 'ArrowUp' || code === 'ArrowDown') {
    const list = lists.find((l) => l.rect.left <= centre && centre <= l.rect.left + l.rect.width);
    if (!list) return;
    const slips = slipsOf(list.listId);
    const down = code === 'ArrowDown';
    const at = slips.findIndex((s) => s.id === over?.id);
    const next = at >= 0 ? slips[at + (down ? 1 : -1)] : down ? slips.find((s) => s.rect.top > collisionRect.top + 1) : [...slips].reverse().find((s) => s.rect.top < collisionRect.top - 1);
    if (next) {
      next.node?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      args.context.scrollableAncestors = [];
      // Moving down, the slip makes room above itself, so ours ends where it ends now.
      const lower = down && next.id !== active?.id ? next.rect.height - collisionRect.height : 0;
      return { x: next.rect.left, y: next.rect.top + lower };
    }
    // Past the last slip of another list: after it.
    const last = slips.at(-1);
    if (down && last && (active?.data.current as Data)?.listId !== list.listId) return { x: last.rect.left, y: last.rect.top + last.rect.height + 8 };
    return;
  }

  const side = code === 'ArrowLeft' ? -1 : 1;
  const next = lists
    .map((list) => ({ ...list, off: (list.rect.left + list.rect.width / 2 - centre) * side }))
    .filter((list) => list.off > list.rect.width / 2)
    .sort((a, b) => a.off - b.off)[0];
  if (!next) return;

  // Bring the list into view first: the measured rectangles follow the scrolling.
  next.node?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  // We have scrolled. dnd-kit would scroll again, and in right-to-left the wrong way.
  args.context.scrollableAncestors = [];

  // The slip at about the same height, or the list itself when it has none.
  const slip = slipsOf(next.listId).sort((a, b) => Math.abs(a.rect.top - collisionRect.top) - Math.abs(b.rect.top - collisionRect.top))[0];
  return slip ? { x: slip.rect.left, y: slip.rect.top } : { x: next.rect.left + 8, y: Math.max(next.rect.top + 48, 0) };
};

/**
 * First the list: the one under the pointer, or under the slip that the keyboard carries. Then the nearest slip in it,
 * or the list itself below its last slip, so that the whole column takes drops.
 */
export const boardCollisions: CollisionDetection = (args) => {
  const pointer = args.pointerCoordinates;
  const x = pointer ? pointer.x : args.collisionRect.left + args.collisionRect.width / 2;
  const column = args.droppableContainers.find((c) => {
    const rect = args.droppableRects.get(c.id);
    return dataOf(c)?.type === 'list' && rect && rect.left <= x && x <= rect.right;
  });
  if (!column) return closestCorners(args);
  const listId = dataOf(column)!.listId;
  const slips = args.droppableContainers.filter((c) => dataOf(c)?.type === 'task' && dataOf(c)!.listId === listId);
  const end = slips.reduce((most, c) => Math.max(most, args.droppableRects.get(c.id)?.bottom ?? most), -Infinity);
  const below = pointer ? pointer.y > end : args.collisionRect.top >= end;
  return closestCorners({ ...args, droppableContainers: !slips.length || below ? [column] : slips });
};

/** Right-to-left only: while a pointer drags near either edge of the row of lists, the row scrolls. */
export function useEdgeScroll(row: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    let x: number | null = null;
    let frame = 0;
    const move = (e: MouseEvent | TouchEvent) => {
      x = 'touches' in e ? (e.touches[0]?.clientX ?? x) : e.clientX;
    };
    const step = () => {
      const el = row.current;
      if (el && x !== null) {
        const rect = el.getBoundingClientRect();
        const zone = Math.min(96, rect.width * 0.2);
        const into = x < rect.left + zone ? x - rect.left - zone : x > rect.right - zone ? x - rect.right + zone : 0;
        if (into) el.scrollBy({ left: Math.max(-1, Math.min(1, into / zone)) * 18, behavior: 'instant' });
      }
      frame = requestAnimationFrame(step);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('touchmove', move, { passive: true });
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('touchmove', move);
    };
  }, [row, on]);
}
