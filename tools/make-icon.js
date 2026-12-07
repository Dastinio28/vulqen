// Usage: electron tools/make-icon.js <out dir>  -> vulqen-ring<angle>.png renders of Vulqen for the logo
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false });
  await w.loadFile(path.join(__dirname, "icon.html"));
  const out = process.argv[process.argv.length - 1];
  fs.mkdirSync(out, { recursive: true });
  const shots = JSON.parse(process.env.ICON_SHOTS || '[{"name":"vulqen","ring":0.55}]');
  for (const s of shots) {
    const url = await w.webContents.executeJavaScript("render(" + JSON.stringify(s) + ")");
    fs.writeFileSync(path.join(out, s.name + ".png"), Buffer.from(url.split(",")[1], "base64"));
  }
  app.quit();
});
