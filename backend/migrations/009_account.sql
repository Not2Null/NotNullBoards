-- Sessions can be listed and ended one by one. Only the name of the browser and the system are kept, no address and no full User-Agent.
ALTER TABLE tickln.sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE tickln.sessions ADD COLUMN seen_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE tickln.sessions ADD COLUMN browser text;
ALTER TABLE tickln.sessions ADD COLUMN system text;

-- Somebody who deleted their account but wrote something in a team that goes on: the row stays without name, address and password.
ALTER TABLE tickln.users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE tickln.users ADD COLUMN deleted_at timestamptz;
