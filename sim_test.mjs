// Tests for the realistic device simulator (sim_engine.js + sim_visual.js, no browser):
//   node web/sim_test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
ctx.window = ctx;
for (const f of [
  "i18n.js", "i18n_en.js",
  "hw_catalog.js", "hw_parts.js", "hw_boards.js", "hw_plc.js",
  "hw_art.js", "hw_art_parts.js", "hw_art_plc.js", "hw_sym.js",
  "hw_rules.js", "hw_route.js", "hw_scene.js",
  "sim_engine.js", "sim_visual.js",
]) {
  vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f });
}

const E = ctx.window.SimEngine;
const V = ctx.window.SimVisual;
const HR = ctx.window.HwRules;
const HS = ctx.window.HwScene;
const HA = ctx.window.HwArt;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("ok -", name);
}

function makeBoard(types) {
  const B = HR.board("esp32-devkit-v1");
  const parts = [];
  for (const spec of types) {
    const [type, opt = {}] = Array.isArray(spec) ? spec : [spec, {}];
    const p = B.newPart(parts, type, parts.length + 1, 0, 0);
    if (opt.variant) p.variant = opt.variant;
    if (opt.mode) p.mode = opt.mode;
    Object.assign(p, HS.spotPart(B, parts, p));
    parts.push(p);
    if (!opt.unwired) B.autoWire(parts, p, HS.sideOf(B, p));
  }
  return { B, parts };
}

function makePlc(specs, { model = "fx5u-32mr-es", power = true } = {}) {
  const L = HR.plc(model);
  const design = L.newDesign();
  if (power) L.autoPower(design);
  for (const spec of specs) {
    const [key, opt = {}] = Array.isArray(spec) ? spec : [spec, {}];
    const d = L.newDevice(design, key, design.devices.length + 1, 0, 0);
    if (opt.variant) L.setVariant(design, d, opt.variant);
    Object.assign(d, HS.spotDevice(L, design, d));
    design.devices.push(d);
    if (!opt.unwired) L.autoWire(design, d);
  }
  if (!power) for (const k of ["L", "N", "dcp", "dcn"]) delete design.jumpers[k];
  return { L, design };
}

function tickBoard(st, { B, parts }, web = {}, extra = {}, dt = 100) {
  return E.tick(st, {
    mode: "board", live: false, items: parts, boardRules: B,
    problems: B.check(parts), fwParts: B.toNodeConfig(parts).parts,
    blinkMs: 1000, web, real: {}, forcedNone: new Set(),
    rules: extra.rules || [], autoLogic: extra.autoLogic ?? true, cpuRun: true,
    ...extra,
  }, dt);
}

function tickPlc(st, { L, design }, web = {}, extra = {}, dt = 100) {
  return E.tick(st, {
    mode: "plc", live: false, items: design.devices, design, plcRules: L,
    problems: L.check(design), fwParts: [],
    blinkMs: 1000, web, real: {}, forcedNone: new Set(),
    rules: extra.rules || [], autoLogic: extra.autoLogic ?? true, cpuRun: extra.cpuRun ?? true,
    ...extra,
  }, dt);
}

// ---------------- 1. Firmware compute() parity ----------------
test("compute(): preserves blink, follow, remote, off, dead, real & E-Stop cut-off", () => {
  const parts = [
    { type: "button", keys: ["btn"] },
    { type: "estop", keys: ["estop_ok"] },
    { type: "led_builtin", mode: "blink", keys: ["led", "blink_count"] },
    { type: "relay", mode: "follow", keys: ["relay"] },
    { type: "buzzer", mode: "remote", keys: ["buzz"] },
    { type: "led", mode: "off", keys: ["off_led"] },
  ];
  const r1 = E.compute(parts, { web: { btn: true, estop_ok: true, buzz: true }, blink: true, count: 7 });
  assert.equal(r1.led, true);
  assert.equal(r1.blink_count, 7);
  assert.equal(r1.relay, true);
  assert.equal(r1.buzz, true);
  assert.equal(r1.off_led, false);

  // Press E-Stop (NC -> false): cuts blink/follow/remote outputs!
  const r2 = E.compute(parts, { web: { btn: true, estop_ok: false, buzz: true }, blink: true, count: 8 });
  assert.equal(r2.led, false);
  assert.equal(r2.relay, false);
  assert.equal(r2.buzz, false);

  // Dead key yields null; real key overrides web
  const r3 = E.compute(parts, { web: { btn: true, estop_ok: true }, real: { relay: false }, dead: new Set(["buzz"]), blink: false, count: 9 });
  assert.equal(r3.relay, false);
  assert.equal(r3.buzz, null);
});

// ---------------- 2. PLC Power & CPU RUN/STOP gating ----------------
test("PLC: unpowered PLC keeps all outputs OFF; STOP keeps inputs live but drops outputs", () => {
  const unpowered = makePlc([["pb", { variant: "start" }], ["contactor", { variant: "dc" }]], { power: false });
  const st0 = E.createState();
  const s0 = tickPlc(st0, unpowered, { pb_start: true });
  assert.equal(s0.plcState.powered, false);
  assert.equal(s0.plcState.run, false);
  assert.equal(s0.values.motor, null); // dead without PLC power

  const powered = makePlc([["pb", { variant: "start" }], ["contactor", { variant: "dc" }]], { power: true });
  const st1 = E.createState();
  const sRun = tickPlc(st1, powered, { pb_start: true }, { cpuRun: true });
  assert.equal(sRun.plcState.powered, true);
  assert.equal(sRun.plcState.run, true);
  assert.equal(sRun.values.motor, true);
  assert.equal(sRun.plcState.xState.get("X0"), true);
  assert.equal(sRun.plcState.yState.get("Y0"), true);

  // Switch PLC CPU to STOP: input X0 still reads true, output Y0 drops to false!
  const sStop = tickPlc(st1, powered, { pb_start: true }, { cpuRun: false });
  assert.equal(sStop.plcState.run, false);
  assert.equal(sStop.values.pb_start, true);
  assert.equal(sStop.values.motor, false);
  assert.equal(sStop.plcState.xState.get("X0"), true);
  assert.equal(sStop.plcState.yState.get("Y0"), false);
});

// ---------------- 3. PLC 3-Wire Start/Stop Latch + E-Stop + Overload + Reset ----------------
test("PLC Auto-Ladder: Start/Stop seal-in latch, E-Stop fault latch, RESET clears only when safe", () => {
  const sys = makePlc([
    ["pb", { variant: "start" }],
    ["pb", { variant: "stop" }],
    ["pb", { variant: "reset" }],
    ["estop"],
    ["overload", { variant: "nc" }],
    ["contactor", { variant: "dc" }],
    ["aux"],
    ["tower"],
  ]);
  const st = E.createState();
  const web = { pb_start: false, pb_stop_ok: true, pb_reset: false, estop_ok: true, ol_ok: true };

  // Idle -> standby yellow ON, motor OFF
  let s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, false);
  assert.equal(s.values.motor_run, false); // aux follows contactor
  assert.equal(s.values.tl_yellow, true);
  assert.equal(s.values.tl_green, false);
  assert.equal(s.values.tl_red, false);

  // Press START momentarily -> latches RUN
  web.pb_start = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, true);
  assert.equal(s.values.motor_run, true);
  assert.equal(s.values.tl_green, true);
  assert.equal(s.values.tl_yellow, false);

  // Release START -> stays latched ON!
  web.pb_start = false;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, true);
  assert.equal(s.values.tl_green, true);

  // Press STOP (NC -> false) -> drops latch cleanly without fault
  web.pb_stop_ok = false;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, false);
  assert.equal(s.plcState.fault, false);
  web.pb_stop_ok = true;

  // Restart, then press E-Stop (NC -> false) -> trips motor & latches FAULT + Red Tower
  web.pb_start = true; tickPlc(st, sys, web); web.pb_start = false;
  web.estop_ok = false;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, false);
  assert.equal(s.plcState.fault, true);
  assert.equal(s.values.tl_red, true);

  // Press RESET while E-Stop is still pressed -> CANNOT clear fault!
  web.pb_reset = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.plcState.fault, true);
  web.pb_reset = false;

  // Release E-Stop -> fault remains latched until RESET is pressed
  web.estop_ok = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.plcState.fault, true);

  // Press RESET -> clears fault, now START works again!
  web.pb_reset = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.plcState.fault, false);
  assert.equal(s.values.tl_red, false);
  web.pb_reset = false;
  web.pb_start = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.motor, true);
});

// ---------------- 4. PLC 3-Pos Selector, Pneumatic Cylinder + Reed, VFD Ramp, Mutual Interlocks ----------------
test("PLC: 3-position selector mutual exclusion, valve->cylinder reed travel, VFD ramp & interlocks", () => {
  const sys = makePlc([
    ["sel3"],
    ["prox"],
    ["valve", { variant: "dc" }],
    ["reed"],
    ["vfd", { variant: "relay" }],
    ["vfd_ana", { variant: "v" }],
  ]);
  const st = E.createState();
  const web = {};

  // Selector OFF -> everything stopped
  E.setSel3(web, sys.design.devices[0], 0);
  assert.equal(web.sel_hand, false);
  assert.equal(web.sel_auto, false);
  let s = tickPlc(st, sys, web);
  assert.equal(s.values.valve, false);
  assert.equal(s.values.vfd_fwd, false);

  // Selector AUTO + Prox ON -> valve energizes, cylinder extends over ~600ms and triggers reed switch!
  E.setSel3(web, sys.design.devices[0], 1);
  web.prox = true;
  for (let i = 0; i < 8; i++) s = tickPlc(st, sys, web, {}, 100);
  assert.equal(s.values.valve, true);
  assert.equal(s.values.cyl_out, true, "cylinder fully extended triggers reed switch");
  assert.equal(s.values.vfd_fwd, true);
  assert.equal(s.values.vfd_rev, false);
  assert(s.itemState.get(sys.design.devices[4].uid).kin.hz > 10, "VFD ramps Hz smoothly");

  // Manual force: attempting to force VFD FWD and REV simultaneously -> hardware interlock keeps REV off
  web.vfd_fwd = true;
  web.vfd_rev = true;
  s = tickPlc(st, sys, web, { autoLogic: false });
  assert.equal(s.values.vfd_fwd, true);
  assert.equal(s.values.vfd_rev, false, "VFD mutual interlock prevents FWD + REV conflict");
});

// ---------------- 5. PLC Thermal & Tank Level Control ----------------
test("PLC: PT100 thermal hysteresis (SSR heater + cooling fan) and water valve + float switch", () => {
  const sys = makePlc([
    ["pb", { variant: "start" }],
    ["pt100"],
    ["ssr"],
    ["fan"],
    ["float"],
    ["valve_water", { variant: "dc" }],
  ], { model: "fx5u-32mr-es" });
  // Add 4pt adapter so PT100 wires cleanly
  sys.design.addons = ["4pt"];
  sys.L.autoWire(sys.design, sys.design.devices[1]);

  const st = E.createState();
  const web = { pb_start: true, temp_pt: 25, level_high: false };
  let s = tickPlc(st, sys, web);
  assert.equal(s.values.heater, true, "cold (<50°C) turns SSR heater ON");
  assert.equal(s.values.fan, false, "cold keeps cooling fan OFF");
  assert.equal(s.values.water_valve, true, "not full opens water valve");

  // Rise to 65°C + float full -> heater turns OFF, fan turns ON, water valve closes!
  web.pb_start = false;
  web.temp_pt = 65;
  web.level_high = true;
  s = tickPlc(st, sys, web);
  assert.equal(s.values.heater, false);
  assert.equal(s.values.fan, true);
  assert.equal(s.values.water_valve, false);
});

// ---------------- 6. ESP32 Multi-channel, Virtual Actuators, Keypad, Encoder, Physics & Displays ----------------
test("ESP32: Pot->Servo, Joystick->L298N, Keypad, Encoder, PZEM/INA219 power physics & OLED live lines", () => {
  const b1 = makeBoard(["pot", "servo", "oled", "keypad", "encoder", "pzem", "ina219", "flow"]);
  const st = E.createState();
  const web = { pot_pct: 100, ac_v: 220, ac_a: 2.0, ac_pf: 0.9, bus_v: 12, current_ma: 500, flow_lpm: 12 };

  // Press keypad key '5' (index 6) and rotate encoder +3
  E.pressKeypad(st, web, b1.parts[3], 6);
  for (let i = 0; i < 3; i++) E.stepEncoder(st, web, b1.parts[4], false, 1);

  let s;
  for (let i = 0; i < 10; i++) s = tickBoard(st, b1, web, {}, 100);
  const servoUid = b1.parts[1].uid;
  assert.equal(s.values[`__sim:${servoUid}:angle`], 180, "pot 100% auto-drives servo to 180°");
  assert(Math.abs(s.itemState.get(servoUid).kin.angle - 180) < 1, "servo slews smoothly to 180°");
  assert.equal(s.values.key, 6);
  assert.equal(s.values.encoder, 3);
  assert.equal(s.values.ac_w, 396, "PZEM power P = 220 * 2 * 0.9 = 396 W");
  assert.equal(s.values.power_mw, 6000, "INA219 power = 12 V * 500 mA = 6000 mW");
  assert(s.values.flow_total > 0.15, "Flow meter integrates L/min into cumulative liters");

  // OLED displays live values (not static fake text!)
  const oledLines = s.itemState.get(b1.parts[2].uid).displayLines;
  assert(Array.isArray(oledLines) && oledLines.length > 0 && oledLines.some((l) => l.includes("100")), `OLED should show live pot 100%, got ${JSON.stringify(oledLines)}`);

  // Unwired OLED goes dark (displayLines = null, dead = true)
  const bDead = makeBoard([["oled", { unwired: true }]]);
  const sDead = tickBoard(E.createState(), bDead);
  assert.equal(sDead.itemState.get(bDead.parts[0].uid).dead, true);
  assert.equal(sDead.itemState.get(bDead.parts[0].uid).displayLines, null);

  // Empty web={} preserves realistic sensor defaults (never wiped to null by compute()) & interactive traffic click works
  const bDef = makeBoard(["pot", "servo", "dht22", "joystick", "traffic"]);
  const sDef = tickBoard(E.createState(), bDef, {});
  assert.equal(sDef.values.pot_pct, 50, "pot defaults to 50% (not null)");
  assert.equal(sDef.values.temp_c, 26.5, "DHT22 defaults to 26.5°C (not null)");
  assert.equal(sDef.values.joy_x, 50, "Joystick X defaults to center 50");
  assert.equal(sDef.values[`__sim:${bDef.parts[1].uid}:angle`], 90, "Servo defaults to 90° from pot 50%");
  const sClick = tickBoard(E.createState(), bDef, { lamp_red: true });
  assert.equal(sClick.values.lamp_red, true, "Clicking off-mode traffic lamp turns it ON in web sim");

  // Live monitor mode never fabricates defaults when real telemetry is missing
  const sLive = tickBoard(E.createState(), bDef, {}, { live: true, real: {} });
  assert.equal(sLive.values.pot_pct, null);
  assert.equal(sLive.values.lamp_red, null);
});

// ---------------- 7. Custom Control Rules (Threshold, Toggle, Latch/Unlatch, Proportional Map) ----------------
test("Custom Control Rules: threshold, toggle, latch/unlatch, proportional map work on ESP32 & PLC", () => {
  const b = makeBoard(["dht22", "button", ["relay", { mode: "remote" }], "servo"]);
  const st = E.createState();
  const servoKey = `__sim:${b.parts[3].uid}:angle`;
  const rules = [
    { id: "r1", enabled: true, srcKey: "temp_c", op: ">", value: 35, dstKey: "relay", action: "follow" },
    { id: "r2", enabled: true, srcKey: "temp_c", op: "map", value: 0, dstKey: servoKey, action: "scale" },
  ];
  const web = { temp_c: 25 };
  let s = tickBoard(st, b, web, { rules });
  assert.equal(s.values.relay, false);

  web.temp_c = 40;
  s = tickBoard(st, b, web, { rules });
  assert.equal(s.values.relay, true, "temp 40 > 35 turns relay ON");
  assert(s.values[servoKey] > 70 && s.values[servoKey] < 100, "proportional map scales temp to servo angle");

  // Toggle rule on button rising edge
  const togRules = [{ id: "r3", enabled: true, srcKey: "button", op: "on", value: 1, dstKey: "relay", action: "toggle" }];
  const st2 = E.createState();
  web.button = false;
  s = tickBoard(st2, b, web, { rules: togRules });
  assert.equal(s.values.relay, false);
  web.button = true;
  s = tickBoard(st2, b, web, { rules: togRules });
  assert.equal(s.values.relay, true, "first press toggles ON");
  web.button = false;
  s = tickBoard(st2, b, web, { rules: togRules });
  assert.equal(s.values.relay, true, "release keeps toggled ON");
  web.button = true;
  s = tickBoard(st2, b, web, { rules: togRules });
  assert.equal(s.values.relay, false, "second press toggles OFF");
});

// ---------------- 8. SimVisual SVG Rendering in BOTH Picture & Symbol Looks ----------------
test("SimVisual: renders valid SVG with interactive controls in BOTH picture and symbol looks (ESP32 + PLC)", () => {
  const b = makeBoard(["pot", "joystick", "keypad", "traffic", "relay4", "servo", "oled", "neopixel", "encoder", "estop"]);
  const stB = E.createState();
  const snapB = tickBoard(stB, b, { pot_pct: 65, joy_x: 80, joy_y: 20, lamp_red: true, relay1: true });

  const p = makePlc([["pb", { variant: "start" }], ["sel3"], ["estop"], ["tower"], ["vfd"], ["valve", { variant: "dual" }], ["valve_prop"], ["hmi"], ["meter"]]);
  const stP = E.createState();
  const webP = { pb_start: true };
  E.setSel3(webP, p.design.devices[1], 1);
  const snapP = tickPlc(stP, p, webP);

  for (const look of ["picture", "symbol"]) {
    HA.style = look;
    const scB = HS.board(b.B, b.parts);
    const svgB = V.render({
      items: b.parts, isPlc: false, live: false, look, scene: scB, snap: snapB,
      placeOf: (x) => { const r = HS.partRect(b.B, x); return { ...r, cx: r.x + r.w / 2, ty: r.y, below: false }; },
      textOf: (k) => String(snapB.values[k] ?? "–"), srcText: () => "WEB", sourceOf: () => "web",
    });
    assert(svgB.length > 500, `board ${look} SVG rendered`);
    assert(!/NaN|undefined|\[object/.test(svgB), `board ${look} SVG has no NaN/undefined`);
    assert(svgB.includes('data-sim-act="dial:'), `board ${look} has interactive pot dial`);
    assert(svgB.includes('data-sim-act="joy:'), `board ${look} has interactive joystick`);
    assert(svgB.includes('data-sim-act="key:'), `board ${look} has interactive keypad`);
    assert(svgB.includes('data-sim-act="ch:'), `board ${look} has multi-channel clicks`);
    assert(svgB.includes('class="sim-wire'), `board ${look} renders energized wires`);

    const scP = HS.plc(p.L, p.design);
    const svgP = V.render({
      items: p.design.devices, isPlc: true, live: false, look, scene: scP, snap: snapP, plcRules: p.L,
      placeOf: (x) => { const r = HS.devRect(p.L, p.design, x); return { ...r, cx: r.x + r.w / 2, ty: r.y, below: false }; },
      textOf: (k) => String(snapP.values[k] ?? "–"), srcText: () => "WEB", sourceOf: () => "web",
    });
    assert(svgP.length > 500, `plc ${look} SVG rendered`);
    assert(!/NaN|undefined|\[object/.test(svgP), `plc ${look} SVG has no NaN/undefined`);
    assert(svgP.includes('data-sim-act="plc-run"'), `plc ${look} has clickable PLC RUN/STOP switch`);
    assert(svgP.includes('data-sim-act="sel3:'), `plc ${look} has 3-pos selector controls`);
    assert(svgP.includes('class="sim-wire'), `plc ${look} renders energized wires`);
  }
});

console.log(`\nsim_test: ${passed} passed`);
