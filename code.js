/* Page #code: the program of the device that is being designed.
 *   - Standalone / Non-IoT mode (ALL boards including ESP32, Arduino, RP2040, STM32, Raspberry Pi, plus PLC):
 *       * AI code generation based on exact #builder wiring (Edge Function copilot, action "code")
 *       * Instant offline starter code generator from the wiring diagram (no cloud / no Wi-Fi)
 *       * Editable code output, direct USB upload (MicroPython main.py via Web Serial Raw REPL; ESP32 .bin via esptool-js)
 *   - AiotNode IoT mode (ESP32 cloud firmware): manifest, firmware parts & pin mapping from the diagram
 *   - Built-in live Web Serial Monitor (COM / USB) for real boards connected to the computer
 */
(() => {
  "use strict";
  const B = window.Builder, box = document.getElementById("cg"), tab = document.getElementById("tab-builder");
  if (!B || !box) return;
  const { st, PARTS, PLC } = B, { esc } = DS, KEY = window.Project?.key?.("plc.code") || "plc.code";
  const $ = (id) => document.getElementById(id);
  let kept = {}, busy = false, uploading = false, drawnFor = "", iotMode = "standalone";
  try { kept = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { /* unreadable: start again */ }
  const shown = () => tab.dataset.view === "code" && !tab.hidden;
  const unitId = () => (st.mode === "plc" ? st.plcId : st.boardId);
  const unitName = () => $("bd-top-name").textContent;

  // ---------------- Web Serial Monitor state (persists while #code redraws) ----------------
  const ser = {
    session: null, port: null, baud: 115200, eol: "\n", autoScroll: true,
    lines: [], maxLines: 500, status: "",
  };
  const serPush = (text) => {
    const clean = String(text ?? "").replace(/dvc_[A-Za-z0-9_-]+/g, "dvc_****");
    const ts = new Date().toLocaleTimeString(I18n.locale, { hour12: false });
    ser.lines.push(`[${ts}] ${clean}`);
    if (ser.lines.length > ser.maxLines) ser.lines.splice(0, ser.lines.length - ser.maxLines);
    const el = $("cg-ser-log");
    if (el) {
      el.textContent = ser.lines.join("\n");
      if (ser.autoScroll) el.scrollTop = el.scrollHeight;
    }
  };
  function syncSerialUi() {
    const connected = !!ser.session && !ser.session.closed;
    if ($("cg-ser-connect")) {
      $("cg-ser-connect").textContent = connected ? $t("ตัดการเชื่อมต่อ") : $t("เชื่อมต่อ COM");
      $("cg-ser-connect").classList.toggle("primary", !connected);
    }
    if ($("cg-ser-st")) {
      $("cg-ser-st").textContent = connected ? $t`เชื่อมต่อแล้ว · ${ser.baud} bps` : (ser.status || $t("ยังไม่เชื่อมต่อ"));
      $("cg-ser-st").className = "ds-state " + (connected ? "run" : "idle");
    }
    for (const id of ["cg-ser-rst", "cg-ser-send", "cg-ser-in"]) {
      if ($(id)) $(id).disabled = !connected;
    }
    if ($("cg-ser-baud")) $("cg-ser-baud").disabled = connected;
  }
  async function disconnectSerial() {
    if (ser.session && !ser.session.closed) {
      const s = ser.session;
      ser.session = null;
      await s.close().catch(() => {});
    }
    ser.session = null;
    ser.status = $t("ตัดการเชื่อมต่อแล้ว");
    syncSerialUi();
  }
  async function connectSerial(reusePort = null) {
    if (!window.AiotFlasher?.supported()) {
      DS.toast($t("เบราว์เซอร์นี้ต่อ USB/COM ไม่ได้ ใช้ Chrome หรือ Edge บนคอมพิวเตอร์"), "error", 7000);
      return;
    }
    await disconnectSerial();
    try {
      const port = reusePort || await window.AiotFlasher.requestPort();
      ser.port = port;
      ser.baud = Number($("cg-ser-baud")?.value) || ser.baud || 115200;
      ser.status = $t("กำลังเปิดพอร์ต…");
      syncSerialUi();
      ser.session = await window.AiotFlasher.openSerial(port, {
        baudRate: ser.baud,
        onLine: (line) => serPush(line),
        onClose: () => { ser.session = null; ser.status = $t("ปิดพอร์ตแล้ว"); syncSerialUi(); },
      });
      serPush($t`--- เชื่อมต่อ COM ที่ ${ser.baud} bps แล้ว ---`);
      syncSerialUi();
    } catch (err) {
      ser.session = null;
      const m = err?.name === "NotFoundError" ? $t("ไม่ได้เลือกพอร์ต COM") : (err?.message || String(err));
      ser.status = m;
      if (err?.name !== "NotFoundError") DS.toast(m, "error", 7000);
      syncSerialUi();
    }
  }
  window.addEventListener("beforeunload", () => { if (ser.session) ser.session.close().catch(() => {}); });

  function serialMonitorHtml() {
    if (st.mode === "plc") return "";
    const ok = !!window.AiotFlasher?.supported();
    const bauds = [9600, 57600, 115200, 230400, 460800];
    return $t`<section class="ds-panel cg-serial" aria-label="Serial Monitor">
      <div class="ds-panel-head">
        <h2>Serial Monitor (COM / USB)</h2>
        <span class="ds-state idle" id="cg-ser-st" role="status">ยังไม่เชื่อมต่อ</span>
        <div class="ds-panel-tools cg-ser-tools">
          <select id="cg-ser-baud" class="ds-select" aria-label="Baud rate">${bauds.map((b) => `<option value="${b}"${b === ser.baud ? " selected" : ""}>${b} bps</option>`).join("")}</select>
          <button class="ds-btn sm primary" type="button" id="cg-ser-connect"${ok ? "" : " disabled"}>เชื่อมต่อ COM</button>
          <button class="ds-btn sm" type="button" id="cg-ser-rst" disabled>รีเซ็ตบอร์ด</button>
          <button class="ds-btn sm ghost" type="button" id="cg-ser-clr">ล้างจอ</button>
          <button class="ds-btn sm ghost" type="button" id="cg-ser-copy">คัดลอก</button>
        </div>
      </div>
      ${ok ? "" : `<p class="ds-hint cg-ser-warn">${$t("ต่อพอร์ต COM ผ่านเว็บได้บน Chrome หรือ Edge บนคอมพิวเตอร์")}</p>`}
      <pre id="cg-ser-log" class="cg-ser-log" role="log" aria-label="ข้อความจากพอร์ต Serial" tabindex="0">${esc(ser.lines.join("\n"))}</pre>
      <form class="cg-ser-bar" id="cg-ser-form" autocomplete="off">
        <input id="cg-ser-in" class="ds-input" type="text" placeholder="พิมพ์คำสั่งส่งไปบอร์ด (เช่น STATUS, ON, OFF)…" aria-label="คำสั่ง Serial" disabled>
        <select id="cg-ser-eol" class="ds-select" aria-label="ตัวจบคำสั่ง">
          <option value="lf"${ser.eol === "\n" ? " selected" : ""}>LF (\\n)</option>
          <option value="crlf"${ser.eol === "\r\n" ? " selected" : ""}>CRLF (\\r\\n)</option>
          <option value="none"${ser.eol === "" ? " selected" : ""}>ไม่ใส่</option>
        </select>
        <button class="ds-btn sm primary" type="submit" id="cg-ser-send" disabled>ส่ง</button>
      </form>
    </section>`;
  }

  // ---------------- mode bar for ESP32 (Standalone non-IoT vs AiotNode cloud IoT) ----------------
  function modeSwitchHtml() {
    if (B.unitKind() !== "iot") return "";
    return $t`<div class="cg-modebar" role="tablist" aria-label="รูปแบบโค้ดของบอร์ด">
      <button type="button" role="tab" class="ds-btn sm${iotMode === "standalone" ? " primary" : ""}" data-cg-mode="standalone" aria-selected="${iotMode === "standalone"}">เขียนโค้ดอิสระ (ไม่ใช้ IoT)</button>
      <button type="button" role="tab" class="ds-btn sm${iotMode === "aiotnode" ? " primary" : ""}" data-cg-mode="aiotnode" aria-selected="${iotMode === "aiotnode"}">เฟิร์มแวร์ AiotNode (ต่อคลาวด์ IoT)</button>
    </div>`;
  }

  // ---------------- IoT board: AiotNode firmware summary ----------------
  const FILES = { "bootloader.bin": $t("เริ่มการทำงานของชิป"), "partitions.bin": $t("แบ่งพื้นที่หน่วยความจำ"), "boot_app0.bin": $t("เลือกชุดโปรแกรมที่จะเริ่ม"), "aiot_node.bin": $t("โปรแกรมหลัก AiotNode") };
  const manifests = new Map();
  async function manifest(chip) {
    if (!manifests.has(chip)) manifests.set(chip, fetch(`firmware/aiotnode/${chip === "esp32" ? "" : chip + "/"}manifest.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    const m = await manifests.get(chip);
    if (!m) manifests.delete(chip);
    return m;
  }
  const kb = (n) => `${Math.round(n / 1024).toLocaleString(I18n.locale)} KB`;
  const panel = (title, body, hint = "") => `<section class="ds-panel"><div class="ds-panel-head"><h2>${title}</h2>${hint ? `<span class="ds-hint">${hint}</span>` : ""}</div>${body}</section>`;
  async function drawBoard() {
    const U = B.curBoard(), chip = U.def.chip || "esp32", cfg = U.toNodeConfig(st.parts, st);
    const facts = [[$t("อ่านเซนเซอร์"), $t`ไดรเวอร์ในตัว ${window.HwRules.FW_TYPES.size} ชนิด เลือกและกำหนดขาจากผัง`], [$t("สั่งเอาต์พุต"), $t("กะพริบ ตามอินพุต ปิด หรือสั่งจากเว็บ")],
      [$t("ส่งข้อมูล"), $t("HTTPS พร้อมโทเคนของอุปกรณ์ เน็ตหลุดเก็บไว้ 120 ชุดแล้วส่งย้อนหลัง")], [$t("รับผังใหม่"), $t("ดึงจากคลาวด์เอง ไม่ต้องติดตั้งซ้ำ")],
      [$t("อัปเดตเฟิร์มแวร์"), $t("ผ่านคลาวด์ ตรวจ SHA-256 และย้อนกลับเองถ้าต่อคลาวด์ไม่ได้ใน 3 นาที")], [$t("เมื่อขาดคลาวด์"), $t("ปิดเอาต์พุตที่สั่งจากเว็บภายใน 30 วินาที")],
      [$t("เก็บเฉพาะในบอร์ด"), $t("ชื่อและรหัส Wi-Fi โทเคน และ URL")]];
    const mode = (p, x) => (PARTS[p?.type]?.modes || []).find(([m]) => m === x.mode)?.[1] || "";
    const rows = cfg.parts.map((x, i) => {
      const src = cfg.parts[x.view?.part_of ?? i], type = src?.view?.src?.type || src?.type, d = PARTS[type];
      return `<tr><td>${esc(d?.short || d?.name || x.type)}</td><td class="mono">${esc(x.type)}</td><td class="mono">${esc(Object.entries(x.pins).map(([r, g]) => `${r}=${g}`).join("  ") || "-")}</td><td class="mono">${esc(x.keys.join(", ") || "-")}</td><td>${esc(mode({ type }, x))}</td></tr>`;
    });
    box.innerHTML = `${modeSwitchHtml()}<div class="cg-cols">${panel($t("โปรแกรมในบอร์ด"), $t`<div class="ds-table-wrap"><table class="ds-table"><thead><tr><th>ไฟล์</th><th>หน้าที่</th><th>ตำแหน่ง</th><th class="num">ขนาด</th></tr></thead><tbody id="cg-files"><tr><td colspan="4">กำลังโหลด…</td></tr></tbody></table></div>`, `<span id="cg-ver"></span>`)}
      ${panel($t("สิ่งที่โปรแกรมทำ"), `<div class="ds-panel-body"><dl class="cg-facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></div>`)}</div>
      ${panel($t("ค่าตั้งจากผังนี้"), $t`<div class="ds-table-wrap"><table class="ds-table"><thead><tr><th>ชิ้นส่วน</th><th>ไดรเวอร์</th><th>GPIO</th><th>ชื่อค่า</th><th>ทำงานแบบ</th></tr></thead><tbody>${rows.join("") || `<tr><td colspan="5">ยังไม่มีชิ้นส่วน</td></tr>`}</tbody></table></div>`, $t`อ่านทุก ${cfg.read_ms} ms · ส่งทุก ${cfg.send_ms} ms`)}
      ${serialMonitorHtml()}`;
    syncSerialUi();
    const m = await manifest(chip);
    if (!$("cg-files")) return;
    $("cg-files").innerHTML = m ? m.parts.map((p) => `<tr><td class="mono">${esc(p.path)}</td><td>${FILES[p.path] || ""}</td><td class="mono">0x${p.offset.toString(16).toUpperCase()}</td><td class="num">${kb(p.size)}</td></tr>`).join("") : $t`<tr><td colspan="4">อ่านรายการไฟล์ไม่ได้</td></tr>`;
    $("cg-ver").textContent = m ? `${m.name} ${m.version} · ${m.chip}` : "";
  }

  // ---------------- Standalone AI & offline starter code from wiring diagram ----------------
  function langs() {
    if (st.mode === "plc") {
      const brand = B.curPlc().model.brand || "";
      return /^Siemens/.test(brand) ? [["scl", "SCL"]] : [["st", "Structured Text (ST)"], ...(/^Mitsubishi/.test(brand) ? [["il", $t("รายการคำสั่ง (IL)")]] : [])];
    }
    const chip = B.curBoard().def.chip || "";
    if (/^bcm/.test(chip)) return [["py", "Python (gpiozero)"]];
    if (/^(esp32|esp8266|rp2)/.test(chip)) return [["ino", "Arduino C++ (.ino)"], ["upy", "MicroPython (.py)"]];
    return [["ino", "Arduino C++ (.ino)"]];
  }

  /** Every wired part/value of the design (including tagless displays, motors, actuators & raw GPIO pins) */
  function ioList() {
    if (st.mode === "plc") {
      const L = B.curPlc(), design = B.design();
      const addr = new Map(L.toTags(design).map((t) => [`${t.uid}|${t.key}`, t.address]));
      return design.devices.flatMap((d) => (d.tags || []).map((t, i) => {
        const e = L.tagEnd(design, d, i), def = PLC.devices[d.key], v = def.variants[d.variant] || {};
        const at = addr.get(`${d.uid}|${t.key}`) || (e.tp ? e.tp.name : "");
        return { name: t.name, key: t.key, addr: at, io: t.io === "output" || ["y", "ao"].includes(e.pin?.k) ? "output" : "input", type: t.type === "bool" ? "bool" : "number", unit: t.unit || "", note: [def.short || def.name, v.label].filter(Boolean).join(" · ") };
      }));
    }
    const U = B.curBoard();
    const pinStr = (pairs) => pairs.map(([x, h]) => (pairs.length > 1 ? `${I18n.pin(x.name)}=GPIO${h.gpio}` : `GPIO${h.gpio}`)).join(" ");
    const out = [];
    for (const p of st.parts) {
      const d = PARTS[p.type], v = B.variantOf(p);
      if (p.tags?.length) {
        p.tags.forEach((t, i) => {
          const pairs = B.signalPins(p, i).map((x) => [x, U.HEADER.get(p.wires?.[x.name])]).filter(([, h]) => h && h.gpio != null);
          const addr = pinStr(pairs) || (d.fixedGpio != null && U.ledGpio != null ? `GPIO${U.ledGpio}` : "");
          out.push({
            name: t.name, key: t.key, addr,
            pins: pairs.map(([x, h]) => ({ name: x.name, role: x.role, kind: x.kind, gpio: h.gpio })),
            fixedGpio: d.fixedGpio != null ? U.ledGpio : null,
            partType: p.type, activeLow: !!(d.fixedGpio != null ? U.ledLow : v.active_low),
            io: d.modes ? "output" : "input", type: t.type === "bool" ? "bool" : "number", unit: t.unit || "",
            note: `${d.name}${v.active_low ? " · active low" : ""}`,
          });
        });
      } else {
        // Include tagless wired modules (OLED, LCD, Servo, L298N, Stepper, NeoPixel, RTC, etc.) so AI & starter know their pins!
        const pairs = B.pinsOf(p).filter((x) => x.type === "signal").map((x) => [x, U.HEADER.get(p.wires?.[x.name])]).filter(([, h]) => h && h.gpio != null);
        if (!pairs.length) continue;
        const isAct = ["servo", "stepper", "l298n", "a4988", "neopixel", "oled", "lcd1602", "lcd2004", "tft", "epaper", "tm1637"].includes(p.type);
        out.push({
          name: d.short || d.name, key: `${p.type}_${p.uid}`, addr: pinStr(pairs),
          pins: pairs.map(([x, h]) => ({ name: x.name, role: x.role, kind: x.kind, gpio: h.gpio })),
          partType: p.type, activeLow: !!v.active_low,
          io: isAct ? "output" : "input", type: "number", unit: "",
          note: `${d.name}${v.label ? " · " + v.label : ""}`,
        });
      }
    }
    return out;
  }

  /** Instant offline standalone starter code directly matching #builder wiring (no Wi-Fi / no IoT) */
  function buildStarter(lang, io, unit) {
    const wired = io.filter((x) => x.addr);
    const id = (k) => String(k || "pin").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
    const safePy = (k) => String(k || "pin").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (lang === "upy") {
      const lines = [
        `# Standalone MicroPython sketch (No IoT / No Wi-Fi)`,
        `# Board: ${unit}`,
        `from machine import Pin, ADC, I2C`,
        `import time`, ``,
      ];
      const outs = [], ins = [], adcs = [];
      for (const x of wired) {
        const nm = safePy(x.key), p0 = x.pins?.[0], g = p0?.gpio ?? x.fixedGpio;
        if (g == null) { lines.push(`# ${x.name}: ${x.addr} (${x.note})`); continue; }
        if (x.pins?.length > 1) {
          lines.push(`# ${x.name}: ${x.addr} (${x.note})`);
          for (const p of x.pins) lines.push(`${nm}_${safePy(p.name)} = ${p.gpio}`);
        } else if (x.io === "output") {
          lines.push(`${nm} = Pin(${g}, Pin.OUT, value=${x.activeLow ? 1 : 0})  # ${x.name}${x.activeLow ? " (active LOW)" : ""}`);
          outs.push({ nm, x });
        } else if (p0?.kind === "analog") {
          lines.push(`${nm} = ADC(Pin(${g}))  # ${x.name}`);
          adcs.push({ nm, x });
        } else {
          const pull = p0?.kind === "in" ? ", Pin.PULL_UP" : "";
          lines.push(`${nm} = Pin(${g}, Pin.IN${pull})  # ${x.name}`);
          ins.push({ nm, x, pull: !!pull });
        }
      }
      lines.push(``, `print("Ready (${unit})")`);
      lines.push(`while True:`);
      if (ins.length || adcs.length) {
        for (const { nm, pull } of ins) lines.push(`    print("${nm}=", ${pull ? `1 - ${nm}.value()` : `${nm}.value()`})`);
        for (const { nm } of adcs) lines.push(`    print("${nm}=", ${nm}.read_u16())`);
      }
      if (outs.length) {
        const first = outs[0];
        lines.push(`    ${first.nm}.value(0 if ${first.nm}.value() else 1)`);
      }
      lines.push(`    time.sleep(1)`);
      return lines.join("\n") + "\n";
    }
    if (lang === "py") {
      const lines = [`# Standalone Raspberry Pi Python (gpiozero, No IoT)`, `from time import sleep`, `from gpiozero import DigitalInputDevice, DigitalOutputDevice`, ``];
      for (const x of wired) {
        const nm = safePy(x.key), g = x.pins?.[0]?.gpio;
        if (g == null || x.pins?.length > 1) { lines.push(`# ${x.name}: ${x.addr} (${x.note})`); continue; }
        if (x.io === "output") lines.push(`${nm} = DigitalOutputDevice(${g}, active_high=${x.activeLow ? "False" : "True"})  # ${x.name}`);
        else lines.push(`${nm} = DigitalInputDevice(${g}, pull_up=True)  # ${x.name}`);
      }
      lines.push(``, `print("Ready")`, `while True:`, `    sleep(1)`);
      return lines.join("\n") + "\n";
    }
    // Default: Arduino C++ (.ino) — clean, compiling standalone firmware with Serial Monitor test commands
    const hasI2c = wired.some((x) => x.pins?.some((p) => p.kind === "sda" || p.kind === "scl"));
    const sda = wired.flatMap((x) => x.pins || []).find((p) => p.kind === "sda")?.gpio;
    const scl = wired.flatMap((x) => x.pins || []).find((p) => p.kind === "scl")?.gpio;
    const lines = [
      `// Standalone firmware generated from wiring diagram (No IoT / No Wi-Fi)`,
      `// Board: ${unit}`,
      `// Serial Monitor: 115200 baud (type STATUS, <KEY>=1, <KEY>=0)`,
      ...(hasI2c ? [`#include <Wire.h>`] : []),
      ``,
    ];
    const outs = [], ins = [], adcs = [];
    for (const x of wired) {
      const k = id(x.key), p0 = x.pins?.[0], g = p0?.gpio ?? x.fixedGpio;
      if (x.pins?.length > 1) {
        lines.push(`// ${x.name} (${x.note}): ${x.addr}`);
        for (const p of x.pins) lines.push(`#define PIN_${k}_${id(p.name)} ${p.gpio}`);
      } else if (g != null) {
        lines.push(`#define PIN_${k} ${g}  // ${x.name} (${x.io}${x.activeLow ? ", active LOW" : ""})`);
        if (x.io === "output") outs.push({ k, x });
        else if (p0?.kind === "analog") adcs.push({ k, x });
        else ins.push({ k, x, pullup: p0?.kind === "in" });
      }
    }
    lines.push(``, `void setOut(int pin, bool on, bool activeLow) {`, `  digitalWrite(pin, activeLow ? !on : on);`, `}`, ``);
    lines.push(`void setup() {`, `  Serial.begin(115200);`, `  delay(200);`);
    if (hasI2c) lines.push(sda != null && scl != null ? `  Wire.begin(${sda}, ${scl});` : `  Wire.begin();`);
    for (const { k, x } of outs) {
      lines.push(`  pinMode(PIN_${k}, OUTPUT);`);
      lines.push(`  setOut(PIN_${k}, false, ${x.activeLow ? "true" : "false"});`);
    }
    for (const { k, pullup } of ins) lines.push(`  pinMode(PIN_${k}, ${pullup ? "INPUT_PULLUP" : "INPUT"});`);
    lines.push(`  Serial.println("READY: ${unit}");`);
    lines.push(`}`, ``);
    lines.push(`void printStatus() {`, `  Serial.print("STATUS");`);
    for (const { k, x, pullup } of ins) lines.push(`  Serial.print(" ${x.key}="); Serial.print(${pullup ? `!digitalRead(PIN_${k})` : `digitalRead(PIN_${k})`});`);
    for (const { k, x } of adcs) lines.push(`  Serial.print(" ${x.key}="); Serial.print(analogRead(PIN_${k}));`);
    for (const { k, x } of outs) lines.push(`  Serial.print(" ${x.key}="); Serial.print(${x.activeLow ? `!digitalRead(PIN_${k})` : `digitalRead(PIN_${k})`});`);
    lines.push(`  Serial.println();`, `}`, ``);
    lines.push(`unsigned long lastPrint = 0;`, `void loop() {`);
    lines.push(`  if (Serial.available()) {`, `    String cmd = Serial.readStringUntil('\\n');`, `    cmd.trim();`);
    lines.push(`    if (cmd.equalsIgnoreCase("STATUS")) printStatus();`);
    for (const { k, x } of outs) {
      lines.push(`    else if (cmd.equalsIgnoreCase("${x.key}=1") || cmd.equalsIgnoreCase("${x.key} ON")) { setOut(PIN_${k}, true, ${x.activeLow ? "true" : "false"}); printStatus(); }`);
      lines.push(`    else if (cmd.equalsIgnoreCase("${x.key}=0") || cmd.equalsIgnoreCase("${x.key} OFF")) { setOut(PIN_${k}, false, ${x.activeLow ? "true" : "false"}); printStatus(); }`);
    }
    lines.push(`  }`, `  if (millis() - lastPrint >= 1000) { lastPrint = millis(); printStatus(); }`, `}`);
    return lines.join("\n") + "\n";
  }

  const PROBLEM = {
    reserved: (x) => $t`ใช้พื้นที่คำสั่งของระบบ ห้ามใช้: ${x}`, unknown: (x) => $t`ใช้ขาที่ไม่มีในแบบ: ${x}`, unused: (x) => $t`เอาต์พุตที่โปรแกรมไม่ได้ใช้: ${x}`,
    double: (x) => $t`สั่งเอาต์พุตเดียวกันหลายที่: ${x}`, empty: () => $t("AI ไม่ได้ส่งโปรแกรมกลับมา"),
  };
  function drawResult() {
    const r = kept[unitId()], out = $("cg-out");
    if (!out) return;
    $("cg-copy").disabled = $("cg-file").disabled = !r?.code;
    if ($("cg-upy-up")) $("cg-upy-up").disabled = !r?.code || uploading || !window.AiotFlasher?.supported();
    $("cg-by").textContent = r?.model ? `${r.model} · ${new Date(r.at).toLocaleString(I18n.locale, { hour12: false })}` : "";
    if (out.value !== (r?.code || "")) out.value = r?.code || "";
    out.classList.toggle("empty", !r?.code);
    $("cg-check").innerHTML = !r ? "" : (r.problems?.length ? r.problems.map((p) => `<li class="${["reserved", "empty"].includes(p.kind) ? "error" : "warn"}">${esc((PROBLEM[p.kind] || ((x) => x))(p.items.join(", ")))}</li>`).join("") : st.mode === "plc" ? $t`<li class="ok">ขาตรงกับแบบ ไม่มีเอาต์พุตซ้ำ</li>` : "")
      + (r.notes || []).map((x) => `<li>${esc(x)}</li>`).join("") + $t`<li class="warn">ตรวจขาและแรงดันให้ตรงก่อนอัปโหลดลงบอร์ดจริง</li>`;
  }

  function uploadBarHtml(lang) {
    if (st.mode === "plc") return "";
    const usbOk = !!window.AiotFlasher?.supported();
    const isEsp = /^esp32/.test(B.curBoard()?.def?.chip || "");
    if (lang === "upy") {
      return $t`<div class="cg-upbar">
        <button class="ds-btn sm primary" type="button" id="cg-upy-up"${usbOk ? "" : " disabled"}>อัปโหลด main.py ลงบอร์ด (USB)</button>
        <span class="ds-hint">ส่งโค้ด MicroPython ลงบอร์ดผ่านพอร์ต COM ทันที แล้วดูผลใน Serial Monitor ด้านล่าง</span>
      </div><progress id="cg-up-bar" max="1" value="0" hidden></progress><p class="ds-hint" id="cg-up-msg" role="status"></p>`;
    }
    if (lang === "ino" && isEsp) {
      return $t`<div class="cg-upbar">
        <label class="ds-btn sm primary cg-bin-btn${usbOk ? "" : " is-off"}"><input type="file" id="cg-bin-file" accept=".bin" hidden${usbOk ? "" : " disabled"}>แฟลชไฟล์ .bin ลงบอร์ด (USB)</label>
        <select id="cg-bin-off" class="ds-select" aria-label="ตำแหน่งหน่วยความจำ">
          <option value="0x10000">App .bin (0x10000)</option>
          <option value="0x0">Merged .bin (0x0)</option>
        </select>
        <span class="ds-hint">เบราว์เซอร์แฟลชไฟล์ .bin ลง ESP32 ผ่าน USB ได้ทันที (หรือบันทึก .ino ไปคอมไพล์ใน Arduino IDE)</span>
      </div><progress id="cg-up-bar" max="1" value="0" hidden></progress><p class="ds-hint" id="cg-up-msg" role="status"></p>`;
    }
    return $t`<div class="cg-upbar"><span class="ds-hint">บันทึกไฟล์ไปเปิดคอมไพล์ในโปรแกรมของบอร์ด แล้วเสียบ COM ดูค่าสดใน Serial Monitor ด้านล่างได้ทันที</span></div>`;
  }

  function drawAi() {
    const io = ioList(), wired = io.filter((x) => x.addr), r = kept[unitId()], list = langs();
    const curLang = $("cg-lang") && drawnFor === unitId() ? $("cg-lang").value : (list.some(([k]) => k === r?.lang) ? r.lang : list[0][0]);
    const asked = $("cg-ask") && drawnFor === unitId() ? $("cg-ask").value : r?.request || "";
    const focus = document.activeElement?.id === "cg-ask" ? [$("cg-ask").selectionStart, $("cg-ask").selectionEnd] : null;
    const isPlc = st.mode === "plc";
    box.innerHTML = `${modeSwitchHtml()}<div class="cg-cols ai"><section class="ds-panel"><div class="ds-panel-head"><h2>${isPlc ? $t("ร่างโปรแกรม PLC ด้วย AI") : $t("เขียนโค้ดอิสระจากผังวงจร (ไม่ใช้ IoT)")}</h2></div>
        <div class="ds-panel-body bd-form">
          <label>${$t("ภาษาของโปรแกรม")} <select id="cg-lang">${list.map(([k, t]) => `<option value="${k}"${k === curLang ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
          <label>${$t("โมเดล AI")} <select id="cg-model" data-ai-model></select></label>
          <label>${$t("ให้โปรแกรมทำอะไร")} <textarea id="cg-ask" rows="5" maxlength="2000" placeholder="${esc(isPlc ? $t("เช่น กดปุ่ม Start เปิดมอเตอร์ กด Stop หยุด…") : $t("เช่น กดปุ่มแล้วเปิดรีเลย์ 5 วินาที หรืออ่านอุณหภูมิเกิน 35°C ให้เปิดพัดลม และพิมพ์ค่าออก Serial…"))}">${esc(asked)}</textarea></label>
          <div class="ds-btn-row">
            <button class="ds-btn primary" type="button" id="cg-go">${$t("ร่างโค้ดด้วย AI")}</button>
            ${isPlc ? "" : `<button class="ds-btn" type="button" id="cg-starter">${$t("สร้างโครงโค้ดจากผัง")}</button>`}
          </div>
          <p class="ds-hint" id="cg-msg" role="status"></p>
        </div>
        <div class="cg-io"><h3>${$t("อุปกรณ์และขาจากผังวงจร")} <span>${wired.length}/${io.length}</span></h3><table class="ds-table"><tbody>${io.map((x) => `<tr><td class="mono">${esc(x.addr || "–")}</td><td>${esc(x.name)}</td><td>${x.io === "output" ? "Output" : "Input"}</td></tr>`).join("") || $t`<tr><td>ยังไม่มีอุปกรณ์บนผัง · <a href="#pins">ตั้งขา</a> หรือ <a href="#builder">ต่อวงจร</a></td></tr>`}</tbody></table></div></section>
      <section class="ds-panel cg-result"><div class="ds-panel-head"><h2>${$t("โปรแกรม")}</h2><span class="ds-hint" id="cg-by"></span><div class="ds-panel-tools"><button class="ds-btn sm" type="button" id="cg-copy">${$t("คัดลอก")}</button><button class="ds-btn sm" type="button" id="cg-file">${$t("บันทึกเป็นไฟล์")}</button></div></div>
        <textarea id="cg-out" class="cg-editor" spellcheck="false" aria-label="${esc($t("โค้ดโปรแกรม"))}" placeholder="${esc($t("กด สร้างโครงโค้ดจากผัง หรือ ร่างโค้ดด้วย AI เพื่อให้สร้างโค้ดตามขาที่ต่อไว้"))}"></textarea>
        ${uploadBarHtml(curLang)}
        <ul class="bd-check" id="cg-check"></ul></section></div>
      ${serialMonitorHtml()}`;
    if (focus) { $("cg-ask").focus(); $("cg-ask").setSelectionRange(...focus); }
    drawnFor = unitId();
    window.AiModels?.fill($("cg-model"));
    const whyAi = !window.Project?.sb || !window.Project.id ? $t("เข้าสู่ระบบและเลือกโปรเจกต์ก่อน (หรือกด สร้างโครงโค้ดจากผัง ได้ทันที)") : !B.canEng() ? $t("ร่างโค้ดด้วย AI ได้เฉพาะ Engineer ขึ้นไป") : !wired.length ? $t("ยังไม่มีอุปกรณ์ที่ต่อขาแล้ว") : "";
    $("cg-go").disabled = !!whyAi || busy;
    if ($("cg-starter")) $("cg-starter").disabled = !wired.length;
    $("cg-msg").textContent = busy ? $t("AI กำลังร่าง… อาจใช้เวลาถึง 2 นาที") : whyAi;
    drawResult();
    syncSerialUi();
  }

  function saveKept(id, entry) {
    kept[id] = entry;
    for (const k of Object.keys(kept).sort((a, b) => kept[b].at - kept[a].at).slice(10)) delete kept[k];
    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage full */ }
  }

  const EXT = { st: "st", scl: "scl", il: "il", ino: "ino", upy: "py", py: "py" };
  async function ask() {
    const id = unitId(), request = $("cg-ask").value.trim(), lang = $("cg-lang").value;
    if (request.length < 5) { $("cg-msg").textContent = $t("บอกสิ่งที่ให้โปรแกรมทำก่อน"); $("cg-ask").focus(); return; }
    busy = true; $("cg-go").disabled = true; $("cg-msg").textContent = $t("AI กำลังร่าง… อาจใช้เวลาถึง 2 นาที");
    let msg = "";
    try {
      const io = ioList().filter((x) => x.addr).map(({ name, key, addr, io: dir, type, unit, note }) => ({ name, key, addr, io: dir, type, unit, note }));
      const { data, error } = await window.Project.sb.functions.invoke("copilot", { body: { action: "code", project_id: window.Project.id, plc: st.mode === "plc", unit: unitName(), lang, request, io, model: window.AiModels?.value || null, ui: I18n.lang } });
      if (error) msg = window.functionError ? await window.functionError(error) : error.message;
      else if (!data?.code) msg = data?.answer !== undefined ? $t("คลาวด์ยังเป็นรุ่นเก่า ยังไม่มีการร่างโปรแกรม") : data?.error || PROBLEM.empty();
      else saveKept(id, { code: String(data.code), notes: data.notes || [], problems: data.problems || [], model: data.model || "AI", lang, request, at: Date.now() });
    } catch (e) { msg = e.message; }
    busy = false;
    if (!shown() || !$("cg-go")) return;
    $("cg-go").disabled = false; $("cg-msg").textContent = msg;
    drawResult();
  }

  async function uploadUpy() {
    const code = $("cg-out")?.value || "";
    if (!code.trim() || uploading) return;
    uploading = true;
    const bar = $("cg-up-bar"), msg = $("cg-up-msg");
    if (bar) { bar.hidden = false; bar.value = 0; }
    if (msg) msg.textContent = $t("กำลังเตรียมพอร์ต USB…");
    try {
      await disconnectSerial();
      const port = ser.port || await window.AiotFlasher.requestPort();
      ser.port = port;
      await window.AiotFlasher.uploadMicroPython(port, code, {
        baudRate: ser.baud || 115200,
        log: (t) => { if (msg) msg.textContent = t; serPush(t); },
        progress: (x) => { if (bar) bar.value = x; },
      });
      DS.toast($t("อัปโหลด main.py ลงบอร์ดสำเร็จ"), "ok", 6000);
      await connectSerial(port);
    } catch (err) {
      const m = err?.name === "NotFoundError" ? $t("ไม่ได้เลือกพอร์ต USB") : (err?.message || String(err));
      if (msg) msg.textContent = m;
      if (err?.name !== "NotFoundError") DS.toast(m, "error", 7000);
    } finally {
      uploading = false;
      if (bar) bar.hidden = true;
      drawResult();
    }
  }

  async function uploadBin(file) {
    if (!file || uploading) return;
    uploading = true;
    const bar = $("cg-up-bar"), msg = $("cg-up-msg");
    const address = Number($("cg-bin-off")?.value || 0x10000);
    if (bar) { bar.hidden = false; bar.value = 0; }
    if (msg) msg.textContent = $t("กำลังเตรียมพอร์ต USB…");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await disconnectSerial();
      const port = await window.AiotFlasher.requestPort();
      ser.port = port;
      await window.AiotFlasher.flashBin(port, bytes, {
        address, chip: B.curBoard()?.def?.chip || "",
        log: (t) => { if (msg) msg.textContent = t; serPush(t); },
        progress: (x) => { if (bar) bar.value = x; },
      });
      DS.toast($t("แฟลชไฟล์ลงบอร์ดสำเร็จ"), "ok", 6000);
      await connectSerial(port);
    } catch (err) {
      const m = err?.name === "NotFoundError" ? $t("ไม่ได้เลือกพอร์ต USB") : (err?.message || String(err));
      if (msg) msg.textContent = m;
      if (err?.name !== "NotFoundError") DS.toast(m, "error", 7000);
    } finally {
      uploading = false;
      if (bar) bar.hidden = true;
      if ($("cg-bin-file")) $("cg-bin-file").value = "";
    }
  }

  box.addEventListener("change", (e) => {
    if (e.target.id === "cg-lang") { drawAi(); return; }
    if (e.target.id === "cg-bin-file" && e.target.files?.[0]) { uploadBin(e.target.files[0]); return; }
    if (e.target.id === "cg-ser-baud") { ser.baud = Number(e.target.value) || 115200; return; }
    if (e.target.id === "cg-ser-eol") { ser.eol = { lf: "\n", crlf: "\r\n", none: "" }[e.target.value] ?? "\n"; return; }
  });
  box.addEventListener("input", (e) => {
    if (e.target.id === "cg-out") {
      const id = unitId(), prev = kept[id] || { notes: [], problems: [], lang: $("cg-lang")?.value || "ino", request: $("cg-ask")?.value || "" };
      saveKept(id, { ...prev, code: e.target.value, model: prev.model || $t("แก้ไขเอง"), at: Date.now() });
      $("cg-copy").disabled = $("cg-file").disabled = !e.target.value;
      if ($("cg-upy-up")) $("cg-upy-up").disabled = !e.target.value || uploading || !window.AiotFlasher?.supported();
    }
  });
  box.addEventListener("submit", async (e) => {
    if (e.target.id !== "cg-ser-form") return;
    e.preventDefault();
    const inp = $("cg-ser-in"), txt = inp?.value ?? "";
    if (!ser.session || ser.session.closed) return;
    try {
      await ser.session.write(txt + ser.eol);
      serPush(`> ${txt}`);
      inp.value = "";
    } catch (err) {
      DS.toast(err?.message || String(err), "error");
    }
  });
  box.addEventListener("click", async (e) => {
    const modeBtn = e.target.closest("[data-cg-mode]");
    if (modeBtn) { iotMode = modeBtn.dataset.cgMode; render(); return; }
    const id = unitId(), r = kept[id];
    if (e.target.id === "cg-go") { ask(); return; }
    if (e.target.id === "cg-starter") {
      const lang = $("cg-lang").value, code = buildStarter(lang, ioList(), unitName());
      saveKept(id, { code, notes: [$t("สร้างโครงโค้ดอิสระจากผังวงจร (ไม่ใช้ Wi-Fi / ไม่ต่อคลาวด์)")], problems: [], model: $t("โครงโค้ดจากผัง"), lang, request: $("cg-ask")?.value || "", at: Date.now() });
      drawResult();
      DS.toast($t("สร้างโครงโค้ดจากผังแล้ว"), "ok");
      return;
    }
    if (e.target.id === "cg-upy-up") { uploadUpy(); return; }
    if (e.target.id === "cg-copy" && r) { try { await navigator.clipboard.writeText(r.code); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch { DS.toast($t("คัดลอกไม่ได้ เลือกข้อความแล้วกด Ctrl+C"), "error"); } return; }
    if (e.target.id === "cg-file" && r) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.code], { type: "text/plain" })); a.download = `${unitName().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "program"}.${EXT[r.lang] || "txt"}`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    if (e.target.id === "cg-ser-connect") { if (ser.session && !ser.session.closed) disconnectSerial(); else connectSerial(); return; }
    if (e.target.id === "cg-ser-rst" && ser.session) { await ser.session.restart(); serPush($t("--- รีเซ็ตบอร์ดแล้ว ---")); return; }
    if (e.target.id === "cg-ser-clr") { ser.lines.length = 0; if ($("cg-ser-log")) $("cg-ser-log").textContent = ""; return; }
    if (e.target.id === "cg-ser-copy") { try { await navigator.clipboard.writeText(ser.lines.join("\n")); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch { DS.toast($t("คัดลอกไม่ได้"), "error"); } return; }
  });

  function render() {
    if (!shown()) return;
    if (B.unitKind() === "iot" && iotMode === "aiotnode") drawBoard(); else drawAi();
  }
  B.onChange(render);
  window.addEventListener("shell:page", (e) => { if (e.detail.key === "code") render(); });
  window.addEventListener("plc:role", render);
  window.addEventListener("plc:logout", () => { disconnectSerial(); setTimeout(render, 0); });
  window.CodePage = { ioList, langs, buildStarter, render, kept };        // for tests
})();
