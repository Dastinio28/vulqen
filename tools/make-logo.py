# Builds the VULQEN wordmark and Q symbol as pure vector SVG (no font needed at runtime).
# Usage: python tools/make-logo.py <Jost variable .ttf> <out dir>
# Letters: Jost, weight 400, tracking 0.12 em, GPOS kerning applied.
# The Q is drawn in the exact box of Jost's own "O" (same width, height and overshoots),
# so it sits on the same baseline and cap line as a real letter.
import sys, os, math, json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import RecordingPen

INK, LAV, LIGHT = "#282947", "#756fe0", "#f5f5fb"
WEIGHT, TRACK = 400, 0.12
WORD = "VULQEN"

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
font = instantiateVariableFont(TTFont(src), {"wght": WEIGHT})
upm = font["head"].unitsPerEm
gs = font.getGlyphSet()
cmap = font.getBestCmap()
hmtx = font["hmtx"]
gname = lambda ch: cmap[ord(ch)]

# ---- GPOS pair kerning (format 1 and 2, through extension lookups) ----
def kern(a, b):
    if "GPOS" not in font: return 0
    g = font["GPOS"].table
    total = 0
    for fr in g.FeatureList.FeatureRecord:
        if fr.FeatureTag != "kern": continue
        for li in fr.Feature.LookupListIndex:
            lk = g.LookupList.Lookup[li]
            for st in lk.SubTable:
                if lk.LookupType == 9: st = st.ExtSubTable
                if getattr(st, "LookupType", lk.LookupType) != 2: continue
                if not hasattr(st, "Coverage") or a not in st.Coverage.glyphs: continue
                if st.Format == 1:
                    ps = st.PairSet[st.Coverage.glyphs.index(a)]
                    for pv in ps.PairValueRecord:
                        if pv.SecondGlyph == b and pv.Value1 is not None:
                            total += getattr(pv.Value1, "XAdvance", 0) or 0
                elif st.Format == 2:
                    c1 = st.ClassDef1.classDefs.get(a, 0); c2 = st.ClassDef2.classDefs.get(b, 0)
                    v = st.Class1Record[c1].Class2Record[c2].Value1
                    if v is not None: total += getattr(v, "XAdvance", 0) or 0
        break
    return total

# ---- measure the real O: outer box, inner box, stroke ----
rec = RecordingPen(); gs[gname("O")].draw(rec)
contours, cur = [], []
for op, args in rec.value:
    cur.append((op, args))
    if op in ("closePath", "endPath"): contours.append(cur); cur = []
boxes = []
for c in contours:
    r = RecordingPen(); r.value = c; bp = BoundsPen(gs); r.replay(bp); boxes.append(bp.bounds)
boxes.sort(key=lambda b: (b[2] - b[0]) * (b[3] - b[1]), reverse=True)
oxo, oyo, oXo, oYo = boxes[0]          # outer
oxi, oyi, oXi, oYi = boxes[1]          # inner
stroke_h = ((oxi - oxo) + (oXo - oXi)) / 2
stroke_v = ((oyi - oyo) + (oYo - oYi)) / 2
SW = (stroke_h + stroke_v) / 2
CAP = font["OS/2"].sCapHeight
O_ADV = hmtx[gname("O")][0]

# ---- the Q, in O's box (font units, y up) ----
qcx, qcy = (oxo + oXo) / 2, (oyo + oYo) / 2
R_OUT = (oYo - oyo) / 2               # outer radius = O's ink height / 2 (overshoots included)
r = R_OUT - SW / 2
# reference design (64-unit grid, y down): centre (30,32), r 23, arc from (47.7,16.3) round to (53,32), tail (42,40)->(52,50), dot r 4.2 at stroke 6.1
k = r / 23.0
def P(dx, dy): return (qcx + dx * k, qcy - dy * k)      # y down offsets -> font y up
a0 = P(17.7, -15.7); a1 = P(23, 0)
# make the arc ends sit exactly on the circle
def onc(p):
    ang = math.atan2(p[1] - qcy, p[0] - qcx); return (qcx + r * math.cos(ang), qcy + r * math.sin(ang))
a0, a1 = onc(a0), onc(a1)
t0, t1 = P(12, 8), P(22, 18)
DOT = SW * 4.2 / 6.1

# ---- layout ----
TR = TRACK * upm
items, x = [], 0.0
names = [gname(c) if c != "Q" else gname("O") for c in WORD]
for i, ch in enumerate(WORD):
    items.append((ch, names[i], x))
    adv = hmtx[names[i]][0]
    x += adv + (TR if i < len(WORD) - 1 else 0)
    if i < len(WORD) - 1: x += kern(names[i], names[i + 1])

# ink bounds
xmin, xmax, ymin, ymax = 1e9, -1e9, 1e9, -1e9
for ch, gn, gx in items:
    if ch == "Q":
        b = (gx + oxo, oyo, gx + oXo, oYo)
    else:
        bp = BoundsPen(gs); gs[gn].draw(bp); bb = bp.bounds; b = (gx + bb[0], bb[1], gx + bb[2], bb[3])
    xmin, ymin, xmax, ymax = min(xmin, b[0]), min(ymin, b[1]), max(xmax, b[2]), max(ymax, b[3])
W, H = xmax - xmin, ymax - ymin
f = lambda v: ("%.1f" % v).rstrip("0").rstrip(".")
# font (x, y up) -> svg (x - xmin, ymax - y)
def S(p, gx=0): return (p[0] + gx - xmin, ymax - p[1])

letters, q = [], None
for ch, gn, gx in items:
    if ch == "Q":
        c = S((qcx, qcy), gx); s0 = S(a0, gx); s1 = S(a1, gx); u0 = S(t0, gx); u1 = S(t1, gx)
        q = dict(c=c, s0=s0, s1=s1, u0=u0, u1=u1)
        continue
    pen = SVGPathPen(gs, ntos=f)
    gs[gn].draw(TransformPen(pen, (1, 0, 0, -1, gx - xmin, ymax)))
    letters.append(pen.getCommands())

def q_markup(ring, dot):
    return (f'<path d="M{f(q["s0"][0])} {f(q["s0"][1])}A{f(r)} {f(r)} 0 1 0 {f(q["s1"][0])} {f(q["s1"][1])}M{f(q["u0"][0])} {f(q["u0"][1])}L{f(q["u1"][0])} {f(q["u1"][1])}" '
            f'fill="none" stroke="{ring}" stroke-width="{f(SW)}" stroke-linecap="round"/>'
            f'<circle cx="{f(q["c"][0])}" cy="{f(q["c"][1])}" r="{f(DOT)}" fill="{dot}"/>')

def wordmark(ink, dot, extra=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(W)} {f(H)}"{extra}>'
            f'<path fill="{ink}" d="{"".join(letters)}"/>{q_markup(ink, dot)}</svg>')

with open(os.path.join(out, "vulqen-wordmark.svg"), "w", encoding="utf-8") as fh: fh.write(wordmark(INK, LAV) + "\n")
with open(os.path.join(out, "vulqen-wordmark-light.svg"), "w", encoding="utf-8") as fh: fh.write(wordmark(LIGHT, LAV) + "\n")
# inline version: letters follow the text colour of the page
with open(os.path.join(out, "wordmark-inline.svg"), "w", encoding="utf-8") as fh:
    fh.write(wordmark("currentColor", LAV, ' class="wordmark" role="img" aria-label="VULQEN"').replace(' xmlns="http://www.w3.org/2000/svg"', ""))

# symbol alone: square box around the Q ring, 8 % margin
pad = R_OUT * 0.08
side = 2 * (R_OUT + pad)
ox_, oy_ = q["c"][0] - side / 2, q["c"][1] - side / 2
def sym(ring, dot, bg=None, scale=1.0, rx=0.235):
    # scale < 1 shrinks the Q inside its tile
    s = side / scale; x0, y0 = q["c"][0] - s / 2, q["c"][1] - s / 2
    tile = f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(s)}" height="{f(s)}" rx="{f(s * rx)}" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{f(x0)} {f(y0)} {f(s)} {f(s)}">{tile}{q_markup(ring, dot)}</svg>'
with open(os.path.join(out, "vulqen-q.svg"), "w", encoding="utf-8") as fh: fh.write(sym(INK, LAV) + "\n")
with open(os.path.join(out, "vulqen-q-light.svg"), "w", encoding="utf-8") as fh: fh.write(sym(LIGHT, LAV) + "\n")
# app icon: light Q on an indigo rounded tile (Q = 58 % of the tile)
with open(os.path.join(out, "vulqen-icon.svg"), "w", encoding="utf-8") as fh: fh.write(sym(LIGHT, LAV, INK, 0.62) + "\n")
# maskable (Android): full bleed square, Q inside the 80 % safe circle
with open(os.path.join(out, "vulqen-icon-maskable.svg"), "w", encoding="utf-8") as fh: fh.write(sym(LIGHT, LAV, INK, 0.48, 0) + "\n")

# visual check: wordmark + the real Jost "O" outlined in red where the Q stands + baseline / cap / overshoot guides
qgx = [gx for ch, gn, gx in items if ch == "Q"][0]
open_ = SVGPathPen(gs, ntos=f); gs[gname("O")].draw(TransformPen(open_, (1, 0, 0, -1, qgx - xmin, ymax)))
m = 120
guides = "".join(f'<line x1="{-m}" x2="{f(W + m)}" y1="{f(ymax - yv)}" y2="{f(ymax - yv)}" stroke="{col}" stroke-width="4" stroke-dasharray="{da}"/>'
                 for yv, col, da in ((0, "#0a8f5a", "none"), (CAP, "#0a8f5a", "none"), (oyo, "#d14", "14 10"), (oYo, "#d14", "14 10")))
check = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-m} {-m} {f(W + 2 * m)} {f(H + 2 * m)}"><rect x="{-m}" y="{-m}" width="{f(W + 2 * m)}" height="{f(H + 2 * m)}" fill="#fff"/>'
         f'{guides}<path fill="{INK}" d="{"".join(letters)}"/>{q_markup(INK, LAV)}'
         f'<path d="{open_.getCommands()}" fill="none" stroke="#d14" stroke-width="6"/></svg>')
with open(os.path.join(out, "check.svg"), "w", encoding="utf-8") as fh: fh.write(check + "\n")

# alignment report (font units, then as share of the cap height)
bpE = BoundsPen(gs); gs[gname("E")].draw(bpE)
report = {
    "upm": upm, "cap_height": CAP, "stroke_O_h": round(stroke_h, 1), "stroke_O_v": round(stroke_v, 1), "Q_stroke": round(SW, 1),
    "O_box": [oxo, oyo, oXo, oYo], "Q_ring_box": [round(qcx - R_OUT, 1), round(qcy - R_OUT, 1), round(qcx + R_OUT, 1), round(qcy + R_OUT, 1)],
    "E_box": bpE.bounds, "baseline_overshoot": oyo, "cap_overshoot": oYo - CAP,
    "kerning": {a + b: kern(gname(a) if a != "Q" else gname("O"), gname(b) if b != "Q" else gname("O")) for a, b in zip(WORD, WORD[1:])},
    "viewBox": [round(W, 1), round(H, 1)],
}
with open(os.path.join(out, "alignment.json"), "w", encoding="utf-8") as fh: json.dump(report, fh, indent=1)
print(json.dumps(report))
