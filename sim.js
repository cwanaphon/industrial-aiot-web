/* Test run of the wiring diagram (#builder), for a board of the ESP32 family.
 * Every value of the design comes from one of two places, shown part by part:
 *   board  the real part on the real board (last record the board sent, gateways + telemetry)
 *   web    no real part: the page stands in for it (press the button, move the slider, the lamp lights up)
 * "auto" takes the board's value as soon as the board is online and sends it, else the web's.
 * The outputs follow the same rules as the firmware (aiot_node.ino writeOutputs): blink, follow the first input, off, remote.
 * A part with a wiring error does nothing, as on the bench.
 * Web values never leave this browser: they are not written to telemetry. Dashboards opened here show them marked "WEB".
 * A real output is switched only through set_node_output (AGENTS.md rule 1b), after a confirmation.
 * Two ways to run: "live" shows only what the real board or PLC sent (read only, except outputs of mode remote), "sim" is the
 * test run above. On a PLC the page has no ladder: in a test run the outputs are switched by hand; a real PLC is never written from here.
 *   window.Sim = { start(mode), stop, on, mode, can(mode), over(machine), set(key, value), compute }
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), B = window.Builder;
  const OUT = new Set(["led_builtin", "led", "relay", "buzzer"]), IN = new Set(["button", "pir"]);   // isOutput / isInput of the firmware
  const HOLD = new Set(["button", "touch"]);                    // true only while pressed; the other contacts stay where they are put
  const UNITS = { "%": [0, 100], "%RH": [0, 100], "°C": [-20, 120], hPa: [900, 1100], lx: [0, 2000], ppm: [0, 5000], ppb: [0, 2000], "µg/m³": [0, 500], A: [0, 30], mA: [0, 3200], V: [0, 250], W: [0, 5000],
    mW: [0, 20000], kWh: [0, 1000], Hz: [45, 65], MPa: [0, 1.6], g: [-2, 2], "ซม.": [0, 400], "มม.": [0, 2000], "กก.": [0, 100], "กม./ชม.": [0, 120], "ลิตร/นาที": [0, 60], "ลิตร": [0, 1000], "มม./นาที": [0, 20] };
  for (const [th, en] of [["ซม.", "cm"], ["มม.", "mm"], ["กก.", "kg"], ["กม./ชม.", "km/h"], ["ลิตร/นาที", "L/min"], ["ลิตร", "L"], ["มม./นาที", "mm/min"]]) UNITS[en] = UNITS[th];
  const KEYS = { ph: [0, 14], ac_pf: [0, 1], uv_index: [0, 12], lat: [-90, 90], lon: [-180, 180], adc0_v: [0, 5], adc1_v: [0, 5], adc2_v: [0, 5], adc3_v: [0, 5], bus_v: [0, 26] };

  /** the values of one pass, no page needed (sim_test.mjs).
   *  parts: node_config.parts · web: { key: value } what was set by hand · real: { key: value } from the board, only what is used
   *  dead: Set of keys whose part is wired wrong · blink: the state of the blink clock */
  function compute(parts, { web = {}, real = {}, dead = new Set(), blink = false, count = 0 } = {}) {
    const out = {}, of = (key, v) => { out[key] = key in real ? real[key] : dead.has(key) ? null : v; };
    for (const p of parts) if (!OUT.has(p.type)) for (const key of p.keys || []) of(key, web[key] ?? (IN.has(p.type) ? false : null));
    const first = parts.find((p) => IN.has(p.type)), follow = first ? out[first.keys?.[0]] : false, bit = (v) => v === true || v === 1;
    for (const p of parts) if (OUT.has(p.type)) {
      const [key, counter] = p.keys || [];
      if (!key) continue;
      of(key, p.mode === "blink" ? blink : p.mode === "follow" ? bit(follow) : p.mode === "remote" ? bit(web[key]) : false);
      if (counter) of(counter, count);
    }
    return out;
  }
  if (!B) { window.Sim = { compute }; return; }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const { st } = B, STORE = window.Project?.key?.("plc.sim") || "plc.sim", TICK = 100, BLINK_MS = 1000, POLL_MS = 3000, FAST_MS = 800, LIVE_MS = 60000, ONLINE_S = 30, STALE_S = 60;
  const S = { on: false, mode: "sim", unit: "", map: new Map(), tagsOf: null, rows: [], src: {}, web: {}, real: {}, at: 0, dev: null, seen: 0, want: {}, live: {}, values: {}, parts: [], tags: new Map(), dead: new Set(), blink: false, count: 0, timer: 0, poll: 0, kept: 0, held: null, key: "", machine: null };
  try { const x = JSON.parse(localStorage.getItem(STORE) || "{}"); Object.assign(S, { src: x.src || {}, web: x.web || {} }); } catch { /* first use */ }
  const keep = () => { try { localStorage.setItem(STORE, JSON.stringify({ src: S.src, web: S.web })); } catch { /* not kept */ } };
  const bit = (v) => v === true || v === 1;
  const plc = () => st.mode === "plc", live = () => S.mode === "live";
  const device = () => { const id = plc() ? "" : $("bd-device").value; return id && id !== B.NEW ? id : null; };
  /** the machine whose record is read; a PLC drawing that belongs to no machine takes the one chosen at the top, only to look at it */
  const machineFor = (mode) => B.targetMachine() || (plc() && mode === "live" ? $("f-machine").value : "") || null;
  const online = () => { const t = plc() ? S.at : S.seen; return !!t && Date.now() - t < ONLINE_S * 1000; };
  const fresh = () => online() && Date.now() - S.at < STALE_S * 1000;
  const has = (key) => fresh() && S.live[key] !== undefined && S.live[key] !== null;
  /** where the value comes from now; "none" = set to the board, but the board does not send it */
  const sourceOf = (key) => { if (live()) return has(key) ? "board" : "none"; const s = S.src[key] || "auto"; return s === "web" ? "web" : has(key) ? "board" : s === "board" ? "none" : "web"; };
  const can = (mode = "sim") => (!B.items().some((p) => p.tags?.length) ? $t("ยังไม่มีชิ้นส่วนบนผัง") : mode !== "live" ? "" : !window.Project?.sb ? $t("เข้าสู่ระบบก่อน")
    : machineFor("live") ? "" : plc() ? $t("เลือกบอร์ดก่อน") : $t("เลือกอุปกรณ์ที่ช่อง บันทึกผังลงอุปกรณ์ ก่อน"));
  /** pressed only while held · what a contact gives when nobody touches it (NC = on) */
  const holds = (p) => (plc() ? p.key === "pb" || p.key === "foot" : HOLD.has(p.type));
  const ncOf = (p) => { const d = B.PLC.devices[p.key]; return !!(d?.variants?.[p.variant]?.nc ?? d?.nc); };
  const rest = (key) => !!S.tags.get(key)?.nc;
  const deadOf = (key) => !live() && S.dead.has(key);

  function rangeOf(t) {
    const [a, b] = KEYS[t.key] || UNITS[t.unit] || [0, 100], hi = Number(B.limitOf(t, "hi") ?? b), lo = Number(B.limitOf(t, "lo") ?? a);
    return [Math.min(a, lo), Math.max(b, hi)];
  }

  // ---------------- the design: read again whenever it changes ----------------
  function readPlc() {
    const bad = new Set(B.problems().filter((x) => x.level === "error" && x.uid).map((x) => x.uid));
    Object.assign(S, { parts: [], dead: new Set(), tags: new Map() });
    for (const a of B.curPlc().toTags(B.design())) {
      const p = B.itemOf(a.uid), t = p.tags.find((x) => x.key === a.key), nc = a.io !== "output" && ncOf(p);
      if (bad.has(p.uid)) S.dead.add(a.key);
      S.tags.set(a.key, { p, t, out: a.io === "output", mode: a.io === "output" ? "force" : "", counter: false, address: a.address, nc });
      if (S.web[a.key] === undefined) { const [lo, hi] = t.type === "bool" ? [] : rangeOf(t); S.web[a.key] = t.type === "bool" ? nc : Math.round((lo + hi) / 2 * 10) / 10; }
    }
  }
  /** "X0" and "X000" are the same input */
  const addr = (a) => String(a || "").toUpperCase().replace(/^([A-Z]+)0+(?=\d)/, "$1");
  /** the values of the PLC by the tags of the drawing: they meet at the address, whatever the tag is called on the machine */
  function plcValues(values) {
    const by = new Map(S.rows.map((r) => [addr(r.device), r.tag_key])), out = {};
    S.map = new Map();
    for (const [key, x] of S.tags) { const k = x.address && by.get(addr(x.address)); if (k) { S.map.set(key, k); if (k in values) out[key] = values[k]; } }
    return out;
  }
  function readDesign() {
    if (plc()) { readPlc(); return; }
    const list = B.curBoard().toNodeConfig(st.parts).parts, bad = new Set(B.problems().filter((x) => x.level === "error" && x.uid).map((x) => x.uid));
    S.parts = list;
    S.dead = new Set();
    S.tags = new Map();
    const fw = new Map(list.flatMap((x) => (x.keys || []).map((k) => [k, x])));
    for (const p of st.parts) for (const t of p.tags) {
      const x = fw.get(t.key);
      if (bad.has(p.uid)) S.dead.add(t.key);
      S.tags.set(t.key, { p, t, out: !!x && OUT.has(x.type), mode: x?.mode || "", counter: !!x && OUT.has(x.type) && x.keys[0] !== t.key });
      if (S.web[t.key] === undefined && t.type !== "bool" && !(x && OUT.has(x.type))) { const [a, b] = rangeOf(t); S.web[t.key] = t.unit === "°C" ? 25 : Math.round((a + b) / 2 * 10) / 10; }
      if (S.web[t.key] === undefined && p.type === "estop") S.web[t.key] = true;     // a contact that is closed in the normal state
    }
  }

  // ---------------- the board: what it sent last ----------------
  async function poll() {
    clearTimeout(S.poll);
    if (!S.on) return;
    const c = window.Project?.sb, dev = device(), mid = machineFor(S.mode);
    if (dev !== S.dev || mid !== S.machine) Object.assign(S, { dev, machine: mid, seen: 0, at: 0, live: {}, want: {}, kept: 0 });
    if (c && mid && (dev || plc()) && !document.hidden) {
      if (plc() && S.tagsOf !== mid) { const { data } = await c.from("plc_tags").select("tag_key, device").eq("machine_id", mid); S.rows = data || []; S.tagsOf = data ? mid : null; }
      const src = $("f-source")?.value || "";
      let tq = c.from("telemetry").select("tag_values, received_at").eq("machine_id", mid);
      if (src) tq = tq.eq("source", src);
      const [g, r] = await Promise.all([
        dev ? c.from("gateways").select("gateway_id, last_seen_at, node_out").eq("gateway_id", dev).limit(1).maybeSingle() : {},
        tq.order("received_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (S.dev === dev && S.machine === mid && S.on) Object.assign(S, { seen: g.data?.last_seen_at ? Date.parse(g.data.last_seen_at) : 0, want: g.data?.node_out || {}, live: plc() ? plcValues(r.data?.tag_values || {}) : r.data?.tag_values || {}, at: r.data?.received_at ? Date.parse(r.data.received_at) : 0 });
      // while the test run is open the board talks to the cloud more often
      if (dev && online() && Date.now() - S.kept > LIVE_MS) { S.kept = Date.now(); c.rpc("node_live", { p_device_id: dev }).then(() => {}, () => {}); }
    }
    step();
    clearTimeout(S.poll);
    if (S.on) S.poll = setTimeout(poll, dev && OutCmd.waiting(dev) ? FAST_MS : POLL_MS);
  }

  // ---------------- one pass ----------------
  let last = 0;
  function step() {
    if (!S.on) return;
    if (st.mode !== S.unit) { stop(); return; }
    const now = Date.now();
    if (now - last >= BLINK_MS) { S.blink = !S.blink; if (S.blink) S.count++; last = now; }
    const real = {}, dead = new Set(live() ? [] : S.dead);
    for (const key of S.tags.keys()) { const s = sourceOf(key); if (s === "board") real[key] = S.live[key]; else if (s === "none") dead.add(key); }
    S.values = compute(S.parts, { web: S.web, real, dead, blink: S.blink, count: S.count });
    for (const [key, x] of S.tags) if (!(key in S.values)) S.values[key] = key in real ? real[key] : dead.has(key) ? null : S.web[key] ?? (x.t.type === "bool" ? false : null);   // parts the firmware does not read yet
    paint();
  }
  function textOf(key) {
    const v = S.values[key], t = S.tags.get(key)?.t;
    if (v === null || v === undefined) return "–";
    if (t?.type === "bool") return bit(v) ? "ON" : "OFF";
    const n = Number(v);
    return Number.isFinite(n) ? n.toLocaleString(I18n.locale, { maximumFractionDigits: t?.decimals ?? 2 }) + (t?.unit ? ` ${t.unit}` : "") : String(v);
  }
  const srcText = (s) => (s === "web" ? "WEB" : plc() ? "PLC" : "BOARD");

  // ---------------- on the diagram ----------------
  /** the frame of a part, and where its value goes: beyond its name, on the side without wires */
  function placeOf(p) {
    const g = $("bd-svg")?.querySelector(`.bd-part[data-uid="${CSS.escape(p.uid)}"]`), f = g?.querySelector(".bd-part-frame"), name = g?.querySelector(".bd-name"), r = B.hooks.rect(p);
    if (!f || !name) return r && { ...r, cx: r.x + r.w / 2, ty: r.y, below: false };
    const m = g.transform.baseVal.consolidate()?.matrix, dx = m?.e || 0, dy = m?.f || 0, at = (k) => Number(f.getAttribute(k)), n = name.getBBox(), sub = g.querySelector(".bd-sub")?.getBBox();
    const y = at("y") + dy, h = at("height"), below = n.y + dy > y + h / 2, end = sub && sub.height ? Math.max(n.y + n.height, sub.y + sub.height) : n.y + n.height;
    return { x: at("x") + dx, y, w: at("width"), h, cx: n.x + n.width / 2 + dx, ty: (below ? end : n.y) + dy, below };
  }
  function draw() {
    const layer = B.hooks.layer?.();
    if (!layer) return;
    layer.innerHTML = !S.on ? "" : B.items().filter((p) => p.tags?.length).map((p) => {
      const keys = p.tags.map((t) => t.key), outs = keys.filter((k) => S.tags.get(k)?.out && !S.tags.get(k).counter), lit = outs.some((k) => bit(S.values[k])), src = new Set(keys.map(sourceOf));
      const where = src.has("board") ? "board" : src.has("web") ? "web" : "none", r = p.type === "led_builtin" ? null : placeOf(p);
      if (!r) return "";
      const x = r.cx, dead = keys.some(deadOf), hot = !outs.length && bit(S.values[keys[0]]), many = outs.length > 1;
      const text = dead ? "✕" : many ? outs.map((k) => (bit(S.values[k]) ? "●" : "○")).join(" ") : keys.slice(0, 3).map(textOf).join(" · ");
      return `${lit ? `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10" class="sim-lit"/>` : hot ? `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10" class="sim-hot"/>` : ""}<text x="${x}" y="${r.ty}" dy="${r.below ? 1 : -.35}em" text-anchor="middle" class="sim-v ${dead ? "dead" : lit || hot ? "on" : ""}">${esc(text)}${dead || where === "none" ? "" : `<tspan class="sim-src ${where}" dx=".4em">${srcText(where)}</tspan>`}</text>`;
    }).join("");
    const led = st.parts.find((p) => p.type === "led_builtin"), svg = $("bd-svg");
    svg?.classList.toggle("sim", S.on);
    svg?.classList.toggle("sim-led", S.on && !!led && bit(S.values[led.tags[0].key]));
  }

  // ---------------- the table under the diagram ----------------
  const box = $("sim-box");
  function control(key, x) {
    const { p, t, out, mode, counter } = x, src = sourceOf(key), label = esc(t.name || key), off = deadOf(key) ? " disabled" : "";
    if (out) {
      if (counter || !(mode === "remote" || (mode === "force" && src === "web"))) return "";
      const no = src === "board" ? why() : "";
      return `<span class="bd-zoom" role="group" aria-label="${label}">${[1, 0].map((v) => `<button class="ds-btn sm" type="button" data-sim-out="${esc(key)}" data-v="${v}"${no ? ` disabled title="${esc(no)}"` : off}>${v ? "ON" : "OFF"}</button>`).join("")}</span>`;
    }
    if (src !== "web") return "";
    if (t.type === "bool") return `<button class="ds-btn sm" type="button" data-sim-bit="${esc(key)}"${holds(p) ? " data-hold" : ""}${off} aria-label="${label}">${holds(p) ? $t("กด") : $t("สลับ")}</button>`;
    const [a, b] = rangeOf(t), s = b - a > 20 ? 1 : (b - a) / 100;
    return `<input type="range" min="${a}" max="${b}" step="${s}" value="${esc(S.web[key] ?? a)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}><input type="number" class="ds-input" step="any" value="${esc(S.web[key] ?? "")}" data-sim-num="${esc(key)}" aria-label="${label}"${off}>`;
  }
  /** why a real output cannot be switched now; "" = it can */
  function why() {
    const rank = { viewer: 0, operator: 1, engineer: 2, admin: 3 }[window.Project?.role || "viewer"] ?? 0;
    return rank < 1 ? $t("เฉพาะ Operator ขึ้นไป") : !online() ? $t("บอร์ดออฟไลน์") : "";
  }
  function table() {
    const key = JSON.stringify([[...S.tags].map(([k, x]) => [k, x.t.name, x.t.unit, x.mode, S.src[k], sourceOf(k), deadOf(k)]), S.mode, online(), why(), I18n.lang]);
    if (key !== S.key && !box.contains(document.activeElement?.closest?.("input"))) {
      S.key = key;
      box.querySelector("tbody").innerHTML = [...S.tags].map(([k, x]) => $t`<tr data-sim-row="${esc(k)}"><td><button type="button" class="io-kind" data-sim-go="${esc(x.p.uid)}">${esc(x.t.name || k)}</button></td><td><b class="sim-now"></b></td><td class="sim-ctl">${control(k, x)}</td>
        <td><select class="ds-select" data-sim-src="${esc(k)}"${live() ? " hidden" : ""} aria-label="ที่มาของ ${esc(x.t.name || k)}">${[["auto", $t("อัตโนมัติ")], ["web", $t("จำลองในเว็บ")], ["board", $t("ของจริงบนบอร์ด")]].map(([v, n]) => `<option value="${v}"${(S.src[k] || "auto") === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></td><td><span class="sim-src"></span></td></tr>`).join("");
    }
    for (const tr of box.querySelectorAll("[data-sim-row]")) {
      const k = tr.dataset.simRow, b = tr.querySelector(".sim-now"), s = tr.querySelector(".sim-src"), src = sourceOf(k), text = deadOf(k) ? $t("ต่อสายไม่ถูก") : textOf(k);
      if (b.textContent !== text) b.textContent = text;
      b.className = "sim-now" + (deadOf(k) ? " dead" : bit(S.values[k]) && S.tags.get(k)?.t.type === "bool" ? " on" : "");
      s.textContent = src === "none" ? $t("ไม่มีค่า") : srcText(src);
      s.className = "sim-src " + src;
      const outs = tr.querySelectorAll("[data-sim-out]"), v = outs.length && src === "board" && S.dev && !plc() ? OutCmd.view(S.dev, k, S.live[k]) : null;
      for (const o of outs) o.setAttribute("aria-pressed", String((v ? v.pressed : bit(S.values[k])) === (o.dataset.v === "1")));
      if (v?.wait) b.textContent = v.late ? $t("บอร์ดยังไม่ตอบ") : $t("กำลังสั่ง…");
    }
    const dev = plc() ? S.machine : device(), state = $("sim-state");
    state.textContent = !dev ? $t("ไม่มีบอร์ด") : `${dev} · ${online() ? $t("ออนไลน์") : $t("ออฟไลน์")}`;
    state.className = "ds-state " + (dev && online() ? "run" : "idle");
  }
  let told = "";
  function paint() {
    const open = !$("tab-builder").hidden;
    if (open && $("tab-builder").dataset.view === "builder") { draw(); table(); }
    const now = JSON.stringify(S.values);
    if (now !== told) { told = now; window.dispatchEvent(new CustomEvent("plc:sim", { detail: { machine: S.machine } })); }
  }

  // ---------------- by hand ----------------
  function put(key, v) { S.web[key] = v; step(); }
  async function output(key, on) {
    if (sourceOf(key) === "web") { put(key, on); return; }
    if (plc()) { DS.toast($t("สั่ง PLC ได้ที่แผงควบคุมของหน้าบอร์ด"), "info"); return; }
    const no = why(), dev = S.dev;
    if (no) { DS.toast(no, "info"); return; }
    const error = await OutCmd.press(window.Project.sb, dev, key, on);
    if (error) DS.toast($t("สั่งงานไม่สำเร็จ: ") + error.message, "error", 7000); else { S.want = { ...S.want, [key]: on }; poll(); }
  }
  const firstOf = (p) => (p.tags || []).map((t) => t.key).find((k) => S.tags.get(k)?.t.type === "bool");
  /** a number, or several values: its row under the diagram comes into view, ready to be changed */
  function showRow(p) {
    const key = p.tags?.[0]?.key, tr = key && box.querySelector(`[data-sim-row="${CSS.escape(key)}"]`);
    if (!tr) return;
    tr.scrollIntoView({ block: "nearest" });
    box.querySelectorAll("tr.at").forEach((x) => x.classList.remove("at"));
    tr.classList.add("at");
  }
  window.addEventListener("plc:out", () => { if (S.on) paint(); });
  Object.assign(B.hooks, {
    /** a part on the diagram is pressed: a push button is on while it is held */
    press(p) {
      const key = S.on && holds(p) ? firstOf(p) : null;
      if (!key || sourceOf(key) !== "web" || deadOf(key)) return;
      S.held = key; put(key, !rest(key));
    },
    release() { if (S.held) { const k = S.held; S.held = null; put(k, rest(k)); } },
    /** a part on the diagram is clicked: contacts change over, outputs of mode "remote" are switched */
    tap(p) {
      if (!S.on) return;
      const key = firstOf(p), x = key && S.tags.get(key);
      showRow(p);
      if (!key || deadOf(key) || holds(p)) return;
      if (x.out) { if (x.mode && x.mode !== "blink" && x.mode !== "follow" && x.mode !== "off" && p.tags.filter((t) => S.tags.get(t.key)?.out && !S.tags.get(t.key).counter).length === 1) output(key, !bit(S.values[key])); } else if (sourceOf(key) === "web") put(key, !bit(S.web[key]));
    },
    /** Space or Enter on the selected part does the same as the mouse */
    key(p) { if (!S.on) return false; if (holds(p)) this.press(p); else this.tap(p); return true; },
    moved() { if (S.on) draw(); },
  });
  box.addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-hold]"); if (b && e.button === 0) { S.held = b.dataset.simBit; put(S.held, !rest(S.held)); } });
  window.addEventListener("pointerup", () => B.hooks.release());
  window.addEventListener("blur", () => B.hooks.release());
  box.addEventListener("keydown", (e) => { const b = e.target.closest("[data-hold]"); if (b && (e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); S.held = b.dataset.simBit; put(S.held, !rest(S.held)); } });
  box.addEventListener("keyup", () => B.hooks.release());
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.simGo) B.select(b.dataset.simGo);
    else if (b.dataset.simBit && !("hold" in b.dataset)) put(b.dataset.simBit, !bit(S.web[b.dataset.simBit]));
    else if (b.dataset.simOut) output(b.dataset.simOut, b.dataset.v === "1");
  });
  box.addEventListener("input", (e) => {
    const k = e.target.dataset.simNum;
    if (!k || e.target.value === "") return;
    for (const o of box.querySelectorAll(`[data-sim-num="${CSS.escape(k)}"]`)) if (o !== e.target) o.value = e.target.value;
    put(k, Number(e.target.value));
  });
  box.addEventListener("change", (e) => {
    const k = e.target.dataset.simSrc;
    if (k) { if (e.target.value === "auto") delete S.src[k]; else S.src[k] = e.target.value; step(); }
    keep();
  });

  // ---------------- run and stop ----------------
  function start(mode = "sim") {
    const no = can(mode);
    if (no) { DS.toast(no, "info"); return; }
    if (S.on) stop();
    Object.assign(S, { on: true, mode, unit: st.mode, machine: null, live: {}, at: 0, seen: 0, tagsOf: null, rows: [] }); S.count = 0; S.key = ""; last = 0;
    readDesign();
    show();
    requestAnimationFrame(() => $("bd-zfit").click());         // the canvas is lower now
    clearInterval(S.timer);
    S.timer = setInterval(step, TICK);
    poll();
  }
  function stop() {
    if (!S.on) return;
    S.on = false; S.held = null;
    clearInterval(S.timer); clearTimeout(S.poll);
    keep(); show(); draw(); told = "";
    requestAnimationFrame(() => { if (!$("tab-builder").hidden) $("bd-zfit").click(); });
    window.dispatchEvent(new CustomEvent("plc:sim", { detail: { machine: S.machine } }));
  }
  function show() {
    box.hidden = !S.on;
    box.parentElement.classList.toggle("sim-on", S.on);
    $("bd-sim").setAttribute("aria-pressed", String(S.on && !live()));
    $("bd-mon").setAttribute("aria-pressed", String(S.on && live()));
    $("sim-title").textContent = live() ? $t("ค่าจริง") : $t("การจำลอง");
  }
  const toggle = (mode) => (S.on && S.mode === mode ? stop() : start(mode));
  $("bd-sim").addEventListener("click", () => toggle("sim"));
  $("bd-mon").addEventListener("click", () => toggle("live"));
  B.onChange(() => { if (!S.on) return; if (can(S.mode) || st.mode !== S.unit) { stop(); return; } readDesign(); step(); if ((device() || null) !== S.dev || machineFor(S.mode) !== S.machine) poll(); });
  window.addEventListener("plc:logout", stop);
  window.Sim = {
    start, stop, toggle, can, compute, set: (key, v) => put(key, v), get on() { return S.on; }, get mode() { return S.mode; },
    value: (key) => (S.on && S.tags.has(key) ? { text: textOf(key), v: S.values[key], src: sourceOf(key) } : null),
    /** the values the web stands in for on this machine: { key: value }, null when no test run is open for it */
    over(machine) {
      if (!S.on || live() || !machine || machine !== S.machine) return null;
      const out = {};
      for (const k of S.tags.keys()) if (sourceOf(k) === "web" && S.values[k] !== null && S.values[k] !== undefined) out[S.map.get(k) || k] = S.values[k];
      return Object.keys(out).length ? out : null;
    },
  };
})();
