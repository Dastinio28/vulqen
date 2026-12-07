// Publishes dist/ as a GitHub release of Dastinio28/vulqen (node tools/publish-release.js "notes").
// Token: the one Git already holds for github.com (git credential fill), never stored here.
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const pkg = require("../package.json"), tag = "v" + pkg.version, REPO = "Dastinio28/vulqen";
const token = execSync("git credential fill", { input: "protocol=https\nhost=github.com\n\n" }).toString().match(/^password=(.*)$/m)[1].trim();
const H = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "vulqen-release" };
const dist = path.join(__dirname, "..", "dist");
// The old download link (…/Veyra-Setup.exe) keeps working: the same installer is uploaded under that name too.
const assets = [["Vulqen-Setup.exe"], ["Vulqen-Setup.exe.blockmap"], ["latest.yml"], ["Vulqen-beta.exe"], ["Vulqen-Team.msi"], ["Vulqen-Extension.zip"], ["Vulqen-Setup.exe", "Veyra-Setup.exe"]];
(async () => {
  const notes = process.argv[2] || "Vulqen " + pkg.version;
  let r = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`, { headers: H });
  let rel = r.ok ? await r.json() : null;
  if (!rel) {
    r = await fetch(`https://api.github.com/repos/${REPO}/releases`, { method: "POST", headers: H, body: JSON.stringify({ tag_name: tag, name: "Vulqen " + pkg.version, body: notes, make_latest: "true" }) });
    rel = await r.json(); if (!r.ok) throw new Error(JSON.stringify(rel));
  }
  for (const [file, name = file] of assets) {
    const f = path.join(dist, file); if (!fs.existsSync(f)) { console.log("skip", file); continue; }
    const old = (rel.assets || []).find((a) => a.name === name);
    if (old) await fetch(old.url, { method: "DELETE", headers: H });
    const up = await fetch(rel.upload_url.replace(/\{.*\}$/, "") + "?name=" + encodeURIComponent(name), { method: "POST", headers: { ...H, "Content-Type": "application/octet-stream" }, body: fs.readFileSync(f) });
    console.log(up.ok ? "uploaded" : "FAILED", name, up.status);
  }
  console.log(rel.html_url);
})().catch((e) => { console.error(e); process.exit(1); });
