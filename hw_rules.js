/* Wiring rules of the device builder (platform v3 phase 4). No DOM: used by builder.js and by the tests (node).
 *
 * HwRules.board(id)    rules of one microcontroller board (hw_catalog.js board + hw_boards.js), cached:
 *   { id, def, chip, HEADER, byGpio, gpioVerdict, connectVerdict, autoWire, check, install, toNodeConfig, fromNodeConfig, newPart }
 *   GPIO facts come from the board's pin list and the chip table (hw_parts.js chips): ADC, ADC2 with Wi-Fi, input only,
 *   flash/PSRAM pins, USB and console pins, strapping pins, the board's own reserved pins and LED.
 *   id "core:<id>" = any ESP32 model of the Arduino core (hw_models.js, when loaded); HwRules.models() lists them
 * HwRules.plc(modelId) rules of 24 V field wiring on one PLC (hw_plc.js): sink/source inputs, relay/transistor outputs,
 *   current per point and per COM, service supply, analog, RS-485, adapters. See the PLC section.
 * window.DeviceBuilder the rules of the first board (ESP32 DevKit V1) under the names builder.js used before.
 *
 * Firmware: AiotNode FW knows only the part types in FW_TYPES (same list as supabase/functions/_shared/nodecfg.ts).
 * Parts read by a later firmware are allowed on the diagram, but install() says they cannot be saved to a board yet.
 */
window.HwRules = (() => {
  "use strict";
  const HW = window.HW_CATALOG;
  if (!HW) { console.error("hw_catalog.js missing"); return null; }
  const PARTS = HW.parts, CHIPS = HW.chips || {};
  const LEGACY = HW.board;
  const FW = "0.4.0";                          // AiotNode on the web (web/firmware/aiotnode), its part types and the chips it is built for
  const FW_TYPES = new Set(["led_builtin", "led", "relay", "buzzer", "button", "pir", "pot", "ldr", "soil", "dht22", "ds18b20", "bme280",
    "dht11", "sht3x", "sht4x", "aht20", "analog", "ntc", "max6675", "max31855", "max31865", "mlx90614", "scd4x", "mhz19", "pms", "bh1750",
    "hcsr04", "hx711", "mpu6050", "gps", "acrms", "pzem", "ina219", "ads1115", "pulse", "ssd1306"]);
  const FLASHABLE = new Set(["esp32", "esp32s2", "esp32s3", "esp32c3", "esp32c5", "esp32c6"]);
  const RAIL_V = { "3v3": 3.3, "5v": 5.0 };
  const OUT_KINDS = new Set(["out", "data", "sda", "scl", "pwm", "utx", "sck", "mosi", "cs"]);
  const SHARED = new Set(["sda", "scl", "sck", "miso", "mosi"]);   // bus lines: several parts on one GPIO
  const LEGACY_PREF = {
    out:    [26, 25, 27, 14, 13, 23, 19, 18, 17, 16, 4, 33, 32],
    in:     [27, 14, 13, 4, 16, 17, 18, 19, 23, 25, 26, 32, 33],
    inAny:  [34, 35, 36, 39, 27, 14, 13, 4, 16, 17, 18, 19, 23, 25, 26, 32, 33],
    analog: [34, 35, 32, 33, 36, 39],
    data:   [4, 16, 17, 13, 14, 27, 18, 19, 23, 25, 26, 32, 33],
  };
  const PREF_OF = { out: "out", pwm: "out", utx: "out", cs: "out", sck: "out", mosi: "out", data: "data", in: "in",
    inAny: "inAny", urx: "inAny", pulse: "inAny", miso: "inAny", analog: "analog" };

  const semver = (s) => String(s || "0").split(".").map((x) => parseInt(x, 10) || 0);
  const newer = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  const variantOf = (p) => { const d = PARTS[p.type]; return d.variants[p.variant] || d.variants[d.defaultVariant]; };
  const pinsOf = (p) => variantOf(p).pins;
  const wiresOf = (p) => p.wires || (p.wires = {});
  const supplyOf = (B, v, pin) => (B.logic >= 4.5 && pin.rail5) || pin.supply || v.supply || [3.0, 5.5];
  const fwParts = (type) => {          // firmware parts one catalog part becomes: [{ fw, pins: {role: pinName} | null, tag }]
    const d = PARTS[type], f = HW.fwOf ? HW.fwOf(type) : type;
    if (f === "multi" && Array.isArray(d.multi)) return d.multi;
    return [{ fw: f, pins: null, tag: null }];
  };

  // ---------------- calibration ----------------
  // value = (reading - zero) * gain, or pulses / k. The catalog has the model's usual numbers, p.lin / p.k are the user's own.
  const linOf = (p) => p.lin || variantOf(p).lin || PARTS[p.type].lin || null;
  const perUnitOf = (p) => p.k || PARTS[p.type].k || null;
  const short = (x) => Number(x.toPrecision(7));   // what a float keeps
  /** Sets the user's own numbers ({ lin } or { k }, null = the model's). p.was keeps the numbers of the board until the design
   *  is saved to it (saved()): the values on the screen were made with those. */
  function setCal(p, next) {
    p.was = p.was || { lin: linOf(p), k: perUnitOf(p) };
    for (const key of ["lin", "k"]) if (key in next) { if (next[key] == null) delete p[key]; else p[key] = next[key]; }
  }
  /** New numbers from what the system shows and what was really there: pairs [[shown, real], ...], one or two.
   *  One pair moves the zero (or the gain, for signals that start at zero), two pairs set both. Returns { lin } | { k } | { error }. */
  function calibrate(p, pairs) {
    const ok = pairs.filter((x) => x.every(Number.isFinite)), [a, b] = ok, { lin, k } = p.was || { lin: linOf(p), k: perUnitOf(p) };
    if (!ok.length) return { error: $t("ใส่ค่าที่แสดงและค่าจริงอย่างน้อยหนึ่งจุด") };
    if (!b && (k || (lin && PARTS[p.type].prop)) && !(a[0] > 0 && a[1] > 0)) return { error: $t("ค่าที่แสดงและค่าจริงต้องมากกว่า 0") };
    if (k) return { k: short(k * a[0] / a[1]) };
    if (!lin) return { error: $t("ชิ้นส่วนนี้ไม่มีค่าสอบเทียบ") };
    const raw = ([shown]) => shown / lin[1] + lin[0];
    if (!b && PARTS[p.type].prop) return { lin: [lin[0], short(a[1] / (raw(a) - lin[0]))] };
    if (!b) return { lin: [short(raw(a) - a[1] / lin[1]), lin[1]] };
    if (a[0] === b[0] || a[1] === b[1]) return { error: $t("สองจุดต้องมีค่าที่แสดงต่างกันและค่าจริงต่างกัน") };
    const gain = (b[1] - a[1]) / (raw(b) - raw(a));
    return { lin: [short(raw(a) - a[1] / gain), short(gain)] };
  }
  /** Newest AiotNode version the parts ask for ("0.0.0" = any). */
  const needs = (parts) => parts.reduce((v, p) => (newer(PARTS[p.type]?.since || "0.0.0", v) ? PARTS[p.type].since : v), "0.0.0");

  // =====================================================================================
  // Boards
  // =====================================================================================
  const boardDefs = () => [LEGACY, ...(window.HW_BOARDS || []).filter((b) => b.id !== LEGACY.id)];
  const cache = new Map();

  // every other ESP32 model of the Arduino core (hw_models.js, loaded by the page when it is needed): id "core:<board id>"
  const ranges = (t) => String(t || "").split(",").filter(Boolean).flatMap((r) => { const [a, b = a] = r.split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  /** Board made from the core's pin list: GPIO numbers and names are the file's, the pin positions are not the product's.
   *  Pins the file does not name are listed too (unsure: the board may not bring them out). */
  function modelDef(key) {
    const H = window.HW_MODELS, m = H && String(key).startsWith("core:") ? H.models.find((x) => "core:" + x.id === key) : null;
    if (!m) return null;
    const chip = CHIPS[m.c] || {}, skip = new Set([...(chip.flash || []), ...(m.c === "esp32" ? [20] : [])]), all = ranges(H.gpio?.[m.c]);
    const real = (g) => g != null && (!all.length || all.includes(g));   // some files name numbers the chip does not have
    const io = Object.entries(m.p).map(([g, n]) => ({ gpio: +g, label: /^(IO|GPIO|G|D)?\d+$/.test(n) && +n.replace(/\D/g, "") === +g ? "IO" + g : `${n}/${g}`, named: true })).filter((x) => real(x.gpio) && !skip.has(x.gpio));
    const have = new Set(io.map((x) => x.gpio));
    for (const g of all) if (!have.has(g) && !skip.has(g) && !(chip.psram || []).includes(g)) io.push({ gpio: g, label: "IO" + g, unsure: true });
    io.sort((a, b) => a.gpio - b.gpio);
    const pw = (label, kind, note) => ({ label, gpio: null, kind, note }), half = Math.ceil(io.length / 2);
    const left = [pw("3V3", "3v3"), pw("EN", "en"), ...io.slice(0, half)], right = [pw("5V", "5v", $t("มีในบอร์ดที่จ่ายไฟทาง USB ตรวจกับบอร์ดจริง")), pw("GND", "gnd"), ...io.slice(half)];
    left.push(pw("GND", "gnd"));
    const rows = Math.max(left.length, right.length), h = Math.max(50, +(rows * 2.54 + 14).toFixed(1)), y0 = (h - (rows - 1) * 2.54) / 2;
    const put = (list, side, x) => list.map((p, i) => ({ kind: "gpio", ...p, x, y: +(y0 + i * 2.54).toFixed(2), dir: side, key: side + i }));
    const by = (n) => { const e = Object.entries(m.p).find(([, v]) => v === n); return e ? +e[0] : null; }, spi = { sck: by("SCK"), miso: by("MISO"), mosi: by("MOSI"), cs: by("SS") };
    return { id: key, name: m.n, maker: $t("ESP32 รุ่นอื่น"), chip: m.c, nf: m.nf, size_mm: [28, h], verified: false, model: true, module: chip.name || m.c, usb: "c", art: "generic",
      src: $t`ชื่อและเลขขาจากไฟล์ pins_arduino.h ของ Arduino core ${H.core} · ตำแหน่งขาในภาพไม่ใช่ตำแหน่งบนบอร์ดจริง`,
      led: real(m.led) ? { gpio: m.led } : m.rgb != null ? { rgb: m.rgb } : undefined,
      ...(real(m.sda) && real(m.scl) ? { i2c: { sda: m.sda, scl: m.scl } } : {}), ...(Object.values(spi).every((x) => x != null) ? { spi } : {}),
      pins: [...put(left, "L", 1.9), ...put(right, "R", 26.1)] };
  }

  function headerOf(def, chip) {
    const legacy = def === LEGACY;
    const raw = def.pins ? def.pins.map((p) => ({ ...p, side: p.key[0], i: +p.key.slice(1) }))
      : ["L", "R"].flatMap((side) => (side === "L" ? def.left : def.right).map((p, i) => ({ ...p, key: side + i, side, i })));
    const H = new Map();
    for (const h of raw) {
      const g = h.gpio;
      if (h.kind === "gpio" && g != null) {
        if (legacy) {
          h.adc1 = !!(h.adc && h.adc.startsWith("ADC1"));
          h.adc2 = !!(h.adc && h.adc.startsWith("ADC2"));
        } else {
          h.adc1 = !!chip.adc?.includes(g);
          h.adc2 = !!chip.adc2?.includes(g);
          if (h.input_only == null && chip.in_only?.includes(g)) h.input_only = true;
          if (!h.reserved) h.reserved = def.reserved?.[g] || (chip.flash?.includes(g) ? $t("ต่อกับหน่วยความจำแฟลชของโมดูล ใช้ไม่ได้")
            : chip.psram?.includes(g) && !h.named ? $t("ต่อกับ PSRAM ของโมดูล ใช้ไม่ได้") : undefined);
          if (h.named && chip.psram?.includes(g)) h.strap = $t("ใช้ไม่ได้ถ้าโมดูลเป็นรุ่น PSRAM แบบ Octal");
          if (!h.strap && chip.strap?.[g]) h.strap = chip.strap[g] + (chip.strap_unverified ? $t(" (ยังไม่ได้ตรวจกับเอกสาร)") : "");
          if (chip.usb?.includes(g)) h.usb = true;
          if (chip.uart0?.includes(g)) {
            h.console = true;
            if (chip.fw && !chip.usb && !h.reserved) h.reserved = $t("ขา Serial ที่ใช้ติดตั้งและตั้งค่าบอร์ดผ่าน USB ใช้ต่อชิ้นส่วนไม่ได้");   // the classic ESP32 has no other console
          }
        }
      }
      H.set(h.key, h);
    }
    return H;
  }

  /** What the chip can do on this GPIO, from its datasheet: [{ id, on, why }] · on = AiotNode can use it here, why = the reason when not.
   *  I2C, SPI and UART go through the GPIO matrix: any pin whose direction fits. */
  function capsOf(B, h) {
    const g = h.gpio, c = B.chip, esp = /^esp32/.test(B.def.chip || "esp32"), out = !h.input_only && !c.analog_only?.includes(g), list = [];
    const notUsed = $t("AiotNode ยังไม่ใช้ฟังก์ชันนี้"), put = (id, on = true, why = "") => list.push({ id, on: on && !h.reserved, why: h.reserved || why });
    if (!c.analog_only?.includes(g)) put("DI");
    if (out) put("DO");
    if (h.adc1) put("ADC1"); else if (h.adc2) put("ADC2", !B.wifi, B.wifi ? $t("อ่านค่าไม่ได้ขณะเปิด Wi-Fi") : "");
    if (c.dac?.includes(g)) put("DAC", false, notUsed);
    if (c.touch?.includes(g)) put("TOUCH", false, notUsed);
    if (out && (c.pwm ? c.pwm.includes(g) : c.pwm_ch)) put("PWM", false, notUsed);
    if (esp && out) { put("I2C"); put("SPI"); }
    if (esp && c.uarts) put("UART");
    if (c.jtag?.includes(g)) put("JTAG", false, $t("ขาดีบักของชิป"));
    return list;
  }

  function prefLists(B) {
    if (B.legacy) return LEGACY_PREF;
    const gp = [...B.HEADER.values()].filter((h) => h.kind === "gpio" && h.gpio != null && !h.reserved);
    const bus = new Set([B.i2c?.sda, B.i2c?.scl, B.spi?.sck, B.spi?.miso, B.spi?.mosi].filter((x) => x != null));
    const bad = (h) => (h.unsure ? 60 : 0) + (h.usb || h.console ? 40 : 0) + (h.strap ? 20 : 0) + (h.gpio === B.ledGpio ? 20 : 0) + (bus.has(h.gpio) ? 5 : 0);
    const order = (list, extra) => list.map((h, i) => [h, bad(h) + extra(h) + i / 1000]).sort((a, b) => a[1] - b[1]).map(([h]) => h.gpio);
    const adcUsable = (h) => h.adc1 || (h.adc2 && !B.wifi);
    return {
      out: order(gp.filter((h) => !h.input_only), (h) => (adcUsable(h) ? 3 : 0)),
      data: order(gp.filter((h) => !h.input_only), (h) => (adcUsable(h) ? 3 : 0)),
      in: order(gp, (h) => (h.input_only ? 10 : 0) + (adcUsable(h) ? 3 : 0)),
      inAny: order(gp, (h) => (h.input_only ? -1 : 0) + (adcUsable(h) ? 3 : 0)),
      analog: order(gp.filter(adcUsable), (h) => (h.adc1 ? 0 : 1)),
    };
  }

  function board(id) {
    const key = id || LEGACY.id;
    if (cache.has(key)) return cache.get(key);
    const def = boardDefs().find((b) => b.id === key) || modelDef(key);
    if (!def) return null;
    const chip = CHIPS[def.chip] || (def === LEGACY ? CHIPS.esp32 || { name: "ESP32", logic: 3.3, wifi: true } : { name: def.chip, logic: 3.3 });
    const HEADER = headerOf(def, chip);
    const B = {
      id: def.id, def, chip, legacy: def === LEGACY, HEADER, name: def.name, verified: def.verified !== false,
      logic: chip.logic || 3.3, wifi: !!chip.wifi,
      i2c: def.i2c || chip.i2c || { sda: 21, scl: 22 }, spi: def.spi || chip.spi || null,
      ledGpio: def === LEGACY ? (LEGACY.builtinLed ?? 2) : def.led?.gpio ?? null, ledLow: !!def.led?.low,
      limits: def.limits || {},
    };
    B.byGpio = new Map([...HEADER.values()].filter((h) => h.gpio != null && h.kind === "gpio").map((h) => [h.gpio, h]));
    const five = [...HEADER.values()].find((h) => h.kind === "5v");
    B.fiveHint = B.legacy ? $t("VIN (5 V จาก USB)") : five ? `${five.label} (5 V)` : $t("แหล่งจ่าย 5 V แยก");
    B.fiveLabel = B.legacy ? "VIN" : five ? five.label : "5V";
    const adc1 = [...B.byGpio.values()].filter((h) => h.adc1).map((h) => h.gpio).sort((a, b) => a - b);
    B.adc1Text = adc1.length ? `GPIO${adc1[0]}–${adc1[adc1.length - 1]}` : "";
    B.PREF = prefLists(B);
    for (const h of B.byGpio.values()) h.caps = capsOf(B, h);
    attachBoardRules(B);
    cache.set(key, B);
    return B;
  }

  function attachBoardRules(B) {
    const { HEADER, byGpio } = B;
    const railKeys = (kind) => [...HEADER.values()].filter((h) => h.kind === kind).map((h) => h.key);
    const fixedOf = (def) => (def.fixedGpio == null ? null : B.legacy ? def.fixedGpio : B.ledGpio);
    const hasDivider = (v, name) => (v.extras || []).some((e) => e.kind === "divider" && e.pin === name);

    /** Can the GPIO carry this kind of signal (Wi-Fi on when the chip has it)? { ok, why?, warn? } */
    function gpioVerdict(kind, h) {
      if (!h || h.gpio == null || h.kind !== "gpio") return { ok: false, why: $t("ขานี้ไม่ใช่ GPIO") };
      if (h.reserved) return { ok: false, why: `${h.label}: ${h.reserved}` };
      const inOnly = !!h.input_only;
      if (OUT_KINDS.has(kind) && inOnly) return { ok: false, why: $t`${h.label} (GPIO${h.gpio}) เป็นขารับเข้าอย่างเดียว ส่งออกไม่ได้` };
      if (kind === "in" && inOnly) return { ok: false, why: $t`${h.label} (GPIO${h.gpio}) ไม่มีตัวต้านทาน pull-up ภายใน ต่อปุ่มหรือหน้าสัมผัสแล้วค่าจะลอย เลือกขาอื่น` };   // the server refuses it too
      if (kind === "analog") {
        if (B.chip.adc === null) return { ok: false, why: $t`ยังไม่มีข้อมูลขาแอนะล็อกของ ${B.chip.name}` };
        if (h.adc2 && B.wifi) return { ok: false, why: $t`GPIO${h.gpio} เป็น ADC2 อ่านค่าไม่ได้ขณะเปิด Wi-Fi ${B.adc1Text ? $t`ใช้ ADC1 (${B.adc1Text})` : $t("และบอร์ดนี้ไม่มีขา ADC1 ออกมา")}` };
        if (!h.adc1 && !h.adc2) return { ok: false, why: $t`GPIO${h.gpio} ไม่มีวงจรอ่านแอนะล็อก (ADC)` };
      }
      const warn = [h.unsure && $t`${h.label}: ไฟล์ขาของบอร์ดนี้ไม่ได้ตั้งชื่อขานี้ ตรวจว่าบอร์ดจริงมีขานี้ออกมา`, h.strap && `${h.label} (GPIO${h.gpio}): ${h.strap}`,
        h.usb && $t`${h.label} เป็นขา USB ของชิป ใช้แล้วอัปโหลดและดูข้อความผ่าน USB ไม่ได้`,
        h.console && $t`${h.label} เป็นขา Serial ของบอร์ด ใช้แล้วแฟลชและดูข้อความยากขึ้น`].filter(Boolean);
      return { ok: true, warn: warn.length ? warn.join(" · ") : undefined };
    }

    /** Is the wire part pin -> header pin electrically right? */
    function connectVerdict(part, pin, h) {
      if (!h) return { ok: false, why: $t("ไม่พบขาบอร์ด") };
      const v = variantOf(part), name = PARTS[part.type].name;
      if (pin.type === "nc") return { ok: false, why: $t`ขา ${pin.name} ไม่ต้องต่อ (NC)` };
      if (pin.type === "gnd") return h.kind === "gnd" ? { ok: true } : { ok: false, why: $t`ขา ${pin.name} ต้องต่อ GND` };
      if (pin.type === "source") return ["5v", "vin", "vsys"].includes(h.kind) ? { ok: true } : { ok: false, why: $t`ขา ${pin.name} จ่ายไฟเข้าบอร์ด ต่อที่ขา 5V หรือ VIN` };
      if (pin.type === "power") {
        if (h.kind !== "3v3" && h.kind !== "5v") return { ok: false, why: $t`ขา ${pin.name} เป็นไฟเลี้ยง ต้องต่อ 3V3 หรือ ${B.fiveLabel} (5 V)` };
        const volts = RAIL_V[h.kind], [lo, hi] = supplyOf(B, v, pin);
        if (volts < lo - 0.05) return { ok: false, why: $t`${name} ใช้ไฟ ${lo}–${hi} V ต่อ ${h.label} (${volts} V) ไม่พอ ใช้ ${B.fiveHint}` };
        if (volts > hi + 0.05) return { ok: false, why: $t`${name} รับไฟได้สูงสุด ${hi} V ห้ามต่อ ${h.label} (${volts} V)` };
        if (h.kind === "5v" && pin.sets_logic && B.logic < 4.5) return { ok: false, why: $t`${name}: สัญญาณออกสูงเท่าไฟเลี้ยง ต่อ ${pin.name} ที่ 5 V แล้วสัญญาณเป็น 5 V เกินที่ขา ${B.chip.name} รับได้ (${B.logic} V) ใช้ 3V3` };
        return { ok: true };
      }
      if (h.kind !== "gpio") return { ok: false, why: $t`ขา ${pin.name} เป็นสัญญาณ ต้องต่อขา GPIO ไม่ใช่ ${h.label}` };
      if (pin.hi && pin.hi > B.logic + 0.3 && !(B.logic < 4.5 && hasDivider(v, pin.name)))
        return { ok: false, why: $t`${name}: ขา ${pin.name} ส่งสัญญาณ ${pin.hi} V เกินที่ขา ${B.chip.name} รับได้ (${B.logic} V) ต้องมีตัวแบ่งแรงดัน` };
      if (pin.max && pin.max < B.logic - 0.3) return { ok: false, why: $t`${name}: ขา ${pin.name} รับได้ไม่เกิน ${pin.max} V แต่บอร์ดนี้ส่งสัญญาณ ${B.logic} V ต้องมีโมดูลแปลงระดับสัญญาณคั่น` };
      return gpioVerdict(pin.kind, h);
    }

    function gpioOwners(parts, exceptUid) {   // gpio -> uid (bus lines are shared and not listed)
      const m = new Map();
      for (const p of parts) {
        if (p.uid === exceptUid) continue;
        for (const pin of pinsOf(p)) {
          if (pin.type !== "signal" || SHARED.has(pin.kind)) continue;
          const h = HEADER.get(wiresOf(p)[pin.name]);
          if (h && h.gpio != null) m.set(h.gpio, p.uid);
        }
        const f = fixedOf(PARTS[p.type]);
        if (f != null) m.set(f, p.uid);
      }
      return m;
    }
    function busOf(parts, kinds, dflt) {        // the lines a bus already uses, else the default
      for (const p of parts) {
        const v = pinsOf(p), w = wiresOf(p), got = {};
        for (const k of kinds) { const pin = v.find((x) => x.kind === k); const h = pin && HEADER.get(w[pin.name]); if (h) got[k] = h.gpio; }
        if (Object.keys(got).length) return { ...(dflt || {}), ...got };
      }
      return null;
    }
    const I2C = ["sda", "scl"], SPI = ["sck", "miso", "mosi"];
    const usesKind = (parts, kinds) => parts.some((x) => pinsOf(x).some((q) => kinds.includes(q.kind)));

    /** Wires only the pins still open. side: the part's side, for the nearest GND. Returns pins wired. */
    function autoWire(parts, part, side = "L") {
      let n = 0;
      const v = variantOf(part), w = wiresOf(part);
      const used = gpioOwners(parts, part.uid);
      const others = parts.filter((x) => x.uid !== part.uid);
      const i2c = busOf(others, I2C, B.i2c) || busOf([part], I2C, B.i2c) || B.i2c;
      const spi = busOf(others, SPI, B.spi) || busOf([part], SPI, B.spi) || B.spi || {};
      const busPins = [...(usesKind(parts, I2C) ? [i2c.sda, i2c.scl] : []), ...(usesKind(parts, SPI) ? [spi.sck, spi.miso, spi.mosi] : [])].filter((g) => g != null);
      for (const pin of v.pins) {
        if (w[pin.name] || pin.type === "nc") continue;
        let key = null;
        if (pin.type === "gnd") {
          const g = railKeys("gnd");
          key = g.find((k) => k[0] === side) || g[0];
        } else if (pin.type === "source") {
          key = [...railKeys("5v"), ...railKeys("vin"), ...railKeys("vsys")][0] || null;
        } else if (pin.type === "power") {
          const [lo, hi] = supplyOf(B, v, pin);
          const fits = (r) => lo <= RAIL_V[r] + 0.05 && hi >= RAIL_V[r] - 0.05;
          const order = B.logic >= 4.5 ? ["5v", "3v3"] : ["3v3", "5v"];
          const rail = order.find((r) => fits(r) && railKeys(r).length);
          key = rail ? railKeys(rail).find((k) => k[0] === side) || railKeys(rail)[0] : null;
        } else if ((I2C.includes(pin.kind) || SPI.includes(pin.kind)) && byGpio.has((I2C.includes(pin.kind) ? i2c : spi)[pin.kind])
          && connectVerdict(part, pin, byGpio.get((I2C.includes(pin.kind) ? i2c : spi)[pin.kind])).ok) {
          key = byGpio.get((I2C.includes(pin.kind) ? i2c : spi)[pin.kind]).key;   // the bus in use, else the board's default pins
        } else {
          const list = B.PREF[PREF_OF[pin.kind] || (pin.kind === "sda" || pin.kind === "scl" ? "out" : "inAny")] || B.PREF.inAny;
          const ok = list.map((g) => byGpio.get(g)).filter((h) => h && !used.has(h.gpio) && !busPins.includes(h.gpio) && connectVerdict(part, pin, h).ok);
          const best = ok.find((h) => h.side === side) || ok[0];
          key = best ? best.key : null;
        }
        if (key && connectVerdict(part, pin, HEADER.get(key)).ok) {
          w[pin.name] = key;
          const h = HEADER.get(key);
          if (h.gpio != null) { if (SHARED.has(pin.kind)) busPins.push(h.gpio); else used.set(h.gpio, part.uid); }
          n++;
        }
      }
      return n;
    }

    /** What this design cannot do yet with the firmware on the web: { ok, board: [text], parts: [{ uid, text }] } */
    function install(parts) {
      const out = { ok: true, board: [], parts: [] };
      if (FLASHABLE.has(B.def.chip || "esp32") && !B.flash) {
        out.ok = false;
        out.board.push(B.def.nf === "opi" ? $t("บอร์ดนี้ใช้หน่วยความจำแฟลชแบบ Octal ไฟล์ติดตั้งบนเว็บใช้ไม่ได้ ออกแบบสายได้อย่างเดียว") : $t`แฟลชของบอร์ดนี้มี ${B.def.nf.replace("MB", " MB")} ไฟล์ติดตั้งต้องใช้ 4 MB ขึ้นไป ออกแบบสายได้อย่างเดียว`);
      } else if (!B.flash) {
        out.ok = false;
        out.board.push(B.chip.fw ? $t`ยังไม่มีไฟล์เฟิร์มแวร์ AiotNode สำหรับ ${B.chip.name} บนเว็บ ออกแบบสายได้อย่างเดียว`
          : $t`ยังไม่มีเฟิร์มแวร์ AiotNode สำหรับ ${B.chip.name} ออกแบบสายได้อย่างเดียว`);
      }
      for (const p of parts) {
        const d = PARTS[p.type], fp = fwParts(p.type);
        if (fp.some((x) => !x.fw)) out.parts.push({ uid: p.uid, text: $t`${d.name}: ยังไม่มีไดรเวอร์ในเฟิร์มแวร์ ใช้ดูการต่อสายอย่างเดียว` });
        else if (fp.some((x) => !FW_TYPES.has(x.fw)) || (d.since && newer(d.since, FW))) out.parts.push({ uid: p.uid, text: $t`${d.name}: ต้องใช้ AiotNode ${d.since && newer(d.since, FW) ? d.since : $t("รุ่นถัดไป")} (ตอนนี้ ${FW}) ค่ายังไม่ขึ้นระบบ` });
      }
      if (out.parts.length) out.ok = false;
      return out;
    }

    /** Reason when no pin of this board can take the part's pin (5 V board and a 3.3 V sensor, no ADC, no 5 V pin ...), else null */
    const dead = new Map();
    function noWay(part, pin) {
      const k = `${part.type}|${part.variant}|${pin.name}`;
      if (dead.has(k)) return dead.get(k);
      const all = [...HEADER.values()], name = PARTS[part.type].name;
      let why = null;
      if (!all.some((h) => connectVerdict(part, pin, h).ok)) {
        const near = all.filter((h) => (pin.type === "signal" ? h.kind === "gpio" && !h.reserved && !(pin.kind === "analog" && !h.adc1 && !h.adc2)
          : pin.type === "power" ? h.kind === "3v3" || h.kind === "5v" : h.kind === pin.type));
        why = near.map((h) => connectVerdict(part, pin, h).why).find(Boolean)
          || (pin.type === "signal" && pin.kind === "analog" ? $t("บอร์ดนี้ไม่มีขาอ่านแอนะล็อก (ADC)") : pin.type === "power" ? $t("บอร์ดนี้ไม่มีขาจ่ายไฟที่ใช้ได้") : $t("บอร์ดนี้ไม่มีขาที่ต่อได้"));
        why = $t`${name}: ต่อขา ${pin.name} กับบอร์ดนี้ไม่ได้ · ${why.replace(`${name}: `, "")}`;
      }
      dead.set(k, why);
      return why;
    }

    /** problems: [{ level: "error"|"warn", uid, text }] */
    function check(parts) {
      const out = [];
      const owners = new Map(), keys = new Map(), addrs = new Map();
      const buses = { i2c: new Set(), spi: new Set() };
      let rail3v3 = 0;
      for (const p of parts) {
        const def = PARTS[p.type], v = variantOf(p), w = wiresOf(p), open = [];
        for (const pin of v.pins) {
          if (pin.type === "nc") continue;
          const h = HEADER.get(w[pin.name]);
          if (!h) { const why = noWay(p, pin); if (why) out.push({ level: "error", uid: p.uid, text: why }); else open.push(pin.name); continue; }
          const vd = connectVerdict(p, pin, h);
          if (!vd.ok) out.push({ level: "error", uid: p.uid, text: `${def.name}: ${vd.why}` });
          else if (vd.warn) out.push({ level: "warn", uid: p.uid, text: `${def.name}: ${vd.warn}` });
          if (pin.type === "power" && h.kind === "3v3") rail3v3 += v.current_ma || 0;
          if (pin.type === "signal" && h.gpio != null && !SHARED.has(pin.kind)) {
            if (owners.has(h.gpio) && owners.get(h.gpio) !== p.uid) out.push({ level: "error", uid: p.uid, text: $t`GPIO${h.gpio} ถูกใช้ซ้ำ (สัญญาณ 2 ชิ้นต่อขาเดียวกัน)` });
            owners.set(h.gpio, p.uid);
          }
        }
        if (open.length) out.push({ level: "error", uid: p.uid, text: $t`${def.name}: ยังไม่ได้ต่อขา ${open.join(", ")}` });
        const f = fixedOf(def);
        if (def.fixedGpio != null && f == null) out.push({ level: "error", uid: p.uid, text: $t`${def.name}: บอร์ดนี้ไม่มี LED ธรรมดาบนบอร์ด ใช้ LED ต่อภายนอก` });
        if (f != null) {
          if (owners.has(f) && owners.get(f) !== p.uid) out.push({ level: "error", uid: p.uid, text: $t`GPIO${f} ต่อกับ LED บนบอร์ดอยู่แล้ว` });
          owners.set(f, p.uid);
        }
        for (const [bus, kinds] of [["i2c", I2C], ["spi", SPI]]) {
          const ps = kinds.map((k) => v.pins.find((x) => x.kind === k)).filter(Boolean);
          if (ps.length && ps.every((x) => w[x.name])) buses[bus].add(ps.map((x) => HEADER.get(w[x.name]).gpio).join("/"));
        }
        const a = v.i2c_addr?.[0];
        if (a && v.pins.some((x) => x.kind === "sda" && w[x.name])) {
          if (addrs.has(a)) out.push({ level: "error", uid: p.uid, text: $t`${def.name}: ที่อยู่ I²C ${a} ซ้ำกับอีกตัว · ${v.addr_note || $t("เปลี่ยนที่อยู่ของตัวใดตัวหนึ่ง")}` });
          addrs.set(a, p.uid);
        }
        for (const n of v.warn || []) out.push({ level: "warn", uid: p.uid, text: `${def.name}: ${n}` });
        for (const t of p.tags) {
          if (!/^[a-z][a-z0-9_]{0,39}$/.test(t.key)) out.push({ level: "error", uid: p.uid, text: $t`ชื่อค่า "${t.key}" ใช้ไม่ได้ (a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร)` });
          if (keys.has(t.key)) out.push({ level: "error", uid: p.uid, text: $t`ชื่อค่า ${t.key} ซ้ำกัน · เปลี่ยนชื่อในช่อง "ชื่อค่า"` });
          keys.set(t.key, p.uid);
        }
      }
      if (buses.i2c.size > 1) out.push({ level: "error", uid: null, text: $t`อุปกรณ์ I²C ต้องใช้ SDA/SCL คู่เดียวกัน (ตอนนี้ ${[...buses.i2c].join(", ")})` });
      if (buses.spi.size > 1) out.push({ level: "error", uid: null, text: $t`อุปกรณ์ SPI ต้องใช้ SCK/MISO/MOSI ชุดเดียวกัน (ตอนนี้ ${[...buses.spi].join(", ")})` });
      for (const set of [buses.i2c, buses.spi]) for (const b of set) for (const g of b.split("/").map(Number))
        if (owners.has(g)) out.push({ level: "error", uid: owners.get(g), text: $t`GPIO${g} เป็นสายบัส (${set === buses.i2c ? "I²C" : "SPI"}) อยู่แล้ว` });
      const budget = B.limits?.rail_3v3_parts_ma;
      if (budget && rail3v3 > budget) out.push({ level: "warn", uid: null, text: $t`ชิ้นส่วนบน 3V3 กินไฟรวมราว ${rail3v3} mA เกินที่บอร์ดแบ่งให้ได้ปลอดภัย (~${budget} mA) ใช้แหล่งจ่ายแยก` });
      if (parts.filter((p) => p.type === "led_builtin").length > 1) out.push({ level: "error", uid: null, text: $t("มี LED บนบอร์ดได้ดวงเดียว") });
      if (toNodeConfig(parts).parts.length > 24) out.push({ level: "error", uid: null, text: $t("ใส่ได้ไม่เกิน 24 ชิ้นส่วน (โมดูลหลายช่องนับเป็นช่องละชิ้น)") });
      const serial = parts.filter((p) => pinsOf(p).some((x) => x.kind === "urx" || x.kind === "utx"));
      if (B.chip.uarts && serial.length > B.chip.uarts) out.push({ level: "error", uid: serial[B.chip.uarts].uid, text: $t`${B.chip.name} มีพอร์ต Serial (UART) ให้ชิ้นส่วน ${B.chip.uarts} พอร์ต แต่ผังใช้ ${serial.length}` });
      if (parts.length && !parts.some((p) => p.tags.length)) out.push({ level: "warn", uid: null, text: $t("ยังไม่มีค่าที่จะส่งขึ้นระบบ") });
      const ins = install(parts);
      for (const t of ins.board) out.push({ level: "warn", uid: null, text: t });
      for (const x of ins.parts) out.push({ level: "warn", uid: x.uid, text: x.text });
      return out;
    }

    /** The settings the board runs (gateways.node_config). Wiring and positions ride along for the diagram.
     *  A module that is several firmware parts (relay2 ...) becomes several entries; the first keeps the diagram. */
    function toNodeConfig(parts, opt = {}) {
      const list = [];
      for (const p of parts) {
        const def = PARTS[p.type], v = variantOf(p);
        const gpioOf = (name) => { const h = HEADER.get(wiresOf(p)[name]); return h ? h.gpio : undefined; };
        const view = { x: Math.round(p.x || 0), y: Math.round(p.y || 0), unit: p.unit, wires: { ...wiresOf(p) }, ...(p.bends && Object.keys(p.bends).length ? { bends: p.bends } : {}), tags: p.tags.map(({ hi, lo, show, ...t }) => t) };   // alarm limits belong to the tag table
        const fp = fwParts(p.type);
        if (fp.length > 1 || fp[0].pins) {
          const first = list.length;
          fp.forEach((x, i) => {
            const pins = {};
            for (const [role, pinName] of Object.entries(x.pins || {})) { const g = gpioOf(pinName); if (g != null) pins[role] = g; }
            const t = x.tag != null ? p.tags[x.tag] : null;
            list.push({ type: x.fw, pins, mode: p.mode || undefined, inv: v.active_low ? true : undefined, keys: t ? [t.key] : [],
              view: i === 0 ? { ...view, src: { type: p.type, variant: p.variant } } : { part_of: first } });
          });
          continue;
        }
        const pins = {};
        const f = fixedOf(def);
        if (f != null) pins[def.fixedRole || "led"] = f;
        for (const pin of v.pins) {
          if (pin.type !== "signal") continue;
          const g = gpioOf(pin.name);
          if (g != null) pins[pin.role] = g;
        }
        const inv = def.fixedGpio != null ? (B.ledLow || undefined) : (v.active_low ? true : undefined);
        list.push({ type: fp[0].fw || p.type, variant: p.variant, pins, mode: p.mode || undefined, inv, addr: v.addr, lin: linOf(p) || undefined, k: perUnitOf(p) || undefined,
          keys: p.tags.map((t) => t.key), view: fp[0].fw && fp[0].fw !== p.type ? { ...view, src: { type: p.type, variant: p.variant } } : view });
      }
      return { board: B.id, chip: B.def.chip || "esp32", read_ms: opt.readMs ?? 2000, send_ms: opt.sendMs ?? 10000, blink_ms: opt.blinkMs ?? 1000, parts: list };
    }

    /** Rebuilds a diagram from node_config (when the design was saved by this page). */
    function fromNodeConfig(cfg) {
      const parts = [];
      let seq = 0;
      for (const x of (cfg && Array.isArray(cfg.parts) ? cfg.parts : [])) {
        if (x?.view?.part_of != null) continue;
        const type = x?.view?.src?.type || x?.type, def = PARTS[type];
        if (!def) continue;
        const variant = x.view?.src?.variant ?? x.variant;
        const p = { uid: "p" + (++seq), type, variant: def.variants[variant] ? variant : def.defaultVariant,
          x: x.view?.x ?? 40, y: x.view?.y ?? 40, ...(x.view?.unit ? { unit: x.view.unit } : {}), ...(x.view?.bends ? { bends: x.view.bends } : {}), mode: x.mode || def.defaultMode || null,
          tags: Array.isArray(x.view?.tags) ? x.view.tags.map((t) => ({ ...t })) : def.tags.map((t, i) => ({ ...t, key: x.keys?.[i] || t.key })),
          wires: {} };
        if (Array.isArray(x.lin) && String(x.lin) !== String(linOf(p))) p.lin = x.lin.map(Number);   // the user's calibration
        if (x.k && x.k !== perUnitOf(p)) p.k = Number(x.k);
        if (x.view?.wires) { for (const [k, v] of Object.entries(x.view.wires)) if (HEADER.has(v)) p.wires[k] = v; }
        else for (const pin of pinsOf(p)) { if (pin.type === "signal" && x.pins?.[pin.role] != null) { const h = byGpio.get(Number(x.pins[pin.role])); if (h) p.wires[pin.name] = h.key; } }
        parts.push(p);
      }
      return { parts, seq, board: cfg?.board || null, readMs: cfg?.read_ms, sendMs: cfg?.send_ms, blinkMs: cfg?.blink_ms };
    }

    function newPart(parts, type, seq, x = 40, y = 40) {
      const def = PARTS[type];
      if (!def) return null;
      const part = { uid: "p" + seq, type, variant: def.defaultVariant, x, y, mode: def.defaultMode || null, wires: {}, tags: def.tags.map((t) => ({ ...t })) };
      const taken = new Set(parts.flatMap((p) => p.tags.map((t) => t.key)));   // second LED -> led2
      part.tags.forEach((t) => { if (taken.has(t.key)) { let n = 2; while (taken.has(t.key + n)) n++; t.key = t.key + n; t.name = `${t.name} ${n}`; } });
      return part;
    }

    /** Parts drawn on another board (old = its rules): a signal stays on the same GPIO number, a supply pin on the same kind
     *  of rail, and only where it is right on this board too. The other wires are taken off. */
    function adopt(old, parts) {
      const rail = (h) => { const l = [...HEADER.values()].filter((x) => x.kind === h.kind || (["5v", "vin", "vsys"].includes(h.kind) && h.kind !== "vin" && x.kind === "5v")); return l.find((x) => x.side === h.side) || l[0]; };
      for (const p of parts) {
        const was = wiresOf(p), w = (p.wires = {});
        for (const pin of pinsOf(p)) {
          const h = old.HEADER.get(was[pin.name]), now = h && (h.gpio != null && h.kind === "gpio" ? byGpio.get(h.gpio) : rail(h));
          if (now && connectVerdict(p, pin, now).ok) w[pin.name] = now.key;
        }
      }
      return parts;
    }

    Object.assign(B, { PARTS, BOARD: B.def, gpioVerdict, connectVerdict, autoWire, check, install, toNodeConfig, fromNodeConfig, newPart, adopt,
      flash: FLASHABLE.has(B.def.chip || "esp32") && !B.def.nf, owners: gpioOwners, shared: (kind) => SHARED.has(kind), fwParts });
  }

  // =====================================================================================
  // PLC (24 V field wiring)
  // =====================================================================================
  // design: { model, ext24?: bool (the panel has its own 24 V supply; else the PLC's service supply feeds the 24 V rail),
  //           addons: ["4ad", ...], jumpers: { terminalKey: target }, devices: [{ uid, key, variant, x, y, wires: { pinName: target }, tags }] }
  // target: a PLC terminal key ("X0", "COM0", "24V", "4ad1:V1+") or a terminal rail of the panel: "@+24V" "@0V" (24 V DC), "@L" "@N" "@PE" (mains)
  // 24 V is distributed by the rails: PLC terminals 24V / 0V -> rails (jumpers) -> sensors, input common, loads.
  // Input common (S/S, COM, 1M ...) wired to +24 V = sink input (NPN sensors, a contact's other end to 0 V);
  // wired to 0 V = source input (PNP sensors, a contact's other end to +24 V). Mitsubishi's naming; the page shows the wiring.
  const BUSES = { "@+24V": "+24", "@0V": "0V", "@L": "L", "@N": "N", "@PE": "PE" };
  const BUS_TH = { "+24": "+24 V", "0V": "0 V", L: $t("L (ไฟบ้าน)"), N: $t("N (ไฟบ้าน)"), PE: $t("สายดิน PE") };
  const plcCache = new Map();

  function plc(modelId) {
    const P = window.HW_PLC;
    if (!P) return null;
    const M = P.byId.get(modelId);               // the catalogue, or a custom PLC the page registered there
    if (!M) return null;
    if (plcCache.get(modelId)?.model === M) return plcCache.get(modelId);
    const DEV = P.devices, ADD = P.addons || {};
    // inputs and outputs in the order of their numbers: on a two-row terminal block X0 X2 X4 … stand in one row and X1 X3 X5 … in the other
    const inOrder = (a, b) => {
      const p = a.name.split(/[.\/-]/), q = b.name.split(/[.\/-]/);
      for (let i = 0; i < Math.max(p.length, q.length); i++) { const u = p[i] ?? "", v = q[i] ?? ""; if (u !== v) return u.length - v.length || (u < v ? -1 : 1); }
      return 0;
    };
    const sorted = { x: M.pins.filter((p) => p.kind === "x").sort(inOrder), y: M.pins.filter((p) => p.kind === "y").sort(inOrder) }, nth = { x: 0, y: 0 };
    const base = new Map(M.pins.map((p) => (sorted[p.kind] ? sorted[p.kind][nth[p.kind]++] : p)).map((p) => [p.key, p]));
    // output groups: com = terminal key (a name can repeat, e.g. COM0 of the inputs and COM0 of the outputs), comName = printed name
    const comKeyOf = (name) => (M.pins.find((p) => (p.kind === "com" || p.kind === "com0") && p.name === name) || M.pins.find((p) => p.key === name) || { key: name }).key;
    const GROUPS = (M.groups || []).map((g, i) => ({ ...g, i, com: comKeyOf(g.com), comName: g.com }));
    const groupOf = new Map();
    GROUPS.forEach((g) => g.ys.forEach((y) => groupOf.set(y, g)));
    const devOf = (d) => DEV[d.key];
    const dvar = (d) => { const x = devOf(d); return x.variants[d.variant] || x.variants[x.def]; };
    const dpins = (d) => dvar(d).pins || devOf(d).pins || [];
    const loadOf = (d) => dvar(d).load || devOf(d).load || null;
    const maOf = (d) => dvar(d).ma ?? devOf(d).ma ?? 0;
    const tagsOf = (d) => dvar(d).tags || devOf(d).tags || [];
    const svc = M.pins.filter((p) => p.kind === "p24s").map((p) => p.key);
    const svc0 = M.pins.filter((p) => p.kind === "p0s").map((p) => p.key);
    const hasSvc = M.supply === "ac" && svc.length > 0;

    let lastT = null;
    const portsOf = (d) => devOf(d)?.ports || [];
    function terminals(design) {     // every terminal key -> pin (base + adapters + the sockets of LAN switches); do not change the map
      const id = (design.addons || []).join() + "|" + (design.devices || []).filter((d) => portsOf(d).length).map((d) => `${d.uid}:${d.key}`).join();
      if (lastT?.id === id) return lastT.T;
      const T = new Map(base);
      const count = {};
      for (const a of design.addons || []) {
        const A = ADD[a]; if (!A) continue;
        const n = (count[a] = (count[a] || 0) + 1);
        for (const [name, kind, ch] of A.t) T.set(`${a}${n}:${name}`, { key: `${a}${n}:${name}`, name, kind, ch, addon: a, idx: n });
      }
      for (const d of design.devices || []) for (const port of portsOf(d)) T.set(`${d.uid}:${port}`, { key: `${d.uid}:${port}`, name: $t`${devOf(d).short || devOf(d).name} พอร์ต ${port}`, kind: "eth", dev: d.uid });
      lastT = { id, T };
      return T;
    }
    const R24 = "@+24V", R0 = "@0V";
    const external = (design) => !hasSvc || !!design.ext24;                                   // 24 V comes from a supply of the panel
    const railFed = (design) => !external(design) && svc.some((k) => design.jumpers?.[k] === R24);   // ... or from the PLC's own terminals
    const com0 = M.pins.filter((p) => p.kind === "com0").map((p) => p.key);                   // 0 V of a source output circuit (3M, V−)
    /** The other wire of a contact or load of two wires when either of them may go to the PLC, else undefined */
    const endOf = (d, pin) => (pin.swap || pin.pol ? dpins(d).find((q) => q !== pin && (q.swap || q.pol) && (q.el || 0) === (pin.el || 0)) : undefined);
    /** Potential of a rail or of the PLC's own 24 V terminals; null for every other terminal */
    const railPot = (T, t) => (t in BUSES ? BUSES[t] : { p24s: "+24", p0s: "0V" }[T.get(t)?.kind] || null);
    /** Which end of a load or contact a signal terminal takes: "+" (current comes out of it), "−" (current goes into it), null while its common is open */
    function signOf(design, tp) {
      if (tp.kind === "x") return { sink: "+", source: "−" }[inMode(design, tp)] || null;
      if (M.out !== "relay") return M.out === "sink" ? "−" : "+";
      return { "0V": "−", "+24": "+" }[comSupply(design, groupOf.get(tp.name))] || null;
    }
    /** The rail the other end of a contact or load needs when one end is on this terminal, null while the common is open */
    function across(design, tp, ld) {
      if (tp.kind === "y" && ld?.v === "ac") return { L: "N", N: "L" }[comSupply(design, groupOf.get(tp.name))] || null;
      return { "+": "0V", "−": "+24" }[signOf(design, tp)] || null;
    }
    /** The device whose own supply feeds this output group (the control terminals of a drive), or undefined */
    const feeder = (design, g) => (g ? design.devices.find((d) => DEV[d.key] && loadOf(d)?.iso && Object.values(d.wires || {}).some((t) => t === g.com || g.ys.includes(t))) : undefined);
    const pointLimit = (tp) => (M.limits?.first && parseInt(tp.name.slice(1), 8) < M.limits.first.n ? M.limits.first.a : M.limits?.point || 0);
    const ANALOG = { ai: "aic", aiv: "aic", aii: "aic", ao: "aoc", aoi: "aoc" };          // analog terminal -> the kind of its common
    const sameCh = (a, b) => (a.addon ? b.addon === a.addon && b.idx === a.idx && b.ch === a.ch : !b.addon);
    /** The common of an analog terminal: of its own channel on an adapter, else the one of the PLC */
    const commonOf = (T, tp) => [...T.values()].find((p) => p.kind === ANALOG[tp.kind] && sameCh(tp, p));
    /** V+ and I+ of an adapter's channel are one channel: the other one of the two */
    const twinOf = (T, tp) => (tp.addon && ANALOG[tp.kind] ? [...T.values()].find((p) => p !== tp && ANALOG[p.kind] && sameCh(tp, p)) : undefined);

    /** Potential of a target: "+24" | "0V" | "L" | "N" | "PE" | null (a signal terminal) */
    function pot(design, t) {
      if (t in BUSES) return BUSES[t];
      const p = terminals(design).get(t);
      if (!p) return null;
      if (p.kind === "p24s") return "+24";
      if (p.kind === "p0s") return "0V";
      if (p.kind === "PE") return "PE";
      const j = design.jumpers?.[t];
      return j && j !== t ? pot({ ...design, jumpers: { ...design.jumpers, [t]: undefined } }, j) : null;
    }
    /** "sink" | "source" | null for one input */
    function inMode(design, x) {
      if (!x?.ss || !base.has(x.ss)) return M.inFixed || M.inPref || null;
      const v = pot(design, x.ss);
      return v === "+24" ? "sink" : v === "0V" ? "source" : M.inFixed || null;
    }
    function comSupply(design, g) {   // what the group's COM is wired to
      return g ? pot(design, g.com) : null;
    }

    /** Wire from a PLC terminal to a rail (or to the PLC's own 24 V terminals). { ok, why? } */
    function jumperVerdict(design, key, target) {
      const tp = terminals(design).get(key), no = (why) => ({ ok: false, why });
      if (!tp) return no($t("ไม่พบขั้วนี้"));
      const v = pot({ ...design, jumpers: { ...design.jumpers, [key]: undefined } }, target);
      const want = { L: ["L"], N: ["N"], PE: ["PE"], dcp: ["+24"], dcn: ["0V"], p24s: ["+24"], p0s: ["0V"], ss: ["+24", "0V"], com0: ["0V"], aic: ["0V"], aoc: ["0V"],
        com: M.out === "relay" ? ["+24", "0V", "L", "N"] : M.out === "source" ? ["+24"] : ["0V"] }[tp.kind];
      if (!want) return no($t`ขั้ว ${tp.name} เป็นสัญญาณ ต่อผ่านอุปกรณ์ ไม่ต่อเข้ารางไฟโดยตรง`);
      if (!v) return no($t`ขั้ว ${tp.name} ต้องต่อเข้ารางไฟ ${want.map((x) => BUS_TH[x]).join($t(" หรือ "))}`);
      if (!want.includes(v)) return no($t`ขั้ว ${tp.name} ต่อ ${BUS_TH[v]} ไม่ได้ ต้องต่อ ${want.map((x) => BUS_TH[x]).join($t(" หรือ "))}`);
      const own = tp.kind === "com" && design.devices.find((d) => DEV[d.key] && dpins(d).some((q) => q.k === "ycom" && d.wires?.[q.n] === key));
      if (own) return no($t`${tp.name} ใช้ไฟจากขั้วควบคุมของ${devOf(own).short || devOf(own).name} ห้ามต่อเข้ารางไฟ`);
      if (tp.kind === "p24s" && target === R24 && design.ext24) return no($t`ห้ามต่อขั้ว ${tp.name} ของ PLC ขนานกับแหล่งจ่าย 24 V แยก`);
      if (tp.kind === "ss" && M.inFixed && (M.inFixed === "sink") !== (v === "+24")) return no($t`รุ่นนี้รับอินพุตแบบ${M.inFixed === "sink" ? $t("ซิงก์") : $t("ซอร์ส")}อย่างเดียว ${tp.name} ต้องต่อ ${M.inFixed === "sink" ? "+24 V" : "0 V"}`);
      return { ok: true };
    }

    /** A signal wire on an input: is the sensor of the right polarity, and can the input count its pulses? */
    function inputVerdict(design, d, pin, tp) {
      const name = devOf(d).name, mode = inMode(design, tp);
      const wrong = (has, can) => ({ ok: false, why: M.inFixed ? $t`${name}: PLC รุ่นนี้รับเฉพาะเซนเซอร์ ${can} ใช้รุ่น ${has} ไม่ได้`
        : $t`${name}: เซนเซอร์ ${has} ใช้กับอินพุตที่ต่อ ${tp.ss || $t("คอมมอน")} กับ ${has === "NPN" ? "0 V" : "+24 V"} ไม่ได้ ต่อ ${tp.ss || $t("คอมมอน")} กับ ${has === "NPN" ? "+24 V" : "0 V"} หรือใช้รุ่น ${can}` });
      if (pin.out === "npn" && mode === "source") return wrong("NPN", "PNP");
      if (pin.out === "pnp" && mode === "sink") return wrong("PNP", "NPN");
      if (devOf(d).hs && M.hs && pin.ph == null && parseInt(tp.name.slice(1), 8) >= M.hs.one) return { ok: true, warn: $t`${name}: ใช้ X0–X${(M.hs.one - 1).toString(8)} สำหรับนับพัลส์ความเร็วสูง` };
      return { ok: true };
    }
    /** A load on an output: kind of output, current, and what else the output group carries */
    function outputVerdict(design, d, pin, tp) {
      const ld = loadOf(d), name = devOf(d).name, no = (why) => ({ ok: false, why: `${name}: ${why}` });
      if (ld?.v === "ac" && M.out !== "relay") return no($t("เอาต์พุตทรานซิสเตอร์สั่งโหลดไฟ AC ไม่ได้ ใช้ PLC เอาต์พุตรีเลย์ หรือ SSR/รีเลย์คั่น"));
      if (ld?.trans && M.out === "relay") return no($t("ต้องใช้ PLC เอาต์พุตทรานซิสเตอร์ เอาต์พุตรีเลย์ส่งพัลส์ไม่ได้"));
      if (ld?.only && ld.only !== M.out) return no($t`แบบนี้ใช้กับเอาต์พุต${P.OUT_TH[ld.only]} PLC นี้เป็น${P.OUT_TH[M.out]} เลือกแบบให้ตรงกัน`);
      const ma = ld?.ma || 0, lim = pointLimit(tp);
      if (lim && ma > lim * 1000) return no($t`กินกระแส ${ma} mA เกินที่ ${tp.name} รับได้ (${lim} A ต่อจุด) ใช้รีเลย์คั่น`);
      const g = groupOf.get(tp.name), cs = comSupply(design, g), other = g && feeder(design, g);
      if (other && other !== d) return no($t`กลุ่ม ${g.comName} ใช้ไฟจากขั้วควบคุมของ${devOf(other).short || devOf(other).name} ใช้กลุ่มอื่น`);
      if (ld?.iso && g) {
        if (cs || usedGroup(design, g, d.uid)) return no($t`ต้องใช้กลุ่ม COM แยก กลุ่ม ${g.comName} มีโหลดอื่นหรือต่อรางไฟอยู่`);
        if (dpins(d).some((q) => q !== pin && terminals(design).get(d.wires?.[q.n])?.kind === "y" && groupOf.get(d.wires[q.n]) !== g)) return no($t("เอาต์พุตทุกเส้นต้องอยู่กลุ่ม COM เดียวกัน"));
      } else if (M.out === "relay" && cs && ld && (cs === "L" || cs === "N") !== (ld.v === "ac"))
        return no($t`${g.comName} ต่อกับ ${BUS_TH[cs]} อยู่แล้ว ใช้กับโหลด ${ld.v === "ac" ? "AC" : "DC"} ไม่ได้ ใช้กลุ่มอื่น`);
      if (pin.fast && M.hs && parseInt(tp.name.slice(1), 8) >= M.hs.out) return { ok: true, warn: $t`${name}: ขา ${pin.n} ต้องต่อเอาต์พุตพัลส์ความเร็วสูง Y0–Y${M.hs.out - 1}` };
      return { ok: true };
    }
    /** The wire across from the signal (a contact's, a load's or a shared common) on a rail: must be the side the current needs */
    function railVerdict(design, d, pin, rail) {
      const T = terminals(design), sig = pin.k[0], ld = loadOf(d), name = devOf(d).name, no = (why) => ({ ok: false, why: `${name}: ${why}` });
      const ac = sig === "y" && ld?.v === "ac", mate = endOf(d, pin);
      if (!(ac ? ["L", "N"] : ["+24", "0V"]).includes(rail)) return no(sig === "x" ? $t`ขา ${pin.n} เป็นอีกข้างของหน้าสัมผัส ต้องต่อ +24 V หรือ 0 V` : ac ? $t("โหลดไฟ AC อีกข้างต้องต่อ N (หรือ L)") : $t("โหลด 24 V DC อีกข้างต้องต่อ +24 V หรือ 0 V"));
      if (pin.pol && rail !== { "+": "+24", "−": "0V" }[pin.pol]) return no($t`ขา ${pin.n} เป็นขั้ว${pin.pol === "+" ? $t("บวก ต่อ 0 V") : $t("ลบ ต่อ +24 V")} ไม่ได้`);
      const on = (mate ? [mate] : dpins(d).filter((q) => q.k === sig)).map((q) => T.get(d.wires?.[q.n])).filter((q) => q?.kind === sig);
      for (const tp of on) {
        const want = across(design, tp, ld);
        if (!want || want === rail) continue;
        if (sig === "x") return no($t`อินพุตแบบ${want === "0V" ? $t("ซิงก์ (คอมมอนต่อ +24 V)") : $t("ซอร์ส (คอมมอนต่อ 0 V)")} อีกข้างของหน้าสัมผัสต้องต่อ ${BUS_TH[want]}`);
        return no($t`${M.out === "relay" ? $t`${groupOf.get(tp.name).comName} ต่อ ${BUS_TH[comSupply(design, groupOf.get(tp.name))]} แล้ว` : $t`เอาต์พุต${M.out === "sink" ? $t("ซิงก์") : $t("ซอร์ส")}`} อีกข้างของโหลดต้องต่อ ${BUS_TH[want]}`);
      }
      if (!on.length && sig === "y" && !ac && M.out !== "relay" && rail !== (M.out === "sink" ? "+24" : "0V")) return no($t`เอาต์พุต${M.out === "sink" ? $t("ซิงก์ อีกข้างของโหลดต้องต่อ +24 V") : $t("ซอร์ส อีกข้างของโหลดต้องต่อ 0 V")}`);
      return { ok: true };
    }
    /** One of the two wires of a contact or load that may change places: one goes to a signal terminal, the other to a rail */
    function endVerdict(design, d, pin, mate, tp, rail) {
      const T = terminals(design), sig = pin.k[0], no = (why) => ({ ok: false, why: `${devOf(d).name}: ${why}` }), where = sig === "x" ? $t("ขั้วอินพุต (X)") : $t("ขั้วเอาต์พุต (Y)");
      const there = d.wires?.[mate.n];
      if (tp?.kind === sig) {
        if (T.get(there)?.kind === sig) return no($t`ขา ${mate.n} ต่อ ${T.get(there).name} แล้ว ขา ${pin.n} ต้องต่อรางไฟ`);
        const sign = pin.pol && signOf(design, tp);
        if (sign && sign !== pin.pol) {
          const plus = pin.pol === "+" ? pin : mate, minus = plus === pin ? mate : pin, g = sig === "y" && groupOf.get(tp.name);
          const kind = sig === "x" ? $t`อินพุตแบบ${sign === "+" ? $t("ซิงก์") : $t("ซอร์ส")}` : M.out === "relay" ? $t`${g.comName} ต่อ ${BUS_TH[comSupply(design, g)]}` : $t`เอาต์พุต${M.out === "sink" ? $t("ซิงก์") : $t("ซอร์ส")}`;
          return no(sign === "+" ? $t`${kind} ขั้วบวก ${plus.n} ต้องต่อ ${tp.name} และขั้วลบ ${minus.n} ต่อ 0 V` : $t`${kind} ขั้วบวก ${plus.n} ต้องต่อ +24 V และขั้วลบ ${minus.n} ต่อ ${tp.name}`);
        }
        return sig === "x" ? inputVerdict(design, d, pin, tp) : outputVerdict(design, d, pin, tp);
      }
      if (!rail) return no($t`ขา ${pin.n} ต้องต่อ${where} หรือรางไฟ`);
      if (there && railPot(T, there)) return no($t`ขา ${[pin.n, mate.n].sort().join($t(" และ "))} อยู่บนรางไฟทั้งคู่ ต้องมีขาหนึ่งต่อ${where}`);
      return railVerdict(design, d, pin, rail);
    }

    /** Device pin -> target. { ok, why?, warn? } */
    function connectVerdict(design, d, pin, t) {
      const T = terminals(design), tp = T.get(t), name = devOf(d).name, busPot = railPot(T, t), mate = endOf(d, pin);
      if (!tp && !(t in BUSES)) return { ok: false, why: $t("ไม่พบขั้วนี้") };
      if (tp && ["dcp", "dcn", "L", "N"].includes(tp.kind)) return { ok: false, why: $t`${tp.name} เป็นขั้วรับไฟเลี้ยง PLC ต่ออุปกรณ์ที่บัสไฟของตู้แทน` };
      if (tp?.kind === "blank") return { ok: false, why: $t("ขั้วนี้ว่าง ไม่มีวงจร") };
      if (mate) return endVerdict(design, d, pin, mate, tp, busPot);
      switch (pin.k) {
        case "x": return tp?.kind === "x" ? inputVerdict(design, d, pin, tp) : { ok: false, why: $t`${name}: ขา ${pin.n} เป็นสัญญาณเข้า ต้องต่อขั้วอินพุต (X)` };
        case "y": return tp?.kind === "y" ? outputVerdict(design, d, pin, tp) : { ok: false, why: $t`${name}: ขา ${pin.n} เป็นโหลด ต้องต่อขั้วเอาต์พุต (Y)` };
        case "xc": case "yc": return railVerdict(design, d, pin, busPot);
        case "p24": return busPot === "+24" ? { ok: true } : { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อ +24 V` };
        case "p0": return busPot === "0V" ? { ok: true } : { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อ 0 V` };
        case "ycom": {
          if (tp?.kind !== "com" && tp?.kind !== "com0") return { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อ COM ของกลุ่มเอาต์พุตที่ใช้` };
          const ys = dpins(d).filter((q) => q.k === "y").map((q) => T.get(d.wires?.[q.n])).filter((q) => q?.kind === "y");
          const g = ys.length ? groupOf.get(ys[0].name) : null;
          if (g && g.com !== tp.key) return { ok: false, why: $t`${name}: ${ys[0].name} อยู่กลุ่ม ${g.comName} ต้องต่อ ${g.comName}` };
          if (pot(design, tp.key)) return { ok: false, why: $t`${name}: ขั้วควบคุมใช้ไฟของตัวเอง ${tp.name} ต้องไม่ต่อรางไฟ` };
          return { ok: true };
        }
        case "ai": {
          if (!["ai", "aiv", "aii"].includes(tp?.kind)) return { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อขั้วแอนะล็อกเข้า` };
          const mA = isCurrent(d, pin);
          if (mA && tp.kind === "aiv") return { ok: false, why: $t`${name}: สัญญาณ 4–20 mA ต่อขั้ว I+ ของช่องเดียวกัน` };
          if (!mA && tp.kind === "aii") return { ok: false, why: $t`${name}: สัญญาณแรงดันต่อขั้ว V+ ของช่องเดียวกัน` };
          if (mA && tp.kind === "aii") return { ok: true, warn: $t`${name}: ต่อขั้ว V${tp.ch}+ กับ I${tp.ch}+ ของ ${ADD[tp.addon]?.name || $t("โมดูล")} เข้าด้วยกันเมื่อรับสัญญาณกระแส` };
          if (mA) return { ok: true, warn: $t`${name}: อินพุตแอนะล็อกในตัวรับ ${M.ai?.range || $t("แรงดัน")} ต้องต่อตัวต้านทาน 500 Ω คร่อมขั้ว (4–20 mA เป็น 2–10 V) หรือใช้ FX5-4AD-ADP` };
          return { ok: true };
        }
        case "ao": {
          if (!["ao", "aoi"].includes(tp?.kind)) return { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อขั้วแอนะล็อกออก` };
          const mA = isCurrent(d, pin);
          if (tp.addon ? mA !== (tp.kind === "aoi") : mA !== /mA/.test(M.ao?.range || "")) return { ok: false, why: $t`${name}: ต้องใช้สัญญาณ ${mA ? "4–20 mA" : "0–10 V"} ${tp.addon ? $t`ต่อขั้ว ${mA ? "I+" : "V+"} ของช่องเดียวกัน` : $t`เอาต์พุตแอนะล็อกในตัวเป็น ${M.ao?.range}`}` };
          return { ok: true };
        }
        case "aoc": {
          const ao = dpins(d).filter((q) => q.k === "ao").map((q) => T.get(d.wires?.[q.n])).find(Boolean);
          return tp?.kind === "aoc" && (!ao || sameCh(ao, tp)) ? { ok: true } : { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อขั้วร่วมของช่องแอนะล็อกออกที่ใช้` };
        }
        case "rtd+": case "rtd-": case "rtdi": case "tc+": case "tc-":
          return tp && tp.kind === pin.k ? { ok: true } : { ok: false, why: $t`${name}: ต้องต่อกับโมดูล ${pin.k.startsWith("rtd") ? "FX5-4AD-PT-ADP" : "FX5-4AD-TC-ADP"} (เพิ่มโมดูลก่อน)` };
        case "rs+": case "rs-": case "rsg": {
          if (tp?.kind !== "rs") return { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อขั้ว RS-485` };
          const role = pin.k === "rsg" ? "g" : pin.k === "rs+" ? "a" : "b";
          const r = rsRole(tp);
          if (r !== role) return { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อขั้ว ${role === "a" ? "RDA/SDA (+)" : role === "b" ? "RDB/SDB (−)" : "SG"}` };
          return { ok: true, warn: role !== "g" && /^[RS]D[AB]$/.test(tp.name) ? $t("RS-485 แบบ 2 สาย ต่อ RDA–SDA และ RDB–SDB เข้าด้วยกัน และใส่ตัวต้านทานปลายสาย 110 Ω") : undefined };
        }
        case "eth": return tp?.kind !== "eth" ? { ok: false, why: $t`${name}: สาย LAN ต้องต่อพอร์ต Ethernet` }
          : tp.dev && portsOf(d).length ? { ok: false, why: $t`${name}: ต่อเข้าพอร์ต LAN ของ PLC` } : { ok: true };
        case "L": case "N": case "PE": return busPot === pin.k ? { ok: true } : { ok: false, why: $t`${name}: ขา ${pin.n} ต้องต่อ ${BUS_TH[pin.k]}` };
        default: return { ok: false, why: $t`${name}: ไม่รู้จักชนิดขา ${pin.k}` };
      }
    }
    function isCurrent(d, pin) {   // 4–20 mA signal (pin.sig "I"), else voltage
      return pin.sig ? /^(I|mA)$/.test(pin.sig) : /mA/.test(dvar(d).label || "") || /420/.test(d.key);
    }
    function rsRole(tp) {
      if (tp.ch) return tp.ch;
      if (/^(SG|GND|COM)$/i.test(tp.name)) return "g";
      if (/^[RS]DA$|\+$|^A$|^D\+$/i.test(tp.name)) return "a";
      if (/^[RS]DB$|[−-]$|^B$|^D-$/i.test(tp.name)) return "b";
      return null;
    }

    function usedTerminals(design, exceptUid) {   // terminal key -> uid (signal terminals only)
      const T = terminals(design), m = new Map();
      for (const d of design.devices) {
        if (d.uid === exceptUid) continue;
        for (const t of Object.values(d.wires || {})) {
          const tp = T.get(t);
          if (!tp || !["x", "y", "ai", "aiv", "aii", "ao", "aoi", "rtd+", "tc+", "eth"].includes(tp.kind)) continue;
          m.set(t, d.uid);
          if (twinOf(T, tp)) m.set(twinOf(T, tp).key, d.uid);
        }
      }
      return m;
    }

    /** Wires the PLC's own supply and the feed of the 24 V rails where still open. */
    function autoPower(design) {
      const j = (design.jumpers = design.jumpers || {}), feed = !external(design);
      for (const p of terminals(design).values()) {
        if (j[p.key]) continue;
        if (p.kind === "L" || p.kind === "N" || p.kind === "PE") j[p.key] = "@" + p.kind;
        else if (p.kind === "dcp") j[p.key] = R24;
        else if (p.kind === "dcn") j[p.key] = R0;
      }
      if (feed && !svc.some((k) => j[k])) j[svc[0]] = R24;
      if (feed && svc0.length && !svc0.some((k) => j[k])) j[svc0[0]] = R0;
    }
    /** The panel gets its own 24 V supply, or goes back to the PLC's: the two are never wired in parallel. */
    function setExt24(design, on) {
      design.ext24 = !!on;
      const j = (design.jumpers = design.jumpers || {});
      if (on) { for (const k of [...svc, ...svc0]) delete j[k]; return; }
      if (!hasSvc) return;
      const used = (rail) => Object.values(j).includes(rail) || (design.devices || []).some((d) => Object.values(d.wires || {}).includes(rail));
      if (used(R24) && !svc.some((k) => j[k])) j[svc[0]] = R24;           // the rails in use get their feed back
      if (used(R0) && svc0.length && !svc0.some((k) => j[k])) j[svc0[0]] = R0;
    }
    /** Takes off the wires to terminals that are gone (an adapter or a LAN switch was removed) and of pins the device no longer has. */
    function prune(design) {
      const T = terminals(design), gone = (t) => t && !(t in BUSES) && !T.has(t);
      for (const [k, t] of Object.entries(design.jumpers || {})) if (gone(k) || gone(t)) delete design.jumpers[k];
      for (const d of design.devices) {
        if (!devOf(d).variants[d.variant]) { d.variant = devOf(d).def; fitOutput(design, d); }
        const names = new Set(dpins(d).map((q) => q.n));
        for (const [n, t] of Object.entries(d.wires || {})) if (gone(t) || !names.has(n)) delete d.wires[n];
      }
    }
    const POL = { npn: "sink", pnp: "source" };      // what a transistor sensor needs (a dry contact goes both ways)
    /** "sink" | "source" when all transistor sensors of the design are of one kind */
    function sensorMode(design) {
      const s = new Set(design.devices.flatMap((d) => dpins(d)).filter((p) => p.k === "x" && POL[p.out]).map((p) => POL[p.out]));
      return s.size === 1 ? [...s][0] : null;
    }
    function setCommon(design, x, mode) {     // input common for this input, if still open: as the device needs it, else as the sensors of the design do
      if (!x.ss || !base.has(x.ss) || design.jumpers[x.ss]) return;
      design.jumpers[x.ss] = (M.inFixed || mode || sensorMode(design) || M.inPref) === "source" ? R0 : R24;
    }
    const RAIL_OF = { "+24": R24, "0V": R0, L: "@L", N: "@N" };
    const isFast = (tp) => !!M.hs && M.out !== "relay" && parseInt(tp.name.slice(1), 8) < M.hs.out;
    /** Is there current left in the output group of this output for one more load? */
    function hasRoom(design, tp, ma) {
      const g = groupOf.get(tp.name), lim = g && M.limits?.com?.[String(g.ys.length)];
      return !lim || design.devices.reduce((sum, d) => sum + (DEV[d.key] ? Object.values(d.wires || {}).filter((t) => g.ys.includes(t)).length * (loadOf(d)?.ma || 0) : 0), ma || 0) <= lim * 1000;
    }
    /** The fast counter channel a device uses: a number, 0 = its phases A and B are no pair the PLC counts, null = none or not wired */
    function channelOf(design, d) {
      if (!M.hs || !DEV[d.key]?.hs) return null;
      const at = (pin) => { const tp = pin && terminals(design).get(d.wires?.[pin.n]); return tp?.kind === "x" ? tp.name : null; };
      const xs = dpins(d).filter((q) => q.k === "x"), a = at(xs.find((q) => q.ph === 0)), b = at(xs.find((q) => q.ph === 1));
      if (xs.some((q) => q.ph != null)) return a && b ? M.hs.ab.find((r) => r[1] === a && r[2] === b)?.[0] ?? 0 : null;
      const n = xs.length ? parseInt((at(xs[0]) || "").slice(1), 8) : NaN;
      return n < M.hs.one ? n + 1 : null;
    }
    /** The order in which a whole design is wired: LAN switches, what needs the few fast terminals, loads that only some outputs can carry or that need an output group of their own, the rest */
    const wireOrder = (list) => {
      const rank = (d) => (portsOf(d).length ? 0 : devOf(d).hs ? 1 : loadOf(d)?.iso || (M.limits?.first && (loadOf(d)?.ma || 0) > M.limits.point * 1000) ? 2 : 3);
      return list.map((d, i) => [rank(d), i, d]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((r) => r[2]);
    };

    function autoWire(design, d) {
      autoPower(design);
      const T = terminals(design), used = usedTerminals(design, d.uid);
      let n = 0;
      const w = (d.wires = d.wires || {});
      const pins = dpins(d), ld = loadOf(d), isSig = (pin) => !!pin && ["x", "y"].includes(T.get(w[pin.n])?.kind);
      const byHand = (kind) => pins.filter((p) => p.k[0] === kind && /^.c?$/.test(p.k)).map((p) => w[p.n] && railPot(T, w[p.n])).find(Boolean);       // a contact's or load's other side, already on a rail
      const other = byHand("x"), want = pins.some((p) => p.out === "pnp") ? "source" : pins.some((p) => p.out === "npn") ? "sink" : { "+24": "source", "0V": "sink" }[other] || null;
      const feed = M.out !== "relay" ? (M.out === "source" ? R24 : R0) : ld?.v === "ac" ? (byHand("y") === "L" ? "@N" : "@L") : byHand("y") === "0V" ? R24 : R0;      // what an output group's common gets
      const freeOf = (kinds, ok = () => true) => [...T.values()].filter((p) => kinds.includes(p.kind) && !used.has(p.key) && ok(p));
      const put = (pin, t) => { if (t && connectVerdict(design, d, pin, t).ok) { w[pin.n] = t; if (T.get(t) && ["x", "y", "ai", "aiv", "aii", "ao", "aoi"].includes(T.get(t).kind)) used.set(t, d.uid); n++; return true; } return false; };
      const fits = (x) => { const m = inMode(design, x); return !want || !m || m === want || !base.has(x.ss || ""); };
      const first = (list, good) => [...list.filter(good), ...list.filter((x) => !good(x))];
      const busy = new Set(M.hs && devOf(d).hs ? design.devices.filter((x) => x !== d).map((x) => channelOf(design, x)) : []);
      let pair;                  // inputs of a counter channel that still has A and B free (a phase wired by hand stays)
      const pairOf = () => pair ??= M.hs?.ab.find(([ch, ...x]) => !busy.has(ch) && [0, 1].every((ph) => { const q = pins.find((z) => z.ph === ph), tp = T.get(x[ph]); return w[q.n] ? w[q.n] === x[ph] : tp && !used.has(x[ph]) && fits(tp); })) || [];
      const inputs = (pin) => {
        const xs = freeOf(["x"], fits), list = xs.length || !other ? xs : freeOf(["x"]);
        if (!M.hs || !devOf(d).hs) return list;
        if (pin.ph != null) return first(list, (x) => x.name === pairOf()[pin.ph + 1]);
        return first(list, (x) => parseInt(x.name.slice(1), 8) < M.hs.one && !busy.has(parseInt(x.name.slice(1), 8) + 1));
      };
      const outputs = (pin) => {
        const list = first(freeOf(["y"]), ld?.iso ? (y) => groupOf.get(y.name)?.ys.length >= pins.filter((q) => q.k === "y").length : (y) => hasRoom(design, y, ld?.ma));
        return devOf(d).hs ? first(list, (y) => isFast(y) === !!pin.fast) : list;       // pulses on a fast output, their direction on one that is not
      };
      // a terminal chosen by hand: its common first, or the other wire has no side to go to
      for (const pin of pins) {
        const tp = isSig(pin) ? T.get(w[pin.n]) : null, g = tp?.kind === "y" ? groupOf.get(tp.name) : null;
        if (tp?.kind === "x") setCommon(design, tp, want);
        if (g && !ld?.iso && !design.jumpers[g.com]) design.jumpers[g.com] = feed;
      }
      // signal terminals first: the supply side follows them
      for (const pin of pins) {
        if (pin.k === "x" || pin.k === "y") {
          const mate = endOf(d, pin), open = (mate ? [pin, mate] : [pin]).filter((q) => !w[q.n]);
          if (!open.length || isSig(pin) || isSig(mate)) continue;
          const end = (tp) => open.find((q) => !q.pol || q.pol === (signOf(design, tp) || q.pol));       // the wire this terminal takes
          if (pin.k === "x") for (const x of inputs(pin)) { setCommon(design, x, want); if (end(x) && put(end(x), x.key)) break; }
          else for (const y of outputs(pin)) {
            const g = groupOf.get(y.name), bare = g && !ld?.iso && !design.jumpers[g.com];
            if (bare) design.jumpers[g.com] = feed;
            if (end(y) && put(end(y), y.key)) break;
            if (bare) delete design.jumpers[g.com];
          }
        } else if (w[pin.n]) continue;
        else if (pin.k === "ai") {
          const order = isCurrent(d, pin) ? ["aii", "ai"] : ["aiv", "ai"];
          for (const k of order) { const t = freeOf([k])[0]; if (t && put(pin, t.key)) break; }
        } else if (pin.k === "ao") { for (const t of freeOf(isCurrent(d, pin) ? ["aoi", "ao"] : ["ao", "aoi"])) if (put(pin, t.key)) break; }
        else if (["rtd+", "tc+"].includes(pin.k)) { const t = freeOf([pin.k])[0]; if (t) put(pin, t.key); }
      }
      for (const pin of pins) {
        if (w[pin.n]) continue;
        const cand = [], mate = endOf(d, pin);
        if (mate) { if (isSig(mate)) cand.push(RAIL_OF[across(design, T.get(w[mate.n]), ld)]); }
        else if (pin.k === "xc" || pin.k === "yc") {
          const tp = pins.filter((q) => q.k === pin.k[0]).map((q) => T.get(w[q.n])).find((q) => q?.kind === pin.k[0]);
          cand.push(RAIL_OF[tp && across(design, tp, ld)] || (pin.k === "xc" ? R0 : ld?.v === "ac" ? "@N" : M.out === "source" ? R0 : R24));
        } else if (pin.k === "ycom") {
          const ys = pins.filter((q) => q.k === "y").map((q) => T.get(w[q.n])).filter(Boolean);
          const g = ys.length ? groupOf.get(ys[0].name) : null;
          if (g) cand.push(g.com);
        } else if (pin.k === "p24") cand.push(R24);
        else if (pin.k === "p0") cand.push(R0);
        else if (pin.k === "aoc") { const ao = pins.filter((q) => q.k === "ao").map((q) => T.get(w[q.n])).find(Boolean); if (ao) cand.push(commonOf(T, ao)?.key); }
        else if (["rtd-", "rtdi", "tc-"].includes(pin.k)) {
          const lead = pins.find((q) => q.k === (pin.k.startsWith("rtd") ? "rtd+" : "tc+")), lt = lead && T.get(w[lead.n]);
          cand.push(...[...T.values()].filter((t) => t.kind === pin.k && (!lt || (t.addon === lt.addon && t.idx === lt.idx && t.ch === lt.ch))).map((t) => t.key));
        } else if (["rs+", "rs-", "rsg"].includes(pin.k)) {
          const role = pin.k === "rsg" ? "g" : pin.k === "rs+" ? "a" : "b";
          cand.push(...[...T.values()].filter((t) => t.kind === "rs" && rsRole(t) === role).map((t) => t.key));
        } else if (pin.k === "eth") {        // one cable per socket: through the LAN switch when there is one
          const own = [...T.values()].filter((t) => t.kind === "eth" && !t.dev), free = (t) => !used.has(t.key);
          if (portsOf(d).length && own.length && !own.some(free)) {       // the PLC's socket is taken: that cable moves to the switch
            const x = design.devices.find((q) => q.uid === used.get(own[0].key)), q = x && dpins(x).find((z) => x.wires?.[z.n] === own[0].key), port = portsOf(d).map((k) => `${d.uid}:${k}`).find((k) => !used.has(k));
            if (q && port) { x.wires[q.n] = port; used.delete(own[0].key); used.set(port, x.uid); n++; }
          }
          cand.push(...(portsOf(d).length ? own : [...[...T.values()].filter((t) => t.kind === "eth" && t.dev), ...own]).filter(free).map((t) => t.key));
        }
        else if (["L", "N", "PE"].includes(pin.k)) cand.push("@" + pin.k);
        for (const t of cand) if (put(pin, t)) break;
      }
      for (const t of Object.values(w)) {                    // common of every input, output group and analog channel this device now uses
        const tp = T.get(t), g = tp?.kind === "y" ? groupOf.get(tp.name) : null, c = tp && ANALOG[tp.kind] && !pins.some((q) => q.k === "aoc") ? commonOf(T, tp) : null;
        if (tp?.kind === "x") setCommon(design, tp, want);
        if (g && !ld?.iso && !design.jumpers[g.com]) design.jumpers[g.com] = feed;
        if (g) for (const k of com0) design.jumpers[k] = design.jumpers[k] || R0;
        if (c && !design.jumpers[c.key]) design.jumpers[c.key] = R0;
      }
      return n;
    }
    function usedGroup(design, g, exceptUid) {
      return design.devices.some((d) => d.uid !== exceptUid && Object.values(d.wires || {}).some((t) => g.ys.includes(t)));
    }

    const KINDS_OF = { x: ["x"], y: ["y"], ai: ["ai", "aiv", "aii"], ao: ["ao", "aoi"], aoc: ["aoc"], "rs+": ["rs"], "rs-": ["rs"], eth: ["eth"] };
    const KIND_TH = { x: $t("อินพุตดิจิทัล"), y: $t("เอาต์พุตดิจิทัล"), ai: $t("แอนะล็อกเข้า"), ao: $t("แอนะล็อกออก"), aoc: $t("แอนะล็อกออก"), "rs+": "RS-485", "rs-": "RS-485", eth: $t("พอร์ต Ethernet") };
    /** Why no terminal of this PLC (with the adapters on it) can take the open pin: none of that kind, all refused, all in use; else null */
    function noWay(design, T, d, pin) {
      const mate = endOf(d, pin), sig = mate ? pin.k[0] : pin.k, want = KINDS_OF[sig], name = devOf(d).name;
      if (!want || (mate && T.get(d.wires?.[mate.n])?.kind === sig)) return null;         // (only its rail is missing)
      const all = [...T.values()].filter((t) => want.includes(t.kind) && t.dev !== d.uid);
      const A = M.addons ? Object.values(ADD).find((a) => a.t.some((t) => want.includes(t[1]))) : null;
      if (!all.length) return $t`${name}: PLC รุ่นนี้ไม่มี${KIND_TH[sig].replace(/([A-Za-z0-9])$/, "$1 ")}ในตัว${A ? $t` ต้องเพิ่มโมดูล ${A.name}` : ""}`;
      if (!["x", "y", "ai", "ao", "eth"].includes(sig)) return null;                     // (the other pins follow the signal)
      const ends = (mate ? [pin, mate] : [pin]).filter((q) => !d.wires?.[q.n]), taken = usedTerminals(design, d.uid);
      const said = all.map((t) => { const v = ends.map((q) => connectVerdict(design, d, q, t.key)); return [taken.has(t.key), v.find((x) => x.ok) || v[0]]; });
      if (said.some(([busy, v]) => v.ok && !busy)) return null;
      const no = said.find(([busy, v]) => !v.ok && !busy) || (said.some(([, v]) => v.ok) ? null : said[0]);
      return no ? no[1].why                                                                // an AC load on transistor outputs, more current than the outputs left can carry ...
        : $t`${name}: ${KIND_TH[sig]}ของ PLC ใช้ครบแล้ว ${A ? $t`เพิ่มโมดูล ${A.name}` : sig === "eth" ? $t("ใช้สวิตช์ LAN") : $t("ใช้รุ่นที่มีจุดมากกว่า")}`;
    }
    /** problems: [{ level, uid, text }] */
    function check(design) {
      const out = [], T = terminals(design), owners = new Map(), keys = new Map();
      for (const p of M.pins) if (["L", "N", "PE", "dcp", "dcn"].includes(p.kind) && !design.jumpers?.[p.key])
        out.push({ level: "error", uid: null, text: $t`ยังไม่ได้ต่อไฟเลี้ยง PLC ขั้ว ${p.name}` });
      for (const [k, t] of Object.entries(design.jumpers || {})) if (t) { const v = jumperVerdict(design, k, t); if (!v.ok && T.has(k)) out.push({ level: "error", uid: null, text: v.why }); }
      const ext = external(design), fed = railFed(design);
      const onRail = { [R24]: false, [R0]: false };            // is anything taken from the rail (the feed itself not counted)?
      for (const [k, t] of Object.entries(design.jumpers || {})) if (t in onRail && !svc.includes(k) && !svc0.includes(k) && T.has(k)) onRail[t] = true;
      let svcMa = 0, svcUsed = Object.values(design.jumpers || {}).some((t) => ["p24s", "p0s"].includes(T.get(t)?.kind));
      const groupMa = new Map(), groupLoad = new Map();
      for (const d of design.devices) {
        const dev = devOf(d); if (!dev) { out.push({ level: "error", uid: d.uid, text: $t`ไม่รู้จักอุปกรณ์ ${d.key}` }); continue; }
        const ld = loadOf(d);
        const needs = dev.need && !(design.addons || []).includes(dev.need);
        if (needs) out.push({ level: "error", uid: d.uid, text: M.addons
          ? $t`${dev.name}: ต้องเพิ่มโมดูล ${(ADD[dev.need] || {}).name || dev.need}` : $t`${dev.name}: รุ่นนี้ยังไม่มีโมดูลวัดอุณหภูมิในหน้านี้ ใช้ทรานสมิตเตอร์ 4–20 mA แทน` });
        const open = [], none = new Set(), told = new Set();
        const tell = (level, text) => { if (!told.has(text)) { told.add(text); out.push({ level, uid: d.uid, text }); } };
        for (const pin of dpins(d)) {
          const t = d.wires?.[pin.n];
          if (!t && pin.k === "rsg" && ![...T.values()].some((x) => x.kind === "rs" && rsRole(x) === "g")) {
            out.push({ level: "warn", uid: d.uid, text: $t`${dev.name}: PLC ไม่มีขั้ว SG ต่อขา ${pin.n} กับชีลด์หรือ 0 V ตามคู่มือ` }); continue;
          }
          if (!t && pin.opt) { tell("warn", $t`${dev.name}: ไม่ได้ต่อขา ${pin.n} ${pin.opt}`); continue; }
          if (!t) { const why = noWay(design, T, d, pin); if (why) none.add(why); else open.push(pin.n); continue; }
          const vd = connectVerdict(design, d, pin, t);
          if (!vd.ok) tell("error", vd.why);
          else if (vd.warn) tell("warn", vd.warn);
          const tp = T.get(t);
          if (tp && ["x", "y", "ai", "aiv", "aii", "ao", "aoi", "eth"].includes(tp.kind)) {
            if (owners.has(t) && owners.get(t) !== d.uid) out.push({ level: "error", uid: d.uid, text: tp.kind === "eth" ? $t`${dev.name}: ${tp.dev ? tp.name : $t("พอร์ต LAN ของ PLC")} มีสายเสียบอยู่แล้ว ใช้สวิตช์ LAN` : $t`ขั้ว ${tp.name} ถูกใช้ซ้ำ (อุปกรณ์ 2 ชิ้นต่อขั้วเดียวกัน)` });
            owners.set(t, d.uid);
            if (twinOf(T, tp)) owners.set(twinOf(T, tp).key, d.uid);
            if (tp.kind === "y") {
              const g = groupOf.get(tp.name);
              if (g) { groupMa.set(g.com, (groupMa.get(g.com) || 0) + (ld?.ma || 0)); if (ld && !ld.iso) (groupLoad.get(g.com) || groupLoad.set(g.com, new Set()).get(g.com)).add(ld.v); }
            }
          }
          if (t in onRail) onRail[t] = true;
          if (tp?.kind === "p24s") svcUsed = true;
          if (tp?.kind === "p24s" || (t === R24 && fed)) { if (pin.k === "p24") svcMa += maOf(d); }
        }
        for (const why of none) out.push({ level: "error", uid: d.uid, text: why });
        if (open.length && !needs) out.push({ level: "error", uid: d.uid, text: $t`${dev.name}: ยังไม่ได้ต่อขา ${open.join(", ")}` });
        // DC loads switched by the PLC: their current also comes from the 24 V the rail or the COM is fed with
        const on = dpins(d).filter((q) => T.get(d.wires?.[q.n])?.kind === "y").length;
        if (on && ld && ld.v !== "ac" && !ld.iso && (fed || dpins(d).some((q) => T.get(d.wires?.[q.n])?.kind === "p24s"))) svcMa += on * (ld.ma || 0);
        for (const t of d.tags || tagsOf(d)) {
          if (!/^[a-z][a-z0-9_]{0,39}$/.test(t.key)) out.push({ level: "error", uid: d.uid, text: $t`ชื่อค่า "${t.key}" ใช้ไม่ได้ (a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร)` });
          if (keys.has(t.key)) out.push({ level: "error", uid: d.uid, text: $t`ชื่อค่า ${t.key} ซ้ำกัน · เปลี่ยนชื่อในช่อง "ชื่อค่า"` });
          keys.set(t.key, d.uid);
        }
      }
      for (const [com, ma] of groupMa) {
        const g = GROUPS.find((x) => x.com === com), lim = g && M.limits?.com?.[String(g.ys.length)];
        if (lim && ma > lim * 1000) out.push({ level: "error", uid: null, text: $t`กลุ่ม ${g.comName} กินกระแสรวม ${ma} mA เกิน ${lim} A ต่อคอมมอน` });
        if ((groupLoad.get(com) || new Set()).size > 1) out.push({ level: "error", uid: null, text: $t`กลุ่ม ${g ? g.comName : com} มีทั้งโหลด AC และ DC ใช้ COM เดียวกันไม่ได้` });
      }
      if (onRail[R24] && !ext && !fed) out.push({ level: "error", uid: null, text: $t`ราง +24 V ยังไม่มีไฟเข้า ต่อขั้ว ${svc[0]} ของ PLC เข้าราง หรือเลือก "แหล่งจ่าย 24 V แยก"` });
      if (onRail[R0] && !ext && svc0.length && !svc0.some((k) => design.jumpers?.[k] === R0)) out.push({ level: "error", uid: null, text: $t`ราง 0 V ยังไม่ได้ต่อกับขั้ว ${svc0[0]} ของ PLC` });
      for (const p of M.pins) if (p.kind === "x" && owners.has(p.key) && p.ss && base.has(p.ss) && !design.jumpers?.[p.ss])
        out.push({ level: "error", uid: owners.get(p.key), text: $t`ยังไม่ได้ต่อคอมมอนอินพุต ${p.ss} (+24 V = ซิงก์, 0 V = ซอร์ส)` });
      const direct = new Set(design.devices.flatMap((d) => Object.values(d.wires || {})));                  // (a drive's own analog common is wired to the terminal itself)
      const loose = new Set([...owners.keys()].map((t) => T.get(t)).filter((p) => ANALOG[p.kind]).map((p) => commonOf(T, p)).filter((c) => c && !pot(design, c.key) && !direct.has(c.key)));
      for (const c of loose) out.push({ level: "error", uid: null, text: $t`ยังไม่ได้ต่อ ${c.name} (ขั้วลบของแอนะล็อก${c.kind === "aic" ? $t("เข้า") : $t("ออก")}) ลงราง 0 V` });
      const counts = new Map();
      for (const d of design.devices) {
        const ch = channelOf(design, d), name = DEV[d.key]?.name;
        if (ch === 0) out.push({ level: "warn", uid: d.uid, text: $t`${name}: ตัวนับความเร็วสูงของ PLC นี้รับเฟส A/B เป็นคู่ ${M.hs.ab.map((r) => r.slice(1, 3).join("/")).join(" ")}` });
        else if (ch && counts.has(ch)) out.push({ level: "warn", uid: d.uid, text: $t`${name}: ใช้ตัวนับความเร็วสูงช่อง ${ch} ซ้ำกับ${counts.get(ch)}` });
        else if (ch) counts.set(ch, name);
      }
      for (const g of GROUPS) if (g.ys.some((y) => owners.has(y)) && !design.jumpers?.[g.com] && !feeder(design, g))
        out.push({ level: "error", uid: null, text: $t`ยังไม่ได้ต่อ ${g.comName} ของกลุ่ม ${g.ys[0]}–${g.ys[g.ys.length - 1]}` });
      if (GROUPS.some((g) => g.ys.some((y) => owners.has(y)))) for (const k of com0) if (!design.jumpers?.[k]) out.push({ level: "error", uid: null, text: $t`ยังไม่ได้ต่อ ${base.get(k).name} (0 V ของวงจรเอาต์พุต)` });
      if (M.service && svcMa > M.service) out.push({ level: "error", uid: null, text: $t`อุปกรณ์ใช้ไฟ 24 V ของ PLC รวม ${svcMa} mA เกิน ${M.service} mA ใช้แหล่งจ่าย 24 V แยก` });
      if (svcUsed && design.ext24) out.push({ level: "warn", uid: null, text: $t("ใช้ไฟ 24 V ทั้งจาก PLC และแหล่งจ่ายภายนอก ต้องต่อ 0 V ของสองแหล่งเข้าด้วยกัน") });
      if (M.link === "later") out.push({ level: "warn", uid: null, text: $t("รุ่นนี้ยังต่อกับระบบไม่ได้ (ต้องรอไดรเวอร์ในเฟส 6) ออกแบบสายได้อย่างเดียว") });
      else if (M.link === "slmp") out.push({ level: "warn", uid: null, text: $t("รุ่นนี้ใช้ SLMP เหมือน FX5U แต่ยังไม่ได้ทดสอบกับระบบ") + (noTags ? $t(" · X/Y เป็นเลขฐาน 16 เกตเวย์ยังอ่านไม่ได้") : "") });
      if (!M.verified && !M.custom) out.push({ level: "warn", uid: null, text: $t("ชื่อและตำแหน่งขั้วของรุ่นนี้ยังไม่ได้ตรวจกับคู่มือ") });
      return out;
    }

    /** Why this PLC's terminals cannot become tags yet ("" = they can): the tag table and the gateway know MELSEC addresses, X and Y in octal. */
    const noTags = M.link === "later" ? $t("รุ่นนี้ยังต่อกับระบบไม่ได้ (ต้องรอไดรเวอร์ในเฟส 6) จึงยังสร้างแท็กไม่ได้")
      : M.pins.some((p) => ["x", "y"].includes(p.kind) && !/^[XY][0-7]+$/.test(p.name)) ? $t("X/Y ของรุ่นนี้เป็นเลขฐาน 16 แต่เกตเวย์อ่านเป็นเลขฐาน 8 จึงยังสร้างแท็กไม่ได้") : "";

    /** What an analog sensor measures at the two ends of its signal, as two numbers the user can change ([0, 10] bar at 4 and 20 mA), or null. */
    function rangeOf(d, i = 0) {
      const r = (d.tags?.[i]?.range || tagsOf(d)?.[i]?.range || []).map(Number);
      return r.length === 2 && r.every(Number.isFinite) && r[0] !== r[1] ? r : null;
    }
    /** Count of a built-in analog terminal (full at 10 V) -> that range: value = count * scale + offset. 4–20 mA arrives over 500 Ω as 2–10 V, so its zero lies at 20 % of the count. */
    function scaleOf(range, current, full) {
      const zero = current ? full * 0.2 : 0, scale = (range[1] - range[0]) / (full - zero), n = (x) => +x.toPrecision(10);
      return { scale: n(scale), offset: n(range[0] - zero * scale) };
    }

    /** Tags for the machine (tag editor): [{ key, name, type, io, unit, address, uid }], an analog one also { range, scale, offset } (without them the unit is
     *  left out: the value is the bare count). address: null when the signal of the tag is not wired, or wired to an adapter whose registers are not known here.
     *  Of a load or contact whose wires may change places, the one on the PLC's terminal counts. */
    /** Where value i of a device comes from: { pin = its signal wire, end = the wire that goes to the PLC (either one of a contact), tp = the terminal } */
    function tagEnd(design, d, i) {
      const T = terminals(design), pin = dpins(d).filter((p) => ["x", "y", "ai", "ao"].includes(p.k)).find((p, n) => (p.tag ?? n) === i);
      if (!pin) return { pin: null, end: null, tp: null };
      const term = (p) => { const t = p && T.get(d.wires?.[p.n]); return t && (t.kind === pin.k || t.addon) ? t : null; };
      const end = [pin, endOf(d, pin)].find(term) || null;
      return { pin, end, tp: end && term(end) };
    }
    function toTags(design) {
      const out = [];
      for (const d of design.devices) {
        const tags = d.tags || tagsOf(d);
        tags.forEach((t, i) => {
          const { pin: at, tp } = tagEnd(design, d, i);
          const word = tp && !tp.addon && ["ai", "ao"].includes(tp.kind) ? M[tp.kind] : null;         // the PLC's own analog channel: a special register, full = its count at 10 V
          const address = !tp || tp.addon ? null : word || ["ai", "ao"].includes(tp.kind) ? word?.dev?.[M.pins.filter((p) => p.kind === tp.kind).findIndex((p) => p.key === tp.key)] || null : tp.name;
          const range = word?.full && address ? rangeOf(d, i) : null;
          out.push({ key: t.key, name: t.name, type: t.type, io: t.io, unit: word && !range ? "" : t.unit, address, uid: d.uid, ...(range ? { range, ...scaleOf(range, isCurrent(d, at), word.full) } : {}) });
        });
      }
      return out;
    }

    function newDevice(design, key, seq, x = 40, y = 40) {
      const dev = DEV[key]; if (!dev) return null;
      const d = { uid: "d" + seq, key, variant: dev.def, x, y, wires: {} };
      fitInputs(d, inputMode(design));
      fitOutput(design, d);
      d.tags = freshTags(design, d);
      return d;
    }
    /** The usual tags of this type of device, with a number where another device of the design has the name */
    function freshTags(design, d) {
      const taken = new Set(design.devices.filter((o) => o !== d).flatMap((o) => (o.tags || []).map((t) => t.key)));
      return (tagsOf(d) || []).map((t) => {
        if (!taken.has(t.key)) return { ...t };
        let n = 2; while (taken.has(t.key + n)) n++;
        return { ...t, key: t.key + n, name: `${t.name} ${n}` };
      });
    }
    /** Another type of the same device: wires of pins it does not have go, and tags the user did not rename follow the new type. */
    function setVariant(design, d, key) {
      const usual = tagsOf(d), had = d.tags || [], own = had.some((t, i) => !usual[i] || !t.key.startsWith(usual[i].key) || !/^\d*$/.test(t.key.slice(usual[i].key.length)) || !t.name.startsWith(usual[i].name));
      d.variant = key;
      const fresh = freshTags(design, d), names = new Set(dpins(d).map((p) => p.n));
      if (!own) d.tags = fresh.map((t, i) => (had[i] && usual[i].key === tagsOf(d)[i].key ? had[i] : t));
      else if (had.length !== fresh.length) d.tags = fresh.map((t, i) => had[i] || t);
      for (const n of Object.keys(d.wires || {})) if (!names.has(n)) delete d.wires[n];
    }

    /** "sink" | "source": what the inputs of this design take (the common that is wired, else the PLC's usual way) */
    const inputMode = (design) => M.inFixed || [...new Set(M.pins.filter((p) => p.kind === "x" && p.ss).map((p) => p.ss))].map((ss) => ({ "+24": "sink", "0V": "source" })[pot(design, ss)]).find(Boolean) || M.inPref || null;
    /** A transistor sensor of the other polarity becomes the NPN / PNP type of the same sensor; true when it was changed. */
    function fitInputs(d, mode) {
      const out = (v) => v.pins.find((p) => p.k === "x" && POL[p.out])?.out, now = out(dvar(d)), need = mode === "sink" ? "npn" : mode === "source" ? "pnp" : null;
      if (!now || !need || now === need) return false;
      const was = dvar(d).label || "", l = Object.entries(devOf(d).variants).filter(([, v]) => out(v) === need);
      const same = l.find(([, v]) => (v.label || "").replace(/NPN|PNP/g, "") === was.replace(/NPN|PNP/g, "")) || l[0];
      if (same) d.variant = same[0];
      return !!same;
    }

    /** A type made for one kind of output (the control terminals of a drive, a 0–10 V or 4–20 mA signal) becomes the one for this PLC. */
    function fitOutput(design, d) {
      const l = Object.entries(devOf(d).variants), only = loadOf(d)?.only, sig = (v) => v.pins?.find((p) => p.k === "ao")?.sig;
      const want = M.ao && sig(dvar(d)) && ![...terminals(design).values()].some((p) => p.kind === "aoi") ? (/mA/.test(M.ao.range) ? "mA" : "V") : null;      // (an adapter gives both)
      const same = only && only !== M.out ? l.find(([, v]) => v.load?.only === M.out) : want && sig(dvar(d)) !== want ? l.find(([, v]) => sig(v) === want) : null;
      if (same) d.variant = same[0];
    }

    const newDesign = () => ({ model: M.id, ext24: false, addons: [], jumpers: {}, devices: [] });
    /** A design drawn for another PLC, moved to this one: the devices stay, and only the wires that are right here too.
     *  Sensors this PLC can never read (its inputs take one polarity only) become the NPN / PNP type that fits. */
    function adopt(old) {
      const d = { ...newDesign(), ext24: !!old?.ext24, addons: M.addons ? (old?.addons || []).filter((a) => ADD[a]) : [],
        devices: (old?.devices || []).filter((x) => DEV[x.key]).map((x) => ({ ...x, wires: {}, tags: (x.tags || []).map((t) => ({ ...t })) })) };
      const O = old?.model && old.model !== M.id ? plc(old.model) : null, T0 = O && O.terminals(old), T1 = terminals(d);
      for (const [k, t] of Object.entries(old?.jumpers || {})) {            // (COM0 is an output common on one PLC, the input common on another)
        if (T0 && T0.get(k)?.kind !== T1.get(k)?.kind) continue;
        if (t && jumperVerdict(d, k, t).ok) d.jumpers[k] = t;
      }
      const wasOf = (x) => old.devices.find((o) => o.uid === x.uid)?.wires || {};
      for (const x of d.devices) { if (M.inFixed) fitInputs(x, M.inFixed); fitOutput(d, x); }
      if (d.devices.some((x) => loadOf(x)?.iso)) {                          // a drive that feeds its output group here: commons without another load on them leave the rail
        const other = new Set(d.devices.filter((x) => !loadOf(x)?.iso).flatMap((x) => Object.values(wasOf(x))));
        for (const g of GROUPS) if (!g.ys.some((y) => other.has(y))) delete d.jumpers[g.com];
      }
      for (const x of d.devices) {
        const was = wasOf(x), pins = dpins(x);                              // (the sockets of a LAN switch are terminals of d already)
        for (const first of [true, false]) for (const pin of pins) {        // signals first: the other pins are judged by them
          if (first !== ["x", "y", "ai", "ao", "rtd+", "tc+"].includes(pin.k) || !was[pin.n]) continue;
          const lead = { xc: "x", yc: "y", ycom: "y" }[pin.k];              // the other side of a contact or load: nothing to judge it by without its signal
          if (lead && !pins.some((q) => q.k === lead && x.wires[q.n])) continue;
          if (connectVerdict(d, x, pin, was[pin.n]).ok) x.wires[pin.n] = was[pin.n];
        }
      }
      return d;
    }

    const R = { id: M.id, model: M, terminals, pot, inMode, connectVerdict, jumperVerdict, autoPower, setExt24, external, autoWire, prune, used: usedTerminals, check, tagEnd, toTags, noTags, rangeOf, isCurrent, newDevice, setVariant, wireOrder, adopt, devices: DEV, addons: ADD,
      variantOf: dvar, pinsOf: dpins, loadOf, BUS_TH, newDesign };
    plcCache.set(modelId, R);
    return R;
  }

  const DRAWN = new Set(["esp32doit-devkit-v1", "featheresp32", "XIAO_ESP32C3", "XIAO_ESP32S3", "XIAO_ESP32C5", "XIAO_ESP32C6", "lolin_c3_mini", "nologo_esp32c3_super_mini", "nano_nora", "wt32-eth01", "esp32cam"]);   // in hw_boards.js
  const models = () => (window.HW_MODELS?.models || []).filter((m) => !DRAWN.has(m.id)).map((m) => ({ id: "core:" + m.id, name: m.n, chip: m.c, model: true, maker: $t`ESP32 รุ่นอื่น · ${CHIPS[m.c]?.name || m.c}` }));
  const api = { FW, FW_TYPES, FLASHABLE, board, boards: () => boardDefs(), models, plc, newer, linOf, perUnitOf, calibrate, setCal, needs };
  const L = board(LEGACY.id);
  window.DeviceBuilder = { HEADER: L.HEADER, PARTS, BOARD: LEGACY, gpioVerdict: L.gpioVerdict, connectVerdict: L.connectVerdict, autoWire: L.autoWire,
    check: L.check, toNodeConfig: L.toNodeConfig, fromNodeConfig: L.fromNodeConfig, newPart: L.newPart, install: L.install, rules: api };
  return api;
})();
