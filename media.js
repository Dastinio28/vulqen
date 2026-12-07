"use strict";
/* Music: the user links a playlist from their own music service and plays or pauses it from Vulqen's bar, whenever
   they like. Vulqen never starts it on its own. Play opens the playlist (the desktop app when it is installed) or
   resumes it; pause goes through Windows media controls (the same ones as the keyboard's play/pause keys).
   Vulqen plays no sound of its own, and a music app or site is never counted as a distraction. */
const { execFile } = require("child_process");

const BROWSERS = "chrome|msedge|edge|firefox|brave|opera|vivaldi|arc";
// several entries can share a service: full links first, then the short links the apps' Share buttons copy
const SERVICES = [
  { id: "spotify", name: "Spotify", home: "https://open.spotify.com/", re: /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|artist|track|show|episode)\/([A-Za-z0-9]+)/i, app: "spotify", desktop: "spotify", proto: "spotify", uri: (m) => "spotify:" + m[1] + ":" + m[2] },
  { id: "spotify", name: "Spotify", re: /\/\/(?:spotify\.link|spotify\.app\.link)\//i, app: "spotify|" + BROWSERS, desktop: "spotify" },
  { id: "deezer", name: "Deezer", home: "https://www.deezer.com/", re: /deezer\.com\/(?:[a-z]{2}\/)?(playlist|album|artist|track)\/(\d+)/i, app: "deezer", desktop: "deezer", proto: "deezer", uri: (m) => "deezer://www.deezer.com/" + m[1] + "/" + m[2] },
  { id: "deezer", name: "Deezer", re: /\/\/(?:link\.deezer\.com|deezer\.page\.link)\//i, app: "deezer|" + BROWSERS, desktop: "deezer" },
  { id: "ytmusic", name: "YouTube Music", home: "https://music.youtube.com/", re: /music\.youtube\.com\/(?:.*[?&]list=|browse\/VL)([\w-]+)/i, app: BROWSERS + "|youtube", web: (m) => "https://music.youtube.com/watch?list=" + m[1] },
  { id: "applemusic", name: "Apple Music", home: "https://music.apple.com/", re: /music\.apple\.com\//i, app: "apple|itunes|" + BROWSERS, desktop: "apple|itunes" },
  { id: "soundcloud", name: "SoundCloud", home: "https://soundcloud.com/", re: /(?:soundcloud\.com|on\.soundcloud\.com)\//i, app: BROWSERS },
  { id: "tidal", name: "TIDAL", home: "https://listen.tidal.com/", re: /tidal\.com\//i, app: "tidal|" + BROWSERS, desktop: "tidal" },
  { id: "amazon", name: "Amazon Music", home: "https://music.amazon.com/", re: /(?:music\.amazon\.[a-z.]+\/|amazon\.[a-z.]+\/music\/)/i, app: "amazon|" + BROWSERS, desktop: "amazon" },
  { id: "youtube", name: "YouTube", home: "https://www.youtube.com/", re: /(?:youtube\.com\/(?:playlist|watch)\?.*list=|youtu\.be\/.*[?&]list=)([\w-]+)/i, app: BROWSERS }
];
const UI = SERVICES.filter((s, i) => SERVICES.findIndex((x) => x.id === s.id) === i).map((s) => ({ id: s.id, name: s.name, home: s.home }));

// The link inside whatever was copied: a bare link, "Listen on Spotify: https://…", or a spotify: address
function clean(text) {
  text = String(text || "").trim();
  if (!text || text.length > 2000) return "";
  const sp = text.match(/\bspotify:(playlist|album|artist|track|show|episode):([A-Za-z0-9]+)/i);
  if (sp) return "https://open.spotify.com/" + sp[1].toLowerCase() + "/" + sp[2];
  const m = text.match(/https:\/\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[).,;!?\]]+$/, "") : "";
}
function detect(text) {
  const url = clean(text);
  if (!url || url.length > 500) return null;
  for (const s of SERVICES) { const m = url.match(s.re); if (m) return { id: s.id, name: s.name, app: s.app, desktop: s.desktop || null, m, s, url }; }
  return null;
}
// the playlist id of a YouTube or YouTube Music link: its pages are never blocked, even inside youtube.com
function listId(url) { const d = detect(url); return d && (d.id === "youtube" || d.id === "ytmusic") ? d.m[1] : null; }

const hasProto = (p) => new Promise((res) => execFile("reg", ["query", "HKCR\\" + p, "/ve"], { windowsHide: true }, (err) => res(!err)));
/* what to open: the desktop app when it is installed, the web player otherwise */
async function target(url) {
  const d = detect(url); if (!d) return null;
  if (d.s.proto && d.s.uri && await hasProto(d.s.proto)) return d.s.uri(d.m);
  if (d.s.web) return d.s.web(d.m);
  return d.url;
}

/* never a distraction: music apps and music sites (window titles, process names, browser domains) */
const MUSIC_TITLE = /\b(youtube music|spotify|deezer|soundcloud|apple music|tidal|amazon music)\b/i;
const MUSIC_PROC = /^(spotify|deezer|tidal|applemusic|amazonmusic|itunes|soundcloud)$/i;
const MUSIC_DOMAINS = ["music.youtube.com", "open.spotify.com", "deezer.com", "music.apple.com", "soundcloud.com", "listen.tidal.com",
  "music.amazon.com", "music.amazon.fr", "music.amazon.de", "music.amazon.co.uk", "music.amazon.es", "music.amazon.it", "music.amazon.ca"];

/* Windows media sessions (GlobalSystemMediaTransportControls), driven through PowerShell 5.1 */
const PS = (act, re) => `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(5000); $task.Result }
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$act = '${act}'; $re = '${re.replace(/'/g, "''")}'
foreach ($s in $mgr.GetSessions()) {
  $id = $s.SourceAppUserModelId; $st = [string]$s.GetPlaybackInfo().PlaybackStatus; $r = 'none'
  if ($re -and $id -notmatch $re) { $r = 'skip' }
  elseif ($act -eq 'play' -and $st -ne 'Playing') { $r = 'play:' + (Await ($s.TryPlayAsync()) ([bool])) }
  elseif ($act -eq 'pause' -and $st -eq 'Playing') { $r = 'pause:' + (Await ($s.TryPauseAsync()) ([bool])) }
  [Console]::Out.WriteLine($id + '|' + $st + '|' + $r)
}`;
function control(act, re) {
  return new Promise((resolve) => {
    const enc = Buffer.from(PS(act, re || ""), "utf16le").toString("base64");
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc], { windowsHide: true, encoding: "utf8", timeout: 15000 }, (err, out) => {
      if (err && !out) return resolve({ ok: false, sessions: [] });
      const sessions = String(out).split(/\r?\n/).filter(Boolean).map((l) => { const [app, status, result] = l.split("|"); return { app, status, result }; });
      resolve({ ok: true, sessions, acted: sessions.some((s) => /^(play|pause):True$/i.test(s.result)) });
    });
  });
}
const list = () => control("list", "");

module.exports = { SERVICES, UI, clean, detect, listId, target, control, list, MUSIC_TITLE, MUSIC_PROC, MUSIC_DOMAINS };
