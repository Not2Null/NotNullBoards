import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { log } from "./log.js";
import { writeMail } from "./mail-texts.js";

const WAIT = [0, 2_000, 15_000]; // before each try
const RESEND = "https://api.resend.com/emails";
const permanent = (message) => Object.assign(new Error(message), { permanent: true });

/** Over SMTP, with a provider or a server of one's own. The connection must be encrypted, except to this computer. */
async function overSmtp(smtpUrl) {
  const { default: nodemailer } = await import("nodemailer");
  const { hostname, protocol } = new URL(smtpUrl);
  const transport = nodemailer.createTransport({
    url: smtpUrl, requireTLS: protocol === "smtp:" && !["localhost", "127.0.0.1"].includes(hostname),
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000, disableFileAccess: true, disableUrlAccess: true });
  return ({ from, to, subject, text, html }) => transport.sendMail({ from, to, subject, text, html }).catch((err) => {
    throw err.responseCode >= 500 ? permanent(`SMTP ${err.responseCode}`) : new Error(`SMTP ${err.code ?? err.responseCode ?? "failed"}`);
  });
}

/** Over the HTTP API of Resend, for hosts that close the SMTP ports. */
const overHttp = (key, url = RESEND) => async ({ id, from, to, subject, text, html }) => {
  const res = await fetch(url, {
    method: "POST", signal: AbortSignal.timeout(20_000), body: JSON.stringify({ from, to: [to], subject, text, html }),
    // The same key for every try, so that a try whose answer got lost doesn't send a second message.
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": id } });
  await res.body?.cancel();
  if (!res.ok) throw res.status < 500 && res.status !== 429 ? permanent(`HTTP ${res.status}`) : new Error(`HTTP ${res.status}`);
};

/** Without a mail account: two files per message, the text and the page. Only this account may read them, because the links in them work. */
const toFolder = (dir) => async ({ kind, to, subject, text, html }) => {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${new Date().toISOString().replaceAll(":", "-")}-${kind}-${randomUUID().slice(0, 8)}`);
  await writeFile(`${file}.html`, html, { mode: 0o600 });
  await writeFile(`${file}.txt`, `To: ${to}\nSubject: ${subject}\n\n${text}`, { mode: 0o600 });
};

const nowhere = async ({ id, kind }) => log.warn("There are no mail settings, so nobody gets this message", { mail: id, kind });

/**
 * Sends messages in the background, so that no answer waits for a mail server or shows by its timing that a message goes out.
 * A message lives in memory only, because it carries a link that must not be stored readable. If the process dies, the person asks again.
 */
export async function createMailer({ from, smtpUrl, resendKey, httpUrl, dir, wait = WAIT }) {
  const deliver = smtpUrl ? await overSmtp(smtpUrl) : resendKey ? overHttp(resendKey, httpUrl) : dir ? toFolder(dir) : nowhere;
  const running = new Set();
  let closing = false;

  async function run(message) {
    for (const [i, ms] of wait.entries()) {
      if (ms) await new Promise((r) => setTimeout(r, closing ? 0 : ms));
      try {
        return await deliver(message);
      } catch (err) {
        // The address isn't logged. The id is enough to find the message at the provider.
        const last = err.permanent || i === wait.length - 1;
        log.error(`Mail failed, ${last ? "giving up" : "trying again"}`, err, { mail: message.id, kind: message.kind });
        if (last) return;
      }
    }
  }

  return {
    way: smtpUrl ? "SMTP" : resendKey ? "Resend" : dir ? `the folder ${dir}` : "nowhere",
    real: Boolean(smtpUrl || resendKey),
    send(kind, { to, locale, link }) {
      const job = run({ id: randomUUID(), kind, from, to, ...writeMail(kind, locale, link) });
      running.add(job);
      job.finally(() => running.delete(job));
    },
    /** Runs what leads to a message after the answer has gone out. Nobody waits for it, so a problem is only logged. */
    later(kind, job) {
      const work = Promise.resolve().then(job).catch((err) => log.error(`Mail (${kind}) couldn't be prepared`, err)).finally(() => running.delete(work));
      running.add(work);
    },
    /** Waits for what is on its way, at most `ms`. */
    async close(ms = 5_000) {
      closing = true;
      let timer;
      // What is being prepared may still add a message.
      const all = async () => {
        while (running.size) await Promise.all(running);
      };
      await Promise.race([all(), new Promise((r) => (timer = setTimeout(r, ms)))]);
      clearTimeout(timer);
    },
  };
}
