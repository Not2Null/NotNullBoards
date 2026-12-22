'use client';

// The description: as people read it, with names and links, and as a plain field while it is being written.
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import { FieldState } from './FieldState';
import { MentionField, type Mentionable } from './MentionField';
import { MentionText } from './MentionText';
import { Unsaved } from './Unsaved';
import type { TaskSave } from './useTaskSave';
import type { NameOf } from '@/lib/mentions';
import type { Task } from '@/lib/types';
import styles from './Description.module.css';

const MAX = 10000;

type Props = { task: Task; readOnly: boolean; save: TaskSave; members: Mentionable[]; everyone: Mentionable[]; nameOf: NameOf };

export function Description({ task, readOnly, save, members, everyone, nameOf }: Props) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const text = save.drafts.description?.text ?? task.description;
  const asField = !readOnly && (editing || save.unsaved('description') || !task.description);
  const failed = save.failedText.description;

  const commit = () => {
    setFocused(false);
    setEditing(false);
    save.commit('description');
  };

  return (
    <section className={styles.section} aria-labelledby="desc-h">
      <div className={styles.head}>
        <h3 id="desc-h">{t('task.description')}</h3>
        <FieldState status={save.status.description} />
        {!asField && !readOnly ? (
          <Button variant="ghost" size="small" className={styles.edit} aria-label={t('task.editDescription')} onClick={() => setEditing(true)}>
            {t('task.edit')}
          </Button>
        ) : null}
      </div>
      {asField ? (
        <MentionField
          label={t('task.description')}
          value={text}
          onChange={(value) => save.type('description', value)}
          people={members}
          nameOf={nameOf}
          placeholder={t('task.descriptionPlaceholder')}
          maxLength={MAX}
          rows={2}
          autoFocus={editing}
          invalid={!!failed}
          onFocus={() => {
            setFocused(true);
            setEditing(true);
          }}
          onBlur={(e) => (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-unsaved]') ? setFocused(false) : commit())}
          onSubmit={commit}
        />
      ) : text ? (
        // A click on the words starts writing, as a click on the title does; the Edit button does it for the keyboard.
        <div
          className={`${styles.text} ${readOnly ? '' : styles.editable}`}
          dir="auto"
          onClick={(e) => {
            if (!readOnly && !(e.target as Element).closest('a') && !window.getSelection()?.toString()) setEditing(true);
          }}
        >
          <MentionText text={text} people={everyone} />
        </div>
      ) : (
        <p className={styles.none}>{t('task.noDescription')}</p>
      )}
      {save.unsaved('description') && !save.inConflict('description') && (failed || !focused) ? (
        <Unsaved message={readOnly ? t('task.unsavedReadOnly') : failed ?? t('task.unsaved')} failed={!!failed} onSave={readOnly ? undefined : commit} onDiscard={() => save.discard('description')} />
      ) : null}
    </section>
  );
}
