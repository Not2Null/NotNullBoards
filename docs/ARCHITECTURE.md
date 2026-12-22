# Architecture of the API

A Node process serves HTTP and Socket.IO. Express handles requests, PostgreSQL holds everything that matters, and a process keeps
only its open sockets in memory. [Several processes](#several-processes) can share one PostgreSQL; with PGlite there is one.

```
browser ── /api ────────► Express ──► one transaction ──► PostgreSQL or PGlite
        ◄─ /socket.io ── Socket.IO ◄── after the commit, read the new events back in order
```

| File in `backend/` | Job |
|---|---|
| `index.js`, `src/server.js` | Start, middleware, clean shutdown |
| `src/db.js` | One small interface over `pg` and PGlite: `query`, `tx`, `snapshot` |
| `src/migrate.js`, `migrations/` | Numbered SQL files, each run once in its own transaction |
| `src/session.js` | Cookie, hashed tokens |
| `src/work.js` | Roles, board lock, mutation ids, numbered events. Every change passes through `commands()` |
| `src/routes/` | The endpoints. `mine.js` has what belongs to one person across workspaces |
| `src/errors.js`, `src/validate.js` | The one list of errors with their stable reasons, and the rules for fields |
| `src/updates.js` | Mentions and updates: who gets one, reading them, counting the unread |
| `src/live.js` | Rooms, presence, sending events, catching up |
| `src/bus.js` | Messages between processes: `LISTEN`, `NOTIFY` and noticing a dead line |
| `src/rate-limits.js` | Counts tries in the database |
| `src/backup.js` | `npm run backup` and `npm run restore` |
| `src/demo.js`, `src/cleanup.js` | Sample workspaces, and deleting what has run out (every ten minutes) |

## How a change works

1. The server checks the origin, the content type and the session.
2. A transaction locks the board row and then reads the caller's role. Changes to one board run one after the other; different boards don't wait for each other.
3. The mutation id is stored in the same transaction. A copy that arrives meanwhile waits, then gets the stored answer.
4. The change is made, the task version goes up, and the event gets the board's next `seq`. If anything fails, all of it is undone, so `seq` has no gaps.
5. After the commit every process reads the events it hasn't sent yet and sends them in order.

An update for a person ("assigned", "mentioned", "commented") is written in step 4, in the same transaction. After the commit the process counts
the person's unread updates and sends the number to all their sockets, one count after the other, so the last number sent is the newest.

A client that misses something asks for `?since=seq`. Events are kept for seven days, mutation ids for two.

**Order.** `position` is a fractional index compared byte by byte (`COLLATE "C"`), unique per list, archived tasks included.
A move writes one row. Keys grow when tasks are dropped again and again into the same gap; they are never shortened.

**Conflicts.** A task remembers the version at which each field last changed. Two people who edit different fields both keep their work; the same field gives `409`. A comment has one version for its text, which only its author can change.

**Locks.** Whoever changes a workspace or its members locks the workspace first and then its boards in the order of their ids. A change on a board locks only the board.
It must never wait for the workspace after that, or the two block each other. A foreign key to `workspaces` would do exactly that when a row is inserted,
so `updates` finds its workspace through the task and the board. Removing a member waits for the running changes on all boards and then deletes the person's updates;
a change that comes later doesn't find the member any more. The row of a person comes last, after workspaces and boards, and before the links sent to them.
Whoever makes or joins a workspace, or changes their name or password, holds it and stops when the account was deleted meanwhile.

**Roles.** They are read from the database for every request and every room join, never from the session. A stranger gets `404`, the same as for something that doesn't exist.

## Several processes

A change that has something to tell writes messages: `{type: "board", id, seq}`, `workspace`, `joined`, `left`, `deleted`, `unread`, `sessions`, `presence`.
They are announced with `NOTIFY` inside the same transaction, so PostgreSQL hands them out after the commit, in the order of the commits, or never.
They carry ids only. Each process, also the one that made the change, does what they say to its own sockets; for a board it reads the rows after the last `seq` it sent.

- **`LISTEN` has a connection of its own.** It can't go through a transaction pooler: set `DATABASE_URL_DIRECT` when `DATABASE_URL` does.
  Each process sends itself a message every ten seconds. If it doesn't hear it, the log says so and it connects again.
- **After a break** what was announced is gone. The process then compares its sockets with the database: missing events by `seq`, ended sessions, lost memberships, presence and unread numbers.
  Only rooms from before that comparison are corrected. What somebody opens meanwhile was checked when it was opened.
- **What fails is done again**, after a quarter of a second and then more slowly up to five seconds: reading events, counting updates, catching up, presence, telling the others. Otherwise a board would look live and stay behind.
- **A lost message shows nobody too much.** A dead connection is noticed only after up to twenty seconds, and until then a removal somewhere else may not have arrived.
  So before events or the list of people go out to a board, the process looks up which of its sockets still have a session and a membership there: one short query.
  The other messages have ids and a number only, no content.
- **Presence.** Each process writes who looks at a board there (`tickln.presence`) and renews its row in `tickln.processes` every ten seconds.
  After thirty seconds without that, the others clear its people away; until then they are shown. With each renewal a process compares its rows with who is really there and writes them again if needed.
  A process that stops in order removes itself.
- **Rate limits** are counted in `tickln.rate_limits`, under a hash instead of the address or email. If the database can't be reached, signing in isn't possible anyway.
- `NOTIFY` makes commits that announce something wait for each other for a moment. That is no limit at the size this is made for ([numbers](PRODUCTION.md)).

- **WebSocket only.** Long polling would need every request of a browser to reach the same process, so it is off on both sides and no sticky sessions are needed.
  Where WebSocket is blocked, the board says so and offers to try again; changes are still saved over HTTP.

`test/processes.test.js` starts two real processes on one PostgreSQL and moves, cuts and kills.

## What a page may run

`frontend/proxy.ts` makes a new number for each page and sends the Content Security Policy with it. Only scripts that carry the number run, and what those load.
A new inline script needs `nonce` as in `app/layout.tsx`; anything from another website needs a line in the policy. The other headers (no frames, no guessing of types, `Referrer-Policy`,
HTTPS for half a year once a request came over HTTPS) are in `next.config.mjs`. The API sends its own through `helmet`.
If the browser refuses something in a test, the test fails.

## Data

New tables live in the PostgreSQL schema `tickln`. The tables of the first version stay in `public` and are only read.
`002_copy_old_data.sql` copies people (the old password hashes keep working) and gives each owner of tickets a workspace with a board "My tickets".
`legacy_copies` remembers each copied row, so repeating the copy adds only what is new. `npm run migrate` repeats it.
New tickets go to the first list that isn't archived; when all are, a new list "To do" is made. The copy writes events as well,
but the running server doesn't hear about them: an open board shows them after its next change or reconnect.
`003_invite_ids_and_copy.sql` holds the current version of the copy and gives invitation links an id.
`004_experience.sql` adds the list for finished work, the board of an invitation, mentions and updates. It marks the finished list on existing boards
only where the name is certain ([the rule](API.md#the-list-for-finished-work)). "Done" on a board that a later copy makes is marked by `src/migrate.js`.

`005_comment_edits.sql` gives comments a version and the time of the last edit. Older texts aren't kept, also not in the stored events.

`007_mail_links.sql` holds the links sent by mail: only a hash of the secret, what the link is for, and until when it works.
The secret stands after `#` in the link, so it reaches no server log. Links are built from `APP_ORIGIN`, never from the `Host` header.

`009_account.sql` lets sessions be listed (browser and system by name, no address) and lets a person be deleted. If anything they wrote remains, `users` keeps a row with an id and nothing else about them.
Not reached by deleting: the tables of the first version, which are only read, and backups.

`010_answers_without_names.sql` takes the name of the person out of the remembered answer to a new role. It is looked up when the answer is needed again.

**Backups** hold the whole database except sessions, links sent by mail, presence and rate limits: a session that was ended or a link that was used must not work again after a restore.
So everybody signs in again. Restoring works only into an empty database, whole or not at all, and adds a million to the `seq` of every board:
a browser that was open during the restore knows events the backup doesn't, and with the jump it reads the board afresh.
What happened after the backup is undone, also what people did on purpose: a deleted account is back, a withdrawn invitation works until it runs out, and a changed password is the old one.

`mentions` remembers who was ever mentioned on a task, so that the name can still be shown when the person has left. `updates` has no copy of texts:
titles, names and excerpts are read when they are shown. Rows go with their task or comment, and with the membership. Read ones are kept.

Not copied: deleted people and tickets, tickets without an owner, ticket pictures, profile texts and photos, favourites, chat messages,
and the old `workspaces` rows. When two old accounts differ only in the capitals of the email, the older one is copied.

## Commands

In `backend`, with Node 22.9 or newer:

```sh
npm ci
npm test                # PGlite in memory
npm run test:postgres   # the same suite on a real PostgreSQL that npm installs, in a temporary folder
npm run migrate         # run new migrations and copy new old data (stop the local server first when you use PGlite)
npm run backup          # the whole PostgreSQL database into backups/, or into the file you name after --
npm run restore -- backups/tickln-….dump   # into an empty database
npm run dev             # restarts when a file changes
npm start
```

To test against your own server, set `DATABASE_URL_TEST`; each test file makes its own database there and drops it. The user needs the right to create databases.
Settings are listed in `backend/.env.example`. Without any, the server uses port 4000 and a PGlite database in `backend/.data`. Delete that folder to start over.

## Limits to know

- **Updates in many workspaces.** The number of unread updates is counted each time, not stored. With 320,000 updates and 150,000 tasks a request took about 30 ms.
- **Removing a member** writes one event for each task they were assigned to. With very many tasks this takes a moment, and the boards wait.

- **Visitor addresses.** See [below](#visitor-addresses).
- **Messages** wait in memory, not in the database, because they carry a link that must not be stored readable. Three tries within 17 seconds; if the process dies before, the person asks again.
- **Unconfirmed addresses** limit nothing. Somebody can register with an address that isn't theirs; whoever has the mailbox takes the account over with "Forgot your password?".
- **Passwords** are hashed with scrypt (N 2^15, r 8, p 3: 32 MB for each, four at a time). Accounts from before have a bcrypt hash until their next sign-in, which replaces it.
  Until then a sign-in for them takes a different time than for others. That tells a stranger no more than registering does, which says when an address is taken.
- **Common passwords** are refused by a short list and a few patterns, both written by hand. A larger list can go into `PHRASES` in `common-passwords.js`.
- **Invitation links** are stored as a hash since `008_hashed_invites.sql`. Links that were out keep working. Backups from before it hold links that were readable, for the seven days each one lives.
  While an update runs, a process with the old version can't open or make invitations; everything else goes on.
  The token stands after `#` and travels in request bodies, so no log has it. Links in the old form (`/invite/<token>`) still open: the log of a proxy in front, if it writes addresses,
  then has that address and with it a link that works until it expires or is withdrawn, at most seven days. Whoever minds withdraws the old links in the settings.

## Visitor addresses

In production the API allows, per address: 60 sign-ins in 15 minutes (and 10 failed ones for the same account), 10 new accounts an hour and 10 demos an hour.
It learns the address from `X-Forwarded-For`, and `TRUST_PROXY` says which part of that header to believe.

The Next.js server passes the header on as it came and doesn't add the address it was called from. So the API sees:

| Way to the API | `X-Forwarded-For` at the API |
|---|---|
| visitor, host's proxy, Next.js, host's proxy, API | visitor, Next.js server |
| caller, host's proxy, API (its public address) | anything the caller wrote, caller |

- **`TRUST_PROXY=1`** believes only the last entry. Behind a host's proxy, which writes that entry, nobody can fake it, but everybody who comes through the web server counts as one address
  and shares the limits above. Without any proxy in front of the API, leave `TRUST_PROXY` empty: a caller could write the entry. This is the setting in `backend/render.yaml`: safe, but ten new accounts an hour for the whole site.
- **`TRUST_PROXY=2`** would give every visitor their own limit through the web server, but anybody who calls the API directly could invent an address
  for each try. Use it only when the API can't be reached except through the web server.
- **`TRUST_PROXY=<addresses>`**, separated by commas, skips the listed proxies and takes the first address that isn't one of them.
  List the host's proxy in front of the API and the web server's own outgoing address, for example `loopback, 10.0.0.0/8, 203.0.113.7`.
  This is right for both ways. It needs an outgoing address that belongs to your web server alone: with one that is shared with other
  customers of the host, those could fake addresses.

The header a host's proxy writes was not checked on Render itself; look at it there before changing the setting.
