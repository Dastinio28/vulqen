/* The bar's arc: shared by the main process (window size) and the mascot window (drawing, buttons).
   It follows her silhouette with room to spare: close over her head, wider at her sides (the ring), wider again
   under her (the timer and what she holds). Screen angles, y down: 0 = right, PI/2 = under her. */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.VQArc = make(); })(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const PITCH = 44, BAND = 24, MIN_SPAN = 2.0;            // buttons 44 px apart along the curve; never squeezed into less than ~115°
  function shape(ms) {
    const gap = 8 + ms * 0.06;                             // room between her and the glass
    return { rt: ms * 0.31 + gap + BAND, rs: ms * 0.40 + gap + BAND, rb: ms * 0.50 + gap + BAND, w: BAND };
  }
  // distance from her centre to the middle of the glass, in the direction a
  function rad(s, a) { const c = Math.cos(a), n = Math.sin(a), ry = n < 0 ? s.rt : s.rb; return 1 / Math.sqrt((c / s.rs) * (c / s.rs) + (n / ry) * (n / ry)); }
  function point(s, a) { const r = rad(s, a); return { x: r * Math.cos(a), y: r * Math.sin(a), r }; }
  // the angle reached by walking dist pixels along the curve from a (dist < 0: the other way)
  function walk(s, a, dist) {
    const dir = dist < 0 ? -1 : 1, step = 0.004 * dir;
    let p = point(s, a), d = 0, goal = Math.abs(dist);
    for (let i = 0; i < 4000 && d < goal; i++) {
      const q = point(s, a + step), len = Math.hypot(q.x - p.x, q.y - p.y);
      if (d + len >= goal) return a + step * ((goal - d) / len);
      d += len; a += step; p = q;
    }
    return a;
  }
  /* one side: left/up say where the arc opens (away from the nearest screen corner). Button 0 sits at the end over
     her head (under her feet when the arc opens downwards), its middle on the diagonal away from the corner. */
  function layout(ms, left, up, n = 5) {
    const s = shape(ms), beta = Math.atan2(up ? -1 : 1, left ? -1 : 1), sg = left === up ? 1 : -1, mid = (n - 1) / 2;
    let L = PITCH, angles = [];
    for (let k = 0; k < 2; k++) {
      angles = []; for (let i = 0; i < n; i++) angles.push(walk(s, beta, sg * (mid - i) * L));
      const span = Math.abs(angles[0] - angles[n - 1]);
      if (span >= MIN_SPAN || n < 2) break;
      L *= MIN_SPAN / span;
    }
    return { s, beta, sg, angles, a0: angles[0], a1: angles[n - 1], w: s.w };
  }
  // the glass's box around her centre
  function box(ms, left, up, n = 5) {
    const g = layout(ms, left, up, n);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k <= 48; k++) {
      const p = point(g.s, g.a0 + (g.a1 - g.a0) * k / 48);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return { x0: x0 - g.w, x1: x1 + g.w, y0: y0 - g.w, y1: y1 + g.w };
  }
  return { PITCH, BAND, shape, rad, point, walk, layout, box };
});
