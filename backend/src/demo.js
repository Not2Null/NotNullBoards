import { randomBytes, randomUUID } from "node:crypto";
import { generateNKeysBetween } from "fractional-indexing";
import { ApiError } from "./errors.js";

// Invented people working on an invented product. The visitor is the first one.
const PEOPLE = [
  { key: "maya", name: "Maya Lindqvist", role: "owner", color: "#2563eb" },
  { key: "tomas", name: "Tomas Okafor", role: "admin", color: "#0f766e" },
  { key: "priya", name: "Priya Castellan", role: "member", color: "#b45309" },
  { key: "jonah", name: "Jonah Whitlow", role: "member", color: "#7c3aed" },
];
const LABELS = { design: "violet", copy: "teal", hardware: "orange", website: "blue", press: "yellow", blocker: "red" };

const DUSK = "Dusk is our first product: a small bedside lamp that dims slowly over half an hour.";

// [title, { by, who, labels, priority, due (days from today), text, checks ("x " = done), comments: [who, hours ago, text], age (days),
//   asked: [who assigned the visitor, hours ago] }]. {maya} in a comment mentions the visitor. The last list of each board is for finished work.
const BOARDS = [
  {
    name: "Dusk lamp launch",
    lists: {
      Ideas: [
        ["Offer a gift box for orders of two lamps", { by: "priya", labels: ["hardware"], priority: "low", text: "Several testers bought a second one for a partner. A box for two might pay for itself.", age: 9 }],
        ["Ask three hotels if they want a sample room", { by: "tomas", priority: "low", age: 6 }],
        ["Short film: thirty minutes of dimming in thirty seconds", { by: "jonah", labels: ["design"], age: 5, comments: [["maya", 70, "Love this. Let's keep it until the photos are done."]] }],
      ],
      "To do": [
        ["Write the launch email to the waiting list", { by: "maya", who: ["priya"], labels: ["copy"], priority: "high", due: 4, text: `${DUSK}\n\nThe email goes to the 412 people on the waiting list. One picture, one paragraph, one button.`, checks: ["Agree on the subject line", "First draft", "Read it aloud with Maya", "Send a test to ourselves"], age: 8 }],
        ["Pack and label the first 60 lamps", { by: "tomas", who: ["tomas", "jonah"], labels: ["hardware"], due: 9, checks: ["Order 60 boxes", "Print care cards", "Weigh one finished parcel"], age: 7 }],
        ["Plan launch day hour by hour", { by: "maya", who: ["maya"], priority: "medium", due: 7, text: "Who answers mail, who watches orders, who posts what and when.", age: 4 }],
        ["Answer the press questions about battery life", { by: "priya", who: ["tomas", "maya"], asked: ["priya", 19], labels: ["press"], priority: "medium", due: 2, age: 3, comments: [["priya", 20, "They need it before the weekend. Two sentences are enough."]] }],
      ],
      "In progress": [
        ["Fix the flicker at the lowest brightness", { by: "tomas", who: ["tomas"], labels: ["hardware", "blocker"], priority: "urgent", due: 1, text: "Below 4 % some lamps flicker for a second. It happens with the older power supply only.", checks: ["x Reproduce it with three lamps", "x Compare both power supplies", "Test the new firmware overnight", "Update the lamps we already built"], age: 6, comments: [["jonah", 30, "Lamp 14 did it again last night, I have it on video."], ["tomas", 27, "Thanks, that helped. The new firmware is on lamps 14 to 16 now."], ["maya", 5, "If tonight looks good we keep the date."], ["tomas", 2, "Agreed. I'll look at the lamps first thing tomorrow."]] }],
        ["Product photos in a real bedroom", { by: "jonah", who: ["jonah", "priya"], labels: ["design"], priority: "high", due: 3, text: "Evening light, no props that date the picture. We need one wide shot and four details.", checks: ["x Find a room", "x Test shots", "Shoot", "Choose five pictures"], age: 10, comments: [["priya", 46, "The test shots by the window are the ones."], ["jonah", 4, "{maya} the room is ours on Thursday evening. Can you come and hold the light?"]] }],
        ["Agree on the price for the first month", { by: "maya", who: ["maya", "tomas"], priority: "high", due: -1, text: "Parts and packing cost 31 per lamp. Options on the table: 69, 79 or 89.", age: 11, comments: [["tomas", 52, "79 leaves room for returns."]] }],
      ],
      Done: [
        ["Choose the name", { by: "maya", who: ["maya", "priya"], labels: ["copy"], text: "We went with Dusk.", age: 34 }],
        ["Safety test for the charger", { by: "tomas", who: ["tomas"], labels: ["hardware"], priority: "high", checks: ["x Send two samples", "x Receive the report", "x File the report"], age: 30 }],
        ["Open the waiting list", { by: "jonah", who: ["jonah"], labels: ["website"], age: 26 }],
      ],
    },
  },
  {
    name: "Shop website",
    lists: {
      "To do": [
        ["Returns page in plain language", { by: "priya", who: ["priya"], labels: ["copy", "website"], priority: "medium", due: 6, text: "Thirty days, free label, no reasons needed. Nobody should have to read it twice.", age: 5 }],
        ["Check the shop with a screen reader", { by: "jonah", who: ["jonah"], labels: ["website"], priority: "high", due: 5, checks: ["Product page", "Cart", "Payment", "Order confirmation"], age: 5 }],
        ["Set up the order confirmation email", { by: "tomas", who: ["jonah"], labels: ["website", "copy"], due: 8, age: 4 }],
        ["Page for shops that want to sell Dusk", { by: "tomas", labels: ["website"], priority: "low", due: 21, age: 2 }],
      ],
      Building: [
        ["Product page with the dimming slider", { by: "jonah", who: ["jonah"], labels: ["website", "design"], priority: "high", due: 2, text: "Visitors drag a slider and see the room get darker. It has to work with the keyboard too.", checks: ["x Slider with five steps", "x Keyboard support", "Final photos", "Load time under two seconds"], age: 12, comments: [["maya", 28, "I tried it on my phone and it feels right."], ["jonah", 26, "Good. The photos are the last missing piece."]] }],
        ["Shipping prices for four countries", { by: "tomas", who: ["tomas"], labels: ["website"], priority: "medium", due: 0, checks: ["x Collect the prices", "Enter them in the shop", "Order one lamp per country as a test"], age: 6 }],
      ],
      Review: [
        ["Care and cleaning guide", { by: "priya", who: ["priya", "tomas"], labels: ["copy"], due: 1, text: "One page: dry cloth, no spray, how to change the shade.", age: 7, comments: [["priya", 8, "Tomas, is the part about the shade right?"]] }],
        ["Payment page: clearer error messages", { by: "maya", who: ["jonah"], labels: ["website", "copy"], priority: "medium", due: 3, age: 6 }],
      ],
      Live: [
        ["Home page", { by: "jonah", who: ["jonah", "priya"], labels: ["website", "design"], age: 25 }],
        ["Privacy page", { by: "maya", who: ["maya"], labels: ["copy"], age: 18 }],
        ["Sign-up form for the waiting list", { by: "jonah", who: ["jonah"], labels: ["website"], checks: ["x Form", "x Confirmation email", "x Unsubscribe link"], age: 27 }],
      ],
    },
  },
];

/** Makes a private sample workspace with its own people. All of it is deleted when it expires. */
export async function createDemo(q, config) {
  const { n } = (await q("SELECT count(*)::int AS n FROM tickln.workspaces WHERE expires_at > now()")).rows[0];
  if (n >= config.maxDemos) throw new ApiError("DEMO_BUSY");

  const now = Date.now();
  const ago = (hours) => new Date(now - hours * 3600_000).toISOString();
  const expiresAt = new Date(now + config.demoMs).toISOString();
  const tag = randomBytes(6).toString("hex");
  const workspaceId = randomUUID();
  const insert = (table, columns, rows) => {
    const names = Object.keys(columns);
    return q(
      `INSERT INTO tickln.${table} (${names.join(", ")}) SELECT ${names.map((c) => `x.${c}`).join(", ")}
       FROM jsonb_to_recordset($1::jsonb) AS x(${names.map((c) => `${c} ${columns[c]}`).join(", ")}) RETURNING *`, [JSON.stringify(rows)]);
  };

  const people = Object.fromEntries(PEOPLE.map((p) => [p.key, randomUUID()]));
  const labels = Object.fromEntries(Object.keys(LABELS).map((l) => [l, randomUUID()]));
  const boards = [], lists = [], tasks = [], assignees = [], taskLabels = [], comments = [], activity = [], updates = [], mentions = [];
  const visitor = people.maya;

  BOARDS.forEach((b, boardIndex) => {
    const board = { id: randomUUID(), workspace_id: workspaceId, name: b.name, last_number: 0, created_at: ago(24 * 40 - boardIndex) };
    boards.push(board);
    const listPositions = generateNKeysBetween(null, null, Object.keys(b.lists).length);
    const all = [];
    Object.entries(b.lists).forEach(([listName, items], listIndex) => {
      const list = { id: randomUUID(), board_id: board.id, name: listName, position: listPositions[listIndex], finished: listIndex === listPositions.length - 1 };
      lists.push(list);
      const positions = generateNKeysBetween(null, null, items.length);
      items.forEach(([title, t], i) => {
        const id = randomUUID();
        const said = t.comments ?? [];
        const first = lists.find((l) => l.board_id === board.id);
        const moved = first !== list ? ago(Math.max(t.age * 8, 1)) : null;
        all.push({
          id, board_id: board.id, list_id: list.id, position: positions[i], title, description: t.text ?? "", priority: t.priority ?? "none", due: t.due,
          checklist: (t.checks ?? []).map((c) => ({ id: randomUUID(), text: c.replace(/^x /, ""), done: c.startsWith("x ") })),
          created_by: people[t.by], created_at: ago(t.age * 24), updated_at: moved ?? ago(t.age * 24),
        });
        (t.who ?? []).forEach((who, ord) => assignees.push({ task_id: id, user_id: people[who], ord }));
        (t.labels ?? []).forEach((label, ord) => taskLabels.push({ task_id: id, label_id: labels[label], ord }));
        // The visitor finds the updates that the app itself would have written. Older than a day counts as read.
        const news = (by, kind, hours, comment_id = null) => updates.push({
          user_id: visitor, actor_id: people[by], task_id: id, comment_id, kind, created_at: ago(hours), read_at: hours > 24 ? ago(hours - 1) : null });
        said.forEach(([who, hours, words], n) => {
          const comment = { id: randomUUID(), task_id: id, user_id: people[who], body: words.replaceAll("{maya}", `@[${visitor}]`), created_at: ago(hours) };
          comments.push(comment);
          const mentioned = words.includes("{maya}");
          if (mentioned) mentions.push({ task_id: id, user_id: visitor });
          const follows = (t.who?.includes("maya") && !(t.asked?.[1] < hours)) || said.slice(0, n).some(([earlier]) => earlier === "maya");
          if (who !== "maya" && (mentioned || follows)) news(who, mentioned ? "mentioned" : "commented", hours, comment.id);
        });
        if (t.asked) {
          news(t.asked[0], "assigned", t.asked[1]);
          activity.push({ task_id: id, user_id: people[t.asked[0]], kind: "assignees", data: { added: [visitor], removed: [] }, created_at: ago(t.asked[1]) });
        }
        activity.push({ task_id: id, user_id: people[t.by], kind: "created", data: { listId: first.id, listName: first.name }, created_at: ago(t.age * 24) });
        if (moved) activity.push({ task_id: id, user_id: people[t.who?.[0] ?? t.by], kind: "moved", data: { from: first.id, to: list.id, fromName: first.name, toName: list.name }, created_at: moved });
      });
    });
    all.sort((x, y) => (x.created_at < y.created_at ? -1 : 1)).forEach((task) => tasks.push({ ...task, number: ++board.last_number }));
  });
  for (const task of tasks) {
    task.due_on = task.due === undefined ? null : new Date(now + task.due * 86_400_000).toISOString().slice(0, 10);
    delete task.due;
  }

  const users = await insert("users", { id: "uuid", name: "text", email: "text", color: "text", demo: "boolean", expires_at: "timestamptz" },
    PEOPLE.map((p) => ({ id: people[p.key], name: p.name, email: `${p.key}.${tag}@tickln.example`, color: p.color, demo: true, expires_at: expiresAt })));
  await insert("workspaces", { id: "uuid", name: "text", expires_at: "timestamptz" }, [{ id: workspaceId, name: "Dusk (sample)", expires_at: expiresAt }]);
  await insert("members", { workspace_id: "uuid", user_id: "uuid", role: "text", joined_at: "timestamptz" },
    PEOPLE.map((p, i) => ({ workspace_id: workspaceId, user_id: people[p.key], role: p.role, joined_at: ago(24 * 41 - i) })));
  await insert("labels", { id: "uuid", workspace_id: "uuid", name: "text", color: "text", created_at: "timestamptz" },
    Object.entries(LABELS).map(([name, color], i) => ({ id: labels[name], workspace_id: workspaceId, name, color, created_at: ago(24 * 40 - i) })));
  await insert("boards", { id: "uuid", workspace_id: "uuid", name: "text", last_number: "integer", created_at: "timestamptz" }, boards);
  await insert("lists", { id: "uuid", board_id: "uuid", name: "text", position: "text", finished: "boolean" }, lists);
  await insert("tasks", { id: "uuid", board_id: "uuid", list_id: "uuid", number: "integer", position: "text", title: "text", description: "text", priority: "text",
    due_on: "date", checklist: "jsonb", created_by: "uuid", created_at: "timestamptz", updated_at: "timestamptz" }, tasks);
  await insert("task_assignees", { task_id: "uuid", user_id: "uuid", ord: "integer" }, assignees);
  await insert("task_labels", { task_id: "uuid", label_id: "uuid", ord: "integer" }, taskLabels);
  await insert("comments", { id: "uuid", task_id: "uuid", user_id: "uuid", body: "text", created_at: "timestamptz" }, comments);
  await insert("activity", { task_id: "uuid", user_id: "uuid", kind: "text", data: "jsonb", created_at: "timestamptz" }, activity);
  await insert("mentions", { task_id: "uuid", user_id: "uuid" }, mentions);
  await insert("updates", { user_id: "uuid", actor_id: "uuid", task_id: "uuid", comment_id: "uuid", kind: "text", created_at: "timestamptz", read_at: "timestamptz" },
    updates.sort((a, b) => (a.created_at < b.created_at ? -1 : 1)));

  return { user: users.rows.find((u) => u.id === visitor), workspaceId, boardId: boards[0].id };
}
