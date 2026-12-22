-- Everything new lives in its own schema, so the old tables (users, tickets, workspaces, ...) stay as they are.

CREATE TABLE tickln.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text,                       -- null: nobody can sign in with a password (sample people)
  color text NOT NULL,
  demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz                    -- set on sample people only
);

CREATE TABLE tickln.sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON tickln.sessions (user_id);
CREATE INDEX ON tickln.sessions (expires_at);

CREATE TABLE tickln.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz                    -- set on sample workspaces only
);

CREATE TABLE tickln.members (
  workspace_id uuid NOT NULL REFERENCES tickln.workspaces ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX ON tickln.members (user_id);

CREATE TABLE tickln.invites (
  token text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES tickln.workspaces ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
  created_by uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON tickln.invites (workspace_id);
CREATE INDEX ON tickln.invites (created_by);

CREATE TABLE tickln.labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES tickln.workspaces ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL CHECK (color IN ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'grey')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX labels_name ON tickln.labels (workspace_id, lower(name));

CREATE TABLE tickln.boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES tickln.workspaces ON DELETE CASCADE,
  name text NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  seq integer NOT NULL DEFAULT 0,           -- number of the last event
  last_number integer NOT NULL DEFAULT 0,   -- number of the last task
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON tickln.boards (workspace_id);

-- Positions are compared byte by byte, the same way JavaScript compares them.
CREATE TABLE tickln.lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES tickln.boards ON DELETE CASCADE,
  name text NOT NULL,
  position text COLLATE "C" NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  UNIQUE (board_id, position)
);

CREATE TABLE tickln.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES tickln.boards ON DELETE CASCADE,
  list_id uuid NOT NULL REFERENCES tickln.lists ON DELETE CASCADE,
  number integer NOT NULL,
  position text COLLATE "C" NOT NULL,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}', -- version at which each field last changed
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
  due_on date,
  checklist jsonb NOT NULL DEFAULT '[]',
  archived boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES tickln.users,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_id, position),
  UNIQUE (board_id, number)
);
CREATE INDEX ON tickln.tasks (created_by);

CREATE TABLE tickln.task_assignees (
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  ord integer NOT NULL,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX ON tickln.task_assignees (user_id);

CREATE TABLE tickln.task_labels (
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  label_id uuid NOT NULL REFERENCES tickln.labels ON DELETE CASCADE,
  ord integer NOT NULL,
  PRIMARY KEY (task_id, label_id)
);
CREATE INDEX ON tickln.task_labels (label_id);

CREATE TABLE tickln.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES tickln.users,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON tickln.comments (task_id, created_at);
CREATE INDEX ON tickln.comments (user_id);

CREATE TABLE tickln.activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tickln.tasks ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES tickln.users,
  kind text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON tickln.activity (task_id, created_at);
CREATE INDEX ON tickln.activity (user_id);

CREATE TABLE tickln.events (
  board_id uuid NOT NULL REFERENCES tickln.boards ON DELETE CASCADE,
  seq integer NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, seq)
);
CREATE INDEX ON tickln.events (created_at);

-- The first answer to each client mutation id, so a repeated request changes nothing.
CREATE TABLE tickln.mutations (
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  id uuid NOT NULL,
  fingerprint text NOT NULL,
  status integer,
  body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX ON tickln.mutations (created_at);
