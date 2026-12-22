/* Page #io "Input / Output": the design of builder.js as a table, without drawing a circuit.
 * Same data, same undo, same checks and same saving as the diagram (#builder): window.Builder. A row = one value of a part.
 * Choosing a pin here also wires the supply of that part, because the table does not show those wires.
 * Live values: last telemetry record of the machine the chosen device (or PLC design) sends to; read only.
 */
(() => {
  "use strict";
  const B = window.Builder, $ = (id) => document.getElementById(id);
  if (!B || !$("io-view")) return;
  const { st, PARTS, PLC } = B, HW = window.HW_CATALOG, view = $("io-view"), tab = $("tab-builder");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const POLL_MS = 5000, STALE_S = 60;
  const live = { machine: null, values: {}, at: null, timer: 0 };
  const shown = () => tab.dataset.view === "io" && !tab.hidden, watched = () => ["io", "pins"].includes(tab.dataset.view) && !tab.hidden;      // page #pins shows the same live values
  const option = (v, text, on, off) => `<option value="${esc(v)}"${on ? " selected" : ""}${off ? " disabled" : ""}>${esc(text)}</option>`;
  const board = () => st.mode === "board";
  const defOf = (p) => (board() ? PARTS[p.type] : PLC.devices[p.key]);
  const variantOf = (p) => defOf(p).variants[p.variant] || {};
  const pinLabel = (h) => `${h.label}${h.gpio != null && !h.label.includes(String(h.gpio)) ? ` (IO${h.gpio})` : ""}`;

  /** "in" | "out" | "other": where value i of an item belongs */
  function sideOf(p, i) {
    const d = defOf(p), tags = p.tags || [];
    if (!tags.length) return "other";
    if (board()) return d.modes ? "out" : "in";
    const pin = B.curPlc().tagEnd(B.design(), p, i).pin;
    return tags[i].io === "output" || pin?.k === "ao" || pin?.k === "y" ? "out" : "in";
  }

  // ---------------- pins ----------------
  /** The pins value i may go to: { cur, list: [[key, text, taken]] }; null when the value needs several pins (a bus) or none */
  function choices(p, i) {
    if (board()) {
      const U = B.curBoard(), sig = B.signalPins(p, i);
      if (sig.length !== 1) return null;
      const cur = p.wires?.[sig[0].name] || "", taken = U.owners(st.parts, p.uid);
      return { cur, list: [...U.HEADER.values()].filter((h) => h.key === cur || (h.gpio != null && U.connectVerdict(p, sig[0], h).ok))
        .map((h) => [h.key, pinLabel(h), h.key !== cur && !U.shared(sig[0].kind) && taken.has(h.gpio)]) };
    }
    const L = B.curPlc(), design = B.design(), e = L.tagEnd(design, p, i), pin = e.end || e.pin;
    if (!pin) return null;
    const cur = e.tp?.key || "", taken = L.used(design, p.uid), T = L.terminals(design);
    return { cur, list: [...T.values()].filter((t) => t.key === cur || ((t.kind === e.pin.k || t.addon) && L.connectVerdict(design, p, pin, t.key).ok))
      .map((t) => [t.key, t.addon ? `${PLC.addons[t.addon].name} ${t.idx} · ${t.name}` : t.name, t.key !== cur && taken.has(t.key)]) };
  }
  /** "SDA GPIO21 · SCL GPIO22" for a value that needs several pins */
  function pinText(p) {
    if (board()) {
      const U = B.curBoard(), d = PARTS[p.type];
      const sig = B.pinsOf(p).filter((x) => x.type === "signal");
      if (!sig.length) return d.fixedGpio != null ? $t("บนบอร์ด") : "-";
      return sig.map((x) => { const h = U.HEADER.get(p.wires?.[x.name]); return `${x.name} ${h ? pinLabel(h) : "–"}`; }).join(" · ");
    }
    const T = B.curPlc().terminals(B.design());
    return B.curPlc().pinsOf(p).map((x) => `${x.n} ${T.get(p.wires?.[x.n])?.name || (p.wires?.[x.n] ? p.wires[x.n].replace("@", $t("ราง ")) : "–")}`).join(" · ");
  }
  function pinCell(p, i, first) {
    const c = choices(p, i);
    if (!c) return `<span class="io-pins" title="${esc(pinText(p))}">${first ? esc(pinText(p)) : "〃"}</span>`;
    if (!first && board() && B.signalPins(p, i).length === B.pinsOf(p).filter((x) => x.type === "signal").length) return `<span class="io-pins">〃</span>`;   // two values of one wire (DHT22)
    return $t`<select data-io="pin" data-i="${i}" aria-label="ขาของ ${esc(p.tags[i]?.name || "")}" data-fk="${p.uid}|${i}|pin">${option("", $t("— ไม่ต่อ —"), !c.cur)}${c.list.map(([k, t, off]) => option(k, off ? $t`${t} · ใช้แล้ว` : t, k === c.cur, off)).join("")}</select>`;
  }

  // ---------------- live values ----------------
  function liveText(t, side) {
    const sim = window.Sim?.value?.(t.key);              // a test run is open: the values of that run
    if (sim) return [sim.text, t.type === "bool" ? (sim.v === true || sim.v === 1 ? "on" : "off") : "num"];
    const v = live.values[t.key];
    if (v === undefined || v === null) return ["-", "none"];
    const old = live.at && Date.now() - live.at > STALE_S * 1000 ? " old" : "";
    if (t.type === "bool") { const on = v === true || v === 1; return [on ? "ON" : "OFF", (on ? "on" : "off") + old]; }
    const n = Number(v);
    return [Number.isFinite(n) ? n.toLocaleString(I18n.locale, { maximumFractionDigits: t.decimals ?? 2 }) + (side === "in" && t.unit ? ` ${t.unit}` : "") : String(v), "num" + old];
  }
  function paintLive() {
    for (const el of tab.querySelectorAll("[data-live]")) {
      const [uid, i] = el.dataset.live.split("|"), p = B.itemOf(uid), t = p?.tags?.[i];
      if (!t) continue;
      const [text, cls] = liveText(t, el.dataset.side);
      if (el.textContent !== text) el.textContent = text;
      el.className = "io-live " + cls;
      el.title = cls.endsWith("old") ? $t`ข้อมูลเก่า ${new Date(live.at).toLocaleString(I18n.locale, { hour12: false })}` : "";
    }
  }
  window.addEventListener("plc:sim", () => { if (watched()) paintLive(); });
  async function poll() {
    clearTimeout(live.timer);
    if (!watched() || document.hidden) return;
    const c = window.Project?.sb, mid = B.targetMachine();
    if (mid !== live.machine) Object.assign(live, { machine: mid, values: {}, at: null });
    if (c && mid) {
      const { data } = await c.from("telemetry").select("tag_values, received_at").eq("machine_id", mid).order("received_at", { ascending: false }).limit(1).maybeSingle();
      if (live.machine === mid) Object.assign(live, { values: data?.tag_values || {}, at: data?.received_at ? Date.parse(data.received_at) : null });
    }
    paintLive();
    clearTimeout(live.timer);
    live.timer = setTimeout(poll, POLL_MS);
  }

  // ---------------- tables ----------------
  function row(p, i, side, first, mark) {
    const t = p.tags[i], d = defOf(p), v = variantOf(p), fk = (k) => `${p.uid}|${i}|${k}`;
    const kind = `${d.short || d.name}${Object.keys(d.variants).length > 1 && v.short ? ` · ${v.short}` : ""}`;
    const mode = !board() ? $t`<span class="io-pins">ตามโปรแกรม PLC</span>` : first ? $t`<select data-io="mode" aria-label="การทำงานของ ${esc(t.name)}" data-fk="${fk("mode")}">${(d.modes || []).map(([m, text]) => option(m, text, p.mode === m)).join("")}</select>` : `<span class="io-pins">〃</span>`;
    const unit = t.type === "bool" ? `<span class="io-pins">ON / OFF</span>` : $t`<input data-io="unit" data-i="${i}" value="${esc(t.unit || "")}" aria-label="หน่วยของ ${esc(t.name)}" data-fk="${fk("unit")}">`;
    return $t`<tr data-uid="${esc(p.uid)}" class="${p.uid === st.selected ? "sel" : ""}${first ? "" : " more"}">
      <td class="io-mark">${first && mark ? `<span class="${mark.level}" title="${esc(mark.text)}" role="img" aria-label="${esc(mark.text)}">${mark.level === "error" ? "✕" : "!"}</span>` : ""}</td>
      <td><input data-io="name" data-i="${i}" value="${esc(t.name)}" aria-label="ชื่อ" data-fk="${fk("name")}"></td>
      <td class="io-key"><input class="mono" data-io="key" data-i="${i}" value="${esc(t.key)}" spellcheck="false" aria-label="ชื่อค่าของ ${esc(t.name)}" data-fk="${fk("key")}"></td>
      <td><button type="button" class="io-kind" data-io-pick title="${esc(d.name)}">${esc(kind)}</button></td>
      <td>${pinCell(p, i, first)}</td>
      <td class="io-unit">${side === "out" ? mode : unit}</td>
      <td><span class="io-live none" data-live="${esc(p.uid)}|${i}" data-side="${side}">-</span></td>
      <td class="io-del">${first ? $t`<button class="ds-btn sm ghost" type="button" data-io-del aria-label="ลบ ${esc(t.name)}" title="ลบ">✕</button>` : ""}</td></tr>`;
  }
  const HEAD = { in: [$t("หน่วย"), $t("ค่าสด")], out: [$t("ทำงานแบบ"), $t("สถานะ")] };
  function table(side, title, rows) {
    const head = side === "other" ? $t`<th class="io-mark"></th><th colspan="2">โมดูล</th><th colspan="4">ขา</th><th class="io-del"></th>`
      : $t`<th class="io-mark"></th><th>ชื่อ</th><th class="io-key">ชื่อค่า</th><th>ชนิด</th><th>ขา</th><th class="io-unit">${HEAD[side][0]}</th><th>${HEAD[side][1]}</th><th class="io-del"></th>`;
    return $t`<section class="io-sec" aria-label="${title}"><h3>${title} <span class="ds-hint">${rows.length || ""}</span></h3>
      <table class="io-table ${side}"><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>
      <button class="io-add" type="button" data-io-add="${side}">+ เพิ่ม${side === "other" ? $t("โมดูล") : side === "in" ? " Input" : " Output"}</button></section>`;
  }
  let drawn = "", picking = false;
  function render() {
    if (watched()) sources();
    if (watched() && B.targetMachine() !== live.machine) poll();
    if (!shown()) return;
    const marks = new Map();
    for (const x of B.problems()) if (x.uid && (!marks.has(x.uid) || (x.level === "error" && marks.get(x.uid).level !== "error"))) marks.set(x.uid, x);
    const out = { in: [], out: [], other: [] };
    for (const p of B.items()) {
      if (!defOf(p)) continue;
      const seen = new Set();
      (p.tags || []).forEach((t, i) => { const side = sideOf(p, i); out[side].push(row(p, i, side, !seen.size, marks.get(p.uid))); seen.add(side); });
      if (!p.tags?.length) {
        const d = defOf(p), m = marks.get(p.uid);
        out.other.push($t`<tr data-uid="${esc(p.uid)}" class="${p.uid === st.selected ? "sel" : ""}"><td class="io-mark">${m ? `<span class="${m.level}" title="${esc(m.text)}" role="img" aria-label="${esc(m.text)}">${m.level === "error" ? "✕" : "!"}</span>` : ""}</td>
          <td colspan="2"><button type="button" class="io-kind" data-io-pick>${esc(d.name)}</button></td><td colspan="4"><span class="io-pins" title="${esc(pinText(p))}">${esc(pinText(p))}</span></td>
          <td class="io-del"><button class="ds-btn sm ghost" type="button" data-io-del aria-label="ลบ ${esc(d.name)}" title="ลบ">✕</button></td></tr>`);
      }
    }
    const html = table("in", "Input", out.in) + table("out", "Output", out.out) + table("other", $t("จอและโมดูลสื่อสาร"), out.other);
    if (picking) drawn = html;                     // only the marked row differs and it is marked already: the field under the cursor stays
    else if (html !== drawn) {
      const fk = view.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
      view.innerHTML = drawn = html;
      if (fk) view.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
    }
    $("io-unit").textContent = $("bd-board").textContent;
    $("io-undo").disabled = !st.undo.length;
    paintLive();
  }
  /** "ค่าสดจาก": the same choice as "อุปกรณ์" (board) or "ผูกกับบอร์ด" (PLC) in the panel on the right */
  const srcOf = () => $(board() ? "bd-device" : "bd-design-machine");
  function sources() {
    const from = srcOf(), list = [...from.options].filter((o) => o.value && o.value !== B.NEW);
    const html = list.length ? `<option value="">—</option>` + list.map((o) => option(o.value, o.textContent, o.value === from.value)).join("") : $t`<option value="">ยังไม่มีอุปกรณ์</option>`;
    if ($("io-src").innerHTML !== html) $("io-src").innerHTML = html;
    $("io-src").value = list.some((o) => o.value === from.value) ? from.value : "";
    $("io-src").disabled = !list.length;
    $("io-read").hidden = B.unitKind() !== "iot";
    $("io-read").disabled = !st.devices.some((d) => d.gateway_id === from.value && d.node_config);
  }

  // ---------------- editing ----------------
  const uidOf = (el) => el.closest("[data-uid]")?.dataset.uid;
  view.addEventListener("focusin", (e) => { const uid = uidOf(e.target); if (uid) pick(uid); });
  function pick(uid) {
    if (st.selected === uid) return;
    for (const tr of view.querySelectorAll("tr[data-uid]")) tr.classList.toggle("sel", tr.dataset.uid === uid);
    picking = true;
    try { B.select(uid); } finally { picking = false; }
  }
  view.addEventListener("change", (e) => {
    const el = e.target, what = el.dataset.io, p = B.itemOf(uidOf(el)), i = Number(el.dataset.i || 0);
    if (!what || !p) return;
    if (what === "pin") {
      if (!el.value) {
        B.edit(() => { const pin = board() ? B.signalPins(p, i)[0]?.name : (({ end, pin: x }) => (end || x)?.n)(B.curPlc().tagEnd(B.design(), p, i)); if (pin) delete p.wires[pin]; });
        return;
      }
      const vd = B.edit(() => { const r = B.setSignal(p, i, el.value); if (r.ok) B.wireAll([p]); return r; });
      if (!vd.ok) { DS.toast($t("ต่อไม่ได้: ") + vd.why, "error", 6000); drawn = ""; render(); } else if (vd.warn) DS.toast(vd.warn, "info", 6000);
      return;
    }
    B.edit(() => {
      if (what === "mode") p.mode = el.value;
      if (what === "name") p.tags[i].name = el.value.trim() || p.tags[i].name;
      if (what === "key") p.tags[i].key = el.value.trim().toLowerCase() || p.tags[i].key;
      if (what === "unit") p.tags[i].unit = el.value.trim();
    });
    drawn = ""; render();
  });
  view.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input[data-io]")) { e.preventDefault(); e.target.dispatchEvent(new Event("change", { bubbles: true })); } });
  view.addEventListener("click", (e) => {
    const add = e.target.closest("[data-io-add]"), uid = uidOf(e.target);
    if (add) { addRow(add.dataset.ioAdd); return; }
    if (!uid) return;
    if (e.target.closest("[data-io-del]")) B.remove(uid); else pick(uid);
  });
  $("io-auto").addEventListener("click", () => $("bd-auto").click());
  $("io-undo").addEventListener("click", B.undo);
  $("io-read").addEventListener("click", B.readDevice);
  $("io-src").addEventListener("change", (e) => {
    const from = srcOf();
    from.value = e.target.value;
    from.dispatchEvent(new Event("change", { bubbles: true }));
    render();
  });

  // ---------------- new row ----------------
  async function addRow(side) {
    const all = Object.entries(board() ? PARTS : PLC.devices).filter(([k, d]) => {
      const tags = d.variants[d.defaultVariant || d.def]?.tags || d.tags || [];
      if (side === "other") return !tags.length;
      if (!tags.length) return false;
      return (board() ? !!d.modes : tags[0].io === "output" || (d.variants[d.def].pins || d.pins).some((p) => p.k === "ao")) === (side === "out");
    });
    const dlg = document.createElement("dialog"), title = side === "in" ? $t("เพิ่ม Input") : side === "out" ? $t("เพิ่ม Output") : $t("เพิ่มโมดูล");
    dlg.className = "ds-dialog io-dialog";
    dlg.setAttribute("aria-label", title);
    dlg.innerHTML = $t`<form method="dialog"><div class="ds-panel-head"><h2>${title}</h2></div>
      <div class="ds-panel-body bd-form">
        <label>ค้นหา <input id="ia-q" class="ds-input" type="search" autocomplete="off"></label>
        <label>ชนิด <select id="ia-type" size="8"></select></label>
        <label id="ia-var-l">แบบ <select id="ia-var"></select></label>
        ${side === "other" ? "" : $t`<label>ชื่อ <input id="ia-name" class="ds-input" maxlength="60" autocomplete="off"></label>`}
        <label id="ia-pin-l">ขา <select id="ia-pin"></select></label>
      </div>
      <div class="ds-drawer-foot"><button class="ds-btn" value="cancel" formnovalidate>ยกเลิก</button><button class="ds-btn primary" value="ok" id="ia-ok">เพิ่ม</button></div></form>`;
    document.body.appendChild(dlg);
    const q = (id) => dlg.querySelector("#" + id), names = board() ? HW.groups || [] : PLC.groups;
    let named = false;
    const listTypes = () => {
      const words = q("ia-q").value.trim().toLowerCase().split(/\s+/).filter(Boolean), was = q("ia-type").value;
      const list = all.filter(([k, d]) => { const t = `${k} ${d.name} ${d.short || ""} ${d.group} ${d.desc || ""}`.toLowerCase(); return words.every((w) => t.includes(w)); });
      q("ia-type").innerHTML = names.filter((g) => list.some(([, d]) => d.group === g)).map((g) => `<optgroup label="${esc(g)}">${list.filter(([, d]) => d.group === g).map(([k, d]) => option(k, d.name, k === was)).join("")}</optgroup>`).join("");
      if (q("ia-type").selectedIndex < 0 && q("ia-type").options.length) q("ia-type").selectedIndex = 0;
      typeChanged();
    };
    /** the item as it would be, to ask which pins it may use */
    const trial = () => {
      const type = q("ia-type").value;
      if (!type) return null;
      if (board()) { const p = B.curBoard().newPart(st.parts, type, 0); if (q("ia-var").value) p.variant = q("ia-var").value; return p; }
      const L = B.curPlc(), design = structuredClone(B.design()), p = L.newDevice(design, type, 0, 0, 0);
      if (q("ia-var").value && q("ia-var").value !== p.variant) L.setVariant(design, p, q("ia-var").value);
      return p;
    };
    const pins = () => {
      const p = trial(), c = p?.tags?.length === 0 ? null : p && choices(p, 0);
      q("ia-pin").innerHTML = option("", $t("เลือกให้อัตโนมัติ"), true) + (c?.list || []).map(([k, t, off]) => option(k, off ? $t`${t} · ใช้แล้ว` : t, false, off)).join("");
      q("ia-pin-l").hidden = !c;
      q("ia-ok").disabled = !p;
      if (!named && q("ia-name")) q("ia-name").value = p?.tags?.length === 1 ? p.tags[0].name : p ? defOf(p).short || defOf(p).name : "";
    };
    const typeChanged = () => {
      const d = (board() ? PARTS : PLC.devices)[q("ia-type").value], vs = d ? Object.entries(d.variants) : [];
      q("ia-var").innerHTML = vs.map(([k, v]) => option(k, v.label || k, k === (d.defaultVariant || d.def))).join("");
      if (d && !board()) { const p = B.curPlc().newDevice(structuredClone(B.design()), q("ia-type").value, 0, 0, 0); q("ia-var").value = p.variant; }   // the type this PLC takes
      q("ia-var-l").hidden = vs.length < 2;
      pins();
    };
    q("ia-q").addEventListener("input", listTypes);
    q("ia-type").addEventListener("change", typeChanged);
    q("ia-type").addEventListener("dblclick", () => dlg.close("ok"));
    q("ia-var").addEventListener("change", pins);
    q("ia-name")?.addEventListener("input", () => { named = true; });
    listTypes();
    const ok = await new Promise((done) => { dlg.addEventListener("close", () => done(dlg.returnValue === "ok")); dlg.showModal(); q("ia-q").focus(); });
    const type = q("ia-type").value, o = { variant: q("ia-var").value, name: named ? q("ia-name")?.value.trim() : "", to: q("ia-pin").value };
    dlg.remove();
    if (!ok || !type) return;
    const r = B.add(type, o);
    if (!r) return;
    if (r.why) DS.toast($t("ขาที่เลือกใช้ไม่ได้: ") + r.why, "error", 6000);
    view.querySelector(`tr[data-uid="${CSS.escape(r.item.uid)}"]`)?.scrollIntoView({ block: "nearest" });
  }

  // ---------------- page ----------------
  function follow(key) {
    const on = key === "io" || key === "pins";
    if (["pins", "io", "builder", "code", "setup"].includes(key)) tab.classList.toggle("io", on);
    if (on) { $("io-h").textContent = key === "io" ? "Input / Output" : $t("ตั้งขา"); drawn = ""; render(); poll(); }
  }
  B.onChange(render);
  window.addEventListener("shell:page", (e) => follow(e.detail.key));
  document.addEventListener("visibilitychange", () => { if (watched()) poll(); });
  window.addEventListener("plc:logout", () => Object.assign(live, { machine: null, values: {}, at: null }));
  window.IoTable = { render, live, paintLive };     // for tests
})();
