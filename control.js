/* Faceplate (machine page, right side): the only place the dashboard sends machine commands from.
 * The web only REQUESTS commands through RPC request_command (operator+). The cloud hands them to the gateway,
 * which writes the PLC's command area; the ladder decides (Local/Remote switch X10, interlocks, range).
 *   start / stop / reset -> M1000 / M1001 / M1002 · setpoints -> writable D1000-D1049 · outputs -> writable M1100-M1131
 * Every command is confirmed with DS.confirm ("ค่าเดิม → ค่าใหม่"); a button that cannot be used says why.
 * Also: the "เปิดการควบคุมจากเว็บ" switch of the machine form (engineer+, RPC set_machine_control).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const { esc, fmt } = W;

  const C = { sb: null, machine: null, tags: [], row: null, canWrite: null, gwAt: null, history: [], channel: null };
  const KIND_TH = { start: $t("เดินเครื่อง"), stop: $t("หยุดเครื่อง"), reset: $t("รีเซ็ต Alarm"), setpoint: $t("ตั้งค่า"), output: $t("สั่งเอาต์พุต") };
  const STATUS_TH = { pending: $t("⏳ รอส่ง"), sent: $t("➜ ถึง Gateway"), done: $t("✓ สำเร็จ"), failed: $t("✕ ไม่สำเร็จ"), expired: $t("⌛ หมดอายุ") };
  const STATE_TH = { 0: $t("หยุด"), 1: $t("กำลังผลิต"), 2: $t("ว่าง"), 3: "Alarm" };
  const SP_RE = /^D10[0-4]\d$/, OUT_RE = /^M11([0-2]\d|3[01])$/;

  window.addEventListener("plc:context", async (e) => {
    C.sb = e.detail.sb;
    C.machine = e.detail.machine;
    C.row = null;
    await Promise.all([window.Role.load(C.sb), loadTags(), loadGateway(), loadHistory()]);
    subscribe();
    render();
  });
  window.addEventListener("plc:row", (e) => { C.row = e.detail; renderLive(); });
  window.addEventListener("plc:tags", (e) => { C.tags = e.detail || []; render(); });
  window.addEventListener("plc:logout", () => { if (C.channel && C.sb) C.sb.removeChannel(C.channel); C.channel = null; });
  setInterval(() => { if (window.__plcPage === "overview" && C.machine) renderBlocked(); }, 5000);

  async function loadTags() {
    const { data } = await C.sb.from("plc_tags").select("*").eq("machine_id", C.machine.machine_id).order("sort_order");
    C.tags = data || [];
  }
  async function loadGateway() {
    const { data } = await C.sb.from("gateway_status").select("can_write, updated_at").eq("machine_id", C.machine.machine_id).maybeSingle();
    C.canWrite = data ? data.can_write : null;
    C.gwAt = data ? data.updated_at : null;
  }
  async function loadHistory() {
    const { data } = await C.sb.from("plc_commands").select("*").eq("machine_id", C.machine.machine_id)
      .order("created_at", { ascending: false }).limit(6);
    C.history = data || [];
  }
  function subscribe() {
    if (C.channel) C.sb.removeChannel(C.channel);
    const id = C.machine.machine_id;
    C.channel = C.sb.channel("ctl-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "plc_commands", filter: `machine_id=eq.${id}` },
        async () => { await loadHistory(); renderHistory(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "gateway_status", filter: `machine_id=eq.${id}` },
        (p) => { C.canWrite = p.new ? p.new.can_write : null; C.gwAt = p.new ? p.new.updated_at : null; renderBlocked(); })
      .subscribe();
  }

  // ---------------- state ----------------
  const values = () => W.valuesOf(C.row, C.tags);
  const remoteTag = () => C.tags.find((t) => t.role === "remote_mode" && t.enabled);
  function remoteState() {
    const t = remoteTag();
    if (!t) return null;                       // no switch configured: unknown
    const v = values()[t.tag_key];
    return v === undefined ? null : !!v;
  }
  const gwOnline = () => C.gwAt && Date.now() - new Date(C.gwAt).getTime() <= 15000;
  /** Why a command kind is not possible right now ("" = allowed). Order: who → machine → link → panel switch. */
  function blocked(kind) {
    const r = window.Role.why("command");
    if (r) return r;
    if (!C.machine?.cmd_enabled) return $t("เครื่องนี้ยังไม่เปิดการควบคุมจากเว็บ (Engineer เปิดได้ที่ Gateway & อุปกรณ์ › แท็กและขา PLC)");
    if (C.machine?.protocol !== "slmp") return $t("การควบคุมใช้ได้เฉพาะโปรโตคอล SLMP");
    if (C.canWrite === false) return $t("Gateway ยังไม่เปิดการเขียน (พิมพ์ set write on ที่ Serial Monitor ของบอร์ด)");
    if (!gwOnline()) return $t("Gateway ขาดการติดต่อ: คำสั่งจะหมดอายุก่อนถึง PLC");
    if (kind !== "stop" && remoteState() === false) return $t("ตู้อยู่โหมด Local: สั่งจากเว็บได้เฉพาะหยุดเครื่อง");
    return "";
  }

  // ---------------- render ----------------
  function render() {
    if (!$("faceplate") || !C.machine) return;
    const sps = C.tags.filter((t) => t.enabled && t.writable && SP_RE.test(t.device));
    $("fp-sp-sec").hidden = !sps.length;
    $("fp-setpoints").innerHTML = sps.map((t) => $t`
      <form class="ds-fp-item" data-tag="${esc(t.tag_key)}">
        <div class="ds-readout sm"><div class="ds-label">${esc(t.name_th)} <code>${esc(t.device)}</code></div>
          <div class="ds-v"><span data-cur="${esc(t.tag_key)}">-</span> <small>${esc(t.unit || "")}</small></div></div>
        <div class="ds-input-unit">
          <input class="ds-input num" type="number" step="any" name="v" ${t.min_value !== null ? `min="${t.min_value}"` : ""} ${t.max_value !== null ? `max="${t.max_value}"` : ""}
                 aria-label="ค่าใหม่ของ ${esc(t.name_th)}" placeholder="${fmt(t.min_value, t.decimals || 0)}–${fmt(t.max_value, t.decimals || 0)}">
          <span>${esc(t.unit || "")}</span>
          <button class="ds-btn" type="submit" data-kind="setpoint">ตั้งค่า</button>
        </div>
        <span class="ds-hint">ช่วงที่ตั้งได้ ${fmt(t.min_value, t.decimals || 0)}–${fmt(t.max_value, t.decimals || 0)} ${esc(t.unit || "")}</span>
      </form>`).join("");
    const outs = C.tags.filter((t) => t.enabled && t.writable && OUT_RE.test(t.device));
    $("fp-out-sec").hidden = !outs.length;
    $("fp-outputs").innerHTML = outs.map((t) => $t`
      <div class="ds-fp-out" data-tag="${esc(t.tag_key)}">
        <span class="ds-bit" data-bit="${esc(t.tag_key)}"><i aria-hidden="true"></i><b>${esc(t.device)}</b> ${esc(t.name_th)} <em data-cur="${esc(t.tag_key)}">-</em></span>
        <span class="ds-btn-row"><button class="ds-btn sm" type="button" data-out="1" data-kind="output">เปิด</button><button class="ds-btn sm" type="button" data-out="0" data-kind="output">ปิด</button></span>
      </div>`).join("");
    renderLive();
    renderHistory();
  }

  function renderLive() {
    if (!$("faceplate") || !C.machine) return;
    const v = values();
    document.querySelectorAll("#faceplate [data-cur]").forEach((el) => {
      const t = C.tags.find((x) => x.tag_key === el.dataset.cur);
      el.textContent = t ? W.valueText(t, v[t.tag_key]) : "-";
    });
    document.querySelectorAll("#faceplate [data-bit]").forEach((el) => el.classList.toggle("on", !!v[el.dataset.bit]));
    const r = remoteState();
    const mode = $("fp-mode");
    mode.className = "ds-mode" + (r === null ? "" : r ? " remote" : " local");
    mode.textContent = r === null ? $t("ไม่ทราบโหมด") : r ? "REMOTE" : "LOCAL";
    mode.title = r === null ? $t('ยังไม่ได้ตั้งขาบทบาท "สวิตช์ Local/Remote" (เช่น X10)') : r ? $t("ตู้อยู่ Remote: รับคำสั่งจากเว็บ") : $t("ตู้อยู่ Local: ควบคุมที่ตู้เท่านั้น");
    const row = C.row;
    const stale = !row || Date.now() - new Date(row.recorded_at).getTime() > 15000;
    const [cls, txt] = !row ? ["unknown", $t("ไม่มีข้อมูล")] : stale ? ["offline", $t("ขาดการติดต่อ")]
      : [{ 0: "stop", 1: "run", 2: "idle", 3: "alarm" }[row.machine_status] || "unknown", STATE_TH[row.machine_status] || $t("ไม่ทราบ")];
    $("fp-status").innerHTML = $t`<h4>สถานะ</h4><div class="ds-btn-row"><span class="ds-state ${cls}">${txt}</span>
      <span class="ds-hint">${r === null ? $t("โหมดตู้: ไม่ทราบ") : r ? $t("โหมดตู้: Remote (รับคำสั่งจากเว็บ)") : $t("โหมดตู้: Local (ควบคุมที่ตู้)")}</span></div>`;
    renderBlocked();
  }

  /** enable / disable every command control and say why (ds-blocked) */
  function renderBlocked() {
    if (!$("faceplate") || !C.machine) return;
    document.querySelectorAll("#faceplate [data-cmd], #faceplate [data-kind]").forEach((b) => {
      const why = blocked(b.dataset.cmd || b.dataset.kind);
      b.disabled = !!why;
      b.title = why;
    });
    document.querySelectorAll("#fp-setpoints input").forEach((i) => { i.disabled = !!blocked("setpoint"); });
    const why = blocked("start"), whyStop = blocked("stop");
    const el = $("fp-why");
    el.hidden = !why;
    el.textContent = why ? (whyStop ? $t`ใช้ไม่ได้: ${why}` : $t`ใช้ไม่ได้ (ยกเว้นหยุดเครื่อง): ${why}`) : "";
  }

  function renderHistory() {
    const body = $("ctl-history")?.tBodies[0];
    if (!body) return;
    if (!C.history.length) { body.innerHTML = $t`<tr><td colspan="3"><span class="ds-hint">ยังไม่มีคำสั่ง</span></td></tr>`; return; }
    body.innerHTML = C.history.map((c) => {
      const t = C.tags.find((x) => x.tag_key === c.tag_key);
      const what = c.kind === "setpoint" ? `${esc(t?.name_th || c.device)} = ${fmt(c.value, t?.decimals || 0)} ${esc(t?.unit || "")}`
        : c.kind === "output" ? `${esc(t?.name_th || c.device)} → ${Number(c.value) ? $t("เปิด") : $t("ปิด")}` : KIND_TH[c.kind] || esc(c.kind);
      return `<tr title="${esc(`${c.requested_email || ""} ${c.reason || ""}`.trim())}">
        <td class="num">${esc(new Date(c.created_at).toLocaleTimeString(I18n.locale, { hour12: false }))}</td>
        <td>${what}<div class="ds-hint"><code>${esc(c.device)}</code> · ${esc((c.requested_email || "-").split("@")[0])}</div></td>
        <td>${STATUS_TH[c.status] || esc(c.status)}${c.reason && (c.status === "failed" || c.status === "expired") ? `<div class="ds-hint">${esc(I18n.say(c.reason))}</div>` : ""}</td></tr>`;
    }).join("");
  }

  // ---------------- actions ----------------
  async function send(kind, tagKey, value, label, change) {
    const why = blocked(kind);
    if (why) { DS.toast(why, "error", 6000); return; }
    const ok = await DS.confirm({
      title: $t`ยืนยันสั่ง ${C.machine.machine_id}: ${label}`,
      body: $t("คำสั่งถึง PLC ภายในราว 2–4 วินาที Ladder จะตรวจสวิตช์ Local/Remote, interlock และช่วงค่าก่อนทำตาม"),
      changes: [change], okText: $t("ส่งคำสั่ง"),
    });
    if (!ok) return;
    const { error } = await C.sb.rpc("request_command", {
      p_machine_id: C.machine.machine_id, p_kind: kind, p_tag_key: tagKey ?? null, p_value: value ?? null,
    });
    if (error) { DS.toast($t("สั่งไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    DS.toast($t`ส่งคำสั่ง "${label}" แล้ว ดูผลที่ คำสั่งล่าสุด`, "ok");
    await loadHistory(); renderHistory();
  }

  const stateNow = () => (C.row ? STATE_TH[C.row.machine_status] || $t("ไม่ทราบ") : $t("ไม่มีข้อมูล"));
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("#faceplate [data-cmd]");
    if (b) {
      const k = b.dataset.cmd;
      const to = { start: $t("สั่งเดิน"), stop: $t("สั่งหยุด"), reset: $t("ล้าง Alarm") }[k];
      const from = k === "reset" ? (C.row?.alarm_code ? `Alarm ${C.row.alarm_code}` : $t("ไม่มี Alarm")) : stateNow();
      send(k, null, null, KIND_TH[k], { label: k === "reset" ? "Alarm" : $t("สถานะเครื่อง"), from, to });
    }
    const o = e.target.closest?.("#faceplate [data-out]");
    if (o) {
      const tag = o.closest("[data-tag]").dataset.tag;
      const t = C.tags.find((x) => x.tag_key === tag);
      const cur = values()[tag];
      const on = o.dataset.out === "1";
      send("output", tag, on ? 1 : 0, `${t?.name_th || tag} → ${on ? $t("เปิด") : $t("ปิด")}`,
        { label: `${t?.name_th || tag} (${t?.device || ""})`, from: cur === undefined ? "-" : cur ? $t("เปิด (ON)") : $t("ปิด (OFF)"), to: on ? $t("เปิด (ON)") : $t("ปิด (OFF)") });
    }
  });
  document.addEventListener("submit", (e) => {
    const f = e.target.closest?.("#faceplate form[data-tag]");
    if (!f) return;
    e.preventDefault();
    const t = C.tags.find((x) => x.tag_key === f.dataset.tag);
    const input = f.elements.v;
    const v = input.value === "" ? NaN : Number(input.value);
    const bad = !Number.isFinite(v) ? $t("ใส่ค่าที่จะตั้งก่อน")
      : (t.min_value !== null && v < Number(t.min_value)) || (t.max_value !== null && v > Number(t.max_value))
        ? $t`ค่าต้องอยู่ระหว่าง ${fmt(t.min_value, t.decimals || 0)} ถึง ${fmt(t.max_value, t.decimals || 0)} ${t.unit || ""}` : "";
    input.setAttribute("aria-invalid", bad ? "true" : "false");
    if (bad) { DS.toast(bad, "error", 5000); input.focus(); return; }
    const cur = values()[t.tag_key];
    send("setpoint", t.tag_key, v, `${t.name_th} = ${fmt(v, t.decimals || 0)} ${t.unit || ""}`,
      { label: `${t.name_th} (${t.device}) ${t.unit || ""}`, from: cur === undefined ? "-" : W.valueText(t, cur), to: fmt(v, t.decimals || 0) });
  });

  // machine form: switch control on/off (engineer+, via RPC)
  document.addEventListener("change", async (e) => {
    if (e.target?.id !== "mf-cmd") return;
    const el = e.target;
    const want = el.checked;
    el.checked = !want;
    const ok = await DS.confirm({
      title: $t`${want ? $t("เปิด") : $t("ปิด")}การควบคุมเครื่อง ${C.machine.machine_id} จากเว็บ?`,
      body: want ? $t("ต้องมีสวิตช์ Local/Remote ที่ตู้ และโปรแกรม Ladder ที่ตรวจพื้นที่คำสั่ง (D1000–D1049, M1000–M1002, M1100–M1131) แล้ว")
        : $t("หลังปิด ปุ่มบนแผงควบคุมจะใช้ไม่ได้ คำสั่งที่รออยู่จะหมดอายุ"),
      changes: [{ label: $t("ควบคุมจากเว็บ"), from: want ? $t("ปิด") : $t("เปิด"), to: want ? $t("เปิด") : $t("ปิด") }],
      okText: want ? $t("เปิดการควบคุม") : $t("ปิดการควบคุม"),
    });
    if (!ok) return;
    const { error } = await C.sb.rpc("set_machine_control", { p_machine_id: C.machine.machine_id, p_enabled: want });
    if (error) { DS.toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    el.checked = want;
    C.machine.cmd_enabled = want;
    DS.toast($t`${want ? $t("เปิด") : $t("ปิด")}การควบคุมจากเว็บแล้ว`, "ok");
    renderBlocked();
  });
  window.addEventListener("plc:context", () => { const el = $("mf-cmd"); if (el && C.machine) el.checked = !!C.machine.cmd_enabled; });
})();
