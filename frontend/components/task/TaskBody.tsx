'use client';

// The task itself, in the order of the specification: title, people and due date, list, priority and labels,
// description, checklist, comments and history.
import { useState } from 'react';
import { boardStore } from '@/lib/board-store';
import { toast } from '@/lib/toast-store';
import { useTaskDrafts } from '@/lib/task-drafts';
import { Button } from '@/components/ui/Button';
import { IconUndo } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import type { NameOf } from '@/lib/mentions';
import type { Activity, Comment, Label, List, Task } from '@/lib/types';
import { Checklist } from './Checklist';
import { Comments } from './Comments';
import { ConflictNotice } from './Conflict';
import { Description } from './Description';
import { Details, type Adding } from './Details';
import { History } from './History';
import type { Mentionable } from './MentionField';
import { TitleField } from './TitleField';
import { useTaskSave } from './useTaskSave';
import styles from './TaskPanel.module.css';

type Props = {
  task: Task;
  canEdit: boolean;
  isAdmin: boolean;
  members: Mentionable[];
  everyone: Mentionable[];
  nameOf: NameOf;
  labels: Label[];
  lists: Record<string, List>;
  comments: Comment[];
  activity: Activity[];
  loaded: boolean;
  currentUserId: string | null;
};

export function TaskBody(p: Props) {
  const { task, canEdit, nameOf } = p;
  const { t } = useT();
  const readOnly = !canEdit || task.archived;
  const save = useTaskSave(task, p.currentUserId, readOnly);
  const [adding, setAdding] = useState<Adding>(null);
  const itemDraft = useTaskDrafts((s) => !!s.texts[`item:${task.id}`]);
  const hasChecklist = task.checklist.length > 0 || itemDraft;

  return (
    <>
      {task.archived ? (
        <div className={styles.notice} role="status">
          <span>{t('task.archivedNotice')}</span>
          {canEdit ? (
            <Button
              size="small"
              onClick={async () => {
                const out = await boardStore.getState().restoreTask(task.id, task.version);
                if (!out.ok) toast(out.message, { tone: 'error' });
                else toast(t('task.restored'));
              }}
            >
              <IconUndo size={14} /> {t('common.restore')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <TitleField task={task} readOnly={readOnly} save={save} />

      {save.conflict && save.mine ? (
        <ConflictNotice task={task} conflict={save.conflict} mine={save.mine} busy={save.resolving} nameOf={nameOf} labels={p.labels} onKeep={() => void save.keepMine()} onTake={save.takeTheirs} />
      ) : null}

      <Details task={task} readOnly={readOnly} save={save} adding={adding} setAdding={setAdding} members={p.members} everyone={p.everyone} labels={p.labels} lists={p.lists} hasChecklist={hasChecklist} />

      <Description task={task} readOnly={readOnly} save={save} members={p.members} everyone={p.everyone} nameOf={nameOf} />

      {hasChecklist || adding === 'checklist' ? <Checklist task={task} readOnly={readOnly} save={save} autoFocus={adding === 'checklist'} /> : null}

      <Comments taskId={task.id} taskTitle={task.title} comments={p.comments} loaded={p.loaded} members={p.members} everyone={p.everyone} nameOf={nameOf} currentUserId={p.currentUserId} isAdmin={p.isAdmin} readOnly={readOnly} />

      <History activity={p.activity} loaded={p.loaded} nameOf={nameOf} lists={p.lists} created={{ by: nameOf(task.createdBy), on: task.createdAt }} />
    </>
  );
}
