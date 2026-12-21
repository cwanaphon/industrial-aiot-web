/* Interactive test run & live monitor for the wiring diagram (#builder): ESP32/MCU boards & 24 V PLC panels.
 * Uses SimEngine (sim_engine.js) for electrical/control logic and SimVisual (sim_visual.js) for live SVG visuals
 * and direct on-diagram controls (works in both "picture" and "symbol" looks).
 *
 * Safety invariants (AGENTS.md rules 1 & 1b):
 *   - Web simulation values NEVER leave the browser and NEVER write to telemetry or a real PLC.
 *   - Real ESP32 outputs in "live" or "board" source mode go strictly through OutCmd.press -> set_node_output.
 *   - Public API preserved: window.Sim = { start, stop, toggle, can, compute, set, on, mode, value, over, rules, setCpuRun, setAutoLogic }
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), B = window.Builder, E = window.SimEngine, V = window.SimVisual;
  if (!E) return;
  if (!B) { window.Sim = { compute: E.compute }; return; }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bit = (v) => v === true || v === 1;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v, fb = 0) => { if (v === null || v === undefined || v === "") return fb; const x = Number(v); return Number.isFinite(x) ? x : fb; };

  const { st } = B;
  const STORE = window.Project?.key?.("plc.sim") || "plc.sim";
  const TICK = 80, POLL_MS = 3000, FAST_MS = 800, LIVE_MS = 60000, ONLINE_S = 30, STALE_S = 60;

  const S = {
    on: false, mode: "sim", unit: "",
    src: {}, web: {}, rules: { board: [], plc: [] },
    autoLogic: true, cpuRun: true, rulesOpen: false,
    engine: E.createState(), snap: null,
    // real hardware polling state
    map: new Map(), tagsOf: null, rows: [], dev: null, machine: null, seen: 0, at: 0, want: {}, live: {}, kept: 0,
    // runtime handles
    timer: 0, poll: 0, lastTick: 0, held: null, drag: null, tableKey: "", rulesKey: "", told: "", lastSvg: "",
    // cached design snapshot for fast ticks
    problems: [], fwParts: [],
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
    if (saved.src && typeof saved.src === "object") S.src = saved.src;
    if (saved.web && typeof saved.web === "object") S.web = saved.web;
    if (saved.rules && typeof saved.rules === "object") {
      S.rules.board = Array.isArray(saved.rules.board) ? saved.rules.board : [];
      S.rules.plc = Array.isArray(saved.rules.plc) ? saved.rules.plc : [];
    }
    if (typeof saved.autoLogic === "boolean") S.autoLogic = saved.autoLogic;
  } catch { /* first use */ }

  const keep = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ src: S.src, web: S.web, rules: S.rules, autoLogic: S.autoLogic }));
    } catch { /* ignore storage quota */ }
  };

  const plc = () => st.mode === "plc";
  const live = () => S.mode === "live";
  const modeRules = () => (plc() ? S.rules.plc : S.rules.board);
  const device = () => { const id = plc() ? "" : $("bd-device")?.value; return id && id !== B.NEW ? id : null; };
  const machineFor = (mode) => B.targetMachine() || (plc() && mode === "live" ? $("f-machine")?.value : "") || null;
  const online = () => { const t = plc() ? S.at : S.seen; return !!t && Date.now() - t < ONLINE_S * 1000; };
  const fresh = () => online() && Date.now() - S.at < STALE_S * 1000;
  const has = (key) => fresh() && S.live[key] !== undefined && S.live[key] !== null;

  /** Where a tag value comes from right now: "web" | "board" | "none" */
  const sourceOf = (key) => {
    const m = S.snap?.meta?.get(key);
    if (m?.virtual) return live() ? "none" : "web";
    if (live()) return has(key) ? "board" : "none";
    const s = S.src[key] || "auto";
    return s === "web" ? "web" : has(key) ? "board" : s === "board" ? "none" : "web";
  };

  const can = (mode = "sim") => {
    if (!B.items().length) return $t("ยังไม่มีชิ้นส่วนบนผัง");
    if (mode !== "live") return "";
    if (!window.Project?.sb) return $t("เข้าสู่ระบบก่อน");
    if (machineFor("live")) return "";
    return plc() ? $t("เลือกบอร์ดก่อน") : $t("เลือกอุปกรณ์ที่ช่อง บันทึกผังลงอุปกรณ์ ก่อน");
  };

  const holds = (p) => (plc() ? E.PLC_HOLD.has(p.key) : E.BOARD_HOLD.has(p.type));
  const restOf = (key) => !!S.snap?.meta?.get(key)?.nc;
  const deadOf = (key) => !live() && !!S.snap?.dead?.has(key);

  // ---------------- design read ----------------
  function readDesign() {
    S.problems = B.problems();
    S.fwParts = plc() ? [] : B.curBoard().toNodeConfig(st.parts).parts;
  }

  function plcValues(values) {
    const by = new Map(S.rows.map((r) => [E.normAddr(r.device), r.tag_key])), out = {};
    S.map = new Map();
    if (!S.snap?.meta) return out;
    for (const [key, m] of S.snap.meta) {
      const k = m.address && by.get(E.normAddr(m.address));
      if (k) { S.map.set(key, k); if (k in values) out[key] = values[k]; }
    }
    return out;
  }

  // ---------------- polling real hardware ----------------
  async function poll() {
    clearTimeout(S.poll);
    if (!S.on) return;
    const c = window.Project?.sb, dev = device(), mid = machineFor(S.mode);
    if (dev !== S.dev || mid !== S.machine) Object.assign(S, { dev, machine: mid, seen: 0, at: 0, live: {}, want: {}, kept: 0 });
    if (c && mid && (dev || plc()) && !document.hidden) {
      if (plc() && S.tagsOf !== mid) {
        const { data } = await c.from("plc_tags").select("tag_key, device").eq("machine_id", mid);
        S.rows = data || []; S.tagsOf = data ? mid : null;
      }
      const src = $("f-source")?.value || "";
      let tq = c.from("telemetry").select("tag_values, received_at").eq("machine_id", mid);
      if (src) tq = tq.eq("source", src);
      const [g, r] = await Promise.all([
        dev ? c.from("gateways").select("gateway_id, last_seen_at, node_out").eq("gateway_id", dev).limit(1).maybeSingle() : {},
        tq.order("received_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (S.dev === dev && S.machine === mid && S.on) {
        Object.assign(S, {
          seen: g.data?.last_seen_at ? Date.parse(g.data.last_seen_at) : 0,
          want: g.data?.node_out || {},
          live: plc() ? plcValues(r.data?.tag_values || {}) : (r.data?.tag_values || {}),
          at: r.data?.received_at ? Date.parse(r.data.received_at) : 0,
        });
      }
      if (dev && online() && Date.now() - S.kept > LIVE_MS) {
        S.kept = Date.now();
        c.rpc("node_live", { p_device_id: dev }).then(() => {}, () => {});
      }
    }
    step();
    clearTimeout(S.poll);
    if (S.on) S.poll = setTimeout(poll, dev && window.OutCmd?.waiting(dev) ? FAST_MS : POLL_MS);
  }

  // ---------------- simulation step ----------------
  function step(forceDt) {
    if (!S.on) return;
    if (st.mode !== S.unit) { stop(); return; }
    const now = performance.now();
    const dt = forceDt ?? (S.lastTick ? Math.min(250, Math.max(16, now - S.lastTick)) : TICK);
    S.lastTick = now;

    // Gather real & forcedNone based on current sources
    const real = {}, forcedNone = new Set();
    const prevMeta = S.snap?.meta;
    if (prevMeta) {
      for (const key of prevMeta.keys()) {
        const s = sourceOf(key);
        if (s === "board") real[key] = S.live[key];
        else if (s === "none") forcedNone.add(key);
      }
    } else if (live()) {
      Object.assign(real, S.live);
    }

    S.snap = E.tick(S.engine, {
      mode: plc() ? "plc" : "board",
      live: live(),
      items: B.items(),
      design: plc() ? B.design() : null,
      plcRules: plc() ? B.curPlc() : null,
      boardRules: plc() ? null : B.curBoard(),
      problems: S.problems,
      fwParts: S.fwParts,
      blinkMs: Number(st.blinkMs) || 1000,
      web: S.web,
      real,
      forcedNone,
      rules: modeRules(),
      autoLogic: S.autoLogic,
      cpuRun: S.cpuRun,
      limitOf: B.limitOf,
    }, dt);

    paint();
  }

  function textOf(key) {
    const v = S.snap?.values?.[key], m = S.snap?.meta?.get(key), t = m?.tag;
    if (v === null || v === undefined) return "–";
    if (t?.type === "bool") return bit(v) ? "ON" : "OFF";
    if (!plc() && m?.partType === "keypad") {
      const idx = Math.round(num(v, 0));
      return idx > 0 ? `[${E.KEYPAD_LABELS[idx] || idx}]` : "–";
    }
    const val = Number(v);
    return Number.isFinite(val) ? val.toLocaleString(I18n.locale, { maximumFractionDigits: t?.decimals ?? 2 }) + (t?.unit ? ` ${t.unit}` : "") : String(v);
  }
  const srcText = (s) => (s === "web" ? "WEB" : plc() ? "PLC" : "BOARD");

  // ---------------- SVG rendering ----------------
  function placeOf(p) {
    const g = $("bd-svg")?.querySelector(`.bd-part[data-uid="${CSS.escape(p.uid)}"]`), f = g?.querySelector(".bd-part-frame"), name = g?.querySelector(".bd-name"), r = B.hooks.rect(p);
    if (!f || !name) return r && { ...r, cx: r.x + r.w / 2, ty: r.y, below: false };
    const m = g.transform.baseVal.consolidate()?.matrix, dx = m?.e || 0, dy = m?.f || 0, at = (k) => Number(f.getAttribute(k)), nb = name.getBBox(), sub = g.querySelector(".bd-sub")?.getBBox();
    const y = at("y") + dy, h = at("height"), below = nb.y + dy > y + h / 2, end = sub && sub.height ? Math.max(nb.y + nb.height, sub.y + sub.height) : nb.y + nb.height;
    return { x: at("x") + dx, y, w: at("width"), h, cx: nb.x + nb.width / 2 + dx, ty: (below ? end : nb.y) + dy, below };
  }

  function draw() {
    const layer = B.hooks.layer?.();
    if (!layer) return;
    if (!S.on || !S.snap) {
      if (S.lastSvg || layer.firstChild) { layer.innerHTML = ""; S.lastSvg = ""; }
      const svg = $("bd-svg");
      svg?.classList.remove("sim", "sim-led");
      return;
    }
    const scene = B.hooks.scene?.();
    const nextSvg = V ? V.render({
      items: B.items(),
      isPlc: plc(),
      live: live(),
      look: B.look || window.HwArt?.style || "symbol",
      scene,
      snap: S.snap,
      plcRules: plc() ? B.curPlc() : null,
      placeOf,
      textOf,
      srcText,
      sourceOf,
    }) : "";
    if (nextSvg !== S.lastSvg) {
      layer.innerHTML = nextSvg;
      S.lastSvg = nextSvg;
    }
    const svg = $("bd-svg");
    svg?.classList.toggle("sim", S.on);
    svg?.classList.toggle("sim-led", S.on && !plc() && !!S.snap.boardState?.ledOn);
  }

  // ---------------- Simulation Panel UI (#sim-box) ----------------
  const box = $("sim-box");

  function whyReal() {
    const rank = { viewer: 0, operator: 1, engineer: 2, admin: 3 }[window.Project?.role || "viewer"] ?? 0;
    return rank < 1 ? $t("เฉพาะ Operator ขึ้นไป") : !online() ? $t("บอร์ดออฟไลน์") : "";
  }

  function controlHtml(key, m) {
    const { item: p, tag: t, out, counter, virtual } = m;
    const src = sourceOf(key), label = esc(t.name || key), off = deadOf(key) ? " disabled" : "";
    if (counter) return "";
    if (out) {
      if (src === "none") return "";
      const no = src === "board" ? whyReal() : "";
      if (t.type === "bool") {
        const drv = S.snap.drivenBy?.get(key);
        const hint = src === "web" && (drv === "auto" || drv === "rule" || drv === "follow" || drv === "blink")
          ? `<span class="sim-drv">${esc(drv === "rule" ? $t("กติกา") : drv === "blink" ? $t("กะพริบ") : drv === "follow" ? $t("ติดตาม") : $t("ลอจิก"))}</span> ` : "";
        return `${hint}<span class="bd-zoom" role="group" aria-label="${label}">${[1, 0].map((v) => `<button class="ds-btn sm" type="button" data-sim-out="${esc(key)}" data-v="${v}"${no ? ` disabled title="${esc(no)}"` : off}>${v ? "ON" : "OFF"}</button>`).join("")}</span>`;
      }
      // Numeric actuator (servo, VFD Hz, proportional valve, L298N, NeoPixel hue)
      if (src !== "web") return "";
      const [a, b] = m.range || [0, 100], stepSz = b - a > 20 ? 1 : (b - a) / 100;
      const cur = S.snap.values[key] ?? a;
      return `<input type="range" min="${a}" max="${b}" step="${stepSz}" value="${esc(cur)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}><input type="number" class="ds-input" step="any" value="${esc(cur)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}>`;
    }
    if (src !== "web") return "";
    // PLC 3-position selector switch: show 3-way HAND | OFF | AUTO
    if (plc() && p.key === "sel3" && p.tags?.[0]?.key === key) {
      return `<span class="bd-zoom" role="group" aria-label="${label}">`
        + [[-1, "HAND"], [0, "OFF"], [1, "AUTO"]].map(([pos, txt]) => `<button class="ds-btn sm" type="button" data-sim-sel3="${esc(p.uid)}" data-pos="${pos}"${off}>${txt}</button>`).join("")
        + `</span>`;
    }
    if (plc() && p.key === "sel3") return `<span class="ds-hint">${$t("คุมร่วมกับปุ่มด้านบน")}</span>`;
    if (!plc() && p.type === "keypad") {
      return `<button class="ds-btn sm" type="button" data-sim-keyclear="${esc(p.uid)}"${off}>${$t("ล้างปุ่ม")}</button> <span class="ds-hint">${$t("กดปุ่มบนผังได้โดยตรง")}</span>`;
    }
    if (t.type === "bool") {
      const hold = holds(p);
      const txt = p.type === "estop" || p.key === "estop" ? $t("กด/ปลด E-Stop") : hold ? $t("กด") : $t("สลับ");
      return `<button class="ds-btn sm" type="button" data-sim-bit="${esc(key)}"${hold ? " data-hold" : ""}${off} aria-label="${label}">${txt}</button>`;
    }
    const [a, b] = m.range || [0, 100], stepSz = b - a > 20 ? 1 : (b - a) / 100;
    const cur = S.web[key] ?? S.snap.values[key] ?? a;
    return `<input type="range" min="${a}" max="${b}" step="${stepSz}" value="${esc(cur)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}><input type="number" class="ds-input" step="any" value="${esc(cur)}" data-sim-num="${esc(key)}" aria-label="${label}"${off}>`;
  }

  function renderHeaderTools() {
    const cpuBtn = $("sim-cpu"), autoBtn = $("sim-auto"), rulesBtn = $("sim-rules-btn"), rstBtn = $("sim-reset");
    const isSim = S.on && !live();
    if (cpuBtn) {
      cpuBtn.hidden = !isSim || !plc();
      const pwr = S.snap?.plcState?.powered;
      cpuBtn.textContent = !pwr ? $t("PLC ไม่มีไฟ") : S.cpuRun ? "▶ RUN" : "■ STOP";
      cpuBtn.setAttribute("aria-pressed", String(!!pwr && S.cpuRun));
      cpuBtn.disabled = !pwr;
    }
    if (autoBtn) {
      autoBtn.hidden = !isSim;
      autoBtn.textContent = S.autoLogic ? $t("ลอจิกอัตโนมัติ") : $t("บังคับมือ");
      autoBtn.setAttribute("aria-pressed", String(S.autoLogic));
    }
    if (rulesBtn) {
      rulesBtn.hidden = !isSim;
      const cnt = modeRules().filter((r) => r.enabled !== false).length;
      rulesBtn.textContent = cnt ? $t`กติกาควบคุม (${cnt})` : $t("กติกาควบคุม");
      rulesBtn.setAttribute("aria-pressed", String(S.rulesOpen));
    }
    if (rstBtn) rstBtn.hidden = !isSim;

    // Compact live logic rungs strip
    const rungBar = $("sim-rungs");
    if (rungBar) {
      const rungs = (plc() ? S.snap?.plcState?.activeRungs : S.snap?.boardState?.activeRungs) || [];
      rungBar.hidden = !isSim || !rungs.length;
      if (!rungBar.hidden) {
        rungBar.innerHTML = rungs.map((r) => `<span class="sim-rung ${r.active ? "on" : ""}"><i></i>${esc(r.text)}</span>`).join("");
      }
    }
  }

  function renderRulesPanel() {
    const panel = $("sim-rules-panel");
    if (!panel) return;
    const show = S.on && !live() && S.rulesOpen;
    panel.hidden = !show;
    if (!show || !S.snap) return;

    const entries = [...S.snap.meta.values()].filter((m) => !m.counter);
    const ins = entries.filter((m) => !m.out);
    const outs = entries.filter((m) => m.out);
    const rules = modeRules();
    const rKey = JSON.stringify([rules, ins.map((m) => [m.key, m.tag.name, m.tag.type]), outs.map((m) => [m.key, m.tag.name, m.tag.type]), I18n.lang]);
    if (rKey === S.rulesKey) return;
    S.rulesKey = rKey;

    const nameOf = (k) => S.snap.meta.get(k)?.tag?.name || k;
    const opLabels = { on: "= ON", off: "= OFF", rise: $t("ขอบขาขึ้น (↑)"), ">": ">", ">=": "≥", "<": "<", "<=": "≤", "==": "=", map: $t("ตามสัดส่วน") };
    const actLabels = { follow: $t("ตามสัญญาณ"), invert: $t("กลับค่า"), on: $t("สั่ง ON"), off: $t("สั่ง OFF"), toggle: $t("สลับสถานะ"), latch: $t("ค้าง ON"), unlatch: $t("ปลด OFF"), scale: $t("ส่งตามสัดส่วน") };

    const presets = E.suggestRules(S.snap.meta, plc());
    const presetHtml = presets.length
      ? `<div class="sim-presets"><span class="ds-hint">${$t("เพิ่มด่วน:")}</span>${presets.map((p, i) => `<button type="button" class="ds-btn sm ghost" data-sim-preset="${i}">+ ${esc(p.label)}</button>`).join("")}</div>`
      : "";

    const rowsHtml = rules.length
      ? `<ul class="sim-rule-list">${rules.map((r) => `<li><label class="sim-rule-chk"><input type="checkbox" data-rule-en="${esc(r.id)}"${r.enabled !== false ? " checked" : ""}></label>`
        + `<span>${$t("ถ้า")} <b>${esc(nameOf(r.srcKey))}</b> <code>${esc(opLabels[r.op] || r.op)}${["on", "off", "rise", "map"].includes(r.op) ? "" : " " + esc(r.value)}</code> → <b>${esc(nameOf(r.dstKey))}</b> (${esc(actLabels[r.action] || r.action)})</span>`
        + `<button type="button" class="ds-btn sm ghost danger" data-rule-del="${esc(r.id)}" aria-label="${esc($t("ลบ"))}">✕</button></li>`).join("")}</ul>`
      : `<p class="ds-hint sim-rule-empty">${$t("ยังไม่มีกติกาที่ตั้งเอง · เลือกเงื่อนไขด้านล่างเพื่อเชื่อมอินพุตขับเอาต์พุต")}</p>`;

    const formHtml = ins.length && outs.length
      ? `<form class="sim-rule-form" id="sim-rule-form">`
        + `<select name="src" class="ds-select" aria-label="${esc($t("อินพุตหรือเซนเซอร์"))}">${ins.map((m) => `<option value="${esc(m.key)}">${esc(m.tag.name || m.key)}</option>`).join("")}</select>`
        + `<select name="op" class="ds-select" aria-label="${esc($t("เงื่อนไข"))}">${Object.entries(opLabels).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>`
        + `<input name="val" class="ds-input num" type="number" step="any" value="50" aria-label="${esc($t("ค่าเกณฑ์"))}">`
        + `<span class="sim-arrow">→</span>`
        + `<select name="dst" class="ds-select" aria-label="${esc($t("เอาต์พุตเป้าหมาย"))}">${outs.map((m) => `<option value="${esc(m.key)}">${esc(m.tag.name || m.key)}</option>`).join("")}</select>`
        + `<select name="act" class="ds-select" aria-label="${esc($t("การทำงาน"))}">${Object.entries(actLabels).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>`
        + `<button type="submit" class="ds-btn sm primary">+ ${$t("เพิ่มกติกา")}</button></form>`
      : `<p class="ds-hint sim-rule-empty">${$t("วางอินพุต/เซนเซอร์ และเอาต์พุตบนผังอย่างน้อยอย่างละ 1 ตัวเพื่อสร้างกติกา")}</p>`;

    panel.innerHTML = presetHtml + rowsHtml + formHtml;
    syncRuleFormFields();
  }

  function syncRuleFormFields() {
    const form = $("sim-rule-form");
    if (!form) return;
    const op = form.elements.op.value;
    form.elements.val.hidden = ["on", "off", "rise", "map"].includes(op);
  }

  function table() {
    if (!S.snap) return;
    renderHeaderTools();
    renderRulesPanel();
    const meta = S.snap.meta;
    const key = JSON.stringify([
      [...meta].map(([k, m]) => [k, m.tag.name, m.tag.unit, m.mode, S.src[k], sourceOf(k), deadOf(k), S.snap.drivenBy?.get(k), m.virtual]),
      S.mode, S.autoLogic, S.cpuRun, online(), whyReal(), I18n.lang,
    ]);
    if (key !== S.tableKey && !box.contains(document.activeElement?.closest?.("input,select"))) {
      S.tableKey = key;
      box.querySelector("tbody").innerHTML = [...meta].map(([k, m]) => $t`<tr data-sim-row="${esc(k)}"><td><button type="button" class="io-kind" data-sim-go="${esc(m.uid)}">${esc(m.tag.name || k)}${m.address ? ` <small class="muted">${esc(m.address)}</small>` : ""}</button></td><td><b class="sim-now"></b></td><td class="sim-ctl">${controlHtml(k, m)}</td>
        <td>${m.virtual ? `<span class="ds-hint">${$t("จำลองเท่านั้น")}</span>` : `<select class="ds-select" data-sim-src="${esc(k)}"${live() ? " hidden" : ""} aria-label="ที่มาของ ${esc(m.tag.name || k)}">${[["auto", $t("อัตโนมัติ")], ["web", $t("จำลองในเว็บ")], ["board", $t("ของจริงบนบอร์ด")]].map(([v, n]) => `<option value="${v}"${(S.src[k] || "auto") === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`}</td><td><span class="sim-src"></span></td></tr>`).join("");
    }
    for (const tr of box.querySelectorAll("[data-sim-row]")) {
      const k = tr.dataset.simRow, m = meta.get(k);
      if (!m) continue;
      const b = tr.querySelector(".sim-now"), s = tr.querySelector(".sim-src"), src = sourceOf(k);
      const isDead = deadOf(k);
      const text = isDead ? (plc() && !S.snap.plcState.powered ? $t("ไม่มีไฟเลี้ยง") : $t("ต่อสายไม่ถูก")) : textOf(k);
      if (b.textContent !== text) b.textContent = text;
      b.className = "sim-now" + (isDead ? " dead" : bit(S.snap.values[k]) && m.tag.type === "bool" ? " on" : "");
      s.textContent = src === "none" ? $t("ไม่มีค่า") : srcText(src);
      s.className = "sim-src " + src;

      const outs = tr.querySelectorAll("[data-sim-out]");
      const v = outs.length && src === "board" && S.dev && !plc() && window.OutCmd ? OutCmd.view(S.dev, k, S.live[k]) : null;
      for (const o of outs) o.setAttribute("aria-pressed", String((v ? v.pressed : bit(S.snap.values[k])) === (o.dataset.v === "1")));
      if (v?.wait) b.textContent = v.late ? $t("บอร์ดยังไม่ตอบ") : $t("กำลังสั่ง…");

      // Sync 3-way selector pressed state
      const s3 = tr.querySelectorAll("[data-sim-sel3]");
      if (s3.length) {
        const curPos = S.snap.itemState.get(m.uid)?.selPos ?? 0;
        for (const btn of s3) btn.setAttribute("aria-pressed", String(Number(btn.dataset.pos) === curPos));
      }

      // Sync range/number inputs when driven dynamically (e.g. direct canvas drag or auto-rule)
      if (!tr.contains(document.activeElement)) {
        const curVal = S.snap.values[k];
        if (curVal !== null && curVal !== undefined && m.tag.type !== "bool") {
          for (const inp of tr.querySelectorAll(`[data-sim-num="${CSS.escape(k)}"]`)) {
            if (Number(inp.value) !== Number(curVal)) inp.value = String(curVal);
          }
        }
      }
    }
    const dev = plc() ? S.machine : device(), state = $("sim-state");
    if (state) {
      state.textContent = !dev ? $t("ไม่มีบอร์ด") : `${dev} · ${online() ? $t("ออนไลน์") : $t("ออฟไลน์")}`;
      state.className = "ds-state " + (dev && online() ? "run" : "idle");
    }
  }

  function paint() {
    const open = !$("tab-builder").hidden;
    if (open && $("tab-builder").dataset.view === "builder") { draw(); table(); }
    const now = JSON.stringify(S.snap?.values || {});
    if (now !== S.told) { S.told = now; window.dispatchEvent(new CustomEvent("plc:sim", { detail: { machine: S.machine } })); }
  }

  // ---------------- value setters & outputs ----------------
  function put(key, v) { S.web[key] = v; step(16); }

  async function output(key, on) {
    if (sourceOf(key) === "web") {
      // If PLC Auto-Ladder is actively driving this output, switch cleanly to Manual Force so the user's click works immediately
      if (plc() && S.autoLogic && S.snap?.drivenBy?.get(key) === "auto") {
        S.autoLogic = false;
        DS.toast($t("สลับเป็นโหมดบังคับมือเพื่อสั่งเอาต์พุตตรง"), "info");
      }
      // On PLC VFD FWD/REV or Dual Solenoid, automatically clear the opposite coil for clean UX
      if (plc() && on) {
        const m = S.snap?.meta?.get(key);
        if (m && (m.devKey === "vfd" || (m.devKey === "valve" && m.variant === "dual")) && m.item?.tags?.length >= 2) {
          for (const t of m.item.tags) if (t.key !== key) S.web[t.key] = false;
        }
      }
      put(key, on);
      keep();
      return;
    }
    if (plc()) { DS.toast($t("สั่ง PLC ได้ที่แผงควบคุมของหน้าบอร์ด"), "info"); return; }
    const no = whyReal(), dev = S.dev;
    if (no) { DS.toast(no, "info"); return; }
    const error = await OutCmd.press(window.Project.sb, dev, key, on);
    if (error) DS.toast($t("สั่งงานไม่สำเร็จ: ") + error.message, "error", 7000);
    else { S.want = { ...S.want, [key]: on }; poll(); }
  }

  function showRow(p) {
    const key = p.tags?.[0]?.key || E.virtualTagsOf(p, plc())[0]?.key;
    const tr = key && box.querySelector(`[data-sim-row="${CSS.escape(key)}"]`);
    if (!tr) return;
    tr.scrollIntoView({ block: "nearest" });
    box.querySelectorAll("tr.at").forEach((x) => x.classList.remove("at"));
    tr.classList.add("at");
  }

  // ---------------- Direct On-Diagram Interaction Handlers ----------------
  function parseAct(el) {
    const raw = el?.dataset?.simAct || el?.dataset?.simWheel || "";
    const parts = raw.split(":");
    return { kind: parts[0], uid: parts[1], a: parts[2], b: parts[3], c: parts[4] };
  }

  function applyJoy(p, pt, cx, cy, R) {
    if (!p?.tags || p.tags.length < 2) return;
    const dx = clamp((pt.x - p.x - cx) / (R * .65), -1, 1);
    const dy = clamp((pt.y - p.y - cy) / (R * .65), -1, 1);
    S.web[p.tags[0].key] = Math.round((dx + 1) * 50);
    S.web[p.tags[1].key] = Math.round((1 - dy) * 50);
    step(16);
  }

  function applyScrub(p, key, barX, barW, pt) {
    const m = S.snap?.meta?.get(key);
    if (!m) return;
    const [lo, hi] = m.range || [0, 100];
    const frac = clamp((pt.x - p.x - barX) / Math.max(1, barW), 0, 1);
    const dec = m.tag?.decimals ?? 1;
    const f = 10 ** dec;
    const val = Math.round((lo + frac * (hi - lo)) * f) / f;
    if (plc() && m.out && S.autoLogic && S.snap.drivenBy?.get(key) === "auto") S.autoLogic = false;
    put(key, val);
  }

  window.addEventListener("plc:out", () => { if (S.on) paint(); });

  Object.assign(B.hooks, {
    simDown(el, e, pt) {
      if (!S.on || live()) return;
      const info = parseAct(el);
      const p = info.uid ? B.itemOf(info.uid) : null;
      if (p) showRow(p);
      if (info.kind === "plc-run") {
        S.drag = { kind: "plc-run" };
        return;
      }
      if (!p) return;
      if (info.kind === "dial") {
        const k = p.tags?.[0]?.key;
        S.drag = { kind: "dial", p, key: k, sx: e.clientX, v0: num(S.snap?.values?.[k], 50) };
      } else if (info.kind === "servo") {
        const k = `__sim:${p.uid}:angle`;
        S.drag = { kind: "servo", p, key: k, sx: e.clientX, v0: num(S.snap?.values?.[k], 90) };
      } else if (info.kind === "enc") {
        S.drag = { kind: "enc", p, sx: e.clientX, acc: 0 };
      } else if (info.kind === "joy") {
        const cx = Number(info.a), cy = Number(info.b), R = Number(info.c);
        S.drag = { kind: "joy", p, cx, cy, R };
        applyJoy(p, pt, cx, cy, R);
      } else if (info.kind === "key") {
        E.pressKeypad(S.engine, S.web, p, Number(info.a));
        step(16);
        S.drag = { kind: "key", p };
      } else if (info.kind === "scrub") {
        const barX = Number(info.b), barW = Number(info.c);
        S.drag = { kind: "scrub", p, key: info.a, barX, barW };
        applyScrub(p, info.a, barX, barW, pt);
      } else {
        S.drag = { ...info, p };
      }
    },
    simMove(el, e, pt) {
      const d = S.drag;
      if (!d || !S.on || live()) return;
      if (d.kind === "dial" && d.key) {
        const next = clamp(Math.round(d.v0 + (e.clientX - d.sx) * 0.55), 0, 100);
        put(d.key, next);
      } else if (d.kind === "servo" && d.key) {
        const next = clamp(Math.round(d.v0 + (e.clientX - d.sx) * 0.9), 0, 180);
        put(d.key, next);
      } else if (d.kind === "enc") {
        const delta = e.clientX - d.sx - d.acc;
        if (Math.abs(delta) >= 12) {
          const steps = Math.trunc(delta / 12);
          d.acc += steps * 12;
          for (let i = 0; i < Math.abs(steps); i++) E.stepEncoder(S.engine, S.web, d.p, plc(), Math.sign(steps));
          step(16);
        }
      } else if (d.kind === "joy") {
        applyJoy(d.p, pt, d.cx, d.cy, d.R);
      } else if (d.kind === "scrub") {
        applyScrub(d.p, d.key, d.barX, d.barW, pt);
      }
    },
    simUp(el, e, cancel, moved) {
      const d = S.drag;
      S.drag = null;
      if (!d || cancel || !S.on || live()) return;
      if (d.kind === "plc-run") {
        if (!S.snap?.plcState?.powered) { DS.toast(S.snap?.plcState?.powerWhy || $t("ต่อไฟเลี้ยง PLC ก่อน"), "info"); return; }
        S.cpuRun = !S.cpuRun;
        step(16);
        return;
      }
      if (d.kind === "ch") {
        const idx = Number(d.a), tk = d.p.tags?.[idx]?.key;
        if (!tk || deadOf(tk)) return;
        output(tk, !bit(S.snap?.values?.[tk]));
        return;
      }
      if (d.kind === "sel3") {
        E.setSel3(S.web, d.p, Number(d.a));
        step(16); keep();
        return;
      }
      if (d.kind === "dial" && !moved && d.key) {
        const cur = num(S.snap?.values?.[d.key], 0);
        put(d.key, cur >= 100 ? 0 : Math.min(100, Math.round(cur / 10) * 10 + 10));
        keep();
        return;
      }
      if (d.kind === "servo" && !moved && d.key) {
        const cur = num(S.snap?.values?.[d.key], 90);
        put(d.key, cur < 45 ? 90 : cur < 135 ? 180 : 0);
        keep();
        return;
      }
      if (d.kind === "enc" && !moved) {
        E.stepEncoder(S.engine, S.web, d.p, plc(), 1);
        step(16); keep();
        return;
      }
      if (d.kind === "joy") {
        if (!moved && d.p.tags?.[2]) {
          const bk = d.p.tags[2].key;
          put(bk, !bit(S.web[bk]));
        } else if (moved && !e.shiftKey) {
          // Spring return to center (50, 50) unless Shift held
          S.web[d.p.tags[0].key] = 50;
          S.web[d.p.tags[1].key] = 50;
          step(16);
        }
        keep();
        return;
      }
      if (d.kind === "motor") {
        const k = `__sim:${d.p.uid}:${d.a}`;
        const cur = num(S.snap?.values?.[k], 0);
        put(k, cur === 0 ? 75 : cur > 0 ? -75 : 0);
        keep();
        return;
      }
      if (d.kind === "step") {
        const k = `__sim:${d.p.uid}:run`;
        put(k, !bit(S.snap?.values?.[k]));
        keep();
        return;
      }
      if (d.kind === "neopixel" && !moved) {
        const k = `__sim:${d.p.uid}:on`;
        put(k, !bit(S.snap?.values?.[k]));
        keep();
        return;
      }
      keep();
    },
    simWheel(el, e) {
      if (!S.on || live()) return false;
      const info = parseAct(el), p = B.itemOf(info.uid);
      if (!p) return false;
      const dir = e.deltaY < 0 ? 1 : -1;
      if (info.kind === "dial") {
        const k = p.tags?.[0]?.key; if (!k) return false;
        put(k, clamp(Math.round(num(S.snap?.values?.[k], 50) + dir * 5), 0, 100));
        return true;
      }
      if (info.kind === "enc") {
        E.stepEncoder(S.engine, S.web, p, plc(), dir);
        step(16);
        return true;
      }
      if (info.kind === "servo") {
        const k = `__sim:${p.uid}:angle`;
        put(k, clamp(Math.round(num(S.snap?.values?.[k], 90) + dir * 10), 0, 180));
        return true;
      }
      if (info.kind === "neopixel") {
        const k = `__sim:${p.uid}:hue`;
        put(k, ((Math.round(num(S.snap?.values?.[k], 210) + dir * 24) % 360) + 360) % 360);
        return true;
      }
      if (info.kind === "scrub") {
        const k = info.a, m = S.snap?.meta?.get(k); if (!m) return false;
        const [lo, hi] = m.range || [0, 100], inc = (hi - lo) * 0.05;
        const dec = m.tag?.decimals ?? 1, f = 10 ** dec;
        put(k, Math.round(clamp(num(S.snap?.values?.[k], lo) + dir * inc, lo, hi) * f) / f);
        return true;
      }
      return false;
    },
    /** Body press on a part (for momentary pushbuttons / foot switches / touch) */
    press(p) {
      if (!S.on || live() || !holds(p)) return;
      const key = p.tags?.[0]?.key;
      if (!key || sourceOf(key) !== "web" || deadOf(key)) return;
      S.held = key;
      put(key, !restOf(key));
    },
    release() {
      if (!S.held) return;
      const k = S.held; S.held = null;
      put(k, restOf(k));
    },
    /** Body tap on a part: toggles switches/sensors/contacts or single-channel outputs */
    tap(p) {
      if (!S.on) return;
      showRow(p);
      if (holds(p)) return;
      // 3-position selector body tap cycles HAND -> OFF -> AUTO -> HAND
      if (plc() && p.key === "sel3") {
        if (deadOf(p.tags?.[0]?.key)) return;
        const cur = S.snap?.itemState?.get(p.uid)?.selPos ?? 0;
        E.setSel3(S.web, p, cur === -1 ? 0 : cur === 0 ? 1 : -1);
        step(16); keep();
        return;
      }
      const key = (p.tags || []).map((t) => t.key).find((k) => S.snap?.meta?.get(k)?.tag?.type === "bool");
      const m = key && S.snap?.meta?.get(key);
      if (!key || !m || deadOf(key)) return;
      if (m.out) {
        const outs = (p.tags || []).filter((t) => S.snap.meta.get(t.key)?.out && !S.snap.meta.get(t.key)?.counter);
        if (outs.length === 1) {
          if (live() && m.mode !== "remote") return;
          output(key, !bit(S.snap.values[key]));
        }
      } else if (sourceOf(key) === "web") {
        if (!plc() && E.triggerPulseSensor(S.engine, S.web, key, p.type)) {
          step(16); keep();
        } else {
          put(key, !bit(S.snap.values[key]));
          keep();
        }
      }
    },
    key(p) { if (!S.on) return false; if (holds(p)) this.press(p); else this.tap(p); return true; },
    moved() { if (S.on) draw(); },
  });

  // ---------------- DOM Events inside #sim-box ----------------
  box.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-hold]");
    if (b && e.button === 0) { S.held = b.dataset.simBit; put(S.held, !restOf(S.held)); }
  });
  window.addEventListener("pointerup", () => B.hooks.release());
  window.addEventListener("blur", () => B.hooks.release());
  box.addEventListener("keydown", (e) => {
    const b = e.target.closest("[data-hold]");
    if (b && (e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); S.held = b.dataset.simBit; put(S.held, !restOf(S.held)); }
  });
  box.addEventListener("keyup", () => B.hooks.release());

  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "sim-cpu") { S.cpuRun = !S.cpuRun; step(16); return; }
    if (b.id === "sim-auto") { S.autoLogic = !S.autoLogic; S.tableKey = ""; step(16); keep(); return; }
    if (b.id === "sim-rules-btn") { S.rulesOpen = !S.rulesOpen; S.rulesKey = ""; renderHeaderTools(); renderRulesPanel(); return; }
    if (b.id === "sim-reset") {
      S.engine = E.createState();
      S.cpuRun = true;
      for (const [k, m] of S.snap?.meta || []) {
        if (m.out || m.virtual) delete S.web[k];
        else if (m.nc) S.web[k] = true;
      }
      step(16); keep();
      DS.toast($t("รีเซ็ตสถานะจำลองแล้ว"), "ok");
      return;
    }
    if (b.dataset.simGo) { B.select(b.dataset.simGo); return; }
    if (b.dataset.simSel3) {
      const p = B.itemOf(b.dataset.simSel3);
      if (p) { E.setSel3(S.web, p, Number(b.dataset.pos)); step(16); keep(); }
      return;
    }
    if (b.dataset.simKeyclear) {
      const p = B.itemOf(b.dataset.simKeyclear);
      if (p?.tags?.[0]) { put(p.tags[0].key, 0); keep(); }
      return;
    }
    if (b.dataset.simBit && !("hold" in b.dataset)) {
      const k = b.dataset.simBit, m = S.snap?.meta?.get(k);
      if (!plc() && m && E.triggerPulseSensor(S.engine, S.web, k, m.partType)) { step(16); keep(); }
      else { put(k, !bit(S.snap?.values?.[k])); keep(); }
      return;
    }
    if (b.dataset.simOut) { output(b.dataset.simOut, b.dataset.v === "1"); return; }
    if (b.dataset.simPreset != null) {
      const list = E.suggestRules(S.snap.meta, plc()), pick = list[Number(b.dataset.simPreset)];
      if (pick) {
        modeRules().push({ id: "r" + Date.now() + Math.floor(Math.random() * 99), enabled: true, ...pick.rule });
        S.rulesKey = ""; keep(); step(16);
      }
      return;
    }
    if (b.dataset.ruleDel) {
      const list = modeRules(), idx = list.findIndex((r) => r.id === b.dataset.ruleDel);
      if (idx >= 0) { list.splice(idx, 1); S.rulesKey = ""; keep(); step(16); }
    }
  });

  box.addEventListener("submit", (e) => {
    const form = e.target.closest("#sim-rule-form");
    if (!form) return;
    e.preventDefault();
    const srcKey = form.elements.src.value, op = form.elements.op.value, dstKey = form.elements.dst.value, action = form.elements.act.value;
    const value = Number(form.elements.val.value) || 0;
    if (!srcKey || !dstKey) return;
    modeRules().push({ id: "r" + Date.now(), enabled: true, srcKey, op, value, dstKey, action });
    S.rulesKey = ""; keep(); step(16);
  });

  box.addEventListener("input", (e) => {
    const k = e.target.dataset.simNum;
    if (!k || e.target.value === "") return;
    for (const o of box.querySelectorAll(`[data-sim-num="${CSS.escape(k)}"]`)) if (o !== e.target) o.value = e.target.value;
    const m = S.snap?.meta?.get(k);
    if (plc() && m?.out && S.autoLogic && S.snap.drivenBy?.get(k) === "auto") S.autoLogic = false;
    put(k, Number(e.target.value));
  });

  box.addEventListener("change", (e) => {
    if (e.target.name === "op" && e.target.closest("#sim-rule-form")) { syncRuleFormFields(); return; }
    if (e.target.dataset.ruleEn) {
      const r = modeRules().find((x) => x.id === e.target.dataset.ruleEn);
      if (r) { r.enabled = e.target.checked; keep(); step(16); }
      return;
    }
    const k = e.target.dataset.simSrc;
    if (k) { if (e.target.value === "auto") delete S.src[k]; else S.src[k] = e.target.value; step(16); }
    keep();
  });

  // ---------------- run & stop ----------------
  function start(mode = "sim") {
    const no = can(mode);
    if (no) { DS.toast(no, "info"); return; }
    if (S.on) stop();
    Object.assign(S, {
      on: true, mode, unit: st.mode, machine: null, live: {}, at: 0, seen: 0, tagsOf: null, rows: [],
      engine: E.createState(), snap: null, tableKey: "", rulesKey: "", lastTick: 0, cpuRun: true, rulesOpen: false, lastSvg: "",
    });
    readDesign();
    show();
    requestAnimationFrame(() => $("bd-zfit")?.click());
    clearInterval(S.timer);
    S.timer = setInterval(() => step(), TICK);
    step(TICK);
    poll();
  }

  function stop() {
    if (!S.on) return;
    S.on = false; S.held = null; S.drag = null; S.lastSvg = "";
    clearInterval(S.timer); clearTimeout(S.poll);
    keep(); show(); draw(); S.told = "";
    requestAnimationFrame(() => { if (!$("tab-builder").hidden) $("bd-zfit")?.click(); });
    window.dispatchEvent(new CustomEvent("plc:sim", { detail: { machine: S.machine } }));
  }

  function show() {
    box.hidden = !S.on;
    box.parentElement.classList.toggle("sim-on", S.on);
    $("bd-sim")?.setAttribute("aria-pressed", String(S.on && !live()));
    $("bd-mon")?.setAttribute("aria-pressed", String(S.on && live()));
    if ($("sim-title")) $("sim-title").textContent = live() ? $t("ค่าจริง") : $t("การจำลอง");
  }

  const toggle = (mode) => (S.on && S.mode === mode ? stop() : start(mode));
  $("bd-sim")?.addEventListener("click", () => toggle("sim"));
  $("bd-mon")?.addEventListener("click", () => toggle("live"));

  B.onChange(() => {
    if (!S.on) return;
    if (can(S.mode) || st.mode !== S.unit) { stop(); return; }
    readDesign();
    S.tableKey = ""; S.rulesKey = "";
    step(16);
    if ((device() || null) !== S.dev || machineFor(S.mode) !== S.machine) poll();
  });
  window.addEventListener("plc:logout", stop);

  window.Sim = {
    start, stop, toggle, can, compute: E.compute,
    set: (key, v) => put(key, v),
    get on() { return S.on; },
    get mode() { return S.mode; },
    get autoLogic() { return S.autoLogic; },
    get cpuRun() { return S.cpuRun; },
    setAutoLogic(v) { S.autoLogic = !!v; S.tableKey = ""; if (S.on) step(16); keep(); },
    setCpuRun(v) { S.cpuRun = !!v; if (S.on) step(16); },
    rules: () => modeRules(),
    addRule(rule) { modeRules().push({ id: "r" + Date.now(), enabled: true, ...rule }); S.rulesKey = ""; keep(); if (S.on) step(16); },
    clearRules() { modeRules().length = 0; S.rulesKey = ""; keep(); if (S.on) step(16); },
    snapshot: () => S.snap,
    value: (key) => (S.on && S.snap?.meta?.has(key) ? { text: textOf(key), v: S.snap.values[key], src: sourceOf(key) } : null),
    over(machine) {
      if (!S.on || live() || !machine || machine !== S.machine || !S.snap) return null;
      const out = {};
      for (const [k, m] of S.snap.meta) {
        if (m.virtual) continue;
        if (sourceOf(k) === "web" && S.snap.values[k] !== null && S.snap.values[k] !== undefined) out[S.map.get(k) || k] = S.snap.values[k];
      }
      return Object.keys(out).length ? out : null;
    },
  };
})();
