-- A comment can be changed by its author. The version keeps two devices from overwriting each other.
ALTER TABLE tickln.comments ADD COLUMN version integer NOT NULL DEFAULT 1, ADD COLUMN edited_at timestamptz;
