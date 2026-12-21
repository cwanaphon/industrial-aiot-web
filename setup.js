/* Page #setup ("Board setup"). A new project is made in two steps: its name (hub.js) and its board, picked from the real
 * pictures here, over the whole window. That is the end of making it: the pins are given in the menu "Pins", and the board is
 * installed here, from the menu "Board setup" (USB for an ESP32, the key of the Gateway for a PLC, the code for other boards).
 * The board of a project stays: the page shows the cards again only for a project that has none.
 * Until a board is chosen the pins, the table, the diagram and the code stay closed (their entries in the project tree are hidden too).
 * Also decides which view of #tab-builder is seen: data-view = setup | pins | io | builder | code.
 *   Setup.steps(current)   the line with the two steps of a new project, as HTML (step 1 is drawn by hub.js)
 *   Setup.begin(project)   the next time this project opens, the board is asked over the whole window
 *   Setup.go(step)         opens the page at "board" | "install"
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("su")) return;
  const { st } = B, { esc } = DS;
  const tab = $("tab-builder"), su = $("su"), VIEWS = ["setup", "pins", "io", "builder", "code"], FLAG = "plc.wizard", HOME = "#machine/overview", POLL_MS = 5000, STALE_S = 60;
  const STEPS = [["project", $t("โปรเจกต์")], ["board", $t("บอร์ด")]];
  const W = { step: "board", picked: false, full: false, done: {}, gw: null, state: {}, timer: 0, drawn: {} };
  const board = () => st.mode === "board", showing = () => tab.dataset.view === "setup" && !tab.hidden;
  const machineId = () => window.Shell?.machine?.machine_id || st.machines?.[0]?.machine_id || null;
  /** writes the HTML only when it changed */
  function put(id, html) {
    if (W.drawn[id] === html) return false;
    $(id).innerHTML = W.drawn[id] = html;
    return true;
  }

  // ---------------- steps ----------------
  const steps = (cur) => {
    const at = STEPS.findIndex(([k]) => k === cur);
    const tag = (k, i) => (i < at && k === "project" ? ["button", ' type="button" data-step="project"'] : ["span", i === at ? ' aria-current="step"' : ""]);
    return `<ol class="wz-steps">${STEPS.map(([k, text], i) => { const [t, a] = tag(k, i); return `<li class="${i < at ? "ok" : i === at ? "on" : ""}"><${t} class="wz-step"${a}><i>${i + 1}</i><span>${esc(text)}</span></${t}></li>`; }).join("")}</ol>`;
  };
  function draw() {
    if (!showing()) return;
    const s = W.step;
    $("wz-steps").hidden = !W.full;
    if (W.full) put("wz-steps", steps("board").replace(/^<ol class="wz-steps">|<\/ol>$/g, ""));
    $("wz-project").textContent = window.Project?.name || "";
    for (const p of su.querySelectorAll("[data-wz]")) p.hidden = p.dataset.wz !== s;
    const slot = su.querySelector(`[data-wz="${s}"] .wz-slot`);                // the chosen board (and the modules of a PLC) above either page
    if (slot && $("wz-chosen").parentElement !== slot) slot.appendChild($("wz-chosen"));
    $("wz-foot").hidden = s !== "board";
    $("wz-back").hidden = !W.full;
    $("wz-next").textContent = W.full ? $t("เสร็จ") : $t("ใช้บอร์ดนี้");
    if (!wait) $("wz-next").disabled = !!st.kind;
    if (s === "board") { cards(); renderOpen(); } else drawInstall();
  }
  /** a project that has its board goes on with that board, also where this browser never opened its designer */
  function ready() {
    const m = window.Shell?.machine, x = !st.setup && !W.picked && m && window.Board.find(m.plc_model);
    if (x) { B.pickUnit(x.id); B.finishSetup(); }
    return st.setup;
  }
  /** the install page for a project with its board; the cards only while it has none */
  const has = () => !W.full && ready() && (!!window.Shell?.machine || !window.Project?.id);
  function go(step) {
    if (step === "install" && !has()) step = "board";
    if (W.step !== step) { W.step = step; su.scrollTop = 0; $("main").scrollTop = 0; }
    if (!showing()) location.hash = "#setup"; else draw();
    poll();
  }
  /** over the whole window: what is behind it cannot be reached with the keyboard either */
  function cover(on) {
    W.full = on;
    document.documentElement.classList.remove("wz-boot");
    su.classList.toggle("full", on);
    for (let el = su; el && el.id !== "app-view"; el = el.parentElement) for (const x of el.parentElement.children) {
      if (x === el) continue;
      if (on && !x.inert) { x.inert = true; x.dataset.wzInert = ""; } else if (!on && "wzInert" in x.dataset) { x.inert = false; delete x.dataset.wzInert; }
    }
  }
  function end() { sessionStorage.removeItem(FLAG); cover(false); }
  if (!sessionStorage.getItem(FLAG)) document.documentElement.classList.remove("wz-boot");
  const begin = (project) => { sessionStorage.setItem(FLAG, project); W.step = "board"; };

  // ---------------- the board ----------------
  const fail = (m) => DS.toast($t("บันทึกไม่สำเร็จ: ") + m, "error", 7000);
  /** the chosen board becomes the board of the project (its row is made when there is none) */
  async function keepBoard() {
    if (st.kind) { DS.toast($t("ยังไม่ได้เลือกรุ่น"), "info"); return false; }
    W.picked = false;
    try { if (await window.Board.keep(st.mode === "plc" ? st.plcId : st.boardId)) await B.loadDevices(); } catch (e) { fail(e.message); return false; }
    B.finishSetup();
    return true;
  }
  let wait = false;
  /** a second press while the first one is still saving does nothing */
  const once = (f) => async (...a) => {
    if (wait || B.busy) return;
    wait = true; $("wz-next").disabled = $("wz-back").disabled = true;
    try { await f(...a); } finally { wait = false; $("wz-next").disabled = $("wz-back").disabled = false; draw(); }
  };
  const next = once(async () => {
    if (W.step !== "board" || !(await keepBoard())) return;
    if (W.full) { end(); location.hash = HOME; } else { W.step = "install"; draw(); poll(); }
  });
  $("wz-next").addEventListener("click", next);
  /** back to step 1: the name and the picture of the project that was just made */
  const back = once(async () => { if (W.full && window.Hub?.edit) await window.Hub.edit(window.Project.id); });
  $("wz-back").addEventListener("click", back);
  $("wz-steps").addEventListener("click", (e) => { if (e.target.closest("[data-step=project]")) back(); });
  const leave = (then) => () => { if (wait || B.busy) return; W.picked = false; end(); location.hash = HOME; then?.(); };
  $("wz-close").addEventListener("click", leave());
  $("wz-home").addEventListener("click", leave(() => window.Hub?.open()));

  const see = new IntersectionObserver((list) => {
    for (const x of list) if (x.isIntersecting) { see.unobserve(x.target); x.target.innerHTML = window.Board.pictureOf(x.target.parentElement.dataset.unit); }
  }, { rootMargin: "300px" });
  /** the list of builder.js (kind, maker and search are applied there) as cards with the real picture */
  function cards() {
    const sel = $("bd-unit-sel"), opts = [...sel.querySelectorAll("option")].filter((o) => o.value), sign = opts.map((o) => o.value + o.textContent).join("|");
    if (W.sign !== sign) {
      W.sign = sign;
      $("wz-cards").innerHTML = opts.map((o) => `<button type="button" class="wz-card" data-unit="${esc(o.value)}"><span class="wz-cardpic"></span><b>${esc(o.textContent)}</b><small>${esc(o.parentElement.label || "")}</small></button>`).join("") || $t`<p class="ds-empty">ไม่พบรุ่นที่ค้นหา</p>`;
      for (const p of $("wz-cards").querySelectorAll(".wz-cardpic")) see.observe(p);
    }
    for (const c of $("wz-cards").querySelectorAll("[data-unit]")) c.setAttribute("aria-pressed", String(c.dataset.unit === sel.value));
  }
  $("wz-cards").addEventListener("click", (e) => {
    const c = e.target.closest("[data-unit]");
    if (!c) return;
    W.picked = true;
    if (!st.kind && c.dataset.unit === (board() ? st.boardId : st.plcId)) return;
    B.pickUnit(c.dataset.unit); draw();
  });
  $("wz-cards").addEventListener("dblclick", (e) => { if (e.target.closest("[data-unit]")) next(); });
  $("bd-unit-q").addEventListener("input", cards);
  $("su-maker").addEventListener("change", cards);

  function renderOpen() {
    const row = (kind, id, name, info) => `<button type="button" data-su="${kind}" data-id="${esc(id)}"><b>${esc(name)}</b><span>${esc(info)}</span></button>`;
    const when = (t) => (t ? new Date(t).toLocaleDateString(I18n.locale) : "");
    const list = [...st.devices.filter((d) => d.node_config).map((d) => row("device", d.gateway_id, d.gateway_id, [$t("บอร์ด IoT"), when(d.node_updated_at)].filter(Boolean).join(" · "))),
      ...st.designs.map((d) => row("design", d.id, d.name, [d.kind === "plc" ? "PLC" : $t("บอร์ด"), when(d.updated_at)].filter(Boolean).join(" · ")))];
    $("wz-old").hidden = W.full || !list.length;
    put("su-open", list.join(""));
  }
  $("su-open").addEventListener("click", (e) => {
    const b = e.target.closest("[data-su]");
    if (!b) return;
    if (b.dataset.su === "device") { B.openDevice(b.dataset.id); location.hash = "#pins"; } else { B.openDesign(b.dataset.id); B.finishSetup(); location.hash = board() ? "#pins" : "#io"; }
  });

  // ---------------- install ----------------
  let named = false, gwNamed = false;
  $("qi-name").addEventListener("input", () => { named = true; });
  $("wz-gw-id").addEventListener("input", () => { gwNamed = true; });
  function drawInstall() {
    const plc = !board(), usb = B.unitKind() === "iot" && !!B.curBoard().flash, login = !window.Project?.id ? $t("เข้าสู่ระบบก่อน") : !B.canEng() ? $t("เฉพาะ Engineer ขึ้นไป") : "";
    $("qi").hidden = !usb; $("wz-gw").hidden = !plc; $("wz-code").hidden = plc || usb;
    put("wz-pic", window.Board.pictureOf(plc ? st.plcId : st.boardId));
    if (!B.busy) {
      const why = login || (!window.AiotFlasher?.supported() ? $t("ต่อ USB ได้ใน Chrome หรือ Edge บนคอมพิวเตอร์") : "");
      for (const id of ["qi-go", "bd-install-btn", "bd-setonly-btn", "bd-monitor-btn"]) $(id).disabled = !!why;
      $("qi-why").hidden = !why; $("qi-why").textContent = why;
      const own = st.devices[0];                              // one project = one board: an installed one keeps its name
      $("qi-name").readOnly = !!own;
      if (own) $("qi-name").value = own.gateway_id; else if (!named && document.activeElement !== $("qi-name")) $("qi-name").value = B.nextDeviceId();
    }
    if (plc) {
      const own = W.gw, why = login || (!machineId() ? $t("ยังไม่ได้เลือกรุ่น") : "");
      $("wz-gw-id").readOnly = !!own;
      if (own) $("wz-gw-id").value = own.gateway_id; else if (!gwNamed && document.activeElement !== $("wz-gw-id")) $("wz-gw-id").value = B.nextDeviceId("gw");
      $("wz-gw-go").textContent = own ? $t("หมุนคีย์") : $t("สร้างคีย์");
      $("wz-gw-go").disabled = !!why; $("wz-gw-why").hidden = !why; $("wz-gw-why").textContent = why;
    }
    drawState();
  }
  function drawState() {
    const s = W.state, d = st.devices[0], on = !!s.seen && Date.now() - s.seen < STALE_S * 1000, up = !!W.done.online || on;
    const list = !board() ? [[$t("คีย์ของ Gateway"), !!W.gw], [$t("Gateway ออนไลน์"), on], [$t("ค่าจาก PLC"), on && !!Object.keys(s.values).length]]
      : [[$t("เฟิร์มแวร์"), !!(W.done.firmware || d?.fw_version)], [$t("ค่าตั้งของบอร์ด"), !!(W.done.settings || d?.key_set_at)], ["Wi-Fi", up], [$t("ออนไลน์"), up]];
    put("wz-checks", list.map(([text, ok]) => `<li class="${ok ? "ok" : ""}"><i aria-hidden="true">${ok ? "✓" : ""}</i><span>${esc(text)}</span><span class="ds-sr">${ok ? "✓" : "–"}</span></li>`).join(""));
    const tags = new Map(B.items().flatMap((p) => p.tags || []).map((t) => [t.key, t]));
    put("wz-values", !on ? "" : Object.entries(s.values).filter(([k]) => tags.has(k)).slice(0, 8).map(([k, v]) => {
      const t = tags.get(k), text = t.type === "bool" ? (Number(v) ? "ON" : "OFF") : `${typeof v === "number" ? +v.toFixed(2) : v} ${t.unit || ""}`;
      return `<div><dt>${esc(t.name)}</dt><dd>${esc(text)}</dd></div>`;
    }).join(""));
  }
  /** what the cloud has heard from the board, while the install page is seen */
  async function poll() {
    clearTimeout(W.timer);
    const at = () => showing() && W.step === "install" && !document.hidden;
    if (!at()) return;
    const sb = window.Project?.sb, project = window.Project?.id, mid = machineId();
    if (sb && project && mid) {
      const [g, t] = await Promise.all([sb.from("gateways").select("gateway_id, kind, last_seen_at").eq("project_id", project).order("gateway_id"),
        sb.from("telemetry").select("tag_values, received_at").eq("machine_id", mid).order("received_at", { ascending: false }).limit(1).maybeSingle()]);
      if (project !== window.Project?.id || !at()) return;
      const kind = board() ? "direct" : "gateway", all = (g.data || []).filter((x) => (x.kind || "gateway") === kind);
      if (kind === "gateway") W.gw = all[0] || W.gw;
      W.state = { seen: Math.max(0, ...all.map((x) => Date.parse(x.last_seen_at) || 0)), values: t.data?.tag_values || {} };
      drawInstall();
    }
    clearTimeout(W.timer);
    W.timer = setTimeout(poll, POLL_MS);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  $("qi").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (B.busy) return;
    W.done = {};
    $("qi-go").disabled = true;
    await B.quickInstall({ name: $("qi-name").value, ssid: $("qi-ssid").value.trim(), pass: $("qi-pass").value }, (k) => { W.done[k] = true; drawState(); });
    named = false;
    gates(); draw(); poll();
  });
  $("wz-gw").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("wz-gw-id").value.trim().toLowerCase(), own = W.gw, go = $("wz-gw-go");
    if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id)) { DS.toast($t("ใช้ a-z 0-9 - _ ยาว 3–32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข"), "error", 6000); return; }
    if (own && !(await DS.confirm({ title: $t`หมุนคีย์ของ ${id}?`, body: $t("คีย์เดิมใช้ไม่ได้ทันที"), okText: $t("หมุนคีย์"), danger: true }))) return;
    go.disabled = true;
    const { data, error } = await window.Project.sb.rpc("create_gateway_key", { p_gateway_id: id, p_machine_id: machineId(), p_label: null });
    go.disabled = false;
    if (error) { DS.toast($t("สร้างคีย์ไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    W.gw = own || { gateway_id: id };
    const box = $("wz-gw-key");
    box.hidden = false;
    box.innerHTML = $t`<h3>คีย์ (แสดงครั้งเดียว)</h3><div class="ds-input-unit"><input class="ds-input ds-key-input" readonly aria-label="คีย์"><button class="ds-btn" type="button">คัดลอก</button></div><p class="ds-hint">Serial Monitor 115200: <code>set gwid ${esc(id)}</code> · <code>set key …</code></p>`;
    const f = box.querySelector("input");
    f.value = String(data || "");                                 // value property, never in HTML
    box.querySelector("button").addEventListener("click", async () => { try { await navigator.clipboard.writeText(f.value); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch (err) { f.select(); } });
    drawInstall();
  });
  /** a key or a password does not stay on a page that was left */
  function forget() { $("wz-gw-key").hidden = true; $("wz-gw-key").textContent = ""; if (!B.busy) $("qi-pass").value = ""; }
  $("wz-code-go").addEventListener("click", () => { location.hash = "#code"; });
  $("bd-go-install").addEventListener("click", () => go("install"));

  // ---------------- views ----------------
  function gates() {
    let moved = false;
    const m = window.Shell?.machine, plc = m && m.protocol !== "direct";
    for (const b of document.querySelectorAll("[data-bd-kind]")) b.hidden = !!m && (b.dataset.bdKind === "plc") !== plc;
    for (const a of document.querySelectorAll("[data-need-setup]")) { const off = !st.setup || (a.hasAttribute("data-board-only") && !board()); if (a.hidden !== off) { a.hidden = off; moved = true; } }
    $("io-tab-pins").hidden = !board() || st.kind === "plc";
    if (moved) window.dispatchEvent(new Event("shell:nav"));
  }
  B.onChange(() => { gates(); if (tab.dataset.view === "pins" && !tab.hidden && !board()) location.replace("#io"); draw(); });
  for (const b of document.querySelectorAll("[data-bd-kind]")) b.addEventListener("click", () => { gates(); draw(); });
  const fresh = () => setTimeout(() => {
    const flag = sessionStorage.getItem(FLAG);
    if (flag && window.Project?.id) { if (flag !== window.Project.id) end(); else if (showing()) cover(true); }
    if (showing()) W.step = has() ? "install" : "board";
    gates(); draw(); poll();
  }, 0);
  window.addEventListener("plc:context", fresh);
  window.addEventListener("plc:empty", fresh);
  window.addEventListener("plc:logout", () => { end(); forget(); Object.assign(W, { step: "board", picked: false, done: {}, gw: null, state: {} }); });
  window.addEventListener("shell:page", (e) => {
    const key = e.detail.key;
    if (key !== "setup") {
      if (tab.dataset.view === "setup" && W.picked && !st.kind && !window.Shell?.machine) keepBoard();      // a board was chosen, then the page was left by the menu
      W.picked = false;
      forget();
      if (W.full) end();
    }
    if (!VIEWS.includes(key)) return;
    if (key !== "setup" && !ready()) { e.stopImmediatePropagation(); W.step = "board"; location.replace("#setup"); return; }
    if (key !== "setup" && st.kind) { st.kind = null; B.pickUnit(st.mode === "plc" ? st.plcId : st.boardId); }       // a kind was looked at but nothing taken
    if (key === "pins" && !board()) { e.stopImmediatePropagation(); location.replace("#io"); return; }
    tab.dataset.view = key;
    for (const [id, k] of [["io-tab-pins", "pins"], ["io-tab-table", "io"], ["io-tab-draw", "builder"], ["io-tab-code", "code"]]) $(id).setAttribute("aria-current", String(k === key));
    if (key === "setup") fresh();
  }, true);
  // the menu of the diagram closes after a choice, a click elsewhere or Esc
  const more = $("bd-more");
  more.addEventListener("click", (e) => { if (e.target.closest("button")) more.open = false; });
  document.addEventListener("pointerdown", (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
  more.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { e.stopPropagation(); more.open = false; more.querySelector("summary").focus(); } });
  gates();
  window.Setup = { steps, begin, go, get step() { return W.step; }, get full() { return W.full; } };
})();
