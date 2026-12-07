#!/usr/bin/env node
// Builds hook/vulqen-hook.exe from hook/vulqen-hook.cs with the C# compiler of the .NET Framework that ships with Windows.
"use strict";
const { execFileSync } = require("child_process"), path = require("path"), fs = require("fs");
const ROOT = path.resolve(__dirname, ".."), WIN = process.env.SystemRoot || "C:\\Windows";
const NET = path.join(WIN, "Microsoft.NET", "Framework64", "v4.0.30319"), MD = path.join(WIN, "System32", "WinMetadata");
const out = path.join(ROOT, "hook", "vulqen-hook.exe");
const args = [
  "/nologo", "/target:winexe", "/platform:anycpu", "/optimize+", "/utf8output",
  "/out:" + out, "/win32icon:" + path.join(ROOT, "build", "icon.ico"),
  "/r:" + path.join(NET, "System.Web.Extensions.dll"),
  "/r:" + path.join(NET, "System.Runtime.WindowsRuntime.dll"),
  "/r:" + path.join(NET, "System.Runtime.dll"),
  "/r:" + path.join(MD, "Windows.Foundation.winmd"),
  "/r:" + path.join(MD, "Windows.Data.winmd"),
  "/r:" + path.join(MD, "Windows.UI.winmd"),
  path.join(ROOT, "hook", "vulqen-hook.cs")
];
execFileSync(path.join(NET, "csc.exe"), args, { stdio: "inherit" });
console.log("built", out, fs.statSync(out).size, "bytes");
// vulqen-watch.exe: the chat assistants' desktop apps, read through UI Automation (WPF folder of the .NET Framework)
const WPF = path.join(NET, "WPF"), wout = path.join(ROOT, "hook", "vulqen-watch.exe");
execFileSync(path.join(NET, "csc.exe"), [
  "/nologo", "/target:winexe", "/platform:anycpu", "/optimize+", "/utf8output", "/out:" + wout, "/win32icon:" + path.join(ROOT, "build", "icon.ico"),
  "/r:" + path.join(WPF, "UIAutomationClient.dll"), "/r:" + path.join(WPF, "UIAutomationTypes.dll"), "/r:" + path.join(WPF, "WindowsBase.dll"),
  path.join(ROOT, "hook", "vulqen-watch.cs")
], { stdio: "inherit" });
console.log("built", wout, fs.statSync(wout).size, "bytes");
