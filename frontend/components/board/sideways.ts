// Moving tasks between lists, in both writing directions. dnd-kit assumes a page that scrolls rightwards from zero,
// and its arrow keys and collision rule lose a task between a tall empty list and the list it came from. So:
// left and right look only at where the lists are on screen, a keyboard drag counts the list it is over, and in
// right-to-left the edge scrolling is ours.
import { useEffect, type RefObject } from 'react';
import { closestCorners, type CollisionDetection, type KeyboardCoordinateGetter } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

type Data = { type?: 'task' | 'list'; listId?: string } | undefined;

/** Left and right go to the list on that side. Up and down are dnd-kit's own. */
export const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') return sortableKeyboardCoordinates(event, args);
  event.preventDefault();
  const { collisionRect, droppableRects, droppableContainers } = args.context;
  if (!collisionRect) return;
  const centre = collisionRect.left + collisionRect.width / 2;
  const side = event.code === 'ArrowLeft' ? -1 : 1;
  const enabled = droppableContainers.getEnabled();
  const next = enabled
    .flatMap((c) => {
      const rect = droppableRects.get(c.id);
      const data = c.data.current as Data;
      return rect && data?.type === 'list' ? [{ node: c.node.current, listId: data.listId, rect, off: (rect.left + rect.width / 2 - centre) * side }] : [];
    })
    .filter((list) => list.off > list.rect.width / 2)
    .sort((a, b) => a.off - b.off)[0];
  if (!next) return;

  // Bring the list into view first: the measured rectangles follow the scrolling.
  next.node?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  // We have scrolled. dnd-kit would scroll again, and in right-to-left the wrong way.
  args.context.scrollableAncestors = [];

  // The slip at about the same height, or the list itself when it has none.
  const slip = enabled
    .flatMap((c) => {
      const rect = droppableRects.get(c.id);
      const data = c.data.current as Data;
      return rect && data?.type === 'task' && data.listId === next.listId ? [rect] : [];
    })
    .sort((a, b) => Math.abs(a.top - collisionRect.top) - Math.abs(b.top - collisionRect.top))[0];
  const rect = slip ?? next.rect;
  return { x: rect.left, y: rect.top };
};

/** With a pointer: the usual rule. With the keyboard: within the list the task is over, its slips before the list. */
export const boardCollisions: CollisionDetection = (args) => {
  if (args.pointerCoordinates) return closestCorners(args);
  const centre = args.collisionRect.left + args.collisionRect.width / 2;
  const under = args.droppableContainers.filter((c) => {
    const rect = args.droppableRects.get(c.id);
    return (c.data.current as Data)?.type === 'list' && rect && rect.left <= centre && centre <= rect.right;
  });
  const listId = (under[0]?.data.current as Data)?.listId;
  if (!listId) return closestCorners(args);
  const slips = args.droppableContainers.filter((c) => {
    const data = c.data.current as Data;
    return data?.type === 'task' && data.listId === listId;
  });
  return closestCorners({ ...args, droppableContainers: slips.length ? slips : under });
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
