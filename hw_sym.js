/* Circuit symbols for the diagram (page #builder): the second look of every board, part and 24 V device.
 * Line symbols in the manner of IEC 60617: contacts, coils, lamps, motors, measuring elements; a module is a box with its
 * function inside and the pin names at the edge. Same interface as the pictures of hw_art*.js, so places, wires and checks
 * do not know which look is on:
 *   HwArt.part(type, variant) / HwArt.device(key, variant) / HwArt.board(unit, { lit, B }) answer in the look HwArt.style
 *   HwArt.style = "symbol" | "picture"
 * Pins that are never wired ("nc") have no place on a symbol. Colours come from the theme (--sy-ink, --sy-bg, --sy-acc in styles.css).
 * Load after hw_art_plc.js.
 */
(() => {
  "use strict";
  const H = window.HwArt, CAT = window.HW_CATALOG, PLC = window.HW_PLC;
  if (!H?.part || !CAT) return;
  const { n, esc } = H.prim;
  const INK = "var(--sy-ink,#1f2a37)", BG = "var(--sy-bg,#fff)", ACC = "var(--sy-acc,#0b5cad)";
  const l = (d, c = INK, w = 3) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const f = (d, c = INK) => `<path d="${d}" fill="${c}"/>`;
  const box = (x, y, w, h, r = 0, c = INK) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${BG}" stroke="${c}" stroke-width="3"/>`;
  const o = (x, y, r, c = INK, fill = "none") => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" stroke="${c}" stroke-width="3"/>`;
  const t = (x, y, s, z = 18, a = "middle", c = INK) => `<text x="${n(x)}" y="${n(y)}" font-size="${z}" fill="${c}" text-anchor="${a}" font-weight="600">${esc(s)}</text>`;
  const ray = "M0 0l11 -11M11 -11h-8M11 -11v8";
  const rays = (x, y, flip) => `<g transform="translate(${x} ${y})${flip ? " rotate(180)" : ""}">${l(ray, ACC, 2.4)}<g transform="translate(13 3)">${l(ray, ACC, 2.4)}</g></g>`;

  // ---------------- glyphs, middle at 0,0, inside -46..46 x -34..34 ----------------
  const NO = l("M-46 0H-20M20 0H46M-20 0L17 -17"), NC = l("M-46 0H-20M20 0H46M20 0V-18M-20 0L25 -14");
  const act = { push: "M0 -9V-28M-12 -28H12", turn: "M0 -9V-28M-12 -22V-28H12V-34", key: "M0 -9V-20", foot: "M0 -9V-24M-13 -20L13 -28", hold: "M0 -9V-28M-14 -28H14M-14 -28V-22" };
  const contact = (nc, a, extra = "") => (nc ? NC : NO) + (a ? l(act[a], INK, 2.4) : "") + extra;
  const G = {
    no: () => NO, nc: () => NC,
    push: (nc) => contact(nc, "push"), turn: (nc) => contact(nc, "turn"), foot: (nc) => contact(nc, "foot"),
    key: (nc) => contact(nc, "key", o(0, -26, 6) + l("M0 -20V-12", INK, 2.4)),
    mushroom: () => NC + l("M2 -8V-22", INK, 2.4) + f("M-16 -22A18 14 0 0 1 20 -22Z", "#c62828"),
    limit: (nc) => contact(nc, null, f("M-6 -7L6 -13L3 1Z")),
    door: (nc) => contact(nc, null, l("M0 -9V-18M-10 -18H10V-30H-10Z", INK, 2.4)),
    float: (nc) => contact(nc, null, l("M0 -9V-16", INK, 2.4) + o(0, -24, 8) + l("M-18 -24H-8M8 -24H18", INK, 2.4)),
    press: (nc) => contact(nc, null, l("M0 -9V-18", INK, 2.4) + l("M-13 -18A13 13 0 0 1 13 -18Z")),
    flow: (nc) => contact(nc, null, l("M0 -9V-30L14 -24L0 -18", INK, 2.4)),
    therm: (nc) => (nc === false ? NO : NC) + l("M2 -8V-16M-10 -16H2V-24H14V-16H2", INK, 2.4),
    reed: (nc) => contact(nc, null, `<rect x="-30" y="-27" width="60" height="38" rx="18" fill="none" stroke="${ACC}" stroke-width="2.4"/>`),
    pulse: () => NO + l("M-18 -26H-8V-34H4V-26H18", ACC, 2.4),
    coil: () => l("M-46 0H-20M20 0H46") + box(-20, -15, 40, 30),
    lamp: () => l("M-46 0H-20M20 0H46") + o(0, 0, 20) + l("M-14 -14L14 14M14 -14L-14 14"),
    led: () => l("M-46 0H-14M14 0H46") + `<path d="M-14 -15V15L14 0Z" fill="${BG}" stroke="${INK}" stroke-width="3"/>` + l("M14 -15V15") + rays(-2, -16),
    res: () => l("M-46 0H-24M24 0H46") + box(-24, -9, 48, 18),
    ntc: () => l("M-46 0H-24M24 0H46") + box(-24, -9, 48, 18) + l("M-28 20H-18L18 -20", ACC, 2.4) + t(34, -10, "-t°", 13, "middle", ACC),
    rtd: () => l("M-46 0H-24M24 0H46") + box(-24, -9, 48, 18) + l("M-28 20H-18L18 -20", ACC, 2.4) + t(34, -10, "+t°", 13, "middle", ACC),
    tc: () => l("M-46 0H-10L0 12L10 0H46") + t(0, -10, "TC", 14, "middle", ACC),
    pot: () => box(-30, -9, 60, 18) + l("M-46 0H-30M30 0H46M0 30V13M-6 19L0 10L6 19"),
    valve: () => `<path d="M-30 0V26L30 0V26Z" fill="${BG}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` + l("M0 13V-6") + box(-16, -30, 32, 24) + l("M-16 -6L16 -30"),
    valvep: () => `<path d="M-30 0V26L30 0V26Z" fill="${BG}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` + l("M0 13V-6") + `<path d="M-18 -6A18 18 0 0 1 18 -6Z" fill="${BG}" stroke="${INK}" stroke-width="3"/>`,
    motor: (_, s = "M") => o(0, 0, 28) + t(0, 8, s, 23),
    fan: () => o(0, 0, 28) + f("M0 0C-16 -6 -18 -20 -6 -23C0 -18 2 -8 0 0ZM0 0C16 6 18 20 6 23C0 18 -2 8 0 0Z"),
    horn: () => l("M-22 20A22 22 0 0 1 22 20Z") + l("M-14 -14L-18 -22M0 -10V-20M14 -14L18 -22", ACC, 2.4),
    relay: () => box(-40, -13, 30, 26) + l("M-10 0H4", ACC, 2) + l("M6 14V4M6 -28V-18M6 4L-3 -16M22 14V4M22 -28V-18M22 4L13 -16", INK, 2.6),
    ssr: () => l("M-34 -14V14M-42 -8H-26L-34 8ZM-42 8H-26") + rays(-20, 4) + box(8, -18, 30, 36) + t(23, 6, "~", 22),
    fet: () => l("M-36 10H-14M-14 -14V18M-6 -16V-6M-6 -2V8M-6 12V20M-6 -11H16V-30M-6 16H16V30M-6 3H16V16") + f("M-4 3L6 -2V8Z"),
    scale: (_, s) => l("M-34 16A36 36 0 0 1 34 16") + l("M0 16L16 -10", ACC, 3) + t(0, 34, s, 15),
    thermo: () => l("M-5 8V-24A5 5 0 0 1 5 -24V8A12 12 0 1 1 -5 8Z") + l("M0 16V-10", "#c62828", 5) + l("M12 -22H20M12 -12H20M12 -2H20", INK, 2.2),
    thermohum: () => `<g transform="translate(-16 0)">${G.thermo()}</g><g transform="translate(24 4)">${l("M0 -20C8 -8 12 -2 12 5A12 12 0 0 1 -12 5C-12 -2 -8 -8 0 -20Z", ACC)}</g>`,
    drop: () => l("M0 -28C12 -10 18 -2 18 8A18 18 0 0 1 -18 8C-18 -2 -12 -10 0 -28Z", ACC) + l("M-8 10A9 9 0 0 0 0 18", ACC, 2.2),
    gas: () => l("M-20 14A12 12 0 0 1 -18 -10A16 16 0 0 1 12 -14A13 13 0 0 1 20 14Z") + [[-8, 2], [4, -3], [10, 6]].map(([x, y]) => f(`M${x} ${y}m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0`, ACC)).join(""),
    light: () => o(0, 0, 11, ACC) + l("M0 -18V-28M0 18V28M-18 0H-28M18 0H28M-13 -13L-20 -20M13 13L20 20M13 -13L20 -20M-13 13L-20 20", ACC, 2.6),
    wave: () => l("M-34 -16V16") + l("M-24 -10A16 16 0 0 1 -24 10M-14 -16A26 26 0 0 1 -14 16M-4 -22A36 36 0 0 1 -4 22", ACC, 2.6) + l("M26 -18V18", INK, 5),
    motion: () => l("M-30 22L0 -18L30 22") + o(0, -18, 5, INK, BG) + l("M-12 10A18 18 0 0 1 12 10M-20 20A30 30 0 0 1 20 20", ACC, 2.4),
    prox: () => l("M0 -26L26 0L0 26L-26 0Z") + l("M-12 -6H12M-12 6H12", ACC, 3),
    photo: () => l("M0 -26L26 0L0 26L-26 0Z") + rays(-12, 8),
    curtain: () => l("M-30 -26V26M30 -26V26", INK, 5) + l("M-24 -18H24M-24 -6H24M-24 6H24M-24 18H24", ACC, 2.2),
    mic: () => box(-9, -28, 18, 32, 9) + l("M-18 -4A18 18 0 0 0 18 -4M0 14V26M-10 26H10"),
    flame: () => l("M0 26C-16 26 -18 8 -8 -4C-6 4 0 2 -2 -12C-1 -20 4 -26 8 -28C8 -16 20 -6 18 10C16 22 8 26 0 26Z", "#c2410c"),
    hall: () => l("M-22 -18H22V18H-22Z") + t(0, 7, "H", 20, "middle", ACC),
    vib: () => l("M-30 0L-22 -16L-12 16L-2 -22L8 20L18 -12L26 6L32 0", ACC),
    enc: () => o(0, 0, 25) + o(0, 0, 5) + l("M0 -25V-17M0 25V17M-25 0H-17M25 0H17M-18 -18L-12 -12M18 18L12 12M18 -18L12 -12M-18 18L-12 12", INK, 2.4),
    keys: () => [-18, 0, 18].flatMap((y) => [-18, 0, 18].map((x) => box(x - 6, y - 6, 12, 12, 2))).join(""),
    stick: () => o(0, 12, 18) + l("M0 12V-18") + o(0, -22, 7, INK, ACC),
    amp: () => o(0, 0, 25) + t(0, 8, "A", 22) + l("M-46 0H-25M25 0H46"),
    volt: () => o(0, 0, 25) + t(0, 8, "V", 22) + l("M-46 0H-25M25 0H46"),
    ct: () => l("M-36 -12A9 9 0 0 1 -18 -12A9 9 0 0 1 0 -12A9 9 0 0 1 18 -12A9 9 0 0 1 36 -12") + l("M-36 6H36", ACC, 3),
    power: () => box(-28, -22, 56, 44, 3) + t(0, 7, "kWh", 18),
    adc: () => l("M-34 -20H10L32 0L10 20H-34Z") + t(-6, 7, "A/D", 17),
    load: () => l("M-28 18H28L20 -8H-20Z") + l("M0 -8V-18") + o(0, -23, 5),
    axes: () => l("M0 8V-26M0 8L26 22M0 8L-26 22") + f("M0 -32L5 -23H-5ZM32 26L22 24L26 17ZM-32 26L-22 24L-26 17Z"),
    sat: () => o(0, 4, 16) + o(0, 4, 4, INK, INK) + l("M0 -24V-12M0 20V30M-28 4H-16M16 4H28"),
    level: () => l("M-24 -24V24H24V-24") + l("M-24 2C-16 -4 -8 8 0 2S16 -4 24 2", ACC),
    press0: () => o(0, 0, 25) + l("M0 6L12 -12", ACC, 3) + l("M-16 12A20 20 0 1 1 16 12", INK, 2.2),
    ph: () => o(0, 0, 26) + t(0, 8, "pH", 22),
    disp: () => box(-36, -24, 72, 48, 3) + l("M-26 -10H14M-26 2H24M-26 14H2", ACC, 3),
    seg: () => box(-36, -20, 72, 40, 3) + t(0, 10, "88:88", 23, "middle", ACC),
    leds: () => [-24, 0, 24].map((x) => o(x, 0, 9) + l(`M${x - 6} -6L${x + 6} 6M${x + 6} -6L${x - 6} 6`, INK, 2)).join(""),
    bus: (_, s) => l("M-38 -12H38M-38 12H38", ACC) + l("M-20 -12V12M20 -12V12", INK, 2.4) + box(-24, -13, 48, 26, 3) + t(0, 6, s, 15),
    eth: () => box(-18, -26, 36, 24, 2) + box(-40, 8, 26, 18, 2) + box(14, 8, 26, 18, 2) + l("M0 -2V2M-27 8V2H27V8"),
    radio: () => l("M0 28V-8M-9 28H9") + o(0, -12, 4, INK, INK) + l("M-12 -2A16 16 0 0 1 -12 -22M12 -2A16 16 0 0 0 12 -22M-21 5A28 28 0 0 1 -21 -29M21 5A28 28 0 0 0 21 -29", ACC, 2.6),
    card: () => l("M-20 -26H10L20 -16V26H-20Z") + l("M-12 -26V-14M-4 -26V-14M4 -26V-14", INK, 2.4),
    clock: () => o(0, 0, 25) + l("M0 -16V0L11 8", ACC),
    exp: (_, s) => box(-26, -20, 52, 40, 3) + l("M-38 -10H-26M-38 0H-26M-38 10H-26M26 -10H38M26 0H38M26 10H38") + t(0, 6, s, 14),
    drive: () => box(-34, -24, 68, 48) + l("M-34 24L34 -24") + t(-17, -5, "~", 24) + t(18, 18, "~", 24, "middle", ACC),
    driver: () => box(-40, -22, 38, 44) + l("M-2 -8H10M-2 8H10M-28 8H-20V-8H-12") + o(24, 0, 15) + t(24, 6, "M", 16),
    psu: () => box(-34, -24, 68, 48) + l("M-34 24L34 -24") + t(-17, -5, "~", 24) + l("M6 10H26M6 17H26", ACC),
    loop: (_, s) => o(0, 0, 28) + t(0, -2, s, 17) + t(0, 15, "mA", 12, "middle", ACC),
    hmi: () => box(-40, -26, 80, 52, 4) + l("M-28 10V-2M-16 10V-12M-4 10V2", ACC, 5) + o(22, -8, 8) + l("M12 12H32"),
    gout: () => box(-32, -20, 44, 40, 6) + t(-10, 7, "DO", 16) + l("M12 0H34M26 -8L36 0L26 8", ACC, 3),
    gin: () => l("M-36 0H-14M-22 -8L-12 0L-22 8", ACC, 3) + box(-12, -20, 44, 40, 6) + t(10, 7, "DI", 16),
    chip: () => box(-24, -20, 48, 40, 3) + l("M-34 -10H-24M-34 0H-24M-34 10H-24M24 -10H34M24 0H34M24 10H34"),
  };

  // ---------------- what stands for what: [glyph, text, "2" = two terminals on one line, NC as delivered] ----------------
  const PARTS = {
    gpio_out: ["gout"], gpio_in: ["gin"], gpio_adc: ["adc", "GPIO"],
    led: ["led", "", 2], relay: ["relay"], relay2: ["relay", "×2"], relay4: ["relay", "×4"], relay8: ["relay", "×8"], ssr: ["ssr"], mosfet: ["fet"], buzzer: ["horn"],
    button: ["push", "", 2], toggle: ["turn", "", 2], reed: ["reed", "", 2], limit: ["limit", "", 2], estop: ["mushroom", "", 2], float_sw: ["float", "", 2], rain_gauge: ["pulse", "", 2], ntc: ["ntc", "", 2],
    pot: ["pot"], ldr: ["light", "LDR"], soil: ["drop", "%"], pir: ["motion", "PIR"], radar: ["motion", "24 GHz"], ir_obs: ["photo"], line: ["photo"], touch: ["prox"], vibration: ["vib"], hall: ["hall"], flame: ["flame"], sound: ["mic"],
    encoder: ["enc"], keypad: ["keys"], joystick: ["stick"], ir_rx: ["photo", "38 kHz"], dht22: ["thermohum"], dht11: ["thermohum"], sht31: ["thermohum"], sht41: ["thermohum"], aht20: ["thermohum"], bme280: ["thermohum", "hPa"], bme680: ["thermohum", "VOC"],
    ds18b20: ["thermo", "1-Wire"], lm35: ["thermo", "10 mV/°C"], tmp36: ["thermo", "10 mV/°C"], max6675: ["tc"], max31855: ["tc"], max31865: ["rtd"], mlx90614: ["thermo", "IR"], scd41: ["gas", "CO₂"], mhz19: ["gas", "CO₂"], pms: ["gas", "PM2.5"], mq: ["gas"], ccs811: ["gas", "VOC"], sgp40: ["gas", "VOC"],
    bh1750: ["light", "lx"], uv: ["light", "UV"], apds9960: ["light"], hcsr04: ["wave", "cm"], jsn: ["wave", "cm"], vl53l0x: ["wave", "ToF"], hx711: ["load", "kg"], mpu6050: ["axes", "6-axis"], lis3dh: ["axes", "3-axis"], gps: ["sat", "GNSS"],
    acs712: ["amp"], sct013: ["ct", "A"], zmpt101b: ["volt"], pzem: ["power"], ina219: ["amp", "V·A"], ads1115: ["adc", "16 bit"], loop420: ["loop", "4–20"], flow: ["scale", "L/min"], rain: ["drop"], level_ana: ["level"], pressure: ["press0"], ph: ["ph"], tds: ["scale", "ppm"], turbidity: ["scale", "NTU"],
    traffic: ["leds"], rgb_led: ["leds", "RGB"], oled: ["disp"], lcd1602: ["disp", "16×2"], lcd2004: ["disp", "20×4"], tft: ["disp"], epaper: ["disp"], tm1637: ["seg"], neopixel: ["leds", "5 V"],
    rs485: ["bus", "485"], can: ["bus", "CAN"], w5500: ["eth"], sim: ["radio", "4G"], lora: ["radio", "LoRa"], nrf24: ["radio", "2.4 GHz"], rfid: ["radio", "13.56 MHz"], nfc: ["radio", "NFC"], sd: ["card"], rtc: ["clock"], pcf8574: ["exp", "I/O"], mcp23017: ["exp", "I/O"],
    servo: ["motor", "", 0, "S"], stepper: ["driver"], l298n: ["driver", "×2"], a4988: ["driver"], psu: ["psu", "5 V"],
  };
  const DEVICES = {
    pb: ["push", "", 2], sel2: ["turn", "", 2], sel3: ["turn", "1–0–2"], key: ["key", "", 2], estop: ["mushroom", "", 2], limit: ["limit", "", 2], door: ["door", "", 2], foot: ["foot", "", 2], float: ["float", "", 2], pressure_sw: ["press", "", 2], flow_sw: ["flow", "", 2],
    overload: ["therm", "", 2], aux: ["no", "", 2], safety_relay: ["nc", "", 2], reed: ["reed", "", 2], pulse_meter: ["pulse", "", 2],
    prox: ["prox"], prox_cap: ["prox", "C"], photo: ["photo"], photo_retro: ["photo"], fiber: ["photo"], curtain: ["curtain"], encoder: ["enc"], flow_pulse: ["scale", "L/min"],
    tx420: ["loop", "4–20"], tx010: ["scale", "0–10 V"], pt100: ["rtd"], tck: ["tc"], pilot: ["lamp", "", 2], tower: ["leds"], buzzer: ["horn"], lamp_ac: ["lamp"],
    my2: ["coil", "", 2], contactor: ["coil", "", 2], ssr: ["ssr"], valve: ["valve"], valve_water: ["valve"], valve_prop: ["valvep"], fan: ["fan"], vfd: ["drive"], vfd_ana: ["drive", "0–10 V"], vfd_rtu: ["drive", "RTU"], stepper: ["driver"], servo: ["motor", "", 0, "S"],
    gw_wt32: ["radio", "Gateway"], sw_eth: ["eth"], hmi: ["hmi"], meter: ["power"], tempctl: ["seg", "PID"],
  };

  // ---------------- one symbol ----------------
  const STEP = 34, LEAD = 34;
  const pinText = (name) => { const s = String(name).replace(/[\u0e00-\u0e7f]+\s*/g, "").trim(); return s || (window.I18n ? I18n.pin(name) : String(name)); };
  /** pins: [{ name, dir }], k: scale -> the interface of HwArt.part */
  function symbol(def, pins, k, nc, title) {
    const [g, text = "", two, arg] = def || ["chip", ""], glyph = (G[g] || G.chip)(nc, arg ?? text);
    let s = "", w, h, gx, gy;
    const at = [], dir = pins[0]?.dir || "B";
    const isTwo = two === 2 && pins.length === 2 && pins.every((p) => pinText(p.name).length < 6) && pins.every((p) => p.dir === dir) && dir !== "R";
    if (isTwo) {
      w = 132; h = 74;
      const y = dir === "B" ? 44 : 38, x = [20, 112], tip = dir === "B" ? h + LEAD : -LEAD;
      gx = 66; gy = y;
      s = `<rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="${BG}" fill-opacity=".01"/><g class="sy-glyph" transform="translate(${gx} ${gy})">${glyph}</g>` + x.map((q) => l(`M${q} ${y}V${tip}`)).join("");
      pins.forEach((p, i) => { at.push({ name: p.name, x: x[i], y: tip, dir }); s += t(x[i] + (i ? 7 : -7), dir === "B" ? h + 20 : -12, pinText(p.name), 15, i ? "start" : "end"); });
    } else {
      const side = (d) => pins.filter((p) => p.dir === d), row = { T: side("T"), B: side("B"), R: side("R") }, len = (q) => pinText(q.name).length * 9.4 + 12;
      const top = Math.max(0, ...row.T.map(len)), bot = Math.max(0, ...row.B.map(len)), right = Math.max(0, ...row.R.map(len));
      const gh = text && !["scale", "loop", "bus", "exp"].includes(g) ? 106 : 84;
      w = Math.max(124, Math.max(row.T.length, row.B.length) * STEP + 26, 116 + right);
      h = top + bot + Math.max(gh, row.R.length * STEP + 12);
      const cx = row.R.length ? (w - right) / 2 : w / 2, cy = top + (h - top - bot) / 2 - (gh > 84 ? 9 : 0);
      gx = cx; gy = cy;
      s = box(0, 0, w, h, 3) + `<g class="sy-glyph" transform="translate(${n(cx)} ${n(cy)})">${glyph}</g>` + (gh > 84 ? t(cx, cy + 52, text, text.length > 8 ? 14 : 16, "middle", ACC) : "");
      for (const d of ["T", "B"]) row[d].forEach((p, i) => {
        const x = n(w / 2 + (i - (row[d].length - 1) / 2) * STEP), y = d === "B" ? h : 0, tip = d === "B" ? h + LEAD : -LEAD;
        s += l(`M${x} ${n(y)}V${n(tip)}`) + `<g transform="rotate(-90 ${x} ${n(d === "B" ? h - 7 : 7)})">${t(x, (d === "B" ? h - 7 : 7) + 5.5, pinText(p.name), 15.5, d === "B" ? "start" : "end")}</g>`;
        at.push({ name: p.name, x, y: tip, dir: d });
      });
      row.R.forEach((p, i) => {
        const y = n(h / 2 + (i - (row.R.length - 1) / 2) * STEP);
        s += l(`M${n(w)} ${y}H${n(w + LEAD)}`) + t(w - 7, y + 5.5, pinText(p.name), 15.5, "end");
        at.push({ name: p.name, x: w + LEAD, y, dir: "R" });
      });
    }
    const z = (v) => n(v * k), has = (d) => at.some((p) => p.dir === d);
    return {
      w: z(w), h: z(h), svg: `<g transform="scale(${k})">${s}</g>`,
      pins: at.map((p) => ({ ...p, x: z(p.x), y: z(p.y) })),
      top: has("T") ? z(LEAD) : 0, bot: has("B") ? z(LEAD) : 0, over: [0, has("R") ? z(LEAD) : 0], title,
      sym: { g, cx: gx, cy: gy, k, text, arg: arg ?? text, two: isTwo ? 2 : 0, nc: !!nc, w, h },
    };
  }

  const pic = { part: H.part, device: H.device, board: H.board, resistor: H.prim.resistor, plc: H.plc, rail: H.rail, adapter: H.adapter, psu24: H.psu24 };
  const cache = new Map();
  function part(type, vk) {
    const d = CAT.parts[type];
    if (!d) return null;
    const k = d.variants[vk] ? vk : d.defaultVariant, id = `p/${type}/${k}`;
    if (!cache.has(id)) {
      if (type === "led_builtin") cache.set(id, { w: 150, h: 84, svg: `<g class="sy-glyph" transform="translate(75 46)">${G.led()}</g>`, pins: [], top: 0, over: [0, 0], sym: { g: "led", cx: 75, cy: 46, k: 1, text: "", arg: "", two: 0, nc: false, w: 150, h: 84 } });
      else cache.set(id, symbol(PARTS[type], d.variants[k].pins.filter((p) => p.type !== "nc").map((p) => ({ name: p.name, dir: "B" })), 1.15, type === "estop" || /(^|_)nc($|_)/.test(k)));
    }
    return cache.get(id);
  }
  function device(key, vk) {
    const d = PLC?.devices[key], g = pic.device?.(key, vk);
    if (!d || !g) return null;
    const k = d.variants[vk] ? vk : d.def, id = `d/${key}/${k}`;
    if (!cache.has(id)) {
      const wired = (d.variants[k]?.pins || d.pins || []).filter((p) => p.k !== "nc").map((p) => p.n);
      const isNc = !!(d.variants[k]?.nc ?? d.nc ?? /(^|_)nc($|_)/.test(k));
      cache.set(id, symbol(DEVICES[key], g.pins.filter((p) => wired.includes(p.name)).map((p) => ({ name: p.name, dir: p.dir })), 2.1, isNc));
    }
    return cache.get(id);
  }
  /** functions of a board pin, short enough to stand inside the symbol of the board */
  function duties(B, q) {
    const h = B?.HEADER.get(q.key), g = h?.gpio;
    if (g == null || h.kind !== "gpio") return "";
    const bus = { [B.i2c?.sda]: "SDA", [B.i2c?.scl]: "SCL", [B.spi?.sck]: "SCK", [B.spi?.miso]: "MISO", [B.spi?.mosi]: "MOSI" }[g];
    return [h.adc1 ? "ADC1" : h.adc2 ? "ADC2" : "", h.dac ? "DAC" : "", bus, h.console ? "UART0" : "", h.usb ? "USB" : ""].filter(Boolean).slice(0, 2).join(" ");
  }
  function board(u, opt = {}) {
    const w = u.size[0] * 10, h = u.size[1] * 10, B = opt.B, outer = u.pins.filter((p) => !p.inner), sides = outer.some((p) => p.dir === "L" || p.dir === "R");
    const name = String(u.name || "").replace(/\s*\(.*\)$/, ""), chip = B?.chip?.name || "", z = Math.min(26, (h * 1.5) / Math.max(8, name.length));
    let s = box(0, 0, w, h, 4);
    for (const p of u.pins) {
      const x = p.x * 10, y = p.y * 10, edge = p.dir === "L" ? `M0 ${n(y)}H${n(x)}` : p.dir === "R" ? `M${n(w)} ${n(y)}H${n(x)}` : p.dir === "T" ? `M${n(x)} 0V${n(y)}` : `M${n(x)} ${n(h)}V${n(y)}`;
      if (!p.inner) s += l(edge, INK, 2.4);
      const text = !p.inner && sides && (p.dir === "L" || p.dir === "R") ? duties(B, p) : "";
      if (text) s += t(x + (p.dir === "L" ? 13 : -13), y + 5, text, 13, p.dir === "L" ? "start" : "end", ACC);
    }
    const mid = sides ? `rotate(-90 ${n(w / 2)} ${n(h / 2)})` : "";
    return s + `<g transform="${mid}">${t(w / 2, h / 2 + (chip ? -3 : 7), name, n(sides ? z : Math.min(26, (w * 1.4) / Math.max(8, name.length))))}${chip ? t(w / 2, h / 2 + 20, chip, 17, "middle", ACC) : ""}</g>`;
  }
  /** The outline of a PLC, an adapter or a supply: terminals stay where the maker has them, each with its name */
  function outline(g, title, sub, names, big) {
    const X = -(g.over?.[0] || 0), Y = -(g.top || 0), w = g.w + (g.over?.[1] || 0) - X, h = g.h + (g.bot || 0) - Y, rows = new Map();
    const ink = (x, y, s, size, a, c) => t(x, y, s, n(size), a, c);
    for (const p of g.pins) { const k = p.dir === "L" || p.dir === "R" ? `${p.dir}${Math.round(p.x)}` : `${p.dir}${Math.round(p.y)}`; if (!rows.has(k)) rows.set(k, []); rows.get(k).push(p); }
    let s = `<rect x="${n(X)}" y="${n(Y)}" width="${n(w)}" height="${n(h)}" rx="6" fill="${BG}" stroke="${INK}" stroke-width="6"/>`;
    for (const list of rows.values()) {
      const side = list[0].dir === "L" || list[0].dir === "R", v = list.map((p) => (side ? p.y : p.x)).sort((a, b) => a - b), gap = Math.min(120, ...v.slice(1).map((q, i) => q - v[i]).filter((d) => d > 4));
      for (const p of list) {
        const name = String(names.get(p.name) ?? p.name).replace(/^.*:/, ""), long = name.length * 15 > gap - 8, z = Math.min(25, gap * .6), r = Math.min(13, gap * .3), y0 = p.dir === "T" ? 1 : -1;
        s += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r)}" fill="${BG}" stroke="${INK}" stroke-width="5"/>`;
        if (side) s += ink(p.x + (p.dir === "L" ? 1 : -1) * (r + 10), p.y + z * .36, name, z, p.dir === "L" ? "start" : "end");
        else if (!long) s += ink(p.x, p.y + y0 * (r + 12) + (y0 > 0 ? z * .75 : 0), name, z, "middle");
        else s += `<g transform="rotate(-90 ${n(p.x)} ${n(p.y + y0 * (r + 10))})">${ink(p.x, p.y + y0 * (r + 10) + z * .36, name, z, y0 > 0 ? "end" : "start")}</g>`;
      }
    }
    const z = Math.min(big, (w * .8) / Math.max(6, title.length) * 1.7);
    return { ...g, svg: s + ink(X + w / 2, Y + h / 2 + (sub ? 0 : z * .35), title, z, "middle") + (sub ? ink(X + w / 2, Y + h / 2 + z * .95, sub, z * .62, "middle", ACC) : "") };
  }
  const keep = (id, make) => { if (!cache.has(id)) cache.set(id, make()); return cache.get(id); };
  const plcs = new WeakMap();
  function plc(m) {
    if (!plcs.has(m)) plcs.set(m, outline(pic.plc(m), m.name || "PLC", m.custom ? "PLC" : m.brand || "", new Map(m.pins.map((p) => [p.key, p.name])), 64));
    return plcs.get(m);
  }
  const adapter = (key) => { const g = pic.adapter(key); return g && keep("a/" + key, () => outline(g, String(PLC.addons[key]?.name || key), "", new Map(), 30)); };
  const psu24 = () => keep("psu24", () => { const g = pic.psu24(); return outline(g, "24 VDC", "", new Map(), 44); });
  /** terminal rail: one bar per potential with its taps */
  function rail(groups) {
    const g = pic.rail(groups);
    const s = g.groups.map((q, i) => {
      const x1 = n(q.x + 8), x2 = n(q.x + q.w - 8), y = n(g.h / 2), c = groups[i].color || INK;
      return `<rect x="${n(q.x + 2)}" y="${n(g.inset - 18)}" width="${n(q.w - 4)}" height="${n(g.h - 2 * g.inset + 36)}" rx="5" fill="${BG}" stroke="${INK}" stroke-width="3"/>` + l(`M${x1} ${y}H${x2}`, c, 12)
        + q.ways.map((x) => l(`M${n(x)} ${n(g.inset)}V${n(g.h - g.inset)}`, c, 5) + o(x, g.inset, 9, INK, BG) + o(x, g.h - g.inset, 9, INK, BG)).join("")
        + `<text x="${n(q.x + q.w / 2)}" y="${n(g.h / 2 - 16)}" font-size="26" font-weight="700" text-anchor="middle" fill="${INK}" stroke="${BG}" stroke-width="7" paint-order="stroke">${esc(groups[i].label)}</text>`;
    }).join("");
    return { ...g, svg: s };
  }
  /** IEC resistor: a rectangle on the line between its two ends */
  function resistor(x1, y1, x2, y2, value, ...rest) {
    if (H.style !== "symbol") return pic.resistor(x1, y1, x2, y2, value, ...rest);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, a = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    return l(`M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`, INK, 2.4) + `<g transform="translate(${n(mx)} ${n(my)}) rotate(${n(a)})">${box(-14, -6, 28, 12)}</g>` + t(mx, my - 11, value, 12);
  }

  H.style = "symbol";
  H.part = (...a) => (H.style === "symbol" ? part : pic.part)(...a);
  H.device = (...a) => (H.style === "symbol" ? device : pic.device)(...a);
  H.board = (...a) => (H.style === "symbol" ? board : pic.board)(...a);
  for (const [k, f] of Object.entries({ plc, adapter, psu24, rail })) H[k] = (...a) => (H.style === "symbol" ? f : pic[k])(...a);
  H.prim.resistor = resistor;
  /** the symbol alone, for a list */
  H.glyph = (key, dev) => { const d = (dev ? DEVICES : PARTS)[key] || (key === "led_builtin" ? ["led"] : ["chip", ""]); return `<svg viewBox="-50 -38 100 76" aria-hidden="true">${(G[d[0]] || G.chip)(false, d[3] ?? d[1] ?? "")}</svg>`; };
  H.symbols = { PARTS, DEVICES, glyphs: Object.keys(G), part, device, board, pic };
})();
