/* Install AiotNode on an ESP32 from the browser (Chrome / Edge on a computer: Web Serial).
 *   1. flash()          asks the chip what it is and writes the prebuilt firmware made for that chip with esptool-js
 *                       (web/firmware/aiotnode/ = classic ESP32, every other chip has a folder in it). Nothing is written
 *                       when the board is not the chip of the design, has too little flash, or a file arrived damaged.
 *   2. writeSettings()  restarts the board, waits until it answers and types "set ssid / set pass / set token / set url /
 *                       reload" into its Serial port, the same commands a person types in the Serial Monitor. Settings
 *                       live in the board (NVS). The Wi-Fi password goes from this page straight to the board over USB:
 *                       it is never sent to the server and never kept on the page.
 * Flashing the app does not erase the board's saved settings (NVS), so "firmware only" keeps Wi-Fi and token.
 * Boards have a USB-serial chip (the port stays while the ESP32 restarts) or USB inside the ESP32 (the port may go away
 * and come back, also as another port object): openRun() carries on over such a break.
 * window.AiotFlasher = { supported, requestPort, flash, writeSettings, monitor, chipKey }
 */
(() => {
  "use strict";
  const ESPTOOL = "https://cdn.jsdelivr.net/npm/esptool-js@0.7.1/bundle.js";
  const BAUD_FLASH = 460800, BAUD_RUN = 115200;
  const CHIPS = { esp32: "ESP32", esp32s2: "ESP32-S2", esp32s3: "ESP32-S3", esp32c3: "ESP32-C3", esp32c5: "ESP32-C5", esp32c6: "ESP32-C6" };   // tools/build_aiotnode_web.py
  const FLASH_KB = 4096;                    // the partition tables need 4 MB
  const ESPRESSIF = 0x303A, USB_JTAG = 0x1001;   // USB vendor of Espressif, product number of the port inside C3/S3/C5/C6
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const supported = () => typeof navigator !== "undefined" && "serial" in navigator;

  async function requestPort() {
    if (!supported()) throw new Error($t("เบราว์เซอร์นี้ต่อ USB ไม่ได้ ใช้ Chrome หรือ Edge บนคอมพิวเตอร์"));
    // no filter: CP210x, CH340/CH9102, FTDI and Espressif's own USB, and some boards carry their maker's number
    return navigator.serial.requestPort({});
  }

  // ---------------- firmware files ----------------
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  async function loadFirmware(chip) {
    const at = "firmware/aiotnode/" + (chip === "esp32" ? "" : chip + "/"), name = CHIPS[chip];
    const r = await fetch(at + "manifest.json", { cache: "no-store" });
    if (!r.ok) throw new Error($t`ยังไม่มีไฟล์เฟิร์มแวร์สำหรับ ${name} บนเว็บ`);
    const manifest = await r.json(), files = [];
    for (const p of manifest.parts) {
      const b = await fetch(at + p.path, { cache: "no-store" });
      if (!b.ok) throw new Error($t("โหลดไฟล์เฟิร์มแวร์ไม่ได้: ") + p.path);
      const data = new Uint8Array(await b.arrayBuffer());
      if (p.sha256 && globalThis.crypto?.subtle && hex(await crypto.subtle.digest("SHA-256", data)) !== p.sha256) throw new Error($t`ไฟล์เฟิร์มแวร์ ${p.path} เสียหาย โหลดหน้าเว็บใหม่แล้วลองอีกครั้ง`);
      files.push({ data, address: Number(p.offset) });
    }
    return { manifest, files };
  }

  /** Key of CHIPS for what esptool-js found ("ESP32-C3"; "ESP8685 (QFN28)" is a C3, "ESP32-S0WD" a classic ESP32), else null. */
  function chipKey(name, description) {
    const n = String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (n) return CHIPS[n] ? n : null;
    const d = String(description || "").toUpperCase(), m = /ESP32-?(C61|S31|S2|S3|C2|C3|C5|C6|H21|H2|H4|P4)/.exec(d);
    const key = m ? "esp32" + m[1].toLowerCase() : /^ESP868[56]/.test(d) ? "esp32c3" : /^ESP32/.test(d) ? "esp32" : "";
    return CHIPS[key] ? key : null;
  }

  async function loadEsptool() { return await import(ESPTOOL); }

  /** Writes the firmware. chip = the chip of the design, log(text) for progress lines, progress(0..1).
   *  Returns { chip, version, known }: known = ports that were there before, for writeSettings(). */
  async function flash(port, { chip = "", log = () => {}, progress = () => {} } = {}) {
    const { ESPLoader, Transport } = await loadEsptool();
    let firmware = CHIPS[chip] ? await loadFirmware(chip) : null;   // before the board is stopped
    const known = await granted();
    const transport = new Transport(port, false);
    const terminal = { clean() {}, writeLine: (t) => log(String(t)), write: () => {} };
    const loader = new ESPLoader({ transport, baudrate: BAUD_FLASH, terminal });
    let connected = false;
    try {
      let description;
      try { description = String(await loader.main()); } catch (e) {
        const m = e?.message || String(e);
        throw new Error(/open/i.test(m) ? $t("เปิดพอร์ต USB ไม่ได้ ปิดโปรแกรมอื่นที่ใช้พอร์ตนี้อยู่แล้วทำใหม่") : $t`ต่อกับบอร์ดไม่ได้ (${m}) · กดปุ่ม BOOT ค้าง กด RESET หนึ่งครั้ง ปล่อย BOOT แล้วทำใหม่`);
      }
      connected = true;
      const found = chipKey(loader.chip?.CHIP_NAME, description);
      log($t("พบชิป: ") + description);
      if (!found) throw new Error($t`ยังไม่มีเฟิร์มแวร์ AiotNode สำหรับ ${loader.chip?.CHIP_NAME || description}`);
      if (chip && found !== chip) throw new Error($t`บอร์ดที่เสียบอยู่เป็น ${CHIPS[found]} แต่ผังนี้ออกแบบสำหรับ ${CHIPS[chip] || chip} เลือกบอร์ดบนผังให้ตรงกันก่อน`);
      let size = 0;
      try { size = Number(await loader.getFlashSize?.()) || 0; } catch (e) { /* not known: the write itself will tell */ }
      if (size && size < FLASH_KB) throw new Error($t`แฟลชของบอร์ดนี้มี ${size / 1024} MB ต้องใช้ ${FLASH_KB / 1024} MB ขึ้นไป`);
      firmware ||= await loadFirmware(found);
      const { manifest, files } = firmware, total = files.reduce((s, f) => s + f.data.length, 0);
      const before = files.map((f, i) => files.slice(0, i).reduce((s, x) => s + x.data.length, 0));
      log($t`เฟิร์มแวร์ ${manifest.name} ${manifest.version} สำหรับ ${CHIPS[found]} (${(total / 1024).toFixed(0)} KB)`);
      await loader.writeFlash({
        fileArray: files, flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
        reportProgress: (i, sent, of) => progress(Math.min(1, (before[i] + files[i].data.length * (of ? sent / of : 0)) / total)),
      });
      progress(1);
      log($t("เขียนเฟิร์มแวร์เสร็จ"));
      return { chip: found, version: manifest.version, known };
    } finally {
      if (connected) try { await loader.after("hard_reset"); } catch (e) { /* the board is restarted below or by hand */ }
      try { await transport.disconnect(); } catch (e) { /* already closed */ }
    }
  }

  // ---------------- run-time serial (115200) ----------------
  const granted = async () => (await navigator.serial.getPorts?.()) || [];
  const usbOf = (port) => port.getInfo?.() || {};
  const inside = (port) => usbOf(port).usbVendorId === ESPRESSIF;   // USB of the ESP32 itself, no USB-serial chip

  /** Opens the port, waiting up to `wait` ms for a board that is coming back. Only a port with USB inside the ESP32 that was not
   *  there before (`known`) may take its place: never another board that happens to be connected. */
  async function openPort(port, known, wait) {
    const end = Date.now() + wait;
    for (;;) {
      const back = inside(port) ? (await granted()).filter((p) => p !== port && !known.includes(p) && inside(p)) : [];
      let error;
      for (const p of [port, ...back]) {
        try { if (!p.readable) await p.open({ baudRate: BAUD_RUN }); return p; } catch (e) { error = e; }
      }
      if (Date.now() >= end) throw new Error(/lost|failed/i.test(error?.message) ? $t("เปิดพอร์ต USB ไม่ได้ ถอดแล้วเสียบสาย USB ใหม่ หรือปิดโปรแกรมอื่นที่ใช้พอร์ตนี้อยู่") : error?.message || String(error));
      await sleep(250);
    }
  }

  async function openRun(port, { known = null, wait = 0 } = {}) {
    const enc = new TextEncoder(), before = known || await granted();
    const io = { lines: [], port, lost: false };
    let reader, writer, pump, closing = false;
    // Both lines in one call: Windows passes DTR on only together with RTS.
    const signals = async (dtr, rts) => { try { await io.port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }); } catch (e) { /* a port without these lines */ } };
    /** The lines while the board runs. USB inside C3/S3/C5/C6: off, else its next restart could end in upload mode. The S2 sends
     *  text only to a computer that says it is ready (DTR). */
    const idle = async () => { if (inside(io.port)) await (usbOf(io.port).usbProductId === USB_JTAG ? signals(false, false) : signals(true, true)); };

    async function open(ms) {
      io.port = await openPort(io.port, before, ms);
      await idle();
      const dec = new TextDecoder();
      let buf = "";
      reader = io.port.readable.getReader();
      writer = io.port.writable.getWriter();
      writer.closed.catch(() => {});
      io.lost = false;
      pump = (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) io.lines.push(buf.slice(0, i).replace(/\r$/, ""));
          }
        } catch (e) { /* the port went away */ }
        if (!closing) io.lost = true;
      })();
    }
    async function release() {
      closing = true;
      try { await reader?.cancel(); } catch (e) { /* ignore */ }
      await pump;
      try { reader?.releaseLock(); } catch (e) { /* ignore */ }
      try { writer?.releaseLock(); } catch (e) { /* ignore */ }
      try { await io.port.close(); } catch (e) { /* ignore */ }
      closing = false;
    }

    io.close = release;
    io.alive = async (ms = 5000) => { if (io.lost) { await release(); await open(ms); } };
    io.write = async (text) => {
      for (let i = 0; ; i++) {
        await io.alive();
        try { await writer.write(enc.encode(text)); return; } catch (e) { if (i) throw e; io.lost = true; }
      }
    };
    /** Restarts the board through DTR/RTS as the upload tools do: off (forgets a wish for upload mode), EN low, off. */
    io.restart = async () => {
      await io.alive();
      await signals(false, false);
      await sleep(60);
      await signals(false, true);
      await sleep(120);
      await signals(false, false);
      await idle();
    };
    io.waitFor = async (re, ms, from = 0) => {
      const end = Date.now() + ms;
      for (;;) {
        const k = io.lines.findIndex((l, n) => n >= from && re.test(l));
        if (k >= 0) return io.lines[k];
        if (Date.now() > end) return null;
        if (io.lost) try { await io.alive(Math.max(0, end - Date.now())); } catch (e) { return null; }
        await sleep(80);
      }
    };
    await open(wait);
    return io;
  }

  const HELLO = /AiotNode|AiotClient/;
  /** Restarts the board and returns the line with its name. The text of the start may be missed on USB inside the ESP32: ask. */
  async function hello(io) {
    await io.restart();
    for (let i = 0; i < 5; i++) {
      const line = await io.waitFor(HELLO, i ? 2000 : 3500);
      if (line) return line;
      try { await io.write("\nnode\n"); } catch (e) { /* not back yet */ }
    }
    throw new Error($t("บอร์ดไม่ตอบ กดปุ่ม RESET (EN) บนบอร์ดหนึ่งครั้ง แล้วกด “ตั้งค่าอย่างเดียว” และเลือกพอร์ตของบอร์ดอีกครั้ง"));
  }

  /** Types the settings into the board. s = { ssid, pass, token, url } (empty values are skipped; token may be an async
   *  function, called only when the board has answered). known = result of flash(). */
  async function writeSettings(port, s, { log = () => {}, known = null } = {}) {
    const io = await openRun(port, { known, wait: known ? 8000 : 0 });
    try {
      log($t("บอร์ดพร้อม: ") + (await hello(io)).replace(/[=]{3}/g, "").trim());
      await sleep(600);
      const values = { ...s, token: typeof s.token === "function" ? await s.token() : s.token };
      for (const key of ["url", "token", "ssid", "pass"]) {
        const v = String(values[key] ?? "").trim();
        if (!v) continue;
        if (/[\r\n]/.test(v)) throw new Error($t`ค่า ${key} มีขึ้นบรรทัดใหม่`);
        const from = io.lines.length;
        await io.write(`set ${key} ${v}\n`);
        const ok = await io.waitFor(new RegExp(`บันทึก ${key} แล้ว|โทเคนต้อง|ใช้ได้:`), 4000, from);
        if (!ok || !ok.includes("บันทึก")) throw new Error($t`บอร์ดไม่รับค่า ${key}: ${ok || $t("ไม่ตอบ")}`);
        log($t`บันทึก ${key === "pass" ? $t("รหัส Wi-Fi") : key === "token" ? $t("โทเคน") : key === "ssid" ? $t("ชื่อ Wi-Fi") : "URL"} ลงบอร์ดแล้ว`);
        await sleep(150);
      }
      const from = io.lines.length;
      await io.write("reload\n");
      return await watch(io, log, 40000, from);
    } finally {
      await io.close();
    }
  }

  // Follows the board until it reaches the cloud (or time runs out): Wi-Fi, settings fetched, first batch sent.
  async function watch(io, log, ms, from) {
    const end = Date.now() + ms;
    let at = from;
    const res = { wifi: false, config: false, sent: false, error: "" };
    while (Date.now() < end && !(res.sent && res.config)) {
      await sleep(250);
      try { await io.alive(2000); } catch (e) { continue; }
      for (; at < io.lines.length; at++) {
        const l = io.lines[at];
        if (/ใช้ค่าตั้งเวอร์ชัน/.test(l)) { res.config = true; log(l.replace(/^\[node\]\s*/, "")); }
        else if (/\[aiot\] ส่ง \d+/.test(l)) { res.sent = true; res.wifi = true; log($t("ส่งข้อมูลขึ้นคลาวด์สำเร็จ")); }
        else if (/ออกแบบไว้สำหรับชิป|อ่านค่าตั้งไม่ได้|ถูกปฏิเสธ|unauthorized|\b40[13]\b/.test(l)) { res.error = l; log(l); }
        else if (/wifi\s*:\s*\d+\.\d+/.test(l)) res.wifi = true;
      }
    }
    return res;
  }

  /** Shows the board's Serial for `ms` (lines go to log); used by "ดูสถานะบอร์ด". The board is restarted only when it does not answer. */
  async function monitor(port, { log = () => {}, ms = 15000, known = null } = {}) {
    const io = await openRun(port, { known, wait: known ? 8000 : 0 });
    try {
      await io.write("\nshow\nnode\n");
      const begin = Date.now();
      let at = 0, again = false;
      while (Date.now() < begin + ms) {
        await sleep(200);
        for (; at < io.lines.length; at++) log(io.lines[at]);
        if (!at && !again && Date.now() > begin + 3000) {
          again = true;
          log($t("บอร์ดยังไม่ตอบ: เริ่มบอร์ดใหม่"));
          await io.restart();
          await sleep(2500);
          await io.write("\nshow\nnode\n");
        }
        try { await io.alive(2000); } catch (e) { /* not back yet */ }
      }
      if (!at) log($t("บอร์ดไม่ตอบ กดปุ่ม RESET (EN) บนบอร์ด หรือติดตั้งเฟิร์มแวร์ AiotNode ก่อน"));
    } finally {
      await io.close();
    }
  }

  /** Flashes a user-supplied compiled .bin directly to an ESP32 over USB (Web Serial + esptool-js). */
  async function flashBin(port, bytes, { address = 0x10000, chip = "", eraseAll = false, log = () => {}, progress = () => {} } = {}) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    if (!data.length) throw new Error($t("ไฟล์ .bin ว่างเปล่า"));
    const { ESPLoader, Transport } = await loadEsptool();
    const transport = new Transport(port, false);
    const terminal = { clean() {}, writeLine: (t) => log(String(t)), write: () => {} };
    const loader = new ESPLoader({ transport, baudrate: BAUD_FLASH, terminal });
    let connected = false;
    try {
      let description;
      try { description = String(await loader.main()); } catch (e) {
        const m = e?.message || String(e);
        throw new Error(/open/i.test(m) ? $t("เปิดพอร์ต USB ไม่ได้ ปิดโปรแกรมอื่นที่ใช้พอร์ตนี้อยู่แล้วทำใหม่") : $t`ต่อกับบอร์ดไม่ได้ (${m}) · กดปุ่ม BOOT ค้าง กด RESET หนึ่งครั้ง ปล่อย BOOT แล้วทำใหม่`);
      }
      connected = true;
      const found = chipKey(loader.chip?.CHIP_NAME, description);
      log($t("พบชิป: ") + description);
      if (chip && found && found !== chip) log($t`คำเตือน: บอร์ดเป็น ${CHIPS[found]} (ผังเลือก ${CHIPS[chip] || chip})`);
      log($t`กำลังเขียนไฟล์ ${(data.length / 1024).toFixed(0)} KB ที่ 0x${Number(address).toString(16).toUpperCase()}…`);
      await loader.writeFlash({
        fileArray: [{ data, address: Number(address) }],
        flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: !!eraseAll, compress: true,
        reportProgress: (_i, sent, of) => progress(Math.min(1, of ? sent / of : 0)),
      });
      progress(1);
      log($t("เขียนไฟล์ลงบอร์ดเสร็จแล้ว กำลังรีเซ็ตบอร์ด…"));
      return { chip: found, description };
    } finally {
      if (connected) try { await loader.after("hard_reset"); } catch (e) { /* reset on unplug/button */ }
      try { await transport.disconnect(); } catch (e) { /* already closed */ }
    }
  }

  /** Interactive live Web Serial Monitor session (streaming read, send command, DTR/RTS reset, clean close). */
  async function openSerial(port, { baudRate = BAUD_RUN, onData = () => {}, onLine = () => {}, onClose = () => {} } = {}) {
    if (!supported()) throw new Error($t("เบราว์เซอร์นี้ต่อ USB ไม่ได้ ใช้ Chrome หรือ Edge บนคอมพิวเตอร์"));
    if (!port.readable) await port.open({ baudRate: Number(baudRate) || BAUD_RUN });
    const enc = new TextEncoder(), dec = new TextDecoder();
    const signals = async (dtr, rts) => { try { await port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }); } catch (e) { /* unsupported */ } };
    if (inside(port)) await (usbOf(port).usbProductId === USB_JTAG ? signals(false, false) : signals(true, true));
    const reader = port.readable.getReader();
    const writer = port.writable.getWriter();
    writer.closed.catch(() => {});
    let closed = false, buf = "";
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = dec.decode(value, { stream: true });
          if (chunk) {
            onData(chunk);
            buf += chunk;
            for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) onLine(buf.slice(0, i).replace(/\r$/, ""));
          }
        }
      } catch (e) { /* disconnected */ }
      if (!closed) { closed = true; onClose(); }
    })();
    return {
      port,
      get closed() { return closed; },
      async write(text) { if (!closed) await writer.write(enc.encode(String(text))); },
      async restart() {
        if (closed) return;
        await signals(false, false); await sleep(60);
        await signals(false, true); await sleep(120);
        await signals(false, false);
        if (inside(port)) await (usbOf(port).usbProductId === USB_JTAG ? signals(false, false) : signals(true, true));
      },
      async close() {
        if (closed) return;
        closed = true;
        try { await reader.cancel(); } catch (e) { /* ignore */ }
        await pump;
        try { reader.releaseLock(); } catch (e) { /* ignore */ }
        try { writer.releaseLock(); } catch (e) { /* ignore */ }
        try { await port.close(); } catch (e) { /* ignore */ }
        onClose();
      },
    };
  }

  /** Uploads a MicroPython script directly to main.py over Web Serial Raw REPL (ESP32 MicroPython / RP2040). */
  async function uploadMicroPython(port, code, { baudRate = BAUD_RUN, filename = "main.py", log = () => {}, progress = () => {} } = {}) {
    let acc = "";
    const session = await openSerial(port, { baudRate, onData: (s) => { acc += s; } });
    const waitText = async (needle, ms = 2500) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (acc.includes(needle)) return true;
        await sleep(40);
      }
      return false;
    };
    try {
      log($t("กำลังเชื่อมต่อ MicroPython REPL…"));
      await session.write("\r\x03\x03");
      await sleep(200);
      acc = "";
      await session.write("\r\x01"); // Ctrl+A: enter Raw REPL
      if (!(await waitText("raw REPL", 2500))) {
        await session.restart();
        await sleep(600);
        await session.write("\r\x03\x03");
        await sleep(200);
        acc = "";
        await session.write("\r\x01");
        if (!(await waitText("raw REPL", 3000))) throw new Error($t("ไม่พบ MicroPython REPL บนพอร์ตนี้ · ตรวจว่าบอร์ดติดตั้งเฟิร์มแวร์ MicroPython แล้ว"));
      }
      const bytes = new TextEncoder().encode(String(code || ""));
      let binStr = "";
      for (let i = 0; i < bytes.length; i++) binStr += String.fromCharCode(bytes[i]);
      const b64 = btoa(binStr);
      const chunks = [];
      for (let i = 0; i < b64.length; i += 384) chunks.push(b64.slice(i, i + 384));
      const execRaw = async (cmd) => {
        acc = "";
        await session.write(cmd + "\x04");
        if (!(await waitText("\x04>", 4000))) throw new Error($t("บอร์ดไม่ตอบระหว่างเขียนไฟล์"));
        const errPart = acc.split("\x04")[1] || "";
        if (errPart.trim()) throw new Error(errPart.trim());
      };
      const safeName = String(filename || "main.py").replace(/[^A-Za-z0-9._-]/g, "_");
      log($t`กำลังเขียน ${safeName} (${bytes.length} ไบต์)…`);
      await execRaw(`import ubinascii\n_f=open('${safeName}','wb')`);
      for (let i = 0; i < chunks.length; i++) {
        await execRaw(`_f.write(ubinascii.a2b_base64('${chunks[i]}'))`);
        progress((i + 1) / Math.max(1, chunks.length));
      }
      await execRaw(`_f.close()\ndel _f`);
      progress(1);
      log($t`อัปโหลด ${safeName} เสร็จแล้ว กำลังรีบูตบอร์ด…`);
      await session.write("\x02"); // Ctrl+B: exit Raw REPL
      await sleep(80);
      await session.write("\x04"); // Ctrl+D: soft reboot to run main.py
      await sleep(150);
    } finally {
      await session.close();
    }
  }

  window.AiotFlasher = { supported, requestPort, flash, flashBin, uploadMicroPython, openSerial, writeSettings, monitor, chipKey };
})();
