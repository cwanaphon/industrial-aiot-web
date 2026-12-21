/* Page #setup: the board of the project in three steps: board (picked from its picture) -> pins (click a pin, give it a device)
 * -> install (USB for an ESP32, the key of the Gateway for a PLC). A new project opens here right after its name was given
 * (hub.js, step 1 of 4) and sees the steps over the whole window; later the same steps are the menu "Board setup".
 * Nothing has to be filled in: every step can be skipped. The design is the one of builder.js (window.Builder).
 * Until a board is chosen the table, the diagram and the code stay closed (their entries in the project tree are hidden too).
 * Also decides which view of #tab-builder is seen: data-view = setup | pins | io | builder | code.
 *   Setup.steps(current)   the line with the steps as HTML (step 1 is drawn by hub.js)
 *   Setup.begin(project)   the next time this project opens, the steps are shown over the whole window
 *   Setup.go(step)         opens the page at "board" | "pins" | "install"
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("su")) return;
  const { st, PARTS, PLC } = B, HS = window.HwScene, { esc } = DS;
  const tab = $("tab-builder"), su = $("su"), VIEWS = ["setup", "pins", "io", "builder", "code"], FLAG = "plc.wizard", HOME = "#machine/overview", POLL_MS = 5000, STALE_S = 60;
  const STEPS = [["project", $t("โปรเจกต์")], ["board", $t("บอร์ด")], ["pins", $t("ขาและอุปกรณ์")], ["install", $t("ติดตั้ง")]];
  const W = { step: "board", pin: null, picked: false, full: false, q: "", done: {}, gw: null, state: {}, timer: 0, drawn: {} };
  const board = () => st.mode === "board", showing = () => tab.dataset.view === "setup" && !tab.hidden;
  const machineId = () => window.Shell?.machine?.machine_id || st.machines?.[0]?.machine_id || null;
  const pic = () => window.HwArt?.symbols?.pic;
  /** writes the HTML only when it changed; keeps the focus */
  function put(id, html) {
    if (W.drawn[id] === html) return false;
    const el = $(id), fk = el.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    el.innerHTML = W.drawn[id] = html;
    if (fk) el.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
    return true;
  }

  // ---------------- steps ----------------
  const stepsHtml = (cur, open = () => false, from = 0) => {
    const at = STEPS.findIndex(([k]) => k === cur);
    return STEPS.slice(from).map(([k, text], i) => { const n = i + from; return `<li class="${n < at ? "ok" : n === at ? "on" : ""}"><button type="button" data-step="${k}"${n === at ? ' aria-current="step"' : open(k) ? "" : " disabled"}><i>${i + 1}</i><span>${esc(text)}</span></button></li>`; }).join("");
  };
  const steps = (cur) => `<ol class="wz-steps">${stepsHtml(cur)}</ol>`;
  function draw() {
    if (!showing()) return;
    const full = W.full, s = W.step;
    put("wz-steps", stepsHtml(s, (k) => k === "board" || (k !== "project" && (st.setup || !!window.Shell?.machine)), full ? 0 : 1));
    $("wz-project").textContent = window.Project?.name || "";
    for (const p of su.querySelectorAll("[data-wz]")) p.hidden = p.dataset.wz !== s;
    $("wz-back").hidden = s === "board";
    $("wz-skip").hidden = !full || (s === "install" && !!st.devices.length);
    $("wz-skip").textContent = s === "install" ? $t("ติดตั้งทีหลัง") : $t("ข้าม");
    $("wz-next").textContent = s === "install" ? $t("เปิดแดชบอร์ด") : $t("ถัดไป");
    if (!wait) $("wz-next").disabled = s === "board" && !!st.kind;
    if (s === "board") { cards(); renderOpen(); }
    if (s === "pins") drawPins();
    if (s === "install") drawInstall();
  }
  /** a project that has its board goes on with that board, also where this browser never opened its designer */
  function ready() {
    const m = window.Shell?.machine, x = !st.setup && !W.picked && m && window.Board.find(m.plc_model);
    if (x) { B.pickUnit(x.id); B.finishSetup(); }
    return st.setup;
  }
  function go(step) {
    if (step !== "board" && !ready()) step = "board";
    if (W.step !== step) { W.step = step; su.scrollTop = 0; $("main").scrollTop = 0; }
    if (!showing()) location.hash = "#setup"; else draw();
    poll();
  }
  /** over the whole window: what is behind it cannot be reached with the keyboard either */
  function cover(on) {
    W.full = on;
    su.classList.toggle("full", on);
    for (let el = su; el && el.id !== "app-view"; el = el.parentElement) for (const x of el.parentElement.children) {
      if (x === el) continue;
      if (on && !x.inert) { x.inert = true; x.dataset.wzInert = ""; } else if (!on && "wzInert" in x.dataset) { x.inert = false; delete x.dataset.wzInert; }
    }
  }
  function end() { sessionStorage.removeItem(FLAG); cover(false); }
  const begin = (project) => { sessionStorage.setItem(FLAG, project); W.step = "board"; };

  // ---------------- what is kept when a step is left ----------------
  const fail = (m) => DS.toast($t("บันทึกไม่สำเร็จ: ") + m, "error", 7000);
  /** the chosen board becomes the board of the project (its row is made when there is none) */
  async function keepBoard() {
    if (st.kind) { DS.toast($t("ยังไม่ได้เลือกรุ่น"), "info"); return false; }
    W.picked = false;
    try { if (await window.Board.keep(st.mode === "plc" ? st.plcId : st.boardId)) await B.loadDevices(); } catch (e) { fail(e.message); return false; }
    B.finishSetup();
    return true;
  }
  /** the devices on the pins: to the installed board (asked first), else to the cloud until it is installed */
  async function keepPins() {
    if (B.installed === false && B.canEng()) return B.saveToDevice();
    const e = await B.keepDesign();
    if (e) fail(e);
    return true;
  }
  async function finish(hash) {
    if (st.setup && B.items().length && B.installed === null && B.canEng() && machineId()) {
      await keepPins();
      if (board() || !B.curPlc().noTags) await B.makeTags(machineId());
    }
    end();
    location.hash = hash;
  }
  let wait = false;
  /** a second press while the first one is still saving does nothing */
  const once = (f) => async (...a) => {
    if (wait || B.busy) return;
    wait = true; $("wz-next").disabled = $("wz-skip").disabled = true;
    try { await f(...a); } finally { wait = false; $("wz-next").disabled = $("wz-skip").disabled = false; draw(); }
  };
  const next = once(async () => {
    if (W.step === "board") { if (await keepBoard()) go("pins"); } else if (W.step === "pins") { if (await keepPins()) go("install"); } else await finish("#dash");
  });
  const skip = once(async () => {
    if (W.step === "board") { W.picked = false; end(); location.hash = HOME; } else if (W.step === "pins") go("install"); else await finish(HOME);
  });
  $("wz-next").addEventListener("click", next);
  $("wz-skip").addEventListener("click", skip);
  $("wz-back").addEventListener("click", () => { if (!B.busy) go(W.step === "install" ? "pins" : "board"); });
  $("wz-close").addEventListener("click", once(() => { W.picked = false; return finish(HOME); }));
  $("wz-steps").addEventListener("click", once(async (e) => {
    const to = e.target.closest("[data-step]")?.dataset.step;
    if (!to || to === W.step || to === "project") return;
    if (W.step === "board" && W.picked && !(await keepBoard())) return;
    go(to);
  }));

  // ---------------- step: board ----------------
  const see = new IntersectionObserver((list) => {
    for (const x of list) if (x.isIntersecting) { see.unobserve(x.target); x.target.innerHTML = window.Board.pictureOf(x.target.parentElement.dataset.unit); }
  }, { rootMargin: "300px" });
  /** the list of builder.js (kind, maker and search are applied there) as cards with the real picture */
  function cards() {
    const sel = $("bd-unit-sel"), opts = [...sel.querySelectorAll("option")].filter((o) => o.value), sign = opts.map((o) => o.value + o.textContent).join("|");
    if (W.sign !== sign) {
      W.sign = sign;
      $("wz-cards").innerHTML = opts.map((o) => `<button type="button" class="wz-card" data-unit="${esc(o.value)}"><span class="wz-cardpic"></span><b>${esc(o.textContent)}</b><small>${esc(o.parentElement.label || "")}</small></button>`).join("") || $t`<p class="ds-empty">ไม่พบรุ่นที่ค้นหา</p>`;
      for (const p of $("wz-cards").querySelectorAll(".wz-cardpic")) see.observe(p);
    }
    for (const c of $("wz-cards").querySelectorAll("[data-unit]")) c.setAttribute("aria-pressed", String(c.dataset.unit === sel.value));
  }
  $("wz-cards").addEventListener("click", (e) => {
    const c = e.target.closest("[data-unit]");
    if (!c) return;
    W.picked = true;
    if (!st.kind && c.dataset.unit === (board() ? st.boardId : st.plcId)) return;
    B.pickUnit(c.dataset.unit); W.pin = null; draw();
  });
  $("wz-cards").addEventListener("dblclick", (e) => { if (e.target.closest("[data-unit]")) next(); });
  $("bd-unit-q").addEventListener("input", cards);
  $("su-maker").addEventListener("change", cards);

  function renderOpen() {
    const row = (kind, id, name, info) => `<button type="button" data-su="${kind}" data-id="${esc(id)}"><b>${esc(name)}</b><span>${esc(info)}</span></button>`;
    const when = (t) => (t ? new Date(t).toLocaleDateString(I18n.locale) : "");
    const list = [...st.devices.filter((d) => d.node_config).map((d) => row("device", d.gateway_id, d.gateway_id, [$t("บอร์ด IoT"), when(d.node_updated_at)].filter(Boolean).join(" · "))),
      ...st.designs.map((d) => row("design", d.id, d.name, [d.kind === "plc" ? "PLC" : $t("บอร์ด"), when(d.updated_at)].filter(Boolean).join(" · ")))];
    $("wz-old").hidden = W.full || !list.length;
    put("su-open", list.join(""));
  }
  $("su-open").addEventListener("click", (e) => {
    const b = e.target.closest("[data-su]");
    if (!b) return;
    if (b.dataset.su === "device") { B.openDevice(b.dataset.id); location.hash = "#pins"; } else { B.openDesign(b.dataset.id); B.finishSetup(); location.hash = board() ? "#pins" : "#io"; }
  });

  // ---------------- step: pins ----------------
  const SIGNALS = { x: "Digital input", y: "Digital output", ai: "Analog input", aiv: "Analog input", aii: "Analog input", ao: "Analog output", aoi: "Analog output" };
  /** the pins one can give a device to: [{ key, label, group, why, uids }] */
  function points() {
    if (board()) {
      return [...new Set(B.curBoard().HEADER.values())].filter((h) => h.kind === "gpio" && h.gpio != null && h.caps)
        .map((h) => ({ key: h.key, label: h.label, h, group: "GPIO", why: h.reserved || "", uids: PinTable.usersOf(h).map((u) => u.p.uid) }));
    }
    const L = B.curPlc(), design = B.design(), used = L.used(design);
    return [...L.terminals(design).values()].filter((t) => SIGNALS[t.kind] && !t.dev)
      .map((t) => ({ key: t.key, label: t.addon ? `${t.idx}·${t.name}` : t.name, t, group: SIGNALS[t.kind] + (t.addon ? ` · ${PLC.addons[t.addon].name}` : ""), why: "", uids: used.has(t.key) ? [used.get(t.key)] : [] }));
  }
  const defOfType = (t) => (board() ? PARTS[t] : PLC.devices[t]), typeOf = (p) => (board() ? p.type : p.key), shortOf = (t) => defOfType(t).short || defOfType(t).name;
  const itemName = (p) => (p.tags?.length === 1 ? p.tags[0].name : shortOf(typeOf(p)));
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  /** every pin of the board stands in one column on each side: then the names fit beside the picture */
  function plain(u) {
    for (const side of ["L", "R"]) {
      const l = u.pins.filter((p) => p.dir === side).sort((a, b) => a.y - b.y);
      if (l.some((p, i) => i && p.y - l[i - 1].y < 2.4)) return false;
    }
    return u.pins.every((p) => p.dir === "L" || p.dir === "R") && u.art !== "dinbox";
  }
  function boardSvg(u, list) {
    const w = u.size[0] * 10, h = u.size[1] * 10, by = new Map(list.map((p) => [p.key, p])), H = B.curBoard().HEADER;
    let wideL = 46, wideR = 46;
    const names = u.pins.map((p) => {
      const left = p.dir === "L", q = by.get(p.key) || by.get(H.get(p.key)?.key), it = q?.uids.length ? B.itemOf(q.uids[0]) : null, text = it ? cut(itemName(it), 18) : "";
      const wide = text ? Math.max(120, (text.length + p.label.length + 2) * 7.8 + 16) : Math.max(46, p.label.length * 7.8 + 12), x = left ? -14 : w + 14, bx = left ? x - wide : x, y = p.y * 10;
      if (left) wideL = Math.max(wideL, wide); else wideR = Math.max(wideR, wide);
      const on = !!q && q.key === W.pin, cls = `wz-lab${!q || q.why ? " off" : ""}${text ? " used" : ""}${on ? " on" : ""}`;
      const act = q ? ` data-pin="${esc(q.key)}" data-fk="${esc(q.key)}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${esc(p.label + (text ? " " + text : ""))}"` : "";
      return `<g class="${cls}"${act}><line x1="${p.x * 10}" y1="${y}" x2="${x}" y2="${y}"/><rect x="${bx}" y="${y - 10.5}" width="${wide}" height="21" rx="3"/>`
        + `<text x="${text ? (left ? bx + wide - 8 : bx + 8) : bx + wide / 2}" y="${y + 4.5}" text-anchor="${text ? (left ? "end" : "start") : "middle"}">${esc(text ? (left ? `${text}  ${p.label}` : `${p.label}  ${text}`) : p.label)}</text></g>`;
    });
    const room = Math.max(wideL, wideR) + 22;
    const over = u.art === "uno" ? 80 : 14;                        // its sockets stand out of the board
    return `<svg viewBox="${-room} ${-over} ${w + 2 * room} ${h + over + 14}">${pic().board(u)}${names.join("")}</svg>`;
  }
  function chips(list) {
    const groups = [...new Set(list.map((p) => p.group))];
    return groups.map((g) => `${groups.length > 1 ? `<h3>${esc(g)}</h3>` : ""}<div class="wz-chips">${list.filter((p) => p.group === g).map((p) => {
      const it = p.uids.length ? B.itemOf(p.uids[0]) : null;
      return `<button type="button" data-pin="${esc(p.key)}" data-fk="c${esc(p.key)}" class="${p.why ? "off" : ""}${it ? " used" : ""}" aria-pressed="${p.key === W.pin}"><b>${esc(p.label)}</b>${it ? `<span>${esc(cut(itemName(it), 18))}</span>` : ""}</button>`;
    }).join("")}</div>`).join("");
  }
  /** the devices a pin can really take: [type] */
  function devicesFor(p) {
    if (board()) return p.why ? [] : PinTable.typesFor(B.curBoard(), p.h);
    const L = B.curPlc(), old = p.uids[0], design = structuredClone(B.design());
    if (old) design.devices = design.devices.filter((d) => d.uid !== old);
    return Object.keys(PLC.devices).filter((k) => {
      const d = L.newDevice(design, k, 999, 0, 0);
      if (!d?.tags?.length) return false;
      const e = L.tagEnd(design, d, 0), pin = e.end || e.pin;
      return !!pin && (p.t.kind === e.pin.k || !!p.t.addon) && L.connectVerdict(design, d, pin, p.key).ok;
    });
  }
  const small = new Map();
  function thumb(type, variant) {
    const d = defOfType(type), v = variant || d.defaultVariant || d.def, id = `${st.mode}/${type}/${v}`;
    if (!small.has(id)) {
      let g = null;
      try { g = board() ? pic().part(type, v) : pic().device(type, v); } catch (e) { /* a device without a picture */ }
      small.set(id, g ? `<svg viewBox="${window.HwArt.fit(g, 16)}" aria-hidden="true">${g.svg}</svg>` : '<svg aria-hidden="true"></svg>');
    }
    return small.get(id);
  }
  function drawPins() {
    const list = points(), unit = board() ? HS.boardUnit(B.curBoard().def) : null, flat = !unit || !plain(unit);
    if (!list.some((p) => p.key === W.pin)) W.pin = null;
    $("wz-board").classList.toggle("flat", flat);
    put("wz-board", `${flat ? "" : `<div class="wz-map">${boardSvg(unit, list)}</div>`}<div class="wz-flat"><div class="wz-flatpic">${window.Board.pictureOf(board() ? st.boardId : st.plcId)}</div>${chips(list)}</div>`);
    const p = list.find((x) => x.key === W.pin);
    drawPin(p, p?.uids.length ? B.itemOf(p.uids[0]) : null);
    const marks = new Map();
    for (const m of B.problems()) if (m.uid && (!marks.has(m.uid) || m.level === "error")) marks.set(m.uid, m);
    $("wz-used-n").textContent = B.items().length || "";
    put("wz-used", B.items().map((x) => {
      const at = list.filter((q) => q.uids.includes(x.uid)), m = marks.get(x.uid);
      return `<div class="wz-row${at.some((q) => q.key === W.pin) ? " on" : ""}"><button type="button" data-use="${esc(at[0]?.key || "")}" data-uid="${esc(x.uid)}"><code>${esc([...new Set(at.map((q) => q.label))].join(" ") || "–")}</code><span>${esc(itemName(x))}</span>${m ? `<em class="${m.level}" title="${esc(m.text)}" role="img" aria-label="${esc(m.text)}">!</em>` : ""}</button><button type="button" class="ds-btn sm ghost" data-off="${esc(x.uid)}" aria-label="${esc($t`ลบ ${itemName(x)}`)}">✕</button></div>`;
    }).join("") || $t`<p class="ds-empty">ยังไม่มีอุปกรณ์</p>`);
    drawConf();
  }
  function drawPin(p, item) {
    if (!p) { put("wz-pin", $t`<p class="ds-empty">เลือกขา</p>`); return; }
    const caps = board() ? p.h.caps.filter((c) => c.on).map((c) => (c.id === "I2C" ? "I²C" : c.id)).join(" · ") : p.group;
    const head = `<div class="ds-panel-head"><h2>${esc(p.label)}</h2><span class="ds-hint">${esc(caps)}</span></div>`;
    if (p.why) { put("wz-pin", `${head}<p class="ds-empty">${esc(p.why)}</p>`); return; }
    let top = "";
    if (item) {
      const modes = (board() && defOfType(item.type).modes) || [], tags = (item.tags || []).slice(0, 8), word = $t("ชื่อ");
      top = `<div class="wz-item"><div class="wz-dev on">${thumb(typeOf(item), item.variant)}<span>${esc(defOfType(typeOf(item)).name)}</span></div>
        ${tags.map((t, i) => `<label>${esc(tags.length > 1 ? `${word} ${i + 1}` : word)}<input class="ds-input" data-name="${i}" data-fk="n${i}" maxlength="60" value="${esc(t.name)}"></label>`).join("")}
        ${modes.length ? `<label>${esc($t("การทำงาน"))}<select class="ds-select" data-mode data-fk="mode">${modes.map(([m, text]) => `<option value="${esc(m)}"${m === item.mode ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>` : ""}
        <div class="wz-btns"><button class="ds-btn" type="button" data-detail>${esc($t("ตั้งค่าละเอียด"))}</button><button class="ds-btn ghost" type="button" data-off="${esc(item.uid)}">${esc($t("เอาออก"))}</button></div></div>`;
    }
    const words = W.q.trim().toLowerCase(), all = devicesFor(p), now = item ? typeOf(item) : "";
    const hit = all.filter((t) => t !== now && (!words || `${shortOf(t)} ${defOfType(t).name} ${t}`.toLowerCase().includes(words))), groups = [...new Set(hit.map((t) => defOfType(t).group))];
    const body = `${all.length > 8 ? `<input class="ds-input" type="search" data-find data-fk="find" value="${esc(W.q)}" placeholder="${esc($t("ค้นหาอุปกรณ์"))}" aria-label="${esc($t("ค้นหาอุปกรณ์"))}">` : ""}<div class="wz-devs">${groups.map((g) => `<h3>${esc(g)}</h3>${hit.filter((t) => defOfType(t).group === g)
      .map((t) => `<button type="button" class="wz-dev" data-dev="${esc(t)}" title="${esc(defOfType(t).name)}">${thumb(t)}<span>${esc(shortOf(t))}</span></button>`).join("")}`).join("") || $t`<p class="ds-empty">ไม่มีอุปกรณ์ที่ใช้ขานี้ได้</p>`}</div>`;
    const same = W.lastPin === p.key && W.lastItem === item?.uid, open = same && !!$("wz-pin").querySelector(".wz-change")?.open, pos = $("wz-pin").querySelector("[data-find]")?.selectionStart, typing = document.activeElement?.dataset?.fk === "find";
    if (put("wz-pin", `${head}${top}${item ? `<details class="wz-change"><summary>${esc($t("เปลี่ยนอุปกรณ์"))}</summary>${body}</details>` : body}`)) {
      const f = $("wz-pin").querySelector("[data-find]");
      if (open) $("wz-pin").querySelector(".wz-change").open = true;
      if (f && typing) { f.focus(); f.setSelectionRange(pos ?? f.value.length, pos ?? f.value.length); }
    }
    W.lastPin = p.key; W.lastItem = item?.uid;
  }
  function choose(key) { W.pin = key; W.q = ""; drawPins(); }
  const drop = (uid) => B.edit(() => B.remove(uid));
  /** one device in the wiring diagram, with everything that can be set */
  function detail(uid) { B.select(uid); location.hash = "#builder"; }
  $("wz-board").addEventListener("click", (e) => {
    const k = e.target.closest("[data-pin]")?.dataset.pin;
    if (!k) return;
    choose(k);
    if (innerWidth < 900) $("wz-pin").scrollIntoView({ block: "start" });
  });
  $("wz-board").addEventListener("keydown", (e) => { const k = e.target.closest("g[data-pin]")?.dataset.pin; if (k && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(k); } });
  $("wz-used").addEventListener("click", (e) => {
    const off = e.target.closest("[data-off]"), use = e.target.closest("[data-use]");
    if (off) drop(off.dataset.off); else if (use) { if (use.dataset.use) choose(use.dataset.use); else detail(use.dataset.uid); }
  });
  $("wz-pin").addEventListener("click", (e) => {
    const p = points().find((x) => x.key === W.pin), dev = e.target.closest("[data-dev]")?.dataset.dev, off = e.target.closest("[data-off]");
    if (!p) return;
    if (off) { drop(off.dataset.off); return; }
    if (e.target.closest("[data-detail]")) { detail(p.uids[0]); return; }
    if (!dev) return;
    W.q = "";
    if (board()) { PinTable.assign(p.h, dev, window.Shell?.machine?.cmd_enabled ? "remote" : ""); return; }
    const old = p.uids[0], r = B.edit(() => { if (old) B.remove(old); return B.add(dev, { to: p.key }); });
    if (r?.why) DS.toast($t("ขาที่เลือกใช้ไม่ได้: ") + r.why, "error", 6000);
  });
  $("wz-pin").addEventListener("input", (e) => { if ("find" in e.target.dataset) { W.q = e.target.value; drawPins(); } });
  $("wz-pin").addEventListener("change", (e) => {
    const x = e.target, item = B.itemOf(points().find((p) => p.key === W.pin)?.uids[0]);
    if (!item) return;
    if ("name" in x.dataset) { if (x.value.trim()) B.edit(() => { item.tags[x.dataset.name].name = x.value.trim(); }); else x.value = item.tags[x.dataset.name].name; }
    if ("mode" in x.dataset) B.edit(() => { item.mode = x.value; });
  });
  // configuration
  function drawConf() {
    const m = window.Shell?.machine, x = window.Board.byId(board() ? st.boardId : st.plcId);
    const pick = (id, text, cur, list) => `<label>${esc(text)}<select class="ds-select" data-ms="${id}" data-fk="${id}">${[...new Set([...list, cur])].sort((a, b) => a - b).map((v) => `<option value="${v}"${v === cur ? " selected" : ""}>${+(v / 1000).toFixed(1)} s</option>`).join("")}</select></label>`;
    put("wz-conf-body", (board() ? pick("bd-read", $t("อ่านค่าทุก"), st.readMs, [500, 1000, 2000, 5000, 10000, 30000, 60000]) + pick("bd-send", $t("ส่งค่าทุก"), st.sendMs, [5000, 10000, 30000, 60000, 300000])
      : `<div class="wz-line"><span>${esc($t("โปรโตคอล"))}</span><b>${x?.protocol === "slmp" ? "SLMP" : "Modbus"}</b></div>${B.curPlc().noTags ? `<p class="ds-hint">${esc(B.curPlc().noTags)}</p>` : ""}`)
      + (board() && !B.curBoard().flash ? "" : `<label class="bd-inline"><input type="checkbox" data-allow data-fk="allow"${m?.cmd_enabled ? " checked" : ""}${m && B.canEng() ? "" : " disabled"}> ${esc($t("อนุญาตให้ควบคุมจากเว็บ"))}</label>`));
  }
  $("wz-conf").addEventListener("submit", (e) => e.preventDefault());
  $("wz-conf").addEventListener("change", async (e) => {
    const x = e.target;
    if (x.dataset.ms) { const f = $(x.dataset.ms); f.value = x.value; f.dispatchEvent(new Event("change", { bubbles: true })); drawConf(); return; }
    if (!("allow" in x.dataset)) return;
    const m = window.Shell.machine, want = x.checked;
    x.checked = !want;
    if (want && m.protocol !== "direct" && !(await DS.confirm({ title: $t`${$t("เปิด")}การควบคุมบอร์ด ${m.machine_id} จากเว็บ?`,
      body: $t("ต้องมีสวิตช์ Local/Remote ที่ตู้ และโปรแกรม Ladder ที่ตรวจพื้นที่คำสั่ง (D1000–D1049, M1000–M1002, M1100–M1131) แล้ว"), okText: $t("เปิดการควบคุม") }))) return;
    const { error } = await window.Project.sb.rpc("set_machine_control", { p_machine_id: m.machine_id, p_enabled: want });
    if (error) { DS.toast($t("เปลี่ยนไม่สำเร็จ: ") + error.message, "error", 7000); return; }
    m.cmd_enabled = want;
    x.checked = want;
    // before the board is installed: the outputs nobody gave a function yet follow the web
    if (want && board() && B.installed === null) B.edit(() => { for (const p of st.parts) if (p.mode === "off" && PARTS[p.type].modes?.some(([k]) => k === "remote")) p.mode = "remote"; });
    if ($("mf-cmd")) $("mf-cmd").checked = want;
    delete W.drawn["wz-conf-body"]; draw();
  });

  // ---------------- step: install ----------------
  let named = false, gwNamed = false;
  $("qi-name").addEventListener("input", () => { named = true; });
  $("wz-gw-id").addEventListener("input", () => { gwNamed = true; });
  function drawInstall() {
    const plc = !board(), usb = B.unitKind() === "iot" && !!B.curBoard().flash, login = !window.Project?.id ? $t("เข้าสู่ระบบก่อน") : !B.canEng() ? $t("เฉพาะ Engineer ขึ้นไป") : "";
    $("qi").hidden = !usb; $("wz-gw").hidden = !plc; $("wz-code").hidden = plc || usb;
    put("wz-pic", window.Board.pictureOf(plc ? st.plcId : st.boardId));
    if (!B.busy) {
      const why = login || (!window.AiotFlasher?.supported() ? $t("ต่อ USB ได้ใน Chrome หรือ Edge บนคอมพิวเตอร์") : "");
      for (const id of ["qi-go", "bd-install-btn", "bd-setonly-btn", "bd-monitor-btn"]) $(id).disabled = !!why;
      $("qi-why").hidden = !why; $("qi-why").textContent = why;
      const own = st.devices[0];                              // one project = one board: an installed one keeps its name
      $("qi-name").readOnly = !!own;
      if (own) $("qi-name").value = own.gateway_id; else if (!named && document.activeElement !== $("qi-name")) $("qi-name").value = B.nextDeviceId();
    }
    if (plc) {
      const own = W.gw, why = login || (!machineId() ? $t("ยังไม่ได้เลือกรุ่น") : "");
      $("wz-gw-id").readOnly = !!own;
      if (own) $("wz-gw-id").value = own.gateway_id; else if (!gwNamed && document.activeElement !== $("wz-gw-id")) $("wz-gw-id").value = B.nextDeviceId("gw");
      $("wz-gw-go").textContent = own ? $t("หมุนคีย์") : $t("สร้างคีย์");
      $("wz-gw-go").disabled = !!why; $("wz-gw-why").hidden = !why; $("wz-gw-why").textContent = why;
    }
    drawState();
  }
  function drawState() {
    const s = W.state, d = st.devices[0], on = !!s.seen && Date.now() - s.seen < STALE_S * 1000, up = !!W.done.online || on;
    const list = !board() ? [[$t("คีย์ของ Gateway"), !!W.gw], [$t("Gateway ออนไลน์"), on], [$t("ค่าจาก PLC"), on && !!Object.keys(s.values).length]]
      : [[$t("เฟิร์มแวร์"), !!(W.done.firmware || d?.fw_version)], [$t("ค่าตั้งของบอร์ด"), !!(W.done.settings || d?.key_set_at)], ["Wi-Fi", up], [$t("ออนไลน์"), up]];
    put("wz-checks", list.map(([text, ok]) => `<li class="${ok ? "ok" : ""}"><i aria-hidden="true">${ok ? "✓" : ""}</i><span>${esc(text)}</span><span class="ds-sr">${ok ? "✓" : "–"}</span></li>`).join(""));
    const tags = new Map(B.items().flatMap((p) => p.tags || []).map((t) => [t.key, t]));
    put("wz-values", !on ? "" : Object.entries(s.values).filter(([k]) => tags.has(k)).slice(0, 8).map(([k, v]) => {
      const t = tags.get(k), text = t.type === "bool" ? (Number(v) ? "ON" : "OFF") : `${typeof v === "number" ? +v.toFixed(2) : v} ${t.unit || ""}`;
      return `<div><dt>${esc(t.name)}</dt><dd>${esc(text)}</dd></div>`;
    }).join(""));
  }
  /** what the cloud has heard from the board, while the last step is seen */
  async function poll() {
    clearTimeout(W.timer);
    const at = () => showing() && W.step === "install" && !document.hidden;
    if (!at()) return;
    const sb = window.Project?.sb, project = window.Project?.id, mid = machineId();
    if (sb && project && mid) {
      const [g, t] = await Promise.all([sb.from("gateways").select("gateway_id, kind, last_seen_at").eq("project_id", project).order("gateway_id"),
        sb.from("telemetry").select("tag_values, received_at").eq("machine_id", mid).order("received_at", { ascending: false }).limit(1).maybeSingle()]);
      if (project !== window.Project?.id || !at()) return;
      const kind = board() ? "direct" : "gateway", all = (g.data || []).filter((x) => (x.kind || "gateway") === kind);
      if (kind === "gateway") W.gw = all[0] || W.gw;
      W.state = { seen: Math.max(0, ...all.map((x) => Date.parse(x.last_seen_at) || 0)), values: t.data?.tag_values || {} };
      drawInstall();
    }
    clearTimeout(W.timer);
    W.timer = setTimeout(poll, POLL_MS);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  $("qi").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (B.busy) return;
    W.done = {};
    $("qi-go").disabled = true;
    await B.quickInstall({ name: $("qi-name").value, ssid: $("qi-ssid").value.trim(), pass: $("qi-pass").value }, (k) => { W.done[k] = true; drawState(); });
    named = false;
    gates(); draw(); poll();
  });
  $("wz-gw").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("wz-gw-id").value.trim().toLowerCase(), own = W.gw, go = $("wz-gw-go");
    if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id)) { DS.toast($t("ใช้ a-z 0-9 - _ ยาว 3–32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข"), "error", 6000); return; }
    if (own && !(await DS.confirm({ title: $t`หมุนคีย์ของ ${id}?`, body: $t("คีย์เดิมใช้ไม่ได้ทันที"), okText: $t("หมุนคีย์"), danger: true }))) return;
    go.disabled = true;
    const { data, error } = await window.Project.sb.rpc("create_gateway_key", { p_gateway_id: id, p_machine_id: machineId(), p_label: null });
    go.disabled = false;
    if (error) { DS.toast($t("สร้างคีย์ไม่สำเร็จ: ") + error.message, "error", 8000); return; }
    W.gw = own || { gateway_id: id };
    const box = $("wz-gw-key");
    box.hidden = false;
    box.innerHTML = $t`<h3>คีย์ (แสดงครั้งเดียว)</h3><div class="ds-input-unit"><input class="ds-input ds-key-input" readonly aria-label="คีย์"><button class="ds-btn" type="button">คัดลอก</button></div><p class="ds-hint">Serial Monitor 115200: <code>set gwid ${esc(id)}</code> · <code>set key …</code></p>`;
    const f = box.querySelector("input");
    f.value = String(data || "");                                 // value property, never in HTML
    box.querySelector("button").addEventListener("click", async () => { try { await navigator.clipboard.writeText(f.value); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch (err) { f.select(); } });
    drawInstall();
  });
  /** a key or a password does not stay on a page that was left */
  function forget() { $("wz-gw-key").hidden = true; $("wz-gw-key").textContent = ""; if (!B.busy) $("qi-pass").value = ""; }
  $("wz-code-go").addEventListener("click", once(() => finish("#code")));
  $("bd-go-install").addEventListener("click", () => go("install"));

  // ---------------- views ----------------
  function gates() {
    let moved = false;
    const m = window.Shell?.machine, plc = m && m.protocol !== "direct";
    for (const b of document.querySelectorAll("[data-bd-kind]")) b.hidden = !!m && (b.dataset.bdKind === "plc") !== plc;       // the project has its board: another model, not another kind
    for (const a of document.querySelectorAll("[data-need-setup]")) { const off = !st.setup || (a.hasAttribute("data-board-only") && !board()); if (a.hidden !== off) { a.hidden = off; moved = true; } }
    $("io-tab-pins").hidden = !board() || st.kind === "plc";
    if (moved) window.dispatchEvent(new Event("shell:nav"));
  }
  B.onChange(() => { gates(); if (tab.dataset.view === "pins" && !tab.hidden && !board()) location.replace("#io"); draw(); });
  for (const b of document.querySelectorAll("[data-bd-kind]")) b.addEventListener("click", () => { gates(); draw(); });
  const fresh = () => setTimeout(() => {
    const flag = sessionStorage.getItem(FLAG);
    if (flag && window.Project?.id) { if (flag !== window.Project.id) end(); else if (showing()) cover(true); }
    gates(); draw(); poll();
  }, 0);
  window.addEventListener("plc:context", fresh);
  window.addEventListener("plc:empty", fresh);
  window.addEventListener("plc:logout", () => { end(); forget(); Object.assign(W, { step: "board", pin: null, picked: false, done: {}, gw: null, state: {} }); });
  window.addEventListener("shell:page", (e) => {
    const key = e.detail.key;
    if (key !== "setup") {
      if (tab.dataset.view === "setup" && W.picked && !st.kind) keepBoard();            // a board was chosen, then the page was left by the menu
      W.picked = false;
      forget();
      if (W.full) end();
    }
    if (!VIEWS.includes(key)) return;
    if (key !== "setup" && !st.setup) { e.stopImmediatePropagation(); W.step = "board"; location.replace("#setup"); return; }
    if (key !== "setup" && st.kind) { st.kind = null; B.pickUnit(st.mode === "plc" ? st.plcId : st.boardId); }       // a kind was looked at but nothing taken
    if (key === "pins" && !board()) { e.stopImmediatePropagation(); location.replace("#io"); return; }
    tab.dataset.view = key;
    for (const [id, k] of [["io-tab-pins", "pins"], ["io-tab-table", "io"], ["io-tab-draw", "builder"], ["io-tab-code", "code"]]) $(id).setAttribute("aria-current", String(k === key));
    if (key === "setup") { if (W.step !== "board" && !ready()) W.step = "board"; fresh(); }
  }, true);
  // the menu of the diagram closes after a choice, a click elsewhere or Esc
  const more = $("bd-more");
  more.addEventListener("click", (e) => { if (e.target.closest("button")) more.open = false; });
  document.addEventListener("pointerdown", (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
  more.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { e.stopPropagation(); more.open = false; more.querySelector("summary").focus(); } });
  gates();
  window.Setup = { steps, begin, go, get step() { return W.step; }, get full() { return W.full; } };
})();
