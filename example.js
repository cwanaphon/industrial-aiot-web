/* Content of an example project (start page, hub.js): an industrial plant with one machine on a PLC and one on an ESP32 board.
 * Machines, tags, wiring diagrams, dashboard and one rule; the history is made by the database (fill_example_data) and is always marked SIM.
 * The two drawings were made with the designer itself; their names are data for the dictionary.
 *   window.Example = { counts, create(sb, projectId) }
 */
(() => {
  "use strict";
  const DRAW = {
    board: {"boardId":"esp32-devkit-v1","parts":[{"uid":"p2","type":"button","variant":"tact4","x":588,"y":100,"mode":null,"wires":{"1":"R10","3":"R13"},"tags":[{"key":"pb_start","name":"ปุ่มเริ่มสายพาน","type":"bool"}],"unit":"0.1mm"},{"uid":"p3","type":"ir_obs","variant":"std","x":-455,"y":100,"mode":null,"wires":{"VCC":"R14","GND":"L13","OUT":"L9"},"tags":[{"key":"part_seen","name":"ชิ้นงานผ่านจุดตรวจ","type":"bool"}],"unit":"0.1mm"},{"uid":"p4","type":"ds18b20","variant":"probe","x":588,"y":434,"mode":null,"wires":{"แดง VDD":"R14","ดำ GND":"R13","เหลือง DQ":"R9"},"tags":[{"key":"bearing_temp_c","name":"อุณหภูมิตลับลูกปืน","unit":"°C","type":"float","decimals":2}],"unit":"0.1mm"},{"uid":"p5","type":"vibration","variant":"std","x":-455,"y":512,"mode":null,"wires":{"VCC":"R14","GND":"L13","DO":"L3"},"tags":[{"key":"vibration","name":"การสั่นผิดปกติ","type":"bool"}],"unit":"0.1mm"},{"uid":"p6","type":"relay","variant":"high","x":588,"y":871,"mode":"remote","wires":{"VCC":"L14","GND":"R13","IN":"R0"},"tags":[{"key":"belt_motor","name":"มอเตอร์สายพาน","type":"bool"}],"unit":"0.1mm"},{"uid":"p7","type":"buzzer","variant":"low","x":-455,"y":924,"mode":"remote","wires":{"VCC":"R14","I/O":"L8","GND":"L13"},"tags":[{"key":"horn","name":"เสียงเตือน","type":"bool"}],"unit":"0.1mm"}],"readMs":2000,"blinkMs":1000,"sendMs":10000},
    plc: {"plcDesign":{"model":"fx5u-32mr-es","ext24":false,"addons":[],"jumpers":{"PE":"@PE","L":"@L","N":"@N","24V":"@+24V","0V":"@0V","S/S":"@+24V","COM0":"@0V","COM1":"@0V"},"devices":[{"uid":"d1","key":"pb","variant":"start","x":626,"y":-647,"wires":{"13":"X0","14":"@0V"},"tags":[{"key":"pb_start","name":"ปุ่ม START","type":"bool","io":"input"}]},{"uid":"d2","key":"pb","variant":"stop","x":1053,"y":-647,"wires":{"11":"X1","12":"@0V"},"tags":[{"key":"pb_stop_ok","name":"ปุ่ม STOP (ปกติ = 1)","type":"bool","io":"input"}]},{"uid":"d3","key":"estop","variant":"std","x":1480,"y":-647,"wires":{"21":"X2","22":"@0V"},"tags":[{"key":"estop_ok","name":"E-Stop (ปกติ = 1)","type":"bool","io":"input"}]},{"uid":"d4","key":"prox","variant":"npn","x":1907,"y":-831,"wires":{"ดำ":"X3","น้ำตาล":"@+24V","น้ำเงิน":"@0V"},"tags":[{"key":"slide_top","name":"สไลด์อยู่ตำแหน่งบน","type":"bool","io":"input"}]},{"uid":"d5","key":"photo","variant":"npn","x":2326,"y":-831,"wires":{"ดำ":"X4","น้ำตาล":"@+24V","น้ำเงิน":"@0V"},"tags":[{"key":"part_ready","name":"มีแผ่นเหล็กพร้อมปั๊ม","type":"bool","io":"input"}]},{"uid":"d6","key":"my2","variant":"std","x":237,"y":1391,"wires":{"13":"Y0","14":"@+24V"},"tags":[{"key":"motor_run","name":"มอเตอร์ปั๊มทำงาน","type":"bool","io":"output"}]},{"uid":"d7","key":"tower","variant":"std","x":664,"y":1391,"wires":{"แดง":"Y1","เหลือง":"Y2","เขียว":"Y3","ม่วง":"Y4","COM":"@+24V"},"tags":[{"key":"lamp_red","name":"ไฟแดง","type":"bool","io":"output"},{"key":"lamp_yellow","name":"ไฟเหลือง","type":"bool","io":"output"},{"key":"lamp_green","name":"ไฟเขียว","type":"bool","io":"output"},{"key":"tower_buzzer","name":"บัซเซอร์","type":"bool","io":"output"}]}]},"customPlc":null},
  };
  const NAMES = { press: "เครื่องปั๊มขึ้นรูป 1", conveyor: "สายพานลำเลียง 1", press_draw: "ตู้ควบคุมเครื่องปั๊ม", conveyor_draw: "บอร์ดสายพานลำเลียง",
    oil: "อุณหภูมิน้ำมันไฮดรอลิก", pressure: "แรงดันไฮดรอลิก", good: "ชิ้นดี", ng: "ชิ้นเสีย", cycle: "รอบเวลา", status: "สถานะเครื่อง", code: "รหัส Alarm",
    amp: "กระแสมอเตอร์", watt: "กำลังไฟฟ้า", temp: "อุณหภูมิมอเตอร์", dash: "แดชบอร์ดสายการผลิต", rule: "น้ำมันไฮดรอลิกร้อนเกิน", hot: "น้ำมันไฮดรอลิกร้อน ตรวจระบบหล่อเย็น" };
  window.I18n?.data([DRAW, NAMES]);
  const PLC_IO = [["pb_start","X0",0],["pb_stop_ok","X1",0],["estop_ok","X2",0],["slide_top","X3",0],["part_ready","X4",0],["motor_run","Y0",1],["lamp_red","Y1",1],["lamp_yellow","Y2",1],["lamp_green","Y3",1],["tower_buzzer","Y4",1]];      // key, address, output

  const named = (list) => Object.fromEntries(list.flatMap((x) => x.tags || []).map((t) => [t.key, t.name]));
  function pressTags() {
    const name = named(DRAW.plc.plcDesign.devices), bits = PLC_IO.map(([tag_key, device, out]) => ({ tag_key, device, name_th: name[tag_key], io_type: out ? "output" : "input", data_type: "bool", display: "lamp" }));
    const word = (tag_key, device, name_th, o = {}) => ({ tag_key, device, name_th, io_type: "register", data_type: "uint16", display: "number", ...o });
    return [...bits,
      word("status", "D0", NAMES.status, { role: "status", display: "hidden" }), word("good_count", "D1", NAMES.good, { role: "good_count" }), word("ng_count", "D2", NAMES.ng, { role: "ng_count" }),
      word("cycle_time", "D3", NAMES.cycle, { role: "cycle_time_ms", unit: "ms", display: "chart", min_value: 0, max_value: 8000 }), word("alarm_code", "D4", NAMES.code, { role: "alarm_code", display: "hidden" }),
      word("motor_current", "D5", NAMES.amp, { role: "motor_current_a", unit: "A", scale: 0.01, decimals: 2, display: "gauge", min_value: 0, max_value: 10, alarm_high: 8 }),
      word("motor_power", "D6", NAMES.watt, { role: "power_watt", unit: "W", min_value: 0, max_value: 5000 }),
      word("motor_temp", "D7", NAMES.temp, { role: "motor_temp_c", unit: "°C", scale: 0.1, decimals: 1, display: "gauge", min_value: 0, max_value: 100, alarm_high: 70 }),
      word("oil_temp", "D200", NAMES.oil, { unit: "°C", scale: 0.1, decimals: 1, display: "gauge", min_value: 0, max_value: 100, alarm_high: 65 }),
      word("oil_pressure", "D201", NAMES.pressure, { unit: "bar", scale: 0.1, decimals: 1, display: "chart", min_value: 0, max_value: 200 }),
    ];
  }
  const boardTags = () => DRAW.board.parts.flatMap((p) => p.tags.map((t) => ({ tag_key: t.key, device: null, name_th: t.name, io_type: ["relay", "buzzer"].includes(p.type) ? "output" : t.type === "bool" ? "input" : "analog",
    data_type: t.type === "bool" ? "bool" : "float32", display: t.type === "bool" ? "lamp" : "gauge", ...(t.type === "bool" ? {} : { unit: t.unit || "", decimals: 1, min_value: 0, max_value: 100, alarm_high: 65 }) })));
  /** every row with the same columns, as an insert of several rows needs it */
  const row = (machine_id) => (t, i) => ({ machine_id, scale: 1, unit: "", decimals: 0, min_value: null, max_value: null, alarm_low: null, alarm_high: null, role: null, enabled: true, sort_order: i + 1, ...t });

  function dashboard(press, conveyor) {
    const L = window.DashLayout, id = () => Math.random().toString(36).slice(2, 10), name = named(DRAW.board.parts);
    const w = (o) => ({ id: id(), page: "p2", machine: conveyor, ...o }), tag = (key, view, place) => w({ ...place, type: "tag", tag: key, view, title: name[key] });
    return {
      layout: { cols: 12, pages: [{ id: "p1", name: NAMES.press }, { id: "p2", name: NAMES.conveyor }], refresh_sec: 10, rotate_sec: 0 },
      widgets: L.normalize([...L.instantiateTemplate(L.BUILTIN_TEMPLATES[0], press, pressTags()),
        w({ x: 0, y: 0, w: 3, h: 2, type: "status", title: NAMES.status }), tag("belt_motor", "lamp", { x: 3, y: 0, w: 3, h: 2 }), tag("part_seen", "lamp", { x: 6, y: 0, w: 3, h: 2 }), tag("vibration", "lamp", { x: 9, y: 0, w: 3, h: 2 }),
        tag("bearing_temp_c", "gauge", { x: 0, y: 2, w: 4, h: 3 }), tag("bearing_temp_c", "chart", { x: 4, y: 2, w: 8, h: 3 }),
      ], "p1"),
    };
  }

  async function create(sb, project) {
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(3)), (x) => x.toString(16).padStart(2, "0")).join("");      // machine IDs are unique on the platform
    const press = "press_" + hex, conveyor = "conveyor_" + hex, must = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
    const place = { project_id: project, site: "plant1", area: "stamping", line: "line1", ideal_cycle_time_ms: 4000, cycle_limit_ms: 6000, current_limit_a: 8, temp_limit_c: 70, normal_current_a: 5.6, normal_temp_c: 47 };
    await must(sb.from("machines").insert([
      { machine_id: press, machine_name: NAMES.press, plc_model: "FX5U-32MR/ES", protocol: "slmp", ...place },
      { machine_id: conveyor, machine_name: NAMES.conveyor, plc_model: "ESP32", protocol: "direct", ...place }]));
    await must(sb.from("plc_tags").insert([...pressTags().map(row(press)), ...boardTags().map(row(conveyor))]));
    const draw = (name, kind, model, design, machine) => must(sb.rpc("save_device_design", { p_project: project, p_id: null, p_name: name, p_kind: kind, p_model_id: model, p_design: design, p_machine_id: machine }));
    await draw(NAMES.press_draw, "plc", DRAW.plc.plcDesign.model, DRAW.plc, press);
    await draw(NAMES.conveyor_draw, "board", DRAW.board.boardId, DRAW.board, conveyor);
    await must(sb.from("dashboards").insert({ name: NAMES.dash, project_id: project, visibility: "project", sort_order: 0, ...dashboard(press, conveyor) }));
    await must(sb.rpc("save_workflow", { p_project: project, p_id: null, p_name: NAMES.rule, p_enabled: true, p_cooldown_sec: 900, p_conditions: [],
      p_trigger: { kind: "tag_threshold", machine_id: press, tag_key: "oil_temp", op: ">", value: 65, hysteresis: 2, hold_sec: 10 },
      p_actions: [{ kind: "alarm", machine_id: press, severity: "WARNING", message: NAMES.hot }] }));
    await must(sb.rpc("fill_example_data", { p_project: project }));
  }
  window.Example = { create, dashboard, counts: { machines: 2, tags: pressTags().length + boardTags().length, drawings: 2, dashboards: 1, alarms: 4, rules: 1, hours: 4 } };
})();
