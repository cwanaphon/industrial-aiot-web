/* Industrial AIoT Platform — Design System 1.0 helpers (no dependencies). Docs: docs/Design_System.md
 *   DS.confirm({title, body, changes:[{label, from, to}], okText, danger}) -> Promise<boolean>
 *   DS.toast(text, kind = "info" | "ok" | "error", ms = 4000)
 *   DS.drawer(element).open() / .close()          (Esc and the scrim close it, focus returns)
 *   DS.range(element, {min, max, lo, hi, normalLo, normalHi, value})   analog indicator
 *   DS.prio(n) -> HTML of the priority marker (shape + number)
 *   DS.clock(element)                              live HH:MM:SS
 *   DS.navToggle(appElement, buttonElement)        mobile sidebar
 */
window.DS = (() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function confirm({ title, body = "", changes = [], okText = $t("ยืนยัน"), cancelText = $t("ยกเลิก"), danger = false } = {}) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "ds-dialog";
      d.setAttribute("aria-labelledby", "ds-dlg-title");
      d.innerHTML = `<h2 id="ds-dlg-title">${esc(title)}</h2>
        <div class="ds-dialog-body">
          ${body ? `<p style="margin:0">${esc(body)}</p>` : ""}
          ${changes.length ? `<div class="ds-change">${changes.map((c) => `
            <span class="ds-muted">${esc(c.label)}</span><span class="from">${esc(c.from ?? "-")}</span><span aria-hidden="true">→</span><span class="to">${esc(c.to)}</span>`).join("")}</div>` : ""}
        </div>
        <div class="ds-dialog-foot">
          <button class="ds-btn" value="cancel" type="button">${esc(cancelText)}</button>
          <button class="ds-btn ${danger ? "danger" : "primary"}" value="ok" type="button">${esc(okText)}</button>
        </div>`;
      document.body.appendChild(d);
      const done = (v) => { d.close(); d.remove(); resolve(v); };
      d.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) done(b.value === "ok"); });
      d.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
      d.showModal();
      d.querySelector('[value="cancel"]').focus();          // safe default: Enter does not confirm by accident
    });
  }

  function toast(text, kind = "info", ms = 4000) {
    let box = document.querySelector(".ds-toasts");
    if (!box) { box = document.createElement("div"); box.className = "ds-toasts"; box.setAttribute("role", "status"); document.body.appendChild(box); }
    const m = document.createElement("div");
    m.className = `ds-msg ${kind}`;
    m.textContent = text;
    box.appendChild(m);
    setTimeout(() => m.remove(), ms);
    window.dispatchEvent(new CustomEvent("ds:toast", { detail: { text: String(text), kind } }));   // frame.js keeps the list of messages
  }

  function drawer(el) {
    let scrim = null, back = null;
    const onKey = (e) => { if (e.key === "Escape") close(); };
    function open() {
      back = document.activeElement;
      scrim = document.createElement("div");
      scrim.className = "ds-scrim";
      scrim.addEventListener("click", close);
      document.body.appendChild(scrim);
      el.classList.add("open");
      el.setAttribute("aria-hidden", "false");
      document.addEventListener("keydown", onKey);
      (el.querySelector("input, select, textarea, button") || el).focus();
    }
    function close() {
      el.classList.remove("open");
      el.setAttribute("aria-hidden", "true");
      scrim?.remove(); scrim = null;
      document.removeEventListener("keydown", onKey);
      back?.focus?.();
    }
    el.querySelectorAll("[data-ds-close]").forEach((b) => b.addEventListener("click", close));
    return { open, close };
  }

  function range(el, { min = 0, max = 100, normalLo = null, normalHi = null, lo = null, hi = null, value = null } = {}) {
    const pct = (v) => `${Math.max(0, Math.min(100, ((v - min) / (max - min || 1)) * 100))}%`;
    const band = normalLo !== null && normalHi !== null ? `<div class="band" style="left:${pct(normalLo)};right:calc(100% - ${pct(normalHi)})"></div>` : "";
    const lim = [lo, hi].filter((v) => v !== null).map((v) => $t`<div class="limit" style="left:${pct(v)}" title="เกณฑ์เตือน ${v}"></div>`).join("");
    const ptr = value === null || value === undefined ? "" : `<div class="ptr" style="left:${pct(value)}"></div>`;
    el.innerHTML = $t`<div class="ds-range" role="img" aria-label="ค่า ${value ?? "-"} ในช่วง ${min} ถึง ${max}">${band}${lim}${ptr}</div>
      <div class="ds-range-scale"><span>${min}</span><span>${max}</span></div>`;
  }

  const PRIO_TH = { 1: $t("วิกฤต"), 2: $t("สูง"), 3: $t("ปานกลาง"), 4: $t("ต่ำ / ระบบ") };   // 4 = system / diagnostics (GATEWAY_OFFLINE)
  const prio = (n) => $t`<span class="ds-prio p${n}" role="img" aria-label="ระดับ ${n} ${PRIO_TH[n] || ""}"><span>${n}</span></span>`;

  function clock(el) {
    const tick = () => { el.textContent = new Date().toLocaleTimeString(I18n.locale, { hour12: false }); };
    tick();
    return setInterval(tick, 1000);
  }

  function navToggle(app, btn) {
    btn.addEventListener("click", () => {
      const open = app.classList.toggle("nav-open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  return { confirm, toast, drawer, range, prio, clock, navToggle, esc, PRIO_TH };
})();
