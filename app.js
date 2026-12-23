/* Industrial AIoT Platform — static dashboard (GitHub Pages) on Supabase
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

  // a password-reset link lands here with "type=recovery" in the hash: read it before supabase-js consumes the hash
  let recovering = /(^|[#&])type=recovery(&|$)/.test(location.hash);
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { global: { fetch: I18n.speak } });

  const state = {
    machines: [], machine: null, source: "", minutes: 60,
    latest: null, channel: null, summaryTimer: null, ageTimer: null, charts: {},
  };

  // ---------------- helpers ----------------
  const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "-" : Number(v).toLocaleString(I18n.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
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
    if (!error) return;
    const m = String(error.message || "");
    if (/not confirmed/i.test(m)) {
      $("login-msg").innerHTML = $t`ยังไม่ได้ยืนยันอีเมล · <a href="#" id="login-resend">ส่งอีเมลยืนยันอีกครั้ง</a>`;
      $("login-resend").addEventListener("click", async (ev) => {
        ev.preventDefault();
        const { error: rErr } = await sb.auth.resend({ type: "signup", email: $("login-email").value.trim(), options: { emailRedirectTo: location.origin + location.pathname } });
        $("login-msg").textContent = rErr ? $t("ส่งไม่สำเร็จ: ") + rErr.message : $t("ส่งอีเมลยืนยันอีกครั้งแล้ว");
      });
    } else if (/invalid login credentials/i.test(m)) {
      $("login-msg").textContent = $t("อีเมลหรือรหัสผ่านไม่ถูกต้อง");
    } else if (/rate limit|too many/i.test(m)) {
      $("login-msg").textContent = $t("ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่");
    } else {
      $("login-msg").textContent = $t("เข้าสู่ระบบไม่สำเร็จ: ") + m;
    }
  });
  $("btn-logout").addEventListener("click", () => sb.auth.signOut());

  // ---------------- sign up / forgot / reset (self sign-up, 17 Dec 2026) ----------------
  const back = location.origin + location.pathname;          // where the e-mail links return (must be in Supabase Auth › URL Configuration)
  function authMode(mode) {
    document.querySelectorAll("[data-auth-mode]").forEach((f) => { f.hidden = f.dataset.authMode !== mode; });
    document.querySelectorAll("#login-view .msg").forEach((m) => { m.textContent = ""; m.classList.remove("ok"); });
    const first = document.querySelector(`[data-auth-mode="${mode}"] input`);
    if (first) first.focus();
  }
  document.querySelectorAll("[data-auth]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); authMode(a.dataset.auth); }));
  const say = (id, text, ok) => { $(id).textContent = text; $(id).classList.toggle("ok", !!ok); };
  const busy = async (form, fn) => { const b = form.querySelector("button[type=submit]"); b.disabled = true; try { await fn(); } finally { b.disabled = false; } };

  $("signup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const email = $("signup-email").value.trim(), pass = $("signup-pass").value;
    if (pass.length < 8) return say("signup-msg", $t("รหัสผ่านต้องยาวอย่างน้อย 8 ตัว"));
    if (pass !== $("signup-pass2").value) return say("signup-msg", $t("รหัสผ่านสองช่องไม่ตรงกัน"));
    busy(e.target, async () => {
      const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: back } });
      if (error) {
        const m = String(error.message || "");
        return say("signup-msg", /not allowed|disabled/i.test(m) ? $t("ยังไม่เปิดรับสมัคร") : /rate limit|too many|seconds/i.test(m) ? $t("ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่")
          : /registered|exists/i.test(m) ? $t("อีเมลนี้มีบัญชีแล้ว") : $t("สมัครไม่สำเร็จ: ") + m);
      }
      if (data.user?.identities?.length === 0) return say("signup-msg", $t("อีเมลนี้มีบัญชีแล้ว"));
      if (data.session) return;                                  // e-mail confirmation off: already signed in
      e.target.reset();
      say("signup-msg", $t`ส่งอีเมลยืนยันไปที่ ${email} แล้ว`, true);
    });
  });
  $("forgot-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const email = $("forgot-email").value.trim();
    busy(e.target, async () => {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back });
      if (error) return say("forgot-msg", $t("ส่งไม่สำเร็จ: ") + error.message);
      say("forgot-msg", $t`ถ้ามีบัญชีของ ${email} ระบบส่งลิงก์ไปแล้ว`, true);
    });
  });
  $("reset-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const pass = $("reset-pass").value;
    if (pass.length < 8) return say("reset-msg", $t("รหัสผ่านต้องยาวอย่างน้อย 8 ตัว"));
    if (pass !== $("reset-pass2").value) return say("reset-msg", $t("รหัสผ่านสองช่องไม่ตรงกัน"));
    busy(e.target, async () => {
      const { error } = await sb.auth.updateUser({ password: pass });
      if (error) return say("reset-msg", $t("บันทึกไม่สำเร็จ: ") + error.message);
      recovering = false;
      e.target.reset();
      history.replaceState(null, "", location.pathname);
      DS.toast($t("ตั้งรหัสผ่านใหม่แล้ว"), "ok");
      const { data } = await sb.auth.getSession();
      if (data.session && !started) enter();
    });
  });

  // an account goes in when the platform owner has approved it (RPC my_account); the database refuses everything before that
  let started = false, waitTimer = null;
  async function enter() {
    started = true;
    clearTimeout(waitTimer);
    await window.Role.load(sb);
    if (!started) return;                                        // signed out meanwhile
    const blocked = window.Role.blocked;
    show("login-view", !!blocked); show("app-view", !blocked);
    if (!blocked) { start(); return; }
    if ($("wait-form").hidden) authMode("wait");
    $("wait-h").textContent = { waiting: $t("รอการอนุมัติ"), rejected: $t("ไม่ได้รับอนุมัติ"), suspended: $t("บัญชีถูกระงับ") }[blocked] || blocked;
    $("wait-mail").textContent = window.Role.email;
    waitTimer = setTimeout(again, 30000);
  }
  const again = () => { if (started && !$("wait-form").hidden) { window.Role.reset(); return enter(); } };
  $("wait-form").addEventListener("submit", (e) => { e.preventDefault(); busy(e.target, async () => again()); });
  $("wait-out").addEventListener("click", (e) => { e.preventDefault(); sb.auth.signOut(); });
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === "PASSWORD_RECOVERY") recovering = true;
    if (session && recovering) { show("app-view", false); show("login-view", true); authMode("reset"); return; }
    if (session && !started) enter();
    if (!session) {
      const was = !$("wait-form").hidden;
      started = false; clearTimeout(waitTimer); stop(); show("app-view", false); show("login-view", true);
      if (was) authMode("login");
      window.dispatchEvent(new Event("plc:logout"));
    }
  });

  // ---------------- startup ----------------
  async function loadMachines(selectId) {
    let q = sb.from("machines").select("*");
    if (window.Project?.id) q = q.eq("project_id", window.Project.id);   // v3: machines of the chosen project
    const { data: machines, error } = await q.order("machine_id");
    if (error) { DS.toast($t("อ่านรายชื่อบอร์ดไม่ได้: ") + error.message, "error", 8000); return false; }
    state.machines = machines || [];
    const sel = $("f-machine");
    const keep = selectId || sel.value;
    sel.innerHTML = state.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    const want = state.machines.find((m) => m.machine_id === keep)?.machine_id || state.machines[0]?.machine_id;
    if (want) sel.value = want;
    return true;
  }

  async function start() {
    await window.Role.load(sb);
    if (window.Project) await window.Project.load(sb);   // v3 projects; null on a v2 database
    if (window.Hub) await window.Hub.gate(sb);           // start page: which project
    if (await window.Project?.settle?.()) return;        // the page loads again for the chosen project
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
    if (!state.machine) {                                      // no machine yet (new account / new project)
      if (state.channel) { window.Project.again(); return; }   // the last machine was deleted: no page may keep its values
      state.latest = null;
      for (const id of ["k-oee", "k-a", "k-p", "k-q", "k-kwh", "k-cost", "k-co2", "k-window", "k-a-sub", "k-p-sub", "k-q-sub", "k-kwh-sub", "k-cost-sub"]) {
        if ($(id)) $(id).textContent = "-";
      }
      Object.values(state.charts).forEach((ch) => { ch.data.datasets[0].data = []; ch.data.datasets[1].data = []; ch.update("none"); });
      window.dispatchEvent(new CustomEvent("plc:empty", { detail: { sb } }));
      return;
    }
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
      .subscribe((status) => { $("foot-rt").textContent = "Realtime: " + (status === "SUBSCRIBED" ? $t("เชื่อมต่อแล้ว") : status); });
  }

  // ---------------- summary / KPI ----------------
  async function loadSummary() {
    const { data, error } = await sb.rpc("dashboard_summary", { p_machine_id: state.machine.machine_id, p_minutes: state.minutes, p_source: srcParam() });
    if (error) { console.error(error); return; }
    const o = data.oee || {}, e = data.energy || {}, t = data.time_s || {};
    $("k-oee").innerHTML = pct(o.oee_pct);
    $("k-window").textContent = $t`${$("f-window").selectedOptions[0].text} · ${Number(data.samples || 0).toLocaleString(I18n.locale)} จุดข้อมูล${data.shift?.used ? $t` · OEE เฉพาะในกะ (${fmt((data.shift.planned_s || 0) / 3600, 1)} ชม.)` : ""}${data.rollup ? $t(" · รวมค่าสรุปรายนาที") : ""}`;
    $("k-a").innerHTML = pct(o.availability_pct);
    $("k-a-sub").textContent = $t`เดิน ${fmt((t.run || 0) / 60, 1)} / ว่าง ${fmt((t.idle || 0) / 60, 1)} / Alarm ${fmt((t.alarm || 0) / 60, 1)}${data.shift?.used ? $t` / หยุด ${fmt((t.stop || 0) / 60, 1)}` : ""} นาที`;
    $("k-p").innerHTML = pct(o.performance_pct);
    $("k-p-sub").textContent = $t`เฉลี่ย ${fmt(o.avg_cycle_ms, 0)} ms (อุดมคติ ${fmt(o.ideal_cycle_ms, 0)})`;
    $("k-q").innerHTML = pct(o.quality_pct);
    $("k-q-sub").textContent = $t`ดี ${fmt(o.good, 0)} · เสีย ${fmt(o.ng, 0)} ชิ้น`;
    $("k-kwh").innerHTML = `${fmt(e.energy_kwh, 3)} <small>kWh</small>`;
    $("k-kwh-sub").textContent = $t`ตอนว่าง ${fmt(e.idle_kwh, 3)} kWh`;
    $("k-cost").innerHTML = $t`${fmt(e.cost_thb, 2)} <small>บาท</small>`;
    $("k-cost-sub").textContent = $t`สูญเปล่าตอนว่าง ฿${fmt(e.idle_cost_thb, 2)}`;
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
            x: { type: "linear", grid: { color: grid }, ticks: { maxTicksLimit: 6, callback: (v) => new Date(v).toLocaleTimeString(I18n.locale, { hour: "2-digit", minute: "2-digit", hour12: false }) } },
            y: { grid: { color: grid }, ticks: { maxTicksLimit: 5 }, grace: "5%" },
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              filter: (item) => item.datasetIndex === 0,
              callbacks: {
                title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString(I18n.locale, { hour12: false }) : "",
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

  $("btn-csv").addEventListener("click", () => window.Export.open({ kind: "values", machines: [state.machine.machine_id], minutes: state.minutes, source: state.source || "" }));
})();
