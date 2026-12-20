/* Platform v3 phase 2: ระบบ › ตั้งค่าโปรเจกต์ (#projset)
 *   tables project_settings / project_shifts / project_holidays (read: members), RPC save_project_settings (project admin).
 *   OEE counts only time inside the shifts when the project has an enabled shift; energy cost uses the project's rate
 *   unless the machine has its own. The database decides every permission; the form is only disabled for other roles.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = window.PlcW;
  const DAYS = [$t("จ"), $t("อ"), $t("พ"), $t("พฤ"), $t("ศ"), $t("ส"), $t("อา")];      // ISO 1 = Monday
  const DAYS_FULL = [$t("จันทร์"), $t("อังคาร"), $t("พุธ"), $t("พฤหัสบดี"), $t("ศุกร์"), $t("เสาร์"), $t("อาทิตย์")];
  const S = { sb: null, project: null, loadId: 0 };

  const hhmm = (t) => String(t || "").slice(0, 5);
  const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  /** Length of a shift in hours; an end at or before the start is on the next day. */
  function shiftHours(start, end) {
    if (!/^\d\d:\d\d$/.test(start) || !/^\d\d:\d\d$/.test(end)) return null;
    const d = minutesOf(end) - minutesOf(start);
    return (d <= 0 ? d + 1440 : d) / 60;
  }

  // ---------------- rows ----------------
  function shiftRow(s = { name: "", days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00", enabled: true }) {
    const tr = document.createElement("tr");
    tr.innerHTML = $t`
      <td><input class="ds-input" data-f="name" maxlength="40" aria-label="ชื่อกะ" value="${esc(s.name)}"></td>
      <td><div class="ds-days">${DAYS.map((d, i) => `<label title="${DAYS_FULL[i]}"><input type="checkbox" data-day="${i + 1}" aria-label="${DAYS_FULL[i]}"${s.days.includes(i + 1) ? " checked" : ""}><span>${d}</span></label>`).join("")}</div></td>
      <td><input class="ds-input num" data-f="start" type="time" aria-label="เวลาเริ่มกะ" value="${esc(s.start)}"></td>
      <td><input class="ds-input num" data-f="end" type="time" aria-label="เวลาจบกะ" value="${esc(s.end)}"></td>
      <td class="num" data-hours></td>
      <td><input type="checkbox" data-f="enabled" aria-label="ใช้กะนี้"${s.enabled ? " checked" : ""}></td>
      <td class="ds-row-actions"><button class="ds-btn sm ghost" type="button" data-del>ลบ</button></td>`;
    showHours(tr);
    return tr;
  }
  function showHours(tr) {
    const s = tr.querySelector('[data-f="start"]').value, e = tr.querySelector('[data-f="end"]').value;
    const h = shiftHours(s, e);
    tr.querySelector("[data-hours]").textContent = h === null ? "-" : $t`${h.toLocaleString(I18n.locale, { maximumFractionDigits: 2 })} ชม.${e <= s ? $t(" (ข้ามวัน)") : ""}`;
  }
  function holidayRow(h = { day: "", name: "" }) {
    const tr = document.createElement("tr");
    tr.innerHTML = $t`
      <td><input class="ds-input num" data-f="day" type="date" aria-label="วันที่หยุด" value="${esc(h.day)}"></td>
      <td><input class="ds-input" data-f="name" maxlength="80" aria-label="ชื่อวันหยุด" value="${esc(h.name)}"></td>
      <td class="ds-row-actions"><button class="ds-btn sm ghost" type="button" data-del>ลบ</button></td>`;
    return tr;
  }
  const shiftBody = () => $("ps-shifts").tBodies[0], holBody = () => $("ps-holidays").tBodies[0];
  function emptyNotes() {
    $("ps-shift-empty").hidden = shiftBody().rows.length > 0;
    $("ps-hol-empty").hidden = holBody().rows.length > 0;
  }
  $("ps-shift-add").addEventListener("click", () => { const r = shiftRow(); shiftBody().append(r); emptyNotes(); r.querySelector("input").focus(); });
  $("ps-hol-add").addEventListener("click", () => { const r = holidayRow(); holBody().append(r); emptyNotes(); r.querySelector("input").focus(); });
  $("ps-form").addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (b) { b.closest("tr").remove(); emptyNotes(); } });
  $("ps-shifts").addEventListener("input", (e) => { if (e.target.type === "time") showHours(e.target.closest("tr")); });

  // ---------------- load ----------------
  async function show() {
    const pid = window.Project?.id;
    const block = (text) => { $("ps-note").hidden = !text; $("ps-note").textContent = text || ""; $("ps-form").hidden = !!text; };
    if (!S.sb || !pid) { block($t("ยังไม่ได้เลือกโปรเจกต์")); return; }
    const id = ++S.loadId;
    const [p, s, sh, h] = await Promise.all([
      S.sb.from("projects").select("name, timezone").eq("id", pid).maybeSingle(),
      S.sb.from("project_settings").select("*").eq("project_id", pid).maybeSingle(),
      S.sb.from("project_shifts").select("*").eq("project_id", pid).order("id"),
      S.sb.from("project_holidays").select("day, name").eq("project_id", pid).order("day"),
    ]);
    if (id !== S.loadId) return;                              // the project was switched meanwhile
    const error = p.error || s.error || sh.error || h.error;
    if (error || !p.data || !s.data) {
      S.project = null;
      block($t("อ่านการตั้งค่าโปรเจกต์ไม่ได้: ") + (error?.message || $t("ไม่พบข้อมูล")) + $t(" (ฐานข้อมูลต้องมี migration 20261218130000)"));
      return;
    }
    block("");
    S.project = pid;
    const f = $("ps-form").elements;
    f.name.value = p.data.name;
    if (![...f.timezone.options].some((o) => o.value === p.data.timezone)) f.timezone.add(new Option(p.data.timezone, p.data.timezone));
    f.timezone.value = p.data.timezone;
    f.electricity_rate_thb.value = s.data.electricity_rate_thb;
    f.emission_factor.value = s.data.emission_factor;
    f.raw_retention_days.value = s.data.raw_retention_days ?? "";
    f.rollup_retention_days.value = s.data.rollup_retention_days ?? "";
    f.ai_enabled.checked = s.data.ai_enabled;
    shiftBody().replaceChildren(...sh.data.map((x) => shiftRow({ name: x.name, days: x.days, start: hhmm(x.start_time), end: hhmm(x.end_time), enabled: x.enabled })));
    holBody().replaceChildren(...h.data.map(holidayRow));
    emptyNotes();
    const admin = window.Project.role === "admin";
    $("ps-fields").disabled = !admin;
    $("ps-save").hidden = !admin;
    $("ps-readonly").hidden = admin;
  }

  // ---------------- save ----------------
  /** Form -> RPC arguments, or {error, el}. */
  function collect() {
    const f = $("ps-form").elements;
    const number = (el, label, min, max, { int = false, optional = false } = {}) => {
      const text = el.value.trim();
      if (!text && optional && !el.validity.badInput) return null;
      const v = Number(text);
      if (!text || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) throw { error: $t`${label} ต้องอยู่ระหว่าง ${min}–${max}${int ? $t(" (จำนวนเต็ม)") : ""}`, el };
      return v;
    };
    try {
      const name = f.name.value.trim();
      if (!name) throw { error: $t("ต้องมีชื่อโปรเจกต์"), el: f.name };
      const settings = {
        name, timezone: f.timezone.value, ai_enabled: f.ai_enabled.checked,
        electricity_rate_thb: number(f.electricity_rate_thb, $t("ค่าไฟ"), 0, 1000),
        emission_factor: number(f.emission_factor, "EF", 0, 10),
        raw_retention_days: number(f.raw_retention_days, $t("ข้อมูลดิบ"), 1, 31, { int: true, optional: true }),
        rollup_retention_days: number(f.rollup_retention_days, $t("ข้อมูลสรุป"), 1, 3650, { int: true, optional: true }),
      };
      const shifts = [...shiftBody().rows].map((tr) => {
        const q = (k) => tr.querySelector(`[data-f="${k}"]`);
        const s = { name: q("name").value.trim(), start: q("start").value, end: q("end").value, enabled: q("enabled").checked,
          days: [...tr.querySelectorAll("[data-day]:checked")].map((c) => Number(c.dataset.day)) };
        if (!s.name) throw { error: $t("ทุกกะต้องมีชื่อ"), el: q("name") };
        if (!s.days.length) throw { error: $t`${s.name}: เลือกวันอย่างน้อย 1 วัน`, el: tr.querySelector("[data-day]") };
        if (shiftHours(s.start, s.end) === null) throw { error: $t`${s.name}: ใส่เวลาเริ่มและจบ`, el: s.start ? q("end") : q("start") };
        return s;
      });
      const seen = new Set();
      const holidays = [...holBody().rows].map((tr) => {
        const el = tr.querySelector('[data-f="day"]');
        if (!el.value) throw { error: $t("ใส่วันที่ของวันหยุดให้ครบ"), el };
        if (seen.has(el.value)) throw { error: $t`วันหยุด ${el.value} ซ้ำกัน`, el };
        seen.add(el.value);
        return { day: el.value, name: tr.querySelector('[data-f="name"]').value.trim() };
      });
      return { settings, shifts, holidays };
    } catch (x) {
      if (x?.error) return x;
      throw x;
    }
  }

  $("ps-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pid = S.project;
    if (!pid || pid !== window.Project?.id) return;
    const v = collect();
    if (v.error) { DS.toast(v.error, "error", 6000); v.el?.focus(); return; }
    $("ps-save").disabled = true;
    const { error } = await S.sb.rpc("save_project_settings", { p_project: pid, p_settings: v.settings, p_shifts: v.shifts, p_holidays: v.holidays });
    $("ps-save").disabled = false;
    if (error) { DS.toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    DS.toast($t("บันทึกการตั้งค่าโปรเจกต์แล้ว"), "ok");
    await window.Project.load(S.sb);                          // the name in the header may have changed
    window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));   // reloads OEE / cost; also reloads this page
  });

  // ---------------- shell ----------------
  const onContext = (e) => {
    S.sb = e.detail.sb;
    $("nav-projset").hidden = !window.Project?.id;
    if (window.__plcPage === "projset") show();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "projset") show(); });
  window.addEventListener("plc:logout", () => { S.sb = null; S.project = null; S.loadId++; });

  /** Add holidays to the form (not saved until the admin presses บันทึก); skips days already listed.
   *  Used by add-ons such as the Google Calendar import of Antigravity (web/ag_*.js). Returns the number added. */
  function addHolidays(list) {
    const have = new Set([...holBody().rows].map((tr) => tr.querySelector("input[type=date]")?.value).filter(Boolean));
    let n = 0;
    for (const h of list || []) {
      if (!h || !/^\d{4}-\d{2}-\d{2}$/.test(h.day) || have.has(h.day)) continue;
      holBody().append(holidayRow({ day: h.day, name: String(h.name || "").slice(0, 80) }));
      have.add(h.day); n++;
    }
    emptyNotes();
    return n;
  }
  window.ProjSettings = { shiftHours, collect, addHolidays };
})();
