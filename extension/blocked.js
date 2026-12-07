import { view, leftText, minutesLeft } from './shared.js';

const WAIT_MS = 10000;
const ALLOW_MIN = 5;
const CIRC = 326.73;

/* ---------- read the page address ---------- */
// blocked.html?key=<key>[&s=1]&u=<original url>
// The original URL is always last. From a redirect rule it arrives raw, from the extension it is encoded.
const search = location.search;
const cut = search.search(/[?&]u=/);
const params = new URLSearchParams(cut < 0 ? search : search.slice(0, cut));
const key = params.get('key') || '';
const swept = params.get('s') === '1';
let original = cut < 0 ? '' : search.slice(cut + 3);
if (/^https?%3A/i.test(original)) {
  try { original = decodeURIComponent(original); } catch {}
}
try {
  const u = new URL(original);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') original = '';
} catch {
  original = '';
}
const host = original ? new URL(original).hostname.replace(/^www\./, '') : '';
const siteName = host || key || 'This site';

// Show the clean, encoded form in the address bar.
if (key || original) {
  const clean = `blocked.html?key=${encodeURIComponent(key)}${swept ? '&s=1' : ''}${original ? '&u=' + encodeURIComponent(original) : ''}`;
  history.replaceState(null, '', clean);
}

/* ---------- elements ---------- */
const $ = (id) => document.getElementById(id);
const el = {
  title: $('title'), lead: $('lead'), site: $('site'), left: $('left'), mins: $('mins'), minsLabel: $('minsLabel'),
  arc: $('arc'), back: $('back'), open: $('open'), openLabel: $('openLabel'), fill: $('fill'), note: $('note'),
};
el.site.textContent = siteName;
if (!original) {
  el.open.hidden = true;
  el.note.hidden = true;
}

/* ---------- state from the service worker ---------- */
let m = null;
let lastGet = 0;
async function refresh(force) {
  try {
    const r = await chrome.runtime.sendMessage({ type: 'get', refresh: !!force });
    if (r && r.m) m = r.m;
  } catch {
    try { m = await chrome.storage.session.get(null); } catch {}
  }
  lastGet = Date.now();
  render();
}

const started = Date.now();
let opening = false;
let mode = '';

function render() {
  const now = Date.now();
  const v = view(m, now);
  const active = v.blocking && v.sites.some((s) => s.key === key);

  let next;
  if (active) next = 'focus';
  else if (!m) next = 'wait';
  else if (!v.live) next = 'off';
  else if (!v.inFocus) next = 'done';
  else next = 'open';

  if (next !== mode) {
    mode = next;
    document.body.classList.toggle('free', mode !== 'focus' && mode !== 'wait');
    if (mode === 'focus' || mode === 'wait') {
      el.title.textContent = "You're in a focus";
      el.lead.replaceChildren(el.site, document.createTextNode(' is paused until your focus ends.'));
      el.note.textContent = `Open anyway gives you ${ALLOW_MIN} minutes on this site.`;
    } else if (mode === 'off') {
      el.title.textContent = "Vulqen isn't running";
      el.lead.textContent = 'Nothing is blocked right now.';
      el.note.textContent = '';
    } else if (mode === 'done') {
      el.title.textContent = 'Your focus is over';
      el.lead.textContent = 'Nice work. You can open the site now.';
      el.note.textContent = '';
    } else {
      el.title.textContent = 'This site is open';
      el.lead.replaceChildren(el.site, document.createTextNode(' is not blocked right now.'));
      el.note.textContent = '';
    }
  }

  // Ring and minutes
  if (mode === 'focus' && v.st) {
    const { end, dur } = v.st.focus;
    const ms = Math.max(0, end - now);
    const frac = dur > 0 ? Math.min(1, ms / dur) : 1;
    el.arc.style.strokeDashoffset = String(CIRC * (1 - frac));
    if (ms > 0 && ms < 60000) {
      el.mins.textContent = '<1';
    } else {
      el.mins.textContent = String(minutesLeft(end, now));
    }
    el.minsLabel.textContent = 'min left';
    el.left.textContent = leftText(end, now) + ' in this focus.';
  } else if (mode === 'wait') {
    el.mins.textContent = '–';
    el.left.textContent = '';
  } else {
    el.arc.style.strokeDashoffset = '0';
    el.mins.textContent = '0';
    el.minsLabel.textContent = 'min left';
    el.left.textContent = '';
  }

  // "Open anyway": waits 10 s during a focus, free right away otherwise.
  if (opening) return;
  if (mode === 'focus' || mode === 'wait') {
    const wait = Math.max(0, WAIT_MS - (now - started));
    const s = Math.ceil(wait / 1000);
    el.fill.style.width = `${Math.min(100, ((WAIT_MS - wait) / WAIT_MS) * 100)}%`;
    if (wait > 0) {
      el.open.disabled = true;
      el.openLabel.textContent = `Open anyway in ${s} s`;
    } else {
      el.open.disabled = false;
      el.openLabel.textContent = 'Open anyway';
      el.fill.style.width = '0';
    }
  } else {
    el.open.disabled = false;
    el.fill.style.width = '0';
    el.openLabel.textContent = `Open ${siteName}`;
  }
}

/* ---------- actions ---------- */
el.open.addEventListener('click', async () => {
  if (!original || el.open.disabled || opening) return;
  opening = true;
  el.open.disabled = true;
  el.openLabel.textContent = 'Opening…';
  if (mode === 'focus' || mode === 'wait') {
    try { await chrome.runtime.sendMessage({ type: 'allow', key, minutes: ALLOW_MIN }); } catch {}
  }
  location.replace(original);
});

let leaving = false;
addEventListener('beforeunload', () => { leaving = true; });
addEventListener('pagehide', () => { leaving = true; });

async function closeOrNewTab() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (!tab) return;
    const tabs = await chrome.tabs.query({ windowId: tab.windowId });
    if (tabs.length > 1) {
      await chrome.tabs.remove(tab.id);
    } else {
      await chrome.tabs.create({ windowId: tab.windowId, index: tab.index + 1 });
      await chrome.tabs.remove(tab.id);
    }
  } catch {}
}

el.back.addEventListener('click', () => {
  // A tab sent here by the extension still has the blocked page right behind it: skip it too.
  const steps = swept ? 2 : 1;
  if (history.length > steps) {
    history.go(-steps);
    setTimeout(() => { if (!leaving) closeOrNewTab(); }, 1200);
  } else {
    closeOrNewTab();
  }
});

/* ---------- start ---------- */
// Tell Vulqen once per page load (a reload does not count again).
const nav = performance.getEntriesByType('navigation')[0];
if (key && !(nav && nav.type === 'reload')) {
  chrome.runtime.sendMessage({ type: 'blocked', key, url: original }).catch(() => {});
}

render();
refresh(true);
setInterval(() => {
  if (Date.now() - lastGet > 3000) refresh(false);
  else render();
}, 1000);
