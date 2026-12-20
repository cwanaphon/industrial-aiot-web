/* Page #setup: what kind of device, which maker, which model, before anything is drawn. Until that is chosen the table, the
 * diagram and the code stay closed (their entries in the project tree are hidden too). The lists are filled by builder.js.
 * Beside it the board is installed in one go: name, Wi-Fi, one button (Builder.quickInstall: firmware, settings, device, token).
 * Also decides which view of #tab-builder is seen: data-view = setup | pins | io | builder | code.
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("su")) return;
  const { st } = B, { esc } = DS, tab = $("tab-builder"), VIEWS = ["setup", "pins", "io", "builder", "code"], board = () => st.mode === "board";
  let after = "pins";

  /** what is chosen here is the board of the project: written down when the page is left for the next step */
  const keep = () => window.Board.keep(st.mode === "plc" ? st.plcId : st.boardId).catch((e) => DS.toast($t("บันทึกไม่สำเร็จ: ") + e.message, "error", 7000));
  function open(view) { B.finishSetup(); keep(); location.hash = "#" + (view === "pins" && !board() ? "io" : view); }
  $("su-pins").addEventListener("click", () => open("pins"));
  $("su-table").addEventListener("click", () => open("io"));
  $("su-draw").addEventListener("click", () => open("builder"));
  $("bd-unit-sel").addEventListener("dblclick", (e) => { if (e.target.value && !$("su-table").disabled) open(after); });
  $("bd-unit-sel").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.value && !$("su-table").disabled) { e.preventDefault(); open(after); } });

  // ---------------- what exists already ----------------
  function renderOpen() {
    const row = (kind, id, name, info) => `<button type="button" data-su="${kind}" data-id="${esc(id)}"><b>${esc(name)}</b><span>${esc(info)}</span></button>`;
    const when = (t) => (t ? new Date(t).toLocaleDateString(I18n.locale) : "");
    const list = [...st.devices.filter((d) => d.node_config).map((d) => row("device", d.gateway_id, d.gateway_id, [$t("บอร์ด IoT"), d.machine_id, when(d.node_updated_at)].filter(Boolean).join(" · "))),
      ...st.designs.map((d) => row("design", d.id, d.name, [d.kind === "plc" ? "PLC" : $t("บอร์ด"), d.machine_id, when(d.updated_at)].filter(Boolean).join(" · ")))];
    const html = list.join("") || $t`<p class="ds-empty">${window.Project?.sb ? $t("ยังไม่มีแบบที่บันทึก") : $t("เข้าสู่ระบบเพื่อดูแบบที่บันทึก")}</p>`;
    if ($("su-open").innerHTML !== html) $("su-open").innerHTML = html;
  }
  $("su-open").addEventListener("click", (e) => {
    const b = e.target.closest("[data-su]");
    if (!b) return;
    if (b.dataset.su === "device") { B.openDevice(b.dataset.id); location.hash = "#pins"; } else { B.openDesign(b.dataset.id); open(after); }
  });

  // ---------------- one-step install ----------------
  let named = false;
  $("qi-name").addEventListener("input", () => { named = true; renderInstall(); });
  function renderInstall() {
    $("qi").hidden = (st.kind || B.unitKind()) !== "iot";
    if (B.busy) return;
    const why = !window.AiotFlasher?.supported() ? $t("ต่อ USB ได้ใน Chrome หรือ Edge บนคอมพิวเตอร์") : !window.Project?.id ? $t("เข้าสู่ระบบก่อน") : !B.canEng() ? $t("เฉพาะ Engineer ขึ้นไป") : "";
    $("qi-go").disabled = !!why; $("qi-why").hidden = !why; $("qi-why").textContent = why;
    const own = st.devices[0];                              // one project = one board: an installed one keeps its name
    $("qi-name").readOnly = !!own;
    if (own) $("qi-name").value = own.gateway_id; else if (!named && document.activeElement !== $("qi-name")) $("qi-name").value = B.nextDeviceId();
  }
  $("qi").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("qi-go").disabled = true;
    const sent = await B.quickInstall({ name: $("qi-name").value, ssid: $("qi-ssid").value.trim(), pass: $("qi-pass").value }, { log: $("qi-log"), bar: $("qi-bar") });
    named = false;
    renderInstall();
    if (sent) open("pins");
  });

  // ---------------- views ----------------
  function gates() {
    let moved = false;
    const m = window.Shell?.machine, plc = m && m.protocol !== "direct";
    for (const b of document.querySelectorAll("[data-bd-kind]")) b.hidden = !!m && (b.dataset.bdKind === "plc") !== plc;       // the project has its board: another model, not another kind
    for (const a of document.querySelectorAll("[data-need-setup]")) { const off = !st.setup || (a.hasAttribute("data-board-only") && !board()); if (a.hidden !== off) { a.hidden = off; moved = true; } }
    $("io-tab-pins").hidden = $("su-pins").hidden = !board() || st.kind === "plc";
    $("su-pins").disabled = $("su-table").disabled;
    $("su-table").classList.toggle("primary", $("su-pins").hidden);
    if (moved) window.dispatchEvent(new Event("shell:nav"));
  }
  B.onChange(() => { gates(); if (tab.dataset.view === "pins" && !tab.hidden && !board()) location.replace("#io"); if (tab.dataset.view === "setup") { renderOpen(); renderInstall(); } });
  for (const b of document.querySelectorAll("[data-bd-kind]")) b.addEventListener("click", () => { gates(); renderInstall(); });
  window.addEventListener("plc:context", () => setTimeout(() => { gates(); renderInstall(); }, 0));
  window.addEventListener("plc:empty", () => setTimeout(() => { gates(); renderInstall(); }, 0));
  window.addEventListener("shell:page", (e) => {
    const key = e.detail.key;
    if (!VIEWS.includes(key)) return;
    if (key !== "setup" && !st.setup) { after = key; e.stopImmediatePropagation(); location.replace("#setup"); return; }
    if (key !== "setup" && st.kind) { st.kind = null; B.pickUnit(st.mode === "plc" ? st.plcId : st.boardId); }       // a kind was looked at but nothing taken
    if (key === "pins" && !board()) { e.stopImmediatePropagation(); location.replace("#io"); return; }
    tab.dataset.view = key;
    for (const [id, k] of [["io-tab-pins", "pins"], ["io-tab-table", "io"], ["io-tab-draw", "builder"], ["io-tab-code", "code"]]) $(id).setAttribute("aria-current", String(k === key));
    if (key === "setup") { renderOpen(); renderInstall(); }
  }, true);
  // the menu of the diagram closes after a choice, a click elsewhere or Esc
  const more = $("bd-more");
  more.addEventListener("click", (e) => { if (e.target.closest("button")) more.open = false; });
  document.addEventListener("pointerdown", (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
  more.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { e.stopPropagation(); more.open = false; more.querySelector("summary").focus(); } });
  gates();
})();
