// Vulqen extension, on claude.ai, chat.deepseek.com, grok.com and x.com/i/grok: tells the Vulqen app when the
// assistant starts and finishes an answer in this tab. Only the chat's title and address are sent, to the Vulqen app
// on this PC (127.0.0.1). What you write and what the assistant answers are never read out of the page.
// An answer is being written while the page shows a "Stop" button, or while the conversation keeps growing right
// after you sent a message; it is finished once neither is true for a few seconds.
(() => {
  'use strict';
  if (window.__vulqenChat) return;
  window.__vulqenChat = true;

  const host = location.hostname;
  const SITE = host === 'claude.ai' ? 'claudeai' : host === 'chat.deepseek.com' ? 'deepseek' : host === 'grok.com' || host === 'x.com' ? 'grok' : null;
  if (!SITE) return;

  const STOP_WORD = /^\s*(stop|arr[eê]ter|interrompre|detener|parar|stopp|anhalten|interrompi|fermare|zatrzymaj|остановить|停止|中止|중지)/i;
  const NOT_STOP = /voice|vocal|voix|dict|record|enregistr|shar|partag|audio|read aloud|lire|lecture|listen|camera|screen|video/i;
  const SUFFIX = /\s*[-–|]\s*(Claude|Grok|DeepSeek)\s*$/i, PREFIX = /^\s*(DeepSeek|Grok)\s*[-–|]\s*/i;
  const GENERIC = /^(Claude|Grok|DeepSeek|DeepSeek - Into the Unknown|X|New chat|Nouveau chat|Home|Accueil)?$/i;
  const SETTLE_MS = 2500, QUIET_MS = 3000, SENT_WAIT_MS = 90000;

  const tempId = 'tab-' + Math.random().toString(36).slice(2, 12);
  let busy = false, runId = null, sentAt = 0, lastLen = -1, lastGrow = 0, startAt = Date.now() + SETTLE_MS, path = location.pathname + location.search;

  function convId() {
    const p = location.pathname, q = new URLSearchParams(location.search);
    let m;
    if (SITE === 'claudeai' && (m = p.match(/\/chat\/([\w-]{8,80})/))) return m[1];
    if (SITE === 'deepseek' && (m = p.match(/\/(?:a\/)?chat\/s\/([\w-]{6,80})/))) return m[1];
    if (SITE === 'grok' && host === 'grok.com' && (m = p.match(/\/(?:c|chat)\/([\w-]{6,80})/))) return m[1];
    if (SITE === 'grok' && host === 'x.com' && q.get('conversation')) return String(q.get('conversation')).replace(/[^\w-]/g, '').slice(0, 80) || null;
    return null;
  }
  const title = () => { const t = String(document.title || '').replace(SUFFIX, '').replace(PREFIX, '').trim(); return GENERIC.test(t) ? '' : t.slice(0, 200); };
  const label = (b) => String(b.getAttribute('aria-label') || b.getAttribute('title') || (b.children.length ? '' : b.textContent) || '').trim();

  function stopShown() {
    for (const b of document.querySelectorAll('button, [role="button"]')) {
      const l = label(b);
      if (!l || l.length > 60 || !STOP_WORD.test(l) || NOT_STOP.test(l)) continue;
      if (b.offsetParent === null && getComputedStyle(b).position !== 'fixed') continue;
      return true;
    }
    return false;
  }
  // how much there is to read in the conversation: grows while an answer is written (the text itself is not kept)
  function convLength() {
    const m = document.querySelector('main') || document.body;
    return m ? (m.textContent || '').length : 0;
  }

  function send(state, prev) {
    const id = convId();
    const item = {
      site: SITE, conv: id || runId || tempId, state, title: title(),
      url: id ? location.origin + location.pathname + (host === 'x.com' ? location.search : '') : '',
      seen: state === 'done' && document.visibilityState === 'visible' && document.hasFocus(),
    };
    if (state === 'run') runId = item.conv;
    else if (id && runId && runId !== id) item.prev = runId;
    if (prev) item.prev = prev;
    try { const p = chrome.runtime.sendMessage({ type: 'chat', item }); if (p && p.catch) p.catch(() => {}); } catch {}
  }

  // a message sent by you: Enter in the composer or a click on its send button
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const t = e.target;
    if (t && (t.tagName === 'TEXTAREA' || t.isContentEditable)) sentAt = Date.now();
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button, [role="button"]');
    if (!b) return;
    const l = label(b);
    if (b.type === 'submit' || /send|envoyer|submit|enviar|senden|invia/i.test(l)) sentAt = Date.now();
  }, true);

  function check() {
    const now = Date.now();
    const p = location.pathname + location.search;
    if (p !== path) {
      const was = runId; path = p;
      if (busy && convId() && was && was !== convId()) send('run', was);              // a new chat got its address mid-answer
      else if (!busy) { lastLen = -1; startAt = now + SETTLE_MS; }                    // another chat opened: its history isn't news
    }
    if (now < startAt) { lastLen = convLength(); return; }
    const len = convLength(), stop = stopShown();
    if (lastLen >= 0 && len > lastLen + 2) lastGrow = now;
    lastLen = len;

    if (!busy) {
      const justSent = sentAt && now - sentAt < SENT_WAIT_MS;
      if (stop || (justSent && lastGrow > sentAt + 400)) {
        busy = true; sentAt = 0;
        send('run');
      }
      return;
    }
    if (!stop && now - lastGrow >= QUIET_MS) {
      busy = false;
      send('done');
      runId = null;
    }
  }

  let queued = false;
  const soon = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; check(); }, 400); };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(check, 1000);
  check();
})();
