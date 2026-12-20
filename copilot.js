/* AI drawer (header button "AI", every page): asks Edge Function `copilot` about the selected machine.
 * Reply (Contract v2 §7): { answer, blocks: [kpi | table | trend], check: { ok, unverified[] }, model } — older
 * functions return only { answer } and still work. Blocks are drawn as cards; trend cards read trend_series
 * themselves (trend.js). When check.ok is false a warning badge lists the numbers that are not in the data the
 * model was given. Every text from the model is inserted with textContent / esc(), never as HTML.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc, fmt } = window.PlcW;
  const AI = { sb: null, machine: null, source: null, minutes: 60, busy: false };

  window.addEventListener("plc:context", (e) => {
    Object.assign(AI, { sb: e.detail.sb, machine: e.detail.machine, source: e.detail.source || null, minutes: e.detail.minutes || 60 });
  });
  window.addEventListener("plc:empty", (e) => { Object.assign(AI, { sb: e.detail.sb, machine: null }); });
  window.addEventListener("plc:logout", () => { AI.sb = null; });

  // ---------------- choice of the AI model: one choice for every place that asks (data-ai-model), kept in this browser ----------------
  const MODEL_KEY = "plc.aimodel";
  let models = null, asking = null;
  const AiModels = window.AiModels = {
    get value() { try { return localStorage.getItem(MODEL_KEY) || ""; } catch { return ""; } },
    draw(sel) {
      const cur = this.value, opt = (m) => `<option value="${esc(m)}"${m === cur ? " selected" : ""}>${esc(m)}</option>`;
      const best = models?.recommended || [], rest = (models?.models || []).filter((m) => !best.includes(m));
      sel.innerHTML = $t`<option value="">อัตโนมัติ</option>` + (cur && ![...best, ...rest].includes(cur) ? opt(cur) : "")
        + (best.length ? $t`<optgroup label="แนะนำ">${best.map(opt).join("")}</optgroup>` : "") + (rest.length ? $t`<optgroup label="ทั้งหมด">${rest.map(opt).join("")}</optgroup>` : "");
    },
    /** fills a list now with what is known and again when the cloud has answered; no list (older cloud): automatic only */
    async fill(sel) {
      this.draw(sel);
      const sb = AI.sb || window.Project?.sb;
      if (models || !sb) return;
      asking ||= sb.functions.invoke("copilot", { body: { action: "models" } }).then(({ data }) => { if (Array.isArray(data?.models)) models = data; }, () => {});
      await asking; asking = null;
      if (models) document.querySelectorAll("[data-ai-model]").forEach((s) => this.draw(s));
    },
  };
  document.addEventListener("change", (e) => {
    if (!e.target.matches?.("[data-ai-model]")) return;
    try { localStorage.setItem(MODEL_KEY, e.target.value); } catch { /* private mode */ }
    document.querySelectorAll("[data-ai-model]").forEach((s) => { if (s !== e.target) AiModels.draw(s); });
  });
  AiModels.draw($("chat-model"));
  $("ai-btn").addEventListener("click", () => AiModels.fill($("chat-model")));

  function bubble(who) {
    const div = document.createElement("div");
    div.className = "ds-bubble " + who;
    $("chat-log").appendChild(div);
    $("chat-log").scrollTop = $("chat-log").scrollHeight;
    return div;
  }

  const cellText = (v) => (v === null || v === undefined ? "-" : typeof v === "number" ? fmt(v, Number.isInteger(v) ? 0 : 2) : String(v));
  function renderBlock(b) {
    const card = document.createElement("div");
    card.className = "ds-ai-card";
    if (b.type === "kpi") {
      card.innerHTML = `<div class="ds-grid ds-ai-kpi">${(b.items || []).map((it) => `
        <div class="ds-readout sm"><div class="ds-label">${esc(it.label)}</div><div class="ds-v">${esc(cellText(it.value))} <small>${esc(it.unit || "")}</small></div></div>`).join("")}</div>`;
    } else if (b.type === "table") {
      const num = (b.columns || []).map((_, i) => (b.rows || []).every((r) => r[i] === null || typeof r[i] === "number" || /^-?[\d,.]+$/.test(String(r[i]))));
      card.innerHTML = `<div class="ds-table-wrap"><table class="ds-table"><thead><tr>${(b.columns || []).map((c, i) => `<th class="${num[i] ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
        <tbody>${(b.rows || []).map((r) => `<tr>${r.map((c, i) => `<td class="${num[i] ? "num" : ""}">${esc(cellText(c))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    } else if (b.type === "trend") {
      window.TrendChart?.drawBlock(card, AI.sb, b);
    } else return null;
    return card;
  }

  function renderAnswer(el, data) {
    el.textContent = "";
    if (data?.check && data.check.ok === false) {
      const w = document.createElement("div");
      w.className = "ds-ai-warn";
      w.setAttribute("role", "note");
      const list = (data.check.unverified || []).slice(0, 8).join(", ");
      w.textContent = $t`⚠ มีตัวเลขที่ตรวจสอบกับข้อมูลไม่ได้${list ? `: ${list}` : ""} — ตรวจกับหน้าเครื่องหรือ Trend ก่อนใช้ตัดสินใจ`;
      el.appendChild(w);
    }
    const p = document.createElement("div");
    p.className = "ds-ai-text";
    p.textContent = data?.answer || data?.error || "-";
    el.appendChild(p);
    for (const b of Array.isArray(data?.blocks) ? data.blocks : []) {
      const c = renderBlock(b);
      if (c) el.appendChild(c);
    }
    if (data?.model || data?.check) {
      const f = document.createElement("div");
      f.className = "ds-hint";
      f.textContent = [data.model ? $t`โมเดล ${data.model}` : "", data.check?.ok ? $t("✓ ตัวเลขตรงกับข้อมูล") : "", $t("AI อ่านข้อมูลอย่างเดียว ไม่สั่งเครื่อง")].filter(Boolean).join(" · ");
      el.appendChild(f);
    }
  }

  $("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("chat-input").value.trim();
    if (!q || AI.busy || !AI.sb) return;
    if (!AI.machine) { DS.toast($t("ยังไม่ได้เลือกเครื่อง"), "error"); return; }
    $("chat-input").value = "";
    bubble("me").textContent = q;
    const wait = bubble("bot");
    wait.textContent = $t("กำลังคิด…");
    AI.busy = true;
    const btn = e.submitter; btn?.classList.add("is-busy");
    try {
      const { data, error } = await AI.sb.functions.invoke("copilot", {
        body: { question: q, machine_id: AI.machine.machine_id, source: AI.source, minutes: AI.minutes, model: AiModels.value || null, ui: I18n.lang },
      });
      if (error) wait.textContent = $t("AI ตอบไม่ได้: ") + (window.functionError ? await window.functionError(error) : error.message);
      else renderAnswer(wait, data);
    } finally {
      AI.busy = false;
      btn?.classList.remove("is-busy");
      $("chat-log").scrollTop = $("chat-log").scrollHeight;
    }
  });
})();
