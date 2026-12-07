// Chat assistants' desktop apps (ChatGPT, Claude, Grok, DeepSeek), watched by hook/vulqen-watch.exe through UI Automation.
// The watcher reports each app window's chat title and whether an answer is being written; this module turns that
// into the same "run" / "done" events the browser extension sends (agents.fromChat), and brings a window back to
// the front when its conversation is opened from Vulqen. Codex inside the ChatGPT app is left to the Codex reader.
"use strict";
const { spawn } = require("child_process"), crypto = require("crypto");

const GENERIC = /^(chatgpt|chatgpt classic|claude|grok|deepseek|new chat|nouveau chat|nueva conversación|neuer chat|nuova chat|nova conversa|untitled|sans titre)$/i;
const SUFFIX = /\s+[-–|]\s+(claude|chatgpt|grok|deepseek)$/i;

function createDesktop(opts) {
  const log = opts.log || (() => {});
  let child = null, buf = "", stopped = true, restarts = 0, timer = null;
  const wins = new Map();                         // hwnd -> { app, title, busy, run (conv key of the answer being written) }

  const cleanTitle = (t) => String(t || "").replace(SUFFIX, "").trim();
  const keyOf = (app, title) => "d" + crypto.createHash("sha1").update(app + "\n" + title).digest("hex").slice(0, 20);

  function onLine(line) {
    let m; try { m = JSON.parse(line); } catch (_) { return; }
    if (m.ready) { restarts = 0; return; }
    if (m.gone) { wins.delete(String(m.gone)); return; }
    if (!m.app || !m.hwnd) return;
    const h = String(m.hwnd), prev = wins.get(h) || { busy: false, run: null };
    const raw = String(m.title || "");
    if (m.app === "claudeai" && /\s-\s*Claude Code$/i.test(raw)) { wins.set(h, Object.assign(prev, { app: m.app, busy: false })); return; }   // Claude Code: its own hooks
    const title = cleanTitle(raw), named = title && !GENERIC.test(title);
    const w = Object.assign(prev, { app: m.app, title });
    wins.set(h, w);
    if (m.codex) { w.busy = false; w.run = null; return; }
    const item = { site: m.app, state: null, title: named ? title : "", win: h, pid: Number(m.pid) || 0, desk: true, t: Date.now() };
    if (m.busy && !w.busy) {
      w.busy = true;
      w.run = named ? keyOf(m.app, title) : "w" + h + "-" + Date.now().toString(36);
      opts.onChat(Object.assign(item, { state: "run", conv: w.run }));
    } else if (!m.busy && w.busy) {
      w.busy = false;
      const conv = named ? keyOf(m.app, title) : w.run;
      opts.onChat(Object.assign(item, { state: "done", conv, prev: w.run !== conv ? w.run : undefined, seen: !!m.fg }));
      w.run = null;
    } else if (w.busy && named && w.run && w.run.startsWith("w")) {
      // a new chat got its title while the answer was being written
      const conv = keyOf(m.app, title);
      opts.onChat(Object.assign(item, { state: "run", conv, prev: w.run }));
      w.run = conv;
    }
  }

  function start() {
    if (child || !opts.exe) return;
    stopped = false;
    try {
      child = spawn(opts.exe, [String(opts.every || 1500)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch (e) { log("watch spawn " + e.message); child = null; return; }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) onLine(l); }
    });
    child.on("error", (e) => log("watch " + e.message));
    child.on("exit", (code) => {
      child = null; buf = "";
      for (const w of wins.values()) w.busy = false;
      if (stopped || restarts >= 5) return;
      restarts++;
      log("watch exited " + code + ", restart " + restarts);
      timer = setTimeout(start, 3000 * restarts);
    });
  }
  function stop() {
    stopped = true; clearTimeout(timer);
    if (child) { try { child.stdin.end(); } catch (_) {} const c = child; setTimeout(() => { try { c.kill(); } catch (_) {} }, 1500); }
    child = null; wins.clear();
  }
  function focus(hwnd) {
    const h = String(hwnd || "");
    if (!child || !/^\d{1,20}$/.test(h) || !wins.has(h)) return false;
    try { child.stdin.write("focus " + h + "\n"); return true; } catch (_) { return false; }
  }
  return { start, stop, focus, running: () => !!child, windows: () => [...wins.values()].map((w) => ({ app: w.app, title: w.title, busy: w.busy })), _line: onLine };
}

module.exports = { createDesktop };
