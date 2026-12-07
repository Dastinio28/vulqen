/* Vulqen in a browser / on a phone: stands in for the desktop app's main process.
   Data stays in this browser, and syncs with Vulqen on a PC once linked (QR code from the PC). */
(function () {
"use strict";
if (window.vulqen) return;
const VS = window.VulqenSync, KEY = "vulqen.web.v1", OLD_KEY = "veyra.web.v1", VERSION = "0.7.0";
document.documentElement.classList.add("web");
const DEF = { size: 96, tint: "lavender", eyesFollow: true, idleLife: true, bubbles: true, onTop: true, watch: false, watchAlways: false, graceMin: 10, throwing: false, confetti: true, autoBreak: true, breakMin: 5, sites: [] };
let st = {};
try { st = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY)) || {}; } catch (_) { st = {}; }   // data saved before the rename is kept
st.tasks = Array.isArray(st.tasks) ? st.tasks : [];
st.focusMin = st.focusMin || 25;
st.stats = st.stats || { days: {} };
st.settings = Object.assign({}, DEF, st.settings || {});
VS.ensure(st);
let linkedNow = false;
function takeLink() {
  const m = location.hash.match(/link=([a-z0-9]{32,64})/);
  if (!m) return false;
  if (st.sync.id !== m[1]) { st.sync.id = m[1]; st.sync.others = {}; linkedNow = true; }
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}
takeLink();
let saveT = null;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {} }, 120); };
save();

const L = {};
const on = (ch) => (cb) => { (L[ch] = L[ch] || []).push(cb); };
const emit = (ch, d) => (L[ch] || []).forEach((f) => { try { f(d); } catch (e) { console.error(e); } });

/* ---------- stats (this browser + every linked device) ---------- */
function today() { const k = VS.dayKey(); return st.stats.days[k] || (st.stats.days[k] = { focusMin: 0, sessions: 0, tasksDone: 0 }); }
function statsView() {
  const all = VS.combinedDays(st), days = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const s = all[VS.dayKey(d)] || {}; days.push({ key: VS.dayKey(d), dow: d.getDay(), focusMin: s.focusMin || 0, sessions: s.sessions || 0, tasksDone: s.tasksDone || 0 }); }
  const has = (d) => { const s = all[VS.dayKey(d)]; return !!(s && s.focusMin > 0); };
  let streak = 0; const d = new Date(); if (!has(d)) d.setDate(d.getDate() - 1);
  while (has(d) && streak < 3650) { streak++; d.setDate(d.getDate() - 1); }
  return { days, streak };
}

/* ---------- focus timer (shared with the PC when linked) ---------- */
const F = () => st.sync.focus;
const view = () => ({ mode: F().mode, end: F().end, dur: F().dur || 1 });
function setFocus(mode, end, dur) {
  st.sync.focus = { mode, end, dur, t: Date.now(), by: st.sync.device };
  save(); emit("focus", view()); soon(600);
}
function record(min, done) {
  if (F().by && F().by !== st.sync.device) return;          // started on the PC: counted there
  const d = today(); d.focusMin = Math.round((d.focusMin + min) * 10) / 10; if (done) d.sessions++;
  save(); emit("stats", statsView());
}
function tick() {
  const f = F(), now = Date.now();
  if (f.mode === "focus" && now >= f.end) {
    record(f.dur / 60000, true);
    try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch (_) {}
    const br = (st.settings.breakMin || 5) * 60000;
    if (st.settings.autoBreak && f.end + br > now) setFocus("pause", f.end + br, br); else setFocus("repos", 0, 0);
  } else if (f.mode === "pause" && now >= f.end) setFocus("repos", 0, 0);
}
setInterval(tick, 1000);

/* ---------- sync loop ---------- */
let syncT = null, busy = false, again = false;
function syncInfo() { return { enabled: !!st.sync.id, last: st.sync.lastSync || 0, error: st.sync.error || null }; }
function soon(ms = 1500) { if (!st.sync.id) return; clearTimeout(syncT); syncT = setTimeout(sync, ms); }
async function sync() {
  if (!st.sync.id || document.hidden) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    const ch = await VS.syncNow(st);
    st.sync.error = null;
    if (ch) {
      if (ch.tasks) emit("tasks", st.tasks);
      if (ch.focusMin) emit("focusMin", st.focusMin);
      if (ch.focus) emit("focus", view());
      if (ch.stats || ch.tasks) emit("stats", statsView());
    }
  } catch (e) { st.sync.error = "offline"; }
  busy = false; save(); emit("sync", syncInfo());
  clearTimeout(syncT); syncT = setTimeout(sync, again ? 300 : 20000); again = false;
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); sync(); } });
addEventListener("hashchange", () => { if (takeLink()) { save(); emit("sync", syncInfo()); sync(); } });
addEventListener("online", () => sync());

window.vulqen = {
  platform: "web",
  hubLoad: async () => {
    tick(); setTimeout(sync, 400);
    return { settings: st.settings, focusMin: st.focusMin, tasks: st.tasks, stats: statsView(), focus: view(), awake: true, autostart: false,
      version: VERSION, welcome: !st.onboarded, view: "home", sync: syncInfo(), linkedNow };
  },
  setSettings: (p) => { Object.assign(st.settings, p || {}); save(); emit("settings", st.settings); },
  saveSetting: (k, v) => { if (k === "focusMin" && Number.isFinite(v)) { st.focusMin = Math.max(5, Math.min(120, Math.round(v / 5) * 5)); st.sync.fmT = Date.now(); save(); emit("focusMin", st.focusMin); soon(); } },
  setTasks: (tasks) => {
    if (!Array.isArray(tasks)) return;
    const prev = st.tasks, was = new Set(prev.filter((t) => t.done).map((t) => String(t.id)));
    st.tasks = tasks.map((t) => { const o = { id: t.id, text: String(t.text || "").slice(0, 200), done: !!t.done }; if (/^\d{4}-\d{2}-\d{2}$/.test(t.day || "")) o.day = t.day; if (t.ext) { o.ext = t.ext; o.src = t.src || ""; if (t.url) o.url = t.url; } return o; });
    VS.touchTasks(st, prev);
    const newly = st.tasks.filter((t) => t.done && !was.has(String(t.id))).length;
    if (newly) { today().tasksDone += newly; emit("stats", statsView()); }
    save(); soon();
  },
  focusStart: (min) => { const ms = Math.max(5, Math.min(120, min | 0)) * 60000; setFocus("focus", Date.now() + ms, ms); },
  focusStop: () => {
    const f = F();
    if (f.mode === "focus") { const el = (Date.now() - (f.end - f.dur)) / 60000; if (el >= 1) record(el, false); }
    setFocus("repos", 0, 0);
  },
  welcomeDone: () => { st.onboarded = true; save(); },
  syncUnlink: () => { st.sync.id = null; st.sync.others = {}; save(); emit("sync", syncInfo()); emit("stats", statsView()); },
  copy: (text) => navigator.clipboard.writeText(text),
  openUrl: (u) => window.open(u, "_blank", "noopener"),
  setAutostart() {}, winCtl() {}, quit() {}, sleep() {}, wake() {},
  onSettings: on("settings"), onTasks: on("tasks"), onFocusMin: on("focusMin"), onFocus: on("focus"), onStats: on("stats"),
  onAwake: on("awake"), onView: on("view"), onAutostart: on("autostart"), onMaximized: on("maximized"), onSync: on("sync")
};

if ("serviceWorker" in navigator && location.protocol === "https:") addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
})();
