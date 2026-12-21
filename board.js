/* One project = one board (user decision 20 Dec). The board is the project's only row of `machines`: protocol "direct" for a
 * microcontroller, a PLC protocol otherwise; plc_model = the name of the model in the hardware catalogue.
 *   Board.catalog(kind)          [{ id, name, group }] of "iot" | "plc" | "mcu", for a list
 *   Board.find(name)             the model with this name: { id, name, kind } or null
 *   Board.picture(name)          the real picture of a model as <svg>, or "" (pictureOf: by id)
 *   Board.make(sb, project, id, title)   the row of a new project -> machine_id; throws
 *   Board.keep(id)               the model chosen on the page #setup is written down (the row is made when there is none)
 *   Board.kind / .prod           "direct" | "plc"; true when tags carry production roles (counters, cycle time …)
 * Elements with data-only="direct" | "plc" | "prod" are shown only for such a project.
 */
window.Board = (() => {
  "use strict";
  const HR = window.HwRules, HS = window.HwScene, PLC = window.HW_PLC, HW = window.HW_CATALOG;
  const PROD = ["good_count", "ng_count", "cycle_time_ms", "motor_current_a", "power_watt", "motor_temp_c"];
  const S = { prod: false, roles: "" };
  const kindOf = (b) => (HW.chips?.[b.chip]?.fw ? "iot" : "mcu");
  const plcName = (m) => `${m.brand} ${m.name}`;
  /** the name without the pin count in brackets, the same in every language; the models of the ESP32 list need their brackets (V2, V3) */
  const short = (b) => (b.model ? b.name : b.name.replace(/\s*\(.*$/, ""));
  const boards = () => [...HR.boards(), ...HR.models()];
  const catalog = (kind) => (kind === "plc" ? PLC.models.map((m) => ({ id: m.id, name: plcName(m), group: `${m.brand} · ${m.series}` }))
    : boards().filter((b) => kindOf(b) === kind).map((b) => ({ id: b.id, name: short(b), group: b.maker || $t("อื่น ๆ") })));
  function byId(id) {
    const m = PLC.byId.get(id);
    if (m) return { id, name: m.custom ? m.name : plcName(m), kind: "plc", protocol: ["ready", "slmp"].includes(m.link) ? "slmp" : "modbus" };
    const b = HR.board(id)?.def;
    return b ? { id, name: short(b), kind: kindOf(b), protocol: "direct" } : null;
  }
  function find(name) {
    const n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    const m = PLC.models.find((x) => plcName(x).toLowerCase() === n || x.name.toLowerCase() === n), b = !m && boards().find((x) => short(x).toLowerCase() === n || x.name.toLowerCase() === n);
    return m || b ? byId((m || b).id) : null;
  }
  // the gradients of all pictures, first in the page: a picture that is hidden must not take them away from the others
  if (window.HwArt) document.body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${window.HwArt.defs()}</svg>`);
  const picture = (name) => pictureOf((find(name) || (/^esp32\b/i.test(name || "") ? byId(HW.board.id) : null))?.id);
  function pictureOf(id) {
    const x = id && byId(id), pic = window.HwArt?.symbols?.pic;
    if (!x || !pic) return "";
    let w, h, svg, pad = 40;
    if (x.kind === "plc") ({ w, h, svg } = pic.plc(PLC.byId.get(x.id)));
    else { const u = HS.boardUnit(HR.board(x.id).def); w = u.size[0] * 10; h = u.size[1] * 10; svg = pic.board(u); if (["dinbox", "uno"].includes(u.art)) pad = 90; }
    const turn = h > w * 1.2;                                            // a tall board lies down in the wide picture
    return turn ? `<svg class="hb-board" viewBox="${-pad} ${-pad} ${h + 2 * pad} ${w + 2 * pad}" aria-hidden="true"><g transform="translate(0 ${w}) rotate(-90)">${svg}</g></svg>`
      : `<svg class="hb-board" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}" aria-hidden="true">${svg}</svg>`;
  }

  // ---------------- the row of the project ----------------
  async function make(sb, project, id, title) {
    const x = byId(id), machine_id = "board_" + Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(16).padStart(2, "0")).join("");
    if (!x) throw new Error($t("ยังไม่ได้เลือกรุ่น"));
    const { error } = await sb.from("machines").insert({ machine_id, machine_name: String(title || x.name).slice(0, 80), plc_model: x.name.slice(0, 80), protocol: x.protocol, project_id: project });
    if (error) throw new Error(error.message);
    return machine_id;
  }
  const machine = () => window.Shell?.machine || null;
  const engineer = () => ["engineer", "admin"].includes(window.Project?.role);
  async function keep(id) {
    const sb = window.Project?.sb, project = window.Project?.id, x = byId(id), m = machine();
    if (!sb || !project || !x || !engineer()) return null;
    if (!m) {
      const made = await make(sb, project, id, window.Project.name);
      window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: { select: made } }));
      return made;
    }
    const name = x.name.slice(0, 80);
    if (m.plc_model !== name && (x.protocol === "direct") === (m.protocol === "direct")) {
      const { data } = await sb.from("machines").update({ plc_model: name }).eq("machine_id", m.machine_id).select("machine_id");
      if (data?.length) { m.plc_model = name; window.dispatchEvent(new Event("board:changed")); }
    }
    return m.machine_id;
  }

  // ---------------- what the menus and pages show ----------------
  const kind = () => (machine() ? (machine().protocol === "direct" ? "direct" : "plc") : window.Builder?.st.mode === "plc" ? "plc" : "direct");
  function gates() {
    const on = { direct: kind() === "direct", plc: kind() === "plc", prod: S.prod };
    let moved = false;
    for (const e of document.querySelectorAll("[data-only]")) {
      const off = !on[e.dataset.only];
      if (e.hidden !== off) { e.hidden = off; moved = true; }
    }
    document.getElementById("app-view").dataset.board = kind();
    const many = (window.Shell?.machines.length || 0) > 1;                  // only projects from before this rule
    document.getElementById("f-machine").closest("label").hidden = !many;
    if (moved) window.dispatchEvent(new Event("shell:nav"));
  }
  /** a project opened for the first time in this browser: the designer starts with its board and what was saved for it */
  async function start() {
    const B = window.Builder, m = machine(), x = m && find(m.plc_model);
    if (!B || !m || B.st.setup || B.st.parts.length || B.st.plcDesign?.devices?.length) return;
    if (x) B.pickUnit(x.id);
    else if (m.protocol === "direct" ? B.st.mode !== "board" : B.st.mode !== "plc") B.pickUnit(m.protocol === "direct" ? HW.board.id : PLC.models[0].id);
    B.finishSetup();
    await B.openSaved();
  }
  window.addEventListener("plc:tags", (e) => { S.prod = (e.detail || []).some((t) => t.enabled !== false && PROD.includes(t.role)); gates(); });
  window.addEventListener("plc:context", () => { setTimeout(() => { gates(); start().catch((e) => console.warn("[board]", e)); }, 0); });
  window.addEventListener("plc:empty", () => { S.prod = false; setTimeout(gates, 0); });
  window.addEventListener("plc:logout", () => { S.prod = false; });

  return { DEFAULT: HW.board.id, catalog, find, byId, picture, pictureOf, make, keep, gates, get kind() { return kind(); }, get prod() { return S.prod; }, get model() { return machine()?.plc_model || ""; } };
})();
