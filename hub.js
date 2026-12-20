/* Start page (#hub-view): the projects of the user as cards, before the program opens. A project is one board (board.js) with its
 * own tags, diagram, dashboards, alarms, rules and members. Here one is opened, created (blank or with an example), gets a picture or
 * another name, and is deleted.
 *   window.Hub = { gate(sb), open(), typed({title, body, text, okText}), dialog(html, class), shrink(file, options), pickFile() }
 *   gate: called by app.js after sign-in; waits until a project is open (not for a link to a page, nor when the tab had one open).
 *   Database: migration 20261220150000 (project_overview, new_project, fill_example_data, set_project_image, delete_project).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id), { esc } = window.DS;
  const OPEN = "plc.open", HOME = "#machine/overview", RANK = { viewer: 1, operator: 2, engineer: 3, admin: 4 }, ROLE = { viewer: $t("ผู้ชม"), operator: "Operator", engineer: "Engineer", admin: "Admin" };
  const H = { sb: null, info: new Map(), images: new Map(), boards: new Map(), done: null, busy: false };
  const list = () => window.Project.list || [];
  const can = (p, min) => (RANK[p.role] || 0) >= RANK[min];
  const fail = (text, error) => window.DS.toast(text + error.message, "error", 8000);

  // ---------------- cards ----------------
  const ago = (iso) => {
    if (!iso) return $t("ยังไม่มีข้อมูล");
    const s = (Date.now() - new Date(iso)) / 1000;
    return s < 60 ? $t("ออนไลน์") : s < 3600 ? $t`${Math.floor(s / 60)} นาทีที่แล้ว` : s < 86400 ? $t`${Math.floor(s / 3600)} ชั่วโมงที่แล้ว` : new Date(iso).toLocaleDateString(I18n.locale, { day: "2-digit", month: "short", year: "numeric" });
  };
  /** the board of a project: its model; a project from before "one project, one board" may have more */
  const boardOf = (id) => { const l = H.boards.get(id) || []; return { model: l[0]?.plc_model || "", text: l.length ? l[0].plc_model + (l.length > 1 ? ` +${l.length - 1}` : "") : "" }; };
  const CHIP = `<svg viewBox="0 0 320 180" aria-hidden="true"><path class="hb-line" d="M112 46h96v88h-96zM136 68h48v44h-48zM128 46V32m21 14V32m22 14V32m21 14V32M128 148v-14m21 14v-14m22 14v-14m21 14v-14M112 62H98m14 19H98m14 19H98m14 19H98M222 62h-14m14 19h-14m14 19h-14m14 19h-14"/></svg>`;
  function cover(p) {
    const src = H.images.get(p.project_id);
    return src ? `<img src="${esc(src)}" alt="">` : window.Board.picture(boardOf(p.project_id).model) || CHIP;
  }
  function draw() {
    const q = $("hb-q").value.trim().toLowerCase(), all = list(), rows = all.filter((p) => `${p.name} ${p.org_name}`.toLowerCase().includes(q));
    $("hb-q").hidden = all.length < 7;
    $("hb-list").innerHTML = rows.map((p) => {
      const i = H.info.get(p.project_id), id = esc(p.project_id), board = boardOf(p.project_id).text, on = i?.last_at && Date.now() - new Date(i.last_at) < 60000;
      return $t`<article class="hb-card">
        <button type="button" class="hb-open" data-open="${id}" aria-label="เปิด ${esc(p.name)}"><span class="hb-pic">${cover(p)}</span>
          <span class="hb-name"><b>${esc(p.name)}</b>${i?.is_example ? $t`<em>ตัวอย่าง</em>` : ""}</span><span class="hb-org">${esc(p.org_name)}</span></button>
        <p class="hb-board-name" title="${esc(board)}">${board ? esc(board) : $t("ยังไม่ได้เลือกบอร์ด")}</p>
        <dl><div><dt>Alarm</dt><dd class="${i?.open_alarms ? "hb-al" : ""}">${i ? i.open_alarms : "–"}</dd></div><div><dt>ข้อมูลล่าสุด</dt><dd class="${on ? "hb-on" : ""}">${i ? ago(i.last_at) : "–"}</dd></div></dl>
        ${can(p, "engineer") ? $t`<details class="hb-more"><summary aria-label="จัดการ ${esc(p.name)}">⋯</summary><div>
          <button type="button" data-pic="${id}">เปลี่ยนภาพ…</button>${H.images.has(p.project_id) ? $t`<button type="button" data-nopic="${id}">เอาภาพออก</button>` : ""}
          ${can(p, "admin") ? $t`<button type="button" data-name="${id}">เปลี่ยนชื่อ…</button><button type="button" class="danger" data-del="${id}">ลบโปรเจกต์…</button>` : ""}</div></details>` : `<span class="hb-role">${esc(ROLE[p.role] || p.role)}</span>`}
      </article>`;
    }).join("") + (q ? "" : $t`<button type="button" class="hb-card hb-new" data-new><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg><b>สร้างโปรเจกต์</b></button>`);
    $("hb-join").hidden = all.length > 0;
    $("hb-mail").textContent = window.Role.email || "";
  }
  async function load() {
    draw();
    const [info, pics, rows] = await Promise.all([H.sb.rpc("project_overview"), H.sb.from("project_images").select("project_id, image"),
      H.sb.from("machines").select("project_id, machine_id, plc_model, protocol").order("machine_id")]);
    H.info = new Map((info.data || []).map((x) => [x.project_id, x]));
    H.images = new Map((pics.data || []).map((x) => [x.project_id, x.image]));
    H.boards = new Map();
    for (const m of rows.data || []) H.boards.set(m.project_id, [...(H.boards.get(m.project_id) || []), m]);
    if (!$("hub-view").hidden) draw();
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
  function create() {
    const C = window.Example.counts, orgs = [...new Map(list().filter((p) => H.info.get(p.project_id)?.org_admin).map((p) => [p.org_slug, p.org_name]))];
    const line = (name, n, blank = 0) => `<tr><th>${name}</th><td>${blank}</td><td>${n}</td></tr>`;
    let image = null;
    const d = dialog($t`<form><h2>สร้างโปรเจกต์</h2><div class="ds-dialog-body hb-form">
      <label class="ds-field">ชื่อโปรเจกต์ <input class="ds-input" name="name" maxlength="80" required autocomplete="off"></label>
      <label class="ds-field"${orgs.length ? "" : " hidden"}>องค์กร <select class="ds-select" name="org">${orgs.map(([s, n]) => `<option value="${esc(s)}">${esc(n)}</option>`).join("")}<option value="">+ องค์กรใหม่</option></select></label>
      <label class="ds-field" data-neworg${orgs.length ? " hidden" : ""}>ชื่อองค์กร <input class="ds-input" name="orgname" maxlength="80" autocomplete="off"></label>
      <div class="hb-pick"><label class="ds-field">ชนิดบอร์ด <select class="ds-select" name="kind"><option value="iot">ESP32</option><option value="plc">PLC</option><option value="mcu">บอร์ดอื่น</option></select></label>
        <label class="ds-field">รุ่น <select class="ds-select" name="board"></select></label></div>
      <div class="ds-field"><span>ภาพ</span><button type="button" class="hb-drop" data-image><span>เลือกภาพ</span></button></div>
      <fieldset class="hb-start"><legend>เริ่มจาก</legend>
        <table><thead><tr><td></td><th><label><input type="radio" name="start" value="blank" checked> แบบเปล่า</label></th><th><label><input type="radio" name="start" value="example"> มีตัวอย่าง</label></th></tr></thead><tbody>
        ${line($t("บอร์ด"), 1, 1)}${line($t("แท็ก"), C.tags)}${line($t("ผังวงจร"), C.drawings)}${line($t("แดชบอร์ด"), C.dashboards)}${line("Alarm", C.alarms)}${line("Workflow", C.rules)}${line($t("ข้อมูลย้อนหลัง"), $t`${C.hours} ชม. (จำลอง)`)}</tbody></table></fieldset>
      <p class="msg" role="alert"></p></div>
      <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-cancel>ยกเลิก</button><button class="ds-btn primary" type="submit">สร้าง</button></div></form>`, "hb-dialog");
    const form = d.querySelector("form"), f = form.elements, drop = d.querySelector("[data-image]"), own = d.querySelector("[data-neworg]"), msg = d.querySelector(".msg");
    const orgField = () => { own.hidden = f.org.value !== ""; f.orgname.required = !own.hidden; };
    f.org.addEventListener("change", orgField); orgField();
    const models = (id) => {                             // the list of a kind, by maker
      const by = new Map();
      for (const m of window.Board.catalog(f.kind.value)) by.set(m.group, [...(by.get(m.group) || []), m]);
      f.board.innerHTML = [...by].map(([g, l]) => `<optgroup label="${esc(g)}">${l.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</optgroup>`).join("");
      if (id) f.board.value = id;
    };
    const boardField = () => { const ex = f.start.value === "example"; if (ex) { f.kind.value = "iot"; models(window.Example.BOARD); } f.kind.disabled = f.board.disabled = ex; };
    f.kind.addEventListener("change", () => models(f.kind.value === "iot" ? window.Board.DEFAULT : ""));
    for (const r of f.start) r.addEventListener("change", boardField);
    models(window.Board.DEFAULT);
    const take = async (file) => { const x = file && await shrink(file); if (!x) return; image = x; drop.innerHTML = `<img src="${esc(x)}" alt="">`; };
    drop.addEventListener("click", async () => take(await pickFile()));
    drop.addEventListener("dragover", (e) => e.preventDefault());
    drop.addEventListener("drop", (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (H.busy) return;
      const name = f.name.value.trim(), example = f.start.value === "example", go = d.querySelector("[type=submit]");
      if (!name || (!own.hidden && !f.orgname.value.trim())) { msg.textContent = $t("ใส่ชื่อก่อน"); return; }
      H.busy = true; go.disabled = true; msg.textContent = ""; go.textContent = $t("กำลังสร้าง…");
      let id = null;
      try {
        const r = await H.sb.rpc("new_project", { p_org_slug: f.org.value || null, p_org_name: f.orgname.value.trim() || null, p_name: name });
        if (r.error) throw new Error(r.error.message);
        id = r.data;
        if (example) await window.Example.create(H.sb, id); else await window.Board.make(H.sb, id, f.board.value, name);
      } catch (err) {
        const left = id && await erase(id, name);        // never leave half an example behind
        H.busy = false; go.disabled = false; go.textContent = $t("สร้าง");
        msg.textContent = $t("สร้างไม่สำเร็จ: ") + err.message + (left ? " · " + left.message : "");
        return;
      }
      if (image) await setPicture(id, image);            // a refused picture is said, the project stays
      H.busy = false;
      d.close();
      await window.Project.load(H.sb);
      window.DS.toast($t`สร้าง ${name} แล้ว`, "ok");
      enter(id, example ? "#dash" : "#setup");
    });
    f.name.focus();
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
    const i = H.info.get(p.project_id);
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
    if (!H.done && id !== window.Project.boot) { await window.Project.reopen(id, page); return; }      // another project was open: the page loads again
    window.Project.use(id);
    sessionStorage.setItem(OPEN, "1");
    H.gone = false;
    show(false);
    if ((location.hash || HOME) !== page) location.hash = page;
    if (H.done) { const f = H.done; H.done = null; f(); } else window.dispatchEvent(new CustomEvent("plc:machines-changed", { detail: {} }));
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
    if (b.dataset.open) enter(b.dataset.open);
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
  window.addEventListener("plc:logout", () => { sessionStorage.removeItem(OPEN); H.done = null; show(false); });

  window.Hub = { gate, open, typed, dialog, shrink, pickFile };
})();
