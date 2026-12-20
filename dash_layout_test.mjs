// Tests for Phase 3 12-column dashboard layout engine (no browser):  node web/dash_layout_test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(readFileSync(join(here, "i18n.js"), "utf8"), ctx); vm.runInContext(readFileSync(join(here, "dash_layout.js"), "utf8"), ctx, { filename: "dash_layout.js" });
const L = ctx.window.DashLayout;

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

console.log(`\ndash_layout: ${passed} passed`);
