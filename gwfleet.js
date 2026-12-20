/* Gateway page: every connected device of the project in one table (PLC gateways WT32-ETH01 and ESP32 direct devices).
 * Read only. Tokens are issued on the project page; outputs are switched on the control page (rule 1b).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sb = () => window.Project?.sb;
  const ONLINE_MS = 60000;
  const S = { rows: [], timer: 0 };

  const when = (t) => {
    if (!t) return "-";
    const d = new Date(t), s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 60) return $t`${Math.max(s, 0)} วินาทีก่อน`;
    if (s < 3600) return $t`${Math.round(s / 60)} นาทีก่อน`;
    return d.toLocaleString(I18n.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  };
  const kindText = (d) => d.kind === "direct"
    ? (d.node_version ? "ESP32 · AiotNode" : $t("ESP32 · ต่อตรง"))
    : "PLC Gateway";
  const state = (d) => {
    if (!d.enabled) return ["stop", $t("ปิดใช้")];
    if (!d.last_seen_at) return ["idle", $t("ยังไม่เคยเชื่อมต่อ")];
    return Date.now() - new Date(d.last_seen_at).getTime() < ONLINE_MS ? ["run", $t("ออนไลน์")] : ["offline", $t("ขาดการติดต่อ")];
  };

  async function load() {
    const c = sb();
    if (!c || !window.Project?.id) { S.rows = []; render(); return; }
    const base = "gateway_id, machine_id, label, kind, enabled, last_seen_at";
    let r = await c.from("gateways").select(base + ", fw_version, node_version").eq("project_id", window.Project.id).order("gateway_id");
    if (r.error) r = await c.from("gateways").select(base).eq("project_id", window.Project.id).order("gateway_id");
    if (r.error) { $("gwf-body").innerHTML = $t`<tr><td colspan="6"><div class="ds-empty">อ่านรายการอุปกรณ์ไม่ได้: ${esc(r.error.message)}</div></td></tr>`; return; }
    S.rows = r.data || [];
    // PLC gateways report their firmware in gateway_status (per machine)
    const plcIds = [...new Set(S.rows.filter((d) => d.kind !== "direct").map((d) => d.machine_id).filter(Boolean))];
    if (plcIds.length) {
      const g = await c.from("gateway_status").select("machine_id, fw").in("machine_id", plcIds);
      const fw = new Map((g.data || []).map((x) => [x.machine_id, x.fw]));
      S.rows.forEach((d) => { if (d.kind !== "direct" && !d.fw_version) d.fw_version = fw.get(d.machine_id) || null; });
    }
    render();
  }

  function render() {
    const body = $("gwf-body");
    if (!body) return;
    const on = S.rows.filter((d) => state(d)[0] === "run").length;
    $("gwf-count").textContent = S.rows.length ? $t`ออนไลน์ ${on} / ${S.rows.length}` : "";
    body.innerHTML = S.rows.length ? S.rows.map((d) => {
      const [cls, txt] = state(d);
      const go = d.kind === "direct"
        ? $t`<a class="ds-btn sm ghost" href="#machine/overview">สั่งงาน</a><a class="ds-btn sm ghost" href="#builder">ออกแบบ</a>`
        : $t`<a class="ds-btn sm ghost" href="#machine/io" data-gwf-machine="${esc(d.machine_id)}">ดูขา I/O</a>`;
      return `<tr class="${d.enabled ? "" : "is-off"}">
        <td><span class="mono">${esc(d.gateway_id)}</span>${d.label ? `<div class="muted small">${esc(d.label)}</div>` : ""}</td>
        <td>${kindText(d)}</td>
        <td class="mono">${esc(d.machine_id || "-")}</td>
        <td><span class="ds-state ${cls}">${txt}</span></td>
        <td class="num">${when(d.last_seen_at)}</td>
        <td class="mono">${esc(d.fw_version || "-")}</td>
        <td class="ds-row-actions">${go}</td></tr>`;
    }).join("") : $t`<tr><td colspan="7"><div class="ds-empty">ยังไม่มีอุปกรณ์ในโปรเจกต์นี้</div></td></tr>`;
  }

  // "ดูขา I/O" also selects that machine in the header
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-gwf-machine]");
    if (!a) return;
    const sel = $("f-machine");
    if (sel && [...sel.options].some((o) => o.value === a.dataset.gwfMachine)) {
      sel.value = a.dataset.gwfMachine;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  // project loaded or switched (app.js sends plc:context after it read the machines of the project)
  window.addEventListener("plc:context", () => { if (window.__plcPage === "gateway") load(); });
  window.addEventListener("plc:empty", () => { if (window.__plcPage === "gateway") load(); });

  function stop() { clearInterval(S.timer); S.timer = 0; }
  window.addEventListener("plc:tab", (e) => {
    stop();
    if (e.detail !== "gateway") return;
    load();
    S.timer = setInterval(() => { if (!document.hidden && window.__plcPage === "gateway") load(); else render(); }, 15000);
  });
})();
