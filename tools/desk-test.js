// Replays the desktop chat watcher on a test Electron window: node tools/desk-test.js
process.env.VULQEN_WATCH_TEST = "electron";
const { createDesktop } = require("../desktop.js");
const got = [];
const d = createDesktop({ exe: require("path").join(__dirname, "..", "hook", "vulqen-watch.exe"), every: 700, log: (m) => console.log("LOG", m), onChat: (it) => { got.push(it); console.log("CHAT", JSON.stringify(it)); } });
d.start();
const { spawn } = require("child_process");
const e = spawn(require("path").join(__dirname, "..", "node_modules", "electron", "dist", "electron.exe"), [require("path").join(__dirname, "desk-test", "main.js")], { stdio: "ignore" });
e.on("exit", () => setTimeout(() => {
  d.stop();
  const ok = (n, c) => console.log((c ? "PASS " : "FAIL ") + n);
  const run1 = got[0], ren = got[1], done1 = got[2], run2 = got[3], done2 = got[4];
  ok("run on stop button, generic title -> temp key", run1 && run1.state === "run" && /^w/.test(run1.conv) && run1.title === "");
  ok("renamed mid-answer keeps one conversation", ren && ren.state === "run" && ren.prev === run1.conv && ren.title === "Marées et Lune");
  ok("done with title", done1 && done1.state === "done" && done1.conv === ren.conv && done1.title === "Marées et Lune" && done1.win);
  ok("codex mode ignored, second answer in same conversation", run2 && run2.state === "run" && run2.conv === ren.conv && done2 && done2.state === "done" && done2.conv === ren.conv && got.length === 5);
  process.exit(0);
}, 2500));
