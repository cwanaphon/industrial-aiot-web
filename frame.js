/* Program window around the pages: menu bar, toolbar, project tree, open tabs, properties, messages, status bar.
 * shell.js still decides which page is shown (hash); this file follows its "shell:page" event.
 * One table of commands (CMD) feeds the menus, the toolbar and the keyboard. A command only presses a button or opens a page
 * that exists anyway (data-fr; data-cmd is taken by the machine's own start/stop buttons, control.js), so every check (role, confirm, database) stays where it was. A command that cannot run says why.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const app = $("app-view");
  if (!app || !$("fr-menus")) return;
  const { esc } = DS, PAGES = window.Shell.PAGES, KEY = "plc.frame";
  const B = () => window.Builder;
  const PHONE = window.matchMedia("(max-width: 600px)"), NARROW = window.matchMedia("(max-width: 1200px)");
  const pref = { keys: {}, tree: null, treeW: 236, props: false, side: true, messages: false, closed: ["setup"], tabs: [] };
  try { Object.assign(pref, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* unreadable: start again */ }
  pref.tabs = (Array.isArray(pref.tabs) ? pref.tabs : []).filter((t) => t && typeof t.hash === "string" && PAGES[pageOf(t.hash)]);
  if (!Array.isArray(pref.closed)) pref.closed = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* storage full or blocked */ } };
  function pageOf(hash) { const p = decodeURIComponent(hash.replace(/^#/, "").split("?")[0]); return PAGES[p] ? p : p.split("/")[0]; }

  // ---------------- commands ----------------
  const page = () => window.Shell.page;
  const designer = () => ["pins", "io", "builder"].includes(page());
  const NEED_DESIGN = $t("เปิดหน้า Input / Output หรือผังวงจรก่อน");
  const onDesign = () => (designer() ? "" : NEED_DESIGN);
  const dashEditing = () => page() === "dash" && !$("d-editbar").hidden;
  /** the page the edit commands work on: the diagram (builder.js) or the open dashboard (dash.js) */
  const target = () => (dashEditing() ? window.DashEdit : designer() ? B() : null);
  const editWhy = (what, none) => () => { const t = target(); return !t ? (page() === "dash" ? $t("กด แก้ไขหน้า ก่อน") : NEED_DESIGN) : t.canEdit(what) ? "" : none; };
  const press = (id) => $(id).click();
  /** why a button of the page cannot be pressed now ("" = it can) */
  const blocked = (id, why) => ($(id).disabled ? $(id).title || why : "");
  const go = (hash) => { location.hash = hash; };
  /** open a section of the designer's right panel; the panel itself is shown first */
  function section(id) {
    if (!designer()) go("#builder");
    if (!pref.side) toggle("props", true);
    $(id).open = true;
    requestAnimationFrame(() => $(id).scrollIntoView({ block: "nearest" }));
  }
  async function addRow(side) {
    if (!B().st.setup) { go("#setup"); return; }
    if (page() !== "io") { go("#io"); await new Promise((r) => setTimeout(r, 60)); }        // hashchange draws the table
    document.querySelector(`[data-io-add="${side}"]`)?.click();
  }
  const I = {
    save: "M3 2.5h8L13.5 5v8.5h-11v-11zM5 2.5v3.5h5V2.5M5 13.5V9h6v4.5", undo: "M3 6h6.5a3.5 3.5 0 0 1 0 7H6M3 6l3-3M3 6l3 3", redo: "M13 6H6.5a3.5 3.5 0 0 0 0 7H10M13 6l-3-3M13 6l-3 3",
    input: "M2 8h7M6.5 5.5L9 8l-2.5 2.5M9 3h5v10H9", output: "M7 8h7M11.5 5.5L14 8l-2.5 2.5M7 3H2v10h5", auto: "M2 4.5h3a3 3 0 0 1 3 3v1a3 3 0 0 0 3 3h3M11.5 9l2.5 2.5-2.5 2.5M2 2.5v4", pins: "M5 2v12M11 2v12M5 4H2M5 8H2M5 12H2M11 4h3M11 8h3M11 12h3",
    table: "M2 3h12v10H2zM2 6.3h12M2 9.6h12M7 3v10", circuit: "M1.5 8H5M11 8h3.5M5 5h6v6H5zM8 5V2M8 14v-3", unit: "M3 3.5h10v9H3zM8 5.5v5M5.5 8h5", code: "M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5",
    export: "M3 2.5h6l3 3v3M3 2.5v11h5M9 2.5v3h3M9.5 11.5h5M12.5 9.5l2 2-2 2", upload: "M8 10.5V2.5M5 5.5l3-3 3 3M2.5 10v3.5h11V10", tree: "M2 2.5h12v11H2zM6 2.5v11", props: "M2 2.5h12v11H2zM10 2.5v11", messages: "M2 2.5h12v11H2zM2 10h12",
  };
  const CMD = {
    save: { label: $t("บันทึก"), key: "Ctrl+S", icon: I.save,
      why: () => (dashEditing() ? "" : designer() ? (B().st.mode === "plc" ? "" : blocked("bd-save-btn", $t("ยังมีข้อผิดพลาดในผลการตรวจ หรือยังไม่มีชิ้นส่วน"))) : $t("หน้านี้ไม่มีอะไรให้บันทึกจากเมนู")),
      run: () => press(dashEditing() ? "d-save" : B().st.mode === "plc" ? "bd-design-save" : "bd-save-btn") },
    savedesign: { label: $t("บันทึกแบบวงจร…"), key: "Ctrl+Shift+S", why: onDesign, run: () => { section("bd-sec-design"); $("bd-design-name").focus(); } },
    opendesign: { label: $t("เปิดแบบวงจร…"), key: "Ctrl+O", run: () => { section("bd-sec-design"); $("bd-design-sel").focus(); } },
    read: { label: $t("อ่านผังจากอุปกรณ์"), why: () => onDesign() || (B().st.mode === "plc" ? $t("ใช้กับบอร์ด ESP32") : blocked("io-read", $t("ยังไม่ได้เลือกอุปกรณ์ที่มีผัง"))), run: () => B().readDevice() },
    export: { label: $t("ส่งออกข้อมูล…"), key: "Ctrl+E", icon: I.export, run: () => window.Export.open(page() === "report" ? { kind: "report" } : page() === "alarms" ? { kind: "alarms" } : designer() ? { kind: "io" } : { kind: "values" }) },
    print: { label: $t("พิมพ์…"), key: "Ctrl+P", run: () => window.print() },
    projects: { label: $t("โปรเจกต์ทั้งหมด…"), key: "Ctrl+Shift+O", run: () => window.Hub.open() },
    logout: { label: $t("ออกจากระบบ"), run: () => press("btn-logout") },
    undo: { label: $t("ย้อนกลับ"), key: "Ctrl+Z", icon: I.undo, why: editWhy("undo", $t("ยังไม่มีอะไรให้ย้อน")), run: () => target().undo() },
    redo: { label: $t("ทำซ้ำ"), key: "Ctrl+Y", icon: I.redo, why: editWhy("redo", $t("ยังไม่มีอะไรให้ทำซ้ำ")), run: () => target().redo() },
    cut: { label: $t("ตัด"), key: "Ctrl+X", why: editWhy("copy", $t("ยังไม่ได้เลือกรายการ")), run: () => target().cut() },
    copy: { label: $t("คัดลอก"), key: "Ctrl+C", why: editWhy("copy", $t("ยังไม่ได้เลือกรายการ")), run: () => target().copy() },
    paste: { label: $t("วาง"), key: "Ctrl+V", why: editWhy("paste", $t("ยังไม่ได้คัดลอก")), run: () => target().paste() },
    duplicate: { label: $t("ทำสำเนา"), key: "Ctrl+D", why: editWhy("copy", $t("ยังไม่ได้เลือกรายการ")), run: () => target().duplicate() },
    dashedit: { label: $t("แก้ไขหน้าแดชบอร์ด"), key: "F2", why: () => (page() !== "dash" ? $t("ใช้ในหน้าแดชบอร์ด") : dashEditing() ? $t("กำลังแก้ไขอยู่") : blocked("d-edit", $t("แก้ไขแดชบอร์ดนี้ไม่ได้"))), run: () => press("d-edit") },
    remove: { label: $t("ลบรายการที่เลือก"), key: "Delete", why: editWhy("remove", $t("ยังไม่ได้เลือกรายการ")), run: () => target().removeSelected() },
    arrange: { label: $t("จัดวางผังใหม่"), key: "R", why: onDesign, run: () => press("bd-arrange") },
    unwire: { label: $t("ถอดสายทั้งหมด"), why: onDesign, run: () => press("bd-unwire") },
    clear: { label: $t("ล้างผัง"), why: onDesign, run: () => press("bd-clear") },
    auto: { label: $t("ต่อขาอัตโนมัติ"), key: "A", icon: I.auto, why: onDesign, run: () => press("bd-auto") },
    find: { label: $t("ค้นหาในโปรเจกต์"), key: "Ctrl+K", run: () => { if (PHONE.matches) app.classList.add("nav-open"); else if (rail()) toggle("tree", true); $("fr-find").focus(); } },
    palette: { label: $t("ค้นหาคำสั่ง…"), key: "Ctrl+Shift+P", run: showPalette },
    look: { label: $t("สลับสัญลักษณ์ / ภาพจริง"), key: "L", why: () => (page() === "builder" ? "" : $t("ใช้ในหน้าผังวงจร")), run: () => B().setLook(B().look === "symbol" ? "picture" : "symbol") },
    sim: { label: $t("จำลอง / หยุดจำลอง"), key: "T", icon: "M5 3l8 5-8 5z", check: () => !!window.Sim?.on && window.Sim.mode === "sim", why: () => (page() === "builder" ? (window.Sim.on ? "" : window.Sim.can()) : $t("ใช้ในหน้าผังวงจร")), run: () => window.Sim.toggle("sim") },
    mon: { label: $t("ค่าจริงบนผัง"), key: "F3", icon: "M1.5 8h3l2-4.5 3 9 2-4.5h3", check: () => !!window.Sim?.on && window.Sim.mode === "live", why: () => (page() === "builder" ? (window.Sim.on ? "" : window.Sim.can("live")) : $t("ใช้ในหน้าผังวงจร")), run: () => window.Sim.toggle("live") },
    fit: { label: $t("ผังพอดีจอ"), key: "F", why: () => (page() === "builder" ? "" : $t("ใช้ในหน้าผังวงจร")), run: () => press("bd-zfit") },
    looksym: { label: $t("ผัง: สัญลักษณ์"), radio: true, check: () => B().look === "symbol", run: () => B().setLook("symbol") },
    lookpic: { label: $t("ผัง: ภาพจริง"), radio: true, check: () => B().look === "picture", run: () => B().setLook("picture") },
    tree: { label: $t("โปรเจกต์"), key: "Ctrl+B", icon: I.tree, check: () => (PHONE.matches ? app.classList.contains("nav-open") : !rail()), run: () => toggle("tree") },
    props: { label: $t("คุณสมบัติ"), key: "F4", icon: I.props, check: () => pref[designer() ? "side" : "props"], run: () => toggle("props") },
    messages: { label: $t("ช่องข้อความ"), key: "Ctrl+J", icon: I.messages, check: () => pref.messages, run: () => toggle("messages") },
    full: { label: $t("เต็มจอ"), key: "F11", fixed: true, check: () => !!document.fullscreenElement, run: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => DS.toast($t("เบราว์เซอร์ไม่ให้เปิดเต็มจอ"), "info")) },
    addin: { label: $t("เพิ่ม Input…"), key: "I", icon: I.input, run: () => addRow("in") },
    addout: { label: $t("เพิ่ม Output…"), key: "O", icon: I.output, run: () => addRow("out") },
    addmod: { label: $t("เพิ่มโมดูล…"), key: "M", run: () => addRow("other") },
    dashio: { label: $t("เลือก I/O ลงแดชบอร์ด…"), run: async () => { if (page() !== "dash") { go("#dash"); await new Promise((r) => setTimeout(r, 60)); } press("d-io"); } },
    dashnew: { label: $t("แดชบอร์ดใหม่…"), run: async () => { if (page() !== "dash") { go("#dash"); await new Promise((r) => setTimeout(r, 60)); } if (!$("d-new").disabled) press("d-new"); } },
    timing: { label: $t("จังหวะการทำงาน…"), run: () => section("bd-sec-timing") },
    usb: { label: $t("ติดตั้งลงบอร์ด (USB)…"), key: "F9", icon: I.upload, run: () => { if (designer()) section("bd-sec-usb"); else go("#setup"); } },
    ai: { label: $t("ผู้ช่วย AI"), key: "Ctrl+I", run: () => press("ai-btn") },
    closetab: { label: $t("ปิดแท็บนี้"), key: "Alt+W", why: () => (pref.tabs.length > 1 ? "" : $t("เหลือแท็บเดียว")), run: () => closeTab(current()) },
    closeothers: { label: $t("ปิดแท็บอื่น"), why: () => (pref.tabs.length > 1 ? "" : $t("เหลือแท็บเดียว")), run: () => { pref.tabs = pref.tabs.filter((t) => t.id === current()); drawTabs(); } },
    nexttab: { label: $t("แท็บถัดไป"), key: "Alt+PageDown", why: () => (pref.tabs.length > 1 ? "" : $t("เหลือแท็บเดียว")), run: () => step(1) },
    prevtab: { label: $t("แท็บก่อนหน้า"), key: "Alt+PageUp", why: () => (pref.tabs.length > 1 ? "" : $t("เหลือแท็บเดียว")), run: () => step(-1) },
    guide: { label: $t("คู่มือ"), run: () => window.open("home.html", "_blank", "noopener") },
    keys: { label: $t("ปุ่มลัด"), key: "F1", run: showKeys },
    install: { label: $t("ติดตั้งเป็นแอป…"), why: () => (installed() ? $t("เปิดเป็นแอปอยู่แล้ว") : ""), run: install },
  };
  for (const [id, label] of [["light", $t("ขาว (ทางการ)")], ["dark", $t("มืด (ห้องควบคุม)")], ["navy", $t("น้ำเงินเข้ม")], ["auto", $t("ตามเครื่อง")]]) {
    const radio = () => document.querySelector(`input[name="theme"][value="${id}"]`);
    CMD["theme-" + id] = { label: $t("ธีม: ") + label, radio: true, check: () => radio().checked, run: () => radio().click() };
  }
  for (const [id, name] of Object.entries(I18n.LANGS)) CMD["lang-" + id] = { label: $t("ภาษา: ") + name, radio: true, check: () => I18n.lang === id, run: () => I18n.set(id) };
  /** a page as a command; its tree entry decides whether this account sees it */
  const entry = (nav) => app.querySelector(`.ds-nav-item[data-page="${nav}"]`);
  for (const [key, p] of Object.entries(PAGES)) CMD["go:" + key] = { label: p.tab || p.title, hidden: () => !!entry(p.nav)?.hidden, run: () => go("#" + key) };
  Object.assign(CMD["go:pins"], { icon: I.pins }); Object.assign(CMD["go:io"], { icon: I.table }); Object.assign(CMD["go:builder"], { icon: I.circuit });
  Object.assign(CMD["go:setup"], { icon: I.unit }); Object.assign(CMD["go:code"], { icon: I.code });

  ["plant", "machine/overview", "setup", "pins", "io", "builder", "code", "dash", "alarms", "trend"].forEach((p, i) => { CMD["go:" + p].key = "Alt+" + ((i + 1) % 10); });

  const MENUS = [
    [$t("ไฟล์"), ["projects", "-", "save", "savedesign", "opendesign", "read", "-", "export", "print", "-", "go:project", "-", "logout"]],
    [$t("แก้ไข"), ["undo", "redo", "-", "cut", "copy", "paste", "duplicate", "remove", "-", "dashedit", "-", "auto", "arrange", "unwire", "clear", "-", "find", "palette"]],
    [$t("มุมมอง"), ["tree", "props", "messages", "-", "looksym", "lookpic", "look", "fit", "-", "theme-light", "theme-dark", "theme-navy", "theme-auto", "-", "lang-en", "lang-th", "-", "full"]],
    [$t("อุปกรณ์"), ["go:setup", "go:pins", "go:io", "go:builder", "go:code", "-", "addin", "addout", "addmod", "timing", "-", "mon", "sim", "usb", "-", "go:devices"]],
    [$t("ออนไลน์"), ["go:plant", "go:machine/overview", "go:machine/io", "go:nodectl", "go:gateway", "-", "go:alarms"]],
    [$t("เครื่องมือ"), ["go:dash", "dashio", "dashnew", "-", "go:trend", "go:report", "go:workflows", "ai", "-", "go:projset", "go:users", "go:audit", "go:system", "go:account"]],
    [$t("หน้าต่าง"), ["nexttab", "prevtab", "-", "closetab", "closeothers", "-", "@tabs"]],
    [$t("วิธีใช้"), ["guide", "palette", "keys", "-", "install"]],
  ];
  const TOOLBAR = ["save", "undo", "redo", "|", "addin", "addout", "auto", "|", "mon", "sim", "usb", "|", "export"];
  const DESIGN_TOOLS = new Set(["addin", "addout", "auto", "mon", "sim", "usb"]), DESIGN_PAGES = new Set(["setup", "pins", "io", "builder", "code"]);      // the toolbar shows what the page can use
  const why = (id) => CMD[id].why?.() || "";
  /** the key of a command: as the user set it ("" = none), else the usual one */
  const keyOf = (id) => pref.keys[id] ?? CMD[id].key ?? "";
  function run(id) {
    const w = why(id);
    if (w) DS.toast(`${CMD[id].label}: ${w}`, "info"); else CMD[id].run();
    paint();
  }
  const svg = (d) => `<svg class="ds-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;

  // ---------------- menu bar ----------------
  const bar = $("fr-menus");
  bar.innerHTML = MENUS.map(([name], i) => `<button type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-menu="${i}" tabindex="${i ? -1 : 0}">${name}</button>`).join("")
    + $t`<button type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false" data-menu="all" tabindex="0">เมนู</button>`;
  const pop = document.createElement("div");
  pop.className = "fr-pop"; pop.setAttribute("role", "menu"); pop.hidden = true;
  app.appendChild(pop);
  let openFrom = null;
  function itemsHtml(list) {
    const rows = [];
    for (const id of list) {
      if (id === "-") { if (rows.length && rows.at(-1) !== "-") rows.push("-"); continue; }
      if (id === "@tabs") { pref.tabs.forEach((t) => rows.push(`<button type="button" role="menuitemradio" aria-checked="${t.id === current()}" data-tab="${esc(t.id)}" tabindex="-1"><span>${esc(labelOf(t))}</span></button>`)); continue; }
      const c = CMD[id], w = why(id);
      if (c.hidden?.()) continue;
      const role = c.check ? (c.radio ? "menuitemradio" : "menuitemcheckbox") : "menuitem";
      rows.push(`<button type="button" role="${role}"${c.check ? ` aria-checked="${!!c.check()}"` : ""} data-fr="${id}" tabindex="-1"${w ? ` aria-disabled="true" title="${esc(w)}"` : ""}><span>${esc(c.label)}</span>${keyOf(id) ? `<kbd>${esc(keyOf(id))}</kbd>` : ""}</button>`);
    }
    while (rows.at(-1) === "-") rows.pop();
    return rows.map((r) => (r === "-" ? `<hr role="separator">` : r)).join("");
  }
  function openMenu(btn, focus) {
    closeMenu();
    const i = btn.dataset.menu;
    pop.innerHTML = i === "all" ? MENUS.map(([name, list]) => `<div role="group" aria-label="${name}"><h3>${name}</h3>${itemsHtml(list)}</div>`).join("") : itemsHtml(MENUS[i][1]);
    pop.setAttribute("aria-label", btn.textContent);
    pop.hidden = false;
    const r = btn.getBoundingClientRect();
    pop.style.top = `${r.bottom}px`;
    pop.style.left = `${Math.max(4, Math.min(r.left, innerWidth - pop.offsetWidth - 4))}px`;
    pop.style.maxHeight = `${innerHeight - r.bottom - 8}px`;
    pop.scrollTop = 0;
    btn.setAttribute("aria-expanded", "true");
    openFrom = btn;
    if (focus) (focus === "last" ? [...pop.querySelectorAll("button")].at(-1) : pop.querySelector("button"))?.focus();
  }
  function closeMenu(refocus) {
    if (!openFrom) return;
    const was = openFrom;
    openFrom = null; pop.hidden = true;
    was.setAttribute("aria-expanded", "false");
    if (refocus) was.focus();
  }
  bar.addEventListener("click", (e) => { const b = e.target.closest("[data-menu]"); if (b) { if (openFrom === b) closeMenu(); else openMenu(b, e.detail === 0 ? "first" : ""); } });
  bar.addEventListener("pointerover", (e) => { const b = e.target.closest("[data-menu]"); if (b && openFrom && openFrom !== b && e.pointerType === "mouse") { openMenu(b); b.focus(); } });
  pop.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { fr, tab } = b.dataset;
    closeMenu(true);
    if (tab) openTab(tab); else run(fr);
  });
  document.addEventListener("pointerdown", (e) => { if (openFrom && !pop.contains(e.target) && !bar.contains(e.target)) closeMenu(); });
  window.addEventListener("resize", () => closeMenu());
  window.addEventListener("blur", () => closeMenu());
  const shownHeads = () => [...bar.querySelectorAll("[data-menu]")].filter((b) => b.offsetParent);
  function headKey(e, from) {
    const heads = shownHeads(), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], next = d && heads[(heads.indexOf(from) + d + heads.length) % heads.length];
    if (!next) return false;
    e.preventDefault();
    if (openFrom) openMenu(next, pop.contains(document.activeElement) ? "first" : "");
    if (!pop.contains(document.activeElement)) next.focus();
    return true;
  }
  bar.addEventListener("keydown", (e) => {
    const b = e.target.closest("[data-menu]");
    if (!b || headKey(e, b)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openMenu(b, e.key === "ArrowUp" ? "last" : "first"); }
    if (e.key === "Escape" && openFrom) { e.stopPropagation(); closeMenu(true); }
  });
  pop.addEventListener("keydown", (e) => {
    const all = [...pop.querySelectorAll("button")], at = all.indexOf(document.activeElement);
    const to = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to].focus(); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
    if (e.key === "Tab") { closeMenu(); return; }
    headKey(e, openFrom);
  });

  // ---------------- toolbar ----------------
  const tools = $("fr-tools");
  tools.innerHTML = TOOLBAR.map((id) => (id === "|" ? `<span class="fr-sep" aria-hidden="true"></span>` : `<button type="button" data-fr="${id}" aria-label="${esc(CMD[id].label.replace("…", ""))}">${svg(CMD[id].icon)}</button>`)).join("");
  app.addEventListener("click", (e) => { const b = e.target.closest("[data-fr]"); if (b && !pop.contains(b)) run(b.dataset.fr); });
  let painting = 0;
  /** toolbar and panel buttons as the commands are now (menus are drawn when they open) */
  function paint() {
    cancelAnimationFrame(painting);
    painting = requestAnimationFrame(() => {
      for (const b of tools.querySelectorAll("[data-fr]")) {
        const id = b.dataset.fr, w = why(id);
        b.hidden = !!CMD[id].hidden?.() || (DESIGN_TOOLS.has(id) && !DESIGN_PAGES.has(page()));
        if (w) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
        b.title = CMD[id].label.replace("…", "") + (keyOf(id) ? ` (${keyOf(id)})` : "") + (w ? ` · ${w}` : "");
        if (CMD[id].check) b.classList.toggle("on", CMD[id].check());
      }
      let shown = false, sep = null;
      for (const x of tools.children) { if (!x.dataset.fr) { x.hidden = true; if (shown) sep = x; } else if (!x.hidden) { if (sep) sep.hidden = false; sep = null; shown = true; } }
    });
  }
  B()?.onChange(paint);
  window.addEventListener("dash:change", paint);
  for (const id of ["bd-sim", "bd-mon"]) new MutationObserver(paint).observe($(id), { attributes: true, attributeFilter: ["aria-pressed"] });
  new MutationObserver(paint).observe($("d-editbar"), { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver(paint).observe($("bd-save-btn"), { attributes: true, attributeFilter: ["disabled"] });

  // ---------------- keyboard ----------------
  if (!pref.keys || typeof pref.keys !== "object" || Array.isArray(pref.keys)) pref.keys = {};
  const typing = (el) => !!el?.closest?.("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable]");
  const NAMES = { Slash: "/", Comma: ",", Period: ".", Minus: "-", Equal: "=", Semicolon: ";", Backquote: "`", BracketLeft: "[", BracketRight: "]" };
  /** a pressed key as it is written in the menus, by its place on the keyboard (so it works with a Thai layout too) */
  function comboOf(e) {
    const k = /^Key[A-Z]$/.test(e.code) ? e.code[3] : /^Digit\d$/.test(e.code) ? e.code[5] : NAMES[e.code] || (/^(F\d+|Delete|Insert|Home|End|PageUp|PageDown|Arrow\w+)$/.test(e.code) ? e.code : "");
    return k && [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", k].filter(Boolean).join("+");
  }
  /** a key without Ctrl or Alt belongs to the design pages and never to a field */
  const plain = (key) => !/^(Ctrl|Alt)\+|^F\d+$/.test(key);
  const commandOf = (key) => Object.keys(CMD).find((id) => keyOf(id) === key && !CMD[id].hidden?.());
  document.addEventListener("keydown", (e) => {
    if (app.hidden || e.defaultPrevented || document.querySelector("dialog[open]") || document.body.classList.contains("kiosk-mode")) return;
    const key = comboOf(e), id = commandOf(key) || (key === "Ctrl+Shift+Z" ? "redo" : "");
    if (!id || CMD[id].fixed || (openFrom && plain(key))) return;
    if (["undo", "redo"].includes(id) && (typing(e.target) || !target())) return;
    if (["cut", "copy", "paste", "duplicate"].includes(id) && (typing(e.target) || why(id) || (id !== "paste" && String(getSelection())))) return;      // else the browser's own
    if (plain(key) && (!(designer() || (id === "remove" && dashEditing())) || typing(e.target) || e.target.closest?.("select") || (id !== "remove" && e.repeat))) return;
    e.preventDefault();
    if (id === "save") document.activeElement?.blur?.();      // a field that is being typed in gives its value first
    closeMenu();
    run(id);
  });
  function dialog(label, html) {
    const d = document.createElement("dialog"), back = document.activeElement;
    d.className = "ds-dialog"; d.setAttribute("aria-label", label);
    d.innerHTML = html;
    document.body.appendChild(d);
    d.addEventListener("close", () => { d.remove(); back?.focus?.(); });
    d.showModal();
    return d;
  }
  const plainLabel = (id) => CMD[id].label.replace("…", "");
  /** every command with its key; a click on a key sets another one */
  function showKeys() {
    const d = dialog($t("ปุ่มลัด"), $t`<h2>ปุ่มลัด</h2><div class="ds-dialog-body"><div class="fr-keys"></div></div><div class="ds-dialog-foot"><span class="ds-hint" role="status"></span><button class="ds-btn" type="button" data-reset>คืนค่าเดิม</button><button class="ds-btn primary" type="button" data-close>ปิดหน้าต่าง</button></div>`);
    const box = d.querySelector(".fr-keys"), note = d.querySelector('[role="status"]');
    let wait = null;
    const draw = () => {
      const seen = new Set(), groups = MENUS.map(([name, list]) => [name, list.filter((id) => CMD[id] && !seen.has(id) && seen.add(id))]);
      box.innerHTML = groups.map(([name, list]) => `<section><h3>${name}</h3>${list.map((id) => `<div><span>${esc(plainLabel(id))}</span><button type="button" data-key="${id}"${CMD[id].fixed ? " disabled" : ""}${wait === id ? ' class="wait"' : ""}>${wait === id ? "…" : esc(keyOf(id)) || "—"}</button></div>`).join("")}</section>`).join("");
      if (wait) box.querySelector(".wait")?.focus();
    };
    draw();
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if ("close" in b.dataset) d.close();
      else if ("reset" in b.dataset) { pref.keys = {}; wait = null; note.textContent = ""; save(); draw(); paint(); }
      else if (b.dataset.key) { wait = wait === b.dataset.key ? null : b.dataset.key; note.textContent = wait ? $t("กดปุ่มใหม่ · Backspace = ไม่ใช้ · Esc = ยกเลิก") : ""; draw(); }
    });
    d.addEventListener("keydown", (e) => {
      if (!wait || e.key === "Tab") return;
      e.preventDefault(); e.stopPropagation();
      const id = wait, key = e.code === "Backspace" ? "" : comboOf(e);
      if (e.key === "Escape") { wait = null; note.textContent = ""; draw(); box.querySelector(`[data-key="${id}"]`)?.focus(); return; }
      if (!key && e.code !== "Backspace") return;             // only Ctrl, Alt or Shift so far
      const other = key && Object.keys(CMD).find((x) => x !== id && keyOf(x) === key);
      if (other || ["Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+Shift+W", "Ctrl+Shift+T", "Ctrl+Shift+N", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "F5", "F11", "F12", "Ctrl+R"].includes(key)) { note.textContent = `${key}: ${other ? plainLabel(other) : $t("เบราว์เซอร์ใช้ปุ่มนี้อยู่")}`; return; }
      if (key === (CMD[id].key || "")) delete pref.keys[id]; else pref.keys[id] = key;
      wait = null; note.textContent = "";
      save(); draw(); paint();
      box.querySelector(`[data-key="${id}"]`)?.focus();
    });
    d.addEventListener("cancel", (e) => { if (wait) e.preventDefault(); });
  }
  /** every command and machine in one list: type, arrow keys, Enter */
  function showPalette() {
    const d = dialog($t("ค้นหาคำสั่ง"), $t`<input class="ds-input" type="text" role="combobox" aria-expanded="true" aria-controls="fr-pal" aria-label="ค้นหาคำสั่ง" autocomplete="off" spellcheck="false"><div class="fr-pal" id="fr-pal" role="listbox" aria-label="คำสั่ง"></div>`);
    d.classList.add("pal");
    const input = d.querySelector("input"), list = d.querySelector(".fr-pal");
    const groupOf = (id) => MENUS.find(([, l]) => l.includes(id))?.[0] || "";
    const all = [...Object.keys(CMD).filter((id) => id !== "palette" && !CMD[id].hidden?.()).map((id) => ({ text: plainLabel(id), group: groupOf(id), key: keyOf(id), off: why(id), run: () => run(id) })),
      ...window.Shell.machines.map((m) => ({ text: m.machine_id, group: m.machine_name || $t("เครื่อง"), run: () => { pickMachine(m.machine_id); go("#machine/overview"); } }))];
    let hits = [], at = 0;
    const draw = () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      hits = all.filter((c) => words.every((w) => `${c.text} ${c.group}`.toLowerCase().includes(w)));
      at = Math.max(0, Math.min(at, hits.length - 1));
      list.innerHTML = hits.map((c, i) => `<div role="option" id="fr-pal-${i}" data-i="${i}" aria-selected="${i === at}"${c.off ? ` aria-disabled="true" title="${esc(c.off)}"` : ""}><span>${esc(c.text)}</span><em>${esc(c.group)}</em>${c.key ? `<kbd>${esc(c.key)}</kbd>` : ""}</div>`).join("") || $t`<p class="ds-hint">ไม่พบ</p>`;
      input.setAttribute("aria-activedescendant", hits.length ? "fr-pal-" + at : "");
      list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    };
    const choose = (i) => { const c = hits[i]; if (!c) return; d.close(); d.remove(); c.run(); };
    input.addEventListener("input", () => { at = 0; draw(); });
    d.addEventListener("keydown", (e) => {
      const n = hits.length, to = { ArrowDown: (at + 1) % n, ArrowUp: (at - 1 + n) % n, PageDown: Math.min(n - 1, at + 8), PageUp: Math.max(0, at - 8) }[e.key];
      if (to !== undefined && n) { e.preventDefault(); at = to; draw(); }
      if (e.key === "Enter") { e.preventDefault(); choose(at); }
    });
    list.addEventListener("click", (e) => { const o = e.target.closest("[data-i]"); if (o) choose(+o.dataset.i); });
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    draw();
  }

  // ---------------- open tabs ----------------
  const tabs = $("fr-tabs");
  const current = () => PAGES[page()].nav;
  const labelOf = (t) => { const p = PAGES[pageOf(t.hash)]; return t.id === "machine" ? window.Shell.machine?.machine_id || $t("เครื่องจักร") : p.tab || p.title; };
  function drawTabs() {
    const on = current(), html = pref.tabs.map((t) => `<div class="fr-tab${t.id === on ? " on" : ""}" role="presentation"><button type="button" role="tab" aria-selected="${t.id === on}" aria-controls="main" tabindex="${t.id === on ? 0 : -1}" data-tab="${esc(t.id)}" title="${esc(PAGES[pageOf(t.hash)].title)}">${esc(labelOf(t))}</button>`
      + (pref.tabs.length > 1 ? $t`<button type="button" class="fr-x" data-close="${esc(t.id)}" tabindex="-1" aria-label="ปิด ${esc(labelOf(t))}">✕</button>` : "") + `</div>`).join("");
    if (tabs.innerHTML !== html) { const f = tabs.contains(document.activeElement); tabs.innerHTML = html; if (f) tabs.querySelector('[aria-selected="true"]')?.focus(); }
    tabs.querySelector(".on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    save();
  }
  function openTab(id) { const t = pref.tabs.find((x) => x.id === id); if (t) go(t.hash); }
  function closeTab(id) {
    const i = pref.tabs.findIndex((t) => t.id === id);
    if (i < 0 || pref.tabs.length < 2) return;
    const was = id === current();
    pref.tabs.splice(i, 1);
    if (was) openTab(pref.tabs[Math.min(i, pref.tabs.length - 1)].id);
    drawTabs();
  }
  function step(d) { const i = pref.tabs.findIndex((t) => t.id === current()); openTab(pref.tabs[(i + d + pref.tabs.length) % pref.tabs.length].id); }
  tabs.addEventListener("click", (e) => { const x = e.target.closest("[data-close]"), t = e.target.closest("[data-tab]"); if (x) closeTab(x.dataset.close); else if (t) openTab(t.dataset.tab); });
  tabs.addEventListener("auxclick", (e) => { const t = e.target.closest(".fr-tab")?.querySelector("[data-tab]"); if (t && e.button === 1) { e.preventDefault(); closeTab(t.dataset.tab); } });
  tabs.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });      // no scroll mode of the middle button
  tabs.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d && pref.tabs.length > 1) { e.preventDefault(); step(d); } else if (e.key === "Delete") { e.preventDefault(); closeTab(current()); }
  });

  // ---------------- project tree ----------------
  const side = $("sidebar"), tree = $("fr-tree");
  const rail = () => !PHONE.matches && (pref.tree === null ? NARROW.matches : pref.tree === false);
  function toggle(what, on) {
    if (what === "tree") {
      if (PHONE.matches) { const open = on ?? !app.classList.contains("nav-open"); app.classList.toggle("nav-open", open); $("menu-btn").setAttribute("aria-expanded", String(open)); return; }
      pref.tree = on ?? rail();
    } else { const k = what === "props" && designer() ? "side" : what; pref[k] = on ?? !pref[k]; }
    save(); layout();
  }
  function layout() {
    app.classList.toggle("rail", rail());
    app.style.setProperty("--fr-tree-w", `${Math.min(420, Math.max(180, Number(pref.treeW) || 236))}px`);
    $("fr-out").hidden = !pref.messages;
    $("tab-builder").classList.toggle("no-props", !pref.side);
    $("fr-props").hidden = !pref.props || designer();            // the designer has its own panel of properties
    app.classList.toggle("has-props", !$("fr-props").hidden);
    $("fr-msgs").setAttribute("aria-pressed", String(pref.messages));
    if (!$("fr-props").hidden) drawProps();
    $("fr-split").setAttribute("aria-valuenow", String(side.offsetWidth));
    paint();
  }
  NARROW.addEventListener("change", layout); PHONE.addEventListener("change", layout);
  for (const t of tree.querySelectorAll(".ds-nav-title")) {
    const key = t.parentElement.dataset.group;
    const set = (open) => { t.setAttribute("aria-expanded", String(open)); t.nextElementSibling.hidden = !open; };
    set(!pref.closed.includes(key));
    t.addEventListener("click", () => {
      const open = t.getAttribute("aria-expanded") !== "true";
      set(open);
      pref.closed = pref.closed.filter((k) => k !== key).concat(open ? [] : [key]);
      save();
    });
  }
  const find = $("fr-find");
  function filter() {
    const q = find.value.trim().toLowerCase();
    let any = false;
    for (const g of tree.querySelectorAll(".ds-nav-group")) {
      const whole = !!q && g.querySelector(".ds-nav-title").textContent.toLowerCase().includes(q);
      let n = 0;
      for (const a of g.querySelectorAll(".ds-nav-item, .fr-node")) { const hit = !q || whole || `${a.textContent} ${a.title}`.toLowerCase().includes(q); a.classList.toggle("miss", !hit); if (hit && !a.hidden) n++; }
      g.classList.toggle("miss", !n);
      g.querySelector(".fr-branch").hidden = q ? false : pref.closed.includes(g.dataset.group);
      any ||= n > 0;
    }
    $("fr-none").hidden = any;
  }
  find.addEventListener("input", filter);
  const clearFind = () => { if (find.value) { find.value = ""; filter(); } };
  find.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); [...tree.querySelectorAll(".ds-nav-item:not(.miss):not([hidden]), .fr-node:not(.miss)")][0]?.click(); clearFind(); }
    if (e.key === "Escape") clearFind();
  });
  // width of the tree: drag, arrow keys, double click = as it was
  const split = $("fr-split");
  const setW = (w) => { pref.treeW = Math.min(420, Math.max(180, Math.round(w))); app.style.setProperty("--fr-tree-w", pref.treeW + "px"); split.setAttribute("aria-valuenow", String(pref.treeW)); };
  split.setAttribute("aria-valuemin", "180"); split.setAttribute("aria-valuemax", "420");
  split.addEventListener("pointerdown", (e) => {
    e.preventDefault(); split.setPointerCapture(e.pointerId);
    const move = (m) => setW(m.clientX - side.getBoundingClientRect().left);
    split.addEventListener("pointermove", move);
    split.addEventListener("lostpointercapture", () => { split.removeEventListener("pointermove", move); save(); }, { once: true });
  });
  split.addEventListener("dblclick", () => { setW(236); save(); });
  split.addEventListener("keydown", (e) => { const d = { ArrowRight: 16, ArrowLeft: -16 }[e.key]; if (d) { e.preventDefault(); setW(pref.treeW + d); save(); } });

  // machines and devices of the project as branches of the tree
  const ONLINE_MS = 60000, devices = { of: null, rows: [], timer: 0 };
  const node = (kind, id, label, on, hint, cur) => `<button type="button" class="fr-node" data-${kind}="${esc(id)}"${cur ? ' aria-current="true"' : ""} title="${esc(label && label !== id ? `${id} · ${label}` : id)}"><i class="${on === null ? "" : on ? "on" : "off"}" role="img" aria-label="${hint}"></i><span>${esc(id)}</span></button>`;
  function drawNodes() {
    const cur = window.Shell.machine?.machine_id;
    const set = (id, html) => { if ($(id).innerHTML !== html) $(id).innerHTML = html; };
    set("fr-machines", window.Shell.machines.map((m) => node("machine", m.machine_id, m.machine_name, null, $t("เครื่อง"), m.machine_id === cur)).join(""));
    for (const [box, direct] of [["fr-devices", true], ["fr-gateways", false]]) set(box, devices.rows.filter((d) => (d.kind === "direct") === direct).map((d) => {
      const on = d.enabled && d.last_seen_at && Date.now() - Date.parse(d.last_seen_at) < ONLINE_MS;
      return node("device", d.gateway_id, d.label, !!on, on ? $t("ออนไลน์") : d.enabled ? $t("ออฟไลน์") : $t("ปิดใช้"), false);
    }).join(""));
    filter();
  }
  async function loadNodes() {
    clearTimeout(devices.timer);
    const P = window.Project;
    if (!P?.sb || !P.id || app.hidden) { devices.rows = []; drawNodes(); return; }
    if (!document.hidden) {
      const of = P.id, { data, error } = await P.sb.from("gateways").select("gateway_id, machine_id, label, kind, enabled, last_seen_at").eq("project_id", of).order("gateway_id");
      if (P.id !== of) return;                              // another project was chosen meanwhile; its own call follows
      if (!error) { devices.rows = data || []; drawNodes(); }
    }
    clearTimeout(devices.timer);
    devices.timer = setTimeout(loadNodes, 30000);
  }
  function pickMachine(id) {
    const sel = $("f-machine");
    if ([...sel.options].some((o) => o.value === id) && sel.value !== id) { sel.value = id; sel.dispatchEvent(new Event("change", { bubbles: true })); }
  }
  tree.addEventListener("click", (e) => {
    const m = e.target.closest("[data-machine]"), d = e.target.closest("[data-device]");
    if (m) { pickMachine(m.dataset.machine); go("#machine/overview"); }
    if (d) {
      const row = devices.rows.find((x) => x.gateway_id === d.dataset.device);
      if (row?.kind === "direct") B().openDevice(row.gateway_id); else { pickMachine(row?.machine_id); go("#machine/io"); }
    }
    if (m || d || e.target.closest(".ds-nav-item")) { app.classList.remove("nav-open"); $("menu-btn").setAttribute("aria-expanded", "false"); }
  });
  document.addEventListener("pointerdown", (e) => { if (app.classList.contains("nav-open") && !side.contains(e.target) && !$("menu-btn").contains(e.target)) toggle("tree", false); });

  // ---------------- properties of the chosen machine ----------------
  function drawProps() {
    const m = window.Shell.machine, r = window.Shell.row, box = $("fr-props-body");
    if (!m) { box.innerHTML = $t`<div class="ds-empty">ยังไม่ได้เลือกเครื่อง</div>`; return; }
    const num = (v, unit) => (v === null || v === undefined || v === "" ? null : `${Number(v).toLocaleString(I18n.locale)} ${unit}`);
    const rows = [[$t("รหัสเครื่อง"), m.machine_id], [$t("ชื่อ"), m.machine_name], [$t("สายการผลิต"), [m.site, m.area, m.line].filter(Boolean).join(" › ")], [$t("รุ่น PLC"), m.plc_model], [$t("โปรโตคอล"), m.protocol],
      [$t("อ่านค่าทุก"), num(m.poll_ms, "ms")], [$t("รอบเวลามาตรฐาน"), num(m.ideal_cycle_time_ms, "ms")], [$t("เตือนรอบเวลา"), num(m.cycle_limit_ms, "ms")], [$t("เตือนกระแส"), num(m.current_limit_a, "A")], [$t("เตือนอุณหภูมิ"), num(m.temp_limit_c, "°C")],
      [$t("ข้อมูลล่าสุด"), r ? new Date(r.recorded_at).toLocaleString(I18n.locale, { hour12: false }) : null]].filter(([, v]) => v);
    const html = $t`<dl class="fr-dl"><dt>สถานะ</dt><dd>${window.Shell.stateChip(r, !r || Date.now() - Date.parse(r.recorded_at) > 60000)}</dd>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`
      + (window.Role?.can("machine") ? $t`<div class="fr-props-foot"><a class="ds-btn sm" href="#devices">แก้ไข</a></div>` : "");
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  // ---------------- messages + status bar ----------------
  const log = [];
  window.addEventListener("ds:toast", (e) => { log.push({ at: new Date(), ...e.detail }); if (log.length > 200) log.shift(); drawLog(); });
  function drawLog() {
    $("fr-log").innerHTML = log.slice().reverse().map((x) => `<li class="${esc(x.kind || "info")}"><time>${x.at.toLocaleTimeString(I18n.locale, { hour12: false })}</time><span>${esc(x.text)}</span></li>`).join("") || $t`<li class="none">ไม่มีข้อความ</li>`;
    $("fr-msgs").textContent = $t`ข้อความ ${log.length}`;
  }
  $("fr-out-clear").addEventListener("click", () => { log.length = 0; drawLog(); });
  function status() {
    const m = window.Shell.machine, p = PAGES[page()];
    $("fr-where").textContent = [window.Project?.name, m?.machine_id].filter(Boolean).join(" › ");
    $("fr-title").textContent = [window.Project?.name, p.tab || p.title].filter(Boolean).join(" — ");
    $("fr-role").textContent = window.Project?.sb ? window.Role?.SHORT[window.Role.owner ? "owner" : window.Role.role] || "" : "";
  }
  const banner = $("alarm-banner");
  new MutationObserver(() => {
    const all = Number(banner.dataset.open) || 0;
    $("fr-alarms").textContent = `Alarm ${all}`;
    $("fr-alarms").classList.toggle("bad", all > 0);
  }).observe(banner, { attributes: true, attributeFilter: ["data-open"] });
  const net = () => { app.classList.toggle("offline", !navigator.onLine); if (!navigator.onLine) DS.toast($t("ไม่มีอินเทอร์เน็ต"), "error"); };
  window.addEventListener("online", net); window.addEventListener("offline", net);

  // ---------------- following the rest of the page ----------------
  window.addEventListener("shell:page", (e) => {
    const { nav } = e.detail, t = pref.tabs.find((x) => x.id === nav), hash = (location.hash || "#plant").split("?")[0];
    const h = PAGES[pageOf(hash)]?.nav === nav ? hash : "#" + e.detail.key;       // an unknown address shows the plant page
    if (t) t.hash = h; else pref.tabs.splice(pref.tabs.findIndex((x) => x.id === last) + 1 || pref.tabs.length, 0, { id: nav, hash: h });
    last = nav;
    app.dataset.page = e.detail.key;
    $("menu-btn").setAttribute("aria-expanded", "false");
    drawTabs(); layout(); status();
  });
  let last = null;
  const machinesKnown = () => { drawTabs(); drawNodes(); status(); layout(); if (devices.of !== window.Project?.id || !devices.rows.length) { devices.of = window.Project?.id; loadNodes(); } };
  window.addEventListener("plc:context", machinesKnown);
  window.addEventListener("plc:empty", machinesKnown);
  window.addEventListener("plc:machines-changed", () => { devices.of = null; });
  window.addEventListener("plc:role", () => { status(); paint(); });
  window.addEventListener("shell:nav", () => { filter(); paint(); });             // an entry of the tree was shown or hidden
  window.addEventListener("plc:row", () => { if (!$("fr-props").hidden) drawProps(); });
  window.addEventListener("plc:logout", () => { clearTimeout(devices.timer); Object.assign(devices, { of: null, rows: [] }); log.length = 0; drawLog(); closeMenu(); setTimeout(() => { drawNodes(); status(); }, 0); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && devices.of) loadNodes(); });

  // ---------------- install as an app ----------------
  let offer = null;
  const installed = () => window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)").matches;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; });
  window.addEventListener("appinstalled", () => { offer = null; DS.toast($t("ติดตั้งเป็นแอปแล้ว"), "ok"); });
  async function install() {
    if (!offer) { DS.toast($t("เบราว์เซอร์นี้ยังติดตั้งจากปุ่มไม่ได้: ใน Edge หรือ Chrome เปิดเมนู ⋯ แล้วเลือก แอป › ติดตั้งไซต์นี้เป็นแอป"), "info", 9000); return; }
    const o = offer; offer = null;
    await o.prompt();
  }
  if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("service worker:", e.message));

  window.Frame = { CMD, MENUS, TOOLBAR, run, pref, why };       // for tests
  drawLog();
  window.dispatchEvent(new CustomEvent("shell:page", { detail: { key: page(), ...PAGES[page()] } }));       // the first page was shown before this file ran
})();
