import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer as createHttp } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { KINDS, localeOf, LOCALES, writeMail } from "../src/mail-texts.js";
import { createMailer } from "../src/mail.js";

const LINK = "https://tickln.example/reset#abc";
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const quiet = (ctx) => ctx.mock.method(console, "error", () => {});

test("every message exists in both languages, as text and as a page, with the link in both", () => {
  for (const kind of KINDS) for (const locale of LOCALES) {
    const { subject, text, html } = writeMail(kind, locale, kind === "accountDeleted" ? null : LINK);
    assert.ok(subject && text && html, `${kind} ${locale}`);
    if (kind !== "accountDeleted") assert.ok(text.includes(LINK) && html.includes(`href="${LINK}"`));
    assert.match(html, locale === "ar" ? /lang="ar" dir="rtl"/ : /lang="en" dir="ltr"/);
    assert.equal(/[\u0600-\u06ff]/.test(subject), locale === "ar");
    assert.ok(!/undefined|null/.test(text + html));
  }
  assert.ok(writeMail("reset", "en", 'https://x.example/"><script>').html.includes("&quot;&gt;&lt;script&gt;"));
});

test("the language is the saved choice, then the browser's", () => {
  const req = (cookie, accept) => ({ headers: { cookie }, acceptsLanguages: (...known) => known.find((l) => accept.startsWith(l)) ?? false });
  assert.equal(localeOf(req("a=b; tickln-lang=ar", "en")), "ar");
  assert.equal(localeOf(req("tickln-lang=xx", "ar-JO")), "ar");
  assert.equal(localeOf(req(undefined, "de")), "en");
});

test("without settings a message is a file that can be read", async (ctx) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-mail-"));
  ctx.after(() => rm(dir, { recursive: true, force: true }));
  const mail = await createMailer({ from: "T <t@x.example>", dir });
  mail.send("reset", { to: "ana@x.example", locale: "ar", link: LINK });
  await mail.close();
  const files = await readdir(dir);
  assert.deepEqual(files.map((f) => path.extname(f)).sort(), [".html", ".txt"]);
  const text = await readFile(path.join(dir, files.find((f) => f.endsWith(".txt"))), "utf8");
  assert.ok(text.startsWith("To: ana@x.example\nSubject: ") && text.includes(LINK));
});

test("only this account may read the files, because the links in them work", { skip: process.platform === "win32" && "Windows has no such modes" }, async (ctx) => {
  const top = await mkdtemp(path.join(tmpdir(), "tickln-mail-"));
  ctx.after(() => rm(top, { recursive: true, force: true }));
  const dir = path.join(top, "mail");
  const mail = await createMailer({ from: "T <t@x.example>", dir });
  mail.send("reset", { to: "ana@x.example", locale: "en", link: LINK });
  await mail.close();
  const mode = async (file) => (await stat(file)).mode & 0o777;
  assert.equal(await mode(dir), 0o700);
  for (const file of await readdir(dir)) assert.equal(await mode(path.join(dir, file)), 0o600);
});

test("in production a message without mail settings is stored only where MAIL_DIR says", async (ctx) => {
  const live = { NODE_ENV: "production", DATABASE_URL: "postgres://x", APP_ORIGIN: "https://tickln.example" };
  assert.equal(loadConfig({ ...live, MAIL_DIR: "/srv/mail" }).mail.dir, "/srv/mail");
  assert.equal(loadConfig(live).mail.dir, null);
  const lines = [];
  for (const method of ["log", "warn", "error"]) ctx.mock.method(console, method, (text) => lines.push(text));
  const mail = await createMailer({ ...loadConfig(live).mail, wait: [0] });
  assert.equal(mail.real, false);
  mail.send("reset", { to: "ana@x.example", locale: "en", link: LINK });
  await mail.close();
  assert.equal(lines.length, 1);
  assert.ok(/nobody gets this message/.test(lines[0]) && !lines[0].includes("ana@") && !lines[0].includes(LINK.split("#")[1]), lines[0]);
});

test("SMTP: the message arrives with both parts, and an address the server refuses isn't tried again", async (ctx) => {
  const log = quiet(ctx);
  const got = [];
  // Just enough of a mail server.
  const server = createServer((socket) => {
    let data = null;
    socket.write("220 test\r\n");
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      if (data !== null) {
        data += chunk;
        if (data.endsWith("\r\n.\r\n")) {
          got.push(data);
          data = null;
          socket.write("250 ok\r\n");
        }
        return;
      }
      for (const line of String(chunk).split("\r\n").filter(Boolean)) {
        if (/^EHLO/.test(line)) socket.write("250 test\r\n");
        else if (/^RCPT TO:<nobody@/.test(line)) {
          got.push("refused");
          socket.write("550 no such person\r\n");
        } else if (/^DATA/.test(line)) {
          data = "";
          socket.write("354 go\r\n");
        } else if (/^QUIT/.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  const port = await listen(server);
  ctx.after(() => server.close());
  const mail = await createMailer({ from: "Tickln <t@x.example>", smtpUrl: `smtp://127.0.0.1:${port}`, wait: [0, 5, 5] });
  mail.send("verify", { to: "ana@x.example", locale: "en", link: LINK });
  mail.send("verify", { to: "nobody@x.example", locale: "en", link: LINK });
  await mail.close();
  const message = got.find((m) => m !== "refused");
  assert.match(message, /To: ana@x\.example/);
  assert.match(message, /multipart\/alternative/);
  assert.match(message, /text\/plain[\s\S]*text\/html/);
  assert.equal(got.filter((m) => m === "refused").length, 1);
  assert.ok(!log.mock.calls.flatMap((c) => c.arguments).join(" ").includes("nobody@"), "no address in the log");
});

test("HTTP: a busy provider is asked again with the same key, a refusal is final", async (ctx) => {
  quiet(ctx);
  const asked = [];
  const answers = [503, 200, 422];
  const server = createHttp(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    asked.push({ key: req.headers["idempotency-key"], auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(answers[asked.length - 1]).end("{}");
  });
  const port = await listen(server);
  ctx.after(() => server.close());
  const make = () => createMailer({ from: "Tickln <t@x.example>", resendKey: "secret", httpUrl: `http://127.0.0.1:${port}`, wait: [0, 5, 5] });
  const [one, two] = [await make(), await make()];
  one.send("reset", { to: "ana@x.example", locale: "en", link: LINK });
  await one.close();
  assert.equal(asked.length, 2);
  assert.equal(asked[0].key, asked[1].key);
  assert.equal(asked[0].auth, "Bearer secret");
  assert.deepEqual([asked[1].body.to, asked[1].body.from], [["ana@x.example"], "Tickln <t@x.example>"]);
  two.send("reset", { to: "ana@x.example", locale: "en", link: LINK });
  await two.close();
  assert.equal(asked.length, 3);
});

test("mail settings that can't work stop the start", () => {
  assert.throws(() => loadConfig({ SMTP_URL: "smtps://u:p@h:465" }), /MAIL_FROM/);
  assert.throws(() => loadConfig({ SMTP_URL: "mail.example", MAIL_FROM: "x@y.example" }), /SMTP_URL must/);
  assert.throws(() => loadConfig({ SMTP_URL: "smtp://h", RESEND_API_KEY: "k", MAIL_FROM: "x@y.example" }), /not both/);
  assert.equal(loadConfig({}).mail.dir, ".mail");
});
