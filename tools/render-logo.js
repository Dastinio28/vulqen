// Renders the VULQEN SVGs to PNG / ICO for every place that needs a bitmap.
// Usage: NODE_PATH=<dir with playwright + sharp> node tools/render-logo.js <brand dir> <site img dir>
"use strict";
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const B = path.resolve(process.argv[2] || path.join(ROOT, "renderer", "brand"));
const SITE = process.argv[3] ? path.resolve(process.argv[3]) : null;
const svg = (n) => fs.readFileSync(path.join(B, n), "utf8");

async function shot(page, markup, w, h, file) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:transparent">${markup.replace("<svg ", `<svg width="${w}" height="${h}" `)}</body></html>`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  return file;
}

function ico(pngs, file) {
  // ICO with embedded PNGs (Vista+), one entry per size
  const bufs = pngs.map((p) => fs.readFileSync(p.file));
  const head = Buffer.alloc(6 + 16 * bufs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(bufs.length, 4);
  let off = head.length;
  bufs.forEach((b, i) => {
    const s = pngs[i].size, o = 6 + 16 * i;
    head.writeUInt8(s >= 256 ? 0 : s, o); head.writeUInt8(s >= 256 ? 0 : s, o + 1);
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(off, o + 12); off += b.length;
  });
  fs.writeFileSync(file, Buffer.concat([head, ...bufs]));
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  // icon B "ruban de verre" (01/12/2026); the flat vulqen-icon.svg stays as the one-colour version
  const icon = svg("vulqen-icon-glass.svg"), mask = svg("vulqen-icon-glass-maskable.svg");
  const tmp = path.join(B, "png");
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const icoParts = [];
  for (const s of sizes) icoParts.push({ size: s, file: await shot(page, icon, s, s, path.join(tmp, `icon-${s}.png`)) });

  // desktop app
  ico(icoParts, path.join(ROOT, "build", "icon.ico"));
  await shot(page, icon, 512, 512, path.join(ROOT, "build", "icon.png"));
  await shot(page, icon, 32, 32, path.join(ROOT, "build", "tray.png"));
  await shot(page, icon, 128, 128, path.join(ROOT, "renderer", "logo.png"));
  // web app
  const W = path.join(ROOT, "web", "public");
  await shot(page, icon, 64, 64, path.join(W, "favicon.png"));
  await shot(page, mask, 180, 180, path.join(W, "apple-touch-icon.png"));
  await shot(page, icon, 192, 192, path.join(W, "icon-192.png"));
  await shot(page, icon, 512, 512, path.join(W, "icon-512.png"));
  await shot(page, mask, 512, 512, path.join(W, "maskable-512.png"));
  // official site
  if (SITE) {
    await shot(page, icon, 192, 192, path.join(SITE, "icon-192.png"));
    await shot(page, icon, 512, 512, path.join(SITE, "icon-512.png"));
    await shot(page, mask, 180, 180, path.join(SITE, "apple-touch-icon.png"));
    await shot(page, mask, 512, 512, path.join(SITE, "maskable-512.png"));
    ico(icoParts.filter((p) => [16, 32, 48].includes(p.size)), path.join(SITE, "favicon.ico"));
  }
  // deliverables
  const wm = svg("vulqen-wordmark.svg"), [vw, vh] = wm.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  const H = 240, Wd = Math.round(H * vw / vh);
  await shot(page, wm, Wd, H, path.join(tmp, "vulqen-wordmark.png"));
  await shot(page, svg("vulqen-wordmark-light.svg"), Wd, H, path.join(tmp, "vulqen-wordmark-light.png"));
  await shot(page, svg("vulqen-q.svg"), 512, 512, path.join(tmp, "vulqen-q.png"));
  const wc = svg("vulqen-wordmark-c.svg"), [, , cw0, ch0] = wc.match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  const HC = 300, WC = Math.round(HC * cw0 / ch0);
  await shot(page, wc, WC, HC, path.join(tmp, "vulqen-wordmark-c.png"));
  await shot(page, svg("vulqen-wordmark-c-light.svg"), WC, HC, path.join(tmp, "vulqen-wordmark-c-light.png"));
  await shot(page, icon, 1024, 1024, path.join(tmp, "vulqen-icon-1024.png"));
  const ck = svg("check.svg"), [, , cw, ch] = ck.match(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
  await shot(page, ck, 1600, Math.round(1600 * ch / cw), path.join(tmp, "check.png"));
  await browser.close();
  console.log("rendered ->", tmp);
})().catch((e) => { console.error(e); process.exit(1); });
