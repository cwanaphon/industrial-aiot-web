// Tests for Phase 3 12-column dashboard layout engine (no browser):  node web/dash_layout_test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(readFileSync(join(here, "i18n.js"), "utf8"), ctx);
vm.runInContext(readFileSync(join(here, "widgets.js"), "utf8"), ctx, { filename: "widgets.js" });
vm.runInContext(readFileSync(join(here, "dash_layout.js"), "utf8"), ctx, { filename: "dash_layout.js" });
vm.runInContext(readFileSync(join(here, "dashio.js"), "utf8"), ctx, { filename: "dashio.js" });
const L = ctx.window.DashLayout;
const W = ctx.window.PlcW;
const IO = ctx.window.DashIo;

let passed = 0;
function t(name, fn) { fn(); passed++; console.log("ok -", name); }
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }

function noOverlap(items) {
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].page !== items[j].page) continue;
      if (L.overlaps(items[i], items[j])) return false;
    }
  }
  return true;
}

t("legacy v2 size widgets migrate cleanly onto 12-column grid with zero overlaps", () => {
  const legacy = [
    { id: "a", type: "status", machine: "line01", size: "m" },
    { id: "b", type: "kpi", machine: "line01", metric: "oee", size: "s" },
    { id: "c", type: "kpi", machine: "line01", metric: "energy", size: "s" },
    { id: "d", type: "events", machine: "line01", size: "l" },
  ];
  const out = L.normalize(legacy);
  assert(out.length === 4, "4 widgets");
  assert(noOverlap(out), "no overlaps: " + JSON.stringify(out));
  assert(out.every((w) => w.x >= 0 && w.x + w.w <= 12 && w.y >= 0 && w.page === "p1"), "within 12 cols");
  assert(out.find((w) => w.id === "d").w === 12, "full row = 12 cols");
});

t("moveWidget keeps moved widget at target and pushes colliding widgets down", () => {
  const items = L.normalize([
    { id: "a", page: "p1", x: 0, y: 0, w: 6, h: 2 },
    { id: "b", page: "p1", x: 6, y: 0, w: 6, h: 2 },
  ]);
  const moved = L.moveWidget(items, "b", 0, 0);
  const b = moved.find((w) => w.id === "b"), a = moved.find((w) => w.id === "a");
  assert(b.x === 0 && b.y === 0, "moved widget stays at (0,0)");
  assert(a.y >= 2, "colliding widget pushed below y=2, got " + a.y);
  assert(noOverlap(moved), "zero overlaps");
});

t("resizeWidget clamps width/height and resolves collisions", () => {
  const items = L.normalize([
    { id: "a", page: "p1", x: 0, y: 0, w: 4, h: 2 },
    { id: "b", page: "p1", x: 4, y: 0, w: 4, h: 2 },
  ]);
  const res = L.resizeWidget(items, "a", 8, 4);
  const a = res.find((w) => w.id === "a");
  assert(a.w === 8 && a.h === 4, "resized to 8x4");
  assert(noOverlap(res), "resolved overlap after resize");
  const clamped = L.resizeWidget(res, "a", 99, 1);
  const ac = clamped.find((w) => w.id === "a");
  assert(ac.w === 12 && ac.h === 2, "clamped to [2..12] x [2..12]");
});

t("cards may lie next to and on top of each other: free placing, half steps, layers", () => {
  const items = [{ id: "a", page: "p1", x: 0, y: 0, w: 6, h: 4, type: "tag", view: "tank" }, { id: "b", page: "p1", x: 6, y: 0, w: 3, h: 2, type: "text", text_style: "label", text: "T-101" }, { id: "c", page: "p1", x: 6, y: 2, w: 3, h: 2, type: "tag", view: "lamp" }];
  const free = L.moveWidget(items, "b", 1.5, 0.5, 12, true), by = (l, id) => l.find((w) => w.id === id);
  assert(by(free, "b").x === 1.5 && by(free, "b").y === 0.5 && by(free, "a").y === 0, "lies on a, a stays");
  assert(!noOverlap(free) && L.hasLayers(free) && !L.hasLayers(items), "layers are seen");
  const kept = L.normalize(JSON.parse(JSON.stringify(free)));
  assert(by(kept, "b").x === 1.5 && by(kept, "b").y === 0.5 && by(kept, "a").y === 0 && by(kept, "b").w === 3, "a stored page opens as it was saved");
  const on = L.dropOn(items, free, "b");
  assert(by(on, "b").z === 1 && !by(on, "a").z, "what is dropped on another card lies on top");
  assert(L.dropOn(on, L.moveWidget(on, "a", 0, 0.5, 12, true), "a").find((w) => w.id === "a").z === undefined, "a card moved under its text stays under it");
  const back = L.layer(on, "b", "back");
  assert(by(back, "b").z === -1 && by(L.layer(back, "b", "front"), "b").z === 1, "to back and to front");
  assert(L.layer(items, "c", "front") === items, "a card that lies on nothing keeps its layer");
  assert(noOverlap(L.packAllPages(free)), "others make room when that is chosen");
  assert(by(L.moveWidget(items, "c", 5.74, 1.2, 12, true), "c").x === 5.5 && by(L.moveWidget(items, "c", 99, -3, 12, true), "c").x === 9, "half steps, inside the page");
  const small = (w) => { const r = L.resizeWidget([{ id: "a", page: "p1", x: 0, y: 0, w: 6, h: 4, ...w }], "a", 0, 0, 12, true)[0]; return `${r.w}x${r.h}`; };
  assert(small({ type: "text", text_style: "label" }) === "1x0.5" && small({ type: "tag", view: "pilot", card: "plain", head: "off" }) === "1x1" && small({ type: "tag", view: "pilot" }) === "2x2", "only a text or a bare figure may be small");
});

t("a template never shows the state of a machine from a measured value", () => {
  const num = { tag_key: "motor_temp_c", name_th: "Motor temperature", data_type: "int16", unit: "°C" }, bit = { tag_key: "run", name_th: "Running", data_type: "bool" };
  const tpl = { widgets: [{ x: 0, y: 0, w: 2, h: 3, type: "tag", role: "status", match: "status|state", view: "tower", title: "Line signal" }] };
  const [a] = L.instantiateTemplate(tpl, "m1", [num, bit]), [b] = L.instantiateTemplate(tpl, "m1", [num]), [c] = L.instantiateTemplate(tpl, "m1", [num, bit, { tag_key: "st", name_th: "State", data_type: "int16", role: "status" }]);
  assert(a.tag === "run" && a.view === "tower" && !a.title, "the tower takes an on/off tag, under the name of that tag");
  assert(b.tag === "motor_temp_c" && b.view === "number", "without one it is a plain number");
  assert(c.tag === "st" && c.view === "tower" && c.title === "Line signal", "the status tag comes first");
});

t("nextSlot finds open space before starting a new row", () => {
  const items = [{ id: "a", page: "p1", x: 0, y: 0, w: 4, h: 3 }];
  const s = L.nextSlot(items, "p1", 4, 3);
  assert(s.x === 4 && s.y === 0, "fits right next to a: " + JSON.stringify(s));
});

t("factory templates instantiate cleanly with role mapping and zero overlaps", () => {
  const tags = [
    { tag_key: "cur", role: "motor_current_a", data_type: "float32", enabled: true },
    { tag_key: "tmp", role: "motor_temp_c", data_type: "float32", enabled: true },
    { tag_key: "pwr", role: "power_watt", data_type: "float32", enabled: true },
    { tag_key: "cyc", role: "cycle_time_ms", data_type: "int16", enabled: true },
  ];
  let seq = 0;
  for (const tpl of L.BUILTIN_TEMPLATES) {
    const ws = L.instantiateTemplate(tpl, "line01", tags, () => "w" + (++seq));
    assert(ws.length >= 5, tpl.id + " has widgets");
    assert(noOverlap(ws), tpl.id + " no overlaps");
    assert(ws.filter((w) => w.type === "tag").every((w) => w.tag && !w.role), tpl.id + " mapped roles to tag keys");
  }
});

t("parseDashHash handles #dash, #dash/<id>, #dash/<id>?kiosk and non-dash hashes", () => {
  assert(JSON.stringify(L.parseDashHash("#dash")) === JSON.stringify({ isDash: true, dashId: null, kiosk: false }), "plain #dash");
  assert(JSON.stringify(L.parseDashHash("#dash/abc-123?kiosk")) === JSON.stringify({ isDash: true, dashId: "abc-123", kiosk: true }), "kiosk with id");
  assert(JSON.stringify(L.parseDashHash("#dash?kiosk=1")) === JSON.stringify({ isDash: true, dashId: null, kiosk: true }), "kiosk no id");
  assert(JSON.stringify(L.parseDashHash("#dash/abc?kiosk=0")) === JSON.stringify({ isDash: true, dashId: "abc", kiosk: false }), "kiosk=0 off");
  assert(!L.parseDashHash("#plant").isDash, "not dash");
});

t("all multi-industry templates match diverse sensor tags cleanly with zero overlaps", () => {
  assert(L.BUILTIN_TEMPLATES.length >= 19, "at least 19 industry templates");
  const tags = [
    { tag_key: "temp_c", name_th: "อุณหภูมิ", unit: "°C", data_type: "float32", enabled: true },
    { tag_key: "humid_pct", name_th: "ความชื้น", unit: "%RH", data_type: "float32", enabled: true },
    { tag_key: "soil_pct", name_th: "ความชื้นดิน", unit: "%", data_type: "float32", enabled: true },
    { tag_key: "lux", name_th: "แสง", unit: "lx", data_type: "float32", enabled: true },
    { tag_key: "pressure_bar", name_th: "แรงดัน", unit: "bar", data_type: "float32", enabled: true },
    { tag_key: "flow_lpm", name_th: "อัตราไหล", unit: "L/min", data_type: "float32", enabled: true },
    { tag_key: "co2_ppm", name_th: "CO2", unit: "ppm", data_type: "float32", enabled: true },
    { tag_key: "power_w", name_th: "กำลังไฟ", unit: "W", data_type: "float32", enabled: true },
    { tag_key: "soc_pct", name_th: "แบตเตอรี่", unit: "%", data_type: "float32", enabled: true },
    { tag_key: "sp_temp", name_th: "ตั้งอุณหภูมิ", unit: "°C", device: "D1000", writable: true, data_type: "int16", enabled: true },
  ];
  let seq = 0;
  for (const tpl of L.BUILTIN_TEMPLATES) {
    assert(tpl.category && tpl.description && tpl.icon, tpl.id + " has metadata");
    const ws = L.instantiateTemplate(tpl, "site01", tags, () => "t" + (++seq));
    assert(ws.length >= 5, tpl.id + " instantiated >= 5 widgets");
    assert(noOverlap(ws), tpl.id + " has zero overlaps");
    assert(ws.every((w) => !w.match && !w.role), tpl.id + " cleaned match/role fields");
    const sp = ws.find((w) => w.type === "setpoint");
    if (sp) assert(sp.tag === "sp_temp", tpl.id + " matched writable setpoint tag, got " + sp.tag);
    for (const grp of ws.filter((w) => w.type === "group" || w.type === "mchart")) {
      assert(Array.isArray(grp.tags) && grp.tags.length >= 2, tpl.id + " " + grp.type + " populated tags");
    }
  }
});

t("PlcW renders every view, 3-tier thresholds, state map & icons without NaN/undefined", () => {
  assert(W.VIEWS.length === 24 && new Set(W.VIEWS.map((v) => v[0])).size === 24, "24 different tag views");
  assert(W.VIEWS.every(([, label, fam]) => label && ["value", "gauge", "tube", "lamp", "chart"].includes(fam)), "every view has a name and a family");
  assert(Object.keys(W.ICONS).length >= 16, "16+ industry icons");
  const numTag = { tag_key: "temp_c", name_th: "อุณหภูมิ", unit: "°C", data_type: "float32", min_value: 0, max_value: 100, decimals: 1 };
  const boolTag = { tag_key: "pump_on", name_th: "ปั๊มน้ำ", unit: "", data_type: "bool" };
  for (const [view] of W.VIEWS) for (const tag of W.BOOL_VIEWS.has(view) ? [boolTag, numTag] : [numTag]) for (const v of tag === boolTag ? [0, 1, null] : [62.5, -40, 1e6, 0, null, undefined]) for (const sample of [false, true]) {
    const html = W.tagInner(tag, v, view, "Test", "w1", {
      color: "cyan", icon: "temp", warn_high: 60, crit_high: 80, on_label: "เปิดปั๊ม", off_label: "ปิดปั๊ม", symbol: "pump", target: 80, sample,
    });
    assert(html && html.length > 30, view + " rendered html");
    assert(!/\bNaN\b|undefined|Infinity/.test(html), `${view} of ${v} has no NaN/undefined: ${html}`);
    assert(!sample || !html.includes("<canvas"), view + " as an example is drawn without a chart object");
  }
  for (const symbol of Object.keys(W.SYMBOLS)) for (const v of [0, 1]) assert(/<svg[\s\S]*<\/svg>/.test(W.tagInner(boolTag, v, "equip", "", "w1", { symbol })), symbol + " is drawn");
  // 3-tier threshold states
  assert(W.tagState(numTag, 40, { warn_high: 60, crit_high: 80 }) === "ok", "40 is ok");
  assert(W.tagState(numTag, 65, { warn_high: 60, crit_high: 80 }) === "warn_high", "65 is warn_high");
  assert(W.tagState(numTag, 85, { warn_high: 60, crit_high: 80 }) === "high", "85 is high");
  assert(W.tagState(numTag, 15, { warn_low: 20, crit_low: 10 }) === "warn_low", "15 is warn_low");
  assert(W.tagState(numTag, 5, { warn_low: 20, crit_low: 10 }) === "low", "5 is low");
  // State map & bool custom labels
  assert(W.valueText(numTag, 2, { state_map: "0=หยุด, 1=เดิน, 2=พัก" }) === "พัก", "state_map lookup");
  assert(W.valueText(boolTag, 1, { on_label: "เปิดวาล์ว", off_label: "ปิดวาล์ว" }) === "เปิดวาล์ว", "custom ON label");
  assert(W.valueText(boolTag, 0, { on_label: "เปิดวาล์ว", off_label: "ปิดวาล์ว" }) === "ปิดวาล์ว", "custom OFF label");
  // Native <progress> ring check
  const ring = W.ringHtml(numTag, 75, { color: "green" });
  assert(ring.includes('<progress class="w-ring" value="75"'), "progress ring uses native <progress>");
});

t("a card is never smaller than what stands on it", () => {
  const at = (w) => L.resizeWidget([{ id: "a", page: "p1", x: 0, y: 0, w: 6, h: 4, ...w }], "a", 1, 1)[0];
  for (const [w, size] of [[{ type: "tag", view: "number" }, "2x2"], [{ type: "tag", view: "chart" }, "3x2"], [{ type: "setpoint" }, "3x2"], [{ type: "setpoint", presets: [1, 2] }, "3x3"], [{ type: "setpoint", sp_style: "fader" }, "2x3"], [{ type: "group" }, "3x2"]]) {
    const r = at(w);
    assert(`${r.w}x${r.h}` === size, `${w.type} ${w.view || w.sp_style || ""} smallest is ${size}, got ${r.w}x${r.h}`);
  }
  for (const tpl of L.BUILTIN_TEMPLATES) for (const w of tpl.widgets) { const f = L.fitSize(w, w.w, w.h); assert(f.w === w.w && f.h === w.h, `${tpl.id}: ${w.type} ${w.title || ""} is large enough`); }
});

t("templates name only what they are sure of, and have an example for every widget", () => {
  const tpl = { id: "x", name: "x", widgets: [{ page: "p1", x: 0, y: 0, w: 3, h: 2, type: "tag", view: "gauge", match: "pressure", title: "Pressure", icon: "gauge" }, { page: "p1", x: 3, y: 0, w: 3, h: 2, type: "tag", view: "lamp", bool: true, match: "door", title: "Door" }] };
  const [w, ...rest] = L.instantiateTemplate(tpl, "m", [{ tag_key: "zz", name_th: "Other", data_type: "float32", enabled: true }], () => "i");
  assert(w.tag === "zz" && !w.title && !w.icon, "another tag does not get the title of the template");
  assert(!rest.length, "an ON/OFF widget without an ON/OFF tag is left out");
  const [p] = L.instantiateTemplate(tpl, "m", [{ tag_key: "pressure_bar", name_th: "P1", unit: "bar", data_type: "float32", enabled: true }], () => "i");
  assert(p.title === "Pressure", "a sure match keeps the title");
  for (const x of L.BUILTIN_TEMPLATES) for (const y of x.widgets) {
    const s = L.sampleOf(y);
    assert(s.tag.max_value > s.tag.min_value && s.value >= s.tag.min_value && s.value <= s.tag.max_value, `${x.id}: sample inside its range`);
    if (y.type === "tag") assert(!/\bNaN\b|undefined/.test(W.tagInner(s.tag, s.value, y.view, y.title, "s", { ...y, sample: true })), `${x.id}: ${y.title} example`);
  }
  assert(!/emergency|e-stop|ฉุกเฉิน/i.test(JSON.stringify(L.BUILTIN_TEMPLATES)), "no emergency stop on a dashboard");
});

t("DashIo maps writable PLC numeric tags to setpoint widgets and has a size for every view", () => {
  const machines = [{ machine_id: "plc01", machine_name: "Boiler PLC", protocol: "slmp", plc_model: "FX5U" }];
  const tags = [
    { machine_id: "plc01", tag_key: "sp_temp", name_th: "ตั้งอุณหภูมิ", unit: "°C", device: "D1000", data_type: "int16", writable: true, enabled: true },
    { machine_id: "plc01", tag_key: "pump_cmd", name_th: "สั่งปั๊ม", unit: "", device: "M1100", data_type: "bool", writable: true, enabled: true },
    { machine_id: "plc01", tag_key: "tank_lvl", name_th: "ระดับน้ำ", unit: "%", device: "D100", data_type: "float32", writable: false, enabled: true },
  ];
  const groups = IO.rowsOf(machines, tags, [], true);
  assert(groups.length === 1 && groups[0].rows.length === 3, "3 rows");
  const spRow = groups[0].rows.find((r) => r.key === "sp_temp");
  const swRow = groups[0].rows.find((r) => r.key === "pump_cmd");
  assert(spRow.view === "setpoint" && spRow.sp === true, "writable numeric PLC tag defaults to setpoint");
  assert(swRow.view === "switch" && swRow.plc === true, "writable bool PLC tag defaults to switch");
  const spW = IO.widgetOf("plc01", spRow, "setpoint");
  assert(spW.type === "setpoint" && spW.tag === "sp_temp" && spW.unit === "°C", "setpoint widget shape");
  const dialW = IO.widgetOf("plc01", groups[0].rows.find((r) => r.key === "tank_lvl"), "dial");
  assert(dialW.type === "tag" && dialW.view === "dial" && dialW.w === 3 && dialW.h === 3, "dial widget shape");
  for (const [view] of W.VIEWS) assert(IO.SIZE[view]?.length === 2, view + " has a size");
});

console.log(`\ndash_layout: ${passed} passed`);
