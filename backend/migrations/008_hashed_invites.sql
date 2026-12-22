-- Invitation links are stored as a hash, like session tokens. Links that are out keep working: this is the hash the server computes from them.
ALTER TABLE tickln.invites RENAME COLUMN token TO token_hash;
UPDATE tickln.invites SET token_hash = encode(sha256(convert_to(token_hash, 'UTF8')), 'hex');

-- The answers remembered for repeated requests held the same links readable.
UPDATE tickln.mutations SET body = body #- '{invite,token}' WHERE body #> '{invite,token}' IS NOT NULL;
