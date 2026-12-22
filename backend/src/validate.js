import { invalid } from "./errors.js";

export const COLORS = ["#2563eb", "#0f766e", "#b45309", "#be123c", "#7c3aed", "#15803d", "#0369a1", "#a21caf"];
export const LABEL_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "grey"];
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value) => typeof value === "string" && UUID.test(value);

/** A rule returns the clean value or throws a string: the message for that field. */
export const text = (label, max, { min = 1, trim = true } = {}) => (value) => {
  if (value === undefined || value === null) throw `${label} can't be empty.`;
  if (typeof value !== "string") throw `${label} must be text.`;
  const clean = trim ? value.trim() : value;
  if (clean.length < min) throw `${label} can't be empty.`;
  if (clean.length > max) throw `${label} can have at most ${max.toLocaleString("en")} characters.`;
  // PostgreSQL can't store these.
  if (clean.includes("\0") || !clean.isWellFormed()) throw `${label} contains characters that can't be saved.`;
  return clean;
};
export const oneOf = (label, values) => (value) => {
  if (!values.includes(value)) throw `${label} must be one of: ${values.join(", ")}.`;
  return value;
};
export const bool = (label) => (value) => {
  if (typeof value !== "boolean") throw `${label} must be true or false.`;
  return value;
};
export const id = (label) => (value) => {
  if (!isId(value)) throw `${label} isn't a valid id.`;
  return value.toLowerCase();
};
export const nullable = (rule) => (value) => (value === null ? null : rule(value));
export const ids = (label, max) => (value) => {
  if (!Array.isArray(value) || !value.every(isId)) throw `${label} must be a list of ids.`;
  const unique = [...new Set(value.map((v) => v.toLowerCase()))];
  if (unique.length > max) throw `${label} can have at most ${max} entries.`;
  return unique;
};
export const email = (value) => {
  const clean = text("Email", 254)(value).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw "Enter an email address like name@example.com.";
  return clean;
};
export const newPassword = (value) => {
  if (typeof value !== "string" || value.length < 8) throw "Use at least 8 characters.";
  if (Buffer.byteLength(value) > 72) throw "This password is too long. Use at most 72 characters."; // bcrypt ignores the rest
  return value;
};
export const anyPassword = (value) => {
  if (typeof value !== "string" || !value) throw "Enter your password.";
  if (value.length > 1000) throw "This password is too long.";
  return value;
};
export const hexColor = (value) => {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw "Pick a colour like #2563eb.";
  return value.toLowerCase();
};
export const day = (value) => {
  const date = typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(+date) || date.toISOString().slice(0, 10) !== value) throw "Enter a real date like 2027-03-31.";
  return value;
};
export const checklist = (value) => {
  if (!Array.isArray(value)) throw "The checklist must be a list.";
  if (value.length > 100) throw "A checklist can have at most 100 items.";
  const seen = new Set();
  return value.map((item) => {
    if (typeof item?.id !== "string" || !/^[\w-]{1,64}$/.test(item.id) || seen.has(item.id)) throw "Every checklist item needs its own id.";
    seen.add(item.id);
    return { id: item.id, text: text("A checklist item", 300)(item.text), done: bool("Done")(item.done) };
  });
};

/** Checks a request body. Unknown fields are ignored; every problem is reported at once. */
export function parse(body, required, optional = {}) {
  const fields = {};
  const out = {};
  const source = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const check = (key, rule) => {
    try {
      out[key] = rule(source[key]);
    } catch (problem) {
      if (typeof problem !== "string") throw problem;
      fields[key] = problem;
    }
  };
  for (const [key, rule] of Object.entries(required)) check(key, rule);
  for (const [key, rule] of Object.entries(optional)) if (source[key] !== undefined) check(key, rule);
  if (Object.keys(fields).length) throw invalid(fields);
  if (!Object.keys(required).length && !Object.keys(out).length) throw invalid({ body: "There is nothing to change." });
  return out;
}
