import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { checkPassword, hashPassword, newPassword } from "../src/passwords.js";
import { Client, person, testServer } from "./helpers.js";

const verdict = (value) => {
  try {
    return newPassword(value) === value && "ok";
  } catch (problem) {
    return problem.code;
  }
};

test("twelve characters or more, counted as people count them, up to 128", () => {
  assert.equal(verdict("elevenchars"), "PASSWORD_SHORT");
  assert.equal(verdict("🐎🔋📎🌵🎈🧭🪁🌋🧲🎻🪶"), "PASSWORD_SHORT", "eleven signs, although each takes two units");
  assert.equal(verdict("🐎🔋📎🌵🎈🧭🪁🌋🧲🎻🪶🧵"), "ok");
  const long = Array.from({ length: 64 }, (_, i) => String.fromCodePoint(0x4e00 + i * 37)).join("");
  assert.equal(verdict(long + long.split("").reverse().join("")), "ok", "128 characters, 384 bytes");
  assert.equal(verdict(`${long}${long.split("").reverse().join("")}x`), "PASSWORD_LONG");
  for (const value of [undefined, null, 5, {}, ["correct horse"]]) assert.equal(verdict(value), "PASSWORD_SHORT");
});

test("what everybody tries first is refused, ordinary sentences are not", () => {
  for (const easy of ["password1234", "Password2027!", "P4ssw0rd-P4ssw0rd", "passwordpassword", "123456789012", "1234567890987", "abcdefghijkl", "zyxwvutsrqpo", "qwertyuiop12",
    "qwertyuiopasdfghjkl", "1qaz2wsx3edc", "aaaaaaaaaaaa", "121212121212", "horsehorsehorse", "Welcome2024!!", "Summer-Winter-2026", "tickln tickln 1", "Tickln123456", "iloveyou123456",
    "admin administrator", "Liverpool2025!", "correct horse battery staple", "This is my password", "letmeinletmein", "            ", "............", "كلمة المرور 123", "ابتثجحخدذرزسش"]) {
    assert.equal(verdict(easy), "PASSWORD_COMMON", easy);
  }
  for (const good of ["correct horse", "another horse", "correct horse 42", "a brand new horse", "green lamp on the desk", "my summer in a small town", "the year 2024 was loud", "Tr0ub4dor&3-xkcd", "k8#Vq2!mZr5w",
    "قطتي تنام على النافذة", "ein Fahrrad im Regen"]) assert.equal(verdict(good), "ok", good);
});

test("the whole password counts, and the same letters typed on another keyboard are the same", async () => {
  const base = "a sentence that is much longer than the seventy-two bytes bcrypt looks at, ";
  const hash = await hashPassword(`${base}one`, 10);
  assert.match(hash, /^scrypt\$10\$8\$3\$[\w-]{22}\$[\w-]{43}$/);
  assert.notEqual(hash, await hashPassword(`${base}one`, 10), "salted");
  assert.deepEqual(await checkPassword(`${base}one`, hash, 10), { ok: true, old: false });
  assert.deepEqual(await checkPassword(`${base}two`, hash, 10), { ok: false, old: false });
  assert.equal((await checkPassword(`${base}one`, hash, 11)).old, true, "a higher cost later renews it");
  const cafe = await hashPassword("caf\u00e9 at the corner", 10);
  assert.equal((await checkPassword("cafe\u0301 at the corner", cafe, 10)).ok, true);
  assert.deepEqual(await checkPassword("anything", null, 10), { ok: false, old: false });
  assert.equal((await checkPassword("x", "not a hash", 10)).ok, false);
});

test("a new password isn't the person's own name or address, wherever it is chosen", async (ctx) => {
  const server = await testServer();
  ctx.after(() => server.close());
  const c = new Client(server);
  const id = randomUUID().slice(0, 8);
  const account = { name: "Fatima Zahrani", email: `fatima.zahrani.${id}@test.example` };
  const problem = async (method, path, body, field) => (await c.send(method, path, body)).body?.error.problems?.[field]?.code;
  for (const password of ["Fatima Zahrani", "zahrani-1990", account.email, "fatimafatima99"]) {
    assert.equal(await problem("POST", "/auth/register", { ...account, password }, "password"), "PASSWORD_PERSONAL", password);
  }
  assert.equal(await problem("POST", "/auth/register", { ...account, password: "password1234" }, "password"), "PASSWORD_COMMON");
  await c.ok("POST", "/auth/register", { ...account, password: "correct horse" });
  assert.equal(await problem("POST", "/me/password", { current: "correct horse", next: "Zahrani Fatima 1" }, "next"), "PASSWORD_PERSONAL");
  assert.equal(await problem("POST", "/me/password", { current: "correct horse", next: "123456789012" }, "next"), "PASSWORD_COMMON");
  await c.ok("POST", "/auth/forgot", { email: account.email });
  let token;
  for (let i = 0; !token && i < 200; i++) {
    token = (await server.mailsTo(account.email)).map((m) => m.link).find((l) => l.includes("reset"))?.split("#")[1];
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(await problem("POST", "/auth/reset", { token, password: "fatima.zahrani" }, "password"), "PASSWORD_PERSONAL");
  assert.equal((await c.send("POST", "/auth/reset", { token, password: "a brand new horse" })).status, 204, "the link still worked");
});

test("somebody with an old, short password signs in, and gets a new hash without noticing", async (ctx) => {
  const server = await testServer();
  ctx.after(() => server.close());
  const p = await person(server);
  const stored = async () => (await server.sql("SELECT password_hash FROM tickln.users WHERE id = $1", [p.user.id]))[0].password_hash;
  const old = await bcrypt.hash("oldpass", 5);
  await server.sql("UPDATE tickln.users SET password_hash = $2 WHERE id = $1", [p.user.id, old]);
  const login = async (password) => (await new Client(server).send("POST", "/auth/login", { email: p.user.email, password })).status;
  assert.equal(await login("wrong"), 401);
  assert.equal(await stored(), old, "a wrong try changes nothing");
  assert.deepEqual(await Promise.all([login("oldpass"), login("oldpass")]), [200, 200]);
  assert.match(await stored(), /^scrypt\$/);
  assert.deepEqual([await login("oldpass"), await login("oldpasS")], [200, 401]);
  assert.equal((await p.send("GET", "/me")).status, 200, "nobody is signed out by it");
  await p.ok("POST", "/me/password", { current: "oldpass", next: "a brand new horse" });
  assert.deepEqual([await login("oldpass"), await login("a brand new horse")], [401, 200]);
});
