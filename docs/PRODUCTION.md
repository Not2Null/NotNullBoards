# Tickln: from working to ready for real people

Goal: a small team can trust it with its work, find it easy from the first minute, and one developer can run it.
Every line is either done and tested, or listed under "Not done". No change may weaken what the tests already prove (order, conflicts, roles).

Branches, each with its own pull request on top of the one before, so they can be read:
1. `tickln-2`: the rebuild plus the fixes from the independent review
2. `tickln-experience`: design and the whole journey, in English and Arabic
3. `tickln-production`: running it safely
4. later: import from other tools

## 2. Experience

Principles, from what other teams published:
- Structure is felt, not seen: fewer borders and icons, calmer sidebar, the work in front (Linear, March 2026).
- Three inputs make a theme: base, accent, contrast (Linear, 2024).
- One column at a time on a phone, the others one tap away; long press to drag, and always a way to move without dragging (37signals Card Table; WCAG 2.5.7, technique G219).
- The empty first board is part of the introduction: add one task, invite one person, see it move.

The details are in [EXPERIENCE.md](EXPERIENCE.md).

## 3. Running it safely

| What | How | Proof |
|---|---|---|
| More than one process | Events are already rows with a `seq`. After a commit: `NOTIFY` with the board id (delivered after commit, in commit order, below 8000 bytes). Each process reads the new rows and serves its own sockets. `LISTEN` needs its own direct connection, not one from a transaction pooler; after it reconnects it catches up by `seq`. Presence rows carry a process heartbeat and expire. Rate limits in PostgreSQL. PGlite stays the one-process mode. | Two API processes on one PostgreSQL: move on one, seen on the other; kill one, the browser moves over and catches up; cut the `LISTEN` connection |
| Sticky sessions | Not needed when the browser uses WebSocket only (Socket.IO docs). That gives up the polling fallback, so a clear message and retry is shown where WebSocket is blocked. The upgrade through `next start` is not documented by Next, so a test guards it | Browser suite asserts the transport |
| Email | A maintained mail package, SMTP or a provider's HTTP API (free Render services block SMTP ports). Without settings, messages go to a local folder | Tests read the message and use its link |
| Password reset, address check | Random token, stored hashed, single use, short life; same answer and timing for unknown addresses; link built from `APP_ORIGIN`; no automatic sign-in; ends every session; a notice by email (OWASP Forgot Password) | Reuse, expiry, unknown address, Host header |
| Passwords | At least 12 characters, up to 128, common ones refused from a list shipped with the server | |
| Invitation links | Stored hashed, listed and withdrawn in settings | |
| Account | Open sessions, end one or all, delete the account, download my data | |
| Logs and health | One JSON line per request with an id that error answers also carry; live and ready checks; no bodies, tokens or addresses | |
| Content Security Policy | Nonces force every page to be rendered per request, so choose per route; hash support in Next is experimental. Decide by measuring | Browser suite fails on any violation |
| Backup | Backup and restore commands. The restore test needs a real `pg_dump`; if none can run here, it runs in CI and is marked so | Row counts and a sign-in after the restore |
| Old database | A rehearsal of the copy on a restored backup, longer time limit for that step, written steps back | Needs a copy of the real data |
| Release | Dockerfiles without root, compose file, GitHub Actions: types, lint, all suites on both databases, browser suite, audit, image build. Docker isn't on this computer, so images are proven only in CI | Green run |
| Load | 200 people on 20 boards, p50/p95/p99 from click to the other screen | Numbers with the machine |

### State

| Step | State | Where it is tested |
|---|---|---|
| Several processes | Done | `backend/test/processes.test.js`: two real processes on one PostgreSQL. A move on one is seen on the other, tries are counted together, `LISTEN` is cut while things happen, a process is killed and its people move over through a balancer without sticky sessions |
| WebSocket only | Done | `smoke.mjs` counts the requests: one WebSocket through `next start`, no polling. `blocked.mjs`: the message, saving while blocked, Try again. `live.test.js`: the server refuses polling and other websites |
| Email | Done; not tried with a real provider | `mail.test.js`: SMTP and the HTTP API against local stand-ins (encryption, retry, giving up), the folder, both languages |
| Password reset, address check | Done | `recovery.test.js`: reuse, two at once, expiry, wrong kind of link, unknown address, Host header, sessions ended, limits. `forgot.mjs`: the screens with the links from the messages, in both languages |
| Passwords | Done, with a short list written by hand. A larger list of common passwords can be added later | `passwords.test.js`: length, common ones and patterns, own name and address at all three places, old short passwords still sign in and get a new hash |
| Account | Done | `own-data.test.js`: sessions, the download, deleting (own workspaces go, teams go on, the only owner can't leave, two at once, old tickets, every table searched for the name). `account.mjs`: the screens |
| Logs and health | Done. The stop is tested with a signal on Linux and macOS and with a message on Windows, where processes can't answer to signals | `operations.test.js`: a line for each request without anything private, an error found by the number of its answer, both checks, a process that finishes its work before it ends |
| Content Security Policy | Done, with a number (nonce) for each answer ([why](#content-security-policy-numbers-or-hashes)) | `security.mjs`: the policy and the other headers, and that a script, a handler, a `javascript:` link, `eval` and a call to another website don't run. Every browser test fails when the browser reports a violation |
| Backup | Commands done (`npm run backup`, `npm run restore`). **The round trip through them hasn't run yet**: it needs `pg_dump`, which isn't on this computer, so it runs in the first CI run. What was proven here: once, by hand, the output of `pg_dump` 19 (its WebAssembly build) loaded into PostgreSQL 19 with every row count equal, people signed in, and tasks could be added | `backup.test.js`: refusing a database that isn't empty, missing programs, browsers that were open during a restore; and in CI the whole round trip, with the old tables and a file that is cut off |
| Old database | [Guide](OLD-DATABASE.md) done, its steps tried with made-up data. Not tried with a copy of the real one, which only the owners can make | The comparison in the guide ran on 100,000 made-up tickets; `backup.test.js`: migrations have no time limit |
| Images and automatic checks | Written, **not run yet**: Docker isn't on this computer, and the workflow runs only once it is on GitHub. Here the steps of both images were done by hand (only the files they get, production packages, the standalone web server), started on PostgreSQL, and three browser tests passed against them | `.github/workflows/checks.yml`: types, lint, unit tests, audit, the API on PGlite and PostgreSQL 16 and 19 with the backup round trip, the browser suite in three parts, and both images started together with two API processes, browser tests, backup, restore and an orderly stop |
| Invitation links | Done | `secrets.test.js` reads every table and finds no link and no session, also not in the remembered answers; links from before keep working |

### Content Security Policy: numbers or hashes

Both ways were built and measured on 22 December 2026 with `next start` (Next.js 16.5.3, AMD Ryzen 5 9600X, Windows 11), one run each.

| | A number for each answer | Hashes (`experimental.sri`) |
|---|---|---|
| Scripts Chrome refused on `/sign-in` | 0 | 4, and the page didn't come to life: Next puts hashes on its files but not on the data it writes into the page |
| Pages a second, eight at a time: `/`, `/sign-in`, `/account` | 307, 425, 459 | 334, 398, 425 |
| 95 of 100 answers within, one at a time | 18.2, 16.8, 16.8 ms | 17.4, 17.2, 17.0 ms |
| Size | 1.2 to 1.4 kB more | |

The usual price of numbers is that no page can be made in advance. Here none is anyway, because the language comes with the request. The differences in time are no larger than between two runs.
Style attributes stay allowed: colours of labels and the place of a dragged task are set that way, and they can't run anything.

## Not done, on purpose

File uploads (paid storage and scanning), billing, calendar sync, editing or reading without a connection (a cached board could show up for the next person), single sign-on.

## Decided by the owners

Hosting, database, domain and mail accounts (a free Render database is deleted after 30 days plus 14, so not for real work), merging, and a licence.
