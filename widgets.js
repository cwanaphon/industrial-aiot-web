/* Shared widget helpers for the PLC page (plc.js) and the user dashboards (dash.js).
 * Pure rendering: values in, HTML out. Charts follow the theme through PlcW.retheme().
 */
window.PlcW = (() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "-"
    : Number(v).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d }));

  const STATUS_TH = { 0: "หยุด", 1: "กำลังผลิต", 2: "ว่าง", 3: "Alarm" };
  const STATUS = {
    0: { text: "หยุด (Stop)", cls: "st-stop", ico: "■" },
    1: { text: "กำลังผลิต (Run)", cls: "st-run", ico: "▶" },
    2: { text: "ว่าง (Idle)", cls: "st-idle", ico: "⏸" },
    3: { text: "เตือน (Alarm)", cls: "st-alarm", ico: "⚠" },
  };
  const ROLE_COLUMN = {
    status: "machine_status", good_count: "good_count", ng_count: "ng_count", cycle_time_ms: "cycle_time_ms",
    alarm_code: "alarm_code", motor_current_a: "motor_current_a", power_watt: "power_watt", motor_temp_c: "motor_temp_c",
  };

  /** tag_key -> engineering value; rows sent before tags existed still fill role tags from fixed columns */
  function valuesOf(row, tags) {
    if (!row) return {};
    const v = { ...(row.tag_values || {}) };
    for (const t of tags) {
      if (v[t.tag_key] !== undefined || !t.role) continue;
      const col = ROLE_COLUMN[t.role];
      if (col && row[col] !== undefined && row[col] !== null) v[t.tag_key] = typeof row[col] === "boolean" ? (row[col] ? 1 : 0) : Number(row[col]);
    }
    return v;
  }

  function tagState(t, v) {
    if (v === undefined) return "none";
    const hi = num(t.alarm_high), lo = num(t.alarm_low);
    if (hi !== null && v >= hi) return "high";
    if (lo !== null && v <= lo) return "low";
    return "ok";
  }

  function valueText(t, v) {
    if (v === undefined) return "-";
    if (t.data_type === "bool") return v ? "ON" : "OFF";
    if (t.role === "status") return `${fmt(v)} (${STATUS_TH[v] ?? "?"})`;
    return fmt(v, t.decimals || 0);
  }

  function warnHtml(t, v) {
    const st = tagState(t, v);
    if (st === "high") return `<span class="w-warn">⚠ เกิน ${fmt(t.alarm_high, t.decimals)}</span>`;
    if (st === "low") return `<span class="w-warn">⚠ ต่ำกว่า ${fmt(t.alarm_low, t.decimals)}</span>`;
    return "";
  }

  function gaugeSvg(t, v) {
    const min = num(t.min_value) ?? 0, max = num(t.max_value) ?? 100;
    const f = v === undefined || max <= min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));
    const a = Math.PI * (1 - f);
    const x = 60 + 48 * Math.cos(a), y = 60 - 48 * Math.sin(a);
    const st = tagState(t, v);
    const col = st === "high" || st === "low" ? "var(--critical)" : "var(--series-1)";
    const hi = num(t.alarm_high);
    let tick = "";
    if (hi !== null && max > min && hi > min && hi < max) {
      const ah = Math.PI * (1 - (hi - min) / (max - min));
      tick = `<line x1="${60 + 40 * Math.cos(ah)}" y1="${60 - 40 * Math.sin(ah)}" x2="${60 + 56 * Math.cos(ah)}" y2="${60 - 56 * Math.sin(ah)}" stroke="var(--text-secondary)" stroke-width="2"/>`;
    }
    return `<svg viewBox="0 0 120 70" class="gauge" role="img" aria-label="${esc(t.name_th)} ${valueText(t, v)} ${esc(t.unit)}">
      <path d="M12 60 A48 48 0 0 1 108 60" fill="none" stroke="var(--grid)" stroke-width="9" stroke-linecap="round"/>
      ${f > 0 ? `<path d="M12 60 A48 48 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round"/>` : ""}
      ${tick}
      <text x="12" y="69" class="g-min">${fmt(min, 0)}</text><text x="108" y="69" text-anchor="end" class="g-min">${fmt(max, 0)}</text>
    </svg>`;
  }

  /** Inner HTML of one tag widget. view: number | gauge | lamp | chart. chartId: data-chart attribute value. */
  function tagInner(t, v, view, title, chartId) {
    view = view || t.display;
    const head = `<div class="w-head"><span>${esc(title || t.name_th)}</span><code>${esc(t.device)}</code></div>`;
    const val = `${valueText(t, v)} <small>${esc(t.unit)}</small>`;
    if (view === "lamp") {
      return `${head}<div class="w-lamp"><span class="lamp ${v ? "on" : "off"} ${t.device.startsWith("X") ? "in" : ""}" aria-hidden="true"></span><strong>${valueText(t, v)}</strong></div>`;
    }
    if (view === "gauge") return `${head}${gaugeSvg(t, v)}<div class="w-val">${val}</div>${warnHtml(t, v)}`;
    if (view === "chart") {
      return `${head}<div class="w-val sm">${val}</div>${warnHtml(t, v)}<div class="w-chart"><canvas data-chart="${esc(chartId || t.tag_key)}" aria-label="กราฟ ${esc(t.name_th)}"></canvas></div>`;
    }
    return `${head}<div class="w-val">${val}</div>${warnHtml(t, v)}`;
  }

  /** Update only the value/warning of a chart widget (keeps its canvas). */
  function updateChartHead(el, t, v) {
    const valEl = el.querySelector(".w-val");
    if (valEl) valEl.innerHTML = `${valueText(t, v)} <small>${esc(t.unit)}</small>`;
    el.querySelector(".w-warn")?.remove();
    const w = warnHtml(t, v);
    if (w && valEl) valEl.insertAdjacentHTML("afterend", w);
  }

  const timeTick = (v) => new Date(v).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });

  /** [{x, y}] sorted by x → same list with a {x, y: null} break wherever a step is > 3 × the usual (median) step,
   *  so Chart.js (spanGaps: false) leaves a hole instead of a straight line across hours without data. */
  function breakGaps(pts) {
    if (!pts || pts.length < 3) return pts || [];
    const steps = [];
    for (let i = 1; i < pts.length; i++) steps.push(pts[i].x - pts[i - 1].x);
    const step = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
    if (!step) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (steps[i - 1] > 3 * step) out.push({ x: pts[i - 1].x + step, y: null });
      out.push(pts[i]);
    }
    return out;
  }

  /** Small single-series line chart (one axis). */
  function lineChart(canvas, digits, unit) {
    if (!canvas || !window.Chart) return null;
    const series = css("--series-1"), grid = css("--grid");
    return new Chart(canvas, {
      type: "line",
      data: { datasets: [{ data: [], borderColor: series, backgroundColor: series, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2, spanGaps: false }] },
      options: {
        animation: false, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: "nearest", axis: "x", intersect: false },
        scales: {
          x: { type: "linear", grid: { color: grid }, ticks: { maxTicksLimit: 4, callback: timeTick } },
          y: { grid: { color: grid }, ticks: { maxTicksLimit: 4 }, grace: "5%" },
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString("th-TH", { hour12: false }) : "",
            label: (item) => ` ${fmt(item.parsed.y, digits || 0)} ${unit || ""}`,
          } },
        },
      },
    });
  }

  /** Recolour every Chart.js chart after a theme change (dataset "limit" uses the secondary ink). */
  function retheme() {
    if (!window.Chart) return;
    const series = css("--series-1"), grid = css("--grid"), ink = css("--text-secondary");
    Chart.defaults.color = ink;
    Object.values(Chart.instances || {}).forEach((ch) => {
      ch.data.datasets.forEach((d) => {
        if (d.label === "limit") d.borderColor = ink;
        else if (d.label === "max") d.backgroundColor = /^#[0-9a-f]{6}$/i.test(series)            // trend min–max band
          ? `rgba(${parseInt(series.slice(1, 3), 16)}, ${parseInt(series.slice(3, 5), 16)}, ${parseInt(series.slice(5, 7), 16)}, 0.18)` : series;
        else if (d.label !== "min") { d.borderColor = series; d.backgroundColor = series; }
      });
      Object.values(ch.options.scales || {}).forEach((s) => {
        if (s.grid) s.grid.color = grid;
        if (s.ticks) s.ticks.color = ink;
      });
      ch.update("none");
    });
  }

  /** Unified Namespace path (Contract v2 §6): machines.uns_path, or built from site/area/line; null before the migration. */
  const UNS_DEFAULT = { site: "ssru", area: "lab", line: "line1" };
  function uns(m) {
    if (!m) return null;
    if (m.uns_path) return m.uns_path;
    if (!("site" in m)) return null;
    return [m.site || UNS_DEFAULT.site, m.area || UNS_DEFAULT.area, m.line || UNS_DEFAULT.line, m.machine_id].join("/");
  }

  return { esc, css, num, fmt, uns, UNS_DEFAULT, STATUS, STATUS_TH, valuesOf, tagState, valueText, gaugeSvg, tagInner, updateChartHead, lineChart, breakGaps, retheme, timeTick };
})();
