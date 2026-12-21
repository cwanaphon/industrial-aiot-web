/* More hardware for the device builder: chip pin rules and the sensors / modules beyond the first 12 in hw_catalog.js.
 *
 * chips.<id>: GPIO rules of one microcontroller. The ESP32, S2, S3, C3, C5 and C6 were compared with Espressif's own documents
 *   on 19 Dec 2026: the GPIO page of ESP-IDF and the datasheet named in `ds` (strapping pins: section 3, touch and DAC: section 4).
 *   The other numbers come from the SoC headers of the ESP32 core 3.3.12, the Arduino AVR
 *   core 1.8.8 and the STM32 core 2.12.0 (installed files). `strap_unverified`: no document on hand lists these pins.
 *   adc      usable analog GPIOs · adc2  unusable while Wi-Fi is on · in_only · flash · usb · uart0 [tx, rx] · i2c / spi defaults
 *   fw       "ready" AiotNode runs and was tested on a board · "beta" it was only run in the simulator so far · null no firmware
 *   dac / touch / jtag  GPIOs with that function · pwm_ch  LED PWM channels (any output pin) · io_ma [source, sink] typical at
 *            full drive · io_total_ma absolute maximum of all pins together. AiotNode 0.4.0 does not use DAC, touch or PWM.
 *   uarts    serial ports free for sensors (UART0 is the console) · same facts as CHIPS in supabase/functions/_shared/nodecfg.ts
 *
 * parts.<type> (added to HW_CATALOG.parts), extra fields on top of hw_catalog.js:
 *   fw       firmware part type (nodecfg.ts) this part is read as; null = wiring design only; missing = same as the key
 *   since    first AiotNode version that knows the type · multi  several firmware parts from one module
 *   lin      [mV at zero, units per mV] for types "analog"/"acrms" (hx711: raw counts) · k  pulses per unit for type "pulse"
 *            (both are the model's usual values; the page lets the user calibrate) · addr  I2C address, missing = found by the board
 *   prop     the value is proportional to the signal: one calibration point changes the gain, not the zero
 *   kinds    + pwm | pulse | urx (part TX -> board RX) | utx (board TX -> part RX) | sck | mosi | miso | cs
 *   pin.hi   V the part drives on this pin · pin.max  highest V the pin accepts · rail5  supply range when the board is 5 V
 *   extras   + { kind: "divider", pin, r1, r2 } (5 V output into a 3.3 V board; not needed on 5 V boards)
 *            + { kind: "pullup3v3", from, value } · { kind: "shunt", from, to, value }
 *   memo     true = electrical values from general knowledge: the page marks them "not confirmed by a datasheet"
 */
(() => {
  const C = window.HW_CATALOG;
  const S = C.sources;
  const rng = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // ---------------- chips ----------------
  const DL = "LOW ตอนเปิดเครื่อง = เข้าโหมดอัปโหลด", DL_LOW = "ต้องเป็น LOW ตอนเข้าโหมดอัปโหลด", DL_HIGH = "ต้องเป็น HIGH ตอนเข้าโหมดอัปโหลด",
    V18 = "กำหนดแรงดันแฟลช HIGH ตอนเปิดเครื่อง = 1.8 V", JT = "เลือกวงจร JTAG ตอนเปิดเครื่อง", SDIO = "กำหนดจังหวะ SDIO ตอนเปิดเครื่อง";
  const ds = (name, ver) => ({ title: `Espressif ${name} Series Datasheet v${ver}`, url: `https://www.espressif.com/sites/default/files/documentation/${name.toLowerCase()}_datasheet_en.pdf` });
  const BOOT = "มีผลต่อโหมดบูต ห้ามให้อุปกรณ์ภายนอกดึงระดับค้างตอนเปิดเครื่อง";
  C.chips = {
    esp32: { name: "ESP32", logic: 3.3, wifi: true, radio: "Wi-Fi + Bluetooth", adc: rng(32, 39), adc2: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27], in_only: rng(34, 39), flash: rng(6, 11), uart0: [1, 3],
      i2c: { sda: 21, scl: 22 }, spi: { sck: 18, miso: 19, mosi: 23, cs: 5 }, fw: "ready", uarts: 2,
      strap: { 0: "LOW ตอนเปิดเครื่อง = เข้าโหมดอัปโหลด", 2: "ต้องเป็น LOW หรือลอยตอนเข้าโหมดอัปโหลด", 5: "กำหนดเวลา SDIO และส่ง PWM ช่วงบูต", 12: "กำหนดแรงดันแฟลช ถ้าถูกดึงเป็น HIGH บอร์ดบูตไม่ขึ้น", 15: "ดึง LOW ตอนเปิดเครื่องแล้วข้อความบูตไม่ออก" },
      dac: [25, 26], touch: [0, 2, 4, 12, 13, 14, 15, 27, 32, 33], jtag: rng(12, 15), pwm_ch: 16, io_ma: [40, 28], io_total_ma: 1200, ds: ds("ESP32", "5.3") },
    esp32s2: { name: "ESP32-S2", logic: 3.3, wifi: true, radio: "Wi-Fi", adc: rng(1, 10), adc2: rng(11, 20), in_only: [46], flash: rng(26, 32), usb: [19, 20], uart0: [43, 44],
      i2c: { sda: 8, scl: 9 }, spi: { sck: 36, miso: 37, mosi: 35, cs: 34 }, fw: "beta", uarts: 1, strap: { 0: DL, 45: V18, 46: DL_LOW },
      dac: [17, 18], touch: rng(1, 14), jtag: rng(39, 42), pwm_ch: 8, io_ma: [40, 28], io_total_ma: 1800, ds: ds("ESP32-S2", "1.9") },
    esp32s3: { name: "ESP32-S3", logic: 3.3, wifi: true, radio: "Wi-Fi + Bluetooth LE", adc: rng(1, 10), adc2: rng(11, 20), in_only: [], flash: rng(26, 32), psram: rng(33, 37), usb: [19, 20], uart0: [43, 44],
      i2c: { sda: 8, scl: 9 }, spi: { sck: 12, miso: 13, mosi: 11, cs: 10 }, fw: "beta", uarts: 2, strap: { 0: DL, 3: JT, 45: V18, 46: DL_LOW },
      touch: rng(1, 14), jtag: rng(39, 42), pwm_ch: 8, io_ma: [40, 28], io_total_ma: 1500, ds: ds("ESP32-S3", "2.2") },
    esp32c2: { name: "ESP32-C2", logic: 3.3, wifi: true, radio: "Wi-Fi + Bluetooth LE", adc: null, adc2: [], in_only: [], flash: [], fw: null, nodata: true },
    esp32c3: { name: "ESP32-C3", logic: 3.3, wifi: true, radio: "Wi-Fi + Bluetooth LE", adc: rng(0, 4), adc2: [5], in_only: [], flash: rng(11, 17), usb: [18, 19], uart0: [21, 20],
      i2c: { sda: 8, scl: 9 }, spi: { sck: 4, miso: 5, mosi: 6, cs: 7 }, fw: "beta", uarts: 1, strap: { 2: "ควรเป็น HIGH ตอนเปิดเครื่อง", 8: DL_HIGH, 9: DL },
      jtag: rng(4, 7), pwm_ch: 6, io_ma: [40, 28], io_total_ma: 1000, ds: ds("ESP32-C3", "2.5") },
    esp32c5: { name: "ESP32-C5", logic: 3.3, wifi: true, radio: "Wi-Fi 6 (2.4/5 GHz) + Bluetooth LE + 802.15.4", adc: rng(1, 6), adc2: [], in_only: [], flash: rng(15, 22), usb: [13, 14], uart0: [11, 12],
      i2c: { sda: 0, scl: 1 }, spi: { sck: 10, miso: 9, mosi: 8, cs: 6 }, fw: "beta", uarts: 1, strap: { 2: "ขา strapping (MTMS) ไม่มี pull ภายใน", 3: SDIO, 7: JT, 25: SDIO, 26: "เลือกโหมดอัปโหลดตอนเปิดเครื่อง", 27: DL_HIGH, 28: DL },
      jtag: rng(2, 5), pwm_ch: 6, io_ma: [40, 28], ds: ds("ESP32-C5", "1.5") },
    esp32c6: { name: "ESP32-C6", logic: 3.3, wifi: true, radio: "Wi-Fi 6 + Bluetooth LE + 802.15.4 (Zigbee/Thread)", adc: rng(0, 6), adc2: [], in_only: [], flash: rng(24, 30), usb: [12, 13], uart0: [16, 17],
      i2c: { sda: 23, scl: 22 }, spi: { sck: 21, miso: 20, mosi: 19, cs: 18 }, fw: "beta", uarts: 1, strap: { 4: SDIO, 5: SDIO, 8: DL_HIGH, 9: DL, 15: JT },
      jtag: rng(4, 7), pwm_ch: 6, io_ma: [40, 28], io_total_ma: 1000, ds: ds("ESP32-C6", "1.6") },
    esp32c61: { name: "ESP32-C61", logic: 3.3, wifi: true, radio: "Wi-Fi 6 + Bluetooth LE", adc: null, adc2: [], in_only: [], flash: [], fw: null, nodata: true },
    esp32h2: { name: "ESP32-H2", logic: 3.3, wifi: false, radio: "Bluetooth LE + 802.15.4 (ไม่มี Wi-Fi)", adc: rng(1, 5), adc2: [], in_only: [], flash: rng(15, 20), usb: [26, 27], uart0: [24, 23],
      i2c: { sda: 12, scl: 22 }, spi: { sck: 10, miso: 11, mosi: 25, cs: 0 }, fw: null, strap: { 8: BOOT, 9: BOOT, 25: BOOT }, strap_unverified: true },
    esp32p4: { name: "ESP32-P4", logic: 3.3, wifi: false, radio: "ไม่มีวิทยุในชิป (มี Ethernet MAC)", adc: rng(16, 23), adc2: [], in_only: [], flash: [], uart0: [37, 38],
      i2c: { sda: 7, scl: 8 }, spi: { sck: 36, miso: 33, mosi: 32, cs: 26 }, fw: null, strap: { 35: BOOT }, strap_unverified: true },
    esp8266: { name: "ESP8266", logic: 3.3, wifi: true, radio: "Wi-Fi", adc: [17], adc2: [], in_only: [], flash: rng(6, 11), uart0: [1, 3], no_pullup: [16],
      i2c: { sda: 4, scl: 5 }, spi: { sck: 14, miso: 12, mosi: 13, cs: 15 }, fw: null, strap: { 0: BOOT, 2: BOOT, 15: "ต้องเป็น LOW ตอนเปิดเครื่อง" }, strap_unverified: true, memo: true },
    atmega328p: { name: "ATmega328P", logic: 5, wifi: false, radio: "ไม่มีวิทยุ", adc: rng(14, 21), adc2: [], in_only: [], analog_only: [20, 21], flash: [], uart0: [1, 0], pwm: [3, 5, 6, 9, 10, 11], irq: [2, 3],
      i2c: { sda: 18, scl: 19 }, spi: { sck: 13, miso: 12, mosi: 11, cs: 10 }, fw: null },
    atmega32u4: { name: "ATmega32U4", logic: 5, wifi: false, radio: "ไม่มีวิทยุ", adc: rng(18, 23), adc2: [], in_only: [], flash: [], pwm: [3, 5, 6, 9, 10, 11, 13], irq: [0, 1, 2, 3, 7],
      i2c: { sda: 2, scl: 3 }, spi: { sck: 15, miso: 14, mosi: 16, cs: 17 }, fw: null },
    atmega2560: { name: "ATmega2560", logic: 5, wifi: false, radio: "ไม่มีวิทยุ", adc: rng(54, 69), adc2: [], in_only: [], flash: [], uart0: [1, 0], pwm: [...rng(2, 13), 44, 45, 46], irq: [2, 3, 18, 19, 20, 21],
      i2c: { sda: 20, scl: 21 }, spi: { sck: 52, miso: 50, mosi: 51, cs: 53 }, fw: null },
    atmega4809: { name: "ATmega4809", logic: 5, wifi: false, radio: "ไม่มีวิทยุ", adc: rng(14, 21), adc2: [], in_only: [], flash: [], uart0: [1, 0], pwm: [3, 5, 6, 9, 10],
      i2c: { sda: 18, scl: 19 }, spi: { sck: 13, miso: 12, mosi: 11, cs: 10 }, fw: null, memo: true },
    rp2040: { name: "RP2040", logic: 3.3, wifi: false, radio: "ขึ้นกับบอร์ด", adc: [26, 27, 28, 29], adc2: [], in_only: [], flash: [],
      i2c: { sda: 4, scl: 5 }, spi: { sck: 18, miso: 16, mosi: 19, cs: 17 }, fw: null, memo: true },
    bcm2711: { name: "Raspberry Pi (Linux)", logic: 3.3, wifi: false, radio: "Wi-Fi + Bluetooth ของบอร์ด", adc: [], adc2: [], in_only: [], flash: [], eeprom: [0, 1],
      i2c: { sda: 2, scl: 3 }, spi: { sck: 11, miso: 9, mosi: 10, cs: 8 }, fw: null, memo: true },
    stm32f103: { name: "STM32F103", logic: 3.3, wifi: false, radio: "ไม่มีวิทยุ", adc: [...rng(0, 7), 16, 17], adc2: [], in_only: [], flash: [], usb: [11, 12],
      i2c: { sda: 23, scl: 22 }, spi: { sck: 5, miso: 6, mosi: 7, cs: 4 }, fw: null, memo: true },
  };
  // the first board keeps its own hand-checked pin notes (hw_catalog.js); it only needs to know its chip
  Object.assign(C.board, { chip: "esp32", maker: "DOIT", art: "devkit", usb: "micro", verified: true, console: "uart0" });

  // ---------------- parts ----------------
  const D = {   // links: "Datasheet" fields of the KiCad 10 symbol libraries, or docs/hardware/datasheet_catalog.json
    lm35: { title: "TI LM35 Datasheet", url: "http://www.ti.com/lit/ds/symlink/lm35.pdf" },
    tmp36: { title: "Analog Devices TMP35/36/37 Datasheet", url: "https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf" },
    dht11: { title: "Aosong DHT11 Datasheet", url: "http://akizukidenshi.com/download/ds/aosong/DHT11.pdf" },
    sht4x: { title: "Sensirion SHT4x Datasheet", url: "https://sensirion.com/media/documents/33FD6951/624C4357/Datasheet_SHT4x.pdf" },
    scd4x: { title: "Sensirion SCD40/SCD41 Datasheet", url: "https://sensirion.com/media/documents/E0F04247/631EF271/CD_DS_SCD40_SCD41_Datasheet_D1.pdf" },
    ads1115: { title: "TI ADS1115 Datasheet", url: "http://www.ti.com/lit/ds/symlink/ads1113.pdf" },
    ina219: { title: "TI INA219 Datasheet", url: "http://www.ti.com/lit/ds/symlink/ina219.pdf" },
    acs712: { title: "Allegro ACS712 Datasheet", url: "http://www.allegromicro.com/~/media/Files/Datasheets/ACS712-Datasheet.ashx?la=en" },
    mpu6050: { title: "InvenSense MPU-6000/6050 Datasheet", url: "https://invensense.tdk.com/wp-content/uploads/2015/02/MPU-6000-Datasheet1.pdf" },
    vl53l0x: { title: "ST VL53L0X Datasheet", url: "https://www.st.com/resource/en/datasheet/vl53l0x.pdf" },
    max31855: { title: "Maxim MAX31855 Datasheet", url: "http://datasheets.maximintegrated.com/en/ds/MAX31855.pdf" },
    max31865: { title: "Analog Devices MAX31865 Datasheet", url: "https://www.analog.com/media/en/technical-documentation/data-sheets/MAX31865.pdf" },
    hx711: { title: "Avia HX711 Datasheet", url: "https://web.archive.org/web/20220615044707/https://akizukidenshi.com/download/ds/avia/hx711.pdf" },
    hcsr04: { title: "HC-SR04 Datasheet (Elecfreaks)", url: "https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf" },
    ssd1306: { title: "Solomon Systech SSD1306 Datasheet", url: "https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf" },
    ws2812: { title: "Worldsemi WS2812B Datasheet", url: "https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf" },
    l298n: { title: "ST L298 Datasheet", url: "http://www.st.com/st-web-ui/static/active/en/resource/technical/document/datasheet/CD00000240.pdf" },
    a4988: { title: "Pololu A4988 Breakout", url: "https://www.pololu.com/product/2980/pictures" },
    uln2003: { title: "TI ULN2003A Datasheet", url: "http://www.ti.com/lit/ds/symlink/uln2003a.pdf" },
    max485: { title: "Maxim MAX485E Datasheet", url: "https://datasheets.maximintegrated.com/en/ds/MAX1487E-MAX491E.pdf" },
    max3485: { title: "Maxim MAX3485 Datasheet", url: "https://datasheets.maximintegrated.com/en/ds/MAX3483-MAX3491.pdf" },
    w5500: { title: "WIZnet W5500 Datasheet", url: "http://wizwiki.net/wiki/lib/exe/fetch.php/products:w5500:w5500_ds_v109e.pdf" },
    ra02: { title: "Ai-Thinker Ra-02 LoRa", url: "http://wiki.ai-thinker.com/_media/lora/docs/c048ps01a1_ra-02_product_specification_v1.1.pdf" },
    nrf24: { title: "Nordic nRF24L01+ Specification", url: "http://www.nordicsemi.com/eng/content/download/2726/34069/file/nRF24L01P_Product_Specification_1_0.pdf" },
    sim800: { title: "SIMCom SIM800C Hardware Design", url: "http://simcom.ee/documents/SIM800C/SIM800C_Hardware_Design_V1.05.pdf" },
    pn532: { title: "NXP PN532 Datasheet", url: "https://www.nxp.com/docs/en/nxp/data-sheets/PN532_C1.pdf" },
    ds3231: { title: "Maxim DS3231 Datasheet", url: "http://datasheets.maximintegrated.com/en/ds/DS3231.pdf" },
    pcf8574: { title: "NXP PCF8574 Datasheet", url: "https://www.nxp.com/docs/en/data-sheet/PCF8574_PCF8574A.pdf" },
    lm2596: { title: "TI LM2596 Datasheet", url: "http://www.ti.com/lit/ds/symlink/lm2596.pdf" },
    tsop: { title: "Vishay TSOP382xx Datasheet", url: "http://www.vishay.com/docs/82491/tsop382.pdf" },
    ccs811: { title: "ScioSense CCS811 Datasheet", url: "https://www.sciosense.com/wp-content/uploads/documents/SC-001232-DS-3-CCS811B-Datasheet-Revision-2.pdf" },
    bme680: { title: "Bosch BME680 Datasheet", url: "https://ae-bst.resource.bosch.com/media/_tech/media/datasheets/BST-BME680-DS001.pdf" },
    apds9960: { title: "Broadcom APDS-9960 Datasheet", url: "https://docs.broadcom.com/doc/AV02-4191EN" },
    lis3dh: { title: "ST LIS3DH Datasheet", url: "https://www.st.com/resource/en/datasheet/cd00274221.pdf" },
  };
  Object.assign(S, D);

  const G = { out: "เอาต์พุต", in: "สวิตช์และตรวจจับ", ana: "แอนะล็อก", air: "อุณหภูมิและอากาศ", pos: "ระยะ น้ำหนัก การเคลื่อนไหว", elec: "วัดไฟฟ้า", water: "น้ำและดิน", disp: "จอและไฟแสดงผล", com: "สื่อสารและต่อขยาย", mot: "มอเตอร์", psu: "แหล่งจ่ายไฟ" };
  C.groups = [G.out, G.in, G.air, G.pos, G.elec, G.water, G.ana, G.disp, G.com, G.mot, G.psu];
  const P = (name, type, extra = {}) => ({ name, type, ...extra });
  const pw = (name, desc, extra = {}) => P(name, "power", { desc, ...extra });
  const gnd = (name = "GND", desc) => P(name, "gnd", desc ? { desc } : {});
  const nc = (name, desc) => P(name, "nc", { desc });
  const sig = (name, role, kind, desc, extra = {}) => P(name, "signal", { role, kind, desc, ...extra });
  const L3 = { sets_logic: true };
  const i2c = (max) => [sig("SCL", "scl", "scl", "I²C clock", max ? { max } : {}), sig("SDA", "sda", "sda", "I²C data", max ? { max } : {})];
  const REMOTE = [["off", "ปิดไว้"], ["follow", "ติดตามอินพุตแรก"], ["blink", "สลับทดสอบทุกช่วง"], ["remote", "สั่งจากเว็บ (หน้าควบคุม)"]];
  const one = (v) => ({ defaultVariant: "std", variants: { std: v } });
  const bool = (key, name) => ({ key, name, type: "bool" });
  const num = (key, name, unit, decimals = 1) => ({ key, name, unit, type: "float", decimals });
  const DIV = (pin, r1 = "10 kΩ", r2 = "20 kΩ") => ({ kind: "divider", pin, r1, r2, why: "ลดสัญญาณ 5 V ให้ไม่เกิน 3.3 V ก่อนเข้าขาบอร์ด" });
  const ORDER = "ลำดับขาบนโมดูลแต่ละยี่ห้อต่างกัน ดูตัวอักษรบนบอร์ดก่อนต่อ";

  // the first parts move into the new groups
  const regroup = { led_builtin: G.out, led: G.out, relay: G.out, buzzer: G.out, button: G.in, pir: G.in, pot: G.ana, ldr: G.ana, soil: G.water, dht22: G.air, ds18b20: G.air, bme280: G.air };
  for (const [k, g] of Object.entries(regroup)) C.parts[k].group = g;
  const bme = C.parts.bme280.variants;
  for (const v of Object.values(bme)) for (const p of v.pins) if (p.kind === "sda" || p.kind === "scl") p.max = 3.6;
  bme.gy4b = { ...bme.gy4, label: "โมดูล GY 4 ขา · 0x77", short: "0x77", addr: 0x77, i2c_addr: ["0x77"], addr_note: "ย้ายจุดบัดกรี SDO กลับเพื่อเป็น 0x76" };
  bme.gy6b = { ...bme.gy6, label: "โมดูล 6 ขา · 0x77 (SDO ต่อ 3V3)", short: "0x77", addr: 0x77, i2c_addr: ["0x77"], addr_note: "ต่อ SDO เข้า GND เพื่อเป็น 0x76",
    pins: bme.gy6.pins.map((p) => (p.name === "SDO" ? pw("SDO", "ต่อ 3V3 = ที่อยู่ 0x77 (ห้ามปล่อยลอย)") : p)) };
  C.parts.pir.variants.module.pins.find((p) => p.name === "OUT").hi = 3.3;

  const relayN = (n) => ({
    name: `รีเลย์ ${n} ช่อง (โมดูล 5 V)`, short: `รีเลย์ ${n} ช่อง`, group: G.out, color: "#ffb020", sources: [S.relay], since: "0.3.0",
    multi: Array.from({ length: n }, (_, i) => ({ fw: "relay", pins: { in: `IN${i + 1}` }, tag: i })), modes: REMOTE, defaultMode: "off",
    desc: `รีเลย์ ${n} ช่องพร้อมออปโต้ สั่งด้วย LOW · ถอดจัมเปอร์ JD-VCC แล้วแยกไฟ: VCC = 3V3, JD-VCC = 5 V`,
    ...one({ label: "ออปโต้ + JD-VCC", short: "LOW=ติด", supply: [3.0, 5.5], current_ma: 5 * n, active_low: true, memo: true,
      pins: [gnd(), ...Array.from({ length: n }, (_, i) => sig(`IN${i + 1}`, "in", "out", `สั่งช่อง ${i + 1} (LOW = ติด)`)), pw("VCC", "ฝั่งออปโต้: ไฟเท่าระดับสัญญาณของบอร์ด", { supply: [3.0, 3.6], rail5: [4.5, 5.5] }), pw("JD-VCC", `ไฟขดลวด 5 V (ติดครบ ${n} ช่องราว ${71 * n} mA)`, { supply: [4.5, 5.5] })],
      facts: [`ขดลวด SRD-05VDC ตัวละ 71.4 mA ติดพร้อมกัน ${n} ตัวราว ${71 * n} mA`, ...(n > 2 ? ["กระแสขดลวดรวมสูง ใช้แหล่งจ่าย 5 V แยกและต่อ GND ร่วมกัน"] : [])] }),
    tags: Array.from({ length: n }, (_, i) => bool(`relay${i + 1}`, `รีเลย์ ${i + 1}`)),
  });

  Object.assign(C.parts, {
    // ---- outputs ----
    relay2: relayN(2), relay4: relayN(4), relay8: relayN(8),
    ssr: { name: "โซลิดสเตตรีเลย์ (SSR)", short: "SSR", group: G.out, color: "#ffb020", fw: "relay", modes: REMOTE, defaultMode: "off",
      desc: "ตัดต่อไฟ AC โดยไม่มีหน้าสัมผัส ใช้กับฮีตเตอร์หรือโหลดที่ตัดต่อบ่อย · ติดแผ่นระบายความร้อนเมื่อกระแสสูง",
      defaultVariant: "panel", variants: {
        panel: { label: "ติดแผง 40 A (SSR-40DA)", short: "3–32 V", current_ma: 0, memo: true, pins: [sig("3 (+)", "in", "out", "ขั้วควบคุม + (3–32 VDC)"), gnd("4 (−)", "ขั้วควบคุม −"), nc("1–2 AC", "ฝั่งโหลด AC แยกจากวงจรนี้")],
          facts: ["กระแสฝั่งควบคุมราว 7–12 mA อยู่ในช่วงที่ขา GPIO จ่ายได้"] },
        g3mb: { label: "โมดูล 2 A (G3MB-202P)", short: "5 V", supply: [4.5, 5.5], current_ma: 15, active_low: true, memo: true, pins: [pw("DC+", "5 V"), gnd("DC−"), sig("CH1", "in", "out", "LOW = ติด"), nc("AC", "ฝั่งโหลด AC")], facts: [ORDER] } },
      tags: [bool("ssr", "SSR")] },
    mosfet: { name: "โมดูล MOSFET (ขับโหลด DC)", short: "MOSFET", group: G.out, color: "#ffb020", fw: "relay", modes: REMOTE, defaultMode: "off",
      desc: "เปิดปิดปั๊ม พัดลม หลอดไฟ หรือวาล์ว DC · โหลดที่มีขดลวดต้องใส่ไดโอดคร่อม",
      defaultVariant: "lr7843", variants: {
        lr7843: { label: "LR7843 มีออปโต้", short: "≤30 V", current_ma: 0, memo: true, pins: [sig("PWM", "in", "out", "HIGH = เปิด"), gnd("GND"), nc("V+ V−", "ไฟและโหลด DC")], facts: ["ขับด้วยสัญญาณ 3.3 V ได้"] },
        irf520: { label: "IRF520 (ต้องการ 5 V)", short: "≤24 V", supply: [3.0, 5.5], current_ma: 0, memo: true, warn: ["IRF520 เปิดไม่เต็มที่ด้วยสัญญาณ 3.3 V จะร้อนเมื่อกระแสเกินราว 1 A"], pins: [sig("SIG", "in", "out", "HIGH = เปิด"), pw("VCC", "3V3"), gnd(), nc("VIN V±", "ไฟและโหลด DC")] } },
      tags: [bool("mosfet", "MOSFET")] },

    // ---- switches and detectors ----
    toggle: { name: "สวิตช์โยก", short: "สวิตช์โยก", group: G.in, color: "#2fd06a", fw: "button", sources: [S.gpio], desc: "ต่อระหว่างขาบอร์ดกับ GND ใช้ pull-up ในชิป · ต่อวงจร = ON",
      ...one({ label: "2 ขั้ว", short: "SPST", pins: [sig("1", "sig", "in", "ต่อ GPIO"), gnd("2", "ต่อ GND")] }), tags: [bool("switch1", "สวิตช์")] },
    reed: { name: "สวิตช์แม่เหล็กประตู MC-38", short: "รีดสวิตช์", group: G.in, color: "#2fd06a", fw: "button", desc: "แม่เหล็กเข้าใกล้ = ต่อวงจร (ประตูปิด = ON)",
      ...one({ label: "2 สาย", short: "NO", memo: true, pins: [sig("สาย 1", "sig", "in", "ต่อ GPIO"), gnd("สาย 2", "ต่อ GND")], facts: ["สายยาวในโรงงานควรใช้ pull-up ภายนอก 4.7–10 kΩ"] }), tags: [bool("door_closed", "ประตูปิด")] },
    limit: { name: "ลิมิตสวิตช์ (ไมโครสวิตช์)", short: "ลิมิตสวิตช์", group: G.in, color: "#2fd06a", fw: "button", desc: "ก้านลูกล้อถูกกด = ON เมื่อต่อขั้ว NO",
      ...one({ label: "3 ขั้ว COM NO NC", short: "NO", memo: true, pins: [gnd("COM", "ต่อ GND"), sig("NO", "sig", "in", "ต่อ GPIO"), nc("NC", "ไม่ใช้")] }), tags: [bool("limit", "ลิมิตสวิตช์")] },
    estop: { name: "ปุ่มหยุดฉุกเฉิน (อ่านสถานะ)", short: "E-Stop", group: G.in, color: "#e5484d", fw: "button", desc: "ใช้อ่านสถานะอย่างเดียว วงจรหยุดฉุกเฉินต้องตัดไฟด้วยสายตรงเสมอ ห้ามพึ่งเครือข่าย",
      ...one({ label: "หน้าสัมผัส NC ช่วย", short: "NC", pins: [sig("11", "sig", "in", "หน้าสัมผัส NC ต่อ GPIO"), gnd("12", "ต่อ GND")], facts: ["ปกติ (ไม่กด) วงจรต่อ = ON · กดหรือสายขาด = OFF"] }), tags: [bool("estop_ok", "วงจรฉุกเฉินปกติ")] },
    radar: { name: "เรดาร์ตรวจจับคน RCWL-0516", short: "เรดาร์", group: G.in, color: "#2fd06a", fw: "pir", desc: "ตรวจการเคลื่อนไหวทะลุพลาสติกได้ · OUT เป็น 3.3 V",
      ...one({ label: "5 ขา", short: "4–28 V", supply: [4, 28], current_ma: 3, memo: true, pins: [nc("3V3", "ไฟออก 3.3 V ไม่ต้องต่อ"), gnd(), sig("OUT", "out", "inAny", "HIGH 3.3 V = พบการเคลื่อนไหว", { hi: 3.3 }), pw("VIN", "4–28 V → 5 V"), nc("CDS", "ช่องใส่ LDR")] }), tags: [bool("motion", "ตรวจพบการเคลื่อนไหว")] },
    ir_obs: { name: "เซนเซอร์ IR ตรวจวัตถุ", short: "IR วัตถุ", group: G.in, color: "#2fd06a", fw: "button", sources: [S.lm393], desc: "พบวัตถุ = LOW · ปรับระยะที่ตัวต้านทานปรับค่า",
      ...one({ label: "3 ขา", short: "LM393", supply: [3.0, 5.5], current_ma: 20, memo: true, pins: [pw("VCC", "3V3", L3), gnd(), sig("OUT", "sig", "in", "LOW = พบวัตถุ")], facts: ["ระยะ 2–30 ซม. ขึ้นกับสีของวัตถุ", ORDER] }), tags: [bool("object", "พบวัตถุ")] },
    line: { name: "เซนเซอร์เส้น TCRT5000", short: "จับเส้น", group: G.in, color: "#2fd06a", fw: "button", sources: [S.lm393], desc: "ตรวจเส้นดำบนพื้นขาว หรือนับชิ้นงานระยะใกล้",
      ...one({ label: "4 ขา", short: "D0", supply: [3.0, 5.5], current_ma: 20, memo: true, pins: [pw("VCC", "3V3", L3), gnd(), sig("D0", "sig", "in", "LOW = สะท้อนแสง"), nc("A0", "แอนะล็อก (ไม่ใช้)")], facts: [ORDER] }), tags: [bool("line", "พบเส้น")] },
    touch: { name: "ปุ่มสัมผัส TTP223", short: "ปุ่มสัมผัส", group: G.in, color: "#2fd06a", fw: "pir", desc: "แตะ = HIGH",
      ...one({ label: "3 ขา", short: "2–5.5 V", supply: [2.0, 5.5], current_ma: 0.1, memo: true, pins: [gnd(), sig("I/O", "out", "inAny", "HIGH = แตะ"), pw("VCC", "3V3", L3)], facts: [ORDER] }), tags: [bool("touch", "ปุ่มสัมผัส")] },
    vibration: { name: "เซนเซอร์สั่น SW-420", short: "สั่น", group: G.in, color: "#2fd06a", fw: "pir", sources: [S.lm393], desc: "สั่นเกินค่าที่ตั้ง = HIGH",
      ...one({ label: "3 ขา", short: "DO", supply: [3.0, 5.5], current_ma: 15, memo: true, pins: [pw("VCC", "3V3", L3), gnd(), sig("DO", "out", "inAny", "HIGH = สั่น")], facts: ["บอกได้แค่ สั่น/ไม่สั่น ถ้าต้องวัดความแรงใช้ MPU-6050", ORDER] }), tags: [bool("vibration", "ตรวจพบการสั่น")] },
    hall: { name: "เซนเซอร์แม่เหล็ก Hall A3144", short: "Hall", group: G.in, color: "#2fd06a", fw: "button", desc: "แม่เหล็กเข้าใกล้ = LOW ใช้นับรอบหรือจับตำแหน่ง",
      ...one({ label: "โมดูล 3 ขา", short: "DO", supply: [3.0, 5.5], current_ma: 8, memo: true, pins: [sig("S", "sig", "in", "LOW = พบแม่เหล็ก"), pw("+", "3V3", L3), gnd("−")], facts: ["ชิป A3144 ระบุไฟ 4.5–24 V โมดูลที่ใช้ชิปนี้อาจไม่ทำงานที่ 3.3 V ทดสอบก่อน", ORDER] }), tags: [bool("magnet", "พบแม่เหล็ก")] },
    flame: { name: "เซนเซอร์เปลวไฟ", short: "เปลวไฟ", group: G.in, color: "#e5484d", fw: "button", sources: [S.lm393], desc: "ตรวจแสงอินฟราเรดจากเปลวไฟ · ไม่ใช่อุปกรณ์แจ้งเหตุเพลิงไหม้ตามมาตรฐาน",
      ...one({ label: "4 ขา", short: "DO", supply: [3.0, 5.5], current_ma: 15, memo: true, pins: [pw("VCC", "3V3", L3), gnd(), sig("DO", "sig", "in", "LOW = พบเปลวไฟ"), nc("AO", "แอนะล็อก (ไม่ใช้)")], facts: [ORDER] }), tags: [bool("flame", "พบเปลวไฟ")] },
    sound: { name: "เซนเซอร์เสียง", short: "เสียง", group: G.in, color: "#2fd06a", fw: "ldr", sources: [S.lm393], desc: "ระดับเสียงโดยประมาณจากไมโครโฟน ไม่ใช่เครื่องวัดเดซิเบล",
      ...one({ label: "4 ขา", short: "AO", supply: [3.0, 5.5], current_ma: 5, memo: true, pins: [sig("AO", "ao", "analog", "แรงดันตามเสียง"), gnd("G"), pw("+", "3V3", L3), nc("DO", "ดิจิทัล (ไม่ใช้)")], facts: [ORDER] }), tags: [num("sound_pct", "ระดับเสียง", "%", 0)] },
    encoder: { name: "โรตารีเอนโค้ดเดอร์ KY-040", short: "เอนโค้ดเดอร์", group: G.in, color: "#2fd06a", fw: null, desc: "หมุนปรับค่าแบบเป็นจังหวะ มีปุ่มกดในตัว",
      ...one({ label: "5 ขา", short: "20 จังหวะ", supply: [3.0, 5.5], current_ma: 1, memo: true, pins: [sig("CLK", "clk", "in", "เฟส A"), sig("DT", "dt", "in", "เฟส B"), sig("SW", "sw", "in", "ปุ่มกด"), pw("+", "3V3", L3), gnd()] }), tags: [num("encoder", "ตำแหน่งเอนโค้ดเดอร์", "", 0)] },
    keypad: { name: "ปุ่มกดเมทริกซ์ 4×4", short: "คีย์แพด 4×4", group: G.in, color: "#2fd06a", fw: null, desc: "แถว 4 ขา หลัก 4 ขา",
      ...one({ label: "8 ขา", short: "16 ปุ่ม", memo: true, pins: [1, 2, 3, 4].map((i) => sig("R" + i, "r" + i, "out", "แถว " + i)).concat([1, 2, 3, 4].map((i) => sig("C" + i, "c" + i, "in", "หลัก " + i))) }), tags: [num("key", "ปุ่มที่กด", "", 0)] },
    joystick: { name: "จอยสติก 2 แกน", short: "จอยสติก", group: G.in, color: "#33d0ff", since: "0.3.0", sources: [S.adc], desc: "สองแกนแอนะล็อกและปุ่มกด",
      multi: [{ fw: "pot", pins: { wiper: "VRx" }, tag: 0 }, { fw: "pot", pins: { wiper: "VRy" }, tag: 1 }, { fw: "button", pins: { sig: "SW" }, tag: 2 }],
      ...one({ label: "5 ขา", short: "X Y SW", supply: [3.0, 5.5], current_ma: 1, memo: true, pins: [gnd(), pw("+5V", "3V3 (ให้ค่าไม่เกินที่บอร์ดรับได้)", L3), sig("VRx", "wiper", "analog", "แกน X"), sig("VRy", "wiper", "analog", "แกน Y"), sig("SW", "sig", "in", "ปุ่มกด")] }),
      tags: [num("joy_x", "แกน X", "%", 0), num("joy_y", "แกน Y", "%", 0), bool("joy_btn", "ปุ่มจอยสติก")] },
    ir_rx: { name: "ตัวรับรีโมต IR 38 kHz", short: "รับ IR", group: G.in, color: "#2fd06a", fw: null, sources: [D.tsop], desc: "รับรหัสจากรีโมต",
      ...one({ label: "TSOP38238", short: "38 kHz", supply: [2.5, 5.5], current_ma: 0.4, memo: true, pins: [sig("OUT", "out", "inAny", "LOW เมื่อมีสัญญาณ"), gnd(), pw("VS", "3V3", L3)] }), tags: [num("ir_code", "รหัสรีโมต", "", 0)] },

    // ---- temperature and air ----
    dht11: { name: "DHT11 อุณหภูมิ-ความชื้น", short: "DHT11", group: G.air, color: "#338ced", fw: "dht11", since: "0.4.0", sources: [D.dht11], desc: "รุ่นประหยัด 0–50 °C 20–90 %RH · อ่านได้ไม่ถี่กว่า 1 วินาที",
      ...one({ label: "โมดูล 3 ขา", short: "โมดูล", supply: [3.3, 5.5], current_ma: 1, pins: [sig("S", "data", "data", "สายข้อมูล"), pw("+", "3V3", L3), gnd("−")], facts: ["ความแม่นยำ ±2 °C ±5 %RH", ORDER] }), tags: [num("temp_c", "อุณหภูมิ", "°C", 0), num("humid_pct", "ความชื้นสัมพัทธ์", "%RH", 0)] },
    sht31: { name: "SHT31 อุณหภูมิ-ความชื้น (I²C)", short: "SHT31", group: G.air, color: "#c78a3b", fw: "sht3x", since: "0.4.0", desc: "ความแม่นยำ ±0.2 °C ±2 %RH", defaultVariant: "a44", variants: {
        a44: { label: "โมดูล 6 ขา · 0x44", short: "0x44", supply: [2.4, 5.5], current_ma: 1, addr: 0x44, i2c_addr: ["0x44"], addr_note: "ต่อ AD เข้าไฟเพื่อเป็น 0x45", pins: [pw("VIN", "3V3"), gnd(), ...i2c(5.5), nc("AD", "ลอย/GND = 0x44"), nc("AL", "แจ้งเตือน")] },
        a45: { label: "โมดูล 6 ขา · 0x45", short: "0x45", supply: [2.4, 5.5], current_ma: 1, addr: 0x45, i2c_addr: ["0x45"], addr_note: "ปล่อย AD ลอยเพื่อเป็น 0x44", pins: [pw("VIN", "3V3"), gnd(), ...i2c(5.5), pw("AD", "ต่อ 3V3 = ที่อยู่ 0x45"), nc("AL", "แจ้งเตือน")] } },
      tags: [num("temp_c", "อุณหภูมิ", "°C", 2), num("humid_pct", "ความชื้นสัมพัทธ์", "%RH")] },
    sht41: { name: "SHT40/SHT41 อุณหภูมิ-ความชื้น (I²C)", short: "SHT4x", group: G.air, color: "#c78a3b", fw: "sht4x", since: "0.4.0", sources: [D.sht4x], desc: "รุ่นใหม่ กินไฟต่ำ ที่อยู่ 0x44",
      ...one({ label: "โมดูล 4 ขา", short: "0x44", supply: [3.0, 5.5], current_ma: 1, addr: 0x44, i2c_addr: ["0x44"], addr_note: "SHT4x รุ่นทั่วไปมีที่อยู่เดียว ใช้ SHT31 0x45 แทนอีกตัว", pins: [pw("VIN", "3V3"), gnd(), ...i2c(3.6)], facts: ["ชิป SHT4x รับไฟ 1.08–3.6 V (datasheet Sensirion)"] }), tags: [num("temp_c", "อุณหภูมิ", "°C", 2), num("humid_pct", "ความชื้นสัมพัทธ์", "%RH")] },
    aht20: { name: "AHT20 อุณหภูมิ-ความชื้น (I²C)", short: "AHT20", group: G.air, color: "#c78a3b", fw: "aht20", since: "0.4.0", desc: "ราคาประหยัด ±0.3 °C ±2 %RH ที่อยู่ 0x38",
      ...one({ label: "โมดูล 4 ขา", short: "0x38", supply: [2.2, 5.5], current_ma: 1, addr: 0x38, i2c_addr: ["0x38"], addr_note: "AHT20 มีที่อยู่เดียว", memo: true, pins: [pw("VIN", "3V3"), gnd(), ...i2c(5.5)], facts: [ORDER] }), tags: [num("temp_c", "อุณหภูมิ", "°C"), num("humid_pct", "ความชื้นสัมพัทธ์", "%RH")] },
    lm35: { name: "LM35 อุณหภูมิ", short: "LM35", group: G.air, color: "#c78a3b", fw: "analog", since: "0.4.0", lin: [0, 0.1], sources: [D.lm35], desc: "ออก 10 mV ต่อ 1 °C (0 °C = 0 V) ต่อขาแอนะล็อกได้ตรง",
      ...one({ label: "TO-92", short: "10 mV/°C", supply: [4, 30], current_ma: 0.1, pins: [pw("+VS", "4–30 V → 5 V"), sig("VOUT", "sig", "analog", "0–1.5 V", { hi: 1.5 }), gnd()], facts: ["มองด้านแบน ขาชี้ลง: ซ้าย→ขวา = +VS, VOUT, GND"] }), tags: [num("temp_c", "อุณหภูมิ", "°C")] },
    tmp36: { name: "TMP36 อุณหภูมิ", short: "TMP36", group: G.air, color: "#c78a3b", fw: "analog", since: "0.4.0", lin: [500, 0.1], sources: [D.tmp36], desc: "ออก 750 mV ที่ 25 °C และ 10 mV ต่อ 1 °C",
      ...one({ label: "TO-92", short: "10 mV/°C", supply: [2.7, 5.5], current_ma: 0.05, pins: [pw("+VS", "3V3"), sig("VOUT", "sig", "analog", "0.1–2.0 V", { hi: 2 }), gnd()] }), tags: [num("temp_c", "อุณหภูมิ", "°C")] },
    ntc: { name: "เทอร์มิสเตอร์ NTC 10 kΩ", short: "NTC 10k", group: G.air, color: "#c78a3b", fw: "ntc", since: "0.4.0", sources: [S.adc], desc: "ต่อเป็นตัวแบ่งแรงดันกับ 10 kΩ · ค่า B 3950",
      ...one({ label: "หัววัด 2 สาย", short: "B3950", current_ma: 0.17, memo: true, pins: [sig("สาย 1", "sig", "analog", "จุดกลางตัวแบ่งแรงดัน"), gnd("สาย 2", "ต่อ GND")], extras: [{ kind: "pullup3v3", from: "สาย 1", value: "10 kΩ", why: "ตัวต้านทานคงที่ของตัวแบ่งแรงดัน ใช้ชนิด 1%" }] }), tags: [num("temp_c", "อุณหภูมิ", "°C")] },
    max6675: { name: "เทอร์โมคัปเปิล K + MAX6675", short: "MAX6675", group: G.air, color: "#c78a3b", fw: "max6675", since: "0.4.0", desc: "วัดอุณหภูมิสูง 0–1024 °C ละเอียด 0.25 °C",
      ...one({ label: "โมดูล 5 ขา", short: "K", supply: [3.0, 5.5], current_ma: 1.5, memo: true, pins: [gnd(), pw("VCC", "3V3", L3), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา"), sig("CS", "cs", "cs", "เลือกชิป"), sig("SO", "so", "miso", "ข้อมูล")] }), tags: [num("tc_temp_c", "อุณหภูมิเทอร์โมคัปเปิล", "°C")] },
    max31855: { name: "เทอร์โมคัปเปิล K + MAX31855", short: "MAX31855", group: G.air, color: "#c78a3b", fw: "max31855", since: "0.4.0", sources: [D.max31855], desc: "−200 ถึง 1350 °C (ชนิด K) ตรวจสายขาดได้",
      ...one({ label: "โมดูล 5 ขา", short: "K", supply: [3.0, 3.6], current_ma: 1, pins: [pw("VCC", "3V3"), gnd(), sig("DO", "so", "miso", "ข้อมูล"), sig("CS", "cs", "cs", "เลือกชิป", { max: 3.6 }), sig("CLK", "sck", "sck", "สัญญาณนาฬิกา", { max: 3.6 })] }), tags: [num("tc_temp_c", "อุณหภูมิเทอร์โมคัปเปิล", "°C")] },
    max31865: { name: "PT100 + MAX31865", short: "MAX31865", group: G.air, color: "#c78a3b", fw: "max31865", since: "0.4.0", sources: [D.max31865], desc: "อ่าน RTD แบบ 2/3/4 สาย · ตัวต้านทานอ้างอิง 430 Ω สำหรับ PT100",
      ...one({ label: "PT100 3 สาย", short: "SPI", supply: [3.0, 5.5], current_ma: 2, pins: [pw("VIN", "3V3", L3), gnd(), nc("3V3", "ไฟออก"), sig("CLK", "sck", "sck", "สัญญาณนาฬิกา"), sig("SDO", "so", "miso", "ข้อมูลออก"), sig("SDI", "si", "mosi", "ข้อมูลเข้า"), sig("CS", "cs", "cs", "เลือกชิป")], facts: ["ตั้งจัมเปอร์บนโมดูลให้ตรงกับหัววัด 3 สาย"] }), tags: [num("rtd_temp_c", "อุณหภูมิ PT100", "°C", 2)] },
    mlx90614: { name: "วัดอุณหภูมิไม่สัมผัส MLX90614", short: "MLX90614", group: G.air, color: "#e5484d", fw: "mlx90614", since: "0.4.0", desc: "วัดอุณหภูมิผิววัตถุด้วยอินฟราเรด",
      ...one({ label: "โมดูล 4 ขา", short: "0x5A", supply: [3.0, 5.5], current_ma: 2, addr: 0x5a, i2c_addr: ["0x5A"], addr_note: "ที่อยู่เริ่มต้นเดียวกันทุกตัว", memo: true, pins: [pw("VIN", "3V3", L3), gnd(), ...i2c()] }), tags: [num("object_temp_c", "อุณหภูมิวัตถุ", "°C"), num("ambient_temp_c", "อุณหภูมิรอบเซนเซอร์", "°C")] },
    scd41: { name: "SCD40/SCD41 CO₂ (I²C)", short: "SCD4x", group: G.air, color: "#0aac23", fw: "scd4x", since: "0.4.0", sources: [D.scd4x], desc: "วัด CO₂ จริงด้วยแสง พร้อมอุณหภูมิและความชื้น · วัดใหม่ทุก 5 วินาที",
      ...one({ label: "โมดูล 4 ขา", short: "0x62", supply: [2.4, 5.5], current_ma: 20, addr: 0x62, i2c_addr: ["0x62"], addr_note: "SCD4x มีที่อยู่เดียว", pins: [gnd(), pw("VDD", "3V3"), ...i2c(5.5)], facts: ["กระแสสูงสุดช่วงวัดราว 200 mA"] }), tags: [num("co2_ppm", "CO₂", "ppm", 0), num("temp_c", "อุณหภูมิ", "°C"), num("humid_pct", "ความชื้นสัมพัทธ์", "%RH")] },
    mhz19: { name: "MH-Z19B CO₂ (UART)", short: "MH-Z19", group: G.air, color: "#0aac23", fw: "mhz19", since: "0.4.0", desc: "วัด CO₂ แบบ NDIR สื่อสาร UART 9600 · อุ่นเครื่อง 3 นาที",
      ...one({ label: "4 สายที่ใช้", short: "UART", supply: [4.5, 5.5], current_ma: 60, memo: true, pins: [pw("Vin", "5 V"), gnd(), sig("Tx", "rx", "urx", "ต่อขารับของบอร์ด (3.3 V)", { hi: 3.3 }), sig("Rx", "tx", "utx", "ต่อขาส่งของบอร์ด")] }), tags: [num("co2_ppm", "CO₂", "ppm", 0)] },
    pms: { name: "ฝุ่น PM2.5 PMS5003/7003 (UART)", short: "PMS PM2.5", group: G.air, color: "#8a8d91", fw: "pms", since: "0.4.0", desc: "นับฝุ่นด้วยเลเซอร์ ส่งค่าเองทุกวินาทีที่ 9600 · มีพัดลมในตัว",
      ...one({ label: "3 สายที่ใช้", short: "UART", supply: [4.5, 5.5], current_ma: 100, memo: true, pins: [pw("VCC", "5 V (พัดลม)"), gnd(), sig("TX", "rx", "urx", "ข้อมูล 3.3 V", { hi: 3.3 }), nc("RX", "ไม่ต้องต่อ (โหมดส่งเอง)")], facts: ["ขา RX/SET รับได้ 3.3 V เท่านั้น"] }), tags: [num("pm1", "PM1.0", "µg/m³", 0), num("pm25", "PM2.5", "µg/m³", 0), num("pm10", "PM10", "µg/m³", 0)] },
    mq: { name: "เซนเซอร์ก๊าซ MQ", short: "MQ", group: G.air, color: "#e5484d", fw: "ldr", sources: [S.lm393], desc: "ต้องอุ่นไส้ความร้อนก่อนใช้ · ค่าที่ได้เป็นระดับเทียบ (%) ถ้าต้องการ ppm ต้องสอบเทียบเอง · ห้ามใช้แทนเครื่องเตือนก๊าซตามมาตรฐาน",
      defaultVariant: "mq2", variants: Object.fromEntries([["mq2", "MQ-2", "ควัน LPG"], ["mq3", "MQ-3", "แอลกอฮอล์"], ["mq4", "MQ-4", "มีเทน"], ["mq5", "MQ-5", "LPG ก๊าซธรรมชาติ"], ["mq6", "MQ-6", "LPG บิวเทน"], ["mq7", "MQ-7", "คาร์บอนมอนอกไซด์"], ["mq8", "MQ-8", "ไฮโดรเจน"], ["mq9", "MQ-9", "CO ก๊าซติดไฟ"], ["mq135", "MQ-135", "คุณภาพอากาศ"]].map(([k, t, u]) =>
        [k, { label: `${t} (${u})`, short: t, supply: [4.5, 5.5], current_ma: 150, memo: true, pins: [pw("VCC", "5 V (ไส้ความร้อนกิน ~150 mA)"), gnd(), nc("DO", "ดิจิทัล (ไม่ใช้)"), sig("AO", "ao", "analog", "0–5 V ต้องลดแรงดัน", { hi: 5 })], extras: [DIV("AO")], facts: ["อุ่นเครื่องต่อเนื่อง 24–48 ชั่วโมงก่อนสอบเทียบครั้งแรก", ORDER] }])),
      tags: [num("gas_pct", "ระดับก๊าซ", "%", 0)] },
    bh1750: { name: "BH1750 ความสว่าง (I²C)", short: "BH1750", group: G.air, color: "#ffb020", fw: "bh1750", since: "0.4.0", desc: "วัดเป็นลักซ์ 1–65535 lx",
      defaultVariant: "a23", variants: {
        a23: { label: "โมดูล 5 ขา · 0x23", short: "0x23", supply: [3.0, 5.5], current_ma: 0.2, addr: 0x23, i2c_addr: ["0x23"], addr_note: "ต่อ ADDR เข้าไฟเพื่อเป็น 0x5C", memo: true, pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), gnd("ADDR", "GND = 0x23")] },
        a5c: { label: "โมดูล 5 ขา · 0x5C", short: "0x5C", supply: [3.0, 5.5], current_ma: 0.2, addr: 0x5c, i2c_addr: ["0x5C"], addr_note: "ต่อ ADDR เข้า GND เพื่อเป็น 0x23", memo: true, pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), pw("ADDR", "3V3 = 0x5C")] } },
      tags: [num("lux", "ความสว่าง", "lx", 0)] },
    uv: { name: "เซนเซอร์ UV GUVA-S12SD", short: "UV", group: G.air, color: "#7c5cff", fw: "analog", since: "0.4.0", lin: [0, 0.01], prop: true, desc: "แรงดันออกแปรตามรังสี UV · ดัชนี UV ≈ แรงดัน / 0.1 V",
      ...one({ label: "3 ขา", short: "0–1 V", supply: [2.5, 5.5], current_ma: 0.1, memo: true, pins: [gnd(), pw("VCC", "3V3"), sig("OUT", "sig", "analog", "0–1 V", { hi: 1.2 })], facts: [ORDER] }), tags: [num("uv_index", "ดัชนี UV", "", 1)] },
    bme680: { name: "BME680 อากาศ + ก๊าซ (I²C)", short: "BME680", group: G.air, color: "#7c5cff", fw: null, sources: [D.bme680], desc: "อุณหภูมิ ความชื้น ความกดอากาศ และความต้านทานก๊าซ",
      ...one({ label: "โมดูล 6 ขา", short: "0x76", supply: [3.0, 3.6], current_ma: 12, addr: 0x76, i2c_addr: ["0x76"], addr_note: "ต่อ SDO เข้า 3V3 เพื่อเป็น 0x77", pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), gnd("SDO", "GND = 0x76"), pw("CS", "3V3 = โหมด I²C")] }), tags: [num("air_temp_c", "อุณหภูมิอากาศ", "°C"), num("air_humid_pct", "ความชื้นอากาศ", "%RH"), num("pressure_hpa", "ความกดอากาศ", "hPa"), num("gas_kohm", "ความต้านทานก๊าซ", "kΩ")] },
    ccs811: { name: "CCS811 คุณภาพอากาศ (I²C)", short: "CCS811", group: G.air, color: "#0aac23", fw: null, sources: [D.ccs811], desc: "ประมาณค่า eCO₂ และ TVOC",
      ...one({ label: "โมดูล 5 ขา", short: "0x5A", supply: [3.0, 5.5], current_ma: 30, addr: 0x5a, i2c_addr: ["0x5A"], memo: true, pins: [pw("VCC", "3V3", L3), gnd(), ...i2c(3.6), gnd("WAK", "GND = ทำงานตลอด")] }), tags: [num("eco2_ppm", "eCO₂", "ppm", 0), num("tvoc_ppb", "TVOC", "ppb", 0)] },
    sgp40: { name: "SGP30/SGP40 VOC (I²C)", short: "SGP4x", group: G.air, color: "#0aac23", fw: null, desc: "ดัชนีสารระเหยในอากาศ",
      ...one({ label: "โมดูล 4 ขา", short: "0x59", supply: [3.0, 5.5], current_ma: 4, addr: 0x59, i2c_addr: ["0x59"], memo: true, pins: [pw("VIN", "3V3"), gnd(), ...i2c(3.6)] }), tags: [num("voc_index", "ดัชนี VOC", "", 0)] },

    // ---- distance, weight, motion ----
    hcsr04: { name: "วัดระยะอัลตราโซนิก HC-SR04", short: "HC-SR04", group: G.pos, color: "#33d0ff", fw: "hcsr04", since: "0.4.0", sources: [D.hcsr04], desc: "วัดระยะ 2–400 ซม. มุม 15° · ขา Echo เป็น 5 V ต้องลดแรงดันก่อนเข้าบอร์ด 3.3 V",
      ...one({ label: "5 V 4 ขา", short: "2–400 ซม.", supply: [4.5, 5.5], current_ma: 15, pins: [pw("Vcc", "5 V"), sig("Trig", "trig", "out", "พัลส์ 10 µs เริ่มวัด"), sig("Echo", "echo", "inAny", "ความกว้างพัลส์ = ระยะ (5 V)", { hi: 5 }), gnd("Gnd")], extras: [DIV("Echo", "1 kΩ", "2 kΩ")], facts: ["วัดซ้ำได้ไม่ถี่กว่า 60 ms", "ต่อ GND ก่อนสายอื่น"] }), tags: [num("distance_cm", "ระยะ", "ซม.")] },
    jsn: { name: "วัดระยะกันน้ำ JSN-SR04T", short: "JSN-SR04T", group: G.pos, color: "#33d0ff", fw: "hcsr04", since: "0.4.0", desc: "หัววัดกันน้ำพร้อมสาย ใช้วัดระดับน้ำในถัง · ระยะใกล้สุด ~20 ซม.",
      ...one({ label: "5 V 4 ขา", short: "20–600 ซม.", supply: [4.5, 5.5], current_ma: 30, memo: true, pins: [pw("5V", "5 V"), sig("Trig", "trig", "out", "พัลส์เริ่มวัด"), sig("Echo", "echo", "inAny", "ความกว้างพัลส์ = ระยะ", { hi: 5 }), gnd()], extras: [DIV("Echo", "1 kΩ", "2 kΩ")] }), tags: [num("level_cm", "ระยะถึงผิวน้ำ", "ซม.")] },
    vl53l0x: { name: "วัดระยะเลเซอร์ VL53L0X", short: "VL53L0X", group: G.pos, color: "#33d0ff", fw: null, sources: [D.vl53l0x], desc: "Time-of-Flight ระยะถึง 2 ม. (I²C 0x29)",
      ...one({ label: "โมดูล 6 ขา", short: "0x29", supply: [2.8, 5.5], current_ma: 19, addr: 0x29, i2c_addr: ["0x29"], memo: true, pins: [pw("VIN", "3V3", L3), gnd(), ...i2c(), nc("GPIO1", "แจ้งเตือน"), nc("XSHUT", "ปิดชิป")] }), tags: [num("distance_mm", "ระยะ", "มม.", 0)] },
    hx711: { name: "โหลดเซลล์ + HX711", short: "HX711", group: G.pos, color: "#0aac23", fw: "hx711", since: "0.4.0", lin: [0, 0.001], sources: [D.hx711], desc: "ชั่งน้ำหนัก · ต้องสอบเทียบค่าศูนย์และค่าคูณกับน้ำหนักจริง",
      ...one({ label: "โมดูล 4 ขา", short: "24 บิต", supply: [2.6, 5.5], current_ma: 1.5, pins: [gnd(), sig("DT", "dt", "inAny", "ข้อมูล"), sig("SCK", "sck", "out", "สัญญาณนาฬิกา"), pw("VCC", "3V3", L3)], facts: ["โหลดเซลล์ 4 สาย: แดง E+ ดำ E− ขาว A− เขียว A+ (ตรวจกับเอกสารของโหลดเซลล์)"] }), tags: [num("weight_kg", "น้ำหนัก", "กก.", 3)] },
    mpu6050: { name: "ความเร่ง/การสั่น MPU-6050", short: "MPU-6050", group: G.pos, color: "#338ced", fw: "mpu6050", since: "0.4.0", sources: [D.mpu6050], desc: "ความเร่ง 3 แกน ใช้ดูการสั่นของมอเตอร์",
      defaultVariant: "a68", variants: {
        a68: { label: "GY-521 · 0x68", short: "0x68", supply: [3.0, 5.5], current_ma: 4, addr: 0x68, i2c_addr: ["0x68"], addr_note: "ต่อ AD0 เข้า 3V3 เพื่อเป็น 0x69", pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), nc("XDA", "I²C เสริม"), nc("XCL", "I²C เสริม"), gnd("AD0", "GND = 0x68"), nc("INT", "แจ้งเตือน")] },
        a69: { label: "GY-521 · 0x69", short: "0x69", supply: [3.0, 5.5], current_ma: 4, addr: 0x69, i2c_addr: ["0x69"], addr_note: "ต่อ AD0 เข้า GND เพื่อเป็น 0x68", pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), nc("XDA", "I²C เสริม"), nc("XCL", "I²C เสริม"), pw("AD0", "3V3 = 0x69"), nc("INT", "แจ้งเตือน")] } },
      tags: [num("accel_x", "ความเร่งแกน X", "g", 3), num("accel_y", "ความเร่งแกน Y", "g", 3), num("accel_z", "ความเร่งแกน Z", "g", 3), num("vib_rms", "การสั่น RMS", "g", 3)] },
    gps: { name: "GPS NEO-6M/8M (UART)", short: "GPS", group: G.pos, color: "#338ced", fw: "gps", since: "0.4.0", desc: "ละติจูด ลองจิจูด ความเร็ว · ต้องเห็นท้องฟ้า",
      ...one({ label: "โมดูล 4 ขา", short: "9600", supply: [3.0, 5.5], current_ma: 45, memo: true, pins: [pw("VCC", "3V3"), sig("RX", "tx", "utx", "ต่อขาส่งของบอร์ด"), sig("TX", "rx", "urx", "ข้อมูล NMEA", { hi: 3.3 }), gnd()], facts: [ORDER] }), tags: [num("lat", "ละติจูด", "°", 6), num("lon", "ลองจิจูด", "°", 6), num("speed_kmh", "ความเร็ว", "กม./ชม.")] },
    lis3dh: { name: "ความเร่ง LIS3DH (I²C)", short: "LIS3DH", group: G.pos, color: "#338ced", fw: null, sources: [D.lis3dh], desc: "ความเร่ง 3 แกน กินไฟต่ำ", ...one({ label: "โมดูล 4 ขา", short: "0x18", supply: [3.0, 5.5], current_ma: 0.2, addr: 0x18, i2c_addr: ["0x18"], memo: true, pins: [pw("VIN", "3V3", L3), gnd(), ...i2c()] }), tags: [num("accel_x", "ความเร่งแกน X", "g", 3)] },
    apds9960: { name: "ท่าทาง/สี APDS-9960", short: "APDS-9960", group: G.pos, color: "#7c5cff", fw: null, sources: [D.apds9960], desc: "ตรวจท่าทางมือ ระยะใกล้ และสี (I²C 0x39)", ...one({ label: "โมดูล 5 ขา", short: "0x39", supply: [3.0, 3.6], current_ma: 10, addr: 0x39, i2c_addr: ["0x39"], pins: [pw("VCC", "3V3"), gnd(), ...i2c(3.6), nc("INT", "แจ้งเตือน")] }), tags: [num("gesture", "ท่าทาง", "", 0)] },

    // ---- electrical ----
    acs712: { name: "วัดกระแส ACS712", short: "ACS712", group: G.elec, color: "#ffb020", fw: "analog", since: "0.4.0", sources: [D.acs712], desc: "วัดกระแส DC ผ่าน Hall แยกไฟฟ้าจากวงจรวัด · ไฟเลี้ยง 5 V ขาออกกลางที่ 2.5 V",
      defaultVariant: "a5", variants: Object.fromEntries([["a5", "±5 A", 185], ["a20", "±20 A", 100], ["a30", "±30 A", 66]].map(([k, t, mv]) => [k, { label: `${t} (${mv} mV/A)`, short: t, supply: [4.5, 5.5], current_ma: 10, lin: [1667, +(1.5 / mv).toFixed(5)],
        pins: [pw("VCC", "5 V"), sig("OUT", "sig", "analog", "2.5 V ที่ 0 A", { hi: 5 }), gnd(), nc("IP+ IP−", "สายกระแสที่วัด")], extras: [DIV("OUT")] }])), tags: [num("current_a", "กระแส", "A", 2)] },
    sct013: { name: "แคลมป์วัดกระแส AC SCT-013", short: "SCT-013", group: G.elec, color: "#338ced", fw: "acrms", since: "0.4.0", prop: true, sources: [S.adc], desc: "หนีบรอบสายไฟเส้นเดียว ไม่ต้องตัดสาย · ต้องมีวงจรไบแอสกึ่งกลาง 1.65 V",
      defaultVariant: "v30", variants: {
        v30: { label: "030 (30 A/1 V)", short: "30 A", current_ma: 0.2, lin: [0, 0.03], memo: true, pins: [pw("3V3", "ไฟไบแอส", { supply: [3.0, 3.6], rail5: [4.5, 5.5], sets_logic: true }), gnd(), sig("OUT", "sig", "analog", "คลื่น AC รอบ 1.65 V")], facts: ["วงจรไบแอส: 10 kΩ สองตัวแบ่งครึ่งไฟเลี้ยง กับตัวเก็บประจุ 10 µF"] },
        v100: { label: "000 (100 A/50 mA) + 33 Ω", short: "100 A", current_ma: 0.2, lin: [0, 0.0606], memo: true, pins: [pw("3V3", "ไฟไบแอส", { supply: [3.0, 3.6], rail5: [4.5, 5.5], sets_logic: true }), gnd(), sig("OUT", "sig", "analog", "คลื่น AC รอบ 1.65 V")], facts: ["ต้องมีตัวต้านทานโหลด 33 Ω คร่อมขดลวดก่อนหนีบสาย ห้ามปล่อยปลายสายเปิด"] } },
      tags: [num("ac_current_a", "กระแส AC", "A", 2)] },
    zmpt101b: { name: "วัดแรงดัน AC ZMPT101B", short: "ZMPT101B", group: G.elec, color: "#e5484d", fw: "acrms", since: "0.4.0", lin: [0, 0.7], prop: true, desc: "ต่อกับไฟบ้านโดยตรง ต้องให้ผู้มีความรู้ไฟฟ้าติดตั้ง · สอบเทียบกับมัลติมิเตอร์",
      ...one({ label: "โมดูล 4 ขา", short: "≤250 V", supply: [4.5, 5.5], current_ma: 3, memo: true, pins: [pw("VCC", "5 V"), sig("OUT", "sig", "analog", "คลื่น AC รอบ 2.5 V", { hi: 5 }), gnd("GND"), nc("L N", "ไฟ AC ที่วัด")], extras: [DIV("OUT")] }), tags: [num("ac_voltage_v", "แรงดัน AC", "V", 0)] },
    pzem: { name: "มิเตอร์ไฟ AC PZEM-004T v3", short: "PZEM-004T", group: G.elec, color: "#ffb020", fw: "pzem", since: "0.4.0", desc: "แรงดัน กระแส กำลัง พลังงาน ความถี่ PF ผ่าน UART (Modbus RTU 9600) · ฝั่ง AC เป็นไฟบ้าน",
      ...one({ label: "100 A + CT", short: "UART", supply: [4.5, 5.5], current_ma: 10, memo: true, pins: [pw("5V", "5 V"), sig("RX", "tx", "utx", "ต่อขาส่งของบอร์ด"), sig("TX", "rx", "urx", "ต่อขารับของบอร์ด", { hi: 5 }), gnd()], extras: [DIV("TX", "1 kΩ", "2 kΩ")], facts: ["ฝั่งสัญญาณแยกด้วยออปโต้ ต้องมีไฟ AC ต่ออยู่ชิปวัดจึงตอบ"] }),
      tags: [num("ac_v", "แรงดัน", "V"), num("ac_a", "กระแส", "A", 3), num("ac_w", "กำลังไฟฟ้า", "W"), num("ac_kwh", "พลังงานสะสม", "kWh", 3), num("ac_hz", "ความถี่", "Hz"), num("ac_pf", "ตัวประกอบกำลัง", "", 2)] },
    ina219: { name: "วัดไฟ DC INA219 (I²C)", short: "INA219", group: G.elec, color: "#338ced", fw: "ina219", since: "0.4.0", sources: [D.ina219], desc: "แรงดัน 0–26 V กระแส ±3.2 A (ตัวต้านทานวัด 0.1 Ω)",
      defaultVariant: "std", variants: Object.fromEntries([["std", 0x40, ""], ["a41", 0x41, " (บัดกรีจุด A0)"], ["a44", 0x44, " (บัดกรีจุด A1)"], ["a45", 0x45, " (บัดกรีจุด A0 และ A1)"]].map(([k, a, pads]) => [k, {
        label: `โมดูล 6 ขา · 0x${a.toString(16)}${pads}`, short: `0x${a.toString(16)}`, supply: [3.0, 5.5], current_ma: 1, addr: a, i2c_addr: [`0x${a.toString(16)}`], addr_note: "บัดกรีจุด A0/A1 เพื่อเปลี่ยนที่อยู่",
        pins: [pw("VCC", "3V3", L3), gnd(), ...i2c(), nc("VIN−", "ฝั่งโหลด"), nc("VIN+", "ฝั่งแหล่งจ่าย")] }])), tags: [num("bus_v", "แรงดัน DC", "V", 2), num("current_ma", "กระแส DC", "mA", 0), num("power_mw", "กำลัง DC", "mW", 0)] },
    ads1115: { name: "แปลงแอนะล็อก 16 บิต ADS1115", short: "ADS1115", group: G.elec, color: "#7c5cff", fw: "ads1115", since: "0.4.0", sources: [D.ads1115], desc: "เพิ่มช่องแอนะล็อก 4 ช่อง ละเอียดกว่า ADC ในชิป",
      defaultVariant: "a48", variants: Object.fromEntries([["a48", 0x48, "GND"], ["a49", 0x49, "VDD"]].map(([k, a, to]) => [k, { label: `โมดูล 10 ขา · 0x${a.toString(16)}`, short: `0x${a.toString(16)}`, supply: [2.0, 5.5], current_ma: 0.2, addr: a, i2c_addr: [`0x${a.toString(16)}`], addr_note: "เลือกที่อยู่ที่ขา ADDR",
        pins: [pw("VDD", "3V3", L3), gnd(), ...i2c(), to === "GND" ? gnd("ADDR", "GND = 0x48") : pw("ADDR", "VDD = 0x49"), nc("ALRT", "แจ้งเตือน"), nc("A0", "ช่องวัด 0"), nc("A1", "ช่องวัด 1"), nc("A2", "ช่องวัด 2"), nc("A3", "ช่องวัด 3")] }])),
      tags: [0, 1, 2, 3].map((i) => num(`adc${i}_v`, `แรงดันช่อง A${i}`, "V", 3)) },
    loop420: { name: "ทรานสมิตเตอร์ 4–20 mA", short: "4–20 mA", group: G.elec, color: "#0aac23", fw: "analog", since: "0.4.0", lin: [600, 0.041667], sources: [S.adc], desc: "ทรานสมิตเตอร์อุตสาหกรรม 2 สาย ไฟ 24 V แยก · กระแสผ่าน 150 Ω ได้ 0.6–3.0 V",
      ...one({ label: "ผ่านตัวต้านทาน 150 Ω", short: "0.6–3.0 V", current_ma: 0, pins: [sig("I−", "sig", "analog", "กระแสกลับจากทรานสมิตเตอร์", { hi: 3 }), gnd("0V", "0 V ของแหล่งจ่าย 24 V ต่อร่วมกับ GND"), nc("+24V", "แหล่งจ่าย 24 V ของลูป")], extras: [{ kind: "shunt", from: "I−", to: "0V", value: "150 Ω", why: "4 mA × 150 Ω = 0.6 V · 20 mA × 150 Ω = 3.0 V ใช้ชนิด 0.1–1%" }], facts: ["ค่าคูณเริ่มต้น: 4 mA = 0 %, 20 mA = 100 %"] }), tags: [num("loop_pct", "ค่าจากทรานสมิตเตอร์", "%", 1)] },

    // ---- water ----
    float_sw: { name: "สวิตช์ลูกลอย", short: "ลูกลอย", group: G.water, color: "#2fd06a", fw: "button", desc: "ตรวจระดับน้ำถึงหรือไม่ถึง พลิกลูกลอยเพื่อสลับ NO/NC",
      ...one({ label: "2 สาย", short: "ระดับ", memo: true, pins: [sig("สาย 1", "sig", "in", "ต่อ GPIO"), gnd("สาย 2", "ต่อ GND")] }), tags: [bool("level_high", "ระดับน้ำถึง")] },
    flow: { name: "วัดอัตราการไหล YF-S201", short: "YF-S201", group: G.water, color: "#33d0ff", fw: "pulse", since: "0.4.0", k: 450, desc: "ใบพัดส่งพัลส์ ~450 พัลส์ต่อลิตร (1–30 ลิตร/นาที)",
      ...one({ label: "3 สาย", short: "½ นิ้ว", supply: [4.5, 18], current_ma: 15, memo: true, pins: [pw("แดง", "5 V"), gnd("ดำ"), sig("เหลือง", "sig", "pulse", "พัลส์ 5 V", { hi: 5 })], extras: [DIV("เหลือง")], facts: ["สอบเทียบด้วยการตวงน้ำจริงแล้วปรับค่าพัลส์ต่อลิตร"] }), tags: [num("flow_lpm", "อัตราการไหล", "ลิตร/นาที", 2), num("flow_total", "ปริมาณสะสม", "ลิตร", 2)] },
    rain_gauge: { name: "ถังวัดฝนแบบกระดก", short: "วัดฝน", group: G.water, color: "#33d0ff", fw: "pulse", since: "0.4.0", k: 3.58, desc: "ทุกครั้งที่ถังกระดกส่ง 1 พัลส์ (0.2794 มม.)",
      ...one({ label: "2 สาย (รีดสวิตช์)", short: "0.28 มม.", memo: true, pins: [sig("สาย 1", "sig", "pulse", "ต่อ GPIO"), gnd("สาย 2", "ต่อ GND")], extras: [{ kind: "pullup3v3", from: "สาย 1", value: "10 kΩ", why: "กันสัญญาณรบกวนบนสายยาว" }] }), tags: [num("rain_rate", "อัตราฝน", "มม./นาที", 2), num("rain_mm", "ฝนสะสม", "มม.", 1)] },
    rain: { name: "เซนเซอร์ฝน", short: "ฝน", group: G.water, color: "#33d0ff", fw: "ldr", sources: [S.lm393], desc: "แผ่นรับน้ำฝนกับโมดูล LM393 · ใช้ขา AO",
      ...one({ label: "แผ่น + โมดูล 4 ขา", short: "AO", supply: [3.0, 5.5], current_ma: 5, memo: true, pins: [sig("AO", "ao", "analog", "แรงดันตามความเปียก"), nc("DO", "ดิจิทัล (ไม่ใช้)"), gnd(), pw("VCC", "3V3", L3)], facts: [ORDER] }), tags: [num("rain_pct", "ความเปียกของแผ่นรับฝน", "%", 0)] },
    level_ana: { name: "แผ่นวัดระดับน้ำ", short: "ระดับน้ำ", group: G.water, color: "#33d0ff", fw: "ldr", desc: "แรงดันตามความลึกที่จมน้ำ · จ่ายไฟเฉพาะตอนวัดเพื่อลดการกัดกร่อน", ...one({ label: "3 ขา", short: "0–40 มม.", supply: [3.0, 5.5], current_ma: 20, memo: true, pins: [sig("S", "ao", "analog", "แรงดันตามระดับ"), pw("+", "3V3", L3), gnd("−")] }), tags: [num("level_pct", "ระดับน้ำ", "%", 0)] },
    pressure: { name: "วัดแรงดันน้ำ/ลม 0.5–4.5 V", short: "แรงดัน", group: G.water, color: "#338ced", fw: "analog", since: "0.4.0", lin: [333, 0.00045], desc: "ทรานสดิวเซอร์เกลียว G1/4 · 0.5 V = 0, 4.5 V = เต็มช่วง", ...one({ label: "0–1.2 MPa", short: "1.2 MPa", supply: [4.5, 5.5], current_ma: 10, memo: true, pins: [pw("แดง", "5 V"), gnd("ดำ"), sig("เหลือง", "sig", "analog", "0.5–4.5 V", { hi: 5 })], extras: [DIV("เหลือง")] }), tags: [num("pressure_mpa", "แรงดัน", "MPa", 3)] },
    ph: { name: "วัดค่า pH (PH-4502C)", short: "pH", group: G.water, color: "#0aac23", fw: "analog", since: "0.4.0", lin: [2867, -0.00842], desc: "ต้องสอบเทียบด้วยน้ำยา pH 4.00 และ 6.86 ก่อนใช้", ...one({ label: "โมดูล + หัววัด BNC", short: "0–14", supply: [4.5, 5.5], current_ma: 10, memo: true, pins: [nc("To", "อุณหภูมิ"), nc("Do", "ดิจิทัล"), sig("Po", "sig", "analog", "แรงดันตาม pH", { hi: 5 }), gnd("G"), gnd("G2", "GND ของหัววัด"), pw("V+", "5 V")], extras: [DIV("Po")] }), tags: [num("ph", "pH", "", 2)] },
    tds: { name: "วัด TDS ในน้ำ", short: "TDS", group: G.water, color: "#0aac23", fw: "analog", since: "0.4.0", lin: [0, 0.4348], prop: true, desc: "แรงดันออก 0–2.3 V เท่ากับ 0–1000 ppm โดยประมาณ", ...one({ label: "โมดูล 3 ขา", short: "0–1000", supply: [3.3, 5.5], current_ma: 6, memo: true, pins: [sig("A", "sig", "analog", "0–2.3 V", { hi: 2.3 }), pw("+", "3V3"), gnd("−")] }), tags: [num("tds_ppm", "TDS", "ppm", 0)] },
    turbidity: { name: "วัดความขุ่นน้ำ", short: "ความขุ่น", group: G.water, color: "#8a8d91", fw: "analog", since: "0.4.0", lin: [3000, -0.0333], desc: "น้ำใสแรงดันสูง น้ำขุ่นแรงดันต่ำ ต้องสอบเทียบ", ...one({ label: "โมดูล 3 ขา", short: "0–4.5 V", supply: [4.5, 5.5], current_ma: 30, memo: true, pins: [sig("A", "sig", "analog", "0–4.5 V", { hi: 5 }), pw("+", "5 V"), gnd("−")], extras: [DIV("A")] }), tags: [num("turbidity_pct", "ความขุ่น", "%", 0)] },

    // ---- displays and lamps ----
    traffic: { name: "โมดูลไฟจราจร 3 สี", short: "ไฟจราจร", group: G.disp, color: "#2fd06a", since: "0.3.0", modes: REMOTE, defaultMode: "off",
      multi: [{ fw: "led", pins: { led: "R" }, tag: 0 }, { fw: "led", pins: { led: "Y" }, tag: 1 }, { fw: "led", pins: { led: "G" }, tag: 2 }],
      desc: "LED แดง เหลือง เขียว มีตัวต้านทานบนบอร์ดแล้ว สั่งแยกดวงได้", ...one({ label: "4 ขา", short: "R Y G", current_ma: 0, memo: true, pins: [gnd(), sig("R", "led", "out", "แดง"), sig("Y", "led", "out", "เหลือง"), sig("G", "led", "out", "เขียว")] }),
      tags: [bool("lamp_red", "ไฟแดง"), bool("lamp_yellow", "ไฟเหลือง"), bool("lamp_green", "ไฟเขียว")] },
    rgb_led: { name: "LED RGB 4 ขา (แคโทดร่วม)", short: "LED RGB", group: G.disp, color: "#7c5cff", since: "0.3.0", modes: REMOTE, defaultMode: "off",
      multi: [{ fw: "led", pins: { led: "R" }, tag: 0 }, { fw: "led", pins: { led: "G" }, tag: 1 }, { fw: "led", pins: { led: "B" }, tag: 2 }],
      desc: "ขายาวสุดคือขาร่วม (−) ต่อ GND แต่ละสีต้องมีตัวต้านทานของตัวเอง",
      ...one({ label: "5 มม. แคโทดร่วม", short: "CC", current_ma: 0, memo: true, pins: [sig("R", "led", "out", "แดง"), gnd("COM", "ขาร่วม (−)"), sig("G", "led", "out", "เขียว"), sig("B", "led", "out", "น้ำเงิน")],
        extras: [{ kind: "series", pin: "R", value: "220 Ω", why: "จำกัดกระแสสีแดง" }, { kind: "series", pin: "G", value: "100 Ω", why: "จำกัดกระแสสีเขียว" }, { kind: "series", pin: "B", value: "100 Ω", why: "จำกัดกระแสสีน้ำเงิน" }] }),
      tags: [bool("rgb_r", "ไฟแดง (RGB)"), bool("rgb_g", "ไฟเขียว (RGB)"), bool("rgb_b", "ไฟน้ำเงิน (RGB)")] },
    oled: { name: "จอ OLED 0.96″ SSD1306", short: "OLED", group: G.disp, color: "#338ced", fw: "ssd1306", since: "0.4.0", sources: [D.ssd1306], desc: "128×64 จุด แสดงค่าที่อ่านได้ 4 ค่าแรกบนบอร์ด",
      defaultVariant: "std", variants: Object.fromEntries([["std", "0x3C"], ["a3d", "0x3D"]].map(([k, a]) => [k, { label: `I²C 4 ขา · ${a}`, short: a, supply: [3.0, 5.5], current_ma: 20, addr: +a, i2c_addr: [a], addr_note: "ย้ายตัวต้านทานด้านหลังเพื่อเลือก 0x3C หรือ 0x3D",
        pins: [gnd(), pw("VCC", "3V3", L3), ...i2c()], facts: ["บางรุ่นสลับตำแหน่ง VCC กับ GND ดูตัวอักษรบนบอร์ดก่อนต่อ"] }])), tags: [] },
    lcd1602: { name: "จอ LCD 16×2 (I²C)", short: "LCD 1602", group: G.disp, color: "#338ced", fw: null, sources: [D.pcf8574], desc: "จอตัวอักษร 2 บรรทัดพร้อมบอร์ดแปลง PCF8574 (0x27)",
      ...one({ label: "PCF8574 · 0x27", short: "0x27", supply: [4.5, 5.5], current_ma: 30, addr: 0x27, i2c_addr: ["0x27"], addr_note: "ปรับจุดบัดกรี A0–A2", pins: [gnd(), pw("VCC", "5 V"), sig("SDA", "sda", "sda", "I²C data", { pull5: true }), sig("SCL", "scl", "scl", "I²C clock", { pull5: true })], memo: true }), tags: [] },
    lcd2004: { name: "จอ LCD 20×4 (I²C)", short: "LCD 2004", group: G.disp, color: "#338ced", fw: null, sources: [D.pcf8574], desc: "จอตัวอักษร 4 บรรทัดพร้อมบอร์ดแปลง PCF8574",
      ...one({ label: "PCF8574 · 0x27", short: "0x27", supply: [4.5, 5.5], current_ma: 80, addr: 0x27, i2c_addr: ["0x27"], addr_note: "ปรับจุดบัดกรี A0–A2", pins: [gnd(), pw("VCC", "5 V"), sig("SDA", "sda", "sda", "I²C data", { pull5: true }), sig("SCL", "scl", "scl", "I²C clock", { pull5: true })], memo: true }), tags: [] },
    tft: { name: "จอสี TFT 2.4″ ILI9341 (SPI)", short: "TFT 2.4″", group: G.disp, color: "#7c5cff", fw: null, desc: "320×240 สี", ...one({ label: "SPI 8 ขา", short: "SPI", supply: [3.0, 5.5], current_ma: 80, memo: true, pins: [pw("VCC", "3V3"), gnd(), sig("CS", "cs", "cs", "เลือกจอ", { max: 3.6 }), sig("RST", "rst", "out", "รีเซ็ต", { max: 3.6 }), sig("DC", "dc", "out", "ข้อมูล/คำสั่ง", { max: 3.6 }), sig("MOSI", "mosi", "mosi", "ข้อมูล", { max: 3.6 }), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา", { max: 3.6 }), pw("LED", "ไฟพื้นหลัง 3V3")] }), tags: [] },
    epaper: { name: "จอ e-Paper 2.9″ (SPI)", short: "e-Paper", group: G.disp, color: "#8a8d91", fw: null, desc: "ภาพค้างอยู่ได้โดยไม่ใช้ไฟ", ...one({ label: "SPI 8 ขา", short: "SPI", supply: [3.0, 5.5], current_ma: 8, memo: true, pins: [pw("VCC", "3V3"), gnd(), sig("DIN", "mosi", "mosi", "ข้อมูล", { max: 3.6 }), sig("CLK", "sck", "sck", "สัญญาณนาฬิกา", { max: 3.6 }), sig("CS", "cs", "cs", "เลือกจอ", { max: 3.6 }), sig("DC", "dc", "out", "ข้อมูล/คำสั่ง", { max: 3.6 }), sig("RST", "rst", "out", "รีเซ็ต", { max: 3.6 }), sig("BUSY", "busy", "inAny", "กำลังทำงาน")] }), tags: [] },
    tm1637: { name: "จอ 7 ส่วน 4 หลัก TM1637", short: "TM1637", group: G.disp, color: "#e5484d", fw: null, desc: "แสดงตัวเลข 4 หลัก ใช้ 2 ขา", ...one({ label: "4 ขา", short: "2 สาย", supply: [3.0, 5.5], current_ma: 30, memo: true, pins: [sig("CLK", "clk", "out", "สัญญาณนาฬิกา"), sig("DIO", "dio", "data", "ข้อมูล"), pw("VCC", "3V3", L3), gnd()] }), tags: [] },
    neopixel: { name: "แถบไฟ LED WS2812B", short: "WS2812B", group: G.disp, color: "#7c5cff", fw: null, sources: [D.ws2812], desc: "ไฟสีควบคุมทีละดวง · ดวงละสูงสุด ~60 mA ต้องใช้แหล่งจ่ายแยกเมื่อเกิน 8 ดวง", ...one({ label: "8 ดวง 3 สาย", short: "5 V", supply: [3.5, 5.3], current_ma: 480, pins: [pw("+5V", "5 V"), sig("DIN", "din", "out", "ข้อมูล"), gnd()], extras: [{ kind: "series", pin: "DIN", value: "330 Ω", why: "ลดการสะท้อนของสัญญาณ" }], warn3: ["สัญญาณ HIGH ต้องถึง 0.7 × VDD (3.5 V ที่ไฟ 5 V) บอร์ด 3.3 V ควรใช้ตัวแปลงระดับ"] }), tags: [] },

    // ---- communication and expansion ----
    rs485: { name: "แปลง RS-485 (MAX3485)", short: "RS-485", group: G.com, color: "#338ced", fw: null, sources: [D.max3485, D.max485], desc: "ต่อบัส Modbus RTU กับมิเตอร์ อินเวอร์เตอร์ PLC · ใส่ตัวต้านทานปลายสาย 120 Ω ที่ปลายบัสทั้งสองข้าง",
      defaultVariant: "v33", variants: {
        v33: { label: "MAX3485 (3.3 V)", short: "3.3 V", supply: [3.0, 3.6], current_ma: 2, pins: [sig("RO", "rx", "urx", "ข้อมูลเข้าบอร์ด"), sig("RE/DE", "de", "out", "ทิศทางส่ง/รับ"), sig("DI", "tx", "utx", "ข้อมูลออกจากบอร์ด"), pw("VCC", "3V3"), gnd(), nc("A B", "สายบัส RS-485")] },
        v5: { label: "MAX485 (5 V)", short: "5 V", supply: [4.75, 5.25], current_ma: 1, pins: [sig("RO", "rx", "urx", "ข้อมูลเข้าบอร์ด (5 V)", { hi: 5 }), sig("RE/DE", "de", "out", "ทิศทางส่ง/รับ"), sig("DI", "tx", "utx", "ข้อมูลออกจากบอร์ด"), pw("VCC", "5 V"), gnd(), nc("A B", "สายบัส RS-485")], extras: [DIV("RO", "1 kΩ", "2 kΩ")] } }, tags: [] },
    can: { name: "แปลง CAN bus (SN65HVD230)", short: "CAN", group: G.com, color: "#338ced", fw: null, desc: "ต่อบัส CAN ของเครื่องจักรหรือรถ · ESP32 มีตัวควบคุม CAN (TWAI) ในชิป", ...one({ label: "3.3 V 4 ขา", short: "3.3 V", supply: [3.0, 3.6], current_ma: 10, memo: true, pins: [pw("3V3", "3V3"), gnd(), sig("CTX", "tx", "utx", "ข้อมูลออก"), sig("CRX", "rx", "urx", "ข้อมูลเข้า"), nc("H L", "สายบัส CAN")] }), tags: [] },
    w5500: { name: "Ethernet W5500 (SPI)", short: "W5500", group: G.com, color: "#338ced", fw: null, sources: [D.w5500], desc: "ต่อสาย LAN ให้บอร์ดที่ไม่มี Ethernet", ...one({ label: "SPI 7 ขา", short: "LAN", supply: [3.0, 3.6], current_ma: 132, pins: [pw("3.3V", "3V3"), gnd(), sig("MISO", "miso", "miso", "ข้อมูลออก"), sig("MOSI", "mosi", "mosi", "ข้อมูลเข้า"), sig("SCS", "cs", "cs", "เลือกชิป"), sig("SCLK", "sck", "sck", "สัญญาณนาฬิกา"), sig("RST", "rst", "out", "รีเซ็ต")] }), tags: [] },
    sim: { name: "โมดูลซิม 4G/2G", short: "ซิม 4G", group: G.com, color: "#e5484d", fw: null, sources: [D.sim800], desc: "ส่งข้อมูลผ่านเครือข่ายมือถือ · กระแสกระชากถึง 2 A ต้องมีแหล่งจ่ายแยก", ...one({ label: "UART 4 ขา", short: "UART", supply: [4.5, 5.5], current_ma: 500, memo: true, pins: [pw("5V", "5 V จากแหล่งจ่ายแยก"), gnd(), sig("TXD", "rx", "urx", "ข้อมูลเข้าบอร์ด", { hi: 3.3 }), sig("RXD", "tx", "utx", "ข้อมูลออกจากบอร์ด")] }), tags: [] },
    lora: { name: "วิทยุ LoRa SX1278 Ra-02", short: "LoRa", group: G.com, color: "#0aac23", fw: null, sources: [D.ra02], desc: "ส่งไกลหลายกิโลเมตร 410–525 MHz · ใช้ย่านความถี่ที่กฎหมายไทยอนุญาต และต่อสายอากาศก่อนส่งเสมอ", ...one({ label: "SPI 8 ขา", short: "433 MHz", supply: [2.5, 3.7], current_ma: 120, pins: [pw("3.3V", "3V3"), gnd(), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา", { max: 3.6 }), sig("MISO", "miso", "miso", "ข้อมูลออก"), sig("MOSI", "mosi", "mosi", "ข้อมูลเข้า", { max: 3.6 }), sig("NSS", "cs", "cs", "เลือกชิป", { max: 3.6 }), sig("RST", "rst", "out", "รีเซ็ต", { max: 3.6 }), sig("DIO0", "irq", "inAny", "แจ้งเตือน")] }), tags: [] },
    nrf24: { name: "วิทยุ 2.4 GHz nRF24L01+", short: "nRF24", group: G.com, color: "#0aac23", fw: null, sources: [D.nrf24], desc: "สื่อสารระหว่างบอร์ดระยะใกล้", ...one({ label: "8 ขา", short: "SPI", supply: [1.9, 3.6], current_ma: 14, pins: [gnd(), pw("VCC", "3V3"), sig("CE", "ce", "out", "เปิดวิทยุ"), sig("CSN", "cs", "cs", "เลือกชิป"), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา"), sig("MOSI", "mosi", "mosi", "ข้อมูลเข้า"), sig("MISO", "miso", "miso", "ข้อมูลออก"), nc("IRQ", "แจ้งเตือน")] }), tags: [] },
    rfid: { name: "เครื่องอ่านบัตร RFID RC522", short: "RC522", group: G.com, color: "#338ced", fw: null, desc: "อ่านบัตร 13.56 MHz", ...one({ label: "SPI 8 ขา", short: "SPI", supply: [2.5, 3.6], current_ma: 26, memo: true, pins: [sig("SDA", "cs", "cs", "เลือกชิป (SS)"), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา"), sig("MOSI", "mosi", "mosi", "ข้อมูลเข้า"), sig("MISO", "miso", "miso", "ข้อมูลออก"), nc("IRQ", "แจ้งเตือน"), gnd(), sig("RST", "rst", "out", "รีเซ็ต"), pw("3.3V", "3V3 เท่านั้น")] }), tags: [] },
    nfc: { name: "NFC PN532 (I²C)", short: "PN532", group: G.com, color: "#e5484d", fw: null, sources: [D.pn532], desc: "อ่านเขียนบัตร NFC", ...one({ label: "I²C 4 ขา", short: "0x24", supply: [3.0, 5.5], current_ma: 60, addr: 0x24, i2c_addr: ["0x24"], pins: [gnd(), pw("VCC", "3V3", L3), sig("SDA", "sda", "sda", "I²C data"), sig("SCL", "scl", "scl", "I²C clock")] }), tags: [] },
    sd: { name: "ช่องใส่ microSD (SPI)", short: "microSD", group: G.com, color: "#8a8d91", fw: null, desc: "เก็บข้อมูลไว้ในบอร์ดเมื่อเน็ตหลุด", ...one({ label: "6 ขา (5 V)", short: "SPI", supply: [4.5, 5.5], current_ma: 100, memo: true, pins: [gnd(), pw("VCC", "5 V (มีตัวคุมแรงดันบนโมดูล)"), sig("MISO", "miso", "miso", "ข้อมูลออก 3.3 V"), sig("MOSI", "mosi", "mosi", "ข้อมูลเข้า"), sig("SCK", "sck", "sck", "สัญญาณนาฬิกา"), sig("CS", "cs", "cs", "เลือกการ์ด")] }), tags: [] },
    rtc: { name: "นาฬิกา DS3231 (I²C)", short: "DS3231", group: G.com, color: "#338ced", fw: null, sources: [D.ds3231], desc: "รักษาเวลาด้วยถ่านกระดุมเมื่อไฟดับ", ...one({ label: "โมดูล 6 ขา", short: "0x68", supply: [2.3, 5.5], current_ma: 0.3, addr: 0x68, i2c_addr: ["0x68"], addr_note: "ชนกับ MPU-6050 (0x68) ให้ตั้ง MPU-6050 เป็น 0x69", pins: [nc("32K", "สัญญาณ 32 kHz"), nc("SQW", "แจ้งเตือน"), sig("SCL", "scl", "scl", "I²C clock"), sig("SDA", "sda", "sda", "I²C data"), pw("VCC", "3V3", L3), gnd()] }), tags: [] },
    pcf8574: { name: "ขยายขา 8 ช่อง PCF8574", short: "PCF8574", group: G.com, color: "#7c5cff", fw: null, sources: [D.pcf8574], desc: "เพิ่มขาดิจิทัล 8 ขาผ่าน I²C", ...one({ label: "โมดูล 4 ขา · 0x20", short: "0x20", supply: [2.5, 6], current_ma: 1, addr: 0x20, i2c_addr: ["0x20"], addr_note: "ปรับจัมเปอร์ A0–A2", pins: [gnd(), pw("VCC", "3V3", L3), sig("SDA", "sda", "sda", "I²C data"), sig("SCL", "scl", "scl", "I²C clock")] }), tags: [] },
    mcp23017: { name: "ขยายขา 16 ช่อง MCP23017", short: "MCP23017", group: G.com, color: "#7c5cff", fw: null, desc: "เพิ่มขาดิจิทัล 16 ขาผ่าน I²C", ...one({ label: "โมดูล 4 ขา · 0x20", short: "0x20", supply: [1.8, 5.5], current_ma: 1, addr: 0x20, i2c_addr: ["0x20"], addr_note: "ปรับขา A0–A2", memo: true, pins: [pw("VCC", "3V3", L3), gnd(), ...i2c()] }), tags: [] },

    // ---- motors ----
    servo: { name: "เซอร์โวมอเตอร์ SG90", short: "เซอร์โว", group: G.mot, color: "#ffb020", fw: null, desc: "หมุน 0–180° ด้วยสัญญาณ PWM 50 Hz · กระแสกระชากสูง ใช้แหล่งจ่าย 5 V แยก", ...one({ label: "SG90 3 สาย", short: "180°", supply: [4.5, 6], current_ma: 250, memo: true, pins: [gnd("น้ำตาล"), pw("แดง", "5 V"), sig("ส้ม", "sig", "pwm", "PWM 50 Hz")] }), tags: [] },
    stepper: { name: "สเต็ปเปอร์ 28BYJ-48 + ULN2003", short: "สเต็ปเปอร์", group: G.mot, color: "#338ced", fw: null, sources: [D.uln2003], desc: "มอเตอร์หมุนเป็นสเต็ปขนาดเล็ก 5 V", ...one({ label: "บอร์ด ULN2003", short: "5 V", supply: [4.5, 12], current_ma: 240, memo: true, pins: [1, 2, 3, 4].map((i) => sig("IN" + i, "in" + i, "out", "เฟส " + i)).concat([gnd("−"), pw("+", "5 V")]) }), tags: [] },
    l298n: { name: "ขับมอเตอร์ DC 2 ตัว L298N", short: "L298N", group: G.mot, color: "#e5484d", fw: null, sources: [D.l298n], desc: "ขับมอเตอร์ 5–35 V ข้างละ 2 A · ไฟมอเตอร์แยกจากบอร์ด ต่อ GND ร่วมกัน", ...one({ label: "โมดูลแดง", short: "2 A", current_ma: 0, memo: true, pins: [sig("ENA", "ena", "pwm", "ความเร็วมอเตอร์ A"), sig("IN1", "in1", "out", "ทิศทาง A"), sig("IN2", "in2", "out", "ทิศทาง A"), sig("IN3", "in3", "out", "ทิศทาง B"), sig("IN4", "in4", "out", "ทิศทาง B"), sig("ENB", "enb", "pwm", "ความเร็วมอเตอร์ B"), gnd("GND", "ร่วมกับแหล่งจ่ายมอเตอร์"), nc("12V 5V", "ไฟมอเตอร์")] }), tags: [] },
    a4988: { name: "ขับสเต็ปเปอร์ A4988/DRV8825", short: "A4988", group: G.mot, color: "#e5484d", fw: null, sources: [D.a4988], desc: "ขับสเต็ปเปอร์ NEMA 17 ด้วย STEP/DIR · ปรับกระแสที่ตัวต้านทานปรับค่าก่อนต่อมอเตอร์", ...one({ label: "บอร์ดเสียบ 16 ขา", short: "8–35 V", supply: [3.0, 5.5], current_ma: 8, pins: [sig("DIR", "dir", "out", "ทิศทาง"), sig("STEP", "step", "out", "จังหวะ"), sig("EN", "en", "out", "LOW = ทำงาน"), pw("VDD", "3V3"), gnd(), nc("VMOT", "ไฟมอเตอร์ 8–35 V"), nc("1A–2B", "ขดลวดมอเตอร์")] }), tags: [] },

    // ---- power supplies (feed the board's 5 V / VIN pin) ----
    psu: { name: "แหล่งจ่าย 5 V ให้บอร์ด", short: "จ่าย 5 V", group: G.psu, color: "#e5484d", fw: null, power_source: true, sources: [D.lm2596], desc: "ป้อน 5 V เข้าขา 5V/VIN ของบอร์ด ห้ามเสียบ USB พร้อมกันถ้าบอร์ดไม่มีไดโอดกันย้อน",
      defaultVariant: "lm2596", variants: {
        lm2596: { label: "บั๊กคอนเวอร์เตอร์ LM2596 (จาก 12–24 V)", short: "LM2596", out: [5, 2000], pins: [P("OUT+", "source", { volts: 5, desc: "5 V ปรับก่อนต่อบอร์ด" }), gnd("OUT−"), nc("IN+ IN−", "ไฟเข้า 7–35 V")], facts: ["ปรับแรงดันออกเป็น 5.0 V ด้วยมัลติมิเตอร์ก่อนต่อบอร์ด"] },
        hlk: { label: "HLK-PM01 (จากไฟ 220 V)", short: "HLK-PM01", out: [5, 600], memo: true, pins: [P("+Vo", "source", { volts: 5, desc: "5 V" }), gnd("−Vo"), nc("AC", "ไฟ AC 100–240 V")], facts: ["ต้องมีฟิวส์และวาริสเตอร์ฝั่ง AC และอยู่ในกล่องปิด"] },
        batt: { label: "แบตเตอรี่ 18650 + วงจรชาร์จ/บูสต์", short: "18650", out: [5, 1000], memo: true, pins: [P("5V", "source", { volts: 5, desc: "5 V จากวงจรบูสต์" }), gnd("GND"), nc("USB", "ชาร์จ")] } }, tags: [] },

    // ---- generic raw GPIO (quick ON/OFF / ADC testing without choosing a catalog module) ----
    gpio_out: { name: "ขาออกดิจิทัล (ON/OFF ตรง)", short: "GPIO ออก (ON/OFF)", group: G.out, color: "#22c55e", fw: "led", modes: REMOTE, defaultMode: "remote",
      desc: "ตั้งขา GPIO เป็นเอาต์พุตเปิด/ปิดตรง (HIGH = ON, LOW = OFF) ใช้ทดสอบขาโดยไม่ต้องเลือกรุ่นอุปกรณ์",
      ...one({ label: "HIGH = ON (ต่อตรง)", short: "DO ตรง", pins: [sig("OUT", "led", "out", "ขาออก Digital (HIGH = ON, LOW = OFF)")] }),
      tags: [bool("dout", "ขาออก")] },
    gpio_in: { name: "ขาเข้าดิจิทัล (อ่าน ON/OFF ตรง)", short: "GPIO เข้า (ON/OFF)", group: G.in, color: "#38bdf8", fw: "pir",
      desc: "อ่านสัญญาณดิจิทัล ON/OFF ตรงจากขา GPIO (HIGH = ON) ใช้ได้ทุกขารวมถึงขา Input-only",
      ...one({ label: "HIGH = ON (ต่อตรง)", short: "DI ตรง", pins: [sig("IN", "out", "inAny", "ขาเข้า Digital (HIGH = ON, LOW = OFF)")] }),
      tags: [bool("din", "ขาเข้า")] },
    gpio_adc: { name: "ขาอ่านแอนะล็อก (ADC ตรง)", short: "GPIO แอนะล็อก (ADC)", group: G.ana, color: "#a855f7", fw: "pot",
      desc: "อ่านสัญญาณแอนะล็อก 0–3.3 V ตรงจากขา ADC โดยไม่ต้องเลือกรุ่นเซนเซอร์",
      ...one({ label: "ADC 0–3.3 V (ต่อตรง)", short: "ADC ตรง", pins: [sig("ADC", "wiper", "analog", "ขาอ่านแอนะล็อก 0–3.3 V")] }),
      tags: [num("ain", "ขาแอนะล็อก", "%", 0)] },
  });

  /** firmware type a catalog part is read as ("multi" = several firmware parts, null = wiring design only) */
  C.fwOf = (type) => { const d = C.parts[type]; return !d ? null : d.multi ? "multi" : d.fw === undefined ? type : d.fw; };
})();
