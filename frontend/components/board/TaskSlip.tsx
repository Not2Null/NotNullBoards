'use client';

import { memo, useEffect, useRef, type KeyboardEvent } from 'react';
import type { DraggableSyntheticListeners } from '@dnd-kit/core';
import { AvatarStack } from '@/components/ui/Avatar';
import { LabelChip } from '@/components/ui/LabelChip';
import type { Label, Member, Task } from '@/lib/types';
import { useDrag, useSlip } from './dragging';
import { DueText, PriorityMark } from './task-bits';
import { IconChecklist, IconComment, IconMove } from './icons';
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
  /** “Move to…”. Without it the slip has no such button. */
  onMove?: (taskId: string) => void;
  overlay?: boolean;
  /** Describes the drag and list for screen readers, such as “In Doing, position 2 of 5” */
  position?: string;
  /** It is in the list for finished work, so its date is never late. */
  finished?: boolean;
  /** Somebody else has just changed it. */
  changed?: boolean;
  /** Among the first of its list, so probably in view from the start. */
  early?: boolean;
};

/** What is written on a slip: the title, and only the facts that exist. */
const Body = memo(function Body({ task, labels, members, today, finished, described }: Pick<Props, 'task' | 'labels' | 'members' | 'today' | 'finished'> & { described?: boolean }) {
  const { t, number } = useT();
  const temp = task.id.startsWith('tmp-');
  const tags = task.labelIds.length ? labels.filter((l) => task.labelIds.includes(l.id)) : [];
  const people = task.assigneeIds.length ? members.filter((m) => task.assigneeIds.includes(m.userId)) : [];
  const done = task.checklist.filter((c) => c.done).length;
  return (
    <>
      {/* The room for “Move to” is on a box that runs the page's way: the title inside may run the other way. */}
      <div className={styles.head}>
        <h3 className={styles.title} dir="auto">
          {task.title}
        </h3>
      </div>
      {tags.length > 0 ? (
        <div className={styles.labels}>
          {tags.map((l) => (
            <LabelChip key={l.id} name={l.name} colour={l.color} />
          ))}
        </div>
      ) : null}
      <div className={styles.meta} id={described ? `meta-${task.id}` : undefined}>
        <span className={styles.num}>{temp ? t('slip.adding') : <bdi dir="ltr">#{task.number}</bdi>}</span>
        {task.priority !== 'none' ? <PriorityMark priority={task.priority} /> : null}
        <DueText dueOn={task.dueOn} today={today} finished={finished} />
        {task.checklist.length > 0 ? (
          <span className={styles.count}>
            <IconChecklist size={12} />
            <span aria-hidden="true" dir="ltr">
              {number(done)}/{number(task.checklist.length)}
            </span>
            <span className="visually-hidden">{t('slip.checked', { done: number(done), total: number(task.checklist.length) })}</span>
          </span>
        ) : null}
        {task.commentCount > 0 ? (
          <span className={styles.count}>
            <IconComment size={12} />
            <span aria-hidden="true">{number(task.commentCount)}</span>
            <span className="visually-hidden">{t('slip.comments', { count: task.commentCount })}</span>
          </span>
        ) : null}
        {people.length > 0 ? (
          <span className={styles.people}>
            <AvatarStack people={people} max={3} />
          </span>
        ) : null}
      </div>
    </>
  );
});

export const TaskSlip = memo(function TaskSlip(props: Props) {
  const { task, listId, selected, dragDisabled, onOpen, onMove, overlay, position, changed, early } = props;
  const temp = task.id.startsWith('tmp-');
  const inert = overlay || dragDisabled || temp;
  const slot = useRef<HTMLDivElement>(null);
  const slip = useRef<HTMLElement>(null);
  const listeners = useRef<DraggableSyntheticListeners>(undefined);
  const { held: isDragging, far, come } = useSlip({ id: task.id, listId, slotRef: slot, slipRef: slip, listenersRef: listeners, on: !inert, early: Boolean(early) });
  // A task from another list would land here.
  const insert = useDrag((s) => !inert && s.overTask === task.id && s.from !== listId);
  const { t } = useT();

  // A drag ends with a click on the slip. Don't open the panel for it.
  const justDragged = useRef(false);
  useEffect(() => {
    if (isDragging) justDragged.current = true;
    else if (justDragged.current) {
      const timer = setTimeout(() => (justDragged.current = false), 0);
      return () => clearTimeout(timer);
    }
  }, [isDragging]);

  // Only on slips that can be dragged. What dnd-kit wants to hear about goes on to it.
  const pass = (name: string) => (e: unknown) => listeners.current?.[name]?.(e);
  const dragProps = inert
    ? {}
    : { role: 'button', 'aria-disabled': false, 'aria-pressed': isDragging || undefined, onMouseDown: pass('onMouseDown'), onTouchStart: pass('onTouchStart'), onFocus: come };
  const label = temp ? t('slip.labelNew', { title: task.title }) : t('slip.label', { number: task.number, title: task.title });
  const movable = onMove && !overlay && !temp;

  function onKey(e: KeyboardEvent<HTMLElement>) {
    if (overlay || temp) return;
    // dnd-kit's keyboard sensor listens here too (Space picks up); run it first, then ours.
    listeners.current?.onKeyDown?.(e);
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    // While the slip is held, Enter drops it.
    if (e.key === 'Enter' && !e.defaultPrevented && !isDragging) {
      e.preventDefault();
      onOpen(task.id);
    } else if (e.key === 'm' && movable && !isDragging) {
      e.preventDefault();
      onMove(task.id);
    }
  }

  return (
    <div ref={slot} className={styles.slot} data-insert={insert ? 'true' : undefined} data-far={far ? 'true' : undefined}>
      <article
        ref={slip}
        {...dragProps}
        className={styles.slip}
        tabIndex={temp || overlay ? -1 : 0}
        aria-label={label}
        aria-describedby={position ? `meta-${task.id} pos-${task.id}` : undefined}
        aria-roledescription={t(dragDisabled || temp ? 'slip.role' : 'slip.roleDraggable')}
        data-slip={overlay ? undefined : task.id}
        data-selected={selected ? 'true' : undefined}
        data-saving={temp ? 'true' : undefined}
        data-dragging={isDragging ? 'true' : undefined}
        data-overlay={overlay ? 'true' : undefined}
        data-changed={changed ? 'true' : undefined}
        data-movable={movable ? 'true' : undefined}
        data-nodrag={dragDisabled || temp ? 'true' : undefined}
        onClick={() => {
          if (temp || overlay || justDragged.current) return;
          onOpen(task.id);
        }}
        onKeyDown={onKey}
      >
        <Body task={task} labels={props.labels} members={props.members} today={props.today} finished={props.finished} described={!overlay} />
        {position ? (
          <span id={`pos-${task.id}`} hidden>
            {position}
          </span>
        ) : null}
      </article>
      {movable ? (
        <button type="button" className={styles.move} aria-label={t('move.button', { title: task.title })} title={t('move.title')} onClick={() => onMove(task.id)}>
          <IconMove size={14} />
        </button>
      ) : null}
    </div>
  );
});
