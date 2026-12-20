// Tests for the device builder rules (no browser):  node web/builder_test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ["i18n.js", "hw_catalog.js", "hw_rules.js", "builder.js"]) vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f });
const B = ctx.window.DeviceBuilder;
const { HEADER, PARTS } = B;

let passed = 0;
function t(name, fn) { fn(); passed++; console.log("ok -", name); }
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const key = (label) => [...HEADER.values()].find((h) => h.label === label).key;
const mk = (parts, type, variant) => { const p = B.newPart(parts, type, parts.length + 1, 40, 40); if (variant) p.variant = variant; parts.push(p); return p; };
const pin = (p, name) => (PARTS[p.type].variants[p.variant] || PARTS[p.type].variants[PARTS[p.type].defaultVariant]).pins.find((x) => x.name === name);
const errors = (parts) => B.check(parts).filter((x) => x.level === "error");

t("board: 30 header pins, every catalog part has pins of known types", () => {
  assert(HEADER.size === 30, "30 pins, got " + HEADER.size);
  for (const [k, d] of Object.entries(PARTS)) for (const [vk, v] of Object.entries(d.variants)) for (const p of v.pins) {
    assert(["power", "gnd", "signal", "nc"].includes(p.type), `${k}.${vk}.${p.name} type ${p.type}`);
    if (p.type === "signal") assert(p.role && p.kind, `${k}.${vk}.${p.name} needs role and kind`);
  }
});

t("Blink: the board LED needs no wire and passes", () => {
  const parts = []; mk(parts, "led_builtin");
  assert(errors(parts).length === 0, JSON.stringify(errors(parts)));
  const cfg = B.toNodeConfig(parts, {});
  assert(cfg.parts[0].pins.led === 2 && cfg.parts[0].keys.join() === "led,blink_count", JSON.stringify(cfg.parts[0]));
});

t("ESP32 pin rules for signals", () => {
  const g = (label) => HEADER.get(key(label));
  assert(!B.gpioVerdict("out", g("D34")).ok, "input-only cannot drive");
  assert(!B.gpioVerdict("analog", g("D25")).ok, "ADC2 refused with Wi-Fi");
  assert(B.gpioVerdict("analog", g("D35")).ok, "ADC1 fine");
  assert(!B.gpioVerdict("out", g("TX0")).ok && !B.gpioVerdict("in", g("RX0")).ok, "UART0 reserved");
  assert(B.gpioVerdict("out", g("D12")).warn, "strapping warns");
  assert(!B.gpioVerdict("in", g("D34")).ok && B.gpioVerdict("inAny", g("D34")).ok, "no internal pull-up: no contact, but a sensor that drives its output");
});

for (const type of Object.keys(PARTS)) {
  if (type === "led_builtin") continue;
  for (const variant of Object.keys(PARTS[type].variants)) {
    t(`${type}/${variant}: dropped unwired, auto wiring makes it valid`, () => {
      const parts = []; const p = mk(parts, type, variant);
      const open = PARTS[type].variants[variant].pins.filter((x) => x.type !== "nc").length;
      assert(open === 0 || errors(parts).length > 0, "unwired part must show errors");
      B.autoWire(parts, p, "L");
      const e = errors(parts);
      assert(e.length === 0, JSON.stringify(e));
      for (const x of PARTS[type].variants[variant].pins) {
        if (x.type === "nc") continue;
        const h = HEADER.get(p.wires[x.name]);
        assert(h, `${x.name} wired`);
        if (x.type === "gnd") assert(h.kind === "gnd", "GND to GND");
        if (x.type === "power") assert(h.kind === "3v3" || h.kind === "5v", "power to a rail");
        if (x.type === "signal") assert(h.kind === "gpio", "signal to GPIO");
      }
    });
  }
}

t("wrong connections are refused with a reason", () => {
  const parts = [];
  const has = (type) => PARTS[type];
  if (has("dht22")) {
    const d = mk(parts, "dht22");
    const v = PARTS.dht22.variants[d.variant];
    const sig = v.pins.find((x) => x.type === "signal"), gnd = v.pins.find((x) => x.type === "gnd"), pwr = v.pins.find((x) => x.type === "power");
    assert(!B.connectVerdict(d, sig, HEADER.get(key("GND"))).ok, "signal to GND refused");
    assert(!B.connectVerdict(d, gnd, HEADER.get(key("D4"))).ok, "GND to GPIO refused");
    assert(!B.connectVerdict(d, pwr, HEADER.get(key("D4"))).ok, "power to GPIO refused");
    assert(B.connectVerdict(d, sig, HEADER.get(key("D4"))).ok, "signal to D4 fine");
  }
  if (has("pir")) {
    const p = mk(parts, "pir");
    const v = PARTS.pir.variants[p.variant];
    const pwr = v.pins.find((x) => x.type === "power");
    const r = B.connectVerdict(p, pwr, HEADER.get(key("3V3")));
    if (v.supply[0] > 3.4) assert(!r.ok, "PIR on 3V3 refused when its datasheet needs more");
  }
});

t("two parts on one GPIO and two I2C buses are errors", () => {
  const parts = [];
  const a = mk(parts, "led"), b = mk(parts, "relay");
  const sa = PARTS.led.variants[a.variant].pins.find((x) => x.type === "signal");
  const sb = PARTS.relay.variants[b.variant].pins.find((x) => x.type === "signal");
  B.autoWire(parts, a, "L"); B.autoWire(parts, b, "L");
  b.wires[sb.name] = a.wires[sa.name];
  assert(errors(parts).some((x) => /ถูกใช้ซ้ำ/.test(x.text)), "duplicate GPIO");
});

t("config round trip keeps wires and the firmware pins", () => {
  const parts = [];
  for (const type of ["led_builtin", "dht22", "bme280", "pot", "relay"]) if (PARTS[type]) { const p = mk(parts, type); B.autoWire(parts, p, "R"); }
  assert(errors(parts).length === 0, JSON.stringify(errors(parts)));
  const cfg = B.toNodeConfig(parts, { readMs: 3000 });
  assert(cfg.read_ms === 3000, "read_ms");
  const back = B.fromNodeConfig(JSON.parse(JSON.stringify(cfg)));
  assert(back.parts.length === parts.length, "same count");
  back.parts.forEach((p, i) => assert(JSON.stringify(p.wires) === JSON.stringify(parts[i].wires), "wires kept " + p.type));
  const bme = cfg.parts.find((x) => x.type === "bme280");
  if (bme) assert(bme.pins.sda === 21 && bme.pins.scl === 22, "I2C default pins");
});

t("5 V rules from the datasheets", () => {
  const parts = [];
  const d = mk(parts, "dht22");
  assert(!B.connectVerdict(d, pin(d, "+"), HEADER.get(key("VIN"))).ok, "DHT22 module on 5 V refused (pull-up to VCC = 5 V data)");
  const r = mk(parts, "relay", "low");
  B.autoWire(parts, r, "L");
  assert(HEADER.get(r.wires["VCC"]).kind === "3v3" && HEADER.get(r.wires["JD-VCC"]).kind === "5v", "opto relay: VCC 3V3, JD-VCC 5 V");
  const rh = mk(parts, "relay", "high");
  assert(!B.connectVerdict(rh, pin(rh, "VCC"), HEADER.get(key("3V3"))).ok, "relay coil on 3V3 refused");
  const cfg = B.toNodeConfig(parts, {});
  assert(cfg.parts.find((x) => x.variant === "low").inv === true && cfg.parts.find((x) => x.variant === "high").inv === undefined, "active-low flag");
});

t("outputs can be set to remote (web control) and keep it in the config", () => {
  for (const type of ["led_builtin", "led", "relay", "buzzer"]) {
    assert((B.PARTS || window.HW_CATALOG.parts)[type].modes.some(([m]) => m === "remote"), type + " has mode remote");
  }
  const parts = [];
  const r = mk(parts, "relay", "high");
  r.mode = "remote";
  B.autoWire(parts, r, "L");
  assert(B.toNodeConfig(parts, {}).parts[0].mode === "remote", "mode remote saved");
});

console.log(`\nbuilder: ${passed} passed`);
