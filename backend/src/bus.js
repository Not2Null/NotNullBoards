/**
 * Messages between API processes that share one PostgreSQL, over LISTEN/NOTIFY.
 * A message is announced inside the transaction it belongs to: PostgreSQL delivers it after the commit, in the order of
 * the commits, or not at all. It carries ids only; whoever gets it reads the rows. With PGlite there is one process and no bus.
 */
const CHANNEL = "tickln_live";
const MANY = { unread: "userIds", sessions: "hashes" }; // lists that can grow; a notification must stay below 8000 bytes

const split = (message) => {
  const list = MANY[message.type];
  if (!list || message[list].length <= 80) return [message];
  const parts = [];
  for (let i = 0; i < message[list].length; i += 80) parts.push({ ...message, [list]: message[list].slice(i, i + 80) });
  return parts;
};

export async function announce(db, q, from, messages) {
  if (db.kind !== "postgres" || !messages.length) return;
  const payloads = messages.flatMap(split).map((m) => JSON.stringify({ from, ...m }));
  await q("SELECT pg_notify($1, x) FROM jsonb_array_elements_text($2::jsonb) AS x", [CHANNEL, JSON.stringify(payloads)]);
}

/**
 * Listens on a connection of its own, which must not go through a transaction pooler. `onMessage` gets the messages of other
 * processes. `onBack` runs each time the connection is there again after a break: what was announced meanwhile is lost for good.
 */
export function listen({ db, from, onMessage, onBack, pingMs }) {
  let client = null, retry, ping, closed = false, wait = 0, heard = true;

  async function connect() {
    const { default: pg } = await import("pg");
    const mine = new pg.Client({
      connectionString: db.directUrl, application_name: "tickln-listen", keepAlive: true, connectionTimeoutMillis: 10_000, query_timeout: 10_000 });
    mine.on("notification", ({ payload }) => {
      const { from: sender, ...message } = JSON.parse(payload);
      if (message.type === "ping") heard ||= sender === from;
      else if (sender !== from) onMessage(message);
    });
    const lost = (err) => {
      if (client !== mine) return;
      client = null;
      if (!closed) console.error("The LISTEN connection is lost, connecting again:", err?.message ?? "closed");
      again();
    };
    mine.on("error", lost).on("end", lost);
    try {
      await mine.connect();
      await mine.query(`LISTEN ${CHANNEL}`);
    } catch (err) {
      mine.end().catch(() => {});
      throw err;
    }
    if (closed) return mine.end();
    client = mine;
    heard = true;
    wait = 0;
  }

  function again() {
    if (closed) return;
    clearTimeout(retry);
    wait = Math.min(5000, wait * 2 || 250);
    retry = setTimeout(() => connect().then(onBack, (err) => {
      console.error("The LISTEN connection can't be opened, trying again:", err.message);
      again();
    }), wait * (0.5 + Math.random() / 2));
  }

  /** A dead line, or a pooler that swallows LISTEN, gives no error. So each process sends itself a message and has to hear it. */
  async function check() {
    const asked = client;
    if (!asked) return;
    if (!heard) {
      console.error("The LISTEN connection hears nothing. It needs a direct connection to PostgreSQL, not a transaction pooler: set DATABASE_URL_DIRECT.");
      client = null;
      asked.end().catch(() => {});
      return again();
    }
    heard = false;
    await announce(db, db.query, from, [{ type: "ping" }]).catch(() => (heard = true)); // the database itself is away, which says nothing about this line
  }

  return {
    isUp: () => client !== null,
    async start() {
      await connect();
      ping = setInterval(check, pingMs);
    },
    async close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(ping);
      const last = client;
      client = null;
      await last?.end().catch(() => {});
    },
  };
}