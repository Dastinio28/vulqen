// Mail and calendars in Vulqen: Gmail and Google Calendar, Outlook (Microsoft 365, Outlook.com) mail and calendar,
// any other mailbox by IMAP (app password), and any calendar by its private iCal link (.ics).
// Read only: Vulqen lists unread mail (sender, subject, first words) and the coming events, says when a new mail
// arrives and reminds before an event. Nothing is sent, moved, deleted or marked as read. Sign-ins and passwords
// are kept encrypted on this PC (Electron safeStorage, through the enc/dec functions given by main.js).
"use strict";
const http = require("http"), https = require("https"), crypto = require("crypto"), fs = require("fs"), path = require("path");

const POLL_MS = 60000, CAL_MS = 5 * 60000, KEEP_MAIL = 30, AHEAD_DAYS = 7;
const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly";
const MS_SCOPES = "offline_access openid email User.Read Mail.Read Calendars.Read";
// IMAP servers of common providers (a domain not listed: imap.<domain>)
const IMAP_HOSTS = {
  "gmail.com": "imap.gmail.com", "googlemail.com": "imap.gmail.com", "yahoo.com": "imap.mail.yahoo.com", "yahoo.fr": "imap.mail.yahoo.com",
  "icloud.com": "imap.mail.me.com", "me.com": "imap.mail.me.com", "mac.com": "imap.mail.me.com", "gmx.com": "imap.gmx.com", "gmx.fr": "imap.gmx.net",
  "gmx.de": "imap.gmx.net", "web.de": "imap.web.de", "orange.fr": "imap.orange.fr", "wanadoo.fr": "imap.orange.fr", "free.fr": "imap.free.fr",
  "sfr.fr": "imap.sfr.fr", "laposte.net": "imap.laposte.net", "aol.com": "imap.aol.com", "zoho.com": "imap.zoho.com", "proton.me": "127.0.0.1",
  "fastmail.com": "imap.fastmail.com", "yandex.com": "imap.yandex.com", "mail.ru": "imap.mail.ru", "bluewin.ch": "imaps.bluewin.ch"
};
const WEBMAIL = {
  "gmail.com": "https://mail.google.com/", "googlemail.com": "https://mail.google.com/", "yahoo.com": "https://mail.yahoo.com/", "yahoo.fr": "https://mail.yahoo.com/",
  "icloud.com": "https://www.icloud.com/mail", "me.com": "https://www.icloud.com/mail", "gmx.com": "https://www.gmx.com/", "gmx.fr": "https://www.gmx.fr/",
  "orange.fr": "https://mail.orange.fr/", "wanadoo.fr": "https://mail.orange.fr/", "free.fr": "https://webmail.free.fr/", "sfr.fr": "https://webmail.sfr.fr/",
  "laposte.net": "https://www.laposte.net/accueil", "aol.com": "https://mail.aol.com/", "fastmail.com": "https://app.fastmail.com/"
};
const OAUTH_ONLY = /^(outlook|hotmail|live|msn)\.[a-z.]+$/i;

class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };
const clip = (s, n) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const b64url = (b) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function request(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), body = opts.body == null ? null : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    const req = https.request({ method: opts.method || (body ? "POST" : "GET"), hostname: u.hostname, path: u.pathname + u.search, port: u.port || 443,
      headers: Object.assign({ "User-Agent": "Vulqen", Accept: "application/json" }, body ? { "Content-Length": Buffer.byteLength(body) } : {}, opts.headers || {}), timeout: 20000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (opts.hops || 0) < 4) {
        res.resume(); return resolve(request(new URL(res.headers.location, url).href, Object.assign({}, opts, { hops: (opts.hops || 0) + 1 })));
      }
      const chunks = []; let n = 0;
      res.on("data", (c) => { n += c.length; if (n > (opts.max || 8e6)) { req.destroy(); reject(new UserError("The answer was too large.")); } else chunks.push(c); });
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null; try { json = JSON.parse(text); } catch (_) {}
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}
const form = (o) => Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");

/* ---------- OAuth for desktop apps: the browser signs in, a one-time local page on 127.0.0.1 gets the code ---------- */
function oauthFlow(o) {
  // o: { authUrl, tokenUrl, clientId, clientSecret, scope, extra, openUrl, name }
  return new Promise((resolve, reject) => {
    const verifier = b64url(crypto.randomBytes(48)), challenge = b64url(crypto.createHash("sha256").update(verifier).digest()), state = b64url(crypto.randomBytes(16));
    let done = false;
    const page = (title, text) => '<!doctype html><meta charset="utf-8"><title>Vulqen</title><body style="font:16px system-ui;background:#F4F3FB;color:#262B4A;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px"><h1 style="font-size:24px">' + title + "</h1><p>" + text + "</p></div>";
    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, "http://127.0.0.1");
      if (u.pathname !== "/cb") { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (u.searchParams.get("state") !== state || !u.searchParams.get("code")) {
        res.end(page("Not connected", "The sign-in was cancelled. You can close this tab."));
        finish(new UserError(u.searchParams.get("error") === "access_denied" ? "Sign-in cancelled." : "The sign-in didn't finish.")); return;
      }
      res.end(page("Connected to Vulqen", o.name + " is connected. You can close this tab and go back to Vulqen."));
      try {
        const r = await request(o.tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form({ grant_type: "authorization_code", code: u.searchParams.get("code"), redirect_uri: redirect, client_id: o.clientId, client_secret: o.clientSecret, code_verifier: verifier, scope: o.tokenScope }) });
        if (r.status !== 200 || !r.json || !r.json.refresh_token) finish(new UserError("The sign-in worked but no lasting access was given. Try again."));
        else finish(null, r.json);
      } catch (e) { finish(new UserError("Couldn't reach " + o.name + ".")); }
    });
    let redirect = "";
    const timer = setTimeout(() => finish(new UserError("The sign-in took too long. Try again.")), 5 * 60000);
    function finish(err, val) { if (done) return; done = true; clearTimeout(timer); setTimeout(() => srv.close(), 500); err ? reject(err) : resolve(val); }
    srv.listen(0, "127.0.0.1", () => {
      redirect = (o.localhost ? "http://localhost:" : "http://127.0.0.1:") + srv.address().port + "/cb";
      const q = Object.assign({ client_id: o.clientId, redirect_uri: redirect, response_type: "code", scope: o.scope, state, code_challenge: challenge, code_challenge_method: "S256" }, o.extra || {});
      o.openUrl(o.authUrl + "?" + form(q));
    });
    srv.on("error", (e) => finish(new UserError("Couldn't start the sign-in (" + e.message + ").")));
  });
}

/* ---------- iCal (.ics): events, with daily/weekly/monthly/yearly repeats ---------- */
const WIN_TZ = { "Romance Standard Time": "Europe/Paris", "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Budapest",
  "GMT Standard Time": "Europe/London", "Greenwich Standard Time": "Atlantic/Reykjavik", "E. Europe Standard Time": "Europe/Chisinau", "FLE Standard Time": "Europe/Kiev",
  "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago", "Mountain Standard Time": "America/Denver", "Pacific Standard Time": "America/Los_Angeles",
  "Tokyo Standard Time": "Asia/Tokyo", "China Standard Time": "Asia/Shanghai", "India Standard Time": "Asia/Kolkata", "AUS Eastern Standard Time": "Australia/Sydney",
  "Arabian Standard Time": "Asia/Dubai", "Russian Standard Time": "Europe/Moscow", "UTC": "UTC" };
function zoneOffset(tz, t) {        // minutes to add to UTC to get the wall clock of tz at instant t
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t) / 60000;
  } catch (_) { return null; }
}
function wallToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo, d, h, mi, s);
  if (!tz) return new Date(y, mo, d, h, mi, s).getTime();               // floating time: this PC's clock
  if (tz === "UTC" || tz === "Z") return guess;
  const zone = WIN_TZ[tz] || tz, off = zoneOffset(zone, guess);
  if (off == null) return new Date(y, mo, d, h, mi, s).getTime();
  const t = guess - off * 60000, off2 = zoneOffset(zone, t);
  return off2 != null && off2 !== off ? guess - off2 * 60000 : t;
}
function icsTime(v, params) {
  const m = String(v || "").match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const allDay = !m[4] || /VALUE=DATE(?!-)/i.test(params || "");
  if (allDay) return { t: new Date(+m[1], +m[2] - 1, +m[3]).getTime(), allDay: true };
  const tz = m[7] ? "Z" : ((params || "").match(/TZID=("?)([^;:"]+)\1/i) || [])[2] || "";
  return { t: wallToUtc(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], tz), allDay: false };
}
function parseIcs(text, from, to) {
  const lines = String(text).replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const evs = [], recur = new Map(); let cur = null;
  const unesc = (s) => String(s || "").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = { ex: [] }; continue; }
    if (line === "END:VEVENT") { if (cur && cur.start) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const head = line.slice(0, i), val = line.slice(i + 1), name = head.split(";")[0].toUpperCase(), params = head.slice(name.length);
    if (name === "DTSTART") cur.start = icsTime(val, params);
    else if (name === "DTEND") cur.end = icsTime(val, params);
    else if (name === "DURATION") cur.dur = val;
    else if (name === "SUMMARY") cur.title = unesc(val);
    else if (name === "LOCATION") cur.where = unesc(val);
    else if (name === "DESCRIPTION") cur.desc = unesc(val).slice(0, 2000);
    else if (name === "URL") cur.url = val;
    else if (name === "UID") cur.uid = val;
    else if (name === "RRULE") cur.rrule = val;
    else if (name === "EXDATE") for (const x of val.split(",")) { const e = icsTime(x, params); if (e) cur.ex.push(e.t); }
    else if (name === "RECURRENCE-ID") cur.rid = icsTime(val, params);
    else if (name === "STATUS") cur.cancelled = /CANCELLED/i.test(val);
  }
  const durOf = (e) => {
    if (e.end) return e.end.t - e.start.t;
    const m = String(e.dur || "").match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);
    if (m && m[0] !== "P") return (((+m[1] || 0) * 7 + (+m[2] || 0)) * 86400 + (+m[3] || 0) * 3600 + (+m[4] || 0) * 60 + (+m[5] || 0)) * 1000;
    return e.start.allDay ? 86400000 : 3600000;
  };
  for (const e of evs) if (e.rid && e.uid) { if (!recur.has(e.uid)) recur.set(e.uid, new Set()); recur.get(e.uid).add(e.rid.t); }
  const out = [];
  const push = (e, t) => { if (!e.cancelled) out.push({ title: e.title || "(No title)", start: t, end: t + durOf(e), allDay: e.start.allDay, where: e.where || "", desc: e.desc || "", url: e.url || "" }); };
  for (const e of evs) {
    if (!e.rrule || e.rid) { const d = durOf(e); if (e.start.t < to && e.start.t + d > from) push(e, e.start.t); continue; }
    const R = Object.fromEntries(e.rrule.split(";").map((p) => p.split("=")).map(([k, v]) => [k.toUpperCase(), v]));
    const freq = R.FREQ, step = Math.max(1, +R.INTERVAL || 1), count = +R.COUNT || 0, until = R.UNTIL ? (icsTime(R.UNTIL) || {}).t : 0;
    const days = R.BYDAY ? R.BYDAY.split(",").map((x) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(x.slice(-2))).filter((x) => x >= 0) : null;
    const s = new Date(e.start.t), d = durOf(e), moved = recur.get(e.uid) || new Set();
    let n = 0;
    for (let k = 0; k < 2000; k++) {
      let cands = [];
      if (freq === "DAILY") cands = [new Date(s.getFullYear(), s.getMonth(), s.getDate() + k * step, s.getHours(), s.getMinutes(), s.getSeconds())];
      else if (freq === "WEEKLY") {
        const w0 = new Date(s.getFullYear(), s.getMonth(), s.getDate() - s.getDay() + k * 7 * step, s.getHours(), s.getMinutes(), s.getSeconds());
        cands = (days || [s.getDay()]).slice().sort().map((dw) => new Date(w0.getFullYear(), w0.getMonth(), w0.getDate() + dw, w0.getHours(), w0.getMinutes(), w0.getSeconds()));
      } else if (freq === "MONTHLY") cands = [new Date(s.getFullYear(), s.getMonth() + k * step, s.getDate(), s.getHours(), s.getMinutes(), s.getSeconds())];
      else if (freq === "YEARLY") cands = [new Date(s.getFullYear() + k * step, s.getMonth(), s.getDate(), s.getHours(), s.getMinutes(), s.getSeconds())];
      else break;
      let stop = false;
      for (const c of cands) {
        const t = c.getTime();
        if (t < e.start.t) continue;
        if ((until && t > until) || (count && n >= count) || t > to) { stop = true; break; }
        n++;
        if (t + d > from && !e.ex.includes(t) && !moved.has(t)) push(e, t);
      }
      if (stop) break;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
// a video call link in an event (Meet, Teams, Zoom, Webex, Whereby...)
function joinLink(...texts) {
  for (const s of texts) {
    const m = String(s || "").match(/https:\/\/(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|[\w-]+\.zoom\.us|zoom\.us|[\w-]+\.webex\.com|whereby\.com|meet\.jit\.si|discord\.gg)\/[^\s"'<>)]+/i);
    if (m) return m[0];
  }
  return "";
}

/* ---------- the module ---------- */
function createMail(opts) {
  const log = opts.log || (() => {}), file = path.join(opts.dir, "mail.json");
  const O = opts.oauth || {};
  let accounts = [], timers = [], state = {}, live = { on: false, muted: [] };           // state[id] = { mails: [], events: [], seen: Set, err, t, first }
  const reminded = new Set();

  function load() { try { const j = JSON.parse(fs.readFileSync(file, "utf8")); accounts = Array.isArray(j.accounts) ? j.accounts : []; live = j.outlook && typeof j.outlook === "object" ? { on: !!j.outlook.on, muted: Array.isArray(j.outlook.muted) ? j.outlook.muted.slice(0, 50) : [] } : { on: false, muted: [] }; } catch (_) { accounts = []; } }
  function save() { try { fs.mkdirSync(opts.dir, { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify({ accounts, outlook: live }, null, 1)); fs.renameSync(tmp, file); } catch (e) { log("save " + e.message); } }
  const st = (id) => state[id] || (state[id] = { mails: [], events: [], seen: new Set(), err: "", t: 0, first: true });

  /* tokens */
  async function accessToken(a) {
    const S = st(a.id);
    if (S.tok && S.tokExp > Date.now() + 60000) return S.tok;
    const refresh = opts.dec(a.secret);
    if (!refresh) fail("Sign in again to " + (a.kind === "google" ? "Google" : "Microsoft") + ".");
    const r = a.kind === "google"
      ? await request("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ grant_type: "refresh_token", refresh_token: refresh, client_id: O.google.clientId, client_secret: O.google.clientSecret }) })
      : await request("https://login.microsoftonline.com/common/oauth2/v2.0/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ grant_type: "refresh_token", refresh_token: refresh, client_id: O.microsoft.clientId, scope: MS_SCOPES }) });
    if (r.status !== 200 || !r.json || !r.json.access_token) {
      if (r.status === 400 || r.status === 401) { a.needsSignIn = true; save(); fail("Access ended: sign in again."); }
      fail("Couldn't reach " + (a.kind === "google" ? "Google" : "Microsoft") + " (" + r.status + ").");
    }
    if (r.json.refresh_token && r.json.refresh_token !== refresh) { a.secret = opts.enc(r.json.refresh_token); save(); }
    S.tok = r.json.access_token; S.tokExp = Date.now() + (Number(r.json.expires_in) || 3000) * 1000;
    return S.tok;
  }
  async function api(a, url, extra = {}) {
    const tok = await accessToken(a);
    const r = await request(url, { headers: Object.assign({ Authorization: "Bearer " + tok }, extra) });
    if (r.status === 401) { st(a.id).tok = null; fail("Access ended: sign in again."); }
    if (r.status === 403) fail("Access refused: sign in again and allow mail and calendar.");
    if (r.status >= 400) fail("Error " + r.status + " from " + (a.kind === "google" ? "Google" : "Microsoft") + ".");
    return r.json || {};
  }

  /* Google */
  async function googleMail(a) {
    const list = await api(a, "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=" + KEEP_MAIL + "&q=" + encodeURIComponent("is:unread in:inbox"));
    const ids = (list.messages || []).map((m) => m.id), S = st(a.id), old = new Map(S.mails.map((m) => [m.id, m])), out = [];
    for (const id of ids) {
      if (old.has(a.id + ":" + id)) { out.push(old.get(a.id + ":" + id)); continue; }
      const m = await api(a, "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + id + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject");
      const h = Object.fromEntries((m.payload && m.payload.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
      out.push({ id: a.id + ":" + id, acc: a.id, from: fromName(h.from), addr: fromAddr(h.from), subject: clip(h.subject || "(No subject)", 160), snippet: clip(decodeEntities(m.snippet || ""), 180),
        t: Number(m.internalDate) || Date.now(), url: "https://mail.google.com/mail/?authuser=" + encodeURIComponent(a.email) + "#inbox/" + (m.threadId || id) });
    }
    return { mails: out, unread: (await api(a, "https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX")).messagesUnread || out.length };
  }
  async function googleCal(a) {
    const cals = await api(a, "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=50");
    const from = new Date(Date.now() - 12 * 3600000).toISOString(), to = new Date(Date.now() + AHEAD_DAYS * 86400000).toISOString(), out = [];
    for (const c of (cals.items || []).filter((c) => c.selected !== false && !c.hidden).slice(0, 12)) {
      const r = await api(a, "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(c.id) + "/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin=" + encodeURIComponent(from) + "&timeMax=" + encodeURIComponent(to));
      for (const e of r.items || []) {
        if (e.status === "cancelled" || (e.attendees || []).some((x) => x.self && x.responseStatus === "declined")) continue;
        const allDay = !!(e.start && e.start.date), start = allDay ? localDay(e.start.date) : Date.parse(e.start && e.start.dateTime), end = allDay ? localDay(e.end.date) : Date.parse(e.end && e.end.dateTime);
        if (!start) continue;
        const ep = (e.conferenceData && e.conferenceData.entryPoints || []).find((x) => x.entryPointType === "video");
        out.push({ id: a.id + ":" + e.id, acc: a.id, brand: "gcal", cal: clip(c.summaryOverride || c.summary, 60), color: c.backgroundColor || "", title: clip(e.summary || "(No title)", 160), start, end: end || start + 3600000, allDay,
          where: clip(e.location || "", 120), join: e.hangoutLink || (ep && ep.uri) || joinLink(e.location, e.description), url: e.htmlLink || "" });
      }
    }
    return out;
  }
  /* Microsoft */
  async function msMail(a) {
    const r = await api(a, "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$top=" + KEEP_MAIL + "&$filter=" + encodeURIComponent("isRead eq false") + "&$orderby=" + encodeURIComponent("receivedDateTime desc") + "&$select=id,subject,from,receivedDateTime,bodyPreview,webLink");
    const f = await api(a, "https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=unreadItemCount");
    return { unread: f.unreadItemCount || 0, mails: (r.value || []).map((m) => ({ id: a.id + ":" + m.id, acc: a.id, from: clip((m.from && m.from.emailAddress && (m.from.emailAddress.name || m.from.emailAddress.address)) || "", 80),
      addr: (m.from && m.from.emailAddress && m.from.emailAddress.address) || "", subject: clip(m.subject || "(No subject)", 160), snippet: clip(m.bodyPreview || "", 180), t: Date.parse(m.receivedDateTime) || Date.now(), url: m.webLink || "https://outlook.live.com/mail/" })) };
  }
  async function msCal(a) {
    const from = new Date(Date.now() - 12 * 3600000).toISOString(), to = new Date(Date.now() + AHEAD_DAYS * 86400000).toISOString();
    const r = await api(a, "https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=" + encodeURIComponent(from) + "&endDateTime=" + encodeURIComponent(to) + "&$top=150&$orderby=" + encodeURIComponent("start/dateTime") + "&$select=id,subject,start,end,isAllDay,location,onlineMeeting,webLink,isCancelled,responseStatus,bodyPreview", { Prefer: 'outlook.timezone="UTC"' });
    return (r.value || []).filter((e) => !e.isCancelled && !(e.responseStatus && e.responseStatus.response === "declined")).map((e) => {
      const allDay = !!e.isAllDay, start = allDay ? localDay(String(e.start.dateTime).slice(0, 10)) : Date.parse(e.start.dateTime + "Z"), end = allDay ? localDay(String(e.end.dateTime).slice(0, 10)) : Date.parse(e.end.dateTime + "Z");
      return { id: a.id + ":" + e.id, acc: a.id, brand: "outlookcal", cal: "Outlook", color: "", title: clip(e.subject || "(No title)", 160), start, end, allDay, where: clip(e.location && e.location.displayName || "", 120),
        join: (e.onlineMeeting && e.onlineMeeting.joinUrl) || joinLink(e.location && e.location.displayName, e.bodyPreview), url: e.webLink || "" };
    });
  }
  /* IMAP */
  async function imapMail(a) {
    const { ImapFlow } = require("imapflow");
    const c = new ImapFlow({ host: a.host, port: a.port || 993, secure: true, auth: { user: a.user, pass: opts.dec(a.secret) }, logger: false, emitLogs: false, socketTimeout: 30000 });
    try {
      await c.connect();
    } catch (e) {
      const m = String(e && (e.responseText || e.message) || "");
      if (/auth|login|credentials|password|invalid/i.test(m)) fail("The mail server refused the password. Use an app password (see the steps).");
      fail("Couldn't reach " + a.host + ".");
    }
    try {
      const box = await c.mailboxOpen("INBOX", { readOnly: true });
      const uids = (await c.search({ seen: false }, { uid: true })) || [];
      const pick = uids.slice(-KEEP_MAIL).reverse(), out = [];
      if (pick.length) for await (const m of c.fetch(pick.join(","), { envelope: true, uid: true, internalDate: true }, { uid: true })) {
        const f = (m.envelope.from || [])[0] || {};
        out.push({ id: a.id + ":" + box.uidValidity + ":" + m.uid, acc: a.id, from: clip(f.name || f.address || "", 80), addr: f.address || "", subject: clip(m.envelope.subject || "(No subject)", 160), snippet: "",
          t: (m.internalDate && new Date(m.internalDate).getTime()) || (m.envelope.date && new Date(m.envelope.date).getTime()) || Date.now(), url: a.web || "" });
      }
      out.sort((x, y) => y.t - x.t);
      return { mails: out, unread: uids.length };
    } finally { try { await c.logout(); } catch (_) { try { c.close(); } catch (__) {} } }
  }
  /* iCal link */
  async function icsCal(a) {
    const r = await request(opts.dec(a.secret), { headers: { Accept: "text/calendar, */*" }, max: 15e6 });
    if (r.status !== 200 || !/BEGIN:VCALENDAR/.test(r.text)) fail(r.status === 404 || r.status === 401 ? "This calendar link doesn't work any more." : "Couldn't read this calendar link.");
    const now = Date.now(), brand = icsBrand(opts.dec(a.secret));
    return parseIcs(r.text, now - 12 * 3600000, now + AHEAD_DAYS * 86400000).map((e, i) => ({ id: a.id + ":" + e.start + ":" + i, acc: a.id, brand, cal: a.name, color: "", title: clip(e.title, 160), start: e.start, end: e.end,
      allDay: e.allDay, where: clip(e.where, 120), join: joinLink(e.where, e.url, e.desc), url: "" }));
  }

  function icsBrand(u) { const h = (String(u || "").match(/^https?:\/\/([^/]+)/i) || [])[1] || ""; return /(^|\.)(outlook\.com|office365\.com|office\.com|live\.com|cloud\.microsoft)$/i.test(h) ? "outlookcal" : /(^|\.)google\.com$/i.test(h) ? "gcal" : "calendar"; }
  function fromName(v) { const s = String(v || ""); const m = s.match(/^\s*"?([^"<]*?)"?\s*<[^>]+>/); return clip(m && m[1] ? m[1] : s.replace(/[<>]/g, ""), 80); }
  function fromAddr(v) { const m = String(v || "").match(/<([^>]+)>/); return m ? m[1] : String(v || "").trim(); }
  function decodeEntities(s) { return String(s).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'"); }
  function localDay(s) { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0; }

  /* polling */
  async function pollMail(a, quiet) {
    if (!a.mail) return;
    const S = st(a.id);
    try {
      const r = a.kind === "google" ? await googleMail(a) : a.kind === "microsoft" ? await msMail(a) : a.kind === "imap" ? await imapMail(a) : null;
      if (!r) return;
      const fresh = r.mails.filter((m) => !S.seen.has(m.id));
      r.mails.forEach((m) => S.seen.add(m.id));
      if (S.seen.size > 2000) S.seen = new Set(r.mails.map((m) => m.id));
      S.mails = r.mails; S.unread = r.unread; S.err = ""; S.t = Date.now();
      if (a.needsSignIn) { a.needsSignIn = false; save(); }
      const recent = fresh.filter((m) => Date.now() - m.t < 6 * 3600000);
      if (!S.first && !quiet && recent.length && opts.onNew) opts.onNew(recent.map((m) => Object.assign({ account: a.email || a.name }, m)));
      S.first = false;
    } catch (e) { S.err = e instanceof UserError ? e.message : "Couldn't check this mailbox right now."; if (!(e instanceof UserError)) log(a.kind + " mail " + e.message); }
    changed();
  }
  async function pollCal(a) {
    if (!a.cal) return;
    const S = st(a.id);
    try {
      S.events = a.kind === "google" ? await googleCal(a) : a.kind === "microsoft" ? await msCal(a) : a.kind === "ics" ? await icsCal(a) : [];
      S.calErr = ""; S.calT = Date.now();
    } catch (e) { S.calErr = e instanceof UserError ? e.message : "Couldn't read this calendar right now."; if (!(e instanceof UserError)) log(a.kind + " cal " + e.message); }
    changed();
  }
  /* ---------- Outlook without signing in (0.8.4) ----------
     The new Outlook app (read by vulqen-watch.exe outlook) and Outlook on the web (the Vulqen extension) report each
     account's unread count in its Inbox and the mails listed on screen. A count that goes up is new mail. */
  const liveSt = new Map();                  // email -> { unread, mails, seen, when, base, via: { app, web }, origin, t }
  const LIVE_STRIP = /^\s*((unread|non lu|no le[ií]do|ungelesen|non letto|n[ãa]o lid[oa]|ongelezen|réduit|collapsed|a répondu|replied|comporte des pièces jointes|has attachments|épinglé|pinned|flagged)\s+)+/i;
  function liveGet(email) { let L = liveSt.get(email); if (!L) { L = { unread: 0, mails: [], seen: new Set(), when: new Map(), base: false, via: {}, origin: "", t: 0 }; liveSt.set(email, L); } return L; }
  function liveMail(email, src, snap, m, L) {
    const raw = String(m.id || "").slice(0, 400), id = "live:" + email + ":" + crypto.createHash("sha1").update(raw || String(m.label || "")).digest("hex").slice(0, 16);
    if (!L.when.has(id)) L.when.set(id, Date.now());
    if (L.when.size > 500) L.when = new Map([...L.when].slice(-200));
    const from = clip(m.from || "", 80), label = clip(String(m.label || "").replace(LIVE_STRIP, ""), 300);
    let subject = clip(m.subject || "", 160);
    if (!subject && label) subject = clip(from && label.startsWith(from) ? label.slice(from.length) : label, 160);
    return { id, acc: "live:" + email, from: from || clip(m.addr || "", 80) || "Outlook", addr: clip(m.addr || "", 120), subject: subject || "(No subject)", snippet: "",
      t: L.when.get(id), url: src === "web" ? (L.origin || "https://outlook.live.com") + "/mail/" : "olk:", kind: "outlook" };
  }
  function feed(src, snap) {
    if (!live.on || !snap || typeof snap !== "object" || (src !== "app" && src !== "web")) return;
    const accs = Array.isArray(snap.accounts) ? snap.accounts.slice(0, 10) : [];
    if (!accs.length) return;                                       // the calendar or another view: keep what we know
    const items = Array.isArray(snap.items) ? snap.items.slice(0, 40).filter((m) => m && typeof m === "object") : [];
    const sel = String(snap.sel || "").toLowerCase(), news = [], now = Date.now();
    let touched = false;
    for (const x of accs) {
      const email = String(x && x.email || "").toLowerCase().trim().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) || live.muted.includes(email)) continue;
      const L = liveGet(email), unread = Math.max(0, Math.min(99999, Math.floor(Number(x.unread) || 0)));
      if (!L.t) touched = true;
      L.via[src] = now; L.t = now; if (src === "web" && /^https:\/\/[a-z0-9.-]+$/i.test(snap.origin || "")) L.origin = snap.origin;
      const list = snap.inbox && sel === email ? items.filter((m) => m.unread).map((m) => liveMail(email, src, snap, m, L)) : null;
      if (L.base && unread > L.unread) {
        const n = unread - L.unread, fresh = (list || []).filter((m) => !L.seen.has(m.id)).slice(0, n);
        if (fresh.length) news.push(...fresh.map((m) => Object.assign({ account: email }, m)));
        else news.push({ id: "live:" + email + ":n" + now, acc: "live:" + email, account: email, from: "Outlook", addr: "", subject: n + " new email" + (n > 1 ? "s" : "") + " in " + email, snippet: "", t: now, url: src === "web" ? (L.origin || "https://outlook.live.com") + "/mail/" : "olk:", kind: "outlook" });
      }
      if (list) {
        const before = L.mails.map((m) => m.id).join();
        list.forEach((m) => L.seen.add(m.id)); L.mails = list.slice(0, KEEP_MAIL);
        if (L.seen.size > 2000) L.seen = new Set(list.map((m) => m.id));
        if (before !== L.mails.map((m) => m.id).join()) touched = true;
      } else if (unread < L.unread) L.mails = unread ? L.mails.slice(0, unread) : [];
      if (L.unread !== unread) touched = true;
      L.unread = unread; L.base = true;
    }
    if (news.length && opts.onNew) opts.onNew(news);
    if (touched || news.length) changed();
  }
  // the new Outlook app, read by the watcher in its Outlook mode
  let olk = null, olkBuf = "", olkRestarts = 0, olkTimer = null;
  function startOlk() {
    if (olk || !live.on || !opts.watchExe) return;
    try { olk = require("child_process").spawn(opts.watchExe, ["outlook", String(opts.olkEvery || 15000)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }); }
    catch (e) { log("olk spawn " + e.message); olk = null; return; }
    const me = olk;
    olk.stdout.setEncoding("utf8");
    olk.stdout.on("data", (d) => {
      olkBuf += d; let i;
      while ((i = olkBuf.indexOf("\n")) >= 0) {
        const l = olkBuf.slice(0, i).trim(); olkBuf = olkBuf.slice(i + 1);
        if (!l) continue;
        let m; try { m = JSON.parse(l); } catch (_) { continue; }
        if (m.ready) olkRestarts = 0; else if (m.mail === "app") feed("app", m);
      }
    });
    olk.on("error", (e) => log("olk " + e.message));
    olk.on("exit", () => { if (olk !== me) return; olk = null; olkBuf = ""; if (!live.on || olkRestarts >= 5) return; olkRestarts++; olkTimer = setTimeout(startOlk, 5000 * olkRestarts); });
  }
  function stopOlk() { clearTimeout(olkTimer); if (olk) { const c = olk; olk = null; try { c.stdin.end(); } catch (_) {} setTimeout(() => { try { c.kill(); } catch (_) {} }, 1500); } }
  function connectOutlook() { live.on = true; live.muted = []; save(); startOlk(); changed(); return view(); }
  function liveView() {
    if (!live.on) return [];
    const now = Date.now(), out = [];
    for (const [email, L] of liveSt) {
      if (live.muted.includes(email)) continue;
      const via = [L.via.app && now - L.via.app < 3600000 ? "the Outlook app" : "", L.via.web && now - L.via.web < 3600000 ? "Outlook on the web" : ""].filter(Boolean);
      out.push({ id: "live:" + email, kind: "outlook", brand: "outlook", email, name: email, mail: true, cal: false, unread: L.unread, live: true,
        via: via.length ? "Through " + via.join(" and ") : "Open Outlook on Mail to update", err: "", t: L.t });
    }
    if (!out.length) out.push({ id: "live:", kind: "outlook", brand: "outlook", email: "", name: "Outlook", mail: true, cal: false, unread: 0, live: true, waiting: true,
      via: "Waiting for Outlook: open the Outlook app on Mail, or outlook.com in Chrome or Edge with the Vulqen extension.", err: "", t: 0 });
    return out;
  }

  let changeTimer = null;
  function changed() { clearTimeout(changeTimer); changeTimer = setTimeout(() => opts.onChange && opts.onChange(view()), 150); }
  // reminders: an event starts in `remindMin` minutes (and once more as it starts)
  function remindTick() {
    const mins = opts.remindMin ? opts.remindMin() : 10;
    if (!mins || !opts.onSoon) return;
    const now = Date.now();
    for (const e of allEvents()) {
      if (e.allDay) continue;
      const left = e.start - now;
      const k1 = e.id + "@" + e.start + ":soon", k0 = e.id + "@" + e.start + ":now";
      if (left > 0 && left <= mins * 60000 + 30000 && !reminded.has(k1)) { reminded.add(k1); opts.onSoon(Object.assign({ inMin: Math.max(1, Math.round(left / 60000)) }, e)); }
      else if (left <= 0 && left > -90000 && !reminded.has(k0) && e.join) { reminded.add(k0); opts.onSoon(Object.assign({ inMin: 0 }, e)); }
    }
    if (reminded.size > 500) reminded.clear();
  }
  function allEvents() {
    const seen = new Set(), out = [];
    for (const a of accounts) for (const e of (st(a.id).events || [])) { const k = e.title + "|" + e.start; if (seen.has(k)) continue; seen.add(k); out.push(Object.assign({ account: a.email || a.name }, e)); }
    return out.sort((x, y) => x.start - y.start);
  }
  function view() {
    const acc = accounts.map((a) => { const S = st(a.id); return { id: a.id, kind: a.kind, brand: a.kind === "google" ? "gmail" : a.kind === "microsoft" ? "outlook" : a.kind === "ics" ? icsBrand(opts.dec(a.secret)) : "mail", email: a.email || "", name: a.name || a.email || "", mail: !!a.mail, cal: !!a.cal, unread: S.unread || 0, err: S.err || S.calErr || (a.needsSignIn ? "Sign in again." : ""), t: S.t || S.calT || 0, web: a.web || "" }; });
    acc.push(...liveView());
    const liveMails = live.on ? [].concat(...[...liveSt].filter(([e]) => !live.muted.includes(e)).map(([e, L]) => L.mails.map((m) => Object.assign({ account: e }, m)))) : [];
    const mails = [].concat(liveMails, ...accounts.map((a) => (st(a.id).mails || []).map((m) => Object.assign({ account: a.email || a.name, kind: a.kind }, m)))).sort((x, y) => y.t - x.t).slice(0, 60);
    const now = Date.now(), events = allEvents().filter((e) => e.end > now - 30 * 60000).slice(0, 60);
    return { accounts: acc, mails, events, unread: acc.reduce((n, a) => n + (a.mail ? a.unread : 0), 0), google: !!(O.google && O.google.clientId), microsoft: !!(O.microsoft && O.microsoft.clientId), outlookLive: live.on };
  }

  function start() {
    load();
    stop();
    accounts.forEach((a, i) => setTimeout(() => { pollMail(a, true); pollCal(a); }, 1500 + i * 1200));
    timers.push(setInterval(() => accounts.forEach((a) => pollMail(a)), POLL_MS));
    timers.push(setInterval(() => accounts.forEach((a) => pollCal(a)), CAL_MS));
    timers.push(setInterval(remindTick, 20000));
    startOlk();
  }
  function stop() { timers.forEach(clearInterval); timers = []; stopOlk(); }
  async function refresh() { await Promise.all(accounts.map((a) => Promise.all([pollMail(a), pollCal(a)]))); return view(); }

  /* adding and removing accounts */
  const newId = () => "a" + crypto.randomBytes(5).toString("hex");
  function upsertAccount(a) {
    const same = accounts.find((x) => x.kind === a.kind && (a.email ? x.email === a.email : x.name === a.name && a.kind === "ics"));
    if (same) { Object.assign(same, a, { id: same.id }); a = same; } else { a.id = newId(); accounts.push(a); }
    state[a.id] = null; save();
    pollMail(a, true); pollCal(a);
    return a;
  }
  async function connectGoogle() {
    if (!O.google || !O.google.clientId) fail("Google sign-in isn't set up in this version.");
    const tok = await oauthFlow({ name: "Google", authUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token", clientId: O.google.clientId, clientSecret: O.google.clientSecret,
      scope: GOOGLE_SCOPES, extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }, openUrl: opts.openUrl });
    const scopes = String(tok.scope || "");
    const who = await request("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: "Bearer " + tok.access_token } }).catch(() => null);
    let email = who && who.json && who.json.emailAddress;
    if (!email) { const ui = await request("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + tok.access_token } }).catch(() => null); email = ui && ui.json && ui.json.email; }
    const a = upsertAccount({ kind: "google", email: email || "Google", name: email || "Google", mail: /gmail/.test(scopes), cal: /calendar/.test(scopes), secret: opts.enc(tok.refresh_token) });
    if (!a.mail && !a.cal) fail("Google gave no access to mail or calendar. Try again and tick both boxes.");
    return view();
  }
  async function connectMicrosoft() {
    if (!O.microsoft || !O.microsoft.clientId) fail("Outlook sign-in comes in the next version. Meanwhile, add your Outlook calendar by its link.");
    const tok = await oauthFlow({ name: "Microsoft", authUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
      clientId: O.microsoft.clientId, scope: MS_SCOPES, tokenScope: MS_SCOPES, localhost: true, extra: { prompt: "select_account" }, openUrl: opts.openUrl });
    const me = await request("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", { headers: { Authorization: "Bearer " + tok.access_token } }).catch(() => null);
    const email = me && me.json && (me.json.mail || me.json.userPrincipalName) || "Outlook";
    upsertAccount({ kind: "microsoft", email, name: email, mail: true, cal: true, secret: opts.enc(tok.refresh_token) });
    return view();
  }
  async function connectImap(d) {
    const email = String(d.email || "").trim().toLowerCase(), pass = String(d.password || "").replace(/\s+/g, d.keepSpaces ? " " : "");
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) fail("Type your full email address.");
    if (!pass) fail("Type the app password.");
    const dom = email.split("@")[1];
    if (OAUTH_ONLY.test(dom)) fail("Outlook and Hotmail need Outlook sign-in, not a password.");
    const host = String(d.host || IMAP_HOSTS[dom] || "imap." + dom).trim().toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host) || host === "127.0.0.1") fail(dom === "proton.me" ? "Proton Mail works through Proton Bridge only." : "Check the server name.");
    const a = { kind: "imap", email, name: email, user: String(d.user || email), host, port: Math.min(65535, Math.max(1, Number(d.port) || 993)), mail: true, cal: false, secret: opts.enc(pass), web: WEBMAIL[dom] || "" };
    await imapMail(Object.assign({ id: "test" }, a));          // throws a clear message when it doesn't work
    upsertAccount(a);
    return view();
  }
  async function connectIcs(d) {
    let url = String(d.url || "").trim().replace(/^webcals?:\/\//i, "https://");
    if (!/^https:\/\/[^\s]+$/i.test(url)) fail("Paste the calendar's private link (it starts with https:// or webcal://).");
    const r = await request(url, { headers: { Accept: "text/calendar, */*" }, max: 15e6 }).catch(() => null);
    if (!r || r.status !== 200 || !/BEGIN:VCALENDAR/.test(r.text)) fail("This link isn't a calendar. Copy the iCal (.ics) address.");
    const name = clip(d.name || ((r.text.match(/X-WR-CALNAME:(.+)/) || [])[1] || "").trim() || (/google\.com/.test(url) ? "Google Calendar" : /outlook|office/.test(url) ? "Outlook calendar" : /icloud/.test(url) ? "iCloud calendar" : "Calendar"), 60);
    upsertAccount({ kind: "ics", name, email: "", mail: false, cal: true, secret: opts.enc(url) });
    return view();
  }
  function remove(id) {
    if (String(id).startsWith("live:")) {
      const email = String(id).slice(5);
      if (!email) { live.on = false; live.muted = []; stopOlk(); liveSt.clear(); }
      else { if (!live.muted.includes(email)) live.muted.push(email); liveSt.delete(email); if (!liveSt.size) { live.on = false; live.muted = []; stopOlk(); } }
      save(); changed(); return view();
    }
    accounts = accounts.filter((a) => a.id !== id); delete state[id]; save(); changed(); return view(); }
  function toggle(id, what, on) { const a = accounts.find((x) => x.id === id); if (a && (what === "mail" || what === "cal") && a.kind !== "ics" && a.kind !== "imap") { a[what] = !!on; save(); if (on) (what === "mail" ? pollMail(a, true) : pollCal(a)); else { st(id)[what === "mail" ? "mails" : "events"] = []; changed(); } } return view(); }

  // tests only: an account with fixed mail and events, never saved
  function _inject(a, mails, events) { accounts.push(a); const S = st(a.id); S.mails = mails; S.unread = mails.length; S.events = events; S.first = false; changed(); }
  return { _inject, start, stop, view, refresh, connectGoogle, connectMicrosoft, connectImap, connectIcs, connectOutlook, feed, remove, toggle, UserError, _test: { parseIcs, joinLink, wallToUtc } };
}

module.exports = { createMail, parseIcs, UserError };
