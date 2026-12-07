"use strict";
/* Windows calls made in-process (koffi), so Vulqen needs no helper process:
   - which app is in front, and its window title (distraction check, stays on this PC)
   - whether that app fills its whole screen (a game or a video), so Vulqen can step aside */
let api = null;
try {
  const koffi = require("koffi");
  const u = koffi.load("user32.dll"), k = koffi.load("kernel32.dll");
  const RECT = koffi.struct("VQ_RECT", { left: "int32", top: "int32", right: "int32", bottom: "int32" });
  const GetForegroundWindow = u.func("void* __stdcall GetForegroundWindow()");
  const GetWindowTextW = u.func("int __stdcall GetWindowTextW(void* hWnd, _Out_ uint16_t* text, int max)");
  const GetClassNameW = u.func("int __stdcall GetClassNameW(void* hWnd, _Out_ uint16_t* text, int max)");
  const GetWindowThreadProcessId = u.func("uint32_t __stdcall GetWindowThreadProcessId(void* hWnd, _Out_ uint32_t* pid)");
  const GetWindowRect = u.func("bool __stdcall GetWindowRect(void* hWnd, _Out_ VQ_RECT* rect)");
  const GetWindowLongW = u.func("int32_t __stdcall GetWindowLongW(void* hWnd, int index)");
  const OpenProcess = k.func("void* __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)");
  const QueryFullProcessImageNameW = k.func("bool __stdcall QueryFullProcessImageNameW(void* h, uint32_t flags, _Out_ uint16_t* name, _Inout_ uint32_t* size)");
  const CloseHandle = k.func("bool __stdcall CloseHandle(void* h)");
  const ShowWindow = u.func("bool __stdcall ShowWindow(void* hWnd, int cmd)");
  const IsWindow = u.func("bool __stdcall IsWindow(void* hWnd)");
  const SendMessageTimeoutW = u.func("intptr_t __stdcall SendMessageTimeoutW(intptr_t hWnd, uint32_t msg, uintptr_t wParam, const char16_t* lParam, uint32_t flags, uint32_t timeout, _Out_ uintptr_t* result)");
  const buf = new Uint16Array(512), cls = new Uint16Array(128), pid = [0], rect = {};
  const str = (b, n) => String.fromCharCode.apply(null, b.subarray(0, Math.max(0, n)));
  const names = new Map();                 // pid -> process name, so each process is opened once
  function procName(p) {
    if (names.has(p)) return names.get(p);
    let name = "";
    const h = OpenProcess(0x1000, false, p);   // PROCESS_QUERY_LIMITED_INFORMATION
    if (h) {
      const nb = new Uint16Array(1024), sz = [1024];
      if (QueryFullProcessImageNameW(h, 0, nb, sz)) name = str(nb, sz[0]).split("\\").pop().replace(/\.exe$/i, "");
      CloseHandle(h);
    }
    if (names.size > 200) names.clear();
    names.set(p, name); return name;
  }
  api = {
    foreground() {
      const w = GetForegroundWindow();
      if (!w) return null;
      const title = str(buf, GetWindowTextW(w, buf, buf.length));
      const klass = str(cls, GetClassNameW(w, cls, cls.length));
      GetWindowThreadProcessId(w, pid);
      const r = GetWindowRect(w, rect) ? { x: rect.left, y: rect.top, w: rect.right - rect.left, h: rect.bottom - rect.top } : null;
      const caption = (GetWindowLongW(w, -16) & 0x00C00000) === 0x00C00000;   // GWL_STYLE, WS_CAPTION
      return { proc: procName(pid[0]), title, klass, rect: r, pid: pid[0], caption, hwnd: w };
    },
    // "Back to work": the distracting window goes down to the taskbar (SW_MINIMIZE)
    minimize(h) { try { return !!h && IsWindow(h) && ShowWindow(h, 6); } catch (_) { return false; } },
    // tell running programs that the user's PATH changed (WM_SETTINGCHANGE "Environment")
    envChanged() { try { SendMessageTimeoutW(0xffff, 0x1A, 0, "Environment", 0x0002, 3000, [0]); return true; } catch (_) { return false; } }
  };
} catch (e) { api = null; module.exports.error = String(e && e.message || e); }
module.exports.native = api;
