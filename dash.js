/* "แดชบอร์ดของฉัน": each user builds their own dashboards (table dashboards, owner-only RLS).
 * A dashboard = { id, name, widgets: [{ id, type, machine, tag, view, metric, text, title, size }] }
 *   type tag    : value of one PLC tag (number / gauge / lamp / chart)
 *   type kpi    : OEE, A, P, Q, good, ng, energy, cost, co2 (RPC dashboard_summary)
 *   type status : machine status + data age      type events : latest 5 events      type text : heading
 * Widgets may come from different machines. Time window and data source follow the top filter bar.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const { esc, fmt } = W;

  const KPI = {
    oee: { label: "OEE", get: (s) => s.oee?.oee_pct, unit: "%", d: 1 },
    availability: { label: "Availability", get: (s) => s.oee?.availability_pct, unit: "%", d: 1 },
    performance: { label: "Performance", get: (s) => s.oee?.performance_pct, unit: "%", d: 1 },
    quality: { label: "Quality", get: (s) => s.oee?.quality_pct, unit: "%", d: 1 },
    good: { label: "ชิ้นดี", get: (s) => s.oee?.good, unit: "ชิ้น", d: 0 },
    ng: { label: "ชิ้นเสีย", get: (s) => s.oee?.ng, unit: "ชิ้น", d: 0 },
    energy: { label: "พลังงาน", get: (s) => s.energy?.energy_kwh, unit: "kWh", d: 3 },
    cost: { label: "ค่าไฟ", get: (s) => s.energy?.cost_thb, unit: "บาท", d: 2 },
    co2: { label: "คาร์บอน", get: (s) => s.energy?.co2_kg, unit: "kgCO₂e", d: 3 },
  };
  const TYPE_TH = { tag: "ขา PLC", kpi: "ตัวชี้วัด", status: "สถานะเครื่อง", events: "เหตุการณ์", text: "ข้อความ" };
  const SIZES = ["s", "m", "l"];
  const SIZE_TH = { s: "เล็ก", m: "กลาง", l: "เต็มแถว" };

  const D = {
    sb: null, source: "", minutes: 60, machines: [], userId: null, ready: false,
    list: [], current: null, editing: false, draft: null,
    tags: {}, latest: {}, summary: {}, events: {}, charts: {}, channel: null, timer: null,
  };
  const widgets = () => (D.editing ? D.draft.widgets : D.current?.widgets) || [];
  const newId = () => Math.random().toString(36).slice(2, 10);
  const isVisible = () => !$("tab-dash").hidden;
  const msg = (t, ok) => { $("d-msg").textContent = t || ""; $("d-msg").className = "msg" + (ok ? " ok" : ""); };

  // ---------------- wiring ----------------
  window.addEventListener("plc:context", async (e) => {
    const { sb, source, minutes, machines } = e.detail;
    const first = !D.sb;
    Object.assign(D, { sb, source, minutes, machines: machines || [] });
    if (first) {
      const { data } = await sb.auth.getUser();
      D.userId = data?.user?.id || null;
      await window.UserPrefs?.load(sb);
      await loadDashboards();
      D.ready = true;
    }
    if (isVisible()) refreshAll();
  });
  window.addEventListener("plc:logout", () => {
    if (D.channel && D.sb) D.sb.removeChannel(D.channel);
    Object.values(D.charts).forEach((c) => c.destroy());
    Object.assign(D, { sb: null, ready: false, list: [], current: null, editing: false, draft: null, channel: null, charts: {}, tags: {}, latest: {} });
    $("d-editbar").hidden = true; $("d-edit").hidden = false; $("d-new").disabled = false; $("d-grid").innerHTML = "";
  });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "dash" && D.ready) refreshAll(); });
  setInterval(() => { if (isVisible() && D.ready) { refreshData(); renderAges(); } }, 30000);
  setInterval(() => { if (isVisible()) renderAges(); }, 1000);

  // ---------------- dashboards (DB) ----------------
  async function loadDashboards(selectId) {
    const { data, error } = await D.sb.from("dashboards").select("*").order("sort_order").order("created_at");
    if (error) {
      D.list = [];
      msg("ยังใช้แดชบอร์ดส่วนตัวไม่ได้: " + error.message + " (ต้องรัน migration 20261214130000 ก่อน)");
      renderSelect(); return;
    }
    D.list = data || [];
    if (!D.list.length) {
      const created = await createDashboard("แดชบอร์ดของฉัน", await starterWidgets());
      if (created) D.list = [created];
    }
    const pref = selectId || window.UserPrefs?.get()?.default_dashboard || localStorage.getItem("plc-dash");
    D.current = D.list.find((d) => d.id === pref) || D.list[0] || null;
    renderSelect();
  }

  async function createDashboard(name, list) {
    const { data, error } = await D.sb.from("dashboards")
      .insert({ name, widgets: list, sort_order: D.list.length }).select().single();
    if (error) { msg("สร้างแดชบอร์ดไม่สำเร็จ: " + error.message); return null; }
    return data;
  }

  /** First dashboard for a new user: status + key KPIs + the motor tags of the default machine. */
  async function starterWidgets() {
    const mid = D.machines.find((m) => m.machine_id === window.APP_CONFIG?.DEFAULT_MACHINE)?.machine_id || D.machines[0]?.machine_id;
    if (!mid) return [{ id: newId(), type: "text", text: "กด 'แก้ไขหน้า' เพื่อเพิ่ม Widget", size: "l" }];
    const tags = await loadTags(mid);
    const byRole = (r) => tags.find((t) => t.role === r && t.enabled);
    const list = [
      { id: newId(), type: "status", machine: mid, size: "m" },
      { id: newId(), type: "kpi", machine: mid, metric: "oee", size: "s" },
      { id: newId(), type: "kpi", machine: mid, metric: "energy", size: "s" },
    ];
    if (byRole("motor_current_a")) list.push({ id: newId(), type: "tag", machine: mid, tag: byRole("motor_current_a").tag_key, view: "gauge", size: "s" });
    if (byRole("motor_temp_c")) list.push({ id: newId(), type: "tag", machine: mid, tag: byRole("motor_temp_c").tag_key, view: "chart", size: "m" });
    list.push({ id: newId(), type: "events", machine: mid, size: "m" });
    return list;
  }

  function renderSelect() {
    const sel = $("d-select");
    sel.innerHTML = D.list.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
    if (D.current) sel.value = D.current.id;
    $("d-edit").disabled = !D.current;
  }

  $("d-select").addEventListener("change", () => {
    if (D.editing && !confirm("ยังไม่ได้บันทึกการแก้ไข จะทิ้งการแก้ไขหรือไม่?")) { $("d-select").value = D.current.id; return; }
    stopEdit();
    D.current = D.list.find((d) => d.id === $("d-select").value) || null;
    localStorage.setItem("plc-dash", D.current?.id || "");
    window.UserPrefs?.save({ default_dashboard: D.current?.id || null });
    refreshAll();
  });

  $("d-new").addEventListener("click", async () => {
    const name = (prompt("ชื่อแดชบอร์ดใหม่", "แดชบอร์ด " + (D.list.length + 1)) || "").trim().slice(0, 60);
    if (!name) return;
    const created = await createDashboard(name, []);
    if (!created) return;
    D.list.push(created);
    D.current = created;
    renderSelect();
    startEdit();
    openAdd();
  });

  // ---------------- edit mode ----------------
  function startEdit() {
    if (!D.current) return;
    D.editing = true;
    D.draft = { name: D.current.name, widgets: JSON.parse(JSON.stringify(D.current.widgets || [])) };
    $("d-name").value = D.draft.name;
    $("d-editbar").hidden = false; $("d-edit").hidden = true; $("d-new").disabled = true;
    msg("");
    renderGrid();
  }
  function stopEdit() {
    D.editing = false; D.draft = null;
    $("d-editbar").hidden = true; $("d-edit").hidden = false; $("d-new").disabled = false;
    $("d-addpanel").hidden = true;
  }
  $("d-edit").addEventListener("click", startEdit);
  $("d-cancel").addEventListener("click", () => { stopEdit(); renderGrid(); refreshData(); });

  $("d-save").addEventListener("click", async () => {
    const name = $("d-name").value.trim().slice(0, 60);
    if (!name) { msg("กรุณาตั้งชื่อแดชบอร์ด"); return; }
    $("d-save").disabled = true;
    const { data, error } = await D.sb.from("dashboards")
      .update({ name, widgets: D.draft.widgets }).eq("id", D.current.id).select().single();
    $("d-save").disabled = false;
    if (error) { msg("บันทึกไม่สำเร็จ: " + error.message); return; }
    Object.assign(D.current, data);
    stopEdit();
    renderSelect();
    msg("บันทึกแล้ว", true);
    refreshAll();
  });

  $("d-delete").addEventListener("click", async () => {
    if (!confirm(`ลบแดชบอร์ด "${D.current.name}" ? (ลบแล้วกู้คืนไม่ได้)`)) return;
    const { error } = await D.sb.from("dashboards").delete().eq("id", D.current.id);
    if (error) { msg("ลบไม่สำเร็จ: " + error.message); return; }
    stopEdit();
    await loadDashboards();
    refreshAll();
  });

  $("d-grid").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn || !D.editing) return;
    const list = D.draft.widgets;
    const i = list.findIndex((w) => w.id === btn.closest(".dw").dataset.id);
    if (i < 0) return;
    const act = btn.dataset.act;
    if (act === "left" && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    if (act === "right" && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
    if (act === "size") list[i].size = SIZES[(SIZES.indexOf(list[i].size || "m") + 1) % SIZES.length];
    if (act === "remove") list.splice(i, 1);
    renderGrid();
    loadCharts();
  });

  // ---------------- add widget ----------------
  const addForm = $("d-addform");
  function openAdd() {
    addForm.machine.innerHTML = D.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    const cur = widgets().find((w) => w.machine)?.machine;
    if (cur) addForm.machine.value = cur;
    $("d-addpanel").hidden = false;
    syncAddForm();
    addForm.type.focus();
  }
  async function syncAddForm() {
    const type = addForm.type.value;
    addForm.querySelectorAll("[data-for]").forEach((el) => { el.hidden = !el.dataset.for.split(" ").includes(type); });
    if (type === "tag") {
      const tags = (await loadTags(addForm.machine.value)).filter((t) => t.enabled);
      addForm.tag.innerHTML = tags.length
        ? tags.map((t) => `<option value="${esc(t.tag_key)}">${esc(t.device)} — ${esc(t.name_th)}</option>`).join("")
        : `<option value="">(เครื่องนี้ยังไม่มีขา PLC)</option>`;
      syncView();
    }
  }
  function syncView() {
    const t = (D.tags[addForm.machine.value] || []).find((x) => x.tag_key === addForm.tag.value);
    if (t) addForm.view.value = t.display === "hidden" ? (t.data_type === "bool" ? "lamp" : "number") : t.display;
  }
  $("d-add").addEventListener("click", openAdd);
  $("d-addclose").addEventListener("click", () => { $("d-addpanel").hidden = true; });
  addForm.type.addEventListener("change", syncAddForm);
  addForm.machine.addEventListener("change", syncAddForm);
  addForm.tag.addEventListener("change", syncView);
  addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = addForm, type = f.type.value;
    const w = { id: newId(), type, size: f.size.value };
    if (f.title.value.trim()) w.title = f.title.value.trim().slice(0, 60);
    if (type !== "text") w.machine = f.machine.value;
    if (type === "tag") {
      if (!f.tag.value) { msg("เลือกขา PLC ก่อน"); return; }
      w.tag = f.tag.value; w.view = f.view.value;
    }
    if (type === "kpi") w.metric = f.metric.value;
    if (type === "text") {
      if (!f.text.value.trim()) { msg("พิมพ์ข้อความก่อน"); return; }
      w.text = f.text.value.trim().slice(0, 200);
    }
    D.draft.widgets.push(w);
    f.title.value = ""; f.text.value = "";
    msg(`เพิ่ม ${TYPE_TH[type]} แล้ว (ยังไม่ได้บันทึก)`, true);
    renderGrid();
    await refreshData();
    $("d-grid").lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  // ---------------- data ----------------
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
    const list = widgets();
    const mids = [...new Set(list.map((w) => w.machine).filter(Boolean))];
    const src = D.source || null;
    await Promise.all(mids.map(async (mid) => {
      const uses = (t) => list.some((w) => w.machine === mid && w.type === t);
      const jobs = [loadTags(mid), (async () => {
        let q = D.sb.from("telemetry").select("*").eq("machine_id", mid).order("recorded_at", { ascending: false }).limit(1);
        if (src) q = q.eq("source", src);
        const { data } = await q;
        D.latest[mid] = data?.[0] || null;
      })()];
      if (uses("kpi")) jobs.push(D.sb.rpc("dashboard_summary", { p_machine_id: mid, p_minutes: D.minutes, p_source: src })
        .then(({ data }) => { D.summary[mid] = data || null; }));
      if (uses("events")) jobs.push(D.sb.from("anomalies").select("*").eq("machine_id", mid)
        .order("detected_at", { ascending: false }).limit(5).then(({ data }) => { D.events[mid] = data || []; }));
      await Promise.all(jobs);
    }));
    updateGrid();
    loadCharts();
  }

  function subscribe() {
    if (D.channel) { D.sb.removeChannel(D.channel); D.channel = null; }
    const mids = [...new Set((D.current?.widgets || []).map((w) => w.machine).filter(Boolean))];
    if (!mids.length) return;
    let ch = D.sb.channel("dash-" + (D.current?.id || "x"));
    mids.forEach((mid) => {
      ch = ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "telemetry", filter: `machine_id=eq.${mid}` }, (p) => {
        const row = p.new;
        if (D.source && row.source !== D.source) return;
        if (D.latest[mid] && row.recorded_at < D.latest[mid].recorded_at) return;
        D.latest[mid] = row;
        if (isVisible()) { updateGrid(mid); pushChartPoints(mid); }
      });
    });
    D.channel = ch.subscribe();
  }

  // ---------------- render ----------------
  function renderGrid() {
    Object.values(D.charts).forEach((c) => c.destroy());
    D.charts = {};
    const list = widgets();
    const grid = $("d-grid");
    grid.classList.toggle("editing", D.editing);
    if (!D.current) { grid.innerHTML = `<p class="empty">ยังไม่มีแดชบอร์ด</p>`; return; }
    if (!list.length) {
      grid.innerHTML = `<p class="empty">แดชบอร์ดนี้ยังว่าง ${D.editing ? "กด '+ เพิ่ม Widget'" : "กด 'แก้ไขหน้า' เพื่อเพิ่ม Widget"}</p>`;
      return;
    }
    grid.innerHTML = list.map((w) => `<div class="dw card size-${esc(w.size || "m")} dt-${esc(w.type)}" data-id="${esc(w.id)}">
        ${D.editing ? `<div class="dw-tools" role="toolbar" aria-label="จัดการ Widget">
          <button class="icon-btn" data-act="left" title="เลื่อนไปก่อน" aria-label="เลื่อนไปก่อน">◀</button>
          <button class="icon-btn" data-act="right" title="เลื่อนไปหลัง" aria-label="เลื่อนไปหลัง">▶</button>
          <button class="icon-btn" data-act="size" title="เปลี่ยนขนาด">${SIZE_TH[w.size || "m"]}</button>
          <button class="icon-btn danger" data-act="remove" title="ลบ Widget" aria-label="ลบ Widget">✕</button></div>` : ""}
        <div class="dw-body">${inner(w)}</div></div>`).join("");
  }

  /** Refresh widget bodies (all, or only those of one machine); chart widgets keep their canvas. */
  function updateGrid(mid) {
    if (!$("d-grid").querySelector(".dw") && widgets().length) renderGrid();
    widgets().forEach((w) => {
      if (mid && w.machine !== mid) return;
      const el = $("d-grid").querySelector(`.dw[data-id="${CSS.escape(w.id)}"] .dw-body`);
      if (!el) return;
      if (w.type === "tag" && w.view === "chart" && el.querySelector("canvas")) {
        const t = tagOf(w);
        if (t) W.updateChartHead(el, t, valueOf(w, t));
        return;
      }
      el.innerHTML = inner(w);
    });
  }

  const machineName = (mid) => D.machines.find((m) => m.machine_id === mid)?.machine_name || mid;
  const tagOf = (w) => (D.tags[w.machine] || []).find((t) => t.tag_key === w.tag);
  const valueOf = (w, t) => W.valuesOf(D.latest[w.machine], D.tags[w.machine] || [])[t.tag_key];

  function inner(w) {
    if (w.type === "text") return `<h2 class="dw-text">${esc(w.text)}</h2>`;
    const sub = `<div class="dw-machine muted small">${esc(w.machine)} · ${esc(machineName(w.machine))}</div>`;
    if (w.type === "tag") {
      const t = tagOf(w);
      if (!D.tags[w.machine]) return `<p class="muted small">กำลังโหลด...</p>`;
      if (!t) return `<p class="muted small">ไม่พบขา "${esc(w.tag)}" ของเครื่อง ${esc(w.machine)} (อาจถูกลบไปแล้ว)</p>`;
      return W.tagInner(t, valueOf(w, t), w.view, w.title, w.id) + sub;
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
      return `<div class="w-head"><span>${esc(w.title || "สถานะเครื่อง")}</span></div>
        <div class="status-badge ${st ? st.cls : "st-none"}"><span class="ico" aria-hidden="true">${st ? st.ico : "–"}</span><span>${st ? st.text : "ไม่มีข้อมูล"}</span></div>
        ${row?.alarm_code ? `<div class="alarm-line">⚠ Alarm ${esc(row.alarm_code)}</div>` : ""}
        <div class="muted small">ข้อมูลล่าสุด <span class="dw-age" data-ts="${esc(row?.recorded_at || "")}">-</span></div>${sub}`;
    }
    if (w.type === "events") {
      const ev = D.events[w.machine] || [];
      return `<div class="w-head"><span>${esc(w.title || "เหตุการณ์ล่าสุด")}</span></div>
        ${ev.length ? `<ul class="dw-events">${ev.map((a) => `<li>
          <span class="sev ${esc(a.severity)}">${a.severity === "CRITICAL" ? "⚠ วิกฤต" : "△ เฝ้าระวัง"}</span>
          <span class="muted small">${esc(new Date(a.detected_at).toLocaleString("th-TH", { hour12: false }))}${a.resolved ? " · ปิดแล้ว" : ""}</span>
          <div>${esc(a.summary)}</div></li>`).join("")}</ul>` : `<p class="muted small">ไม่มีเหตุการณ์</p>`}${sub}`;
    }
    return "";
  }

  function renderAges() {
    document.querySelectorAll("#d-grid .dw-age").forEach((el) => {
      if (!el.dataset.ts) { el.textContent = "-"; return; }
      const s = Math.max(0, Math.round((Date.now() - new Date(el.dataset.ts).getTime()) / 1000));
      el.textContent = s < 60 ? `${s} วินาทีที่แล้ว` : s < 3600 ? `${Math.floor(s / 60)} นาทีที่แล้ว` : new Date(el.dataset.ts).toLocaleString("th-TH", { hour12: false });
      el.classList.toggle("stale", s > 15);
    });
  }

  // ---------------- charts ----------------
  async function loadCharts() {
    const list = widgets().filter((w) => w.type === "tag" && w.view === "chart");
    await Promise.all(list.map(async (w) => {
      const t = tagOf(w);
      const canvas = $("d-grid").querySelector(`canvas[data-chart="${CSS.escape(w.id)}"]`);
      if (!t || !canvas) return;
      if (!D.charts[w.id] || D.charts[w.id].canvas !== canvas) {
        D.charts[w.id]?.destroy();
        D.charts[w.id] = W.lineChart(canvas, t.decimals, t.unit);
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
    widgets().filter((w) => w.machine === mid && w.type === "tag" && w.view === "chart").forEach((w) => {
      const ch = D.charts[w.id], t = tagOf(w);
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
