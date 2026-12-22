-- Links that are sent by mail: for a new password, and to confirm an address. Each works once.
ALTER TABLE tickln.users ADD COLUMN email_confirmed_at timestamptz;

CREATE TABLE tickln.mail_links (
  token_hash text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('reset', 'confirm')),
  user_id uuid NOT NULL REFERENCES tickln.users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON tickln.mail_links (user_id, kind);
CREATE INDEX ON tickln.mail_links (expires_at);
