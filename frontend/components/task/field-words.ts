import type { Translator } from '@/lib/i18n/core';

const FIELDS = ['title', 'description', 'priority', 'dueOn', 'assigneeIds', 'labelIds', 'checklist'] as const;
export const isField = (field: string): field is (typeof FIELDS)[number] => (FIELDS as readonly string[]).includes(field);
/** A field of a task inside a sentence: “the due date”. */
export const fieldWord = (tx: Translator, field: string) => (isField(field) ? tx.t(`taskField.${field}`) : field);
