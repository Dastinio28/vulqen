/* Vulqen sync: the PC and the phone share one Firestore document whose id is a long secret (shown as a QR code).
   Used by the Electron main process (Node) and by the web app (browser). Only tasks, focus length, focus timer
   and focus statistics are shared. Window titles never leave the PC. */
(function (root, factory) {
  const m = factory();
  if (typeof module === "object" && module.exports) module.exports = m; else root.VulqenSync = m;
})(typeof self !== "undefined" ? self : this, function () {
"use strict";
const PROJECT = "veyra-companion";   // Firebase project id (cannot be renamed)
const KEY = "AIzaSyACItJ3-yn0weeK9fCdQA5uRj5CTGK3CyA";
const WEB = "https://vulqen.web.app";
const DOWNLOAD = "https://github.com/Dastinio28/vulqen/releases/latest/download/Vulqen-Setup.exe";
const BASE = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/spaces/";
const KEEP_DAYS = 70, TOMB_DAYS = 30;

function randomId(n) {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789", out = [];
  const bytes = new Uint8Array(n);
  (typeof crypto !== "undefined" && crypto.getRandomValues ? crypto : require("crypto").webcrypto).getRandomValues(bytes);
  for (const b of bytes) out.push(a[b % a.length]);
  return out.join("");
}
const dayKey = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

/* local state shape shared by both sides:
   { tasks:[{id,text,done}], focusMin, stats:{days:{date:{focusMin,sessions,tasksDone}}},
     sync:{ id, device, tmeta:{id:t}, tomb:{id:t}, fmT, focus:{mode,end,dur,t,by}, others:{device:{date:[f,s,k]}} } } */
function ensure(state) {
  state.sync = state.sync || {};
  const s = state.sync;
  if (!s.device) s.device = randomId(12);
  s.tmeta = s.tmeta || {}; s.tomb = s.tomb || {}; s.others = s.others || {};
  if (!s.fmT) s.fmT = 0;
  if (!s.focus) s.focus = { mode: "repos", end: 0, dur: 0, t: 0, by: "" };
  return s;
}
/* record which tasks changed (called by the side that edited the list) */
function touchTasks(state, prev, now = Date.now()) {
  const s = ensure(state), before = new Map((prev || []).map((t, i) => [String(t.id), [t, i]]));
  const after = new Set();
  (state.tasks || []).forEach((t, i) => {   // 0.8: a task moved in the list or given another day counts as changed
    const k = String(t.id); after.add(k);
    const b = before.get(k), o = b && b[0];
    if (!o || o.text !== t.text || !!o.done !== !!t.done || (o.day || "") !== (t.day || "") || b[1] !== i || !s.tmeta[k]) s.tmeta[k] = now;
    delete s.tomb[k];
  });
  for (const k of before.keys()) if (!after.has(k)) { s.tomb[k] = now; delete s.tmeta[k]; }
}
function toDoc(state) {
  const s = ensure(state), tasks = {};
  (state.tasks || []).forEach((t, i) => { tasks[t.id] = { x: t.text, d: t.done ? 1 : 0, t: s.tmeta[String(t.id)] || 1, o: i }; if (t.day) tasks[t.id].y = t.day; if (t.ext) { tasks[t.id].e = t.ext; tasks[t.id].s = t.src || ""; if (t.url) tasks[t.id].u = t.url; } });   // e/s/u: task imported from another app; o: place in the list; y: the day it's for
  for (const k in s.tomb) if (!tasks[k]) tasks[k] = { del: 1, t: s.tomb[k] };
  const cut = dayKey(new Date(Date.now() - KEEP_DAYS * 864e5)), mine = {};
  const days = (state.stats && state.stats.days) || {};
  for (const d in days) if (d >= cut) mine[d] = [days[d].focusMin || 0, days[d].sessions || 0, days[d].tasksDone || 0];
  const stats = Object.assign({}, s.others, { [s.device]: mine });
  return { tasks, fm: { v: state.focusMin || 25, t: s.fmT || 0 }, focus: s.focus, stats };
}
/* merge a remote document into the local state; returns what changed locally */
function mergeInto(state, doc) {
  const s = ensure(state), ch = { tasks: false, focusMin: false, focus: false, stats: false };
  if (!doc) return ch;
  const local = new Map((state.tasks || []).map((t) => [String(t.id), t])), place = new Map();
  (state.tasks || []).forEach((t, i) => place.set(String(t.id), i));
  const ids = new Set([...local.keys(), ...Object.keys(s.tomb), ...Object.keys(doc.tasks || {})]);
  const next = [];
  for (const k of ids) {
    const r = (doc.tasks || {})[k];
    const lt = local.has(k) ? s.tmeta[k] || 0 : s.tomb[k] || 0;
    if (r && r.t > lt) {
      if (r.del) { s.tomb[k] = r.t; delete s.tmeta[k]; }
      else { s.tmeta[k] = r.t; delete s.tomb[k]; const o = { id: isNaN(+k) ? k : +k, text: String(r.x || "").slice(0, 200), done: !!r.d }; place.set(k, typeof r.o === "number" ? r.o : 1e6 + (+k || 0)); if (/^\d{4}-\d{2}-\d{2}$/.test(r.y || "")) o.day = r.y; if (typeof r.e === "string") { o.ext = r.e.slice(0, 200); o.src = String(r.s || "").slice(0, 40); if (/^https:\/\//.test(r.u || "")) o.url = String(r.u).slice(0, 400); } next.push(o); }
    } else if (local.has(k)) next.push(local.get(k));
  }
  next.sort((a, b) => (place.get(String(a.id)) ?? 1e6) - (place.get(String(b.id)) ?? 1e6) || (+a.id || 0) - (+b.id || 0));
  const sig = (arr) => JSON.stringify(arr.map((t) => [String(t.id), t.text, !!t.done, t.ext || "", t.day || ""]));
  if (sig(next) !== sig(state.tasks || [])) { state.tasks = next; ch.tasks = true; }
  const old = Date.now() - TOMB_DAYS * 864e5;
  for (const k in s.tomb) if (s.tomb[k] < old) delete s.tomb[k];
  if (doc.fm && doc.fm.t > (s.fmT || 0)) { s.fmT = doc.fm.t; if (doc.fm.v !== state.focusMin) { state.focusMin = doc.fm.v; ch.focusMin = true; } }
  if (doc.focus && doc.focus.t > (s.focus.t || 0)) { s.focus = Object.assign({}, doc.focus); ch.focus = true; }
  const others = {};
  for (const dev in doc.stats || {}) if (dev !== s.device) others[dev] = doc.stats[dev];
  if (JSON.stringify(others) !== JSON.stringify(s.others)) { s.others = others; ch.stats = true; }
  return ch;
}
/* this device's days + every other device's days, summed */
function combinedDays(state) {
  const s = ensure(state), out = {};
  const add = (d, f, n, k) => { const o = out[d] || (out[d] = { focusMin: 0, sessions: 0, tasksDone: 0 }); o.focusMin += f; o.sessions += n; o.tasksDone += k; };
  const days = (state.stats && state.stats.days) || {};
  for (const d in days) add(d, days[d].focusMin || 0, days[d].sessions || 0, days[d].tasksDone || 0);
  for (const dev in s.others) for (const d in s.others[dev]) { const a = s.others[dev][d]; add(d, a[0] || 0, a[1] || 0, a[2] || 0); }
  return out;
}

/* ---------- Firestore REST ---------- */
async function getDoc(id) {
  const r = await fetch(BASE + id + "?key=" + KEY, { cache: "no-store" });
  if (r.status === 404) return { doc: null, time: null };
  if (!r.ok) throw new Error("sync get " + r.status);
  const j = await r.json();
  let doc = null; try { doc = JSON.parse(j.fields.data.stringValue); } catch (_) {}
  return { doc, time: j.updateTime };
}
async function putDoc(id, doc, time) {
  let u = BASE + id + "?key=" + KEY + "&updateMask.fieldPaths=data&updateMask.fieldPaths=v";
  u += time ? "&currentDocument.updateTime=" + encodeURIComponent(time) : "&currentDocument.exists=false";
  const r = await fetch(u, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: { data: { stringValue: JSON.stringify(doc) }, v: { integerValue: "2" } } }) });
  if (r.status === 400 || r.status === 409 || r.status === 412) return false;   // someone wrote first: merge again
  if (!r.ok) throw new Error("sync put " + r.status);
  return true;
}
/* pull, merge, push only if the shared document is behind; retried when the other device wrote at the same time */
async function syncNow(state) {
  const s = ensure(state);
  if (!s.id) return null;
  const total = { tasks: false, focusMin: false, focus: false, stats: false };
  for (let i = 0; i < 4; i++) {
    const { doc, time } = await getDoc(s.id);
    const ch = mergeInto(state, doc);
    for (const k in ch) total[k] = total[k] || ch[k];
    const mine = toDoc(state);
    if (doc && JSON.stringify(mine) === JSON.stringify(doc)) break;
    if (await putDoc(s.id, mine, time)) break;
  }
  s.lastSync = Date.now();
  return total;
}
const linkFor = (id) => WEB + "/#link=" + id;
return { PROJECT, WEB, DOWNLOAD, randomId, dayKey, ensure, touchTasks, toDoc, mergeInto, combinedDays, syncNow, linkFor };
});
