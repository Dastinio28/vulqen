// A page shaped like Outlook's mail view (folder tree + message list), read by vulqen-watch.exe outlook in tests
const { app, BrowserWindow } = require("electron");
const row = (id, unread, name, addr, subject) => `<div role="option" id="${id}" aria-label="${unread ? "Unread " : ""}${name} ${subject} 21:40 Preview text"><div><span title="${addr}">${name}</span><button title="${unread ? "Mark as read" : "Mark as unread"}"></button></div><div><span>${subject}</span><span title="Sat 06/12/2026 21:40">21:40</span></div><div><span>Preview text</span></div></div>`;
process.on("unhandledRejection", (e) => { console.log("REJ", e && e.message); });
app.whenReady().then(async () => {
  console.log("ready");
  const w = new BrowserWindow({ width: 800, height: 500, show: true, x: 60, y: 60, title: "Mail - Test - Outlook" });
  await w.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><title>Mail - Test - Outlook</title><body>
    <div role="tree" aria-label="Folders"><div role="treeitem" aria-selected="false" title="Favorites">Favorites</div>
    <div role="treeitem" aria-selected="false" title="test.user@outlook.com">test.user@outlook.com</div>
    <div role="treeitem" id="inbox" aria-selected="true" title="Inbox - 7 items (1 unread)">Inbox 1 unread</div>
    <div role="treeitem" aria-selected="false" title="Drafts - 0 items">Drafts</div></div>
    <div role="listbox" aria-label="Message list" id="list">${row("c1", true, "Alice Martin", "alice@example.com", "Lunch tomorrow?")}${row("c2", false, "Old Sender", "old@example.com", "Read already")}</div></body>`));
  console.log("loaded");
  const js = (c) => w.webContents.executeJavaScript(c).catch((e) => console.log("JSERR", e.message));
  const step = (ms, c) => new Promise((r) => setTimeout(() => js(c).then(r), ms));
  await step(9000, `document.getElementById('list').insertAdjacentHTML('afterbegin', ${JSON.stringify(row("c3", true, "Bob Durand", "bob@example.org", "Contract signed"))}); document.getElementById('inbox').title='Inbox - 8 items (2 unread)'`);
  await step(5000, `document.getElementById('inbox').title='Inbox - 8 items (5 unread)'; document.querySelector('[role=treeitem]').setAttribute('aria-selected','true'); document.getElementById('inbox').setAttribute('aria-selected','false')`);
  await step(5000, `1`);
  app.quit();
});
