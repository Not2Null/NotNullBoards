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
A move writes one row. Keys grow when tasks are dropped again and again into the same gap, about one character per six drops; they are never shortened.

**Conflicts.** A task remembers the version at which each field last changed. Two people who edit different fields both keep their work; the same field gives `409`.

**Roles.** They are read from the database for every request and every room join, never from the session. A stranger gets `404`, the same as for something that doesn't exist.

## Data

New tables live in the PostgreSQL schema `tickln`. The tables of the first version stay in `public` and are only read.
`002_copy_old_data.sql` copies people (the old password hashes keep working) and gives each owner of tickets a workspace with a board "My tickets".
`legacy_copies` remembers each copied row, so repeating the copy adds only what is new. `npm run migrate` repeats it.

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
- **Visitor addresses.** Rate limits use the visitor's address, so `TRUST_PROXY` must be the exact number of proxies in front of the API.
  Too low and all visitors share one limit; too high and a caller can fake an address.
- **Email.** Addresses aren't verified and there is no password reset, because the app sends no email.
- **Invitation links** are stored readable in the database, unlike session tokens.
