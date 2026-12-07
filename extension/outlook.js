// Vulqen extension, on Outlook on the web (outlook.live.com, outlook.office.com, outlook.cloud.microsoft): tells the
// Vulqen app on this PC (127.0.0.1) each account's unread count in its Inbox and, for the mails listed on screen, their
// sender and subject, so Vulqen can tell you when a mail arrives. Nothing else of your mail is read or sent anywhere.
(() => {
  'use strict';
  if (window.__vulqenOutlook) return;
  window.__vulqenOutlook = true;

  const EMAIL = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
  const UNREAD = /^\s*(unread|non lu|no le[ií]do|ungelesen|non letto|n[ãa]o lid[oa]|ongelezen|nieprzeczytan|непрочитан|未読|未读|읽지 않음)/i;
  const COUNT = /\((\d[\d\s  .,]*)/;
  const digits = (s) => Number(String(s || '').replace(/\D/g, '').slice(0, 7)) || 0;
  let last = '';

  function snapshot() {
    const accounts = [];
    let acc = null, wantInbox = false, sel = '', inbox = false;
    for (const t of document.querySelectorAll('[role="treeitem"]')) {
      const title = String(t.getAttribute('title') || '').trim();
      if (EMAIL.test(title)) { acc = title.toLowerCase(); wantInbox = true; continue; }
      if (!acc) continue;                                                  // Favorites
      const on = t.getAttribute('aria-selected') === 'true';
      if (wantInbox) {                                                     // an account's first folder is its Inbox
        wantInbox = false;
        const m = title.match(COUNT);
        accounts.push({ email: acc, unread: m ? digits(m[1]) : 0 });
        if (on) { sel = acc; inbox = true; }
      } else if (on && !sel) sel = acc;
    }
    if (!accounts.length) return null;                                     // the calendar, or a page without the folder list
    const items = [];
    for (const o of document.querySelectorAll('[role="listbox"] [role="option"]')) {
      if (items.length >= 40) break;
      const label = String(o.getAttribute('aria-label') || '').slice(0, 300);
      const who = o.querySelector('[title*="@"]');
      const addr = who && EMAIL.test(who.getAttribute('title').trim()) ? who.getAttribute('title').trim() : '';
      const from = who ? String(who.textContent || '').trim().slice(0, 120) : '';
      let subject = '';
      if (who) {
        // the subject is the first text after the sender that is not a button, a time or a picture
        const walker = document.createTreeWalker(o, NodeFilter.SHOW_ELEMENT);
        let past = false, n;
        while ((n = walker.nextNode())) {
          if (n === who) { past = true; continue; }
          if (!past || who.contains(n) || n.closest('button') || n.children.length || n.hasAttribute('title')) continue;
          const tx = String(n.textContent || '').trim();
          if (tx) { subject = tx.slice(0, 200); break; }
        }
      }
      const fw = who ? Number(getComputedStyle(who).fontWeight) || 400 : 400;
      items.push({ id: String(o.getAttribute('data-convid') || o.id || '').slice(0, 300), label, from: label.includes(from) ? from : '', addr, subject: label.includes(subject) ? subject : '', unread: UNREAD.test(label) || fw >= 600 });
    }
    return { accounts, sel, inbox, items };
  }

  function check(force) {
    let s;
    try { s = snapshot(); } catch { return; }
    if (!s) return;
    const key = JSON.stringify(s);
    if (!force && key === last) return;
    last = key;
    try { const p = chrome.runtime.sendMessage({ type: 'mail', snap: s }); if (p && p.catch) p.catch(() => {}); } catch {}
  }

  let queued = false;
  const soon = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; check(false); }, 1500); };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'aria-label', 'aria-selected'] });
  setInterval(() => check(true), 60000);                                   // still there: keeps the app's "through Outlook on the web"
  setTimeout(() => check(true), 4000);
})();
