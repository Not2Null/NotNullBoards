-- An open invitation can be listed and withdrawn by its id. The token stays with whoever got the link.
ALTER TABLE tickln.invites ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;

-- The same copy as in 002, with two differences: late tickets go to the first list that isn't archived (a new one when all are),
-- and it returns the lists and tasks it made, so that src/migrate.js can write their events. The old tables are only read.
DROP FUNCTION tickln.copy_old_data();
CREATE FUNCTION tickln.copy_old_data() RETURNS TABLE (made text, made_id uuid) LANGUAGE plpgsql AS $copy$
DECLARE
  rec record;
  old jsonb;
  person uuid;
  space uuid;
  board uuid;
  todo uuid;
  num integer;
  place text COLLATE "C";
  last text COLLATE "C";
  colors text[] := ARRAY['#2563eb', '#0f766e', '#b45309', '#be123c', '#7c3aed', '#15803d', '#0369a1', '#a21caf'];
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.tickets') IS NULL THEN
    RETURN;
  END IF;

  -- Rows are read as JSON because the old schema changed its column names over time.
  FOR rec IN EXECUTE 'SELECT u.id::bigint AS id, to_jsonb(u) AS old FROM public.users u
      WHERE NOT EXISTS (SELECT 1 FROM tickln.legacy_copies c WHERE c.kind = ''user'' AND c.legacy_id = u.id) ORDER BY u.id'
  LOOP
    old := rec.old;
    CONTINUE WHEN coalesce(old->>'is_deleted', '0') <> '0' OR coalesce(trim(old->>'email'), '') = '';
    person := NULL;
    INSERT INTO tickln.users (name, email, password_hash, color)
    VALUES (
      left(coalesce(nullif(trim(old->>'username'), ''),
        nullif(trim(concat_ws(' ', old->>'first_name', old->>'last_name')), ''),
        split_part(trim(old->>'email'), '@', 1)), 80),
      lower(trim(old->>'email')), old->>'password', colors[1 + rec.id % 8])
    ON CONFLICT (email) DO NOTHING RETURNING id INTO person;
    INSERT INTO tickln.legacy_copies VALUES ('user', rec.id, person);
  END LOOP;

  -- Old tickets had an owner and nothing else, so each owner gets a workspace with one board for them.
  FOR rec IN EXECUTE 'SELECT t.id::bigint AS id, to_jsonb(t) AS old, c.new_id AS person, c.legacy_id AS old_person
      FROM public.tickets t JOIN tickln.legacy_copies c ON c.kind = ''user'' AND c.legacy_id = t.user_id AND c.new_id IS NOT NULL
      WHERE NOT EXISTS (SELECT 1 FROM tickln.legacy_copies d WHERE d.kind = ''ticket'' AND d.legacy_id = t.id) ORDER BY t.id'
  LOOP
    old := rec.old;
    CONTINUE WHEN coalesce(old->>'is_deleted', '0') <> '0';

    SELECT c.new_id INTO board FROM tickln.legacy_copies c WHERE c.kind = 'board' AND c.legacy_id = rec.old_person;
    IF NOT FOUND THEN
      INSERT INTO tickln.workspaces (name)
        SELECT left(u.name, 60) || '''s workspace' FROM tickln.users u WHERE u.id = rec.person RETURNING id INTO space;
      INSERT INTO tickln.members (workspace_id, user_id, role) VALUES (space, rec.person, 'owner');
      INSERT INTO tickln.boards (workspace_id, name) VALUES (space, 'My tickets') RETURNING id INTO board;
      INSERT INTO tickln.lists (board_id, name, position)
        VALUES (board, 'To do', 'a0'), (board, 'In progress', 'a1'), (board, 'Done', 'a2');
      INSERT INTO tickln.legacy_copies VALUES ('board', rec.old_person, board);
    END IF;

    INSERT INTO tickln.legacy_copies VALUES ('ticket', rec.id, NULL);
    -- The owner may have deleted that workspace since; the ticket then stays in the old table only.
    PERFORM 1 FROM tickln.boards b WHERE b.id = board FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    SELECT l.id INTO todo FROM tickln.lists l WHERE l.board_id = board AND NOT l.archived ORDER BY l.position LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO tickln.lists (board_id, name, position)
        SELECT board, 'To do', coalesce(max(l.position) || 'V', 'a0') FROM tickln.lists l WHERE l.board_id = board RETURNING id INTO todo;
      made := 'list'; made_id := todo; RETURN NEXT;
    END IF;
    UPDATE tickln.boards b SET last_number = last_number + 1 WHERE b.id = board RETURNING last_number INTO num;

    -- 'c' and three digits is a whole number in the fractional-index format, so the app can add tasks around it.
    SELECT 'c' || string_agg(substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (num / p.size) % 62 + 1, 1), '' ORDER BY p.size DESC)
      INTO place FROM (VALUES (3844), (62), (1)) AS p(size);
    -- People may have moved tasks to the end since the first copy. A longer key always sorts after its beginning.
    SELECT max(t.position) INTO last FROM tickln.tasks t WHERE t.list_id = todo;
    IF last >= place THEN
      place := last || 'V';
    END IF;

    INSERT INTO tickln.tasks (board_id, list_id, number, position, title, description, priority, due_on, created_by, created_at, updated_at)
    VALUES (board, todo, num, place,
      coalesce(nullif(trim(old->>'title'), ''), 'Untitled ticket'),
      coalesce(old->>'description', ''),
      CASE WHEN old->>'priority' ~* 'urgent|critical' THEN 'urgent' WHEN old->>'priority' ~* 'high' THEN 'high'
        WHEN old->>'priority' ~* 'med|normal' THEN 'medium' WHEN old->>'priority' ~* 'low' THEN 'low' ELSE 'none' END,
      (old->>'end_at')::timestamp::date, rec.person,
      coalesce((old->>'created_at')::timestamp AT TIME ZONE 'UTC', now()),
      coalesce((old->>'created_at')::timestamp AT TIME ZONE 'UTC', now()))
    RETURNING id INTO person;
    UPDATE tickln.legacy_copies SET new_id = person WHERE kind = 'ticket' AND legacy_id = rec.id;
    made := 'task'; made_id := person; RETURN NEXT;
  END LOOP;
END
$copy$;
