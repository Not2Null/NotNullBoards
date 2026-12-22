# Architecture of the API

One Node process serves HTTP and Socket.IO. Express handles requests, PostgreSQL holds everything that matters,
and the process keeps only rate-limit counters and open sockets in memory.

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
| `src/routes/` | The endpoints |
| `src/live.js` | Rooms, presence, sending events |
| `src/demo.js`, `src/cleanup.js` | Sample workspaces, and deleting what has run out (every ten minutes) |

## How a change works

1. The server checks the origin, the content type and the session.
2. A transaction locks the board row and then reads the caller's role. Changes to one board run one after the other; different boards don't wait for each other.
3. The mutation id is stored in the same transaction. A copy that arrives meanwhile waits, then gets the stored answer.
4. The change is made, the task version goes up, and the event gets the board's next `seq`. If anything fails, all of it is undone, so `seq` has no gaps.
5. After the commit the process reads the events that weren't sent yet and sends them in order.

A client that misses something asks for `?since=seq`. Events are kept for seven days, mutation ids for two.

**Order.** `position` is a fractional index compared byte by byte (`COLLATE "C"`), unique per list, archived tasks included.
A move writes one row. Keys grow when tasks are dropped again and again into the same gap; they are never shortened.

**Conflicts.** A task remembers the version at which each field last changed. Two people who edit different fields both keep their work; the same field gives `409`.

**Roles.** They are read from the database for every request and every room join, never from the session. A stranger gets `404`, the same as for something that doesn't exist.

## Data

New tables live in the PostgreSQL schema `tickln`. The tables of the first version stay in `public` and are only read.
`002_copy_old_data.sql` copies people (the old password hashes keep working) and gives each owner of tickets a workspace with a board "My tickets".
`legacy_copies` remembers each copied row, so repeating the copy adds only what is new. `npm run migrate` repeats it.
New tickets go to the first list that isn't archived; when all are, a new list "To do" is made. The copy writes events as well,
but the running server doesn't hear about them: an open board shows them after its next change or reconnect.
`003_invite_ids_and_copy.sql` holds the current version of the copy and gives invitation links an id.

Not copied: deleted people and tickets, tickets without an owner, ticket pictures, profile texts and photos, favourites, chat messages,
and the old `workspaces` rows. When two old accounts differ only in the capitals of the email, the older one is copied.

## Commands

In `backend`, with Node 22.9 or newer:

```sh
npm ci
npm test                # PGlite in memory
npm run test:postgres   # the same suite on a real PostgreSQL that npm installs, in a temporary folder
npm run migrate         # run new migrations and copy new old data (stop the local server first when you use PGlite)
npm run dev             # restarts when a file changes
npm start
```

To test against your own server, set `DATABASE_URL_TEST`; each test file makes its own database there and drops it. The user needs the right to create databases.
Settings are listed in `backend/.env.example`. Without any, the server uses port 4000 and a PGlite database in `backend/.data`. Delete that folder to start over.

## Limits to know

- **One process.** Events, presence and rate limits are not shared between processes. Two or more would need a Socket.IO adapter and a shared counter.
- **Visitor addresses.** See [below](#visitor-addresses).
- **Email.** Addresses aren't verified and there is no password reset, because the app sends no email.
- **Invitation links** are stored readable in the database, unlike session tokens.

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
