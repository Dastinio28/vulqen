/* Full-screen overlay: when you get distracted, Vulqen throws things at the middle of your screen.
   They fly toward you, hit the glass, stay stuck there while you are distracted, then fall away. */
(function () {
"use strict";
const api = window.vulqen, T = window.THREE, { makeEnv, makeProp } = window.VulqenKit;
const canvas = document.getElementById("fx");
const r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" }); r.debug.checkShaderErrors = false;
r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
r.outputEncoding = T.sRGBEncoding;
r.setClearColor(0x000000, 0);
const scene = new T.Scene();
scene.environment = makeEnv(r);
scene.add(new T.HemisphereLight(0xffffff, 0x8a92c8, 0.45));
const key = new T.DirectionalLight(0xffffff, 0.85); key.position.set(-0.6, 0.9, 1); scene.add(key);
const fill = new T.DirectionalLight(0xdfe6ff, 0.3); fill.position.set(0.8, -0.2, 0.6); scene.add(fill);
let W = window.innerWidth, H = window.innerHeight;
const cam = new T.OrthographicCamera(0, W, H, 0, -3000, 3000); cam.position.z = 1500;
function resize() { W = window.innerWidth; H = window.innerHeight; r.setSize(W, H, false); cam.right = W; cam.top = H; cam.updateProjectionMatrix(); }
resize(); window.addEventListener("resize", resize);

/* soft contact shadow under each object, as if it were stuck on the glass */
const shTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"); const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, "rgba(10,12,30,.55)"); g.addColorStop(1, "rgba(10,12,30,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();

const KINDS = ["ball", "sticky", "note", "ball", "pencil", "sticky", "timer", "ball", "sticky"];
const MAX_STUCK = 14;
let items = [], running = false, last = 0, layer = 0;

api.onThrow((d) => {
  if (Math.abs(d.w - W) > 2 || Math.abs(d.h - H) > 2) resize();
  spawn(d.x, H - d.y);                                    // first one right away, so the loop never starts empty
  for (let i = 1; i < d.n; i++) setTimeout(() => { spawn(d.x, H - d.y); start(); }, i * 170);
  start();
});
api.onClear(() => { items.forEach((p) => drop(p)); start(); });
function start() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); } }

function drop(p) {
  if (p.mode === "fall") return;
  p.mode = "fall"; p.life = 0;
  p.v = new T.Vector3((Math.random() - 0.5) * 500, 150 + Math.random() * 350, 0);
}
function spawn(x, y) {
  const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
  const o = makeProp(kind);
  const size = (kind === "ball" ? 170 : 190) + Math.random() * 60;
  scene.add(o);
  const shadow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0 }));
  shadow.position.z = -900; scene.add(shadow);
  // target: the middle of the screen, where it bothers you most
  const tx = W / 2 + (Math.random() - 0.5) * W * 0.46, ty = H / 2 + (Math.random() - 0.5) * H * 0.42;
  const finalRot = new T.Euler((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 1.4);
  if (kind === "ball") finalRot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
  const p = { o, shadow, kind, size, mode: "fly", life: 0, dur: 0.55 + Math.random() * 0.3,
    from: new T.Vector2(x, y), to: new T.Vector2(tx, ty), arc: 120 + Math.random() * 180,
    spin: new T.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10),
    rot: finalRot, ph: Math.random() * 6, v: null, z: 300 + (layer++ % 15) * 190 };   // newest on top, no overlap in depth
  o.scale.setScalar(size * 0.35);
  items.push(p);
  const stuck = items.filter((q) => q.mode !== "fall");
  if (stuck.length > MAX_STUCK) drop(stuck[0]);
}

function dispose(o) {
  o.traverse((m) => {
    if (m.geometry) m.geometry.dispose();
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => { if (x.userData && x.userData.ownMap && x.map) x.map.dispose(); x.dispose(); });
  });
}
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function loop(now) {
  const dt = Math.min(0.04, (now - last) / 1000); last = now;
  for (const p of items) {
    p.life += dt;
    const o = p.o;
    if (p.mode === "fly") {
      const t = Math.min(1, p.life / p.dur), e = easeOut(t);
      o.position.set(p.from.x + (p.to.x - p.from.x) * e, p.from.y + (p.to.y - p.from.y) * e + p.arc * Math.sin(Math.PI * t), p.z);
      o.scale.setScalar(p.size * (0.35 + 0.75 * e));                         // flying toward you
      o.rotation.set(p.rot.x + p.spin.x * (1 - t), p.rot.y + p.spin.y * (1 - t), p.rot.z + p.spin.z * (1 - t));
      p.shadow.material.opacity = 0.35 * e;
      if (t >= 1) { p.mode = "stuck"; p.life = 0; }
    } else if (p.mode === "stuck") {
      const k = Math.exp(-p.life * 7) * Math.sin(p.life * 26);             // splat on the glass
      o.scale.set(p.size * (1.1 + 0.16 * k), p.size * (1.1 - 0.16 * k), p.size * 1.1);
      o.position.set(p.to.x + Math.sin(p.life * 1.3 + p.ph) * 4, p.to.y + Math.sin(p.life * 1.7 + p.ph) * 6, p.z);
      o.rotation.set(p.rot.x + Math.sin(p.life * 0.9 + p.ph) * 0.05, p.rot.y + Math.sin(p.life * 0.7 + p.ph) * 0.06, p.rot.z);
      p.shadow.material.opacity = 0.35;
      if (p.life > 90) drop(p);                                                // safety
    } else {
      p.v.y -= 2600 * dt;
      o.position.x += p.v.x * dt; o.position.y += p.v.y * dt;
      o.rotation.x += 3 * dt; o.rotation.z += (p.v.x > 0 ? -2 : 2) * dt;
      p.shadow.material.opacity = Math.max(0, p.shadow.material.opacity - dt * 1.5);
    }
    const s = o.scale.x * 0.95;
    p.shadow.scale.set(s, s * 0.9, 1);
    p.shadow.position.set(o.position.x + 0.06 * s, o.position.y - 0.08 * s, -900);
  }
  items = items.filter((p) => {
    if (p.mode === "fall" && p.o.position.y < -p.size) { scene.remove(p.o); scene.remove(p.shadow); dispose(p.o); p.shadow.geometry.dispose(); p.shadow.material.dispose(); return false; }
    return true;
  });
  r.render(scene, cam);
  if (items.length) requestAnimationFrame(loop);
  else { running = false; r.clear(); api.fxIdle(); }
}
})();
