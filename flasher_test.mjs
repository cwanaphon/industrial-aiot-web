// Tests for flasher.js (no browser, no board):  node web/flasher_test.mjs [part of a test's name]
// flash() works with a stand-in for esptool-js. The settings are typed into the real AiotNode firmware, which runs on the
// simulated ESP32 of esp32_firmware/tests/sim behind a stand-in for the browser's serial port: opening the port and the
// DTR/RTS lines restart the board, or send it to upload mode, the way real boards do. Time is the simulator's.
import { createHash, webcrypto } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { nodeConfigText } from "../supabase/functions/_shared/nodecfg.ts";
import { Board } from "../esp32_firmware/tests/sim/board.mjs";
import { build, tools } from "../esp32_firmware/tests/sim/build.mjs";
import * as S from "../esp32_firmware/tests/sim/sensors.mjs";

await import("./i18n.js");
const here = dirname(fileURLToPath(import.meta.url)), only = process.argv[2];
let passed = 0, skipped = 0;
const failed = [];
const assert = (c, m) => { if (!c) throw new Error("FAIL: " + m); };
const t = async (name, fn, needs = true) => {
  if (only && !name.includes(only)) return;
  if (!needs) { skipped++; console.log("skipped (no RISC-V compiler) -", name); return; }
  try { await fn(); passed++; console.log("ok -", name); } catch (e) { failed.push(name); console.log("NOT OK -", name, "\n    ", e.message.startsWith("FAIL") ? e.message : e.stack); }
};
const rejects = async (p, re) => { let e; try { await p; } catch (x) { e = x; } assert(e, "no error, expected " + re); assert(re.test(e.message), `"${e.message}" is not ${re}`); return e; };

// ---------------- the computer: time, USB ports, the web's files, esptool-js ----------------
const lost = () => new DOMException("The device has been lost.", "NetworkError");
class Port {
  constructor(dev, vid, pid) { Object.assign(this, { dev, vid, pid, readable: null, writable: null, opened: 0 }); }
  getInfo() { return { usbVendorId: this.vid, usbProductId: this.pid }; }
  async open({ baudRate }) {
    if (this.open_) throw new DOMException("Failed to execute 'open' on 'SerialPort': The port is already open.", "InvalidStateError");
    if (this.dev.port !== this) throw new DOMException("Failed to execute 'open' on 'SerialPort': Failed to open serial port.", "NetworkError");
    assert(baudRate === 115200, "baud rate " + baudRate);
    this.open_ = true;
    this.opened++;
    this.readable = new ReadableStream({ start: (c) => { this.out = c; } });
    this.writable = new WritableStream({ write: (bytes) => { if (this.dev.port !== this) throw lost(); this.dev.type(bytes); } });
    this.dev.lines(true, true);          // Chrome on Windows opens with both lines on
    this.dev.talk();
  }
  async setSignals({ dataTerminalReady: dtr, requestToSend: rts }) {
    if (!this.open_) throw new DOMException("The port is closed.", "InvalidStateError");
    if (this.dev.port !== this) throw lost();
    this.dev.lines(dtr, rts);
  }
  async close() {
    if (!this.open_) throw new DOMException("The port is already closed.", "InvalidStateError");
    if (this.readable?.locked || this.writable?.locked) throw new TypeError("Cannot cancel a locked stream");
    this.open_ = false;
    this.readable = this.writable = null;
  }
  unplugged() { if (this.open_) this.out.error(lost()); }
}

/** One ESP32 board on a USB cable. usb: "uart" = USB-serial chip with the usual two transistors, "direct" = the lines go
 *  straight to EN and GPIO0, "jtag" = USB inside C3/S3/C5/C6, "otg" = USB of the S2. comesBack: ms until the port is back
 *  after a restart (USB inside; null = it stays), as another port object. */
class Device {
  constructor({ chip = "esp32", usb = "uart", cloud, nvs = new Map(), firmware = true, comesBack = null, granted = true } = {}) {
    Object.assign(this, { chip, usb, cloud, nvs, firmware, comesBack, granted, kept: "", starts: 0, dtr: false, rts: false, wish: false, mode: "run" });
    world.devices.push(this);
    this.plug();
    this.start();
  }
  plug() {
    this.port = this.usb === "jtag" ? new Port(this, 0x303A, 0x1001) : this.usb === "otg" ? new Port(this, 0x303A, 0x0002) : new Port(this, 0x10C4, 0xEA60);
    if (this.granted) world.granted.push(this.port);
  }
  start(mode = "run") {
    this.mode = mode;
    this.starts++;
    this.board = null;
    if (mode !== "run" || !this.firmware) return;
    const dev = this;
    this.board = new (class extends Board {
      host(op, x) {   // what the firmware says on the connector that is in use
        if (op === 18 && x[10] === (dev.usb === "jtag" || dev.usb === "otg" ? 9 : 0) && this.uarts.get(x[10])?.open) dev.hear(Buffer.from(this.cpu.bytes(x[11], x[12])));
        super.host(op, x);
      }
    })(elf(this.chip), { chip: this.chip, nvs: this.nvs, cloud: this.cloud });
    this.build?.(this.board);
  }
  reset(mode) {
    this.start(mode);
    if (this.comesBack == null) return;
    const old = this.port, at = world.t + this.comesBack;
    world.granted = world.granted.filter((p) => p !== old);
    this.port = null;
    old.unplugged();
    world.later.push({ at, fn: () => this.plug() });
  }
  lines(dtr, rts) {
    const was = { dtr: this.dtr, rts: this.rts };
    const en = (d, r) => (this.usb === "direct" ? !r : !(r && !d)), io0 = (d, r) => (this.usb === "direct" ? !d : !(d && !r));
    Object.assign(this, { dtr, rts });
    if (this.usb === "jtag") {            // technical reference manual: 0 0 forget upload mode, DTR only: wish for it, RTS only: restart
      if (!dtr && !rts) this.wish = false;
      else if (dtr && !rts) this.wish = true;
      else if (!dtr && rts && !(was.rts && !was.dtr)) this.reset(this.wish ? "upload" : "run");
    } else if (this.usb !== "otg") for (const [d, r] of [[dtr, was.rts], [dtr, rts]]) {   // Windows: DTR first, then RTS
      if (!en(d, r)) { this.mode = "held"; this.board = null; } else if (this.mode === "held") this.start(io0(d, r) ? "run" : "upload");
    } else this.talk();
  }
  type(bytes) { if (this.board) (this.board.uarts.get(this.usb === "jtag" || this.usb === "otg" ? 9 : 0)?.fifo ?? []).push(...bytes); }
  hear(bytes) { this.kept = Buffer.concat([Buffer.from(this.kept), bytes]).subarray(-1024); this.talk(); }
  talk() {   // a USB-serial chip loses what nobody reads, USB inside the ESP32 keeps the newest, the S2 waits for DTR
    if (this.port?.open_ && !(this.usb === "otg" && !this.dtr)) { if (this.kept.length) this.port.out.enqueue(new Uint8Array(this.kept)); this.kept = ""; } else if (this.usb === "uart" || this.usb === "direct") this.kept = "";
  }
  run(ms) { if (!this.board) return; this.board.run(ms); if (this.board.restarts) this.start(); }
}

const elfs = {}, elf = (chip) => (elfs[chip] ??= build(chip));
let world;
function computer() {
  world = { t: 0, devices: [], granted: [], later: [], files: new Map(), asked: [], flashed: [], tool: {} };
  const pass = async (ms) => {
    for (const d of world.devices) d.run(ms);
    world.t += ms;
    for (const x of world.later.filter((x) => x.at <= world.t)) { world.later.splice(world.later.indexOf(x), 1); x.fn(); }
    await new Promise((r) => setImmediate(r));
  };
  const navigator = { serial: { getPorts: async () => [...world.granted], requestPort: async () => world.pick } };
  const window = {}, code = readFileSync(join(here, "flasher.js"), "utf8");
  assert(code.split("await import(ESPTOOL)").length === 2, "esptool-js is loaded in one place");
  new Function("window", "navigator", "setTimeout", "Date", "fetch", "crypto", "globalThis", "ESPTOOL_FOR_TEST", code.replace("await import(ESPTOOL)", "ESPTOOL_FOR_TEST"))(
    window, navigator, (fn, ms) => { pass(ms || 1).then(fn); }, { now: () => world.t }, async (url) => {
      world.asked.push(url);
      const data = world.files.get(url);
      return { ok: !!data, json: async () => JSON.parse(Buffer.from(data).toString("utf8")), arrayBuffer: async () => Uint8Array.from(data).buffer };
    }, webcrypto, { crypto: webcrypto }, {
      Transport: class { constructor(port) { this.port = port; world.tool.transport = this; } async disconnect() { world.tool.closed = true; } },
      ESPLoader: class {
        constructor({ transport, terminal }) { this.dev = transport.port.dev; this.terminal = terminal; }
        async main() { const { dev } = this; if (dev.refuses) throw new Error(dev.refuses); dev.start("upload"); this.chip = { CHIP_NAME: dev.esp?.name }; this.terminal.writeLine("Chip is " + dev.esp.text); return dev.esp.text; }
        async getFlashSize() { return this.dev.esp.kb ?? 4096; }
        async writeFlash({ fileArray, eraseAll, reportProgress, ...keep }) {
          assert(eraseAll === false && Object.values(keep).slice(0, 3).every((x) => x === "keep"), "settings in the board are kept " + JSON.stringify(keep));
          fileArray.forEach((f, i) => { for (const part of [0.25, 0.5, 1]) reportProgress(i, Math.round(f.data.length * 0.6 * part), Math.round(f.data.length * 0.6)); world.flashed.push([f.address, f.data]); });
        }
        async after(mode) { assert(mode === "hard_reset", mode); this.dev.firmware = true; this.dev.after ? this.dev.after() : this.dev.reset("run"); }
      },
    });
  return window.AiotFlasher;
}
/** Firmware files as tools/build_aiotnode_web.py writes them, made up */
function publish(chip, { damage = false, version = "0.4.0" } = {}) {
  const at = "firmware/aiotnode/" + (chip === "esp32" ? "" : chip + "/"), parts = [["bootloader.bin", chip === "esp32" ? 0x1000 : 0, 20000], ["partitions.bin", 0x8000, 3072], ["boot_app0.bin", 0xE000, 8192], ["aiot_node.bin", 0x10000, 200000]];
  const files = parts.map(([path, offset, size], i) => { const data = new Uint8Array(size).fill(i + chip.length); return { path, offset, size, data, sha256: createHash("sha256").update(data).digest("hex") }; });
  world.files.set(at + "manifest.json", Buffer.from(JSON.stringify({ name: "AiotNode", version, parts: files.map(({ data, ...f }) => f) })));
  for (const f of files) { if (damage && f.path === "aiot_node.bin") f.data[5] ^= 1; world.files.set(at + f.path, f.data); }
  return files;
}

/** The cloud: knows one token and one design */
class Cloud {
  constructor(token, design) { Object.assign(this, { token, design, records: [], refused: 0 }); }
  request(method, url, headers, body) {
    if (headers.authorization !== "Bearer " + this.token) { this.refused++; return { code: 401, body: "{}" }; }
    if (method === "GET") return { code: 200, body: nodeConfigText(this.design, 1, headers["x-aiot-chip"]).text };
    const batch = JSON.parse(body);
    this.records.push(...batch);
    return { code: 200, body: JSON.stringify({ ok: true, inserted: batch.length, status: 0, rejected: [], cfg: {}, node: 1 }) };
  }
}
const URL_ = "https://cloud.test/functions/v1/ingest", DHT = [{ type: "dht22", pins: { data: 4 }, keys: ["temp_c", "humid_pct"] }];
const settings = (token, more = {}) => ({ url: URL_, ssid: "plant 2.4", pass: "line 1 pass", token, ...more });
const dht = (b) => b.wire(new S.Dht({ temp: 31.5, hum: 60 }), { data: 4 });
const kept = (dev) => Object.fromEntries([...dev.nvs].filter(([k]) => k.startsWith("aiot/")).map(([k, v]) => [k.slice(5), Buffer.from(v).toString("utf8")]));
const compiler = !!tools();

// ---------------- which chip ----------------
await t("the chip is recognised by the name or the description of esptool-js", () => {
  const F = computer();
  for (const [name, text, want] of [["ESP32", "ESP32-D0WD-V3 (revision v3.1)", "esp32"], ["", "ESP32-S0WD (revision v1.0)", "esp32"], ["", "ESP32-PICO-D4", "esp32"], ["", "ESP32-U4WDH", "esp32"], ["ESP32-S2", "ESP32-S2FH4", "esp32s2"],
    ["", "ESP32-S2FNR2", "esp32s2"], ["ESP32-S3", "ESP32-S3 (QFN56) (revision v0.2)", "esp32s3"], ["", "ESP32-S3-PICO-1", "esp32s3"], ["ESP32-C3", "ESP8685 (QFN28)", "esp32c3"], ["", "ESP8685 (QFN28)", "esp32c3"], ["ESP32-C5", "ESP32-C5 (QFN48)", "esp32c5"],
    ["ESP32-C6", "ESP32-C6FH4 (QFN32)", "esp32c6"], ["ESP32-C61", "ESP32-C61", null], ["", "ESP32-C61HF4", null], ["ESP32-H2", "ESP32-H2", null], ["", "ESP32-C2", null], ["ESP32-P4", "ESP32-P4", null], ["ESP8266", "ESP8266EX", null], ["", "", null]])
    assert(F.chipKey(name, text) === want, `${name} / ${text}: ${F.chipKey(name, text)}`);
});

// ---------------- writing the firmware ----------------
const esp = { esp32: { name: "ESP32", text: "ESP32-D0WD-V3 (revision v3.1)" }, esp32c3: { name: "ESP32-C3", text: "ESP8685 (QFN28) (revision v0.4)" } };
const board = (opt = {}) => Object.assign(new Device({ firmware: false, ...opt }), { esp: opt.esp ?? esp[opt.chip ?? "esp32"] });

await t("flash: the files of the chip go to their places, progress reaches 100 %", async () => {
  for (const chip of ["esp32", "esp32c3"]) {
    const F = computer(), files = publish(chip), dev = board({ chip }), seen = [], lines = [];
    const r = await F.flash(dev.port, { chip, log: (l) => lines.push(l), progress: (x) => seen.push(x) });
    assert(r.chip === chip && r.version === "0.4.0" && r.known[0] === dev.port, JSON.stringify(r.chip));
    assert(JSON.stringify(world.flashed.map(([a]) => a)) === JSON.stringify(files.map((f) => f.offset)) && world.flashed.every(([, d], i) => Buffer.compare(Buffer.from(d), Buffer.from(files[i].data)) === 0), "files and offsets");
    assert(seen.every((x, i) => x > 0 && x <= 1 && (!i || x >= seen[i - 1])) && seen.at(-1) === 1 && seen.at(-2) > 0.99, "progress " + seen.map((x) => x.toFixed(2)));
    assert(world.asked.every((u) => u.startsWith(chip === "esp32" ? "firmware/aiotnode/" : "firmware/aiotnode/esp32c3/")) && world.tool.closed && dev.mode === "run", "own folder, port closed, board restarted");
    assert(lines.some((l) => /AiotNode 0\.4\.0 สำหรับ ESP32/.test(l)), lines.join("\n"));
  }
});

await t("flash: the published files of the classic ESP32 pass their own check sums", async () => {
  const at = join(here, "firmware/aiotnode");
  if (!existsSync(join(at, "manifest.json"))) return;
  for (const folder of ["", "esp32s2/", "esp32s3/", "esp32c3/", "esp32c5/", "esp32c6/"]) {
    if (!existsSync(join(at, folder, "manifest.json"))) continue;
    const F = computer(), chip = folder.slice(0, -1) || "esp32", m = JSON.parse(readFileSync(join(at, folder, "manifest.json"), "utf8"));
    for (const p of ["manifest.json", ...m.parts.map((x) => x.path)]) world.files.set("firmware/aiotnode/" + folder + p, readFileSync(join(at, folder, p)));
    const dev = board({ esp: { name: chip.toUpperCase(), text: chip } });
    const r = await F.flash(dev.port, { chip });
    assert(r.version === m.version && world.flashed.length === 4, chip);
  }
});

await t("flash: nothing is written to a wrong, small or unknown board, or from a damaged or missing file", async () => {
  const untouched = (dev, was) => assert(!world.flashed.length && dev.starts === was, "the board was not stopped");
  let F = computer(), dev = board({ chip: "esp32c3" });
  publish("esp32s3");
  await rejects(F.flash(dev.port, { chip: "esp32s3" }), /เป็น ESP32-C3 แต่ผังนี้ออกแบบสำหรับ ESP32-S3/);
  assert(!world.flashed.length && dev.mode === "run" && world.tool.closed, "another chip: not written, restarted, port closed");
  F = computer(); dev = board({ esp: { ...esp.esp32, kb: 2048 } }); publish("esp32");
  await rejects(F.flash(dev.port, { chip: "esp32" }), /แฟลชของบอร์ดนี้มี 2 MB ต้องใช้ 4 MB/);
  assert(!world.flashed.length && dev.mode === "run", "2 MB");
  F = computer(); dev = board({ esp: { name: "ESP32-H2", text: "ESP32-H2 (QFN32)" } });
  await rejects(F.flash(dev.port), /ยังไม่มีเฟิร์มแวร์ AiotNode สำหรับ ESP32-H2/);
  F = computer(); dev = board(); publish("esp32", { damage: true }); let was = dev.starts;
  await rejects(F.flash(dev.port, { chip: "esp32" }), /aiot_node\.bin เสียหาย/); untouched(dev, was);
  F = computer(); dev = board({ chip: "esp32c3" }); was = dev.starts;
  await rejects(F.flash(dev.port, { chip: "esp32c3" }), /ยังไม่มีไฟล์เฟิร์มแวร์สำหรับ ESP32-C3/); untouched(dev, was);
  F = computer(); dev = board(); publish("esp32"); dev.refuses = "Failed to connect with the device";
  await rejects(F.flash(dev.port, { chip: "esp32" }), /ต่อกับบอร์ดไม่ได้.*BOOT.*RESET/); assert(world.tool.closed, "port closed");
  dev.refuses = "Failed to execute 'open' on 'SerialPort': Failed to open serial port.";
  await rejects(F.flash(dev.port, { chip: "esp32" }), /ปิดโปรแกรมอื่นที่ใช้พอร์ตนี้/);
});

// ---------------- settings, typed into the real firmware ----------------
await t("settings over a USB-serial chip: typed, kept in the board, first values reach the cloud", async () => {
  for (const usb of ["uart", "direct"]) {
    const F = computer(), token = "dvc_" + "a".repeat(24), dev = new Device({ usb, cloud: new Cloud(token, { read_ms: 1000, send_ms: 5000, parts: DHT }) }), lines = [];
    dev.build = dht; dht(dev.board);
    let issued = 0;
    const r = await F.writeSettings(dev.port, settings(async () => { issued++; assert(lines.some((l) => /บอร์ดพร้อม: AiotNode \d/.test(l)), "the token is made when the board has answered"); return token; }), { log: (l) => lines.push(l) });
    assert(issued === 1 && r.sent && r.config && !r.error, `${usb}: ${JSON.stringify(r)}\n${lines.join("\n")}`);
    const n = kept(dev);
    assert(n.ssid === "plant 2.4" && n.pass === "line 1 pass" && n.token === token && n.url === URL_, JSON.stringify(Object.keys(n)));
    assert(!lines.join().includes(token) && !lines.join().includes("line 1 pass"), "secrets stay out of the log");
    assert(dev.cloud.records.at(-1).values.temp_c === 31.5 && !dev.port.open_ && dev.mode === "run", "values, port closed, board running");
  }
}, compiler);

await t("USB inside the ESP32: after flashing the board comes back as another port, its neighbour is left alone", async () => {
  const F = computer(), token = "dvc_" + "c".repeat(24), files = publish("esp32c3");
  const other = new Device({ chip: "esp32c3", usb: "jtag", cloud: new Cloud("dvc_other", { chip: "esp32c3", parts: [] }) });
  const dev = Object.assign(new Device({ chip: "esp32c3", usb: "jtag", firmware: false, comesBack: 900, cloud: new Cloud(token, { chip: "esp32c3", read_ms: 1000, send_ms: 5000, parts: DHT }) }), { esp: esp.esp32c3, build: dht });
  const first = dev.port, lines = [];
  const { known } = await F.flash(dev.port, { chip: "esp32c3" });
  assert(world.flashed.length === files.length && dev.port !== first, "flashed and gone from the bus");
  const r = await F.writeSettings(first, settings(async () => token), { log: (l) => lines.push(l), known });
  assert(r.sent && r.config, JSON.stringify(r) + "\n" + lines.join("\n"));
  assert(kept(dev).token === token && !other.nvs.size && !other.port.opened && other.starts === 1, "only the flashed board got the settings");
  assert(dev.mode === "run" && !dev.wish && !dev.dtr && !dev.rts, "its next restart is a normal one");
}, compiler);

await t("USB inside the ESP32 whose port stays: the restart never ends in upload mode", async () => {
  const F = computer(), token = "dvc_" + "d".repeat(24), dev = new Device({ chip: "esp32c3", usb: "jtag", cloud: new Cloud(token, { chip: "esp32c3", read_ms: 1000, send_ms: 5000, parts: DHT }) }), lines = [];
  dev.build = dht;
  const from = dev.starts, r = await F.writeSettings(dev.port, settings(token), { log: (l) => lines.push(l) });
  assert(r.sent && r.config && dev.starts > from && dev.mode === "run", JSON.stringify(r) + "\n" + lines.join("\n"));
}, compiler);

await t("USB of the S2: gone after flashing, the page says what to do and no token is made; a second try works", async () => {
  const F = computer(), token = "dvc_" + "e".repeat(24);
  const dev = Object.assign(new Device({ chip: "esp32c3", usb: "otg", firmware: false, cloud: new Cloud(token, { chip: "esp32c3", read_ms: 1000, send_ms: 5000, parts: DHT }) }), { build: dht, esp: esp.esp32c3 });
  const first = dev.port;
  publish("esp32c3");
  dev.after = () => { world.granted = []; dev.port = null; first.unplugged(); };   // stays in upload mode until RESET, then it is a port the page may not use yet
  const { known } = await F.flash(first, { chip: "esp32c3" });
  await rejects(F.writeSettings(first, settings(async () => { throw new Error("token made"); }), { known }), /เปิดพอร์ต USB ไม่ได้|RESET/);
  dev.granted = false; dev.plug(); dev.start();                                    // RESET pressed, the user picks the new port
  const r = await F.writeSettings(dev.port, settings(token));
  assert(r.sent && r.config, JSON.stringify(r));
}, compiler);

await t("a board that does not answer, refuses a value or is not let in: said in words, no token wasted", async () => {
  let F = computer(), dev = new Device({ firmware: false });
  await rejects(F.writeSettings(dev.port, settings(async () => { throw new Error("token made"); })), /บอร์ดไม่ตอบ กดปุ่ม RESET/);
  assert(!dev.port.open_, "port closed");
  F = computer(); dev = new Device({ cloud: new Cloud("dvc_x", {}) });
  await rejects(F.writeSettings(dev.port, settings("abc")), /บอร์ดไม่รับค่า token: โทเคนต้องขึ้นต้นด้วย dvc_/);
  await rejects(F.writeSettings(dev.port, settings("", { ssid: "a\nset url http://x" })), /ขึ้นบรรทัดใหม่/);
  F = computer(); dev = new Device({ cloud: new Cloud("dvc_right", { parts: [] }) });
  const lines = [], r = await F.writeSettings(dev.port, settings("dvc_wrong"), { log: (l) => lines.push(l) });
  assert(!r.sent && /401/.test(r.error), JSON.stringify(r));
  F = computer(); dev = new Device({ cloud: new Cloud("dvc_right", { chip: "esp32s3", read_ms: 1000, send_ms: 5000, parts: DHT }) });   // saved for another board meanwhile
  const x = await F.writeSettings(dev.port, settings("dvc_right"));
  assert(!x.config || x.error || !dev.cloud.records.some((q) => "temp_c" in q.values), JSON.stringify(x));
}, compiler);

await t("status: a running board is not restarted; one held by the port's lines is, and says so", async () => {
  let F = computer(), dev = new Device({ cloud: new Cloud("dvc_x", {}) }), lines = [];
  await F.monitor(dev.port, { log: (l) => lines.push(l), ms: 5000 });
  assert(dev.starts === 1 && lines.some((l) => /^ssid/.test(l)) && lines.some((l) => /AiotNode/.test(l)) && !dev.port.open_, `starts ${dev.starts}\n${lines.join("\n")}`);
  F = computer(); dev = new Device({ usb: "direct", cloud: new Cloud("dvc_x", {}) }); lines = [];
  await F.monitor(dev.port, { log: (l) => lines.push(l), ms: 12000 });
  assert(lines[0] === "บอร์ดยังไม่ตอบ: เริ่มบอร์ดใหม่" && lines.some((l) => /^ssid/.test(l)), lines.join("\n"));
  F = computer(); dev = new Device({ firmware: false }); lines = [];
  await F.monitor(dev.port, { log: (l) => lines.push(l), ms: 8000 });
  assert(/บอร์ดไม่ตอบ/.test(lines.at(-1)), lines.join("\n"));
}, compiler);

console.log(`\nflasher: ${passed} passed${skipped ? `, ${skipped} skipped` : ""}${failed.length ? `, ${failed.length} FAILED: ${failed.join(" · ")}` : ""}`);
if (failed.length) process.exitCode = 1;
