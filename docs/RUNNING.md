# Running Tickln for a team

For whoever keeps it alive. How it works inside is in [ARCHITECTURE.md](ARCHITECTURE.md); what is tested and what isn't, in [PRODUCTION.md](PRODUCTION.md).

Four things run: a **web app** (Next.js), one or more **API processes** (Node), a **PostgreSQL** database, and something in front that speaks **HTTPS**.
People only ever reach the web app; it passes `/api` and `/socket.io` on to the API.

## What a host needs

| | Needs |
|---|---|
| In front | HTTPS, WebSocket connections that stay open for hours, and an `X-Forwarded-For` header that it writes itself |
| Web app | Node 22.9 or newer, about 200 MB of memory. Must reach the API; the address is set **when it is built** (`TICKLN_API_ORIGIN`) |
| API | Node 22.9 or newer, about 300 MB (hashing passwords takes up to 128 MB for a moment). Nothing on its disk matters |
| PostgreSQL | 16 or newer. Tested with 19; the checks on GitHub use 16, 18 and 19. Up to 11 connections for each API process. One of them stays open for good and can't go through a transaction pooler |
| Mail | SMTP, or an account at Resend for hosts that close the SMTP ports. Your domain needs the SPF and DKIM entries that the provider names, or messages land in spam |

A free plan is fine to look at it, not for work: free services sleep, which ends every connection, and a free Render database is deleted after 30 days plus 14.

## Settings

For the API, as environment variables. [`backend/.env.example`](../backend/.env.example) has them all with their defaults.

| Setting | |
|---|---|
| `NODE_ENV=production` | Always. Secure cookies, real rate limits, and it refuses to start without the next two |
| `DATABASE_URL` | `postgres://user:password@host:5432/name`, with `?sslmode=verify-full` when the database is on another computer |
| `APP_ORIGIN` | The address people open, for example `https://tickln.example`. Requests from other pages are refused, and links in messages begin with it |
| `MAIL_FROM` with `SMTP_URL` or `RESEND_API_KEY` | Without them nobody can get back in after forgetting a password |
| `MAIL_DIR` | Only to try it out without mail: messages become files in this folder. The links in them work, so in production nothing is written unless you set it |
| `DATABASE_URL_DIRECT` | Only if `DATABASE_URL` goes through a transaction pooler |
| `TRUST_PROXY` | Which proxies to believe about a visitor's address. Read [Visitor addresses](ARCHITECTURE.md#visitor-addresses) first: too low, and all visitors share one limit; too high, and anybody can get around it |
| `DRAIN_MS` | How long a process that is stopping still answers. A little more than the time between two checks of your proxy, when you run more than one |

Never put the values into the repository. Both `.env` files are ignored by git.

## First start with Docker

Everything on one computer. These steps run in the checks on GitHub.

```sh
cp .env.example .env      # then fill in APP_ORIGIN and POSTGRES_PASSWORD, and mail
docker compose up -d --build --wait
```

The web app listens on `127.0.0.1:3000` only. Put your HTTPS proxy in front. With Caddy that is two lines (not tried here):

```
tickln.example {
	reverse_proxy 127.0.0.1:3000
}
```

To try it without a proxy, leave `APP_ORIGIN=http://localhost:3000`, and use Chrome or Firefox: in production the session
cookie is `Secure`, and WebKit (tested as Playwright's build, not in Safari) doesn't send such a cookie over plain http, so
creating an account lands on the sign-in page again. With HTTPS in front this doesn't arise. More API processes: `docker compose up -d --scale api=2`.

## First start without Docker

```sh
cd backend && npm ci --omit=dev
NODE_ENV=production DATABASE_URL=… APP_ORIGIN=… npm run migrate
NODE_ENV=production DATABASE_URL=… APP_ORIGIN=… npm start        # port 4000, or PORT

cd frontend && npm ci
TICKLN_API_ORIGIN=http://127.0.0.1:4000 npm run build
npm start                                                       # port 3000
```

For Render, `backend/render.yaml` describes the API. Nobody has deployed this version there yet.

**The data of the first version** is copied from `public.users` and `public.tickets` when the API starts on that database. Rehearse it first: [OLD-DATABASE.md](OLD-DATABASE.md).

## Then check

1. `/api/health/ready` answers `{"ok":true,…}`.
2. Register, make a board, open it in a second browser and move a task. The board says **Live**.
3. Use "Forgot your password?" and wait for the message.
4. The log has no line with `"level":"error"`.

## Updating

1. Back up.
2. `git pull`, then `docker compose up -d --build --wait`. Without Docker: `npm ci`, `npm run migrate`, build the web app, restart both.

The API runs new migrations when it starts. Each is applied whole or not at all, and two processes that start together take turns. Open boards connect again by themselves and catch up.
**There is no way back in the database.** To return to an older version, restore the backup from step 1; what was done since is lost.

The base images and the actions are pinned to exact versions, so they stay as old as they are until somebody raises them. Look every month: `npm outdated` and `npm audit` in both folders,
the two `node:` lines in the Dockerfiles, and the `postgres:` line in `compose.yaml`. A new main version of PostgreSQL needs a backup and a restore, not just a new number.

## Backup

With Docker:

```sh
mkdir -p backups
(umask 077; docker compose run --rm -T api sh -c 'node src/backup.js backup /tmp/b.dump >&2 && cat /tmp/b.dump' > backups/tickln.part) \
  && mv backups/tickln.part backups/tickln.dump
```

Without: `npm run backup --prefix backend` writes `backups/tickln-<time>.dump`. It needs `pg_dump`, the same version as the server or newer.
It goes to the same server as the app, however the address is written, and checks its certificate as strictly. When `pg_dump` finds no list of authorities (`sslrootcert` "system" needs version 16 or newer),
name a file with `?sslrootcert=/path/ca.pem` in the address.

- Do it every night with `cron` or your host's scheduler, and copy the file **to another place**. Nothing here does that for you, and nothing deletes old files.
- The file holds everybody's work, names, addresses and hashed passwords. Encrypt it where it is stored, and delete it after the time you promised people: somebody who deleted their account is still in it.
- Try a restore before you need one, and again every few months.

## Restoring

Always into a new, empty database; the command refuses any other. With Docker:

```sh
docker compose stop web api
docker compose exec -T db createdb -U tickln tickln_new
docker compose run --rm -T api sh -c 'cat > /tmp/b.dump && DATABASE_URL="${DATABASE_URL}_new" node src/backup.js restore /tmp/b.dump' < backups/tickln.dump
docker compose exec -T db psql -U tickln -d postgres -c 'ALTER DATABASE tickln RENAME TO tickln_old' -c 'ALTER DATABASE tickln_new RENAME TO tickln'
docker compose up -d --wait
```

Without: make an empty database, `DATABASE_URL=<new> npm run restore --prefix backend -- backups/….dump`, and point the API there.

It prints how many rows each table has. Everybody has to sign in again. [What else comes back](ARCHITECTURE.md#data) that people had removed on purpose: accounts, invitations, old passwords.
Keep `tickln_old` until you are sure, then drop it.

## What to watch

| Look at | It means |
|---|---|
| `/api/health/ready` isn't 200 | The process has no database, doesn't hear the others, or is stopping. Send no visitors there. Don't restart it for that; it connects again by itself |
| `/api/health/live` doesn't answer | The process hangs. Restart it |
| Lines with `"level":"error"` | Something for you. People see "(Error number …)"; the same number is the `id` of the line |
| `The LISTEN connection hears nothing` | `DATABASE_URL` goes through a transaction pooler. Set `DATABASE_URL_DIRECT` |
| `No mail settings` or a message that couldn't be sent | Nobody gets a link for a new password |
| `"status":429` in many lines | An attack, or `TRUST_PROXY` is too low and everybody shares one limit |
| Size of the database, free space, age of the last backup | Nothing in Tickln tells you |

There is one JSON line for each request, without bodies, addresses or tokens. `"ms"` is how long it took; more than 500 again and again is worth a look.

## When something is wrong

- **The board says that live updates are blocked.** Something between the browser and the web app doesn't let WebSocket through: your proxy, or a company network. Work is still saved.
- **Everybody is signed out after each deployment.** They shouldn't be: sessions are in the database. Look whether `DATABASE_URL` points to a new one.
- **"This request didn't come from Tickln."** `APP_ORIGIN` isn't exactly what people see in the address bar.
- **Signing in works and is forgotten at once.** The cookie is only sent over HTTPS.
- **A person can't get in and mail doesn't work.** There is no administrator's back door. Fix mail.
