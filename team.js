"use strict";
/* Vulqen for Teams, the member side. A team is one Firestore document (teams/{code}) holding its name and policy,
   readable with the team code and changed only by its admin (see firestore.rules). Members add anonymous totals
   to a weekly counter (teams/{code}/weeks/{YYYY-Www}) with increments: no per-person data is ever stored.
   The team code can come from the user, a vulqen://join link, or IT (registry policy / ProgramData file). */
const fs = require("fs"), path = require("path");
const { execFile } = require("child_process");

const PROJECT = "veyra-companion", KEY = "AIzaSyACItJ3-yn0weeK9fCdQA5uRj5CTGK3CyA";
const DOCS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/";
const QUIET_IDS = ["whatsapp", "instagram", "youtube", "tiktok", "snapchat", "messenger", "facebook", "discord", "telegram", "x", "reddit", "linkedin"];
const DASHBOARD = "https://getvulqen.web.app/team";

function parseCode(s) {
  const c = String(s || "").toLowerCase().replace(/^vulqen:\/\/join\/?/, "").replace(/[^a-z0-9]/g, "");
  return /^[a-z0-9]{20,40}$/.test(c) ? c : null;
}
const fmtCode = (c) => (c || "").match(/.{1,4}/g).join("-");

/* Firestore REST value -> plain JS */
function val(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return !!v.booleanValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(val);
  if ("mapValue" in v) { const o = {}; for (const k in v.mapValue.fields || {}) o[k] = val(v.mapValue.fields[k]); return o; }
  return null;
}
function cleanPolicy(p) {
  p = p && typeof p === "object" ? p : {};
  const sites = Array.isArray(p.blockSites) ? [...new Set(p.blockSites.map((s) => String(s).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 60) : [];
  const quiet = Array.isArray(p.quietApps) ? p.quietApps.filter((x) => QUIET_IDS.includes(x)) : [];
  const fm = Math.round(Number(p.focusMin) || 25);
  return { blockSites: sites, quietApps: quiet, forceBlock: !!p.forceBlock, hideInShares: !!p.hideInShares, shareStats: p.shareStats !== false, focusMin: Math.max(5, Math.min(120, Math.round(fm / 5) * 5)) };
}
async function fetchTeam(code) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
  try {
    const r = await fetch(DOCS + "teams/" + code + "?key=" + KEY, { cache: "no-store", signal: ac.signal });
    if (r.status === 404 || r.status === 403) return { ok: false, error: "No team has this code. Check it with your admin." };
    if (!r.ok) return { ok: false, error: "Can't reach Vulqen's servers right now." };
    const j = await r.json(), f = j.fields || {};
    return { ok: true, team: { id: code, name: String(val(f.name) || "Your team").slice(0, 60), policy: cleanPolicy(val(f.policy)) } };
  } catch (_) { return { ok: false, error: "Can't reach Vulqen's servers right now." }; }
  finally { clearTimeout(t); }
}

/* ISO week id, e.g. 2026-W49 */
function weekId(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return y + "-W" + String(w).padStart(2, "0");
}
const isoDay = (d) => d.getDay() || 7;
/* add totals to this week's counter (one request, increments only) */
async function pushWeek(code, wk, delta) {
  const tr = [];
  const num = (f, v, int) => { if (v) tr.push({ fieldPath: f, increment: int ? { integerValue: String(Math.round(v)) } : { doubleValue: Math.round(v * 10) / 10 } }); };
  num("members", delta.members, true); num("focusMin", delta.focusMin); num("sessions", delta.sessions, true);
  num("distract", delta.distract, true); num("blocked", delta.blocked, true); num("breaks", delta.breaks, true);
  for (const k in delta.h || {}) if (/^[1-7]-\d\d$/.test(k)) num("h.`" + k + "`", delta.h[k]);
  if (!tr.length) return true;
  const body = { writes: [{ transform: { document: "projects/" + PROJECT + "/databases/(default)/documents/teams/" + code + "/weeks/" + wk, fieldTransforms: tr } }] };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
  try {
    const r = await fetch(DOCS.replace(/\/documents\/$/, "/documents:commit") + "?key=" + KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
    return r.ok;
  } catch (_) { return false; } finally { clearTimeout(t); }
}

/* team code set by IT: HKLM/HKCU\SOFTWARE\Policies\Vulqen TeamCode, or %ProgramData%\Vulqen\team.json { "team": "..." } */
function regValue(hive) {
  return new Promise((res) => execFile("reg", ["query", hive + "\\SOFTWARE\\Policies\\Vulqen", "/v", "TeamCode"], { windowsHide: true, encoding: "utf8" }, (err, out) => {
    const m = !err && String(out).match(/TeamCode\s+REG_\w+\s+(\S+)/i); res(m ? parseCode(m[1]) : null);
  }));
}
async function policyCode() {
  if (process.env.VULQEN_TEAMCODE) return parseCode(process.env.VULQEN_TEAMCODE);
  if (process.env.VULQEN_USERDATA) return null;                       // tests ignore machine policies
  const a = await regValue("HKLM"); if (a) return a;
  const b = await regValue("HKCU"); if (b) return b;
  try { const j = JSON.parse(fs.readFileSync(path.join(process.env.ProgramData || "C:\\ProgramData", "Vulqen", "team.json"), "utf8")); return parseCode(j.team || j.teamCode); } catch (_) { return null; }
}

module.exports = { parseCode, fmtCode, fetchTeam, cleanPolicy, weekId, isoDay, pushWeek, policyCode, QUIET_IDS, DASHBOARD };
