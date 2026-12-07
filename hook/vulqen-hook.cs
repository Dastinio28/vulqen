// vulqen-hook.exe: the small program Claude Code and Codex run each time something happens.
//   Vulqen running: the event goes to its local door (127.0.0.1, token in %APPDATA%\Vulqen\agent.json).
//   Vulqen closed:  the event waits in %APPDATA%\Vulqen\inbox.jsonl until Vulqen opens, and a finished
//                   task or a question shows right away as a Windows notification from Vulqen (its title only:
//                   what was asked or answered is never shown nor kept).
// Usage:  vulqen-hook.exe claude              Claude Code hook (event JSON on stdin)
//         vulqen-hook.exe codex <json>        Codex notify (event JSON as the last argument)
//         vulqen-hook.exe dismiss <tag>       removes Vulqen's notification about a conversation (the user marked it viewed)
//         options: --dir <data folder>  --aumid <app id>  --no-toast
// It always exits 0 and prints nothing, so an agent is never slowed down or stopped by Vulqen.
// Build: node tools/build-hook.js (csc from the .NET Framework that ships with Windows).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

static class VulqenHook {
  static readonly JavaScriptSerializer J = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 200 };
  static readonly UTF8Encoding U8 = new UTF8Encoding(false);
  static string dir, aumid = "app.veyra.beta";
  static bool toastOn = true;

  [STAThread]
  static int Main(string[] args) {
    try { Run(args); } catch (Exception e) { Log("run " + e.GetType().Name + ": " + e.Message); }
    return 0;
  }

  static void Run(string[] args) {
    string src = args.Length > 0 ? args[0].Trim().ToLowerInvariant() : "claude", body = null;
    for (int i = 1; i < args.Length; i++) {
      if (args[i] == "--dir" && i + 1 < args.Length) dir = args[++i];
      else if (args[i] == "--aumid" && i + 1 < args.Length) aumid = args[++i];
      else if (args[i] == "--no-toast") toastOn = false;
      else if (args[i].TrimStart().StartsWith("{")) body = args[i];
    }
    if (src == "dismiss") { if (args.Length > 1) Dismiss(args[1]); return; }
    if (src != "codex") src = "claude";
    if (string.IsNullOrEmpty(dir)) dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Vulqen");
    if (body == null) body = ReadStdin();
    if (string.IsNullOrWhiteSpace(body)) return;
    if (Send(src, body)) return;
    Offline(src, body);
  }

  static string ReadStdin() {
    try { using (var s = Console.OpenStandardInput()) using (var r = new StreamReader(s, U8)) return r.ReadToEnd(); }
    catch { return null; }
  }

  /* ---------- Vulqen running: hand the event over ---------- */
  static bool Send(string src, string body) {
    var cfg = ReadJsonFile(Path.Combine(dir, "agent.json"));
    if (cfg == null || !cfg.ContainsKey("port") || !cfg.ContainsKey("token")) return false;
    int pid = cfg.ContainsKey("pid") ? Convert.ToInt32(cfg["pid"]) : 0;
    if (pid > 0 && !VulqenAlive(pid)) return false;   // Windows waits about 2 s on a closed local port: skip the try when Vulqen isn't running
    try {
      ServicePointManager.Expect100Continue = false;
      var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Convert.ToInt32(cfg["port"]) + "/hook/" + src);
      req.Method = "POST"; req.Proxy = null; req.Timeout = 2500; req.ReadWriteTimeout = 2500; req.KeepAlive = false;
      req.ContentType = "application/json";
      req.Headers["X-Vulqen-Token"] = Convert.ToString(cfg["token"]);
      var data = U8.GetBytes(body);
      req.ContentLength = data.Length;
      using (var s = req.GetRequestStream()) s.Write(data, 0, data.Length);
      using (var res = (HttpWebResponse)req.GetResponse()) return (int)res.StatusCode < 300;
    } catch (Exception e) { Log("send " + e.Message); return false; }
  }

  static bool VulqenAlive(int pid) {
    try {
      var p = Process.GetProcessById(pid);
      if (p.HasExited) return false;
      var n = p.ProcessName.ToLowerInvariant();
      return n.Contains("vulqen") || n.Contains("electron");
    } catch { return false; }
  }

  /* ---------- Vulqen closed: keep the event, tell the user now ---------- */
  static void Offline(string src, string body) {
    var b = J.DeserializeObject(body) as Dictionary<string, object>;
    if (b == null) return;
    string ev = src == "claude" ? Str(b, "hook_event_name") : Str(b, "type");
    if (src == "claude" && ev != "UserPromptSubmit" && ev != "Stop" && ev != "Notification" && ev != "SessionEnd") return;   // tool calls aren't kept
    Cut(b, "prompt", 200); b.Remove("last-assistant-message"); b.Remove("last_assistant_message");
    var im = b.ContainsKey("input-messages") ? b["input-messages"] as IList : null;
    if (im != null && im.Count > 0) b["input-messages"] = new object[] { Short(im[0] as string ?? "", 200) };
    var entry = new Dictionary<string, object> { { "src", src }, { "t", Now() }, { "body", b } };
    Dictionary<string, object> tr = null;
    if (src == "claude" && ev == "Stop") {
      tr = ReadTranscript(Str(b, "transcript_path"));
      if (tr != null) entry["tr"] = tr;
    }
    Append(entry);
    if (!toastOn || !ToastWanted()) return;

    string project = Base(Str(b, "cwd") ?? Str(b, "working-directory")), title = null, l1 = "", l2 = "", id;
    if (src == "claude") {
      id = "claude:" + (Str(b, "session_id") ?? project);
      string name = tr != null ? (Str(tr, "title") ?? Str(tr, "q")) : null;
      if (ev == "Stop") {
        title = "Claude Code finished" + (project != "" ? " · " + project : "");
        l1 = name != null ? Short(name, 90) : "";
      } else if (ev == "Notification") {
        string m = Str(b, "message") ?? "", type = Str(b, "notification_type") ?? "";
        if (type == "idle_prompt" || Regex.IsMatch(m, "waiting for your input", RegexOptions.IgnoreCase)) return;   // already said when the turn ended
        title = "Claude Code needs you" + (project != "" ? " · " + project : "");
        l1 = Regex.IsMatch(m, "permission", RegexOptions.IgnoreCase) ? "It needs your permission." : "It's waiting for you.";
      }
    } else {
      id = "codex:" + (Str(b, "thread-id") ?? Str(b, "thread_id") ?? Str(b, "turn-id") ?? project);
      string q = FirstOf(b, "input-messages");
      bool ask = Regex.IsMatch(ev, "approval|permission", RegexOptions.IgnoreCase);
      title = (ask ? "Codex needs you" : "Codex finished") + (project != "" ? " · " + project : "");
      l1 = q != null ? Short(q, 90) : "";
    }
    if (title == null) return;
    Toast(title, l1, l2, "vulqen://open/" + Uri.EscapeDataString(id), id.Length > 60 ? id.Substring(id.Length - 60) : id, src);
  }

  static bool ToastWanted() {
    try {
      var s = ReadJsonFile(Path.Combine(dir, "vulqen.json"));
      var set = s != null && s.ContainsKey("settings") ? s["settings"] as Dictionary<string, object> : null;
      if (set != null && set.ContainsKey("agentToast") && set["agentToast"] is bool) return (bool)set["agentToast"];
    } catch { }
    return true;
  }

  static void Dismiss(string tag) {
    try { ToastNotificationManager.History.Remove(tag.Length > 60 ? tag.Substring(tag.Length - 60) : tag, "agents", aumid); } catch (Exception e) { Log("dismiss " + e.Message); }
  }

  // the real logo of the agent's brand, copied next to this program by Vulqen (logos\claude.png, logos\codex.png...)
  static string Logo(string brand) {
    try {
      var f = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "logos", brand + ".png");
      return File.Exists(f) ? new Uri(f).AbsoluteUri : null;
    } catch { return null; }
  }
  static void Toast(string title, string l1, string l2, string launch, string tag, string brand) {
    try {
      var sb = new StringBuilder();
      sb.Append("<toast activationType=\"protocol\" launch=\"").Append(X(launch)).Append("\"><visual><binding template=\"ToastGeneric\">");
      sb.Append("<text>").Append(X(title)).Append("</text>");
      if (l1 != "") sb.Append("<text>").Append(X(l1)).Append("</text>");
      if (l2 != "") sb.Append("<text>").Append(X(l2)).Append("</text>");
      var logo = Logo(brand);
      if (logo != null) sb.Append("<image placement=\"appLogoOverride\" src=\"").Append(X(logo)).Append("\"/>");
      sb.Append("</binding></visual><actions><action content=\"Open\" activationType=\"protocol\" arguments=\"").Append(X(launch)).Append("\"/></actions></toast>");
      var x = new XmlDocument(); x.LoadXml(sb.ToString());
      var t = new ToastNotification(x) { Tag = tag, Group = "agents" };   // a newer note on the same conversation replaces the older one
      ToastNotificationManager.CreateToastNotifier(aumid).Show(t);
    } catch (Exception e) { Log("toast " + e.Message); }
  }

  /* ---------- Claude Code transcript: title, last question, last answer ---------- */
  static Dictionary<string, object> ReadTranscript(string path) {
    try {
      if (string.IsNullOrEmpty(path) || !File.Exists(path)) return null;
      string text;
      using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
        long len = fs.Length, take = Math.Min(len, 3L * 1024 * 1024);
        fs.Seek(len - take, SeekOrigin.Begin);
        var buf = new byte[take]; int n = 0;
        while (n < take) { int r = fs.Read(buf, n, (int)(take - n)); if (r <= 0) break; n += r; }
        text = U8.GetString(buf, 0, n);
      }
      var lines = text.Split('\n');
      string title = null, q = null, lastPrompt = null;
      for (int i = lines.Length - 1; i >= 0; i--) {
        var line = lines[i];
        if (line.Length < 10) continue;
        bool isTitle = (title == null && (line.Contains("\"custom-title\"") || line.Contains("\"type\":\"summary\""))) || (lastPrompt == null && line.Contains("\"type\":\"last-prompt\""));
        bool isMsg = q == null && line.Contains("\"type\":\"user\"");
        if (!isTitle && !isMsg) continue;
        Dictionary<string, object> j;
        try { j = J.DeserializeObject(line) as Dictionary<string, object>; } catch { continue; }
        if (j == null) continue;
        string type = Str(j, "type");
        if (type == "custom-title" && title == null) { title = Str(j, "customTitle"); continue; }
        if (type == "summary" && title == null) { title = Str(j, "summary"); continue; }
        if (type == "last-prompt") { if (lastPrompt == null) lastPrompt = Str(j, "lastPrompt"); continue; }
        if (q != null || Flag(j, "isSidechain")) continue;
        var msg = j.ContainsKey("message") ? j["message"] as Dictionary<string, object> : null;
        if (msg == null) continue;
        if (type == "user") {
          if (Flag(j, "isMeta") || Flag(j, "isCompactSummary")) continue;
          string t = Texts(msg.ContainsKey("content") ? msg["content"] : null, true);
          if (t != null && t.Trim() != "" && !t.TrimStart().StartsWith("<")) q = t.Trim();
        }
        if (q != null && title != null) break;
      }
      if (q == null && lastPrompt != null && lastPrompt.Trim() != "" && !lastPrompt.TrimStart().StartsWith("<")) q = lastPrompt.Trim();   // a long turn: the question is further back than what was read
      var res = new Dictionary<string, object>();
      if (title != null) res["title"] = Short(title, 200);
      if (q != null) res["q"] = Short(q, 200);
      return res.Count > 0 ? res : null;
    } catch (Exception e) { Log("transcript " + e.Message); return null; }
  }

  // text of a message: a plain string, or the "text" blocks of a list (a user list with a tool result isn't a question)
  static string Texts(object content, bool user) {
    if (content is string) return (string)content;
    var arr = content as IList; if (arr == null) return user ? null : "";
    var sb = new StringBuilder();
    foreach (var o in arr) {
      var d = o as Dictionary<string, object>; if (d == null) continue;
      string t = Str(d, "type");
      if (user && t == "tool_result") return null;
      if (t == "text") { if (sb.Length > 0) sb.Append("\n"); sb.Append(Str(d, "text") ?? ""); }
    }
    return sb.ToString();
  }

  /* ---------- helpers ---------- */
  static void Append(Dictionary<string, object> entry) {
    var f = Path.Combine(dir, "inbox.jsonl");
    try {
      Directory.CreateDirectory(dir);
      if (File.Exists(f) && new FileInfo(f).Length > 8L * 1024 * 1024) return;
      var line = U8.GetBytes(J.Serialize(entry) + "\n");
      for (int i = 0; i < 5; i++) {
        try { using (var fs = new FileStream(f, FileMode.Append, FileAccess.Write, FileShare.Read)) fs.Write(line, 0, line.Length); return; }
        catch (IOException) { System.Threading.Thread.Sleep(60); }
      }
    } catch (Exception e) { Log("inbox " + e.Message); }
  }
  static Dictionary<string, object> ReadJsonFile(string f) {
    try { return File.Exists(f) ? J.DeserializeObject(File.ReadAllText(f, U8)) as Dictionary<string, object> : null; } catch { return null; }
  }
  static bool Flag(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v is bool && (bool)v; }
  static string Str(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) && v is string ? (string)v : null; }
  static void Cut(Dictionary<string, object> d, string k, int max) { var s = Str(d, k); if (s != null && s.Length > max) d[k] = s.Substring(0, max); }
  static string FirstOf(Dictionary<string, object> d, string k) {
    object v; if (!d.TryGetValue(k, out v)) return null;
    var a = v as IList; if (a == null || a.Count == 0) return v as string;
    return a[0] as string;
  }
  static string Base(string p) {
    if (string.IsNullOrEmpty(p)) return "";
    var parts = p.TrimEnd('\\', '/').Split('\\', '/');
    var s = parts[parts.Length - 1]; return s.Length > 40 ? s.Substring(0, 40) : s;
  }
  static string Plain(string s) {
    s = Regex.Replace(s, "```[\\s\\S]*?```", " ");
    s = Regex.Replace(s, "[*_`#>|]+", "");
    s = Regex.Replace(s, "\\[([^\\]]*)\\]\\([^)]*\\)", "$1");
    return s;
  }
  static string Short(string s, int max) {
    s = Regex.Replace(s ?? "", "\\s+", " ").Trim();
    return s.Length > max ? s.Substring(0, max - 1).TrimEnd() + "…" : s;
  }
  static string X(string s) { return (s ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;"); }
  static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }
  static void Log(string m) {
    try {
      var f = Path.Combine(dir ?? Path.GetTempPath(), "hook.log");
      if (File.Exists(f) && new FileInfo(f).Length > 64 * 1024) File.Delete(f);
      File.AppendAllText(f, DateTime.Now.ToString("s") + " " + m + "\r\n", U8);
    } catch { }
  }
}
