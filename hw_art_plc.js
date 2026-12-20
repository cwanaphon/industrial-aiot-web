/* Drawings of the PLC models and the 24 V field devices (hw_plc.js) for the device builder: HwArt.plc and HwArt.device.
 * Same units and shape as HwArt.part (hw_art_parts.js): 0.1 mm, origin at the top-left corner of the body, SVG strings, no DOM.
 *
 * HwArt.plc(model) -> { w, h, svg, pins: [{ name, x, y, dir }], top, bot, over }
 *   one pin per model pin: name = the pin key ("24V#2"), x, y = the model's mm × 10 = centre of the terminal screw, dir as in the data
 *   top / bot = room used above / below the body (DIN-rail terminal strips), over = [left, right] room beyond the sides
 * HwArt.device(key, variantKey) -> the same shape, name = the device pin n
 *   terminals or leads face the PLC: a device wired to the PLC's top row (side T) has them at its bottom (dir B),
 *   side B at its top (dir T), side L on its right (dir R); x, y = centre of the screw or the end of the lead
 * HwArt.rail(groups) -> the panel's terminal strip on a DIN rail, one colour per potential: { w, h, svg, inset, groups: [{ key, x, w, ways }] }
 *   groups = [{ key, label, color, n }], ways = x of every terminal; a wire ends `inset` inside the top or bottom edge
 * HwArt.adapter(key) -> an expansion adapter (hw_plc.js addons), terminals on its left edge: { w, h, svg, pins }
 * HwArt.psu24() -> a DIN-rail 24 V supply of the panel: { w, h, svg, pins: L N PE (dir T), +V −V (dir B), mid: y of the DIN rail }
 * Every art value of hw_plc.js has its own drawing; an unknown one gets a plain labelled box with the same terminals,
 * so a new catalogue entry never breaks the page. Drawn by hand from how the products look: no logos, no brand marks,
 * only the model name as plain text. Load after hw_art.js, hw_art_parts.js and hw_plc.js (HwArt.box / fit learn `bot` here).
 */
(() => {
  "use strict";
  const H = window.HwArt, D = window.HW_PLC;
  if (!H || !D) return;
  const { n, U, rr, sk, R, C, E, P, L, T, rot, tz, screw, cross, inkOf } = H.prim;
  const len = (s) => [...String(s)].length;
  const tw = (s, z) => len(s) * z * .62;   // width of a text in the page's mono font
  const fitz = (s, w, max, min = 6) => Math.max(min, Math.min(max, tz(s, w, max)));
  /** text that reads bottom-to-top; a = start: grows up from (x, y), end: grows down, middle: centred */
  const vt = (x, y, s, z, f, a = "middle", o = "") => rot(-90, x + z * .36, y, T(x + z * .36, y, s, z, f, a, o));
  const shade = (x, y, w, h, r = 8, o = .2) => R(x + 4, y + 6, w, h, "#000", `rx="${n(r)}" opacity="${o}"`);
  const panel = (x, y, w, h, c, r = 8) => shade(x, y, w, h, r) + R(x, y, w, h, c, rr(n(r)) + sk("#000", 1.2) + ' stroke-opacity=".22"') + R(x, y, w, h, U("sheen"), rr(n(r)) + ' opacity=".65"');
  const led = (x, y, w, h, c) => R(x, y, w, h, c, rr(Math.min(2, h / 3)));
  const ON = "#37d17a", OFF = "#3a4a40", RED_OFF = "#4e2f2f", AMB = "#f2a93b";
  const seg = (x, y, h, c = "#3a1d1f") => {   // one unlit 7-segment digit, h tall
    const w = h * .52, t = h * .11, o = 'rx="1.5"';
    return [R(x + t, y, w - 2 * t, t, c, o), R(x + w - t, y + t, t, h / 2 - 1.5 * t, c, o), R(x + w - t, y + h / 2 + t / 2, t, h / 2 - 1.5 * t, c, o), R(x + t, y + h - t, w - 2 * t, t, c, o),
      R(x, y + h / 2 + t / 2, t, h / 2 - 1.5 * t, c, o), R(x, y + t, t, h / 2 - 1.5 * t, c, o), R(x + t, y + h / 2 - t / 2, w - 2 * t, t, c, o)].join("");
  };
  const digits = (x, y, h, k, c) => Array.from({ length: k }, (_, i) => seg(x + i * h * .66, y, h, c)).join("");

  // ================================================================================================================
  // PLC
  // ================================================================================================================
  /** colours and front details per look (hw_plc.js `look`; FX5 models have none) */
  const PAL = {
    fx5: { body: "#e4e4df", face: "#d9dad5", term: "#2a2d32", ink: "#363b42", win: "R", card: 1, ext: 1 },
    fx3: { body: "#ddd9cd", face: "#d1cdc1", term: "#313337", ink: "#3c3a34", win: "R", pots: 1, port: 1, ext: 1 },
    s71200: { body: "#474d54", face: "#58606a", term: "#26292d", ink: "#e5e8eb", leds: 1, stat: 1, card: 1 },
    logo: { body: "#e5e6e3", face: "#d9dbd8", term: "#383b3f", ink: "#383d43", lcd: 1 },
    omron: { body: "#dad9d2", face: "#cecdc5", term: "#2f3135", ink: "#3b3c3e", win: "L", pots: 1, port: 1 },
    nx: { body: "#e7e6e0", face: "#3a3e44", term: "#2f3135", ink: "#e2e6ea", leds: 1, stat: 1, card: 1 },
    delta: { body: "#3f4348", face: "#51565d", term: "#25272b", ink: "#e3e6e9", win: "L", port: 1, ext: 1 },
    dvps: { body: "#d3d5d3", face: "#c7cac8", term: "#2f3134", ink: "#33373c", win: "R" },
    schneider: { body: "#edefee", face: "#e2e5e4", term: "#33363a", ink: "#2e3338", win: "L", card: 1 },
    ab: { body: "#c8cbcd", face: "#babec1", term: "#2c2f33", ink: "#2b3035", leds: 1, stat: 1, port: 1 },
    keyence: { body: "#cfd1d3", face: "#c2c5c8", term: "#2f3236", ink: "#2e3338", win: "R", vents: 1, port: 1 },
    pana: { body: "#c4c7c5", face: "#b7bbb9", term: "#2e3033", ink: "#2b2f32", win: "R", port: 1, pots: 1 },
    ls: { body: "#d9dcdd", face: "#ced2d4", term: "#2f3236", ink: "#2e3338", win: "R", port: 1 },
    fatek: { body: "#d9d5c9", face: "#cdc9bc", term: "#313337", ink: "#3a3934", win: "R", port: 1 },
    idec: { body: "#cdcfd1", face: "#c1c4c6", term: "#2d3034", ink: "#2b3035", win: "L", card: 1 },
    xinje: { body: "#43474c", face: "#555a60", term: "#26282b", ink: "#e1e4e7", win: "R", port: 1 },
    opta: { body: "#edefee", face: "#e2e5e4", term: "#3a3d41", ink: "#2e3338", leds: 1, stat: 1, btn: 1 },
    plain: { body: "#d9dbdc", face: "#cfd2d4", term: "#2f3236", ink: "#2e3338", win: "R" },
    // racks (art "rack")
    iqr: { body: "#e3e3de", face: "#d7d8d3", term: "#2a2d32", ink: "#363b42", base: "#c4c5c0" },
    qseries: { body: "#dfded7", face: "#d3d2ca", term: "#2a2d32", ink: "#383a3c", base: "#c2c1b9" },
    s71500: { body: "#40464d", face: "#525a63", term: "#26292d", ink: "#e5e8eb", disp: 1 },
    s7300: { body: "#42484f", face: "#545c65", term: "#26292d", ink: "#e5e8eb" },
    et200sp: { body: "#d2d5d7", face: "#c4c8cb", term: "#2f3236", ink: "#2e3338", slices: 4 },
    cj2: { body: "#d9d8d1", face: "#cdccc4", term: "#2f3135", ink: "#3b3c3e" },
    clgx: { body: "#3d4146", face: "#50555c", term: "#25272b", ink: "#e3e6e9", disp: 1 },
    m340: { body: "#e9ebea", face: "#dee1e0", term: "#33363a", ink: "#2e3338", base: "#bcc0c0" },
    rack: { body: "#d5d7d8", face: "#c9cccd", term: "#2f3236", ink: "#2e3338", base: "#b6babc" },
    beckhoff: { body: "#d7d9d9", face: "#cbcecf", term: "#2f3236", ink: "#2e3338", slices: 4 },
    wago: { body: "#dddfde", face: "#d0d3d2", term: "#2f3236", ink: "#2e3338", slices: 4 },
  };
  const palOf = (m) => PAL[m.look] || (/^fx5/.test(m.art || "") ? PAL.fx5 : PAL.plain);
  const LBL = "#e3e7eb";   // names on the dark terminal blocks
  /** maker's name as printed on the front (plain letters, no logo) and its colour where it is not the ink of the front */
  const MAKER = {
    "Mitsubishi Electric": ["MITSUBISHI ELECTRIC"], Siemens: ["SIEMENS"], Omron: ["OMRON"], Delta: ["DELTA"], "Schneider Electric": ["Schneider Electric", "#2c8f45"], "Allen-Bradley (Rockwell)": ["Allen-Bradley"],
    Keyence: ["KEYENCE", "#c01f2e"], Panasonic: ["Panasonic"], "LS Electric": ["LS ELECTRIC"], Fatek: ["FATEK"], IDEC: ["IDEC"], Xinje: ["XINJE"], Arduino: ["ARDUINO", "#0b7f84"], ABB: ["ABB", "#d0202e"], Beckhoff: ["BECKHOFF", "#c01f2e"], WAGO: ["WAGO", "#2c8f45"],
  };
  /** family name for the front: "MELSEC FX3U", "SIMATIC S7-1200"; several families in one series print only what they share */
  const family = (m) => { const f = String(m.series || "").replace(/\s*\(.*$/, ""); return f.includes("/") ? f.split(/[ /-]/)[0] : f; };
  /** maker and family at the left of a free field, not wider than it; nothing when the field is too small to read */
  function makerText(m, pal, x0, x1, y0, y1, max = 26) {
    const [name, col] = MAKER[m.brand] || [], fam = family(m);
    if (!name) return "";
    const z = Math.min(fitz(name, x1 - x0, max, 5), (y1 - y0) / 2.2);
    if (z < 7) return "";
    const z2 = Math.min(z * .8, fitz(fam, x1 - x0, max, 5));
    return T(x0, y0 + z, name, z, col || pal.ink, "start", 'font-weight="700" letter-spacing=".5"') + (fam && fam !== m.name ? T(x0, y0 + z + z2 * 1.35, fam, z2, pal.ink, "start", 'opacity=".85"') : "");
  }

  /** terminal rows inside the body on one side (T or B): dark block, screws, printed names -> { s, edge } */
  function zone(list, side, W, Hh, pal, p0) {
    const top = side === "T";
    if (!list.length) return { s: "", edge: top ? 0 : Hh };
    const byY = new Map();
    for (const p of list) { const k = Math.round(p.Y); if (!byY.has(k)) byY.set(k, []); byY.get(k).push(p); }
    const rows = [...byY.values()].sort((a, b) => (top ? a[0].Y - b[0].Y : b[0].Y - a[0].Y));   // outer row first
    const pitchOf = (r) => { const xs = r.map((p) => p.X).sort((a, b) => a - b); let d = Infinity; for (let i = 1; i < xs.length; i++) d = Math.min(d, xs[i] - xs[i - 1]); return Number.isFinite(d) && d > 4 ? d : p0; };
    const pitch = Math.min(...rows.map(pitchOf)), gap = rows.length > 1 ? Math.abs(rows[1][0].Y - rows[0][0].Y) : Infinity;
    const r = Math.max(8, Math.min(26, pitch * .36, gap * .34));
    const fmax = rows.length > 1 ? Math.max(9, Math.min(20, gap - 2 * r - 5)) : 18;
    let fz = Math.min(fmax, ...list.map((p) => tz(p.name, pitch * .9, fmax)));
    const vert = rows.length === 1 && fz < 9.5;
    fz = vert ? Math.max(6.5, Math.min(12.5, pitch * .48)) : Math.max(6.5, fz);
    const band = vert ? Math.max(...list.map((p) => tw(p.name, fz))) + 6 : fz + 6;
    const inner = rows[rows.length - 1][0].Y, outer = rows[0][0].Y;
    const edge = top ? inner + r + 6 + band : inner - r - 6 - band;
    const xs = list.map((p) => p.X), x0 = Math.max(4, Math.min(...xs) - r - 12), x1 = Math.min(W - 4, Math.max(...xs) + r + 12);
    const y0 = top ? Math.max(4, outer - r - 14) : edge, y1 = top ? edge : Math.min(Hh - 4, outer + r + 14);
    let s = R(x0, y0, x1 - x0, y1 - y0, pal.term, rr(6)) + R(x0, y0, x1 - x0, y1 - y0, U("soft"), 'rx="6" opacity=".35"') + R(x0 + 4, top ? y0 + 2 : y1 - 6, x1 - x0 - 8, 4, "#fff", 'opacity=".13"');
    rows.forEach((row, ri) => {
      const last = ri === rows.length - 1, next = rows[ri + 1];
      for (const p of row) {
        s += R(p.X - r, p.Y - r, 2 * r, 2 * r, "#121418", rr(n(Math.min(3, r * .2)))) + (p.kind === "blank" ? C(p.X, p.Y, r * .42, "#3b3f45") : screw(p.X, p.Y, r * .76, 15 + ((p.i * 47) % 150)));
        if (vert) s += vt(p.X, top ? p.Y + r + 5 : p.Y - r - 5, p.name, fz, LBL, top ? "end" : "start");
        else s += T(p.X, last ? (top ? p.Y + r + 4 + fz * .74 : p.Y - r - 4) : (p.Y + next[0].Y) / 2 + fz * .36, p.name, fz, LBL);
      }
    });
    return { s, edge };
  }

  const jack = (x, y) => R(x, y - 24, 60, 48, U("met"), rr(3) + sk("#79818a", 1.4)) + R(x, y - 15, 34, 30, "#16181b", rr(2)) + R(x + 34, y - 6, 8, 12, "#16181b")
    + R(x + 44, y - 18, 10, 7, AMB, rr(1)) + R(x + 44, y + 11, 10, 7, ON, rr(1));
  /** built-in sockets on the left edge (LAN, RS-485, analog): terminals at x = 0, names to the right -> { s, wid } */
  function sideCol(list, pal, lo, hi) {
    let s = "", wid = 0, run = [];
    const fz = 15, scr = list.filter((p) => p.kind !== "eth").sort((a, b) => a.Y - b.Y);
    const flush = () => { if (!run.length) return; const a = run[0].Y - 25, b = run[run.length - 1].Y + 25; s += R(run[0].X, a, 48, b - a, pal.term, rr(4)) + R(run[0].X, a, 48, b - a, U("soft"), 'rx="4" opacity=".35"'); run = []; };
    for (const p of scr) { if (run.length && p.Y - run[run.length - 1].Y > 70) flush(); run.push(p); }
    flush();
    for (const p of scr) s += R(p.X, p.Y - 8, 12, 16, "#0c0d0f", rr(2)) + R(p.X + 14, p.Y - 17, 30, 34, "#121418", rr(3)) + screw(p.X + 29, p.Y, 12.5, 30 + ((p.i * 53) % 120));
    for (const p of list) if (p.kind === "eth") s += jack(p.X, p.Y);
    for (const p of list) {
      const x = p.X + (p.kind === "eth" ? 66 : 54), y = Math.max(lo + fz, Math.min(hi - 2, p.Y + fz * .36));
      s += T(x, y, p.name, fz, pal.ink, "start");
      wid = Math.max(wid, x - p.X + tw(p.name, fz));
    }
    return { s, wid };
  }
  /** any other pin (dir R or an odd place): one screw with its name */
  const lone = (p, pal) => R(p.X - 18, p.Y - 18, 36, 36, pal.term, rr(3)) + screw(p.X, p.Y, 13, 40) + T(p.X + (p.dir === "R" ? -24 : 24), p.Y + 4, p.name, 11, pal.ink, p.dir === "R" ? "end" : "start");

  /** one DIN-rail terminal strip (pins on one row outside the body) -> { s, x0, x1, y0, y1, p } */
  function strip(row, top, sh) {
    row = [...row].sort((a, b) => a.X - b.X);
    let p = Infinity; for (let i = 1; i < row.length; i++) p = Math.min(p, row[i].X - row[i - 1].X);
    if (!Number.isFinite(p) || p < 20) p = 62;
    const py = row[0].Y, x0 = row[0].X - p / 2, x1 = row[row.length - 1].X + p / 2, y0 = py - sh / 2, y1 = py + sh / 2;
    let s = shade(x0 - 70, py - 88, x1 - x0 + 140, 176, 2, .15) + R(x0 - 70, py - 88, x1 - x0 + 140, 176, U("tinv"), rr(2) + sk("#7d848b", 1.2));
    for (const x of [x0 - 62, x1 + 46]) s += R(x, py - 16, 16, 32, "#6f767d", 'rx="7" opacity=".6"');
    for (const x of [x0 - 46, x1 + 6]) s += R(x, y0 + 26, 40, sh - 52, "#3a3e44", rr(5)) + R(x, y0 + 26, 40, sh - 52, U("sheen"), rr(5)) + cross(x + 20, py, 9);   // end stops
    for (const q of row) {
      const c = q.kind === "PE" ? "#3f9a52" : q.kind === "N" ? "#3b6fc0" : "#aab0b5", xa = q.X - p / 2 + 1.5, wd = p - 3;
      s += R(xa, y0, wd, sh, c, rr(4) + sk("#5f666d", 1)) + R(xa, y0, wd, sh, U("cylh"), 'rx="4" opacity=".4"');
      if (q.kind === "PE") s += R(xa + wd * .4, y0 + 2, wd * .2, sh - 4, "#e3c21b");
      s += R(q.X - wd * .28, top ? y0 + 8 : y1 - 34, wd * .56, 26, "#17191c", rr(3));   // wire entry on the field side
      const rs = Math.min(wd * .34, 20);
      s += C(q.X, q.Y, rs + 3, "#1b1d21") + screw(q.X, q.Y, rs, 10 + ((q.i * 61) % 160));
      const ta = top ? q.Y + rs + 8 : y0 + 10, tb = top ? y1 - 10 : q.Y - rs - 8;   // white marker tag on the PLC side
      s += R(q.X - wd * .38, ta, wd * .76, tb - ta, "#f3f4f1", rr(2));
      s += vt(q.X, (ta + tb) / 2, q.name, Math.max(6, Math.min(wd * .6, 13, (tb - ta - 8) / Math.max(1, len(q.name)) / .62)), "#22262b");
    }
    return { s, x0: x0 - 70, x1: x1 + 70, y0, y1, p };
  }
  /** flat cable from [xa, xb] at ya to a connector [xc, xd] at yb */
  function ribbon(xa, xb, ya, xc, xd, yb) {
    const d = `M${n(xa)} ${n(ya)}L${n(xb)} ${n(ya)}L${n(xd)} ${n(yb)}L${n(xc)} ${n(yb)}z`;
    let s = P(d, "#000", 'opacity=".16" transform="translate(4 6)"') + P(d, "#a3aab1", sk("#6d747b", 1));
    for (let i = 1; i < 10; i++) s += L(xa + (xb - xa) * i / 10, ya, xc + (xd - xc) * i / 10, yb, "#7d848b", 1, 'opacity=".8"');
    return s + R(Math.min(xc, xd) - 6, yb - 16, Math.abs(xd - xc) + 12, 32, "#2a2d31", rr(3)) + R(Math.min(xa, xb) - 4, ya - 4, Math.abs(xb - xa) + 8, 12, "#5c636a", rr(2));
  }
  /** two thin wires (+/− or L/N) */
  const pair = (x1, y1, x2, y2, c1 = "#b07a3e", c2 = "#2f6fd8") => [[c1, -7], [c2, 7]].map(([c, o]) => P(`M${n(x1 + o)} ${n(y1)}C${n(x1 + o)} ${n((y1 + y2) / 2)} ${n(x2 + o)} ${n((y1 + y2) / 2)} ${n(x2 + o)} ${n(y2)}`, "none", `stroke="${c}" stroke-width="6"`)).join("");

  /** LED window: IN rows, status row, OUT rows. Everything off except PWR and RUN. */
  function ledWin(x, y, w, h, nIn, nOut, o = {}) {
    let s = R(x, y, w, h, "#16181c", rr(5) + sk("#0b0c0e", 1.2)) + R(x, y, w, h, U("glass"), rr(5));
    const cols = Math.max(nIn, nOut) > 16 && w > 300 ? 16 : 8, rIn = Math.ceil(nIn / cols), rOut = Math.ceil(nOut / cols);
    const lines = (nIn ? rIn + 1 : 0) + 1 + (nOut ? rOut + 1 : 0), lab = Math.min(34, w * .2);
    const cw = Math.min(24, (w - lab - 10) / cols), ch = Math.min(20, (h - 10) / lines), fz = Math.max(5, Math.min(10, ch * .62)), ink = "#c3c9d0";
    let yy = y + 5 + ch * .5;
    const grid = (k, rows, title) => {
      s += T(x + 5, yy + fz * .35, title, fz, ink, "start");
      if (cw > 11) for (let c = 0; c < cols; c++) s += T(x + lab + (c + .5) * cw, yy + fz * .35, String(c % 8), fz * .9, "#8f979f");
      yy += ch;
      for (let i = 0; i < k; i++) s += led(x + lab + ((i % cols) + .22) * cw, yy + ((i / cols) | 0) * ch - ch * .2, cw * .56, ch * .4, "#2f4a37");
      yy += rows * ch;
    };
    if (nIn) grid(nIn, rIn, o.inName || "IN");
    const st = [["PWR", ON], ["RUN", ON], ["ERR", RED_OFF]], sw = (w - 10) / 3;
    st.forEach(([t, c], i) => { s += led(x + 5 + i * sw, yy - ch * .2, Math.min(cw * .56, 12), ch * .4, c) + (sw > 34 ? T(x + 5 + i * sw + Math.min(cw * .56, 12) + 4, yy + fz * .35, t, Math.min(fz * .9, (sw - 20) / 2), ink, "start") : ""); });
    yy += ch;
    if (nOut) grid(nOut, rOut, o.outName || "OUT");
    return s;
  }
  const winSize = (nIn, nOut, cols = Math.max(nIn, nOut) > 16 ? 16 : 8) => [Math.min(34, 40) + cols * 22 + 12, ((nIn ? Math.ceil(nIn / cols) + 1 : 0) + 1 + (nOut ? Math.ceil(nOut / cols) + 1 : 0)) * 18 + 12];
  const nameText = (x0, x1, cy, s, ink, max = 36) => { const z = fitz(s, (x1 - x0) * .92, max, 7); return T((x0 + x1) / 2, cy + z * .36, s, z, ink, "middle", 'font-weight="600" letter-spacing=".5"'); };

  /** the middle of a brick: LED window, card slot, pots, port, display, name */
  function brickFace(m, pal, x0, y0, x1, y1, nIn, nOut) {
    const fw = x1 - x0, fh = y1 - y0, cy = (y0 + y1) / 2;
    if (fw < 40 || fh < 30) return "";
    let s = R(x0, y0, fw, fh, pal.face, 'rx="6" stroke="#000" stroke-width=".8" stroke-opacity=".12"');
    let lx = x0 + 12, rx = x1 - 12, free = fh / 2 - 70;   // free: height above what sits in the middle of the front
    const ink = pal.ink;
    if (pal.lcd) {   // small display and keys (LOGO! type)
      const dw = Math.min(fw * .5, 340), dh = Math.min(fh * .42, 190);
      s += R(lx, cy - dh / 2 - 20, dw, dh, "#2b2e33", rr(5)) + R(lx + 10, cy - dh / 2 - 10, dw - 20, dh - 20, "#a9b39d", rr(2)) + R(lx + 10, cy - dh / 2 - 10, dw - 20, dh - 20, U("glass"), rr(2));
      const kx = lx + dw + 40, ky = cy - 30;
      if (kx + 60 < rx) {
        s += [[0, -34], [-34, 0], [34, 0], [0, 34]].map(([a, b]) => R(kx + a - 14, ky + b - 12, 28, 24, "#3b3f45", rr(4))).join("") + R(kx - 46, ky + 66, 40, 24, "#3b3f45", rr(4)) + R(kx + 6, ky + 66, 40, 24, "#3b3f45", rr(4));
        s += P(`M${n(kx - 6)} ${n(ky - 30)}l6 -8l6 8zM${n(kx - 6)} ${n(ky + 30)}l6 8l6 -8zM${n(kx - 30)} ${n(ky - 6)}l-8 6l8 6zM${n(kx + 30)} ${n(ky - 6)}l8 6l-8 6z`, "#cfd4d9");
      }
      lx = Math.min(rx, kx + 70);
      return s + makerText(m, pal, x0 + 14, x1 - 14, y0 + 10, cy - dh / 2 - 26) + nameText(x0 + 12, x0 + 12 + dw, cy + dh / 2 + 10, m.name, ink, 22);
    }
    if (pal.stat) {   // status LEDs on the left
      const z = Math.min(10, fh / 9);
      [["RUN", ON], ["ERR", RED_OFF], ["PWR", ON]].forEach(([t, c], i) => { s += led(lx, cy - z * 3.2 + i * z * 2.4, z * 1.4, z * .9, c) + T(lx + z * 1.8, cy - z * 3.2 + i * z * 2.4 + z * .8, t, z, ink, "start"); });
      lx += z * 6;
    }
    if (!pal.leds && (nIn || nOut)) {
      let [ww, wh] = winSize(nIn, nOut);
      ww = Math.min(ww, fw * (fw < 420 ? .9 : .46)); wh = Math.min(wh, fh - 16);
      if (fw < 420) {
        s += ledWin(x0 + (fw - ww) / 2, y0 + 8, ww, wh, nIn, nOut);
        const mid = (y0 + 8 + wh + y1) / 2;
        return s + makerText(m, pal, x0 + 12, x1 - 12, y0 + wh + 18, mid - 18, 22) + nameText(x0 + 10, x1 - 10, mid, m.name, ink, 26);
      }
      if (pal.win === "L") { s += ledWin(lx, cy - wh / 2, ww, wh, nIn, nOut); lx += ww + 16; } else { s += ledWin(rx - ww, cy - wh / 2, ww, wh, nIn, nOut); rx -= ww + 16; }
      free = cy - wh / 2 - y0;
    }
    if (pal.card && rx - lx > 260) {   // memory card cover and RUN/STOP switch
      const cw = 110, ch = Math.min(120, fh * .5), y = cy - ch / 2;
      s += R(lx, y, cw, ch, "#000", 'rx="4" opacity=".08"') + R(lx + 12, y + 16, 64, 8, "#1c1f23", rr(2)) + R(lx + 86, y + 12, 14, 36, "#2c3036", rr(3)) + R(lx + 86, y + 12, 14, 16, "#9aa2aa", rr(3))
        + T(lx + 12, y + 44, "CARD", 9, ink, "start") + T(lx + 93, y + 62, "RUN", 8, ink) + T(lx + 93, y + ch - 10, "STOP", 8, ink);
      lx += cw + 14;
    }
    if (pal.pots && rx - lx > 240) { s += [0, 1].map((i) => C(lx + 20 + i * 40, cy - 30, 13, U("met"), sk("#767e87", 1.2)) + rot(30 + i * 50, lx + 20 + i * 40, cy - 30, R(lx + 11 + i * 40, cy - 32, 18, 4, "#5d646c"))).join(""); lx += 92; }
    if (pal.port && rx - lx > 240) { s += R(lx, cy + 4, 84, 56, "#000", 'rx="6" opacity=".1"') + R(lx + 4, cy + 8, 76, 48, "none", rr(5) + sk(ink, 1) + ' stroke-opacity=".25"') + R(lx + 32, cy + 52, 20, 6, "#000", 'rx="2" opacity=".2"'); lx += 96; }
    if (pal.btn && rx - lx > 160) { s += C(lx + 18, cy + 40, 12, "#c9ced3", sk("#8a929a", 1.4)) + C(lx + 18, cy + 40, 12, U("ball"), 'opacity=".5"'); }
    if (pal.vents && fh > 200) for (let i = 0; i < 5; i++) s += R(rx - 120 + i * 24, y0 + 12, 14, 34, "#000", 'rx="4" opacity=".12"');
    const nz = Math.min(40, fh * .16), ny = pal.port || pal.pots ? cy + Math.min(fh * .3, 90) : cy;
    const maker = free > 44 ? makerText(m, pal, x0 + 16, rx - (pal.vents ? 140 : 0), y0 + 12, y0 + free - 8) : makerText(m, pal, lx, rx, y0 + 8, ny - nz * .7, 22);
    return s + maker + nameText(lx, rx, ny, m.name, ink, nz);
  }

  /** RJ45 socket seen from the front, centre (x, y) */
  const rjFront = (x, y, w = 150, h = 126) => R(x - w / 2, y - h / 2, w, h, U("met"), rr(5) + sk("#79818a", 1.6)) + R(x - w * .38, y - h * .34, w * .76, h * .52, "#14161a", rr(3)) + R(x - w * .17, y + h * .16, w * .34, h * .18, "#14161a", rr(2))
    + Array.from({ length: 8 }, (_, i) => R(x - w * .27 + i * w * .072, y - h * .34, w * .032, h * .2, U("gold"))).join("") + R(x - w * .46, y - h * .46, w * .16, h * .09, ON, rr(2)) + R(x + w * .3, y - h * .46, w * .16, h * .09, AMB, rr(2));
  /** RUN / STOP / RESET toggle */
  const runSw = (x, y, ink) => R(x, y, 34, 96, "#24272c", rr(4)) + R(x + 4, y + 6, 26, 30, U("met"), rr(3) + sk("#79818a", 1)) + [["RUN", 22], ["STOP", 54], ["RESET", 86]].map(([t, d]) => T(x + 42, y + d, t, 13, ink, "start")).join("");
  /** LED names and dots printed on a light front (FX5UJ): IN rows, status, OUT rows */
  function ledPrint(x, y, w, h, nIn, nOut) {
    const ink = "#4a5058", off = "#8fa096", cols = 8, rIn = Math.ceil(nIn / cols), rOut = Math.ceil(nOut / cols), lab = 34, cw = Math.min(30, (w - lab) / cols), ch = Math.min(26, h / (rIn + rOut + 5));
    let s = "", yy = y + ch * .7;
    const grid = (k, rows, title) => {
      s += T(x, yy + 5, title, 15, ink, "start", 'font-weight="600"');
      for (let c = 0; c < cols; c++) s += T(x + lab + (c + .5) * cw, yy + 5, String(c), 12, ink);
      for (let i = 0; i < k; i++) s += led(x + lab + ((i % cols) + .24) * cw, yy + (1 + ((i / cols) | 0)) * ch - 4, cw * .52, 9, off);
      yy += (rows + 1) * ch;
    };
    grid(nIn, rIn, "IN");
    [["PWR", ON], ["ERR", "#b9a3a3"], ["P.RUN", ON], ["BAT", "#b9a3a3"]].forEach(([t, c], i) => { const a = x + (i % 2) * (w / 2), b = yy + ch * .4 + ((i / 2) | 0) * ch; s += led(a, b - 4, 16, 9, c) + T(a + 22, b + 5, t, 13, ink, "start"); });
    yy += ch * 2.8;
    grid(nOut, rOut, "OUT");
    return s;
  }
  /** cover of the extension connector on the right of an FX5 front */
  const extCover = (x, y, w, h) => R(x, y, w, h, "#000", 'rx="8" opacity=".07"') + R(x + 3, y + 3, w - 6, h - 6, "#e9e9e5", rr(7) + sk("#000", 1) + ' stroke-opacity=".18"') + R(x + w - 26, y + h * .3, 10, h * .4, "#000", 'rx="3" opacity=".12"');
  /** FX5U: left cover open (RS-485 and analog terminals, SD card, switch), black panel with the LAN jack, the board cover and the LEDs */
  function faceFx5u(m, pal, x0, y0, x1, y1, nIn, nOut, W, jackAt) {
    const px = 352, pw = nIn > 16 ? 1090 : 800, pe = px + pw, ph = y1 - y0 - 8, ink = "#4a5058", bw = nIn > 16 ? 350 : 300, bx = px + 186, lx = bx + bw + 24;
    let s = R(x0, y0 + 4, px - 14 - x0, ph, "#cfd0cb", rr(6) + sk("#000", 1) + ' stroke-opacity=".16"');
    s += R(x0 + 16, y0 + 24, 44, 168, "#24272c", rr(4)) + R(x0 + 26, y0 + 34, 24, 148, "#0f1114", rr(2)) + T(x0 + 38, y0 + 210, "SD", 13, ink) + runSw(x0 + 106, y0 + 30, ink) + R(x0 + 16, y1 - 150, 92, 54, "#b9bab5", rr(4)) + T(x0 + 62, y1 - 76, "BAT", 12, ink);
    s += shade(px, y0 + 4, pw, ph, 8) + R(px, y0 + 4, pw, ph, "#17191d", rr(8) + sk("#0b0c0e", 1.4)) + R(px, y0 + 4, pw, ph, U("glass"), 'rx="8" opacity=".5"') + L(px + 22, y0 + 150, bx - 18, y0 + 150, "#c4262e", 4);
    s += [["CARD", ON], ["RD", OFF], ["SD", OFF], ["SD/RD", OFF]].map(([t, c], i) => led(px + 26, y0 + 34 + i * 26, 18, 10, c) + T(px + 54, y0 + 44 + i * 26, t, 15, "#c3c9d0", "start")).join("");
    s += rjFront(jackAt ? jackAt.X : px + 92, jackAt ? jackAt.Y : y1 - 130) + T(px + 92, (jackAt ? jackAt.Y : y1 - 130) - 76, "LAN", 15, "#c3c9d0");
    s += R(bx, y0 + 34, bw, ph - 60, "#23262b", rr(6) + sk("#3a3f46", 1.6)) + R(bx + bw * .36, y1 - 66, bw * .28, 12, "#33383f", rr(3)) + nameText(bx + 6, bx + bw - 6, y0 + 110, m.name, "#eef1f4", 40) + T(bx + bw / 2, y0 + 160, "MELSEC iQ-F", 22, "#c3c9d0") + T(bx + bw / 2, y1 - 100, "MITSUBISHI ELECTRIC", fitz("MITSUBISHI ELECTRIC", bw - 40, 20), "#c3c9d0", "middle", 'letter-spacing=".5"');
    s += ledWin(lx, y0 + 34, pe - lx - 18, ph - 60, nIn, nOut);
    if (x1 - pe > 90) s += extCover(Math.max(pe + 24, x1 - 300), y0 + 60, Math.min(270, x1 - pe - 40), ph - 110);
    return s;
  }
  /** FX5UJ: white front, black panel left of the middle, LEDs printed on the white part */
  function faceFx5uj(m, pal, x0, y0, x1, y1, nIn, nOut, W, jackAt) {
    const px = 236, pw = 350, pe = px + pw, ph = y1 - y0 - 8, ink = "#4a5058", jx = jackAt ? jackAt.X : 105, jy = jackAt ? jackAt.Y : (y0 + y1) / 2;
    let s = R(14, y0 + 4, px - 28, ph, "#cfd0cb", rr(6) + sk("#000", 1) + ' stroke-opacity=".16"') + rjFront(jx, jy, 144, 122) + T(jx, jy - 72, "LAN", 15, ink);
    s += R(jx - 34, y0 + 60, 68, 34, U("met"), rr(6) + sk("#79818a", 1.4)) + R(jx - 24, y0 + 69, 48, 16, "#14161a", rr(3)) + T(jx, y0 + 46, "USB", 14, ink) + runSw(jx - 66, y1 - 124, ink);
    s += shade(px, y0 + 4, pw, ph, 8) + R(px, y0 + 4, pw, ph, "#17191d", rr(8) + sk("#0b0c0e", 1.4)) + R(px, y0 + 4, pw, ph, U("glass"), 'rx="8" opacity=".6"') + L(px + 20, y0 + 120, pe - 20, y0 + 120, "#c4262e", 4) + nameText(px + 8, pe - 8, y0 + 74, m.name, "#eef1f4", 38)
      + T(px + pw / 2, y0 + 160, "MELSEC iQ-F", 22, "#c3c9d0") + T(px + pw / 2, y1 - 40, "MITSUBISHI ELECTRIC", fitz("MITSUBISHI ELECTRIC", pw - 40, 20), "#c3c9d0", "middle", 'letter-spacing=".5"');
    const ew = x1 - pe > 420 ? Math.min(330, x1 - pe - 330) : Math.max(46, x1 - pe - 292);
    s += ledPrint(pe + 22, y0 + 18, Math.min(262, x1 - pe - ew - 34), ph - 24, nIn, nOut) + extCover(x1 - ew, y0 + 40, ew, ph - 72);
    return s;
  }

  function prep(m) {
    const W = m.size_mm[0] * 10, Hh = m.size_mm[1] * 10;
    const ps = m.pins.map((p, i) => ({ i, key: p.key || p.name, name: String(p.name ?? p.key), kind: p.kind, X: n(p.x * 10), Y: n(p.y * 10), dir: p.dir || "T" }));
    return { W, Hh, ps, pal: palOf(m) };
  }
  /** pins sorted into: rows inside the body, strips above/below, the left column, the rest */
  function sortPins(ps, W, Hh) {
    const g = { T: [], B: [], up: [], down: [], side: [], odd: [] };
    for (const p of ps) {
      if (p.kind === "eth" && p.X > 6) g.jack = p;        // LAN jack on the front face: drawn by the face
      else if (p.dir === "L" && p.X <= 6) g.side.push(p);
      else if (p.Y < 0) g.up.push(p);
      else if (p.Y > Hh) g.down.push(p);
      else if ((p.dir === "T" || p.dir === "B") && p.X >= 0 && p.X <= W) g[p.dir].push(p);
      else g.odd.push(p);
    }
    return g;
  }
  /** strips above / below plus their ribbons to the body; con(side) -> [xc, xd, yb] where the ribbon plugs in */
  function strips(g, m, con) {
    const sh = (m.strip?.h || 26) * 10;
    let s = "", top = 0, bot = 0, lo = 0, hi = 0, wires = "";
    const Hh = m.size_mm[1] * 10, W = m.size_mm[0] * 10;
    for (const [list, up] of [[g.up, true], [g.down, false]]) {
      if (!list.length) continue;
      const rows = new Map(); for (const p of list) { const k = Math.round(p.Y); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(p); }
      for (const row of rows.values()) {
        const st = strip(row, up, sh);
        s += st.s; lo = Math.min(lo, st.x0); hi = Math.max(hi, st.x1);
        if (up) top = Math.max(top, -st.y0 + 4); else bot = Math.max(bot, st.y1 - Hh + 4);
        const io = row.filter((p) => p.kind === "x" || p.kind === "y" || p.kind === "ss" || p.kind === "com" || p.kind === "com0"), sup = row.filter((p) => /^(L|N|dcp|dcn)$/.test(p.kind));
        const a = Math.min(...(io.length ? io : row).map((p) => p.X)), b = Math.max(...(io.length ? io : row).map((p) => p.X)), mid = (a + b) / 2, half = Math.min((b - a) / 2 + 20, 220);
        const [xc, xd, yb] = con(up);
        const edge = up ? st.y1 : st.y0;
        wires += ribbon(mid - half, mid + half, edge, xc, xd, yb);
        if (sup.length) { const sx = sup.reduce((q, p) => q + p.X, 0) / sup.length, tx = Math.max(30, Math.min(W - 30, sx)); wires += pair(sx, edge, tx, up ? 24 : Hh - 24) + R(tx - 22, up ? 10 : Hh - 38, 44, 28, "#2a2d31", rr(3)); }
      }
    }
    return { s, wires, top, bot, over: [Math.max(0, -lo), Math.max(0, hi - W)] };
  }

  /** brick PLC: terminal rows on the body (FX5U, FX5UJ and all one-piece PLCs) */
  function brick(m) {
    const { W, Hh, ps, pal } = prep(m), g = sortPins(ps, W, Hh);
    if (g.up.length || g.down.length) return slim(m);
    const p0 = (m.pitch || 8) * 10, zt = zone(g.T, "T", W, Hh, pal, p0), zb = zone(g.B, "B", W, Hh, pal, p0);
    let s = panel(0, 0, W, Hh, pal.body, 12) + zt.s + zb.s;
    let fy0 = zt.edge + 10, fy1 = zb.edge - 10;
    if (pal.leds) {   // one LED next to every input and output terminal
      for (const p of g.T) if (p.kind === "x") s += led(p.X - 6, zt.edge + 8, 12, 7, "#2f4a37");
      for (const p of g.B) if (p.kind === "y") s += led(p.X - 6, zb.edge - 15, 12, 7, "#2f4a37");
      fy0 += 14; fy1 -= 14;
    }
    const sc = g.side.length ? sideCol(g.side, pal, zt.edge, zb.edge) : { s: "", wid: 0 };
    const fx0 = g.side.length ? sc.wid + 14 : 12, fx1 = W - (pal.ext ? 44 : 12);
    if (pal.ext && !/^fx5uj?$/.test(m.art || "")) s += R(W - 36, fy0, 24, fy1 - fy0, "#000", 'rx="4" opacity=".1"') + L(W - 24, fy0 + 10, W - 24, fy1 - 10, "#000", 1.2, 'opacity=".18"');
    const nIn = ps.filter((p) => p.kind === "x").length, nOut = ps.filter((p) => p.kind === "y").length, face = { fx5u: faceFx5u, fx5uj: faceFx5uj }[m.art];
    s += face ? face(m, pal, fx0, fy0, W - 12, fy1, nIn, nOut, W, g.jack) : brickFace(m, pal, fx0, fy0, fx1, fy1, nIn, nOut) + (g.jack ? rjFront(g.jack.X, g.jack.Y) : "");
    s += sc.s + g.odd.map((p) => lone(p, pal)).join("");
    return { w: W, h: Hh, svg: s, top: 0, bot: 0, over: [0, 0] };
  }

  /** slim PLC with front connectors wired to DIN-rail strips (FX5UC, FX3UC, DVP-S, FP0R, M221 Book, AS) */
  function slim(m) {
    const { W, Hh, ps, pal } = prep(m), g = sortPins(ps, W, Hh), nIn = ps.filter((p) => p.kind === "x").length, nOut = ps.filter((p) => p.kind === "y").length;
    const sc = g.side.length ? sideCol(g.side, pal, 0, Hh) : { s: "", wid: 0 };
    const cx0 = 20, cx1 = W - 20, ch = Math.min(110, Hh * .13);
    const conn = (y, k) => { let s = R(cx0, y, cx1 - cx0, ch, "#1f2226", rr(4)) + R(cx0, y, cx1 - cx0, ch, U("soft"), 'rx="4" opacity=".3"'); const cols = Math.max(2, Math.floor((cx1 - cx0 - 20) / 26)); for (let r = 0; r < 2; r++) for (let c = 0; c < Math.min(cols, k); c++) s += R(cx0 + 12 + c * 26, y + ch * .3 + r * ch * .26, 12, 9, "#7d848b", rr(1)); return s; };
    let s = panel(0, 0, W, Hh, pal.body, 10);
    const tY = 26, bY = Hh - 26 - ch;
    s += (g.up.length ? conn(tY, Math.ceil(nIn / 2) || 8) : "") + (g.down.length ? conn(bY, Math.ceil(nOut / 2) || 8) : "");
    const fx0 = g.side.length ? Math.min(W * .5, sc.wid + 10) : 14, fy0 = tY + ch + 16, fy1 = bY - 16, fw = W - 14 - fx0;
    if (fw > 60 && fy1 - fy0 > 120) {
      const wh = Math.min((fy1 - fy0) * .55, winSize(nIn, nOut, 8)[1]), ww = Math.min(fw, winSize(nIn, nOut, 8)[0]);
      s += ledWin(fx0 + (fw - ww) / 2, fy0, ww, wh, nIn, nOut);
      const ny = (fy0 + wh + fy1) / 2;
      if (fw > 300 || len(m.name) < 12) s += makerText(m, pal, fx0 + 4, W - 18, fy0 + wh + 10, ny - 18, 20);
      s += fw > 300 || len(m.name) < 12 ? nameText(fx0, W - 14, ny, m.name, pal.ink, 26) : vt(fx0 + fw / 2 - 6, ny, m.name, fitz(m.name, fy1 - fy0 - wh - 20, 22, 7), pal.ink, "middle", 'font-weight="600"');
    }
    const st = strips(g, m, (up) => [cx0 + 20, cx1 - 20, up ? tY + ch / 2 : bY + ch / 2]);
    s = st.s + s + st.wires + sc.s + g.T.concat(g.B, g.odd).map((p) => lone(p, pal)).join("");
    return { w: W, h: Hh, svg: s, top: st.top, bot: st.bot, over: st.over };
  }

  /** CPU + input module + output module on a base or DIN rail, wired through strips */
  function rack(m) {
    const { W, Hh, ps, pal } = prep(m), g = sortPins(ps, W, Hh), mods = m.mods || { cpu: m.name, in: "IN", out: "OUT" };
    let s = "";
    const over = [0, 0];
    if (pal.base) s += panel(0, 0, W, Hh, pal.base, 6) + Array.from({ length: 6 }, (_, i) => C(16, 30 + i * (Hh - 60) / 5, 6, "#000", 'opacity=".15"')).join("");
    else { s += shade(-40, Hh * .38, W + 80, 170, 2, .15) + R(-40, Hh * .38, W + 80, 170, U("tinv"), rr(2) + sk("#7d848b", 1.2)); over[0] = over[1] = 40; }
    const inset = pal.base ? 12 : 0, mw = W - 2 * inset, cw = Math.round(mw * .4), iw = (mw - cw) / 2, y0 = inset, mh = Hh - 2 * inset;
    const mod = (x, w) => panel(x + 2, y0, w - 4, mh, pal.body, 5) + R(x + 2, y0, w - 4, 16, "#000", 'rx="5" opacity=".08"');
    // CPU
    const cx = inset;
    s += mod(cx, cw);
    const st = [["RUN", ON], ["ERR", RED_OFF], ["USER", OFF], ["BAT", OFF]];
    s += R(cx + 72, y0 + 30, cw - 90, 26 + st.length * 18, "#16181c", rr(4)) + st.map(([t, c], i) => led(cx + 82, y0 + 44 + i * 18, 12, 8, c) + T(cx + 100, y0 + 52 + i * 18, t, 9, "#c3c9d0", "start")).join("");
    if (pal.disp) s += R(cx + 72, y0 + 140, cw - 90, 70, "#121418", rr(4)) + R(cx + 80, y0 + 148, cw - 106, 54, "#2b3a46", rr(2)) + R(cx + 80, y0 + 148, cw - 106, 54, U("glass"), rr(2));
    const dx = cx + 72, dw = cw - 90, dt = y0 + (pal.disp ? 226 : 150), db = y0 + mh - 176;   // the door in front of card and switch
    s += R(dx, dt, dw, db - dt, pal.face, rr(5) + sk("#000", 1.2) + ' stroke-opacity=".25"') + R(dx, dt, dw, db - dt, U("sheen"), 'rx="5" opacity=".5"') + R(dx + dw / 2 - 34, db - 14, 68, 8, "#000", 'rx="4" opacity=".22"');
    s += makerText(m, pal, dx + 14, dx + dw - 14, dt + 12, dt + (db - dt) * .42, 24);
    { const z = fitz(mods.cpu, dw - 24, 34, 6); s += T(dx + dw / 2, dt + (db - dt) * .62 + z * .36, mods.cpu, z, pal.ink, "middle", 'font-weight="600"'); }
    s += R(dx, y0 + mh - 150, dw, 18, "#1c1f23", rr(3)) + T(dx, y0 + mh - 158, "CARD", 11, pal.ink, "start");
    s += R(dx, y0 + mh - 110, 84, 30, "#24272c", rr(4)) + R(dx + 5, y0 + mh - 106, 34, 22, U("met"), rr(3) + sk("#79818a", 1)) + T(dx + 94, y0 + mh - 90, "RUN / STOP", 12, pal.ink, "start");
    // input and output modules: the IN module's front connector at the top, the OUT module's at the bottom,
    // so each ribbon stays short and never covers a LED window or a label
    // a door with the name on it, upright when the name is too long for the width
    const band = (x, w, t, a, b) => {
      const z = fitz(t, w - 64, 30, 6), door = R(x + 20, a, w - 40, b - a, pal.face, rr(5) + sk("#000", 1.2) + ' stroke-opacity=".25"') + R(x + 20, a, w - 40, b - a, U("sheen"), 'rx="5" opacity=".5"') + R(x + w / 2 - 26, b - 14, 52, 8, "#000", 'rx="4" opacity=".22"');
      return door + (z >= 14 ? T(x + w / 2, (a + b) / 2 + z * .35, t, z, pal.ink, "middle", 'font-weight="600"') : vt(x + w / 2 - 6, (a + b) / 2, t, fitz(t, b - a - 40, 28, 6), pal.ink, "middle", 'font-weight="600"'));
    };
    const io = (x, w, t, k, up) => {
      let q = mod(x, w);
      const lw = Math.min(w - 40, 150), lx = x + (w - lw) / 2, lh = 20 + Math.ceil(k / 2) * 12.5;
      const cy = up ? y0 + 26 : y0 + mh - 106, ly = up ? cy + 100 : y0 + 30;
      q += R(lx, ly, lw, lh, "#16181c", rr(4)) + Array.from({ length: k }, (_, i) => led(lx + 14 + (i % 2) * (lw / 2), ly + 10 + ((i / 2) | 0) * 12.5, 12, 7, "#2f4a37") + T(lx + 30 + (i % 2) * (lw / 2), ly + 17 + ((i / 2) | 0) * 12.5, String(i), 7, "#8f979f", "start")).join("");
      q += R(x + 20, cy, w - 40, 80, "#1f2226", rr(4)) + Array.from({ length: 20 }, (_, i) => R(x + 28 + (i % 10) * ((w - 56) / 10), cy + 20 + ((i / 10) | 0) * 26, 8, 8, "#7d848b", rr(1))).join("");
      if (pal.slices) for (let i = 1; i < pal.slices; i++) q += L(x + (w * i) / pal.slices, y0 + 4, x + (w * i) / pal.slices, y0 + mh - 4, "#000", 1.4, 'opacity=".2"');
      return q + (up ? band(x, w, t, ly + lh + 14, y0 + mh - 100) : band(x, w, t, ly + lh + 14, cy - 14));
    };
    const ix = inset + cw, ox = ix + iw;
    s += io(ix, iw, mods.in, Math.max(16, Math.min(32, ps.filter((p) => p.kind === "x").length)), true) + io(ox, iw, mods.out, Math.max(16, Math.min(32, ps.filter((p) => p.kind === "y").length)), false);
    const sc = g.side.length ? sideCol(g.side, pal, y0 + 20, y0 + mh - 20) : { s: "" };
    const sts = strips(g, m, (up) => (up ? [ix + 30, ix + iw - 30, y0 + 66] : [ox + 30, ox + iw - 30, y0 + mh - 66]));
    s = sts.s + s + sts.wires + sc.s + g.T.concat(g.B, g.odd).map((p) => lone(p, pal)).join("");
    return { w: W, h: Hh, svg: s, top: sts.top, bot: sts.bot, over: [Math.max(over[0], sts.over[0]), Math.max(over[1], sts.over[1])] };
  }

  /** unknown art: a plain box with every terminal and the name */
  function plainPlc(m) {
    const { W, Hh, ps } = prep(m), pal = PAL.plain, g = sortPins(ps, W, Hh), p0 = (m.pitch || 8) * 10;
    const zt = zone(g.T, "T", W, Hh, pal, p0), zb = zone(g.B, "B", W, Hh, pal, p0), sc = g.side.length ? sideCol(g.side, pal, 0, Hh) : { s: "", wid: 0 };
    const st = strips(g, m, (up) => [W * .3, W * .7, up ? 8 : Hh - 8]);
    const svg = st.s + panel(0, 0, W, Hh, pal.body, 10) + zt.s + zb.s + nameText((sc.wid || 0) + 12, W - 12, (zt.edge + zb.edge) / 2, m.name || m.id || "PLC", pal.ink, 30) + st.wires + sc.s + g.odd.map((p) => lone(p, pal)).join("");
    return { w: W, h: Hh, svg, top: st.top, bot: st.bot, over: st.over };
  }

  /** the panel's terminal strip: one group of terminals per potential, wires enter from above and below */
  const RAIL = { pitch: 54, h: 232, gap: 18, end: 48, inset: 26 };
  H.rail = (groups) => {
    const { pitch: p, h, gap, end, inset } = RAIL, out = [];
    let x = end, s = "";
    for (const g of groups) {
      const w = g.n * p, ways = [];
      for (let i = 0; i < g.n; i++) {
        const a = x + i * p, cx = a + p / 2;
        ways.push(n(cx));
        s += R(a + 1, 0, p - 2, h, g.color, rr(5) + sk("#1e242c", 1) + ' stroke-opacity=".45"') + (g.key === "@PE" ? R(cx - 5, 2, 10, h - 4, "#e3c21b") : "") + R(a + 1, 0, p - 2, h, U("cylh"), 'rx="5" opacity=".32"');
        for (const [hy, sy] of [[12, 62], [h - 40, h - 62]]) s += R(cx - 14, hy, 28, 28, "#101215", rr(4)) + C(cx, sy, 19, "#15171a") + screw(cx, sy, 15, 12 + ((i * 47 + w) % 150));
      }
      s += R(x + 5, h / 2 - 24, w - 10, 48, "#f7f8f5", rr(4) + sk("#1e242c", 1) + ' stroke-opacity=".35"') + T(x + w / 2, h / 2 + 14, g.label, Math.min(40, tz(g.label, w - 16, 40)), "#20252b", "middle", 'font-weight="700"');
      out.push({ key: g.key, x: n(x), w: n(w), ways });
      x += w + gap;
    }
    const W = x - gap + end, stop = (a) => R(a, 30, 36, h - 60, "#3a3e44", rr(5)) + R(a, 30, 36, h - 60, U("sheen"), rr(5)) + cross(a + 18, h / 2, 9);
    s = shade(-34, h / 2 - 88, W + 68, 176, 2, .15) + R(-34, h / 2 - 88, W + 68, 176, U("tinv"), rr(2) + sk("#7d848b", 1.2)) + [-24, W + 6].map((a) => R(a, h / 2 - 16, 18, 32, "#6f767d", 'rx="7" opacity=".6"')).join("") + stop(4) + stop(W - 40) + s;
    return { w: n(W), h, svg: s, inset, groups: out };
  };

  /** FX5 expansion adapter (ADP): light housing, status LEDs, terminal block down the left side */
  H.adapter = (key) => {
    const A = D.addons?.[key];
    if (!A) return null;
    const W = 176, Hh = 1060, pal = PAL.fx5, N = A.t.length, p = 62, y0 = 214, yb = y0 + N * p, pins = [];
    let s = panel(0, 0, W, Hh, pal.body, 10) + R(10, 12, W - 20, Hh - 24, pal.face, rr(6) + sk("#000", 1) + ' stroke-opacity=".14"') + nameText(12, W - 12, 46, A.name, pal.ink, 24);
    s += [["POWER", ON], ["RUN", OFF], ["ERROR", RED_OFF]].map(([t, c], i) => led(26, 84 + i * 30, 20, 11, c) + T(56, 95 + i * 30, t, 16, pal.ink, "start")).join("");
    s += R(0, y0 - 12, 84, yb - y0 + 24, pal.term, rr(6)) + R(0, y0 - 12, 84, yb - y0 + 24, U("soft"), 'rx="6" opacity=".35"');
    A.t.forEach(([name, kind], i) => {
      const y = y0 + (i + .5) * p;
      s += R(0, y - 11, 18, 22, "#0c0d0f", rr(3)) + R(24, y - 24, 48, 48, "#121418", rr(4)) + (kind === "blank" ? C(48, y, 10, "#3b3f45") : screw(48, y, 18, 20 + ((i * 47) % 140)) + T(94, y + 8, name, 22, pal.ink, "start"));
      if (kind !== "blank") pins.push({ name, x: 0, y: n(y), dir: "L" });
    });
    if (yb < 800) s += R(94, yb + 60, 64, 150, "#24272c", rr(5)) + R(104, yb + 74, 44, 60, U("met"), rr(4) + sk("#79818a", 1));      // terminating resistor switch of the RS-485 adapter
    return { w: W, h: Hh, svg: s, pins };
  };

  /** DIN-rail 24 V supply (about 60–120 W): mains in at the top, 24 V out at the bottom */
  H.psu24 = () => {
    const W = 420, Hh = 900, pins = [], term = [["L", "L", 70], ["N", "N", 160], ["PE", "PE", 250]], out = [["+V", "+V", 80], ["+V", null, 160], ["−V", "−V", 250], ["−V", null, 330]];
    let s = R(-30, Hh / 2 - 88, W + 60, 176, U("tinv"), rr(2) + sk("#7d848b", 1.2)) + panel(0, 0, W, Hh, "#c9cdd1", 10) + R(0, 0, W, 130, "#2b2f35", rr(10)) + R(0, Hh - 130, W, 130, "#2b2f35", rr(10));
    for (let i = 0; i < 9; i++) s += R(34 + i * 40, 158, 24, 96, "#23272c", rr(10) + ' opacity=".75"') + R(34 + i * 40, Hh - 254, 24, 96, "#23272c", rr(10) + ' opacity=".75"');
    s += R(34, 290, W - 68, 320, "#eef0f1", rr(6) + sk("#000", 1) + ' stroke-opacity=".2"') + T(W / 2, 356, "DC POWER SUPPLY", 26, "#2a2f36", "middle", 'font-weight="600"') + T(W / 2, 430, "24 V", 62, "#1f3f8f", "middle", 'font-weight="700"')
      + T(W / 2, 478, "INPUT 100–240 VAC", 22, "#3c434b") + T(W / 2, 508, "OUTPUT 24 VDC", 22, "#3c434b") + C(96, 562, 13, ON) + T(120, 570, "DC OK", 22, "#2a2f36", "start") + C(300, 562, 20, "#2f6fd8") + cross(300, 562, 10) + T(330, 570, "ADJ", 20, "#2a2f36", "start");
    for (const [t, pin, x] of term) { s += R(x - 32, 22, 64, 64, "#121418", rr(5)) + screw(x, 54, 24, (x * 3) % 150) + T(x, 116, t, 24, LBL); pins.push({ name: pin, x, y: 54, dir: "T" }); }
    for (const [t, pin, x] of out) { s += R(x - 32, Hh - 86, 64, 64, "#121418", rr(5)) + screw(x, Hh - 54, 24, (x * 5) % 150) + T(x, Hh - 98, t, 24, LBL); if (pin) pins.push({ name: pin, x, y: Hh - 54, dir: "B" }); }
    return { w: W, h: Hh, svg: s, pins, mid: Hh / 2 };
  };

  const PLC_ART = { fx5u: brick, fx5uj: brick, brick, fx5uc: slim, rack };
  const plcCache = new WeakMap();
  H.plc = (m) => {
    if (!m || !Array.isArray(m.pins) || !Array.isArray(m.size_mm)) return null;
    if (plcCache.has(m)) return plcCache.get(m);
    let g;
    try { g = (PLC_ART[m.art] || plainPlc)(m); } catch (e) { g = plainPlc(m); g.error = String(e && e.message || e); }
    g.pins = m.pins.map((p) => ({ name: p.key || p.name, x: n(p.x * 10), y: n(p.y * 10), dir: p.dir || "T" }));
    plcCache.set(m, g);
    return g;
  };
  H.plcArts = () => Object.keys(PLC_ART);

  // ================================================================================================================
  // field devices
  // ================================================================================================================
  const WIRE = { bn: "#7a4a21", bu: "#2f6fd8", bk: "#24282e", wh: "#eceff2", og: "#f07f2a", rd: "#d62d2d", gn: "#1fa34a", ye: "#e8b50a", vt: "#7a5aa6", gy: "#9aa1a8" };
  const BY_NAME = [[/น้ำตาล/, "bn"], [/น้ำเงิน/, "bu"], [/ดำ/, "bk"], [/ขาว/, "wh"], [/ส้ม/, "og"], [/แดง/, "rd"], [/เขียว/, "gn"], [/เหลือง/, "ye"], [/ม่วง/, "vt"],
    [/^PE$/, "pe"], [/^L$/, "bn"], [/^N$/, "bu"], [/^\+24V$|^\+$/, "bn"], [/^(0V|GND)$/, "bu"], [/^OUT$/, "bk"], [/\+/, "rd"], [/[−-]/, "bk"]];
  const wireOf = (p, i) => (p.c && WIRE[p.c] ? p.c : (BY_NAME.find(([re]) => re.test(p.n)) || [])[1] || ["gy", "bk", "wh"][i % 3]);
  const INK = "#2f343a";

  /** context of one device drawing; grow() records what sticks out of the body */
  function devCtx(d, v, k) {
    const c = { d, v, k, W: (d.w || 40) * 10, H: (d.h || 40) * 10, dir: { T: "B", B: "T", L: "R" }[d.side] || "B", list: v.pins || d.pins || [], box: [0, 0, 0, 0] };
    c.box = [0, 0, c.W, c.H];
    c.grow = (x0, y0, x1, y1) => { const b = c.box; b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); };
    return c;
  }
  /** screw terminals on the side that faces the PLC -> { s, pins }. o: { mid, span, max, d (screw depth from the edge), r, block, ink } */
  function terms(c, o = {}) {
    const { W, H, dir, list } = c, k = list.length, side = dir === "R";
    const span = o.span ?? (side ? H * .7 : W * .72), p = k > 1 ? Math.min(o.max ?? 100, span / (k - 1)) : 0, mid = o.mid ?? (side ? H / 2 : W / 2), d = o.d ?? 40;
    const r = o.r ?? Math.max(9, Math.min(17, p ? p * .3 : 17));
    const pins = list.map((q, i) => { const a = n(mid + (i - (k - 1) / 2) * p); return side ? { name: q.n, x: n(W - d), y: a, dir: "R" } : { name: q.n, x: a, y: n(dir === "T" ? d : H - d), dir }; });
    let s = "";
    const bc = o.block ?? "#2b2e33", ink = o.ink ?? (bc === "none" ? INK : inkOf(bc));
    const fz = Math.min(13, ...pins.map((q) => (side ? fitz(q.name, 110, 13) : fitz(q.name, (p || 80) * .92, 13))));
    if (bc !== "none" && k) {
      const pad = r + 14, a0 = mid - ((k - 1) / 2) * p - pad, a1 = mid + ((k - 1) / 2) * p + pad, deep = d + r + 12 + (side ? 0 : fz + 4);
      s += side ? R(W - deep - Math.max(...pins.map((q) => tw(q.name, fz))) - 8, a0, deep + Math.max(...pins.map((q) => tw(q.name, fz))) + 8 - 4, a1 - a0, bc, rr(5)) : R(a0, dir === "T" ? 4 : H - deep, a1 - a0, deep - 4, bc, rr(5));
    }
    pins.forEach((q, i) => {
      s += R(q.x - r - 5, q.y - r - 5, 2 * r + 10, 2 * r + 10, "#15171a", rr(3)) + screw(q.x, q.y, r, 20 + i * 41);
      s += side ? T(q.x - r - 10, q.y + fz * .36, q.name, fz, ink, "end") : T(q.x, dir === "T" ? q.y + r + 8 + fz * .74 : q.y - r - 9, q.name, fz, ink);
    });
    return { s, pins };
  }
  /** cable sheath from (x1, y1) to (x2, y2) */
  const sheath = (x1, y1, x2, y2, c = "#2b2f35", w = 26) => L(x1, y1, x2, y2, "#000", w + 3, 'stroke-linecap="round" opacity=".35"') + L(x1, y1, x2, y2, c, w, 'stroke-linecap="round"') + L(x1, y1, x2, y2, "#fff", w * .25, 'stroke-linecap="round" opacity=".18"');
  /** single wires out of a cable end at (ex, ey) towards the PLC, ferrule at the tip -> { s, pins } */
  function leads(c, ex, ey, o = {}) {
    const { dir, list } = c, k = list.length, p = o.p ?? 52, ln = o.len ?? 160, near = o.near ?? 7, mid = o.mid ?? (dir === "R" ? ey : ex);
    let s = "";
    const pins = list.map((q, i) => {
      const off = (i - (k - 1) / 2), a = n(mid + off * p), col = wireOf(q, i), cc = col === "pe" ? WIRE.gn : WIRE[col];
      let d, tip, fer, lb;
      const fz = fitz(q.n, 70, 11, 7);
      if (dir === "R") { const ya = ey + off * near, tx = ex + ln; d = `M${n(ex)} ${n(ya)}C${n(ex + ln * .45)} ${n(ya)} ${n(ex + ln * .3)} ${a} ${n(tx - 30)} ${a}`; tip = { x: n(tx), y: a }; fer = R(tx - 30, a - 4.5, 30, 9, U("tinv"), rr(2)); lb = T(tx - 36, a - 9, q.n, fz, INK, "end"); c.grow(ex, a - 20, tx + 2, a + 20); }
      else { const up = dir === "T", xa = ex + off * near, ty = up ? ey - ln : ey + ln; d = `M${n(xa)} ${n(ey)}C${n(xa)} ${n(ey + (up ? -1 : 1) * ln * .45)} ${a} ${n(ey + (up ? -1 : 1) * ln * .3)} ${a} ${n(up ? ty + 30 : ty - 30)}`; tip = { x: a, y: n(ty) }; fer = R(a - 4.5, up ? ty : ty - 30, 9, 30, U("tin"), rr(2)); lb = vt(a + 7, up ? ty + 36 : ty - 36, q.n, fz, INK, up ? "end" : "start"); c.grow(a - 20, Math.min(ey, ty) - 2, a + 24, Math.max(ey, ty) + 2); }
      s += P(d, "none", 'stroke="#000" stroke-opacity=".35" stroke-width="11"') + P(d, "none", `stroke="${cc}" stroke-width="8.5"`) + (col === "pe" ? P(d, "none", `stroke="${WIRE.ye}" stroke-width="8.5" stroke-dasharray="14 14"`) : "") + P(d, "none", 'stroke="#fff" stroke-opacity=".3" stroke-width="2.4"') + fer + lb;
      return { name: q.n, x: tip.x, y: tip.y, dir };
    });
    return { s, pins };
  }
  /** cable leaving the body at the PLC side: sheath from (bx, by) out by `out`, then the single wires */
  function cable(c, bx, by, o = {}) {
    const out = o.out ?? 60, dir = c.dir;
    const [ex, ey] = dir === "R" ? [bx + out, by] : dir === "T" ? [bx, by - out] : [bx, by + out];
    c.grow(Math.min(bx, ex) - 16, Math.min(by, ey) - 16, Math.max(bx, ex) + 16, Math.max(by, ey) + 16);
    const g = leads(c, ex, ey, o);
    return { s: (o.gland ? gland(bx, by, dir) : "") + sheath(bx, by, ex, ey, o.col, o.w) + g.s, pins: g.pins };
  }
  const gland = (x, y, dir) => (dir === "R" ? R(x - 6, y - 22, 34, 44, "#2a2d32", rr(4)) + R(x + 22, y - 17, 12, 34, "#3a3e44", rr(3)) : R(x - 22, dir === "T" ? y - 28 : y - 6, 44, 34, "#2a2d32", rr(4)) + R(x - 17, dir === "T" ? y - 34 : y + 22, 34, 12, "#3a3e44", rr(3)));

  /** 22 mm operator: head drawn by head(cx, cy, r) and a contact / lamp block with the terminals on the PLC side */
  function operator(c, head, o = {}) {
    const { W, H, dir } = c, toT = dir === "T", bh = Math.round(H * .32), cx = W / 2;
    const hy0 = toT ? bh : 0, hy1 = toT ? H : H - bh, cy = (hy0 + hy1) / 2, r = Math.min(W * .46, (hy1 - hy0) * .48);
    const by = toT ? 0 : H - bh, bw = W * .8;
    let s = panel(cx - bw / 2, by, bw, bh, o.block || "#e7e7e3", 6) + R(cx - bw / 2 + 8, toT ? by + bh - 16 : by + 6, bw - 16, 10, o.mark || "#1fa34a", rr(2));
    const t = terms(c, { span: bw - 80, d: bh * .42, block: "none", r: 15, ink: INK });
    s += head(cx, cy, r) + t.s;
    return { s, pins: t.pins };
  }
  const bezel = (cx, cy, r) => C(cx + 4, cy + 6, r, "#000", 'opacity=".22"') + C(cx, cy, r, U("met"), sk("#7d858d", 2)) + C(cx, cy, r * .88, "#2a2d32");
  const capHead = (col) => (cx, cy, r) => bezel(cx, cy, r) + C(cx, cy, r * .76, col, sk("#0003", 2)) + C(cx, cy, r * .76, U("ball"), 'opacity=".55"') + C(cx, cy, r * .62, "none", sk("#fff", 2) + ' stroke-opacity=".25"');

  const DEV = {};
  DEV.pushbutton = (c) => operator(c, capHead(c.v.color || "#1fa34a"), { mark: c.v.nc ? "#d62d2d" : "#1fa34a" });
  DEV.selector = (c) => operator(c, (cx, cy, r) => bezel(cx, cy, r) + C(cx, cy, r * .76, "#1d2024") + C(cx, cy, r * .76, U("ball"), 'opacity=".3"') + rot(c.list.length > 2 ? 0 : -45, cx, cy, R(cx - r * .2, cy - r * .7, r * .4, r * 1.4, "#2c3036", rr(n(r * .14)) + sk("#000", 1.5)) + R(cx - 3, cy - r * .62, 6, r * .4, "#f2f4f6", rr(2))));
  DEV.keyswitch = (c) => operator(c, (cx, cy, r) => bezel(cx, cy, r) + C(cx, cy, r * .7, U("met"), sk("#7d858d", 1.5)) + C(cx, cy, r * .5, "#cdd2d7", sk("#8a929a", 1.2)) + R(cx - 6, cy - r * .36, 12, r * .72, "#25282d", rr(3)) + P(`M${n(cx - r * .2)} ${n(cy - r * .3)}h${n(r * .4)}v${n(-r * .5)}a${n(r * .2)} ${n(r * .2)} 0 0 0 ${n(-r * .4)} 0z`, "#c9a44a", sk("#8d6f22", 1.2)));
  DEV.estop = (c) => operator(c, (cx, cy, r) => R(cx - r * 1.04 + 4, cy - r * 1.04 + 6, r * 2.08, r * 2.08, "#000", `rx="${n(r * .26)}" opacity=".2"`) + R(cx - r * 1.04, cy - r * 1.04, r * 2.08, r * 2.08, "#f2c318", rr(n(r * .26)) + sk("#b8930b", 2)) + R(cx - r * 1.04, cy - r * 1.04, r * 2.08, r * 2.08, U("sheen"), rr(n(r * .26)))
    + C(cx, cy, r * .66, "#2a2d32") + C(cx + 3, cy + 6, r * .84, "#000", 'opacity=".25"') + C(cx, cy, r * .84, "#c81e24", sk("#8a1216", 2)) + C(cx, cy, r * .84, U("ball"), 'opacity=".5"') + C(cx, cy, r * .6, "#d42a30"), { mark: "#d62d2d" });
  DEV.pilot = (c) => operator(c, (cx, cy, r) => bezel(cx, cy, r) + C(cx, cy, r * .74, c.v.color || "#22c55e", sk("#0003", 2)) + C(cx, cy, r * .74, U("dome"), 'opacity=".35"') + E(cx - r * .22, cy - r * .26, r * .3, r * .18, "#fff", 'opacity=".55"'), { mark: "#eef0f2", block: "#dedfdb" });
  DEV.buzzer22 = (c) => operator(c, (cx, cy, r) => bezel(cx, cy, r) + C(cx, cy, r * .74, "#1b1d21") + [0, 1, 2].map((q) => Array.from({ length: q ? q * 6 : 1 }, (_, i) => C(cx + Math.cos((i * Math.PI * 2) / (q * 6 || 1)) * q * r * .22, cy + Math.sin((i * Math.PI * 2) / (q * 6 || 1)) * q * r * .22, r * .05, "#05060a")).join("")).join("") + C(cx, cy, r * .74, U("ball"), 'opacity=".25"'), { mark: "#2a2d32", block: "#dedfdb" });

  DEV.limitsw = (c) => {
    const { W, H } = c, bx = 20, by = 150, bw = W - 40, bh = H - 150;
    let s = R(70, 40, 200, 130, "#82898f", rr(8)) + R(70, 40, 200, 130, U("sheen"), rr(8)) + panel(bx, by, bw, bh, "#b7bcc1", 10) + R(bx + 24, by + 24, bw - 48, bh - 210, "none", rr(6) + sk("#8e959c", 2));
    s += [[bx + 40, by + 40], [bx + bw - 40, by + 40], [bx + 40, by + bh - 186], [bx + bw - 40, by + bh - 186]].map(([x, y]) => cross(x, y, 10)).join("");
    s += P("M170 105L292 -40", "none", 'stroke="#6f767d" stroke-width="20" stroke-linecap="round"') + P("M170 105L292 -40", "none", 'stroke="#c3c9cf" stroke-width="12" stroke-linecap="round"') + C(170, 105, 30, U("met"), sk("#6f767d", 2)) + C(170, 105, 9, "#5d646c");
    s += C(296, -40, 44, "#26292e") + C(296, -40, 44, U("ball"), 'opacity=".3"') + C(296, -40, 16, U("met"));
    c.grow(0, -90, W, H);
    s += R(bx + 30, H - 150, bw - 60, 130, "#25282d", rr(6));
    const t = terms(c, { span: bw - 140, d: 62, block: "none", r: 15, ink: "#dfe4e9" });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.doorsw = (c) => {
    const { W } = c, b = (y, h) => panel(10, y, W - 20, h, "#f3f4f2", 12) + cross(40, y + h / 2, 11) + cross(W - 40, y + h / 2, 11);
    const g = cable(c, W / 2, 230, { out: 50, col: "#e8eaec" });
    return { s: g.s + b(4, 90) + b(124, 106) + P(`M${W / 2 - 24} 110h48M${W / 2 - 14} 104l-10 6l10 6M${W / 2 + 14} 104l10 6l-10 6`, "none", sk("#8d959d", 2.5)), pins: g.pins };
  };
  DEV.footsw = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 20, { out: 60 });
    return { s: g.s + panel(10, H - 120, W - 20, 110, "#33363b", 10) + P(`M30 ${H - 110}L70 20H${W - 70}L${W - 30} ${H - 110}z`, "#c3c8cd", sk("#8a9198", 2)) + P(`M30 ${H - 110}L70 20H${W - 70}L${W - 30} ${H - 110}z`, U("sheen"))
      + R(110, 60, W - 220, H - 200, "#2c2f34", rr(8)) + Array.from({ length: 6 }, (_, i) => R(124, 74 + i * ((H - 228) / 6), W - 248, 8, "#45494f", rr(3))).join(""), pins: g.pins };
  };
  DEV.floatsw = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 40, { out: 60, col: "#2b2f35" });
    return { s: g.s + E(W / 2 + 5, H * .46 + 6, W * .44, H * .42, "#000", 'opacity=".2"') + P(`M${W / 2} 20C${W * .1} 20 ${W * .02} ${H * .55} ${W * .14} ${H * .74}C${W * .24} ${H * .88} ${W * .4} ${H - 50} ${W / 2} ${H - 40}C${W * .6} ${H - 50} ${W * .76} ${H * .88} ${W * .86} ${H * .74}C${W * .98} ${H * .55} ${W * .9} 20 ${W / 2} 20z`, "#e9ebe6", sk("#a7aca6", 2)) + E(W / 2, H * .45, W * .4, H * .38, U("dome"), 'opacity=".5"') + E(W * .36, H * .3, 30, 60, "#fff", 'opacity=".5"'), pins: g.pins };
  };
  DEV.pressuresw = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 40, { out: 50, gland: true });
    c.grow(0, -60, W, H);
    return { s: g.s + R(W / 2 - 30, -60, 60, 70, U("tin")) + Array.from({ length: 5 }, (_, i) => L(W / 2 - 30, -54 + i * 13, W / 2 + 30, -50 + i * 13, "#7d848b", 2)).join("") + P(`M${W / 2 - 70} 0h140l14 30l-14 30h-140l-14 -30z`, U("met"), sk("#868e96", 1.5))
      + R(40, 62, W - 80, 300, "#c9ced3", rr(14) + sk("#868e96", 1.5)) + R(40, 62, W - 80, 300, U("cylh"), 'rx="14" opacity=".6"') + R(84, 110, W - 168, 130, "#f4f6f7", rr(5) + sk("#b4bbc2", 1.2)) + Array.from({ length: 9 }, (_, i) => L(98 + i * ((W - 196) / 8), 124, 98 + i * ((W - 196) / 8), i % 2 ? 140 : 150, "#59616b", 2)).join("") + P(`M${W / 2 - 30} 190l30 -40l6 4z`, "#d62d2d")
      + C(W / 2, 300, 20, U("met"), sk("#7d858d", 1.5)) + R(W / 2 - 3, 286, 6, 28, "#5d646c") + panel(80, 362, W - 160, H - 410, "#565d65", 6) + cross(W / 2, 400, 10), pins: g.pins };
  };
  DEV.flowsw = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 40, { out: 50, gland: true });
    return { s: g.s + R(0, 24, W, 112, U("met"), rr(4) + sk("#868e96", 1.5)) + R(0, 24, W, 112, U("cylv"), 'rx="4" opacity=".5"') + [0, W - 40].map((x) => R(x, 10, 40, 140, "#9aa1a8", rr(4) + sk("#6f767d", 1.2))).join("") + R(W / 2 - 40, 130, 80, 30, U("met"))
      + panel(50, 156, W - 100, H - 210, "#b4bac0", 10) + [[74, 180], [W - 74, 180], [74, H - 78], [W - 74, H - 78]].map(([x, y]) => cross(x, y, 10)).join("") + R(110, 220, W - 220, 70, "#eef0f2", rr(4)) + P(`M130 255h${W - 290}M${W - 180} 243l20 12l-20 12`, "none", sk("#59616b", 4)), pins: g.pins };
  };
  DEV.overload = (c) => {
    const { W, H } = c;
    let s = panel(10, 0, W - 20, H, "#e1e1dc", 8) + R(30, 20, W - 60, 60, "#2b2e33", rr(4)) + [0, 1, 2].map((i) => R(56 + i * ((W - 112) / 2) - 18, 32, 36, 36, "#15171a", rr(3)) + C(56 + i * ((W - 112) / 2), 50, 9, "#060708")).join("");
    s += C(140, 200, 56, "#d9dcdf", sk("#9aa1a8", 2)) + C(140, 200, 40, "#2f6fd8") + C(140, 200, 40, U("ball"), 'opacity=".4"') + R(136, 164, 8, 36, "#eef2f6", rr(2)) + Array.from({ length: 7 }, (_, i) => rot(-120 + i * 40, 140, 200, L(140, 138, 140, 148, "#4a525c", 2))).join("");
    s += R(W - 150, 150, 90, 46, "#d62d2d", rr(6)) + R(W - 150, 216, 90, 46, "#2f6fd8", rr(6)) + R(W - 150, 150, 90, 112, U("sheen"), rr(6)) + R(60, 290, W - 120, 26, "#f0f0ec", rr(3) + sk("#b4bbc2", 1));
    const t = terms(c, { span: W - 200, d: 70, block: "#2b2e33" });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.auxcontact = (c) => {
    const { W, H } = c;
    const t = terms(c, { span: W - 110, d: 64, block: "#2b2e33", r: 14 });
    return { s: panel(10, 0, W - 20, H, "#e4e4e0", 6) + R(36, 40, W - 72, 26, "#1fa34a", rr(3)) + R(W / 2 - 18, 110, 36, 110, "#2a2d32", rr(4)) + R(W / 2 - 10, 120, 20, 40, "#9aa2aa", rr(3)) + t.s, pins: t.pins };
  };
  DEV.safetyrelay = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#d7d9d6", 6) + R(14, 150, W - 28, 440, "#f2c21a", rr(4)) + R(14, 150, W - 28, 440, U("sheen"), rr(4));
    s += [["PWR", ON], ["K1", OFF], ["K2", OFF]].map(([t, col], i) => led(40, 200 + i * 54, 22, 12, col) + T(72, 212 + i * 54, t, 15, "#2a2d31", "start")).join("") + C(W / 2, 470, 26, "#2b2e33") + R(W / 2 - 3, 446, 6, 26, "#e9ecef", rr(2));
    s += R(10, 10, W - 20, 110, "#2b2e33", rr(5)) + [0, 1].map((i) => R(W / 2 - 70 + i * 92, 32, 48, 48, "#15171a", rr(3)) + C(W / 2 - 46 + i * 92, 56, 9, "#060708")).join("");
    const t = terms(c, { span: W - 110, d: 70, block: "#2b2e33", r: 16 });
    return { s: s + t.s, pins: t.pins };
  };
  /** threaded barrel sensor (M18 / M30) seen from the side, sensing face up, cable down */
  const barrel = (c, o) => {
    const { W, H } = c, bw = o.bw, x = (W - bw) / 2, g = cable(c, W / 2, H - 60, { out: 60 });
    let s = g.s + R(x + 6, 8, bw - 12, 60, o.face, rr(8)) + cyl(x, 54, bw, H - 230, o.body, 6);
    for (let y = 70; y < H - 180; y += 16) s += L(x + 2, y, x + bw - 2, y + 6, "#000", 1.6, 'opacity=".15"');
    s += [180, H - 300].map((y) => P(`M${x - 24} ${y}h${bw + 48}v40h${-bw - 48}z`, U("met"), sk("#7d848b", 1.5)) + R(x - 24, y, bw + 48, 40, U("cylh"), 'opacity=".5"')).join("");
    s += cyl(x + 10, H - 176, bw - 20, 120, "#2b2e33", 8) + R(x + 18, H - 166, 26, 12, AMB, rr(3)) + (o.pot ? C(W / 2 + 18, H - 130, 12, U("met"), sk("#767e87", 1.2)) + R(W / 2 + 10, H - 132, 16, 4, "#5d646c") : "") + T(W / 2, H - 100, o.t, fitz(o.t, bw - 24, 15), "#dfe4e9");
    return { s, pins: g.pins };
  };
  const cyl = (x, y, w, h, col, r = 0) => R(x, y, w, h, col, rr(r)) + R(x, y, w, h, U("cylh"), rr(r) + ' opacity=".7"');
  DEV.prox = (c) => barrel(c, { bw: 180, body: "#b9bfc5", face: "#e07b2a", t: c.k.toUpperCase() });
  DEV.proxcap = (c) => barrel(c, { bw: 280, body: "#dcd6c4", face: "#3d7fd0", t: c.k.toUpperCase(), pot: 1 });
  DEV.photo = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 50, { out: 50 });
    return { s: g.s + panel(14, 0, W - 28, H - 50, "#2d3035", 10) + R(34, 30, W - 68, 150, "#111317", rr(8)) + C(W / 2 - 3, 76, 34, U("lens")) + C(W / 2 - 3, 140, 22, "#2a1416", sk("#5a2a2c", 2)) + R(40, 210, 30, 14, AMB, rr(3)) + R(84, 210, 30, 14, ON, rr(3))
      + C(W / 2, 290, 22, U("met"), sk("#767e87", 1.2)) + R(W / 2 - 12, 288, 24, 4, "#5d646c") + T(W / 2, 360, c.k.toUpperCase(), 15, "#dfe4e9") + cross(40, H - 90, 9) + cross(W - 40, H - 90, 9), pins: g.pins };
  };
  DEV.photoretro = (c) => {
    const { W, H } = c, sw = 250, g = cable(c, sw / 2, H - 50, { out: 50 });
    let s = g.s + panel(10, 0, sw - 20, H - 50, "#2d3035", 10) + R(28, 30, sw - 56, 150, "#111317", rr(8)) + C(sw / 2 - 30, 100, 30, U("lens")) + C(sw / 2 + 30, 100, 30, U("lens")) + R(36, 210, 30, 14, AMB, rr(3)) + R(80, 210, 30, 14, ON, rr(3)) + T(sw / 2, 340, c.k.toUpperCase(), 15, "#dfe4e9");
    const rx = sw + 40, rw = W - rx - 10;
    s += panel(rx, 80, rw, rw, "#b3262c", 10);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) s += P(`M${n(rx + 22 + i * (rw - 44) / 4)} ${n(102 + j * (rw - 44) / 4 - 12)}l12 7v14l-12 7l-12 -7v-14z`, "#d6464b", sk("#8e1c21", 1));
    return { s: s + L(sw - 10, 160, rx, 160, "#d62d2d", 3, 'stroke-dasharray="10 10" opacity=".5"'), pins: g.pins };
  };
  DEV.fiber = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 30, { out: 60 });
    c.grow(0, -120, W, H);
    return { s: [W * .38, W * .5].map((x, i) => P(`M${n(x)} 30C${n(x)} -60 ${n(x + 80 + i * 40)} -40 ${n(x + 100 + i * 40)} -110`, "none", 'stroke="#1b1d21" stroke-width="10" stroke-linecap="round"')).join("") + g.s + panel(20, 20, W - 40, H - 50, "#2f3237", 8)
      + R(50, 60, W - 100, 90, "#101215", rr(4)) + digits(70, 74, 60, 4, "#3a1d1f") + R(50, 180, 60, 34, "#4a4f56", rr(4)) + R(126, 180, 60, 34, "#4a4f56", rr(4)) + R(W - 110, 180, 60, 34, "#4a4f56", rr(4)) + R(60, 250, 26, 14, AMB, rr(3)) + T(W / 2, 330, c.k.toUpperCase(), 16, "#dfe4e9"), pins: g.pins };
  };
  DEV.cylinder = (c) => {
    const { W, H } = c, x0 = 40, x1 = W - 160, sx = (x0 + x1) / 2;
    const g = cable(c, sx, 266, { out: 70, near: 9 });
    return { s: R(x1 + 40, 138, W - x1 - 40, 44, U("met"), rr(4) + sk("#868e96", 1.2)) + R(x1 + 40, 138, W - x1 - 40, 44, U("cylv"), 'rx="4" opacity=".5"') + R(W - 40, 126, 40, 68, U("met"), rr(4) + sk("#868e96", 1.2))
      + cyl(x0, 70, x1 - x0, 180, "#cfd4d8", 0) + R(x0, 70, x1 - x0, 180, U("cylv"), 'opacity=".5"') + [x0 - 30, x1 - 10].map((x) => panel(x, 50, 70, 220, "#8f969d", 6) + cross(x + 35, 80, 9) + cross(x + 35, 240, 9)).join("")
      + [x0 + 10, x1 - 20].map((x) => R(x, 30, 30, 22, U("met"), rr(3) + sk("#868e96", 1))).join("") + L(x0 + 40, 238, x1 - 40, 238, "#9aa1a8", 4) + R(sx - 50, 226, 100, 30, "#2b2e33", rr(5)) + R(sx + 30, 232, 12, 10, AMB, rr(2)) + g.s, pins: g.pins };
  };
  DEV.curtain = (c) => {
    const { W, H } = c, bar = (x) => panel(x, 0, 140, H - 70, "#f2c21a", 10) + R(x + 24, 40, 92, H - 170, "#15171a", rr(6)) + Array.from({ length: 9 }, (_, i) => C(x + 70, 70 + i * ((H - 230) / 8), 9, "#3a3f46")).join("");
    const g = cable(c, W - 110, H - 70, { out: 60 });
    return { s: g.s + bar(20) + bar(W - 180) + Array.from({ length: 9 }, (_, i) => L(180, 70 + i * ((H - 230) / 8), W - 180, 70 + i * ((H - 230) / 8), "#d62d2d", 2, 'stroke-dasharray="8 12" opacity=".35"')).join("") + R(W - 150, H - 110, 26, 14, ON, rr(3)), pins: g.pins };
  };
  DEV.encoder = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 40, { out: 60, p: 46 });
    c.grow(0, -40, W, H);
    return { s: g.s + R(W / 2 - 18, -40, 36, 90, U("met"), rr(3) + sk("#868e96", 1.2)) + R(W / 2 - 18, -40, 36, 90, U("cylh"), 'opacity=".5"') + panel(20, 50, W - 40, 60, "#a9b0b6", 6) + cyl(50, 100, W - 100, H - 200, "#c3c8cd", 10) + R(50, 100, W - 100, H - 200, "none", rr(10) + sk("#868e96", 1.5))
      + R(80, 170, W - 160, 120, "#eef0f2", rr(4)) + T(W / 2, 220, "A B Z", 18, "#3a3f46", "middle", 'font-weight="600"') + T(W / 2, 260, "24 V", 15, "#59616b") + cyl(90, H - 100, W - 180, 60, "#2b2e33", 6), pins: g.pins };
  };
  DEV.pulsemeter = (c) => {
    const { W, H } = c;
    let s = panel(10, 0, W - 20, H, "#e5e6e3", 8) + R(30, 20, W - 60, 120, "#2b2e33", rr(5)) + R(50, 180, W - 100, 110, "#1a1d20", rr(5)) + R(60, 190, W - 120, 90, "#9aa48d", rr(3)) + digits(74, 204, 62, 5, "#7f8975") + T(W - 74, 270, "kWh", 14, "#3a4033", "end");
    s += C(70, 330, 9, "#d62d2d") + T(90, 335, "imp", 12, INK, "start") + R(W / 2 - 60, 360, 120, 40, "#c9cdd1", rr(5));
    const t = terms(c, { span: W - 200, d: 70, block: "#2b2e33" });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.flowmeter = (c) => {
    const { W, H } = c, g = cable(c, W / 2, H - 40, { out: 60 });
    return { s: g.s + R(0, 40, W, 130, "#2b2e33", rr(8)) + R(0, 40, W, 130, U("cylv"), 'rx="8" opacity=".5"') + [0, W - 70].map((x) => R(x, 52, 70, 106, "#3c4047", rr(4))).join("") + [0, 1, 2, 3, 4].map((i) => L(12 + i * 12, 54, 12 + i * 12, 156, "#55595f", 3) + L(W - 12 - i * 12, 54, W - 12 - i * 12, 156, "#55595f", 3)).join("")
      + C(W / 2, 260, 120, "#24272c", sk("#3a3f46", 3)) + C(W / 2, 260, 120, U("ball"), 'opacity=".25"') + C(W / 2, 260, 80, "#2e3238") + P(`M${W / 2 - 50} 272h80M${W / 2 + 14} 258l16 14l-16 14`, "none", sk("#dfe4e9", 6) + ' stroke-linecap="round"') + R(W / 2 - 30, 140, 60, 30, "#2e3238"), pins: g.pins };
  };
  /** process transmitter: head with the cable gland on the right, process fitting at the bottom */
  const signal = (c) => (c.list.some((p) => /mA/.test(p.sig || "")) ? "4–20 mA" : "0–10 V");        // what is printed on an analog device
  DEV.transmitter = (c) => {
    const { W, H } = c, g = cable(c, W - 70, 130, { out: 70, gland: true, p: 44 });
    return { s: g.s + cyl(70, 20, W - 140, 220, "#c4cace", 30) + R(70, 20, W - 140, 220, "none", rr(30) + sk("#868e96", 1.5)) + R(110, 70, W - 220, 110, "#f4f6f7", rr(5) + sk("#b4bbc2", 1.2)) + T(W / 2, 118, signal(c), 18, "#2a2f36", "middle", 'font-weight="600"') + T(W / 2, 154, "24 V DC", 14, "#59616b")
      + cyl(W / 2 - 50, 240, 100, H - 380, "#d3d8dc", 6) + P(`M${W / 2 - 80} ${H - 140}h160l14 30l-14 30h-160l-14 -30z`, U("met"), sk("#868e96", 1.5)) + R(W / 2 - 36, H - 80, 72, 80, U("tin")) + Array.from({ length: 6 }, (_, i) => L(W / 2 - 36, H - 74 + i * 13, W / 2 + 36, H - 70 + i * 13, "#7d848b", 2)).join(""), pins: g.pins };
  };
  const probe = (c, head, tip) => {
    const { W, H } = c, g = cable(c, W - 60, 110, { out: 70, gland: true, p: 44 });
    return { s: g.s + cyl(W / 2 - 20, 210, 40, H - 260, "#c9ced3", 4) + R(W / 2 - 20, 210, 40, H - 260, "none", sk("#868e96", 1.2)) + R(W / 2 - 14, H - 50, 28, 50, tip, rr(12)) + P(`M${W / 2 - 50} 200h100l10 20l-10 20h-100l-10 -20z`, U("met"), sk("#868e96", 1.5))
      + panel(60, 20, W - 120, 180, head, 40) + C(W / 2, 110, 54, "none", sk("#fff", 2) + ' stroke-opacity=".3"') + cross(W / 2, 110, 14), pins: g.pins };
  };
  DEV.rtd = (c) => probe(c, "#c2c8cd", "#b9bfc5");
  DEV.thermocouple = (c) => probe(c, "#9aa3ab", "#6e757c");

  DEV.tower = (c) => {
    const { W, H } = c, cx = W / 2 - 30, r = 140;
    const tiers = [["#1b1d21", 120], ["#d62d2d", 190], ["#f2b70a", 190], ["#1fa34a", 190]];
    let s = "", y = 0;
    for (const [col, h] of tiers) { s += R(cx - r, y, 2 * r, h, col, rr(10)) + R(cx - r, y, 2 * r, h, U("cylh"), 'rx="10" opacity=".55"') + R(cx - r, y + h - 8, 2 * r, 8, "#000", 'opacity=".2"'); if (col === "#1b1d21") s += Array.from({ length: 5 }, (_, i) => R(cx - r + 40 + i * 44, 40, 20, 40, "#05060a", rr(6))).join(""); y += h; }
    s = R(cx - r + 6, 6, 2 * r, y, "#000", 'rx="10" opacity=".2"') + s + cyl(cx - 60, y, 120, H - y - 60, "#8f969d", 6) + panel(cx - 150, H - 60, 300, 60, "#3a3e44", 8);
    const route = `M${cx + 60} ${H - 90}C${W - 20} ${H - 90} ${W - 20} ${H - 200} ${W - 20} ${H - 260}V60C${W - 20} 20 ${W - 40} 0 ${W - 40} -20`;
    s += P(route, "none", 'stroke="#000" stroke-opacity=".3" stroke-width="29"') + P(route, "none", 'stroke="#2b2f35" stroke-width="26"');
    c.grow(0, -40, W + 6, H);
    const g = leads(c, W - 40, -20, { len: 150 });
    return { s: s + g.s, pins: g.pins };
  };
  DEV.lampac = (c) => {
    const { W, H } = c, g = cable(c, W / 2, 30, { out: 60, p: 50 });
    return { s: g.s + panel(W / 2 - 80, 20, 160, 140, "#24272c", 14) + R(W / 2 - 64, 150, 128, 40, U("met"), sk("#868e96", 1.2)) + P(`M${W / 2 - 60} 190C${W / 2 - 60} 250 ${W / 2 - 160} 300 ${W / 2 - 160} 380a160 140 0 0 0 320 0C${W / 2 + 160} 300 ${W / 2 + 60} 250 ${W / 2 + 60} 190z`, "#fbf4dc", 'stroke="#c9bf9b" stroke-width="2" opacity=".92"')
      + P(`M${W / 2 - 30} 330l15 -40l15 40l15 -40l15 40`, "none", sk("#c98a2b", 3)) + L(W / 2 - 30, 330, W / 2 - 30, 200, "#8d959d", 2) + L(W / 2 + 30, 330, W / 2 + 30, 200, "#8d959d", 2) + E(W / 2 - 70, 360, 30, 70, "#fff", 'opacity=".55"'), pins: g.pins };
  };
  DEV.my2n = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#3a3d42", 8) + R(10, H - 130, W - 20, 116, "#2b2e33", rr(5)) + [0, 1, 2, 3].map((i) => R(36 + i * ((W - 72) / 3) - 16, H - 104, 32, 32, "#15171a", rr(3)) + C(36 + i * ((W - 72) / 3), H - 88, 7, "#060708")).join("");
    s += R(24, 150, W - 48, H - 310, "#cfd8e2", 'rx="6" opacity=".9" stroke="#8d9aa8" stroke-width="2"') + R(24, 150, W - 48, H - 310, U("glass"), rr(6)) + R(60, 250, W - 120, 160, "#c27a3a", rr(8)) + R(56, 440, W - 112, 40, "#8d959d", rr(4)) + L(70, 500, W - 70, 500, "#d9b65a", 4) + L(70, 530, W - 70, 530, "#d9b65a", 4) + R(W / 2 - 40, 186, 80, 34, "#f4f6f7", rr(3)) + T(W / 2, 208, "24 VDC", 13, "#2a2f36") + led(W - 64, 200, 18, 12, OFF);
    const t = terms(c, { span: W - 140, d: 70, block: "#2b2e33", r: 15 });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.contactor = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#d6d8d6", 10) + R(16, H - 130, W - 32, 110, "#2b2e33", rr(5)) + [0, 1, 2].map((i) => R(70 + i * ((W - 140) / 2) - 22, H - 104, 44, 50, "#15171a", rr(3))).join("");
    s += R(40, 230, W - 80, 260, "#c6c9c7", rr(8) + sk("#9aa1a8", 1.4)) + R(W / 2 - 40, 300, 80, 110, "#2a2d32", rr(5)) + R(W / 2 - 30, 330, 60, 50, "#9aa2aa", rr(4)) + Array.from({ length: 4 }, (_, i) => L(60, 520 + i * 26, W - 60, 520 + i * 26, "#000", 2, 'opacity=".12"')).join("") + R(60, 175, W - 120, 30, "#f2f3f0", rr(3)) + T(W / 2, 197, c.k === "dc" ? "24 V DC" : "220 V AC", 15, INK);
    const t = terms(c, { span: W - 160, d: 66, block: "#2b2e33", r: 16 });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.ssr = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#efebe1", 12) + R(24, 140, W - 48, 280, "#fbfaf6", rr(6) + sk("#d5d0c2", 1.5)) + T(W / 2, 200, "SSR", 34, "#2a2f36", "middle", 'font-weight="700"') + T(W / 2, 246, "IN 3–32 V DC", 16, "#4a525c") + T(W / 2, 274, "OUT AC", 16, "#4a525c") + led(W / 2 - 12, 320, 24, 14, OFF);
    s += R(30, H - 120, W - 60, 100, "#c9c5b8", rr(5)) + [W * .3, W * .7].map((x) => C(x, H - 70, 26, "#15171a")).join("") + R(10, H - 16, W - 20, 16, "#9aa1a8", rr(2));
    const t = terms(c, { span: W - 200, d: 66, block: "#2b2e33", r: 16 });
    return { s: s + t.s, pins: t.pins };
  };
  /** coil with a DIN plug and cable on top */
  const coil = (x, y, w, h) => panel(x, y, w, h, "#24272c", 8) + R(x + 10, y + 16, w - 20, 10, "#3a3e44", rr(3)) + R(x + 10, y + h - 26, w - 20, 10, "#3a3e44", rr(3)) + panel(x - 6, y - 70, w + 12, 70, "#5a6168", 6) + cross(x + w / 2, y - 36, 10);
  DEV.solenoid = (c) => {
    const { W, H } = c, dual = c.list.length > 2, cw = 150;
    let s = panel(dual ? cw : 20, 180, W - (dual ? 2 * cw : cw + 30), 200, "#c9ced3", 6) + [0, 1, 2, 3, 4].map((i) => C((dual ? cw : 20) + 50 + i * ((W - (dual ? 2 * cw : cw + 30) - 100) / 4), 380, 16, "#2a2d32")).join("");
    s += coil(W - cw, 150, cw - 10, 230) + (dual ? coil(10, 150, cw - 10, 230) : "");
    const top = 80;
    if (dual) { const p = `M${85} ${top}C85 20 ${W / 2} 40 ${W / 2} 0M${W - cw + 70} ${top}C${W - cw + 70} 20 ${W / 2} 40 ${W / 2} 0`; s += P(p, "none", 'stroke="#2b2f35" stroke-width="22" stroke-linecap="round"'); c.grow(0, -10, W, H); const g = leads(c, W / 2, 0, { len: 150 }); return { s: s + g.s, pins: g.pins }; }
    const g = cable(c, W - cw + 70, top, { out: 70 });
    return { s: s + g.s, pins: g.pins };
  };
  DEV.watervalve = (c) => {
    const { W, H } = c;
    let s = R(0, H - 170, W, 120, "#c9a24a", rr(6)) + R(0, H - 170, W, 120, U("cylv"), 'rx="6" opacity=".5"') + [0, W - 60].map((x) => R(x, H - 180, 60, 140, "#b48c38", rr(4))).join("") + panel(W / 2 - 110, H - 230, 220, 200, "#c9a24a", 10);
    s += coil(W / 2 - 100, 140, 200, 140);
    const g = cable(c, W / 2, 70, { out: 70 });
    return { s: s + g.s, pins: g.pins };
  };
  /** control valve: brass body, yoke, actuator with its position scale */
  DEV.propvalve = (c) => {
    const { W, H } = c, b = H - 180, g = cable(c, W - 40, 190, { out: 70, gland: true, p: 44 });
    let s = R(0, b, W, 120, "#c9a24a", rr(6)) + R(0, b, W, 120, U("cylv"), 'rx="6" opacity=".5"') + [0, W - 60].map((x) => R(x, b - 10, 60, 140, "#b48c38", rr(4))).join("") + panel(W / 2 - 100, b - 40, 200, 180, "#c9a24a", 10);
    s += R(W / 2 - 70, b - 96, 20, 60, U("met")) + R(W / 2 + 50, b - 96, 20, 60, U("met")) + R(W / 2 - 9, b - 96, 18, 60, "#8d959d");
    s += panel(40, 110, W - 80, b - 206, "#dfe2e0", 16) + R(64, 136, W - 128, 84, "#f7f8f6", rr(5) + sk("#b9bfbc", 1.2)) + T(W / 2, 172, signal(c), 24, INK, "middle", 'font-weight="600"') + T(W / 2, 204, "24 V DC", 16, "#59616b");
    s += R(64, 238, W - 128, 34, "#2b2f35", rr(5)) + Array.from({ length: 11 }, (_, i) => L(84 + i * ((W - 168) / 10), 244, 84 + i * ((W - 168) / 10), i % 5 ? 254 : 260, "#e8ebee", 2)).join("") + P(`M${n(84 + (W - 168) * .5)} 268l-8 -10h16z`, "#e8590c");
    return { s: g.s + s, pins: g.pins };
  };
  DEV.fan = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#3a3d42", 10) + R(30, 30, W - 60, H - 60, "#24272c", rr(6));
    for (let i = 0; i < 9; i++) s += R(44, 50 + i * ((H - 100) / 9), W - 88, (H - 100) / 9 - 12, "#3f444a", rr(4));
    s += [[16, 16], [W - 16, 16], [16, H - 16], [W - 16, H - 16]].map(([x, y]) => C(x, y, 7, "#15171a")).join("");
    const g = cable(c, 70, 20, { out: 60, mid: 100, col: "#24282e", w: 16 });
    return { s: s + g.s, pins: g.pins };
  };
  DEV.vfd = (c) => {
    const { W, H, dir } = c;
    let s = panel(0, 0, W, H, "#d5d7d8", 12) + Array.from({ length: 10 }, (_, i) => R(80 + i * ((W - 160) / 10), dir === "R" ? 30 : 140, (W - 160) / 10 - 14, 70, "#000", 'rx="4" opacity=".14"')).join("");
    s += R(80, 260, W - 160, 380, "#2b2e33", rr(10)) + R(110, 290, W - 220, 110, "#101215", rr(4)) + digits(130, 308, 74, 5, "#3a1d1f") + C(W / 2, 520, 64, "#1a1c20", sk("#4a4f56", 3)) + C(W / 2, 520, 64, U("ball"), 'opacity=".3"') + R(W / 2 - 4, 462, 8, 30, "#dfe4e9", rr(2))
      + [[130, 430], [W - 190, 430], [130, 580], [W - 190, 580]].map(([x, y]) => R(x, y, 60, 34, "#4a4f56", rr(5))).join("") + led(130, 410, 16, 8, ON) + led(W - 146, 410, 16, 8, OFF);
    s += Array.from({ length: 10 }, (_, i) => R(80 + i * ((W - 160) / 10), H - 120, (W - 160) / 10 - 14, 70, "#000", 'rx="4" opacity=".14"')).join("") + R(W / 2 - 160, 700, 320, 60, "#eef0f2", rr(4)) + T(W / 2, 740, c.list.some((p) => p.k === "rs+") ? "RS-485" : c.list.some((p) => p.k === "ao") ? signal(c) : c.list.map((p) => p.n).join("  "), 22, INK);
    const t = dir === "R" ? terms(c, { span: 220, d: 50, block: "#2b2e33", mid: 880 }) : terms(c, { span: W - 260, d: 56, block: "#2b2e33" });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.stepdrv = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#26292d", 8);
    for (let i = 0; i < 9; i++) s += R(W - 70 + (i % 2) * 0, 140 + i * ((H - 200) / 9), 56, (H - 200) / 9 - 14, "#3a3e44", rr(3));
    s += R(40, 170, W - 140, 260, "#f2f3f0", rr(4)) + Array.from({ length: 8 }, (_, i) => R(60 + i * ((W - 180) / 8), 200, (W - 180) / 8 - 10, 60, "#2f6fd8", rr(3)) + R(64 + i * ((W - 180) / 8), i % 3 ? 206 : 232, (W - 180) / 8 - 18, 22, "#f2f4f6", rr(2))).join("") + T(W / 2 - 50, 300, "SW1–SW8", 16, INK) + T(W / 2 - 50, 340, "PUL / DIR / ENA", 15, INK) + T(W / 2 - 50, 380, "24–48 V DC", 15, INK);
    s += led(60, 470, 20, 12, ON) + led(100, 470, 20, 12, RED_OFF) + R(30, H - 150, W - 100, 120, "#1f8f4e", rr(5));
    const t = terms(c, { span: W - 230, d: 70, block: "#1f8f4e", mid: (W - 40) / 2 + 10, max: 120 });
    return { s: s + t.s, pins: t.pins };
  };
  DEV.servodrv = (c) => {
    const { W, H } = c;
    let s = panel(0, 0, W, H, "#33373c", 8) + Array.from({ length: 6 }, (_, i) => R(40 + i * ((W - 80) / 6), H - 80, (W - 80) / 6 - 12, 50, "#000", 'rx="4" opacity=".2"')).join("");
    s += R(40, 200, W - 80, 120, "#101215", rr(4)) + digits(60, 220, 80, 5, "#3a1d1f") + [0, 1, 2, 3].map((i) => R(50 + i * ((W - 100) / 4), 340, (W - 100) / 4 - 14, 34, "#4f545b", rr(5))).join("") + R(60, 420, W - 120, 160, "#1f2226", rr(5)) + T(W / 2, 450, "CN1", 14, "#9aa2aa") + Array.from({ length: 26 }, (_, i) => R(80 + (i % 13) * ((W - 160) / 13), 480 + ((i / 13) | 0) * 40, 12, 14, "#7d848b", rr(1))).join("")
      + R(60, 630, W - 120, 120, "#1f2226", rr(5)) + T(W / 2, 660, "CN2", 14, "#9aa2aa") + R(60, 800, W - 120, 260, "#2a2d32", rr(5)) + [0, 1, 2].map((i) => C(W / 2 - 100 + i * 100, 900, 26, U("met"))).join("") + T(W / 2, 1010, "U  V  W", 18, "#c9ced3");
    const t = terms(c, { span: W - 200, d: 64, block: "#1f8f4e" });
    return { s: s + t.s, pins: t.pins };
  };
  /** box with an RJ45 on its right edge (the LAN pin is the jack) */
  const lanRight = (c, y) => { const { W } = c; c.grow(0, 0, W + 34, c.H); return { s: shade(W - 92, y - 42, 84, 84, 3) + R(W - 92, y - 42, 84, 84, U("met"), rr(3) + sk("#79818a", 1.4)) + R(W - 42, y - 28, 34, 56, "#16181b", rr(2)) + R(W - 74, y - 34, 14, 9, AMB, rr(1)) + R(W - 74, y + 25, 14, 9, ON, rr(1))
    + R(W - 14, y - 20, 26, 40, "#d9dde1", rr(3) + sk("#9aa1a8", 1)) + R(W + 10, y - 12, 22, 24, "#2f6fd8", rr(3)), pins: [{ name: c.list[0]?.n ?? "LAN", x: n(W + 30), y: n(y), dir: "R" }] }; };
  DEV.gateway = (c) => {
    const { W, H } = c, j = lanRight(c, H / 2);
    c.grow(-40, 0, W, H);
    return { s: R(-40, H * .44, W + 40, 90, U("tinv"), rr(3) + sk("#868e96", 1.2)) + panel(0, 0, W - 40, H, "#2b2f35", 10) + R(20, 90, W - 80, H - 180, "#1b1e23", rr(6)) + T((W - 40) / 2, 150, "WT32-ETH01", 22, "#eef2f6", "middle", 'font-weight="600"') + T((W - 40) / 2, 186, "SLMP · Cloud", 16, "#aeb5be")
      + [["PWR", ON], ["LAN", AMB], ["NET", OFF]].map(([t, col], i) => led(50 + i * 140, 240, 22, 12, col) + T(80 + i * 140, 251, t, 14, "#c4cbd3", "start")).join("") + j.s, pins: j.pins };
  };
  /** 5-port switch for a DIN rail: P1 is the device's own pin, the other sockets are terminals other devices plug into */
  DEV.ethswitch = (c) => {
    const { W, H } = c, names = [c.list[0]?.n ?? "P1", ...(c.d.ports || [])], x = W - 112, y = (i) => 214 + i * ((H - 300) / Math.max(1, names.length - 1));
    c.grow(-30, 0, W, H);
    let s = R(-30, H * .4, W + 60, 90, U("tinv"), rr(3) + sk("#868e96", 1.2)) + panel(0, 0, W, H, "#43494f", 10) + R(16, 16, W - 32, 84, "#262a2f", rr(5))
      + [0, 1, 2, 3].map((i) => R(40 + i * 62, 34, 44, 48, "#1f8f4e", rr(3)) + C(62 + i * 62, 58, 13, U("met"), sk("#5f666d", 1.2))).join("") + T(W / 2, 128, "ETHERNET SWITCH", 19, "#e8ebee", "middle", 'font-weight="600"');
    names.forEach((t, i) => { s += T(34, y(i) + 7, t, 20, "#e8ebee", "start", 'font-weight="600"') + led(84, y(i) - 22, 18, 12, i ? OFF : ON) + led(84, y(i) + 10, 18, 12, i ? OFF : AMB) + `<g transform="rotate(90 ${n(x)} ${n(y(i))})">${rjFront(x, y(i), 136, 112)}</g>`; });
    const at = (i) => ({ name: names[i], x: n(W - 34), y: n(y(i)), dir: "R" });
    return { s, pins: [at(0)], ports: names.slice(1).map((_, i) => at(i + 1)) };
  };
  DEV.hmi = (c) => {
    const { W, H } = c, j = lanRight(c, H - 140);
    let s = panel(0, 0, W - 40, H, "#2b2e33", 18) + R(40, 40, W - 120, H - 140, "#0f1a2a", rr(4)) + R(40, 40, W - 120, 60, "#1d3a5f") + [0, 1, 2].map((i) => R(70 + i * ((W - 180) / 3), 140, (W - 180) / 3 - 20, 120, "#1b2a40", rr(6))).join("")
      + R(70, 300, W - 180, 160, "#152234", rr(4)) + P(`M80 430l80 -40l70 20l80 -60l70 30l80 -50l80 20`, "none", sk("#4aa3ff", 4)) + R(40, 40, W - 120, H - 140, U("glass"), rr(4)) + C((W - 40) / 2, H - 50, 12, ON);
    return { s: s + j.s, pins: j.pins };
  };
  const panelMeter = (c, rows) => {
    const { W, H } = c;
    let s = panel(0, 0, W - 70, H, "#202327", 12) + R(30, 30, W - 130, H * .52, "#0e1013", rr(5));
    rows.forEach(([k, col], i) => { s += digits(56, 52 + i * (H * .52 - 40) / rows.length, (H * .52 - 60) / rows.length, k, col); });
    s += [0, 1, 2, 3].map((i) => R(36 + i * ((W - 140) / 4), H * .66, (W - 140) / 4 - 14, 40, "#3f444a", rr(6))).join("") + R(W - 76, 20, 76, H - 40, "#2b2e33", rr(5));
    const t = terms(c, { span: Math.min(220, (c.list.length - 1) * 80), d: 36, block: "none", r: 15, ink: "#dfe4e9" });
    c.grow(0, 0, W, H);
    return { s: s + t.s, pins: t.pins };
  };
  DEV.powermeter = (c) => panelMeter(c, [[4, "#1f3a2a"], [4, "#1f3a2a"], [4, "#1f3a2a"]]);
  DEV.tempctl = (c) => panelMeter(c, [[4, "#3a1d1f"], [4, "#1f3a2a"]]);

  /** unknown art: a labelled box with the terminals on the PLC side */
  DEV.plain = (c) => {
    const { W, H } = c, t = terms(c, { block: "#2b2e33" }), z = fitz(c.d.short || c.d.name || "", W * .8, 22, 8);
    return { s: panel(0, 0, W, H, "#d9dbdc", 8) + T(W / 2, H / 2 + z * .36, c.d.short || c.d.name || c.d.id || "", z, INK, "middle", 'font-weight="600"') + t.s, pins: t.pins };
  };

  const devCache = new Map();
  H.device = (key, vk) => {
    const d = D.devices?.[key];
    if (!d) return null;
    const k = d.variants?.[vk] ? vk : d.def && d.variants?.[d.def] ? d.def : Object.keys(d.variants || {})[0], id = key + "/" + k;
    if (devCache.has(id)) return devCache.get(id);
    const c = devCtx(d, d.variants[k], k);
    let g, error;
    try { g = (DEV[d.art] || DEV.plain)(c); } catch (e) { error = String(e && e.message || e); c.box = [0, 0, c.W, c.H]; g = DEV.plain(c); }
    const b = c.box, out = { w: c.W, h: c.H, svg: g.s, pins: g.pins, top: n(Math.max(0, -b[1])), bot: n(Math.max(0, b[3] - c.H)), over: [n(Math.max(0, -b[0])), n(Math.max(0, b[2] - c.W, g.over || 0))], ...(g.ports ? { ports: g.ports } : {}) };
    if (error) out.error = error;
    devCache.set(id, out);
    return out;
  };
  H.deviceArts = () => Object.keys(DEV).filter((k) => k !== "plain");

  // HwArt.box / fit (hw_art_parts.js) know `top` and `over`; teach them `bot` (room below the body used by DIN-rail strips)
  if (H.box && !H.box.bot) {
    const box0 = H.box;
    H.box = (g) => { const b = box0(g); if (!g.bot) return b; const y2 = Math.max(b[1] + b[3], g.h + g.bot); return [b[0], b[1], b[2], y2 - b[1]]; };
    H.box.bot = true;
  }
})();
