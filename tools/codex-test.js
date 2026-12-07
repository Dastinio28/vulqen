// Codex reader check: a fake ~/.codex (threads table + rollout files), then Vulqen's reader follows a turn.
// Run: set ELECTRON_RUN_AS_NODE=1 && node_modules\electron\dist\electron.exe tools\codex-test.js
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { DatabaseSync } = require("node:sqlite");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vq-codex-")), home = path.join(tmp, "codex"), data = path.join(tmp, "data");
fs.mkdirSync(path.join(home, "sessions"), { recursive: true }); fs.mkdirSync(data, { recursive: true });
process.env.VULQEN_CODEX_DIR = home; process.env.VULQEN_AGENT_PORT = "47898"; process.env.VULQEN_CLAUDE_DIR = path.join(tmp, "claude");
const db = new DatabaseSync(path.join(home, "state_5.sqlite"));
db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, created_at INTEGER, updated_at INTEGER, source TEXT, cwd TEXT, title TEXT, archived INTEGER DEFAULT 0, updated_at_ms INTEGER, thread_source TEXT, name TEXT)");
const ev = (type, extra, at = Date.now()) => JSON.stringify({ timestamp: new Date(at).toISOString(), type: "event_msg", payload: Object.assign({ type }, extra) }) + "\n";
function thread(id, title, lines, opts = {}) {
  const f = path.join(home, "sessions", "rollout-" + id + ".jsonl");
  fs.appendFileSync(f, lines.join(""));
  const now = opts.at || Date.now();
  db.prepare("INSERT INTO threads (id, rollout_path, created_at, updated_at, source, cwd, title, archived, updated_at_ms, thread_source, name) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, updated_at_ms = excluded.updated_at_ms, title = excluded.title")
    .run(id, "\\\\?\\" + f, Math.floor(now / 1000), Math.floor(now / 1000), "vscode", "C:\\work\\shop", title, opts.archived ? 1 : 0, now, opts.src || null, null);
}
const { createAgents } = require(path.join(__dirname, "..", "agents.js"));
const rings = [], checks = [];
const ok = (name, cond, info) => { checks.push({ name, ok: !!cond, info }); };
const a = createAgents({ dir: data, log: () => {}, onChange: (_l, c) => { if (c) rings.push(c.state + ":" + c.id); }, onConv: () => {}, extState: () => ({}), onExt: () => {}, onExpire: (ids) => rings.push("expired:" + ids.join(",")) });
(async () => {
  // finished an hour and a half ago: never shown; finished 20 min ago: shown, not announced
  thread("old", "Old thread", [ev("task_started", {}, Date.now() - 95 * 60000), ev("task_complete", { duration_ms: 60000 }, Date.now() - 94 * 60000)], { at: Date.now() - 94 * 60000 });
  thread("recent", "Fix the checkout", [ev("task_started", {}, Date.now() - 21 * 60000), ev("task_complete", { duration_ms: 60000 }, Date.now() - 20 * 60000)], { at: Date.now() - 20 * 60000 });
  thread("sub", "A subagent", [ev("task_started", {}), ev("task_complete", {})], { src: "subagent" });
  await a.start();
  ok("status before connect", a.codexStatus().state === "off", a.codexStatus());
  a.connectCodex();
  let l = a.convList();
  ok("only the last hour", l.length === 1 && l[0].id === "codex:recent" && l[0].title === "Fix the checkout" && l[0].state === "done", l.map((c) => c.id + "/" + c.state));
  ok("not announced on connect", !rings.some((r) => r.startsWith("done:")), rings);
  // a new turn starts, asks for an approval, then finishes
  thread("live", "Add dark mode", [ev("task_started", {})]);
  a._test.cxPoll(false);
  l = a.convList(); const live = () => a.convList().find((c) => c.id === "codex:live");
  ok("working", live() && live().state === "run" && rings.includes("run:codex:live"), live());
  await new Promise((r) => setTimeout(r, 20));
  thread("live", "Add dark mode", [ev("exec_approval_request", {})]);
  a._test.cxPoll(false);
  ok("waiting for an approval", live().state === "wait" && rings.includes("wait:codex:live"), live());
  await new Promise((r) => setTimeout(r, 20));
  thread("live", "Add dark mode", [ev("exec_command_end", {}), ev("task_complete", { duration_ms: 4000 })]);
  a._test.cxPoll(false);
  ok("finished and announced", live().state === "done" && live().unread && rings.includes("done:codex:live"), live());
  const before = rings.length; a._test.cxPoll(false);
  ok("announced once", rings.length === before, rings.slice(before));
  // an hour later it leaves
  const convs = a.convList(); void convs;
  db.prepare("UPDATE threads SET updated_at_ms = ? WHERE id = 'live'").run(Date.now());
  a.disconnectCodex(); ok("disconnect", a.codexStatus().state === "off");
  a.stop();
  // the hour: shift the saved times back and reload
  const f = path.join(data, "conversations.json"), arr = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const c of arr) if (c.id === "codex:live") c.t = Date.now() - 61 * 60000;
  fs.writeFileSync(f, JSON.stringify(arr));
  const b = createAgents({ dir: data, log: () => {}, onChange: () => {}, onConv: () => {}, extState: () => ({}), onExt: () => {} });
  await b.start();
  ok("gone after an hour", !b.convList().some((c) => c.id === "codex:live") && b.convList().some((c) => c.id === "codex:recent"), b.convList().map((c) => c.id));
  b.stop();
  db.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  const bad = checks.filter((c) => !c.ok);
  for (const c of checks) console.log((c.ok ? "ok   " : "FAIL ") + c.name + (c.ok ? "" : "  " + JSON.stringify(c.info)));
  console.log(checks.length - bad.length + "/" + checks.length);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
