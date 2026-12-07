(function () {
"use strict";
const api = window.vulqen, $ = (s) => document.querySelector(s);
let info = null, wait = 10, timer = null, done = false;
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function render() {
  if (!info) return;
  const left = Math.max(0, Math.ceil((info.end - Date.now()) / 60000));
  $("#g-left").textContent = "Focus · " + left + " min left";
  $("#g-t").textContent = "Still want to open " + info.name + "?";
  $("#g-sub").textContent = info.start ? "You started this focus at " + hhmm(info.start) + ". It ends at " + hhmm(info.end) + "." : "Your focus ends at " + hhmm(info.end) + ".";
  const b = $("#g-open");
  b.disabled = wait > 0; b.textContent = wait > 0 ? "Open anyway in " + wait + " s" : "Open anyway";
}
function answer(a) { if (done) return; done = true; clearInterval(timer); document.body.classList.remove("on"); setTimeout(() => api.gateResult(a), 220); }
$("#g-back").addEventListener("click", () => answer("back"));
$("#g-open").addEventListener("click", () => { if (wait <= 0) answer("allow"); });
addEventListener("keydown", (e) => { if (e.key === "Escape") answer("back"); });
api.onGate((d) => {
  info = d; wait = d.wait != null ? d.wait : 10; done = false;
  render();
  requestAnimationFrame(() => { document.body.classList.add("on"); $("#g-back").focus(); });
  clearInterval(timer);
  timer = setInterval(() => { wait = Math.max(0, wait - 1); render(); }, 1000);
});
window.__gateTest = { info: () => ({ info, wait, title: $("#g-t").textContent, left: $("#g-left").textContent, open: $("#g-open").textContent }), answer };
})();
