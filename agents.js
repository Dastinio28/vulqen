"use strict";
/* Vulqen's local door (127.0.0.1 only):
   - AI agents report what they are doing (Claude Code hooks, the `vulqen run` command, any tool that POSTs /event);
     Codex is read from its own records (~/.codex), nothing installed
   - the Vulqen browser extension reads the focus state, reports blocked sites and ChatGPT conversations (/ext/*)
   Agent requests carry a token kept in Vulqen's data folder. Extension requests must come from a browser extension origin.
   Web pages can do neither, and nothing is reachable from outside this PC.
   Conversations are kept in conversations.json, on this PC only: a title, a state and times, never what was asked or answered,
   and only for an hour after they were last used.
   While Vulqen is closed, vulqen-hook.exe keeps Claude Code events in inbox.jsonl; they are read at the next start. */
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { execFile } = require("child_process");

const PORTS = process.env.VULQEN_AGENT_PORT ? [Number(process.env.VULQEN_AGENT_PORT)] : [47821, 47822, 47823, 47824, 47825, 47826, 47827, 47828, 47829, 47830];
const KEEP_DONE = 10 * 60000, KEEP_RUN = 3 * 3600000, MAX = 12;
const CONV_MAX = 80, TURNS = 6, Q_MAX = 400, CONV_TTL = 3600000, HIST = 40, PERM_HOLD = 45000;   // a conversation unused for an hour leaves Vulqen
const CHAT_SITES = {
  chatgpt: { name: "ChatGPT", url: /^https:\/\/(chatgpt\.com|chat\.openai\.com)\/[\w/?=&.-]*$/, generic: /^(ChatGPT|New chat|Nouveau chat)$/i },
  claudeai: { name: "Claude", url: /^https:\/\/claude\.ai\/[\w/?=&.-]*$/, generic: /^(Claude|New chat|Nouveau chat)$/i },
  deepseek: { name: "DeepSeek", url: /^https:\/\/chat\.deepseek\.com\/[\w/?=&.-]*$/, generic: /^(DeepSeek|DeepSeek - Into the Unknown|New chat|Nouveau chat)$/i },
  grok: { name: "Grok", url: /^https:\/\/(grok\.com|x\.com)\/[\w/?=&.-]*$/, generic: /^(Grok|New chat|Nouveau chat|X)$/i },
};
const EXT_ORIGIN = /^(chrome-extension|moz-extension|extension):\/\//i;

/* ---------- Claude Code transcript: the session title (or, without one, its last question to name it) ---------- */
function textOf(content, user) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return user ? null : "";
  const out = [];
  for (const b of content) {
    if (!b || typeof b !== "object") continue;
    if (user && b.type === "tool_result") return null;
    if (b.type === "text" && typeof b.text === "string") out.push(b.text);
  }
  return out.join("\n");
}
async function readTranscript(p) {
  if (!p || typeof p !== "string" || !/\.jsonl$/i.test(p)) return null;
  let fh = null;
  try {
    fh = await fs.promises.open(p, "r");
    const size = (await fh.stat()).size, take = Math.min(size, 3 * 1024 * 1024), buf = Buffer.alloc(take);
    await fh.read(buf, 0, take, size - take);
    const lines = buf.toString("utf8").split("\n");
    let title = null, q = null, lastPrompt = null;
    for (let i = lines.length - 1; i >= 0 && !(q && title); i--) {
      const l = lines[i];
      if (l.length < 10) continue;
      const isTitle = (!title && (l.includes('"custom-title"') || l.includes('"type":"summary"'))) || (!lastPrompt && l.includes('"type":"last-prompt"'));
      const isMsg = !q && l.includes('"type":"user"');
      if (!isTitle && !isMsg) continue;
      let j; try { j = JSON.parse(l); } catch (_) { continue; }
      if (j.type === "custom-title") { title = title || j.customTitle || null; continue; }
      if (j.type === "summary") { title = title || j.summary || null; continue; }
      if (j.type === "last-prompt") { lastPrompt = lastPrompt || (typeof j.lastPrompt === "string" ? j.lastPrompt : null); continue; }
      if (q || j.isSidechain || !j.message) continue;
      if (j.type === "user") {
        if (j.isMeta || j.isCompactSummary) continue;
        const t = textOf(j.message.content, true);
        if (t && t.trim() && !t.trim().startsWith("<")) q = t.trim();
      }
    }
    if (!q && lastPrompt && lastPrompt.trim() && !lastPrompt.trim().startsWith("<")) q = lastPrompt.trim();   // a long turn: the question is further back than what was read
    const r = {};
    if (title) r.title = String(title).slice(0, 200);
    if (q) r.q = q.slice(0, Q_MAX);
    return Object.keys(r).length ? r : null;
  } catch (_) { return null; }
  finally { if (fh) fh.close().catch(() => {}); }
}

function createAgents(opts) {
  const dir = opts.dir;
  let server = null, port = 0, token = "", extSeen = 0, extInfo = null, chatSeen = 0, expTimer = null;
  const agents = new Map();
  const log = opts.log || (() => {});

  /* ---------- token + port files (read by the hook program and by vulqen.cmd) ---------- */
  function loadToken() {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, "agent.json"), "utf8")); if (/^[a-f0-9]{32}$/.test(j.token)) return j.token; } catch (_) {}
    return crypto.randomBytes(16).toString("hex");
  }
  function writeFiles() {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "agent.json"), JSON.stringify({ port, token, pid: process.pid }, null, 1));
      fs.writeFileSync(path.join(dir, "agent.env"), "PORT=" + port + "\r\nTOKEN=" + token + "\r\n");
    } catch (e) { log("agent files " + e.message); }
  }

  /* ---------- agents: planets on Vulqen's ring ---------- */
  const LABEL = { claude: "Claude Code", codex: "Codex", chatgpt: "ChatGPT", claudeai: "Claude", deepseek: "DeepSeek", grok: "Grok", cursor: "Cursor", run: "Command" };
  const base = (p) => (p ? String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop().slice(0, 40) : "");
  const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
  // the mark on its planet: the app's letter (C, X, G), or the agent's number when the same app has several at once
  const LETTER = (a) => { const k = String(a.kind || "").toLowerCase(); if (k === "claude") return "C"; if (k === "codex") return "X"; if (k === "chatgpt") return "G"; if (k === "claudeai") return "C"; if (k === "deepseek") return "D"; if (k === "grok") return "K"; const n = String(a.name || "").trim(); return n ? n[0].toUpperCase() : ""; };
  function list() {
    const now = Date.now();
    for (const [k, a] of agents) if ((a.state === "done" || a.state === "err") && now - a.t > KEEP_DONE || now - a.t > KEEP_RUN) agents.delete(k);
    const L = [...agents.values()].sort((a, b) => a.since - b.since).slice(-MAX), per = {};
    for (const a of L) per[a.kind] = (per[a.kind] || 0) + 1;
    return L.map((a) => ({ ...a, tag: per[a.kind] > 1 && a.n ? String(a.n) : LETTER(a) }));
  }
  // its number: the smallest one free when it arrives, kept as long as it stays (1, 2, 3…)
  function freeNumber() { const used = new Set([...agents.values()].map((x) => x.n)); let n = 1; while (used.has(n)) n++; return n; }
  function upsert(id, patch) {
    if (!id) return;
    id = String(id).slice(0, 120);
    const now = Date.now(), prev = agents.get(id);
    if (patch.state === "end") { if (agents.delete(id)) opts.onChange(list(), null); return; }
    const a = Object.assign(prev ? { ...prev } : { id, since: now, n: freeNumber() }, patch, { t: now });
    if (!a.n) a.n = freeNumber();
    a.st0 = !prev || prev.state !== a.state ? now : prev.st0 || prev.since;              // when this state began (the label on the ring)
    a.name = String(a.name || "Agent").slice(0, 40); a.project = String(a.project || "").slice(0, 60); a.msg = String(a.msg || "").slice(0, 160);
    a.topic = short(a.topic, 90);
    agents.set(id, a);
    while (agents.size > 40) agents.delete(agents.keys().next().value);
    const L = list(), changed = !prev || prev.state !== a.state ? L.find((x) => x.id === id) || a : null;
    opts.onChange(L, changed && patch.quiet ? Object.assign({}, changed, { quiet: true }) : changed);
  }

  /* ---------- conversations: a title, a state and times. What was asked and answered is never kept. ---------- */
  const convFile = () => path.join(dir, "conversations.json");
  let convs = new Map(), convTimer = null;
  function loadConvs() {
    try {
      let raw = ""; try { raw = fs.readFileSync(convFile(), "utf8"); } catch (_) { return; }
      let arr; try { arr = JSON.parse(raw); } catch (e) { try { fs.renameSync(convFile(), convFile() + ".damaged"); } catch (_) {} log("conversations unreadable, kept aside"); return; }
      const old = Date.now() - CONV_TTL;
      if (Array.isArray(arr)) for (const c of arr) if (c && c.id && c.t > old) {
        c.turns = (c.turns || []).map((t) => ({ t0: t.t0 || 0, t1: t.t1 || 0, steps: t.steps || 0 }));   // older versions kept the text: dropped
        c.hist = Array.isArray(c.hist) ? c.hist.filter((h) => Array.isArray(h) && typeof h[0] === "string" && h[1] > 0).slice(-HIST) : [];
        if (!c.nT) c.nT = c.turns.length;
        convs.set(c.id, c);
      }
    } catch (_) {}
  }
  function saveConvs(now) {                                    // what a permission asks (a command, a file) stays in memory
    clearTimeout(convTimer);
    const write = () => { try { fs.mkdirSync(dir, { recursive: true }); const tmp = convFile() + ".tmp"; fs.writeFileSync(tmp, JSON.stringify([...convs.values()].map((c) => (/^wants to /.test(c.msg || "") ? { ...c, msg: "needs you" } : c)))); fs.renameSync(tmp, convFile()); } catch (e) { log("conversations " + e.message); } };
    if (now) write(); else convTimer = setTimeout(write, 800);
  }
  const summary = (c) => {
    const last = c.turns[c.turns.length - 1] || {};
    const state = (c.state === "run" || c.state === "wait") && Date.now() - c.t > KEEP_RUN ? "idle" : c.state;   // no news for hours: it stopped without saying
    return { id: c.id, src: c.src, name: c.name, project: c.project, title: c.title, state, msg: c.msg, t: c.t, t0: c.t0, unread: !!c.unread,
      dur: last.t1 && last.t0 ? last.t1 - last.t0 : 0, steps: last.steps || 0, open: !!(last.t0 && !last.t1), nT: c.nT || c.turns.length,
      desk: !!c.desk, hist: c.hist || [], work: c.turns.reduce((n, x) => n + (x.t0 ? (x.t1 || Date.now()) - x.t0 : 0), 0), perm: permOf(c.id) };
  };
  function convList() { const old = Date.now() - CONV_TTL; return [...convs.values()].filter((c) => c.t > old).sort((a, b) => b.t - a.t).map(summary); }
  // an hour after it was last used, a conversation leaves: from the list, from the ring, and its notifications go (main)
  function expire() {
    const old = Date.now() - CONV_TTL, gone = [...convs.values()].filter((c) => c.t <= old).map((c) => c.id);
    if (!gone.length) return gone;
    for (const id of gone) { convs.delete(id); agents.delete(id); }
    opts.onChange(list(), null);
    convChanged(null);
    if (opts.onExpire) opts.onExpire(gone);
    return gone;
  }
  function convChanged(c, ev) { saveConvs(); if (opts.onConv) opts.onConv(convList(), c ? Object.assign(summary(c), { ev }) : null); }
  function conv(id, src, at, patch) {
    let c = convs.get(id);
    if (!c) {
      c = { id, src, name: LABEL[src] || src, project: "", title: "", state: "", msg: "", t0: at, t: at, unread: false, turns: [], hist: [], nT: 0 };
      convs.set(id, c);
      if (convs.size > CONV_MAX) { const oldest = [...convs.values()].sort((a, b) => a.t - b.t)[0]; convs.delete(oldest.id); }
    }
    for (const [k, v] of Object.entries(patch || {})) if (k !== "state" && v !== undefined && v !== null && v !== "") c[k] = v;
    setSt(c, (patch && patch.state) || c.state || "run", at);
    c.t = Math.max(c.t || 0, at);
    return c;
  }
  // every change of state is kept (time only): the conversation's timeline in the app
  function setSt(c, s, at) {
    if (c.state === s) return;
    c.state = s;
    (c.hist = c.hist || []).push([s, at || Date.now()]);
    if (c.hist.length > HIST) c.hist.splice(0, c.hist.length - HIST);
  }
  // a conversation without a title of its own is named after its first question (only those few words are kept)
  const nameFrom = (c, q) => { if (!c.title && q && !String(q).trim().startsWith("<")) c.title = short(q, 80); };
  // a Claude Code session of the Claude desktop app: the title the app shows wins
  function appTitle(c) {
    if (!opts.claudeTitle || !c.sid) return;
    opts.claudeTitle(c.sid).then((t) => { if (t && t !== c.title) { c.title = short(t, 120); c.appTitled = true; convChanged(c, "title"); } }).catch(() => {});
  }
  function startTurn(c, at) {
    const last = c.turns[c.turns.length - 1];
    if (last && !last.t1 && at - last.t0 < 5000) return last;                    // the same question reported twice
    const t = { t0: at, t1: 0, steps: 0 };
    c.turns.push(t); if (c.turns.length > TURNS) c.turns.splice(0, c.turns.length - TURNS);
    c.nT = (c.nT || 0) + 1;
    return t;
  }
  function endTurn(c, at) {
    let t = c.turns[c.turns.length - 1];
    const again = t && t.t1 && at - t.t1 < 2 * 60000;                            // the same turn reported twice (a Stop hook that blocked once)
    if (!t || (t.t1 && !again)) t = startTurn(c, at);
    t.t1 = at;
    return t;
  }

  /* ---------- Claude Code asks for a permission: answered from Vulqen (Allow once / Deny) ----------
     The hook (curl) waits at most PERM_HOLD for an answer. Nothing is sent back when the setting is off, when the user is
     at the agent's own window, when the question gets answered there, or on time-out: Claude Code then asks as usual.
     Never answered on its own. What is asked (a command, a file name) stays in memory, never on disk. */
  const perms = new Map();                                       // conversation id -> { id, tool, what, t, res, timer, watch }
  function permOf(cid) { const p = perms.get(cid); return p ? { id: p.id, tool: p.tool, what: p.what, t: p.t } : null; }
  function permWhat(b) {
    const i = b.tool_input && typeof b.tool_input === "object" ? b.tool_input : {};
    let what = "";
    if (typeof i.command === "string") what = i.command;
    else if (typeof i.file_path === "string") what = path.basename(i.file_path);
    else if (typeof i.notebook_path === "string") what = path.basename(i.notebook_path);
    else if (typeof i.url === "string") { try { what = new URL(i.url).host; } catch (_) { what = i.url; } }
    else if (typeof i.path === "string") what = i.path;
    else if (typeof i.pattern === "string") what = i.pattern;
    return { tool: String(b.tool_name || "a tool").replace(/^mcp__/, "").slice(0, 60), what: short(what, 160) };
  }
  // answer: "allow" | "deny" | null (nothing: Claude Code asks in its own window)
  function permEnd(cid, answer) {
    const p = perms.get(cid); if (!p) return false;
    perms.delete(cid); clearTimeout(p.timer); clearInterval(p.watch);
    try {
      if (!p.res.writableEnded) {
        if (answer) {
          const decision = answer === "allow" ? { behavior: "allow" } : { behavior: "deny", message: "The user said no from Vulqen." };
          p.res.writeHead(200, { "Content-Type": "application/json" });
          p.res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } }));
        } else { p.res.writeHead(204); p.res.end(); }
      }
    } catch (_) {}
    if (opts.onPerm) opts.onPerm(cid, answer);
    return true;
  }
  // the same tool ran (answered in the terminal or the app), or the turn moved on: the question is gone
  function permLetGo(cid, post) {
    const p = perms.get(cid); if (!p) return;
    if (post && (String(post.tool_name || "").replace(/^mcp__/, "") !== p.tool || permWhat(post).what !== p.what)) return;   // another tool of the same turn
    permEnd(cid, null);
    const c = convs.get(cid); if (c) convChanged(c, "perm");
  }
  function permDecide(pid, answer) {
    if (answer !== "allow" && answer !== "deny") return false;
    for (const [cid, p] of perms) if (p.id === pid) {
      permEnd(cid, answer);
      const c = convs.get(cid), at = Date.now();
      if (c) { setSt(c, "run", at); c.msg = "working"; c.t = at; c.unread = false; convChanged(c, "run"); }
      if (agents.has(cid)) upsert(cid, { state: "run", msg: "working", perm: false });
      return true;
    }
    return false;
  }
  function permRequest(b, res) {
    const sid = b.session_id || base(b.cwd) || "session", cid = "claude:" + sid, at = Date.now();
    if (!opts.permAsk || !opts.permAsk()) { res.writeHead(204); res.end(); return; }
    permEnd(cid, null);                                                               // an older question of this session
    const { tool, what } = permWhat(b), project = base(b.cwd);
    const msg = tool === "Bash" && what ? "wants to run " + short(what, 70) : "wants to use " + tool + (what ? " on " + short(what, 50) : "");
    const c = conv(cid, "claude", at, { project, cwd: b.cwd, sid, state: "wait", msg });
    c.unread = true;
    appTitle(c);
    const p = { id: crypto.randomBytes(6).toString("hex"), tool, what, t: at, res };
    const letGo = () => { if (perms.get(cid) === p) { permEnd(cid, null); convChanged(c, "perm"); } };
    p.timer = setTimeout(letGo, PERM_HOLD);
    p.watch = setInterval(() => { if (opts.permAtAgent && opts.permAtAgent()) letGo(); }, 600);
    res.on("close", letGo);                                                          // Claude Code stopped waiting
    perms.set(cid, p);
    convChanged(c, "wait");
    upsert(cid, { name: "Claude Code", kind: "claude", project, conv: cid, state: "wait", msg, topic: c.title, perm: true });
  }

  /* ---------- events ---------- */
  async function fromClaude(b, at = Date.now(), tr = null, offline = false) {
    const ev = b.hook_event_name || "", sid = b.session_id || base(b.cwd) || "session", id = "claude:" + sid;
    const project = base(b.cwd), name = "Claude Code", ring = (patch) => { if (!offline) upsert(id, Object.assign({ name, kind: "claude", project, conv: id }, patch)); };
    if (ev !== "Notification") permLetGo(id, ev === "PostToolUse" ? b : null);        // the question was answered elsewhere
    if (ev === "SessionEnd") { ring({ state: "end" }); const c = convs.get(id); if (c && c.state === "run") { setSt(c, "done", at); convChanged(c, "end"); } return; }
    if (ev === "Notification") {
      const m = String(b.message || ""), c = convs.get(id);
      const idle = b.notification_type === "idle_prompt" || /waiting for your input/i.test(m);
      if (idle && (!c || c.state !== "run")) return;                                     // the turn already ended: nothing new
      const msg = /permission/i.test(m) ? "needs your permission" : "is waiting for you";
      const cc = conv(id, "claude", at, { project, cwd: b.cwd, sid, state: "wait", msg });
      cc.unread = true;
      convChanged(cc, "wait");
      return ring({ state: "wait", msg, topic: cc.title });
    }
    if (ev === "Stop") {
      if (!tr && b.transcript_path) tr = await readTranscript(b.transcript_path);
      const c = conv(id, "claude", at, { project, cwd: b.cwd, sid, state: "done", msg: "finished" });
      if (tr && tr.title) c.title = short(tr.title, 120);
      nameFrom(c, tr && tr.q);
      appTitle(c);
      endTurn(c, at);
      c.unread = true;
      convChanged(c, "done");
      return ring({ state: "done", msg: "finished", topic: c.title });
    }
    if (ev === "UserPromptSubmit") {
      const c = conv(id, "claude", at, { project, cwd: b.cwd, sid, state: "run", msg: "working" });
      nameFrom(c, b.prompt);
      appTitle(c);
      startTurn(c, at);
      convChanged(c, "run");
      return ring({ state: "run", msg: "working", topic: c.title });
    }
    if (ev === "PostToolUse" || ev === "PreToolUse" || ev === "SessionStart") {
      let c = convs.get(id);
      if (!c && ev !== "SessionStart") {                                                  // Vulqen started in the middle of a turn
        c = conv(id, "claude", at, { project, cwd: b.cwd, sid, state: "run", msg: "working" });
        startTurn(c, at);
        readTranscript(b.transcript_path).then((t) => { if (t && c) { if (t.title) c.title = short(t.title, 120); nameFrom(c, t.q); convChanged(c, "run"); } appTitle(c); });
      }
      if (c) {
        const wasWaiting = c.state !== "run";
        setSt(c, "run", at); c.msg = "working"; c.t = at;
        const l = c.turns[c.turns.length - 1]; if (l && !l.t1 && ev === "PostToolUse") l.steps = (l.steps || 0) + 1;
        if (wasWaiting) convChanged(c, "run"); else saveConvs();
      }
      return ring({ state: "run", msg: "working", topic: c && c.title });
    }
  }
  function fromCodex(b, at = Date.now(), offline = false) {
    const cwd = b.cwd || b["working-directory"] || "", tid = b["thread-id"] || b.thread_id || "", id = "codex:" + (tid || b["turn-id"] || base(cwd) || "codex");
    const type = String(b.type || ""), project = base(cwd), msgs = b["input-messages"] || b.input_messages;
    const q = Array.isArray(msgs) && msgs.length ? String(msgs[0]) : typeof msgs === "string" ? msgs : "";
    const ring = (patch) => { if (!offline) upsert(id, Object.assign({ name: "Codex", kind: "codex", project, conv: id }, patch)); };
    if (/approval|permission/i.test(type)) {
      const c = conv(id, "codex", at, { project, cwd, sid: tid, state: "wait", msg: "needs your approval" });
      nameFrom(c, q); c.unread = true;
      convChanged(c, "wait");
      return ring({ state: "wait", msg: "needs your approval", topic: c.title });
    }
    const c = conv(id, "codex", at, { project, cwd, sid: tid, state: "done", msg: "finished its turn" });
    nameFrom(c, q);
    endTurn(c, at);
    c.unread = true;
    convChanged(c, "done");
    return ring({ state: "done", msg: "finished its turn", topic: c.title });
  }
  // chat assistants: ChatGPT, Claude, DeepSeek and Grok, in Chrome or Edge (the Vulqen extension) or in their desktop apps (desktop.js)
  function fromChat(b) {
    const site = String(b.site || "chatgpt").toLowerCase();
    if (!CHAT_SITES[site]) return;
    const S = CHAT_SITES[site];
    const key = String(b.conv || "").replace(/[^\w-]/g, "").slice(0, 80);
    if (!key) return;
    const id = site + ":" + key, prev = b.prev ? site + ":" + String(b.prev).replace(/[^\w-]/g, "").slice(0, 80) : null;
    if (prev && prev !== id && convs.has(prev) && !convs.has(id)) {                         // a new chat got its address
      const c = convs.get(prev); convs.delete(prev); c.id = id; convs.set(id, c);
      if (agents.has(prev)) { const a = agents.get(prev); agents.delete(prev); a.id = id; a.conv = id; agents.set(id, a); }
    }
    chatSeen = Date.now();
    const st = b.state === "done" ? "done" : "run", tt = Number(b.t), at = tt > 0 && tt <= Date.now() + 60000 ? Math.min(tt, Date.now()) : Date.now();
    const late = Date.now() - at > 60000;                                                  // kept by the extension while Vulqen was closed
    const url = S.url.test(String(b.url || "")) && !/[\s"'<>]/.test(String(b.url)) ? String(b.url).slice(0, 300) : "";
    const title = b.title && !S.generic.test(String(b.title).trim()) ? short(b.title, 120) : "";
    const win = b.desk && /^\d{1,20}$/.test(String(b.win || "")) ? String(b.win) : "";
    const c = conv(id, site, at, { project: "", url, state: st, msg: st === "done" ? "replied" : "is answering" });
    if (win) { c.win = win; c.desk = true; } else if (url) { c.win = ""; c.desk = false; }
    if (title) c.title = title;
    nameFrom(c, b.q);
    if (st === "run") startTurn(c, at);
    else { endTurn(c, at); c.unread = !b.seen; }
    convChanged(c, st === "done" ? (b.seen ? "seen" : "done") : "run");
    if (late) return;
    upsert(id, { name: S.name, kind: site, project: "", conv: id, state: st, msg: st === "done" ? "replied" : "is answering", topic: c.title, quiet: !!b.seen });
  }
  function fromEvent(b) {
    const st = String(b.state || "").toLowerCase();
    const state = ["run", "wait", "done", "err", "end"].includes(st) ? st : st === "error" || st === "failed" ? "err" : st === "running" ? "run" : st === "waiting" ? "wait" : "run";
    const kind = String(b.kind || "run").slice(0, 20);
    upsert(b.id || (kind + ":" + (b.agent || "task")), { name: b.agent || LABEL[kind] || "Command", kind, project: base(b.project), state, msg: b.msg || b.title || (state === "done" ? "finished" : state === "err" ? "failed" : state === "wait" ? "is waiting for you" : "working") });
  }

  /* ---------- events kept by vulqen-hook.exe while Vulqen was closed ---------- */
  async function readInbox() {
    const f = path.join(dir, "inbox.jsonl"), g = f + ".reading";
    let raw = "";
    try {
      if (fs.existsSync(f)) {                                                                // the hook program starts a new file from now on
        if (fs.existsSync(g)) { fs.appendFileSync(g, fs.readFileSync(f)); fs.unlinkSync(f); }   // g: left over from a start that crashed
        else fs.renameSync(f, g);
      }
      if (fs.existsSync(g)) raw = fs.readFileSync(g, "utf8");
    } catch (e) { log("inbox " + e.message); return { done: [] }; }
    const done = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch (_) { continue; }
      if (!e || !e.body || typeof e.body !== "object") continue;
      const at = Number(e.t) || Date.now();
      try {
        if (e.src === "claude") await fromClaude(e.body, at, e.tr || null, true);
        else if (e.src === "codex") fromCodex(e.body, at, true);
        else continue;
        const ev = e.src === "claude" ? e.body.hook_event_name : "done";
        if (ev === "Stop" || (e.src === "codex" && !/approval|permission/i.test(String(e.body.type || "")))) {
          const id = e.src === "claude" ? "claude:" + (e.body.session_id || base(e.body.cwd) || "session") : "codex:" + (e.body["thread-id"] || e.body.thread_id || e.body["turn-id"] || base(e.body.cwd) || "codex");
          if (!done.includes(id)) done.push(id);
        }
      } catch (err) { log("inbox event " + err.message); }
    }
    try { fs.unlinkSync(g); } catch (_) {}
    saveConvs(true);
    return { done: done.map((id) => convs.get(id)).filter(Boolean).map(summary) };
  }

  /* ---------- HTTP ---------- */
  function readBody(req) {
    return new Promise((res) => {
      let n = 0; const chunks = [];
      req.on("data", (c) => { n += c.length; if (n > 512 * 1024) { req.destroy(); return; } chunks.push(c); });
      req.on("end", () => { const s = Buffer.concat(chunks).toString("utf8").trim(); if (!s) return res({}); try { res(JSON.parse(s)); } catch (_) { res(null); } });
      req.on("error", () => res(null));
    });
  }
  async function handle(req, res) {
    const u = new URL(req.url, "http://127.0.0.1"), p = u.pathname, origin = req.headers.origin || "";
    const send = (code, obj, extra = {}) => { res.writeHead(code, Object.assign(obj ? { "Content-Type": "application/json" } : {}, extra)); res.end(obj ? JSON.stringify(obj) : undefined); };
    if (p.startsWith("/ext/")) {
      if (!EXT_ORIGIN.test(origin)) return send(403);
      const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
      if (req.method === "OPTIONS") return send(204, null, cors);
      extSeen = Date.now();
      if (p === "/ext/state" && req.method === "GET") return send(200, opts.extState(), cors);
      const b = req.method === "POST" ? await readBody(req) : null;
      if (req.method !== "POST" || !b) return send(400, null, cors);
      if (p === "/ext/hello") { extInfo = { version: String(b.version || "").slice(0, 20), browser: String(b.browser || "").slice(0, 40) }; opts.onExt("hello", extInfo); return send(204, null, cors); }
      if (p === "/ext/blocked") { opts.onExt("blocked", { key: String(b.key || "").slice(0, 40), url: String(b.url || "").slice(0, 300) }); return send(204, null, cors); }
      if (p === "/ext/allow") { opts.onExt("allow", { key: String(b.key || "").slice(0, 40), minutes: Math.max(1, Math.min(30, Number(b.minutes) || 5)) }); return send(200, opts.extState(), cors); }
      if (p === "/ext/mail") { try { if (opts.onMail) opts.onMail(b); } catch (e) { log("mail event " + e.message); } return send(204, null, cors); }
      if (p === "/ext/chat") {
        const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [b];
        for (const it of items) { try { if (it && typeof it === "object") fromChat(it); } catch (e) { log("chat event " + e.message); } }
        return send(204, null, cors);
      }
      return send(404, null, cors);
    }
    // agents: token required, and never from a web page
    if (origin || req.headers["x-vulqen-token"] !== token) return send(403);
    if (p === "/ping") return send(200, { app: "Vulqen", ok: true });
    if (req.method !== "POST") return send(405);
    const b = await readBody(req);
    if (!b || typeof b !== "object") return send(400);
    try {
      if (p === "/hook/claude-perm") return permRequest(b, res);                     // answered later (Allow once / Deny) or let go
      if (p === "/hook/claude") await fromClaude(b);
      else if (p === "/hook/codex") fromCodex(b);
      else if (p === "/event") fromEvent(b);
      else return send(404);
    } catch (e) { log("agent event " + e.message); }
    return send(204);   // empty body: Claude Code adds hook output to the conversation, so nothing is printed
  }
  function listenOn(i) {
    return new Promise((resolve) => {
      if (i >= PORTS.length) return resolve(false);
      const s = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch (_) {} }); });
      s.on("error", () => resolve(listenOn(i + 1)));
      s.listen(PORTS[i], "127.0.0.1", () => { server = s; port = PORTS[i]; resolve(true); });
    });
  }
  async function start() {
    token = loadToken();
    loadConvs();
    const ok = await listenOn(0);
    if (!ok) { log("agent server: no free port"); return { ok: false, away: { done: [] } }; }
    writeFiles();
    // hooks written for another port, token or hook program are brought up to date
    try { if (claudeStatus().state === "stale") connectClaude(); } catch (_) {}
    cxLoad();
    if (dropNotify()) { cx.on = true; cxSave(); }                                         // connected with an older Vulqen: keep it connected
    const away = await readInbox();
    if (cx.on) {
      try { for (const id of cxPoll(true)) { const c = convs.get(id); if (c && !away.done.some((d) => d.id === id)) away.done.push(summary(c)); } } catch (e) { log("codex " + e.message); }
      cxRun(true);
    }
    expire(); expTimer = setInterval(expire, 30000);
    if (opts.onConv) opts.onConv(convList(), null);
    return { ok: true, away };
  }
  function stop() { for (const cid of [...perms.keys()]) permEnd(cid, null); try { if (server) server.close(); } catch (_) {} clearInterval(expTimer); cxRun(false); saveConvs(true); }

  /* ---------- the hook program, copied next to vulqen.cmd so its path never changes with updates ---------- */
  const cliDir = () => process.env.VULQEN_CLI_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), "Vulqen", "bin");
  const hookExe = () => path.join(cliDir(), "vulqen-hook.exe");
  const defaultDir = () => path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Vulqen");
  const dirArg = () => (path.resolve(dir).toLowerCase() === path.resolve(defaultDir()).toLowerCase() ? [] : ["--dir", dir]);
  function hookFresh() {
    try { return !!opts.hookSrc && fs.existsSync(hookExe()) && fs.readFileSync(hookExe()).equals(fs.readFileSync(opts.hookSrc)); } catch (_) { return false; }
  }
  function installLogos() {
    try {
      if (!opts.logoSrc || !fs.existsSync(opts.logoSrc)) return;
      const to = path.join(cliDir(), "logos"); fs.mkdirSync(to, { recursive: true });
      for (const f of fs.readdirSync(opts.logoSrc)) if (/\.png$/i.test(f)) {
        const a = path.join(opts.logoSrc, f), b2 = path.join(to, f);
        if (!fs.existsSync(b2) || fs.statSync(b2).size !== fs.statSync(a).size) fs.copyFileSync(a, b2);
      }
    } catch (e) { log("logos " + e.message); }
  }
  function installHook() {
    if (!opts.hookSrc || !fs.existsSync(opts.hookSrc)) return false;
    installLogos();
    if (hookFresh()) return true;
    try { fs.mkdirSync(cliDir(), { recursive: true }); fs.copyFileSync(opts.hookSrc, hookExe()); return true; }
    catch (e) { log("hook program " + e.message); return fs.existsSync(hookExe()); }
  }

  /* ---------- Claude Code: hooks in ~/.claude/settings.json (run by Git Bash) ---------- */
  const claudeFile = () => path.join(process.env.VULQEN_CLAUDE_DIR || path.join(os.homedir(), ".claude"), "settings.json");
  const CLAUDE_EVENTS = ["UserPromptSubmit", "PostToolUse", "PermissionRequest", "Notification", "Stop", "SessionEnd"];
  const q2 = (s) => '"' + String(s).replace(/\\/g, "/") + '"';
  // tool calls go through curl (fast, nothing to keep when Vulqen is closed); the rest through vulqen-hook.exe
  const claudeCurl = () => `curl -s -m 2 -X POST -H "X-Vulqen-Token: ${token}" -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:${port}/hook/claude || true`;
  const claudeExe = () => [q2(hookExe()), "claude", ...dirArg().map((a, i) => (i ? q2(a) : a))].join(" ");
  // a permission question waits for the answer given in Vulqen; Vulqen closed: curl fails at once and Claude Code asks as usual
  const claudePerm = () => `curl -s -m ${Math.round(PERM_HOLD / 1000) + 5} -X POST -H "X-Vulqen-Token: ${token}" -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:${port}/hook/claude-perm || true`;
  const claudeCmd = (ev) => (ev === "PermissionRequest" ? claudePerm() : ev === "PostToolUse" || !opts.hookSrc ? claudeCurl() : claudeExe());
  const ours = (h) => h && typeof h.command === "string" && (h.command.includes("/hook/claude") || /vulqen-hook\.exe"? claude/.test(h.command));
  function readClaude() {
    const f = claudeFile();
    if (!fs.existsSync(f)) return { f, j: {} };
    const raw = fs.readFileSync(f, "utf8");
    return { f, j: raw.trim() ? JSON.parse(raw) : {}, raw };
  }
  function claudeStatus() {
    try {
      const dirExists = fs.existsSync(path.dirname(claudeFile()));
      const { j } = readClaude();
      const hooks = j.hooks || {};
      const mine = Object.values(hooks).flat().flatMap((m) => (m && m.hooks) || []).filter(ours);
      if (!mine.length) return { state: dirExists ? "off" : "missing" };
      const right = CLAUDE_EVENTS.every((ev) => (hooks[ev] || []).some((m) => m && (m.hooks || []).some((h) => ours(h) && h.command === claudeCmd(ev))));
      const exeOk = !opts.hookSrc || hookFresh();
      return { state: right && mine.length === CLAUDE_EVENTS.length && exeOk ? "on" : "stale" };
    } catch (e) { return { state: "error", error: "Can't read the Claude Code settings file." }; }
  }
  function writeClaude(add) {
    const { f, j, raw } = readClaude();
    if (raw && !fs.existsSync(f + ".vulqen-backup")) fs.writeFileSync(f + ".vulqen-backup", raw);
    j.hooks = j.hooks && typeof j.hooks === "object" ? j.hooks : {};
    for (const ev of Object.keys(j.hooks)) {
      if (!Array.isArray(j.hooks[ev])) continue;
      j.hooks[ev] = j.hooks[ev].map((m) => (m && Array.isArray(m.hooks) ? { ...m, hooks: m.hooks.filter((h) => !ours(h)) } : m)).filter((m) => !(m && Array.isArray(m.hooks) && !m.hooks.length));
      if (!j.hooks[ev].length) delete j.hooks[ev];
    }
    if (add) {
      installHook();
      for (const ev of CLAUDE_EVENTS) {
        const entry = { hooks: [{ type: "command", command: claudeCmd(ev), timeout: ev === "PermissionRequest" ? Math.round(PERM_HOLD / 1000) + 10 : ev === "Stop" ? 10 : 5 }] };
        if (ev === "PostToolUse" || ev === "PermissionRequest") entry.matcher = "*";
        (j.hooks[ev] = j.hooks[ev] || []).push(entry);
      }
    }
    if (!Object.keys(j.hooks).length) delete j.hooks;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
  }
  function connectClaude() { try { writeClaude(true); return claudeStatus(); } catch (e) { log("claude hooks " + e.message); return { state: "error", error: "Can't update the Claude Code settings file." }; } }
  function disconnectClaude() { try { writeClaude(false); return claudeStatus(); } catch (e) { return { state: "error", error: "Can't update the Claude Code settings file." }; } }

  /* ---------- Codex (the Codex app, Codex in ChatGPT, the Codex CLI): read from Codex's own records ----------
     Codex keeps its threads in ~/.codex/state_N.sqlite (title, folder, last change) and each turn in a rollout file
     (task_started ... task_complete). Once Codex is connected here, Vulqen reads them every few seconds, read-only:
     nothing is installed in Codex and its settings are never touched. */
  const codexHome = () => process.env.VULQEN_CODEX_DIR || process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  function codexDb() {
    try {
      const m = fs.readdirSync(codexHome()).map((f) => /^state_(\d+)\.sqlite$/.exec(f)).filter(Boolean).sort((x, y) => Number(y[1]) - Number(x[1]));
      return m.length ? path.join(codexHome(), m[0][0]) : null;
    } catch (_) { return null; }
  }
  let sqlite = null;
  const SQL = () => { if (sqlite === null) { try { sqlite = require("node:sqlite"); } catch (_) { sqlite = false; } } return sqlite; };
  const cxFile = () => path.join(dir, "codex.json");                     // { on, mark }: connected, and the last change already read
  let cx = { on: false, mark: 0 }, cxTimer = null, cxCols = null;
  function cxLoad() { try { const j = JSON.parse(fs.readFileSync(cxFile(), "utf8")); cx = { on: !!j.on, mark: Number(j.mark) || 0 }; } catch (_) {} }
  function cxSave() { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(cxFile(), JSON.stringify(cx)); } catch (_) {} }
  function cxThreads(since) {
    const S = SQL(), f = codexDb(); if (!S || !f) return null;
    let db = null;
    try {
      db = new S.DatabaseSync(f, { readOnly: true });
      if (!cxCols) cxCols = new Set(db.prepare("PRAGMA table_info(threads)").all().map((c) => c.name));
      const has = (c) => cxCols.has(c), at = has("updated_at_ms") ? "updated_at_ms" : "updated_at * 1000";
      const cols = ["id", "cwd", "rollout_path", at + " AS at", has("title") ? "title" : "'' AS title", has("name") ? "name" : "NULL AS name",
        has("archived") ? "archived" : "0 AS archived", has("thread_source") ? "thread_source AS ts" : "NULL AS ts", has("source") ? "source AS so" : "NULL AS so"];
      return db.prepare("SELECT " + cols.join(", ") + " FROM threads WHERE " + at + " > ? ORDER BY " + at + " LIMIT 60").all(Math.floor(since));
    } catch (e) { log("codex records " + e.message); cxCols = null; return null; }
    finally { try { if (db) db.close(); } catch (_) {} }
  }
  // the thread's last turn, from the end of its rollout file: working, waiting for an approval, or finished
  const CX_WAIT = /approval_request|request_user_input|elicitation_request/;
  function cxTurn(file) {
    let fd = null;
    try {
      file = String(file || "").replace(/^\\\\\?\\/, "");
      const size = fs.statSync(file).size, n = Math.min(size, 512 * 1024), buf = Buffer.alloc(n);
      fd = fs.openSync(file, "r"); fs.readSync(fd, buf, 0, n, size - n);
      const lines = buf.toString("utf8").split("\n");
      let latest = null;
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = lines[i]; if (!l.includes('"event_msg"')) continue;
        let j; try { j = JSON.parse(l); } catch (_) { continue; }
        const p = j.payload || {}, t = String(p.type || ""), at = Date.parse(j.timestamp) || 0;
        if (!latest) latest = { t, at };
        if (t === "task_complete" || t === "turn_complete" || t === "turn_aborted") {
          const t0 = Number(p.started_at) ? (Number(p.started_at) < 1e11 ? Number(p.started_at) * 1000 : Number(p.started_at)) : 0;
          return { state: "done", at, t0: t0 || (p.duration_ms ? at - Number(p.duration_ms) : 0) };
        }
        if (t === "task_started" || t === "turn_started") return { state: CX_WAIT.test(latest.t) ? "wait" : "run", at: latest.at, t0: at };
      }
    } catch (_) {}
    finally { if (fd !== null) try { fs.closeSync(fd); } catch (_) {} }
    return null;
  }
  // new activity since the last look. quiet: threads that finished before now are listed, not announced (start-up, connect)
  function cxPoll(quiet) {
    if (!cx.on) return [];
    const rows = cxThreads(Math.max(cx.mark || 0, Date.now() - CONV_TTL));
    if (!rows) return [];
    const done = [];
    for (const r of rows) {
      cx.mark = Math.max(cx.mark || 0, Number(r.at) || 0);
      if (Number(r.archived) || /subagent|guardian/i.test(String(r.ts || "") + String(r.so || ""))) continue;
      const tr = cxTurn(r.rollout_path); if (!tr) continue;
      const id = "codex:" + String(r.id).slice(0, 80), prev = convs.get(id);
      if (prev && prev.cxAt >= tr.at && prev.state === tr.state) continue;                // nothing new in this thread
      const project = base(r.cwd), msg = tr.state === "run" ? "working" : tr.state === "wait" ? "needs your approval" : "finished";
      const c = conv(id, "codex", tr.at || Date.now(), { project, cwd: String(r.cwd || "").replace(/^\\\\\?\\/, ""), sid: String(r.id), state: tr.state, msg });
      const title = String(r.name || r.title || "").replace(/^[\s#>*-]+/, "");
      if (title && !/^files mentioned by the user/i.test(title)) c.title = short(title, 120);
      c.cxAt = tr.at;
      if (tr.state === "run") startTurn(c, tr.t0 || tr.at);
      else if (tr.state === "wait") c.unread = true;
      else { const t = endTurn(c, tr.at); if (tr.t0 && tr.t0 < tr.at) t.t0 = tr.t0; c.unread = true; }
      convChanged(c, tr.state);
      if (quiet && tr.state === "done") { done.push(id); continue; }
      upsert(id, { name: "Codex", kind: "codex", project, conv: id, state: tr.state, msg, topic: c.title });
    }
    cxSave();
    return done;
  }
  function cxRun(on) { clearInterval(cxTimer); cxTimer = on ? setInterval(() => { try { cxPoll(false); } catch (e) { log("codex " + e.message); } }, 3000) : null; }
  // older Vulqen versions added a notify line to config.toml: it goes (a notify line of the Codex app itself is left alone)
  const NOTIFY = /^\s*notify\s*=.*(\/hook\/codex|vulqen-hook\.exe).*(\r?\n)?/m;
  function dropNotify() {
    try {
      const f = path.join(codexHome(), "config.toml"); if (!fs.existsSync(f)) return false;
      const t = fs.readFileSync(f, "utf8"); if (!NOTIFY.test(t)) return false;
      fs.writeFileSync(f, t.replace(NOTIFY, "")); return true;
    } catch (e) { log("codex notify " + e.message); return false; }
  }
  function codexStatus() {
    if (!SQL()) return { state: "error", error: "This PC can't read Codex's records." };
    if (!codexDb()) return { state: "missing" };
    return { state: cx.on ? "on" : "off" };
  }
  function connectCodex() {
    cx.on = true; cx.mark = Math.max(cx.mark || 0, Date.now() - CONV_TTL); cxSave(); dropNotify();
    try { cxPoll(true); } catch (e) { log("codex " + e.message); }
    cxRun(true);
    return codexStatus();
  }
  function disconnectCodex() { cx.on = false; cxSave(); cxRun(false); dropNotify(); return codexStatus(); }

  /* ---------- `vulqen run <command>`: a small .cmd on the user's PATH ---------- */
  function cliStatus() {
    const f = path.join(cliDir(), "vulqen.cmd");
    if (!fs.existsSync(f)) return { state: "off", dir: cliDir() };
    return { state: fs.readFileSync(f, "utf8") === CLI ? "on" : "stale", dir: cliDir() };
  }
  function installCli() {
    return new Promise((resolve) => {
      try { fs.mkdirSync(cliDir(), { recursive: true }); fs.writeFileSync(path.join(cliDir(), "vulqen.cmd"), CLI); }
      catch (e) { return resolve({ state: "error", error: "Can't write the vulqen command." }); }
      if (process.env.VULQEN_CLI_DIR) return resolve(cliStatus());          // tests never touch the real PATH
      // add the folder to the user's PATH, keeping the raw (unexpanded) value and its REG_EXPAND_SZ type
      execFile("reg", ["query", "HKCU\\Environment", "/v", "Path"], { windowsHide: true, encoding: "utf8" }, (err, out) => {
        const m = !err && String(out).match(/Path\s+(REG_\w+)\s+(.*)/i);
        const cur = m ? m[2].trim() : "", type = m ? m[1] : "REG_EXPAND_SZ";
        if (cur.toLowerCase().split(";").map((s) => s.trim().replace(/\\$/, "")).includes(cliDir().toLowerCase())) return resolve(cliStatus());
        const next = (cur ? cur.replace(/;+$/, "") + ";" : "") + cliDir();
        if (next.length > 2000) return resolve({ state: "error", error: "Your PATH is too long to add the vulqen command." });
        execFile("reg", ["add", "HKCU\\Environment", "/v", "Path", "/t", type === "REG_SZ" ? "REG_SZ" : "REG_EXPAND_SZ", "/d", next, "/f"], { windowsHide: true }, (e2) => {
          if (e2) return resolve({ state: "error", error: "Can't add the vulqen command to your PATH." });
          try { opts.envChanged && opts.envChanged(); } catch (_) {}
          resolve(cliStatus());
        });
      });
    });
  }

  /* ---------- conversations: open, mark as viewed, remove ---------- */
  function convGet(id) { const c = convs.get(id); return c ? Object.assign(summary(c), { cwd: c.cwd || "", sid: c.sid || "", url: c.url || "", win: c.win || "" }) : null; }
  // "Viewed": the user saw the agent finish, so it is no longer new and its planet leaves the ring (main clears its notifications)
  function convView(id) {
    const ids = id === "*" ? [...convs.values()].filter((c) => c.unread).map((c) => c.id) : [id];
    for (const k of ids) {
      const c = convs.get(k); if (c) c.unread = false;
      const a = agents.get(k); if (a && a.state !== "run") agents.delete(k);
    }
    opts.onChange(list(), null);
    convChanged(null);
    return ids;
  }
  function convRemove(id) {
    if (id === "*") convs.clear(); else convs.delete(id);
    convChanged(null);
  }

  return {
    start, stop, list, upsert,
    info: () => ({ port, running: !!server, ext: extSeen && Date.now() - extSeen < 20000 ? extInfo || {} : null, chat: chatSeen }),
    extConnected: () => !!extSeen && Date.now() - extSeen < 20000,
    claudeStatus, connectClaude, disconnectClaude, codexStatus, connectCodex, disconnectCodex, cliStatus, installCli, installLogos,
    hookExe, convList, convGet, convView, convRemove, unread: () => [...convs.values()].filter((c) => c.unread).length,
    permDecide, perms: () => [...perms.keys()].map((cid) => Object.assign({ conv: cid }, permOf(cid))),
    chat: fromChat,
    _test: { fromClaude, fromCodex, fromEvent, fromChat, readInbox, token: () => token, hookExe, cxPoll, expire, codexDb, ttl: CONV_TTL }
  };
}

/* the `vulqen` command. Usage: vulqen run <command>   (reports start and end to Vulqen, exit code unchanged) */
const CLI = [
  "@echo off",
  "setlocal EnableExtensions DisableDelayedExpansion",
  "set \"VQ_ARGS=%*\"",
  "if /i \"%~1\"==\"run\" set \"VQ_ARGS=%VQ_ARGS:~4%\"",
  "if not defined VQ_ARGS (echo Usage: vulqen run ^<command^> & exit /b 1)",
  "set \"VQ_PORT=\" & set \"VQ_TOKEN=\"",
  "if exist \"%APPDATA%\\Vulqen\\agent.env\" for /f \"usebackq tokens=1,* delims==\" %%a in (\"%APPDATA%\\Vulqen\\agent.env\") do set \"VQ_%%a=%%b\"",
  "set \"VQ_ID=run-%RANDOM%%RANDOM%\"",
  "for /f \"tokens=1\" %%a in (\"%VQ_ARGS%\") do set \"VQ_NAME=%%~na\"",
  "set \"VQ_DIR=%CD:\\=/%\"",
  "if defined VQ_PORT curl -s -m 2 -o NUL -X POST -H \"X-Vulqen-Token: %VQ_TOKEN%\" -H \"Content-Type: application/json\" --data \"{\\\"id\\\":\\\"%VQ_ID%\\\",\\\"agent\\\":\\\"%VQ_NAME%\\\",\\\"kind\\\":\\\"run\\\",\\\"state\\\":\\\"run\\\",\\\"project\\\":\\\"%VQ_DIR%\\\"}\" http://127.0.0.1:%VQ_PORT%/event >NUL 2>&1",
  "call %VQ_ARGS%",
  "set \"VQ_RC=%ERRORLEVEL%\"",
  "set \"VQ_ST=done\"",
  "if not \"%VQ_RC%\"==\"0\" set \"VQ_ST=err\"",
  "if defined VQ_PORT curl -s -m 2 -o NUL -X POST -H \"X-Vulqen-Token: %VQ_TOKEN%\" -H \"Content-Type: application/json\" --data \"{\\\"id\\\":\\\"%VQ_ID%\\\",\\\"agent\\\":\\\"%VQ_NAME%\\\",\\\"kind\\\":\\\"run\\\",\\\"state\\\":\\\"%VQ_ST%\\\",\\\"project\\\":\\\"%VQ_DIR%\\\"}\" http://127.0.0.1:%VQ_PORT%/event >NUL 2>&1",
  "exit /b %VQ_RC%",
  ""
].join("\r\n");

module.exports = { createAgents, readTranscript, PORTS };
