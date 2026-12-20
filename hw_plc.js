/* PLC models and 24 V field devices for the device builder (PLC side).
 *
 * verified: true   MELSEC iQ-F (FX5UJ / FX5U / FX5UC): model list, terminal order, sizes and ratings read from the Mitsubishi
 *                  iQ-F catalogue on this PC (DATA/Datasheet-MELSEC iQ.pdf, pages in `src`)
 * verified: false  other series: number of inputs/outputs and names from general knowledge, NOT checked with a manual;
 *                  the terminal order on the picture is arranged by this page. The page says so.
 *
 * model: { id, name, brand, series, art, size_mm, supply: ac|dc, out: relay|sink|source, inFixed?, inPref, link, pins, groups, limits, ai, ao, eth, rs485 }
 *   pins[]: { key, name, kind, x, y (mm from the body's top-left), dir: T|B|L, grp?, ss? }
 *     kind: x | y | ss (input common) | com (output common / +V of a source group) | com0 (0 V of a source group) | p24s p0s (24 V service output)
 *           | L N PE dcp dcn (supply, drawn as net flags) | ai aic ao aoc | rs (RDA RDB SDA SDB SG) | eth | blank
 *   hs: built-in fast counters and pulse outputs (iQ-F only): { ab: [[channel, phase A, phase B, preset]], one: X0 to X(one - 1) count one pulse train each, out: Y0 to Y(out - 1) }
 *   link: how the platform can read it. ready = tested · slmp = same protocol as FX5U, not tested · later = needs a driver (plan phase 6)
 *
 * device pins: { n, k, c?, desc, out?, swap?, pol?, el?, ph?, fast?, tag? }
 *   k: x | xc (other end of a contact) | y | yc (other end of a load) | ycom (needs the group's COM) | p24 | p0 | ai | ao | aoc | rtd+ rtd- rtdi | tc+ tc- | rs+ rs- | eth | L | N | PE
 *   out: npn | pnp | dry · ph: phase of an encoder (0 A, 1 B, 2 Z) · fast: pulse train (needs a fast output) · tag: index in the device's tags
 *   A contact or load of two wires, either of which may go to the PLC:  swap: true  both ends are alike (a switch, an AC coil)
 *   · pol: "+" | "−"  the end at the higher / lower potential, so the way the PLC side is wired decides which one goes to the PLC · el: its number when a device has several
 * load: { v: dc | ac, ma (per output), coil?, trans? (transistor outputs only), only? (relay | sink | source: this type is for such outputs), iso? (fed by the device: needs a COM of its own) }
 */
window.HW_PLC = (() => {
  "use strict";
  const oct = (n) => n.toString(8), hex = (n) => n.toString(16).toUpperCase(), p2 = (n) => String(n).padStart(2, "0");
  const models = [];
  const CAT = "Mitsubishi MELSEC iQ-F Series Catalog (DATA/Datasheet-MELSEC iQ.pdf)";

  // ------------------------------------------------------------------ terminal rows -> pins
  // token: ⏚ PE · S/S · L N · ⊕ ⊖ DC supply · 24V 0V service supply · COMn · X0 Y0 · number = address of the row's letter · • blank · | second body block
  const KIND = { "⏚": "PE", L: "L", N: "N", "⊕": "dcp", "⊖": "dcn", "24V": "p24s", "0V": "p0s", "•": "blank" };
  const PE_NAME = { "⏚": "PE", "⊕": "+", "⊖": "−" };
  function keyed(pins) {   // unique keys: "24V", "24V#2"
    const seen = {};
    for (const p of pins) { seen[p.name] = (seen[p.name] || 0) + 1; p.key = seen[p.name] > 1 ? `${p.name}#${seen[p.name]}` : p.name; }
    return pins;
  }
  function fxPins(L, src) {
    const { w, h } = L, pins = [], gap = L.up[0].includes("|") ? 4 : 0;
    const cells = Math.max(...[...L.up, ...L.lo].map((s) => s.split(" ").filter((t) => t !== "|").length));
    const pitch = (w - 11 - gap) / (cells + 0.5);
    const put = (s, letter, y, shift, dir) => {
      let i = 0, off = 0;
      for (const t of s.split(" ")) {
        if (t === "|") { off = gap; continue; }
        const x = 5.5 + off + pitch * (i + 0.5 + shift); i++;
        const com = /^COM(\d+)$/.exec(t), num = /^[XY]?(\d+)$/.exec(t);
        const name = com ? (src ? "+V" + com[1] : t) : num ? letter + num[1] : (PE_NAME[t] || t);
        const kind = com ? "com" : num ? letter.toLowerCase() : t === "S/S" ? "ss" : KIND[t];
        pins.push({ name, kind, x: +x.toFixed(2), y, dir, ...(com ? { grp: +com[1] } : {}) });
      }
    };
    put(L.up[0], "X", 5.2, 0.5, "T"); put(L.up[1], "X", 13, 0, "T");
    put(L.lo[0], "Y", h - 13, 0.5, "B"); put(L.lo[1], "Y", h - 5.2, 0, "B");
    for (const p of pins) { if (p.kind === "y") p.grp = L.g.findIndex((ys) => ys.split(" ").includes(p.name.slice(1))); if (p.kind === "x") p.ss = "S/S"; }
    return { pins: keyed(pins), pitch };
  }
  /** Terminal strips on a DIN rail above and below the body (PLCs with connectors or racks of modules). */
  function stripPins(w, h, top, bottom, pitch = 6.2) {
    const row = (list, y, dir) => { const x0 = w / 2 - (list.length * pitch) / 2; return list.map((p, i) => ({ ...p, x: +(x0 + pitch * (i + 0.5)).toFixed(2), y, dir })); };
    return { pins: keyed([...row(top, -19, "T"), ...row(bottom, h + 19, "B")]), pitch, strip: { top: top.length, bottom: bottom.length, h: 26 } };
  }
  /** One or two staggered rows on each side of a brick PLC. */
  function brickPins(w, h, top, bottom, nrows) {
    const pins = [];
    const n = Math.max(top.length, bottom.length), cells = Math.ceil(n / nrows), pitch = (w - 8) / (cells + (nrows - 1) * 0.5);
    const put = (list, dir) => list.forEach((p, i) => {
      const r = nrows === 2 ? i % 2 : 1, c = nrows === 2 ? i >> 1 : i;   // zigzag: first the inner row, then the outer one
      const inner = nrows === 2 && r === 0, y = nrows === 2 ? (inner ? 12.6 : 5) : 6;
      pins.push({ ...p, x: +(4 + pitch * (c + 0.5 + (nrows === 2 && r ? 0.5 : 0))).toFixed(2), y: dir === "T" ? y : h - y, dir });
    });
    put(top, "T"); put(bottom, "B");
    return { pins: keyed(pins), pitch };
  }
  /** Built-in analog, RS-485 and LAN sockets: drawn as a column on the left edge of the body. */
  function sidePins(pins, h, list) {
    const col = list.filter((p) => !p.at), step = 5.6, y0 = h / 2 - ((col.length - 1) * step) / 2;
    for (const p of list) {   // at: [x, y] = a socket on the front face (the LAN jack of FX5U and FX5UJ), its cable still leaves to the left
      const { at, ...q } = p;
      pins.push({ key: p.name, ...q, x: at ? at[0] : 0, y: at ? at[1] : +(y0 + col.indexOf(p) * step).toFixed(2), dir: "L" });
    }
    return pins;
  }
  const AI = (n, names) => Array.from({ length: n }, (_, i) => ({ name: names ? names[i] : `AI${i + 1}`, kind: "ai", n: i }));
  const ETH = { name: "LAN", kind: "eth" };
  const RS = [{ name: "RDA", kind: "rs", r: "a" }, { name: "RDB", kind: "rs", r: "b" }, { name: "SDA", kind: "rs", r: "a" }, { name: "SDB", kind: "rs", r: "b" }, { name: "SG", kind: "rs", r: "g" }];

  // ------------------------------------------------------------------ MELSEC iQ-F (catalogue p.36, 189-191, 214-218, 229)
  const IN_ES = { U32: ["⏚ S/S 0V X0 2 4 6 X10 12 14 16 •", "L N • 24V 1 3 5 7 11 13 15 17"] };
  const FXU = ["0 1 2 3", "4 5 6 7", "10 11 12 13", "14 15 16 17", "20 21 22 23 24 25 26 27", "30 31 32 33 34 35 36 37", "40 41 42 43 44 45 46 47"];
  const LAY = {
    UJ24: { w: 95, h: 90, g: ["0 1 2", "3 4 5", "6 7 10 11"], up: ["⏚ S/S 1 3 5 7 11 13 15", "L N X0 2 4 6 X10 12 14"], lo: ["0V Y0 2 Y3 5 Y6 10 •", "24V COM0 1 COM1 4 COM2 7 11"] },
    UJ40: { w: 130, h: 90, g: FXU.slice(0, 4), up: ["⏚ S/S 1 3 5 7 11 13 15 17 21 23 25 27", "L N X0 2 4 6 X10 12 14 16 20 22 24 26"], lo: ["0V Y0 2 • Y4 6 • Y10 12 • Y14 16 •", "24V COM0 1 3 COM1 5 7 COM2 11 13 COM3 15 17"] },
    UJ60: { w: 175, h: 90, g: [...FXU.slice(0, 4), "20 21 22 23", "24 25 26 27"], up: ["⏚ S/S 1 3 5 7 11 13 15 17 21 23 25 27 31 33 35 37 41 43", "L N X0 2 4 6 X10 12 14 16 X20 22 24 26 X30 32 34 36 X40 42"],
      lo: ["0V Y0 2 • Y4 6 • Y10 12 • Y14 16 • Y20 22 • Y24 26 •", "24V COM0 1 3 COM1 5 7 COM2 11 13 COM3 15 17 COM4 21 23 COM5 25 27"] },
    U32: { w: 150, h: 90, g: FXU.slice(0, 4), up: IN_ES.U32, lo: ["Y0 2 • Y4 6 • Y10 12 • Y14 16 •", "COM0 1 3 COM1 5 7 COM2 11 13 COM3 15 17"] },
    U64: { w: 220, h: 90, g: FXU.slice(0, 6), up: ["⏚ S/S 0V 0V X0 2 4 6 X10 12 14 16 X20 22 24 26 X30 32 34 36 •", "L N • 24V 24V 1 3 5 7 11 13 15 17 21 23 25 27 31 33 35 37"],
      lo: ["Y0 2 • Y4 6 • Y10 12 • Y14 16 • Y20 22 24 26 Y30 32 34 36 COM5", "COM0 1 3 COM1 5 7 COM2 11 13 COM3 15 17 COM4 21 23 25 27 31 33 35 37"] },
    U80: { w: 285, h: 90, g: FXU, up: ["⏚ S/S 0V 0V X0 2 4 6 X10 12 14 16 | • X20 22 24 26 • X30 32 34 36 • X40 42 44 46 •", "L N • 24V 24V 1 3 5 7 11 13 15 | 17 • 21 23 25 27 • 31 33 35 37 • 41 43 45 47"],
      lo: ["Y0 2 • Y4 6 • Y10 12 • Y14 16 • Y20 22 24 26 | • • Y30 32 34 36 • Y40 42 44 46 •", "COM0 1 3 COM1 5 7 COM2 11 13 COM3 15 17 COM4 21 23 25 | 27 • COM5 31 33 35 37 COM6 41 43 45 47"] },
  };
  const OUT_TH = { relay: "รีเลย์", sink: "ทรานซิสเตอร์ซิงก์ (NPN)", source: "ทรานซิสเตอร์ซอร์ส (PNP)" };
  /** High-speed counter inputs of a 2-phase encoder: channel, A, B, preset (p.110 FX5UJ, p.111 FX5U / FX5UC); a single pulse train is phase A of channel n + 1 on Xn. Pulse outputs: p.119. */
  const HS = (uj) => ({ ab: (uj ? "1 0 1 2,4 3 4 5,6 5 6 7,7 6 7 10" : "1 0 1 10,2 2 3 12,3 4 5 14,4 6 7 16,5 10 11 12,6 12 13 14,7 14 15 16,8 16 17").split(",").map((r) => r.split(" ").map((x, i) => (i ? "X" + x : +x))), one: 8, out: uj ? 3 : 4 });
  const FX_TR = { point: 0.5, com: { 3: 0.6, 4: 0.8, 8: 1.6 } }, FX_R = { point: 2, com: { 4: 8, 8: 8 } };
  function fx5(series, size, code, supply, out) {
    const uj = series === "FX5UJ", L0 = LAY[(uj ? "UJ" : "U") + size];
    const L = supply === "ac" ? L0 : { ...L0, up: [L0.up[0].replace(/ 0V/g, " •"), L0.up[1].replace(/^L N/, "⊕ ⊖").replace(/24V/g, "•")] };
    const { pins, pitch } = fxPins(L, out === "source");
    const side = uj ? [{ ...ETH, at: [10.5, 45] }] : [{ ...ETH, at: [44, 56.2] }, ...RS.map((r) => ({ ...r })), ...["V1+", "V2+"].map((name, n) => ({ name, kind: "ai", n })), { name: "V−", kind: "aic" }, { name: "V+", kind: "ao", n: 0 }, { name: "V− AO", kind: "aoc" }];
    sidePins(pins, L.h, side);
    models.push({ id: `${series}-${size}${code}`.toLowerCase().replace(/\//g, "-"), name: `${series}-${size}${code}`, brand: "Mitsubishi Electric", series: `MELSEC iQ-F ${series}`, art: uj ? "fx5uj" : "fx5u", size_mm: [L.w, L.h], pitch, supply, out, inPref: "sink",
      service: supply === "ac" ? (uj || size === 32 ? 400 : 600) : 0, link: uj ? "slmp" : "ready", verified: true, src: `${CAT} หน้า ${uj ? "214, 229" : "215–217, 229"}`,
      groups: L.g.map((ys, i) => ({ com: (out === "source" ? "+V" : "COM") + i, ys: ys.split(" ").map((y) => "Y" + y) })), limits: out === "relay" ? FX_R : FX_TR, hs: HS(uj), pins, modbusRtu: !uj, addons: true,
      ai: uj ? null : { range: "0–10 V", bits: "0–4000", full: 4000, dev: ["SD6020", "SD6060"], rin: "115.7 kΩ" }, ao: uj ? null : { range: "0–10 V", full: 4000, dev: ["SD6180"] } });
  }
  for (const s of [24, 40, 60]) for (const [c, o] of [["MR/ES", "relay"], ["MT/ES", "sink"], ["MT/ESS", "source"]]) fx5("FX5UJ", s, c, "ac", o);
  for (const s of [32, 64, 80]) for (const [c, p, o] of [["MR/ES", "ac", "relay"], ["MT/ES", "ac", "sink"], ["MT/ESS", "ac", "source"], ["MR/DS", "dc", "relay"], ["MT/DS", "dc", "sink"], ["MT/DSS", "dc", "source"]]) fx5("FX5U", s, c, p, o);

  function fx5uc(n, code, w, out, o = {}) {
    const blocks = n / 16, src = out === "source", top = [{ name: "+", kind: "dcp" }, { name: "−", kind: "dcn" }, { name: "PE", kind: "PE" }], bottom = [], groups = [];
    for (let b = 0; b < blocks; b++) {   // 8 points per connector row; commons per 16 (per 8 on the relay model)
      const ssName = o.fixed ? `COM${blocks > 2 ? b >> 1 : ""}` : o.ts ? (o.relay ? `S/S${b}` : "S/S") : `COM${b >> 1}`;
      if (o.relay || b % 2 === 0) top.push({ name: ssName, kind: "ss" });
      for (let i = 0; i < 8; i++) top.push({ name: "X" + oct(b * 8 + i), kind: "x", ss: ssName });
      const gi = o.relay ? b : b >> 1, com = (src ? "+V" : "COM") + gi;
      if (o.relay || b % 2 === 0) { bottom.push({ name: com, kind: "com", grp: gi }); groups[gi] = { com, ys: [] }; }
      for (let i = 0; i < 8; i++) { const y = "Y" + oct(b * 8 + i); bottom.push({ name: y, kind: "y", grp: gi }); groups[gi].ys.push(y); }
    }
    if (!o.fixed && !o.ts) for (const p of top) if (p.kind === "ss") p.label = p.name + " (เข้า)";
    const { pins, pitch, strip } = stripPins(w, 90, top, bottom);
    sidePins(pins, 90, [{ ...ETH }, ...RS.map((r) => ({ ...r }))]);
    models.push({ id: `fx5uc-${n}${code}`.toLowerCase().replace(/\//g, "-"), name: `FX5UC-${n}${code}`, brand: "Mitsubishi Electric", series: "MELSEC iQ-F FX5UC", art: "fx5uc", size_mm: [w, 90], pitch, strip, supply: "dc", out, inPref: "sink", ...(o.fixed ? { inFixed: "sink" } : {}), service: 0,
      link: "slmp", verified: true, src: `${CAT} หน้า 218, 229`, groups, limits: o.relay ? { point: 2, com: { 8: 4 } } : { point: 0.1, first: { n: 4, a: 0.3 }, com: { 16: 1.6, 8: 0.8 } }, hs: HS(false), pins, ts: !!o.ts, modbusRtu: true, addons: true, ai: null, ao: null,
      note: "ตัวเครื่องใช้คอนเนกเตอร์ด้านหน้า ภาพแสดงผ่านเทอร์มินอลบนราง DIN" });
  }
  fx5uc(32, "MT/D", 42.1, "sink", { fixed: true }); fx5uc(32, "MT/DSS", 42.1, "source"); fx5uc(32, "MT/DS-TS", 48.1, "sink", { ts: true }); fx5uc(32, "MT/DSS-TS", 48.1, "source", { ts: true });
  fx5uc(32, "MR/DS-TS", 68.2, "relay", { ts: true, relay: true });
  fx5uc(64, "MT/D", 62.2, "sink", { fixed: true }); fx5uc(64, "MT/DSS", 62.2, "source"); fx5uc(96, "MT/D", 82.3, "sink", { fixed: true }); fx5uc(96, "MT/DSS", 82.3, "source");

  // ------------------------------------------------------------------ other series (counts from general knowledge)
  const bits = (pre, w0 = 0) => (i) => `${pre}${w0 + (i >> 3)}.${i & 7}`;
  const NAME = {
    siemens: { x: bits("I"), y: bits("Q"), ss: "1M", com: (g, out) => (out === "relay" ? `${g + 1}L` : "3L+"), com0: "3M" },
    s7300: { x: bits("I"), y: bits("Q", 4), ss: "M", com: (g, out) => (out === "relay" ? `${g + 1}L` : `${g + 1}L+`), com0: "M" },
    logo: { x: (i) => "I" + (i + 1), y: (i) => "Q" + (i + 1), ss: null, com: (g, out) => (out === "relay" ? `Q${g + 1}C` : "L+"), com0: "M" },
    octal: { x: (i) => "X" + oct(i), y: (i) => "Y" + oct(i), ss: "S/S", com: (g, out) => (out === "source" ? "+V" : "COM") + g },
    fx3: { x: (i) => "X" + oct(i), y: (i) => "Y" + oct(i), ss: "S/S", com: (g, out) => (out === "source" ? "+V" : "COM") + (g + 1) },
    fxold: { x: (i) => "X" + oct(i), y: (i) => "Y" + oct(i), ss: "COM", com: (g) => "COM" + (g + 1) },
    melhex: { x: (i) => "X" + hex(i), y: (i) => "Y" + hex(16 + i), ss: "COM", com: (g, out) => (out === "source" ? "+V" : "COM") + (g + 1) },
    omron: { x: (i) => `${(i / 12) | 0}.${p2(i % 12)}`, y: (i) => `${100 + (i >> 3)}.${p2(i & 7)}`, ss: "COM IN", com: (g, out) => (out === "source" ? "V+" : "COM") + g },
    omron16: { x: (i) => `0.${p2(i)}`, y: (i) => `1.${p2(i)}`, ss: "COM IN", com: (g, out) => (out === "source" ? "V+" : "COM") + g },
    schneider: { x: (i) => `%I0.${i}`, y: (i) => `%Q0.${i}`, ss: "COM IN", com: (g, out) => (out === "source" ? "V+" : "COM") + g, com0: "V−" },
    ab: { x: (i) => "I-" + p2(i), y: (i) => "O-" + p2(i), ss: "COM IN", com: (g, out) => (out === "source" ? "+DC" : "CM") + g, com0: "−DC" },
    mlgx: { x: (i) => "I/" + i, y: (i) => "O/" + i, ss: "DC COM", com: (g, out) => (out === "source" ? "VDC" : "VAC/VDC") + g, com0: "DC COM O" },
    keyence: { x: (i) => `R${i >> 4}${p2(i & 15)}`, y: (i) => `R${5 + (i >> 4)}${p2(i & 15)}`, ss: "COM IN", com: (g) => "COM" + g },
    hexio: { x: (i) => "X" + hex(i), y: (i) => "Y" + hex(i), ss: "COM IN", com: (g, out) => (out === "source" ? "+" : "COM") + g },
    ls: { x: (i) => "P0" + hex(i), y: (i) => "P4" + hex(i), ss: "COM IN", com: (g) => "COM" + g },
    dec: { x: (i) => "X" + i, y: (i) => "Y" + i, ss: "S/S", com: (g) => "C" + g },
    opta: { x: (i) => "I" + (i + 1), y: (i) => "O" + (i + 1), ss: null, com: (g) => `O${g + 1}C` },
    deltaAs: { x: (i) => "X0." + i, y: (i) => "Y0." + i, ss: "S/S", com: (g, out) => (out === "source" ? "UP" : "COM") + g },
    plain: { x: (i) => "DI" + i, y: (i) => "DO" + i, ss: "COM IN", com: (g, out) => (out === "source" ? "+V" : "COM") + g },
  };
  const split = (ny, per) => { if (Array.isArray(per)) return per; const out = []; for (let n = ny; n > 0; n -= per) out.push(Math.min(n, per)); return out; };
  function terminals(d) {
    const N = NAME[d.names], top = [], bottom = [], groups = [];
    if (d.supply === "ac") top.push({ name: "L", kind: "L" }, { name: "N", kind: "N" }, { name: "PE", kind: "PE" }); else top.push({ name: "+", kind: "dcp" }, { name: "−", kind: "dcn" }, { name: "PE", kind: "PE" });
    if (d.service) top.push({ name: "24V", kind: "p24s" }, { name: "0V", kind: "p0s" });
    const ssName = N.ss;
    if (ssName) top.push({ name: ssName, kind: "ss" });
    for (let i = 0; i < d.nx; i++) top.push({ name: N.x(i), kind: "x", ss: ssName || null });
    let y = 0;
    split(d.ny, d.out === "relay" ? d.per : d.tper || d.ny).forEach((n, g) => {
      const com = N.com(g, d.out), ys = [];
      bottom.push({ name: com, kind: "com", grp: g });
      for (let i = 0; i < n; i++, y++) { const nm = N.y(y); ys.push(nm); bottom.push({ name: nm, kind: "y", grp: g }); }
      groups.push({ com, ys });
    });
    if (d.out === "source" && N.com0) { bottom.push({ name: N.com0, kind: "com0" }); }
    return { top, bottom, groups };
  }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  function brick(d) {
    const t = terminals(d), h = d.h || 90;
    const n = Math.max(t.top.length, t.bottom.length), nrows = d.rows || ((d.w - 8) / n >= 5 ? 1 : 2);
    const g = d.strip ? stripPins(d.w, h, t.top, t.bottom) : brickPins(d.w, h, t.top, t.bottom, nrows);
    const side = [...(d.eth ? [{ ...ETH }] : []), ...(d.rs485 ? [{ name: "A+", kind: "rs", r: "a" }, { name: "B−", kind: "rs", r: "b" }] : []), ...AI(d.ai || 0), ...(d.ai ? [{ name: "AI−", kind: "aic" }] : []), ...Array.from({ length: d.ao || 0 }, (_, i) => ({ name: `AQ${i + 1}`, kind: "ao", n: i })), ...(d.ao ? [{ name: "AQ−", kind: "aoc" }] : [])];
    sidePins(g.pins, h, side);
    models.push({ id: slug(`${d.sid || d.series}-${d.name}`), name: d.name, brand: d.brand, series: d.series, art: d.art || "brick", look: d.look, size_mm: [d.w, h], pitch: g.pitch, strip: g.strip, supply: d.supply, out: d.out, inPref: d.pref || "sink", ...(d.inFixed ? { inFixed: d.inFixed } : {}), service: d.service || 0,
      link: d.link || "later", verified: false, src: "จำนวนจุดและชื่อขั้วจากความรู้ทั่วไป ยังไม่ได้ตรวจกับคู่มือผู้ผลิต · ตำแหน่งขั้วบนภาพจัดโดยระบบนี้", groups: t.groups, limits: d.limits || { point: d.out === "relay" ? 2 : 0.5, com: {} }, pins: g.pins, modbusRtu: !!d.rs485,
      ai: d.ai ? { range: "0–10 V" } : null, ao: d.ao ? { range: d.aoRange || "0–10 V" } : null, mods: d.mods, note: d.note });
  }
  /** rows: [name, inputs, outputs, width mm, extra] × kinds: [suffix, supply, out] */
  const series = (base, rows, kinds) => { for (const [name, nx, ny, w, extra] of rows) for (const [suf, supply, out, e2] of kinds) brick({ ...base, name: typeof suf === "function" ? suf(name) : name + suf, nx, ny, w, supply, out, service: supply === "ac" && base.service !== 0 ? base.service || 300 : 0, ...extra, ...e2 }); };
  const ACDC = [["R", "ac", "relay"], ["T", "dc", "sink"]];

  // Mitsubishi, other families
  const M = { brand: "Mitsubishi Electric", pref: "sink", look: "fx3" };
  const ES = [["MR/ES", "ac", "relay"], ["MT/ES", "ac", "sink"], ["MT/ESS", "ac", "source"]];
  series({ ...M, series: "MELSEC FX3U", names: "fx3", per: 4, tper: 4 }, [["FX3U-16", 8, 8, 130], ["FX3U-32", 16, 16, 150], ["FX3U-48", 24, 24, 182, { per: [4, 4, 4, 4, 8], tper: 8 }], ["FX3U-64", 32, 32, 220, { per: [4, 4, 4, 4, 8, 8], tper: 8 }], ["FX3U-80", 40, 40, 285, { per: [4, 4, 4, 4, 8, 8, 8], tper: 8 }], ["FX3U-128", 64, 64, 350, { per: 8, tper: 8 }]], ES);
  series({ ...M, series: "MELSEC FX3G", names: "fx3", per: 4, tper: 4 }, [["FX3G-14", 8, 6, 90], ["FX3G-24", 14, 10, 90], ["FX3G-40", 24, 16, 130], ["FX3G-60", 36, 24, 175]], ES);
  series({ ...M, series: "MELSEC FX3GE", names: "fx3", per: 4, tper: 4, eth: true, ai: 2, ao: 1 }, [["FX3GE-24", 14, 10, 130], ["FX3GE-40", 24, 16, 175]], ES);
  series({ ...M, series: "MELSEC FX3S", names: "fx3", per: 4, tper: 4 }, [["FX3S-10", 6, 4, 60], ["FX3S-14", 8, 6, 60], ["FX3S-20", 12, 8, 75], ["FX3S-30", 16, 14, 100]], ES);
  series({ ...M, series: "MELSEC FX3UC", names: "fx3", strip: true, tper: 16, art: "fx5uc" }, [["FX3UC-16", 8, 8, 34], ["FX3UC-32", 16, 16, 34], ["FX3UC-64", 32, 32, 59.7], ["FX3UC-96", 48, 48, 79.7]], [["MT/D", "dc", "sink"], ["MT/DSS", "dc", "source"]]);
  series({ ...M, series: "MELSEC FX2N / FX1N / FX1S (รุ่นเก่า)", sid: "fxold", names: "fxold", inFixed: "sink", per: 4, tper: 4 }, [["FX2N-16", 8, 8, 130], ["FX2N-32", 16, 16, 150], ["FX2N-48", 24, 24, 182], ["FX2N-64", 32, 32, 220], ["FX2N-80", 40, 40, 285], ["FX2N-128", 64, 64, 350, { per: 8, tper: 8 }], ["FX1N-14", 8, 6, 90], ["FX1N-24", 14, 10, 90], ["FX1N-40", 24, 16, 130], ["FX1N-60", 36, 24, 175], ["FX1S-10", 6, 4, 60], ["FX1S-14", 8, 6, 60], ["FX1S-20", 12, 8, 75], ["FX1S-30", 16, 14, 100]], [["MR-001", "ac", "relay"], ["MT-001", "ac", "sink"]]);

  // Siemens
  const SI = { brand: "Siemens", pref: "source", names: "siemens", look: "s71200", h: 100 };
  series({ ...SI, series: "SIMATIC S7-1200", eth: true, ai: 2 }, [["CPU 1211C", 6, 4, 90, { per: 4 }], ["CPU 1212C", 8, 6, 90, { per: [4, 2] }], ["CPU 1214C", 14, 10, 110, { per: 5 }], ["CPU 1215C", 14, 10, 130, { per: 5, ao: 2, aoRange: "0–20 mA" }]], [[" AC/DC/RLY", "ac", "relay"], [" DC/DC/RLY", "dc", "relay"], [" DC/DC/DC", "dc", "source"]]);
  series({ ...SI, series: "SIMATIC S7-1200", eth: true, ai: 2, ao: 2, aoRange: "0–20 mA" }, [["CPU 1217C", 14, 10, 150]], [[" DC/DC/DC", "dc", "source"]]);
  series({ ...SI, series: "SIMATIC S7-200 SMART", eth: true, rs485: true, per: 4, tper: 8, h: 100 }, [["20", 12, 8, 90], ["30", 18, 12, 110], ["40", 24, 16, 125], ["60", 36, 24, 175]], [[(n) => "CPU SR" + n, "ac", "relay"], [(n) => "CPU ST" + n, "dc", "source"]]);
  series({ ...SI, series: "SIMATIC S7-200 (รุ่นเก่า)", sid: "s7200", rs485: true, per: 4, tper: 8, h: 80 }, [["CPU 222", 8, 6, 90], ["CPU 224", 14, 10, 120], ["CPU 224XP", 14, 10, 140, { ai: 2, ao: 1 }], ["CPU 226", 24, 16, 196]], [[" AC/DC/RLY", "ac", "relay"], [" DC/DC/DC", "dc", "source"]]);
  brick({ ...SI, series: "LOGO! 8", names: "logo", look: "logo", name: "LOGO! 12/24RCE", nx: 8, ny: 4, w: 71.5, h: 90, per: 1, supply: "dc", out: "relay", inFixed: "source", eth: true });
  brick({ ...SI, series: "LOGO! 8", names: "logo", look: "logo", name: "LOGO! 24CE", nx: 8, ny: 4, w: 71.5, h: 90, supply: "dc", out: "source", inFixed: "source", eth: true });

  // Omron, Delta, Schneider, Rockwell, Keyence, Panasonic, LS, Fatek, IDEC, Xinje, Eaton, Arduino
  const OM = { brand: "Omron", names: "omron", look: "omron", pref: "sink", per: 4, tper: 8 };
  series({ ...OM, series: "SYSMAC CP1L" }, [["CP1L-L10", 6, 4, 66], ["CP1L-L14", 8, 6, 86], ["CP1L-L20", 12, 8, 86], ["CP1L-M30", 18, 12, 130], ["CP1L-M40", 24, 16, 150], ["CP1L-M60", 36, 24, 195]], [["DR-A", "ac", "relay"], ["DT-D", "dc", "sink"], ["DT1-D", "dc", "source"]]);
  series({ ...OM, series: "SYSMAC CP2E", eth: true }, [["CP2E-N14", 8, 6, 100], ["CP2E-N20", 12, 8, 100], ["CP2E-N30", 18, 12, 130], ["CP2E-N40", 24, 16, 150], ["CP2E-N60", 36, 24, 195]], [["DR-A", "ac", "relay"], ["DT-D", "dc", "sink"], ["DT1-D", "dc", "source"]]);
  series({ ...OM, series: "Sysmac NX1P", names: "omron16", eth: true, look: "nx", h: 100, tper: 16 }, [["NX1P2-9024", 14, 10, 154], ["NX1P2-1040", 24, 16, 154], ["NX1P2-1140", 24, 16, 154]], [["DT", "dc", "sink"], ["DT1", "dc", "source"]]);
  const DE = { brand: "Delta", names: "octal", look: "delta", pref: "sink", rs485: true, per: 4, tper: 8 };
  series({ ...DE, series: "DVP-ES2 / EX2" }, [["DVP16ES2", 8, 8, 105], ["DVP24ES2", 16, 8, 125], ["DVP32ES2", 16, 16, 145], ["DVP40ES2", 24, 16, 165], ["DVP60ES2", 36, 24, 225]], [["00R", "ac", "relay"], ["00T", "ac", "sink"]]);
  series({ ...DE, series: "DVP-S (SS2 SA2 SX2 SE SV2)" }, [["DVP14SS2", 8, 6, 25.2, { strip: true }], ["DVP12SA2", 8, 4, 37.4, { strip: true }], ["DVP20SX2", 8, 6, 70, { strip: true, ai: 4, ao: 2 }], ["DVP12SE", 8, 4, 37.4, { strip: true, eth: true }], ["DVP28SV2", 16, 12, 70, { strip: true }]], [["11R", "dc", "relay"], ["11T", "dc", "sink"], ["11S", "dc", "source"]].map(([s, ...r]) => [s, ...r, { look: "dvps" }]));
  series({ ...DE, series: "AS200 / AS300", names: "deltaAs", eth: true }, [["AS228", 16, 12, 80, { strip: true }], ["AS332", 16, 16, 80, { strip: true }]], [["T-A", "dc", "sink"], ["P-A", "dc", "source"]].map(([s, ...r]) => [s, ...r, { look: "dvps" }]));
  const SC = { brand: "Schneider Electric", names: "schneider", look: "schneider", pref: "source", rs485: true, per: 4, tper: 8 };
  series({ ...SC, series: "Modicon M221", ai: 2 }, [["TM221C16", 9, 7, 95], ["TM221C24", 14, 10, 110], ["TM221C40", 24, 16, 160]], [["R", "ac", "relay"], ["T", "dc", "source"]]);
  series({ ...SC, series: "Modicon M221", ai: 2, eth: true }, [["TM221CE16", 9, 7, 95], ["TM221CE24", 14, 10, 110], ["TM221CE40", 24, 16, 160]], [["R", "ac", "relay"], ["T", "dc", "source"]]);
  series({ ...SC, series: "Modicon M221 Book" }, [["TM221M16", 8, 8, 70, { strip: true }]], [["R", "dc", "relay"], ["T", "dc", "source"]]);
  series({ ...SC, series: "Modicon M221 Book" }, [["TM221M32TK", 16, 16, 70, { strip: true }]], [["", "dc", "source"]]);
  series({ ...SC, series: "Modicon M241", eth: true }, [["TM241CE24", 14, 10, 150], ["TM241CE40", 24, 16, 190]], [["R", "ac", "relay"], ["T", "dc", "source"]]);
  const AB = { brand: "Allen-Bradley (Rockwell)", names: "ab", look: "ab", pref: "source", per: 4, tper: 10 };
  series({ ...AB, series: "Micro800" }, [["2080-LC10-12", 8, 4, 90, { eth: false }], ["2080-LC20-20", 12, 7, 104, { eth: true, rs485: true, ao: 1 }], ["2080-LC50-24", 14, 10, 158, { eth: true, rs485: true }], ["2080-LC50-48", 28, 20, 238, { eth: true, rs485: true }], ["2080-LC70-24", 14, 10, 158, { eth: true, rs485: true }]], [["QWB", "dc", "relay"], ["QBB", "dc", "source"]]);
  series({ ...AB, series: "MicroLogix", names: "mlgx", eth: true, rs485: true }, [["1763-L16", 10, 6, 110, { ai: 2 }], ["1766-L32", 20, 12, 180, { ai: 4, ao: 2 }]], [["BWA", "ac", "relay"], ["BXB", "dc", "source"]]);
  series({ brand: "Keyence", series: "KV Nano", names: "keyence", look: "keyence", pref: "sink", per: 4, tper: 8 }, [["KV-N14", 8, 6, 95], ["KV-N24", 14, 10, 105], ["KV-N40", 24, 16, 140], ["KV-N60", 36, 24, 190]], [["AR", "ac", "relay"], ["AT", "ac", "sink"], ["ATP", "ac", "source"]]);
  series({ brand: "Panasonic", series: "FP-X", names: "hexio", look: "pana", pref: "sink", per: 4, tper: 8 }, [["AFPX-C14", 8, 6, 100], ["AFPX-C30", 16, 14, 150], ["AFPX-C60", 32, 28, 220]], [["R", "ac", "relay"], ["T", "ac", "sink"], ["P", "ac", "source"]]);
  series({ brand: "Panasonic", series: "FP0R", names: "hexio", look: "pana", pref: "sink", per: 4, tper: 16, strip: true }, [["AFP0RC10RS", 6, 4, 25], ["AFP0RC14RS", 8, 6, 25]], [["", "dc", "relay"]]);
  series({ brand: "Panasonic", series: "FP0R", names: "hexio", look: "pana", pref: "sink", tper: 16, strip: true }, [["AFP0RC16", 8, 8, 25], ["AFP0RC32", 16, 16, 25]], [["T", "dc", "sink"], ["P", "dc", "source"]]);
  series({ brand: "LS Electric", series: "XGB (XBC)", names: "ls", look: "ls", pref: "sink", rs485: true, per: 4, tper: 8 }, [["20", 12, 8, 135], ["30", 18, 12, 135], ["40", 24, 16, 185], ["60", 36, 24, 215]], [[(n) => `XBC-DR${n}SU`, "ac", "relay"], [(n) => `XBC-DN${n}SU`, "ac", "sink"], [(n) => `XBC-DP${n}SU`, "ac", "source"]]);
  series({ brand: "Fatek", series: "FBs", names: "dec", look: "fatek", pref: "sink", rs485: false, per: 4, tper: 8 }, [["FBs-10MA", 6, 4, 60], ["FBs-14MA", 8, 6, 60], ["FBs-20MA", 12, 8, 90], ["FBs-24MA", 14, 10, 90], ["FBs-32MA", 20, 12, 130], ["FBs-40MA", 24, 16, 130], ["FBs-60MA", 36, 24, 175]], [["R2", "ac", "relay"], ["T2", "ac", "sink"], ["J2", "ac", "source"]]);
  series({ brand: "IDEC", series: "MicroSmart FC6A", names: "dec", look: "idec", pref: "sink", per: 4, tper: 8, eth: true }, [["FC6A-C16", 9, 7, 95], ["FC6A-C24", 14, 10, 95], ["FC6A-C40", 24, 16, 160]], [["R1AE", "ac", "relay"], ["K1CE", "dc", "sink"], ["P1CE", "dc", "source"]]);
  series({ brand: "Xinje", series: "XD3", names: "octal", look: "xinje", pref: "sink", per: 4, tper: 8, rs485: true }, [["XD3-16", 8, 8, 110], ["XD3-24", 14, 10, 110], ["XD3-32", 18, 14, 139], ["XD3-48", 28, 20, 182], ["XD3-60", 36, 24, 226]], [["R-E", "ac", "relay"], ["T-E", "ac", "sink"]]);
  brick({ brand: "Arduino", series: "Opta (PLC IoT)", sid: "opta", names: "opta", look: "opta", name: "Arduino Opta RS485 / WiFi", nx: 8, ny: 4, w: 70, h: 90, per: 1, supply: "dc", out: "relay", inFixed: "source", pref: "source", eth: true, rs485: true, limits: { point: 10, com: {} } });

  // racks of modules: CPU + one 16-point input module + one 16-point output module, wired through terminal strips
  const rack = (brand, seriesName, names, cpu, inMod, outs, o = {}) => { for (const [out, mod] of Object.entries(outs)) brick({ brand, series: seriesName, names, name: `${cpu} + ${inMod} + ${mod}`, nx: 16, ny: 16, w: o.w || 170, h: o.h || 106, per: 8, tper: 16, supply: o.supply || "ac", out, pref: o.pref || "sink", eth: o.eth !== false, strip: true, art: "rack", look: o.look || "rack", service: 0, link: o.link, mods: { cpu, in: inMod, out: mod } }); };
  const MR = "Mitsubishi Electric";
  rack(MR, "MELSEC iQ-R (โมดูลาร์)", "melhex", "R04CPU", "RX40C7", { relay: "RY10R2", sink: "RY40NT5P", source: "RY40PT5P" }, { look: "iqr", link: "slmp" });
  rack(MR, "MELSEC-Q (โมดูลาร์)", "melhex", "Q03UDV", "QX40", { relay: "QY10", sink: "QY40P", source: "QY80" }, { look: "qseries", link: "slmp", h: 98 });
  rack(MR, "MELSEC-L (โมดูลาร์)", "melhex", "L02CPU", "LX40C6", { relay: "LY10R2", sink: "LY40NT5P", source: "LY40PT5P" }, { look: "qseries", link: "slmp", h: 90 });
  rack("Siemens", "SIMATIC S7-1500 (โมดูลาร์)", "siemens", "CPU 1511-1 PN", "DI 16x24VDC", { source: "DQ 16x24VDC/0.5A", relay: "DQ 16x230VAC/2A RLY" }, { look: "s71500", pref: "source", h: 147, supply: "dc" });
  rack("Siemens", "SIMATIC S7-300 (โมดูลาร์)", "s7300", "CPU 315-2 PN/DP", "SM 321 DI16", { source: "SM 322 DO16", relay: "SM 322 DO16 RLY" }, { look: "s7300", pref: "source", h: 125, supply: "dc" });
  rack("Siemens", "SIMATIC ET 200SP (โมดูลาร์)", "siemens", "CPU 1512SP-1 PN", "DI 16x24VDC ST", { source: "DQ 16x24VDC/0.5A ST" }, { look: "et200sp", pref: "source", h: 117, supply: "dc", w: 140 });
  rack("Omron", "SYSMAC CJ2 (โมดูลาร์)", "omron16", "CJ2M-CPU31", "CJ1W-ID211", { relay: "CJ1W-OC211", sink: "CJ1W-OD211", source: "CJ1W-OD212" }, { look: "cj2", h: 90 });
  rack("Omron", "Sysmac NJ (โมดูลาร์)", "omron16", "NJ301-1100", "CJ1W-ID211", { relay: "CJ1W-OC211", sink: "CJ1W-OD211", source: "CJ1W-OD212" }, { look: "cj2", h: 90 });
  rack("Allen-Bradley (Rockwell)", "CompactLogix 5380 (โมดูลาร์)", "ab", "5069-L306ER", "5069-IB16", { source: "5069-OB16", relay: "5069-OW16" }, { look: "clgx", pref: "source", h: 144, supply: "dc" });
  rack("Allen-Bradley (Rockwell)", "ControlLogix (โมดูลาร์)", "ab", "1756-L81E", "1756-IB16", { source: "1756-OB16E", relay: "1756-OW16I" }, { look: "clgx", pref: "source", h: 145, w: 190 });
  rack("Schneider Electric", "Modicon M340 (โมดูลาร์)", "plain", "BMX P34 2020", "BMX DDI 1602", { source: "BMX DDO 1602", relay: "BMX DRA 1605" }, { look: "m340", pref: "source", h: 100 });
  rack("Delta", "AH500 (โมดูลาร์)", "deltaAs", "AHCPU530-EN", "AH16AM10N-5A", { relay: "AH16AN01R-5A", sink: "AH16AN01T-5A", source: "AH16AN01P-5A" }, { look: "rack", h: 110 });
  rack("Keyence", "KV-8000 (โมดูลาร์)", "keyence", "KV-8000", "KV-B16XC", { relay: "KV-B16RC", sink: "KV-B16TC" }, { look: "keyence", h: 90 });
  rack("ABB", "AC500 (โมดูลาร์)", "plain", "PM5630", "DI 16 จุด", { source: "DO 16 จุด" }, { look: "rack", pref: "source", h: 135, supply: "dc" });
  rack("Beckhoff", "CX / Bus Terminal (โมดูลาร์)", "plain", "CX5130", "EL1809", { source: "EL2809" }, { look: "beckhoff", pref: "source", h: 100, supply: "dc", w: 140 });
  rack("WAGO", "PFC200 (โมดูลาร์)", "plain", "750-8212", "750-1405", { source: "750-1504" }, { look: "wago", pref: "source", h: 100, supply: "dc", w: 120 });

  /** A PLC that is not in the list: the user gives the numbers. */
  function custom(o) {
    const n0 = models.length;
    const nx = Math.max(1, Math.min(64, o.nx | 0)), ny = Math.max(1, Math.min(64, o.ny | 0)), cells = Math.max(nx + 6, ny + Math.ceil(ny / 4) + 1);
    brick({ brand: "กำหนดเอง", series: "PLC กำหนดเอง", names: o.names && NAME[o.names] ? o.names : "octal", look: "plain", name: o.name || "PLC กำหนดเอง", nx, ny, w: Math.max(90, Math.ceil(cells / 2) * 8 + 12), per: 4, tper: 8, supply: o.supply === "dc" ? "dc" : "ac", out: OUT_TH[o.out] ? o.out : "relay", service: o.supply === "dc" ? 0 : 300, eth: !!o.eth, rs485: !!o.rs485, ai: Math.min(8, o.ai | 0), ao: Math.min(4, o.ao | 0) });
    const m = models.splice(n0, 1)[0];
    return { ...m, id: "custom", src: "จำนวนจุดและชื่อขั้วตามที่กำหนดเอง · ตำแหน่งขั้วบนภาพจัดโดยระบบนี้", custom: { nx, ny, name: m.name, supply: m.supply, out: m.out, names: o.names || "octal", eth: !!o.eth, rs485: !!o.rs485, ai: o.ai | 0, ao: o.ao | 0 } };
  }

  // ------------------------------------------------------------------ adapters on the left of an FX5 CPU (catalogue p.226)
  const ADP_W = 17.6, ADP_H = 106;
  const addons = {
    "4ad": { name: "FX5-4AD-ADP", short: "แอนะล็อกเข้า 4 ช่อง (V/mA)", max: 4, t: [1, 2, 3, 4].flatMap((n) => [["V" + n + "+", "aiv", n], ["I" + n + "+", "aii", n], ["COM" + n, "aic", n]]).concat([["PE", "PE", 0]]) },
    "4da": { name: "FX5-4DA-ADP", short: "แอนะล็อกออก 4 ช่อง (V/mA)", max: 4, t: [1, 2, 3, 4].flatMap((n) => [["V" + n + "+", "ao", n], ["I" + n + "+", "aoi", n], ["COM" + n, "aoc", n]]).concat([["•", "blank", 0]]) },
    "4pt": { name: "FX5-4AD-PT-ADP", short: "PT100 4 ช่อง", max: 4, t: [1, 2, 3, 4].flatMap((n) => [["L" + n + "+", "rtd+", n], ["L" + n + "−", "rtd-", n], ["I" + n + "−", "rtdi", n]]).concat([["•", "blank", 0]]) },
    "4tc": { name: "FX5-4AD-TC-ADP", short: "เทอร์โมคัปเปิล 4 ช่อง", max: 4, t: [1, 2, 3, 4].flatMap((n) => [["•", "blank", 0], ["L" + n + "+", "tc+", n], ["L" + n + "−", "tc-", n]]).concat([["•", "blank", 0]]) },
    "485": { name: "FX5-485ADP", short: "RS-485 เพิ่ม 1 ช่อง", max: 2, t: [["RDA", "rs", "a"], ["RDB", "rs", "b"], ["SDA", "rs", "a"], ["SDB", "rs", "b"], ["SG", "rs", "g"]] },
  };
  const src226 = `${CAT} หน้า 226`;

  // ------------------------------------------------------------------ field devices
  const G = { btn: "ปุ่มและสวิตช์", sens: "เซนเซอร์ 24 V", ana: "ทรานสมิตเตอร์และอุณหภูมิ", lamp: "ไฟและเสียง", act: "รีเลย์ คอนแทคเตอร์ วาล์ว", drive: "มอเตอร์ไดรฟ์", com: "สื่อสารและหน้าจอ" };
  const t = (key, name, io = "input") => ({ key, name, type: "bool", io });
  const contact = (a, b, desc) => [{ n: a, k: "x", out: "dry", swap: true, desc: desc || "หน้าสัมผัส" }, { n: b, k: "xc", swap: true, desc: "อีกข้างของหน้าสัมผัส" }];
  const three = (out, extra = []) => [{ n: "น้ำตาล", k: "p24", c: "bn", desc: "+24 V" }, { n: "น้ำเงิน", k: "p0", c: "bu", desc: "0 V" }, { n: "ดำ", k: "x", out, c: "bk", desc: out === "npn" ? "เอาต์พุต NPN" : "เอาต์พุต PNP" }, ...extra];
  const NP = (no, ma, label = "NO") => ({ npn: { label: `NPN ${label}`, pins: three("npn"), ma }, pnp: { label: `PNP ${label}`, pins: three("pnp"), ma } });
  const coil = (a, b, desc = "คอยล์") => [{ n: a, k: "y", swap: true, desc }, { n: b, k: "yc", swap: true, desc: `อีกข้างของ${desc}` }];
  const polar = (a, b, desc, o = {}) => [{ n: a, k: "y", pol: "+", desc: `${desc} (+)`, ...o }, { n: b, k: "yc", pol: "−", desc: `${desc} (−)`, ...(o.fast ? { fast: true } : {}), ...(o.el ? { el: o.el } : {}) }];
  const acload = [{ n: "L", k: "y", desc: "ไฟ L ผ่านเอาต์พุตรีเลย์" }, { n: "N", k: "yc", desc: "นิวทรัล" }, { n: "PE", k: "PE", desc: "สายดิน" }];
  const DC = "dc", AC = "ac";

  const devices = {
    pb: { name: "ปุ่มกด 22 มม.", short: "ปุ่มกด", group: G.btn, art: "pushbutton", w: 34, h: 40, def: "start", variants: {
      start: { label: "สีเขียว NO (START)", color: "#1fa34a", pins: contact("13", "14", "หน้าสัมผัส NO"), tags: [t("pb_start", "ปุ่ม START")] },
      stop: { label: "สีแดง NC (STOP)", color: "#d62d2d", nc: true, pins: contact("11", "12", "หน้าสัมผัส NC"), tags: [t("pb_stop_ok", "ปุ่ม STOP (ปกติ = 1)")], facts: ["ใช้หน้าสัมผัส NC เพื่อให้สายขาดแล้วหยุดเครื่อง"] },
      reset: { label: "สีเหลือง NO (RESET)", color: "#e8b50a", pins: contact("13", "14", "หน้าสัมผัส NO"), tags: [t("pb_reset", "ปุ่ม RESET")] },
      blue: { label: "สีน้ำเงิน NO", color: "#2268c9", pins: contact("13", "14", "หน้าสัมผัส NO"), tags: [t("pb", "ปุ่มกด")] } } },
    sel2: { name: "ซีเล็กเตอร์สวิตช์ 2 ตำแหน่ง", short: "ซีเล็กเตอร์ 2", group: G.btn, art: "selector", w: 34, h: 40, pins: contact("13", "14", "หน้าสัมผัส NO"), tags: [t("sel_auto", "สวิตช์ MAN/AUTO")] },
    sel3: { name: "ซีเล็กเตอร์สวิตช์ 3 ตำแหน่ง", short: "ซีเล็กเตอร์ 3", group: G.btn, art: "selector", w: 34, h: 40, pins: [{ n: "13", k: "x", out: "dry", desc: "ตำแหน่งซ้าย" }, { n: "23", k: "x", out: "dry", desc: "ตำแหน่งขวา", tag: 1 }, { n: "14/24", k: "xc", desc: "ขั้วร่วม" }], tags: [t("sel_hand", "ตำแหน่ง HAND"), t("sel_auto", "ตำแหน่ง AUTO")] },
    key: { name: "สวิตช์กุญแจ", short: "กุญแจ", group: G.btn, art: "keyswitch", w: 34, h: 40, pins: contact("13", "14", "หน้าสัมผัส NO"), tags: [t("key_on", "สวิตช์กุญแจ")] },
    estop: { name: "ปุ่มหยุดฉุกเฉิน (หน้าสัมผัสช่วย)", short: "E-Stop", group: G.btn, art: "estop", w: 42, h: 46, nc: true, pins: contact("21", "22", "หน้าสัมผัส NC ช่วย"), tags: [t("estop_ok", "วงจรฉุกเฉินปกติ")], desc: "PLC รับทราบสถานะเท่านั้น หน้าสัมผัสหลัก 11-12 ต้องตัดไฟขับเคลื่อนผ่านเซฟตี้รีเลย์ด้วยสายตรง" },
    limit: { name: "ลิมิตสวิตช์แบบก้านลูกล้อ", short: "ลิมิตสวิตช์", group: G.btn, art: "limitsw", w: 34, h: 62, def: "no", variants: { no: { label: "NO (13-14)", pins: contact("13", "14") }, nc: { label: "NC (21-22)", nc: true, pins: contact("21", "22") } }, tags: [t("limit", "ลิมิตสวิตช์")] },
    door: { name: "สวิตช์ประตูแม่เหล็ก", short: "สวิตช์ประตู", group: G.btn, art: "doorsw", w: 40, h: 26, pins: contact("1", "2"), tags: [t("door_closed", "ประตูปิด")] },
    foot: { name: "สวิตช์เท้า", short: "สวิตช์เท้า", group: G.btn, art: "footsw", w: 44, h: 34, pins: contact("NO", "COM"), tags: [t("foot", "สวิตช์เท้า")] },
    float: { name: "สวิตช์ลูกลอย", short: "ลูกลอย", group: G.btn, art: "floatsw", w: 34, h: 48, pins: contact("สาย 1", "สาย 2"), tags: [t("level_high", "ระดับน้ำถึง")] },
    pressure_sw: { name: "สวิตช์แรงดัน", short: "สวิตช์แรงดัน", group: G.btn, art: "pressuresw", w: 34, h: 52, pins: contact("C", "NO"), tags: [t("pressure_ok", "แรงดันถึง")] },
    flow_sw: { name: "สวิตช์การไหล", short: "สวิตช์การไหล", group: G.btn, art: "flowsw", w: 42, h: 48, pins: contact("C", "NO"), tags: [t("flow_ok", "น้ำไหล")] },
    overload: { name: "โอเวอร์โหลดรีเลย์ (หน้าสัมผัส)", short: "โอเวอร์โหลด", group: G.btn, art: "overload", w: 45, h: 52, def: "nc", variants: { nc: { label: "NC 95-96 (ปกติ = 1)", nc: true, pins: contact("95", "96"), tags: [t("ol_ok", "โอเวอร์โหลดปกติ")] }, no: { label: "NO 97-98 (ทริป = 1)", pins: contact("97", "98"), tags: [t("ol_trip", "โอเวอร์โหลดทริป")] } } },
    aux: { name: "หน้าสัมผัสช่วยคอนแทคเตอร์", short: "หน้าสัมผัสช่วย", group: G.btn, art: "auxcontact", w: 24, h: 44, pins: contact("13", "14"), tags: [t("motor_run", "มอเตอร์ทำงาน")] },
    safety_relay: { name: "เซฟตี้รีเลย์ (หน้าสัมผัสสถานะ)", short: "เซฟตี้รีเลย์", group: G.btn, art: "safetyrelay", w: 24, h: 96, pins: contact("41", "42"), tags: [t("safety_ok", "วงจรเซฟตี้พร้อม")], desc: "ต่อเฉพาะหน้าสัมผัสสถานะเข้า PLC วงจรเซฟตี้ทำงานเองโดยไม่ผ่าน PLC" },

    prox: { name: "พร็อกซิมิตี้ตรวจโลหะ M18", short: "พร็อกซิมิตี้", group: G.sens, art: "prox", w: 24, h: 74, def: "npn", variants: NP(true, 10), tags: [t("prox", "พร็อกซิมิตี้")] },
    prox_cap: { name: "พร็อกซิมิตี้แบบคาปาซิทีฟ M30", short: "คาปาซิทีฟ", group: G.sens, art: "proxcap", w: 36, h: 70, def: "npn", variants: NP(true, 15), tags: [t("cap", "เซนเซอร์คาปาซิทีฟ")] },
    photo: { name: "โฟโตอิเล็กทริกแบบสะท้อนวัตถุ", short: "โฟโต้", group: G.sens, art: "photo", w: 26, h: 48, def: "npn", variants: NP(true, 25, "Light-ON"), tags: [t("photo", "โฟโตเซนเซอร์")] },
    photo_retro: { name: "โฟโตอิเล็กทริกแบบใช้แผ่นสะท้อน", short: "โฟโต้+แผ่นสะท้อน", group: G.sens, art: "photoretro", w: 52, h: 48, def: "npn", variants: NP(true, 25, "Dark-ON"), tags: [t("photo", "โฟโตเซนเซอร์")] },
    fiber: { name: "ไฟเบอร์แอมป์", short: "ไฟเบอร์", group: G.sens, art: "fiber", w: 46, h: 46, def: "npn", variants: NP(true, 40), tags: [t("fiber", "ไฟเบอร์เซนเซอร์")] },
    reed: { name: "รีดสวิตช์กระบอกลม 2 สาย", short: "รีดกระบอก", group: G.sens, art: "cylinder", w: 76, h: 36, pins: [{ n: "น้ำตาล", k: "x", out: "dry", c: "bn", desc: "ขั้ว +", pol: "+" }, { n: "น้ำเงิน", k: "xc", c: "bu", desc: "ขั้ว −", pol: "−" }], tags: [t("cyl_out", "กระบอกสุดระยะ")], desc: "เซนเซอร์ 2 สายมีขั้ว: ด้าน + หันไปทางศักย์สูงเสมอ" },
    curtain: { name: "ม่านแสง (สัญญาณสถานะ)", short: "ม่านแสง", group: G.sens, art: "curtain", w: 60, h: 80, def: "pnp", variants: NP(true, 100, ""), tags: [t("curtain_ok", "ม่านแสงปกติ")], desc: "ใช้สัญญาณสถานะเท่านั้น OSSD ของม่านแสงนิรภัยต้องเข้าเซฟตี้รีเลย์" },
    encoder: { name: "โรตารีเอนโค้ดเดอร์ A B Z", short: "เอนโค้ดเดอร์", group: G.sens, art: "encoder", w: 46, h: 54, hs: true, def: "npn", variants: Object.fromEntries(["npn", "pnp"].map((out) => [out, { label: out.toUpperCase(), ma: 60, pins: [{ n: "น้ำตาล", k: "p24", c: "bn", desc: "+24 V" }, { n: "น้ำเงิน", k: "p0", c: "bu", desc: "0 V" }, { n: "ดำ A", k: "x", out, c: "bk", desc: "เฟส A", ph: 0, tag: 0 }, { n: "ขาว B", k: "x", out, c: "wh", desc: "เฟส B", ph: 1, tag: 1 }, { n: "ส้ม Z", k: "x", out, c: "og", desc: "เฟส Z", ph: 2, tag: 2 }] }])), tags: [t("enc_a", "เอนโค้ดเดอร์ A"), t("enc_b", "เอนโค้ดเดอร์ B"), t("enc_z", "เอนโค้ดเดอร์ Z")], desc: "ต่อเข้าอินพุตของตัวนับความเร็วสูง และตั้งช่องตัวนับในพารามิเตอร์ของ PLC" },
    pulse_meter: { name: "มิเตอร์พัลส์ (kWh / น้ำ)", short: "มิเตอร์พัลส์", group: G.sens, art: "pulsemeter", w: 40, h: 60, pins: [{ n: "S0+", k: "x", out: "dry", desc: "พัลส์ +", pol: "+" }, { n: "S0−", k: "xc", desc: "พัลส์ −", pol: "−" }], tags: [t("meter_pulse", "พัลส์มิเตอร์")] },
    flow_pulse: { name: "วัดอัตราการไหล (พัลส์)", short: "โฟลว์พัลส์", group: G.sens, art: "flowmeter", w: 50, h: 46, hs: true, def: "npn", variants: NP(true, 15, ""), tags: [t("flow_pulse", "พัลส์การไหล")] },

    tx420: { name: "ทรานสมิตเตอร์ 4–20 mA 2 สาย", short: "4–20 mA", group: G.ana, art: "transmitter", w: 40, h: 62, side: "L", ma: 20, pins: [{ n: "+", k: "p24", desc: "+24 V ของลูป" }, { n: "−", k: "ai", sig: "mA", desc: "กระแสเข้าช่องแอนะล็อก" }], tags: [{ key: "pressure", name: "แรงดัน", type: "float", io: "analog", unit: "bar", range: [0, 10] }] },
    tx010: { name: "ทรานสมิตเตอร์ 0–10 V 3 สาย", short: "0–10 V", group: G.ana, art: "transmitter", w: 40, h: 62, side: "L", ma: 25, pins: [{ n: "+24V", k: "p24", desc: "ไฟเลี้ยง" }, { n: "0V", k: "p0", desc: "0 V ของไฟเลี้ยงและสัญญาณ" }, { n: "OUT", k: "ai", sig: "V", desc: "0–10 V" }], tags: [{ key: "level_pct", name: "ระดับ", type: "float", io: "analog", unit: "%", range: [0, 100] }] },
    pt100: { name: "PT100 3 สาย", short: "PT100", group: G.ana, art: "rtd", w: 40, h: 72, side: "L", need: "4pt", pins: [{ n: "A", k: "rtd+", c: "rd", desc: "สายแดงเดี่ยว/ขาวตามรุ่น" }, { n: "B", k: "rtd-", c: "wh", desc: "สายคู่" }, { n: "b", k: "rtdi", c: "wh", desc: "สายคู่ (ชดเชยสาย)" }], tags: [{ key: "temp_pt", name: "อุณหภูมิ PT100", type: "float", io: "analog", unit: "°C" }] },
    tck: { name: "เทอร์โมคัปเปิลชนิด K", short: "TC-K", group: G.ana, art: "thermocouple", w: 40, h: 72, side: "L", need: "4tc", pins: [{ n: "+", k: "tc+", c: "gn", desc: "ขั้ว + (สีตามมาตรฐาน IEC เขียว)" }, { n: "−", k: "tc-", c: "wh", desc: "ขั้ว −" }], tags: [{ key: "temp_tc", name: "อุณหภูมิเทอร์โมคัปเปิล", type: "float", io: "analog", unit: "°C" }] },

    pilot: { name: "ไพล็อตแลมป์ 22 มม.", short: "ไพล็อตแลมป์", group: G.lamp, art: "pilot", w: 34, h: 40, def: "green", load: { v: DC, ma: 20 }, variants: Object.fromEntries([["green", "เขียว", "#22c55e", "lamp_run", "ไฟ RUN"], ["red", "แดง", "#ef4444", "lamp_alarm", "ไฟ ALARM"], ["yellow", "เหลือง", "#facc15", "lamp_warn", "ไฟเตือน"], ["blue", "น้ำเงิน", "#3b82f6", "lamp_blue", "ไฟน้ำเงิน"], ["white", "ขาว", "#e5e7eb", "lamp_power", "ไฟ POWER"]].map(([k, l, color, key, n]) => [k, { label: `LED ${l} 24 VDC`, color, pins: coil("X1", "X2", "ขั้วหลอด"), tags: [t(key, n, "output")] }])) },
    tower: { name: "ทาวเวอร์ไลต์ 3 สี + บัซเซอร์", short: "ทาวเวอร์ไลต์", group: G.lamp, art: "tower", w: 40, h: 96, load: { v: DC, ma: 45 }, pins: [{ n: "แดง", k: "y", c: "rd", desc: "ไฟแดง", tag: 0 }, { n: "เหลือง", k: "y", c: "ye", desc: "ไฟเหลือง", tag: 1 }, { n: "เขียว", k: "y", c: "gn", desc: "ไฟเขียว", tag: 2 }, { n: "ม่วง", k: "y", c: "vt", desc: "บัซเซอร์", tag: 3 }, { n: "COM", k: "yc", c: "bk", desc: "สายร่วม" }], tags: [t("tl_red", "ทาวเวอร์ไลต์แดง", "output"), t("tl_yellow", "ทาวเวอร์ไลต์เหลือง", "output"), t("tl_green", "ทาวเวอร์ไลต์เขียว", "output"), t("tl_buzzer", "ทาวเวอร์ไลต์บัซเซอร์", "output")] },
    buzzer: { name: "บัซเซอร์ 24 VDC", short: "บัซเซอร์", group: G.lamp, art: "buzzer22", w: 34, h: 40, load: { v: DC, ma: 25 }, pins: polar("+", "−", "ไฟบัซเซอร์"), tags: [t("buzzer", "บัซเซอร์", "output")] },
    lamp_ac: { name: "หลอดไฟ 220 VAC", short: "หลอดไฟ AC", group: G.lamp, art: "lampac", w: 40, h: 52, load: { v: AC, ma: 100 }, pins: acload, tags: [t("light", "หลอดไฟ", "output")] },

    my2: { name: "รีเลย์ MY2N + ซ็อกเก็ต 24 VDC", short: "รีเลย์ MY2N", group: G.act, art: "my2n", w: 30, h: 74, load: { v: DC, ma: 37, coil: true }, pins: polar("14", "13", "คอยล์"), tags: [t("relay", "รีเลย์ช่วย", "output")], facts: ["ใส่ไดโอดคร่อมคอยล์ 24 VDC เพื่อป้องกันเอาต์พุตทรานซิสเตอร์ (รุ่นที่มีไดโอดในตัวต้องต่อขั้วให้ถูก)"] },
    contactor: { name: "แมกเนติกคอนแทคเตอร์", short: "คอนแทคเตอร์", group: G.act, art: "contactor", w: 45, h: 78, def: "ac", variants: {
      ac: { label: "คอยล์ 220 VAC", load: { v: AC, ma: 60, coil: true }, pins: coil("A1", "A2"), facts: ["ต้องใช้ PLC เอาต์พุตรีเลย์ ถ้าเป็นทรานซิสเตอร์ให้ผ่านรีเลย์ MY2N", "ต่ออินเตอร์ล็อกไฟฟ้าระหว่างคอนแทคเตอร์คู่ (เดินหน้า/ถอยหลัง) ด้วยหน้าสัมผัส NC จริงเสมอ"] },
      dc: { label: "คอยล์ 24 VDC", load: { v: DC, ma: 130, coil: true }, pins: polar("A1(+)", "A2(−)", "คอยล์"), facts: ["ใส่ไดโอดคร่อมคอยล์"] } }, tags: [t("motor", "คอนแทคเตอร์มอเตอร์", "output")] },
    ssr: { name: "โซลิดสเตตรีเลย์ (SSR)", short: "SSR", group: G.act, art: "ssr", w: 45, h: 60, load: { v: DC, ma: 12 }, pins: polar("3(+)", "4(−)", "ขั้วควบคุม"), tags: [t("heater", "ฮีตเตอร์ (SSR)", "output")] },
    valve: { name: "โซลินอยด์วาล์วลม 5/2", short: "โซลินอยด์", group: G.act, art: "solenoid", w: 70, h: 40, def: "dc", variants: {
      dc: { label: "คอยล์เดี่ยว 24 VDC", load: { v: DC, ma: 125, coil: true }, pins: coil("1", "2"), facts: ["ใส่ไดโอดคร่อมคอยล์"] },
      ac: { label: "คอยล์เดี่ยว 220 VAC", load: { v: AC, ma: 25, coil: true }, pins: coil("1", "2") },
      dual: { label: "คอยล์คู่ 24 VDC", load: { v: DC, ma: 125, coil: true }, pins: [{ n: "SOL A", k: "y", desc: "คอยล์ A", tag: 0 }, { n: "SOL B", k: "y", desc: "คอยล์ B", tag: 1 }, { n: "COM", k: "yc", desc: "ขั้วร่วม" }], tags: [t("valve_a", "วาล์ว A", "output"), t("valve_b", "วาล์ว B", "output")], facts: ["ห้ามสั่งคอยล์ A และ B พร้อมกัน ใส่อินเตอร์ล็อกในแลดเดอร์"] } }, tags: [t("valve", "โซลินอยด์วาล์ว", "output")] },
    valve_water: { name: "โซลินอยด์วาล์วน้ำ", short: "วาล์วน้ำ", group: G.act, art: "watervalve", w: 46, h: 52, def: "dc", variants: { dc: { label: "24 VDC", load: { v: DC, ma: 250, coil: true }, pins: coil("1", "2"), facts: ["ใส่ไดโอดคร่อมคอยล์"] }, ac: { label: "220 VAC", load: { v: AC, ma: 60, coil: true }, pins: coil("1", "2") } }, tags: [t("water_valve", "วาล์วน้ำ", "output")] },
    valve_prop: { name: "วาล์วปรับสัดส่วน (แอนะล็อก)", short: "วาล์วปรับสัดส่วน", group: G.act, art: "propvalve", w: 56, h: 70, side: "L", ma: 120, def: "v", variants: Object.fromEntries([["v", "0–10 V", "V"], ["ma", "4–20 mA", "mA"]].map(([k, label, sig]) => [k, { label, pins: [{ n: "+24V", k: "p24", c: "rd", desc: "ไฟเลี้ยงหัวขับ" }, { n: "0V", k: "p0", c: "bk", desc: "0 V ของไฟเลี้ยงและสัญญาณ" }, { n: "Y", k: "ao", sig, c: "wh", desc: `สัญญาณสั่ง ${label}` }] }])), tags: [{ key: "valve_pos", name: "คำสั่งเปิดวาล์ว", type: "float", io: "analog", unit: "%", range: [0, 100] }] },
    fan: { name: "พัดลมระบายตู้ 24 VDC", short: "พัดลม 24 V", group: G.act, art: "fan", w: 46, h: 46, load: { v: DC, ma: 250 }, pins: polar("แดง +", "ดำ −", "ไฟพัดลม"), tags: [t("fan", "พัดลม", "output")] },

    vfd: { name: "อินเวอร์เตอร์ (สั่งด้วยขั้ว STF/STR)", short: "อินเวอร์เตอร์", group: G.drive, art: "vfd", w: 68, h: 110, def: "relay",
      variants: Object.fromEntries([["relay", "PLC เอาต์พุตรีเลย์ · SD เข้า COM", { n: "SD", k: "ycom", desc: "ขั้วร่วมของลอจิกซิงก์ ต่อกับ COM ของกลุ่มเอาต์พุต" }, "ขั้วควบคุมใช้ไฟของอินเวอร์เตอร์เอง ใช้กลุ่ม COM แยก ห้ามต่อ COM นั้นเข้ารางไฟหรือใช้ร่วมกับโหลดอื่น"],
        ["sink", "PLC ทรานซิสเตอร์ซิงก์ · PC เข้า +24 V", { n: "PC", k: "p24", desc: "ขั้วร่วมของทรานซิสเตอร์ภายนอกในลอจิกซิงก์" }, "ตั้งอินเวอร์เตอร์เป็นลอจิกซิงก์"],
        ["source", "PLC ทรานซิสเตอร์ซอร์ส · SD เข้า 0 V", { n: "SD", k: "p0", desc: "ขั้วร่วมของทรานซิสเตอร์ภายนอกในลอจิกซอร์ส" }, "ตั้งอินเวอร์เตอร์เป็นลอจิกซอร์ส"]]
        .map(([k, label, com, fact]) => [k, { label, load: { v: DC, ma: 8, only: k, ...(k === "relay" ? { iso: true } : {}) }, pins: [{ n: "STF", k: "y", desc: "เดินหน้า", tag: 0 }, { n: "STR", k: "y", desc: "ถอยหลัง", tag: 1, opt: "มอเตอร์เดินหน้าทางเดียว" }, com], facts: [fact] }])),
      tags: [t("vfd_fwd", "อินเวอร์เตอร์เดินหน้า", "output"), t("vfd_rev", "อินเวอร์เตอร์ถอยหลัง", "output")], facts: ["ชื่อขั้วตามอินเวอร์เตอร์ Mitsubishi ยี่ห้ออื่นดูคู่มือ"], desc: "สั่งเดินหน้า/ถอยหลังจากเอาต์พุต PLC ความเร็วตั้งที่ตัวอินเวอร์เตอร์ แอนะล็อก หรือ RS-485" },
    vfd_ana: { name: "อินเวอร์เตอร์ (ความเร็วแอนะล็อก)", short: "อินเวอร์เตอร์แอนะล็อก", group: G.drive, art: "vfd", w: 68, h: 110, side: "L", def: "v", variants: Object.fromEntries([["v", "0–10 V", "V", "2", "ตั้งอินเวอร์เตอร์ให้รับความเร็ว 0–10 V ที่ขั้ว 2"], ["ma", "4–20 mA", "mA", "4", "ขั้ว 4 รับ 4–20 mA เมื่อสัญญาณ AU ของอินเวอร์เตอร์เปิดอยู่"]].map(([k, label, sig, n, fact]) => [k, { label, pins: [{ n, k: "ao", sig, desc: `คำสั่งความเร็ว ${label}` }, { n: "5", k: "aoc", desc: "ขั้วร่วมของสัญญาณแอนะล็อก" }], facts: [fact] }])), tags: [{ key: "vfd_speed", name: "คำสั่งความเร็วมอเตอร์", type: "float", io: "analog", unit: "Hz", range: [0, 50] }], facts: ["ชื่อขั้วตามอินเวอร์เตอร์ Mitsubishi ยี่ห้ออื่นดูคู่มือ", "ใช้สายชีลด์ ต่อชีลด์ลงดินด้านเดียว"] },
    stepper: { name: "สเต็ปเปอร์ไดรเวอร์ PUL/DIR", short: "สเต็ปเปอร์ไดรเวอร์", group: G.drive, art: "stepdrv", w: 56, h: 86, load: { v: DC, ma: 12, trans: true }, hs: true, pins: [...polar("PUL+", "PUL−", "พัลส์", { tag: 0, fast: true }), ...polar("DIR+", "DIR−", "ทิศทาง", { tag: 1, el: 1 })], tags: [t("step_pulse", "พัลส์สเต็ปเปอร์", "output"), t("step_dir", "ทิศทางสเต็ปเปอร์", "output")], facts: ["ไดรเวอร์ที่รับ 5 V ต้องใส่ตัวต้านทานอนุกรม 2 kΩ 1/4 W เมื่อใช้ 24 V", "ใช้ได้เฉพาะ PLC เอาต์พุตทรานซิสเตอร์"] },
    servo: { name: "เซอร์โวไดรเวอร์ (พัลส์)", short: "เซอร์โวไดรเวอร์", group: G.drive, art: "servodrv", w: 56, h: 120, load: { v: DC, ma: 12, trans: true }, hs: true, pins: [...polar("PULSE+", "PULSE−", "พัลส์", { tag: 0, fast: true }), ...polar("SIGN+", "SIGN−", "ทิศทาง", { tag: 1, el: 1 })], tags: [t("servo_pulse", "พัลส์เซอร์โว", "output"), t("servo_dir", "ทิศทางเซอร์โว", "output")], facts: ["ชื่อขั้วและค่าตัวต้านทานดูคู่มือไดรเวอร์รุ่นที่ใช้", "ใช้ได้เฉพาะ PLC เอาต์พุตทรานซิสเตอร์"] },

    gw_wt32: { name: "เกตเวย์ WT32-ETH01 ของระบบนี้", short: "เกตเวย์คลาวด์", group: G.com, art: "gateway", w: 60, h: 46, side: "L", pins: [{ n: "LAN", k: "eth", desc: "สาย LAN ไปยัง PLC (SLMP)" }], tags: [], desc: "อ่านค่าจาก PLC ผ่าน SLMP แล้วส่งขึ้นระบบ" },
    sw_eth: { name: "อีเทอร์เน็ตสวิตช์", short: "สวิตช์ LAN", group: G.com, art: "ethswitch", w: 46, h: 112, side: "L", pins: [{ n: "P1", k: "eth", desc: "สาย LAN ไปพอร์ตของ PLC" }], ports: ["P2", "P3", "P4", "P5"], tags: [], desc: "รวมสาย LAN ของเกตเวย์ จอ HMI และ PLC เข้าด้วยกัน" },
    hmi: { name: "จอ HMI (Ethernet)", short: "HMI", group: G.com, art: "hmi", w: 92, h: 68, side: "L", pins: [{ n: "LAN", k: "eth", desc: "สาย LAN" }], tags: [] },
    meter: { name: "เพาเวอร์มิเตอร์ Modbus RTU", short: "เพาเวอร์มิเตอร์", group: G.com, art: "powermeter", w: 60, h: 60, side: "L", pins: [{ n: "A+", k: "rs+", desc: "RS-485 A" }, { n: "B−", k: "rs-", desc: "RS-485 B" }, { n: "SG", k: "rsg", desc: "กราวด์สัญญาณ" }], tags: [], desc: "แรงดัน กระแส kWh ผ่าน RS-485 · ตัวต้านทานปลายสายที่ปลายบัสทั้งสองข้าง" },
    tempctl: { name: "เครื่องควบคุมอุณหภูมิ RS-485", short: "เทมป์คอนโทรล", group: G.com, art: "tempctl", w: 48, h: 56, side: "L", pins: [{ n: "A+", k: "rs+", desc: "RS-485 A" }, { n: "B−", k: "rs-", desc: "RS-485 B" }], tags: [] },
    vfd_rtu: { name: "อินเวอร์เตอร์ผ่าน RS-485", short: "อินเวอร์เตอร์ RTU", group: G.com, art: "vfd", w: 68, h: 110, side: "L", pins: [{ n: "A+", k: "rs+", desc: "RS-485 A" }, { n: "B−", k: "rs-", desc: "RS-485 B" }, { n: "SG", k: "rsg", desc: "กราวด์สัญญาณ" }], tags: [] },
  };
  for (const [id, d] of Object.entries(devices)) {
    d.id = id; d.def = d.def || "std"; d.variants = d.variants || { std: { label: "มาตรฐาน" } };
    d.side = d.side || (Object.values(d.variants)[0].pins || d.pins).some((p) => p.k === "y") ? (d.side || "B") : (d.side || "T");
    for (const v of Object.values(d.variants)) { v.pins = v.pins || d.pins; v.tags = v.tags || d.tags; v.load = v.load || d.load; v.ma = v.ma ?? d.ma ?? 0; }
    d.memo = true;   // currents and contact numbers are typical values, not one product's datasheet
  }

  const brands = [...new Set(models.map((m) => m.brand))];
  const byId = new Map(models.map((m) => [m.id, m]));
  const LINK_TH = { ready: "ต่อกับระบบได้แล้ว", slmp: "ใช้ SLMP เหมือน FX5U ยังไม่ได้ทดสอบกับรุ่นนี้", later: "ใช้ออกแบบสายได้ ต่อกับระบบต้องรอไดรเวอร์ (เฟส 6)" };
  return { models, byId, brands, devices, groups: Object.values(G), addons, ADP_W, ADP_H, src226, custom, OUT_TH, LINK_TH, NAMES: { octal: "X0 Y0 เลขฐานแปด", siemens: "I0.0 Q0.0", omron: "0.00 100.00", schneider: "%I0.0 %Q0.0", plain: "DI0 DO0", dec: "X0 Y0 เลขฐานสิบ" } };
})();
