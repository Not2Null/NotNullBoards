-- The list for finished work: at most one per board. Tasks in it are never overdue.
ALTER TABLE tickln.lists ADD COLUMN finished boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX lists_finished ON tickln.lists (board_id) WHERE finished;

-- Existing boards: only where the name leaves no doubt, and only when one open list has such a name. The rest stays unmarked.
-- Each marked list gets an event, so that a screen that comes back after the update hears of it.
DO $mark$
DECLARE
  rec record;
  num integer;
BEGIN
  FOR rec IN
    SELECT (array_agg(l.id))[1] AS id, l.board_id,
      (SELECT m.user_id FROM tickln.members m JOIN tickln.boards b ON b.workspace_id = m.workspace_id
       WHERE b.id = l.board_id AND m.role = 'owner' ORDER BY m.joined_at LIMIT 1) AS owner
    FROM tickln.lists l
    WHERE NOT l.archived AND lower(trim(l.name)) IN ('done', 'finished', 'completed', 'مكتملة')
    GROUP BY l.board_id HAVING count(*) = 1
  LOOP
    UPDATE tickln.lists SET finished = true WHERE id = rec.id;
    UPDATE tickln.boards SET seq = seq + 1 WHERE id = rec.board_id RETURNING seq INTO num;
    INSERT INTO tickln.events (board_id, seq, payload)
      SELECT rec.board_id, num, jsonb_build_object('seq', num, 'boardId', rec.board_id, 'mutationId', NULL, 'userId', rec.owner, 'type', 'list',
        'list', jsonb_build_object('id', l.id, 'boardId', l.board_id, 'name', l.name, 'position', l.position, 'archived', l.archived, 'finished', true))
      FROM tickln.lists l WHERE l.id = rec.id;
  END LOOP;
END
$mark$;

-- An invitation may name the board where the person lands. The link still opens the whole workspace.
ALTER TABLE tickln.invites ADD COLUMN board_id uuid REFERENCES tickln.boards ON DELETE SET NULL;
CREATE INDEX ON tickln.invites (board_id);

-- Who was ever mentioned on a task, so that the name can be shown after the person has left.
CREATE TABLE tickln.mentions (
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX ON tickln.mentions (user_id);

-- News for one person. The workspace isn't a column: a foreign key to it would wait for whoever removes a member,
-- who in turn waits for the board that this change has locked.
CREATE TABLE tickln.updates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,    -- who gets it
  actor_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,   -- who did it
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  comment_id uuid REFERENCES tickln.comments ON DELETE CASCADE,       -- null: assigned, or mentioned in the description
  kind text NOT NULL CHECK (kind IN ('assigned', 'mentioned', 'commented')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz,
  CHECK (user_id <> actor_id)
);
CREATE INDEX ON tickln.updates (user_id, id DESC);
CREATE INDEX updates_unread ON tickln.updates (user_id) WHERE read_at IS NULL;
CREATE INDEX ON tickln.updates (task_id, user_id);
CREATE INDEX ON tickln.updates (actor_id);
CREATE UNIQUE INDEX updates_comment ON tickln.updates (comment_id, user_id) WHERE comment_id IS NOT NULL;
CREATE UNIQUE INDEX updates_description ON tickln.updates (task_id, user_id) WHERE kind = 'mentioned' AND comment_id IS NULL;
