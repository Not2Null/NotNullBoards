-- Several API processes on one database: who is running, who looks at a board there, and one count of tries for all of them.

CREATE TABLE tickln.processes (
  id uuid PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()  -- renewed all the time; a process that stops doing it counts as gone
);

-- No foreign keys: writing a row must never wait for somebody who has locked the board or the person.
CREATE TABLE tickln.presence (
  process_id uuid NOT NULL,
  board_id uuid NOT NULL,
  user_ids jsonb NOT NULL,
  PRIMARY KEY (process_id, board_id)
);
CREATE INDEX ON tickln.presence (board_id);

CREATE TABLE tickln.rate_limits (
  key text PRIMARY KEY,                       -- hashed, because it is made of addresses and emails
  hits integer NOT NULL,
  resets_at timestamptz NOT NULL
);
CREATE INDEX ON tickln.rate_limits (resets_at);