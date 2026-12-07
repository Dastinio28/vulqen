// Logic shared by the service worker, the popup and the blocked page.

// Never block while Vulqen is unreachable for longer than this.
export const GRACE_MS = 15000;

// "YouTube.com", "*.youtube.com", "https://www.x.com/path" -> "youtube.com", "www.x.com"
export function cleanDomain(d) {
  if (typeof d !== 'string') return '';
  let s = d.trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#:].*$/, '').replace(/^\*?\.+/, '').replace(/\.+$/, '');
  if (!s) return '';
  if (!/^[a-z0-9.-]+$/.test(s)) {
    try { s = new URL('http://' + s).hostname; } catch { return ''; }
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(s) ? s : '';
}

export function cleanDomains(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(cleanDomain).filter(Boolean))];
}

export function cleanKeyword(h) {
  if (typeof h !== 'string') return '';
  return h.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '');
}

const num = (x) => (typeof x === 'number' && isFinite(x) ? x : 0);

// Accept the app answer only if it is the Vulqen contract, then make every field safe to read.
export function normalizeState(j) {
  if (!j || typeof j !== 'object' || j.v !== 1 || j.app !== 'Vulqen') return null;
  const f = j.focus && typeof j.focus === 'object' ? j.focus : {};
  const q = j.quiet && typeof j.quiet === 'object' ? j.quiet : {};
  const allowUntil = {};
  if (j.allowUntil && typeof j.allowUntil === 'object') {
    for (const [k, t] of Object.entries(j.allowUntil)) if (num(t)) allowUntil[k] = num(t);
  }
  return {
    v: 1,
    app: 'Vulqen',
    version: typeof j.version === 'string' ? j.version : '',
    focus: { mode: typeof f.mode === 'string' ? f.mode : '', end: num(f.end), dur: num(f.dur) },
    block: j.block === true,
    sites: Array.isArray(j.sites)
      ? j.sites
          .filter((s) => s && typeof s.key === 'string' && s.key)
          .map((s) => ({ key: s.key, domains: cleanDomains(s.domains), host: cleanKeyword(s.host) }))
          .filter((s) => s.domains.length || s.host)
      : [],
    allow: cleanDomains(j.allow),
    // YouTube playlists the user plays as music: their pages stay open even on a blocked youtube.com
    allowLists: Array.isArray(j.allowLists) ? j.allowLists.filter((x) => typeof x === 'string' && /^[\w-]{2,80}$/.test(x)).slice(0, 10) : [],
    allowUntil,
    quiet: { on: q.on === true, domains: cleanDomains(q.domains) },
  };
}

export const hostIn = (host, domain) => host === domain || host.endsWith('.' + domain);

// Sites to block right now: every site of the app list, minus the ones opened for a while.
export function activeSites(st, localAllow, now) {
  return st.sites.filter((s) => !(num(st.allowUntil[s.key]) > now) && !(num(localAllow && localAllow[s.key]) > now));
}

// What the extension should do, from what is stored in chrome.storage.session.
export function view(m, now = Date.now()) {
  m = m || {};
  const fresh = !!m.lastOkAt && now - m.lastOkAt <= GRACE_MS;
  const live = fresh && !!m.state;
  const connected = live && m.connected === true;
  const st = live ? m.state : null;
  const inFocus = !!st && st.focus.mode === 'focus';
  const blocking = inFocus && st.block === true;
  const quietOn = inFocus && st.quiet.on === true;
  const sites = blocking ? activeSites(st, m.localAllow || {}, now) : [];
  return { live, connected, st, inFocus, blocking, quietOn, sites, allow: blocking ? st.allow : [], allowLists: blocking ? st.allowLists || [] : [] };
}

// Which blocked site (if any) a page URL belongs to.
export function matchSite(url, sites, allow, lists) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const h = u.hostname.toLowerCase();
  if ((allow || []).some((d) => hostIn(h, d))) return null;
  if ((lists || []).length && lists.includes(u.searchParams.get('list') || '')) return null;
  return sites.find((s) => s.domains.some((d) => hostIn(h, d)) || (s.host && h.includes(s.host))) || null;
}

export function siteLabel(site) {
  if (!site) return '';
  if (site.domains && site.domains.length) return site.domains[0];
  return site.key;
}

export function minutesLeft(end, now = Date.now()) {
  return Math.max(0, Math.ceil((end - now) / 60000));
}

export function leftText(end, now = Date.now()) {
  const ms = end - now;
  if (!end || ms <= 0) return 'Almost done';
  if (ms < 60000) return 'Less than a minute left';
  return minutesLeft(end, now) + ' min left';
}
