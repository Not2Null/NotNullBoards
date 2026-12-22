import { log } from "./log.js";

/**
 * Every error a client can get: reason -> [status, code, English text].
 * The reason never changes its meaning, so that a client can translate it. {names} in the text are sent as values.
 */
export const REASONS = {
  BAD_JSON: [400, "BAD_JSON", "The request body isn't valid JSON."],
  BAD_REQUEST: [400, "BAD_REQUEST", "The request can't be read."],
  BAD_MUTATION_ID: [400, "BAD_MUTATION_ID", "X-Mutation-Id must be a UUID."],
  UNAUTHENTICATED: [401, "UNAUTHENTICATED", "Sign in to continue."],
  BAD_CREDENTIALS: [401, "BAD_CREDENTIALS", "The email or password isn't right."],
  BAD_ORIGIN: [403, "BAD_ORIGIN", "This request didn't come from Tickln."],
  ROLE_TOO_LOW: [403, "FORBIDDEN", "Your role doesn't allow this."],
  VIEWER_READ_ONLY: [403, "FORBIDDEN", "Viewers can look at this board but not change it."],
  ONLY_OWNER_CHANGES_ADMINS: [403, "FORBIDDEN", "Only an owner can change owners and admins."],
  ONLY_OWNER_REMOVES_ADMINS: [403, "FORBIDDEN", "Only an owner can remove owners and admins."],
  ONLY_OWNER_INVITES_ADMINS: [403, "FORBIDDEN", "Only an owner can invite admins."],
  ONLY_OWN_COMMENTS: [403, "FORBIDDEN", "You can only delete your own comments."],
  DEMO_NO_PASSWORD: [403, "DEMO_ACCOUNT", "Sample accounts have no password."],
  DEMO_CANT_JOIN: [403, "DEMO_ACCOUNT", "Sample accounts can't join a real workspace. Create an account first."],
  WORKSPACE_NOT_FOUND: [404, "NOT_FOUND", "This workspace doesn't exist, or you can't open it."],
  BOARD_NOT_FOUND: [404, "NOT_FOUND", "This board doesn't exist, or you can't open it."],
  LIST_NOT_FOUND: [404, "NOT_FOUND", "This list doesn't exist, or you can't open it."],
  TASK_NOT_FOUND: [404, "NOT_FOUND", "This task doesn't exist, or you can't open it."],
  ONLY_AUTHOR_EDITS_COMMENT: [403, "FORBIDDEN", "You can only edit your own comments."],
  COMMENT_NOT_FOUND: [404, "NOT_FOUND", "This comment doesn't exist, or you can't open it."],
  COMMENT_GONE: [404, "NOT_FOUND", "This comment doesn't exist any more."],
  MEMBER_NOT_FOUND: [404, "NOT_FOUND", "This member doesn't exist, or you can't open it."],
  INVITE_NOT_FOUND: [404, "NOT_FOUND", "This invitation doesn't exist, or you can't open it."],
  LABEL_NOT_FOUND: [404, "NOT_FOUND", "This label doesn't exist, or you can't open it."],
  ADDRESS_NOT_FOUND: [404, "NOT_FOUND", "This address doesn't exist, or you can't open it."],
  DEMO_NO_MAIL: [403, "DEMO_ACCOUNT", "Sample accounts have no mailbox."],
  SESSION_NOT_FOUND: [404, "NOT_FOUND", "This session has already ended."],
  OWNS_TEAMS: [409, "LAST_OWNER", "Nobody else owns {teams}. Make somebody else owner, or delete the workspace first."],
  ACCOUNT_STALE: [409, "ACCOUNT_STALE", "Your workspaces changed in the meantime, so nothing was deleted. Look at what would happen now."],
  LINK_INVALID: [404, "LINK_INVALID", "This link has expired or was used already. Ask for a new one."],
  INVITE_INVALID: [404, "INVITE_INVALID", "This invitation has expired or was withdrawn. Ask for a new link."],
  TASK_STALE: [409, "TASK_STALE", "Somebody else changed this task in the meantime."],
  TASK_ARCHIVED: [409, "TASK_ARCHIVED", "This task is archived. Restore it before you move it."],
  COMMENT_STALE: [409, "COMMENT_STALE", "This comment was changed somewhere else in the meantime."],
  LIST_ARCHIVED: [409, "LIST_ARCHIVED", "The list is archived. Restore the list first."],
  BOARD_ARCHIVED: [409, "BOARD_ARCHIVED", "This board is archived. Restore it to make changes."],
  EMAIL_TAKEN: [409, "EMAIL_TAKEN", "This email already has an account. Sign in instead."],
  LAST_OWNER: [409, "LAST_OWNER", "A workspace needs an owner. Make somebody else owner first."],
  LIMIT_WORKSPACES: [409, "LIMIT_REACHED", "You can have at most {max} workspaces."],
  LIMIT_BOARDS: [409, "LIMIT_REACHED", "You can have at most {max} boards in a workspace."],
  LIMIT_LISTS: [409, "LIMIT_REACHED", "You can have at most {max} lists on a board, archived ones included."],
  LIMIT_TASKS: [409, "LIMIT_REACHED", "You can have at most {max} tasks on a board, archived ones included."],
  LIMIT_COMMENTS: [409, "LIMIT_REACHED", "You can have at most {max} comments on a task."],
  LIMIT_LABELS: [409, "LIMIT_REACHED", "You can have at most {max} labels in a workspace."],
  LIMIT_INVITES: [409, "LIMIT_REACHED", "You can have at most {max} open invitations."],
  TOO_LARGE: [413, "TOO_LARGE", "This is too much text to save at once."],
  JSON_ONLY: [415, "JSON_ONLY", "Send Content-Type: application/json."],
  VALIDATION: [422, "VALIDATION", "Check the highlighted fields."],
  MUTATION_REUSED: [422, "MUTATION_REUSED", "This X-Mutation-Id was used for another request."],
  TOO_MANY_TRIES: [429, "TOO_MANY_TRIES", "Too many tries. Wait a few minutes and try again."],
  INTERNAL: [500, "INTERNAL", "Something went wrong on our side. Try again."],
  UNAVAILABLE: [503, "UNAVAILABLE", "The database can't be reached right now. Try again in a moment."],
  DEMO_BUSY: [503, "DEMO_BUSY", "Too many samples are open right now. Try again later."],
};

/** What can be wrong with one field. {label} is the English name of the field and isn't sent as a value. */
export const PROBLEMS = {
  EMPTY: "{label} can't be empty.",
  NOT_TEXT: "{label} must be text.",
  TOO_LONG: "{label} can have at most {max} characters.",
  BAD_CHARACTERS: "{label} contains characters that can't be saved.",
  NOT_ALLOWED: "{label} must be one of: {allowed}.",
  NOT_BOOLEAN: "{label} must be true or false.",
  BAD_ID: "{label} isn't a valid id.",
  NOT_IDS: "{label} must be a list of ids.",
  TOO_MANY: "{label} can have at most {max} entries.",
  BAD_EMAIL: "Enter an email address like name@example.com.",
  EMAIL_TAKEN: "This email already has an account.",
  PASSWORD_SHORT: "Use at least {min} characters.",
  PASSWORD_LONG: "This password is too long. Use at most {max} characters.",
  PASSWORD_COMMON: "This password is easy to guess. Try a few words that don't belong together.",
  PASSWORD_PERSONAL: "Don't use your own name or email address as a password.",
  PASSWORD_MISSING: "Enter your password.",
  PASSWORD_REFUSED: "This password is too long.",
  PASSWORD_WRONG: "This isn't your current password.",
  BAD_COLOR: "Pick a colour like #2563eb.",
  BAD_DATE: "Enter a real date like 2027-03-31.",
  VERSION_MISSING: "Send the version of {label} you changed.",
  CHECKLIST_NOT_LIST: "The checklist must be a list.",
  CHECKLIST_TOO_LONG: "A checklist can have at most {max} items.",
  CHECKLIST_ITEM_ID: "Every checklist item needs its own id.",
  LISTS_NOT_LIST: "The lists must be a list of names.",
  ONE_FINISHED_LIST: "Only one list can be for finished work.",
  NAME_TAKEN: "There is already a label with this name.",
  NOT_A_MEMBER: "Only members of this workspace can be assigned.",
  LABEL_GONE: "This label doesn't exist any more.",
  MENTION_NOT_A_MEMBER: "Only members of this workspace can be mentioned.",
  LIST_NOT_ON_BOARD: "This list isn't on the board.",
  LIST_AFTER_ITSELF: "A list can't come after itself.",
  TASK_NOT_ON_BOARD: "This task isn't on the board.",
  TASK_AFTER_ITSELF: "A task can't come after itself.",
  BOARD_NOT_HERE: "This board isn't in the workspace, or it is archived.",
  BAD_CURSOR: "This isn't a place in the list.",
  NOTHING_TO_CHANGE: "There is nothing to change.",
  NOTHING_CHOSEN: "Send a taskId, or all: true.",
};

const words = (value) => (typeof value === "number" ? value.toLocaleString("en") : Array.isArray(value) ? value.join(", ") : String(value));
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, name) => words(values[name]));

/** An error that is safe to show to the client. `extra` is added to the answer. */
export class ApiError extends Error {
  constructor(reason, values = {}, extra = {}) {
    const [status, code, text] = REASONS[reason];
    super(fill(text, values));
    Object.assign(this, { status, code, reason, values, extra });
  }
}

/** One wrong field. */
export class Problem {
  constructor(code, values = {}, label = "") {
    Object.assign(this, { code, values, message: fill(PROBLEMS[code], { ...values, label }) });
  }
}

const describe = (problems) => {
  const all = Object.entries(problems);
  return {
    fields: Object.fromEntries(all.map(([field, p]) => [field, p.message])),
    problems: Object.fromEntries(all.map(([field, p]) => [field, { code: p.code, values: p.values }])),
  };
};

/** Fields with their problem, as { field: Problem } or { field: "CODE" }. */
export function invalid(problems, reason = "VALIDATION") {
  const known = Object.fromEntries(Object.entries(problems).map(([field, p]) => [field, p instanceof Problem ? p : new Problem(p)]));
  const err = new ApiError(reason, {}, describe(known));
  if (reason === "VALIDATION") err.message = Object.values(known)[0]?.message ?? err.message;
  return err;
}

const isConnectionError = (err) =>
  /^(08|57P|53)/.test(err.code ?? "") ||
  ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EPIPE"].includes(err.code) ||
  /timeout exceeded|Connection terminated|Query read timeout/i.test(err.message ?? "");

const answer = (err, status = err.status) => ({
  status, body: { error: { code: err.code, message: err.message, reason: err.reason, values: err.values, ...err.extra } } });

/** Turns anything that was thrown into an answer without internals. */
export function toAnswer(err, id) {
  if (err instanceof ApiError) return answer(err);
  if (err?.type === "entity.too.large") return answer(new ApiError("TOO_LARGE"));
  if (err?.type === "entity.parse.failed") return answer(new ApiError("BAD_JSON"));
  if (err instanceof URIError || (err?.status >= 400 && err?.status < 500)) return answer(new ApiError("BAD_REQUEST"), err.status ?? 400);
  log.error("Request failed", err, { id });
  return answer(new ApiError(isConnectionError(err) ? "UNAVAILABLE" : "INTERNAL"));
}
