# Vulqen

A focus companion for the Windows desktop. Vulqen is an animated 3D mascot that runs focus sessions, silences distractions, and gathers in one place the things that usually pull you out of deep work: your tasks, your inboxes, your calendar, and the status of your AI coding agents and chat assistants.

<p align="center"><img src="docs/screenshots/mascot-states.png" alt="Vulqen mascot: idle, focusing, task done, timer" width="760"></p>

![Agents board: Claude Code, Codex and chat assistants by status](docs/screenshots/hub-agents.png)

| On the desktop: radial menu | During a focus | The hub |
|---|---|---|
| <img src="docs/screenshots/bar-open.png" width="240"> | <img src="docs/screenshots/focus-running.png" width="260"> | <img src="docs/screenshots/hub-home.png" width="420"> |

_Screenshots captured by the app's own self-test (`npm run selftest`) with demo data._

## Get Vulqen

- **Windows 10 and 11**: [download Vulqen-Setup.exe](https://github.com/Dastinio28/vulqen/releases/latest/download/Vulqen-Setup.exe)
- **Phone or any browser**: [vulqen.web.app](https://vulqen.web.app)

Windows may show a SmartScreen warning because the build is not code-signed yet. Choose **More info**, then **Run anyway**.

## The problem

Working with AI agents creates a new kind of context switching: you start a long Claude Code or Codex task, switch to something else, and keep checking back to see whether it finished or is waiting for a permission. Add mail, calendar and chat apps, and focus breaks every few minutes. Vulqen watches those sources for you and only interrupts when something needs you.

## Key features

**AI agent and assistant awareness**
- **Claude Code integration**: Vulqen installs hooks (UserPromptSubmit, PostToolUse, PermissionRequest, Notification, Stop, SessionEnd) that report to a local, token-protected HTTP server (`agents.js`, 127.0.0.1 only).
- **Answer permission prompts from the desktop**: a PermissionRequest is long-polled; the user can allow or deny from Vulqen, with a 45-second fallback to the terminal.
- **Codex** sessions are read from `~/.codex` without installing anything.
- **Desktop chat apps**: a C# UI Automation watcher (`hook/vulqen-watch.cs`) detects, for ChatGPT, Claude, Grok and DeepSeek desktop apps, only the conversation title and whether an answer is being generated. It never reads message content.
- **Browser chat sites** are covered by the companion extension (`extension/`).
- Privacy by design: only titles, states and timestamps are kept, and they are dropped after an hour.

**Focus**
- Focus timer, today's list, weekly review heatmap (`review.js`).
- Distraction detection from the foreground window title via Win32 FFI (`native.js`, koffi); titles never leave the PC.
- Per-app Windows toast notifications muted during a focus and restored afterwards (`quiet.js`).
- MV3 browser extension that blocks distracting sites during a focus.
- Media controls for Spotify, Deezer, YouTube Music and others (`media.js`).

**Mail, calendar and tasks (read-only)**
- Gmail and Google Calendar, Microsoft Graph mail and calendar: desktop OAuth with PKCE and a loopback redirect (`mail.js`).
- IMAP with app passwords (imapflow), iCal links, and Outlook via UI Automation.
- Task import and completion for Todoist, GitHub Issues, Linear, Notion and Jira (`integrations.js`).
- Credentials are encrypted at rest with Electron `safeStorage`.

**Sync and teams**
- Phone sync through a single Firestore document whose ID is shared by QR code (`renderer/sync-core.js`), with a PWA companion at vulqen.web.app.
- Anonymous team counters, with admin writes protected by a hash chain enforced in `firestore.rules`.

## Architecture

```
Electron main process (main.js, IPC bridge in preload.js)
 ├── agents.js        local HTTP server for Claude Code / Codex hooks
 ├── desktop.js       chat-app events from the UIA watcher
 ├── native.js        Win32 via koffi FFI (foreground window, full-screen detection)
 ├── quiet.js         per-app toast silencing (HKCU), restored after focus
 ├── mail.js          OAuth PKCE (Google, Microsoft), IMAP, iCal
 ├── integrations.js  Todoist, GitHub, Linear, Notion, Jira
 └── electron-updater (GitHub Releases)
Renderer (renderer/)  hub UI, three.js mascot, splash
Native helpers (hook/) C# executables built with the .NET Framework compiler:
                       vulqen-hook (agent events, offline queue) and vulqen-watch (UI Automation)
Browser extension (extension/)  site blocking, chat-site status, localhost bridge
Web companion (web/)  PWA on Firebase Hosting, Firestore REST sync
```

## Tech stack

Electron 44, electron-builder 26, electron-updater 6, three.js r128, koffi (FFI), imapflow, C# / .NET Framework UI Automation, Chrome MV3 extension, Firebase Hosting and Firestore (REST), Playwright for extension tests.

## Building from source

```powershell
npm install
copy oauth.example.json oauth.json   # add your own OAuth desktop client IDs
npm start
npm run build:win     # NSIS installer, portable build and MSI (tools/build.js)
npm run deploy:web    # web companion
```

The C# helpers are compiled by `tools/build-hook.js`. Code signing is applied only when a local signing configuration exists outside the repository.

### Tests and QA

```powershell
npm run selftest                          # drives the UI and captures screenshots
node tools/ext-test.js                    # Playwright end-to-end test of the extension against a mock app
node tools/integrations-test.js           # task integrations with mocked fetch
node tools/desk-test.js                   # UI Automation watcher replay
node tools/sat-check.js                   # geometry check for the 3D mascot's orbiting elements
```

## Status

Version 0.8.4, released for Windows with auto-update. Known gaps: builds are not code-signed, the Google OAuth app is unverified, Microsoft sign-in is not finished, phone-sync data is protected by an unguessable document ID rather than encrypted, and there is no CI or unit-test framework.

## Future work

- Code signing and a verified OAuth app.
- End-to-end encryption for phone sync.
- CI with the existing test scripts.
- Agent support beyond Claude Code and Codex.

## Privacy

Window titles are read on the PC to spot distracting sites and never leave it. Phone sync stays off until you turn it on, and then shares only tasks, focus length, the focus timer and focus totals.

_Vulqen was called Veyra until version 0.6. Old links and installs keep working and update on their own._

## License

No license has been granted: all rights reserved. The source is published for review.
