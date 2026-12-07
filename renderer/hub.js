(function () {
"use strict";
const api = window.vulqen, T = window.THREE;
const { Vulqen, makeEnv, TINTS } = window.VulqenKit;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], DOWFULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TINT_NAMES = { lavender: "Lavender", mint: "Mint", sky: "Sky", peach: "Peach", rose: "Rose", lilac: "Lilac" };
const SIZE_NAMES = [[80, "Small"], [116, "Medium"], [158, "Large"], [999, "Huge"]];
let SET = {}, FOCUS_MIN = 25, TASKS = [], STATS = { days: [], streak: 0 }, FST = { mode: "repos", end: 0, dur: 1 }, AWAKE = true, view = "home";
const fmt = (sec) => { sec = Math.max(0, Math.ceil(sec)); return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0"); };
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const WEB = api.platform === "web";                 // the same app runs in a browser / on a phone (no desktop mascot there)
document.documentElement.classList.toggle("web", WEB);
const SV = window.VulqenSync || {};
const WEB_URL = SV.WEB || "https://vulqen.web.app", DL_URL = SV.DOWNLOAD || "https://github.com/Dastinio28/vulqen/releases/latest/download/Vulqen-Setup.exe";
let SYNC = { enabled: false };
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 1900); }
async function copy(text, msg) {
  try { if (api.copy) await api.copy(text); else await navigator.clipboard.writeText(text); toast(msg || "Link copied"); }
  catch (_) { toast("Copy failed. Select the link and copy it."); }
}

/* ---------- Live Vulqen (sidebar) and her 1:1 double (Size and look) ---------- */
function stage(canvas, px) {
  const r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.outputEncoding = T.sRGBEncoding; r.setClearColor(0, 0);
  r.debug.checkShaderErrors = false;   // no blocking shader log reads (0.8.1)
  const sc = new T.Scene(); sc.environment = makeEnv(r);
  const cam = new T.PerspectiveCamera(27, 1, 0.1, 50); cam.position.set(0, 0.1, 7.4); cam.lookAt(0, -0.1, 0);
  sc.add(new T.HemisphereLight(0xffffff, 0x7f88c4, 0.3));
  const k = new T.DirectionalLight(0xffffff, 0.55); k.position.set(-2.5, 3.5, 4); sc.add(k);
  const m = new T.DirectionalLight(0xffffff, 0.45); m.position.set(1.5, 2, -4); sc.add(m);
  const v = new Vulqen(); sc.add(v.world);
  const st = { r, sc, cam, v, canvas, px: 0, visible: true,
    setSize(p) { if (p === st.px) return; st.px = p; r.setSize(p, p, false); canvas.style.width = canvas.style.height = p + "px"; } };
  st.setSize(px);
  return st;
}
const hero = stage($("#hubv"), 190);
let dio = null;
const stages = [hero];
let lastT = performance.now(), clockT = 0, lastPointer = 0, hubVis = true, frameQ = 0, frameT = 0;
// 0.8.1: frames on demand. 60 fps while she moves, 30 at rest, 15 when the window is behind another, none when it is hidden.
const moving = (v) => !!v.fid || Math.abs(v.jigV) > 0.25 || Math.abs(v.jig) > 0.004 || v.sur > 0.04;
function frameGap(now) {
  if (now - lastPointer < 1600 || stages.some((s) => s.visible && moving(s.v))) return 16;
  return document.hasFocus() ? 33 : 66;
}
function frame(now) {
  frameQ = 0;
  if (!hubVis || document.hidden) return;
  const dt = Math.min(0.08, (now - lastT) / 1000); lastT = now; clockT += dt;
  if (now - lastPointer > 4000) hero.v.lookT.set(Math.sin(clockT * 0.3) * 0.3, Math.sin(clockT * 0.23) * 0.12);
  heroTimer();
  for (const s of stages) { if (!s.visible) continue; s.v.update(dt, clockT); s.r.render(s.sc, s.cam); }
  queueFrame();
}
function queueFrame(soon) {
  if (frameQ || !hubVis || document.hidden) return;
  const gap = soon ? 0 : frameGap(performance.now());
  if (gap <= 16) { frameQ = requestAnimationFrame(frame); return; }
  frameQ = -1; clearTimeout(frameT); frameT = setTimeout(() => { frameQ = requestAnimationFrame(frame); }, gap - 6);
}
function wakeFrames() { if (frameQ === -1) { clearTimeout(frameT); frameQ = 0; } lastT = Math.max(lastT, performance.now() - 50); queueFrame(true); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) wakeFrames(); });
addEventListener("focus", wakeFrames);
if (api.onVis) api.onVis((on) => { hubVis = !!on; if (on) wakeFrames(); });
queueFrame(true);
function lookAt(st, e) {
  const r = st.canvas.getBoundingClientRect(); if (!r.width) return;
  st.v.lookT.set(clamp((e.clientX - (r.left + r.width / 2)) / 600, -1, 1), clamp(-(e.clientY - (r.top + r.height * 0.47)) / 420, -1, 1));
}
addEventListener("pointermove", (e) => { lastPointer = performance.now(); if (frameQ === -1) wakeFrames(); lookAt(hero, e); if (dio && dio.visible) lookAt(dio, e); });
addEventListener("pointerdown", () => { lastPointer = performance.now(); wakeFrames(); }, true);
addEventListener("keydown", () => { if (frameQ === -1) wakeFrames(); }, true);
$("#hubv").addEventListener("click", () => { hero.v.poke(); say(["That tickles.", "Hi!", "Still here.", "Need a focus?"][Math.floor(Math.random() * 4)]); });

/* her timer shows the dial while you are on Focus, or the live countdown */
function heroTimer() {
  const v = hero.v;
  if (FST.mode !== "repos") { const left = Math.max(0, FST.end - Date.now()); v.timerP = clamp(left / FST.dur, 0, 1); v.timerText = fmt(left / 1000); v.timerWarn = false; }
  else { v.timerP = FOCUS_MIN / 120; v.timerText = fmt(FOCUS_MIN * 60); v.timerWarn = false; }
}
let reactTimer = null;
function baseState() { return FST.mode === "focus" || (FST.mode === "repos" && view === "focus") ? "focus" : FST.mode === "pause" ? "pause" : "repos"; }
function rest() { hero.v.setState(baseState()); if (dio) dio.v.setState("repos"); }
function react(state, ms = 1700) {
  hero.v.setState(state); hero.v.poke();
  clearTimeout(reactTimer); reactTimer = setTimeout(rest, ms);
}
let sayTimer = null;
function say(text) {
  const el = $("#voice");
  el.classList.add("swap");
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { el.textContent = text; el.classList.remove("swap"); }, 180);
}
function idleLine() {
  if (!AWAKE) return "I'm asleep. Wake me below.";
  if (FST.mode === "focus") return "Focus on. I'm watching the door.";
  if (FST.mode === "pause") return "Break time. Breathe.";
  return WEB ? "Hi. Ready when you are." : "Hi. I'm on your desktop.";
}

/* ---------- Navigation ---------- */
function moveInd() {
  const b = $(`.nav [data-view="${view}"]`), ind = $("#nav-ind");
  if (!b) return;
  ind.style.width = b.offsetWidth + "px"; ind.style.height = b.offsetHeight + "px";
  ind.style.transform = "translate(" + b.offsetLeft + "px," + b.offsetTop + "px)";
  if (b.scrollIntoView && getComputedStyle(b.parentElement).overflowX === "auto") b.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
}
const NAV_ORDER = () => $$(".nav [data-view]").map((b) => b.dataset.view);
function go(v) {
  if (v === "wrap") { go("home"); openWrap(); return; }
  const was = view;
  const sec = $(`.view[data-view="${v}"]`);
  if (!sec || (WEB && sec.classList.contains("desk-only"))) v = "home";
  view = v;
  $$(".nav [data-view]").forEach((b) => { const on = b.dataset.view === v; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  const order = NAV_ORDER(); $("#main").dataset.dir = order.indexOf(v) < order.indexOf(was) ? "up" : "down";
  $$(".view").forEach((s) => s.classList.toggle("on", s.dataset.view === v));
  $("#main").scrollTop = 0; if (WEB && window.scrollY > 200) window.scrollTo({ top: 0 });
  moveInd();
  if (v === "vulqen" && !WEB) ensureDio();
  if (dio) dio.visible = v === "vulqen";
  if (v === "home") renderHome(true);
  if (v === "focus" && !WEB) offerClipboard();
  if (!WEB) {
    if (v === "review") loadReview(0);
    if (v === "agents") api.agentsStatus().then(renderAgents);
    if (v === "mail") { paintRemind(); api.mailView().then((x) => renderMail(x)); }
    if (v === "focus" && !SENDERS) api.quietSenders().then((x) => { SENDERS = x || []; renderQuiet(); });
  }
  rest();
  const nb = $(`.nav [data-view="${v}"]`), nr = nb && nb.getBoundingClientRect();
  if (nr && nr.width) { lookAt(hero, { clientX: nr.left + nr.width / 2, clientY: nr.top + nr.height / 2 }); lastPointer = performance.now(); if (was !== v) hero.v.jigV += 1.2; }
  else { hero.v.lookT.set(0.5, -0.1); lastPointer = performance.now() - 2500; }
  wakeFrames();
}
function compileAll(st) {
  const hid = []; st.sc.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } });
  try { st.r.compile(st.sc, st.cam); } catch (_) {}
  for (const o of hid) o.visible = false;
}
if (!WEB) setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { try { compileAll(hero); if (!dio) { ensureDio(); dio.visible = view === "vulqen"; } compileAll(dio); } catch (_) {} }, { timeout: 4000 }), 2500);
$$(".nav [data-view]").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));
document.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); });

/* ---------- Window ---------- */
$("#w-min").addEventListener("click", () => api.winCtl("min"));
$("#w-max").addEventListener("click", () => api.winCtl("max"));
$("#w-close").addEventListener("click", () => api.winCtl("close"));
$("#quit").addEventListener("click", () => api.quit());
$("#awake").addEventListener("click", () => { if (AWAKE) api.sleep(); else api.wake(); });
function renderAwake() {
  const s = $("#awake"); s.setAttribute("aria-checked", String(AWAKE));
  $("#awake-l").textContent = AWAKE ? "Vulqen is awake" : "Vulqen is asleep";
}

/* ---------- Home ---------- */
function greeting() { const h = new Date().getHours(); return h < 5 ? "Working late." : h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."; }
function countUp(el, to, ms = 900) {
  const from = +el.dataset.v || 0; el.dataset.v = to;
  if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (n) => { const p = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(from + (to - from) * e); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function buildTubes() {
  const w = $("#tubes");
  for (let i = 0; i < 7; i++) {
    const t = document.createElement("div"); t.className = "tube";
    t.innerHTML = '<span class="val"></span><div class="glass"><div class="fill"></div></div><span class="lbl"></span>';
    w.append(t);
  }
}
buildTubes();
function renderHome(replay) {
  $("#h-date").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  $("#h-greet").textContent = greeting();
  const TD = todays(), left = TD.filter((t) => !t.done).length, done = TD.length - left;
  let status;
  if (!AWAKE) status = "Vulqen is asleep. Wake her to get your list and the focus timer back on screen.";
  else if (FST.mode === "focus") status = "A focus is running. Vulqen is watching for distractions.";
  else if (FST.mode === "pause") status = "Break time. Vulqen will call you back when it ends.";
  else if (!TD.length) status = "Nothing on today's list yet. Add a task, then start a focus.";
  else if (!left) status = "Everything on today's list is done.";
  else status = left + (left > 1 ? " tasks" : " task") + " left for today.";
  $("#h-status").textContent = status;
  // week
  const days = STATS.days || [], max = Math.max(60, ...days.map((d) => d.focusMin));
  const tubes = $$("#tubes .tube");
  days.forEach((d, i) => {
    const t = tubes[i]; if (!t) return;
    t.classList.toggle("is-today", i === days.length - 1);
    t.querySelector(".lbl").textContent = i === days.length - 1 ? "Today" : DOW[d.dow];
    t.querySelector(".val").textContent = Math.round(d.focusMin) + " min";
    t.title = DOWFULL[d.dow] + ": " + Math.round(d.focusMin) + " min of focus";
    const f = t.querySelector(".fill"), p = d.focusMin / max;
    if (replay) { f.style.transition = "none"; f.style.setProperty("--p", 0); void f.offsetHeight; f.style.transition = ""; f.style.transitionDelay = (i * 70) + "ms"; }
    requestAnimationFrame(() => { f.style.setProperty("--p", p.toFixed(3)); f.style.setProperty("--m", p > 0.04 ? 1 : 0); });
  });
  const total = Math.round(days.reduce((a, d) => a + d.focusMin, 0));
  countUp($("#wk-total"), total);
  const best = days.reduce((a, d) => (d.focusMin > (a ? a.focusMin : 0) ? d : a), null);
  $("#wk-note").textContent = !total ? "No focus yet this week. Start one and watch today's tube fill." : "Best day: " + DOWFULL[best.dow] + ", " + Math.round(best.focusMin) + " min.";
  // today
  countUp($("#h-done"), done); $("#h-total").textContent = TD.length;
  const ring = $("#h-ring");
  if (replay) { ring.style.transition = "none"; ring.style.strokeDashoffset = "314.16"; void ring.offsetWidth; ring.style.transition = ""; }
  requestAnimationFrame(() => { ring.style.strokeDashoffset = String(314.16 * (1 - (TD.length ? done / TD.length : 0))); });
  const td = days[days.length - 1] || { sessions: 0, tasksDone: 0 };
  countUp($("#h-streak"), STATS.streak || 0); $("#h-streak-u").textContent = (STATS.streak === 1 ? "day" : "days") + " in a row";
  countUp($("#h-sessions"), td.sessions); countUp($("#h-checked"), td.tasksDone);
  const nl = $("#nav-left"); nl.textContent = left; nl.hidden = !left;
  renderNext(false);
  if (!WEB && view === "home") loadDay();
}

/* ---------- Focus: quick start, dial, presets, breaks ---------- */
const DIAL = { c: 170, r: 124 }, CIRC = 2 * Math.PI * DIAL.r;
(function buildDial() {
  const g = $("#dial-ticks"), NS = "http://www.w3.org/2000/svg";
  for (let m = 5; m <= 120; m += 5) {
    const a = m / 120 * Math.PI * 2, major = m % 30 === 0, r1 = major ? 140 : 143, r2 = 150;
    const l = document.createElementNS(NS, "line");
    l.setAttribute("x1", DIAL.c + r1 * Math.sin(a)); l.setAttribute("y1", DIAL.c - r1 * Math.cos(a));
    l.setAttribute("x2", DIAL.c + r2 * Math.sin(a)); l.setAttribute("y2", DIAL.c - r2 * Math.cos(a));
    l.setAttribute("class", "tick" + (major ? " major" : "")); g.append(l);
    if (major) { const t = document.createElementNS(NS, "text"); t.setAttribute("x", DIAL.c + 163 * Math.sin(a)); t.setAttribute("y", DIAL.c - 163 * Math.cos(a)); t.setAttribute("class", "tick-l"); t.textContent = m; g.append(t); }
  }
  const arc = $("#dial-arc"); arc.style.strokeDasharray = CIRC.toFixed(2);
})();
function renderDial() {
  const m = FOCUS_MIN, a = m / 120 * Math.PI * 2;
  $("#dial-arc").style.strokeDashoffset = (CIRC * (1 - m / 120)).toFixed(2);
  $("#dial-knob").style.transform = "translate(" + (DIAL.c + DIAL.r * Math.sin(a)).toFixed(1) + "px," + (DIAL.c - DIAL.r * Math.cos(a)).toFixed(1) + "px)";
  $("#dial-v").textContent = m;
  $("#dial").setAttribute("aria-valuenow", m); $("#dial").setAttribute("aria-valuetext", m + " minutes");
  $$("#presets [data-min], #w-presets [data-min]").forEach((b) => b.classList.toggle("on", +b.dataset.min === m));
  $$("#quick-chips [data-min]").forEach((b) => b.classList.toggle("on", +b.dataset.min === m));
  $("#quick-start").textContent = $("#f-start").textContent = "Start a " + m + "-min focus";
  $("#f-ends").textContent = "Ends at " + hhmm(Date.now() + m * 60000) + " if you start now.";
  renderNext(false); chainNote();
}
let sendFocusT = null;
function setFocus(m, from) {
  m = clamp(Math.round(m / 5) * 5, 5, 120);
  if (m === FOCUS_MIN && from !== "init") return;
  FOCUS_MIN = m; renderDial();
  if (from === "user") { hero.v.jigV += 2; clearTimeout(sendFocusT); sendFocusT = setTimeout(() => api.saveSetting("focusMin", m), 120); }
}
(function dialInput() {
  const dial = $("#dial"); let drag = false, prev = FOCUS_MIN;
  const fromPointer = (e) => {
    const r = $("#dial-svg").getBoundingClientRect();
    let a = Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180 / Math.PI;
    if (a < 0) a += 360;
    let m = Math.round(a / 360 * 24) * 5;
    if (m === 0) m = prev > 60 ? 120 : 5;
    if (prev >= 100 && m <= 20) m = 120;
    if (prev <= 20 && m >= 100) m = 5;
    prev = clamp(m, 5, 120); setFocus(prev, "user");
  };
  dial.addEventListener("pointerdown", (e) => { drag = true; prev = FOCUS_MIN; dial.classList.add("drag"); dial.setPointerCapture(e.pointerId); fromPointer(e); });
  dial.addEventListener("pointermove", (e) => { if (drag) fromPointer(e); });
  const end = () => { if (!drag) return; drag = false; dial.classList.remove("drag"); say(FOCUS_MIN >= 60 ? FOCUS_MIN + " minutes. Big one." : FOCUS_MIN + " minutes. Got it."); };
  dial.addEventListener("pointerup", end); dial.addEventListener("lostpointercapture", end);
  dial.addEventListener("keydown", (e) => {
    const k = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5, PageUp: 15, PageDown: -15 }[e.key];
    if (k) { e.preventDefault(); setFocus(FOCUS_MIN + k, "user"); }
    else if (e.key === "Home") { e.preventDefault(); setFocus(5, "user"); }
    else if (e.key === "End") { e.preventDefault(); setFocus(120, "user"); }
  });
})();
$$("#presets [data-min], #quick-chips [data-min], #w-presets [data-min]").forEach((b) => b.addEventListener("click", () => setFocus(+b.dataset.min, "user")));
function startFocus() { api.focusStart(FOCUS_MIN); react("focus", 900); say(FOCUS_MIN + " minutes. I'll guard the door."); }
$("#quick-start").addEventListener("click", startFocus);
$("#f-start").addEventListener("click", startFocus);
$("#now-stop").addEventListener("click", () => api.focusStop());
$("#f-stop").addEventListener("click", () => api.focusStop());
function renderRun() {
  const on = FST.mode !== "repos";
  for (const [idle, run, clock, prog, stop] of [["#now-idle", "#now-run", "#now-clock", "#now-prog", "#now-stop"], ["#f-idle", "#f-run", "#f-clock", "#f-prog", "#f-stop"]]) {
    $(idle).hidden = on; $(run).hidden = !on;
    if (on) {
      const left = Math.max(0, FST.end - Date.now());
      $(clock).textContent = fmt(left / 1000);
      $(prog).style.transform = "scaleX(" + clamp(1 - left / FST.dur, 0, 1).toFixed(4) + ")";
      $(prog).parentElement.classList.toggle("pause", FST.mode === "pause");
      $(stop).textContent = FST.mode === "pause" ? "Skip the break" : "Stop the focus";
    }
  }
  const ch = FST.chain && FST.chain[1] > 1 ? FST.chain : null;
  $("#now-title").textContent = FST.mode === "pause" ? (ch && ch[2] ? "Break · then " + (ch[0] + 1) + " of " + ch[1] : "Break") : ch && FST.mode === "focus" ? "Focus " + ch[0] + " of " + ch[1] : "Focus now";
  if (WEB) document.title = on ? fmt(Math.max(0, FST.end - Date.now()) / 1000) + " · " + (FST.mode === "pause" ? "Break" : "Focus") + " · Vulqen" : "Vulqen";
}
setInterval(() => { if (FST.mode !== "repos") renderRun(); else if (view === "focus") $("#f-ends").textContent = "Ends at " + hhmm(Date.now() + FOCUS_MIN * 60000) + " if you start now."; }, 1000);

/* ---------- Segmented controls and switches bound to settings ---------- */
const LINES = {
  watch: ["I'll keep an eye on window titles.", "No more watching."],
  throwing: ["Paper balls ready.", "I'll just frown, then."],
  watchAlways: ["Even outside a focus, then.", "Only during a focus."],
  confetti: ["Confetti is back!", "Quiet celebrations."],
  bubbles: ["I'll talk again.", "I'll keep quiet."],
  eyesFollow: ["Eyes on your cursor.", "I'll look around on my own."],
  idleLife: ["I'll stretch now and then.", "I'll sit still."],
  onTop: ["I'll stay above your windows.", "Windows can cover me now."],
  autoBreak: ["Breaks start on their own.", "I'll ask before a break."],
  autostart: ["See you at every sign-in.", "Start me from the shortcut."],
  block: ["I'll ask before a distracting site opens.", "I'll just watch, then."],
  activeBreaks: ["I'll stretch with you on breaks.", "Breaks are all yours."],
  hideInShares: ["Hidden when you share your screen.", "Visible in screen shares now."],
  agentBubbles: ["I'll tell you when an agent needs you.", "Agents stay on the ring, no bubbles."],
  agentPerms: ["Answer Claude Code right from me.", "Claude Code asks in its own window."],
  agentToast: ["Away or closed, Windows tells you.", "No Windows notifications, then."],
  quiet: ["Those apps go quiet during a focus.", "Notifications stay on during a focus."]
};
const isLocked = (k) => { const L = SET.locked || {}; return (k === "block" && L.block) || (k === "hideInShares" && L.hideInShares); };
function setSetting(k, val) {
  if (isLocked(k)) { say("Your team keeps this on."); return; }
  SET[k] = val; api.setSettings({ [k]: val });
  if (LINES[k]) say(LINES[k][val ? 0 : 1]);
  if (k === "throwing" || k === "watch") react(val ? "colere" : "repos", 1500);
  else if (k === "confetti" && val) { hero.v.burst(true); react("fait", 1500); }
  else if (k === "idleLife" && val) hero.v.fidget("stretch");
  else if (k === "eyesFollow") hero.v.fidget("look");
  else react(val ? "fait" : "repos", 1300);
  const card = document.querySelector(`.feat[data-k="${k}"]`);
  if (card) { card.classList.add("bump"); setTimeout(() => card.classList.remove("bump"), 380); }
  syncControls();
}
$$(".switch[data-set]").forEach((s) => s.addEventListener("click", () => setSetting(s.dataset.set, !SET[s.dataset.set])));
let AUTOSTART = false;
$("#autostart").addEventListener("click", () => { AUTOSTART = !AUTOSTART; api.setAutostart(AUTOSTART); say(LINES.autostart[AUTOSTART ? 0 : 1]); react(AUTOSTART ? "fait" : "repos", 1300); syncControls(); });
function bindSeg(sel, k) {
  $$(sel + " [data-v]").forEach((b) => b.addEventListener("click", () => {
    SET[k] = +b.dataset.v; api.setSettings({ [k]: SET[k] }); syncControls(); hero.v.poke();
    say(k === "breakMin" ? SET[k] + "-minute breaks." : "After " + SET[k] + " minutes, then.");
  }));
}
bindSeg("#seg-break", "breakMin"); bindSeg("#seg-grace", "graceMin");
function syncControls() {
  $$(".switch[data-set]").forEach((s) => { s.setAttribute("aria-checked", String(!!SET[s.dataset.set])); const lk = isLocked(s.dataset.set); s.disabled = !!lk; s.title = lk ? "Set by your team" : ""; });
  $("#autostart").setAttribute("aria-checked", String(AUTOSTART));
  $$(".feat").forEach((f) => { const k = f.dataset.k; f.classList.toggle("off", k === "autostart" ? !AUTOSTART : !SET[k]); });
  for (const [sel, k] of [["#seg-break", "breakMin"], ["#seg-grace", "graceMin"]]) $$(sel + " [data-v]").forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.v === SET[k])));
  $$("#swatches .sw").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.tint === SET.tint)));
  sync080();
  renderSize(SET.size, true);
  renderSites();
  if (!WEB) { renderQuiet(); renderMusic(); }
}

/* ---------- Size: slider, presets, and a handle on her 1:1 double ---------- */
function ensureDio() {
  if (dio) return;
  dio = stage($("#dv"), SET.size || 96); stages.push(dio);
  dio.v.setTint(TINTS[SET.tint] || TINTS.lavender); dio.v.life = SET.idleLife !== false;
  renderSize(SET.size, true);
  const dv = $("#d-vulqen"); let start = null;
  const down = (e) => { start = { x: e.clientX, y: e.clientY, s: SET.size }; dv.classList.add("drag"); e.target.setPointerCapture(e.pointerId); e.preventDefault(); };
  const move = (e) => { if (!start) return; const d = ((start.x - e.clientX) + (start.y - e.clientY)) / 1.4; setSize(start.s + d, "drag"); };
  const up = () => { if (!start) return; start = null; dv.classList.remove("drag"); setSize(SET.size, "commit"); };
  for (const el of [$("#d-grip"), $("#dv")]) { el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("lostpointercapture", up); }
  $("#d-grip").addEventListener("keydown", (e) => { const k = { ArrowUp: 4, ArrowRight: 4, ArrowDown: -4, ArrowLeft: -4 }[e.key]; if (k) { e.preventDefault(); setSize(SET.size + k, "commit"); } });
}
function sizeName(px) { return SIZE_NAMES.find(([lim]) => px <= lim)[1]; }
function renderSize(px, quiet) {
  px = px || 96;
  for (const [inp, out] of [["#size", "#size-v"], ["#w-size", "#w-size-v"]]) {
    const i = $(inp); i.value = px; i.style.setProperty("--fill", ((px - 64) / (200 - 64) * 100).toFixed(1) + "%");
    $(out).textContent = px + " px";
  }
  $$("#size-chips .chip, #w-size-chips .chip").forEach((c) => c.classList.toggle("on", +c.dataset.size === px));
  const dv = $("#d-vulqen"); dv.style.width = dv.style.height = px + "px";
  $("#d-size").textContent = px + " px · " + sizeName(px);
  const note = $(".d-note"); note.style.right = (14 + px + 22) + "px"; note.style.bottom = (52 + px * 0.5) + "px";
  if (dio) dio.setSize(px);
  if (!quiet) hero.v.jigV += 1.5;
}
let sizeSendT = 0, sizeTimer = null, stretchAt = 0;
function setSize(px, how) {
  px = clamp(Math.round(px / 4) * 4, 64, 200);
  const changed = px !== SET.size;
  SET.size = px; renderSize(px);
  const now = performance.now();
  if (changed && now - stretchAt > 1600) { stretchAt = now; hero.v.fidget("stretch"); if (dio) dio.v.fidget("stretch"); }
  clearTimeout(sizeTimer);
  if (how === "commit" || now - sizeSendT > 110) { sizeSendT = now; api.setSettings({ size: px }); }
  else sizeTimer = setTimeout(() => { sizeSendT = performance.now(); api.setSettings({ size: px }); }, 120);
  if (how === "commit") say(sizeName(px) + ". " + px + " pixels.");
}
for (const id of ["#size", "#w-size"]) {
  $(id).addEventListener("input", (e) => setSize(+e.target.value, "drag"));
  $(id).addEventListener("change", (e) => setSize(+e.target.value, "commit"));
}
$$("#size-chips .chip, #w-size-chips .chip").forEach((c) => c.addEventListener("click", () => setSize(+c.dataset.size, "commit")));

/* ---------- Glass color ---------- */
(function buildSwatches() {
  const w = $("#swatches");
  for (const k of Object.keys(TINTS)) {
    const b = document.createElement("button"); b.type = "button"; b.className = "sw"; b.dataset.tint = k; b.setAttribute("role", "radio");
    b.style.setProperty("--c", TINTS[k]); b.innerHTML = "<i></i>" + TINT_NAMES[k];
    b.addEventListener("click", () => {
      SET.tint = k; api.setSettings({ tint: k }); hero.v.setTint(TINTS[k]); if (dio) dio.v.setTint(TINTS[k]);
      react("fait", 1400); say(TINT_NAMES[k] + " glass. Nice."); syncControls();
    });
    w.append(b);
  }
})();

/* ---------- Tasks (same list as on the desktop) ---------- */
function pushTasks() { api.setTasks(TASKS); renderHome(false); }
const GRIP = '<svg viewBox="0 0 10 16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></g></svg>';
const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const todayKey = () => dayOf(new Date());
const tomorrowKey = () => { const d = new Date(); d.setDate(d.getDate() + 1); return dayOf(d); };
const isToday = (t) => !t.day || t.day <= todayKey();
const todays = () => TASKS.filter(isToday);
const dayName = (k) => { if (k === tomorrowKey()) return "Tomorrow"; const d = new Date(k + "T12:00:00"); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };
/* move a task before or after another one, in the whole list (the order is the list's order everywhere) */
function moveTask(id, target, after) {
  const a = TASKS.findIndex((t) => String(t.id) === String(id)); if (a < 0) return false;
  const [t] = TASKS.splice(a, 1);
  let b = TASKS.findIndex((x) => String(x.id) === String(target));
  if (b < 0) { TASKS.splice(a, 0, t); return false; }
  TASKS.splice(after ? b + 1 : b, 0, t);
  return true;
}
function topLine() {
  const top = todays().filter((t) => !t.done).slice(0, 3);
  return top.length ? "Top " + top.length + ": " + top.map((t) => t.text.length > 22 ? t.text.slice(0, 21) + "…" : t.text).join(", ") + "." : "Nothing left on top.";
}
function renderTasks() {
  const ul = $("#t-list"); ul.textContent = "";
  const TD = todays(), later = TASKS.filter((t) => !isToday(t)), undone = TD.filter((t) => !t.done).length;
  if (!TD.length) { const li = document.createElement("li"); li.className = "t-empty"; li.textContent = later.length ? "Nothing left for today." : "Nothing on today's list. Type a task above and press Enter."; ul.append(li); }
  let rank = 0, sep = false;
  TD.forEach((t) => {
    if (!t.done && rank === 3 && !sep && undone > 3) { const s = document.createElement("li"); s.className = "t-sep"; s.setAttribute("aria-hidden", "true"); s.textContent = "Later"; ul.append(s); sep = true; }
    const li = document.createElement("li"); li.className = "trow" + (t.done ? " done" : ""); li.dataset.id = String(t.id);
    const grip = document.createElement("button"); grip.type = "button"; grip.className = "tgrip"; grip.innerHTML = GRIP;
    grip.setAttribute("aria-label", "Move “" + t.text + "”. Arrow keys move it."); grip.title = "Drag to change the order";
    li.append(grip);
    if (!t.done && rank < 3) { li.classList.add("top"); const n = document.createElement("span"); n.className = "tn"; n.textContent = rank + 1; n.title = "Top 3 today"; li.append(n); }
    if (!t.done) rank++;
    const cb = document.createElement("button"); cb.type = "button"; cb.className = "tcheck"; cb.setAttribute("role", "checkbox"); cb.setAttribute("aria-checked", String(t.done)); cb.setAttribute("aria-label", t.text);
    cb.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.4l2.6 2.5L11 4.3"/></svg>';
    cb.addEventListener("click", () => {
      t.done = !t.done; li.classList.toggle("done", t.done); cb.setAttribute("aria-checked", String(t.done)); pushTasks(); countTasks();
      if (t.done) { const left = todays().filter((x) => !x.done).length; react("fait", 1800); if (!left) hero.v.burst(true); say(left ? "Checked! " + left + " to go." : "All done. Nice work!"); }
      if (!t.done || li.classList.contains("top")) setTimeout(renderTasks, 420);
    });
    const sp = document.createElement("span"); sp.className = "ttext"; sp.textContent = t.text;
    if (t.src) {
      const tag = document.createElement(t.url && !WEB ? "a" : "em"); tag.className = "src"; tag.textContent = t.src;
      if (t.url && !WEB) { tag.href = "#"; tag.title = "Open it"; tag.addEventListener("click", (e) => { e.preventDefault(); api.openUrl(t.url); }); }
      sp.prepend(tag);
    }
    const del = document.createElement("button"); del.type = "button"; del.className = "tdel"; del.setAttribute("aria-label", "Delete “" + t.text + "”");
    del.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    del.addEventListener("click", () => { TASKS = TASKS.filter((x) => x !== t); pushTasks(); renderTasks(); });
    li.append(cb, sp, del); ul.append(li);
  });
  const det = $("#t-later"); det.hidden = !later.length;
  $("#t-later-s").textContent = (later.every((t) => t.day === tomorrowKey()) ? "Tomorrow" : "Tomorrow and later") + " · " + later.length;
  const ll = $("#t-later-list"); ll.textContent = "";
  later.forEach((t) => {
    const li = document.createElement("li"), sp = document.createElement("span"), em = document.createElement("small"), b = document.createElement("button");
    sp.textContent = t.text; em.textContent = dayName(t.day); em.className = "fine";
    b.type = "button"; b.className = "btn ghost"; b.textContent = "Today"; b.setAttribute("aria-label", "Back to today: " + t.text);
    b.addEventListener("click", () => { delete t.day; pushTasks(); renderTasks(); hero.v.poke(); say("Back on today's list."); });
    li.append(sp, em, b); ll.append(li);
  });
  countTasks();
}
/* T2: drag by the grip (or arrow keys on it) to change the order; the first three left are the Top 3 */
(function taskDrag() {
  const ul = $("#t-list");
  let d = null;
  ul.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".tgrip"); if (!g || e.button !== 0) return;
    const li = g.closest(".trow"), rows = $$(".trow", ul);
    d = { li, rows, i0: rows.indexOf(li), to: rows.indexOf(li), y0: e.clientY, rc: rows.map((r) => r.getBoundingClientRect()) };
    li.classList.add("drag"); ul.classList.add("dragging"); g.setPointerCapture(e.pointerId); e.preventDefault();
  });
  ul.addEventListener("pointermove", (e) => {
    if (!d) return;
    const dy = e.clientY - d.y0, h = d.rc[d.i0].height, c = d.rc[d.i0].top + h / 2 + dy;
    d.li.style.transform = "translateY(" + dy + "px)";
    d.to = d.rows.reduce((n, r, j) => n + (j !== d.i0 && d.rc[j].top + d.rc[j].height / 2 < c ? 1 : 0), 0);
    d.rows.forEach((r, j) => {
      if (j === d.i0) return;
      const sh = d.i0 < d.to && j > d.i0 && j <= d.to ? -h : d.i0 > d.to && j >= d.to && j < d.i0 ? h : 0;
      r.style.transform = sh ? "translateY(" + sh + "px)" : "";
    });
  });
  const end = () => {
    if (!d) return;
    const { rows, i0, to } = d; d = null;
    rows.forEach((r) => { r.style.transform = ""; r.classList.remove("drag"); }); ul.classList.remove("dragging");
    if (to !== i0 && moveTask(rows[i0].dataset.id, rows[to].dataset.id, to > i0)) { pushTasks(); renderTasks(); hero.v.poke(); say(topLine()); }
  };
  ul.addEventListener("pointerup", end); ul.addEventListener("pointercancel", end); ul.addEventListener("lostpointercapture", end);
  ul.addEventListener("keydown", (e) => {
    const g = e.target.closest(".tgrip"); if (!g || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const rows = $$(".trow", ul), i = rows.indexOf(g.closest(".trow")), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (j < 0 || j >= rows.length) return;
    const id = rows[i].dataset.id;
    if (moveTask(id, rows[j].dataset.id, j > i)) { pushTasks(); renderTasks(); say(topLine()); const ng = $(`.trow[data-id="${CSS.escape(id)}"] .tgrip`, ul); if (ng) ng.focus(); }
  });
})();
function countTasks() {
  const TD = todays(), done = TD.filter((t) => t.done).length;
  $("#t-count").textContent = done + " of " + TD.length + " done";
  $("#t-clear").disabled = !done;
}
$("#t-add").addEventListener("submit", (e) => {
  e.preventDefault();
  const i = $("#t-new"), text = i.value.trim(); if (!text) return;
  TASKS.push({ id: Date.now() + Math.random(), text, done: false }); i.value = "";
  pushTasks(); renderTasks(); hero.v.poke(); say("Added. " + TASKS.filter((t) => !t.done).length + " on the list.");
  const ul = $("#t-list"); ul.scrollTop = ul.scrollHeight;
});
$("#t-clear").addEventListener("click", () => { const n = todays().filter((t) => t.done).length; TASKS = TASKS.filter((t) => !(t.done && isToday(t))); pushTasks(); renderTasks(); say(n + (n > 1 ? " tasks" : " task") + " cleared."); });

/* ---------- Distracting sites ---------- */
function renderSites() {
  const ul = $("#sites"), sites = SET.sites || [], locked = (SET.locked && SET.locked.sites) || [];
  if (ul.dataset.sig === sites.join("|") + "#" + locked.join("|")) return;
  ul.dataset.sig = sites.join("|") + "#" + locked.join("|"); ul.textContent = "";
  sites.forEach((s) => {
    const li = document.createElement("li"); li.textContent = s;
    if (locked.includes(s)) { li.title = "Blocked for your whole team"; li.classList.add("team"); ul.append(li); return; }
    const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", "Remove " + s);
    x.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    x.addEventListener("click", () => { SET.sites = (SET.sites || []).filter((k) => k !== s); api.setSettings({ sites: SET.sites.filter((k) => !locked.includes(k)) }); renderSites(); say("Removed " + s + "."); });
    li.append(x); ul.append(li);
  });
}
$("#site-add").addEventListener("submit", (e) => {
  e.preventDefault();
  const i = $("#site-new"), s = i.value.trim().toLowerCase(); if (!s) return;
  if (!(SET.sites || []).includes(s)) { SET.sites = [...(SET.sites || []), s]; const lk = (SET.locked && SET.locked.sites) || []; api.setSettings({ sites: SET.sites.filter((k) => !lk.includes(k)) }); renderSites(); react("colere", 1200); say("Watching for " + s + "."); }
  i.value = "";
});

/* ---------- First launch ---------- */
let wStep = 0;
const wSteps = () => $$(".w-step").filter((st) => !(WEB && st.classList.contains("desk-only")));
function renderWelcome() {
  const steps = wSteps(), n = steps.length, dots = $("#w-dots");
  if (dots.children.length !== n) dots.innerHTML = "<i></i>".repeat(n);
  steps.forEach((st, i) => { const d = $(".date", st); if (d) d.textContent = "Step " + (i + 1) + " of " + n; st.setAttribute("aria-hidden", String(i !== wStep)); });
  $("#w-track").style.transform = "translateX(" + (-100 * wStep) + "%)";
  $$("#w-dots i").forEach((d, i) => d.classList.toggle("on", i === wStep));
  $("#w-back").style.visibility = wStep ? "visible" : "hidden";
  $("#w-next").textContent = wStep === n - 1 ? "Start using Vulqen" : "Next";
}
let MODE = "individual", joining = false;
$$(".mode").forEach((b) => b.addEventListener("click", () => {
  MODE = b.dataset.mode;
  $$(".mode").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  $("#w-team").hidden = MODE !== "team"; $("#w-err").textContent = "";
  if (MODE === "team") setTimeout(() => $("#w-code").focus(), 60);
  hero.v.poke(); say(MODE === "team" ? "Type the code your admin gave you." : "Just you and me, then.");
}));
async function welcomeNext() {
  const steps = wSteps();
  if (!WEB && steps[wStep] && steps[wStep].classList.contains("w-mode")) {
    if (MODE === "team") {
      const code = $("#w-code").value.trim();
      if (!code) { $("#w-err").textContent = "Type the team code from your admin, or choose Individual."; return; }
      if (joining) return; joining = true; $("#w-next").disabled = true; $("#w-err").textContent = "";
      const r = await api.teamJoin(code).catch(() => ({ ok: false, error: "Can't reach Vulqen's servers right now." }));
      joining = false; $("#w-next").disabled = false;
      if (!r.ok) { $("#w-err").textContent = r.error; react("colere", 1200); return; }
      renderTeam(r.team); toast("You joined " + r.team.name);
    } else api.setMode("individual");
  }
  if (wStep < steps.length - 1) { wStep++; renderWelcome(); hero.v.poke(); const nx = steps[wStep]; say(nx.querySelector("#w-size") ? "Make me as big as you like." : nx.querySelector("#w-presets") ? "How long can you focus?" : "Hi, I'm Vulqen!"); return; }
  const w = $("#welcome"); w.classList.add("out");
  setTimeout(() => { w.hidden = true; w.classList.remove("out"); }, 350);
  api.welcomeDone(); hero.v.wave(); say("Let's get to work.");
}
$("#w-next").addEventListener("click", welcomeNext);
$("#w-back").addEventListener("click", () => { if (wStep) { wStep--; renderWelcome(); } });
function showWelcome() { wStep = 0; renderWelcome(); $("#welcome").hidden = false; setTimeout(() => { hero.v.wave(); say("Hi, I'm Vulqen!"); }, 700); }

/* ---------- Phone and sharing (PC) / link with the PC (web) ---------- */
function ago(ms) { if (!ms) return "not yet"; const s = Math.round((Date.now() - ms) / 1000); return s < 45 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) === 1 ? "yesterday" : Math.round(s / 86400) + " days ago"; }
let qrFor = null, syncSeen = false;
function renderSync(info) {
  const was = !!SYNC.enabled;
  SYNC = info || SYNC;
  if (WEB && info && !was && SYNC.enabled && syncSeen) { toast("Linked to Vulqen on your PC"); say("Linked to your PC!"); hero.v.wave(); }
  syncSeen = true;
  if (!WEB) {
    $("#sync-off").hidden = !!SYNC.enabled; $("#sync-onv").hidden = !SYNC.enabled;
    if (SYNC.enabled && SYNC.link && qrFor !== SYNC.link && window.qrcode) {
      const q = window.qrcode(0, "M"); q.addData(SYNC.link); q.make();
      $("#qr").innerHTML = q.createSvgTag({ cellSize: 6, margin: 3, scalable: true }); qrFor = SYNC.link;
    }
    $("#sync-status").textContent = SYNC.error ? "Can't reach the internet right now. Vulqen will try again." : "Last sync " + ago(SYNC.last) + ".";
  } else {
    const on = !!SYNC.enabled;
    $("#link-title").textContent = on ? "Linked to your PC" : "Your PC";
    $("#link-text").textContent = on ? (SYNC.error ? "Linked to Vulqen on your PC. Offline for now: changes will sync when you're back online." : "Tasks, focus and your week stay in sync with Vulqen on your PC. Last sync " + ago(SYNC.last) + ".")
      : "Have Vulqen on Windows? Open her app, go to Phone and sharing, then scan the code with this phone. Your tasks and focus will follow you.";
    $("#link-off").hidden = !on;
  }
}
if (!WEB) {
  $("#sync-on").addEventListener("click", async () => { $("#sync-on").disabled = true; try { renderSync(await api.syncEnable()); react("fait", 1500); say("Scan me with your phone."); } finally { $("#sync-on").disabled = false; } });
  $("#sync-stop").addEventListener("click", () => { api.syncDisable(); say("Your phone stays as it is. I stopped syncing."); });
  $("#sync-copy").addEventListener("click", () => SYNC.link && copy(SYNC.link, "Phone link copied. Open it on your phone."));
  $("#share-copy").addEventListener("click", () => copy(WEB_URL));
  $("#dl-copy").addEventListener("click", () => copy(DL_URL, "Download link copied"));
  $("#web-open").addEventListener("click", () => api.openUrl(WEB_URL));
  $("#share-url").addEventListener("focus", (e) => e.target.select());
  setInterval(() => { if (view === "phone") renderSync(); }, 20000);
} else {
  $("#link-off").addEventListener("click", () => { api.syncUnlink(); say("Unlinked. Your list stays on this phone."); });
}

/* ---------- Live updates ---------- */
api.onSync && api.onSync(renderSync);
function renderUpdate(u) {
  const row = $("#update-row"); if (!u || !row) return;
  const ready = u.status === "ready", dl = u.status === "downloading";
  row.hidden = !(ready || dl);
  $("#update-l").textContent = ready ? "Vulqen " + u.version + " is ready" : "Downloading " + (u.version || "update") + (u.percent ? " · " + u.percent + "%" : "");
  $("#update-go").hidden = !ready;
}
if (api.onUpdate) { api.onUpdate(renderUpdate); $("#update-go").addEventListener("click", () => { say("See you in a second."); api.installUpdate(); }); }
api.onSettings((s) => { SET = s; applyTheme(); hero.v.setTint(TINTS[SET.tint] || TINTS.lavender); hero.v.life = SET.idleLife !== false; hero.v.confetti = SET.confetti !== false; if (dio) { dio.v.setTint(TINTS[SET.tint] || TINTS.lavender); dio.v.life = SET.idleLife !== false; } syncControls(); });
api.onTasks((t) => { TASKS = Array.isArray(t) ? t : []; renderTasks(); renderHome(false); });
api.onFocus((f) => { const was = FST.mode; FST = f || FST; renderRun(); renderHome(false); rest(); if (was !== FST.mode) say(idleLine()); if (!WEB && was !== FST.mode) loadDay(); });
api.onStats((s) => { STATS = s; renderHome(false); });
api.onAwake((a) => { AWAKE = !!a; renderAwake(); renderHome(false); say(idleLine()); hero.v.poke(); });
api.onFocusMin((m) => setFocus(m, "main"));
api.onView((v) => go(v));
if (api.onSlot) api.onSlot((x) => { SLOT = x || null; renderNext(false); });
api.onAutostart((a) => { AUTOSTART = !!a; syncControls(); });
/* 0.8.4: the left column holds the whole menu at any window height, without scrolling */
function fitSide() {
  const side = $(".side");
  if (!side || getComputedStyle(side).display === "contents") return;   // phones: the menu is a top bar
  side.classList.remove("t1", "t2", "t3"); hero.setSize(190);
  const over = () => side.scrollHeight - side.clientHeight;
  const shrink = (min) => { const o = over(); if (o > 0) hero.setSize(Math.max(min, hero.px - o)); };
  if (over() > 0) { side.classList.add("t1"); shrink(120); }
  if (over() > 0) { side.classList.add("t2"); shrink(84); }
  if (over() > 0) side.classList.add("t3");
  moveInd();
}
let fitT = 0;
const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(fitSide, 60); };
addEventListener("resize", () => { moveInd(); fitSoon(); });
if (window.ResizeObserver) new ResizeObserver(fitSoon).observe($(".side-foot"));

/* ---------- Start ---------- */
api.hubLoad().then((d) => {
  SET = d.settings || {}; TASKS = d.tasks || []; STATS = d.stats || STATS; FST = d.focus || FST; AWAKE = d.awake !== false; AUTOSTART = !!d.autostart;
  applyTheme(); DAY = d.day || null; SLOT = d.slot || null;
  FOCUS_MIN = d.focusMin || 25;
  $("#version").textContent = "Beta " + String(d.version || "").replace(/-beta$/, "");
  hero.v.setTint(TINTS[SET.tint] || TINTS.lavender); hero.v.life = SET.idleLife !== false; hero.v.confetti = SET.confetti !== false;
  setFocus(FOCUS_MIN, "init"); renderAwake(); renderTasks(); renderRun(); syncControls();
  renderSync(d.sync);
  renderUpdate(d.update);
  if (d.linkedNow) { setTimeout(() => { toast("Linked to Vulqen on your PC"); say("Linked to your PC!"); hero.v.wave(); }, 900); }
  go(d.view || "home");
  say(idleLine());
  hero.v.spawn();
  if (d.welcome) showWelcome();
  if (!WEB) {
    QCAT = d.quietCatalog || []; MSVC = d.music || []; MST = d.musicState || MST; KEYS = (d.keys && d.keys.keys) || {}; KEYERR = (d.keys && d.keys.errors) || {};
    CV = d.convs || []; renderAgents(d.agents); renderConvs(); if (d.convOpen) setTimeout(() => openConvInHub(d.convOpen), 300);
    renderTeam(d.team); renderKeys(); renderInt(d.integrations); renderReview(d.review); renderQuiet(); renderMusic();
    if (d.join) { go("team"); $("#tm-code").value = d.join; }
  }
});

/* ======================= 0.7 (desktop only) ======================= */
let AG = { list: [] }, TEAM = null, QCAT = [], SENDERS = null, MSVC = [], KEYS = {}, KEYERR = {}, recording = null, INT = { providers: [] }, intOpen = null, REV = null;
const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- Agents ---------- */
const CONN_TXT = {
  claude: { on: "Connected", off: "Not connected", missing: "Not connected (Claude Code not found yet)", stale: "Needs an update: click Connect", error: "" },
  codex: { on: "Connected", off: "Not connected", missing: "Codex isn't on this PC yet", stale: "Needs an update: click Connect", other: "", error: "" },
  cli: { on: "Installed: vulqen run", off: "Not installed", stale: "Needs an update: click Install", error: "" },
  desk: { on: "Connected: the desktop apps on this PC", off: "Not connected", error: "Couldn't start: close and reopen Vulqen" }
};
const CHATS = new Set(["chatgpt", "claudeai", "deepseek", "grok"]);
const DESK_NAME = { chatgpt: "ChatGPT", claudeai: "Claude", deepseek: "DeepSeek", grok: "Grok" };
function renderAgents(st) {
  if (st) AG = st;
  if (!$("#conn-claude")) return;
  renderConvs();
  $("#ag-port").textContent = AG.port ? "Everything stays on this PC." : "Starting…";
  for (const w of ["claude", "codex", "cli", "desk"]) {
    const s = AG[w] || { state: "off" }, card = $(w === "desk" ? "#conn-chatgpt" : "#conn-" + w), b = $("[data-conn]", card);
    const on = s.state === "on", bad = s.state === "error" || s.state === "other";
    card.classList.toggle("on", on); card.classList.toggle("bad", bad);
    $(".c-st", card).textContent = s.error || CONN_TXT[w][s.state] || CONN_TXT[w].off;
    b.textContent = w === "cli" ? (on ? "Reinstall" : "Install") : on ? "Disconnect" : "Connect";
    b.disabled = s.state === "other";
  }
  const ext = AG.ext, pill = $("#ext-st");
  pill.textContent = ext ? "Connected" + (ext.browser ? " · " + ext.browser : "") : "Not connected"; pill.classList.toggle("ok", !!ext);
  const cc = $("#conn-chatgpt"), dk = AG.desk || { state: "off" };
  if (dk.state === "on") {
    const apps = [...new Set((dk.windows || []).map((w) => DESK_NAME[w.app]).filter(Boolean))];
    $(".c-st", cc).textContent = apps.length ? "Connected · watching " + apps.join(", ") + (AG.chat ? " · last answer " + ago(AG.chat) : "") : "Connected · starts with the ChatGPT or Claude app";
  }
  cc.classList.toggle("on", dk.state === "on" || !!ext);
  $("#chat-ext-st").textContent = ext ? "Connected" + (ext.browser ? " · " + ext.browser : "") : "Needs the Vulqen extension";
  $("#chat-btn").hidden = !!ext;
  $("#chat-btn").textContent = $("#chat-setup").hidden ? "Set up" : "Hide";
  for (const id of ["chat-setup", "ext-setup"]) setupState($("#" + id), !!ext);
}
/* The extension, step by step: browsers never let an app open their extensions page or load an extension,
   so each step copies what to paste. When the extension says hello, the steps turn into "Connected". */
let BROWSERS = null;
function buildSetup(box) {
  if (!box || box.dataset.built) return; box.dataset.built = "1";
  box.innerHTML = '<div class="setup-br" role="group" aria-label="Browser"></div><ol class="setup-steps">'
    + '<li><b>Open the extensions page</b><span class="s-page"></span><button type="button" class="btn sm" data-step="page">Open and copy</button></li>'
    + '<li><b>Turn on Developer mode</b><span class="s-dev"></span></li>'
    + '<li><b>Load unpacked</b><span>Click <i>Load unpacked</i>, paste the folder Vulqen copies (Ctrl+V), then <i>Select folder</i>.</span><button type="button" class="btn sm" data-step="folder">Copy the folder</button></li>'
    + '</ol><p class="setup-st"><span class="dot"></span><span class="t">Waiting for the extension…</span></p>';
  box.dataset.br = "chrome";
  const paint = () => {
    const br = box.dataset.br, name = br === "edge" ? "Edge" : "Chrome";
    $(".s-page", box).innerHTML = "Vulqen opens " + name + " and copies <i>" + br + "://extensions</i>: paste it in the address bar (Ctrl+V), then Enter.";
    $(".s-dev", box).textContent = br === "edge" ? "The switch in the left column of that page." : "The switch at the top right of that page.";
    $$(".setup-br .chip", box).forEach((c) => c.classList.toggle("on", c.dataset.br === br));
  };
  (BROWSERS || (BROWSERS = api.extBrowsers ? api.extBrowsers().catch(() => ["chrome", "edge"]) : Promise.resolve(["chrome", "edge"]))).then((list) => {
    const g = $(".setup-br", box); g.textContent = "";
    for (const br of list.length ? list : ["chrome", "edge"]) {
      const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.dataset.br = br;
      b.innerHTML = logoHtml(br, "s-logo") + (br === "edge" ? "Edge" : "Chrome");
      b.addEventListener("click", () => { box.dataset.br = br; paint(); });
      g.append(b);
    }
    if (list.length && !list.includes(box.dataset.br)) box.dataset.br = list[0];
    paint();
  });
  $$("[data-step]", box).forEach((b) => b.addEventListener("click", async () => {
    const r = await api.extSetup(b.dataset.step, box.dataset.br).catch(() => null);
    if (!r || !r.ok) return toast("Couldn't copy it.");
    b.classList.add("done"); b.textContent = "Copied";
    setTimeout(() => { b.classList.remove("done"); b.textContent = b.dataset.step === "page" ? "Open and copy" : "Copy the folder"; }, 2600);
    toast(b.dataset.step === "page" ? "Copied. Paste it in the address bar." : "Folder copied. Paste it in the Load unpacked window.");
  }));
  paint();
}
function setupState(box, on) {
  if (!box || !box.dataset.built) return;
  const was = box.classList.contains("ok");
  box.classList.toggle("ok", on);
  $(".setup-st .t", box).textContent = on ? "Connected" + (AG.ext && AG.ext.browser ? " · " + AG.ext.browser : "") : "Waiting for the extension…";
  if (on && !was && box.dataset.seen) { react("fait", 1500); say("The extension is in. ChatGPT, Claude, DeepSeek and Grok chats in the browser show up here now."); }
  box.dataset.seen = "1";
}
function badgeAgents() {
  const waiting = (AG.list || []).filter((a) => a.state === "wait" && !a.conv).length + CV.filter((c) => c.state === "wait").length, unread = CV.filter((c) => c.unread && finished(c)).length, nb = $("#nav-agents");
  nb.textContent = waiting + unread; nb.hidden = !(waiting + unread); nb.classList.toggle("need", !!waiting);
  nb.title = [waiting ? waiting + " need" + (waiting > 1 ? "" : "s") + " you" : "", unread ? unread + " new answer" + (unread > 1 ? "s" : "") : ""].filter(Boolean).join(", ");
}

/* ---------- Brand logos (brands.js), initials when a brand has none ---------- */
function logoHtml(id, cls, fallback) {
  if (id === "claudeai") id = "claude";
  const B = window.VQBrands, bg = B && B.bg(id);
  return '<span class="' + (cls || "") + ' logo"' + (bg ? ' style="background:' + bg + '"' : "") + ">" + (B && B.has(id) ? B.svg(id) : esc(fallback || initials(id))) + "</span>";
}
function fillLogos(root) { $$("[data-brand]", root).forEach((el) => { if (window.VQBrands && VQBrands.has(el.dataset.brand)) el.innerHTML = VQBrands.svg(el.dataset.brand); }); }
fillLogos(document);

/* ---------- Conversations: a board in four columns (Needs you, Working, Done, Failed) or by project, and one sheet ----------
   The same words, colours and marks as on Vulqen's ring and card (states.js). */
let CV = [], cvFilter = "all", cvFlash = null, cvView = "board", cvSel = null;
const VS = window.VQStates || { word: {}, col: {}, ico: () => "", group: (x) => x, since: () => "", order: [] };
const CV_SRC = { claude: "Claude Code", codex: "Codex", chatgpt: "ChatGPT", claudeai: "Claude", deepseek: "DeepSeek", grok: "Grok", run: "Command" };
const BOARD = ["wait", "run", "done", "err"];
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 12S6.1 5.6 12 5.6 21.4 12 21.4 12 17.9 18.4 12 18.4 2.6 12 2.6 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const FOLDER = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 6.2c0-.9.7-1.6 1.6-1.6h3.4l1.6 1.8h6.2c.9 0 1.6.7 1.6 1.6v6.6c0 .9-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.7-1.6-1.6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const finished = (c) => c.state === "done" || c.state === "err" || c.state === "idle";
function dur(ms) { if (!ms || ms < 0) return "0 s"; const s = Math.round(ms / 1000); return s < 60 ? s + " s" : s < 3600 ? Math.round(s / 60) + " min" : Math.floor(s / 3600) + " h " + String(Math.round((s % 3600) / 60)).padStart(2, "0"); }
const stAt = (c) => (c.hist && c.hist.length ? c.hist[c.hist.length - 1][1] : c.t);
// time spent in each state since `from` (the history kept by agents.js)
function inState(c, s, from) {
  const h = c.hist || []; let n = 0;
  for (let i = 0; i < h.length; i++) { if (h[i][0] !== s) continue; const a = Math.max(h[i][1], from || 0), b = i + 1 < h.length ? h[i + 1][1] : Date.now(); n += Math.max(0, b - a); }
  return n;
}
// everything on the board: the conversations, and live agents that have none (a `vulqen run` command)
function boardItems() {
  const extra = (AG.list || []).filter((a) => !a.conv).map((a) => ({ id: a.id, src: a.kind, name: a.name, project: a.project, title: a.name, state: a.state, t: a.t, t0: a.since, hist: [[a.state, a.st0 || a.since]], nT: 1, steps: 0, agentOnly: true }));
  return CV.concat(extra).filter((c) => cvFilter === "all" || c.src === cvFilter || (cvFilter === "chats" && CHATS.has(c.src)));
}
const numOf = (c) => VS.num && VS.num((AG.list || []).find((a) => (c.agentOnly ? a.id === c.id : a.conv === c.id))) || "";
const sortUrgent = (a, b) => VS.order.indexOf(VS.group(a.state)) - VS.order.indexOf(VS.group(b.state)) || b.t - a.t;
function stWhen(c) { const g = VS.group(c.state); return g === "wait" || g === "run" ? VS.since(stAt(c)) : ago(c.t); }
function cardEl(c) {
  const b = document.createElement("button"); b.type = "button";
  b.className = "cvc st-" + VS.group(c.state) + (c.unread && finished(c) ? " unread" : "") + (c.id === cvSel ? " sel" : "") + (cvFlash === c.id ? " flash" : "");
  b.dataset.id = c.id;
  const nb = numOf(c);
  b.innerHTML = '<span class="lw">' + logoHtml(c.src === "run" ? "cli" : c.src, "", c.name) + '<i class="sd' + (nb ? " num" : "") + '" style="background:' + (VS.col[c.state] || VS.col.run) + '">' + nb + '</i></span><span class="tx"><b></b><small></small></span>' + (c.perm ? '<span class="ask"></span>' : "");
  $("b", b).textContent = c.title || CV_SRC[c.src] || "Conversation";
  $("small", b).textContent = [c.project, stWhen(c)].filter(Boolean).join(" · ");
  if (c.perm) $(".ask", b).textContent = (c.perm.tool === "Bash" ? "Wants to run " : "Wants to use " + c.perm.tool + " ") + (c.perm.what || "");
  b.setAttribute("aria-pressed", String(c.id === cvSel));
  b.addEventListener("click", () => { cvSel = c.id; renderConvs(); });
  b.addEventListener("dblclick", () => openOne(c));
  return b;
}
function renderBoard(items) {
  const box = $("#cv-board"); box.textContent = "";
  for (const g of BOARD) {
    const L = items.filter((c) => VS.group(c.state) === g).sort((a, b) => b.t - a.t);
    const col = document.createElement("section"); col.className = "bcol st-" + g;
    col.innerHTML = '<h3>' + VS.ico(g) + "<span></span><em>" + L.length + "</em></h3>";
    $("span", col).textContent = VS.word[g];
    if (!L.length) { const e = document.createElement("p"); e.className = "none"; e.textContent = g === "wait" ? "Nothing waits for you." : g === "err" ? "Nothing failed." : "—"; col.append(e); }
    for (const c of L) col.append(cardEl(c));
    box.append(col);
  }
}
function renderProjects(items) {
  const box = $("#cv-projects"); box.textContent = "";
  const P = new Map();
  for (const c of items) { const k = c.project || (CHATS.has(c.src) ? CV_SRC[c.src] : "No folder"); if (!P.has(k)) P.set(k, []); P.get(k).push(c); }
  const keys = [...P.keys()].sort((a, b) => Math.min(...P.get(a).map((c) => VS.order.indexOf(VS.group(c.state)))) - Math.min(...P.get(b).map((c) => VS.order.indexOf(VS.group(c.state)))) || a.localeCompare(b));
  for (const k of keys) {
    const L = P.get(k).sort(sortUrgent), g = document.createElement("section"); g.className = "pgrp";
    g.innerHTML = '<h3><span class="fi">' + FOLDER + '</span><span class="pn"></span><span class="dots">' + L.map((c) => '<i style="background:' + (VS.col[c.state] || VS.col.run) + '"></i>').join("") + "</span><em>" + L.length + "</em></h3>";
    $(".pn", g).textContent = k;
    const row = document.createElement("div"); row.className = "prow";
    for (const c of L) row.append(cardEl(c));
    g.append(row); box.append(g);
  }
}
async function openOne(c) {
  if (c.agentOnly) return toast("A command in a terminal: it has no conversation to open.");
  const ok = await api.convOpen(c.id).catch(() => false);
  if (ok) { c.unread = false; renderConvs(); } else toast("This conversation can't be opened from here.");
}
// H3: one conversation, its turns, how long the agent worked and how long it waited for you, its last hour
function renderSheet(items) {
  const box = $("#cv-sheet"); if (!box) return;
  const c = items.find((x) => x.id === cvSel);
  box.textContent = "";
  if (!c) { box.innerHTML = '<div class="sh-empty">' + (items.length ? "Pick a conversation to see its turns, how long the agent worked and how long it waited for you." : "When an agent works, its conversation shows up here.") + "</div>"; return; }
  const h0 = c.hist && c.hist.length ? c.hist[0][1] : c.t0 || c.t, span = Math.min(3600000, Math.max(600000, Date.now() - h0 + 60000)), from = Date.now() - span, g = VS.group(c.state);
  const wait = c.hist && c.hist.length ? inState(c, "wait") : 0, work = c.hist && c.hist.length > 1 ? inState(c, "run") : c.work || 0;
  box.innerHTML = '<header class="sh-h"><span class="lw">' + logoHtml(c.src === "run" ? "cli" : c.src, "", c.name) + '</span><div><h2></h2><small></small></div></header>'
    + '<p class="sh-st st-' + g + '">' + VS.ico(c.state) + "<b></b><span></span></p>"
    + '<div class="sh-perm" hidden><p></p><div><button type="button" class="btn ok">Allow once</button><button type="button" class="btn ghost no">Deny</button></div></div>'
    + '<dl class="sh-kv"><div><dt>Turns</dt><dd class="k-t"></dd></div><div><dt>Steps this turn</dt><dd class="k-s"></dd></div><div><dt>Agent working</dt><dd class="k-w"></dd></div><div class="wt"><dt>Waited for you</dt><dd class="k-a"></dd></div></dl>'
    + '<div class="sh-line"><div class="bar"></div><div class="ax"><span class="a0"></span><span>now</span></div></div>'
    + '<div class="sh-acts"><button type="button" class="btn primary sh-open"></button></div>';
  $("h2", box).textContent = c.title || CV_SRC[c.src] || "Conversation";
  $(".sh-h small", box).textContent = [(CV_SRC[c.src] || c.name) + (numOf(c) ? " " + numOf(c) : ""), c.project, "started " + ago(c.t0 || c.t)].filter(Boolean).join(" · ");
  $(".sh-st b", box).textContent = VS.word[c.state] || "";
  const sn = VS.since(stAt(c)); $(".sh-st span", box).textContent = g === "wait" || g === "run" ? (sn === "just now" ? "since just now" : "for " + sn) : ago(c.t);
  $(".k-t", box).textContent = c.nT || 1;
  $(".k-s", box).textContent = c.src === "claude" ? String(c.steps || 0) : "—";
  $(".k-w", box).textContent = dur(work);
  $(".k-a", box).textContent = dur(wait);
  $(".wt", box).classList.toggle("hot", wait > 120000);
  $(".sh-line .a0", box).textContent = span >= 3540000 ? "an hour ago" : Math.round(span / 60000) + " min ago";
  const bar = $(".sh-line .bar", box), h = (c.hist && c.hist.length ? c.hist : [[c.state, c.t0 || c.t]]);
  for (let i = 0; i < h.length; i++) {
    const a = Math.max(h[i][1], from), b = i + 1 < h.length ? h[i + 1][1] : Date.now();
    if (b <= from || b <= a) continue;
    const seg = document.createElement("i"); seg.style.left = ((a - from) / span * 100).toFixed(2) + "%"; seg.style.width = Math.max(0.6, (b - a) / span * 100).toFixed(2) + "%"; seg.style.background = VS.col[h[i][0]] || VS.col.run;
    seg.title = (VS.word[h[i][0]] || "") + " · " + dur(b - a); bar.append(seg);
  }
  if (c.perm) {
    const pb = $(".sh-perm", box); pb.hidden = false;
    const q = $("p", pb); q.append(c.perm.tool === "Bash" ? "Claude Code wants to run " : "Claude Code wants to use " + c.perm.tool + (c.perm.what ? " on " : ""));
    if (c.perm.what) { const k = document.createElement("code"); k.textContent = c.perm.what; q.append(k); }
    const answer = async (ans) => {
      $$("button", pb).forEach((x) => (x.disabled = true));
      const ok = await api.permDecide(c.perm.id, ans).catch(() => false);
      if (ok) { toast(ans === "allow" ? "Allowed once. Claude Code goes on." : "Denied. Claude Code knows."); c.perm = null; c.state = "run"; }
      else toast("That question is gone: answer it in Claude Code.");
      renderConvs();
    };
    $(".ok", pb).addEventListener("click", () => answer("allow"));
    $(".no", pb).addEventListener("click", () => answer("deny"));
  }
  const op = $(".sh-open", box);
  if (c.agentOnly) op.remove();
  else { op.textContent = CHATS.has(c.src) ? (c.desk ? "Open in the app" : "Open the chat") : "Resume in " + (CV_SRC[c.src] || "its app"); op.addEventListener("click", () => openOne(c)); }
  if (c.unread && finished(c)) {
    const eye = document.createElement("button"); eye.type = "button"; eye.className = "btn ghost"; eye.innerHTML = EYE + "Viewed";
    eye.addEventListener("click", () => { c.unread = false; api.convViewed(c.id); renderConvs(); });
    $(".sh-acts", box).append(eye);
  }
}
function renderLegend() {
  const l = $("#ag-legend"); if (!l || l.dataset.done) return; l.dataset.done = "1";
  l.innerHTML = BOARD.map((s) => '<span class="lg st-' + s + '">' + VS.ico(s) + "<b>" + VS.word[s] + "</b></span>").join("");
}
function renderConvs(list) {
  if (list) CV = list;
  const board = $("#cv-board"); if (!board) return;
  renderLegend();
  const items = boardItems();
  if (!items.some((c) => c.id === cvSel)) cvSel = (items.slice().sort(sortUrgent)[0] || {}).id || null;
  $("#cv-board").hidden = cvView !== "board"; $("#cv-projects").hidden = cvView !== "projects";
  if (!items.length) {
    const msg = cvFilter === "chats" ? "No chat yet. Ask ChatGPT, Claude, DeepSeek or Grok something, in their app or in the browser with the Vulqen extension: each chat whose answer ends shows up here."
      : CV.length ? "Nothing from " + (CV_SRC[cvFilter] || "this agent") + " in the last hour." : "Nothing in the last hour. Connect Claude Code, Codex or the chat assistants (ChatGPT, Claude, DeepSeek, Grok) and use them as usual: each conversation shows up here by its title for an hour, even when Vulqen was closed.";
    board.innerHTML = '<p class="cv-none"></p>'; $(".cv-none", board).textContent = msg; board.hidden = false; $("#cv-projects").hidden = true;
  } else if (cvView === "board") renderBoard(items); else renderProjects(items);
  renderSheet(items);
  $("#cv-readall").hidden = !CV.some((c) => c.unread && finished(c));
  badgeAgents();
}
function openConvInHub(id) {
  if (!id) return;
  cvFilter = "all"; $$("[data-cvf]").forEach((b) => b.classList.toggle("on", b.dataset.cvf === "all"));
  go("agents"); cvFlash = id; cvSel = id; renderConvs();
  setTimeout(() => { const el = document.querySelector('.cvc[data-id="' + CSS.escape(id) + '"]'); if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 120);
  setTimeout(() => { cvFlash = null; }, 2000);
}
if (!WEB) {
  $$("[data-conn]").forEach((b) => b.addEventListener("click", async () => {
    const w = b.dataset.conn, on = (AG[w] || {}).state === "on";
    b.disabled = true;
    const r = await (on && w !== "cli" ? api.agentsDisconnect(w) : api.agentsConnect(w)).catch(() => null);
    b.disabled = false;
    if (r) renderAgents(r);
    const now = (AG[w] || {}).state;
    if (now === "on") { react("fait", 1500); say(w === "cli" ? "Installed. Open a new terminal and try vulqen run." : w === "desk" ? "ChatGPT and Claude on this PC now report to me. For DeepSeek and Grok, use their sites with the extension." : (w === "claude" ? "Claude Code" : "Codex") + " now reports to me."); }
    else if (on) say("Disconnected.");
    else if (AG[w] && AG[w].error) toast(AG[w].error);
  }));
  $("#ext-open").addEventListener("click", () => { api.extFolder(); say("Load that folder in Chrome or Edge."); });
  $("#chat-btn").addEventListener("click", () => {
    const box = $("#chat-setup"); box.hidden = !box.hidden; renderAgents();
    if (!box.hidden) say("Three steps in your browser. I copy what to paste.");
  });
  buildSetup($("#chat-setup")); buildSetup($("#ext-setup"));
  $$("[data-cvf]").forEach((b) => b.addEventListener("click", () => { cvFilter = b.dataset.cvf; $$("[data-cvf]").forEach((x) => x.classList.toggle("on", x === b)); renderConvs(); }));
  $$("[data-cvv]").forEach((b) => b.addEventListener("click", () => { cvView = b.dataset.cvv; $$("[data-cvv]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); renderConvs(); }));
  $("#cv-readall").addEventListener("click", () => { CV.forEach((c) => { if (finished(c)) c.unread = false; }); api.convViewed("*"); renderConvs(); react("fait", 1200); });
  api.onConvs((list) => { if (Array.isArray(list)) renderConvs(list); });
  api.onConvOpen((id) => openConvInHub(id));
  api.onAgents((st) => { if (st && st.list) renderAgents(st); });
  setInterval(() => { if (view === "agents") renderConvs(); }, 20000);
}

/* ---------- Your week ---------- */
let revBack = 0;
function loadReview(back) { revBack = Math.max(0, back | 0); api.review(revBack).then(renderReview).catch(() => {}); }
if (!WEB) {
  $("#r-prev").addEventListener("click", () => loadReview(revBack + 1));
  $("#r-next").addEventListener("click", () => loadReview(revBack - 1));
}
function renderReview(r) {
  if (!r) return; REV = r;
  const d = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  $("#r-range").textContent = (r.back === 0 ? "This week · " : r.back === 1 ? "Last week · " : "") + d(r.from) + " to " + d(r.to - 1);
  $("#r-next").disabled = !r.back; $("#r-prev").disabled = !r.older;
  // minutes per day (also the days logged before hours were recorded)
  let rd = $("#r-days");
  if (!rd) { rd = document.createElement("div"); rd.id = "r-days"; rd.className = "r-days"; $("#r-heat").after(rd); }
  rd.textContent = "";
  const dmax = Math.max(30, ...r.daily.map((x) => x.min));
  r.daily.forEach((x, i) => {
    const c = document.createElement("div"); if (r.back === 0 && i === r.todayIdx) c.className = "r-now";
    c.innerHTML = "<i><b></b></i><span></span>"; c.querySelector("span").textContent = r.days[i];
    c.title = r.days[i] + " · " + x.min + " min" + (x.sessions ? ", " + x.sessions + " session" + (x.sessions > 1 ? "s" : "") : "");
    rd.append(c); requestAnimationFrame(() => { c.querySelector("b").style.height = Math.round(100 * x.min / dmax) + "%"; });
  });
  const h = $("#r-heat"); h.textContent = "";
  const [H0, H1] = r.hours, add = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; h.append(e); return e; };
  add("em", "d", "");
  for (let x = H0; x < H1; x++) add("em", "", (x - H0) % 2 ? "" : String(x));
  r.heat.forEach((row, di) => {
    add("em", "d", r.days[di]);
    row.forEach((m, k) => {
      const c = add("i"); c.style.animationDelay = (di * 15 + k) * 6 + "ms";
      if (m > 0) c.style.background = "rgba(117,111,224," + (0.16 + 0.84 * m / r.max).toFixed(2) + ")";
      c.title = r.days[di] + " " + (H0 + k) + ":00 · " + m + " min";
    });
  });
  countUp($("#r-total"), r.total); countUp($("#r-sessions"), r.sessions); countUp($("#r-dis"), r.distractions);
  $("#r-trend").textContent = r.trend == null ? (r.total ? "First week on record" : r.back === 0 ? "Start a focus: this week fills in" : "No focus that week") : (r.trend >= 0 ? "Up " + r.trend : "Down " + Math.abs(r.trend)) + "% on the week before";
  $("#r-avg").textContent = r.sessions ? "About " + r.avg + " min each, longest " + r.longest + " min" : "";
  $("#r-top").textContent = r.interrupter ? "Most often: " + r.interrupter.name + " (" + r.interrupter.count + ")" : "None caught";
  const ol = $("#r-tips"); ol.textContent = "";
  (r.tips.length ? r.tips : [{ t: "Keep going: more sessions make this review sharper." }]).forEach((t) => { const li = document.createElement("li"); li.textContent = t.t; ol.append(li); });
}

/* ---------- Team ---------- */
const QNAME = (id) => (QCAT.find((c) => c.id === id) || { name: id }).name;
function renderTeam(t) {
  TEAM = t || null;
  const on = !!TEAM;
  $("#tm-out").hidden = on; $("#tm-in").hidden = !on;
  $("#tm-lede").textContent = on ? "You're part of " + TEAM.name + ". Vulqen stays free for everyone." : "Join your team with the code your admin shares. Vulqen stays free for everyone.";
  if (!on) return;
  $("#tm-name").textContent = TEAM.name; $("#tm-code-v").textContent = TEAM.code;
  const p = TEAM.policy || {};
  const rows = [
    ["Sites blocked for the team", (p.blockSites || []).length ? p.blockSites.join(", ") : "None"],
    ["Apps kept quiet in a focus", (p.quietApps || []).length ? p.quietApps.map(QNAME).join(", ") : "None"],
    ["Blocking distracting sites", p.forceBlock ? "Always on" : "Your choice"],
    ["Hidden in screen sharing", p.hideInShares ? "Always" : "Your choice"],
    ["Anonymous team totals", p.shareStats === false ? "Off" : "Shared"],
    ["Team focus length", (p.focusMin || 25) + " min"]
  ];
  $("#tm-pol").innerHTML = rows.map((r) => "<li><span>" + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></li>").join("");
  $("#tm-leave").hidden = !!TEAM.managed; $("#tm-managed").hidden = !TEAM.managed;
}
if (!WEB) {
  $("#tm-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("#tm-code").value.trim(); if (!code) return;
    $("#tm-err").textContent = "";
    const b = $("#tm-form button"); b.disabled = true;
    const r = await api.teamJoin(code).catch(() => ({ ok: false, error: "Can't reach Vulqen's servers right now." }));
    b.disabled = false;
    if (!r.ok) { $("#tm-err").textContent = r.error; react("colere", 1200); return; }
    renderTeam(r.team); react("fait", 1600); say("Welcome to " + r.team.name + "!"); toast("You joined " + r.team.name);
  });
  $("#tm-create").addEventListener("click", () => api.openUrl("https://getvulqen.web.app/team"));
  $("#tm-dash").addEventListener("click", () => api.openUrl((TEAM && TEAM.dashboard) || "https://getvulqen.web.app/team"));
  $("#tm-leave").addEventListener("click", async () => { const r = await api.teamLeave(); if (r.ok) { renderTeam(null); say("You left the team."); } else toast(r.error); });
  api.onTeam(renderTeam);
  api.onJoin((code) => { go("team"); if (code) $("#tm-code").value = code; say("Join this team?"); });
}

/* ---------- Quiet during a focus ---------- */
const initials = (n) => String(n || "?").replace(/\(.*\)/, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
function qaButton(id, name, pressed, locked, onClick) {
  const b = document.createElement("button"); b.type = "button"; b.className = "qa" + (locked ? " locked" : "");
  b.setAttribute("aria-pressed", String(pressed));
  const lg = window.VQBrands && VQBrands.has(id);
  b.innerHTML = (lg ? '<i class="lg"' + (VQBrands.bg(id) ? ' style="background:' + VQBrands.bg(id) + '"' : "") + ">" + VQBrands.svg(id) + "</i>" : "<i>" + esc(initials(name)) + "</i>") + esc(name) + (locked ? ' <span class="lock">team</span>' : "");
  if (locked) b.title = "Kept quiet for your whole team";
  b.addEventListener("click", () => { if (!locked) onClick(); });
  return b;
}
function renderQuiet() {
  const g = $("#quiet-apps"); if (!g) return;
  const on = new Set(SET.quietApps || []), locked = new Set((SET.locked && SET.locked.quietApps) || []);
  g.textContent = "";
  for (const c of QCAT) g.append(qaButton(c.id, c.name, on.has(c.id), locked.has(c.id), () => {
    const next = on.has(c.id) ? [...on].filter((x) => x !== c.id) : [...on, c.id];
    SET.quietApps = next; api.setSettings({ quietApps: next.filter((x) => !locked.has(x)) }); renderQuiet(); hero.v.poke();
  }));
  const m = $("#quiet-more"); m.textContent = "";
  const custom = new Set(SET.quietCustom || []);
  const others = (SENDERS || []).filter((x) => !x.group);
  if (!SENDERS) m.innerHTML = '<p class="fine">Looking for apps…</p>';
  else if (!others.length) m.innerHTML = '<p class="fine">No other app has sent notifications on this PC.</p>';
  for (const x of others) m.append(qaButton(x.id, x.name, custom.has(x.id), false, () => {
    const next = custom.has(x.id) ? [...custom].filter((y) => y !== x.id) : [...custom, x.id];
    SET.quietCustom = next; api.setSettings({ quietCustom: next }); renderQuiet();
  }));
}

/* ---------- Music: a playlist link, played or paused from Vulqen's bar ---------- */
let MST = { linked: false, playing: false, busy: false };
function renderMusic(st) {
  if (st) MST = st;
  if (!$("#mu-svc")) return;
  const m = SET.music || {}, cur = m.url ? MST.id || musicSvc(m.url) : "";
  const svc = $("#mu-svc");
  if (svc.children.length !== MSVC.length) {
    svc.textContent = "";
    for (const x of MSVC) {
      const b = document.createElement("button"); b.type = "button"; b.dataset.id = x.id; b.title = "Open " + x.name + " and copy a playlist link there";
      b.innerHTML = logoHtml(x.id, "", x.name) + esc(x.name);
      b.addEventListener("click", () => {
        api.openUrl(x.home); api.musicWatch();
        $("#mu-st").textContent = "In " + x.name + ", open a playlist, then Share, Copy link. Vulqen takes it as soon as it's copied.";
        say("Copy a playlist link in " + x.name + ". I'm watching for it.");
      });
      svc.append(b);
    }
  }
  $$("#mu-svc button").forEach((b) => b.classList.toggle("on", !!cur && b.dataset.id === cur));
  if (document.activeElement !== $("#mu-url")) $("#mu-url").value = m.url || "";
  const name = (MSVC.find((x) => x.id === cur) || {}).name || "Playlist";
  if (!$("#mu-st").dataset.hold) $("#mu-st").textContent = m.url ? name + " linked. Play or pause it from Vulqen's bar, any time." : "No playlist linked yet.";
  const pb = $("#mu-play"); pb.disabled = !m.url || MST.busy; pb.textContent = MST.busy ? "…" : MST.playing ? "Pause" : "Play";
}
const musicSvc = (u) => { u = String(u || ""); return /spotify/i.test(u) ? "spotify" : /deezer/i.test(u) ? "deezer" : /music\.youtube\.com/i.test(u) ? "ytmusic" : /music\.apple\.com/i.test(u) ? "applemusic" : /soundcloud\.com/i.test(u) ? "soundcloud" : /tidal\.com/i.test(u) ? "tidal" : /amazon\./i.test(u) ? "amazon" : /youtu/i.test(u) ? "youtube" : ""; };
async function saveMusic(text, quiet) {
  const r = await api.musicSave(text).catch(() => null);
  if (!r) { if (!quiet) { $("#mu-st").textContent = "That's not a playlist link Vulqen knows. Copy one from Spotify, Deezer, YouTube Music, Apple Music, SoundCloud, TIDAL, Amazon Music or YouTube."; } return null; }
  SET.music = { url: r.url }; $("#mu-clip").hidden = true; $("#mu-url").value = r.url;
  renderMusic(await api.musicState()); react("fait", 1400); say(r.name + " playlist saved. Play it from my bar.");
  return r;
}
async function offerClipboard() {
  if (WEB || view !== "focus") return;
  const c = await api.musicClip().catch(() => null), m = SET.music || {};
  if (!c || c.url === m.url) { $("#mu-clip").hidden = true; return; }
  $("#mu-clip-t").textContent = "Use the " + c.name + " link you just copied?"; $("#mu-clip").dataset.url = c.url; $("#mu-clip").hidden = false;
}
if (!WEB) {
  $("#mu-form").addEventListener("submit", (e) => { e.preventDefault(); const v = $("#mu-url").value.trim(); if (v) saveMusic(v); });
  $("#mu-url").addEventListener("paste", () => setTimeout(() => { const v = $("#mu-url").value.trim(); if (v) saveMusic(v); }, 0));
  $("#mu-paste").addEventListener("click", async () => {
    const c = await api.musicClip().catch(() => null);
    if (c) saveMusic(c.url);
    else { $("#mu-st").textContent = "No playlist link in your clipboard yet. In your music app: Share, then Copy link."; hero.v.poke(); }
  });
  $("#mu-clip-use").addEventListener("click", () => saveMusic($("#mu-clip").dataset.url || ""));
  $("#mu-play").addEventListener("click", async () => { MST.busy = true; renderMusic(); const st = await api.musicToggle(); renderMusic(st); say(st.playing ? "Music on." : "Music paused."); });
  window.addEventListener("focus", offerClipboard);
  api.onMusic((st) => renderMusic(st));
  api.onMusicSaved((r) => { SET.music = { url: r.url }; api.musicState().then(renderMusic); react("fait", 1400); say("Got your " + r.name + " playlist."); toast(r.name + " playlist saved"); });
  api.onMusicLink(() => { go("focus"); setTimeout(() => { const el = $(".music-pane"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); $("#mu-url").focus(); }, 200); say("Link a playlist first."); });
}

/* ---------- Shortcuts ---------- */
const prettyAcc = (a) => (a ? a.replace(/Control/g, "Ctrl").replace(/Super/g, "Win").split("+").join(" + ") : "Off");
function renderKeys() {
  $$(".key-row").forEach((r) => {
    const k = r.dataset.k, b = $(".kbtn", r);
    b.textContent = recording === k ? "Press the keys" : prettyAcc(KEYS[k]);
    b.classList.toggle("rec", recording === k); b.classList.toggle("bad", !!KEYERR[k]); b.classList.toggle("off", !KEYS[k]);
    b.title = KEYERR[k] ? "Another app already uses this shortcut" : "";
  });
  $("#keys-note").textContent = Object.keys(KEYERR).length ? "A shortcut in red is used by another app. Click it and pick other keys." : "Click a shortcut, then press the new keys. Backspace turns it off.";
  const fk = $("#foot-key");
  fk.innerHTML = KEYS.sleep ? KEYS.sleep.replace(/Control/g, "Ctrl").replace(/Super/g, "Win").split("+").map((x) => "<kbd>" + esc(x) + "</kbd>").join("+") + " shows or hides her" : "";
}
function stopRec(save) { if (!recording) return; recording = null; api.keysPause(false); renderKeys(); }
if (!WEB) {
  $$(".key-row .kbtn").forEach((b) => b.addEventListener("click", () => { const k = b.closest(".key-row").dataset.k; if (recording === k) return stopRec(); recording = k; api.keysPause(true); renderKeys(); }));
  addEventListener("keydown", (e) => {
    if (!recording) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === "Escape") return stopRec();
    const k = recording;
    if (e.key === "Backspace" || e.key === "Delete") { KEYS = { ...KEYS, [k]: "" }; api.setSettings({ keys: KEYS }); recording = null; api.keysPause(false); renderKeys(); say("Shortcut off."); return; }
    if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) return;
    let key = "";
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3); else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5); else if (/^F\d{1,2}$/.test(e.code)) key = e.code; else if (e.code === "Space") key = "Space";
    if (!key) return;
    const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
    if (!mods.filter((m) => m !== "Shift").length && !/^F\d/.test(key)) { $("#keys-note").textContent = "Add Ctrl, Alt or Win to the shortcut."; return; }
    KEYS = { ...KEYS, [k]: [...mods, key].join("+") }; recording = null;
    api.setSettings({ keys: KEYS }); api.keysPause(false); renderKeys(); hero.v.poke(); say(prettyAcc(KEYS[k]) + ". Got it.");
  }, true);
  addEventListener("blur", () => stopRec());
  api.onKeys((d) => { KEYS = d.keys || KEYS; KEYERR = d.errors || {}; renderKeys(); });
}

/* ---------- Tasks from your apps ---------- */
function renderInt(v) {
  if (v) INT = v;
  const box = $("#int-list"); if (!box) return;
  if (box.contains(document.activeElement) && document.activeElement.tagName === "INPUT" && !v) return;
  box.textContent = "";
  if (!INT.available) { box.innerHTML = '<p class="muted">Not available in this version.</p>'; return; }
  for (const p of INT.providers) {
    const c = document.createElement("div"); c.className = "int" + (p.on ? " on" : "") + (p.error ? " bad" : "");
    const st = p.on ? (p.error ? p.error : "Connected" + (p.who ? " as " + p.who : "") + " · " + p.count + " open") : "Not connected";
    c.innerHTML = '<div class="int-top">' + logoHtml(p.id, "c-ico", p.short) + "<div><b>" + esc(p.name) + '</b><small title="' + esc(st) + '">' + esc(st) + '</small></div><button type="button" class="btn">' + (intOpen === p.id ? "Close" : p.on ? "Edit" : "Connect") + "</button></div>";
    $(".int-top .btn", c).addEventListener("click", () => { intOpen = intOpen === p.id ? null : p.id; renderInt(); });
    if (intOpen === p.id) {
      const f = document.createElement("form"); f.autocomplete = "off";
      f.innerHTML = p.fields.map((x) => '<label for="int-' + p.id + "-" + x.k + '">' + esc(x.label) + (x.optional ? " (optional)" : "") + '</label><input id="int-' + p.id + "-" + x.k + '" data-k="' + esc(x.k) + '" type="' + (x.secret ? "password" : "text") + '" placeholder="' + esc(x.secret && p.cfg[x.k] === "set" ? "Saved. Type to replace it." : x.placeholder || "") + '" value="' + esc(x.secret ? "" : p.cfg[x.k] || "") + '">').join("") +
        '<p class="help">' + esc(p.help) + '</p><p class="fine err" role="alert"></p><div class="acts"><button type="submit" class="btn primary">' + (p.on ? "Save" : "Connect") + "</button>" + (p.on ? '<button type="button" class="btn ghost" data-off>Disconnect</button>' : "") + "</div>";
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const cfg = {}; $$("input", f).forEach((i) => { cfg[i.dataset.k] = i.value; });
        const b = $("button[type=submit]", f); b.disabled = true; b.textContent = "Checking"; $(".err", f).textContent = "";
        const r = await api.intSave({ id: p.id, cfg }).catch(() => ({ ok: false, error: "That didn't work. Try again." }));
        b.disabled = false; b.textContent = p.on ? "Save" : "Connect";
        if (!r || !r.ok) { $(".err", f).textContent = (r && r.error) || "That didn't work."; return; }
        intOpen = null; renderInt(r.view); react("fait", 1500); say(p.name + " connected."); toast("Connected to " + p.name);
      });
      const off = $("[data-off]", f);
      if (off) off.addEventListener("click", async () => { intOpen = null; renderInt(await api.intRemove(p.id)); say(p.name + " disconnected."); });
      c.append(f);
    }
    box.append(c);
  }
}
if (!WEB) {
  $("#int-sync").addEventListener("click", async () => { const b = $("#int-sync"); b.disabled = true; renderInt(await api.intSync()); b.disabled = false; toast("Synced"); });
  api.onIntegrations((v) => renderInt(v));
  if (api.onToast) api.onToast((m) => toast(m));
}

/* ---------- Self-test hooks ---------- */
window.__hubTest = {
  go, welcomeNext,
  dial: (m) => { setFocus(m, "user"); return FOCUS_MIN; },
  size: (px) => { setSize(px, "commit"); return SET.size; },
  info: () => ({ view, size: SET.size, tint: SET.tint, focusMin: FOCUS_MIN, tasks: TASKS.length, awake: AWAKE, mode: FST.mode, voice: $("#voice").textContent }),
  agents: () => ({ items: $$("#cv-board .cvc, #cv-projects .cvc").length, cols: $$("#cv-board .bcol").map((c) => c.querySelectorAll(".cvc").length), sheet: ($("#cv-sheet h2") || {}).textContent || "", perm: !!$("#cv-sheet .sh-perm:not([hidden])"), legend: $$("#ag-legend .lg").length, waiting: $("#nav-agents").textContent, claude: $("#conn-claude .c-st").textContent, ext: $("#ext-st").textContent, chat: $("#conn-chatgpt .c-st").textContent }),
  convs: () => ({ items: $$("#cv-board .cvc").map((b) => b.querySelector("b").textContent + " | " + b.querySelector("small").textContent + (b.classList.contains("unread") ? " | unread" : "") + (b.querySelector(".logo svg") ? " | logo" : "")), sheet: ($("#cv-sheet h2") || {}).textContent || "", buttons: $$("#cv-sheet .sh-acts .btn").map((b) => b.textContent) }),
  viewFirst: () => { let b = $$("#cv-sheet .sh-acts .btn").find((x) => /Viewed/.test(x.textContent)); if (!b) { const c = $("#cv-board .cvc.unread.st-done"); if (c) c.click(); b = $$("#cv-sheet .sh-acts .btn").find((x) => /Viewed/.test(x.textContent)); } if (b) b.click(); return !!b; },
  openFirst: () => { const b = $("#cv-sheet .sh-open"); if (b) b.click(); return !!b; },
  view: (v) => { const b = $('[data-cvv="' + v + '"]'); if (b) b.click(); return cvView; },
  select: (id) => { cvSel = id; renderConvs(); return ($("#cv-sheet h2") || {}).textContent || ""; },
  board: () => $$("#cv-board .bcol").map((c) => c.querySelector("h3 span").textContent + ": " + [...c.querySelectorAll(".cvc b")].map((b) => b.textContent).join(", ")),
  projects: () => $$("#cv-projects .pgrp").map((g) => g.querySelector(".pn").textContent + " (" + g.querySelectorAll(".cvc").length + ")"),
  sheet: () => ({ title: ($("#cv-sheet h2") || {}).textContent || "", state: ($("#cv-sheet .sh-st") || {}).innerText || "", kv: $$("#cv-sheet .sh-kv > div").map((d) => d.innerText.replace(/\n+/g, ": ")), segs: $$("#cv-sheet .sh-line .bar i").length, perm: ($("#cv-sheet .sh-perm:not([hidden]) p") || {}).innerText || "", acts: $$("#cv-sheet .sh-acts .btn").map((b) => b.textContent) }),
  permClick: (ans) => { const b = $("#cv-sheet .sh-perm:not([hidden]) " + (ans === "allow" ? ".ok" : ".no")); if (b) b.click(); return !!b; },
  logos: () => ({ conn: $$(".conn .c-ico.logo svg").length, int: $$("#int-list .logo svg").length, quiet: $$("#quiet-apps i.lg svg").length, music: $$("#mu-svc .logo svg").length }),
  music: () => ({ st: $("#mu-st").textContent, play: $("#mu-play").textContent, disabled: $("#mu-play").disabled, clip: $("#mu-clip").hidden ? "" : $("#mu-clip-t").textContent }),
  openConv: (id) => openConvInHub(id),
  review: () => ({ cells: $$("#r-heat i").length, tips: $$("#r-tips li").map((l) => l.textContent), total: $("#r-total").textContent }),
  team: () => ({ inTeam: !$("#tm-in").hidden, name: $("#tm-name").textContent, rows: $$("#tm-pol li").length }),
  keys: () => $$(".key-row .kbtn").map((b) => b.textContent),
  quiet: () => ({ apps: $$("#quiet-apps .qa").length, on: $$('#quiet-apps .qa[aria-pressed="true"]').length, more: $$("#quiet-more .qa").length }),
  ints: () => $$("#int-list .int").length,
  openInt: (id) => { intOpen = id; renderInt(); return $$("#int-list form input").length; },
  mode: (m) => { const b = $(`.mode[data-mode="${m}"]`); if (b) b.click(); return MODE; }
};

/* ======================= 0.8.0 (hub) ======================= */
/* ---------- V1: light by day, dark from 21:00 (or Windows, or always one of them) ---------- */
const DARK_Q = matchMedia("(prefers-color-scheme: dark)");
let themeHour = null;   // tests only: pretend it's this hour
function themeDark(t) {
  t = t || "time";
  if (t === "dark") return true; if (t === "light") return false;
  if (t === "system") return DARK_Q.matches;
  const h = themeHour != null ? themeHour : new Date().getHours();
  return h >= 21 || h < 7;
}
function applyTheme(fade) {
  const r = document.documentElement, dk = themeDark(SET.theme);
  if (r.classList.contains("dark") === dk) return;
  if (fade && !matchMedia("(prefers-reduced-motion: reduce)").matches) { r.classList.add("theme-fade"); setTimeout(() => r.classList.remove("theme-fade"), 650); }
  r.classList.toggle("dark", dk);
}
applyTheme();
DARK_Q.addEventListener("change", () => applyTheme(true));
setInterval(() => applyTheme(true), 30000);
const THEME_NOTE = { time: "Light from 7:00, dark from 21:00.", system: WEB ? "Same as your device." : "Same as Windows: Settings, Personalization, Colors.", light: "Always light.", dark: "Always dark." };
const THEME_SAY = { time: "Light by day, dark from 21:00.", system: WEB ? "I'll follow your device." : "I'll follow Windows.", light: "Light it is.", dark: "Night mode." };
if (WEB) $("#theme-sys").textContent = "Follow device";
function setTheme(t) { SET.theme = t; api.setSettings({ theme: t }); applyTheme(true); say(THEME_SAY[t]); hero.v.poke(); syncControls(); }
$$("#seg-theme [data-v]").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.v)));

/* ---------- V3: Next up ---------- */
let SLOT = null;
const shortT = (x, n = 34) => (x.length > n ? x.slice(0, n - 1) + "…" : x);
const nextTask = () => todays().find((t) => !t.done);
function renderNext(anim) {
  const pane = $("#next-pane"); if (!pane) return;
  const t = nextTask(), TD = todays(), left = TD.filter((x) => !x.done), run = FST.mode !== "repos";
  pane.classList.toggle("empty", !t);
  if (anim && !matchMedia("(prefers-reduced-motion: reduce)").matches) { pane.classList.remove("swap"); void pane.offsetWidth; pane.classList.add("swap"); }
  const st = $("#nx-start");
  st.disabled = !!t && run;
  if (!t) {
    $("#nx-text").textContent = TD.length ? "All done for today." : "Nothing on the list yet.";
    $("#nx-meta").textContent = TD.length ? "Add a task to keep going." : "Add a task, then start a focus on it.";
    st.textContent = "Add a task"; $("#nx-later").hidden = true;
  } else {
    $("#nx-text").textContent = t.text;
    $("#nx-meta").textContent = run ? (FST.mode === "pause" ? "On a break." : "A focus is running.") : left.length === 1 ? "The last one for today." : "Top " + Math.min(3, left.length) + " · " + left.length + " left today";
    st.textContent = run ? (FST.mode === "pause" ? "On a break" : "Focus running") : "Start " + FOCUS_MIN + " min";
    $("#nx-later").hidden = left.length < 2;
    const c = $("#nx-done"); c.classList.remove("on"); c.setAttribute("aria-checked", "false"); c.setAttribute("aria-label", "Mark “" + t.text + "” done");
  }
  const sl = $("#nx-slot");
  if (sl) {
    sl.hidden = WEB || !SLOT;
    if (SLOT) { sl.textContent = ""; const sp = document.createElement("span"); sp.textContent = "Best slot held: " + SLOT.from + ":00–" + SLOT.to + ":00. Your focus starts on its own."; const b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = "Let it go"; b.addEventListener("click", () => { api.slotDrop(); SLOT = null; renderNext(false); say("Slot released."); }); sl.append(sp, b); }
  }
}
$("#nx-start").addEventListener("click", () => {
  const t = nextTask();
  if (!t) { go("tasks"); setTimeout(() => $("#t-new").focus(), 60); return; }
  if (FST.mode !== "repos") return;
  api.focusStart(FOCUS_MIN, t.text); react("focus", 900); say(FOCUS_MIN + " min on “" + shortT(t.text, 26) + "”.");
});
$("#nx-later").addEventListener("click", () => {
  const t = nextTask(); if (!t) return;
  const left = todays().filter((x) => !x.done), last = left[left.length - 1];
  if (last && last !== t && moveTask(t.id, last.id, true)) { pushTasks(); renderTasks(); renderNext(true); hero.v.lookT.set(0.9, 0); lastPointer = performance.now(); const n = nextTask(); say(n ? "Later, then. Next: " + shortT(n.text, 24) : "Later, then."); }
});
$("#nx-done").addEventListener("click", () => {
  const t = nextTask(); if (!t) return;
  const c = $("#nx-done"); c.classList.add("on"); c.setAttribute("aria-checked", "true");
  t.done = true; pushTasks(); react("fait", 1600);
  setTimeout(() => { renderTasks(); renderNext(true); const l = todays().filter((x) => !x.done).length; if (!l) hero.v.burst(true); say(l ? "Done! " + l + " to go." : "All done. Nice work!"); }, 380);
});

/* ---------- A3: the day on a line ---------- */
let DAY = null, dayT = 0;
function loadDay() { if (WEB || !api.dayGet) return; const now = Date.now(); if (now - dayT < 800) return; dayT = now; api.dayGet().then((d) => { DAY = d; renderDay(); }).catch(() => {}); }
function renderDay() {
  const strip = $("#day-strip"); if (!strip || WEB || !DAY) return;
  const d = DAY, now = Date.now(), base = new Date(); base.setHours(0, 0, 0, 0);
  const all = [...d.focus, ...d.breaks, ...d.distract].map((x) => x[0]);
  const firstH = all.length ? new Date(Math.min(...all)).getHours() : 7, nowH = new Date().getHours();
  const h0 = Math.min(7, firstH), h1 = Math.min(24, Math.max(22, nowH + 1));
  const T0 = base.getTime() + h0 * 3600000, T1 = base.getTime() + h1 * 3600000, span = T1 - T0;
  const x = (t) => clamp((t - T0) / span * 100, 0, 100);
  strip.textContent = "";
  const seg = (cls, a, b, title) => { const i = document.createElement("i"); i.className = cls; i.style.left = x(a).toFixed(2) + "%"; i.style.width = Math.max(0.35, x(b) - x(a)).toFixed(2) + "%"; i.title = title; strip.append(i); };
  let fMin = 0;
  for (const [s, m] of d.focus) { fMin += m; seg("f", s, s + m * 60000, hhmm(s) + " · " + Math.round(m) + " min of focus"); }
  for (const [s, m] of d.breaks) seg("b", s, s + m * 60000, hhmm(s) + " · " + Math.round(m) + "-min break");
  if (FST.mode !== "repos" && FST.end) { const s0 = FST.end - FST.dur; seg(FST.mode === "focus" ? "f live" : "b", s0, now, FST.mode === "focus" ? "Focus running since " + hhmm(s0) : "Break since " + hhmm(s0)); }
  for (const [t, k] of d.distract) { const i = document.createElement("i"); i.className = "d"; i.style.left = x(t).toFixed(2) + "%"; i.title = hhmm(t) + " · " + (k ? k.charAt(0).toUpperCase() + k.slice(1) : "A distraction"); strip.append(i); }
  const nw = document.createElement("i"); nw.className = "now"; nw.style.left = x(now).toFixed(2) + "%"; nw.title = "Now, " + hhmm(now); strip.append(nw);
  const ax = $("#day-ax"); ax.textContent = "";
  for (let h = h0; h <= h1; h += 3) { const sp = document.createElement("span"); sp.textContent = (h % 24) + ":00"; sp.style.left = ((h - h0) * 3600000 / span * 100).toFixed(2) + "%"; ax.append(sp); }
  if ((h1 - h0) % 3) { const sp = document.createElement("span"); sp.textContent = (h1 % 24) + ":00"; sp.style.left = "100%"; ax.append(sp); }
  const n = d.focus.length, nb = d.breaks.length, nd = d.distract.length;
  $("#day-note").textContent = !n && !nb && !nd ? "Nothing yet today. Your focus sessions, breaks and distractions show up here as the day goes." :
    Math.round(fMin) + " min of focus in " + n + (n === 1 ? " session" : " sessions") + ", " + nb + (nb === 1 ? " break" : " breaks") + ", " + nd + (nd === 1 ? " distraction" : " distractions") + ".";
}
setInterval(() => { if (!WEB && view === "home" && !document.hidden) renderDay(); }, 60000);

/* ---------- T3: the evening wrap-up ---------- */
let WRAP = null;
function openWrap() {
  const TD = todays(), done = TD.filter((t) => t.done), left = TD.filter((t) => !t.done);
  WRAP = new Map(left.map((t) => [String(t.id), "tomorrow"]));
  $("#wrap-d").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  $("#wrap-sum").textContent = !TD.length ? "Nothing on today's list." : done.length + " done, " + left.length + " left." + (left.length ? " Where does each one go?" : " A clean day.");
  const dn = $("#wrap-done"); dn.textContent = "";
  done.slice(0, 12).forEach((t) => { const sp = document.createElement("span"); sp.textContent = shortT(t.text, 30); dn.append(sp); });
  if (done.length > 12) { const sp = document.createElement("span"); sp.textContent = "+" + (done.length - 12); dn.append(sp); }
  const ul = $("#wrap-list"); ul.textContent = "";
  if (!left.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = "Nothing left over. Well done."; ul.append(li); }
  left.forEach((t) => {
    const li = document.createElement("li"), b = document.createElement("b"), seg = document.createElement("div");
    b.textContent = t.text; seg.className = "seg"; seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Where “" + t.text + "” goes");
    for (const [v, n] of [["tomorrow", "Tomorrow"], ["drop", "Drop"], ["keep", "Keep"]]) {
      const x = document.createElement("button"); x.type = "button"; x.setAttribute("role", "radio"); x.dataset.v = v; x.textContent = n; x.setAttribute("aria-checked", String(v === "tomorrow"));
      x.addEventListener("click", () => { WRAP.set(String(t.id), v); seg.querySelectorAll("button").forEach((y) => y.setAttribute("aria-checked", String(y === x))); });
      seg.append(x);
    }
    li.append(b, seg); ul.append(li);
  });
  $("#wrap").hidden = false; react("fait", 1200); say(left.length ? "Here's your day." : "What a day.");
  setTimeout(() => { const f = $("#wrap-list button") || $("#wrap-go"); if (f) f.focus(); }, 60);
}
function closeWrap() { $("#wrap").hidden = true; WRAP = null; }
function applyWrap() {
  if (!WRAP) return closeWrap();
  const tk = tomorrowKey(); let moved = 0, dropped = 0;
  TASKS = TASKS.filter((t) => {
    if (!isToday(t)) return true;
    if (t.done) return false;
    const c = WRAP.get(String(t.id));
    if (c === "drop") { dropped++; return false; }
    if (c === "tomorrow") { t.day = tk; moved++; }
    return true;
  });
  pushTasks(); renderTasks(); closeWrap();
  hero.v.fidget("yawn"); say(moved ? "Good night. " + moved + (moved > 1 ? " tasks wait" : " task waits") + " for tomorrow." : "Good night. See you tomorrow.");
  if (api.goodNight) api.goodNight();
}
$("#wrap-go").addEventListener("click", applyWrap);
$("#wrap-cancel").addEventListener("click", () => { closeWrap(); say("Later, then."); });
$("#wrap").addEventListener("click", (e) => { if (e.target === $("#wrap")) closeWrap(); });
$("#wrap-now").addEventListener("click", openWrap);
$$("#wrap-at [data-v]").forEach((b) => b.addEventListener("click", () => { SET.wrapAt = b.dataset.v; api.setSettings({ wrapAt: SET.wrapAt }); say(SET.wrapAt ? "I'll wrap up the day at " + SET.wrapAt + "." : "No evening wrap-up, then."); hero.v.poke(); syncControls(); }));

/* ---------- F5: focus sessions in a row ---------- */
function chainNote() {
  const el = $("#chain-note"); if (!el) return;
  const n = SET.chain || 1;
  el.textContent = n === 1 ? "One at a time." : n + " × " + FOCUS_MIN + " min, " + (SET.breakMin || 5) + "-min breaks between, then 15 min off. Each one starts on its own.";
}
$$("#seg-chain [data-v]").forEach((b) => b.addEventListener("click", () => { const n = +b.dataset.v; SET.chain = n; api.setSettings({ chain: n }); hero.v.poke(); say(n === 1 ? "One focus at a time." : n + " in a row. I'll run the breaks."); syncControls(); }));

/* ---------- A2: profiles in one click ---------- */
const PROFILES = {
  calm: { bubbles: true, watch: true, watchAlways: false, throwing: false, block: false, graceMin: 10 },
  coach: { bubbles: true, watch: true, watchAlways: true, throwing: true, block: false, graceMin: 10 },
  strict: { bubbles: true, watch: true, watchAlways: true, throwing: true, block: true, graceMin: 5 }
};
const PROF_SAY = { calm: "Calm. I only watch during a focus.", coach: "Coach. I'll nudge you all day.", strict: "Strict. Distracting sites stay shut in a focus.", custom: "Tune the switches below." };
const profileNow = () => Object.keys(PROFILES).find((p) => Object.entries(PROFILES[p]).every(([k, v]) => (isLocked(k) ? true : SET[k] === v))) || "custom";
$$("#profiles .prof").forEach((b) => b.addEventListener("click", () => {
  const p = b.dataset.p;
  b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump");
  if (p === "custom") { say(PROF_SAY.custom); const f = $("#feats .switch"); if (f) f.focus(); return; }
  const patch = {}; for (const [k, v] of Object.entries(PROFILES[p])) if (!isLocked(k)) patch[k] = v;
  Object.assign(SET, patch); api.setSettings(patch); say(PROF_SAY[p]); react(p === "strict" ? "colere" : p === "calm" ? "repos" : "fait", 1400); syncControls();
}));

/* ---------- M5: her menu, your way ---------- */
const ARC_ALL = [
  ["tasks", "Today", '<path d="M3.8 6.1l1.4 1.4 2.6-2.7M3.8 12.6l1.4 1.4 2.6-2.7M10.4 6.4h6M10.4 12.9h6"/>'],
  ["focus", "Focus", '<circle cx="10" cy="11.2" r="5.8"/><path d="M10 8.3v3.1l2 1.3M8.4 3.4h3.2M10 3.4v2"/>'],
  ["agents", "Agents", '<path d="M10 2.4v2.5"/><rect x="4.3" y="5" width="11.4" height="9.6" rx="3.1"/><path d="M2.7 8.6v3M17.3 8.6v3M8.2 12.3h3.6"/><circle cx="7.7" cy="9.4" r=".6"/><circle cx="12.3" cy="9.4" r=".6"/>'],
  ["music", "Music", '<path d="M8 14.6V5.4l7.2-1.7v9.1"/><circle cx="6.1" cy="14.6" r="1.9"/><circle cx="13.3" cy="12.8" r="1.9"/>'],
  ["app", "App", '<path d="M3.5 6.5h13M3.5 13.5h13"/><circle cx="12.6" cy="6.5" r="1.9"/><circle cx="7.4" cy="13.5" r="1.9"/>'],
  ["brk", "Break", '<path d="M4.2 8.6h9.2v3a4.6 4.6 0 0 1-9.2 0z"/><path d="M13.4 9.6h1.1a1.9 1.9 0 0 1 0 3.8h-1.4M7.4 3.4c-.6.8.6 1.5 0 2.4M10.4 3.4c-.6.8.6 1.5 0 2.4"/>'],
  ["quick", "Add task", '<path d="M10 4.6v10.8M4.6 10h10.8"/>'],
  ["week", "Your week", '<rect x="3.2" y="3.6" width="13.6" height="12.8" rx="3"/><path d="M6.7 13v-2.4M10 13V7.4M13.3 13V9.4"/>']
];
const arcNow = () => (Array.isArray(SET.arc) && SET.arc.length >= 3 ? SET.arc : ["tasks", "focus", "agents", "music", "app"]);
(function buildArcPick() {
  const box = $("#arc-pick"); if (!box) return;
  for (const [id, name, svg] of ARC_ALL) {
    const b = document.createElement("button"); b.type = "button"; b.dataset.id = id; b.setAttribute("aria-pressed", "false");
    b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true">' + svg + "</svg>"; b.append(name);
    b.addEventListener("click", () => {
      const cur = arcNow(), on = cur.includes(id);
      if (on && cur.length <= 3) { say("She needs at least three."); return; }
      if (!on && cur.length >= 5) { say("Five at most. Take one off first."); return; }
      const next = ARC_ALL.map((a) => a[0]).filter((x) => (x === id ? !on : cur.includes(x)));
      SET.arc = next; api.setSettings({ arc: next }); hero.v.poke();
      say((on ? "Off the menu: " : "On the menu: ") + name + ".");
      syncControls();
    });
    box.append(b);
  }
})();

/* ---------- all the 0.8 controls follow the settings ---------- */
function sync080() {
  $$("#seg-theme [data-v]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === (SET.theme || "time"))));
  const tn = $("#theme-note"); if (tn) tn.textContent = THEME_NOTE[SET.theme || "time"];
  $$("#seg-chain [data-v]").forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.v === (SET.chain || 1))));
  chainNote();
  const wa = SET.wrapAt == null ? "18:30" : SET.wrapAt;
  $$("#wrap-at [data-v]").forEach((b) => { const on = b.dataset.v === wa; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); });
  const pn = profileNow(); $$("#profiles .prof").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.p === pn)));
  const arc = arcNow(); let n = 0;
  $$("#arc-pick button").forEach((b) => { const on = arc.includes(b.dataset.id); b.setAttribute("aria-pressed", String(on)); if (on) b.dataset.n = ++n; else delete b.dataset.n; b.disabled = !on && arc.length >= 5; });
  const an = $("#arc-n"); if (an) an.textContent = arc.length + " of 5";
}

/* ---------- A1: Ctrl + K, every page and command from the keyboard ---------- */
const PI = {
  go: '<path d="M7.5 5l5 5-5 5"/>', focus: '<circle cx="10" cy="11" r="5.6"/><path d="M10 8.3v2.9l1.9 1.2"/>', stop: '<rect x="6" y="6" width="8" height="8" rx="1.6"/>',
  add: '<path d="M10 4.6v10.8M4.6 10h10.8"/>', brk: '<path d="M4.2 8.6h9.2v3a4.6 4.6 0 0 1-9.2 0z"/><path d="M13.4 9.6h1.1a1.9 1.9 0 0 1 0 3.8h-1.4"/>',
  set: '<rect x="3" y="6.4" width="14" height="7.2" rx="3.6"/><circle cx="13.4" cy="10" r="1.6"/>', theme: '<path d="M14.8 12.6A6 6 0 0 1 7.4 5.2a6 6 0 1 0 7.4 7.4z"/>',
  moon: '<path d="M14.8 12.6A6 6 0 0 1 7.4 5.2a6 6 0 1 0 7.4 7.4z"/>', wrap: '<path d="M4 14.5h12M6.5 11.5a3.5 3.5 0 0 1 7 0M10 4.5v2M4.6 7.6l1.3 1.2M15.4 7.6l-1.3 1.2"/>',
  prof: '<circle cx="10" cy="7.4" r="2.8"/><path d="M4.8 16c.7-2.8 2.7-4.2 5.2-4.2s4.5 1.4 5.2 4.2"/>', sleep: '<path d="M6 6h5l-5 6h5M12.5 4.5h3l-3 3.5h3"/>'
};
function palItems(q) {
  q = q.trim(); const ql = q.toLowerCase(), out = [];
  const add = (g, t, ic, run, hint) => out.push({ g, t, ic, run, hint });
  const mAdd = /^(add|new|todo)\s+(.+)/i.exec(q), mNum = /^(\d{1,3})(\s*(min|m|minutes?))?$/i.exec(q);
  if (mAdd) add("Tasks", "Add “" + mAdd[2].trim().slice(0, 120) + "” to today's list", "add", () => { TASKS.push({ id: Date.now() + Math.random(), text: mAdd[2].trim().slice(0, 120), done: false }); pushTasks(); renderTasks(); hero.v.poke(); say("Added. " + todays().filter((t) => !t.done).length + " on the list."); }, "Enter");
  if (mNum) { const m = clamp(Math.round(+mNum[1] / 5) * 5, 5, 120); add("Focus", "Start a " + m + "-min focus", "focus", () => { setFocus(m, "user"); startFocus(); }); }
  if (FST.mode === "focus") add("Focus", "Stop the focus", "stop", () => api.focusStop());
  else if (FST.mode === "pause") add("Focus", "Skip the break", "stop", () => api.focusStop());
  else add("Focus", "Start a " + FOCUS_MIN + "-min focus", "focus", startFocus);
  const nt = nextTask(); if (nt && FST.mode === "repos") add("Focus", "Focus on “" + shortT(nt.text, 40) + "”", "focus", () => $("#nx-start").click());
  if (!WEB && api.breakStart && FST.mode !== "pause") add("Focus", "Take a " + (SET.breakMin || 5) + "-min break", "brk", () => api.breakStart());
  if (!mAdd) add("Tasks", "Add a task…", "add", () => { go("tasks"); setTimeout(() => $("#t-new").focus(), 60); });
  add("Tasks", "Wrap up the day", "wrap", openWrap);
  $$(".nav [data-view]").forEach((b) => { if (WEB && b.classList.contains("desk-only")) return; const c = b.cloneNode(true); c.querySelectorAll(".count, svg, " + (WEB ? ".desk-only" : ".web-only")).forEach((x) => x.remove()); add("Go to", c.textContent.trim(), "go", () => go(b.dataset.view)); });
  for (const [v, n] of [["time", "By time of day"], ["system", WEB ? "Follow device" : "Follow Windows"], ["light", "Light"], ["dark", "Dark"]]) add("Appearance", "Appearance: " + n, "theme", () => setTheme(v), (SET.theme || "time") === v ? "On" : "");
  if (!WEB) for (const p of ["calm", "coach", "strict"]) add("Profile", "Profile: " + p.charAt(0).toUpperCase() + p.slice(1), "prof", () => $(`#profiles [data-p="${p}"]`).click(), profileNow() === p ? "On" : "");
  $$(".switch[data-set]").forEach((sw) => {
    if (WEB && sw.closest(".desk-only")) return;
    const k = sw.dataset.set, lb = document.getElementById(sw.getAttribute("aria-labelledby") || ""), name = lb ? lb.textContent.replace(/\s+/g, " ").trim() : k;
    if (!name || out.some((o) => o.k === k)) return;
    add("Settings", name, "set", () => { setSetting(k, !SET[k]); }, SET[k] ? "On" : "Off"); out[out.length - 1].k = k;
  });
  if (!WEB) add("Vulqen", AWAKE ? "Hide Vulqen" : "Show Vulqen", "sleep", () => (AWAKE ? api.sleep() : api.wake()));
  if (!ql || mAdd || mNum) return out.filter((o, i) => !mAdd || i === 0).slice(0, mAdd ? 1 : 14);
  const words = ql.split(/\s+/);
  return out.filter((o) => { const h = (o.g + " " + o.t).toLowerCase(); return words.every((w) => h.includes(w)); }).slice(0, 14);
}
let PAL = [], palSel = 0;
function renderPal() {
  const ul = $("#pal-list"); ul.textContent = "";
  PAL = palItems($("#pal-q").value); palSel = clamp(palSel, 0, Math.max(0, PAL.length - 1));
  if (!PAL.length) { const li = document.createElement("li"); li.className = "none"; li.textContent = "Nothing found. Try “add …”, a number like 50, or a page name."; ul.append(li); return; }
  let g = null;
  PAL.forEach((o, i) => {
    if (o.g !== g && !$("#pal-q").value.trim()) { g = o.g; const h = document.createElement("li"); h.className = "grp"; h.textContent = g; h.setAttribute("aria-hidden", "true"); ul.append(h); }
    const li = document.createElement("li"); li.setAttribute("role", "option"); li.id = "pal-" + i; li.className = i === palSel ? "sel" : ""; li.setAttribute("aria-selected", String(i === palSel));
    li.innerHTML = '<span class="pi"><svg viewBox="0 0 20 20" aria-hidden="true">' + (PI[o.ic] || PI.go) + "</svg></span>";
    const t = document.createElement("span"); t.textContent = o.t; li.append(t);
    if (o.hint) { const em = document.createElement("em"); em.textContent = o.hint; li.append(em); }
    li.addEventListener("pointermove", () => { if (palSel !== i) { palSel = i; markPal(); } });
    li.addEventListener("click", () => runPal(i));
    ul.append(li);
  });
  $("#pal-q").setAttribute("aria-activedescendant", "pal-" + palSel);
}
function markPal() { $$("#pal-list li[role=option]").forEach((li, i) => { li.classList.toggle("sel", i === palSel); li.setAttribute("aria-selected", String(i === palSel)); }); const s = $("#pal-" + palSel); if (s) s.scrollIntoView({ block: "nearest" }); $("#pal-q").setAttribute("aria-activedescendant", "pal-" + palSel); }
function runPal(i) { const o = PAL[i]; if (!o) return; closePal(); setTimeout(() => o.run(), 30); }
function openPal() { if (!$("#welcome").hidden) return; $("#palette").hidden = false; $("#pal-q").value = ""; palSel = 0; renderPal(); $("#pal-q").focus(); hero.v.lookT.set(0.8, 0.3); lastPointer = performance.now(); }
function closePal() { $("#palette").hidden = true; }
$("#pal-q").addEventListener("input", () => { palSel = 0; renderPal(); });
$("#pal-q").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); palSel = (palSel + 1) % Math.max(1, PAL.length); markPal(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); palSel = (palSel - 1 + PAL.length) % Math.max(1, PAL.length); markPal(); }
  else if (e.key === "Enter") { e.preventDefault(); runPal(palSel); }
  else if (e.key === "Escape") { e.preventDefault(); closePal(); }
});
$("#palette").addEventListener("pointerdown", (e) => { if (e.target === $("#palette")) closePal(); });
$("#cmdk-open").addEventListener("click", openPal);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { if (typeof recording !== "undefined" && recording) return; e.preventDefault(); if ($("#palette").hidden) openPal(); else closePal(); }
  else if (e.key === "Escape" && !$("#wrap").hidden) closeWrap();
});

/* ---------- self-test hooks of 0.8 ---------- */
Object.assign(window.__hubTest, {
  theme: (t, hour) => { if (hour !== undefined) themeHour = hour; if (t) { SET.theme = t; } document.documentElement.classList.remove("dark"); applyTheme(); return { dark: document.documentElement.classList.contains("dark"), bg: getComputedStyle(document.body).backgroundImage.slice(0, 60), ink: getComputedStyle(document.body).color }; },
  themeReset: () => { themeHour = null; applyTheme(); return document.documentElement.classList.contains("dark"); },
  next: () => ({ text: $("#nx-text").textContent, meta: $("#nx-meta").textContent, start: $("#nx-start").textContent, later: !$("#nx-later").hidden, slot: $("#nx-slot").hidden ? "" : $("#nx-slot").textContent }),
  nextLater: () => { $("#nx-later").click(); return $("#nx-text").textContent; },
  nextDone: () => { $("#nx-done").click(); return true; },
  day: () => ({ segs: $$("#day-strip i.f").length, breaks: $$("#day-strip i.b").length, marks: $$("#day-strip i.d").length, now: !!$("#day-strip i.now"), axis: $$("#day-ax span").map((s) => s.textContent), note: $("#day-note").textContent }),
  loadDay: () => { dayT = 0; loadDay(); return true; },
  order: () => $$("#t-list .trow").map((li) => (li.querySelector(".tn") ? "#" + li.querySelector(".tn").textContent + " " : "") + li.querySelector(".ttext").textContent),
  seps: () => $$("#t-list .t-sep").length,
  later: () => ({ shown: !$("#t-later").hidden, items: $$("#t-later-list li span").map((s) => s.textContent), label: $("#t-later-s").textContent }),
  move: (i, j) => { const r = $$("#t-list .trow"); if (!r[i] || !r[j]) return false; moveTask(r[i].dataset.id, r[j].dataset.id, j > i); pushTasks(); renderTasks(); return true; },
  dragSim: async (i, j) => {
    const r = $$("#t-list .trow"), g = r[i] && r[i].querySelector(".tgrip"); if (!g || !r[j]) return false;
    const a = g.getBoundingClientRect(), b = r[j].getBoundingClientRect(), x = a.left + a.width / 2, y0 = a.top + a.height / 2, y1 = b.top + b.height / 2 + (j > i ? 6 : -6);
    const ev = (t, y) => new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, pointerType: "mouse" });
    g.dispatchEvent(ev("pointerdown", y0)); const ul = $("#t-list");
    for (let k = 1; k <= 6; k++) { ul.dispatchEvent(ev("pointermove", y0 + (y1 - y0) * k / 6)); await new Promise((res) => setTimeout(res, 16)); }
    ul.dispatchEvent(ev("pointerup", y1)); return true;
  },
  keyMove: (i, dir) => { const g = $$("#t-list .trow")[i]; if (!g) return false; g.querySelector(".tgrip").dispatchEvent(new KeyboardEvent("keydown", { key: dir > 0 ? "ArrowDown" : "ArrowUp", bubbles: true })); return true; },
  wrapOpen: () => { openWrap(); return { sum: $("#wrap-sum").textContent, done: $$("#wrap-done span").length, rows: $$("#wrap-list li b").map((b) => b.textContent) }; },
  wrapPick: (i, v) => { const s = $$("#wrap-list .seg")[i]; const b = s && s.querySelector(`[data-v="${v}"]`); if (b) b.click(); return !!b; },
  wrapGo: () => { $("#wrap-go").click(); return { open: !$("#wrap").hidden, tasks: TASKS.map((t) => t.text + (t.day ? " @" + t.day : "") + (t.done ? " ✓" : "")) }; },
  profile: (p) => { const b = $(`#profiles [data-p="${p}"]`); if (b) b.click(); return profileNow(); },
  profileNow: () => profileNow(),
  arcToggle: (id) => { const b = $(`#arc-pick [data-id="${id}"]`); if (b && !b.disabled) b.click(); return arcNow().slice(); },
  arcState: () => ({ arc: arcNow().slice(), n: $("#arc-n").textContent, disabled: $$("#arc-pick button:disabled").map((b) => b.dataset.id) }),
  chain: (n) => { const b = $(`#seg-chain [data-v="${n}"]`); if (b) b.click(); return { chain: SET.chain, note: $("#chain-note").textContent }; },
  palOpen: (q) => { openPal(); $("#pal-q").value = q || ""; palSel = 0; renderPal(); return PAL.map((o) => o.t + (o.hint ? " [" + o.hint + "]" : "")); },
  palKey: (k) => { $("#pal-q").dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); return { open: !$("#palette").hidden, sel: palSel }; },
  palClose: () => { closePal(); return true; },
  ctrlK: () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })); return !$("#palette").hidden; },
  look: () => ({ x: +hero.v.lookT.x.toFixed(2), y: +hero.v.lookT.y.toFixed(2), dir: $("#main").dataset.dir || "" }),
  go: (v) => { go(v); return view; }
});

/* ---------- Mail and calendar (0.8.3): unread mail, coming events, accounts ---------- */
let MAIL = null;
const ML_HELP = {
  "gmail.com": "Gmail: turn on 2-Step Verification, then myaccount.google.com/apppasswords. Or use the Google button: no password needed.",
  "yahoo.com": "Yahoo: Account security, Generate app password.", "yahoo.fr": "Yahoo: Account security, Generate app password.",
  "icloud.com": "iCloud: account.apple.com, Sign-In and Security, App-Specific Passwords.", "me.com": "iCloud: account.apple.com, Sign-In and Security, App-Specific Passwords.",
  "orange.fr": "Orange: your usual Orange mail password works.", "free.fr": "Free: your usual Free mail password works.", "gmx.fr": "GMX: turn on IMAP in the settings, then use your password.", "gmx.com": "GMX: turn on IMAP in the settings, then use your password.",
  "outlook.com": "Outlook and Hotmail: use the Outlook button instead.", "hotmail.com": "Outlook and Hotmail: use the Outlook button instead.", "hotmail.fr": "Outlook and Hotmail: use the Outlook button instead.", "live.com": "Outlook and Hotmail: use the Outlook button instead."
};
const mlBrand = (k) => (k === "google" ? "gmail" : k === "microsoft" || k === "outlook" ? "outlook" : k === "ics" ? "calendar" : "mail");
function mlWhen(t) {
  const d = new Date(t), now = new Date(), same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}
function mlDay(t) {
  const d = new Date(t), now = new Date(), tm = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === tm.toDateString()) return "Tomorrow";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}
function renderMail(v) {
  if (v) MAIL = v;
  const M = MAIL || { accounts: [], mails: [], events: [], unread: 0 };
  const nb = $("#nav-mail"); if (nb) { nb.textContent = M.unread > 99 ? "99+" : M.unread; nb.hidden = !M.unread; }
  if (!$("#ml-list")) return;
  $("#ml-n").textContent = M.unread ? M.unread + " unread" : "";
  // unread mail
  const L = $("#ml-list"); L.textContent = "";
  const mailAcc = M.accounts.filter((a) => a.mail);
  if (!M.mails.length) {
    const p = document.createElement("p"); p.className = "ml-empty";
    p.textContent = mailAcc.length ? "No unread mail. Nice." : "Connect an inbox on the right: Gmail, Outlook or any other email.";
    L.append(p);
  }
  for (const m of M.mails) {
    const b = document.createElement("button"); b.type = "button"; b.className = "ml-mail";
    b.innerHTML = logoHtml(mlBrand(m.kind), "ml-logo") + '<span class="ml-tx"><span class="ml-top"><b></b><time></time></span><span class="ml-sub"></span><small></small></span>';
    $("b", b).textContent = m.from || m.addr || "Unknown sender";
    $("time", b).textContent = mlWhen(m.t);
    $(".ml-sub", b).textContent = m.subject;
    $("small", b).textContent = m.snippet || (mailAcc.length > 1 ? m.account : "");
    b.title = m.account;
    b.addEventListener("click", () => { if (m.url) api.mailOpen(m.url); else toast("Open it in your mail app."); });
    if (m.kind === "outlook") b.title = m.account + (m.url === "olk:" ? " · opens the Outlook app" : " · opens Outlook on the web");
    L.append(b);
  }
  // coming events, by day
  const E = $("#ml-events"); E.textContent = "";
  if (!M.events.length) {
    const p = document.createElement("p"); p.className = "ml-empty";
    p.textContent = M.accounts.some((a) => a.cal) ? "Nothing in the next 7 days." : "Connect a calendar: Google, Outlook, or any calendar by its link.";
    E.append(p);
  }
  let day = "";
  const now = Date.now();
  for (const e of M.events) {
    const d = mlDay(e.start);
    if (d !== day) { day = d; const h = document.createElement("h3"); h.className = "ml-day"; h.textContent = d; E.append(h); }
    const r = document.createElement("div"); r.className = "ml-ev" + (e.start <= now && e.end > now ? " now" : "");
    r.innerHTML = '<span class="ml-time"></span><span class="ml-bar"></span>' + logoHtml(e.brand || "calendar", "ml-logo ml-evlogo") + '<span class="ml-tx"><b></b><small></small></span>';
    $(".ml-time", r).textContent = e.allDay ? "All day" : new Date(e.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (e.color) $(".ml-bar", r).style.background = e.color;
    $("b", r).textContent = e.title;
    $("small", r).textContent = [e.where && !/^https?:/.test(e.where) ? e.where : "", e.cal].filter(Boolean).join(" · ");
    if (e.join) { const j = document.createElement("button"); j.type = "button"; j.className = "btn sm"; j.textContent = "Join"; j.addEventListener("click", () => api.mailOpen(e.join)); r.append(j); }
    else if (e.url) { r.classList.add("click"); r.addEventListener("click", () => api.mailOpen(e.url)); }
    E.append(r);
  }
  // accounts
  const A = $("#ml-accounts"); A.textContent = "";
  for (const a of M.accounts) {
    const r = document.createElement("div"); r.className = "ml-a" + (a.err ? " bad" : "");
    r.innerHTML = logoHtml(a.brand || mlBrand(a.kind), "ml-logo") + '<span class="ml-tx"><b></b><small></small></span><button type="button" class="link">' + (a.waiting ? "Turn off" : "Remove") + "</button>";
    $("b", r).textContent = a.name;
    $("small", r).textContent = a.err || (a.live ? (a.waiting ? a.via : [a.unread ? a.unread + " unread" : "Inbox", a.via].join(" · ")) : [a.mail ? (a.unread ? a.unread + " unread" : "Inbox") : "", a.cal ? "Calendar" : ""].filter(Boolean).join(" · "));
    $("button", r).addEventListener("click", async () => { const x = await api.mailRemove(a.id); if (x) renderMail(x); toast(a.name + " removed."); });
    A.append(r);
  }
  $$("[data-ml]").forEach((b) => { b.classList.toggle("soon", b.dataset.ml === "google" && M.google === false); });
}
function mlNote(t, bad) { const n = $("#ml-note"); n.hidden = !t; n.textContent = t || ""; n.classList.toggle("bad", !!bad); }
function mlForm(id) { $$(".ml-form").forEach((f) => { f.hidden = f.id !== id || !f.hidden; }); mlNote(""); const f = id && $("#" + id); if (f && !f.hidden) { const i = $("input", f); if (i) i.focus(); } }
if (!WEB) {
  $$("[data-ml]").forEach((b) => b.addEventListener("click", async () => {
    const k = b.dataset.ml;
    if (k === "imap" || k === "ics") return mlForm("ml-" + k);
    mlForm(null);
    if (k === "microsoft" && MAIL && MAIL.microsoft === false) {
      // no Microsoft sign-in in this build: Vulqen reads the Outlook app and Outlook on the web instead
      b.disabled = true;
      const r = await api.mailConnect("outlook").catch(() => null);
      b.disabled = false;
      if (!r || r.error) { mlNote((r && r.error) || "Couldn't connect.", true); return; }
      renderMail(r); react("fait", 1500);
      mlNote("Outlook is on. Keep the Outlook app open on Mail, or outlook.com in Chrome or Edge with the Vulqen extension: I tell you when a mail arrives. For your Outlook calendar, add it with Calendar link.");
      say("Outlook is on. I'll tell you when a mail arrives.");
      return;
    }
    b.disabled = true; mlNote("Sign in in your browser, then come back here.");
    say("Sign in in your browser. I'll wait.");
    const r = await api.mailConnect(k).catch(() => null);
    b.disabled = false;
    if (!r || r.error) { mlNote((r && r.error) || "Couldn't connect.", true); return; }
    mlNote(""); renderMail(r); react("fait", 1500); say("Connected. Your mail and calendar are here now.");
  }));
  $$("[data-ml-cancel]").forEach((b) => b.addEventListener("click", () => mlForm(null)));
  $("#ml-imap input[name=email]").addEventListener("input", (e) => { const d = String(e.target.value).split("@")[1] || ""; $("#ml-imap-help").textContent = ML_HELP[d.toLowerCase()] || "Your mail provider gives an app password for apps like Vulqen. It is not always your usual password."; });
  for (const [id, kind] of [["ml-imap", "imap"], ["ml-ics", "ics"]]) $("#" + id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("button[type=submit]", f), d = Object.fromEntries(new FormData(f).entries());
    btn.disabled = true; mlNote(kind === "imap" ? "Checking the mailbox…" : "Reading the calendar…");
    const r = await api.mailConnect(kind, d).catch(() => null);
    btn.disabled = false;
    if (!r || r.error) { mlNote((r && r.error) || "Couldn't connect.", true); return; }
    f.reset(); f.hidden = true; mlNote(""); renderMail(r); react("fait", 1500);
  });
  $("#ml-refresh").addEventListener("click", async () => { const b = $("#ml-refresh"); b.disabled = true; const r = await api.mailRefresh().catch(() => null); b.disabled = false; if (r) renderMail(r); });
  $$("#seg-remind [data-v]").forEach((b) => b.addEventListener("click", () => { setSetting("remindMin", Number(b.dataset.v)); paintRemind(); }));
  api.onMail((v) => renderMail(v));
  api.mailView().then((v) => { if (v) renderMail(v); });
  setInterval(() => { if (view === "mail") renderMail(); }, 60000);
}
function paintRemind() { $$("#seg-remind [data-v]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.v) === Number(SET.remindMin)))); }

})();
