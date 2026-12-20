/* Pure 12-column grid layout & template engine for Phase 3 custom dashboards (no DOM, tested by dash_layout_test.mjs).
 *
 * Every widget has: { id, page, x, y, w, h, ... } where x in [0..cols-w], y >= 0, w in [2..cols], h in [2..12].
 * Legacy v2 widgets with only { size: "s"|"m"|"l" } are migrated cleanly onto 12 columns without losing data.
 */
window.DashLayout = (() => {
  "use strict";
  const COLS = 12;
  const MIN_W = 2, MIN_H = 2, MAX_H = 12;
  const LEGACY_W = { s: 3, m: 6, l: 12 };
  const LEGACY_H = { s: 2, m: 3, l: 3 };

  const num = (v, d) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);

  function clampRect(item, cols = COLS) {
    const w = Math.max(MIN_W, Math.min(cols, num(item.w, LEGACY_W[item.size] || 4)));
    const h = Math.max(MIN_H, Math.min(MAX_H, num(item.h, LEGACY_H[item.size] || 3)));
    const x = Math.max(0, Math.min(cols - w, num(item.x, 0)));
    const y = Math.max(0, num(item.y, 0));
    return { x, y, w, h };
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  /** Upgrade legacy widgets (no x/y/w/h) and normalize page id. Returns new array of shallow copies. */
  function normalize(widgets, defaultPage = "p1", cols = COLS) {
    let cx = 0, cy = 0, rowH = 0;
    const out = [];
    for (const raw of (Array.isArray(widgets) ? widgets : [])) {
      const page = raw.page || defaultPage;
      const hasPos = Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y)) && Number.isFinite(Number(raw.w));
      if (hasPos) {
        const r = clampRect(raw, cols);
        out.push({ ...raw, page, ...r });
      } else {
        const w = LEGACY_W[raw.size] || 6;
        const h = raw.type === "text" ? 1 : (raw.view === "chart" || raw.type === "events" ? 3 : LEGACY_H[raw.size] || 2);
        if (cx + w > cols) { cx = 0; cy += rowH; rowH = 0; }
        out.push({ ...raw, page, x: cx, y: cy, w, h: Math.max(MIN_H, h) });
        cx += w;
        rowH = Math.max(rowH, Math.max(MIN_H, h));
      }
    }
    return packAllPages(out, cols);
  }

  /** Resolve collisions on one page: priorityId keeps its position; colliding items push downwards deterministically. */
  function packPage(items, cols = COLS, priorityId = null) {
    const list = items.map((it) => ({ ...it, ...clampRect(it, cols) }));
    const prio = priorityId ? list.find((it) => it.id === priorityId) : null;
    const others = list.filter((it) => it !== prio).sort((a, b) => a.y - b.y || a.x - b.x);
    const placed = [];
    if (prio) placed.push(prio);
    for (const item of others) {
      let guard = 0;
      while (placed.some((p) => overlaps(item, p)) && guard++ < 500) {
        const hit = placed.filter((p) => overlaps(item, p));
        item.y = Math.max(...hit.map((p) => p.y + p.h));
      }
      placed.push(item);
    }
    return placed.sort((a, b) => a.y - b.y || a.x - b.x);
  }

  function packAllPages(items, cols = COLS, priorityId = null) {
    const pages = [...new Set(items.map((w) => w.page || "p1"))];
    return pages.flatMap((pg) => packPage(items.filter((w) => (w.page || "p1") === pg), cols, priorityId));
  }

  /** Find next free slot on a page for a newly added widget of size (w, h). */
  function nextSlot(items, page, w = 4, h = 3, cols = COLS) {
    const onPage = items.filter((it) => (it.page || "p1") === page);
    const maxY = onPage.reduce((m, it) => Math.max(m, (it.y || 0) + (it.h || 2)), 0);
    for (let y = 0; y <= maxY + 1; y++) {
      for (let x = 0; x <= cols - w; x++) {
        const cand = { x, y, w, h };
        if (!onPage.some((it) => overlaps(cand, it))) return cand;
      }
    }
    return { x: 0, y: maxY, w, h };
  }

  function moveWidget(items, id, nx, ny, cols = COLS) {
    const target = items.find((w) => w.id === id);
    if (!target) return items;
    const r = clampRect({ ...target, x: nx, y: ny }, cols);
    const next = items.map((w) => (w.id === id ? { ...w, ...r } : { ...w }));
    return packAllPages(next, cols, id);
  }

  function resizeWidget(items, id, nw, nh, cols = COLS) {
    const target = items.find((w) => w.id === id);
    if (!target) return items;
    const r = clampRect({ ...target, w: nw, h: nh }, cols);
    const next = items.map((w) => (w.id === id ? { ...w, ...r } : { ...w }));
    return packAllPages(next, cols, id);
  }

  /** Built-in factory templates (used when DB dashboard_templates table is not migrated yet). */
  const BUILTIN_TEMPLATES = [
    {
      id: "factory_oee", name: $t("สายการผลิต (OEE & สถานะ)"), category: $t("การผลิต"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", title: $t("สถานะเครื่อง") },
        { page: "p1", x: 4, y: 0, w: 2, h: 2, type: "kpi", metric: "oee", title: "OEE" },
        { page: "p1", x: 6, y: 0, w: 2, h: 2, type: "kpi", metric: "availability", title: "Availability" },
        { page: "p1", x: 8, y: 0, w: 2, h: 2, type: "kpi", metric: "performance", title: "Performance" },
        { page: "p1", x: 10, y: 0, w: 2, h: 2, type: "kpi", metric: "quality", title: "Quality" },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", role: "motor_current_a", view: "gauge", title: $t("กระแสมอเตอร์") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", role: "motor_temp_c", view: "bar", title: $t("อุณหภูมิมอเตอร์") },
        { page: "p1", x: 6, y: 2, w: 6, h: 3, type: "tag", role: "cycle_time_ms", view: "chart", title: $t("แนวโน้มรอบเวลา") },
        { page: "p1", x: 0, y: 5, w: 3, h: 2, type: "kpi", metric: "good", title: $t("ชิ้นงานดี") },
        { page: "p1", x: 3, y: 5, w: 3, h: 2, type: "kpi", metric: "ng", title: $t("ชิ้นงานเสีย") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("Alarm ล่าสุด") },
      ],
    },
    {
      id: "energy_3ph", name: $t("พลังงานและค่าไฟฟ้า"), category: $t("พลังงาน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "kpi", metric: "energy", title: $t("พลังงานรวม") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "kpi", metric: "cost", title: $t("ค่าไฟฟ้าประมาณ") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "kpi", metric: "co2", title: $t("คาร์บอนประมาณ") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "tag", role: "power_watt", view: "gauge", title: $t("กำลังไฟฟ้า") },
        { page: "p1", x: 4, y: 2, w: 8, h: 3, type: "tag", role: "motor_current_a", view: "area_chart", title: $t("แนวโน้มกระแสไฟฟ้า") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "tag", role: "motor_temp_c", view: "bar_chart", title: $t("อุณหภูมิเทียบช่วงเวลา") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("เหตุการณ์ / Alarm") },
      ],
    },
    {
      id: "cold_room", name: $t("ห้องเย็น / ปั๊มลม และสั่งงาน"), category: $t("สาธารณูปโภค"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", title: $t("สถานะระบบ") },
        { page: "p1", x: 4, y: 0, w: 4, h: 3, type: "tag", role: "motor_temp_c", view: "gauge", title: $t("อุณหภูมิ") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "tag", role: "motor_current_a", view: "tank", title: $t("ระดับ / โหลด") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "control", cmd_kind: "machine", title: $t("สั่งงานเครื่อง") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "tag", role: "motor_temp_c", view: "chart", title: $t("แนวโน้มอุณหภูมิ") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", title: $t("Alarm ค้าง / ล่าสุด") },
      ],
    },
  ];

  /** Instantiate a template onto a concrete machine + its tags. */
  function instantiateTemplate(tpl, machineId, tags = [], idGen = () => Math.random().toString(36).slice(2, 10)) {
    const enabled = tags.filter((t) => t.enabled !== false);
    const numTags = enabled.filter((t) => t.data_type !== "bool");
    let fallbackIdx = 0;
    const out = [];
    for (const raw of (tpl.widgets || [])) {
      const w = { ...raw, id: idGen(), page: raw.page || "p1" };
      if (w.type !== "text") w.machine = machineId;
      if (w.type === "tag") {
        let match = w.role ? enabled.find((t) => t.role === w.role) : null;
        if (!match && numTags.length) match = numTags[(fallbackIdx++) % numTags.length];
        if (!match && enabled.length) match = enabled[0];
        if (!match) continue;
        w.tag = match.tag_key;
        delete w.role;
      }
      out.push(w);
    }
    return normalize(out, "p1", COLS);
  }

  /** Parse hash route for dashboard + kiosk: #dash, #dash/<uuid>, #dash/<uuid>?kiosk, #dash?kiosk */
  function parseDashHash(hash) {
    const raw = String(hash || "").replace(/^#/, "");
    const [path, qs] = raw.split("?");
    const parts = path.split("/");
    const isDash = parts[0] === "dash";
    const dashId = isDash && parts[1] ? decodeURIComponent(parts[1]) : null;
    let kiosk = false;
    if (isDash && qs) {
      for (const pair of qs.split("&")) {
        const [k, v] = pair.split("=");
        if (k === "kiosk" && v !== "0") kiosk = true;
      }
    }
    return { isDash, dashId, kiosk };
  }

  return { COLS, MIN_W, MIN_H, MAX_H, clampRect, overlaps, normalize, packPage, packAllPages, nextSlot, moveWidget, resizeWidget, BUILTIN_TEMPLATES, instantiateTemplate, parseDashHash };
})();
