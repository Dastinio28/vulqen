// Puts the inline VULQEN wordmark between markers in each file given:
//   <!--wm-->...<!--/wm-->   flat wordmark (renderer/brand/wordmark-inline.svg), for sizes under ~24 px
//   <!--wmc-->...<!--/wmc--> wordmark C "relief doux" (renderer/brand/wordmark-c-inline.svg), ids made unique per copy
// Pages using <!--wmc--> need the --wm-* variables of renderer/brand/wordmark-c.css.
// Usage: node tools/apply-logo.js <file> [file...]
"use strict";
const fs = require("fs"), path = require("path");
const B = path.join(__dirname, "..", "renderer", "brand");
const flat = fs.readFileSync(path.join(B, "wordmark-inline.svg"), "utf8").trim();
const glass = fs.readFileSync(path.join(B, "wordmark-c-inline.svg"), "utf8").trim();
for (const f of process.argv.slice(2)) {
  const src = fs.readFileSync(f, "utf8");
  let n = 0, k = 0;
  let out = src.replace(/<!--wm-->[\s\S]*?<!--\/wm-->/g, () => { n++; return "<!--wm-->" + flat + "<!--/wm-->"; });
  out = out.replace(/<!--wmc-->[\s\S]*?<!--\/wmc-->/g, () => { k++; return "<!--wmc-->" + glass.replace(/__U__/g, "wmc" + k + "_") + "<!--/wmc-->"; });
  if (!n && !k) throw new Error("no <!--wm--> or <!--wmc--> marker in " + f);
  fs.writeFileSync(f, out);
  console.log(n, "flat +", k, "relief ->", f);
}
