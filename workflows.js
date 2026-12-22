/* Platform v3, Phase 5: แจ้งเตือน & Workflow (#workflows)
 *   - Sub-tab 1 (rules):    automation rules ("ถ้า ... แล้ว ...") stored in public.workflows
 *   - Sub-tab 2 (channels): notification channels (LINE Messaging API, Telegram, Email, Webhook) in public.notify_channels
 *   - Sub-tab 3 (runs):     execution history in public.workflow_runs
 * Permissions: viewer reads; engineer/admin saves, deletes, and triggers test runs (enforced in DB RPC & Edge Function).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = DS;

  const DAYS = [$t("จ"), $t("อ"), $t("พ"), $t("พฤ"), $t("ศ"), $t("ส"), $t("อา")];
  const KIND_LABEL = {
    line: "LINE Messaging API",
    telegram: "Telegram Bot",
    email: $t("อีเมล"),
    webhook: "Webhook (HTTPS)",
  };
  const TRIG_LABEL = {
    tag_threshold: $t("ค่าแท็กเกินเกณฑ์"),
    alarm: $t("เกิด Alarm ใหม่"),
    offline: $t("บอร์ดขาดการติดต่อ"),
    stale: $t("ค่าแท็กค้างไม่เปลี่ยน"),
    schedule: $t("ตามตารางเวลา"),
  };
  const STATUS_LABEL = {
    ok: ["ok", $t("สำเร็จ")],
    partial: ["warn", $t("สำเร็จบางส่วน")],
    error: ["err", $t("ไม่สำเร็จ")],
    queued: ["info", $t("รอดำเนินการ")],
    rate_limited: ["warn", $t("เกินโควตา/ชม.")],
  };

  const S = {
    sb: null,
    machines: [],
    tagsByMachine: new Map(),
    directDevices: [],
    channels: [],
    workflows: [],
    runs: [],
    sub: "rules",
    editWfId: null,
    editChId: null,
    loadId: 0,
  };

  const projectId = () => window.Project?.id || null;
  const canEdit = () => ["engineer", "admin"].includes(window.Project?.role || window.Role?.get?.() || "");
  const timeTh = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false }) : "-");

  // ---------------- sub-tab switching ----------------
  function setSub(name) {
    S.sub = name;
    document.querySelectorAll("#wf-subtabs .ds-tab").forEach((b) => {
      b.setAttribute("aria-selected", b.dataset.sub === name ? "true" : "false");
    });
    ["rules", "channels", "runs"].forEach((k) => {
      const pane = $("wf-pane-" + k);
      if (pane) pane.hidden = k !== name;
    });
    if (name === "runs") loadRuns();
  }
  document.querySelectorAll("#wf-subtabs .ds-tab").forEach((b) => {
    b.addEventListener("click", () => setSub(b.dataset.sub));
  });

  // ---------------- load project data ----------------
  async function loadAll() {
    const seq = ++S.loadId;
    const pid = projectId();
    const banner = $("wf-banner");
    if (!S.sb || !pid) {
      banner.hidden = false;
      banner.textContent = $t("กรุณาเลือกโปรเจกต์เพื่อจัดการการแจ้งเตือนและ Workflow");
      $("wf-body").hidden = true;
      return;
    }

    banner.hidden = true;
    $("wf-body").hidden = false;

    const editable = canEdit();
    $("wf-btn-new").hidden = !editable;
    $("wf-ch-new").hidden = !editable;

    const mIds = S.machines.map((m) => m.machine_id);
    const [wfRes, chRes, tagRes, gwRes] = await Promise.all([
      S.sb.from("workflows").select("*").eq("project_id", pid).order("created_at", { ascending: false }),
      S.sb.from("notify_channels").select("id, project_id, name, kind, target, secret_last4, enabled, updated_at")
        .eq("project_id", pid).order("created_at", { ascending: false }),
      mIds.length ? S.sb.from("plc_tags").select("machine_id, tag_key, name_th, unit").in("machine_id", mIds).eq("enabled", true).order("sort_order") : { data: [] },
      S.sb.from("gateways").select("gateway_id, machine_id, kind, node_config").eq("project_id", pid).eq("kind", "direct"),
    ]);
    if (seq !== S.loadId) return;

    if (wfRes.error && /relation|does not exist|schema cache/i.test(wfRes.error.message || "")) {
      banner.hidden = false;
      banner.textContent = $t("ฐานข้อมูลยังไม่ได้รัน migration ของระบบ Workflow (20261219100000_workflows.sql)");
      $("wf-body").hidden = true;
      return;
    }

    S.workflows = wfRes.data || [];
    S.channels = chRes.data || [];
    S.tagsByMachine = new Map();
    for (const t of tagRes.data || []) {
      const list = S.tagsByMachine.get(t.machine_id) || [];
      list.push(t);
      S.tagsByMachine.set(t.machine_id, list);
    }
    S.directDevices = gwRes.data || [];

    renderWorkflows();
    renderChannels();
    if (S.sub === "runs") loadRuns();
  }

  async function loadRuns() {
    const pid = projectId();
    if (!S.sb || !pid) return;
    const { data, error } = await S.sb.from("workflow_runs")
      .select("id, workflow_id, status, trigger_detail, action_results, attempts, error, created_at, finished_at")
      .eq("project_id", pid)
      .order("created_at", { ascending: false })
      .limit(80);
    if (error) {
      $("wf-runs-body").innerHTML = `<tr><td colspan="6" class="ds-empty">${esc(error.message)}</td></tr>`;
      return;
    }
    S.runs = data || [];
    renderRuns();
  }

  // ---------------- render: workflows ----------------
  function summarizeTrigger(tr) {
    if (!tr || !tr.kind) return "-";
    if (tr.kind === "tag_threshold") {
      const extras = [];
      if (Number(tr.hysteresis) > 0) extras.push(`deadband ${tr.hysteresis}`);
      if (Number(tr.hold_sec) > 0) extras.push($t`ค้าง ${tr.hold_sec} วิ`);
      return `${tr.machine_id || "-"}.${tr.tag_key || "-"} ${tr.op || ">"} ${tr.value ?? "-"}${extras.length ? " (" + extras.join(", ") + ")" : ""}`;
    }
    if (tr.kind === "alarm") return tr.machine_id ? $t`Alarm บอร์ด ${tr.machine_id}` : $t("Alarm ทุกบอร์ดในโปรเจกต์");
    if (tr.kind === "offline") return $t`${tr.machine_id || "-"} ขาดการติดต่อ ≥ ${tr.offline_sec || 120} วิ`;
    if (tr.kind === "stale") return $t`${tr.machine_id || "-"}.${tr.tag_key || "-"} ค้าง ≥ ${tr.stale_sec || 300} วิ`;
    if (tr.kind === "schedule") {
      const hh = String(tr.hour ?? 0).padStart(2, "0");
      const mm = String(tr.minute ?? 0).padStart(2, "0");
      const ds = Array.isArray(tr.days) && tr.days.length ? tr.days.map((d) => DAYS[d - 1] || "").join(",") : $t("ทุกวัน");
      return $t`${ds} เวลา ${hh}:${mm}`;
    }
    return TRIG_LABEL[tr.kind] || tr.kind;
  }

  function summarizeActions(acts) {
    if (!Array.isArray(acts) || !acts.length) return "-";
    return acts.map((a) => {
      if (a.kind === "notify") {
        const ch = S.channels.find((c) => c.id === a.channel_id);
        return $t`แจ้งเตือน: ${ch ? ch.name : $t("ช่องทาง")}`;
      }
      if (a.kind === "alarm") return $t`สร้าง Alarm (${a.severity || "WARNING"})`;
      if (a.kind === "node_output") return `ESP32 ${a.device_id || "-"}.${a.key || "-"} = ${a.on ? $t("เปิด") : $t("ปิด")}`;
      if (a.kind === "plc_command") return `PLC ${a.machine_id || "-"} (${a.command || "-"})`;
      return a.kind || "-";
    }).join(" · ");
  }

  function renderWorkflows() {
    const tb = $("wf-list-body");
    if (!S.workflows.length) {
      tb.innerHTML = $t`<tr><td colspan="6" class="ds-empty">ยังไม่มีกติกา Workflow ในโปรเจกต์นี้</td></tr>`;
      return;
    }
    const editable = canEdit();
    tb.innerHTML = S.workflows.map((w) => $t`
      <tr>
        <td><strong>${esc(w.name)}</strong><div class="ds-hint">${esc(TRIG_LABEL[w.trigger?.kind] || "-")} · เว้นซ้ำ ${esc(w.cooldown_sec)} วิ</div></td>
        <td>${esc(summarizeTrigger(w.trigger))}</td>
        <td>${esc(summarizeActions(w.actions))}</td>
        <td><span class="ds-tag ${w.enabled ? "is-ok" : ""}">${w.enabled ? $t("เปิดใช้งาน") : $t("ปิดอยู่")}</span></td>
        <td class="num">${esc(timeTh(w.last_fired_at))}</td>
        <td class="ds-row-actions">
          ${editable ? $t`
            <button class="ds-btn sm" type="button" data-wf-test="${esc(w.id)}">ทดสอบ</button>
            <button class="ds-btn sm" type="button" data-wf-toggle="${esc(w.id)}">${w.enabled ? $t("ปิด") : $t("เปิด")}</button>
            <button class="ds-btn sm" type="button" data-wf-edit="${esc(w.id)}">แก้ไข</button>
            <button class="ds-btn sm danger" type="button" data-wf-del="${esc(w.id)}">ลบ</button>
          ` : $t`<span class="ds-hint">อ่านอย่างเดียว</span>`}
        </td>
      </tr>
    `).join("");
  }

  // ---------------- workflow form ----------------
  function populateMachineSelect(sel, includeAll = false, current = "") {
    const opts = [];
    if (includeAll) opts.push($t`<option value="">ทุกบอร์ดในโปรเจกต์</option>`);
    for (const m of S.machines) {
      opts.push(`<option value="${esc(m.machine_id)}">${esc(m.machine_id)} · ${esc(m.machine_name)}</option>`);
    }
    sel.innerHTML = opts.join("") || $t`<option value="">ไม่มีบอร์ด</option>`;
    if (current) sel.value = current;
  }

  function populateTagSelect(sel, machineId, current = "") {
    const tags = S.tagsByMachine.get(machineId) || [];
    const defaults = [
      { tag_key: "motor_temp_c", name_th: $t("อุณหภูมิมอเตอร์"), unit: "°C" },
      { tag_key: "motor_current_a", name_th: $t("กระแสมอเตอร์"), unit: "A" },
      { tag_key: "power_watt", name_th: $t("กำลังไฟฟ้า"), unit: "W" },
      { tag_key: "cycle_time_ms", name_th: $t("รอบเวลา"), unit: "ms" },
    ];
    const seen = new Set();
    const all = [...tags, ...defaults].filter((t) => {
      if (seen.has(t.tag_key)) return false;
      seen.add(t.tag_key);
      return true;
    });
    sel.innerHTML = all.map((t) =>
      `<option value="${esc(t.tag_key)}">${esc(t.tag_key)} — ${esc(t.name_th || t.tag_key)}${t.unit ? " (" + esc(t.unit) + ")" : ""}</option>`
    ).join("");
    if (current) sel.value = current;
  }

  function remoteOutputsOf(deviceId) {
    const dev = S.directDevices.find((d) => d.gateway_id === deviceId);
    const parts = Array.isArray(dev?.node_config?.parts) ? dev.node_config.parts : [];
    const out = [];
    for (const p of parts) {
      if (p?.mode !== "remote") continue;
      if (!["led_builtin", "led", "relay", "buzzer"].includes(p.type)) continue;
      const key = (Array.isArray(p.keys) && p.keys[0]) || (Array.isArray(p.tags) && p.tags[0]?.key);
      if (key) out.push({ key, label: p.label || key });
    }
    return out;
  }

  function syncTriggerFields() {
    const k = $("wf-trig-kind").value;
    $("wf-trig-machine-wrap").hidden = k === "schedule";
    $("wf-trig-tag-wrap").hidden = k !== "tag_threshold" && k !== "stale";
    $("wf-trig-thresh-wrap").hidden = k !== "tag_threshold";
    $("wf-trig-offline-wrap").hidden = k !== "offline";
    $("wf-trig-stale-wrap").hidden = k !== "stale";
    $("wf-trig-sched-wrap").hidden = k !== "schedule";
    populateMachineSelect($("wf-trig-machine"), k === "alarm", $("wf-trig-machine").value);
    populateTagSelect($("wf-trig-tag"), $("wf-trig-machine").value, $("wf-trig-tag").value);
  }

  function syncActionFields() {
    const has = { node_output: S.machines.some((m) => m.protocol === "direct"), plc_command: S.machines.some((m) => m.protocol !== "direct") };
    for (const o of $("wf-act-kind").options) if (o.value in has) o.hidden = o.disabled = !has[o.value] && !o.selected;      // an old rule keeps what it has
    const k = $("wf-act-kind").value;
    $("wf-act-notify-wrap").hidden = k !== "notify";
    $("wf-act-alarm-wrap").hidden = k !== "alarm";
    $("wf-act-node-wrap").hidden = k !== "node_output";
    $("wf-act-plc-wrap").hidden = k !== "plc_command";
    $("wf-act-msg-wrap").hidden = k !== "notify" && k !== "alarm";

    if (k === "notify") {
      const sel = $("wf-act-channel");
      const prev = sel.value;
      sel.innerHTML = S.channels.length
        ? S.channels.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(KIND_LABEL[c.kind] || c.kind)})</option>`).join("")
        : $t`<option value="">ยังไม่มีช่องทางแจ้งเตือน</option>`;
      if (prev) sel.value = prev;
    } else if (k === "alarm" || k === "plc_command") {
      const targetId = k === "alarm" ? "wf-act-alarm-machine" : "wf-act-plc-machine";
      const slmpOnly = k === "plc_command";
      const list = slmpOnly ? S.machines.filter((m) => m.protocol === "slmp") : S.machines;
      const sel = $(targetId);
      const prev = sel.value;
      sel.innerHTML = list.length
        ? list.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} · ${esc(m.machine_name)}</option>`).join("")
        : `<option value="">${slmpOnly ? $t("ไม่มีบอร์ด SLMP ในโปรเจกต์") : $t("ไม่มีบอร์ด")}</option>`;
      if (prev) sel.value = prev;
    } else if (k === "node_output") {
      const dSel = $("wf-act-node-dev");
      const prev = dSel.value;
      dSel.innerHTML = S.directDevices.length
        ? S.directDevices.map((d) => `<option value="${esc(d.gateway_id)}">${esc(d.gateway_id)} (${esc(d.machine_id)})</option>`).join("")
        : $t`<option value="">ไม่มีอุปกรณ์ ESP32 ต่อตรง</option>`;
      if (prev) dSel.value = prev;
      syncNodeKeys();
    }
  }

  function syncNodeKeys(current = "") {
    const devId = $("wf-act-node-dev").value;
    const outs = remoteOutputsOf(devId);
    const sel = $("wf-act-node-key");
    sel.innerHTML = outs.length
      ? outs.map((o) => `<option value="${esc(o.key)}">${esc(o.key)} · ${esc(o.label)}</option>`).join("")
      : $t`<option value="">ไม่มีขาที่ตั้งโหมดสั่งจากเว็บ</option>`;
    if (current) sel.value = current;
  }

  function openWorkflowForm(wf = null) {
    S.editWfId = wf ? wf.id : null;
    $("wf-form-title").textContent = wf ? $t("แก้ไขกติกา Workflow") : $t("สร้างกติกา Workflow ใหม่");
    $("wf-form-panel").hidden = false;

    const tr = wf?.trigger || { kind: "tag_threshold", op: ">", value: 60, hysteresis: 0, hold_sec: 0, offline_sec: 120, stale_sec: 300, hour: 8, minute: 0, days: [1, 2, 3, 4, 5] };
    const cond = Array.isArray(wf?.conditions) ? wf.conditions.find((c) => c.kind === "time_window") : null;
    const act = (Array.isArray(wf?.actions) && wf.actions[0]) || { kind: "notify", message: "[{{workflow}}] {{machine}} {{tag}} = {{value}} ({{time}})" };

    $("wf-name").value = wf?.name || "";
    $("wf-enabled").checked = wf ? wf.enabled !== false : true;
    $("wf-cooldown").value = String(wf?.cooldown_sec ?? 900);

    $("wf-trig-kind").value = tr.kind || "tag_threshold";
    syncTriggerFields();
    if (tr.machine_id) $("wf-trig-machine").value = tr.machine_id;
    populateTagSelect($("wf-trig-tag"), $("wf-trig-machine").value, tr.tag_key || "");
    $("wf-trig-op").value = tr.op || ">";
    $("wf-trig-val").value = tr.value !== undefined ? String(tr.value) : "";
    $("wf-trig-hyst").value = String(tr.hysteresis ?? 0);
    $("wf-trig-hold").value = String(tr.hold_sec ?? 0);
    $("wf-trig-offline").value = String(tr.offline_sec ?? 120);
    $("wf-trig-stale").value = String(tr.stale_sec ?? 300);
    $("wf-trig-time").value = `${String(tr.hour ?? 8).padStart(2, "0")}:${String(tr.minute ?? 0).padStart(2, "0")}`;
    const sDays = Array.isArray(tr.days) ? tr.days : [1, 2, 3, 4, 5];
    document.querySelectorAll("#wf-sched-days input[data-day]").forEach((cb) => {
      cb.checked = sDays.includes(Number(cb.dataset.day));
    });

    $("wf-cond-enable").checked = !!cond;
    $("wf-cond-wrap").hidden = !cond;
    $("wf-cond-start").value = cond?.start || "08:00";
    $("wf-cond-end").value = cond?.end || "17:00";
    const cDays = Array.isArray(cond?.days) ? cond.days : [1, 2, 3, 4, 5];
    document.querySelectorAll("#wf-cond-days input[data-day]").forEach((cb) => {
      cb.checked = cDays.includes(Number(cb.dataset.day));
    });

    $("wf-act-kind").value = act.kind || "notify";
    syncActionFields();
    if (act.channel_id) $("wf-act-channel").value = act.channel_id;
    if (act.severity) $("wf-act-alarm-sev").value = act.severity;
    if (act.machine_id && act.kind === "alarm") $("wf-act-alarm-machine").value = act.machine_id;
    if (act.machine_id && act.kind === "plc_command") $("wf-act-plc-machine").value = act.machine_id;
    if (act.command) $("wf-act-plc-cmd").value = act.command;
    if (act.device_id) { $("wf-act-node-dev").value = act.device_id; syncNodeKeys(act.key || ""); }
    if (act.kind === "node_output") $("wf-act-node-on").value = act.on ? "1" : "0";
    $("wf-act-msg").value = act.message || "[{{workflow}}] {{machine}} {{tag}} = {{value}} ({{time}})";
    $("wf-name").focus();
  }

  $("wf-btn-new").addEventListener("click", () => openWorkflowForm(null));
  $("wf-form-cancel").addEventListener("click", () => { $("wf-form-panel").hidden = true; });
  $("wf-trig-kind").addEventListener("change", syncTriggerFields);
  $("wf-trig-machine").addEventListener("change", () => populateTagSelect($("wf-trig-tag"), $("wf-trig-machine").value));
  $("wf-cond-enable").addEventListener("change", () => { $("wf-cond-wrap").hidden = !$("wf-cond-enable").checked; });
  $("wf-act-kind").addEventListener("change", syncActionFields);
  $("wf-act-node-dev").addEventListener("change", () => syncNodeKeys());

  $("wf-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pid = projectId();
    if (!pid || !S.sb) return;
    const name = $("wf-name").value.trim();
    if (!name) { DS.toast($t("กรุณาระบุชื่อกติกา"), "error"); return; }

    const kind = $("wf-trig-kind").value;
    let trigger;
    if (kind === "tag_threshold") {
      const val = Number($("wf-trig-val").value);
      if (!Number.isFinite(val)) { DS.toast($t("กรุณาระบุค่าเกณฑ์เป็นตัวเลข"), "error"); return; }
      trigger = {
        kind,
        machine_id: $("wf-trig-machine").value,
        tag_key: $("wf-trig-tag").value,
        op: $("wf-trig-op").value,
        value: val,
        hysteresis: Math.max(0, Number($("wf-trig-hyst").value) || 0),
        hold_sec: Math.max(0, Math.round(Number($("wf-trig-hold").value) || 0)),
      };
    } else if (kind === "alarm") {
      trigger = { kind, machine_id: $("wf-trig-machine").value || undefined };
    } else if (kind === "offline") {
      trigger = { kind, machine_id: $("wf-trig-machine").value, offline_sec: Math.max(30, Number($("wf-trig-offline").value) || 120) };
    } else if (kind === "stale") {
      trigger = { kind, machine_id: $("wf-trig-machine").value, tag_key: $("wf-trig-tag").value, stale_sec: Math.max(60, Number($("wf-trig-stale").value) || 300) };
    } else {
      const [hh, mm] = ($("wf-trig-time").value || "08:00").split(":").map(Number);
      const days = [...document.querySelectorAll("#wf-sched-days input[data-day]:checked")].map((c) => Number(c.dataset.day));
      trigger = { kind: "schedule", days: days.length ? days : [1, 2, 3, 4, 5, 6, 7], hour: hh || 0, minute: mm || 0 };
    }

    const conditions = [];
    if ($("wf-cond-enable").checked) {
      const days = [...document.querySelectorAll("#wf-cond-days input[data-day]:checked")].map((c) => Number(c.dataset.day));
      conditions.push({
        kind: "time_window",
        days: days.length ? days : [1, 2, 3, 4, 5, 6, 7],
        start: $("wf-cond-start").value || "08:00",
        end: $("wf-cond-end").value || "17:00",
      });
    }

    const ak = $("wf-act-kind").value;
    let action;
    if (ak === "notify") {
      const chId = $("wf-act-channel").value;
      if (!chId) { DS.toast($t("กรุณาเพิ่มและเลือกช่องทางแจ้งเตือนก่อน"), "error"); return; }
      action = { kind: "notify", channel_id: chId, message: $("wf-act-msg").value.trim() };
    } else if (ak === "alarm") {
      action = { kind: "alarm", machine_id: $("wf-act-alarm-machine").value, severity: $("wf-act-alarm-sev").value, message: $("wf-act-msg").value.trim() };
    } else if (ak === "node_output") {
      const devId = $("wf-act-node-dev").value;
      const key = $("wf-act-node-key").value;
      if (!devId || !key) { DS.toast($t("กรุณาเลือกอุปกรณ์ ESP32 และขาที่ตั้งโหมดสั่งจากเว็บ"), "error"); return; }
      action = { kind: "node_output", device_id: devId, key, on: $("wf-act-node-on").value === "1" };
    } else {
      const mid = $("wf-act-plc-machine").value;
      if (!mid) { DS.toast($t("กรุณาเลือกบอร์ด PLC (SLMP)"), "error"); return; }
      action = { kind: "plc_command", machine_id: mid, command: $("wf-act-plc-cmd").value };
    }

    const cooldown = Math.min(86400, Math.max(10, Math.round(Number($("wf-cooldown").value) || 900)));
    $("wf-save").disabled = true;
    const { error } = await S.sb.rpc("save_workflow", {
      p_project: pid,
      p_id: S.editWfId,
      p_name: name,
      p_enabled: $("wf-enabled").checked,
      p_trigger: trigger,
      p_conditions: conditions,
      p_actions: [action],
      p_cooldown_sec: cooldown,
    });
    $("wf-save").disabled = false;
    if (error) { DS.toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    $("wf-form-panel").hidden = true;
    DS.toast($t("บันทึกกติกา Workflow แล้ว"), "ok");
    loadAll();
  });

  $("wf-list-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const pid = projectId();
    if (btn.dataset.wfEdit) {
      const wf = S.workflows.find((w) => w.id === btn.dataset.wfEdit);
      if (wf) openWorkflowForm(wf);
      return;
    }
    if (btn.dataset.wfToggle) {
      const wf = S.workflows.find((w) => w.id === btn.dataset.wfToggle);
      if (!wf) return;
      const { error } = await S.sb.rpc("save_workflow", {
        p_project: pid, p_id: wf.id, p_name: wf.name, p_enabled: !wf.enabled,
        p_trigger: wf.trigger, p_conditions: wf.conditions, p_actions: wf.actions, p_cooldown_sec: wf.cooldown_sec,
      });
      if (error) { DS.toast($t("อัปเดตสถานะไม่สำเร็จ: ") + error.message, "error"); return; }
      loadAll();
      return;
    }
    if (btn.dataset.wfDel) {
      const wf = S.workflows.find((w) => w.id === btn.dataset.wfDel);
      if (!wf) return;
      const ok = await DS.confirm({ title: $t("ลบ Workflow"), body: $t`ต้องการลบ "${wf.name}" และประวัติการทำงานของกติกานี้ใช่หรือไม่`, okText: $t("ลบ"), danger: true });
      if (!ok) return;
      const { error } = await S.sb.rpc("delete_workflow", { p_id: wf.id });
      if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error"); return; }
      DS.toast($t("ลบ Workflow แล้ว"), "ok");
      loadAll();
      return;
    }
    if (btn.dataset.wfTest) {
      btn.disabled = true;
      const { data, error } = await S.sb.functions.invoke("workflow-runner", {
        body: { action: "test", workflow_id: btn.dataset.wfTest },
      });
      btn.disabled = false;
      if (error || data?.ok === false) {
        DS.toast($t("ทดสอบไม่สำเร็จ: ") + (data?.error || error?.message || $t("ไม่ทราบสาเหตุ")), "error", 7000);
      } else {
        const st = data?.status === "ok" ? $t("สำเร็จ") : (data?.status || $t("ส่งแล้ว"));
        DS.toast($t`ทดสอบ Workflow แล้ว (${st})`, data?.status === "ok" ? "ok" : "warn");
        if (S.sub === "runs") loadRuns();
      }
    }
  });

  // ---------------- channels ----------------
  function renderChannels() {
    const tb = $("wf-ch-body");
    if (!S.channels.length) {
      tb.innerHTML = $t`<tr><td colspan="6" class="ds-empty">ยังไม่มีช่องทางแจ้งเตือนในโปรเจกต์นี้</td></tr>`;
      return;
    }
    const editable = canEdit();
    tb.innerHTML = S.channels.map((c) => `
      <tr>
        <td><strong>${esc(c.name)}</strong></td>
        <td>${esc(KIND_LABEL[c.kind] || c.kind)}</td>
        <td class="mono">${esc(c.target || "-")}</td>
        <td class="mono">${c.secret_last4 ? "••••" + esc(c.secret_last4) : "-"}</td>
        <td><span class="ds-tag ${c.enabled ? "is-ok" : ""}">${c.enabled ? $t("เปิดใช้งาน") : $t("ปิดอยู่")}</span></td>
        <td class="ds-row-actions">
          ${editable ? $t`
            <button class="ds-btn sm" type="button" data-ch-edit="${esc(c.id)}">แก้ไข</button>
            <button class="ds-btn sm danger" type="button" data-ch-del="${esc(c.id)}">ลบ</button>
          ` : $t`<span class="ds-hint">อ่านอย่างเดียว</span>`}
        </td>
      </tr>
    `).join("");
  }

  function syncChannelLabels() {
    const k = $("wf-ch-kind").value;
    const targetLbl = {
      line: $t("รหัสผู้รับ / กลุ่ม LINE (User ID หรือ Group ID)"),
      telegram: $t("รหัสห้องแชต Telegram (Chat ID)"),
      email: $t("อีเมลผู้รับ (คั่นด้วยเครื่องหมายจุลภาค)"),
      webhook: $t("Webhook URL (ต้องขึ้นต้นด้วย https://)"),
    };
    const secretLbl = {
      line: $t("LINE Channel Access Token (เก็บเข้ารหัสใน Vault)"),
      telegram: $t("Telegram Bot Token (เก็บเข้ารหัสใน Vault)"),
      email: $t("ไม่จำเป็นต้องระบุโทเคน (ใช้บริการแจ้งเตือนอีเมลของระบบ)"),
      webhook: $t("Bearer Token สำหรับ Authorization Header (ไม่บังคับ)"),
    };
    $("wf-ch-target-lbl").textContent = targetLbl[k] || $t("ปลายทาง");
    $("wf-ch-secret-lbl").textContent = secretLbl[k] || $t("โทเคน");
    $("wf-ch-secret-wrap").hidden = k === "email";
  }

  function openChannelForm(ch = null) {
    S.editChId = ch ? ch.id : null;
    $("wf-ch-form-title").textContent = ch ? $t("แก้ไขช่องทางแจ้งเตือน") : $t("เพิ่มช่องทางแจ้งเตือน");
    $("wf-ch-panel").hidden = false;
    $("wf-ch-name").value = ch?.name || "";
    $("wf-ch-kind").value = ch?.kind || "line";
    $("wf-ch-target").value = ch?.target || "";
    $("wf-ch-secret").value = "";
    $("wf-ch-enabled").checked = ch ? ch.enabled !== false : true;
    syncChannelLabels();
    $("wf-ch-name").focus();
  }

  $("wf-ch-new").addEventListener("click", () => openChannelForm(null));
  $("wf-ch-cancel").addEventListener("click", () => { $("wf-ch-panel").hidden = true; });
  $("wf-ch-kind").addEventListener("change", syncChannelLabels);

  $("wf-ch-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pid = projectId();
    if (!pid || !S.sb) return;
    const name = $("wf-ch-name").value.trim();
    const kind = $("wf-ch-kind").value;
    const target = $("wf-ch-target").value.trim();
    const secret = $("wf-ch-secret").value.trim() || null;
    if (!name) { DS.toast($t("กรุณาระบุชื่อช่องทาง"), "error"); return; }
    if (kind === "webhook" && !target.startsWith("https://")) {
      DS.toast($t("Webhook URL ต้องขึ้นต้นด้วย https://"), "error");
      return;
    }
    $("wf-ch-save").disabled = true;
    const { error } = await S.sb.rpc("save_notify_channel", {
      p_project: pid,
      p_id: S.editChId,
      p_name: name,
      p_kind: kind,
      p_target: target,
      p_secret: secret,
      p_enabled: $("wf-ch-enabled").checked,
    });
    $("wf-ch-save").disabled = false;
    if (error) { DS.toast($t("บันทึกช่องทางไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    $("wf-ch-panel").hidden = true;
    DS.toast($t("บันทึกช่องทางแจ้งเตือนแล้ว"), "ok");
    loadAll();
  });

  $("wf-ch-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.chEdit) {
      const ch = S.channels.find((c) => c.id === btn.dataset.chEdit);
      if (ch) openChannelForm(ch);
      return;
    }
    if (btn.dataset.chDel) {
      const ch = S.channels.find((c) => c.id === btn.dataset.chDel);
      if (!ch) return;
      const ok = await DS.confirm({ title: $t("ลบช่องทางแจ้งเตือน"), body: $t`ต้องการลบช่องทาง "${ch.name}" และโทเคนที่เก็บไว้ใช่หรือไม่`, okText: $t("ลบ"), danger: true });
      if (!ok) return;
      const { error } = await S.sb.rpc("delete_notify_channel", { p_id: ch.id });
      if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error"); return; }
      DS.toast($t("ลบช่องทางแจ้งเตือนแล้ว"), "ok");
      loadAll();
    }
  });

  // ---------------- runs ----------------
  function renderRuns() {
    const tb = $("wf-runs-body");
    if (!S.runs.length) {
      tb.innerHTML = $t`<tr><td colspan="6" class="ds-empty">ยังไม่มีประวัติการทำงานของ Workflow</td></tr>`;
      return;
    }
    const wfName = new Map(S.workflows.map((w) => [w.id, w.name]));
    tb.innerHTML = S.runs.map((r) => {
      const [cls, txt] = STATUS_LABEL[r.status] || ["", r.status];
      const d = r.trigger_detail || {};
      const detailTxt = [d.test ? $t("ทดสอบ") : d.kind, d.machine_id, d.tag_key, d.value !== undefined ? "= " + d.value : ""].filter(Boolean).join(" · ");
      const resTxt = Array.isArray(r.action_results)
        ? r.action_results.map((x) => (x.ok ? `✓ ${I18n.say(x.detail || x.kind)}` : `✕ ${I18n.say(x.error || x.kind)}`)).join(" · ")
        : "";
      return `<tr>
        <td class="num">${esc(timeTh(r.created_at))}</td>
        <td>${esc(wfName.get(r.workflow_id) || r.workflow_id)}</td>
        <td><span class="ds-tag is-${cls}">${esc(txt)}</span></td>
        <td>${esc(detailTxt || "-")}</td>
        <td>${esc(resTxt || I18n.say(r.error || "-"))}</td>
        <td class="num">${esc(r.attempts)}</td>
      </tr>`;
    }).join("");
  }

  $("wf-runs-refresh").addEventListener("click", loadRuns);

  // ---------------- lifecycle ----------------
  const onContext = (e) => {
    S.sb = e.detail.sb;
    S.machines = e.detail.machines || [];
    if (window.__plcPage === "workflows") loadAll();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "workflows") loadAll(); });
  window.addEventListener("plc:logout", () => {
    S.sb = null;
    S.machines = [];
    S.workflows = [];
    S.channels = [];
    S.runs = [];
    S.loadId++;
  });
})();
