/* Trend page (#trend, ISA-101 L4) + window.TrendChart (also used by the AI drawer for {"type":"trend"} cards).
 * Data: RPC trend_series(p_machine, p_tag_keys[], p_from, p_to, p_source) -> rows (t, tag_key, v_avg, v_min, v_max),
 * ≤ 600 buckets per tag, raw telemetry when still kept, else the 1-minute rollup (Contract v2 §4).
 * Before that RPC exists (old database) it falls back to tag_series per tag (preset ranges only, no min/max band).
 * Form: small multiples — one chart per tag (different units never share an axis), one series per chart,
 * line = average of the bucket, light band = min–max inside the bucket, dashed = warning limits of the tag.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = window.PlcW;
  const { esc, fmt } = W;
  const MAX_TAGS = 4;
  const TR = { sb: null, machines: [], machine: null, tags: [], sel: [], data: null, charts: [], loaded: false, busy: false };

  // ---------------- shared drawing ----------------
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function alpha(color, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (!m) return color;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const spanTick = (span) => (v) => {
    const d = new Date(v);
    return span <= 86400000 ? d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false })
      : d.toLocaleString("th-TH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  };
  // vertical hairline at the hovered x (the crosshair finds the time, the tooltip lists avg / min / max)
  const crosshair = {
    id: "trendCrosshair",
    afterDatasetsDraw(chart) {
      const a = chart.tooltip?.getActiveElements?.();
      if (!a || !a.length) return;
      const x = a[0].element.x, { top, bottom } = chart.chartArea, c = chart.ctx;
      c.save(); c.strokeStyle = css("--ds-text-2"); c.lineWidth = 1; c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(x, top); c.lineTo(x, bottom); c.stroke(); c.restore();
    },
  };

  /** Insert a null point where data is missing (gap > 3 × the usual bucket step), so the line breaks instead of
   *  drawing a straight line across hours without data (e.g. the gateway was off). */
  function withGaps(points) {
    if (points.length < 3) return points;
    const steps = [];
    for (let i = 1; i < points.length; i++) steps.push(points[i].x - points[i - 1].x);
    const sorted = [...steps].sort((a, b) => a - b), step = sorted[Math.floor(sorted.length / 2)] || 0;
    if (!step) return points;
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) {
      if (steps[i - 1] > 3 * step) out.push({ x: points[i - 1].x + step, avg: null, min: null, max: null, gap: true });
      out.push(points[i]);
    }
    return out;
  }

  /** Draw one tag: points [{x, avg, min, max}], meta = plc_tags row. Returns the Chart. */
  function drawOne(canvas, meta, points, span, height) {
    if (!window.Chart) return null;
    points = withGaps(points);
    const series = css("--series-1") || "#257de0", grid = css("--grid") || "#ccc", ink = css("--ds-text-2");
    const d = meta?.decimals ?? 1, unit = meta?.unit || "";
    const hasBand = points.some((p) => !p.gap && (p.min !== p.avg || p.max !== p.avg));
    const lim = (v) => (v === null || v === undefined || !points.length ? [] : [{ x: points[0].x, y: Number(v) }, { x: points[points.length - 1].x, y: Number(v) }]);
    if (height) canvas.parentElement.style.height = height + "px";
    return new Chart(canvas, {
      type: "line",
      data: { datasets: [
        { label: "max", data: points.map((p) => ({ x: p.x, y: p.max })), borderWidth: 0, pointRadius: 0, pointHoverRadius: 0,
          backgroundColor: alpha(series, 0.18), fill: hasBand ? "+1" : false, hidden: !hasBand, spanGaps: false },
        { label: "min", data: points.map((p) => ({ x: p.x, y: p.min })), borderWidth: 0, pointRadius: 0, pointHoverRadius: 0, fill: false, hidden: !hasBand, spanGaps: false },
        { label: "avg", data: points.map((p) => ({ x: p.x, y: p.avg })), borderColor: series, backgroundColor: series, borderWidth: 2,
          pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 2, pointHoverBorderColor: css("--ds-surface") || "#fff", tension: 0.15, spanGaps: false },
        { label: "limit", data: lim(meta?.alarm_high), borderColor: ink, borderWidth: 1, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0 },
        { label: "limit", data: lim(meta?.alarm_low), borderColor: ink, borderWidth: 1, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0 },
      ] },
      options: {
        animation: false, maintainAspectRatio: false, parsing: false, normalized: true,
        interaction: { mode: "index", axis: "x", intersect: false },
        scales: {
          x: { type: "linear", min: points[0]?.x, max: points[points.length - 1]?.x, grid: { color: grid }, ticks: { maxTicksLimit: 7, callback: spanTick(span) } },
          y: { grid: { color: grid }, ticks: { maxTicksLimit: 5 }, grace: "5%" },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            filter: (it) => it.dataset.label === "avg",
            callbacks: {
              title: (items) => (items.length ? new Date(items[0].parsed.x).toLocaleString("th-TH", { hour12: false }) : ""),
              label: (it) => {
                const p = points[it.dataIndex];
                return p && !p.gap ? ` เฉลี่ย ${fmt(p.avg, d)} ${unit}` + (hasBand ? `  (ต่ำสุด ${fmt(p.min, d)} · สูงสุด ${fmt(p.max, d)})` : "") : "";
              },
            },
          },
        },
      },
      plugins: [crosshair],
    });
  }

  /** {tag_key: [{x, avg, min, max}]} from trend_series rows (or the tag_series fallback). */
  async function fetchSeries(sb, machine, keys, from, to, source) {
    const { data, error } = await sb.rpc("trend_series", { p_machine: machine, p_tag_keys: keys, p_from: from.toISOString(), p_to: to.toISOString(), p_source: source || null });
    const out = Object.fromEntries(keys.map((k) => [k, []]));
    if (!error) {
      for (const r of data || []) {
        if (!out[r.tag_key] || r.v_avg === null) continue;
        out[r.tag_key].push({ x: new Date(r.t).getTime(), avg: Number(r.v_avg), min: Number(r.v_min ?? r.v_avg), max: Number(r.v_max ?? r.v_avg) });
      }
      Object.values(out).forEach((a) => a.sort((p, q) => p.x - q.x));
      return { series: out, fallback: false };
    }
    // older database: tag_series(machine, tag, minutes, source), up to now, average only
    console.warn("trend_series unavailable, using tag_series:", error.message);
    const minutes = Math.max(5, Math.round((to - from) / 60000));
    await Promise.all(keys.map(async (k) => {
      const r = await sb.rpc("tag_series", { p_machine_id: machine, p_tag_key: k, p_minutes: minutes, p_source: source || null });
      if (r.error) throw r.error;
      out[k] = (r.data || []).filter((p) => p.value !== null && new Date(p.bucket) >= from)
        .map((p) => ({ x: new Date(p.bucket).getTime(), avg: Number(p.value), min: Number(p.value), max: Number(p.value) }));
    }));
    return { series: out, fallback: true };
  }

  const stats = (pts) => {
    if (!pts.length) return null;
    let mn = Infinity, mx = -Infinity, s = 0;
    for (const p of pts) { mn = Math.min(mn, p.min); mx = Math.max(mx, p.max); s += p.avg; }
    return { min: mn, max: mx, avg: s / pts.length };
  };
  function panelHtml(meta, key, pts, compact) {
    const st = stats(pts), d = meta?.decimals ?? 1, u = esc(meta?.unit || "");
    return `<figure class="ds-panel ds-chart-panel${compact ? " compact" : ""}">
      <figcaption class="ds-panel-head"><h2>${esc(meta?.name_th || key)} <code class="ds-hint">${esc(meta?.device || key)}</code>${u ? ` <small class="ds-hint">${u}</small>` : ""}</h2>
        <div class="ds-panel-tools ds-hint">${st ? `เฉลี่ย <b class="ds-num">${fmt(st.avg, d)}</b> · ต่ำสุด <b class="ds-num">${fmt(st.min, d)}</b> · สูงสุด <b class="ds-num">${fmt(st.max, d)}</b>` : "ไม่มีข้อมูลในช่วงนี้"}</div></figcaption>
      <div class="ds-chart-box">${pts.length ? `<canvas aria-label="กราฟ ${esc(meta?.name_th || key)} ย้อนหลัง"></canvas>` : `<div class="ds-empty">ไม่มีข้อมูลของขานี้ในช่วงที่เลือก</div>`}</div>
    </figure>`;
  }

  const tagCache = new Map();
  async function tagsOf(sb, machine) {
    if (!tagCache.has(machine)) {
      const { data } = await sb.from("plc_tags").select("*").eq("machine_id", machine).order("sort_order");
      tagCache.set(machine, data || []);
    }
    return tagCache.get(machine);
  }

  /** For the AI drawer: draw a {"type":"trend"} block into el. */
  async function drawBlock(el, sb, block) {
    const to = new Date(), from = new Date(to.getTime() - block.minutes * 60000);
    el.innerHTML = `<div class="ds-hint">กำลังโหลดกราฟ…</div>`;
    try {
      const metas = await tagsOf(sb, block.machine_id);
      const { series } = await fetchSeries(sb, block.machine_id, block.tag_keys, from, to, null);
      el.innerHTML = `<div class="ds-hint">${esc(block.machine_id)} · ${block.minutes >= 1440 ? `${fmt(block.minutes / 1440, 0)} วัน` : block.minutes >= 60 ? `${fmt(block.minutes / 60, 1)} ชั่วโมง` : `${block.minutes} นาที`}ล่าสุด · <a href="#trend">เปิดในหน้า Trend</a></div>` +
        block.tag_keys.map((k) => panelHtml(metas.find((t) => t.tag_key === k), k, series[k], true)).join("");
      el.querySelectorAll("canvas").forEach((cv, i) => {
        const k = block.tag_keys.filter((x) => series[x].length)[i];
        drawOne(cv, metas.find((t) => t.tag_key === k), series[k], to - from, 140);
      });
    } catch (e) {
      el.innerHTML = `<div class="ds-hint">วาดกราฟไม่ได้: ${esc(e.message || e)}</div>`;
    }
  }
  window.TrendChart = { drawBlock, fetchSeries, drawOne };

  // ---------------- page ----------------
  window.addEventListener("plc:context", (e) => {
    const first = !TR.sb;
    Object.assign(TR, { sb: e.detail.sb, machines: e.detail.machines || [] });
    if (first || !TR.machine) TR.machine = e.detail.machine?.machine_id;
    $("tr-machine").innerHTML = TR.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    $("tr-machine").value = TR.machine || "";
    tagCache.clear();
    if (window.__plcPage === "trend") loadTags();
  });
  window.addEventListener("plc:tab", (e) => { if (e.detail === "trend" && TR.sb && !TR.loaded) loadTags(); });
  window.addEventListener("plc:logout", () => { TR.sb = null; TR.loaded = false; destroy(); });

  async function loadTags() {
    TR.loaded = true;
    TR.tags = (await tagsOf(TR.sb, TR.machine)).filter((t) => t.enabled);
    const keep = TR.sel.filter((k) => TR.tags.some((t) => t.tag_key === k));
    TR.sel = keep.length ? keep : TR.tags.filter((t) => ["motor_current_a", "motor_temp_c"].includes(t.role)).map((t) => t.tag_key).slice(0, 2);
    if (!TR.sel.length) TR.sel = TR.tags.filter((t) => t.data_type !== "bool").slice(0, 2).map((t) => t.tag_key);
    renderPick();
    load();
  }
  function renderPick() {
    const full = TR.sel.length >= MAX_TAGS;
    $("tr-tag-list").innerHTML = TR.tags.length ? TR.tags.map((t) => {
      const on = TR.sel.includes(t.tag_key);
      return `<label class="ds-chip-check${on ? " is-on" : ""}"><input type="checkbox" value="${esc(t.tag_key)}" ${on ? "checked" : ""} ${!on && full ? "disabled" : ""}>
        ${esc(t.name_th)} <code>${esc(t.device)}</code></label>`;
    }).join("") : `<span class="ds-hint">เครื่องนี้ยังไม่มีขา PLC</span>`;
    $("tr-tags").querySelector("legend").textContent = `ขา PLC (เลือกได้ไม่เกิน ${MAX_TAGS} · เลือกแล้ว ${TR.sel.length})`;
  }
  $("tr-tag-list").addEventListener("change", (e) => {
    const k = e.target.value;
    if (e.target.checked) { if (TR.sel.length < MAX_TAGS) TR.sel.push(k); } else TR.sel = TR.sel.filter((x) => x !== k);
    renderPick();
  });
  $("tr-machine").addEventListener("change", () => { TR.machine = $("tr-machine").value; TR.sel = []; loadTags(); });
  const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $("tr-range").addEventListener("change", () => {
    const custom = $("tr-range").value === "custom";
    $("tr-custom").hidden = !custom;
    if (custom && !$("tr-from").value) { const now = new Date(); $("tr-to").value = toLocalInput(now); $("tr-from").value = toLocalInput(new Date(now - 86400000)); }
    if (!custom) load();
  });
  $("tr-source").addEventListener("change", load);
  $("tr-load").addEventListener("click", load);

  function rangeNow() {
    if ($("tr-range").value === "custom") {
      const from = new Date($("tr-from").value), to = new Date($("tr-to").value);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return { error: "ช่วงเวลาไม่ถูกต้อง: เวลาเริ่มต้องก่อนเวลาสิ้นสุด" };
      if (to - from > 93 * 86400000) return { error: "เลือกได้ไม่เกิน 93 วันต่อครั้ง" };
      return { from, to };
    }
    const to = new Date();
    return { from: new Date(to.getTime() - Number($("tr-range").value) * 60000), to };
  }
  function destroy() { TR.charts.forEach((c) => c?.destroy()); TR.charts = []; }

  async function load() {
    if (!TR.sb || !TR.machine || TR.busy) return;
    const r = rangeNow();
    if (r.error) { $("tr-note").textContent = r.error; return; }
    if (!TR.sel.length) { destroy(); $("tr-charts").innerHTML = `<div class="ds-empty">เลือกขา PLC อย่างน้อย 1 ขา</div>`; $("tr-csv").disabled = true; return; }
    TR.busy = true;
    $("tr-charts").classList.add("is-loading");                 // keep the old frame while loading
    $("tr-load").classList.add("is-busy");
    try {
      const { series, fallback } = await fetchSeries(TR.sb, TR.machine, [...TR.sel], r.from, r.to, $("tr-source").value);
      TR.data = { series, from: r.from, to: r.to, keys: [...TR.sel], fallback };
      render();
    } catch (e) {
      $("tr-note").textContent = "โหลดข้อมูลไม่ได้: " + (e.message || e);
    } finally {
      TR.busy = false;
      $("tr-charts").classList.remove("is-loading");
      $("tr-load").classList.remove("is-busy");
    }
  }

  function render() {
    const { series, from, to, keys, fallback } = TR.data;
    destroy();
    const meta = (k) => TR.tags.find((t) => t.tag_key === k);
    const n = keys.reduce((s, k) => s + series[k].length, 0);
    const t = (d) => d.toLocaleString("th-TH", { hour12: false, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    $("tr-note").textContent = `${TR.machine} · ${t(from)} – ${t(to)} · ${n.toLocaleString("th-TH")} จุด` +
      (fallback ? " · ฐานข้อมูลยังไม่มี trend_series: แสดงค่าเฉลี่ยอย่างเดียว ไม่มีแถบต่ำสุด–สูงสุด" : " · เส้น = ค่าเฉลี่ย · แถบจาง = ต่ำสุด–สูงสุดในช่วงย่อย · เส้นประ = เกณฑ์เตือน");
    $("tr-charts").innerHTML = keys.map((k) => panelHtml(meta(k), k, series[k])).join("");
    const withData = keys.filter((k) => series[k].length);
    $("tr-charts").querySelectorAll("canvas").forEach((cv, i) => TR.charts.push(drawOne(cv, meta(withData[i]), series[withData[i]], to - from)));
    $("tr-csv").disabled = !n;
    if (!$("tr-table-wrap").hidden) renderTable();
  }

  // ---------------- table view (every value reachable without hovering) ----------------
  function renderTable() {
    const wrap = $("tr-table-wrap");
    if (!TR.data) { wrap.innerHTML = `<div class="ds-empty">ยังไม่มีข้อมูล</div>`; return; }
    const { series, keys } = TR.data;
    const xs = [...new Set(keys.flatMap((k) => series[k].map((p) => p.x)))].sort((a, b) => b - a).slice(0, 600);
    const idx = Object.fromEntries(keys.map((k) => [k, new Map(series[k].map((p) => [p.x, p]))]));
    const meta = (k) => TR.tags.find((t) => t.tag_key === k);
    wrap.innerHTML = `<table class="ds-table"><thead><tr><th>เวลา</th>${keys.map((k) => `<th class="num">${esc(meta(k)?.name_th || k)} ${meta(k)?.unit ? `(${esc(meta(k).unit)})` : ""}<div class="ds-hint">เฉลี่ย (ต่ำสุด–สูงสุด)</div></th>`).join("")}</tr></thead><tbody>
      ${xs.map((x) => `<tr><td class="num">${new Date(x).toLocaleString("th-TH", { hour12: false })}</td>${keys.map((k) => {
        const p = idx[k].get(x), d = meta(k)?.decimals ?? 1;
        return `<td class="num">${p ? `${fmt(p.avg, d)} <span class="ds-hint">(${fmt(p.min, d)}–${fmt(p.max, d)})</span>` : "-"}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table>${xs.length >= 600 ? `<p class="ds-hint" style="padding:8px">แสดง 600 แถวล่าสุด · ข้อมูลครบอยู่ใน CSV</p>` : ""}`;
  }
  $("tr-table").addEventListener("click", () => {
    const show = $("tr-table-wrap").hidden;
    $("tr-table-wrap").hidden = !show;
    $("tr-table").setAttribute("aria-pressed", show ? "true" : "false");
    $("tr-table").textContent = show ? "ซ่อนตาราง" : "ดูเป็นตาราง";
    if (show) renderTable();
  });

  // ---------------- CSV (long format, one row per bucket and tag) ----------------
  $("tr-csv").addEventListener("click", () => {
    if (!TR.data) return;
    const { series, keys, from, to } = TR.data;
    const cell = (v) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = ["time_utc,machine_id,tag_key,name,device,unit,avg,min,max"];
    for (const k of keys) {
      const m = TR.tags.find((t) => t.tag_key === k);
      for (const p of series[k]) lines.push([new Date(p.x).toISOString(), TR.machine, k, m?.name_th, m?.device, m?.unit, p.avg, p.min, p.max].map(cell).join(","));
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const stamp = (d) => d.toISOString().slice(0, 16).replace(/[:T]/g, "-") + "Z";
    a.download = `trend_${TR.machine}_${stamp(from)}_${stamp(to)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
})();
