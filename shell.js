/* App shell (Design System 1.0 + IA draft 1.0): routing, page titles, sidebar, alarm banner,
 * plant overview (L1), AI drawer, user menu, clock / connection.
 * Pages are the existing .tab-page blocks; other scripts learn the page through window.__plcPage + "plc:tab".
 *   #plant · #machine/overview · #machine/io · #machine/events · #alarms · #trend · #dash · #devices · #gateway · #system · #users
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = DS;

  const PAGES = {
    "plant":            { el: "tab-plant",    nav: "plant",   crumb: "ติดตาม",                 title: "ภาพรวมโรงงาน",         legacy: "plant" },
    "machine/overview": { el: "tab-overview", nav: "machine", crumb: "ติดตาม › เครื่องจักร",     title: "ภาพรวมเครื่อง",         legacy: "overview", machine: true, tools: true },
    "machine/io":       { el: "tab-plc",      nav: "machine", crumb: "ติดตาม › เครื่องจักร",     title: "I/O & Device Monitor", legacy: "plc",      machine: true, tools: "source" },
    "machine/events":   { el: "tab-alarms",   nav: "machine", crumb: "ติดตาม › เครื่องจักร",     title: "เหตุการณ์",              legacy: "alarms",   machine: true },
    "alarms":           { el: "tab-alarms",   nav: "alarms",  crumb: "ติดตาม",                 title: "Alarm & เหตุการณ์",      legacy: "alarms",   machine: "name" },
    "dash":             { el: "tab-dash",     nav: "dash",    crumb: "วิเคราะห์",               title: "แดชบอร์ดของฉัน",        legacy: "dash",     tools: true },
    "devices":          { el: "tab-devices",  nav: "devices", crumb: "วิศวกรรม",               title: "อุปกรณ์ & ขา PLC",       legacy: "settings", machine: "name" },
    "gateway":          { el: "tab-gateway",  nav: "gateway", crumb: "วิศวกรรม",               title: "Gateway & การสื่อสาร",   legacy: "gateway",  machine: "name" },
    "trend":            { el: "tab-trend",    nav: "trend",   crumb: "วิเคราะห์",               title: "Trend",                legacy: "trend" },
    "system":           { el: "tab-system",   nav: "system",  crumb: "ระบบ",                   title: "ตั้งค่าระบบ",             legacy: "system" },
    "users":            { el: "tab-users",    nav: "users",   crumb: "ระบบ",                   title: "ผู้ใช้ & สิทธิ์",           legacy: "users" },
  };
  const LEGACY = { "": "plant", overview: "machine/overview", plc: "machine/io", settings: "devices", machine: "machine/overview" };
  const S = { sb: null, machine: null, machines: [], row: null, alarmChannel: null, plantTimer: null, page: "plant" };

  // ---------------- routing ----------------
  function route() {
    let key = decodeURIComponent(location.hash.replace(/^#/, ""));
    key = LEGACY[key] ?? key;
    if (!PAGES[key]) key = "plant";
    const p = PAGES[key];
    S.page = key;
    document.querySelectorAll(".tab-page").forEach((el) => { el.hidden = el.id !== p.el; });
    document.querySelectorAll(".ds-nav-item[data-page]").forEach((a) => {
      if (a.dataset.page === p.nav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $("machine-tabs").hidden = p.machine !== true;
    document.querySelectorAll("#machine-tabs .ds-tab").forEach((t) => t.setAttribute("aria-selected", key === "machine/" + t.dataset.sub ? "true" : "false"));
    const tools = $("page-tools");
    tools.hidden = !p.tools;
    tools.querySelectorAll("label:nth-of-type(2), #btn-csv").forEach((el) => { el.hidden = p.tools === "source"; });
    renderTitle();
    $("app-view").classList.remove("nav-open");
    window.__plcPage = p.legacy;
    window.dispatchEvent(new CustomEvent("plc:tab", { detail: p.legacy }));
    if (key === "plant") loadPlant();
    window.scrollTo(0, 0);
  }
  function renderTitle() {
    const p = PAGES[S.page];
    const m = S.machine;
    $("crumb").textContent = p.crumb;
    $("page-title").textContent = p.machine && m ? (p.machine === true ? `${m.machine_id} · ${p.title}` : `${p.title} · ${m.machine_id}`) : p.title;
    document.title = `${$("page-title").textContent} — PLC Cloud Monitor`;
    renderState();
  }
  function renderState() {
    const el = $("page-state");
    const p = PAGES[S.page];
    if (!p.machine || !S.row) { el.innerHTML = ""; return; }
    el.innerHTML = stateChip(S.row);
  }
  const STATE = { 0: ["stop", "หยุด"], 1: ["run", "กำลังผลิต"], 2: ["idle", "ว่าง"], 3: ["alarm", "Alarm"] };
  function stateChip(row, stale) {
    if (!row) return `<span class="ds-state unknown">ไม่มีข้อมูล</span>`;
    if (stale) return `<span class="ds-state offline">ขาดการติดต่อ</span>`;
    const [cls, txt] = STATE[row.machine_status] || ["unknown", "ไม่ทราบ"];
    return `<span class="ds-state ${cls}">${txt}</span>`;
  }

  window.addEventListener("hashchange", route);
  document.querySelectorAll('.ds-nav-item[aria-disabled="true"]').forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    DS.toast(`${a.firstChild.textContent.trim()}: กำลังพัฒนา · ${a.title}`, "info", 5000);
  }));

  // ---------------- data from app.js ----------------
  window.addEventListener("plc:context", async (e) => {
    const first = !S.sb;
    Object.assign(S, { sb: e.detail.sb, machine: e.detail.machine, machines: e.detail.machines || [] });
    renderTitle();
    if (first) {
      const { data } = await S.sb.auth.getUser();
      $("user-name").textContent = data?.user?.email?.split("@")[0] || "บัญชี";
      subscribeAlarms();
      loadAlarms();
    }
    if (S.page === "plant") loadPlant();
  });
  window.addEventListener("plc:row", (e) => { S.row = e.detail; renderState(); });
  window.addEventListener("plc:logout", () => {
    if (S.alarmChannel && S.sb) S.sb.removeChannel(S.alarmChannel);
    Object.assign(S, { sb: null, alarmChannel: null, row: null });
  });

  // ---------------- clock + connection ----------------
  DS.clock($("clock"));
  setInterval(() => {
    const rt = ($("foot-rt")?.textContent || "").includes("เชื่อมต่อแล้ว");
    const age = S.row ? Math.max(0, Math.round((Date.now() - new Date(S.row.recorded_at).getTime()) / 1000)) : null;
    const ageTxt = age === null ? "ยังไม่มีข้อมูล" : age < 60 ? `${age} วิ` : age < 3600 ? `${Math.floor(age / 60)} นาที` : "นานแล้ว";
    const stale = age === null || age > 15;
    $("conn").innerHTML = `<span aria-hidden="true">${rt ? "●" : "○"}</span> ${rt ? "Realtime" : "ไม่ได้เชื่อม Realtime"} · ข้อมูล ${ageTxt}`;
    $("conn").classList.toggle("is-stale", stale);
    $("conn").title = stale ? "ไม่มีข้อมูลใหม่เกิน 15 วินาที — ตรวจ Gateway / อินเทอร์เน็ต" : "ข้อมูลสด";
  }, 1000);

  // ---------------- alarm banner (open events of every machine) ----------------
  const prioOf = (a) => a.priority ?? (a.severity === "CRITICAL" ? 1 : a.event_type === "TAG_ALARM" ? 2 : a.event_type === "GATEWAY_OFFLINE" ? 4 : 3);
  async function loadAlarms() {
    if (!S.sb) return;
    const { data, error } = await S.sb.from("anomalies").select("*")
      .eq("resolved", false).order("detected_at", { ascending: false }).limit(200);
    if (error) return;
    const list = data || [];
    const counts = [1, 2, 3, 4].map((p) => list.filter((a) => prioOf(a) === p).length);
    const unack = list.filter((a) => !a.acknowledged_at);
    const b = $("alarm-banner");
    b.classList.toggle("is-clear", !list.length);
    b.classList.toggle("ds-unack", unack.length > 0);          // ISA-18.2: only unacknowledged alarms blink
    $("alarm-counts").innerHTML = counts.map((n, i) => (n ? `<span class="ds-count">${DS.prio(i + 1)}${n}</span>` : "")).join("");
    const top = unack[0] || list[0];
    $("alarm-text").innerHTML = top
      ? `<b class="ds-num">${esc(new Date(top.detected_at).toLocaleTimeString("th-TH", { hour12: false }))}</b> ${esc(top.machine_id)} · ${esc(top.summary)}`
      : "ไม่มี Alarm ค้าง";
    b.setAttribute("aria-label", list.length ? `Alarm ค้าง ${list.length} รายการ ล่าสุด ${top.summary} ไปหน้า Alarm` : "ไม่มี Alarm ค้าง");
    const worst = counts.findIndex((n) => n > 0) + 1;
    $("nav-alarm-count").innerHTML = list.length ? `${DS.prio(worst)}${list.length}` : "";
  }
  function subscribeAlarms() {
    if (S.alarmChannel) S.sb.removeChannel(S.alarmChannel);
    S.alarmChannel = S.sb.channel("shell-alarms")
      .on("postgres_changes", { event: "*", schema: "public", table: "anomalies" }, () => { loadAlarms(); if (S.page === "plant") loadPlant(); })
      .subscribe();
  }
  setInterval(loadAlarms, 60000);
  window.addEventListener("plc:alarms-changed", () => { loadAlarms(); if (S.page === "plant") loadPlant(); });

  // ---------------- plant overview (L1) ----------------
  async function loadPlant() {
    if (!S.sb) { $("plant-grid").innerHTML = `<div class="ds-empty">กำลังโหลด…</div>`; return; }
    if (!S.machines.length) { $("plant-grid").innerHTML = `<div class="ds-empty">ยังไม่มีเครื่อง</div>`; return; }
    const ids = S.machines.map((m) => m.machine_id);
    const [rows, al, gws] = await Promise.all([
      Promise.all(ids.map((id) => S.sb.from("telemetry").select("*").eq("machine_id", id).order("recorded_at", { ascending: false }).limit(1)
        .then(({ data }) => [id, data?.[0] || null]))),
      S.sb.from("anomalies").select("*").eq("resolved", false).limit(500),
      S.sb.from("gateway_status").select("machine_id, updated_at, plc_ok"),
    ]);
    const latest = Object.fromEntries(rows);
    const alarms = {};
    for (const a of al.data || []) (alarms[a.machine_id] ||= []).push(prioOf(a));
    const gw = Object.fromEntries((gws.data || []).map((g) => [g.machine_id, g]));
    const fmt = (v, d = 0) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("th-TH", { maximumFractionDigits: d, minimumFractionDigits: d }));
    const card = (m) => {
      const r = latest[m.machine_id];
      const age = r ? (Date.now() - new Date(r.recorded_at).getTime()) / 1000 : null;
      const stale = age === null || age > 60;
      const a = alarms[m.machine_id] || [];
      const g = gw[m.machine_id];
      const gOnline = g && Date.now() - new Date(g.updated_at).getTime() < 15000;
      return `<button class="ds-panel ds-plant-card" type="button" data-mid="${esc(m.machine_id)}" aria-label="เปิดหน้าเครื่อง ${esc(m.machine_id)}">
        <div class="ds-panel-head"><h2>${esc(m.machine_id)}</h2><span class="ds-hint">${esc(m.machine_name)}</span>
          <div class="ds-panel-tools">${a.length ? `<span class="ds-count">${DS.prio(Math.min(...a))}${a.length}</span>` : `<span class="ds-hint">ไม่มี Alarm</span>`}</div></div>
        <div class="ds-panel-body ds-grid">
          <div>${stateChip(r, stale)}</div>
          <div class="ds-grid cols-2">
            <div class="ds-readout sm"><div class="ds-label">ชิ้นดี / เสีย</div><div class="ds-v">${fmt(r?.good_count)} / ${fmt(r?.ng_count)}</div></div>
            <div class="ds-readout sm"><div class="ds-label">รอบเวลา</div><div class="ds-v">${fmt(r?.cycle_time_ms)} <small>ms</small></div></div>
            <div class="ds-readout sm"><div class="ds-label">กระแส</div><div class="ds-v">${fmt(r?.motor_current_a, 1)} <small>A</small></div></div>
            <div class="ds-readout sm"><div class="ds-label">อุณหภูมิ</div><div class="ds-v">${fmt(r?.motor_temp_c, 1)} <small>°C</small></div></div>
          </div>
          <div class="ds-hint">${r ? `ข้อมูลล่าสุด ${new Date(r.recorded_at).toLocaleTimeString("th-TH", { hour12: false })} · ${esc(String(r.source).toUpperCase())}` : "ยังไม่มีข้อมูล"}
            · Gateway ${g ? (gOnline ? "ออนไลน์" : "ออฟไลน์") : "-"}</div>
          ${PlcW.uns(m) ? `<code class="ds-uns">${esc(PlcW.uns(m))}</code>` : ""}
        </div></button>`;
    };
    // Unified Namespace (Contract v2 §6): Site › Area › Line; older databases (no site column) = one group
    const D = PlcW.UNS_DEFAULT;
    const key = (m) => ("site" in m ? [m.site || D.site, m.area || D.area, m.line || D.line] : null);
    if (!S.machines.some((m) => key(m))) { $("plant-grid").innerHTML = `<div class="ds-grid cols-3">${S.machines.map(card).join("")}</div>`; return; }
    const groups = new Map();
    for (const m of S.machines) {
      const k = key(m).join(" › ");
      if (!groups.has(k)) groups.set(k, { k: key(m), list: [] });
      groups.get(k).list.push(m);
    }
    const sorted = [...groups.values()].sort((x, y) => x.k.join("/").localeCompare(y.k.join("/")));
    // site › area headings, the lines of one area side by side
    const tree = [];
    for (const g of sorted) {
      const [site, area] = g.k;
      let st = tree.find((x) => x.site === site);
      if (!st) tree.push(st = { site, areas: [] });
      let ar = st.areas.find((x) => x.area === area);
      if (!ar) st.areas.push(ar = { area, lines: [] });
      ar.lines.push(g);
    }
    $("plant-grid").innerHTML = tree.map(({ site, areas }) => `<h2 class="ds-uns-site">Site <code>${esc(site)}</code></h2>` + areas.map(({ area, lines }) =>
      `<h3 class="ds-uns-area">Area <code>${esc(area)}</code></h3><div class="ds-uns-lines">${lines.map(({ k: [, , line], list }) => {
        const bad = list.reduce((n, m) => n + (alarms[m.machine_id]?.length || 0), 0);
        return `<section class="ds-uns-line" aria-label="Line ${esc(line)}">
          <h4 class="ds-sub">Line <code>${esc(line)}</code> <span class="ds-hint">${list.length} เครื่อง${bad ? ` · Alarm ค้าง ${bad}` : ""}</span></h4>
          <div class="ds-grid">${list.map(card).join("")}</div></section>`;
      }).join("")}</div>`).join("")).join("");
  }
  $("plant-grid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-mid]");
    if (!card) return;
    const sel = $("f-machine");
    if (sel.value !== card.dataset.mid) { sel.value = card.dataset.mid; sel.dispatchEvent(new Event("change")); }
    location.hash = "#machine/overview";
  });
  setInterval(() => { if (S.page === "plant") loadPlant(); }, 15000);

  // ---------------- AI drawer, user menu, mobile nav ----------------
  const ai = DS.drawer($("ai-drawer"));
  $("ai-btn").addEventListener("click", ai.open);
  const pop = $("user-pop"), ub = $("user-btn");
  const setPop = (open) => { pop.hidden = !open; ub.setAttribute("aria-expanded", open ? "true" : "false"); };
  ub.addEventListener("click", (e) => { e.stopPropagation(); setPop(pop.hidden); });
  document.addEventListener("click", (e) => { if (!pop.hidden && !pop.contains(e.target)) setPop(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setPop(false); });
  DS.navToggle($("app-view"), $("menu-btn"));

  route();
})();
