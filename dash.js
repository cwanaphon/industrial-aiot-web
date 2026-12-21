/* Custom dashboards (Platform v3, Phase 3): 12-column drag & resize grid, multi-page, project sharing,
 * factory templates, rich widget catalog (number, gauge, bar, tank, lamp, line/area/bar chart, KPI,
 * status + timeline, alarms, control button [Rule 1 / 1b], text/image) and Kiosk mode (#dash/<id>?kiosk).
 * Pure grid packing and template instantiation live in dash_layout.js (tested by dash_layout_test.mjs).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const L = window.DashLayout;
  if (!W || !L) return;
  const { esc, fmt } = W;
  const toast = (t, k, ms) => (window.DS?.toast ? DS.toast(t, k, ms) : alert(t));
  const announce = (t) => {
    const el = $("d-live");
    if (!el) return;
    el.textContent = t;
    clearTimeout(announce._t);
    announce._t = setTimeout(() => { el.textContent = ""; }, 1200);
  };

  const KPI = {
    oee: { label: "OEE", get: (s) => s.oee?.oee_pct, unit: "%", d: 1 },
    availability: { label: "Availability", get: (s) => s.oee?.availability_pct, unit: "%", d: 1 },
    performance: { label: "Performance", get: (s) => s.oee?.performance_pct, unit: "%", d: 1 },
    quality: { label: "Quality", get: (s) => s.oee?.quality_pct, unit: "%", d: 1 },
    good: { label: $t("ชิ้นดี"), get: (s) => s.oee?.good, unit: $t("ชิ้น"), d: 0 },
    ng: { label: $t("ชิ้นเสีย"), get: (s) => s.oee?.ng, unit: $t("ชิ้น"), d: 0 },
    energy: { label: $t("พลังงาน"), get: (s) => s.energy?.energy_kwh, unit: "kWh", d: 3 },
    cost: { label: $t("ค่าไฟ"), get: (s) => s.energy?.cost_thb, unit: $t("บาท"), d: 2 },
    co2: { label: $t("คาร์บอน"), get: (s) => s.energy?.co2_kg, unit: "kgCO₂e", d: 3 },
  };
  const TYPE_TH = { tag: $t("แท็ก"), kpi: $t("ตัวชี้วัด"), status: $t("สถานะบอร์ด"), events: $t("Alarm ล่าสุด"), control: $t("ปุ่มควบคุม"), switch: $t("สวิตช์"), text: $t("ข้อความ") };
  const CHART_VIEWS = new Set(["chart", "area_chart", "bar_chart"]);
  const OUT_TYPES = new Set(["led_builtin", "led", "relay", "buzzer"]);
  const RANK = { viewer: 0, operator: 1, engineer: 2, admin: 3 };
  const LIVE_MS = 60000, ONLINE_MS = 30000;
  const atLeast = (r) => (RANK[window.Project?.role || "viewer"] ?? 0) >= RANK[r];

  const D = {
    sb: null, source: "", minutes: 60, machines: [], userId: null, projectId: null, ready: false,
    hasV3Cols: true,
    list: [], templates: L.BUILTIN_TEMPLATES, current: null,
    editing: false, editWidgetId: null, draft: null, sel: null, clip: null, undo: [], redo: [], snap: null,
    pageId: "p1", kiosk: false, rotTimer: 0,
    tags: {}, latest: {}, history: {}, summary: {}, events: {}, devices: {}, charts: {}, channel: null, liveAt: 0,
  };

  const curDash = () => (D.editing ? D.draft : D.current);
  const layoutOf = (d) => {
    const lo = d?.layout && typeof d.layout === "object" ? d.layout : {};
    const pages = Array.isArray(lo.pages) && lo.pages.length ? lo.pages : [{ id: "p1", name: $t("หน้า 1") }];
    return { cols: 12, pages, refresh_sec: lo.refresh_sec || 10, rotate_sec: lo.rotate_sec || 0 };
  };
  const allWidgets = () => curDash()?.widgets || [];
  const pageWidgets = () => allWidgets().filter((w) => (w.page || "p1") === D.pageId);
  const newId = () => Math.random().toString(36).slice(2, 10);
  const isVisible = () => !$("tab-dash").hidden;
  const msg = (t, ok) => { $("d-msg").textContent = t || ""; $("d-msg").className = "msg" + (ok ? " ok" : ""); };
  const canEditDash = (d) => !!d && (d.owner === D.userId || (d.visibility === "project" && atLeast("admin")));

  // ---------------- wiring ----------------
  window.addEventListener("plc:context", async (e) => {
    const { sb, source, minutes, machines } = e.detail;
    const first = !D.sb;
    const projChanged = window.Project?.id && D.projectId !== window.Project.id;
    Object.assign(D, { sb, source, minutes, machines: machines || [], projectId: window.Project?.id || null });
    if (first) {
      const { data } = await sb.auth.getUser();
      D.userId = data?.user?.id || null;
      await window.UserPrefs?.load(sb);
    }
    if (first || projChanged) {
      stopRotate();
      Object.values(D.charts).forEach((c) => c.destroy());
      Object.assign(D, { list: [], current: null, charts: {}, tags: {}, latest: {}, devices: {} });
      await Promise.all([loadDashboards(window.__plcDashRoute?.dashId), loadTemplates()]);
      D.ready = true;
    }
    if (isVisible()) { applyRouteState(); refreshAll(); }
  });
  window.addEventListener("plc:empty", async (e) => {
    const first = !D.sb;
    stopRotate();
    Object.values(D.charts).forEach((c) => c.destroy());
    Object.assign(D, { sb: e.detail.sb, machines: [], projectId: window.Project?.id || null, list: [], current: null, charts: {}, tags: {}, latest: {}, devices: {} });
    $("d-grid").innerHTML = "";
    if (first) {
      const { data } = await D.sb.auth.getUser();
      D.userId = data?.user?.id || null;
    }
    await loadDashboards(window.__plcDashRoute?.dashId);
    D.ready = true;
    if (isVisible()) { applyRouteState(); refreshAll(); }
  });
  window.addEventListener("plc:logout", () => {
    stopRotate();
    if (D.channel && D.sb) D.sb.removeChannel(D.channel);
    Object.values(D.charts).forEach((c) => c.destroy());
    Object.assign(D, { sb: null, ready: false, list: [], current: null, editing: false, draft: null, channel: null, charts: {}, tags: {}, latest: {}, devices: {} });
    $("d-editbar").hidden = true; $("d-edit").hidden = false; $("d-grid").innerHTML = "";
  });
  window.addEventListener("plc:tab", (e) => {
    if (e.detail === "dash") {
      applyRouteState();
      if (D.ready) refreshAll();
    } else {
      stopRotate();
    }
  });
  setInterval(() => { if (isVisible() && D.ready) { refreshData(); renderAges(); } }, 30000);
  window.addEventListener("plc:sim", (e) => { if (isVisible() && D.ready && e.detail.machine) updateGrid(e.detail.machine); });
  setInterval(() => {
    if (!isVisible()) return;
    renderAges();
    for (const w of pageWidgets()) if (D.charts[w.id] && fromWeb(w)) {       // a chart of a test run: one point a second
      const d = D.charts[w.id].data.datasets[0].data, v = rowOf(w.machine).tag_values[w.tag];
      d.push({ x: Date.now(), y: Number(v) });
      while (d.length && d[0].x < Date.now() - D.minutes * 60000) d.shift();
      D.charts[w.id].update("none");
    }
    if (D.kiosk && $("d-kiosk-clock")) $("d-kiosk-clock").textContent = new Date().toLocaleTimeString(I18n.locale, { hour12: false });
  }, 1000);

  function applyRouteState() {
    const r = window.__plcDashRoute || { dashId: null, kiosk: false };
    if (r.dashId && D.list.some((d) => d.id === r.dashId) && D.current?.id !== r.dashId) {
      stopEdit();
      D.current = D.list.find((d) => d.id === r.dashId);
      D.pageId = layoutOf(D.current).pages[0].id;
      renderSelect();
    }
    D.kiosk = !!r.kiosk;
    if (D.kiosk && D.editing) stopEdit();
    $("d-kiosk-bar").hidden = !D.kiosk;
    if (D.kiosk) {
      $("d-kiosk-title").textContent = D.current?.name || $t("แดชบอร์ด");
      const rot = layoutOf(D.current).rotate_sec || 0;
      $("d-kiosk-rot").value = String(rot);
      startRotate(rot);
    } else {
      stopRotate();
    }
    renderPages();
  }

  function startRotate(sec) {
    stopRotate();
    if (!D.kiosk || !sec) return;
    D.rotTimer = setInterval(() => {
      const pages = layoutOf(D.current).pages;
      if (pages.length < 2) return;
      const idx = pages.findIndex((p) => p.id === D.pageId);
      D.pageId = pages[(idx + 1) % pages.length].id;
      renderPages();
      renderGrid();
      refreshData();
    }, sec * 1000);
  }
  function stopRotate() { if (D.rotTimer) { clearInterval(D.rotTimer); D.rotTimer = 0; } }

  // ---------------- DB: dashboards & templates ----------------
  async function loadTemplates() {
    if (!D.sb) return;
    const { data, error } = await D.sb.from("dashboard_templates").select("id, name, category, description, layout, widgets").order("name");
    D.templates = !error && data?.length ? data : L.BUILTIN_TEMPLATES;
  }

  async function loadDashboards(selectId) {
    if (!D.sb) return;
    let res = await D.sb.from("dashboards").select("*").order("sort_order").order("created_at");
    if (res.error) {
      D.list = [];
      msg($t("โหลดแดชบอร์ดไม่ได้: ") + res.error.message);
      renderSelect(); return;
    }
    let rows = res.data || [];
    D.hasV3Cols = rows.length ? ("layout" in rows[0] && "visibility" in rows[0]) : true;
    if (D.hasV3Cols && D.projectId) {
      rows = rows.filter((d) => d.project_id === D.projectId);
    }
    D.list = rows.map((d) => ({ ...d, widgets: L.normalize(d.widgets || [], layoutOf(d).pages[0].id) }));
    if (!D.list.length) {
      const created = await createDashboard($t("แดชบอร์ดของฉัน"), await starterWidgets());
      if (created) D.list = [created];
    }
    const dashKey = window.Project?.key?.("plc-dash") || "plc-dash";
    const pref = selectId || window.__plcDashRoute?.dashId || localStorage.getItem(dashKey) || window.UserPrefs?.get()?.default_dashboard;
    D.current = D.list.find((d) => d.id === pref) || D.list[0] || null;
    D.pageId = layoutOf(D.current).pages[0].id;
    renderSelect();
    renderPages();
  }

  async function createDashboard(name, list, extra = {}) {
    const payload = { name, widgets: L.normalize(list || []), sort_order: D.list.length };
    if (D.hasV3Cols) {
      if (D.projectId) payload.project_id = D.projectId;
      payload.visibility = extra.visibility || "private";
      payload.layout = extra.layout || { cols: 12, pages: [{ id: "p1", name: $t("หน้า 1") }], refresh_sec: 10, rotate_sec: 0 };
    }
    let res = await D.sb.from("dashboards").insert(payload).select().single();
    if (res.error && D.hasV3Cols) {
      D.hasV3Cols = false;
      res = await D.sb.from("dashboards").insert({ name, widgets: payload.widgets, sort_order: D.list.length }).select().single();
    }
    if (res.error || !res.data) { if (res.error) msg($t("สร้างแดชบอร์ดไม่สำเร็จ: ") + res.error.message); return null; }
    return { ...res.data, widgets: L.normalize(res.data.widgets || []) };
  }

  async function starterWidgets() {
    const mid = D.machines[0]?.machine_id;
    if (!mid) return [{ id: newId(), page: "p1", x: 0, y: 0, w: 12, h: 2, type: "text", text: $t("ยังไม่มีบอร์ดในโปรเจกต์") }];
    const tags = await loadTags(mid);
    return L.instantiateTemplate(L.BUILTIN_TEMPLATES[0], mid, tags, newId);
  }

  function renderSelect() {
    const sel = $("d-select");
    sel.innerHTML = D.list.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}${d.visibility === "project" ? $t(" [แชร์]") : ""}</option>`).join("");
    if (D.current) sel.value = D.current.id;
    $("d-edit").disabled = !canEditDash(D.current);
    $("d-kiosk-btn").disabled = !D.current;
  }

  function renderPages() {
    const d = curDash();
    const pages = layoutOf(d).pages;
    if (!pages.some((p) => p.id === D.pageId)) D.pageId = pages[0].id;
    $("d-pages").innerHTML = pages.map((p) =>
      `<button type="button" class="d-page-tab" role="tab" data-page="${esc(p.id)}" aria-selected="${p.id === D.pageId}">${esc(p.name)}${D.editing && pages.length > 1 ? $t`<span class="d-page-del" data-del-page="${esc(p.id)}" title="ลบหน้านี้">×</span>` : ""}</button>`
    ).join("");
    $("d-page-add").hidden = !D.editing;
    if ($("d-kiosk-page")) {
      const idx = pages.findIndex((p) => p.id === D.pageId);
      $("d-kiosk-page").textContent = pages.length > 1 ? `${pages[idx].name} (${idx + 1}/${pages.length})` : "";
    }
  }

  $("d-pages").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-page]");
    if (del && D.editing) {
      e.stopPropagation();
      const pid = del.dataset.delPage;
      const lo = layoutOf(D.draft);
      if (lo.pages.length <= 1) return;
      lo.pages = lo.pages.filter((p) => p.id !== pid);
      D.draft.layout = lo;
      D.draft.widgets = D.draft.widgets.filter((w) => (w.page || "p1") !== pid);
      if (D.pageId === pid) D.pageId = lo.pages[0].id;
      renderPages(); renderGrid(); loadCharts(); return;
    }
    const tab = e.target.closest("[data-page]");
    if (!tab) return;
    D.pageId = tab.dataset.page;
    renderPages(); renderGrid(); refreshData();
  });

  $("d-page-add").addEventListener("click", () => {
    if (!D.editing) return;
    const lo = layoutOf(D.draft);
    if (lo.pages.length >= 8) { toast($t("สร้างได้สูงสุด 8 หน้า"), "info"); return; }
    const id = "p" + (Date.now() % 100000);
    lo.pages.push({ id, name: $t`หน้า ${lo.pages.length + 1}` });
    D.draft.layout = lo;
    D.pageId = id;
    renderPages(); renderGrid();
  });

  $("d-select").addEventListener("change", async () => {
    if (D.editing && !(await DS.confirm({ title: $t("ทิ้งการแก้ไข?"), body: $t("ยังไม่ได้บันทึกการแก้ไขบนหน้านี้"), okText: $t("เปลี่ยนหน้า"), danger: true }))) {
      $("d-select").value = D.current.id; return;
    }
    stopEdit();
    D.current = D.list.find((d) => d.id === $("d-select").value) || null;
    D.pageId = layoutOf(D.current).pages[0].id;
    localStorage.setItem(window.Project?.key?.("plc-dash") || "plc-dash", D.current?.id || "");
    window.UserPrefs?.save({ default_dashboard: D.current?.id || null });
    renderPages(); refreshAll();
  });

  $("d-new").addEventListener("click", async () => {
    const r = await window.DashIo.pick({ sb: D.sb, projectId: D.projectId, machines: D.machines, named: $t("แดชบอร์ด ") + (D.list.length + 1), share: atLeast("engineer") && D.hasV3Cols });
    if (!r) return;
    const created = await createDashboard(r.name.slice(0, 60), place([], r.widgets, "p1"), { visibility: r.shared ? "project" : "private" });
    if (!created) return;
    D.list.push(created);
    D.current = created;
    D.pageId = layoutOf(created).pages[0].id;
    renderSelect(); renderPages();
    await refreshAll();
    startEdit();
  });

  /** new widgets one after another into the free places of a page */
  function place(list, more, page) {
    const out = list.slice();
    for (const w of more) out.push({ ...w, id: newId(), page, ...L.nextSlot(out, page, w.w, w.h) });
    return out;
  }
  $("d-io").addEventListener("click", async () => {
    if (!D.current || (!D.editing && !canEditDash(D.current))) { $("d-new").click(); return; }
    const r = await window.DashIo.pick({ sb: D.sb, projectId: D.projectId, machines: D.machines, have: allWidgets() });
    if (!r?.widgets.length) return;
    if (!D.editing) startEdit();
    D.draft.widgets = place(D.draft.widgets, r.widgets, D.pageId);
    renderGrid();
    await refreshData();
    subscribe();
  });

  // Templates
  $("d-tpl-btn").addEventListener("click", () => {
    $("d-tpl-sel").innerHTML = D.templates.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} ${t.category ? ` (${esc(t.category)})` : ""}</option>`).join("");
    $("d-tpl-machine").innerHTML = D.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("")
      || $t`<option value="">(ยังไม่มีบอร์ด)</option>`;
    const first = D.templates[0];
    $("d-tpl-name").value = first ? first.name : $t("แดชบอร์ด");
    $("d-tplpanel").hidden = false;
  });
  $("d-tpl-sel").addEventListener("change", () => {
    const t = D.templates.find((x) => x.id === $("d-tpl-sel").value);
    if (t) $("d-tpl-name").value = t.name;
  });
  $("d-tplclose").addEventListener("click", () => { $("d-tplpanel").hidden = true; });
  $("d-tpl-create").addEventListener("click", async () => {
    const tpl = D.templates.find((x) => x.id === $("d-tpl-sel").value);
    const mid = $("d-tpl-machine").value;
    const name = $("d-tpl-name").value.trim().slice(0, 60) || tpl?.name || $t("แดชบอร์ดใหม่");
    if (!tpl || !mid) { toast($t("เลือกแม่แบบและบอร์ดก่อน"), "error"); return; }
    const tags = await loadTags(mid);
    const ws = L.instantiateTemplate(tpl, mid, tags, newId);
    const created = await createDashboard(name, ws, { layout: tpl.layout });
    if (!created) return;
    D.list.push(created);
    D.current = created;
    D.pageId = layoutOf(created).pages[0].id;
    $("d-tplpanel").hidden = true;
    renderSelect(); renderPages(); refreshAll();
    toast($t`สร้างแดชบอร์ด "${name}" จากแม่แบบแล้ว`, "ok");
  });

  // Kiosk buttons
  $("d-kiosk-btn").addEventListener("click", () => {
    if (!D.current) return;
    location.hash = `#dash/${encodeURIComponent(D.current.id)}?kiosk`;
  });
  $("d-kiosk-exit").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    location.hash = "#dash";
  });
  $("d-kiosk-fs").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  $("d-kiosk-rot").addEventListener("change", (e) => startRotate(Number(e.target.value) || 0));

  // ---------------- edit mode ----------------
  function startEdit() {
    if (!canEditDash(D.current)) return;
    D.editing = true;
    D.draft = {
      name: D.current.name,
      visibility: D.current.visibility || "private",
      layout: JSON.parse(JSON.stringify(layoutOf(D.current))),
      widgets: L.normalize(JSON.parse(JSON.stringify(D.current.widgets || [])), D.pageId),
    };
    Object.assign(D, { sel: null, undo: [], redo: [], snap: null });
    $("d-name").value = D.draft.name;
    $("d-vis").value = D.draft.visibility;
    $("d-vis").disabled = !atLeast("engineer") || !D.hasV3Cols;
    $("d-rotate").value = String(D.draft.layout.rotate_sec || 0);
    $("d-editbar").hidden = false; $("d-edit").hidden = true; $("d-new").disabled = true; $("d-tpl-btn").disabled = true;
    msg("");
    renderPages(); renderGrid(); loadCharts();
  }
  function stopEdit() {
    D.editing = false; D.draft = null; D.editWidgetId = null; D.sel = null;
    $("d-editbar").hidden = true; $("d-edit").hidden = false; $("d-new").disabled = false; $("d-tpl-btn").disabled = false;
    $("d-addpanel").hidden = true;
    renderPages();
  }
  $("d-edit").addEventListener("click", startEdit);
  $("d-cancel").addEventListener("click", () => { stopEdit(); renderGrid(); refreshData(); });
  $("d-vis").addEventListener("change", (e) => { if (D.draft) D.draft.visibility = e.target.value; });
  $("d-rotate").addEventListener("change", (e) => { if (D.draft) D.draft.layout.rotate_sec = Number(e.target.value) || 0; });

  $("d-save").addEventListener("click", async () => {
    const name = $("d-name").value.trim().slice(0, 60);
    if (!name) { msg($t("กรุณาตั้งชื่อแดชบอร์ด")); return; }
    $("d-save").disabled = true;
    const upd = { name, widgets: D.draft.widgets };
    if (D.hasV3Cols) {
      upd.visibility = atLeast("engineer") ? D.draft.visibility : "private";
      upd.layout = D.draft.layout;
      if (D.projectId && !D.current.project_id) upd.project_id = D.projectId;
    }
    let res = await D.sb.from("dashboards").update(upd).eq("id", D.current.id).select().single();
    if (res.error && D.hasV3Cols) {
      D.hasV3Cols = false;
      res = await D.sb.from("dashboards").update({ name, widgets: D.draft.widgets }).eq("id", D.current.id).select().single();
    }
    $("d-save").disabled = false;
    if (res.error) { msg($t("บันทึกไม่สำเร็จ: ") + res.error.message); return; }
    Object.assign(D.current, res.data, { widgets: L.normalize(res.data.widgets || []) });
    stopEdit();
    renderSelect();
    toast($t("บันทึกแดชบอร์ดแล้ว"), "ok");
    refreshAll();
  });

  $("d-delete").addEventListener("click", async () => {
    if (!(await DS.confirm({ title: $t`ลบแดชบอร์ด "${D.current.name}"?`, body: $t("การลบไม่สามารถกู้คืนได้"), okText: $t("ลบ"), danger: true }))) return;
    const { error } = await D.sb.from("dashboards").delete().eq("id", D.current.id);
    if (error) { msg($t("ลบไม่สำเร็จ: ") + error.message); return; }
    stopEdit();
    await loadDashboards();
    refreshAll();
  });

  // ---------------- Pointer Drag & Resize + Keyboard (Modern Web Guidance) ----------------
  const gridEl = $("d-grid");
  let actState = null;

  function gridMetrics() {
    const r = gridEl.getBoundingClientRect();
    const gap = 10;
    const colW = (r.width - gap * 11) / 12;
    const rowH = 74 + gap;
    return { rect: r, colW: Math.max(20, colW + gap), rowH };
  }

  gridEl.addEventListener("pointerdown", (e) => {
    if (!D.editing || e.button !== 0) return;
    const handle = e.target.closest(".dw-handle");
    const resize = e.target.closest(".dw-resize");
    const card = e.target.closest(".dw");
    const id = card?.dataset.id;
    const w = D.draft.widgets.find((x) => x.id === id);
    if (!w) { select(null); return; }
    select(id);
    const body = !handle && !resize;
    if (body && (e.pointerType === "touch" || e.target.closest("[data-act]"))) return;      // a finger on the card scrolls the page
    e.preventDefault();
    card.focus({ preventScroll: true });
    const targetBtn = handle || resize || card;
    try { targetBtn.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
    const m = gridMetrics();
    const ghost = document.createElement("div");
    ghost.className = "dw-ghost";
    ghost.style.gridColumn = `${w.x + 1} / span ${w.w}`;
    ghost.style.gridRow = `${w.y + 1} / span ${w.h}`;
    gridEl.appendChild(ghost);
    if (!body) card.classList.add("is-dragging");
    if (handle) handle.classList.add("dragging");
    actState = { kind: resize ? "resize" : "move", btn: targetBtn, card, ghost, id, w0: { ...w }, sx: e.clientX, sy: e.clientY, m, cur: { x: w.x, y: w.y, w: w.w, h: w.h } };
  });

  gridEl.addEventListener("pointermove", (e) => {
    if (!actState) return;
    const dx = Math.round((e.clientX - actState.sx) / actState.m.colW);
    const dy = Math.round((e.clientY - actState.sy) / actState.m.rowH);
    const next = actState.kind === "move"
      ? L.clampRect({ ...actState.w0, x: actState.w0.x + dx, y: actState.w0.y + dy })
      : L.clampRect({ ...actState.w0, w: actState.w0.w + dx, h: actState.w0.h + dy });
    actState.cur = next;
    if (next.x !== actState.w0.x || next.y !== actState.w0.y || next.w !== actState.w0.w || next.h !== actState.w0.h) { actState.moved = true; actState.card.classList.add("is-dragging"); }
    actState.ghost.style.gridColumn = `${next.x + 1} / span ${next.w}`;
    actState.ghost.style.gridRow = `${next.y + 1} / span ${next.h}`;
  });

  const endGridAct = () => {
    if (!actState) return;
    const s = actState; actState = null;
    s.ghost.remove();
    s.card.classList.remove("is-dragging");
    s.btn.classList.remove("dragging");
    if (!s.moved) return;                  // a click only selects
    if (s.kind === "move") D.draft.widgets = L.moveWidget(D.draft.widgets, s.id, s.cur.x, s.cur.y);
    else D.draft.widgets = L.resizeWidget(D.draft.widgets, s.id, s.cur.w, s.cur.h);
    renderGrid(); loadCharts();
    announce(s.kind === "move" ? $t("ย้ายตำแหน่ง Widget แล้ว") : $t("ปรับขนาด Widget แล้ว"));
  };
  gridEl.addEventListener("pointerup", endGridAct);
  gridEl.addEventListener("lostpointercapture", endGridAct);

  // ---------------- selection, undo, clipboard (the keys are commands of frame.js) ----------------
  const selected = () => (D.editing && D.sel ? D.draft.widgets.find((w) => w.id === D.sel) : null);
  function select(id) {
    if (D.sel === id) return;
    D.sel = id;
    markSelected();
  }
  function markSelected() {
    for (const el of gridEl.querySelectorAll(".dw")) el.classList.toggle("sel", D.editing && el.dataset.id === D.sel);
    window.dispatchEvent(new Event("dash:change"));
  }
  /** every change of the draft ends in renderGrid: what is different from the last time is one step for undo */
  function note() {
    const now = JSON.stringify([D.draft.widgets, D.draft.layout]);
    if (D.snap !== null && now !== D.snap) { D.undo.push(D.snap); if (D.undo.length > 60) D.undo.shift(); D.redo = []; }
    D.snap = now;
  }
  function stepTo(from, to) {
    if (!D.editing || !from.length) return;
    to.push(D.snap);
    D.snap = from.pop();
    [D.draft.widgets, D.draft.layout] = JSON.parse(D.snap);
    renderPages(); renderGrid(); refreshData(); focusSelected();
  }
  const focusSelected = () => gridEl.querySelector(".dw.sel")?.focus({ preventScroll: true });
  function put(list, id) {
    D.draft.widgets = L.packAllPages(list, L.COLS, id);
    D.sel = id; renderGrid(); refreshData(); focusSelected();
  }
  window.DashEdit = {
    get editing() { return D.editing; },
    canEdit: (what) => ({ undo: D.undo.length, redo: D.redo.length, remove: selected(), copy: selected(), paste: D.clip })[what],
    undo: () => stepTo(D.undo, D.redo), redo: () => stepTo(D.redo, D.undo),
    copy() { const w = selected(); if (w) D.clip = JSON.parse(JSON.stringify(w)); },
    paste(w = D.clip) { if (!w || !D.editing) return; const c = { ...JSON.parse(JSON.stringify(w)), id: newId(), page: D.pageId }; put([...D.draft.widgets, { ...c, ...L.nextSlot(D.draft.widgets, D.pageId, c.w, c.h) }], c.id); },
    duplicate() { this.paste(selected()); },
    cut() { this.copy(); this.removeSelected(); },
    removeSelected() { const w = selected(); if (!w) return; D.draft.widgets = D.draft.widgets.filter((x) => x.id !== w.id); D.sel = null; renderGrid(); loadCharts(); announce($t("ลบแล้ว")); },
  };
  gridEl.addEventListener("focusin", (e) => { const id = D.editing && e.target.closest(".dw")?.dataset.id; if (id) select(id); });

  // arrows move the selected widget, Shift + arrows change its size, Enter opens its settings, Escape lets it go
  gridEl.addEventListener("keydown", (e) => {
    const w = selected(), id = w?.id;
    if (!w || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea")) return;
    if (e.key === "Escape") { e.preventDefault(); select(null); document.activeElement.blur(); return; }
    if (e.key === "Enter" && !e.target.closest("button")) { e.preventDefault(); openAdd(w); return; }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const dy = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (e.shiftKey) {
      D.draft.widgets = L.resizeWidget(D.draft.widgets, id, w.w + dx, w.h + dy);
      announce($t("ปรับขนาด Widget"));
    } else {
      D.draft.widgets = L.moveWidget(D.draft.widgets, id, w.x + dx, w.y + dy);
      announce($t("ย้ายตำแหน่ง Widget"));
    }
    renderGrid(); loadCharts();
    focusSelected();
  });

  // Toolbar actions + control widget commands
  gridEl.addEventListener("click", async (e) => {
    if (e.target.closest("[data-pick]")) { $("d-io").click(); return; }
    const actBtn = e.target.closest("[data-act]");
    if (actBtn && D.editing) {
      const id = actBtn.closest(".dw")?.dataset.id;
      const w = D.draft.widgets.find((x) => x.id === id);
      if (!w) return;
      const act = actBtn.dataset.act;
      if (act === "left") D.draft.widgets = L.moveWidget(D.draft.widgets, id, w.x - 1, w.y);
      if (act === "right") D.draft.widgets = L.moveWidget(D.draft.widgets, id, w.x + 1, w.y);
      if (act === "wider") D.draft.widgets = L.resizeWidget(D.draft.widgets, id, w.w >= 12 ? 3 : w.w + 3, w.h);
      if (act === "edit") { openAdd(w); return; }
      if (act === "remove") D.draft.widgets = D.draft.widgets.filter((x) => x.id !== id);
      renderGrid(); loadCharts(); return;
    }
    if (D.editing) return;                 // while the page is edited its buttons switch nothing
    const plcCmd = e.target.closest("[data-dcmd]");
    const plcOut = e.target.closest("[data-plc-out]");
    if (plcOut) {
      const { error } = await D.sb.rpc("request_command", { p_machine_id: plcOut.dataset.mid, p_kind: "output", p_tag_key: plcOut.dataset.plcOut, p_value: Number(plcOut.dataset.on) });
      if (error) toast($t("ส่งคำสั่งไม่สำเร็จ: ") + error.message, "error", 6000);
      return;
    }
    const allow = e.target.closest("[data-allow]");
    if (allow) {
      if (!(await DS.confirm({ title: $t("อนุญาตให้ควบคุมบอร์ดจากเว็บ?"), body: $t("หลังจากนี้กดปุ่มแล้วสั่งทันที"), okText: $t("อนุญาต") }))) return;
      const { error } = await D.sb.rpc("set_machine_control", { p_machine_id: allow.dataset.allow, p_enabled: true });
      if (error) { toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 6000); return; }
      const m = D.machines.find((x) => x.machine_id === allow.dataset.allow);
      if (m) m.cmd_enabled = true;
      updateGrid();
      return;
    }
    if (plcCmd) { await runPlcCommand(plcCmd.dataset.mid, plcCmd.dataset.dcmd); return; }
    const nodeCmd = e.target.closest("[data-node-dev]");
    if (nodeCmd && nodeCmd.dataset.nodeKey in (window.Sim?.over?.(nodeCmd.dataset.mid) || {})) { window.Sim.set(nodeCmd.dataset.nodeKey, nodeCmd.dataset.nodeOn === "1"); return; }
    if (nodeCmd) { await runNodeCommand(nodeCmd.dataset.nodeDev, nodeCmd.dataset.nodeKey, nodeCmd.dataset.nodeOn === "1"); }
  });

  // Safe command execution through existing 4-layer RPCs (Rule 1 & Rule 1b)
  async function runPlcCommand(mid, kind) {
    if (!atLeast("operator")) { toast($t("สั่งงานได้เฉพาะ Operator ขึ้นไป"), "error"); return; }
    const m = D.machines.find((x) => x.machine_id === mid);
    if (!m?.cmd_enabled) { toast($t("บอร์ดนี้ยังไม่เปิดการควบคุมจากเว็บ"), "error"); return; }
    const label = { start: $t("เริ่มทำงาน"), stop: $t("หยุดทำงาน"), reset: $t("รีเซ็ต Alarm") }[kind] || kind;
    const { error } = await D.sb.rpc("request_command", { p_machine_id: mid, p_kind: kind, p_tag_key: null, p_value: null });
    if (error) toast($t("ส่งคำสั่งไม่สำเร็จ: ") + error.message, "error", 6000);
    else toast($t`ส่งคำสั่ง "${label}" ให้ ${mid} แล้ว`, "ok");
  }

  /** while someone who may switch looks at a switch, the board talks to the cloud more often (as on the control page) */
  /** the board of a switch: the one it was made for, else the board of the project (a switch may be there before the board) */
  const boardOf = (w) => { const l = D.devices[w.machine] || []; return l.find((x) => x.gateway_id === w.device) || l[0]; };
  function keepLive(force) {
    if (D.kiosk || !atLeast("operator") || (!force && Date.now() - D.liveAt < LIVE_MS)) return;
    const ids = [...new Set(pageWidgets().filter((w) => w.type === "switch").map((w) => boardOf(w)?.gateway_id).filter(Boolean))];
    if (!ids.length) return;
    D.liveAt = Date.now();
    for (const id of ids) D.sb.rpc("node_live", { p_device_id: id }).then(() => {}, () => {});
  }
  async function runNodeCommand(devId, key, on) {
    if (!atLeast("operator")) { toast($t("สั่งงานได้เฉพาะ Operator ขึ้นไป"), "error"); return; }
    const error = await OutCmd.press(D.sb, devId, key, on);
    if (error) { toast($t("สั่งงานไม่สำเร็จ: ") + error.message, "error", 6000); return; }
    const d = Object.values(D.devices).flat().find((x) => x.gateway_id === devId);
    if (d) d.node_out = { ...d.node_out, [key]: on };
    updateSwitches();
    confirmPress();
  }
  /** the record comes over realtime; asked for as well while a press waits, should that connection be down */
  function confirmPress() {
    clearTimeout(D.confirm);
    if (!OutCmd.waiting()) return;
    D.confirm = setTimeout(async () => {
      for (const [mid, l] of Object.entries(D.devices)) {
        if (!l.some((x) => OutCmd.waiting(x.gateway_id))) continue;
        const { data } = await D.sb.from("telemetry").select("*").eq("machine_id", mid).order("recorded_at", { ascending: false }).limit(1);
        const row = data?.[0];
        if (row && (!D.source || row.source === D.source) && !(row.recorded_at < D.latest[mid]?.recorded_at)) D.latest[mid] = row;
      }
      if (isVisible()) updateSwitches();
      confirmPress();
    }, 1000);
  }
  /** someone else switched: the record differs from the wish this page knows, so the wish is read again (at most every 3 s) */
  async function wishes(mid) {
    const row = D.latest[mid]?.tag_values || {}, l = D.devices[mid] || [];
    if (OutCmd.waiting() || Date.now() - (D.wishAt || 0) < 3000 || !l.some((d) => Object.entries(d.node_out || {}).some(([k, v]) => k in row && (row[k] === true || row[k] === 1) !== !!v))) return;
    D.wishAt = Date.now();
    const { data } = await D.sb.from("gateways").select("gateway_id, node_out, last_seen_at").eq("machine_id", mid).eq("kind", "direct");
    for (const d of data || []) Object.assign(l.find((x) => x.gateway_id === d.gateway_id) || {}, d);
    updateSwitches();
  }
  const updateSwitches = () => pageWidgets().filter((w) => w.type === "switch" || w.cmd_kind === "node_out").forEach(redraw);
  window.addEventListener("plc:out", () => { if (isVisible() && D.ready && !D.editing) updateSwitches(); });

  // ---------------- Add / Edit Widget panel ----------------
  const addForm = $("d-addform");
  async function openAdd(existing = null) {
    D.editWidgetId = existing ? existing.id : null;
    $("d-add-h").textContent = existing ? $t("แก้ไข Widget") : $t("เพิ่ม Widget");
    $("d-add-submit").textContent = existing ? $t("บันทึกการแก้ไข") : $t("เพิ่มลงหน้า");
    addForm.machine.innerHTML = D.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    if (existing) {
      addForm.type.value = existing.type;                    // "switch" is no choice of the form: title and size only
      if (existing.machine) addForm.machine.value = existing.machine;
      addForm.title.value = existing.title || "";
      addForm.w.value = existing.w || 4;
      addForm.h.value = existing.h || 3;
      addForm.min.value = existing.min ?? "";
      addForm.max.value = existing.max ?? "";
      addForm.decimals.value = existing.decimals ?? "";
      addForm.unit.value = existing.unit || "";
      addForm.text.value = existing.text || "";
      addForm.img_url.value = existing.img_url || "";
      addForm.metric.value = existing.metric || "oee";
      addForm.cmd_kind.value = existing.cmd_kind || "machine";
    } else {
      const cur = allWidgets().find((w) => w.machine)?.machine;
      if (cur) addForm.machine.value = cur;
      addForm.title.value = ""; addForm.text.value = ""; addForm.img_url.value = "";
      addForm.min.value = ""; addForm.max.value = ""; addForm.decimals.value = ""; addForm.unit.value = "";
      addForm.w.value = 4; addForm.h.value = 3;
    }
    $("d-addpanel").hidden = false;
    await syncAddForm(existing);
    addForm.type.focus();
  }

  async function syncAddForm(existing) {
    const type = addForm.type.value;
    addForm.querySelectorAll("[data-for]").forEach((el) => { el.hidden = !el.dataset.for.split(" ").includes(type); });
    if (type === "tag") {
      const tags = (await loadTags(addForm.machine.value)).filter((t) => t.enabled);
      addForm.tag.innerHTML = tags.length
        ? tags.map((t) => `<option value="${esc(t.tag_key)}">${t.device ? `${esc(t.device)} — ` : ""}${esc(t.name_th)} (${esc(t.tag_key)})</option>`).join("")
        : $t`<option value="">(ยังไม่มีแท็ก)</option>`;
      if (existing?.tag) addForm.tag.value = existing.tag;
      if (existing?.view) addForm.view.value = existing.view;
      else syncView();
    }
  }
  function syncView() {
    const t = (D.tags[addForm.machine.value] || []).find((x) => x.tag_key === addForm.tag.value);
    if (t) addForm.view.value = t.display === "hidden" ? (t.data_type === "bool" ? "lamp" : "number") : t.display;
  }
  $("d-add").addEventListener("click", () => openAdd(null));
  $("d-addclose").addEventListener("click", () => { $("d-addpanel").hidden = true; D.editWidgetId = null; });
  addForm.type.addEventListener("change", () => syncAddForm());
  addForm.machine.addEventListener("change", () => syncAddForm());
  addForm.tag.addEventListener("change", syncView);

  addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = addForm, type = f.type.value;
    const wCols = Math.max(L.MIN_W, Math.min(L.COLS, Number(f.w.value) || 4));
    const hRows = Math.max(L.MIN_H, Math.min(L.MAX_H, Number(f.h.value) || 3));
    const base = D.editWidgetId ? D.draft.widgets.find((x) => x.id === D.editWidgetId) : null;
    const slot = base ? { x: base.x, y: base.y, w: wCols, h: hRows } : L.nextSlot(D.draft.widgets, D.pageId, wCols, hRows);
    if (base?.type === "switch") {
      Object.assign(base, slot, { title: f.title.value.trim().slice(0, 60) || base.title });
      D.draft.widgets = L.packAllPages(D.draft.widgets, L.COLS, base.id);
      $("d-addpanel").hidden = true; D.editWidgetId = null;
      renderGrid(); await refreshData(); return;
    }
    const w = { id: base ? base.id : newId(), page: base ? base.page : D.pageId, ...slot, type };
    if (f.title.value.trim()) w.title = f.title.value.trim().slice(0, 60);
    if (type !== "text") w.machine = f.machine.value;
    if (type === "tag") {
      if (!f.tag.value) { msg($t("เลือกแท็กก่อน")); return; }
      w.tag = f.tag.value; w.view = f.view.value;
      if (f.min.value !== "") w.min = Number(f.min.value);
      if (f.max.value !== "") w.max = Number(f.max.value);
      if (f.decimals.value !== "") w.decimals = Number(f.decimals.value);
      if (f.unit.value.trim()) w.unit = f.unit.value.trim();
    }
    if (type === "kpi") w.metric = f.metric.value;
    if (type === "control") w.cmd_kind = f.cmd_kind.value;
    if (type === "text") {
      const img = f.img_url.value.trim();
      if (img && !/^https:\/\//i.test(img)) { msg($t("ลิงก์รูปภาพต้องขึ้นต้นด้วย https://")); return; }
      if (!f.text.value.trim() && !img) { msg($t("ใส่ข้อความหรือลิงก์รูปภาพ")); return; }
      if (f.text.value.trim()) w.text = f.text.value.trim().slice(0, 200);
      if (img) w.img_url = img;
    }
    if (base) {
      D.draft.widgets = L.packAllPages(D.draft.widgets.map((x) => (x.id === base.id ? w : x)), L.COLS, w.id);
    } else {
      D.draft.widgets = L.packAllPages([...D.draft.widgets, w], L.COLS, w.id);
    }
    $("d-addpanel").hidden = true;
    D.editWidgetId = null;
    msg($t`${base ? $t("อัปเดต") : $t("เพิ่ม")} ${TYPE_TH[type]} แล้ว (กด บันทึก เพื่อเก็บ)`, true);
    renderGrid();
    await refreshData();
  });

  // ---------------- data loading ----------------
  async function loadTags(mid, force) {
    if (!mid) return [];
    if (!D.tags[mid] || force) {
      const { data } = await D.sb.from("plc_tags").select("*").eq("machine_id", mid).order("sort_order").order("id");
      D.tags[mid] = data || [];
    }
    return D.tags[mid];
  }

  async function refreshAll() {
    D.tags = {};
    renderGrid();
    await refreshData();
    subscribe();
  }

  async function refreshData() {
    const list = pageWidgets();
    const mids = [...new Set(list.map((w) => w.machine).filter(Boolean))];
    const src = D.source || null;
    await Promise.all(mids.map(async (mid) => {
      const uses = (t) => list.some((w) => w.machine === mid && w.type === t);
      const jobs = [loadTags(mid), (async () => {
        let q = D.sb.from("telemetry").select("*").eq("machine_id", mid).order("recorded_at", { ascending: false }).limit(uses("status") ? 24 : 1);
        if (src) q = q.eq("source", src);
        const { data } = await q;
        D.latest[mid] = data?.[0] || null;
        if (uses("status")) D.history[mid] = (data || []).slice().reverse();
      })()];
      if (uses("kpi")) jobs.push(D.sb.rpc("dashboard_summary", { p_machine_id: mid, p_minutes: D.minutes, p_source: src }).then(({ data }) => { D.summary[mid] = data || null; }));
      if (uses("events")) jobs.push(D.sb.from("anomalies").select("*").eq("machine_id", mid).order("detected_at", { ascending: false }).limit(6).then(({ data }) => { D.events[mid] = data || []; }));
      if (uses("control") || uses("switch")) jobs.push(D.sb.from("gateways").select("gateway_id, machine_id, kind, node_config, node_out, last_seen_at").eq("machine_id", mid).eq("kind", "direct").then(({ data }) => { D.devices[mid] = data || []; }));
      await Promise.all(jobs);
    }));
    updateGrid();
    loadCharts();
    keepLive();
  }

  function subscribe() {
    if (D.channel) { D.sb.removeChannel(D.channel); D.channel = null; }
    const mids = [...new Set(allWidgets().map((w) => w.machine).filter(Boolean))];
    if (!mids.length) return;
    let ch = D.sb.channel("dash-" + (D.current?.id || "x"));
    mids.forEach((mid) => {
      ch = ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "telemetry", filter: `machine_id=eq.${mid}` }, (p) => {
        const row = p.new;
        if (D.source && row.source !== D.source) return;
        if (D.latest[mid] && row.recorded_at < D.latest[mid].recorded_at) return;
        D.latest[mid] = row;
        if (D.history[mid]) { D.history[mid].push(row); if (D.history[mid].length > 24) D.history[mid].shift(); }
        if (isVisible()) { updateGrid(mid); pushChartPoints(mid); wishes(mid); }
      });
    });
    D.channel = ch.subscribe();
  }

  // ---------------- render ----------------
  function renderGrid() {
    Object.values(D.charts).forEach((c) => c.destroy());
    D.charts = {};
    if (D.editing) note();
    const list = pageWidgets();
    gridEl.classList.toggle("editing", D.editing);
    if (!D.current) { gridEl.innerHTML = $t`<div class="ds-empty" style="grid-column:1/-1">ยังไม่มีแดชบอร์ด</div>`; return; }
    if (!list.length) {
      gridEl.innerHTML = $t`<div class="ds-empty" style="grid-column:1/-1">${canEditDash(D.current) ? $t`<button class="ds-btn primary" type="button" data-pick>เลือก I/O</button>` : $t("หน้านี้ว่าง")}</div>`;
      return;
    }
    gridEl.innerHTML = list.map((w) => `<div class="dw card dt-${esc(w.type)}" data-id="${esc(w.id)}"${D.editing ? ' tabindex="0"' : ""} style="grid-column:${w.x + 1} / span ${w.w};grid-row:${w.y + 1} / span ${w.h}">
      ${D.editing ? $t`<div class="dw-tools" role="toolbar" aria-label="จัดการ Widget">
        <button type="button" class="icon-btn dw-handle" aria-label="ย้าย ${esc(w.title || TYPE_TH[w.type])} ใช้ลูกศรย้าย หรือ Shift+ลูกศรปรับขนาด">⋮⋮</button>
        <button type="button" class="icon-btn" data-act="left" aria-label="เลื่อนซ้าย">◀</button>
        <button type="button" class="icon-btn" data-act="right" aria-label="เลื่อนขวา">▶</button>
        <button type="button" class="icon-btn" data-act="wider" title="เปลี่ยนความกว้าง"${w.w < 3 ? " hidden" : ""}>${w.w}×${w.h}</button>
        <button type="button" class="icon-btn" data-act="edit" aria-label="ตั้งค่า Widget">⚙</button>
        <button type="button" class="icon-btn danger" data-act="remove" aria-label="ลบ Widget">✕</button>
      </div>` : ""}
      <div class="dw-body">${inner(w)}</div>
      ${D.editing ? $t`<button type="button" class="dw-resize" aria-label="ปรับขนาด ${esc(w.title || TYPE_TH[w.type])}">◢</button>` : ""}
    </div>`).join("");
    markSelected();
  }

  function updateGrid(mid) {
    if (!gridEl.querySelector(".dw") && pageWidgets().length) renderGrid();
    pageWidgets().forEach((w) => {
      if (mid && w.machine !== mid) return;
      const el = gridEl.querySelector(`.dw[data-id="${CSS.escape(w.id)}"] .dw-body`);
      if (!el) return;
      if (w.type === "tag" && CHART_VIEWS.has(w.view) && el.querySelector("canvas")) {
        const t = mergedTag(w);
        if (t) W.updateChartHead(el, t, valueOf(w, t));
        return;
      }
      redraw(w);
    });
  }
  /** one widget; left alone when nothing changed or while one of its buttons is held down */
  function redraw(w) {
    const el = gridEl.querySelector(`.dw[data-id="${CSS.escape(w.id)}"] .dw-body`);
    if (el) OutCmd.guard(el, () => {
      const html = inner(w), f = el.contains(document.activeElement) ? [...el.querySelectorAll("button")].indexOf(document.activeElement) : -1;
      if (el._html === html) return;
      el.innerHTML = el._html = html;
      if (f >= 0) el.querySelectorAll("button")[f]?.focus();
    });
  }

  const machineName = (mid) => D.machines.find((m) => m.machine_id === mid)?.machine_name || mid;
  const tagOf = (w) => (D.tags[w.machine] || []).find((t) => t.tag_key === w.tag);
  const mergedTag = (w) => {
    const live = rowOf(w.machine)?.tag_values?.[w.tag];
    // the board sends the value already, its tag is not in the list yet: shown as it comes
    const t = tagOf(w) || (w.type === "tag" && w.title && (live !== undefined || w.bool !== undefined || w.unit) ? { tag_key: w.tag, name_th: w.title, unit: "", data_type: w.bool ? "bool" : "float32", decimals: 1, display: w.view } : null);
    if (!t) return null;
    return { ...t, min_value: w.min ?? t.min_value, max_value: w.max ?? t.max_value, decimals: w.decimals ?? t.decimals, unit: w.unit || t.unit };
  };
  /** last record of a machine; a test run of the diagram (sim.js) stands in for the parts that are not there */
  const rowOf = (mid) => {
    const row = D.latest[mid], web = window.Sim?.over?.(mid);
    return web ? { ...(row || {}), tag_values: { ...(row?.tag_values || {}), ...web } } : row;
  };
  const fromWeb = (w) => w.tag in (window.Sim?.over?.(w.machine) || {});
  const valueOf = (w, t) => W.valuesOf(rowOf(w.machine), D.tags[w.machine] || [])[t.tag_key];

  function inner(w) {
    if (w.type === "text") {
      return `${w.title ? `<div class="w-head"><span>${esc(w.title)}</span></div>` : ""}
        ${w.text ? `<h2 class="dw-text">${esc(w.text)}</h2>` : ""}
        ${w.img_url && /^https:\/\//i.test(w.img_url) ? `<img class="dw-img" src="${esc(w.img_url)}" alt="${esc(w.title || $t("ภาพประกอบ"))}" loading="lazy">` : ""}`;
    }
    const web_ = fromWeb(w) ? `<b class="dw-web">WEB</b>` : "", many = D.machines.length > 1;       // one project = one board: its name says nothing here
    const sub = many || web_ ? `<div class="dw-machine muted small">${many ? `${esc(w.machine)} · ${esc(machineName(w.machine))} ` : ""}${web_}</div>` : "";
    if (w.type === "tag") {
      const t = mergedTag(w);
      if (!D.tags[w.machine]) return $t`<p class="muted small">กำลังโหลด…</p>`;
      if (!t) return $t`<p class="muted small">ไม่พบแท็ก "${esc(w.tag)}"</p>`;
      return W.tagInner(t, valueOf(w, t), w.view, w.title, w.id) + sub;
    }
    if (w.type === "switch") {
      const m = D.machines.find((x) => x.machine_id === w.machine), plc = !!m && m.protocol !== "direct", d = plc ? null : boardOf(w);
      const part = (d?.node_config?.parts || []).find((p) => (p.keys || []).includes(w.tag)), tag = plc ? (D.tags[w.machine] || []).find((t) => t.tag_key === w.tag) : null;
      const remote = plc ? !!tag?.writable : part?.mode === "remote" && OUT_TYPES.has(part.type);
      const web = fromWeb(w), cur = rowOf(w.machine)?.tag_values?.[w.tag], on = cur === true || cur === 1;
      const v = web || plc || !d ? { known: cur !== undefined, on, pressed: on, wait: false, late: false } : OutCmd.view(d.gateway_id, w.tag, cur, d.node_out?.[w.tag] === true);
      // the list of boards is loaded every 30 s only: a record that came in since then says the board is online, too
      const last = D.latest[w.machine], seen = Math.max(Date.parse(last?.received_at || last?.recorded_at) || 0, plc ? 0 : Date.parse(d?.last_seen_at) || 0), online = Date.now() - seen < ONLINE_MS;
      const locked = remote && !m?.cmd_enabled;
      const why = web ? "" : !plc && !d ? $t("ยังไม่ได้ติดตั้งบอร์ด") : !remote ? $t("ขานี้ไม่ได้ตั้งให้สั่งจากเว็บ") : D.kiosk ? $t("ปิดการสั่งงานในโหมดจอใหญ่") : !atLeast("operator") ? $t("เฉพาะ Operator ขึ้นไป") : locked ? $t("ยังไม่อนุญาตการควบคุม") : !online ? $t("บอร์ดออฟไลน์") : "";
      const to = (v) => (plc && !web ? `data-plc-out="${esc(w.tag)}" data-on="${v ? 1 : 0}"` : `data-node-dev="${esc(d?.gateway_id || "")}" data-node-key="${esc(w.tag)}" data-node-on="${v ? 1 : 0}"`);
      const btn = (to_, text) => `<button class="ds-btn sm" type="button" data-mid="${esc(w.machine)}" ${to(to_)} aria-pressed="${(v.known || v.wait) && v.pressed === to_}"${why ? ` disabled title="${esc(why)}"` : ""}>${text}</button>`;
      const allow = why && locked && !D.kiosk && atLeast("engineer") ? $t`<button class="ds-btn sm primary" type="button" data-allow="${esc(w.machine)}">อนุญาตการควบคุม</button>` : "";
      return `<div class="w-head"><span>${esc(w.title || w.tag)}</span></div>
        <div class="dw-switch"><span class="lamp ${v.on ? "on" : "off"} ${v.wait && !why ? "wait" : ""}" aria-hidden="true"></span><strong>${!v.known && !v.wait ? "-" : (v.wait && !why ? v.pressed : v.on) ? "ON" : "OFF"}</strong>${why || !v.wait ? "" : `<em>${v.late ? $t("บอร์ดยังไม่ตอบ") : $t("กำลังสั่ง…")}</em>`}<span class="bd-zoom" role="group" aria-label="${esc(w.title || w.tag)}">${btn(true, $t("เปิด"))}${btn(false, $t("ปิด"))}</span></div>
        ${allow || (why ? `<span class="ds-hint">${esc(why)}</span>` : "")}${sub}`;
    }
    if (w.type === "kpi") {
      const k = KPI[w.metric] || KPI.oee;
      const s = D.summary[w.machine];
      const v = s ? k.get(s) : undefined;
      return `<div class="w-head"><span>${esc(w.title || k.label)}</span></div>
        <div class="w-val">${fmt(v, k.d)} <small>${esc(k.unit)}</small></div>${sub}`;
    }
    if (w.type === "status") {
      const row = D.latest[w.machine];
      const st = row ? W.STATUS[row.machine_status] || W.STATUS[0] : null;
      const hist = D.history[w.machine] || [];
      const tl = hist.length ? $t`<div class="dw-timeline" title="แถบเวลาสถานะล่าสุด ${hist.length} จุด">${hist.map((r) =>
        `<span class="dw-tl-seg dw-tl-${r.machine_status ?? 0}" style="flex:1"></span>`).join("")}</div>` : "";
      return $t`<div class="w-head"><span>${esc(w.title || $t("สถานะบอร์ด"))}</span></div>
        <div class="status-badge ${st ? st.cls : "st-none"}"><span class="ico" aria-hidden="true">${st ? st.ico : "–"}</span><span>${st ? st.text : $t("ไม่มีข้อมูล")}</span></div>
        ${row?.alarm_code ? `<div class="alarm-line">⚠ Alarm ${esc(row.alarm_code)}</div>` : ""}
        ${tl}
        <div class="muted small">ล่าสุด <span class="dw-age" data-ts="${esc(row?.recorded_at || "")}">-</span></div>${sub}`;
    }
    if (w.type === "events") {
      const ev = D.events[w.machine] || [];
      return `<div class="w-head"><span>${esc(w.title || $t("Alarm ล่าสุด"))}</span></div>
        ${ev.length ? `<ul class="dw-events">${ev.map((a) => `<li>
          <span class="sev ${esc(a.severity)}">${a.severity === "CRITICAL" ? $t("⚠ วิกฤต") : $t("△ เฝ้าระวัง")}</span>
          <span class="muted small">${esc(new Date(a.detected_at).toLocaleTimeString(I18n.locale, { hour12: false }))}${a.resolved ? $t(" · ปิดแล้ว") : ""}</span>
          <div>${esc(a.summary)}</div></li>`).join("")}</ul>` : $t`<p class="muted small">ไม่มี Alarm</p>`}${sub}`;
    }
    if (w.type === "control") {
      const m = D.machines.find((x) => x.machine_id === w.machine);
      const allowed = atLeast("operator") && !!m?.cmd_enabled && !D.kiosk;
      const why = D.kiosk ? $t("ปิดการสั่งงานในโหมดจอใหญ่") : !atLeast("operator") ? $t("เฉพาะ Operator ขึ้นไป") : !m?.cmd_enabled ? $t("บอร์ดยังไม่เปิดควบคุมจากเว็บ") : "";
      if (w.cmd_kind === "node_out") {
        const devs = D.devices[w.machine] || [];
        const outs = devs.flatMap((d) => (d.node_config?.parts || [])
          .filter((p) => p.mode === "remote" && OUT_TYPES.has(p.type))
          .map((p) => ({ dev: d.gateway_id, key: (p.keys || [])[0], want: OutCmd.view(d.gateway_id, (p.keys || [])[0], D.latest[w.machine]?.tag_values?.[(p.keys || [])[0]], !!d.node_out?.[(p.keys || [])[0]]).pressed })).filter((x) => x.key));
        return `<div class="w-head"><span>${esc(w.title || $t("สั่งงาน ESP32"))}</span></div>
          ${outs.length ? `<div class="dw-ctl">${outs.map((o) =>
            `<button class="ds-btn sm" type="button" data-node-dev="${esc(o.dev)}" data-node-key="${esc(o.key)}" data-node-on="${o.want ? "0" : "1"}" ${allowed ? "" : `disabled title="${esc(why)}"`}>${esc(o.key)}: ${o.want ? $t("ปิด") : $t("เปิด")}</button>`
          ).join("")}</div>` : $t`<p class="muted small">ไม่มีเอาต์พุตโหมดสั่งจากเว็บ</p>`}
          ${why ? `<span class="ds-hint">${esc(why)}</span>` : ""}${sub}`;
      }
      return $t`<div class="w-head"><span>${esc(w.title || $t("สั่งงานบอร์ด"))}</span></div>
        <div class="dw-ctl">
          <button class="ds-btn sm" type="button" data-mid="${esc(w.machine)}" data-dcmd="start" ${allowed ? "" : `disabled title="${esc(why)}"`}>▶ เดิน</button>
          <button class="ds-btn sm" type="button" data-mid="${esc(w.machine)}" data-dcmd="stop" ${allowed ? "" : `disabled title="${esc(why)}"`}>■ หยุด</button>
          <button class="ds-btn sm" type="button" data-mid="${esc(w.machine)}" data-dcmd="reset" ${allowed ? "" : `disabled title="${esc(why)}"`}>↺ รีเซ็ต</button>
        </div>
        ${why ? `<span class="ds-hint">${esc(why)}</span>` : ""}${sub}`;
    }
    return "";
  }

  function renderAges() {
    document.querySelectorAll("#d-grid .dw-age").forEach((el) => {
      if (!el.dataset.ts) { el.textContent = "-"; return; }
      const s = Math.max(0, Math.round((Date.now() - Date.parse(el.dataset.ts)) / 1000));
      el.textContent = s < 60 ? $t`${s} วิ` : s < 3600 ? $t`${Math.floor(s / 60)} นาที` : new Date(el.dataset.ts).toLocaleTimeString(I18n.locale, { hour12: false });
      el.classList.toggle("stale", s > 15);
    });
  }

  // ---------------- charts ----------------
  async function loadCharts() {
    const list = pageWidgets().filter((w) => w.type === "tag" && CHART_VIEWS.has(w.view));
    await Promise.all(list.map(async (w) => {
      const t = mergedTag(w);
      const canvas = gridEl.querySelector(`canvas[data-chart="${CSS.escape(w.id)}"]`);
      if (!t || !canvas) return;
      if (!D.charts[w.id] || D.charts[w.id].canvas !== canvas) {
        D.charts[w.id]?.destroy();
        D.charts[w.id] = W.lineChart(canvas, t.decimals, t.unit, w.view);
      }
      const { data, error } = await D.sb.rpc("tag_series", {
        p_machine_id: w.machine, p_tag_key: w.tag, p_minutes: D.minutes, p_source: D.source || null,
      });
      const ch = D.charts[w.id];
      if (error || !ch) return;
      ch.data.datasets[0].data = W.breakGaps((data || []).map((r) => ({ x: new Date(r.bucket).getTime(), y: Number(r.value) })));
      ch.update("none");
    }));
  }

  function pushChartPoints(mid) {
    const row = D.latest[mid];
    if (!row) return;
    const x = new Date(row.recorded_at).getTime();
    const cutoff = Date.now() - D.minutes * 60000;
    pageWidgets().filter((w) => w.machine === mid && w.type === "tag" && CHART_VIEWS.has(w.view)).forEach((w) => {
      const ch = D.charts[w.id], t = mergedTag(w);
      if (!ch || !t) return;
      const v = valueOf(w, t);
      if (v === undefined) return;
      const d = ch.data.datasets[0].data;
      if (d.length && d[d.length - 1].x >= x) return;
      d.push({ x, y: v });
      while (d.length && d[0].x < cutoff) d.shift();
      ch.update("none");
    });
  }
})();
