"use strict";
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, globalShortcut, clipboard, shell, powerMonitor, safeStorage, Notification, nativeTheme } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
// Start-up timing (VULQEN_TIMING=1): milliseconds since the process started, written to timing.json
const MARKS = {}, TIMING = !!process.env.VULQEN_TIMING;
function mark(n) { if (!TIMING || MARKS[n]) return; MARKS[n] = Math.round(process.uptime() * 1000); if (n === "first-frame") setTimeout(() => { try { fs.writeFileSync(path.join(app.getPath("userData"), "timing.json"), JSON.stringify(MARKS, null, 1)); } catch (_) {} }, 3000); }
mark("main");
const VSync = require("./renderer/sync-core.js");
const Quiet = require("./quiet.js"), Media = require("./media.js"), Team = require("./team.js"), Review = require("./review.js");
const { createAgents } = require("./agents.js");
const { createDesktop } = require("./desktop.js");
const { createMail } = require("./mail.js");
let Integr = null; try { Integr = require("./integrations.js"); } catch (_) { Integr = null; }

const VERSION = require("./package.json").version;
const SELFTEST = !!process.env.VULQEN_SELFTEST;
const FORCE_FIRST = !!process.env.VULQEN_FIRSTRUN;
const LOGIN = process.argv.includes("--login");          // started by Windows at sign-in: everything not needed right away waits
const CARD_MAX = 318;                             // cards open above (or below) the bar
const Arc = require("./renderer/arc.js");         // the bar: round buttons on an arc of glass round Vulqen
const DOT = 30;                                   // window size while asleep
const SIZE_MIN = 64, SIZE_MAX = 200;
const PAD = 18;                                   // free margin at the window sides so shadows are never cut off
const TINTS = ["lavender", "mint", "sky", "peach", "rose", "lilac"];
const DEFAULTS = {
  size: 96, tint: "lavender",
  eyesFollow: true, idleLife: true, bubbles: true, onTop: true,
  watch: true, watchAlways: true, graceMin: 10, throwing: true, confetti: true,
  autoBreak: true, breakMin: 5,
  sites: ["youtube", "netflix", "twitch", "tiktok", "instagram", "reddit", "facebook", "prime video", "disney+", "9gag"],
  block: true, activeBreaks: true, hideInShares: true, agentBubbles: true, agentToast: true, agentPerms: true, deskChats: true, mailAlerts: true, mailInFocus: false, remindMin: 10,
  quiet: true, quietApps: Quiet.DEFAULT_IDS, quietCustom: [],
  music: { url: "" },
  keys: { focus: "Control+Alt+F", task: "Control+Alt+T", brk: "Control+Alt+B", sleep: "Control+Alt+V" },
  /* 0.8: theme (time of day: light 7:00-21:00, dark after), focus sessions in a row, evening wrap-up, her arc */
  theme: "time", chain: 1, wrapAt: "18:30", arc: ["tasks", "focus", "agents", "music", "app"]
};
const THEMES = ["time", "system", "light", "dark"], ARC_IDS = ["tasks", "focus", "agents", "music", "app", "brk", "quick", "week"];
// is the app dark right now? (the windows' own pages work it out the same way, see hub.js / app.js)
const themeDark = (t, d = new Date()) => t === "dark" || (t === "system" && nativeTheme.shouldUseDarkColors) || ((!t || t === "time") && (d.getHours() >= 21 || d.getHours() < 7));
const HUB_BG = () => (themeDark(settings().theme) ? "#161931" : "#E9ECFA");
const KEY_IDS = ["focus", "task", "brk", "sleep"];
const ACCEL = /^((Control|Ctrl|Alt|Shift|Super|CommandOrControl)\+){1,3}([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Enter|Home|End|Insert|Delete|PageUp|PageDown|Up|Down|Left|Right)$/;
const IT_MANAGED = !!process.execPath && process.execPath.toLowerCase().startsWith(String(process.env.ProgramFiles || "C:\\Program Files").toLowerCase() + "\\");   // per-machine MSI: IT handles updates

if (process.env.VULQEN_USERDATA) app.setPath("userData", process.env.VULQEN_USERDATA);   // tests never touch real data
const LOCKED = app.requestSingleInstanceLock();
if (!LOCKED) app.quit();
// kept from the Veyra days: same Windows identity, updates install over the old app. A copy run from the source code
// gets its own id, so Windows never names Vulqen "Electron" after a test run.
app.setAppUserModelId(app.isPackaged ? "app.veyra.beta" : "app.vulqen.dev");

let win = null, fx = null, hub = null, splash = null, gate = null, tray = null, watcher = null, cursorTimer = null, physTimer = null;
let store = {};
let MS = DEFAULTS.size;
let M = null;                        // top-left of the mascot square, screen coordinates
let layout = { h: "left", v: "up" }; // side the UI opens on
let sleeping = false;
let focusState = { mode: "repos", end: 0, dur: 0 };
let remoteStarted = false, lastAppliedFocus = null;   // a focus started on the phone is counted there, not here
let mascotReady = false, mascotWanted = false, hubReady = false, hubWanted = false, hubWelcome = false, hubView = "home";
const errors = [];
// an unexpected error in the main process is written to the log and Vulqen carries on: never a JavaScript error box on the desktop
process.on("uncaughtException", (e) => { errors.push("main " + (e && e.stack || e)); try { fs.appendFileSync(path.join(app.getPath("userData"), "errors.log"), new Date().toISOString() + " " + (e && e.stack || e) + "\n"); } catch (_) {} });

/* ---------- Storage ---------- */
const storeFile = () => path.join(app.getPath("userData"), "vulqen.json");
function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } }
// Vulqen was called Veyra until 0.6: her data moves over on the first start after the rename.
function loadStore() {
  const s = readJSON(storeFile());
  if (s) return s;
  const old = [path.join(app.getPath("userData"), "veyra.json")];
  if (!process.env.VULQEN_USERDATA) old.push(path.join(app.getPath("appData"), "Veyra", "veyra.json"));
  for (const f of old) { const o = readJSON(f); if (o) { o.migratedFrom = "veyra"; justMigrated = true; return o; } }
  return {};
}
let justMigrated = false;
let saveTimer = null;
function saveStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(path.dirname(storeFile()), { recursive: true }); fs.writeFileSync(storeFile(), JSON.stringify(store, null, 2)); } catch (e) { console.error(e); }
  }, 200);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// a whole number of pixels Windows accepts: Math.round can give -0, which Electron refuses (the drag crash of 0.7.5)
const px = (v) => (Math.round(v) | 0);
const userSettings = () => Object.assign({}, DEFAULTS, store.settings || {});
/* what Vulqen actually does: the user's settings, with the team's policy on top (it can only add, never remove) */
function teamPolicy() { return store.team && store.team.id ? store.team.policy || null : null; }
function settings() {
  const s = userSettings(), p = teamPolicy();
  if (p) {
    if (p.forceBlock) { s.block = true; s.watch = true; }
    if (p.hideInShares) s.hideInShares = true;
    s.sites = [...new Set([...(s.sites || []), ...(p.blockSites || [])])];
    s.quietApps = [...new Set([...(s.quietApps || []), ...(p.quietApps || [])])];
    s.locked = { block: !!p.forceBlock, hideInShares: !!p.hideInShares, sites: p.blockSites || [], quietApps: p.quietApps || [] };
  }
  return s;
}
function sanitize(k, v) {
  const d = DEFAULTS[k];
  if (k === "size") return clamp(Math.round(Number(v) || d), SIZE_MIN, SIZE_MAX);
  if (k === "tint") return TINTS.includes(v) ? v : d;
  if (k === "graceMin") return clamp(Math.round(Number(v) || d), 1, 60);
  if (k === "breakMin") return clamp(Math.round(Number(v) || d), 1, 30);
  if (k === "sites") return Array.isArray(v) ? [...new Set(v.map((s) => String(s).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 60) : d;
  if (k === "quietApps") return Array.isArray(v) ? v.filter((x) => Quiet.CATALOG.some((c) => c.id === x)) : d;
  if (k === "quietCustom") return Array.isArray(v) ? [...new Set(v.map((x) => String(x).slice(0, 200)).filter(Boolean))].slice(0, 40) : d;
  if (k === "music") { const o = v && typeof v === "object" ? v : {}, d = Media.detect(o.url); return { url: d ? d.url : "" }; }
  if (k === "theme") return THEMES.includes(v) ? v : d;
  if (k === "remindMin") return [0, 5, 10, 15, 30].includes(Number(v)) ? Number(v) : d;
  if (k === "chain") return clamp(Math.round(Number(v) || 1), 1, 4);
  if (k === "wrapAt") return v === "" ? "" : /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d;
  if (k === "arc") { const a = Array.isArray(v) ? [...new Set(v.filter((x) => ARC_IDS.includes(x)))].slice(0, 5) : []; return a.length >= 3 ? a : d; }
  if (k === "keys") { const o = Object.assign({}, d), src = v && typeof v === "object" ? v : {}; for (const id of KEY_IDS) if (id in src) { const a = String(src[id] || "").replace(/\bCtrl\b/g, "Control"); o[id] = a === "" ? "" : ACCEL.test(a) ? a : o[id]; } return o; }
  return !!v;
}
function broadcast(ch, data) { for (const w of [win, hub]) if (w && !w.isDestroyed()) w.webContents.send(ch, data); }
const hubSend = (ch, data) => { if (hub && !hub.isDestroyed()) hub.webContents.send(ch, data); };

/* ---------- Stats (focus minutes, sessions, tasks checked, per day) ---------- */
const dayKey = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function today() {
  store.stats = store.stats || {}; store.stats.days = store.stats.days || {};
  const k = dayKey();
  return store.stats.days[k] || (store.stats.days[k] = { focusMin: 0, sessions: 0, tasksDone: 0 });
}
function statsView() {
  const all = VSync.combinedDays(store);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const s = all[dayKey(d)] || {};
    days.push({ key: dayKey(d), dow: d.getDay(), focusMin: s.focusMin || 0, sessions: s.sessions || 0, tasksDone: s.tasksDone || 0 });
  }
  const has = (d) => { const s = all[dayKey(d)]; return !!(s && s.focusMin > 0); };
  let streak = 0; const d = new Date();
  if (!has(d)) d.setDate(d.getDate() - 1);
  while (has(d) && streak < 3650) { streak++; d.setDate(d.getDate() - 1); }
  return { days, streak };
}
const pushStats = () => { if (hub && !hub.isDestroyed()) hub.webContents.send("stats", statsView()); };

/* ---------- Geometry: the window grows with Vulqen's size ---------- */
/* The bar wraps part of the way round her, on the side away from the nearest screen corner, following her shape
   (renderer/arc.js, shared with the mascot window). The window leaves room for it and for a card past it. */
function dims() {
  const up = Arc.box(MS, true, true), dn = Arc.box(MS, true, false), cyo = MS * 0.47;
  const vm = Math.max(0, Math.ceil(up.y1 + 14 - (MS - cyo)), Math.ceil(-dn.y0 + 14 - cyo));                 // the arc's far end (and its shadow) past her feet or head
  const ext = Math.max(Math.ceil(-up.y0 + 8 + CARD_MAX + 10 - cyo), Math.ceil(dn.y1 + 8 + CARD_MAX + 10 - (MS - cyo)));   // the arc, then a card
  const pad = Math.max(PAD, Math.ceil(Math.max(up.x1, dn.x1) + 12 - MS / 2));                               // its near end can pass her other side
  const W = Math.max(Math.round(MS / 2) + 276, Math.round(MS / 2) + Math.ceil(-Math.min(up.x0, dn.x0)) + 10, MS + 16) + PAD + pad;   // the widest card (AI agents, 296 px)
  return { W, H: vm + MS + ext, pad, vm };
}
const center = () => ({ x: Math.round(M.x + MS / 2), y: Math.round(M.y + MS * 0.47) });
function areaFor(p) { return screen.getDisplayNearestPoint({ x: Math.round(p.x + MS / 2), y: Math.round(p.y + MS / 2) }).workArea; }
function defaultM() { const wa = screen.getPrimaryDisplay().workArea; return { x: wa.x + wa.width - MS - 14, y: wa.y + wa.height - MS - 4 }; }
let ui = { open: false, rect: null, l: { h: "left", v: "up" } };   // open bar/card, reported by the mascot window
const LAYOUTS = [{ h: "left", v: "up" }, { h: "right", v: "up" }, { h: "left", v: "down" }, { h: "right", v: "down" }];
function bodyRect(m) { const cx = m.x + MS / 2, cy = m.y + MS * 0.47; return { x: cx - MS * 0.47, y: cy - MS * 0.45, r: cx + MS * 0.47, b: cy + MS * 0.5 }; }
function offset(l) { const { W, H, vm, pad } = dims(); return { x: l.h === "left" ? W - MS - pad : pad, y: l.v === "up" ? H - MS - vm : vm }; }
function uiRectFor(m, l) {
  if (!ui.open || !ui.rect) return null;
  const { W, H } = dims(); let { x, y, w, h } = ui.rect;
  if (l.h !== ui.l.h) x = W - x - w;
  if (l.v !== ui.l.v) y = H - y - h;
  const o = offset(l), ox = m.x - o.x, oy = m.y - o.y;
  return { x: ox + x, y: oy + y, r: ox + x + w, b: oy + y + h };
}
function extent(m, l) {
  const a = bodyRect(m), p = uiRectFor(m, l);
  if (!p) return a;
  return { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), r: Math.max(a.r, p.r), b: Math.max(a.b, p.b) };
}
function shiftFor(m, l, e = extent(m, l)) {
  const d = areaFor(m);
  let dx = 0, dy = 0;
  if (e.x < d.x) dx = d.x - e.x; else if (e.r > d.x + d.width) dx = d.x + d.width - e.r;
  if (e.y < d.y) dy = d.y - e.y; else if (e.b > d.y + d.height) dy = d.y + d.height - e.b;
  return { dx, dy };
}
function clampM() {
  const s = shiftFor(M, layout);
  if (Number.isFinite(s.dx) && Number.isFinite(s.dy)) { M.x += s.dx; M.y += s.dy; }
  if (!Number.isFinite(M.x) || !Number.isFinite(M.y)) M = defaultM();                     // never a position Windows can't take
}
// Pick the side where the open UI fits with the least shifting (keep the current side on ties).
function computeLayout() {
  let best = layout, bestCost = Infinity;
  for (const l of [layout, ...LAYOUTS]) {
    const s = shiftFor(M, l), cost = Math.abs(s.dx) + Math.abs(s.dy);
    if (cost < bestCost - 0.5) { best = l; bestCost = cost; }
  }
  return { h: best.h, v: best.v };
}
function refit() {
  const l = computeLayout();
  const changed = l.h !== layout.h || l.v !== layout.v;
  layout = l; clampM();
  if (changed) sendLayout();
  return changed;
}
function place() {
  if (!win || sleeping) return;
  if (!Number.isFinite(M.x) || !Number.isFinite(M.y)) M = defaultM();
  const o = offset(layout), { W, H } = dims();
  try { win.setBounds({ x: px(M.x - o.x), y: px(M.y - o.y), width: W, height: H }); } catch (e) { updLog("place " + e.message); }
}
function sendLayout() { if (win) win.webContents.send("layout", layout); }
function sendGeom() { if (win) win.webContents.send("geom", { ms: MS, ...dims() }); }
function setSize(px) {
  if (px === MS) return;
  const c = { x: M.x + MS / 2, y: M.y + MS };          // keep her feet where they are
  MS = px; M = { x: c.x - MS / 2, y: c.y - MS };
  refit(); place(); sendGeom();
  store.M = M; saveStore();
}

/* ---------- Mascot window ---------- */
const PRELOAD = () => path.join(__dirname, "preload.js");
const ICON = () => path.join(__dirname, "build", "icon.png");
function track(w, name) {
  w.webContents.on("console-message", (...a) => {
    const d = a[0] && typeof a[0] === "object" && "message" in a[0] ? a[0] : { level: a[1], message: a[2], lineNumber: a[3], sourceId: a[4] };
    const lvl = typeof d.level === "string" ? d.level : ["verbose", "info", "warning", "error"][d.level] || "info";
    if (lvl === "error" || lvl === "warning") errors.push(name + " [" + lvl + "] " + d.message + " (" + path.basename(String(d.sourceId || "")) + ":" + d.lineNumber + ")");
  });
  w.webContents.on("render-process-gone", (_e, det) => errors.push(name + " crashed: " + det.reason));
}
function createWindow(hidden) {
  MS = settings().size;
  M = store.M && typeof store.M.x === "number" ? store.M : defaultM();
  layout = computeLayout(); clampM();
  const o = offset(layout), { W, H } = dims();
  win = new BrowserWindow({
    x: px(M.x - o.x), y: px(M.y - o.y), width: W, height: H,
    frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false,
    resizable: true, thickFrame: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, type: "toolbar", title: "Vulqen",
    icon: ICON(),
    webPreferences: { preload: PRELOAD(), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, v8CacheOptions: "bypassHeatCheck" }
  });
  track(win, "mascot");
  applyOnTop(); applyProtection();
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setMenu(null);
  mark("window"); win.webContents.once("did-finish-load", () => mark("loaded"));
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  mascotWanted = !hidden;
  win.once("ready-to-show", () => { mark("ready-to-show"); mascotReady = true; if (mascotWanted) showMascot(); });
  win.webContents.on("did-finish-load", () => { sendLayout(); sendGeom(); });
  win.on("blur", () => { if (!win || win.isDestroyed()) return; if (settings().onTop) win.setAlwaysOnTop(true, "screen-saver"); win.webContents.send("blur"); });
  startCursor();
  if (!SELFTEST) setTimeout(startWatcher, LOGIN ? 12000 : 4000);   // after the start-up rush
}
// She is shown only once her first 3D frame is drawn (never an empty window, and her entrance plays in full).
let drawn = false, onDrawn = null;
function showMascot() {
  if (!win) return;
  const go = () => { if (!win || win.isDestroyed()) return; win.setOpacity(1); sendLayout(); sendGeom(); win.webContents.send("command", { type: "spawn", tour: !store.tourDone }); mark("shown"); };
  win.setOpacity(0); win.showInactive();
  if (drawn) return go();
  const t = setTimeout(() => { onDrawn = null; go(); }, 2500);
  onDrawn = () => { clearTimeout(t); go(); };
}
function revealMascot() { mascotWanted = true; if (mascotReady) showMascot(); }
function applyOnTop() { if (!win) return; if (settings().onTop) win.setAlwaysOnTop(true, "screen-saver"); else win.setAlwaysOnTop(false); }
// Hidden from screen sharing and recordings (Windows 10 2004+): she stays on your screen, not on the one you share.
function applyProtection() { const on = !!settings().hideInShares; for (const w of [win, fx, gate]) if (w && !w.isDestroyed()) { try { w.setContentProtection(on); } catch (_) {} } }

/* ---------- The Vulqen app (control center) ---------- */
function openHub(view, opts = {}) {
  if (view) hubView = view;
  if (hub && !hub.isDestroyed() && opts.welcome && !hub.isVisible()) { quittingHub(); }
  if (hub && !hub.isDestroyed()) {
    if (view || !hub.isVisible()) hub.webContents.send("view", view || hubView);
    if (!opts.hidden) hubWanted = true;
    if (!opts.hidden && !hubReady) return;
    if (!opts.hidden) { if (hub.isMinimized()) hub.restore(); hub.show(); hub.focus(); }
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  hubReady = false; hubWanted = !opts.hidden; hubWelcome = !!opts.welcome;
  hub = new BrowserWindow({
    width: Math.min(1180, wa.width - 40), height: Math.min(780, wa.height - 40), minWidth: 900, minHeight: 620, center: true,
    frame: false, show: false, backgroundColor: HUB_BG(), title: "Vulqen", icon: ICON(),
    webPreferences: { preload: PRELOAD(), contextIsolation: true, nodeIntegration: false }
  });
  track(hub, "hub");
  hub.setMenu(null);
  hub.loadFile(path.join(__dirname, "renderer", "hub.html"));
  hub.once("ready-to-show", () => { hubReady = true; if (hubWanted) { hub.show(); hub.focus(); } applyOverlay(); });
  // 0.8.1: closing hides it (instant reopen); it is really closed only when Vulqen quits
  hub.once("ready-to-show", () => { if (!hubWanted) try { hub.webContents.send("vis", false); } catch (_) {} });
  hub.on("close", (e) => { if (quitting || SELFTEST) return; e.preventDefault(); if (hub.isFullScreen()) hub.setFullScreen(false); hub.hide(); });
  for (const [ev, on] of [["show", true], ["hide", false], ["minimize", false], ["restore", true]]) hub.on(ev, () => { try { hub.webContents.send("vis", on); } catch (_) {} });
  hub.on("maximize", () => hub.webContents.send("maximized", true));
  hub.on("unmaximize", () => hub.webContents.send("maximized", false));
  { const h = hub; hub.on("closed", () => { if (hub === h) { hub = null; hubReady = false; } }); }
  hub.on("focus", () => scheduleSync(300));
}
let quitting = false;
app.on("before-quit", () => { quitting = true; });
function quittingHub() { const h = hub; hub = null; hubReady = false; try { h.removeAllListeners("close"); h.destroy(); } catch (_) {} }
// the hub is built hidden a little after start, so the first open is instant too
function prepareHub() { if (SELFTEST || hub || !store.onboarded) return; openHub(undefined, { hidden: true }); }
function revealHub() { if (!hub) return; hubWanted = true; if (hubReady) { hub.show(); hub.focus(); } }

/* ---------- First launch: loading screen, then the app ---------- */
function showSplash() {
  return new Promise((resolve) => {
    splash = new BrowserWindow({
      width: 460, height: 480, center: true, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false,
      resizable: false, maximizable: false, alwaysOnTop: true, show: false, title: "Vulqen", icon: ICON(),
      webPreferences: { preload: PRELOAD(), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    });
    track(splash, "splash");
    splash.setMenu(null);
    splash.loadFile(path.join(__dirname, "renderer", "splash.html"));
    splash.once("ready-to-show", () => splash.show());
    let done = false;
    const finish = () => {
      if (done) return; done = true; resolve();
      setTimeout(() => { if (splash && !splash.isDestroyed()) splash.close(); splash = null; }, 250);
    };
    ipcMain.once("splash:done", finish);
    setTimeout(finish, 9000);
  });
}

/* ---------- Full-screen overlay for thrown objects ---------- */
function ensureFx() {
  const disp = screen.getDisplayNearestPoint(center());
  if (!fx || fx.isDestroyed()) {
    fx = new BrowserWindow({
      ...disp.bounds, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false,
      resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, type: "toolbar",
      webPreferences: { preload: PRELOAD(), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    });
    track(fx, "fx");
    fx.setIgnoreMouseEvents(true);
    fx.setAlwaysOnTop(true, "screen-saver");
    applyProtection();
    fx.setMenu(null);
    fx.loadFile(path.join(__dirname, "renderer", "fx.html"));
  } else fx.setBounds(disp.bounds);
  return disp;
}
function throwObjects(n) {
  const disp = ensureFx();
  const c = center();
  const send = () => {
    fx.webContents.send("throw", { n, x: c.x - disp.bounds.x, y: c.y - disp.bounds.y, w: disp.bounds.width, h: disp.bounds.height, floor: disp.workArea.y + disp.workArea.height - disp.bounds.y });
    if (!fx.isVisible()) fx.showInactive();
    if (win) win.moveTop();
  };
  if (fx.webContents.isLoading()) fx.webContents.once("did-finish-load", send); else send();
}

/* ---------- Cursor: clickable zones + Vulqen follows the mouse with her eyes ---------- */
let rects = [], ignoring = true, testCursor = null;
const cursor = () => testCursor || screen.getCursorScreenPoint();
function setIgnore(v) { if (v !== ignoring && win) { ignoring = v; win.setIgnoreMouseEvents(v, { forward: true }); } }
function startCursor() {
  let lx = -1, ly = -1;
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || sleeping) return;
    const p = cursor();
    if (phys && phys.mode === "drag") setIgnore(false);
    else {
      const b = win.getBounds(), x = p.x - b.x, y = p.y - b.y, o = offset(layout);
      const over = Math.hypot(x - (o.x + MS / 2), y - (o.y + MS * 0.47)) < MS * 0.345 ||
        rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      setIgnore(!over);
    }
    if (p.x === lx && p.y === ly) return;
    lx = p.x; ly = p.y;
    const c = center();
    win.webContents.send("cursor", { x: p.x, y: p.y, mx: c.x, my: c.y });
  }, 50);
}

/* ---------- Drag physics: Vulqen trails the cursor on a spring, can be thrown, bounces off the screen edges ---------- */
let phys = null;
function startDrag() {
  if (!win || sleeping) return;
  const c = cursor();
  if (!phys) phys = { vel: { x: 0, y: 0 } };
  phys.mode = "drag"; phys.pos = { x: M.x, y: M.y }; phys.grab = { x: c.x - M.x, y: c.y - M.y };
  phys.samples = [{ t: Date.now(), x: c.x, y: c.y }];
  setIgnore(false);
  if (!physTimer) { phys.last = Date.now(); physTimer = setInterval(physStep, 15); }
}
function endDrag() {
  if (!phys || phys.mode !== "drag") return;
  const now = Date.now(), s = phys.samples.filter((p) => now - p.t <= 90);
  let vx = 0, vy = 0;
  if (s.length >= 2) { const a = s[0], b = s[s.length - 1], dt = Math.max(16, b.t - a.t) / 1000; vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt; }
  const sp = Math.hypot(vx, vy), cap = 2800;
  if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
  phys.vel = sp > 60 ? { x: vx, y: vy } : { x: phys.vel.x * 0.3, y: phys.vel.y * 0.3 };
  phys.mode = "fling";
}
function walls(p) { return shiftFor(p, layout, bodyRect(p)); }
function physStep() {
  if (!win || win.isDestroyed() || !phys) return;
  const now = Date.now(), dt = Math.min(0.034, (now - phys.last) / 1000); phys.last = now;
  if (dt <= 0) return;
  const p = phys.pos, v = phys.vel;
  let impact = 0, landed = false;
  if (phys.mode === "drag") {
    const c = cursor();
    phys.samples.push({ t: now, x: c.x, y: c.y }); if (phys.samples.length > 12) phys.samples.shift();
    const tx = c.x - phys.grab.x, ty = c.y - phys.grab.y, k = 420, d = 2 * Math.sqrt(k) * 0.6;   // a little lag and overshoot
    v.x += ((tx - p.x) * k - v.x * d) * dt; v.y += ((ty - p.y) * k - v.y * d) * dt;
    p.x += v.x * dt; p.y += v.y * dt;
    const w = walls(p);
    if (w.dx) { p.x += w.dx; v.x = 0; }
    if (w.dy) { p.y += w.dy; v.y = 0; }
  } else {
    const f = Math.exp(-dt * 3.4); v.x *= f; v.y *= f;
    p.x += v.x * dt; p.y += v.y * dt;
    const w = walls(p);
    if (w.dx) { p.x += w.dx; if (Math.abs(v.x) > 140) impact = Math.max(impact, Math.abs(v.x)); v.x = -v.x * 0.45; }
    if (w.dy) { p.y += w.dy; if (Math.abs(v.y) > 140) impact = Math.max(impact, Math.abs(v.y)); v.y = -v.y * 0.45; }
    if (Math.hypot(v.x, v.y) < 22) landed = true;
  }
  // a very fast throw must never give Windows a position it can't take: back to the last good one, stopped
  if (![p.x, p.y, v.x, v.y].every(Number.isFinite)) {
    updLog("drag: bad numbers " + JSON.stringify({ p, v, M, mode: phys.mode }));
    const ok = Number.isFinite(M.x) && Number.isFinite(M.y) ? M : defaultM();
    p.x = ok.x; p.y = ok.y; v.x = v.y = 0; landed = phys.mode !== "drag";
  }
  const lim = 20000; v.x = clamp(v.x, -lim, lim); v.y = clamp(v.y, -lim, lim);
  const vs = screen.getAllDisplays().map((d) => d.bounds), bx0 = Math.min(...vs.map((b) => b.x)) - 2000, by0 = Math.min(...vs.map((b) => b.y)) - 2000;
  const bx1 = Math.max(...vs.map((b) => b.x + b.width)) + 2000, by1 = Math.max(...vs.map((b) => b.y + b.height)) + 2000;
  p.x = clamp(p.x, bx0, bx1); p.y = clamp(p.y, by0, by1);
  M = { x: p.x, y: p.y };
  const o = offset(layout);
  try { win.setPosition(px(M.x - o.x), px(M.y - o.y)); } catch (e) { updLog("drag position " + e.message); }
  win.webContents.send("motion", { vx: landed ? 0 : v.x, vy: landed ? 0 : v.y, held: phys.mode === "drag", impact, landed });
  if (landed) {
    clearInterval(physTimer); physTimer = null; phys = null;
    refit(); place(); store.M = M; saveStore();
  }
}

/* ---------- Foreground window: distraction check + stepping aside for full-screen apps (stays on this PC) ---------- */
// Read in-process every second (native.js, ~0.02 ms a call): no helper process, nothing leaves the PC.
let NATIVE = null;
let fgTimer = null, lastFg = "", lastFgObj = null, fullCount = 0, stepAway = false, paused = false;
function startWatcher() {
  try { NATIVE = require("./native.js").native; } catch (_) { NATIVE = null; }
  if (!NATIVE) { startPsWatcher(); return; }
  fgTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    let f = null; try { f = NATIVE.foreground(); } catch (_) {}
    if (!f) return;
    if (f.pid !== process.pid) lastFgObj = f;
    const key = f.proc + "|" + f.title;
    if (key !== lastFg) { lastFg = key; win.webContents.send("foreground", { proc: f.proc, title: f.title }); }
    fullCount = fillsScreen(f) ? Math.min(3, fullCount + 1) : 0;
    setStepAway(fullCount >= 2);
  }, 1000);
}
// A game or a video in full screen: Vulqen hides and stops drawing, so the full-screen app keeps all its speed.
// Not when it is one of the distracting sites during a focus: then she stays, that is her job.
function fillsScreen(f) {
  if (!f.rect || f.caption || f.pid === process.pid || /^vulqen$/i.test(f.proc) || /^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd)$/.test(f.klass)) return false;
  let r = { x: f.rect.x, y: f.rect.y, width: Math.max(1, f.rect.w), height: Math.max(1, f.rect.h) };
  try { r = screen.screenToDipRect(null, r); } catch (_) {}
  const b = screen.getDisplayMatching(r).bounds;
  const covers = r.x <= b.x + 2 && r.y <= b.y + 2 && r.x + r.width >= b.x + b.width - 2 && r.y + r.height >= b.y + b.height - 2;
  if (!covers) return false;
  const s = settings(), t = (f.title || "").toLowerCase();
  if (s.watch && focusState.mode === "focus" && (s.sites || []).some((k) => k && t.includes(k))) return false;
  return true;
}
function setStepAway(on) {
  if (on === stepAway || !win || win.isDestroyed()) return;
  stepAway = on;
  if (on) win.hide(); else { win.showInactive(); applyOnTop(); }
  updatePause();
}
// The drawing stops while she is hidden or the session is locked / asleep.
let locked = false;
function updatePause() {
  const p = stepAway || locked;
  if (p === paused || !win || win.isDestroyed()) return;
  paused = p; win.webContents.send("pause", p);
}
const PS = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class VulqenW {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
}
"@
$last = ""
while ($true) {
  $h = [VulqenW]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [void][VulqenW]::GetWindowText($h, $sb, 512)
  $p = 0; [void][VulqenW]::GetWindowThreadProcessId($h, [ref]$p)
  $name = ""; try { $name = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch {}
  $line = $name + "|" + $sb.ToString()
  if ($line -ne $last) { [Console]::Out.WriteLine($line); [Console]::Out.Flush(); $last = $line }
  Start-Sleep -Milliseconds 1000
}`;
function startPsWatcher() {   // fallback only, if the in-process calls are unavailable
  try {
    const enc = Buffer.from(PS, "utf16le").toString("base64");
    watcher = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", enc], { windowsHide: true });
    let buf = "";
    watcher.stdout.setEncoding("utf8");
    watcher.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1);
        const k = line.indexOf("|");
        if (k < 0 || !win) continue;
        win.webContents.send("foreground", { proc: line.slice(0, k), title: line.slice(k + 1) });
      }
    });
    watcher.on("exit", () => { watcher = null; });
  } catch (e) { console.error("watcher", e); }
}

/* ---------- Sleep ---------- */
function sleep() {
  if (!win || sleeping) return;
  if (phys) { clearInterval(physTimer); physTimer = null; phys = null; }
  sleeping = true;
  const d = areaFor(M);
  win.setIgnoreMouseEvents(false); ignoring = false;
  win.setBounds({ x: d.x + d.width - DOT - 6, y: d.y + d.height - DOT - 6, width: DOT, height: DOT });
  win.webContents.send("mode", { sleep: true });
  broadcastAwake();
}
function wake() {
  if (!win || !sleeping) return;
  sleeping = false;
  place();
  win.setIgnoreMouseEvents(true, { forward: true }); ignoring = true;
  win.webContents.send("mode", { sleep: false });
  broadcastAwake();
}
function broadcastAwake() { updateTray(); if (hub && !hub.isDestroyed()) hub.webContents.send("awake", !sleeping); }

/* ---------- Menus ---------- */
function exePath() { return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath; }
const LOGIN_ARGS = ["--login"];
function autostart() { try { return app.getLoginItemSettings({ path: exePath(), args: LOGIN_ARGS }).openAtLogin || app.getLoginItemSettings({ path: exePath() }).openAtLogin; } catch { return false; } }
// The update from Veyra installs Vulqen in its own folder (Programs\vulqen): the old copy, its shortcuts and its
// "Start with Windows" entry are removed here, so there is never a second, outdated companion on the desktop.
// One copy only. Windows records where Vulqen is installed (HKCU\Software\<app GUID>\InstallLocation, the GUID comes
// from the appId). The copy started from there removes any other installed copy (Programs\veyra or Programs\vulqen),
// stops it if it still runs, and points the desktop / Start menu shortcuts and "Start with Windows" at itself.
const APP_GUID = "65ebbd07-de7e-51aa-95c3-9850999f025d";
function removeOldInstall() {
  if (SELFTEST || IT_MANAGED || process.env.VULQEN_USERDATA || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;
  const local = process.env.LOCALAPPDATA; if (!local) return;
  const me = path.dirname(process.execPath), low = (x) => path.resolve(x).toLowerCase();
  const others = ["veyra", "vulqen"].map((n) => path.join(local, "Programs", n))
    .filter((d) => low(d) !== low(me) && (fs.existsSync(path.join(d, "Vulqen.exe")) || fs.existsSync(path.join(d, "Veyra.exe"))));
  if (!others.length) return;
  require("child_process").execFile("reg", ["query", "HKCU\\Software\\" + APP_GUID, "/v", "InstallLocation"], { encoding: "utf8", windowsHide: true }, (err, out) => {
    const m = !err && String(out).match(/InstallLocation\s+REG_\w+\s+(.+)/);
    if (!m || low(m[1].trim()) !== low(me)) return;          // only the registered copy tidies up
    const ps = others.map((d) => "Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '" + d.replace(/'/g, "''") + "\\*' } | Stop-Process -Force").join("; ");
    require("child_process").execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true }, () => setTimeout(() => {
      for (const d of others) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
      const dirs = [app.getPath("desktop"), path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs")];
      for (const dir of dirs) for (const name of ["Vulqen.lnk", "Veyra.lnk"]) {
        const l = path.join(dir, name);
        try {
          if (!fs.existsSync(l)) continue;
          const tgt = String(shell.readShortcutLink(l).target || "");
          if (!others.some((d) => low(tgt).startsWith(low(d) + path.sep))) continue;
          if (name === "Veyra.lnk") fs.unlinkSync(l); else shell.writeShortcutLink(l, "update", { target: process.execPath, cwd: me, icon: process.execPath, iconIndex: 0 });
        } catch (_) {}
      }
      migrateAutostart();
    }, 900));
  });
}
// After the rename the old exe (Veyra.exe, Veyra-beta.exe) is gone: point "Start with Windows" at Vulqen.
function migrateAutostart() {
  if (SELFTEST || process.env.VULQEN_USERDATA || !app.isPackaged) return;
  const RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  try {
    // Electron only lists entries that point at this exe, so the Run key is read directly.
    const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $k=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; " +
      "'app.veyra.beta','electron.app.Veyra' | ForEach-Object { if ($k.$_) { $_ + '|' + $k.$_ } }";
    require("child_process").execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { encoding: "utf8", windowsHide: true }, (err, out) => {
    if (err) return;
    let repoint = false;
    for (const line of out.split(/\r?\n/)) {
      const k = line.indexOf("|"); if (k < 0) continue;
      const name = line.slice(0, k), m = line.slice(k + 1).match(/^"?([^"]+?\.exe)"?/i);
      if (m && fs.existsSync(m[1])) {                          // our own entry from before 0.6.6: add --login
        if (name === "app.veyra.beta" && m[1].toLowerCase() === exePath().toLowerCase() && !/--login/.test(line)) app.setLoginItemSettings({ openAtLogin: true, path: exePath(), args: LOGIN_ARGS });
        continue;
      }
      if (!m) continue;
      require("child_process").execFileSync("reg", ["delete", RUN, "/v", name, "/f"], { windowsHide: true });
      if (name === "app.veyra.beta") repoint = true;
    }
    if (repoint) app.setLoginItemSettings({ openAtLogin: true, path: exePath(), args: LOGIN_ARGS });
    });
  } catch (e) { console.error("autostart", e); }
}
function setAutostart(on) {
  if (SELFTEST) return;
  try { app.setLoginItemSettings({ openAtLogin: !!on, path: exePath(), args: LOGIN_ARGS }); } catch (e) { console.error(e); }
  updateTray();
  if (hub && !hub.isDestroyed()) hub.webContents.send("autostart", autostart());
}
const cmd = (c) => { if (win) win.webContents.send("command", c); };
function resetPosition() { M = defaultM(); layout = computeLayout(); clampM(); store.M = M; saveStore(); if (sleeping) wake(); else { place(); sendLayout(); } }
function menuTemplate() {
  const fm = store.focusMin || 25, running = focusState.mode === "focus";
  return [
    { label: "Open Vulqen", click: () => openHub() },
    ...(unreadN() ? [{ label: unreadN() === 1 ? "1 new answer from your agents" : unreadN() + " new answers from your agents", click: () => openHub("agents") }] : []),
    ...(updateState.status === "ready" ? [{ label: "Restart to update to " + updateState.version, click: installUpdate }] : []),
    { label: running ? "Stop the focus" : "Start a " + fm + "-min focus", click: () => { if (running) cmd({ type: "stopfocus" }); else { if (sleeping) wake(); cmd({ type: "focus", min: fm }); } } },
    { label: sleeping ? "Wake Vulqen" : "Put Vulqen to sleep", click: () => (sleeping ? wake() : sleep()) },
    { label: "Move her back to the corner", click: resetPosition },
    { type: "separator" },
    { label: "Start with Windows", type: "checkbox", checked: autostart(), click: (it) => setAutostart(it.checked) },
    { label: "Quit Vulqen", click: () => app.quit() }
  ];
}
const unreadN = () => (agentSrv ? agentSrv.unread() : 0);
function updateTray() { if (!tray) return; tray.setContextMenu(Menu.buildFromTemplate(menuTemplate())); tray.setToolTip(badgeDesc()); updateBadge(); }

/* ---------- A badge on the tray icon and on the app's taskbar button while agents need the user ----------
   Orange with the number of agents waiting for the user, red with the number that failed. Drawn by the mascot window
   (it has a canvas), kept per number. Same words as everywhere: Needs you, Failed, Working, Done. */
const TRAY_PNG = () => path.join(__dirname, "build", "tray.png");
let badgeKey = "", badgeImgs = {};
function agentCounts() { const l = agentSrv ? agentSrv.list() : []; const n = (s) => l.filter((a) => a.state === s).length; return { wait: n("wait"), err: n("err"), run: n("run") }; }
function badgeDesc() {
  const c = agentCounts(), u = unreadN();
  const parts = [c.wait ? c.wait + " need" + (c.wait > 1 ? "" : "s") + " you" : "", c.err ? c.err + " failed" : "", c.run ? c.run + " working" : "", u ? u + " new answer" + (u > 1 ? "s" : "") : ""].filter(Boolean);
  return parts.length ? "Vulqen · " + parts.join(" · ") : "Vulqen";
}
function updateBadge() {
  const c = agentCounts(), n = c.wait || c.err, kind = c.wait ? "wait" : "err", key = n ? kind + ":" + Math.min(n, 10) : "";
  if (key === badgeKey) return;
  if (key && !badgeImgs[key]) {                                   // not drawn yet: asked again at each change until it comes
    if (win && !win.isDestroyed() && !win.webContents.isLoading()) win.webContents.send("badge:draw", { key, n: Math.min(n, 10), kind, base: nativeImage.createFromPath(TRAY_PNG()).toDataURL() });
    return;
  }
  badgeKey = key; applyBadge();
}
const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
ipcMain.on("badge:img", (_e, d) => {
  if (!d || typeof d.key !== "string" || d.key.length > 12 || !PNG_URL.test(d.tray || "") || !Array.isArray(d.over) || !d.over.every((u) => PNG_URL.test(u))) return;
  badgeImgs[d.key] = d; updateBadge();
});
function overlayImg(d) { const im = nativeImage.createEmpty(); d.over.forEach((u, i) => im.addRepresentation({ scaleFactor: i + 1, dataURL: u })); return im; }
function applyBadge() {
  const d = badgeKey ? badgeImgs[badgeKey] : null;
  try { if (tray) tray.setImage(d ? nativeImage.createFromDataURL(d.tray) : nativeImage.createFromPath(TRAY_PNG())); } catch (e) { updLog("badge " + e.message); }
  applyOverlay();
}
function applyOverlay() {
  const d = badgeKey ? badgeImgs[badgeKey] : null;
  try { if (hub && !hub.isDestroyed()) hub.setOverlayIcon(d ? overlayImg(d) : null, d ? badgeDesc() : ""); } catch (_) {}
}

/* ---------- IPC: mascot window ---------- */
ipcMain.handle("store:load", () => ({ tasks: store.tasks || null, layout, focusMin: store.focusMin || 25, settings: settings(), geom: { ms: MS, ...dims() }, music: musicView(), convs: agentSrv ? agentSrv.convList() : [] }));
function cleanTask(t) {
  const o = { id: t && t.id != null ? t.id : Date.now() + Math.random(), text: String((t && t.text) || "").slice(0, 200), done: !!(t && t.done) };
  if (t && /^\d{4}-\d{2}-\d{2}$/.test(t.day || "")) o.day = t.day;
  if (t && typeof t.ext === "string" && /^[a-z]+:.{1,180}$/.test(t.ext)) { o.ext = t.ext; o.src = String(t.src || "").slice(0, 40); if (/^https:\/\//.test(t.url || "")) o.url = String(t.url).slice(0, 400); }
  return o;
}
function setTasks(tasks, from) {
  if (!Array.isArray(tasks)) return;
  tasks = tasks.slice(0, 300).map(cleanTask);
  const before = new Set((store.tasks || []).filter((t) => t.done).map((t) => t.id));
  const newlyDone = tasks.filter((t) => t.done && !before.has(t.id)), newly = from === "integrations" ? 0 : newlyDone.length;
  const prev = store.tasks || [];
  store.tasks = tasks;
  VSync.touchTasks(store, prev);
  if (newly) { today().tasksDone += newly; pushStats(); }
  saveStore(); scheduleSync();
  if (from !== "integrations") for (const t of newlyDone) if (t.ext) completeRemote(t);   // checked here: closed in the app it came from
  if (from !== "mascot" && win) { win.webContents.send("tasks", tasks); if (newly) cmd({ type: "celebrate" }); }
  if (from !== "hub" && hub && !hub.isDestroyed()) hub.webContents.send("tasks", tasks);
}
ipcMain.on("store:tasks", (_e, tasks) => setTasks(tasks, "mascot"));
ipcMain.on("store:set", (_e, d) => {
  if (d && d.k === "focusMin" && Number.isFinite(d.v)) {
    store.focusMin = clamp(Math.round(d.v / 5) * 5, 5, 120); VSync.ensure(store).fmT = Date.now();
    saveStore(); broadcast("focusMin", store.focusMin); updateTray(); scheduleSync();
  }
});
ipcMain.on("panel", (_e, p) => {
  if (!p || !win || sleeping) return;
  const wasOpen = ui.open;
  const rc = p.rect && ["x", "y", "w", "h"].every((k) => Number.isFinite(p.rect[k])) ? p.rect : null;
  ui = { open: !!p.open, rect: rc, l: { ...layout } };
  if (ui.open && !phys) {
    const before = { ...M };
    if (wasOpen) clampM(); else refit();
    if (!wasOpen || before.x !== M.x || before.y !== M.y) { place(); store.M = M; saveStore(); }
  }
});
ipcMain.on("fx:clear", () => { if (fx && !fx.isDestroyed()) fx.webContents.send("clear"); });
ipcMain.on("rects", (_e, r) => { rects = Array.isArray(r) ? r : []; });
ipcMain.on("drag:start", startDrag);
ipcMain.on("drag:end", endDrag);
ipcMain.on("menu", () => { if (win) Menu.buildFromTemplate(menuTemplate()).popup({ window: win }); });
ipcMain.on("sleep", sleep);
ipcMain.on("wake", wake);
ipcMain.on("throw", (_e, n) => throwObjects(clamp(n | 0, 1, 6)));
ipcMain.on("fx:idle", () => { if (fx && !fx.isDestroyed()) fx.hide(); });
ipcMain.on("focus:state", (_e, f) => {
  if (!f) return;
  const prev = focusState;
  focusState = { mode: f.mode, end: f.end, dur: f.dur, chain: Array.isArray(f.chain) ? f.chain.slice(0, 3).map((x) => Number(x) || 0) : null };
  if (prev.mode !== f.mode) onFocusMode(prev.mode, f.mode);
  if (f.mode === "pause" && prev.mode !== "pause") pauseFrom = Date.now();
  if (prev.mode === "pause" && f.mode !== "pause" && pauseFrom) { const m = (Date.now() - pauseFrom) / 60000; if (m >= 0.5) { (store.breakLog = store.breakLog || []).push([pauseFrom, Math.round(m * 10) / 10]); Review.trim(store); saveStore(); } pauseFrom = 0; }
  const changed = prev.mode !== f.mode || Math.abs((prev.end || 0) - (f.end || 0)) > 1500;
  const echo = lastAppliedFocus && lastAppliedFocus.mode === f.mode && (f.mode === "repos" || Math.abs(lastAppliedFocus.end - f.end) < 1500);
  lastAppliedFocus = null;
  if (changed && !echo) {
    if (f.mode === "focus") remoteStarted = false;
    VSync.ensure(store).focus = { mode: f.mode, end: f.end, dur: f.dur, t: Date.now(), by: store.sync.device };
    saveStore(); scheduleSync(800);
  }
  if (hub && !hub.isDestroyed()) hub.webContents.send("focus", focusState);
  updateTray();
});
ipcMain.on("stat", (_e, s) => {
  if (!s) return;
  const m = clamp(Number(s.focusMin) || 0, 0, 240);
  if ((m < 0.5 && !s.completed) || remoteStarted) return;
  const d = today(); d.focusMin = Math.round((d.focusMin + m) * 10) / 10; if (s.completed) d.sessions++;
  const start = Number(s.start) > 0 && Number(s.start) < Date.now() ? Number(s.start) : Date.now() - m * 60000;
  (store.focusLog = store.focusLog || []).push([start, Math.round(m * 10) / 10]); Review.trim(store);
  teamAdd({ focusMin: m, sessions: s.completed ? 1 : 0, h: hourSplit(start, m) });
  saveStore(); pushStats(); scheduleSync();
});
ipcMain.on("distract", (_e, k) => logDistract(String(k || "").slice(0, 40), "seen"));
ipcMain.on("mark", (_e, n) => { mark(String(n)); if (n === "first-frame") { drawn = true; if (onDrawn) { const f = onDrawn; onDrawn = null; setTimeout(f, 30); } } });
ipcMain.on("tour:done", (_e, setup) => { store.tourDone = true; store.onboarded = true; saveStore(); if (setup) openHub("home", { welcome: true }); });
ipcMain.on("hub:open", (_e, view) => openHub(typeof view === "string" ? view : undefined));

/* ---------- IPC: the app ---------- */
ipcMain.handle("hub:load", () => ({
  settings: settings(), focusMin: store.focusMin || 25, tasks: store.tasks || [], stats: statsView(), focus: focusState,
  awake: !sleeping, autostart: autostart(), version: VERSION, welcome: hubWelcome, view: hubView, sync: syncInfo(), update: updateState,
  mode: store.mode || null, team: teamInfo(), join: pendingJoin, agents: agentsStatus(), keys: { keys: settings().keys, errors: keyErrors },
  convs: agentSrv ? agentSrv.convList() : [], convOpen: takeConvOpen(),
  quietCatalog: Quiet.CATALOG.map((c) => ({ id: c.id, name: c.name })), music: Media.UI, musicState: musicView(),
  integrations: integrationsView(), mail: mailSrv ? mailSrv.view() : null, review: reviewView(), itManaged: IT_MANAGED, day: dayView(), slot: slotView()
}));
ipcMain.on("settings:set", (_e, patch) => {
  if (!patch || typeof patch !== "object") return;
  const before = settings(), next = userSettings();
  for (const k of Object.keys(patch)) if (k in DEFAULTS) next[k] = sanitize(k, patch[k]);
  store.settings = next; saveStore();
  const cur = settings();
  if (cur.size !== MS) setSize(cur.size);
  if (cur.onTop !== before.onTop) applyOnTop();
  if (cur.hideInShares !== before.hideInShares) applyProtection();
  if (JSON.stringify(cur.keys) !== JSON.stringify(before.keys)) registerKeys();
  if (cur.theme !== before.theme && hub && !hub.isDestroyed()) hub.setBackgroundColor(HUB_BG());
  if (focusState.mode === "focus" && JSON.stringify([cur.quiet, cur.quietApps, cur.quietCustom]) !== JSON.stringify([before.quiet, before.quietApps, before.quietCustom])) { stopQuiet(); startQuiet(); }
  broadcast("settings", cur);
});
ipcMain.on("tasks:set", (_e, tasks) => setTasks(tasks, "hub"));
ipcMain.on("focus:start", (_e, d) => { if (!win) return; if (sleeping) wake(); cmd({ type: "focus", min: clamp((d && d.min) | 0, 5, 120), task: d && typeof d.task === "string" ? d.task.slice(0, 120) : "" }); });
ipcMain.on("focus:stop", () => cmd({ type: "stopfocus" }));
ipcMain.on("autostart:set", (_e, on) => setAutostart(on));
ipcMain.on("welcome:done", () => { store.onboarded = true; hubWelcome = false; saveStore(); });
ipcMain.on("win:ctl", (e, a) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (a === "min") w.minimize();
  else if (a === "max") (w.isMaximized() ? w.unmaximize() : w.maximize());
  else if (a === "close") w.close();
});
ipcMain.on("app:quit", () => app.quit());
ipcMain.on("clip:write", (_e, t) => { if (typeof t === "string" && t.length < 2000) clipboard.writeText(t); });
const OPEN_OK = /^https:\/\/([a-z0-9-]+\.)*(vulqen\.web\.app|veyra-companion\.web\.app|getvulqen\.web\.app|github\.com|todoist\.com|linear\.app|notion\.so|notion\.com|atlassian\.net|atlassian\.com|spotify\.com|deezer\.com|youtube\.com|apple\.com|soundcloud\.com|tidal\.com|amazon\.[a-z.]+|chromewebstore\.google\.com|microsoftedge\.microsoft\.com|chatgpt\.com|chat\.openai\.com|claude\.ai|chat\.deepseek\.com|grok\.com|x\.com)(\/|$)/i;
const CHAT_KINDS = new Set(["chatgpt", "claudeai", "deepseek", "grok"]);
const CHAT_HOME = { chatgpt: "https://chatgpt.com/", claudeai: "https://claude.ai/", deepseek: "https://chat.deepseek.com/", grok: "https://grok.com/" };
ipcMain.on("open:url", (_e, u) => { if (typeof u === "string" && u.length < 600 && OPEN_OK.test(u)) shell.openExternal(u); });
ipcMain.on("focus:me", () => { if (win && !win.isDestroyed() && !sleeping) win.focus(); });
ipcMain.handle("sync:enable", async () => { VSync.ensure(store); if (!store.sync.id) store.sync.id = VSync.randomId(32); saveStore(); await runSync(); return syncInfo(); });
ipcMain.on("sync:disable", () => { VSync.ensure(store); store.sync.id = null; store.sync.others = {}; saveStore(); pushStats(); sendSyncInfo(); });

/* ======== 0.7: AI agents, real blocking, quiet apps, focus music, shortcuts, teams, weekly review, connected apps ======== */
const NAMES = { youtube: "YouTube", netflix: "Netflix", twitch: "Twitch", tiktok: "TikTok", instagram: "Instagram", reddit: "Reddit", facebook: "Facebook", "prime video": "Prime Video", "disney+": "Disney+", "9gag": "9GAG", x: "X", twitter: "X", snapchat: "Snapchat", whatsapp: "WhatsApp", discord: "Discord", linkedin: "LinkedIn", pinterest: "Pinterest", steam: "Steam", telegram: "Telegram" };
const siteName = (k) => NAMES[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1) : "this");
const SITE_DOMAINS = { youtube: ["youtube.com", "youtu.be"], netflix: ["netflix.com"], twitch: ["twitch.tv"], tiktok: ["tiktok.com"], instagram: ["instagram.com"], reddit: ["reddit.com"], facebook: ["facebook.com"], "prime video": ["primevideo.com"], "disney+": ["disneyplus.com"], "9gag": ["9gag.com"], x: ["x.com", "twitter.com"], twitter: ["twitter.com", "x.com"], snapchat: ["snapchat.com"], whatsapp: ["web.whatsapp.com"], discord: ["discord.com"], linkedin: ["linkedin.com"], pinterest: ["pinterest.com"], telegram: ["web.telegram.org"] };
const BROWSER_PROC = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc|iexplore)$/i;

/* ---------- AI agents (local server, see agents.js) ---------- */
let agentSrv = null;
function extDir() { return app.isPackaged ? path.join(process.resourcesPath, "extension") : path.join(__dirname, "extension"); }
function agentsStatus() {
  if (!agentSrv) return { list: [], claude: { state: "off" }, codex: { state: "off" }, cli: { state: "off" }, ext: null, chat: 0, port: 0, extDir: extDir(), unread: 0 };
  const i = agentSrv.info();
  return { list: agentSrv.list(), claude: agentSrv.claudeStatus(), codex: agentSrv.codexStatus(), cli: agentSrv.cliStatus(), desk: deskStatus(), ext: i.ext, chat: i.chat, port: i.port, extDir: extDir(), unread: agentSrv.unread() };
}
function watchSrc() { return app.isPackaged ? path.join(process.resourcesPath, "hook", "vulqen-watch.exe") : path.join(__dirname, "hook", "vulqen-watch.exe"); }
let deskSrv = null;
function deskStatus() {
  if (settings().deskChats === false) return { state: "off", windows: [] };
  return { state: !deskSrv || deskSrv.running() ? "on" : "error", windows: deskSrv ? deskSrv.windows() : [] };
}
function startDesk() {
  if (deskSrv || !agentSrv || SELFTEST && !process.env.VULQEN_DESKTEST) return;
  if (!fs.existsSync(watchSrc())) { updLog("desktop chats: vulqen-watch.exe missing"); return; }
  deskSrv = createDesktop({ exe: watchSrc(), every: 1500, log: (m) => updLog("desktop chats: " + m), onChat: (it) => { try { agentSrv.chat(it); } catch (e) { updLog("desktop chat " + e.message); } } });
  if (settings().deskChats !== false) deskSrv.start();
}
function hookSrc() { return app.isPackaged ? path.join(process.resourcesPath, "hook", "vulqen-hook.exe") : path.join(__dirname, "hook", "vulqen-hook.exe"); }
// a conversation to show when the Agents view opens (from a notification, a bubble or vulqen://agents/<id>)
let convOpen = null;
function takeConvOpen() { const c = convOpen; convOpen = null; return c; }
function openConv(id) {
  if (typeof id !== "string" || !id || id.length > 140) return openHub("agents");
  convOpen = id;
  if (hub && !hub.isDestroyed() && hubReady) { convOpen = null; hubSend("conv:open", id); }
  openHub("agents");
}
// Vulqen asleep or hidden: a finished task or a question shows as a Windows notification instead of a bubble
const notes = new Map();                                 // conversation -> its Windows notifications
function agentNote(a) {
  const s = settings();
  if (!s.agentToast || a.quiet || !Notification.isSupported()) return false;
  if (!(sleeping || !win || win.isDestroyed() || !win.isVisible())) return false;
  const verb = a.state === "wait" ? "needs you" : a.state === "err" ? "failed" : CHAT_KINDS.has(a.kind) ? "replied" : "is done";
  const nb = /^\d+$/.test(a.tag || "") ? " " + a.tag : "";
  const n = new Notification({ title: a.name + nb + " " + verb + (a.project ? " · " + a.project : ""), body: a.topic || "", icon: logoFor(a.kind) });
  const k = a.conv || a.id, set = notes.get(k) || new Set();
  n.on("click", () => { set.delete(n); if (a.conv) openConversation(a.conv); else openHub("agents"); });
  n.on("close", () => set.delete(n));
  set.add(n); notes.set(k, set); n.show();
  return true;
}
// the real logo of the brand involved (notifications show it), Vulqen's own icon otherwise
const LOGOS = () => path.join(__dirname, "renderer", "brand", "logos");
function logoFor(id) { if (id === "claudeai") id = "claude"; const f = path.join(LOGOS(), String(id || "").replace(/[^a-z0-9]/g, "") + ".png"); return id && fs.existsSync(f) ? f : ICON(); }
// "Viewed": no longer new, its planet leaves the ring, its notifications leave the Action Center
function convViewed(id) {
  if (!agentSrv) return;
  dropNotes(agentSrv.convView(id));
}
function dropNotes(ids) {
  for (const k of ids) {
    for (const n of notes.get(k) || []) { try { n.close(); } catch (_) {} }
    notes.delete(k);
    const exe = agentSrv.hookExe();
    if (fs.existsSync(exe) && !SELFTEST) { try { spawn(exe, ["dismiss", k], { windowsHide: true, detached: true, stdio: "ignore" }).unref(); } catch (_) {} }
  }
}
// "Open": back to the conversation where it lives
const hasProto = (p) => new Promise((res) => require("child_process").execFile("reg", ["query", "HKCR\\" + p, "/ve"], { windowsHide: true }, (err) => res(!err)));
const claudeFiles = new Map();                          // Claude Code session id -> the desktop app's file about it
// the Claude desktop app's own record of a Claude Code session: its id (for claude://code/continue) and the title it shows
async function claudeDesktopSession(uuid) {
  const read = async (f) => { try { const j = JSON.parse(await fs.promises.readFile(f, "utf8")); return j.cliSessionId === uuid && /^local_[A-Za-z0-9-]{1,64}$/.test(j.sessionId) ? { id: j.sessionId, title: typeof j.title === "string" ? j.title : "" } : null; } catch (_) { return null; } };
  if (claudeFiles.has(uuid)) { const r = await read(claudeFiles.get(uuid)); if (r) return r; claudeFiles.delete(uuid); }
  const roots = [];
  const lad = process.env.LOCALAPPDATA || "", ad = process.env.APPDATA || "";
  try { for (const d of fs.readdirSync(path.join(lad, "Claude-Data"))) roots.push(path.join(lad, "Claude-Data", d, "claude-code-sessions")); } catch (_) {}
  roots.push(path.join(ad, "Claude", "claude-code-sessions"));
  const files = [];
  const walk = (d, depth) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory() && depth < 3) walk(f, depth + 1); else if (/^local_[\w-]+\.json$/.test(e.name)) files.push(f); } };
  for (const r of roots) walk(r, 0);
  const withTime = files.map((f) => { try { return [f, fs.statSync(f).mtimeMs]; } catch (_) { return [f, 0]; } }).sort((a, b) => b[1] - a[1]);
  for (const [f] of withTime) {
    try {
      const t = await fs.promises.readFile(f, "utf8");
      if (!t.includes(uuid)) continue;
      const r = await read(f);
      if (r) { claudeFiles.set(uuid, f); return r; }
    } catch (_) {}
  }
  return null;
}
function openTerminal(cwd, command) {
  try { if (!cwd || !fs.statSync(cwd).isDirectory()) return false; } catch (_) { return false; }
  spawn("cmd.exe", ["/c", "start", "", "/D", cwd, "cmd.exe", "/k", command], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
  return true;
}
async function openConversation(id) {
  const c = agentSrv && typeof id === "string" ? agentSrv.convGet(id) : null;
  if (!c) return false;
  convViewed(id);
  if (SELFTEST) { lastOpened = { id, src: c.src }; return true; }
  if (CHAT_KINDS.has(c.src)) {
    if (c.win && deskSrv && deskSrv.focus(c.win)) return true;                       // its desktop app window, back in front
    if (c.url && OPEN_OK.test(c.url)) { shell.openExternal(c.url); return true; }
    if (CHAT_HOME[c.src]) { shell.openExternal(CHAT_HOME[c.src]); return true; }
    return false;
  }
  if (c.src === "claude" && /^[0-9a-f-]{36}$/i.test(c.sid)) {
    const local = await claudeDesktopSession(c.sid);
    if (local) { shell.openExternal("claude://code/continue?session=" + local.id); return true; }
    if (await hasProto("claude")) { shell.openExternal("claude://resume?session=" + c.sid); return true; }
    return openTerminal(c.cwd, "claude --resume " + c.sid);
  }
  if (c.src === "codex" && /^[\w-]{6,80}$/.test(c.sid)) {
    if (await hasProto("codex")) { shell.openExternal("codex://threads/" + encodeURIComponent(c.sid)); return true; }
    return openTerminal(c.cwd, "codex resume " + c.sid);
  }
  if (c.cwd) { try { if (fs.statSync(c.cwd).isDirectory()) { shell.openPath(c.cwd); return true; } } catch (_) {} }
  return false;
}
let lastOpened = null;
function startAgents() {
  agentSrv = createAgents({
    dir: app.getPath("userData"),
    hookSrc: fs.existsSync(hookSrc()) ? hookSrc() : null,
    logoSrc: LOGOS(),
    onExpire: (ids) => dropNotes(ids),                                               // an hour unused: its notifications go too
    claudeTitle: (sid) => claudeDesktopSession(sid).then((r) => (r && r.title) || null).catch(() => null),
    log: (m) => updLog("agents: " + m),
    // a permission question waits for an answer in Vulqen, unless the user is at the agent's own window (it asks there)
    permAsk: () => settings().agentPerms !== false && !atAgentWindow(),
    permAtAgent: () => atAgentWindow(),
    onPerm: () => updateTray(),
    onChange: (list, changed) => {
      if (win && !win.isDestroyed()) win.webContents.send("agents", list);
      hubSend("agents", agentsStatus());
      if (tray) tray.setToolTip(badgeDesc());
      updateBadge();
      if (changed && ["wait", "done", "err"].includes(changed.state) && !changed.quiet) {
        if (agentNote(changed)) return;
        if (settings().agentBubbles) cmd({ type: "agent", a: changed });
      }
    },
    onConv: (list) => {
      hubSend("convs", list);
      if (win && !win.isDestroyed()) win.webContents.send("convs", list);
      updateTray();
    },
    extState,
    onMail: (b) => { if (mailSrv) mailSrv.feed("web", b); },
    onExt: (type, d) => {
      if (type === "blocked") { logDistract(d.key, "ext"); cmd({ type: "caught", key: d.key, name: siteName(d.key) }); }
      else if (type === "allow") { allowUntil[d.key] = Date.now() + d.minutes * 60000; }
      hubSend("agents", agentsStatus());
    },
    envChanged: () => { try { return (NATIVE || require("./native.js").native).envChanged(); } catch (_) { return false; } }
  });
  agentSrv.start().then((r) => {
    if (!r.ok) updLog("agents: server not started");
    setTimeout(startDesk, LOGIN ? 20000 : 2500);
    setTimeout(startMail, LOGIN ? 25000 : 3000);
    hubSend("agents", agentsStatus());
    hubSend("convs", agentSrv.convList());
    updateTray();
    const done = (r.away && r.away.done) || [];
    if (done.length && settings().agentBubbles) setTimeout(() => cmd({ type: "away", n: done.length, first: done[0] }), LOGIN ? 15000 : 3500);
  });
}
ipcMain.handle("agents:status", () => agentsStatus());
// Allow once / Deny, only from a click in Vulqen (the card on her, or the app)
ipcMain.handle("perm:decide", (_e, id, answer) => !!(agentSrv && typeof id === "string" && id.length < 40 && (answer === "allow" || answer === "deny") && agentSrv.permDecide(id, answer)));
// the window where agents ask for themselves: a terminal, an editor, the Claude or Codex app
const AGENT_WIN = /^(claude|codex|chatgpt|chatgpt classic|grok|deepseek|windowsterminal|wt|openconsole|conhost|cmd|powershell|pwsh|mintty|bash|wezterm-gui|alacritty|hyper|tabby|warp|code|code - insiders|cursor|windsurf|zed|idea64|pycharm64|webstorm64|rider64|goland64|clion64|devenv)$/i;
function atAgentWindow() { if (SELFTEST && !process.env.VULQEN_PERMFG) return false; const f = lastFgObj; return !!(f && AGENT_WIN.test(String(f.proc || "").replace(/\.exe$/i, ""))); }
ipcMain.handle("agents:connect", async (_e, w) => {
  if (!agentSrv) return agentsStatus();
  if (w === "claude") agentSrv.connectClaude(); else if (w === "codex") agentSrv.connectCodex(); else if (w === "cli") await agentSrv.installCli();
  else if (w === "desk") { store.settings = Object.assign(userSettings(), { deskChats: true }); saveStore(); if (!deskSrv) startDesk(); else deskSrv.start(); await new Promise((r) => setTimeout(r, 600)); }
  return agentsStatus();
});
ipcMain.handle("agents:disconnect", (_e, w) => {
  if (agentSrv) { if (w === "claude") agentSrv.disconnectClaude(); else if (w === "codex") agentSrv.disconnectCodex(); }
  if (w === "desk") { store.settings = Object.assign(userSettings(), { deskChats: false }); saveStore(); if (deskSrv) deskSrv.stop(); }
  return agentsStatus();
});
ipcMain.on("agents:clear", (_e, id) => { if (agentSrv && typeof id === "string") agentSrv.upsert(id, { state: "end" }); });
/* conversations */
const convId = (id) => typeof id === "string" && id.length < 140;
ipcMain.handle("conv:list", () => (agentSrv ? agentSrv.convList() : []));
ipcMain.handle("conv:open", (_e, id) => (convId(id) ? openConversation(id) : false));
ipcMain.on("conv:viewed", (_e, id) => { if (convId(id)) convViewed(id); });
ipcMain.on("conv:remove", (_e, id) => { if (agentSrv && convId(id)) agentSrv.convRemove(id); });
ipcMain.on("conv:show", (_e, id) => openConv(id));
ipcMain.on("ext:folder", () => { shell.openPath(extDir()); });
/* Installing the extension by hand: browsers never let an app open their extensions page, so each step copies what to paste */
function browserExe(id) {
  const pf = process.env.ProgramFiles || "C:\\Program Files", pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", lad = process.env.LOCALAPPDATA || "";
  const c = id === "edge" ? [path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe")]
    : [path.join(pf, "Google", "Chrome", "Application", "chrome.exe"), path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"), path.join(lad, "Google", "Chrome", "Application", "chrome.exe")];
  return c.find((f) => { try { return fs.existsSync(f); } catch (_) { return false; } }) || null;
}
ipcMain.handle("ext:browsers", () => ["chrome", "edge"].filter((b) => browserExe(b)));
ipcMain.handle("ext:setup", (_e, step, b) => {
  const id = b === "edge" ? "edge" : "chrome";
  if (step === "page") {
    if (!SELFTEST) clipboard.writeText(id + "://extensions");            // tests never touch the user's clipboard
    const exe = browserExe(id);
    if (exe && !SELFTEST) { try { spawn(exe, ["--new-window"], { detached: true, stdio: "ignore" }).unref(); } catch (_) {} }
    return { ok: true, copied: id + "://extensions", opened: !!exe };
  }
  if (step === "folder") { if (!SELFTEST) clipboard.writeText(extDir()); return { ok: true, copied: extDir() }; }
  return { ok: false };
});

/* ---------- Blocking: the browser extension during a focus, or Vulqen's own "still want to open this?" screen ---------- */
const allowUntil = {};
function siteEntry(k) {
  if (SITE_DOMAINS[k]) return { key: k, domains: SITE_DOMAINS[k], host: null };
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(k.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))) return { key: k, domains: [k.replace(/^https?:\/\//, "").replace(/\/.*$/, "")], host: null };
  const h = k.replace(/[^a-z0-9-]/g, "");
  return h.length >= 3 ? { key: k, domains: [], host: h } : null;
}
function extState() {
  const s = settings(), lid = s.music ? Media.listId(s.music.url) : null;
  return {
    v: 1, app: "Vulqen", version: VERSION,
    focus: { mode: focusState.mode, end: focusState.end, dur: focusState.dur },
    block: !!(s.block && s.watch),
    sites: (s.sites || []).map(siteEntry).filter(Boolean),
    allow: Media.MUSIC_DOMAINS,                     // music sites are never a distraction
    allowLists: lid ? [lid] : [],                   // nor the linked YouTube playlist, even on youtube.com
    allowUntil: Object.fromEntries(Object.entries(allowUntil).filter(([, t]) => t > Date.now())),
    quiet: { on: !!s.quiet && focusState.mode === "focus", domains: Quiet.domainsFor(s.quietApps) }
  };
}
let gateCtx = null;
function showGate(key) {
  if (gate && !gate.isDestroyed()) return;
  const fg = lastFgObj;
  let disp = screen.getDisplayNearestPoint(center());
  try { if (fg && fg.rect) disp = screen.getDisplayMatching(screen.screenToDipRect(null, { x: fg.rect.x, y: fg.rect.y, width: Math.max(1, fg.rect.w), height: Math.max(1, fg.rect.h) })); } catch (_) {}
  gateCtx = { key, hwnd: fg && fg.hwnd, proc: fg && fg.proc };
  gate = new BrowserWindow({
    ...disp.bounds, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, title: "Vulqen", icon: ICON(),
    webPreferences: { preload: PRELOAD(), contextIsolation: true, nodeIntegration: false }
  });
  track(gate, "gate"); gate.setMenu(null); gate.setAlwaysOnTop(true, "screen-saver"); applyProtection();
  gate.loadFile(path.join(__dirname, "renderer", "gate.html"));
  gate.once("ready-to-show", () => {
    if (!gate || gate.isDestroyed()) return;
    gate.show(); gate.focus();
    gate.webContents.send("gate", { key, name: siteName(key), start: focusState.end - focusState.dur, end: focusState.end, wait: process.env.VULQEN_GATEWAIT ? Number(process.env.VULQEN_GATEWAIT) : 10 });
  });
  gate.on("closed", () => { gate = null; });
}
function closeGate() { if (gate && !gate.isDestroyed()) gate.close(); gate = null; }
ipcMain.on("gate:ask", (_e, d) => {
  const key = String((d && d.key) || "").slice(0, 40);
  if (SELFTEST) updLog("gate:ask " + key + " mode=" + focusState.mode + " fg=" + (lastFgObj && lastFgObj.proc) + " ext=" + !!(agentSrv && agentSrv.extConnected()));
  if (!key || focusState.mode !== "focus") return;
  if ((allowUntil[key] || 0) > Date.now()) return cmd({ type: "gate", key, state: "allowed" });
  const fg = lastFgObj;
  if (fg && BROWSER_PROC.test(fg.proc || "") && agentSrv && agentSrv.extConnected()) return cmd({ type: "gate", key, state: "ext" });
  showGate(key); cmd({ type: "gate", key, state: "shown" });
});
ipcMain.on("gate:result", (_e, a) => {
  const ctx = gateCtx; gateCtx = null; closeGate();
  if (!ctx) return;
  if (a === "allow") { allowUntil[ctx.key] = Date.now() + 5 * 60000; cmd({ type: "gate", key: ctx.key, state: "allowed" }); }
  else { if (NATIVE && ctx.hwnd) NATIVE.minimize(ctx.hwnd); logDistract(ctx.key, "blocked"); cmd({ type: "gate", key: ctx.key, state: "back" }); }
});

/* ---------- Quiet apps and focus music, switched with the focus ---------- */
let quietQ = Promise.resolve();
const quietAllowed = () => !SELFTEST || !!process.env.VULQEN_QUIETTEST;
function startQuiet() {
  const s = settings(); if (!s.quiet || !quietAllowed()) return;
  quietQ = quietQ.then(async () => {
    const done = await Quiet.mute(s.quietApps, s.quietCustom);
    if (done.length) { store.quietMuted = (store.quietMuted || []).concat(done); saveStore(); }
    hubSend("quiet", { muted: (store.quietMuted || []).length });
  }).catch((e) => updLog("quiet " + e.message));
}
function stopQuiet() {
  quietQ = quietQ.then(async () => {
    if (!(store.quietMuted || []).length) return;
    store.quietMuted = await Quiet.restore(store.quietMuted); saveStore();
    hubSend("quiet", { muted: store.quietMuted.length });
  }).catch((e) => updLog("quiet " + e.message));
}
/* ---------- Music: played or paused from Vulqen's bar whenever the user wants, never started on its own ---------- */
const music = { playing: false, busy: false, opened: false };
const musicLive = () => !SELFTEST || !!process.env.VULQEN_MUSICTEST;          // tests never open or pause a real player
function musicView() {
  const m = settings().music || {}, d = m.url ? Media.detect(m.url) : null;
  return { linked: !!d, id: d ? d.id : "", name: d ? d.name : "", url: d ? d.url : "", playing: music.playing, busy: music.busy };
}
function sendMusic() { broadcast("music", musicView()); }
async function musicToggle() {
  if (music.busy) return musicView();
  const m = settings().music || {}, d = m.url ? Media.detect(m.url) : null;
  if (!d) { openHub("focus"); hubSend("music:link", 1); return musicView(); }
  music.busy = true; sendMusic();
  try {
    const re = new RegExp(d.app, "i");
    const st = musicLive() ? await Media.list() : { sessions: [] };
    const mine = st.sessions.filter((x) => re.test(x.app || ""));
    const playingNow = musicLive() ? mine.some((x) => x.status === "Playing") : music.playing;
    if (playingNow) {
      if (musicLive()) await Media.control("pause", d.app);
      music.playing = false;
    } else {
      let resumed = false;                                                       // her playlist was opened before and paused: resume it
      if (musicLive() && (music.opened || d.desktop) && mine.some((x) => x.status === "Paused")) resumed = (await Media.control("play", d.desktop || d.app)).acted;
      if (!resumed) { const t = await Media.target(d.url); if (t && musicLive()) shell.openExternal(t); }
      music.playing = true; music.opened = true;
    }
  } catch (e) { updLog("music " + e.message); }
  finally { music.busy = false; sendMusic(); }
  return musicView();
}
// paused or started from the player itself: the bar follows, now and then
setInterval(async () => {
  if (!music.opened || music.busy || !musicLive()) return;
  const m = settings().music || {}, d = m.url ? Media.detect(m.url) : null; if (!d) return;
  const re = new RegExp(d.app, "i"), st = await Media.list().catch(() => null);
  if (!st || !st.ok) return;
  const now = st.sessions.some((x) => re.test(x.app || "") && x.status === "Playing");
  if (now !== music.playing && !music.busy) { music.playing = now; sendMusic(); }
}, 30000);
// a playlist link is saved: from the field, the Paste button, or copied in the music app right after picking it here
function saveMusicLink(text) {
  const d = Media.detect(text); if (!d) return null;
  if ((settings().music || {}).url !== d.url) { music.playing = false; music.opened = false; }
  store.settings = Object.assign(userSettings(), { music: { url: d.url } }); saveStore();
  broadcast("settings", settings()); sendMusic();
  return { id: d.id, name: d.name, url: d.url };
}
let clipTimer = null;
function watchClipboard(ms) {
  clearInterval(clipTimer);
  let last = clipboard.readText();
  const until = Date.now() + ms;
  clipTimer = setInterval(() => {
    if (Date.now() > until) { clearInterval(clipTimer); return; }
    const txt = clipboard.readText(); if (txt === last) return; last = txt;
    const d = Media.detect(txt); if (!d) return;
    clearInterval(clipTimer);
    const r = saveMusicLink(d.url);
    if (r) { hubSend("music:saved", r); cmd({ type: "musiclinked", name: r.name, id: r.id }); }
  }, 700);
}
function onFocusMode(prev, mode) {
  if (prev === "focus" && mode !== "focus") setTimeout(flushHeldMail, 2500);
  if (mode === "focus") startQuiet();
  if (prev === "focus" && mode !== "focus") { stopQuiet(); closeGate(); }
  if (mode === "pause") teamAdd({ breaks: 1 });
}
ipcMain.handle("quiet:senders", () => Quiet.senders());
ipcMain.handle("music:detect", (_e, u) => { const d = Media.detect(u); return d ? { id: d.id, name: d.name, url: d.url } : null; });
ipcMain.handle("music:save", (_e, t) => saveMusicLink(typeof t === "string" ? t : ""));
ipcMain.handle("music:clip", () => { const d = Media.detect(clipboard.readText()); return d ? { id: d.id, name: d.name, url: d.url } : null; });   // only ever a music link
ipcMain.on("music:watch", () => watchClipboard(3 * 60000));
ipcMain.handle("music:toggle", () => musicToggle());
ipcMain.handle("music:state", () => musicView());

/* ---------- Keyboard shortcuts (work from any app) ---------- */
let keyErrors = {};
const KEY_ACTIONS = {
  focus: () => { if (focusState.mode === "focus") cmd({ type: "stopfocus" }); else { if (sleeping) wake(); cmd({ type: "focus", min: store.focusMin || 25 }); } },
  task: () => { if (sleeping) wake(); if (win && !win.isDestroyed()) { win.focus(); cmd({ type: "quickadd" }); } },
  brk: () => { if (focusState.mode === "pause") cmd({ type: "stopfocus" }); else { if (sleeping) wake(); cmd({ type: "break" }); } },
  sleep: () => (sleeping ? wake() : sleep())
};
function registerKeys() {
  try { globalShortcut.unregisterAll(); } catch (_) {}
  keyErrors = {};
  const k = settings().keys || {};
  for (const id of KEY_IDS) {
    const a = k[id]; if (!a) continue;
    try { if (!globalShortcut.register(a, KEY_ACTIONS[id])) keyErrors[id] = "taken"; } catch (_) { keyErrors[id] = "invalid"; }
  }
  hubSend("keys", { keys: k, errors: keyErrors });
}
ipcMain.on("keys:pause", (_e, on) => { if (on) { try { globalShortcut.unregisterAll(); } catch (_) {} } else registerKeys(); });   // while a new shortcut is being typed

/* ---------- Teams (see team.js and firestore.rules) ---------- */
let pendingJoin = null, teamBusy = false;
function teamInfo() { const t = store.team; return t && t.id ? { id: t.id, code: Team.fmtCode(t.id), name: t.name, policy: t.policy, managed: !!t.managed, dashboard: Team.DASHBOARD } : null; }
function applyAll() { broadcast("settings", settings()); applyProtection(); applyOnTop(); hubSend("team", teamInfo()); }
function joinTeam(t, managed) {
  const fresh = !store.team || store.team.id !== t.id;
  store.team = Object.assign(fresh ? { weeks: {}, pending: {} } : store.team, { id: t.id, name: t.name, policy: t.policy, managed: !!managed, at: Date.now() });
  store.mode = "team";
  if (fresh && t.policy && t.policy.focusMin) { store.focusMin = t.policy.focusMin; broadcast("focusMin", store.focusMin); }
  saveStore(); applyAll();
}
async function teamRefresh() {
  try {
    const code = await Team.policyCode();
    if (code && (!store.team || store.team.id !== code || !store.team.managed)) { const r = await Team.fetchTeam(code); if (r.ok) joinTeam(r.team, true); }
    else if (store.team && store.team.id) {
      const r = await Team.fetchTeam(store.team.id);
      if (r.ok && JSON.stringify([r.team.name, r.team.policy]) !== JSON.stringify([store.team.name, store.team.policy])) { store.team.name = r.team.name; store.team.policy = r.team.policy; saveStore(); applyAll(); }
    }
    await teamFlush();
  } catch (e) { updLog("team " + e.message); }
}
function hourSplit(start, min) {
  const h = {}; let t = start, left = min * 60000;
  while (left > 0) {
    const d = new Date(t), n = new Date(t); n.setMinutes(60, 0, 0);
    const part = Math.min(left, n - t), k = Team.isoDay(d) + "-" + String(d.getHours()).padStart(2, "0");
    h[k] = Math.round(((h[k] || 0) + part / 60000) * 10) / 10; left -= part; t += part;
  }
  return h;
}
function teamAdd(delta) {
  const p = teamPolicy(); if (!p || p.shareStats === false) return;
  const wk = Team.weekId(), pend = (store.team.pending = store.team.pending || {}), q = pend[wk] || (pend[wk] = {});
  for (const k in delta) {
    if (k === "h") { q.h = q.h || {}; for (const hk in delta.h) q.h[hk] = Math.round(((q.h[hk] || 0) + delta.h[hk]) * 10) / 10; }
    else if (delta[k]) q[k] = (q[k] || 0) + delta[k];
  }
  saveStore();
  clearTimeout(teamAdd.t); teamAdd.t = setTimeout(teamFlush, 5 * 60000);
}
async function teamFlush() {
  const t = store.team; if (teamBusy || !t || !t.id || !t.pending || (SELFTEST && !process.env.VULQEN_TEAMTEST)) return;
  teamBusy = true;
  try {
    t.weeks = t.weeks || {};
    for (const wk of Object.keys(t.pending)) {
      const d = Object.assign({}, t.pending[wk]);
      if (!t.weeks[wk]) d.members = 1;                 // counted once per person and week; nothing identifies who
      if (await Team.pushWeek(t.id, wk, d)) { delete t.pending[wk]; t.weeks[wk] = true; }
    }
    for (const wk of Object.keys(t.weeks)) if (wk < Team.weekId(new Date(Date.now() - 70 * 864e5))) delete t.weeks[wk];
    saveStore();
  } finally { teamBusy = false; }
}
ipcMain.handle("team:join", async (_e, code) => {
  const c = Team.parseCode(code);
  if (!c) return { ok: false, error: "A team code has 24 letters and numbers. Your admin finds it in the team console." };
  if (store.team && store.team.managed && store.team.id !== c) return { ok: false, error: "Your IT team set up Vulqen on this PC. Only they can change the team." };
  const r = await Team.fetchTeam(c);
  if (!r.ok) return r;
  joinTeam(r.team, false); pendingJoin = null;
  teamFlush().catch(() => {});
  return { ok: true, team: teamInfo() };
});
ipcMain.handle("team:leave", () => {
  if (store.team && store.team.managed) return { ok: false, error: "Your IT team set up Vulqen on this PC. Only they can remove the team." };
  store.team = null; store.mode = "individual"; saveStore(); applyAll();
  return { ok: true };
});
ipcMain.on("mode:set", (_e, m) => { store.mode = m === "team" ? "team" : "individual"; saveStore(); });
function handleArgv(argv) {
  const u = (argv || []).map(String).find((a) => /^vulqen:\/\//i.test(a));
  if (!u) return false;
  const ag = u.match(/^vulqen:\/\/(agents|open)\/?([^\s"]*)/i);
  if (ag) {
    let id = ""; try { id = decodeURIComponent(ag[2]).replace(/\/+$/, ""); } catch (_) {}
    if (!id) openHub("agents");
    else if (ag[1].toLowerCase() === "open") { const go = () => openConversation(id).then((ok) => { if (!ok) openConv(id); }); if (agentSrv) go(); else setTimeout(go, 2500); }
    else openConv(id);
    return true;
  }
  const m = u.match(/^vulqen:\/\/join\/?([a-z0-9-]+)/i);
  pendingJoin = m ? Team.parseCode(m[1]) : null;
  openHub(pendingJoin ? "team" : undefined);
  if (pendingJoin) hubSend("join", pendingJoin);
  return true;
}

/* ---------- Weekly review (see review.js; computed and kept on this PC) ---------- */
function reviewView(back = 0) { return Review.compute(Object.assign({}, store, { sitesNow: settings().sites }), Date.now(), back); }
ipcMain.handle("review:get", (_e, back) => reviewView(Math.max(0, Math.min(104, Number(back) || 0))));
function logDistract(key, kind) {
  if (!key) return;
  if (kind === "seen" || kind === "ext") { (store.distractLog = store.distractLog || []).push([Date.now(), key]); teamAdd({ distract: 1 }); }
  if (kind === "blocked" || kind === "ext") teamAdd({ blocked: 1 });
  Review.trim(store); saveStore();
}
/* ======== 0.8: the day on a line (A3), the best slot (F4), the evening wrap-up (T3), the theme (V1) ======== */
let pauseFrom = 0;
function dayView(now = Date.now()) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0); const from = d0.getTime();
  const pick = (log) => (log || []).filter((x) => x[0] >= from && x[0] < now + 60000);
  return { from, now, focus: pick(store.focusLog), breaks: pick(store.breakLog), distract: pick(store.distractLog).map((x) => [x[0], String(x[1] || "").slice(0, 40)]), live: focusState.mode !== "repos" ? { mode: focusState.mode, start: focusState.end - focusState.dur, end: focusState.end } : null };
}
ipcMain.handle("day:get", () => dayView());
function slotView() {
  const h = store.slotHold, dk = dayKey();
  return h && h.day === dk && !h.started ? { held: true, from: h.from, to: h.to, at: h.at } : null;
}
// once a day, before the slot: she offers to hold it. Held: a word 5 min before, then the focus starts on its own.
function slotCheck(nowD = new Date()) {
  if (!win || sleeping) return;
  const dk = dayKey(nowD), now = nowD.getTime(), h = store.slotHold;
  if (h && h.day === dk && !h.started) {
    if (!h.warned && now >= h.at - 5 * 60000 && now < h.at) { h.warned = true; saveStore(); cmd({ type: "say", text: "Your best slot starts in 5 minutes." }); }
    if (now >= h.at) {
      h.started = true; saveStore(); hubSend("slot", slotView());
      if (now < h.at + 30 * 60000 && focusState.mode === "repos") cmd({ type: "focus", min: store.focusMin || 25, slot: true });
    }
  }
  if (store.slotOffer === dk || nowD.getHours() < 6 || focusState.mode !== "repos") return;
  const b = Review.bestSlot(store, now);
  if (!b) return;
  const at = new Date(nowD); at.setHours(b.from, 0, 0, 0);
  store.slotOffer = dk; store.slotOffered = { day: dk, from: b.from, to: b.to }; saveStore();
  if (now > at.getTime() - 10 * 60000) return;                  // too late for today
  cmd({ type: "slot", from: b.from, to: b.to, min: b.min });
}
ipcMain.on("slot:hold", () => {
  const o = store.slotOffered, b = o && o.day === dayKey() ? o : Review.bestSlot(store, Date.now()); if (!b) return;   // the slot she offered, not one worked out again since
  const at = new Date(); at.setHours(b.from, 0, 0, 0);
  store.slotHold = { day: dayKey(), from: b.from, to: b.to, at: at.getTime() }; saveStore();
  hubSend("slot", slotView());
});
ipcMain.on("slot:drop", () => { store.slotHold = null; saveStore(); hubSend("slot", null); });
// at the time chosen (18:30 by default): she sums up the day; the app shows the wrap-up
function wrapCheck(nowD = new Date()) {
  const s = settings(); if (!s.wrapAt || !win || sleeping) return;
  const dk = dayKey(nowD); if (store.wrapDay === dk) return;
  const [H, M] = s.wrapAt.split(":").map(Number), at = new Date(nowD); at.setHours(H, M, 0, 0);
  if (nowD < at || nowD - at > 4 * 3600000 || focusState.mode === "focus") return;
  const list = (store.tasks || []).filter((t) => !t.day || t.day <= dk);
  store.wrapDay = dk; saveStore();
  if (!list.length) return;
  const done = list.filter((t) => t.done).length;
  cmd({ type: "wrap", done, left: list.length - done });
}
ipcMain.on("goodnight", () => { if (win && !sleeping) cmd({ type: "goodnight" }); });
ipcMain.on("break:start", () => { if (!win) return; if (sleeping) wake(); cmd({ type: "break" }); });
let themeWas = null;
function themeTick() { const d = themeDark(settings().theme); if (d !== themeWas) { themeWas = d; if (hub && !hub.isDestroyed()) hub.setBackgroundColor(HUB_BG()); } }
nativeTheme.on("updated", themeTick);

function reviewNudge() {
  const now = new Date(); if (now.getDay() !== 1 || now.getHours() < 8 || sleeping) return;
  const wk = Team.weekId(now); if (store.reviewSeen === wk) return;
  const r = Review.compute(store, now.getTime()); if (!r.sessions) return;
  store.reviewSeen = wk; saveStore();
  cmd({ type: "review", total: r.total });
}

/* ---------- Connected apps: tasks from Todoist, GitHub, Linear, Notion, Jira (see integrations.js) ---------- */
const secretKeys = (id) => { const p = Integr && Integr.PROVIDERS.find((x) => x.id === id); return p ? p.fields.filter((f) => f.secret).map((f) => f.k) : []; };
const enc = (s) => { try { if (safeStorage.isEncryptionAvailable()) return "enc:" + safeStorage.encryptString(s).toString("base64"); } catch (_) {} return "raw:" + Buffer.from(s).toString("base64"); };
const dec = (s) => { s = String(s || ""); try { if (s.startsWith("enc:")) return safeStorage.decryptString(Buffer.from(s.slice(4), "base64")); if (s.startsWith("raw:")) return Buffer.from(s.slice(4), "base64").toString(); } catch (_) {} return ""; };
function provCfg(id) { const it = (store.integrations || {})[id]; if (!it) return null; const c = {}; for (const k in it.cfg || {}) c[k] = secretKeys(id).includes(k) ? dec(it.cfg[k]) : it.cfg[k]; return c; }
/* ---------- Mail and calendars (mail.js): unread mail, coming events, alerts from Vulqen ---------- */
let mailSrv = null, heldMail = [];
const MAIL_OPEN = /^https:\/\/([a-z0-9-]+\.)*(google\.com|live\.com|outlook\.com|office\.com|office365\.com|microsoft\.com|cloud\.microsoft|yahoo\.com|icloud\.com|gmx\.com|gmx\.fr|gmx\.net|orange\.fr|free\.fr|sfr\.fr|laposte\.net|aol\.com|fastmail\.com|zoom\.us|webex\.com|whereby\.com|jit\.si|discord\.gg)(\/|$)/i;
function oauthCfg() { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "oauth.json"), "utf8")); } catch (_) { return {}; } }
function mailHidden() { return sleeping || !win || win.isDestroyed() || !win.isVisible(); }
function startMail() {
  if (mailSrv || SELFTEST && !process.env.VULQEN_MAILTEST) return;
  mailSrv = createMail({
    dir: app.getPath("userData"), oauth: oauthCfg(), enc, dec, log: (m) => updLog("mail: " + m), watchExe: fs.existsSync(watchSrc()) ? watchSrc() : null,
    openUrl: (u) => shell.openExternal(u),
    remindMin: () => Number(settings().remindMin) || 0,
    onChange: (v) => { hubSend("mail", v); if (win && !win.isDestroyed()) win.webContents.send("mail", v); updateTray(); },
    onNew: (list) => mailSrvNew(list),
    onSoon: (e) => eventAlert(e)
  });
  mailSrv.start();
}
function mailSrvNew(list) {
  if (!settings().mailAlerts) return;
  if (focusState.mode === "focus" && !settings().mailInFocus) { heldMail.push(...list); return; }   // a focus is never broken by mail: told after
  mailAlert(list);
}
function mailAlert(list) {
  if (!list.length) return;
  const m = list[0], more = list.length - 1;
  if (mailHidden() && Notification.isSupported()) {
    const n = new Notification({ title: list.length > 1 ? list.length + " new emails" : "New email from " + m.from, body: list.length > 1 ? list.slice(0, 3).map((x) => x.from + ": " + x.subject).join("\n") : m.subject, icon: logoFor(m.kind === "google" ? "gmail" : m.kind === "microsoft" || m.kind === "outlook" ? "outlook" : "mail") });
    n.on("click", () => openHub("mail")); n.show(); return;
  }
  cmd({ type: "mail", m: { from: m.from, subject: m.subject, url: m.url === "olk:" || MAIL_OPEN.test(m.url || "") ? m.url : "", kind: m.kind }, more });
}
function flushHeldMail() {
  if (!heldMail.length) return;
  const list = heldMail; heldMail = [];
  if (settings().mailAlerts) mailAlert(list);
}
function eventAlert(e) {
  const when = e.inMin ? "in " + e.inMin + " min" : "now";
  if (mailHidden() && Notification.isSupported()) {
    const n = new Notification({ title: e.title + " " + (e.inMin ? "starts " + when : "is starting"), body: [e.where, e.cal].filter(Boolean).join(" · "), icon: logoFor(e.brand || "calendar") });
    n.on("click", () => { if (e.join && MAIL_OPEN.test(e.join)) shell.openExternal(e.join); else openHub("mail"); }); n.show(); return;
  }
  cmd({ type: "event", e: { title: e.title, inMin: e.inMin, where: e.where || "", join: e.join && MAIL_OPEN.test(e.join) ? e.join : "", brand: /^[a-z]{2,20}$/.test(e.brand || "") ? e.brand : "calendar" }, focus: focusState.mode === "focus" });
}
const mailErr = (e) => ({ error: e && e.message ? (e instanceof mailSrvError() ? e.message : "Something went wrong. Try again.") : "Something went wrong." });
function mailSrvError() { return require("./mail.js").UserError; }
ipcMain.handle("mail:view", () => (mailSrv ? mailSrv.view() : null));
ipcMain.handle("mail:refresh", async () => (mailSrv ? mailSrv.refresh() : null));
ipcMain.handle("mail:connect", async (_e, kind, d) => {
  if (!mailSrv) startMail();
  if (!mailSrv) return { error: "Not available here." };
  try {
    if (kind === "google") return await mailSrv.connectGoogle();
    if (kind === "microsoft") return await mailSrv.connectMicrosoft();
    if (kind === "imap") return await mailSrv.connectImap(d && typeof d === "object" ? d : {});
    if (kind === "ics") return await mailSrv.connectIcs(d && typeof d === "object" ? d : {});
    if (kind === "outlook") return mailSrv.connectOutlook();
  } catch (e) { if (!(e instanceof mailSrvError())) updLog("mail connect " + e.message); return mailErr(e); }
  return { error: "Unknown account type." };
});
ipcMain.handle("mail:remove", (_e, id) => (mailSrv && typeof id === "string" ? mailSrv.remove(id) : null));
ipcMain.handle("mail:toggle", (_e, id, what, on) => (mailSrv && typeof id === "string" ? mailSrv.toggle(id, what, !!on) : null));
const OLK_AUMID = "Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows";
function openMailUrl(u) {
  if (u === "olk:") { try { require("child_process").spawn("explorer.exe", ["shell:AppsFolder\\" + OLK_AUMID], { detached: true, stdio: "ignore" }).unref(); } catch (e) { updLog("olk open " + e.message); } return; }
  if (typeof u === "string" && u.length < 2000 && MAIL_OPEN.test(u)) shell.openExternal(u);
}
ipcMain.on("mail:open", (_e, u) => openMailUrl(u));
function integrationsView() {
  if (!Integr) return { available: false, providers: [] };
  const st = store.integrations || {};
  return { available: true, providers: Integr.PROVIDERS.map((p) => {
    const it = st[p.id], cfg = {};
    if (it) for (const f of p.fields) cfg[f.k] = f.secret ? (it.cfg && it.cfg[f.k] ? "set" : "") : (it.cfg && it.cfg[f.k]) || "";
    return { id: p.id, name: p.name, short: p.short, help: p.help, fields: p.fields, on: !!(it && it.on), who: (it && it.who) || "", last: (it && it.last) || 0, count: (it && it.count) || 0, error: (it && it.error) || null, cfg };
  }) };
}
ipcMain.handle("int:save", async (_e, d) => {
  const p = Integr && d && Integr.PROVIDERS.find((x) => x.id === d.id);
  if (!p) return { ok: false, error: "Unknown app." };
  const old = provCfg(d.id) || {}, cfg = {};
  for (const f of p.fields) { let v = d.cfg && d.cfg[f.k]; v = typeof v === "string" ? v.trim().slice(0, 500) : ""; if (f.secret && (!v || v === "set") && old[f.k]) v = old[f.k]; cfg[f.k] = v; }
  const t = await Integr.test(d.id, cfg).catch((e) => ({ ok: false, error: e.message }));
  if (!t || !t.ok) return t || { ok: false, error: "That didn't work. Check the details and try again." };
  const stored = {}; for (const f of p.fields) stored[f.k] = f.secret ? (cfg[f.k] ? enc(cfg[f.k]) : "") : cfg[f.k];
  (store.integrations = store.integrations || {})[d.id] = { on: true, cfg: stored, who: t.who || "", last: 0, count: 0, error: null };
  saveStore(); await syncIntegrations(d.id);
  return { ok: true, who: t.who, view: integrationsView() };
});
ipcMain.handle("int:remove", (_e, id) => {
  if (store.integrations && store.integrations[id]) {
    delete store.integrations[id];
    const keep = (store.tasks || []).filter((t) => !(t.ext && t.ext.startsWith(id + ":") && !t.done));
    if (keep.length !== (store.tasks || []).length) setTasks(keep, "integrations");
    saveStore();
  }
  return integrationsView();
});
ipcMain.handle("int:sync", async () => { await syncIntegrations(); return integrationsView(); });
let intBusy = false;
async function syncIntegrations(only) {
  if (!Integr || intBusy || !store.integrations) return;
  intBusy = true;
  try {
    for (const id of Object.keys(store.integrations)) {
      const it = store.integrations[id]; if ((only && id !== only) || !it.on) continue;
      let remote;
      try { remote = await Integr.fetchTasks(id, provCfg(id)); } catch (e) { it.error = (e && e.message) || "Can't reach it right now."; continue; }
      if (!Array.isArray(remote)) { it.error = (remote && remote.error) || "Can't reach it right now."; continue; }
      it.error = null; it.last = Date.now(); it.count = remote.length;
      mergeRemote(id, remote);
    }
  } finally { intBusy = false; saveStore(); hubSend("integrations", integrationsView()); }
}
function mergeRemote(id, remote) {
  const tasks = (store.tasks || []).map((t) => ({ ...t })), byExt = new Map(tasks.filter((t) => t.ext).map((t) => [t.ext, t]));
  const seen = new Set(); let changed = false;
  store.intExtra = store.intExtra || {}; store.intClosed = store.intClosed || {};
  for (const r of remote) {
    if (!r || !r.ext) continue;
    seen.add(r.ext); store.intExtra[r.ext] = r.extra == null ? null : r.extra;
    const t = byExt.get(r.ext);
    if (!t) { if (store.intClosed[r.ext]) continue; tasks.push({ id: Date.now() + Math.random(), text: String(r.text || "").slice(0, 200), done: false, ext: r.ext, src: String(r.src || "").slice(0, 40), url: r.url || "" }); changed = true; }
    else if (!t.done && (t.text !== r.text || t.src !== r.src)) { t.text = String(r.text || "").slice(0, 200); t.src = String(r.src || "").slice(0, 40); t.url = r.url || t.url; changed = true; }
  }
  if (remote.length < 50) for (const t of tasks) if (t.ext && t.ext.startsWith(id + ":") && !t.done && !seen.has(t.ext)) { t.done = true; changed = true; }   // closed in the app: done here too
  for (const k in store.intClosed) if (Date.now() - store.intClosed[k] > 30 * 864e5) delete store.intClosed[k];
  for (const k in store.intExtra) if (!tasks.some((t) => t.ext === k)) delete store.intExtra[k];
  if (changed) setTasks(tasks, "integrations");
}
async function completeRemote(t) {
  const id = t.ext.split(":")[0];
  if (!Integr || !store.integrations || !store.integrations[id]) return;
  const r = await Integr.complete(id, provCfg(id), { ext: t.ext, extra: (store.intExtra || {})[t.ext] }).catch((e) => ({ ok: false, error: e.message }));
  if (r && r.ok) { (store.intClosed = store.intClosed || {})[t.ext] = Date.now(); saveStore(); }
  else hubSend("toast", "Couldn't close it in " + ((Integr.PROVIDERS.find((p) => p.id === id) || {}).name || "the app") + ". " + ((r && r.error) || ""));
}

/* ---------- Updates: the installed app downloads new versions from GitHub and installs them on restart ---------- */
let updater = null, updateState = { status: "idle", version: null };
function sendUpdate() { if (hub && !hub.isDestroyed()) hub.webContents.send("update", updateState); }
function updLog(msg) { try { fs.appendFileSync(path.join(app.getPath("userData"), "update.log"), new Date().toISOString() + " " + msg + "\n"); } catch (_) {} }
function startUpdater() {
  if (!app.isPackaged || IT_MANAGED || process.env.PORTABLE_EXECUTABLE_FILE || (SELFTEST && !process.env.VULQEN_UPDATETEST)) return;
  try { updater = require("electron-updater").autoUpdater; } catch (e) { updLog("no updater " + e.message); return; }
  updater.autoDownload = true; updater.autoInstallOnAppQuit = true;
  updater.on("checking-for-update", () => updLog("checking (current " + VERSION + ")"));
  updater.on("update-not-available", () => updLog("up to date"));
  updater.on("update-available", (i) => { updLog("available " + i.version); updateState = { status: "downloading", version: i.version, percent: 0 }; sendUpdate(); });
  updater.on("download-progress", (p) => { updateState = { status: "downloading", version: updateState.version, percent: Math.round(p.percent) }; sendUpdate(); });
  updater.on("update-downloaded", (i) => {
    updLog("downloaded " + i.version); updateState = { status: "ready", version: i.version }; sendUpdate(); updateTray();
    cmd({ type: "say", text: "Vulqen " + i.version + " is ready. It installs when you restart me." });
  });
  updater.on("error", (e) => { updLog("error " + (e && e.message)); if (updateState.status !== "ready") { updateState = { status: "idle", version: null }; sendUpdate(); } });
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, process.env.VULQEN_UPDATETEST ? 3000 : 2000); setInterval(check, 6 * 3600 * 1000);
}
function installUpdate() { if (updater && updateState.status === "ready") { updLog("restart to install"); quitting = true; setImmediate(() => updater.quitAndInstall(true, true)); } }
ipcMain.on("update:install", installUpdate);

/* ---------- Sync with the phone (opt-in, see renderer/sync-core.js) ---------- */
let syncTimer = null, syncBusy = false, syncAgain = false, syncFastUntil = 0;
const syncOn = () => !!(store.sync && store.sync.id);
function syncInfo() { const s = store.sync || {}; return { enabled: !!s.id, link: s.id ? VSync.linkFor(s.id) : null, last: s.lastSync || 0, error: s.error || null, web: VSync.WEB, download: VSync.DOWNLOAD }; }
function sendSyncInfo() { if (hub && !hub.isDestroyed()) hub.webContents.send("sync", syncInfo()); }
function scheduleSync(ms = 1500) { if (!syncOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(runSync, ms); }
async function runSync() {
  if (!syncOn()) return;
  if (syncBusy) { syncAgain = true; return; }
  syncBusy = true; clearTimeout(syncTimer);
  try {
    const ch = await VSync.syncNow(store);
    store.sync.error = null;
    if (ch) {
      if (ch.tasks || ch.focusMin || ch.focus) syncFastUntil = Date.now() + 5 * 60000;
      if (ch.tasks) { if (win) win.webContents.send("tasks", store.tasks); if (hub && !hub.isDestroyed()) hub.webContents.send("tasks", store.tasks); }
      if (ch.focusMin) { broadcast("focusMin", store.focusMin); updateTray(); }
      if (ch.focus) applyRemoteFocus(store.sync.focus);
      if (ch.stats || ch.tasks) pushStats();
    }
  } catch (e) { if (store.sync) store.sync.error = "offline"; }
  syncBusy = false; saveStore(); sendSyncInfo();
  if (!syncOn()) return;
  const fast = syncAgain || Date.now() < syncFastUntil || (hub && !hub.isDestroyed() && hub.isFocused());
  syncTimer = setTimeout(runSync, syncAgain ? 300 : fast ? 20000 : 60000); syncAgain = false;
}
function applyRemoteFocus(f) {
  if (!f || !win) return;
  const live = (f.mode === "focus" || f.mode === "pause") && f.end > Date.now();
  if (live) {
    if (focusState.mode === f.mode && Math.abs(focusState.end - f.end) < 1500) return;
    remoteStarted = f.by !== store.sync.device;
    lastAppliedFocus = { mode: f.mode, end: f.end };
    if (sleeping) wake();
    cmd({ type: "focusSync", mode: f.mode, end: f.end, dur: f.dur, remote: remoteStarted });
  } else if (focusState.mode !== "repos") {
    lastAppliedFocus = { mode: "repos", end: 0 };
    cmd({ type: "stopfocus", quiet: true });
  }
}

/* ---------- Start ---------- */
function dropStrayShortcut() {
  if (!app.isPackaged || SELFTEST || process.platform !== "win32") return;
  try {
    const l = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Electron.lnk");
    if (!fs.existsSync(l)) return;
    const d = shell.readShortcutLink(l);
    if (d.appUserModelId === "app.veyra.beta" && /electron\.exe$/i.test(d.target || "")) fs.unlinkSync(l);
  } catch (_) {}
}
app.whenReady().then(async () => {
  dropStrayShortcut();
  mark("ready");
  if (!LOCKED) return;
  store = loadStore();
  if (justMigrated) saveStore();
  setTimeout(removeOldInstall, LOGIN ? 30000 : 6000);                            // cheap check, off the start-up path
  if (store.migV !== VERSION) { setTimeout(migrateAutostart, LOGIN ? 32000 : 6500); store.migV = VERSION; saveStore(); }   // once per version
  for (const ev of ["lock-screen", "suspend"]) powerMonitor.on(ev, () => { locked = true; updatePause(); });
  for (const ev of ["unlock-screen", "resume"]) powerMonitor.on(ev, () => { locked = false; updatePause(); });
  MS = settings().size;
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "build", "tray.png")));
    tray.setToolTip("Vulqen");
    tray.on("click", () => openHub());
    updateTray();
  } catch (e) { console.error("tray", e); }
  registerKeys();
  if ((store.quietMuted || []).length) stopQuiet();                   // apps silenced when Vulqen last closed: back on
  if (app.isPackaged && !SELFTEST) { try { app.setAsDefaultProtocolClient("vulqen"); } catch (_) {} }   // vulqen://join/<team code>
  screen.on("display-metrics-changed", () => { if (!sleeping && win) { clampM(); place(); } });
  const first = FORCE_FIRST || !store.onboarded;
  if (first) {
    // First launch: the loading screen, then Vulqen shows herself in a short tour (the app opens from its last step)
    const done = showSplash();
    createWindow(true);
    if (SELFTEST) runSelfTest(true);
    await done;
    revealMascot();
    store.onboarded = true; saveStore();
  } else { createWindow(false); if (SELFTEST) runSelfTest(false); }
  if (syncOn() && (!SELFTEST || process.env.VULQEN_SYNCTEST)) scheduleSync(LOGIN ? 20000 : 4000);
  setTimeout(startUpdater, LOGIN ? 90000 : 10000);   // the update module loads later, never during sign-in
  setTimeout(prepareHub, LOGIN ? 75000 : 8000);
  setTimeout(startAgents, LOGIN ? 10000 : 1200);
  setTimeout(teamRefresh, LOGIN ? 40000 : 6000); setInterval(teamRefresh, 30 * 60000);
  setTimeout(syncIntegrations, LOGIN ? 60000 : 15000); setInterval(syncIntegrations, 10 * 60000);
  setTimeout(reviewNudge, LOGIN ? 70000 : 25000); setInterval(reviewNudge, 30 * 60000);
  if (!SELFTEST) { setTimeout(() => { slotCheck(); wrapCheck(); }, LOGIN ? 80000 : 30000); setInterval(() => { slotCheck(); wrapCheck(); }, 30000); }
  setInterval(themeTick, 60000);
  handleArgv(process.argv);
});
app.on("second-instance", (_e, argv) => { if (!handleArgv(argv)) openHub(); });   // clicking Vulqen's icon again opens the app
app.on("will-quit", () => {
  if ((store.quietMuted || []).length) { Quiet.restoreSync(store.quietMuted); store.quietMuted = []; try { fs.writeFileSync(storeFile(), JSON.stringify(store, null, 2)); } catch (_) {} }
  if (agentSrv) agentSrv.stop();
  if (deskSrv) deskSrv.stop();
  if (mailSrv) mailSrv.stop();
  globalShortcut.unregisterAll();
  clearInterval(cursorTimer); clearInterval(physTimer);
  if (watcher) { try { watcher.kill(); } catch {} }
  clearInterval(fgTimer);
});
app.on("window-all-closed", () => app.quit());

/* ---------- Self-test of the 0.7 features (VULQEN_TEST07=1 with VULQEN_SELFTEST) ---------- */
async function selfTest07(report, { wait, js, shot }) {
  const r = report.v07 = {};
  const post = (p, body, headers = {}) => fetch("http://127.0.0.1:" + agentSrv.info().port + p, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }).then((x) => x.status).catch((e) => "ERR " + e.message);
  const tok = agentSrv._test.token();
  try {
    // agents: Claude Code hook events, Codex notify, a generic command, a refused web request
    r.hookNoToken = await post("/hook/claude", { hook_event_name: "Stop" });
    r.hookFromPage = await post("/hook/claude", { hook_event_name: "Stop" }, { "X-Vulqen-Token": tok, Origin: "https://evil.example" });
    r.claudeRun = await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: "s1", cwd: "C:\\code\\shop-api", prompt: "x" }, { "X-Vulqen-Token": tok });
    await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: "s2", cwd: "C:\\code\\mobile" }, { "X-Vulqen-Token": tok });
    await post("/hook/claude", { hook_event_name: "Notification", session_id: "s2", cwd: "C:\\code\\mobile", message: "Claude needs your permission to use Bash" }, { "X-Vulqen-Token": tok });
    await post("/hook/codex", { type: "agent-turn-complete", "thread-id": "t9", cwd: "C:\\code\\api" }, { "X-Vulqen-Token": tok });
    await post("/event", { id: "run-1", agent: "npm", kind: "run", state: "err", project: "C:/code/web" }, { "X-Vulqen-Token": tok });
    await wait(900); await shot("v07-agents-ring");
    r.ring = await js(`__vulqenTest.info().state + "|" + JSON.stringify(window.__vulqenTest && 1)`);
    r.list = agentSrv.list().map((a) => a.name + ":" + a.state);
    r.extNoOrigin = await fetch("http://127.0.0.1:" + agentSrv.info().port + "/ext/state").then((x) => x.status);
    r.extState = await fetch("http://127.0.0.1:" + agentSrv.info().port + "/ext/state", { headers: { Origin: "chrome-extension://abcdefghijklmnop" } }).then((x) => x.json()).then((j) => ({ v: j.v, sites: j.sites.length, focus: j.focus.mode }));
    // Claude Code + Codex hooks written into test folders
    r.claude = agentSrv.connectClaude(); r.codex = agentSrv.connectCodex(); r.cli = await agentSrv.installCli();
    // hub views
    openHub("agents"); await wait(1500); await shot("v07-hub-agents", hub); r.hubAgents = await js(`__hubTest.agents()`, hub);
    // 0.7.1 conversations: a real Claude Code turn through vulqen-hook.exe, ChatGPT through the extension door, events kept while Vulqen was closed
    const ud = app.getPath("userData"), trf = path.join(ud, "test-transcript.jsonl");
    fs.writeFileSync(trf, [
      { type: "custom-title", customTitle: "Dark mode for the shop" },
      { type: "user", message: { role: "user", content: "Add a dark mode to the shop settings" } },
      { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", name: "Edit" }] } },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", content: "ok" }] } },
      { type: "assistant", message: { id: "m2", role: "assistant", content: [{ type: "text", text: "Dark mode is in. Settings > Look has a new switch, and the colours follow Windows." }] } }
    ].map((x) => JSON.stringify(x)).join("\n") + "\n");
    const runHook = (src, body) => new Promise((res) => {
      const exe = agentSrv._test.hookExe(), args = [src, "--dir", ud, "--no-toast"];
      if (src === "codex") args.push(JSON.stringify(body));
      const t0 = Date.now(), p = spawn(exe, args, { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
      p.on("exit", (code) => res({ code, ms: Date.now() - t0 })); p.on("error", (e) => res({ err: e.message }));
      if (src === "claude") p.stdin.end(JSON.stringify(body)); else p.stdin.end();
    });
    r.hookExe = fs.existsSync(agentSrv._test.hookExe());
    r.hookPrompt = await runHook("claude", { hook_event_name: "UserPromptSubmit", session_id: "real1", cwd: "C:\\code\\shop", prompt: "Add a dark mode to the shop settings", transcript_path: trf });
    r.hookStop = await runHook("claude", { hook_event_name: "Stop", session_id: "real1", cwd: "C:\\code\\shop", transcript_path: trf });
    r.hookCodex = await runHook("codex", { type: "agent-turn-complete", "thread-id": "cx7", cwd: "C:\\code\\api", "input-messages": ["Why do the tests fail?"], "last-assistant-message": "A date in the fixtures was in the past. Fixed, 48 tests pass." });
    const chat = (b) => fetch("http://127.0.0.1:" + agentSrv.info().port + "/ext/chat", { method: "POST", headers: { "Content-Type": "application/json", Origin: "chrome-extension://abcdefghijklmnop" }, body: JSON.stringify(b) }).then((x) => x.status);
    r.chatRun = await chat({ items: [{ site: "chatgpt", conv: "tab-x1", state: "run", q: "Plan a 3-day trip to Lisbon", title: "ChatGPT" }] });
    r.chatDone = await chat({ items: [{ site: "chatgpt", conv: "68f0a1b2-lisbon", prev: "tab-x1", state: "done", q: "Plan a 3-day trip to Lisbon", a: "Day 1: Alfama and the castle. Day 2: Belém. Day 3: Sintra.", title: "Lisbon trip", url: "https://chatgpt.com/c/68f0a1b2-lisbon", t: Date.now() }] });
    r.chatNoOrigin = await fetch("http://127.0.0.1:" + agentSrv.info().port + "/ext/chat", { method: "POST", body: "{}" }).then((x) => x.status);
    fs.appendFileSync(path.join(ud, "inbox.jsonl"), [
      { src: "claude", t: Date.now() - 3600000, body: { hook_event_name: "UserPromptSubmit", session_id: "away1", cwd: "C:\\code\\blog", prompt: "Write the release notes" } },
      { src: "claude", t: Date.now() - 3000000, body: { hook_event_name: "Stop", session_id: "away1", cwd: "C:\\code\\blog" }, tr: { title: "Release notes 0.7.1", a: "Release notes written in CHANGELOG.md." } }
    ].map((x) => JSON.stringify(x)).join("\n") + "\n");
    r.away = (await agentSrv._test.readInbox()).done.map((c) => c.title);
    await wait(800);
    r.convs = agentSrv.convList().map((c) => [c.id, c.state, c.title, c.unread ? "unread" : "seen"].join(" | "));
    r.convFileHasText = /Add a dark mode|Dark mode is in|Release notes written|48 tests pass/.test(fs.readFileSync(path.join(ud, "conversations.json"), "utf8"));
    openConv("claude:real1"); await wait(1500);
    r.hubConvs = await js(`__hubTest.convs()`, hub);
    r.logos = await js(`__hubTest.logos()`, hub);
    await shot("v072-conversations", hub);
    const unreadBefore = agentSrv.unread();
    r.viewed = await js(`__hubTest.viewFirst()`, hub); await wait(700);
    r.unreadAfterView = [unreadBefore, agentSrv.unread()];
    r.ringAfterView = agentSrv.list().map((a) => a.id + ":" + a.state);
    r.opened = await js(`__hubTest.openFirst()`, hub); await wait(700); r.lastOpened = lastOpened;
    r.claudeLocal = await claudeDesktopSession("ce7c452b-5457-421b-89fa-97c16234bac6");
    await wait(600); r.titleFromApp = (agentSrv.convList().find((c) => c.id === "claude:real1") || {}).title;   // the desktop app's id for a real session on this PC (read only)
    cmd({ type: "away", n: 1, first: agentSrv.convList().find((c) => c.id === "claude:away1") }); await wait(900); await shot("v072-away-bubble");
    // music: a copied share text is enough, play/pause from the bar (simulated in tests), music never counts as a distraction
    r.musicSave = saveMusicLink("Listen to Deep Focus on Spotify: https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ?si=x");
    r.musicPlay = (await musicToggle()).playing; r.musicPause = (await musicToggle()).playing;
    await js(`__vulqenTest.bar(true)`); await wait(800); await shot("v072-bar-music");
    await musicToggle(); await wait(500); await shot("v072-bar-music-playing");
    r.musicFg = await js(`[__vulqenTest.fg("chrome", "Lofi beats - YouTube Music - Google Chrome"), __vulqenTest.fg("Spotify", "Daft Punk - Around the World"), __vulqenTest.fg("chrome", "Cat compilation - YouTube - Google Chrome")]`);
    await js(`__vulqenTest.calm()`); await js(`__vulqenTest.bar(false)`); await musicToggle();
    const yt = saveMusicLink("https://www.youtube.com/playlist?list=PLfocus42"); r.musicYT = yt && yt.id; r.extAllow = { lists: extState().allowLists, music: extState().allow.includes("music.youtube.com") };
    saveMusicLink("https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ");
    openHub("focus"); await wait(1400);
    await js(`(() => { const el = document.querySelector(".music-pane"); el.scrollIntoView({ block: "center" }); return 1; })()`, hub); await wait(500);
    r.hubMusic = await js(`__hubTest.music()`, hub); await shot("v072-hub-music", hub);
    openHub("agents"); await wait(900); await js(`(() => { document.querySelector("#conn-claude").scrollIntoView({ block: "center" }); return 1; })()`, hub); await wait(400); await shot("v072-hub-agents", hub);
    // focus + distraction -> the "still want to open this?" screen
    await js(`__vulqenTest.focus()`); await wait(800);
    lastFgObj = null;
    await js(`__vulqenTest.calm()`); await wait(300);
    r.dbgBefore = await js(`__vulqenTest.dbg()`); r.mainFocus = focusState.mode;
    await js(`(() => { window.__vulqenTest.distraction(); return 1; })()`); await wait(2500);
    r.dbgAfter = await js(`__vulqenTest.dbg()`);
    r.gateShown = !!(gate && !gate.isDestroyed() && gate.isVisible());
    if (gate) { await shot("v07-gate", gate); r.gateInfo = await js(`__gateTest.info()`, gate); await js(`__gateTest.answer("back")`, gate); await wait(900); }
    r.afterGate = await js(`__vulqenTest.info().state`);
    await js(`__vulqenTest.calm()`); await js(`__vulqenTest.stop()`); await wait(600);
    // active break
    r.breakMode = await js(`__vulqenTest.breakNow()`); await wait(4800); r.coach = await js(`__vulqenTest.coach()`); await shot("v07-coach");
    await js(`__vulqenTest.stop()`); await wait(500);
    // quick add from the shortcut
    cmd({ type: "quickadd" }); await wait(1800); await shot("v07-quickadd"); r.quickadd = await js(`({ card: __vulqenTest.info().card, focused: document.activeElement && document.activeElement.id })`);
    await js(`__vulqenTest.bar(false)`); await wait(1200);
    // the weekly review with a sample week (test data only)
    const now = Date.now(); store.focusLog = []; store.distractLog = [];
    for (let d = 0; d < 6; d++) for (const [h, m] of [[9, 50], [11, 25], [15, 30]]) { const t = new Date(now - d * 864e5); t.setHours(h, 5, 0, 0); store.focusLog.push([t.getTime(), m - d * 2]); }
    for (let i = 0; i < 5; i++) store.distractLog.push([now - i * 36e5, i < 3 ? "youtube" : "reddit"]);
    for (const v of ["review", "focus", "behavior", "team", "tasks"]) { openHub(v); await wait(1700); await shot("v07-hub-" + v, hub); if (["focus", "behavior", "tasks"].includes(v)) { await js(`document.getElementById("main").scrollTop = 99999; 1`, hub); await wait(900); await shot("v07-hub-" + v + "-low", hub); } }
    r.review = await js(`__hubTest.review()`, hub); r.quiet = await js(`__hubTest.quiet()`, hub); r.keys = await js(`__hubTest.keys()`, hub); r.team = await js(`__hubTest.team()`, hub); r.ints = await js(`__hubTest.ints()`, hub);
    r.intForm = await js(`__hubTest.openInt("github")`, hub); await wait(500); await shot("v07-hub-int-form", hub);
    // 0.7.5: the AI agents card on Vulqen, real logos in her bubbles, the ChatGPT setup steps
    await js(`__vulqenTest.bar(true)`); await wait(900);
    await js(`__vulqenTest.card("agents")`); await wait(900); await shot("v075-agents-card");
    r.agentsCard = await js(`__vulqenTest.agentsCard()`);
    await js(`__vulqenTest.card(null)`); await js(`__vulqenTest.bar(false)`); await wait(1300);
    r.bubbles = [];
    for (const [txt, br] of [["Claude Code · shop finished: “Dark mode for the shop”", "claude"], ["Codex · api finished: “Fix the flaky tests”", "codex"], ["I blocked YouTube. Back to it.", "youtube"], ["Music on.", "spotify"]]) {
      await js(`__vulqenTest.say(${JSON.stringify(txt)}, "${br}")`); await wait(700); await shot("v075-bubble-" + br); r.bubbles.push(await js(`__vulqenTest.bubbleLogo()`));
    }
    openHub("agents"); await wait(1000);
    r.chatSetup = await js(`(() => { document.getElementById("chat-btn").click(); const b = document.getElementById("chat-setup"); b.scrollIntoView({ block: "center" }); return { shown: !b.hidden, steps: b.querySelectorAll(".setup-steps li").length, browsers: b.querySelectorAll(".setup-br .chip").length, btn: document.getElementById("chat-btn").textContent, codex: document.querySelector("#conn-codex .c-st").textContent }; })()`, hub);
    await wait(800); await shot("v075-chatgpt-setup", hub);
    r.extCopy = await js(`(async () => { const b = document.querySelector('#chat-setup [data-step="folder"]'); b.click(); await new Promise((r) => setTimeout(r, 400)); return b.textContent; })()`, hub);

    r.keyErrors = keyErrors;
    if (process.env.VULQEN_TEAMCODE) {
      r.team = teamInfo(); r.locked = settings().locked; r.effBlock = settings().block; r.effSites = settings().sites.length;
      openHub("team"); await wait(1500); await shot("v07-hub-team-in", hub); r.teamView = await js(`__hubTest.team()`, hub);
      teamAdd({ focusMin: 25, sessions: 1, h: hourSplit(Date.now() - 25 * 60000, 25) }); teamAdd({ distract: 1, blocked: 1 });
      await teamFlush(); r.flushedLeft = Object.keys((store.team && store.team.pending) || {}).length; r.weeks = store.team && store.team.weeks;
    }
    r.settingsKeys = settings().keys;
  } catch (e) { r.error = String(e && e.stack || e); }
}

/* ---------- Self-test of 0.8.3 (VULQEN_TEST083=1 with VULQEN_SELFTEST, VULQEN_MAILTEST=1): chat assistants, mail and calendar ---------- */
async function selfTest083(report, { wait, js, shot }) {
  const r = report.v083 = {}, H = (c) => js(c, hub);
  try {
    // chat assistants: desktop apps (through desktop.js) and the browser (through the extension door)
    const now = Date.now();
    agentSrv.chat({ site: "chatgpt", conv: "w101-a", state: "run", title: "", win: "101", desk: true, t: now });
    agentSrv.chat({ site: "chatgpt", conv: "dchatgpt1", prev: "w101-a", state: "done", title: "Tide tables", win: "101", desk: true, t: now + 10 });
    agentSrv.chat({ site: "claudeai", conv: "dclaude1", state: "run", title: "Essay outline", win: "202", desk: true, t: now });
    agentSrv.chat({ site: "deepseek", conv: "ds123456", state: "done", title: "Prime sieve", url: "https://chat.deepseek.com/a/chat/s/ds123456", t: now });
    agentSrv.chat({ site: "grok", conv: "gk987654", state: "done", title: "Mars weather", url: "https://grok.com/c/gk987654", t: now });
    agentSrv.chat({ site: "evil", conv: "x1", state: "done", title: "nope", t: now });
    await wait(600);
    const cl = agentSrv.convList();
    r.convs = cl.map((c) => [c.src, c.title, c.state, c.desk]);
    r.renamed = !cl.some((c) => c.id === "chatgpt:w101-a") && cl.some((c) => c.id === "chatgpt:dchatgpt1");
    r.evilIgnored = !cl.some((c) => c.src === "evil");
    r.agents = agentSrv.list().map((a) => [a.kind, a.name, a.state]);
    await openConversation("chatgpt:dchatgpt1"); r.openDesk = lastOpened;
    openHub("agents"); await wait(1400); await H(`__hubTest.go("agents")`); await wait(1200); await shot("v083-agents", hub);
    await H(`document.querySelector('[data-cvf="chats"]').click(); 1`); await wait(500); await shot("v083-agents-chats", hub);
    await H(`document.getElementById("conn-chatgpt").scrollIntoView({ block: "center" }); 1`); await wait(400); await shot("v083-conn-chats", hub);
    r.chatsFilter = await H(`document.querySelectorAll("#cv-board .cvc").length`);
    r.deskCard = await H(`document.querySelector("#conn-chatgpt .c-st").textContent`);
    // mail and calendar
    startMail();
    if (mailSrv) {
      const t = Date.now();
      mailSrv._inject({ id: "tg", kind: "google", email: "sam@gmail.com", name: "sam@gmail.com", mail: true, cal: true },
        [{ id: "tg:1", acc: "tg", from: "Léa Martin", addr: "lea@example.com", subject: "Slides for Monday", snippet: "Here are the slides, tell me if the third one works for you.", t: t - 5 * 60000, url: "https://mail.google.com/mail/#inbox/1" },
         { id: "tg:2", acc: "tg", from: "GitHub", addr: "noreply@github.com", subject: "[vulqen] CI passed on main", snippet: "All checks have passed.", t: t - 3600000, url: "https://mail.google.com/mail/#inbox/2" }],
        [{ id: "tg:e1", acc: "tg", cal: "Work", color: "#4285F4", title: "Design review", start: t + 25 * 60000, end: t + 85 * 60000, allDay: false, where: "", join: "https://meet.google.com/abc-defg-hij", url: "" },
         { id: "tg:e2", acc: "tg", cal: "Personal", color: "#7CC2A6", title: "Gym", start: t + 26 * 3600000, end: t + 27 * 3600000, allDay: false, where: "Basic-Fit", join: "", url: "" }]);
      mailSrv._inject({ id: "to", kind: "imap", email: "me@orange.fr", name: "me@orange.fr", mail: true, cal: false },
        [{ id: "to:1", acc: "to", from: "La Poste", addr: "", subject: "Votre colis arrive demain", snippet: "", t: t - 20 * 60000, url: "https://mail.orange.fr/" }], []);
      const holidays = "https://calendar.google.com/calendar/ical/fr.french%23holiday%40group.v.calendar.google.com/public/basic.ics";
      const ics = await mailSrv.connectIcs({ url: holidays, name: "Holidays in France" }).catch((e) => ({ error: e.message }));
      r.icsAdded = ics && !ics.error ? ics.accounts.filter((a) => a.kind === "ics").length : ics;
      const bad = await mailSrv.connectImap({ email: "vulqen.selftest@gmail.com", password: "abcd efgh ijkl mnop" }).catch((e) => ({ error: e.message }));
      r.imapBadPassword = bad && bad.error;
      const ol = await mailSrv.connectImap({ email: "x@outlook.com", password: "x" }).catch((e) => ({ error: e.message }));
      r.imapOutlook = ol && ol.error;
      await wait(1500);
      const v = mailSrv.view(); r.mailView = { unread: v.unread, mails: v.mails.length, events: v.events.length, accounts: v.accounts.map((a) => [a.kind, a.name, a.err]) };
      openHub("mail"); await H(`__hubTest.go("mail")`); await wait(1400); await shot("v083-mail", hub);
      await H(`document.querySelector('[data-ml="imap"]').click(); 1`); await wait(400); await shot("v083-mail-imap", hub);
      await H(`document.querySelector('[data-ml="ics"]').click(); 1`); await wait(400); await shot("v083-mail-ics", hub);
      r.navMail = await H(`document.getElementById("nav-mail").textContent`);
      cmd({ type: "mail", m: { from: "Léa Martin", subject: "Slides for Monday", url: "https://mail.google.com/mail/#inbox/1", kind: "google" }, more: 0 }); await wait(1500); await shot("v083-bubble-mail");
      cmd({ type: "event", e: { title: "Design review", inMin: 10, where: "", join: "https://meet.google.com/abc-defg-hij" } }); await wait(1500); await shot("v083-bubble-event");
      // a mail during a focus waits for its end
      focusState = { mode: "focus", end: Date.now() + 60000, dur: 60000 }; heldMail = [];
      ipcMain.emit("settings:set", {}, { mailAlerts: true, mailInFocus: false });
      const before = heldMail.length; mailSrvNew([{ from: "Bob", subject: "Lunch?", url: "", kind: "imap" }]); r.heldInFocus = heldMail.length - before;
      onFocusMode("focus", "repos"); focusState = { mode: "repos", end: 0, dur: 0 }; await wait(3000); r.flushed = heldMail.length === 0;
    } else r.mail = "not started";
  } catch (e) { r.error = String(e && e.stack || e); }
}
/* ---------- Self-test of 0.8.4 (VULQEN_TEST084=1 with VULQEN_SELFTEST, VULQEN_MAILTEST=1): Outlook without sign-in, brand logos, fixed menu, light mascot, QR in the dark ---------- */
async function selfTest084(report, { wait, js, shot }) {
  const r = report.v084 = {}, H = (c) => js(c, hub), V = (c) => js(c);
  try {
    startMail();
    const got = [];
    const keep = mailSrvNew; mailSrvNew = (l) => { got.push(...l); };
    if (mailSrv) {
      const t = Date.now();
      mailSrv.connectOutlook();
      const snap = (n, items) => ({ accounts: [{ email: "sam@outlook.com", unread: n }], sel: "sam@outlook.com", inbox: true, origin: "https://outlook.live.com", items });
      mailSrv.feed("web", snap(1, [{ id: "AAQk1", label: "Unread Léa Martin Slides for Monday 21:40", from: "Léa Martin", addr: "lea@example.com", subject: "Slides for Monday", unread: true }]));
      mailSrv.feed("web", snap(2, [{ id: "AAQk2", label: "Unread Contoso Billing Your invoice is ready 21:52", from: "Contoso Billing", addr: "billing@contoso.com", subject: "Your invoice is ready", unread: true },
                                   { id: "AAQk1", label: "Unread Léa Martin Slides for Monday 21:40", from: "Léa Martin", addr: "lea@example.com", subject: "Slides for Monday", unread: true }]));
      mailSrv.feed("evil", snap(9, []));
      await wait(400);
      r.outlookNew = got.map((m) => [m.from, m.subject, m.kind, m.url]);
      mailSrv._inject({ id: "tm", kind: "microsoft", email: "sam@contoso.com", name: "sam@contoso.com", mail: false, cal: true }, [],
        [{ id: "tm:e1", acc: "tm", brand: "outlookcal", cal: "Outlook", color: "", title: "Team sync", start: t + 9 * 60000, end: t + 39 * 60000, allDay: false, where: "Room 4", join: "https://teams.microsoft.com/l/meetup-join/x", url: "" }]);
      await wait(400);
      const v = mailSrv.view();
      r.liveAccount = v.accounts.filter((a) => a.live).map((a) => [a.name, a.unread, a.via]);
      r.eventBrands = v.events.map((e) => [e.title, e.brand]);
      openHub("mail"); await H(`__hubTest.go("mail")`); await wait(1400); await shot("v084-mail", hub);
      r.evLogos = await H(`[...document.querySelectorAll("#ml-events .ml-evlogo")].map((e) => e.dataset.brand || e.className).slice(0, 4)`);
      await V(`(() => { const b = document.getElementById("tour-skip"); if (b && !b.closest("[hidden]")) b.click(); return 1; })()`); await wait(800);
      cmd({ type: "event", e: { title: "Team sync", inMin: 9, where: "Room 4", join: "https://teams.microsoft.com/l/meetup-join/x", brand: "outlookcal" } }); await wait(1500); await shot("v084-bubble-outlookcal");
      r.bubbleBrand = await V(`[...document.querySelectorAll("[data-brand]")].filter((e) => e.offsetParent).map((e) => e.dataset.brand)`);
      cmd({ type: "mail", m: { from: "Contoso Billing", subject: "Your invoice is ready", url: "https://outlook.live.com/mail/", kind: "outlook" }, more: 0 }); await wait(1500); await shot("v084-bubble-outlook");
    } else r.mail = "not started";
    mailSrvNew = keep;
    // the mascot stays light at night; the app goes dark
    r.mascotAt22 = await V(`__vulqenTest.theme("time", 22)`);
    r.hubAt22 = await H(`__hubTest.theme("time", 22)`);
    await shot("v084-mascot-night");
    // the QR code on a dark app
    openHub("phone"); await H(`__hubTest.go("phone")`); await wait(900);
    r.qr = await H(`(() => { const q = document.getElementById("qr"); q.innerHTML = '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="white"/><path d="M1 1h3v3H1zM6 1h3v3H6zM1 6h3v3H1zM5 5h1v1H5z" fill="black"/></svg>'; let p = q; while (p) { if (p.hidden) p.hidden = false; p = p.parentElement; } q.scrollIntoView({ block: "center" }); return { path: getComputedStyle(q.querySelector("path")).fill, bg: getComputedStyle(q).backgroundColor, dark: document.documentElement.classList.contains("dark") }; })()`);
    await wait(500); await shot("v084-qr-dark", hub);
    await H(`__hubTest.theme("time", 10)`); await V(`__vulqenTest.theme("time", 10)`);
    // the menu column never scrolls, at any window height
    const b0 = hub.getBounds(); r.side = {};
    for (const h of [620, 760, 900]) {
      hub.setBounds({ x: b0.x, y: b0.y, width: 1100, height: h }); await wait(700);
      r.side[h] = await H(`(() => { const s = document.querySelector(".side"); return { over: s.scrollHeight - s.clientHeight, cls: s.className, overflow: getComputedStyle(s).overflowY, hero: document.getElementById("hubv").style.width }; })()`);
      await shot("v084-side-" + h, hub);
    }
    hub.setBounds(b0);
  } catch (e) { r.error = String(e && e.stack || e); }
}
/* ---------- Self-test of 0.8.0 (VULQEN_TEST080=1 with VULQEN_SELFTEST): theme, Next up, Top 3, wrap-up, palette, profiles, arc, chains, slot, day line, rhythm ---------- */
async function selfTest080(report, { wait, js, shot }) {
  const r = report.v080 = {}, H = (c) => js(c, hub), V = (c) => js(c), day = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  try {
    // data: today's list, a task for tomorrow, two weeks of 10:00 sessions, today's focus / breaks / distractions
    const now = Date.now(), t0 = day(0).getTime(), base = Date.now();
    setTasks([["Write the report", 0], ["Call the bank", 0], ["Fix the login bug", 0], ["Review Sam's PR", 0], ["Book the train", 0], ["Water the plants", 1]].map(([text, done], i) => ({ id: base + i, text, done: !!done })).concat([{ id: base + 9, text: "Plan the offsite", done: false, day: dayKey(tmr) }]), "test");
    store.focusLog = []; store.breakLog = []; store.distractLog = [];
    for (let d = 1; d <= 6; d++) for (const [h, m] of [[10, 50], [14, 25]]) { const t = new Date(now - d * 864e5); t.setHours(h, 5, 0, 0); store.focusLog.push([t.getTime(), m]); }
    for (const [h, mi, m] of [[8, 40, 25], [9, 20, 50], [11, 0, 25]]) { const t = day(h, mi).getTime(); if (t < now) store.focusLog.push([t, m]); }
    for (const [h, mi, m] of [[9, 5, 5], [10, 10, 10]]) { const t = day(h, mi).getTime(); if (t < now) store.breakLog.push([t, m]); }
    for (const [h, mi, k] of [[9, 47, "youtube"], [11, 12, "reddit"]]) { const t = day(h, mi).getTime(); if (t < now) store.distractLog.push([t, k]); }
    store.slotOffer = null; store.slotHold = null; store.wrapDay = null; saveStore();
    ipcMain.emit("settings:set", {}, { theme: "light", chain: 1, wrapAt: "18:30" });
    openHub("home"); await wait(1400);
    await H(`__hubTest.go("home")`); await H(`__hubTest.loadDay()`); await wait(1500);
    r.next = await H(`__hubTest.next()`); r.day = await H(`__hubTest.day()`);
    await H(`document.getElementById("main").scrollTop = 0; 1`); await shot("v080-home-light", hub);
    // V1 theme: dark, by time of day, back
    ipcMain.emit("settings:set", {}, { theme: "dark" }); await wait(900);
    r.darkHub = await H(`__hubTest.theme()`); r.darkMascot = await V(`__vulqenTest.theme()`);
    await shot("v080-home-dark", hub);
    for (const v of ["tasks", "focus", "vulqen", "behavior", "agents", "review"]) { await H(`__hubTest.go("${v}")`); await wait(900); await shot("v080-dark-" + v, hub); }
    await H(`__hubTest.go("vulqen")`); await wait(700); await H(`document.querySelector(".theme-pane").scrollIntoView({ block: "center" }); 1`); await wait(500); await shot("v080-dark-appearance", hub);
    await V(`__vulqenTest.bar(true)`); await wait(900); await V(`__vulqenTest.card("tasks")`); await wait(800); await shot("v080-mascot-dark-tasks");
    await V(`__vulqenTest.card("focus")`); await wait(700); await shot("v080-mascot-dark-focus");
    await V(`__vulqenTest.card(null)`); await V(`__vulqenTest.bar(false)`); await wait(700);
    ipcMain.emit("settings:set", {}, { theme: "time" }); await wait(500);
    r.timeAt22 = await H(`__hubTest.theme(null, 22)`); r.timeAt10 = await H(`__hubTest.theme(null, 10)`); r.timeAt6 = await H(`__hubTest.theme(null, 6)`);
    r.mascotAt22 = await V(`__vulqenTest.theme(null, 22)`); r.mascotAt10 = await V(`__vulqenTest.theme(null, 10)`);
    await H(`__hubTest.themeReset()`); ipcMain.emit("settings:set", {}, { theme: "light" }); await wait(600);
    // V3 Next up: Later, Done
    await H(`__hubTest.go("home")`); await wait(700);
    r.nextLater = await H(`__hubTest.nextLater()`); await wait(500); await shot("v080-next-later", hub);
    await H(`__hubTest.nextDone()`); await wait(900); r.nextAfterDone = await H(`__hubTest.next()`);
    // T2: order, Top 3, drag, keys
    await H(`__hubTest.go("tasks")`); await wait(900);
    r.order0 = await H(`__hubTest.order()`); r.seps = await H(`__hubTest.seps()`); r.later = await H(`__hubTest.later()`);
    await H(`__hubTest.dragSim(3, 0)`); await wait(700); r.orderDrag = await H(`__hubTest.order()`);
    await H(`__hubTest.keyMove(0, 1)`); await wait(500); r.orderKey = await H(`__hubTest.order()`);
    r.storeOrder = (store.tasks || []).map((t) => t.text);
    await shot("v080-tasks-top3", hub);
    r.mascotTasks = await V(`__vulqenTest.tasks()`); r.mascotSeps = await V(`__vulqenTest.seps()`);
    await V(`__vulqenTest.bar(true)`); await wait(900); await V(`__vulqenTest.card("tasks")`); await wait(800);
    await V(`__vulqenTest.dragSim(2, 0)`); await wait(600); r.mascotDrag = await V(`__vulqenTest.tasks()`); await shot("v080-mascot-top3");
    await V(`__vulqenTest.card(null)`); await V(`__vulqenTest.bar(false)`); await wait(700);
    r.hubAfterMascotDrag = await H(`__hubTest.order()`);
    // A1 palette
    r.ctrlK = await H(`__hubTest.ctrlK()`); await wait(300); await shot("v080-palette", hub);
    r.palEmpty = await H(`__hubTest.palOpen("")`); r.palNum = await H(`__hubTest.palOpen("50")`); r.palDark = await H(`__hubTest.palOpen("dark")`); r.palWeek = await H(`__hubTest.palOpen("week")`);
    r.palAdd = await H(`__hubTest.palOpen("add buy milk")`); await shot("v080-palette-add", hub);
    await H(`__hubTest.palKey("Enter")`); await wait(400); r.afterPalAdd = (store.tasks || []).some((t) => t.text === "buy milk");
    await H(`__hubTest.palOpen("")`); r.palEsc = await H(`__hubTest.palKey("Escape")`);
    // A2 profiles
    await H(`__hubTest.go("behavior")`); await wait(700);
    r.profStrict = await H(`__hubTest.profile("strict")`); r.setStrict = (({ block, throwing, watchAlways, graceMin }) => ({ block, throwing, watchAlways, graceMin }))(settings());
    await wait(400); await shot("v080-profiles", hub);
    r.profCalm = await H(`__hubTest.profile("calm")`); r.setCalm = (({ block, throwing, watchAlways }) => ({ block, throwing, watchAlways }))(settings());
    ipcMain.emit("settings:set", {}, { confetti: false, throwing: true }); await wait(400); r.profCustom = await H(`__hubTest.profileNow()`);
    ipcMain.emit("settings:set", {}, { confetti: true }); await H(`__hubTest.profile("coach")`);
    // M5 arc
    await H(`__hubTest.go("vulqen")`); await wait(700);
    r.arc1 = await H(`__hubTest.arcToggle("music")`); r.arc2 = await H(`__hubTest.arcToggle("brk")`); r.arc3 = await H(`__hubTest.arcToggle("week")`); r.arcState = await H(`__hubTest.arcState()`);
    await wait(600); await shot("v080-look", hub); r.arcMascot = await V(`__vulqenTest.arc()`);
    await V(`__vulqenTest.bar(true)`); await wait(1000); await shot("v080-arc-custom"); r.arcBrk = await V(`__vulqenTest.arcClick("brk")`); await wait(500); r.arcBrkState = focusState.mode;
    await V(`__vulqenTest.stopNow()`); await V(`__vulqenTest.bar(false)`); await wait(600);
    r.arcSettings = settings().arc;
    // F5 chains
    await H(`__hubTest.go("focus")`); await wait(600); r.chainHub = await H(`__hubTest.chain(3)`); await shot("v080-chain", hub);
    await V(`__vulqenTest.startFocus(25)`); await wait(300); r.chain1 = await V(`__vulqenTest.chain()`); r.chainFS = focusState.chain;
    r.chainEnd1 = await V(`__vulqenTest.finishNow()`); r.chainBrk = await V(`__vulqenTest.chain()`);
    await wait(400); r.hubNowTitle = await H(`document.getElementById("now-title").textContent`);
    r.chainSkip = await V(`__vulqenTest.stopNow()`); r.chain2 = await V(`__vulqenTest.chain()`);
    await V(`__vulqenTest.finishNow()`); r.chainEnd2 = await V(`__vulqenTest.finishNow()`); r.chain3 = await V(`__vulqenTest.chain()`);
    r.chainEnd3 = await V(`__vulqenTest.finishNow()`); r.chainLong = await V(`__vulqenTest.chain()`);
    await V(`__vulqenTest.stopNow()`); await wait(400);
    ipcMain.emit("settings:set", {}, { chain: 1 });
    r.breakLog = (store.breakLog || []).length;
    // A3 the day line, after those sessions
    await H(`__hubTest.go("home")`); await wait(400); await H(`__hubTest.loadDay()`); await wait(900); r.day2 = await H(`__hubTest.day()`);
    await H(`document.getElementById("day-pane").scrollIntoView({ block: "center" }); 1`); await wait(400); await shot("v080-day", hub);
    // F4 best slot: offered in the morning, held, a word before, then the focus
    slotCheck(day(7, 0)); await wait(900); r.slotBubble = await V(`__vulqenTest.bubble()`); await shot("v080-slot-bubble");
    r.slotHoldClick = await V(`__vulqenTest.bubbleAct()`); await wait(700); r.slotHold = store.slotHold && { from: store.slotHold.from, to: store.slotHold.to };
    await H(`__hubTest.go("home")`); await wait(600); r.slotNext = await H(`__hubTest.next()`); await shot("v080-slot-held", hub);
    const at = store.slotHold ? store.slotHold.at : 0;
    slotCheck(new Date(at - 4 * 60000)); await wait(500); r.slotWarn = await V(`__vulqenTest.bubble()`);
    slotCheck(new Date(at + 60000)); await wait(800); r.slotStarted = { mode: focusState.mode, started: !!(store.slotHold && store.slotHold.started) };
    await V(`__vulqenTest.stopNow()`); await wait(400);
    slotCheck(day(7, 5)); r.slotOnce = store.slotOffer === dayKey();
    // T3 evening wrap-up
    wrapCheck(day(18, 45)); await wait(900); r.wrapBubble = await V(`__vulqenTest.bubble()`); await shot("v080-wrap-bubble");
    await V(`__vulqenTest.bubbleAct()`); await wait(1500); r.wrap = await H(`__hubTest.wrapOpen()`); await shot("v080-wrap", hub);
    await H(`__hubTest.wrapPick(1, "drop")`); await H(`__hubTest.wrapPick(2, "keep")`);
    r.wrapGo = await H(`__hubTest.wrapGo()`); await wait(900); r.wrapStore = (store.tasks || []).map((t) => t.text + (t.day ? " @" + t.day : "") + (t.done ? " ✓" : ""));
    r.wrapTwice = (wrapCheck(day(19, 0)), store.wrapDay === dayKey());
    await H(`__hubTest.go("tasks")`); await wait(700); r.laterAfterWrap = await H(`__hubTest.later()`); await shot("v080-tasks-tomorrow", hub);
    // M4 rhythm: what she picks at each hour
    r.rhythm = { h8: await V(`__vulqenTest.rhythm(8)`), h21: await V(`__vulqenTest.rhythm(21)`), h2: await V(`__vulqenTest.rhythm(2)`), h14: await V(`__vulqenTest.rhythm(14)`) };
    // V4: she looks at the tab; pages slide from the side of the tab
    await H(`__hubTest.go("home")`); await wait(300); await H(`__hubTest.go("phone")`); r.lookPhone = await H(`__hubTest.look()`); await H(`__hubTest.go("focus")`); r.lookFocus = await H(`__hubTest.look()`);
    // the sync document carries the order and the day
    const doc = VSync.toDoc(store); r.docTasks = Object.values(doc.tasks).filter((x) => !x.del).map((x) => x.x + ":" + x.o + (x.y ? "@" + x.y : ""));
  } catch (e) { r.error = String(e && e.stack || e); }
}

/* ---------- Self-test of 0.7.8 (VULQEN_TEST078=1 with VULQEN_SELFTEST): the board, the sheet, Allow once / Deny, the label, the badge ---------- */
async function selfTest078(report, { wait, js, shot }) {
  const r = report.v078 = {}, tok = agentSrv._test.token(), url = (p) => "http://127.0.0.1:" + agentSrv.info().port + p;
  const post = (p, body) => fetch(url(p), { method: "POST", headers: { "Content-Type": "application/json", "X-Vulqen-Token": tok }, body: JSON.stringify(body) }).then((x) => x.status).catch((e) => "ERR " + e.message);
  const ask = (sid, cwd, tool, input) => { const t0 = Date.now(); return fetch(url("/hook/claude-perm"), { method: "POST", headers: { "Content-Type": "application/json", "X-Vulqen-Token": tok }, body: JSON.stringify({ hook_event_name: "PermissionRequest", session_id: sid, cwd, tool_name: tool, tool_input: input }) }).then(async (x) => ({ status: x.status, body: x.status === 200 ? await x.json() : null, ms: Date.now() - t0 })).catch((e) => ({ err: e.message })); };
  const conv = (id) => agentSrv.convList().find((c) => c.id === id) || {};
  const onDisk = () => { const ud = app.getPath("userData"), hit = []; for (const f of fs.readdirSync(ud)) { const p = path.join(ud, f); try { if (fs.statSync(p).isFile() && /left-pad|git push|\.env|example\.com/.test(fs.readFileSync(p, "utf8"))) hit.push(f); } catch (_) {} } return hit; };
  try {
    ipcMain.emit("settings:set", {}, { agentPerms: true }); lastFgObj = { proc: "WINWORD", title: "Report - Word" };
    await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: "b-run", cwd: "C:\\code\\shop", prompt: "x" });
    await post("/hook/claude", { hook_event_name: "PostToolUse", session_id: "b-run", cwd: "C:\\code\\shop", tool_name: "Edit", tool_input: { file_path: "C:\\code\\shop\\cart.js" } });
    await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: "b-done", cwd: "C:\\code\\api", prompt: "y" });
    await post("/hook/claude", { hook_event_name: "Stop", session_id: "b-done", cwd: "C:\\code\\api" });
    await wait(1100); await shot("v0711-done-bubble"); r.doneBubble = await js(`document.getElementById("bubble").className + " | " + document.querySelector("#bubble .txt").textContent`);
    await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: "b-perm", cwd: "C:\\code\\shop", prompt: "z" });
    await post("/event", { id: "run-78", agent: "npm test", kind: "run", state: "err", project: "C:/code/api" });
    const p1 = ask("b-perm", "C:\\code\\shop", "Bash", { command: "npm install left-pad" });
    await wait(1200);
    r.convPerm = conv("claude:b-perm").perm; r.convState = conv("claude:b-perm").state; r.onDiskWaiting = onDisk();
    r.ring = agentSrv.list().map((a) => a.id + ":" + a.state + (a.perm ? ":perm" : ""));
    r.marks = agentSrv.list().map((a) => a.id + "=" + a.tag + "#" + a.n);
    // 0.7.10: three apps at once, each with its logo, Claude's two conversations numbered; the planets drift round
    await post("/event", { id: "cx-1", agent: "Codex", kind: "codex", state: "run", project: "C:/code/api" });
    await post("/event", { id: "gp-1", agent: "ChatGPT", kind: "chatgpt", state: "run" });
    await wait(1400); await shot("v0710-brands"); r.marks = agentSrv.list().map((a) => a.id + "=" + a.tag + "#" + a.n);
    r.drift = await js(`(() => { const a = __vulqenTest.sats(); return new Promise((ok) => setTimeout(() => { const b = __vulqenTest.sats(); ok(a.map((p) => { const q = b.find((x) => x.id === p.id); return q ? Math.round(Math.hypot(q.x - p.x, q.y - p.y)) : -1; })); }, 3000)); })()`);
    // 0.7.9: more agents than the ring holds: seven planets and a grey "+N"
    for (const k of ["m1", "m2", "m3", "m4"]) await post("/hook/claude", { hook_event_name: "UserPromptSubmit", session_id: k, cwd: "C:\code\many", prompt: "more " + k });
    await wait(1400); await shot("v079-ring-more");
    r.satsMore = (await js(`__vulqenTest.sats()`)).map((p) => p.id);
    r.moreLabel = await js(`__vulqenTest.satPoint("#more")`); await wait(300); await shot("v079-more-label"); await js(`__vulqenTest.satOff()`);
    for (const k of ["claude:m1", "claude:m2", "claude:m3", "claude:m4", "cx-1", "gp-1"]) await post("/event", { id: k, state: "end" });
    await wait(900); r.afterMore = (await js(`__vulqenTest.sats()`)).map((p) => p.id);
    await shot("v078-ring");
    r.sats = await js(`__vulqenTest.sats()`);
    r.label = await js(`__vulqenTest.satPoint("claude:b-perm")`); await wait(350); await shot("v078-sat-label");
    await js(`__vulqenTest.satOff()`);
    r.badge = { key: badgeKey, desc: badgeDesc(), trayImg: !!(tray && !tray.isDestroyed()) };
    await js(`__vulqenTest.bar(true)`); await wait(800); await js(`__vulqenTest.card("agents")`); await wait(900); await shot("v078-card-perm");
    r.sections = await js(`__vulqenTest.sections()`); r.permRows = await js(`__vulqenTest.permRows()`); r.card = await js(`__vulqenTest.agentsCard()`);
    await js(`__vulqenTest.card(null)`); await js(`__vulqenTest.bar(false)`); await wait(900);
    openConv("claude:b-perm"); await wait(1600);
    r.hubBoard = await js(`__hubTest.agents()`, hub); r.board = await js(`__hubTest.board()`, hub);
    await js(`document.getElementById("main").scrollTop = 0; 1`, hub); await wait(300); await shot("v078-hub-board", hub);
    r.sheet = await js(`__hubTest.sheet()`, hub);
    await js(`document.getElementById("cv-sheet").scrollIntoView({ block: "center" }); 1`, hub); await wait(500); await shot("v078-hub-sheet-perm", hub);
    r.allowClick = await js(`__hubTest.permClick("allow")`, hub);
    r.allow = await p1; await wait(700);
    r.afterAllow = conv("claude:b-perm").state + "|" + !!conv("claude:b-perm").perm;
    const p2 = ask("b-perm", "C:\\code\\shop", "Write", { file_path: "C:\\code\\shop\\.env" }); await wait(800);
    await js(`__vulqenTest.bar(true)`); await wait(700); await js(`__vulqenTest.card("agents")`); await wait(800);
    r.permRows2 = await js(`__vulqenTest.permRows()`);
    r.denyBtn = await js(`(() => { const b = [...document.querySelectorAll("#ag-list .perm button")].find((x) => /Deny/.test(x.textContent)); if (b) b.click(); return !!b; })()`);
    r.deny = await p2;
    await js(`__vulqenTest.card(null)`); await js(`__vulqenTest.bar(false)`); await wait(600);
    const p3 = ask("b-perm", "C:\\code\\shop", "Bash", { command: "git push" }); await wait(600);
    await post("/hook/claude", { hook_event_name: "PostToolUse", session_id: "b-perm", cwd: "C:\\code\\shop", tool_name: "Bash", tool_input: { command: "git push" } });
    r.answeredThere = await p3;
    process.env.VULQEN_PERMFG = "1"; lastFgObj = { proc: "WindowsTerminal", title: "pwsh" };
    r.atWindow = await ask("b-perm", "C:\\code\\shop", "Bash", { command: "ls" });
    delete process.env.VULQEN_PERMFG; lastFgObj = { proc: "WINWORD", title: "Report - Word" };
    ipcMain.emit("settings:set", {}, { agentPerms: false }); r.off = await ask("b-perm", "C:\\code\\shop", "Bash", { command: "ls" }); ipcMain.emit("settings:set", {}, { agentPerms: true });
    const p4 = ask("b-perm", "C:\\code\\shop", "WebFetch", { url: "https://example.com/a" }); await wait(500);
    await post("/hook/claude", { hook_event_name: "Stop", session_id: "b-perm", cwd: "C:\\code\\shop" });
    r.turnEnded = await p4;
    await wait(1200); r.onDiskEnd = onDisk();
    await js(`__hubTest.view("projects")`, hub); await wait(800); await js(`document.getElementById("main").scrollTop = 0; 1`, hub); await wait(300); await shot("v078-hub-projects", hub); r.projects = await js(`__hubTest.projects()`, hub);
    await js(`__hubTest.view("board")`, hub); r.sheetDone = await js(`__hubTest.select("claude:b-done")`, hub); r.sheet2 = await js(`__hubTest.sheet()`, hub);
    await js(`document.getElementById("cv-sheet").scrollIntoView({ block: "center" }); 1`, hub); await wait(500); await shot("v078-hub-sheet-done", hub);
    r.badgeEnd = badgeDesc();
    if (process.env.VULQEN_CLAUDE_DIR) { r.claudeConnect = agentSrv.connectClaude(); const j = JSON.parse(fs.readFileSync(path.join(process.env.VULQEN_CLAUDE_DIR, "settings.json"), "utf8")); r.permHook = ((j.hooks.PermissionRequest || [])[0] || {}).hooks; }
  } catch (e) { r.error = String(e && e.stack || e); }
}

/* ---------- Arc bar check (VULQEN_ARCTEST=1 with VULQEN_SELFTEST): each corner of the screen, three sizes ---------- */
async function arcTest(out, { wait, js, shot }) {
  const r = { corners: {} }, wa = screen.getPrimaryDisplay().workArea;
  const at = (c) => ({ x: c.includes("l") ? wa.x + 14 : wa.x + wa.width - MS - 14, y: c.includes("t") ? wa.y + 4 : wa.y + wa.height - MS - 4 });
  const film = async (name, total, step) => { const t0 = Date.now(); let k = 0; while (Date.now() - t0 < total) { await shot(name + "-" + String(k++).padStart(2, "0") + "-" + (Date.now() - t0)); await wait(step); } };
  for (const [size, corners] of [[96, ["br", "bl", "tl", "tr"]], [64, ["br"]], [200, ["br", "tl"]]]) {
    ipcMain.emit("settings:set", {}, { size }); await wait(900);
    for (const c of corners) {
      M = at(c); clampM(); place(); store.M = M; await wait(700);
      const name = c + "-" + size, before = { ...M };
      const t0 = Date.now(); await js(`__vulqenTest.bar(true)`);
      if (size === 96) await film("open-" + name, 900, 45);
      for (let i = 0; i < 60 && (await js(`__vulqenTest.barState()`)) !== "open"; i++) await wait(20);
      const openMs = Date.now() - t0;
      await wait(250); await shot("arc-" + name);
      const st = await js(`__vulqenTest.arcInfo()`);
      const btns = await js(`[...document.querySelectorAll("#bar [data-act]")].map((b) => { const q = b.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]; })`);
      if (c === "br" && size === 96) {
        // a second click on an option's button closes that option (real clicks, not script calls)
        const click = async (k) => { win.webContents.sendInputEvent({ type: "mouseMove", x: btns[k][0], y: btns[k][1] }); win.webContents.sendInputEvent({ type: "mouseDown", x: btns[k][0], y: btns[k][1], button: "left", clickCount: 1 }); await wait(40); win.webContents.sendInputEvent({ type: "mouseUp", x: btns[k][0], y: btns[k][1], button: "left", clickCount: 1 }); await wait(700); return js(`__vulqenTest.info().card`); };
        r.toggle = [];
        for (const k of [0, 0, 1, 1, 2, 2, 0, 1, 1]) r.toggle.push(k + ":" + (await click(k)));
        r.barStillOpen = await js(`__vulqenTest.info().bar ? true : false`);
        for (let k = 0; k < btns.length; k++) { win.webContents.sendInputEvent({ type: "mouseMove", x: btns[k][0], y: btns[k][1] }); await wait(380); await shot("arc-hover-" + k); }
        win.webContents.sendInputEvent({ type: "mouseMove", x: 2, y: 2 }); await wait(300);
      }
      await js(`__vulqenTest.card("tasks")`); await wait(700); await shot("arc-card-" + name);
      const card = await js(`(() => { const e = document.getElementById("card-tasks").getBoundingClientRect(), b = document.getElementById("bar").getBoundingClientRect(); return { card: [Math.round(e.left), Math.round(e.top), Math.round(e.right), Math.round(e.bottom)], bar: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] }; })()`);
      const wb = win.getBounds(), onScreen = (x, y) => x >= wa.x && x <= wa.x + wa.width && y >= wa.y && y <= wa.y + wa.height;
      const inside = [card.card, card.bar].every((q) => onScreen(wb.x + q[0], wb.y + q[1]) && onScreen(wb.x + q[2], wb.y + q[3]));
      await js(`__vulqenTest.card(null)`); await wait(300);
      await js(`__vulqenTest.bar(false)`);
      if (size === 96 && c === "br") await film("close-" + name, 1100, 60); else await wait(1200);
      r.corners[name] = { layout: { ...layout }, moved: { dx: M.x - before.x, dy: M.y - before.y }, openMs, arc: st, inside, card: card.card, bar: card.bar };
    }
  }
  ipcMain.emit("settings:set", {}, { size: 96 }); await wait(600);
  resetPosition(); await wait(400);
  const c0 = center(); testCursor = { x: c0.x, y: c0.y }; startDrag();
  for (let i = 0; i < 40; i++) { testCursor = { x: c0.x + (i % 2 ? 4000 : -4000) * Math.sin(i), y: c0.y + (i % 3 ? -3000 : 3000) }; await wait(8); }
  endDrag(); for (let i = 0; i < 300 && phys; i++) await wait(20);
  testCursor = null; r.wildDrag = { M: { ...M }, finite: Number.isFinite(M.x) && Number.isFinite(M.y), inside: (() => { const w = walls(M); return !w.dx && !w.dy; })() };
  resetPosition(); await wait(400);
  r.errors = errors.slice(0, 20);
  fs.writeFileSync(path.join(out, "arc-report.json"), JSON.stringify(r, null, 1));
}

/* ---------- Self-test (VULQEN_SELFTEST=1, captures in VULQEN_SHOTS) ---------- */
async function runSelfTest(first) {
  const out = process.env.VULQEN_SHOTS || path.join(app.getPath("temp"), "vulqen-shots");
  fs.mkdirSync(out, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code, w = win) => w.webContents.executeJavaScript(code);
  const shot = async (name, w = win) => { if (!w || w.isDestroyed()) return; const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(out, name + ".png"), img.toPNG()); };
  const report = { first };
  try {
    if (first) {
      for (let i = 0; i < 60 && !(splash && !splash.isDestroyed() && splash.isVisible()); i++) await wait(50);
      if (splash && !splash.isDestroyed()) { await wait(900); await shot("splash-1", splash); await wait(1300); await shot("splash-2", splash); await wait(1200); await shot("splash-3", splash); }
      // the tour on the desktop
      await new Promise((r) => (mascotReady ? r() : win.once("ready-to-show", r)));
      for (let i = 0; i < 80 && !(await js("__vulqenTest.tourStep()")); i++) await wait(100);
      report.tour = [];
      for (let k = 1; k <= 4; k++) { await wait(k === 2 ? 2600 : 1200); await shot("tour-" + k); report.tour.push(await js("__vulqenTest.tourStep()")); if (k < 4) await js("__vulqenTest.tourNext()"); }
      await js("__vulqenTest.tourNext(true)");   // last step: "Set me up" opens the app on its welcome
      for (let i = 0; i < 120 && !(hub && hub.isVisible()); i++) await wait(100);
      await wait(1500);
      report.tourDone = !!store.tourDone;
      if (hub) { await shot("hub-welcome-1", hub); await js("__hubTest.welcomeNext()", hub); await wait(900); await shot("hub-welcome-2", hub); await js("__hubTest.welcomeNext()", hub); await wait(900); await shot("hub-welcome-3", hub); await js("__hubTest.welcomeNext()", hub); await wait(900); await shot("hub-welcome-4", hub); await js("__hubTest.welcomeNext()", hub); await wait(900); }
    } else {
      await new Promise((r) => (mascotReady ? r() : win.once("ready-to-show", r)));
    }
    await wait(2000);
    if (process.env.VULQEN_ARCTEST) { await arcTest(out, { wait, js, shot }); app.quit(); return; }
    report.start = { bounds: win.getBounds(), MS, layout };
    await shot("mascot-idle");
    for (const s of ["focus", "fait", "colere", "pause"]) { await js(`__vulqenTest.setState("${s}")`); await wait(1400); await shot("state-" + s); }
    await js(`__vulqenTest.setState(null)`);
    // the bar, filmed: big Vulqen so the detachment can be checked frame by frame
    ipcMain.emit("settings:set", {}, { size: 200 }); await wait(1500);
    await shot("zoom-idle");
    for (const s of ["focus", "fait"]) { await js(`__vulqenTest.setState("${s}")`); await wait(1400); await shot("zoom-" + s); }
    await js(`__vulqenTest.setState(null)`); await wait(900);
    const film = async (name, total, step) => { const t0 = Date.now(); let k = 0; while (Date.now() - t0 < total) { await shot(name + "-" + String(k++).padStart(2, "0") + "-" + (Date.now() - t0)); await wait(step); } };
    report.openAt = Date.now(); await js(`__vulqenTest.bar(true)`); await film("open", 1900, 40);
    await wait(500); await shot("zoom-bar-open"); report.barZoom = await js(`__vulqenTest.info()`);
    await js(`__vulqenTest.bar(false)`); await film("close", 1400, 40);
    ipcMain.emit("settings:set", {}, { size: 96 }); await wait(1200);
    await js(`__vulqenTest.bar(true)`); await wait(1800); await shot("bar-open");
    // hover: the pill slides from service to service, each icon moves
    const btns = await js(`[...document.querySelectorAll("#bar [data-act]")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })`);
    for (let k = 0; k < btns.length; k++) { win.webContents.sendInputEvent({ type: "mouseMove", x: btns[k][0], y: btns[k][1] }); await wait(110); await shot("hover-" + k + "a"); await wait(260); await shot("hover-" + k + "b"); }
    win.webContents.sendInputEvent({ type: "mouseMove", x: 2, y: 2 }); await wait(300);
    // a click somewhere else on the screen (the window loses focus) must leave the bar open...
    win.blur(); win.webContents.send("blur"); await wait(600);
    report.afterBlur = await js(`__vulqenTest.info().bar ? "open" : "closed"`);
    // ...a click right beside her closes it
    report.besideClick = await js(`(() => { const r = document.getElementById("mascot").getBoundingClientRect(), left = document.getElementById("root").classList.contains("h-left"); const x = left ? r.right + 8 : r.left - 8, y = r.top + r.height * 0.6; document.elementFromPoint(x, y).dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, bubbles: true })); return 1; })()`);
    await wait(1400); report.afterBeside = await js(`__vulqenTest.info().bar ? "open" : "closed"`);
    await wait(300); report.closed = await js(`__vulqenTest.info()`);
    await js(`__vulqenTest.bar(true)`); await wait(1300);
    report.bar = await js(`__vulqenTest.info()`);
    await js(`__vulqenTest.card("tasks")`); await wait(800); await shot("card-tasks");
    report.check = await js(`__vulqenTest.check(0)`); await wait(700);
    await js(`__vulqenTest.card("focus")`); await wait(800); await shot("card-focus");
    report.focus = await js(`__vulqenTest.focus()`); await wait(1200); await shot("focus-running");
    await js(`__vulqenTest.bar(false)`); await wait(500);
    report.distraction = await js(`__vulqenTest.distraction()`); await wait(900); await shot("distraction");
    if (fx) { await wait(1500); report.fx = { visible: fx.isVisible() }; await shot("fx-stuck", fx); report.calm = await js(`__vulqenTest.calm()`); await wait(3000); report.fxAfter = { visible: fx.isVisible() }; }
    await js(`__vulqenTest.stop()`); await wait(400);
    // drag: hold her, move fast to the left, release: she must trail, lean, fly on and stop inside the screen
    const c0 = center(); testCursor = { x: c0.x, y: c0.y };
    startDrag(); report.drag = { start: { ...M } };
    for (let i = 0; i < 14; i++) { testCursor = { x: c0.x - i * 28, y: c0.y - i * 9 }; await wait(16); }
    await shot("drag-held"); report.drag.held = { ...M, cursor: { ...testCursor } };
    for (let i = 14; i < 20; i++) { testCursor = { x: c0.x - i * 28, y: c0.y - i * 9 }; await wait(16); }
    endDrag(); report.drag.vel = { ...phys.vel };
    await wait(120); await shot("drag-flying");
    for (let i = 0; i < 200 && phys; i++) await wait(20);
    report.drag.end = { ...M, settled: !phys, inside: (() => { const s = walls(M); return !s.dx && !s.dy; })() };
    testCursor = null;
    await wait(800); await shot("drag-landed");
    // throw her hard into the right edge: bounce
    const c1 = center(); testCursor = { x: c1.x, y: c1.y }; startDrag();
    for (let i = 0; i < 8; i++) { testCursor = { x: c1.x + i * 60, y: c1.y }; await wait(16); }
    endDrag(); const imp = []; const onM = (_e, ch) => {}; void onM;
    for (let i = 0; i < 200 && phys; i++) { if (phys && phys.vel.x < 0) imp.push(true); await wait(20); }
    report.bounce = { bounced: imp.length > 0, end: { ...M } }; testCursor = null;
    // size
    ipcMain.emit("settings:set", {}, { size: 160 }); await wait(1200); await shot("size-160"); report.size160 = { bounds: win.getBounds(), MS };
    ipcMain.emit("settings:set", {}, { size: 96 }); await wait(800);
    resetPosition(); await wait(600);
    report.triple = await js(`__vulqenTest.triple()`); await wait(1200); report.sleep = { sleeping, bounds: win.getBounds() }; await shot("sleep-dot");
    wake(); await wait(1200);
    // the app
    openHub("home"); for (let i = 0; i < 80 && !(hub && hubReady); i++) await wait(100);
    await wait(2200);
    for (const v of ["home", "focus", "tasks", "vulqen", "behavior", "phone"]) { await js(`__hubTest.go("${v}")`, hub); await wait(1600); await shot("hub-" + v, hub); }
    report.hub = await js(`__hubTest.info()`, hub);
    if (process.env.VULQEN_SYNCTEST) { await js(`__hubTest.go("phone"); document.getElementById("sync-on").click(); 1`, hub); for (let i = 0; i < 60 && !(store.sync && store.sync.lastSync); i++) await wait(200); await wait(1200); await shot("hub-phone-qr", hub); report.sync = syncInfo(); }
    await js(`__hubTest.dial(50)`, hub); await wait(600); report.dial = { focusMin: store.focusMin };
    await js(`__hubTest.go("focus")`, hub); await wait(900); await shot("hub-focus-50", hub);
    await js(`__hubTest.go("vulqen")`, hub); await js(`__hubTest.size(140)`, hub); await wait(1200); await shot("hub-vulqen-140", hub); report.sizeFromHub = { MS };
    await js(`__hubTest.size(96)`, hub); await wait(600);
    await js(`__hubTest.dial(25)`, hub); await wait(300);
    if (process.env.VULQEN_TEST07) await selfTest07(report, { wait, js, shot });
    if (process.env.VULQEN_TEST078) await selfTest078(report, { wait, js, shot });
    if (process.env.VULQEN_TEST080) await selfTest080(report, { wait, js, shot });
    if (process.env.VULQEN_TEST083) await selfTest083(report, { wait, js, shot });
    if (process.env.VULQEN_TEST084) await selfTest084(report, { wait, js, shot });
    report.info = await js(`__vulqenTest.info()`);
  } catch (e) { report.error = String(e && e.stack || e); }
  report.errors = errors;
  try { if (agentSrv) report.agentsFinal = agentsStatus(); } catch (_) {}
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
  console.log("VULQEN_REPORT " + JSON.stringify(report));
  app.quit();
}
