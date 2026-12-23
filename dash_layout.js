/* Pure 12-column grid layout & multi-industry template engine for custom dashboards (no DOM, tested by dash_layout_test.mjs).
 *
 * Every widget has: { id, page, x, y, w, h, ... } in steps of half a column or row; x in [0..cols-w], y >= 0. z = its layer (0 when absent).
 * Cards may lie next to each other without a gap and on top of each other: positions that are stored stay as they are. Only the
 * "make room" way of placing (layout.place = "push") and widgets without a position push others down.
 * Legacy v2 widgets with only { size: "s"|"m"|"l" } are migrated cleanly onto 12 columns without losing data.
 */
window.DashLayout = (() => {
  "use strict";
  const COLS = 12;
  const MIN_W = 2, MIN_H = 2, MAX_H = 12;
  const LEGACY_W = { s: 3, m: 6, l: 12 };
  const LEGACY_H = { s: 2, m: 3, l: 3 };

  /** to the nearest half column or row */
  const half = (n) => Math.round(Number(n) * 2) / 2;
  const num = (v, d) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? half(v) : d);

  function clampRect(item, cols = COLS) {
    const [mw, mh] = isSmall(item) ? minSize(item) : [MIN_W, MIN_H];
    const w = Math.max(mw, Math.min(cols, num(item.w, LEGACY_W[item.size] || 4)));
    const h = Math.max(mh, Math.min(MAX_H, num(item.h, LEGACY_H[item.size] || 3)));
    const x = Math.max(0, Math.min(cols - w, num(item.x, 0)));
    const y = Math.max(0, num(item.y, 0));
    return { x, y, w, h };
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  /** Upgrade legacy widgets (no x/y/w/h) and normalize page id. Returns new array of shallow copies. */
  function normalize(widgets, defaultPage = "p1", cols = COLS) {
    let cx = 0, cy = 0, rowH = 0, legacy = false;
    const out = [];
    for (const raw of (Array.isArray(widgets) ? widgets : [])) {
      const page = raw.page || defaultPage;
      const hasPos = Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y)) && Number.isFinite(Number(raw.w));
      if (hasPos) {
        const r = clampRect(raw, cols);
        out.push({ ...raw, page, ...r });
      } else {
        legacy = true;
        const w = LEGACY_W[raw.size] || 6;
        const h = raw.type === "text" ? 2 : (raw.view === "chart" || raw.type === "events" ? 3 : LEGACY_H[raw.size] || 2);
        if (cx + w > cols) { cx = 0; cy += rowH; rowH = 0; }
        out.push({ ...raw, page, x: cx, y: cy, w, h: Math.max(MIN_H, h) });
        cx += w;
        rowH = Math.max(rowH, Math.max(MIN_H, h));
      }
    }
    if (legacy) return packAllPages(out, cols);
    return [...new Set(out.map((w) => w.page))].flatMap((pg) => out.filter((w) => w.page === pg).sort((a, b) => a.y - b.y || a.x - b.x));      // reading order, also the order on a phone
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

  /** free = the others stay where they are, the card may lie on them; else they make room */
  function moveWidget(items, id, nx, ny, cols = COLS, free = false) {
    const target = items.find((w) => w.id === id);
    if (!target) return items;
    const r = clampRect({ ...target, x: nx, y: ny }, cols);
    const next = items.map((w) => (w.id === id ? { ...w, ...r } : { ...w }));
    return free ? next : packAllPages(next, cols, id);
  }

  // ---------------- layers ----------------
  const zOf = (w) => Number(w.z) || 0;
  const touching = (items, w) => items.filter((o) => o.id !== w.id && (o.page || "p1") === (w.page || "p1") && overlaps(o, w));
  const setZ = (w, z) => { const { z: _, ...rest } = w; return z ? { ...rest, z } : rest; };
  /** a card goes above or below everything it lies on */
  function layer(items, id, to) {
    const w = items.find((x) => x.id === id), others = w ? touching(items, w) : [];
    if (!others.length) return items;
    const z = to === "back" ? Math.min(...others.map(zOf)) - 1 : Math.max(...others.map(zOf)) + 1;
    return items.map((x) => (x.id === id ? setZ(x, z) : x));
  }
  /** after a move: on top of the cards it did not touch before, its place among the others stays */
  function dropOn(before, items, id) {
    const w = items.find((x) => x.id === id), was = before.find((x) => x.id === id);
    if (!w) return items;
    const known = new Set(was ? touching(before, was).map((x) => x.id) : []), fresh = touching(items, w).filter((o) => !known.has(o.id));
    const z = Math.max(-Infinity, ...fresh.map(zOf)) + 1;
    return fresh.length && z > zOf(w) ? items.map((x) => (x.id === id ? setZ(x, z) : x)) : items;
  }
  const hasLayers = (items) => items.some((w) => touching(items, w).length > 0);

  /** a text on the page, or a figure without title and frame: these may be small, to lie on a picture or a machine */
  const isSmall = (w) => (w.type === "text" && w.text_style === "label") || (w.card === "plain" && w.head === "off" && (w.type === "switch" || (w.type === "tag" && !["chart", "area_chart", "bar_chart", "spark", "goal"].includes(w.view))));
  /** the smallest size in which everything of a widget has room: [columns, rows] */
  function minSize(w) {
    if (w.type === "text" && w.text_style === "label") return [1, { l: 1, xl: 1 }[w.fs] || 0.5];
    if (isSmall(w)) return w.type === "switch" ? [(w.sw_style || "pair") === "pair" ? 3 : 1, 1.5] : [1, 1];
    if (w.type === "setpoint") return w.sp_style === "fader" ? [(w.presets || []).length ? 3 : 2, 3] : [3, (w.presets || []).length && w.sp_style !== "presets" ? 3 : 2];
    if (["group", "mchart", "control", "events"].includes(w.type) || ["chart", "area_chart", "bar_chart"].includes(w.view)) return [3, 2];
    return [MIN_W, MIN_H];
  }
  /** a wanted size that is not under the smallest one */
  function fitSize(w, nw, nh) { const [a, b] = minSize(w); return { w: Math.max(a, nw), h: Math.max(b, nh) }; }

  function resizeWidget(items, id, nw, nh, cols = COLS, free = false) {
    const target = items.find((w) => w.id === id);
    if (!target) return items;
    const r = clampRect({ ...target, ...fitSize(target, nw, nh) }, cols);
    const next = items.map((w) => (w.id === id ? { ...w, ...r } : { ...w }));
    return free ? next : packAllPages(next, cols, id);
  }

  /** Built-in dashboard templates, one for each kind of plant or building. */
  const BUILTIN_TEMPLATES = [
    {
      id: "factory_oee",
      name: $t("สายการผลิต (OEE & สถานะ)"),
      category: $t("การผลิต"),
      icon: "factory",
      description: $t("ติดตามสถานะเครื่องจักร, OEE 4 ตัวชี้วัด, หน้าปัดกระแส, เทอร์โมมิเตอร์มอเตอร์, แนวโน้มรอบเวลา และปุ่มสั่งงาน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", title: $t("สถานะสายการผลิต") },
        { page: "p1", x: 4, y: 0, w: 2, h: 2, type: "kpi", metric: "oee", title: "OEE" },
        { page: "p1", x: 6, y: 0, w: 2, h: 2, type: "kpi", metric: "availability", title: "Availability" },
        { page: "p1", x: 8, y: 0, w: 2, h: 2, type: "kpi", metric: "performance", title: "Performance" },
        { page: "p1", x: 10, y: 0, w: 2, h: 2, type: "kpi", metric: "quality", title: "Quality" },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", role: "motor_current_a", match: "curr|amp|a$", view: "dial", title: $t("กระแสมอเตอร์") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิมอเตอร์") },
        { page: "p1", x: 6, y: 2, w: 6, h: 3, type: "tag", role: "cycle_time_ms", match: "cycle|speed|rpm", view: "chart", title: $t("แนวโน้มรอบเวลา") },
        { page: "p1", x: 0, y: 5, w: 3, h: 2, type: "kpi", metric: "good", title: $t("ชิ้นงานดี") },
        { page: "p1", x: 3, y: 5, w: 3, h: 2, type: "kpi", metric: "ng", title: $t("ชิ้นงานเสีย") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("Alarm ล่าสุด") },
      ],
    },
    {
      id: "energy_3ph",
      name: $t("พลังงานและมิเตอร์ไฟฟ้า"),
      category: $t("พลังงาน"),
      icon: "bolt",
      description: $t("สรุปหน่วยไฟฟ้า kWh, ค่าไฟ, คาร์บอน, หน้าปัดกำลังไฟ, ตารางค่า 3 เฟส และกราฟโหลดไฟฟ้า"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "kpi", metric: "energy", title: $t("พลังงานรวม") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "kpi", metric: "cost", title: $t("ค่าไฟฟ้าประมาณ") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "kpi", metric: "co2", title: $t("คาร์บอนประมาณ") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "tag", role: "power_watt", match: "watt|kw|power", view: "dial", title: $t("กำลังไฟฟ้า") },
        { page: "p1", x: 4, y: 2, w: 8, h: 3, type: "tag", role: "motor_current_a", match: "curr|amp|volt|watt", view: "area_chart", title: $t("แนวโน้มโหลดไฟฟ้า") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "group", match: "volt|curr|watt|pf|hz|kwh|power", title: $t("ตารางค่าไฟฟ้าทุกเฟส") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("เหตุการณ์ / Alarm") },
      ],
    },
    {
      id: "cold_room",
      name: $t("ห้องเย็น / คลังแช่แข็ง"),
      category: $t("ความเย็นและอาหาร"),
      icon: "cold",
      description: $t("คุมอุณหภูมิห้องเย็น ความชื้น สั่งงานคอมเพรสเซอร์/พัดลม ตั้งค่า Setpoint และแจ้งเตือนอุณหภูมิเกินเกณฑ์"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", title: $t("สถานะห้องเย็น") },
        { page: "p1", x: 4, y: 0, w: 4, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิห้องเย็น") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "tag", match: "humid|rh|%", view: "ring", title: $t("ความชื้นสัมพัทธ์") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "control", cmd_kind: "machine", title: $t("สั่งงานคอมเพรสเซอร์") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|humid", title: $t("แนวโน้มอุณหภูมิและความชื้น") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", title: $t("Alarm ค้าง / ล่าสุด") },
      ],
    },
    {
      id: "water_pump",
      name: $t("ระบบน้ำ / บำบัดน้ำ / ปั๊มน้ำ"),
      category: $t("ระบบน้ำและสาธารณูปโภค"),
      icon: "pump",
      description: $t("ดูระดับน้ำในถัง แรงดันท่อ อัตราไหล คุณภาพน้ำ (pH/TDS/ความขุ่น) พร้อมแผงสั่งงานปั๊มและวาล์ว"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "level|tank|cm|%", view: "tank", title: $t("ระดับน้ำในถัง") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", title: $t("แรงดันท่อน้ำ") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "flow|lpm|rate", view: "spark", title: $t("อัตราการไหล") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "control", cmd_kind: "machine", title: $t("ควบคุมปั๊มน้ำ") },
        { page: "p1", x: 0, y: 3, w: 6, h: 3, type: "group", match: "ph|tds|turb|do|temp|level|press|flow", title: $t("ค่าคุณภาพน้ำและแรงดัน") },
        { page: "p1", x: 6, y: 3, w: 6, h: 3, type: "events", title: $t("Alarm ระบบน้ำ") },
      ],
    },
    {
      id: "smart_agri",
      name: $t("เกษตรอัจฉริยะ / โรงเรือน"),
      category: $t("เกษตรและสิ่งแวดล้อม"),
      icon: "leaf",
      description: $t("ความชื้นดิน อุณหภูมิอากาศ ความชื้นสัมพัทธ์ ความเข้มแสง สั่งรดน้ำ/พัดลม และกราฟสิ่งแวดล้อมรวม"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "soil|moist", view: "tank", title: $t("ความชื้นในดิน") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิโรงเรือน") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "humid|rh", view: "ring", title: $t("ความชื้นอากาศ") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "lux|light|sun", view: "vbar", title: $t("ความเข้มแสง") },
        { page: "p1", x: 0, y: 3, w: 4, h: 3, type: "control", cmd_kind: "node_out", title: $t("สั่งรดน้ำ / พัดลม / ไฟ") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|humid|soil|lux", title: $t("กราฟสิ่งแวดล้อมโรงเรือน") },
      ],
    },
    {
      id: "building_hvac",
      name: $t("อาคารอัจฉริยะ / HVAC & คุณภาพอากาศ"),
      category: $t("อาคารและ HVAC"),
      icon: "building",
      description: $t("นาฬิกาห้องควบคุม, CO₂ / PM2.5 / อุณหภูมิ / ความชื้น, ตั้งค่า Setpoint แอร์ และสรุปค่าไฟฟ้าอาคาร"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "clock", title: $t("ห้องควบคุมอาคาร") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "kpi", metric: "energy", title: $t("การใช้พลังงานอาคาร") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "kpi", metric: "cost", title: $t("ค่าไฟฟ้าวันนี้") },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", match: "temp|°c", view: "dial", title: $t("อุณหภูมิห้อง") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", match: "co2|pm25|voc|air", view: "bar", title: $t("คุณภาพอากาศ (CO₂ / PM2.5)") },
        { page: "p1", x: 6, y: 2, w: 6, h: 3, type: "group", match: "temp|humid|co2|pm25|lux|watt", title: $t("สรุปเซนเซอร์ทุกโซน") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "mchart", match: "temp|humid|co2|pm25", title: $t("แนวโน้มอากาศภายในอาคาร") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("Alarm ระบบอาคาร") },
      ],
    },
    {
      id: "solar_battery",
      name: $t("โซลาร์เซลล์ & แบตเตอรี่ (Microgrid)"),
      category: $t("พลังงาน"),
      icon: "sun",
      description: $t("กำลังผลิตแสงอาทิตย์ ระดับแบตเตอรี่ (SoC) เปรียบเทียบผลิตกับโหลด พลังงานสะสม และลดคาร์บอน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 3, type: "tag", role: "power_watt", match: "solar|pv|watt|kw|power", view: "dial", title: $t("กำลังผลิตโซลาร์") },
        { page: "p1", x: 4, y: 0, w: 4, h: 3, type: "tag", match: "soc|batt|%|volt", view: "ring", title: $t("ระดับแบตเตอรี่ (SoC)") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "status", title: $t("สถานะอินเวอร์เตอร์") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "kpi", metric: "energy", title: $t("ผลิตไฟรวม (kWh)") },
        { page: "p1", x: 4, y: 3, w: 4, h: 2, type: "kpi", metric: "cost", title: $t("ประหยัดค่าไฟ") },
        { page: "p1", x: 8, y: 3, w: 4, h: 2, type: "kpi", metric: "co2", title: $t("ลดคาร์บอน (kgCO₂e)") },
        { page: "p1", x: 0, y: 5, w: 12, h: 3, type: "mchart", match: "watt|volt|curr|soc|power", view: "area_chart", title: $t("กราฟการผลิตและโหลดไฟฟ้า") },
      ],
    },
    {
      id: "server_room",
      name: $t("ห้องเซิร์ฟเวอร์ / ศูนย์ข้อมูล"),
      category: $t("ไอทีและโครงสร้างพื้นฐาน"),
      icon: "server",
      description: $t("เฝ้าระวังอุณหภูมิตู้แร็ก ความชื้น โหลด UPS กำลังไฟ และแจ้งเตือนความผิดปกติแบบเรียลไทม์"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิตู้แร็ก") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "humid|rh", view: "ring", title: $t("ความชื้นห้องเซิร์ฟเวอร์") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", role: "power_watt", match: "ups|load|watt|curr", view: "vbar", title: $t("โหลด UPS / กำลังไฟ") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "status", title: $t("สถานะระบบไฟ / แอร์") },
        { page: "p1", x: 0, y: 3, w: 6, h: 3, type: "group", match: "temp|humid|volt|curr|watt|door|leak", title: $t("ค่าตรวจวัดห้องเซิร์ฟเวอร์") },
        { page: "p1", x: 6, y: 3, w: 6, h: 3, type: "events", title: $t("Alarm ห้องเซิร์ฟเวอร์") },
      ],
    },
    {
      id: "boiler_process",
      name: $t("หม้อไอน้ำ / เตาอบ / กระบวนการความร้อน"),
      category: $t("การผลิต"),
      icon: "flame",
      description: $t("หน้าปัดอุณหภูมิและแรงดันไอน้ำ ระดับน้ำในหม้อ สไลเดอร์ตั้งค่า Setpoint และปุ่มเดิน / หยุด"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "dial", title: $t("อุณหภูมิเตา / หม้อต้ม") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", title: $t("แรงดันไอน้ำ") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "level|water|tank", view: "tank", title: $t("ระดับน้ำหม้อต้ม") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "control", cmd_kind: "machine", title: $t("ควบคุมการเดินเครื่อง") },
        { page: "p1", x: 0, y: 3, w: 4, h: 3, type: "setpoint", match: "sp|set|temp|press|hz", title: $t("ตั้งค่า Setpoint") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|press|level", title: $t("กราฟกระบวนการความร้อน") },
      ],
    },
    {
      id: "packaging_line",
      name: $t("สายบรรจุ / สายพานลำเลียง"),
      category: $t("การผลิต"),
      icon: "factory",
      description: $t("เสาไฟสัญญาณ สายพาน ความเร็วไลน์ ยอดเทียบเป้าหมาย ของเสีย และ Alarm"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 2, h: 3, type: "tag", role: "status", match: "status|state", view: "tower", title: $t("สัญญาณไลน์") },
        { page: "p1", x: 2, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "conv|belt|run", view: "equip", symbol: "conveyor", title: $t("สายพาน") },
        { page: "p1", x: 5, y: 0, w: 3, h: 3, type: "tag", match: "speed|rpm|m/min|hz", view: "dial", title: $t("ความเร็วไลน์") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "tag", role: "good_count", match: "good|count|pcs", view: "goal", title: $t("ยอดผลิตเทียบเป้าหมาย") },
        { page: "p1", x: 0, y: 3, w: 3, h: 2, type: "kpi", metric: "oee", title: "OEE" },
        { page: "p1", x: 3, y: 3, w: 3, h: 2, type: "kpi", metric: "ng", title: $t("ของเสีย") },
        { page: "p1", x: 6, y: 3, w: 6, h: 3, type: "events", title: $t("Alarm สายบรรจุ") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "mchart", match: "speed|count|cycle", title: $t("แนวโน้มไลน์") },
      ],
    },
    {
      id: "cnc_machining",
      name: $t("เครื่อง CNC / แปรรูปโลหะ"),
      category: $t("การผลิต"),
      icon: "gauge",
      description: $t("โหลดและความเร็วสปินเดิล อุณหภูมิ น้ำหล่อเย็น ยอดชิ้นงาน และรอบเวลา"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 2, h: 3, type: "tag", role: "status", match: "status|state", view: "tower", title: $t("สถานะเครื่อง") },
        { page: "p1", x: 2, y: 0, w: 4, h: 2, type: "tag", match: "load|curr|torque", view: "seg", title: $t("โหลดสปินเดิล") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "rpm|spindle|speed", view: "dial", title: $t("ความเร็วสปินเดิล") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "coolant|level", view: "tank", title: $t("น้ำหล่อเย็น") },
        { page: "p1", x: 2, y: 2, w: 4, h: 2, type: "tag", role: "good_count", match: "good|count|pcs", view: "goal", title: $t("ชิ้นงานเทียบเป้าหมาย") },
        { page: "p1", x: 0, y: 4, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิสปินเดิล") },
        { page: "p1", x: 3, y: 4, w: 9, h: 3, type: "tag", role: "cycle_time_ms", match: "cycle", view: "area_chart", title: $t("รอบเวลา") },
        { page: "p1", x: 0, y: 7, w: 12, h: 3, type: "events", title: $t("Alarm เครื่องจักร") },
      ],
    },
    {
      id: "injection",
      name: $t("ฉีดพลาสติก / หล่อขึ้นรูป"),
      category: $t("การผลิต"),
      icon: "flame",
      description: $t("อุณหภูมิแต่ละโซน แรงดันฉีด เม็ดพลาสติกในถังพัก รอบเวลา และยอดผลิต"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 3, type: "group", gview: "bars", match: "temp|zone|barrel|mold", title: $t("อุณหภูมิแต่ละโซน") },
        { page: "p1", x: 4, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", title: $t("แรงดันฉีด") },
        { page: "p1", x: 7, y: 0, w: 2, h: 3, type: "tag", match: "hopper|resin|level|weight", view: "silo", title: $t("ถังพักเม็ดพลาสติก") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "cool|cycle|time", view: "ring", title: $t("เวลาหล่อเย็น") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "tag", role: "good_count", match: "good|shot|count", view: "goal", title: $t("จำนวนช็อตเทียบเป้าหมาย") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|press|cycle", title: $t("แนวโน้มการฉีด") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", title: $t("Alarm เครื่องฉีด") },
      ],
    },
    {
      id: "robot_cell",
      name: $t("เซลล์หุ่นยนต์ / ประกอบยานยนต์"),
      category: $t("การผลิต"),
      icon: "radio",
      description: $t("แขนกล เสาไฟสัญญาณ แรงดันลม รอบเวลา ยอดประกอบ และปุ่มเดิน / หยุด"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "robot|arm|run", view: "equip", symbol: "robot", title: $t("แขนกล") },
        { page: "p1", x: 3, y: 0, w: 2, h: 3, type: "tag", role: "status", match: "status|state", view: "tower", title: $t("สัญญาณเซลล์") },
        { page: "p1", x: 5, y: 0, w: 3, h: 3, type: "tag", match: "air|press|bar", view: "gauge", title: $t("แรงดันลม") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "control", cmd_kind: "machine", title: $t("สั่งงานเซลล์") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "tag", role: "good_count", match: "good|count|pcs", view: "goal", title: $t("ยอดประกอบเทียบเป้าหมาย") },
        { page: "p1", x: 4, y: 3, w: 4, h: 2, type: "tag", role: "cycle_time_ms", match: "cycle|takt", view: "spark", title: $t("รอบเวลา") },
        { page: "p1", x: 8, y: 3, w: 4, h: 3, type: "events", title: $t("Alarm เซลล์") },
        { page: "p1", x: 0, y: 5, w: 8, h: 3, type: "mchart", match: "cycle|press|curr", title: $t("แนวโน้มเซลล์") },
      ],
    },
    {
      id: "batch_mixing",
      name: $t("ถังผสม / อาหาร เครื่องดื่ม เคมี"),
      category: $t("กระบวนการผลิต"),
      icon: "drop",
      description: $t("ระดับถัง อุณหภูมิ ค่า pH ใบกวน วาล์ว ตั้งค่า Setpoint และกราฟของแบตช์"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "level|tank|volume", view: "tank", title: $t("ระดับถังผสม") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "vtube", title: $t("อุณหภูมิถัง") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "mix|agit|stir|motor", view: "equip", symbol: "mixer", title: $t("ใบกวน") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "valve|inlet|outlet", view: "equip", symbol: "valve", title: $t("วาล์วจ่าย") },
        { page: "p1", x: 0, y: 3, w: 3, h: 3, type: "tag", match: "ph|cond|brix|visc", view: "gauge", title: $t("คุณภาพ (pH)") },
        { page: "p1", x: 3, y: 3, w: 4, h: 3, type: "setpoint", sp_style: "slider", match: "sp|set|temp|rpm", title: $t("ตั้งค่าแบตช์") },
        { page: "p1", x: 7, y: 3, w: 5, h: 3, type: "events", title: $t("Alarm ถังผสม") },
        { page: "p1", x: 0, y: 6, w: 12, h: 3, type: "mchart", match: "temp|level|ph|rpm", title: $t("กราฟของแบตช์") },
      ],
    },
    {
      id: "bulk_silo",
      name: $t("ไซโล / ซีเมนต์ / วัสดุเทกอง"),
      category: $t("กระบวนการผลิต"),
      icon: "building",
      description: $t("ระดับไซโลแต่ละใบ สายพานจ่าย น้ำหนัก และตารางค่ารวม"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "silo.?1|level|weight", view: "silo", title: $t("ไซโล 1") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "silo.?2|level|weight", view: "silo", title: $t("ไซโล 2") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "silo.?3|level|weight", view: "silo", title: $t("ไซโล 3") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "conv|belt|feed", view: "equip", symbol: "conveyor", title: $t("สายพานจ่าย") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "tag", match: "weight|ton|kg|flow", view: "tube", title: $t("น้ำหนักจ่าย") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "group", gview: "bars", match: "level|weight|silo", title: $t("ระดับรวมทุกไซโล") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", title: $t("Alarm ไซโล") },
      ],
    },
    {
      id: "compressed_air",
      name: $t("ระบบลมอัด"),
      category: $t("ระบบน้ำและสาธารณูปโภค"),
      icon: "fan",
      description: $t("แรงดันลม อัตราไหล จุดน้ำค้าง กำลังไฟของปั๊มลม และแนวโน้มการใช้ลม"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", bool: true, match: "comp|run|motor", view: "equip", symbol: "compressor", title: $t("ปั๊มลม") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", title: $t("แรงดันลม") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "dew|temp|°c", view: "vtube", title: $t("จุดน้ำค้าง") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "load|%", view: "ring", title: $t("โหลดปั๊มลม") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "tag", match: "flow|m3|cfm|l/min", view: "tube", title: $t("อัตราการใช้ลม") },
        { page: "p1", x: 4, y: 3, w: 4, h: 2, type: "kpi", metric: "energy", title: $t("พลังงานปั๊มลม") },
        { page: "p1", x: 8, y: 3, w: 4, h: 3, type: "events", title: $t("Alarm ระบบลม") },
        { page: "p1", x: 0, y: 5, w: 8, h: 3, type: "mchart", match: "press|flow|power|watt", title: $t("แนวโน้มลมอัด") },
      ],
    },
    {
      id: "cleanroom",
      name: $t("ห้องสะอาด / ยาและอิเล็กทรอนิกส์"),
      category: $t("อาคารและ HVAC"),
      icon: "shield",
      description: $t("ความดันต่างห้อง อนุภาค อุณหภูมิ ความชื้น ประตู และสรุปทุกห้อง"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "diff|press|pa", view: "gauge", title: $t("ความดันต่างห้อง") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "particle|dust|pm", view: "seg", title: $t("อนุภาคในอากาศ") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิห้องสะอาด") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "humid|rh", view: "ring", title: $t("ความชื้นห้องสะอาด") },
        { page: "p1", x: 0, y: 3, w: 2, h: 2, type: "tag", bool: true, match: "door|lock", view: "equip", symbol: "door", title: $t("ประตูห้อง") },
        { page: "p1", x: 2, y: 3, w: 2, h: 2, type: "tag", bool: true, match: "fan|ahu|ffu", view: "equip", symbol: "fan", title: $t("พัดลมกรองอากาศ") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "group", gview: "tiles", match: "temp|humid|press|particle", title: $t("สรุปทุกห้อง") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", title: $t("Alarm ห้องสะอาด") },
      ],
    },
    {
      id: "warehouse",
      name: $t("คลังสินค้า / โลจิสติกส์"),
      category: $t("คลังสินค้าและโลจิสติกส์"),
      icon: "building",
      description: $t("ยอดพัสดุเทียบเป้าหมาย สายพานคัดแยก ประตูโหลดสินค้า แบตเตอรี่รถ AGV และอุณหภูมิคลัง"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "tag", match: "parcel|count|box|pcs", view: "goal", title: $t("พัสดุเทียบเป้าหมาย") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "tag", match: "batt|soc|agv", view: "battery", title: $t("แบตเตอรี่รถ AGV") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "clock", title: $t("เวลาหน้าคลัง") },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", bool: true, match: "conv|sort|belt", view: "equip", symbol: "conveyor", title: $t("สายพานคัดแยก") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", bool: true, match: "door|dock|gate", view: "equip", symbol: "door", title: $t("ประตูโหลดสินค้า") },
        { page: "p1", x: 6, y: 2, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", title: $t("อุณหภูมิคลัง") },
        { page: "p1", x: 9, y: 2, w: 3, h: 3, type: "status", title: $t("สถานะระบบคลัง") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "mchart", match: "count|temp|humid", title: $t("แนวโน้มคลังสินค้า") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", title: $t("Alarm คลังสินค้า") },
      ],
    },
    {
      id: "compact_hmi",
      name: $t("แผงควบคุม HMI / I/O อิสระ"),
      category: $t("แผงควบคุมทั่วไป"),
      icon: "radio",
      description: $t("หน้าจอควบคุมหน้างานแบบกะทัดรัด รวมนาฬิกา สถานะ ปุ่มสั่งงาน ตารางค่าทุกขา และ Alarm ในหน้าเดียว"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "clock", title: $t("แผงควบคุมหน้างาน") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "status", title: $t("สถานะอุปกรณ์") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "control", cmd_kind: "machine", title: $t("สั่งงานด่วน") },
        { page: "p1", x: 0, y: 2, w: 6, h: 4, type: "group", title: $t("ตารางค่า I/O ทั้งหมด") },
        { page: "p1", x: 6, y: 2, w: 6, h: 2, type: "control", cmd_kind: "node_out", title: $t("สวิตช์เอาต์พุต") },
        { page: "p1", x: 6, y: 4, w: 6, h: 2, type: "events", title: $t("Alarm ล่าสุด") },
      ],
    },
  ];

  /** The tag of a template widget: by role, then by words in key, name and unit, then any tag not used yet.
   *  -> { tag, sure }; sure = false: the tag has nothing to do with the title of the widget. An ON/OFF widget takes ON/OFF tags only. */
  const STATE_VIEWS = new Set(["tower", "lamp", "pilot", "equip", "badge"]);
  function matchTag(w, enabled, numTags, used, fallbackState) {
    if (w.role) {
      const byRole = enabled.find((t) => t.role === w.role);
      if (byRole) return { tag: byRole, sure: true };
    }
    const pool = w.bool ? enabled.filter((t) => t.data_type === "bool") : (numTags.length ? numTags : enabled);
    if (!pool.length) return { tag: null, sure: false };
    if (w.match) {
      const re = new RegExp(w.match, "i"), hits = pool.filter((t) => re.test(`${t.tag_key || ""} ${t.name_th || ""} ${t.unit || ""} ${t.role || ""}`));
      if (hits.length) return { tag: hits.find((t) => !used.has(t.tag_key)) || hits[0], sure: true };
    }
    return { tag: pool.find((t) => !used.has(t.tag_key)) || pool[(fallbackState.i++) % pool.length], sure: false };
  }

  /** what an example of a widget shows when there is no real tag: a tag and a value of about two thirds of its range */
  function sampleOf(w) {
    const hint = `${w.match || ""} ${w.role || ""} ${w.unit || ""}`.toLowerCase(), sp = w.type === "setpoint";
    const [unit, max, decimals] = w.bool || w.type === "switch" ? ["", 1, 0] : /status|state/.test(hint) ? ["", 3, 0] : /press|bar/.test(hint) ? ["bar", 10, 1] : /temp|°c/.test(hint) ? ["°C", 120, 1] : /humid|rh|soc|batt|level|load|soil/.test(hint) ? ["%", 100, 0]
      : /flow|lpm/.test(hint) ? ["L/min", 200, 0] : /rpm|speed/.test(hint) ? ["rpm", 1800, 0] : /watt|power|kw/.test(hint) ? ["kW", 50, 1] : /curr|amp/.test(hint) ? ["A", 20, 1] : /\bph\b/.test(hint) ? ["pH", 14, 1] : /count|good|pcs|parcel/.test(hint) ? ["", 1200, 0] : ["%", 100, 0];
    const bool = !!w.bool || w.type === "switch", status = /status|state/.test(hint) && !bool;
    return { tag: { tag_key: w.tag || "sample", name_th: w.title || "", unit, data_type: bool ? "bool" : "float32", min_value: 0, max_value: max, decimals, writable: sp || bool, ...(status ? { role: "status" } : {}) }, value: bool || status ? 1 : Math.round(max * 0.64 * 10 ** decimals) / 10 ** decimals };
  }

  /** Instantiate a template onto a concrete machine + its tags. */
  function instantiateTemplate(tpl, machineId, tags = [], idGen = () => Math.random().toString(36).slice(2, 10)) {
    const enabled = tags.filter((t) => t.enabled !== false);
    const numTags = enabled.filter((t) => t.data_type !== "bool");
    const used = new Set();
    const fallbackState = { i: 0 };
    const out = [];
    for (const raw of (tpl.widgets || [])) {
      const w = { ...raw, id: idGen(), page: raw.page || "p1" };
      if (w.type !== "text" && w.type !== "clock") w.machine = machineId;
      if (w.type === "tag") {
        let { tag, sure } = matchTag(w, enabled, numTags, used, fallbackState);
        if (!tag) continue;
        if (!sure && STATE_VIEWS.has(w.view) && tag.data_type !== "bool") {      // a lamp or a tower must not light up for a temperature
          const bits = enabled.filter((t) => t.data_type === "bool"), bit = bits.find((t) => !used.has(t.tag_key)) || bits[0];
          if (bit) tag = bit; else w.view = "number";
        }
        w.tag = tag.tag_key;
        if (tag.data_type === "bool") w.bool = true; else delete w.bool;
        if (!sure) { delete w.title; delete w.icon; }        // the tag's own name, not a title that does not belong to it
        used.add(tag.tag_key);
        delete w.role; delete w.match;
      } else if (w.type === "setpoint") {
        const writable = enabled.filter((t) => t.writable && t.data_type !== "bool");
        const pool = writable.length ? writable : numTags;
        const { tag, sure } = matchTag(w, pool, pool, new Set(), { i: 0 });
        if (tag) w.tag = tag.tag_key;
        if (tag && !sure) delete w.title;
        delete w.role; delete w.match;
      } else if (w.type === "group" || w.type === "mchart") {
        const limit = w.type === "mchart" ? 4 : 6;
        const base = w.type === "mchart" ? (numTags.length ? numTags : enabled) : enabled;
        let picks = [];
        if (w.match) {
          const re = new RegExp(w.match, "i");
          picks = base.filter((t) => re.test(`${t.tag_key || ""} ${t.name_th || ""} ${t.unit || ""}`)).slice(0, limit);
        }
        if (picks.length < Math.min(2, base.length)) {
          for (const t of base) {
            if (picks.length >= limit) break;
            if (!picks.includes(t)) picks.push(t);
          }
        }
        w.tags = picks.map((t) => t.tag_key);
        delete w.match;
      }
      out.push(w);
    }
    return packAllPages(normalize(out, "p1", COLS));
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

  return { COLS, MIN_W, MIN_H, MAX_H, clampRect, overlaps, normalize, packPage, packAllPages, nextSlot, moveWidget, resizeWidget, half, layer, dropOn, hasLayers, minSize, fitSize, BUILTIN_TEMPLATES, instantiateTemplate, sampleOf, parseDashHash };
})();
