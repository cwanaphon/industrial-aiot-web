/* Hardware catalog for the ESP32 device builder (builder.js) and the AiotNode firmware.
 * Board header order, pin abilities and the electrical values of every part come from the manufacturers'
 * datasheets (links in `sources`; full source data, conflicts and open items: docs/hardware/datasheet_notes.md). Keep part keys, pin `role`s and `kind`s in step with
 * supabase/functions/_shared/nodecfg.ts and esp32_firmware/aiot_node/aiot_node.ino.
 *
 * board.left / board.right: header pins from the antenna end to the USB end.
 *   kind: gpio | 3v3 | 5v | gnd | en
 *   adc "ADC1_CH0" ..., input_only, strap (boot effect), reserved (do not use, with reason)
 * parts.<type>.variants.<v>.pins: { name, type: power|gnd|signal|nc, role (firmware), kind (pin rule), desc }
 *   kind: out | in (needs pull-up) | inAny | analog | data | sda | scl
 *   supply [min, max] V · current_ma (typical, for the 3V3 budget) · extras: pullup {from,to} | series {pin}
 */
window.HW_CATALOG = (() => {
  const S = {
    esp32ds: { title: "Espressif ESP32 Series Datasheet", url: "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf" },
    wroom: { title: "Espressif ESP32-WROOM-32 Datasheet", url: "https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32_datasheet_en.pdf" },
    gpio: { title: "ESP-IDF: ESP32 GPIO & RTC GPIO", url: "https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html" },
    adc: { title: "ESP-IDF: ADC (ADC2 กับ Wi-Fi)", url: "https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc_oneshot.html" },
    ams1117: { title: "AMS1117 Datasheet (ตัวคุมแรงดัน 3.3 V)", url: "http://www.advanced-monolithic.com/pdf/ds1117.pdf" },
    dht22: { title: "ASAIR AM2302/DHT22 Technical Manual (2025)", url: "https://www.aosong.com/uploadfiles/2025/04/20250417105409216.pdf" },
    ds18b20: { title: "Analog Devices DS18B20 Datasheet Rev 6", url: "https://www.analog.com/media/en/technical-documentation/data-sheets/DS18B20.pdf" },
    ds18probe: { title: "Adafruit #381 DS18B20 กันน้ำ (สีสาย)", url: "https://www.adafruit.com/product/381" },
    bme280: { title: "Bosch BME280 Datasheet rev 1.24", url: "https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf" },
    pir: { title: "HC-SR501 PIR Module Datasheet", url: "https://static.rapidonline.com/pdf/74-1108_v2.pdf" },
    relay: { title: "Songle SRD-05VDC-SL-C Datasheet", url: "https://www.lcsc.com/datasheet/C35449.pdf" },
    b3f: { title: "Omron B3F Tactile Switch Datasheet", url: "https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf" },
    lm393: { title: "TI LM393 Datasheet", url: "https://www.ti.com/lit/ds/symlink/lm393.pdf" },
    soil: { title: "DFRobot SEN0193 Capacitive Soil Moisture (แบบอ้างอิง)", url: "https://wiki.dfrobot.com/Capacitive_Soil_Moisture_Sensor_SKU_SEN0193" },
  };
  const g = (gpio, label, extra = {}) => ({ label, gpio, kind: "gpio", ...extra });

  const board = {
    id: "esp32-devkit-v1", name: "ESP32 DevKit V1 (30 ขา, ESP32-WROOM-32)", module: "WROOM-32",
    usb_uart: "CP2102", regulator: "AMS1117", size_mm: [28, 51.5], module_mm: [18, 25.5], row_spacing_mm: 25.4, first_pin_mm: 10.2,
    i2c: { sda: 21, scl: 22 }, builtinLed: 2, logic_v: 3.3,
    limits: { rail_3v3_parts_ma: 250, gpio_source_ma_typ: 40, gpio_sink_ma_typ: 28 },
    sources: [S.esp32ds, S.wroom, S.gpio, S.adc],
    facts: [
      "ขาทุกขาใช้ระดับ 3.3 V ห้ามป้อน 5 V เข้าขา GPIO",
      "ADC2 (GPIO0, 2, 4, 12–15, 25–27) อ่านไม่ได้ขณะเปิด Wi-Fi ใช้ ADC1 (GPIO32–39)",
      "GPIO34–39 รับเข้าอย่างเดียว ไม่มี pull-up/pull-down ภายใน",
      "GPIO6–11 ต่อกับชิปแฟลชในโมดูล ไม่ออกมาที่ขาของบอร์ดนี้",
    ],
    left: [
      { label: "EN", gpio: null, kind: "en", note: "รีเซ็ต (ต่อกับปุ่ม EN)" },
      g(36, "VP", { adc: "ADC1_CH0", input_only: true }),
      g(39, "VN", { adc: "ADC1_CH3", input_only: true }),
      g(34, "D34", { adc: "ADC1_CH6", input_only: true }),
      g(35, "D35", { adc: "ADC1_CH7", input_only: true }),
      g(32, "D32", { adc: "ADC1_CH4" }),
      g(33, "D33", { adc: "ADC1_CH5" }),
      g(25, "D25", { adc: "ADC2_CH8", note: "DAC1" }),
      g(26, "D26", { adc: "ADC2_CH9", note: "DAC2" }),
      g(27, "D27", { adc: "ADC2_CH7" }),
      g(14, "D14", { adc: "ADC2_CH6", note: "ส่งสัญญาณ PWM ช่วงบูต" }),
      g(12, "D12", { adc: "ADC2_CH5", strap: "กำหนดแรงดันแฟลชตอนเปิดเครื่อง ถ้าถูกดึงเป็น HIGH บอร์ดบูตไม่ขึ้น" }),
      g(13, "D13", { adc: "ADC2_CH4" }),
      { label: "GND", gpio: null, kind: "gnd" },
      { label: "VIN", gpio: null, kind: "5v", note: "5 V จาก USB (ผ่านไดโอด) หรือป้อนไฟเข้า" },
    ],
    right: [
      g(23, "D23", { note: "VSPI MOSI" }),
      g(22, "D22", { note: "I²C SCL (ค่าเริ่มต้น)" }),
      g(1, "TX0", { reserved: "TX0 ใช้กับ USB Serial (อัปโหลด/ตั้งค่า)" }),
      g(3, "RX0", { reserved: "RX0 ใช้กับ USB Serial (อัปโหลด/ตั้งค่า)" }),
      g(21, "D21", { note: "I²C SDA (ค่าเริ่มต้น)" }),
      g(19, "D19", { note: "VSPI MISO" }),
      g(18, "D18", { note: "VSPI SCK" }),
      g(5, "D5", { strap: "ระดับตอนเปิดเครื่องกำหนดเวลา SDIO ส่ง PWM ช่วงบูต" }),
      g(17, "TX2"),
      g(16, "RX2"),
      g(4, "D4", { adc: "ADC2_CH0" }),
      g(2, "D2", { adc: "ADC2_CH2", strap: "ต้องเป็น LOW หรือลอยตอนเข้าโหมดอัปโหลด ต่อกับ LED บนบอร์ด" }),
      g(15, "D15", { adc: "ADC2_CH3", strap: "ดึง LOW ตอนเปิดเครื่องแล้วข้อความบูตไม่ออก" }),
      { label: "GND", gpio: null, kind: "gnd" },
      { label: "3V3", gpio: null, kind: "3v3", note: "จากตัวคุมแรงดัน 3.3 V บนบอร์ด" },
    ],
  };

  const P = (name, type, extra = {}) => ({ name, type, ...extra });
  const parts = {
    led_builtin: {
      name: "LED บนบอร์ด", short: "LED บนบอร์ด", group: "เอาต์พุต", color: "#4aa3ff", fixedGpio: 2, fixedRole: "led",
      desc: "ไฟ LED สีน้ำเงินที่มากับบอร์ด ต่อกับ GPIO2 ผ่านตัวต้านทานบนบอร์ดแล้ว ใช้ทดสอบ Blink ได้ทันที",
      modes: [["blink", "กะพริบ (ทดสอบ Blink)"], ["follow", "ติดตามอินพุตแรก"], ["off", "ดับไว้"], ["remote", "สั่งจากเว็บ (หน้าควบคุม)"]], defaultMode: "blink",
      defaultVariant: "onboard", variants: { onboard: { label: "บนบอร์ด", pins: [], facts: ["GPIO2 เป็นขา strapping: บอร์ดนี้ใช้ได้ปกติเพราะ LED ดึงขาไว้ไม่ให้ HIGH ตอนบูต"] } },
      sources: [S.esp32ds],
      tags: [{ key: "led", name: "ไฟ LED บนบอร์ด", type: "bool" }, { key: "blink_count", name: "จำนวนครั้งที่กะพริบ", type: "int" }],
    },
    led: {
      name: "LED 5 มม.", short: "LED", group: "เอาต์พุต", color: "#ff5a5a", sources: [S.esp32ds],
      desc: "LED ภายนอก ขายาว (+) ต่อ GPIO ผ่านตัวต้านทาน ขาสั้น/ด้านแบน (−) ต่อ GND",
      modes: [["blink", "กะพริบ"], ["follow", "ติดตามอินพุตแรก"], ["off", "ดับไว้"], ["remote", "สั่งจากเว็บ (หน้าควบคุม)"]], defaultMode: "blink",
      defaultVariant: "red", variants: {
        red: { label: "แดง/เหลือง/เขียว", short: "Vf≈2 V", current_ma: 0,
          pins: [P("A (+)", "signal", { role: "led", kind: "out", desc: "ขายาว ต่อ GPIO ผ่านตัวต้านทาน" }), P("K (−)", "gnd", { desc: "ขาสั้น ด้านแบน" })],
          extras: [{ kind: "series", pin: "A (+)", value: "220 Ω", why: "จำกัดกระแส (3.3 V − 2 V) / 220 Ω ≈ 6 mA ต่ำกว่าที่ GPIO จ่ายได้ (40 mA)" }] },
        blue: { label: "น้ำเงิน/ขาว", short: "Vf≈3 V", current_ma: 0,
          pins: [P("A (+)", "signal", { role: "led", kind: "out", desc: "ขายาว ต่อ GPIO ผ่านตัวต้านทาน" }), P("K (−)", "gnd", { desc: "ขาสั้น ด้านแบน" })],
          extras: [{ kind: "series", pin: "A (+)", value: "47 Ω", why: "Vf ใกล้ 3.3 V เหลือแรงดันน้อย ได้กระแสไม่กี่ mA (สว่างน้อยกว่า)" }],
          facts: ["ค่าตัวต้านทานคำนวณจาก R = (3.3 − Vf) / I ไม่ใช่ค่าจาก datasheet ของ LED รุ่นใดรุ่นหนึ่ง"] },
      },
      tags: [{ key: "led", name: "LED", type: "bool" }],
    },
    relay: {
      name: "รีเลย์ 1 ช่อง (โมดูล 5 V)", short: "รีเลย์", group: "เอาต์พุต", color: "#ffb020", sources: [S.relay],
      desc: "โมดูลรีเลย์ SRD-05VDC-SL-C มีทรานซิสเตอร์และไดโอดบนบอร์ดแล้ว · ขดลวด 5 V ~72 mA ต้องใช้ VIN ไม่ใช่ 3V3 · ห้ามต่อไฟบ้านถ้าไม่มีความรู้ด้านไฟฟ้า",
      modes: [["off", "ปิดไว้"], ["follow", "ติดตามอินพุตแรก"], ["blink", "สลับทดสอบทุกช่วง"], ["remote", "สั่งจากเว็บ (หน้าควบคุม)"]], defaultMode: "off",
      defaultVariant: "high", variants: {
        high: { label: "สั่งด้วย HIGH (ทรานซิสเตอร์)", short: "HIGH=ติด", supply: [4.5, 5.5], current_ma: 72,
          pins: [P("VCC", "power", { desc: "5 V จาก VIN (ขดลวดกิน ~72 mA)" }), P("GND", "gnd"), P("IN", "signal", { role: "in", kind: "out", desc: "สัญญาณสั่ง HIGH = รีเลย์ติด" }),
                 P("COM/NO/NC", "nc", { desc: "หน้าสัมผัสฝั่งโหลด แยกจากวงจรนี้" })],
          facts: ["ขดลวด 70 Ω ±10% 71.4 mA ดึงติดที่ ≤ 75% ของ 5 V (3.75 V) — จาก datasheet Songle", "ขา GPIO ขับขดลวดตรงไม่ได้ ต้องมีทรานซิสเตอร์ + ไดโอด (โมดูลมีให้แล้ว)"] },
        low: { label: "สั่งด้วย LOW (ออปโต้ + JD-VCC)", short: "LOW=ติด", supply: [4.5, 5.5], current_ma: 5, active_low: true,
          pins: [P("VCC", "power", { supply: [3.0, 3.6], desc: "ฝั่งออปโต้: ต่อ 3V3 (ถอดจัมเปอร์ JD-VCC ออกก่อน)" }), P("JD-VCC", "power", { supply: [4.5, 5.5], desc: "ไฟขดลวด 5 V จาก VIN" }),
                 P("GND", "gnd"), P("IN", "signal", { role: "in", kind: "out", desc: "สัญญาณสั่ง LOW = รีเลย์ติด" }), P("COM/NO/NC", "nc", { desc: "หน้าสัมผัสฝั่งโหลด" })],
          facts: ["ถ้า VCC ของโมดูลเป็น 5 V สัญญาณ HIGH 3.3 V จาก ESP32 อาจสั่งดับไม่ได้ จึงแยก VCC=3V3 และ JD-VCC=5 V (ข้อมูลโมดูล: ยังไม่มีเอกสารผู้ผลิตยืนยัน)"] },
      },
      tags: [{ key: "relay", name: "รีเลย์", type: "bool" }],
    },
    buzzer: {
      name: "บัซเซอร์ active (โมดูล 3 ขา)", short: "บัซเซอร์", group: "เอาต์พุต", color: "#ffb020", sources: [S.esp32ds],
      desc: "โมดูลบัซเซอร์แบบ active (มีวงจรสั่นในตัว) มีทรานซิสเตอร์ขับบนบอร์ด · ต่อไฟ 3V3 เพื่อให้ GPIO สั่งดับได้แน่นอน",
      modes: [["follow", "ดังตามอินพุตแรก"], ["off", "เงียบไว้"], ["remote", "สั่งจากเว็บ (หน้าควบคุม)"]], defaultMode: "follow",
      defaultVariant: "low", variants: {
        low: { label: "สั่งด้วย LOW (ทรานซิสเตอร์ PNP)", short: "LOW=ดัง", supply: [3.0, 3.6], current_ma: 30, active_low: true,
          pins: [P("VCC", "power", { sets_logic: true, desc: "3V3" }), P("I/O", "signal", { role: "sig", kind: "out", desc: "LOW = ดัง" }), P("GND", "gnd")],
          facts: ["โมดูลที่ใช้ PNP (เช่น S8550) ดังเมื่อขาเป็น LOW · ถ้าเลี้ยง 5 V สัญญาณ HIGH 3.3 V อาจสั่งเงียบไม่ได้ (ยังไม่มีเอกสารผู้ผลิตยืนยัน ทดสอบกับโมดูลจริง)"] },
        high: { label: "สั่งด้วย HIGH (ทรานซิสเตอร์ NPN)", short: "HIGH=ดัง", supply: [3.0, 5.5], current_ma: 30,
          pins: [P("VCC", "power", { desc: "3V3 หรือ 5 V" }), P("I/O", "signal", { role: "sig", kind: "out", desc: "HIGH = ดัง" }), P("GND", "gnd")] },
      },
      tags: [{ key: "buzzer", name: "บัซเซอร์", type: "bool" }],
    },
    button: {
      name: "ปุ่มกด 4 ขา (6×6 มม.)", short: "ปุ่มกด", group: "อินพุต", color: "#2fd06a", sources: [S.b3f, S.gpio],
      desc: "ปุ่มกดติดปล่อยดับ (Omron B3F หรือเทียบเท่า) ต่อระหว่าง GPIO กับ GND ใช้ pull-up ในชิป (~45 kΩ) กด = ON",
      defaultVariant: "tact4", variants: {
        tact4: { label: "ปุ่ม 4 ขา", short: "NO",
          pins: [P("1", "signal", { role: "sig", kind: "in", desc: "ต่อ GPIO (ขา 1 กับ 2 เชื่อมกันภายใน)" }), P("2", "nc", { desc: "เชื่อมกับขา 1 ภายใน" }),
                 P("3", "gnd", { desc: "ต่อ GND (ขา 3 กับ 4 เชื่อมกันภายใน)" }), P("4", "nc", { desc: "เชื่อมกับขา 3 ภายใน" })],
          facts: ["พิกัด 1–50 mA 3–24 VDC แบบปกติเปิด (NO) — datasheet Omron B3F", "คู่ขาที่เชื่อมกันภายใน: ตรวจด้วยมัลติมิเตอร์ก่อนใช้", "หลีกเลี่ยง GPIO0/2/12/15 กับปุ่มที่อาจถูกกดค้างตอนเปิดเครื่อง"] },
      },
      tags: [{ key: "button", name: "ปุ่มกด", type: "bool" }],
    },
    pir: {
      name: "PIR ตรวจจับคน HC-SR501", short: "PIR", group: "อินพุต", color: "#2fd06a", sources: [S.pir],
      desc: "ไฟเลี้ยง 4.5–20 V (ใช้ VIN 5 V) ขา OUT ออก 3.3 V ต่อ GPIO ได้ตรง · อุ่นเครื่องราว 1 นาทีหลังจ่ายไฟ",
      defaultVariant: "module", variants: {
        module: { label: "โมดูล 3 ขา", short: "5 V", supply: [4.5, 20], current_ma: 0,
          pins: [P("VCC", "power", { desc: "4.5–20 V → VIN" }), P("OUT", "signal", { role: "out", kind: "inAny", desc: "HIGH 3.3 V = พบการเคลื่อนไหว" }), P("GND", "gnd")],
          facts: ["ห้ามเลี้ยงจาก 3V3 (ต่ำกว่า 4.5 V)", "ช่วงหน่วง 5–300 วินาที ปรับด้วยตัวต้านทานปรับค่า · จัมเปอร์ H = ทริกซ้ำได้", "ช่วงอุ่นเครื่อง ~60 วินาที OUT อาจกระพริบ 0–3 ครั้ง", "ลำดับขาบนโมดูลจริงอาจต่างกัน ดูตัวอักษรบนบอร์ด"] },
      },
      tags: [{ key: "motion", name: "ตรวจพบการเคลื่อนไหว", type: "bool" }],
    },
    pot: {
      name: "ตัวต้านทานปรับค่า 10 kΩ", short: "ปุ่มหมุน 10k", group: "อินพุต", color: "#33d0ff", sources: [S.adc],
      desc: "ปลายข้างหนึ่งต่อ 3V3 อีกข้างต่อ GND ขากลางต่อขา ADC1 · ห้ามต่อปลายเข้า 5 V (ขากลางจะเกิน 3.3 V)",
      defaultVariant: "b10k", variants: {
        b10k: { label: "B10K 3 ขา", short: "B10K", supply: [3.0, 3.6], current_ma: 0.33,
          pins: [P("1", "power", { sets_logic: true, desc: "ปลาย → 3V3" }), P("2", "signal", { role: "wiper", kind: "analog", desc: "ขากลาง → ADC1" }), P("3", "gnd", { desc: "ปลาย → GND" })],
          facts: ["ADC ของ ESP32 อ่านได้ 0–3.3 V (ลดทอน 11 dB) ค่าใกล้ 0 และ 3.3 V ไม่เป็นเชิงเส้น"] },
      },
      tags: [{ key: "pot_pct", name: "ตำแหน่งปุ่มหมุน", unit: "%", type: "float", decimals: 1 }],
    },
    ldr: {
      name: "โมดูลวัดแสง LDR (LM393)", short: "LDR", group: "อินพุต", color: "#33d0ff", sources: [S.lm393],
      desc: "โมดูล 4 ขา VCC GND DO AO · ใช้ขา AO (แรงดันจากตัวแบ่งแรงดัน LDR) ต่อ ADC1 · เลี้ยง 3V3 ให้ AO ไม่เกิน 3.3 V",
      defaultVariant: "mod4", variants: {
        mod4: { label: "โมดูล 4 ขา", short: "AO", supply: [3.0, 3.6], current_ma: 3,
          pins: [P("VCC", "power", { sets_logic: true, desc: "3V3" }), P("GND", "gnd"), P("DO", "nc", { desc: "เอาต์พุตดิจิทัลจาก LM393 (ไม่ใช้)" }), P("AO", "signal", { role: "ao", kind: "analog", desc: "แรงดันตามแสง → ADC1" })],
          facts: ["LM393 ทำงาน 2–30 V แต่ถ้าเลี้ยงโมดูล 5 V ขา AO/DO ขึ้นได้ถึง ~5 V เกินที่ ESP32 รับได้", "แสงมาก = ค่าน้อยหรือมาก ขึ้นกับการต่อ LDR บนโมดูล: ทดสอบกับของจริง"] },
      },
      tags: [{ key: "light_pct", name: "ความสว่าง", unit: "%", type: "float", decimals: 0 }],
    },
    soil: {
      name: "ความชื้นดิน capacitive v1.2", short: "ความชื้นดิน", group: "เซนเซอร์", color: "#3fbf5f", sources: [S.soil],
      desc: "ไฟเลี้ยง 3.3–5.5 V สัญญาณออก 0–3.0 V ต่อ ADC1 · ให้เปียกเฉพาะส่วนหัววัด · ค่าแห้ง/เปียกปรับในเฟิร์มแวร์ (SOIL_DRY, SOIL_WET)",
      defaultVariant: "v12", variants: {
        v12: { label: "v1.2 3 ขา", short: "v1.2", supply: [3.3, 5.5], current_ma: 5,
          pins: [P("GND", "gnd"), P("VCC", "power", { desc: "3V3 (หรือ 5 V)" }), P("AOUT", "signal", { role: "aout", kind: "analog", desc: "0–3.0 V → ADC1" })],
          facts: ["กินไฟ 5 mA (แบบอ้างอิง DFRobot SEN0193)", "บอร์ดเลียนแบบบางรุ่นต่อตัวคุมแรงดันหรือตัวต้านทานผิด ค่าไม่นิ่ง: ทดสอบก่อนใช้"] },
      },
      tags: [{ key: "soil_pct", name: "ความชื้นดิน", unit: "%", type: "float", decimals: 0 }],
    },
    dht22: {
      name: "DHT22 / AM2302 อุณหภูมิ-ความชื้น", short: "DHT22", group: "เซนเซอร์", color: "#c78a3b", sources: [S.dht22],
      desc: "สัญญาณสายเดียว อ่านได้ไม่ถี่กว่า 2 วินาที · ตัวต้านทาน pull-up ต่อไปที่ไฟเลี้ยงของเซนเซอร์ จึงต้องเลี้ยง 3V3 เมื่อต่อกับ ESP32",
      defaultVariant: "module", variants: {
        module: { label: "โมดูล 3 ขา (มี pull-up)", short: "โมดูล", supply: [3.3, 5.5], current_ma: 1.5,
          pins: [P("+", "power", { sets_logic: true, desc: "3V3 (pull-up บนโมดูลต่อไปที่ขานี้)" }), P("OUT", "signal", { role: "data", kind: "data", desc: "สายข้อมูล" }), P("−", "gnd")],
          facts: ["ลำดับขาบนโมดูลแต่ละยี่ห้อต่างกัน ดูตัวอักษรบนบอร์ด"] },
        bare: { label: "ตัวเปล่า 4 ขา", short: "4 ขา", supply: [3.3, 5.5], current_ma: 1.5,
          pins: [P("1 VDD", "power", { sets_logic: true, desc: "3V3" }), P("2 DATA", "signal", { role: "data", kind: "data", desc: "สายข้อมูล" }), P("3 NC", "nc"), P("4 GND", "gnd")],
          extras: [{ kind: "pullup", from: "2 DATA", to: "1 VDD", value: "5.1 kΩ", why: "datasheet: สายยาวไม่เกิน 30 ม." }],
          facts: ["ใส่ตัวเก็บประจุ 100 nF คร่อม VDD–GND ใกล้เซนเซอร์", "กินไฟ 1–1.5 mA ตอนวัด 40–50 µA ตอนพัก", "สัญญาณเริ่มจาก ESP32 ต้องดึง LOW อย่างน้อย 1 ms (เฟิร์มแวร์ทำแล้ว)"] },
        wired: { label: "AM2302 มีสาย", short: "สาย 3 เส้น", supply: [3.3, 5.5], current_ma: 1.5,
          pins: [P("แดง", "power", { sets_logic: true, desc: "VDD → 3V3" }), P("เหลือง", "signal", { role: "data", kind: "data", desc: "สายข้อมูล" }), P("ดำ", "gnd")],
          extras: [{ kind: "pullup", from: "เหลือง", to: "แดง", value: "5.1 kΩ", why: "datasheet AM2302" }] },
      },
      tags: [{ key: "temp_c", name: "อุณหภูมิ", unit: "°C", type: "float", decimals: 1 }, { key: "humid_pct", name: "ความชื้นสัมพัทธ์", unit: "%RH", type: "float", decimals: 1 }],
    },
    ds18b20: {
      name: "DS18B20 อุณหภูมิ (1-Wire)", short: "DS18B20", group: "เซนเซอร์", color: "#c78a3b", sources: [S.ds18b20, S.ds18probe],
      desc: "ไฟเลี้ยง 3.0–5.5 V ต้องมี pull-up 4.7 kΩ จาก DQ ไป VDD · แปลงค่า 12 บิตใช้ 750 ms · หนึ่งขาต่อหนึ่งตัวในเฟิร์มแวร์นี้",
      defaultVariant: "probe", variants: {
        probe: { label: "หัววัดกันน้ำ (สาย)", short: "กันน้ำ", supply: [3.0, 5.5], current_ma: 1.5,
          pins: [P("แดง VDD", "power", { sets_logic: true, desc: "3V3" }), P("ดำ GND", "gnd", { desc: "บางรุ่นเป็นสีน้ำเงิน" }), P("เหลือง DQ", "signal", { role: "dq", kind: "data", desc: "สายข้อมูล (บางรุ่นสีขาว)" })],
          extras: [{ kind: "pullup", from: "เหลือง DQ", to: "แดง VDD", value: "4.7 kΩ", why: "datasheet DS18B20" }] },
        to92: { label: "ตัวเปล่า TO-92", short: "TO-92", supply: [3.0, 5.5], current_ma: 1.5,
          pins: [P("1 GND", "gnd"), P("2 DQ", "signal", { role: "dq", kind: "data", desc: "สายข้อมูล" }), P("3 VDD", "power", { sets_logic: true, desc: "3V3" })],
          extras: [{ kind: "pullup", from: "2 DQ", to: "3 VDD", value: "4.7 kΩ", why: "datasheet DS18B20" }],
          facts: ["มองด้านแบน ขาชี้ลง: ซ้าย→ขวา = 1 GND, 2 DQ, 3 VDD"] },
        module: { label: "โมดูล 3 ขา (มี pull-up)", short: "โมดูล", supply: [3.0, 5.5], current_ma: 1.5,
          pins: [P("VCC", "power", { sets_logic: true, desc: "3V3" }), P("DQ", "signal", { role: "dq", kind: "data", desc: "สายข้อมูล" }), P("GND", "gnd")] },
      },
      tags: [{ key: "water_temp_c", name: "อุณหภูมิ (DS18B20)", unit: "°C", type: "float", decimals: 2 }],
    },
    bme280: {
      name: "BME280 อากาศ (I²C)", short: "BME280", group: "เซนเซอร์", color: "#7c5cff", sources: [S.bme280],
      desc: "อุณหภูมิ ความชื้น ความกดอากาศ ผ่านบัส I²C (SDA/SCL ใช้ร่วมกับอุปกรณ์อื่นได้) · ที่อยู่ 0x76 เมื่อ SDO ต่อ GND, 0x77 เมื่อต่อไฟ",
      defaultVariant: "gy4", variants: {
        gy4: { label: "โมดูล GY 4 ขา", short: "0x76", supply: [3.3, 3.6], current_ma: 1, i2c_addr: ["0x76"], addr_note: "ตัวที่สองต้องตั้ง SDO เป็น 0x77",
          pins: [P("VIN", "power", { desc: "3V3 (ปลอดภัยทั้งบอร์ดที่มีและไม่มีตัวคุมแรงดัน)" }), P("GND", "gnd"), P("SCL", "signal", { role: "scl", kind: "scl", desc: "I²C clock" }), P("SDA", "signal", { role: "sda", kind: "sda", desc: "I²C data" })],
          facts: ["ชิป BME280: VDD 1.71–3.6 V (datasheet Bosch)", "บอร์ดราคาถูกหลายตัวเป็น BMP280 (ไม่มีความชื้น) เฟิร์มแวร์ตรวจรหัสชิปเอง (0x60 = BME280, 0x58 = BMP280)", "โมดูลส่วนใหญ่มีตัวต้านทาน pull-up ของ I²C บนบอร์ดแล้ว (ยังไม่มีเอกสารผู้ผลิตโมดูลยืนยัน)"] },
        gy6: { label: "โมดูล 6 ขา (ไม่มีตัวคุมแรงดัน)", short: "6 ขา", supply: [3.0, 3.6], current_ma: 1, i2c_addr: ["0x76"], addr_note: "ต่อ SDO ของตัวที่สองเข้า 3V3 เพื่อเป็น 0x77",
          pins: [P("VCC", "power", { desc: "3V3 เท่านั้น" }), P("GND", "gnd"), P("SCL", "signal", { role: "scl", kind: "scl", desc: "I²C clock" }), P("SDA", "signal", { role: "sda", kind: "sda", desc: "I²C data" }),
                 P("CSB", "power", { desc: "ต่อ 3V3 = เลือกโหมด I²C" }), P("SDO", "gnd", { desc: "ต่อ GND = ที่อยู่ 0x76 (ห้ามปล่อยลอย)" })],
          facts: ["SDO ห้ามปล่อยลอย (datasheet Bosch)"] },
      },
      tags: [{ key: "air_temp_c", name: "อุณหภูมิอากาศ", unit: "°C", type: "float", decimals: 1 }, { key: "air_humid_pct", name: "ความชื้นอากาศ", unit: "%RH", type: "float", decimals: 1 }, { key: "pressure_hpa", name: "ความกดอากาศ", unit: "hPa", type: "float", decimals: 1 }],
    },
  };
  return { board, parts, sources: S };
})();
