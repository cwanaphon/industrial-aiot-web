/* The board beside the values of the overview (ESP32, AiotNode): switch outputs in mode "remote", update firmware over the cloud.
 * Once control is allowed for the board a button works at once, nothing is asked again (user decision 20 Dec).
 * Safety (AGENTS.md rule 1b): only parts set to "สั่งจากเว็บ" in the saved design, machine control enabled, operators,
 * every command audited (RPC set_node_output). The board turns a remote output off after 30 s without the cloud.
 * While this page is open it calls node_live every minute: the cloud answers the boards at a press (firmware 0.5.0:
 * asked every 1.5 s, before: every 3 s); the free Supabase quota is spent only while someone is watching. A press shows at once (outcmd.js).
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
  const POLL_MS = 3000, FAST_MS = 800, LIVE_MS = 60000, ONLINE_S = 30;

  const S = { devices: [], machines: new Map(), latest: new Map(), releases: [], chips: true, timer: 0, liveAt: 0, busy: false, missingCols: false };
  const isOpen = () => window.__plcPage === "overview" && window.Board?.kind === "direct" && !document.hidden;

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
    keepLive(false).catch((e) => console.error("[nodectl]", e));   // as soon as the boards are known: they wait for the first press then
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
    const boards = S.devices.filter((d) => remoteParts(d).length);
    if (!boards.length || !atLeast("operator") || (!force && Date.now() - S.liveAt < LIVE_MS)) return;
    S.liveAt = Date.now();
    await Promise.all(boards.map((d) => sb().rpc("node_live", { p_device_id: d.gateway_id })));
  }

  const ago = (iso) => {
    if (!iso) return null;
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    return s < 60 ? $t`${s} วินาทีที่แล้ว` : s < 3600 ? $t`${Math.round(s / 60)} นาทีที่แล้ว` : new Date(iso).toLocaleString(I18n.locale, { hour12: false });
  };

  function card(d) {
    const m = S.machines.get(d.machine_id);
    const row = S.latest.get(d.machine_id);
    const seen = Math.max(Date.parse(d.last_seen_at) || 0, Date.parse(row?.received_at) || 0);
    const online = Date.now() - seen < ONLINE_S * 1000;
    const vals = row?.tag_values || {};
    const outs = remoteParts(d);
    const want = d.node_out || {};
    const canCmd = atLeast("operator") && m?.cmd_enabled && online;
    const why = !atLeast("operator") ? $t("ต้องเป็น operator ขึ้นไป") : !m?.cmd_enabled ? $t("บอร์ดนี้ยังไม่เปิดการควบคุมจากเว็บ") : !online ? $t("บอร์ดออฟไลน์") : "";
    const rows = outs.map((p) => {
      const v = OutCmd.view(d.gateway_id, p.key, vals[p.key], want[p.key] === true);
      const pending = v.late ? $t("บอร์ดยังไม่ตอบ") : v.wait ? $t("กำลังสั่ง…") : !v.known ? $t("ยังไม่มีค่าจากบอร์ด") : "";
      return $t`<div class="ds-fp-out nc-out" data-dev="${esc(d.gateway_id)}" data-key="${esc(p.key)}">
        <span class="ds-bit ${v.on ? "on" : ""} ${v.wait ? "wait" : ""}"><i aria-hidden="true"></i><b>${esc(p.key)}</b> ${esc(p.name || PART_TH[p.type])}
          <em>${!v.known && !v.wait ? "-" : (v.wait ? v.pressed : v.on) ? $t("เปิด (ON)") : $t("ปิด (OFF)")}${pending ? ` · ${pending}` : ""}</em></span>
        <span class="ds-btn-row">
          <button class="ds-btn sm" type="button" data-on="1" ${canCmd ? "" : `disabled title="${esc(why)}"`} aria-pressed="${v.pressed}">เปิด</button>
          <button class="ds-btn sm" type="button" data-on="0" ${canCmd ? "" : `disabled title="${esc(why)}"`} aria-pressed="${!v.pressed}">ปิด</button>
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
        <div class="ds-hint">ส่งค่าล่าสุด ${esc(ago(seen ? new Date(seen).toISOString() : null) || $t("ยังไม่เคย"))} ${ctl}</div>
      </div>
      <div class="ds-faceplate-sec">
        <h4 class="nc-h">เอาต์พุต</h4>
        ${rows || $t`<p class="ds-hint">ยังไม่มีเอาต์พุตที่สั่งจากเว็บ · <a href="#dash">เลือกขาในแดชบอร์ด</a></p>`}
      </div>
      <div class="ds-faceplate-sec">${fw}</div>
    </section>`;
  }

  function render() {
    const host = $("nc-list");
    if (!host) return;
    if (!sb() || !window.Project?.id) { host.innerHTML = $t`<div class="ds-empty">ล็อกอินและเลือกโปรเจกต์ก่อน</div>`; return; }
    if (S.missingCols) { host.innerHTML = $t`<div class="ds-empty">ฐานข้อมูลยังไม่มีส่วนควบคุม ESP32 (migration 20261218120000_node_control)</div>`; return; }
    if (!S.devices.length) { host.innerHTML = $t`<div class="ds-empty">ยังไม่ได้ติดตั้งบอร์ด · <a href="#setup">ตั้งค่าบอร์ด</a></div>`; return; }
    if (document.activeElement?.closest?.("#nc-list") && document.querySelector("dialog[open]")) return;
    OutCmd.guard(host, () => {
      const html = S.devices.map(card).join(""), f = document.activeElement?.closest?.("#nc-list .nc-out [data-on]"), at = f && [f.closest(".nc-out").dataset.key, f.dataset.on];
      if (html === S.html && host.childElementCount) return;
      host.innerHTML = S.html = html;
      if (at) host.querySelector(`[data-key="${CSS.escape(at[0])}"] [data-on="${at[1]}"]`)?.focus();   // the keyboard stays on the button
    });
  }

  /** only the last record: while a press waits for the board */
  async function confirm() {
    const c = sb();
    await Promise.all(S.devices.filter((d) => d.machine_id && OutCmd.waiting(d.gateway_id)).map(async (d) => {
      const { data } = await c.from("telemetry").select("tag_values, received_at").eq("machine_id", d.machine_id).order("received_at", { ascending: false }).limit(1).maybeSingle();
      if (data) S.latest.set(d.machine_id, data);
    }));
    render();
  }

  async function tick() {
    clearTimeout(S.timer);
    if (!isOpen()) return;
    if (!S.busy) {
      S.busy = true;
      try { if (OutCmd.waiting() && S.devices.length) await confirm(); else await load(); } catch (e) { console.error("[nodectl]", e); } finally { S.busy = false; }
    }
    S.timer = setTimeout(tick, OutCmd.waiting() ? FAST_MS : POLL_MS);
  }

  async function command(dev, key, on) {
    const error = await OutCmd.press(sb(), dev, key, on);
    if (error) { toast($t("สั่งไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    S.liveAt = Date.now();   // set_node_output also keeps the device fast for 2 minutes
    const d = S.devices.find((x) => x.gateway_id === dev);
    if (d) d.node_out = { ...d.node_out, [key]: on };
    tick();
  }

  async function firmware(dev, version) {
    const d = S.devices.find((x) => x.gateway_id === dev);
    const ok = await DS.confirm(version ? {
      title: $t`อัปเดตเฟิร์มแวร์ ${dev} เป็น ${version} ผ่านคลาวด์?`,
      body: $t("เอาต์พุตทุกตัวดับระหว่างอัปเดต แล้วบอร์ดรีสตาร์ต"),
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
      title: $t`${want ? $t("เปิด") : $t("ปิด")}การควบคุมบอร์ด ${machine} จากเว็บ?`,
      body: want ? $t("Operator จะสั่งเอาต์พุตของบอร์ดนี้จากเว็บได้")
        : $t("ค่าที่สั่งไว้ล่าสุดยังคงอยู่"),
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
    const b = e.target.closest?.("#nc-list [data-on]");
    if (b && !b.disabled) { const row = b.closest(".nc-out"); command(row.dataset.dev, row.dataset.key, b.dataset.on === "1"); return; }
    const f = e.target.closest?.("#nc-list [data-fw]");
    if (f) firmware(f.dataset.dev, f.dataset.fw);
  });
  document.addEventListener("change", (e) => {
    const c = e.target.closest?.("#nc-list [data-ctl]");
    if (c) control(c.dataset.ctl, c.checked, c);
  });
  const start = () => { if (isOpen()) { S.liveAt = 0; tick(); } };
  window.addEventListener("plc:tab", (e) => { if (e.detail === "overview") start(); });
  window.addEventListener("plc:context", start);
  window.addEventListener("plc:empty", start);
  window.addEventListener("plc:out", () => { if (isOpen()) render(); });
  window.addEventListener("plc:row", (e) => {   // the record as it arrives (app.js, realtime), not at the next poll
    const r = e.detail, old = r && S.latest.get(r.machine_id);
    if (!r || !S.latest.has(r.machine_id) || (old && r.received_at < old.received_at)) return;
    S.latest.set(r.machine_id, r);
    if (isOpen()) render();
  });
  document.addEventListener("visibilitychange", start);
  start();

  window.NodeControl = { remoteParts, newestFor };   // for tests
})();
