'use client';

import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { AvatarStack } from '@/components/ui/Avatar';
import { LabelChip } from '@/components/ui/LabelChip';
import type { Label, Member, Task } from '@/lib/types';
import { DueText, PriorityMark } from './task-bits';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './TaskSlip.module.css';

type Props = {
  task: Task;
  labels: Label[];
  members: Member[];
  today: string;
  listId: string;
  selected?: boolean;
  /** Drag is off for viewers, while filtering, and for temporary slips. */
  dragDisabled?: boolean;
  onOpen: (taskId: string) => void;
  overlay?: boolean;
  /** Describes the drag and list for screen readers, such as “In Doing, position 2 of 5” */
  position?: string;
};

export function TaskSlip({ task, labels, members, today, listId, selected, dragDisabled, onOpen, overlay, position }: Props) {
  const temp = task.id.startsWith('tmp-');
  const sortable = useSortable({
    id: task.id,
    data: { type: 'task', listId },
    disabled: overlay || dragDisabled || temp,
  });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = sortable;
  const { t, number } = useT();

  // A drag ends with a click on the slip. Don't open the panel for it.
  const justDragged = useRef(false);
  useEffect(() => {
    if (isDragging) justDragged.current = true;
    else if (justDragged.current) {
      const t = setTimeout(() => (justDragged.current = false), 0);
      return () => clearTimeout(t);
    }
  }, [isDragging]);

  const style: CSSProperties | undefined =
    !overlay && transform
      ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, transition }
      : transition
        ? { transition }
        : undefined;

  // dnd attributes and listeners only on slips that can be dragged. Our own aria and tabIndex come after.
  const dragProps = overlay || dragDisabled || temp ? {} : { ...attributes, ...listeners };

  const labelObjs = labels.filter((l) => task.labelIds.includes(l.id));
  const people = members.filter((m) => task.assigneeIds.includes(m.userId));
  const done = task.checklist.filter((c) => c.done).length;

  function onKey(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      onOpen(task.id);
    }
  }

  const label = temp ? t('slip.labelNew', { title: task.title }) : t('slip.label', { number: task.number, title: task.title });

  return (
    <article
      ref={overlay ? undefined : setNodeRef}
      {...dragProps}
      className={styles.slip}
      style={style}
      tabIndex={temp ? -1 : 0}
      aria-label={label}
      aria-describedby={position ? `pos-${task.id}` : undefined}
      aria-roledescription={t(dragDisabled || temp ? 'slip.role' : 'slip.roleDraggable')}
      data-selected={selected ? 'true' : undefined}
      data-saving={temp ? 'true' : undefined}
      data-dragging={isDragging ? 'true' : undefined}
      data-overlay={overlay ? 'true' : undefined}
      data-nodrag={dragDisabled || temp ? 'true' : undefined}
      onClick={() => {
        if (temp || overlay || justDragged.current) return;
        onOpen(task.id);
      }}
      onKeyDown={(e) => {
        // dnd-kit's keyboard sensor listens here too (Space picks up); run it first, then ours (Enter opens).
        if (!overlay && !temp) {
          (dragProps as { onKeyDown?: (ev: KeyboardEvent<HTMLElement>) => void }).onKeyDown?.(e);
          onKey(e);
        }
      }}
    >
      <div className={styles.top}>
        <span className={styles.num}>{temp ? t('slip.adding') : <bdi dir="ltr">#{task.number}</bdi>}</span>
        {task.priority !== 'none' ? <PriorityMark priority={task.priority} /> : null}
        <span className={styles.spacer} />
        <DueText dueOn={task.dueOn} today={today} />
      </div>
      <h3 className={styles.title} dir="auto">{task.title}</h3>
      {labelObjs.length > 0 ? (
        <div className={styles.labels}>
          {labelObjs.map((l) => (
            <LabelChip key={l.id} name={l.name} colour={l.color} />
          ))}
        </div>
      ) : null}
      {people.length > 0 || task.checklist.length > 0 || task.commentCount > 0 ? (
        <div className={styles.meta}>
          {people.length > 0 ? <AvatarStack people={people.map((p) => ({ name: p.name, color: p.color }))} /> : null}
          <span className={styles.grow} />
          {task.checklist.length > 0 ? (
            <span className={styles.count}>
              {t('slip.checked', { done: number(done), total: number(task.checklist.length) })}
            </span>
          ) : null}
          {task.commentCount > 0 ? <span className={styles.count}>{t('slip.comments', { count: task.commentCount })}</span> : null}
        </div>
      ) : null}
      {position ? (
        <span id={`pos-${task.id}`} className="visually-hidden">
          {position}
        </span>
      ) : null}
    </article>
  );
}
