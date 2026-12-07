import { view, leftText, siteLabel } from './shared.js';

const $ = (id) => document.getElementById(id);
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

function set(id, text, muted) {
  const e = $(id);
  e.textContent = text;
  e.classList.toggle('muted', !!muted);
}

function render() {
  if (!m) return;
  const now = Date.now();
  const v = view(m, now);

  const status = $('status');
  status.classList.toggle('on', v.connected);
  status.classList.toggle('off', !v.connected);
  $('statusText').textContent = v.connected ? 'Connected to Vulqen' : "Vulqen isn't running on this PC";
  $('hint').hidden = v.connected;

  const st = v.st;
  const mode = st ? st.focus.mode : '';
  if (!st) set('focus', 'Not available', true);
  else if (mode === 'focus') set('focus', leftText(st.focus.end, now));
  else if (mode === 'pause') set('focus', 'On a break', true);
  else if (mode === 'repos') set('focus', 'Resting', true);
  else set('focus', 'No focus right now', true);

  const chips = $('chips');
  chips.replaceChildren();
  if (!st) {
    set('blocked', 'None', true);
  } else if (!st.sites.length) {
    set('blocked', 'No sites set', true);
  } else {
    const active = new Set(v.sites.map((s) => s.key));
    if (v.blocking) set('blocked', active.size === 1 ? '1 site' : `${active.size} sites`);
    else if (!st.block) set('blocked', 'Blocking off', true);
    else set('blocked', 'During a focus', true);
    for (const s of st.sites) {
      const c = document.createElement('span');
      c.className = 'chip';
      c.textContent = siteLabel(s);
      if (v.blocking && !active.has(s.key)) {
        c.classList.add('paused');
        c.title = 'Open for a few minutes';
      }
      chips.append(c);
    }
  }

  if (!st || !st.quiet.on) set('quiet', 'Off', true);
  else if (v.quietOn) set('quiet', st.quiet.domains.length === 1 ? 'On: 1 site muted' : `On: ${st.quiet.domains.length} sites muted`);
  else set('quiet', 'On during a focus', true);

  $('foot').textContent = `Extension ${chrome.runtime.getManifest().version}` + (st && st.version ? ` · App ${st.version}` : '');
}

refresh(true);
setInterval(() => {
  if (Date.now() - lastGet > 3000) refresh(false);
  else render();
}, 1000);
