/* Start page (#hub-view): the projects of the user as cards, before the program opens. A project is one board (board.js) with its
 * own tags, diagram, dashboards, alarms, rules and members. Here one is opened, created (its name, then its board), gets a
 * picture (the board's until then) or another name in the ⋯ menu of its card, and is deleted. The bolt at the top left of the program opens this page.
 *   window.Hub = { gate(sb), open(), typed({title, body, text, okText}), dialog(html, class), shrink(file, options), pickFile() }
 *   gate: called by app.js after sign-in; waits until a project is open (not for a link to a page, nor when the tab had one open).
 *   Database: migration 20261220150000 (project_overview, new_project, fill_example_data, set_project_image, delete_project).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), { esc } = window.DS;
  const OPEN = "plc.open", HOME = "#machine/overview", RANK = { viewer: 1, operator: 2, engineer: 3, admin: 4 }, ROLE = { viewer: $t("ผู้ชม"), operator: "Operator", engineer: "Engineer", admin: "Admin" };
  const H = { sb: null, type: "", info: new Map(), images: new Map(), boards: new Map(), done: null, busy: false, loading: null };
  const list = () => window.Project.list || [];
  const can = (p, min) => (RANK[p.role] || 0) >= RANK[min];
  const fail = (text, error) => window.DS.toast(text + error.message, "error", 8000);

  // ---------------- cards ----------------
  const KINDS = [["iot", "ESP32"], ["plc", "PLC"], ["mcu", $t("บอร์ดอื่น")]];
  const ago = (iso) => {
    if (!iso) return $t("ยังไม่มีข้อมูล");
    const s = (Date.now() - new Date(iso)) / 1000;
    return s < 60 ? $t("ออนไลน์") : s < 3600 ? $t`${Math.floor(s / 60)} นาทีที่แล้ว` : s < 86400 ? $t`${Math.floor(s / 3600)} ชั่วโมงที่แล้ว` : new Date(iso).toLocaleDateString(I18n.locale, { day: "2-digit", month: "short", year: "numeric" });
  };
  /** the board of a project: its model; a project from before "one project, one board" may have more */
  const boardOf = (id) => { const l = H.boards.get(id) || []; return { model: l[0]?.plc_model || "", text: l.length ? l[0].plc_model + (l.length > 1 ? ` +${l.length - 1}` : "") : "", type: typeOf(l[0]) }; };
  /** the type of a project is that of its board: "iot" (ESP32) | "plc" | "mcu", "" without a board */
  const typeOf = (m) => (!m ? "" : m.protocol !== "direct" ? "plc" : window.Board.find(m.plc_model)?.kind === "mcu" ? "mcu" : "iot");
  function drawTypes() {
    const n = new Map();
    for (const p of list()) { const t = boardOf(p.project_id).type; if (t) n.set(t, (n.get(t) || 0) + 1); }
    if (n.size < 2 || !n.has(H.type)) H.type = "";
    $("hb-types").hidden = n.size < 2;
    $("hb-types").innerHTML = [["", $t("ทั้งหมด"), list().length], ...KINDS.filter(([k]) => n.has(k)).map(([k, t]) => [k, t, n.get(k)])]
      .map(([k, t, c]) => `<button type="button" data-type="${k}" aria-pressed="${k === H.type}">${esc(t)} <span>${c}</span></button>`).join("");
  }
  const CHIP = `<svg viewBox="0 0 320 180" aria-hidden="true"><path class="hb-line" d="M112 46h96v88h-96zM136 68h48v44h-48zM128 46V32m21 14V32m22 14V32m21 14V32M128 148v-14m21 14v-14m22 14v-14m21 14v-14M112 62H98m14 19H98m14 19H98m14 19H98M222 62h-14m14 19h-14m14 19h-14m14 19h-14"/></svg>`;
  function cover(p) {
    const src = H.images.get(p.project_id);
    return src ? `<img src="${esc(src)}" alt="">` : window.Board.picture(boardOf(p.project_id).model) || CHIP;
  }
  function draw() {
    drawTypes();
    const q = $("hb-q").value.trim().toLowerCase(), all = list(), rows = all.filter((p) => { const b = boardOf(p.project_id); return (!H.type || b.type === H.type) && `${p.name} ${p.org_name} ${b.text}`.toLowerCase().includes(q); });
    $("hb-q").hidden = all.length < 7;
    $("hb-list").innerHTML = rows.map((p) => {
      const i = H.info.get(p.project_id), id = esc(p.project_id), { text: board, type } = boardOf(p.project_id), on = i?.last_at && Date.now() - new Date(i.last_at) < 60000;
      return $t`<article class="hb-card">
        <button type="button" class="hb-open" data-open="${id}" aria-label="เปิด ${esc(p.name)}"><span class="hb-pic">${cover(p)}</span>
          <span class="hb-name"><b>${esc(p.name)}</b>${i?.is_example ? $t`<em>ตัวอย่าง</em>` : ""}</span><span class="hb-org">${esc(p.org_name)}</span></button>
        <p class="hb-board-name" title="${esc(board)}">${type ? `<i class="hb-type">${esc(KINDS.find(([k]) => k === type)[1])}</i>` : ""}${board ? esc(board) : $t("ยังไม่ได้เลือกบอร์ด")}</p>
        <dl><div><dt>Alarm</dt><dd class="${i?.open_alarms ? "hb-al" : ""}">${i ? i.open_alarms : "–"}</dd></div><div><dt>ข้อมูลล่าสุด</dt><dd class="${on ? "hb-on" : ""}">${i ? ago(i.last_at) : "–"}</dd></div></dl>
        ${can(p, "engineer") ? $t`<details class="hb-more"><summary aria-label="จัดการ ${esc(p.name)}">⋯</summary><div>
          <button type="button" data-pic="${id}">เปลี่ยนภาพ…</button>${H.images.has(p.project_id) ? $t`<button type="button" data-nopic="${id}">เอาภาพออก</button>` : ""}
          ${can(p, "admin") ? $t`<button type="button" data-name="${id}">เปลี่ยนชื่อ…</button><button type="button" class="danger" data-del="${id}">ลบโปรเจกต์…</button>` : ""}</div></details>` : `<span class="hb-role">${esc(ROLE[p.role] || p.role)}</span>`}
      </article>`;
    }).join("") + (q ? "" : $t`<button type="button" class="hb-card hb-new" data-new><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg><b>สร้างโปรเจกต์</b></button>`);
    $("hb-join").hidden = all.length > 0;
    $("hb-mail").textContent = window.Role.email || "";
  }
  function load() {
    draw();
    const job = Promise.all([H.sb.rpc("project_overview"), H.sb.from("project_images").select("project_id, image"),
      H.sb.from("machines").select("project_id, machine_id, plc_model, protocol").order("machine_id")]).then(([info, pics, rows]) => {
      H.info = new Map((info.data || []).map((x) => [x.project_id, x]));
      H.images = new Map((pics.data || []).map((x) => [x.project_id, x.image]));
      H.boards = new Map();
      for (const m of rows.data || []) H.boards.set(m.project_id, [...(H.boards.get(m.project_id) || []), m]);
      if (!$("hub-view").hidden) draw();
    }).catch(() => {}).finally(() => { if (H.loading === job) H.loading = null; });
    H.loading = job;
    return job;
  }

  // ---------------- dialogs ----------------
  function dialog(html, cls = "") {
    const d = document.createElement("dialog"), back = document.activeElement;
    d.className = "ds-dialog " + cls;
    d.innerHTML = html;
    document.body.appendChild(d);
    d.addEventListener("close", () => { d.remove(); back?.focus?.(); });
    d.addEventListener("cancel", (e) => { if (H.busy) e.preventDefault(); });
    d.addEventListener("click", (e) => { if (e.target.closest("[data-cancel]") && !H.busy) d.close(); });
    d.showModal();
    return d;
  }
  /** Deleting for good: the name has to be typed. Resolves to the typed text or null. */
  function typed({ title, body, text, okText = $t("ลบถาวร") }) {
    return new Promise((ok) => {
      let out = null;
      const d = dialog($t`<form method="dialog"><h2>${esc(title)}</h2><div class="ds-dialog-body"><p style="margin:0">${esc(body)}</p>
        <label class="ds-field">พิมพ์ ${esc(text)} เพื่อยืนยัน <input class="ds-input" autocomplete="off" spellcheck="false"></label></div>
        <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-cancel>ยกเลิก</button><button class="ds-btn danger" type="submit" disabled>${esc(okText)}</button></div></form>`);
      const input = d.querySelector("input"), go = d.querySelector("[type=submit]");
      input.addEventListener("input", () => { go.disabled = input.value.trim() !== text.trim(); });
      d.querySelector("form").addEventListener("submit", () => { out = input.value.trim(); });
      d.addEventListener("close", () => ok(out));
      input.focus();
    });
  }

  /** a picture file as a small JPEG (at most 960 px on the long side, or cut to a square), or null */
  async function shrink(file, { square = 0, max = 380000 } = {}) {
    if (!/^image\/(jpeg|png|webp)$/.test(file?.type || "")) { window.DS.toast($t("ใช้ไฟล์ JPG, PNG หรือ WebP"), "error"); return null; }
    let img;
    try { img = await createImageBitmap(file); } catch (e) { window.DS.toast($t("เปิดไฟล์ภาพไม่ได้"), "error"); return null; }
    const c = document.createElement("canvas");
    for (const [side, quality] of (square ? [[square, 0.86], [square, 0.7], [square >> 1, 0.7]] : [[960, 0.82], [720, 0.72], [480, 0.6]])) {
      const k = square ? side / Math.min(img.width, img.height) : Math.min(1, side / Math.max(img.width, img.height)), w = img.width * k, h = img.height * k;
      c.width = square ? side : Math.max(1, Math.round(w)); c.height = square ? side : Math.max(1, Math.round(h));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
      const url = c.toDataURL("image/jpeg", quality);
      if (url.length <= max) return url;
    }
    return null;
  }
  const pickFile = () => new Promise((ok) => {
    const f = document.createElement("input");
    f.type = "file"; f.accept = "image/jpeg,image/png,image/webp";
    f.addEventListener("change", () => ok(f.files[0] || null)); f.addEventListener("cancel", () => ok(null));
    f.click();
  });
  async function setPicture(id, image) {
    const { error } = await H.sb.rpc("set_project_image", { p_project: id, p_image: image });
    if (error) { fail($t("บันทึกภาพไม่สำเร็จ: "), error); return false; }
    if (image) H.images.set(id, image); else H.images.delete(id);
    return true;
  }

  // ---------------- new project ----------------
  /** Two steps in one window: the name, then the board (cards with the real picture). Nothing is made before Done: closing
   *  the window at any step leaves no project. Done makes the project and its board row (Board.make), then opens it. The card
   *  shows the picture of the board until another one is chosen in its ⋯ menu. */
  const STEPS = [["project", $t("โปรเจกต์")], ["board", $t("บอร์ด")]];
  const steps = (at) => `<ol class="wz-steps">${STEPS.map(([k, text], i) => `<li class="${i < at ? "ok" : i === at ? "on" : ""}">${i < at
    ? `<button type="button" class="wz-step" data-step="${k}">` : `<span class="wz-step"${i === at ? ' aria-current="step"' : ""}>`}<i>${i + 1}</i><span>${esc(text)}</span>${i < at ? "</button>" : "</span>"}</li>`).join("")}</ol>`;
  const pics = new Map();
  async function create() {
    if (H.busy) return;
    if (H.loading && !H.info.size && list().length) {
      H.busy = true; $("hub-view").setAttribute("aria-busy", "true");
      try { await H.loading; } finally { H.busy = false; $("hub-view").removeAttribute("aria-busy"); }
    }
    const orgs = [...new Map(list().filter((p) => H.info.get(p.project_id)?.org_admin).map((p) => [p.org_slug, p.org_name]))];
    const B = { step: 0, kind: "iot", maker: "", q: "", unit: null };
    const d = dialog($t`<form class="wz-new"><header class="hb-top">${document.querySelector("#hub-view .en-name").outerHTML}<h1 id="wz-dlg-title" class="ds-sr">สร้างโปรเจกต์</h1><button class="ds-btn sm ghost" type="button" data-cancel>ยกเลิก</button></header>
      <div data-steps></div>
      <div class="wz-page wz-first" data-page="0"><div class="hb-form">
        <label class="ds-field">ชื่อโปรเจกต์ <input class="ds-input" name="name" maxlength="80" required autocomplete="off"></label>
        <label class="ds-field"${orgs.length ? "" : " hidden"}>องค์กร <select class="ds-select" name="org">${orgs.map(([s, n]) => `<option value="${esc(s)}">${esc(n)}</option>`).join("")}<option value="">+ องค์กรใหม่</option></select></label>
        <label class="ds-field" data-neworg${orgs.length ? " hidden" : ""}>ชื่อองค์กร <input class="ds-input" name="orgname" maxlength="80" autocomplete="off"></label>
      </div></div>
      <div class="wz-page" data-page="1" hidden>
        <div class="wz-bar"><div class="wz-kinds" role="tablist" aria-label="ประเภทอุปกรณ์หลัก">${KINDS.map(([k, t]) => `<button type="button" role="tab" id="wz-tab-${k}" data-kind="${k}" aria-selected="${k === B.kind}" tabindex="${k === B.kind ? 0 : -1}">${esc(t)}</button>`).join("")}</div>
          <label class="ds-inline">ยี่ห้อ <select class="ds-select" data-maker></select></label>
          <label class="ds-inline">ค้นหารุ่น <input class="ds-input" type="search" data-q autocomplete="off"></label></div>
        <p class="wz-chosen"><b data-unit></b></p>
        <div class="wz-cards" data-cards role="tabpanel" aria-labelledby="wz-tab-${B.kind}"></div></div>
      <footer class="wz-foot"><p class="msg wz-msg" role="alert"></p><button class="ds-btn" type="button" data-back hidden>กลับ</button><span></span><button class="ds-btn primary" type="submit" data-next>ถัดไป</button></footer></form>`, "wz-dialog");
    d.setAttribute("aria-labelledby", "wz-dlg-title");
    const form = d.querySelector("form"), f = form.elements, own = d.querySelector("[data-neworg]"), msg = d.querySelector(".msg"), next = d.querySelector("[data-next]"), back = d.querySelector("[data-back]");
    const q = (s) => d.querySelector(s), cardsEl = q("[data-cards]");
    const orgField = () => { own.hidden = f.org.value !== ""; f.orgname.required = !own.hidden; };
    f.org.addEventListener("change", orgField); orgField();
    const see = new IntersectionObserver((l) => {
      for (const x of l) if (x.isIntersecting) { see.unobserve(x.target); const id = x.target.parentElement.dataset.unit; if (!pics.has(id)) pics.set(id, window.Board.pictureOf(id)); x.target.innerHTML = pics.get(id); }
    }, { root: d, rootMargin: "300px" });
    d.addEventListener("close", () => see.disconnect());
    function pickKind(kind, focusTab = false) {
      if (B.kind !== kind) { B.kind = kind; B.unit = null; q("[data-unit]").textContent = ""; if (B.step === 1) next.disabled = true; }
      B.maker = ""; B.q = ""; q("[data-q]").value = "";
      cards();
      if (focusTab) q(`#wz-tab-${kind}`)?.focus();
    }
    function cards() {
      const all = window.Board.catalog(B.kind), makers = [...new Set(all.map((x) => x.group))];
      if (!makers.includes(B.maker)) B.maker = "";
      q("[data-maker]").innerHTML = `<option value="">${esc($t("ทุกยี่ห้อ"))}</option>` + makers.map((m) => `<option${m === B.maker ? " selected" : ""}>${esc(m)}</option>`).join("");
      const words = B.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const hit = all.filter((x) => (!B.maker || x.group === B.maker) && words.every((w) => `${x.name} ${x.group} ${x.id}`.toLowerCase().includes(w)));
      for (const t of d.querySelectorAll("[data-kind]")) {
        const on = t.dataset.kind === B.kind;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
      }
      cardsEl.setAttribute("aria-labelledby", `wz-tab-${B.kind}`);
      see.disconnect();
      cardsEl.innerHTML = hit.map((x) => `<button type="button" class="wz-card" data-unit="${esc(x.id)}" aria-pressed="${x.id === B.unit}"><span class="wz-cardpic">${pics.get(x.id) || ""}</span><b>${esc(x.name)}</b><small>${esc(x.group)}</small></button>`).join("") || $t`<p class="ds-empty">ไม่พบรุ่นที่ค้นหา</p>`;
      for (const p of cardsEl.querySelectorAll(".wz-cardpic:empty")) see.observe(p);
    }
    function show(step) {
      B.step = step;
      q("[data-steps]").innerHTML = steps(step);
      for (const p of d.querySelectorAll("[data-page]")) p.hidden = +p.dataset.page !== step;
      back.hidden = step === 0;
      next.textContent = step ? $t("เสร็จ") : $t("ถัดไป");
      next.disabled = H.busy || (step === 1 && !B.unit);
      q("[data-unit]").textContent = B.unit ? window.Board.byId(B.unit)?.name || "" : "";
      msg.textContent = "";
      if (step === 1 && !cardsEl.childElementCount) cards();
      d.scrollTop = 0;
      (step ? q("[data-kind][aria-selected=true]") || q("[data-kind]") : f.name).focus();
    }
    d.addEventListener("click", (e) => {
      const k = e.target.closest("[data-kind]"), c = e.target.closest("[data-unit]"), s = e.target.closest("[data-step]");
      if (H.busy) return;
      if (k) pickKind(k.dataset.kind);
      else if (c?.classList.contains("wz-card")) {
        B.unit = c.dataset.unit;
        for (const x of cardsEl.querySelectorAll("[data-unit]")) x.setAttribute("aria-pressed", String(x === c));
        q("[data-unit]").textContent = window.Board.byId(B.unit)?.name || ""; next.disabled = false; msg.textContent = "";
      }
      else if (s || e.target === back) show(0);
    });
    q(".wz-kinds").addEventListener("keydown", (e) => {
      if (H.busy) return;
      const tabs = [...d.querySelectorAll("[data-kind]")], i = tabs.indexOf(e.target.closest("[data-kind]"));
      if (i < 0) return;
      const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      pickKind(tabs[to].dataset.kind, true);
    });
    cardsEl.addEventListener("dblclick", (e) => { if (e.target.closest("[data-unit]") && B.unit) form.requestSubmit(next); });
    q("[data-maker]").addEventListener("change", (e) => { B.maker = e.target.value; cards(); });
    q("[data-q]").addEventListener("input", (e) => { B.q = e.target.value; cards(); });
    // Enter in a field = the main button, not the first one of the form; search never submits
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      if (e.target.matches("input[type=search]")) { e.preventDefault(); return; }
      if (e.target.matches("input")) { e.preventDefault(); form.requestSubmit(next); }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (H.busy) return;
      const name = f.name.value.trim();
      if (!name || (!own.hidden && !f.orgname.value.trim())) { show(0); msg.textContent = $t("ใส่ชื่อก่อน"); (!name ? f.name : f.orgname).focus(); return; }
      if (B.step === 0) { show(1); return; }
      if (!B.unit) return;
      const wait = (on) => {
        H.busy = on;
        next.disabled = on || (B.step === 1 && !B.unit);
        back.disabled = on;
        for (const b of d.querySelectorAll("[data-cancel], [data-step]")) b.disabled = on;
        next.textContent = on ? $t("กำลังสร้าง…") : $t("เสร็จ");
      };
      wait(true); msg.textContent = "";
      let ok = false, id = null;
      try {
        const r = await H.sb.rpc("new_project", { p_org_slug: f.org.value || null, p_org_name: f.orgname.value.trim() || null, p_name: name });
        if (r.error) { msg.textContent = $t("สร้างไม่สำเร็จ: ") + r.error.message; return; }
        id = r.data;
        try { await window.Board.make(H.sb, id, B.unit, name); } catch (err) {
          let left = null;
          try { left = await erase(id, name); } catch (e2) { left = e2; }             // a project without its board is not left behind
          msg.textContent = $t("สร้างไม่สำเร็จ: ") + (err?.message || err) + (left ? " · " + (left.message || left) : "");
          return;
        }
        await window.Project.load(H.sb);
        ok = true;
      } catch (err) {
        msg.textContent = $t("สร้างไม่สำเร็จ: ") + (err?.message || err);
      } finally {
        if (!ok) wait(false); else H.busy = false;
      }
      if (!ok) return;
      d.close();
      window.DS.toast($t`สร้าง ${name} แล้ว`, "ok");
      if (!(await enter(id, HOME))) load();
    });
    show(0);
  }

  // ---------------- change and delete ----------------
  /** a long history goes in portions: the function answers 1 while something is left. Resolves to the error or null. */
  async function erase(id, name) {
    for (let i = 0; i < 2000; i++) {
      const { data, error } = await H.sb.rpc("delete_project", { p_project: id, p_confirm: name });
      if (error) return error;
      if (!data) return null;
    }
    return new Error("too many rows");
  }
  async function remove(p) {
    const text = await typed({ title: $t`ลบ ${p.name}?`, body: $t`ลบบอร์ด พร้อมแท็ก แดชบอร์ด ผังวงจร Alarm และข้อมูลย้อนหลังทั้งหมด กู้คืนไม่ได้`, text: p.name });
    if (!text) return;
    H.busy = true; $("hub-view").setAttribute("aria-busy", "true");
    const error = await erase(p.project_id, text);
    H.busy = false; $("hub-view").removeAttribute("aria-busy");
    if (error) { fail($t("ลบไม่สำเร็จ: "), error); load(); return; }
    window.DS.toast($t`ลบ ${p.name} แล้ว`, "ok");
    const current = window.Project.id;
    await window.Project.load(H.sb);
    if (current === p.project_id) { H.gone = true; $("hb-back").hidden = true; }      // the one behind this page is gone: another has to be opened
    load();
  }
  function rename(p) {
    const d = dialog($t`<form><h2>เปลี่ยนชื่อ</h2><div class="ds-dialog-body"><label class="ds-field">ชื่อโปรเจกต์ <input class="ds-input" maxlength="80" required></label></div>
      <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-cancel>ยกเลิก</button><button class="ds-btn primary" type="submit">บันทึก</button></div></form>`);
    const input = d.querySelector("input");
    input.value = p.name; input.select();
    d.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      const { data, error } = await H.sb.from("projects").update({ name }).eq("id", p.project_id).select("id");
      if (error || !data?.length) { fail($t("บันทึกไม่สำเร็จ: "), error || new Error($t("ไม่มีสิทธิ์"))); return; }
      d.close();
      await window.Project.load(H.sb);
      draw();
    });
  }

  // ---------------- opening ----------------
  function show(on) { $("hub-view").hidden = !on; $("app-view").inert = on; }
  async function enter(id, page = HOME) {
    if (id !== window.Project.boot) return await window.Project.reopen(id, page);      // always reboot cleanly when switching or creating a project so zero state leaks
    window.Project.use(id);
    sessionStorage.setItem(OPEN, "1");
    H.gone = false;
    show(false);
    if ((location.hash || HOME) !== page) location.hash = page;
    if (H.done) { const f = H.done; H.done = null; f(); } else window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));
    return true;
  }
  function open() {
    if (!H.sb || !window.Project.enabled || !$("hub-view").hidden) return;
    show(true);
    $("hb-back").hidden = !!H.done || !window.Project.id || !!H.gone;
    load();
    $("hb-h").focus();
  }
  function gate(sb) {
    H.sb = sb;
    window.Profile?.load(sb);
    const deep = location.hash.length > 1 && ![HOME, "#plant"].includes(location.hash);
    if (!window.Project.enabled || (list().length && (sessionStorage.getItem(OPEN) || deep))) return Promise.resolve();
    return new Promise((ok) => { H.done = ok; open(); });
  }
  $("hub-view").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || H.busy || b.id === "hb-me") return;
    const of = (k) => list().find((p) => p.project_id === b.dataset[k]);
    b.closest("details")?.removeAttribute("open");
    if ("type" in b.dataset) { H.type = b.dataset.type; draw(); $("hb-types").querySelector('[aria-pressed="true"]')?.focus(); }
    else if (b.dataset.open) enter(b.dataset.open);
    else if (b.hasAttribute("data-new")) create();
    else if (b.dataset.pic) { const id = b.dataset.pic, file = await pickFile(), x = file && await shrink(file); if (x && await setPicture(id, x)) draw(); }
    else if (b.dataset.nopic) { if (await setPicture(b.dataset.nopic, null)) draw(); }
    else if (b.dataset.name) rename(of("name"));
    else if (b.dataset.del) remove(of("del"));
  });
  document.addEventListener("click", (e) => { for (const x of document.querySelectorAll("details.hb-more[open]")) if (!x.contains(e.target)) x.open = false; });
  $("hub-view").addEventListener("keydown", (e) => { if (e.key !== "Escape") return; const x = $("hub-view").querySelector("details[open]"); if (x) x.open = false; else if (!$("hb-back").hidden) show(false); });
  $("hb-back").addEventListener("click", () => show(false));
  $("hb-out").addEventListener("click", () => $("btn-logout").click());
  $("hb-q").addEventListener("input", draw);
  $("brand-home")?.addEventListener("click", open);
  window.addEventListener("plc:logout", () => { sessionStorage.removeItem(OPEN); H.done = null; show(false); });

  window.Hub = { gate, open, typed, dialog, shrink, pickFile };
})();
