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

  /** All tag visualization styles across industries. */
  const VIEWS = [
    ["number",     $t("ตัวเลขใหญ่")],
    ["spark",      $t("ตัวเลข + กราฟจิ๋ว")],
    ["gauge",      $t("เกจครึ่งวง")],
    ["ring",       $t("เกจวงแหวน")],
    ["dial",       $t("หน้าปัดเข็ม 270°")],
    ["bar",        $t("แถบแนวนอน")],
    ["vbar",       $t("แท่งระดับแนวดิ่ง")],
    ["tank",       $t("ถังระดับ")],
    ["thermo",     $t("เทอร์โมมิเตอร์")],
    ["lamp",       $t("หลอดไฟสถานะ")],
    ["badge",      $t("ป้ายสถานะข้อความ")],
    ["chart",      $t("กราฟเส้น")],
    ["area_chart", $t("กราฟพื้นที่")],
    ["bar_chart",  $t("กราฟแท่ง")],
  ];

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

  function gaugeSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    const a = Math.PI * (1 - f);
    const x = 60 + 48 * Math.cos(a), y = 60 - 48 * Math.sin(a);
    const col = colorForState(tagState(t, v, opts), opts.color);
    const hi = num(opts.crit_high) ?? num(t.alarm_high);
    let tick = "";
    if (hi !== null && max > min && hi > min && hi < max) {
      const ah = Math.PI * (1 - (hi - min) / (max - min));
      tick = `<line x1="${60 + 40 * Math.cos(ah)}" y1="${60 - 40 * Math.sin(ah)}" x2="${60 + 56 * Math.cos(ah)}" y2="${60 - 56 * Math.sin(ah)}" stroke="var(--text-secondary)" stroke-width="2"/>`;
    }
    return `<svg viewBox="0 0 120 70" class="gauge" role="img" aria-label="${esc(t.name_th)} ${valueText(t, v, opts)} ${esc(t.unit)}">
      <path d="M12 60 A48 48 0 0 1 108 60" fill="none" stroke="var(--grid)" stroke-width="9" stroke-linecap="round"/>
      ${f > 0 ? `<path d="M12 60 A48 48 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round"/>` : ""}
      ${tick}
      <text x="12" y="69" class="g-min">${fmt(min, 0)}</text><text x="108" y="69" text-anchor="end" class="g-min">${fmt(max, 0)}</text>
    </svg>`;
  }

  /** Modern Web Guidance native <progress> ring using conic-gradient + mask fallback. */
  function ringHtml(t, v, opts = {}) {
    const { pct } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color);
    const vt = `${valueText(t, v, opts)}${t.unit ? " " + t.unit : ""}`;
    return `<div class="w-ring-wrap">
      <progress class="w-ring" value="${pct}" max="100" aria-label="${esc(t.name_th)}" aria-valuetext="${esc(vt)}" style="--value:${pct};--fill-color:${col}"></progress>
      <div class="w-ring-center" aria-hidden="true"><strong>${valueText(t, v, opts)}</strong><span>${esc(t.unit || "%")}</span></div>
    </div>`;
  }

  /** Industrial 270-degree dial / speedometer with colored threshold zones and rotating needle. */
  function dialSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color);
    const cx = 70, cy = 58, r = 44;
    const polar = (deg, rad) => {
      const a = (deg - 90) * Math.PI / 180;
      return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    };
    const arc = (d0, d1, rad) => {
      const [x0, y0] = polar(d0, rad), [x1, y1] = polar(d1, rad);
      const large = Math.abs(d1 - d0) > 180 ? 1 : 0;
      return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${rad} ${rad} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    };
    const valDeg = -135 + f * 270;
    let ticks = "";
    for (let i = 0; i <= 10; i++) {
      const d = -135 + i * 27;
      const [x0, y0] = polar(d, i % 2 === 0 ? r - 8 : r - 5);
      const [x1, y1] = polar(d, r - 2);
      ticks += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="${i % 2 === 0 ? 1.4 : 0.9}" opacity="${i % 2 === 0 ? 0.7 : 0.4}"/>`;
    }
    let zones = "";
    const wHi = num(opts.warn_high), cHi = num(opts.crit_high) ?? num(t.alarm_high);
    if (max > min) {
      if (wHi !== null && wHi > min && wHi < max) {
        const dW = -135 + Math.min(1, Math.max(0, (wHi - min) / (max - min))) * 270;
        const dEnd = cHi !== null && cHi > wHi && cHi < max ? -135 + ((cHi - min) / (max - min)) * 270 : 135;
        zones += `<path d="${arc(dW, dEnd, r + 4)}" fill="none" stroke="var(--warning)" stroke-width="3" opacity="0.85"/>`;
      }
      if (cHi !== null && cHi > min && cHi < max) {
        const dC = -135 + Math.min(1, Math.max(0, (cHi - min) / (max - min))) * 270;
        zones += `<path d="${arc(dC, 135, r + 4)}" fill="none" stroke="var(--critical)" stroke-width="3" opacity="0.9"/>`;
      }
    }
    const [nx, ny] = polar(valDeg, r - 11);
    const [tx, ty] = polar(valDeg + 180, 9);
    return `<svg viewBox="0 0 140 114" class="w-dial" role="img" aria-label="${esc(t.name_th)} ${valueText(t, v, opts)} ${esc(t.unit)}">
      <path d="${arc(-135, 135, r)}" fill="none" stroke="var(--grid)" stroke-width="7.5" stroke-linecap="round"/>
      ${f > 0.005 ? `<path d="${arc(-135, valDeg, r)}" fill="none" stroke="${col}" stroke-width="7.5" stroke-linecap="round"/>` : ""}
      ${zones}${ticks}
      <line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="var(--text-primary)" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="4.5" fill="${col}" stroke="var(--surface)" stroke-width="1.5"/>
      <text x="${cx}" y="89" text-anchor="middle" class="w-dial-val">${valueText(t, v, opts)}</text>
      <text x="${cx}" y="102" text-anchor="middle" class="w-dial-unit">${esc(t.unit || "")}</text>
      <text x="16" y="108" class="g-min">${fmt(min, 0)}</text>
      <text x="124" y="108" text-anchor="end" class="g-min">${fmt(max, 0)}</text>
    </svg>`;
  }

  function barSvg(t, v, opts = {}) {
    const { min, max, pct } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color);
    return `<div class="w-bar" role="meter" aria-valuenow="${v ?? 0}" aria-valuemin="${min}" aria-valuemax="${max}" aria-label="${esc(t.name_th)}">
      <div class="w-bar-track"><div class="w-bar-fill" style="width:${pct}%;background:${col}"></div></div>
      <div class="w-bar-scale"><span>${fmt(min, 0)}</span><span>${pct}%</span><span>${fmt(max, 0)} ${esc(t.unit || "")}</span></div>
    </div>`;
  }

  /** Vertical bar / column meter (silo, UPS load, audio/signal level, water depth). */
  function vbarHtml(t, v, opts = {}) {
    const { min, max, pct } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color);
    return `<div class="w-vbar-wrap" role="meter" aria-valuenow="${v ?? 0}" aria-valuemin="${min}" aria-valuemax="${max}" aria-label="${esc(t.name_th)}">
      <div class="w-vbar-col"><div class="w-vbar-fill" style="height:${pct}%;background:${col}"></div></div>
      <div class="w-vbar-ticks"><span>${fmt(max, 0)}</span><span>${fmt((min + max) / 2, 0)}</span><span>${fmt(min, 0)}</span></div>
      <div class="w-vbar-info"><div class="w-val sm">${valueText(t, v, opts)} <small>${esc(t.unit || "")}</small></div><span class="ds-hint">${pct}%</span>${warnHtml(t, v, opts)}</div>
    </div>`;
  }

  function tankSvg(t, v, opts = {}) {
    const { min, max, f, pct } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color);
    const fillH = Math.round(f * 76), fillY = 86 - fillH;
    const cid = `tk-${esc(opts.chartId || t.tag_key || "x").replace(/[^a-zA-Z0-9_-]/g, "")}`;
    return `<svg viewBox="0 0 96 100" class="w-tank" role="img" aria-label="${esc(t.name_th)} ${pct}%">
      <rect x="20" y="10" width="52" height="76" rx="8" fill="var(--surface-2)" stroke="var(--border)" stroke-width="2.5"/>
      <clipPath id="${cid}"><rect x="21.5" y="11.5" width="49" height="73" rx="6.5"/></clipPath>
      <rect x="21.5" y="${fillY}" width="49" height="${fillH + 2}" fill="${col}" fill-opacity="0.72" clip-path="url(#${cid})"/>
      ${f > 0.04 && f < 0.98 ? `<line x1="21.5" y1="${fillY}" x2="70.5" y2="${fillY}" stroke="${col}" stroke-width="2" clip-path="url(#${cid})"/>` : ""}
      <line x1="74" y1="14" x2="80" y2="14" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="74" y1="48" x2="79" y2="48" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="74" y1="84" x2="80" y2="84" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <text x="46" y="54" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text-primary)">${pct}%</text>
      <text x="46" y="98" text-anchor="middle" font-size="9" fill="var(--text-secondary)">${fmt(min, 0)}–${fmt(max, 0)} ${esc(t.unit || "")}</text>
    </svg>`;
  }

  /** Industrial thermometer for cold room, HVAC, oven, boiler, greenhouse, server rack. */
  function thermoSvg(t, v, opts = {}) {
    const { min, max, f } = fracOf(t, v);
    const col = colorForState(tagState(t, v, opts), opts.color || "red");
    const tubeH = 54, fillH = Math.max(4, Math.round(f * tubeH)), fillY = 66 - fillH;
    return `<svg viewBox="0 0 64 100" class="w-thermo" role="img" aria-label="${esc(t.name_th)} ${valueText(t, v, opts)} ${esc(t.unit)}">
      <rect x="22" y="8" width="14" height="62" rx="7" fill="var(--surface-2)" stroke="var(--border)" stroke-width="2"/>
      <circle cx="29" cy="79" r="14" fill="var(--surface-2)" stroke="var(--border)" stroke-width="2"/>
      <rect x="25" y="${fillY}" width="8" height="${76 - fillY}" rx="4" fill="${col}"/>
      <circle cx="29" cy="79" r="10.5" fill="${col}"/>
      <line x1="39" y1="14" x2="46" y2="14" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="39" y1="40" x2="44" y2="40" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="39" y1="64" x2="46" y2="64" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <text x="48" y="17" font-size="8.5" fill="var(--text-secondary)" class="g-min">${fmt(max, 0)}</text>
      <text x="48" y="67" font-size="8.5" fill="var(--text-secondary)" class="g-min">${fmt(min, 0)}</text>
    </svg>`;
  }

  /** State badge card (custom ON/OFF text or numeric value -> label mapping). */
  function badgeHtml(t, v, opts = {}) {
    const st = tagState(t, v, opts);
    const isBool = t.data_type === "bool";
    const on = v === true || v === 1 || v === "1";
    const txt = valueText(t, v, opts);
    const col = st === "high" || st === "low" ? "var(--critical)"
      : st === "warn_high" || st === "warn_low" ? "var(--warning)"
      : isBool ? (on ? colorOf(opts.color || "green") : "var(--text-secondary)")
      : colorOf(opts.color);
    const cls = st === "high" || st === "low" ? "crit" : st === "warn_high" || st === "warn_low" ? "warn" : isBool ? (on ? "on" : "off") : "ok";
    return `<div class="w-state-badge ${cls}" style="--badge-col:${col}"><i aria-hidden="true"></i><strong>${esc(txt)}</strong>${!isBool && t.unit && !opts.state_map && t.role !== "status" ? `<small>${esc(t.unit)}</small>` : ""}</div>`;
  }

  /** Inner HTML of one tag widget.
   *  view: number | spark | gauge | ring | dial | bar | vbar | tank | thermo | lamp | badge | chart | bar_chart | area_chart. */
  function tagInner(t, v, view, title, chartId, opts = {}) {
    view = view || t.display || "number";
    const o = { ...opts, chartId };
    const st = tagState(t, v, o);
    const col = colorForState(st, o.color);
    const devCode = t.device ? `<code>${esc(t.device)}</code>` : "";
    const ico = o.icon ? `<span class="w-head-ico" style="color:${col}">${iconSvg(o.icon)}</span>` : "";
    const head = `<div class="w-head"><span class="w-head-t">${ico}${esc(title || t.name_th)}</span>${devCode}</div>`;
    const val = `${valueText(t, v, o)} <small>${esc(t.unit || "")}</small>`;
    const valStyle = o.color && o.color !== "accent" && st === "ok" ? ` style="color:${col}"` : "";

    if (view === "lamp") {
      const on = v === true || v === 1 || v === "1";
      const lampStyle = on && o.color && o.color !== "accent" ? ` style="background:${col};border-color:${col};box-shadow:0 0 12px ${col}"` : "";
      return `${head}<div class="w-lamp"><span class="lamp ${on ? "on" : "off"} ${(t.device || "").startsWith("X") ? "in" : ""}"${lampStyle} aria-hidden="true"></span><strong>${esc(valueText(t, v, o))}</strong></div>`;
    }
    if (view === "badge") return `${head}${badgeHtml(t, v, o)}${warnHtml(t, v, o)}`;
    if (view === "gauge") return `${head}${gaugeSvg(t, v, o)}<div class="w-val"${valStyle}>${val}</div>${warnHtml(t, v, o)}`;
    if (view === "ring") return `${head}${ringHtml(t, v, o)}${warnHtml(t, v, o)}`;
    if (view === "dial") return `${head}${dialSvg(t, v, o)}${warnHtml(t, v, o)}`;
    if (view === "bar") return `${head}<div class="w-val sm"${valStyle}>${val}</div>${barSvg(t, v, o)}${warnHtml(t, v, o)}`;
    if (view === "vbar") return `${head}${vbarHtml(t, v, o)}`;
    if (view === "tank") return `${head}<div class="w-tank-wrap">${tankSvg(t, v, o)}<div><div class="w-val sm"${valStyle}>${val}</div>${warnHtml(t, v, o)}</div></div>`;
    if (view === "thermo") return `${head}<div class="w-tank-wrap">${thermoSvg(t, v, o)}<div><div class="w-val sm"${valStyle}>${val}</div>${warnHtml(t, v, o)}</div></div>`;
    if (view === "spark") {
      return $t`${head}<div class="w-val"${valStyle}>${val}</div>${warnHtml(t, v, o)}<div class="w-chart w-spark"><canvas data-chart="${esc(chartId || t.tag_key)}" data-ctype="spark" aria-label="กราฟ ${esc(t.name_th)}"></canvas></div>`;
    }
    if (view === "chart" || view === "bar_chart" || view === "area_chart") {
      return $t`${head}<div class="w-val sm"${valStyle}>${val}</div>${warnHtml(t, v, o)}<div class="w-chart"><canvas data-chart="${esc(chartId || t.tag_key)}" data-ctype="${esc(view)}" aria-label="กราฟ ${esc(t.name_th)}"></canvas></div>`;
    }
    return `${head}<div class="w-val"${valStyle}>${val}</div>${warnHtml(t, v, o)}`;
  }

  /** Update only the value/warning of a chart or sparkline widget (keeps its canvas). */
  function updateChartHead(el, t, v, opts = {}) {
    const valEl = el.querySelector(".w-val");
    if (valEl) valEl.innerHTML = `${valueText(t, v, opts)} <small>${esc(t.unit || "")}</small>`;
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
    esc, css, num, fmt, uns, UNS_DEFAULT, STATUS, STATUS_TH, COLORS, SERIES_COLORS, ICONS, VIEWS,
    colorOf, hexOf, iconSvg, valuesOf, tagState, colorForState, valueText, parseStateMap,
    gaugeSvg, ringHtml, dialSvg, barSvg, vbarHtml, tankSvg, thermoSvg, badgeHtml,
    tagInner, updateChartHead, lineChart, multiChart, breakGaps, retheme, timeTick,
  };
})();
