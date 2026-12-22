/* Device builder (platform v3 phase 4): page #builder "ออกแบบอุปกรณ์".
 * The user picks a board (31 drawn boards and every other ESP32 model of the Arduino core) or a PLC (366 models, or one they
 * describe), puts sensors and devices next to it and wires them by hand or with one button. Nothing is wired by itself.
 * This file: state, pointer and keyboard, inspector, saving, USB install. The rest comes from
 *  - hw_catalog.js + hw_parts.js + hw_boards.js + hw_plc.js (catalogs), hw_models.js (ESP32 models, loaded when the page opens)
 *  - hw_rules.js (what may be wired to what), hw_art*.js (pictures), hw_route.js (paths), hw_scene.js (places and SVG of the canvas)
 *  - flasher.js (Web Serial AiotNode installer)
 */
(() => {
  "use strict";
  const HW = window.HW_CATALOG;
  const HR = window.HwRules;
  if (!HW || !HR) { console.error("hw_catalog.js / hw_rules.js missing"); return; }

  // Pure helper: adapt any board def (legacy DevKit V1 or hw_boards.js entry) to HwArt.board() shape (mm)
  function boardUnit(def) {
    const size = def.size || def.size_mm || [28, 51.5];
    let pins = def.pins;
    if (!pins && (def.left || def.right)) {
      const lx = +(((size[0] - (def.row_spacing_mm ?? 25.4)) / 2)).toFixed(2);
      const rx = +(size[0] - lx).toFixed(2);
      const y0 = def.first_pin_mm ?? 10.2;
      pins = [
        ...(def.left || []).map((p, i) => ({ ...p, key: "L" + i, x: lx, y: +(y0 + i * 2.54).toFixed(2), dir: "L" })),
        ...(def.right || []).map((p, i) => ({ ...p, key: "R" + i, x: rx, y: +(y0 + i * 2.54).toFixed(2), dir: "R" })),
      ];
    }
    return { ...def, size, pins: pins || [] };
  }

  // Convert legacy 1100-wide pixel positions from older saved node_configs into 0.1 mm coordinates
  function migrateLegacyPositions(parts, boardW, boardH) {
    const bx = 0, by = 0;
    let lY = -60, rY = -60;
    return parts.map((p, idx) => {
      if (p.unit === "0.1mm") return p;
      const isLeft = (p.x ?? 40) < 550;
      const x = isLeft ? bx - 520 : bx + boardW + 220;
      const y = isLeft ? (lY += 260) - 260 : (rY += 260) - 260;
      return { ...p, x, y, unit: "0.1mm", _i: idx };
    });
  }
  /** highest number in the uids ("p7", "d12"): the next item gets a number nobody has */
  const maxSeq = (list) => (list || []).reduce((m, x) => Math.max(m, parseInt(String(x.uid).replace(/\D/g, ""), 10) || 0), 0);

  window.BuilderHelpers = { boardUnit, migrateLegacyPositions, maxSeq };
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  if (!$("tab-builder")) return;
  const HA = window.HwArt, HS = window.HwScene, PLC = window.HW_PLC, PARTS = HW.parts;
  if (!HA || !HS || !PLC) { console.error("hw_art*.js / hw_scene.js / hw_plc.js missing"); return; }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (t, k, ms) => (window.DS?.toast ? DS.toast(t, k, ms) : alert(t));
  const announce = (msg) => {
    const el = $("bd-live");
    if (!el) return;
    el.textContent = msg;
    clearTimeout(announce._t);
    announce._t = setTimeout(() => { el.textContent = ""; }, 1200);
  };

  const keyOf = (k) => window.Project?.key?.(k) || k;              // the drawing on the page belongs to the project
  const SAVE_KEY = keyOf("plc.builder.v3");
  const LEGACY_KEY = keyOf("plc.builder.v2");

  const st = {
    mode: "board",                  // "board" | "plc"
    setup: false,                   // the user has chosen the unit (page #setup); before that the table, the diagram and the code stay closed
    ids: [],                        // device names of the other projects of the user
    kind: null,                     // list shown on #setup: "iot" | "plc" | "mcu" (null = that of the unit in use)
    maker: "",
    boardId: HW.board.id,
    plcId: PLC.byId.has("fx5u-32mr-es") ? "fx5u-32mr-es" : PLC.models[0].id,
    customPlc: null,                // { id, custom } settings of the PLC the user described
    // board mode
    parts: [],
    seq: 0,
    readMs: 2000,
    blinkMs: 1000,
    sendMs: 10000,
    // plc mode
    plcDesign: null,
    plcSeq: 0,
    // interaction
    selected: null,                 // uid (part or field device)
    wireSel: null,                  // { kind: "part"|"dev"|"jumper", uid?, pin?, key? }
    pending: null,                  // picked end of a new wire: { from: "part"|"board"|"dev"|"plc"|"bus", uid?, pin?, key? }
    undo: [],
    redo: [],
    ready: false,                   // the draft has been read (nothing is saved over it before that)
    // filters & viewport
    unitQ: "",
    palQ: "",
    view: { x: 0, y: 0, u: 3 },     // u = drawing units (0.1 mm) per screen pixel
    fitU: 3,
    fitted: true,
    // cloud
    devices: [],
    devicesFor: null,
    noNodeColumns: false,
    token: null,
    designs: [],
    designsFor: null,
    noDesignsTable: false,
    designId: null,
    tagRows: new Map(),             // tag_key -> { alarm_low, alarm_high, display } of the machine the values go to
    tagsOf: null,
  };
  const listeners = new Set();      // other views of the same design (iotable.js)
  const changed = () => listeners.forEach((f) => f());

  const curBoard = () => HR.board(st.boardId) || HR.board(HW.board.id);
  const curPlc = () => HR.plc(st.plcId) || HR.plc(PLC.models[0].id);
  const variantOf = (p) => { const d = PARTS[p.type]; return d.variants[p.variant] || d.variants[d.defaultVariant]; };
  const pinsOf = (p) => variantOf(p).pins;
  const wiresOf = (p) => p.wires || (p.wires = {});
  /** the PLC the user described becomes a model of the catalogue; only its settings are stored */
  function registerCustom(c) {
    const m = PLC.custom(c.custom || {});
    m.id = c.id;
    PLC.byId.set(m.id, m);
    return m;
  }
  function ensurePlcDesign() {
    const L = curPlc();
    if (!st.plcDesign) st.plcDesign = L.newDesign();
    else if (st.plcDesign.model !== L.id) st.plcDesign = L.adopt(st.plcDesign);
    return st.plcDesign;
  }
  const items = () => (st.mode === "board" ? st.parts : ensurePlcDesign().devices);
  const itemOf = (uid) => items().find((x) => x.uid === uid);
  const dropSelection = () => { st.selected = null; st.wireSel = null; st.pending = null; };

  // ---------------- ESP32 models of the Arduino core (113 KB, loaded when the page opens) ----------------
  const isModel = (id) => String(id || "").startsWith("core:");
  let modelsJob = null;
  function ensureModels() {
    if (window.HW_MODELS) return Promise.resolve(true);
    if (!modelsJob) modelsJob = new Promise((done) => {
      const s = document.createElement("script");
      s.src = "hw_models.js";
      s.onload = () => { done(true); if (st.ready && st.mode === "board") renderUnitSelector(); };
      s.onerror = () => { modelsJob = null; s.remove(); done(false); };
      document.head.appendChild(s);
    });
    return modelsJob;
  }

  // ---------------- state snapshot / undo / storage ----------------
  const stateSnap = () => JSON.stringify({
    mode: st.mode, boardId: st.boardId, plcId: st.plcId, customPlc: st.customPlc,
    parts: st.parts, seq: st.seq, plcDesign: st.plcDesign, plcSeq: st.plcSeq,
  });
  function pushUndo(snap) {
    st.undo.push(snap);
    if (st.undo.length > 50) st.undo.shift();
    st.redo.length = 0;
  }
  const snapshot = () => pushUndo(stateSnap());
  function stepBack(from, to, none, done) {
    const s = from.pop();
    if (!s) { toast(none, "info"); return; }
    to.push(stateSnap());
    const unit = () => `${st.mode}|${st.mode === "board" ? st.boardId : st.plcId}`, was = unit();
    Object.assign(st, JSON.parse(s));
    dropSelection();
    if (st.customPlc) registerCustom(st.customPlc);
    const other = unit() !== was;
    if (other) syncModeUI(); else if (st.mode === "plc") renderPlcAddons(curPlc().model);
    refresh();
    if (other || st.fitted) fitView();
    announce(done);
  }
  const undo = () => stepBack(st.undo, st.redo, $t("ไม่มีขั้นให้ย้อน"), $t("ย้อนกลับหนึ่งขั้น"));
  const redo = () => stepBack(st.redo, st.undo, $t("ไม่มีขั้นให้ทำซ้ำ"), $t("ทำซ้ำหนึ่งขั้น"));
  function saveLocal() {
    if (!st.ready || (window.Project && !window.Project.boot && window.Project.enabled)) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 4, setup: st.setup, mode: st.mode, boardId: st.boardId, plcId: st.plcId, customPlc: st.customPlc,
        parts: st.parts, seq: st.seq, readMs: st.readMs, blinkMs: st.blinkMs, sendMs: st.sendMs,
        plcDesign: st.plcDesign, plcSeq: st.plcSeq, designId: st.designId,
      }));
    } catch (e) { /* storage full */ }
  }
  function readDraft() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || localStorage.getItem(LEGACY_KEY) || "null"); } catch (e) { return null; }
  }
  /** parts from a draft, a saved design or a device: known types only, wires to pins this board has, no overlap */
  function takeParts(list) {
    const B = curBoard(), u = boardUnit(B.def);
    const clean = (list || []).filter((p) => p && PARTS[p.type]).map((p) => ({
      ...p,
      variant: PARTS[p.type].variants[p.variant] ? p.variant : PARTS[p.type].defaultVariant,
      tags: Array.isArray(p.tags) ? p.tags : PARTS[p.type].tags.map((t) => ({ ...t })),
      wires: Object.fromEntries(Object.entries(p.wires || {}).filter(([, k]) => B.HEADER.has(k))),
    }));
    st.parts = migrateLegacyPositions(clean, u.size[0] * 10, u.size[1] * 10);
    st.seq = maxSeq(st.parts);
    HS.followBoard(B, B, st.parts, 0);
  }
  function takeDesign(design) {
    const L = curPlc();
    const d = { ...L.newDesign(), ...design, devices: (design?.devices || []).filter((x) => x && PLC.devices[x.key]) };
    d.jumpers = d.jumpers || {}; d.addons = (d.addons || []).filter((a) => PLC.addons[a]);
    st.plcDesign = d.model === L.id ? d : L.adopt(d);
    L.prune(st.plcDesign);
    st.plcSeq = maxSeq(st.plcDesign.devices);
    HS.followPlc(HS.frame(L, st.plcDesign), L, st.plcDesign, 0);
  }
  function restoreDraft(s) {
    if (!s) return false;
    try {
      if (s.mode === "plc") st.mode = "plc";
      if (s.boardId && HR.board(s.boardId)) st.boardId = s.boardId;
      if (s.customPlc?.custom && s.customPlc.id) { st.customPlc = { id: s.customPlc.id, custom: s.customPlc.custom }; registerCustom(st.customPlc); }
      if (s.plcId && PLC.byId.has(s.plcId)) st.plcId = s.plcId;
      if (Array.isArray(s.parts)) takeParts(s.parts);
      Object.assign(st, { readMs: s.readMs || 2000, blinkMs: s.blinkMs || 1000, sendMs: s.sendMs || 10000 });
      if (s.plcDesign && Array.isArray(s.plcDesign.devices)) takeDesign(s.plcDesign);
      return true;
    } catch (e) { console.warn("builder draft", e); return false; }
  }

  // ---------------- unit selector & top bar ----------------
  const option = (value, text, on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(text)}</option>`;
  function grouped(list, groupOf, optionOf) {
    const groups = new Map();
    for (const x of list) { const g = groupOf(x); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
    return [...groups].map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(optionOf).join("")}</optgroup>`).join("");
  }
  /** "iot": a board our firmware runs on · "mcu": any other board, drawing and code only · "plc" */
  const kindOfBoard = (b) => (HW.chips?.[b.chip || b.def?.chip]?.fw ? "iot" : "mcu");
  const unitKind = () => (st.mode === "plc" ? "plc" : kindOfBoard(curBoard().def));
  function renderUnitSelector() {
    const sel = $("bd-unit-sel"), words = st.unitQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (text) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)); };
    const badge = (text, kind) => `<span class="bd-badge${kind ? " " + kind : ""}">${esc(text)}</span>`;
    const none = (n) => `<option value="" selected${n ? " hidden" : " disabled"}>${esc(n ? $t`พบ ${n} รุ่น` : $t("ไม่พบรุ่นที่ค้นหา"))}</option>`;
    const kind = st.kind || unitKind(), other = kind !== unitKind(), badges = [];
    /** the list of makers belongs to the kind; a maker that has nothing here is let go */
    const ofMaker = (all, makerOf) => {
      const makers = [...new Set(all.map(makerOf))];
      if (!makers.includes(st.maker)) st.maker = "";
      $("su-maker").innerHTML = option("", $t("ทุกยี่ห้อ"), !st.maker) + makers.map((m) => option(m, m, m === st.maker)).join("");
      return st.maker ? all.filter((x) => makerOf(x) === st.maker) : all;
    };
    let html, M = null;
    if (kind !== "plc") {
      const B = curBoard(), makerOf = (b) => b.maker || $t("อื่น ๆ");
      const list = ofMaker([...HR.boards(), ...HR.models()].filter((b) => kindOfBoard(b) === kind), makerOf).filter((b) => match(`${b.name} ${b.maker || ""} ${b.chip || ""} ${HW.chips?.[b.chip]?.name || ""} ${b.id}`));
      html = grouped(list, makerOf, (b) => option(b.id, b.name, !other && b.id === B.id));
      if (other || !list.some((b) => b.id === B.id)) html = none(list.length) + html;
    } else {
      M = curPlc().model;
      const own = st.customPlc ? [PLC.byId.get(st.customPlc.id)] : [];
      const list = ofMaker([...own, ...PLC.models], (m) => (m.custom ? $t("กำหนดเอง") : m.brand)).filter((m) => match(`${m.brand} ${m.series} ${m.name} ${m.id} ${PLC.OUT_TH[m.out] || ""}`));
      html = grouped(list, (m) => (m.custom ? $t("กำหนดเอง") : `${m.brand} · ${m.series}${m.verified ? "" : $t(" (ขั้วยังไม่ได้ตรวจกับคู่มือ)")}`), (m) => option(m.id, `${m.name} (${PLC.OUT_TH[m.out] || m.out})`, !other && m.id === M.id));
      if (other || !list.some((m) => m.id === M.id)) html = none(list.length) + html;
    }
    if (st.mode === "board") {
      const B = curBoard(), chip = B.chip || {};
      badges.push(badge(`${chip.name || B.def.chip || ""} · ${B.logic} V`));
      if (B.flash) badges.push(badge($t("ติดตั้งจากหน้านี้ได้"), "ok"));
      else if (B.def.nf || chip.fw) badges.push(badge($t("ติดตั้งจากหน้านี้ไม่ได้"), "warn"));
      else badges.push(badge($t("ออกแบบวงจรอย่างเดียว")));
      if (B.flash && chip.fw !== "ready") badges.push(badge($t("เฟิร์มแวร์ยังไม่ได้ลองบนบอร์ดจริง"), "warn"));
      if (B.def.model) badges.push(badge($t("ตำแหน่งขาในภาพไม่ใช่ของบอร์ดจริง"), "warn"));
      else if (!B.verified) badges.push(badge($t("ขาบอร์ดยังไม่ได้ตรวจกับเอกสาร"), "warn"));
      $("bd-board").textContent = B.name;
    } else {
      M = curPlc().model;
      badges.push(badge(`${M.supply === "ac" ? "220 VAC" : "24 VDC"} · ${PLC.OUT_TH[M.out] || M.out}`));
      badges.push(badge(PLC.LINK_TH[M.link] || "", M.link === "ready" ? "ok" : "warn"));
      if (!M.verified && !M.custom) badges.push(badge($t("ชื่อและตำแหน่งขั้วยังไม่ได้ตรวจกับคู่มือ"), "warn"));
      $("bd-board").textContent = M.custom ? M.name : `${M.brand} ${M.name}`;
      renderPlcAddons(M);
    }
    sel.innerHTML = html;
    $("bd-unit-badges").innerHTML = other ? "" : badges.join("");
    $("bd-top-badges").innerHTML = badges.join("");
    $("bd-top-name").textContent = $("bd-board").textContent;
    for (const b of document.querySelectorAll("[data-bd-kind]")) b.setAttribute("aria-selected", String(b.dataset.bdKind === kind));
    const iot = unitKind() === "iot";                                              // only our firmware takes a diagram; the others keep it as a design
    $("bd-sec-save").hidden = $("bd-go-install").hidden = !iot;
    if (!iot) $("bd-sec-design").open = true;
    $("bd-plc-bar").hidden = kind !== "plc";
    for (const el of [$("bd-ext24").closest("label"), $("bd-addons")]) el.hidden = other;
    $("wz-unit").textContent = other ? "" : $("bd-board").textContent;
  }

  function renderPlcAddons(M) {
    const box = $("bd-addons"), design = ensurePlcDesign();
    const ext = $("bd-ext24"), always = M.supply !== "ac" || !M.pins.some((p) => p.kind === "p24s");   // no 24 V output: the panel always has its own supply
    ext.checked = always || !!design.ext24;
    ext.disabled = always;
    if (!M.addons) { box.innerHTML = ""; return; }
    const counts = {};
    for (const a of design.addons || []) counts[a] = (counts[a] || 0) + 1;
    box.innerHTML = $t`<span class="ds-hint">โมดูลขยาย</span>` + Object.entries(PLC.addons).map(([k, a]) => {
      const c = counts[k] || 0;
      return `<button type="button" class="ds-btn sm bd-addon-btn${c ? " active" : ""}" data-addon="${esc(k)}" title="${esc(a.short)}">${esc(a.name)}${c ? ` ×${c}` : ""}</button>`;
    }).join("") + ((design.addons || []).length ? $t`<button type="button" class="ds-btn sm ghost" data-addon-clear>ถอดโมดูล</button>` : "");
  }

  function syncModeUI() {
    const isBoard = st.mode === "board";
    $("bd-starter").textContent = isBoard ? $t("เริ่มจาก Blink") : $t("ต่อไฟเลี้ยง PLC");
    $("bd-pal-title").textContent = isBoard ? $t("ชิ้นส่วน / เซนเซอร์") : $t("อุปกรณ์หน้างาน 24 V");
    $("bd-sec-timing").hidden = !isBoard;
    $("bd-plc-tags-btn").hidden = isBoard;
    renderUnitSelector();
    renderPalette();
  }

  // ---------------- palette with realistic SVG thumbs ----------------
  const thumbCache = new Map();
  function thumb(key, g) {
    key = HA.style + key;
    if (HA.style === "symbol") { const [k, id] = key.slice(6).split(":"); return HA.glyph(id, k === "p"); }
    if (!thumbCache.has(key)) thumbCache.set(key, g ? `<svg viewBox="${HA.fit(g, 16)}" aria-hidden="true">${g.svg}</svg>` : `<span class="bd-ico" aria-hidden="true"></span>`);
    return thumbCache.get(key);
  }
  const palOpen = new Set();        // groups of the list that are unfolded (names of both modes)
  $("bd-palette").addEventListener("click", (e) => {
    const s = e.target.closest("summary"), g = s?.parentElement.dataset.group;
    if (g && !st.palQ.trim()) { if (palOpen.has(g)) palOpen.delete(g); else palOpen.add(g); }
  });
  function renderPalette() {
    const words = st.palQ.trim().toLowerCase().split(/\s+/).filter(Boolean), board = st.mode === "board";
    const all = Object.entries(board ? PARTS : PLC.devices);
    const list = all.filter(([k, d]) => { const t = `${k} ${d.name} ${d.short || ""} ${d.group} ${d.desc || ""}`.toLowerCase(); return words.every((w) => t.includes(w)); });
    const groups = (board ? HW.groups || [...new Set(all.map(([, d]) => d.group))] : PLC.groups).filter((g) => list.some(([, d]) => d.group === g));
    const tagOf = (k, d) => {
      if (!board) return d.need ? [$t`ต้องมี ${PLC.addons[d.need]?.name || d.need}`, true] : null;
      const fw = HW.fwOf ? HW.fwOf(k) : k;
      if (fw !== "multi" && !HR.FW_TYPES.has(fw)) return [d.since ? $t`รอเฟิร์มแวร์ ${d.since}` : $t("ดูผังอย่างเดียว"), true];
      return d.memo ? [$t("ค่าทั่วไป"), false] : null;
    };
    $("bd-pal-count").textContent = `${list.length}/${all.length}`;
    if (!groups.some((g) => palOpen.has(g))) palOpen.add(groups[0]);
    $("bd-palette").innerHTML = groups.map((g) => `<details class="bd-pal-group" data-group="${esc(g)}"${words.length || palOpen.has(g) ? " open" : ""}><summary>${esc(g)} <span>${list.filter(([, d]) => d.group === g).length}</span></summary>${list.filter(([, d]) => d.group === g).map(([k, d]) => {
      const tag = tagOf(k, d);
      return $t`<div class="bd-pal-item" role="button" tabindex="0" draggable="true" data-type="${esc(k)}" data-add="${esc(k)}" title="${esc(d.name)}" aria-label="เพิ่ม ${esc(d.name)}">
        <span class="bd-pal-thumb">${board ? thumb("b:" + k, HA.part(k, d.defaultVariant)) : thumb("p:" + k, HA.device(k, d.def))}</span>
        <span class="bd-pal-meta"><span class="bd-pal-name">${esc(d.short || d.name)}</span>${tag ? `<span class="bd-pal-tag${tag[1] ? " warn" : ""}">${esc(tag[0])}</span>` : ""}</span>
      </div>`;
    }).join("")}</details>`).join("") || `<p class="ds-hint">${board ? $t("ไม่พบชิ้นส่วน") : $t("ไม่พบอุปกรณ์")}</p>`;
  }

  // ---------------- canvas: places and SVG come from hw_scene.js, one <g> per layer, only changed layers are replaced ----------------
  const cv = $("bd-canvas");
  const LAYERS = ["unit", "rails", "wires", "tags", "items"];
  const hooks = { layer: () => layer?.sim, rect: (p) => rectOf(p.uid), scene: () => scene, toSvg: (x, y) => toSvg(x, y) };      // test run (sim.js): press, release, tap, moved, simDown/Move/Up/Wheel
  let layer = null, drawn = {}, scene = null, lastUi = {};
  function canvasSvg() {
    if (!layer) {
      cv.innerHTML = `<svg id="bd-svg" class="bd-svg" role="img">${HA.defs()}<defs><pattern id="bd-grid" width="100" height="100" patternUnits="userSpaceOnUse"><circle cx="50" cy="50" r="3.2" class="bd-griddot"/></pattern></defs>
        <rect x="-60000" y="-60000" width="120000" height="120000" fill="url(#bd-grid)" class="bd-bg"/>${LAYERS.map((k) => `<g data-layer="${k}"></g>`).join("")}<g data-layer="sim"></g><g data-layer="over"></g></svg>`;
      layer = Object.fromEntries([...cv.querySelectorAll("[data-layer]")].map((g) => [g.dataset.layer, g]));
      drawn = {};
    }
    return $("bd-svg");
  }
  // a wire moved by hand keeps its corners with its item ({ to, pts } per pin) or, for a jumper, with the design
  const bendBox = (w, make) => { const o = w.kind === "jumper" ? ensurePlcDesign() : itemOf(w.uid); return o && (o.bends || (make ? (o.bends = {}) : null)); };
  const bendOf = (w) => bendBox(w)?.[w.kind === "jumper" ? w.key : w.pin];
  const sameWire = (a, b) => !!a && !!b && (a.kind === "jumper" || b.kind === "jumper" ? a.kind === b.kind && a.key === b.key : a.uid === b.uid && a.pin === b.pin);
  const sceneWire = (w) => scene?.wires.find((x) => x.kind !== "feed" && sameWire(x, w));
  const keepBend = (w) => { bendBox(w, true)[w.kind === "jumper" ? w.key : w.pin] = HS.bendOf(w); };
  function straighten(w) {
    if (!sceneWire(w)?.own) return false;
    snapshot();
    delete bendBox(w)[w.kind === "jumper" ? w.key : w.pin];
    refresh();
    return true;
  }
  /** places and wire paths; the last ones again when only the selection or a name changed (routing takes up to a second on a full drawing) */
  let sceneKey = "";
  function sceneOf(L) {
    const design = L && ensurePlcDesign(), place = (x) => [x.uid, x.type || x.key, x.variant, x.x, x.y, x.wires];
    const key = HA.style + JSON.stringify(L ? [L.id, design.ext24, design.addons, design.jumpers, design.devices.map(place)] : [st.boardId, st.parts.map(place)]);
    if (key !== sceneKey) { scene = L ? HS.plc(L, design) : HS.board(curBoard(), st.parts); sceneKey = key; }
    return HS.applyBends(scene, bendOf);
  }
  const put = (k, html) => { if (drawn[k] !== html) { layer[k].innerHTML = html; drawn[k] = html; } };
  const levels = (problems) => ({ bad: new Set(problems.filter((x) => x.level === "error" && x.uid).map((x) => x.uid)), warn: new Set(problems.filter((x) => x.level === "warn" && x.uid).map((x) => x.uid)) });
  const yes = (v) => (v.ok ? "can" : "cannot");

  /** a wire between two terminals or rails of the panel: which one is the PLC terminal -> { ok, why, key, to } */
  function jumperOf(L, design, a, b) {
    const rail = (k) => k[0] === "@";
    if (rail(a) && rail(b)) return { ok: false, why: $t("ต่อรางไฟสองรางเข้าด้วยกันไม่ได้") };
    let first = null;
    for (const [key, to] of rail(a) ? [[b, a]] : rail(b) ? [[a, b]] : [[a, b], [b, a]]) {
      const v = { ...L.jumperVerdict(design, key, to), key, to };
      if (v.ok) return v;
      first = first || v;
    }
    return first;
  }
  function boardUi(B, problems) {
    const pd = st.pending, part = pd?.from === "part" ? itemOf(pd.uid) : null, pin = part && pinsOf(part).find((x) => x.name === pd.pin), h0 = pd?.from === "board" ? B.HEADER.get(pd.key) : null;
    const taken = pin && pin.type === "signal" && !B.shared(pin.kind) ? B.owners(st.parts, part.uid) : new Map();
    return { selected: st.selected, wireSel: st.wireSel, pending: pd, ...levels(problems),
      mark: pin ? (h) => (h.gpio != null && taken.has(h.gpio) ? "cannot" : yes(B.connectVerdict(part, pin, h))) : null,
      markPin: h0 ? (p, q) => (q.type === "nc" ? "cannot" : yes(B.connectVerdict(p, q, h0))) : null };
  }
  function plcUi(L, design, problems) {
    const pd = st.pending, d = pd?.from === "dev" ? itemOf(pd.uid) : null, pin = d && L.pinsOf(d).find((x) => x.n === pd.pin), key = pd && pd.from !== "dev" ? pd.key : null;
    const taken = pin ? L.used(design, d.uid) : new Map();
    return { selected: st.selected, wireSel: st.wireSel, pending: pd, ...levels(problems),
      mark: pin ? (k) => (taken.has(k) ? "cannot" : yes(L.connectVerdict(design, d, pin, k))) : key ? (k) => (k === key ? "" : yes(jumperOf(L, design, key, k))) : null,
      markPin: key ? (x, q) => yes(L.connectVerdict(design, x, q, key)) : null };
  }

  function renderCanvas() {
    const svg = canvasSvg();
    let out, problems;
    if (st.mode === "board") {
      const B = curBoard();
      problems = B.check(st.parts);
      out = HS.drawBoard(B, st.parts, sceneOf(null), lastUi = boardUi(B, problems));
      svg.setAttribute("aria-label", $t`ผังการต่อสาย ${B.name}`);
    } else {
      const L = curPlc(), design = ensurePlcDesign();
      problems = L.check(design);
      out = HS.drawPlc(L, design, sceneOf(L), lastUi = plcUi(L, design, problems));
      svg.setAttribute("aria-label", $t`ผังการต่อสาย ${L.model.name}`);
    }
    svg.classList.toggle("plc", st.mode === "plc");
    for (const k of LAYERS) put(k, out[k]);
    drawEnds();
    renderProblems(problems);
  }
  /** grips on both ends of the selected wire: drag one to another pin */
  function drawEnds() {
    const list = wireEnds() ? pinList() : [];
    layer.over.innerHTML = (wireEnds() || []).map((e, i) => { const p = list.find((q) => samePin(q, e)); return p ? `<circle class="bd-grip" data-grip="${i}" cx="${p.x}" cy="${p.y}" r="10"/>` : ""; }).join("");
  }
  /** while an item is dragged: only its wires and the terminal rails are drawn again */
  function renderDrag() {
    const ui = { ...lastUi, wiresOnly: true }, L = st.mode === "plc" ? curPlc() : null;
    sceneKey = "";
    scene = L ? HS.plc(L, ensurePlcDesign(), { quick: true }) : HS.board(curBoard(), st.parts, { quick: true });
    HS.applyBends(scene, bendOf);
    const out = L ? HS.drawPlc(L, ensurePlcDesign(), scene, ui) : HS.drawBoard(curBoard(), st.parts, scene, ui);
    put("rails", out.rails);
    put("wires", out.wires);
  }

  /** while a wire is dragged: the same places, only the wires again */
  function renderWires() {
    const ui = { ...lastUi, wireSel: st.wireSel, wiresOnly: true }, L = st.mode === "plc" ? curPlc() : null;
    put("wires", (L ? HS.drawPlc(L, ensurePlcDesign(), scene, ui) : HS.drawBoard(curBoard(), st.parts, scene, ui)).wires);
  }

  // ---------------- problems & firmware gate ----------------
  function renderProblems(problems) {
    const errs = problems.filter((p) => p.level === "error"), warns = problems.filter((p) => p.level === "warn"), count = items().length;
    const line = (x, cls, mark) => `<li class="${cls}">${x.uid ? `<button type="button" class="bd-goto" data-goto="${esc(x.uid)}">${mark} ${esc(x.text)}</button>` : `${mark} ${esc(x.text)}`}</li>`;
    const failed = scene?.failed?.length || 0, ins = st.mode === "board" ? curBoard().install(st.parts) : null;
    $("bd-check").innerHTML = !count ? $t`<li class="info">ยังไม่มีชิ้นส่วนบนผัง</li>`
      : (errs.length ? "" : $t`<li class="ok">✓ ต่อสายถูกต้อง ขาไม่ซ้ำ (${count} ชิ้น)</li>`)
        + errs.map((x) => line(x, "err", "✕")).join("")
        + (failed ? $t`<li class="warn">! สาย ${failed} เส้นไม่มีทางเดิน (เส้นประ) ขยับชิ้นงานให้ห่างกัน หรือกดจัดวางใหม่</li>` : "")
        + warns.map((x) => line(x, "warn", "!")).join("")
        + (ins?.ok && !errs.length ? $t`<li class="ok">✓ พร้อมบันทึกลงบอร์ด</li>` : "");

    if (st.mode === "board") {
      const box = $("bd-fw-warn");
      box.textContent = ins.ok ? "" : [...ins.board, ...ins.parts.map((x) => x.text)].join(" · ");
      box.hidden = ins.ok;
      $("bd-save-btn").disabled = !st.parts.length || errs.length > 0 || !ins.ok;
      renderDeviceNotes();
      $("bd-install-btn").disabled = !curBoard().flash || busy;
    }
  }
  $("bd-check").addEventListener("click", (e) => {
    const uid = e.target.closest("[data-goto]")?.dataset.goto;
    if (!uid || !itemOf(uid)) return;
    dropSelection();
    st.selected = uid;
    refresh();
    showItem(uid);
  });

  // ---------------- circuit symbols (hw_sym.js) or pictures ----------------
  const LOOK_KEY = "plc.look";
  function setLook(look) {
    const next = look === "picture" ? "picture" : "symbol";
    if (next === HA.style) return;
    const board = st.mode === "board", L = board ? null : curPlc(), before = board ? null : HS.frame(L, ensurePlcDesign());
    HA.style = next;
    try { localStorage.setItem(LOOK_KEY, next); } catch { /* not kept */ }
    if (board) HS.followBoard(curBoard(), curBoard(), st.parts, 0); else HS.followPlc(before, L, ensurePlcDesign(), 0);
    lookUI(); renderPalette(); refresh(); fitView();
  }
  function lookUI() {
    for (const b of document.querySelectorAll("[data-look]")) b.setAttribute("aria-pressed", String(b.dataset.look === HA.style));
    cv.classList.toggle("symbol", HA.style === "symbol");
  }
  for (const b of document.querySelectorAll("[data-look]")) b.addEventListener("click", () => setLook(b.dataset.look));
  try { if (localStorage.getItem(LOOK_KEY) === "picture") HA.style = "picture"; } catch { /* symbols */ }
  lookUI();

  // ---------------- zoom & fit ----------------
  const MIN_U = { board: 1.25, plc: 2.4 };   // a small board is not blown up to fill the canvas
  const cvSize = () => cv.getBoundingClientRect();
  function applyView() {
    const svg = canvasSvg(), r = cvSize(), { x, y, u } = st.view, f = (v) => Math.round(v * 10) / 10;
    if (r.width > 20 && r.height > 20) svg.setAttribute("viewBox", `${f(x)} ${f(y)} ${f(r.width * u)} ${f(r.height * u)}`);
    svg.style.setProperty("--u", u.toFixed(3));
    $("bd-zfit").textContent = `${Math.round((st.fitU / u) * 100)}%`;
  }
  function centreOn(x, y, u) {
    const r = cvSize();
    st.view = { x: x - (r.width * u) / 2, y: y - (r.height * u) / 2, u };
    applyView();
  }
  function fitView() {
    const r = cvSize(), b = scene?.bounds;
    st.fitted = true;
    if (!b || r.width < 50 || r.height < 50) return;      // the page is not shown: done when it gets its size
    st.fitU = Math.max(b.w / r.width, b.h / r.height, MIN_U[st.mode]);
    centreOn(b.x + b.w / 2, b.y + b.h / 2, st.fitU);
  }
  function zoomBy(factor, clientX, clientY) {
    const r = cvSize(), { x, y, u } = st.view, px = clientX == null ? r.width / 2 : clientX - r.left, py = clientY == null ? r.height / 2 : clientY - r.top;
    const u2 = Math.max(Math.min(0.5, st.fitU), Math.min(st.fitU * 3.5, u * factor));
    st.view = { x: x + px * (u - u2), y: y + py * (u - u2), u: u2 };
    st.fitted = false;
    applyView();
  }
  const rectOf = (uid) => { const it = itemOf(uid); return it && (st.mode === "board" ? HS.partRect(curBoard(), it) : HS.devRect(curPlc(), ensurePlcDesign(), it)); };
  /** the whole drawing again when an item lies outside of what is seen */
  function showItem(uid) {
    const q = rectOf(uid), r = cvSize(), v = st.view;
    if (q && (q.x < v.x || q.y < v.y || q.x + q.w > v.x + r.width * v.u || q.y + q.h > v.y + r.height * v.u)) fitView();
  }
  let lastSize = null;
  new ResizeObserver(() => {
    const r = cvSize(), was = lastSize;
    if (r.width < 50 || r.height < 50) return;
    lastSize = { w: r.width, h: r.height };
    if (st.fitted || !was) { fitView(); return; }
    st.view = { ...st.view, x: st.view.x + ((was.w - r.width) * st.view.u) / 2, y: st.view.y + ((was.h - r.height) * st.view.u) / 2 };   // same middle, same scale
    applyView();
  }).observe(cv);

  // ---------------- inspector ----------------
  const RAILS = ["@+24V", "@0V", "@L", "@N", "@PE"];
  const railName = (L, design, k) => L.BUS_TH[L.pot(design, k)] || k;
  const termName = (T, k) => { const t = T.get(k); return !t ? k : t.addon ? `${PLC.addons[t.addon].name} ${t.idx} · ${t.name}` : t.name; };
  /** Alarm limits and look of a value: what was typed here, else what the machine's tag has now */
  const limitOf = (t, k) => (t[k] !== undefined ? t[k] : st.tagRows.get(t.key)?.[{ hi: "alarm_high", lo: "alarm_low", show: "display" }[k]] ?? null);
  const LOOKS = () => window.PlcTags?.DISPLAYS || { number: $t("ตัวเลข") };
  function limitFields(t, i) {
    const num = (k, label) => `<label>${label}${t.unit ? ` (${esc(t.unit)})` : ""} <input type="number" step="any" data-tlimit="${i}|${k}" value="${esc(limitOf(t, k) ?? "")}"></label>`;
    return $t`<div class="bd-calgrid">${num("hi", $t("เตือนเมื่อ ≥"))}${num("lo", $t("เตือนเมื่อ ≤"))}</div>
      <label>แสดงผลเป็น <select data-tshow="${i}">${Object.entries(LOOKS()).map(([k, x]) => option(k, x, (limitOf(t, "show") || "number") === k)).join("")}</select></label>`;
  }
  function tagFields(tags, unit, ends) {
    return (tags || []).map((t, i) => $t`<fieldset class="bd-tag"><legend>${unit ? $t("ค่าที่ส่ง") : $t("แท็ก")} ${i + 1}</legend>
      <label>ชื่อค่า <input data-tkey="${i}" value="${esc(t.key)}" pattern="[a-z][a-z0-9_]{0,39}" spellcheck="false"></label>
      <label>ชื่อแสดง <input data-tname="${i}" value="${esc(t.name)}"></label>
      ${t.type === "float" ? $t`<label>หน่วย <input data-tunit="${i}" value="${esc(t.unit || "")}"></label>` : ""}${ends?.(t, i) || ""}${t.type === "bool" ? "" : limitFields(t, i)}</fieldset>`).join("");
  }
  /** What the sensor shows, or what the valve or drive does, at the two ends of its signal: the tag of the analog channel gets its scale from them. */
  function rangeFields(L, d) {
    const pin = L.pinsOf(d).find((p) => p.k === "ai" || p.k === "ao"), at = pin && (L.isCurrent(d, pin) ? ["4 mA", "20 mA"] : ["0 V", "10 V"]);
    return (t, i) => {
      const r = at && L.rangeOf(d, i);
      return r ? `<div class="bd-calgrid">${at.map((s, k) => $t`<label>ค่าที่ ${s}${t.unit ? ` (${esc(t.unit)})` : ""} <input type="number" step="any" data-trange="${i}|${k}" value="${r[k]}"></label>`).join("")}</div>` : "";
    };
  }
  function inspectWire(box) {
    const w = st.wireSel;
    let title = "";
    if (w.kind === "part") {
      const p = itemOf(w.uid), h = p && curBoard().HEADER.get(wiresOf(p)[w.pin]);
      if (h) title = `${PARTS[p.type].short || PARTS[p.type].name} ${w.pin} → ${h.label}`;
    } else {
      const L = curPlc(), design = ensurePlcDesign(), T = L.terminals(design), d = w.kind === "dev" ? itemOf(w.uid) : null, to = d ? d.wires?.[w.pin] : w.kind === "jumper" ? design.jumpers?.[w.key] : null;
      const name = to && (to[0] === "@" ? railName(L, design, to) : termName(T, to));
      if (to) title = d ? `${PLC.devices[d.key].short || PLC.devices[d.key].name} ${w.pin} → ${name}` : $t`ขั้ว ${termName(T, w.key)} → ${name}`;
    }
    if (!title) return false;
    box.innerHTML = $t`<h3>สาย ${esc(title)}</h3><button class="ds-btn sm danger" type="button" data-unwire-one>ถอดสายเส้นนี้</button>${sceneWire(w)?.own ? $t` <button class="ds-btn sm" type="button" data-straighten>จัดเส้นอัตโนมัติ</button>` : ""}`;
    return true;
  }
  function inspectBoard(box, B) {
    const facts = B.def.facts || [];
    box.innerHTML = `<h3>${esc(B.name)}</h3>
      ${B.def.src ? `<p class="small muted">${esc(B.def.src)}</p>` : ""}
      ${facts.length ? `<ul class="small">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}`;
  }
  /** Own numbers of a sensor whose reading has to be matched with the real one: typed, or worked out from one or two measured points */
  function calFields(p) {
    const lin = HR.linOf(p), k = HR.perUnitOf(p);
    if (!lin && !k) return "";
    const unit = (k ? p.tags[1] : p.tags[0])?.unit || "", raw = HW.fwOf(p.type) === "hx711" ? $t("ค่าดิบ") : "mV", pts = st.cal?.uid === p.uid ? st.cal.pts : [];
    const num = (attr, v, label) => `<input type="number" step="any" ${attr} value="${esc(v ?? "")}"${label ? ` aria-label="${esc(label)}"` : ""}>`;
    const own = k ? $t`<label>พัลส์ต่อ 1 ${esc(unit || $t("หน่วย"))} ${num("data-perunit", k)}</label>`
      : $t`<label>สัญญาณที่ค่า 0 (${raw}) ${num(`data-lin="0"`, lin[0])}</label><label>${esc(unit || $t("ค่า"))} ต่อ 1 ${raw} ${num(`data-lin="1"`, lin[1])}</label>`;
    const rows = (k ? [0] : [0, 1]).map((i) => `<tr><td>${k ? $t("ปริมาณรวม") : $t`จุดที่ ${i + 1}`}</td><td>${num(`data-calpt="${i * 2}"`, pts[i * 2], $t`จุดที่ ${i + 1} ค่าที่ระบบแสดง`)}</td><td>${num(`data-calpt="${i * 2 + 1}"`, pts[i * 2 + 1], $t`จุดที่ ${i + 1} ค่าจริง`)}</td></tr>`).join("");
    return $t`<details class="bd-ds bd-cal"${st.cal?.uid === p.uid ? " open" : ""}><summary>สอบเทียบ${p.was ? $t` <span class="bd-badge warn">ยังไม่ได้บันทึกลงอุปกรณ์</span>` : p.lin || p.k ? $t` <span class="bd-badge ok">ตั้งเอง</span>` : ""}</summary>
      <div class="bd-calgrid">${own}</div>
      <table class="bd-pins"><thead><tr><th></th><th>ค่าที่ระบบแสดง</th><th>ค่าจริง</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="bd-calbtns"><button class="ds-btn sm" type="button" data-cal-do>คำนวณจากค่าจริง</button>
      ${p.lin || p.k ? $t`<button class="ds-btn sm ghost" type="button" data-cal-reset>ใช้ค่าของรุ่น</button>` : ""}</div></details>`;
  }
  function inspectPart(box, B, p) {
    const def = PARTS[p.type], v = variantOf(p), variants = Object.entries(def.variants), fw = HW.fwOf ? HW.fwOf(p.type) : p.type, okFw = fw === "multi" || HR.FW_TYPES.has(fw);
    const taken = B.owners(st.parts, p.uid);
    const rows = v.pins.map((pin) => {
      const cur = wiresOf(p)[pin.name];
      if (pin.type === "nc") return $t`<tr><td>${esc(pin.name)}</td><td class="muted">ไม่ต่อ (NC)</td></tr>`;
      const opts = [...B.HEADER.values()].filter((h) => h.key === cur || B.connectVerdict(p, pin, h).ok).map((h) => {
        const used = h.key !== cur && pin.type === "signal" && !B.shared(pin.kind) && h.gpio != null && taken.has(h.gpio);
        return `<option value="${esc(h.key)}"${h.key === cur ? " selected" : ""}${used ? " disabled" : ""}>${esc(h.label)}${h.gpio != null && !h.label.includes(String(h.gpio)) ? ` (IO${h.gpio})` : ""}${used ? $t(" · ใช้แล้ว") : ""}</option>`;
      }).join("");
      return $t`<tr><td title="${esc(pin.desc || "")}">${esc(pin.name)}</td><td><select data-wire-pin="${esc(pin.name)}" aria-label="ขา ${esc(pin.name)}"><option value="">— ไม่ต่อ —</option>${opts}</select></td></tr>`;
    }).join("");
    box.innerHTML = $t`<h3>${esc(def.name)}</h3>
      <div class="bd-badges">${def.memo ? $t`<span class="bd-badge warn">ค่าทั่วไป ยังไม่ยืนยันกับ datasheet</span>` : ""}
        ${!okFw ? `<span class="bd-badge warn">${def.since ? $t`รอเฟิร์มแวร์ ${esc(def.since)}` : $t("ดูผังอย่างเดียว")}</span>` : ""}</div>
      <p class="small muted">${esc(def.desc || "")}</p>
      ${variants.length > 1 ? $t`<label>แบบ <select data-variant>${variants.map(([k, x]) => option(k, x.label, p.variant === k)).join("")}</select></label>` : ""}
      ${v.pins.length ? $t`<table class="bd-pins"><thead><tr><th>ขา</th><th>ต่อกับขาบอร์ด</th></tr></thead><tbody>${rows}</tbody></table>
      <button class="ds-btn sm" type="button" data-auto-one>ต่อสายชิ้นนี้อัตโนมัติ</button>` : ""}
      ${def.modes ? $t`<label>การทำงาน <select data-mode>${def.modes.map(([m, t]) => option(m, t, p.mode === m)).join("")}</select></label>` : ""}
      ${tagFields(p.tags, true)}
      ${calFields(p)}
      <details class="bd-ds"><summary>ข้อมูลทางไฟฟ้า</summary>
        <ul class="small">${v.supply ? $t`<li>ไฟเลี้ยง ${v.supply[0]}–${v.supply[1]} V</li>` : ""}${v.current_ma ? $t`<li>กินไฟราว ${v.current_ma} mA</li>` : ""}
        ${(v.extras || []).map((e) => `<li>${esc(e.value || `${e.r1}/${e.r2}`)} ${e.why ? `: ${esc(e.why)}` : ""}</li>`).join("")}
        ${(v.facts || []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
        ${(def.sources || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" class="small">${esc(s.title)}</a>`).join("<br>")}
      </details>
      <button class="ds-btn sm danger" type="button" data-remove>ลบชิ้นส่วนนี้</button>`;
  }
  function inspectPlc(box, L, design) {
    const M = L.model, T = L.terminals(design), supply = M.pins.filter((q) => ["p24s", "p0s"].includes(q.kind));
    const rows = [...T.values()].filter((p) => ["L", "N", "PE", "dcp", "dcn", "p24s", "p0s", "ss", "com", "com0", "aic", "aoc"].includes(p.kind)).map((p) => {
      const cur = design.jumpers?.[p.key] || "";
      const opts = [...RAILS.map((k) => [k, $t`ราง ${railName(L, design, k)}`]), ...supply.filter((q) => q.key !== p.key).map((q) => [q.key, $t`ขั้ว ${q.name} ของ PLC`])]
        .filter(([k]) => k === cur || L.jumperVerdict(design, p.key, k).ok).map(([k, t]) => option(k, t, k === cur)).join("");
      return $t`<tr><td>${esc(termName(T, p.key))}</td><td><select data-jumper="${esc(p.key)}" aria-label="ขั้ว ${esc(p.name)}"><option value="">— ไม่ต่อ —</option>${opts}</select></td></tr>`;
    }).join("");
    box.innerHTML = $t`<h3>${esc(M.custom ? M.name : `${M.brand} ${M.name}`)}</h3>
      ${M.src ? `<p class="small muted">${esc(M.src)}</p>` : ""}
      ${M.note ? `<p class="small muted">${esc(M.note)}</p>` : ""}
      <details class="bd-ds" open><summary>ไฟเลี้ยงและคอมมอน</summary>
        <table class="bd-pins"><thead><tr><th>ขั้ว PLC</th><th>ต่อกับ</th></tr></thead><tbody>${rows}</tbody></table>
      </details>`;
  }
  function inspectDevice(box, L, design, d) {
    const dev = PLC.devices[d.key], v = L.variantOf(d), T = L.terminals(design), taken = L.used(design, d.uid), variants = Object.entries(dev.variants), facts = [...(dev.facts || []), ...(v.facts || [])];
    const targets = [...RAILS.map((k) => [k, $t`ราง ${railName(L, design, k)}`]), ...[...T.keys()].map((k) => [k, termName(T, k)])];
    const rows = L.pinsOf(d).map((pin) => {
      const cur = d.wires?.[pin.n] || "";
      const opts = targets.filter(([k]) => k === cur || L.connectVerdict(design, d, pin, k).ok).map(([k, t]) => {
        const used = k !== cur && taken.has(k);
        return `<option value="${esc(k)}"${k === cur ? " selected" : ""}${used ? " disabled" : ""}>${esc(t)}${used ? $t(" · ใช้แล้ว") : ""}</option>`;
      }).join("");
      return $t`<tr><td title="${esc(pin.desc || "")}">${esc(pin.n)}</td><td><select data-dwire-pin="${esc(pin.n)}" aria-label="ขา ${esc(pin.n)}"><option value="">— ไม่ต่อ —</option>${opts}</select></td></tr>`;
    }).join("");
    box.innerHTML = $t`<h3>${esc(dev.name)}</h3>
      <div class="bd-badges"><span class="bd-badge warn">ค่ากระแสและชื่อขั้วโดยทั่วไป</span></div>
      ${dev.desc ? `<p class="small muted">${esc(dev.desc)}</p>` : ""}
      ${variants.length > 1 ? $t`<label>แบบ <select data-dvariant>${variants.map(([k, x]) => option(k, x.label, d.variant === k)).join("")}</select></label>` : ""}
      <table class="bd-pins"><thead><tr><th>ขา</th><th>ต่อกับขั้วหรือรางไฟ</th></tr></thead><tbody>${rows}</tbody></table>
      <button class="ds-btn sm" type="button" data-auto-one>ต่อสายอุปกรณ์นี้อัตโนมัติ</button>
      ${tagFields(d.tags, false, rangeFields(L, d))}
      ${facts.length ? $t`<details class="bd-ds" open><summary>ข้อควรระวัง</summary><ul class="small">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></details>` : ""}
      <button class="ds-btn sm danger" type="button" data-remove>ลบอุปกรณ์นี้</button>`;
  }
  function renderInspector() {
    const box = $("bd-inspect");
    if (st.wireSel) { if (inspectWire(box)) return; st.wireSel = null; }
    const it = st.selected && itemOf(st.selected);
    if (st.mode === "board") { if (it) inspectPart(box, curBoard(), it); else inspectBoard(box, curBoard()); return; }
    const L = curPlc(), design = ensurePlcDesign();
    if (it) inspectDevice(box, L, design, it); else inspectPlc(box, L, design);
  }

  function refresh() { renderCanvas(); renderInspector(); saveLocal(); changed(); }

  // ---------------- actions: place, connect, auto-wire, remove ----------------
  /** at: { x, y } = where the item's middle goes (dropped from the list); else a free place on the side its wires go to */
  function place(type, at) {
    const board = st.mode === "board", B = board ? curBoard() : null, L = board ? null : curPlc(), design = board ? null : ensurePlcDesign();
    const d = board ? PARTS[type] : PLC.devices[type];
    if (!d) return;
    if (board && type === "led_builtin" && st.parts.some((p) => p.type === "led_builtin")) { toast($t("มี LED บนบอร์ดแล้ว"), "info"); return; }
    if (items().length >= (board ? 24 : 40)) { toast(board ? $t("ใส่ได้ไม่เกิน 24 ชิ้นส่วน") : $t("ใส่ได้ไม่เกิน 40 อุปกรณ์"), "error"); return; }
    snapshot();
    const p = board ? B.newPart(st.parts, type, ++st.seq, 0, 0) : L.newDevice(design, type, ++st.plcSeq, 0, 0);
    if (board) p.unit = "0.1mm";
    items().push(p);
    if (at) {
      const r = board ? HS.partRect(B, p) : HS.devRect(L, design, p);
      p.x = Math.round((at.x - r.x - r.w / 2) / 10) * 10;
      p.y = Math.round((at.y - r.y - r.h / 2) / 10) * 10;
      settle(p);
    } else Object.assign(p, board ? HS.spotPart(B, st.parts, p) : HS.spotDevice(L, design, p));
    dropSelection();
    st.selected = p.uid;
    refresh();
    showItem(p.uid);
    announce($t`วาง ${d.short || d.name} แล้ว`);
    return p;
  }
  /** an item put down on top of something goes to the nearest free place */
  const settle = (it) => (st.mode === "board" ? HS.settlePart(curBoard(), st.parts, it) : HS.settleDevice(curPlc(), ensurePlcDesign(), it));

  /** puts a wire where the verdict allows it, else says why not */
  function wire(vd, set) {
    st.pending = null;
    if (!vd.ok) { toast($t("ต่อไม่ได้: ") + vd.why, "error", 6000); refresh(); return; }
    snapshot();
    set();
    if (vd.warn) toast(vd.warn, "info", 6000);
    refresh();
  }
  /** The three kinds of wire as plans: { ok, why, warn, set } · nothing is changed before set(). A pin that another signal uses is refused. */
  function planBoard(uid, pinName, hkey) {
    const B = curBoard(), p = itemOf(uid), pin = p && pinsOf(p).find((x) => x.name === pinName), h = B.HEADER.get(hkey);
    if (!pin || !h) return { ok: false, why: $t("ไม่พบขา") };
    const vd = B.connectVerdict(p, pin, h), set = () => { wiresOf(p)[pin.name] = hkey; };
    if (!vd.ok || pin.type !== "signal" || B.shared(pin.kind) || h.gpio == null) return { ...vd, set };
    const other = itemOf(B.owners(st.parts, uid).get(h.gpio)), own = pinsOf(p).find((x) => x !== pin && x.type === "signal" && wiresOf(p)[x.name] === hkey);
    if (other || own) return { ok: false, why: $t`${h.label} ใช้กับ ${other ? PARTS[other.type].short || PARTS[other.type].name : own.name} แล้ว` };
    return { ...vd, set };
  }
  function planDevice(uid, pinName, target) {
    const L = curPlc(), design = ensurePlcDesign(), d = itemOf(uid), pin = d && L.pinsOf(d).find((x) => x.n === pinName);
    if (!pin) return { ok: false, why: $t("ไม่พบขั้ว") };
    const vd = L.connectVerdict(design, d, pin, target);
    if (vd.ok && L.used(design, uid).has(target)) return { ok: false, why: $t`${termName(L.terminals(design), target)} ใช้กับอุปกรณ์อื่นแล้ว` };
    return { ...vd, set: () => { (d.wires = d.wires || {})[pin.n] = target; } };
  }
  function planJumper(a, b) {
    const design = ensurePlcDesign(), v = jumperOf(curPlc(), design, a, b);
    return { ...v, set: () => { (design.jumpers = design.jumpers || {})[v.key] = v.to; } };
  }
  const go = (plan) => wire(plan, plan.set);
  const connectBoard = (...a) => go(planBoard(...a)), connectDevice = (...a) => go(planDevice(...a)), connectJumper = (...a) => go(planJumper(...a));
  /** the wire between two picked ends (see st.pending); null = these two cannot be a pair */
  function planOf(a, b) {
    const item = (x) => x.from === "part" || x.from === "dev";
    if (item(a) && item(b)) return null;
    if (item(a) || item(b)) {
      const [d, t] = item(a) ? [a, b] : [b, a];
      return (d.from === "part" ? planBoard : planDevice)(d.uid, d.pin, t.key);
    }
    return st.mode === "board" ? null : planJumper(a.key, b.key);
  }
  function connect(a, b) {
    const plan = planOf(a, b);
    if (plan) go(plan);
    return !!plan;
  }

  /** The two ends of the selected wire, as pins: [end at the item, end at the board, PLC or rail]; null when there is none */
  function wireEnds() {
    const w = st.wireSel, rail = (key) => ({ from: key[0] === "@" ? "bus" : "plc", key });
    if (!w) return null;
    if (w.kind === "jumper") { const to = ensurePlcDesign().jumpers?.[w.key]; return to ? [rail(w.key), rail(to)] : null; }
    const to = itemOf(w.uid)?.wires?.[w.pin];
    return !to ? null : w.kind === "part" ? [{ from: "part", uid: w.uid, pin: w.pin }, { from: "board", key: to }] : [{ from: "dev", uid: w.uid, pin: w.pin }, rail(to)];
  }
  const cutWire = (w) => { if (w.kind === "jumper") delete ensurePlcDesign().jumpers?.[w.key]; else delete itemOf(w.uid)?.wires?.[w.pin]; };
  /** One end of the selected wire goes to another pin. When that pin does not take it, the wire stays as it was. */
  function moveWire(end, to) {
    const w = st.wireSel, ends = wireEnds();
    if (!ends || samePin(ends[end], to)) { refresh(); return; }
    const before = stateSnap(), keep = ends[1 - end], back = () => { if (w.kind === "jumper") ensurePlcDesign().jumpers[w.key] = ends[1].key; else itemOf(w.uid).wires[w.pin] = ends[1].key; };
    cutWire(w);
    const plan = planOf(keep, to);
    if (!plan?.ok) { back(); toast($t("ย้ายไม่ได้: ") + (plan?.why || $t("ปลายสองข้างนี้ต่อกันไม่ได้")), "error", 6000); refresh(); return; }
    plan.set();
    pushUndo(before);
    if (w.kind !== "jumper") st.wireSel = end ? w : { ...w, uid: to.uid, pin: to.pin }; else st.wireSel = null;
    if (plan.warn) toast(plan.warn, "info", 6000);
    refresh();
    announce($t("ย้ายสายแล้ว"));
  }

  function removeSelectedWire() {
    const w = st.wireSel;
    if (!w) return;
    snapshot();
    cutWire(w);
    st.wireSel = null;
    refresh();
    announce($t("ถอดสายแล้ว"));
  }
  const removeSelected = () => (st.wireSel ? removeSelectedWire() : removeSelectedItem());
  function removeSelectedItem() {
    if (!st.selected) return;
    snapshot();
    if (st.mode === "board") st.parts = st.parts.filter((x) => x.uid !== st.selected);
    else { const design = ensurePlcDesign(); design.devices = design.devices.filter((x) => x.uid !== st.selected); curPlc().prune(design); }
    dropSelection();
    refresh();
    announce($t("ลบแล้ว"));
  }

  /** Wires the open pins of these items; the number of wires on a board (a PLC does not count them) */
  function wireAll(list) {
    if (st.mode === "board") { const B = curBoard(); return list.reduce((n, p) => n + B.autoWire(st.parts, p, HS.sideOf(B, p)), 0); }
    const L = curPlc(), design = ensurePlcDesign();
    L.autoPower(design);
    for (const d of L.wireOrder(list)) L.autoWire(design, d);
    return 0;
  }
  function autoAll(onlyUid) {
    const before = stateSnap(), n = wireAll(items().filter((x) => !onlyUid || x.uid === onlyUid));
    if (stateSnap() === before) { toast($t("ไม่มีขาที่ต่อเพิ่มได้"), "info"); return; }
    pushUndo(before);
    st.pending = null;
    refresh();
    toast(n ? $t`ต่อสายให้ ${n} เส้น` : $t("ต่อสายให้แล้ว"), "ok");
  }

  // ---------------- another board or PLC: the items stay, with the wires that are right there too ----------------
  function changeBoard(id) {
    const B0 = curBoard();
    st.boardId = id;
    const B1 = curBoard();
    B1.adopt(B0, st.parts);
    HS.followBoard(B0, B1, st.parts);
  }
  function changePlc(id) {
    const L0 = curPlc(), old = ensurePlcDesign(), before = HS.frame(L0, old);
    st.plcId = id;
    const L1 = curPlc();
    st.plcDesign = L1.adopt(old);
    HS.followPlc(before, L1, st.plcDesign);
    const other = st.plcDesign.devices.filter((d) => d.variant !== old.devices.find((o) => o.uid === d.uid)?.variant);
    if (other.length) toast($t`เปลี่ยนเซนเซอร์ ${other.length} ตัวเป็นแบบ ${L1.model.inFixed === "sink" ? "NPN" : "PNP"} เพราะ PLC รุ่นนี้รับแบบเดียว`, "info");
  }

  // ---------------- custom PLC dialog ----------------
  $("bd-plc-custom-btn").addEventListener("click", async () => {
    const o = { name: $t("PLC กำหนดเอง"), names: "octal", nx: 16, ny: 16, supply: "ac", out: "relay", ai: 2, ao: 0, eth: true, rs485: true, ...(st.customPlc?.custom || {}) };
    const num = (id, label, v, min, max) => `<label>${label} <input id="${id}" class="ds-input num" type="number" min="${min}" max="${max}" value="${v}"></label>`;
    const pickOne = (id, label, list, cur) => `<label>${label} <select id="${id}" class="ds-select">${list.map(([k, v]) => option(k, v, k === cur)).join("")}</select></label>`;
    const dlg = document.createElement("dialog");
    dlg.className = "ds-dialog";
    dlg.innerHTML = $t`<form method="dialog"><div class="ds-panel-head"><h2>สร้าง PLC กำหนดเอง</h2></div>
      <div class="ds-panel-body bd-form"><div class="bd-custom-grid">
        <label>ชื่อรุ่น <input id="cp-name" class="ds-input" value="${esc(o.name)}" maxlength="40"></label>
        ${pickOne("cp-names", $t("รูปแบบชื่อขา"), Object.entries(PLC.NAMES), o.names)}
        ${num("cp-nx", $t("อินพุต (จุด)"), o.nx, 1, 64)}${num("cp-ny", $t("เอาต์พุต (จุด)"), o.ny, 1, 64)}
        ${pickOne("cp-sup", $t("ไฟเลี้ยง"), [["ac", "220 VAC"], ["dc", "24 VDC"]], o.supply)}
        ${pickOne("cp-out", $t("ชนิดเอาต์พุต"), [["relay", $t("รีเลย์")], ["sink", $t("ทรานซิสเตอร์ซิงก์ (NPN)")], ["source", $t("ทรานซิสเตอร์ซอร์ส (PNP)")]], o.out)}
        ${num("cp-ai", $t("AI (ช่อง)"), o.ai, 0, 8)}${num("cp-ao", $t("AO (ช่อง)"), o.ao, 0, 4)}
        <label class="bd-inline"><input id="cp-eth" type="checkbox"${o.eth ? " checked" : ""}> มี Ethernet</label>
        <label class="bd-inline"><input id="cp-485" type="checkbox"${o.rs485 ? " checked" : ""}> มี RS-485</label>
      </div></div>
      <div class="ds-drawer-foot"><button class="ds-btn" value="cancel">ยกเลิก</button><button class="ds-btn primary" value="ok">ใช้รุ่นนี้</button></div></form>`;
    document.body.appendChild(dlg);
    const ok = await new Promise((done) => { dlg.addEventListener("close", () => done(dlg.returnValue === "ok")); dlg.showModal(); });
    const val = (id) => dlg.querySelector("#" + id);
    const int = (id, min, max, d) => { const v = Math.round(Number(val(id).value)); return Number.isFinite(v) && val(id).value !== "" ? Math.max(min, Math.min(max, v)) : d; };
    const custom = { name: val("cp-name").value.trim() || $t("PLC กำหนดเอง"), names: val("cp-names").value, nx: int("cp-nx", 1, 64, 16), ny: int("cp-ny", 1, 64, 16), supply: val("cp-sup").value, out: val("cp-out").value,
      ai: int("cp-ai", 0, 8, 0), ao: int("cp-ao", 0, 4, 0), eth: val("cp-eth").checked, rs485: val("cp-485").checked };
    dlg.remove();
    if (!ok) return;
    snapshot();
    const id = "custom-" + Date.now();
    registerCustom({ id, custom });
    changePlc(id);
    st.customPlc = { id, custom };
    dropSelection();
    renderUnitSelector();
    refresh();
    fitView();
    if (window.Shell?.machine) try { await window.Board.keep(id); forgetSteps(); } catch (e) { toast($t("บันทึกไม่สำเร็จ: ") + e.message, "error", 7000); }
  });

  // ---------------- events: mode, unit, adapters, palette ----------------
  /** the drawing of a PLC and that of a board are kept side by side; the other one comes back with its own unit */
  function setMode(mode) {
    if (mode === st.mode) return;
    st.mode = mode; st.palQ = ""; $("bd-pal-q").value = "";
    dropSelection();
    syncModeUI();
    refresh();
    fitView();
  }
  /** The board of the project decides what the design is for. A draft of the other kind is left aside, not lost: a PLC and a
   *  board have a drawing each. true = the page had shown something else */
  async function follow(m) {
    const mode = m.protocol === "direct" ? "board" : "plc", now = () => (mode === "plc" ? curPlc() : curBoard()).id;
    let x = window.Board.find(m.plc_model);
    if (!x && mode === "board" && await ensureModels()) x = window.Board.find(m.plc_model);
    while (!st.ready) await new Promise((r) => setTimeout(r, 30));                 // a draft of an ESP32 model waits for its list
    if (window.Shell?.machine?.machine_id !== m.machine_id) return false;
    const id = x && (x.kind === "plc") === (mode === "plc") ? x.id : now();
    if (st.mode === mode && id === now()) return false;
    st.kind = null; st.maker = ""; st.unitQ = ""; $("bd-unit-q").value = "";
    setMode(mode);
    if (id !== now()) { if (mode === "board") changeBoard(id); else changePlc(id); }
    forgetSteps();
    dropSelection(); syncModeUI(); drawDesigns(); refresh(); fitView();
    return true;
  }
  /** no step back to another board */
  function forgetSteps() { st.undo.length = 0; st.redo.length = 0; }
  function showKind(kind) {
    st.kind = kind; st.maker = ""; st.unitQ = ""; $("bd-unit-q").value = "";
    if (kind === "plc" || (st.mode === "plc" && kindOfBoard(curBoard().def) === kind)) setMode(kind === "plc" ? "plc" : "board");
    renderUnitSelector();
  }
  for (const btn of document.querySelectorAll("[data-bd-kind]")) btn.addEventListener("click", () => showKind(btn.dataset.bdKind));
  $("su-maker").addEventListener("change", (e) => { st.maker = e.target.value; renderUnitSelector(); });
  function pickUnit(id) {
    if (!id) return;
    const mode = PLC.byId.has(id) ? "plc" : "board";
    st.kind = null;
    setMode(mode);
    if (id === (mode === "board" ? curBoard().id : curPlc().id)) { renderUnitSelector(); return; }
    snapshot();
    if (mode === "board") changeBoard(id); else changePlc(id);
    dropSelection();
    renderUnitSelector();
    refresh();
    fitView();
  }
  $("bd-unit-sel").addEventListener("change", (e) => pickUnit(e.target.value));
  $("bd-unit-q").addEventListener("input", (e) => { st.unitQ = e.target.value; renderUnitSelector(); });
  $("bd-unit-q").addEventListener("keydown", (e) => {
    const first = e.key === "Enter" && $("bd-unit-sel").querySelector("optgroup option");
    if (first) { e.preventDefault(); pickUnit(first.value); }
  });
  $("bd-pal-q").addEventListener("input", (e) => { st.palQ = e.target.value; renderPalette(); });
  $("bd-ext24").addEventListener("change", (e) => {
    const design = ensurePlcDesign();
    snapshot();
    curPlc().setExt24(design, e.target.checked);
    refresh();
    if (st.fitted) fitView();
  });
  $("bd-addons").addEventListener("click", (e) => {
    const b = e.target.closest("[data-addon]"), clear = e.target.closest("[data-addon-clear]");
    if (!b && !clear) return;
    const L = curPlc(), design = ensurePlcDesign(), before = HS.frame(L, design), have = design.addons || [];
    if (b && (have.length >= 4 || have.filter((x) => x === b.dataset.addon).length >= (PLC.addons[b.dataset.addon].max || 4))) { toast($t("ใส่โมดูลขยายได้ไม่เกิน 4 ตัว"), "info"); return; }
    snapshot();
    design.addons = b ? [...have, b.dataset.addon] : [];
    L.prune(design);
    HS.followPlc(before, L, design);
    renderPlcAddons(L.model);
    refresh();
    fitView();
  });
  // drag a part into the drawing; a tap (touch screens cannot drag it), a double click or Enter puts it on a free place
  for (const ev of ["click", "dblclick"]) $("bd-palette").addEventListener(ev, (e) => { const b = e.target.closest("[data-add]"); if (b && (ev === "dblclick" || e.pointerType === "touch")) place(b.dataset.add); });
  $("bd-palette").addEventListener("keydown", (e) => {
    const it = e.target.closest("[data-add]"), all = [...$("bd-palette").querySelectorAll("details[open] [data-add]")], d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (it && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); place(it.dataset.add); } else if (it && d) { e.preventDefault(); all[all.indexOf(it) + d]?.focus(); }
  });
  $("bd-palette").addEventListener("dragstart", (e) => {
    const it = e.target.closest("[data-type]");
    if (it) { e.dataTransfer.setData("text/x-aiot-part", it.dataset.type); e.dataTransfer.effectAllowed = "copy"; }
  });
  $("bd-palette").addEventListener("dragend", () => cv.classList.remove("drop"));

  // ---------------- events: canvas ----------------
  const toSvg = (clientX, clientY) => { const r = cvSize(); return { x: st.view.x + (clientX - r.left) * st.view.u, y: st.view.y + (clientY - r.top) * st.view.u }; };
  // "dragenter" too: the drawing has hundreds of small shapes, and a part let go right after it crossed into a new one would be refused
  for (const name of ["dragenter", "dragover"]) cv.addEventListener(name, (e) => {
    if (e.dataTransfer.types.includes("text/x-aiot-part")) { e.preventDefault(); cv.classList.add("drop"); }
  });
  cv.addEventListener("dragleave", (e) => { if (!cv.contains(e.relatedTarget)) cv.classList.remove("drop"); });
  cv.addEventListener("drop", (e) => {
    e.preventDefault();
    cv.classList.remove("drop");
    const t = e.dataTransfer.getData("text/x-aiot-part");
    if (t) place(t, toSvg(e.clientX, e.clientY));
  });
  cv.addEventListener("wheel", (e) => {
    e.preventDefault();
    const simW = window.Sim?.on && e.target.closest?.("[data-sim-wheel]");
    if (simW && hooks.simWheel?.(simW, e)) return;
    zoomBy(Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) * 0.0026), e.clientX, e.clientY);
  }, { passive: false });
  $("bd-zin").addEventListener("click", () => zoomBy(1 / 1.3));
  $("bd-zout").addEventListener("click", () => zoomBy(1.3));
  $("bd-zfit").addEventListener("click", fitView);
  let full = false;
  function setFull(on) {                    // the canvas gets its new size through the ResizeObserver
    if (on === full) return;
    full = on;
    cv.closest(".bd-layout").classList.toggle("full", on);
    document.documentElement.style.overflow = on ? "hidden" : "";
    $("bd-full").textContent = on ? $t("ออกจากเต็มจอ") : $t("เต็มจอ");
    $("bd-full").setAttribute("aria-pressed", on ? "true" : "false");
  }
  $("bd-full").addEventListener("click", () => setFull(!full));
  window.addEventListener("plc:tab", (e) => { if (e.detail !== "builder") setFull(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && full && !st.pending && !st.wireSel && !document.querySelector("dialog[open]")) setFull(false); });

  // pins the user can pick: { from, uid, pin, key, x, y }, the same names as st.pending
  function pinEl(el) {
    const a = el?.closest?.("[data-ppin],[data-dpin],[data-h],[data-plc-term],[data-bus]");
    if (!a) return null;
    const { ppin, dpin, h, plcTerm, bus } = a.dataset, two = (s) => { const i = s.indexOf("|"); return { uid: s.slice(0, i), pin: s.slice(i + 1) }; };
    return ppin ? { from: "part", ...two(ppin) } : dpin ? { from: "dev", ...two(dpin) } : h ? { from: "board", key: h } : plcTerm ? { from: "plc", key: plcTerm } : { from: "bus", key: bus };
  }
  function pinList() {
    const out = [], board = st.mode === "board";
    if (!scene) return out;
    if (board) for (const p of scene.lay.pins) { if (curBoard().HEADER.has(p.key)) out.push({ from: "board", key: p.key, x: p.x, y: p.y, box: p.tag }); }
    else {
      for (const [key, p] of scene.terms) out.push({ from: "plc", key, x: p.x, y: p.y });
      for (const s of scene.strips) for (const g of s.groups) out.push({ from: "bus", key: g.key, x: g.x + g.w / 2, y: s.y + s.h / 2, box: { x: g.x, y: s.y, w: g.w, h: s.h } });
    }
    const all = board ? scene.parts : scene.devices;
    for (const it of items()) for (const a of all.get(it.uid)?.g.pins || []) out.push({ from: board ? "part" : "dev", uid: it.uid, pin: a.name, x: it.x + a.x, y: it.y + a.y });
    return out;
  }
  /** the pin nearest to the pointer, up to px screen pixels away */
  function pinAt(clientX, clientY, px, ok = () => true) {
    const pt = toSvg(clientX, clientY), far = px * st.view.u;
    let best = null;
    for (const p of pinList()) {
      const b = p.box, dot = Math.hypot(pt.x - p.x, pt.y - p.y), d = b ? Math.min(dot, Math.hypot(Math.max(b.x - pt.x, 0, pt.x - b.x - b.w), Math.max(b.y - pt.y, 0, pt.y - b.y - b.h))) : dot;
      if (d <= far && (!best || d < best.d) && ok(p)) best = { ...p, d };
    }
    return best;
  }
  /** the wire nearest to the pointer and its straight run there (the areas that can be clicked overlap where wires run side by side) */
  function wireAt(clientX, clientY) {
    const { x, y } = toSvg(clientX, clientY);
    let best = null;
    for (const w of scene?.wires || []) {
      if (w.kind === "feed") continue;
      for (let i = 1; i < w.pts.length; i++) {
        const [[x1, y1], [x2, y2]] = [w.pts[i - 1], w.pts[i]], d = Math.hypot(Math.max(Math.min(x1, x2) - x, 0, x - Math.max(x1, x2)), Math.max(Math.min(y1, y2) - y, 0, y - Math.max(y1, y2)));
        if (!best || d < best.d) best = { d, wire: w, run: Math.min(i - 1, w.way.length - 2) };
      }
    }
    return best;
  }
  const wireRef = (w) => (w.kind === "jumper" ? { kind: "jumper", key: w.key } : { kind: w.kind || "part", uid: w.uid, pin: w.pin });
  const refOf = (text) => { const [kind, x, ...rest] = text.split("|"); return kind === "jumper" ? { kind, key: [x, ...rest].join("|") } : { kind, uid: x, pin: rest.join("|") }; };
  /** a wire is taken where the pointer is: close to one of its ends that end comes along, else the straight run under the pointer */
  function grabWire(clientX, clientY, text) {
    const hit = wireAt(clientX, clientY), w = hit?.wire || sceneWire(refOf(text));
    if (!w) return null;
    const pt = toSvg(clientX, clientY), ends = [w.pts[0], w.pts[w.pts.length - 1]].map((p) => Math.hypot(p[0] - pt.x, p[1] - pt.y) / st.view.u), end = ends[0] <= ends[1] ? 0 : 1;
    if (ends[end] < 26 && ends[1 - end] > 40) return { kind: "grip", end, ref: wireRef(w) };
    const run = hit?.run ?? 0, up = w.way[run][0] === w.way[run + 1][0];
    return { kind: "wire", wire: w, ref: wireRef(w), run, up, way: w.way, off: (up ? pt.x : pt.y) - w.way[run][up ? 0 : 1], snap: stateSnap() };
  }
  const samePin = (a, b) => !!a && !!b && a.from === b.from && a.uid === b.uid && a.pin === b.pin && a.key === b.key;
  const isNc = (p) => p.from === "part" && !!itemOf(p.uid) && pinsOf(itemOf(p.uid)).find((x) => x.name === p.pin)?.type === "nc";
  const pick = (p) => { st.pending = { from: p.from, uid: p.uid, pin: p.pin, key: p.key }; if (p.uid) st.selected = p.uid; st.wireSel = null; };

  /** line from the picked pin to the pointer */
  function rubber(clientX, clientY, from = st.pending) {
    const a = from && pinList().find((p) => samePin(p, from));
    if (!a) { layer.over.innerHTML = ""; return; }
    const b = pinAt(clientX, clientY, 14, (p) => p.from !== a.from || (p.from === "plc" && p.key !== a.key)) || toSvg(clientX, clientY);
    layer.over.innerHTML = `<path class="bd-rubber" d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
  }
  function clickPin(p) {
    if (isNc(p)) { dropSelection(); st.selected = p.uid; refresh(); return; }
    if (samePin(st.pending, p)) { st.pending = null; refresh(); return; }
    if (st.pending && connect(st.pending, p)) return;
    pick(p);
    refresh();
    announce($t`เลือก ${p.pin || (st.mode === "board" ? curBoard().HEADER.get(p.key)?.label : p.key)} แล้ว`);
  }

  let act = null, rafId = 0;                // the gesture under way: { kind: "pin" | "item" | "wire" | "grip" | "pan" | "pinch", ... }
  const fingers = new Map();
  cv.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.pointerType !== "touch") fingers.clear();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size > 1) {                 // two fingers: zoom
      if (act?.kind === "item") { act.item.x = act.x0; act.item.y = act.y0; renderCanvas(); }
      const [a, b] = [...fingers.values()];
      act = { kind: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      return;
    }
    cv.classList.add("mouse");              // no focus ring while the mouse is used
    cv.focus({ preventScroll: true });
    const body = e.button === 0 ? e.target.closest?.("[data-drag]") : null;
    const pin = e.button === 0 ? pinEl(e.target) || pinAt(e.clientX, e.clientY, st.pending ? 14 : body ? 0 : 8) : null;
    act = { sx: e.clientX, sy: e.clientY, moved: false };
    const grip = e.button === 0 ? e.target.closest?.("[data-grip]") : null;
    const simAct = e.button === 0 && window.Sim?.on ? e.target.closest?.("[data-sim-act]") : null;
    if (simAct) {
      Object.assign(act, { kind: "sim", el: simAct });
      hooks.simDown?.(simAct, e, toSvg(e.clientX, e.clientY));
    } else if (grip) Object.assign(act, { kind: "grip", end: Number(grip.dataset.grip), pin: wireEnds()[grip.dataset.grip] });
    else if (pin) Object.assign(act, { kind: "pin", pin });
    else if (body && itemOf(body.dataset.drag)) {
      const item = itemOf(body.dataset.drag), pt = toSvg(e.clientX, e.clientY);
      Object.assign(act, { kind: "item", item, dx: pt.x - item.x, dy: pt.y - item.y, x0: item.x, y0: item.y, snap: stateSnap() });
      hooks.press?.(item);
    } else {
      const line = e.button === 0 && e.target.closest?.("[data-wire]");
      Object.assign(act, (line && grabWire(e.clientX, e.clientY, line.dataset.wire)) || { kind: "pan", vx: st.view.x, vy: st.view.y });
    }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
  });
  cv.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (act?.kind === "pinch") {
      if (fingers.size < 2) return;
      const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomBy(act.d / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      act.d = d;
      return;
    }
    if (!act) { if (st.pending) rubber(e.clientX, e.clientY); return; }
    if (act.kind === "sim") {
      if (!act.moved && Math.hypot(e.clientX - act.sx, e.clientY - act.sy) >= 4) act.moved = true;
      hooks.simMove?.(act.el, e, toSvg(e.clientX, e.clientY));
      return;
    }
    if (!act.moved && Math.hypot(e.clientX - act.sx, e.clientY - act.sy) < 4) return;
    const first = !act.moved;
    act.moved = true;
    if (act.kind === "pin") {               // a wire drawn by dragging from one pin to another
      if (first && !isNc(act.pin)) { pick(act.pin); renderCanvas(); }
      rubber(e.clientX, e.clientY);
    } else if (act.kind === "grip") {
      if (first && act.ref) st.wireSel = act.ref;
      const keep = wireEnds()[1 - act.end];
      if (first) { const sel = st.wireSel; st.pending = { ...keep }; renderCanvas(); st.pending = null; st.wireSel = sel; cv.classList.add("gripping"); }
      rubber(e.clientX, e.clientY, keep);
    } else if (act.kind === "wire") {
      const pt = toSvg(e.clientX, e.clientY), way = HS.shift(act.wire, act.way, act.run, (act.up ? pt.x : pt.y) - act.off);
      if (first) { st.pending = null; st.selected = null; st.wireSel = act.ref; layer.over.innerHTML = ""; cv.classList.add(act.up ? "shift-x" : "shift-y"); }
      if (way) { HS.lay(act.wire, way); act.done = true; }
      renderWires();
    } else if (act.kind === "item") {
      const pt = toSvg(e.clientX, e.clientY), it = act.item;
      it.x = Math.round((pt.x - act.dx) / 10) * 10;
      it.y = Math.round((pt.y - act.dy) / 10) * 10;
      const g = cv.querySelector(`.bd-part[data-uid="${CSS.escape(it.uid)}"]`);
      if (g) { g.setAttribute("transform", `translate(${it.x} ${it.y})`); g.classList.add("dragging"); }
      if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; if (act?.kind === "item") { renderDrag(); hooks.moved?.(); } });
    } else {
      cv.classList.add("panning");
      st.view = { ...st.view, x: act.vx - (e.clientX - act.sx) * st.view.u, y: act.vy - (e.clientY - act.sy) * st.view.u };
      st.fitted = false;
      applyView();
    }
  });
  function endGesture(e, cancel) {
    fingers.delete(e.pointerId);
    const a = act;
    if (!a || (a.kind === "pinch" && fingers.size)) return;
    act = null;
    cv.classList.remove("panning", "gripping", "shift-x", "shift-y");
    if (a.kind === "sim") { hooks.simUp?.(a.el, e, cancel, a.moved); return; }
    hooks.release?.();
    if ((a.kind === "wire" || a.ref) && !a.moved) {           // a click selects the wire
      if (cancel) return;
      dropSelection(); st.wireSel = a.ref; refresh();
    } else if (a.kind === "wire") {
      if (a.done && !cancel) { keepBend(a.wire); pushUndo(a.snap); }
      refresh();
    } else if (a.kind === "grip") {
      if (!cancel && !a.moved) { clickPin(a.pin); return; }
      const to = cancel ? null : pinAt(e.clientX, e.clientY, 16, (p) => !isNc(p) && !samePin(p, wireEnds()[1 - a.end]));
      if (to) moveWire(a.end, to); else refresh();
    } else if (a.kind === "pin") {
      if (!cancel && !a.moved) { clickPin(a.pin); return; }
      const to = cancel || isNc(a.pin) ? null : pinAt(e.clientX, e.clientY, 16, (p) => !samePin(p, a.pin) && !isNc(p));
      if (to && connect(a.pin, to)) return;
      st.pending = null;
      refresh();
    } else if (a.kind === "item") {
      if (a.moved && cancel) { a.item.x = a.x0; a.item.y = a.y0; }
      else if (a.moved) { settle(a.item); pushUndo(a.snap); }
      dropSelection();
      st.selected = a.item.uid;
      refresh();
      if (!a.moved && !cancel) hooks.tap?.(a.item);
    } else if (a.kind === "pan" && !a.moved && !cancel) {
      if (!st.pending && !st.selected && !st.wireSel) return;
      dropSelection();
      refresh();
    }
  }
  cv.addEventListener("pointerup", (e) => endGesture(e, false));
  cv.addEventListener("pointercancel", (e) => endGesture(e, true));
  cv.addEventListener("dblclick", (e) => {
    if (window.Sim?.on && e.target.closest?.("[data-sim-act]")) return;
    const line = e.target.closest?.("[data-wire]");
    if (line) straighten(refOf(line.dataset.wire)); else if (!pinEl(e.target)) zoomBy(1 / 1.8, e.clientX, e.clientY);
  });

  let clip = null;                          // Ctrl+C, Ctrl+V, Ctrl+D: the same part again, without wires
  function paste() {
    if (clip.page !== st.mode) return;
    const p = place(clip.type || clip.key);
    if (!p) return;
    for (const k of ["mode", "lin", "k"]) if (clip[k] != null) p[k] = clip[k];
    if (p.variant !== clip.variant) { if (st.mode === "board") p.variant = clip.variant; else curPlc().setVariant(ensurePlcDesign(), p, clip.variant); settle(p); }
    refresh();
  }
  function copy() { const it = st.selected && itemOf(st.selected); if (it) clip = { ...JSON.parse(JSON.stringify(it)), page: st.mode }; return !!it; }
  /** what the edit commands of the menu (frame.js) can do now */
  const canEdit = (what) => ({ undo: st.undo.length, redo: st.redo.length, remove: st.wireSel || (st.selected && itemOf(st.selected)), copy: st.selected && itemOf(st.selected), paste: clip?.page === st.mode })[what];
  cv.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") hooks.release?.(); });
  /** arrow keys move the longest straight run of the selected wire that can go that way */
  function nudgeWire(dx, dy, step) {
    const w = sceneWire(st.wireSel);
    if (!w) return;
    const runs = w.way.slice(1).map((b, i) => ({ i, up: w.way[i][0] === b[0], len: Math.abs(w.way[i][0] - b[0]) + Math.abs(w.way[i][1] - b[1]) })).filter((r) => r.up === !!dx).sort((a, b) => b.len - a.len);
    for (const r of runs) {
      const way = HS.shift(w, w.way, r.i, w.way[r.i][r.up ? 0 : 1] + (dx + dy) * step);
      if (way && JSON.stringify(way) !== JSON.stringify(w.way)) { snapshot(); HS.lay(w, way); keepBend(w); refresh(); return; }
    }
  }
  cv.addEventListener("keydown", (e) => {
    cv.classList.remove("mouse");
    const key = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") { if (!st.pending && !st.wireSel) return; e.stopPropagation(); st.pending = null; st.wireSel = null; refresh(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSelected(); }
    else if ((e.key === " " || e.key === "Enter") && st.selected && itemOf(st.selected) && window.Sim?.on) { e.preventDefault(); if (!e.repeat) hooks.key(itemOf(st.selected)); }
    else if (cmd && (key === "y" || (key === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (cmd && key === "z") { e.preventDefault(); undo(); }
    else if (cmd) return;
    else if (e.key === "0") { e.preventDefault(); fitView(); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomBy(1 / 1.2); }
    else if (e.key === "-") { e.preventDefault(); zoomBy(1.2); }
    else if (e.key.startsWith("Arrow") && st.wireSel) {
      e.preventDefault();
      nudgeWire({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0, { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0, e.shiftKey ? 100 : 20);
    } else if (e.key.startsWith("Arrow") && st.selected && itemOf(st.selected)) {
      e.preventDefault();
      const it = itemOf(st.selected), step = e.shiftKey ? 100 : 20, [dx, dy, th] = { ArrowLeft: [-1, 0, $t("ซ้าย")], ArrowRight: [1, 0, $t("ขวา")], ArrowUp: [0, -1, $t("ขึ้น")], ArrowDown: [0, 1, $t("ลง")] }[e.key];
      snapshot();
      it.x += dx * step; it.y += dy * step;
      settle(it);
      refresh();
      announce($t`เลื่อน${th}`);
    }
  });

  // ---------------- events: inspector + toolbar ----------------
  $("bd-inspect").addEventListener("change", (e) => {
    const t = e.target, board = st.mode === "board";
    if (t.dataset.jumper != null) {
      if (t.value) { connectJumper(t.dataset.jumper, t.value); return; }
      snapshot(); delete ensurePlcDesign().jumpers?.[t.dataset.jumper]; refresh(); return;
    }
    const it = itemOf(st.selected), pin = t.dataset.wirePin ?? t.dataset.dwirePin;
    if (!it) return;
    if (t.dataset.calpt != null) {   // a measured point: only kept on the page until "คำนวณ"
      if (st.cal?.uid !== it.uid) st.cal = { uid: it.uid, pts: [] };
      st.cal.pts[t.dataset.calpt] = t.value;
      return;
    }
    if (t.dataset.lin != null || t.hasAttribute("data-perunit")) {
      const v = Number(t.value), ok = t.value.trim() !== "" && Number.isFinite(v) && (t.dataset.lin === "0" || (t.dataset.lin === "1" ? v !== 0 : v > 0));
      if (!ok) { toast($t("ใส่ตัวเลขที่ไม่ใช่ 0"), "error"); renderInspector(); return; }
      snapshot();
      if (t.dataset.lin != null) { const lin = [...HR.linOf(it)]; lin[t.dataset.lin] = v; HR.setCal(it, { lin }); } else HR.setCal(it, { k: v });
      if (st.cal?.uid !== it.uid) st.cal = { uid: it.uid, pts: [] };
      refresh();
      return;
    }
    if (t.dataset.trange != null) {
      const [i, end] = t.dataset.trange.split("|").map(Number), range = [...curPlc().rangeOf(it, i)], v = Number(t.value);
      if (t.value.trim() === "" || !Number.isFinite(v) || v === range[1 - end]) { toast($t("ใส่ตัวเลขสองค่าที่ไม่เท่ากัน"), "error"); renderInspector(); return; }
      snapshot(); range[end] = v; it.tags[i].range = range; refresh();
      return;
    }
    if (pin != null) {
      if (t.value) { if (board) connectBoard(it.uid, pin, t.value); else connectDevice(it.uid, pin, t.value); return; }
      snapshot(); if (it.wires) delete it.wires[pin]; refresh(); return;
    }
    if (t.dataset.tlimit != null) {
      const [i, k] = t.dataset.tlimit.split("|"), tag = it.tags[i], v = t.value.trim() === "" ? null : Number(t.value);
      const hi = k === "hi" ? v : limitOf(tag, "hi"), lo = k === "lo" ? v : limitOf(tag, "lo");
      if (v !== null && !Number.isFinite(v)) { toast($t("ใส่ตัวเลข"), "error"); renderInspector(); return; }
      if (hi != null && lo != null && Number(hi) <= Number(lo)) { toast($t("ค่าเตือนด้านสูงต้องมากกว่าด้านต่ำ"), "error"); renderInspector(); return; }
      snapshot(); tag[k] = v; refresh();
      return;
    }
    if (t.dataset.tshow != null) { snapshot(); it.tags[t.dataset.tshow].show = t.value; refresh(); return; }
    snapshot();
    if (t.hasAttribute("data-variant") || t.hasAttribute("data-dvariant")) {
      if (board) {
        it.variant = t.value;
        if (it.lin || it.k) HR.setCal(it, { lin: null, k: null });   // another model: its own usual numbers
        const names = new Set(pinsOf(it).map((x) => x.name));
        for (const k of Object.keys(it.wires || {})) if (!names.has(k)) delete it.wires[k];
      } else curPlc().setVariant(ensurePlcDesign(), it, t.value);
      settle(it);
    }
    if (t.hasAttribute("data-mode")) it.mode = t.value;
    if (t.dataset.tkey != null) it.tags[t.dataset.tkey].key = t.value.trim().toLowerCase();
    if (t.dataset.tname != null) it.tags[t.dataset.tname].name = t.value.trim();
    if (t.dataset.tunit != null) it.tags[t.dataset.tunit].unit = t.value.trim();
    refresh();
  });
  $("bd-inspect").addEventListener("click", (e) => {
    if (e.target.closest("[data-remove]") && st.selected) removeSelectedItem();
    else if (e.target.closest("[data-auto-one]") && st.selected) autoAll(st.selected);
    else if (e.target.closest("[data-unwire-one]") && st.wireSel) removeSelectedWire();
    else if (e.target.closest("[data-straighten]") && st.wireSel) straighten(st.wireSel);
    else if (e.target.closest("[data-cal-do]") && st.selected) {
      const p = itemOf(st.selected), v = [0, 1, 2, 3].map((i) => { const x = st.cal?.uid === p.uid ? st.cal.pts[i] : ""; return x == null || x === "" ? NaN : Number(x); });
      const r = HR.calibrate(p, [[v[0], v[1]], [v[2], v[3]]]);
      if (r.error) { toast(r.error, "error"); return; }
      snapshot(); HR.setCal(p, r); refresh();
      announce($t("คำนวณค่าสอบเทียบแล้ว"));
    } else if (e.target.closest("[data-cal-reset]") && st.selected) {
      const p = itemOf(st.selected);
      snapshot(); HR.setCal(p, { lin: null, k: null }); st.cal = { uid: p.uid, pts: [] }; refresh();
    }
  });

  $("bd-auto").addEventListener("click", () => autoAll(null));
  $("bd-arrange").addEventListener("click", () => {
    if (!items().length) return;
    snapshot();
    for (const x of [...items(), ...(st.mode === "plc" ? [ensurePlcDesign()] : [])]) delete x.bends;
    if (st.mode === "board") HS.arrangeBoard(curBoard(), st.parts); else HS.arrangePlc(curPlc(), ensurePlcDesign());
    st.pending = null;
    refresh();
    fitView();
    announce($t("จัดวางใหม่แล้ว"));
  });
  $("bd-unwire").addEventListener("click", () => {
    snapshot();
    items().forEach((x) => { x.wires = {}; });
    if (st.mode === "plc") ensurePlcDesign().jumpers = {};
    st.wireSel = null; st.pending = null;
    refresh();
  });
  $("bd-undo").addEventListener("click", undo);
  $("bd-clear").addEventListener("click", async () => {
    const count = items().length;
    if (!count) return;
    const ok = window.DS?.confirm ? await DS.confirm({ title: $t("ล้างผังทั้งหมด?"), body: $t`ลบชิ้นส่วน ${count} ชิ้นออกจากผัง · กดย้อนกลับได้`, okText: $t("ล้าง"), danger: true }) : true;
    if (!ok) return;
    snapshot();
    if (st.mode === "board") st.parts = [];
    else { const d = ensurePlcDesign(); d.devices = []; d.jumpers = {}; }
    dropSelection();
    refresh();
    fitView();
  });
  /** the smallest design that does something: the LED of the board blinks (an LED on a pin where the board has none) */
  function blinkDesign() {
    const B = curBoard(), own = B.ledGpio != null, p = B.newPart([], own ? "led_builtin" : "led", 1, 0, 0);
    p.unit = "0.1mm";
    st.parts = [p]; st.seq = 1;
    Object.assign(p, HS.spotPart(B, st.parts, p));
    if (!own) B.autoWire(st.parts, p, HS.sideOf(B, p));
    st.selected = p.uid;
  }
  $("bd-starter").addEventListener("click", () => {
    const board = st.mode === "board";
    snapshot();
    dropSelection();
    if (board) blinkDesign(); else curPlc().autoPower(ensurePlcDesign());
    refresh();
    fitView();
    toast(board ? $t("วาง LED กะพริบแล้ว") : $t("ต่อไฟเลี้ยง PLC แล้ว"), "ok", 4000);
  });
  for (const [id, key, min] of [["bd-read", "readMs", 500], ["bd-blinkms", "blinkMs", 100], ["bd-send", "sendMs", 5000]]) {
    $(id).addEventListener("change", (e) => { st[key] = Math.max(min, Number(e.target.value) || min); e.target.value = st[key]; saveLocal(); });
  }

  // =====================================================================================
  // cloud: AiotNode devices (ESP32), saved designs (device_designs), USB install
  // =====================================================================================
  const chipName = (c) => HW.chips?.[c]?.name || c;
  /** What keeps the board of the chosen device from running this design: [text] */
  function deviceNotes() {
    const d = st.devices?.find((x) => x.gateway_id === $("bd-device").value), chip = curBoard().def.chip || "esp32", need = HR.needs(st.parts), out = [];
    if (!d?.fw_version) return out;
    if ((d.fw_chip || "esp32") !== chip) out.push($t`บอร์ดของ ${d.gateway_id} ที่ใช้อยู่เป็น ${chipName(d.fw_chip || "esp32")} แต่ผังนี้ออกแบบสำหรับ ${chipName(chip)} บอร์ดเดิมจะไม่ใช้ผังนี้`);
    else if (HR.newer(need, d.fw_version)) out.push($t`บอร์ดของ ${d.gateway_id} ใช้เฟิร์มแวร์ ${d.fw_version} ชิ้นส่วนบนผังนี้ต้องใช้ ${need} ขึ้นไป ต้องอัปเดตเฟิร์มแวร์ก่อน`);
    return out;
  }
  function renderDeviceNotes() {
    const notes = deviceNotes(), box = $("bd-dev-warn");
    box.textContent = notes.join(" · ");
    box.hidden = !notes.length;
  }
  const ingestUrl = () => { const u = (window.APP_CONFIG || {}).SUPABASE_URL || ""; return u ? u.replace(/\/+$/, "") + "/functions/v1/ingest" : ""; };
  const sb = () => window.Project?.sb;
  const canEng = () => ["engineer", "admin"].includes(window.Project?.role);
  const NEW = "__new__";

  async function loadDevices() {
    const sel = $("bd-device");
    $("bd-proj").textContent = window.Project?.name || "-";
    if (!sb() || !window.Project?.id) {
      sel.innerHTML = $t`<option value="">(ล็อกอินและเลือกโปรเจกต์ก่อน)</option>`;
      $("bd-newdev").hidden = true;
      $("bd-design-sel").innerHTML = $t`<option value="">(ล็อกอินก่อน)</option>`;
      return;
    }
    const keep = sel.value;
    st.devicesFor = window.Project.id;
    // older databases lack the newest columns: ask for less until it answers
    const cols = "gateway_id, machine_id, label, kind, enabled, key_set_at", node = ", node_version, node_updated_at, node_config";
    let res;
    for (const more of [node + ", fw_version, fw_chip", node + ", fw_version", node, ""]) {
      res = await sb().from("gateways").select(cols + more).eq("project_id", window.Project.id).eq("kind", "direct").order("gateway_id");
      st.noNodeColumns = !more;
      if (!res.error) break;
    }
    st.devices = res.data || [];
    sel.innerHTML = st.devices.map((d) => `<option value="${esc(d.gateway_id)}">${esc(d.gateway_id)} → ${esc(d.machine_id)}${d.node_version ? ` · v${d.node_version}` : ""}${d.enabled === false ? $t(" (ปิดอยู่)") : ""}</option>`).join("")
      + (st.devices.length ? "" : $t`<option value="${NEW}">+ อุปกรณ์ใหม่…</option>`);       // one project = one board
    sel.value = st.devices.some((d) => d.gateway_id === keep) ? keep : (st.devices[0]?.gateway_id || NEW);
    if (!st.devices.length && !$("bd-dev-id").value) $("bd-dev-id").value = nextDeviceId();
    const want = st.devices.find((d) => d.gateway_id === st.want);
    st.want = null;
    if (want) sel.value = want.gateway_id;

    const { data: ms } = await sb().from("machines").select("machine_id, machine_name, protocol").eq("project_id", window.Project.id).order("machine_id");
    st.machines = ms || [];
    if (!st.devices.length) {                                   // the name of a device is used once in the whole system, not once in a project
      const { data } = await sb().from("gateways").select("gateway_id");
      st.ids = (data || []).map((d) => d.gateway_id);
      if (st.ids.includes($("bd-dev-id").value)) $("bd-dev-id").value = nextDeviceId();
    }
    $("bd-machine").innerHTML = (ms || []).map((m) => `<option value="${esc(m.machine_id)}" ${m.protocol === "direct" ? "" : "disabled"}>${esc(m.machine_id)} · ${esc(m.machine_name || "")}${m.protocol === "direct" ? "" : $t(" (ไม่ใช่บอร์ดต่อตรง)")}</option>`).join("")
      || $t`<option value="">(ยังไม่มีบอร์ดต่อตรง)</option>`;
    $("bd-design-machine").innerHTML = $t`<option value="">— ไม่ผูกบอร์ด —</option>`
      + (ms || []).map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} · ${esc(m.machine_name || "")}</option>`).join("");
    for (const id of ["bd-machine", "bd-design-machine"]) $(id).closest("label").hidden = st.machines.length < 2;
    if (st.machines.length === 1) $("bd-design-machine").value = st.machines[0].machine_id;
    deviceChanged();
    await loadDesigns();
    if (want?.node_config && $("bd-device").value === want.gateway_id) await readDevice();
  }

  async function loadDesigns() {
    if (!sb() || !window.Project?.id) return;
    st.designsFor = window.Project.id;
    const { data, error } = await sb().from("device_designs").select("id, name, kind, model_id, machine_id, version, updated_at, design").eq("project_id", window.Project.id).order("updated_at", { ascending: false });
    st.noDesignsTable = !!error;
    st.designs = data || [];
    const sel = $("bd-design-sel");
    if (error) {
      sel.innerHTML = $t`<option value="">(รอขึ้น migration device_designs)</option>`;
      $("bd-design-state").textContent = $t("บันทึกได้ในเบราว์เซอร์นี้เท่านั้น");
      return;
    }
    changed();
    drawDesigns();
  }
  /** a design for the kind of board this project has (a project without a board takes both) */
  const fits = (d) => { const m = window.Shell?.machine; return !m || d.kind === (m.protocol === "direct" ? "board" : "plc"); };
  /** the designs of this board; those of another kind stand apart, they can only be deleted */
  function drawDesigns() {
    if (st.noDesignsTable || !st.designsFor) return;
    const own = st.designs.filter(fits), other = st.designs.filter((d) => !fits(d)), cur = own.find((d) => d.id === st.designId);
    const row = (d) => option(d.id, `${d.name} · v${d.version}`, d === cur);
    $("bd-design-sel").innerHTML = $t`<option value="">+ แบบวงจรใหม่</option>` + own.map(row).join("")
      + (other.length ? `<optgroup label="${esc($t("ไม่ใช่ของบอร์ดนี้"))}">${other.map(row).join("")}</optgroup>` : "");
    if (document.activeElement !== $("bd-design-name")) $("bd-design-name").value = cur?.name || "";
    $("bd-design-state").textContent = own.length ? $t`มี ${own.length} แบบในโปรเจกต์นี้` : $t("ยังไม่มีแบบวงจรที่บันทึก");
    designPicked();
  }
  function designPicked() { const d = st.designs.find((x) => x.id === $("bd-design-sel").value), no = !!d && !fits(d); $("bd-design-load").disabled = !d || no; $("bd-design-save").disabled = no; $("bd-design-del").disabled = !d; }
  $("bd-design-sel").addEventListener("change", () => { $("bd-design-name").value = st.designs.find((x) => x.id === $("bd-design-sel").value)?.name || ""; designPicked(); });

  function deviceChanged() {
    const id = $("bd-device").value;
    $("bd-newdev").hidden = id !== NEW;
    const d = st.devices.find((x) => x.gateway_id === id);
    const state = $("bd-save-state");
    if (st.noNodeColumns) state.textContent = $t("ฐานข้อมูลยังไม่มีที่เก็บผัง (รอขึ้น migration node_config)");
    else if (d && d.node_version) state.innerHTML = $t`ผังที่บอร์ดใช้: v${d.node_version} · ${esc(new Date(d.node_updated_at).toLocaleString(I18n.locale))} · <a href="#builder" data-load-dev>โหลดผังนี้มาแก้</a>`;
    else state.textContent = d ? $t("อุปกรณ์นี้ยังไม่มีผัง") : "";
    if (d?.fw_version) state.insertAdjacentHTML("beforeend", $t`<br>เฟิร์มแวร์ในบอร์ด: AiotNode ${esc(d.fw_version)} (${esc(chipName(d.fw_chip || "esp32"))})`);
    renderDeviceNotes();
    if (st.token && st.token.device !== id) st.token = null;
    $("bd-newtoken").checked = !d || !d.key_set_at;
    loadTagRows();
    $("bd-token-state").textContent = d && d.key_set_at ? $t`มีโทเคนแล้ว (${new Date(d.key_set_at).toLocaleString(I18n.locale, { hour12: false })})` : $t("อุปกรณ์ใหม่: ออกโทเคนใส่บอร์ดครั้งแรก");
  }
  $("bd-device").addEventListener("change", deviceChanged);
  /** The machine the values of this design go to: of the chosen device (board), or the one chosen for the design (PLC) */
  const targetMachine = () => (st.mode === "plc" ? $("bd-design-machine").value : st.devices.find((x) => x.gateway_id === $("bd-device").value)?.machine_id || ($("bd-device").value === NEW ? $("bd-machine").value : "")) || null;
  async function loadTagRows() {
    const mid = targetMachine();
    if (!sb() || !mid) { st.tagRows = new Map(); st.tagsOf = null; changed(); return; }
    const { data } = await sb().from("plc_tags").select("tag_key, alarm_low, alarm_high, display").eq("machine_id", mid);
    if (targetMachine() !== mid) return;             // another one was chosen meanwhile
    st.tagRows = new Map((data || []).map((r) => [r.tag_key, r]));
    st.tagsOf = mid;
    if (!$("bd-inspect").contains(document.activeElement)) renderInspector();
    changed();
  }
  for (const id of ["bd-machine", "bd-design-machine"]) $(id).addEventListener("change", loadTagRows);
  const withLimits = (list) => list.flatMap((x) => x.tags || []).filter((t) => t.hi !== undefined || t.lo !== undefined || t.show !== undefined);
  /** Writes the alarm limits typed on this page to the machine's tags; returns the text for the message */
  async function saveLimits(machine, list) {
    let done = 0, failed = "";
    for (const t of withLimits(list)) {
      const row = { ...(t.hi !== undefined ? { alarm_high: t.hi } : {}), ...(t.lo !== undefined ? { alarm_low: t.lo } : {}), ...(t.show !== undefined ? { display: t.show } : {}) };
      const { data, error } = await sb().from("plc_tags").update(row).eq("machine_id", machine).eq("tag_key", t.key).select("tag_key");
      if (error || !data?.length) { failed = error?.message || $t`ยังไม่มีแท็ก ${t.key}`; continue; }
      delete t.hi; delete t.lo; delete t.show;
      done++;
    }
    await loadTagRows();
    return `${done ? $t` · เกณฑ์เตือน ${done} ค่า` : ""}${failed ? $t` · ตั้งเกณฑ์เตือนไม่สำเร็จ (${failed})` : ""}`;
  }

  $("bd-save-state").addEventListener("click", async (e) => {
    if (!e.target.closest("[data-load-dev]")) return;
    e.preventDefault();
    await readDevice();
  });
  /** The design the chosen device runs, put on this page (asks first when that would throw away something else) */
  async function readDevice() {
    const d = st.devices.find((x) => x.gateway_id === $("bd-device").value);
    if (!d) { toast($t("ยังไม่ได้เลือกอุปกรณ์"), "info"); return; }
    if (!d.node_config) { toast($t`${d.gateway_id} ยังไม่มีผังในระบบ`, "info"); return; }
    if (window.Shell?.machine && window.Shell.machine.protocol !== "direct") { toast($t("แบบนี้ไม่ใช่ของบอร์ดในโปรเจกต์นี้"), "error", 7000); return; }
    if (st.parts.length && !sameAs(d.node_config) && !(await DS.confirm({ title: $t("แทนที่ผังบนหน้านี้?"), body: $t`โหลดผังของ ${d.gateway_id} มาแทนผังที่วาดอยู่`, okText: $t("โหลด") }))) return;
    if (isModel(d.node_config.board)) await ensureModels();
    if (d.node_config.board && !HR.board(d.node_config.board)) { toast($t`ไม่รู้จักบอร์ด ${d.node_config.board} ของผังนี้`, "error", 7000); return; }
    snapshot();
    st.mode = "board"; st.kind = null; st.setup = true;
    if (d.node_config.board) st.boardId = d.node_config.board;
    const o = curBoard().fromNodeConfig(d.node_config);
    takeParts(o.parts);
    Object.assign(st, { readMs: o.readMs || 2000, sendMs: o.sendMs || 10000, blinkMs: o.blinkMs || 1000 });
    dropSelection();
    $("bd-read").value = st.readMs; $("bd-blinkms").value = st.blinkMs; $("bd-send").value = st.sendMs;
    syncModeUI(); refresh(); fitView();
    if (window.Shell?.machine) await follow(window.Shell.machine);
  }
  /** Is this what the page shows already? (places on the canvas do not count) */
  function sameAs(cfg) {
    const plain = (c) => JSON.stringify((c?.parts || []).map(({ view, ...p }) => [p.type, p.variant, Object.entries(p.pins || {}).sort(), p.mode || null, p.keys, p.lin || null, p.k || null]));
    return cfg?.board === curBoard().id && plain(cfg) === plain(curBoard().toNodeConfig(st.parts, st));
  }

  const designPayload = () => (st.mode === "plc" ? { plcDesign: ensurePlcDesign(), customPlc: curPlc().model.custom || null }
    : { boardId: st.boardId, parts: st.parts, readMs: st.readMs, blinkMs: st.blinkMs, sendMs: st.sendMs });
  /** The design of a project whose board is not installed yet, kept in the cloud under the name of the project: "" or what went wrong */
  async function keepDesign() {
    const name = (window.Project?.name || "").slice(0, 80), p_design = designPayload(), p_model_id = st.mode === "plc" ? curPlc().id : st.boardId;
    if (!sb() || !canEng() || st.noDesignsTable || !items().length) return "";
    if (st.designsFor !== window.Project.id) await loadDesigns();
    const old = st.designs.find((d) => d.name === name && d.kind === st.mode);
    if (old && old.model_id === p_model_id && same(old.design, p_design)) return "";
    const { data, error } = await sb().rpc("save_device_design", { p_project: window.Project.id, p_id: old?.id || null, p_name: name, p_kind: st.mode, p_model_id, p_design, p_machine_id: window.Shell?.machine?.machine_id || null });
    if (error) return error.message;
    st.designId = data?.id || old?.id || null;
    await loadDesigns();
    return "";
  }
  /** equal whatever the order of the keys (the database sorts them) */
  function same(a, b) {
    const sort = (x) => (Array.isArray(x) ? x.map(sort) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sort(x[k])])) : x);
    return JSON.stringify(sort(a)) === JSON.stringify(sort(b));
  }

  // Save/Load/Delete device_designs (PLC + non-AiotNode boards)
  $("bd-design-save").addEventListener("click", async () => {
    if (!sb() || !window.Project?.id) { toast($t("ล็อกอินและเลือกโปรเจกต์ก่อน"), "error"); return; }
    if (!canEng()) { toast($t("บันทึกได้เฉพาะ Engineer ขึ้นไป"), "error"); return; }
    if (st.noDesignsTable) { toast($t("ตาราง device_designs ยังไม่ได้รัน migration บนฐานข้อมูลนี้"), "error"); return; }
    const name = $("bd-design-name").value.trim() || (window.Project.name || "").slice(0, 80);
    const old = st.designs.find((d) => d.id === $("bd-design-sel").value) || st.designs.find((d) => d.name === name && fits(d)), id = old?.id || null;
    if (old && !fits(old)) { toast($t("แบบนี้ไม่ใช่ของบอร์ดในโปรเจกต์นี้"), "error", 7000); return; }
    if (old && old.id !== st.designId && !(await DS.confirm({ title: $t`แทนที่แบบวงจร "${old.name}"?`, body: $t("แบบเดิมจะถูกแทนด้วยผังบนหน้านี้"), okText: $t("แทนที่"), danger: true }))) return;
    const machineId = $("bd-design-machine").value || null;
    const payload = designPayload();
    const { data, error } = await sb().rpc("save_device_design", {
      p_project: window.Project.id, p_id: id, p_name: name, p_kind: st.mode,
      p_model_id: st.mode === "plc" ? curPlc().id : st.boardId, p_design: payload, p_machine_id: machineId,
    });
    if (error) { toast($t("บันทึกไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    st.designId = data?.id || id;
    saveLocal();
    toast($t`บันทึกแบบวงจร "${name}" (v${data?.version || 1}) แล้ว`, "ok");
    await loadDesigns();
  });

  $("bd-design-load").addEventListener("click", async () => {
    const id = $("bd-design-sel").value;
    const row = st.designs.find((x) => x.id === id);
    if (!row) { toast($t("เลือกแบบวงจรที่จะโหลดก่อน"), "info"); return; }
    if (!fits(row)) { toast($t("แบบนี้ไม่ใช่ของบอร์ดในโปรเจกต์นี้"), "error", 7000); return; }
    const plc = row.kind === "plc", custom = plc && row.design?.customPlc;
    if (!plc && isModel(row.model_id)) await ensureModels();
    if (!custom && !(plc ? PLC.byId.has(row.model_id) : HR.board(row.model_id))) { toast($t`ไม่รู้จักรุ่น ${row.model_id} ของแบบวงจรนี้`, "error", 7000); return; }
    snapshot();
    st.designId = row.id;
    $("bd-design-name").value = row.name;
    $("bd-design-machine").value = row.machine_id || (st.machines?.length === 1 ? st.machines[0].machine_id : "");
    st.mode = plc ? "plc" : "board"; st.kind = null; st.setup = true;
    if (plc) {
      if (custom) { st.customPlc = { id: row.model_id, custom }; registerCustom(st.customPlc); }
      st.plcId = row.model_id;
      takeDesign(row.design?.plcDesign);
    } else {
      st.boardId = row.model_id;
      takeParts(row.design?.parts);
      for (const [k, el] of [["readMs", "bd-read"], ["blinkMs", "bd-blinkms"], ["sendMs", "bd-send"]]) if (row.design?.[k]) { st[k] = row.design[k]; $(el).value = st[k]; }
    }
    dropSelection();
    syncModeUI(); drawDesigns(); refresh(); fitView();
    if (window.Shell?.machine) await follow(window.Shell.machine);                 // a design for another model takes the model of the project
    if (!st.quiet) toast($t`โหลด "${row.name}" แล้ว`, "ok");
  });

  $("bd-design-del").addEventListener("click", async () => {
    const id = $("bd-design-sel").value;
    const row = st.designs.find((x) => x.id === id);
    if (!row) return;
    if (!(await DS.confirm({ title: $t`ลบแบบวงจร "${row.name}"?`, body: $t("การลบไม่สามารถย้อนกลับได้"), okText: $t("ลบ"), danger: true }))) return;
    const { error } = await sb().rpc("delete_device_design", { p_id: id });
    if (error) { toast($t("ลบไม่สำเร็จ: ") + error.message, "error"); return; }
    if (st.designId === id) st.designId = null;
    saveLocal();
    toast($t("ลบแบบวงจรแล้ว"), "ok");
    await loadDesigns();
  });

  /** Adds tags, leaves those with a key the machine already has: { error } or { made, kept } */
  async function addTags(rows) {
    const { data, error } = await sb().from("plc_tags").upsert(rows, { onConflict: "machine_id,tag_key", ignoreDuplicates: true }).select("tag_key");
    const made = data ? data.length : rows.length;
    return { error, made, kept: rows.length - made };
  }

  $("bd-plc-tags-btn").addEventListener("click", () => makePlcTags($("bd-design-machine").value));
  async function makePlcTags(mid, ask = true) {
    if (curPlc().noTags) { toast(curPlc().noTags, "error", 7000); return; }
    if (!sb() || !canEng()) { toast($t("ต้องล็อกอินด้วยสิทธิ์ Engineer ขึ้นไป"), "error"); return; }
    if (!mid) { toast($t("เลือกบอร์ดที่จะสร้างแท็กก่อน"), "error"); return; }
    if (st.machines?.find((m) => m.machine_id === mid)?.protocol === "direct") { toast($t`${mid} เป็นบอร์ดต่อตรง ไม่มี PLC · เลือกบอร์ดที่อ่านค่าจาก PLC`, "error", 7000); return; }
    const L = curPlc(), design = ensurePlcDesign();
    const all = L.toTags(design), tags = all.filter((t) => t.address), left = all.length - tags.length;
    if (!tags.length) { toast($t("ยังไม่มีอุปกรณ์ที่ต่อกับขั้วอินพุต/เอาต์พุต/แอนะล็อก"), "info"); return; }
    const bad = tags.find((t, i) => !/^[a-z][a-z0-9_]{0,39}$/.test(t.key) || tags.findIndex((x) => x.key === t.key) < i);
    if (bad) { toast($t`ชื่อค่า "${bad.key}" ใช้ไม่ได้หรือซ้ำกัน · แก้ในช่อง "ชื่อค่า"`, "error", 7000); return; }
    const ok = !ask || await DS.confirm({ title: $t`สร้างแท็ก PLC ให้ ${mid}?`, body: $t`เพิ่มแท็กจากผัง ${tags.length} รายการ (ไม่ทับคีย์ที่มีอยู่แล้ว)${left ? $t` · ไม่รวม ${left} รายการที่ยังไม่ได้ต่อสาย หรือต่อกับโมดูลขยาย` : ""}`, okText: $t("สร้างแท็ก") });
    if (!ok) return;
    const rows = tags.map((t) => ({
      machine_id: mid, tag_key: t.key, name_th: t.name || t.key, device: t.address,
      io_type: t.io || "input", data_type: t.type === "bool" ? "bool" : "int16", scale: t.scale ?? 1, value_offset: t.offset ?? 0,
      unit: t.unit || "", decimals: !t.range ? 0 : Math.abs(t.range[1] - t.range[0]) > 20 ? 1 : 2,
      min_value: t.range ? Math.min(...t.range) : null, max_value: t.range ? Math.max(...t.range) : null,
      display: t.type === "bool" ? "lamp" : "number", enabled: true,
    }));
    const r = await addTags(rows);
    if (r.error) { toast($t("สร้างแท็กไม่สำเร็จ: ") + r.error.message, "error", 7000); return; }
    const more = await saveLimits(mid, design.devices);
    refresh();
    if (ask || r.made) toast($t`สร้างแท็กให้ ${mid} แล้ว ${r.made} รายการ${r.kept ? $t` · มีอยู่แล้ว ${r.kept}` : ""}${more}`, "ok");
  }

  /** The chosen device, or the new one as typed: { id, machine }; throws with what is missing. */
  async function chosenDevice() {
    if ($("bd-device").value === NEW) {
      const id = $("bd-dev-id").value.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id)) { $("bd-dev-id").focus(); throw new Error($t("รหัสอุปกรณ์: a-z 0-9 - _ ยาว 3–32 ตัว")); }
      const machine = $("bd-machine").value || await window.Board.keep(st.boardId);
      if (!machine) throw new Error($t("โปรเจกต์นี้ใช้ PLC · สร้างโปรเจกต์ใหม่สำหรับบอร์ดนี้"));
      return { id, machine };
    }
    const d = st.devices.find((x) => x.gateway_id === $("bd-device").value);
    if (!d) throw new Error($t("ยังไม่ได้เลือกอุปกรณ์"));
    return { id: d.gateway_id, machine: d.machine_id };
  }
  /** A new token for a device (made when it does not exist); an older token of the device stops working at once. */
  async function issueToken({ id, machine, label }) {
    const isNew = !st.devices.some((d) => d.gateway_id === id);
    const { data, error } = await sb().rpc("create_device_token", { p_device_id: id, p_machine_id: machine, p_label: label || "ESP32 AiotNode" });
    if (error) throw new Error($t`${isNew ? $t("สร้างอุปกรณ์") : $t("ออกโทเคน")}ไม่สำเร็จ: ${error.message}`);
    const token = { device: id, value: String(data || "") };
    if (isNew) { await loadDevices(); $("bd-device").value = id; deviceChanged(); }
    st.token = token;
    return token.value;
  }
  /** The device to save the design to (a new one is made first), or null after saying what is wrong. */
  async function ensureDevice() {
    try {
      const dev = await chosenDevice();
      if ($("bd-device").value === NEW) await issueToken(dev);
      return dev;
    } catch (e) { toast(e.message, "error", 8000); return null; }
  }

  /** Writes the design of the page to a device (the board fetches it by itself) and makes the tags of its machine: { ver, note } or { error } */
  async function writeDesign(dev, cfg, tags) {
    const { data: ver, error } = await sb().rpc("set_node_config", { p_device_id: dev.id, p_config: cfg });
    if (error) return { error: $t("บันทึกไม่สำเร็จ: ") + error.message };
    st.parts.forEach((p) => { delete p.was; });   // from now on the board works with these numbers
    st.cal = null;
    refresh();
    let note = "";
    if (tags?.length) {
      const r = await addTags(boardTags(dev.machine, tags));
      note = r.error ? $t` · สร้างแท็กไม่สำเร็จ (${r.error.message})` : $t` · แท็กใหม่ ${r.made} ค่า${r.kept ? $t` (มีอยู่แล้ว ${r.kept})` : ""}`;
    }
    note += await saveLimits(dev.machine, st.parts);
    refresh();
    return { ver, note };
  }
  const boardTags = (machine, tags) => tags.map((t) => ({ machine_id: machine, tag_key: t.key, name_th: t.name || t.key, device: null,
        io_type: t.type === "bool" ? t.io : "analog", data_type: t.type === "bool" ? "bool" : "float32", unit: t.unit || "",
        decimals: t.type === "bool" || t.type === "int" ? 0 : (t.decimals ?? 2), display: t.type === "bool" ? "lamp" : "number", enabled: true }));
  const designTags = () => st.parts.flatMap((p) => p.tags.map((t) => ({ ...t, io: HW.parts[p.type].modes ? "output" : "input" })));

  $("bd-save-btn").addEventListener("click", () => saveToDevice());
  /** Asks, then writes the design to the chosen device (a new one is made): true when it was written */
  async function saveToDevice() {
    const B = curBoard();
    if (!sb() || !window.Project?.id) { toast($t("ล็อกอินและเลือกโปรเจกต์ก่อน"), "error"); return false; }
    if (!canEng()) { toast($t("บันทึกผังได้เฉพาะ Engineer ขึ้นไป"), "error"); return false; }
    if (B.check(st.parts).some((x) => x.level === "error")) { toast($t("แก้ข้อผิดพลาดในผังก่อน"), "error"); return false; }
    const ins = B.install(st.parts);
    if (!ins.ok) { toast($t("ผังนี้ยังใช้กับ AiotNode บนบอร์ดไม่ได้: ") + [...ins.board, ...ins.parts.map((x) => x.text)].join(" · "), "error", 8000); return false; }
    const cfg = B.toNodeConfig(st.parts, st);
    const makeTags = $("bd-mktags").checked;
    const tags = designTags();
    const target = $("bd-device").value === NEW ? $("bd-dev-id").value.trim().toLowerCase() || $t("(อุปกรณ์ใหม่)") : $("bd-device").value;
    const ok = await DS.confirm({ title: $t`บันทึกผังลง ${target}`, body: [...deviceNotes(), $t("เอาต์พุตทุกตัวจะดับก่อนเปลี่ยนขา")].join(" · "),
      changes: [{ label: $t("ชิ้นส่วน"), from: "-", to: $t`${cfg.parts.length} ชิ้น` }, { label: $t("แท็กของบอร์ด"), from: "-", to: makeTags ? $t`${tags.length} ค่า` : $t("ไม่สร้าง") },
        ...withLimits(st.parts).map((t) => ({ label: t.name || t.key, from: "-", to: [t.hi !== undefined && $t`เตือนเมื่อ ≥ ${t.hi ?? $t("ไม่ตั้ง")}`, t.lo !== undefined && $t`เตือนเมื่อ ≤ ${t.lo ?? $t("ไม่ตั้ง")}`, t.show !== undefined && $t`แสดงเป็น${LOOKS()[t.show] || t.show}`].filter(Boolean).join(" · ") }))], okText: $t("บันทึก") });
    if (!ok) return false;
    const dev = await ensureDevice();
    if (!dev) return false;
    const { ver, note, error } = await writeDesign(dev, cfg, makeTags ? tags : []);
    if (error) { toast(error, "error", 8000); return false; }
    toast($t`บันทึกผังเวอร์ชัน ${ver} ลง ${dev.id} แล้ว${note}`, "ok", 7000);
    const tok = st.token;
    await loadDevices();
    $("bd-device").value = dev.id; deviceChanged();
    if (tok && tok.device === dev.id) st.token = tok;
    return true;
  }

  // ---------------- install on a board (USB) ----------------
  const logBox = $("qi-log"), bar = $("qi-bar");
  const log = (t) => { logBox.hidden = false; logBox.textContent += String(t).replace(/dvc_[A-Za-z0-9_-]+/g, "dvc_****") + "\n"; logBox.scrollTop = logBox.scrollHeight; };
  const USB_BTNS = ["bd-install-btn", "bd-setonly-btn", "bd-monitor-btn", "qi-go"];
  let busy = false;
  async function usb(job) {
    if (busy) return;
    if (!window.AiotFlasher?.supported()) { toast($t("เบราว์เซอร์นี้ต่อ USB ไม่ได้ ใช้ Chrome หรือ Edge บนคอมพิวเตอร์"), "error", 7000); return; }
    busy = true;
    USB_BTNS.forEach((b) => { $(b).disabled = true; });
    logBox.textContent = ""; logBox.hidden = false;
    try { await job(); }
    catch (err) {
      const m = err?.name === "NotFoundError" ? $t("ไม่ได้เลือกพอร์ต USB") : (err?.message || String(err));
      log($t("ผิดพลาด: ") + m);
      if (m !== $t("ยกเลิก")) toast(m, "error", 8000);
    } finally {
      busy = false; bar.hidden = true;
      USB_BTNS.forEach((b) => { $(b).disabled = false; });
      $("qi-pass").value = "";
      renderCanvas();
      changed();
    }
  }

  /** Everything the user types or confirms, asked before the board is touched. s.token is a function: the token is issued only
   *  when the board has answered, because the board that uses the old one stops at that moment. */
  async function askSettings(firmwareOnlyOk = false) {
    const s = { url: ingestUrl(), ssid: $("qi-ssid").value.trim(), pass: $("qi-pass").value, token: "" };
    if ($("bd-newtoken").checked) {
      if (!sb() || !window.Project?.id) throw new Error($t("ล็อกอินและเลือกโปรเจกต์ก่อน (ต้องออกโทเคน)"));
      if (!canEng()) throw new Error($t("ออกโทเคนได้เฉพาะ Engineer ขึ้นไป"));
      const dev = await chosenDevice();
      if (st.token?.device !== dev.id) {
        const ok = await DS.confirm({ title: $t`ออกโทเคนใหม่ให้ ${dev.id}?`, body: $t("บอร์ดเดิมของอุปกรณ์นี้จะส่งข้อมูลไม่ได้ทันที"), okText: $t("ออกโทเคน"), danger: true });
        if (!ok) throw new Error($t("ยกเลิก"));
      }
      s.token = async () => (st.token?.device === dev.id ? st.token.value : issueToken(dev));
    }
    if (!s.ssid && !s.token) {
      if (firmwareOnlyOk) return s;
      throw new Error($t("ไม่มีค่าที่จะตั้ง: ใส่ชื่อ Wi-Fi หรือเลือกออกโทเคนใหม่"));
    }
    if (s.ssid && !s.pass && !(await DS.confirm({ title: $t("Wi-Fi ไม่มีรหัส?"), body: $t`ตั้ง ${s.ssid} แบบไม่มีรหัสผ่าน`, okText: $t("ใช่") }))) throw new Error($t("ยกเลิก"));
    return s;
  }
  async function runSettings(port, s, known) {
    log($t("ตั้งค่าบอร์ด…"));
    const r = await AiotFlasher.writeSettings(port, s, { log, known });
    if (s.token) st.token = null;
    if (r.sent) { st.online = true; log($t("✓ บอร์ดออนไลน์และส่งข้อมูลแล้ว")); toast($t("ติดตั้งสำเร็จ บอร์ดส่งข้อมูลขึ้นระบบแล้ว"), "ok", 7000); await loadDevices(); }
    else if (r.error) log("! " + r.error);
    else log($t("ตั้งค่าแล้ว แต่ยังไม่เห็นบอร์ดส่งข้อมูลใน 40 วินาที · ตรวจ Wi-Fi 2.4 GHz แล้วกด ดูสถานะบอร์ด"));
  }

  $("bd-install-btn").addEventListener("click", () => usb(async () => {
    const s = await askSettings(true), chip = curBoard().def.chip || "esp32";
    const port = await AiotFlasher.requestPort();
    bar.hidden = false; bar.value = 0;
    log($t("กำลังติดตั้งเฟิร์มแวร์ AiotNode (ห้ามถอดสาย USB)…"));
    const { known } = await AiotFlasher.flash(port, { chip, log, progress: (x) => { bar.value = x; } });
    if (s.ssid || s.token) { await runSettings(port, s, known); return; }
    log($t("ใช้ Wi-Fi และโทเคนเดิมในบอร์ด · อ่านสถานะ 20 วินาที…"));
    await AiotFlasher.monitor(port, { log, ms: 20000, known });
    toast($t("ติดตั้งเฟิร์มแวร์แล้ว ใช้โทเคนเดิม"), "ok", 7000);
  }));
  // ---------------- everything in one go (page #setup): firmware, Wi-Fi, device, token and a first design ----------------
  const ID_RE = /^[a-z0-9][a-z0-9_-]{2,31}$/;
  /** "Press 1 node" -> "press-1-node"; a name without Latin letters gets the next free number */
  function deviceIdOf(name) {
    const id = String(name).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 32);
    return ID_RE.test(id) ? id : nextDeviceId();
  }
  function nextDeviceId(kind = unitKind() === "mcu" ? "board" : "esp32") {
    const have = new Set([...st.devices.map((d) => d.gateway_id), ...(st.machines || []).map((m) => m.machine_id), ...st.ids]);
    for (let i = 1; ; i++) { const id = kind + "-" + String(i).padStart(2, "0"); if (!have.has(id)) return id; }
  }
  /** a board of this chip for the drawing: the one in use when it fits */
  async function boardFor(chip) {
    if (curBoard().def.chip === chip || (!curBoard().def.chip && chip === "esp32")) return;
    const own = HR.boards().find((b) => b.chip === chip);
    if (!own) await ensureModels();
    const id = own?.id || HR.models().find((m) => m.chip === chip)?.id, blink = st.parts.every((p) => p.type === "led_builtin" || p.type === "led");
    if (!id) return;
    if (st.mode !== "board") setMode("board");
    changeBoard(id);
    if (blink) blinkDesign();
    dropSelection(); renderUnitSelector(); refresh(); fitView();
  }
  /** o = { name, ssid, pass }, stage("firmware" | "settings" | "online") as it goes; resolves to true when the board sends */
  function quickInstall(o, stage = () => {}) {
    let done = false;
    return usb(async () => {
      if (!sb() || !window.Project?.id) throw new Error($t("ล็อกอินและเลือกโปรเจกต์ก่อน"));
      if (!canEng()) throw new Error($t("ออกโทเคนได้เฉพาะ Engineer ขึ้นไป"));
      if (!o.ssid) throw new Error($t("ใส่ชื่อ Wi-Fi"));
      const id = deviceIdOf(o.name), old = st.devices.find((d) => d.gateway_id === id), first = !(st.machines || []).length, machine = old?.machine_id || st.machines?.[0]?.machine_id || id;
      if (!old && st.devices.length) throw new Error($t`โปรเจกต์นี้มีบอร์ดแล้ว: ${st.devices[0].gateway_id}`);
      if (!first && st.machines[0].protocol !== "direct") throw new Error($t("โปรเจกต์นี้ใช้ PLC · สร้างโปรเจกต์ใหม่สำหรับบอร์ดนี้"));
      const changes = [{ label: $t("อุปกรณ์"), from: old ? id : "-", to: id }, { label: "Wi-Fi", from: "-", to: o.ssid + (o.pass ? "" : $t(" (ไม่มีรหัส)")) }];
      if (!(await DS.confirm({ title: $t`ติดตั้งลงบอร์ด: ${id}`, body: old ? $t("บอร์ดเดิมของอุปกรณ์นี้จะส่งข้อมูลไม่ได้ทันที") : "", changes, okText: $t("เลือกพอร์ต USB") }))) throw new Error($t("ยกเลิก"));
      const port = await AiotFlasher.requestPort();
      bar.hidden = false; bar.value = 0; st.online = false;
      const r = await AiotFlasher.flash(port, { chip: "", log, progress: (x) => { bar.value = x; } });
      stage("firmware");
      const token = async () => {                      // asked for when the board has answered
        if (!old && !(st.machines || []).some((m) => m.machine_id === machine)) {
          const { error } = await sb().from("machines").insert({ machine_id: machine, machine_name: o.name.trim() || machine, protocol: "direct", plc_model: curBoard().name.slice(0, 40), project_id: window.Project.id });
          if (error) throw new Error($t("สร้างบอร์ดไม่สำเร็จ: ") + error.message);
          window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: machine } }));
        }
        const value = await issueToken({ id, machine, label: o.name.trim() });
        await boardFor(r.chip);
        const B = curBoard();
        if (!old?.node_config && st.parts.length && !B.check(st.parts).some((x) => x.level === "error") && B.install(st.parts).ok) {
          const w = await writeDesign({ id, machine }, B.toNodeConfig(st.parts, st), designTags());
          log(w.error || $t`บันทึกผังเวอร์ชัน ${w.ver} ลง ${id} แล้ว`);
        }
        return value;
      };
      await runSettings(port, { url: ingestUrl(), ssid: o.ssid, pass: o.pass, token }, r.known);
      stage("settings");
      st.setup = true; saveLocal();
      await loadDevices();
      $("bd-device").value = id; deviceChanged();
      if (window.Shell?.machine?.protocol === "direct") await window.Board.keep(st.boardId).catch(() => {});      // the chip that answered may be another model
      done = !!st.online;
      if (done) stage("online");
    }).then(() => done);
  }

  $("bd-setonly-btn").addEventListener("click", () => usb(async () => {
    const s = await askSettings();
    const port = await AiotFlasher.requestPort();
    await runSettings(port, s);
  }));
  $("bd-monitor-btn").addEventListener("click", () => usb(async () => {
    const port = await AiotFlasher.requestPort();
    log($t("อ่านสถานะจากบอร์ด 15 วินาที…"));
    await AiotFlasher.monitor(port, { log, ms: 15000 });
  }));

  // ---------------- the same design for other views (iotable.js, frame.js) ----------------
  window.Builder = {
    st, PARTS, PLC, items, itemOf, curBoard, curPlc, design: ensurePlcDesign, variantOf, pinsOf, undo, redo, targetMachine, readDevice, limitOf, canEng, NEW, hooks,
    onChange: (f) => listeners.add(f),
    problems: () => (st.mode === "board" ? curBoard().check(st.parts) : curPlc().check(ensurePlcDesign())),
    select(uid) { if (st.selected === uid && !st.wireSel) return; dropSelection(); st.selected = uid; refresh(); },
    /** one step for undo, whatever is done to the design inside */
    edit(work) { const before = stateSnap(), depth = st.undo.length, r = work(); if (stateSnap() !== before) { st.undo.length = Math.min(st.undo.length, depth); pushUndo(before); st.pending = null; refresh(); } return r; },
    /** Opens the table with this device chosen and its saved design on the page */
    openDevice(id) { st.want = id; st.setup = true; if (window.__plcPage === "builder") loadDevices(); else location.hash = "#io"; },
    /** The unit of the design: an id of a board or of a PLC (page #setup) */
    pickUnit, unitKind, showKind,
    /** The unit is chosen: table, diagram and code open */
    /** what this project has saved for its board (a project opened for the first time in this browser) */
    async openSaved() {
      await loadDevices();
      if (items().length) return;
      const own = st.designs.find(fits);
      if (st.mode === "board" && st.devices.some((d) => d.gateway_id === $("bd-device").value && d.node_config)) await readDevice();
      else if (own) { st.quiet = true; try { this.openDesign(own.id); await new Promise((r) => setTimeout(r, 0)); } finally { st.quiet = false; } }
    },
    finishSetup() { if (st.setup) return; st.setup = true; saveLocal(); changed(); },
    openDesign(id) { $("bd-design-sel").value = id; designPicked(); $("bd-design-load").click(); },
    follow, forgetSteps,
    wireAll, remove(uid) { dropSelection(); st.selected = uid; removeSelectedItem(); }, removeSelected, canEdit, copy, paste, cut() { if (copy()) removeSelectedItem(); }, duplicate() { const old = clip; if (copy()) paste(); clip = old || clip; },
    /** A new item with all its pins wired: { variant, name, to: terminal or pin the signal goes to, pin: which signal (else the first) } */
    add(type, { variant, name, to, pin } = {}) {
      const p = place(type);
      if (!p) return null;
      if (variant && variant !== p.variant) { if (st.mode === "board") p.variant = variant; else curPlc().setVariant(ensurePlcDesign(), p, variant); settle(p); }
      if (name) (p.tags || []).forEach((t) => { t.name = p.tags.length > 1 ? `${name} · ${t.name}` : name; });
      let why = "";
      if (to && pin) { const plan = planBoard(p.uid, pin, to); if (plan.ok) plan.set(); why = plan.why || ""; }
      else if (to) why = this.setSignal(p, 0, to).why || "";
      wireAll([p]);
      refresh();
      return { item: p, why };
    },
    /** The pin or terminal of value i. Call it inside edit(), or on an item that was just added. */
    setSignal(p, i, to) {
      let pin, vd;
      p.wires = p.wires || {};
      if (st.mode === "board") {
        const B = curBoard(), h = B.HEADER.get(to);
        pin = signalPins(p, i)[0];
        vd = pin && h ? B.connectVerdict(p, pin, h) : { ok: false, why: $t("ไม่พบขา") };
        if (vd.ok) p.wires[pin.name] = to;
      } else {
        const L = curPlc(), design = ensurePlcDesign(), e = L.tagEnd(design, p, i);
        pin = e.end || e.pin;
        vd = pin ? L.connectVerdict(design, p, pin, to) : { ok: false, why: $t("ไม่พบขั้ว") };
        if (vd.ok) p.wires[pin.n] = to;
      }
      return vd;
    },
    signalPins, quickInstall, nextDeviceId, deviceIdOf, saveToDevice, keepDesign, loadDevices,
    /** does the installed board run what the page shows? null = no board is installed */
    get installed() { const d = st.devices[0]; return d ? !!d.node_config && sameAs(d.node_config) && ["readMs", "sendMs"].every((k) => d.node_config[k === "readMs" ? "read_ms" : "send_ms"] === st[k]) : null; },
    /** the tags of the design for a machine whose board is not installed yet */
    makeTags: (machine) => (st.mode === "plc" ? makePlcTags(machine, false) : st.parts.length ? addTags(boardTags(machine, designTags())) : null), get busy() { return busy; }, setLook, get look() { return HA.style; },
  };
  /** The signal pins of value i of a part: its own pin on a module of several channels, else all of them */
  function signalPins(p, i) {
    const sig = pinsOf(p).filter((x) => x.type === "signal"), own = PARTS[p.type].multi?.find((m) => m.tag === i);
    if (!own) return sig;
    const names = Object.values(own.pins || {});
    return sig.filter((x) => names.includes(x.name));
  }

  // ---------------- start ----------------
  function start(draft) {
    restoreDraft(draft);                                                    // new projects start clean with zero pre-filled parts
    st.ready = true;
    $("bd-read").value = st.readMs; $("bd-blinkms").value = st.blinkMs; $("bd-send").value = st.sendMs;
    syncModeUI();
    refresh();
    fitView();
  }
  const draft = readDraft();
  st.designId = draft?.designId || null;
  st.setup = draft?.setup ?? !!(draft?.parts?.length || draft?.plcDesign?.devices?.length);      // a drawing from before this page existed
  if (isModel(draft?.boardId)) ensureModels().then(() => start(draft)); else start(draft);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "builder") { ensureModels(); loadDevices(); } });
  window.addEventListener("plc:machines-changed", () => { if (window.__plcPage === "builder") loadDevices(); });
  const onProjectKnown = () => { if (window.__plcPage === "builder" && window.Project?.id && st.devicesFor !== window.Project.id) loadDevices(); };
  window.addEventListener("plc:context", onProjectKnown);
  window.addEventListener("plc:empty", onProjectKnown);
  if (window.__plcPage === "builder") { ensureModels(); loadDevices(); }
})();
