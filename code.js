/* Page #code: the program of the device that is being designed.
 *   IoT board (ESP32)  nothing to write: lists what is installed on the board and the settings made from the design
 *   PLC, other boards  a draft by AI from the I/O of the design (Edge Function copilot, action "code"). The draft is text to
 *                      copy into the maker's software; this page has no way to send it to a PLC or a board.
 */
(() => {
  "use strict";
  const B = window.Builder, box = document.getElementById("cg"), tab = document.getElementById("tab-builder");
  if (!B || !box) return;
  const { st, PARTS, PLC } = B, { esc } = DS, HW = window.HW_CATALOG, KEY = window.Project?.key?.("plc.code") || "plc.code";
  const $ = (id) => document.getElementById(id);
  let kept = {}, busy = false, drawnFor = "";
  try { kept = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { /* unreadable: start again */ }
  const shown = () => tab.dataset.view === "code" && !tab.hidden;
  const unitId = () => (st.mode === "plc" ? st.plcId : st.boardId);
  const unitName = () => $("bd-top-name").textContent;

  // ---------------- IoT board: what is on it ----------------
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
    box.innerHTML = `<div class="cg-cols">${panel($t("โปรแกรมในบอร์ด"), $t`<div class="ds-table-wrap"><table class="ds-table"><thead><tr><th>ไฟล์</th><th>หน้าที่</th><th>ตำแหน่ง</th><th class="num">ขนาด</th></tr></thead><tbody id="cg-files"><tr><td colspan="4">กำลังโหลด…</td></tr></tbody></table></div>`, `<span id="cg-ver"></span>`)}
      ${panel($t("สิ่งที่โปรแกรมทำ"), `<div class="ds-panel-body"><dl class="cg-facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></div>`)}</div>
      ${panel($t("ค่าตั้งจากผังนี้"), $t`<div class="ds-table-wrap"><table class="ds-table"><thead><tr><th>ชิ้นส่วน</th><th>ไดรเวอร์</th><th>GPIO</th><th>ชื่อค่า</th><th>ทำงานแบบ</th></tr></thead><tbody>${rows.join("") || `<tr><td colspan="5">ยังไม่มีชิ้นส่วน</td></tr>`}</tbody></table></div>`, $t`อ่านทุก ${cfg.read_ms} ms · ส่งทุก ${cfg.send_ms} ms`)}`;
    const m = await manifest(chip);
    if (!$("cg-files")) return;
    $("cg-files").innerHTML = m ? m.parts.map((p) => `<tr><td class="mono">${esc(p.path)}</td><td>${FILES[p.path] || ""}</td><td class="mono">0x${p.offset.toString(16).toUpperCase()}</td><td class="num">${kb(p.size)}</td></tr>`).join("") : $t`<tr><td colspan="4">อ่านรายการไฟล์ไม่ได้</td></tr>`;
    $("cg-ver").textContent = m ? `${m.name} ${m.version} · ${m.chip}` : "";
  }

  // ---------------- PLC and other boards: draft by AI ----------------
  function langs() {
    if (st.mode === "plc") {
      const brand = B.curPlc().model.brand || "";
      return /^Siemens/.test(brand) ? [["scl", "SCL"]] : [["st", "Structured Text (ST)"], ...(/^Mitsubishi/.test(brand) ? [["il", $t("รายการคำสั่ง (IL)")]] : [])];
    }
    const chip = B.curBoard().def.chip || "";
    return /^bcm/.test(chip) ? [["py", "Python (gpiozero)"]] : /^rp2/.test(chip) ? [["ino", "Arduino C++"], ["upy", "MicroPython"]] : [["ino", "Arduino C++"]];
  }
  /** every value of the design that has a pin: what the program may use */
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
    return st.parts.flatMap((p) => p.tags.map((t, i) => {
      const d = PARTS[p.type], pins = B.signalPins(p, i).map((x) => [x, U.HEADER.get(p.wires?.[x.name])]).filter(([, h]) => h);
      return { name: t.name, key: t.key, addr: pins.map(([x, h]) => (pins.length > 1 ? `${I18n.pin(x.name)}=${h.label}` : h.label)).join(" ") || (d.fixedGpio != null ? `GPIO${U.ledGpio}` : ""), io: d.modes ? "output" : "input", type: t.type === "bool" ? "bool" : "number", unit: t.unit || "", note: `${d.name}${B.variantOf(p).active_low ? " · active low" : ""}` };
    }));
  }
  const PROBLEM = {
    reserved: (x) => $t`ใช้พื้นที่คำสั่งของระบบ ห้ามใช้: ${x}`, unknown: (x) => $t`ใช้ขาที่ไม่มีในแบบ: ${x}`, unused: (x) => $t`เอาต์พุตที่โปรแกรมไม่ได้ใช้: ${x}`,
    double: (x) => $t`สั่งเอาต์พุตเดียวกันหลายที่: ${x}`, empty: () => $t("AI ไม่ได้ส่งโปรแกรมกลับมา"),
  };
  function drawResult() {
    const r = kept[unitId()], out = $("cg-out");
    if (!out) return;
    $("cg-copy").disabled = $("cg-file").disabled = !r?.code;
    $("cg-by").textContent = r?.model ? $t`โมเดล ${r.model} · ${new Date(r.at).toLocaleString(I18n.locale, { hour12: false })}` : "";
    out.textContent = r?.code || "";
    out.classList.toggle("empty", !r?.code);
    $("cg-check").innerHTML = !r ? "" : (r.problems.length ? r.problems.map((p) => `<li class="${["reserved", "empty"].includes(p.kind) ? "error" : "warn"}">${esc((PROBLEM[p.kind] || ((x) => x))(p.items.join(", ")))}</li>`).join("") : st.mode === "plc" ? $t`<li class="ok">ขาตรงกับแบบ ไม่มีเอาต์พุตซ้ำ</li>` : "")
      + (r.notes || []).map((x) => `<li>${esc(x)}</li>`).join("") + $t`<li class="warn">ร่างโดย AI · ตรวจและทดสอบในโปรแกรมของผู้ผลิตก่อนใช้กับเครื่องจริง</li>`;
  }
  function drawAi() {
    const io = ioList(), wired = io.filter((x) => x.addr), r = kept[unitId()], list = langs();
    const asked = $("cg-ask") && drawnFor === unitId() ? $("cg-ask").value : r?.request || "", lang = $("cg-lang") && drawnFor === unitId() ? $("cg-lang").value : r?.lang;
    const focus = document.activeElement?.id === "cg-ask" ? [$("cg-ask").selectionStart, $("cg-ask").selectionEnd] : null;
    box.innerHTML = $t`<div class="cg-cols ai"><section class="ds-panel"><div class="ds-panel-head"><h2>ร่างโปรแกรมด้วย AI</h2></div>
        <div class="ds-panel-body bd-form">
          <label>ภาษาของโปรแกรม <select id="cg-lang">${list.map(([k, t]) => `<option value="${k}"${k === lang ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
          <label>โมเดล AI <select id="cg-model" data-ai-model></select></label>
          <label>ให้โปรแกรมทำอะไร <textarea id="cg-ask" rows="6" maxlength="2000">${esc(asked)}</textarea></label>
          <button class="ds-btn primary" type="button" id="cg-go">ร่างโปรแกรม</button>
          <p class="ds-hint" id="cg-msg" role="status"></p>
        </div>
        <div class="cg-io"><h3>I/O ในแบบ <span>${wired.length}/${io.length}</span></h3><table class="ds-table"><tbody>${io.map((x) => `<tr><td class="mono">${esc(x.addr || "–")}</td><td>${esc(x.name)}</td><td>${x.io === "output" ? "Output" : "Input"}</td></tr>`).join("") || `<tr><td>ยังไม่มี Input หรือ Output</td></tr>`}</tbody></table></div></section>
      <section class="ds-panel cg-result"><div class="ds-panel-head"><h2>โปรแกรม</h2><span class="ds-hint" id="cg-by"></span><div class="ds-panel-tools"><button class="ds-btn sm" type="button" id="cg-copy">คัดลอก</button><button class="ds-btn sm" type="button" id="cg-file">บันทึกเป็นไฟล์</button></div></div>
        <pre id="cg-out" tabindex="0"></pre><ul class="bd-check" id="cg-check"></ul></section></div>`;
    if (focus) { $("cg-ask").focus(); $("cg-ask").setSelectionRange(...focus); }
    drawnFor = unitId();
    window.AiModels?.fill($("cg-model"));
    const why = !window.Project?.sb || !window.Project.id ? $t("เข้าสู่ระบบและเลือกโปรเจกต์ก่อน") : !B.canEng() ? $t("ร่างโค้ดได้เฉพาะ Engineer ขึ้นไป") : !wired.length ? $t("ยังไม่มี Input หรือ Output ที่ต่อขาแล้ว") : "";
    $("cg-go").disabled = !!why || busy;
    $("cg-msg").textContent = busy ? $t("AI กำลังร่าง… อาจใช้เวลาถึง 2 นาที") : why;
    drawResult();
  }
  const EXT = { st: "st", scl: "scl", il: "il", ino: "ino", upy: "py", py: "py" };
  async function ask() {
    const id = unitId(), request = $("cg-ask").value.trim(), lang = $("cg-lang").value;
    if (request.length < 5) { $("cg-msg").textContent = $t("บอกสิ่งที่ให้โปรแกรมทำก่อน"); $("cg-ask").focus(); return; }
    busy = true; $("cg-go").disabled = true; $("cg-msg").textContent = $t("AI กำลังร่าง… อาจใช้เวลาถึง 2 นาที");
    let msg = "";
    try {
      const { data, error } = await window.Project.sb.functions.invoke("copilot", { body: { action: "code", project_id: window.Project.id, plc: st.mode === "plc", unit: unitName(), lang, request, io: ioList().filter((x) => x.addr), model: window.AiModels?.value || null, ui: I18n.lang } });
      if (error) msg = window.functionError ? await window.functionError(error) : error.message;
      else if (!data?.code) msg = data?.answer !== undefined ? $t("คลาวด์ยังเป็นรุ่นเก่า ยังไม่มีการร่างโปรแกรม") : data?.error || PROBLEM.empty();
      else {
        kept[id] = { code: String(data.code), notes: data.notes || [], problems: data.problems || [], model: data.model || "", lang, request, at: Date.now() };
        for (const k of Object.keys(kept).sort((a, b) => kept[b].at - kept[a].at).slice(10)) delete kept[k];
        try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage full */ }
      }
    } catch (e) { msg = e.message; }
    busy = false;
    if (!shown() || !$("cg-go")) return;
    $("cg-go").disabled = false; $("cg-msg").textContent = msg;
    drawResult();
  }
  box.addEventListener("click", async (e) => {
    const r = kept[unitId()];
    if (e.target.id === "cg-go") ask();
    if (e.target.id === "cg-copy" && r) { try { await navigator.clipboard.writeText(r.code); DS.toast($t("คัดลอกแล้ว"), "ok"); } catch { DS.toast($t("คัดลอกไม่ได้ เลือกข้อความแล้วกด Ctrl+C"), "error"); } }
    if (e.target.id === "cg-file" && r) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.code], { type: "text/plain" })); a.download = `${unitName().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "program"}.${EXT[r.lang] || "txt"}`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  function render() {
    if (!shown()) return;
    if (B.unitKind() === "iot") drawBoard(); else drawAi();
  }
  B.onChange(render);
  window.addEventListener("shell:page", (e) => { if (e.detail.key === "code") render(); });
  window.addEventListener("plc:role", render);
  window.addEventListener("plc:logout", () => setTimeout(render, 0));
  window.CodePage = { ioList, langs, render, kept };        // for tests
})();
