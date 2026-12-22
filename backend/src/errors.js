/** An error that is safe to show to the client. */
export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}

export const notFound = (what = "This") => new ApiError(404, "NOT_FOUND", `${what} doesn't exist, or you can't open it.`);
export const forbidden = (message = "Your role doesn't allow this.") => new ApiError(403, "FORBIDDEN", message);
export const invalid = (fields) =>
  new ApiError(422, "VALIDATION", Object.values(fields)[0] ?? "Check the highlighted fields.", { fields });

const isConnectionError = (err) =>
  /^(08|57P|53)/.test(err.code ?? "") ||
  ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EPIPE"].includes(err.code) ||
  /timeout exceeded|Connection terminated|Query read timeout/i.test(err.message ?? "");

/** Turns anything that was thrown into an answer without internals. */
export function toAnswer(err) {
  if (err instanceof ApiError) return { status: err.status, body: { error: { code: err.code, message: err.message, ...err.extra } } };
  const answer = (status, code, message) => ({ status, body: { error: { code, message } } });
  if (err?.type === "entity.too.large") return answer(413, "TOO_LARGE", "This is too much text to save at once.");
  if (err?.type === "entity.parse.failed") return answer(400, "BAD_JSON", "The request body isn't valid JSON.");
  if (err instanceof URIError || (err?.status >= 400 && err?.status < 500)) return answer(err.status ?? 400, "BAD_REQUEST", "The request can't be read.");
  console.error("Request failed:", err);
  if (isConnectionError(err)) return answer(503, "UNAVAILABLE", "The database can't be reached right now. Try again in a moment.");
  return answer(500, "INTERNAL", "Something went wrong on our side. Try again.");
}
