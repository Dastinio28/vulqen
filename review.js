"use strict";
/* The weekly review: computed on this PC from Vulqen's own logs (focus sessions with their start time, and the
   distractions she caught). Nothing here leaves the PC. */
const DAY = 864e5, H0 = 7, H1 = 22;                    // heatmap hours 7:00 to 21:59
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pretty = (k) => { k = String(k || ""); return k ? k.charAt(0).toUpperCase() + k.slice(1) : "A site"; };

function weekStart(d) { const t = new Date(d); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return t.getTime(); }
/* minutes of focus per [weekday][hour] between from and to (sessions split across hour boundaries) */
function grid(log, from, to) {
  const g = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let total = 0, sessions = 0, long = 0;
  for (const [start, min] of log || []) {
    if (!(start >= from && start < to) || !(min > 0)) continue;
    sessions++; total += min; long = Math.max(long, min);
    let t = start, left = min * 60000;
    while (left > 0) {
      const d = new Date(t), next = new Date(t); next.setMinutes(60, 0, 0);
      const part = Math.min(left, next - t);
      g[(d.getDay() + 6) % 7][d.getHours()] += part / 60000;
      left -= part; t += part;
    }
  }
  return { g, total, sessions, long };
}
const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
// minutes and sessions per day: the focus log, or the daily stats when they say more (days logged before 0.7 kept no hours)
function daily(store, from) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const a = new Date(from); a.setDate(a.getDate() + i); const t0 = a.getTime(), b = new Date(t0); b.setDate(b.getDate() + 1);
    let min = 0, sessions = 0;
    for (const [start, m] of store.focusLog || []) if (start >= t0 && start < b.getTime() && m > 0) { min += m; sessions++; }
    const st = ((store.stats || {}).days || {})[dayKey(t0)] || {};
    out.push({ min: Math.round(Math.max(min, st.focusMin || 0)), sessions: Math.max(sessions, st.sessions || 0) });
  }
  return out;
}
function compute(store, now = Date.now(), back = 0) {
  // the week shown: this week, or `back` weeks before it
  const thisWeek = weekStart(now);
  const from = thisWeek - Math.max(0, back | 0) * 7 * DAY, to = from + 7 * DAY;
  const cur = grid(store.focusLog, from, to), prev = grid(store.focusLog, from - 7 * DAY, from);
  const days = daily(store, from), daysPrev = daily(store, from - 7 * DAY);
  cur.total = Math.max(cur.total, days.reduce((a, x) => a + x.min, 0)); cur.sessions = Math.max(cur.sessions, days.reduce((a, x) => a + x.sessions, 0));
  prev.total = Math.max(prev.total, daysPrev.reduce((a, x) => a + x.min, 0));
  const firstLog = Math.min(...(store.focusLog || []).map((x) => x[0]), ...Object.keys((store.stats || {}).days || {}).map((k) => new Date(k + "T00:00:00").getTime()));
  const heat = cur.g.map((row) => row.slice(H0, H1).map((m) => Math.round(m)));
  const max = Math.max(1, ...heat.flat());
  // best two-hour window across the week, and the two strongest days in it
  let best = null;
  for (let h = H0; h < H1 - 1; h++) {
    const sum = cur.g.reduce((a, row) => a + row[h] + row[h + 1], 0), first = cur.g.reduce((a, row) => a + row[h], 0);
    const score = sum + first * 0.01;                   // on a tie, the window that starts with focus wins
    if (sum > 0 && (!best || score > best.score)) best = { from: h, to: h + 2, min: Math.round(sum), score };
  }
  if (best) {
    const days = cur.g.map((row, i) => [i, row[best.from] + row[best.from + 1]]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).sort((a, b) => a[0] - b[0]);
    best.days = days.map((x) => DOW[x[0]]);
  }
  const counts = {};
  for (const [t, k] of store.distractLog || []) if (t >= from && t < to && k) counts[k] = (counts[k] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const interrupter = top ? { key: top[0], name: pretty(top[0]), count: top[1] } : null;
  const total = Math.round(cur.total), prevTotal = Math.round(prev.total);
  const avg = cur.sessions ? Math.round(cur.total / cur.sessions) : 0;
  const trend = prevTotal ? Math.round((total - prevTotal) / prevTotal * 100) : null;

  const tips = [];
  if (!cur.sessions) tips.push({ k: "none", t: back ? "No focus logged that week." : "No focus logged this week yet. Start one and this review fills in." });
  if (best) tips.push({ k: "best", t: "You focus best between " + best.from + ":00 and " + best.to + ":00" + (best.days.length ? ", mostly on " + best.days.join(" and ") : "") + ". Keep that slot for your hardest task." });
  if (interrupter && interrupter.count >= 2) {
    const blocked = (store.sitesNow || []).includes(interrupter.key);
    tips.push({ k: "interrupter", t: interrupter.name + " pulled you away " + interrupter.count + " times. " + (blocked ? "Keep it blocked during a focus." : "Add it to your blocked sites.") });
  }
  if (cur.sessions >= 3 && avg < 20) tips.push({ k: "short", t: "Your sessions average " + avg + " min. Try one 25-min focus first thing tomorrow." });
  else if (cur.sessions >= 3 && avg >= 50) tips.push({ k: "long", t: "Long sessions, " + avg + " min on average. Take the breaks: they keep the next one going." });
  if (trend != null && trend <= -20) tips.push({ k: "down", t: Math.abs(trend) + "% less focus than the week before. Book two sessions in your calendar for tomorrow." });
  else if (trend != null && trend >= 10) tips.push({ k: "up", t: "Up " + trend + "% on the week before. Same rhythm next week." });

  return { from, to, back: Math.max(0, back | 0), current: from === thisWeek, older: isFinite(firstLog) && firstLog < from, daily: days, todayIdx: (new Date(now).getDay() + 6) % 7, total, prevTotal, trend, sessions: cur.sessions, avg, longest: Math.round(cur.long), heat, max, hours: [H0, H1], days: DOW, best, interrupter, distractions: Object.values(counts).reduce((a, b) => a + b, 0), tips: tips.slice(0, 3) };
}
/* F4 (0.8): the two-hour slot where focus went best over the last 14 days; null without enough history */
function bestSlot(store, now = Date.now()) {
  const { g, sessions } = grid(store.focusLog, now - 14 * DAY, now);
  if (sessions < 3) return null;
  let best = null;
  for (let h = H0; h < H1 - 1; h++) {
    const sum = g.reduce((a, row) => a + row[h] + row[h + 1], 0), first = g.reduce((a, row) => a + row[h], 0);
    if (sum >= 45 && (!best || sum + first * 0.01 > best.score)) best = { from: h, to: h + 2, min: Math.round(sum), score: sum + first * 0.01 };
  }
  return best ? { from: best.from, to: best.to, min: best.min } : null;
}
/* keep the logs short */
function trim(store, now = Date.now()) {
  if (Array.isArray(store.focusLog)) store.focusLog = store.focusLog.filter((x) => x[0] > now - 120 * DAY).slice(-3000);
  if (Array.isArray(store.distractLog)) store.distractLog = store.distractLog.filter((x) => x[0] > now - 60 * DAY).slice(-3000);
  if (Array.isArray(store.breakLog)) store.breakLog = store.breakLog.filter((x) => x[0] > now - 14 * DAY).slice(-1000);
}
module.exports = { compute, trim, weekStart, bestSlot };
