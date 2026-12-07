'use strict';
/**
 * Tests for integrations.js
 *   node tools/integrations-test.js            all sections (GitHub live is read-only)
 *   node tools/integrations-test.js --offline  skip the live GitHub section
 *
 * 1. module shape + parsing helpers
 * 2. GitHub LIVE, read-only: token from `git credential fill`; only test() and fetchTasks();
 *    a guard rejects any non-GET request; complete() is never called on real data
 * 3. every provider with a mocked global fetch: exact URLs, methods, headers, bodies,
 *    parsing of realistic responses, error mapping (401, network, GraphQL errors, timeout)
 */

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const MOD_PATH = path.join(__dirname, '..', 'integrations.js');
const I = require(MOD_PATH);

const realFetch = globalThis.fetch;
const OFFLINE = process.argv.includes('--offline');
const results = [];
let section = '';

function head(title) {
  section = title;
  console.log(`\n== ${title}`);
}

async function t(name, fn) {
  try {
    await fn();
    results.push({ section, name, ok: true });
    console.log(`  ok    ${name}`);
  } catch (e) {
    results.push({ section, name, ok: false, err: e });
    console.log(`  FAIL  ${name}\n        ${String(e && e.message).split('\n').join('\n        ')}`);
  } finally {
    globalThis.fetch = realFetch;
    I._internal.settings.timeoutMs = 15000;
  }
}

function skip(name, why) {
  results.push({ section, name, ok: true, skipped: true });
  console.log(`  skip  ${name} (${why})`);
}

/* ---------------------------------------------------------------- mocking */

function json(status, obj, headers = {}) {
  return new Response(obj === undefined ? null : JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });
}
function empty(status) { return new Response(null, { status }); }

/**
 * routes: [[method, url | RegExp, reply(call) => Response | throws]]
 * Records every call; an unmatched request is recorded in `unexpected` and fails as a network error.
 */
function mock(routes) {
  const calls = [];
  const unexpected = [];
  globalThis.fetch = async (url, init = {}) => {
    const call = {
      url: String(url),
      method: String(init.method || 'GET').toUpperCase(),
      headers: { ...(init.headers || {}) },
      rawBody: init.body,
      body: undefined,
      signal: init.signal,
    };
    if (typeof init.body === 'string' && init.body) { try { call.body = JSON.parse(init.body); } catch (_) { call.body = init.body; } }
    calls.push(call);
    const route = routes.find(([m, u]) => m === call.method && (u instanceof RegExp ? u.test(call.url) : u === call.url));
    if (!route) { unexpected.push(`${call.method} ${call.url}`); throw new TypeError('no mock route'); }
    return route[2](call);
  };
  return {
    calls,
    unexpected,
    seq() { return calls.map((c) => `${c.method} ${c.url}`); },
    done() { assert.deepEqual(unexpected, [], 'unexpected requests'); },
  };
}

const netDown = () => { throw new TypeError('fetch failed'); };

function assertNoSecret(text, ...secrets) {
  for (const s of secrets) assert.ok(!String(text).includes(s), `secret leaked in: ${text}`);
}

async function rejects(promise, expectedMessage) {
  let err = null;
  try { await promise; } catch (e) { err = e; }
  assert.ok(err, 'expected fetchTasks to throw');
  if (expectedMessage instanceof RegExp) assert.match(err.message, expectedMessage);
  else assert.equal(err.message, expectedMessage);
  return err;
}

function checkTaskShape(task, id) {
  assert.equal(typeof task.ext, 'string');
  assert.ok(task.ext.startsWith(id + ':'), `ext prefix: ${task.ext}`);
  assert.equal(typeof task.text, 'string');
  assert.ok(task.text.length > 0 && task.text.length <= 200, 'text length');
  assert.equal(typeof task.src, 'string');
  assert.equal(typeof task.url, 'string');
  assert.ok(task.extra && typeof task.extra === 'object', 'extra');
}

/* =================================================== 1. shape + helpers */

async function sectionShape() {
  head('1. Module shape and parsing helpers');

  await t('exports PROVIDERS, test, fetchTasks, complete', () => {
    assert.ok(Array.isArray(I.PROVIDERS));
    for (const k of ['test', 'fetchTasks', 'complete']) assert.equal(typeof I[k], 'function', k);
    assert.deepEqual(I.PROVIDERS.map((p) => p.id), ['todoist', 'github', 'linear', 'notion', 'jira']);
  });

  await t('every provider descriptor is complete', () => {
    for (const p of I.PROVIDERS) {
      assert.equal(typeof p.name, 'string');
      assert.match(p.short, /^[A-Z]{2}$/, `${p.id}.short`);
      assert.match(p.help, /https:\/\/\S+/, `${p.id}.help has a URL`);
      assert.ok(Array.isArray(p.fields) && p.fields.length, `${p.id}.fields`);
      for (const f of p.fields) {
        assert.equal(typeof f.k, 'string');
        assert.equal(typeof f.label, 'string');
        assert.equal(typeof f.secret, 'boolean');
        assert.equal(typeof f.placeholder, 'string');
      }
    }
    const keys = (id) => I.PROVIDERS.find((p) => p.id === id).fields.map((f) => f.k + (f.optional ? '?' : '') + (f.secret ? '*' : ''));
    assert.deepEqual(keys('todoist'), ['token*']);
    assert.deepEqual(keys('github'), ['token*', 'repos?']);
    assert.deepEqual(keys('linear'), ['apiKey*']);
    assert.deepEqual(keys('notion'), ['token*', 'database', 'doneProp?']);
    assert.deepEqual(keys('jira'), ['site', 'email', 'token*', 'jql?']);
    assert.match(I.PROVIDERS.find((p) => p.id === 'todoist').help, /app\.todoist\.com\/app\/settings\/integrations\/developer/);
    assert.match(I.PROVIDERS.find((p) => p.id === 'jira').help, /id\.atlassian\.com\/manage-profile\/security\/api-tokens/);
  });

  await t('module never logs', () => {
    const src = fs.readFileSync(MOD_PATH, 'utf8');
    assert.ok(!/console\./.test(src), 'console.* found in integrations.js');
  });

  await t('notionId: URLs, dashed UUIDs, bare ids, rubbish', () => {
    const id = '1a2b3c4d5e6f40718293a4b5c6d7e8f9';
    const nid = I._internal.notionId;
    assert.equal(nid(id), id);
    assert.equal(nid(id.toUpperCase()), id);
    assert.equal(nid('1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9'), id);
    assert.equal(nid(`https://www.notion.so/myteam/${id}?v=0123456789abcdef0123456789abcdef&pvs=4`), id);
    assert.equal(nid(`https://www.notion.so/myteam/Sprint-Tasks-${id}?v=ffffffffffffffffffffffffffffffff`), id);
    assert.equal(nid(`https://www.notion.so/deadbeef-${id}`), id);
    assert.equal(nid(`  notion.so/Tasks-${id}#section  `), id);
    assert.equal(nid('https://www.notion.so/myteam/Tasks'), '');
    assert.equal(nid(''), '');
    assert.equal(nid('abc'), '');
  });

  await t('parseRepos: commas, spaces, URLs, .git, duplicates, bad entries', () => {
    const pr = I._internal.parseRepos;
    assert.deepEqual(pr(''), { repos: [], bad: [] });
    assert.deepEqual(pr('  octo/app ,octo/web  '), { repos: ['octo/app', 'octo/web'], bad: [] });
    assert.deepEqual(pr('octo/app\nocto/web; octo/APP'), { repos: ['octo/app', 'octo/web'], bad: [] });
    assert.deepEqual(pr('https://github.com/octo/app.git github.com/octo/web/ https://github.com/octo/cli/issues'), { repos: ['octo/app', 'octo/web', 'octo/cli'], bad: [] });
    assert.deepEqual(pr('octo, octo/app, a/b/c'), { repos: ['octo/app'], bad: ['octo', 'a/b/c'] });
  });

  await t('normSite: scheme, trailing slash, path, bare name', () => {
    const ns = I._internal.normSite;
    assert.equal(ns('https://acme.atlassian.net/'), 'https://acme.atlassian.net');
    assert.equal(ns('  acme.atlassian.net//  '), 'https://acme.atlassian.net');
    assert.equal(ns('https://ACME.atlassian.net/jira/your-work?x=1'), 'https://acme.atlassian.net');
    assert.equal(ns('acme'), 'https://acme.atlassian.net');
    assert.equal(ns('http://jira.local:8080/'), 'http://jira.local:8080');
    assert.equal(ns(''), '');
    assert.equal(ns('https://'), '');
  });

  await t('clip: whitespace collapsed, 200 chars max', () => {
    const clip = I._internal.clip;
    assert.equal(clip('  a \n b  '), 'a b');
    assert.equal(clip(''), 'Untitled task');
    const long = clip('x'.repeat(500));
    assert.equal(long.length, 200);
    assert.ok(long.endsWith('…'));
  });

  await t('prepare: trims, strips "Bearer ", validates required fields', () => {
    const p = I._internal.prepare;
    assert.equal(p('todoist', { token: '  Bearer abc  ' }).token, 'abc');
    assert.deepEqual(p('github', { token: 't', repos: ' octo/app , octo/web ' }).repoList, ['octo/app', 'octo/web']);
    const j = p('jira', { site: 'acme.atlassian.net/', email: ' a@b.co ', token: ' tk ' });
    assert.equal(j.site, 'https://acme.atlassian.net');
    assert.equal(j.email, 'a@b.co');
    assert.equal(j.jql, I.DEFAULT_JQL);
  });

  await t('missing or invalid config gives a plain error without any request', async () => {
    const m = mock([]);
    assert.deepEqual(await I.test('todoist', {}), { ok: false, error: 'Fill in "API token" for Todoist.' });
    assert.deepEqual(await I.test('github', { token: 'x', repos: 'not a repo/' }), { ok: false, error: '"not" isn\'t a repository like owner/repo.' });
    assert.deepEqual(await I.test('notion', { token: 'x', database: 'https://www.notion.so/Tasks' }), { ok: false, error: "That doesn't look like a Notion database link or ID." });
    assert.deepEqual(await I.test('jira', { site: 'acme', email: 'nope', token: 'x' }), { ok: false, error: 'Enter the email of your Atlassian account.' });
    assert.deepEqual(await I.test('nope', {}), { ok: false, error: 'Vulqen doesn\'t know the "nope" integration.' });
    await rejects(I.fetchTasks('linear', null), 'Fill in "Personal API key" for Linear.');
    assert.equal(m.calls.length, 0);
  });
}

/* ================================================== 2. GitHub live (GET) */

function gitToken() {
  const r = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  const m = /^password=(.+)$/m.exec(r.stdout || '');
  return m ? m[1].trim() : '';
}

async function sectionLive() {
  head('2. GitHub LIVE (read-only: test + fetchTasks, GET only)');
  if (OFFLINE) { skip('live GitHub', '--offline'); return; }
  const token = gitToken();
  if (!token) { skip('live GitHub', 'no GitHub credential from git credential fill'); return; }

  const violations = [];
  const guard = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    if (method !== 'GET' || !String(url).startsWith('https://api.github.com/')) {
      violations.push(`${method} ${url}`);
      throw new Error('blocked by read-only guard');
    }
    return realFetch(url, init);
  };
  const live = async (name, fn) => t(name, async () => { globalThis.fetch = guard; await fn(); assert.deepEqual(violations, [], 'non-GET request attempted'); });

  let who = '';
  await live('test() with the stored credential', async () => {
    const r = await I.test('github', { token });
    assert.equal(r.ok, true, r.error);
    assert.ok(r.who.length > 0);
    who = r.who;
    console.log(`        signed in as: ${who}`);
  });

  await live('fetchTasks() all open issues assigned to me', async () => {
    const list = await I.fetchTasks('github', { token });
    assert.ok(Array.isArray(list) && list.length <= 50);
    for (const task of list) {
      checkTaskShape(task, 'github');
      assert.match(task.src, /^GH #\d+$/);
      assert.match(task.url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/);
      assert.match(task.extra.repo, /^[^/]+\/[^/]+$/);
      assert.ok(Number.isInteger(task.extra.number));
      assert.ok(!/\/pull\//.test(task.url), 'pull requests are skipped');
    }
    console.log(`        ${list.length} open issue(s) assigned${list.length ? ': ' + list.slice(0, 5).map((x) => `${x.extra.repo} ${x.src}`).join(', ') : ''}`);
  });

  await live('test() + fetchTasks() with a repos list (public octocat/Hello-World)', async () => {
    const cfg = { token, repos: ' https://github.com/octocat/Hello-World.git ' };
    const r = await I.test('github', cfg);
    assert.equal(r.ok, true, r.error);
    const list = await I.fetchTasks('github', cfg);
    assert.ok(Array.isArray(list));
    for (const task of list) assert.equal(task.extra.repo.toLowerCase(), 'octocat/hello-world');
  });

  await live('test() with a missing repo reports it', async () => {
    const r = await I.test('github', { token, repos: 'octocat/this-repo-does-not-exist-vulqen-test' });
    assert.deepEqual(r, { ok: false, error: "GitHub can't find octocat/this-repo-does-not-exist-vulqen-test, or the token can't see it." });
  });

  await live('test() with a fake token is refused (401)', async () => {
    const fake = 'ghp_' + 'A'.repeat(36);
    const r = await I.test('github', { token: fake });
    assert.deepEqual(r, { ok: false, error: 'GitHub refused the token. Check it and try again.' });
    assertNoSecret(r.error, fake, token);
  });
}

/* ================================================== 3. mocked providers */

const TOK = 'tok_SECRET_1234567890';

async function sectionTodoist() {
  head('3a. Todoist (mocked)');
  const cfg = { token: `  ${TOK} ` };
  const H = { Authorization: `Bearer ${TOK}`, Accept: 'application/json' };

  await t('test(): GET /api/v1/user -> full_name', async () => {
    const m = mock([['GET', 'https://api.todoist.com/api/v1/user', () => json(200, { id: '2671355', email: 'dana@example.com', full_name: 'Dana Lee', inbox_project_id: '220474322' })]]);
    assert.deepEqual(await I.test('todoist', cfg), { ok: true, who: 'Dana Lee' });
    m.done();
    assert.deepEqual(m.seq(), ['GET https://api.todoist.com/api/v1/user']);
    assert.deepEqual(m.calls[0].headers, H);
  });

  await t('test(): falls back to REST v2 when v1 is gone (410)', async () => {
    const m = mock([
      ['GET', 'https://api.todoist.com/api/v1/user', () => json(410, { error: 'Gone' })],
      ['GET', 'https://api.todoist.com/rest/v2/projects', () => json(200, [{ id: '220474322', name: 'Inbox' }])],
    ]);
    assert.deepEqual(await I.test('todoist', cfg), { ok: true, who: 'Todoist account' });
    m.done();
  });

  await t('fetchTasks(): v1 paginated list, open only, markdown links cleaned', async () => {
    const m = mock([
      ['GET', 'https://api.todoist.com/api/v1/tasks?limit=50', () => json(200, {
        results: [
          { id: '6X7rM8997g3RQmvh', content: 'Write the [launch post](https://example.com/post)', checked: false, is_deleted: false, project_id: '6Jf8VQXxpwv56VQ7', priority: 4, due: { date: '2026-12-01' } },
          { id: '6X7rfFVPjhvv84XG', content: 'Already done', checked: true, is_deleted: false },
          { id: '6X7rfEVP8hvv25ZQ', content: 'Deleted', checked: false, is_deleted: true },
        ],
        next_cursor: 'Y3Vyc29yOjE=',
      })],
      ['GET', 'https://api.todoist.com/api/v1/tasks?limit=50&cursor=Y3Vyc29yOjE%3D', () => json(200, {
        results: [{ id: '6X7rgh77KXxwqQ3c', content: '  Call   the bank  ', checked: false, is_deleted: false }],
        next_cursor: null,
      })],
    ]);
    const list = await I.fetchTasks('todoist', cfg);
    m.done();
    assert.deepEqual(m.seq(), ['GET https://api.todoist.com/api/v1/tasks?limit=50', 'GET https://api.todoist.com/api/v1/tasks?limit=50&cursor=Y3Vyc29yOjE%3D']);
    assert.deepEqual(m.calls[0].headers, H);
    assert.deepEqual(list, [
      { ext: 'todoist:6X7rM8997g3RQmvh', text: 'Write the launch post', src: 'Todoist', url: 'https://app.todoist.com/app/task/6X7rM8997g3RQmvh', extra: { id: '6X7rM8997g3RQmvh', api: 'v1' } },
      { ext: 'todoist:6X7rgh77KXxwqQ3c', text: 'Call the bank', src: 'Todoist', url: 'https://app.todoist.com/app/task/6X7rgh77KXxwqQ3c', extra: { id: '6X7rgh77KXxwqQ3c', api: 'v1' } },
    ]);
  });

  await t('fetchTasks(): falls back to REST v2 on 404', async () => {
    const m = mock([
      ['GET', 'https://api.todoist.com/api/v1/tasks?limit=50', () => json(404, { error: 'Not found' })],
      ['GET', 'https://api.todoist.com/rest/v2/tasks', () => json(200, [
        { id: '2995104339', content: 'Buy milk', is_completed: false, url: 'https://todoist.com/showTask?id=2995104339' },
        { id: '2995104340', content: 'Done one', is_completed: true, url: 'https://todoist.com/showTask?id=2995104340' },
      ])],
    ]);
    const list = await I.fetchTasks('todoist', cfg);
    m.done();
    assert.deepEqual(list, [{ ext: 'todoist:2995104339', text: 'Buy milk', src: 'Todoist', url: 'https://todoist.com/showTask?id=2995104339', extra: { id: '2995104339', api: 'v2' } }]);
  });

  await t('fetchTasks(): never more than 50', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, content: `Task ${i}`, checked: false }));
    mock([['GET', 'https://api.todoist.com/api/v1/tasks?limit=50', () => json(200, { results: many, next_cursor: 'more' })]]);
    assert.equal((await I.fetchTasks('todoist', cfg)).length, 50);
  });

  await t('complete(): POST /api/v1/tasks/{id}/close (204)', async () => {
    const m = mock([['POST', 'https://api.todoist.com/api/v1/tasks/6X7rM8997g3RQmvh/close', () => empty(204)]]);
    const r = await I.complete('todoist', cfg, { ext: 'todoist:6X7rM8997g3RQmvh', extra: { id: '6X7rM8997g3RQmvh', api: 'v1' } });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.deepEqual(m.seq(), ['POST https://api.todoist.com/api/v1/tasks/6X7rM8997g3RQmvh/close']);
    assert.deepEqual(m.calls[0].headers, H);
    assert.equal(m.calls[0].rawBody, undefined);
  });

  await t('complete(): v2 task closes on REST v2; deleted task gives a plain error', async () => {
    let m = mock([['POST', 'https://api.todoist.com/rest/v2/tasks/2995104339/close', () => empty(204)]]);
    assert.deepEqual(await I.complete('todoist', cfg, { ext: 'todoist:2995104339', extra: { id: '2995104339', api: 'v2' } }), { ok: true });
    m.done();
    m = mock([
      ['POST', 'https://api.todoist.com/api/v1/tasks/gone1/close', () => json(404, { error: 'Task not found' })],
      ['POST', 'https://api.todoist.com/rest/v2/tasks/gone1/close', () => json(410, { error: 'Gone' })],
    ]);
    assert.deepEqual(await I.complete('todoist', cfg, { ext: 'todoist:gone1', extra: { id: 'gone1', api: 'v1' } }), { ok: false, error: "Can't find that task in Todoist anymore." });
    m.done();
  });

  await t('complete(): rejects a task from another provider', async () => {
    const m = mock([]);
    assert.deepEqual(await I.complete('todoist', cfg, { ext: 'github:1', extra: {} }), { ok: false, error: "This task didn't come from Todoist." });
    assert.equal(m.calls.length, 0);
  });
}

async function sectionGithub() {
  head('3b. GitHub (mocked)');
  const cfg = { token: TOK };
  const H = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Vulqen', Authorization: `Bearer ${TOK}` };
  const user = { login: 'octocat', id: 583231, name: 'The Octocat' };
  const issue = (o) => ({
    id: o.id, number: o.number, title: o.title, state: 'open', html_url: `https://github.com/${o.repo}/issues/${o.number}`,
    repository_url: `https://api.github.com/repos/${o.repo}`, updated_at: o.updated || '2026-11-30T10:00:00Z',
    ...(o.withRepo ? { repository: { full_name: o.repo } } : {}), ...(o.pr ? { pull_request: { url: 'x' } } : {}),
  });

  await t('test(): GET /user -> name', async () => {
    const m = mock([['GET', 'https://api.github.com/user', () => json(200, user)]]);
    assert.deepEqual(await I.test('github', cfg), { ok: true, who: 'The Octocat' });
    m.done();
    assert.deepEqual(m.calls[0].headers, H);
  });

  await t('test(): with repos checks each repo; missing repo is named', async () => {
    const m = mock([
      ['GET', 'https://api.github.com/user', () => json(200, { login: 'octocat', name: null })],
      ['GET', 'https://api.github.com/repos/octo/app', () => json(200, { full_name: 'octo/app' })],
      ['GET', 'https://api.github.com/repos/octo/missing', () => json(404, { message: 'Not Found' })],
    ]);
    assert.deepEqual(await I.test('github', { token: TOK, repos: 'octo/app' }), { ok: true, who: 'octocat' });
    assert.deepEqual(await I.test('github', { token: TOK, repos: 'octo/app, octo/missing' }), { ok: false, error: "GitHub can't find octo/missing, or the token can't see it." });
    m.done();
  });

  await t('fetchTasks(): no repos -> /issues?filter=assigned, PRs skipped', async () => {
    const m = mock([['GET', 'https://api.github.com/issues?filter=assigned&state=open&per_page=50', () => json(200, [
      issue({ id: 1001, number: 88, title: 'Fix login redirect', repo: 'octo/app', withRepo: true }),
      issue({ id: 1002, number: 90, title: 'Bump deps', repo: 'octo/app', withRepo: true, pr: true }),
      issue({ id: 1003, number: 7, title: 'Docs typo', repo: 'octo/docs', withRepo: false }),
    ])]]);
    const list = await I.fetchTasks('github', cfg);
    m.done();
    assert.deepEqual(m.seq(), ['GET https://api.github.com/issues?filter=assigned&state=open&per_page=50']);
    assert.deepEqual(m.calls[0].headers, H);
    assert.deepEqual(list, [
      { ext: 'github:1001', text: 'Fix login redirect', src: 'GH #88', url: 'https://github.com/octo/app/issues/88', extra: { repo: 'octo/app', number: 88 } },
      { ext: 'github:1003', text: 'Docs typo', src: 'GH #7', url: 'https://github.com/octo/docs/issues/7', extra: { repo: 'octo/docs', number: 7 } },
    ]);
  });

  await t('fetchTasks(): repos list -> /user then each repo with assignee=login, newest first', async () => {
    const m = mock([
      ['GET', 'https://api.github.com/user', () => json(200, user)],
      ['GET', 'https://api.github.com/repos/octo/app/issues?state=open&assignee=octocat&per_page=50', () => json(200, [issue({ id: 11, number: 3, title: 'Older', repo: 'octo/app', updated: '2026-11-01T00:00:00Z' })])],
      ['GET', 'https://api.github.com/repos/octo/web/issues?state=open&assignee=octocat&per_page=50', () => json(200, [
        issue({ id: 12, number: 9, title: 'Newer', repo: 'octo/web', updated: '2026-11-29T00:00:00Z' }),
        issue({ id: 13, number: 10, title: 'A PR', repo: 'octo/web', pr: true }),
      ])],
    ]);
    const list = await I.fetchTasks('github', { token: TOK, repos: ' octo/app ,  https://github.com/octo/web.git ' });
    m.done();
    assert.deepEqual(m.seq(), [
      'GET https://api.github.com/user',
      'GET https://api.github.com/repos/octo/app/issues?state=open&assignee=octocat&per_page=50',
      'GET https://api.github.com/repos/octo/web/issues?state=open&assignee=octocat&per_page=50',
    ]);
    assert.deepEqual(list.map((x) => [x.src, x.extra.repo, x.text]), [['GH #9', 'octo/web', 'Newer'], ['GH #3', 'octo/app', 'Older']]);
  });

  await t('complete(): PATCH /repos/{o}/{r}/issues/{n} {state: closed, state_reason: completed}', async () => {
    const m = mock([['PATCH', 'https://api.github.com/repos/octo/app/issues/88', () => json(200, { number: 88, state: 'closed', state_reason: 'completed' })]]);
    const r = await I.complete('github', cfg, { ext: 'github:1001', extra: { repo: 'octo/app', number: 88 } });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.deepEqual(m.calls[0].headers, { ...H, 'Content-Type': 'application/json' });
    assert.deepEqual(m.calls[0].body, { state: 'closed', state_reason: 'completed' });
  });

  await t('complete(): missing issue details -> no request', async () => {
    const m = mock([]);
    const r = await I.complete('github', cfg, { ext: 'github:1001', extra: {} });
    assert.equal(r.ok, false);
    assert.equal(m.calls.length, 0);
  });

  await t('errors: 401, 403 rate limit, 404 on close, 500', async () => {
    mock([['GET', 'https://api.github.com/user', () => json(401, { message: 'Bad credentials' })]]);
    assert.deepEqual(await I.test('github', cfg), { ok: false, error: 'GitHub refused the token. Check it and try again.' });
    mock([['GET', 'https://api.github.com/user', () => json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' })]]);
    assert.deepEqual(await I.test('github', cfg), { ok: false, error: 'GitHub is limiting requests right now. Try again in a minute.' });
    mock([['PATCH', 'https://api.github.com/repos/octo/app/issues/88', () => json(404, { message: 'Not Found' })]]);
    assert.deepEqual(await I.complete('github', cfg, { ext: 'github:1', extra: { repo: 'octo/app', number: 88 } }), { ok: false, error: "GitHub can't find octo/app#88, or the token can't change it." });
    mock([['GET', 'https://api.github.com/issues?filter=assigned&state=open&per_page=50', () => json(502, {})]]);
    await rejects(I.fetchTasks('github', cfg), 'GitHub is having trouble right now. Try again later.');
  });
}

async function sectionLinear() {
  head('3c. Linear (mocked)');
  const KEY = 'lin_api_SECRET0123456789';
  const cfg = { apiKey: KEY };
  const URL = 'https://api.linear.app/graphql';
  const H = { Authorization: KEY, Accept: 'application/json', 'Content-Type': 'application/json' };

  await t('test(): POST graphql viewer, raw key without Bearer', async () => {
    const m = mock([['POST', URL, () => json(200, { data: { viewer: { id: 'u1', name: 'Dana Lee', displayName: 'dana', email: 'dana@example.com' } } })]]);
    assert.deepEqual(await I.test('linear', cfg), { ok: true, who: 'Dana Lee' });
    m.done();
    assert.deepEqual(m.calls[0].headers, H);
    assert.match(m.calls[0].body.query, /viewer\s*\{[^}]*name/);
  });

  await t('fetchTasks(): assignedIssues with state filter, lowest-position completed state kept', async () => {
    const m = mock([['POST', URL, () => json(200, { data: { viewer: { assignedIssues: { nodes: [
      { id: '9b1d-issue-1', identifier: 'LIN-212', title: 'Ship onboarding', url: 'https://linear.app/acme/issue/LIN-212/ship-onboarding', state: { type: 'started' },
        team: { id: 'team-1', states: { nodes: [{ id: 'st-merged', name: 'Merged', position: 6 }, { id: 'st-done', name: 'Done', position: 4 }] } } },
      { id: '9b1d-issue-2', identifier: 'LIN-213', title: 'Leaked done one', url: 'https://linear.app/acme/issue/LIN-213', state: { type: 'completed' },
        team: { id: 'team-1', states: { nodes: [{ id: 'st-done', name: 'Done', position: 4 }] } } },
    ] } } } })]]);
    const list = await I.fetchTasks('linear', cfg);
    m.done();
    const q = m.calls[0].body.query.replace(/\s+/g, ' ');
    assert.ok(q.includes('assignedIssues(first: 50, filter: { state: { type: { nin: ["completed", "canceled"] } } })'), q);
    assert.ok(q.includes('states(filter: { type: { eq: "completed" } }) { nodes { id name position } }'), q);
    assert.deepEqual(m.calls[0].headers, H);
    assert.deepEqual(list, [{
      ext: 'linear:9b1d-issue-1', text: 'Ship onboarding', src: 'LIN-212', url: 'https://linear.app/acme/issue/LIN-212/ship-onboarding',
      extra: { id: '9b1d-issue-1', identifier: 'LIN-212', teamId: 'team-1', stateId: 'st-done' },
    }]);
  });

  await t('complete(): issueUpdate(id, input: { stateId })', async () => {
    const m = mock([['POST', URL, () => json(200, { data: { issueUpdate: { success: true } } })]]);
    const r = await I.complete('linear', cfg, { ext: 'linear:9b1d-issue-1', extra: { id: '9b1d-issue-1', identifier: 'LIN-212', stateId: 'st-done' } });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.equal(m.calls.length, 1);
    assert.match(m.calls[0].body.query, /issueUpdate\(id: \$id, input: \{ stateId: \$stateId \}\)\s*\{\s*success\s*\}/);
    assert.deepEqual(m.calls[0].body.variables, { id: '9b1d-issue-1', stateId: 'st-done' });
  });

  await t('complete(): without stateId looks up the team first', async () => {
    let n = 0;
    const m = mock([['POST', URL, (call) => {
      n += 1;
      if (n === 1) {
        assert.match(call.body.query, /issue\(id: \$id\)/);
        assert.deepEqual(call.body.variables, { id: 'iss-9' });
        return json(200, { data: { issue: { id: 'iss-9', team: { id: 't', states: { nodes: [{ id: 'b', position: 9 }, { id: 'a', position: 1 }] } } } } });
      }
      return json(200, { data: { issueUpdate: { success: true } } });
    }]]);
    assert.deepEqual(await I.complete('linear', cfg, { ext: 'linear:iss-9' }), { ok: true });
    m.done();
    assert.equal(m.calls.length, 2);
    assert.deepEqual(m.calls[1].body.variables, { id: 'iss-9', stateId: 'a' });
  });

  await t('GraphQL errors: auth (HTTP 400), rate limit, other message, success:false', async () => {
    mock([['POST', URL, () => json(400, { errors: [{ message: 'Authentication required, not authenticated', extensions: { type: 'authentication error', code: 'AUTHENTICATION_ERROR', userPresentableMessage: 'You need to authenticate to access this operation.' } }] })]]);
    assert.deepEqual(await I.test('linear', cfg), { ok: false, error: 'Linear refused the token. Check it and try again.' });
    mock([['POST', URL, () => json(400, { errors: [{ message: 'Rate limit exceeded', extensions: { code: 'RATELIMITED' } }] })]]);
    await rejects(I.fetchTasks('linear', cfg), 'Linear is limiting requests right now. Try again in a minute.');
    mock([['POST', URL, () => json(200, { data: null, errors: [{ message: 'Entity not found: Issue', extensions: { code: 'INVALID_INPUT', userPresentableMessage: 'Could not find referenced Issue.' } }] })]]);
    assert.deepEqual(await I.complete('linear', cfg, { ext: 'linear:x', extra: { id: 'x', stateId: 's' } }), { ok: false, error: 'Linear said: Could not find referenced Issue.' });
    mock([['POST', URL, () => json(200, { data: { issueUpdate: { success: false } } })]]);
    assert.deepEqual(await I.complete('linear', cfg, { ext: 'linear:x', extra: { id: 'x', identifier: 'LIN-9', stateId: 's' } }), { ok: false, error: "Linear didn't mark LIN-9 done." });
  });

  await t('OAuth tokens (lin_oauth_) are sent with Bearer', async () => {
    const m = mock([['POST', URL, () => json(200, { data: { viewer: { name: 'X' } } })]]);
    await I.test('linear', { apiKey: 'lin_oauth_abc' });
    assert.equal(m.calls[0].headers.Authorization, 'Bearer lin_oauth_abc');
  });
}

async function sectionNotion() {
  head('3d. Notion (mocked)');
  const DB = '1a2b3c4d5e6f40718293a4b5c6d7e8f9';
  const cfg = { token: TOK, database: `https://www.notion.so/acme/Tasks-${DB}?v=0123456789abcdef0123456789abcdef&pvs=4` };
  const H = { Authorization: `Bearer ${TOK}`, 'Notion-Version': '2022-06-28', Accept: 'application/json' };
  const statusProp = {
    id: 'stat', name: 'Status', type: 'status',
    status: {
      options: [
        { id: 'o-todo', name: 'Not started', color: 'default' },
        { id: 'o-doing', name: 'In progress', color: 'blue' },
        { id: 'o-shipped', name: 'Shipped', color: 'purple' },
        { id: 'o-done', name: 'Done', color: 'green' },
      ],
      groups: [
        { id: 'g1', name: 'To-do', color: 'gray', option_ids: ['o-todo'] },
        { id: 'g2', name: 'In progress', color: 'blue', option_ids: ['o-doing'] },
        { id: 'g3', name: 'Complete', color: 'green', option_ids: ['o-done', 'o-shipped'] },
      ],
    },
  };
  const dbCheckbox = { object: 'database', id: '1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9', title: [{ plain_text: 'Tasks' }], properties: {
    Due: { id: 'd', name: 'Due', type: 'date', date: {} },
    Name: { id: 'title', name: 'Name', type: 'title', title: {} },
    Done: { id: 'chk', name: 'Done', type: 'checkbox', checkbox: {} },
    Status: statusProp,
  } };
  const dbStatus = { ...dbCheckbox, properties: { Name: dbCheckbox.properties.Name, Status: statusProp } };
  const page = (id, title, props) => ({
    object: 'page', id, url: `https://www.notion.so/${title.replace(/\s+/g, '-')}-${id.replace(/-/g, '')}`, archived: false, in_trash: false,
    properties: { Name: { id: 'title', type: 'title', title: [{ type: 'text', plain_text: title.slice(0, 5) }, { type: 'text', plain_text: title.slice(5) }] }, ...props },
  });

  await t('test(): GET users/me + GET database', async () => {
    const m = mock([
      ['GET', 'https://api.notion.com/v1/users/me', () => json(200, { object: 'user', id: 'bot-1', type: 'bot', name: 'Vulqen sync', bot: {} })],
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbCheckbox)],
    ]);
    assert.deepEqual(await I.test('notion', cfg), { ok: true, who: 'Vulqen sync' });
    m.done();
    assert.deepEqual(m.seq(), ['GET https://api.notion.com/v1/users/me', `GET https://api.notion.com/v1/databases/${DB}`]);
    for (const c of m.calls) assert.deepEqual(c.headers, H);
  });

  await t('test(): database not shared (404), no done property, wrong doneProp', async () => {
    mock([
      ['GET', 'https://api.notion.com/v1/users/me', () => json(200, { name: 'Bot' })],
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(404, { object: 'error', status: 404, code: 'object_not_found', message: 'Could not find database' })],
    ]);
    assert.deepEqual(await I.test('notion', cfg), { ok: false, error: "Notion can't find that database. Share it with your integration (... > Connections) and check the link." });
    mock([
      ['GET', 'https://api.notion.com/v1/users/me', () => json(200, { name: 'Bot' })],
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, { properties: { Name: dbCheckbox.properties.Name } })],
    ]);
    assert.deepEqual(await I.test('notion', cfg), { ok: false, error: 'Add a checkbox or a status property to this Notion database so Vulqen can mark tasks done.' });
    mock([
      ['GET', 'https://api.notion.com/v1/users/me', () => json(200, { name: 'Bot' })],
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbCheckbox)],
    ]);
    assert.deepEqual(await I.test('notion', { ...cfg, doneProp: 'Due' }), { ok: false, error: '"Due" must be a checkbox, or a status with a Complete group.' });
    assert.deepEqual(await I.test('notion', { ...cfg, doneProp: 'Finished' }), { ok: false, error: 'The Notion database has no property named "Finished".' });
  });

  await t('fetchTasks(): checkbox mode, filter + paging, done/trashed pages skipped', async () => {
    let q = 0;
    const m = mock([
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbCheckbox)],
      ['POST', `https://api.notion.com/v1/databases/${DB}/query`, () => {
        q += 1;
        if (q === 1) return json(200, { object: 'list', results: [
          page('11111111-1111-4111-8111-111111111111', 'Draft the roadmap', { Done: { id: 'chk', type: 'checkbox', checkbox: false } }),
          page('22222222-2222-4222-8222-222222222222', 'Already ticked', { Done: { id: 'chk', type: 'checkbox', checkbox: true } }),
          { ...page('33333333-3333-4333-8333-333333333333', 'Trashed', { Done: { type: 'checkbox', checkbox: false } }), in_trash: true },
        ], has_more: true, next_cursor: 'cur-2' });
        return json(200, { object: 'list', results: [page('44444444-4444-4444-8444-444444444444', 'Review budget', { Done: { type: 'checkbox', checkbox: false } })], has_more: false, next_cursor: null });
      }],
    ]);
    const list = await I.fetchTasks('notion', cfg);
    m.done();
    assert.deepEqual(m.seq(), [`GET https://api.notion.com/v1/databases/${DB}`, `POST https://api.notion.com/v1/databases/${DB}/query`, `POST https://api.notion.com/v1/databases/${DB}/query`]);
    assert.deepEqual(m.calls[1].headers, { ...H, 'Content-Type': 'application/json' });
    assert.deepEqual(m.calls[1].body, { page_size: 50, filter: { property: 'Done', checkbox: { equals: false } }, sorts: [{ timestamp: 'last_edited_time', direction: 'descending' }] });
    assert.deepEqual(m.calls[2].body.start_cursor, 'cur-2');
    assert.deepEqual(list, [
      { ext: 'notion:11111111-1111-4111-8111-111111111111', text: 'Draft the roadmap', src: 'Notion', url: 'https://www.notion.so/Draft-the-roadmap-11111111111141118111111111111111', extra: { pageId: '11111111-1111-4111-8111-111111111111', mode: 'checkbox', prop: 'Done' } },
      { ext: 'notion:44444444-4444-4444-8444-444444444444', text: 'Review budget', src: 'Notion', url: 'https://www.notion.so/Review-budget-44444444444444448444444444444444', extra: { pageId: '44444444-4444-4444-8444-444444444444', mode: 'checkbox', prop: 'Done' } },
    ]);
  });

  await t('fetchTasks(): status mode excludes every Complete option', async () => {
    const m = mock([
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbStatus)],
      ['POST', `https://api.notion.com/v1/databases/${DB}/query`, () => json(200, { results: [
        page('55555555-5555-4555-8555-555555555555', 'Write tests', { Status: { id: 'stat', type: 'status', status: { id: 'o-doing', name: 'In progress', color: 'blue' } } }),
        page('66666666-6666-4666-8666-666666666666', 'Shipped thing', { Status: { id: 'stat', type: 'status', status: { id: 'o-shipped', name: 'Shipped', color: 'purple' } } }),
      ], has_more: false, next_cursor: null })],
    ]);
    const list = await I.fetchTasks('notion', { token: TOK, database: DB });
    m.done();
    assert.deepEqual(m.calls[1].body.filter, { and: [{ property: 'Status', status: { does_not_equal: 'Done' } }, { property: 'Status', status: { does_not_equal: 'Shipped' } }] });
    assert.deepEqual(list.map((x) => x.text), ['Write tests']);
    assert.deepEqual(list[0].extra, { pageId: '55555555-5555-4555-8555-555555555555', mode: 'status', prop: 'Status', option: { id: 'o-done', name: 'Done' } });
  });

  await t('fetchTasks(): doneProp picks the named property over the first checkbox', async () => {
    mock([
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbCheckbox)],
      ['POST', `https://api.notion.com/v1/databases/${DB}/query`, (call) => {
        assert.deepEqual(call.body.filter, { and: [{ property: 'Status', status: { does_not_equal: 'Done' } }, { property: 'Status', status: { does_not_equal: 'Shipped' } }] });
        return json(200, { results: [], has_more: false });
      }],
    ]);
    assert.deepEqual(await I.fetchTasks('notion', { ...cfg, doneProp: ' status ' }), []);
  });

  await t('complete(): PATCH page checkbox -> true', async () => {
    const m = mock([['PATCH', 'https://api.notion.com/v1/pages/11111111-1111-4111-8111-111111111111', () => json(200, { object: 'page', id: '11111111-1111-4111-8111-111111111111' })]]);
    const r = await I.complete('notion', cfg, { ext: 'notion:11111111-1111-4111-8111-111111111111', extra: { pageId: '11111111-1111-4111-8111-111111111111', mode: 'checkbox', prop: 'Done' } });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.deepEqual(m.calls[0].headers, { ...H, 'Content-Type': 'application/json' });
    assert.deepEqual(m.calls[0].body, { properties: { Done: { checkbox: true } } });
  });

  await t('complete(): status -> first option of the Complete group (schema read when extra lacks it)', async () => {
    const m = mock([
      ['GET', `https://api.notion.com/v1/databases/${DB}`, () => json(200, dbStatus)],
      ['PATCH', 'https://api.notion.com/v1/pages/55555555-5555-4555-8555-555555555555', () => json(200, { object: 'page' })],
    ]);
    const r = await I.complete('notion', cfg, { ext: 'notion:55555555-5555-4555-8555-555555555555' });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.deepEqual(m.seq(), [`GET https://api.notion.com/v1/databases/${DB}`, 'PATCH https://api.notion.com/v1/pages/55555555-5555-4555-8555-555555555555']);
    assert.deepEqual(m.calls[1].body, { properties: { Status: { status: { name: 'Done' } } } });
  });

  await t('errors: 401 on users/me, 400 on PATCH', async () => {
    mock([['GET', 'https://api.notion.com/v1/users/me', () => json(401, { object: 'error', status: 401, code: 'unauthorized', message: 'API token is invalid.' })]]);
    assert.deepEqual(await I.test('notion', cfg), { ok: false, error: 'Notion refused the token. Check it and try again.' });
    mock([['PATCH', /\/v1\/pages\//, () => json(400, { object: 'error', status: 400, code: 'validation_error', message: 'Done is not a property that exists.' })]]);
    assert.deepEqual(await I.complete('notion', cfg, { ext: 'notion:p1', extra: { pageId: 'p1', mode: 'checkbox', prop: 'Done' } }), { ok: false, error: 'Notion didn\'t accept the change to "Done". Check that property in the database.' });
  });
}

async function sectionJira() {
  head('3e. Jira (mocked)');
  const cfg = { site: '  https://acme.atlassian.net/  ', email: ' dana@example.com ', token: TOK };
  const SITE = 'https://acme.atlassian.net';
  const H = { Authorization: 'Basic ' + Buffer.from(`dana@example.com:${TOK}`).toString('base64'), Accept: 'application/json' };
  const JQL = encodeURIComponent(I.DEFAULT_JQL);
  const SEARCH = `${SITE}/rest/api/3/search/jql?jql=${JQL}&fields=summary,status&maxResults=50`;
  const issues = { isLast: true, issues: [
    { id: '10068', key: 'ABC-12', self: `${SITE}/rest/api/3/issue/10068`, fields: { summary: 'Fix the export button', status: { name: 'In Progress', statusCategory: { id: 4, key: 'indeterminate', name: 'In Progress' } } } },
    { id: '10070', key: 'ABC-14', fields: { summary: 'Closed already', status: { name: 'Done', statusCategory: { id: 3, key: 'done', name: 'Done' } } } },
    { id: '10071', key: 'OPS-3', fields: { summary: 'Rotate keys', status: { name: 'To Do', statusCategory: { id: 2, key: 'new', name: 'To Do' } } } },
  ] };

  await t('test(): GET /rest/api/3/myself with Basic auth', async () => {
    const m = mock([['GET', `${SITE}/rest/api/3/myself`, () => json(200, { accountId: '5b10a2844c20165700ede21g', displayName: 'Dana Lee', emailAddress: 'dana@example.com', active: true })]]);
    assert.deepEqual(await I.test('jira', cfg), { ok: true, who: 'Dana Lee' });
    m.done();
    assert.deepEqual(m.calls[0].headers, H);
  });

  await t('fetchTasks(): /search/jql with encoded default JQL, done issues skipped', async () => {
    const m = mock([['GET', SEARCH, () => json(200, issues)]]);
    const list = await I.fetchTasks('jira', cfg);
    m.done();
    assert.deepEqual(m.seq(), [`GET ${SEARCH}`]);
    assert.deepEqual(m.calls[0].headers, H);
    assert.deepEqual(list, [
      { ext: 'jira:10068', text: 'Fix the export button', src: 'ABC-12', url: `${SITE}/browse/ABC-12`, extra: { key: 'ABC-12', id: '10068' } },
      { ext: 'jira:10071', text: 'Rotate keys', src: 'OPS-3', url: `${SITE}/browse/OPS-3`, extra: { key: 'OPS-3', id: '10071' } },
    ]);
  });

  await t('fetchTasks(): custom JQL; falls back to /search on 410', async () => {
    const jql = 'project = ABC AND status != Done';
    const qs = `jql=${encodeURIComponent(jql)}&fields=summary,status&maxResults=50`;
    const m = mock([
      ['GET', `${SITE}/rest/api/3/search/jql?${qs}`, () => json(410, { errorMessages: ['Gone'] })],
      ['GET', `${SITE}/rest/api/3/search?${qs}`, () => json(200, { startAt: 0, maxResults: 50, total: 1, issues: [issues.issues[0]] })],
    ]);
    const list = await I.fetchTasks('jira', { ...cfg, jql: `  ${jql} ` });
    m.done();
    assert.equal(m.calls.length, 2);
    assert.deepEqual(list.map((x) => x.src), ['ABC-12']);
  });

  await t('complete(): GET transitions, POST the first one to a done category', async () => {
    const T = `${SITE}/rest/api/3/issue/ABC-12/transitions`;
    const m = mock([
      ['GET', T, () => json(200, { transitions: [
        { id: '11', name: 'To Do', isAvailable: true, to: { name: 'To Do', statusCategory: { key: 'new' } } },
        { id: '21', name: 'In Progress', isAvailable: true, to: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } },
        { id: '31', name: 'Done', isAvailable: true, to: { name: 'Done', statusCategory: { key: 'done' } } },
        { id: '41', name: 'Won\'t do', isAvailable: true, to: { name: 'Closed', statusCategory: { key: 'done' } } },
      ] })],
      ['POST', T, () => empty(204)],
    ]);
    const r = await I.complete('jira', cfg, { ext: 'jira:10068', extra: { key: 'ABC-12', id: '10068' } });
    assert.deepEqual(r, { ok: true });
    m.done();
    assert.deepEqual(m.seq(), [`GET ${T}`, `POST ${T}`]);
    assert.deepEqual(m.calls[1].headers, { ...H, 'Content-Type': 'application/json' });
    assert.deepEqual(m.calls[1].body, { transition: { id: '31' } });
  });

  await t('complete(): no done transition, screen fields required (400)', async () => {
    const T = `${SITE}/rest/api/3/issue/ABC-12/transitions`;
    let m = mock([['GET', T, () => json(200, { transitions: [{ id: '21', to: { statusCategory: { key: 'indeterminate' } } }] })]]);
    assert.deepEqual(await I.complete('jira', cfg, { ext: 'jira:10068', extra: { key: 'ABC-12' } }), { ok: false, error: 'Jira has no way to move ABC-12 to Done from its current status.' });
    assert.equal(m.calls.length, 1);
    m = mock([
      ['GET', T, () => json(200, { transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] })],
      ['POST', T, () => json(400, { errorMessages: [], errors: { resolution: 'Resolution is required.' } })],
    ]);
    assert.deepEqual(await I.complete('jira', cfg, { ext: 'jira:10068', extra: { key: 'ABC-12' } }), { ok: false, error: 'Jira needs more details to close ABC-12. Close it in Jira.' });
  });

  await t('errors: bad JQL (400), unknown site (404 on myself)', async () => {
    mock([['GET', SEARCH, () => json(400, { errorMessages: ["Error in the JQL Query: Expecting operator but got 'x'."] })]]);
    await rejects(I.fetchTasks('jira', cfg), "Jira didn't accept the JQL filter. Check it and try again.");
    mock([['GET', `${SITE}/rest/api/3/myself`, () => json(404, {})]]);
    assert.deepEqual(await I.test('jira', cfg), { ok: false, error: "Jira can't find that site or account. Check the address, like https://yourname.atlassian.net." });
  });
}

async function sectionCommonErrors() {
  head('3f. Error mapping for every provider (401, network, timeout, secrets)');
  const cfgs = {
    todoist: { token: TOK },
    github: { token: TOK },
    linear: { apiKey: TOK },
    notion: { token: TOK, database: '1a2b3c4d5e6f40718293a4b5c6d7e8f9' },
    jira: { site: 'acme.atlassian.net', email: 'dana@example.com', token: TOK },
  };
  const tasks = {
    todoist: { ext: 'todoist:1', extra: { id: '1', api: 'v1' } },
    github: { ext: 'github:1', extra: { repo: 'octo/app', number: 1 } },
    linear: { ext: 'linear:1', extra: { id: '1', stateId: 's' } },
    notion: { ext: 'notion:1', extra: { pageId: '1', mode: 'checkbox', prop: 'Done' } },
    jira: { ext: 'jira:1', extra: { key: 'ABC-1' } },
  };
  const ANY = /^https:\/\//;

  for (const p of I.PROVIDERS) {
    await t(`${p.name}: 401 -> "${p.name} refused the token..." on test, fetchTasks, complete`, async () => {
      mock([['GET', ANY, () => json(401, { message: `bad token ${TOK}` })], ['POST', ANY, () => json(401, {})], ['PATCH', ANY, () => json(401, {})]]);
      const msg = `${p.name} refused the token. Check it and try again.`;
      const a = await I.test(p.id, cfgs[p.id]);
      assert.deepEqual(a, { ok: false, error: msg });
      await rejects(I.fetchTasks(p.id, cfgs[p.id]), msg);
      assert.deepEqual(await I.complete(p.id, cfgs[p.id], tasks[p.id]), { ok: false, error: msg });
    });

    await t(`${p.name}: network failure -> "Can't reach ${p.name} right now."`, async () => {
      mock([['GET', ANY, netDown], ['POST', ANY, netDown], ['PATCH', ANY, netDown]]);
      const msg = `Can't reach ${p.name} right now.`;
      assert.deepEqual(await I.test(p.id, cfgs[p.id]), { ok: false, error: msg });
      const err = await rejects(I.fetchTasks(p.id, cfgs[p.id]), msg);
      assert.equal(err.code, 'VULQEN_INTEGRATION');
      assert.deepEqual(await I.complete(p.id, cfgs[p.id], tasks[p.id]), { ok: false, error: msg });
    });

    await t(`${p.name}: 500 and 429 mapped`, async () => {
      mock([['GET', ANY, () => json(503, {})], ['POST', ANY, () => json(503, {})]]);
      assert.deepEqual(await I.test(p.id, cfgs[p.id]), { ok: false, error: `${p.name} is having trouble right now. Try again later.` });
      mock([['GET', ANY, () => json(429, {})], ['POST', ANY, () => json(429, {})]]);
      assert.deepEqual(await I.test(p.id, cfgs[p.id]), { ok: false, error: `${p.name} is limiting requests right now. Try again in a minute.` });
    });
  }

  await t('timeout aborts the request and reads as unreachable', async () => {
    I._internal.settings.timeoutMs = 60;
    let aborted = false;
    mock([['GET', /todoist/, (call) => new Promise((_, reject) => {
      call.signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('This operation was aborted', 'AbortError')); });
    })]]);
    const t0 = Date.now();
    assert.deepEqual(await I.test('todoist', { token: TOK }), { ok: false, error: "Can't reach Todoist right now." });
    assert.ok(aborted, 'signal was aborted');
    assert.ok(Date.now() - t0 < 2000, 'returned quickly');
  });

  await t('15 s default timeout', () => {
    assert.equal(I._internal.settings.timeoutMs, 15000);
  });

  await t('secrets never appear in errors, even when echoed by the server', async () => {
    mock([['POST', 'https://api.linear.app/graphql', () => json(200, { errors: [{ message: `Invalid input for key ${TOK}`, extensions: { code: 'INVALID_INPUT' } }] })]]);
    const r = await I.complete('linear', { apiKey: TOK }, tasks.linear);
    assert.equal(r.ok, false);
    assertNoSecret(r.error, TOK);
    assert.match(r.error, /^Linear said: Invalid input for key \*\*\*\.$/);
  });
}

/* ================================================================== main */

(async () => {
  console.log(`integrations.js tests  (node ${process.version})`);
  await sectionShape();
  await sectionLive();
  await sectionTodoist();
  await sectionGithub();
  await sectionLinear();
  await sectionNotion();
  await sectionJira();
  await sectionCommonErrors();

  const bySection = new Map();
  for (const r of results) {
    const s = bySection.get(r.section) || { pass: 0, fail: 0, skip: 0 };
    if (r.skipped) s.skip += 1; else if (r.ok) s.pass += 1; else s.fail += 1;
    bySection.set(r.section, s);
  }
  console.log('\n== Summary');
  for (const [name, s] of bySection) console.log(`  ${s.fail ? 'FAIL' : 'ok  '}  ${name}: ${s.pass} passed${s.fail ? `, ${s.fail} failed` : ''}${s.skip ? `, ${s.skip} skipped` : ''}`);
  const failed = results.filter((r) => !r.ok);
  const passed = results.filter((r) => r.ok && !r.skipped).length;
  const skipped = results.filter((r) => r.skipped).length;
  console.log(`\n  ${failed.length ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed.length} failed${skipped ? `, ${skipped} skipped` : ''}`);
  process.exit(failed.length ? 1 : 0);
})();
