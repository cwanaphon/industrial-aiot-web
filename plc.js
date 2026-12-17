/* I/O & Device Monitor (#machine/io), Gateway page (#gateway), machine form + add machine (#devices).
 *  - tags (table plc_tags) decide which PLC devices the ESP32 / bridge read and how they are shown;
 *    this file loads them and fires plc:tags (machine.js, control.js, tageditor.js listen); plc:tags-reload reloads
 *  - FX5U front photo with X/Y LEDs, I/O bit panel, widget panel, live device table
 *  - tag rules shared with the tag editor: window.PlcTags
 * Gets the Supabase client and the selected machine from app.js (events plc:context / plc:row).
 * Nothing here writes to a PLC (commands: control.js). Widget drawing is shared with dash.js (widgets.js).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const { esc, num, fmt } = W;

  const IO_TYPES = {
    input: "ขาเข้า (X)", output: "ขาออก (Y)", internal: "บิตภายใน (M/L/B…)", register: "รีจิสเตอร์ (D/W/R…)",
    analog: "อนาล็อก", timer: "ไทม์เมอร์ (T)", counter: "ตัวนับ (C)", system: "พิเศษ (SM/SD)",
  };
  const DATA_TYPES = ["bool", "int16", "uint16", "int32", "uint32", "float32"];
  const DISPLAYS = { number: "ตัวเลข", gauge: "เกจ", lamp: "หลอดไฟ", chart: "กราฟ", hidden: "ซ่อน" };
  const ROLES = {
    "": "-", status: "สถานะเครื่อง (0-3)", good_count: "ตัวนับชิ้นดี", ng_count: "ตัวนับชิ้นเสีย",
    cycle_time_ms: "รอบเวลา (ms)", alarm_code: "รหัส Alarm", motor_current_a: "กระแสมอเตอร์ (A)",
    power_watt: "กำลังไฟ (W)", motor_temp_c: "อุณหภูมิมอเตอร์ (°C)", remote_mode: "สวิตช์ Local/Remote (1=Remote)",
  };
  const CMD_AREA_RE = /^(D10[0-4]\d|M11([0-2]\d|3[01]))$/;
  // Every device SLMP can read (same rule as the database check). T/ST/C are typed as in GX Works3 and
  // stored as TS/TN, STS/STN, CS/CN depending on BOOL or a number.
  const DEVICE_RE = /^(X[0-7]+|Y[0-7]+|(M|L|F|V|S|SM|TS|TC|STS|STC|CS|CC|D|SD|R|Z|TN|STN|CN)[0-9]+|(B|SB|W|SW)[0-9A-F]+)$/;
  const BIT_RE = /^((X|Y|M|L|F|V|S|SM|TS|TC|STS|STC|CS|CC)[0-9]+|(B|SB)[0-9A-F]+)$/;
  const MODBUS_RE = /^(X[0-7]+|Y[0-7]+|M[0-9]+|D[0-9]+)$/;
  const isBitDevice = (d) => BIT_RE.test(d || "");
  /** T5/ST5/C5 -> contact or current value; a bare T/C without BOOL means the current value */
  function resolveAlias(device, dataType) {
    const m = /^(ST|T|C)([0-9]+)$/.exec(device || "");
    if (!m) return device;
    const bit = dataType === "bool";
    return (m[1] === "T" ? (bit ? "TS" : "TN") : m[1] === "ST" ? (bit ? "STS" : "STN") : (bit ? "CS" : "CN")) + m[2];
  }
  const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
  window.PlcTags = { IO_TYPES, DATA_TYPES, DISPLAYS, ROLES, CMD_AREA_RE, DEVICE_RE, BIT_RE, MODBUS_RE, KEY_RE, isBitDevice, resolveAlias };

  // FX5U front photo: LED boxes in % of the image (calibrated in tools/engineering_suite/plc_models.js)
  const LED_IN = Array.from({ length: 16 }, (_, i) => ({ dev: "X" + i.toString(8), x: 74.4 + (i % 8) * 2.2, y: i < 8 ? 39.2 : 43.4, w: 2.05, h: 3.1 }));
  const LED_OUT = Array.from({ length: 16 }, (_, i) => ({ dev: "Y" + i.toString(8), x: 74.4 + (i % 8) * 2.2, y: i < 8 ? 74.0 : 78.2, w: 2.05, h: 3.1 }));
  const LED_STATUS = [
    { id: "PWR", x: 74.8, y: 53.3, w: 2.3, h: 1.6 },
    { id: "ERR", x: 74.8, y: 57.1, w: 2.3, h: 1.6 },
    { id: "P.RUN", x: 74.8, y: 60.9, w: 2.3, h: 1.6 },
  ];

  const ctx = {
    sb: null, machine: null, source: "", minutes: 60,
    tags: [], latest: null, values: {}, charts: {}, channel: null, chartTimer: null, gw: null,
  };

  // ---------------- pages (routing lives in shell.js; it sets window.__plcPage and fires plc:tab) ----------------
  const activeTab = () => window.__plcPage || "";
  window.addEventListener("plc:tab", (e) => {
    if (e.detail === "plc") { renderPlcView(); loadTagCharts(); }
    if (e.detail === "gateway") renderGateway();
    if (e.detail === "settings") window.Role.apply($("tab-devices"));
  });

  // ---------------- data from app.js ----------------
  window.addEventListener("plc:context", async (e) => {
    Object.assign(ctx, e.detail);
    ctx.latest = null; ctx.values = {};
    await Promise.all([loadTags(), loadGateway(), window.Role.load(ctx.sb)]);
    subscribeTags();
    fillMachineForm();
    window.Role.apply($("tab-devices"));
    renderPlcView();
    if (activeTab() === "plc") loadTagCharts();
    clearInterval(ctx.chartTimer);
    ctx.chartTimer = setInterval(() => { if (activeTab() === "plc") loadTagCharts(); }, 30000);
  });

  window.addEventListener("plc:row", (e) => {
    ctx.latest = e.detail;
    ctx.values = valuesOf(e.detail);
    if (activeTab() === "plc") { renderLive(); pushChartPoints(); }
  });
  setInterval(() => {
    if (activeTab() === "plc") renderAge();
    if (activeTab() === "plc" || activeTab() === "gateway") renderGatewaySeen();
  }, 1000);

  // ---------------- gateway health (table gateway_status, sent by the WT32-ETH01 / bridge) ----------------
  const END_TH = {
    timeout: "PLC ไม่ตอบ (สายหลุดหรือ PLC ไม่ได้เปิด SLMP)",
    connect: "ต่อ PLC ไม่ได้ (ตรวจ IP/พอร์ต และ SLMP Connection ใน GX Works3)",
    C059: "PLC ไม่รับคำสั่ง (ตั้ง SLMP เป็น Binary หรือยัง)",
    C056: "เลขอุปกรณ์เกินขอบเขตของ PLC (ตรวจขาบนเว็บ)",
    C051: "จำนวนที่อ่านเกินขอบเขต (ตรวจขาบนเว็บ)",
    C05C: "รูปแบบคำขอไม่ถูกต้อง",
  };
  async function loadGateway() {
    const { data, error } = await ctx.sb.from("gateway_status").select("*").eq("machine_id", ctx.machine.machine_id).maybeSingle();
    ctx.gw = error ? null : data;
    renderGateway();
  }
  const gwAge = () => (ctx.gw ? Math.max(0, Math.round((Date.now() - new Date(ctx.gw.updated_at).getTime()) / 1000)) : null);
  const ago = (s) => (s < 60 ? `${s} วินาทีที่แล้ว` : s < 3600 ? `${Math.floor(s / 60)} นาทีที่แล้ว` : `${Math.floor(s / 3600)} ชม. ที่แล้ว`);
  function rssiText(d) {
    if (d === null || d === undefined) return "-";
    const q = d >= -60 ? "ดีมาก" : d >= -70 ? "ดี" : d >= -80 ? "พอใช้" : "อ่อน";
    return `${d} dBm (${q})`;
  }
  function uptimeText(s) {
    if (s === null || s === undefined) return "-";
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? `${d} วัน ${h} ชม.` : h ? `${h} ชม. ${m} นาที` : `${m} นาที`;
  }
  // reset reason of the last boot (gw.rr) -> Thai; bad = the board crashed or lost power
  const RR_TH = {
    POWERON: ["เปิดเครื่องปกติ", ""], SW: ["รีสตาร์ตจากโปรแกรม (เช่น หลังตั้งค่าหรืออัปเดต)", ""],
    PANIC: ["โปรแกรมขัดข้อง (crash) แล้วรีสตาร์ตเอง", "bad"], INT_WDT: ["Watchdog รีเซ็ต: interrupt ค้าง", "bad"],
    TASK_WDT: ["Watchdog รีเซ็ต: งานค้างนานเกินไป", "bad"], WDT: ["Watchdog รีเซ็ต", "bad"],
    BROWNOUT: ["ไฟตก: แรงดันไฟเลี้ยงไม่พอ ตรวจแหล่งจ่าย 5 V", "bad"], DEEPSLEEP: ["ตื่นจากโหมดประหยัดพลังงาน", ""],
    EXT: ["รีเซ็ตจากขา EN / ปุ่มรีเซ็ต", ""], SDIO: ["รีเซ็ตผ่าน SDIO", ""], UNKNOWN: ["ไม่ทราบสาเหตุ", "warn"],
  };
  function renderGatewaySeen() {
    const el = $("gw-seen");
    if (!el) return;
    const age = gwAge();
    if (age === null) { el.textContent = "-"; return; }
    const online = age <= 15;
    el.innerHTML = `<span class="ds-state ${online ? "run" : "offline"}">${online ? "ออนไลน์" : "ขาดการติดต่อ"}</span> ข้อมูลล่าสุด ${ago(age)}`;
  }
  function renderGateway() {
    const box = $("gw-panel");
    if (!box) return;
    const g = ctx.gw;
    if (!g) { box.innerHTML = `<div class="ds-empty">ยังไม่มีข้อมูลจาก Gateway (บอร์ดต้องใช้เฟิร์มแวร์ 1.1.0 ขึ้นไป)</div>`; renderGatewaySeen(); return; }
    const yes = (v, a, b) => (v === null || v === undefined ? "-" : v ? `✓ ${a}` : `✕ ${b}`);
    const has = (k) => g[k] !== undefined && g[k] !== null;
    const rr = has("reset_reason") ? RR_TH[g.reset_reason] || [g.reset_reason, "warn"] : null;
    const items = [
      ["PLC", yes(g.plc_ok, "อ่านได้ครบ", "อ่านไม่ได้"), g.plc_ok === false ? "bad" : ""],
      ["สาย LAN (ฝั่ง PLC)", yes(g.lan_up, "เชื่อมอยู่", "หลุด"), g.lan_up === false ? "bad" : ""],
      ["สัญญาณ Wi-Fi", rssiText(g.rssi_dbm), g.rssi_dbm !== null && g.rssi_dbm < -80 ? "warn" : ""],
      ["อ่านพลาดสะสม", g.read_errors === null ? "-" : `${fmt(g.read_errors)} ครั้ง`, ""],
      ["ปัญหาล่าสุด", g.last_end_code ? `<code>${esc(g.last_end_code)}</code> ${esc(END_TH[g.last_end_code] || "ดูคู่มือ SLMP end code")}` : "-", g.last_end_code ? "warn" : ""],
      ["ข้อมูลค้างส่ง (หน่วยความจำ)", g.buffered_bytes ? `${fmt(g.buffered_bytes)} ไบต์` : "ไม่มี", g.buffered_bytes ? "warn" : ""],
      ["ทำงานต่อเนื่อง", uptimeText(g.uptime_s), ""],
      ["เฟิร์มแวร์", esc(g.fw || "-") + (g.source ? ` · ${esc(g.source.toUpperCase())}` : ""), ""],
      ["หน่วยความจำว่าง", g.heap_free ? `${fmt(Math.round(g.heap_free / 1024))} KB` : "-", ""],
      // v2 health (firmware 2.x / bridge): hidden when the gateway does not send them
      rr && ["บูตครั้งล่าสุดเพราะ", `${esc(rr[0])} <code>${esc(g.reset_reason)}</code>`, rr[1]],
      has("boot_count") && ["จำนวนครั้งที่บูต", `${fmt(g.boot_count)} ครั้ง`, ""],
      has("tls_verified") && ["การเข้ารหัส HTTPS", g.tls_verified ? "✓ ตรวจใบรับรองแล้ว" : "✕ ไม่ตรวจใบรับรอง (setInsecure)", g.tls_verified ? "" : "warn"],
      has("queue_depth") && ["คิวรอส่ง (อ่าน → ส่ง)", `${fmt(g.queue_depth)} รายการ`, g.queue_depth > 20 ? "warn" : ""],
      has("stack_min") && ["สแตกเหลือน้อยสุด", `${fmt(g.stack_min)} ไบต์`, g.stack_min < 1024 ? "warn" : ""],
      has("ota_enabled") && ["อัปเดตผ่าน LAN (OTA) / หน้าเว็บบอร์ด", g.ota_enabled ? "เปิด (ต้องใช้รหัสผ่าน)" : "ปิด", ""],
    ].filter(Boolean);
    box.innerHTML = items.map(([k, v, c]) => `<div class="ds-readout sm ds-gw-item ${c ? "is-" + c : ""}"><div class="ds-label">${c ? "⚠ " : ""}${k}</div><div class="ds-gw-v">${v}</div></div>`).join("");
    renderGatewaySeen();
  }

  async function loadTags() {
    const { data, error } = await ctx.sb.from("plc_tags").select("*").eq("machine_id", ctx.machine.machine_id)
      .order("sort_order").order("id");
    if (error) { DS.toast("อ่านขา PLC ไม่ได้: " + error.message, "error", 8000); ctx.tags = []; return; }
    ctx.tags = data || [];
    window.dispatchEvent(new CustomEvent("plc:tags", { detail: ctx.tags }));
  }

  function subscribeTags() {
    if (ctx.channel) ctx.sb.removeChannel(ctx.channel);
    ctx.channel = ctx.sb.channel("tags-" + ctx.machine.machine_id)
      .on("postgres_changes", { event: "*", schema: "public", table: "plc_tags", filter: `machine_id=eq.${ctx.machine.machine_id}` },
        async () => { await loadTags(); renderPlcView(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "gateway_status", filter: `machine_id=eq.${ctx.machine.machine_id}` },
        (p) => { ctx.gw = p.new && p.new.machine_id ? p.new : null; renderGateway(); })
      .subscribe();
  }

  window.addEventListener("plc:tags-reload", async () => { if (ctx.machine) { await loadTags(); renderPlcView(); } });

  const valuesOf = (row) => W.valuesOf(row, ctx.tags);
  const tagState = (t) => W.tagState(t, ctx.values[t.tag_key]);
  const valueText = (t) => W.valueText(t, ctx.values[t.tag_key]);

  // ---------------- PLC view ----------------
  function renderPlcView() {
    if (!ctx.machine) return;
    $("plc-model").textContent = ctx.machine.plc_model || "FX5U";
    renderLeds();
    renderIoBits();
    renderWidgets();
    renderTable();
    renderAge();
  }

  function renderLive() { renderLeds(); renderIoBits(); updateWidgets(); renderTable(); renderAge(); }

  function renderAge() {
    const el = $("plc-age");
    if (!ctx.latest) { el.textContent = "ยังไม่มีข้อมูล"; el.className = "stale"; return; }
    const s = Math.max(0, Math.round((Date.now() - new Date(ctx.latest.recorded_at).getTime()) / 1000));
    el.textContent = s < 60 ? `อัปเดต ${s} วินาทีที่แล้ว` : `อัปเดต ${new Date(ctx.latest.recorded_at).toLocaleString("th-TH", { hour12: false })}`;
    el.className = s > 15 ? "stale" : "";
    const pwr = document.querySelector('.plc-led[data-led="PWR"]');
    if (pwr) pwr.className = "plc-led status " + (s <= 15 ? "on good" : "off");
  }

  function tagForDevice(dev) { return ctx.tags.find((t) => t.enabled && t.device === dev); }

  function renderLeds() {
    const fresh = ctx.latest && (Date.now() - new Date(ctx.latest.recorded_at).getTime()) < 15000;
    const status = ctx.latest ? Number(ctx.latest.machine_status) : null;
    const alarm = ctx.latest ? Number(ctx.latest.alarm_code) : 0;
    const box = (l) => `left:${l.x}%;top:${l.y}%;width:${l.w}%;height:${l.h}%`;
    const io = (l, kind) => {
      const t = tagForDevice(l.dev);
      const v = t ? ctx.values[t.tag_key] : undefined;
      const st = !t || v === undefined ? "none" : v ? "on " + kind : "off";
      const title = `${l.dev}${t ? " · " + t.name_th : " · ยังไม่ได้ตั้งขานี้"}${v === undefined ? "" : v ? " · ON" : " · OFF"}`;
      return `<span class="plc-led ${st}" style="${box(l)}" title="${esc(title)}" aria-label="${esc(title)}"></span>`;
    };
    const stLed = (l) => {
      let st = "off";
      if (l.id === "PWR" && fresh) st = "on good";
      if (l.id === "P.RUN" && fresh && status !== null && status !== 0) st = "on good";
      if (l.id === "ERR" && fresh && alarm) st = "on bad";
      return `<span class="plc-led status ${st}" data-led="${l.id}" style="${box(l)}" title="${l.id}"></span>`;
    };
    $("plc-leds").innerHTML = LED_IN.map((l) => io(l, "in")).join("") + LED_OUT.map((l) => io(l, "out")).join("") + LED_STATUS.map(stLed).join("");
  }

  function renderIoBits() {
    const bits = ctx.tags.filter((t) => t.enabled && t.data_type === "bool");
    if (!bits.length) { $("io-bits").innerHTML = `<p class="empty">ยังไม่มีขาบิต (X/Y/M) — เพิ่มได้ในหน้า ตั้งค่า</p>`; return; }
    const groups = [["X", "ขาเข้า X"], ["Y", "ขาออก Y"], ["M", "บิตภายใน M"]];
    $("io-bits").innerHTML = groups.map(([k, label]) => {
      const list = bits.filter((t) => t.device.startsWith(k));
      if (!list.length) return "";
      return `<div class="io-group"><div class="label">${label}</div><div class="io-chips">${list.map((t) => {
        const v = ctx.values[t.tag_key];
        const st = v === undefined ? "none" : v ? "on" : "off";
        return `<span class="io-chip ${st} ${k === "Y" ? "out" : ""}" title="${esc(t.name_th)}"><i aria-hidden="true"></i><b>${esc(t.device)}</b> ${esc(t.name_th)}<em>${v === undefined ? "-" : v ? "ON" : "OFF"}</em></span>`;
      }).join("")}</div></div>`;
    }).join("");
  }

  // ---------------- widgets ----------------
  const widgetInner = (t) => W.tagInner(t, ctx.values[t.tag_key], t.display);

  function renderWidgets() {
    Object.values(ctx.charts).forEach((c) => c.destroy());
    ctx.charts = {};
    const list = ctx.tags.filter((t) => t.enabled && t.display !== "hidden");
    if (!list.length) { $("widget-grid").innerHTML = `<p class="empty">ยังไม่มีขาที่ตั้งให้แสดงผล</p>`; return; }
    $("widget-grid").innerHTML = list.map((t) =>
      `<div class="widget wt-${t.display}" data-tag="${esc(t.tag_key)}">${widgetInner(t)}</div>`).join("");
    list.filter((t) => t.display === "chart").forEach(initTagChart);
  }

  function updateWidgets() {
    document.querySelectorAll("#widget-grid .widget").forEach((el) => {
      const t = ctx.tags.find((x) => x.tag_key === el.dataset.tag);
      if (!t) return;
      if (t.display === "chart") {
        W.updateChartHead(el, t, ctx.values[t.tag_key]);
      } else {
        el.innerHTML = widgetInner(t);
      }
    });
  }

  function initTagChart(t) {
    const canvas = document.querySelector(`#widget-grid canvas[data-chart="${CSS.escape(t.tag_key)}"]`);
    const ch = W.lineChart(canvas, t.decimals, t.unit);
    if (ch) ctx.charts[t.tag_key] = ch;
  }

  async function loadTagCharts() {
    const keys = Object.keys(ctx.charts);
    if (!keys.length || !ctx.machine) return;
    await Promise.all(keys.map(async (k) => {
      const { data, error } = await ctx.sb.rpc("tag_series", {
        p_machine_id: ctx.machine.machine_id, p_tag_key: k, p_minutes: ctx.minutes, p_source: ctx.source || null,
      });
      const ch = ctx.charts[k];
      if (error || !ch) { if (error) console.error(error); return; }
      ch.data.datasets[0].data = (data || []).map((r) => ({ x: new Date(r.bucket).getTime(), y: Number(r.value) }));
      ch.update("none");
    }));
  }

  function pushChartPoints() {
    if (!ctx.latest) return;
    const x = new Date(ctx.latest.recorded_at).getTime();
    const cutoff = Date.now() - ctx.minutes * 60000;
    for (const [k, ch] of Object.entries(ctx.charts)) {
      const v = ctx.values[k];
      if (v === undefined) continue;
      const d = ch.data.datasets[0].data;
      if (d.length && d[d.length - 1].x >= x) continue;
      d.push({ x, y: v });
      while (d.length && d[0].x < cutoff) d.shift();
      ch.update("none");
    }
  }

  // ---------------- live table ----------------
  function renderTable() {
    const body = $("live-table").tBodies[0];
    if (!ctx.tags.length) { body.innerHTML = `<tr><td colspan="8" class="empty">ยังไม่มีขา PLC — เพิ่มในหน้า ตั้งค่า</td></tr>`; return; }
    body.innerHTML = ctx.tags.map((t) => {
      const st = tagState(t);
      const lim = [t.alarm_low !== null && t.alarm_low !== undefined ? `≤ ${fmt(t.alarm_low, t.decimals)}` : "", t.alarm_high !== null && t.alarm_high !== undefined ? `≥ ${fmt(t.alarm_high, t.decimals)}` : ""].filter(Boolean).join(" · ");
      return `<tr class="${t.enabled ? "" : "disabled"} ${st === "high" || st === "low" ? "alarm" : ""}">
        <td><code>${esc(t.device)}</code></td><td>${esc(t.name_th)}</td><td>${esc(IO_TYPES[t.io_type] || t.io_type)}</td>
        <td>${esc(t.data_type.toUpperCase())}</td>
        <td class="num">${st === "high" || st === "low" ? "⚠ " : ""}${t.enabled ? valueText(t) : "ปิดใช้"}</td><td>${esc(t.unit)}</td>
        <td>${lim || "-"}</td><td>${t.role ? esc(ROLES[t.role]) : "-"}</td></tr>`;
    }).join("");
    $("tbl-time").textContent = ctx.latest ? "ข้อมูลเวลา " + new Date(ctx.latest.recorded_at).toLocaleTimeString("th-TH", { hour12: false }) : "ยังไม่มีข้อมูล";
  }

  // ---------------- settings: machine ----------------
  const MACHINE_FIELDS = ["machine_name", "plc_model", "ideal_cycle_time_ms", "poll_ms", "current_limit_a", "temp_limit_c",
    "cycle_limit_ms", "normal_current_a", "normal_temp_c", "electricity_rate_thb", "emission_factor",
    "mb_x_base", "mb_y_base", "mb_m_base", "mb_d_base", "protocol"];
  const TEXT_FIELDS = ["machine_name", "plc_model", "protocol"];
  const UNS_FIELDS = ["site", "area", "line"];
  const UNS_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
  const hasUns = () => !!ctx.machine && "site" in ctx.machine;      // columns exist after the v2 migration

  function fillMachineForm() {
    const f = $("machine-form");
    $("mf-id").textContent = ctx.machine.machine_id;
    MACHINE_FIELDS.forEach((k) => { if (f.elements[k]) f.elements[k].value = ctx.machine[k] ?? ""; });
    $("mf-uns-fields").hidden = !hasUns();
    if (hasUns()) UNS_FIELDS.forEach((k) => { f.elements[k].value = ctx.machine[k] || W.UNS_DEFAULT[k]; });
    $("mf-uns").textContent = W.uns(ctx.machine) || "-";
    $("mf-cmd").checked = !!ctx.machine.cmd_enabled;
    $("mf-msg").textContent = "";
  }

  $("machine-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const patch = {};
    MACHINE_FIELDS.forEach((k) => {
      const el = f.elements[k];
      if (!el) return;
      patch[k] = TEXT_FIELDS.includes(k) ? el.value.trim() : num(el.value);
    });
    if (hasUns()) {
      for (const k of UNS_FIELDS) {
        const v = f.elements[k].value.trim().toLowerCase();
        if (!UNS_RE.test(v)) { $("mf-msg").textContent = `${k}: ใช้ได้เฉพาะ a-z 0-9 - _ ไม่เกิน 32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข`; f.elements[k].focus(); return; }
        patch[k] = v;
      }
    }
    const btn = e.submitter; if (btn) btn.disabled = true;
    const error = window.Role.rowsError(await ctx.sb.from("machines").update(patch).eq("machine_id", ctx.machine.machine_id).select("machine_id"), "machine");
    if (btn) btn.disabled = false;
    $("mf-msg").textContent = error ? "บันทึกไม่สำเร็จ: " + error.message : "";
    if (!error) DS.toast(`บันทึกเครื่อง ${ctx.machine.machine_id} แล้ว`, "ok");
    if (!error) window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: ctx.machine.machine_id } }));
  });

  $("add-machine-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const id = f.elements.machine_id.value.trim().toLowerCase();
    const name = f.elements.machine_name.value.trim();
    const msg = $("am-msg");
    if (!/^[a-z0-9_-]{1,50}$/.test(id)) { msg.textContent = "รหัสเครื่องใช้ได้เฉพาะ a-z 0-9 - _"; return; }
    const { error } = await ctx.sb.from("machines").insert({ machine_id: id, machine_name: name, plc_model: ctx.machine?.plc_model || "FX5U" });
    if (error) { msg.textContent = "เพิ่มไม่สำเร็จ: " + error.message; return; }
    if (f.elements.copy_tags.checked && ctx.tags.length) {
      const copy = ctx.tags.map(({ id: _id, updated_at: _u, machine_id: _m, ...t }) => ({ ...t, machine_id: id }));
      const { error: tErr } = await ctx.sb.from("plc_tags").insert(copy);
      if (tErr) { msg.textContent = "เพิ่มเครื่องแล้ว แต่คัดลอกขาไม่สำเร็จ: " + tErr.message; }
    }
    if (!msg.textContent.startsWith("เพิ่มเครื่องแล้ว")) msg.textContent = `เพิ่ม ${id} แล้ว ✓`;
    f.reset();
    window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: id } }));
  });

  // tag editor: tageditor.js (list + drawer)
})();
