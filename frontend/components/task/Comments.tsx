'use client';

// Comments, oldest first. The author can rewrite one; the author and admins can delete it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { boardStore } from '@/lib/board-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import { draftOf, useTaskDrafts } from '@/lib/task-drafts';
import { toast } from '@/lib/toast-store';
import type { NameOf } from '@/lib/mentions';
import { CommentEditor } from './CommentEditor';
import { MentionText } from './MentionText';
import type { Mentionable } from './MentionField';
import type { Comment } from '@/lib/types';
import styles from './Comments.module.css';

type Props = {
  taskId: string;
  taskTitle: string;
  comments: Comment[];
  loaded: boolean;
  members: Mentionable[];
  everyone: Mentionable[];
  nameOf: NameOf;
  currentUserId: string | null;
  isAdmin: boolean;
  readOnly: boolean;
};

export function Comments({ taskId, comments, loaded, currentUserId, isAdmin, readOnly, ...rest }: Props) {
  const { t } = useT();
  const edits = useTaskDrafts((s) => s.edits);

  // Somebody who may delete it did, while it was being rewritten: the words move to the field for a new comment.
  useEffect(() => {
    if (!loaded) return;
    for (const [id, edit] of Object.entries(edits)) {
      if (edit.taskId !== taskId || comments.some((c) => c.id === id)) continue;
      const { set, setEdit } = useTaskDrafts.getState();
      setEdit(id, null);
      if (edit.text.trim() === edit.was.trim()) continue;
      set('comment', taskId, [draftOf('comment', taskId), edit.text].filter(Boolean).join('\n'));
      toast(t('task.commentGoneKept'), { tone: 'error', ttlMs: 9000 });
    }
  }, [edits, comments, loaded, taskId, t]);

  return (
    <section className={styles.section} aria-labelledby="comments-h">
      {/* The focus lands here when a comment is deleted from under it. */}
      <h3 id="comments-h" tabIndex={-1}>
        {comments.length ? t('task.commentsCount', { count: comments.length }) : t('task.comments')}
      </h3>
      {!loaded ? <Skeleton rows={2} label={t('task.loadingComments')} /> : null}
      {loaded && comments.length === 0 ? <p className={styles.none}>{t('task.noComments')}</p> : null}
      {comments.length ? (
        <ol className={styles.list}>
          {comments.map((c) => {
            const settled = !readOnly && !c.id.startsWith('tmp-');
            return (
              <One
                key={c.id}
                {...rest}
                taskId={taskId}
                comment={c}
                canEdit={settled && c.userId === currentUserId}
                canDelete={settled && (c.userId === currentUserId || isAdmin)}
              />
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}

type OneProps = Pick<Props, 'taskId' | 'taskTitle' | 'members' | 'everyone' | 'nameOf'> & { comment: Comment; canEdit: boolean; canDelete: boolean };

function One({ taskId, taskTitle, comment, members, everyone, nameOf, canEdit, canDelete }: OneProps) {
  const tx = useT();
  const { t } = tx;
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  const [whole, setWhole] = useState(false);
  const edit = useTaskDrafts((s) => s.edits[comment.id]);
  const editing = canEdit && !!edit;
  const row = useRef<HTMLLIElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const keep = () => {
    setAsking(false);
    requestAnimationFrame(() => remove.current?.focus());
  };

  /** The editing is over: the focus goes back to Edit, unless the person has gone elsewhere. */
  const done = useCallback(() => {
    const here = !document.activeElement || document.activeElement === document.body || !!row.current?.contains(document.activeElement);
    useTaskDrafts.getState().setEdit(comment.id, null);
    setAsked(false);
    if (here) requestAnimationFrame(() => change.current?.focus());
  }, [comment.id]);

  const author = everyone.find((m) => m.userId === comment.userId);
  const name = author?.name ?? t('task.someone');
  const format = new Intl.DateTimeFormat(tx.locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const full = format.format(new Date(comment.createdAt));
  const editedFull = comment.editedAt ? t('task.editedOn', { time: format.format(new Date(comment.editedAt)) }) : '';
  const sending = comment.id.startsWith('tmp-');

  return (
    <li ref={row} className={styles.comment}>
      <span aria-hidden="true">
        <Avatar name={name} color={author?.color ?? 'var(--ink-3)'} />
      </span>
      <div className={styles.main}>
        <div className={styles.meta}>
          <bdi className={styles.name}>{name}</bdi>
          {sending ? (
            <span role="status">{t('task.sending')}</span>
          ) : (
            // Short by default; the full date is one tap or a hover away.
            <button type="button" className={styles.time} title={full} aria-pressed={whole} onClick={() => setWhole((now) => !now)}>
              <time dateTime={comment.createdAt}>{whole ? full : tx.ago(comment.createdAt)}</time>
            </button>
          )}
          {comment.editedAt ? (
            <>
              <button type="button" className={styles.time} title={editedFull} aria-describedby={`edited-${comment.id}`} aria-pressed={whole} onClick={() => setWhole((now) => !now)}>
                {whole ? editedFull : t('task.edited')}
              </button>
              <span id={`edited-${comment.id}`} hidden>
                {editedFull}
              </span>
            </>
          ) : null}
          {!editing && !asking && (canEdit || canDelete) ? (
            <span className={styles.acts}>
              {canEdit ? (
                <button
                  ref={change}
                  type="button"
                  className={styles.act}
                  aria-label={t('task.editComment')}
                  onClick={() => {
                    setAsked(true);
                    useTaskDrafts.getState().setEdit(comment.id, { taskId, text: comment.body, version: comment.version ?? 1, was: comment.body });
                  }}
                >
                  {t('task.edit')}
                </button>
              ) : null}
              {canDelete ? (
                <button ref={remove} type="button" className={styles.act} aria-label={t('task.deleteComment', { name })} onClick={() => setAsking(true)}>
                  {t('common.delete')}
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
        {editing ? (
          <CommentEditor comment={comment} edit={edit} members={members} nameOf={nameOf} taskTitle={taskTitle} autoFocus={asked} onDone={done} />
        ) : (
          <p className={styles.body} dir="auto">
            <MentionText text={comment.body} people={everyone} />
          </p>
        )}
        {asking ? (
          <div
            className={styles.ask}
            role="group"
            aria-label={t('task.confirmDelete')}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              e.stopPropagation();
              keep();
            }}
          >
            <span>{t('task.confirmDelete')}</span>
            <Button
              size="small"
              variant="danger"
              onClick={() => {
                document.getElementById('comments-h')?.focus({ preventScroll: true });
                void boardStore.getState().deleteComment(taskId, comment.id);
              }}
            >
              {t('common.delete')}
            </Button>
            <Button size="small" autoFocus onClick={keep}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
