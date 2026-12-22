'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveSearchParams } from '@/lib/url-filters';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { boardStore, useBoard, type SaveResult } from '@/lib/board-store';
import { listsInOrder, tasksInList } from '@/lib/board-core';
import { formatDayLong, timeAgo } from '@/lib/format';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import type { Activity, Comment, Label, Member, Priority, Task } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { IconArchive, IconChevronLeft, IconClose, IconUndo } from '@/components/ui/icons';
import { PRIORITY_LABEL, PRIORITY_ORDER } from './labels';
import styles from './TaskPanel.module.css';
import { PriorityMark } from './task-bits';

type Props = { taskId: string; workspaceId: string; boardId: string };
type Conflict = { patch: Partial<Task>; changed: string[] } | null;

export function TaskPanel({ taskId, workspaceId, boardId }: Props) {
  const router = useRouter();
  const sp = useLiveSearchParams();
  const qs = sp.toString();
  const boardUrl = `/w/${workspaceId}/b/${boardId}${qs ? `?${qs}` : ''}`;
  const user = useSession((s) => s.user);
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const isAdmin = role === 'owner' || role === 'admin';
  const ws = useWorkspaces((s) => s.byId[workspaceId]?.data ?? null);
  const members: Member[] = ws?.members ?? [];
  const labels: Label[] = ws?.labels ?? [];

  const storeTask = useBoard((s) => s.tasks[taskId]);
  const detail = useBoard((s) => s.detail[taskId]);
  const lists = useBoard((s) => s.lists);
  const task: Task | null = storeTask ?? detail?.task ?? null;
  const listName = task ? lists[task.listId]?.name ?? '' : '';

  // Focus moves into the panel when it opens and goes back to the control that opened it on close.
  const opener = useRef<HTMLElement | null>(null);
  const focusedOnce = useRef(false);
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const back = opener.current;
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (task && !focusedOnce.current) {
      focusedOnce.current = true;
      document.getElementById('task-title')?.focus({ preventScroll: true });
    }
  }, [task]);

  useEffect(() => {
    void boardStore.getState().loadDetail(taskId);
    if (!useWorkspaces.getState().byId[workspaceId]) void useWorkspaces.getState().load(workspaceId);
  }, [taskId, workspaceId]);

  // Escape closes the panel, unless a field inside it is being edited (those handle their own Escape).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') && el.dataset.escCloses !== 'yes') return;
      router.push(boardUrl, { scroll: false });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [router, boardUrl]);

  const close = () => router.push(boardUrl, { scroll: false });

  return (
    <section className={styles.panel} aria-labelledby="task-title" data-testid="task-panel">
      <div className={styles.bar}>
        <Link href={boardUrl} scroll={false} className={styles.back} aria-label="Back to board">
          <IconChevronLeft size={16} />
          <span>Board</span>
        </Link>
        <span className={styles.crumb}>
          {task ? `${task.archived ? 'Archived · ' : ''}${listName ? `${listName} · ` : ''}#${task.number}` : 'Task'}
        </span>
        {task && canEdit && !task.archived ? <ArchiveButton taskId={task.id} onDone={close} /> : null}
        <Button variant="ghost" size="small" icon aria-label="Close task" onClick={close}>
          <IconClose />
        </Button>
      </div>

      {!task && detail?.error ? (
        <div style={{ padding: 'var(--s-6)' }}>
          <ErrorState title="This task can't be opened" message={`${detail.error} It may have been removed, or your access may have changed.`} onRetry={() => void boardStore.getState().loadDetail(taskId)} />
          <div style={{ marginTop: 'var(--s-3)' }}>
            <Button onClick={close}>Back to board</Button>
          </div>
        </div>
      ) : !task ? (
        <div style={{ padding: 'var(--s-6)' }}>
          <Skeleton rows={4} label="Loading task" />
        </div>
      ) : (
        <div className={styles.body}>
          <TaskBody
            task={task}
            canEdit={canEdit}
            isAdmin={isAdmin}
            members={members}
            labels={labels}
            listName={listName}
            lists={lists}
            comments={detail?.comments ?? []}
            activity={detail?.activity ?? []}
            detailLoaded={!!detail?.loaded}
            currentUserId={user?.id ?? null}
          />
        </div>
      )}
    </section>
  );
}

function ArchiveButton({ taskId, onDone }: { taskId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="small"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        await boardStore.getState().archiveTask(taskId);
        setBusy(false);
        onDone();
      }}
    >
      <IconArchive size={14} /> Archive
    </Button>
  );
}

type BodyProps = {
  task: Task;
  canEdit: boolean;
  isAdmin: boolean;
  members: Member[];
  labels: Label[];
  listName: string;
  lists: Record<string, { id: string; name: string; position: string; archived: boolean; boardId: string }>;
  comments: Comment[];
  activity: Activity[];
  detailLoaded: boolean;
  currentUserId: string | null;
};

function TaskBody(p: BodyProps) {
  const { task, canEdit, members, labels } = p;
  const readOnly = !canEdit || task.archived;
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [descDraft, setDescDraft] = useState(task.description);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [checkDraft, setCheckDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);

  // Local drafts follow the task when it changes from elsewhere, unless the reader is typing in that field.
  const [seenTitle, setSeenTitle] = useState(task.title);
  if (task.title !== seenTitle) {
    setSeenTitle(task.title);
    if (!editingTitle) setTitleDraft(task.title);
  }
  const [seenDesc, setSeenDesc] = useState(task.description);
  const [descFocused, setDescFocused] = useState(false);
  if (task.description !== seenDesc) {
    setSeenDesc(task.description);
    if (!descFocused) setDescDraft(task.description);
  }

  // A change by somebody else that arrives while this person is typing must not be overwritten without a word.
  const typingSince = useRef<number | undefined>(undefined);

  async function save(patch: Partial<Task>, field: string, seen?: number) {
    setError(null);
    setSaving(field);
    const r: SaveResult = await boardStore.getState().saveTask(task.id, patch, seen);
    setSaving(null);
    if (r.kind === 'conflict') {
      setConflict({ patch, changed: r.changed });
    } else if (r.kind === 'error') {
      setError(r.message);
    } else {
      setConflict(null);
    }
    return r;
  }

  function startTitleEdit() {
    typingSince.current = task.version;
    setEditingTitle(true);
    setTimeout(() => titleInput.current?.focus(), 0);
  }

  function commitTitle() {
    const t = titleDraft.trim();
    setEditingTitle(false);
    if (!t) {
      setTitleError('A task needs a title. Your change was not saved.');
      setTitleDraft(task.title);
      return;
    }
    setTitleError(null);
    if (t !== task.title) void save({ title: t }, 'title', typingSince.current);
  }

  function onTitleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitTitle();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setTitleDraft(task.title);
      setTitleError(null);
      setEditingTitle(false);
    }
  }

  function resolveUseTheirs() {
    const current = boardStore.getState().tasks[task.id] ?? boardStore.getState().detail[task.id]?.task;
    if (current) {
      setTitleDraft(current.title);
      setDescDraft(current.description);
    }
    setConflict(null);
  }

  const nameOf = (id: string) => members.find((m) => m.userId === id)?.name ?? 'Someone';
  const lastInTarget = (listId: string) => tasksInList(boardStore.getState(), listId).filter((t) => t.id !== task.id).at(-1)?.id ?? null;

  return (
    <>
      <div>
        {task.archived ? (
          <div className={styles.notice} role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2)', marginBottom: 'var(--s-3)' }}>
            <span>This task is archived. It is hidden from the board.</span>
            {canEdit ? (
              <Button size="small" onClick={async () => {
                const out = await boardStore.getState().restoreTask(task.id, task.version);
                if (!out.ok) toast(out.message, { tone: 'error' });
                else toast('Task restored.');
              }}>
                <IconUndo size={14} /> Restore
              </Button>
            ) : null}
          </div>
        ) : null}
        <span className="visually-hidden">Task {task.number}</span>
        {editingTitle && !readOnly ? (
          <>
            <input
              ref={titleInput}
              id="task-title"
              className={styles.titleInput}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={onTitleKey}
              onBlur={commitTitle}
              aria-label="Task title"
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? 'title-err' : undefined}
              maxLength={200}
              autoFocus
            />
            {titleError ? (
              <p id="title-err" className={styles.error} role="alert">
                {titleError}
              </p>
            ) : null}
          </>
        ) : (
          <h2 id="task-title" tabIndex={-1} className={styles.heading}>
            {readOnly ? (
              task.title
            ) : (
              <button type="button" className={styles.title} onClick={startTitleEdit} aria-label={`Title: ${task.title}. Select to edit`}>
                {task.title}
              </button>
            )}
          </h2>
        )}
      </div>

      {conflict ? (
        <div className={styles.conflict} role="alert">
          <strong>This task changed while you were editing.</strong>
          <span>
            Someone else changed {conflict.changed.length ? conflict.changed.map((f) => FIELD_WORD[f] ?? f).join(', ') : 'this task'}. Your text is still here.
          </span>
          <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <Button size="small" variant="primary" onClick={() => void save(conflict.patch, 'conflict')}>
              Keep my change
            </Button>
            <Button size="small" onClick={resolveUseTheirs}>
              Use theirs
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.grid}>
        <span className={styles.k} id="k-list">
          List
        </span>
        <div className={styles.v}>
          {readOnly ? (
            <span>{p.listName}</span>
          ) : (
            <select
              aria-labelledby="k-list"
              className={styles.select}
              value={task.listId}
              onChange={(e) => {
                const listId = e.target.value;
                if (listId === task.listId) return;
                void boardStore.getState().moveTask(task.id, listId, lastInTarget(listId));
              }}
            >
              {listsInOrder(boardStore.getState()).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className={styles.k} id="k-priority">
          Priority
        </span>
        <div className={styles.v}>
          {readOnly ? (
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <PriorityMark priority={task.priority} withWord />
            </span>
          ) : (
            <select aria-labelledby="k-priority" className={styles.select} value={task.priority} onChange={(e) => void save({ priority: e.target.value as Priority }, 'priority')}>
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className={styles.k} id="k-due">
          Due
        </span>
        <div className={styles.v}>
          {readOnly ? (
            <span>{task.dueOn ? formatDayLong(task.dueOn) : 'No date'}</span>
          ) : (
            <>
              <input
                type="date"
                aria-labelledby="k-due"
                className={styles.date}
                value={task.dueOn ?? ''}
                onChange={(e) => void save({ dueOn: e.target.value || null }, 'due')}
              />
              {task.dueOn ? (
                <button type="button" className={styles.linkBtn} onClick={() => void save({ dueOn: null }, 'due')}>
                  Clear date
                </button>
              ) : null}
            </>
          )}
        </div>

        <span className={styles.k} id="k-people">
          People
        </span>
        <div className={styles.v} role="group" aria-labelledby="k-people">
          {members.length === 0 ? <span className={styles.small}>No members yet</span> : null}
          {members.map((m) => {
            const on = task.assigneeIds.includes(m.userId);
            return (
              <button
                key={m.userId}
                type="button"
                className={styles.chip}
                aria-pressed={on}
                disabled={readOnly}
                onClick={() => {
                  const next = on ? task.assigneeIds.filter((x) => x !== m.userId) : [...task.assigneeIds, m.userId];
                  void save({ assigneeIds: next }, 'people');
                }}
              >
                <Avatar name={m.name} color={m.color} />
                {m.name}
              </button>
            );
          })}
        </div>

        <span className={styles.k} id="k-labels">
          Labels
        </span>
        <div className={styles.v} role="group" aria-labelledby="k-labels">
          {labels.length === 0 ? <span className={styles.small}>No labels. Add them in workspace settings.</span> : null}
          {labels.map((l) => {
            const on = task.labelIds.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                className={styles.labelChip}
                aria-pressed={on}
                disabled={readOnly}
                style={{ background: `var(--label-${l.color}-bg)`, color: `var(--label-${l.color}-fg)` }}
                onClick={() => {
                  const next = on ? task.labelIds.filter((x) => x !== l.id) : [...task.labelIds, l.id];
                  void save({ labelIds: next }, 'labels');
                }}
              >
                {on ? '✓ ' : ''}
                {l.name}
              </button>
            );
          })}
        </div>
      </div>

      <section className={styles.section} aria-labelledby="desc-h">
        <h3 id="desc-h">Description {saving === 'description' ? <span className={styles.small}>· Saving…</span> : null}</h3>
        <textarea
          className={styles.textarea}
          aria-labelledby="desc-h"
          value={descDraft}
          disabled={readOnly}
          maxLength={10000}
          onFocus={() => {
              typingSince.current = task.version;
              setDescFocused(true);
            }}
          placeholder={readOnly ? 'No description' : 'Add context, links or next steps'}
          onChange={(e) => setDescDraft(e.target.value)}
          onBlur={() => {
            setDescFocused(false);
            if (descDraft !== task.description) void save({ description: descDraft }, 'description', typingSince.current);
          }}
        />
      </section>

      <section className={styles.section} aria-labelledby="check-h">
        <h3 id="check-h">
          Checklist{task.checklist.length > 0 ? ` · ${task.checklist.filter((c) => c.done).length} of ${task.checklist.length} done` : ''}
        </h3>
        {task.checklist.map((item) => (
          <div key={item.id} className={styles.check}>
            <input
              type="checkbox"
              checked={item.done}
              disabled={readOnly}
              aria-label={`${item.done ? 'Done' : 'Not done'}: ${item.text}`}
              onChange={() => void save({ checklist: task.checklist.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)) }, 'checklist')}
            />
            <span className={`${styles.itemText} ${item.done ? styles.itemDone : ''}`}>{item.text}</span>
            {readOnly ? null : (
              <Button
                variant="ghost"
                size="small"
                aria-label={`Remove “${item.text}”`}
                onClick={() => void save({ checklist: task.checklist.filter((c) => c.id !== item.id) }, 'checklist')}
              >
                <IconClose size={12} />
              </Button>
            )}
          </div>
        ))}
        {!readOnly ? (
          <form
            style={{ display: 'flex', gap: 'var(--s-2)', marginTop: 'var(--s-2)' }}
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const text = checkDraft.trim();
              if (!text) return;
              setCheckDraft('');
              void save({ checklist: [...task.checklist, { id: newId(), text, done: false }] }, 'checklist');
            }}
          >
            <label className="visually-hidden" htmlFor="check-add">
              Add a checklist item
            </label>
            <input
              id="check-add"
              value={checkDraft}
              onChange={(e) => setCheckDraft(e.target.value)}
              placeholder="Add an item"
              maxLength={200}
              className={styles.select}
              style={{ flex: 1, minWidth: 0, minHeight: 32 }}
            />
            <Button type="submit" size="small" disabled={!checkDraft.trim()}>
              Add
            </Button>
          </form>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="comments-h">
        <h3 id="comments-h">Comments{p.comments.length ? ` · ${p.comments.length}` : ''}</h3>
        {!p.detailLoaded ? <Skeleton rows={2} label="Loading comments" /> : null}
        {p.detailLoaded && p.comments.length === 0 ? <p className={styles.small}>No comments yet.</p> : null}
        {p.comments.map((c) => (
          <div key={c.id} className={styles.item}>
            <div className={styles.meta}>
              {nameOf(c.userId)} · {timeAgo(c.createdAt)}
              {c.userId === p.currentUserId || p.isAdmin ? (
                <>
                  {' · '}
                  <button type="button" className={styles.linkBtn} style={{ minHeight: 0, display: 'inline' }} onClick={() => void boardStore.getState().deleteComment(task.id, c.id)}>
                    Delete
                  </button>
                </>
              ) : null}
            </div>
            <p>{c.body}</p>
          </div>
        ))}
        {!readOnly ? (
          <form
            className={styles.commentComposer}
            onSubmit={async (e) => {
              e.preventDefault();
              const body = commentDraft.trim();
              if (!body || postingComment) return;
              setPostingComment(true);
              setCommentError(null);
              setCommentDraft('');
              const out = await boardStore.getState().addComment(task.id, body);
              setPostingComment(false);
              if (!out.ok) {
                setCommentDraft(body);
                setCommentError(`${out.message} Your comment is still in the box.`);
              }
            }}
          >
            <label className="visually-hidden" htmlFor="comment-body">
              Write a comment
            </label>
            <textarea
              id="comment-body"
              className={styles.textarea}
              style={{ minHeight: 72 }}
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  (e.currentTarget.form as HTMLFormElement).requestSubmit();
                }
              }}
              placeholder="Write a comment. Ctrl+Enter posts."
              maxLength={4000}
              aria-invalid={commentError ? true : undefined}
            />
            {commentError ? (
              <p className={styles.error} role="alert">
                {commentError}
              </p>
            ) : null}
            <div>
              <Button type="submit" size="small" variant="primary" busy={postingComment} disabled={!commentDraft.trim()}>
                Post comment
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="act-h">
        <h3 id="act-h">Activity</h3>
        {!p.detailLoaded ? <Skeleton rows={2} label="Loading activity" /> : null}
        {p.detailLoaded && p.activity.length === 0 ? <EmptyState title="No activity yet">Changes to this task will appear here.</EmptyState> : null}
        <ul className={styles.activity}>
          {[...p.activity].reverse().map((a) => (
            <li key={a.id}>
              <span>{describeActivity(a, nameOf, p.lists)}</span>{' '}
              <span className={styles.small}>{timeAgo(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
      <hr className={styles.divider} />
      <p className={styles.small}>
        Created by {nameOf(task.createdBy)} on {formatDayLong(task.createdAt.slice(0, 10))}.
      </p>
    </>
  );
}

function describeActivity(a: Activity, nameOf: (id: string) => string, lists: BodyProps['lists']): string {
  const who = nameOf(a.userId);
  switch (a.kind) {
    case 'created':
      return `${who} created the task`;
    case 'moved': {
      const to = typeof a.data['to'] === 'string' ? lists[a.data['to'] as string]?.name : undefined;
      return to ? `${who} moved it to ${to}` : `${who} moved the task`;
    }
    case 'archived':
      return `${who} archived the task`;
    case 'restored':
      return `${who} restored the task`;
    case 'commented':
      return `${who} commented`;
    case 'edited': {
      const fields = Array.isArray(a.data['fields']) ? (a.data['fields'] as string[]) : [];
      const names = fields.map((f) => FIELD_WORD[f] ?? f).filter(Boolean);
      return names.length ? `${who} changed ${names.join(', ')}` : `${who} edited the task`;
    }
    // The kinds the server writes (docs/API.md, "Activity").
    case 'title':
      return `${who} changed the title`;
    case 'priority':
      return `${who} changed the priority`;
    case 'due':
      return `${who} changed the due date`;
    case 'assignees':
      return `${who} changed the people`;
    case 'labels':
      return `${who} changed the labels`;
    case 'description':
      return `${who} changed the description`;
    case 'checklist': {
      const done = typeof a.data['done'] === 'number' ? a.data['done'] : null;
      const total = typeof a.data['total'] === 'number' ? a.data['total'] : null;
      return done !== null && total !== null ? `${who} checked off ${done} of ${total} checklist items` : `${who} changed the checklist`;
    }
    default:
      return `${who} made a change`;
  }
}

const FIELD_WORD: Record<string, string> = {
  title: 'the title',
  description: 'the description',
  priority: 'the priority',
  dueOn: 'the due date',
  assigneeIds: 'people',
  labelIds: 'labels',
  checklist: 'the checklist',
};

