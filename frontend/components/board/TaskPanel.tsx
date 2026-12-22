'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveSearchParams } from '@/lib/url-filters';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { boardStore, useBoard, type Draft, type TextField } from '@/lib/board-store';
import { listsInOrder, mergeChecklist, tasksInList } from '@/lib/board-core';
import { newId } from '@/lib/ids';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import type { Translator } from '@/lib/i18n/core';
import { useT } from '@/components/i18n/LocaleProvider';
import type { Activity, Comment, Label, Member, Priority, Task } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { IconArchive, IconChevronLeft, IconClose, IconUndo } from '@/components/ui/icons';
import { PRIORITY_ORDER } from './labels';
import styles from './TaskPanel.module.css';
import { PriorityMark } from './task-bits';

type Props = { taskId: string; workspaceId: string; boardId: string };
/** What this person wanted (`patch`) and what those fields were when they changed them (`base`). */
type Conflict = { patch: Partial<Task>; base: Partial<Task> };
type Drafts = Partial<Record<TextField, Draft>>;

const NO_DRAFTS: Drafts = {};
const TEXT_FIELDS: TextField[] = ['title', 'description'];
const pick = (task: Task, patch: Partial<Task>) => Object.fromEntries(Object.keys(patch).map((k) => [k, task[k as keyof Task]])) as Partial<Task>;
const without = <T extends object>(record: T, keys: string[]) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k))) as T;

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
  const { t } = useT();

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
        <Link href={boardUrl} scroll={false} className={styles.back} aria-label={t('task.back')}>
          <IconChevronLeft size={16} />
          <span>{t('task.backShort')}</span>
        </Link>
        <span className={styles.crumb}>
          {task ? (
            <>
              {task.archived ? `${t('task.archived')} · ` : null}
              {listName ? <><bdi>{listName}</bdi> · </> : null}
              <bdi dir="ltr">#{task.number}</bdi>
            </>
          ) : (
            t('task.untitled')
          )}
        </span>
        {task && canEdit && !task.archived ? <ArchiveButton taskId={task.id} onDone={close} /> : null}
        <Button variant="ghost" size="small" icon aria-label={t('task.close')} onClick={close}>
          <IconClose />
        </Button>
      </div>

      {!task && detail?.error ? (
        <div style={{ padding: 'var(--s-6)' }}>
          <ErrorState title={t('task.cantOpenTitle')} message={t('task.cantOpenBody', { reason: detail.error })} onRetry={() => void boardStore.getState().loadDetail(taskId)} />
          <div style={{ marginTop: 'var(--s-3)' }}>
            <Button onClick={close}>{t('task.back')}</Button>
          </div>
        </div>
      ) : !task ? (
        <div style={{ padding: 'var(--s-6)' }}>
          <Skeleton rows={4} label={t('task.loading')} />
        </div>
      ) : (
        <div className={styles.body}>
          <TaskBody
            key={task.id}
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
  const { t } = useT();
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
      <IconArchive size={14} /> {t('task.archiveButton')}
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
  const tx = useT();
  const { t } = tx;
  const readOnly = !canEdit || task.archived;
  const drafts: Drafts = useBoard((s) => s.drafts[task.id]) ?? NO_DRAFTS;
  const setDraft = useBoard((s) => s.setDraft);
  const [editingTitle, setEditingTitle] = useState(false);
  const [focused, setFocused] = useState<TextField | null>(null);
  const [failed, setFailed] = useState<Partial<Record<TextField, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [saving, setSaving] = useState<string[]>([]);
  const [due, setDue] = useState<string | null>(null);
  const [dueError, setDueError] = useState<string | null>(null);
  const [checkDraft, setCheckDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const sending = useRef<Partial<Record<TextField, string>>>({});
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // While a save runs the task already shows the text, so a difference means: typed, but not saved.
  const unsaved = (field: TextField) => drafts[field] !== undefined && drafts[field].text !== task[field];
  const inConflict = (field: TextField) => conflict !== null && field in conflict.patch;

  // The text is saved after all, for example because the event came after the answer got lost.
  useEffect(() => {
    for (const f of TEXT_FIELDS) if (drafts[f] && drafts[f].text === task[f] && sending.current[f] === undefined) setDraft(task.id, f, null);
  }, [drafts, task, setDraft]);

  async function save(patch: Partial<Task>, field: string, seen?: number) {
    const texts = TEXT_FIELDS.filter((f) => f in patch);
    const base = pick(task, patch);
    for (const f of texts) sending.current[f] = patch[f];
    setError(null);
    setFailed((now) => without(now, texts));
    setSaving((now) => [...now, field]);
    const r = await boardStore.getState().saveTask(task.id, patch, seen);
    setSaving((now) => now.filter((x, i) => i !== now.indexOf(field)));
    for (const f of texts) {
      if (sending.current[f] === patch[f]) delete sending.current[f];
      const now = boardStore.getState().drafts[task.id]?.[f];
      // What was typed since then builds on the text that is saved now.
      if (r.kind === 'saved' && now) setDraft(task.id, f, now.text === patch[f] ? null : { text: now.text, seen: r.task.version });
    }
    if (r.kind === 'saved') {
      // Ticking another item doesn't settle a checklist conflict; choosing again does settle the others.
      setConflict((now) => {
        if (!now || field === 'conflict') return null;
        const rest = without(now.patch, Object.keys(patch).filter((k) => k !== 'checklist'));
        return Object.keys(rest).length ? { ...now, patch: rest } : null;
      });
    } else if (r.kind === 'conflict') {
      setConflict((now) => {
        if (!now || field === 'conflict') return { patch, base };
        const both = { patch: { ...now.patch, ...patch }, base: { ...base, ...now.base } };
        if (now.patch.checklist && patch.checklist) both.patch.checklist = mergeChecklist(base.checklist ?? [], patch.checklist, now.patch.checklist);
        return both;
      });
    } else if (texts.length && field !== 'conflict') {
      setFailed((now) => ({ ...now, ...Object.fromEntries(texts.map((f) => [f, t('task.textKept', { reason: r.message })])) }));
    } else {
      setError(r.message);
    }
    if (r.kind !== 'saved' && !open.current && boardStore.getState().userId === p.currentUserId) {
      const why = r.kind === 'conflict' ? t('task.changedMeanwhile') : r.message;
      toast(t(texts.length ? 'task.notSavedText' : 'task.notSaved', { title: task.title, why }), { tone: 'error', ttlMs: 9000 });
    }
    return r;
  }

  function type(field: TextField, text: string) {
    // The version from when the typing began: a change by somebody else after it must not be overwritten without a word.
    setDraft(task.id, field, { text, seen: drafts[field]?.seen ?? task.version });
  }

  function discard(field: TextField) {
    setDraft(task.id, field, null);
    setFailed((now) => without(now, [field]));
  }

  function commit(field: TextField) {
    setFocused(null);
    if (field === 'title') setEditingTitle(false);
    const draft = boardStore.getState().drafts[task.id]?.[field];
    if (!draft || readOnly || inConflict(field)) return;
    const text = field === 'title' ? draft.text.trim() : draft.text;
    if (sending.current[field] === text) return;
    if (field === 'title' && !text) {
      setFailed((now) => ({ ...now, title: t('task.needsTitle') }));
      return;
    }
    if (text === task[field]) return discard(field);
    setDraft(task.id, field, { ...draft, text });
    void save({ [field]: text }, field, draft.seen);
  }

  /** Leaving the field saves it, unless the person is on the way to the buttons that decide about the text. */
  function onBlurText(field: TextField, to: EventTarget | null) {
    if (to instanceof Element && to.closest('[data-unsaved]')) setFocused(null);
    else commit(field);
  }

  function onTitleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit('title');
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (inConflict('title')) return;
      discard('title');
      setEditingTitle(false);
    }
  }

  /** My side of the conflict: the text as it is typed now, and my checklist change on top of their list. */
  function mySide(c: Conflict): Partial<Task> {
    const mine = { ...c.patch };
    if (mine.title !== undefined) mine.title = drafts.title?.text.trim() || mine.title;
    if (mine.description !== undefined) mine.description = drafts.description?.text ?? mine.description;
    if (mine.checklist) mine.checklist = mergeChecklist(c.base.checklist ?? [], mine.checklist, task.checklist);
    return mine;
  }

  function keepMine(c: Conflict) {
    const mine = mySide(c);
    for (const f of TEXT_FIELDS) if (mine[f] !== undefined) setDraft(task.id, f, { text: mine[f], seen: task.version });
    void save(mine, 'conflict', task.version);
  }

  function takeTheirs(c: Conflict) {
    for (const f of TEXT_FIELDS) if (f in c.patch) discard(f);
    setConflict(null);
  }

  function changeDue(value: string) {
    setDueError(null);
    // Typing a year goes through 0002, 0020 and 0202. The server takes 2000 to 2099.
    if (!/^20\d\d-/.test(value)) return setDue(value);
    setDue(null);
    if (value !== task.dueOn) void save({ dueOn: value }, 'due');
  }

  function leaveDue(input: HTMLInputElement) {
    const partial = input.validity.badInput;
    if (due === null && !partial) return;
    setDue(null);
    if (due === '' && !partial) {
      if (task.dueOn) void save({ dueOn: null }, 'due');
      return;
    }
    input.value = task.dueOn ?? '';
    setDueError(t('task.badDate'));
  }

  const nameOf = (id: string) => members.find((m) => m.userId === id)?.name ?? t('task.someone');
  const labelOf = (id: string) => labels.find((l) => l.id === id)?.name ?? t('task.deletedLabel');
  const unsavedNote = (field: TextField) =>
    unsaved(field) && !inConflict(field) && (failed[field] || focused !== field) ? (
      <Unsaved
        message={readOnly ? t('task.unsavedReadOnly') : failed[field] ?? t('task.unsaved')}
        failed={!!failed[field]}
        onSave={readOnly ? undefined : () => commit(field)}
        onDiscard={() => discard(field)}
      />
    ) : null;
  const lastInTarget = (listId: string) => tasksInList(boardStore.getState(), listId).filter((t) => t.id !== task.id).at(-1)?.id ?? null;

  return (
    <>
      <div>
        {task.archived ? (
          <div className={styles.notice} role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s-2)', marginBottom: 'var(--s-3)' }}>
            <span>{t('task.archivedNotice')}</span>
            {canEdit ? (
              <Button size="small" onClick={async () => {
                const out = await boardStore.getState().restoreTask(task.id, task.version);
                if (!out.ok) toast(out.message, { tone: 'error' });
                else toast(t('task.restored'));
              }}>
                <IconUndo size={14} /> {t('common.restore')}
              </Button>
            ) : null}
          </div>
        ) : null}
        <span className="visually-hidden">{t('task.number', { number: task.number })}</span>
        {unsaved('title') || (editingTitle && !readOnly) ? (
          <>
            <input
              id="task-title"
              className={styles.titleInput}
              dir="auto"
              value={drafts.title?.text ?? task.title}
              readOnly={readOnly}
              onChange={(e) => type('title', e.target.value)}
              onKeyDown={onTitleKey}
              onFocus={() => setFocused('title')}
              onBlur={(e) => onBlurText('title', e.relatedTarget)}
              aria-label={t('task.titleField')}
              aria-invalid={failed.title ? true : undefined}
              maxLength={255}
              autoFocus={editingTitle}
            />
            {unsavedNote('title')}
          </>
        ) : (
          <h2 id="task-title" tabIndex={-1} className={styles.heading} dir="auto">
            {readOnly ? (
              task.title
            ) : (
              <button type="button" className={styles.title} onClick={() => setEditingTitle(true)} aria-label={t('task.editTitle', { title: task.title })}>
                {task.title}
              </button>
            )}
          </h2>
        )}
      </div>

      {conflict ? (
        <div className={styles.conflict} role="alert">
          <strong>{t('task.conflictTitle')}</strong>
          <span>
            {t('task.conflictFields', { fields: tx.list(Object.keys(conflict.patch).map((f) => fieldWord(tx, f))) })}{' '}
            {TEXT_FIELDS.some((f) => f in conflict.patch) ? t('task.conflictTextKept') : t('task.conflictUnsaved')}
          </span>
          {Object.entries(mySide(conflict)).map(([f, mine]) => (
            <dl key={f} className={styles.versions}>
              <dt>{f === 'checklist' ? t('task.theirList') : t('task.theirs')}</dt>
              <dd tabIndex={0} dir="auto">{valueText(tx, f, task[f as keyof Task], nameOf, labelOf)}</dd>
              <dt>{f === 'checklist' ? t('task.yourList') : t('task.yours')}</dt>
              <dd tabIndex={0} dir="auto">{valueText(tx, f, mine, nameOf, labelOf)}</dd>
            </dl>
          ))}
          <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <Button size="small" variant="primary" busy={saving.includes('conflict')} onClick={() => keepMine(conflict)}>
              {t('task.keepMine')}
            </Button>
            <Button size="small" onClick={() => takeTheirs(conflict)}>
              {t('task.useTheirs')}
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
          {t('task.list')}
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
          {t('task.priority')}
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
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className={styles.k} id="k-due">
          {t('task.due')}
        </span>
        <div className={styles.v}>
          {readOnly ? (
            <span>{task.dueOn ? tx.longDay(task.dueOn) : t('task.noDate')}</span>
          ) : (
            <>
              <input
                type="date"
                aria-labelledby="k-due"
                className={styles.date}
                value={due ?? task.dueOn ?? ''}
                onChange={(e) => changeDue(e.target.value)}
                onBlur={(e) => leaveDue(e.target)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') leaveDue(e.currentTarget);
                }}
                aria-describedby={dueError ? 'due-err' : undefined}
              />
              {task.dueOn ? (
                <button type="button" className={styles.linkBtn} onClick={() => void save({ dueOn: null }, 'due')}>
                  {t('task.clearDate')}
                </button>
              ) : null}
              {dueError ? (
                <p id="due-err" className={styles.error} role="alert">
                  {dueError}
                </p>
              ) : null}
            </>
          )}
        </div>

        <span className={styles.k} id="k-people">
          {t('task.people')}
        </span>
        <div className={styles.v} role="group" aria-labelledby="k-people">
          {members.length === 0 ? <span className={styles.small}>{t('task.noMembers')}</span> : null}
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
                <bdi>{m.name}</bdi>
              </button>
            );
          })}
        </div>

        <span className={styles.k} id="k-labels">
          {t('task.labels')}
        </span>
        <div className={styles.v} role="group" aria-labelledby="k-labels">
          {labels.length === 0 ? <span className={styles.small}>{t('task.noLabels')}</span> : null}
          {labels.map((l) => {
            const on = task.labelIds.includes(l.id);
            return (
              <Chip
                key={l.id}
                colour={l.color}
                pressed={on}
                disabled={readOnly}
                onClick={() => {
                  const next = on ? task.labelIds.filter((x) => x !== l.id) : [...task.labelIds, l.id];
                  void save({ labelIds: next }, 'labels');
                }}
              >
                {l.name}
              </Chip>
            );
          })}
        </div>
      </div>

      <section className={styles.section} aria-labelledby="desc-h">
        <h3 id="desc-h">{t('task.description')} {saving.includes('description') ? <span className={styles.small}>· {t('common.saving')}</span> : null}</h3>
        <textarea
          className={styles.textarea}
          aria-labelledby="desc-h"
          dir={(drafts.description?.text ?? task.description) ? 'auto' : undefined}
          value={drafts.description?.text ?? task.description}
          readOnly={readOnly}
          data-esc-closes={readOnly ? 'yes' : undefined}
          maxLength={10000}
          placeholder={t(readOnly ? 'task.noDescription' : 'task.descriptionPlaceholder')}
          aria-invalid={failed.description ? true : undefined}
          onFocus={() => setFocused('description')}
          onChange={(e) => type('description', e.target.value)}
          onBlur={(e) => onBlurText('description', e.relatedTarget)}
        />
        {unsavedNote('description')}
      </section>

      <section className={styles.section} aria-labelledby="check-h">
        <h3 id="check-h">
          {task.checklist.length > 0 ? t('task.checklistProgress', { done: task.checklist.filter((c) => c.done).length, total: task.checklist.length }) : t('task.checklist')}
        </h3>
        {task.checklist.map((item) => (
          <div key={item.id} className={styles.check}>
            <input
              type="checkbox"
              checked={item.done}
              disabled={readOnly}
              aria-label={t(item.done ? 'task.itemDone' : 'task.itemNotDone', { text: item.text })}
              onChange={() => void save({ checklist: task.checklist.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c)) }, 'checklist')}
            />
            <span className={`${styles.itemText} ${item.done ? styles.itemDone : ''}`} dir="auto">{item.text}</span>
            {readOnly ? null : (
              <Button
                variant="ghost"
                size="small"
                aria-label={t('task.removeItem', { text: item.text })}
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
              {t('task.addItemLabel')}
            </label>
            <input
              id="check-add"
              dir={checkDraft ? 'auto' : undefined}
              value={checkDraft}
              onChange={(e) => setCheckDraft(e.target.value)}
              placeholder={t('task.addItemPlaceholder')}
              maxLength={200}
              className={styles.select}
              style={{ flex: 1, minWidth: 0, minHeight: 32 }}
            />
            <Button type="submit" size="small" disabled={!checkDraft.trim()}>
              {t('common.add')}
            </Button>
          </form>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="comments-h">
        <h3 id="comments-h">{p.comments.length ? t('task.commentsCount', { count: p.comments.length }) : t('task.comments')}</h3>
        {!p.detailLoaded ? <Skeleton rows={2} label={t('task.loadingComments')} /> : null}
        {p.detailLoaded && p.comments.length === 0 ? <p className={styles.small}>{t('task.noComments')}</p> : null}
        {p.comments.map((c) => (
          <div key={c.id} className={styles.item}>
            <div className={styles.meta}>
              <bdi>{nameOf(c.userId)}</bdi> · {tx.ago(c.createdAt)}
              {c.userId === p.currentUserId || p.isAdmin ? (
                <>
                  {' · '}
                  <button type="button" className={styles.linkBtn} style={{ minHeight: 0, display: 'inline' }} onClick={() => void boardStore.getState().deleteComment(task.id, c.id)}>
                    {t('common.delete')}
                  </button>
                </>
              ) : null}
            </div>
            <p dir="auto">{c.body}</p>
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
                setCommentError(t('task.commentKept', { reason: out.message }));
              }
            }}
          >
            <label className="visually-hidden" htmlFor="comment-body">
              {t('task.writeComment')}
            </label>
            <textarea
              id="comment-body"
              dir={commentDraft ? 'auto' : undefined}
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
              placeholder={t('task.commentPlaceholder')}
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
                {t('task.post')}
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="act-h">
        <h3 id="act-h">{t('task.activity')}</h3>
        {!p.detailLoaded ? <Skeleton rows={2} label={t('task.loadingActivity')} /> : null}
        {p.detailLoaded && p.activity.length === 0 ? <EmptyState title={t('task.noActivity')}>{t('task.noActivityBody')}</EmptyState> : null}
        <ul className={styles.activity}>
          {[...p.activity].reverse().map((a) => (
            <li key={a.id}>
              <span>{describeActivity(tx, a, nameOf, p.lists)}</span>{' '}
              <span className={styles.small}>{tx.ago(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
      <hr className={styles.divider} />
      <p className={styles.small}>
        {t('task.createdBy', { name: nameOf(task.createdBy), date: tx.longDay(task.createdAt.slice(0, 10)) })}
      </p>
    </>
  );
}

/** Text that is typed but not saved, and what to do with it. */
function Unsaved({ message, failed, onSave, onDiscard }: { message: string; failed: boolean; onSave?: () => void; onDiscard: () => void }) {
  const { t } = useT();
  return (
    // Pressing a button here must not count as leaving the field, which would save the text first.
    <div className={styles.unsaved} data-unsaved onMouseDown={(e) => e.preventDefault()}>
      <p className={failed ? styles.error : styles.small} role={failed ? 'alert' : undefined}>
        {message}
      </p>
      {onSave ? (
        <Button size="small" onClick={onSave}>
          {t('task.saveAgain')}
        </Button>
      ) : null}
      <Button size="small" variant="ghost" onClick={onDiscard}>
        {t('task.discard')}
      </Button>
    </div>
  );
}

/** One side of a conflict, as people read it. */
function valueText(tx: Translator, field: string, value: unknown, nameOf: (id: string) => string, labelOf: (id: string) => string): string {
  if (field === 'priority') return tx.t(`priority.${value as Priority}`);
  if (field === 'dueOn') return value ? tx.longDay(value as string) : tx.t('task.noDate');
  if (field === 'assigneeIds') return tx.list((value as string[]).map(nameOf)) || tx.t('task.nobody');
  if (field === 'labelIds') return tx.list((value as string[]).map(labelOf)) || tx.t('task.noneLabels');
  if (field === 'checklist') return (value as Task['checklist']).map((c) => `${c.done ? '☑' : '☐'} ${c.text}`).join('\n') || tx.t('task.noItems');
  return (value as string) || tx.t('task.emptyValue');
}

const FIELDS = ['title', 'description', 'priority', 'dueOn', 'assigneeIds', 'labelIds', 'checklist'] as const;
const isField = (field: string): field is (typeof FIELDS)[number] => (FIELDS as readonly string[]).includes(field);
/** A field of a task inside a sentence: “the due date”. */
const fieldWord = (tx: Translator, field: string) => (isField(field) ? tx.t(`taskField.${field}`) : field);

function describeActivity(tx: Translator, a: Activity, nameOf: (id: string) => string, lists: BodyProps['lists']): string {
  const name = nameOf(a.userId);
  switch (a.kind) {
    case 'created':
      return tx.t('activity.created', { name });
    case 'moved': {
      const to = typeof a.data['to'] === 'string' ? lists[a.data['to'] as string]?.name : undefined;
      return to ? tx.t('activity.movedTo', { name, list: to }) : tx.t('activity.moved', { name });
    }
    case 'archived':
      return tx.t('activity.archived', { name });
    case 'restored':
      return tx.t('activity.restored', { name });
    case 'commented':
      return tx.t('activity.commented', { name });
    case 'edited': {
      const fields = Array.isArray(a.data['fields']) ? (a.data['fields'] as string[]) : [];
      const names = fields.filter(isField).map((f) => fieldWord(tx, f));
      return names.length ? tx.t('activity.changedFields', { name, fields: tx.list(names) }) : tx.t('activity.edited', { name });
    }
    // The kinds the server writes (docs/API.md, "Activity").
    case 'title':
    case 'priority':
    case 'due':
    case 'assignees':
    case 'labels':
    case 'description':
      return tx.t(`activity.${a.kind as 'title'}`, { name });
    case 'checklist': {
      const done = typeof a.data['done'] === 'number' ? a.data['done'] : null;
      const total = typeof a.data['total'] === 'number' ? a.data['total'] : null;
      return done !== null && total !== null ? tx.t('activity.checked', { name, done, total }) : tx.t('activity.checklist', { name });
    }
    default:
      return tx.t('activity.other', { name });
  }
}
