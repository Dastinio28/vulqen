"use strict";
/* Quiet during a focus: Windows toast banners from the chosen apps are switched off while a focus runs and switched
   back exactly as they were afterwards (per-app "Enabled" value under HKCU\...\Notifications\Settings, the same
   switch as Settings > System > Notifications). Sites open in a browser are silenced by the Vulqen extension. */
const { execFile } = require("child_process");

const ROOT = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings";
const CATALOG = [
  { id: "whatsapp", name: "WhatsApp", re: /whatsapp/i, domains: ["web.whatsapp.com", "whatsapp.com"] },
  { id: "instagram", name: "Instagram", re: /instagram/i, domains: ["instagram.com"] },
  { id: "youtube", name: "YouTube", re: /youtube/i, domains: ["youtube.com"] },
  { id: "tiktok", name: "TikTok", re: /tiktok|bytedance/i, domains: ["tiktok.com"] },
  { id: "snapchat", name: "Snapchat", re: /snapchat/i, domains: ["snapchat.com"] },
  { id: "messenger", name: "Messenger", re: /messenger/i, domains: ["messenger.com"] },
  { id: "facebook", name: "Facebook", re: /^facebook\.facebook|facebook(?!.*(instagram|messenger))/i, domains: ["facebook.com"] },
  { id: "discord", name: "Discord", re: /discord/i, domains: ["discord.com"] },
  { id: "telegram", name: "Telegram", re: /telegram/i, domains: ["web.telegram.org", "telegram.org"] },
  { id: "x", name: "X", re: /twitter|\.x_|^x\b/i, domains: ["x.com", "twitter.com"] },
  { id: "reddit", name: "Reddit", re: /reddit/i, domains: ["reddit.com"] },
  { id: "linkedin", name: "LinkedIn", re: /linkedin/i, domains: ["linkedin.com"] }
];
const DEFAULT_IDS = ["whatsapp", "instagram", "youtube", "tiktok", "snapchat", "messenger", "discord", "telegram"];

const run = (args) => new Promise((res) => execFile("reg", args, { windowsHide: true, encoding: "utf8" }, (err, out) => res(err ? null : String(out))));
const keyName = (full) => full.slice(full.lastIndexOf("\\") + 1);
/* a readable name for an app id like 5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App */
function prettyName(id) {
  const c = CATALOG.find((x) => x.re.test(id));
  const phone = /YourPhoneNotifications_/i.test(id) ? " (phone)" : "";
  if (c) return c.name + phone;
  const web = id.match(/!https?:\/\/(?:www\.)?([^/]+)/i);
  if (web) return web[1].slice(0, 40);
  const office = id.match(/Office\.(WINWORD|EXCEL|POWERPNT|OUTLOOK|ONENOTE)/i);
  if (office) return { WINWORD: "Word", EXCEL: "Excel", POWERPNT: "PowerPoint", OUTLOOK: "Outlook", ONENOTE: "OneNote" }[office[1].toUpperCase()];
  if (phone) { const p = id.split("YourPhoneNotifications_")[1].split(".").pop(); return (/^[0-9a-f-]{20,}$/i.test(p) ? "Phone app" : p.replace(/([a-z])([A-Z])/g, "$1 $2")) + phone; }
  let s = id.split("!")[0];
  if (/\.exe$/i.test(s)) s = s.split("\\").pop().replace(/\.exe$/i, "");
  s = s.replace(/_[a-z0-9]{10,}$/i, "");
  const parts = s.split(".").filter((p) => !/^[0-9A-F]{6,}$/i.test(p) && !/^(com|microsoft|windows|app|desktop)$/i.test(p));
  s = (parts.pop() || s).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim();
  return s.slice(0, 40) || id.slice(0, 40);
}
/* every app that has sent a notification on this PC (Windows keeps one key per app) */
async function senders() {
  const out = await run(["query", ROOT]);
  if (!out) return [];
  return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.toUpperCase().startsWith("HKEY_CURRENT_USER")).map(keyName)
    .filter((k) => k && !/^(Windows\.SystemToast|Microsoft\.Windows\.|windows\.immersivecontrolpanel|NotifyIconGeneratedAumid_|Settings$|app\.veyra\.beta)/i.test(k) && !/YourPhone(Calling|DeviceStatus|Setup)/i.test(k))
    .map((id) => ({ id, name: prettyName(id), group: (CATALOG.find((c) => c.re.test(id)) || {}).id || null }));
}
async function getEnabled(id) {
  const out = await run(["query", ROOT + "\\" + id, "/v", "Enabled"]);
  const m = out && out.match(/Enabled\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  return m ? parseInt(m[1], 16) : null;
}
const setEnabled = (id, v) => (v == null ? run(["delete", ROOT + "\\" + id, "/v", "Enabled", "/f"]) : run(["add", ROOT + "\\" + id, "/v", "Enabled", "/t", "REG_DWORD", "/d", String(v), "/f"]));

/* switch off banners for the chosen groups + custom app ids; returns what to restore */
async function mute(groupIds, customIds) {
  const groups = CATALOG.filter((c) => (groupIds || []).includes(c.id));
  const all = await senders();
  const targets = new Set(all.filter((s) => groups.some((g) => g.re.test(s.id)) || (customIds || []).includes(s.id)).map((s) => s.id));
  const done = [];
  for (const id of targets) {
    const prev = await getEnabled(id);
    if (prev === 0) continue;                      // already off: leave it to the user
    if (await setEnabled(id, 0)) done.push({ id, prev });
  }
  return done;
}
async function restore(list) {
  const left = [];
  for (const it of list || []) { if (!(await setEnabled(it.id, it.prev == null ? null : it.prev))) { if ((await getEnabled(it.id)) === 0) left.push(it); } }
  return left;
}
const domainsFor = (groupIds) => [...new Set(CATALOG.filter((c) => (groupIds || []).includes(c.id)).flatMap((c) => c.domains))];

module.exports = { CATALOG, DEFAULT_IDS, senders, mute, restore, domainsFor, prettyName, getEnabled, ROOT };
/* on quit: put everything back before the process ends */
function restoreSync(list) {
  const { execFileSync } = require("child_process");
  for (const it of list || []) {
    try {
      if (it.prev == null) execFileSync("reg", ["delete", ROOT + "\\" + it.id, "/v", "Enabled", "/f"], { windowsHide: true, stdio: "ignore" });
      else execFileSync("reg", ["add", ROOT + "\\" + it.id, "/v", "Enabled", "/t", "REG_DWORD", "/d", String(it.prev), "/f"], { windowsHide: true, stdio: "ignore" });
    } catch (_) {}
  }
}
module.exports.restoreSync = restoreSync;
