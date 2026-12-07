// Vulqen extension service worker.
// Talks only to the local Vulqen app (http://127.0.0.1:<port>/ext/*) and mirrors its focus:
// redirect rules for distracting sites, quiet notifications, safety off when the app is gone.
import { PORTS } from './config.js';
import { normalizeState, view, matchSite, cleanDomains } from './shared.js';

const POLL_MS = 5000;
const FETCH_TIMEOUT_MS = 2500;
const VERSION = chrome.runtime.getManifest().version;
const BLOCKED_PAGE = chrome.runtime.getURL('blocked.html');
const ns = chrome.contentSettings.notifications;

/* ---------- session memory (survives service worker restarts, not browser restarts) ---------- */

let mem = null;
async function load() {
  if (!mem) mem = await chrome.storage.session.get(null);
  return mem;
}
async function save(patch) {
  await load();
  Object.assign(mem, patch);
  await chrome.storage.session.set(patch);
}

// One state change at a time.
let chain = Promise.resolve();
function serial(fn) {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

/* ---------- talking to the app ---------- */

async function call(port, path, body) {
  await originReady;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(`http://127.0.0.1:${port}${path}`, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      credentials: 'omit',
      signal: ctrl.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } finally {
    clearTimeout(timer);
  }
}

// Chrome sends no Origin header on GET requests from an extension that has host access
// (only POST carries it). The app accepts only Origin chrome-extension://..., so this session
// rule sets it on this extension's own calls to the app ports. Other pages and extensions are
// not touched (initiatorDomains = this extension only).
const ORIGIN_RULE_ID = 9000;
async function ensureOriginRule() {
  const ports = PORTS.map((p) => String(Number(p))).join('|');
  const rule = {
    id: ORIGIN_RULE_ID,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [{ header: 'Origin', operation: 'set', value: `chrome-extension://${chrome.runtime.id}` }],
    },
    condition: {
      regexFilter: `^http://127\\.0\\.0\\.1:(${ports})/ext/`,
      initiatorDomains: [chrome.runtime.id],
      resourceTypes: ['xmlhttprequest', 'other'],
    },
  };
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ORIGIN_RULE_ID], addRules: [rule] });
  } catch (e) {
    console.warn('Vulqen: origin rule failed', e);
  }
}
const originReady = ensureOriginRule();

async function readState(port) {
  try {
    const res = await call(port, '/ext/state');
    if (!res.ok) return null;
    return normalizeState(await res.json());
  } catch {
    return null;
  }
}

// The last good port first, then every port of the list; the first one in list order wins.
async function findApp(preferred) {
  if (preferred && PORTS.includes(preferred)) {
    const st = await readState(preferred);
    if (st) return { port: preferred, state: st };
  }
  const all = await Promise.all(PORTS.map((p) => (p === preferred ? null : readState(p))));
  const i = all.findIndex(Boolean);
  return i < 0 ? null : { port: PORTS[i], state: all[i] };
}

async function post(path, body) {
  const m = await load();
  if (!m.port) return null;
  try {
    return await call(m.port, path, body);
  } catch {
    return null;
  }
}

function browserName() {
  const brands = ((navigator.userAgentData && navigator.userAgentData.brands) || []).map((b) => b.brand);
  const ua = navigator.userAgent || '';
  if (brands.some((b) => /edge/i.test(b)) || /\bEdg\//.test(ua)) return 'edge';
  if (brands.some((b) => /opera/i.test(b)) || /\bOPR\//.test(ua)) return 'opera';
  if (brands.some((b) => /brave/i.test(b)) || navigator.brave) return 'brave';
  return 'chrome';
}

/* ---------- one sync: read the app, then apply ---------- */

let helloPort = 0;
async function sync() {
  const m = await load();
  const found = await findApp(m.port);
  const now = Date.now();
  if (found) {
    const reconnect = !m.connected || helloPort !== found.port;
    await save({ state: found.state, port: found.port, connected: true, lastOkAt: now });
    if (reconnect) {
      helloPort = found.port;
      post('/ext/hello', { version: VERSION, browser: browserName() });
    }
    flushChats();
  } else if (m.connected !== false) {
    await save({ connected: false });
  }
  await apply();
}

async function apply() {
  const m = await load();
  const now = Date.now();
  const v = view(m, now);

  // Local allowances (used only if the app could not record one) expire on their own.
  const localAllow = {};
  for (const [k, t] of Object.entries(m.localAllow || {})) if (t > now) localAllow[k] = t;

  await setRules(buildRules(v.sites, v.allow, v.allowLists));

  // Tabs already open on a site that just became blocked go to the friction page too.
  const keys = v.sites.map((s) => s.key);
  const before = m.activeKeys || [];
  const fresh = v.sites.filter((s) => !before.includes(s.key));
  await save({ activeKeys: keys, localAllow });
  if (fresh.length) await sweepTabs(fresh, v.allow, v.allowLists);

  await setQuiet(v.quietOn ? v.st.quiet.domains : []);
  scheduleExpiry(v, localAllow, now);
}

/* ---------- blocking (declarativeNetRequest dynamic rules) ---------- */

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Chrome allows 1000 regex rules per extension; ids 1..1000 never meet the session rule id (9000).
function buildRules(sites, allow, lists) {
  // the user's music playlist on YouTube: an allow rule above the redirects (ids 2001+)
  const keep = sites.length ? (lists || []).slice(0, 10).map((id, i) => ({
    id: 2001 + i,
    priority: 2,
    action: { type: 'allow' },
    condition: { urlFilter: 'list=' + id, resourceTypes: ['main_frame'] },
  })) : [];
  return sites.slice(0, 1000).map((s, i) => {
    const condition = { resourceTypes: ['main_frame'] };
    if (s.domains.length) {
      condition.requestDomains = s.domains;
      condition.regexFilter = '^https?://.*$';
    } else {
      condition.regexFilter = `^https?://[^/?#]*${escapeRe(s.host)}.*$`;
    }
    if (allow.length) condition.excludedRequestDomains = allow;
    return {
      id: i + 1,
      priority: 1,
      action: {
        type: 'redirect',
        // \0 is the whole original URL; it is kept last so the blocked page can read it as is.
        redirect: { regexSubstitution: `${BLOCKED_PAGE}?key=${encodeURIComponent(s.key)}&u=\\0` },
      },
      condition,
    };
  }).concat(keep);
}

function canon(r) {
  const c = r.condition || {};
  return JSON.stringify([
    r.id,
    r.priority,
    r.action && r.action.type,
    r.action && r.action.redirect && r.action.redirect.regexSubstitution,
    c.regexFilter || '',
    c.urlFilter || '',
    c.requestDomains || [],
    c.excludedRequestDomains || [],
    c.resourceTypes || [],
  ]);
}

async function setRules(rules) {
  const current = await chrome.declarativeNetRequest.getDynamicRules();
  if (current.length === rules.length && current.every((r, i) => canon(r) === canon(rules[i]))) return;
  const removeRuleIds = current.map((r) => r.id);
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: rules });
  } catch (e) {
    // One bad entry from the app must not stop the others: add them one by one.
    console.warn('Vulqen: rules update failed, retrying one by one', e);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id) });
    for (const r of rules) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [r] });
      } catch (err) {
        console.warn('Vulqen: rule skipped', r.condition, err);
      }
    }
  }
}

function blockedUrl(key, url) {
  return `${BLOCKED_PAGE}?key=${encodeURIComponent(key)}&s=1&u=${encodeURIComponent(url)}`;
}

const lastRedirect = new Map();
async function redirectTab(tabId, key, url) {
  const t = lastRedirect.get(tabId) || 0;
  if (Date.now() - t < 1500) return;
  lastRedirect.set(tabId, Date.now());
  try {
    await chrome.tabs.update(tabId, { url: blockedUrl(key, url) });
  } catch {}
}

async function sweepTabs(sites, allow, lists) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  for (const t of tabs) {
    const url = t.url || t.pendingUrl || '';
    const site = matchSite(url, sites, allow, lists);
    if (site) await redirectTab(t.id, site.key, url);
  }
}

// Safety net for pages that come back without a network request (back/forward cache).
async function guardTab(tabId, url) {
  const v = view(await load());
  if (!v.blocking) return;
  const site = matchSite(url, v.sites, v.allow, v.allowLists);
  if (site) await redirectTab(tabId, site.key, url);
}

let expiryTimer = 0;
function scheduleExpiry(v, localAllow, now) {
  clearTimeout(expiryTimer);
  if (!v.inFocus || !v.st.block) return;
  const times = [...Object.values(v.st.allowUntil), ...Object.values(localAllow)].filter((t) => t > now);
  if (!times.length) return;
  const next = Math.min(...times);
  expiryTimer = setTimeout(() => runSync(), next - now + 100);
  chrome.alarms.create('vulqen-expiry', { when: next + 100 });
}

/* ---------- quiet (notification permission per site) ---------- */

const cs = (fn, arg) =>
  new Promise((resolve, reject) =>
    fn.call(ns, arg, () => {
      const e = chrome.runtime.lastError;
      if (e) reject(new Error(e.message));
      else resolve();
    })
  );

async function setQuiet(domains) {
  const m = await load();
  const want = cleanDomains(domains).sort();
  const key = JSON.stringify(want);
  if (m.quietApplied === key) return;
  try {
    // Only removes what this extension set; the user's own choices stay.
    await cs(ns.clear, {});
  } catch (e) {
    console.warn('Vulqen: quiet clear failed', e);
  }
  for (const d of want) {
    for (const primaryPattern of [`https://${d}/*`, `https://*.${d}/*`]) {
      try {
        await cs(ns.set, { primaryPattern, setting: 'block' });
      } catch (e) {
        console.warn('Vulqen: quiet skipped', primaryPattern, e);
      }
    }
  }
  await save({ quietApplied: key });
}

/* ---------- loop, alarms, events ---------- */

let syncing = null;
let lastSyncAt = 0;
function runSync() {
  if (syncing) return syncing;
  lastSyncAt = Date.now();
  syncing = serial(sync).catch((e) => console.warn('Vulqen: sync failed', e)).finally(() => {
    syncing = null;
  });
  return syncing;
}
function kick() {
  if (syncing || Date.now() - lastSyncAt < 1000) return;
  runSync();
}

let pollTimer = 0;
function loop() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    await runSync();
    loop();
  }, POLL_MS);
}

async function ensureAlarm() {
  const a = await chrome.alarms.get('vulqen-poll');
  if (!a) await chrome.alarms.create('vulqen-poll', { periodInMinutes: 0.5 });
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name.startsWith('vulqen')) runSync();
});
chrome.runtime.onStartup.addListener(() => runSync());
chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  runSync();
});
chrome.tabs.onActivated.addListener(() => kick());
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) guardTab(tabId, info.url);
  if (info.url || info.status === 'loading') kick();
});
chrome.tabs.onRemoved.addListener((tabId) => lastRedirect.delete(tabId));

/* ---------- chat answers (chatgpt.js, chatsites.js): to the app, or kept until it is back ---------- */

const CHAT_KEEP = 40;
async function sendChat(item) {
  const m = await load();
  if (m.connected && m.port) {
    const res = await post('/ext/chat', { items: [item] });
    if (res && res.ok) return true;
  }
  if (item.state !== 'done') return false;                      // "ChatGPT is answering" is only news right now
  const { chatQueue = [] } = await chrome.storage.local.get('chatQueue');
  const q = chatQueue.filter((x) => !(x.conv === item.conv && x.q === item.q));
  q.push(item);
  await chrome.storage.local.set({ chatQueue: q.slice(-CHAT_KEEP) });
  return false;
}
let flushing = false;
async function flushChats() {
  if (flushing) return;
  flushing = true;
  try {
    const { chatQueue = [] } = await chrome.storage.local.get('chatQueue');
    if (!chatQueue.length) return;
    const res = await post('/ext/chat', { items: chatQueue });
    if (res && res.ok) await chrome.storage.local.remove('chatQueue');
  } catch {} finally { flushing = false; }
}
// the chat sites the extension listens to, and the page addresses it may report
const CHAT_HOSTS = {
  chatgpt: /^https:\/\/(chatgpt\.com|chat\.openai\.com)\//,
  claudeai: /^https:\/\/claude\.ai\//,
  deepseek: /^https:\/\/chat\.deepseek\.com\//,
  grok: /^https:\/\/(grok\.com|x\.com)\//,
};
function chatSiteOf(url) { for (const [k, re] of Object.entries(CHAT_HOSTS)) if (re.test(url || '')) return k; return null; }
function cleanChat(x, site) {
  if (!x || typeof x !== 'object' || !site) return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  const conv = s(x.conv, 80).replace(/[^\w-]/g, '');
  if (!conv) return null;
  const u = String(x.url || '');
  const url = CHAT_HOSTS[site].test(u) && /^https:\/\/[\w.-]+\/[\w/?=&.-]*$/.test(u) ? u.slice(0, 300) : '';
  return { site, conv, prev: x.prev ? s(x.prev, 80).replace(/[^\w-]/g, '') : undefined, state: x.state === 'done' ? 'done' : 'run', q: s(x.q, 200), title: s(x.title, 200), url, seen: !!x.seen, t: Date.now() };
}

/* ---------- Outlook on the web (outlook.js): unread counts and the mails listed, to the app (never kept) ---------- */
const OUTLOOK_HOST = /^https:\/\/(outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|outlook\.cloud\.microsoft)\//;
function cleanMail(x, url) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.accounts)) return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  const EMAIL = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
  const accounts = x.accounts.slice(0, 10).filter((a) => a && EMAIL.test(s(a.email, 120))).map((a) => ({ email: s(a.email, 120).toLowerCase(), unread: Math.max(0, Math.min(99999, Math.floor(Number(a.unread) || 0))) }));
  if (!accounts.length) return null;
  const items = (Array.isArray(x.items) ? x.items : []).slice(0, 40).filter((m) => m && typeof m === 'object').map((m) => ({ id: s(m.id, 300), label: s(m.label, 300), from: s(m.from, 120), addr: EMAIL.test(s(m.addr, 120)) ? s(m.addr, 120) : '', subject: s(m.subject, 200), unread: !!m.unread }));
  return { accounts, sel: s(x.sel, 120).toLowerCase(), inbox: !!x.inbox, items, origin: new URL(url).origin };
}

/* ---------- messages from the popup and the blocked page ---------- */

async function allow(key, minutes) {
  const m = await load();
  const now = Date.now();
  let port = m.port;
  if (!port || !m.connected) port = (await findApp(m.port))?.port;
  let granted = false;
  if (port) {
    try {
      const res = await call(port, '/ext/allow', { key, minutes });
      const st = res.ok ? normalizeState(await res.json()) : null;
      if (st) {
        await save({ state: st, port, connected: true, lastOkAt: Date.now() });
        granted = st.allowUntil[key] > now;
      }
    } catch {}
  }
  if (!granted) {
    // The app did not record it: open the site anyway, the user asked twice.
    await save({ localAllow: { ...(m.localAllow || {}), [key]: now + minutes * 60000 } });
  }
  await apply();
  return { ok: true, granted };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || sender.id !== chrome.runtime.id) return { ok: false };
    if (msg.type === 'get') {
      const m = await load();
      if (msg.refresh || !m.lastOkAt || Date.now() - m.lastOkAt > POLL_MS + 1000) await runSync();
      return { ok: true, m: await load(), now: Date.now() };
    }
    if (msg.type === 'blocked' && typeof msg.key === 'string') {
      const res = await post('/ext/blocked', { key: msg.key, url: String(msg.url || '') });
      return { ok: !!(res && res.ok) };
    }
    if (msg.type === 'chat' && sender.tab && chatSiteOf(sender.url || sender.tab.url)) {
      const item = cleanChat(msg.item, chatSiteOf(sender.url || sender.tab.url));
      return { ok: item ? await sendChat(item) : false };
    }
    if (msg.type === 'mail' && sender.tab && OUTLOOK_HOST.test(sender.url || sender.tab.url || '')) {
      const m = await load();
      const snap = cleanMail(msg.snap, sender.url || sender.tab.url);
      if (!snap || !m.connected || !m.port) return { ok: false };
      const res = await post('/ext/mail', snap);
      return { ok: !!(res && res.ok) };
    }
    if (msg.type === 'allow' && typeof msg.key === 'string') {
      const minutes = Math.min(60, Math.max(1, Number(msg.minutes) || 5));
      return serial(() => allow(msg.key, minutes));
    }
    return { ok: false };
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});

/* ---------- start ---------- */

ensureAlarm();
runSync();
loop();
