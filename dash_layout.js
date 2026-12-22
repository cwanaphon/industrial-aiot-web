/* Pure 12-column grid layout & multi-industry template engine for custom dashboards (no DOM, tested by dash_layout_test.mjs).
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
        const h = raw.type === "text" ? 2 : (raw.view === "chart" || raw.type === "events" ? 3 : LEGACY_H[raw.size] || 2);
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

  /** Built-in multi-industry dashboard templates (10 industries). */
  const BUILTIN_TEMPLATES = [
    {
      id: "factory_oee",
      name: $t("สายการผลิต (OEE & สถานะ)"),
      category: $t("การผลิต"),
      icon: "factory",
      description: $t("ติดตามสถานะเครื่องจักร, OEE 4 ตัวชี้วัด, หน้าปัดกระแส, เทอร์โมมิเตอร์มอเตอร์, แนวโน้มรอบเวลา และปุ่มสั่งงาน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", icon: "factory", title: $t("สถานะสายการผลิต") },
        { page: "p1", x: 4, y: 0, w: 2, h: 2, type: "kpi", metric: "oee", color: "blue", title: "OEE" },
        { page: "p1", x: 6, y: 0, w: 2, h: 2, type: "kpi", metric: "availability", color: "green", title: "Availability" },
        { page: "p1", x: 8, y: 0, w: 2, h: 2, type: "kpi", metric: "performance", color: "cyan", title: "Performance" },
        { page: "p1", x: 10, y: 0, w: 2, h: 2, type: "kpi", metric: "quality", color: "purple", title: "Quality" },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", role: "motor_current_a", match: "curr|amp|a$", view: "dial", icon: "bolt", color: "blue", title: $t("กระแสมอเตอร์") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "thermo", icon: "temp", color: "amber", title: $t("อุณหภูมิมอเตอร์") },
        { page: "p1", x: 6, y: 2, w: 6, h: 3, type: "tag", role: "cycle_time_ms", match: "cycle|speed|rpm", view: "chart", icon: "gauge", color: "blue", title: $t("แนวโน้มรอบเวลา") },
        { page: "p1", x: 0, y: 5, w: 3, h: 2, type: "kpi", metric: "good", color: "green", title: $t("ชิ้นงานดี") },
        { page: "p1", x: 3, y: 5, w: 3, h: 2, type: "kpi", metric: "ng", color: "red", title: $t("ชิ้นงานเสีย") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", icon: "shield", title: $t("Alarm ล่าสุด") },
      ],
    },
    {
      id: "energy_3ph",
      name: $t("พลังงานและมิเตอร์ไฟฟ้า"),
      category: $t("พลังงาน"),
      icon: "bolt",
      description: $t("สรุปหน่วยไฟฟ้า kWh, ค่าไฟ, คาร์บอน, หน้าปัดกำลังไฟ, ตารางค่า 3 เฟส และกราฟโหลดไฟฟ้า"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "kpi", metric: "energy", icon: "bolt", color: "amber", title: $t("พลังงานรวม") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "kpi", metric: "cost", color: "blue", title: $t("ค่าไฟฟ้าประมาณ") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "kpi", metric: "co2", icon: "leaf", color: "green", title: $t("คาร์บอนประมาณ") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "tag", role: "power_watt", match: "watt|kw|power", view: "dial", icon: "bolt", color: "amber", title: $t("กำลังไฟฟ้า") },
        { page: "p1", x: 4, y: 2, w: 8, h: 3, type: "tag", role: "motor_current_a", match: "curr|amp|volt|watt", view: "area_chart", color: "blue", title: $t("แนวโน้มโหลดไฟฟ้า") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "group", match: "volt|curr|watt|pf|hz|kwh|power", icon: "bolt", color: "cyan", title: $t("ตารางค่าไฟฟ้าทุกเฟส") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", icon: "shield", title: $t("เหตุการณ์ / Alarm") },
      ],
    },
    {
      id: "cold_room",
      name: $t("ห้องเย็น / คลังแช่แข็ง"),
      category: $t("ความเย็นและอาหาร"),
      icon: "cold",
      description: $t("คุมอุณหภูมิห้องเย็น ความชื้น สั่งงานคอมเพรสเซอร์/พัดลม ตั้งค่า Setpoint และแจ้งเตือนอุณหภูมิเกินเกณฑ์"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "status", icon: "cold", title: $t("สถานะห้องเย็น") },
        { page: "p1", x: 4, y: 0, w: 4, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "thermo", icon: "cold", color: "cyan", title: $t("อุณหภูมิห้องเย็น") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "tag", match: "humid|rh|%", view: "ring", icon: "drop", color: "blue", title: $t("ความชื้นสัมพัทธ์") },
        { page: "p1", x: 0, y: 2, w: 4, h: 3, type: "control", cmd_kind: "machine", icon: "fan", title: $t("สั่งงานคอมเพรสเซอร์") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|humid", icon: "temp", title: $t("แนวโน้มอุณหภูมิและความชื้น") },
        { page: "p1", x: 0, y: 5, w: 4, h: 3, type: "events", icon: "shield", title: $t("Alarm ค้าง / ล่าสุด") },
      ],
    },
    {
      id: "water_pump",
      name: $t("ระบบน้ำ / บำบัดน้ำ / ปั๊มน้ำ"),
      category: $t("ระบบน้ำและสาธารณูปโภค"),
      icon: "pump",
      description: $t("ดูระดับน้ำในถัง แรงดันท่อ อัตราไหล คุณภาพน้ำ (pH/TDS/ความขุ่น) พร้อมแผงสั่งงานปั๊มและวาล์ว"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "level|tank|cm|%", view: "tank", icon: "drop", color: "cyan", title: $t("ระดับน้ำในถัง") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", icon: "gauge", color: "blue", title: $t("แรงดันท่อน้ำ") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "flow|lpm|rate", view: "spark", icon: "pump", color: "green", title: $t("อัตราการไหล") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "control", cmd_kind: "machine", icon: "pump", title: $t("ควบคุมปั๊มน้ำ") },
        { page: "p1", x: 0, y: 3, w: 6, h: 3, type: "group", match: "ph|tds|turb|do|temp|level|press|flow", icon: "drop", color: "cyan", title: $t("ค่าคุณภาพน้ำและแรงดัน") },
        { page: "p1", x: 6, y: 3, w: 6, h: 3, type: "events", icon: "shield", title: $t("Alarm ระบบน้ำ") },
      ],
    },
    {
      id: "smart_agri",
      name: $t("เกษตรอัจฉริยะ / โรงเรือน"),
      category: $t("เกษตรและสิ่งแวดล้อม"),
      icon: "leaf",
      description: $t("ความชื้นดิน อุณหภูมิอากาศ ความชื้นสัมพัทธ์ ความเข้มแสง สั่งรดน้ำ/พัดลม และกราฟสิ่งแวดล้อมรวม"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "soil|moist", view: "tank", icon: "leaf", color: "green", title: $t("ความชื้นในดิน") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", icon: "temp", color: "amber", title: $t("อุณหภูมิโรงเรือน") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "humid|rh", view: "ring", icon: "drop", color: "cyan", title: $t("ความชื้นอากาศ") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "tag", match: "lux|light|sun", view: "vbar", icon: "sun", color: "amber", title: $t("ความเข้มแสง") },
        { page: "p1", x: 0, y: 3, w: 4, h: 3, type: "control", cmd_kind: "node_out", icon: "pump", title: $t("สั่งรดน้ำ / พัดลม / ไฟ") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|humid|soil|lux", icon: "leaf", title: $t("กราฟสิ่งแวดล้อมโรงเรือน") },
      ],
    },
    {
      id: "building_hvac",
      name: $t("อาคารอัจฉริยะ / HVAC & คุณภาพอากาศ"),
      category: $t("อาคารและ HVAC"),
      icon: "building",
      description: $t("นาฬิกาห้องควบคุม, CO₂ / PM2.5 / อุณหภูมิ / ความชื้น, ตั้งค่า Setpoint แอร์ และสรุปค่าไฟฟ้าอาคาร"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "clock", icon: "clock", color: "blue", title: $t("ห้องควบคุมอาคาร") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "kpi", metric: "energy", icon: "bolt", color: "amber", title: $t("การใช้พลังงานอาคาร") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "kpi", metric: "cost", color: "green", title: $t("ค่าไฟฟ้าวันนี้") },
        { page: "p1", x: 0, y: 2, w: 3, h: 3, type: "tag", match: "temp|°c", view: "dial", icon: "fan", color: "cyan", title: $t("อุณหภูมิห้อง") },
        { page: "p1", x: 3, y: 2, w: 3, h: 3, type: "tag", match: "co2|pm25|voc|air", view: "bar", icon: "building", color: "purple", title: $t("คุณภาพอากาศ (CO₂ / PM2.5)") },
        { page: "p1", x: 6, y: 2, w: 6, h: 3, type: "group", match: "temp|humid|co2|pm25|lux|watt", icon: "building", color: "blue", title: $t("สรุปเซนเซอร์ทุกโซน") },
        { page: "p1", x: 0, y: 5, w: 6, h: 3, type: "mchart", match: "temp|humid|co2|pm25", icon: "fan", title: $t("แนวโน้มอากาศภายในอาคาร") },
        { page: "p1", x: 6, y: 5, w: 6, h: 3, type: "events", icon: "shield", title: $t("Alarm ระบบอาคาร") },
      ],
    },
    {
      id: "solar_battery",
      name: $t("โซลาร์เซลล์ & แบตเตอรี่ (Microgrid)"),
      category: $t("พลังงาน"),
      icon: "sun",
      description: $t("กำลังผลิตแสงอาทิตย์ ระดับแบตเตอรี่ (SoC) เปรียบเทียบผลิตกับโหลด พลังงานสะสม และลดคาร์บอน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 3, type: "tag", role: "power_watt", match: "solar|pv|watt|kw|power", view: "dial", icon: "sun", color: "amber", title: $t("กำลังผลิตโซลาร์") },
        { page: "p1", x: 4, y: 0, w: 4, h: 3, type: "tag", match: "soc|batt|%|volt", view: "ring", icon: "bolt", color: "green", title: $t("ระดับแบตเตอรี่ (SoC)") },
        { page: "p1", x: 8, y: 0, w: 4, h: 3, type: "status", icon: "sun", title: $t("สถานะอินเวอร์เตอร์") },
        { page: "p1", x: 0, y: 3, w: 4, h: 2, type: "kpi", metric: "energy", icon: "sun", color: "amber", title: $t("ผลิตไฟรวม (kWh)") },
        { page: "p1", x: 4, y: 3, w: 4, h: 2, type: "kpi", metric: "cost", color: "green", title: $t("ประหยัดค่าไฟ") },
        { page: "p1", x: 8, y: 3, w: 4, h: 2, type: "kpi", metric: "co2", icon: "leaf", color: "cyan", title: $t("ลดคาร์บอน (kgCO₂e)") },
        { page: "p1", x: 0, y: 5, w: 12, h: 3, type: "mchart", match: "watt|volt|curr|soc|power", view: "area_chart", icon: "sun", title: $t("กราฟการผลิตและโหลดไฟฟ้า") },
      ],
    },
    {
      id: "server_room",
      name: $t("ห้องเซิร์ฟเวอร์ / ศูนย์ข้อมูล"),
      category: $t("ไอทีและโครงสร้างพื้นฐาน"),
      icon: "server",
      description: $t("เฝ้าระวังอุณหภูมิตู้แร็ก ความชื้น โหลด UPS กำลังไฟ และแจ้งเตือนความผิดปกติแบบเรียลไทม์"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", match: "temp|°c", view: "thermo", icon: "server", color: "red", title: $t("อุณหภูมิตู้แร็ก") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "humid|rh", view: "ring", icon: "drop", color: "cyan", title: $t("ความชื้นห้องเซิร์ฟเวอร์") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", role: "power_watt", match: "ups|load|watt|curr", view: "vbar", icon: "bolt", color: "amber", title: $t("โหลด UPS / กำลังไฟ") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "status", icon: "server", title: $t("สถานะระบบไฟ / แอร์") },
        { page: "p1", x: 0, y: 3, w: 6, h: 3, type: "group", match: "temp|humid|volt|curr|watt|door|leak", icon: "server", color: "purple", title: $t("ค่าตรวจวัดห้องเซิร์ฟเวอร์") },
        { page: "p1", x: 6, y: 3, w: 6, h: 3, type: "events", icon: "shield", title: $t("Alarm ห้องเซิร์ฟเวอร์") },
      ],
    },
    {
      id: "boiler_process",
      name: $t("หม้อไอน้ำ / เตาอบ / กระบวนการความร้อน"),
      category: $t("การผลิต"),
      icon: "flame",
      description: $t("หน้าปัดอุณหภูมิและแรงดันไอน้ำ ระดับน้ำในหม้อ สไลเดอร์ตั้งค่า Setpoint และปุ่มควบคุมฉุกเฉิน"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 3, h: 3, type: "tag", role: "motor_temp_c", match: "temp|°c", view: "dial", icon: "flame", color: "red", title: $t("อุณหภูมิเตา / หม้อต้ม") },
        { page: "p1", x: 3, y: 0, w: 3, h: 3, type: "tag", match: "press|bar|mpa", view: "dial", icon: "gauge", color: "amber", title: $t("แรงดันไอน้ำ") },
        { page: "p1", x: 6, y: 0, w: 3, h: 3, type: "tag", match: "level|water|tank", view: "tank", icon: "drop", color: "cyan", title: $t("ระดับน้ำหม้อต้ม") },
        { page: "p1", x: 9, y: 0, w: 3, h: 3, type: "control", cmd_kind: "machine", icon: "flame", title: $t("ควบคุมการเดินเครื่อง") },
        { page: "p1", x: 0, y: 3, w: 4, h: 3, type: "setpoint", match: "sp|set|temp|press|hz", icon: "gauge", color: "amber", title: $t("ตั้งค่า Setpoint") },
        { page: "p1", x: 4, y: 3, w: 8, h: 3, type: "mchart", match: "temp|press|level", icon: "flame", title: $t("กราฟกระบวนการความร้อน") },
      ],
    },
    {
      id: "compact_hmi",
      name: $t("แผงควบคุม HMI / I/O อิสระ"),
      category: $t("แผงควบคุมทั่วไป"),
      icon: "radio",
      description: $t("หน้าจอควบคุมหน้างานแบบกะทัดรัด รวมนาฬิกา สถานะ ปุ่มสั่งงาน ตารางค่าทุกขา และ Alarm ในหน้าเดียว"),
      widgets: [
        { page: "p1", x: 0, y: 0, w: 4, h: 2, type: "clock", icon: "clock", color: "blue", title: $t("แผงควบคุมหน้างาน") },
        { page: "p1", x: 4, y: 0, w: 4, h: 2, type: "status", icon: "radio", title: $t("สถานะอุปกรณ์") },
        { page: "p1", x: 8, y: 0, w: 4, h: 2, type: "control", cmd_kind: "machine", icon: "radio", title: $t("สั่งงานด่วน") },
        { page: "p1", x: 0, y: 2, w: 6, h: 4, type: "group", icon: "radio", color: "blue", title: $t("ตารางค่า I/O ทั้งหมด") },
        { page: "p1", x: 6, y: 2, w: 6, h: 2, type: "control", cmd_kind: "node_out", icon: "bolt", title: $t("สวิตช์เอาต์พุต") },
        { page: "p1", x: 6, y: 4, w: 6, h: 2, type: "events", icon: "shield", title: $t("Alarm ล่าสุด") },
      ],
    },
  ];

  /** Smart tag matcher: checks explicit role, then keyword regex across key/name/unit, then unused numeric/enabled fallback. */
  function matchTag(w, enabled, numTags, used, fallbackState) {
    if (w.role) {
      const byRole = enabled.find((t) => t.role === w.role);
      if (byRole) return byRole;
    }
    if (w.match) {
      const re = new RegExp(w.match, "i");
      const hay = (t) => `${t.tag_key || ""} ${t.name_th || ""} ${t.unit || ""} ${t.role || ""}`;
      const hitUnused = enabled.find((t) => !used.has(t.tag_key) && re.test(hay(t)));
      if (hitUnused) return hitUnused;
      const hitAny = enabled.find((t) => re.test(hay(t)));
      if (hitAny) return hitAny;
    }
    const pool = w.bool ? enabled.filter((t) => t.data_type === "bool") : (numTags.length ? numTags : enabled);
    if (!pool.length) return enabled[0] || null;
    const fresh = pool.find((t) => !used.has(t.tag_key));
    if (fresh) return fresh;
    return pool[(fallbackState.i++) % pool.length];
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
        const match = matchTag(w, enabled, numTags, used, fallbackState);
        if (!match) continue;
        w.tag = match.tag_key;
        used.add(match.tag_key);
        delete w.role; delete w.match; delete w.bool;
      } else if (w.type === "setpoint") {
        const writable = enabled.filter((t) => t.writable && t.data_type !== "bool");
        const pool = writable.length ? writable : numTags;
        const match = matchTag(w, pool, pool, new Set(), { i: 0 });
        if (match) w.tag = match.tag_key;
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
