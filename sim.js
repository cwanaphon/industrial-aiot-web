/* Test run of the wiring diagram (#builder), for a board of the ESP32 family.
 * Every value of the design comes from one of two places, shown part by part:
 *   board  the real part on the real board (last record the board sent, gateways + telemetry)
 *   web    no real part: the page stands in for it (press the button, move the slider, the lamp lights up)
 * "auto" takes the board's value as soon as the board is online and sends it, else the web's.
 * The outputs follow the same rules as the firmware (aiot_node.ino writeOutputs): blink, follow the first input, off, remote.
 * A part with a wiring error does nothing, as on the bench.
 * Web values never leave this browser: they are not written to telemetry. Dashboards opened here show them marked "WEB".
 * A real output is switched only through set_node_output (AGENTS.md rule 1b), after a confirmation.
 *   window.Sim = { start, stop, on, can, over(machine), set(key, value), compute }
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
  const { st } = B, STORE = "plc.sim", TICK = 100, BLINK_MS = 1000, POLL_MS = 3000, LIVE_MS = 60000, ONLINE_S = 30, STALE_S = 60;
  const S = { on: false, src: {}, web: {}, real: {}, at: 0, dev: null, seen: 0, want: {}, live: {}, values: {}, parts: [], tags: new Map(), dead: new Set(), blink: false, count: 0, timer: 0, poll: 0, kept: 0, held: null, key: "", machine: null };
  try { const x = JSON.parse(localStorage.getItem(STORE) || "{}"); Object.assign(S, { src: x.src || {}, web: x.web || {} }); } catch { /* first use */ }
  const keep = () => { try { localStorage.setItem(STORE, JSON.stringify({ src: S.src, web: S.web })); } catch { /* not kept */ } };
  const bit = (v) => v === true || v === 1;
  const device = () => { const id = $("bd-device").value; return id && id !== B.NEW ? id : null; };
  const online = () => !!S.seen && Date.now() - S.seen < ONLINE_S * 1000;
  const fresh = () => online() && Date.now() - S.at < STALE_S * 1000;
  const has = (key) => fresh() && S.live[key] !== undefined && S.live[key] !== null;
  /** where the value comes from now; "none" = set to the board, but the board does not send it */
  const sourceOf = (key) => { const s = S.src[key] || "auto"; return s === "web" ? "web" : has(key) ? "board" : s === "board" ? "none" : "web"; };
  const can = () => (st.mode !== "board" ? $t("ใช้กับบอร์ดตระกูล ESP32") : st.parts.some((p) => p.tags.length) ? "" : $t("ยังไม่มีชิ้นส่วนบนผัง"));

  function rangeOf(t) {
    const [a, b] = KEYS[t.key] || UNITS[t.unit] || [0, 100], hi = Number(B.limitOf(t, "hi") ?? b), lo = Number(B.limitOf(t, "lo") ?? a);
    return [Math.min(a, lo), Math.max(b, hi)];
  }

  // ---------------- the design: read again whenever it changes ----------------
  function readDesign() {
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
    const c = window.Project?.sb, dev = device(), mid = B.targetMachine();
    if (dev !== S.dev || mid !== S.machine) Object.assign(S, { dev, machine: mid, seen: 0, at: 0, live: {}, want: {}, kept: 0 });
    if (c && dev && mid && !document.hidden) {
      const [g, r] = await Promise.all([
        c.from("gateways").select("gateway_id, last_seen_at, node_out").eq("gateway_id", dev).limit(1).maybeSingle(),
        c.from("telemetry").select("tag_values, received_at").eq("machine_id", mid).eq("source", "real").order("received_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (S.dev === dev && S.on) Object.assign(S, { seen: g.data?.last_seen_at ? Date.parse(g.data.last_seen_at) : 0, want: g.data?.node_out || {}, live: r.data?.tag_values || {}, at: r.data?.received_at ? Date.parse(r.data.received_at) : 0 });
      // while the test run is open the board sends every 3 s instead of 10 s
      if (online() && Date.now() - S.kept > LIVE_MS) { S.kept = Date.now(); c.rpc("node_live", { p_device_id: dev }).then(() => {}, () => {}); }
    }
    step();
    clearTimeout(S.poll);
    if (S.on) S.poll = setTimeout(poll, POLL_MS);
  }

  // ---------------- one pass ----------------
  let last = 0;
  function step() {
    if (!S.on) return;
    if (st.mode !== "board") { stop(); return; }
    const now = Date.now();
    if (now - last >= BLINK_MS) { S.blink = !S.blink; if (S.blink) S.count++; last = now; }
    const real = {}, dead = new Set(S.dead);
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
  const SRC = { web: "WEB", board: "BOARD", none: "BOARD" };

  // ---------------- on the diagram ----------------
  function draw() {
    const layer = B.hooks.layer?.();
    if (!layer) return;
    layer.innerHTML = !S.on ? "" : st.parts.filter((p) => p.tags.length).map((p) => {
      const keys = p.tags.map((t) => t.key), outs = keys.filter((k) => S.tags.get(k)?.out && !S.tags.get(k).counter), lit = outs.some((k) => bit(S.values[k])), src = new Set(keys.map(sourceOf));
      const where = src.has("board") ? "board" : "web", r = p.type === "led_builtin" ? null : B.hooks.rect(p);
      if (!r) return "";
      const x = r.x + r.w / 2, dead = keys.some((k) => S.dead.has(k)), many = outs.length > 1;
      const text = dead ? "✕" : many ? outs.map((k) => (bit(S.values[k]) ? "●" : "○")).join(" ") : keys.slice(0, 3).map(textOf).join(" · ");
      return `${lit ? `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10" class="sim-lit"/>` : ""}<text x="${x}" y="${r.y + r.h}" dy="1.15em" text-anchor="middle" class="sim-v ${dead ? "dead" : lit || (!outs.length && bit(S.values[keys[0]])) ? "on" : ""}">${esc(text)}${dead ? "" : `<tspan class="sim-src ${where}" dx=".4em">${SRC[where]}</tspan>`}</text>`;
    }).join("");
    const led = st.parts.find((p) => p.type === "led_builtin"), svg = $("bd-svg");
    svg?.classList.toggle("sim", S.on);
    svg?.classList.toggle("sim-led", S.on && !!led && bit(S.values[led.tags[0].key]));
  }

  // ---------------- the table under the diagram ----------------
  const box = $("sim-box");
  function control(key, x) {
    const { p, t, out, mode, counter } = x, src = sourceOf(key), label = esc(t.name || key), off = S.dead.has(key) ? " disabled" : "";
    if (out) {
      if (counter || mode !== "remote") return "";
      const no = src === "board" ? why() : "";
      return `<span class="bd-zoom" role="group" aria-label="${label}">${[1, 0].map((v) => `<button class="ds-btn sm" type="button" data-sim-out="${esc(key)}" data-v="${v}"${no ? ` disabled title="${esc(no)}"` : off}>${v ? "ON" : "OFF"}</button>`).join("")}</span>`;
    }
    if (src !== "web") return "";
    if (t.type === "bool") return `<button class="ds-btn sm" type="button" data-sim-bit="${esc(key)}"${HOLD.has(p.type) ? " data-hold" : ""}${off} aria-label="${label}">${HOLD.has(p.type) ? $t("กด") : $t("สลับ")}</button>`;
    const [a, b] = rangeOf(t), s = b - a > 20 ? 1 : (b - a) / 100;
    return `<input type="range" min="${a}" max="${b}" step="${s}" value="${esc(S.web[key] ?? a)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}><input type="number" class="ds-input" step="any" value="${esc(S.web[key] ?? "")}" data-sim-num="${esc(key)}" aria-label="${label}"${off}>`;
  }
  /** why a real output cannot be switched now; "" = it can */
  function why() {
    const rank = { viewer: 0, operator: 1, engineer: 2, admin: 3 }[window.Project?.role || "viewer"] ?? 0;
    return rank < 1 ? $t("เฉพาะ Operator ขึ้นไป") : !online() ? $t("บอร์ดออฟไลน์") : "";
  }
  function table() {
    const key = JSON.stringify([[...S.tags].map(([k, x]) => [k, x.t.name, x.t.unit, x.mode, S.src[k], sourceOf(k), S.dead.has(k)]), online(), why(), I18n.lang]);
    if (key !== S.key && !box.contains(document.activeElement?.closest?.("input"))) {
      S.key = key;
      box.querySelector("tbody").innerHTML = [...S.tags].map(([k, x]) => $t`<tr data-sim-row="${esc(k)}"><td><button type="button" class="io-kind" data-sim-go="${esc(x.p.uid)}">${esc(x.t.name || k)}</button></td><td><b class="sim-now"></b></td><td class="sim-ctl">${control(k, x)}</td>
        <td><select class="ds-select" data-sim-src="${esc(k)}" aria-label="ที่มาของ ${esc(x.t.name || k)}">${[["auto", $t("อัตโนมัติ")], ["web", $t("จำลองในเว็บ")], ["board", $t("ของจริงบนบอร์ด")]].map(([v, n]) => `<option value="${v}"${(S.src[k] || "auto") === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></td><td><span class="sim-src"></span></td></tr>`).join("");
    }
    for (const tr of box.querySelectorAll("[data-sim-row]")) {
      const k = tr.dataset.simRow, b = tr.querySelector(".sim-now"), s = tr.querySelector(".sim-src"), src = sourceOf(k), text = S.dead.has(k) ? $t("ต่อสายไม่ถูก") : textOf(k);
      if (b.textContent !== text) b.textContent = text;
      b.className = "sim-now" + (S.dead.has(k) ? " dead" : bit(S.values[k]) && S.tags.get(k)?.t.type === "bool" ? " on" : "");
      s.textContent = src === "none" ? $t("ไม่มีค่า") : SRC[src];
      s.className = "sim-src " + src;
      for (const o of tr.querySelectorAll("[data-sim-out]")) o.setAttribute("aria-pressed", String(bit(S.values[k]) === (o.dataset.v === "1")));
    }
    const dev = device(), state = $("sim-state");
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
    if (sourceOf(key) !== "board") { put(key, on); return; }
    const no = why(), dev = S.dev;
    if (no) { DS.toast(no, "info"); return; }
    if (!(await DS.confirm({ title: $t`ยืนยันสั่ง ${dev}: ${key} → ${on ? $t("เปิด") : $t("ปิด")}`, body: $t("สั่งอุปกรณ์จริงบนบอร์ด"), okText: $t("ส่งคำสั่ง") }))) return;
    const { error } = await window.Project.sb.rpc("set_node_output", { p_device_id: dev, p_key: key, p_on: on });
    if (error) DS.toast($t("สั่งงานไม่สำเร็จ: ") + error.message, "error", 7000); else { DS.toast($t("ส่งคำสั่งแล้ว รอบอร์ดยืนยัน"), "ok"); poll(); }
  }
  const firstOf = (p) => p.tags.map((t) => t.key).find((k) => S.tags.get(k)?.t.type === "bool");
  Object.assign(B.hooks, {
    /** a part on the diagram is pressed: a push button is on while it is held */
    press(p) {
      const key = S.on && HOLD.has(p.type) ? firstOf(p) : null;
      if (!key || sourceOf(key) !== "web" || S.dead.has(key)) return;
      S.held = key; put(key, true);
    },
    release() { if (S.held) { const k = S.held; S.held = null; put(k, false); } },
    /** a part on the diagram is clicked: contacts change over, outputs of mode "remote" are switched */
    tap(p) {
      const key = S.on ? firstOf(p) : null, x = key && S.tags.get(key);
      if (!key || S.dead.has(key) || HOLD.has(p.type)) return;
      if (x.out) { if (x.mode === "remote" && p.tags.length === 1) output(key, !bit(S.values[key])); } else if (sourceOf(key) === "web") put(key, !bit(S.web[key]));
    },
    moved() { if (S.on) draw(); },
  });
  box.addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-hold]"); if (b && e.button === 0) { S.held = b.dataset.simBit; put(S.held, true); } });
  window.addEventListener("pointerup", () => B.hooks.release());
  window.addEventListener("blur", () => B.hooks.release());
  box.addEventListener("keydown", (e) => { const b = e.target.closest("[data-hold]"); if (b && (e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); S.held = b.dataset.simBit; put(S.held, true); } });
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
  function start() {
    const no = can();
    if (no) { DS.toast(no, "info"); return; }
    S.on = true; S.count = 0; S.key = ""; last = 0;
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
    $("bd-sim").setAttribute("aria-pressed", String(S.on));
    $("bd-sim").textContent = S.on ? $t("หยุดจำลอง") : $t("จำลอง");
  }
  $("bd-sim").addEventListener("click", () => (S.on ? stop() : start()));
  B.onChange(() => { $("bd-sim").hidden = st.mode !== "board"; if (!S.on) return; if (can()) { stop(); return; } readDesign(); step(); if ((device() || null) !== S.dev) poll(); });
  window.addEventListener("plc:logout", stop);
  window.Sim = {
    start, stop, can, compute, set: (key, v) => put(key, v), get on() { return S.on; },
    value: (key) => (S.on && S.tags.has(key) ? { text: textOf(key), v: S.values[key], src: sourceOf(key) } : null),
    /** the values the web stands in for on this machine: { key: value }, null when no test run is open for it */
    over(machine) {
      if (!S.on || !machine || machine !== S.machine) return null;
      const out = {};
      for (const k of S.tags.keys()) if (sourceOf(k) === "web" && S.values[k] !== null && S.values[k] !== undefined) out[k] = S.values[k];
      return Object.keys(out).length ? out : null;
    },
  };
})();
