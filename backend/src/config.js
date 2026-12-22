const HOUR = 3600_000;

function mailSettings(env, production) {
  const [smtpUrl, resendKey] = [env.SMTP_URL || null, env.RESEND_API_KEY || null];
  if (smtpUrl && resendKey) throw new Error("Set SMTP_URL or RESEND_API_KEY, not both.");
  if (smtpUrl && !/^smtps?:$/.test(URL.canParse(smtpUrl) ? new URL(smtpUrl).protocol : "")) throw new Error("SMTP_URL must look like smtps://user:password@mail.example:465.");
  if ((smtpUrl || resendKey) && !env.MAIL_FROM) throw new Error("MAIL_FROM is required to send mail, for example Tickln <hello@tickln.example>.");
  // Without a mail account messages are files. They hold links that work, so in production only when somebody asks for that.
  return { from: env.MAIL_FROM || "Tickln <tickln@localhost>", smtpUrl, resendKey, dir: env.MAIL_DIR || (production ? null : ".mail") };
}

/** Reads settings from the environment. Throws when production would start with an unsafe default. */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  if (production && !env.DATABASE_URL) throw new Error("DATABASE_URL is required in production.");
  if (production && !env.APP_ORIGIN) throw new Error("APP_ORIGIN is required in production, for example https://tickln.example.");
  const origins = (env.APP_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  return {
    production,
    port: Number(env.PORT) || 4000,
    databaseUrl: env.DATABASE_URL || null,
    // LISTEN needs a connection that is its own all the time. Only needed when DATABASE_URL goes through a transaction pooler.
    directUrl: env.DATABASE_URL_DIRECT || null,
    pgliteDir: env.PGLITE_DIR || ".data/pglite",
    origins,
    publicUrl: origins[0] ?? "http://localhost:3000", // links in messages lead here
    // Trusted proxies in front of the server: how many, or which addresses. Without it the proxy's address counts as the visitor.
    trustProxy: /^\s*\d*\s*$/.test(env.TRUST_PROXY ?? "") ? Number(env.TRUST_PROXY ?? 0) : env.TRUST_PROXY,
    mail: mailSettings(env, production),
    heartbeatMs: Number(env.HEARTBEAT_MS) || 10_000,
    // How long a process that was told to stop still answers, but says that it isn't ready. Gives proxies time to notice.
    drainMs: Number(env.DRAIN_MS) || 0,
    logRequests: env.LOG_REQUESTS !== "off",
    passwordCost: 15,
    sessionMs: 30 * 24 * HOUR,
    demoMs: 24 * HOUR,
    maxDemos: 500,
    // Requests per window and address. Local work gets more room, so that a browser test can sign in often.
    limits: production ? { login: 10, address: 60, register: 10, demo: 10 } : { login: 200, address: 1000, register: 1000, demo: 1000 },
  };
}
