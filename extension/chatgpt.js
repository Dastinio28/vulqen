// Vulqen extension, on chatgpt.com: tells the Vulqen app when ChatGPT starts and finishes an answer in this tab.
// It sends only the chat's title (and the first words of the last question, to name a chat that has no title yet)
// to the extension, which passes them to the Vulqen app on this PC (127.0.0.1). Answers are watched, never sent.
// Two page layouts are understood: the 2026 one (turns with data-turn-key and data-talvt-turn-state, the question in
// data-user-message-bubble, the answer in data-chatgpt-assistant-response) and the older one (data-message-author-role).
(() => {
  'use strict';
  if (window.__vulqenChat) return;
  window.__vulqenChat = true;

  const Q_SEL = '[data-user-message-bubble], [data-message-author-role="user"]';
  const A_SEL = '[data-chatgpt-assistant-response], [data-message-author-role="assistant"]';
  const STOP = 'button[data-testid="stop-button"], button[aria-label^="Stop"], button[aria-label^="Arrêter"], button[aria-label^="Detener"], button[aria-label^="Stopp"], button[aria-label^="Interrompi"], button[aria-label^="Parar"]';
  const TURN_STATE = '[data-talvt-turn-state]';
  const FINAL = /^(complete|completed|done|error|failed|cancell?ed|stopped|interrupted|aborted|incomplete)$/i;
  const Q_MAX = 200, SETTLE_MS = 2500, STABLE_MS = 2500, LATE_MS = 5 * 60000, OLD_TURN_MS = 6000, WAIT_ANSWER_MS = 3 * 60000;

  const tempId = 'tab-' + Math.random().toString(36).slice(2, 12);
  const seen = new Set();                 // questions already on the page (history, or already reported)
  let busy = false, sawGen = false, runId = null, settleUntil = Date.now() + SETTLE_MS, path = location.pathname;
  let lastText = '', lastChange = 0, cand = null, doneAt = 0, doneText = '', doneKey = '';

  const convId = () => { const m = location.pathname.match(/\/c\/([\w-]{6,80})/); return m ? m[1] : null; };
  const lastEl = (sel) => { const l = document.querySelectorAll(sel); return l.length ? l[l.length - 1] : null; };
  const clean = (s) => String(s || '').replace(/\n{3,}/g, '\n\n').trim();
  const qText = (el) => clean(el && (el.innerText || el.textContent));
  function aText(el) {
    if (!el) return '';
    const bodies = el.querySelectorAll('[data-response-body]');
    if (bodies.length) return clean([...bodies].map((b) => b.innerText || b.textContent).join('\n\n'));
    return clean(el.innerText || el.textContent);
  }
  function keyOf(el) {
    if (!el) return '';
    const t = el.closest('[data-turn-key]') || el.closest('[data-message-id]');
    if (t) return t.getAttribute('data-turn-key') || t.getAttribute('data-message-id');
    return 'q:' + qText(el).slice(0, 160);
  }
  const after = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
  // the answer that belongs to the last question on the page, if it is there yet
  function answerFor(q) { const a = lastEl(A_SEL); return a && (!q || after(q, a)) ? a : null; }
  function generating() {
    if (document.querySelector(STOP)) return true;
    for (const e of document.querySelectorAll(TURN_STATE)) if (!FINAL.test(e.getAttribute('data-talvt-turn-state') || 'complete')) return true;
    return false;
  }

  function send(state, q, a) {
    const id = convId();
    const item = {
      site: 'chatgpt', conv: id || runId || tempId, state,
      q: qText(q).slice(0, Q_MAX),
      title: String(document.title || '').slice(0, 200),
      url: id ? location.origin + location.pathname : '',
      seen: state === 'done' && document.visibilityState === 'visible' && document.hasFocus(),
    };
    if (state === 'run') runId = item.conv;
    else if (id && runId && runId !== id) item.prev = runId;     // a new chat got its address while ChatGPT was answering
    try {
      const p = chrome.runtime.sendMessage({ type: 'chat', item });
      if (p && p.catch) p.catch(() => {});
    } catch {}                                                    // extension reloaded: this page keeps working, it just stops reporting
  }

  function check() {
    const now = Date.now();
    if (location.pathname !== path) {
      path = location.pathname;
      if (!busy) { seen.clear(); cand = null; doneAt = 0; settleUntil = now + SETTLE_MS; }   // another chat opened: its history isn't news
    }
    const qs = document.querySelectorAll(Q_SEL), q = qs.length ? qs[qs.length - 1] : null, a = answerFor(q), at = aText(a), g = generating();
    if (at !== lastText) { lastText = at; lastChange = now; }
    if (now < settleUntil) { qs.forEach((e) => seen.add(keyOf(e))); return; }

    if (!busy) {
      for (let i = 0; i < qs.length - 1; i++) seen.add(keyOf(qs[i]));
      const k = keyOf(q);
      if (q && !seen.has(k)) { seen.add(k); cand = { k, at: now, text: at, had: !!a }; }
      let start = g;
      if (!start && cand) {
        if (at && at !== cand.text) start = true;                                   // an answer is being written under a new question
        else if ((cand.had || a) && now - cand.at > OLD_TURN_MS) cand = null;       // an old turn scrolled into view
        else if (!a && now - cand.at > WAIT_ANSWER_MS) cand = null;
      }
      if (start) {
        busy = true; sawGen = g; cand = null; doneAt = 0;
        send('run', q, null);
        return;
      }
      if (doneAt && now - doneAt < LATE_MS && keyOf(q) === doneKey && at && at !== doneText && !g && now - lastChange >= STABLE_MS) {
        doneText = at; send('done', q, a);                                          // the answer kept growing after it looked finished
      }
      return;
    }
    if (g) sawGen = true;
    seen.add(keyOf(q));
    if (!g && at && now - lastChange >= (sawGen ? 500 : STABLE_MS)) {
      busy = false; doneAt = now; doneText = at; doneKey = keyOf(q);
      send('done', q, a);
      runId = null;
    }
  }

  let queued = false;
  const soon = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; check(); }, 250); };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-talvt-turn-state', 'data-testid', 'aria-label'] });
  setInterval(check, 1000);
  check();
})();
