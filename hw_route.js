/* Orthogonal wire routing for the device builder canvas. Pure: no DOM, no dependencies (node test: hw_route_test.mjs).
 *
 * HwRoute.routeAll({ obstacles, wires, grid, margin, bounds, stub }) -> { paths: { [wireId]: [[x, y], ...] }, failed: [wireId, ...], shared, grid }
 *   obstacles: [{ id, x, y, w, h }]  parts and boards, in canvas units (grid, margin, stub use the same unit)
 *   wires:     [{ id, from: { x, y, dir, owner }, to: { x, y, dir, owner }, net? }]
 *              x, y = the pin; dir = side the wire leaves the pin: "T" up (-y), "B" down (+y), "L" (-x), "R" (+x)
 *              (no dir: the side of the owner nearest to the pin); owner = id of the obstacle the pin sits on
 *              net (optional): wires of one net may share a track (e.g. all wires to one GND pin). Wires that share
 *              an end point are put in one net automatically.
 *   grid:      track spacing (default 10). Parallel wires of different nets get separate tracks one grid step apart.
 *   margin:    clearance around every obstacle (default = grid)
 *   bounds:    { x, y, w, h } area the wires may use (default: all obstacles and pins + 4 grid steps). Always grown to
 *              reach every pin stub.
 *   stub:      shortest straight run out of a pin before the first bend (default = grid)
 *   tuning (grid steps): bend 2, cross 1, junction 12, shareFix 6, nearFix 6; per unit length: share 8, near 8;
 *   passes 2 (second pass re-routes every wire knowing all the others); maxNodes 250000 (grid is doubled above that).
 *
 * paths[id] goes from the from-pin to the to-pin with horizontal and vertical segments only. It leaves each pin in
 * the pin's dir, crosses the pin owner's rectangle (+margin) only on that first / last straight run, and never enters
 * any other obstacle (+margin). Cost = length + bends + a large penalty for running on (or right next to) a track
 * that another net already uses + a small one per crossing.
 * failed: ids (input order) with no clean route: either no path inside bounds (paths[id] is then a plain L through
 * the two stub ends) or a stub that runs into another obstacle (parts placed on top of each other).
 * shared: length of track on which wires of different nets lie on top of each other, or closer than half a grid step
 *         (0 = every wire can be followed by eye).
 * Same input -> same output. Rotation is the caller's: pass pins and dirs already rotated.
 *
 * HwRoute.toPathD(points) -> "M x y L x y ..." for an SVG <path d>.
 *
 * HwRoute.freeSpot({ rects, w, h, side, edge, start, limit, gapOut, gapAlong }) -> { x, y } of a new w×h box
 *   side: "L" | "R" = in columns left / right of x = edge, each filled downwards from y = start to y = limit
 *         "T" | "B" = in rows above / below y = edge, each filled to the right from x = start to x = limit
 *   The box touches the edge line; the next column / row starts gapOut behind the items already there. gapAlong is the
 *   room between two items of one column / row. rects = the items already placed ({ x, y, w, h }).
 */
window.HwRoute = (() => {
  "use strict";
  // local names for the globals: a global lookup is slow inside node:vm (the tests) and costs a little in browsers too
  const { abs, min, max, ceil, floor, round, sign } = Math, isNum = Number.isFinite, INF = 1 / 0;
  const DIRS = { R: 0, B: 1, L: 2, T: 3 };   // 0 +x, 1 +y, 2 -x, 3 -y
  const DEFAULTS = { grid: 10, bend: 3, cross: 0.5, junction: 12, share: 8, shareFix: 6, near: 8, nearFix: 6, passes: 2, pad: 4, maxNodes: 250000, weight: 1.1, ring: 2, every: 4 };
  const EPS = 1e-9;
  const num = (v, d) => (v == null || v === "" || !isNum(+v) ? d : +v);
  const snap = (v, g, up) => (up ? ceil(v / g - EPS) : floor(v / g + EPS)) * g;
  function upper(a, v) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] > v) hi = m; else lo = m + 1; } return lo; }   // first a[i] > v
  function lower(a, v) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] >= v) hi = m; else lo = m + 1; } return lo; }  // first a[i] >= v
  /** does the axis-aligned segment a-b run through the open inside of rectangle r {l,t,r,b}? */
  function hits(ax, ay, bx, by, r) {
    if (ay === by) return r.t < ay && ay < r.b && max(ax, bx) > r.l && min(ax, bx) < r.r;
    return r.l < ax && ax < r.r && max(ay, by) > r.t && min(ay, by) < r.b;
  }

  // usage of a track/node by nets: count, sum and sum of squares of the net ids -> "is anyone else here?" in O(1),
  // and a wire can be taken out again (rip-up) by adding it with k = -1
  // grid-sized buffers are kept between calls and cleared (allocating ~25 arrays per call costs more than routing)
  const pool = new Map();
  function take(key, Type, n) {
    let a = pool.get(key);
    if (!a || a.length < n) { a = new Type(max(n, 1024)); pool.set(key, a); }
    const v = a.subarray(0, n); v.fill(0); return v;
  }
  const mkUse = (key, n) => ({ c: take(key + "c", Int32Array, n), s: take(key + "s", Float64Array, n), q: take(key + "q", Float64Array, n) });
  function add(U, i, net, k) { U.c[i] += k; U.s[i] += k * net; U.q[i] += k * net * net; }
  function other(U, i, net) { const c = U.c[i]; return c === 0 || (U.s[i] === net * c && U.q[i] === net * net * c) ? 0 : c; }

  // search buffers kept between calls (stamps instead of clearing)
  let cap = 0, G = null, SEEN = null, DONE = null, PAR = null, stamp = 0;
  let hk = new Float64Array(4096), hv = new Int32Array(4096), hn = 0;
  function hpush(k, v) {
    if (hn === hk.length) { const k2 = new Float64Array(hn * 2), v2 = new Int32Array(hn * 2); k2.set(hk); v2.set(hv); hk = k2; hv = v2; }
    let i = hn++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  }
  function hpop() {
    const top = hv[0], k = hk[--hn], v = hv[hn];
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; }
    hk[i] = k; hv[i] = v;
    return top;
  }

  /** drop repeated points and merge straight runs (a reversal is kept, so it stays visible) */
  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      const q = out[out.length - 1];
      if (q && q[0] === p[0] && q[1] === p[1]) continue;
      if (out.length >= 2) {
        const a = out[out.length - 2];
        if ((a[0] === q[0] && q[0] === p[0] && sign(q[1] - a[1]) === sign(p[1] - q[1])) ||
            (a[1] === q[1] && q[1] === p[1] && sign(q[0] - a[0]) === sign(p[0] - q[0]))) { out[out.length - 1] = p; continue; }
      }
      out.push(p);
    }
    return out;
  }

  const r2 = (v) => round(v * 100) / 100;
  function toPathD(pts) { return pts && pts.length ? "M" + pts.map((p) => r2(p[0]) + " " + r2(p[1])).join(" L") : ""; }

  function routeAll(opt) {
    opt = opt || {};
    const P = {}; for (const k of Object.keys(DEFAULTS)) P[k] = num(opt[k], DEFAULTS[k]);
    let grid = P.grid > 0 ? P.grid : DEFAULTS.grid;
    const margin = max(0, num(opt.margin, grid));
    const stubMin = max(1e-6, num(opt.stub, grid));

    // ---- obstacles (inflated) ----
    const obs = (opt.obstacles || []).filter((o) => o && [o.x, o.y, o.w, o.h].every((v) => isNum(+v)))
      .map((o) => ({ id: o.id, l: +o.x - margin, t: +o.y - margin, r: +o.x + +o.w + margin, b: +o.y + +o.h + margin }));
    const byId = new Map();
    for (const o of obs) if (o.id != null && !byId.has(String(o.id))) byId.set(String(o.id), o);

    // ---- wires and their end points ----
    const ok = (e) => e && isNum(+e.x) && isNum(+e.y);
    const W = [];
    (opt.wires || []).forEach((w, k) => {
      if (!w || !ok(w.from) || !ok(w.to)) return;
      const end = (e) => {
        const r = e.owner != null ? byId.get(String(e.owner)) || null : null, x = +e.x, y = +e.y;
        let d = DIRS[String(e.dir || "").toUpperCase()];
        if (d == null) d = r ? [r.r - x, r.b - y, x - r.l, y - r.t].reduce((m, v, i, a) => (abs(v) < abs(a[m]) ? i : m), 0) : 0;
        return { x, y, d, r };
      };
      W.push({ id: w.id != null ? w.id : String(k), k, net: w.net, a: end(w.from), b: end(w.to) });
    });

    // ---- area and grid ----
    let x0 = INF, y0 = INF, x1 = -INF, y1 = -INF;
    const grow = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    const B = opt.bounds;
    if (B && [B.x, B.y, B.w, B.h].every((v) => isNum(+v))) { x0 = +B.x; y0 = +B.y; x1 = +B.x + +B.w; y1 = +B.y + +B.h; }
    else {
      for (const o of obs) { grow(o.l, o.t); grow(o.r, o.b); }
      for (const w of W) { grow(w.a.x, w.a.y); grow(w.b.x, w.b.y); }
      if (!isNum(x0)) { x0 = y0 = 0; x1 = y1 = grid; }
      const pad = P.pad * grid + stubMin; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    }
    for (const w of W) { grow(w.a.x, w.a.y); grow(w.b.x, w.b.y); }
    while (((x1 - x0) / grid + 3) * ((y1 - y0) / grid + 3) > P.maxNodes) grid *= 2;

    // stub end ("port") of a pin: straight out in dir, past the owner (+margin) and at least stubMin, on a grid line
    for (const w of W) for (const e of [w.a, w.b]) {
      const r = e.r, { x, y, d } = e;
      let lim;
      if (d === 0) { lim = x + stubMin; if (r && r.t < y && y < r.b && r.r > x) lim = max(lim, r.r); e.px = snap(lim, grid, true); e.py = y; }
      else if (d === 2) { lim = x - stubMin; if (r && r.t < y && y < r.b && r.l < x) lim = min(lim, r.l); e.px = snap(lim, grid, false); e.py = y; }
      else if (d === 1) { lim = y + stubMin; if (r && r.l < x && x < r.r && r.b > y) lim = max(lim, r.b); e.py = snap(lim, grid, true); e.px = x; }
      else { lim = y - stubMin; if (r && r.l < x && x < r.r && r.t < y) lim = min(lim, r.t); e.py = snap(lim, grid, false); e.px = x; }
      e.len = abs(e.px - x) + abs(e.py - y);
      e.bad = obs.some((o) => o !== r && hits(x, y, e.px, e.py, o));
      grow(e.px, e.py);
    }

    // grid lines: every grid step + the line of each pin's stub
    const xa = [], ya = [];
    for (let k = ceil(x0 / grid - EPS); k * grid <= x1 + EPS; k++) xa.push(k * grid);
    for (let k = ceil(y0 / grid - EPS); k * grid <= y1 + EPS; k++) ya.push(k * grid);
    for (const w of W) for (const e of [w.a, w.b]) { xa.push(e.px); ya.push(e.py); if (e.d & 1) xa.push(e.x); else ya.push(e.y); }
    const xs = Float64Array.from(new Set(xa)).sort(), ys = Float64Array.from(new Set(ya)).sort();
    const nx = xs.length, ny = ys.length, N = nx * ny;
    const xi = new Map(), yi = new Map();
    xs.forEach((v, i) => xi.set(v, i)); ys.forEach((v, i) => yi.set(v, i));
    // tracks closer than half a step count as "the same place" for other nets
    const nearD = grid * 0.5, nrLo = new Int32Array(ny), nrHi = new Int32Array(ny), ncLo = new Int32Array(nx), ncHi = new Int32Array(nx);
    for (let i = 0; i < ny; i++) { let a = i, b = i; while (a > 0 && ys[i] - ys[a - 1] < nearD) a--; while (b < ny - 1 && ys[b + 1] - ys[i] < nearD) b++; nrLo[i] = a; nrHi[i] = b; }
    for (let i = 0; i < nx; i++) { let a = i, b = i; while (a > 0 && xs[i] - xs[a - 1] < nearD) a--; while (b < nx - 1 && xs[b + 1] - xs[i] < nearD) b++; ncLo[i] = a; ncHi[i] = b; }

    // ---- blocked edges: hB[iy*nx+ix] = edge (ix,iy)-(ix+1,iy); vB[iy*nx+ix] = edge (ix,iy)-(ix,iy+1) ----
    const hB = take("hB", Uint8Array, N), vB = take("vB", Uint8Array, N);
    for (const o of obs) {
      const ia = max(0, upper(xs, o.l) - 1), ib = min(nx - 2, lower(xs, o.r) - 1);
      for (let iy = upper(ys, o.t), e = lower(ys, o.b); iy < e; iy++) for (let ix = ia; ix <= ib; ix++) if (xs[ix] < o.r && xs[ix + 1] > o.l) hB[iy * nx + ix] = 1;
      const ja = max(0, upper(ys, o.t) - 1), jb = min(ny - 2, lower(ys, o.b) - 1);
      for (let ix = upper(xs, o.l), e = lower(xs, o.r); ix < e; ix++) for (let iy = ja; iy <= jb; iy++) if (ys[iy] < o.b && ys[iy + 1] > o.t) vB[iy * nx + ix] = 1;
    }

    const hU = mkUse("hU", N), vU = mkUse("vU", N), hN = mkUse("hN", N), vN = mkUse("vN", N), nH = mkUse("nH", N), nV = mkUse("nV", N), nT = mkUse("nT", N);

    // ---- nets: explicit net, or shared end point ----
    const par = W.map((_, i) => i);
    const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const join = (i, j) => { i = find(i); j = find(j); if (i !== j) par[max(i, j)] = min(i, j); };
    const seenKey = new Map();
    W.forEach((w, i) => {
      const keys = [w.a.x + "," + w.a.y, w.b.x + "," + w.b.y];
      if (w.net != null) keys.push("net:" + String(w.net));
      for (const key of keys) { if (seenKey.has(key)) join(i, seenKey.get(key)); else seenKey.set(key, i); }
    });
    W.forEach((w, i) => { w.net = find(i) + 1; });

    // ---- stubs: nobody runs along them or through the pin; crossing one costs like crossing a wire ----
    for (const w of W) for (const e of [w.a, w.b]) {
      const net = w.net;
      if (!(e.d & 1)) {
        const iy = yi.get(e.y), lo = min(e.x, e.px), hi = max(e.x, e.px);
        for (let ix = 0; ix < nx - 1; ix++) if (xs[ix] < hi && xs[ix + 1] > lo) { hB[iy * nx + ix] = 1; for (let r = nrLo[iy]; r <= nrHi[iy]; r++) if (r !== iy) add(hN, r * nx + ix, net, 1); }
        for (let ix = 0; ix < nx; ix++) if (xs[ix] > lo && xs[ix] < hi) add(nH, iy * nx + ix, net, 1);
        const j = xi.get(e.x);
        if (j != null) { add(nT, iy * nx + j, net, 1); if (e.px > e.x) { if (j > 0) hB[iy * nx + j - 1] = 1; } else if (j < nx - 1) hB[iy * nx + j] = 1; }
      } else {
        const ix = xi.get(e.x), lo = min(e.y, e.py), hi = max(e.y, e.py);
        for (let iy = 0; iy < ny - 1; iy++) if (ys[iy] < hi && ys[iy + 1] > lo) { vB[iy * nx + ix] = 1; for (let c = ncLo[ix]; c <= ncHi[ix]; c++) if (c !== ix) add(vN, iy * nx + c, net, 1); }
        for (let iy = 0; iy < ny; iy++) if (ys[iy] > lo && ys[iy] < hi) add(nV, iy * nx + ix, net, 1);
        const j = yi.get(e.y);
        if (j != null) { add(nT, j * nx + ix, net, 1); if (e.py > e.y) { if (j > 0) vB[(j - 1) * nx + ix] = 1; } else if (j < ny - 1) vB[j * nx + ix] = 1; }
      }
      e.node = yi.get(e.py) * nx + xi.get(e.px);
      add(nT, e.node, net, 1);
    }

    // ---- where a wire may turn: near obstacles and stub ends (K tracks), on every EVERY-th grid line, along the pin
    // lines, and next to wires already placed (so the next free track is always there). Anywhere else a turn costs the
    // same a little further on, so this only drops equal twins and keeps the search small. A wire that finds no way
    // like this is searched again with turns allowed everywhere.
    const TM = take("TM", Uint8Array, N), DM = take("DM", Int32Array, N), colT = new Uint8Array(nx), rowT = new Uint8Array(ny);
    const KR = P.ring * grid, EV = max(1, round(P.every)), LN = 1;
    xs.forEach((v, i) => { const k = round(v / grid); if (abs(k * grid - v) < 1e-6 * grid && k % EV === 0) colT[i] = 1; });
    ys.forEach((v, i) => { const k = round(v / grid); if (abs(k * grid - v) < 1e-6 * grid && k % EV === 0) rowT[i] = 1; });
    const area = (l, t, r, b) => {
      const ia = lower(xs, l - EPS), ib = upper(xs, r + EPS);
      for (let iy = lower(ys, t - EPS), e = upper(ys, b + EPS); iy < e; iy++) TM.fill(1, iy * nx + ia, iy * nx + ib);
    };
    for (const o of obs) area(o.l - KR, o.t - KR, o.r + KR, o.b + KR);
    for (const w of W) for (const e of [w.a, w.b]) { area(e.px - KR, e.py - KR, e.px + KR, e.py + KR); }

    // ---- search ----
    if (cap < N * 4) { cap = N * 4; G = new Float64Array(cap); SEEN = new Int32Array(cap); DONE = new Int32Array(cap); PAR = new Int32Array(cap); }
    const WT = max(1, P.weight), BEND = P.bend * grid, CROSS = P.cross * grid, JUNC = P.junction * grid, SH = P.share, SHF = P.shareFix * grid, NR = P.near, NRF = P.nearFix * grid;

    const hUc = hU.c, vUc = vU.c, hNc = hN.c, vNc = vN.c, nHc = nH.c, nVc = nV.c, nTc = nT.c;

    function search(w, free) {
      stamp++; hn = 0;
      const net = w.net, start = w.a.node, goal = w.b.node, d1 = w.b.d, aEnd = (d1 + 2) & 3, tail = w.b.len;
      const goalX = goal % nx, goalY = (goal / nx) | 0, gx = xs[goalX], gy = ys[goalY], pinX = w.b.x, pinY = w.b.y;
      // lower bound of the cost to go: length to the stub end + the fewest bends that can still arrive along aEnd
      // (exact for an empty plane, so the search stays optimal); a tiny pull toward the goal breaks ties
      const est = (x, y, d) => {
        const dx = pinX - x, dy = pinY - y, ax = aEnd === 0 ? dx : aEnd === 2 ? -dx : aEnd === 1 ? dy : -dy, off = aEnd & 1 ? dx : dy;
        let nb;
        if (d === aEnd) nb = ax > 0 ? (off === 0 ? 0 : 2) : 4;
        else if (d === d1) nb = off === 0 ? 4 : 2;
        else nb = ax > 0 && (d === 0 ? dx : d === 2 ? -dx : d === 1 ? dy : -dy) >= 0 ? 1 : 3;
        return abs(x - gx) + abs(y - gy) + tail + nb * BEND;
      };
      const s0 = start * 4 + w.a.d;
      G[s0] = 0; SEEN[s0] = stamp; PAR[s0] = -1;
      hpush(est(xs[start % nx], ys[(start / nx) | 0], w.a.d), s0);
      let best = INF, bestS = -1;
      while (hn) {
        if (hk[0] >= best) break;
        const s = hpop();
        if (DONE[s] === stamp) continue;
        DONE[s] = stamp;
        const gs = G[s], u = s >> 2, din = s & 3;
        const fH = nHc[u] !== 0 && other(nH, u, net) !== 0, fV = nVc[u] !== 0 && other(nV, u, net) !== 0, fT = nTc[u] !== 0 && other(nT, u, net) !== 0;
        if (u === goal && din !== d1) {   // last run into the pin is opposite to the pin's dir
          let c = gs + tail;
          if (din !== aEnd) c += BEND + (fH || fV ? JUNC : 0);
          if (c < best) { best = c; bestS = s; }
        }
        const uy = (u / nx) | 0, ux = u - uy * nx, back = (din + 2) & 3;
        for (let dout = 0; dout < 4; dout++) {
          if (dout === back) continue;
          const horiz = (dout & 1) === 0;
          let c;
          if (dout !== din) {
            if (!free && TM[u] === 0 && DM[u] === 0 && !(horiz ? rowT[uy] || uy === goalY : colT[ux] || ux === goalX)) continue;
            c = BEND + (fH || fV || fT ? JUNC : 0);
          } else c = ((horiz ? fV : fH) ? CROSS : 0) + (fT ? JUNC : 0);
          // run straight to the next node where something can happen (a turn is allowed there, or the goal)
          let v = u, ix = ux, iy = uy, e, len, k;
          for (;;) {
            if (dout === 0) { if (ix === nx - 1 || hB[v]) { v = -1; break; } e = v; len = xs[ix + 1] - xs[ix]; v++; ix++; }
            else if (dout === 2) { if (ix === 0 || hB[v - 1]) { v = -1; break; } e = v - 1; len = xs[ix] - xs[ix - 1]; v--; ix--; }
            else if (dout === 1) { if (iy === ny - 1 || vB[v]) { v = -1; break; } e = v; len = ys[iy + 1] - ys[iy]; v += nx; iy++; }
            else { if (iy === 0 || vB[v - nx]) { v = -1; break; } e = v - nx; len = ys[iy] - ys[iy - 1]; v -= nx; iy--; }
            c += len;
            if (horiz) { if (hUc[e] !== 0 && (k = other(hU, e, net))) c += len * SH * k + SHF; if (hNc[e] !== 0 && other(hN, e, net)) c += len * NR + NRF; }
            else { if (vUc[e] !== 0 && (k = other(vU, e, net))) c += len * SH * k + SHF; if (vNc[e] !== 0 && other(vN, e, net)) c += len * NR + NRF; }
            if (free || v === goal || TM[v] !== 0 || DM[v] !== 0 || (horiz ? colT[ix] || ix === goalX : rowT[iy] || iy === goalY)) break;
            if (horiz ? nVc[v] !== 0 && other(nV, v, net) : nHc[v] !== 0 && other(nH, v, net)) c += CROSS;   // passing straight through
            if (nTc[v] !== 0 && other(nT, v, net)) c += JUNC;
          }
          if (v < 0) continue;
          const t = v * 4 + dout;
          if (DONE[t] === stamp) continue;
          const ng = gs + c;
          if (SEEN[t] === stamp && ng >= G[t]) continue;
          SEEN[t] = stamp; G[t] = ng; PAR[t] = s;
          hpush(ng * (1 - 1e-9) + WT * est(xs[ix], ys[iy], dout), t);
        }
      }
      if (bestS < 0) return null;
      const stops = [];
      for (let s = bestS; s >= 0; s = PAR[s]) stops.push(s >> 2);
      stops.reverse();
      const nodes = [stops[0]];   // fill in the nodes between the stops
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i], step = ((a / nx) | 0) === ((b / nx) | 0) ? (b > a ? 1 : -1) : (b > a ? nx : -nx);
        for (let v = a + step; v !== b; v += step) nodes.push(v);
        nodes.push(b);
      }
      return nodes;
    }

    function mark(w, k) {
      const ns = w.nodes, net = w.net;
      if (!ns) return;
      for (let i = 0; i + 1 < ns.length; i++) {
        const u = ns[i], v = ns[i + 1], e = min(u, v), iy = (e / nx) | 0, ix = e - iy * nx;
        if (((u / nx) | 0) === ((v / nx) | 0)) { add(hU, e, net, k); for (let r = nrLo[iy]; r <= nrHi[iy]; r++) if (r !== iy) add(hN, r * nx + ix, net, k); }
        else { add(vU, e, net, k); for (let c = ncLo[ix]; c <= ncHi[ix]; c++) if (c !== ix) add(vN, iy * nx + c, net, k); }
      }
      for (const u of ns) {   // tracks next to this wire become places to turn
        const iy = (u / nx) | 0, ix = u - iy * nx;
        for (let r = max(0, iy - LN), re = min(ny - 1, iy + LN); r <= re; r++) for (let c = max(0, ix - LN), ce = min(nx - 1, ix + LN); c <= ce; c++) DM[r * nx + c] += k;
      }
      for (let i = 1; i + 1 < ns.length; i++) {
        const a = ns[i - 1], u = ns[i], b = ns[i + 1], row = (u / nx) | 0;
        const h1 = ((a / nx) | 0) === row, h2 = ((b / nx) | 0) === row;
        add(h1 && h2 ? nH : !h1 && !h2 ? nV : nT, u, net, k);
      }
    }

    // short wires first (they have the fewest ways around), then a second pass that re-routes each wire seeing all others
    const order = W.map((w, i) => i).sort((i, j) => {
      const a = W[i], b = W[j];
      return (abs(a.a.x - a.b.x) + abs(a.a.y - a.b.y)) - (abs(b.a.x - b.b.x) + abs(b.a.y - b.b.y)) || i - j;
    }).map((i) => W[i]);
    const route = (w) => search(w, false) || search(w, true);
    for (const w of order) { w.nodes = route(w); mark(w, 1); }
    // only a wire that touches another net (same / next-door track, a bend on it) can gain from being routed again
    function touches(w) {
      const ns = w.nodes, net = w.net;
      for (let i = 0; i + 1 < ns.length; i++) {
        const u = ns[i], v = ns[i + 1], e = min(u, v), H = ((u / nx) | 0) === ((v / nx) | 0);
        if (other(H ? hU : vU, e, net) || other(H ? hN : vN, e, net)) return true;
        if (i > 0) { const a = ns[i - 1], bent = (((a / nx) | 0) === ((u / nx) | 0)) !== H; if (other(nT, u, net) || (bent && (other(nH, u, net) || other(nV, u, net)))) return true; }
      }
      return false;
    }
    for (let pass = 1; pass < P.passes; pass++) {
      let again = 0;
      for (const w of order) { if (!w.nodes || !touches(w)) continue; again++; mark(w, -1); w.nodes = route(w) || w.nodes; mark(w, 1); }
      if (!again) break;
    }

    // ---- output ----
    const paths = {}, failed = [];
    let shared = 0;
    for (const w of W) {
      const A = [w.a.x, w.a.y], Z = [w.b.x, w.b.y], pa = [w.a.px, w.a.py], pz = [w.b.px, w.b.py];
      let pts;
      if (w.nodes) pts = [A, ...w.nodes.map((u) => { const iy = (u / nx) | 0; return [xs[u - iy * nx], ys[iy]]; }), Z];
      else pts = [A, pa, w.a.d & 1 ? [pz[0], pa[1]] : [pa[0], pz[1]], pz, Z];
      paths[w.id] = simplify(pts);
      if (!w.nodes || w.a.bad || w.b.bad) failed.push(w.id);
      const ns = w.nodes || [];
      for (let i = 0; i + 1 < ns.length; i++) {
        const u = ns[i], v = ns[i + 1], e = min(u, v), H = ((u / nx) | 0) === ((v / nx) | 0);
        if (other(H ? hU : vU, e, w.net) || other(H ? hN : vN, e, w.net)) shared += H ? abs(xs[v % nx] - xs[u % nx]) : abs(ys[(v / nx) | 0] - ys[(u / nx) | 0]);
      }
    }
    return { paths, failed, shared, grid };
  }

  function freeSpot({ rects = [], w, h, side = "L", edge = 0, start = 0, limit = INF, gapOut = 160, gapAlong = 140 }) {
    // u = distance from the edge line, away from the unit in the middle; v = along the edge
    const col = side === "L" || side === "R", su = col ? w : h, sv = col ? h : w;
    const list = rects.map((r) => {
      const u0 = side === "L" ? edge - (r.x + r.w) : side === "R" ? r.x - edge : side === "T" ? edge - (r.y + r.h) : r.y - edge;
      return { u0, u1: u0 + (col ? r.w : r.h), v0: col ? r.y : r.x, v1: col ? r.y + r.h : r.x + r.w };
    }).filter((r) => r.u1 > -gapOut);
    const us = [0, ...list.map((r) => r.u1 + gapOut)].filter((u) => u >= 0).sort((a, b) => a - b);
    const vs = [start, ...list.map((r) => r.v1 + gapAlong)].filter((v) => v >= start).sort((a, b) => a - b);
    for (const u of us) for (const v of vs) {
      if (v !== start && v + sv > limit) continue;
      if (list.some((r) => u < r.u1 + gapOut - EPS && u + su + gapOut > r.u0 + EPS && v < r.v1 + gapAlong - EPS && v + sv + gapAlong > r.v0 + EPS)) continue;
      return side === "L" ? { x: edge - u - w, y: v } : side === "R" ? { x: edge + u, y: v } : side === "T" ? { x: v, y: edge - u - h } : { x: v, y: edge + u };
    }
    return { x: edge, y: start };   // not reached: the last column is always free
  }

  return { routeAll, toPathD, simplify, freeSpot, DEFAULTS };
})();
