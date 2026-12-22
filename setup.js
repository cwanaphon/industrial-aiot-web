/* Page #setup ("Board setup"): the installation of the board of the project (USB for an ESP32, the key of the Gateway for a PLC
 * with its expansion modules, the code for other boards). A new project gets its board in the window that makes it (hub.js);
 * the cards are shown here only for a project that has none. The pins are given in the menu "Pins".
 * Until a board is chosen the pins, the table, the diagram and the code stay closed (their entries in the project tree are hidden too).
 * Also decides which view of #tab-builder is seen: data-view = setup | pins | io | builder | code.
 *   Setup.go(step)         opens the page at "board" | "install"
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("su")) return;
  const { st } = B, { esc } = DS;
  const tab = $("tab-builder"), su = $("su"), VIEWS = ["setup", "pins", "io", "builder", "code"], POLL_MS = 5000, STALE_S = 60;
  const W = { step: "board", change: false, choice: null, want: null, picked: false, done: {}, gw: null, state: {}, timer: 0, drawn: {} };
  const board = () => st.mode === "board", showing = () => tab.dataset.view === "setup" && !tab.hidden;
  const machineId = () => window.Shell?.machine?.machine_id || st.machines?.[0]?.machine_id || null;
  /** writes the HTML only when it changed */
  function put(id, html) {
    if (W.drawn[id] === html) return false;
    $(id).innerHTML = W.drawn[id] = html;
    return true;
  }

  function draw() {
    if (!showing()) return;
    const s = W.step;
    for (const p of su.querySelectorAll("[data-wz]")) p.hidden = p.dataset.wz !== s;
    const slot = su.querySelector(`[data-wz="${s}"] .wz-slot`);                // the chosen board (and the modules of a PLC) above either page
    if (slot && $("wz-chosen").parentElement !== slot) slot.appendChild($("wz-chosen"));
    $("wz-foot").hidden = s !== "board";
    $("wz-next").textContent = $t("ใช้บอร์ดนี้");
    $("wz-cancel").hidden = !W.change;
    $("wz-change").hidden = s !== "install" || !window.Shell?.machine || !B.canEng();
    if (!wait) $("wz-next").disabled = W.change ? !W.choice : !!st.kind;
    if (s === "board") { cards(); renderOpen(); } else drawInstall();
  }
  /** a project that has its board goes on with that board, also where this browser never opened its designer */
  function ready() {
    const m = window.Shell?.machine, x = !st.setup && !W.picked && m && window.Board.find(m.plc_model);
    if (x) { B.pickUnit(x.id); B.finishSetup(); }
    return st.setup;
  }
  /** the install page for a project with its board; the cards only while it has none */
  const has = () => ready() && (!!window.Shell?.machine || !window.Project?.id);
  function go(step, device) {
    W.want = device || null;
    W.change = false; W.choice = null;
    if (step === "install" && !has()) step = "board";
    if (W.step !== step) { W.step = step; su.scrollTop = 0; $("main").scrollTop = 0; }
    if (!showing()) location.hash = "#setup"; else draw();
    poll();
  }

  // ---------------- the board ----------------
  /** another model for the project that has its board: of the same type only. Nothing changes before "Use this board" */
  function change(on) {
    W.change = on; W.choice = null; W.step = on ? "board" : "install"; W.sign = "";
    B.showKind(B.unitKind());
    if (!on) st.kind = null;
    su.scrollTop = 0; $("main").scrollTop = 0;
    draw(); poll();
  }
  $("wz-change").addEventListener("click", () => change(true));
  $("wz-cancel").addEventListener("click", () => change(false));
  window.addEventListener("board:changed", () => { if (W.change) change(false); });
  async function changeBoard() {
    const id = W.choice, x = window.Board.byId(id);
    if (!x) return;
    if (x.name !== window.Shell.machine.plc_model && !(await DS.confirm({ title: $t`เปลี่ยนรุ่นเป็น ${x.name}?`, body: $t("สายที่ต่อกับขาที่รุ่นใหม่ไม่มีจะถูกถอด"), okText: $t("เปลี่ยน"), danger: true }))) return;
    try { await window.Board.keep(id); } catch (e) { fail(e.message); return; }
    B.pickUnit(id); B.forgetSteps();
    if (W.change) change(false);
    await B.loadDevices();
  }
  const fail = (m) => DS.toast($t("บันทึกไม่สำเร็จ: ") + m, "error", 7000);
  /** the chosen board becomes the board of the project (its row is made when there is none) */
  async function keepBoard() {
    if (st.kind) { DS.toast($t("ยังไม่ได้เลือกรุ่น"), "info"); return false; }
    W.picked = false;
    try { if (await window.Board.keep(st.mode === "plc" ? st.plcId : st.boardId)) { B.forgetSteps(); await B.loadDevices(); } } catch (e) { fail(e.message); return false; }
    B.finishSetup();
    return true;
  }
  let wait = false;
  /** a second press while the first one is still saving does nothing */
  const once = (f) => async (...a) => {
    if (wait || B.busy) return;
    wait = true; $("wz-next").disabled = true;
    try { await f(...a); } finally { wait = false; $("wz-next").disabled = false; draw(); }
  };
  const next = once(async () => {
    if (W.change) { await changeBoard(); return; }
    if (W.step !== "board" || !(await keepBoard())) return;
    W.step = "install"; draw(); poll();
  });
  $("wz-next").addEventListener("click", next);
  const see = new IntersectionObserver((list) => {
    for (const x of list) if (x.isIntersecting) { see.unobserve(x.target); x.target.innerHTML = window.Board.pictureOf(x.target.parentElement.dataset.unit); }
  }, { rootMargin: "300px" });
  /** the list of builder.js (kind, maker and search are applied there) as cards with the real picture */
  function cards() {
    const sel = $("bd-unit-sel"), opts = [...sel.querySelectorAll("option")].filter((o) => o.value), sign = opts.map((o) => o.value + o.textContent).join("|");
    if (W.sign !== sign) {
      W.sign = sign;
      see.disconnect();
      $("wz-cards").innerHTML = opts.map((o) => `<button type="button" class="wz-card" data-unit="${esc(o.value)}"><span class="wz-cardpic"></span><b>${esc(o.textContent)}</b><small>${esc(o.parentElement.label || "")}</small></button>`).join("") || $t`<p class="ds-empty">ไม่พบรุ่นที่ค้นหา</p>`;
      for (const p of $("wz-cards").querySelectorAll(".wz-cardpic")) see.observe(p);
    }
    for (const c of $("wz-cards").querySelectorAll("[data-unit]")) c.setAttribute("aria-pressed", String(c.dataset.unit === (W.choice || sel.value)));
  }
  $("wz-cards").addEventListener("click", (e) => {
    const c = e.target.closest("[data-unit]");
    if (!c) return;
    if (W.change) { W.choice = c.dataset.unit; $("wz-unit").textContent = window.Board.byId(W.choice)?.name || ""; draw(); return; }
    W.picked = true;
    if (!st.kind && c.dataset.unit === (board() ? st.boardId : st.plcId)) return;
    B.pickUnit(c.dataset.unit); draw();
  });
  $("wz-cards").addEventListener("dblclick", (e) => { if (e.target.closest("[data-unit]")) next(); });
  su.addEventListener("keydown", (e) => { if (W.change && e.key === "Enter" && e.target.id === "bd-unit-q") { e.preventDefault(); e.stopPropagation(); $("wz-cards").querySelector("[data-unit]")?.click(); } }, true);
  $("bd-unit-q").addEventListener("input", cards);
  $("su-maker").addEventListener("change", cards);

  function renderOpen() {
    const row = (kind, id, name, info) => `<button type="button" data-su="${kind}" data-id="${esc(id)}"><b>${esc(name)}</b><span>${esc(info)}</span></button>`;
    const when = (t) => (t ? new Date(t).toLocaleDateString(I18n.locale) : "");
    const list = window.Shell?.machine ? [] : [...st.devices.filter((d) => d.node_config).map((d) => row("device", d.gateway_id, d.gateway_id, [$t("บอร์ด IoT"), when(d.node_updated_at)].filter(Boolean).join(" · "))),
      ...st.designs.map((d) => row("design", d.id, d.name, [d.kind === "plc" ? "PLC" : $t("บอร์ด"), when(d.updated_at)].filter(Boolean).join(" · ")))];
    $("wz-old").hidden = !list.length;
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
  /** the device of the board: the one asked for on another page, else the first */
  const device = () => st.devices.find((d) => d.gateway_id === W.want) || st.devices[0];
  function drawInstall() {
    const plc = !board(), usb = B.unitKind() === "iot" && !!B.curBoard().flash, login = !window.Project?.id ? $t("เข้าสู่ระบบก่อน") : !B.canEng() ? $t("เฉพาะ Engineer ขึ้นไป") : "";
    $("qi").hidden = plc; $("wz-gw").hidden = !plc; $("wz-code").hidden = plc || usb;
    $("qi-h").textContent = usb ? $t("ติดตั้งลงบอร์ด") : $t("โทเคนของบอร์ด");
    for (const el of $("qi").querySelectorAll("[data-usb]")) el.hidden = !usb;                       // a board without our firmware gets a token for its own program
    put("wz-pic", window.Board.pictureOf(plc ? st.plcId : st.boardId));
    if (!B.busy) {
      const why = login || (usb && !window.AiotFlasher?.supported() ? $t("ต่อ USB ได้ใน Chrome หรือ Edge บนคอมพิวเตอร์") : "");
      for (const id of ["qi-go", "bd-install-btn", "bd-setonly-btn", "bd-monitor-btn"]) $(id).disabled = !!why;
      if ($("qi-key-btn")) $("qi-key-btn").disabled = !!login;
      $("qi-why").hidden = !why; $("qi-why").textContent = why;
      const own = device();                                   // one project = one board: an installed one keeps its name
      $("qi-name").readOnly = !!own;
      if (own) $("qi-name").value = own.gateway_id; else if (!named && document.activeElement !== $("qi-name")) $("qi-name").value = B.nextDeviceId();
      if ($("qi-key-btn")) $("qi-key-btn").textContent = own ? $t("ออกโทเคนใหม่") : $t("ออกโทเคน (คีย์)");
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
    const s = W.state, d = device(), on = !!s.seen && Date.now() - s.seen < STALE_S * 1000, up = !!W.done.online || on;
    const list = !board() ? [[$t("คีย์ของ Gateway"), !!W.gw], [$t("Gateway ออนไลน์"), on], [$t("ค่าจาก PLC"), on && !!Object.keys(s.values).length]]
      : B.unitKind() !== "iot" ? [[$t("โทเคนของบอร์ด"), !!d?.key_set_at], [$t("ออนไลน์"), up]]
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
      if (kind === "gateway") W.gw = all.find((x) => x.gateway_id === W.want) || all[0] || null;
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
  function forget() {
    $("wz-gw-key").hidden = true; $("wz-gw-key").textContent = "";
    if ($("qi-key-box")) { $("qi-key-box").hidden = true; $("qi-key-box").textContent = ""; }
    if (!B.busy) $("qi-pass").value = "";
  }
  $("qi-serial-btn")?.addEventListener("click", () => {
    location.hash = "#code";
    setTimeout(() => document.getElementById("cg-ser-connect")?.focus(), 120);
  });
  $("qi-key-btn")?.addEventListener("click", async () => {
    if (!window.Project?.sb || !window.Project?.id) { DS.toast($t("เข้าสู่ระบบก่อน"), "info"); return; }
    if (!B.canEng()) { DS.toast($t("เฉพาะ Engineer ขึ้นไป"), "info"); return; }
    const own = device(), rawName = $("qi-name").value.trim(), id = own ? own.gateway_id : B.deviceIdOf(rawName || B.nextDeviceId());
    if (own && !(await DS.confirm({ title: $t`ออกโทเคนใหม่ให้ ${id}?`, body: $t("โทเคนเดิมของบอร์ดนี้จะหยุดทำงานทันที"), okText: $t("ออกโทเคน"), danger: true }))) return;
    if (!own && !(await DS.confirm({ title: $t`ออกโทเคนให้ ${id}`, body: $t("โทเคนแสดงครั้งเดียว เก็บไว้ใส่ในบอร์ด"), okText: $t("ออกโทเคน") }))) return;
    const btn = $("qi-key-btn");
    btn.disabled = true;
    try {
      let mid = machineId();
      if (!mid) mid = await window.Board.keep(st.boardId);
      if (window.Shell?.machine && window.Shell.machine.protocol !== "direct") throw new Error($t`โปรเจกต์นี้ใช้ ${window.Shell.machine.plc_model} · สร้างโปรเจกต์ใหม่สำหรับบอร์ดนี้`);
      const { data, error } = await window.Project.sb.rpc("create_device_token", { p_device_id: id, p_machine_id: mid, p_label: rawName || "ESP32 AiotNode" });
      if (error) { DS.toast($t("สร้างโทเคนไม่สำเร็จ: ") + error.message, "error", 8000); return; }
      const box = $("qi-key-box");
      box.hidden = false;
      box.innerHTML = $t`<h3>โทเคนบอร์ด (แสดงครั้งเดียว)</h3><div class="ds-input-unit"><input class="ds-input ds-key-input" readonly aria-label="โทเคน"><button class="ds-btn" type="button">คัดลอก</button></div><p class="ds-hint">Serial Monitor 115200: <code>set token …</code> · <code>reload</code></p>`;
      const f = box.querySelector("input");
      f.value = String(data || "");
      box.querySelector("button").addEventListener("click", async () => { try { await navigator.clipboard.writeText(f.value); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch { f.select(); } });
      await B.loadDevices();
      drawInstall();
    } catch (e) { fail(e.message); } finally { btn.disabled = false; }
  });
  $("wz-code-go").addEventListener("click", () => { location.hash = "#code"; });
  $("bd-go-install").addEventListener("click", () => go("install"));

  // ---------------- views ----------------
  function gates() {
    let moved = false;
    const m = window.Shell?.machine, plc = m && m.protocol !== "direct";
    for (const b of document.querySelectorAll("[data-bd-kind]")) b.hidden = !!m && (b.dataset.bdKind === "plc") !== plc;
    for (const a of document.querySelectorAll("[data-need-setup]")) { const off = !st.setup || (a.hasAttribute("data-board-only") && !board()); if (a.hidden !== off) { a.hidden = off; moved = true; } }
    $("io-tab-pins").parentElement.hidden = !board() || !["pins", "io"].includes(tab.dataset.view);       // two views of the same menu entry; a PLC has the table only
    if (moved) window.dispatchEvent(new Event("shell:nav"));
  }
  B.onChange(() => { gates(); if (tab.dataset.view === "pins" && !tab.hidden && !board()) location.replace("#io"); draw(); });
  for (const b of document.querySelectorAll("[data-bd-kind]")) b.addEventListener("click", () => { gates(); draw(); });
  const fresh = () => setTimeout(() => {
    if (showing()) W.step = W.change ? "board" : has() ? "install" : "board";
    gates(); draw(); poll();
  }, 0);
  window.addEventListener("plc:context", fresh);
  window.addEventListener("plc:empty", fresh);
  window.addEventListener("plc:logout", () => { forget(); Object.assign(W, { step: "board", change: false, choice: null, want: null, picked: false, done: {}, gw: null, state: {} }); });
  window.addEventListener("shell:page", (e) => {
    const key = e.detail.key;
    if (key !== "setup") {
      if (tab.dataset.view === "setup" && W.picked && !st.kind && !window.Shell?.machine) keepBoard();      // a board was chosen, then the page was left by the menu
      W.picked = false;
      if (W.change) { W.change = false; W.choice = null; W.step = "install"; st.kind = null; B.pickUnit(st.mode === "plc" ? st.plcId : st.boardId); }
      W.want = null;
      forget();
    }
    if (!VIEWS.includes(key)) return;
    if (key !== "setup" && !ready()) { e.stopImmediatePropagation(); W.step = "board"; location.replace("#setup"); return; }
    if (key !== "setup" && st.kind) { st.kind = null; B.pickUnit(st.mode === "plc" ? st.plcId : st.boardId); }       // a kind was looked at but nothing taken
    if (key === "pins" && !board()) { e.stopImmediatePropagation(); location.replace("#io"); return; }
    tab.dataset.view = key;
    gates();
    for (const [id, k] of [["io-tab-pins", "pins"], ["io-tab-table", "io"]]) $(id).setAttribute("aria-current", String(k === key));
    if (key === "setup") fresh();
  }, true);
  // the menu of the diagram closes after a choice, a click elsewhere or Esc
  const more = $("bd-more");
  more.addEventListener("click", (e) => { if (e.target.closest("button")) more.open = false; });
  document.addEventListener("pointerdown", (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
  more.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { e.stopPropagation(); more.open = false; more.querySelector("summary").focus(); } });
  gates();
  window.Setup = { go, change, get step() { return W.step; } };
})();
