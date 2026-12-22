# Tickln 2: shared plan and contract

The app works for a small team that plans work on a shared board. It keeps its original stack: Express, Socket.IO and
PostgreSQL on the server, Next.js and React in the browser. Both people who wrote it stay credited, and the history is kept.

## What was wrong (read from the code)

- Any signed-in user can edit or delete any ticket. `GET /users/:id`, `GET /tickets/all/:id`, favourites and workspace routes need no session at all.
- A workspace is a row that joins one ticket to one member, so there is no board, list, order or team.
- Chat runs on its own port with a user id sent by the client. Boards don't update live.
- Database errors are thrown inside promise handlers, so a failed query can stop the process.
- No tests. The README describes another product.

## Owners

| Owner | Files |
|---|---|
| Backend | `backend/**`, `docs/API.md`, `docs/ARCHITECTURE.md` |
| Frontend | `frontend/**`, `docs/DESIGN.md` |
| Lead | `README.md`, `docs/PLAN.md`, root `package.json`, everything else |

Change only your own files. Need a contract change? Backend edits this file's contract section and says so in the commit message.
Commit often with `git commit -m "..." -- <your paths>`; if git reports a lock, wait and retry. Never push. No tool or AI names in commits.

## Product scope

Everything here is wired end to end or it isn't shown.

- Account: register, sign in, sign out, change name / colour / password, clear errors, sessions that survive a reload.
- Workspaces: create, rename, members with roles, invitation by link, leave, remove a member.
- Boards: several per workspace, create, rename, archive.
- Lists: create, rename, reorder, archive.
- Tasks: create, edit, move, reorder, assign several people, priority, labels, due date, description, checklist, comments,
  activity, archive and restore, undo for move and archive.
- Find: search, filter (person, label, priority, due), sort within a list view.
- Live: every change reaches the other members' screens; presence on the board; recovery after a lost connection.
- Demo: one button opens a private sample workspace with fictional people. It is deleted after 24 hours. No real records are touched.

Out of scope: file uploads, email sending, billing, OAuth, calendars.

## Decisions

- Session: opaque random token in an `HttpOnly`, `SameSite=Lax` cookie, stored hashed. `Secure` in production. State-changing requests must carry `Content-Type: application/json` and an allowed `Origin`.
- Roles: `owner`, `admin`, `member`, `viewer`. Checked on the server for every route and socket room. Viewer is read-only.
- Order: `position` is a fractional-index string (`fractional-indexing` package), unique per list. The server decides the final position.
- Concurrency: every task has `version`. A write sends the version it saw; a stale edit of the same field returns `409` with the current task.
- Duplicates: the client sends `X-Mutation-Id` (UUID). The server runs each id once and returns the first answer again.
- Live events carry a per-board `seq`. The client applies `seq + 1`, ignores older ones, and asks for the gap otherwise.
- Database: `pg` with a `DATABASE_URL`. Development, demo and tests run without an install through `@electric-sql/pglite` behind the same query interface.
- The old tables are left alone; a migration copies old users and tickets into the new tables and is safe to run twice.

## HTTP contract

Base `/api`. JSON in and out. Errors: `{ "error": { "code": "TASK_STALE", "message": "...", "fields"?: { "email": "..." }, "current"?: Task } }`.

| Method and path | Body | Returns |
|---|---|---|
| POST `/auth/register` | `{name,email,password}` | `{user}` |
| POST `/auth/login` | `{email,password}` | `{user}` |
| POST `/auth/logout` | | `204` |
| POST `/demo` | | `{user,workspaceId,boardId}` |
| GET `/me` | | `{user,workspaces:[{id,name,role}]}` |
| PATCH `/me` | `{name?,color?}` | `{user}` |
| POST `/me/password` | `{current,next}` | `204` |
| POST `/workspaces` | `{name}` | `{workspace}` |
| GET `/workspaces/:id` | | `{workspace,members:[Member],formerMembers:[{userId,name,color}],boards:[BoardSummary],labels:[Label]}` |
| PATCH / DELETE `/workspaces/:id` | `{name}` | `{workspace}` / `204` |
| PATCH / DELETE `/workspaces/:id/members/:userId` | `{role}` | `{member}` / `204` |
| GET `/workspaces/:id/invites` | | `{invites:[{id,role,createdBy,expiresAt}]}` (open links, admins and owners) |
| POST `/workspaces/:id/invites` | `{role}` | `{invite:{id,token,role,createdBy,expiresAt}}` |
| DELETE `/workspaces/:id/invites/:inviteId` | | `204` |
| GET (no session needed) / POST `/invites/:token` | | `{workspaceName,role}` / `{workspaceId}` |
| POST / PATCH / DELETE `/workspaces/:id/labels[/:labelId]` | `{name,color}` | `{label}` / `204` |
| POST `/workspaces/:id/boards` | `{name}` | `{board}` |
| GET `/boards/:id` | `?since=seq` optional | `BoardSnapshot` or `{seq,events:[Event]}` |
| PATCH `/boards/:id` | `{name?,archived?}` | `{board}` |
| POST `/boards/:id/lists` | `{name}` | `{list}` |
| PATCH `/lists/:id` | `{name?,afterId?,archived?}` | `{list}` |
| POST `/lists/:id/tasks` | `{title}` | `{task}` |
| GET `/tasks/:id` | | `{task,comments:[Comment],activity:[Activity]}` |
| PATCH `/tasks/:id` | `{version, title?,description?,priority?,dueOn?,assigneeIds?,labelIds?,checklist?,archived?}` | `{task}` |
| POST `/tasks/:id/move` | `{listId,afterId}` (`afterId:null` = top) | `{task}` |
| POST `/tasks/:id/comments` | `{body}` | `{comment}` |
| DELETE `/comments/:id` | | `204` |
| GET `/boards/:id/archive` | | `{lists,tasks}` |

```ts
type User = { id: string; name: string; email: string; color: string; demo: boolean };
type Member = { userId: string; name: string; color: string; role: "owner" | "admin" | "member" | "viewer" };
type BoardSummary = { id: string; workspaceId: string; name: string; archived: boolean };
type List = { id: string; boardId: string; name: string; position: string; archived: boolean };
type Label = { id: string; name: string; color: "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "violet" | "grey" };
type CheckItem = { id: string; text: string; done: boolean };
type Task = {
  id: string; number: number; boardId: string; listId: string; position: string; version: number;
  title: string; description: string; priority: "none" | "low" | "medium" | "high" | "urgent"; dueOn: string | null; // YYYY-MM-DD
  assigneeIds: string[]; labelIds: string[]; checklist: CheckItem[]; commentCount: number; archived: boolean;
  createdBy: string; createdAt: string; updatedAt: string;
};
type Comment = { id: string; taskId: string; userId: string; body: string; createdAt: string };
type Activity = { id: string; taskId: string; userId: string; kind: string; data: Record<string, unknown>; createdAt: string };
type BoardSnapshot = { seq: number; board: BoardSummary; lists: List[]; tasks: Task[] }; // unarchived only
type Event = { seq: number; boardId: string; mutationId: string | null; userId: string } & (
  | { type: "task"; task: Task }           // created, changed, moved, archived or restored: the whole task
  | { type: "list"; list: List }
  | { type: "board"; board: BoardSummary }
  | { type: "comment"; comment: Comment; commentCount: number }
  | { type: "comment-removed"; id: string; taskId: string; commentCount: number }
);
```

## Socket contract

Same origin and cookie as the API, path `/socket.io`.

- client → `board:join` `{boardId}` → ack `{ok:true,seq}` or `{ok:false,code}`; `board:leave`
- server → `event` `Event`; `presence` `{boardId,userIds}`; `workspace` `{workspaceId}` (members, labels or boards changed: refetch); `removed` `{workspaceId}`

## Running it

One command from the repository root, `npm run dev`, starts the API on 4000 and the web app on 3000 with PGlite. Next.js proxies
`/api` and `/socket.io` to the API, so the browser sees one origin.
