// Tests for hw_scene.js (no browser):  node web/hw_scene_test.mjs
// Every board with all parts and every PLC look with all field devices: nothing overlaps, every wire has a way, the drawing is whole.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ["i18n.js", "hw_catalog.js", "hw_parts.js", "hw_boards.js", "hw_models.js", "hw_plc.js", "hw_art.js", "hw_art_parts.js", "hw_art_plc.js", "hw_rules.js", "hw_route.js", "hw_scene.js"]) vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f });
const { HwScene: S, HwRules: R, HW_PLC: P, HW_CATALOG: HW } = ctx.window, PARTS = HW.parts;

let passed = 0;
function t(name, fn) { const t0 = performance.now(), note = fn(); passed++; console.log(`ok - ${name}${note ? ` (${note})` : ""} ${((performance.now() - t0) / 1000).toFixed(1)} s`); }
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const copy = (x) => JSON.parse(JSON.stringify(x));
const overlaps = (rects, gap = 0) => { for (let i = 0; i < rects.length; i++) for (let j = 0; j < i; j++) if (S.hit(rects[i][1], rects[j][1], gap)) return `${rects[i][0]} on ${rects[j][0]}`; return null; };
const whole = (svg, what) => { for (const [k, s] of Object.entries(svg)) if (typeof s === "string" && /undefined|NaN|\[object/.test(s)) assert(false, `${what}: ${k} has ${s.match(/.{60}(undefined|NaN|\[object).{20}/)?.[0]}`); };
const inside = (r, b) => r.x >= b.x - 1 && r.y >= b.y - 1 && r.x + r.w <= b.x + b.w + 1 && r.y + r.h <= b.y + b.h + 1;
const pieces = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function boardWith(B, types) {
  const parts = [];
  for (const type of types) {
    const p = B.newPart(parts, type, parts.length + 1, 0, 0); p.unit = "0.1mm";
    Object.assign(p, S.spotPart(B, parts, p)); parts.push(p);
    B.autoWire(parts, p, S.sideOf(B, p));
  }
  return parts;
}
function plcWith(L, keys, { addons = [], ext24 = false } = {}) {
  const d = L.newDesign(); d.addons = L.model.addons ? addons.slice() : [];
  if (ext24) L.setExt24(d, true);
  L.autoPower(d);
  for (const k of keys) { const x = L.newDevice(d, k, d.devices.length + 1, 0, 0); Object.assign(x, S.spotDevice(L, d, x)); d.devices.push(x); L.autoWire(d, x); }
  return d;
}
function goodBoard(B, parts, what, gap = 0) {
  const s = S.board(B, parts), rects = [["board", s.lay.rect], ...[...s.parts].map(([k, i]) => [k, i.rect])];
  assert(!s.failed.length, `${what}: no way for ${s.failed}`);
  const o = overlaps(rects, gap); assert(!o, `${what}: ${o}`);
  for (const [k, r] of rects) assert(inside(r, s.bounds), `${what}: ${k} outside the drawing`);
  assert(s.wires.length === parts.reduce((a, p) => a + Object.keys(p.wires).length, 0), `${what}: a wire is missing`);
  for (const w of s.wires) {       // ends exactly on the two pins
    const p = parts.find((q) => q.uid === w.uid), a = s.parts.get(w.uid).g.pins.find((q) => q.name === w.pin), h = s.lay.byKey.get(w.key), [x0, y0] = w.pts[0], [x1, y1] = w.pts.at(-1);
    assert(Math.hypot(x0 - p.x - a.x, y0 - p.y - a.y) < .1 && Math.hypot(x1 - h.x, y1 - h.y) < .1, `${what}: ${w.id} does not end on its pins`);
  }
  whole(S.drawBoard(B, parts, s, {}), what);
  return s;
}
function goodPlc(L, d, what, gap = 0) {
  const s = S.plc(L, d), rects = [["plc", s.body], ...s.adapters.map((a) => [a.id, a]), ...s.strips.map((x) => [x.id, x.rect]), ...(s.psu ? [["psu", s.psu.rect]] : []), ...[...s.devices].map(([k, i]) => [k, i.rect])];
  assert(!s.failed.length, `${what}: no way for ${s.failed}`);
  const o = overlaps(rects, gap); assert(!o, `${what}: ${o}`);
  for (const [k, r] of rects) assert(inside(r, s.bounds), `${what}: ${k} outside the drawing`);
  const want = Object.values(d.jumpers).filter(Boolean).length + d.devices.reduce((a, x) => a + Object.keys(x.wires).length, 0);
  assert(s.wires.filter((w) => w.kind !== "feed").length === want, `${what}: ${want} wires in the design, ${s.wires.filter((w) => w.kind !== "feed").length} drawn`);
  whole(S.drawPlc(L, d, s, {}), what);
  return s;
}

t("boards: every pin has a name outside the board, names do not overlap", () => {
  const ids = [...R.boards().map((b) => b.id), ...R.models().map((b) => b.id)];
  for (const id of ids) {
    const B = R.board(id), lay = S.boardLay(B), body = { x: 0, y: 0, w: lay.w, h: lay.h };
    assert(lay.pins.length === B.HEADER.size && lay.pins.every((p) => B.HEADER.has(p.key)), id + ": pins of the drawing and of the rules differ");
    const tags = lay.pins.map((p) => [`${p.key} ${p.label}`, p.tag]), o = overlaps(tags);
    assert(!o, `${id}: name ${o}`);
    for (const [k, r] of tags) assert(!S.hit(r, body) && inside(r, lay.rect), `${id}: ${k} on the board`);
  }
  return `${ids.length} boards`;
});

const types = Object.keys(PARTS);
t("31 boards x all parts, 6 at a time", () => {
  let n = 0, wires = 0, shared = 0;
  for (const b of R.boards()) for (const six of pieces(types, 6)) {
    const B = R.board(b.id), s = goodBoard(B, boardWith(B, six), `${b.id}: ${six}`);
    n++; wires += s.wires.length; shared += s.shared;
  }
  assert(shared < 400, `wires of different nets run in one track over ${Math.round(shared)} units`);
  return `${n} drawings, ${wires} wires, ${Math.round(shared)} units shared`;
});

t("the other ESP32 models: one drawing each", () => {
  const list = R.models();
  list.forEach((m, i) => { const B = R.board(m.id), four = [0, 1, 2, 3].map((k) => types[(i * 7 + k * 23) % types.length]); goodBoard(B, boardWith(B, [...new Set(four)]), `${m.id}: ${four}`); });
  return `${list.length} models`;
});

const looks = new Map();
for (const m of P.models) { const k = [m.art, m.look, m.supply, m.out, m.service ? 1 : 0].join("/"); if (!looks.has(k)) looks.set(k, m); }
const devs = Object.keys(P.devices);
t("every PLC look x all field devices, 9 at a time", () => {
  let n = 0, wires = 0, shared = 0;
  for (const m of looks.values()) pieces(devs, 9).forEach((nine, i) => {
    const L = R.plc(m.id), s = goodPlc(L, plcWith(L, nine, { addons: i % 2 ? ["4ad"] : [], ext24: i % 3 === 2 }), `${m.id}: ${nine}`);
    n++; wires += s.wires.length; shared += s.shared;
  });
  assert(shared < 400, `wires of different nets run in one track over ${Math.round(shared)} units`);
  return `${looks.size} looks, ${n} drawings, ${wires} wires, ${Math.round(shared)} units shared`;
});

t("all 366 PLC models: supply wired, every terminal is on the drawing", () => {
  for (const m of P.models) {
    const L = R.plc(m.id), d = L.newDesign(); L.autoPower(d);
    const s = goodPlc(L, d, m.id);
    for (const p of m.pins) if (p.kind !== "blank") assert(s.terms.has(p.key), `${m.id}: terminal ${p.key} is not drawn`);
  }
  return `${P.models.length} models`;
});

t("24 parts on one board and 40 devices on one PLC", () => {
  const B = R.board("esp32-devkit-v1"), p = boardWith(B, Array.from({ length: 24 }, (_, i) => ["led", "dht22", "button", "relay", "bme280", "pot"][i % 6])), s = S.board(B, p);
  assert(p.length === 24 && !overlaps([...s.parts].map(([k, i]) => [k, i.rect])), "parts overlap");
  const L = R.plc("fx5u-80mr-es"), d = plcWith(L, Array.from({ length: 40 }, (_, i) => ["pb", "prox", "pilot", "valve", "limit", "my2"][i % 6]), { ext24: true }), q = S.plc(L, d);
  assert(d.devices.length === 40 && !overlaps([...q.devices].map(([k, i]) => [k, i.rect])), "devices overlap");
  return `${s.wires.length} + ${q.wires.length} wires, without a way: ${s.failed.length} + ${q.failed.length}`;
});

t("arrange: all items in new places, nothing overlaps, the same wires", () => {
  for (const id of ["esp32-devkit-v1", "arduino-mega-2560", "raspberry-pi-4", "xiao-esp32s3"]) {
    const B = R.board(id), p = boardWith(B, ["dht22", "relay4", "hcsr04", "bme280", "mq", "led"]), w = JSON.stringify(p.map((x) => x.wires));
    for (const x of p) { x.x = 0; x.y = 0; }
    S.arrangeBoard(B, p);
    goodBoard(B, p, id + " arranged", 10); assert(JSON.stringify(p.map((x) => x.wires)) === w, "wires changed");
  }
  for (const id of ["fx5u-32mr-es", "fx5uj-24mt-ess", P.models.find((m) => /1214C DC\/DC\/DC/.test(m.name)).id]) {
    const L = R.plc(id), d = plcWith(L, ["pb", "prox", "pilot", "valve", "gw_wt32", "sw_eth", "tx010", "my2"], { addons: ["4ad"] }), w = JSON.stringify(d.devices.map((x) => x.wires));
    for (const x of d.devices) { x.x = 0; x.y = 0; }
    S.arrangePlc(L, d);
    goodPlc(L, d, id + " arranged", 10); assert(JSON.stringify(d.devices.map((x) => x.wires)) === w, "wires changed");
  }
});

t("an item put down on the board or on another item goes to the nearest free place", () => {
  const B = R.board("esp32-devkit-v1"), p = boardWith(B, ["dht22", "relay", "bme280"]);
  const [a, b] = p; b.x = a.x + 20; b.y = a.y + 10;
  assert(S.settlePart(B, p, b) && !S.settlePart(B, p, b), "moved once, then it stays");
  goodBoard(B, p, "part on a part");
  b.x = 60; b.y = 100; S.settlePart(B, p, b); goodBoard(B, p, "part on the board");
  const far = { x: b.x, y: b.y - 4000 }; Object.assign(b, far); assert(!S.settlePart(B, p, b) && b.x === far.x && b.y === far.y, "a free place is kept");
  const L = R.plc("fx5u-32mr-es"), d = plcWith(L, ["pb", "prox", "pilot"]);
  d.devices[1].x = d.devices[0].x + 30; d.devices[1].y = d.devices[0].y; S.settleDevice(L, d, d.devices[1]); goodPlc(L, d, "device on a device");
  d.devices[1].x = 300; d.devices[1].y = 200; S.settleDevice(L, d, d.devices[1]); goodPlc(L, d, "device on the PLC");
});

t("another board: the parts keep their side and stay clear; back on the first board they are where they were", () => {
  const A = R.board("esp32-devkit-v1"), p0 = boardWith(A, ["dht22", "relay", "bme280", "hcsr04", "led"]);
  for (const b of R.boards()) {
    const B = R.board(b.id), p = copy(p0);
    B.adopt(A, p); S.followBoard(A, B, p);
    goodBoard(B, p, "moved to " + b.id);
    const same = copy(p0); S.followBoard(A, A, same, 0);
    assert(JSON.stringify(same) === JSON.stringify(p0), "the same board: nothing moves");
  }
});

t("another PLC and other adapters: the devices follow", () => {
  const A = R.plc("fx5u-32mr-es"), a = plcWith(A, ["pb", "prox", "pilot", "valve", "tx010", "gw_wt32"]);
  for (const m of looks.values()) { const L = R.plc(m.id), before = S.frame(A, a), d = L.adopt(a); S.followPlc(before, L, d); goodPlc(L, d, "moved to " + m.id); }
  const d = copy(a);
  for (const add of [["4ad"], ["4ad", "4da"], ["4ad", "4da", "4pt", "485"], []]) { const before = S.frame(A, d); d.addons = add; A.prune(d); S.followPlc(before, A, d); goodPlc(A, d, "adapters " + add); }
  const same = copy(a); S.followPlc(S.frame(A, same), A, same, 0);
  assert(JSON.stringify(same) === JSON.stringify(a), "nothing changed: nothing moves");
});

t("a PLC the user describes is drawn from 1 to 64 points", () => {
  let n = 0;
  for (const nx of [1, 8, 24, 64]) for (const ny of [1, 6, 64]) for (const [supply, out, names] of [["ac", "relay", "octal"], ["dc", "sink", "dec"], ["dc", "source", "octal"]]) {
    const m = P.custom({ name: "ตู้ A", nx, ny, supply, out, names, ai: nx > 8 ? 4 : 0, ao: ny > 6 ? 2 : 0, eth: nx > 1, rs485: ny > 1 });
    m.id = "custom-test" + n++; P.byId.set(m.id, m);
    const L = R.plc(m.id); goodPlc(L, plcWith(L, ["pb", "pilot"]), `custom ${nx}/${ny} ${supply} ${out}`); P.byId.delete(m.id);
  }
  return `${n} PLCs`;
});

t("LAN switch: its sockets are terminals of the drawing, the cables end on them", () => {
  const L = R.plc("fx5u-32mr-es"), d = plcWith(L, ["gw_wt32", "hmi", "sw_eth"]); for (const x of d.devices) L.autoWire(d, x);
  const s = goodPlc(L, d, "LAN"), sw = d.devices[2];
  for (const p of ["P2", "P3", "P4", "P5"]) assert(s.terms.get(`${sw.uid}:${p}`)?.owner === sw.uid, p + " missing");
  const lan = s.wires.filter((w) => w.k === "eth");
  assert(lan.length === 3 && new Set(lan.map((w) => w.target)).size === 3, "three cables in three sockets");
  for (const w of lan) { const q = s.terms.get(w.target), [x, y] = w.pts.at(-1); assert(Math.hypot(x - q.x, y - q.y) < .1, w.id + " does not end in its socket"); }
});

t("marks, selection and dragging only change what they should", () => {
  const B = R.board("esp32-devkit-v1"), p = boardWith(B, ["dht22", "relay"]), s = S.board(B, p), plain = S.drawBoard(B, p, s, {});
  const ui = { selected: "p1", wireSel: { kind: "part", uid: "p2", pin: "IN" }, pending: { from: "board", key: "L3" }, bad: new Set(["p1"]), warn: new Set(["p2"]), mark: () => "can", markPin: () => "cannot" }, full = S.drawBoard(B, p, s, ui);
  whole(full, "marked");
  assert(full.unit === plain.unit, "the picture of the board does not change with the selection");
  assert(/bd-part bad sel/.test(full.items) && /bd-part warn/.test(full.items) && / cannot"/.test(full.items) && (full.tags.match(/ can/g) || []).length >= B.HEADER.size - 1 && /picked/.test(full.tags) && /bd-wire-g sel/.test(full.wires), "marks missing");
  const drag = S.drawBoard(B, p, S.board(B, p, { quick: true }), { wiresOnly: true });
  assert(Object.keys(drag).sort().join() === "rails,wires" && drag.wires.length > 100, "only wires while dragging");
  const L = R.plc("fx5u-32mr-es"), d = plcWith(L, ["pb", "pilot"]), q = S.plc(L, d), x = S.drawPlc(L, d, q, { selected: "d1", pending: { from: "bus", key: "@0V" }, wireSel: { kind: "jumper", key: "S/S" }, mark: () => "cannot", markPin: () => "can" });
  whole(x, "marked PLC");
  assert(/bd-bus cannot picked/.test(x.rails) && /term cannot/.test(x.tags) && /bd-wire-g sel/.test(x.wires) && / can"/.test(x.items), "marks missing on the PLC");
});

console.log(`\nhw_scene: ${passed} passed`);
