/* Shared widget helpers for the PLC page (plc.js) and multi-industry custom dashboards (dash.js).
 * Pure rendering: values in, HTML out. Charts follow the theme through PlcW.retheme().
 */
window.PlcW = (() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "-"
    : Number(v).toLocaleString(I18n.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));

  const STATUS_TH = { 0: $t("หยุด"), 1: $t("กำลังทำงาน"), 2: $t("ว่าง"), 3: "Alarm" };
  const STATUS = {
    0: { text: $t("หยุด (Stop)"), cls: "st-stop", ico: "■" },
    1: { text: $t("กำลังทำงาน (Run)"), cls: "st-run", ico: "▶" },
    2: { text: $t("ว่าง (Idle)"), cls: "st-idle", ico: "⏸" },
    3: { text: $t("เตือน (Alarm)"), cls: "st-alarm", ico: "⚠" },
  };
  const ROLE_COLUMN = {
    status: "machine_status", good_count: "good_count", ng_count: "ng_count", cycle_time_ms: "cycle_time_ms",
    alarm_code: "alarm_code", motor_current_a: "motor_current_a", power_watt: "power_watt", motor_temp_c: "motor_temp_c",
  };

  /** Accent palette usable per widget or per dashboard (high contrast across light/dark/navy themes). */
  const COLORS = {
    accent: { label: $t("ตามธีมหลัก"), val: "var(--series-1)", hex: "#257de0" },
    blue:   { label: $t("น้ำเงิน"),     val: "#2563eb",         hex: "#2563eb" },
    cyan:   { label: $t("ฟ้าน้ำทะเล"),  val: "#0891b2",         hex: "#0891b2" },
    green:  { label: $t("เขียว"),       val: "#16a34a",         hex: "#16a34a" },
    amber:  { label: $t("อำพัน / ส้ม"), val: "#d97706",         hex: "#d97706" },
    red:    { label: $t("แดง"),         val: "#dc2626",         hex: "#dc2626" },
    purple: { label: $t("ม่วง"),        val: "#7c3aed",         hex: "#7c3aed" },
    rose:   { label: $t("ชมพูเข้ม"),    val: "#e11d48",         hex: "#e11d48" },
  };
  const SERIES_COLORS = ["#2563eb", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#0891b2", "#e11d48", "#4f46e5"];
  const colorOf = (key) => COLORS[key]?.val || COLORS.accent.val;
  const hexOf = (key) => (key && key !== "accent" && COLORS[key]?.hex) || css("--series-1") || "#257de0";

  /** Crisp 18x18 stroke SVG icons for multi-industry dashboards (zero external assets). */
  const ICONS = {
    none:     { label: $t("ไม่มีไอคอน"), path: "" },
    factory:  { label: $t("โรงงาน / สายการผลิต"), path: "M2 16V8l5 3V8l5 3V4h4v12H2Zm4-2h1.5v-1.5H6V14Zm4 0h1.5v-1.5H10V14Z" },
    bolt:     { label: $t("ไฟฟ้า / พลังงาน"), path: "M10.5 2 4 10h4.5L7.5 16 14 8H9.5L10.5 2Z" },
    temp:     { label: $t("อุณหภูมิ / ความร้อน"), path: "M9 2.5a2 2 0 0 0-2 2v5.8a3.2 3.2 0 1 0 4 0V4.5a2 2 0 0 0-2-2Zm0 8.5v-4" },
    drop:     { label: $t("น้ำ / ความชื้น / ของเหลว"), path: "M9 2.5S4 7.7 4 11a5 5 0 0 0 10 0c0-3.3-5-8.5-5-8.5Z" },
    fan:      { label: $t("พัดลม / ลม / HVAC"), path: "M9 9m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M9 7.4C9 4 11.8 2.5 13 4s-.5 4.2-2.4 5M10.6 9C14 9 15.5 11.8 14 13s-4.2-.5-5-2.4M9 10.6C9 14 6.2 15.5 5 14s.5-4.2 2.4-5M7.4 9C4 9 2.5 6.2 4 5s4.2.5 5 2.4" },
    leaf:     { label: $t("เกษตร / สิ่งแวดล้อม"), path: "M15 3C9.5 3 4.5 6.5 4 13c0 0 3.5.5 6.5-1.5S15 7 15 3ZM4 15c1.5-2.5 4-4.5 7-6" },
    cold:     { label: $t("ห้องเย็น / แช่แข็ง"), path: "M9 2v14M3 5.5l12 7M15 5.5l-12 7M7.2 3.4 9 5l1.8-1.6M7.2 14.6 9 13l1.8 1.6" },
    gauge:    { label: $t("แรงดัน / ความเร็ว"), path: "M3 13a6 6 0 1 1 12 0M9 13l3-4M9 13a1 1 0 1 0 0 .01" },
    flame:    { label: $t("หม้อไอน้ำ / เตาเผา"), path: "M9.5 2.5C12.5 5 14 7.8 14 10.5a5 5 0 1 1-10 0c0-2 1-3.8 2.4-5.2.2 1.4 1 2.2 2 2.4-.4-1.8.2-3.7 1.1-5.2Z" },
    pump:     { label: $t("ปั๊ม / วาล์ว / ท่อ"), path: "M3 10h2.5M12.5 10H15M9 10m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M6.5 14.5h5M9 6.5V4M6.5 4h5" },
    sun:      { label: $t("โซลาร์ / แสงอาทิตย์"), path: "M9 9m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9 2v2M9 14v2M2 9h2M14 9h2M4.1 4.1l1.4 1.4M12.5 12.5l1.4 1.4M13.9 4.1l-1.4 1.4M5.5 12.5l-1.4 1.4" },
    building: { label: $t("อาคาร / โซนพื้นที่"), path: "M3.5 16V3.5h7V16M10.5 8h4V16M2 16h14M6 6h2M6 9h2M6 12h2M12 11h1.2" },
    server:   { label: $t("เซิร์ฟเวอร์ / ศูนย์ข้อมูล"), path: "M3 3.5h12v4H3v-4Zm0 7h12v4H3v-4ZM5.5 5.5h.01M5.5 12.5h.01M8.5 5.5h4M8.5 12.5h4" },
    shield:   { label: $t("ความปลอดภัย / Alarm"), path: "M9 2.5 3.5 5v4.2c0 3.3 2.3 5.5 5.5 6.3 3.2-.8 5.5-3 5.5-6.3V5L9 2.5Z" },
    clock:    { label: $t("เวลา / กะทำงาน"), path: "M9 9m-6.5 0a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M9 5.5V9l2.5 1.8" },
    radio:    { label: $t("เซนเซอร์ / IoT"), path: "M9 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5.6 5.6a4.8 4.8 0 0 0 0 6.8M12.4 5.6a4.8 4.8 0 0 1 0 6.8M3.3 3.3a8 8 0 0 0 0 11.4M14.7 3.3a8 8 0 0 1 0 11.4" },
  };
  function iconSvg(key, cls = "w-ico") {
    const p = ICONS[key]?.path;
    if (!p) return "";
    return `<svg class="${cls}" viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${p}"/></svg>`;
  }

  /** Every way to show one tag: [id, name, family]. The families are the tabs of the picker in the widget editor (dash.js). */
  const VIEWS = [
    ["number",     $t("ตัวเลขใหญ่"), "value"],
    ["meter",      $t("จอตัวเลขดิจิทัล"), "value"],
    ["spark",      $t("ตัวเลข + กราฟจิ๋ว"), "value"],
    ["goal",       $t("เทียบเป้าหมาย"), "value"],
    ["badge",      $t("ป้ายสถานะข้อความ"), "value"],
    ["gauge",      $t("เกจครึ่งวง"), "gauge"],
    ["ring",       $t("เกจวงแหวน"), "gauge"],
    ["dial",       $t("หน้าปัดเข็ม 270°"), "gauge"],
    ["tube",       $t("หลอดแก้วแนวนอน"), "tube"],
    ["vtube",      $t("หลอดแก้วแนวตั้ง"), "tube"],
    ["seg",        $t("หลอด LED แบ่งช่อง"), "tube"],
    ["bar",        $t("แถบแนวนอน"), "tube"],
    ["vbar",       $t("แท่งระดับแนวดิ่ง"), "tube"],
    ["thermo",     $t("เทอร์โมมิเตอร์"), "tube"],
    ["tank",       $t("ถังระดับ"), "tube"],
    ["silo",       $t("ไซโล"), "tube"],
    ["battery",    $t("แบตเตอรี่"), "tube"],
    ["lamp",       $t("หลอดไฟสถานะ"), "lamp"],
    ["pilot",      $t("ไฟหน้าตู้"), "lamp"],
    ["tower",      $t("เสาไฟสัญญาณ"), "lamp"],
    ["equip",      $t("สัญลักษณ์อุปกรณ์"), "lamp"],
    ["chart",      $t("กราฟเส้น"), "chart"],
    ["area_chart", $t("กราฟพื้นที่"), "chart"],
    ["bar_chart",  $t("กราฟแท่ง"), "chart"],
  ];
  /** the views that make sense for an ON/OFF tag */
  const BOOL_VIEWS = new Set(["lamp", "pilot", "tower", "equip", "badge", "number", "chart"]);

  /** tag_key -> engineering value; rows sent before tags existed still fill role tags from fixed columns */
  function valuesOf(row, tags) {
    if (!row) return {};
    const v = { ...(row.tag_values || {}) };
    for (const t of tags) {
      if (v[t.tag_key] !== undefined || !t.role) continue;
      const col = ROLE_COLUMN[t.role];
      if (col && row[col] !== undefined && row[col] !== null) v[t.tag_key] = typeof row[col] === "boolean" ? (row[col] ? 1 : 0) : Number(row[col]);
    }
    return v;
  }

  /** Threshold state: none | ok | warn_high | warn_low | high | low */
  function tagState(t, v, opts = {}) {
    if (v === undefined || v === null) return "none";
    const nv = Number(v);
    if (!Number.isFinite(nv)) return "ok";
    const cHi = num(opts.crit_high) ?? num(t.alarm_high);
    const cLo = num(opts.crit_low) ?? num(t.alarm_low);
    if (cHi !== null && nv >= cHi) return "high";
    if (cLo !== null && nv <= cLo) return "low";
    const wHi = num(opts.warn_high);
    const wLo = num(opts.warn_low);
    if (wHi !== null && nv >= wHi) return "warn_high";
    if (wLo !== null && nv <= wLo) return "warn_low";
    return "ok";
  }

  function colorForState(st, colorKey) {
    if (st === "high" || st === "low") return "var(--critical)";
    if (st === "warn_high" || st === "warn_low") return "var(--warning)";
    return colorOf(colorKey);
  }

  /** Parse custom state map like "0=หยุด, 1=กำลังเดิน, 2=พัก, 3=เตือน" */
  function parseStateMap(str) {
    const map = {};
    for (const part of String(str || "").split(/[,;\n]+/)) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim(), label = part.slice(idx + 1).trim();
      if (k !== "" && label) map[k] = label;
    }
    return map;
  }

  function valueText(t, v, opts = {}) {
    if (v === undefined || v === null) return "-";
    if (t.data_type === "bool") {
      const on = v === true || v === 1 || v === "1";
      return on ? (opts.on_label || "ON") : (opts.off_label || "OFF");
    }
    if (opts.state_map) {
      const m = parseStateMap(opts.state_map);
      if (String(v) in m) return m[String(v)];
    }
    if (t.role === "status") return `${fmt(v)} (${STATUS_TH[v] ?? "?"})`;
    return fmt(v, t.decimals || 0);
  }

  function warnHtml(t, v, opts = {}) {
    const st = tagState(t, v, opts);
    const cHi = num(opts.crit_high) ?? num(t.alarm_high);
    const cLo = num(opts.crit_low) ?? num(t.alarm_low);
    if (st === "high") return $t`<span class="w-warn">⚠ เกิน ${fmt(cHi, t.decimals)}</span>`;
    if (st === "low") return $t`<span class="w-warn">⚠ ต่ำกว่า ${fmt(cLo, t.decimals)}</span>`;
    if (st === "warn_high") return $t`<span class="w-warn caution">△ เฝ้าระวัง ≥ ${fmt(opts.warn_high, t.decimals)}</span>`;
    if (st === "warn_low") return $t`<span class="w-warn caution">△ เฝ้าระวัง ≤ ${fmt(opts.warn_low, t.decimals)}</span>`;
    return "";
  }

  function fracOf(t, v) {
    const min = num(t.min_value) ?? 0, max = num(t.max_value) ?? 100;
    const f = v === undefined || v === null || max <= min ? 0 : Math.min(1, Math.max(0, (Number(v) - min) / (max - min)));
    return { min, max, f, pct: Math.round(f * 100) };
  }

  // ---------------- figures: drawn like the instruments of a plant (metal, glass, printed scales), sized by their card ----------------
  const INK2 = "var(--text-secondary)";
  const TW = 0.6;                                                   // width of a character for each px of font size (upper limit)
  /** the font size that lets a text of n characters fit in a width */
  const fit = (text, width, base) => Math.min(base, width / (Math.max(1, String(text).length) * TW)).toFixed(1);
  const label = (x, y, text, width, anchor = "middle", base = 9, cls = "g-min") => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${fit(text, width, base)}" class="${cls}">${esc(text)}</text>`;
  const svg = (w, h, cls, name, body) => `<div class="w-fig"><svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${esc(name)}">${body}</svg></div>`;
  const nameOf = (t, v, opts) => `${t.name_th || ""} ${valueText(t, v, opts)} ${t.unit || ""}`.trim();
  /** scale numbers: as many decimals as the range needs */
  const scaleText = (n, min, max) => fmt(n, Math.abs(max - min) < 5 ? 1 : 0);

  // one set of gradients for all figures, first in the page: a figure that is hidden must not take them away from the others
  const DEFS = (() => {
    const DIR = { v: 'x1="0" y1="0" x2="0" y2="1"', h: 'x1="0" y1="0" x2="1" y2="0"', d: 'x1="0" y1="0" x2="1" y2="1"' };
    const stops = (l) => l.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? "" : ` stop-opacity="${a}"`}/>`).join("");
    const lin = (id, dir, l) => `<linearGradient id="wi-${id}" ${DIR[dir]}>${stops(l)}</linearGradient>`, rad = (id, at, l) => `<radialGradient id="wi-${id}" ${at}>${stops(l)}</radialGradient>`;
    const steel = [[0, "#7c838a"], [0.24, "#f4f6f7"], [0.5, "#cbd0d4"], [0.8, "#979ea5"], [1, "#676e75"]];
    const round = [[0, "#000", 0.42], [0.22, "#fff", 0.34], [0.42, "#fff", 0.08], [0.7, "#000", 0.08], [1, "#000", 0.5]];
    const glass = [[0, "#000", 0.24], [0.16, "#fff", 0.8], [0.32, "#fff", 0.16], [0.75, "#fff", 0], [1, "#000", 0.28]];
    return [
      lin("steel", "h", steel), lin("steelv", "v", steel), lin("round", "h", round), lin("roundv", "v", round), lin("glass", "h", glass), lin("glassv", "v", glass),
      lin("met", "d", [[0, "#fdfdfe"], [0.35, "#c6cbd0"], [0.5, "#8d949b"], [0.7, "#dde1e4"], [1, "#747b82"]]),
      lin("rim", "v", [[0, "#f7f8f9"], [0.5, "#b0b6bc"], [1, "#666d74"]]), lin("rimin", "v", [[0, "#5d646b"], [1, "#e8ebed"]]),
      lin("dark", "v", [[0, "#50565d"], [0.12, "#34393f"], [1, "#1b1e22"]]),
      lin("shade", "v", [[0, "#fff", 0.38], [0.35, "#fff", 0.05], [1, "#000", 0.3]]),
      lin("sheen", "d", [[0, "#fff", 0.5], [0.42, "#fff", 0.06], [0.43, "#fff", 0], [1, "#fff", 0]]),
      rad("face", 'cx=".5" cy=".42" r=".62"', [[0, "#ffffff"], [0.72, "#f7f7f4"], [1, "#dcddd8"]]),
      rad("lens", 'cx=".36" cy=".28" r=".8"', [[0, "#fff", 0.85], [0.22, "#fff", 0.28], [0.6, "#fff", 0], [1, "#000", 0.42]]),
      rad("lit", 'cx=".5" cy=".5" r=".5"', [[0, "#fff", 0.8], [0.45, "#fff", 0.22], [1, "#fff", 0]]),
    ].join("");
  })();
  if (typeof document !== "undefined" && document.body?.insertAdjacentHTML) document.body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs></svg>`);
  const G = (id) => `url(#wi-${id})`;
  const rect = (x, y, w, h, f, r = 0, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${more}/>`;
  const circ = (x, y, r, f, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${more}/>`;
  const path = (d, f = "none", more = "") => `<path d="${d}" fill="${f}" ${more}/>`;
  /** a painted part with the light of a round body (standing, lying) or of a flat box */
  const post = (x, y, w, h, f, r = 0) => rect(x, y, w, h, f, r) + rect(x, y, w, h, G("round"), r);
  const roll = (x, y, w, h, f, r = 0) => rect(x, y, w, h, f, r) + rect(x, y, w, h, G("roundv"), r);
  const box = (x, y, w, h, f, r = 0) => rect(x, y, w, h, f, r) + rect(x, y, w, h, G("shade"), r, 'stroke="#000" stroke-opacity=".28" stroke-width=".6"');
  const IRON = "#565d64", BLACK = "#24282c", WATER = "#2b7fb8", GRAIN = "#c9a05a", SPIRIT = "#c4281c", LED = "#22b14c";
  const DEEP = { green: "#1f9d4a", amber: "#f0a020", red: "#d0281e" };                                       // glass of lamps
  const chosen = (opts) => opts.color && opts.color !== "accent";
  /** the colour of what is measured: the state first, then the colour chosen for the card, then the natural one */
  const fillOf = (t, v, opts, natural) => { const st = tagState(t, v, opts); return (st === "ok" || st === "none") && !chosen(opts) ? natural : colorForState(st, opts.color); };

  /** limits as parts of the range: [{ f, col }] */
  function marks(t, opts) {
    const { min, max } = fracOf(t, 0), out = [];
    if (max <= min) return out;
    for (const [v, col] of [[num(opts.warn_low), "var(--warning)"], [num(opts.warn_high), "var(--warning)"], [num(opts.crit_low) ?? num(t.alarm_low), "var(--critical)"], [num(opts.crit_high) ?? num(t.alarm_high), "var(--critical)"]]) {
      if (v !== null && v > min && v < max) out.push({ f: (v - min) / (max - min), col });
    }
    return out;
  }
  /** the coloured parts of a printed scale: [from, to, colour] */
  function zones(t, opts) {
    const { min, max } = fracOf(t, 0), part = (n) => (n === null || max <= min ? null : Math.min(1, Math.max(0, (n - min) / (max - min))));
    const wH = part(num(opts.warn_high)), cH = part(num(opts.crit_high) ?? num(t.alarm_high)), wL = part(num(opts.warn_low)), cL = part(num(opts.crit_low) ?? num(t.alarm_low));
    return [[wH, cH ?? 1, "var(--warning)"], [cH, 1, "var(--critical)"], [cL ?? 0, wL, "var(--warning)"], [0, cL, "var(--critical)"]].filter(([a, b]) => a !== null && b !== null && b - a > 0.004);
  }
  /** a value line whose text always fits the card: --n = its length in characters */
  function valHtml(t, v, opts = {}, cls = "", style = "") {
    const text = valueText(t, v, opts), unit = String(t.unit || "");
    return `<div class="w-val${cls ? " " + cls : ""}" style="--n:${valLen(text, unit)};${style}">${esc(text)} <small>${esc(unit)}</small></div>`;
  }
  const valLen = (text, unit) => Math.max(3, String(text).length + (unit ? 0.6 + unit.length * 0.6 : 0)).toFixed(1);

  // ---- needle instruments
  const polar = (cx, cy) => (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const pt = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const arcOf = (at) => (d0, d1, r) => `M${pt(at(d0, r))}A${r} ${r} 0 ${Math.abs(d1 - d0) > 180 ? 1 : 0} 1 ${pt(at(d1, r))}`;
  const tickPath = (at, n, deg, r0, r1, skip = 0) => Array.from({ length: n + 1 }, (_, i) => (skip && i % skip === 0 ? "" : `M${pt(at(deg(i / n), r0))}L${pt(at(deg(i / n), r1))}`)).join("");
  /** moving-coil panel meter: black frame, white scale plate, the reading in the lower cover */
  function gaugeSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), at = polar(75, 88), arc = arcOf(at), deg = (g) => -52 + g * 104, text = valueText(t, v, opts), unit = String(t.unit || ""), col = fillOf(t, v, opts, "#17191c");
    const [ax, ay] = at(deg(f) - 90, 1.7), [bx, by] = at(deg(f) + 90, 1.7), both = text + (unit ? " " + unit : ""), size = fit(both, 126, 14);
    return svg(150, 106, "gauge", nameOf(t, v, opts), `${rect(1, 1, 148, 104, G("dark"), 5)}${rect(7, 7, 136, 72, G("face"), 2, 'stroke="#000" stroke-opacity=".55"')}
      ${zones(t, opts).map(([a, b, c]) => path(arc(deg(a), deg(b), 60.5), "none", `stroke="${c}" stroke-width="5"`)).join("")}
      ${path(arc(-52, 52, 63), "none", 'stroke="#22262a" stroke-width="1"')}${path(tickPath(at, 40, deg, 63, 66.5, 5), "none", 'stroke="#22262a" stroke-width=".7"')}${path(tickPath(at, 8, deg, 63, 70), "none", 'stroke="#22262a" stroke-width="1.5"')}
      ${[0, 0.25, 0.5, 0.75, 1].map((g) => { const [x, y] = at(deg(g), 50); return label(x.toFixed(1), (y + 3).toFixed(1), scaleText(min + g * (max - min), min, max), 25, "middle", 8.5, "w-ink"); }).join("")}${unit ? label(75, 68, unit, 34, "middle", 9, "w-ink b") : ""}
      ${path(`M${ax.toFixed(1)} ${ay.toFixed(1)}L${pt(at(deg(f), 62))}L${bx.toFixed(1)} ${by.toFixed(1)}Z`, col)}${rect(7, 77, 136, 22, G("dark"), 1)}${rect(7, 77, 136, 1, "#000", 0, 'opacity=".5"')}
      <text x="75" y="93.5" text-anchor="middle" class="w-onblack" font-size="${size}">${esc(text)}${unit ? ` <tspan font-weight="400" font-size="${(size * 0.75).toFixed(1)}">${esc(unit)}</tspan>` : ""}</text>${rect(7, 7, 136, 70, G("sheen"), 2, 'opacity=".55"')}`);
  }

  /** ring: a native <progress> as large as its place allows, the value fits inside */
  function ringHtml(t, v, opts = {}) {
    const { pct } = fracOf(t, v), col = fillOf(t, v, opts, WATER), text = valueText(t, v, opts);
    return `<div class="w-fig w-ring-wrap"><progress class="w-ring" value="${pct}" max="100" aria-label="${esc(t.name_th)}" aria-valuetext="${esc(`${text} ${t.unit || ""}`.trim())}" style="--value:${pct};--fill-color:${col}"></progress>
      <div class="w-ring-center" style="--n:${Math.max(3, text.length)}" aria-hidden="true"><strong>${esc(text)}</strong><span>${esc(t.unit || "")}</span></div></div>`;
  }

  /** round 270-degree instrument (pressure, speed, current): steel case, printed scale with its zones, needle, reading on the plate */
  function dialSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), at = polar(70, 70), arc = arcOf(at), deg = (g) => -135 + g * 270, d = deg(f), text = valueText(t, v, opts), unit = String(t.unit || ""), col = fillOf(t, v, opts, "#17191c");
    const needle = `M${pt(at(d, 50))}L${pt(at(d + 90, 2.4))}L${pt(at(d + 176, 15))}L${pt(at(d + 184, 15))}L${pt(at(d - 90, 2.4))}Z`;
    return svg(140, 140, "w-dial", nameOf(t, v, opts), `${circ(70, 70, 69, G("rim"))}${circ(70, 70, 64.5, G("rimin"))}${circ(70, 70, 61.5, G("face"), 'stroke="#000" stroke-opacity=".3" stroke-width=".6"')}
      ${zones(t, opts).map(([a, b, c]) => path(arc(deg(a), deg(b), 53.2), "none", `stroke="${c}" stroke-width="4"`)).join("")}
      ${path(tickPath(at, 50, deg, 55.5, 52, 5), "none", 'stroke="#22262a" stroke-width=".7"')}${path(tickPath(at, 10, deg, 55.5, 48.5), "none", 'stroke="#22262a" stroke-width="1.6"')}
      ${[0, 0.2, 0.4, 0.6, 0.8, 1].map((g) => { const [x, y] = at(deg(g), 38.5); return label(x.toFixed(1), (y + 3).toFixed(1), scaleText(min + g * (max - min), min, max), 23, "middle", 9, "w-ink"); }).join("")}${unit ? label(70, 99, unit, 27, "middle", 9, "w-ink") : ""}
      <text x="70" y="118" text-anchor="middle" font-size="${fit(text, 62, 16)}" class="w-ink b">${esc(text)}</text>
      ${path(needle, "#000", 'opacity=".18" transform="translate(1.2 1.8)"')}${path(needle, col)}${circ(70, 70, 6, G("met"), 'stroke="#4a5057" stroke-width=".6"')}${circ(70, 70, 1.8, "#3c4248")}
      ${path("M18.5 61A52 52 0 0 1 83 19.5A74 74 0 0 0 18.5 61Z", "#fff", 'opacity=".3"')}`);
  }

  // ---- digital panel meter: seven segments, the dark ones stay faintly visible as on the real display
  const SEG = { a: "M1.500 0H10.500L8.500 2.4H3.500Z", b: "M11.800 .8V10.300L10.700 11.2L9.200 10V3.200Z", c: "M11.800 21.2V11.900L10.700 11L9.200 12.2V18.800Z", d: "M1.500 22H10.500L8.500 19.6H3.500Z", e: "M.200 21.2V11.900L1.300 11L2.800 12.2V18.800Z", f: "M.200 .8V10.300L1.300 11.2L2.800 10V3.200Z", g: "M2 11.1L3.300 9.9H8.700L10 11.1L8.700 12.3H3.300Z" };
  const DIGIT = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abfgcd", "-": "g", " ": "" };
  function meterSvg(t, v, opts = {}) {
    const has = v !== undefined && v !== null, text = valueText(t, v, opts), plain = text.replace(/[,\s]/g, ""), digital = !has || /^-?\d+(\.\d+)?$/.test(plain), col = fillOf(t, v, opts, LED), unit = String(t.unit || "");
    let body = "";
    if (digital) {
      const chars = [];
      for (const c of has ? plain : "----") if (c === ".") chars[chars.length - 1].dot = true; else chars.push({ c });
      while (chars.length < 4) chars.unshift({ c: " " });
      const k = Math.min(1.5, 118 / (chars.length * 15)), x0 = 129 - chars.length * 15 * k;
      body = `<g transform="translate(${x0.toFixed(1)} ${(33 - 11 * k).toFixed(1)}) scale(${k.toFixed(3)}) skewX(-5)">${chars.map((d, i) => `<g transform="translate(${i * 15 + 1} 0)">${Object.entries(SEG).map(([s, p]) => path(p, col, (DIGIT[d.c] ?? "").includes(s) ? "" : 'opacity=".1"')).join("")}${circ(13.4, 21, 1.3, col, d.dot ? "" : 'opacity=".1"')}</g>`).join("")}</g>`;
    } else body = `<text x="68" y="39" text-anchor="middle" font-size="${fit(text, 112, 20)}" class="w-led" style="fill:${col}">${esc(text)}</text>`;
    return svg(166, 66, "w-meter", nameOf(t, v, opts), `${rect(1, 1, 164, 64, G("dark"), 4)}${rect(2.5, 2.5, 161, 61, "none", 3, 'stroke="#fff" stroke-opacity=".14"')}${rect(8, 9, 126, 48, "#0b0d0e", 2, 'stroke="#000"')}${body}${rect(8, 9, 126, 48, G("sheen"), 2, 'opacity=".16"')}${unit ? label(149, 37, unit, 26, "middle", 11, "w-onblack") : ""}`);
  }

  // ---- levels and bars
  /** the scale beside an upright figure: max, middle and min, with fine lines between them */
  const sideScale = (x, y0, y1, min, max, w = 34) => path(Array.from({ length: 11 }, (_, i) => `M${x} ${(y0 + (i * (y1 - y0)) / 10).toFixed(1)}h${i % 5 ? 3 : 6}`).join(""), "none", `stroke="${INK2}" stroke-width=".9"`)
    + [[y0, max], [(y0 + y1) / 2, (min + max) / 2], [y1, min]].map(([y, n]) => label(x + 9, y + 3, scaleText(n, min, max), w, "start")).join("");
  const sideMarks = (t, opts, x0, x1, y0, y1) => marks(t, opts).map((m) => { const y = y1 - m.f * (y1 - y0); return rect(x0, (y - 0.9).toFixed(1), x1 - x0, 1.8, m.col); }).join("");
  const footScale = (x0, x1, y, min, max) => path(Array.from({ length: 21 }, (_, i) => `M${(x0 + (i * (x1 - x0)) / 20).toFixed(1)} ${y}v${i % 5 ? 2.6 : 4.6}`).join(""), "none", `stroke="${INK2}" stroke-width=".9"`)
    + label(x0, y + 13, scaleText(min, min, max), 50, "start") + label((x0 + x1) / 2, y + 13, scaleText((min + max) / 2, min, max), 50) + label(x1, y + 13, scaleText(max, min, max), 50, "end");
  const flatMarks = (t, opts, x0, x1, y0, y1) => marks(t, opts).map((m) => rect((x0 + m.f * (x1 - x0) - 1).toFixed(1), y0, 2, y1 - y0, m.col)).join("");
  /** liquid or powder behind glass from y1 (empty) to y0 (full) */
  const column = (x, w, y0, y1, f, col, surface = true) => {
    const h = (y1 - y0) * f, y = (y1 - h).toFixed(1);
    return rect(x, y0, w, y1 - y0, "#e6ebee") + (f > 0 ? rect(x, y, w, h.toFixed(1), col) + (surface ? `<ellipse cx="${x + w / 2}" cy="${y}" rx="${w / 2}" ry="${Math.min(2.4, w / 8).toFixed(1)}" fill="${col}"/><ellipse cx="${x + w / 2}" cy="${y}" rx="${w / 2}" ry="${Math.min(2.4, w / 8).toFixed(1)}" fill="#fff" opacity=".35"/>` : "") : "") + rect(x, y0, w, y1 - y0, G("glass"), 0, 'opacity=".75"');
  };

  function barSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), w = (204 * f).toFixed(1);
    return svg(220, 48, "w-flat", nameOf(t, v, opts), `${rect(2, 2, 216, 27, G("dark"), 3)}${rect(8, 8, 204, 15, "#0d0f11", 1)}${f > 0 ? rect(8, 8, w, 15, fillOf(t, v, opts, LED), 1) + rect(8, 8, w, 15, G("shade"), 1) : ""}${flatMarks(t, opts, 8, 212, 6, 25)}${footScale(8, 212, 32, min, max)}`);
  }
  /** glass tube on its side between two steel ends */
  function tubeSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), w = (188 * f).toFixed(1);
    return svg(220, 54, "w-flat", nameOf(t, v, opts), `${rect(16, 7, 188, 20, "#e6ebee")}${f > 0 ? rect(16, 7, w, 20, fillOf(t, v, opts, WATER)) : ""}${rect(16, 7, 188, 20, G("glassv"))}${rect(16, 6.5, 188, 21, "none", 0, 'stroke="#59616a" stroke-opacity=".6" stroke-width=".8"')}
      ${flatMarks(t, opts, 16, 204, 4, 30)}${[[3, 9], [208, 9]].map(([x, wd]) => rect(x, 4, wd, 26, G("steelv"), 1.5)).join("")}${[[11, 6], [203, 6]].map(([x, wd]) => rect(x, 1, wd, 32, G("steelv"), 1)).join("")}${footScale(17, 203, 37, min, max)}`);
  }
  /** LED bar: every segment has the colour of its own part of the range */
  function segSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), N = 20, w = 204 / N, has = v !== undefined && v !== null;
    const cells = Array.from({ length: N }, (_, i) => { const on = has && f > 0 && f * N > i, c = fillOf(t, min + ((i + 0.5) / N) * (max - min), opts, LED), x = (8 + i * w + 0.9).toFixed(1); return rect(x, 7.5, (w - 1.8).toFixed(1), 16, on ? c : `color-mix(in srgb, ${c} 20%, #111416)`, 0.8) + (on ? rect(x, 7.5, (w - 1.8).toFixed(1), 6, "#fff", 0.8, 'opacity=".28"') : ""); }).join("");
    return svg(220, 48, "w-flat", nameOf(t, v, opts), `${rect(2, 2, 216, 27, G("dark"), 3)}${cells}${footScale(8, 212, 32, min, max)}`);
  }
  function vbarSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), h = 88 * f, y = (96 - h).toFixed(1);
    return svg(84, 104, "w-up", nameOf(t, v, opts), `${rect(2, 1, 32, 102, G("dark"), 3)}${rect(9, 8, 18, 88, "#0d0f11", 1)}${f > 0 ? rect(9, y, 18, h.toFixed(1), fillOf(t, v, opts, LED), 1) + rect(9, y, 18, h.toFixed(1), G("round"), 1, 'opacity=".55"') : ""}${sideMarks(t, opts, 6, 30, 8, 96)}${sideScale(37, 8, 96, min, max)}`);
  }
  /** sight glass: tube between two flanges, held by rods */
  function vtubeSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    return svg(84, 104, "w-up", nameOf(t, v, opts), `${column(11, 16, 13, 91, f, fillOf(t, v, opts, WATER))}${rect(5, 12, 2.4, 80, G("steel"))}${rect(30.6, 12, 2.4, 80, G("steel"))}${sideMarks(t, opts, 9, 29, 13, 91)}
      ${[[13, 1, 12, 7], [13, 96, 12, 7], [2, 7, 34, 6], [2, 91, 34, 6]].map((r) => rect(...r, G("steel"), 1)).join("")}${[5, 30.5].map((x) => rect(x, 4.6, 2.6, 2.6, IRON) + rect(x, 96.8, 2.6, 2.6, IRON)).join("")}${sideScale(38, 13, 91, min, max)}`);
  }
  /** steel vessel on legs with a level window */
  function tankSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    return svg(114, 108, "w-up", nameOf(t, v, opts), `${[[11, 5], [56, 5]].map(([x, w]) => rect(x, 88, w, 19, G("steel"))).join("")}${rect(29, 1, 14, 9, G("steel"), 1)}${rect(26, 1, 20, 3.4, G("steel"), 1)}
      ${path("M4 21C4 12 18 7 36 7S68 12 68 21V87C68 95 54 99 36 99S4 95 4 87Z", G("steel"), 'stroke="#59616a" stroke-width=".8"')}${path("M4 21C14 25 58 25 68 21M4 87C14 91 58 91 68 87", "none", 'stroke="#3c4248" stroke-opacity=".45" stroke-width=".8"')}
      ${rect(20, 25, 32, 60, "#3c4248", 3)}${column(23, 26, 28, 82, f, fillOf(t, v, opts, WATER))}${sideMarks(t, opts, 20, 52, 28, 82)}${sideScale(71, 28, 82, min, max)}`);
  }
  /** corrugated silo with a cone at the bottom: powder, grain, pellets, cement */
  function siloSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    return svg(114, 108, "w-up", nameOf(t, v, opts), `${[[6, 4], [62, 4]].map(([x, w]) => rect(x, 60, w, 47, G("steel"))).join("")}${rect(6, 98, 60, 2.4, IRON)}${path("M4 21L31 5H41L68 21Z", G("steel"), 'stroke="#59616a" stroke-width=".8"')}${rect(31, 2, 10, 4, G("steel"), 1)}
      ${path("M4 21H68V66L43 91H29L4 66Z", G("steel"), 'stroke="#59616a" stroke-width=".8" stroke-linejoin="round"')}${path(Array.from({ length: 11 }, (_, i) => `M4 ${25 + i * 4}H68`).join(""), "none", 'stroke="#000" stroke-opacity=".16"')}${path("M4 66H68", "none", 'stroke="#3c4248" stroke-opacity=".5"')}${rect(29, 91, 14, 6, IRON, 1)}
      ${rect(27, 24, 18, 60, "#3c4248", 2)}${column(29.5, 13, 27, 81, f, fillOf(t, v, opts, GRAIN), false)}${sideScale(71, 27, 81, min, max)}`);
  }
  function batterySvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), col = fillOf(t, v, opts, LED), N = 5;
    const cells = Array.from({ length: N }, (_, i) => { const x = 14 + i * 36, w = 32 * Math.min(1, Math.max(0, f * N - i)); return rect(x, 11, 32, 28, "#0d0f11", 1.5) + (w > 0 ? rect(x, 11, w.toFixed(1), 28, col, 1.5) + rect(x, 11, w.toFixed(1), 28, G("shade"), 1.5) : ""); }).join("");
    return svg(220, 62, "w-flat", nameOf(t, v, opts), `${rect(197, 15, 10, 20, G("steelv"), 1.5)}${rect(6, 4, 192, 42, G("dark"), 4)}${rect(7.5, 5.5, 189, 39, "none", 3, 'stroke="#fff" stroke-opacity=".14"')}${cells}${label(8, 58, scaleText(min, min, max), 60, "start")}${label(196, 58, scaleText(max, min, max), 60, "end")}`);
  }
  /** machine thermometer: metal case, white plate, glass tube with a red column */
  function thermoSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v), h = 64 * f, y = (77 - h).toFixed(1), col = fillOf(t, v, opts, SPIRIT);
    return svg(84, 104, "w-up", nameOf(t, v, opts), `${rect(17, 92, 5, 11, G("steel"), 1.5)}${rect(13, 86, 13, 7, "#b98d3c", 1)}${rect(13, 86, 13, 7, G("round"), 1)}${rect(3, 1, 33, 86, G("steel"), 5, 'stroke="#59616a" stroke-width=".7"')}${rect(7, 5, 25, 78, "#fbfbf8", 2, 'stroke="#000" stroke-opacity=".35" stroke-width=".6"')}
      ${path(Array.from({ length: 21 }, (_, i) => `M${i % 5 ? 11.5 : 9} ${(13 + i * 3.2).toFixed(1)}H15.500`).join(""), "none", 'stroke="#22262a" stroke-width=".7"')}${rect(17, 8, 5, 72, "#e9eef0", 2.5, 'stroke="#8d949b" stroke-width=".6"')}${rect(18.2, y, 2.6, (h + 2.5).toFixed(1), col)}${rect(17, 75.5, 5, 5.5, col, 2.5)}${rect(17, 8, 5, 72, G("glass"), 2.5, 'opacity=".5"')}
      ${sideMarks(t, opts, 23.5, 30, 13, 77)}${sideScale(38, 13, 77, min, max)}`);
  }

  // ---- lamps
  const onOf = (v) => v === true || v === "1" || (Number.isFinite(Number(v)) && v !== null && v !== "" && Number(v) > 0);
  const dim = (col) => `color-mix(in srgb, ${col} 38%, #3a3f44)`;                 // the glass of a lamp that is off keeps its colour
  const lampCol = (t, v, opts) => { const st = tagState(t, v, opts); return onOf(v) && st !== "ok" ? colorForState(st, opts.color) : chosen(opts) ? colorOf(opts.color) : DEEP.green; };
  /** panel light, 22 mm: chrome ring, ribbed glass */
  const lampArt = (cx, cy, r, col, on) => `${circ(cx, cy, r, G("rim"), 'stroke="#59616a" stroke-width=".6"')}${circ(cx, cy, r * 0.86, G("rimin"))}${circ(cx, cy, r * 0.78, on ? col : dim(col))}${on ? circ(cx, cy, r * 0.74, G("lit")) : ""}${[0.62, 0.46, 0.3].map((k) => circ(cx, cy, r * k, "none", 'stroke="#000" stroke-opacity=".14"')).join("")}${circ(cx, cy, r * 0.78, G("lens"), `opacity="${on ? 0.6 : 0.85}"`)}`;
  function pilotSvg(t, v, opts = {}) {
    const on = onOf(v), col = lampCol(t, v, opts);
    return svg(100, 100, "w-pilot", nameOf(t, v, opts), lampArt(50, 50, 46, col, on));
  }
  /** which light of the stack is on: green runs, amber waits or is close to a limit, red is over a limit */
  function towerLight(t, v, opts = {}) {
    if (v === undefined || v === null) return "";
    if (t.data_type === "bool") return onOf(v) ? "green" : "";
    if (t.role === "status") return { 1: "green", 2: "amber", 3: "red" }[v] || "";
    const st = tagState(t, v, opts);
    return st === "high" || st === "low" ? "red" : st === "ok" ? "green" : "amber";
  }
  function towerSvg(t, v, opts = {}) {
    const lit = towerLight(t, v, opts);
    const lens = ["red", "amber", "green"].map((c, i) => { const y = 9 + i * 22, on = lit === c; return `${rect(16, y, 32, 20, on ? DEEP[c] : dim(DEEP[c]))}${on ? `<ellipse cx="32" cy="${y + 10}" rx="13" ry="9" fill="${G("lit")}"/>` : ""}${rect(16, y, 32, 20, G("round"), 0, `opacity="${on ? 0.45 : 0.8}"`)}${path(`M16 ${y + 5}H48M16 ${y + 10}H48M16 ${y + 15}H48`, "none", 'stroke="#000" stroke-opacity=".12"')}${post(15, y + 20, 34, 2, BLACK)}`; }).join("");
    return svg(64, 108, "w-up", nameOf(t, v, opts), `${path("M17 9C17 4 22 2 32 2S47 4 47 9Z", BLACK)}${lens}${post(17, 75, 30, 7, BLACK)}${rect(29, 82, 6, 18, G("steel"))}${post(18, 100, 28, 6, BLACK, 1)}`);
  }

  // ---- plant equipment in a 100 x 80 field; c = colour of the machine, it shows the state. on = natural colour while it runs
  const line = (d, w = 1, o = 0.3, col = "#000") => path(d, "none", `stroke="${col}" stroke-opacity="${o}" stroke-width="${w}"`);
  const limb = (d, c, w) => `${path(d, "none", `stroke="#000" stroke-opacity=".45" stroke-width="${w + 1.6}" stroke-linecap="round" stroke-linejoin="round"`)}${path(d, "none", `stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`)}${path(d, "none", `stroke="#fff" stroke-opacity=".3" stroke-width="${(w / 3).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" transform="translate(-1 -1.5)"`)}`;
  const SYMBOLS = {
    motor:      { label: $t("มอเตอร์"), draw: (c) => `${box(24, 62, 12, 7, IRON)}${box(52, 62, 12, 7, IRON)}${box(14, 68, 66, 4, IRON)}${roll(10, 24, 13, 36, c, 4)}${line("M13 28V56M16 28V56M19 28V56", 1, 0.35)}${roll(22, 21, 44, 42, c, 2)}${line("M23 26.5H65M23 31.5H65M23 36.5H65M23 41.5H65M23 46.5H65M23 51.5H65M23 56.5H65", 1.1, 0.24)}${roll(65, 25, 7, 34, IRON, 1)}${rect(72, 37.5, 17, 9, G("steelv"))}${rect(78, 37.5, 9, 2.5, IRON)}${box(33, 10, 22, 13, c, 1.5)}${line("M36 13.5H52", 1, 0.35)}` },
    pump:       { label: $t("ปั๊ม"), draw: (c) => `${box(10, 69, 82, 5, IRON)}${box(30, 60, 14, 10, IRON)}${box(72, 58, 14, 12, IRON)}${roll(60, 35, 12, 14, IRON)}${roll(70, 27, 24, 32, c, 3)}${line("M75 31V55M80 31V55M85 31V55", 1, 0.25)}${post(43, 12, 15, 24, c)}${rect(39, 8, 23, 5, G("steel"), 1)}${circ(36, 42, 24, c)}${circ(36, 42, 24, G("lens"), 'opacity=".75"')}${circ(36, 42, 24, "none", 'stroke="#000" stroke-opacity=".35"')}${circ(36, 42, 13, G("met"), 'stroke="#59616a" stroke-width=".7"')}${circ(36, 42, 7.5, BLACK)}${[0, 60, 120, 180, 240, 300].map((a) => `<g transform="rotate(${a} 36 42)">${circ(36, 31.6, 1.2, IRON)}</g>`).join("")}` },
    fan:        { label: $t("พัดลม"), draw: (c) => `${box(12, 3, 76, 74, "#c3c8cc", 3)}${circ(50, 40, 35, G("rimin"))}${circ(50, 40, 32, "#1d2125")}${[0, 72, 144, 216, 288].map((a) => `<g transform="rotate(${a} 50 40)">${path("M48 37C40 28 40 15 47 10C58 10 63 20 54 37Z", c)}${path("M48 37C40 28 40 15 47 10C48 18 48 28 50 37Z", "#fff", 'opacity=".22"')}</g>`).join("")}${circ(50, 40, 8, G("met"), 'stroke="#59616a" stroke-width=".7"')}${[14, 20, 26].map((r) => circ(50, 40, r, "none", 'stroke="#d9dde0" stroke-opacity=".5" stroke-width=".8"')).join("")}${line("M50 8V32M50 48V72M18 40H42M58 40H82", 1, 0.6, "#d9dde0")}${[[17, 8], [83, 8], [17, 72], [83, 72]].map(([x, y]) => circ(x, y, 2, IRON)).join("")}` },
    valve:      { label: $t("วาล์ว"), draw: (c) => `${rect(1, 52, 98, 14, G("steelv"))}${roll(32, 45, 36, 28, c, 9)}${box(24, 44, 7, 30, "#a4abb1", 1)}${box(69, 44, 7, 30, "#a4abb1", 1)}${line("M24 50H31M24 68H31M69 50H76M69 68H76", 1, 0.4)}${post(41, 37, 18, 10, c, 1)}${rect(47, 24, 6, 15, G("steel"))}${line("M41 26L43 38M59 26L57 38", 2, 0.55)}${path("M25 23C25 11 36 5 50 5S75 11 75 23Z", c)}${path("M25 23C25 11 36 5 50 5S75 11 75 23Z", G("round"))}${box(22, 21, 56, 5, IRON, 1)}` },
    conveyor:   { label: $t("สายพานลำเลียง"), draw: (c) => `${box(24, 17, 21, 19, "#c89a5c")}${rect(32.5, 17, 4, 19, "#e6cb9c", 0, 'opacity=".8"')}${box(57, 21, 18, 15, "#c89a5c")}${rect(64, 21, 4, 15, "#e6cb9c", 0, 'opacity=".8"')}${rect(17, 52, 5, 24, G("steel"))}${rect(78, 52, 5, 24, G("steel"))}${rect(13, 75, 13, 3, IRON)}${rect(74, 75, 13, 3, IRON)}${rect(3, 36, 94, 19, "#25292d", 9.5)}${[12.5, 87.5].map((x) => circ(x, 45.5, 7, G("met"), 'stroke="#3c4248"') + circ(x, 45.5, 2, "#3c4248")).join("")}${box(22, 40, 56, 11, c, 1)}${[30, 43, 57, 70].map((x) => circ(x, 45.5, 1.3, "#000", 'opacity=".4"')).join("")}` },
    heater:     { label: $t("ฮีตเตอร์"), on: "#e2571e", draw: (c) => `${[[21, 31], [49, 59]].map(([a, b]) => `${path(`M20 ${a}H86a5 5 0 0 1 0 ${b - a}H20`, "none", 'stroke="#4a5057" stroke-width="7"')}${path(`M20 ${a}H86a5 5 0 0 1 0 ${b - a}H20`, "none", `stroke="${c}" stroke-width="5"`)}${path(`M20 ${a - 1.4}H86`, "none", 'stroke="#fff" stroke-opacity=".45" stroke-width="1.2"')}`).join("")}${rect(52, 14, 4, 52, G("steel"))}${box(14, 10, 9, 60, "#a4abb1", 1)}${[15, 30, 50, 65].map((y) => rect(11.5, y - 2, 3, 4, IRON)).join("")}${roll(1, 23, 12, 34, IRON, 3)}` },
    mixer:      { label: $t("ถังกวน"), draw: (c) => `${rect(24, 62, 5, 15, G("steel"))}${rect(71, 62, 5, 15, G("steel"))}${path("M18 20H82V58C82 68 66 72 50 72S18 68 18 58Z", G("steel"), 'stroke="#59616a" stroke-width=".8"')}${box(27, 27, 46, 36, "#3c4248", 2)}${rect(29.5, 29.5, 41, 31, "#dfe5e8")}${rect(29.5, 37, 41, 23.5, c)}${rect(29.5, 37, 41, 23.5, G("shade"), 0, 'opacity=".6"')}${rect(48.5, 14, 3, 41, G("steel"))}${path("M35 50L49 53V56L35 54ZM65 50L51 53V56L65 54Z", "#eef1f3", 'stroke="#59616a" stroke-width=".6"')}${rect(14, 17, 72, 4, G("steelv"), 1)}${post(41, 2, 18, 13, IRON, 2)}${line("M41 6H59M41 9.5H59", 1, 0.35)}` },
    compressor: { label: $t("ปั๊มลม"), draw: (c) => `${box(20, 66, 9, 9, IRON)}${box(71, 66, 9, 9, IRON)}${roll(5, 42, 90, 27, c, 13)}${line("M22 42V69M78 42V69", 1, 0.25)}${box(16, 38, 70, 4, IRON)}${box(20, 12, 22, 26, "#8a9198", 2)}${line("M20 17H42M20 21H42M20 25H42M20 29H42M20 33H42", 1.3, 0.35)}${roll(56, 19, 28, 19, IRON, 3)}${line("M62 19V38M67 19V38M72 19V38M77 19V38", 1, 0.35)}${circ(49, 28, 9, BLACK)}${circ(49, 28, 9, "none", `stroke="#8a9198" stroke-width="1.5"`)}${circ(49, 28, 3, G("met"))}${rect(49, 44, 2, 5, IRON)}${circ(50, 54, 6, G("rim"))}${circ(50, 54, 4.6, "#fbfbf8")}${line("M50 54L52.500 51", 1, 0.9)}` },
    robot:      { label: $t("แขนกล"), draw: (c) => `${box(10, 70, 46, 6, IRON, 1)}${post(22, 57, 22, 14, c, 2)}${limb("M33 56L27 28", c, 13)}${limb("M27 27L60 15", c, 11)}${limb("M61 16L78 34", c, 8)}${[[33, 56, 6], [27, 27, 6.5], [61, 15.5, 5]].map(([x, y, r]) => circ(x, y, r, BLACK) + circ(x, y, r * 0.55, G("met"))).join("")}${box(74, 35, 11, 5, IRON, 1)}${path("M75 40V52L78 50V40ZM84 40V52L81 50V40Z", "#8a9198", 'stroke="#3c4248" stroke-width=".7"')}` },
    cylinder:   { label: $t("กระบอกลม"), draw: (c) => `${rect(62, 35.5, 30, 9, G("steelv"))}${box(90, 30, 7, 20, "#a4abb1", 1)}${roll(12, 25, 48, 30, "#d5dade")}${line("M14 28.5H58M14 51.5H58", 1.4, 0.45)}${box(4, 21, 12, 38, c, 1.5)}${box(54, 21, 12, 38, c, 1.5)}${box(7, 14, 6, 8, "#b98d3c", 1)}${box(57, 14, 6, 8, "#b98d3c", 1)}` },
    boiler:     { label: $t("หม้อไอน้ำ"), draw: (c) => `${box(20, 64, 10, 10, IRON)}${box(74, 64, 10, 10, IRON)}${rect(70, 2, 11, 24, G("steel"))}${rect(68, 1, 15, 3, G("steel"))}${rect(38, 14, 5, 12, G("steel"))}${box(34, 11, 13, 4, SPIRIT, 1)}${roll(14, 23, 80, 43, c, 5)}${line("M34 23V66M54 23V66M74 23V66", 1, 0.25)}${roll(9, 26, 8, 37, IRON, 2)}${box(1, 37, 10, 15, BLACK, 2)}${circ(27, 38, 5.5, G("rim"))}${circ(27, 38, 4.2, "#fbfbf8")}${line("M27 38L29.500 35.5", 1, 0.9)}${rect(46, 32, 4, 24, "#e6ebee", 1, 'stroke="#3c4248" stroke-width=".8"')}${rect(46.6, 43, 2.8, 12.5, WATER)}` },
    chiller:    { label: $t("เครื่องทำน้ำเย็น"), draw: (c) => `${rect(10, 70, 8, 6, IRON)}${rect(82, 70, 8, 6, IRON)}${[[12, 34], [54, 34]].map(([x, w]) => `${box(x, 10, w, 10, IRON, 2)}${line(`M${x + 5} 13H${x + w - 5}M${x + 5} 16.5H${x + w - 5}`, 1, 0.8, "#aeb4ba")}`).join("")}${box(4, 19, 92, 52, "#d3d8db", 2)}${box(4, 19, 92, 7, c)}${[[9, 38], [53, 38]].map(([x, w]) => `${rect(x, 31, w, 34, "#4a5057", 1)}${line(Array.from({ length: 8 }, (_, i) => `M${x + 1} ${34.5 + i * 4}H${x + w - 1}`).join(""), 1.8, 0.9, "#aeb4ba")}`).join("")}` },
    generator:  { label: $t("เครื่องกำเนิดไฟฟ้า"), draw: (c) => `${box(2, 67, 96, 7, IRON, 1)}${rect(16, 6, 6, 12, G("steel"))}${box(5, 17, 90, 51, c, 2)}${rect(11, 25, 30, 35, "#2b3035", 1)}${line(Array.from({ length: 8 }, (_, i) => `M12 ${28.5 + i * 4}H40`).join(""), 1.6, 0.75, "#8a9198")}${line("M47 17V68M68 17V68", 1, 0.4)}${box(73, 26, 17, 20, BLACK, 1)}${rect(76, 29, 11, 6, "#9fd3a8")}${[78, 81.5, 85].map((x, i) => circ(x, 40.5, 1.4, ["#d0281e", "#f0a020", "#1f9d4a"][i])).join("")}${rect(50.5, 41, 2, 8, "#3c4248", 1)}` },
    light:      { label: $t("ไฟส่องสว่าง"), on: "#ffd76a", draw: (c, on) => `${on ? path("M14 47L2 79H98L86 47Z", c, 'opacity=".32"') : ""}${path("M50 1V8", "none", 'stroke="#59616a" stroke-width="2.4"')}${post(41, 7, 18, 13, IRON, 2)}${line("M41 11H59M41 15H59", 1, 0.35)}${path("M40 20H60L88 45H12Z", G("steel"), 'stroke="#59616a" stroke-width=".8"')}<ellipse cx="50" cy="45.5" rx="38" ry="5.5" fill="#59616a"/><ellipse cx="50" cy="46" rx="34" ry="4.2" fill="${c}"/>${on ? '<ellipse cx="50" cy="46" rx="26" ry="3" fill="#fff" opacity=".75"/>' : ""}` },
    door:       { label: $t("ประตู"), draw: (c) => `${box(8, 2, 84, 74, "#b3b9be")}${rect(17, 14, 66, 62, "#2b3035")}${rect(17, 14, 66, 60, c)}${Array.from({ length: 10 }, (_, i) => rect(17, 14 + i * 6, 66, 6, G("shade"), 0, 'opacity=".7"')).join("")}${box(14, 5, 72, 9, "#8a9198", 1)}${rect(17, 72, 66, 3, "#25292d")}${rect(44, 66, 12, 3, "#25292d", 1)}` },
  };
  function equipSvg(t, v, opts = {}) {
    const on = onOf(v), st = tagState(t, v, opts), sym = SYMBOLS[opts.symbol] || SYMBOLS.motor;
    const c = st === "high" || st === "low" ? "var(--critical)" : !on ? "#9aa1a8" : st === "ok" ? (chosen(opts) ? colorOf(opts.color) : sym.on || "#2f9e55") : "var(--warning)";
    return svg(100, 80, "w-equip", nameOf(t, v, opts), sym.draw(c, on));
  }

  /** what a switch looks like; the button around it does the work (dash.js) */
  function switchSvg(style, on, col) {
    const lens = `var(--sw-col, ${col})`;
    if (style === "rocker") return `<svg viewBox="0 0 52 76" aria-hidden="true">${rect(1, 1, 50, 74, G("dark"), 5)}${rect(8, 8, 36, 60, "#0d0f11", 2)}${rect(9.5, 9.5, 33, 28.5, on ? lens : dim(lens), 1.5)}${on ? `<ellipse cx="26" cy="24" rx="16" ry="13" fill="${G("lit")}"/>` : rect(9.5, 9.5, 33, 28.5, G("shade"), 1.5)}${rect(9.5, 38, 33, 28.5, "#3a3f45", 1.5)}${on ? rect(9.5, 38, 33, 28.5, G("shade"), 1.5) : rect(9.5, 38, 33, 28.5, "#000", 1.5, 'opacity=".35"')}${rect(24.8, 17, 2.6, 13, "#fff", 1)}${circ(26, 52.5, 5.5, "none", 'stroke="#fff" stroke-width="2.2" opacity=".85"')}</svg>`;
    if (style === "selector") return `<svg viewBox="0 0 84 88" aria-hidden="true">${rect(2, 1, 80, 86, "#23272b", 4)}${rect(3.5, 2.5, 77, 83, "none", 3, 'stroke="#fff" stroke-opacity=".18"')}<text x="17" y="16" text-anchor="middle" font-size="10" class="w-onblack">OFF</text><text x="67" y="16" text-anchor="middle" font-size="10" class="w-onblack">ON</text>${circ(42, 51, 31, G("rim"))}${circ(42, 51, 26.5, G("rimin"))}${circ(42, 51, 24, BLACK)}<g transform="rotate(${on ? 45 : -45} 42 51)">${rect(34, 25, 16, 52, "#3f454b", 5)}${rect(34, 25, 16, 52, G("round"), 5, 'opacity=".7"')}${rect(40, 28, 4, 17, on ? lens : "#fff", 1.5)}</g></svg>`;
    if (style === "push") return `<svg viewBox="0 0 84 84" aria-hidden="true">${lampArt(42, 42, 39, lens, on)}</svg>`;
    return `<svg viewBox="0 0 56 80" aria-hidden="true">${rect(4, 1, 48, 78, "#dfe2e5", 3)}${rect(4, 1, 48, 78, G("shade"), 3, 'opacity=".6" stroke="#59616a"')}<text x="28" y="12.5" text-anchor="middle" font-size="9" class="w-ink b">ON</text><text x="28" y="74.5" text-anchor="middle" font-size="9" class="w-ink b">OFF</text>${circ(28, 40, 13, G("rim"), 'stroke="#59616a" stroke-width=".7"')}${path("M28 28.5L38 34.3V45.700L28 51.5L18 45.7V34.300Z", G("met"), 'stroke="#59616a" stroke-width=".7"')}${circ(28, 40, 7, "#2b3035")}<g${on ? "" : ' transform="rotate(180 28 40)"'}>${path("M25 42L23 22a5 5 0 0 1 10 0L31 42Z", G("steel"), 'stroke="#59616a" stroke-width=".7"')}</g>${on ? circ(45, 40, 2.6, lens) : ""}</svg>`;
  }
  /** a value against its target */
  function goalHtml(t, v, opts = {}) {
    const goal = num(opts.target) ?? num(t.max_value) ?? 100, has = v !== undefined && v !== null && Number.isFinite(Number(v)) && goal > 0, pct = has ? Math.round((Number(v) / goal) * 100) : 0;
    const col = colorForState(tagState(t, v, opts), opts.color);
    return `<div class="w-goal"><div class="w-goal-line"><span>${$t`เป้าหมาย ${fmt(goal, t.decimals || 0)}`}</span><b>${has ? pct + "%" : "-"}</b></div><div class="w-goal-track" role="img" aria-label="${has ? pct : 0}%"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:${col}"></i></div></div>`;
  }

  /** State badge card (custom ON/OFF text or numeric value -> label mapping). */
  function badgeHtml(t, v, opts = {}) {
    const st = tagState(t, v, opts);
    const isBool = t.data_type === "bool";
    const on = v === true || v === 1 || v === "1";
    const txt = valueText(t, v, opts);
    const col = st === "high" || st === "low" ? "var(--critical)"
      : st === "warn_high" || st === "warn_low" ? "var(--warning)"
      : isBool ? (on ? (chosen(opts) ? colorOf(opts.color) : "#1f8f45") : "#5d656e")
      : colorOf(opts.color);
    const cls = st === "high" || st === "low" ? "crit" : st === "warn_high" || st === "warn_low" ? "warn" : isBool ? (on ? "on" : "off") : "ok";
    return `<div class="w-state-badge ${cls}" style="--badge-col:${col}"><i aria-hidden="true"></i><strong>${esc(txt)}</strong>${!isBool && t.unit && !opts.state_map && t.role !== "status" ? `<small>${esc(t.unit)}</small>` : ""}</div>`;
  }

  /** a small line, area or bar picture for places without live data (picker and example of the editor) */
  const WAVE = [38, 44, 41, 52, 60, 55, 63, 70, 64, 58, 66, 74, 69, 61, 57, 65];
  function sampleChart(kind, colorKey) {
    const col = colorOf(colorKey), X = (i) => (i * 200) / (WAVE.length - 1), Y = (n) => 82 - n, line = WAVE.map((n, i) => `${X(i).toFixed(1)},${Y(n)}`).join(" "), spark = kind === "spark";
    const grid = spark ? "" : [10, 34, 58, 82].map((y) => `<line x1="0" y1="${y}" x2="200" y2="${y}" stroke="var(--grid)" vector-effect="non-scaling-stroke"/>`).join("");
    const body = kind === "bar_chart" ? WAVE.map((n, i) => `<rect x="${(i * 12.5 + 1.5).toFixed(1)}" y="${Y(n)}" width="9.5" height="${n}" fill="${col}"/>`).join("")
      : kind === "multi" ? `<polyline points="${line}" fill="none" stroke="${SERIES_COLORS[0]}" stroke-width="2.4"/><polyline points="${WAVE.map((n, i) => `${X(i).toFixed(1)},${Y(76 - n * 0.7)}`).join(" ")}" fill="none" stroke="${SERIES_COLORS[1]}" stroke-width="2.4"/>`
      : `${kind === "area_chart" || spark ? `<polygon points="0,82 ${line} 200,82" fill="${col}" opacity=".18"/>` : ""}<polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>`;
    return `<svg class="w-sample" viewBox="0 0 200 84" preserveAspectRatio="none" aria-hidden="true">${grid}${body}</svg>`;
  }

  /** Inner HTML of one tag widget; view = one of VIEWS. opts: color, icon, limits, texts, symbol (equip), target (goal),
   *  sample = no chart library, a drawn example instead. */
  function tagInner(t, v, view, title, chartId, opts = {}) {
    view = view || t.display || "number";
    const o = { ...opts, chartId }, st = tagState(t, v, o), col = colorForState(st, o.color);
    const ico = o.icon ? `<span class="w-head-ico" style="color:${col}">${iconSvg(o.icon)}</span>` : "";
    const head = `<div class="w-head"><span class="w-head-t">${ico}<span>${esc(title || t.name_th)}</span></span>${t.device ? `<code>${esc(t.device)}</code>` : ""}</div>`;
    const tint = o.color && o.color !== "accent" && st === "ok" ? `color:${col}` : "", warn = warnHtml(t, v, o), val = (cls = "") => valHtml(t, v, o, cls, tint);
    const beside = (fig, text = o) => `${head}<div class="w-side">${fig}<div class="w-side-t">${valHtml(t, v, text, "sm", tint)}${warn}</div></div>`;
    const canvas = (kind, cls = "") => (o.sample ? `<div class="w-chart${cls}">${sampleChart(kind, o.color)}</div>` : $t`<div class="w-chart${cls}"><canvas data-chart="${esc(chartId || t.tag_key)}" data-ctype="${esc(kind)}" aria-label="กราฟ ${esc(t.name_th)}"></canvas></div>`);

    if (view === "lamp") {
      const on = v === true || v === 1 || v === "1";
      const lampStyle = st === "ok" && !chosen(o) ? "" : ` style="--lamp:${col}"`;
      return `${head}<div class="w-lamp"><span class="lamp ${on ? "on" : "off"} ${(t.device || "").startsWith("X") ? "in" : ""}"${lampStyle} aria-hidden="true"></span><strong>${esc(valueText(t, v, o))}</strong></div>`;
    }
    switch (view) {
      case "meter": return `${head}${meterSvg(t, v, o)}${warn}`;
      case "badge": return `${head}${badgeHtml(t, v, o)}${warn}`;
      case "goal": return `${head}${val()}${goalHtml(t, v, o)}${warn}`;
      case "gauge": return `${head}${gaugeSvg(t, v, o)}${warn}`;
      case "ring": return `${head}${ringHtml(t, v, o)}${warn}`;
      case "dial": return `${head}${dialSvg(t, v, o)}${warn}`;
      case "bar": return `${head}${val("sm")}${barSvg(t, v, o)}${warn}`;
      case "tube": return `${head}${val("sm")}${tubeSvg(t, v, o)}${warn}`;
      case "seg": return `${head}${val("sm")}${segSvg(t, v, o)}${warn}`;
      case "battery": return `${head}${val("sm")}${batterySvg(t, v, o)}${warn}`;
      case "vbar": return beside(vbarSvg(t, v, o));
      case "vtube": return beside(vtubeSvg(t, v, o));
      case "tank": return beside(tankSvg(t, v, o));
      case "silo": return beside(siloSvg(t, v, o));
      case "thermo": return beside(thermoSvg(t, v, o));
      case "tower": return beside(towerSvg(t, v, o), t.role === "status" && !o.state_map && STATUS_TH[v] ? { ...o, state_map: `${v}=${STATUS_TH[v]}` } : o);
      case "pilot": return beside(pilotSvg(t, v, o));
      case "equip": return `${head}${equipSvg(t, v, o)}${val("mid")}${warn}`;
      case "spark": return `${head}${val()}${warn}${canvas("spark", " w-spark")}`;
      case "chart": case "bar_chart": case "area_chart": return `${head}${val("sm")}${warn}${canvas(view)}`;
      default: return `${head}${val()}${warn}`;
    }
  }

  /** Update only the value/warning of a chart or sparkline widget (keeps its canvas). */
  function updateChartHead(el, t, v, opts = {}) {
    const valEl = el.querySelector(".w-val"), text = valueText(t, v, opts);
    if (valEl) { valEl.style.setProperty("--n", valLen(text, String(t.unit || ""))); valEl.innerHTML = `${esc(text)} <small>${esc(t.unit || "")}</small>`; }
    el.querySelector(".w-warn")?.remove();
    const w = warnHtml(t, v, opts);
    if (w && valEl) valEl.insertAdjacentHTML("afterend", w);
  }

  const timeTick = (v) => new Date(v).toLocaleTimeString(I18n.locale, { hour: "2-digit", minute: "2-digit", hour12: false });

  /** [{x, y}] sorted by x -> same list with a {x, y: null} break wherever a step is > 3 x the usual (median) step,
   *  so Chart.js (spanGaps: false) leaves a hole instead of a straight line across hours without data. */
  function breakGaps(pts) {
    if (!pts || pts.length < 3) return pts || [];
    const steps = [];
    for (let i = 1; i < pts.length; i++) steps.push(pts[i].x - pts[i - 1].x);
    const step = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
    if (!step) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (steps[i - 1] > 3 * step) out.push({ x: pts[i - 1].x + step, y: null });
      out.push(pts[i]);
    }
    return out;
  }

  function hexAlpha(hex, a) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
    return `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;
  }

  /** Single-series chart (line, area_chart, bar_chart, or compact spark). */
  function lineChart(canvas, digits, unit, kind = "chart", opts = {}) {
    if (!canvas || !window.Chart) return null;
    const custom = opts.color && opts.color !== "accent" && COLORS[opts.color]?.hex;
    const series = custom || css("--series-1") || "#257de0";
    const grid = css("--grid") || "#e2e6ea";
    const isBar = kind === "bar_chart", isArea = kind === "area_chart" || kind === "spark", isSpark = kind === "spark";
    const fillBg = isArea ? hexAlpha(series, isSpark ? 0.16 : 0.18) : series;
    const ds = {
      data: [], borderColor: series, backgroundColor: isBar ? series : fillBg,
      fill: isArea, borderWidth: isBar ? 0 : (isSpark ? 1.8 : 2),
      pointRadius: 0, pointHoverRadius: isSpark ? 3 : 4, tension: 0.25, spanGaps: false,
    };
    if (custom) ds._customColor = custom;
    return new Chart(canvas, {
      type: isBar ? "bar" : "line",
      data: { datasets: [ds] },
      options: {
        animation: false, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: "nearest", axis: "x", intersect: false },
        scales: isSpark
          ? { x: { type: "linear", display: false }, y: { display: false, grace: "8%" } }
          : {
              x: { type: "linear", grid: { color: grid }, ticks: { maxTicksLimit: 4, callback: timeTick } },
              y: { grid: { color: grid }, ticks: { maxTicksLimit: 4 }, grace: "5%" },
            },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString(I18n.locale, { hour12: false }) : "",
            label: (item) => ` ${fmt(item.parsed.y, digits || 0)} ${unit || ""}`,
          } },
        },
      },
    });
  }

  /** Multi-series comparison chart for comparing 2-6 tags on one card. */
  function multiChart(canvas, defs, kind = "chart") {
    if (!canvas || !window.Chart) return null;
    const grid = css("--grid") || "#e2e6ea";
    const isBar = kind === "bar_chart", isArea = kind === "area_chart";
    const datasets = (defs || []).map((d, i) => {
      const col = SERIES_COLORS[i % SERIES_COLORS.length];
      return {
        label: d.label || d.key,
        data: [],
        borderColor: col,
        backgroundColor: isBar ? col : (isArea ? hexAlpha(col, 0.14) : col),
        fill: isArea,
        borderWidth: isBar ? 0 : 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.2,
        spanGaps: false,
        _customColor: col,
        _digits: d.digits || 0,
        _unit: d.unit || "",
      };
    });
    return new Chart(canvas, {
      type: isBar ? "bar" : "line",
      data: { datasets },
      options: {
        animation: false, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: "index", axis: "x", intersect: false },
        scales: {
          x: { type: "linear", grid: { color: grid }, ticks: { maxTicksLimit: 5, callback: timeTick } },
          y: { grid: { color: grid }, ticks: { maxTicksLimit: 4 }, grace: "5%" },
        },
        plugins: {
          legend: { display: true, position: "top", labels: { boxWidth: 10, boxHeight: 10, padding: 8, font: { size: 11 } } },
          tooltip: { callbacks: {
            title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString(I18n.locale, { hour12: false }) : "",
            label: (item) => ` ${item.dataset.label}: ${fmt(item.parsed.y, item.dataset._digits || 0)} ${item.dataset._unit || ""}`,
          } },
        },
      },
    });
  }

  /** Recolour every Chart.js chart after a theme change (preserves explicit custom/multi-series colors). */
  function retheme() {
    if (!window.Chart) return;
    const series = css("--series-1"), grid = css("--grid"), ink = css("--text-secondary");
    Chart.defaults.color = ink;
    Object.values(Chart.instances || {}).forEach((ch) => {
      ch.data.datasets.forEach((d) => {
        if (d._customColor) return;
        if (d.label === "limit") d.borderColor = ink;
        else if (d.label === "max") d.backgroundColor = hexAlpha(series, 0.18);
        else if (d.label !== "min") { d.borderColor = series; d.backgroundColor = d.fill ? hexAlpha(series, 0.18) : series; }
      });
      Object.values(ch.options.scales || {}).forEach((s) => {
        if (s.grid) s.grid.color = grid;
        if (s.ticks) s.ticks.color = ink;
      });
      ch.update("none");
    });
  }

  /** Unified Namespace path (Contract v2 §6): machines.uns_path, or built from site/area/line; null before the migration. */
  const UNS_DEFAULT = { site: "ssru", area: "lab", line: "line1" };
  function uns(m) {
    if (!m) return null;
    if (m.uns_path) return m.uns_path;
    if (!("site" in m)) return null;
    return [m.site || UNS_DEFAULT.site, m.area || UNS_DEFAULT.area, m.line || UNS_DEFAULT.line, m.machine_id].join("/");
  }

  return {
    esc, css, num, fmt, uns, UNS_DEFAULT, STATUS, STATUS_TH, COLORS, SERIES_COLORS, ICONS, VIEWS, BOOL_VIEWS, SYMBOLS, switchSvg,
    colorOf, hexOf, iconSvg, valuesOf, tagState, colorForState, valueText, parseStateMap,
    ringHtml, badgeHtml, towerLight, valLen, fracOf, sampleChart,
    tagInner, updateChartHead, lineChart, multiChart, breakGaps, retheme, timeTick,
  };
})();
