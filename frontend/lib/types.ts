// Wire types. Mirrors the contract in docs/PLAN.md. Change them there first.

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent';
export type LabelColour = 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'violet' | 'grey';

export type User = { id: string; name: string; email: string; color: string; demo: boolean };
export type WorkspaceRef = { id: string; name: string; role: Role };
export type Workspace = { id: string; name: string; role?: Role };
export type Member = { userId: string; name: string; color: string; role: Role };
export type BoardSummary = { id: string; workspaceId: string; name: string; archived: boolean };
/** inished: the list for finished work, where nothing is overdue. Absent in events from before it existed. */
export type List = { id: string; boardId: string; name: string; position: string; archived: boolean; finished?: boolean };
export type Label = { id: string; name: string; color: LabelColour };
export type CheckItem = { id: string; text: string; done: boolean };

export type Task = {
  id: string;
  number: number;
  boardId: string;
  listId: string;
  position: string;
  version: number;
  title: string;
  description: string;
  priority: Priority;
  dueOn: string | null; // YYYY-MM-DD
  assigneeIds: string[];
  labelIds: string[];
  checklist: CheckItem[];
  commentCount: number;
  archived: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

// `version` and `editedAt` are missing from events stored before comments could be edited: read them as 1 and null.
export type Comment = { id: string; taskId: string; userId: string; body: string; createdAt: string; version?: number; editedAt?: string | null };
export type Activity = { id: string; taskId: string; userId: string; kind: string; data: Record<string, unknown>; createdAt: string };

export type BoardSnapshot = { seq: number; board: BoardSummary; lists: List[]; tasks: Task[] };

export type BoardEvent = { seq: number; boardId: string; mutationId: string | null; userId: string } & (
  | { type: 'task'; task: Task }
  | { type: 'list'; list: List }
  | { type: 'board'; board: BoardSummary }
  | { type: 'comment'; comment: Comment; commentCount: number }
  | { type: 'comment-removed'; id: string; taskId: string; commentCount: number }
);

export type WorkspaceDetail = {
  workspace: Workspace;
  members: Member[];
  /** People who left and still appear on tasks, comments or history. */
  formerMembers?: { userId: string; name: string; color: string }[];
  boards: BoardSummary[];
  labels: Label[];
};

/** An open invitation link. The token comes only with the answer that made it. */
export type OpenInvite = { id: string; role: Role; createdBy: string; expiresAt: string };
export type InvitePreview = { workspaceName: string; role: Role };

export type FieldProblem = { code: string; values?: Record<string, unknown> };
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    reason?: string;
    values?: Record<string, unknown>;
    fields?: Record<string, string>;
    problems?: Record<string, FieldProblem>;
    current?: unknown;
  };
};
