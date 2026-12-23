/* Page #report "รายงาน": one table for every machine of the project over a chosen period, and one row per shift.
 * Reads RPC report_summary (the rules of dashboard_summary: shifts, rollups, project rates) and anomalies.
 * Export (export.js) and print are local. Add-ons (Google Sheets export of Antigravity) read window.Report.last and render
 * into #ag-slot-report.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  if (!$("tab-report")) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const S = { sb: null, machines: [], loadId: 0, last: null };
  const MAX_DAYS = 92;                                        // the limit of report_summary
  const toInput = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const fmt = (v, d = 1) => (v == null || Number.isNaN(+v) ? "–" : (+v).toLocaleString(I18n.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const hrs = (s) => (s == null ? "–" : (s / 3600).toLocaleString(I18n.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const when = (d) => d.toLocaleString(I18n.locale, { hour12: false, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  /** the chosen period; days begin at midnight of this computer */
  function range() {
    const v = $("rp-period").value, now = new Date(), day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (v === "custom") return { from: new Date($("rp-from").value), to: new Date($("rp-to").value) };
    if (v === "today") return { from: day, to: now };
    if (v === "yesterday") return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), to: day };
    return { from: new Date(now - v * 60000), to: now, minutes: +v };
  }
  const wrong = ({ from, to }) => (!(from < to) ? $t("เวลาเริ่มต้องก่อนเวลาสิ้นสุด") : to - from > MAX_DAYS * 864e5 ? $t`รายงานได้ครั้งละไม่เกิน ${MAX_DAYS} วัน` : "");
  const say = (text) => { $("rp-note").textContent = text; $("rp-note").hidden = !text; };

  async function build() {
    const { from, to, minutes } = range(), why = wrong({ from, to });
    say(why);
    if (why) return;
    const id = ++S.loadId;
    const machines = S.machines.slice();
    const body = $("rp-body");
    if (!S.sb || !machines.length) { body.innerHTML = $t`<tr><td colspan="13"><div class="ds-empty">โปรเจกต์นี้ยังไม่มีบอร์ด</div></td></tr>`; renderTotals(null); renderShifts([]); return; }
    body.innerHTML = $t`<tr><td colspan="13"><div class="ds-empty">กำลังคำนวณ…</div></td></tr>`;
    $("rp-build").disabled = true;
    try {
      const sums = await Promise.all(machines.map((m) => S.sb.rpc("report_summary", { p_machine_id: m.machine_id, p_from: from.toISOString(), p_to: to.toISOString(), p_source: null })
        .then(({ data, error }) => (error ? { error: error.message } : data))));
      const { data: al, error: ae } = await S.sb.from("anomalies").select("machine_id, event_type, severity, summary, detected_at")
        .in("machine_id", machines.map((m) => m.machine_id)).gte("detected_at", from.toISOString()).lt("detected_at", to.toISOString()).order("detected_at", { ascending: false }).limit(2000);
      if (id !== S.loadId) return;
      const alarms = ae ? [] : al || [];
      const rows = machines.map((m, i) => {
        const s = sums[i] || {};
        return { machine_id: m.machine_id, name: m.machine_name || m.name || "", error: s.error || null, ...figures(s), rolled: s.rollup ? s.raw_from : null, inShifts: !!s.shift?.used };
      });
      const shifts = machines.flatMap((m, i) => (sums[i]?.shifts || []).map((s) => ({ machine_id: m.machine_id, name: s.name, from: new Date(s.from), to: new Date(s.to), running: new Date(s.end) > new Date(s.to), ...figures(s) })));
      S.last = { project: window.Project?.name || "", period: $("rp-period").value === "custom" ? "" : $("rp-period").selectedOptions[0].text, from, to, minutes, rows, shifts, alarms, truncated: alarms.length >= 2000 };
      render();
      if (ae) say($t("อ่าน Alarm ไม่ได้: ") + ae.message);
      window.dispatchEvent(new CustomEvent("plc:report", { detail: S.last }));
    } catch (err) {
      if (id === S.loadId) body.innerHTML = $t`<tr><td colspan="13"><div class="ds-empty">คำนวณไม่ได้: ${esc(err.message)}</div></td></tr>`;
    } finally {
      if (id === S.loadId) $("rp-build").disabled = false;
    }
  }

  /** the numbers of a machine or of a shift, for the tables */
  function figures(s) {
    const o = s.oee || {}, e = s.energy || {}, t = s.time_s || {};
    return { samples: s.samples || 0, run_s: t.run, idle_s: t.idle, alarm_s: t.alarm, stop_s: t.stop,
      oee: o.oee_pct, a: o.availability_pct, p: o.performance_pct, q: o.quality_pct, good: o.good, ng: o.ng,
      kwh: e.energy_kwh, cost: e.cost_thb, co2: e.co2_kg, alarms: s.alarms || 0 };
  }
  const cells = (x, stop) => `<td class="num">${hrs(x.run_s)}</td><td class="num">${hrs(x.idle_s)}</td><td class="num">${hrs(x.alarm_s)}</td>${stop ? `<td class="num">${hrs(x.stop_s)}</td>` : ""}
        <td class="num"><b>${fmt(x.oee)}</b></td><td class="num">${fmt(x.a)}</td><td class="num">${fmt(x.p)}</td><td class="num">${fmt(x.q)}</td>
        <td class="num">${fmt(x.good, 0)}</td><td class="num">${fmt(x.ng, 0)}</td>
        <td class="num">${fmt(x.kwh, 2)}</td><td class="num">${fmt(x.cost, 2)}</td><td class="num">${fmt(x.alarms, 0)}</td>`;

  function render() {
    const r = S.last;
    $("rp-meta").textContent = r.period ? `${r.project} · ${r.period} (${when(r.from)} – ${when(r.to)})` : `${r.project} · ${when(r.from)} – ${when(r.to)}`;
    $("rp-body").innerHTML = r.rows.map((x) => `<tr>
        <td><span class="mono">${esc(x.machine_id)}</span>${x.rolled ? $t` <span class="ds-tag" title="ก่อน ${when(new Date(x.rolled))} ใช้ค่าสรุปรายนาที">สรุปรายนาที</span>` : ""}${x.name ? `<div class="ds-hint">${esc(x.name)}</div>` : ""}</td>
        ${cells(x)}</tr>`
      + (x.error ? `<tr><td colspan="13"><div class="ds-hint">${esc(x.machine_id)}: ${esc(x.error)}</div></td></tr>` : "")).join("");
    renderTotals(r);
    renderShifts(r.shifts, r.rows.some((x) => x.inShifts));
    const groups = new Map();
    for (const a of r.alarms) {
      const k = `${a.machine_id}\u0000${a.event_type}\u0000${a.summary}`;
      const g = groups.get(k) || { ...a, n: 0, last: a.detected_at };
      g.n++; groups.set(k, g);
    }
    const top = [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 10);
    $("rp-top").innerHTML = top.map((g) => `<tr><td class="num">${g.n}</td><td class="mono">${esc(g.machine_id)}</td>
        <td>${esc(g.event_type === "PLC_ALARM" ? $t("Alarm จาก PLC") : g.event_type === "GATEWAY_OFFLINE" ? $t("ขาดการติดต่อ") : $t("ค่าผิดปกติ"))}</td>
        <td>${esc(g.summary)}</td><td class="num">${when(new Date(g.last))}</td></tr>`).join("")
      || $t`<tr><td colspan="5"><div class="ds-empty">ไม่มี Alarm ในช่วงนี้</div></td></tr>`;
    $("rp-top-note").textContent = r.truncated ? $t("นับ 2,000 รายการล่าสุด") : $t`${r.alarms.length.toLocaleString(I18n.locale)} รายการ`;
    $("rp-csv").disabled = false;
    $("rp-print").disabled = false;
  }

  function renderShifts(list, have) {
    const many = S.machines.length > 1;
    $("rp-shifts").innerHTML = list.map((x) => `<tr><td>${esc(x.name)}${x.running ? $t` <span class="ds-tag">ยังไม่จบกะ</span>` : ""}${many ? `<div class="ds-hint mono">${esc(x.machine_id)}</div>` : ""}</td>
        <td class="num">${when(x.from)} – ${x.to.toLocaleTimeString(I18n.locale, { hour12: false, hour: "2-digit", minute: "2-digit" })}</td>${cells(x, true)}</tr>`).join("")
      || `<tr><td colspan="15"><div class="ds-empty">${have ? $t("ไม่มีกะในช่วงนี้") : $t`ไม่มีกะ · <a href="#projset">กะทำงาน</a>`}</div></td></tr>`;
    $("rp-shift-csv").disabled = !list.length;
  }

  function renderTotals(r) {
    const sum = (k) => (r ? r.rows.reduce((a, x) => a + (+x[k] || 0), 0) : null);
    const withOee = r ? r.rows.filter((x) => x.oee != null) : [];
    const oee = withOee.length ? withOee.reduce((a, x) => a + +x.oee, 0) / withOee.length : null;
    $("rp-k-oee").textContent = fmt(oee);
    $("rp-k-oee-sub").textContent = r ? $t`เฉลี่ย ${withOee.length} บอร์ดที่มีข้อมูลการผลิต` : "–";
    $("rp-k-good").textContent = fmt(sum("good"), 0);
    $("rp-k-ng").textContent = r ? $t`เสีย ${fmt(sum("ng"), 0)}` : "–";
    $("rp-k-kwh").textContent = fmt(sum("kwh"), 1);
    $("rp-k-cost").textContent = fmt(sum("cost"), 2);
    $("rp-k-co2").textContent = fmt(sum("co2"), 2);
    $("rp-k-alarm").textContent = fmt(sum("alarms"), 0);
  }

  $("rp-build").addEventListener("click", build);
  $("rp-period").addEventListener("change", () => {
    const custom = $("rp-period").value === "custom";
    $("rp-range").hidden = !custom;
    if (!custom) { build(); return; }                         // a period of one's own waits for the button
    const { from, to } = S.last || { from: new Date(Date.now() - 864e5), to: new Date() };
    $("rp-from").value = toInput(from); $("rp-to").value = toInput(to);
    $("rp-from").focus();
  });
  const send = (kind) => { const { minutes, from, to } = S.last; window.Export.open({ kind, machines: S.machines.map((m) => m.machine_id), ...(minutes ? { minutes } : { from, to }) }); };
  $("rp-csv").addEventListener("click", () => send("report"));
  $("rp-shift-csv").addEventListener("click", () => send("shift"));
  $("rp-print").addEventListener("click", () => window.print());
  const onContext = (e) => {
    S.sb = e.detail?.sb || S.sb;
    S.machines = e.detail?.machines || [];
    S.last = null;
    if (window.__plcPage === "report") build();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "report" && !S.last) build(); });
  window.addEventListener("plc:logout", () => { Object.assign(S, { sb: null, machines: [], last: null }); S.loadId++; });
  window.Report = { get last() { return S.last; } };
})();
