/* Drawings of the hardware for the device builder: primitives and main boards (parts: hw_art_parts.js, PLC: hw_art_plc.js).
 *
 * Everything is a string of SVG elements in units of 0.1 mm with the origin at the top-left corner of the body, so the same
 * drawing is used on the canvas (inside a <g transform="scale(..)">) and as a small picture in the palette. No DOM here.
 * The drawings are made by hand from how the products look; they are not photos and not to scale for large parts.
 *
 * window.HwArt = { defs, board(unit, opt), part(def, variantKey), thumb(...), PIN, prim }
 */
window.HwArt = (() => {
  "use strict";
  const n = (v) => Math.round(v * 10) / 10;
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const U = (id) => `url(#hwa-${id})`;

  // ---------------- shapes ----------------
  const rr = (r) => `rx="${r}"`;
  const sk = (c, w = 1.5) => ` stroke="${c}" stroke-width="${w}"`;
  const R = (x, y, w, h, f, o = "") => `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" fill="${f}" ${o}/>`;
  const C = (x, y, r, f, o = "") => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${f}" ${o}/>`;
  const E = (x, y, a, b, f, o = "") => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(a)}" ry="${n(b)}" fill="${f}" ${o}/>`;
  const P = (d, f = "none", o = "") => `<path d="${d}" fill="${f}" ${o}/>`;
  const L = (x1, y1, x2, y2, c, w = 2, o = "") => `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" fill="none" stroke="${c}" stroke-width="${w}" ${o}/>`;
  const T = (x, y, s, z, f = "#e8ecf0", a = "middle", o = "") => `<text x="${n(x)}" y="${n(y)}" font-size="${n(z)}" fill="${f}" text-anchor="${a}" ${o}>${esc(s)}</text>`;
  const rot = (a, x, y, s) => `<g transform="rotate(${a} ${n(x)} ${n(y)})">${s}</g>`;
  const at = (x, y, s, k = 1) => `<g transform="translate(${n(x)} ${n(y)})${k !== 1 ? ` scale(${k})` : ""}">${s}</g>`;
  const tz = (t, w, max) => Math.min(max, (w * 1.6) / Math.max(1, String(t).length));   // font size that keeps t inside w (mono font)

  // ---------------- shared gradients (one hidden <svg> per page) ----------------
  const grad = (id, dir, stops) => `<linearGradient id="hwa-${id}" ${{ v: 'x1="0" y1="0" x2="0" y2="1"', h: 'x1="0" y1="0" x2="1" y2="0"', d: 'x1="0" y1="0" x2="1" y2="1"' }[dir]}>${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a == null ? "" : ` stop-opacity="${a}"`}/>`).join("")}</linearGradient>`;
  const rad = (id, stops, pos = 'cx=".36" cy=".3" r=".75"') => `<radialGradient id="hwa-${id}" ${pos}>${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a == null ? "" : ` stop-opacity="${a}"`}/>`).join("")}</radialGradient>`;
  const defs = `<defs>${[
    grad("sheen", "d", [[0, "#fff", .26], [.42, "#fff", 0], [1, "#000", .24]]),
    grad("soft", "v", [[0, "#fff", .5], [.3, "#fff", .08], [1, "#000", .16]]),
    grad("met", "d", [[0, "#fafbfc"], [.38, "#cdd2d7"], [.55, "#e8ebed"], [1, "#a3aab1"]]),
    grad("metd", "d", [[0, "#8f969e"], [.4, "#5d646c"], [.6, "#7b828a"], [1, "#42484f"]]),
    grad("gold", "h", [[0, "#a87d22"], [.35, "#f7e29a"], [.65, "#dcb658"], [1, "#8f6a1b"]]),
    grad("goldv", "v", [[0, "#a87d22"], [.35, "#f7e29a"], [.65, "#dcb658"], [1, "#8f6a1b"]]),
    grad("tin", "h", [[0, "#8e959c"], [.35, "#f4f6f7"], [.7, "#c6cbd0"], [1, "#7d848b"]]),
    grad("tinv", "v", [[0, "#8e959c"], [.35, "#f4f6f7"], [.7, "#c6cbd0"], [1, "#7d848b"]]),
    grad("cylh", "h", [[0, "#000", .42], [.28, "#fff", .34], [.5, "#fff", .06], [1, "#000", .46]]),
    grad("cylv", "v", [[0, "#000", .3], [.25, "#fff", .4], [.5, "#fff", .06], [1, "#000", .44]]),
    grad("glass", "d", [[0, "#fff", .42], [.35, "#fff", .06], [.36, "#fff", 0], [1, "#fff", .04]]),
    rad("ball", [[0, "#fff", .9], [.35, "#fff", .25], [.75, "#000", .04], [1, "#000", .32]]),
    rad("dome", [[0, "#ffffff"], [.55, "#eef1f3"], [1, "#b9c0c7"]]),
    rad("lens", [[0, "#7d93b5"], [.3, "#27344a"], [.75, "#0b0f16"], [1, "#05070a"]]),
    rad("cop", [[0, "#f7c98f"], [.6, "#d08a45"], [1, "#9c5d24"]]),
  ].join("")}</defs>`;

  const isDark = (c) => { const m = /^#([0-9a-f]{6})/i.exec(c); if (!m) return true; const v = parseInt(m[1], 16); return ((v >> 16) & 255) * .3 + ((v >> 8) & 255) * .59 + (v & 255) * .11 < 140; };
  const inkOf = (c) => (isDark(c) ? "#eef2f6" : "#2a2f36");
  const HOLE = "#e6e9ec";

  // ---------------- components on a board ----------------
  function traces(w, h, k) {   // faint copper tracks, the same every time for one board size
    let a = Math.round(w * 31 + h * 17) % 9973, d = "";
    const rnd = () => (a = (a * 211 + 1663) % 9973) / 9973;
    for (let i = 0; i < k; i++) {
      const x = (w * (i + .5)) / k, dx = (rnd() - .5) * Math.min(90, w / 3), y1 = h * (.45 + rnd() * .4), y2 = Math.max(10, y1 - Math.abs(dx) - h * (.1 + rnd() * .4));
      d += `M${n(x)} ${n(h - 12)}V${n(y1)}l${n(dx)} ${n(-Math.abs(dx))}V${n(Math.min(y2, y1 - Math.abs(dx)))}`;
    }
    return P(d, "none", 'stroke="#fff" stroke-opacity=".09" stroke-width="3" stroke-linejoin="round"');
  }
  const hole = (x, y, q = 15) => C(x, y, q + 7, "#d6b457", sk("#8d6f22", 1)) + C(x, y, q, HOLE, sk("#8d6f22", 1.2));
  const corners = (w, h, d = 22) => [[d, d], [w - d, d], [d, h - d], [w - d, h - d]];
  function pcb(w, h, c, o = {}) {
    const r = o.r ?? 8;
    return R(4, 7, w, h, "#000", `rx="${r}" opacity=".2"`) + R(0, 0, w, h, c, rr(r)) + (o.tr === 0 ? "" : traces(w, h, o.tr || Math.max(2, Math.round(w / 48))))
      + R(0, 0, w, h, U("sheen"), rr(r)) + R(1, 1, w - 2, h - 2, "none", `rx="${Math.max(0, r - 1)}" stroke="#fff" stroke-opacity=".22" stroke-width="1.4"`)
      + (o.holes || []).map(([x, y, q]) => hole(x, y, q)).join("");
  }
  const ic = (x, y, w, h, t = "", o = {}) => {   // black chip; legs left/right (default), top/bottom (v) or none (n: 0)
    const k = o.n ?? 4, st = (o.v ? w : h) / Math.max(1, k);
    let s = "";
    for (let i = 0; i < k; i++) { const q = (i + .5) * st, lw = Math.min(5, st * .55); s += o.v ? R(x + q - lw / 2, y - 7, lw, h + 14, "#c7ccd2") : R(x - 7, y + q - lw / 2, w + 14, lw, "#c7ccd2"); }
    const lines = [].concat(t).filter(Boolean), z = o.z || Math.min(...lines.map((l) => tz(l, w * .86, 12)), h / (lines.length + .4));
    return s + R(x, y, w, h, "#1e2126", rr(2)) + R(x, y, w, h, U("sheen"), rr(2)) + C(x + 6, y + 6, 2.2, "#59606a")
      + lines.map((l, i) => T(x + w / 2, y + h / 2 + z * .36 + (i - (lines.length - 1) / 2) * z * 1.1, l, z, "#b4bbc4")).join("");
  };
  const quad = (cx, cy, s, t, turn = 0, k = 8) => rot(turn, cx, cy, ic(cx - s / 2, cy - s / 2, s, s, "", { n: k }) + ic(cx - s / 2, cy - s / 2, s, s, t, { n: k, v: 1 }));
  const smd = (x, y, k = "c", v = 0) => { const w = v ? 10 : 18, h = v ? 18 : 10, c = { r: "#25282d", c: "#b59a6b", d: "#26282c", b: "#7b5a39", k: "#c9b48a" }[k]; return R(x, y, w, h, "#d8dde1", rr(1.5)) + (v ? R(x, y + 4, w, h - 8, c) : R(x + 4, y, w - 8, h, c)); };
  const sled = (x, y, c, on = true) => R(x, y, 18, 10, "#e8ebee", rr(1.5)) + R(x + 4, y + 1, 10, 8, on ? c : "#c9ced4", rr(2)) + (on ? C(x + 9, y + 5, 10, c, 'opacity=".3"') : "");
  const trim = (x, y, s = 62, c = "#2f74d9") => R(x, y, s, s, c, rr(4) + sk("#1a3f7c", 1.2)) + R(x, y, s, s, U("sheen"), rr(4)) + C(x + s / 2, y + s / 2, s * .31, "#eef1f4", sk("#98a1ab", 1.5))
    + P(`M${n(x + s * .34)} ${n(y + s * .5)}h${n(s * .32)}M${n(x + s * .5)} ${n(y + s * .34)}v${n(s * .32)}`, "none", sk("#5d6672", s * .075));
  const elc = (x, y, r, c = "#24272c") => C(x + 3, y + 5, r, "#000", 'opacity=".22"') + C(x, y, r, c) + C(x, y, r * .84, U("met")) + P(`M${n(x - r * .5)} ${n(y)}h${n(r)}M${n(x)} ${n(y - r * .5)}v${n(r)}`, "none", sk("#98a0a8", 1.8))
    + P(`M${n(x + r * .55)} ${n(y - r * .8)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r * .55)} ${n(y + r * .8)}z`, "#dfe3e7", 'opacity=".75"');
  const xtal = (x, y, w, h, t = "") => R(x, y, w, h, U("met"), rr(Math.min(w, h) / 2.2) + sk("#868e96", 1.2)) + (t ? T(x + w / 2, y + h / 2 + 3.5, t, tz(t, w * .75, 10), "#59616b") : "");
  const can = (x, y, w, h, lines = [], o = {}) => R(x, y, w, h, U("met"), rr(o.r ?? 5) + sk("#868e96", 1.5)) + R(x + 4, y + 4, w - 8, h - 8, "none", rr(4) + sk("#ffffff", 1.2) + ' stroke-opacity=".7"')
    + [].concat(lines).map((l, i, a) => { const z = Math.min(o.z || 15, tz(l, w * .84, o.z || 15)) * (i ? .82 : 1); return T(x + w / 2, y + h / 2 + z * .35 + (i - (a.length - 1) / 2) * (o.z || 15) * 1.15, l, z, "#4a525c", "middle", i ? "" : 'font-weight="600"'); }).join("");
  const ant = (x, y, w, h, c = "#d2ab4b", k = 5) => { const p = w / (k * 2 + 1); let d = `M${n(x)} ${n(y + h)}V${n(y)}`; for (let i = 0; i < k; i++) d += `h${n(p)}V${n(y + h * .72)}h${n(p)}V${n(y)}`; d += `h${n(p)}`; return P(d, "none", sk(c, Math.min(5, p * .42)) + ' stroke-linejoin="round"'); };
  const screw = (x, y, r, a = 20) => C(x, y, r, U("met"), sk("#767e87", 1.4)) + rot(a, x, y, R(x - r * .72, y - r * .13, r * 1.44, r * .26, "#69717b"));
  const cross = (x, y, r) => C(x, y, r, U("met"), sk("#767e87", 1.4)) + P(`M${n(x - r * .55)} ${n(y)}h${n(r * 1.1)}M${n(x)} ${n(y - r * .55)}v${n(r * 1.1)}`, "none", sk("#69717b", r * .24));
  /** screw terminal block from above; up: wires go in from the top edge */
  const term = (x, y, k, p = 50, c = "#2c6fd3", d = 78, up = true) => {
    let s = R(x + 3, y + 4, k * p, d, "#000", 'rx="3" opacity=".2"') + R(x, y, k * p, d, c, rr(3)) + R(x, y, k * p, d, U("sheen"), rr(3));
    for (let i = 0; i < k; i++) { const cx = x + p * (i + .5), cy = y + d * (up ? .62 : .38); s += R(cx - p * .33, up ? y : y + d * .8, p * .66, d * .2, "#10151c", 'opacity=".55"') + screw(cx, cy, Math.min(p * .33, d * .24), 25 + i * 37) + (i ? L(x + p * i, y + 3, x + p * i, y + d - 3, "#000", 1.2, 'opacity=".28"') : ""); }
    return s;
  };
  const tact = (cx, cy, s = 34, cap = "#25282d") => R(cx - s / 2, cy - s / 2, s, s, U("met"), rr(4) + sk("#868e96", 1.2)) + C(cx, cy, s * .31, cap) + C(cx, cy, s * .31, U("ball"), 'opacity=".5"');
  const jst = (x, y, k, p = 25, d = 50) => R(x, y, k * p + 8, d, "#f2f0e8", rr(3) + sk("#c9c5b6", 1.4)) + R(x + 5, y + 7, k * p - 2, d - 20, "#dcd8ca", rr(2)) + Array.from({ length: k }, (_, i) => R(x + 4 + p * (i + .5) - 3, y + 12, 6, d - 30, U("gold"))).join("");
  /** USB socket on the top (up) or bottom edge; edge = y of the board edge */
  const usb = (k, cx, edge, up = false) => {
    const [w, d] = { micro: [76, 56], c: [90, 74], mini: [78, 92], b: [122, 162], a: [132, 150] }[k] || [0, 0];
    if (!w) return "";
    const y = up ? edge - 13 : edge - d + 13, r = k === "c" ? 10 : 4;
    return R(cx - w / 2 + 3, y + 5, w, d, "#000", `rx="${r}" opacity=".22"`) + R(cx - w / 2, y, w, d, U("met"), rr(r) + sk("#79818a", 1.5))
      + (k === "b" ? R(cx - w / 2 + 10, up ? y + 8 : y + 14, w - 20, d - 22, "none", rr(3) + sk("#b4bbc2", 2)) : R(cx - w * .3, up ? y + d * .42 : y + d * .34, w * .6, d * .24, "none", rr(3) + sk("#a5adb5", 1.8)))
      + R(cx - w / 2 + 5, up ? y : y + d - 7, w - 10, 7, "#2c3138", rr(2));
  };
  /** RJ45 jack from above, opening on the bottom (or top) edge */
  const rj45 = (x, y, w = 160, d = 215, up = false) => R(x + 4, y + 6, w, d, "#000", 'rx="5" opacity=".22"') + R(x, y, w, d, U("met"), rr(5) + sk("#79818a", 1.6)) + R(x + 12, y + 14, w - 24, d * .5, "none", rr(3) + sk("#b7bec5", 2))
    + R(x + w * .16, up ? y : y + d - 12, w * .68, 12, "#22262c") + P(`M${n(x - 2)} ${n(y + d * .45)}h-9v${n(d * .18)}h9M${n(x + w + 2)} ${n(y + d * .45)}h9v${n(d * .18)}h-9`, "none", sk("#9aa2aa", 3));
  /** black strip of a female header along x or y, n holes */
  const fem = (x, y, k, vert, p = 25.4) => { const w = vert ? 25 : k * p, h = vert ? k * p : 25; let s = R(x + 3, y + 4, w, h, "#000", 'opacity=".2" rx="2"') + R(x, y, w, h, "#1b1d20", rr(2)) + R(x, y, w, h, U("sheen"), rr(2)); for (let i = 0; i < k; i++) { const cx = vert ? x + 12.5 : x + p * (i + .5), cy = vert ? y + p * (i + .5) : y + 12.5; s += R(cx - 4.5, cy - 4.5, 9, 9, "#050607", sk("#4c5159", 1)); } return s; };
  const wireEnd = (x1, y1, x2, y2, c, w = 9) => L(x1, y1, x2, y2, "#0007", w + 2.4, 'stroke-linecap="round"') + L(x1, y1, x2, y2, c, w, 'stroke-linecap="round"') + L(x1, y1, x2, y2, "#fff", w * .28, 'stroke-linecap="round" opacity=".35"');
  const led5 = (cx, y, c) => P(`M${n(cx - 25)} ${n(y + 78)}V${n(y + 25)}a25 25 0 0 1 50 0V${n(y + 78)}z`, c, 'fill-opacity=".88" stroke="#000" stroke-opacity=".28" stroke-width="1.4"') + R(cx - 29, y + 75, 58, 12, c, rr(2)) + R(cx - 29, y + 75, 58, 12, "#000", 'rx="2" opacity=".12"')
    + P(`M${n(cx - 12.7)} ${n(y + 80)}V${n(y + 48)}l9 -9h8l-4 14v27M${n(cx + 12.7)} ${n(y + 80)}V${n(y + 46)}h-9`, "none", 'stroke="#fff" stroke-opacity=".45" stroke-width="4" stroke-linejoin="round"') + P(`M${n(cx - 17)} ${n(y + 66)}V${n(y + 27)}a17 17 0 0 1 9 -15`, "none", 'stroke="#fff" stroke-opacity=".65" stroke-width="5" stroke-linecap="round"');
  const leg = (x, y1, y2, w = 6.4) => R(x - w / 2, y1, w, y2 - y1, U("tin"), rr(1.5));
  const cyl = (x, y, w, h, c, r = 0, o = "") => R(x, y, w, h, c, rr(r) + " " + o) + R(x, y, w, h, U("cylh"), rr(r));      // upright
  const rod = (x, y, w, h, c, r = 0, o = "") => R(x, y, w, h, c, rr(r) + " " + o) + R(x, y, w, h, U("cylv"), rr(r));      // lying
  const to92 = (cx, y, t) => P(`M${n(cx - 24)} ${n(y + 48)}V${n(y + 14)}q0 -14 14 -14h20q14 0 14 14V${n(y + 48)}z`, "#22252a", sk("#0c0e10", 1.2)) + P(`M${n(cx - 24)} ${n(y + 48)}V${n(y + 14)}q0 -14 14 -14h20q14 0 14 14V${n(y + 48)}z`, U("sheen")) + [].concat(t).map((l, i) => T(cx, y + 22 + i * 13, l, tz(l, 40, 11), "#b4bbc4")).join("");
  /** axial resistor between two points with the colour bands of its value */
  const BAND = ["#1b1b1b", "#7a4a21", "#d62d2d", "#f07f2a", "#f2c40f", "#1f9b4b", "#2f6fd8", "#7b47c9", "#8d939b", "#f3f5f7"];
  function bands(text) {
    const m = /([\d.]+)\s*([kM]?)Ω/.exec(text); if (!m) return null;
    let v = Number(m[1]) * ({ k: 1e3, M: 1e6 }[m[2]] || 1), e = 0;
    if (!(v > 0)) return null;
    while (v >= 100) { v /= 10; e++; } while (v < 10) { v *= 10; e--; }
    const d = Math.round(v); return [BAND[(d / 10) | 0], BAND[d % 10], e < 0 ? "#d9b44a" : BAND[e], "#d9b44a"];
  }
  function resistor(x1, y1, x2, y2, value, body = 62, th = 21) {
    const len = Math.hypot(x2 - x1, y2 - y1), a = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI, b = bands(value) || [], x0 = (len - body) / 2;
    const s = R(0, -1.8, len, 3.6, U("tinv")) + R(x0, -th / 2, body, th, "#dcc79c", rr(th * .42) + sk("#a38a55", .8)) + R(x0 + 10, -th / 2 + 1.5, body - 20, th - 3, "#dcc79c")
      + b.map((c, i) => R(x0 + [.16, .32, .48, .78][i] * body, -th / 2 + (i === 0 || i === 3 ? .2 : 1.5), body * .075, th - (i === 0 || i === 3 ? .4 : 3), c)).join("") + R(x0, -th / 2, body, th, U("cylv"), rr(th * .42));
    return `<g transform="translate(${n(x1)} ${n(y1)}) rotate(${n(a)})">${s}</g>`;
  }
  const prim = { n, esc, U, rr, sk, R, C, E, P, L, T, rot, at, tz, pcb, hole, corners, traces, ic, quad, smd, sled, trim, elc, xtal, can, ant, screw, cross, term, tact, jst, usb, rj45, fem, wireEnd, led5, leg, cyl, rod, to92, resistor, bands, inkOf, isDark, HOLE };

  // =====================================================================================
  // main boards: unit = { size:[w,h] mm, pins:[{x,y,kind,...}] mm, art, module, usb, usb_at, name, maker, led }
  // =====================================================================================
  const TEAL = "#0b7c86", BLK = "#1c1f24";
  const pad = (p) => { const x = p.x * 10, y = p.y * 10; return C(x, y, 8.6, "#dcb95f", sk("#8d6f22", 1)) + C(x, y, 5.4, U("met")); };
  /** ESP module: antenna strip at the top, metal can, castellated pads */
  function espMod(cx, y, name, flip = false) {
    const mini = /MINI/i.test(name), w = mini ? 132 : 180, h = mini ? 166 : 255, a = mini ? 42 : 60, x = cx - w / 2;
    let s = "";
    for (let i = 0; i < 14; i++) { const q = y + a + 14 + i * ((h - a - 24) / 13.5); if (q < y + h - 6) s += R(x - 3, q, 7, 9, U("gold")) + R(x + w - 4, q, 7, 9, U("gold")); }
    s += R(x, y, w, h, "#2a2d33", rr(3) + sk("#101215", 1.2)) + ant(x + 12, y + 8, w - 24, a - 20) + can(x + 9, y + a, w - 18, h - a - 9, [name, /ESP-12|ESP8266/i.test(name) ? "Wi-Fi" : "Wi-Fi · BT"], { z: 15 }) + C(x + 24, y + a + 16, 4, "#9aa2aa");
    return flip ? `<g transform="rotate(180 ${n(cx)} ${n(y + h / 2)})">${s}</g>` : s;
  }
  const modSize = (name) => (/MINI/i.test(name) ? [132, 166] : [180, 255]);
  const base = (u, c, o = {}) => pcb(u.size[0] * 10, u.size[1] * 10, c, { tr: 5, ...o });
  const rgb = (x, y) => R(x - 17, y - 17, 34, 34, "#f3f5f7", rr(3) + sk("#b8bfc6", 1.2)) + C(x, y, 12, "#cfe0f7") + R(x - 6, y - 5, 5, 5, "#e5484d") + R(x + 1, y - 5, 5, 5, "#27ae60") + R(x - 3, y + 2, 6, 5, "#2f6fd8");
  const ledc = (u, x, y, lit, c = "#4aa3ff", t) => sled(x, y, c, lit) + (lit ? C(x + 9, y + 5, 17, c, 'opacity=".25" class="bd-glow"') : "") + (t ? T(x + 24, y + 9, t, 9, "#cfd6dd", "start") : "");

  const BOARDS = {
    devkit(u, o) {   // module at the top, USB at the bottom
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, [mw, mh] = modSize(u.module || ""), top = u.pins.reduce((m, p) => Math.min(m, p.y), 99) * 10;
      const my = u.id === "esp32-devkit-v1" ? 2 : Math.max(-60, Math.min(0, top - 70)), end = my + mh, two = u.usb === "c2";
      let s = base(u, BLK, { r: 6 }) + espMod(cx, my, u.module || "ESP32");
      const free = h - end;   // below the module
      s += ic(cx - 24, end + free * .16, 48, 36, "USB-UART", { n: 5, z: 8 }) + ic(cx - 72, end + free * .2, 32, 22, "3V3", { n: 3, v: 1, z: 8 }) + smd(cx + 34, end + free * .18) + smd(cx + 34, end + free * .18 + 15, "r") + smd(cx - 70, end + free * .2 + 36, "b") + smd(cx + 34, end + free * .18 + 30, "r");
      const by = h - (two ? 108 : 74);
      s += tact(cx - (two ? 0 : 66), by - (two ? 26 : 0), 32) + tact(cx + (two ? 0 : 66), by + (two ? 18 : 0), 32) + T(cx - (two ? 28 : 66), by - (two ? 22 : 24), u.id.includes("esp32-devkit") ? "EN" : "RST", 9, "#dfe4e9") + T(cx + (two ? 32 : 66), by + (two ? 22 : -24), "BOOT", 9, "#dfe4e9");
      s += two ? usb("micro", cx - 62, h) + usb("micro", cx + 62, h) + T(cx - 62, h - 62, "USB", 9, "#dfe4e9") + T(cx + 62, h - 62, "UART", 9, "#dfe4e9") : usb(u.usb || "micro", cx, h);
      if (u.led?.rgb != null) s += rgb(cx + (two ? 62 : 46), end + free * .16 + (two ? 78 : 62));
      if (u.led?.gpio != null || u.id === "esp32-devkit-v1") s += ledc(u, cx + 34, end + free * .18 + 48, o.lit, "#4aa3ff", "IO" + (u.led?.gpio ?? 2));
      return s + sled(cx - 62, end + free * .2 + 56, "#e5484d") + T(cx - 38, end + free * .2 + 65, "PWR", 8, "#cfd6dd", "start");
    },
    xiao(u, o) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, name = (u.module || "ESP32").replace("ESP32-", "ESP32");
      return base(u, /supermini/.test(u.id) ? "#15171b" : "#20242a", { r: /supermini/.test(u.id) ? 6 : 14, tr: 3 }) + usb("c", cx, 0, true)
        + (/supermini/.test(u.id) ? quad(cx, 118, 44, "C3", 45) + ant(cx - 34, h - 30, 68, 20) + tact(cx - 44, 76, 24) + tact(cx + 44, 76, 24) + T(cx - 44, 98, "BOOT", 7) + T(cx + 44, 98, "RST", 7)
          : can(cx - 58, 78, 116, 98, ["XIAO", name], { z: 16 }) + tact(cx - 34, h - 26, 20) + tact(cx + 34, h - 26, 20) + T(cx, h - 16, "B    R", 8))
        + ledc(u, cx + 22, /supermini/.test(u.id) ? 168 : 64, o.lit, "#f5a623");
    },
    d1mini(u, o) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, node = /nodemcu/.test(u.id), c3 = /c3/.test(u.id), c = node ? BLK : c3 ? "#20346b" : "#1d5fa6";
      const m = c3 ? quad(cx, 120, 56, ["ESP32", "C3"], 0, 8) + ant(cx - 62, 10, 124, 34) + xtal(cx + 42, 100, 24, 18) : at(cx - 80, 4, R(0, 0, 160, 240, "#20406f", rr(3)) + ant(14, 8, 132, 34) + can(12, 56, 136, 150, [u.module, "Wi-Fi"], { z: 15 }) + Array.from({ length: 8 }, (_, i) => R(-3, 64 + i * 20, 7, 9, U("gold")) + R(156, 64 + i * 20, 7, 9, U("gold"))).join(""), node ? 1 : .82);
      const y0 = node ? 262 : 206;
      return base(u, c, { r: 14 }) + m + ic(cx - 22, y0 + (node ? 20 : 4), 44, node ? 40 : 30, "USB", { n: 5, z: 9 }) + smd(cx + 34, y0 + 10) + smd(cx - 54, y0 + 10, "r") + usb(u.usb, cx, h) + tact(cx - 62, h - 36, 26) + (node ? tact(cx + 62, h - 36, 26) + T(cx - 62, h - 56, "RST", 8) + T(cx + 62, h - 56, "FLASH", 8) : T(cx - 62, h - 56, "RST", 8))
        + (u.led?.rgb != null ? rgb(cx + 62, h - 44) : ledc(u, cx + 40, y0 - 8, o.lit, "#4aa3ff"));
    },
    feather(u, o) {   // USB at the top, module antenna at the bottom
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2;
      return base(u, "#15171a", { r: 26, holes: [[26, 26, 12], [w - 26, 26, 12], [26, h - 26, 12], [w - 26, h - 26, 12]] }) + espMod(cx, h - 250, u.module, true) + usb(u.usb, cx, 0, true) + jst(cx - 88, 62, 2, 20, 46) + ic(cx - 6, 70, 40, 36, "USB", { n: 5, z: 9 }) + tact(cx + 62, 96, 28) + T(cx + 62, 124, "RESET", 8)
        + T(cx, 150, "HUZZAH32", 14, "#eef2f6", "middle", 'font-weight="600"') + T(cx, 166, "adafruit", 10, "#cfd6dd") + sled(cx - 52, 48, "#f5a623") + ledc(u, cx + 34, 48, o.lit, "#e5484d") + smd(cx - 30, 118, "c") + smd(cx - 4, 118, "r");
    },
    nano(u, o) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, pill = /bluepill/.test(u.id), up = u.usb_at === "T", c = pill ? "#1c4fa3" : /pro-mini/.test(u.id) ? "#b3242b" : /esp32/.test(u.id) ? "#17222b" : TEAL, mid = h * .5;
      let s = base(u, c, { r: 6, holes: pill ? [] : /pro-mini/.test(u.id) ? [] : corners(w, h, 14).map(([a, b]) => [a, b, 5]) });
      if (/esp32/.test(u.id)) s += can(cx - 50, h * .12, 100, 120, ["NORA", "W106"], { z: 15 }) + ant(cx - 44, 12, 88, 26) + rgb(cx, h * .62);
      else if (/rp2040/.test(u.id)) s += can(cx - 44, h * .1, 88, 100, ["NINA", "W102"], { z: 14 }) + quad(cx, h * .58, 56, "RP2040", 0, 10) + xtal(cx + 30, h * .42, 22, 14);
      else if (pill) s += quad(cx, h * .46, 70, ["STM32", "F103"], 45, 12) + xtal(cx - 22, h * .22, 44, 20, "8.000") + xtal(cx + 34, h * .34, 12, 34) + R(cx - 60, h * .1, 76, 50, "#f2c40f", rr(3)) + [0, 1, 2].map((i) => [0, 1].map((j) => R(cx - 50 + i * 25, h * .1 + 9 + j * 25, 7, 7, U("gold"))).join("")).join("") + T(cx - 22, h * .1 - 5, "BOOT", 8) + tact(cx + 44, h * .14, 26) + T(cx + 44, h * .14 + 24, "RESET", 7);
      else s += quad(cx, up ? h * .58 : mid, /4809|328P/.test(u.module) ? 62 : 70, [u.module.replace("ATmega", "ATmega "), ""].filter(Boolean), /pro-mini|every/.test(u.id) ? 0 : 45, 8) + xtal(cx - 20, up ? h * .4 : h * .3, 40, 18, "16.000");
      if (!pill) s += tact(cx, up ? h * .8 : h * .66 + (/esp32|rp2040/.test(u.id) ? 60 : 0), 26, "#f3f5f7") + T(cx, (up ? h * .8 : h * .66 + (/esp32|rp2040/.test(u.id) ? 60 : 0)) + 24, "RST", 8);
      if (u.usb) s += usb(u.usb, cx, up ? 0 : h, up);
      const ly = up ? h * .26 : h * .78;
      return s + (u.usb ? ic(cx - 18, up ? h * .22 : h * .72, 36, 28, "", { n: 4 }) : "") + sled(cx - 46, ly, "#27ae60") + ledc(u, cx + 30, ly, o.lit, pill ? "#27ae60" : "#f5a623", "L") + smd(cx - 46, ly + 18, "r") + smd(cx + 30, ly + 18);
    },
    uno(u, o) {   // portrait: USB and the power jack at the top, digital header on the right
      const w = u.size[0] * 10, h = u.size[1] * 10, mega = /mega/.test(u.id), leo = /leonardo/.test(u.id), cx = w / 2;
      let s = base(u, TEAL, { r: 14, tr: 9, holes: [[25, mega ? 150 : 140, 15], [w - 25, mega ? 152 : 152, 15], [w - 178, h - 25, 15], [w - 457 + 5 > 20 ? w - 457 : 76, h - 25, 15]].slice(0, mega ? 3 : 4) });
      s += (leo ? usb("micro", w - 122, 0, true) : R(w - 188, -62, 122, 162, U("met"), rr(4) + sk("#79818a", 1.6)) + R(w - 176, -50, 98, 130, "none", rr(3) + sk("#b4bbc2", 2)) + R(w - 180, -62, 106, 9, "#2c3138", rr(2)));
      s += R(34, -20, 92, 136, "#1d1f23", rr(5)) + R(34, -20, 92, 136, U("cylh"), rr(5)) + R(40, 60, 80, 8, "#33373d") + C(80, -8, 22, "#0c0d0f");   // power jack
      s += elc(60, 172, 30) + elc(124, 172, 30) + ic(168, 150, 46, 30, "5V REG", { n: 3, v: 1, z: 8 }) + xtal(w - 250, 168, 52, 22, "16.000") + tact(w - 70, 150, 36, "#d62d2d") + T(w - 70, 180, "RESET", 10);
      const dip = !leo && !mega;
      if (dip) s += R(66, 270, 74, 362, "#1e2126", rr(4)) + R(66, 270, 74, 362, U("sheen"), rr(4)) + Array.from({ length: 14 }, (_, i) => R(58, 280 + i * 25.4, 10, 11, "#c7ccd2") + R(138, 280 + i * 25.4, 10, 11, "#c7ccd2")).join("") + rot(90, 103, 450, T(103, 454, "ATMEGA328P-PU", 17, "#b4bbc4")) + C(103, 284, 8, "#0c0d0f");
      else s += quad(cx - (mega ? 10 : 30), h * (mega ? .46 : .52), mega ? 140 : 96, [mega ? "ATMEGA" : "ATMEGA", mega ? "2560-16AU" : "32U4"], 0, mega ? 16 : 11);
      if (!leo) s += quad(w - 150, 160 + 90, 56, "16U2", 0, 8);
      s += T(dip ? 300 : cx + 60, mega ? 640 : 500, mega ? "MEGA" : leo ? "LEONARDO" : "UNO", mega || dip ? 54 : 30, "#f5fbfb", "middle", 'font-weight="700"') + T(dip ? 300 : cx + 60, mega ? 676 : 530, "ARDUINO", 22, "#e2f3f4") + ledc(u, w - 150, 320, o.lit, "#f5a623", "L") + sled(w - 150, 342, "#27ae60") + T(w - 126, 351, "ON", 10, "#e2f3f4", "start") + sled(w - 150, 364, "#f5a623", false) + T(w - 126, 373, "TX/RX", 10, "#e2f3f4", "start");
      const cols = {}; for (const p of u.pins) (cols[p.dir + p.x] ??= []).push(p);
      for (const ps of Object.values(cols)) { if (ps[0].dir === "B") continue; let run = []; const flush = () => { if (run.length) s += fem(run[0].x * 10 - 12.5, run[0].y * 10 - 12.7, run.length, true); run = []; }; for (const p of [...ps].sort((a, b) => a.y - b.y)) { if (run.length && p.y - run.at(-1).y > 2.7) flush(); run.push(p); } flush(); }
      const bot = u.pins.filter((p) => p.dir === "B"); if (bot.length) { const ys = [...new Set(bot.map((p) => p.y))]; for (const y of ys) { const r = bot.filter((p) => p.y === y); s += fem(Math.min(...r.map((p) => p.x)) * 10 - 12.7, y * 10 - 12.5, r.length, false); } }
      return s;
    },
    pico(u, o) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, wl = /-w/.test(u.id);
      return base(u, "#157a45", { r: 10, tr: 6, holes: [[48, 20, 10], [w - 48, 20, 10], [48, h - 20, 10], [w - 48, h - 20, 10]] }) + usb("micro", cx, 0, true) + R(cx - 62, 96, 40, 34, "#e9ecef", rr(4) + sk("#b4bbc2", 1.2)) + C(cx - 42, 113, 11, "#f8fafb", sk("#b4bbc2", 1.2)) + T(cx - 42, 146, "BOOTSEL", 8) + quad(cx, 250, 70, ["RP2040", ""].filter(Boolean), 0, 12) + ic(cx - 24, 172, 46, 30, "FLASH", { n: 4, z: 8 }) + xtal(cx - 16, 306, 32, 24)
        + (wl ? can(cx - 46, 346, 92, 92, ["Wi-Fi", "BT"], { z: 15 }) + P(`M${cx - 30} ${h - 12}l30 -44l30 44z`, "none", sk("#d2ab4b", 4)) : smd(cx - 40, 350) + smd(cx - 10, 350, "r") + smd(cx + 20, 350)) + rot(-90, cx - 62, 400, T(cx - 62, 404, "Raspberry Pi Pico" + (wl ? " W" : ""), 12)) + ledc(u, cx - 62, 72, o.lit, "#27ae60", "LED") + smd(cx + 34, 110) + smd(cx + 34, 130, "r");
    },
    rpi(u) {   // portrait: GPIO header on the right, USB-A / LAN at the bottom
      const w = u.size[0] * 10, h = u.size[1] * 10;
      const usba = (x, c) => R(x, h - 140, 132, 170, U("met"), rr(4) + sk("#79818a", 1.6)) + R(x + 14, h + 16, 104, 14, c) + R(x + 20, h - 118, 92, 60, "none", rr(3) + sk("#b4bbc2", 2));
      return base(u, "#1c7a44", { r: 30, tr: 10, holes: [[35, 35, 13], [w - 35, 35, 13], [35, 615, 13], [w - 35, 615, 13]] })
        + can(190, 250, 150, 150, ["BCM2711", "SoC"], { z: 20, r: 4 }) + ic(196, 430, 130, 96, ["LPDDR4"], { n: 0, z: 16 }) + can(70, 60, 110, 96, ["Wi-Fi", "BT"], { z: 14 }) + ic(330, 560, 90, 90, ["USB3"], { n: 0, z: 14 }) + R(210, -14, 130, 60, "#c2c8ce", rr(3) + sk("#868e96", 1.4)) + T(275, 22, "microSD", 12, "#59616b")
        + R(-14, 78, 74, 90, U("met"), rr(10) + sk("#79818a", 1.5)) + T(80, 190, "USB-C PWR", 10, "#e8f4ec", "start") + R(-14, 226, 76, 66, U("met"), rr(4) + sk("#79818a", 1.5)) + R(-14, 360, 76, 66, U("met"), rr(4) + sk("#79818a", 1.5)) + T(70, 262, "HDMI0", 10, "#e8f4ec", "start") + T(70, 396, "HDMI1", 10, "#e8f4ec", "start") + R(-14, 500, 126, 64, "#1d1f23", rr(6)) + C(-10, 532, 18, "#0c0d0f") + R(90, 440, 22, 40, "#e9ecef") + elc(140, 590, 20)
        + usba(24, "#2f6fd8") + usba(206, "#1d1f23") + rj45(384, h - 180, 160, 212) + T(250, 680, "Raspberry Pi", 26, "#f1f8f3", "middle", 'font-weight="600"') + R(499.6, 71, 50.8, 508, "#1b1d20", rr(3));
    },
    rpizero(u) {
      const w = u.size[0] * 10, h = u.size[1] * 10;
      return base(u, "#1c7a44", { r: 30, tr: 6, holes: [[35, 35, 13], [w - 35, 35, 13], [35, h - 35, 13], [w - 35, h - 35, 13]] }) + can(84, 230, 120, 120, ["RP3A0", "SiP"], { z: 18, r: 4 }) + R(70, -12, 120, 96, "#c2c8ce", rr(3) + sk("#868e96", 1.4)) + T(130, 44, "microSD", 13, "#59616b") + R(-14, 100, 60, 110, U("met"), rr(4) + sk("#79818a", 1.5)) + T(62, 160, "HDMI", 10, "#e8f4ec", "start") + R(-14, 390, 50, 76, U("met"), rr(4) + sk("#79818a", 1.5)) + R(-14, 520, 50, 76, U("met"), rr(4) + sk("#79818a", 1.5)) + T(44, 432, "USB", 10, "#e8f4ec", "start") + T(44, 562, "PWR", 10, "#e8f4ec", "start") + can(90, 390, 100, 70, ["Wi-Fi BT"], { z: 13 }) + T(140, 520, "Pi Zero 2 W", 17, "#f1f8f3") + R(100, h - 30, 100, 26, "#e9e5d8", rr(3)) + R(239.6, 71, 50.8, 508, "#1b1d20", rr(3));
    },
    wt32(u) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2;
      return base(u, "#15171a", { r: 6 }) + at(cx - 82, 6, R(0, 0, 164, 170, "#2a2d33", rr(3)) + ant(12, 8, 140, 30) + can(10, 46, 144, 114, ["WT32-S1", "Wi-Fi · BT"], { z: 16 })) + quad(cx - 30, 226, 44, "LAN8720", 0, 6) + xtal(cx + 26, 208, 34, 22, "50M") + R(cx - 74, 284, 148, 92, "#23262b", rr(4)) + T(cx, 336, "TRANSFORMER", 13, "#aeb5be") + rj45(cx - 80, h - 208, 160, 214) + T(cx, 396, "WT32-ETH01", 14, "#eef2f6", "middle", 'font-weight="600"') + ic(cx + 30, 246, 34, 24, "3V3", { n: 3, v: 1, z: 8 }) + sled(cx - 74, 258, "#27ae60");
    },
    cam(u, o) {
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2;
      return base(u, "#17191d", { r: 6 }) + R(cx - 56, -14, 112, 40, "#b9802f", rr(3)) + P(`M${cx - 48} -14v40M${cx - 32} -14v40M${cx - 16} -14v40M${cx} -14v40M${cx + 16} -14v40M${cx + 32} -14v40M${cx + 48} -14v40`, "none", 'stroke="#e7b765" stroke-width="5" opacity=".7"') + R(cx - 60, 24, 120, 26, "#e9ecef", rr(3)) + R(cx - 44, 58, 88, 88, "#202329", rr(8) + sk("#4c5159", 2)) + C(cx, 102, 36, "#2d3138", sk("#565c65", 3)) + C(cx, 102, 24, U("lens")) + C(cx - 7, 94, 5, "#fff", 'opacity=".7"')
        + R(cx - 72, 236, 144, 148, U("met"), rr(5) + sk("#868e96", 1.6)) + R(cx - 60, 372, 120, 30, "#23262b", rr(3)) + T(cx, 320, "microSD", 18, "#59616b") + R(cx + 78, 186, 42, 42, "#fdf6d8", rr(4) + sk("#d9cfa4", 1.5)) + R(cx + 86, 194, 26, 26, o.lit ? "#fff7c2" : "#f3d774", rr(3)) + (o.lit ? C(cx + 99, 207, 40, "#fff3a6", 'opacity=".5" class="bd-glow"') : "") + ic(cx - 80, 180, 50, 32, "PSRAM", { n: 4, z: 9 }) + T(cx - 6, 222, "ESP32-CAM", 12);
    },
    dinbox(u) {   // enclosure on a DIN rail with screw terminals at both ends
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2;
      const blk = (ps, y, up) => { const x0 = Math.min(...ps.map((p) => p.x)) * 10 - 25, x1 = Math.max(...ps.map((p) => p.x)) * 10 + 25; return R(x0, y, x1 - x0, 92, "#1f8f4e", rr(4)) + R(x0, y, x1 - x0, 92, U("sheen"), rr(4)) + ps.map((p) => screw(p.x * 10, up ? y + 56 : y + 36, 13, 30)).join(""); };
      return R(-70, h * .44, w + 140, 110, U("tinv"), rr(3) + sk("#868e96", 1.5)) + R(5, 9, w, h, "#000", 'rx="10" opacity=".22"') + R(0, 0, w, h, "#2b2f35", rr(10)) + R(0, 0, w, h, U("sheen"), rr(10)) + R(16, 120, w - 32, h - 240, "#1b1e23", rr(6)) + blk(u.pins.filter((p) => p.dir === "T"), 8, true) + blk(u.pins.filter((p) => p.dir === "B"), h - 100, false) + T(cx, 180, "WAVESHARE", 22, "#dfe4e9", "middle", 'font-weight="600"') + T(cx, 216, "ESP32-S3", 26, "#f5a623", "middle", 'font-weight="600"') + T(cx, 246, "RS485 · CAN", 20, "#dfe4e9")
        + ["PWR", "RXD", "TXD"].map((t, i) => C(70, 320 + i * 44, 9, i ? "#4a5058" : "#27ae60") + T(96, 327 + i * 44, t, 18, "#c4cbd3", "start")).join("") + tact(w - 80, 330, 40) + tact(w - 80, 400, 40) + T(w - 80, 366, "BOOT", 14, "#c4cbd3") + T(w - 80, 438, "RESET", 14, "#c4cbd3") + R(60, 540, w - 120, 120, "#eef1f4", rr(4)) + T(cx, 590, "7–36 V DC", 24, "#2a2f36") + T(cx, 628, "Wi-Fi · BLE", 20, "#4a525c");
    },
    generic(u) {   // a model from the ESP32 core list: chip and pin names are real, positions are not
      const w = u.size[0] * 10, h = u.size[1] * 10, cx = w / 2, lines = [];
      for (const word of u.name.split(/\s+/)) { if (lines.length && (lines.at(-1) + " " + word).length <= 17) lines[lines.length - 1] += " " + word; else lines.push(word); }
      const my = 34;
      return base(u, "#23405f", { r: 14, tr: 8 }) + espMod(cx, my, (u.module || u.chipName || "ESP32")) + lines.slice(0, 3).map((l, i) => T(cx, my + 290 + i * 20, l, tz(l, w * .62, 16), "#eef2f6", "middle", 'font-weight="600"')).join("") + (h > 480 ? ic(cx - 26, my + 356, 52, 34, "3V3", { n: 4, z: 10 }) : "") + usb("c", cx, h);
    },
  };

  /** u: { id, name, size:[mm,mm], pins:[{x,y,dir,kind}], art, module, usb, usb_at, led }, o: { lit } -> svg string */
  function board(u, o = {}) {
    const f = BOARDS[u.art] || BOARDS.generic;
    return f(u, o) + u.pins.filter((p) => !(u.art === "dinbox")).map((p) => (u.art === "uno" ? "" : /^rpi/.test(u.art) ? R(p.x * 10 - 4, p.y * 10 - 4, 8, 8, U("gold")) : pad(p))).join("");
  }

  return { defs: () => defs, board, prim, PIN: 62 };
})();
