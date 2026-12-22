// Where a dragged task lands. Pure, so the rules can be tested without a browser.
import { predecessorId, tasksInList, type BoardState } from './board-core.ts';

export type DropTarget = { kind: 'task'; id: string; listId: string } | { kind: 'list'; listId: string };
export type Drop = { listId: string; afterId: string | null };

/**
 * Sortable rules: moving down inside a list lands after the task under the pointer, moving up lands before it.
 * Over an empty list or the bottom of a column, the task goes to the end.
 */
export function dropFor(state: BoardState, activeId: string, target: DropTarget): Drop | null {
  const active = state.tasks[activeId];
  if (!active) return null;
  const listId = target.listId;
  const siblings = tasksInList(state, listId).filter((t) => t.id !== activeId);
  if (target.kind === 'list') {
    return { listId, afterId: siblings.at(-1)?.id ?? null };
  }
  const idx = siblings.findIndex((t) => t.id === target.id);
  if (idx === -1) return { listId, afterId: siblings.at(-1)?.id ?? null };

  const sameList = active.listId === listId;
  const fullOrder = tasksInList(state, listId);
  const activeIdx = fullOrder.findIndex((t) => t.id === activeId);
  const targetIdx = fullOrder.findIndex((t) => t.id === target.id);
  if (sameList && activeIdx < targetIdx) return { listId, afterId: target.id };
  return { listId, afterId: idx > 0 ? siblings[idx - 1]!.id : null };
}

/** True when the drop would leave the task exactly where it is. */
export function isNoop(state: BoardState, activeId: string, drop: Drop): boolean {
  const active = state.tasks[activeId];
  if (!active) return true;
  if (active.listId !== drop.listId) return false;
  return predecessorId(state, activeId) === drop.afterId;
}
