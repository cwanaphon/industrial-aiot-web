/* Platform v3 phase 1: projects (docs/Platform_v3_Design.md §6, §9)
 *  - header project switcher (RPC my_projects). The machine list (app.js) shows only the chosen project's machines.
 *    Older database without my_projects(): the switcher stays hidden and everything works as in v2.
 *  - page ระบบ › โปรเจกต์ (#project):
 *      project info · devices (table gateways) + one-time token for a direct ESP32 (RPC create_device_token),
 *      enable / disable (set_gateway_enabled) · tag candidates (accept = insert plc_tags, dismiss = delete)
 *      · members (project_members_list / set_project_member) · audit log (project admins)
 *  The database decides every permission; the role here only hides buttons that would be refused.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = window.PlcW;
  const KEY = "plc.project";
  const RANK = { viewer: 1, operator: 2, engineer: 3, admin: 4 };
  const ROLE_TH = { viewer: $t("ผู้ชม"), operator: "Operator", engineer: "Engineer", admin: "Admin" };
  const ID_RE = /^[a-z0-9][a-z0-9_-]{2,31}$/;
  const MACHINE_RE = /^[a-z0-9_-]{1,50}$/;
  const TAG_RE = /^[a-z][a-z0-9_]{0,39}$/;
  const P = { sb: null, list: null, current: null, machines: [], devices: [], candidates: [], channel: null };

  const can = (min) => !!P.current && (RANK[P.current.role] || 0) >= RANK[min];
  const when = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-");

  // ---------------- projects of the user (called by app.js before the machine list) ----------------
  async function load(sb) {
    P.sb = sb;
    const { data, error } = await sb.rpc("my_projects");
    if (error) { P.list = null; P.current = null; $("project-pick").hidden = true; $("nav-project").hidden = true; return null; }
    P.list = data || [];
    const saved = localStorage.getItem(KEY);
    P.current = P.list.find((p) => p.project_id === saved) || P.list[0] || null;
    const sel = $("f-project");
    sel.innerHTML = P.list.map((p) => `<option value="${esc(p.project_id)}">${esc(p.org_name)} › ${esc(p.name)}</option>`).join("");
    if (P.current) sel.value = P.current.project_id;
    $("project-pick").hidden = P.list.length === 0;
    $("nav-project").hidden = false;
    return P.current?.project_id || null;
  }
  $("f-project").addEventListener("change", () => {
    P.current = (P.list || []).find((p) => p.project_id === $("f-project").value) || null;
    if (P.current) localStorage.setItem(KEY, P.current.project_id);
    window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));   // app.js reloads machines of this project
    if (window.__plcPage === "project") show();
  });

  window.Project = {
    load,
    get id() { return P.current?.project_id || null; },
    get role() { return P.current?.role || null; },
    get enabled() { return P.list !== null; },
    get sb() { return P.sb; },
    get name() { return P.current?.name || null; },
  };

  window.addEventListener("plc:empty", (e) => {
    P.sb = e.detail.sb;
    P.machines = [];
    if (window.__plcPage === "project") show();
  });
  window.addEventListener("plc:context", (e) => {
    P.sb = e.detail.sb;
    P.machines = e.detail.machines || [];
    if (window.__plcPage === "project") show();
  });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "project") show(); else hideToken(); });
  window.addEventListener("plc:logout", () => {
    hideToken();
    if (P.channel && P.sb) P.sb.removeChannel(P.channel);
    Object.assign(P, { sb: null, list: null, current: null, channel: null });
  });

  // ---------------- page ----------------
  async function show() {
    if (!P.sb) return;
    if (!P.list) {
      $("pj-info").innerHTML = $t`<div class="ds-blocked">ฐานข้อมูลยังเป็นรุ่น v2 (ไม่มีระบบโปรเจกต์) · ต้องรัน migration <code>20261218090000_projects.sql</code> ก่อน</div>`;
      ["pj-dev-sec", "pj-cand-sec", "pj-mem-sec", "pj-audit-sec"].forEach((id) => { $(id).hidden = true; });
      return;
    }
    if (!P.current) { renderWelcome(); return; }
    renderInfo();
    $("pj-dev-sec").hidden = !can("engineer");
    $("pj-cand-sec").hidden = false;
    $("pj-mem-sec").hidden = false;
    $("pj-audit-sec").hidden = !can("admin");
    $("pj-mem-form").hidden = !can("admin");
    $("pj-cand-hint").textContent = can("engineer") ? "" : $t("รับแท็กเข้าได้เฉพาะ Engineer ขึ้นไป");
    const jobs = [loadCandidates(), loadMembers()];
    if (can("engineer")) jobs.push(loadDevices());
    if (can("admin")) jobs.push(loadAudit());
    await Promise.all(jobs);
    subscribe();
  }

  // ---------------- new account: no project yet ----------------
  async function renderWelcome() {
    ["pj-dev-sec", "pj-cand-sec", "pj-mem-sec", "pj-audit-sec"].forEach((id) => { $(id).hidden = true; });
    const { data } = await P.sb.auth.getUser();
    const email = data?.user?.email || "";
    $("pj-info").innerHTML = $t`
      <h3 class="ds-sub">ยินดีต้อนรับ · คุณยังไม่ได้อยู่ในโปรเจกต์ใด</h3>
      <div class="ds-grid cols-2">
        <div class="ds-readout"><div class="ds-label">ทางที่ 1: เข้าร่วมโปรเจกต์ที่มีอยู่</div>
          <p style="margin:6px 0 0">ส่งอีเมล <code>${esc(email)}</code> ให้ผู้ดูแล (Admin) ของโปรเจกต์นั้น ให้เพิ่มคุณที่หน้า โปรเจกต์ › สมาชิก แล้วโหลดหน้าเว็บใหม่</p></div>
        <form class="ds-readout ds-grid" id="pj-ws-form">
          <div class="ds-label">ทางที่ 2: สร้างพื้นที่งานของคุณเอง</div>
          <div class="ds-field"><label for="pj-ws-org">ชื่อองค์กร / บริษัท / ทีม</label><input id="pj-ws-org" class="ds-input" maxlength="80" required></div>
          <div class="ds-field"><label for="pj-ws-name">ชื่อโปรเจกต์แรก</label><input id="pj-ws-name" class="ds-input" maxlength="80" required></div>
          <div class="ds-btn-row"><button class="ds-btn primary" type="submit">สร้างพื้นที่งาน</button></div>
          <p class="ds-hint" style="margin:0">คุณจะเป็นผู้ดูแล (Admin) ของโปรเจกต์นี้ · ข้อมูลแยกจากโปรเจกต์อื่นทั้งหมด · สร้างได้ไม่เกิน 3 องค์กรต่อบัญชี</p>
        </form>
      </div>`;
    $("pj-ws-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const org = $("pj-ws-org").value.trim(), name = $("pj-ws-name").value.trim();
      if (!org || !name) return;
      const btn = e.target.querySelector("button"); btn.disabled = true;
      const { data: pid, error } = await P.sb.rpc("create_my_workspace", { p_org_name: org, p_project_name: name });
      btn.disabled = false;
      if (error) { DS.toast($t("สร้างไม่สำเร็จ: ") + error.message, "error", 8000); return; }
      localStorage.setItem(KEY, pid);
      await load(P.sb);
      DS.toast($t`สร้าง ${name} แล้ว · ขั้นต่อไป: เพิ่มอุปกรณ์ต่อตรงเพื่อรับโทเคน`, "ok", 7000);
      window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));
      show();
    });
  }

  function renderInfo() {
    const p = P.current;
    $("pj-info").innerHTML = $t`
      <div class="ds-grid cols-3">
        <div class="ds-readout"><div class="ds-label">องค์กร</div><div class="ds-v ds-v-text">${esc(p.org_name)} <code>${esc(p.org_slug)}</code></div></div>
        <div class="ds-readout"><div class="ds-label">โปรเจกต์</div><div class="ds-v ds-v-text">${esc(p.name)} <code>${esc(p.slug)}</code></div></div>
        <div class="ds-readout"><div class="ds-label">สิทธิ์ของคุณในโปรเจกต์นี้</div><div class="ds-v ds-v-text">${esc(ROLE_TH[p.role] || p.role)}</div></div>
      </div>
      <p class="ds-hint">เครื่อง ${P.machines.length} เครื่อง · เขตเวลา ${esc(p.timezone)} · คนที่ไม่ได้เป็นสมาชิกโปรเจกต์นี้มองไม่เห็นข้อมูลของโปรเจกต์</p>`;
  }

  function subscribe() {
    if (P.channel) P.sb.removeChannel(P.channel);
    P.channel = P.sb.channel("project-candidates")
      .on("postgres_changes", { event: "*", schema: "public", table: "tag_candidates" }, () => { if (window.__plcPage === "project") loadCandidates(); })
      .subscribe();
  }

  // ---------------- devices ----------------
  async function loadDevices() {
    const { data, error } = await P.sb.from("gateways")
      .select("gateway_id, machine_id, kind, label, enabled, created_at, key_set_at, last_seen_at")
      .eq("project_id", P.current.project_id).order("gateway_id");
    const body = $("pj-dev-table").tBodies[0];
    if (error) { body.innerHTML = $t`<tr><td colspan="7"><div class="ds-empty">อ่านรายการอุปกรณ์ไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    P.devices = data || [];
    body.innerHTML = P.devices.length ? P.devices.map((d) => {
      const online = d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 60000;
      return $t`<tr class="${d.enabled ? "" : "is-off"}">
        <td class="mono">${esc(d.gateway_id)}</td>
        <td>${d.kind === "direct" ? $t("ต่อตรง (โทเคน)") : "Gateway PLC"}</td>
        <td class="mono">${esc(d.machine_id)}</td><td>${esc(d.label || "-")}</td>
        <td>${d.enabled ? (online ? $t`<span class="ds-state run">ส่งข้อมูลอยู่</span>` : $t`<span class="ds-state idle">เปิดใช้</span>`) : $t`<span class="ds-state stop">ปิดใช้</span>`}</td>
        <td class="num">${when(d.last_seen_at)}</td>
        <td class="ds-row-actions">
          <button class="ds-btn sm" type="button" data-rotate="${esc(d.gateway_id)}">ออกโทเคนใหม่</button>
          <button class="ds-btn sm ghost" type="button" data-enable="${esc(d.gateway_id)}" data-to="${d.enabled ? "0" : "1"}">${d.enabled ? $t("ปิดใช้") : $t("เปิดใช้")}</button></td></tr>`;
    }).join("") : $t`<tr><td colspan="7"><div class="ds-empty">ยังไม่มีอุปกรณ์ในโปรเจกต์นี้ · กด + เพิ่มอุปกรณ์ต่อตรง</div></td></tr>`;
  }

  function fillMachineSelect() {
    $("pj-dev-machine").innerHTML = P.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("")
      + $t`<option value="__new">+ เครื่องใหม่แบบต่อตรง…</option>`;
    $("pj-dev-machine").value = P.machines.find((m) => m.protocol === "direct")?.machine_id || "__new";
    toggleNewMachine();
  }
  function toggleNewMachine() { $("pj-dev-newm").hidden = $("pj-dev-machine").value !== "__new"; }
  $("pj-dev-machine").addEventListener("change", toggleNewMachine);
  $("pj-dev-new").addEventListener("click", () => { $("pj-dev-form").hidden = false; fillMachineSelect(); $("pj-dev-id").focus(); });
  $("pj-dev-cancel").addEventListener("click", () => { $("pj-dev-form").hidden = true; $("pj-dev-form").reset(); });

  $("pj-dev-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("pj-dev-id").value.trim().toLowerCase();
    if (!ID_RE.test(id)) { DS.toast($t("รหัสอุปกรณ์: a-z 0-9 - _ ยาว 3–32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข"), "error", 6000); $("pj-dev-id").focus(); return; }
    if (P.devices.some((d) => d.gateway_id === id)) { DS.toast($t`มี ${id} แล้ว · ใช้รหัสอื่น หรือกด ออกโทเคนใหม่ ในตาราง`, "error", 6000); return; }
    let machine = $("pj-dev-machine").value;
    const label = $("pj-dev-label").value.trim();
    if (machine === "__new") {
      machine = $("pj-dev-mid").value.trim().toLowerCase();
      const name = $("pj-dev-mname").value.trim() || machine;
      if (!MACHINE_RE.test(machine)) { DS.toast($t("รหัสเครื่อง: a-z 0-9 - _ ไม่เกิน 50 ตัว"), "error"); $("pj-dev-mid").focus(); return; }
      const ok = await DS.confirm({ title: $t`สร้างเครื่อง ${machine} และอุปกรณ์ ${id}`, body: $t("เครื่องแบบต่อตรงไม่มี PLC: อุปกรณ์ส่งค่าด้วยชื่อแท็กเอง โทเคนแสดงครั้งเดียว"),
        changes: [{ label: $t("โปรเจกต์"), from: "-", to: P.current.name }, { label: $t("เครื่องใหม่"), from: "-", to: `${machine} (${name})` }], okText: $t("สร้าง") });
      if (!ok) return;
      const { error } = await P.sb.from("machines").insert({
        machine_id: machine, machine_name: name, protocol: "direct", plc_model: $t("ESP32 (ต่อตรง)"), project_id: P.current.project_id,
      });
      if (error) { DS.toast($t("สร้างเครื่องไม่สำเร็จ: ") + error.message, "error", 8000); return; }
      window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: machine } }));
    } else {
      const ok = await DS.confirm({ title: $t`สร้างอุปกรณ์ต่อตรง ${id}`, body: $t("โทเคนแสดงครั้งเดียว เตรียมคัดลอกไปพิมพ์ที่ Serial Monitor ของบอร์ด"),
        changes: [{ label: $t("เครื่อง"), from: "-", to: machine }], okText: $t("สร้างโทเคน") });
      if (!ok) return;
    }
    await issueToken(id, machine, label);
  });

  async function issueToken(id, machine, label) {
    const { data, error } = await P.sb.rpc("create_device_token", { p_device_id: id, p_machine_id: machine, p_label: label || null });
    if (error) { DS.toast($t("สร้างโทเคนไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    showToken(id, String(data || ""));
    $("pj-dev-form").hidden = true; $("pj-dev-form").reset();
    loadDevices();
  }

  $("pj-dev-table").addEventListener("click", async (e) => {
    const r = e.target.closest("[data-rotate]");
    if (r) {
      const d = P.devices.find((x) => x.gateway_id === r.dataset.rotate);
      if (!d) return;
      const gateway = d.kind !== "direct";
      const ok = await DS.confirm({ title: $t`ออกโทเคนใหม่ให้ ${d.gateway_id}?`,
        body: $t("โทเคนเดิมใช้ไม่ได้ทันที อุปกรณ์จะส่งข้อมูลไม่ได้จนกว่าจะพิมพ์โทเคนใหม่") + (gateway ? $t(" · Gateway PLC ใช้คีย์แบบเดิม: ออกที่หน้า ผู้ใช้ & สิทธิ์ › คีย์ของ Gateway") : ""),
        changes: [{ label: $t("โทเคน"), from: $t("เดิม"), to: $t("ใหม่") }], okText: $t("ออกโทเคนใหม่"), danger: true });
      if (!ok) return;
      if (gateway) { location.hash = "#users"; return; }
      issueToken(d.gateway_id, d.machine_id, d.label);
      return;
    }
    const b = e.target.closest("[data-enable]");
    if (!b) return;
    const to = b.dataset.to === "1", id = b.dataset.enable;
    const ok = await DS.confirm({ title: $t`${to ? $t("เปิด") : $t("ปิด")}ใช้อุปกรณ์ ${id}?`,
      body: to ? $t("อุปกรณ์ส่งข้อมูลได้อีกครั้งด้วยโทเคนเดิม") : $t("ข้อมูลจากอุปกรณ์นี้จะถูกปฏิเสธทันที ใช้เมื่ออุปกรณ์หายหรือโทเคนรั่ว"),
      changes: [{ label: id, from: to ? $t("ปิดใช้") : $t("เปิดใช้"), to: to ? $t("เปิดใช้") : $t("ปิดใช้") }], okText: to ? $t("เปิดใช้") : $t("ปิดใช้"), danger: !to });
    if (!ok) return;
    const { error } = await P.sb.rpc("set_gateway_enabled", { p_gateway_id: id, p_enabled: to });
    if (error) { DS.toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast($t`${to ? $t("เปิด") : $t("ปิด")}ใช้ ${id} แล้ว`, "ok");
    loadDevices();
  });

  // the token, once (value property only, never written into the HTML)
  function showToken(id, token) {
    const url = (window.APP_CONFIG?.SUPABASE_URL || "https://<project-ref>.supabase.co") + "/functions/v1/ingest";
    const box = $("pj-token");
    box.hidden = false;
    box.innerHTML = $t`<div class="ds-key-once" role="alert">
      <h3 class="ds-sub">โทเคนของ <code>${esc(id)}</code> — แสดงครั้งเดียว</h3>
      <div class="ds-input-unit"><input class="ds-input ds-key-input" id="pj-token-val" readonly aria-label="โทเคนของอุปกรณ์ ${esc(id)}">
        <button class="ds-btn primary" type="button" id="pj-token-copy">คัดลอก</button></div>
      <ol class="ds-list">
        <li>ติดตั้งเฟิร์มแวร์ AiotNode ลง ESP32 (หน้า ออกแบบอุปกรณ์ › ติดตั้งลงบอร์ด) หรือใช้ไลบรารี AiotClient</li>
        <li>เปิด Serial Monitor (115200, Newline) แล้วพิมพ์ <code>set ssid …</code> และ <code>set pass …</code></li>
        <li>พิมพ์ <code>set token &lt;โทเคนด้านบน&gt;</code></li>
        <li>พิมพ์ <code>set url ${esc(url)}</code></li>
        <li>ค่าแรกที่ส่งมาจะขึ้นในตาราง แท็กรอยืนยัน ด้านล่าง กด รับเข้า แล้วค่าจึงเริ่มถูกบันทึก</li>
      </ol>
      <p class="ds-blocked">ระบบเก็บเฉพาะค่าแฮช ปิดกล่องนี้แล้วดูโทเคนซ้ำไม่ได้ ถ้าทำหายให้กด ออกโทเคนใหม่ · ห้ามส่งโทเคนทางแชตหรือเก็บในไฟล์ที่อัปโหลด</p>
      <div><button class="ds-btn" type="button" id="pj-token-hide">คัดลอกแล้ว ซ่อนโทเคน</button></div></div>`;
    $("pj-token-val").value = token;
    $("pj-token-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(token); }
      catch (_) { $("pj-token-val").select(); document.execCommand("copy"); }
      DS.toast($t("คัดลอกโทเคนแล้ว"), "ok");
    });
    $("pj-token-hide").addEventListener("click", hideToken);
    $("pj-token-copy").focus();
  }
  function hideToken() { const b = $("pj-token"); if (b) { b.innerHTML = ""; b.hidden = true; } }

  // ---------------- tag candidates ----------------
  async function loadCandidates() {
    const ids = P.machines.map((m) => m.machine_id);
    const body = $("pj-cand-table").tBodies[0];
    if (!ids.length) { body.innerHTML = $t`<tr><td colspan="6"><div class="ds-empty">ยังไม่มีเครื่องในโปรเจกต์นี้</div></td></tr>`; return; }
    const { data, error } = await P.sb.from("tag_candidates").select("*").in("machine_id", ids).order("machine_id").order("tag_key");
    if (error) { body.innerHTML = $t`<tr><td colspan="6"><div class="ds-empty">อ่านไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    P.candidates = data || [];
    const eng = can("engineer");
    body.innerHTML = P.candidates.length ? P.candidates.map((c, i) => `<tr>
        <td class="mono">${esc(c.machine_id)}</td><td class="mono">${esc(c.tag_key)}</td>
        <td class="num">${esc(JSON.stringify(c.last_value))}</td><td class="num">${esc(String(c.seen_count))} · ${when(c.last_seen)}</td>
        <td>${eng ? $t`<div class="ds-input-unit">
            <input class="ds-input" data-name="${i}" maxlength="60" style="min-width:180px" placeholder="ชื่อไทย" aria-label="ชื่อแท็ก ${esc(c.tag_key)}">
            <input class="ds-input" data-unit="${i}" maxlength="12" placeholder="หน่วย" style="min-width:70px;max-width:90px" aria-label="หน่วยของ ${esc(c.tag_key)}">
            <select class="ds-select" data-type="${i}" aria-label="ชนิดค่าของ ${esc(c.tag_key)}"><option value="float32">ตัวเลข</option><option value="bool">เปิด/ปิด</option></select></div>` : "-"}</td>
        <td class="ds-row-actions">${eng ? $t`<button class="ds-btn sm primary" type="button" data-accept="${i}">รับเข้า</button>
            <button class="ds-btn sm ghost" type="button" data-dismiss="${i}">ทิ้ง</button>` : ""}</td></tr>`).join("")
      : $t`<tr><td colspan="6"><div class="ds-empty">ไม่มีแท็กรอยืนยัน · เมื่ออุปกรณ์ส่งชื่อค่าที่ยังไม่รู้จัก จะขึ้นที่นี่</div></td></tr>`;
  }

  $("pj-cand-table").addEventListener("click", async (e) => {
    const a = e.target.closest("[data-accept]"), d = e.target.closest("[data-dismiss]");
    if (!a && !d) return;
    const c = P.candidates[Number((a || d).dataset.accept ?? (a || d).dataset.dismiss)];
    if (!c) return;
    if (d) {
      const ok = await DS.confirm({ title: $t`ทิ้ง ${c.tag_key}?`, body: $t("ถ้าอุปกรณ์ยังส่งชื่อนี้มา จะกลับมาขึ้นในรายการอีก"), okText: $t("ทิ้ง") });
      if (!ok) return;
      const { error } = await P.sb.from("tag_candidates").delete().eq("machine_id", c.machine_id).eq("tag_key", c.tag_key);
      if (error) { DS.toast($t("ทิ้งไม่สำเร็จ: ") + error.message, "error", 7000); return; }
      loadCandidates();
      return;
    }
    const i = a.dataset.accept;
    const q = (s) => $("pj-cand-table").querySelector(s);
    const name = q(`[data-name="${i}"]`).value.trim() || c.tag_key;
    const unit = q(`[data-unit="${i}"]`).value.trim();
    const type = q(`[data-type="${i}"]`).value;
    if (!TAG_RE.test(c.tag_key)) return;
    const { error } = await P.sb.from("plc_tags").insert({
      machine_id: c.machine_id, tag_key: c.tag_key, name_th: name, device: null, io_type: type === "bool" ? "input" : "analog",
      data_type: type, unit, decimals: type === "bool" ? 0 : 2, display: type === "bool" ? "lamp" : "number", enabled: true,
    });
    if (error) { DS.toast($t("รับแท็กไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    DS.toast($t`รับ ${c.tag_key} เข้า ${c.machine_id} แล้ว · ค่าถัดไปจะถูกบันทึก ตั้งช่วง Alarm ได้ที่ อุปกรณ์ & ขา PLC`, "ok", 6000);
    loadCandidates();
  });

  // ---------------- members ----------------
  async function loadMembers() {
    const { data, error } = await P.sb.rpc("project_members_list", { p_project: P.current.project_id });
    const body = $("pj-mem-table").tBodies[0];
    if (error) { body.innerHTML = $t`<tr><td colspan="4"><div class="ds-empty">อ่านไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    const admin = can("admin");
    body.innerHTML = (data || []).map((m) => `<tr><td>${esc(m.email)}</td><td>${esc(ROLE_TH[m.role] || m.role)}</td>
        <td class="num">${when(m.granted_at)} · ${esc(m.granted_by || "-")}</td>
        <td class="ds-row-actions">${admin ? $t`<button class="ds-btn sm ghost" type="button" data-remove="${esc(m.email)}">นำออก</button>` : ""}</td></tr>`).join("")
      || $t`<tr><td colspan="4"><div class="ds-empty">ไม่มีสมาชิก</div></td></tr>`;
  }
  async function setMember(email, role) {
    const { error } = await P.sb.rpc("set_project_member", { p_project: P.current.project_id, p_email: email, p_role: role });
    if (error) { DS.toast($t("ไม่สำเร็จ: ") + error.message, "error", 8000); return false; }
    loadMembers();
    return true;
  }
  $("pj-mem-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("pj-mem-email").value.trim().toLowerCase(), role = $("pj-mem-role").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { DS.toast($t("อีเมลไม่ถูกต้อง"), "error"); return; }
    const ok = await DS.confirm({ title: $t("เพิ่ม/เปลี่ยนสิทธิ์สมาชิก"), body: $t`ในโปรเจกต์ ${P.current.name} · มีผลเมื่อผู้ใช้โหลดหน้าเว็บใหม่`,
      changes: [{ label: email, from: "-", to: ROLE_TH[role] }], okText: $t("บันทึก") });
    if (ok && await setMember(email, role)) { DS.toast($t`${email} เป็น ${ROLE_TH[role]} ในโปรเจกต์นี้แล้ว`, "ok"); $("pj-mem-form").reset(); }
  });
  $("pj-mem-table").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    const ok = await DS.confirm({ title: $t`นำ ${b.dataset.remove} ออกจากโปรเจกต์?`, body: $t("ผู้ใช้จะมองไม่เห็นข้อมูลของโปรเจกต์นี้ทันที (บัญชียังอยู่)"), okText: $t("นำออก"), danger: true });
    if (ok && await setMember(b.dataset.remove, null)) DS.toast($t("นำออกแล้ว"), "ok");
  });

  // ---------------- audit log (project admins) ----------------
  const ACTION_TH = {
    "machines.insert": $t("เพิ่มเครื่อง"), "machines.update": $t("แก้เครื่อง"), "machines.delete": $t("ลบเครื่อง"),
    "plc_tags.insert": $t("เพิ่มแท็ก"), "plc_tags.update": $t("แก้แท็ก"), "plc_tags.delete": $t("ลบแท็ก"),
    "project_members.insert": $t("เพิ่มสมาชิก"), "project_members.update": $t("เปลี่ยนสิทธิ์"), "project_members.delete": $t("นำสมาชิกออก"),
    "gateways.update": $t("แก้อุปกรณ์"), "gateways.delete": $t("ลบอุปกรณ์"), "device.create": $t("สร้างอุปกรณ์"), "device.rotate_key": $t("ออกคีย์/โทเคนใหม่"),
    "device.machines": $t("แก้เครื่องของอุปกรณ์"), "machine.control": $t("เปิด/ปิดการควบคุม"), "project.create": $t("สร้างโปรเจกต์"), "project.settings": $t("ตั้งค่าโปรเจกต์"),
  };
  async function loadAudit() {
    const { data, error } = await P.sb.from("audit_log").select("at, email, action, target")
      .eq("project_id", P.current.project_id).order("at", { ascending: false }).limit(100);
    const body = $("pj-audit-table").tBodies[0];
    if (error) { body.innerHTML = $t`<tr><td colspan="4"><div class="ds-empty">อ่านไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    body.innerHTML = (data || []).map((a) => `<tr><td class="num">${when(a.at)}</td><td>${esc(a.email || $t("ระบบ"))}</td>
        <td>${esc(ACTION_TH[a.action] || a.action)}</td><td class="mono">${esc(a.target || "-")}</td></tr>`).join("")
      || $t`<tr><td colspan="4"><div class="ds-empty">ยังไม่มีบันทึก</div></td></tr>`;
  }
})();
