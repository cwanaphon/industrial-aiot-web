/* Bots over MCP: supabase/functions/mcp, tables bot_tokens / bot_commands (migration 20261220090000)
 *   project settings (#projset)  tokens of the bots of this project: new, address and token to copy, remove (project admins)
 *   every page                   a request of a bot waits here until an operator approves or refuses it
 *   access per bot               read | ask (every request waits for a person) | direct (runs at once in the name of the admin who allowed it)
 * Either way the command runs through request_command / set_node_output, with the checks of the buttons of the web.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const RANK = { viewer: 0, operator: 1, engineer: 2, admin: 3 }, atLeast = (r) => (RANK[window.Project?.role || "viewer"] ?? 0) >= RANK[r];
  const POLL_MS = 10000, box = $("bot-box"), bar = $("bot-bar"), table = $("bt-list").tBodies[0];
  const S = { sb: null, off: false, timer: 0, shown: "" };
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(I18n.locale, { year: "numeric", month: "short", day: "numeric" }) : "-");
  const ago = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false }) : $t("ยังไม่เคย"));
  const address = () => `${String(window.APP_CONFIG?.SUPABASE_URL || S.sb?.supabaseUrl || "").replace(/\/$/, "")}/functions/v1/mcp`;
  const missing = (e) => /bot_(tokens|commands)/.test(e?.message || "") || ["42P01", "PGRST205"].includes(e?.code);

  const ACCESS = [["read", $t("อ่านอย่างเดียว")], ["ask", $t("สั่งได้ ต้องอนุมัติทุกครั้ง")], ["direct", $t("สั่งได้เลย")]];
  const options = (now) => ACCESS.map(([k, n]) => `<option value="${k}"${k === now ? " selected" : ""}>${n}</option>`).join("");
  const sure = (name) => DS.confirm({ title: $t`ให้บอต ${name} สั่งได้เลย?`, body: $t("คำสั่งทำงานทันที ไม่มีคนอนุมัติ และบันทึกในชื่อคุณ"), okText: $t("สั่งได้เลย"), danger: true });

  // ---------------- tokens ----------------
  async function load() {
    const pid = window.Project?.id;
    box.hidden = !S.sb || !pid || !atLeast("admin");
    if (box.hidden) return;
    const { data, error } = await S.sb.from("bot_tokens").select("id, name, access, expires_at, last_used_at").eq("project_id", pid).order("created_at");
    S.off = missing(error);
    $("bt-new").disabled = !!error;
    table.innerHTML = (data || []).map((b) => $t`<tr><td>${esc(b.name)}</td><td><select class="ds-select" data-bot-access="${esc(b.id)}" data-name="${esc(b.name)}" data-was="${esc(b.access)}" aria-label="สิทธิ์">${options(b.access)}</select></td><td>${esc(day(b.expires_at))}</td><td>${esc(ago(b.last_used_at))}</td>
      <td class="ds-row-actions"><button class="ds-btn sm ghost" type="button" data-bot-del="${esc(b.id)}" data-name="${esc(b.name)}">ลบ</button></td></tr>`).join("");
    $("bt-empty").hidden = !!data?.length;
    history(pid);
    $("bt-empty").textContent = S.off ? $t("ฐานข้อมูลยังไม่มีส่วนของบอต") : error ? error.message : $t("ยังไม่มีบอต");
  }
  /** what the bots did: the last 10 */
  async function history(pid) {
    const STATE = { pending: $t("รออนุมัติ"), sent: $t("ส่งแล้ว"), rejected: $t("ถูกปฏิเสธ"), failed: $t("ไม่สำเร็จ") };
    const { data } = await S.sb.from("bot_commands").select("id, bot_name, machine_id, kind, device_id, tag_key, value, reason, status, result, auto, created_at").eq("project_id", pid).order("id", { ascending: false }).limit(10);
    if (pid !== window.Project?.id) return;
    $("bt-log").hidden = !data?.length;
    $("bt-log").tBodies[0].innerHTML = (data || []).map((c) => `<tr><td>${esc(ago(c.created_at))}</td><td>${esc(c.bot_name)}</td><td title="${esc(c.reason)}">${esc(textOf(c))}</td><td>${c.auto ? $t("อัตโนมัติ") : $t("คน")}</td><td>${esc(STATE[c.status] || c.status)}${c.status === "failed" && c.result ? `<div class="ds-hint">${esc(I18n.say(c.result))}</div>` : ""}</td></tr>`).join("");
  }
  table.addEventListener("change", async (e) => {
    const s = e.target.closest("[data-bot-access]");
    if (!s) return;
    if (s.value === "direct" && !(await sure(s.dataset.name))) { s.value = s.dataset.was; return; }
    s.disabled = true;
    const { error } = await S.sb.rpc("set_bot_access", { p_id: s.dataset.botAccess, p_access: s.value });
    if (error) DS.toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 7000); else DS.toast($t("บันทึกสิทธิ์ของบอตแล้ว"), "ok");
    load();
  });
  $("bt-new").addEventListener("click", () => {
    const d = document.createElement("dialog"), q = (s) => d.querySelector(s);
    d.className = "ds-dialog";
    d.setAttribute("aria-label", $t("เพิ่มบอต"));
    d.innerHTML = $t`<form method="dialog"><h2>เพิ่มบอต</h2><div class="ds-dialog-body ds-grid">
      <div class="ds-field"><label>ชื่อ <input class="ds-input" id="bt-name" maxlength="60" required></label></div>
      <div class="ds-field"><label>สิทธิ์ <select class="ds-select" id="bt-control">${options("ask")}</select></label></div>
      <div class="ds-field"><label>อายุโทเคน <select class="ds-select" id="bt-days">${[30, 90, 180, 365].map((n) => $t`<option value="${n}"${n === 90 ? " selected" : ""}>${n} วัน</option>`).join("")}</select></label></div></div>
      <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-no>ยกเลิก</button><button class="ds-btn primary" type="submit">สร้าง</button></div></form>`;
    document.body.appendChild(d);
    const close = () => { d.close(); d.remove(); };
    q("[data-no]").addEventListener("click", close);
    d.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    q("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const go = q('[type="submit"]'), access = q("#bt-control").value, name = q("#bt-name").value.trim();
      if (access === "direct" && !(await sure(name))) return;
      go.disabled = true;
      const { data, error } = await S.sb.rpc("create_bot_token", { p_project: window.Project.id, p_name: name, p_access: access, p_days: Number(q("#bt-days").value) });
      if (error) { go.disabled = false; DS.toast($t("สร้างไม่สำเร็จ: ") + error.message, "error", 7000); return; }
      close(); load(); showToken(data);
    });
    d.showModal();
  });
  /** shown once; the database keeps only its hash */
  function showToken(token) {
    const d = document.createElement("dialog"), config = JSON.stringify({ mcpServers: { "industrial-aiot": { type: "http", url: address(), headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
    d.className = "ds-dialog bt-token";
    d.setAttribute("aria-label", $t("ข้อมูลเชื่อมต่อของบอต"));
    const line = (label, v, big) => `<div class="ds-field"><label>${label} ${big ? `<textarea class="ds-input" rows="10" readonly>${esc(v)}</textarea>` : `<input class="ds-input" readonly value="${esc(v)}">`}</label><button class="ds-btn sm" type="button" data-copy>${$t("คัดลอก")}</button></div>`;
    d.innerHTML = $t`<h2>ข้อมูลเชื่อมต่อของบอต</h2><div class="ds-dialog-body ds-grid"><div class="ds-blocked">โทเคนแสดงครั้งเดียว</div><h3 class="bt-h">OpenBot</h3>${line("Name", "industrial-aiot")}${line("Server URL", address())}${line("Header · Key", "Authorization")}${line("Header · Value", `Bearer ${token}`)}<h3 class="bt-h">JSON</h3>${line("mcpServers", config, true)}</div>
      <div class="ds-dialog-foot"><button class="ds-btn primary" type="button" data-no>ปิดหน้าต่าง</button></div>`;
    document.body.appendChild(d);
    d.addEventListener("click", async (e) => {
      if (e.target.closest("[data-no]")) { d.close(); d.remove(); return; }
      const b = e.target.closest("[data-copy]"), f = b?.parentElement.querySelector("input, textarea");
      if (!f) return;
      try { await navigator.clipboard.writeText(f.value); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch { f.select(); }
    });
    d.addEventListener("close", () => d.remove());
    d.showModal();
  }
  table.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bot-del]");
    if (!b || !(await DS.confirm({ title: $t`ลบบอต ${b.dataset.name}?`, body: $t("โทเคนใช้ไม่ได้ทันที"), okText: $t("ลบ"), danger: true }))) return;
    const { error } = await S.sb.rpc("delete_bot_token", { p_id: b.dataset.botDel });
    if (error) DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 7000);
    load();
  });

  // ---------------- requests waiting for a person ----------------
  const WHAT = { start: $t("เดินเครื่อง"), stop: $t("หยุดเครื่อง"), reset: $t("รีเซ็ต Alarm") };
  const textOf = (c) => `${c.machine_id} · ` + (c.kind === "node_output" ? `${c.device_id} ${c.tag_key} → ${Number(c.value) ? $t("เปิด") : $t("ปิด")}`
    : c.kind === "output" ? `${c.tag_key} → ${Number(c.value) ? $t("เปิด") : $t("ปิด")}` : c.kind === "setpoint" ? `${c.tag_key} = ${Number(c.value)}` : WHAT[c.kind]);
  async function poll() {
    clearTimeout(S.timer);
    const pid = window.Project?.id;
    if (!S.sb || S.off) { draw([]); return; }
    if (pid && atLeast("operator") && !document.hidden) {
      const { data, error } = await S.sb.from("bot_commands").select("id, bot_name, machine_id, kind, device_id, tag_key, value, reason").eq("project_id", pid).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("id").limit(5);
      if (missing(error)) { S.off = true; draw([]); return; }
      if (!error && pid === window.Project?.id) draw(data || []);
    } else if (!pid || !atLeast("operator")) draw([]);
    S.timer = setTimeout(poll, POLL_MS);
  }
  function draw(list) {
    const key = JSON.stringify(list);
    if (key === S.shown) return;                       // a button must not move away under the pointer
    S.shown = key;
    bar.hidden = !list.length;
    bar.innerHTML = list.map((c) => $t`<div class="bot-ask"><b>${esc(c.bot_name)}</b><span>${esc(textOf(c))}</span><em title="${esc(c.reason)}">${esc(c.reason)}</em><button class="ds-btn sm primary" type="button" data-bot-ok="${esc(c.id)}">อนุมัติ</button><button class="ds-btn sm" type="button" data-bot-no="${esc(c.id)}">ไม่อนุมัติ</button></div>`).join("");
    bar._list = list;
  }
  bar.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const yes = "botOk" in b.dataset, c = bar._list.find((x) => String(x.id) === (yes ? b.dataset.botOk : b.dataset.botNo));
    if (!c) return;
    if (yes && !(await DS.confirm({ title: $t("อนุมัติคำสั่งของบอต?"), body: `${c.bot_name}: ${c.reason}`, changes: [{ label: c.machine_id, from: "", to: textOf(c) }], okText: $t("อนุมัติ"), danger: c.kind === "stop" || c.kind === "start" }))) return;
    b.disabled = true;
    const { data, error } = await S.sb.rpc("decide_bot_command", { p_id: c.id, p_approve: yes });
    if (error) DS.toast(error.message, "error", 7000);
    else DS.toast(data === "sent" ? $t("ส่งคำสั่งแล้ว") : data === "rejected" ? $t("ไม่อนุมัติแล้ว") : $t("สั่งไม่สำเร็จ ดูที่ประวัติการใช้งาน"), data === "failed" ? "error" : "ok");
    S.shown = ""; poll();
  });

  // ---------------- wiring ----------------
  const start = (sb) => { S.sb = sb; S.off = false; poll(); if (!$("tab-projset").hidden) load(); };
  window.addEventListener("plc:context", (e) => start(e.detail.sb));
  window.addEventListener("plc:empty", (e) => start(e.detail.sb));
  window.addEventListener("plc:logout", () => { clearTimeout(S.timer); S.sb = null; draw([]); box.hidden = true; });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "projset") load(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.sb) poll(); });
})();
