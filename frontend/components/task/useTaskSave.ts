'use client';

// Everything about saving one task: what is on its way, what failed and can be tried again, the text that is typed
// but not saved, and the two sides of a conflict.
import { useCallback, useEffect, useRef, useState } from 'react';
import { boardStore, useBoard, type Draft, type SaveResult, type TextField } from '@/lib/board-store';
import { mergeItems } from '@/lib/task-checklist';
import { toast } from '@/lib/toast-store';
import { useT } from '@/components/i18n/LocaleProvider';
import type { CheckItem, Task } from '@/lib/types';

export type FieldKey = 'title' | 'description' | 'priority' | 'dueOn' | 'assigneeIds' | 'labelIds' | 'list' | 'checklist';
export type FieldStatus = { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string; retry: () => void };
/** What this person wanted (`patch`) and what those fields were when they changed them (`base`). */
export type Conflict = { patch: Partial<Task>; base: Partial<Task> };

export const TEXT_FIELDS: TextField[] = ['title', 'description'];
const NO_DRAFTS: Partial<Record<TextField, Draft>> = {};
const SAVED_FOR = 2500;

const pick = (task: Task, patch: Partial<Task>) => Object.fromEntries(Object.keys(patch).map((k) => [k, task[k as keyof Task]])) as Partial<Task>;
const without = <T extends object>(record: T, keys: string[]) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k))) as T;
const asSet = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
const same = (field: string, a: unknown, b: unknown) => (field === 'checklist' ? JSON.stringify(a) === JSON.stringify(b) : asSet(a) === asSet(b));

/** My side of a conflict: the text as it is typed now, and my checklist change on top of their list. */
function mySide(c: Conflict, theirs: Task, drafts: Partial<Record<TextField, Draft>>): Partial<Task> {
  const mine = { ...c.patch };
  if (mine.title !== undefined) mine.title = drafts.title?.text.trim() || mine.title;
  if (mine.description !== undefined) mine.description = drafts.description?.text ?? mine.description;
  if (mine.checklist) mine.checklist = mergeItems(c.base.checklist ?? [], mine.checklist, theirs.checklist);
  return mine;
}

export function useTaskSave(task: Task, userId: string | null, readOnly: boolean) {
  const { t } = useT();
  const drafts = useBoard((s) => s.drafts[task.id]) ?? NO_DRAFTS;
  const setDraft = useBoard((s) => s.setDraft);
  const [status, setStatus] = useState<Partial<Record<FieldKey, FieldStatus>>>({});
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [resolving, setResolving] = useState(false);
  const [failedText, setFailedText] = useState<Partial<Record<TextField, string>>>({});
  const sending = useRef<Partial<Record<TextField, string>>>({});
  const running = useRef<Partial<Record<FieldKey, number>>>({});
  const timers = useRef<Partial<Record<FieldKey, ReturnType<typeof setTimeout>>>>({});
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    const pending = timers.current;
    return () => {
      open.current = false;
      Object.values(pending).forEach(clearTimeout);
    };
  }, []);

  const mark = useCallback((field: FieldKey, next: FieldStatus | null) => {
    clearTimeout(timers.current[field]);
    setStatus((now) => (next ? { ...now, [field]: next } : without(now, [field])));
    if (next?.kind === 'saved') timers.current[field] = setTimeout(() => setStatus((now) => without(now, [field])), SAVED_FOR);
  }, []);

  /** The task as it is now, not as it was when this was drawn. */
  const latest = () => boardStore.getState().tasks[task.id] ?? boardStore.getState().detail[task.id]?.task ?? task;

  /** Tells about a failure when nobody is looking at the field any more. */
  const tellIfClosed = (why: string, text: boolean) => {
    if (open.current || boardStore.getState().userId !== userId) return;
    toast(t(text ? 'task.notSavedText' : 'task.notSaved', { title: task.title, why }), { tone: 'error', ttlMs: 9000 });
  };

  // While a save runs the task already shows the text, so a difference means: typed, but not saved.
  const unsaved = (field: TextField) => drafts[field] !== undefined && drafts[field]!.text !== task[field];
  const inConflict = (field: TextField) => conflict !== null && field in conflict.patch;

  // The text is saved after all, for example because the event came after the answer got lost.
  useEffect(() => {
    for (const f of TEXT_FIELDS) if (drafts[f] && drafts[f]!.text === task[f] && sending.current[f] === undefined) setDraft(task.id, f, null);
  }, [drafts, task, setDraft]);

  async function save(field: FieldKey, patch: Partial<Task>, seen?: number, retry?: () => void): Promise<SaveResult> {
    const texts = TEXT_FIELDS.filter((f) => f in patch);
    const base = pick(latest(), patch);
    for (const f of texts) sending.current[f] = patch[f];
    setFailedText((now) => without(now, texts));
    running.current[field] = (running.current[field] ?? 0) + 1;
    mark(field, { kind: 'saving' });
    const r = await boardStore.getState().saveTask(task.id, patch, seen);
    const left = (running.current[field] = (running.current[field] ?? 1) - 1);
    for (const f of texts) {
      if (sending.current[f] === patch[f]) delete sending.current[f];
      const now = boardStore.getState().drafts[task.id]?.[f];
      // What was typed since then builds on the text that is saved now.
      if (r.kind === 'saved' && now) setDraft(task.id, f, now.text === patch[f] ? null : { text: now.text, seen: r.task.version });
    }
    if (r.kind === 'saved') {
      mark(field, left ? { kind: 'saving' } : { kind: 'saved' });
      // Ticking another item doesn't settle a checklist conflict; choosing again does settle the others.
      setConflict((now) => {
        if (!now) return null;
        const rest = without(now.patch, Object.keys(patch).filter((k) => k !== 'checklist' || resolving));
        return Object.keys(rest).length ? { ...now, patch: rest } : null;
      });
    } else if (r.kind === 'conflict') {
      mark(field, null);
      // Both of us may have done the same thing, for example ticked the same item. Then there is nothing to decide.
      const mine = mySide({ patch, base }, r.current, boardStore.getState().drafts[task.id] ?? {});
      if (Object.entries(mine).every(([f, value]) => same(f, value, r.current[f as keyof Task]))) {
        for (const f of texts) setDraft(task.id, f, null);
      } else {
        setConflict((now) => {
          if (!now) return { patch, base };
          const both = { patch: { ...now.patch, ...patch }, base: { ...base, ...now.base } };
          if (now.patch.checklist && patch.checklist) both.patch.checklist = mergeItems(base.checklist ?? [], patch.checklist, now.patch.checklist);
          return both;
        });
      }
      tellIfClosed(t('task.changedMeanwhile'), texts.length > 0);
    } else {
      if (texts.length) {
        mark(field, null);
        setFailedText((now) => ({ ...now, ...Object.fromEntries(texts.map((f) => [f, t('task.textKept', { reason: r.message })])) }));
      } else {
        mark(field, { kind: 'failed', message: r.message, retry: retry ?? (() => void save(field, patch)) });
      }
      tellIfClosed(r.message, texts.length > 0);
    }
    return r;
  }

  /** A change to the checklist, made on the list as it is now, so that trying again doesn't undo anything newer. */
  function editList(change: (items: CheckItem[]) => CheckItem[], retry?: () => void): Promise<SaveResult> {
    const before = latest().checklist;
    return save('checklist', { checklist: change(before) }, undefined, retry ?? (() => void editList(change)));
  }

  function type(field: TextField, text: string) {
    // The version from when the typing began: a change by somebody else after it must not be overwritten without a word.
    setDraft(task.id, field, { text, seen: drafts[field]?.seen ?? task.version });
  }

  function discard(field: TextField) {
    setDraft(task.id, field, null);
    setFailedText((now) => without(now, [field]));
  }

  /** Saves what is typed in a text field, if there is anything to save. */
  function commit(field: TextField) {
    const draft = boardStore.getState().drafts[task.id]?.[field];
    if (!draft || readOnly || inConflict(field)) return;
    const text = field === 'title' ? draft.text.trim() : draft.text;
    if (sending.current[field] === text) return;
    if (field === 'title' && !text) {
      setFailedText((now) => ({ ...now, title: t('task.needsTitle') }));
      return;
    }
    if (text === task[field]) return discard(field);
    setDraft(task.id, field, { ...draft, text });
    void save(field, { [field]: text }, draft.seen);
  }

  async function keepMine() {
    if (!conflict || resolving) return;
    const current = latest();
    const mine = mySide(conflict, current, drafts);
    for (const f of TEXT_FIELDS) if (mine[f] !== undefined) setDraft(task.id, f, { text: mine[f]!, seen: current.version });
    setResolving(true);
    const r = await boardStore.getState().saveTask(task.id, mine, current.version);
    setResolving(false);
    if (r.kind === 'saved') {
      for (const f of TEXT_FIELDS) if (mine[f] !== undefined) setDraft(task.id, f, null);
      setConflict(null);
      const field = Object.keys(mine)[0] as FieldKey;
      mark(field, { kind: 'saved' });
    } else if (r.kind === 'error') {
      // The conflict stays where it is, with its buttons to try again.
      toast(r.message, { tone: 'error' });
    }
  }

  function takeTheirs() {
    if (!conflict) return;
    for (const f of TEXT_FIELDS) if (f in conflict.patch) discard(f);
    setConflict(null);
  }

  return {
    drafts,
    status,
    conflict,
    mine: conflict ? mySide(conflict, task, drafts) : null,
    resolving,
    failedText,
    unsaved,
    inConflict,
    save,
    editList,
    type,
    discard,
    commit,
    keepMine,
    takeTheirs,
    mark,
  };
}

export type TaskSave = ReturnType<typeof useTaskSave>;
