'use strict';
/**
 * Vulqen integrations: import open tasks from Todoist, GitHub Issues, Linear,
 * Notion and Jira into the "Today" list, and close them remotely when the user
 * checks them in Vulqen.
 *
 *   PROVIDERS                  descriptors for the settings UI
 *   test(id, cfg)              -> { ok: true, who } | { ok: false, error }
 *   fetchTasks(id, cfg)        -> [{ ext, text, src, url, extra }] (max 50, open tasks only)
 *                                 throws an Error whose message is a short sentence for the user
 *   complete(id, cfg, task)    -> { ok: true } | { ok: false, error }
 *
 * CommonJS, no dependencies, global fetch (Node 18+ / Electron main process).
 * Never logs anything; error messages never contain tokens.
 */

const MAX_TASKS = 50;
const settings = { timeoutMs: 15000 };
const DEFAULT_JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';

const PROVIDERS = [
  {
    id: 'todoist',
    name: 'Todoist',
    short: 'TD',
    help: 'Copy your API token from Todoist Settings > Integrations > Developer (https://app.todoist.com/app/settings/integrations/developer).',
    fields: [
      { k: 'token', label: 'API token', secret: true, placeholder: 'Paste your Todoist API token' },
    ],
  },
  {
    id: 'github',
    name: 'GitHub',
    short: 'GH',
    help: 'Create a fine-grained token with Issues read and write access at https://github.com/settings/personal-access-tokens (or a classic token with the repo scope at https://github.com/settings/tokens).',
    fields: [
      { k: 'token', label: 'Personal access token', secret: true, placeholder: 'github_pat_... or ghp_...' },
      { k: 'repos', label: 'Repositories', secret: false, placeholder: 'owner/repo, owner/other (empty = all issues assigned to you)', optional: true },
    ],
  },
  {
    id: 'linear',
    name: 'Linear',
    short: 'LN',
    help: 'Create a personal API key in Linear under Settings > Security & access (https://linear.app/settings/account/security).',
    fields: [
      { k: 'apiKey', label: 'Personal API key', secret: true, placeholder: 'lin_api_...' },
    ],
  },
  {
    id: 'notion',
    name: 'Notion',
    short: 'NT',
    help: 'Create an internal integration at https://www.notion.so/profile/integrations, copy its secret, then share your tasks database with it from the database menu (... > Connections).',
    fields: [
      { k: 'token', label: 'Internal integration secret', secret: true, placeholder: 'ntn_... or secret_...' },
      { k: 'database', label: 'Database link or ID', secret: false, placeholder: 'https://www.notion.so/...' },
      { k: 'doneProp', label: 'Done property', secret: false, placeholder: 'Empty = first checkbox, or the status Complete group', optional: true },
    ],
  },
  {
    id: 'jira',
    name: 'Jira',
    short: 'JR',
    help: 'Create an API token (the kind without scopes) at https://id.atlassian.com/manage-profile/security/api-tokens and use it with the email of your Atlassian account.',
    fields: [
      { k: 'site', label: 'Site', secret: false, placeholder: 'https://yourname.atlassian.net' },
      { k: 'email', label: 'Email', secret: false, placeholder: 'you@example.com' },
      { k: 'token', label: 'API token', secret: true, placeholder: 'Paste your Atlassian API token' },
      { k: 'jql', label: 'JQL filter', secret: false, placeholder: DEFAULT_JQL, optional: true },
    ],
  },
];

/* ------------------------------------------------------------------ errors */

class UserError extends Error {}
function fail(msg) { throw new UserError(msg); }

function providerOf(id) { return PROVIDERS.find((p) => p.id === id) || null; }
function nameOf(id) { const p = providerOf(id); return p ? p.name : 'This service'; }

const MSG = {
  refused: (n) => `${n} refused the token. Check it and try again.`,
  offline: (n) => `Can't reach ${n} right now.`,
  limited: (n) => `${n} is limiting requests right now. Try again in a minute.`,
  down: (n) => `${n} is having trouble right now. Try again later.`,
  odd: (n) => `${n} sent an unexpected answer. Try again later.`,
};

function statusMessage(name, status, headers, opts) {
  let remaining = null;
  try { remaining = headers && headers.get ? headers.get('x-ratelimit-remaining') : null; } catch (_) { remaining = null; }
  if (status === 429 || (status === 403 && remaining === '0')) return MSG.limited(name);
  if (status === 401 || status === 403) return MSG.refused(name);
  if (status === 404 || status === 410) return opts.notFound || `${name} couldn't find what Vulqen asked for.`;
  if (status >= 500) return MSG.down(name);
  return opts.badRequest || `${name} turned down the request (error ${status}).`;
}

/* -------------------------------------------------------------------- http */

/**
 * One request with a timeout. Returns { status, data, headers } for 2xx and for
 * statuses listed in opts.allow; throws a UserError with a plain message otherwise.
 */
async function http(id, url, opts = {}) {
  const name = nameOf(id);
  const method = opts.method || 'GET';
  const headers = { ...(opts.headers || {}) };
  let body;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), settings.timeoutMs);
  let res;
  let text = '';
  try {
    res = await globalThis.fetch(url, { method, headers, body, signal: ctrl.signal });
    text = await res.text();
  } catch (_) {
    fail(MSG.offline(name));
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch (_) { data = null; } }
  const status = res.status;
  if ((status >= 200 && status < 300) || (opts.allow || []).includes(status)) return { status, data, headers: res.headers };
  return fail(statusMessage(name, status, res.headers, opts));
}

/* ----------------------------------------------------------------- helpers */

function str(v) { return v == null ? '' : String(v).trim(); }

function clip(s, max = 200) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  if (!t) return 'Untitled task';
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

function stripBearer(t) { return str(t).replace(/^bearer\s+/i, '').trim(); }

/** Notion database id (32 hex, no dashes) from a URL, a dashed UUID or a bare id; '' if none. */
function notionId(input) {
  let s = str(input);
  if (!s) return '';
  s = s.split(/[?#]/)[0];
  const dashed = s.match(/(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi);
  if (dashed) return dashed[dashed.length - 1].replace(/-/g, '').toLowerCase();
  const plain = s.match(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi);
  if (plain) return plain[plain.length - 1].toLowerCase();
  return '';
}

/** "owner/repo, https://github.com/o/r.git  o2/r2" -> { repos: [...unique], bad: [...] } */
function parseRepos(input) {
  const repos = [];
  const bad = [];
  for (const raw of str(input).split(/[\s,;]+/)) {
    if (!raw) continue;
    let s = raw.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
    const parts = s.split('/');
    if (parts.length >= 2 && parts.length <= 4 && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(parts[0]) && /^[A-Za-z0-9._-]{1,100}$/.test(parts[1]) && (parts.length === 2 || /^https?:|github\.com/i.test(raw))) {
      s = `${parts[0]}/${parts[1]}`;
      if (!repos.some((r) => r.toLowerCase() === s.toLowerCase())) repos.push(s);
    } else {
      bad.push(raw);
    }
  }
  return { repos, bad };
}

/** Jira site -> "https://host" (no path, no trailing slash); '' if unusable. */
function normSite(input) {
  let s = str(input);
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (_) { return ''; }
  let host = u.hostname.toLowerCase();
  if (!host) return '';
  if (!host.includes('.')) host += '.atlassian.net';
  return `${u.protocol}//${host}${u.port ? ':' + u.port : ''}`;
}

function enc(v) { return encodeURIComponent(String(v)); }

function remoteId(task) {
  const ext = str(task && task.ext);
  const i = ext.indexOf(':');
  return i >= 0 ? ext.slice(i + 1) : '';
}

/** Trim, strip "Bearer " from pasted secrets, check required fields, provider-specific parsing. */
function prepare(id, cfg) {
  const p = providerOf(id);
  if (!p) fail(`Vulqen doesn't know the "${str(id)}" integration.`);
  const raw = cfg && typeof cfg === 'object' ? cfg : {};
  const c = {};
  for (const f of p.fields) c[f.k] = f.secret ? stripBearer(raw[f.k]) : str(raw[f.k]);
  for (const f of p.fields) if (!f.optional && !c[f.k]) fail(`Fill in "${f.label}" for ${p.name}.`);
  if (id === 'github') {
    const { repos, bad } = parseRepos(c.repos);
    if (bad.length) fail(`"${bad[0]}" isn't a repository like owner/repo.`);
    c.repoList = repos;
  } else if (id === 'notion') {
    c.databaseId = notionId(c.database);
    if (!c.databaseId) fail("That doesn't look like a Notion database link or ID.");
  } else if (id === 'jira') {
    c.site = normSite(c.site);
    if (!c.site) fail('Enter your Jira address, like https://yourname.atlassian.net.');
    if (!/^[^\s@]+@[^\s@]+$/.test(c.email)) fail('Enter the email of your Atlassian account.');
    c.jql = c.jql || DEFAULT_JQL;
  }
  return c;
}

function checkTask(id, task) {
  if (!task || typeof task !== 'object' || !str(task.ext).startsWith(id + ':')) fail(`This task didn't come from ${nameOf(id)}.`);
  return task.extra && typeof task.extra === 'object' ? task.extra : {};
}

/* ----------------------------------------------------------------- Todoist */

const TD_V1 = 'https://api.todoist.com/api/v1';
const TD_V2 = 'https://api.todoist.com/rest/v2';
const TD_GONE = "Can't find that task in Todoist anymore.";

const tdHeaders = (c) => ({ Authorization: `Bearer ${c.token}`, Accept: 'application/json' });
const tdText = (s) => clip(String(s || '').replace(/\[([^\]]*)\]\((?:[^)]*)\)/g, '$1'));

const todoist = {
  async test(c) {
    const r = await http('todoist', `${TD_V1}/user`, { headers: tdHeaders(c), allow: [404, 410] });
    if (r.status === 404 || r.status === 410) {
      await http('todoist', `${TD_V2}/projects`, { headers: tdHeaders(c), notFound: MSG.odd('Todoist') });
      return 'Todoist account';
    }
    const d = r.data || {};
    return d.full_name || d.email || 'Todoist account';
  },

  async fetch(c) {
    const out = [];
    let cursor = null;
    let pages = 0;
    do {
      const url = `${TD_V1}/tasks?limit=${MAX_TASKS}` + (cursor ? `&cursor=${enc(cursor)}` : '');
      const r = await http('todoist', url, { headers: tdHeaders(c), allow: pages === 0 ? [404, 410] : [] });
      if (r.status === 404 || r.status === 410) return todoist.fetchV2(c);
      const d = r.data || {};
      const list = Array.isArray(d) ? d : Array.isArray(d.results) ? d.results : [];
      for (const t of list) {
        if (!t || t.id == null || t.checked || t.is_completed || t.is_deleted || t.completed_at) continue;
        const tid = String(t.id);
        out.push({ ext: `todoist:${tid}`, text: tdText(t.content), src: 'Todoist', url: t.url || `https://app.todoist.com/app/task/${enc(tid)}`, extra: { id: tid, api: 'v1' } });
      }
      cursor = Array.isArray(d) ? null : d.next_cursor || null;
      pages += 1;
    } while (cursor && out.length < MAX_TASKS && pages < 3);
    return out;
  },

  async fetchV2(c) {
    const r = await http('todoist', `${TD_V2}/tasks`, { headers: tdHeaders(c), notFound: MSG.odd('Todoist') });
    const list = Array.isArray(r.data) ? r.data : [];
    return list
      .filter((t) => t && t.id != null && !t.is_completed)
      .slice(0, MAX_TASKS)
      .map((t) => ({ ext: `todoist:${t.id}`, text: tdText(t.content), src: 'Todoist', url: t.url || `https://app.todoist.com/app/task/${enc(t.id)}`, extra: { id: String(t.id), api: 'v2' } }));
  },

  async complete(c, task) {
    const ex = checkTask('todoist', task);
    const tid = str(ex.id) || remoteId(task);
    if (!tid) fail(TD_GONE);
    if (ex.api !== 'v2') {
      const r = await http('todoist', `${TD_V1}/tasks/${enc(tid)}/close`, { method: 'POST', headers: tdHeaders(c), allow: [404, 410] });
      if (r.status !== 404 && r.status !== 410) return;
    }
    await http('todoist', `${TD_V2}/tasks/${enc(tid)}/close`, { method: 'POST', headers: tdHeaders(c), notFound: TD_GONE });
  },
};

/* ------------------------------------------------------------------ GitHub */

const GH = 'https://api.github.com';
const ghHeaders = (c) => ({
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'Vulqen',
  Authorization: `Bearer ${c.token}`,
});
const ghRepoPath = (repo) => repo.split('/').map(enc).join('/');

function ghRepoOf(issue, fallback) {
  if (issue.repository && issue.repository.full_name) return issue.repository.full_name;
  const m = /\/repos\/([^/]+\/[^/]+)$/.exec(str(issue.repository_url));
  return m ? m[1] : fallback || '';
}

const github = {
  async user(c) {
    const r = await http('github', `${GH}/user`, { headers: ghHeaders(c) });
    const u = r.data || {};
    if (!u.login) fail(MSG.odd('GitHub'));
    return u;
  },

  async test(c) {
    const u = await github.user(c);
    for (const repo of c.repoList) {
      await http('github', `${GH}/repos/${ghRepoPath(repo)}`, { headers: ghHeaders(c), notFound: `GitHub can't find ${repo}, or the token can't see it.` });
    }
    return u.name || u.login;
  },

  async fetch(c) {
    let items = [];
    if (!c.repoList.length) {
      const r = await http('github', `${GH}/issues?filter=assigned&state=open&per_page=${MAX_TASKS}`, { headers: ghHeaders(c) });
      items = (Array.isArray(r.data) ? r.data : []).map((it) => ({ it, repo: ghRepoOf(it) }));
    } else {
      const u = await github.user(c);
      for (const repo of c.repoList) {
        const r = await http('github', `${GH}/repos/${ghRepoPath(repo)}/issues?state=open&assignee=${enc(u.login)}&per_page=${MAX_TASKS}`, {
          headers: ghHeaders(c),
          notFound: `GitHub can't find ${repo}, or the token can't see it.`,
        });
        for (const it of Array.isArray(r.data) ? r.data : []) items.push({ it, repo: ghRepoOf(it, repo) });
      }
      if (c.repoList.length > 1) items.sort((a, b) => String(b.it.updated_at || '').localeCompare(String(a.it.updated_at || '')));
    }
    const seen = new Set();
    const out = [];
    for (const { it, repo } of items) {
      if (!it || it.pull_request || (it.state && it.state !== 'open') || it.number == null || !repo) continue;
      const key = it.id != null ? String(it.id) : `${repo}#${it.number}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        ext: `github:${key}`,
        text: clip(it.title),
        src: `GH #${it.number}`,
        url: it.html_url || `https://github.com/${repo}/issues/${it.number}`,
        extra: { repo, number: it.number },
      });
    }
    return out;
  },

  async complete(c, task) {
    const ex = checkTask('github', task);
    const repo = str(ex.repo);
    const num = Number(ex.number);
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo) || !Number.isInteger(num) || num <= 0) fail('This task is missing its GitHub issue details. Refresh the list and try again.');
    await http('github', `${GH}/repos/${ghRepoPath(repo)}/issues/${num}`, {
      method: 'PATCH',
      headers: ghHeaders(c),
      body: { state: 'closed', state_reason: 'completed' },
      notFound: `GitHub can't find ${repo}#${num}, or the token can't change it.`,
      badRequest: `GitHub wouldn't close ${repo}#${num}.`,
    });
  },
};

/* ------------------------------------------------------------------ Linear */

const LINEAR_URL = 'https://api.linear.app/graphql';
const linHeaders = (c) => ({
  // Personal API keys go as-is; OAuth tokens (lin_oauth_...) need Bearer.
  Authorization: /^lin_oauth_/.test(c.apiKey) ? `Bearer ${c.apiKey}` : c.apiKey,
  Accept: 'application/json',
});

const LIN_VIEWER = 'query VulqenViewer { viewer { id name displayName email } }';
const LIN_ISSUES = `query VulqenIssues {
  viewer {
    assignedIssues(first: ${MAX_TASKS}, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
      nodes {
        id identifier title url
        state { type }
        team { id states(filter: { type: { eq: "completed" } }) { nodes { id name position } } }
      }
    }
  }
}`;
const LIN_TEAM_DONE = `query VulqenDoneState($id: String!) {
  issue(id: $id) { id team { id states(filter: { type: { eq: "completed" } }) { nodes { id name position } } } }
}`;
const LIN_COMPLETE = `mutation VulqenComplete($id: String!, $stateId: String!) {
  issueUpdate(id: $id, input: { stateId: $stateId }) { success }
}`;

function linFirstDone(team) {
  const nodes = (team && team.states && Array.isArray(team.states.nodes) ? team.states.nodes : []).filter((s) => s && s.id);
  nodes.sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  return nodes.length ? nodes[0].id : '';
}

function linError(errors) {
  const e = errors[0] || {};
  const ext = e.extensions || {};
  const code = String(ext.code || '').toUpperCase();
  const blob = `${e.message || ''} ${ext.type || ''}`;
  if (code === 'AUTHENTICATION_ERROR' || /authenticat/i.test(blob)) return MSG.refused('Linear');
  if (code === 'RATELIMITED' || /rate.?limit/i.test(blob)) return MSG.limited('Linear');
  let msg = str(ext.userPresentableMessage || e.message).replace(/\s+/g, ' ');
  if (!msg) return "Linear couldn't do that.";
  if (msg.length > 140) msg = msg.slice(0, 139) + '…';
  return `Linear said: ${msg}${/[.!?…]$/.test(msg) ? '' : '.'}`;
}

async function linGql(c, query, variables) {
  const body = variables ? { query, variables } : { query };
  const r = await http('linear', LINEAR_URL, { method: 'POST', headers: linHeaders(c), body, allow: [400] });
  const d = r.data || {};
  if (Array.isArray(d.errors) && d.errors.length) fail(linError(d.errors));
  if (r.status === 400 || !d.data) fail(MSG.odd('Linear'));
  return d.data;
}

const linear = {
  async test(c) {
    const d = await linGql(c, LIN_VIEWER);
    const v = d.viewer || {};
    return v.name || v.displayName || v.email || 'Linear account';
  },

  async fetch(c) {
    const d = await linGql(c, LIN_ISSUES);
    const nodes = d.viewer && d.viewer.assignedIssues && Array.isArray(d.viewer.assignedIssues.nodes) ? d.viewer.assignedIssues.nodes : [];
    const out = [];
    for (const n of nodes) {
      if (!n || !n.id) continue;
      const type = n.state && n.state.type;
      if (type === 'completed' || type === 'canceled') continue;
      out.push({
        ext: `linear:${n.id}`,
        text: clip(n.title),
        src: n.identifier || 'Linear',
        url: n.url || '',
        extra: { id: n.id, identifier: n.identifier || '', teamId: (n.team && n.team.id) || '', stateId: linFirstDone(n.team) },
      });
    }
    return out;
  },

  async complete(c, task) {
    const ex = checkTask('linear', task);
    const id = str(ex.id) || remoteId(task);
    const label = str(ex.identifier) || 'this issue';
    if (!id) fail('This task is missing its Linear issue. Refresh the list and try again.');
    let stateId = str(ex.stateId);
    if (!stateId) {
      const d = await linGql(c, LIN_TEAM_DONE, { id });
      if (!d.issue) fail(`Linear can't find ${label} anymore.`);
      stateId = linFirstDone(d.issue.team);
      if (!stateId) fail(`Linear has no completed status for the team of ${label}.`);
    }
    const d = await linGql(c, LIN_COMPLETE, { id, stateId });
    if (!d.issueUpdate || d.issueUpdate.success !== true) fail(`Linear didn't mark ${label} done.`);
  },
};

/* ------------------------------------------------------------------ Notion */

const NOTION = 'https://api.notion.com/v1';
const NOTION_NOT_SHARED = "Notion can't find that database. Share it with your integration (... > Connections) and check the link.";
const NOTION_BAD_DB = "Notion couldn't open that database. Paste the link of the database itself, not of a page or a view.";
const notionHeaders = (c) => ({ Authorization: `Bearer ${c.token}`, 'Notion-Version': '2022-06-28', Accept: 'application/json' });

function notionCompleteOptions(prop) {
  const st = (prop && prop.status) || {};
  const groups = Array.isArray(st.groups) ? st.groups : [];
  const options = Array.isArray(st.options) ? st.options : [];
  const g = groups.find((x) => str(x && x.name).toLowerCase() === 'complete');
  if (!g) return [];
  return (Array.isArray(g.option_ids) ? g.option_ids : []).map((oid) => options.find((o) => o && o.id === oid)).filter(Boolean);
}

/** From a database object: which property is the title, and how "done" is stored. */
function notionSpec(db, doneProp) {
  const props = Object.entries((db && db.properties) || {}).map(([k, p]) => ({ ...(p || {}), name: (p && p.name) || k }));
  const title = props.find((p) => p.type === 'title');
  const usable = (p) => p.type === 'checkbox' || (p.type === 'status' && notionCompleteOptions(p).length > 0);
  let done;
  if (doneProp) {
    done = props.find((p) => p.name === doneProp) || props.find((p) => p.name.toLowerCase() === doneProp.toLowerCase());
    if (!done) fail(`The Notion database has no property named "${doneProp}".`);
    if (!usable(done)) fail(`"${done.name}" must be a checkbox, or a status with a Complete group.`);
  } else {
    done = props.find((p) => p.type === 'checkbox') || props.find((p) => p.type === 'status' && notionCompleteOptions(p).length > 0);
    if (!done) fail('Add a checkbox or a status property to this Notion database so Vulqen can mark tasks done.');
  }
  const spec = { title: title ? title.name : '', mode: done.type, prop: done.name };
  if (done.type === 'status') {
    const opts = notionCompleteOptions(done);
    spec.doneIds = opts.map((o) => o.id);
    spec.doneNames = opts.map((o) => o.name);
    spec.option = { id: opts[0].id, name: opts[0].name };
  }
  return spec;
}

function notionFilter(spec) {
  if (spec.mode === 'checkbox') return { property: spec.prop, checkbox: { equals: false } };
  const parts = spec.doneNames.map((n) => ({ property: spec.prop, status: { does_not_equal: n } }));
  return parts.length === 1 ? parts[0] : { and: parts };
}

function notionTitle(page, spec) {
  const props = page.properties || {};
  let t = spec.title && props[spec.title];
  if (!t || t.type !== 'title') t = Object.values(props).find((p) => p && p.type === 'title');
  return clip(t && Array.isArray(t.title) ? t.title.map((x) => (x && x.plain_text) || '').join('') : '');
}

function notionIsDone(page, spec) {
  const v = (page.properties || {})[spec.prop];
  if (!v) return false;
  if (spec.mode === 'checkbox') return v.checkbox === true;
  const s = v.status;
  return !!s && (spec.doneIds.includes(s.id) || spec.doneNames.includes(s.name));
}

const notion = {
  async db(c) {
    const r = await http('notion', `${NOTION}/databases/${c.databaseId}`, { headers: notionHeaders(c), notFound: NOTION_NOT_SHARED, badRequest: NOTION_BAD_DB });
    if (!r.data || !r.data.properties) fail(NOTION_BAD_DB);
    return r.data;
  },

  async test(c) {
    const r = await http('notion', `${NOTION}/users/me`, { headers: notionHeaders(c) });
    const me = r.data || {};
    notionSpec(await notion.db(c), c.doneProp);
    return me.name || 'Notion integration';
  },

  async fetch(c) {
    const spec = notionSpec(await notion.db(c), c.doneProp);
    const out = [];
    let cursor = null;
    let pages = 0;
    do {
      const body = { page_size: MAX_TASKS, filter: notionFilter(spec), sorts: [{ timestamp: 'last_edited_time', direction: 'descending' }] };
      if (cursor) body.start_cursor = cursor;
      const r = await http('notion', `${NOTION}/databases/${c.databaseId}/query`, {
        method: 'POST',
        headers: notionHeaders(c),
        body,
        notFound: NOTION_NOT_SHARED,
        badRequest: NOTION_BAD_DB,
      });
      const d = r.data || {};
      for (const pg of Array.isArray(d.results) ? d.results : []) {
        if (!pg || !pg.id || (pg.object && pg.object !== 'page') || pg.archived || pg.in_trash) continue;
        if (notionIsDone(pg, spec)) continue;
        const extra = { pageId: pg.id, mode: spec.mode, prop: spec.prop };
        if (spec.option) extra.option = spec.option;
        out.push({ ext: `notion:${pg.id}`, text: notionTitle(pg, spec), src: 'Notion', url: pg.url || `https://www.notion.so/${String(pg.id).replace(/-/g, '')}`, extra });
      }
      cursor = d.has_more && d.next_cursor ? d.next_cursor : null;
      pages += 1;
    } while (cursor && out.length < MAX_TASKS && pages < 3);
    return out;
  },

  async complete(c, task) {
    let ex = checkTask('notion', task);
    const pageId = str(ex.pageId) || remoteId(task);
    if (!pageId) fail('This task is missing its Notion page. Refresh the list and try again.');
    if (!ex.mode || !ex.prop || (ex.mode === 'status' && !(ex.option && ex.option.name))) {
      const spec = notionSpec(await notion.db(c), c.doneProp);
      ex = { mode: spec.mode, prop: spec.prop, option: spec.option };
    }
    const value = ex.mode === 'checkbox' ? { checkbox: true } : { status: { name: ex.option.name } };
    await http('notion', `${NOTION}/pages/${enc(pageId)}`, {
      method: 'PATCH',
      headers: notionHeaders(c),
      body: { properties: { [ex.prop]: value } },
      notFound: "Notion can't find that page anymore, or it isn't shared with the integration.",
      badRequest: `Notion didn't accept the change to "${ex.prop}". Check that property in the database.`,
    });
  },
};

/* -------------------------------------------------------------------- Jira */

const JIRA_SITE = "Jira can't find that site or account. Check the address, like https://yourname.atlassian.net.";
const JIRA_JQL = "Jira didn't accept the JQL filter. Check it and try again.";
const jiraHeaders = (c) => ({
  Authorization: 'Basic ' + Buffer.from(`${c.email}:${c.token}`, 'utf8').toString('base64'),
  Accept: 'application/json',
});

const jira = {
  async test(c) {
    const r = await http('jira', `${c.site}/rest/api/3/myself`, { headers: jiraHeaders(c), notFound: JIRA_SITE });
    const d = r.data || {};
    if (!d.accountId && !d.displayName) fail(JIRA_SITE);
    return d.displayName || d.emailAddress || c.email;
  },

  async fetch(c) {
    const qs = `jql=${enc(c.jql)}&fields=summary,status&maxResults=${MAX_TASKS}`;
    let r = await http('jira', `${c.site}/rest/api/3/search/jql?${qs}`, { headers: jiraHeaders(c), allow: [404, 410], badRequest: JIRA_JQL });
    if (r.status === 404 || r.status === 410) {
      r = await http('jira', `${c.site}/rest/api/3/search?${qs}`, { headers: jiraHeaders(c), notFound: JIRA_SITE, badRequest: JIRA_JQL });
    }
    const issues = r.data && Array.isArray(r.data.issues) ? r.data.issues : [];
    const out = [];
    for (const it of issues) {
      if (!it || !it.key) continue;
      const f = it.fields || {};
      const cat = f.status && f.status.statusCategory && f.status.statusCategory.key;
      if (cat === 'done') continue;
      out.push({
        ext: `jira:${it.id != null ? it.id : it.key}`,
        text: clip(f.summary),
        src: it.key,
        url: `${c.site}/browse/${it.key}`,
        extra: { key: it.key, id: it.id != null ? String(it.id) : '' },
      });
    }
    return out;
  },

  async complete(c, task) {
    const ex = checkTask('jira', task);
    const key = str(ex.key) || str(ex.id) || remoteId(task);
    if (!key) fail('This task is missing its Jira issue. Refresh the list and try again.');
    const path = `${c.site}/rest/api/3/issue/${enc(key)}/transitions`;
    const r = await http('jira', path, { headers: jiraHeaders(c), notFound: `Jira can't find ${key} anymore.` });
    const list = r.data && Array.isArray(r.data.transitions) ? r.data.transitions : [];
    const t = list.find((x) => x && x.isAvailable !== false && x.to && x.to.statusCategory && x.to.statusCategory.key === 'done');
    if (!t) fail(`Jira has no way to move ${key} to Done from its current status.`);
    await http('jira', path, {
      method: 'POST',
      headers: jiraHeaders(c),
      body: { transition: { id: String(t.id) } },
      notFound: `Jira can't find ${key} anymore.`,
      badRequest: `Jira needs more details to close ${key}. Close it in Jira.`,
    });
  },
};

/* ------------------------------------------------------------- public API */

const IMPL = { todoist, github, linear, notion, jira };

/** Final message for the user: our own sentence, with any secret from cfg masked. */
function safeMessage(e, id, cfg) {
  let msg = e instanceof UserError ? e.message : `Something went wrong with ${nameOf(id)}. Try again.`;
  const p = providerOf(id);
  const raw = cfg && typeof cfg === 'object' ? cfg : {};
  if (p) {
    for (const f of p.fields) {
      if (!f.secret) continue;
      for (const s of [str(raw[f.k]), stripBearer(raw[f.k])]) if (s.length >= 4) msg = msg.split(s).join('***');
    }
  }
  return msg;
}

async function test(id, cfg) {
  try {
    const c = prepare(id, cfg);
    const who = await IMPL[id].test(c);
    return { ok: true, who: clip(who, 80) };
  } catch (e) {
    return { ok: false, error: safeMessage(e, id, cfg) };
  }
}

async function fetchTasks(id, cfg) {
  try {
    const c = prepare(id, cfg);
    const list = await IMPL[id].fetch(c);
    return list.slice(0, MAX_TASKS);
  } catch (e) {
    const err = new Error(safeMessage(e, id, cfg));
    err.code = 'VULQEN_INTEGRATION';
    throw err;
  }
}

async function complete(id, cfg, task) {
  try {
    const c = prepare(id, cfg);
    await IMPL[id].complete(c, task);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: safeMessage(e, id, cfg) };
  }
}

module.exports = {
  PROVIDERS,
  test,
  fetchTasks,
  complete,
  DEFAULT_JQL,
  // Exposed for tools/integrations-test.js only.
  _internal: { settings, notionId, parseRepos, normSite, clip, prepare, notionSpec },
};
