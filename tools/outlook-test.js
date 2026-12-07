// The new Outlook app reader, end to end on a test window: node tools/outlook-test.js
process.env.VULQEN_WATCH_TEST = "electron";
const path = require("path"), fs = require("fs"), os = require("os");
const { createMail } = require("../mail.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vq-olk-"));
const got = [], views = [];
const m = createMail({ dir, oauth: {}, enc: (x) => x, dec: (x) => x, log: (s) => console.log("LOG", s), openUrl: () => {}, watchExe: path.join(__dirname, "..", "hook", "vulqen-watch.exe"), olkEvery: 1500,
  onChange: (v) => views.push(v), onNew: (l) => { got.push(...l); console.log("NEW", JSON.stringify(l)); } });
m.start(); m.connectOutlook();
const { spawn } = require("child_process");
const e = spawn(path.join(__dirname, "..", "node_modules", "electron", "dist", "electron.exe"), [path.join(__dirname, "outlook-test", "main.js")], { stdio: "ignore" });
e.on("exit", () => setTimeout(() => {
  const v = m.view(); m.stop();
  const ok = (n, c) => console.log((c ? "PASS " : "FAIL ") + n);
  const acc = v.accounts.find((a) => a.email === "test.user@outlook.com");
  ok("account and unread count read", !!acc && acc.unread === 5 && /Outlook app/.test(acc.via));
  ok("first mail is not news", !got.some((x) => /Lunch/.test(x.subject)));
  ok("new mail with sender and subject", got[0] && got[0].from === "Bob Durand" && got[0].subject === "Contract signed" && got[0].url === "olk:" && got[0].kind === "outlook");
  ok("count up outside the Inbox: told as a number", got[1] && /3 new emails/.test(got[1].subject) && got.length === 2);
  ok("unread mails listed", v.mails.some((x) => x.from === "Alice Martin") && v.mails.some((x) => x.from === "Bob Durand") && !v.mails.some((x) => /Read already/.test(x.subject)));
  m.remove("live:test.user@outlook.com"); const v2 = m.view();
  ok("removing it turns it off", v2.outlookLive === false && !v2.accounts.some((a) => a.live));
  process.exit(0);
}, 2500));
