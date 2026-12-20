/* Page #audit "บันทึกการใช้งาน" (project admins; RLS returns nothing to others): who changed what and when.
 * Filters by kind, person and date; 50 rows a page; a row opens the change (old -> new) for row edits.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  if (!$("tab-audit")) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const PAGE = 50;
  const S = { sb: null, rows: [], done: false, loadId: 0 };
  const KINDS = {
    "": $t("ทุกชนิด"),
    "machines.": $t("บอร์ด"),
    "plc_tags.": $t("แท็ก"),
    "project_members.": $t("สมาชิกและสิทธิ์"),
    "gateways.|device.": $t("อุปกรณ์และ Gateway"),
    "machine.control|device.output": $t("การสั่งงาน"),
    "project.": $t("ตั้งค่าโปรเจกต์"),
  };
  const ACTION_TH = {
    "machines.insert": $t("เพิ่มบอร์ด"), "machines.update": $t("แก้บอร์ด"), "machines.delete": $t("ลบบอร์ด"),
    "plc_tags.insert": $t("เพิ่มแท็ก"), "plc_tags.update": $t("แก้แท็ก"), "plc_tags.delete": $t("ลบแท็ก"),
    "project_members.insert": $t("เพิ่มสมาชิก"), "project_members.update": $t("เปลี่ยนสิทธิ์"), "project_members.delete": $t("นำสมาชิกออก"),
    "gateways.update": $t("แก้อุปกรณ์"), "gateways.delete": $t("ลบอุปกรณ์"), "device.create": $t("สร้างอุปกรณ์"), "device.rotate_key": $t("ออกโทเคนใหม่"),
    "device.machines": $t("แก้บอร์ดของอุปกรณ์"), "device.node_config": $t("บันทึกผังอุปกรณ์"), "device.firmware": $t("สั่งอัปเดตเฟิร์มแวร์"),
    "device.output": $t("สั่งเปิด/ปิดเอาต์พุต"), "machine.control": $t("เปิด/ปิดการควบคุม"), "project.delete": $t("ลบโปรเจกต์"), "history.delete": $t("ลบประวัติค่า"), "project.example": $t("ใส่ข้อมูลตัวอย่าง"), "project.image": $t("เปลี่ยนภาพโปรเจกต์"), "alarm.delete": $t("ลบ Alarm"), "project.create": $t("สร้างโปรเจกต์"), "project.settings": $t("ตั้งค่าโปรเจกต์"),
  };
  const when = (iso) => new Date(iso).toLocaleString(I18n.locale, { hour12: false, day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("au-kind").innerHTML = Object.entries(KINDS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("");

  function query(from) {
    const pid = window.Project?.id;
    let q = S.sb.from("audit_log").select("id, at, email, action, target, detail").eq("project_id", pid)
      .order("at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE - 1);
    const kind = $("au-kind").value;
    if (kind) q = q.or(kind.split("|").map((k) => `action.like.${k.endsWith(".") ? k + "*" : k}`).join(","));
    const who = $("au-who").value.trim();
    if (who) q = q.ilike("email", `%${who.replace(/[%_,()]/g, "")}%`);
    const d0 = $("au-from").value, d1 = $("au-to").value;
    if (d0) q = q.gte("at", new Date(d0 + "T00:00:00").toISOString());
    if (d1) q = q.lt("at", new Date(new Date(d1 + "T00:00:00").getTime() + 86400000).toISOString());
    return q;
  }

  async function load(more) {
    const id = more ? S.loadId : ++S.loadId;
    const body = $("au-body");
    if (!S.sb || !window.Project?.id) { body.innerHTML = $t`<tr><td colspan="5"><div class="ds-empty">ยังไม่ได้เลือกโปรเจกต์</div></td></tr>`; return; }
    if (window.Project.role !== "admin") { body.innerHTML = $t`<tr><td colspan="5"><div class="ds-empty">ดูได้เฉพาะ Admin ของโปรเจกต์</div></td></tr>`; $("au-more").hidden = true; return; }
    if (!more) { S.rows = []; S.done = false; body.innerHTML = $t`<tr><td colspan="5"><div class="ds-empty">กำลังโหลด…</div></td></tr>`; }
    $("au-more").disabled = true;
    const { data, error } = await query(S.rows.length);
    if (id !== S.loadId) return;
    if (error) { body.innerHTML = $t`<tr><td colspan="5"><div class="ds-empty">อ่านไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    S.rows.push(...(data || []));
    S.done = (data || []).length < PAGE;
    render();
  }

  function change(d) {
    if (!d || typeof d !== "object") return "";
    if (d.new && d.old) {
      const keys = [...new Set([...Object.keys(d.new), ...Object.keys(d.old)])].filter((k) => JSON.stringify(d.new[k]) !== JSON.stringify(d.old[k]) && !/_at$/.test(k));
      return keys.length ? $t`<table class="ds-table au-diff"><thead><tr><th>ช่อง</th><th>เดิม</th><th>ใหม่</th></tr></thead><tbody>${keys.map((k) =>
        `<tr><td class="mono">${esc(k)}</td><td class="mono">${esc(JSON.stringify(d.old[k]))}</td><td class="mono">${esc(JSON.stringify(d.new[k]))}</td></tr>`).join("")}</tbody></table>` : $t`<div class="ds-hint">ไม่มีช่องที่เปลี่ยน</div>`;
    }
    const pairs = Object.entries(d).filter(([k]) => !/_at$|^id$|^key_hash$/.test(k)).slice(0, 20);
    return pairs.length ? `<dl class="au-kv">${pairs.map(([k, v]) => `<dt class="mono">${esc(k)}</dt><dd class="mono">${esc(typeof v === "object" ? JSON.stringify(v) : v)}</dd>`).join("")}</dl>` : "";
  }

  function render() {
    const body = $("au-body");
    body.innerHTML = S.rows.map((a, i) => $t`<tr data-i="${i}" class="au-row" tabindex="0" aria-expanded="false">
        <td class="num">${when(a.at)}</td><td>${esc(a.email || $t("ระบบ"))}</td><td>${esc(ACTION_TH[a.action] || a.action)}</td>
        <td class="mono">${esc(a.target || "–")}</td><td class="ds-row-actions"><span class="ds-hint">รายละเอียด</span></td></tr>`).join("")
      || $t`<tr><td colspan="5"><div class="ds-empty">ไม่พบบันทึกตามเงื่อนไข</div></td></tr>`;
    $("au-count").textContent = $t`${S.rows.length.toLocaleString(I18n.locale)} รายการ${S.done ? "" : $t("ขึ้นไป")}`;
    $("au-more").hidden = S.done;
    $("au-more").disabled = false;
  }

  function toggle(tr) {
    const next = tr.nextElementSibling;
    if (next?.classList.contains("au-detail")) { next.remove(); tr.setAttribute("aria-expanded", "false"); return; }
    const a = S.rows[+tr.dataset.i];
    const row = document.createElement("tr");
    row.className = "au-detail";
    row.innerHTML = `<td colspan="5">${change(a.detail) || $t`<div class="ds-hint">ไม่มีรายละเอียด</div>`}</td>`;
    tr.after(row);
    tr.setAttribute("aria-expanded", "true");
  }
  $("au-body").addEventListener("click", (e) => { const tr = e.target.closest("tr.au-row"); if (tr) toggle(tr); });
  $("au-body").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("tr.au-row")) { e.preventDefault(); toggle(e.target); } });
  $("au-form").addEventListener("submit", (e) => { e.preventDefault(); load(false); });
  $("au-kind").addEventListener("change", () => load(false));
  $("au-more").addEventListener("click", () => load(true));

  const onContext = (e) => {
    S.sb = e.detail?.sb || S.sb;
    const admin = window.Project?.role === "admin";
    $("nav-audit").hidden = !admin;
    if (window.__plcPage === "audit") load(false);
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "audit") load(false); });
  window.addEventListener("plc:logout", () => { Object.assign(S, { sb: null, rows: [] }); S.loadId++; $("nav-audit").hidden = true; });
})();
