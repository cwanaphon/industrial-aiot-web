/* ระบบ › ผู้ใช้ & สิทธิ์ (#users)
 *  - my account + role (RPC my_role via roles.js) and the table of what each role may do (Contract v2 §5)
 *  - platform owner: accounts (RPC list_accounts, decide_account: approve / reject / suspend), grant a role (RPC grant_role)
 *  - admin: gateway keys (Contract v2 §1): list public.gateways (never key_hash), create / rotate with
 *    RPC create_gateway_key (the plain key is shown ONCE here, then only its hash exists), enable / disable with
 *    RPC set_gateway_enabled, and the legacy shared key switch app_settings.allow_shared_key.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = window.PlcW;
  const U = { sb: null, machines: [], gateways: [], shared: null, sharedKnown: false };
  const MATRIX = [
    [$t("ดูภาพรวม บอร์ด Alarm Trend แดชบอร์ดของฉัน"), "viewer"],
    [$t("ดู Gateway & การสื่อสาร และขา PLC (อ่านอย่างเดียว)"), "viewer"],
    [$t("ถาม AI Copilot (อ่านข้อมูลอย่างเดียว)"), "viewer"],
    [$t("รับทราบ / ปิด Alarm"), "operator"],
    [$t("สั่งเดิน / หยุด / รีเซ็ต Alarm / Setpoint / เอาต์พุตเสมือน"), "operator"],
    [$t("แก้ขา PLC และข้อมูลบอร์ด · เพิ่มบอร์ด"), "engineer"],
    [$t("เปิด / ปิดการควบคุมบอร์ดจากเว็บ"), "engineer"],
    [$t("สมาชิก บอต และตั้งค่าของโปรเจกต์"), "admin"],
    [$t("คีย์ Gateway (สร้าง / หมุน / ปิดใช้)"), "admin"],
    [$t("อนุมัติ / ระงับบัญชี"), "owner"],
    [$t("ให้สิทธิ์ผู้ใช้"), "owner"],
    [$t("ตั้งค่าระบบ: AI, สำรองข้อมูลไป Google Drive"), "owner"],
  ];

  const onContext = (e) => {
    Object.assign(U, { sb: e.detail.sb, machines: e.detail.machines || [] });
    if (window.__plcPage === "users") show(); else if (window.__plcPage === "system") system();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  const shown = () => (window.Role.owner ? "owner" : window.Role.role);
  window.addEventListener("plc:role", () => { waiting(window.Role.account?.waiting); $("user-role").textContent = window.Role.SHORT[shown()]; if (window.__plcPage === "users") show(); });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "users") show(); else if (e.detail === "system") system(); });
  async function system() { if (!U.sb) return; await window.Role.load(U.sb); if (window.Role.can("gateways")) loadShared(); }
  window.addEventListener("plc:logout", () => { waiting(0); $("us-acc").hidden = true; $("us-acc-table").tBodies[0].innerHTML = ""; U.sb = null; });

  async function show() {
    if (!U.sb) return;
    await window.Role.load(U.sb);
    renderMatrix();
    window.Role.apply($("tab-users"));
    $("us-acc").hidden = window.Role.account?.status !== "owner";
    if (!$("us-acc").hidden) loadAccounts();
  }

  // ---------------- accounts (platform owner) ----------------
  function waiting(n) { for (const b of [$("nav-users-n"), $("acc-n")]) { b.hidden = !n; b.textContent = n || ""; b.title = n ? $t`รออนุมัติ ${n} บัญชี` : ""; } }
  const STATUS = { owner: ["", $t("เจ้าของระบบ")], approved: ["", $t("อนุมัติแล้ว")], waiting: ["mark", $t("รออนุมัติ")], rejected: ["off", $t("ไม่อนุมัติ")], suspended: ["off", $t("ถูกระงับ")] };
  const DECIDE = { approved: $t("อนุมัติ"), rejected: $t("ไม่อนุมัติ"), suspended: $t("ระงับ") };
  async function loadAccounts() {
    const [{ data, error }, who] = await Promise.all([U.sb.rpc("list_accounts"), window.Profile.people(U.sb)]), body = $("us-acc-table").tBodies[0];
    if (error) { body.innerHTML = `<tr><td colspan="6"><div class="ds-empty">${esc(error.message)}</div></td></tr>`; return; }
    U.accounts = data || [];
    waiting(U.accounts.filter((a) => a.status === "waiting" && a.confirmed).length);
    const btn = (a, to, cls = "") => `<button class="ds-btn sm ${cls}" type="button" data-decide="${to}" data-user="${esc(a.user_id)}">${DECIDE[to]}</button>`;
    body.innerHTML = U.accounts.map((a) => {
      const [cls, name] = STATUS[a.status] || ["", a.status];
      const acts = a.status === "owner" || !a.confirmed ? "" : a.status === "waiting" ? btn(a, "approved", "primary") + btn(a, "rejected", "ghost") : a.status === "approved" ? btn(a, "suspended", "ghost") : btn(a, "approved");
      return `<tr><td>${window.Profile.person(a.email, who.get(a.user_id))}${a.role === "admin" && a.status !== "owner" ? ' <span class="ds-tag">Admin</span>' : ""}</td><td><span class="us-st ${a.confirmed ? cls : "off"}">${esc(a.confirmed ? name : $t("ยังไม่ยืนยันอีเมล"))}</span></td>
        <td class="num">${when(a.created_at)}</td><td class="num">${when(a.last_sign_in_at)}</td><td class="num">${a.projects}</td><td class="ds-row-actions">${acts}</td></tr>`;
    }).join("");
  }
  $("us-acc-load").addEventListener("click", loadAccounts);
  $("us-acc-table").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-decide]"), a = b && U.accounts.find((x) => x.user_id === b.dataset.user), to = b?.dataset.decide;
    if (!a) return;
    if (to !== "approved" && !(await DS.confirm({ title: `${DECIDE[to]}: ${a.email}`, body: "", changes: [{ label: a.email, from: STATUS[a.status][1], to: STATUS[to][1] }], okText: DECIDE[to], danger: true }))) return;
    b.disabled = true;
    const { error } = await U.sb.rpc("decide_account", { p_user: a.user_id, p_status: to });
    if (error) { b.disabled = false; DS.toast(error.message, "error", 7000); return; }
    DS.toast(`${a.email}: ${STATUS[to][1]}`, "ok");
    loadAccounts();
  });

  function renderMatrix() {
    const me = shown();
    const cols = [...window.Role.ORDER, "owner"];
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

  // ---------------- the shared key from before every gateway had its own (page System) ----------------
  async function loadShared() {
    const s = await U.sb.from("app_settings").select("*").eq("id", 1).maybeSingle();
    U.sharedKnown = !s.error && s.data && "allow_shared_key" in s.data;
    U.shared = U.sharedKnown ? s.data.allow_shared_key !== false : null;
    $("gk-shared").innerHTML = !U.sharedKnown ? $t("สถานะคีย์รวมเดิม (allow_shared_key) ยังอ่านไม่ได้ — ต้องรัน migration v2 ก่อน")
      : $t`<span>คีย์รวมเดิม (<code>DEVICE_KEY</code> ไม่มี <code>x-gateway-id</code>): <b>${U.shared ? $t("ยังรับอยู่") : $t("ไม่รับแล้ว")}</b> ·
         ${U.shared ? $t("เมื่อทุกบอร์ดใช้คีย์ของตัวเองแล้ว ควรเลิกรับคีย์รวม") : $t("บอร์ดที่ยังไม่ตั้ง gwid จะส่งข้อมูลไม่ได้ (401)")}</span>
         ${window.Role.owner ? `<button class="ds-btn sm" type="button" id="gk-shared-btn" style="margin-left:auto">${U.shared ? $t("เลิกรับคีย์รวม") : $t("กลับมารับคีย์รวม")}</button>` : ""}`;
  }

  $("gk-shared").addEventListener("click", async (e) => {
    if (e.target.id !== "gk-shared-btn" || !U.sharedKnown) return;
    const to = !U.shared;
    const ok = await DS.confirm({ title: to ? $t("กลับมารับคีย์รวมเดิม?") : $t("เลิกรับคีย์รวมเดิม?"),
      body: to ? $t("บอร์ดที่ใช้คีย์รวมจะส่งข้อมูลได้อีก")
        : $t("บอร์ดที่ยังใช้คีย์รวมจะส่งข้อมูลไม่ได้ทันที"),
      changes: [{ label: $t("คีย์รวมเดิม"), from: U.shared ? $t("รับ") : $t("ไม่รับ"), to: to ? $t("รับ") : $t("ไม่รับ") }], okText: $t("ยืนยัน"), danger: !to });
    if (!ok) return;
    const { error } = await U.sb.from("app_settings").update({ allow_shared_key: to, updated_at: new Date().toISOString(), updated_by: window.Role.email || "web" }).eq("id", 1).select("id")
      .then((r) => ({ error: window.Role.rowsError(r, "gateways") }));
    if (error) { DS.toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast(to ? $t("กลับมารับคีย์รวมแล้ว") : $t("เลิกรับคีย์รวมแล้ว"), "ok");
    loadShared();
  });
})();
