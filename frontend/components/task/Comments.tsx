'use client';

// Comments, oldest first. There is no way to edit one in the API, so one can only be written or deleted.
import { useRef, useState } from 'react';
import { boardStore } from '@/lib/board-store';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import { MentionText } from './MentionText';
import type { Mentionable } from './MentionField';
import type { Comment } from '@/lib/types';
import styles from './Comments.module.css';

type Props = {
  taskId: string;
  comments: Comment[];
  loaded: boolean;
  everyone: Mentionable[];
  currentUserId: string | null;
  isAdmin: boolean;
  readOnly: boolean;
};

export function Comments({ taskId, comments, loaded, everyone, currentUserId, isAdmin, readOnly }: Props) {
  const { t } = useT();
  return (
    <section className={styles.section} aria-labelledby="comments-h">
      {/* The focus lands here when a comment is deleted from under it. */}
      <h3 id="comments-h" tabIndex={-1}>{comments.length ? t('task.commentsCount', { count: comments.length }) : t('task.comments')}</h3>
      {!loaded ? <Skeleton rows={2} label={t('task.loadingComments')} /> : null}
      {loaded && comments.length === 0 ? <p className={styles.none}>{t('task.noComments')}</p> : null}
      {comments.length ? (
        <ol className={styles.list}>
          {comments.map((c) => (
            <One
              key={c.id}
              taskId={taskId}
              comment={c}
              everyone={everyone}
              canDelete={!readOnly && !c.id.startsWith('tmp-') && (c.userId === currentUserId || isAdmin)}
            />
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function One({ taskId, comment, everyone, canDelete }: { taskId: string; comment: Comment; everyone: Mentionable[]; canDelete: boolean }) {
  const tx = useT();
  const { t } = tx;
  const [asking, setAsking] = useState(false);
  const [whole, setWhole] = useState(false);
  const remove = useRef<HTMLButtonElement>(null);
  const keep = () => {
    setAsking(false);
    requestAnimationFrame(() => remove.current?.focus());
  };
  const author = everyone.find((m) => m.userId === comment.userId);
  const name = author?.name ?? t('task.someone');
  const full = new Intl.DateTimeFormat(tx.locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(comment.createdAt));
  const sending = comment.id.startsWith('tmp-');

  return (
    <li className={styles.comment}>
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
          {canDelete && !asking ? (
            <button ref={remove} type="button" className={styles.delete} aria-label={t('task.deleteComment', { name })} onClick={() => setAsking(true)}>
              {t('common.delete')}
            </button>
          ) : null}
        </div>
        <p className={styles.body} dir="auto">
          <MentionText text={comment.body} people={everyone} />
        </p>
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
