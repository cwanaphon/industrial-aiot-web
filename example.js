/* Content of an example project (start page, hub.js): one ESP32 board on a conveyor of an industrial plant.
 * Board, tags, wiring diagram, dashboard and one rule; the history is made by the database (fill_example_data) and is always marked SIM.
 * The drawing was made with the designer itself; its names are data for the dictionary.
 *   window.Example = { BOARD, counts, create(sb, projectId) }
 */
(() => {
  "use strict";
  const DRAW = {
    board: {"boardId":"esp32-devkit-v1","parts":[{"uid":"p2","type":"button","variant":"tact4","x":588,"y":100,"mode":null,"wires":{"1":"R10","3":"R13"},"tags":[{"key":"pb_start","name":"ปุ่มเริ่มสายพาน","type":"bool"}],"unit":"0.1mm"},{"uid":"p3","type":"ir_obs","variant":"std","x":-455,"y":100,"mode":null,"wires":{"VCC":"R14","GND":"L13","OUT":"L9"},"tags":[{"key":"part_seen","name":"ชิ้นงานผ่านจุดตรวจ","type":"bool"}],"unit":"0.1mm"},{"uid":"p4","type":"ds18b20","variant":"probe","x":588,"y":434,"mode":null,"wires":{"แดง VDD":"R14","ดำ GND":"R13","เหลือง DQ":"R9"},"tags":[{"key":"bearing_temp_c","name":"อุณหภูมิตลับลูกปืน","unit":"°C","type":"float","decimals":2}],"unit":"0.1mm"},{"uid":"p5","type":"vibration","variant":"std","x":-455,"y":512,"mode":null,"wires":{"VCC":"R14","GND":"L13","DO":"L3"},"tags":[{"key":"vibration","name":"การสั่นผิดปกติ","type":"bool"}],"unit":"0.1mm"},{"uid":"p6","type":"relay","variant":"high","x":588,"y":871,"mode":"remote","wires":{"VCC":"L14","GND":"R13","IN":"R0"},"tags":[{"key":"belt_motor","name":"มอเตอร์สายพาน","type":"bool"}],"unit":"0.1mm"},{"uid":"p7","type":"buzzer","variant":"low","x":-455,"y":924,"mode":"remote","wires":{"VCC":"R14","I/O":"L8","GND":"L13"},"tags":[{"key":"horn","name":"เสียงเตือน","type":"bool"}],"unit":"0.1mm"}],"readMs":2000,"blinkMs":1000,"sendMs":10000},
  };
  const NAMES = { board: "สายพานลำเลียง 1", draw: "บอร์ดสายพานลำเลียง", dash: "แดชบอร์ด", rule: "ตลับลูกปืนร้อนเกิน", hot: "ตลับลูกปืนร้อนเกินเกณฑ์" };
  window.I18n?.data([DRAW, NAMES]);
  const named = (list) => Object.fromEntries(list.flatMap((x) => x.tags || []).map((t) => [t.key, t.name]));
  const boardTags = () => DRAW.board.parts.flatMap((p) => p.tags.map((t) => ({ tag_key: t.key, device: null, name_th: t.name, io_type: ["relay", "buzzer"].includes(p.type) ? "output" : t.type === "bool" ? "input" : "analog",
    data_type: t.type === "bool" ? "bool" : "float32", display: t.type === "bool" ? "lamp" : "gauge", ...(t.type === "bool" ? {} : { unit: t.unit || "", decimals: 1, min_value: 0, max_value: 100, alarm_high: 65 }) })));
  /** every row with the same columns, as an insert of several rows needs it */
  const row = (machine_id) => (t, i) => ({ machine_id, scale: 1, unit: "", decimals: 0, min_value: null, max_value: null, alarm_low: null, alarm_high: null, role: null, enabled: true, sort_order: i + 1, ...t });

  function dashboard(machine) {
    const name = named(DRAW.board.parts), w = (key, x, y, w, h, o) => ({ id: Math.random().toString(36).slice(2, 10), page: "p1", machine, tag: key, title: name[key], x, y, w, h, ...o });
    const tag = (key, view, ...at) => w(key, ...at, { type: "tag", view }), sw = (key, ...at) => w(key, ...at, { type: "switch" });
    return {
      layout: { cols: 12, pages: [{ id: "p1", name: NAMES.board }], refresh_sec: 10, rotate_sec: 0 },
      widgets: window.DashLayout.normalize([sw("belt_motor", 0, 0, 3, 2), sw("horn", 3, 0, 3, 2), tag("part_seen", "lamp", 6, 0, 3, 2), tag("vibration", "lamp", 9, 0, 3, 2),
        tag("bearing_temp_c", "gauge", 0, 2, 4, 3), tag("bearing_temp_c", "chart", 4, 2, 8, 3)], "p1"),
    };
  }

  async function create(sb, project) {
    const must = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
    const machine = await window.Board.make(sb, project, DRAW.board.boardId, NAMES.board);
    await must(sb.from("plc_tags").insert(boardTags().map(row(machine))));
    await must(sb.rpc("save_device_design", { p_project: project, p_id: null, p_name: NAMES.draw, p_kind: "board", p_model_id: DRAW.board.boardId, p_design: DRAW.board, p_machine_id: machine }));
    await must(sb.from("dashboards").insert({ name: NAMES.dash, project_id: project, visibility: "project", sort_order: 0, ...dashboard(machine) }));
    await must(sb.rpc("save_workflow", { p_project: project, p_id: null, p_name: NAMES.rule, p_enabled: true, p_cooldown_sec: 900, p_conditions: [],
      p_trigger: { kind: "tag_threshold", machine_id: machine, tag_key: "bearing_temp_c", op: ">", value: 65, hysteresis: 2, hold_sec: 10 },
      p_actions: [{ kind: "alarm", machine_id: machine, severity: "WARNING", message: NAMES.hot }] }));
    await must(sb.rpc("fill_example_data", { p_project: project }));
  }
  window.Example = { BOARD: DRAW.board.boardId, create, dashboard, counts: { tags: boardTags().length, drawings: 1, dashboards: 1, alarms: 3, rules: 1, hours: 4 } };
})();
