// Tests for the wire router (no browser):  node web/hw_route_test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const load = (files) => { const ctx = { window: {}, console }; vm.createContext(ctx); for (const f of ["i18n.js", ...files]) vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f }); return ctx.window; };
const R = load(["hw_route.js"]).HwRoute;

let passed = 0;
function t(name, fn) { fn(); passed++; console.log("ok -", name); }
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }

const DV = { R: [1, 0], B: [0, 1], L: [-1, 0], T: [0, -1] };
const sgn = (v) => (v > 1e-9 ? 1 : v < -1e-9 ? -1 : 0);
const hits = (a, b, r) => (a[1] === b[1]
  ? r.t < a[1] && a[1] < r.b && Math.max(a[0], b[0]) > r.l && Math.min(a[0], b[0]) < r.r
  : r.l < a[0] && a[0] < r.r && Math.max(a[1], b[1]) > r.t && Math.min(a[1], b[1]) < r.b);

/** wires of one net: explicit net or a shared end point (same rule as the router) */
function nets(wires) {
  const p = wires.map((_, i) => i), f = (i) => (p[i] === i ? i : (p[i] = f(p[i]))), seen = new Map();
  wires.forEach((w, i) => { for (const k of [w.from.x + "," + w.from.y, w.to.x + "," + w.to.y, ...(w.net != null ? ["n" + w.net] : [])]) { if (seen.has(k)) p[f(i)] = f(seen.get(k)); else seen.set(k, i); } });
  return wires.map((_, i) => f(i));
}

/** every rule of the task; returns { overlaps } and throws on any other problem */
function verify(input, res, o = {}) {
  const m = input.margin ?? input.grid ?? 10, stub = input.stub ?? input.grid ?? 10, failed = new Set(res.failed);
  const rects = input.obstacles.map((r) => ({ id: r.id, l: r.x - m, t: r.y - m, r: r.x + r.w + m, b: r.y + r.h + m }));
  const segs = [];
  for (const w of input.wires) {
    const pts = res.paths[w.id];
    assert(Array.isArray(pts) && pts.length >= 2, `${w.id}: has a path`);
    assert(pts[0][0] === w.from.x && pts[0][1] === w.from.y, `${w.id}: starts on the from pin`);
    assert(pts.at(-1)[0] === w.to.x && pts.at(-1)[1] === w.to.y, `${w.id}: ends on the to pin`);
    const ss = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      assert((a[0] === b[0]) !== (a[1] === b[1]), `${w.id}: segment ${i} axis-aligned and not empty ${JSON.stringify([a, b])}`);
      ss.push([a, b]);
    }
    const [fx, fy] = DV[w.from.dir], [tx, ty] = DV[w.to.dir], s0 = ss[0], sN = ss.at(-1);
    assert(sgn(s0[1][0] - s0[0][0]) === fx && sgn(s0[1][1] - s0[0][1]) === fy, `${w.id}: first segment leaves the pin to ${w.from.dir}`);
    assert(sgn(sN[0][0] - sN[1][0]) === tx && sgn(sN[0][1] - sN[1][1]) === ty, `${w.id}: last segment enters the pin from ${w.to.dir}`);
    assert(Math.abs(s0[1][0] - s0[0][0]) + Math.abs(s0[1][1] - s0[0][1]) >= stub - 1e-9, `${w.id}: stub at least ${stub}`);
    if (!failed.has(w.id)) {
      ss.forEach(([a, b], i) => rects.forEach((r) => {
        if ((i === 0 && r.id === w.from.owner) || (i === ss.length - 1 && r.id === w.to.owner)) return;   // own part, exit stub only
        assert(!hits(a, b, r), `${w.id}: segment ${i} ${JSON.stringify([a, b])} runs through ${r.id}`);
      }));
      if (o.bounds) for (const p of pts) assert(p[0] >= o.bounds.x && p[0] <= o.bounds.x + o.bounds.w && p[1] >= o.bounds.y && p[1] <= o.bounds.y + o.bounds.h, `${w.id}: inside bounds ${p}`);
    }
    segs.push(ss);
  }
  const net = nets(input.wires);
  let overlaps = 0;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    if (net[i] === net[j]) continue;
    for (const [a, b] of segs[i]) for (const [c, d] of segs[j]) {
      if (a[1] === b[1] && c[1] === d[1] && a[1] === c[1]) { if (Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) - Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) > 1e-9) overlaps++; }
      else if (a[0] === b[0] && c[0] === d[0] && a[0] === c[0]) { if (Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) - Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) > 1e-9) overlaps++; }
    }
  }
  return { overlaps };
}
const bends = (pts) => pts.length - 2;

t("detour: a wall between two parts is gone around, never crossed", () => {
  const input = { grid: 10, margin: 10, obstacles: [{ id: "a", x: 0, y: 0, w: 100, h: 60 }, { id: "b", x: 400, y: 0, w: 100, h: 60 }, { id: "wall", x: 220, y: -120, w: 40, h: 300 }],
    wires: [{ id: "w", from: { x: 100, y: 30, dir: "R", owner: "a" }, to: { x: 400, y: 30, dir: "L", owner: "b" } }] };
  const res = R.routeAll(input);
  verify(input, res);
  assert(res.failed.length === 0, "routed");
  assert(bends(res.paths.w) >= 4, "goes around: " + JSON.stringify(res.paths.w));
});

t("straight shot when nothing is in the way", () => {
  const input = { grid: 10, obstacles: [{ id: "a", x: 0, y: 0, w: 100, h: 60 }, { id: "b", x: 400, y: 0, w: 100, h: 60 }],
    wires: [{ id: "w", from: { x: 100, y: 30, dir: "R", owner: "a" }, to: { x: 400, y: 30, dir: "L", owner: "b" } }] };
  const res = R.routeAll(input);
  verify(input, res);
  assert(JSON.stringify(res.paths.w) === "[[100,30],[400,30]]", JSON.stringify(res.paths.w));
});

t("bus: 8 parallel wires past a block get 8 separate tracks", () => {
  const ps = Array.from({ length: 8 }, (_, i) => i);
  const input = { grid: 10, margin: 10,
    obstacles: [{ id: "part", x: 0, y: 0, w: 120, h: 200 }, { id: "board", x: 600, y: -40, w: 200, h: 320 }, { id: "block", x: 300, y: 40, w: 80, h: 400 }],
    wires: ps.map((i) => ({ id: "s" + i, from: { x: 120, y: 20 + i * 20, dir: "R", owner: "part" }, to: { x: 600, y: 10 + (7 - i) * 24, dir: "L", owner: "board" } })) };
  const res = R.routeAll(input);
  const { overlaps } = verify(input, res);
  assert(res.failed.length === 0, "all routed " + res.failed);
  assert(overlaps === 0, overlaps + " overlapping segments");
});

t("pins on the bottom / top edge (hw_art parts) leave vertically", () => {
  const input = { grid: 10, margin: 8,
    obstacles: [{ id: "mod", x: 0, y: 0, w: 200, h: 100 }, { id: "brd", x: 260, y: 300, w: 300, h: 200 }],
    wires: [0, 1, 2].map((i) => ({ id: "v" + i, from: { x: 50.8 + i * 25.4, y: 125.4, dir: "B", owner: "mod" }, to: { x: 330 + i * 25.4, y: 300, dir: "T", owner: "brd" } })) };
  const res = R.routeAll(input);
  const { overlaps } = verify(input, res);
  assert(res.failed.length === 0 && overlaps === 0, `failed ${res.failed} overlaps ${overlaps}`);
});

t("wires to one pin are one net and may share the last run; others still keep apart", () => {
  const input = { grid: 10, margin: 10,
    obstacles: [{ id: "a", x: 0, y: 0, w: 100, h: 60 }, { id: "b", x: 0, y: 200, w: 100, h: 60 }, { id: "brd", x: 400, y: 0, w: 120, h: 300 }],
    wires: [{ id: "ga", from: { x: 100, y: 20, dir: "R", owner: "a" }, to: { x: 400, y: 150, dir: "L", owner: "brd" } },
      { id: "gb", from: { x: 100, y: 220, dir: "R", owner: "b" }, to: { x: 400, y: 150, dir: "L", owner: "brd" } },
      { id: "sa", from: { x: 100, y: 40, dir: "R", owner: "a" }, to: { x: 400, y: 174, dir: "L", owner: "brd" } },
      { id: "sb", from: { x: 100, y: 240, dir: "R", owner: "b" }, to: { x: 400, y: 126, dir: "L", owner: "brd" } }] };
  const res = R.routeAll(input);
  const { overlaps } = verify(input, res);
  assert(res.failed.length === 0 && overlaps === 0, `failed ${res.failed} overlaps ${overlaps}`);
});

t("no way out: plain L fallback, marked failed, still leaves the pin the right way", () => {
  const input = { grid: 10, margin: 10,
    obstacles: [{ id: "p", x: 0, y: 0, w: 50, h: 50 }, { id: "q", x: 400, y: 0, w: 50, h: 50 },
      { id: "top", x: -100, y: -100, w: 300, h: 40 }, { id: "bot", x: -100, y: 110, w: 300, h: 40 }, { id: "lft", x: -100, y: -100, w: 40, h: 250 }, { id: "rgt", x: 150, y: -100, w: 40, h: 250 }],
    wires: [{ id: "x", from: { x: 50, y: 25, dir: "R", owner: "p" }, to: { x: 400, y: 25, dir: "L", owner: "q" } }] };
  const res = R.routeAll(input);
  assert(res.failed.length === 1 && res.failed[0] === "x", "marked failed: " + JSON.stringify(res.failed));
  verify(input, res);
});

// ---------- random layout: 30 parts on 3000 x 2000, 40 wires ----------
function rnd(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function layout(seed) {
  const r = rnd(seed), grid = 20, margin = 10, gap = 70, obstacles = [];
  while (obstacles.length < 30) {
    const w = 80 + Math.floor(r() * 160), h = 60 + Math.floor(r() * 140), x = 40 + Math.floor(r() * (3000 - w - 80)), y = 40 + Math.floor(r() * (2000 - h - 80));
    if (obstacles.some((o) => x < o.x + o.w + gap && o.x < x + w + gap && y < o.y + o.h + gap && o.y < y + h + gap)) continue;
    obstacles.push({ id: "o" + obstacles.length, x, y, w, h });
  }
  const used = new Set(), pin = (o) => {
    for (;;) {
      const side = "TBLR"[Math.floor(r() * 4)], horiz = side === "T" || side === "B", span = horiz ? o.w : o.h, k = Math.floor(r() * Math.floor((span - 10) / 13));
      const x = horiz ? o.x + 5 + k * 13 : side === "L" ? o.x : o.x + o.w, y = horiz ? (side === "T" ? o.y : o.y + o.h) : o.y + 5 + k * 13;
      if (used.has(x + "," + y)) continue;
      used.add(x + "," + y);
      return { x, y, dir: side, owner: o.id };
    }
  };
  const wires = [];
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(r() * 30); let b = Math.floor(r() * 29); if (b >= a) b++;
    wires.push({ id: "w" + i, from: pin(obstacles[a]), to: pin(obstacles[b]) });
  }
  return { grid, margin, obstacles, wires, bounds: { x: 0, y: 0, w: 3000, h: 2000 } };
}

let timing = "";
t("40 wires among 30 parts on 3000 x 2000: valid, no overlaps, deterministic, under 100 ms", () => {
  const input = layout(7);
  const t0 = performance.now(); const res = R.routeAll(input); const cold = performance.now() - t0;
  const { overlaps } = verify(input, res, { bounds: input.bounds });
  assert(res.failed.length === 0, "failed: " + res.failed);
  assert(overlaps === 0, overlaps + " overlapping segments");
  const t1 = performance.now(); const again = R.routeAll(layout(7)); const warm = performance.now() - t1;
  assert(JSON.stringify(again) === JSON.stringify(res), "same input -> same output");
  timing = `40 wires / 30 parts / 3000x2000: ${cold.toFixed(1)} ms first run, ${warm.toFixed(1)} ms second run`;
  console.log("   " + timing);
  // best of several runs: a single run also measures what else the computer is doing
  let best = Math.min(cold, warm);
  for (let i = 0; i < 4 && best >= 100; i++) { const a = performance.now(); R.routeAll(layout(7)); best = Math.min(best, performance.now() - a); }
  assert(best < 100, `too slow: best of the runs ${best.toFixed(1)} ms`);
});

t("more random layouts: every wire valid, no overlaps", () => {
  let n = 0, ov = 0, fl = 0;
  for (const seed of [1, 2, 3, 4, 5, 11, 23, 42]) { const input = layout(seed); const res = R.routeAll(input); ov += verify(input, res, { bounds: input.bounds }).overlaps; fl += res.failed.length; n += input.wires.length; }
  assert(fl === 0 && ov === 0, `${n} wires: failed ${fl}, overlaps ${ov}`);
});

// ---------- the builder canvas itself (geometry copied from builder.js renderCanvas) ----------
t("builder canvas: parts both sides, auto-wired, routed with the glue from the report", () => {
  const win = load(["hw_catalog.js", "hw_rules.js", "builder.js"]);
  const { BOARD, PARTS, HEADER, autoWire, newPart } = win.DeviceBuilder;
  const MM = 24 / 2.54, W = 1100;
  const bw = (BOARD.size_mm?.[0] ?? 28) * MM, bh = (BOARD.size_mm?.[1] ?? 51.5) * MM, rowGap = (BOARD.row_spacing_mm ?? 25.4) * MM, bx = W / 2 - bw / 2, by = 40;
  const G = { W, H: by + bh + 70, bw, bh, bx, by, rowL: W / 2 - rowGap / 2, rowR: W / 2 + rowGap / 2, firstY: by + (BOARD.first_pin_mm ?? 10.2) * MM, pitch: 24 };
  const hpos = (h) => ({ x: h.side === "L" ? G.rowL : G.rowR, y: G.firstY + h.i * G.pitch });
  const BOX_W = 176, PIN_DY = 20, BOX_HEAD = 30;
  const variantOf = (p) => PARTS[p.type].variants[p.variant] || PARTS[p.type].variants[PARTS[p.type].defaultVariant];
  const boxH = (p) => BOX_HEAD + Math.max(1, variantOf(p).pins.length) * PIN_DY + 8;
  const sideOf = (p) => ((p.x || 0) + BOX_W / 2 < G.W / 2 ? "L" : "R");
  const ppos = (p, idx) => { const s = sideOf(p); return { x: s === "L" ? p.x + BOX_W : p.x, y: p.y + BOX_HEAD + idx * PIN_DY + 10, s }; };
  const parts = [];
  for (const type of ["dht22", "relay", "led", "pot", "ds18b20", "bme280"]) {   // like place(): alternate columns, stack downwards
    const col = parts.length % 2 ? "R" : "L", x = col === "L" ? 24 : G.W - 24 - BOX_W;
    const y = parts.filter((p) => sideOf(p) === col).reduce((m, p) => Math.max(m, p.y + boxH(p) + 14), 24);
    const p = newPart(parts, type, parts.length + 1, x, y); parts.push(p); autoWire(parts, p, sideOf(p));
  }
  // ---- glue (same as in the report) ----
  const obstacles = [{ id: "board", x: G.bx, y: G.by - 2, w: G.bw, h: G.bh + 6 }], wires = [];
  for (const p of parts) {
    const v = variantOf(p), s = sideOf(p), ex = v.extras || [];
    const ext = ex.some((e) => e.kind === "series") ? 56 : ex.some((e) => e.kind === "pullup") ? 30 : 0;
    obstacles.push({ id: p.uid, x: s === "L" ? p.x : p.x - ext, y: p.y, w: BOX_W + ext, h: boxH(p) });
    v.pins.forEach((pin, idx) => {
      const h = HEADER.get(p.wires[pin.name]);
      if (!h) return;
      const a = ppos(p, idx), b = hpos(h), series = ex.find((e) => e.kind === "series" && e.pin === pin.name);
      wires.push({ id: p.uid + "|" + pin.name, net: h.key,
        from: { x: series ? a.x + (s === "L" ? 56 : -56) : a.x, y: a.y, dir: s === "L" ? "R" : "L", owner: p.uid },
        to: { x: b.x, y: b.y, dir: h.side, owner: "board" } });
    });
  }
  const bounds = { x: 0, y: 0, w: G.W, h: G.H };
  const input = { obstacles, wires, grid: 12, margin: 6, bounds };
  const t0 = performance.now(); const res = R.routeAll(input); const ms = performance.now() - t0;
  const { overlaps } = verify(input, res, { bounds });
  assert(res.failed.length === 0, "failed: " + res.failed);
  assert(overlaps === 0, overlaps + " overlapping segments");
  assert(/^M[\d. L-]+$/.test(R.toPathD(res.paths[wires[0].id])), "SVG path string");
  console.log(`   builder: ${parts.length} parts, ${wires.length} wires in ${ms.toFixed(1)} ms`);
});

t("freeSpot: first item touches the edge line, later ones never overlap and keep the gaps", () => {
  for (const side of ["L", "R", "T", "B"]) {
    const col = side === "L" || side === "R", rects = [];
    let seed = 11; const rnd = (a, b) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return a + (seed % (b - a)); };
    for (let i = 0; i < 24; i++) {
      const w = rnd(120, 520), h = rnd(120, 520), edge = side === "L" ? -200 : side === "R" ? 500 : side === "T" ? -300 : 900;
      const p = R.freeSpot({ rects, w, h, side, edge, start: -40, limit: 1200, gapOut: 160, gapAlong: 140 });
      const gap = side === "L" ? edge - (p.x + w) : side === "R" ? p.x - edge : side === "T" ? edge - (p.y + h) : p.y - edge;
      assert(gap >= 0, `${side}: item ${i} crosses the edge line`);
      if (i === 0) assert(gap === 0 && (col ? p.y : p.x) === -40, `${side}: first item at ${p.x},${p.y}`);
      assert((col ? p.y : p.x) >= -40, `${side}: before start`);
      assert((col ? p.y + h : p.x + w) <= 1200 || (col ? p.y : p.x) === -40, `${side}: item ${i} past the limit`);
      for (const r of rects) {
        const dx = Math.max(r.x - (p.x + w), p.x - (r.x + r.w)), dy = Math.max(r.y - (p.y + h), p.y - (r.y + r.h));
        assert((col ? dx >= 160 || dy >= 140 : dy >= 160 || dx >= 140), `${side}: item ${i} too close (${dx}, ${dy})`);
      }
      rects.push({ x: p.x, y: p.y, w, h });
    }
  }
  const big = R.freeSpot({ rects: [], w: 300, h: 5000, side: "L", edge: 0, start: 0, limit: 1000 });
  assert(big.x === -300 && big.y === 0, "an item larger than the limit still gets a place");
});

console.log(`\nhw_route: ${passed} passed · ${timing}`);
