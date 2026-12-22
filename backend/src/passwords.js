import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { PHRASES, RUNS, WORDS } from "./common-passwords.js";
import { invalid, Problem } from "./errors.js";

const derive = promisify(scrypt);
const [BLOCK, PARALLEL, BYTES] = [8, 3, 32];
/** `cost` is the exponent of N. 15 with these numbers is one of the settings OWASP names; it takes 32 MB for each hash. */
const run = (password, salt, cost, r = BLOCK, p = PARALLEL, bytes = BYTES) =>
  derive(password.normalize("NFKC"), salt, bytes, { N: 2 ** cost, r, p, maxmem: 256 * r * 2 ** cost });

/** "scrypt$15$8$3$salt$hash". All of the password counts, where bcrypt drops what comes after 72 bytes. */
export async function hashPassword(password, cost) {
  const salt = randomBytes(16);
  return ["scrypt", cost, BLOCK, PARALLEL, salt.toString("base64url"), (await run(password, salt, cost)).toString("base64url")].join("$");
}

/**
 * Whether the password is right, and whether its hash should be made again: accounts from before have a bcrypt hash until they next sign in.
 * Without an account the same work is done, so that the time taken doesn't tell which accounts exist.
 */
export async function checkPassword(password, stored, cost) {
  if (!stored) {
    await run(password, randomBytes(16), cost);
    return { ok: false, old: false };
  }
  if (!stored.startsWith("scrypt$")) return { ok: await bcrypt.compare(password, stored), old: true };
  const [, n, r, p, salt, hash] = stored.split("$");
  const known = Buffer.from(hash, "base64url");
  const made = await run(password, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p), known.length);
  return { ok: timingSafeEqual(known, made), old: Number(n) !== cost };
}

export const SHORTEST = 12;
export const LONGEST = 128;
const ENOUGH = 6; // so much must be left when everything that is easy to guess is taken out

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };
const plain = (text) => text.normalize("NFKC").toLowerCase().replace(/[\s._\-]/g, "");
const LINES = RUNS.flatMap((line) => [line, [...line].reverse().join("")]);

/** The same few characters again and again: "aaaaaaaaaaaa", "horsehorsehorse". */
function repeats(text) {
  const chars = [...text];
  if (new Set(chars).size < 5) return true;
  for (let size = 1; size <= Math.min(SHORTEST - 1, chars.length / 2); size++) if (chars.every((c, i) => c === chars[i % size])) return true;
  return false;
}

/** Takes out words, the longest first, then years, and then runs such as "12345" or "qwert". */
function left(text, words) {
  let rest = text;
  for (const word of [...words].sort((a, b) => b.length - a.length)) rest = rest.replaceAll(word, " ");
  rest = rest.replace(/(?<!\d)(19|20)\d\d(?!\d)/g, " ");
  let out = "";
  for (let i = 0; i < rest.length;) {
    let end = i + 4;
    while (end <= rest.length && LINES.some((line) => line.includes(rest.slice(i, end)))) end++;
    if (end > i + 4) i = end - 1;
    else out += rest[i++];
  }
  return out.replace(/\s/g, "").length;
}

/** Letters written as digits count as the letters: "P4ssw0rd" is "password". */
const asLetters = (text) => text.replace(/[013457@$!]/g, (c) => LEET[c]);
const easy = (text, words) => Math.min(left(text, words), left(asLetters(text), words)) < ENOUGH;

/** The rule for a password that somebody chooses. Existing ones aren't measured by it: whoever has a shorter one still signs in. */
export const newPassword = (value) => {
  const length = typeof value === "string" ? [...value].length : 0;
  if (length < SHORTEST) throw new Problem("PASSWORD_SHORT", { min: SHORTEST });
  if (length > LONGEST) throw new Problem("PASSWORD_LONG", { max: LONGEST });
  const text = plain(value) || value;
  if (repeats(text) || PHRASES.includes(text) || PHRASES.includes(asLetters(text)) || easy(text, WORDS)) throw new Problem("PASSWORD_COMMON");
  return value;
};

/** Refuses a password that is little more than the person's own name or address. */
export function refuseOwnWords(password, { name, email }, field) {
  const own = [email, email.split("@")[0], name, ...email.split(/[@.+_\-]/), ...name.split(/\s+/)].map(plain).filter((word) => word.length >= 3);
  if (easy(plain(password), [...own, ...WORDS])) throw invalid({ [field]: "PASSWORD_PERSONAL" });
}
