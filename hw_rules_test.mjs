// Tests for hw_rules.js (no browser):  node web/hw_rules_test.mjs
// Every board x every part through auto wiring, every PLC model x every field device, and the electrical rules one by one.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { nodeConfigText, pinAllowed, NODE_CHIPS, NODE_TYPES } from "../supabase/functions/_shared/nodecfg.ts";
import { parseDevice } from "../supabase/functions/_shared/plc.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ["i18n.js", "hw_catalog.js", "hw_parts.js", "hw_boards.js", "hw_models.js", "hw_plc.js", "hw_rules.js"]) vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f });
const R = ctx.window.HwRules, PARTS = ctx.window.HW_CATALOG.parts, P = ctx.window.HW_PLC;

let passed = 0;
function t(name, fn) { fn(); passed++; console.log("ok -", name); }
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const errors = (list) => list.filter((x) => x.level === "error");
const one = (B, type, variant) => { const parts = []; const p = B.newPart(parts, type, 1); if (variant) p.variant = variant; parts.push(p); B.autoWire(parts, p, "L"); return { parts, p }; };
const label = (B, l) => [...B.HEADER.values()].find((h) => h.label === l);

t("31 boards, header keys unique, DeviceBuilder keeps the DevKit V1 rules", () => {
  const ids = R.boards().map((b) => b.id);
  assert(ids.length === 31 && new Set(ids).size === 31, "31 boards, got " + ids.length);
  assert(ctx.window.DeviceBuilder.HEADER.size === 30 && ctx.window.DeviceBuilder.BOARD.id === "esp32-devkit-v1", "legacy board");
  for (const id of ids) { const B = R.board(id); assert(B.HEADER.size > 0, id + " empty"); }
});

t("every board x every part: auto wiring never makes a wrong wire and never misses a free pin that fits", () => {
  let combos = 0;
  for (const def of R.boards()) {
    const B = R.board(def.id);
    for (const type of Object.keys(PARTS)) {
      combos++;
      const { parts, p } = one(B, type);
      const v = PARTS[type].variants[p.variant];
      const used = new Set(Object.values(p.wires).map((k) => B.HEADER.get(k)?.gpio).filter((g) => g != null));
      for (const pin of v.pins) {
        const k = p.wires[pin.name];
        if (k) { assert(B.connectVerdict(p, pin, B.HEADER.get(k)).ok, `${def.id} ${type}.${pin.name} -> ${k} refused`); continue; }
        if (pin.type === "nc") continue;
        const fits = [...B.HEADER.values()].filter((h) => !(h.gpio != null && used.has(h.gpio)) && B.connectVerdict(p, pin, h).ok);
        assert(!fits.length, `${def.id} ${type}.${pin.name} left open but ${fits.map((h) => h.label).join(",")} fit`);
      }
      for (const e of errors(B.check(parts))) assert(/ยังไม่ได้ต่อขา|ต่อขา .+ กับบอร์ดนี้ไม่ได้ · .{8}|ไม่มี LED ธรรมดาบนบอร์ด/.test(e.text), `${def.id} ${type}: ${e.text}`);
    }
  }
  assert(combos === 31 * Object.keys(PARTS).length, "combos " + combos);
});

t("ESP32 family: ADC2 refused with Wi-Fi, flash pins refused, strapping pins warned", () => {
  const C3 = R.board("esp32-c3-devkitm-1");
  const { p } = one(C3, "pot");
  const wiper = PARTS.pot.variants[p.variant].pins.find((x) => x.kind === "analog");
  const g = C3.HEADER.get(p.wires[wiper.name]).gpio;
  assert([0, 1, 2, 3, 4].includes(g), "C3 analog on ADC1, got GPIO" + g);
  const io5 = C3.byGpio.get(5);
  assert(io5 && /ADC2/.test(C3.connectVerdict(p, wiper, io5).why), "GPIO5 ADC2 refused");
  const V4 = R.board("esp32-devkitc-v4");
  const flash = [...V4.HEADER.values()].find((h) => h.gpio === 6);
  if (flash) assert(!V4.gpioVerdict("out", flash).ok, "GPIO6 flash refused");
  assert(/LOW/.test(V4.gpioVerdict("out", V4.byGpio.get(0)).warn || ""), "GPIO0 strap warned");
});

t("5 V boards: a 3.3 V-only signal is refused, power goes to 5 V; boards with no ADC refuse analog", () => {
  const UNO = R.board("arduino-uno-r3");
  assert(UNO.logic === 5, "UNO logic 5 V");
  const { parts, p } = one(UNO, "bme280");
  const sda = PARTS.bme280.variants[p.variant].pins.find((x) => x.kind === "sda");
  if (sda.max) assert(!p.wires[sda.name] && errors(UNO.check(parts)).length, "3.3 V I2C module on UNO not wired");
  const led = one(UNO, "led");
  assert(!errors(UNO.check(led.parts)).length, "LED on UNO ok");
  const PI = R.board("raspberry-pi-4");
  const pot = one(PI, "pot");
  assert(errors(PI.check(pot.parts)).some((e) => /ไม่มีขาอ่านแอนะล็อก/.test(e.text)), "Pi has no ADC: " + errors(PI.check(pot.parts)).map((e) => e.text));
  assert(errors(UNO.check(parts)).some((e) => /แปลงระดับสัญญาณ/.test(e.text)), "UNO + 3.3 V module: the reason names the level shifter");
});

t("every other ESP32 model of the Arduino core: all parts wire by the same rules, pins the file does not name are used last", () => {
  const list = R.models();
  assert(list.length > 390 && new Set(list.map((m) => m.id)).size === list.length, "models " + list.length);
  const drawn = new Set(R.boards().map((b) => b.name));
  assert(!list.some((m) => drawn.has(m.name)), "a board that has its own drawing is listed twice");
  const types = Object.keys(PARTS);
  let combos = 0, unsure = 0;
  list.forEach((m, i) => {
    const B = R.board(m.id);
    assert(B && B.HEADER.size > 6 && B.byGpio.size > 3, m.id + " has no pins");
    assert([...B.HEADER.values()].filter((h) => h.kind === "3v3").length === 1 && [...B.HEADER.values()].filter((h) => h.kind === "gnd").length === 2, m.id + " supply pins");
    assert(new Set([...B.byGpio.values()].map((h) => h.label)).size === B.byGpio.size, m.id + " two pins with one label");
    const chip = ctx.window.HW_CATALOG.chips[m.chip];
    assert(![...B.byGpio.keys()].some((g) => (chip?.flash || []).includes(g)), m.id + " lists a flash pin");
    for (let k = i % 4; k < types.length; k += 4) {          // a quarter of the parts on each model, all parts over 4 models
      combos++;
      const { parts, p } = one(B, types[k]), v = PARTS[types[k]].variants[p.variant];
      for (const pin of v.pins) {
        const w = p.wires[pin.name];
        if (!w) continue;
        const h = B.HEADER.get(w);
        assert(B.connectVerdict(p, pin, h).ok, `${m.id} ${types[k]}.${pin.name} -> ${w} refused`);
        if (h.unsure) { unsure++; assert(/ตรวจว่าบอร์ดจริง/.test(B.check(parts).map((x) => x.text).join()), m.id + " unsure pin without a warning"); }
      }
    }
  });
  const S3 = R.board("core:esp32s3");
  assert(S3 && /ไม่ใช่ตำแหน่งบนบอร์ดจริง/.test(S3.def.src) && S3.def.model, "the page must say that the pin positions are not real");
  assert(combos > 10000 && unsure < combos * 0.2, `combos ${combos}, unsure ${unsure}`);
});

t("board LED: XIAO ESP32S3 LED is GPIO21 active low; boards without a plain LED say so", () => {
  const X = R.board("xiao-esp32s3");
  const { parts } = one(X, "led_builtin");
  const cfg = X.toNodeConfig(parts);
  assert(cfg.board === "xiao-esp32s3" && cfg.parts[0].pins.led === 21 && cfg.parts[0].inv === true, JSON.stringify(cfg.parts[0]));
  const V4 = R.board("esp32-devkitc-v4");
  assert(errors(V4.check(one(V4, "led_builtin").parts)).some((e) => /ไม่มี LED/.test(e.text)), "no LED on DevKitC");
});

t("one module = several firmware parts (relay2) and back", () => {
  const B = R.board("esp32-devkit-v1");
  const { parts, p } = one(B, "relay2");
  assert(!errors(B.check(parts)).filter((e) => !/AiotNode|ไดรเวอร์/.test(e.text)).length, "relay2 wires");
  const cfg = B.toNodeConfig(parts);
  const fw = PARTS.relay2.multi;
  assert(cfg.parts.length === fw.length && cfg.parts.every((x) => x.type === "relay"), "expanded to relays: " + JSON.stringify(cfg.parts.map((x) => x.type)));
  assert(cfg.parts.every((x) => Number.isInteger(x.pins.in)), "each relay has its GPIO");
  const back = B.fromNodeConfig(cfg);
  assert(back.parts.length === 1 && back.parts[0].type === "relay2" && JSON.stringify(back.parts[0].wires) === JSON.stringify(p.wires), "round trip");
});

t("install(): only parts and chips the firmware on the web can run", () => {
  const B = R.board("esp32-devkit-v1"), C3 = R.board("esp32-c3-devkitm-1"), UNO = R.board("arduino-uno-r3");
  for (const b of [B, C3]) for (const type of ["dht22", "max6675", "oled", "relay2"]) assert(b.install(one(b, type).parts).ok, `${b.id}: ${type} installable`);
  const nfc = B.install(one(B, "nfc").parts);
  assert(!nfc.ok && /ไม่มีไดรเวอร์/.test(nfc.parts[0].text) && B.check(one(B, "nfc").parts).some((e) => e.level === "warn" && /ไดรเวอร์/.test(e.text)), "NFC has no driver: " + JSON.stringify(nfc));
  for (const [id, why] of [["core:esp32s3-octal", /Octal/], ["core:nina_w10", /2 MB/]]) { const X = R.board(id); assert(!X.flash && why.test(X.install([]).board[0]), id + ": " + X.install([]).board); }
  assert(!UNO.install(one(UNO, "led").parts).ok && /ATmega328P/.test(UNO.install([]).board[0]) && !UNO.flash && C3.flash, "no AiotNode for an Arduino UNO");
  assert(R.needs(one(B, "dht22").parts) === "0.0.0" && R.needs([...one(B, "dht22").parts, ...one(B, "max6675").parts]) === "0.4.0", "what the parts need");
});

// ------------------------------------------------------------------ page, server and firmware agree
t("chips: every GPIO the page lets you use is one the server accepts", () => {
  assert([...R.FLASHABLE].sort().join() === [...NODE_CHIPS].sort().join(), "chips with firmware: page " + [...R.FLASHABLE]);
  assert([...R.FW_TYPES].sort().join() === [...NODE_TYPES].sort().join(), "part types: page " + [...R.FW_TYPES].filter((x) => !NODE_TYPES.includes(x)) + " server " + NODE_TYPES.filter((x) => !R.FW_TYPES.has(x)));
  let n = 0;
  for (const def of [...R.boards(), ...R.models()]) {
    const B = R.board(def.id), chip = B.def.chip;
    if (!R.FLASHABLE.has(chip)) continue;
    for (const h of B.byGpio.values()) for (const kind of ["out", "in", "inAny", "analog", "data", "sda", "scl"]) {
      n++;
      assert(!B.gpioVerdict(kind, h).ok || pinAllowed(kind, h.gpio, chip), `${def.id}: page allows GPIO${h.gpio} as ${kind}, the server does not`);
    }
  }
  assert(n > 50000, "pins checked " + n);
});

t("every part with a driver, in every form, on every board: what the page saves is what the server gives the board", () => {
  let saved = 0;
  for (const def of [...R.boards(), ...R.models().filter((_, i) => i % 9 === 0)]) {
    const B = R.board(def.id);
    if (!B.flash) continue;
    for (const type of Object.keys(PARTS)) for (const variant of Object.keys(PARTS[type].variants)) {
      const { parts, p } = one(B, type, variant);
      if (errors(B.check(parts)).length || !B.install(parts).ok) continue;
      const cfg = JSON.parse(JSON.stringify(B.toNodeConfig(parts))), { text, skipped } = nodeConfigText(cfg, 1, B.def.chip);
      assert(!skipped.length && cfg.chip === B.def.chip, `${def.id} ${type}/${variant}: ${skipped}`);
      const lines = text.trim().split("\n").filter((l) => !/^(v|read|send|blink|chip) /.test(l));
      assert(lines.length === cfg.parts.length, `${def.id} ${type}/${variant}: ${text}`);
      for (const x of cfg.parts) for (const g of Object.values(x.pins)) assert(lines.some((l) => new RegExp(`[ :]${g}( |$)`).test(l)), `${type}: GPIO${g} not in ${lines}`);
      if (cfg.parts[0].addr) assert(lines[0].includes(`a:0x${cfg.parts[0].addr.toString(16).toUpperCase()}`) && PARTS[type].variants[variant].i2c_addr[0].toLowerCase() === `0x${cfg.parts[0].addr.toString(16)}`, `${type}/${variant} address: ${lines[0]}`);
      const back = B.fromNodeConfig(cfg);
      assert(back.parts.length === 1 && back.parts[0].type === type && back.parts[0].variant === variant && JSON.stringify(back.parts[0].wires) === JSON.stringify(p.wires) && !back.parts[0].lin && !back.parts[0].k, `${def.id} ${type}/${variant} does not come back: ${JSON.stringify(back.parts[0])}`);
      saved++;
    }
  }
  assert(saved > 2500, "saved " + saved);
});

t("calibration: one point moves the zero, two points set the gain, pulses per unit from a real amount", () => {
  const B = R.board("esp32-devkit-v1"), near = (a, b, what) => assert(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${what}: ${a} (expected ${b})`);
  const value = (p, mv) => { const [zero, gain] = R.linOf(p); return (mv - zero) * gain; };
  const { parts, p } = one(B, "pressure");                                        // 0-1.2 MPa on 333-3000 mV
  const before = [1000, 2500].map((mv) => value(p, mv)), points = [[before[0], 0.31], [before[1], 1.02]];   // a gauge showed 0.31 and 1.02 MPa
  R.setCal(p, R.calibrate(p, points));
  near(value(p, 1000), 0.31, "first point"); near(value(p, 2500), 1.02, "second point");
  R.setCal(p, { lin: [400, 0.0005] });                                            // another try before the design is saved: the screen still shows the board's old numbers
  R.setCal(p, R.calibrate(p, points));
  near(value(p, 1000), 0.31, "the same points give the same result"); near(value(p, 2500), 1.02, "the same points give the same result");
  delete p.was;                                                                   // saved to the board
  const gain = p.lin[1];
  R.setCal(p, R.calibrate(p, [[value(p, 2000), 0.7], [NaN, NaN]]));
  near(value(p, 2000), 0.7, "one point"); assert(p.lin[1] === gain, "one point keeps the gain");
  const cfg = JSON.parse(JSON.stringify(B.toNodeConfig(parts)));
  assert(nodeConfigText(cfg, 1).text.includes(` lin:${p.lin[0]}:${p.lin[1]}`) && String(B.fromNodeConfig(cfg).parts[0].lin) === String(p.lin) && !("was" in cfg.parts[0]), "saved, sent and loaded");
  R.setCal(p, { lin: null, k: null });
  assert(!("lin" in p) && String(R.linOf(p)) === "333,0.00045", "back to the model's numbers");
  const ph = one(B, "ph").p;                                                      // falling voltage: negative gain
  R.setCal(ph, R.calibrate(ph, [[value(ph, 2500), 7], [value(ph, 2000), 4]].reverse()));
  near(value(ph, 2500), 7, "pH 7"); near(value(ph, 2000), 4, "pH 4");
  const ct = one(B, "sct013").p;                                                  // a clamp: no current is always no signal
  R.setCal(ct, R.calibrate(ct, [[10, 10.6]]));
  near(value(ct, 10 / 0.03), 10.6, "one point sets the gain of a proportional signal"); assert(R.linOf(ct)[0] === 0 && R.calibrate(ct, [[0, 1]]).error, "its zero stays");
  const f = one(B, "flow");
  R.setCal(f.p, R.calibrate(f.p, [[9.5, 10]]));                                   // 9.5 l shown, 10 l in the bucket
  near(f.p.k, 427.5, "pulses per litre");
  assert(nodeConfigText(JSON.parse(JSON.stringify(B.toNodeConfig(f.parts))), 1).text.includes(" k:427.5"), "pulses per litre are sent");
  for (const [q, pairs] of [[p, []], [p, [[1, 2], [1, 3]]], [p, [[1, 2], [3, 2]]], [f.p, [[0, 5]]], [one(B, "dht22").p, [[1, 2]]]]) assert(R.calibrate(q, pairs).error, "refused: " + JSON.stringify(pairs));
});

t("serial ports: as many sensors as the chip has free ports; two sensors of one kind need two addresses", () => {
  for (const [id, free] of [["esp32-devkit-v1", 2], ["esp32-c3-devkitm-1", 1]]) {
    const B = R.board(id), parts = [];
    for (let i = 0; i <= free; i++) { const p = B.newPart(parts, ["gps", "mhz19", "pms"][i], i + 1); parts.push(p); B.autoWire(parts, p, "L"); }
    const told = () => errors(B.check(parts)).filter((e) => /UART/.test(e.text));
    assert(told().length === 1 && told()[0].uid === parts[free].uid, `${id}: ${JSON.stringify(told())}`);
    assert(nodeConfigText(JSON.parse(JSON.stringify(B.toNodeConfig(parts))), 1).skipped.length === 1, "the server leaves out the same one");
    parts.pop();
    assert(!told().length, id + ": as many as there are ports");
  }
  const B = R.board("esp32-devkit-v1"), two = (a, b) => { const parts = []; for (const v of [a, b]) { const p = B.newPart(parts, "bme280", parts.length + 1); p.variant = v; parts.push(p); B.autoWire(parts, p, "L"); } return parts; };
  assert(errors(B.check(two("gy6", "gy6"))).some((e) => /0x76 ซ้ำ/.test(e.text)), "same address");
  assert(!errors(B.check(two("gy6", "gy6b"))).length && /a:0x76\n[^]*a:0x77\n/.test(nodeConfigText(JSON.parse(JSON.stringify(B.toNodeConfig(two("gy6", "gy6b")))), 1).text), "SDO on 3V3 = 0x77, both addresses are told to the board");
  assert(!/ a:/.test(nodeConfigText(JSON.parse(JSON.stringify(B.toNodeConfig(one(B, "bme280").parts))), 1).text), "a single BME280 is found at either address");
});

t("a saved design comes back with its places; changing the board keeps the wires that are right there too", () => {
  const A = R.board("esp32-devkit-v1"), parts = [];
  for (const [type, x, y] of [["dht22", -400, 20], ["bme280", 500, 60], ["relay", 520, 300], ["mq", -420, 420]]) { const p = A.newPart(parts, type, parts.length + 1, x, y); p.unit = "0.1mm"; parts.push(p); A.autoWire(parts, p, x < 0 ? "L" : "R"); }
  const back = A.fromNodeConfig(JSON.parse(JSON.stringify(A.toNodeConfig(parts))));
  assert(back.parts.every((p, i) => p.unit === "0.1mm" && p.x === parts[i].x && p.y === parts[i].y && JSON.stringify(p.wires) === JSON.stringify(parts[i].wires)), "places and wires survive the save");
  for (const def of R.boards()) {
    const B = R.board(def.id), moved = JSON.parse(JSON.stringify(parts));
    B.adopt(A, moved);
    for (const p of moved) for (const pin of PARTS[p.type].variants[p.variant].pins) {
      const k = p.wires[pin.name]; if (!k) continue;
      assert(B.connectVerdict(p, pin, B.HEADER.get(k)).ok, `${def.id} ${p.type}.${pin.name} -> ${k}`);
      const was = A.HEADER.get(parts.find((o) => o.uid === p.uid).wires[pin.name]);
      if (pin.type === "signal") assert(B.HEADER.get(k).gpio === was.gpio, "a signal keeps its GPIO number");
      else assert(B.HEADER.get(k).kind === (was.kind === "vin" ? "5v" : was.kind), `${def.id}: ${was.kind} became ${B.HEADER.get(k).kind}`);
    }
  }
  const same = JSON.parse(JSON.stringify(parts));
  assert(JSON.stringify(A.adopt(A, same)) === JSON.stringify(parts), "the same board: nothing changes");
});

// ------------------------------------------------------------------ PLC
// what one device on an empty PLC may still lack: a terminal this PLC does not have, or one that refuses it for a stated reason
const ALLOWED = /ยังไม่ได้ต่อขา|ต้องเพิ่มโมดูล|ยังไม่มีโมดูลวัดอุณหภูมิ|PLC รุ่นนี้ไม่มี|สั่งโหลดไฟ AC ไม่ได้|เกินที่ \S+ รับได้|เซนเซอร์ (NPN|PNP) ใช้กับ|PLC รุ่นนี้รับเฉพาะเซนเซอร์|แบบนี้ใช้กับเอาต์พุต|ต้องใช้ PLC เอาต์พุตทรานซิสเตอร์|ต้องอยู่กลุ่ม COM เดียวกัน|ต้องใช้สัญญาณ (0–10 V|4–20 mA)/;
/** What a wire of the design carries while its contact or output is closed, worked out from the terminals alone (not from the rules): an output passes on its
 *  common, an input shows the voltage of its own common through its lamp. */
function volt(M, g, t) {
  if (!t) return null;
  if (t[0] === "@") return { "@+24V": 24, "@0V": 0 }[t] ?? t;
  const p = M.pins.find((q) => q.key === t), com = p?.kind === "y" && M.groups.find((x) => x.ys.includes(p.name))?.com;
  if (p?.kind === "y") return volt(M, g, g.jumpers[(M.pins.find((q) => q.kind === "com" && q.name === com) || {}).key]);
  if (p?.kind === "x") return p.ss && M.pins.some((q) => q.key === p.ss) ? volt(M, g, g.jumpers[p.ss]) : { sink: 24, source: 0 }[M.inFixed || M.inPref];
  return { p24s: 24, p0s: 0 }[p?.kind] ?? null;
}
/** Both wires of a contact or load: different potentials, and the + end at the higher one */
function flows(M, g, pins, w, at) {
  const ends = (a, b) => {
    const u = volt(M, g, w[a.n]), v = volt(M, g, w[b.n]);
    if (u == null || v == null) return;
    assert(u !== v, `${at}: ${a.n} and ${b.n} both at ${u}`);
    const plus = [a, b].find((p) => p.pol === "+" || p.c === "bn" && p.k === "p24");
    if (plus) assert((plus === a ? u : v) === 24 && (plus === a ? v : u) === 0, `${at}: ${a.n} at ${u}, ${b.n} at ${v}: the wrong way round`);
  };
  for (const [k, c] of [["x", "xc"], ["y", "yc"]]) for (const a of pins.filter((p) => p.k === k)) for (const b of pins.filter((p) => p.k === c && (p.el || 0) === (a.el || 0))) ends(a, b);
  const bn = pins.find((p) => p.k === "p24"), bu = pins.find((p) => p.k === "p0");
  if (bn && bu) ends(bn, bu);
}
t("every PLC model x every field device: auto wiring passes its own rules, current flows the right way; only missing terminals remain", () => {
  let n = 0;
  for (const M of P.models) {
    const L = R.plc(M.id);
    for (const [key, dev] of Object.entries(P.devices)) for (const vk of Object.keys(dev.variants)) {
      n++;
      const d0 = L.newDesign(); if (dev.need && M.addons) d0.addons.push(dev.need);
      const d = L.newDevice(d0, key, 1); d.variant = vk; d0.devices.push(d); L.autoWire(d0, d);
      for (const pin of L.pinsOf(d)) { const tg = d.wires[pin.n]; if (tg) assert(L.connectVerdict(d0, d, pin, tg).ok, `${M.id} ${key}/${vk} ${pin.n} -> ${tg}`); }
      for (const e of errors(L.check(d0))) assert(ALLOWED.test(e.text), `${M.id} ${key}/${vk}: ${e.text}`);
      flows(M, d0, L.pinsOf(d), d.wires, `${M.id} ${key}/${vk}`);
      const sig = L.pinsOf(d).filter((p) => ["x", "y"].includes(p.k) && Object.values(d.wires).some((t) => ["x", "y"].includes(L.terminals(d0).get(t)?.kind)));
      if (sig.length && !L.noTags) assert(L.toTags(d0).every((x) => x.address), `${M.id} ${key}/${vk}: a wired signal has no address ${JSON.stringify(L.toTags(d0))}`);
    }
  }
  assert(n === P.models.length * Object.values(P.devices).reduce((a, d) => a + Object.keys(d.variants).length, 0), "combos");
});

const fx = (id) => R.plc(id);
const add = (L, d0, key, variant) => { const d = L.newDevice(d0, key, d0.devices.length + 1); if (variant) d.variant = variant; d0.devices.push(d); L.autoWire(d0, d); return d; };
t("FX5U sink inputs: NPN prox on X0 with S/S to 24 V; PNP refused with the reason", () => {
  const L = fx("fx5u-32mr-es"), d0 = L.newDesign();
  const prox = add(L, d0, "prox", "npn");
  assert(prox.wires["ดำ"] === "X0" && d0.jumpers["S/S"] === "@+24V", JSON.stringify([prox.wires, d0.jumpers]));
  assert(prox.wires["น้ำตาล"] === "@+24V" && prox.wires["น้ำเงิน"] === "@0V", "sensors take 24 V from the rail");
  assert(d0.jumpers["24V"] === "@+24V" && d0.jumpers["0V"] === "@0V", "the PLC's service supply feeds the rail " + JSON.stringify(d0.jumpers));
  assert(!errors(L.check(d0)).length, JSON.stringify(L.check(d0)));
  const pnp = L.newDevice(d0, "prox", 2); pnp.variant = "pnp"; d0.devices.push(pnp);
  const v = L.connectVerdict(d0, pnp, L.pinsOf(pnp).find((x) => x.k === "x"), "X1");
  assert(!v.ok && /PNP/.test(v.why), v.why);
  const pb = add(L, d0, "pb");
  assert(L.pot(d0, pb.wires["14"]) === "0V", "contact other end to 0 V on sink input");
});

t("outputs: sink load to +24 V with COM to 0 V; relay keeps AC and DC on separate COMs; AC on transistor refused", () => {
  const S = fx("fx5u-32mt-es"), s0 = S.newDesign();
  const valve = add(S, s0, "valve", "dc");
  assert(valve.wires["1"] === "Y0" && S.pot(s0, valve.wires["2"]) === "+24" && S.pot(s0, "COM0") === "0V", JSON.stringify([valve.wires, s0.jumpers]));
  assert(!errors(S.check(s0)).length, JSON.stringify(S.check(s0)));
  const lamp = S.newDevice(s0, "lamp_ac", 2); s0.devices.push(lamp);
  assert(/AC/.test(S.connectVerdict(s0, lamp, S.pinsOf(lamp).find((x) => x.k === "y"), "Y1").why), "AC on transistor");
  const RL = fx("fx5u-32mr-es"), r0 = RL.newDesign();
  add(RL, r0, "valve", "dc");
  const l2 = add(RL, r0, "lamp_ac");
  assert(l2.wires.L === "Y4" && RL.pot(r0, "COM1") === "L" && l2.wires.N === "@N", JSON.stringify([l2.wires, r0.jumpers]));
  assert(!errors(RL.check(r0)).length, JSON.stringify(RL.check(r0)));
  const SRC = fx("fx5u-32mt-ess"), c0 = SRC.newDesign();
  const v3 = add(SRC, c0, "valve", "dc");
  assert(SRC.pot(c0, "+V0") === "+24" && SRC.pot(c0, v3.wires["2"]) === "0V", "source output: +V to 24 V, load to 0 V");
  const ssr = add(S, s0, "ssr");
  assert(S.pot(s0, ssr.wires["3(+)"]) === "+24" && /^Y/.test(ssr.wires["4(−)"]), "SSR on sink output: + to 24 V, − to Y " + JSON.stringify(ssr.wires));
});

t("loads and 2-wire sensors with a + and a − end: the PLC side decides which one goes to the terminal", () => {
  const want = {
    "fx5u-32mt-es": { ssr: "4(−)", my2: "13", fan: "ดำ −", buzzer: "−", stepper: "PUL−", servo: "PULSE−" },      // the output pulls to 0 V
    "fx5u-32mt-ess": { ssr: "3(+)", my2: "14", fan: "แดง +", buzzer: "+", stepper: "PUL+", servo: "PULSE+" },     // the output gives +24 V
    "fx5u-32mr-es": { ssr: "4(−)", my2: "13", fan: "ดำ −", buzzer: "−" } };                                        // relay: COM goes to 0 V
  for (const [id, l] of Object.entries(want)) for (const [key, pin] of Object.entries(l)) {
    const L = fx(id), g = L.newDesign(), d = add(L, g, key), mate = L.pinsOf(d).find((p) => p.n !== pin && p.pol && !p.el);
    assert(d.wires[pin] === "Y0" && !errors(L.check(g)).length && L.toTags(g)[0].address === "Y0", `${id} ${key}: ${JSON.stringify(d.wires)} ${errors(L.check(g)).map((e) => e.text)}`);
    assert(d.wires[mate.n] === (mate.pol === "+" ? "@+24V" : "@0V"), `${id} ${key}: ${mate.n} on ${d.wires[mate.n]}`);
    [d.wires[pin], d.wires[mate.n]] = [d.wires[mate.n], d.wires[pin]];                                            // turned round by hand
    const e = errors(L.check(g));
    assert(e.length && e.every((x) => x.uid === d.uid) && e.some((x) => /ขั้วบวก .* ต้องต่อ/.test(x.text)), `${id} ${key} turned round: ${JSON.stringify(e)}`);
  }
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), com = L.newDesign();
  com.jumpers.COM0 = "@+24V";                                                                                     // a relay group the user feeds with +24 V
  assert(add(L, com, "ssr").wires["3(+)"] === "Y0" && !errors(L.check(com)).length, "relay group on +24 V: + to Y");
  const pnp = add(L, g, "prox", "pnp"), reed = add(L, g, "reed"), s0 = add(L, g, "pulse_meter");                  // PNP sensors: the inputs are source inputs
  assert(g.jumpers["S/S"] === "@0V" && pnp.wires["ดำ"] === "X0" && reed.wires["น้ำเงิน"] === "X1" && reed.wires["น้ำตาล"] === "@+24V" && s0.wires["S0−"] === "X2" && !errors(L.check(g)).length, JSON.stringify(g));
  assert(L.toTags(g).map((x) => x.address).join() === "X0,X1,X2", JSON.stringify(L.toTags(g)));
});

t("a switch or a coil may be wired either way round, but one end has to reach the PLC", () => {
  const L = fx("fx5u-32mt-es"), g = L.newDesign(), pb = L.newDevice(g, "pb", 1), v = L.newDevice(g, "valve", 2);
  L.autoPower(g); g.jumpers["S/S"] = "@+24V"; g.jumpers.COM0 = "@0V";
  g.devices.push(pb, v);
  pb.wires = { "14": "X5", "13": "@0V" }; v.wires = { "2": "Y1", "1": "@+24V" };
  assert(!errors(L.check(g)).length && L.toTags(g).map((x) => x.address).join() === "X5,Y1", JSON.stringify([L.check(g), L.toTags(g)]));
  pb.wires = { "13": "@+24V", "14": "@0V" };
  const short = errors(L.check(g));
  assert(short.length === 1 && /13 และ 14 อยู่บนรางไฟทั้งคู่/.test(short[0].text), "a switch across the supply: " + JSON.stringify(short));
  pb.wires = { "13": "@0V" }; v.wires = { "1": "@+24V" };
  L.autoWire(g, pb); L.autoWire(g, v);
  assert(pb.wires["14"] === "X0" && v.wires["2"] === "Y0" && !errors(L.check(g)).length, "the end left open goes to the PLC " + JSON.stringify([pb.wires, v.wires]));
});

t("terminals are taken in the order of their numbers on every PLC", () => {
  const num = (s) => s.match(/[0-9A-F]+/g).map((x) => parseInt(x, 16)), up = (a, b) => { const p = num(a), q = num(b); for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; };
  for (const M of P.models) {
    const L = R.plc(M.id), g = L.newDesign();
    for (const [key, kind] of [["pb", "x"], ["pilot", "y"]]) {
      const names = M.pins.filter((p) => p.kind === kind).map((p) => p.name), got = [];
      for (let i = 0; i < Math.min(8, names.length); i++) got.push(L.terminals(g).get(Object.values(add(L, g, key).wires).find((t) => L.terminals(g).get(t)?.kind === kind))?.name);
      assert(got.join() === names.slice().sort(up).slice(0, got.length).join(), `${M.id} ${kind}: ${got}`);
    }
  }
});

t("fast counters and pulse outputs of iQ-F go where the catalogue has them", () => {
  const ab = { "fx5u-32mr-es": ["X0 X1 X10", "X2 X3 X12"], "fx5uj-24mr-es": ["X0 X1 X2", "X3 X4 X5"], "fx5uc-32mt-dss-ts": ["X0 X1 X10", "X2 X3 X12"] };
  for (const [id, l] of Object.entries(ab)) {
    const L = fx(id), g = L.newDesign(), enc = l.map(() => add(L, g, "encoder")), flow = add(L, g, "flow_pulse");
    assert(enc.map((d) => ["ดำ A", "ขาว B", "ส้ม Z"].map((n) => d.wires[n]).join(" ")).join() === l.join(), `${id}: ${JSON.stringify(enc.map((d) => d.wires))}`);
    assert(/^X[0-7]$/.test(flow.wires["ดำ"]) && !L.check(g).some((x) => /ความเร็วสูง/.test(x.text)), `${id}: ${flow.wires["ดำ"]} ${JSON.stringify(L.check(g))}`);
  }
  const L = fx("fx5u-32mt-es"), g = L.newDesign(), enc = add(L, g, "encoder"), warns = () => L.check(g).filter((x) => /ความเร็วสูง/.test(x.text)).map((x) => x.text);
  enc.wires["ขาว B"] = "X2";
  assert(warns().length === 1 && /X0\/X1 X2\/X3/.test(warns()[0]), "X0 and X2 are no pair: " + warns());
  enc.wires = { "ขาว B": "X7" }; L.autoWire(g, enc);
  assert(enc.wires["ดำ A"] === "X6" && !warns().length, "a phase wired by hand stays, the other one joins it " + JSON.stringify(enc.wires));
  enc.wires = {}; L.autoWire(g, enc);
  const flow = add(L, g, "flow_pulse");
  flow.wires["ดำ"] = "X14"; assert(warns().length === 1 && /X0–X7/.test(warns()[0]), "a pulse train needs X0 to X7: " + warns());
  enc.wires["ดำ A"] = "X2"; enc.wires["ขาว B"] = "X3"; flow.wires["ดำ"] = "X1";
  assert(warns().length === 1 && /ช่อง 2 ซ้ำ/.test(warns()[0]), "X2/X3 and X1 are both channel 2: " + warns());
  flow.wires = {}; L.autoWire(g, flow); assert(flow.wires["ดำ"] === "X0" && !warns().length, JSON.stringify(flow.wires));
  const step = add(L, g, "stepper"), servo = add(L, g, "servo");
  assert(step.wires["PUL−"] === "Y0" && servo.wires["PULSE−"] === "Y1" && step.wires["DIR−"] === "Y4" && !errors(L.check(g)).length, JSON.stringify([step.wires, servo.wires]));
  step.wires["PUL−"] = "Y10"; assert(warns().length === 1 && /Y0–Y3/.test(warns()[0]), "pulses on a slow output: " + warns());
  const RL = fx("fx5u-32mr-es"), r = RL.newDesign(); add(RL, r, "stepper");
  assert(errors(RL.check(r)).some((e) => /ทรานซิสเตอร์/.test(e.text)), "no pulses from a relay");
  const list = L.wireOrder([{ key: "pb" }, { key: "encoder" }, { key: "sw_eth" }, { key: "pilot" }].map((d) => ({ ...d, variant: P.devices[d.key].def })));
  assert(list.map((d) => d.key).join() === "sw_eth,encoder,pb,pilot", "what needs the few special terminals goes first: " + list.map((d) => d.key));
});

t("output currents: a full group is passed over, and FX5UC carries more on Y0 to Y3 only", () => {
  const L = fx("fx5u-32mt-es"), g = L.newDesign(), at = [1, 2, 3, 4].map(() => Object.values(add(L, g, "valve_water").wires).find((t) => t[0] === "Y"));
  assert(at.join() === "Y0,Y1,Y2,Y4" && !errors(L.setExt24(g, true) || L.check(g)).length, "4 x 250 mA is more than 0.8 A: " + at);
  const C = fx("fx5uc-32mt-dss"), c = C.newDesign(), v = [1, 2, 3, 4, 5].map(() => add(C, c, "valve"));
  assert(v.slice(0, 4).every((d) => /^Y[0-3]$/.test(d.wires["1"])) && !v[4].wires["1"], JSON.stringify(v.map((d) => d.wires)));
  const e = errors(C.check(c));
  assert(e.length === 1 && /125 mA เกินที่ Y4 รับได้ \(0\.1 A/.test(e[0].text), JSON.stringify(e));
  assert(C.wireOrder([C.newDevice(c, "pilot", 7), v[0]])[0] === v[0], "heavy loads choose first");
});

t("control terminals of a drive: an own COM on relay outputs, the 24 V rail on transistor outputs", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), vfd = add(L, g, "vfd"), lamp = add(L, g, "pilot"), ac = add(L, g, "lamp_ac");
  assert(vfd.variant === "relay" && vfd.wires.STF === "Y0" && vfd.wires.STR === "Y1" && vfd.wires.SD === "COM0" && !g.jumpers.COM0, JSON.stringify([vfd.wires, g.jumpers]));
  assert(lamp.wires.X1 === "Y4" && ac.wires.L === "Y10" && !errors(L.check(g)).length, "other loads keep out of that group " + JSON.stringify([lamp.wires, ac.wires, errors(L.check(g))]));
  assert(/SD|ขั้วควบคุม/.test(L.jumperVerdict(g, "COM0", "@0V").why || ""), "that COM does not go to a rail");
  lamp.wires.X1 = "Y2"; assert(errors(L.check(g)).some((e) => e.uid === lamp.uid && /COM0/.test(e.text)), JSON.stringify(errors(L.check(g))));
  for (const [id, variant, pin, rail] of [["fx5u-32mt-es", "sink", "PC", "@+24V"], ["fx5u-32mt-ess", "source", "SD", "@0V"]]) {
    const T = fx(id), x = T.newDesign(), d = add(T, x, "vfd"), l = add(T, x, "pilot");
    assert(d.variant === variant && d.wires[pin] === rail && l.wires.X1 === "Y2" && !errors(T.check(x)).length, `${id}: ${JSON.stringify([d, l.wires, T.check(x)])}`);
    const shared = L.adopt(x);
    assert(shared.devices[0].variant === "relay" && !shared.devices[0].wires.STF !== !shared.devices[1].wires.X1, "moved to a relay PLC only one of them keeps the group " + JSON.stringify(shared));
    for (const o of shared.devices) L.autoWire(shared, o);
    assert(!errors(L.check(shared)).length, "and the other one gets its own: " + JSON.stringify([shared.devices.map((o) => o.wires), errors(L.check(shared))]));
    x.devices.pop();
    const own = L.adopt(x), b = own.devices[0];
    assert(b.wires.STF === "Y0" && b.wires.STR === "Y1" && !own.jumpers.COM0, "alone on its group it keeps its outputs: " + JSON.stringify(own));
    L.autoWire(own, b); assert(b.wires.SD === "COM0" && !errors(L.check(own)).length, JSON.stringify([b.wires, errors(L.check(own))]));
  }
});

t("analog inputs: the sensor's own wires, and the common of the channel on the 0 V rail", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), tx = add(L, g, "tx420"), lv = add(L, g, "tx010");
  assert(Object.keys(tx.wires).join() === "−,+" && Object.keys(lv.wires).length === 3 && g.jumpers["V−"] === "@0V" && !errors(L.check(g)).length, JSON.stringify(g));
  delete g.jumpers["V−"]; assert(errors(L.check(g)).filter((e) => /ยังไม่ได้ต่อ V−/.test(e.text)).length === 1, "the loop is open: " + JSON.stringify(errors(L.check(g))));
  assert(L.jumperVerdict(g, "V−", "@0V").ok && !L.jumperVerdict(g, "V−", "@+24V").ok, "V− goes to 0 V only");
  const a = L.newDesign(); a.addons = ["4ad"];
  add(L, a, "tx420"); add(L, a, "tx420");
  assert(a.jumpers["4ad1:COM1"] === "@0V" && a.jumpers["4ad1:COM2"] === "@0V" && !a.jumpers["V−"] && !errors(L.check(a)).length, JSON.stringify(a.jumpers));
});

t("V+ and I+ of an adapter are one channel; analog outputs go to a valve or a drive with their common", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(); g.addons = ["4ad", "4da"];
  const v = add(L, g, "tx010"), i = add(L, g, "tx420");
  assert(v.wires.OUT === "4ad1:V1+" && i.wires["−"] === "4ad1:I2+" && !errors(L.check(g)).length, "two sensors never share a channel: " + JSON.stringify([v.wires, i.wires]));
  i.wires["−"] = "4ad1:I1+"; assert(errors(L.check(g)).some((e) => /ใช้ซ้ำ/.test(e.text)), "voltage and current of channel 1 by two sensors");
  const o = L.newDesign(), prop = add(L, o, "valve_prop"), at = (d, n) => { const x = L.toTags(o).find((y) => y.uid === d.uid); return [x.address, Math.round((n * x.scale + x.offset) * 1e6) / 1e6].join(); };
  assert(prop.wires.Y === "V+" && o.jumpers["V− AO"] === "@0V" && !errors(L.check(o)).length && at(prop, 4000) === "SD6180,100", JSON.stringify([prop.wires, o.jumpers, errors(L.check(o)), L.toTags(o)]));
  delete o.jumpers["V− AO"]; assert(errors(L.check(o)).some((e) => /V− AO/.test(e.text)), "the signal has no way back");
  const two = add(L, o, "vfd_ana"); assert(!two.wires["2"] && errors(L.check(o)).some((e) => e.uid === two.uid && /ใช้ครบแล้ว.*FX5-4DA-ADP/.test(e.text)), JSON.stringify(errors(L.check(o))));
  const a = L.newDesign(), vfd = add(L, a, "vfd_ana");
  assert(vfd.wires["2"] === "V+" && vfd.wires["5"] === "V− AO" && !a.jumpers["V− AO"] && !errors(L.check(a)).length && L.toTags(a)[0].address === "SD6180", JSON.stringify([vfd.wires, a.jumpers, errors(L.check(a))]));
  const b = L.newDesign(); b.addons = ["4da"]; add(L, b, "valve_prop"); const w = add(L, b, "vfd_ana");
  assert(w.wires["2"] === "4da1:V1+" && w.wires["5"] === "4da1:COM1" && !errors(L.check(b)).length, JSON.stringify([b, errors(L.check(b))]));
  w.wires["5"] = "4da1:COM2"; assert(errors(L.check(b)).some((e) => e.uid === w.uid && /ขั้วร่วมของช่อง/.test(e.text)), "the common of another channel");
});

t("a drive on PLCs whose relays stand alone runs one way; it gets an output group of its own before other loads; 4–20 mA outputs get the 4–20 mA type", () => {
  const L = fx(P.models.find((m) => /LOGO! 12/.test(m.name)).id), g = L.newDesign(), d = add(L, g, "vfd");
  assert(d.variant === "relay" && d.wires.STF && d.wires.SD && !d.wires.STR && !errors(L.check(g)).length && L.check(g).some((e) => e.level === "warn" && /STR มอเตอร์เดินหน้าทางเดียว/.test(e.text)), JSON.stringify([d, L.check(g)]));
  const S = fx("fx3s-14mr-es") || fx(P.models.find((m) => /FX3S-14MR\/ES/.test(m.name)).id), s = S.newDesign();                       // groups of 4 and 2
  for (const k of ["pilot", "pilot", "vfd"]) s.devices.push(S.newDevice(s, k, s.devices.length + 1));
  for (const x of S.wireOrder(s.devices)) S.autoWire(s, x);
  assert(!errors(S.check(s)).length && s.devices[2].wires.STR, JSON.stringify([s, errors(S.check(s))]));
  const C = fx(P.models.find((m) => /CPU 1215C DC\/DC\/DC/.test(m.name)).id), c = C.newDesign(), v = add(C, c, "valve_prop"), w = add(C, c, "vfd_ana");
  assert(v.variant === "ma" && v.wires.Y === "AQ1" && w.variant === "ma" && w.wires["4"] === "AQ2" && w.wires["5"] === "AQ−" && !errors(C.check(c)).length, JSON.stringify([c, errors(C.check(c))]));
  const F = fx("fx5u-32mt-es"), f = F.newDesign(); f.addons = ["4da"]; const i = F.newDevice(f, "valve_prop", 1); F.setVariant(f, i, "ma"); f.devices.push(i); F.autoWire(f, i);
  assert(i.wires.Y === "4da1:I1+" && !errors(F.check(f)).length, JSON.stringify([i, errors(F.check(f))]));
  const u = F.newDesign(), uv = add(F, u, "valve_prop"), m = C.adopt(u); C.autoWire(m, m.devices[0]);                             // moved to a PLC with 0–20 mA outputs
  assert(uv.variant === "v" && m.devices[0].variant === "ma" && !errors(C.check(m)).length, JSON.stringify([m, errors(C.check(m))]));
  const back = F.adopt(f); assert(back.devices[0].variant === "ma" && back.devices[0].wires.Y === "4da1:I1+", "an adapter gives both: the type stays");
});

t("another type of a device keeps what still fits: tags follow unless the user named them, old pins go", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), pb = add(L, g, "pb"), v = add(L, g, "valve");
  L.setVariant(g, pb, "stop");
  assert(pb.tags[0].key === "pb_stop_ok" && /STOP/.test(pb.tags[0].name) && pb.wires["13"] === undefined, JSON.stringify(pb));
  L.setVariant(g, v, "dual"); assert(v.tags.map((x) => x.key).join() === "valve_a,valve_b", JSON.stringify(v.tags));
  v.tags[0].key = "press_up"; L.setVariant(g, v, "dc"); assert(v.tags.length === 1 && v.tags[0].key === "press_up", "a name of the user's stays");
  const old = { model: "fx5u-32mt-es", jumpers: {}, addons: [], devices: [{ uid: "d1", key: "stepper", variant: "std", x: 0, y: 0, wires: { "PUL−": "Y0", "PUL+ DIR+": "@+24V" }, tags: [] }, { uid: "d2", key: "vfd", variant: "std", x: 0, y: 0, wires: { STF: "Y4", SD: "COM1" }, tags: [] }] };
  const S = fx("fx5u-32mt-es"); S.prune(old);
  assert(JSON.stringify(old.devices[0].wires) === '{"PUL−":"Y0"}' && old.devices[1].variant === "sink" && JSON.stringify(old.devices[1].wires) === '{"STF":"Y4"}', "a design saved before: " + JSON.stringify(old.devices));
});

t("PLC supply budget, external 24 V, analog, adapters, RS-485 and tags", () => {
  const L = fx("fx5u-32mr-es"), d0 = L.newDesign();
  for (let i = 0; i < 41; i++) add(L, d0, "prox", "npn");
  assert(errors(L.check(d0)).some((e) => /เกิน 400 mA/.test(e.text)), "service 400 mA");
  const e0 = L.newDesign(); e0.ext24 = true;
  const p = add(L, e0, "prox", "npn");
  assert(p.wires["น้ำตาล"] === "@+24V" && e0.jumpers["S/S"] === "@+24V" && !e0.jumpers["24V"], "panel supply, not in parallel with the PLC's");
  const a0 = L.newDesign();
  const tx = add(L, a0, "tx420");
  assert(L.check(a0).some((e) => /500 Ω/.test(e.text)), "4–20 mA on 0–10 V input needs 500 ohm");
  const b0 = L.newDesign(); b0.addons = ["4ad"];
  const tx2 = add(L, b0, "tx420");
  assert(/^4ad1:I\d\+$/.test(tx2.wires["−"]), "4–20 mA to I+ of the adapter: " + JSON.stringify(tx2.wires));
  const c0 = L.newDesign();
  const pt = add(L, c0, "pt100");
  assert(errors(L.check(c0)).some((e) => /FX5-4AD-PT-ADP/.test(e.text)), "PT100 needs the adapter");
  c0.addons = ["4pt"]; pt.wires = {}; L.autoWire(c0, pt);
  assert(!errors(L.check(c0)).length, JSON.stringify(L.check(c0)));
  const r0 = L.newDesign();
  const vfd = add(L, r0, "vfd_rtu");
  assert(vfd.wires["A+"] === "RDA" && vfd.wires["B−"] === "RDB" && vfd.wires.SG === "SG", JSON.stringify(vfd.wires));
  const g0 = L.newDesign();
  add(L, g0, "prox", "npn"); add(L, g0, "valve", "dc"); add(L, g0, "tx010");
  const tags = L.toTags(g0);
  assert(tags[0].address === "X0" && tags[1].address === "Y0" && tags[2].address === "SD6020", JSON.stringify(tags));
});

t("tags only for PLCs the gateway can read, and it reads every address as the same terminal", () => {
  let can = 0;
  const hex = [];
  for (const m of P.models) {
    const L = R.plc(m.id), names = (kind) => m.pins.filter((p) => p.kind === kind).map((p) => p.name);
    if (L.noTags) {
      if (m.link === "later") continue;
      assert(/ฐาน 16/.test(L.noTags) && names("x").includes("XF") && L.check(L.newDesign()).some((x) => /ฐาน 16/.test(x.text)), m.id + ": " + L.noTags);
      hex.push(m.id);
      continue;
    }
    can++;
    for (const [kind, letter] of [["x", "X"], ["y", "Y"]]) {
      const at = names(kind).map((a) => parseDevice(a));
      assert(at.every((d) => d?.kind === letter), `${m.id}: an address the gateway does not know`);
      assert(at.map((d) => d.index).sort((a, b) => a - b).every((n, i) => n === i), `${m.id}: ${letter} is not numbered in octal`);
    }
    for (const a of m.ai?.dev || []) assert(parseDevice(a)?.kind === "SD", `${m.id}: ${a}`);
  }
  assert(can === 36 && hex.length === 9, `MELSEC iQ-F can, iQ-R / Q / L cannot yet: ${can}, ${hex.length}`);
});

t("a tag belongs to its own pin: a device wired in part gives no address to the others", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), vfd = L.newDevice(g, "vfd", 1), enc = L.newDevice(g, "encoder", 2), sel = L.newDevice(g, "sel3", 3);
  g.devices.push(vfd, enc, sel);
  vfd.wires = { STR: "Y1" }; enc.wires = { "ส้ม Z": "X5" }; sel.wires = { "23": "X3", "13": "X2" };
  const got = Object.fromEntries(L.toTags(g).map((x) => [x.key, x.address]));
  assert(JSON.stringify(got) === JSON.stringify({ vfd_fwd: null, vfd_rev: "Y1", enc_a: null, enc_b: null, enc_z: "X5", sel_hand: "X2", sel_auto: "X3" }), JSON.stringify(got));
  for (const dev of Object.values(P.devices)) for (const [k, v] of Object.entries(dev.variants)) {
    const n = v.pins.filter((p) => ["x", "y", "ai", "ao"].includes(p.k)).map((p, i) => p.tag ?? i), tags = (v.tags || []).length;
    assert(!tags || (dev.need ? !n.length : n.slice().sort().join() === [...Array(tags).keys()].join()), `${dev.name} ${k}: pins ${n} for ${tags} tags`);   // need: read by an adapter
  }
});

t("an analog tag of a PLC turns the count of the input into what the sensor measures", () => {
  const L = fx("fx5u-32mr-es"), g = L.newDesign(), tx = add(L, g, "tx420"), lv = add(L, g, "tx010");
  const at = (d, count) => { const x = L.toTags(g).find((y) => y.uid === d.uid); return Math.round((count * x.scale + x.offset) * 1e6) / 1e6; };   // as _shared/plc.ts does
  assert(at(tx, 800) === 0 && at(tx, 2400) === 5 && at(tx, 4000) === 10, "4 / 12 / 20 mA over 500 ohm = 0 / 5 / 10 bar: " + JSON.stringify(L.toTags(g)));
  assert(at(lv, 0) === 0 && at(lv, 1000) === 25 && at(lv, 4000) === 100, "0 / 2.5 / 10 V = 0 / 25 / 100 %");
  tx.tags[0].range = [-1, 15];
  assert(at(tx, 800) === -1 && at(tx, 4000) === 15 && L.newDevice(g, "tx420", 99).tags[0].range.join() === "0,10", "the user's range, only for this sensor");
  tx.tags[0].range = [5, 5];
  const raw = L.toTags(g).find((y) => y.uid === tx.uid);
  assert(L.rangeOf(tx) === null && !("scale" in raw) && raw.unit === "", "a range that cannot be used: the bare count, without a unit");
});

t("FX5UC-64MT/D: output COM0 is its own terminal, not the input common COM0", () => {
  const id = P.models.find((m) => m.name === "FX5UC-64MT/D").id, L = fx(id), d0 = L.newDesign();
  add(L, d0, "prox", "npn");
  const lamp = add(L, d0, "pilot");
  assert(lamp.wires.X1 === "Y0" && d0.jumpers.COM0 === "@+24V" && d0.jumpers["COM0#2"] === "@0V", JSON.stringify([lamp.wires, d0.jumpers]));
  assert(!errors(L.check(d0)).length, JSON.stringify(L.check(d0)));
});

t("a PLC the user describes works like a catalogue model and is rebuilt when its settings change", () => {
  const make = (o) => { const m = P.custom(o); m.id = "custom-test"; P.byId.set(m.id, m); return R.plc(m.id); };
  const a = make({ name: "ตู้ A", nx: 8, ny: 6, supply: "ac", out: "relay", names: "octal", eth: true, rs485: true, ai: 2, ao: 1 });
  assert(a && a.model.pins.filter((p) => p.kind === "x").length === 8 && a.model.pins.filter((p) => p.kind === "y").length === 6, "8 in 6 out");
  const d = a.newDesign(), prox = a.newDevice(d, "prox_npn", 1) || a.newDevice(d, Object.keys(P.devices)[0], 1);
  d.devices.push(prox); a.autoWire(d, prox);
  assert(!errors(a.check(d)).length, "custom PLC: " + errors(a.check(d)).map((e) => e.text));
  const b = make({ name: "ตู้ B", nx: 16, ny: 16, supply: "dc", out: "sink", names: "octal" });
  assert(b !== a && b.model.pins.filter((p) => p.kind === "x").length === 16, "the new settings are used, not the cached ones");
  assert(!b.check(b.newDesign()).some((x) => /ตรวจกับคู่มือ/.test(x.text)), "the user's own numbers need no manual");
  P.byId.delete("custom-test");
  assert(R.plc("custom-test") === null && R.plc("no-such-plc") === null, "unknown model");
});

t("24 V rails: always fed by one supply; wrong jumpers are named; output circuits with their own 0 V get it", () => {
  const L = fx("fx5u-32mr-es"), d = L.newDesign();
  add(L, d, "prox", "npn");
  delete d.jumpers["24V"];
  assert(errors(L.check(d)).some((e) => /ราง \+24 V ยังไม่มีไฟเข้า/.test(e.text)), "rail without a feed");
  L.autoPower(d); assert(!errors(L.check(d)).length, "fed again");
  delete d.jumpers["0V"]; assert(errors(L.check(d)).some((e) => /ราง 0 V/.test(e.text)), "0 V of the rail open"); L.autoPower(d);
  L.setExt24(d, true);
  assert(!d.jumpers["24V"] && !d.jumpers["0V"] && !errors(L.check(d)).length, "own panel supply: " + errors(L.check(d)).map((e) => e.text));
  d.jumpers["24V"] = "@+24V";
  assert(errors(L.check(d)).some((e) => /ขนาน/.test(e.text)), "two supplies in parallel");
  delete d.jumpers["24V"];
  for (const [k, bad, good] of [["L", "@N", "@L"], ["N", "@0V", "@N"], ["PE", "@0V", "@PE"], ["0V", "@+24V", "@0V"], ["S/S", "@L", "@0V"]]) {
    assert(!L.jumperVerdict(d, k, bad).ok && L.jumperVerdict(d, k, bad).why.length > 10, `${k} -> ${bad} must be refused`);
    assert(L.jumperVerdict(d, k, good).ok, `${k} -> ${good}: ${L.jumperVerdict(d, k, good).why}`);
    const e = { ...d, jumpers: { ...d.jumpers, [k]: bad } };
    assert(errors(L.check(e)).some((x) => x.text.includes(`ขั้ว ${k} `)), `${k} -> ${bad} must be reported`);
  }
  assert(!L.jumperVerdict(d, "X0", "@+24V").ok && !L.jumperVerdict(d, "S/S", "X0").ok, "signal terminals do not go to a rail");
  const heavy = L.newDesign();
  for (const k of ["valve", "valve", "valve", "valve"]) add(L, heavy, k, "dc");
  assert(errors(L.check(heavy)).some((e) => /500 mA เกิน 400 mA/.test(e.text)), "coils load the service supply too: " + errors(L.check(heavy)).map((e) => e.text));
  L.setExt24(heavy, true); assert(!errors(L.check(heavy)).length, "enough with a panel supply");
  const S7 = P.models.find((m) => /1214C DC\/DC\/DC/.test(m.name)), Q = fx(S7.id), q = Q.newDesign();
  add(Q, q, "valve", "dc");
  assert(q.jumpers["3L+"] === "@+24V" && q.jumpers["3M"] === "@0V" && !errors(Q.check(q)).length, JSON.stringify(q.jumpers));
  delete q.jumpers["3M"]; assert(errors(Q.check(q)).some((e) => /3M/.test(e.text)), "3M open");
});

t("changing the PLC keeps the devices and only the wires that are right on the new one", () => {
  const A = fx("fx5u-32mr-es"), a = A.newDesign();
  add(A, a, "prox", "npn"); add(A, a, "pilot"); add(A, a, "lamp_ac"); add(A, a, "tx010"); a.addons = ["4ad"];
  const keep = JSON.stringify(a);
  for (const m of P.models) {
    const L = fx(m.id), b = L.adopt(a), T = L.terminals(b);
    assert(b.model === m.id && b.devices.length === 4 && b.devices.every((x, i) => x.uid === a.devices[i].uid && x.x === a.devices[i].x), m.id + " lost a device");
    for (const x of b.devices) for (const pin of L.pinsOf(x)) if (x.wires[pin.n]) assert(L.connectVerdict(b, x, pin, x.wires[pin.n]).ok, `${m.id} ${x.key}.${pin.n} -> ${x.wires[pin.n]}`);
    for (const [k, to] of Object.entries(b.jumpers)) assert(T.has(k) && L.jumperVerdict(b, k, to).ok, `${m.id} ${k} -> ${to}`);
    assert(!b.addons.length || m.addons, m.id + " adapters");
  }
  assert(JSON.stringify(a) === keep, "the old design is not changed");
  const same = fx("fx5u-64mr-es").adopt(a);
  assert(JSON.stringify(same.devices.map((x) => x.wires)) === JSON.stringify(a.devices.map((x) => x.wires)), "same family: all wires kept");
});

t("sensors get the NPN / PNP type the inputs take; contacts and commons follow them on every PLC", () => {
  const A = fx("fx5u-32mr-es"), s = A.newDesign();
  for (const k of ["pb", "prox", "pilot"]) add(A, s, k);
  assert(s.devices[1].variant === "npn" && s.jumpers["S/S"] === "@+24V", "FX5U takes NPN");
  const logo = fx(P.models.find((m) => /LOGO! 12/.test(m.name)).id), d = logo.adopt(s);
  assert(d.devices[1].variant === "pnp" && s.devices[1].variant === "npn", "LOGO! reads PNP only: the type changes, the old design does not");
  assert(!d.devices[0].wires["14"], "the other side of a contact is open until its signal is wired");
  for (const x of d.devices) logo.autoWire(d, x);
  assert(!errors(logo.check(d)).length, JSON.stringify(errors(logo.check(d))));
  const m221 = fx(P.models.find((m) => /TM221C16R/.test(m.name)).id), e = m221.adopt(s);
  for (const x of e.devices) m221.autoWire(e, x);
  assert(e.devices[1].variant === "npn" && e.jumpers["COM IN"] === "@+24V" && !errors(m221.check(e)).length, "inputs of both polarities: the common goes where the sensors need it " + JSON.stringify(e.jumpers));
  assert(m221.newDevice(m221.newDesign(), "prox", 1).variant === "pnp" && m221.newDevice(e, "photo", 9).variant === "npn", "new sensor: the PLC's usual type, or the one the wired common takes");
  const uc = fx(P.models.find((m) => /FX5UC-32MT\/DSS$/.test(m.name)).id), f = uc.adopt(s);
  assert(f.jumpers.COM0 == null, "COM0 of the relay outputs is not the input common COM0 " + JSON.stringify(f.jumpers));
});

t("LAN: one cable per socket, the switch has its own sockets and goes to the PLC", () => {
  const L = fx("fx5u-32mr-es"), d = L.newDesign(), eth = (x) => x.wires[L.pinsOf(x).find((q) => q.k === "eth").n];
  const gw = add(L, d, "gw_wt32"), hmi = add(L, d, "hmi");
  const own = [...L.terminals(d).values()].find((t) => t.kind === "eth" && !t.dev).key;
  assert(eth(gw) === own && !eth(hmi), "the PLC has one socket: " + JSON.stringify([gw.wires, hmi.wires]));
  const twice = JSON.parse(JSON.stringify(d)); twice.devices[1].wires[L.pinsOf(hmi).find((q) => q.k === "eth").n] = own;
  assert(errors(L.check(twice)).some((e) => /มีสายเสียบอยู่แล้ว ใช้สวิตช์ LAN/.test(e.text)), "second cable in one socket");
  const sw = add(L, d, "sw_eth");
  assert(eth(sw) === own && eth(gw).startsWith(sw.uid + ":"), "the switch takes the PLC's socket and the gateway moves over: " + JSON.stringify([sw.wires, gw.wires]));
  L.autoWire(d, hmi);
  assert(eth(hmi).startsWith(sw.uid + ":") && eth(hmi) !== eth(gw), "each device in its own socket");
  assert(!errors(L.check(d)).filter((e) => !/ยังไม่ได้ต่อขา/.test(e.text)).length, JSON.stringify(errors(L.check(d))));
  const other = L.newDevice(d, "sw_eth", 9); d.devices.push(other);
  assert(!L.connectVerdict(d, other, L.pinsOf(other)[0], sw.uid + ":P3").ok, "a switch goes into the PLC, not into another switch");
  d.devices = d.devices.filter((x) => x !== sw && x !== other); L.prune(d);
  assert(!eth(gw) && !eth(hmi) && d.jumpers["24V"] === "@+24V", "without the switch its cables are gone, the others stay");
});

t("an open pin says why when no terminal can take it, and when all of them are in use", () => {
  const S = fx("fx5u-32mt-es"), s = S.newDesign(), lamp = add(S, s, "lamp_ac");
  assert(errors(S.check(s)).some((e) => e.uid === lamp.uid && /ทรานซิสเตอร์สั่งโหลดไฟ AC ไม่ได้/.test(e.text)), JSON.stringify(errors(S.check(s))));
  const Q = fx(P.models.find((m) => /LOGO! 12/.test(m.name)).id), q = Q.newDesign();
  for (let i = 0; i < 5; i++) add(Q, q, "pilot");
  assert(errors(Q.check(q)).some((e) => e.uid === "d5" && /เอาต์พุตดิจิทัลของ PLC ใช้ครบแล้ว/.test(e.text)), JSON.stringify(errors(Q.check(q))));
  const L = fx("fx5u-32mr-es"), d = L.newDesign(); add(L, d, "gw_wt32"); add(L, d, "hmi");
  assert(errors(L.check(d)).some((e) => e.uid === "d2" && /ใช้ครบแล้ว ใช้สวิตช์ LAN/.test(e.text)), JSON.stringify(errors(L.check(d))));
  const e = L.newDesign(); add(L, e, "pb"); L.setExt24(e, true); e.jumpers["S/S"] = "24V";
  assert(L.check(e).some((x) => x.level === "warn" && /ต่อ 0 V ของสองแหล่งเข้าด้วยกัน/.test(x.text)), "input common on the PLC's 24 V with a panel supply");
});

t("taking off an adapter removes only its wires; the PLC's own 24 V feeds the rails again", () => {
  const L = fx("fx5u-32mr-es"), d = L.newDesign(); d.addons = ["4ad"];
  const tx = add(L, d, "tx420"), prox = add(L, d, "prox", "npn");
  assert(Object.values(tx.wires).some((t) => t.startsWith("4ad1:")), JSON.stringify(tx.wires));
  const keep = JSON.stringify(prox.wires);
  d.addons = []; L.prune(d);
  assert(!Object.values(tx.wires).some((t) => t.startsWith("4ad1:")) && JSON.stringify(prox.wires) === keep, JSON.stringify([tx.wires, prox.wires]));
  L.setExt24(d, true); assert(!d.jumpers["24V"] && !d.jumpers["0V"], "panel supply");
  L.setExt24(d, false);
  assert(d.jumpers["24V"] === "@+24V" && d.jumpers["0V"] === "@0V" && !errors(L.check(d)).some((e) => /ราง/.test(e.text)), "fed by the PLC again: " + JSON.stringify(d.jumpers));
  const none = L.newDesign(); L.setExt24(none, true); L.setExt24(none, false);
  assert(!Object.keys(none.jumpers).length, "an empty design gets no wires");
});

t("a module the PLC has no terminal for is said once, with the adapter that adds it", () => {
  for (const M of P.models) {
    const L = fx(M.id), d = L.newDesign(), kinds = new Set(M.pins.map((p) => p.kind));
    const vfd = add(L, d, "vfd_rtu");
    const lines = errors(L.check(d)).filter((e) => e.uid === vfd.uid && /ไม่มี/.test(e.text));
    assert(kinds.has("rs") ? !lines.length : lines.length === 1, `${M.id}: ${lines.map((e) => e.text)}`);
  }
});

console.log(`\nhw_rules: ${passed} passed`);
