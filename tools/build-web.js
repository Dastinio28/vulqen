// Builds the phone / browser version of the Vulqen app into web/public (node tools/build-web.js).
// Same hub as the desktop app, with web.js standing in for the Electron main process.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const R = path.join(__dirname, "..", "renderer"), OUT = path.join(__dirname, "..", "web", "public");
fs.mkdirSync(path.join(OUT, "vendor"), { recursive: true });

const files = ["hub.css", "states.js", "hub.js", "vulqen.js", "three.min.js", "sync-core.js", "web.js", "logo.png", "vendor/qrcode.js"];
for (const f of files) fs.copyFileSync(path.join(R, f), path.join(OUT, f));

let html = fs.readFileSync(path.join(R, "hub.html"), "utf8");
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, "");          // the host sends its own CSP header
html = html.replace("<title>Vulqen</title>", [
  "<title>Vulqen</title>",
  '<meta name="description" content="Vulqen keeps today\'s tasks, a focus timer and your week in one calm place. Pair it with Vulqen for Windows.">',
  '<meta name="theme-color" content="#E9ECFA">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Vulqen">',
  '<meta property="og:title" content="Vulqen">',
  '<meta property="og:description" content="Your focus companion: today\'s tasks, a focus timer and your week.">',
  '<meta property="og:image" content="https://vulqen.web.app/icon-512.png">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" href="favicon.png" type="image/png">',
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">'
].join("\n"));
html = html.replace('<script src="hub.js"></script>', '<script src="web.js"></script>\n<script src="hub.js"></script>');
if (!html.includes('src="web.js"')) throw new Error("web.js not injected");
fs.writeFileSync(path.join(OUT, "index.html"), html);

fs.writeFileSync(path.join(OUT, "manifest.webmanifest"), JSON.stringify({
  name: "Vulqen", short_name: "Vulqen",
  description: "Your focus companion: today's tasks, a focus timer and your week.",
  start_url: "/", scope: "/", display: "standalone", orientation: "portrait",
  background_color: "#E9ECFA", theme_color: "#E9ECFA",
  icons: [
    { src: "icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
  ]
}, null, 2));

const shell = ["/", "/hub.css", "/states.js", "/hub.js", "/vulqen.js", "/three.min.js", "/sync-core.js", "/web.js", "/vendor/qrcode.js", "/logo.png", "/favicon.png", "/icon-192.png", "/manifest.webmanifest"];
const hash = crypto.createHash("sha1");
for (const f of ["index.html", ...files]) hash.update(fs.readFileSync(path.join(OUT, f)));
const V = "vulqen-" + hash.digest("hex").slice(0, 10);
fs.writeFileSync(path.join(OUT, "sw.js"), `/* Vulqen offline shell: network first, cache as fallback */
const V = "${V}", SHELL = ${JSON.stringify(shell)};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && !r.redirected) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match("/"))));
});
`);
console.log("web build", V, "->", OUT);
