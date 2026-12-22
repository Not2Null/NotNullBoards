'use client';

// One's own comment, rewritten where it stands. Ctrl/Cmd+Enter saves and Escape gives up. A failure keeps the text,
// and a comment that changed meanwhile shows both versions.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import { saveCommentEdit } from '@/lib/task-comments';
import { useTaskDrafts, type CommentEdit } from '@/lib/task-drafts';
import { toast } from '@/lib/toast-store';
import type { NameOf } from '@/lib/mentions';
import type { Comment } from '@/lib/types';
import { TextConflict } from './Conflict';
import { MentionField, type Mentionable, type MentionHandle } from './MentionField';
import styles from './Comments.module.css';

const MAX = 5000;

type Props = {
  comment: Comment;
  edit: CommentEdit;
  members: Mentionable[];
  nameOf: NameOf;
  taskTitle: string;
  autoFocus: boolean;
  onDone: () => void;
};

export function CommentEditor({ comment, edit, members, nameOf, taskTitle, autoFocus, onDone }: Props) {
  const { t, number } = useT();
  const setEdit = useTaskDrafts((s) => s.setEdit);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<MentionHandle>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const body = edit.text.trim();
  const tooLong = body.length > MAX;
  const current = comment.version ?? 1;

  // Saved after all: the answer got lost and the event arrived.
  const arrived = !busy && current > edit.version && comment.body === body;
  useEffect(() => {
    if (arrived) onDone();
  }, [arrived, onDone]);

  async function send(version: number) {
    if (busy || !body || tooLong) return;
    setBusy(true);
    setError(null);
    const out = await saveCommentEdit(comment.id, version, body);
    setBusy(false);
    if (out.kind === 'saved') return onDone();
    if (out.kind === 'stale') setStale(true);
    else setError(t('task.textKept', { reason: out.message }));
    if (open.current) field.current?.focus();
    else toast(t('task.notSavedText', { title: taskTitle, why: out.kind === 'stale' ? t('task.changedMeanwhile') : out.message }), { tone: 'error', ttlMs: 9000 });
  }

  // Unchanged words are not sent: after a change from elsewhere they would look like a wish to undo it.
  const save = () => (body === edit.was.trim() ? onDone() : void send(edit.version));
  // The person has seen the current version, so this one is written over it.
  const keepMine = () => void send(current);

  return (
    <div
      className={styles.editor}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onDone();
      }}
    >
      <MentionField
        handle={field}
        label={t('task.editCommentField')}
        value={edit.text}
        onChange={(text) => setEdit(comment.id, { ...edit, text })}
        people={members}
        nameOf={nameOf}
        maxLength={MAX}
        autoFocus={autoFocus}
        invalid={!!error || tooLong}
        onSubmit={stale ? keepMine : save}
        onEscape={onDone}
      />
      {tooLong ? (
        <p className={styles.error} role="alert">
          {t('field.TOO_LONG', { max: number(MAX) })}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {stale ? (
        <TextConflict title={t('task.commentConflictTitle')} theirs={comment.body} mine={edit.text} nameOf={nameOf} busy={busy} onKeep={keepMine} onTake={onDone} />
      ) : (
        <div className={styles.buttons}>
          <Button size="small" variant="primary" busy={busy} disabled={!body || tooLong} onClick={save}>
            {t('common.save')}
          </Button>
          <Button size="small" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}
