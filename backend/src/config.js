const HOUR = 3600_000;

/** Reads settings from the environment. Throws when production would start with an unsafe default. */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  if (production && !env.DATABASE_URL) throw new Error("DATABASE_URL is required in production.");
  if (production && !env.APP_ORIGIN) throw new Error("APP_ORIGIN is required in production, for example https://tickln.example.");
  return {
    production,
    port: Number(env.PORT) || 4000,
    databaseUrl: env.DATABASE_URL || null,
    // LISTEN needs a connection that is its own all the time. Only needed when DATABASE_URL goes through a transaction pooler.
    directUrl: env.DATABASE_URL_DIRECT || null,
    pgliteDir: env.PGLITE_DIR || ".data/pglite",
    origins: (env.APP_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean),
    // Trusted proxies in front of the server: how many, or which addresses. Without it the proxy's address counts as the visitor.
    trustProxy: /^\s*\d*\s*$/.test(env.TRUST_PROXY ?? "") ? Number(env.TRUST_PROXY ?? 0) : env.TRUST_PROXY,
    heartbeatMs: Number(env.HEARTBEAT_MS) || 10_000,
    bcryptCost: 12,
    sessionMs: 30 * 24 * HOUR,
    demoMs: 24 * HOUR,
    maxDemos: 500,
    // Requests per window and address. Local work gets more room, so that a browser test can sign in often.
    limits: production ? { login: 10, address: 60, register: 10, demo: 10 } : { login: 200, address: 1000, register: 1000, demo: 1000 },
  };
}
