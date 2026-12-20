/* Tag editor (#devices): list of PLC tags + right drawer to view / edit / add / delete one tag (engineer+).
 * Rules (shared with plc.js through window.PlcTags):
 *   device as in GX Works3 (X/Y octal, B/W hex, T/ST/C aliases resolved by data type) · bit device <-> BOOL ·
 *   unique key and role per machine · max > min · writable only inside the command area D1000–D1049 / M1100–M1131,
 *   and a writable setpoint (D) needs min/max (the range the faceplate allows) · Modbus machines: X/Y/M/D only.
 * One tag is saved at a time (plc_tags insert / update / delete, RLS: engineer+); plc.js reloads and fires plc:tags.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const T = window.PlcTags;
  const { esc, fmt } = W;
  const E = { sb: null, machine: null, tags: [], draft: null };
  const drawer = DS.drawer($("tag-drawer"));

  window.addEventListener("plc:context", (e) => { E.sb = e.detail.sb; E.machine = e.detail.machine; });
  window.addEventListener("plc:tags", (e) => { E.tags = e.detail || []; renderList(); });
  window.addEventListener("plc:role", () => { window.Role.apply($("tab-devices")); window.Role.apply($("tag-drawer")); });

  // ---------------- list ----------------
  const range = (t) => (t.min_value !== null && t.max_value !== null ? `${fmt(t.min_value, t.decimals || 0)}–${fmt(t.max_value, t.decimals || 0)}` : "-");
  const limits = (t) => [t.alarm_low !== null && t.alarm_low !== undefined ? `≤ ${fmt(t.alarm_low, t.decimals || 0)}` : "",
    t.alarm_high !== null && t.alarm_high !== undefined ? `≥ ${fmt(t.alarm_high, t.decimals || 0)}` : ""].filter(Boolean).join(" · ") || "-";
  /** the values of an ESP32 come from its pins (key and type are fixed there); those of a PLC have an address */
  const direct = () => E.machine?.protocol === "direct", nameOf = (t) => t.device || t.tag_key;
  function renderList() {
    $("tag-list").classList.toggle("is-direct", direct()); $("tag-add").hidden = direct();
    const body = $("tag-list").tBodies[0];
    const q = $("tg-q").value.trim().toLowerCase();
    const list = E.tags.filter((t) => !q || `${t.device} ${t.name_th} ${t.tag_key}`.toLowerCase().includes(q));
    $("tg-count").textContent = $t`${E.tags.length} ขา · ใช้งาน ${E.tags.filter((t) => t.enabled).length}`;
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="10"><div class="ds-empty">${E.tags.length ? $t("ไม่พบขาที่ค้นหา") : direct() ? $t`ยังไม่มีค่าจากบอร์ด · <a href="#pins">ตั้งขา</a>` : $t('ยังไม่มีขา กด "+ เพิ่มขา"')}</div></td></tr>`;
      return;
    }
    body.innerHTML = list.map((t) => $t`<tr data-id="${t.id}" class="${t.enabled ? "" : "is-off"}">
      <td><button class="ds-linkbtn mono" type="button" data-open="${t.id}" aria-label="เปิดขา ${esc(nameOf(t))} ${esc(t.name_th)}">${esc(nameOf(t))}</button></td>
      <td>${direct() ? `<button class="ds-linkbtn" type="button" data-open="${t.id}">${esc(t.name_th)}</button>` : esc(t.name_th)}</td><td class="mono">${esc(t.tag_key)}</td><td>${esc(t.data_type.toUpperCase())}</td>
      <td class="num">${range(t)} ${t.unit && range(t) !== "-" ? `<small class="ds-hint">${esc(t.unit)}</small>` : ""}</td>
      <td class="num">${limits(t)}</td><td>${esc(T.DISPLAYS[t.display] || t.display)}</td>
      <td>${t.role ? esc(T.ROLES[t.role] || t.role) : "-"}</td>
      <td>${t.writable ? $t("✓ สั่งได้") : "-"}</td><td>${t.enabled ? $t("ใช้") : $t("ปิด")}</td></tr>`).join("");
  }
  $("tg-q").addEventListener("input", renderList);
  $("tag-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-open]") || e.target.closest("tr[data-id]");
    if (!b) return;
    const id = Number(b.dataset.open || b.dataset.id);
    const t = E.tags.find((x) => x.id === id) || E.tags.find((x) => String(x.id) === (b.dataset.open || b.dataset.id));
    if (t) open({ ...t });
  });
  $("tag-add").addEventListener("click", () => {
    const maxSort = E.tags.reduce((m, t) => Math.max(m, Number(t.sort_order) || 0), 0);
    open({
      id: null, enabled: true, device: "", tag_key: "", name_th: "", io_type: "register", data_type: "uint16",
      scale: 1, value_offset: 0, unit: "", decimals: 0, display: "number", min_value: null, max_value: null,
      alarm_low: null, alarm_high: null, role: null, sort_order: maxSort + 10, writable: false,
    });
  });

  // ---------------- drawer ----------------
  const opts = (map, sel) => Object.entries(map).map(([v, l]) => `<option value="${esc(v)}" ${String(sel ?? "") === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  const val = (v) => (v === null || v === undefined ? "" : esc(v));
  function field(k, label, input, help = "") {
    return `<div class="ds-field" data-f="${k}"><label for="td-${k}">${label}</label>${input}
      ${help ? `<span class="ds-help" id="td-${k}-help">${help}</span>` : ""}<span class="ds-error" id="td-${k}-err"></span></div>`;
  }
  const inp = (k, type = "text", extra = "") => `<input id="td-${k}" name="${k}" class="ds-input${type === "number" ? " num" : ""}" type="${type}" value="${val(E.draft[k])}" ${extra}
    aria-describedby="td-${k}-help td-${k}-err">`;

  function renderFields() {
    const t = E.draft;
    const bool = t.data_type === "bool";
    const inArea = T.CMD_AREA_RE.test(t.device || "");
    $("td-fields").innerHTML = $t`
      <label class="ds-check"><input type="checkbox" name="enabled" ${t.enabled ? "checked" : ""}> ใช้ค่านี้</label>
      <div class="ds-form-grid">
        ${direct() ? "" : field("device", $t("อุปกรณ์ PLC *"), inp("device", "text", 'maxlength="7" autocomplete="off" style="font-family:var(--ds-mono)"'), $t("เช่น X0, Y10, M100, D200, T0, C5, SD203, W1F"))}
        ${direct() ? "" : field("data_type", $t("ชนิดข้อมูล"), `<select id="td-data_type" name="data_type" class="ds-select">${opts(Object.fromEntries(T.DATA_TYPES.map((d) => [d, d.toUpperCase()])), t.data_type)}</select>`, $t("บิต = BOOL · 32 บิตใช้ 2 เวิร์ด (เวิร์ดต่ำก่อน)"))}
        ${field("name_th", $t("ชื่อที่แสดง *"), inp("name_th", "text", 'maxlength="60"'))}
        ${direct() ? "" : field("tag_key", $t("คีย์ *"), inp("tag_key", "text", 'maxlength="40" style="font-family:var(--ds-mono)"'), $t("a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร · ใช้ใน AI / CSV / Trend"))}
        ${direct() ? "" : field("io_type", $t("ประเภทขา"), `<select id="td-io_type" name="io_type" class="ds-select">${opts(T.IO_TYPES, t.io_type)}</select>`)}
        ${field("display", $t("แสดงผล"), `<select id="td-display" name="display" class="ds-select">${opts(T.DISPLAYS, t.display)}</select>`)}
      </div>
      ${direct() ? "" : $t`<h3 class="ds-sub">ค่าทางวิศวกรรม = ค่าดิบ × คูณ + บวก</h3>`}
      <div class="ds-form-grid">
        ${direct() ? "" : field("scale", $t("คูณ"), inp("scale", "number", `step="any" ${bool ? "disabled" : ""}`))}
        ${direct() ? "" : field("value_offset", $t("บวก"), inp("value_offset", "number", `step="any" ${bool ? "disabled" : ""}`))}
        ${field("unit", $t("หน่วย"), inp("unit", "text", 'maxlength="10" placeholder="°C"'))}
        ${field("decimals", $t("ทศนิยม"), inp("decimals", "number", `min="0" max="4" ${bool ? "disabled" : ""}`))}
        ${field("min_value", $t("ต่ำสุด (แถบ / Setpoint)"), inp("min_value", "number", 'step="any"'))}
        ${field("max_value", $t("สูงสุด (แถบ / Setpoint)"), inp("max_value", "number", 'step="any"'))}
        ${field("alarm_low", $t("เตือนเมื่อ ≤"), inp("alarm_low", "number", 'step="any"'))}
        ${field("alarm_high", $t("เตือนเมื่อ ≥"), inp("alarm_high", "number", 'step="any"'))}
      </div>
      <div class="ds-form-grid">
        ${field("role", $t("บทบาท"), `<select id="td-role" name="role" class="ds-select">${opts(T.ROLES, t.role ?? "")}</select>`)}
        ${field("sort_order", $t("ลำดับ"), inp("sort_order", "number", 'step="1"'))}
      </div>
      <div class="ds-field" data-f="writable"${direct() ? " hidden" : ""}>
        <label class="ds-check"><input type="checkbox" name="writable" id="td-writable" ${t.writable ? "checked" : ""} ${inArea ? "" : "disabled"}
          aria-describedby="td-writable-help td-writable-err"> สั่งจากแดชบอร์ดได้ (แผงควบคุม)</label>
        <span class="ds-help" id="td-writable-help">${inArea ? $t("ต้องกำหนดต่ำสุด / สูงสุด")
          : $t("เฉพาะ D1000–D1049 และ M1100–M1131")}</span>
        <span class="ds-error" id="td-writable-err"></span>
      </div>`;
    window.Role.apply($("tag-drawer"));
  }

  function open(t) {
    E.draft = t;
    $("td-title").innerHTML = t.id ? `<code>${esc(nameOf(t))}</code> · ${esc(t.name_th)}` : $t("เพิ่มขา PLC");
    $("td-del").hidden = !t.id;
    $("td-errors").hidden = true;
    renderFields();
    drawer.open();
    if (!window.Role.can("tags")) $("tag-drawer").querySelector("[data-ds-close]")?.focus();
  }

  /** read the form into the draft; returns the name of the changed field */
  function readForm(changed) {
    const f = $("td-form");
    const t = E.draft;
    for (const el of f.querySelectorAll("[name]")) {
      const k = el.name;
      if (el.type === "checkbox") t[k] = el.checked;
      else if (el.type === "number") t[k] = el.value === "" ? null : Number(el.value);
      else t[k] = k === "device" ? el.value.trim().toUpperCase() : k === "role" ? (el.value || null) : el.value.trim();
    }
    if (changed === "device") defaultsForDevice(t);
    if (changed === "data_type") {
      t.device = T.resolveAlias((t.device || "").replace(/^(TS|TN)(\d)/, "T$2").replace(/^(STS|STN)(\d)/, "ST$2").replace(/^(CS|CN)(\d)/, "C$2"), t.data_type);
      if (t.data_type !== "bool" && T.isBitDevice(t.device)) t.data_type = "bool";
      if (t.data_type === "bool" && ["number", "gauge", "chart"].includes(t.display)) t.display = "lamp";
    }
    if (!T.CMD_AREA_RE.test(t.device || "")) t.writable = false;
  }
  $("td-form").addEventListener("change", (e) => {
    const k = e.target.name;
    readForm(k);
    if (k === "device" || k === "data_type") {
      renderFields();
      const next = $(k === "device" ? "td-data_type" : "td-name_th");
      next?.focus();
    }
  });
  $("td-form").addEventListener("submit", (e) => { e.preventDefault(); save(); });

  function defaultsForDevice(t) {
    t.device = T.resolveAlias(t.device, t.data_type);
    const dev = t.device || "";
    const k = dev[0];
    const toLamp = () => { if (["number", "gauge", "chart"].includes(t.display)) t.display = "lamp"; };
    const toWord = () => { if (t.data_type === "bool") t.data_type = "uint16"; if (t.display === "lamp") t.display = "number"; };
    if (/^(TS|TC|STS|STC)\d/.test(dev)) { t.io_type = "timer"; t.data_type = "bool"; toLamp(); }
    else if (/^(TN|STN)\d/.test(dev)) { t.io_type = "timer"; toWord(); }
    else if (/^(CS|CC)\d/.test(dev)) { t.io_type = "counter"; t.data_type = "bool"; toLamp(); }
    else if (/^CN\d/.test(dev)) { t.io_type = "counter"; toWord(); }
    else if (/^SM\d/.test(dev)) { t.io_type = "system"; t.data_type = "bool"; toLamp(); }
    else if (/^SD\d/.test(dev)) { t.io_type = "system"; toWord(); }
    else if (T.isBitDevice(dev) && !/^[XY]/.test(dev)) { t.io_type = "internal"; t.data_type = "bool"; toLamp(); }
    else if (/^(W|SW|R|Z)/.test(dev)) { t.io_type = "register"; toWord(); }
    else if (k === "X") { t.io_type = "input"; t.data_type = "bool"; toLamp(); }
    else if (k === "Y") { t.io_type = "output"; t.data_type = "bool"; toLamp(); }
    else if (k === "D") { if (!["register", "analog"].includes(t.io_type)) t.io_type = "register"; toWord(); }
    if (!t.tag_key && t.device) t.tag_key = t.device.toLowerCase();
  }

  /** field -> Thai error (empty object = valid) */
  function validate(t) {
    const err = {};
    const others = E.tags.filter((x) => x.id !== t.id);
    if (direct()) { /* no address */ }
    else if (!T.DEVICE_RE.test(t.device || "")) err.device = $t`"${t.device || ""}" ไม่ใช่อุปกรณ์ที่อ่านได้ (X/Y ใช้เลข 0–7)`;
    else if (E.machine?.protocol === "modbus" && !T.MODBUS_RE.test(t.device)) err.device = $t("Modbus อ่านได้เฉพาะ X/Y/M/D · เปลี่ยนโปรโตคอลบอร์ดเป็น SLMP");
    else if (T.isBitDevice(t.device) !== (t.data_type === "bool")) err.data_type = T.isBitDevice(t.device) ? $t("อุปกรณ์บิต ต้องเป็น BOOL") : $t("อุปกรณ์เวิร์ด ต้องไม่ใช่ BOOL");
    if (!T.KEY_RE.test(t.tag_key || "")) err.tag_key = $t("ขึ้นต้นด้วย a-z แล้วใช้ a-z 0-9 _ ไม่เกิน 40 ตัว");
    else { const d = others.find((x) => x.tag_key === t.tag_key); if (d) err.tag_key = $t`ซ้ำกับขา ${nameOf(d)} (${d.name_th})`; }
    if (!t.name_th) err.name_th = $t("ใส่ชื่อที่แสดง");
    if (t.role) { const d = others.find((x) => x.role === t.role); if (d) err.role = $t`บทบาทนี้ใช้แล้วที่ขา ${nameOf(d)} (${d.name_th}) — เอาออกจากขานั้นก่อน`; }
    if (t.min_value !== null && t.max_value !== null && Number(t.max_value) <= Number(t.min_value)) err.max_value = $t("ต้องมากกว่าต่ำสุด");
    if (t.alarm_low !== null && t.alarm_high !== null && Number(t.alarm_high) <= Number(t.alarm_low)) err.alarm_high = $t("ต้องมากกว่าค่าเตือนต่ำ");
    if (t.decimals !== null && (t.decimals < 0 || t.decimals > 4)) err.decimals = "0–4";
    if (t.writable && !T.CMD_AREA_RE.test(t.device || "")) err.writable = $t("สั่งได้เฉพาะ D1000–D1049 และ M1100–M1131");
    if (t.writable && /^D/.test(t.device || "") && (t.min_value === null || t.max_value === null)) err.writable = $t("Setpoint ต้องกำหนดต่ำสุด/สูงสุด (ช่วงที่ยอมให้ตั้ง)");
    return err;
  }
  function showErrors(err) {
    $("td-fields").querySelectorAll("[data-f]").forEach((f) => {
      const k = f.dataset.f;
      const el = $(`td-${k}`), msg = $(`td-${k}-err`);
      if (el) el.setAttribute("aria-invalid", err[k] ? "true" : "false");
      if (msg) msg.textContent = err[k] || "";
    });
    const n = Object.keys(err).length;
    $("td-errors").hidden = !n;
    $("td-errors").textContent = n ? $t`แก้ ${n} ช่องที่มีปัญหาก่อนบันทึก` : "";
    if (n) $(`td-${Object.keys(err)[0]}`)?.focus();
  }

  const COLS = ["enabled", "device", "tag_key", "name_th", "io_type", "data_type", "scale", "value_offset", "unit", "decimals",
    "display", "min_value", "max_value", "alarm_low", "alarm_high", "role", "sort_order", "writable"];
  const pick = (t) => Object.fromEntries(COLS.map((c) => [c, c === "scale" ? (t.scale ?? 1) : c === "value_offset" ? (t.value_offset ?? 0)
    : c === "decimals" ? (t.decimals ?? 0) : c === "sort_order" ? (t.sort_order ?? 0) : c === "unit" ? (t.unit ?? "") : t[c]]));

  async function save() {
    if (window.Role.why("tags")) { DS.toast(window.Role.why("tags"), "error"); return; }
    readForm();
    const t = E.draft;
    const err = validate(t);
    showErrors(err);
    if (Object.keys(err).length) return;
    const btn = $("td-save");
    btn.classList.add("is-busy"); btn.disabled = true;
    const q = t.id ? E.sb.from("plc_tags").update(pick(t)).eq("id", t.id).select("id") : E.sb.from("plc_tags").insert({ ...pick(t), machine_id: E.machine.machine_id }).select("id");
    const error = window.Role.rowsError(await q, "tags");
    btn.classList.remove("is-busy"); btn.disabled = false;
    if (error) { $("td-errors").hidden = false; $("td-errors").textContent = $t("บันทึกไม่สำเร็จ: ") + error.message; return; }
    drawer.close();
    DS.toast($t`บันทึก ${nameOf(t)} แล้ว`, "ok");
    window.dispatchEvent(new Event("plc:tags-reload"));
  }
  $("td-save").addEventListener("click", save);

  $("td-del").addEventListener("click", async () => {
    // name the saved tag, not unsaved edits in the form
    const t = E.draft?.id ? (E.tags.find((x) => x.id === E.draft.id) || E.draft) : E.draft;
    if (!t?.id || window.Role.why("tags")) return;
    const ok = await DS.confirm({ title: $t`ลบขา ${nameOf(t)} (${t.name_th})?`, body: $t("ข้อมูลเก่ายังอยู่ในประวัติ"),
      changes: [{ label: $t("ขา"), from: `${nameOf(t)} ${t.name_th}`, to: $t("ลบ") }], okText: $t("ลบขา"), danger: true });
    if (!ok) return;
    const error = window.Role.rowsError(await E.sb.from("plc_tags").delete().eq("id", t.id).select("id"), "tags");
    if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    drawer.close();
    DS.toast($t`ลบขา ${nameOf(t)} แล้ว`, "ok");
    window.dispatchEvent(new Event("plc:tags-reload"));
  });
})();
