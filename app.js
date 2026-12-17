/* PLC Cloud Monitor — static dashboard (GitHub Pages) on Supabase
 * Reads: machines, telemetry (realtime), RPC dashboard_summary / telemetry_series (KPI + 4 charts of the machine page).
 * Machine readouts: machine.js · faceplate (command area only): control.js · AI drawer: copilot.js · alarms: alarms.js.
 * The PLC view + settings page live in plc.js; they get data through window events:
 *   plc:context {sb, machine, machines, source, minutes}  ·  plc:row <telemetry row|null>
 *   plc:machines-changed {select}  (from plc.js -> reload the machine list)
 */
(() => {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const show = (id, on) => { $(id).hidden = !on; };

  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT")
    && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.startsWith("YOUR-");
  if (!configured || !window.supabase) { show("setup-view", true); return; }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  const state = {
    machines: [], machine: null, source: "", minutes: 60,
    latest: null, channel: null, summaryTimer: null, ageTimer: null, charts: {},
  };

  // ---------------- helpers ----------------
  const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "-" : Number(v).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v) => (v === null || v === undefined ? "-" : `${fmt(v, 1)} <small>%</small>`);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const srcParam = () => (state.source || null);

  // ---------------- auth ----------------
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-msg").textContent = "";
    const btn = e.submitter; if (btn) btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $("login-email").value.trim(), password: $("login-pass").value });
    if (btn) btn.disabled = false;
    if (error) $("login-msg").textContent = "เข้าสู่ระบบไม่สำเร็จ: " + error.message;
  });
  $("btn-logout").addEventListener("click", () => sb.auth.signOut());

  let started = false;
  sb.auth.onAuthStateChange((_ev, session) => {
    if (session && !started) { started = true; show("login-view", false); show("app-view", true); start(); }
    if (!session) {
      started = false; stop(); show("app-view", false); show("login-view", true);
      window.dispatchEvent(new Event("plc:logout"));
    }
  });

  // ---------------- startup ----------------
  async function loadMachines(selectId) {
    const { data: machines, error } = await sb.from("machines").select("*").order("machine_id");
    if (error) { DS.toast("อ่านรายชื่อเครื่องไม่ได้: " + error.message, "error", 8000); return false; }
    state.machines = machines || [];
    const sel = $("f-machine");
    const keep = selectId || sel.value;
    sel.innerHTML = state.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    const want = [keep, cfg.DEFAULT_MACHINE].find((id) => id && state.machines.some((m) => m.machine_id === id)) || state.machines[0]?.machine_id;
    if (want) sel.value = want;
    return true;
  }

  async function start() {
    await window.Role.load(sb);
    if (!(await loadMachines())) return;
    initCharts();
    await selectMachine();
  }

  window.addEventListener("plc:machines-changed", async (e) => {
    if (await loadMachines(e.detail?.select)) await selectMachine();
  });

  function stop() {
    if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
    clearInterval(state.summaryTimer);
    Object.values(state.charts).forEach((c) => c.destroy()); state.charts = {};
  }

  async function selectMachine() {
    state.machine = state.machines.find((m) => m.machine_id === $("f-machine").value) || null;
    state.source = $("f-source").value;
    state.minutes = Number($("f-window").value);
    if (!state.machine) return;
    state.latest = null;
    window.dispatchEvent(new CustomEvent("plc:context", { detail: { sb, machine: state.machine, machines: state.machines, source: state.source, minutes: state.minutes } }));
    setThresholds();
    await Promise.all([loadSummary(), loadSeries()]);
    subscribe();
    clearInterval(state.summaryTimer);
    state.summaryTimer = setInterval(() => { loadSummary(); loadSeries(); }, 15000);
  }
  ["f-machine", "f-source", "f-window"].forEach((id) => $(id).addEventListener("change", selectMachine));

  // ---------------- realtime ----------------
  function subscribe() {
    if (state.channel) sb.removeChannel(state.channel);
    const id = state.machine.machine_id;
    state.channel = sb.channel("plc-" + id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "telemetry", filter: `machine_id=eq.${id}` }, (p) => {
        const row = p.new;
        if (state.source && row.source !== state.source) return;
        if (!state.latest || row.recorded_at >= state.latest.recorded_at) renderLatest(row);
      })
      .subscribe((status) => { $("foot-rt").textContent = "Realtime: " + (status === "SUBSCRIBED" ? "เชื่อมต่อแล้ว" : status); });
  }

  // ---------------- summary / KPI ----------------
  async function loadSummary() {
    const { data, error } = await sb.rpc("dashboard_summary", { p_machine_id: state.machine.machine_id, p_minutes: state.minutes, p_source: srcParam() });
    if (error) { console.error(error); return; }
    const o = data.oee || {}, e = data.energy || {}, t = data.time_s || {};
    $("k-oee").innerHTML = pct(o.oee_pct);
    $("k-window").textContent = `${$("f-window").selectedOptions[0].text} · ${Number(data.samples || 0).toLocaleString("th-TH")} จุดข้อมูล`;
    $("k-a").innerHTML = pct(o.availability_pct);
    $("k-a-sub").textContent = `เดิน ${fmt((t.run || 0) / 60, 1)} / ว่าง ${fmt((t.idle || 0) / 60, 1)} / Alarm ${fmt((t.alarm || 0) / 60, 1)} นาที`;
    $("k-p").innerHTML = pct(o.performance_pct);
    $("k-p-sub").textContent = `เฉลี่ย ${fmt(o.avg_cycle_ms, 0)} ms (อุดมคติ ${fmt(o.ideal_cycle_ms, 0)})`;
    $("k-q").innerHTML = pct(o.quality_pct);
    $("k-q-sub").textContent = `ดี ${fmt(o.good, 0)} · เสีย ${fmt(o.ng, 0)} ชิ้น`;
    $("k-kwh").innerHTML = `${fmt(e.energy_kwh, 3)} <small>kWh</small>`;
    $("k-kwh-sub").textContent = `ตอนว่าง ${fmt(e.idle_kwh, 3)} kWh`;
    $("k-cost").innerHTML = `${fmt(e.cost_thb, 2)} <small>บาท</small>`;
    $("k-cost-sub").textContent = `สูญเปล่าตอนว่าง ฿${fmt(e.idle_cost_thb, 2)}`;
    $("k-co2").innerHTML = `${fmt(e.co2_kg, 3)} <small>kg</small>`;
    $("foot-rate").textContent = fmt(e.rate_thb_per_kwh, 2);
    $("foot-ef").textContent = fmt(e.emission_factor, 4);
    if (data.latest && (!state.latest || data.latest.recorded_at >= state.latest.recorded_at)) renderLatest(data.latest, false);
    if (!data.latest) renderLatest(null, false);
  }

  function renderLatest(row, push = true) {
    state.latest = row;
    window.dispatchEvent(new CustomEvent("plc:row", { detail: row }));   // machine.js, control.js, plc.js, shell.js draw it
    if (row && push) pushPoint(row);
  }

  // ---------------- charts (one measure per chart, one axis each) ----------------
  const CHARTS = [
    { id: "ch-current", key: "motor_current_a", limit: "current_limit_a", digits: 1 },
    { id: "ch-temp", key: "motor_temp_c", limit: "temp_limit_c", digits: 1 },
    { id: "ch-power", key: "power_watt", limit: null, digits: 0 },
    { id: "ch-cycle", key: "cycle_time_ms", limit: "cycle_limit_ms", digits: 0 },
  ];

  function initCharts() {
    Chart.defaults.font.family = css("font-family") || "sans-serif";
    Chart.defaults.color = css("--text-secondary");
    const series = css("--series-1"), grid = css("--grid"), limitCol = css("--text-secondary");
    CHARTS.forEach((c) => {
      state.charts[c.key] = new Chart($(c.id), {
        type: "line",
        data: { datasets: [
          { data: [], borderColor: series, backgroundColor: series, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0.2, spanGaps: false },
          { data: [], borderColor: limitCol, borderWidth: 1, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0, label: "limit" },
        ] },
        options: {
          animation: false, maintainAspectRatio: false, parsing: false, normalized: true,
          interaction: { mode: "nearest", axis: "x", intersect: false },
          scales: {
            x: { type: "linear", grid: { color: grid }, ticks: { maxTicksLimit: 6, callback: (v) => new Date(v).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false }) } },
            y: { grid: { color: grid }, ticks: { maxTicksLimit: 5 }, grace: "5%" },
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              filter: (item) => item.datasetIndex === 0,
              callbacks: {
                title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString("th-TH", { hour12: false }) : "",
                label: (item) => " " + fmt(item.parsed.y, c.digits),
              },
            },
          },
        },
      });
    });
  }

  function setThresholds() {
    // stored per chart; drawn as a flat dashed line across the window
    CHARTS.forEach((c) => { state.charts[c.key].$limit = c.limit ? Number(state.machine[c.limit]) : null; });
  }

  function drawLimit(chart) {
    const d = chart.data.datasets[0].data;
    chart.data.datasets[1].data = (chart.$limit && d.length) ? [{ x: d[0].x, y: chart.$limit }, { x: d[d.length - 1].x, y: chart.$limit }] : [];
  }

  async function loadSeries() {
    const { data, error } = await sb.rpc("telemetry_series", { p_machine_id: state.machine.machine_id, p_minutes: state.minutes, p_source: srcParam() });
    if (error) { console.error(error); return; }
    CHARTS.forEach((c) => {
      const ch = state.charts[c.key];
      ch.data.datasets[0].data = window.PlcW.breakGaps((data || []).filter((r) => r[c.key] !== null).map((r) => ({ x: new Date(r.bucket).getTime(), y: Number(r[c.key]) })));
      drawLimit(ch);
      ch.update("none");
    });
  }

  function pushPoint(row) {
    const x = new Date(row.recorded_at).getTime();
    const cutoff = Date.now() - state.minutes * 60000;
    CHARTS.forEach((c) => {
      if (c.key === "cycle_time_ms" && row.machine_status !== 1) return;
      const ch = state.charts[c.key];
      const d = ch.data.datasets[0].data;
      d.push({ x, y: Number(row[c.key]) });
      while (d.length && d[0].x < cutoff) d.shift();
      drawLimit(ch);
      ch.update("none");
    });
  }

  /** Message of a failed Edge Function call: the function's own {error} text when there is one. */
  async function functionError(error) {
    try {
      const body = await error.context?.json?.();
      if (body?.error) return body.error;
    } catch (_) { /* not JSON */ }
    return error.message || String(error);
  }
  window.functionError = functionError;

  // ---------------- CSV export (paged, raw telemetry) ----------------
  $("btn-csv").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = "กำลังดึงข้อมูล...";
    try {
      const since = new Date(Date.now() - state.minutes * 60000).toISOString();
      const cols = ["recorded_at", "received_at", "machine_id", "source", "machine_status", "good_count", "ng_count", "cycle_time_ms", "alarm_code", "motor_current_a", "power_watt", "motor_temp_c", "is_buffered", "tag_values"];
      const rows = [];
      for (let from = 0; from < 50000; from += 1000) {
        let q = sb.from("telemetry").select(cols.join(",")).eq("machine_id", state.machine.machine_id).gte("recorded_at", since)
          .order("recorded_at").order("id").range(from, from + 999);
        if (state.source) q = q.eq("source", state.source);
        const { data, error } = await q;
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      const csv = [cols.join(",")].concat(rows.map((r) => cols.map((c) => {
        const v = r[c]; const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(","))).join("\n");
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${state.machine.machine_id}_${state.source || "all"}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      DS.toast("ดาวน์โหลดไม่สำเร็จ: " + (err.message || err), "error", 6000);
    } finally {
      btn.disabled = false; btn.textContent = "ส่งออก CSV";
    }
  });
})();
