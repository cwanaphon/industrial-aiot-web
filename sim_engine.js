/* Pure device simulation, control logic, and electrical physics engine (no DOM).
 * Used by web/sim.js in the browser and verified directly in Node.js (web/sim_test.mjs).
 *
 * Covers:
 *   - All 98 MCU/ESP32 catalog parts (outputs, switches, detectors, analog/digital sensors, motors, displays, comms, PSUs)
 *   - All 47 PLC 24 V field devices (pushbuttons, selectors, E-Stop, overload, safety relay, sensors, valves, drives, meters, HMI)
 *   - Power & wiring fault gating (PLC AC/DC supply, 24 V rails, CPU RUN/STOP switch, per-device wiring errors)
 *   - Industrial PLC Auto-Ladder (3-wire Start/Stop seal-in latch, E-Stop/Overload/Curtain/Safety interlocks, Fault latch + Reset,
 *     HAND/OFF/AUTO selector modes, sensor-driven actuators, thermal/level control, dual-coil & FWD/REV mutual interlocks,
 *     contactor auxiliary contact feedback, pneumatic cylinder travel -> reed switch, pilot lamps & tower light status)
 *   - ESP32 firmware-compatible compute() (blink, follow, off, remote) extended to all digital inputs/outputs + E-Stop interlock
 *   - User-editable Custom Control Rules (Input/Sensor -> Output/Actuator) for both PLC and ESP32
 *   - Smooth actuator kinematics & sensor physics (VFD Hz accel/decel ramp, servo slew, proportional valve travel, cylinder travel,
 *     rotor spin angle, PIR/radar hold timer, flow/rain/energy cumulative integration, electrical P = V * I * PF)
 *
 * Safety invariant: purely in-memory computation; never performs network I/O, DB writes, or real PLC writes.
 */
(() => {
  "use strict";
  const bit = (v) => v === true || v === 1;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v, fallback = 0) => { if (v === null || v === undefined || v === "") return fallback; const n = Number(v); return Number.isFinite(n) ? n : fallback; };
  const round = (v, d = 1) => { const f = 10 ** d; return Math.round(v * f) / f; };

  // Firmware output & input sets (preserving AiotNode parity while covering all catalog switch/output types)
  const FW_OUT = new Set(["led_builtin", "led", "relay", "buzzer"]);
  const FW_IN = new Set(["button", "pir"]);
  const BOARD_OUT_TYPES = new Set(["led_builtin", "led", "relay", "relay2", "relay4", "relay8", "ssr", "mosfet", "buzzer", "traffic", "rgb_led"]);
  const BOARD_ACT_TYPES = new Set(["servo", "stepper", "l298n", "a4988", "neopixel"]);
  const BOARD_DISP_TYPES = new Set(["oled", "lcd1602", "lcd2004", "tft", "epaper", "tm1637"]);
  const BOARD_IN_BOOL = new Set(["button", "pir", "toggle", "reed", "limit", "estop", "radar", "ir_obs", "line", "touch", "vibration", "hall", "flame", "float_sw"]);
  const BOARD_HOLD = new Set(["button", "touch"]);
  const BOARD_PULSE_HOLD_MS = { pir: 3000, radar: 2500, vibration: 1500 };

  const PLC_DISP_TYPES = new Set(["hmi", "meter", "tempctl", "vfd", "vfd_ana", "vfd_rtu", "servodrv", "fiber", "pulse_meter"]);
  const PLC_HOLD = new Set(["pb", "foot"]);

  const UNITS = {
    "%": [0, 100], "%RH": [0, 100], "°C": [-20, 120], hPa: [900, 1100], lx: [0, 2000], ppm: [0, 5000], ppb: [0, 2000],
    "µg/m³": [0, 500], A: [0, 30], mA: [0, 3200], V: [0, 250], W: [0, 5000], mW: [0, 20000], kWh: [0, 1000],
    Hz: [0, 65], MPa: [0, 1.6], bar: [0, 10], g: [-2, 2], "°": [0, 180],
    "ซม.": [0, 400], "มม.": [0, 2000], "กก.": [0, 100], "กม./ชม.": [0, 120], "ลิตร/นาที": [0, 60], "ลิตร": [0, 1000], "มม./นาที": [0, 20],
  };
  for (const [th, en] of [["ซม.", "cm"], ["มม.", "mm"], ["กก.", "kg"], ["กม./ชม.", "km/h"], ["ลิตร/นาที", "L/min"], ["ลิตร", "L"], ["มม./นาที", "mm/min"]]) UNITS[en] = UNITS[th];
  const KEYS = {
    ph: [0, 14], ac_pf: [0, 1], uv_index: [0, 12], lat: [-90, 90], lon: [-180, 180],
    adc0_v: [0, 5], adc1_v: [0, 5], adc2_v: [0, 5], adc3_v: [0, 5], bus_v: [0, 26],
    vfd_speed: [0, 50], valve_pos: [0, 100], ac_hz: [45, 65], ac_v: [0, 260], ac_a: [0, 100],
    encoder: [-1000, 1000], key: [0, 16], ir_code: [0, 255], gesture: [0, 6],
  };
  const DEFAULTS = {
    temp_c: 26.5, air_temp_c: 26.5, water_temp_c: 25.0, ambient_temp_c: 26.0, object_temp_c: 31.2,
    tc_temp_c: 45.0, rtd_temp_c: 28.0, temp_pt: 28.0, temp_tc: 45.0,
    humid_pct: 58, air_humid_pct: 58, pressure_hpa: 1013.2, pressure: 4.5, pressure_mpa: 0.45,
    lux: 450, light_pct: 62, soil_pct: 48, co2_ppm: 520, eco2_ppm: 520, tvoc_ppb: 120, voc_index: 100,
    pm1: 8, pm25: 14, pm10: 22, gas_pct: 8, distance_cm: 85, level_cm: 120, distance_mm: 420,
    weight_kg: 1.25, accel_x: 0, accel_y: 0, accel_z: 1.0, vib_rms: 0.04,
    lat: 13.7563, lon: 100.5018, speed_kmh: 0, current_a: 0.5, ac_current_a: 1.2, ac_voltage_v: 228,
    ac_v: 228, ac_a: 1.2, ac_w: 260, ac_kwh: 12.4, ac_hz: 50.0, ac_pf: 0.95,
    bus_v: 12.0, current_ma: 240, power_mw: 2880, loop_pct: 50,
    flow_lpm: 0, flow_total: 0, rain_rate: 0, rain_mm: 0, rain_pct: 0, level_pct: 45,
    ph: 7.0, tds_ppm: 180, turbidity_pct: 12, pot_pct: 50, joy_x: 50, joy_y: 50,
    encoder: 0, key: 0, ir_code: 0, sound_pct: 22, uv_index: 2.5, gas_kohm: 85,
    vfd_speed: 25, valve_pos: 50,
  };
  const KEYPAD_LABELS = ["", "1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"];

  /** Standard range for a tag or virtual channel */
  function rangeOf(t, limitOf) {
    if (Array.isArray(t?.range) && t.range.length === 2) return [Number(t.range[0]), Number(t.range[1])];
    const [a, b] = KEYS[t?.key] || UNITS[t?.unit] || [0, 100];
    const hi = limitOf ? Number(limitOf(t, "hi") ?? b) : b;
    const lo = limitOf ? Number(limitOf(t, "lo") ?? a) : a;
    return [Math.min(a, lo), Math.max(b, hi)];
  }

  /** Realistic default initial value for a tag */
  function defaultValueFor(t, { nc = false, range = [0, 100], out = false } = {}) {
    if (t.type === "bool") return out ? false : !!nc;
    if (t.key in DEFAULTS) return DEFAULTS[t.key];
    // Strip numeric suffix like temp_c2 -> temp_c
    const base = String(t.key || "").replace(/\d+$/, "");
    if (base in DEFAULTS) return DEFAULTS[base];
    if (t.unit === "°C") return 26.5;
    if (out) return range[0];
    return round((range[0] + range[1]) / 2, t.decimals ?? 1);
  }

  /** Virtual simulation channels for tagless actuators (servo, stepper, l298n, a4988, neopixel) */
  function virtualTagsOf(p, isPlc) {
    if (isPlc) return [];
    const uid = p.uid;
    if (p.type === "servo") return [
      { key: `__sim:${uid}:angle`, name: $t("มุมเซอร์โว"), type: "float", unit: "°", decimals: 0, range: [0, 180], out: true, virtual: true, prop: "angle", def: 90 },
    ];
    if (p.type === "l298n") return [
      { key: `__sim:${uid}:speedA`, name: $t("มอเตอร์ A"), type: "float", unit: "%", decimals: 0, range: [-100, 100], out: true, virtual: true, prop: "speedA", def: 0 },
      { key: `__sim:${uid}:speedB`, name: $t("มอเตอร์ B"), type: "float", unit: "%", decimals: 0, range: [-100, 100], out: true, virtual: true, prop: "speedB", def: 0 },
    ];
    if (p.type === "stepper" || p.type === "a4988") return [
      { key: `__sim:${uid}:run`, name: $t("เดินสเต็ปเปอร์"), type: "bool", out: true, virtual: true, prop: "run", def: false },
      { key: `__sim:${uid}:speed`, name: $t("ความเร็วสเต็ป"), type: "float", unit: "%", decimals: 0, range: [-100, 100], out: true, virtual: true, prop: "speed", def: 50 },
    ];
    if (p.type === "neopixel") return [
      { key: `__sim:${uid}:on`, name: $t("เปิดแถบไฟ WS2812B"), type: "bool", out: true, virtual: true, prop: "on", def: false },
      { key: `__sim:${uid}:hue`, name: $t("สี WS2812B"), type: "float", unit: "°", decimals: 0, range: [0, 360], out: true, virtual: true, prop: "hue", def: 210 },
    ];
    return [];
  }

  /** Firmware-compatible single-pass calculation (keeps existing window.Sim.compute contract intact) */
  function compute(parts, { web = {}, real = {}, dead = new Set(), blink = false, count = 0 } = {}) {
    const out = {};
    const of = (key, v) => { out[key] = key in real ? real[key] : dead.has(key) ? null : v; };
    const isOut = (p) => FW_OUT.has(p.type);
    const isIn = (p) => FW_IN.has(p.type) || BOARD_IN_BOOL.has(p.type);
    for (const p of parts) {
      if (!isOut(p)) for (const key of p.keys || []) of(key, web[key] ?? (isIn(p) ? false : null));
    }
    // Prefer non-estop digital input for follow; if estop is present and tripped (false), cut follow outputs
    const estopPart = parts.find((p) => p.type === "estop" || p.view?.src?.type === "estop");
    const estopTripped = estopPart && estopPart.keys?.[0] ? !bit(out[estopPart.keys[0]]) && out[estopPart.keys[0]] !== null : false;
    const first = parts.find((p) => isIn(p) && p !== estopPart) || estopPart;
    const follow = first ? out[first.keys?.[0]] : false;
    for (const p of parts) {
      if (!isOut(p)) continue;
      const [key, counter] = p.keys || [];
      if (!key) continue;
      let v = p.mode === "blink" ? blink : p.mode === "follow" ? bit(follow) : p.mode === "remote" ? bit(web[key]) : false;
      if (estopTripped && p.mode !== "off") v = false;
      of(key, v);
      if (counter) of(counter, count);
    }
    return out;
  }

  /** Create persistent dynamic simulation memory across ticks */
  function createState() {
    return {
      elapsedMs: 0,
      blinkMsAcc: 0,
      blink: false,
      count: 0,
      faultBlink: false,
      plcRunLatch: false,
      plcFaultLatch: false,
      prevInputs: {},      // for rising-edge detection in rules & latches
      ruleLatches: {},     // for toggle/latch custom rules
      kin: {},             // per-uid smooth kinematics: { angle, hz, pos, cyl, rotor, steps, auxDelay }
      holdUntil: {},       // per-key auto-release timestamp for pulse sensors (pir, radar, vibration)
      keypadFlash: {},     // uid -> { key, until }
      encPulse: {},        // uid -> { phase, until }
    };
  }

  /** Normalize PLC address like X000 -> X0 */
  const normAddr = (a) => String(a || "").toUpperCase().replace(/^([A-Z]+)0+(?=\d)/, "$1");

  /** Check whether PLC main power supply terminals are properly wired */
  function checkPlcPower(plcRules, design, problems) {
    if (!plcRules || !design) return { powered: false, rail24: false, why: $t("ไม่มีข้อมูล PLC") };
    const M = plcRules.model;
    const req = M.pins.filter((p) => (M.supply === "dc" ? ["dcp", "dcn"] : ["L", "N"]).includes(p.kind));
    const missing = req.filter((p) => {
      const target = design.jumpers?.[p.key];
      if (!target) return true;
      const v = plcRules.pot(design, target);
      return !v || (p.kind === "L" && v !== "L") || (p.kind === "N" && v !== "N") || (p.kind === "dcp" && v !== "+24") || (p.kind === "dcn" && v !== "0V");
    });
    const powered = req.length === 0 || missing.length === 0;
    const ext = plcRules.external(design);
    const has24RailErr = (problems || []).some((x) => x.level === "error" && !x.uid && /24 V|0 V/.test(x.text || ""));
    const rail24 = powered && (!has24RailErr || ext);
    return {
      powered,
      rail24,
      why: powered ? "" : $t`ยังไม่ได้ต่อไฟเลี้ยง PLC (${missing.map((p) => p.name).join(", ")})`,
    };
  }

  /** Evaluate one custom control rule against current values */
  function evalRuleCond(rule, values, prev) {
    if (!rule || rule.enabled === false || !rule.srcKey || !rule.dstKey) return { match: false, srcVal: null };
    const v = values[rule.srcKey];
    if (v === null || v === undefined) return { match: false, srcVal: null };
    const op = rule.op || "on";
    const cmp = Number(rule.value);
    if (op === "on") return { match: bit(v), srcVal: v };
    if (op === "off") return { match: !bit(v), srcVal: v };
    if (op === "rise") return { match: bit(v) && !bit(prev[rule.srcKey]), srcVal: v };
    if (op === "map") return { match: Number.isFinite(Number(v)), srcVal: Number(v) };
    const nv = Number(v);
    if (!Number.isFinite(nv) || !Number.isFinite(cmp)) return { match: false, srcVal: v };
    if (op === ">") return { match: nv > cmp, srcVal: nv };
    if (op === ">=") return { match: nv >= cmp, srcVal: nv };
    if (op === "<") return { match: nv < cmp, srcVal: nv };
    if (op === "<=") return { match: nv <= cmp, srcVal: nv };
    if (op === "==") return { match: Math.abs(nv - cmp) < 1e-6, srcVal: nv };
    if (op === "!=") return { match: Math.abs(nv - cmp) >= 1e-6, srcVal: nv };
    return { match: false, srcVal: v };
  }

  /** Apply all user custom rules on top of computed outputs */
  function applyCustomRules(state, rules, values, meta, dead, real, outMeta) {
    const fired = [];
    for (const r of rules || []) {
      if (!r || r.enabled === false || !r.srcKey || !r.dstKey) continue;
      if (!meta.has(r.dstKey) || dead.has(r.dstKey) || (r.dstKey in real)) continue;
      const dst = meta.get(r.dstKey);
      const src = meta.get(r.srcKey);
      const { match, srcVal } = evalRuleCond(r, values, state.prevInputs);
      const act = r.action || "follow";
      let active = match;
      if (dst.tag.type === "bool") {
        if (act === "follow") { values[r.dstKey] = match; }
        else if (act === "invert") { values[r.dstKey] = !match; active = !match; }
        else if (act === "on") { if (match) values[r.dstKey] = true; }
        else if (act === "off") { if (match) values[r.dstKey] = false; }
        else if (act === "toggle") {
          const prevKey = `__rtog:${r.id}`;
          const prevM = !!state.ruleLatches[prevKey + ":p"];
          if (match && !prevM) state.ruleLatches[prevKey] = !state.ruleLatches[prevKey];
          state.ruleLatches[prevKey + ":p"] = match;
          values[r.dstKey] = !!state.ruleLatches[prevKey];
          active = !!state.ruleLatches[prevKey];
        } else if (act === "latch") {
          if (match) state.ruleLatches[`__rl:${r.dstKey}`] = true;
          if (state.ruleLatches[`__rl:${r.dstKey}`]) values[r.dstKey] = true;
          active = !!state.ruleLatches[`__rl:${r.dstKey}`];
        } else if (act === "unlatch") {
          if (match) { state.ruleLatches[`__rl:${r.dstKey}`] = false; values[r.dstKey] = false; }
        }
      } else {
        // Numeric actuator target (servo angle, VFD Hz, proportional valve %, L298N speed, NeoPixel hue)
        const [dLo, dHi] = dst.range || [0, 100];
        if (r.op === "map" || act === "scale") {
          const [sLo, sHi] = src?.range || [0, 100];
          const frac = sHi > sLo ? clamp((num(srcVal) - sLo) / (sHi - sLo), 0, 1) : 0;
          values[r.dstKey] = round(dLo + frac * (dHi - dLo), dst.tag.decimals ?? 1);
          active = frac > 0.01;
        } else if (act === "on" && match) {
          values[r.dstKey] = dHi;
        } else if (act === "off" && match) {
          values[r.dstKey] = dLo;
        } else if (act === "follow") {
          values[r.dstKey] = match ? dHi : dLo;
        }
      }
      if (outMeta) outMeta.set(r.dstKey, "rule");
      fired.push({ id: r.id, active, srcKey: r.srcKey, dstKey: r.dstKey });
    }
    return fired;
  }

  /** Main simulation tick — handles BOTH PLC and Board modes cleanly */
  function tick(state, ctx, dtMs = 100) {
    const dt = clamp(Number(dtMs) || 100, 10, 500);
    state.elapsedMs += dt;
    const blinkPeriod = Math.max(250, Number(ctx.blinkMs) || 1000);
    state.blinkMsAcc += dt;
    if (state.blinkMsAcc >= blinkPeriod) {
      state.blink = !state.blink;
      if (state.blink) state.count++;
      state.blinkMsAcc %= blinkPeriod;
    }
    state.faultBlink = Math.floor(state.elapsedMs / 500) % 2 === 0; // 1 Hz flash (well under WCAG 3 Hz max)

    const isPlc = ctx.mode === "plc";
    const live = !!ctx.live;
    const autoLogic = ctx.autoLogic !== false;
    const web = ctx.web || {};
    const real = ctx.real || {};
    const forcedNone = ctx.forcedNone || new Set();
    const problems = ctx.problems || [];
    const badUids = new Set(problems.filter((x) => x.level === "error" && x.uid).map((x) => x.uid));
    const items = ctx.items || [];
    const rules = ctx.rules || [];
    const limitOf = ctx.limitOf;

    const meta = new Map();
    const values = {};
    const dead = new Set();
    const drivenBy = new Map();
    const itemState = new Map();

    // ---------------- 1. Collect tags, ranges, defaults, and dead sets ----------------
    let plcPower = { powered: true, rail24: true, why: "" };
    if (isPlc) {
      plcPower = checkPlcPower(ctx.plcRules, ctx.design, problems);
      const plcTags = ctx.plcRules ? ctx.plcRules.toTags(ctx.design) : [];
      const byUid = new Map(items.map((d) => [d.uid, d]));
      const devCatalog = ctx.plcRules?.devices || {};
      for (const a of plcTags) {
        const d = byUid.get(a.uid);
        if (!d) continue;
        const t = (d.tags || []).find((x) => x.key === a.key) || a;
        const dev = devCatalog[d.key];
        const vdef = dev?.variants?.[d.variant] || {};
        const nc = a.io !== "output" && !!(vdef.nc ?? dev?.nc);
        const range = rangeOf(t, limitOf);
        const isOut = a.io === "output" || (a.io === "analog" && (d.key === "valve_prop" || d.key === "vfd_ana"));
        const isDead = !live && (badUids.has(d.uid) || forcedNone.has(a.key) || !plcPower.powered);
        if (isDead) dead.add(a.key);
        meta.set(a.key, {
          key: a.key, uid: d.uid, item: d, tag: t, out: isOut, virtual: false,
          mode: isOut ? "force" : "", counter: false, address: a.address, nc, range, dead: isDead,
          devKey: d.key, variant: d.variant,
        });
      }
    } else {
      const fwList = ctx.fwParts || [];
      const fwByKey = new Map(fwList.flatMap((x) => (x.keys || []).map((k) => [k, x])));
      for (const p of items) {
        const isOutPart = BOARD_OUT_TYPES.has(p.type);
        for (const t of p.tags || []) {
          const fw = fwByKey.get(t.key);
          const isOut = isOutPart || (!!fw && FW_OUT.has(fw.type));
          const counter = !!fw && FW_OUT.has(fw.type) && fw.keys?.[0] !== t.key;
          const nc = p.type === "estop";
          const range = rangeOf(t, limitOf);
          const isDead = !live && (badUids.has(p.uid) || forcedNone.has(t.key));
          if (isDead) dead.add(t.key);
          meta.set(t.key, {
            key: t.key, uid: p.uid, item: p, tag: t, out: isOut, virtual: false,
            mode: p.mode || fw?.mode || (isOut ? "off" : ""), counter, address: null, nc, range, dead: isDead,
            partType: p.type, variant: p.variant,
          });
        }
        // Add virtual simulation channels for motors / NeoPixel so they can be controlled & linked to rules
        for (const vt of virtualTagsOf(p, false)) {
          const isDead = !live && badUids.has(p.uid);
          if (isDead) dead.add(vt.key);
          meta.set(vt.key, {
            key: vt.key, uid: p.uid, item: p, tag: vt, out: true, virtual: true,
            mode: "remote", counter: false, address: null, nc: false, range: vt.range || [0, 100], dead: isDead,
            partType: p.type, variant: p.variant, prop: vt.prop,
          });
        }
      }
    }

    // ---------------- 2. Read Inputs (real > dead > web > realistic default) ----------------
    const now = state.elapsedMs;
    for (const [key, m] of meta) {
      if (m.out) continue;
      if (key in real) { values[key] = real[key]; continue; }
      if (dead.has(key) || live || forcedNone.has(key)) { values[key] = null; continue; }
      // Auto-release timed motion/vibration pulse triggers if triggered momentarily
      if (state.holdUntil[key] && now >= state.holdUntil[key]) {
        delete state.holdUntil[key];
        web[key] = false;
      }
      if (web[key] !== undefined && web[key] !== null) {
        values[key] = m.tag.type === "bool" ? bit(web[key]) : num(web[key]);
      } else {
        values[key] = defaultValueFor(m.tag, { nc: m.nc, range: m.range, out: false });
      }
    }

    // Enforce strict mutual exclusion on PLC 3-position selector switches (sel3: HAND / OFF / AUTO)
    if (isPlc && !live) {
      for (const d of items) {
        if (d.key !== "sel3" || !d.tags || d.tags.length < 2) continue;
        const [kH, kA] = [d.tags[0].key, d.tags[1].key];
        if (!dead.has(kH) && !dead.has(kA) && bit(values[kH]) && bit(values[kA])) {
          // Last changed wins; default to HAND off if both somehow true
          values[kA] = false;
        }
      }
    }

    // ---------------- 3. Compute Outputs & Control Logic ----------------
    const activeRungs = [];
    const plcState = {
      powered: plcPower.powered,
      rail24: plcPower.rail24,
      powerWhy: plcPower.why,
      run: isPlc ? (plcPower.powered && ctx.cpuRun !== false) : false,
      fault: false,
      estopTripped: false,
      overloadTripped: false,
      curtainTripped: false,
      safetyOk: true,
      running: false,
      xState: new Map(),
      yState: new Map(),
      activeRungs,
    };

    if (isPlc) {
      evalPlcStep(state, ctx, { items, meta, values, web, real, dead, forcedNone, live, autoLogic, rules, plcState, activeRungs, drivenBy, dt });
    } else {
      evalBoardStep(state, ctx, { items, meta, values, web, real, dead, forcedNone, live, autoLogic, rules, activeRungs, drivenBy, dt });
    }

    // ---------------- 4. Sensor Physics & Coupled Readouts (cumulative totals, power, kinematics) ----------------
    updateKinematicsAndPhysics(state, { isPlc, live, items, meta, values, web, real, dead, plcState, itemState, dt, badUids });

    // Record PLC X/Y terminal live LED states
    if (isPlc) {
      for (const [key, m] of meta) {
        if (!m.address) continue;
        const a = normAddr(m.address);
        if (a.startsWith("X") || a.startsWith("I") || a.startsWith("DI")) plcState.xState.set(a, plcState.powered && bit(values[key]));
        else if (a.startsWith("Y") || a.startsWith("Q") || a.startsWith("DO")) plcState.yState.set(a, plcState.run && bit(values[key]));
      }
    }

    // Snapshot current inputs for next tick's rising-edge detection
    const nextPrev = {};
    for (const [key, v] of Object.entries(values)) nextPrev[key] = v;
    state.prevInputs = nextPrev;

    const ledPart = !isPlc ? items.find((p) => p.type === "led_builtin") : null;
    const boardState = {
      powered: true,
      ledOn: !!ledPart && bit(values[ledPart.tags?.[0]?.key]),
      activeRungs,
    };

    return { values, meta, dead, drivenBy, itemState, plcState, boardState };
  }

  // =====================================================================================
  // PLC Industrial Control & Auto-Ladder
  // =====================================================================================
  function evalPlcStep(state, ctx, e) {
    const { items, meta, values, web, real, dead, live, autoLogic, rules, plcState, activeRungs, drivenBy } = e;
    const devOf = (key) => items.filter((d) => d.key === key && !dead.has(d.tags?.[0]?.key));
    const valOf = (d, i = 0) => (d?.tags?.[i] ? values[d.tags[i].key] : undefined);
    const keyOf = (d, i = 0) => d?.tags?.[i]?.key;

    // If PLC has no power or CPU is in STOP -> ALL web-simulated outputs drop to OFF/0, latches clear
    if (!live && (!plcState.powered || !plcState.run)) {
      state.plcRunLatch = false;
      for (const [key, m] of meta) {
        if (!m.out) continue;
        values[key] = key in real ? real[key] : dead.has(key) ? null : m.tag.type === "bool" ? false : (m.range?.[0] ?? 0);
        drivenBy.set(key, !plcState.powered ? "nopower" : "stop");
      }
      activeRungs.push({
        id: "cpu",
        active: false,
        text: !plcState.powered ? (plcState.powerWhy || $t("PLC ยังไม่มีไฟเลี้ยง")) : $t("สวิตช์ PLC อยู่ที่ STOP — เอาต์พุตทั้งหมดดับ"),
        targets: [],
      });
      return;
    }

    if (live || !autoLogic) {
      // Live read-only or Manual Force mode
      for (const [key, m] of meta) {
        if (!m.out) continue;
        if (key in real) { values[key] = real[key]; continue; }
        if (dead.has(key) || live || e.forcedNone?.has(key)) { values[key] = null; continue; }
        values[key] = web[key] !== undefined ? (m.tag.type === "bool" ? bit(web[key]) : num(web[key])) : defaultValueFor(m.tag, { range: m.range, out: true });
        drivenBy.set(key, "manual");
      }
      if (!live) {
        // Still apply hardware-level safety interlocks on VFD FWD/REV & Dual-Coil Valve
        applyPlcHardwareInterlocks(items, meta, values, dead);
        applyCustomRules(state, rules, values, meta, dead, real, drivenBy);
      }
      return;
    }

    // ---- Auto-Ladder Mode: synthesize realistic industrial control from wired devices ----
    // 1. Safety & Fault Interlock Chain
    const estops = devOf("estop");
    const safetyRelays = devOf("safety_relay");
    const curtains = devOf("curtain");
    const overloads = devOf("overload");
    const doors = devOf("door");

    const estopTripped = estops.some((d) => !bit(valOf(d)));
    const safetyTripped = safetyRelays.some((d) => !bit(valOf(d)));
    const curtainTripped = curtains.some((d) => !bit(valOf(d)));
    const overloadTripped = overloads.some((d) => (d.variant === "no" ? bit(valOf(d)) : !bit(valOf(d))));
    const doorOpen = doors.some((d) => !bit(valOf(d)));

    const safetyOk = !estopTripped && !safetyTripped && !curtainTripped && !overloadTripped;
    if (!safetyOk) state.plcFaultLatch = true;

    const pbs = devOf("pb");
    const startBtns = pbs.filter((d) => d.variant === "start");
    const stopBtns = pbs.filter((d) => d.variant === "stop");
    const resetBtns = pbs.filter((d) => d.variant === "reset");
    const otherBtns = pbs.filter((d) => d.variant !== "start" && d.variant !== "stop" && d.variant !== "reset");
    const foots = devOf("foot");
    const keys = devOf("key");
    const sel2s = devOf("sel2");
    const sel3s = devOf("sel3");

    const startPressed = startBtns.some((d) => bit(valOf(d)));
    const stopPressed = stopBtns.some((d) => !bit(valOf(d))); // NC button: pressed -> 0
    const resetPressed = resetBtns.some((d) => bit(valOf(d)));
    const footPressed = foots.some((d) => bit(valOf(d)));
    const keyOn = !keys.length || keys.some((d) => bit(valOf(d)));

    // Reset clears latched fault only once safety chain is healthy again
    if (resetPressed && safetyOk) state.plcFaultLatch = false;
    // If no explicit reset button exists on panel, fault clears automatically when E-Stop/Overload is restored
    if (!resetBtns.length && safetyOk) state.plcFaultLatch = false;

    const fault = !safetyOk || state.plcFaultLatch;
    plcState.estopTripped = estopTripped;
    plcState.overloadTripped = overloadTripped;
    plcState.curtainTripped = curtainTripped;
    plcState.safetyOk = safetyOk;
    plcState.fault = fault;

    // Selector mode: HAND / OFF / AUTO
    let selMode = "auto";
    if (sel3s.length) {
      const h = sel3s.some((d) => bit(valOf(d, 0)));
      const a = sel3s.some((d) => bit(valOf(d, 1)));
      selMode = h ? "hand" : a ? "auto" : "off";
    } else if (sel2s.length) {
      selMode = sel2s.some((d) => bit(valOf(d))) ? "auto" : "hand";
    }

    // 2. Main Run Latch (3-Wire Seal-In Start/Stop)
    const hasStartStop = startBtns.length > 0 || stopBtns.length > 0;
    const sensorsBool = items.filter((d) => ["prox", "prox_cap", "photo", "photo_retro", "fiber", "limit", "pressure_sw", "flow_sw", "float"].includes(d.key) && !dead.has(keyOf(d)));
    const activeSensor = sensorsBool.some((d) => {
      const v = bit(valOf(d));
      const isNc = d.key === "limit" && d.variant === "nc";
      return isNc ? !v : v;
    });

    if (fault || !keyOn || selMode === "off" || (doors.length && doorOpen && (devOf("contactor").length || devOf("vfd").length))) {
      state.plcRunLatch = false;
    } else if (hasStartStop) {
      if (stopPressed) state.plcRunLatch = false;
      else if (startPressed) state.plcRunLatch = true;
    } else if (sel3s.length) {
      state.plcRunLatch = selMode === "hand" || (selMode === "auto" && (activeSensor || !sensorsBool.length));
    } else if (sel2s.length) {
      state.plcRunLatch = selMode === "auto" || footPressed || otherBtns.some((d) => bit(valOf(d)));
    } else if (foots.length || otherBtns.length) {
      state.plcRunLatch = footPressed || otherBtns.some((d) => bit(valOf(d)));
    } else if (sensorsBool.length) {
      state.plcRunLatch = activeSensor;
    } else if (keys.length) {
      state.plcRunLatch = keyOn;
    } else if (estops.length || safetyRelays.length || curtains.length || overloads.length) {
      // Only safety devices wired: system runs whenever safety is OK
      state.plcRunLatch = safetyOk;
    } else {
      state.plcRunLatch = false;
    }

    const running = state.plcRunLatch && !fault;
    plcState.running = running;

    // Build human-readable ladder rungs for UI transparency
    if (estops.length || overloads.length || curtains.length || safetyRelays.length) {
      activeRungs.push({
        id: "safety",
        active: safetyOk && !fault,
        text: fault
          ? (resetBtns.length && safetyOk ? $t("วงจรนิรภัย: รอกดปุ่ม RESET เพื่อล้าง Alarm") : $t("วงจรนิรภัยตัดการทำงาน (E-Stop / โอเวอร์โหลด / ม่านแสง)"))
          : $t("วงจรนิรภัยปกติ — อนุญาตให้เดินเครื่อง"),
        targets: [],
      });
    }
    if (hasStartStop) {
      activeRungs.push({
        id: "latch",
        active: running,
        text: $t("วงจร Start/Stop ค้างสถานะ (Seal-in) → RUN"),
        targets: [],
      });
    }
    if (sel3s.length || sel2s.length) {
      activeRungs.push({
        id: "selector",
        active: selMode !== "off",
        text: selMode === "off" ? $t("ซีเล็กเตอร์: OFF (หยุดระบบ)") : selMode === "hand" ? $t("ซีเล็กเตอร์: HAND (สั่งมือ)") : $t("ซีเล็กเตอร์: AUTO (ทำงานตามเซนเซอร์)"),
        targets: [],
      });
    }

    // Process sensors for thermal / level / analog coupling
    const tempDev = items.find((d) => (d.key === "pt100" || d.key === "tck") && !dead.has(keyOf(d)));
    const tempVal = tempDev ? num(valOf(tempDev), 26) : null;
    const floatDev = items.find((d) => d.key === "float" && !dead.has(keyOf(d)));
    const levelFull = floatDev ? bit(valOf(floatDev)) : false;
    const txDev = items.find((d) => (d.key === "tx420" || d.key === "tx010") && !dead.has(keyOf(d)));
    const txVal = txDev ? num(valOf(txDev), 50) : null;
    const txRange = txDev ? meta.get(keyOf(txDev))?.range || [0, 100] : [0, 100];
    const txPct = txVal !== null && txRange[1] > txRange[0] ? clamp(((txVal - txRange[0]) / (txRange[1] - txRange[0])) * 100, 0, 100) : null;

    // 3. Drive every PLC output device intelligently
    const setOut = (key, v, why = "auto") => {
      if (!key || !meta.has(key)) return;
      if (key in real) { values[key] = real[key]; return; }
      if (dead.has(key)) { values[key] = null; return; }
      values[key] = v;
      drivenBy.set(key, why);
    };

    const hasAnyInput = items.some((d) => (d.tags || []).some((t) => t.io !== "output" && !dead.has(t.key)));

    for (const d of items) {
      const tags = d.tags || [];
      if (!tags.length) continue;
      const k0 = tags[0]?.key;
      if (!meta.get(k0)?.out) continue;

      if (!hasAnyInput) {
        // No inputs on panel: fall back to direct manual control so user can still click outputs
        for (const t of tags) {
          const m = meta.get(t.key);
          if (!m?.out) continue;
          const v = web[t.key] !== undefined ? (t.type === "bool" ? bit(web[t.key]) : num(web[t.key])) : defaultValueFor(t, { range: m.range, out: true });
          setOut(t.key, v, "manual");
        }
        continue;
      }

      if (d.key === "pilot") {
        const v = d.variant || "green";
        if (v === "red") setOut(k0, fault ? (state.faultBlink || !safetyOk) : false);
        else if (v === "yellow") setOut(k0, !fault && !running && plcState.run);
        else if (v === "blue" || v === "white") setOut(k0, plcState.run);
        else setOut(k0, running); // green = RUN
      } else if (d.key === "tower") {
        // [red, yellow, green, buzzer]
        setOut(tags[0]?.key, fault);
        setOut(tags[1]?.key, !fault && !running);
        setOut(tags[2]?.key, running);
        setOut(tags[3]?.key, fault && state.faultBlink);
      } else if (d.key === "buzzer") {
        setOut(k0, fault ? state.faultBlink : (!estops.length && !overloads.length && !curtains.length && running));
      } else if (d.key === "contactor" || d.key === "my2" || d.key === "lamp_ac") {
        setOut(k0, running);
      } else if (d.key === "ssr") {
        if (tempVal !== null) {
          const prevOn = !!state.ruleLatches[`__ssr:${d.uid}`];
          const nextOn = running && (prevOn ? tempVal < 60 : tempVal < 50);
          state.ruleLatches[`__ssr:${d.uid}`] = nextOn;
          setOut(k0, nextOn);
          activeRungs.push({ id: `heat:${d.uid}`, active: nextOn, text: $t("ควบคุมอุณหภูมิ: ต่ำกว่า 50 °C → เปิดฮีตเตอร์ (SSR)"), targets: [k0] });
        } else {
          setOut(k0, running);
        }
      } else if (d.key === "fan") {
        if (tempVal !== null) {
          const prevOn = !!state.ruleLatches[`__fan:${d.uid}`];
          const nextOn = !fault && (prevOn ? tempVal > 35 : tempVal > 40);
          state.ruleLatches[`__fan:${d.uid}`] = nextOn;
          setOut(k0, nextOn);
          activeRungs.push({ id: `cool:${d.uid}`, active: nextOn, text: $t("ระบายความร้อน: เกิน 40 °C → เปิดพัดลม"), targets: [k0] });
        } else {
          setOut(k0, running);
        }
      } else if (d.key === "valve_water") {
        const fill = running && !levelFull;
        setOut(k0, fill);
        if (floatDev) activeRungs.push({ id: `tank:${d.uid}`, active: fill, text: $t("ควบคุมระดับน้ำ: เปิดวาล์วจนกว่าลูกลอยจะตัด"), targets: [k0] });
      } else if (d.key === "valve") {
        const trig = selMode === "auto" && sensorsBool.length ? (running && activeSensor) : running;
        if (d.variant === "dual" && tags.length >= 2) {
          setOut(tags[0].key, trig);
          setOut(tags[1].key, !trig && !fault && plcState.run && (sensorsBool.length > 0 || hasStartStop));
        } else {
          setOut(k0, trig);
        }
      } else if (d.key === "valve_prop") {
        const cmd = fault || !running ? 0 : (txPct !== null ? round(txPct, 1) : (web[k0] !== undefined ? clamp(num(web[k0]), 0, 100) : 75));
        setOut(k0, cmd);
      } else if (d.key === "vfd") {
        // STF (FWD) / STR (REV) with mutual interlock
        const wantRev = otherBtns.some((b) => bit(valOf(b)));
        const fwd = running && !wantRev;
        const rev = running && wantRev && tags.length > 1;
        setOut(tags[0]?.key, fwd);
        if (tags[1]) setOut(tags[1].key, rev);
      } else if (d.key === "vfd_ana") {
        const maxHz = meta.get(k0)?.range?.[1] ?? 50;
        const cmd = fault || !running ? 0 : (txPct !== null ? round((txPct / 100) * maxHz, 1) : (web[k0] !== undefined ? clamp(num(web[k0]), 0, maxHz) : round(maxHz * 0.6, 1)));
        setOut(k0, cmd);
      } else if (d.key === "stepper" || d.key === "servo") {
        setOut(tags[0]?.key, running);
        if (tags[1]) setOut(tags[1].key, selMode === "hand");
      } else {
        for (const t of tags) if (meta.get(t.key)?.out) setOut(t.key, t.type === "bool" ? running : 0);
      }
    }

    // Apply user custom rules (override auto-ladder on matched targets)
    applyCustomRules(state, rules, values, meta, dead, real, drivenBy);
    // Final electrical hardware interlocks
    applyPlcHardwareInterlocks(items, meta, values, dead);
  }

  /** Hardware-level interlocks that prevent physically dangerous conflicting coil states */
  function applyPlcHardwareInterlocks(items, meta, values, dead) {
    for (const d of items) {
      if ((d.key === "vfd" || (d.key === "valve" && d.variant === "dual")) && d.tags?.length >= 2) {
        const [k0, k1] = [d.tags[0].key, d.tags[1].key];
        if (!dead.has(k0) && !dead.has(k1) && bit(values[k0]) && bit(values[k1])) {
          values[k1] = false; // Electrical NC interlock prevents both coils / FWD+REV simultaneously
        }
      }
    }
  }

  // =====================================================================================
  // ESP32 / MCU Board Control & Logic
  // =====================================================================================
  function evalBoardStep(state, ctx, e) {
    const { items, meta, values, web, real, dead, forcedNone, live, autoLogic, rules, activeRungs, drivenBy } = e;

    // 1. Firmware-parity compute() for firmware outputs (preserving initialized input defaults)
    if (!live) {
      const fwValues = compute(ctx.fwParts || [], { web: { ...values, ...web }, real, dead, blink: state.blink, count: state.count });
      for (const [key, v] of Object.entries(fwValues)) {
        const m = meta.get(key);
        if (m && m.out) values[key] = v;
      }
    }

    // Check E-Stop interlock on board
    const estopPart = items.find((p) => p.type === "estop" && !dead.has(p.tags?.[0]?.key));
    const estopTripped = estopPart ? !bit(values[estopPart.tags[0].key]) : false;

    // Find primary digital input for follow mode (non-estop preferred)
    const boolInputs = items.filter((p) => BOARD_IN_BOOL.has(p.type) && p !== estopPart && !dead.has(p.tags?.[0]?.key));
    const joyBtn = items.find((p) => p.type === "joystick" && p.tags?.[2] && !dead.has(p.tags[2].key));
    let followVal = false;
    let followName = "";
    if (boolInputs.length) {
      followVal = boolInputs.some((p) => bit(values[p.tags[0].key]));
      followName = boolInputs[0].tags[0].name || boolInputs[0].tags[0].key;
    } else if (joyBtn) {
      followVal = bit(values[joyBtn.tags[2].key]);
      followName = joyBtn.tags[2].name || joyBtn.tags[2].key;
    } else if (estopPart) {
      followVal = bit(values[estopPart.tags[0].key]);
      followName = estopPart.tags[0].name || estopPart.tags[0].key;
    }

    // Potentiometer / Joystick / Encoder analog sources for auto-linked actuators
    const potPart = items.find((p) => p.type === "pot" && !dead.has(p.tags?.[0]?.key));
    const joyPart = items.find((p) => p.type === "joystick" && !dead.has(p.tags?.[0]?.key));
    const encPart = items.find((p) => p.type === "encoder" && !dead.has(p.tags?.[0]?.key));

    // 2. Ensure ALL outputs & virtual actuators get proper values
    for (const [key, m] of meta) {
      if (!m.out) continue;
      if (key in real) { values[key] = real[key]; continue; }
      if (dead.has(key) || live || forcedNone?.has(key)) { values[key] = null; continue; }
      if (m.counter) { values[key] = state.count; drivenBy.set(key, "blink"); continue; }

      if (!m.virtual) {
        const mode = m.mode || "off";
        if (mode === "blink") {
          values[key] = estopTripped ? false : state.blink;
          drivenBy.set(key, "blink");
        } else if (mode === "follow") {
          values[key] = estopTripped ? false : followVal;
          drivenBy.set(key, "follow");
        } else if (mode === "remote") {
          values[key] = estopTripped ? false : bit(web[key]);
          drivenBy.set(key, "manual");
        } else {
          values[key] = !live && web[key] !== undefined ? (!estopTripped && bit(web[key])) : false;
          drivenBy.set(key, web[key] !== undefined ? "manual" : "off");
        }
        continue;
      }

      // Virtual actuators (servo, l298n, stepper, a4988, neopixel)
      if (estopTripped) {
        values[key] = m.tag.type === "bool" ? false : (m.prop === "angle" ? 0 : 0);
        drivenBy.set(key, "estop");
        continue;
      }
      if (autoLogic && web[key] === undefined) {
        if (m.partType === "servo" && potPart) {
          const pct = clamp(num(values[potPart.tags[0].key], 50), 0, 100);
          values[key] = round(pct * 1.8, 0);
          drivenBy.set(key, "auto");
          continue;
        }
        if (m.partType === "servo" && joyPart) {
          const pct = clamp(num(values[joyPart.tags[0].key], 50), 0, 100);
          values[key] = round(pct * 1.8, 0);
          drivenBy.set(key, "auto");
          continue;
        }
        if (m.partType === "l298n" && joyPart) {
          const jx = clamp(num(values[joyPart.tags[0].key], 50), 0, 100);
          const jy = clamp(num(values[joyPart.tags[1].key], 50), 0, 100);
          values[key] = m.prop === "speedA" ? Math.round((jy - 50) * 2) : Math.round((jx - 50) * 2);
          drivenBy.set(key, "auto");
          continue;
        }
        if (m.partType === "l298n" && potPart && m.prop === "speedA") {
          values[key] = Math.round(clamp(num(values[potPart.tags[0].key], 50), 0, 100));
          drivenBy.set(key, "auto");
          continue;
        }
        if ((m.partType === "stepper" || m.partType === "a4988") && m.prop === "run" && boolInputs.length) {
          values[key] = followVal;
          drivenBy.set(key, "auto");
          continue;
        }
        if (m.partType === "neopixel" && m.prop === "on" && boolInputs.length) {
          values[key] = followVal;
          drivenBy.set(key, "auto");
          continue;
        }
        if (m.partType === "neopixel" && m.prop === "hue" && (potPart || encPart)) {
          const src = potPart ? num(values[potPart.tags[0].key], 50) * 3.6 : (num(values[encPart.tags[0].key], 0) * 18) % 360;
          values[key] = Math.round((src % 360 + 360) % 360);
          drivenBy.set(key, "auto");
          continue;
        }
      }
      values[key] = web[key] !== undefined ? (m.tag.type === "bool" ? bit(web[key]) : num(web[key])) : m.tag.def;
      drivenBy.set(key, "manual");
    }

    // Active logic summary rungs for ESP32
    if (estopPart) {
      activeRungs.push({
        id: "esp-estop",
        active: !estopTripped,
        text: estopTripped ? $t("กด E-Stop ค้าง — ตัดเอาต์พุตทั้งหมด") : $t("วงจร E-Stop ปกติ"),
        targets: [],
      });
    }
    const followOuts = [...meta.values()].filter((m) => m.out && m.mode === "follow" && !m.counter && !dead.has(m.key));
    if (followOuts.length && followName) {
      activeRungs.push({
        id: "esp-follow",
        active: followVal && !estopTripped,
        text: $t`${followName} → ขับเอาต์พุตโหมดติดตาม (${followOuts.length} ช่อง)`,
        targets: followOuts.map((m) => m.key),
      });
    }

    // 3. Apply user custom rules
    if (!live) {
      applyCustomRules(state, rules, values, meta, dead, real, drivenBy);
      if (estopTripped) {
        for (const [key, m] of meta) if (m.out && !m.counter && !dead.has(key) && !(key in real)) values[key] = m.tag.type === "bool" ? false : 0;
      }
    }
  }

  // =====================================================================================
  // Smooth Kinematics, Electrical Coupling, and Per-Item Visual State
  // =====================================================================================
  function updateKinematicsAndPhysics(state, e) {
    const { isPlc, live, items, meta, values, real, dead, plcState, itemState, dt, badUids } = e;
    const dtSec = dt / 1000;

    // Coupled electrical / mechanical feedback on PLC (contactor -> aux, valve -> cylinder reed)
    if (isPlc && !live && plcState.powered) {
      const contactorOn = items.some((d) => d.key === "contactor" && bit(values[d.tags?.[0]?.key]));
      const valveOn = items.some((d) => d.key === "valve" && bit(values[d.tags?.[0]?.key]));

      for (const d of items) {
        if (badUids.has(d.uid)) continue;
        // Contactor Auxiliary Contact mirrors Contactor coil when contactor exists
        if (d.key === "aux" && items.some((x) => x.key === "contactor" && !badUids.has(x.uid))) {
          const k = d.tags?.[0]?.key;
          if (k && !(k in real) && !dead.has(k)) values[k] = contactorOn;
        }
        // Pneumatic Cylinder reed switch automatically tracks cylinder travel when a solenoid valve exists
        if (d.key === "reed" && items.some((x) => x.key === "valve" && !badUids.has(x.uid))) {
          const k = d.tags?.[0]?.key;
          const kin = state.kin[d.uid] || (state.kin[d.uid] = { cyl: 0 });
          const target = valveOn ? 1 : 0;
          kin.cyl = clamp(kin.cyl + (target > kin.cyl ? 1 : -1) * dtSec * 1.8, 0, 1);
          if (k && !(k in real) && !dead.has(k)) values[k] = kin.cyl >= 0.92;
        }
      }
    }

    // Electrical power calculation on PZEM-004T & INA219 (keep P = V * I consistent!)
    if (!isPlc && !live) {
      for (const p of items) {
        if (badUids.has(p.uid)) continue;
        if (p.type === "pzem" && p.tags?.length >= 6) {
          const [kv, ka, kw, kkwh, , kpf] = p.tags.map((t) => t.key);
          if (!(kw in real) && !dead.has(kw)) {
            const w = round(num(values[kv], 228) * num(values[ka], 1.2) * num(values[kpf], 0.95), 1);
            values[kw] = w;
            if (!(kkwh in real) && !dead.has(kkwh)) {
              const kin = state.kin[p.uid] || (state.kin[p.uid] = { kwh: num(values[kkwh], 12.4) });
              kin.kwh += (w / 1000) * (dtSec / 3600);
              values[kkwh] = round(kin.kwh, 4);
            }
          }
        }
        if (p.type === "ina219" && p.tags?.length >= 3) {
          const [kv, kma, kmw] = p.tags.map((t) => t.key);
          if (!(kmw in real) && !dead.has(kmw)) {
            values[kmw] = round(num(values[kv], 12) * num(values[kma], 240), 0);
          }
        }
        if (p.type === "flow" && p.tags?.length >= 2) {
          const [klpm, ktot] = p.tags.map((t) => t.key);
          const lpm = num(values[klpm], 0);
          if (lpm > 0 && !(ktot in real) && !dead.has(ktot)) {
            const kin = state.kin[p.uid] || (state.kin[p.uid] = { tot: num(values[ktot], 0) });
            kin.tot += lpm * (dtSec / 60);
            values[ktot] = round(kin.tot, 2);
          }
        }
        if (p.type === "rain_gauge" && p.tags?.length >= 2) {
          const [krate, kmm] = p.tags.map((t) => t.key);
          const rate = num(values[krate], 0);
          if (rate > 0 && !(kmm in real) && !dead.has(kmm)) {
            const kin = state.kin[p.uid] || (state.kin[p.uid] = { mm: num(values[kmm], 0) });
            kin.mm += rate * (dtSec / 60);
            values[kmm] = round(kin.mm, 2);
          }
        }
      }
    }

    // Collect live display summary lines for OLED / LCD / TFT / e-Paper / TM1637 / HMI
    const livePairs = [];
    for (const [key, m] of meta) {
      if (m.virtual || m.counter) continue;
      const v = values[key];
      if (v === null || v === undefined) continue;
      const valStr = m.tag.type === "bool" ? (bit(v) ? "ON" : "OFF") : `${round(num(v), m.tag.decimals ?? 1)}${m.tag.unit ? " " + m.tag.unit : ""}`;
      livePairs.push({ key, name: m.tag.name || key, short: key.slice(0, 8), valStr, num: num(v), bool: bit(v), type: m.tag.type });
    }

    // Build per-item rich visual & kinematic state
    for (const it of items) {
      const uid = it.uid;
      const kind = isPlc ? it.key : it.type;
      const isDead = !live && (badUids.has(uid) || (isPlc && !plcState.powered));
      const tags = it.tags || [];
      const kin = state.kin[uid] || (state.kin[uid] = { angle: 90, hz: 0, pos: 50, cyl: 0, rotor: 0, steps: 0 });
      const ch = tags.map((t) => values[t.key]);
      let active = false, fault = false, selPos = 0, locked = false;

      if (isPlc) {
        if (kind === "estop" || kind === "safety_relay" || kind === "curtain") {
          active = bit(ch[0]);
          locked = !active && !isDead;
          fault = locked;
        } else if (kind === "overload") {
          const trip = it.variant === "no" ? bit(ch[0]) : !bit(ch[0]);
          active = !trip;
          fault = trip && !isDead;
        } else if (kind === "pb" && it.variant === "stop") {
          active = !bit(ch[0]) && !isDead; // visually depressed when opened (0)
        } else if (kind === "sel3") {
          selPos = bit(ch[0]) ? -1 : bit(ch[1]) ? 1 : 0;
          active = selPos !== 0;
        } else if (kind === "vfd") {
          const fwd = bit(ch[0]), rev = bit(ch[1]);
          const tgt = fwd ? 50 : rev ? -50 : 0;
          const step = 35 * dtSec;
          kin.hz = Math.abs(tgt - kin.hz) <= step ? tgt : kin.hz + Math.sign(tgt - kin.hz) * step;
          kin.rotor = (kin.rotor + kin.hz * 7.2 * dtSec) % 360;
          active = fwd || rev;
        } else if (kind === "vfd_ana") {
          const tgt = isDead ? 0 : clamp(num(ch[0], 0), 0, 60);
          const step = 30 * dtSec;
          kin.hz = Math.abs(tgt - kin.hz) <= step ? tgt : kin.hz + Math.sign(tgt - kin.hz) * step;
          kin.rotor = (kin.rotor + kin.hz * 7.2 * dtSec) % 360;
          active = kin.hz > 0.2;
        } else if (kind === "valve_prop") {
          const tgt = isDead ? 0 : clamp(num(ch[0], 0), 0, 100);
          const step = 60 * dtSec;
          kin.pos = Math.abs(tgt - kin.pos) <= step ? tgt : kin.pos + Math.sign(tgt - kin.pos) * step;
          active = kin.pos > 1;
        } else if (kind === "fan") {
          active = bit(ch[0]);
          if (active && !isDead) kin.rotor = (kin.rotor + 420 * dtSec) % 360;
        } else if (kind === "stepper" || kind === "servo") {
          active = bit(ch[0]);
          const dir = bit(ch[1]) ? -1 : 1;
          if (active && !isDead) {
            kin.rotor = (kin.rotor + dir * 240 * dtSec) % 360;
            kin.steps += dir * Math.round(dtSec * 20);
          }
        } else if (kind === "reed") {
          active = bit(ch[0]);
          if (!items.some((x) => x.key === "valve" && !badUids.has(x.uid))) {
            kin.cyl = active ? 1 : 0;
          }
        } else if (kind === "flow_pulse") {
          active = bit(ch[0]);
          if (active && !isDead) kin.rotor = (kin.rotor + 300 * dtSec) % 360;
        } else if (kind === "encoder") {
          active = bit(ch[0]) || bit(ch[1]) || bit(ch[2]);
        } else {
          active = ch.some((v) => (typeof v === "boolean" ? v : num(v, 0) > 0));
        }
      } else {
        // ESP32 / MCU part state
        if (kind === "estop") {
          active = bit(ch[0]);
          locked = !active && !isDead;
          fault = locked;
        } else if (kind === "servo") {
          const tgt = isDead ? kin.angle : clamp(num(values[`__sim:${uid}:angle`], 90), 0, 180);
          const step = 360 * dtSec; // ~60 deg / 0.16s SG90 slew rate
          kin.angle = Math.abs(tgt - kin.angle) <= step ? tgt : kin.angle + Math.sign(tgt - kin.angle) * step;
          active = !isDead;
        } else if (kind === "l298n") {
          const sA = isDead ? 0 : clamp(num(values[`__sim:${uid}:speedA`], 0), -100, 100);
          const sB = isDead ? 0 : clamp(num(values[`__sim:${uid}:speedB`], 0), -100, 100);
          kin.rotorA = ((kin.rotorA || 0) + sA * 4.5 * dtSec) % 360;
          kin.rotorB = ((kin.rotorB || 0) + sB * 4.5 * dtSec) % 360;
          kin.speedA = sA; kin.speedB = sB;
          active = Math.abs(sA) > 1 || Math.abs(sB) > 1;
        } else if (kind === "stepper" || kind === "a4988") {
          const run = !isDead && bit(values[`__sim:${uid}:run`]);
          const spd = clamp(num(values[`__sim:${uid}:speed`], 50), -100, 100);
          if (run && Math.abs(spd) > 0) {
            kin.rotor = (kin.rotor + spd * 3.6 * dtSec) % 360;
            kin.steps += Math.round(spd * dtSec * 0.5);
          }
          kin.speed = run ? spd : 0;
          active = run && Math.abs(spd) > 0;
        } else if (kind === "neopixel") {
          active = !isDead && bit(values[`__sim:${uid}:on`]);
          kin.hue = num(values[`__sim:${uid}:hue`], 210);
        } else if (kind === "flow") {
          const lpm = num(ch[0], 0);
          active = !isDead && lpm > 0.05;
          if (active) kin.rotor = (kin.rotor + lpm * 24 * dtSec) % 360;
        } else if (kind === "pms") {
          active = !isDead;
          if (active) kin.rotor = (kin.rotor + 260 * dtSec) % 360;
        } else if (kind === "keypad") {
          const kVal = Math.round(num(ch[0], 0));
          active = !isDead && kVal > 0;
        } else if (kind === "pot") {
          kin.pos = clamp(num(ch[0], 50), 0, 100);
          active = !isDead;
        } else if (kind === "joystick") {
          kin.jx = clamp(num(ch[0], 50), 0, 100);
          kin.jy = clamp(num(ch[1], 50), 0, 100);
          active = !isDead && (bit(ch[2]) || Math.abs(kin.jx - 50) > 4 || Math.abs(kin.jy - 50) > 4);
        } else if (kind === "encoder") {
          kin.steps = Math.round(num(ch[0], 0));
          active = !isDead && kin.steps !== 0;
        } else {
          active = !isDead && ch.some((v, i) => {
            const m = meta.get(tags[i]?.key);
            if (m?.counter) return false;
            return m?.tag?.type === "bool" ? bit(v) : false;
          });
        }
      }

      // Live screen lines for displays & meters
      let displayLines = null;
      if (!isDead && (BOARD_DISP_TYPES.has(kind) || PLC_DISP_TYPES.has(kind))) {
        if (kind === "vfd" || kind === "vfd_ana" || kind === "vfd_rtu") {
          const hz = Math.abs(kin.hz || 0);
          displayLines = [plcState.fault ? "Err" : `${hz.toFixed(1)}`, kin.hz < -0.1 ? "REV" : kin.hz > 0.1 ? "FWD" : "STOP"];
        } else if (kind === "servodrv") {
          displayLines = [active ? `${Math.abs(kin.steps % 9999)}` : "rdy"];
        } else if (kind === "tempctl") {
          const tPair = livePairs.find((x) => /temp/i.test(x.key));
          displayLines = [tPair ? `${tPair.num.toFixed(1)}` : "26.5", "50.0"];
        } else if (kind === "powermeter") {
          const vP = livePairs.find((x) => /volt|ac_v/i.test(x.key));
          const aP = livePairs.find((x) => /curr|ac_a/i.test(x.key));
          const wP = livePairs.find((x) => /pow|ac_w/i.test(x.key));
          displayLines = [vP ? `${vP.num.toFixed(0)}V` : "230V", aP ? `${aP.num.toFixed(1)}A` : (plcState.running ? "4.2A" : "0.0A"), wP ? `${wP.num.toFixed(0)}W` : (plcState.running ? "960W" : "0W")];
        } else if (kind === "pulse_meter") {
          displayLines = [String(Math.floor(state.count + (bit(ch[0]) ? 1 : 0))).padStart(5, "0")];
        } else if (kind === "fiber") {
          displayLines = [bit(ch[0]) ? "3840" : "0120"];
        } else if (kind === "tm1637") {
          const firstNum = livePairs.find((x) => x.type !== "bool");
          displayLines = [firstNum ? String(round(firstNum.num, 1)).slice(0, 5) : String(state.count % 10000).padStart(4, "0")];
        } else {
          // OLED / LCD1602 / LCD2004 / TFT / e-Paper / HMI
          const maxRows = kind === "lcd1602" ? 2 : kind === "lcd2004" ? 4 : 4;
          displayLines = livePairs.slice(0, maxRows).map((x) => `${x.short}: ${x.valStr}`);
          if (!displayLines.length) displayLines = [isPlc ? (plcState.running ? "PLC: RUN" : "PLC: READY") : "AIoT READY"];
        }
      }

      itemState.set(uid, {
        uid, kind, dead: isDead, powered: !isDead, active, fault, locked, selPos,
        channels: ch, kin: { ...kin }, displayLines,
        keyFlash: state.keypadFlash[uid] && state.keypadFlash[uid].until > state.elapsedMs ? state.keypadFlash[uid].key : 0,
      });
    }
  }

  /** Helper: cycle or set 3-position PLC selector switch cleanly */
  function setSel3(web, d, pos) {
    if (!d?.tags || d.tags.length < 2) return;
    const [kH, kA] = [d.tags[0].key, d.tags[1].key];
    // pos: -1 = HAND, 0 = OFF, 1 = AUTO
    web[kH] = pos === -1;
    web[kA] = pos === 1;
  }

  /** Helper: rotate rotary encoder by delta steps (updates counter on ESP32 or quadrature A/B/Z on PLC) */
  function stepEncoder(state, web, item, isPlc, delta) {
    const dir = delta >= 0 ? 1 : -1;
    if (!isPlc) {
      const k = item.tags?.[0]?.key;
      if (!k) return;
      web[k] = clamp(Math.round(num(web[k], 0)) + dir, -1000, 1000);
      return;
    }
    // PLC A/B/Z quadrature sequence: 00 -> 10 -> 11 -> 01
    const seq = [[false, false], [true, false], [true, true], [false, true]];
    const st = state.encPulse[item.uid] || (state.encPulse[item.uid] = { idx: 0, count: 0 });
    st.count += dir;
    st.idx = ((st.idx + dir) % 4 + 4) % 4;
    const [a, b] = seq[st.idx];
    const z = st.count % 12 === 0;
    if (item.tags?.[0]) web[item.tags[0].key] = a;
    if (item.tags?.[1]) web[item.tags[1].key] = b;
    if (item.tags?.[2]) web[item.tags[2].key] = z;
  }

  /** Helper: trigger keypad key press (1..16) */
  function pressKeypad(state, web, item, keyIndex) {
    const k = item.tags?.[0]?.key;
    if (!k) return;
    web[k] = clamp(Math.round(keyIndex), 0, 16);
    state.keypadFlash[item.uid] = { key: web[k], until: state.elapsedMs + 350 };
  }

  /** Helper: trigger momentary pulse sensor (PIR, radar, vibration) with realistic auto-reset timer */
  function triggerPulseSensor(state, web, key, partType) {
    const hold = BOARD_PULSE_HOLD_MS[partType];
    if (!hold) return false;
    const next = !bit(web[key]);
    web[key] = next;
    if (next) state.holdUntil[key] = state.elapsedMs + hold;
    else delete state.holdUntil[key];
    return true;
  }

  /** Suggest smart 1-click preset rules from whatever devices exist on the current diagram */
  function suggestRules(meta, isPlc) {
    const list = [...meta.values()].filter((m) => !m.dead && !m.counter);
    const ins = list.filter((m) => !m.out);
    const outs = list.filter((m) => m.out);
    if (!ins.length || !outs.length) return [];
    const out = [];
    const boolIn = ins.find((m) => m.tag.type === "bool" && !m.nc);
    const boolOut = outs.find((m) => m.tag.type === "bool");
    const numIn = ins.find((m) => m.tag.type !== "bool");
    const numOut = outs.find((m) => m.tag.type !== "bool");

    if (boolIn && boolOut) {
      out.push({
        label: $t`${boolIn.tag.name} → ${boolOut.tag.name}`,
        rule: { srcKey: boolIn.key, op: "on", value: 1, dstKey: boolOut.key, action: "follow" },
      });
    }
    if (numIn && boolOut) {
      const mid = round((numIn.range[0] + numIn.range[1]) / 2, 0);
      const thr = numIn.tag.unit === "°C" ? 35 : mid;
      out.push({
        label: $t`${numIn.tag.name} > ${thr} → ${boolOut.tag.name}`,
        rule: { srcKey: numIn.key, op: ">", value: thr, dstKey: boolOut.key, action: "follow" },
      });
    }
    if (numIn && numOut) {
      out.push({
        label: $t`${numIn.tag.name} → ${numOut.tag.name} (ตามสัดส่วน)`,
        rule: { srcKey: numIn.key, op: "map", value: 0, dstKey: numOut.key, action: "scale" },
      });
    }
    return out.slice(0, 3);
  }

  window.SimEngine = {
    compute,
    createState,
    tick,
    rangeOf,
    defaultValueFor,
    virtualTagsOf,
    checkPlcPower,
    setSel3,
    stepEncoder,
    pressKeypad,
    triggerPulseSensor,
    suggestRules,
    normAddr,
    KEYPAD_LABELS,
    BOARD_OUT_TYPES,
    BOARD_ACT_TYPES,
    BOARD_DISP_TYPES,
    BOARD_IN_BOOL,
    BOARD_HOLD,
    BOARD_PULSE_HOLD_MS,
    PLC_DISP_TYPES,
    PLC_HOLD,
  };
})();
