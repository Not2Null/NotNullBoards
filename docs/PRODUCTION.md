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
| Email | A maintained mail package, SMTP or a provider's HTTP API (free Render services block SMTP ports). Without settings, messages go to a local folder; in production only if `MAIL_DIR` names one | Tests read the message and use its link |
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
| Several processes | Done | `backend/test/processes.test.js`: two real processes on one PostgreSQL. A move on one is seen on the other, tries are counted together, `LISTEN` is cut while things happen, a process is killed and its people move over through a balancer without sticky sessions. `live-repair.test.js` makes single statements fail or wait: reads that fail are repeated, a board opened while the process catches up stays live, a late heartbeat costs nobody their place, and somebody who was removed gets nothing more even when the message about it is lost |
| WebSocket only | Done | `smoke.mjs` counts the requests: one WebSocket through `next start`, no polling. `blocked.mjs`: the message, saving while blocked, Try again. `live.test.js`: the server refuses polling and other websites |
| Email | Done; not tried with a real provider | `mail.test.js`: SMTP and the HTTP API against local stand-ins (encryption, retry, giving up), the folder, both languages. That only the account of the server can read the files is tested only on Linux, so it first runs with the next checks on GitHub |
| Password reset, address check | Done | `recovery.test.js`: reuse, two at once, expiry, wrong kind of link, unknown address, Host header, sessions ended, limits, no way for a stranger to block it, links ended by a new password. `account-races.test.js`: a sign-in that overlaps with a new password. `forgot.mjs`: the screens with the links from the messages, in both languages |
| Passwords | Done, with a short list written by hand. A larger list of common passwords can be added later | `passwords.test.js`: length, common ones and patterns, own name and address at all three places, old short passwords still sign in and get a new hash |
| Account | Done | `own-data.test.js`: sessions, the download, deleting (own workspaces go, teams go on, the only owner can't leave, two at once, old tickets, every table searched for the name). Only what the person was shown is deleted; if a team changed meanwhile, nothing is. `account-races.test.js`: nothing can be made, joined or renamed with an account that is just being deleted. `account.mjs`: the screens |
| Logs and health | Done. The stop is tested with a signal on Linux and macOS and with a message on Windows, where processes can't answer to signals | `operations.test.js`: a line for each request without anything private, an error found by the number of its answer, both checks, a process that finishes its work before it ends |
| Content Security Policy | Done, with a number (nonce) for each answer ([why](#content-security-policy-numbers-or-hashes)) | `security.mjs`: the policy and the other headers, and that a script, a handler, a `javascript:` link, `eval` and a call to another website don't run. Every browser test fails when the browser reports a violation |
| Backup | Done (`npm run backup`, `npm run restore`). The round trip needs `pg_dump`, which isn't on this computer; it passed on GitHub with PostgreSQL 16, and with 18 in the images. `pg_dump` gets the server and the strictness about certificates from the same client the app uses, so both go to one database; the round trip with that rule first runs with the next push | `backup.test.js`: addresses written in every way, refusing a database that isn't empty, missing programs, browsers that were open during a restore; and in CI the whole round trip, with the old tables and a file that is cut off |
| Old database | [Guide](OLD-DATABASE.md) done, its steps tried with made-up data. Not tried with a copy of the real one, which only the owners can make | The comparison in the guide ran on 100,000 made-up tickets; `backup.test.js`: migrations have no time limit |
| Images and automatic checks | Done. Docker isn't on this computer; all checks passed on GitHub on 22 December 2026 (commit `abb069e`). What changed after that runs there with the next push | `.github/workflows/checks.yml`: types, lint, unit tests, audit, the API on PGlite and PostgreSQL 16 and 19 with the backup round trip, the browser suite in three parts, and both images started together with two API processes, browser tests, backup, restore and an orderly stop |
| Load | Done ([numbers](#load)) | `npm run test:load --prefix backend` measures it again |
| Dragging with 300 tasks | Several times faster ([numbers](#dragging-with-300-tasks)). The goal of 20 ms a frame was reached in one round only, so it isn't reliably met | `long-lists.mjs`: far down a list of 80 with the keyboard, into the middle of another, with the mouse at the edge, focus and announcements, and that slips out of view aren't touched. `drag.mjs`, `touch.mjs`, `arabic.mjs` as before |
| Guide for running it | Done: [RUNNING.md](RUNNING.md). Its Docker steps are the ones in the workflow, and passed there | |
| Invitation links | Done | `secrets.test.js` reads every table and finds no link and no session, also not in the remembered answers; links from before keep working. The token is in no address: `access.test.js` looks at every route, `invite.mjs` at every request of the browser, from the link through registering to joining |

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

### Load

200 people on 20 boards, half of each team on the other of two API processes, one PostgreSQL 19, everything on one computer (AMD Ryzen 5 9600X, 6 cores, Windows 11),
22 December 2026. The computer was also running other work and more than 80% busy, so these are not best cases. No change failed.

| | p50 | p95 | p99 |
|---|---|---|---|
| 40 changes a second for 20 s, until each other connection has it | 22 ms | 28 ms | 35 to 51 ms |
| 100 changes a second for 10 s | 13 to 14 ms | 24 to 30 ms | 26 to 284 ms |
| Meanwhile in two Chromes, from Enter in one until the task is drawn in the other (about 170 times) | 21 ms | 25 to 27 ms | 68 to 80 ms |

Two runs each. Between real computers the way through the network comes on top. An API process used at most 282 MB, the web app 133 MB.

### Dragging with 300 tasks

Four lists of 75, Chrome with its CPU slowed four times, a drag through three lists, old and new version in turn. Time for a frame, 95 of 100:

| | Before | Now |
|---|---|---|
| Mouse, computer more than 80% busy | 225 to 263 ms | 31 ms |
| Mouse in Arabic, the same | 256 to 325 ms | 31 to 50 ms |
| Finger on a phone, the same | 200 to 206 ms | 25 to 31 ms |
| Mouse, two rounds with less other work (how much wasn't noted) | 131, 500 ms | 19, 38 ms |
| Mouse in Arabic, the same rounds | 219, 569 ms | 25, 25 ms |
| Finger, the same rounds | 131, 231 ms | 19, 25 ms |

The best round of the old version was 81 ms with the mouse and 113 ms with a finger. The computer was never free for a measurement without other work.
The earlier 44 to 62 ms were measured in another way, so they don't compare with these.

Two causes. dnd-kit tells every part inside it about every change under the pointer, so all 300 slips were drawn again; now it sits beside the lists, and only slips near the view are connected to it.
And the browser prepared every icon and every cut text again for each frame, also those far out of view; while something is held, far slips now draw only their title, and each list is a layer of its own.
What is left is mostly the browser's own drawing.

## Browsers

On 23 December 2026 all 29 browser files passed on Windows 11 in Chrome, in Firefox 153 and in WebKit 26.5, the last two being
Playwright’s own builds. `TICKLN_BROWSER=firefox` or `webkit` chooses the engine; `TICKLN_PLAYWRIGHT` names the `index.mjs` of a
Playwright whose builds are on the computer, when those of `playwright-core` aren’t. A check an engine can’t make is printed with
the reason: dragging with a finger (only Chrome can move one in a test), and in this WebKit the date field and forced colours.
On a busy computer `long-lists.mjs` in WebKit sometimes counts 37 to 39 of its 40 quick steps with the keyboard: a press is lost,
and the place announced is still the real one. Two more failures in WebKit were seen once each and not reproduced, so their cause
isn’t known: in `arabic.mjs` the field for a new task ended up empty with no task made, and in `task-modes.mjs` the task on the
board could not be clicked within ten seconds.

`long-lists.mjs` also found a fault that isn't WebKit’s: with three copies of it running side by side the board sometimes gave up during
a drag with the keyboard (React error 185, too many updates in a row). Fixed in `components/board/dragging.tsx`; three copies side
by side is how to look for it again.

## Not proven

- The whole API suite on PostgreSQL 18. It runs on 16 and 19; on 18 the images are started, with three browser tests, a backup and a restore.
- A backup over an encrypted connection (`sslmode=verify-full`).
- No message went through a real mail provider.
- The old data was never copied from the real database, only from made-up rows.
- Not on a real phone, and not in Safari itself. On an iPhone and a Mac, look at: signing in, the date field, dragging with a
  finger, tapping a name to mention, the clipboard, Arabic letters and bold text (Playwright’s WebKit on Windows draws the fonts
  at normal weight and sets some Arabic words unevenly), and the lists and check boxes, which WebKit draws its own way.
- In the workflow Firefox runs on Linux and WebKit on a Mac, each with seven of the 29 files, not all of them.
  On the Mac the Arabic text is drawn evenly, with its marks in place. The date field there doesn’t go on to the next part by itself:
  that takes an arrow or Tab, on any page.
- No HTTPS proxy and no host was tried with this version.

## Not done, on purpose

File uploads (paid storage and scanning), billing, calendar sync, editing or reading without a connection (a cached board could show up for the next person), single sign-on.

## Decided by the owners

Hosting, database, domain and mail accounts (a free Render database is deleted after 30 days plus 14, so not for real work), merging, and a licence.
