'use client';

// People, due date, list, priority and labels. Only what is chosen has a row; the rest waits in one quiet "Add" row.
import { useCallback, type ReactNode } from 'react';
import { boardStore } from '@/lib/board-store';
import { listsInOrder, tasksInList } from '@/lib/board-core';
import { todayKey } from '@/lib/filters';
import { addDays } from '@/lib/task-dates';
import { Avatar } from '@/components/ui/Avatar';
import { LabelChip } from '@/components/ui/LabelChip';
import { IconClose, IconPlus } from '@/components/ui/icons';
import { PriorityMark } from '@/components/board/task-bits';
import { PRIORITY_ORDER } from '@/components/board/labels';
import { useT } from '@/components/i18n/LocaleProvider';
import { Choices } from './Choices';
import { DueChoice, useDayName } from './DueChoice';
import { FieldState } from './FieldState';
import { Flyout } from './Flyout';
import type { Mentionable } from './MentionField';
import type { FieldStatus, TaskSave } from './useTaskSave';
import type { Label, List, Priority, Task } from '@/lib/types';
import styles from './Details.module.css';

export type Adding = 'people' | 'due' | 'priority' | 'labels' | 'checklist' | null;

type Props = {
  task: Task;
  readOnly: boolean;
  save: TaskSave;
  adding: Adding;
  setAdding: (next: Adding) => void;
  members: Mentionable[];
  /** Also former members, for people who are still on the task. */
  everyone: Mentionable[];
  labels: Label[];
  lists: Record<string, List>;
  hasChecklist: boolean;
};

export function Details({ task, readOnly, save, adding, setAdding, members, everyone, labels, lists, hasChecklist }: Props) {
  const { t, list } = useT();
  const dayName = useDayName();
  const today = todayKey();
  // The task can be here before the lists are. Until then nothing is called late.
  const finished = lists[task.listId]?.finished ?? true;

  const people = task.assigneeIds.map((id) => everyone.find((m) => m.userId === id) ?? { userId: id, name: t('task.someone'), color: 'var(--ink-3)' });
  const chosen = task.labelIds.map((id) => labels.find((l) => l.id === id)).filter((l): l is Label => !!l);
  const has = { people: people.length > 0, due: !!task.dueOn, priority: task.priority !== 'none', labels: task.labelIds.length > 0 };
  const rows = { people: has.people || adding === 'people', due: has.due || adding === 'due', priority: has.priority || adding === 'priority', labels: has.labels || adding === 'labels' };

  /** A row that was asked for and left empty goes away again; the focus goes back to its button. */
  const closed = useCallback(
    (key: Exclude<Adding, null>) => {
      setAdding(null);
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) document.getElementById(`add-${key}`)?.focus();
      });
    },
    [setAdding],
  );
  const closedPeople = useCallback(() => closed('people'), [closed]);
  const closedDue = useCallback(() => closed('due'), [closed]);
  const closedPriority = useCallback(() => closed('priority'), [closed]);
  const closedLabels = useCallback(() => closed('labels'), [closed]);

  const toggle = (field: 'assigneeIds' | 'labelIds', id: string) => {
    const now = task[field];
    void save.save(field, { [field]: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] });
  };

  async function move(listId: string) {
    if (listId === task.listId) return;
    const last = tasksInList(boardStore.getState(), listId).filter((x) => x.id !== task.id).at(-1)?.id ?? null;
    save.mark('list', { kind: 'saving' });
    await boardStore.getState().moveTask(task.id, listId, last);
    // A move that failed has said why, and the task is back where it was.
    const moved = boardStore.getState().tasks[task.id]?.listId === listId;
    save.mark('list', moved ? { kind: 'saved' } : { kind: 'failed', message: '', retry: () => void move(listId) });
  }

  const addable: { key: Exclude<Adding, null>; label: string; name: string }[] = [
    { key: 'people' as const, label: t('task.people'), name: t('task.addPeople') },
    { key: 'due' as const, label: t('task.due'), name: t('task.addDue') },
    { key: 'priority' as const, label: t('task.priority'), name: t('task.addPriority') },
    { key: 'labels' as const, label: t('task.labels'), name: t('task.addLabels') },
    { key: 'checklist' as const, label: t('task.checklist'), name: t('task.addChecklist') },
  ].filter((a) => (a.key === 'checklist' ? !hasChecklist && adding !== 'checklist' : !rows[a.key]));

  return (
    <section className={styles.details} aria-label={t('task.details')}>
      {rows.people ? (
        <Row name={t('task.people')} status={save.status.assigneeIds}>
          {readOnly ? (
            <span className={styles.plain}>
              <People people={people} />
            </span>
          ) : (
            <Flyout
              title={t('task.choosePeople')}
              label={has.people ? t('task.changePeople', { names: list(people.map((p) => p.name)) }) : t('task.choosePeople')}
              trigger={has.people ? <People people={people} /> : <span className={styles.none}>{t('task.nobody')}</span>}
              triggerClassName={styles.value}
              autoOpen={adding === 'people'}
              onClosed={closedPeople}
            >
              {() => (
                <Choices
                  multiple
                  label={t('task.people')}
                  searchLabel={t('task.searchPeople')}
                  empty={t('task.noMembers')}
                  choices={members.map((m) => ({ id: m.userId, name: m.name, checked: task.assigneeIds.includes(m.userId), lead: <span aria-hidden="true"><Avatar name={m.name} color={m.color} /></span> }))}
                  onPick={(id) => toggle('assigneeIds', id)}
                />
              )}
            </Flyout>
          )}
        </Row>
      ) : null}

      {rows.due ? (
        <Row name={t('task.due')} status={save.status.dueOn}>
          {readOnly ? (
            <span className={styles.plain}>
              <Due value={task.dueOn} today={today} finished={finished} dayName={dayName} />
            </span>
          ) : (
            <>
              <Flyout
                title={t('task.chooseDue')}
                label={task.dueOn ? t('task.changeDue', { date: dayName(task.dueOn) }) : t('task.chooseDue')}
                trigger={<Due value={task.dueOn} today={today} finished={finished} dayName={dayName} />}
                triggerClassName={styles.value}
                autoOpen={adding === 'due'}
                onClosed={closedDue}
              >
                {(close) => <DueChoice value={task.dueOn} close={close} onPick={(dueOn) => void save.save('dueOn', { dueOn })} />}
              </Flyout>
              {task.dueOn ? (
                <button type="button" className={styles.clear} aria-label={t('task.clearDate')} title={t('task.clearDate')} onClick={() => void save.save('dueOn', { dueOn: null })}>
                  <IconClose size={14} />
                </button>
              ) : null}
            </>
          )}
        </Row>
      ) : null}

      <Row name={t('task.list')} status={save.status.list}>
        {readOnly ? (
          <bdi className={styles.plain}>{lists[task.listId]?.name ?? ''}</bdi>
        ) : (
          <select aria-label={t('task.list')} className={styles.select} value={task.listId} onChange={(e) => void move(e.target.value)}>
            {listsInOrder({ lists } as Parameters<typeof listsInOrder>[0]).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
      </Row>

      {rows.priority ? (
        <Row name={t('task.priority')} status={save.status.priority}>
          {readOnly ? (
            <span className={styles.plain}>
              <PriorityMark priority={task.priority} withWord />
            </span>
          ) : (
            <Flyout
              title={t('task.choosePriority')}
              label={t('task.changePriority', { priority: t(`priority.${task.priority}`) })}
              trigger={<PriorityMark priority={task.priority} withWord />}
              triggerClassName={styles.value}
              autoOpen={adding === 'priority'}
              onClosed={closedPriority}
            >
              {(close) => (
                <Choices
                  label={t('task.priority')}
                  searchLabel={t('task.searchPriority')}
                  empty=""
                  choices={PRIORITY_ORDER.map((p) => ({ id: p, name: t(`priority.${p}`), checked: task.priority === p, lead: <span aria-hidden="true"><PriorityMark priority={p} /></span> }))}
                  onPick={(id) => {
                    if (id !== task.priority) void save.save('priority', { priority: id as Priority });
                    close();
                  }}
                />
              )}
            </Flyout>
          )}
        </Row>
      ) : null}

      {rows.labels ? (
        <Row name={t('task.labels')} status={save.status.labelIds}>
          {readOnly ? (
            <span className={styles.plain}>
              <Labels labels={chosen} />
            </span>
          ) : (
            <Flyout
              title={t('task.chooseLabels')}
              label={chosen.length ? t('task.changeLabels', { names: list(chosen.map((l) => l.name)) }) : t('task.chooseLabels')}
              trigger={chosen.length ? <Labels labels={chosen} /> : <span className={styles.none}>{t('task.noneLabels')}</span>}
              triggerClassName={styles.value}
              autoOpen={adding === 'labels'}
              onClosed={closedLabels}
            >
              {() => (
                <Choices
                  multiple
                  label={t('task.labels')}
                  searchLabel={t('task.searchLabels')}
                  empty={t('task.noLabels')}
                  choices={labels.map((l) => ({ id: l.id, name: l.name, checked: task.labelIds.includes(l.id), lead: <span className={styles.dot} style={{ background: `var(--label-${l.color}-fg)` }} aria-hidden="true" /> }))}
                  onPick={(id) => toggle('labelIds', id)}
                />
              )}
            </Flyout>
          )}
        </Row>
      ) : null}

      {!readOnly && addable.length > 0 ? (
        <div className={styles.add} role="group" aria-label={t('task.add')}>
          <span className={styles.name} aria-hidden="true">
            {t('task.add')}
          </span>
          <div className={styles.adds}>
            {addable.map((a) => (
              <button key={a.key} id={`add-${a.key}`} type="button" className={styles.addButton} aria-label={a.name} onClick={() => setAdding(a.key)}>
                <IconPlus size={12} />
                {a.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Row({ name, status, children }: { name: string; status: FieldStatus | undefined; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.name}>{name}</span>
      <div className={styles.content}>
        {children}
        <FieldState status={status} />
      </div>
    </div>
  );
}

function People({ people }: { people: Mentionable[] }) {
  return (
    <span className={styles.group}>
      {people.map((p) => (
        <span key={p.userId} className={styles.person}>
          <span aria-hidden="true">
            <Avatar name={p.name} color={p.color} />
          </span>
          <bdi className="cut">{p.name}</bdi>
        </span>
      ))}
    </span>
  );
}

function Labels({ labels }: { labels: Label[] }) {
  return (
    <span className={styles.group}>
      {labels.map((l) => (
        <LabelChip key={l.id} name={l.name} colour={l.color} />
      ))}
    </span>
  );
}

function Due({ value, today, finished, dayName }: { value: string | null; today: string; finished: boolean; dayName: (key: string) => string }) {
  const { t } = useT();
  if (!value) return <span className={styles.none}>{t('task.noDate')}</span>;
  // Nothing in a list for finished work is late.
  const late = !finished && value < today;
  const near = value === today ? t('task.today') : value === addDays(today, 1) ? t('task.tomorrow') : null;
  return (
    <span className={`${styles.due} ${late ? styles.late : ''} ${!finished && value === today ? styles.now : ''}`}>
      <time dateTime={value}>{dayName(value)}</time>
      {late ? <span>· {t('task.overdue')}</span> : near ? <span>· {near}</span> : null}
    </span>
  );
}
