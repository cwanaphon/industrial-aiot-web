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
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const P = { sb: null, list: null, current: null, machines: [], devices: [], candidates: [], channel: null, boot: read(KEY) || "" };

  const can = (min) => !!P.current && (RANK[P.current.role] || 0) >= RANK[min];
  const when = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-");

  // ---------------- projects of the user (called by app.js before the machine list) ----------------
  async function load(sb) {
    P.sb = sb;
    const { data, error } = await sb.rpc("my_projects");
    if (error) { P.list = null; P.current = null; $("project-pick").hidden = true; $("nav-project").hidden = true; return null; }
    P.list = data || [];
    const saved = read(KEY);
    P.current = P.list.find((p) => p.project_id === saved) || P.list[0] || null;
    const sel = $("f-project");
    sel.innerHTML = P.list.map((p) => `<option value="${esc(p.project_id)}">${esc(p.org_name)} › ${esc(p.name)}</option>`).join("");
    if (P.current) sel.value = P.current.project_id;
    $("project-pick").hidden = P.list.length === 0;
    $("nav-project").hidden = false;
    return P.current?.project_id || null;
  }
  $("f-project").addEventListener("change", async () => { if (!(await reopen($("f-project").value))) $("f-project").value = P.current?.project_id || ""; });

  // ---------------- one project at a time ----------------
  // Nothing of one project may show in another. The page loads again when the project changes, so no module keeps old rows,
  // and what the browser keeps for a project (drawing, written code, simulated values) has the project in its key.
  const OWN = ["plc.builder.v3", "plc.builder.v2", "plc.code", "plc.sim"];
  const again = () => location.reload();
  /** a drawing without any part (the designer saves one as soon as it starts) or nothing at all: may be replaced */
  const empty = (text) => { if (text === null) return true; try { const d = JSON.parse(text); return "boardId" in d && !d.parts?.length && !d.plcDesign?.devices?.length; } catch { return false; } };
  /** Opens another project. false = the user stays because of unsaved changes */
  async function reopen(id) {
    if (window.DashEdit?.editing && !(await DS.confirm({ title: $t("ทิ้งการแก้ไข?"), body: $t("ยังไม่ได้บันทึกการแก้ไขบนหน้านี้"), okText: $t("เปลี่ยนโปรเจกต์"), danger: true }))) return false;
    localStorage.setItem(KEY, id);
    sessionStorage.setItem("plc.open", "1");
    if (/^#(dash|machine)\//.test(location.hash)) history.replaceState(null, "", "#plant");       // a machine or dashboard of the project that is left
    window.Project.again();
    return true;
  }
  /** Called once the project is chosen. Drawings from before projects had their own go to the oldest project.
   *  true = this page started for another project and loads again */
  async function settle() {
    const id = P.current?.project_id;
    if (!id) return false;
    let moved = false;
    const old = OWN.filter((k) => read(k) !== null);
    if (old.length) {
      const { data, error } = P.list.length > 1 ? await P.sb.from("projects").select("id").order("created_at").limit(1) : { data: [{ id }] };
      const owner = data?.[0]?.id;
      if (!error && owner) for (const k of old) {
        if (!empty(read(`${k}:${owner}`))) continue;
        try { localStorage.setItem(`${k}:${owner}`, read(k)); localStorage.removeItem(k); moved ||= owner === id; } catch { /* storage full: stays where it is */ }
      }
    }
    if (read(KEY) !== id || (P.boot === id && !moved)) return false;
    window.Project.again();
    return true;
  }

  window.Project = {
    load,
    get list() { return P.list; },
    /** the project chosen on the start page, before anything of a project was loaded */
    use(id) { P.current = (P.list || []).find((p) => p.project_id === id) || P.current; if (P.current) { localStorage.setItem(KEY, P.current.project_id); $("f-project").value = P.current.project_id; } },
    reopen, settle, again,
    /** the name under which this browser keeps something that belongs to the project */
    key: (base) => (P.boot ? `${base}:${P.boot}` : base),
    get boot() { return P.boot; },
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
      ["pj-dev-sec", "pj-cand-sec", "pj-mem-sec"].forEach((id) => { $(id).hidden = true; });
      return;
    }
    if (!P.current) { window.Hub.open(); return; }      // no project yet: the start page
    renderInfo();
    $("pj-dev-sec").hidden = !can("engineer");
    $("pj-cand-sec").hidden = false;
    $("pj-mem-sec").hidden = false;
    $("pj-mem-form").hidden = !can("admin");
    $("pj-cand-hint").textContent = can("engineer") ? "" : $t("รับแท็กเข้าได้เฉพาะ Engineer ขึ้นไป");
    const jobs = [loadCandidates(), loadMembers()];
    if (can("engineer")) jobs.push(loadDevices());
    await Promise.all(jobs);
    subscribe();
  }

  function renderInfo() {
    const p = P.current;
    $("pj-info").innerHTML = $t`
      <div class="ds-grid cols-3">
        <div class="ds-readout"><div class="ds-label">องค์กร</div><div class="ds-v ds-v-text">${esc(p.org_name)} <code>${esc(p.org_slug)}</code></div></div>
        <div class="ds-readout"><div class="ds-label">โปรเจกต์</div><div class="ds-v ds-v-text">${esc(p.name)} <code>${esc(p.slug)}</code></div></div>
        <div class="ds-readout"><div class="ds-label">สิทธิ์ของคุณในโปรเจกต์นี้</div><div class="ds-v ds-v-text">${esc(ROLE_TH[p.role] || p.role)}</div></div>
      </div>
      <p class="ds-hint">เครื่อง ${P.machines.length} เครื่อง · เขตเวลา ${esc(p.timezone)}</p>`;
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
          <button class="ds-btn sm ghost" type="button" data-enable="${esc(d.gateway_id)}" data-to="${d.enabled ? "0" : "1"}">${d.enabled ? $t("ปิดการใช้งาน") : $t("เปิดการใช้งาน")}</button>
          <button class="ds-btn sm ghost danger" type="button" data-del-dev="${esc(d.gateway_id)}">ลบ</button></td></tr>`;
    }).join("") : $t`<tr><td colspan="7"><div class="ds-empty">ยังไม่มีอุปกรณ์ในโปรเจกต์นี้</div></td></tr>`;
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
      const ok = await DS.confirm({ title: $t`สร้างเครื่อง ${machine} และอุปกรณ์ ${id}`, body: $t("โทเคนแสดงครั้งเดียว"),
        changes: [{ label: $t("โปรเจกต์"), from: "-", to: P.current.name }, { label: $t("เครื่องใหม่"), from: "-", to: `${machine} (${name})` }], okText: $t("สร้าง") });
      if (!ok) return;
      const { error } = await P.sb.from("machines").insert({
        machine_id: machine, machine_name: name, protocol: "direct", plc_model: $t("ESP32 (ต่อตรง)"), project_id: P.current.project_id,
      });
      if (error) { DS.toast($t("สร้างเครื่องไม่สำเร็จ: ") + error.message, "error", 8000); return; }
      window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: machine } }));
    } else {
      const ok = await DS.confirm({ title: $t`สร้างอุปกรณ์ต่อตรง ${id}`, body: $t("โทเคนแสดงครั้งเดียว"),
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
        body: $t("โทเคนเดิมใช้ไม่ได้ทันที") + (gateway ? $t(" · Gateway PLC ใช้คีย์แบบเดิม: ออกที่หน้า ผู้ใช้ & สิทธิ์ › คีย์ของ Gateway") : ""),
        changes: [{ label: $t("โทเคน"), from: $t("เดิม"), to: $t("ใหม่") }], okText: $t("ออกโทเคนใหม่"), danger: true });
      if (!ok) return;
      if (gateway) { location.hash = "#users"; return; }
      issueToken(d.gateway_id, d.machine_id, d.label);
      return;
    }
    const x = e.target.closest("[data-del-dev]");
    if (x) {
      const id = x.dataset.delDev;
      if (!(await DS.confirm({ title: $t`ลบอุปกรณ์ ${id}?`, body: $t("โทเคนใช้ไม่ได้ทันที · ข้อมูลของเครื่องยังอยู่"), okText: $t("ลบ"), danger: true }))) return;
      const { error } = await P.sb.rpc("delete_device", { p_gateway_id: id });
      if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 7000); return; }
      DS.toast($t`ลบ ${id} แล้ว`, "ok");
      loadDevices();
      return;
    }
    const b = e.target.closest("[data-enable]");
    if (!b) return;
    const to = b.dataset.to === "1", id = b.dataset.enable;
    const ok = await DS.confirm({ title: $t`${to ? $t("เปิด") : $t("ปิด")}ใช้อุปกรณ์ ${id}?`,
      body: to ? $t("อุปกรณ์ส่งข้อมูลได้อีกครั้งด้วยโทเคนเดิม") : $t("ข้อมูลจากอุปกรณ์นี้จะถูกปฏิเสธทันที"),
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
        <li>Serial Monitor 115200: <code>set ssid …</code> · <code>set pass …</code></li>
        <li><code>set token …</code></li>
        <li><code>set url ${esc(url)}</code></li>
      </ol>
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
      : $t`<tr><td colspan="6"><div class="ds-empty">ไม่มีแท็กรอยืนยัน</div></td></tr>`;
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
    const [{ data, error }, who] = await Promise.all([P.sb.rpc("project_members_list", { p_project: P.current.project_id }), window.Profile.people(P.sb)]);
    const body = $("pj-mem-table").tBodies[0];
    if (error) { body.innerHTML = $t`<tr><td colspan="4"><div class="ds-empty">อ่านไม่ได้: ${esc(error.message)}</div></td></tr>`; return; }
    const admin = can("admin");
    body.innerHTML = (data || []).map((m) => `<tr><td>${window.Profile.person(m.email, who.get(m.user_id))}</td><td>${esc(ROLE_TH[m.role] || m.role)}</td>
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
})();
