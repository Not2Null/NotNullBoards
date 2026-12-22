# API

The endpoint table and the types are in [PLAN.md](PLAN.md#http-contract). This page adds what a client needs on top of them.
Where the two differ, this page is newer: [new boards](#new-boards), [finished list](#the-list-for-finished-work), [invitation to a board](#invitation-to-a-board),
[undo](#undo-of-a-move), [my tasks](#my-tasks), [mentions](#mentions), [editing a comment](#editing-a-comment), [updates](#updates) and [history](#history).

## Requests

- Base path `/api`, JSON in and out. The session cookie is `tickln_session`; the browser sends it by itself.
- Every `POST`, `PATCH` and `DELETE` needs `Content-Type: application/json` and an `Origin` the server accepts, also without a body.
  Locally that is `localhost` or `127.0.0.1` on any port, in production the addresses in `APP_ORIGIN`.
- `X-Mutation-Id: <uuid>` makes a change safe to repeat. The same person, id and request get the first answer again and nothing runs twice.
  Ids are kept for two days. A change that failed is not remembered, so it can be tried again with the same id.
  When no answer comes, the change may still have been made. Repeat a request that creates something with the same id, or it may be there twice.
  Not used by `/auth/*` and `/demo`. Links are never remembered: repeating `POST /workspaces/:id/invites` answers with the same invitation and a new link, and the first link ends.
- Success is `200` with a body or `204` without one.
- Every answer has an `X-Request-Id`. The server's log has the same number; the app shows it when the server is at fault.
- `GET /health/live`: the process answers. `GET /health/ready`: it can work, else `503` with `{ok, database, live}`. `GET /health` is the older one and asks the database only.

Try it with the server running (`npm start` in `backend`):

```sh
curl -c jar.txt -X POST -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' http://localhost:4000/api/demo
curl -b jar.txt http://localhost:4000/api/me
```

## Errors

```ts
type ErrorAnswer = { error: {
  code: string;                    // the kind, see the first table
  message: string;                 // English, can be shown to people
  reason: string;                  // the exact case, stable: use it to look up a translation
  values: Record<string, unknown>; // what the sentence needs, often {}
  fields?: Record<string, string>; // one English message per wrong field
  problems?: Record<string, { code: string; values: Record<string, unknown> }>; // the same keys as `fields`, for translation
  current?: Task | Comment | Fate[]; // the saved task with TASK_STALE and TASK_ARCHIVED, the saved comment with COMMENT_STALE,
                                   // `ifDeleted` as it is now with ACCOUNT_STALE and OWNS_TEAMS
} };
```

| Status | Codes |
|---|---|
| 400 | `BAD_JSON`, `BAD_REQUEST`, `BAD_MUTATION_ID` |
| 401 | `UNAUTHENTICATED`, `BAD_CREDENTIALS` |
| 403 | `FORBIDDEN`, `BAD_ORIGIN`, `DEMO_ACCOUNT` (sample accounts have no password and no mailbox and can't join a real workspace) |
| 404 | `NOT_FOUND` (also for things you may not see), `INVITE_INVALID`, `LINK_INVALID` |
| 409 | `TASK_STALE` (with `current`), `TASK_ARCHIVED` (with `current`), `COMMENT_STALE` (with `current`), `ACCOUNT_STALE` (with `current`), `LIST_ARCHIVED`, `BOARD_ARCHIVED`, `EMAIL_TAKEN`, `LAST_OWNER`, `LIMIT_REACHED` |
| 413, 415 | `TOO_LARGE`, `JSON_ONLY` |
| 422 | `VALIDATION` (with `fields` and `problems`), `MUTATION_REUSED` (same id, different request) |
| 429 | `TOO_MANY_TRIES` (with a `Retry-After` header) |
| 500, 503 | `INTERNAL`, `UNAVAILABLE`, `DEMO_BUSY` |

`reason` is the same word as `code`, except for these:

| Code | Reasons |
|---|---|
| `NOT_FOUND` | `WORKSPACE_NOT_FOUND`, `BOARD_NOT_FOUND`, `LIST_NOT_FOUND`, `TASK_NOT_FOUND`, `COMMENT_NOT_FOUND`, `COMMENT_GONE`, `MEMBER_NOT_FOUND`, `INVITE_NOT_FOUND`, `LABEL_NOT_FOUND`, `SESSION_NOT_FOUND`, `ADDRESS_NOT_FOUND` |
| `FORBIDDEN` | `ROLE_TOO_LOW`, `VIEWER_READ_ONLY`, `ONLY_OWNER_CHANGES_ADMINS`, `ONLY_OWNER_REMOVES_ADMINS`, `ONLY_OWNER_INVITES_ADMINS`, `ONLY_OWN_COMMENTS` (deleting), `ONLY_AUTHOR_EDITS_COMMENT` |
| `LAST_OWNER` | `OWNS_TEAMS` with `{teams}`, names in one line (deleting an account) |
| `DEMO_ACCOUNT` | `DEMO_NO_PASSWORD`, `DEMO_CANT_JOIN`, `DEMO_NO_MAIL` |
| `LIMIT_REACHED` | `LIMIT_WORKSPACES`, `LIMIT_BOARDS`, `LIMIT_LISTS`, `LIMIT_TASKS`, `LIMIT_COMMENTS`, `LIMIT_LABELS`, `LIMIT_INVITES`, each with `{max}` |

`TOO_MANY_TRIES` has `{seconds}` until the next try.

Problems of a field (`problems[field].code`). `values.item` is there when one entry of a list is wrong, counted from 0.

| Code | Values | Fields |
|---|---|---|
| `EMPTY`, `NOT_TEXT`, `BAD_CHARACTERS` | `item?` | any text |
| `TOO_LONG` | `max`, `item?` | any text |
| `NOT_ALLOWED` | `allowed` | `role`, `priority`, `color` of a label |
| `NOT_BOOLEAN` | `item?` | `archived`, `finished`, `checklist`, `lists`, `all` |
| `BAD_ID`, `NOT_IDS` | | ids |
| `TOO_MANY` | `max` | `assigneeIds`, `labelIds`, `lists`, `deletes`, `leaves` |
| `BAD_EMAIL`, `EMAIL_TAKEN` | | `email` |
| `PASSWORD_SHORT` | `min` | `password`, `next` |
| `PASSWORD_LONG` | `max` | `password`, `next` |
| `PASSWORD_COMMON`, `PASSWORD_PERSONAL` | | `password`, `next` |
| `PASSWORD_MISSING`, `PASSWORD_REFUSED`, `PASSWORD_WRONG` | | `password`, `current` |
| `BAD_COLOR`, `BAD_DATE`, `VERSION_MISSING` | | `color` of a person, `dueOn`, `version` |
| `CHECKLIST_NOT_LIST`, `CHECKLIST_ITEM_ID` | | `checklist` |
| `CHECKLIST_TOO_LONG` | `max` | `checklist` |
| `LISTS_NOT_LIST`, `ONE_FINISHED_LIST` | | `lists` |
| `NAME_TAKEN` | | `name` of a label |
| `NOT_A_MEMBER`, `LABEL_GONE` | | `assigneeIds`, `labelIds` |
| `MENTION_NOT_A_MEMBER` | `userIds` | `body`, `description` |
| `LIST_NOT_ON_BOARD`, `LIST_AFTER_ITSELF` | | `listId`, `afterId` |
| `TASK_NOT_ON_BOARD`, `TASK_AFTER_ITSELF` | | `afterId` |
| `BOARD_NOT_HERE` | | `boardId` |
| `BAD_CURSOR` | | `after`, `upTo` |
| `NOTHING_TO_CHANGE`, `NOTHING_CHOSEN` | | `body` |

A new password has 12 to 128 characters. Refused are the ones everybody tries first (`backend/src/common-passwords.js`), repeats, runs such as `12345` or `qwert`,
and little more than the person's own name or address. Passwords from before this rule still sign in.

## Roles

| | viewer | member | admin | owner |
|---|---|---|---|---|
| Read boards, leave the workspace | yes | yes | yes | yes |
| Change boards, lists, tasks, labels; comment; edit and delete own comments | | yes | yes | yes |
| Rename the workspace, invite and manage members and viewers, delete any comment | | | yes | yes |
| Manage admins and owners, delete the workspace | | | | yes |

A workspace always keeps at least one owner. An invitation link works for seven days and for several people.
Admins and owners can list the open links and withdraw them. The list doesn't contain the links themselves; those are shown only once, when they are made.
Removing somebody withdraws all open links of the workspace. Giving somebody a lower role withdraws the links they made and every open link,
whoever made it, that grants more than the new role. Otherwise they could leave and join again with the old one.

## Forgotten password and confirming an address

- `POST /auth/forgot` `{email}` answers `204`, whether there is such an account or not. The answer goes out before the server looks. If there is one, a message with a link follows,
  at most three that still work at a time, so that nobody can use them all up and leave the person without one.
- `POST /auth/reset/check` `{token}` answers `204` while the link works, else `LINK_INVALID`. `POST /auth/reset` `{token, password}` answers `204`. It ends every session of the person,
  signs nobody in, and sends a notice. The link works once, for 30 minutes; using one ends the others, and so does changing the password while signed in. A refused password doesn't use it up.
- `POST /auth/confirm` `{token}` answers `204`: the address belongs to the person. The link comes after registering and works for 24 hours. `POST /me/confirm` sends another one, or answers `429` after three in an hour.
- `GET /me/account` has `emailConfirmed`. An address that isn't confirmed limits nothing; the account page says so.
  For the rest of it see [the account page](#the-account-page).
- The links are `<first APP_ORIGIN>/reset-password#<token>` and `/confirm-address#<token>`. The part after `#` isn't sent to any server, so the page reads it and puts it into the body.
- Messages are in the language of the request: the cookie `tickln-lang`, else `Accept-Language`, else English.

## The account page

```ts
// GET /me/account
type Account = {
  emailConfirmed: boolean;
  sessions: { id: string; current: boolean; browser: string | null; system: string | null; createdAt: string; seenAt: string }[]; // seenAt is right to ten minutes
  ifDeleted: Fate[]; // what becomes of each workspace
};
type Fate = { id: string; name: string; fate: "deleted" | "left" | "blocked" };
```

- `DELETE /me/sessions/:id` ends one session, `POST /me/sessions/end-others` all but this one. Open pages there are signed out at once.
- `GET /me/export` is a JSON file: the account, sessions, workspaces, the tasks the person made or is assigned to, and their comments, in the workspaces they belong to.
  Tasks they were given have texts by others in them, and comments name the task they are on.
- `POST /me/delete` `{password, deletes, leaves}` deletes the account. Workspaces without anybody else are deleted with it. The others go on: the person is taken off tasks and out of the members.
  `deletes` and `leaves` are the ids that the person was shown with the fates `deleted` and `left`. If that isn't what would happen now, because somebody left or joined,
  nothing happens and the answer is `409` with `ACCOUNT_STALE` and the new list in `current`. Show it and ask again.
  Where they are the only owner among others, nothing happens at all either and the answer is `409` with `OWNS_TEAMS`.
- What they wrote in workspaces that go on (tasks, comments, history) stays, without a name: the person appears among `formerMembers` and in `people` with the name `""`. The client words that.
  Name, address, password, sessions, links and updates are gone, and the address can be registered again.

## New boards

- `POST /workspaces/:id/boards` `{name, lists?}` answers `{board, lists}`. `lists` is `[{name, finished?}]`, at most 20, in order. The names are saved
  as they are sent, so send them in the person's language. At most one entry has `finished: true`. Without `lists` the board is empty, as before.
- `POST /workspaces` `{name, boardName?, lists?}` answers `{workspace, board?, lists?}`. With `boardName` it makes the workspace and its first board together, or neither.
  `lists` works as above and needs `boardName`.

Send an `X-Mutation-Id` with both: a repeated request then gets the same board.

## The list for finished work

`List` has `finished: boolean`. At most one list of a board has it. `PATCH /lists/:id` `{finished: true}` sets it and takes it from the list that had it,
`{finished: false}` removes it. Everybody who may edit lists may do this. Each list that changes gets its own `list` event, the one that loses the mark first.
A task in that list is never overdue, whatever its date: check this before you colour a date.

Boards from before this field: a list is marked when its name is `Done`, `Finished`, `Completed` or `مكتملة` (capitals and spaces around it don't matter),
it isn't archived, and it is the only such list on its board. On all other boards no list is marked. Events stored before the update have no `finished`; read that as `false`.

## Invitation to a board

- `POST /workspaces/:id/invites` `{role, boardId?}`. The board must belong to the workspace and not be archived. The link still gives access to the whole workspace;
  the board only says where the person lands. `invite` and the entries of `GET .../invites` have `boardId: string | null`, the board that was chosen.
- `POST /invites/preview` `{token}` (no session needed) answers `{inviterName, workspaceName, boardName: string | null, role, expiresAt}` and nothing else.
- `POST /invites/join` `{token}` answers `{workspaceId, boardId: string | null}`: open the board, or the workspace when it is `null`.
- The link is `<address>/invite#<token>`. A token never stands in an address that a server sees, because those are written into logs.
- In these two answers `boardName` and `boardId` are `null` when the link names no board, or the board was archived or deleted since. The link still works then.

## Undo of a move

`POST /tasks/:id/move` answers `{task, from: {listId, afterId: string | null, beforeId: string | null}}`: the list the task was in and its neighbours there before the move
(archived tasks don't count). To undo, move it again with `from.listId` and `from.afterId`. If the task `afterId` has left that list, the server puts the task at the end;
to do better, send the task that now stands before `beforeId`.

## My tasks

`GET /me/tasks?limit=50&after=` answers `{tasks: MyTask[], next: string | null}`: what is assigned to me in all my workspaces. Not included: archived tasks, lists and boards, and lists for finished work.

```ts
type MyTask = {
  id: string; number: number; title: string; priority: Priority; dueOn: string | null; // YYYY-MM-DD
  workspace: { id: string; name: string }; board: { id: string; name: string }; list: { id: string; name: string };
};
```

The order is due date, then priority (urgent first), with no date at the end. So overdue, today, upcoming and no date follow each other: compare `dueOn` with today's date
in the person's own time zone. `limit` is 1 to 100. For the next page send `next` as `after`.
There is no live event for this list. Ask again when the page is opened or comes back into view, and after an `updates` event.

## Mentions

A mention is `@[<user id>]` in a comment or a description, with the id in small letters, for example `@[0b5c1f0e-6a53-4c0e-9d43-2f1f5f6f7a10]`. Find them with

```js
/@\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/g
```

- Everything else, also `@Name` or an email address, is ordinary text. Show the current name for the id, never the id.
- The names are in `members` and `formerMembers` of `GET /workspaces/:id`. `formerMembers` includes people who were only mentioned.
- Only members can be mentioned. Otherwise the answer is `422` with `MENTION_NOT_A_MEMBER`. Mentions that a description already had may stay, also of people who left.
- A mention counts with its 39 characters towards the length of the text. Titles and checklists have no mentions.

## Editing a comment

`PATCH /comments/:id` `{version, body}` answers `{comment}`. Only the author may do it, not an owner or admin, and not an author who is a viewer now. `Comment` has two more fields:

```ts
type Comment = { id: string; taskId: string; userId: string; body: string; version: number; createdAt: string; editedAt: string | null };
```

- Send the `version` that was on the screen when the person began to edit. If the comment was changed since, the answer is `409` `COMMENT_STALE` with the saved comment in `current`.
  Sending the text that is saved already changes nothing.
- Everybody on the board gets a `comment` event, the same kind as for a new comment, with the same `id`, a higher `version` and the unchanged `commentCount`.
  Known id and higher version: replace it where it stands. Known id and the same or a lower version: ignore it. Unknown id: a new comment.
- The older text is removed from the stored events, so `?since=` can return `comment` events with an empty `body`. A later event has the text, or removes the comment.
  A comment is never empty, so don't show such a body. Events stored before the update have no `version` and `editedAt`: read them as `1` and `null`.
- Only people the new text mentions and no earlier version did get an update (`mentioned`). It takes the place of their `commented` for the same comment.

**On the screen.** Offer Edit only on one's own comments, and not to viewers. The text field takes the place of the text, with Save and Cancel, and gets the focus; afterwards the focus returns to Edit.
When `editedAt` isn't `null`, write "edited" (معدّل) after the time of the comment and give the exact time as its description. The comment keeps its place, sorted by `createdAt`.
If it changes elsewhere while it is being edited, keep the typed text. On `COMMENT_STALE` show "Your version" and "Current version" as for a description; "Keep my changes" sends the typed text with `current.version`.

## Updates

| Kind | Who gets it |
|---|---|
| `assigned` | A person who was added to a task |
| `mentioned` | A person mentioned in a comment, or for the first time in a description |
| `commented` | Everybody who is assigned to the task or has commented on it, unless this comment mentions them |

Nobody gets one for what they did themselves, and one comment gives a person at most one. They go away when the comment is deleted or the person leaves the workspace or is removed.
Taking a person off a task removes their `assigned` update if they haven't read it. Updates of archived tasks and boards stay.

```ts
type Update = {
  id: string; kind: "assigned" | "mentioned" | "commented"; read: boolean; createdAt: string; actorId: string;
  workspace: { id: string; name: string }; board: { id: string; name: string; archived: boolean };
  task: { id: string; number: number; title: string; archived: boolean };
  comment: { id: string; excerpt: string } | null; // null: assigned, or mentioned in the description
};
```

- `GET /updates?limit=30&after=` answers `{updates: Update[], people: [{userId, name, color}], unread: number, next: string | null}`, newest first. `limit` is 1 to 100.
  `people` has everybody in `actorId` and everybody mentioned in an excerpt. An excerpt has up to 280 characters, never cuts a mention, and ends with `…` when it is shorter than the comment. It is made from the text as it is now, also after an edit.
- `POST /updates/read` with `{taskId}` marks the updates of one task as read, with `{all: true}` all of them. It answers `{unread}`. Add `upTo: <id of the newest update on the screen>`
  so that one that arrives at the same moment stays unread.
- Socket: `updates` `{unread}` goes to all open sockets of the person whenever something is added, read or removed. Fetch the first page again when it is on the screen.
  After a reconnect ask once with `GET /updates`.

## History

`Activity.kind` with its `data`. Every sentence can be made from these.

| Kind | Data |
|---|---|
| `created` | `{listId, listName}` |
| `moved` | `{from, to, fromName, toName}` (list ids and their names at that time) |
| `title`, `priority`, `due` | `{from, to}` (`due`: `YYYY-MM-DD` or `null`) |
| `description`, `archived`, `restored` | `{}` |
| `checklist` | `{done, total}` |
| `assignees` | `{added, removed}` (user ids) |
| `labels` | `{added, removed, names}` (label ids; `names` maps each of them to its name at that time) |

Entries from before the update have no names of lists and labels.

## Details

- **Invitation preview.** `POST /invites/preview` works without a session, so that an invited person sees who invites them, and to what, before signing up.
- **Workspace.** `GET /workspaces/:id` also returns `formerMembers: [{userId,name,color}]`: people who left and still appear on tasks, comments or history.
  `boards` includes archived ones.
- **Stale edits.** `PATCH /tasks/:id` answers `409` only when a field you send was changed after the `version` you send. Changes to different fields both stay.
- **Move.** The task goes right after `afterId`. If that task has just left the list, it goes to the end. `listId` must be on the same board.
  Dropping a task where it already is changes nothing.
- **Lists.** `afterId: null` puts a list first. Tasks of an archived list are hidden with it. Restoring the list sends a `list` event and one `task` event per task.
- **Catching up.** `GET /boards/:id?since=seq` answers `{seq,events}`. When more than 500 events are missing, or they are older than seven days,
  it answers with the whole board instead: check for `events`.
- **Deleted comments.** The text is removed from the stored event too, so `?since=` returns such a `comment` event with an empty `body`, followed by `comment-removed`.
- **Comments.** A `comment` event is a new comment or an [edited](#editing-a-comment) one. `comment` and `comment-removed` events don't come with a `task` event. They carry the task's new `commentCount`.
- **Events** name their board in `boardId`.
- **Limits.** Names 80 characters, label names 40, task title 255, description 10,000, comment 5,000, checklist 100 items of 300, password 8 to 72.
- **Health.** `GET /api/health` answers `{ok:true}` when the database works.

## Socket

The events are in [PLAN.md](PLAN.md#socket-contract), and `updates` is described [above](#updates). Only the `websocket` transport is on; a client has to ask for it (`transports: ["websocket"]`). A refused connection gives `connect_error` with the message `UNAUTHENTICATED`.
`board:join` answers with the newest `seq`; if it is higher than yours, ask for `?since=`. After a reconnect, join again.
The server ends the connection when the session ends, and takes a removed member out of the room at once.
