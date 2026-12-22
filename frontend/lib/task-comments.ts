// Saving a rewritten comment (docs/API.md, "Editing a comment"). Nothing is shown before the server has it, so what
// was typed stays in its field until then.
import { ApiError, api, describeError } from './api';
import { boardStore } from './board-store';
import { newId } from './ids';
import type { Comment } from './types';

export type EditOutcome = { kind: 'saved' } | { kind: 'stale' } | { kind: 'failed'; message: string };

/** `version` is the one that was on screen when the person began, not the one there now. */
export async function saveCommentEdit(commentId: string, version: number, body: string): Promise<EditOutcome> {
  try {
    const { comment } = await api<{ comment: Comment }>(`/comments/${commentId}`, { method: 'PATCH', body: { version, body }, mutationId: newId() });
    boardStore.getState().takeComment(comment);
    return { kind: 'saved' };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'COMMENT_STALE') {
      boardStore.getState().takeComment(err.current as Comment);
      return { kind: 'stale' };
    }
    return { kind: 'failed', message: describeError(err) };
  }
}
