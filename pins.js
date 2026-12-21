/* Page #pins: every GPIO of the board in one table, with what its chip can do there (datasheet, HwRules caps) and the function
 * it has now. A function can only be chosen where the pin can do it, and only from what the firmware drives.
 * Same design, undo, checks and saving as the diagram and the I/O table: window.Builder. Live values: iotable.js.
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("pn-view")) return;
  const { st, PARTS } = B, HW = window.HW_CATALOG, HR = window.HwRules, view = $("pn-view"), tab = $("tab-builder"), { esc } = DS;
  const shown = () => tab.dataset.view === "pins" && !tab.hidden && st.mode === "board";
  const option = (v, text, on, off) => `<option value="${esc(v)}"${on ? " selected" : ""}${off ? " disabled" : ""}>${esc(text)}</option>`;

  // ---------------- functions: one class per kind of signal, with generic raw GPIO as clean defaults ----------------
  const CLASS = [["di", "Digital input", "gpio_in"], ["do", "Digital output", "gpio_out"], ["ai", "Analog input", "gpio_adc"], ["data", $t("เซนเซอร์ดิจิทัล"), "dht22"], ["i2c", "I²C", "bme280"], ["spi", "SPI", "max6675"], ["uart", "UART", "pzem"]];
  const CAP_OF = { di: ["DI"], do: ["DO"], ai: ["ADC1", "ADC2"], data: ["DI", "DO"], i2c: ["I2C"], spi: ["SPI"], uart: ["UART"] };
  const signals = (type) => { const d = PARTS[type]; return d.variants[d.defaultVariant].pins.filter((p) => p.type === "signal"); };
  function classOf(type) {
    const kinds = signals(type).map((p) => p.kind), has = (...k) => kinds.some((x) => k.includes(x));
    if (PARTS[type].modes) return "do";
    return has("analog") ? "ai" : has("sda", "scl") ? "i2c" : has("sck", "mosi", "miso", "cs") ? "spi" : has("urx", "utx") ? "uart" : kinds.every((k) => k === "in" || k === "inAny" || k === "pulse") ? "di" : "data";
  }
  const known = Object.keys(PARTS).filter((t) => { const fw = HW.fwOf ? HW.fwOf(t) : t; return fw === "multi" || HR.FW_TYPES.has(fw); });
  /** GPIO of a shared line (I2C, SPI): the one in use, else the default of the board */
  function busGpio(U, kind) {
    for (const p of st.parts) { const pin = B.pinsOf(p).find((x) => x.kind === kind), h = pin && U.HEADER.get(p.wires?.[pin.name]); if (h) return h.gpio; }
    return { ...(U.spi || {}), ...(U.i2c || {}) }[kind];
  }
  /** the pin of a part of this type that can go to h; null = none of them */
  function landing(U, type, h) {
    if (type === "led_builtin") return h.gpio === U.ledGpio ? "" : null;
    const probe = { type, variant: PARTS[type].defaultVariant, wires: {} }, sig = signals(type), fits = (p) => U.connectVerdict(probe, p, h).ok;
    const bus = sig.find((p) => U.shared(p.kind) && p.kind !== undefined && busGpio(U, p.kind) === h.gpio && fits(p));
    if (bus) return bus.name;
    const cls = classOf(type);
    if (cls === "i2c") return null;
    return sig.find((p) => !U.shared(p.kind) && (cls !== "ai" || p.kind === "analog") && fits(p))?.name ?? null;
  }
  const typesFor = (U, h) => (h.reserved ? [] : known.filter((t) => landing(U, t, h) !== null));

  // ---------------- table ----------------
  const CAP_TEXT = { I2C: "I²C" };
  const DUTY = { di: "Digital input", do: "Digital output", ai: "Analog input", data: $t("เซนเซอร์ดิจิทัล"), i2c: "I²C", spi: "SPI", uart: "UART" };
  function usersOf(h) {
    const out = [];
    for (const p of st.parts) {
      if (p.type === "led_builtin" && h.gpio === B.curBoard().ledGpio) { out.push({ p, pin: null }); continue; }
      for (const pin of B.pinsOf(p)) if (pin.type === "signal" && p.wires?.[pin.name] === h.key) out.push({ p, pin });
    }
    return out;
  }
  const typeOptions = (types, cur) => (HW.groups || []).filter((g) => types.some((t) => PARTS[t].group === g)).map((g) => `<optgroup label="${esc(g)}">${types.filter((t) => PARTS[t].group === g).map((t) => option(t, PARTS[t].short || PARTS[t].name, t === cur)).join("")}</optgroup>`).join("");
  function row(U, h, marks) {
    const users = usersOf(h), types = typesFor(U, h), first = users[0], shared = !!first?.pin && U.shared(first.pin.kind), cls = first ? classOf(first.p.type) : "";
    const used = new Set(cls ? CAP_OF[cls] : []);
    const caps = h.caps.map((c) => `<span class="pn-cap${c.on ? "" : " off"}${used.has(c.id) && c.on ? " now" : ""}"${c.why ? ` title="${esc(c.why)}"` : ""}>${CAP_TEXT[c.id] || c.id}</span>`).join("");
    const note = [h.strap, h.usb && "USB", h.console && "UART0", h.input_only && $t("รับเข้าอย่างเดียว"), h.unsure && $t("ตรวจกับบอร์ดจริง")].filter(Boolean);
    const mark = users.map((u) => marks.get(u.p.uid)).find(Boolean);
    const name = h.gpio === Number(String(h.label).replace(/\D/g, "")) ? `<b>${esc(h.label)}</b>` : `<b>${esc(h.label)}</b> <span>IO${h.gpio}</span>`;
    const head = `<td class="pn-pin">${name}${note.length ? `<i title="${esc(note.join(" · "))}" role="img" aria-label="${esc(note.join(" · "))}">!</i>` : ""}</td><td class="pn-caps">${caps}</td>`;
    if (h.reserved) return `<tr class="locked" title="${esc(h.reserved)}">${head}<td colspan="5">${esc(h.reserved)}</td></tr>`;
    const classes = CLASS.filter(([k]) => types.some((t) => classOf(t) === k));
    const label = esc(h.label);
    const fn = $t`<select data-pn="fn" aria-label="หน้าที่ของ ${label}" data-fk="${h.key}|fn">${option("", "—", !cls)}${classes.map(([k, text]) => option(k, text, k === cls)).join("")}${cls && !classes.some(([k]) => k === cls) ? option(cls, DUTY[cls], true) : ""}</select>`;
    if (!first) return `<tr data-key="${esc(h.key)}">${head}<td>${fn}</td><td></td><td></td><td></td><td></td></tr>`;
    const { p, pin } = first, i = Math.max(0, (p.tags || []).findIndex((_, n) => B.signalPins(p, n).some((x) => x.name === pin?.name))), t = p.tags?.[i];
    const lead = !pin || signals(p.type)[0]?.name === pin.name || PARTS[p.type].multi;         // the other pins of a part only say whose they are
    const device = shared ? `<span class="pn-shared" title="${esc(users.map((u) => PARTS[u.p.type].name).join(" · "))}">${esc(users.map((u) => PARTS[u.p.type].short || PARTS[u.p.type].name).join(" · "))}</span>`
      : lead ? $t`<select data-pn="type" aria-label="อุปกรณ์ที่ ${label}" data-fk="${h.key}|type">${typeOptions([...new Set([p.type, ...types.filter((x) => classOf(x) === cls)])], p.type)}</select>` : `<span class="pn-shared">${esc(PARTS[p.type].short || PARTS[p.type].name)}</span>`;
    const tag = t && !shared && lead ? $t`<input data-pn="name" data-i="${i}" value="${esc(t.name)}" aria-label="ชื่อของ ${label}" data-fk="${h.key}|name">` : "";
    const isOut = !!PARTS[p.type].modes && t?.type === "bool";
    const testBtns = isOut && !shared && lead ? `<span class="pn-test" role="group" aria-label="${esc($t`ทดสอบ ${label}`)}"><button type="button" class="ds-btn sm ghost" data-pn-test="1" data-key="${esc(t.key)}" title="${esc($t("ทดสอบเปิดขา"))}">ON</button><button type="button" class="ds-btn sm ghost" data-pn-test="0" data-key="${esc(t.key)}" title="${esc($t("ทดสอบปิดขา"))}">OFF</button></span>` : "";
    const live = t && !shared && lead ? `<span class="pn-live-wrap"><span class="io-live none" data-live="${esc(p.uid)}|${i}" data-side="${PARTS[p.type].modes ? "out" : "in"}">-</span>${testBtns}</span>` : "";
    return `<tr data-key="${esc(h.key)}" data-uid="${esc(p.uid)}" class="used${st.selected === p.uid ? " sel" : ""}${mark ? " " + mark.level : ""}"${mark ? ` title="${esc(mark.text)}"` : ""}>${head}
      <td>${fn}</td><td>${device}${shared || !lead ? `<em>${esc(pin.name)}</em>` : ""}</td><td>${tag}</td><td>${live}</td>
      <td class="io-del">${$t`<button class="ds-btn sm ghost" type="button" data-pn-free aria-label="ล้างหน้าที่ของ ${label}" title="ล้าง">✕</button>`}</td></tr>`;
  }
  let drawn = "", only = "all";
  function render() {
    if (!shown()) return;
    const U = B.curBoard(), marks = new Map();
    for (const x of B.problems()) if (x.uid && (!marks.has(x.uid) || x.level === "error")) marks.set(x.uid, x);
    const all = [...U.HEADER.values()].filter((h) => h.kind === "gpio" && h.gpio != null && h.caps), seen = new Set();
    const list = all.filter((h) => !seen.has(h.gpio) && seen.add(h.gpio)).sort((a, b) => a.gpio - b.gpio).filter((h) => only === "all" || (only === "used") === !!usersOf(h).length && (only === "used" || !h.reserved));
    const html = $t`<table class="io-table pn-table"><thead><tr><th class="pn-pin">ขา</th><th class="pn-caps">ความสามารถของขา</th><th>หน้าที่</th><th>อุปกรณ์</th><th>ชื่อ</th><th class="pn-live">ค่าสด</th><th class="io-del"></th></tr></thead><tbody>${list.map((h) => row(U, h, marks)).join("")}</tbody></table>`;
    if (html !== drawn) {
      const fk = view.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
      view.innerHTML = drawn = html;
      if (fk) view.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
    }
    const ds = U.chip.ds, link = $("pn-ds");
    link.hidden = !ds;
    if (ds) { link.href = ds.url; link.textContent = ds.title.replace(/^Espressif /, "").replace(" Series", ""); }
    for (const b of document.querySelectorAll("[data-pn-only]")) b.setAttribute("aria-pressed", String(b.dataset.pnOnly === only));
    window.IoTable?.paintLive();
  }

  // ---------------- editing ----------------
  const keyOf = (el) => el.closest("[data-key]")?.dataset.key;
  /** the pin gets a part of this type; what was there before goes, its name stays */
  function assign(h, type, mode) {
    const U = B.curBoard(), was = usersOf(h), shared = was[0]?.pin && U.shared(was[0].pin.kind), pin = landing(U, type, h);
    if (pin === null) return;
    const old = !shared && was[0]?.p, name = old && old.tags?.length === 1 && old.tags[0].name !== PARTS[old.type].variants[old.variant]?.tags?.[0]?.name ? old.tags[0].name : "";
    const r = B.edit(() => { if (old) B.remove(old.uid); const x = B.add(type, pin ? { to: h.key, pin, name } : {}); if (mode && x?.item && PARTS[type].modes?.some(([m]) => m === mode)) x.item.mode = mode; return x; });
    if (r?.why) DS.toast($t("ขาที่เลือกใช้ไม่ได้: ") + r.why, "error", 6000);
  }
  view.addEventListener("change", (e) => {
    const el = e.target, what = el.dataset.pn, U = B.curBoard(), h = U.HEADER.get(keyOf(el));
    if (!what || !h) return;
    const users = usersOf(h);
    if (what === "name") { const p = users[0]?.p; if (p && el.value.trim()) B.edit(() => { p.tags[el.dataset.i].name = el.value.trim(); }); drawn = ""; render(); return; }
    if (what === "type") { assign(h, el.value); return; }
    if (!el.value) { free(h); return; }
    const types = typesFor(U, h).filter((t) => classOf(t) === el.value), usual = CLASS.find(([k]) => k === el.value)[2];
    assign(h, h.gpio === U.ledGpio && types.includes("led_builtin") ? "led_builtin" : types.includes(usual) ? usual : types[0]);
  });
  function free(h) {
    const users = usersOf(h), shared = users[0]?.pin && B.curBoard().shared(users[0].pin.kind);
    if (!users.length) return;
    B.edit(() => { for (const u of shared ? users : users.slice(0, 1)) B.remove(u.p.uid); });
  }
  async function testOutput(uid, key, on) {
    const p = B.itemOf(uid);
    if (!p) return;
    const d = st.devices[0], online = d?.last_seen_at && Date.now() - Date.parse(d.last_seen_at) < 30000;
    const savedRemote = d?.node_config?.parts?.some((x) => x.mode === "remote" && (x.keys || []).includes(key));
    if (!window.Sim?.on && online && savedRemote && window.OutCmd && window.Project?.sb) {
      const err = await window.OutCmd.press(window.Project.sb, d.gateway_id, key, on);
      if (err) DS.toast($t("สั่งไม่สำเร็จ: ") + err.message, "error", 6000);
      else DS.toast(`${key}: ${on ? "ON" : "OFF"}`, "ok", 2000);
      return;
    }
    if (p.mode !== "remote") { B.edit(() => { p.mode = "remote"; }); }
    if (window.Sim && !window.Sim.on) window.Sim.start("sim");
    window.Sim?.set?.(key, on);
    window.IoTable?.paintLive();
  }
  view.addEventListener("click", (e) => {
    const tb = e.target.closest("[data-pn-test]");
    if (tb) { const uid = tb.closest("[data-uid]")?.dataset.uid; if (uid) testOutput(uid, tb.dataset.key, tb.dataset.pnTest === "1"); return; }
    const h = B.curBoard().HEADER.get(keyOf(e.target)), uid = e.target.closest("[data-uid]")?.dataset.uid;
    if (h && e.target.closest("[data-pn-free]")) { free(h); return; }
    if (uid && !e.target.closest("select, input, button")) B.select(uid);
  });
  view.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); e.target.blur(); }
  });
  for (const b of document.querySelectorAll("[data-pn-only]")) b.addEventListener("click", () => { only = b.dataset.pnOnly; render(); });

  B.onChange(render);
  window.addEventListener("shell:page", (e) => { if (e.detail.key === "pins") { drawn = ""; render(); } });
  window.PinTable = { render, typesFor, classOf, landing, usersOf, assign, free };     // also for setup.js
})();
