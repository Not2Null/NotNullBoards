'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import { FieldState } from './FieldState';
import { Unsaved } from './Unsaved';
import type { TaskSave } from './useTaskSave';
import type { Task } from '@/lib/types';
import styles from './TitleField.module.css';

export function TitleField({ task, readOnly, save }: { task: Task; readOnly: boolean; save: TaskSave }) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const text = save.drafts.title?.text ?? task.title;
  const asField = save.unsaved('title') || (editing && !readOnly);
  const failed = save.failedText.title;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [text, asField]);

  const commit = () => {
    setFocused(false);
    setEditing(false);
    save.commit('title');
  };

  return (
    <div className={styles.wrap}>
      <span className="visually-hidden">{t('task.number', { number: task.number })}</span>
      {asField ? (
        <textarea
          ref={box}
          id="task-title"
          className={styles.input}
          dir="auto"
          rows={1}
          value={text}
          readOnly={readOnly}
          onChange={(e) => save.type('title', e.target.value.replace(/[\r\n]+/g, ' '))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              if (save.inConflict('title')) return;
              save.discard('title');
              setEditing(false);
            }
          }}
          onFocus={(e) => {
            setFocused(true);
            e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length);
          }}
          // Leaving the field saves it, unless the person is on the way to the buttons that decide about the text.
          onBlur={(e) => (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-unsaved]') ? setFocused(false) : commit())}
          aria-label={t('task.titleField')}
          aria-invalid={failed ? true : undefined}
          maxLength={255}
          autoFocus={editing}
        />
      ) : (
        <h2 id="task-title" tabIndex={-1} className={styles.heading} dir="auto">
          {readOnly ? (
            <span className={styles.plain}>{task.title}</span>
          ) : (
            <button type="button" className={styles.title} onClick={() => setEditing(true)} aria-label={t('task.editTitle', { title: task.title })}>
              {task.title}
            </button>
          )}
        </h2>
      )}
      <div className={styles.state}>
        <FieldState status={save.status.title} />
      </div>
      {save.unsaved('title') && !save.inConflict('title') && (failed || !focused) ? (
        <Unsaved message={readOnly ? t('task.unsavedReadOnly') : failed ?? t('task.unsaved')} failed={!!failed} onSave={readOnly ? undefined : commit} onDiscard={() => save.discard('title')} />
      ) : null}
    </div>
  );
}
