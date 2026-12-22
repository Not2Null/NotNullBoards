# API

The endpoint table and the types are in [PLAN.md](PLAN.md#http-contract). This page adds what a client needs on top of them.

## Requests

- Base path `/api`, JSON in and out. The session cookie is `tickln_session`; the browser sends it by itself.
- Every `POST`, `PATCH` and `DELETE` needs `Content-Type: application/json` and an `Origin` the server accepts, also without a body.
  Locally that is `localhost` or `127.0.0.1` on any port, in production the addresses in `APP_ORIGIN`.
- `X-Mutation-Id: <uuid>` makes a change safe to repeat. The same person, id and request get the first answer again and nothing runs twice.
  Ids are kept for two days. A change that failed is not remembered, so it can be tried again with the same id.
  Not used by `/auth/*` and `/demo`.
- Success is `200` with a body or `204` without one.

Try it with the server running (`npm start` in `backend`):

```sh
curl -c jar.txt -X POST -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' http://localhost:4000/api/demo
curl -b jar.txt http://localhost:4000/api/me
```

## Errors

`message` can be shown to people. `fields` has one message per wrong field.

| Status | Codes |
|---|---|
| 400 | `BAD_JSON`, `BAD_REQUEST`, `BAD_MUTATION_ID` |
| 401 | `UNAUTHENTICATED`, `BAD_CREDENTIALS` |
| 403 | `FORBIDDEN`, `BAD_ORIGIN`, `DEMO_ACCOUNT` (sample accounts have no password and can't join a real workspace) |
| 404 | `NOT_FOUND` (also for things you may not see), `INVITE_INVALID` |
| 409 | `TASK_STALE` (with `current`), `TASK_ARCHIVED` (with `current`), `LIST_ARCHIVED`, `BOARD_ARCHIVED`, `EMAIL_TAKEN`, `LAST_OWNER`, `LIMIT_REACHED` |
| 413, 415 | `TOO_LARGE`, `JSON_ONLY` |
| 422 | `VALIDATION` (with `fields`), `MUTATION_REUSED` (same id, different request) |
| 429 | `TOO_MANY_TRIES` (with a `Retry-After` header) |
| 500, 503 | `INTERNAL`, `UNAVAILABLE`, `DEMO_BUSY` |

## Roles

| | viewer | member | admin | owner |
|---|---|---|---|---|
| Read boards, leave the workspace | yes | yes | yes | yes |
| Change boards, lists, tasks, labels; comment; delete own comments | | yes | yes | yes |
| Rename the workspace, invite and manage members and viewers, delete any comment | | | yes | yes |
| Manage admins and owners, delete the workspace | | | | yes |

A workspace always keeps at least one owner. An invitation link works for seven days and for several people.
Removing somebody withdraws all open links of the workspace; changing a role withdraws that person's links.

## Details

- **Invitation preview.** `GET /invites/:token` works without a session, so that an invited person sees the workspace name before signing up.
- **Workspace.** `GET /workspaces/:id` also returns `formerMembers: [{userId,name,color}]`: people who left and still appear on tasks, comments or history.
  `boards` includes archived ones. New workspaces and boards start empty.
- **Stale edits.** `PATCH /tasks/:id` answers `409` only when a field you send was changed after the `version` you send. Changes to different fields both stay.
- **Move.** The task goes right after `afterId`. If that task has just left the list, it goes to the end. `listId` must be on the same board.
  Dropping a task where it already is changes nothing.
- **Lists.** `afterId: null` puts a list first. Tasks of an archived list are hidden with it. Restoring the list sends a `list` event and one `task` event per task.
- **Catching up.** `GET /boards/:id?since=seq` answers `{seq,events}`. When more than 500 events are missing, or they are older than seven days,
  it answers with the whole board instead: check for `events`.
- **Comments.** `comment` and `comment-removed` events don't come with a `task` event, so count them on the task yourself.
- **Archive.** `GET /boards/:id/archive` returns archived lists and tasks that were archived one by one.
- **Activity.** Newest first, at most 200. Kinds and their `data`:
  `created {listId}`, `moved {from,to}` (list ids), `title`, `priority`, `due` `{from,to}`, `assignees`, `labels` `{added,removed}` (ids),
  `checklist {done,total}`, `description {}`, `archived {}`, `restored {}`.
- **Limits.** Names 80 characters, label names 40, task title 255, description 10,000, comment 5,000, checklist 100 items of 300, password 8 to 72.
- **Health.** `GET /api/health` answers `{ok:true}` when the database works.

## Socket

The events are in [PLAN.md](PLAN.md#socket-contract). A refused connection gives `connect_error` with the message `UNAUTHENTICATED`.
`board:join` answers with the newest `seq`; if it is higher than yours, ask for `?since=`. After a reconnect, join again.
The server ends the connection when the session ends, and takes a removed member out of the room at once.
