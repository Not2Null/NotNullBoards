# Tickln

A shared task board for small teams. Everybody sees a change the moment it is made.

![The sample board: four lists with tasks, labels, due dates and people](docs/images/board.png)

## What it does

- **Boards.** Workspaces with several boards, lists and tasks. Tasks have people, labels, a priority, a due date, a checklist, comments and a history.
- **Live.** Changes, comments and who is looking at the board reach every open screen. After a lost connection the board catches up with exactly what it missed.
- **Two people, one task.** Edits of different fields both stay. If two people change the same field, the second one sees both versions and decides.
- **Roles.** Owner, admin, member and viewer, checked on the server for every request. People join with a link that works for seven days; open links are listed in the workspace settings and can be withdrawn there.
- **Moving tasks.** By mouse, by touch (hold a task to pick it up) or with the keyboard alone. Moves to another list and archiving can be undone.
- **Find.** Search, filters and a sortable list view. Filters are part of the address, so a filtered view can be shared.
- **English and Arabic**, with the whole interface running from right to left in Arabic.
- **Your account.** A forgotten password by mail, open sessions that can be ended, a download of everything of yours, and deleting the account.
- **Light and dark**, and a phone layout that shows one list at a time.
- **Demo.** One button opens a private sample workspace with made-up people. It is deleted after 24 hours.

<img src="docs/images/phone.png" alt="The board on a phone, one list at a time" width="260">

## Run it

You need Node 22.9 or newer. There is no database to install: without settings, the API keeps its data in a local PGlite folder.

```sh
npm run setup
npm run dev
```

Open http://localhost:3000 and choose **Try the demo**.

To use PostgreSQL, copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`.

For a real team: [Running Tickln](docs/RUNNING.md) covers settings, Docker, updates, backups and what to watch.

## Check it

| Command | What it runs |
|---|---|
| `npm test` | API tests (access rights, simultaneous changes, live events, old data, failures) and unit tests of the board logic |
| `npm run test:postgres --prefix backend` | The same API tests on a real PostgreSQL |
| `npm run check` | Types and lint |
| `npm run test:browser` | Builds the app, starts it with an empty database and drives it in Chrome, with two people on one board. `TICKLN_BROWSER=firefox` or `webkit` for the others |
| `npm run test:load --prefix backend` | Not a test: measures how fast changes reach 200 people on 20 boards |

`.github/workflows/checks.yml` runs all of these except the last on GitHub, and starts the Docker images.

## How it is built

| Part | With |
|---|---|
| `backend/` | Express 5, Socket.IO, PostgreSQL or PGlite |
| `frontend/` | Next.js 16, React 19, TypeScript, CSS Modules, dnd-kit, Zustand |

Every change runs in one transaction together with a numbered event. Browsers apply events strictly in order and ask for the gap when a number is missing.
More in [Architecture](docs/ARCHITECTURE.md), [API](docs/API.md), [Design](docs/DESIGN.md), the [plan and contract](docs/PLAN.md), and [what is proven and what isn't](docs/PRODUCTION.md).

## Limits

- On a public host where the web server reaches the API through the API's public address, all visitors may share one rate limit. [Architecture](docs/ARCHITECTURE.md#visitor-addresses) says when and what to do.
- Several API processes can share one PostgreSQL. With the local PGlite database there is one process.
- Without mail settings, messages (a new password, confirming an address) are written into the folder `backend/.mail` instead of being sent.
- Changes made while offline are not sent later. A title or description that couldn't be saved stays in the task until it is saved or discarded, but not after reloading the page or signing out.

- Tested in Chrome, Firefox and Playwright’s WebKit on a computer and at phone size, not on real phones or in Safari itself.

## Who made it

[Rashedalfoqha](https://github.com/Rashedalfoqha) and [Malekqandeel](https://github.com/Malekqandeel) built the first version together as NotNullBoards.
Version 2 rebuilds it on the same stack and copies the people and tickets of the first version; the old tables are only read.
