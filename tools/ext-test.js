#!/usr/bin/env node
// End-to-end test of the Vulqen browser extension (extension/) against a mock Vulqen app.
//
//   node tools/ext-test.js            Chromium from Playwright (Chrome for Testing)
//   node tools/ext-test.js --edge     Microsoft Edge (installed), same suite
//   node tools/ext-test.js --headed   show the browser window
//
// Playwright is loaded from NODE_PATH, the local node_modules, or the Omniroute folder.
// The extension is copied to a temp folder with config.js ports = [47839], so it never
// talks to a real Vulqen app (4782x).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const EXT_SRC = path.join(ROOT, 'extension');
const PORT = 47839;
const ARGS = process.argv.slice(2);
const EDGE = ARGS.includes('--edge');
const HEADED = ARGS.includes('--headed');
const SHOTS = process.env.EXT_TEST_SHOTS || '';

function loadPlaywright() {
  const bases = [
    ...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
    ROOT,
    path.join(os.homedir(), 'OneDrive', 'Desktop', 'CLAUDE', 'Omniroute'),
  ];
  for (const b of bases) {
    try {
      return require(require.resolve('playwright', { paths: [b] }));
    } catch {}
  }
  throw new Error('Playwright not found. Set NODE_PATH to a node_modules folder that contains playwright.');
}

// Edge: the installed browser. Chromium: EXT_TEST_CHROME, then Playwright's own build, then every
// Chromium found in %LOCALAPPDATA%\ms-playwright (newest first). The first one that starts wins.
async function launch(chromium, profile, opts) {
  if (EDGE) return chromium.launchPersistentContext(profile, { ...opts, channel: 'msedge' });
  const tries = [];
  if (process.env.EXT_TEST_CHROME) tries.push({ executablePath: process.env.EXT_TEST_CHROME });
  tries.push({ channel: 'chromium' });
  const store = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  try {
    fs.readdirSync(store)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .map((d) => path.join(store, d, 'chrome-win64', 'chrome.exe'))
      .filter((p) => fs.existsSync(p))
      .forEach((p) => tries.push({ executablePath: p }));
  } catch {}
  let lastErr;
  for (const t of tries) {
    try {
      const ctx = await chromium.launchPersistentContext(profile, { ...opts, ...t });
      console.log(`      browser: ${t.executablePath || t.channel} ${ctx.browser() ? ctx.browser().version() : ''}`);
      return ctx;
    } catch (e) {
      lastErr = e;
      console.log(`      could not start ${t.executablePath || t.channel}: ${String(e.message).split('\n')[0]}`);
    }
  }
  throw lastErr;
}

/* ---------------- mock Vulqen app ---------------- */

const mock = {
  state: {
    v: 1,
    app: 'Vulqen',
    version: '0.7.0-test',
    focus: { mode: 'repos', end: 0, dur: 0 },
    block: true,
    sites: [
      { key: 'youtube', domains: ['youtube.com', 'youtu.be'], host: null },
      { key: 'foo', domains: [], host: 'foo' },
    ],
    allow: ['music.youtube.com'],
    allowUntil: {},
    quiet: { on: true, domains: ['web.whatsapp.com', 'instagram.com'] },
  },
  log: [],
  rejected: [],
  server: null,
  sockets: new Set(),
};

function startMock() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const origin = req.headers.origin || '';
        let parsed = null;
        try { parsed = body ? JSON.parse(body) : null; } catch {}
        const entry = { method: req.method, path: req.url, origin, body: parsed, ct: req.headers['content-type'] || '', at: Date.now() };
        if (!origin.startsWith('chrome-extension://')) {
          mock.rejected.push(entry);
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          return res.end('forbidden');
        }
        mock.log.push(entry);
        const json = (obj) => {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(obj));
        };
        if (req.method === 'GET' && req.url === '/ext/state') return json(mock.state);
        if (req.method === 'POST' && req.url === '/ext/allow' && parsed && typeof parsed.key === 'string') {
          mock.state.allowUntil[parsed.key] = Date.now() + (Number(parsed.minutes) || 5) * 60000;
          return json(mock.state);
        }
        if (req.method === 'POST' && req.url === '/ext/chat') {
          res.writeHead(mock.chatFail ? 500 : 204);
          return res.end();
        }
        if (req.method === 'POST' && (req.url === '/ext/blocked' || req.url === '/ext/hello')) {
          res.writeHead(204);
          return res.end();
        }
        res.writeHead(404);
        res.end();
      });
    });
    server.on('connection', (s) => {
      mock.sockets.add(s);
      s.on('close', () => mock.sockets.delete(s));
    });
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => {
      mock.server = server;
      resolve();
    });
  });
}

function stopMock() {
  return new Promise((resolve) => {
    if (!mock.server) return resolve();
    mock.server.close(() => resolve());
    for (const s of mock.sockets) s.destroy();
    mock.server = null;
  });
}

function rawGet(headers) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/ext/state', headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
  });
}

/* ---------------- helpers ---------------- */

const results = [];
let failed = 0;
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 10000, every = 200) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch {}
    await sleep(every);
  }
  return last;
}

function setFocus(mode, minutes = 25) {
  const now = Date.now();
  mock.state.focus = mode === 'focus' ? { mode, end: now + minutes * 60000, dur: minutes * 60000 } : { mode, end: 0, dur: 0 };
}

const FAKE_HOSTS = new Set([
  'www.youtube.com', 'youtube.com', 'youtu.be', 'music.youtube.com', 'example.test',
  'www.foobar.test', 'web.whatsapp.com', 'www.instagram.com', 'instagram.com', 'chatgpt.com', 'claude.ai', 'chat.deepseek.com', 'grok.com',
]);

// A page shaped like ChatGPT in 2026: one block per turn (data-turn-key, data-talvt-turn-state), the question in
// data-user-message-bubble, the answer in data-chatgpt-assistant-response > data-response-body, no stop button needed.
function fakeChatGPT2026() {
  const turn = (key, state, q, a) => `<div data-turn-key="${key}"><div data-talvt-turn-state="${state}"><div data-conversation-role="user">You said:</div><div data-user-message-bubble="true">${q}</div><div data-conversation-role="assistant">ChatGPT said:</div><div data-chatgpt-assistant-response=""><div data-response-body="">${a}</div></div></div></div>`;
  return `<!doctype html><title>Physics notes</title><main id="thread">${turn('k-old', 'complete', 'An old question', 'An old answer')}</main>
<script>
  window.askNew = (q, key) => {
    const t = document.createElement('div'); t.setAttribute('data-turn-key', key);
    t.innerHTML = '<div data-talvt-turn-state="pending"><div data-conversation-role="user">You said:</div><div data-user-message-bubble="true"></div><div data-conversation-role="assistant">ChatGPT said:</div><div data-chatgpt-assistant-response=""><div data-response-body=""></div></div></div>';
    t.querySelector('[data-user-message-bubble]').textContent = q;
    document.getElementById('thread').append(t); window.cur = t;
  };
  window.streamNew = (x) => { const st = cur.querySelector('[data-talvt-turn-state]'); st.setAttribute('data-talvt-turn-state', 'streaming'); cur.querySelector('[data-response-body]').textContent += x; };
  window.endNew = () => { cur.querySelector('[data-talvt-turn-state]').setAttribute('data-talvt-turn-state', 'complete'); };
</script>`;
}


// claude.ai, chat.deepseek.com, grok.com: a composer, the conversation in <main>; a stop button while answering
// (label per site; DeepSeek here has none, so only the growing conversation tells).
function fakeChatSite(host, pathname) {
  const stopLabel = host === 'claude.ai' ? 'Stop response' : host === 'grok.com' ? 'Stop model response' : '';
  const name = host === 'claude.ai' ? 'Claude' : host === 'grok.com' ? 'Grok' : 'DeepSeek';
  return `<!doctype html><title>${name}</title><main id="thread"><p>An old question</p><p>An old answer</p></main>
<textarea id="box"></textarea><button id="send" aria-label="Send message">Send</button>
<script>
  window.sendMsg = (q) => { const b = document.getElementById('box'); b.value = q; b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); const p = document.createElement('p'); p.textContent = q; document.getElementById('thread').append(p); };
  window.startAns = () => { window.cur = document.createElement('p'); document.getElementById('thread').append(cur); ${stopLabel ? "const s = document.createElement('button'); s.id = 'stop'; s.setAttribute('aria-label', '" + stopLabel + "'); s.textContent = '■'; document.body.append(s);" : ''} };
  window.streamAns = (x) => { cur.textContent += x; };
  window.endAns = (t) => { const s = document.getElementById('stop'); if (s) s.remove(); if (t) document.title = t + (${JSON.stringify(name)} === 'DeepSeek' ? '' : ' - ' + ${JSON.stringify(name)}); };
</script>`;
}

// A page shaped like the older ChatGPT: messages carry data-message-author-role, a stop button shows while it answers.
function fakeChatGPT(pathname) {
  if (pathname.startsWith('/c/newui')) return fakeChatGPT2026();
  const history = /^\/c\//.test(pathname)
    ? '<div data-message-author-role="user">An old question</div><div data-message-author-role="assistant">An old answer</div>'
    : '';
  return `<!doctype html><title>${history ? 'Old chat' : 'ChatGPT'}</title><main id="thread">${history}</main>
<script>
  const T = () => document.getElementById('thread');
  window.ask = (q) => { const u = document.createElement('div'); u.setAttribute('data-message-author-role', 'user'); u.textContent = q; T().append(u); };
  window.startAnswer = (stop = true) => {
    if (stop) { const b = document.createElement('button'); b.setAttribute('data-testid', 'stop-button'); b.id = 'stop'; document.body.append(b); }
    const a = document.createElement('div'); a.setAttribute('data-message-author-role', 'assistant'); a.id = 'cur'; T().append(a);
  };
  window.stream = (t) => { document.getElementById('cur').textContent += t; };
  window.endAnswer = (title) => { const b = document.getElementById('stop'); if (b) b.remove(); document.getElementById('cur').removeAttribute('id'); if (title) document.title = title; };
</script>`;
}

let tmp = '';
async function main() {
  const { chromium } = loadPlaywright();

  // Extension copy with the test port only.
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vulqen-ext-test-'));
  const extDir = path.join(tmp, 'ext');
  fs.cpSync(EXT_SRC, extDir, { recursive: true });
  fs.writeFileSync(path.join(extDir, 'config.js'), `export const PORTS = [${PORT}];\n`);
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));

  await startMock();

  // 0. Origin check of the mock (same rule as the app).
  check('mock rejects a request without Origin', (await rawGet({})) === 403);
  check('mock rejects a web Origin', (await rawGet({ Origin: 'https://evil.example' })) === 403);
  check('mock accepts a chrome-extension Origin', (await rawGet({ Origin: 'chrome-extension://abc' })) === 200);
  mock.log.length = 0;
  mock.rejected.length = 0;

  const context = await launch(chromium, path.join(tmp, 'profile'), {
    headless: !HEADED,
    viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-first-run'],
  });

  context.setDefaultTimeout(8000);
  const pageErrors = [];
  const watchPage = (p) => {
    p.on('pageerror', (e) => pageErrors.push(`${p.url()}: ${e.message}`));
    p.on('console', (msg) => {
      if (msg.type() === 'error' && p.url().startsWith('chrome-extension://')) pageErrors.push(`${p.url()}: ${msg.text()}`);
    });
  };
  context.on('page', watchPage);
  context.pages().forEach(watchPage);

  // Fake every web site the test visits; nothing reaches the real network.
  await context.route(
    (url) => (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname !== '127.0.0.1',
    (route) => {
      const u = new URL(route.request().url());
      if (!FAKE_HOSTS.has(u.hostname)) return route.abort();
      if (u.hostname === 'chatgpt.com') return route.fulfill({ status: 200, contentType: 'text/html', body: fakeChatGPT(u.pathname) });
      if (['claude.ai', 'chat.deepseek.com', 'grok.com'].includes(u.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: fakeChatSite(u.hostname, u.pathname) });
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><title>FAKE ${u.hostname}</title><h1 id="fake">${u.hostname}${u.pathname}</h1>`,
      });
    }
  );

  try {
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
    const extId = sw.url().split('/')[2];
    const swErrors = [];
    if (typeof sw.on === 'function') sw.on('console', (msg) => msg.type() === 'error' && swErrors.push(msg.text()));
    check('extension loads, service worker runs', /^[a-p]{32}$/.test(extId), extId);
    const BLOCKED = `chrome-extension://${extId}/blocked.html`;
    const getSw = async () => context.serviceWorkers().find((w) => w.url().includes(extId)) || sw;
    const rules = async () => (await getSw()).evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
    const notif = async (url) =>
      (await getSw()).evaluate(
        (u) => new Promise((r) => chrome.contentSettings.notifications.get({ primaryUrl: u }, (d) => r(d && d.setting))),
        url
      );

    // 1. Connection and hello
    const hello = await waitFor(() => mock.log.find((e) => e.path === '/ext/hello'), 15000);
    const stateReq = mock.log.find((e) => e.path === '/ext/state');
    check('GET /ext/state sent with the extension Origin', !!stateReq && stateReq.origin === `chrome-extension://${extId}`, stateReq && stateReq.origin);
    check(
      'POST /ext/hello { version, browser } as JSON',
      !!hello && hello.body && hello.body.version === manifest.version && hello.body.browser === (EDGE ? 'edge' : 'chrome') && hello.ct.startsWith('application/json'),
      hello && JSON.stringify(hello.body)
    );

    // 2. No focus: the site loads
    const pA = await context.newPage();
    await pA.goto('https://www.youtube.com/');
    check('no focus: youtube.com loads', pA.url() === 'https://www.youtube.com/' && (await pA.title()) === 'FAKE www.youtube.com', pA.url());

    // 3. A web page cannot talk to the app
    await pA.goto('https://example.test/');
    const before = mock.rejected.length;
    const pageFetch = await pA.evaluate(async (port) => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/ext/state`);
        return { status: r.status, text: (await r.text()).slice(0, 40) };
      } catch (e) {
        return { error: String(e) };
      }
    }, PORT);
    await sleep(300);
    const webRejected = mock.rejected.slice(before).find((e) => e.origin === 'https://example.test');
    check(
      'plain fetch from a web page is rejected',
      !pageFetch.status || pageFetch.status === 403,
      webRejected ? 'app answered 403 to Origin https://example.test' : `browser stopped it: ${pageFetch.error || pageFetch.status}`
    );

    // 4. Focus starts: rules, quiet, open tabs swept
    const pOpen = await context.newPage();
    await pOpen.goto('https://www.youtube.com/watch?v=open');
    setFocus('focus', 25);
    const r1 = await waitFor(async () => ((await rules()).length === 2 ? await rules() : null), 12000);
    check('focus on: 2 redirect rules', !!r1, r1 ? r1.map((r) => r.condition.requestDomains || r.condition.regexFilter).join(' | ') : 'none');
    check(
      'rules exclude allow domains and only touch main_frame',
      !!r1 && r1.every((r) => (r.condition.excludedRequestDomains || []).includes('music.youtube.com') && r.condition.resourceTypes.join() === 'main_frame')
    );
    const swept = await waitFor(() => pOpen.url().startsWith(BLOCKED) && pOpen.url(), 8000);
    check(
      'tab already open on youtube is sent to blocked.html',
      !!swept && swept.includes('key=youtube') && swept.includes('s=1') && swept.includes('u=' + encodeURIComponent('https://www.youtube.com/watch?v=open')),
      swept || pOpen.url()
    );
    await pOpen.close();

    // 5. New navigation is redirected by the rule (no s=1 = network redirect, not the tab sweep)
    mock.log.length = 0;
    const original = 'https://www.youtube.com/watch?v=abc&t=10';
    try { await pA.goto(original); } catch (e) { console.log('   goto threw:', e.message.split('\n')[0]); }
    await waitFor(() => pA.url().startsWith(BLOCKED), 5000);
    await pA.waitForLoadState('domcontentloaded');
    await sleep(800);
    const urlA = pA.url();
    check('focus on: youtube ends on blocked.html (redirect rule)', urlA === `${BLOCKED}?key=youtube&u=${encodeURIComponent(original)}`, urlA);
    const title = await pA.textContent('#title').catch(() => '');
    const site = await pA.textContent('#site').catch(() => '');
    const mins = await pA.textContent('#mins').catch(() => '');
    const openLabel = await pA.textContent('#openLabel').catch(() => '');
    const openDisabled = await pA.isDisabled('#open').catch(() => false);
    check("blocked page: \"You're in a focus\", site, minutes left", title === "You're in a focus" && site === 'youtube.com' && (mins === '25' || mins === '24'), `${title} / ${site} / ${mins}`);
    check('blocked page: "Open anyway" disabled with a countdown', openDisabled && /^Open anyway in \d+ s$/.test(openLabel), openLabel);
    const blockedReq = await waitFor(() => mock.log.find((e) => e.path === '/ext/blocked'), 4000);
    check('POST /ext/blocked { key, url } once', !!blockedReq && blockedReq.body.key === 'youtube' && blockedReq.body.url === original && mock.log.filter((e) => e.path === '/ext/blocked').length === 1, blockedReq && JSON.stringify(blockedReq.body));
    if (SHOTS) await pA.screenshot({ path: path.join(SHOTS, 'blocked.png') });

    // 6. Other domains of the list, keyword site, allow domain
    const pB = await context.newPage();
    await pB.goto('https://youtu.be/xyz').catch(() => {});
    await waitFor(() => pB.url().startsWith(BLOCKED), 4000);
    check('youtu.be is blocked too', pB.url().startsWith(`${BLOCKED}?key=youtube&u=`), pB.url());
    await pB.goto('https://www.foobar.test/page?q=1').catch(() => {});
    await waitFor(() => pB.url().startsWith(BLOCKED), 4000);
    check('keyword site (host contains "foo") is blocked', pB.url().startsWith(`${BLOCKED}?key=foo&u=`), pB.url());
    await pB.goto('https://music.youtube.com/').catch(() => {});
    await sleep(500);
    check('allow domain music.youtube.com is never blocked', pB.url() === 'https://music.youtube.com/', pB.url());
    await pB.goto('https://example.test/other').catch(() => {});
    check('unrelated site loads', pB.url() === 'https://example.test/other', pB.url());

    // 7. Quiet
    const q1 = await waitFor(async () => ((await notif('https://web.whatsapp.com/')) === 'block' ? 'block' : null), 6000);
    const q2 = await notif('https://www.instagram.com/');
    const q3 = await notif('https://instagram.com/');
    const q4 = await notif('https://example.test/');
    check('quiet on: notifications blocked for quiet domains', q1 === 'block' && q2 === 'block' && q3 === 'block', `${q1} ${q2} ${q3}`);
    check('quiet leaves other sites alone', q4 !== 'block', q4);

    // 8. Popup during a focus
    const pop = await context.newPage();
    await pop.setViewportSize({ width: 360, height: 420 });
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await waitFor(async () => (await pop.textContent('#statusText')) === 'Connected to Vulqen', 5000);
    const popText = (await pop.textContent('body')).replace(/\s+/g, ' ');
    check('popup: connected, time left, sites, quiet', /Connected to Vulqen/.test(popText) && /2\d min left/.test(popText) && /2 sites/.test(popText) && /On: 2 sites muted/.test(popText), popText.trim().slice(0, 160));
    if (SHOTS) await pop.screenshot({ path: path.join(SHOTS, 'popup.png') });

    // 9. "Open anyway" after 10 s
    const early = await pA.isDisabled('#open');
    await pA.waitForSelector('#open:not([disabled])', { timeout: 12000 });
    mock.log.length = 0;
    await pA.click('#open');
    await waitFor(() => pA.url() === original, 6000);
    const allowReq = mock.log.find((e) => e.path === '/ext/allow');
    check('"Open anyway" waits, then POST /ext/allow { key, minutes: 5 }', early && !!allowReq && allowReq.body.key === 'youtube' && allowReq.body.minutes === 5 && allowReq.ct.startsWith('application/json'), allowReq && JSON.stringify(allowReq.body));
    check('"Open anyway" goes to the original URL', pA.url() === original && (await pA.title()) === 'FAKE www.youtube.com', pA.url());
    const r2 = await rules();
    check('allowed key has no rule while allowUntil > now', r2.length === 1 && !r2.some((r) => (r.condition.requestDomains || []).includes('youtube.com')), `${r2.length} rule(s)`);
    const pC = await context.newPage();
    await pC.goto('https://www.youtube.com/feed').catch(() => {});
    check('allowed site opens in a new tab too', pC.url() === 'https://www.youtube.com/feed', pC.url());
    await pC.close();

    // 10. "Back to work" goes back in history
    const pD = await context.newPage();
    await pD.goto('https://example.test/start');
    await pD.goto('https://www.foobar.test/x').catch(() => {});
    await waitFor(() => pD.url().startsWith(BLOCKED), 4000);
    await pD.waitForSelector('#back');
    await pD.click('#back');
    await waitFor(() => pD.url() === 'https://example.test/start', 5000);
    check('"Back to work" goes back to the previous page', pD.url() === 'https://example.test/start', pD.url());

    // 11. Allowance expires: rule comes back, open youtube tab sent back to the friction page
    mock.state.allowUntil.youtube = Date.now() - 1000;
    const r3 = await waitFor(async () => ((await rules()).length === 2 ? true : null), 12000);
    check('allowance expired: youtube rule re-added', !!r3);
    const swept2 = await waitFor(() => pA.url().startsWith(BLOCKED) && pA.url(), 6000);
    check('allowance expired: the open youtube tab goes back to blocked.html', !!swept2 && swept2.includes('s=1'), swept2 || pA.url());
    await pA.waitForSelector('#back');
    await pA.click('#back');
    await waitFor(() => pA.url() === 'https://example.test/', 5000);
    check('"Back to work" from a swept tab skips the blocked site', pA.url() === 'https://example.test/', pA.url());

    // 12. Focus ends: rules removed, quiet cleared
    setFocus('pause');
    const r4 = await waitFor(async () => ((await rules()).length === 0 ? true : null), 12000);
    check('focus ends: all rules removed', !!r4);
    const q5 = await waitFor(async () => ((await notif('https://web.whatsapp.com/')) !== 'block' ? (await notif('https://web.whatsapp.com/')) : null), 6000);
    check('focus ends: quiet cleared', !!q5 && q5 !== 'block', q5);
    await pB.goto('https://www.youtube.com/').catch(() => {});
    check('focus ends: youtube loads again', pB.url() === 'https://www.youtube.com/', pB.url());

    // 13. App disappears during a focus: everything off after ~15 s
    setFocus('focus', 25);
    await waitFor(async () => ((await rules()).length === 2 ? true : null), 12000);
    await waitFor(async () => ((await notif('https://web.whatsapp.com/')) === 'block' ? true : null), 6000);
    const tDown = Date.now();
    await stopMock();
    const r5 = await waitFor(async () => ((await rules()).length === 0 ? true : null), 45000, 500);
    const tOff = (Date.now() - tDown) / 1000;
    check('app unreachable: rules removed after the timeout', !!r5 && tOff >= 14, `${tOff.toFixed(1)} s`);
    const q6 = await notif('https://web.whatsapp.com/');
    check('app unreachable: quiet cleared', q6 !== 'block', q6);
    await pop.reload();
    await waitFor(async () => (await pop.textContent('#statusText')) === "Vulqen isn't running on this PC", 8000);
    check('popup: "Vulqen isn\'t running on this PC"', (await pop.textContent('#statusText')) === "Vulqen isn't running on this PC");
    if (SHOTS) await pop.screenshot({ path: path.join(SHOTS, 'popup-off.png') });

    // 14. App comes back: reconnects and says hello again
    mock.log.length = 0;
    await startMock();
    const hello2 = await waitFor(() => mock.log.find((e) => e.path === '/ext/hello'), 40000, 500);
    check('app back: reconnects and sends /ext/hello', !!hello2);
    const r6 = await waitFor(async () => ((await rules()).length === 2 ? true : null), 10000);
    check('app back during a focus: rules restored', !!r6);

    // 14b. Music: the linked YouTube playlist and YouTube Music stay open during a focus
    mock.state.allowLists = ['PLmusic123'];
    const rm = await waitFor(async () => ((await rules()).length === 3 ? await rules() : null), 12000);
    check('music: an allow rule for the linked YouTube playlist', !!rm && rm.some((r) => r.action.type === 'allow' && r.condition.urlFilter === 'list=PLmusic123'), rm ? rm.length + ' rules' : 'none');
    const pM = await context.newPage();
    await pM.goto('https://www.youtube.com/watch?v=abc&list=PLmusic123').catch(() => {});
    await sleep(800);
    check('music: the linked YouTube playlist opens during a focus', pM.url().startsWith('https://www.youtube.com/watch'), pM.url());
    await pM.goto('https://music.youtube.com/watch?v=zz').catch(() => {});
    await sleep(800);
    check('music: YouTube Music opens during a focus', pM.url().startsWith('https://music.youtube.com/'), pM.url());
    await pM.goto('https://www.youtube.com/watch?v=other').catch(() => {});
    await waitFor(() => pM.url().startsWith(BLOCKED), 5000);
    check('music: other YouTube videos are still blocked', pM.url().startsWith(BLOCKED), pM.url());
    await pM.close();
    mock.state.allowLists = [];
    await waitFor(async () => ((await rules()).length === 2 ? true : null), 12000);

    // 15. ChatGPT: the end of an answer is reported with the chat's title; chat history is not
    const chats = () => mock.log.filter((e) => e.path === '/ext/chat').flatMap((e) => (e.body && e.body.items) || []);
    mock.log.length = 0;
    const pE = await context.newPage();
    await pE.goto('https://chatgpt.com/c/abc123def');
    await sleep(4000);
    check('ChatGPT: an opened chat\'s history is not reported', chats().length === 0, `${chats().length} item(s)`);
    await pE.evaluate(() => { ask('How do closures work?'); startAnswer(); stream('A closure keeps '); });
    const run1 = await waitFor(() => chats().find((x) => x.state === 'run'), 6000);
    check('ChatGPT: "answering" reported when a question is sent', !!run1 && run1.conv === 'abc123def' && run1.q === 'How do closures work?', JSON.stringify(run1 || {}).slice(0, 160));
    await pE.evaluate(async () => { for (const t of ['the variables ', 'of the function ', 'that made it.']) { stream(t); await new Promise((r) => setTimeout(r, 300)); } endAnswer('Closures in JS'); });
    const done1 = await waitFor(() => chats().find((x) => x.state === 'done'), 8000);
    check('ChatGPT: the end of an answer is reported with the chat title, never the answer', !!done1 && done1.conv === 'abc123def' && done1.q === 'How do closures work?' && !done1.a && done1.title === 'Closures in JS' && done1.url === 'https://chatgpt.com/c/abc123def', JSON.stringify(done1 || {}).slice(0, 220));

    mock.log.length = 0;
    const pF = await context.newPage();
    await pF.goto('https://chatgpt.com/');
    await sleep(3200);
    await pF.evaluate(() => { ask('Name a prime'); startAnswer(); stream('7'); });
    const run2 = await waitFor(() => chats().find((x) => x.state === 'run'), 6000);
    await pF.evaluate(async () => { history.pushState({}, '', '/c/new456xyz'); stream(' is prime.'); await new Promise((r) => setTimeout(r, 300)); endAnswer('Primes'); });
    const done2 = await waitFor(() => chats().find((x) => x.state === 'done'), 8000);
    check('ChatGPT: a new chat keeps one conversation when it gets its address', !!run2 && /^tab-/.test(run2.conv) && !!done2 && done2.conv === 'new456xyz' && done2.prev === run2.conv, `${run2 && run2.conv} -> ${done2 && done2.conv} prev ${done2 && done2.prev}`);

    mock.log.length = 0;
    await pF.evaluate(async () => { ask('Without a stop button?'); startAnswer(false); for (const t of ['Still ', 'caught.']) { stream(t); await new Promise((r) => setTimeout(r, 400)); } });
    const done3 = await waitFor(() => chats().find((x) => x.state === 'done' && x.q === 'Without a stop button?'), 10000);
    check('ChatGPT: caught even if the stop button changes (text stops moving)', !!done3 && !done3.a, JSON.stringify(done3 || {}).slice(0, 160));

    mock.log.length = 0;
    const pG = await context.newPage();
    await pG.goto('https://chatgpt.com/c/newui789');
    await sleep(4000);
    check('ChatGPT 2026 layout: an opened chat\'s history is not reported', chats().length === 0, `${chats().length} item(s)`);
    await pG.evaluate(async () => { askNew('What is a wave?', 'k-new-1'); await new Promise((r) => setTimeout(r, 600)); streamNew('A wave carries energy '); });
    const run4 = await waitFor(() => chats().find((x) => x.state === 'run'), 6000);
    await pG.evaluate(async () => { for (const t of ['without carrying ', 'matter.']) { streamNew(t); await new Promise((r) => setTimeout(r, 300)); } endNew(); });
    const done4 = await waitFor(() => chats().find((x) => x.state === 'done'), 8000);
    check('ChatGPT 2026 layout: the end of the answer is seen, the answer is not sent', !!run4 && run4.q === 'What is a wave?' && !!done4 && done4.conv === 'newui789' && done4.q === 'What is a wave?' && !done4.a, JSON.stringify(done4 || run4 || {}).slice(0, 200));
    await pG.close();


    // 15b. Claude, DeepSeek, Grok in the browser: answering, then done with the chat's title and address
    for (const [url, site, conv, ttl] of [['https://claude.ai/chat/0b1c2d3e-aaaa-bbbb', 'claudeai', '0b1c2d3e-aaaa-bbbb', 'Tide tables'], ['https://chat.deepseek.com/a/chat/s/ds123456', 'deepseek', 'ds123456', 'Tide tables'], ['https://grok.com/c/gk987654', 'grok', 'gk987654', 'Tide tables']]) {
      mock.log.length = 0;
      const pS = await context.newPage();
      await pS.goto(url);
      await sleep(3500);
      const hist = chats().length;
      await pS.evaluate(async () => { sendMsg('Explain tides'); await new Promise((r) => setTimeout(r, 700)); startAns(); for (const t of ['The moon ', 'pulls ', 'the sea.']) { streamAns(t); await new Promise((r) => setTimeout(r, 500)); } });
      const r = await waitFor(() => chats().find((x) => x.state === 'run' && x.site === site), 6000);
      await pS.evaluate(() => endAns('Tide tables'));
      const d = await waitFor(() => chats().find((x) => x.state === 'done' && x.site === site), 10000);
      check(site + ': history ignored, answering then done with title and address', hist === 0 && !!r && !!d && d.conv === conv && d.title === ttl && d.url === url && !d.a && !d.q, JSON.stringify(d || r || {}).slice(0, 200));
      await pS.close();
    }

    // 16. Vulqen can't take it right now: the answer waits in the extension, then arrives
    mock.log.length = 0;
    mock.chatFail = true;
    await pE.evaluate(async () => { ask('Kept for later?'); startAnswer(); stream('Yes, '); await new Promise((r) => setTimeout(r, 300)); stream('kept.'); endAnswer(); });
    await waitFor(() => mock.log.find((e) => e.path === '/ext/chat' && e.body && e.body.items && e.body.items.some((x) => x.state === 'done')), 8000);
    mock.chatFail = false;
    mock.log.length = 0;
    const late = await waitFor(() => chats().find((x) => x.q === 'Kept for later?' && x.state === 'done'), 20000, 300);
    check('ChatGPT: an answer Vulqen missed is sent again later', !!late && !late.a, JSON.stringify(late || {}).slice(0, 160));
    if (SHOTS) await pE.screenshot({ path: path.join(SHOTS, 'chatgpt-mock.png') });
    await pE.close(); await pF.close();

    const preflights = [...mock.log, ...mock.rejected].filter((e) => e.method === 'OPTIONS');
    check('no CORS preflight needed (app does not have to answer OPTIONS)', preflights.length === 0, `${preflights.length} OPTIONS`);
    check('no errors on extension pages', pageErrors.length === 0 && swErrors.length === 0, [...pageErrors, ...swErrors].slice(0, 3).join(' | '));
  } finally {
    await context.close().catch(() => {});
    await stopMock();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }

  console.log(`\n${results.length - failed}/${results.length} checks passed${EDGE ? ' (Edge)' : ''}`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (e) => {
  console.error(e);
  await stopMock();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit(1);
});
