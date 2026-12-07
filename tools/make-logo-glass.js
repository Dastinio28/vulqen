// Glass versions of the VULQEN marks, built from the flat vectors made by make-logo.py.
// Usage: node tools/make-logo-glass.js            (reads and writes renderer/brand/)
//  - vulqen-icon-glass.svg / -maskable.svg : icon B "ruban de verre" (light glass Q on an indigo tile with a halo)
//  - vulqen-wordmark-c.svg / -c-light.svg   : wordmark C "relief doux" (letters lifted by a soft shadow, Q in glass)
//  - wordmark-c-inline.svg                  : same, colours driven by CSS variables, ids written as __U__ (made unique by apply-logo.js)
"use strict";
const fs = require("fs"), path = require("path");
const B = path.join(__dirname, "..", "renderer", "brand");
const flat = fs.readFileSync(path.join(B, "vulqen-wordmark.svg"), "utf8");
const num = (re) => Number(flat.match(re)[1]);
const LET = flat.match(/<path fill="[^"]+" d="([^"]+)"/)[1];
const QD = flat.match(/<path d="([^"]+)" fill="none"/)[1];
const SW = num(/stroke-width="([\d.]+)"/), CX = num(/<circle cx="([\d.]+)"/), CY = num(/<circle cx="[\d.]+" cy="([\d.]+)"/), DR = num(/<circle [^>]*r="([\d.]+)"/);
const [VW, VH] = flat.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
const K = SW / 71.4;                 // effects were tuned on the 1024 icon grid (stroke 71.4)
const f = (n) => (Math.round(n * 10) / 10).toString();
const stroke = (d, s, w, extra = "") => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${f(w)}" stroke-linecap="round" ${extra}/>`;
const blur = (id, s) => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${f(s)}"/></filter>`;
const stops = (list) => list.map(([o, c, a]) => `<stop offset="${o}" style="stop-color:${c};stop-opacity:${a ?? 1}"/>`).join("");

/* ---------- icon B ---------- */
function iconB(mask) {
  const Q = "M705.3 340.6A258.2 258.2 0 1 0 770.2 512M646.7 601.7L759 714.1", S = 71.4, D = 49.2, u = "b";
  const s = mask ? 0.774 : 1;      // maskable: Q inside the 80 % safe circle
  const qg = `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">
    ${stroke(Q, "#07061a", S * 1.05, `opacity=".6" transform="translate(0 26)" filter="url(#${u}b18)"`)}
    ${stroke(Q, `url(#${u}g)`, S)}
    ${stroke(Q, "#ffffff", S * .5, `opacity=".55" transform="translate(-4 -6)" filter="url(#${u}b6)"`)}
    ${stroke(Q, "#ffffff", S * .16, `opacity=".95" transform="translate(-9 -12)" filter="url(#${u}b2)"`)}
    <circle cx="512" cy="512" r="${D}" fill="url(#${u}sp)"/>
    <ellipse cx="497" cy="494" rx="15" ry="10" fill="#fff" opacity=".85" transform="rotate(-30 497 494)"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>
<clipPath id="${u}c"><rect width="1024" height="1024" rx="${mask ? 0 : 241}"/></clipPath>
<radialGradient id="${u}bg" cx=".5" cy=".18" r=".95">${stops([[0, "#4f4ca3"], [.55, "#2a2952"], [1, "#17162d"]])}</radialGradient>
<linearGradient id="${u}sh" x1="0" y1="0" x2="0" y2="1">${stops([[0, "#fff", .16], [.45, "#fff", 0]])}</linearGradient>
<linearGradient id="${u}g" gradientUnits="userSpaceOnUse" x1="260" y1="250" x2="780" y2="780">${stops([[0, "#ffffff", .96], [.5, "#cfcaff", .9], [1, "#7d74e6", .88]])}</linearGradient>
<radialGradient id="${u}sp" cx=".5" cy=".5" r=".55" fx=".34" fy=".3">${stops([[0, "#d8d3ff"], [.55, "#7a70e6"], [1, "#3f37a8"]])}</radialGradient>
${blur(u + "b18", 18)}${blur(u + "b6", 6)}${blur(u + "b2", 2.2)}</defs>
<g clip-path="url(#${u}c)"><rect width="1024" height="1024" fill="url(#${u}bg)"/><rect width="1024" height="1024" fill="url(#${u}sh)"/>${qg}
${mask ? "" : `<rect x="3" y="3" width="1018" height="1018" rx="238" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="6"/>`}</g></svg>
`;
}

/* ---------- wordmark C ---------- */
const THEMES = {
  light: { l1: "#3a3870", l2: "#20203f", ls: "#1a1840", lso: .22, q1: "#b0a9ff", q2: "#6f66de", q3: "#2b2676", q1o: 1, q2o: 1, q3o: 1, qs: "#1a1840", qso: .26, qh: .42 },
  dark:  { l1: "#ffffff", l2: "#d9d6f4", ls: "#05041a", lso: .55, q1: "#ffffff", q2: "#cfcaff", q3: "#7d74e6", q1o: .97, q2o: .92, q3o: .9, qs: "#05041a", qso: .6, qh: .55 }
};
// v(name) -> literal colour for a fixed theme, or var(--wm-name) for the inline version
function wordmarkC(u, v, opts = {}) {
  const qx0 = CX - 336, qy0 = CY - 345, qx1 = CX + 344, qy1 = CY + 355;   // Q light direction: top-left to bottom-right
  const defs = `<linearGradient id="${u}lg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${VH}">${stops([[0, v("l1")], [1, v("l2")]])}</linearGradient>
<filter id="${u}lf" x="-5%" y="-30%" width="110%" height="170%"><feDropShadow dx="0" dy="${f(18 * K / 1.225)}" stdDeviation="${f(14 * K / 1.225)}" style="flood-color:${v("ls")};flood-opacity:${v("lso")}"/></filter>
<linearGradient id="${u}qg" gradientUnits="userSpaceOnUse" x1="${f(qx0)}" y1="${f(qy0)}" x2="${f(qx1)}" y2="${f(qy1)}">${stops([[0, v("q1"), v("q1o")], [.45, v("q2"), v("q2o")], [1, v("q3"), v("q3o")]])}</linearGradient>
<radialGradient id="${u}sp" cx=".5" cy=".5" r=".55" fx=".34" fy=".3">${stops([[0, "#ddd8ff"], [.55, "#7a70e6"], [1, "#3f37a8"]])}</radialGradient>
${blur(u + "b20", 20 * K / 1.225)}${blur(u + "b7", 7 * K / 1.225)}${blur(u + "b2", 2.6 * K / 1.225)}`;
  const body = `<path d="${LET}" fill="url(#${u}lg)" filter="url(#${u}lf)"/>
${stroke(QD, v("qs"), SW * 1.05, `style="opacity:${v("qso")}" transform="translate(0 ${f(32 * K / 1.225)})" filter="url(#${u}b20)"`)}
${stroke(QD, `url(#${u}qg)`, SW)}
${stroke(QD, "#ffffff", SW * .5, `style="opacity:${v("qh")}" transform="translate(${f(-5 * K / 1.225)} ${f(-7 * K / 1.225)})" filter="url(#${u}b7)"`)}
${stroke(QD, "#ffffff", SW * .16, `opacity=".95" transform="translate(${f(-11 * K / 1.225)} ${f(-15 * K / 1.225)})" filter="url(#${u}b2)"`)}
<circle cx="${CX}" cy="${CY}" r="${DR}" fill="url(#${u}sp)"/>
<ellipse cx="${f(CX - 18)}" cy="${f(CY - 22)}" rx="18" ry="12" fill="#fff" opacity=".85" transform="rotate(-30 ${f(CX - 18)} ${f(CY - 22)})"/>`;
  return { defs, body };
}
const PADV = `-50 -20 ${VW + 100} ${VH + 130}`;   // room for the shadows in standalone files
function fixed(theme) {
  const t = THEMES[theme], w = wordmarkC("c", (n) => t[n]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${PADV}"><defs>${w.defs}</defs>${w.body}</svg>\n`;
}
const inline = (() => {
  const w = wordmarkC("__U__", (n) => `var(--wm-${n})`);
  return `<svg class="wordmark wordmark-c" viewBox="0 0 ${VW} ${VH}" role="img" aria-label="VULQEN" style="overflow:visible"><defs>${w.defs}</defs>${w.body}</svg>`;
})();
// default (light) variables + dark set, for pages that include them
const css = (sel, t) => `${sel}{${Object.entries(THEMES[t]).map(([k, v]) => `--wm-${k}:${v}`).join(";")}}`;

fs.writeFileSync(path.join(B, "vulqen-icon-glass.svg"), iconB(false));
fs.writeFileSync(path.join(B, "vulqen-icon-glass-maskable.svg"), iconB(true));
fs.writeFileSync(path.join(B, "vulqen-wordmark-c.svg"), fixed("light"));
fs.writeFileSync(path.join(B, "vulqen-wordmark-c-light.svg"), fixed("dark"));
fs.writeFileSync(path.join(B, "wordmark-c-inline.svg"), inline.replace(/\n/g, ""));
fs.writeFileSync(path.join(B, "wordmark-c.css"), css(".wordmark-c", "light") + "\n" + css(".wordmark-c.on-dark,.night .wordmark-c,html.night .wordmark-c", "dark") + "\n");
console.log("glass marks ->", B, { SW, CX, CY, DR, VW, VH });
