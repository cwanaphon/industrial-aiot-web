/* Geometry of the device builder canvas (page #builder): where every pin name, wire, label, terminal rail and supply sits.
 * Pure: no DOM, the page only draws what comes out of here (node test: hw_scene_test.mjs).
 * Units: 0.1 mm, origin = top-left corner of the board / PLC body, rectangles = { x, y, w, h }.
 *
 * HwScene.boardUnit(def)                      board definition (hw_boards.js or the old left / right lists) -> { size, pins: [{ key, x, y, dir }] }
 * HwScene.board(B, parts, opt)                B = HwRules.board(id), parts = the saved parts
 *   -> { lay, parts: Map uid -> item, wires, failed, bounds }
 *      lay   = { u, w, h, ext, rect, pins: [{ key, x, y, dir, inner, lane, tag }] }   tag = the pin name outside the board edge
 *      item  = { g, box, rect, label }     rect = drawing + name, absolute; label = { x, y, w, sub, below, cap }, relative to the part
 *      wires = [{ id, uid, pin, key, pts, failed }]
 * HwScene.plc(L, design, opt)                 L = HwRules.plc(id)
 *   -> { geo, body, adapters, terms: Map key -> { x, y, dir, owner }, strips: [...], psu, devices: Map uid -> item, wires, failed, bounds }
 *      wires = [{ id, kind: "jumper" | "dev" | "feed", key | uid + pin, target, pot, pts, failed }]
 *      24 V, 0 V, L, N, PE are handed out by two terminal rails on the DIN rails: one above and one below the PLC. Every wire
 *      gets a way of its own; a potential used on both rails has a link between them ("feed" wires are drawn, not stored).
 * opt.quick: one routing pass (while an item is being dragged)
 * HwScene.spotPart(B, parts, p) / spotDevice(L, design, d) -> { x, y }   a free place for a new item, on the side its wires go to
 * HwScene.arrangeBoard(B, parts) / arrangePlc(L, design)                 places all of them anew, in the order of their terminals
 * HwScene.followBoard(B0, B1, parts, gap) / followPlc(before, L, design, gap)   moves the items along when the board / PLC / adapters change;
 *   an item closer than gap to another one gets a new place (same board or PLC, gap 0 = only what overlaps)
 * HwScene.settlePart(B, parts, p) / settleDevice(L, design, d)            an item put down on top of something goes to the nearest free place
 */
(() => {
  "use strict";
  const HA = window.HwArt, RT = window.HwRoute, CAT = window.HW_CATALOG, PLC = window.HW_PLC;
  if (!HA?.part || !RT || !CAT) return;
  const { min, max, abs, round } = Math;

  // ---------------- small helpers ----------------
  /** number of characters that take room (Thai vowels and tone marks above or below a letter do not) */
  const tlen = (s) => [...String(s ?? "")].filter((c) => !/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/.test(c)).length;
  const hit = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  const at = (r, x, y) => ({ x: r.x + x, y: r.y + y, w: r.w, h: r.h });
  function boundsOf(rects, wires, pad) {
    let x1 = 1 / 0, y1 = 1 / 0, x2 = -1 / 0, y2 = -1 / 0;
    const add = (x, y) => { x1 = min(x1, x); y1 = min(y1, y); x2 = max(x2, x); y2 = max(y2, y); };
    for (const r of rects) { add(r.x, r.y); add(r.x + r.w, r.y + r.h); }
    for (const w of wires) for (const [x, y] of w.pts) add(x, y);
    return { x: round(x1 - pad), y: round(y1 - pad), w: round(x2 - x1 + 2 * pad), h: round(y2 - y1 + 2 * pad) };
  }
  /** name of an item and, in a second line, what it is wired to. `room` = height kept free for it */
  function labelOf(box, name, sub, below, room, gap, extra) {
    const [x, y, w, h] = box, wide = w + extra;
    const fit = (s, top) => min(top, wide / max(1, tlen(s) * .58));
    const cap = fit(name, room * .5), capSub = sub ? fit(sub, room * .4) : 0;
    return { x: x + w / 2, y: below ? y + h + gap : y - gap - room, w: wide, h: room, name, sub, below, cap: round(cap * 10) / 10, capSub: round(capSub * 10) / 10 };
  }
  const withLabel = (box, below, room, gap) => ({ x: box[0], y: below ? box[1] : box[1] - gap - room, w: box[2], h: box[3] + gap + room });
  /** routes all wires; where the tracks are too few (wires of two nets on one track), once more with tracks closer together */
  function route(o, quick) {
    if (!o.wires.length) return { paths: {}, failed: [], shared: 0 };
    let best = RT.routeAll(quick ? { ...o, weight: 2, passes: 1 } : { ...o, weight: 1.3 });
    for (const k of quick ? [] : [.75, .55]) {
      if (!best.shared && !best.failed.length) break;
      const r = RT.routeAll({ ...o, weight: 1.3, grid: o.grid * k });
      if (r.failed.length < best.failed.length || (r.failed.length === best.failed.length && r.shared < best.shared)) best = r;
    }
    return best;
  }
  const short = (list) => (list.length > 3 ? list.slice(0, 3).join(" · ") + ` +${list.length - 3}` : list.join(" · "));

  // =====================================================================================
  // board with parts
  // =====================================================================================
  const TAG = { size: 20, dense: 16, ch: .62, pad: 5, off: 15, gap: 9 };
  const BG = { board: 240, along: 70, column: 240, room: 80, gap: 20, track: 20, settle: 50 };

  function boardUnit(def) {
    const size = def.size || def.size_mm || [28, 51.5];
    let pins = def.pins;
    if (!pins && (def.left || def.right)) {
      const lx = +(((size[0] - (def.row_spacing_mm ?? 25.4)) / 2)).toFixed(2), rx = +(size[0] - lx).toFixed(2), y0 = def.first_pin_mm ?? 10.2;
      const row = (list, side, x) => (list || []).map((p, i) => ({ ...p, key: side + i, x, y: +(y0 + i * 2.54).toFixed(2), dir: side }));
      pins = [...row(def.left, "L", lx), ...row(def.right, "R", rx)];
    }
    return { ...def, size, pins: pins || [] };
  }

  const layCache = new WeakMap();
  /** pin names outside the board: one column per side, a second one for the pins of an inner row */
  function boardLay(B) {
    if (layCache.has(B)) return layCache.get(B);
    const u = boardUnit(B.def), w = u.size[0] * 10, h = u.size[1] * 10, dense = u.pins.some((p) => p.inner), z = dense ? TAG.dense : TAG.size, th = z + 4;
    const out = u.art === "dinbox" ? 70 : 0, ext = {};   // the DIN rail sticks out left and right
    const pins = u.pins.map((p) => ({ key: p.key, label: String(p.label ?? ""), x: p.x * 10, y: p.y * 10, dir: p.dir || "L", inner: !!p.inner, tw: tlen(p.label) * z * TAG.ch + 2 * TAG.pad }));
    for (const s of ["L", "R", "T", "B"]) {
      const col = s === "L" || s === "R", v = (p) => (col ? p.y : p.x), mine = pins.filter((p) => p.dir === s);
      const base = (col ? out : 0) + TAG.off, w1 = max(0, ...mine.filter((p) => !p.inner).map((p) => p.tw)), w2 = max(0, ...mine.filter((p) => p.inner).map((p) => p.tw));
      const taken = mine.filter((p) => !p.inner).map(v);
      for (const p of mine) {
        p.lane = v(p);
        if (p.inner) {   // an inner pin leaves between two outer ones
          p.lane += [0, 12.7, -12.7].find((d) => !taken.some((t) => abs(t - v(p) - d) < 9)) ?? 0;
          taken.push(p.lane);
        }
        const a = base + (p.inner && w1 ? w1 + TAG.gap : 0);   // distance of the name from the board edge
        p.tag = col ? { x: s === "L" ? -a - p.tw : w + a, y: p.lane - th / 2, w: p.tw, h: th, size: z } : { x: p.lane - th / 2, y: s === "T" ? -a - p.tw : h + a, w: th, h: p.tw, size: z, rot: true };
      }
      ext[s] = mine.length ? base + w1 + (w2 ? (w1 ? TAG.gap : 0) + w2 : 0) + 6 : (col ? out : 0) + 20;
    }
    const lay = { u, w, h, ext, pins, byKey: new Map(pins.map((p) => [p.key, p])), rect: { x: -ext.L, y: -ext.T, w: w + ext.L + ext.R, h: h + ext.T + ext.B } };
    layCache.set(B, lay);
    return lay;
  }

  const variantOf = (p) => { const d = CAT.parts[p.type]; return d.variants[p.variant] || d.variants[d.defaultVariant]; };
  function partItem(B, p) {
    const d = CAT.parts[p.type], g = HA.part(p.type, p.variant) || { w: 200, h: 120, svg: "", pins: [] }, box = HA.box(g);
    const below = g.pins.some((q) => q.dir === "T") && !g.pins.some((q) => q.dir === "B");
    const on = variantOf(p).pins.filter((q) => q.type === "signal" && p.wires?.[q.name]).map((q) => B.HEADER.get(p.wires[q.name])?.label).filter(Boolean);
    const sub = p.type === "led_builtin" ? (B.ledGpio != null ? `GPIO${B.ledGpio}` : $t("บอร์ดนี้ไม่มี LED ธรรมดา")) : short(on);
    return { g, box, below, label: labelOf(box, d.short || d.name, sub, below, BG.room, BG.gap, 90), rect: at(withLabel(box, below, BG.room, BG.gap), p.x, p.y) };
  }
  /** the part with the room its wires need to fan out at the pins: one track for every pin */
  function partZone(B, p) {
    const it = partItem(B, p), v = variantOf(p).pins.filter((q) => q.type !== "nc").map((q) => q.name), n = (d) => min(15, it.g.pins.filter((q) => (q.dir || "B") === d && v.includes(q.name)).length) * BG.track;
    const t = n("T"), b = n("B");
    return { x: it.rect.x, y: it.rect.y - t, w: it.rect.w, h: it.rect.h + t + b };
  }

  const itemsOf = (B, parts) => new Map(parts.map((p) => [p.uid, partItem(B, p)]));
  const boardEdge = (lay, s) => (s === "L" ? lay.rect.x - BG.board : s === "R" ? lay.rect.x + lay.rect.w + BG.board : s === "T" ? lay.rect.y - BG.board : lay.rect.y + lay.rect.h + BG.board);
  function boardSides(lay) {
    const has = (s) => lay.pins.some((p) => p.dir === s && !p.inner);
    const lr = ["L", "R"].filter(has);
    return lr.length ? lr : ["T", "B"].filter(has);
  }
  /** side of the board a drawn part stands on */
  function standsOn(lay, r) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, s = boardSides(lay);
    return s.includes("T") ? (cy < lay.h / 2 ? "T" : "B") : cx < lay.w / 2 ? "L" : "R";
  }
  function pickSide(lay, B, p, rects) {
    const sides = boardSides(lay);
    if (sides.length < 2) return sides[0] || "R";
    const n = {};
    for (const q of variantOf(p).pins) { const h = p.wires?.[q.name] && lay.byKey.get(p.wires[q.name]); if (h && q.type === "signal") n[h.dir] = (n[h.dir] || 0) + 1; }
    const [a, b] = sides;
    if ((n[a] || 0) !== (n[b] || 0)) return (n[a] || 0) > (n[b] || 0) ? a : b;
    const load = { [a]: 0, [b]: 0 };   // the emptier side
    for (const r of rects) load[standsOn(lay, r)] += (a === "L" ? r.h : r.w) + BG.along;
    return load[a] < load[b] ? a : b;
  }
  function spot(lay, side, box, rects, limit) {
    const s = RT.freeSpot({ rects, w: box.w, h: box.h, side, edge: boardEdge(lay, side), start: side === "L" || side === "R" ? 0 : lay.rect.x, limit, gapOut: BG.column, gapAlong: BG.along });
    return { x: round(s.x - box.x), y: round(s.y - box.y) };
  }
  const colLimit = (lay, n) => { const k = n * 2 / boardSides(lay).length; return max(lay.h, k <= 4 ? 1550 : k <= 12 ? 2300 : 3000); };
  function spotPart(B, parts, p, sideOf) {
    const lay = boardLay(B), rects = parts.filter((q) => q !== p && q.uid !== p.uid).map((q) => partZone(B, q));
    const side = sideOf || pickSide(lay, B, p, rects);
    return spot(lay, side, partZone(B, { ...p, x: 0, y: 0 }), rects, colLimit(lay, parts.length + 1));
  }
  function arrangeBoard(B, parts) {
    const lay = boardLay(B), done = [];
    const row = (p) => { const l = variantOf(p).pins.filter((q) => q.type === "signal").map((q) => lay.byKey.get(p.wires?.[q.name])).filter(Boolean); return l.length ? l.reduce((s, h) => s + h.lane, 0) / l.length : 1e6; };
    for (const p of parts.map((q, i) => [q, row(q), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((a) => a[0])) {
      const box = partZone(B, { ...p, x: 0, y: 0 });
      Object.assign(p, spot(lay, pickSide(lay, B, p, done), box, done, colLimit(lay, parts.length)));
      done.push(at(box, p.x, p.y));
    }
  }
  /** keeps the parts where they are, only as far from the new board as they were from the old one */
  function followBoard(B0, B1, parts, gap = 20) {
    const a = boardLay(B0), b = boardLay(B1), done = [];
    for (const p of parts) {
      const s = standsOn(a, partItem(B0, p).rect);
      if (s === "L") p.x += boardEdge(b, "L") - boardEdge(a, "L");
      else if (s === "R") p.x += boardEdge(b, "R") - boardEdge(a, "R");
      else p.y += boardEdge(b, s) - boardEdge(a, s);
      p.x = round(p.x); p.y = round(p.y);
      let r = partItem(B1, p).rect;
      if (hit(r, b.rect, gap * 2) || done.some((q) => hit(r, q, gap))) { Object.assign(p, spotPart(B1, done.map((_, i) => parts[i]), p)); r = partItem(B1, p).rect; }
      done.push(r);
    }
  }

  /** nearest offset that takes rect r clear of the others (an item put down on top of something) */
  function clear(r, others, gap) {
    const free = (x, y) => !others.some((q) => hit({ ...r, x, y }, q, gap));
    if (free(r.x, r.y)) return null;
    for (let d = 20; d <= 4000; d += 20) {
      let best = null;
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8, x = round((r.x + d * Math.cos(a)) / 10) * 10, y = round((r.y + d * Math.sin(a)) / 10) * 10;
        if (free(x, y) && (!best || abs(x - r.x) + abs(y - r.y) < best.d)) best = { x: x - r.x, y: y - r.y, d: abs(x - r.x) + abs(y - r.y) };
      }
      if (best) return best;
    }
    return null;
  }
  function settlePart(B, parts, p) {
    const m = clear(partZone(B, p), [boardLay(B).rect, ...parts.filter((q) => q !== p).map((q) => partZone(B, q))], BG.settle);
    if (m) { p.x = round(p.x + m.x); p.y = round(p.y + m.y); }
    return !!m;
  }
  /** side of the board a part stands on: its header pins are the near ones */
  const sideOf = (B, p) => standsOn(boardLay(B), partItem(B, p).rect);

  function board(B, parts, opt) {
    const lay = boardLay(B), items = itemsOf(B, parts), todo = [], meta = new Map();
    const obstacles = [{ id: "board", ...lay.rect }];
    for (const p of parts) {
      const it = items.get(p.uid);
      obstacles.push({ id: p.uid, ...it.rect });
      for (const pin of variantOf(p).pins) {
        const h = p.wires?.[pin.name] && lay.byKey.get(p.wires[pin.name]), a = h && it.g.pins.find((q) => q.name === pin.name);
        if (!a) continue;
        const id = `${p.uid}|${pin.name}`, col = h.dir === "L" || h.dir === "R";
        todo.push({ id, net: h.key, from: { x: p.x + a.x, y: p.y + a.y, dir: a.dir || "B", owner: p.uid }, to: { x: col ? h.x : h.lane, y: col ? h.lane : h.y, dir: h.dir, owner: "board" } });
        meta.set(id, { id, uid: p.uid, pin: pin.name, key: h.key, type: pin.type, end: h.lane !== (col ? h.y : h.x) ? [h.x, h.y] : null });
      }
    }
    const r = route({ obstacles, wires: todo, grid: 20, margin: 14, stub: 22 }, opt?.quick);
    const bad = new Set(r.failed);
    const wires = todo.map((w) => { const m = meta.get(w.id); return { ...m, from: w.from, to: w.to, auto: r.paths[w.id], pts: m.end ? [...r.paths[w.id], m.end] : r.paths[w.id], failed: bad.has(w.id), noWay: bad.has(w.id) }; });
    return { lay, parts: items, wires, failed: r.failed, shared: r.shared, bounds: boundsOf([lay.rect, ...[...items.values()].map((i) => i.rect)], wires, 50) };
  }

  // =====================================================================================
  // PLC in a panel with 24 V devices
  // =====================================================================================
  const PG = { strip: 250, panel: 420, row: 460, along: 150, left: 400, column: 420, adapter: 280, psu: 210, room: 132, gap: 22, clear: 70, track: 28, settle: 60 };
  const RAIL = [["@L", "L", "#8a4b1f", 2], ["@N", "N", "#3b6fc0", 2], ["@PE", "PE", "#3f9a52", 2], ["@+24V", "+24V", "#c7362f", 3], ["@0V", "0V", "#2a4f9b", 3]];
  const isRail = (k) => typeof k === "string" && k[0] === "@";

  const geoCache = { symbol: new WeakMap(), picture: new WeakMap() };
  const geoOf = (M) => { const c = geoCache[HA.style] || geoCache.picture; if (!c.has(M)) c.set(M, HA.plc(M)); return c.get(M); };

  /** the PLC, its adapters and the places that do not depend on the devices */
  function panelBase(L, design) {
    const g = geoOf(L.model), X0 = -(g.over?.[0] || 0), Y0 = -(g.top || 0), X1 = g.w + (g.over?.[1] || 0), Y1 = g.h + (g.bot || 0);
    const body = { x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 }, terms = new Map(), adapters = [], n = {};
    for (const p of g.pins) terms.set(p.name, { x: p.x, y: p.y, dir: p.dir, owner: "plc" });
    let left = X0;
    for (const a of design.addons || []) {
      const A = HA.adapter?.(a);
      if (!A) continue;
      const idx = (n[a] = (n[a] || 0) + 1), x = left - PG.adapter - A.w, y = round((g.h - A.h) / 2), id = `adapter_${a}${idx}`;
      for (const p of A.pins) terms.set(`${a}${idx}:${p.name}`, { x: x + p.x, y: y + p.y, dir: p.dir, owner: id });
      adapters.push({ id, key: a, idx, g: A, x, y, w: A.w, h: A.h, to: left });
      left = x;
    }
    const kinds = new Map(L.model.pins.map((p) => [p.key, p.kind]));
    const edgeOf = (dir, want) => { const xs = g.pins.filter((p) => p.dir === dir && (!want || want.includes(kinds.get(p.name)))).map((p) => p.x); return xs.length ? min(...xs) : X0 + 200; };
    const cutT = edgeOf("T", ["x"]) - 40, cutB = edgeOf("B") - 40;   // right end of the two terminal rails: the signal wires pass on its right
    return { g, body, X0, Y0, X1, Y1, terms, adapters, left, cutT, cutB };
  }

  function devItem(L, design, d) {
    const dev = PLC.devices[d.key], g = HA.device(d.key, d.variant), box = HA.box(g);
    const below = g.pins.some((q) => q.dir === "T") && !g.pins.some((q) => q.dir === "B");
    const T = L.terminals(design), sig = [...new Set(L.pinsOf(d).map((q) => T.get(d.wires?.[q.n])).filter((t) => t && !["p24s", "p0s", "com", "com0", "ss", "aic", "aoc"].includes(t.kind)).map((t) => t.name))];
    return { g, box, below, label: labelOf(box, dev.short || dev.name, short(sig), below, PG.room, PG.gap, PG.along * .8), rect: at(withLabel(box, below, PG.room, PG.gap), d.x, d.y) };
  }
  /** the device with the room its wires need to fan out at the pins */
  function devZone(L, design, d) {
    const it = devItem(L, design, d), n = (dir) => min(10, it.g.pins.filter((q) => (q.dir || "B") === dir).length) * PG.track, l = n("L"), t = n("T");
    return { x: it.rect.x - l, y: it.rect.y - t, w: it.rect.w + l + n("R"), h: it.rect.h + t + n("B") };
  }
  const devItems = (L, design) => new Map(design.devices.filter((d) => PLC.devices[d.key]).map((d) => [d.uid, devItem(L, design, d)]));

  /** the two terminal rails with a way for every wire, the links between them and the 24 V supply */
  function rails(L, design, base, items) {
    const mid = (base.Y0 + base.Y1) / 2, uses = { top: new Map(), bot: new Map() }, taken = [...items.values()].map((i) => i.rect);
    const use = (s, key, u) => { if (!uses[s].has(key)) uses[s].set(key, []); uses[s].get(key).push(u); };
    const sideOf = (pt) => (pt.dir === "T" && pt.owner === "plc" ? "top" : pt.dir === "B" && pt.owner === "plc" ? "bot" : pt.y < mid ? "top" : "bot");
    for (const [tk, to] of Object.entries(design.jumpers || {})) { const p = isRail(to) && base.terms.get(tk); if (p) use(sideOf(p), to, { id: `jumper|${tk}`, from: p }); }
    for (const d of design.devices) {
      const it = items.get(d.uid);
      if (!it) continue;
      for (const pin of L.pinsOf(d)) {
        const to = d.wires?.[pin.n], a = isRail(to) && it.g.pins.find((q) => q.name === pin.n);
        if (a) { const from = { x: d.x + a.x, y: d.y + a.y, dir: a.dir || "B", owner: d.uid }; use(it.rect.y + it.rect.h / 2 < mid ? "top" : "bot", to, { id: `dev|${d.uid}|${pin.n}`, from }); }
      }
    }
    const external = L.external(design), psuG = external ? HA.psu24() : null;
    const links = RAIL.map((r) => r[0]).filter((k) => uses.top.has(k) && uses.bot.has(k));
    if (external) for (const k of ["@+24V", "@0V"]) if (!links.includes(k) && uses.bot.has(k)) links.push(k);   // the supply feeds the upper rail
    const strips = [], ways = new Map();
    for (const s of ["top", "bot"]) {
      if (s === "bot" && !uses.bot.size) continue;
      const groups = [], rows = new Map();
      for (const [key, label, color, least] of RAIL) {
        const own = (uses[s].get(key) || []).slice().sort((a, b) => a.from.x - b.from.x || (a.id < b.id ? -1 : 1));
        const extra = [];
        if (links.includes(key)) extra.push({ id: `link|${key}|${s}` });
        if (s === "top" && external) extra.push({ id: `psu|${key}`, far: !["@+24V", "@0V"].includes(key) });
        const all = [...extra, ...own];
        if (s === "bot" && !all.length) continue;
        groups.push({ key, label, color, n: max(s === "top" ? least : 1, all.length) }); rows.set(key, all);
      }
      const R = HA.rail(groups), cut = s === "top" ? base.cutT : base.cutB;
      const r = { x: round(cut - R.w), y: s === "top" ? base.Y0 - PG.strip - R.h : base.Y1 + PG.strip, w: R.w, h: R.h };
      const solid = () => ({ x: r.x - 36, y: r.y, w: r.w + 72, h: r.h });
      for (let k = 0; k < 80 && taken.some((q) => hit(solid(), q, PG.clear)); k++) r.y += s === "top" ? -40 : 40;   // moves away from a device standing there
      const strip = { id: "strip_" + s, side: s, ...r, g: R, rect: solid(), groups: R.groups.map((q) => ({ ...q, x: r.x + q.x })) };
      for (const q of R.groups) rows.get(q.key).forEach((u, i) => {
        // a wire enters on the side that faces the PLC, unless its item stands behind the rail
        const behind = u.far || (u.from && u.from.owner !== "plc" && (s === "top" ? u.from.y < r.y : u.from.y > r.y + r.h) && u.from.x < r.x + r.w + 60);
        const up = (s === "top") === !!behind;
        ways.set(u.id, { x: r.x + q.ways[i], y: up ? r.y + R.inset : r.y + r.h - R.inset, dir: up ? "T" : "B", owner: strip.id, net: q.key });
      });
      strips.push(strip);
    }
    let psu = null;
    if (psuG) {
      const t = strips[0], r = { x: t.x - 36 - PG.psu - psuG.w - 30, y: t.y + t.h - psuG.h, w: psuG.w, h: psuG.h }, solid = () => ({ x: r.x - 34, y: r.y, w: r.w + 68, h: r.h });
      for (let k = 0; k < 80 && taken.some((q) => hit(solid(), q, PG.clear)); k++) r.y -= 40;
      psu = { id: "psu", ...r, g: psuG, rect: solid() };
    }
    return { strips, ways, links, psu };
  }

  function plc(L, design, opt) {
    const base = panelBase(L, design), items = devItems(L, design);
    for (const d of design.devices) for (const p of items.get(d.uid)?.g.ports || []) base.terms.set(`${d.uid}:${p.name}`, { x: d.x + p.x, y: d.y + p.y, dir: p.dir, owner: d.uid });   // sockets of a LAN switch
    const { strips, ways, links, psu } = rails(L, design, base, items);
    const obstacles = [{ id: "plc", ...base.body }, ...base.adapters.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })), ...strips.map((s) => ({ id: s.id, ...s.rect })), ...(psu ? [{ id: "psu", ...psu.rect }] : []),
      ...[...items].map(([id, i]) => ({ id, ...i.rect }))];
    const todo = [], meta = new Map();
    const put = (id, m, from, target) => {
      const w = isRail(target) ? ways.get(id) : base.terms.get(target);
      if (!from || !w) return;
      todo.push({ id, net: target, from, to: w });   // wires of one potential may run in one track
      meta.set(id, { id, ...m, target, pot: L.pot(design, target) });
    };
    for (const [tk, to] of Object.entries(design.jumpers || {})) if (to) put(`jumper|${tk}`, { kind: "jumper", key: tk }, base.terms.get(tk), to);
    for (const d of design.devices) {
      const it = items.get(d.uid);
      if (!it) continue;
      for (const pin of L.pinsOf(d)) {
        const to = d.wires?.[pin.n], a = to && it.g.pins.find((q) => q.name === pin.n);
        if (a) put(`dev|${d.uid}|${pin.n}`, { kind: "dev", uid: d.uid, pin: pin.n, k: pin.k }, { x: d.x + a.x, y: d.y + a.y, dir: a.dir || "B", owner: d.uid }, to);
      }
    }
    const feed = (id, key, from, to) => { if (from && to) { todo.push({ id, net: key, from, to }); meta.set(id, { id, kind: "feed", target: key, pot: L.pot(design, key) }); } };
    for (const k of links) feed(`link|${k}`, k, ways.get(`link|${k}|top`), ways.get(`link|${k}|bot`));
    if (psu) for (const p of psu.g.pins) { const k = { "+V": "@+24V", "−V": "@0V" }[p.name] || "@" + p.name; feed(`psu|${k}`, k, { x: psu.x + p.x, y: psu.y + p.y, dir: p.dir, owner: "psu" }, ways.get(`psu|${k}`)); }
    const r = route({ obstacles, wires: todo, grid: 28, margin: 18, stub: 28 }, opt?.quick);
    const bad = new Set(r.failed);
    const wires = todo.map((w) => ({ ...meta.get(w.id), from: w.from, to: w.to, auto: r.paths[w.id], pts: r.paths[w.id], failed: bad.has(w.id), noWay: bad.has(w.id) }));
    return { geo: base.g, body: base.body, adapters: base.adapters, terms: base.terms, strips, psu, devices: items, wires, failed: r.failed, shared: r.shared, base, bounds: boundsOf(obstacles, wires, 90) };
  }

  // ---------------- places for the devices ----------------
  function devSide(L, base, d) { const s = PLC.devices[d.key]?.side || "T"; return s; }
  function spotIn(L, design, base, side, box, rects) {
    const top = side === "T", start = top ? base.cutT + 36 + 130 : side === "B" ? base.cutB + 36 + 130 : base.Y0 - 110;
    const s = side === "L"
      ? RT.freeSpot({ rects, w: box.w, h: box.h, side: "L", edge: base.left - PG.left, start, limit: base.Y1 + 110, gapOut: PG.column, gapAlong: PG.along })
      : RT.freeSpot({ rects, w: box.w, h: box.h, side, edge: top ? base.Y0 - PG.panel : base.Y1 + PG.panel, start, limit: max(base.X1 + 500, start + 2500), gapOut: PG.row, gapAlong: PG.along });
    return { x: round(s.x - box.x), y: round(s.y - box.y) };
  }
  /** room taken by the rails and the supply; they grow to the left, so the column next to them is kept free */
  function fixedRects(L, design, base) {
    const r = rails(L, { ...design, devices: [] }, base, new Map());
    return [base.body, ...base.adapters, ...(r.psu ? [r.psu.rect] : [])];
  }
  function spotDevice(L, design, d) {
    const base = panelBase(L, design), box = devItem(L, design, { ...d, x: 0, y: 0 }).rect;
    const rects = design.devices.filter((q) => q !== d && q.uid !== d.uid).map((q) => devItem(L, design, q).rect);
    return spotIn(L, design, base, devSide(L, base, d), box, rects);
  }
  function arrangePlc(L, design) {
    const base = panelBase(L, design), done = [], T = L.terminals(design);
    const key = (d) => {   // devices stand in the order of the terminals they are wired to; a LAN switch next to the PLC
      if (PLC.devices[d.key]?.ports) return -1e6;
      for (const q of L.pinsOf(d)) { const t = T.get(d.wires?.[q.n]); if (t && ["x", "y", "ai", "ao", "rs", "eth"].includes(t.kind) || (t && t.addon)) { const p = base.terms.get(t.key); if (p) return devSide(L, base, d) === "L" ? p.y : p.x; } }
      return 1e6;
    };
    for (const d of design.devices.map((q, i) => [q, key(q), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((a) => a[0])) {
      const box = devItem(L, design, { ...d, x: 0, y: 0 }).rect;
      Object.assign(d, spotIn(L, design, base, devSide(L, base, d), box, done));
      done.push(at(box, d.x, d.y));
    }
  }
  function settleDevice(L, design, d) {
    const base = panelBase(L, design);
    const m = clear(devZone(L, design, d), [...fixedRects(L, design, base), ...design.devices.filter((q) => q !== d).map((q) => devZone(L, design, q))], PG.settle);
    if (m) { d.x = round(d.x + m.x); d.y = round(d.y + m.y); }
    return !!m;
  }
  /** before = HwScene.frame(L, design) taken before the PLC or its adapters changed */
  const frame = (L, design) => panelBase(L, design);
  function followPlc(before, L, design, gap = 20) {
    const now = panelBase(L, design), done = [], fixed = fixedRects(L, design, now);
    for (const d of design.devices) {
      const r0 = devItem(L, design, d).rect, cx = r0.x + r0.w / 2, cy = r0.y + r0.h / 2;
      if (cy < before.Y0) { d.y += now.Y0 - before.Y0; d.x += now.cutT - before.cutT; }
      else if (cy > before.Y1) { d.y += now.Y1 - before.Y1; d.x += now.cutB - before.cutB; }
      else if (cx < before.X0) d.x += now.left - before.left;
      else d.x += now.X1 - before.X1;
      d.x = round(d.x); d.y = round(d.y);
      let r = devItem(L, design, d).rect;
      if (done.some((q) => hit(r, q, gap)) || fixed.some((q) => hit(r, q, gap * 2))) {
        Object.assign(d, spotIn(L, design, now, devSide(L, now, d), devItem(L, design, { ...d, x: 0, y: 0 }).rect, done)); r = devItem(L, design, d).rect;
      }
      done.push(r);
    }
  }

  // =====================================================================================
  // drawing: SVG strings, one per layer; `ui` says what is selected and what may be connected
  // =====================================================================================
  const { n, esc } = HA.prim;
  const POT = { "+24": "#d62d2d", "0V": "#1f4a9c", L: "#8a4b1f", N: "#3f8fd6", PE: "#1f9b4b" };
  const SIGNAL = ["#e07b00", "#7c3aed", "#0d9488", "#c026a3", "#4d7c0f", "#0284c7", "#b45309", "#5b5bd6"];
  const signal = (uid, i) => SIGNAL[((parseInt(String(uid).replace(/\D/g, ""), 10) || 0) * 3 + i) % SIGNAL.length];

  /** path with rounded corners */
  function roundPath(pts, r) {
    let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], la = abs(b[0] - a[0]) + abs(b[1] - a[1]), lc = abs(c[0] - b[0]) + abs(c[1] - b[1]), q = min(r, la / 2, lc / 2);
      const to = (p, l) => `${n(b[0] + ((p[0] - b[0]) / (l || 1)) * q)} ${n(b[1] + ((p[1] - b[1]) / (l || 1)) * q)}`;
      d += `L${to(a, la)}Q${n(b[0])} ${n(b[1])} ${to(c, lc)}`;
    }
    const z = pts[pts.length - 1];
    return d + `L${n(z[0])} ${n(z[1])}`;
  }
  function wireSvg(w, color, o) {
    const d = roundPath(w.pts, o.r), [x, y] = w.pts[w.pts.length - 1];
    return `<g class="bd-wire-g${o.sel ? " sel" : ""}${w.failed ? " failed" : ""}${o.fixed ? " fixed" : ""}${o.thick ? " lan" : ""}"${o.data ? ` data-wire="${esc(o.data)}"` : ""}>${o.fixed ? "" : `<path d="${d}" class="bd-wire-hit"/>`}<path d="${d}" class="bd-wire-out"/><path d="${d}" class="bd-wire" stroke="${color}"/>${o.pe ? `<path d="${d}" class="bd-wire-pe"/>` : ""}<circle cx="${n(x)}" cy="${n(y)}" r="${o.dot}" fill="${color}" class="bd-wire-end"/><title>${esc(o.title)}</title></g>`;
  }
  /** name of an item: constant size on the screen (css: --u = units per pixel), never wider than its cap */
  const nameSvg = (l) => {
    const y = l.below ? l.y : l.y + l.h, t = (cls, s, cap, dy) => `<text x="${n(l.x)}" y="${n(y)}" dy="${dy}em" text-anchor="middle" class="${cls}" style="--cap:${cap}px">${esc(s)}</text>`;
    return t("bd-name", l.name, l.cap, l.below ? .95 : l.sub ? -1.3 : -.2) + (l.sub ? t("bd-sub", l.sub, l.capSub, l.below ? 2.35 : -.2) : "");
  };
  const itemSvg = (it, uid, x, y, ui, pins, extra = "") => {
    const [bx, by, bw, bh] = it.box, p = ui.frame;
    return `<g class="bd-part${ui.bad?.has(uid) ? " bad" : ui.warn?.has(uid) ? " warn" : ""}${ui.selected === uid ? " sel" : ""}" data-uid="${esc(uid)}" transform="translate(${n(x)} ${n(y)})"><rect x="${n(bx - p)}" y="${n(by - p)}" width="${n(bw + 2 * p)}" height="${n(bh + 2 * p)}" class="bd-part-frame" data-drag="${esc(uid)}"/><g data-drag="${esc(uid)}">${it.g.svg}</g>${nameSvg(it.label)}${extra}${pins}</g>`;
  };
  const ring = (x, y, r) => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" class="bd-ring"/>`;

  const pinKind = (h) => (h.reserved ? "res" : { "3v3": "pwr", "5v": "pwr", vin: "pwr", vbat: "pwr", vsys: "pwr", gnd: "gnd", gpio: "io" }[h.kind] || "etc");
  /** ui: { selected, wireSel: { uid, pin }, pending: { from, uid, pin, key }, bad, warn,
   *        mark: header pin or terminal key -> "can" | "cannot" | "", markPin: (item, pin) -> the same for the pins of the items } */
  function drawBoard(B, parts, sc, ui = {}) {
    const { lay } = sc, u = { frame: 8, ...ui }, wired = new Map(), color = new Map();
    for (const p of parts) {
      let i = 0;
      for (const pin of variantOf(p).pins) { const h = B.HEADER.get(p.wires?.[pin.name]); color.set(`${p.uid}|${pin.name}`, h?.kind === "gnd" || pin.type === "gnd" ? "var(--w-gnd,#262b32)" : pin.type === "power" || pin.type === "source" ? "#d62d2d" : signal(p.uid, i++)); }
    }
    for (const w of sc.wires) if (!wired.has(w.key)) wired.set(w.key, color.get(w.id));
    const order = (w) => (w.type === "gnd" ? 0 : w.type === "power" ? 1 : 2);
    const wires = sc.wires.slice().sort((a, b) => order(a) - order(b)).map((w) => {
      const p = parts.find((q) => q.uid === w.uid), d = CAT.parts[p.type];
      return wireSvg(w, color.get(w.id), { r: 9, dot: 6, sel: u.wireSel?.uid === w.uid && u.wireSel?.pin === w.pin, data: `part|${w.uid}|${w.pin}`, title: `${d.short || d.name} ${w.pin} → ${B.HEADER.get(w.key)?.label || ""}` });
    }).join("");
    if (u.wiresOnly) return { wires, rails: "" };
    const tags = lay.pins.map((p) => {
      const h = B.HEADER.get(p.key); if (!h) return "";
      const { tag: t } = p, cx = t.x + t.w / 2, cy = t.y + t.h / 2, c = wired.get(p.key), mark = u.mark?.(h) || "", pick = u.pending?.from === "board" && u.pending.key === p.key;
      const tip = [h.label, h.gpio != null ? `GPIO${h.gpio}` : "", h.adc1 ? "ADC1" : h.adc2 ? "ADC2" : "", h.input_only ? $t("รับเข้าอย่างเดียว") : "", h.strap || "", h.reserved || "", h.unsure ? $t("ชื่อขานี้ไม่มีในไฟล์ของผู้ผลิต") : "", h.note || ""].filter(Boolean).join(" · ");
      return `<g class="bd-hpin k-${pinKind(h)}${c ? " on" : ""}${mark ? " " + mark : ""}${pick ? " picked" : ""}" data-h="${esc(p.key)}"><title>${esc(tip)}</title><circle cx="${n(p.x)}" cy="${n(p.y)}" r="12.6" class="bd-hit"/>${ring(p.x, p.y, 10)}<rect x="${n(t.x)}" y="${n(t.y)}" width="${n(t.w)}" height="${n(t.h)}" rx="4" class="bd-tagbox"${c ? ` style="stroke:${c}"` : ""}/><text x="${n(cx)}" y="${n(cy)}" dy=".35em" font-size="${t.size}" text-anchor="middle"${t.rot ? ` transform="rotate(-90 ${n(cx)} ${n(cy)})"` : ""}>${esc(h.label)}</text></g>`;
    }).join("");
    const items = parts.map((p) => {
      const it = sc.parts.get(p.uid), v = variantOf(p), at0 = (name) => it.g.pins.find((q) => q.name === name);
      let extra = "";
      for (const e of v.extras || []) {   // resistors the datasheet asks for
        const a = at0(e.kind === "pullup" ? e.from : e.pin), b = e.kind === "pullup" ? at0(e.to) : null;
        if (a && b) extra += HA.prim.resistor(a.x, a.y - 18, b.x, b.y - 18, e.value, 32, 11);
      }
      const pins = v.pins.map((pin) => {
        const a = at0(pin.name); if (!a) return "";
        const on = p.wires?.[pin.name], pend = u.pending?.from === "part" && u.pending.uid === p.uid && u.pending.pin === pin.name;
        const mark = u.markPin?.(p, pin) || "";
        return `<g class="bd-ppin ${pin.type}${!on && pin.type !== "nc" ? " open" : ""}${pend ? " pending" : ""}${mark ? " " + mark : ""}" data-ppin="${esc(p.uid)}|${esc(pin.name)}"><title>${esc(pin.name)}${on ? ` → ${esc(B.HEADER.get(on)?.label || "")}` : ""}${pin.desc ? ` · ${esc(pin.desc)}` : ""}</title><circle cx="${n(a.x)}" cy="${n(a.y)}" r="12.6" class="bd-hit"/><circle cx="${n(a.x)}" cy="${n(a.y)}" r="${pend ? 10 : 7.5}" class="bd-dot"/></g>`;
      }).join("");
      return itemSvg(it, p.uid, p.x, p.y, u, pins, extra);
    }).join("");
    return { unit: HA.board(lay.u, { lit: parts.some((p) => p.type === "led_builtin"), B }), rails: "", wires, tags, items };
  }

  /** ui as above; pending.from: "dev" | "plc" | "bus"; wireSel: { kind: "dev", uid, pin } | { kind: "jumper", key } */
  function drawPlc(L, design, sc, ui = {}) {
    const u = { frame: 16, ...ui }, T = L.terminals(design), M = L.model;
    const unit = u.wiresOnly ? "" : sc.adapters.map((a) => {   // adapters plug together on the left side: shown by the flat connector between them
      const y = a.y + a.h * .62;
      return `<path d="M${n(a.x + a.w - 4)} ${n(y)}H${n(a.to + 4)}" stroke="#4b5158" stroke-width="84" fill="none"/><path d="M${n(a.x + a.w)} ${n(y - 22)}H${n(a.to)}M${n(a.x + a.w)} ${n(y)}H${n(a.to)}M${n(a.x + a.w)} ${n(y + 22)}H${n(a.to)}" stroke="#9aa2aa" stroke-width="5" fill="none"/>`;
    }).join("") + sc.geo.svg + sc.adapters.map((a) => `<g transform="translate(${n(a.x)} ${n(a.y)})">${a.g.svg}</g>`).join("");
    const rails = sc.strips.map((s) => `<g transform="translate(${n(s.x)} ${n(s.y)})">${s.g.svg}</g>` + s.groups.map((g) => {
      const mark = u.mark?.(g.key) || "", pick = u.pending?.from === "bus" && u.pending.key === g.key;
      return `<g class="bd-bus${mark ? " " + mark : ""}${pick ? " picked" : ""}" data-bus="${esc(g.key)}"><title>${esc(L.BUS_TH[L.pot(design, g.key)] || g.label)}</title><rect x="${n(g.x)}" y="${n(s.y)}" width="${n(g.w)}" height="${n(s.h)}" rx="8" class="bd-busbox"/></g>`;
    }).join("")).join("") + (sc.psu ? `<g transform="translate(${n(sc.psu.x)} ${n(sc.psu.y)})">${sc.psu.g.svg}</g>` : "");
    const nameOf = (t) => (isRail(t) ? L.BUS_TH[L.pot(design, t)] || t.slice(1) : T.get(t)?.name || t);
    const count = new Map();
    const look = (w) => {
      if (w.kind !== "dev" || isRail(w.target)) return POT[w.pot] || "#5b6572";
      const i = count.get(w.uid) || 0; count.set(w.uid, i + 1);
      return POT[w.pot] || signal(w.uid, i);
    };
    const order = (w) => (w.kind === "feed" ? 0 : w.kind === "jumper" ? 1 : isRail(w.target) ? 2 : 3);
    const wires = sc.wires.map((w) => [w, look(w)]).sort((a, b) => order(a[0]) - order(b[0])).map(([w, c]) => {
      const d = w.kind === "dev" ? PLC.devices[design.devices.find((q) => q.uid === w.uid)?.key] : null;
      return wireSvg(w, c, { r: 14, dot: 8, pe: w.pot === "PE", fixed: w.kind === "feed", thick: w.k === "eth",
        sel: u.wireSel && u.wireSel.kind === w.kind && (w.kind === "jumper" ? u.wireSel.key === w.key : u.wireSel.uid === w.uid && u.wireSel.pin === w.pin),
        data: w.kind === "feed" ? "" : w.kind === "jumper" ? `jumper|${w.key}` : `dev|${w.uid}|${w.pin}`,
        title: w.kind === "feed" ? nameOf(w.target) : w.kind === "jumper" ? `${T.get(w.key)?.name || w.key} → ${nameOf(w.target)}` : `${d?.short || d?.name || ""} ${w.pin} → ${nameOf(w.target)}` });
    }).join("");
    if (u.wiresOnly) return { wires, rails };
    const tags = [...sc.terms].map(([key, p]) => {
      const t = T.get(key); if (!t) return "";
      const mark = u.mark?.(key) || "", pick = u.pending?.from === "plc" && u.pending.key === key, j = design.jumpers?.[key];
      return `<g class="bd-hpin term${mark ? " " + mark : ""}${pick ? " picked" : ""}" data-plc-term="${esc(key)}"><title>${esc(t.name)}${j ? ` → ${esc(nameOf(j))}` : ""}</title><circle cx="${n(p.x)}" cy="${n(p.y)}" r="20" class="bd-hit"/>${ring(p.x, p.y, 20)}</g>`;
    }).join("");
    const items = design.devices.map((d) => {
      const it = sc.devices.get(d.uid); if (!it) return "";
      const pins = L.pinsOf(d).map((pin) => {
        const a = it.g.pins.find((q) => q.name === pin.n); if (!a) return "";
        const on = d.wires?.[pin.n], pend = u.pending?.from === "dev" && u.pending.uid === d.uid && u.pending.pin === pin.n;
        const mark = u.markPin?.(d, pin) || "";
        return `<g class="bd-ppin ${esc(pin.k)}${!on ? " open" : ""}${pend ? " pending" : ""}${mark ? " " + mark : ""}" data-dpin="${esc(d.uid)}|${esc(pin.n)}"><title>${esc(pin.n)}${on ? ` → ${esc(nameOf(on))}` : ""}${pin.desc ? ` · ${esc(pin.desc)}` : ""}</title><circle cx="${n(a.x)}" cy="${n(a.y)}" r="21" class="bd-hit"/><circle cx="${n(a.x)}" cy="${n(a.y)}" r="${pend ? 17 : 12}" class="bd-dot"/></g>`;
      }).join("");
      return itemSvg(it, d.uid, d.x, d.y, u, pins);
    }).join("");
    return { unit, rails, wires, tags, items, model: M.id };
  }

  // =====================================================================================
  // wires moved by hand: a bend is { to: the key the wire goes to, pts: the corners between its two ends }
  // =====================================================================================
  const UD = (dir) => dir === "T" || dir === "B", AHEAD = { T: -1, L: -1, B: 1, R: 1 }, STUB = 20;
  /** corners only: no point twice, none in the middle of a straight run */
  function corners(pts) {
    const out = [];
    for (const p of pts) {
      const a = out[out.length - 1], b = out[out.length - 2];
      if (a && a[0] === p[0] && a[1] === p[1]) continue;
      if (b && ((b[0] === a[0] && a[0] === p[0]) || (b[1] === a[1] && a[1] === p[1]))) out.pop();
      out.push([p[0], p[1]]);
    }
    return out;
  }
  /** is this run of corners a wire that leaves both ends the way their pins point? */
  function fits(w, pts) {
    const n = pts.length - 1, ahead = (end, next) => { const i = UD(end.dir) ? 1 : 0; return pts[next][1 - i] === pts[next ? (next === 1 ? 0 : n) : n][1 - i] && (pts[next][i] - (next === 1 ? pts[0] : pts[n])[i]) * AHEAD[end.dir] >= 8; };
    return n >= 1 && pts.every((p, i) => !i || p[0] === pts[i - 1][0] || p[1] === pts[i - 1][1]) && ahead(w.from, 1) && ahead(w.to, n - 1);
  }
  /** the way of a wire through its own corners; the first and last one follow the pins. null = it no longer fits: the routed way is used */
  function bent(w, bend) {
    const key = w.target ?? w.key;
    if (!bend || bend.to !== key || !Array.isArray(bend.pts) || !bend.pts.length) return null;
    const m = bend.pts.map((p) => [+p[0], +p[1]]), s = w.auto[0], e = w.auto[w.auto.length - 1];
    m[0][UD(w.from.dir) ? 0 : 1] = s[UD(w.from.dir) ? 0 : 1];
    m[m.length - 1][UD(w.to.dir) ? 0 : 1] = e[UD(w.to.dir) ? 0 : 1];
    const pts = corners([s, ...m, e]);
    return fits(w, pts) ? pts : null;
  }
  const lay = (w, pts) => { w.way = pts; w.pts = w.end ? [...pts, w.end] : pts; return w; };
  /** puts the wires moved by hand on their own way; of(wire) -> its bend */
  function applyBends(sc, of) {
    for (const w of sc.wires) { const own = w.kind === "feed" ? null : bent(w, of(w)); lay(w, own || w.auto); w.own = !!own; w.failed = !own && w.noWay; }
    return sc;
  }
  /** moves straight run i of a wire to `at` (x of a vertical run, y of a horizontal one); the runs at the pins keep a short piece */
  function shift(w, way, i, at) {
    let pts = way.map((p) => [...p]);
    const n = pts.length - 1, stub = (p, end, len) => { const q = [...p], k = min(STUB, len / 3); q[UD(end.dir) ? 1 : 0] += AHEAD[end.dir] * k; return q; };
    const len = abs(pts[i][0] - pts[i + 1][0]) + abs(pts[i][1] - pts[i + 1][1]), a = [], b = [];
    if (i === 0) { const q = stub(pts[0], w.from, len); a.push(pts[0], q, [...q]); }
    if (i === n - 1) { const q = stub(pts[n], w.to, len); b.push([...q], q, pts[n]); }
    const up = pts[i][0] === pts[i + 1][0], c = up ? 0 : 1;
    const run = [i === 0 ? a.pop() : pts[i], i === n - 1 ? b.shift() : pts[i + 1]];
    let to = round(at / 10) * 10;
    if (i === 1 && UD(w.from.dir) !== up) to = AHEAD[w.from.dir] > 0 ? max(to, pts[0][c] + 10) : min(to, pts[0][c] - 10);
    if (i === n - 2 && UD(w.to.dir) !== up) to = AHEAD[w.to.dir] > 0 ? max(to, pts[n][c] + 10) : min(to, pts[n][c] - 10);
    run[0][c] = run[1][c] = to;
    pts = corners([...(i === 0 ? a : pts.slice(0, i)), ...run, ...(i === n - 1 ? b : pts.slice(i + 2))]);
    return fits(w, pts) ? pts : null;
  }
  const bendOf = (w) => ({ to: w.target ?? w.key, pts: w.way.slice(1, -1).map((p) => p.map(round)) });

  const partRect = (B, p) => partItem(B, p).rect, devRect = (L, design, d) => devItem(L, design, d).rect;   // drawing + name, absolute
  window.HwScene = { applyBends, shift, bendOf, lay, partRect, devRect, drawBoard, drawPlc, roundPath, boardUnit, board, plc, boardLay, sideOf, spotPart, spotDevice, settlePart, settleDevice, arrangeBoard, arrangePlc, followBoard, followPlc, frame, tlen, hit, PG, BG };
})();
