'use client';

// The checklist: Enter adds, pasted lines become items, and items are reordered by dragging or with the keyboard.
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type Announcements, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { IconCheck, IconClose, IconGrip } from '@/components/ui/icons';
import { useT } from '@/components/i18n/LocaleProvider';
import { newId } from '@/lib/ids';
import { ITEMS_MAX, ITEM_MAX, itemsFromText, moveItem } from '@/lib/task-checklist';
import { draftOf, useTaskDrafts } from '@/lib/task-drafts';
import { toast } from '@/lib/toast-store';
import { FieldState } from './FieldState';
import type { TaskSave } from './useTaskSave';
import type { CheckItem, Task } from '@/lib/types';
import styles from './Checklist.module.css';

type Props = { task: Task; readOnly: boolean; save: TaskSave; autoFocus?: boolean };

export function Checklist({ task, readOnly, save, autoFocus }: Props) {
  const { t, number } = useT();
  const items = task.checklist;
  const done = items.filter((c) => c.done).length;
  const draft = useTaskDrafts((s) => s.texts[`item:${task.id}`] ?? '');
  const setDraft = useTaskDrafts((s) => s.set);
  const [dragging, setDragging] = useState(false);
  const addBox = useRef<HTMLTextAreaElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  useLayoutEffect(() => {
    const el = addBox.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [draft]);

  async function add(texts: { text: string; done: boolean }[], typed: string) {
    const fresh = texts.map((x) => ({ id: newId(), text: x.text.slice(0, ITEM_MAX), done: x.done }));
    if (!fresh.length) return;
    if (items.length + fresh.length > ITEMS_MAX) {
      toast(t('task.itemsFull', { max: ITEMS_MAX }), { tone: 'error' });
      return;
    }
    setDraft('item', task.id, '');
    // Trying again is sending the field again: what didn't arrive is put back into it.
    const r = await save.editList(
      (now) => [...now, ...fresh.filter((x) => !now.some((c) => c.id === x.id))],
      () => void add(itemsFromText(draftOf('item', task.id)), draftOf('item', task.id)),
    );
    if (r.kind === 'error') setDraft('item', task.id, [typed, draftOf('item', task.id)].filter(Boolean).join('\n'));
  }

  const submit = () => void add(itemsFromText(draft), draft);
  const textOf = (id: unknown) => items.find((c) => c.id === id)?.text ?? '';
  const place = (id: unknown) => items.findIndex((c) => c.id === id) + 1;
  const where = (key: 'task.dragStart' | 'task.dragOver' | 'task.dragEnd', active: unknown, over: unknown) =>
    t(key, { text: textOf(active), position: place(over), total: items.length });
  const announcements: Announcements = {
    onDragStart: ({ active }) => where('task.dragStart', active.id, active.id),
    onDragOver: ({ active, over }) => (over ? where('task.dragOver', active.id, over.id) : undefined),
    onDragEnd: ({ active, over }) => where('task.dragEnd', active.id, over?.id ?? active.id),
    onDragCancel: ({ active }) => t('task.dragCancel', { text: textOf(active.id) }),
  };

  function drop({ active, over }: DragEndEvent) {
    setDragging(false);
    if (!over || over.id === active.id) return;
    const to = items.findIndex((c) => c.id === over.id);
    void save.editList((now) => moveItem(now, String(active.id), to));
  }

  return (
    <section className={styles.section} aria-labelledby="check-h" data-reordering={dragging || undefined}>
      <div className={styles.head}>
        <h3 id="check-h">{items.length ? t('task.checklistProgress', { done: number(done), total: number(items.length) }) : t('task.checklist')}</h3>
        <FieldState status={save.status.checklist} />
      </div>
      {items.length ? (
        <div className={styles.progress} aria-hidden="true">
          <span style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      ) : null}
      <DndContext
        id={`checklist-${task.id}`}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => setDragging(true)}
        onDragCancel={() => setDragging(false)}
        onDragEnd={drop}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t('task.dragHelp') } }}
      >
        <SortableContext items={items.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul className={styles.list}>
            {items.map((item) => (
              <Item
                key={item.id}
                item={item}
                readOnly={readOnly}
                onToggle={() => void save.editList((now) => now.map((c) => (c.id === item.id ? { ...c, done: !item.done } : c)))}
                onText={(text) => void save.editList((now) => now.map((c) => (c.id === item.id ? { ...c, text } : c)))}
                onRemove={() => {
                  void save.editList((now) => now.filter((c) => c.id !== item.id));
                  addBox.current?.focus({ preventScroll: true });
                }}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {!readOnly ? (
        <form
          className={styles.add}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={addBox}
            id="check-add"
            rows={1}
            className={styles.addBox}
            aria-label={t('task.addItemLabel')}
            placeholder={t('task.addItemPlaceholder')}
            dir={draft ? 'auto' : undefined}
            value={draft}
            autoFocus={autoFocus}
            maxLength={ITEM_MAX * 10}
            enterKeyHint="enter"
            onChange={(e) => setDraft('item', task.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text/plain');
              if (!pasted.trim().includes('\n')) return;
              e.preventDefault();
              const el = e.currentTarget;
              const all = el.value.slice(0, el.selectionStart) + pasted + el.value.slice(el.selectionEnd);
              void add(itemsFromText(all), all);
            }}
          />
          {draft.trim() ? (
            <button type="submit" className={styles.addButton}>
              {t('common.add')}
            </button>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

type ItemProps = { item: CheckItem; readOnly: boolean; onToggle: () => void; onText: (text: string) => void; onRemove: () => void };

function Item({ item, readOnly, onToggle, onText, onRemove }: ItemProps) {
  const { t } = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: readOnly });
  const [editing, setEditing] = useState<string | null>(null);
  const textButton = useRef<HTMLButtonElement>(null);
  const style: CSSProperties = { transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined, transition };

  function finish(keep: boolean, refocus: boolean) {
    const text = editing?.trim();
    setEditing(null);
    if (keep && text && text !== item.text) onText(text);
    if (refocus) requestAnimationFrame(() => textButton.current?.focus());
  }

  return (
    <li ref={setNodeRef} className={styles.item} style={style} data-dragging={isDragging || undefined}>
      {readOnly ? (
        <span className={styles.tick}>
          <span className={styles.mark} data-done={item.done || undefined} role="img" aria-label={t(item.done ? 'task.stateDone' : 'task.stateOpen')}>
            {item.done ? <IconCheck size={12} /> : null}
          </span>
        </span>
      ) : (
        <label className={styles.tick}>
          <input type="checkbox" checked={item.done} aria-label={t(item.done ? 'task.itemDone' : 'task.itemNotDone', { text: item.text })} onChange={onToggle} />
        </label>
      )}
      {editing !== null ? (
        <textarea
          className={styles.edit}
          aria-label={t('task.itemText')}
          dir="auto"
          rows={1}
          value={editing}
          maxLength={ITEM_MAX}
          autoFocus
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          onChange={(e) => setEditing(e.target.value.replace(/[\r\n]+/g, ' '))}
          onBlur={() => finish(true, false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finish(e.key === 'Enter', true);
            }
          }}
        />
      ) : readOnly ? (
        <span className={`${styles.text} ${item.done ? styles.done : ''}`}>
          <span dir="auto">{item.text}</span>
        </span>
      ) : (
        <button ref={textButton} type="button" className={`${styles.text} ${item.done ? styles.done : ''}`} title={t('task.editItem', { text: item.text })} onClick={() => setEditing(item.text)}>
          <span dir="auto">{item.text}</span>
        </button>
      )}
      {!readOnly ? (
        <button ref={setActivatorNodeRef} type="button" className={styles.grip} {...attributes} {...listeners} aria-label={t('task.moveItem', { text: item.text })}>
          <IconGrip size={14} />
        </button>
      ) : null}
      {!readOnly ? (
        <button type="button" className={styles.remove} aria-label={t('task.removeItem', { text: item.text })} onClick={onRemove}>
          <IconClose size={12} />
        </button>
      ) : null}
    </li>
  );
}
