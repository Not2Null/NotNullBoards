// What a person can do to a checklist, and how their change goes on top of somebody else's.
import { mergeChecklist } from './board-core';
import type { CheckItem } from './types';

export const ITEM_MAX = 300;
export const ITEMS_MAX = 100;

/** Pasted text as items: one per line, without list marks. A ticked box in the text ticks the item. */
export function itemsFromText(text: string): { text: string; done: boolean }[] {
  return text
    .split(/\r?\n/)
    .map((line) => {
      let rest = line.trim().replace(/^(?:[-*+•‣◦–—]|\d{1,3}[.)])\s+/, '');
      const box = rest.match(/^\[([ xX✓]?)\]\s*/);
      if (box) rest = rest.slice(box[0].length);
      return { text: rest.trim().slice(0, ITEM_MAX), done: !!box && box[1]!.trim() !== '' };
    })
    .filter((item) => item.text);
}

export function moveItem(items: CheckItem[], id: string, to: number): CheckItem[] {
  const from = items.findIndex((c) => c.id === id);
  if (from < 0) return items;
  const at = Math.max(0, Math.min(items.length - 1, to));
  if (at === from) return items;
  const out = items.slice();
  out.splice(at, 0, ...out.splice(from, 1));
  return out;
}

const order = (items: CheckItem[], ids: Set<string>) => items.filter((c) => ids.has(c.id)).map((c) => c.id);

/**
 * mergeChecklist merges item by item and keeps the other person's order. When this person put items in another order,
 * that order is theirs to keep too: the items both sides know take the places they had, in this person's order.
 */
export function mergeItems(base: CheckItem[], mine: CheckItem[], theirs: CheckItem[]): CheckItem[] {
  const merged = mergeChecklist(base, mine, theirs);
  const shared = new Set(base.filter((c) => mine.some((m) => m.id === c.id)).map((c) => c.id));
  if (order(base, shared).join() === order(mine, shared).join()) return merged;
  const there = new Set(merged.map((c) => c.id).filter((id) => shared.has(id)));
  const byId = new Map(merged.map((c) => [c.id, c]));
  const queue = order(mine, there);
  return merged.map((c) => (there.has(c.id) ? byId.get(queue.shift()!)! : c));
}
