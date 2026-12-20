/* Control page for ESP32 direct devices (AiotNode): switch outputs in mode "remote" and update firmware over the cloud.
 * Safety (AGENTS.md rule 1b): only parts set to "สั่งจากเว็บ" in the saved design, machine control enabled, operators,
 * every command audited (RPC set_node_output). The board turns a remote output off after 30 s without the cloud.
 * While this page is open it calls node_live every minute: the boards send every 3 s instead of 10 s, so a command
 * shows within ~3 s and the free Supabase quota is spent only while someone is watching.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = (t, k, ms) => (window.DS?.toast ? DS.toast(t, k, ms) : alert(t));
  const sb = () => window.Project?.sb;
  const role = () => window.Project?.role || "viewer";
  const RANK = { viewer: 0, operator: 1, engineer: 2, admin: 3 };
  const atLeast = (r) => (RANK[role()] ?? 0) >= RANK[r];
  const PART_TH = { led_builtin: $t("LED บนบอร์ด"), led: "LED", relay: $t("รีเลย์"), buzzer: $t("บัซเซอร์") };
  const OUT_TYPES = Object.keys(PART_TH);
  const POLL_MS = 3000, LIVE_MS = 60000, ONLINE_S = 30;

  const S = { devices: [], machines: new Map(), latest: new Map(), releases: [], chips: true, timer: 0, liveAt: 0, busy: false, missingCols: false };
  const isOpen = () => window.__plcPage === "nodectl" && !document.hidden;

  const remoteParts = (d) => (d.node_config?.parts || [])
    .filter((p) => p.mode === "remote" && OUT_TYPES.includes(p.type))
    .map((p) => ({ type: p.type, key: (p.keys || [])[0] || p.tags?.[0]?.key, name: p.tags?.[0]?.name || p.view?.tags?.[0]?.name }))
    .filter((p) => p.key);

  /** The newest firmware file made for a board's chip (newest first in the list). */
  const newestFor = (releases, chip) => releases.find((r) => (r.chip || "esp32") === (chip || "esp32"));

  async function load() {
    const c = sb();
    if (!c || !window.Project?.id) { render(); return; }
    const devices = (cols) => c.from("gateways")
      .select("gateway_id, machine_id, label, last_seen_at, node_config, node_out, node_out_version, node_out_at, node_live_until, fw_version, fw_target" + cols)
      .eq("project_id", window.Project.id).eq("kind", "direct").order("gateway_id");
    let r = await devices(S.chips ? ", fw_chip" : "");
    if (r.error && S.chips) { r = await devices(""); S.chips = !!r.error; }   // before migration 20261219110000: every board is a classic ESP32
    S.missingCols = !!r.error;
    if (r.error) r = { data: [] };
    S.devices = r.data || [];
    const ids = [...new Set(S.devices.map((d) => d.machine_id).filter(Boolean))];
    if (ids.length) {
      const m = await c.from("machines").select("machine_id, machine_name, cmd_enabled").in("machine_id", ids);
      S.machines = new Map((m.data || []).map((x) => [x.machine_id, x]));
      const rows = await Promise.all(ids.map((id) => c.from("telemetry").select("tag_values, received_at")
        .eq("machine_id", id).order("received_at", { ascending: false }).limit(1).maybeSingle()));
      S.latest = new Map(ids.map((id, i) => [id, rows[i].data || null]));
    }
    if (atLeast("engineer")) {
      const files = (cols) => c.from("firmware_releases").select("version, created_at" + cols).order("created_at", { ascending: false }).limit(50);
      S.releases = (await files(S.chips ? ", chip" : "")).data || [];
    }
    render();
  }

  async function keepLive(force) {
    if (!atLeast("operator") || (!force && Date.now() - S.liveAt < LIVE_MS)) return;
    S.liveAt = Date.now();
    for (const d of S.devices) if (remoteParts(d).length) await sb().rpc("node_live", { p_device_id: d.gateway_id });
  }

  const ago = (iso) => {
    if (!iso) return null;
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    return s < 60 ? $t`${s} วินาทีที่แล้ว` : s < 3600 ? $t`${Math.round(s / 60)} นาทีที่แล้ว` : new Date(iso).toLocaleString(I18n.locale, { hour12: false });
  };

  function card(d) {
    const m = S.machines.get(d.machine_id);
    const online = d.last_seen_at && (Date.now() - Date.parse(d.last_seen_at)) / 1000 < ONLINE_S;
    const vals = S.latest.get(d.machine_id)?.tag_values || {};
    const outs = remoteParts(d);
    const want = d.node_out || {};
    const canCmd = atLeast("operator") && m?.cmd_enabled && online;
    const why = !atLeast("operator") ? $t("ต้องเป็น operator ขึ้นไป") : !m?.cmd_enabled ? $t("เครื่องนี้ยังไม่เปิดการควบคุมจากเว็บ") : !online ? $t("บอร์ดออฟไลน์") : "";
    const rows = outs.map((p) => {
      const w = want[p.key] === true;
      const cur = vals[p.key];
      const curOn = cur === true || cur === 1;
      const pending = cur === undefined ? $t("ยังไม่มีค่าจากบอร์ด") : curOn !== w ? $t("รอบอร์ดยืนยัน…") : "";
      return $t`<div class="ds-fp-out nc-out" data-dev="${esc(d.gateway_id)}" data-key="${esc(p.key)}">
        <span class="ds-bit ${curOn ? "on" : ""}"><i aria-hidden="true"></i><b>${esc(p.key)}</b> ${esc(p.name || PART_TH[p.type])}
          <em>${cur === undefined ? "-" : curOn ? $t("เปิด (ON)") : $t("ปิด (OFF)")}${pending ? ` · ${pending}` : ""}</em></span>
        <span class="ds-btn-row">
          <button class="ds-btn sm" type="button" data-on="1" ${canCmd ? "" : `disabled title="${esc(why)}"`} aria-pressed="${w}">เปิด</button>
          <button class="ds-btn sm" type="button" data-on="0" ${canCmd ? "" : `disabled title="${esc(why)}"`} aria-pressed="${!w}">ปิด</button>
        </span></div>`;
    }).join("");
    const fwNow = d.fw_version || null;
    const rel = newestFor(S.releases, d.fw_chip);
    let fw = $t`<div class="ds-hint">เฟิร์มแวร์ในบอร์ด: <b>${fwNow ? "AiotNode " + esc(fwNow) : $t("ไม่ทราบ")}</b>${d.fw_chip ? $t` · ชิป ${esc(d.fw_chip.toUpperCase().replace(/^ESP32(?=.)/, "ESP32-"))}` : ""}`;
    if (d.fw_target && d.fw_target !== fwNow) fw += $t` · กำลังรอบอร์ดอัปเดตเป็น <b>${esc(d.fw_target)}</b> (บอร์ดตรวจ SHA-256 และย้อนกลับเองถ้ารุ่นใหม่ต่อคลาวด์ไม่ได้)`;
    fw += "</div>";
    if (atLeast("engineer")) {
      const btns = [];
      if (rel && rel.version !== fwNow && rel.version !== d.fw_target) btns.push($t`<button class="ds-btn sm" type="button" data-fw="${esc(rel.version)}" data-dev="${esc(d.gateway_id)}">อัปเดตเป็น ${esc(rel.version)} ผ่านคลาวด์</button>`);
      if (d.fw_target && d.fw_target !== fwNow) btns.push($t`<button class="ds-btn sm ghost" type="button" data-fw="" data-dev="${esc(d.gateway_id)}">ยกเลิกการอัปเดต</button>`);
      if (btns.length) fw += `<div class="ds-btn-row">${btns.join("")}</div>`;
    }
    const ctl = m ? $t`<label class="ds-inline nc-ctl"><input type="checkbox" data-ctl="${esc(d.machine_id)}" ${m.cmd_enabled ? "checked" : ""} ${atLeast("engineer") ? "" : "disabled"}> ควบคุมจากเว็บ</label>` : "";
    return $t`<section class="ds-faceplate nc-card">
      <div class="ds-faceplate-head">
        <h3>${esc(d.label || d.gateway_id)}</h3>
        <span class="ds-state ${online ? "run" : "idle"}">${online ? $t("ออนไลน์") : $t("ออฟไลน์")}</span>
        <span class="ds-mode ${m?.cmd_enabled ? "remote" : "local"}">${m?.cmd_enabled ? $t("สั่งจากเว็บได้") : $t("ดูอย่างเดียว")}</span>
      </div>
      <div class="ds-faceplate-sec">
        <div class="ds-hint"><code>${esc(d.gateway_id)}</code> → เครื่อง <b>${esc(m?.machine_name || d.machine_id || "-")}</b> · ส่งค่าล่าสุด ${esc(ago(d.last_seen_at) || $t("ยังไม่เคย"))} ${ctl}</div>
      </div>
      <div class="ds-faceplate-sec">
        <h4 class="nc-h">เอาต์พุตที่สั่งจากเว็บ</h4>
        ${rows || $t`<p class="ds-hint">ไม่มีเอาต์พุตแบบสั่งจากเว็บ</p>`}
        
      </div>
      <div class="ds-faceplate-sec">${fw}</div>
    </section>`;
  }

  function render() {
    const host = $("nc-list");
    if (!host) return;
    $("nc-proj").textContent = window.Project?.name || "-";
    if (!sb() || !window.Project?.id) { host.innerHTML = $t`<div class="ds-empty">ล็อกอินและเลือกโปรเจกต์ก่อน</div>`; return; }
    if (S.missingCols) { host.innerHTML = $t`<div class="ds-empty">ฐานข้อมูลยังไม่มีส่วนควบคุม ESP32 (migration 20261218120000_node_control)</div>`; return; }
    if (!S.devices.length) { host.innerHTML = $t`<div class="ds-empty">โปรเจกต์นี้ยังไม่มีอุปกรณ์ต่อตรง (ESP32) · เพิ่มได้ที่ Gateway &amp; อุปกรณ์ › Input / Output</div>`; return; }
    if (document.activeElement?.closest?.("#nc-list") && document.querySelector("dialog[open]")) return;   // a confirm is open
    host.innerHTML = S.devices.map(card).join("");
  }

  async function tick() {
    clearTimeout(S.timer);
    if (!isOpen()) return;
    if (!S.busy) {
      S.busy = true;
      try { await keepLive(false); await load(); } catch (e) { console.error("[nodectl]", e); } finally { S.busy = false; }
    }
    S.timer = setTimeout(tick, POLL_MS);
  }

  async function command(dev, key, on) {
    const d = S.devices.find((x) => x.gateway_id === dev);
    const cur = S.latest.get(d?.machine_id)?.tag_values?.[key];
    const ok = await DS.confirm({
      title: $t`ยืนยันสั่ง ${dev}: ${key} → ${on ? $t("เปิด") : $t("ปิด")}`,
      body: $t("บอร์ดรับคำสั่งภายในราว 3 วินาที ถ้าบอร์ดหลุดจากคลาวด์เกิน 30 วินาที เอาต์พุตจะปิดเอง"),
      changes: [{ label: key, from: cur === undefined ? "-" : cur ? $t("เปิด (ON)") : $t("ปิด (OFF)"), to: on ? $t("เปิด (ON)") : $t("ปิด (OFF)") }],
      okText: $t("ส่งคำสั่ง"),
    });
    if (!ok) return;
    const { error } = await sb().rpc("set_node_output", { p_device_id: dev, p_key: key, p_on: on });
    if (error) { toast($t("สั่งไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    toast($t`ส่งคำสั่ง ${key} → ${on ? $t("เปิด") : $t("ปิด")} แล้ว รอบอร์ดยืนยัน`, "ok");
    S.liveAt = Date.now();   // set_node_output also keeps the device fast for 2 minutes
    load();
  }

  async function firmware(dev, version) {
    const d = S.devices.find((x) => x.gateway_id === dev);
    const ok = await DS.confirm(version ? {
      title: $t`อัปเดตเฟิร์มแวร์ ${dev} เป็น ${version} ผ่านคลาวด์?`,
      body: $t("บอร์ดจะดาวน์โหลดในรอบส่งถัดไป ปิดเอาต์พุตทั้งหมดระหว่างอัปเดต ตรวจขนาดและ SHA-256 แล้วรีสตาร์ต · ถ้ารุ่นใหม่ต่อคลาวด์ไม่ได้ใน 3 นาที บอร์ดย้อนกลับรุ่นเดิมเอง"),
      changes: [{ label: $t("เฟิร์มแวร์"), from: d?.fw_version || $t("ไม่ทราบ"), to: version }], okText: $t("อัปเดต"),
    } : { title: $t`ยกเลิกการอัปเดตของ ${dev}?`, body: $t("ถ้าบอร์ดเริ่มดาวน์โหลดไปแล้ว การติดตั้งรอบนั้นจะทำต่อจนจบ"), okText: $t("ยกเลิกการอัปเดต") });
    if (!ok) return;
    const { error } = await sb().rpc("set_node_firmware", { p_device_id: dev, p_version: version || null });
    if (error) { toast($t("ไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    toast(version ? $t`ตั้งให้ ${dev} อัปเดตเป็น ${version} แล้ว` : $t("ยกเลิกการอัปเดตแล้ว"), "ok");
    load();
  }

  async function control(machine, want, el) {
    el.checked = !want;
    const ok = await DS.confirm({
      title: $t`${want ? $t("เปิด") : $t("ปิด")}การควบคุมเครื่อง ${machine} จากเว็บ?`,
      body: want ? $t("เปิดแล้ว operator สั่งเปิด/ปิดเอาต์พุตที่ตั้งโหมด \"สั่งจากเว็บ\" ของบอร์ดนี้ได้ (เฉพาะเปิด/ปิด ทุกคำสั่งลงบันทึกการใช้งาน)")
        : $t("หลังปิด ปุ่มสั่งเอาต์พุตใช้ไม่ได้ ค่าที่สั่งไว้ล่าสุดยังคงอยู่จนกว่าจะเปลี่ยนผัง"),
      changes: [{ label: $t("ควบคุมจากเว็บ"), from: want ? $t("ปิด") : $t("เปิด"), to: want ? $t("เปิด") : $t("ปิด") }],
      okText: want ? $t("เปิดการควบคุม") : $t("ปิดการควบคุม"),
    });
    if (!ok) return;
    const { error } = await sb().rpc("set_machine_control", { p_machine_id: machine, p_enabled: want });
    if (error) { toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    toast($t`${want ? $t("เปิด") : $t("ปิด")}การควบคุมจากเว็บแล้ว`, "ok");
    load();
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("#tab-nodectl [data-on]");
    if (b && !b.disabled) { const row = b.closest(".nc-out"); command(row.dataset.dev, row.dataset.key, b.dataset.on === "1"); return; }
    const f = e.target.closest?.("#tab-nodectl [data-fw]");
    if (f) firmware(f.dataset.dev, f.dataset.fw);
  });
  document.addEventListener("change", (e) => {
    const c = e.target.closest?.("#tab-nodectl [data-ctl]");
    if (c) control(c.dataset.ctl, c.checked, c);
  });
  const start = () => { if (isOpen()) { S.liveAt = 0; tick(); } };
  window.addEventListener("plc:tab", (e) => { if (e.detail === "nodectl") start(); });
  window.addEventListener("plc:context", start);
  window.addEventListener("plc:empty", start);
  document.addEventListener("visibilitychange", start);
  start();

  window.NodeControl = { remoteParts, newestFor };   // for tests
})();
