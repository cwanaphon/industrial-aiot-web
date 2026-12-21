/* Overview (#machine/overview, ISA-101 L2): value readouts of the board with analog range bars, PLC alarm line.
 * KPI + charts: app.js (only with production tags) · commands: control.js (PLC), nodecontrol.js (ESP32).
 * Readouts = enabled numeric tags shown on screen (not hidden, not status/alarm/mode, not setpoints: those are on the
 * faceplate). Range bar: tag min/max, warning limits = tag alarm_low/high (or the machine hard limits for the
 * current / temperature / cycle roles), grey band = range between the limits.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const { esc, fmt, num } = W;
  const M = { sb: null, machine: null, tags: [], row: null, alarmNames: null };
  const SKIP_ROLES = new Set(["status", "alarm_code", "remote_mode"]);
  const MACHINE_LIMIT = { motor_current_a: "current_limit_a", motor_temp_c: "temp_limit_c", cycle_time_ms: "cycle_limit_ms" };

  window.addEventListener("plc:context", async (e) => {
    Object.assign(M, { sb: e.detail.sb, machine: e.detail.machine, row: null });
    if (!M.alarmNames) {
      const { data } = await M.sb.from("alarm_catalog").select("alarm_code, alarm_name_th");
      M.alarmNames = Object.fromEntries((data || []).map((a) => [a.alarm_code, a.alarm_name_th]));
    }
    render();
  });
  window.addEventListener("plc:empty", () => {
    Object.assign(M, { machine: null, tags: [], row: null });
    if ($("mv-readouts")) $("mv-readouts").innerHTML = "";
    if ($("mv-model")) $("mv-model").textContent = "";
    if ($("mv-alarm")) { $("mv-alarm").hidden = true; $("mv-alarm").innerHTML = ""; }
    if ($("mv-age")) $("mv-age").textContent = "-";
  });
  window.addEventListener("plc:tags", (e) => { M.tags = e.detail || []; render(); });
  window.addEventListener("plc:row", (e) => { M.row = e.detail; update(); });
  window.addEventListener("plc:logout", () => { M.sb = null; M.alarmNames = null; });
  setInterval(() => { if (window.__plcPage === "overview") renderAge(); }, 1000);
  setInterval(() => { if (window.__plcPage === "overview") update(); }, 5000);     // marks values stale when data stops

  const direct = () => M.machine?.protocol === "direct";
  /** numbers; of an ESP32 its on/off inputs too (the bits of a PLC are on the page #machine/io, the outputs beside the values) */
  const shown = () => M.tags.filter((t) => t.enabled && t.display !== "hidden" && !SKIP_ROLES.has(t.role) && !t.writable
    && (t.data_type !== "bool" || (direct() && t.io_type !== "output")));

  /** limits of one tag: {min, max, lo, hi} (null = none) */
  function limits(t) {
    const lim = MACHINE_LIMIT[t.role] ? num(M.machine?.[MACHINE_LIMIT[t.role]]) : null;
    const hi = num(t.alarm_high) ?? lim;
    const lo = num(t.alarm_low);
    const min = num(t.min_value) ?? (hi !== null || lo !== null ? 0 : null);
    let max = num(t.max_value);
    if (max === null && hi !== null) max = hi * 1.25;
    return { min, max, lo, hi };
  }

  function render() {
    const box = $("mv-readouts");
    if (!box || !M.machine) return;
    const list = shown();
    $("mv-model").textContent = M.machine.plc_model || "";
    if (!list.length) { box.innerHTML = direct() ? $t`<div class="ds-empty">ยังไม่มีค่าจากบอร์ด · <a href="#pins">ตั้งขา</a></div>` : $t`<div class="ds-empty">ยังไม่มีขาที่แสดงผล · <a href="#devices">แท็ก</a></div>`; return; }
    box.innerHTML = list.map((t) => `
      <div class="ds-readout" data-tag="${esc(t.tag_key)}">
        <div class="ds-label">${esc(t.name_th)} <code>${esc(t.device || "")}</code><span class="ds-rd-prio"></span></div>
        <div class="ds-v"><span class="ds-rd-v">-</span> <small>${esc(t.unit || "")}</small></div>
        <div class="ds-rd-range"></div>
        <div class="ds-hint ds-rd-note"></div>
      </div>`).join("");
    update();
  }

  function update() {
    if (!M.machine) return;
    const v = W.valuesOf(M.row, M.tags);
    const stale = !M.row || Date.now() - new Date(M.row.recorded_at).getTime() > 15000;
    document.querySelectorAll("#mv-readouts [data-tag]").forEach((el) => {
      const t = M.tags.find((x) => x.tag_key === el.dataset.tag);
      if (!t) return;
      const val = v[t.tag_key];
      const L = limits(t);
      const st = val === undefined ? "none" : L.hi !== null && val >= L.hi ? "high" : L.lo !== null && val <= L.lo ? "low" : "ok";
      el.querySelector(".ds-rd-v").textContent = W.valueText(t, val);
      if (t.data_type === "bool") { el.classList.toggle("is-stale", !!M.row && stale); return; }
      el.classList.toggle("is-stale", !!M.row && stale);
      if (st === "high" || st === "low") el.dataset.alarm = "2"; else delete el.dataset.alarm;
      el.querySelector(".ds-rd-prio").innerHTML = st === "high" || st === "low" ? DS.prio(2) : "";
      const note = el.querySelector(".ds-rd-note");
      note.textContent = st === "high" ? $t`เกินเกณฑ์ ${fmt(L.hi, t.decimals || 0)} ${t.unit || ""}` : st === "low" ? $t`ต่ำกว่าเกณฑ์ ${fmt(L.lo, t.decimals || 0)} ${t.unit || ""}`
        : [L.lo !== null ? $t`เตือน ≤ ${fmt(L.lo, t.decimals || 0)}` : "", L.hi !== null ? $t`เตือน ≥ ${fmt(L.hi, t.decimals || 0)}` : ""].filter(Boolean).join(" · ");
      const rg = el.querySelector(".ds-rd-range");
      if (L.min !== null && L.max !== null && L.max > L.min) {
        DS.range(rg, { min: L.min, max: Math.round(L.max * 100) / 100, lo: L.lo, hi: L.hi,
          normalLo: L.lo ?? (L.hi !== null ? L.min : null), normalHi: L.hi ?? (L.lo !== null ? L.max : null), value: val ?? null });
      } else rg.innerHTML = "";
    });
    const box = $("mv-alarm");
    const code = M.row ? Number(M.row.alarm_code) : 0;
    box.hidden = !code;
    if (code) box.innerHTML = $t`<div class="ds-msg ds-plc-alarm">${DS.prio(1)} <span>PLC แจ้ง Alarm <b class="ds-num">${code}</b>: ${esc(M.alarmNames?.[code] || $t("ไม่ทราบรหัส"))} · ดูและรับทราบที่ <a href="#alarms">หน้า Alarm</a></span></div>`;
    renderAge();
  }

  function renderAge() {
    const el = $("mv-age");
    if (!el) return;
    if (!M.row) { el.textContent = $t("ยังไม่มีข้อมูล"); return; }
    const s = Math.max(0, Math.round((Date.now() - new Date(M.row.recorded_at).getTime()) / 1000));
    const src = String(M.row.source || "").toUpperCase() + (M.row.is_buffered ? $t(" (ย้อนหลัง)") : "");
    el.textContent = $t`${src} · อัปเดต ${s < 60 ? $t`${s} วินาทีที่แล้ว` : new Date(M.row.recorded_at).toLocaleString(I18n.locale, { hour12: false })}`;
    el.classList.toggle("is-stale", s > 15);
    el.title = s > 15 ? $t("ไม่มีข้อมูลใหม่เกิน 15 วินาที — ตรวจ Gateway / อินเทอร์เน็ต") : "";
  }
})();
