/* Alarm page (ISA-18.2 style): active / history / statistics, acknowledge and close.
 * Table anomalies (+ priority, acknowledged_at/by, resolved_at/by from migration 20261215170000).
 * Route #alarms (all machines) or #machine/events (the selected machine). Acknowledge = RPC ack_alarms (operators).
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc } = DS;
  const TYPE_TH = { AI_ANOMALY: $t("AI ตรวจพบ"), PLC_ALARM: $t("Alarm จาก PLC"), TAG_ALARM: $t("ค่าขาเกินเกณฑ์"), GATEWAY_OFFLINE: $t("Gateway ขาดการติดต่อ") };
  const A = { sb: null, machine: null, machines: [], view: "active", rows: [], sel: new Set(), operator: false, channel: null, current: null };

  const prioOf = (a) => a.priority ?? (a.severity === "CRITICAL" ? 1 : a.event_type === "TAG_ALARM" ? 2 : a.event_type === "GATEWAY_OFFLINE" ? 4 : 3);
  const time = (iso, withDate) => iso ? new Date(iso).toLocaleString(I18n.locale, withDate
    ? { hour12: false, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }
    : { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "-";
  const who = (e) => (e || "-").split("@")[0];
  const isVisible = () => window.__plcPage === "alarms";

  const onContext = async (e) => {
    const first = !A.sb;
    Object.assign(A, { sb: e.detail.sb, machine: e.detail.machine || null, machines: e.detail.machines || [] });
    $("al-machine").closest("label, .ds-field").hidden = A.machines.length < 2;
    $("al-machine").innerHTML = $t`<option value="">ทุกบอร์ด</option>` +
      A.machines.map((m) => `<option value="${esc(m.machine_id)}">${esc(m.machine_id)} — ${esc(m.machine_name)}</option>`).join("");
    if (first) {
      await window.Role.load(A.sb);
      A.operator = window.Role.can("ack");
      subscribe();
    }
    if (isVisible()) load();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "alarms" && A.sb) load(); });
  window.addEventListener("plc:logout", () => { if (A.channel && A.sb) A.sb.removeChannel(A.channel); A.sb = null; A.channel = null; });

  function subscribe() {
    if (A.channel) A.sb.removeChannel(A.channel);
    A.channel = A.sb.channel("alarm-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "anomalies" }, () => { if (isVisible()) load(); })
      .subscribe();
  }

  // ---------------- data ----------------
  async function load() {
    if (!A.sb) return;
    const mid = $("al-machine").value, prio = $("al-prio").value;
    let q;
    if (A.view === "active") {
      q = A.sb.from("anomalies").select("*").eq("resolved", false).order("detected_at", { ascending: false }).limit(500);
    } else {
      const days = A.view === "stats" ? 7 : Number($("al-range").value);
      q = A.sb.from("anomalies").select("*").gte("detected_at", new Date(Date.now() - days * 86400000).toISOString())
        .order("detected_at", { ascending: false }).limit(A.view === "stats" ? 5000 : 1000);
    }
    const ids = A.machines.map((m) => m.machine_id);             // alarms of this project only
    if (mid) q = q.eq("machine_id", mid); else if (window.Project?.enabled) q = q.in("machine_id", ids);
    const { data, error } = window.Project?.enabled && !ids.length ? { data: [] } : await q;
    if (error) { $("al-summary").textContent = $t("อ่าน Alarm ไม่ได้: ") + error.message; return; }
    let rows = data || [];
    if (prio) rows = rows.filter((a) => prioOf(a) === Number(prio));
    const text = $("al-q").value.trim().toLowerCase();
    if (text) rows = rows.filter((a) => `${a.summary} ${a.tag_key || ""} ${a.machine_id} ${TYPE_TH[a.event_type] || a.event_type}`.toLowerCase().includes(text));
    A.rows = rows;
    for (const id of [...A.sel]) if (!rows.some((r) => r.id === id)) A.sel.delete(id);
    if (A.view === "stats") renderStats(); else renderTable();
    if (A.view === "active") {
      const unack = rows.filter((a) => !a.acknowledged_at).length;
      $("al-n-active").innerHTML = rows.length ? `${rows.length}` : "";
      $("al-summary").textContent = $t`${rows.length} รายการ · ยังไม่รับทราบ ${unack}`;
    }
  }

  // ---------------- table ----------------
  function stateCell(a) {
    if (a.resolved) return $t`<span class="ds-muted">✓ ปิดแล้ว</span><div class="ds-hint">${esc(who(a.resolved_by))} · ${time(a.resolved_at, true)}</div>`;
    if (a.acknowledged_at) return $t`รับทราบแล้ว<div class="ds-hint">${esc(who(a.acknowledged_by))} · ${time(a.acknowledged_at)}</div>`;
    return $t`<b>ยังไม่รับทราบ</b>`;
  }
  function renderTable() {
    $("al-list").hidden = false; $("al-stats").hidden = true;
    const body = $("al-table").tBodies[0];
    if (!A.rows.length) {
      body.innerHTML = `<tr><td colspan="9"><div class="ds-empty">${A.view === "active" ? $t("✓ ไม่มี Alarm ค้าง") : $t("ไม่มี Alarm ในช่วงนี้")}</div></td></tr>`;
    } else {
      const today = new Date().toDateString();
      body.innerHTML = A.rows.map((a) => {
        const p = prioOf(a), unack = !a.acknowledged_at && !a.resolved;
        const withDate = new Date(a.detected_at).toDateString() !== today;
        return $t`<tr data-id="${a.id}" data-prio="${p}" class="${unack ? "is-unack ds-unack" : ""} ${A.sel.has(a.id) ? "is-selected" : ""}">
          <td><input type="checkbox" data-sel="${a.id}" ${A.sel.has(a.id) ? "checked" : ""} aria-label="เลือก Alarm ${a.id}" ${picked(a) ? "" : "disabled"}></td>
          <td>${DS.prio(p)}</td>
          <td class="mono">${time(a.detected_at, withDate)}</td>
          <td class="mono">${esc(a.machine_id)}</td>
          <td>${esc(TYPE_TH[a.event_type] || a.event_type)}${a.tag_key ? ` <code class="ds-muted">${esc(a.tag_key)}</code>` : ""}</td>
          <td><button class="ds-linkbtn" type="button" data-open="${a.id}">${esc(a.summary)}</button>${a.event_type === "AI_ANOMALY" ? `<div class="ds-hint">${a.ai_diagnosis_th ? $t("มีคำวินิจฉัย AI") : $t("AI กำลังวินิจฉัย…")}</div>` : ""}</td>
          <td><span class="ds-tag">${esc(String(a.source).toUpperCase())}</span></td>
          <td>${stateCell(a)}</td>
          <td class="ds-row-actions">${a.resolved || !A.operator ? "" : $t`${!a.acknowledged_at ? $t`<button class="ds-btn sm" type="button" data-ack="${a.id}">รับทราบ</button>` : ""}<button class="ds-btn sm ghost" type="button" data-close="${a.id}">ปิด Alarm</button>`}</td>
        </tr>`;
      }).join("");
    }
    if (A.view === "history") $("al-summary").textContent = $t`${A.rows.length} รายการ · ปิดแล้ว ${A.rows.filter((a) => a.resolved).length}`;
    syncBulk();
  }
  /** Open alarms are acknowledged and closed; closed ones stay as the record of the plant, and only an admin of the project deletes them. */
  const admin = () => window.Project?.role === "admin";
  const picked = (a) => !a.resolved || (A.view === "history" && admin());
  const openSel = () => A.rows.filter((a) => A.sel.has(a.id) && !a.resolved).map((a) => a.id);
  function syncBulk() {
    const all = A.rows.filter(picked), open = openSel();
    $("al-all").checked = all.length > 0 && all.every((a) => A.sel.has(a.id));
    $("al-del-sel").hidden = A.view !== "history" || !admin();
    $("al-del-sel").disabled = !A.sel.size || open.length > 0;
    $("al-del-sel").title = open.length ? $t("ปิด Alarm ก่อนจึงลบได้") : "";
    $("al-kill-sel").hidden = A.view !== "active" || !admin();
    $("al-kill-sel").disabled = !open.length;
    const why = window.Role.why("ack");
    $("al-ack-sel").disabled = !open.length || !!why;
    $("al-close-sel").disabled = !open.length || !!why;
    $("al-ack-sel").title = $("al-close-sel").title = why;
  }

  // ---------------- statistics (ISA-18.2 KPIs, last 7 days) ----------------
  function renderStats() {
    $("al-list").hidden = true; $("al-stats").hidden = false;
    const rows = A.rows, days = 7;
    const by = (f) => rows.reduce((m, a) => { const k = f(a); m[k] = (m[k] || 0) + 1; return m; }, {});
    const perPrio = by(prioOf);
    const per10 = rows.length / (days * 24 * 6);
    const mins = (a, b) => (new Date(b) - new Date(a)) / 60000;
    const acked = rows.filter((a) => a.acknowledged_at), closed = rows.filter((a) => a.resolved_at);
    const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
    const mtta = avg(acked.map((a) => mins(a.detected_at, a.acknowledged_at)));
    const mttr = avg(closed.map((a) => mins(a.detected_at, a.resolved_at)));
    const keyOf = (a) => `${a.machine_id}|${TYPE_TH[a.event_type] || a.event_type}|${a.tag_key || a.summary.slice(0, 40)}`;
    const top = Object.entries(by(keyOf)).sort((x, y) => y[1] - x[1]).slice(0, 10);
    const f1 = (v) => (v === null ? "-" : v.toLocaleString(I18n.locale, { maximumFractionDigits: 1 }));
    const fresh = rows.filter((a) => Date.now() - new Date(a.detected_at).getTime() < 600000).length;
    $("al-summary").textContent = $t`${rows.length} รายการใน 7 วัน`;
    $("al-stats").innerHTML = $t`
      <div class="ds-grid cols-4">
        <div class="ds-readout"><div class="ds-label">Alarm ทั้งหมด (7 วัน)</div><div class="ds-v">${rows.length.toLocaleString(I18n.locale)}</div></div>
        <div class="ds-readout"><div class="ds-label">เฉลี่ยต่อ 10 นาที</div><div class="ds-v">${f1(per10)}</div>
          <div class="ds-hint">แนวทาง ISA-18.2: ไม่เกิน 1–2 · 10 นาทีล่าสุด ${fresh}</div></div>
        <div class="ds-readout"><div class="ds-label">เวลาเฉลี่ยถึงรับทราบ</div><div class="ds-v">${f1(mtta)} <small>นาที</small></div></div>
        <div class="ds-readout"><div class="ds-label">เวลาเฉลี่ยถึงปิด</div><div class="ds-v">${f1(mttr)} <small>นาที</small></div></div>
      </div>
      <div class="ds-grid cols-2" style="margin-top:16px">
        <div><h3 class="ds-sub">ตามระดับ</h3>
          <table class="ds-table"><thead><tr><th>ระดับ</th><th class="num">จำนวน</th><th class="num">สัดส่วน</th></tr></thead><tbody>
          ${[1, 2, 3, 4].map((p) => `<tr data-prio="${p}"><td>${DS.prio(p)} ${DS.PRIO_TH[p]}</td><td class="num">${perPrio[p] || 0}</td>
            <td class="num">${rows.length ? Math.round(((perPrio[p] || 0) / rows.length) * 100) : 0}%</td></tr>`).join("")}
          </tbody></table></div>
        <div><h3 class="ds-sub">10 อันดับที่เกิดบ่อย (bad actors)</h3>
          <table class="ds-table"><thead><tr><th>บอร์ด</th><th>ประเภท</th><th>ที่มา</th><th class="num">ครั้ง</th></tr></thead><tbody>
          ${top.length ? top.map(([k, n]) => { const [m, t, s] = k.split("|"); return `<tr><td class="mono">${esc(m)}</td><td>${esc(t)}</td><td>${esc(s)}</td><td class="num">${n}</td></tr>`; }).join("")
            : $t`<tr><td colspan="4"><div class="ds-empty">ไม่มีข้อมูล</div></td></tr>`}
          </tbody></table></div>
      </div>`;
  }

  // ---------------- actions ----------------
  async function ack(ids) {
    if (!ids.length) return;
    const { data, error } = await A.sb.rpc("ack_alarms", { p_ids: ids });
    if (error) { DS.toast($t("รับทราบไม่สำเร็จ: ") + error.message, "error", 6000); return; }
    DS.toast($t`รับทราบแล้ว ${data ?? ids.length} รายการ`, "ok");
    A.sel.clear();
    load();
    window.dispatchEvent(new Event("plc:alarms-changed"));
  }
  async function close(ids) {
    if (!ids.length) return;
    const list = A.rows.filter((a) => ids.includes(a.id));
    if (!(await DS.confirm({ title: $t`ปิด Alarm ${ids.length} รายการ?`,
      body: $t("ปิดแล้วถือว่ารับทราบด้วย"),
      changes: list.slice(0, 3).map((a) => ({ label: `${a.machine_id}`, from: $t("ค้าง"), to: a.summary.slice(0, 28) })), okText: $t("ปิด Alarm") }))) return;
    const { error } = await A.sb.from("anomalies").update({ resolved: true }).in("id", ids);
    if (error) { DS.toast($t("ปิดไม่สำเร็จ: ") + error.message, "error", 6000); return; }
    DS.toast($t`ปิดแล้ว ${ids.length} รายการ`, "ok");
    A.sel.clear();
    drawer.close();
    load();
    window.dispatchEvent(new Event("plc:alarms-changed"));
  }

  /** open alarms away in one step: closed first, as the database wants it, then deleted */
  async function kill(ids) {
    if (!ids.length || !(await DS.confirm({ title: $t`ปิดและลบ Alarm ${ids.length} รายการ?`, body: $t("กู้คืนไม่ได้ · จดไว้ในบันทึกการใช้งาน"), okText: $t("ปิดและลบ"), danger: true }))) return;
    let { error } = await A.sb.from("anomalies").update({ resolved: true }).in("id", ids);
    if (!error) ({ error } = await A.sb.rpc("delete_alarms", { p_ids: ids }));
    if (error) DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 6000); else DS.toast($t`ลบแล้ว ${ids.length} รายการ`, "ok");
    A.sel.clear();
    load();
    window.dispatchEvent(new Event("plc:alarms-changed"));
  }
  async function remove(ids) {
    if (!ids.length || !(await DS.confirm({ title: $t`ลบ Alarm ${ids.length} รายการ?`, body: $t("กู้คืนไม่ได้ · จดไว้ในบันทึกการใช้งาน"), okText: $t("ลบ"), danger: true }))) return;
    const { error } = await A.sb.rpc("delete_alarms", { p_ids: ids });
    if (error) { DS.toast($t("ลบไม่สำเร็จ: ") + error.message, "error", 6000); return; }
    DS.toast($t`ลบแล้ว ${ids.length} รายการ`, "ok");
    A.sel.clear();
    drawer.close();
    load();
  }

  $("al-table").addEventListener("click", (e) => {
    const t = e.target;
    if (t.dataset.sel) { const id = Number(t.dataset.sel); t.checked ? A.sel.add(id) : A.sel.delete(id); t.closest("tr").classList.toggle("is-selected", t.checked); syncBulk(); return; }
    if (t.dataset.ack) { ack([Number(t.dataset.ack)]); return; }
    if (t.dataset.close) { close([Number(t.dataset.close)]); return; }
    const o = t.closest("[data-open]");
    if (o) openDetail(Number(o.dataset.open));
  });
  $("al-all").addEventListener("change", (e) => {
    A.rows.filter(picked).forEach((a) => (e.target.checked ? A.sel.add(a.id) : A.sel.delete(a.id)));
    renderTable();
  });
  $("al-ack-sel").addEventListener("click", () => ack(openSel()));
  $("al-close-sel").addEventListener("click", () => close(openSel()));
  $("al-del-sel").addEventListener("click", () => remove([...A.sel]));
  $("al-kill-sel").addEventListener("click", () => kill(openSel()));
  ["al-machine", "al-prio", "al-range"].forEach((id) => $(id).addEventListener("change", load));
  let qTimer;
  $("al-q").addEventListener("input", () => { clearTimeout(qTimer); qTimer = setTimeout(load, 250); });
  $("al-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]");
    if (!b) return;
    A.view = b.dataset.view;
    document.querySelectorAll("#al-tabs .ds-tab").forEach((x) => x.setAttribute("aria-selected", x === b ? "true" : "false"));
    $("al-range-wrap").hidden = A.view !== "history";
    $("al-ack-sel").hidden = $("al-close-sel").hidden = A.view === "stats";
    $("al-del-sel").hidden = $("al-kill-sel").hidden = true;
    A.sel.clear();
    load();
  });

  // ---------------- detail drawer ----------------
  const drawer = DS.drawer($("al-drawer"));
  function openDetail(id) {
    const a = A.rows.find((x) => x.id === id);
    if (!a) return;
    A.current = a;
    $("al-d-prio").innerHTML = DS.prio(prioOf(a));
    $("al-d-title").textContent = `${TYPE_TH[a.event_type] || a.event_type} · ${a.machine_id}`;
    $("al-d-body").innerHTML = $t`
      <div class="ds-msg ${a.resolved ? "ok" : "info"}">${esc(a.summary)}</div>
      ${a.event_type === "GATEWAY_OFFLINE" ? $t`<div class="ds-hint"><a href="#gateway">${window.Board?.kind === "plc" ? $t("Gateway &amp; การสื่อสาร") : $t("ตั้งค่าบอร์ด")}</a></div>` : ""}
      ${a.reasons?.length ? $t`<div><h3 class="ds-sub">เหตุผลที่ตรวจพบ</h3><ul class="ds-list">${a.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>` : ""}
      ${a.event_type === "AI_ANOMALY" ? $t`<div><h3 class="ds-sub">คำวินิจฉัย AI (ใช้ประกอบการตัดสินใจ)</h3><div class="ds-pre">${a.ai_diagnosis_th ? esc(a.ai_diagnosis_th) : $t("AI กำลังวินิจฉัย…")}</div></div>` : ""}
      <table class="ds-table"><tbody>
        <tr><td class="ds-muted">ระดับ</td><td>${DS.prio(prioOf(a))} ${DS.PRIO_TH[prioOf(a)]}</td></tr>
        <tr><td class="ds-muted">เกิดเมื่อ</td><td class="mono">${time(a.detected_at, true)}</td></tr>
        <tr><td class="ds-muted">บอร์ด / แหล่ง</td><td class="mono">${esc(a.machine_id)} · ${esc(String(a.source).toUpperCase())}</td></tr>
        ${a.tag_key ? $t`<tr><td class="ds-muted">ขา PLC</td><td class="mono">${esc(a.tag_key)}</td></tr>` : ""}
        <tr><td class="ds-muted">รับทราบ</td><td>${a.acknowledged_at ? `${esc(who(a.acknowledged_by))} · ${time(a.acknowledged_at, true)}` : $t("ยังไม่รับทราบ")}</td></tr>
        <tr><td class="ds-muted">ปิดเมื่อ</td><td>${a.resolved_at ? `${esc(who(a.resolved_by))} · ${time(a.resolved_at, true)}` : a.resolved ? $t("ปิดแล้ว") : $t("ยังเปิดอยู่")}</td></tr>
      </tbody></table>`;
    $("al-d-ack").hidden = !!(a.acknowledged_at || a.resolved) || !A.operator;
    $("al-d-close").hidden = !!a.resolved || !A.operator;
    $("al-d-del").hidden = !a.resolved || !admin();
    if (!A.operator && !a.resolved) $("al-d-body").insertAdjacentHTML("beforeend", $t`<div class="ds-blocked">รับทราบ / ปิด Alarm: ${esc(window.Role.why("ack"))}</div>`);
    drawer.open();
  }
  $("al-d-ack").addEventListener("click", () => { if (A.current) { ack([A.current.id]); drawer.close(); } });
  $("al-d-close").addEventListener("click", () => { if (A.current) close([A.current.id]); });
  $("al-d-del").addEventListener("click", () => { if (A.current) remove([A.current.id]); });
})();
