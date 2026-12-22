# Moving the data of the first version

The new version reads the old tables (`public.users`, `public.tickets`) and copies them into its own schema `tickln`. It never writes to the old ones.
Try it on a copy first. The commands run in `backend/`, with Node and the PostgreSQL client programs (`pg_dump`, `pg_restore`), the same version as the server or newer.

What is copied and what isn't: [ARCHITECTURE.md](ARCHITECTURE.md#data).

## 1. Rehearse

1. Back up the old database. This only reads.
   ```sh
   DATABASE_URL=<old database> npm run backup -- backups/old.dump
   ```
2. Make an empty database somewhere else, never beside real work, and restore into it.
   ```sh
   DATABASE_URL=<rehearsal database> npm run restore -- backups/old.dump
   ```
3. Run the migrations and the copy. Note how long it takes.
   ```sh
   DATABASE_URL=<rehearsal database> npm run migrate
   ```
4. Compare. Every old row is in exactly one line of the answer.
   ```sql
   SELECT 'people' AS what, CASE
       WHEN coalesce(to_jsonb(u)->>'is_deleted', '0') <> '0' THEN 'not copied: deleted'
       WHEN coalesce(trim(u.email), '') = '' THEN 'not copied: no email'
       WHEN c.legacy_id IS NULL THEN 'MISSING'
       WHEN c.new_id IS NULL THEN 'not copied: another account has this email'
       ELSE 'copied' END AS result, count(*)
     FROM public.users u LEFT JOIN tickln.legacy_copies c ON c.kind = 'user' AND c.legacy_id = u.id GROUP BY 1, 2
   UNION ALL
   SELECT 'tickets', CASE
       WHEN coalesce(to_jsonb(t)->>'is_deleted', '0') <> '0' THEN 'not copied: deleted'
       WHEN o.new_id IS NULL THEN 'not copied: nobody it belongs to was copied'
       WHEN c.legacy_id IS NULL THEN 'MISSING'
       WHEN c.new_id IS NULL THEN 'not copied: its workspace was deleted'
       ELSE 'copied' END, count(*)
     FROM public.tickets t LEFT JOIN tickln.legacy_copies c ON c.kind = 'ticket' AND c.legacy_id = t.id
     LEFT JOIN tickln.legacy_copies o ON o.kind = 'user' AND o.legacy_id = t.user_id GROUP BY 1, 2
   ORDER BY 1, 2;
   ```
   `MISSING` must not appear.
5. Start the new version on the rehearsal database, with `MAIL_DIR` set and no mail account, so that nobody gets a message. Sign in as somebody whose old password you know,
   and look at a few boards, also one with special characters and one with due dates.
6. Delete the rehearsal database and `old.dump` when you are done: they hold real people's data.

## 2. The day itself

1. Say when it happens. Stop the old app, so that no ticket is added halfway.
2. Back up again, and keep this file. Try `pg_restore --list` on it.
3. `npm run migrate` with the real `DATABASE_URL`, before the new version starts. It has no time limit there. (The server runs the migrations as well, but answers nothing meanwhile, and a host may think that it hangs.)
4. The comparison from above.
5. Start the new version, sign in, move a task, and look at it from a second browser.

If the old app has to stay up until the end, that works too: tickets added after the copy come over when `npm run migrate` runs once more. What was *changed* in the old app after the copy stays there.

## 3. Going back

- **The migration fails.** Each file runs whole or not at all. The old tables are as they were, so start the old app again.
- **The new version isn't what you want.** Start the old app on the same database. It doesn't see the schema `tickln`, and passwords changed in the new version stay the old ones there.
  What people did in the new version doesn't come along. Before deciding, make a backup.
- **To start over:** after a backup, `DROP SCHEMA tickln CASCADE;` removes everything the new version made, and nothing else. Then run the copy again.
  Never do this once people have worked in it.
- **The old tables are damaged.** Nothing here writes to them, but if it happens: restore the backup from step 2 into a new database and point the app there.

## How long it takes

The copy was timed with made-up data only: 100,000 tickets of 2,000 people took 10 seconds, 10,000 tickets of 200 people 1.3 seconds, and running it again 0.2 seconds
(PostgreSQL 19 on the same computer, AMD Ryzen 5 9600X, Windows 11). A small hosted database that is reached over a network can be many times slower.
Nobody has tried it with a copy of the real database yet. That is what the rehearsal is for.
