// vulqen-watch.exe: tells Vulqen when a chat assistant's desktop app (ChatGPT, Claude, Grok, DeepSeek) starts and
// finishes an answer. It reads, through Windows UI Automation, only two things of each app window: the chat's title
// (the page's document name) and whether a "Stop" button is shown (the app is writing an answer). Nothing you write
// and nothing the assistant answers is read. Output: one JSON line per change on stdout. Input (stdin):
// "focus <hwnd>" brings that window to the front; the end of stdin (Vulqen closed) ends this program.
// "vulqen-watch.exe outlook <ms>" (0.8.4) reads instead the new Outlook for Windows: each account's unread count in its
// Inbox, and the sender and subject of the messages listed, so Vulqen can tell you when a mail arrives. Nothing else.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

static class VulqenWatch {
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);

  static readonly Regex STOP = new Regex(@"^\s*(stop|arr[eê]ter|interrompre|detener|parar|stopp|anhalten|interrompi|fermare|zatrzymaj|остановить|停止|中止|중지)", RegexOptions.IgnoreCase);
  static readonly Regex NOT_STOP = new Regex(@"voice|vocal|voix|dict|record|enregistr|shar|partag|audio|read aloud|lire|lecture|listen|écoute|camera|caméra|screen|écran|video|vidéo", RegexOptions.IgnoreCase);
  static readonly Regex CODEX_MODE = new Regex(@"(mode actuel|current mode|modo actual|aktueller modus)\W+codex", RegexOptions.IgnoreCase);
  static readonly Regex UNREAD = new Regex(@"^\s*(unread|non lu|no le[ií]do|ungelesen|non letto|n[ãa]o lid[oa]|ongelezen|nieprzeczytan|непрочитан|未読|未读|읽지 않음)", RegexOptions.IgnoreCase);
  static readonly Regex COUNT = new Regex(@"\((\d[\d\s  .,]*)");
  static readonly Regex EMAIL = new Regex(@"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$");
  static readonly object outLock = new object();
  static readonly string TEST_PROC = (Environment.GetEnvironmentVariable("VULQEN_WATCH_TEST") ?? "").ToLowerInvariant().Trim() == "" ? null : Environment.GetEnvironmentVariable("VULQEN_WATCH_TEST").ToLowerInvariant().Trim();

  class Win { public string app, title = ""; public bool busy, codex, sent; }
  static readonly Dictionary<long, Win> wins = new Dictionary<long, Win>();
  static readonly Dictionary<uint, string> procs = new Dictionary<uint, string>();

  static string AppOf(string proc) {
    string p = proc.ToLowerInvariant();
    if (p == "chatgpt" || p == "chatgpt classic") return "chatgpt";
    if (p == "claude") return "claudeai";
    if (p.StartsWith("grok")) return "grok";
    if (p.StartsWith("deepseek")) return "deepseek";
    if (TEST_PROC != null && p == TEST_PROC) return "chatgpt";     // tests only (VULQEN_WATCH_TEST)
    return null;
  }

  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s ?? "") {
      if (c == '"' || c == '\\') b.Append('\\').Append(c);
      else if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4"));
      else b.Append(c);
    }
    return b.ToString();
  }
  static System.IO.StreamWriter output;
  static void Emit(string json) { lock (outLock) { output.WriteLine(json); output.Flush(); } }

  static string ProcName(uint pid) {
    string n;
    if (procs.TryGetValue(pid, out n)) return n;
    try { n = Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; }
    procs[pid] = n;
    return n;
  }

  static List<KeyValuePair<IntPtr, string>> Targets() {
    var list = new List<KeyValuePair<IntPtr, string>>();
    EnumWindows((h, p) => {
      if (GetWindowTextLength(h) == 0) return true;               // helper windows have no title; a main window hidden in the tray still counts
      var cls = new StringBuilder(64); GetClassName(h, cls, 64);
      if (cls.ToString() != "Chrome_WidgetWin_1") return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      string app = AppOf(ProcName(pid));
      if (app != null) list.Add(new KeyValuePair<IntPtr, string>(h, app));
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static readonly Condition DOC = new PropertyCondition(AutomationElement.AutomationIdProperty, "RootWebArea");
  static readonly Condition BTN = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button);

  static void Look(IntPtr h, string app, Win w) {
    AutomationElement root = AutomationElement.FromHandle(h);
    AutomationElement doc = root.FindFirst(TreeScope.Descendants, DOC);
    string title = doc != null ? (doc.Current.Name ?? "") : "";
    bool busy = false, codex = false;
    AutomationElementCollection bs = (doc ?? root).FindAll(TreeScope.Descendants, BTN);
    foreach (AutomationElement b in bs) {
      string n;
      try { n = b.Current.Name ?? ""; } catch { continue; }
      if (n.Length == 0 || n.Length > 80) continue;
      if (CODEX_MODE.IsMatch(n)) codex = true;
      else if (!busy && STOP.IsMatch(n) && !NOT_STOP.IsMatch(n)) {
        try { if (b.Current.IsOffscreen) continue; } catch { }
        busy = true;
      }
    }
    w.title = title; w.busy = busy; w.codex = codex;
  }

  /* ---------- new Outlook for Windows (olk.exe, Outlook on the web inside WebView2) ---------- */
  static List<IntPtr> OutlookWindows() {
    var list = new List<IntPtr>();
    EnumWindows((h, p) => {
      if (GetWindowTextLength(h) == 0) return true;
      var cls = new StringBuilder(64); GetClassName(h, cls, 64);
      string c = cls.ToString();
      if (c == "Outlook Host") { list.Add(h); return true; }
      if (TEST_PROC != null && c == "Chrome_WidgetWin_1") { uint pid; GetWindowThreadProcessId(h, out pid); if (ProcName(pid).ToLowerInvariant() == TEST_PROC) list.Add(h); }
      return true;
    }, IntPtr.Zero);
    return list;
  }
  static int Digits(string s) { var b = new StringBuilder(); foreach (char c in s) if (c >= '0' && c <= '9') b.Append(c); int n; return b.Length > 0 && b.Length < 8 && int.TryParse(b.ToString(), out n) ? n : 0; }
  static bool Selected(AutomationElement e) {
    try { object o; if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out o)) return ((SelectionItemPattern)o).Current.IsSelected; } catch { }
    return false;
  }
  class Mail { public string id = "", label = "", from = "", addr = "", subject = ""; public bool unread; public int stage; public AutomationElement el; }
  static string ReadOutlook(IntPtr h) {
    AutomationElement root = AutomationElement.FromHandle(h);
    AutomationElementCollection all = root.FindAll(TreeScope.Descendants, Condition.TrueCondition);
    var accs = new StringBuilder(); string acc = null, sel = null; bool wantInbox = false, inbox = false, tree = false;
    var mails = new List<Mail>(); Mail cur = null; AutomationElement doc = null;
    foreach (AutomationElement e in all) {
      ControlType ct; string name, help, aid;
      try { var c = e.Current; ct = c.ControlType; name = (c.Name ?? "").Trim(); help = (c.HelpText ?? "").Trim(); aid = c.AutomationId ?? ""; } catch { continue; }
      if (doc == null && aid == "RootWebArea") doc = e;
      if (ct == ControlType.TreeItem) {
        tree = true;
        if (EMAIL.IsMatch(help)) { acc = help.ToLowerInvariant(); wantInbox = true; continue; }
        if (acc == null) continue;                                     // Favorites: shortcuts, counted under their account
        if (wantInbox) {                                               // an account's first folder is its Inbox
          wantInbox = false;
          var m = COUNT.Match(help);
          int u = m.Success ? Digits(m.Groups[1].Value) : 0;
          if (accs.Length > 0) accs.Append(',');
          accs.Append("{\"email\":\"" + Esc(acc) + "\",\"unread\":" + u + "}");
          if (Selected(e)) { sel = acc; inbox = true; }
        } else if (sel == null && Selected(e)) { sel = acc; inbox = false; }
        continue;
      }
      if (ct == ControlType.ListItem) {
        if (mails.Count >= 40) { cur = null; continue; }
        cur = new Mail { id = aid.Length > 0 && aid.Length < 400 ? aid : "", label = name, unread = UNREAD.IsMatch(name), el = e };
        mails.Add(cur); continue;
      }
      if (cur == null || cur.stage >= 3) continue;
      if (cur.stage == 0 && EMAIL.IsMatch(help)) { cur.addr = help; cur.stage = 1; if (name.Length > 0 && name != help) { cur.from = name; cur.stage = 2; } continue; }
      if (name.Length > 0 && name.Length < 400 && ct != ControlType.Button && ct != ControlType.Image && ct != ControlType.CheckBox) {
        if (cur.stage == 1) { cur.from = name; cur.stage = 2; }
        else if (cur.stage == 2 && help.Length == 0 && name != cur.from) { cur.subject = name; cur.stage = 3; }
      }
    }
    // a row's text, line by line (sender, subject...): Outlook folds it into one label, its page keeps the lines apart
    TextPattern tp = null;
    if (doc != null) { try { object o; if (doc.TryGetCurrentPattern(TextPattern.Pattern, out o)) tp = (TextPattern)o; } catch { } }
    if (tp != null) foreach (var m in mails) {
      if (!m.unread || (m.from.Length > 0 && m.subject.Length > 0)) continue;
      try {
        var lines = new List<string>();
        foreach (string l in tp.RangeFromChild(m.el).GetText(600).Split('\n')) { string t = l.Replace("\uFFFC", "").Replace("\r", "").Trim(); if (t.Length > 0) lines.Add(t); }
        if (lines.Count > 0 && m.from.Length == 0) m.from = Untime(lines[0], m.label);
        if (lines.Count > 1 && m.subject.Length == 0) m.subject = Untime(lines[1], m.label);
      } catch { }
    }
    var items = new StringBuilder();
    foreach (var m in mails) {
      // what was read must be in the row's own label, or it came from elsewhere on the page
      string from = m.from.Length > 0 && m.label.Contains(m.from) ? m.from : "", subject = m.subject.Length > 0 && m.label.Contains(m.subject) ? m.subject : "";
      if (items.Length > 0) items.Append(',');
      items.Append("{\"id\":\"" + Esc(m.id.Length > 0 ? m.id : "h" + m.label.GetHashCode().ToString("x")) + "\",\"from\":\"" + Esc(from) + "\",\"addr\":\"" + Esc(m.addr) + "\",\"subject\":\"" + Esc(subject) +
                   "\",\"label\":\"" + Esc(m.label.Length > 300 ? m.label.Substring(0, 300) : m.label) + "\",\"unread\":" + (m.unread ? "true" : "false") + "}");
    }
    return "{\"mail\":\"app\",\"hwnd\":" + h.ToInt64() + ",\"view\":\"" + (tree ? "mail" : "other") + "\",\"accounts\":[" + accs + "],\"sel\":\"" + Esc(sel ?? "") + "\",\"inbox\":" + (inbox ? "true" : "false") + ",\"items\":[" + items + "]}";
  }
  // "Lunch tomorrow?21:40" -> "Lunch tomorrow?": the label has a space where a time or a date was glued on
  static string Untime(string line, string label) {
    for (int k = line.Length - 1; k > 0 && line.Length - k <= 24; k--) {
      string head = line.Substring(0, k).TrimEnd(), tail = line.Substring(k);
      if (head.Length > 0 && tail.IndexOfAny("0123456789".ToCharArray()) >= 0 && label.Contains(head + " " + tail)) return head;
    }
    return line;
  }
  static void OutlookLoop(int every) {
    while (true) {
      foreach (IntPtr h in OutlookWindows()) { try { Emit(ReadOutlook(h)); } catch { } }
      Thread.Sleep(every);
    }
  }

  static void Focus(long hv) {
    IntPtr h = new IntPtr(hv);
    if (!IsWindow(h)) return;
    if (IsIconic(h)) ShowWindow(h, 9); else if (!IsWindowVisible(h)) ShowWindow(h, 5);
    keybd_event(0x12, 0, 0, UIntPtr.Zero);          // a tap of Alt lets this program bring another window forward
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
  }

  [STAThread]
  static void Main(string[] args) {
    int every = 1500;
    if (args.Length > 0 && args[0] != "outlook") int.TryParse(args[0], out every);
    output = new System.IO.StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    var input = new System.IO.StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    var reader = new Thread(() => {
      string line;
      try {
        while ((line = input.ReadLine()) != null) {
          if (line.StartsWith("focus ")) { long hv; if (long.TryParse(line.Substring(6).Trim(), out hv)) Focus(hv); }
        }
      } catch { }
      Environment.Exit(0);
    });
    reader.IsBackground = true; reader.Start();
    Emit("{\"ready\":true}");
    if (args.Length > 0 && args[0] == "outlook") { int ms = 15000; if (args.Length > 1) int.TryParse(args[1], out ms); OutlookLoop(Math.Max(3000, ms)); return; }
    int round = 0;
    while (true) {
      if (++round % 40 == 0) procs.Clear();
      var seen = new HashSet<long>();
      long fg = GetForegroundWindow().ToInt64();
      foreach (var t in Targets()) {
        long hv = t.Key.ToInt64(); seen.Add(hv);
        Win w; if (!wins.TryGetValue(hv, out w)) { w = new Win { app = t.Value }; wins[hv] = w; }
        string oldTitle = w.title; bool oldBusy = w.busy, oldCodex = w.codex;
        try { Look(t.Key, t.Value, w); } catch { continue; }
        if (!w.sent || w.title != oldTitle || w.busy != oldBusy || w.codex != oldCodex) {
          w.sent = true;
          uint pid; GetWindowThreadProcessId(t.Key, out pid);
          Emit("{\"app\":\"" + w.app + "\",\"hwnd\":" + hv + ",\"pid\":" + pid + ",\"title\":\"" + Esc(w.title) + "\",\"busy\":" + (w.busy ? "true" : "false") +
               ",\"codex\":" + (w.codex ? "true" : "false") + ",\"fg\":" + (fg == hv ? "true" : "false") + "}");
        }
      }
      foreach (long hv in new List<long>(wins.Keys)) if (!seen.Contains(hv)) {
        wins.Remove(hv);
        Emit("{\"gone\":" + hv + "}");
      }
      Thread.Sleep(every);
    }
  }
}
