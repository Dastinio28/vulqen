/* First launch: Vulqen forms out of her own glass, spins up her rings, opens her eyes and waves. Then the app opens. */
(function () {
"use strict";
const api = window.vulqen, T = window.THREE, { Vulqen, makeEnv } = window.VulqenKit;
const canvas = document.getElementById("sv");
const r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" }); r.debug.checkShaderErrors = false;
r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.outputEncoding = T.sRGBEncoding; r.setClearColor(0, 0);
r.setSize(250, 250, false);
const sc = new T.Scene(); sc.environment = makeEnv(r);
const cam = new T.PerspectiveCamera(27, 1, 0.1, 50); cam.position.set(0, 0.1, 7.4); cam.lookAt(0, -0.1, 0);
sc.add(new T.HemisphereLight(0xffffff, 0x7f88c4, 0.3));
const k = new T.DirectionalLight(0xffffff, 0.55); k.position.set(-2.5, 3.5, 4); sc.add(k);
const m = new T.DirectionalLight(0xffffff, 0.45); m.position.set(1.5, 2, -4); sc.add(m);
const v = new Vulqen(); sc.add(v.world);
v.life = false;
v.override = { eye: 0, ringSpd: 0, mote: 3, glow: 1, smile: 0, blush: 0 };
v.snap();

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const K = reduce ? 0.5 : 1;                     // time scale
const D = 4.4 * K;
const LINES = [[0, "Polishing the glass"], [1.2, "Spinning up her rings"], [2.4, "Opening her eyes"], [3.2, "Saying hi"]];
const line = document.getElementById("line"), bar = document.getElementById("bar"), name = document.getElementById("name"), card = document.getElementById("card");
const shellOpacity = v.shellMat.opacity;
const back = (p) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
const elastic = (p) => p <= 0 ? 0 : p >= 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * 2.0944) + 1;
const seg = (t, a, b) => Math.max(0, Math.min(1, (t - a * K) / ((b - a) * K)));
let li = 0, done = false, eyes = false, waved = false;
const t0 = performance.now(); let last = t0;
function frame(now) {
  const t = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!eyes && t > 1.2 * K) v.override = { eye: 0, ringSpd: 3.2, mote: 2.2, glow: 1, smile: 0, blush: 0 };
  if (!eyes && t > 2.4 * K) { eyes = true; v.override = null; v.poke(); }
  if (!waved && t > 3.0 * K && !reduce) { waved = true; v.wave(); }
  v.update(dt, t);
  // body forms, then the rings grow around it
  v.world.scale.setScalar(Math.max(0.001, elastic(seg(t, 0.15, 1.5))));
  v.shellMat.opacity = shellOpacity * seg(t, 0.1, 1.0);
  v.ringA.scale.setScalar(Math.max(0.001, back(seg(t, 0.9, 1.7))));
  v.ringB.scale.setScalar(Math.max(0.001, back(seg(t, 1.2, 2.0))));
  r.render(sc, cam);
  if (t > 1.6 * K) name.classList.add("on");
  while (li < LINES.length - 1 && t > LINES[li + 1][0] * K) {
    li++; const txt = LINES[li][1];
    line.classList.add("swap"); setTimeout(() => { line.textContent = txt; line.classList.remove("swap"); }, 180);
  }
  const p = Math.min(1, t / D), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  bar.style.transform = "scaleX(" + e.toFixed(4) + ")";
  if (t > D && !done) { done = true; card.classList.add("out"); setTimeout(() => api.splashDone(), 480); }
  if (t < D + 1) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
