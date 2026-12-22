/* Inputs and outputs of every board and PLC of the project in one list, to put many of them on a dashboard at once (dash.js).
 *   DashIo.pick({ sb, projectId, machines, have, named, share }) -> Promise of { name, shared, widgets } or null
 *   DashIo.rowsOf(machines, tags, devices)       the list itself, no page needed (dash_layout_test.mjs)
 * A value comes from the machine's tags, or from the saved design of a board whose tags were not made yet.
 * An output becomes a switch. Only outputs set to "remote" in the saved design can be switched (AGENTS.md rule 1b): an engineer who takes
 * an output as a switch sets it to "remote" with that, in the saved design and in the drawing on the page. An output of a PLC is a
 * switch only when its tag may be written (command area).
 */
window.DashIo = (() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const OUT = new Set(["led_builtin", "led", "relay", "buzzer"]);      // same parts as control_audit / set_node_output
  const VIEWS = [
    ["number", $t("ตัวเลขใหญ่")],
    ["spark", $t("ตัวเลข + กราฟจิ๋ว")],
    ["gauge", $t("เกจครึ่งวง")],
    ["ring", $t("เกจวงแหวน")],
    ["dial", $t("หน้าปัดเข็ม 270°")],
    ["bar", $t("แถบแนวนอน")],
    ["vbar", $t("แท่งระดับแนวดิ่ง")],
    ["tank", $t("ถังระดับ")],
    ["thermo", $t("เทอร์โมมิเตอร์")],
    ["lamp", $t("หลอดไฟสถานะ")],
    ["badge", $t("ป้ายสถานะข้อความ")],
    ["chart", $t("กราฟเส้น")],
    ["area_chart", $t("กราฟพื้นที่")],
    ["bar_chart", $t("กราฟแท่ง")],
  ];
  const SIZE = {
    number: [3, 2], spark: [4, 2], gauge: [3, 3], ring: [3, 3], dial: [3, 3],
    bar: [4, 2], vbar: [3, 3], tank: [3, 3], thermo: [3, 3],
    lamp: [2, 2], badge: [3, 2], chart: [6, 3], area_chart: [6, 3], bar_chart: [6, 3],
    switch: [3, 2], setpoint: [4, 2],
  };

  /** [{ machine, name, boards: [device], rows: [{ key, name, unit, bool, side: "in" | "out", addr, remote: device id | "", view }] }] */
  function rowsOf(machines, tags, devices, eng = false) {
    return machines.map((m) => {
      const boards = devices.filter((d) => d.machine_id === m.machine_id), rows = new Map(), parts = new Map();
      for (const d of boards) for (const p of d.node_config?.parts || []) {
        const keys = p.keys || (p.tags || []).map((t) => t.key), own = p.view?.tags || p.tags || [];
        keys.forEach((key, i) => { if (key) parts.set(key, { p, d, first: i === 0, tag: own.find((t) => t.key === key) || own[i] || {} }); });
      }
      const add = (key, r) => {
        const x = parts.get(key), out = !!x && x.first && OUT.has(x.p.type), ready = out && x.p.mode === "remote";
        const defaultView = r.sp ? "setpoint" : (ready || r.plc || (out && eng) ? "switch" : r.view);
        rows.set(key, { key, ...r, side: out || r.plc || r.sp ? "out" : r.side, remote: ready ? x.d.gateway_id : "", can: out || !!r.plc, set: out && !ready, view: defaultView });
      };
      for (const t of tags) if (t.machine_id === m.machine_id && t.enabled !== false) {
        const bool = t.data_type === "bool", view = bool ? "lamp" : t.display && t.display !== "hidden" ? t.display : "number";
        const plcBool = bool && !!t.writable && m.protocol !== "direct";
        const plcSp = !bool && !!t.writable && m.protocol !== "direct";
        add(t.tag_key, { name: t.name_th || t.tag_key, unit: t.unit || "", bool, side: t.io_type === "output" ? "out" : "in", addr: t.device || "", view, plc: plcBool, sp: plcSp });
      }
      for (const [key, x] of parts) if (!rows.has(key)) { const bool = x.tag.type === "bool" || (x.first && OUT.has(x.p.type)); add(key, { name: x.tag.name || key, unit: x.tag.unit || "", bool, side: "in", addr: "", view: bool ? "lamp" : "number" }); }
      return { machine: m.machine_id, name: m.machine_name || "", model: m.plc_model || "", boards, rows: [...rows.values()].sort((a, b) => (a.side > b.side) - (a.side < b.side)) };
    });
  }
  /** the widget of a row; the name and unit go along, so that it shows before the tag exists */
  function widgetOf(machine, r, view) {
    const [w, h] = SIZE[view] || [3, 2];
    if (view === "switch") return { type: "switch", machine, ...(r.remote ? { device: r.remote } : {}), tag: r.key, title: r.name, w, h };
    if (view === "setpoint") return { type: "setpoint", machine, tag: r.key, title: r.name, w, h, ...(r.unit ? { unit: r.unit } : {}) };
    return { type: "tag", machine, tag: r.key, view, title: r.name, w, h, ...(r.unit ? { unit: r.unit } : {}), ...(r.bool ? { bool: true } : {}) };
  }

  const mayEng = () => ["engineer", "admin"].includes(window.Project?.role);
  /** the chosen outputs are set to "remote" in the saved design of their board and in the drawing on the page */
  async function makeRemote(sb, groups, chosen) {
    for (const g of groups) {
      const keys = g.rows.filter((r) => r.set && chosen.has(`${g.machine}\n${r.key}`)).map((r) => r.key);
      if (!keys.length) continue;
      window.Builder?.edit(() => { for (const p of window.Builder.st.parts) if ((p.tags || []).some((t) => keys.includes(t.key)) && window.Builder.PARTS[p.type]?.modes?.some(([m]) => m === "remote")) p.mode = "remote"; });
      for (const d of g.boards) {
        if (!d.gateway_id || !d.node_config) continue;
        const cfg = structuredClone(d.node_config), mine = cfg.parts.filter((p) => OUT.has(p.type) && p.mode !== "remote" && (p.keys || []).some((k) => keys.includes(k)));
        if (!mine.length) continue;
        for (const p of mine) p.mode = "remote";
        const { error } = await sb.rpc("set_node_config", { p_device_id: d.gateway_id, p_config: cfg });
        if (error) { DS.toast($t("ตั้งขาไม่สำเร็จ: ") + error.message, "error", 7000); return false; }
      }
    }
    return true;
  }
  async function read(sb, projectId, machines) {
    const ids = machines.map((m) => m.machine_id);
    if (!ids.length) return [];
    const [t, g] = await Promise.all([
      sb.from("plc_tags").select("*").in("machine_id", ids).order("sort_order").order("id"),
      sb.from("gateways").select("gateway_id, machine_id, label, kind, node_config, last_seen_at").eq("project_id", projectId).order("gateway_id"),
    ]);
    if (t.error) throw t.error;
    const boards = g.error ? [] : g.data || [], B = window.Builder, m = machines[0];
    // not installed yet: the pins of the drawing on the page, so that the dashboard can be made first
    if (machines.length === 1 && m.protocol === "direct" && B?.st.mode === "board" && B.st.parts.length && !boards.some((d) => d.node_config)) boards.push({ gateway_id: "", machine_id: m.machine_id, kind: "direct", node_config: B.curBoard().toNodeConfig(B.st.parts, B.st) });
    return rowsOf(machines, t.data || [], boards, mayEng());
  }

  /** have = widgets of the dashboard (what is on it already is marked); named = ask for a name (new dashboard); share = may be shared */
  async function pick({ sb, projectId, machines, have = [], named = "", share = false }) {
    let groups;
    try { groups = await read(sb, projectId, machines); } catch (e) { DS.toast($t("อ่านรายการ I/O ไม่ได้: ") + (e.message || e), "error", 6000); return null; }
    const on = new Map(), id = (m, k) => `${m}\n${k}`, there = new Set(have.filter((w) => w.tag).map((w) => id(w.machine, w.tag)));
    const all = new Map(groups.flatMap((g) => g.rows.map((r) => [id(g.machine, r.key), { g, r }])));
    const d = document.createElement("dialog"), q = (s) => d.querySelector(s);
    let side = "all";
    d.className = "ds-dialog dio";
    d.setAttribute("aria-label", $t("เลือก I/O"));
    d.innerHTML = $t`<h2>${named ? $t("แดชบอร์ดใหม่") : $t("เลือก I/O")}</h2><div class="ds-dialog-body">
      ${named ? $t`<div class="dio-name"><label>ชื่อ <input class="ds-input" id="dio-name" maxlength="60" value="${esc(named)}"></label>${share ? $t`<label class="ds-check"><input type="checkbox" id="dio-share" checked> แชร์ทั้งโปรเจกต์</label>` : ""}</div>` : ""}
      <div class="ex-pick"><div class="ex-bar"><input class="ds-input" id="dio-q" type="search" aria-label="ค้นหา I/O">
        <div class="bd-zoom" role="group" aria-label="ชนิดที่แสดง"><button class="ds-btn sm ghost" type="button" data-side="all" aria-pressed="true">ทั้งหมด</button><button class="ds-btn sm ghost" type="button" data-side="in" aria-pressed="false">Input</button><button class="ds-btn sm ghost" type="button" data-side="out" aria-pressed="false">Output</button></div></div>
        <div class="dio-list"></div></div></div>
      <div class="ds-dialog-foot"><span class="ds-hint" role="status"></span><button class="ds-btn" type="button" data-no>ยกเลิก</button><button class="ds-btn primary" type="button" data-ok>${named ? $t("สร้าง") : $t("เพิ่ม")}</button></div>`;
    const shown = () => { const words = q("#dio-q").value.trim().toLowerCase().split(/\s+/).filter(Boolean); return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => (side === "all" || r.side === side) && words.every((w) => `${g.machine} ${g.name} ${r.name} ${r.key} ${r.addr}`.toLowerCase().includes(w))) })); };
    function state() {
      for (const b of d.querySelectorAll("[data-side]")) b.setAttribute("aria-pressed", String(b.dataset.side === side));
      for (const c of d.querySelectorAll("[data-all]")) { const boxes = [...c.closest("section").querySelectorAll("[data-io-key]")], n = boxes.filter((x) => x.checked).length; c.checked = !!n && n === boxes.length; c.indeterminate = !!n && n < boxes.length; }
      q('[role="status"]').textContent = $t`เลือก ${on.size}`;
      q("[data-ok]").disabled = !named && !on.size;
    }
    function draw() {
      const list = shown().filter((g) => g.rows.length);
      q(".dio-list").innerHTML = list.map((g) => `<section><h3><label><input type="checkbox" data-all="${esc(g.machine)}"> ${esc(g.name || g.machine)}</label><span>${esc(g.model)}</span><em>${esc(g.boards.map((b) => (b.kind === "direct" ? "ESP32" : "PLC")).filter((x, i, a) => a.indexOf(x) === i).join(" · "))}</em></h3>${g.rows.map((r) => {
        const k = id(g.machine, r.key), view = on.get(k) || r.view;
        const opts = [
          ...(r.remote || r.plc || (r.can && mayEng()) ? [["switch", $t("สวิตช์ควบคุม")]] : []),
          ...(r.sp ? [["setpoint", $t("ตั้งค่า Setpoint")]] : []),
          ...VIEWS.filter(([v]) => !r.bool || ["lamp", "badge", "chart", "number"].includes(v)),
        ];
        return $t`<div class="dio-row"><label><input type="checkbox" data-io-key="${esc(k)}"${on.has(k) ? " checked" : ""}><b class="${r.side}">${r.side === "in" ? "I" : "O"}</b><span>${esc(r.name)}</span></label><code>${esc(r.addr || r.key)}</code><em>${there.has(k) ? $t("มีแล้ว") : esc(r.unit)}</em><select class="ds-select" data-view="${esc(k)}" aria-label="แบบของ ${esc(r.name)}">${opts.map(([v, t]) => `<option value="${v}"${v === view ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
      }).join("")}</section>`).join("") || `<div class="ds-empty">${groups.some((g) => g.rows.length) ? $t("ไม่พบ") : $t("ยังไม่มี I/O ในโปรเจกต์")}</div>`;
      state();
    }
    const choose = (k, yes) => { if (yes) on.set(k, on.get(k) || all.get(k).r.view); else on.delete(k); };
    document.body.appendChild(d);
    draw();
    d.addEventListener("input", (e) => { if (e.target.id === "dio-q") draw(); });
    d.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.ioKey) choose(t.dataset.ioKey, t.checked);
      else if (t.dataset.all) for (const x of t.closest("section").querySelectorAll("[data-io-key]")) { x.checked = t.checked; choose(x.dataset.ioKey, t.checked); }
      else if (t.dataset.view) { on.set(t.dataset.view, t.value); t.closest(".dio-row").querySelector("[data-io-key]").checked = true; }
      state();
    });
    d.showModal();
    q(named ? "#dio-name" : "#dio-q").focus();
    return new Promise((resolve) => {
      let saving = false;
      const done = async (ok) => {
        if (saving) return;
        const name = named ? q("#dio-name").value.trim() : "";
        if (ok && named && !name) { q("#dio-name").focus(); return; }
        if (ok) {
          saving = true;
          const okBtn = q("[data-ok]"), noBtn = q("[data-no]");
          okBtn.disabled = noBtn.disabled = true;
          let ready = false;
          try { ready = await makeRemote(sb, groups, new Set([...on].filter(([, v]) => v === "switch").map(([k]) => k))); }
          catch (err) { DS.toast($t("ตั้งขาไม่สำเร็จ: ") + (err?.message || err), "error", 7000); }
          finally { saving = false; okBtn.disabled = !named && !on.size; noBtn.disabled = false; }
          if (!ready) return;
        }
        const out = ok ? { name, shared: !!q("#dio-share")?.checked, widgets: [...all].filter(([k]) => on.has(k)).map(([k, { g, r }]) => widgetOf(g.machine, r, on.get(k))) } : null;
        d.close(); d.remove();
        resolve(out);
      };
      d.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.side) { side = b.dataset.side; draw(); } else if ("ok" in b.dataset) done(true); else if ("no" in b.dataset) done(false);
      });
      d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])")) { e.preventDefault(); if (e.target.id === "dio-name") done(true); } });
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
    });
  }
  return { pick, rowsOf, widgetOf, SIZE };
})();
