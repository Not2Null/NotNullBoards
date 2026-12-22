'use client';

// Text typed into a task that has no field of the task to live in yet: a comment that isn't posted and a checklist
// item that isn't added. Like the title and description drafts in the board store, it stays when the task is closed.
import { create } from 'zustand';
import { useSession } from './session-store';

type Kind = 'comment' | 'item';
/** A posted comment being rewritten: the text, and the version and words that were on screen when that began. */
export type CommentEdit = { taskId: string; text: string; version: number; was: string };
type State = {
  texts: Record<string, string>;
  set: (kind: Kind, taskId: string, text: string) => void;
  edits: Record<string, CommentEdit>;
  setEdit: (commentId: string, edit: CommentEdit | null) => void;
};

export const useTaskDrafts = create<State>((set, get) => ({
  texts: {},
  set(kind, taskId, text) {
    const texts = { ...get().texts };
    if (text) texts[`${kind}:${taskId}`] = text;
    else delete texts[`${kind}:${taskId}`];
    set({ texts });
  },
  edits: {},
  setEdit(commentId, edit) {
    const edits = { ...get().edits };
    if (edit) edits[commentId] = edit;
    else delete edits[commentId];
    set({ edits });
  },
}));

export const draftOf = (kind: Kind, taskId: string) => useTaskDrafts.getState().texts[`${kind}:${taskId}`] ?? '';

// The next person on this tab must not find it.
useSession.subscribe((now, before) => {
  if (now.user?.id !== before.user?.id) useTaskDrafts.setState({ texts: {}, edits: {} });
});
