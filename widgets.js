/* Shared widget helpers for the PLC page (plc.js) and the user dashboards (dash.js).
 * Pure rendering: values in, HTML out. Charts follow the theme through PlcW.retheme().
 */
window.PlcW = (() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "-"
    : Number(v).toLocaleString(I18n.locale, { minimumFractionDigits: d, maximumFractionDigits: d }));

  const STATUS_TH = { 0: $t("หยุด"), 1: $t("กำลังทำงาน"), 2: $t("ว่าง"), 3: "Alarm" };
  const STATUS = {
    0: { text: $t("หยุด (Stop)"), cls: "st-stop", ico: "■" },
    1: { text: $t("กำลังทำงาน (Run)"), cls: "st-run", ico: "▶" },
    2: { text: $t("ว่าง (Idle)"), cls: "st-idle", ico: "⏸" },
    3: { text: $t("เตือน (Alarm)"), cls: "st-alarm", ico: "⚠" },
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
    if (st === "high") return $t`<span class="w-warn">⚠ เกิน ${fmt(t.alarm_high, t.decimals)}</span>`;
    if (st === "low") return $t`<span class="w-warn">⚠ ต่ำกว่า ${fmt(t.alarm_low, t.decimals)}</span>`;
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

  function barSvg(t, v) {
    const min = num(t.min_value) ?? 0, max = num(t.max_value) ?? 100;
    const f = v === undefined || max <= min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));
    const st = tagState(t, v);
    const col = st === "high" || st === "low" ? "var(--critical)" : "var(--series-1)";
    const pct = Math.round(f * 100);
    return `<div class="w-bar" role="meter" aria-valuenow="${v ?? 0}" aria-valuemin="${min}" aria-valuemax="${max}" aria-label="${esc(t.name_th)}">
      <div class="w-bar-track"><div class="w-bar-fill" style="width:${pct}%;background:${col}"></div></div>
      <div class="w-bar-scale"><span>${fmt(min, 0)}</span><span>${pct}%</span><span>${fmt(max, 0)} ${esc(t.unit || "")}</span></div>
    </div>`;
  }

  function tankSvg(t, v) {
    const min = num(t.min_value) ?? 0, max = num(t.max_value) ?? 100;
    const f = v === undefined || max <= min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));
    const st = tagState(t, v);
    const col = st === "high" || st === "low" ? "var(--critical)" : "var(--series-1)";
    const fillH = Math.round(f * 76), fillY = 86 - fillH;
    return `<svg viewBox="0 0 96 100" class="w-tank" role="img" aria-label="${esc(t.name_th)} ${Math.round(f * 100)}%">
      <rect x="20" y="10" width="52" height="76" rx="8" fill="var(--surface-2)" stroke="var(--border)" stroke-width="2.5"/>
      <clipPath id="tk-${esc(t.tag_key || "x")}"><rect x="21.5" y="11.5" width="49" height="73" rx="6.5"/></clipPath>
      <rect x="21.5" y="${fillY}" width="49" height="${fillH + 2}" fill="${col}" fill-opacity="0.72" clip-path="url(#tk-${esc(t.tag_key || "x")})"/>
      <line x1="74" y1="14" x2="80" y2="14" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="74" y1="48" x2="79" y2="48" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <line x1="74" y1="84" x2="80" y2="84" stroke="var(--text-secondary)" stroke-width="1.2"/>
      <text x="46" y="54" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text-primary)">${Math.round(f * 100)}%</text>
      <text x="46" y="98" text-anchor="middle" font-size="9" fill="var(--text-secondary)">${fmt(min, 0)}–${fmt(max, 0)} ${esc(t.unit || "")}</text>
    </svg>`;
  }

  /** Inner HTML of one tag widget. view: number | gauge | bar | tank | lamp | chart | bar_chart | area_chart. */
  function tagInner(t, v, view, title, chartId) {
    view = view || t.display;
    const devCode = t.device ? `<code>${esc(t.device)}</code>` : "";
    const head = `<div class="w-head"><span>${esc(title || t.name_th)}</span>${devCode}</div>`;
    const val = `${valueText(t, v)} <small>${esc(t.unit || "")}</small>`;
    if (view === "lamp") {
      return `${head}<div class="w-lamp"><span class="lamp ${v ? "on" : "off"} ${(t.device || "").startsWith("X") ? "in" : ""}" aria-hidden="true"></span><strong>${valueText(t, v)}</strong></div>`;
    }
    if (view === "gauge") return `${head}${gaugeSvg(t, v)}<div class="w-val">${val}</div>${warnHtml(t, v)}`;
    if (view === "bar") return `${head}<div class="w-val sm">${val}</div>${barSvg(t, v)}${warnHtml(t, v)}`;
    if (view === "tank") return `${head}<div class="w-tank-wrap">${tankSvg(t, v)}<div><div class="w-val sm">${val}</div>${warnHtml(t, v)}</div></div>`;
    if (view === "chart" || view === "bar_chart" || view === "area_chart") {
      return $t`${head}<div class="w-val sm">${val}</div>${warnHtml(t, v)}<div class="w-chart"><canvas data-chart="${esc(chartId || t.tag_key)}" data-ctype="${esc(view)}" aria-label="กราฟ ${esc(t.name_th)}"></canvas></div>`;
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

  const timeTick = (v) => new Date(v).toLocaleTimeString(I18n.locale, { hour: "2-digit", minute: "2-digit", hour12: false });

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

  /** Small single-series chart (line, area_chart, or bar_chart). */
  function lineChart(canvas, digits, unit, kind = "chart") {
    if (!canvas || !window.Chart) return null;
    const series = css("--series-1") || "#257de0", grid = css("--grid") || "#e2e6ea";
    const isBar = kind === "bar_chart", isArea = kind === "area_chart";
    const fillBg = isArea && /^#[0-9a-f]{6}$/i.test(series)
      ? `rgba(${parseInt(series.slice(1, 3), 16)}, ${parseInt(series.slice(3, 5), 16)}, ${parseInt(series.slice(5, 7), 16)}, 0.18)`
      : series;
    return new Chart(canvas, {
      type: isBar ? "bar" : "line",
      data: { datasets: [{ data: [], borderColor: series, backgroundColor: isBar ? series : fillBg, fill: isArea, borderWidth: isBar ? 0 : 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2, spanGaps: false }] },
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
            title: (items) => items.length ? new Date(items[0].parsed.x).toLocaleTimeString(I18n.locale, { hour12: false }) : "",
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

  return { esc, css, num, fmt, uns, UNS_DEFAULT, STATUS, STATUS_TH, valuesOf, tagState, valueText, gaugeSvg, barSvg, tankSvg, tagInner, updateChartHead, lineChart, breakGaps, retheme, timeTick };
})();
