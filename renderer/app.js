(function () {
"use strict";
const api = window.vulqen;
const T = window.THREE;
const { Vulqen, makeEnv, TINTS } = window.VulqenKit;
const $ = (s) => document.querySelector(s);
const root = $("#root"), canvas = $("#mascot"), bar = $("#bar"), list = $("#list"), bub = $("#bubble"), dot = $("#dot");
const cards = { tasks: $("#card-tasks"), focus: $("#card-focus"), agents: $("#card-agents") };
const BR = window.VQBrands, Arc = window.VQArc;
// the real logo of a brand (Claude, ChatGPT, YouTube...) as a small tile; "" when it has none
function logoTile(id, cls) {
  if (id === "claudeai") id = "claude";
  if (!id || !BR || !BR.has(id)) return "";
  return '<span class="' + (cls || "blogo") + '"' + (BR.bg(id) ? ' style="background:' + BR.bg(id) + '"' : "") + ">" + BR.svg(id) + "</span>";
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DOTC = { repos: "#B9C4EE", focus: "#7FA6C2", pause: "#8CC7B0", fait: "#7CC2A6", colere: "#F2A39A" };
const MIN_STEP = 5, MAX_MIN = 120, THROW_EVERY = 3500;
let G = { ms: 96, W: 284, H: 484 };          // geometry, sent by the main process
let L = { h: "left", v: "up" };              // side the UI opens on
let SET = { bubbles: true, eyesFollow: true, idleLife: true, watch: true, watchAlways: true, graceMin: 10, throwing: true, confetti: true, autoBreak: true, breakMin: 5, tint: "lavender", sites: [], block: true, activeBreaks: true, agentBubbles: true };

/* ---------- 3D ---------- */
const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputEncoding = T.sRGBEncoding;
renderer.setClearColor(0x000000, 0);
renderer.debug.checkShaderErrors = false;   // 0.8.1
const scene = new T.Scene();
scene.environment = makeEnv(renderer);
const camera = new T.PerspectiveCamera(27, 1, 0.1, 50);
camera.position.set(0, 0.1, 7.4); camera.lookAt(0, -0.1, 0);
scene.add(new T.HemisphereLight(0xffffff, 0x7f88c4, 0.3));
const key = new T.DirectionalLight(0xffffff, 0.55); key.position.set(-2.5, 3.5, 4); scene.add(key);
const rim = new T.DirectionalLight(0xffffff, 0.45); rim.position.set(1.5, 2, -4); scene.add(rim);
const v = new Vulqen(); scene.add(v.world);
function size3D() { renderer.setSize(G.ms, G.ms, false); canvas.style.width = canvas.style.height = G.ms + "px"; try { sizeDrop(); } catch (_) {} }   // the drop canvas is set up further down
size3D();

let firstFrame = false, running = true, paused = false, last = performance.now(), time = 0, lastLook = 0, lastMotion = -1e9, held = false;
let loopQ = 0, loopT = 0;
const isDrag = () => { try { return !!dragging; } catch (_) { return false; } };
const vMoving = () => now0() - lastMotion < 1500 || !!v.fid || Math.abs(v.jigV) > 0.25 || Math.abs(v.jig) > 0.004 || v.sur > 0.04 || isDrag();
const now0 = () => performance.now();
// 0.8.1: 60 fps while she moves, ~20 at rest on a timer (no wake-up on every refresh of a 120 Hz screen), 4 checks a second when hidden
function queueLoop() {
  if (loopQ) return;
  if (!running || paused) { loopQ = -1; loopT = setTimeout(() => { loopQ = 0; queueLoop(); }, 250); return; }
  if (vMoving()) { loopQ = requestAnimationFrame((n) => { loopQ = 0; loop(n); }); return; }
  loopQ = -1; loopT = setTimeout(() => { loopQ = requestAnimationFrame((n) => { loopQ = 0; loop(n); }); }, Math.max(0, 44 - (now0() - last)));
}
function wakeLoop() { if (loopQ === -1) { clearTimeout(loopT); loopQ = 0; } lastMotion = now0(); queueLoop(); }
function loop(now) {
  queueLoop();
  const fast = now - lastMotion < 1500 || !!v.fid;            // full frame rate while she moves
  if (!running || paused || now - last < (fast ? 12 : 40)) return;   // ~20 frames a second at rest, 60 while she moves
  const dt = Math.min(0.06, (now - last) / 1000); last = now; time += dt;
  if (now - lastLook > 5000 && !held) v.lookT.set(Math.sin(time * 0.22) * 0.18, Math.sin(time * 0.17) * 0.07);
  if (S.base !== "repos") {
    const left = Math.max(0, S.focusEnd - Date.now());
    v.timerP = clamp(left / S.focusDur, 0, 1); v.timerText = fmt(left / 1000); v.timerWarn = S.base === "focus" && left < 60000;
  } else { v.timerP = 1; v.timerText = fmt(S.focusMin * 60); v.timerWarn = false; }
  v.update(dt, time);
  barStep(now);
  renderer.render(scene, camera);
  if (!firstFrame) { firstFrame = true; api.mark("first-frame"); }
}
queueLoop();

/* ---------- State ---------- */
const S = { chainI: 1, chainN: 1, chainNext: false, base: "repos", focusMin: 25, focusEnd: 0, focusDur: 25 * 60000, focusStart: 0, faitUntil: 0, angry: false, testUntil: 0, testState: null,
  distract: false, distractSince: 0, distractKey: "", gateFor: null, snoozeUntil: 0, sleeping: false, lastApplied: null, lastThrow: 0 };
function current() {
  const now = Date.now();
  if (now < S.testUntil) return S.testState;
  if (now < S.faitUntil) return "fait";
  if (S.angry) return "colere";
  return S.base;
}
function apply() {
  const s = current();
  if (s !== S.lastApplied) { v.setState(s); S.lastApplied = s; }
  dot.style.setProperty("--dot", DOTC[s] || DOTC.repos);
  dot.classList.toggle("alert", s === "colere");
  renderFocus();
}
function fmt(sec) { sec = Math.max(0, Math.ceil(sec)); return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0"); }
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/* ---------- Layout: the bar is an arc round her, from over her head down to her side, away from the nearest
   screen edges; cards open above the arc (everything mirrored when she is near another edge) ---------- */
const open = { bar: false, card: null };
let btns = [...bar.querySelectorAll("[data-act]:not([hidden])")];
const BTN = 42;
function anchor(el, x, edge) {
  el.style.left = Math.round(x) + "px";
  if (L.v === "up") { el.style.top = "auto"; el.style.bottom = Math.round(G.H - edge) + "px"; }
  else { el.style.bottom = "auto"; el.style.top = Math.round(edge) + "px"; }
}
function mascotBox() {
  const P = G.pad || 0, vm = G.vm || 0, mx = L.h === "left" ? G.W - G.ms - P : P, my = L.v === "up" ? G.H - G.ms - vm : vm;
  return { mx, my, cx: mx + G.ms / 2, cy: my + G.ms * 0.47 };
}
// the arc (renderer/arc.js): follows her shape with room to spare, its middle on the diagonal away from the nearest corner,
// button 0 at the end over her head (under her feet)
let arcMemo = null;
function arcGeo() {
  const left = L.h === "left", up = L.v === "up", { cx, cy } = mascotBox(), key = [G.ms, L.h, L.v, cx, cy].join();
  if (arcMemo && arcMemo.key === key) return arcMemo.g;
  const A = Arc.layout(G.ms, left, up, btns.length), rad = (a) => Arc.rad(A.s, a);
  const P = (a) => { const r = rad(a); return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }; };
  const g = { cx, cy, w: A.w, beta: A.beta, ang: (k) => A.angles[k], a0: A.a0, a1: A.a1, up, left, rad, P, Pt: P(A.beta) };
  arcMemo = { key, g };
  return g;
}
function layoutUI() {
  const { ms, W } = G, left = L.h === "left", up = L.v === "up";
  const { mx, my, cx } = mascotBox();
  canvas.style.left = mx + "px"; canvas.style.top = my + "px";
  const g = arcGeo();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k <= 32; k++) { const p = g.P(g.a0 + (g.a1 - g.a0) * k / 32); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  x0 = Math.floor(x0 - g.w); y0 = Math.floor(y0 - g.w); x1 = Math.ceil(x1 + g.w); y1 = Math.ceil(y1 + g.w);
  Object.assign(bar.style, { left: x0 + "px", top: y0 + "px", width: x1 - x0 + "px", height: y1 - y0 + "px" });
  btns.forEach((b, k) => {
    const p = g.P(g.ang(k));
    b.style.left = Math.round(p.x - BTN / 2 - x0) + "px"; b.style.top = Math.round(p.y - BTN / 2 - y0) + "px";
    b.style.setProperty("--d", Math.round(Math.abs(k - (btns.length - 1) / 2) * 34 + 10));   // they surface from the middle out, as the glass spreads
  });
  const P = G.pad || 4, edge = up ? y0 - 8 : y1 + 8;
  for (const k in cards) {
    const c = cards[k], cw = c.offsetWidth;
    const x = clamp(left ? cx + 36 - cw : cx - 36, P, W - cw - P);
    anchor(c, x, edge);
    c.style.setProperty("--tx", clamp(cx - x, 24, cw - 24) + "px");
  }
  if (open.bar && !anim && !barBusy) drawDrop(shapeAt({ geo: barGeo() }, 1), 1);   // the glass of the bar itself
  if (hovS.k != null) { hovS.a = g.ang(hovS.k); hovS.to = hovS.a; hovS.v = 0; placeHov(); }
  layoutBubble();
}
// is this point on the glass of the open bar?
function onBand(x, y) {
  const g = arcGeo(), r = Math.hypot(x - g.cx, y - g.cy), a = Math.atan2(y - g.cy, x - g.cx), lo = Math.min(g.a0, g.a1), hi = Math.max(g.a0, g.a1);
  for (const t of [a, a + Math.PI * 2, a - Math.PI * 2]) if (t >= lo && t <= hi && Math.abs(r - g.rad(t)) <= g.w) return true;
  return [g.a0, g.a1].some((t) => { const p = g.P(t); return Math.hypot(x - p.x, y - p.y) <= g.w; });
}
function layoutBubble() {
  const { ms, W } = G, left = L.h === "left", up = L.v === "up";
  const { my, cx } = mascotBox();
  const ww = bub.offsetWidth;
  const P = G.pad || 4, x = clamp(left ? cx + 26 - ww : cx - 26, P, W - ww - P);
  const els = [open.bar && bar, open.card && cards[open.card]].filter(Boolean);
  let edge;
  if (up) edge = (els.length ? Math.min(...els.map((e) => e.offsetTop)) : my + ms * 0.1) - 8;
  else edge = (els.length ? Math.max(...els.map((e) => e.offsetTop + e.offsetHeight)) : my + ms * 0.94) + 8;
  anchor(bub, x, edge);
  bub.style.setProperty("--tx", clamp(cx - x, 14, ww - 14) + "px");
}
const box = (el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
function sendRects() {
  const rs = [];
  if (open.bar) {
    const bx = bar.offsetLeft, by = bar.offsetTop;
    for (const b of btns) rs.push({ x: bx + b.offsetLeft - 5, y: by + b.offsetTop - 5, w: BTN + 10, h: BTN + 10 });
    const { mx, my } = mascotBox(), pad = Math.round(G.ms * 0.6);
    rs.push({ x: mx - pad, y: my - pad, w: G.ms + pad * 2, h: G.ms + pad * 2 });
  }
  if (open.card) rs.push(box(cards[open.card]));
  if (bub.classList.contains("ui")) rs.push(box(bub));
  for (const p of satHit) rs.push({ x: Math.round(p.x - p.r), y: Math.round(p.y - p.r), w: Math.round(p.r * 2), h: Math.round(p.r * 2) });
  api.setRects(rs);
}
function sendPanel() {
  requestAnimationFrame(() => {
    let r = null;
    for (const el of [open.bar && bar, open.card && cards[open.card]].filter(Boolean)) {
      const b = box(el);
      r = r ? { x: Math.min(r.x, b.x), y: Math.min(r.y, b.y), r: Math.max(r.r, b.x + b.w), b: Math.max(r.b, b.y + b.h) } : { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h };
    }
    api.panel({ open: open.bar, rect: r && { x: r.x, y: r.y, w: r.r - r.x, h: r.b - r.y } });
  });
}

/* ---------- Bar and cards ---------- */
let hideTimer = null;
function armAutoHide() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!open.bar || open.card) return;
    if (bar.matches(":hover")) armAutoHide(); else setBar(false);
  }, 9000);
}
/* Opening: the ring speeds up and lets go of a planet at its front side. From there it is one single movement:
   the planet becomes a drop of glass that keeps its speed, stretches as it flies, reaches the arc going outwards
   and flows along it both ways into the bar, with a little liquid wobble. Closing is the same drop, backwards.
   The drop, and then the bar's glass itself, are drawn on their own canvas (#drop), frame by frame, so nothing jumps. */
const dropEl = $("#drop"), dctx = dropEl.getContext("2d");
const V3 = new T.Vector3(), V3b = new T.Vector3();
const FLOW = 460, CLOSE = 950, WIND = 0.55;           // ms; the opening is quick (WIND: the ring's wind-up, faster than its own pace)
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let barTok = 0, barBusy = false, anim = null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function sizeDrop() { const r = Math.min(window.devicePixelRatio || 1, 2); dropEl.width = Math.round(G.W * r); dropEl.height = Math.round(G.H * r); dropEl.style.width = G.W + "px"; dropEl.style.height = G.H + "px"; }
sizeDrop();
function toScreen(w) {                                  // world point -> window pixels (+ pixels per world unit there)
  const dist = camera.position.distanceTo(w);
  V3b.copy(w).project(camera);
  const { mx, my } = mascotBox(), k = (G.ms / 2) / (dist * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
  return { x: mx + (V3b.x + 1) / 2 * G.ms, y: my + (1 - V3b.y) / 2 * G.ms, k };
}
function planetAt(i) {
  const p = v.planets[i];
  p.updateWorldMatrix(true, false); p.getWorldPosition(V3);
  const s = toScreen(V3);
  return { x: s.x, y: s.y, r1: p.geometry.parameters.radius * s.k };
}
function barGeo() { return arcGeo(); }
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const band = (a, b, t) => smooth((t - a) / (b - a));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// liquid settle: spreads gently (no jolt), flows 4 % past the ends at 75 %, then eases back onto them
const spring = (b) => (b < 0.75 ? 1.04 * (1 - Math.cos(Math.PI * b / 0.75)) / 2 : 1 + 0.04 * (1 - smooth((b - 0.75) / 0.25)));
const bez = (a, b, c, d, s) => { const m = 1 - s; return m * m * m * a + 3 * m * m * s * b + 3 * m * s * s * c + s * s * s * d; };
const bezD = (a, b, c, d, s) => { const m = 1 - s; return 3 * m * m * (b - a) + 6 * m * s * (c - b) + 3 * s * s * (d - c); };
// the drop comes from p: its head flows on along the arc the way it was going
const headsToA0 = (g, p) => (wrapA(g.beta - Math.atan2(p.y - g.cy, p.x - g.cx)) >= 0) === (g.a0 > g.beta);
/* the drop's shape at time tau (0 = planet leaving the ring, 1 = the bar): a tube of glass along a centre line.
   In flight it is a straight drop, round at both ends and thicker at its head; then its centre line bends onto the arc. */
const NP = 40;
function shapeAt(a, tau) {
  const g = a.geo, pts = [], ws = [];
  let hx = 0, hy = 0, rh = 0, tx = 0, ty = 0, rt = 0;
  if (tau < 1) {
    const Tsec = a.ms / 1000, P0 = a.P0, V0 = a.V0, Pt = g.Pt, nx = Math.cos(g.beta), ny = Math.sin(g.beta);
    const dist = Math.hypot(Pt.x - P0.x, Pt.y - P0.y);
    const v0 = Math.hypot(V0.x, V0.y) || 1, lc = Math.min(v0 * Tsec / 3, dist * 0.38), lin = Math.max(16, dist * 0.42);
    const C1 = { x: P0.x + V0.x / v0 * lc, y: P0.y + V0.y / v0 * lc };                             // leaves the way the planet was already going
    const C2 = { x: Pt.x - nx * lin, y: Pt.y - ny * lin };                                         // and reaches the arc going outwards, away from her
    const s = tau + tau * tau - tau * tau * tau, ds = 1 + 2 * tau - 3 * tau * tau;                 // eases out only: speed is continuous
    const x = bez(P0.x, C1.x, C2.x, Pt.x, s), y = bez(P0.y, C1.y, C2.y, Pt.y, s);
    const vx = bezD(P0.x, C1.x, C2.x, Pt.x, s) * ds / Tsec * a.dir, vy = bezD(P0.y, C1.y, C2.y, Pt.y, s) * ds / Tsec * a.dir;
    const sp = Math.hypot(vx, vy);
    if (sp > 1) { a.ux = vx / sp; a.uy = vy / sp; }
    const r = lerp(a.r0, g.w * 0.62, smooth(tau / 0.8)), st = Math.min(0.85, sp / 650);
    hx = x; hy = y; rh = r; tx = x - a.ux * r * (0.25 + 2.3 * st); ty = y - a.uy * r * (0.25 + 2.3 * st); rt = r * (1 - 0.5 * st);
  }
  const b = band(0.35, 1, tau);                                                                    // laid along the arc, while it still glides
  const e = b >= 1 ? 1 : a.springy ? spring(b) : smooth(b), e2 = 1 - Math.pow(1 - b, 2.4), flat = b > 0 && b < 1 ? 1 - 0.07 * Math.sin(Math.PI * b) : 1;
  const aT = a.headA0 ? g.a1 : g.a0, aH = a.headA0 ? g.a0 : g.a1;
  for (let k = 0; k <= NP; k++) {
    const f = k / NP, sx = lerp(tx, hx, f), sy = lerp(ty, hy, f), sw = lerp(rt, rh, f);
    if (b <= 0) { pts.push({ x: sx, y: sy }); ws.push(sw); continue; }
    const ta = lerp(aT, aH, f), ox = sx - g.cx, oy = sy - g.cy, rs = Math.hypot(ox, oy), as = Math.atan2(oy, ox);
    const an = e >= 1 && b >= 1 ? ta : as + wrapA(ta - as) * e, rA = g.rad(ta), rr = b >= 1 ? rA : rs + (rA - rs) * e;   // each bit of glass slides round her onto its place
    pts.push({ x: g.cx + rr * Math.cos(an), y: g.cy + rr * Math.sin(an) });
    ws.push(lerp(sw, g.w, e2) * flat);
  }
  return { pts, ws, mix: band(0.08, 0.8, tau), shine: 1 - band(0.25, 0.7, tau), lift: band(0.02, 0.3, tau) };
}
/* outline of a tube whose thickness changes along it: the envelope of its circles, with round ends */
function tubePath(pts, ws) {
  const n = pts.length - 1, s = [0];
  for (let i = 1; i <= n; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  dctx.beginPath();
  if (s[n] < 0.5) { const i = ws[0] >= ws[n] ? 0 : n; dctx.arc(pts[i].x, pts[i].y, Math.max(ws[0], ws[n]), 0, Math.PI * 2); return; }
  const Lp = [], Rp = [];
  for (let i = 0; i <= n; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n, i + 1);
    let tx = pts[i1].x - pts[i0].x, ty = pts[i1].y - pts[i0].y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const wp = clamp((ws[i1] - ws[i0]) / (s[i1] - s[i0] || 1), -0.95, 0.95), c = Math.sqrt(1 - wp * wp), w = ws[i], nx = -ty, ny = tx;
    Lp.push({ x: pts[i].x + w * (c * nx - wp * tx), y: pts[i].y + w * (c * ny - wp * ty) });
    Rp.push({ x: pts[i].x + w * (-c * nx - wp * tx), y: pts[i].y + w * (-c * ny - wp * ty) });
  }
  dctx.moveTo(Lp[0].x, Lp[0].y);
  for (let i = 1; i <= n; i++) dctx.lineTo(Lp[i].x, Lp[i].y);
  const H = pts[n], P = pts[0];
  dctx.arc(H.x, H.y, ws[n], Math.atan2(Lp[n].y - H.y, Lp[n].x - H.x), Math.atan2(Rp[n].y - H.y, Rp[n].x - H.x), true);   // round the front
  for (let i = n; i >= 0; i--) dctx.lineTo(Rp[i].x, Rp[i].y);
  dctx.arc(P.x, P.y, ws[0], Math.atan2(Rp[0].y - P.y, Rp[0].x - P.x), Math.atan2(Lp[0].y - P.y, Lp[0].x - P.x), true);   // round the back
  dctx.closePath();
}
const GLASS_L = [[244, 246, 255, 0.9], [222, 227, 249, 0.82], [205, 213, 243, 0.78]], GLASS_D = [[50, 56, 99, 0.95], [40, 45, 80, 0.94], [32, 36, 66, 0.94]], PLANET = [[255, 255, 255, 1], [246, 248, 255, 1], [221, 227, 248, 1]];
let GLASS = GLASS_L;
function drawDrop(sh, alpha) {
  const r = dropEl.width / G.W;
  dctx.setTransform(r, 0, 0, r, 0, 0); dctx.clearRect(0, 0, G.W, G.H);
  if (!sh || alpha <= 0) return;
  const { pts, ws } = sh, n = pts.length - 1;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  pts.forEach((p, i) => { x0 = Math.min(x0, p.x - ws[i]); x1 = Math.max(x1, p.x + ws[i]); y0 = Math.min(y0, p.y - ws[i]); y1 = Math.max(y1, p.y + ws[i]); });
  tubePath(pts, ws);
  const gr = dctx.createLinearGradient(x0 + (x1 - x0) * 0.3, y0, x0 + (x1 - x0) * 0.7, y1);
  [0, 0.55, 1].forEach((o, k) => { const c = PLANET[k].map((p, j) => lerp(p, GLASS[k][j], sh.mix)); gr.addColorStop(o, "rgba(" + c[0].toFixed(0) + "," + c[1].toFixed(0) + "," + c[2].toFixed(0) + "," + c[3].toFixed(3) + ")"); });
  const lift = sh.lift == null ? 1 : sh.lift;                                                     // no shadow while it is a planet on the ring
  dctx.globalAlpha = alpha;
  dctx.shadowColor = "rgba(20,24,60," + ((0.12 + 0.2 * sh.mix) * lift).toFixed(3) + ")";
  dctx.shadowBlur = (4 + 14 * sh.mix) * lift; dctx.shadowOffsetY = (2 + 5 * sh.mix) * lift;
  dctx.fillStyle = gr; dctx.fill();
  dctx.shadowColor = "transparent"; dctx.shadowBlur = 0; dctx.shadowOffsetY = 0;
  dctx.lineWidth = 1.4; dctx.strokeStyle = "rgba(24,28,66," + (0.16 * sh.mix).toFixed(3) + ")"; dctx.stroke();   // the glass's thin dark edge
  dctx.lineWidth = 0.9; dctx.strokeStyle = "rgba(255,255,255," + ((0.5 + 0.4 * (1 - sh.mix)) * (GLASS === GLASS_D ? 0.3 + 0.7 * (1 - sh.mix) : 1)).toFixed(3) + ")"; dctx.stroke();
  const H = pts[n], rh = ws[n];
  if (sh.shine > 0.02 && rh > 2.5) {                                                              // the little highlight of a water drop
    dctx.globalAlpha = alpha * sh.shine * 0.95; dctx.fillStyle = "#fff";
    dctx.beginPath(); dctx.ellipse(H.x - rh * 0.32, H.y - rh * 0.36, rh * 0.26, rh * 0.17, -0.6, 0, Math.PI * 2); dctx.fill();
  }
  dctx.globalAlpha = 1;
}
function barInstant(on) {
  anim = null; drawDrop(null, 0);
  bar.classList.remove("leaving");
  bar.classList.toggle("closed", !on); bar.classList.toggle("reveal", on);
  if (on) drawDrop(shapeAt({ geo: arcGeo() }, 1), 1); else v.restorePlanet();
}
/* called by the render loop after the 3D update, before the frame is drawn */
function barStep(now) {
  const a = anim; if (!a) return;
  lastMotion = performance.now();
  if (a.kind === "open") {
    if (a.phase === "wind") {
      const d = v.det; if (!d || d.phase !== "away" || !d.relPos) return;
      const p = toScreen(d.relPos), q = toScreen(V3.copy(d.relPos).addScaledVector(d.relVel, 0.01));
      let vx = (q.x - p.x) / 0.01, vy = (q.y - p.y) / 0.01; const sp = Math.hypot(vx, vy), cap = 520;
      if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
      layoutUI(); a.geo = arcGeo();
      a.P0 = { x: p.x, y: p.y }; a.V0 = { x: vx, y: vy }; a.ux = vx / (Math.hypot(vx, vy) || 1); a.uy = vy / (Math.hypot(vx, vy) || 1);
      a.r0 = Math.max(2, v.planets[a.i].geometry.parameters.radius * d.relScale * p.k);
      a.headA0 = headsToA0(a.geo, p);
      a.phase = "flow"; a.t0 = now;
    }
    if (a.phase === "flow") {
      const tau = Math.min(1, (now - a.t0) / a.ms);
      drawDrop(shapeAt(a, tau), 1);
      if (tau >= 0.6 && !a.shown) { a.shown = true; bar.classList.remove("closed"); bar.classList.add("reveal"); sendRects(); }   // the buttons surface while it settles
      if (tau >= 1) { anim = null; barBusy = false; armAutoHide(); }                                // the last frame is the bar's glass: it stays
    }
  } else {
    const u = Math.min(1, (now - a.t0) / a.ms), tau = 1 - (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2);   // leaves gently, lands gently
    const p = planetAt(a.i); a.P0 = { x: p.x, y: p.y };                                          // the ring brings her slot round to meet it
    a.r0 = Math.max(1.5, p.r1);
    drawDrop(shapeAt(a, tau), 1);
    if (u >= 1) { anim = null; drawDrop(null, 0); v.reattach(); barBusy = false; layoutUI(); }
  }
}
function openBar() {
  if (open.bar || barBusy || S.sleeping) return;
  const tok = ++barTok;
  open.bar = true; hideBubble(); api.focusMe();
  bar.classList.add("closed"); bar.classList.remove("reveal", "leaving");
  if (calm) { layoutUI(); sendPanel(); barInstant(true); layoutUI(); sendRects(); armAutoHide(); return; }
  barBusy = true; lastMotion = performance.now();                                                 // busy first: no glass before the drop
  layoutUI(); sendPanel();
  // spin the ring the way that throws the planet towards the arc
  const side = L.h === "left" ? -1 : 1, g = arcGeo(), fa = v.frontAngle(side);
  const p0 = toScreen(v.ringPoint(fa, V3)), pp = toScreen(v.ringPoint(fa + 0.1, V3));
  const spin = (pp.x - p0.x) * (g.Pt.x - p0.x) + (pp.y - p0.y) * (g.Pt.y - p0.y) >= 0 ? 1 : -1;
  const l = v.launch(side, spin, WIND);
  anim = { kind: "open", phase: "wind", i: l.i, ms: FLOW, dir: 1, springy: true, tok };
}
function closeBar(instant) {
  if (!open.bar) return;
  ++barTok;
  open.bar = false; clearTimeout(hideTimer);
  setCard(null, true); sendRects(); sendPanel();
  if (instant || calm || !v.det) { barInstant(false); barBusy = false; layoutUI(); return; }
  barBusy = true; lastMotion = performance.now();
  const g = arcGeo(), side = L.h === "left" ? -1 : 1; v.dock(); v.catchPlanet(CLOSE / 1000, side);
  const i = v.det ? v.det.i : 0, p = planetAt(i);
  anim = { kind: "close", i, ms: CLOSE, dir: -1, springy: false, geo: g, P0: { x: p.x, y: p.y }, V0: { x: side * 260, y: (g.up ? -1 : 1) * 160 }, r0: Math.max(1.5, p.r1), ux: 0, uy: 1, headA0: headsToA0(g, p), t0: performance.now() };
  drawDrop(shapeAt(anim, 1), 1);                             // the bar's glass becomes the drop again, the buttons sink away
  bar.classList.add("leaving");
  setTimeout(() => { if (!open.bar) { bar.classList.add("closed"); bar.classList.remove("leaving", "reveal"); } }, 130);
}
function setBar(on, instant) { if (on) openBar(); else closeBar(instant); }
/* A click right around her closes the bar; a click anywhere else on the screen leaves it open. */
document.addEventListener("pointerdown", (e) => {
  if (!open.bar || barBusy) return;
  if (e.target.closest && e.target.closest("#bar button, .card, #bubble")) return;
  if (e.target === canvas && overMascot(e)) return;
  if (onBand(e.clientX, e.clientY)) return;
  closeBar();
});
function setCard(name, quiet) {
  open.card = name;
  for (const k in cards) cards[k].classList.toggle("closed", k !== name);
  bar.querySelectorAll("[data-act]").forEach((b) => b.classList.toggle("on", b.dataset.act === name));
  if (name) hideBubble();
  if (!quiet) { layoutUI(); sendRects(); sendPanel(); }
}
/* hover: one pill of light glides along the arc to the service under the pointer (or the keyboard focus),
   on a soft spring, stretching a little along the curve while it moves */
const hov = bar.querySelector(".hov"), hovS = { k: null, a: 0, to: 0, v: 0, raf: 0, last: 0 };
function placeHov() {
  const g = arcGeo(), p = g.P(hovS.a), st = Math.min(0.34, Math.abs(hovS.v) * 0.05), t = hovS.a + Math.PI / 2;
  const x = p.x - BTN / 2 - bar.offsetLeft, y = p.y - BTN / 2 - bar.offsetTop;
  hov.style.transform = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px) rotate(" + t.toFixed(4) + "rad) scale(" + (1 + st).toFixed(3) + "," + (1 - st * 0.35).toFixed(3) + ") rotate(" + (-t).toFixed(4) + "rad)";
}
function hovStep(now) {
  hovS.raf = 0;
  const dt = Math.min(0.033, hovS.last ? (now - hovS.last) / 1000 : 0.016); hovS.last = now;
  const w = 15, x = hovS.a - hovS.to;                                       // a soft spring, barely past the target
  hovS.v += (-w * w * x - 2 * w * 0.86 * hovS.v) * dt; hovS.a += hovS.v * dt;
  placeHov();
  if (Math.abs(hovS.a - hovS.to) > 0.0008 || Math.abs(hovS.v) > 0.004) hovS.raf = requestAnimationFrame(hovStep);
  else { hovS.a = hovS.to; hovS.v = 0; hovS.last = 0; placeHov(); }
}
function hovTo(b) {
  if (!b || b.classList.contains("on")) { hov.classList.remove("on"); hovS.k = null; return; }
  const k = btns.indexOf(b), to = arcGeo().ang(k);
  if (!hov.classList.contains("on") || hovS.k == null) { hovS.a = to; hovS.v = 0; }   // arriving from outside: appears in place
  hovS.k = k; hovS.to = to; hov.classList.add("on");
  placeHov();
  if (!hovS.raf) { hovS.last = 0; hovS.raf = requestAnimationFrame(hovStep); }
}
bar.addEventListener("pointerover", (e) => { const b = e.target.closest("[data-act]"); if (b) hovTo(b); });
bar.addEventListener("pointerleave", () => hovTo(null));
bar.addEventListener("pointermove", (e) => {
  const b = e.target.closest("[data-act]"); if (!b || !hov.classList.contains("on")) return;
  const r = b.getBoundingClientRect(); hov.style.setProperty("--sx", Math.round(e.clientX - r.left) + "px"); hov.style.setProperty("--sy", Math.round(e.clientY - r.top) + "px");
});
bar.addEventListener("focusin", (e) => { const b = e.target.closest("[data-act]"); if (b && b.matches(":focus-visible")) hovTo(b); });
bar.addEventListener("focusout", () => { if (!bar.matches(":hover")) hovTo(null); });
bar.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act;
  if (a === "tasks" || a === "focus" || a === "agents") setCard(open.card === a ? null : a);
  else if (a === "app") { setBar(false); api.openHub(); }
  else if (a === "brk") { setBar(false); if (S.base === "pause") stopFocus(); else startBreak(SET.breakMin); }
  else if (a === "quick") { setCard(open.card === "tasks" ? null : "tasks"); setTimeout(() => { const i = $("#new"); if (i && open.card === "tasks") i.focus(); }, 80); }
  else if (a === "week") { setBar(false); api.openHub("review"); }
  else if (a === "music") toggleMusic();
  hovTo(bar.matches(":hover") ? b : null);
  armAutoHide();
});

/* ---------- Speech bubble ---------- */
let bubTimer = null;
function say(text, ms = 3500, action = null, brand = "", tone = "") {
  if (S.sleeping || tour.on) return;
  if (!action && (!SET.bubbles || open.card)) return;
  if (action && open.card) setBar(false, true);
  clearTimeout(bubTimer);
  bub.querySelector(".txt").textContent = text;
  bub.classList.toggle("done", tone === "done");
  setBubbleLogo(brand, tone === "done");
  const act = $("#bub-act");
  if (action) { act.textContent = action.label; act.onclick = () => { hideBubble(); action.run(); }; act.hidden = false; bub.classList.add("ui"); }
  else { act.hidden = true; act.onclick = null; bub.classList.remove("ui"); }
  bub.classList.remove("out");
  layoutBubble();
  if (ms) bubTimer = setTimeout(hideBubble, ms);
  sendRects();
}
function setBubbleLogo(brand, done) {
  const el = $("#bub-logo"), html = logoTile(brand, "bl") || (done ? '<span class="seal1"></span>' : "");
  el.innerHTML = html; el.hidden = !html; bub.classList.toggle("has-logo", !!html);
}
function hideBubble() { if (tour.on) return; bub.classList.add("out"); bub.classList.remove("ui"); sendRects(); }

/* ---------- First-launch tour: four short steps in her own bubble ---------- */
const TOUR = [
  { t: "Hi, I'm <b>Vulqen</b>. I live in this corner and keep your day on track." },
  { t: "<b>Click me</b> to open my menu: today's tasks, a focus timer, your AI agents, music and the full app.", bar: true },
  { t: "<b>Start a focus</b> and I guard it. Open YouTube or Netflix mid-focus and I'll ask if you really want to." },
  { t: "<b>Drag me</b> anywhere, or throw me. <b>Triple-click</b> or Ctrl+Alt+V puts me to sleep.", last: true }
];
const tour = { on: false, i: 0 };
function tourShow() {
  const st = TOUR[tour.i];
  setBubbleLogo("");
  bub.querySelector(".txt").innerHTML = st.t;
  $("#bub-act").hidden = true;
  document.querySelectorAll("#tour-dots i").forEach((d, k) => d.classList.toggle("on", k === tour.i));
  $("#tour-next").textContent = st.last ? "Set me up" : "Next";
  $("#tour-skip").textContent = st.last ? "Done" : "Skip";
  if (st.bar && !open.bar) openBar(); else if (!st.bar && open.bar) closeBar();
  bub.classList.toggle("over-bar", !!st.bar);
  bub.classList.remove("out");
  setTimeout(() => { layoutBubble(); sendRects(); }, st.bar ? 1000 : 0);
  layoutBubble(); sendRects(); v.poke();
}
function startTour() {
  if (S.sleeping || tour.on) return;
  clearTimeout(bubTimer);
  tour.on = true; tour.i = 0;
  bub.classList.add("tour", "ui"); $("#tour-foot").hidden = false;
  tourShow(); v.wave(); lastMotion = performance.now();
}
function endTour(setup) {
  if (!tour.on) return;
  tour.on = false;
  $("#tour-foot").hidden = true; bub.classList.remove("tour", "over-bar");
  if (open.bar) closeBar();
  hideBubble(); api.tourDone(setup);
  if (!setup) setTimeout(() => say("Click me whenever you need me.", 3200), 500);
}
$("#tour-next").addEventListener("click", () => { if (TOUR[tour.i].last) endTour(true); else { tour.i++; tourShow(); } });
$("#tour-skip").addEventListener("click", () => endTour(false));

/* ---------- Tasks ---------- */
let tasks = [];
const STARTER = [
  "Click Vulqen, then pick Today",
  "Drag Vulqen and throw her across the screen",
  "Check this task to see her celebrate",
  "Start a focus, then open YouTube",
  "Open the app to change her size"
];
function save() { api.saveTasks(tasks); }
const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const isToday = (t) => !t.day || t.day <= dayOf(new Date());
const GRIP = '<svg viewBox="0 0 6 11" aria-hidden="true"><g fill="currentColor"><circle cx="1.4" cy="1.5" r="1"/><circle cx="4.6" cy="1.5" r="1"/><circle cx="1.4" cy="5.5" r="1"/><circle cx="4.6" cy="5.5" r="1"/><circle cx="1.4" cy="9.5" r="1"/><circle cx="4.6" cy="9.5" r="1"/></g></svg>';
function renderTasks() {
  list.textContent = "";
  const TD = tasks.filter(isToday), undone = TD.filter((t) => !t.done).length;
  if (!TD.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = tasks.length ? "Nothing left for today." : "Nothing yet. Add your first task below."; list.append(li); }
  let rank = 0, sep = false;
  TD.forEach((t) => {
    if (!t.done && rank === 3 && !sep && undone > 3) { const s = document.createElement("li"); s.className = "t-sep"; s.textContent = "Later"; list.append(s); sep = true; }
    const li = document.createElement("li"); li.className = "task" + (t.done ? " done" : ""); li.dataset.id = String(t.id);
    const grip = document.createElement("i"); grip.className = "grip"; grip.innerHTML = GRIP; grip.title = "Drag to change the order";
    const lab = document.createElement("label");
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = t.done;
    cb.addEventListener("change", () => { t.done = cb.checked; save(); renderTasks(); if (t.done) celebrate(); });
    const sp = document.createElement("span"); sp.textContent = t.text;
    if (t.src) {
      const id = BR ? BR.id(t.src) : "", tag = document.createElement("em"); tag.className = "src" + (id ? " lg" : "");
      if (id) { tag.innerHTML = logoTile(id, "tl"); tag.title = t.src; } else tag.textContent = t.src;
      sp.prepend(tag);
    }
    lab.append(cb);
    if (!t.done && rank < 3) { li.classList.add("top"); const n = document.createElement("i"); n.className = "tn"; n.textContent = rank + 1; lab.append(n); }
    if (!t.done) rank++;
    lab.append(sp);
    const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Delete “" + t.text + "”");
    del.addEventListener("click", () => { tasks = tasks.filter((x) => x !== t); save(); renderTasks(); });
    li.append(grip, lab, del); list.append(li);
  });
  const done = TD.filter((t) => t.done).length, left = TD.length - done;
  $("#count").textContent = done + " of " + TD.length + " done";
  $("#ring").style.strokeDashoffset = String(59.7 * (1 - (TD.length ? done / TD.length : 0)));
  $("#clear").disabled = done === 0;
  const n = $("#left"); n.textContent = left; n.hidden = left === 0;
  if (open.card === "tasks") { sendRects(); sendPanel(); }
}
/* T2: drag a task by its grip; the first three left are today's Top 3 */
(function cardDrag() {
  let d = null;
  list.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".grip"); if (!g || e.button !== 0) return;
    const li = g.closest(".task"), rows = [...list.querySelectorAll(".task")];
    d = { li, rows, i0: rows.indexOf(li), to: rows.indexOf(li), y0: e.clientY, rc: rows.map((r) => r.getBoundingClientRect()) };
    li.classList.add("drag"); list.classList.add("dragging"); g.setPointerCapture(e.pointerId); e.preventDefault();
  });
  list.addEventListener("pointermove", (e) => {
    if (!d) return;
    const dy = e.clientY - d.y0, h = d.rc[d.i0].height, c = d.rc[d.i0].top + h / 2 + dy;
    d.li.style.transform = "translateY(" + dy + "px)";
    d.to = d.rows.reduce((n, r, j) => n + (j !== d.i0 && d.rc[j].top + d.rc[j].height / 2 < c ? 1 : 0), 0);
    d.rows.forEach((r, j) => { if (j === d.i0) return; const sh = d.i0 < d.to && j > d.i0 && j <= d.to ? -h : d.i0 > d.to && j >= d.to && j < d.i0 ? h : 0; r.style.transform = sh ? "translateY(" + sh + "px)" : ""; });
  });
  const end = () => {
    if (!d) return;
    const { rows, i0, to } = d; d = null;
    rows.forEach((r) => { r.style.transform = ""; r.classList.remove("drag"); }); list.classList.remove("dragging");
    if (to === i0) return;
    const a = tasks.findIndex((t) => String(t.id) === rows[i0].dataset.id); if (a < 0) return;
    const [t] = tasks.splice(a, 1), b = tasks.findIndex((x) => String(x.id) === rows[to].dataset.id);
    tasks.splice(b < 0 ? a : to > i0 ? b + 1 : b, 0, t);
    save(); renderTasks(); v.poke(); lastMotion = performance.now();
  };
  list.addEventListener("pointerup", end); list.addEventListener("pointercancel", end); list.addEventListener("lostpointercapture", end);
})();
function celebrate() {
  const left = tasks.filter((t) => !t.done && isToday(t)).length;
  if (left === 0) { S.faitUntil = Date.now() + 3600; v.burst(true); say("All done. Nice work!", 3600); }
  else { S.faitUntil = Date.now() + 2500; say("Checked! " + left + " to go.", 2600); }
  apply();
}
$("#add").addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = $("#new"), text = inp.value.trim();
  if (!text) return;
  tasks.push({ id: Date.now(), text, done: false }); inp.value = ""; save(); renderTasks();
  list.scrollTop = list.scrollHeight;
});
$("#clear").addEventListener("click", () => { const n = tasks.filter((t) => t.done && isToday(t)).length; if (!n) return; tasks = tasks.filter((t) => !(t.done && isToday(t))); save(); renderTasks(); });

/* ---------- Focus length ---------- */
function setFocusMin(m, send) {
  S.focusMin = clamp(Math.round(m / MIN_STEP) * MIN_STEP, MIN_STEP, MAX_MIN);
  $("#durv").textContent = S.focusMin + " min";
  $("#minus").disabled = S.focusMin <= MIN_STEP; $("#plus").disabled = S.focusMin >= MAX_MIN;
  $("#start-l").textContent = "Start " + S.focusMin + " min";
  document.querySelectorAll(".presets [data-min]").forEach((b) => b.classList.toggle("on", +b.dataset.min === S.focusMin));
  if (send) api.saveSetting("focusMin", S.focusMin);
}
$("#minus").addEventListener("click", () => setFocusMin(S.focusMin - MIN_STEP, true));
$("#plus").addEventListener("click", () => setFocusMin(S.focusMin + MIN_STEP, true));
document.querySelectorAll(".presets [data-min]").forEach((b) => b.addEventListener("click", () => setFocusMin(+b.dataset.min, true)));

/* ---------- Focus, breaks and distraction ---------- */
function pushFocus() { api.focusState({ mode: S.base, end: S.focusEnd, dur: S.focusDur, chain: S.chainN > 1 && S.base !== "repos" ? [S.chainI, S.chainN, S.chainNext ? 1 : 0] : null }); }
function startFocus(ms, chainI, task) {
  if (!chainI) { S.chainN = clamp((SET.chain | 0) || 1, 1, 4); S.chainI = 1; } else S.chainI = chainI;
  S.chainNext = false;
  S.base = "focus"; S.focusDur = ms; S.focusStart = Date.now(); S.focusEnd = Date.now() + ms; S.faitUntil = 0;
  const min = Math.round(ms / 60000);
  say(ms < 120000 ? "Test focus: 1 min." : chainI > 1 ? "Focus " + S.chainI + " of " + S.chainN + ". Here we go." : S.chainN > 1 ? S.chainN + " in a row. First one: " + min + " min." : task ? min + " min on “" + (task.length > 28 ? task.slice(0, 27) + "…" : task) + "”." : min + " min. I'll guard the door.", 3000);
  apply(); pushFocus();
}
function startBreak(min, quiet) {
  S.base = "pause"; S.focusDur = min * 60000; S.focusStart = Date.now(); S.focusEnd = S.focusStart + S.focusDur;
  if (S.angry) calmDown(false);
  if (!quiet) say(min + "-minute break. Stretch a little.", 3200);
  apply(); pushFocus();
  setTimeout(startCoach, quiet ? 4300 : 3400);
}
function stopFocus() {
  if (S.base === "pause" && S.chainNext) { if (coach) { stopCoach(); hideBubble(); } startFocus(S.focusMin * 60000, S.chainI + 1); return; }   // skipping a break in a row: the next focus now
  S.chainN = 1; S.chainNext = false;
  if (S.base === "focus") { const el = (Date.now() - S.focusStart) / 60000; if (el >= 1) api.stat({ focusMin: el, completed: false, start: S.focusStart }); }
  if (coach) { stopCoach(); hideBubble(); }
  S.base = "repos"; if (S.angry) calmDown(false); apply(); pushFocus();
}
$("#start").addEventListener("click", () => startFocus(S.focusMin * 60000));
$("#fstop").addEventListener("click", stopFocus);
$("#fmore").addEventListener("click", () => { if (S.base !== "focus") return; S.focusEnd += 5 * 60000; S.focusDur += 5 * 60000; pushFocus(); renderFocus(); });
function renderFocus() {
  const on = S.base !== "repos";
  const fi = $("#f-idle"), fr = $("#f-run");
  if (fi.hidden !== on) { fi.hidden = on; fr.hidden = !on; if (open.card === "focus") { sendRects(); sendPanel(); } }
  const fb = bar.querySelector('[data-act="focus"]');
  fb.classList.toggle("live", on);
  if (!on) { $("#flabel").textContent = "Focus"; return; }
  const left = Math.max(0, S.focusEnd - Date.now()), t = fmt(left / 1000);
  $("#fclock").textContent = t; $("#flabel").textContent = t;
  $("#fkind").textContent = S.base === "pause" ? (S.chainNext ? "Break · then " + (S.chainI + 1) + " of " + S.chainN : "Break") : S.chainN > 1 ? "Focus " + S.chainI + " of " + S.chainN : "Focus";
  const bl = $("#brk-l"); if (bl) bl.textContent = S.base === "pause" ? "Skip" : "Break";
  $("#fends").textContent = "ends at " + hhmm(S.focusEnd);
  $("#fprog").style.transform = "scaleX(" + clamp(1 - left / S.focusDur, 0, 1) + ")";
  $("#fstop-l").textContent = S.base === "pause" ? "Skip break" : "Stop";
  $("#fmore").hidden = S.base === "pause";
  cards.focus.classList.toggle("pause-run", S.base === "pause");
}
let KEYS = [];
// music apps and sites are never a distraction, nor YouTube while the user's YouTube playlist plays from the bar
const MUSIC_TITLE = /\b(youtube music|spotify|deezer|soundcloud|apple music|tidal|amazon music)\b/i, MUSIC_PROC = /^(spotify|deezer|tidal|applemusic|amazonmusic|itunes|soundcloud)$/i;
const isMusic = (t, pr) => MUSIC_TITLE.test(t) || MUSIC_PROC.test(pr) || (MUS.playing && MUS.id === "youtube" && /youtube/i.test(t));
function handleForeground(fg) {
  if (/^(vulqen|electron)$/i.test(fg.proc || "")) return;   // clicking Vulqen herself does not count
  const t = (fg.title || "").toLowerCase(), pr = (fg.proc || "").toLowerCase();
  const key = isMusic(t, pr) ? null : KEYS.find((k) => k && (t.includes(k) || (k.length > 3 && pr.includes(k.replace(/[^a-z0-9]/g, "")))));
  if (key && !S.distract) { S.distract = true; S.distractSince = Date.now(); S.distractKey = key; if (S.base === "focus") api.distract(key); }
  else if (key) S.distractKey = key;
  else { S.distract = false; S.gateFor = null; }
  tick();
}
function throwStuff(n) { v.throwAnim(); api.throwObjects(n); S.lastThrow = Date.now(); }
function calmDown(thank) { S.angry = false; api.clearThrown(); if (thank) say("Thanks. Back at it.", 2500); else hideBubble(); }
let lastCursorMs = Date.now();
function tick() {
  const now = Date.now();
  if (S.base === "focus" && now >= S.focusEnd) {
    api.stat({ focusMin: S.focusDur / 60000, completed: true, start: S.focusStart });
    S.base = "repos"; if (S.angry) calmDown(false);
    S.faitUntil = now + 3500; v.burst(true);
    if (S.chainN > 1 && S.chainI < S.chainN) { S.chainNext = true; startBreak(SET.breakMin, true); say("Focus " + S.chainI + " of " + S.chainN + " done. " + SET.breakMin + "-minute break.", 4500); }
    else if (S.chainN > 1) { const n = S.chainN; S.chainN = 1; S.chainNext = false; startBreak(15, true); say("All " + n + " done! Take 15 minutes.", 6000); }
    else if (SET.autoBreak && S.focusDur >= 120000) { startBreak(SET.breakMin, true); say("Session complete. " + SET.breakMin + "-minute break.", 4000); }
    else say("Session complete. Well done.", 9000, { label: "Take a " + SET.breakMin + "-min break", run: () => startBreak(SET.breakMin) });
    pushFocus();
  } else if (S.base === "pause" && now >= S.focusEnd && S.chainNext) {
    S.base = "repos"; startFocus(S.focusMin * 60000, S.chainI + 1);
  } else if (S.base === "pause" && now >= S.focusEnd) {
    S.base = "repos"; pushFocus(); v.poke();
    say("Break's over. Ready for another round?", 12000, { label: "Focus " + S.focusMin + " min", run: () => startFocus(S.focusMin * 60000) });
  }
  const d = SET.watch && S.distract && now > S.snoozeUntil;
  const limit = S.base === "focus" ? 1500 : S.base === "pause" ? Infinity : SET.watchAlways ? SET.graceMin * 60000 : Infinity;
  const should = d && now - S.distractSince > limit;
  if (!S.distract || now <= S.snoozeUntil) S.gateFor = null;   // asked again once an allowance runs out
  if (should && S.base === "focus" && SET.block) {
    // real blocking: the extension handles the browser, Vulqen's own screen handles the rest (main decides)
    if (S.gateFor !== S.distractKey) { S.gateFor = S.distractKey; api.gateAsk({ key: S.distractKey }); }
  } else if (should && !S.angry) {
    S.angry = true;
    if (SET.throwing) throwStuff(3); else v.poke();
    say("Hey! Back to work?", 0, { label: "Give me 5 min", run: () => { S.snoozeUntil = Date.now() + 5 * 60 * 1000; calmDown(false); say("Fine. 5 minutes.", 2500); apply(); } }, BR ? BR.id(S.distractKey) : "");
  } else if (should && S.angry && SET.throwing && now - S.lastThrow > THROW_EVERY) {
    throwStuff(2);
  } else if (!should && S.angry) {
    calmDown(!S.distract);
  }
  v.drowsyT = S.base === "repos" && SET.idleLife && now - lastCursorMs > 150000 ? 1 : 0;
  coachTick();
  apply();
}
/* ---------- Active breaks: she walks you through a few small moves ---------- */
const COACH = [
  { t: "Look at something far away, about 6 m.", s: 20, f: "look" },
  { t: "Roll your shoulders back, slowly.", s: 20, f: "stretch" },
  { t: "Stand up and stretch your arms.", s: 25, f: "stretch" },
  { t: "Drink a glass of water.", s: 15, f: "hop" }
];
let coach = null;
function startCoach() { if (!SET.activeBreaks || S.sleeping || S.base !== "pause" || coach || tour.on) return; coach = { i: 0, end: Date.now() + COACH[0].s * 1000, lastF: 0 }; coachShow(); }
function coachShow() {
  const st = COACH[coach.i];
  say(st.t + " · " + st.s + " s", 0, { label: coach.i < COACH.length - 1 ? "Next" : "Done", run: coachNext });
  v.fidget(st.f); coach.lastF = Date.now(); lastMotion = performance.now();
}
function coachNext() {
  if (!coach) return;
  coach.i++;
  if (coach.i >= COACH.length) { stopCoach(); say("That's it. Rest your eyes until the break ends.", 5000); return; }
  coach.end = Date.now() + COACH[coach.i].s * 1000; coachShow();
}
function stopCoach() { coach = null; }
function coachTick() {
  if (!coach) return;
  if (S.base !== "pause") { stopCoach(); hideBubble(); return; }
  const now = Date.now();
  if (now >= coach.end) { coachNext(); return; }
  const el = bub.querySelector(".txt"); if (el && !bub.classList.contains("out")) el.textContent = COACH[coach.i].t + " · " + Math.ceil((coach.end - now) / 1000) + " s";
  if (now - coach.lastF > 4500) { coach.lastF = now; v.fidget(COACH[coach.i].f); lastMotion = performance.now(); }
}
function quickAdd() {
  if (S.sleeping) return;
  hideBubble();
  const go = () => { setCard("tasks"); setTimeout(() => { const i = $("#new"); if (i) i.focus(); }, 80); };
  if (open.bar && !barBusy) go(); else { openBar(); setTimeout(go, calm ? 60 : 750); }
}
/* ---------- AI agents: the conversations of the last hour, most urgent first (Needs you, Failed, Working, Done) ---------- */
let CONVS = [];
const VS = window.VQStates;
const AG_SRC = { claude: "Claude Code", codex: "Codex", chatgpt: "ChatGPT", claudeai: "Claude", deepseek: "DeepSeek", grok: "Grok" };
const CHATS = new Set(["chatgpt", "claudeai", "deepseek", "grok"]);
const brandOfKind = (k) => (k === "claudeai" ? "claude" : k);
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 12S6.1 5.6 12 5.6 21.4 12 21.4 12 17.9 18.4 12 18.4 2.6 12 2.6 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const agoTxt = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? "just now" : m + " min ago"; };
const isDone = (c) => c.state === "done" || c.state === "err" || c.state === "idle";
// how long it has been in its state, said the same way everywhere
function stWhen(c) {
  const g = VS.group(c.state), at = (c.hist && c.hist.length && c.hist[c.hist.length - 1][1]) || c.st0 || c.t;
  return g === "wait" || g === "run" ? VS.word[c.state] + " · " + VS.since(at) : (c.state === "done" && CHATS.has(c.src) ? "Replied" : VS.word[c.state]) + " · " + agoTxt(c.t);
}
// B4: Claude Code asks for a permission; Allow once / Deny right here (never on its own)
function permBox(c) {
  const p = c.perm, box = document.createElement("div"); box.className = "perm";
  box.innerHTML = '<p></p><div class="pa"><button type="button" class="ok">Allow once</button><button type="button" class="no">Deny</button></div>';
  const q = box.querySelector("p");
  q.append(p.tool === "Bash" ? "Wants to run " : "Wants to use " + p.tool + (p.what ? " on " : ""));
  if (p.what) { const k = document.createElement("code"); k.textContent = p.what; q.append(k); }
  const answer = async (ans, b) => {
    box.querySelectorAll("button").forEach((x) => (x.disabled = true));
    const ok = await api.permDecide(p.id, ans).catch(() => false);
    if (ok) { c.perm = null; c.state = "run"; say(ans === "allow" ? "Allowed. Claude Code goes on." : "Denied. Claude Code knows.", 2600, null, "claude"); }
    else { say("That question is gone: answer it in Claude Code.", 3200, null, "claude"); }
    renderAgentsCard();
  };
  box.querySelector(".ok").addEventListener("click", (e) => answer("allow", e.currentTarget));
  box.querySelector(".no").addEventListener("click", (e) => answer("deny", e.currentTarget));
  return box;
}
function renderAgentsCard(list) {
  if (Array.isArray(list)) CONVS = list.filter((c) => Date.now() - c.t < 3600000);
  const solo = AGL.filter((a) => !a.conv).map((a) => ({ id: a.id, src: a.kind === "run" ? "cli" : a.kind, name: a.name, project: a.project, title: a.name, state: a.state, t: a.t, st0: a.st0 || a.since, agentOnly: true }));
  const numOf = (c) => VS.num(AGL.find((a) => (c.agentOnly ? a.id === c.id : a.conv === c.id)));
  const ROWS = CONVS.concat(solo);
  const ul = $("#ag-list"), need = ROWS.filter((c) => c.state === "wait").length, fresh = CONVS.filter((c) => c.unread && isDone(c)).length, n = need + fresh;
  const badge = $("#ag-n"); badge.textContent = n; badge.hidden = !n; badge.classList.toggle("need", !!need);
  $("#ag-sub").textContent = "Last hour" + (need ? " · " + need + " need" + (need > 1 ? "" : "s") + " you" : fresh ? " · " + fresh + " new" : "");
  ul.textContent = "";
  if (!ROWS.length) {
    const li = document.createElement("li"); li.className = "empty";
    li.innerHTML = "No AI chat in the last hour.<br>";
    const b = document.createElement("button"); b.type = "button"; b.className = "soft"; b.textContent = "Connect Claude, ChatGPT, DeepSeek, Grok or Codex";
    b.addEventListener("click", () => { setBar(false); api.openHub("agents"); });
    li.append(b); ul.append(li);
  }
  for (const g of VS.order) {
    const rows = ROWS.filter((c) => VS.group(c.state) === g);
    if (!rows.length) continue;
    const h = document.createElement("li"); h.className = "sec st-" + g;
    h.innerHTML = VS.ico(g) + "<span></span><em>" + rows.length + "</em>";
    h.querySelector("span").textContent = VS.word[g];
    ul.append(h);
    for (const c of rows) {
      const li = document.createElement("li"); li.className = "cv st-" + g + (c.unread && isDone(c) ? " unread" : "") + (c.perm ? " asks" : "");
      const nb = numOf(c), meta = [(c.agentOnly ? "Command" : AG_SRC[c.src] || c.name) + (nb ? " " + nb : ""), c.project, stWhen(c)].filter(Boolean).join(" · ");
      li.innerHTML = '<span class="clw">' + (logoTile(c.src, "cl") || '<span class="cl"></span>') + '<i class="sd' + (nb ? " num" : "") + '" style="background:' + VS.col[c.state] + '">' + nb + '</i></span><div class="cv-t"><b></b><small></small></div><div class="cv-a"></div>';
      li.querySelector("b").textContent = c.title || AG_SRC[c.src] || "Conversation";
      li.querySelector("small").textContent = meta;
      const acts = li.querySelector(".cv-a");
      const op = document.createElement("button"); op.type = "button"; op.className = "cv-open"; op.textContent = "Open";
      op.title = CHATS.has(c.src) ? (c.desk ? "Back to this chat in the " + AG_SRC[c.src] + " app" : "Back to this chat in your browser") : "Back to this conversation in " + (AG_SRC[c.src] || "its app");
      op.addEventListener("click", async () => { op.disabled = true; const ok = await api.convOpen(c.id).catch(() => false); op.disabled = false; if (ok) { c.unread = false; renderAgentsCard(); } });
      if (!c.agentOnly) acts.append(op);
      if (c.unread && isDone(c)) {
        const eye = document.createElement("button"); eye.type = "button"; eye.className = "cv-eye"; eye.innerHTML = EYE;
        eye.setAttribute("aria-label", "Viewed"); eye.title = "Viewed";
        eye.addEventListener("click", () => { c.unread = false; api.convViewed(c.id); renderAgentsCard(); });
        acts.append(eye);
      }
      if (c.perm) li.append(permBox(c));
      ul.append(li);
    }
  }
  if (open.card === "agents") { sendRects(); sendPanel(); layoutUI(); }
}
$("#ag-all").addEventListener("click", () => { setBar(false); api.openHub("agents"); });
api.onConvs((list) => renderAgentsCard(list));
setInterval(() => { if (CONVS.length) renderAgentsCard(CONVS); }, 30000);   // times move on, and an hour later they leave
function setBarCard(name) { const go = () => setCard(name); if (open.bar && !barBusy) go(); else { openBar(); setTimeout(go, calm ? 60 : 750); } }

/* ---------- Music: the bar's play/pause, whenever the user wants ---------- */
let MUS = { linked: false, playing: false, busy: false };
function applyMusic(st) {
  if (st) MUS = st;
  const b = bar.querySelector('[data-act="music"]'); if (!b) return;
  b.classList.toggle("playing", !!MUS.playing); b.classList.toggle("busy", !!MUS.busy);
  b.title = !MUS.linked ? "Link a playlist in the app" : MUS.playing ? "Pause the music" : "Play your " + (MUS.name || "") + " playlist";
}
async function toggleMusic() {
  if (MUS.busy) return;
  if (!MUS.linked) { setBar(false); api.musicToggle(); return; }                 // the app opens on the music settings
  MUS.busy = true; applyMusic();
  const st = await api.musicToggle().catch(() => null);
  applyMusic(st || Object.assign(MUS, { busy: false }));
  if (st && st.linked) say(st.playing ? "Music on." : "Music paused.", 1800, null, st.id || MUS.id);
}
api.onMusic(applyMusic);
function agentSay(a) {
  const who = VS.who(a) + (a.project ? " · " + a.project : ""), topic = a.topic ? ": “" + a.topic + "”" : "", brand = brandOfKind(a.kind);
  const read = a.conv ? { label: "Open", run: () => api.convOpen(a.conv) } : null;
  if (a.state === "wait" && a.perm) { v.poke(); lastMotion = performance.now(); say(who + " " + a.msg + ".", 15000, { label: "Answer", run: () => setBarCard("agents") }, brand); }
  else if (a.state === "wait") { v.poke(); lastMotion = performance.now(); say(who + " needs you" + topic + ".", 9000, read, brand); }
  else if (a.state === "done") say(who + (CHATS.has(a.kind) ? " replied" : " is done") + topic + (read ? "" : "."), read ? 12000 : 5000, read, brand, "done");
  else if (a.state === "err") { v.poke(); say(who + " failed" + topic + ".", 7000, null, brand); }
}
function awaySay(c) {
  const f = c.first || {}, who = f.name || "Your agent";
  const txt = c.n > 1 ? "While you were away, your agents finished " + c.n + " tasks." : "While you were away, " + who + " finished" + (f.title ? ": “" + f.title + "”" : ".");
  const kinds = [...new Set((c.all || [f]).map((x) => x && x.src).filter(Boolean))];
  say(txt, 20000, { label: c.n > 1 ? "See them" : "Open", run: () => (c.n > 1 ? setBarCard("agents") : api.convOpen(f.id)) }, kinds.length === 1 ? kinds[0] : "", "done");
}
setInterval(tick, 500);
api.onForeground(handleForeground);
function goToSleep() { setBar(false, true); hideBubble(); api.sleep(); }

/* ---------- Mouse: click = bar, drag = carry her (physics run by the main process), triple-click = sleep ---------- */
function overMascot(e) {
  const r = canvas.getBoundingClientRect();
  return Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height * 0.47)) < G.ms * 0.345;
}
let down = null, dragging = false, clicks = 0, clickTimer = null;
document.addEventListener("mousemove", (e) => {
  if (down) return;
  const sp = satDown ? null : satAt(e.clientX, e.clientY);
  if (sp) { satShow(sp); canvas.style.cursor = "pointer"; return; }
  if (satOver) satHide();
  canvas.style.cursor = overMascot(e) ? "grab" : "";
});
document.documentElement.addEventListener("mouseleave", () => satHide());
let satDown = null;
canvas.addEventListener("pointerdown", (e) => {
  const sp = e.button === 0 && satAt(e.clientX, e.clientY);
  if (sp) { satDown = sp.id; canvas.setPointerCapture(e.pointerId); return; }
  if (e.button !== 0 || !overMascot(e)) return;
  down = { x: e.screenX, y: e.screenY }; dragging = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!down || dragging) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) {
    dragging = true; canvas.style.cursor = "grabbing";
    setBar(false, true); hideBubble(); api.dragStart();
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (satDown) {
    const id = satDown, sp = satAt(e.clientX, e.clientY); satDown = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    if (sp && sp.id === id) satClick(id);
    return;
  }
  if (!down) return;
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  if (dragging) api.dragEnd();
  else {
    v.poke(); clicks++; clearTimeout(clickTimer);
    if (clicks >= 3) { clicks = 0; goToSleep(); }
    else clickTimer = setTimeout(() => { clicks = 0; if (!barBusy) setBar(!open.bar); }, 250);
  }
  down = null; dragging = false; canvas.style.cursor = "grab";
});
canvas.addEventListener("lostpointercapture", () => { if (down && dragging) api.dragEnd(); down = null; dragging = false; });
canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const sp = satAt(e.clientX, e.clientY);
  if (sp) { const a = agentOf(sp.id); satHide(); if (a && a.conv) api.openConv(a.conv); else api.openHub("agents"); return; }   // its page in the app
  if (overMascot(e)) api.menu();
});

/* ---------- Messages from the main process ---------- */
api.onLayout((l) => { L = l; root.className = "h-" + l.h + " v-" + l.v; layoutUI(); sendRects(); });
api.onGeom((g) => { G = g; size3D(); layoutUI(); sendRects(); if (open.bar) sendPanel(); });
api.onMotion((m) => {
  lastMotion = performance.now(); held = m.held;
  v.setMotion(m.vx, m.vy, m.held);
  if (m.impact) v.impact(m.impact);
  if (m.landed) v.land();
  if (m.held || Math.hypot(m.vx, m.vy) > 80) { v.lookT.set(clamp(m.vx / 900, -1, 1), clamp(-m.vy / 700, -1, 1)); lastLook = performance.now(); }
});
let far = true, farSince = Date.now(), lastWave = 0;
api.onCursor((c) => {
  lastCursorMs = Date.now();
  if (satOver && Math.hypot(c.x - c.mx, c.y - c.my) > G.ms * 1.6) satHide();
  if (v.drowsyT > 0) { v.drowsyT = 0; v.fidget("stretch"); }
  if (held) return;
  lastLook = performance.now();
  if (SET.eyesFollow) v.lookT.set(clamp((c.x - c.mx) / 500, -1, 1), clamp(-(c.y - c.my) / 360, -1, 1));
  // the cursor comes back near her after a while: she waves
  const d = Math.hypot(c.x - c.mx, c.y - c.my);
  if (d > G.ms * 3) { if (!far) { far = true; farSince = Date.now(); } }
  else if (d < G.ms * 1.4 && far) {
    far = false;
    if (SET.idleLife && Date.now() - farSince > 6000 && Date.now() - lastWave > 90000 && current() === "repos" && !open.bar) { lastWave = Date.now(); v.wave(); lastMotion = performance.now(); }
  }
});
api.onPause((p) => { paused = !!p; last = performance.now(); });
api.onMode((m) => {
  S.sleeping = m.sleep;
  root.hidden = m.sleep; dot.hidden = !m.sleep;
  running = !m.sleep; last = performance.now();
  if (!m.sleep) { v.spawn(); lastMotion = performance.now(); setTimeout(() => say("I'm back.", 2000), 700); }
  apply();
});
function applySettings(s) {
  SET = Object.assign(SET, s || {});
  v.life = !!SET.idleLife; v.confetti = !!SET.confetti;
  v.setTint(TINTS[SET.tint] || TINTS.lavender);
  KEYS = (SET.sites || []).map((k) => String(k).toLowerCase());
  if (!SET.bubbles && !bub.classList.contains("ui")) hideBubble();
  applyTheme();
  const arcSig = JSON.stringify(SET.arc || null); if (arcSig !== lastArc) { lastArc = arcSig; applyArc(); }
}
api.onSettings(applySettings);
api.onFocusMin((m) => setFocusMin(m, false));
if (api.onAgents) api.onAgents((list) => {
  AGL = Array.isArray(list) ? list : [];
  v.setAgents(AGL.map((a) => ({ id: a.id, kind: a.kind, name: a.name, state: a.state, tag: a.tag, n: a.n })));
  lastMotion = performance.now();
  if (satOver && !agentOf(satOver)) satHide(); else if (satOver) satRefresh(true);
  renderAgentsCard();
});

/* ---------- M1/M2: point at a satellite = what it is; click = back to that conversation; right-click = its page in the app ---------- */
let AGL = [], satHit = [], satOver = null, satSig = "";
const satlab = $("#satlab");
const agentOf = (id) => AGL.find((a) => a.id === id);
function satAt(x, y) {
  let best = null, bd = 1e9;
  for (const p of satHit) { const d = Math.hypot(x - p.x, y - p.y); if (d <= p.r && d < bd) { bd = d; best = p; } }
  return best;
}
// where they are, in window pixels; the clickable round is a bit larger than the ball (never under 9 px)
function satRefresh(force) {
  const was = satHit;
  if (S.sleeping || root.hidden || !AGL.length || dragging) satHit = [];
  else {
    const r = canvas.getBoundingClientRect();
    satHit = v.satScreen(camera).map((p) => ({ id: p.id, x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, r: Math.max(9, (p.r / 2) * r.width * 1.45) }));
  }
  const sig = satHit.map((p) => p.id + ":" + Math.round(p.x / 3) + "," + Math.round(p.y / 3) + "," + Math.round(p.r)).join("|");
  if (sig !== satSig || force) { satSig = sig; if (was.length || satHit.length) sendRects(); }
  if (satOver) { const p = satHit.find((q) => q.id === satOver); if (p) satPlace(p); else satHide(); }
}
setInterval(satRefresh, 250);
function satShow(p) {
  if (p.id === "#more") return satMore(p);
  const a = agentOf(p.id); if (!a) return satHide();
  if (satOver !== p.id) {
    satOver = p.id; v.satHover = p.id; lastMotion = performance.now();
    const c = CONVS.find((x) => x.id === a.conv), st = a.state;
    const sd = satlab.querySelector(".sd"); sd.style.background = VS.col[st] || VS.col.run; sd.textContent = VS.num(a); sd.classList.toggle("num", !!VS.num(a));
    satlab.querySelector("b").textContent = (c && c.title) || a.topic || a.name;
    const line = a.perm || (c && c.perm) ? VS.who(a) + " " + a.msg : [VS.who(a), a.project, (VS.word[st] || "") + (a.st0 ? " · " + VS.since(a.st0) : "")].filter(Boolean).join(" · ");
    satlab.querySelector("small").textContent = line;
    satlab.className = "st-" + VS.group(st);
    satlab.hidden = false; bub.style.visibility = "hidden";
  }
  satPlace(p);
}
// the grey "+N" planet: the agents that don't fit on the ring
function satMore(p) {
  if (satOver !== p.id) {
    const shown = new Set(satHit.map((q) => q.id)), rest = AGL.filter((a) => a.state !== "done" && !shown.has(a.id));
    satOver = p.id; v.satHover = p.id; lastMotion = performance.now();
    const sd = satlab.querySelector(".sd"); sd.style.background = "#9EA4C8"; sd.textContent = "+" + rest.length; sd.classList.add("num");
    satlab.querySelector("b").textContent = rest.length + " more agent" + (rest.length > 1 ? "s" : "");
    satlab.querySelector("small").textContent = rest.slice(0, 3).map((a) => VS.who(a) + " · " + (VS.word[a.state] || "")).join(", ") + (rest.length > 3 ? "…" : "");
    satlab.className = "st-run"; satlab.hidden = false; bub.style.visibility = "hidden";
  }
  satPlace(p);
}
function satPlace(p) {
  const w = satlab.offsetWidth, h = satlab.offsetHeight, ww = window.innerWidth;
  let x = clamp(p.x - w / 2, 4, ww - w - 4), y = p.y - p.r - h - 2;
  if (y < 4) y = p.y + p.r + 2;
  satlab.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
}
function satHide() { if (!satOver && satlab.hidden) return; satOver = null; v.satHover = null; satlab.hidden = true; bub.style.visibility = ""; }
// a question waiting for an answer opens her Agents card (Allow once / Deny); otherwise back to the conversation
function satClick(id) {
  if (id === "#more") { satHide(); v.poke(); return setBarCard("agents"); }
  const a = agentOf(id); satHide();
  if (!a) return;
  v.poke(); lastMotion = performance.now();
  const c = CONVS.find((x) => x.id === a.conv);
  if (a.perm || (c && c.perm)) return setBarCard("agents");
  if (!a.conv) return api.openHub("agents");
  api.convOpen(a.conv).then((ok) => { if (!ok) api.openConv(a.conv); }).catch(() => api.openConv(a.conv));
}

/* ---------- The tray badge, drawn here (main has no canvas): Vulqen's icon with a round number, and the taskbar overlay ---------- */
if (api.onBadgeDraw) api.onBadgeDraw((d) => {
  if (!d || !d.key || typeof d.base !== "string") return;
  const col = d.kind === "wait" ? VS.col.wait : VS.col.err, txt = d.n >= 10 ? "9+" : String(d.n);
  const num = (g, x, y, px) => { g.fillStyle = "#fff"; g.font = "700 " + px + "px 'Segoe UI', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, x, y); };
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
    g.drawImage(img, 0, 0, 32, 32);
    g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(22.5, 22.5, 10.5, 0, 7); g.fill();   // a clear ring around the badge
    g.globalCompositeOperation = "source-over"; g.fillStyle = col; g.beginPath(); g.arc(22.5, 22.5, 9, 0, 7); g.fill();
    num(g, 22.5, 23.2, txt.length > 1 ? 10 : 13);
    const over = [16, 32].map((s) => { const o = document.createElement("canvas"); o.width = o.height = s; const h = o.getContext("2d"); h.fillStyle = col; h.beginPath(); h.arc(s / 2, s / 2, s / 2 - 0.5, 0, 7); h.fill(); num(h, s / 2, s / 2 + s * 0.05, Math.round(s * (txt.length > 1 ? 0.5 : 0.7))); return o.toDataURL("image/png"); });
    api.badgeImg({ key: d.key, tray: c.toDataURL("image/png"), over });
  };
  img.src = d.base;
});
api.onTasks((t) => { tasks = Array.isArray(t) ? t : []; renderTasks(); });
let starterTasks = false;
api.onCommand((c) => {
  if (c.type === "focus") { setFocusMin(c.min, false); startFocus(c.min * 60000, 0, c.task || ""); if (c.slot) say("Your best slot. " + c.min + " minutes, starting now.", 4000); }
  else if (c.type === "slot") say("You focus best " + c.from + ":00–" + c.to + ":00. Hold that slot for a focus?", 20000, { label: "Hold it", run: () => { api.slotHold(); v.poke(); say("Held. Your focus starts at " + c.from + ":00.", 4000); } });
  else if (c.type === "wrap") { v.fidget("stretch"); lastMotion = performance.now(); say("Day's end: " + c.done + " done, " + c.left + " left.", 30000, { label: "Wrap up", run: () => api.openHub("wrap") }); }
  else if (c.type === "goodnight") { setBar(false, true); v.fidget("yawn"); lastMotion = performance.now(); setTimeout(() => say("Good night. See you tomorrow.", 5000), 400); }
  else if (c.type === "stopfocus") stopFocus();
  else if (c.type === "say") say(c.text, 7000);
  else if (c.type === "focusSync") {
    S.base = c.mode; S.focusEnd = c.end; S.focusDur = c.dur; S.focusStart = c.end - c.dur; S.faitUntil = 0; S.chainN = 1; S.chainNext = false;
    if (S.angry && c.mode !== "focus") calmDown(false);
    apply(); pushFocus();
    if (c.remote && c.mode === "focus") say("Focus started on your phone. I'm on it.", 3400);
  }
  else if (c.type === "celebrate") celebrate();
  else if (c.type === "agent") agentSay(c.a);
  else if (c.type === "away") awaySay(c);
  else if (c.type === "mail") { v.poke(); lastMotion = performance.now(); const m = c.m || {}; say((c.more ? (c.more + 1) + " new emails. First, from " : "New email from ") + m.from + ": “" + m.subject + "”", 9000, m.url ? { label: "Open", run: () => api.mailOpen(m.url) } : { label: "See", run: () => api.openHub("mail") }, m.kind === "google" ? "gmail" : m.kind === "microsoft" || m.kind === "outlook" ? "outlook" : "mail"); }
  else if (c.type === "event") { const e = c.e || {}; v.poke(); lastMotion = performance.now(); say((e.inMin ? "In " + e.inMin + " min: " : "Starting now: ") + e.title + (e.where && !/^https?:/.test(e.where) ? " · " + e.where : "") + (c.focus ? ". Wrap up your focus." : "."), e.inMin ? 12000 : 20000, e.join ? { label: "Join", run: () => api.mailOpen(e.join) } : { label: "See", run: () => api.openHub("mail") }, e.brand || "calendar"); }
  else if (c.type === "musiclinked") say("Got your " + c.name + " playlist. Play it from here.", 5000, null, c.id || (BR ? BR.id(c.name) : ""));
  else if (c.type === "caught") { v.poke(); lastMotion = performance.now(); say("I blocked " + c.name + ". Back to it.", 3500, null, BR ? BR.id(c.key) || BR.id(c.name) : ""); }
  else if (c.type === "quickadd") quickAdd();
  else if (c.type === "break") startBreak(SET.breakMin);
  else if (c.type === "review") say("Your weekly review is ready.", 15000, { label: "Open", run: () => api.openHub("review") });
  else if (c.type === "gate") {
    if (c.state === "shown") { if (!S.angry) { S.angry = true; v.poke(); } hideBubble(); }
    else if (c.state === "back") { S.snoozeUntil = 0; calmDown(true); }
    else if (c.state === "allowed") { S.snoozeUntil = Date.now() + 5 * 60000; if (S.angry) calmDown(false); say("Five minutes, then.", 2500); }
    apply();
  }
  else if (c.type === "spawn") {
    v.spawn(); lastMotion = performance.now();
    if (c.tour) setTimeout(startTour, 1500);
    else setTimeout(() => say("I'm here. Click me for the menu.", 6000), 1300);
  } else if (c.type === "test") {
    S.testState = c.state; S.testUntil = Date.now() + 4000; apply(); setTimeout(apply, 4050);
  }
});
dot.addEventListener("click", () => api.wake());

/* ---------- Start ---------- */
api.load().then((d) => {
  if (d.geom) G = d.geom;
  if (d.layout) { L = d.layout; root.className = "h-" + L.h + " v-" + L.v; }
  size3D();
  applySettings(d.settings);
  applyMusic(d.music);
  renderAgentsCard(d.convs || []);
  starterTasks = !Array.isArray(d.tasks);
  tasks = starterTasks ? STARTER.map((text, i) => ({ id: Date.now() + i, text, done: false })) : d.tasks;
  if (starterTasks) save();
  setFocusMin(d.focusMin || 25, false);
  renderTasks(); layoutUI(); apply(); pushFocus();
});

/* ---------- Self-test hooks ---------- */
window.__vulqenTest = {
  setState(s) { if (s) { S.testState = s; S.testUntil = Date.now() + 60000; } else S.testUntil = 0; apply(); },
  bar: (on) => setBar(!!on),
  card: (n) => setCard(n),
  sats: () => { satRefresh(true); return satHit.map((p) => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), r: Math.round(p.r) })); },
  satPoint: (id) => { satRefresh(true); const p = satHit.find((q) => q.id === id) || satHit[0]; if (!p) return null; satShow(p); return { id: p.id, label: satlab.hidden ? "" : satlab.innerText, box: { x: satlab.getBoundingClientRect().left, y: satlab.getBoundingClientRect().top, w: satlab.offsetWidth, h: satlab.offsetHeight }, ww: window.innerWidth, wh: window.innerHeight }; },
  satOff: () => { satHide(); return true; },
  satClick: (id) => { satClick(id); return true; },
  permRows: () => [...document.querySelectorAll("#ag-list .perm")].map((b) => b.innerText),
  sections: () => [...document.querySelectorAll("#ag-list li.sec span")].map((s) => s.textContent),
  agentsCard: () => ({ rows: [...document.querySelectorAll("#ag-list li.cv")].map((li) => ({ title: li.querySelector("b").textContent, logo: !!li.querySelector(".cl svg"), eye: !!li.querySelector(".cv-eye") })), badge: $("#ag-n").hidden ? 0 : +$("#ag-n").textContent, empty: !!document.querySelector("#ag-list li.empty") }),
  bubbleLogo: () => ({ shown: !$("#bub-logo").hidden, svg: !!$("#bub-logo svg"), text: bub.querySelector(".txt").textContent }),
  say: (text, brand) => say(text, 4000, null, brand),
  hover: (k) => { hovTo(btns[k]); return { k: hovS.k, a: hovS.a, to: hovS.to }; },
  barState: () => (anim ? anim.kind + ":" + (anim.phase || "") : open.bar ? "open" : "closed"),
  arcInfo() { const g = arcGeo(); return { R: Math.round(g.rad(g.beta)), top: Math.round(g.rad(-Math.PI / 2)), side: Math.round(g.rad(Math.PI)), bottom: Math.round(g.rad(Math.PI / 2)), w: g.w, a0: Math.round(g.a0 * 180 / Math.PI), a1: Math.round(g.a1 * 180 / Math.PI), beta: Math.round(g.beta * 180 / Math.PI), layout: root.className, G: { W: G.W, H: G.H, vm: G.vm, ms: G.ms } }; },
  check(i) { const cbs = list.querySelectorAll("input[type=checkbox]"); if (cbs[i]) cbs[i].click(); return { done: tasks.filter((t) => t.done).length, state: current() }; },
  focus() { S.faitUntil = 0; setFocusMin(15, true); startFocus(S.focusMin * 60000 - 47000); return { state: current(), minutes: S.focusMin, clock: fmt((S.focusEnd - Date.now()) / 1000), label: $("#flabel").textContent }; },
  stop() { stopFocus(); return current(); },
  distraction() { handleForeground({ proc: "chrome", title: "Cat compilation - YouTube - Google Chrome" }); S.distractSince = Date.now() - 5000; tick(); return { state: current(), bubble: bub.querySelector(".txt").textContent }; },
  calm() { handleForeground({ proc: "WINWORD", title: "Report - Word" }); tick(); return { state: current() }; },
  fg(proc, title) { handleForeground({ proc, title }); const d = S.distract; handleForeground({ proc: "WINWORD", title: "Report - Word" }); return d; },
  triple() { const r = canvas.getBoundingClientRect(); for (let i = 0; i < 3; i++) { canvas.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.45, pointerId: 1, bubbles: true })); canvas.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1, bubbles: true })); } return { clicks }; },
  tourStep: () => (tour.on ? tour.i + 1 : 0),
  breakNow() { startBreak(1, true); return S.base; },
  dbg: () => ({ block: SET.block, watch: SET.watch, base: S.base, distract: S.distract, key: S.distractKey, gateFor: S.gateFor, snooze: S.snoozeUntil - Date.now(), keys: KEYS.length, angry: S.angry }),
  coach: () => (coach ? { i: coach.i, text: bub.querySelector(".txt").textContent } : null),
  quickAdd() { quickAdd(); return 1; },
  agents: (states) => { v.setAgents(states); return v.agentStates ? v.agentStates() : states.length; },
  tourNext(setup) { if (TOUR[tour.i] && TOUR[tour.i].last) endTour(!!setup); else { tour.i++; tourShow(); } return tour.on ? tour.i + 1 : 0; },
  info() { return { programs: renderer.info.programs.length, tasks: tasks.length, state: current(), layout: root.className, focusMin: S.focusMin, G, bar: open.bar && box(bar), card: open.card, settings: { size: SET.size, tint: SET.tint } }; }
};

/* ======================= 0.8.0 (mascot) ======================= */
/* V1: her bar, cards and bubbles follow the app's theme (light by day, dark from 21:00 by default).
   0.8.4: on the desktop she stays light at any hour; only the app window goes dark. */
const DARK_Q = matchMedia("(prefers-color-scheme: dark)");
let themeHour = null;
function themeDark(t) {
  t = t || "time";
  if (t === "dark") return true; if (t === "light") return false; if (t === "system") return DARK_Q.matches;
  const h = themeHour != null ? themeHour : new Date().getHours(); return h >= 21 || h < 7;
}
function applyTheme() {
  const dk = false, r = document.documentElement;
  if (r.classList.contains("dark") === dk && GLASS === (dk ? GLASS_D : GLASS_L)) return;
  r.classList.toggle("dark", dk); GLASS = dk ? GLASS_D : GLASS_L;
  if (open.bar && !anim && !barBusy) drawDrop(shapeAt({ geo: barGeo() }, 1), 1);
}
DARK_Q.addEventListener("change", applyTheme); setInterval(applyTheme, 30000);
/* M5: the arc holds the buttons chosen in the app (3 to 5), in the app's order */
let lastArc = null;
function applyArc() {
  const all = [...bar.querySelectorAll("[data-act]")], ids = Array.isArray(SET.arc) && SET.arc.length >= 3 ? SET.arc : ["tasks", "focus", "agents", "music", "app"];
  all.forEach((b) => { b.hidden = !ids.includes(b.dataset.act); });
  ids.forEach((id) => { const b = all.find((x) => x.dataset.act === id); if (b) bar.append(b); });
  btns = ids.map((id) => all.find((x) => x.dataset.act === id)).filter(Boolean);
  arcMemo = null; hovTo(null); layoutUI(); sendRects(); if (open.bar) sendPanel();
}
Object.assign(window.__vulqenTest, {
  theme: (t, hour) => { if (hour !== undefined) themeHour = hour; if (t) SET.theme = t; applyTheme(); return { dark: document.documentElement.classList.contains("dark"), glass: GLASS === GLASS_D ? "dark" : "light" }; },
  arc: () => btns.map((b) => b.dataset.act),
  arcClick: (a) => { const b = btns.find((x) => x.dataset.act === a); if (b) b.click(); return { card: open.card, base: S.base }; },
  tasks: () => [...list.querySelectorAll(".task")].map((li) => (li.querySelector(".tn") ? "#" + li.querySelector(".tn").textContent + " " : "") + li.querySelector("span").textContent),
  seps: () => list.querySelectorAll(".t-sep").length,
  dragSim: async (i, j) => {
    const r = [...list.querySelectorAll(".task")], g = r[i] && r[i].querySelector(".grip"); if (!g || !r[j]) return false;
    const a = g.getBoundingClientRect(), b = r[j].getBoundingClientRect(), x = a.left + a.width / 2, y0 = a.top + a.height / 2, y1 = b.top + b.height / 2 + (j > i ? 4 : -4);
    const ev = (t, y) => new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, pointerType: "mouse" });
    g.dispatchEvent(ev("pointerdown", y0));
    for (let k = 1; k <= 6; k++) { list.dispatchEvent(ev("pointermove", y0 + (y1 - y0) * k / 6)); await wait(16); }
    list.dispatchEvent(ev("pointerup", y1)); return true;
  },
  chain: () => ({ i: S.chainI, n: S.chainN, next: S.chainNext, base: S.base, kind: $("#fkind").textContent, brk: ($("#brk-l") || {}).textContent }),
  startFocus: (min) => { startFocus(min * 60000); return S.base; },
  finishNow: () => { S.focusEnd = Date.now() - 10; tick(); return { base: S.base, i: S.chainI, n: S.chainN, next: S.chainNext, end: Math.round((S.focusEnd - Date.now()) / 60000) }; },
  stopNow: () => { stopFocus(); return { base: S.base, i: S.chainI, n: S.chainN }; },
  rhythm: (h, n = 80) => { const was = v.hourFn; v.hourFn = () => h; const c = {}; for (let k = 0; k < n; k++) { v.fid = null; v.nextFid = -1; v.dozeUntil = 0; v.dozeWake = false; v.drowsy = 0; v.update(0.001, time); c[v.lastRhythm] = (c[v.lastRhythm] || 0) + 1; } v.hourFn = was; v.fid = null; v.dozeUntil = 0; v.dozeWake = false; v.nextFid = time + 30; return c; },
  bubble: () => ({ shown: !bub.classList.contains("out"), text: bub.querySelector(".txt").textContent, act: $("#bub-act").hidden ? "" : $("#bub-act").textContent }),
  bubbleAct: () => { const b = $("#bub-act"); if (b.hidden) return false; b.click(); return true; }
});

})();
