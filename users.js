/* ระบบ › ผู้ใช้ & สิทธิ์ (#users)
 *  - my account + role (RPC my_role via roles.js) and the table of what each role may do (Contract v2 §5)
 *  - admin: grant a role (RPC grant_role(p_email, p_role))
 *  - admin: gateway keys (Contract v2 §1): list public.gateways (never key_hash), create / rotate with
 *    RPC create_gateway_key (the plain key is shown ONCE here, then only its hash exists), enable / disable with
 *    RPC set_gateway_enabled, and the legacy shared key switch app_settings.allow_shared_key.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = window.PlcW;
  const U = { sb: null, machines: [], gateways: [], shared: null, sharedKnown: false };
  const GW_RE = /^[a-z0-9][a-z0-9_-]{2,31}$/;
  const ROLE_DESC = {
    viewer: $t("ดูข้อมูลได้ทุกหน้า แต่แก้ไขหรือสั่งเครื่องไม่ได้"),
    operator: $t("ดูข้อมูล รับทราบ/ปิด Alarm และสั่งเครื่องจากแผงควบคุม (เมื่อตู้อยู่ Remote)"),
    engineer: $t("ทำได้แบบ Operator และแก้ขา PLC ข้อมูลเครื่อง เพิ่มเครื่อง เปิด/ปิดการควบคุมจากเว็บ"),
    admin: $t("ทำได้ทุกอย่าง รวมถึงตั้งค่าระบบ (AI, สำรองข้อมูล) คีย์ Gateway และให้สิทธิ์ผู้ใช้"),
  };
  const MATRIX = [
    [$t("ดูภาพรวม เครื่องจักร Alarm Trend แดชบอร์ดของฉัน"), "viewer"],
    [$t("ดู Gateway & การสื่อสาร และขา PLC (อ่านอย่างเดียว)"), "viewer"],
    [$t("ถาม AI Copilot (อ่านข้อมูลอย่างเดียว)"), "viewer"],
    [$t("รับทราบ / ปิด Alarm"), "operator"],
    [$t("สั่งเดิน / หยุด / รีเซ็ต Alarm / Setpoint / เอาต์พุตเสมือน"), "operator"],
    [$t("แก้ขา PLC และข้อมูลเครื่อง · เพิ่มเครื่อง"), "engineer"],
    [$t("เปิด / ปิดการควบคุมเครื่องจากเว็บ"), "engineer"],
    [$t("ตั้งค่าระบบ: AI, สำรองข้อมูลไป Google Drive"), "admin"],
    [$t("คีย์ Gateway (สร้าง / หมุน / ปิดใช้)"), "admin"],
    [$t("ให้สิทธิ์ผู้ใช้"), "admin"],
  ];

  window.addEventListener("plc:context", (e) => {
    Object.assign(U, { sb: e.detail.sb, machines: e.detail.machines || [] });
    $("gk-machine").innerHTML = U.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    if (window.__plcPage === "users") show();
  });
  window.addEventListener("plc:role", () => { $("user-role").textContent = window.Role.SHORT[window.Role.role]; if (window.__plcPage === "users") show(); });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "users") show(); else hideKey(); });
  window.addEventListener("plc:logout", () => { hideKey(); U.sb = null; });

  async function show() {
    if (!U.sb) return;
    await window.Role.load(U.sb);
    renderMe();
    renderMatrix();
    window.Role.apply($("tab-users"));
    if (window.Role.can("gateways")) loadGateways();
  }

  function renderMe() {
    const r = window.Role.role;
    $("us-me").innerHTML = $t`
      <div class="ds-readout"><div class="ds-label">อีเมล</div><div class="ds-v ds-v-text">${esc(window.Role.email || "-")}</div></div>
      <div class="ds-readout"><div class="ds-label">บทบาท</div><div class="ds-v ds-v-text">${esc(window.Role.th(r))}</div></div>
      <p style="margin:0">${esc(ROLE_DESC[r])}</p>
      ${window.Role.legacy ? $t`<div class="ds-blocked">ฐานข้อมูลยังเป็นรุ่นเดิม (ไม่มี my_role): ใช้สิทธิ์ operator เดิม และผู้ใช้ทุกคนแก้ขา PLC / ตั้งค่าได้ตาม RLS เดิม จนกว่าจะรัน migration v2</div>` : ""}
      `;
  }

  function renderMatrix() {
    const me = window.Role.role;
    const cols = window.Role.ORDER;
    const rank = (r) => cols.indexOf(r);
    $("us-matrix").innerHTML = $t`<thead><tr><th>การใช้งาน</th>${cols.map((c) => `<th class="ds-matrix-col${c === me ? " is-me" : ""}" scope="col">${esc(window.Role.SHORT[c])}${c === me ? $t(" (คุณ)") : ""}</th>`).join("")}</tr></thead>
      <tbody>${MATRIX.map(([what, min]) => `<tr><td>${esc(what)}</td>${cols.map((c) => {
        const ok = rank(c) >= rank(min);
        return `<td class="ds-matrix-col${c === me ? " is-me" : ""}" aria-label="${ok ? $t("ทำได้") : $t("ทำไม่ได้")}">${ok ? "✓" : "–"}</td>`;
      }).join("")}</tr>`).join("")}</tbody>`;
  }

  // ---------------- grant a role (admin) ----------------
  $("us-grant").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (window.Role.why("users")) return;
    const email = $("us-email").value.trim().toLowerCase(), role = $("us-role").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { DS.toast($t("อีเมลไม่ถูกต้อง"), "error"); $("us-email").focus(); return; }
    const ok = await DS.confirm({ title: $t("ให้สิทธิ์ผู้ใช้"), body: $t("บทบาทใหม่มีผลเมื่อผู้ใช้โหลดหน้าเว็บใหม่"),
      changes: [{ label: email, from: $t("บทบาทเดิม"), to: window.Role.SHORT[role] }], okText: $t("ให้สิทธิ์") });
    if (!ok) return;
    const { error } = await U.sb.rpc("grant_role", { p_email: email, p_role: role });
    if (error) { DS.toast($t("ให้สิทธิ์ไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast($t`${email} เป็น ${window.Role.SHORT[role]} แล้ว`, "ok");
    $("us-grant").reset();
  });

  // ---------------- gateway keys (admin) ----------------
  const when = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-");
  async function loadGateways() {
    const [g, s] = await Promise.all([
      U.sb.from("gateways").select("gateway_id, machine_id, label, enabled, created_at, key_set_at, last_seen_at").order("gateway_id"),
      U.sb.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    ]);
    const body = $("gk-table").tBodies[0];
    if (g.error) { body.innerHTML = $t`<tr><td colspan="7"><div class="ds-empty">อ่านรายการ Gateway ไม่ได้: ${esc(g.error.message)} (ต้องรัน migration v2 ก่อน)</div></td></tr>`; }
    else {
      U.gateways = g.data || [];
      body.innerHTML = U.gateways.length ? U.gateways.map((x) => {
        const online = x.last_seen_at && Date.now() - new Date(x.last_seen_at).getTime() < 60000;
        return $t`<tr class="${x.enabled ? "" : "is-off"}">
          <td class="mono">${esc(x.gateway_id)}</td><td class="mono">${esc(x.machine_id)}</td><td>${esc(x.label || "-")}</td>
          <td>${x.enabled ? (online ? $t`<span class="ds-state run">ส่งข้อมูลอยู่</span>` : $t`<span class="ds-state idle">เปิดใช้</span>`) : $t`<span class="ds-state stop">ปิดใช้</span>`}</td>
          <td class="num">${when(x.last_seen_at)}</td><td class="num">${when(x.key_set_at || x.created_at)}</td>
          <td class="ds-row-actions"><button class="ds-btn sm" type="button" data-rotate="${esc(x.gateway_id)}">หมุนคีย์</button>
            <button class="ds-btn sm ghost" type="button" data-enable="${esc(x.gateway_id)}" data-to="${x.enabled ? "0" : "1"}">${x.enabled ? $t("ปิดใช้") : $t("เปิดใช้")}</button></td></tr>`;
      }).join("") : $t`<tr><td colspan="7"><div class="ds-empty">ยังไม่มีคีย์ของ Gateway · บอร์ดทุกตัวใช้คีย์รวมเดิม (DEVICE_KEY)</div></td></tr>`;
    }
    U.sharedKnown = !s.error && s.data && "allow_shared_key" in s.data;
    U.shared = U.sharedKnown ? s.data.allow_shared_key !== false : null;
    $("gk-shared").innerHTML = !U.sharedKnown ? $t("สถานะคีย์รวมเดิม (allow_shared_key) ยังอ่านไม่ได้ — ต้องรัน migration v2 ก่อน")
      : $t`<span>คีย์รวมเดิม (<code>DEVICE_KEY</code> ไม่มี <code>x-gateway-id</code>): <b>${U.shared ? $t("ยังรับอยู่") : $t("ไม่รับแล้ว")}</b> ·
         ${U.shared ? $t("เมื่อทุกบอร์ดใช้คีย์ของตัวเองแล้ว ควรเลิกรับคีย์รวม") : $t("บอร์ดที่ยังไม่ตั้ง gwid จะส่งข้อมูลไม่ได้ (401)")}</span>
         <button class="ds-btn sm" type="button" id="gk-shared-btn" style="margin-left:auto">${U.shared ? $t("เลิกรับคีย์รวม") : $t("กลับมารับคีย์รวม")}</button>`;
  }

  $("gk-new").addEventListener("click", () => {
    $("gk-form").hidden = false;
    $("gk-machine").value = $("f-machine").value || U.machines[0]?.machine_id || "";
    $("gk-id").focus();
  });
  $("gk-cancel").addEventListener("click", () => { $("gk-form").hidden = true; $("gk-form").reset(); setIdError(""); });
  function setIdError(t) { $("gk-id").setAttribute("aria-invalid", t ? "true" : "false"); $("gk-id-err").textContent = t; }

  async function createKey(id, machine, label, rotate) {
    const ok = await DS.confirm(rotate
      ? { title: $t`หมุนคีย์ของ ${id}?`, body: $t("คีย์เดิมใช้ไม่ได้ทันที บอร์ดนี้จะส่งข้อมูลไม่ได้จนกว่าจะพิมพ์คีย์ใหม่ที่ Serial Monitor (set key …)"),
          changes: [{ label: $t("คีย์"), from: $t("คีย์เดิม"), to: $t("คีย์ใหม่") }], okText: $t("หมุนคีย์"), danger: true }
      : { title: $t`สร้างคีย์ของ Gateway ${id}`, body: $t("คีย์จะแสดงครั้งเดียว เตรียมคัดลอกไปพิมพ์ที่ Serial Monitor ของบอร์ด"),
          changes: [{ label: $t("เครื่อง"), from: "-", to: machine }], okText: $t("สร้างคีย์") });
    if (!ok) return;
    const { data, error } = await U.sb.rpc("create_gateway_key", { p_gateway_id: id, p_machine_id: machine, p_label: label || null });
    if (error) { DS.toast($t("สร้างคีย์ไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    showKey(id, String(data || ""));
    $("gk-form").hidden = true; $("gk-form").reset();
    loadGateways();
  }
  $("gk-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = $("gk-id").value.trim().toLowerCase();
    if (!GW_RE.test(id)) { setIdError($t("ใช้ a-z 0-9 - _ ยาว 3–32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข")); $("gk-id").focus(); return; }
    const exists = U.gateways.find((g) => g.gateway_id === id);
    if (exists && exists.machine_id !== $("gk-machine").value) { setIdError($t`มี ${id} แล้ว (เครื่อง ${exists.machine_id}) · ใช้รหัสอื่น หรือกด หมุนคีย์ ในตาราง`); return; }
    setIdError("");
    createKey(id, $("gk-machine").value, $("gk-label").value.trim(), !!exists);
  });
  $("gk-table").addEventListener("click", async (e) => {
    const r = e.target.closest("[data-rotate]");
    if (r) { const g = U.gateways.find((x) => x.gateway_id === r.dataset.rotate); if (g) createKey(g.gateway_id, g.machine_id, g.label, true); return; }
    const b = e.target.closest("[data-enable]");
    if (!b) return;
    const to = b.dataset.to === "1", id = b.dataset.enable;
    const ok = await DS.confirm({ title: $t`${to ? $t("เปิด") : $t("ปิด")}ใช้ Gateway ${id}?`,
      body: to ? $t("บอร์ดจะส่งข้อมูลได้อีกครั้งด้วยคีย์เดิม") : $t("ข้อมูลจากบอร์ดนี้จะถูกปฏิเสธ (401) ทันที ใช้เมื่อบอร์ดหายหรือคีย์รั่ว"),
      changes: [{ label: id, from: to ? $t("ปิดใช้") : $t("เปิดใช้"), to: to ? $t("เปิดใช้") : $t("ปิดใช้") }], okText: to ? $t("เปิดใช้") : $t("ปิดใช้"), danger: !to });
    if (!ok) return;
    const { error } = await U.sb.rpc("set_gateway_enabled", { p_gateway_id: id, p_enabled: to });
    if (error) { DS.toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast($t`${to ? $t("เปิด") : $t("ปิด")}ใช้ ${id} แล้ว`, "ok");
    loadGateways();
  });
  $("gk-shared").addEventListener("click", async (e) => {
    if (e.target.id !== "gk-shared-btn" || !U.sharedKnown) return;
    const to = !U.shared;
    const ok = await DS.confirm({ title: to ? $t("กลับมารับคีย์รวมเดิม?") : $t("เลิกรับคีย์รวมเดิม?"),
      body: to ? $t("บอร์ดที่ใช้ DEVICE_KEY ร่วมกันจะส่งข้อมูลได้อีก (ความปลอดภัยต่ำกว่าคีย์แยกต่อบอร์ด)")
        : $t("บอร์ดหรือ Bridge ที่ยังไม่ได้ตั้ง gwid + คีย์ของตัวเอง จะส่งข้อมูลไม่ได้ทันที ตรวจตารางด้านบนว่าทุกบอร์ดส่งข้อมูลอยู่ก่อน"),
      changes: [{ label: $t("คีย์รวมเดิม"), from: U.shared ? $t("รับ") : $t("ไม่รับ"), to: to ? $t("รับ") : $t("ไม่รับ") }], okText: $t("ยืนยัน"), danger: !to });
    if (!ok) return;
    const { error } = await U.sb.from("app_settings").update({ allow_shared_key: to, updated_at: new Date().toISOString(), updated_by: window.Role.email || "web" }).eq("id", 1).select("id")
      .then((r) => ({ error: window.Role.rowsError(r, "gateways") }));
    if (error) { DS.toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast(to ? $t("กลับมารับคีย์รวมแล้ว") : $t("เลิกรับคีย์รวมแล้ว"), "ok");
    loadGateways();
  });

  // ---------------- the plain key, once ----------------
  function showKey(id, key) {
    const box = $("gk-once");
    box.hidden = false;
    box.innerHTML = $t`<div class="ds-key-once" role="alert">
      <h3 class="ds-sub">คีย์ของ <code>${esc(id)}</code> — แสดงครั้งเดียว</h3>
      <div class="ds-input-unit"><input class="ds-input ds-key-input" id="gk-key" readonly aria-label="คีย์ของ Gateway ${esc(id)}">
        <button class="ds-btn primary" type="button" id="gk-copy">คัดลอก</button></div>
      <ol class="ds-list">
        <li>เปิด Serial Monitor ของบอร์ด (115200) แล้วพิมพ์ <code>set gwid ${esc(id)}</code></li>
        <li>พิมพ์ <code>set key &lt;คีย์ด้านบน&gt;</code> แล้วรีสตาร์ตบอร์ด · Bridge: ตั้งตัวแปร <code>GATEWAY_ID</code> และ <code>DEVICE_KEY</code></li>
      </ol>
      <p class="ds-blocked">ระบบเก็บเฉพาะค่าแฮชของคีย์ ปิดกล่องนี้แล้วดูคีย์ซ้ำไม่ได้ ถ้าทำหายให้กด หมุนคีย์ · ห้ามส่งคีย์ทางแชตหรือเก็บในไฟล์ที่อัปโหลด</p>
      <div><button class="ds-btn" type="button" id="gk-hide">คัดลอกแล้ว ซ่อนคีย์</button></div></div>`;
    $("gk-key").value = key;                                     // value property, never in HTML
    $("gk-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(key); }
      catch (_) { $("gk-key").select(); document.execCommand("copy"); }
      DS.toast($t("คัดลอกคีย์แล้ว"), "ok");
    });
    $("gk-hide").addEventListener("click", hideKey);
    $("gk-copy").focus();
  }
  function hideKey() { const b = $("gk-once"); if (b) { b.innerHTML = ""; b.hidden = true; } }
})();
