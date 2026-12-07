/* One legend everywhere: the same four words, colours and marks for an AI agent's state on Vulqen's ring,
   on her Agents card, in the app, in her bubbles, in Windows notifications and on the tray badge.
   Working (indigo, turning), Needs you (amber, !), Done (green, check), Failed (red, cross). */
(function () {
  "use strict";
  const word = { run: "Working", wait: "Needs you", done: "Done", err: "Failed", idle: "No news" };
  const col = { run: "#7C8CF0", wait: "#F2A93B", done: "#3FBF8F", err: "#E5534B", idle: "#B7BCD6" };
  const mark = {
    run: '<path d="M10 5.4a4.6 4.6 0 1 0 4.6 4.6" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>',
    wait: '<path d="M10 5.2v5.6" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/><circle cx="10" cy="14.3" r="1.25" fill="#fff"/>',
    done: '<path d="M6 10.3l2.7 2.7 5.4-5.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    err: '<path d="M7 7l6 6M13 7l-6 6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
    idle: '<path d="M6.6 10h6.8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'
  };
  const group = (s) => (s === "idle" ? "done" : word[s] ? s : "run");
  function ico(s, cls) {
    const k = word[s] ? s : "run";
    return '<svg class="st-ico st-' + k + (cls ? " " + cls : "") + '" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9.2" fill="' + col[k] + '"/>' + mark[k] + "</svg>";
  }
  // "for 3 min", "1 h 05": how long an agent has been in its state
  function since(t) {
    const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
    return m < 1 ? "just now" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0");
  }
  // its number when the same app has several agents at once ("Claude Code 2"), the app's name alone otherwise
  const num = (a) => (a && /^\d+$/.test(a.tag || "") ? a.tag : "");
  const who = (a) => (a ? a.name + (num(a) ? " " + num(a) : "") : "");
  window.VQStates = { word, col, ico, group, since, num, who, order: ["wait", "err", "run", "done"] };
})();
