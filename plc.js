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
    input: $t("ขาเข้า (X)"), output: $t("ขาออก (Y)"), internal: $t("บิตภายใน (M/L/B…)"), register: $t("รีจิสเตอร์ (D/W/R…)"),
    analog: $t("อนาล็อก"), timer: $t("ไทม์เมอร์ (T)"), counter: $t("ตัวนับ (C)"), system: $t("พิเศษ (SM/SD)"),
  };
  const DATA_TYPES = ["bool", "int16", "uint16", "int32", "uint32", "float32"];
  const DISPLAYS = { number: $t("ตัวเลข"), gauge: $t("เกจ"), lamp: $t("หลอดไฟ"), chart: $t("กราฟ"), hidden: $t("ซ่อน") };
  const ROLES = {
    "": "-", status: $t("สถานะบอร์ด (0-3)"), good_count: $t("ตัวนับชิ้นดี"), ng_count: $t("ตัวนับชิ้นเสีย"),
    cycle_time_ms: $t("รอบเวลา (ms)"), alarm_code: $t("รหัส Alarm"), motor_current_a: $t("กระแสมอเตอร์ (A)"),
    power_watt: $t("กำลังไฟ (W)"), motor_temp_c: $t("อุณหภูมิมอเตอร์ (°C)"), remote_mode: $t("สวิตช์ Local/Remote (1=Remote)"),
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

  // FX5U-32M front, drawn here as SVG (no photo): LED positions in viewBox 0 0 640 300
  const LED_COL = (i) => 448 + (i % 8) * 18;
  const LED_IN = Array.from({ length: 16 }, (_, i) => ({ dev: "X" + i.toString(8), x: LED_COL(i), y: i < 8 ? 92 : 106 }));
  const LED_OUT = Array.from({ length: 16 }, (_, i) => ({ dev: "Y" + i.toString(8), x: LED_COL(i), y: i < 8 ? 190 : 204 }));
  const LED_STATUS = [
    { id: "PWR", x: 448, y: 136 }, { id: "ERR", x: 448, y: 150 }, { id: "P.RUN", x: 448, y: 164 }, { id: "BAT", x: 520, y: 136 },
  ];
  function fx5uFront(leds) {
    const screws = (y) => Array.from({ length: 19 }, (_, k) => { const x = 36 + k * 31.5;
      return `<rect x="${x - 11}" y="${y - 11}" width="22" height="22" rx="2" class="fx-term"/><circle cx="${x}" cy="${y}" r="6.5" class="fx-screw"/><path d="M${x - 4} ${y}h8" class="fx-slot"/>`; }).join("");
    const nums = (y) => Array.from({ length: 8 }, (_, k) => `<text x="${LED_COL(k) + 6}" y="${y}" class="fx-led-n">${k}</text>`).join("");
    return $t`<svg viewBox="0 0 640 300" class="fx5u" role="img" aria-label="หน้าบอร์ด FX5U-32M พร้อมไฟสถานะ">
      <rect x="1" y="1" width="638" height="298" rx="6" class="fx-body"/>
      <rect x="10" y="8" width="620" height="44" rx="3" class="fx-block"/>${screws(30)}
      <rect x="10" y="248" width="620" height="44" rx="3" class="fx-block"/>${screws(270)}
      <rect x="10" y="58" width="620" height="184" rx="2" class="fx-face"/>
      <rect x="24" y="72" width="150" height="58" rx="3" class="fx-cover"/><text x="34" y="90" class="fx-lbl">CARD</text>
      <rect x="34" y="98" width="56" height="8" rx="1" class="fx-slot-sd"/>
      <text x="108" y="90" class="fx-lbl">RUN</text><text x="108" y="120" class="fx-lbl">STOP/RESET</text>
      <rect x="140" y="95" width="10" height="20" rx="2" class="fx-switch"/><rect x="140" y="95" width="10" height="9" rx="2" class="fx-knob"/>
      <rect x="24" y="142" width="74" height="62" rx="3" class="fx-port"/><rect x="38" y="156" width="46" height="36" rx="2" class="fx-rj45"/>
      <path d="M52 192v-8h18v8" class="fx-rj45-tab"/><text x="24" y="220" class="fx-lbl">LAN</text>
      <rect x="110" y="142" width="64" height="62" rx="3" class="fx-port"/>
      ${[0, 1, 2, 3, 4].map((k) => `<circle cx="${124 + k * 9}" cy="173" r="3" class="fx-screw"/>`).join("")}<text x="110" y="220" class="fx-lbl">RS-485</text>
      <text x="210" y="222" class="fx-model">FX5U-32M</text>
      <rect x="420" y="66" width="198" height="168" rx="3" class="fx-window"/>
      <text x="428" y="84" class="fx-win-lbl">IN</text>${nums(84)}
      <text x="428" y="99" class="fx-win-lbl">0</text><text x="428" y="113" class="fx-win-lbl">1</text>
      ${LED_STATUS.map((l) => `<text x="${l.x + 18}" y="${l.y + 6}" class="fx-win-lbl">${l.id}</text>`).join("")}
      <text x="428" y="182" class="fx-win-lbl">OUT</text>${nums(182)}
      <text x="428" y="197" class="fx-win-lbl">0</text><text x="428" y="211" class="fx-win-lbl">1</text>
      ${leds}
    </svg>`;
  }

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

  window.addEventListener("plc:empty", (e) => {                  // a project without a machine: its first one is added here
    Object.assign(ctx, { sb: e.detail.sb, machine: null, machines: [], tags: [], latest: null, values: {}, gw: null });
    window.Role.load(ctx.sb).then(() => window.Role.apply($("tab-devices")));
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
    timeout: $t("PLC ไม่ตอบ (สายหลุดหรือ PLC ไม่ได้เปิด SLMP)"),
    connect: $t("ต่อ PLC ไม่ได้ (ตรวจ IP/พอร์ต และ SLMP Connection ใน GX Works3)"),
    C059: $t("PLC ไม่รับคำสั่ง (ตั้ง SLMP เป็น Binary หรือยัง)"),
    C056: $t("เลขอุปกรณ์เกินขอบเขตของ PLC (ตรวจขาบนเว็บ)"),
    C051: $t("จำนวนที่อ่านเกินขอบเขต (ตรวจขาบนเว็บ)"),
    C05C: $t("รูปแบบคำขอไม่ถูกต้อง"),
  };
  async function loadGateway() {
    const { data, error } = await ctx.sb.from("gateway_status").select("*").eq("machine_id", ctx.machine.machine_id).maybeSingle();
    ctx.gw = error ? null : data;
    renderGateway();
  }
  const gwAge = () => (ctx.gw ? Math.max(0, Math.round((Date.now() - new Date(ctx.gw.updated_at).getTime()) / 1000)) : null);
  const ago = (s) => (s < 60 ? $t`${s} วินาทีที่แล้ว` : s < 3600 ? $t`${Math.floor(s / 60)} นาทีที่แล้ว` : $t`${Math.floor(s / 3600)} ชม. ที่แล้ว`);
  function rssiText(d) {
    if (d === null || d === undefined) return "-";
    const q = d >= -60 ? $t("ดีมาก") : d >= -70 ? $t("ดี") : d >= -80 ? $t("พอใช้") : $t("อ่อน");
    return `${d} dBm (${q})`;
  }
  function uptimeText(s) {
    if (s === null || s === undefined) return "-";
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? $t`${d} วัน ${h} ชม.` : h ? $t`${h} ชม. ${m} นาที` : $t`${m} นาที`;
  }
  // reset reason of the last boot (gw.rr) -> Thai; bad = the board crashed or lost power
  const RR_TH = {
    POWERON: [$t("เปิดบอร์ดปกติ"), ""], SW: [$t("รีสตาร์ตจากโปรแกรม (เช่น หลังตั้งค่าหรืออัปเดต)"), ""],
    PANIC: [$t("โปรแกรมขัดข้อง (crash) แล้วรีสตาร์ตเอง"), "bad"], INT_WDT: [$t("Watchdog รีเซ็ต: interrupt ค้าง"), "bad"],
    TASK_WDT: [$t("Watchdog รีเซ็ต: งานค้างนานเกินไป"), "bad"], WDT: [$t("Watchdog รีเซ็ต"), "bad"],
    BROWNOUT: [$t("ไฟตก: แรงดันไฟเลี้ยงไม่พอ ตรวจแหล่งจ่าย 5 V"), "bad"], DEEPSLEEP: [$t("ตื่นจากโหมดประหยัดพลังงาน"), ""],
    EXT: [$t("รีเซ็ตจากขา EN / ปุ่มรีเซ็ต"), ""], SDIO: [$t("รีเซ็ตผ่าน SDIO"), ""], UNKNOWN: [$t("ไม่ทราบสาเหตุ"), "warn"],
  };
  function renderGatewaySeen() {
    const el = $("gw-seen");
    if (!el) return;
    const age = gwAge();
    if (age === null) { el.textContent = "-"; return; }
    const online = age <= 15;
    el.innerHTML = $t`<span class="ds-state ${online ? "run" : "offline"}">${online ? $t("ออนไลน์") : $t("ขาดการติดต่อ")}</span> ข้อมูลล่าสุด ${ago(age)}`;
  }
  function renderGateway() {
    const box = $("gw-panel");
    if (!box) return;
    // ESP32 direct machines have no PLC link: their row in the table above says everything
    $("gw-health").hidden = ctx.machine?.protocol === "direct";
    $("gw-h").textContent = $t`การเชื่อมต่อ PLC · ${ctx.machine?.machine_id || "-"}`;
    const g = ctx.gw;
    if (!g) { box.innerHTML = $t`<div class="ds-empty">ยังไม่มีข้อมูลจาก Gateway</div>`; renderGatewaySeen(); return; }
    const yes = (v, a, b) => (v === null || v === undefined ? "-" : v ? `✓ ${a}` : `✕ ${b}`);
    const has = (k) => g[k] !== undefined && g[k] !== null;
    const rr = has("reset_reason") ? RR_TH[g.reset_reason] || [g.reset_reason, "warn"] : null;
    const items = [
      ["PLC", yes(g.plc_ok, $t("อ่านได้ครบ"), $t("อ่านไม่ได้")), g.plc_ok === false ? "bad" : ""],
      [$t("สาย LAN (ฝั่ง PLC)"), yes(g.lan_up, $t("เชื่อมอยู่"), $t("หลุด")), g.lan_up === false ? "bad" : ""],
      [$t("สัญญาณ Wi-Fi"), rssiText(g.rssi_dbm), g.rssi_dbm !== null && g.rssi_dbm < -80 ? "warn" : ""],
      [$t("อ่านพลาดสะสม"), g.read_errors === null ? "-" : $t`${fmt(g.read_errors)} ครั้ง`, ""],
      [$t("ปัญหาล่าสุด"), g.last_end_code ? `<code>${esc(g.last_end_code)}</code> ${esc(END_TH[g.last_end_code] || $t("ดูคู่มือ SLMP end code"))}` : "-", g.last_end_code ? "warn" : ""],
      [$t("ข้อมูลค้างส่ง (หน่วยความจำ)"), g.buffered_bytes ? $t`${fmt(g.buffered_bytes)} ไบต์` : $t("ไม่มี"), g.buffered_bytes ? "warn" : ""],
      [$t("ทำงานต่อเนื่อง"), uptimeText(g.uptime_s), ""],
      [$t("เฟิร์มแวร์"), esc(g.fw || "-") + (g.source ? ` · ${esc(g.source.toUpperCase())}` : ""), ""],
      [$t("หน่วยความจำว่าง"), g.heap_free ? `${fmt(Math.round(g.heap_free / 1024))} KB` : "-", ""],
      // v2 health (firmware 2.x / bridge): hidden when the gateway does not send them
      rr && [$t("บูตครั้งล่าสุดเพราะ"), `${esc(rr[0])} <code>${esc(g.reset_reason)}</code>`, rr[1]],
      has("boot_count") && [$t("จำนวนครั้งที่บูต"), $t`${fmt(g.boot_count)} ครั้ง`, ""],
      has("tls_verified") && [$t("การเข้ารหัส HTTPS"), g.tls_verified ? $t("✓ ตรวจใบรับรองแล้ว") : $t("✕ ไม่ตรวจใบรับรอง (setInsecure)"), g.tls_verified ? "" : "warn"],
      has("queue_depth") && [$t("คิวรอส่ง (อ่าน → ส่ง)"), $t`${fmt(g.queue_depth)} รายการ`, g.queue_depth > 20 ? "warn" : ""],
      has("stack_min") && [$t("สแตกเหลือน้อยสุด"), $t`${fmt(g.stack_min)} ไบต์`, g.stack_min < 1024 ? "warn" : ""],
      has("ota_enabled") && [$t("อัปเดตผ่าน LAN (OTA) / หน้าเว็บบอร์ด"), g.ota_enabled ? $t("เปิด (ต้องใช้รหัสผ่าน)") : $t("ปิด"), ""],
    ].filter(Boolean);
    box.innerHTML = items.map(([k, v, c]) => `<div class="ds-readout sm ds-gw-item ${c ? "is-" + c : ""}"><div class="ds-label">${c ? "⚠ " : ""}${k}</div><div class="ds-gw-v">${v}</div></div>`).join("");
    renderGatewaySeen();
  }

  async function loadTags() {
    const { data, error } = await ctx.sb.from("plc_tags").select("*").eq("machine_id", ctx.machine.machine_id)
      .order("sort_order").order("id");
    if (error) { DS.toast($t("อ่านขา PLC ไม่ได้: ") + error.message, "error", 8000); ctx.tags = []; return; }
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
    const model = ctx.machine.plc_model || (ctx.machine.protocol === "direct" ? "" : "FX5U");
    ctx.isFx = /FX5U/i.test(model);
    $("plc-model").textContent = model;
    // the drawn front panel is an FX5U: other devices (ESP32 direct, other PLCs) show I/O bits only
    const fig = $("plc-photo").closest(".plc-figure");
    fig.hidden = !ctx.isFx;
    fig.parentElement.classList.toggle("no-figure", !ctx.isFx);
    renderLeds();
    renderIoBits();
    renderWidgets();
    renderTable();
    renderAge();
  }

  function renderLive() { renderLeds(); renderIoBits(); updateWidgets(); renderTable(); renderAge(); }

  function renderAge() {
    const el = $("plc-age");
    if (!ctx.latest) { el.textContent = $t("ยังไม่มีข้อมูล"); el.className = "stale"; return; }
    const s = Math.max(0, Math.round((Date.now() - new Date(ctx.latest.recorded_at).getTime()) / 1000));
    el.textContent = s < 60 ? $t`อัปเดต ${s} วินาทีที่แล้ว` : $t`อัปเดต ${new Date(ctx.latest.recorded_at).toLocaleString(I18n.locale, { hour12: false })}`;
    el.className = s > 15 ? "stale" : "";
    const pwr = document.querySelector('.fx-led[data-led="PWR"]');
    if (pwr) pwr.setAttribute("class", "fx-led status " + (s <= 15 ? "on good" : "off"));
  }

  function tagForDevice(dev) { return ctx.tags.find((t) => t.enabled && t.device === dev); }

  function renderLeds() {
    if (!ctx.isFx) return;
    const fresh = ctx.latest && (Date.now() - new Date(ctx.latest.recorded_at).getTime()) < 15000;
    const status = ctx.latest ? Number(ctx.latest.machine_status) : null;
    const alarm = ctx.latest ? Number(ctx.latest.alarm_code) : 0;
    const led = (l, st, title, extra = "") => `<rect x="${l.x}" y="${l.y}" width="12" height="7" rx="1" class="fx-led ${st}"${extra}><title>${esc(title)}</title></rect>`;
    const io = (l, kind) => {
      const t = tagForDevice(l.dev);
      const v = t ? ctx.values[t.tag_key] : undefined;
      const st = !t || v === undefined ? "none" : v ? "on " + kind : "off";
      return led(l, st, `${l.dev}${t ? " · " + t.name_th : $t(" · ยังไม่ได้ตั้งขานี้")}${v === undefined ? "" : v ? " · ON" : " · OFF"}`);
    };
    const stLed = (l) => {
      let st = "off";
      if (l.id === "PWR" && fresh) st = "on good";
      if (l.id === "P.RUN" && fresh && status !== null && status !== 0) st = "on good";
      if (l.id === "ERR" && fresh && alarm) st = "on bad";
      return led(l, "status " + st, l.id, ` data-led="${l.id}"`);
    };
    $("plc-photo").innerHTML = fx5uFront(LED_IN.map((l) => io(l, "in")).join("") + LED_OUT.map((l) => io(l, "out")).join("") + LED_STATUS.map(stLed).join(""));
  }

  function renderIoBits() {
    const bits = ctx.tags.filter((t) => t.enabled && t.data_type === "bool");
    if (!bits.length) { $("io-bits").innerHTML = $t`<p class="empty">ยังไม่มีขาบิต (X/Y/M)</p>`; return; }
    const groups = [["X", $t("ขาเข้า X")], ["Y", $t("ขาออก Y")], ["M", $t("บิตภายใน M")]];
    $("io-bits").innerHTML = groups.map(([k, label]) => {
      const list = bits.filter((t) => (t.device || "").startsWith(k));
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
    if (!list.length) { $("widget-grid").innerHTML = $t`<p class="empty">ยังไม่มีขาที่ตั้งให้แสดงผล</p>`; return; }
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
    if (!ctx.tags.length) { body.innerHTML = $t`<tr><td colspan="8" class="empty">ยังไม่มีขา PLC — เพิ่มในหน้า ตั้งค่า</td></tr>`; return; }
    body.innerHTML = ctx.tags.map((t) => {
      const st = tagState(t);
      const lim = [t.alarm_low !== null && t.alarm_low !== undefined ? `≤ ${fmt(t.alarm_low, t.decimals)}` : "", t.alarm_high !== null && t.alarm_high !== undefined ? `≥ ${fmt(t.alarm_high, t.decimals)}` : ""].filter(Boolean).join(" · ");
      return `<tr class="${t.enabled ? "" : "disabled"} ${st === "high" || st === "low" ? "alarm" : ""}">
        <td><code>${esc(t.device)}</code></td><td>${esc(t.name_th)}</td><td>${esc(IO_TYPES[t.io_type] || t.io_type)}</td>
        <td>${esc(t.data_type.toUpperCase())}</td>
        <td class="num">${st === "high" || st === "low" ? "⚠ " : ""}${t.enabled ? valueText(t) : $t("ปิดใช้")}</td><td>${esc(t.unit)}</td>
        <td>${lim || "-"}</td><td>${t.role ? esc(ROLES[t.role]) : "-"}</td></tr>`;
    }).join("");
    $("tbl-time").textContent = ctx.latest ? $t("ข้อมูลเวลา ") + new Date(ctx.latest.recorded_at).toLocaleTimeString(I18n.locale, { hour12: false }) : $t("ยังไม่มีข้อมูล");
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
      if (!el || (k === "protocol" && ctx.machine.protocol === "direct")) return;
      patch[k] = TEXT_FIELDS.includes(k) ? el.value.trim() : num(el.value);
    });
    if (hasUns()) {
      for (const k of UNS_FIELDS) {
        const v = f.elements[k].value.trim().toLowerCase();
        if (!UNS_RE.test(v)) { $("mf-msg").textContent = $t`${k}: ใช้ได้เฉพาะ a-z 0-9 - _ ไม่เกิน 32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข`; f.elements[k].focus(); return; }
        patch[k] = v;
      }
    }
    const btn = e.submitter; if (btn) btn.disabled = true;
    const error = window.Role.rowsError(await ctx.sb.from("machines").update(patch).eq("machine_id", ctx.machine.machine_id).select("machine_id"), "machine");
    if (btn) btn.disabled = false;
    $("mf-msg").textContent = error ? $t("บันทึกไม่สำเร็จ: ") + error.message : "";
    if (!error) DS.toast($t`บันทึกบอร์ด ${ctx.machine.machine_id} แล้ว`, "ok");
    if (!error) window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: ctx.machine.machine_id } }));
  });

  const mayDelete = () => { $("mf-del").hidden = $("mf-hist").hidden = window.Project?.role !== "admin" || !ctx.machine; };
  window.addEventListener("plc:context", mayDelete); window.addEventListener("plc:empty", mayDelete);
  $("mf-del").addEventListener("click", async () => {
    const id = ctx.machine.machine_id, b = $("mf-del");
    const text = await window.Hub.typed({ title: $t`ลบบอร์ด ${id}?`, body: $t("ลบแท็ก อุปกรณ์ Alarm และข้อมูลย้อนหลังของบอร์ดนี้ กู้คืนไม่ได้"), text: id });
    if (!text) return;
    b.disabled = true;
    let left = 1, error = null;                                  // a long history goes in portions
    for (let i = 0; i < 2000 && left && !error; i++) ({ data: left, error } = await ctx.sb.rpc("delete_machine", { p_machine_id: id, p_confirm: text }));
    b.disabled = false;
    if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    DS.toast($t`ลบ ${id} แล้ว`, "ok");
    window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));
  });

  /** stored values of the board: all of them, or the days from … to */
  $("mf-hist").addEventListener("click", () => {
    const m = ctx.machine, name = m.machine_name || m.machine_id, today = new Date().toLocaleDateString("sv");
    const d = window.Hub.dialog($t`<form><h2>ลบประวัติค่า</h2><div class="ds-dialog-body ds-grid">
      <div class="ds-btn-row"><label class="ds-check"><input type="radio" name="span" value="days" checked> ช่วงวันที่</label><label class="ds-check"><input type="radio" name="span" value="all"> ทั้งหมด</label></div>
      <div class="ds-form-grid" data-days><label class="ds-field">ตั้งแต่วันที่ <input class="ds-input num" type="date" name="from" max="${today}" value="${today}"></label><label class="ds-field">ถึงวันที่ <input class="ds-input num" type="date" name="to" max="${today}" value="${today}"></label></div>
      <label class="ds-field">พิมพ์ ${esc(name)} เพื่อยืนยัน <input class="ds-input" name="sure" autocomplete="off" spellcheck="false"></label><p class="msg" role="alert"></p></div>
      <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-cancel>ยกเลิก</button><button class="ds-btn danger" type="submit" disabled>ลบถาวร</button></div></form>`);
    const form = d.querySelector("form"), f = form.elements, go = d.querySelector("[type=submit]"), msg = d.querySelector(".msg"), days = d.querySelector("[data-days]");
    form.addEventListener("input", () => { days.hidden = f.span.value === "all"; go.disabled = f.sure.value.trim() !== name.trim(); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const all = f.span.value === "all", from = all ? null : new Date(`${f.from.value}T00:00`), to = all ? null : new Date(`${f.to.value}T00:00`);
      if (!all && !(from <= to)) { msg.textContent = $t("วันเริ่มต้องมาก่อนวันสิ้นสุด"); return; }
      if (to) to.setDate(to.getDate() + 1);                         // the last day counts whole
      go.disabled = true; msg.textContent = "";
      let left = 1, error = null;                                   // a long history goes in portions
      for (let i = 0; i < 2000 && left && !error; i++) ({ data: left, error } = await ctx.sb.rpc("delete_history", { p_machine_id: m.machine_id, p_from: from && from.toISOString(), p_to: to && to.toISOString(), p_confirm: f.sure.value.trim() }));
      if (error) { go.disabled = false; msg.textContent = $t("ลบไม่สำเร็จ: ") + error.message; return; }
      d.close();
      DS.toast($t("ลบประวัติค่าแล้ว"), "ok");
      window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: m.machine_id } }));
    });
  });

  // tag editor: tageditor.js (list + drawer)
})();
