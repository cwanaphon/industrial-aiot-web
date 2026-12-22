/* App shell (Design System 1.0 + IA draft 1.0): routing, page titles, sidebar, alarm banner,
 * AI drawer, user menu, clock / connection.
 * Pages are the existing .tab-page blocks; other scripts learn the page through window.__plcPage + "plc:tab".
 *   #machine/overview · #machine/io · #dash · #setup … #code · #gateway · #devices · #trend · #report · #alarms · #workflows · #projset · #users …
 * The program window around the pages (menus, toolbar, project tree, open tabs, status bar) is frame.js; it follows "shell:page".
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = DS;

  const BOARD = $t("บอร์ด"), DATA = $t("ข้อมูล"), SET = $t("ตั้งค่า");
  const PAGES = {
    "machine/overview": { el: "tab-overview", nav: "machine", crumb: "",     title: $t("ภาพรวม"),            legacy: "overview", machine: true, tools: "prod" },
    "machine/io":       { el: "tab-plc",      nav: "machine", crumb: "",     title: "I/O",                   legacy: "plc",      machine: true, tools: "source" },
    "dash":             { el: "tab-dash",     nav: "dash",    crumb: "",     title: $t("แดชบอร์ด"),          legacy: "dash",     tools: true },
    "setup":            { el: "tab-builder",  nav: "setup",   crumb: BOARD,  title: $t("ตั้งค่าบอร์ด"),       legacy: "builder" },
    "pins":             { el: "tab-builder",  nav: "pins",    crumb: BOARD,  title: $t("ตั้งขา"),            legacy: "builder" },
    "io":               { el: "tab-builder",  nav: "pins",    crumb: BOARD,  title: "Input / Output",        legacy: "builder" },
    "builder":          { el: "tab-builder",  nav: "builder", crumb: BOARD,  title: $t("ผังวงจร"),           legacy: "builder" },
    "code":             { el: "tab-builder",  nav: "code",    crumb: BOARD,  title: $t("โค้ด"),              legacy: "builder" },
    "gateway":          { el: "tab-gateway",  nav: "gateway", crumb: BOARD,  title: "Gateway",               legacy: "gateway", board: true },
    "devices":          { el: "tab-devices",  nav: "devices", crumb: BOARD,  title: $t("แท็ก"),              legacy: "settings", board: true },
    "trend":            { el: "tab-trend",    nav: "trend",   crumb: DATA,   title: "Trend",                 legacy: "trend" },
    "report":           { el: "tab-report",   nav: "report",  crumb: DATA,   title: $t("รายงาน"),            legacy: "report" },
    "alarms":           { el: "tab-alarms",   nav: "alarms",  crumb: $t("แจ้งเตือน"), title: "Alarm",                legacy: "alarms" },
    "workflows":        { el: "tab-workflows",nav: "workflows", crumb: $t("แจ้งเตือน"), title: $t("กฎอัตโนมัติ"),     legacy: "workflows" },
    "projset":          { el: "tab-projset",  nav: "projset", crumb: SET,    title: $t("โปรเจกต์"),          legacy: "projset" },
    "project":          { el: "tab-project",  nav: "projset", crumb: SET,    title: $t("โปรเจกต์"),          legacy: "project" },
    "users":            { el: "tab-users",    nav: "users",   crumb: SET,    title: $t("ผู้ใช้ & สิทธิ์"),     legacy: "users" },
    "audit":            { el: "tab-audit",    nav: "audit",   crumb: SET,    title: $t("บันทึกการใช้งาน"),    legacy: "audit" },
    "system":           { el: "tab-system",   nav: "system",  crumb: SET,    title: $t("ระบบ"),              legacy: "system" },
    "account":          { el: "tab-account",  nav: "account", crumb: SET,    title: $t("บัญชีของฉัน"),       legacy: "account" },
  };
  // addresses from before 20 Dec: the plant page, the control page of the ESP32 boards and the events of one machine are part of other pages now
  const LEGACY = { "": "machine/overview", plant: "machine/overview", nodectl: "machine/overview", "machine/events": "alarms", overview: "machine/overview", plc: "machine/io", settings: "devices", machine: "machine/overview" };
  const S = { sb: null, machine: null, machines: [], row: null, alarmChannel: null, page: "machine/overview" };

  // ---------------- routing ----------------
  function route() {
    const rawHash = location.hash.replace(/^#/, "");
    const [pathOnly, qs] = rawHash.split("?");
    const segs = pathOnly.split("/").map((s) => decodeURIComponent(s));
    let key = pathOnly ? decodeURIComponent(pathOnly) : "";
    let dashId = null, kiosk = false;
    if (segs[0] === "dash") {
      key = "dash";
      dashId = segs[1] || null;
      const qp = new URLSearchParams(qs || "");
      kiosk = qp.has("kiosk") && qp.get("kiosk") !== "0";
    }
    key = LEGACY[key] ?? key;
    if (!PAGES[key]) key = "machine/overview";
    const other = S.machine && (S.machine.protocol === "direct" ? { "machine/io": "machine/overview", gateway: "setup" }[key] : { pins: "io" }[key]);      // pages of the other type of board
    if (other) { location.replace("#" + other); return; }
    const p = PAGES[key];
    S.page = key;
    document.body.classList.toggle("kiosk-mode", !!kiosk);
    window.__plcDashRoute = { dashId, kiosk };
    document.querySelectorAll(".tab-page").forEach((el) => { el.hidden = el.id !== p.el; });
    document.querySelectorAll(".ds-nav-item[data-page]").forEach((a) => {
      if (a.dataset.page === p.nav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.querySelectorAll("#machine-tabs .ds-tab").forEach((t) => t.setAttribute("aria-selected", key === "machine/" + t.dataset.sub ? "true" : "false"));
    document.querySelectorAll("#proj-tabs .ds-tab").forEach((t) => t.setAttribute("aria-selected", key === t.dataset.pageTab ? "true" : "false"));
    noMachine();
    renderTitle();
    $("app-view").classList.remove("nav-open");
    window.__plcPage = p.legacy;
    window.dispatchEvent(new CustomEvent("shell:page", { detail: { key, ...p } }));
    window.dispatchEvent(new CustomEvent("plc:tab", { detail: p.legacy }));
    $("main").scrollTop = 0;
  }
  /** What stands above the page: its tabs and tools. The pages of a board in a project that has none: one line instead of empty panels */
  function noMachine() {
    const p = PAGES[S.page], none = !!S.sb && !S.machine && (p.machine || p.board) === true, B = window.Board;
    $("no-machine").hidden = !none;
    $(p.el).hidden = none;
    $("machine-tabs").hidden = none || p.machine !== true || B?.kind !== "plc";
    $("proj-tabs").hidden = p.nav !== "projset";
    const tools = $("page-tools");
    tools.hidden = none || !p.tools || (p.tools === "prod" && !B?.prod);
    tools.querySelectorAll("label:nth-of-type(2), #btn-csv").forEach((el) => { el.hidden = p.tools === "source"; });
  }
  window.addEventListener("shell:nav", () => noMachine());
  function renderTitle() {
    const p = PAGES[S.page];
    $("crumb").textContent = p.crumb;
    $("page-title").textContent = p.title;
    document.title = `${$("page-title").textContent} — Industrial AIoT Platform`;
    renderState();
  }
  function renderState() {
    const el = $("page-state");
    const p = PAGES[S.page];
    if (!p.machine || !S.row) { el.innerHTML = ""; return; }
    el.innerHTML = stateChip(S.row);
  }
  const STATE = { 0: ["stop", $t("หยุด")], 1: ["run", $t("กำลังทำงาน")], 2: ["idle", $t("ว่าง")], 3: ["alarm", "Alarm"] };
  function stateChip(row, stale) {
    if (!row) return $t`<span class="ds-state unknown">ไม่มีข้อมูล</span>`;
    if (window.Board?.kind === "direct") stale ??= Date.now() - Date.parse(row.recorded_at) > 60000;
    if (stale) return $t`<span class="ds-state offline">ขาดการติดต่อ</span>`;
    if (window.Board?.kind === "direct" && !window.Board.prod) return $t`<span class="ds-state run">ออนไลน์</span>`;       // a board has no running / stopped
    const [cls, txt] = STATE[row.machine_status] || ["unknown", $t("ไม่ทราบ")];
    return `<span class="ds-state ${cls}">${txt}</span>`;
  }

  window.addEventListener("hashchange", route);
  document.querySelectorAll('.ds-nav-item[aria-disabled="true"]').forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    DS.toast($t`${a.firstChild.textContent.trim()}: กำลังพัฒนา · ${a.title}`, "info", 5000);
  }));

  // ---------------- data from app.js ----------------
  window.addEventListener("plc:context", async (e) => {
    const first = !S.sb;
    Object.assign(S, { sb: e.detail.sb, machine: e.detail.machine, machines: e.detail.machines || [] });
    if (S.page === (S.machine.protocol === "direct" ? "gateway" : "pins") || (S.page === "machine/io" && S.machine.protocol === "direct")) route();      // opened before the type of the board was known
    noMachine();
    renderTitle();
    if (first) {
      const { data } = await S.sb.auth.getUser();
      $("user-name").textContent = window.Profile?.name || data?.user?.email?.split("@")[0] || $t("บัญชี");
    }
    if (!S.alarmChannel) subscribeAlarms();
    if (first || S.machines.length) loadAlarms();
  });
  window.addEventListener("plc:empty", async (e) => {         // no machine in the chosen project (or no project at all)
    const first = !S.sb;
    Object.assign(S, { sb: e.detail.sb, machine: null, machines: [], row: null });
    noMachine();
    $("f-machine").innerHTML = $t`<option value="">ยังไม่มีบอร์ด</option>`;
    renderTitle();
    if (first) {
      const { data } = await S.sb.auth.getUser();
      $("user-name").textContent = window.Profile?.name || data?.user?.email?.split("@")[0] || $t("บัญชี");
    }
    loadAlarms();
  });
  window.addEventListener("plc:row", (e) => { S.row = e.detail; renderState(); });
  window.addEventListener("plc:logout", () => {
    if (S.alarmChannel && S.sb) S.sb.removeChannel(S.alarmChannel);
    Object.assign(S, { sb: null, alarmChannel: null, row: null });
  });

  // ---------------- clock + connection ----------------
  DS.clock($("clock"));
  setInterval(() => {
    const rt = ($("foot-rt")?.textContent || "").includes($t("เชื่อมต่อแล้ว"));
    const age = S.row ? Math.max(0, Math.round((Date.now() - new Date(S.row.recorded_at).getTime()) / 1000)) : null;
    const ageTxt = age === null ? $t("ยังไม่มีข้อมูล") : age < 60 ? $t`${age} วิ` : age < 3600 ? $t`${Math.floor(age / 60)} นาที` : $t("นานแล้ว");
    const stale = age === null || age > 15;
    $("conn").innerHTML = $t`<span aria-hidden="true">${rt ? "●" : "○"}</span> ${rt ? "Realtime" : $t("ไม่ได้เชื่อม Realtime")} · ข้อมูล ${ageTxt}`;
    $("conn").classList.toggle("is-stale", stale);
    $("conn").title = stale ? $t("ไม่มีข้อมูลใหม่เกิน 15 วินาที — ตรวจ Gateway / อินเทอร์เน็ต") : $t("ข้อมูลสด");
  }, 1000);

  // ---------------- alarm banner (open events of every machine) ----------------
  const prioOf = (a) => a.priority ?? (a.severity === "CRITICAL" ? 1 : a.event_type === "TAG_ALARM" ? 2 : a.event_type === "GATEWAY_OFFLINE" ? 4 : 3);
  async function loadAlarms() {
    if (!S.sb) return;
    // only the machines of the chosen project (v3); v2 databases list every machine anyway
    const ids = S.machines.map((m) => m.machine_id);
    let q = S.sb.from("anomalies").select("*").eq("resolved", false);
    if (window.Project?.enabled) q = q.in("machine_id", ids);
    const { data, error } = window.Project?.enabled && !ids.length ? { data: [] } : await q.order("detected_at", { ascending: false }).limit(200);
    if (error) return;
    const list = data || [];
    const counts = [1, 2, 3, 4].map((p) => list.filter((a) => prioOf(a) === p).length);
    const unack = list.filter((a) => !a.acknowledged_at);
    const b = $("alarm-banner");
    b.dataset.open = list.length;                              // the status bar (frame.js) shows the same number
    b.classList.toggle("is-clear", !list.length);
    b.classList.toggle("ds-unack", unack.length > 0);          // ISA-18.2: only unacknowledged alarms blink
    $("alarm-counts").innerHTML = counts.map((n, i) => (n ? `<span class="ds-count">${DS.prio(i + 1)}${n}</span>` : "")).join("");
    const top = unack[0] || list[0];
    $("alarm-text").innerHTML = top
      ? `<b class="ds-num">${esc(new Date(top.detected_at).toLocaleTimeString(I18n.locale, { hour12: false }))}</b> ${esc(top.machine_id)} · ${esc(top.summary)}`
      : $t("ไม่มี Alarm ค้าง");
    b.setAttribute("aria-label", list.length ? $t`Alarm ค้าง ${list.length} รายการ ล่าสุด ${top.summary} ไปหน้า Alarm` : $t("ไม่มี Alarm ค้าง"));
    const worst = counts.findIndex((n) => n > 0) + 1;
    $("nav-alarm-count").innerHTML = list.length ? `${DS.prio(worst)}${list.length}` : "";
  }
  function subscribeAlarms() {
    if (S.alarmChannel) S.sb.removeChannel(S.alarmChannel);
    S.alarmChannel = S.sb.channel("shell-alarms")
      .on("postgres_changes", { event: "*", schema: "public", table: "anomalies" }, () => { loadAlarms(); })
      .subscribe();
  }
  setInterval(loadAlarms, 60000);
  window.addEventListener("plc:alarms-changed", () => { loadAlarms(); });

  // ---------------- AI drawer, settings menu, user menu, mobile nav ----------------
  const ai = DS.drawer($("ai-drawer"));
  $("ai-btn").addEventListener("click", ai.open);
  const pop = $("user-pop"), ub = $("user-btn");
  const spop = $("settings-pop"), sbBtn = $("settings-btn");
  const setPop = (open) => { pop.hidden = !open; ub.setAttribute("aria-expanded", open ? "true" : "false"); if (open) setSettings(false); };
  const setSettings = (open, focus) => {
    if (!spop || !sbBtn) return;
    spop.hidden = !open;
    sbBtn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      setPop(false);
      if (focus) {
        const items = [...spop.querySelectorAll("a:not([hidden])")];
        (focus === "last" ? items.at(-1) : items[0])?.focus();
      }
    }
  };
  ub.addEventListener("click", (e) => { e.stopPropagation(); setPop(pop.hidden); });
  sbBtn?.addEventListener("click", (e) => { e.stopPropagation(); setSettings(spop.hidden, e.detail === 0 ? "first" : ""); });
  sbBtn?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setSettings(true, e.key === "ArrowUp" ? "last" : "first"); }
  });
  spop?.addEventListener("click", (e) => { if (e.target.closest("a")) setSettings(false); });
  spop?.addEventListener("keydown", (e) => {
    const items = [...spop.querySelectorAll("a:not([hidden])")], at = items.indexOf(document.activeElement);
    if (!items.length) return;
    const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); items[to].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); setSettings(false); sbBtn.focus(); }
    else if (e.key === "Tab") setSettings(false);
  });
  $("user-account-link")?.addEventListener("click", () => setPop(false));
  document.addEventListener("click", (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !ub.contains(e.target)) setPop(false);
    if (spop && !spop.hidden && !spop.contains(e.target) && !sbBtn.contains(e.target)) setSettings(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { setPop(false); setSettings(false); } });

  window.Shell = { PAGES, get page() { return S.page; }, get machine() { return S.machine; }, get machines() { return S.machines; }, get row() { return S.row; }, stateChip };
  route();
})();
