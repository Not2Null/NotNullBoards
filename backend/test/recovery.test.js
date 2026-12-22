import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { Client, ORIGIN, person, testServer, until } from "./helpers.js";

let server;
before(async () => (server = await testServer({ publicUrl: "https://tickln.example" })));
after(() => server?.close());

const tokenOf = (mail) => new URL(mail.link).hash.slice(1);
const mails = (address, subject) => server.mailsTo(address).then((all) => all.filter((m) => m.subject.includes(subject)));
const RESET = "Choose a new", CONFIRM = "Confirm", CHANGED = "was changed";

async function askForReset(address, client = new Client(server), headers) {
  const before = (await mails(address, RESET)).length;
  assert.equal((await client.send("POST", "/auth/forgot", { email: address }, headers)).status, 204);
  return until(async () => (await mails(address, RESET))[before], "the message");
}

test("a forgotten password: the link works once, ends every session, signs nobody in, and says so by mail", async () => {
  const p = await person(server, "Forgetful");
  const elsewhere = new Client(server);
  await elsewhere.ok("POST", "/auth/login", { email: p.user.email, password: "correct horse" });
  const socket = await elsewhere.socket();

  const mail = await askForReset(p.user.email.toUpperCase().replace("TEST.EXAMPLE", "test.example").toLowerCase());
  assert.ok(mail.link.startsWith("https://tickln.example/reset-password#"));
  const token = tokenOf(mail);
  assert.equal((await server.sql("SELECT count(*)::int AS n FROM tickln.mail_links WHERE token_hash = $1", [token]))[0].n, 0, "the database has only a hash");

  const visitor = new Client(server);
  assert.equal((await visitor.send("POST", "/auth/reset/check", { token })).status, 204);
  const weak = await visitor.send("POST", "/auth/reset", { token, password: "short" });
  assert.deepEqual([weak.status, Object.keys(weak.body.error.fields)], [422, ["password"]]);
  assert.equal((await visitor.send("POST", "/auth/reset/check", { token })).status, 204, "a refused password doesn't use the link up");

  // The same link twice at the same moment: one wins.
  const tries = await Promise.all(["a brand new horse", "some other new horse"].map((password) => new Client(server).send("POST", "/auth/reset", { token, password })));
  assert.deepEqual(tries.map((r) => r.status).sort(), [204, 404]);
  assert.equal(tries.find((r) => r.status === 404).body.error.code, "LINK_INVALID");
  assert.ok(tries.every((r) => !r.headers.getSetCookie().some((c) => /tickln_session=[\w-]{43}/.test(c))), "nobody is signed in");
  assert.equal((await visitor.send("POST", "/auth/reset/check", { token })).status, 404);

  assert.equal((await p.send("GET", "/me")).status, 401);
  await until(() => socket.disconnected, "the open socket to end");
  socket.close();
  const password = tries[0].status === 204 ? "a brand new horse" : "some other new horse";
  assert.equal((await visitor.send("POST", "/auth/login", { email: p.user.email, password: "correct horse" })).status, 401);
  await visitor.ok("POST", "/auth/login", { email: p.user.email, password });
  await until(async () => (await mails(p.user.email, CHANGED)).length === 1, "the notice");
});

test("an unknown address gets the same answer, and nothing is sent", async () => {
  const p = await person(server, "Known");
  const c = new Client(server);
  const shape = async (email) => {
    const { status, body, headers } = await c.send("POST", "/auth/forgot", { email });
    return [status, body, [...headers.keys()].filter((k) => k !== "date").sort()];
  };
  assert.deepEqual(await shape("nobody@test.example"), await shape(p.user.email));
  await until(async () => (await mails(p.user.email, RESET)).length === 1);
  assert.deepEqual(await server.mailsTo("nobody@test.example"), []);

  // The answer is on its way before the account is looked up: it comes although the lookup never ends.
  const query = server.db.query;
  let asked = false;
  server.db.query = (sql, params) => (/FROM tickln.users WHERE email/.test(sql) ? ((asked = true), new Promise(() => {})) : query(sql, params));
  try {
    const quick = await Promise.race([c.send("POST", "/auth/forgot", { email: p.user.email }), new Promise((r) => setTimeout(r, 3000, null).unref())]);
    assert.equal(quick?.status, 204);
    await until(() => asked, "the lookup to begin");
  } finally {
    server.db.query = query;
  }
  const demo = new Client(server);
  const { user } = await demo.ok("POST", "/demo");
  await c.ok("POST", "/auth/forgot", { email: user.email });
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(await server.mailsTo(user.email), [], "sample accounts have no mailbox");
  assert.equal((await demo.send("POST", "/me/confirm")).body.error.reason, "DEMO_NO_MAIL");
});

test("a link runs out, and no other link opens it", async () => {
  const p = await person(server, "Late");
  const token = tokenOf(await askForReset(p.user.email));
  const c = new Client(server);
  const reset = (value) => c.send("POST", "/auth/reset", { token: value, password: "a brand new horse" });
  for (const bad of [undefined, "", 5, "x", token.slice(1), "A".repeat(43), { $ne: 1 }]) assert.equal((await reset(bad)).status, 404, String(bad));
  const confirm = tokenOf((await mails(p.user.email, CONFIRM))[0]);
  assert.equal((await reset(confirm)).status, 404, "a link to confirm an address changes no password");
  assert.equal((await c.send("POST", "/auth/confirm", { token })).status, 404);
  await server.sql("UPDATE tickln.mail_links SET expires_at = now() WHERE kind = 'reset'");
  assert.equal((await reset(token)).status, 404);
  assert.equal((await p.send("GET", "/me")).status, 200, "nothing happened to the account");
});

test("nobody can shut somebody out of recovery: links stop counting when they stop working", async () => {
  const p = await person(server, "Pestered");
  const c = new Client(server);
  for (let i = 0; i < 3; i++) await askForReset(p.user.email);
  await c.ok("POST", "/auth/forgot", { email: p.user.email });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await mails(p.user.email, RESET)).length, 3, "a fourth one isn't sent while three work");
  await server.sql(`UPDATE tickln.mail_links SET created_at = created_at - interval '31 minutes', expires_at = expires_at - interval '31 minutes'
    WHERE kind = 'reset' AND user_id = $1`, [p.user.id]);
  const token = tokenOf(await askForReset(p.user.email));
  assert.equal((await c.send("POST", "/auth/reset/check", { token })).status, 204);
});

test("a new password ends the links that were sent for another one", async () => {
  const p = await person(server, "Careful");
  const token = tokenOf(await askForReset(p.user.email));
  await p.ok("POST", "/me/password", { current: "correct horse", next: "a brand new horse" });
  const c = new Client(server);
  assert.equal((await c.send("POST", "/auth/reset/check", { token })).status, 404);
  assert.equal((await c.send("POST", "/auth/reset", { token, password: "a stranger's horse" })).status, 404);
  await c.ok("POST", "/auth/login", { email: p.user.email, password: "a brand new horse" });
});

test("the Host header can't put another site into the link", async () => {
  const p = await person(server, "Host");
  const { port } = new URL(server.url);
  await new Promise((resolve, reject) => {
    const req = request({ port, host: "127.0.0.1", method: "POST", path: "/api/auth/forgot",
      headers: { Host: "evil.example", "X-Forwarded-Host": "evil.example", Origin: ORIGIN, "Content-Type": "application/json" } }, (res) => {
      assert.equal(res.statusCode, 204);
      res.resume().on("end", resolve);
    });
    req.on("error", reject).end(JSON.stringify({ email: p.user.email }));
  });
  const [mail] = await until(async () => { const all = await mails(p.user.email, RESET); return all.length && all; });
  assert.equal(new URL(mail.link).host, "tickln.example");
  assert.ok(!mail.text.includes("evil"));
});

test("nobody can fill a mailbox, and a new link doesn't break the one before", async () => {
  const p = await person(server, "Flooded");
  const first = await askForReset(p.user.email);
  for (let i = 0; i < 6; i++) await new Client(server).ok("POST", "/auth/forgot", { email: p.user.email });
  await until(async () => (await mails(p.user.email, RESET)).length === 3);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await mails(p.user.email, RESET)).length, 3);
  assert.equal((await new Client(server).send("POST", "/auth/reset", { token: tokenOf(first), password: "a brand new horse" })).status, 204);
  const [, second] = await mails(p.user.email, RESET);
  assert.equal((await new Client(server).send("POST", "/auth/reset/check", { token: tokenOf(second) })).status, 404, "using one ends the others");

  // The first link to confirm the address came with the account. Who is signed in is told when nothing more goes out.
  const q = await person(server, "Impatient");
  const answers = [];
  for (let i = 0; i < 3; i++) answers.push((await q.send("POST", "/me/confirm")).status);
  assert.deepEqual(answers, [204, 204, 429]);
  await until(async () => (await mails(q.user.email, CONFIRM)).length === 3);
});

test("an address is confirmed with the link from the first message, in the language of the browser", async () => {
  const c = new Client(server);
  c.cookie = "tickln-lang=ar";
  const { user } = await c.ok("POST", "/auth/register", { name: "ليلى", email: "layla@test.example", password: "correct horse" });
  const [mail] = await until(async () => { const all = await server.mailsTo(user.email); return all.length && all; });
  assert.match(mail.subject, /أكّد/);
  assert.ok(!mail.text.includes("ليلى"), "the name somebody chose isn't in the message");
  assert.equal((await c.ok("GET", "/me/account")).emailConfirmed, false);
  assert.equal((await new Client(server).send("POST", "/auth/confirm", { token: tokenOf(mail) })).status, 204, "also from another browser");
  assert.equal((await c.ok("GET", "/me/account")).emailConfirmed, true);
  assert.equal((await c.send("POST", "/auth/confirm", { token: tokenOf(mail) })).status, 404, "once");
  await c.ok("POST", "/me/confirm");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await server.mailsTo(user.email)).length, 1, "a confirmed address gets no second link");
});

test("changing the password sends a notice; asking too often is refused", async () => {
  const p = await person(server, "Changer");
  await p.ok("POST", "/me/password", { current: "correct horse", next: "another horse" });
  await until(async () => (await mails(p.user.email, CHANGED)).length === 1);
  const strict = await testServer({ limits: { login: 9, address: 2, register: 1, demo: 9 } });
  try {
    const c = new Client(strict);
    const ask = () => c.send("POST", "/auth/forgot", { email: "a@test.example" }).then((r) => r.status);
    assert.deepEqual([await ask(), await ask()], [204, 429]);
    const guess = () => c.send("POST", "/auth/reset", { token: "A".repeat(43), password: "a brand new horse" }).then((r) => r.status);
    assert.deepEqual([await guess(), await guess(), await guess()], [404, 404, 429]);
  } finally {
    await strict.close();
  }
});
