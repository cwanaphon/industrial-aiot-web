/* Export window (Ctrl+E): the user chooses the data, machines, values, time range, interval, layout and file format.
 *   Export.open({ kind, machines, keys, minutes, from, to, source })   every export button of the site opens it with its own choice
 * Data is read with the account's own rights (RLS): telemetry (every record), telemetry_1m (from 1 minute up), anomalies,
 * report_summary, and the design that is open. The file is made in the browser (export_file.js); nothing is sent anywhere.
 */
window.Export = (() => {
  "use strict";
  const { esc } = DS, F = window.ExportFile, KEY = "plc.export", PAGE = 1000, MAX_ROWS = 200000;

  // ---------------- values that can be chosen ----------------
  const KINDS = [["values", $t("ค่าจากบอร์ด")], ["alarms", "Alarm"], ["report", $t("สรุปรายบอร์ด")], ["shift", $t("สรุปรายกะ")], ["io", $t("ผังการต่อขา")]];
  /** columns every machine has, besides its own tags: key, name, unit, how an interval is summed up (else as chosen) */
  const FIXED = [["machine_status", $t("สถานะบอร์ด"), "", "last"], ["good_count", $t("ชิ้นงานดี"), "", "last"], ["ng_count", $t("ชิ้นงานเสีย"), "", "last"], ["cycle_time_ms", $t("รอบเวลา"), "ms"],
    ["alarm_code", $t("รหัส Alarm"), "", "max"], ["motor_current_a", $t("กระแสมอเตอร์"), "A"], ["power_watt", $t("กำลังไฟ"), "W"], ["motor_temp_c", $t("อุณหภูมิมอเตอร์"), "°C"]];
  const RAW_ONLY = [["source", $t("แหล่งข้อมูล")], ["received_at", $t("เวลาที่คลาวด์ได้รับ")], ["is_buffered", $t("ส่งย้อนหลัง")]];
  const ALARM = [["detected_at", $t("เวลา")], ["machine_id", $t("บอร์ด")], ["priority", $t("ระดับ")], ["severity", $t("ความรุนแรง")], ["event_type", $t("ชนิด")], ["summary", $t("รายละเอียด")],
    ["ai_diagnosis_th", $t("คำวินิจฉัยของ AI")], ["resolved", $t("ปิดแล้ว")], ["source", $t("แหล่งข้อมูล")]];
  const hours = (s) => (s == null ? null : +(s / 3600).toFixed(3));
  const REPORT = [["name", $t("ชื่อบอร์ด"), (s, m) => m.machine_name], ["run_h", $t("เดิน (ชม.)"), (s) => hours(s.time_s?.run)], ["idle_h", $t("ว่าง (ชม.)"), (s) => hours(s.time_s?.idle)],
    ["alarm_h", $t("Alarm (ชม.)"), (s) => hours(s.time_s?.alarm)], ["stop_h", $t("หยุด (ชม.)"), (s) => hours(s.time_s?.stop)],
    ["oee", "OEE %", (s) => s.oee?.oee_pct], ["a", "A %", (s) => s.oee?.availability_pct], ["p", "P %", (s) => s.oee?.performance_pct], ["q", "Q %", (s) => s.oee?.quality_pct],
    ["good", $t("ดี"), (s) => s.oee?.good], ["ng", $t("เสีย"), (s) => s.oee?.ng], ["kwh", "kWh", (s) => s.energy?.energy_kwh], ["cost", $t("ค่าไฟ (บาท)"), (s) => s.energy?.cost_thb], ["co2", "kgCO₂e", (s) => s.energy?.co2_kg]];
  const SHIFT = [["shift", $t("กะ"), (s) => s.name], ["from", $t("เริ่ม"), (s) => new Date(s.from)], ["to", $t("จบ"), (s) => new Date(s.to)], ...REPORT.slice(1), ["alarms", "Alarm", (s) => s.alarms]];
  const IO = [["device", $t("อุปกรณ์")], ["name", $t("ชื่อ")], ["key", $t("คีย์")], ["pin", $t("ขาของอุปกรณ์")], ["to", $t("ต่อกับ")], ["gpio", "GPIO"]];
  const STEPS = [[0, $t("ทุกค่าที่บันทึก")], [60, $t`${1} นาที`], [300, $t`${5} นาที`], [900, $t`${15} นาที`], [3600, $t`${1} ชั่วโมง`], [28800, $t`${8} ชั่วโมง`], [86400, $t`${1} วัน`]];
  const RANGES = [[60, $t`${1} ชั่วโมง`], [480, $t`${8} ชั่วโมง`], [1440, $t`${24} ชั่วโมง`], [10080, $t`${7} วัน`], [43200, $t`${30} วัน`], ["custom", $t("กำหนดเอง")]];
  const FIRST = { kind: "values", machines: [], keys: {}, range: "1440", from: "", to: "", step: "60", agg: ["avg"], source: "", layout: "wide", head: "name", format: "xlsx", sep: ",", dec: ".", time: "local", digits: "" };

  // ---------------- reading ----------------
  async function pages(query, onRows, stop) {
    for (let at = 0; ; at += PAGE) {
      const { data, error } = await query().range(at, at + PAGE - 1);
      if (error) throw error;
      if (stop()) throw new Error($t("ยกเลิก"));
      onRows(data || []);
      if (!data || data.length < PAGE) return false;
      if (at + PAGE >= MAX_ROWS) return true;                // there may be more
    }
  }
  const num = (v) => (v === true ? 1 : v === false ? 0 : v === null || v === undefined || v === "" || Number.isNaN(+v) ? null : +v);
  /** start of the interval in local time, so that "1 day" is the calendar day here */
  const floor = (ms, step) => { const off = new Date(ms).getTimezoneOffset() * 60000, s = step * 1000; return Math.floor((ms - off) / s) * s + off; };

  /** sums up records or 1-minute rows per interval */
  function reducer(step, keys) {
    const map = new Map();
    return {
      map,
      add(ms, weight, values, mins, maxs) {
        const t = floor(ms, step);
        let row = map.get(t);
        if (!row) map.set(t, row = {});
        for (const k of keys) {
          const v = num(values[k]);
          if (v === null) continue;
          const c = row[k] ||= { s: 0, w: 0, min: Infinity, max: -Infinity, last: v, at: -Infinity };
          c.s += v * weight; c.w += weight;
          c.min = Math.min(c.min, num(mins?.[k]) ?? v); c.max = Math.max(c.max, num(maxs?.[k]) ?? v);
          if (ms >= c.at) { c.at = ms; c.last = v; }
        }
      },
      get(row, k, how) { const c = row[k]; return !c ? null : how === "last" ? c.last : how === "max" ? c.max : how === "min" ? c.min : c.s / c.w; },
    };
  }
  const howOf = (c) => (c.bool ? "last" : c.how || "");      // "" = as the user chose
  async function readValues(sb, o, stop, say) {
    const { from, to } = o, step = +o.step, meta = new Map(o.columns.map((c) => [c.key, c])), out = [];
    const fixed = o.keys.filter((k) => !meta.get(k).tag), tags = o.keys.filter((k) => meta.get(k).tag).map((k) => k.slice(4));
    const flat = (r, t) => { const v = {}; for (const k of fixed) v[k] = r[k]; for (const k of tags) v["tag:" + k] = t?.[k]; return v; };
    const cols = (...own) => [...new Set([...own, ...fixed])].join(",");
    const query = (table, select, col, m, a, b, then) => () => {
      let q = sb.from(table).select(select).eq("machine_id", m).gte(col, a.toISOString()).lt(col, b.toISOString());
      if (o.source) q = q.eq("source", o.source);
      return q.order(col).order(then);
    };
    const raw = cols("recorded_at", ...(tags.length ? ["tag_values"] : []));
    let cut = false, read = 0;
    for (const m of o.machines) {
      if (!step) {
        cut = await pages(query("telemetry", raw, "recorded_at", m, from, to, "id"), (rows) => {
          for (const r of rows) out.push({ t: new Date(r.recorded_at), m, v: flat(r, r.tag_values) });
          say(read += rows.length);
        }, stop) || cut;
        continue;
      }
      const R = reducer(step, o.keys);
      let last = null;
      cut = await pages(query("telemetry_1m", cols("bucket", "n", ...(tags.length ? ["tag_values", "tag_min", "tag_max"] : [])), "bucket", m, from, to, "source"), (rows) => {
        for (const r of rows) { R.add(Date.parse(r.bucket), r.n || 1, flat(r, r.tag_values), flat({}, r.tag_min), flat({}, r.tag_max)); last = r.bucket; }
        say(read += rows.length);
      }, stop) || cut;
      // the newest minutes are not summed up yet: they come from the records
      const rest = new Date(last ? Date.parse(last) + 60000 : +from);
      if (rest < to) cut = await pages(query("telemetry", raw, "recorded_at", m, rest, to, "id"), (rows) => { for (const r of rows) R.add(Date.parse(r.recorded_at), 1, flat(r, r.tag_values)); say(read += rows.length); }, stop) || cut;
      for (const t of [...R.map.keys()].sort((a, b) => a - b)) {
        const v = {}, row = R.map.get(t);
        for (const k of o.keys) { const how = howOf(meta.get(k)); if (how) v[k] = R.get(row, k, how); else for (const a of o.agg) v[`${k}|${a}`] = R.get(row, k, a); }
        out.push({ t: new Date(t), m, v });
      }
    }
    return { out, cut };
  }
  /** the table of the file: { head, keys, rows } */
  function layOut(o, out) {
    const AGG = { avg: $t("เฉลี่ย"), min: $t("ต่ำสุด"), max: $t("สูงสุด") }, step = +o.step, digits = o.digits === "" ? 4 : +o.digits, byKey = o.head === "key";
    const name = (c) => (byKey ? c.key.replace("tag:", "") : o.head === "device" && c.device ? c.device : c.name + (c.unit ? ` (${c.unit})` : ""));
    const cols = o.keys.map((k) => o.columns.find((c) => c.key === k)).flatMap((c) => (!step || howOf(c) ? [{ c, id: c.key, agg: "" }] : o.agg.map((a) => ({ c, id: `${c.key}|${a}`, agg: a }))));
    const value = (r, d) => { const v = r.v[d.id]; return d.c.key === "received_at" && v ? new Date(v) : typeof v === "number" ? +v.toFixed(digits) : v ?? null; };
    const title = (key, th) => (byKey ? key : th);
    const start = [["time", $t("เวลา")], ["machine_id", $t("บอร์ด")]];
    if (o.layout === "long") {
      const list = [...start, ["tag", $t("ค่า")], ["unit", $t("หน่วย")], ...(step ? [["aggregate", $t("แบบคำนวณ")]] : []), ["value", $t("ตัวเลข")]], rows = [];
      for (const r of out) for (const d of cols) { const v = value(r, d); if (v !== null) rows.push([r.t, r.m, name(d.c), d.c.unit || "", ...(step ? [d.agg || howOf(d.c)] : []), v]); }
      return { head: list.map(([k, t]) => title(k, t)), keys: list.map(([k]) => k), rows };
    }
    return { head: [...start.map(([k, t]) => title(k, t)), ...cols.map((d) => name(d.c) + (d.agg && o.agg.length > 1 ? (byKey ? "_" + d.agg : " " + AGG[d.agg]) : ""))],
      keys: [...start.map(([k]) => k), ...cols.map((d) => d.id.replace("tag:", "").replace("|", "_"))], rows: out.map((r) => [r.t, r.m, ...cols.map((d) => value(r, d))]) };
  }
  const nameOf = (B, p) => (B.PARTS[p.type] || B.PLC.devices[p.key] || {}).name || p.type || p.key;
  /** every wire of the design that is open */
  function wiring(B) {
    const U = B.st.mode === "board" ? B.curBoard() : null, out = [];
    for (const p of U ? B.st.parts : B.st.plcDesign?.devices || []) {
      const tags = p.tags || [], name = tags.map((t) => t.name).filter(Boolean).join(", ") || p.name || "", key = tags.map((t) => t.key).filter(Boolean).join(", ");
      for (const [pin, to] of Object.entries(p.wires || {})) if (to) { const h = U?.HEADER.get(to); out.push({ device: nameOf(B, p), name, key, pin, to: h ? h.label : String(to), gpio: h?.gpio ?? null }); }
    }
    return out;
  }
  async function build(sb, o, stop = () => false, say = () => {}) {
    const pick = (list) => list.filter(([k]) => o.keys.includes(k)), titles = (cols) => cols.map(([k, t]) => (o.head === "key" ? k : t));
    if (o.kind === "alarms") {
      const cols = pick(ALARM), rows = [];
      const cut = await pages(() => {
        let q = sb.from("anomalies").select(cols.map(([k]) => k).join(",")).in("machine_id", o.machines).gte("detected_at", o.from.toISOString()).lt("detected_at", o.to.toISOString());
        if (o.source) q = q.eq("source", o.source);
        return q.order("detected_at").order("id");
      }, (page) => { for (const r of page) rows.push(cols.map(([k]) => (k === "detected_at" ? new Date(r[k]) : r[k]))); say(rows.length); }, stop);
      return { head: titles(cols), keys: cols.map(([k]) => k), rows, cut };
    }
    if (o.kind === "report" || o.kind === "shift") {
      const cols = pick(o.kind === "shift" ? SHIFT : REPORT), list = o.all.filter((m) => o.machines.includes(m.machine_id));
      const sums = await Promise.all(list.map((m) => sb.rpc("report_summary", { p_machine_id: m.machine_id, p_from: o.from.toISOString(), p_to: o.to.toISOString(), p_source: o.source || null })));
      const bad = sums.find((s) => s.error);
      if (bad) throw bad.error;
      return { head: titles([["machine_id", $t("บอร์ด")], ...cols]), keys: ["machine_id", ...cols.map(([k]) => k)], rows: list.flatMap((m, i) => (o.kind === "shift" ? sums[i].data?.shifts || [] : [sums[i].data || {}]).map((s) => [m.machine_id, ...cols.map(([, , f]) => f(s, m) ?? null)])) };
    }
    if (o.kind === "io") { const cols = pick(IO); return { head: titles(cols), keys: cols.map(([k]) => k), rows: wiring(window.Builder).map((r) => cols.map(([k]) => r[k] ?? null)) }; }
    const { out, cut } = await readValues(sb, o, stop, say);
    return { ...layOut(o, out), cut };
  }

  // ---------------- window ----------------
  let d = null, o = null, columns = [], run = 0;
  const q = (s) => d.querySelector(s), count = (n) => n.toLocaleString(I18n.locale);
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } };
  const store = (patch) => { try { localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...patch })); } catch { /* blocked: only this time */ } };
  const options = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(t)}</option>`).join("");
  const toInput = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  async function loadColumns() {
    const list = (src) => src.map(([key, name, unit, how]) => ({ key, name, unit: typeof unit === "string" ? unit : "", how: how || "" }));
    if (o.kind !== "values") return list({ alarms: ALARM, report: REPORT, shift: SHIFT, io: IO }[o.kind]);
    const sb = window.Project?.sb, tags = new Map();
    if (sb && o.machines.length) {
      const { data, error } = await sb.from("plc_tags").select("*").in("machine_id", o.machines).order("sort_order");
      if (error) DS.toast($t("อ่านรายการแท็กไม่ได้: ") + error.message, "error", 6000);
      for (const t of data || []) if (!tags.has(t.tag_key)) tags.set(t.tag_key, { key: "tag:" + t.tag_key, name: t.name_th || t.tag_key, device: t.device, unit: t.unit || "", bool: t.data_type === "bool", tag: true });
    }
    return [...tags.values(), ...list(FIXED), ...(+o.step ? [] : list(RAW_ONLY))];
  }
  const chosen = () => { const have = o.keys[o.kind]; return columns.filter((c) => (have ? have.includes(c.key) : o.kind !== "values" || c.tag)).map((c) => c.key); };
  function settings() {
    const custom = o.range === "custom", now = new Date();
    return { ...o, keys: chosen(), columns, from: custom ? new Date(o.from) : new Date(now - +o.range * 60000), to: custom ? new Date(o.to) : now, all: window.Shell.machines };
  }
  function problem(s) {
    if (!s.keys.length) return $t("เลือกค่าอย่างน้อย 1 ค่า");
    if (s.kind === "io") return "";
    if (!window.Project?.sb) return $t("เข้าสู่ระบบก่อน");
    if (!s.machines.length) return $t("เลือกบอร์ดอย่างน้อย 1 บอร์ด");
    if (s.kind === "values" && +s.step && !s.agg.length) return $t("เลือกแบบคำนวณอย่างน้อย 1 แบบ");
    return s.from < s.to ? "" : $t("เวลาเริ่มต้องก่อนเวลาสิ้นสุด");
  }
  function drawKeys() {
    const find = q("#ex-q").value.trim().toLowerCase(), on = new Set(chosen());
    q("#ex-keys").innerHTML = columns.filter((c) => `${c.name} ${c.key} ${c.device || ""}`.toLowerCase().includes(find))
      .map((c) => `<label><input type="checkbox" data-key="${esc(c.key)}"${on.has(c.key) ? " checked" : ""}><span>${esc(c.name)}</span><code>${esc(c.device || c.key.replace("tag:", ""))}</code><em>${esc(c.unit)}</em></label>`).join("") || $t`<div class="ds-empty">ไม่มีค่าให้เลือก</div>`;
    q("#ex-n").textContent = `${on.size}/${columns.length}`;
  }
  function drawState() {
    const why = problem(settings()), values = o.kind === "values", io = o.kind === "io", csv = o.format === "csv";
    const shown = { machines: !io, range: !io, custom: !io && o.range === "custom", step: values, agg: values && +o.step, source: !io, layout: values, sep: csv, dec: csv, time: !io && o.kind !== "report", digits: values };
    for (const [f, v] of Object.entries(shown)) q(`[data-f="${f}"]`).hidden = !v;
    q("#ex-go").disabled = q("#ex-look").disabled = !!why || !!d.dataset.busy;
    q("#ex-why").textContent = why;
  }
  async function refresh(reload) {
    if (reload) { const id = run, c = await loadColumns(); if (!d || id !== run) return; columns = c; }
    drawKeys(); drawState();
  }
  function save(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function fileOf(t, s) {
    const name = `${s.kind}_${s.machines.length === 1 && s.kind !== "io" ? s.machines[0] + "_" : ""}${F.local(new Date()).slice(0, 16).replace(/[-:]/g, "").replace(" ", "_")}.${s.format}`;
    if (s.format === "json") return [new Blob([F.toJson(t, s)], { type: "application/json" }), name];
    if (s.format === "csv") return [new Blob([F.toCsv(t, { ...s, sep: s.sep === "tab" ? "\t" : s.sep })], { type: "text/csv;charset=utf-8" }), name];
    const info = [[$t("โปรเจกต์"), window.Project?.name || ""], [$t("ข้อมูล"), KINDS.find(([k]) => k === s.kind)[1]], ...(s.kind === "io" ? [] : [[$t("บอร์ด"), s.machines.join(", ")], [$t("ตั้งแต่"), s.from], [$t("ถึง"), s.to]]), [$t("ส่งออกเมื่อ"), new Date()], [$t("จำนวนแถว"), t.rows.length]];
    return [F.toXlsx(t, info, s), name];
  }
  async function work(preview) {
    const s = settings(), id = ++run, here = () => d && id === run;
    if (problem(s)) return;
    if (preview && s.kind === "values") s.from = new Date(Math.max(s.from, s.to - (+s.step || 10) * 20000));      // the last few rows are enough to look at
    d.dataset.busy = "1"; drawState();
    let note = "";
    try {
      const t = await build(window.Project?.sb, s, () => !here(), (n) => { if (here()) q("#ex-why").textContent = $t`อ่านแล้ว ${count(n)} แถว`; });
      if (!here()) return;
      if (preview) {
        const show = (v) => (v instanceof Date ? F.timeOf(v, s.time) : v ?? "");
        q("#ex-view").hidden = false;
        q("#ex-view").innerHTML = `<table class="io-table"><thead><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${t.rows.slice(-8).map((r) => `<tr>${r.map((v) => `<td>${esc(show(v))}</td>`).join("")}</tr>`).join("") || $t`<tr><td colspan="${t.head.length}">ไม่มีข้อมูลในช่วงนี้</td></tr>`}</tbody></table>`;
      } else if (!t.rows.length) note = $t("ไม่มีข้อมูลในช่วงนี้");
      else {
        save(...fileOf(t, s));
        store({ last: o });
        note = $t`ส่งออกแล้ว ${count(t.rows.length)} แถว` + (t.cut ? $t` · ครบ ${count(MAX_ROWS)} แถวต่อบอร์ด ข้อมูลหลังจากนั้นไม่อยู่ในไฟล์` : "");
        DS.toast(note, t.cut ? "error" : "ok", 6000);
      }
    } catch (e) {
      if (here()) { note = $t("ส่งออกไม่สำเร็จ: ") + (e.message || e); DS.toast(note, "error", 8000); }
    }
    if (here()) { delete d.dataset.busy; drawState(); if (note) q("#ex-why").textContent = note; }
  }
  const presets = () => saved().presets || {};
  function drawPresets(cur = "") { q("#ex-preset").innerHTML = options([["", "—"], ...Object.keys(presets()).map((n) => [n, n])], cur); q("#ex-del").disabled = !cur; }
  function setKeys(keys) { o.keys = { ...o.keys, [o.kind]: keys }; drawKeys(); drawState(); }

  function render() {
    const select = (name, label, list) => `<label data-f="${name}"><span>${label}</span><select class="ds-select" name="${name}">${options(list, o[name])}</select></label>`;
    const checks = (name, label, list) => `<div data-f="${name}" role="group" aria-label="${label}"><span>${label}</span><div class="ex-checks">${list.map(([v, t]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"${o[name].includes(v) ? " checked" : ""}> ${esc(t)}</label>`).join("")}</div></div>`;
    const set = [select("kind", $t("ข้อมูล"), KINDS), checks("machines", $t("บอร์ด"), window.Shell.machines.map((m) => [m.machine_id, m.machine_id])), select("range", $t("ช่วงเวลา"), RANGES),
      $t`<div data-f="custom" class="ex-two"><input class="ds-input" type="datetime-local" name="from" aria-label="ตั้งแต่" value="${esc(o.from)}"><input class="ds-input" type="datetime-local" name="to" aria-label="ถึง" value="${esc(o.to)}"></div>`,
      select("step", $t("ทุก ๆ"), STEPS), checks("agg", $t("แบบคำนวณ"), [["avg", $t("เฉลี่ย")], ["min", $t("ต่ำสุด")], ["max", $t("สูงสุด")]]),
      select("source", $t("แหล่งข้อมูล"), [["", $t("ทั้งหมด")], ["real", $t("ของจริง")], ["sim", $t("ข้อมูลจำลอง")]]),
      select("format", $t("ชนิดไฟล์"), [["xlsx", "Excel (.xlsx)"], ["csv", "CSV"], ["json", "JSON"]]),
      select("layout", $t("รูปแบบตาราง"), [["wide", $t("ค่าละคอลัมน์")], ["long", $t("ค่าละแถว")]]),
      select("head", $t("หัวตาราง"), [["name", $t("ชื่อและหน่วย")], ["key", $t("คีย์")], ["device", $t("ขา PLC")]]),
      select("time", $t("เวลา"), [["local", $t("เวลาบอร์ดนี้")], ["iso", "ISO 8601 (UTC)"], ["unix", "Unix"]]),
      select("digits", $t("ทศนิยม"), [["", $t("ตามค่า")], ["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]]),
      select("sep", $t("ตัวคั่น"), [[",", ","], [";", ";"], ["tab", "Tab"]]), select("dec", $t("จุดทศนิยม"), [[".", "."], [",", ","]])].join("");
    d.innerHTML = $t`<h2>ส่งออกข้อมูล</h2>
      <form class="ds-dialog-body ex-body"><div class="ex-set">${set}</div>
        <div class="ex-pick"><div class="ex-bar"><input class="ds-input" id="ex-q" type="search" aria-label="ค้นหาค่า"><span class="ds-hint" id="ex-n"></span><button class="ds-btn sm" type="button" data-ex="all">ทั้งหมด</button><button class="ds-btn sm" type="button" data-ex="none">ล้าง</button></div><div class="ex-keys" id="ex-keys"></div></div>
        <div class="ex-view" id="ex-view" hidden></div></form>
      <div class="ds-dialog-foot ex-foot"><select class="ds-select" id="ex-preset" aria-label="ชุดที่บันทึกไว้"></select><input class="ds-input" id="ex-name" maxlength="40" aria-label="ชื่อชุด" hidden><button class="ds-btn sm" type="button" data-ex="keep" id="ex-keep">บันทึกชุด</button><button class="ds-btn sm ghost" type="button" data-ex="drop" id="ex-del">ลบชุด</button>
        <span class="ds-hint" id="ex-why" role="status"></span>
        <button class="ds-btn" type="button" data-ex="close">ปิดหน้าต่าง</button><button class="ds-btn" type="button" data-ex="look" id="ex-look">ดูตัวอย่าง</button><button class="ds-btn primary" type="button" data-ex="go" id="ex-go">ส่งออก</button></div>`;
    drawPresets();
    return refresh(true);
  }
  const lastDay = () => Object.assign(o, { to: toInput(Date.now()), from: toInput(Date.now() - 86400000) });
  /** a saved choice fits this project: only machines that exist here */
  function adopt(from) {
    o = { ...structuredClone(FIRST), ...structuredClone(from || {}) };
    const ids = window.Shell.machines.map((m) => m.machine_id);
    o.machines = o.machines.filter((m) => ids.includes(m));
    if (!o.machines.length && window.Shell.machine) o.machines = [window.Shell.machine.machine_id];
    if (o.range === "custom" && !o.from) lastDay();
  }
  const exit = (save) => {                                    // the name field of a saved choice
    const box = q("#ex-name"), name = box.value.trim();
    if (box.hidden) return;
    box.hidden = true; q("#ex-preset").hidden = false;
    if (save && name) { store({ presets: { ...presets(), [name]: { ...o, keys: { ...o.keys, [o.kind]: chosen() } } } }); drawPresets(name); }
  };
  function onClick(e) {
    const what = e.target.closest("[data-ex]")?.dataset.ex;
    if (what === "close") d.close();
    else if (what === "all") setKeys(columns.map((c) => c.key));
    else if (what === "none") setKeys([]);
    else if (what === "go" || what === "look") work(what === "look");
    else if (what === "keep") {
      if (!q("#ex-name").hidden) { exit(true); return; }
      q("#ex-name").value = q("#ex-preset").value; q("#ex-name").hidden = false; q("#ex-preset").hidden = true; q("#ex-name").focus();
    } else if (what === "drop") { const all = presets(); delete all[q("#ex-preset").value]; store({ presets: all }); drawPresets(); }
  }
  async function onChange(e) {
    const t = e.target;
    if (t.dataset.key) { const on = new Set(chosen()); if (t.checked) on.add(t.dataset.key); else on.delete(t.dataset.key); setKeys([...on]); q(`[data-key="${CSS.escape(t.dataset.key)}"]`)?.focus(); return; }
    if (t.id === "ex-preset") { const name = t.value; if (name) { adopt(presets()[name]); run++; await render(); } if (d) drawPresets(name); return; }
    if (!t.name) return;
    o[t.name] = t.type === "checkbox" ? [...d.querySelectorAll(`[name="${t.name}"]:checked`)].map((c) => c.value) : t.value;
    if (o.range === "custom" && !o.from) { lastDay(); q('[name="from"]').value = o.from; q('[name="to"]').value = o.to; }
    q("#ex-view").hidden = true;
    run++; delete d.dataset.busy;
    await refresh(["kind", "machines", "step"].includes(t.name));
  }
  function open(want = {}) {
    if (d) return;
    const { minutes, keys, from, to, ...rest } = want;
    adopt({ ...saved().last, ...rest });
    if (minutes && RANGES.some(([v]) => v === +minutes)) o.range = String(minutes);
    else if (minutes) Object.assign(o, { range: "custom", from: toInput(Date.now() - minutes * 60000), to: toInput(Date.now()) });
    if (from && to) Object.assign(o, { range: "custom", from: toInput(+from), to: toInput(+to + 59999) });
    if (keys) o.keys = { ...o.keys, [o.kind]: keys };
    d = document.createElement("dialog");
    d.className = "ds-dialog ex"; d.setAttribute("aria-label", $t("ส่งออกข้อมูล"));
    document.body.appendChild(d);
    d.addEventListener("close", () => { run++; d.remove(); d = null; });
    d.addEventListener("submit", (e) => e.preventDefault());
    d.addEventListener("input", (e) => { if (e.target.id === "ex-q") drawKeys(); });
    d.addEventListener("keydown", (e) => { if (e.target.id === "ex-name" && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); exit(e.key === "Enter"); } });
    d.addEventListener("change", onChange);
    d.addEventListener("click", onClick);
    d.showModal();
    render();
  }
  return { open, build, layOut, reducer, wiring, KINDS };
})();
