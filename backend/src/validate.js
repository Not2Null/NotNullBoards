import { invalid, Problem } from "./errors.js";

export const COLORS = ["#2563eb", "#0f766e", "#b45309", "#be123c", "#7c3aed", "#15803d", "#0369a1", "#a21caf"];
export const LABEL_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "grey"];
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value) => typeof value === "string" && UUID.test(value);

/** A rule returns the clean value or throws a Problem for that field. */
export const text = (label, max, { min = 1, trim = true } = {}) => (value) => {
  if (value === undefined || value === null) throw new Problem("EMPTY", {}, label);
  if (typeof value !== "string") throw new Problem("NOT_TEXT", {}, label);
  const clean = trim ? value.trim() : value;
  if (clean.length < min) throw new Problem("EMPTY", {}, label);
  if (clean.length > max) throw new Problem("TOO_LONG", { max }, label);
  // PostgreSQL can't store these.
  if (clean.includes("\0") || !clean.isWellFormed()) throw new Problem("BAD_CHARACTERS", {}, label);
  return clean;
};
export const oneOf = (label, allowed) => (value) => {
  if (!allowed.includes(value)) throw new Problem("NOT_ALLOWED", { allowed }, label);
  return value;
};
export const bool = (label) => (value) => {
  if (typeof value !== "boolean") throw new Problem("NOT_BOOLEAN", {}, label);
  return value;
};
export const id = (label) => (value) => {
  if (!isId(value)) throw new Problem("BAD_ID", {}, label);
  return value.toLowerCase();
};
export const nullable = (rule) => (value) => (value === null ? null : rule(value));
export const ids = (label, max) => (value) => {
  if (!Array.isArray(value) || !value.every(isId)) throw new Problem("NOT_IDS", {}, label);
  const unique = [...new Set(value.map((v) => v.toLowerCase()))];
  if (unique.length > max) throw new Problem("TOO_MANY", { max }, label);
  return unique;
};
export const email = (value) => {
  const clean = text("Email", 254)(value).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Problem("BAD_EMAIL");
  return clean;
};
export const newPassword = (value) => {
  if (typeof value !== "string" || value.length < 8) throw new Problem("PASSWORD_SHORT", { min: 8 });
  if (Buffer.byteLength(value) > 72) throw new Problem("PASSWORD_LONG", { max: 72 }); // bcrypt ignores the rest
  return value;
};
export const anyPassword = (value) => {
  if (typeof value !== "string" || !value) throw new Problem("PASSWORD_MISSING");
  if (value.length > 1000) throw new Problem("PASSWORD_REFUSED");
  return value;
};
export const hexColor = (value) => {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Problem("BAD_COLOR");
  return value.toLowerCase();
};
export const day = (value) => {
  const date = typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(+date) || date.toISOString().slice(0, 10) !== value) throw new Problem("BAD_DATE");
  return value;
};

/** Checks every entry of a list and says which one is wrong. */
const each = (values, rule) => values.map((value, item) => {
  try {
    return rule(value);
  } catch (problem) {
    if (problem instanceof Problem) problem.values = { ...problem.values, item };
    throw problem;
  }
});
export const checklist = (value) => {
  if (!Array.isArray(value)) throw new Problem("CHECKLIST_NOT_LIST");
  if (value.length > 100) throw new Problem("CHECKLIST_TOO_LONG", { max: 100 });
  const seen = new Set();
  return each(value, (item) => {
    if (typeof item?.id !== "string" || !/^[\w-]{1,64}$/.test(item.id) || seen.has(item.id)) throw new Problem("CHECKLIST_ITEM_ID");
    seen.add(item.id);
    return { id: item.id, text: text("A checklist item", 300)(item.text), done: bool("Done")(item.done) };
  });
};
/** The first lists of a new board. */
export const starterLists = (value) => {
  if (!Array.isArray(value)) throw new Problem("LISTS_NOT_LIST");
  if (value.length > 20) throw new Problem("TOO_MANY", { max: 20 }, "The lists");
  const lists = each(value, (list) => ({ name: text("A list name", 80)(list?.name), finished: bool("Finished")(list.finished ?? false) }));
  if (lists.filter((l) => l.finished).length > 1) throw new Problem("ONE_FINISHED_LIST");
  return lists;
};

/** Checks a request body. Unknown fields are ignored; every problem is reported at once. */
export function parse(body, required, optional = {}) {
  const problems = {};
  const out = {};
  const source = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const check = (key, rule) => {
    try {
      out[key] = rule(source[key]);
    } catch (problem) {
      if (!(problem instanceof Problem)) throw problem;
      problems[key] = problem;
    }
  };
  for (const [key, rule] of Object.entries(required)) check(key, rule);
  for (const [key, rule] of Object.entries(optional)) if (source[key] !== undefined) check(key, rule);
  if (Object.keys(problems).length) throw invalid(problems);
  if (!Object.keys(required).length && !Object.keys(out).length) throw invalid({ body: "NOTHING_TO_CHANGE" });
  return out;
}
