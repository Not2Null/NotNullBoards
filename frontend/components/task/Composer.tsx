'use client';

// The comment field, docked at the bottom of the panel. What is typed stays when the task is closed or sending fails.
import { useRef, useState } from 'react';
import { boardStore } from '@/lib/board-store';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import { draftOf, useTaskDrafts } from '@/lib/task-drafts';
import type { NameOf } from '@/lib/mentions';
import { MentionField, type Mentionable, type MentionHandle } from './MentionField';
import styles from './Composer.module.css';

const MAX = 5000;

export function Composer({ taskId, members, nameOf, ready }: { taskId: string; members: Mentionable[]; nameOf: NameOf; ready: boolean }) {
  const { t, number } = useT();
  const draft = useTaskDrafts((s) => s.texts[`comment:${taskId}`] ?? '');
  const set = useTaskDrafts((s) => s.set);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const field = useRef<MentionHandle>(null);
  const body = draft.trim();
  const tooLong = body.length > MAX;

  async function send() {
    if (!body || sending || tooLong || !ready) return;
    setSending(true);
    setError(null);
    set('comment', taskId, '');
    const out = await boardStore.getState().addComment(taskId, body);
    setSending(false);
    if (!out.ok) {
      // Ahead of anything typed since.
      set('comment', taskId, [body, draftOf('comment', taskId)].filter(Boolean).join('\n'));
      setError(t('task.commentKept', { reason: out.message }));
    }
  }

  return (
    <form
      className={styles.composer}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {tooLong ? (
        <p className={styles.error} role="alert">
          {t('field.TOO_LONG', { max: number(MAX) })}
        </p>
      ) : null}
      <div className={styles.row}>
        <div className={styles.field}>
          <MentionField
            handle={field}
            label={t('task.writeComment')}
            id="comment-body"
            value={draft}
            onChange={(value) => set('comment', taskId, value)}
            people={members}
            nameOf={nameOf}
            above
            placeholder={t('task.commentPlaceholder')}
            maxLength={MAX}
            className={styles.box}
            invalid={!!error || tooLong}
            onSubmit={() => void send()}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </div>
        <button type="button" className={styles.at} aria-label={t('task.mention')} title={t('task.mention')} onPointerDown={(e) => e.preventDefault()} onClick={() => field.current?.mention()}>
          @
        </button>
        {/* The field keeps the focus: losing it takes the hint away, and the button moves from under the pointer. */}
        <Button type="submit" variant="primary" onPointerDown={(e) => e.preventDefault()} busy={sending} disabled={!body || tooLong || !ready} aria-label={t('task.post')}>
          {t('task.postShort')}
        </Button>
      </div>
      {focused ? <p className={styles.hint}>{t('task.sendHint')}</p> : null}
    </form>
  );
}
