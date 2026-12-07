// Brand logos as PNG tiles (Windows notifications can't show SVG): renderer/brand/logos/<id>.png
// Run: node_modules\electron\dist\electron.exe tools\make-brand-png.js
"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "..", "renderer", "brand", "logos");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 300, height: 300, webPreferences: { offscreen: true } });
  await w.loadURL("data:text/html,<meta charset=utf-8><body></body>");
  await w.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, "..", "renderer", "brands.js"), "utf8"));
  const out = await w.webContents.executeJavaScript(`(async () => {
    const B = window.VQBrands, ids = ${JSON.stringify(["claude", "chatgpt", "codex", "cli", "deepseek", "grok", "gmail", "gcal", "outlook", "outlookcal", "mail", "calendar", "github", "notion", "todoist", "linear", "jira", "spotify", "deezer", "ytmusic", "applemusic", "soundcloud", "tidal", "amazon", "youtube", "whatsapp", "instagram", "tiktok", "snapchat", "messenger", "facebook", "discord", "telegram", "x", "reddit", "linkedin", "netflix", "twitch", "primevideo", "9gag", "chrome", "edge"])};
    const S = 192, r = {};
    for (const id of ids) {
      if (!B.has(id)) continue;
      const svg = B.svg(id).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" ');
      const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d");
      g.beginPath(); g.roundRect(4, 4, S - 8, S - 8, 44); g.fillStyle = B.bg(id) || "#ffffff"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "rgba(38,43,74,.10)"; g.stroke();
      g.drawImage(img, (S - 120) / 2, (S - 120) / 2, 120, 120);
      r[id] = c.toDataURL("image/png");
    }
    return r;
  })()`);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [id, url] of Object.entries(out)) fs.writeFileSync(path.join(OUT, id + ".png"), Buffer.from(url.split(",")[1], "base64"));
  console.log("logos", Object.keys(out).length, OUT);
  app.quit();
});
