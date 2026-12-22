/** Deletes what has run out: sample workspaces with their people, sessions, invitations, old events and mutation ids. */
export async function cleanUp({ db, live }) {
  const gone = await db.tx(async (q) => {
    const { rows } = await q("SELECT id FROM tickln.workspaces WHERE expires_at <= now() ORDER BY id FOR UPDATE");
    const workspaces = [];
    for (const { id } of rows) {
      const boards = await q("SELECT id FROM tickln.boards WHERE workspace_id = $1 ORDER BY id FOR UPDATE", [id]);
      await q("DELETE FROM tickln.workspaces WHERE id = $1", [id]);
      workspaces.push({ type: "deleted", workspaceId: id, boardIds: boards.rows.map((b) => b.id) });
    }
    await live.announce(q, workspaces);
    return workspaces;
  });
  await live.deliver(gone);
  await db.query("DELETE FROM tickln.users WHERE demo AND expires_at <= now()");
  await db.query("DELETE FROM tickln.sessions WHERE expires_at <= now()");
  await db.query("DELETE FROM tickln.invites WHERE expires_at <= now()");
  await db.query("DELETE FROM tickln.rate_limits WHERE resets_at <= now()");
  await db.query("DELETE FROM tickln.mail_links WHERE expires_at <= now() - interval '1 hour'"); // until then they count for how many were sent
  await db.query("DELETE FROM tickln.mutations WHERE created_at < now() - interval '2 days'");
  await db.query("DELETE FROM tickln.events WHERE created_at < now() - interval '7 days'");
  live.endExpired();
}
