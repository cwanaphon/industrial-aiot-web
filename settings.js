/* Settings tab, part 2: my theme (per user), AI model (system), Google Drive backup (system).
 *   user_prefs  : theme, default dashboard   (own row only, RLS)
 *   app_settings: ai_enabled / ai_model, backup schedule (shared by every user the admin created)
 *   backup_runs : backup history (written by the `backup` Edge Function)
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc, fmt } = window.PlcW;
  const S = { sb: null, user: null, prefs: {}, loaded: null, channel: null };
  const say = (id, text, ok) => { $(id).textContent = text || ""; $(id).className = "msg" + (ok ? " ok" : ""); };
  const timeTh = (iso) => (iso ? new Date(iso).toLocaleString(I18n.locale, { hour12: false }) : "-");

  // ---------------- theme ----------------
  const media = window.matchMedia("(prefers-color-scheme: light)");
  function applyTheme(choice) {
    const t = choice === "auto" ? (media.matches ? "light" : "dark") : (choice || "light");
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("plc-theme", choice || "dark"); } catch (_) { /* private mode */ }
    document.querySelectorAll('input[name="theme"]').forEach((r) => { r.checked = r.value === (choice || "light"); });
    window.PlcW.retheme();
  }
  media.addEventListener("change", () => { if ((S.prefs.theme || localStorage.getItem("plc-theme")) === "auto") applyTheme("auto"); });
  applyTheme(localStorage.getItem("plc-theme") || "light");

  document.querySelectorAll('input[name="theme"]').forEach((r) => r.addEventListener("change", async () => {
    applyTheme(r.value);
    const err = await UserPrefs.save({ theme: r.value });
    say("theme-msg", err ? $t("เปลี่ยนแล้วในเครื่องนี้ แต่บันทึกลงบัญชีไม่สำเร็จ: ") + err : $t("บันทึกธีมลงบัญชีแล้ว"), !err);
  }));

  // ---------------- per-user prefs (used by dash.js too) ----------------
  const UserPrefs = {
    get: () => S.prefs,
    load(sb) {
      if (S.loaded) return S.loaded;
      S.sb = sb;
      S.loaded = (async () => {
        const { data: u } = await sb.auth.getUser();
        S.user = u?.user || null;
        $("me-email").textContent = S.user?.email || "-";
        const { data, error } = await sb.from("user_prefs").select("*").maybeSingle();
        if (error) { console.warn("user_prefs:", error.message); return; }
        S.prefs = data || {};
        if (S.prefs.theme) applyTheme(S.prefs.theme);
      })();
      return S.loaded;
    },
    /** Upsert own row; returns an error message or null. */
    async save(patch) {
      if (!S.sb || !S.user) return $t("ยังไม่ได้เข้าสู่ระบบ");
      Object.assign(S.prefs, patch);
      const { error } = await S.sb.from("user_prefs")
        .upsert({ user_id: S.user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      return error ? error.message : null;
    },
    reset() { S.loaded = null; S.prefs = {}; S.user = null; },
  };
  window.UserPrefs = UserPrefs;

  window.addEventListener("plc:logout", () => {
    if (S.channel && S.sb) S.sb.removeChannel(S.channel);
    S.channel = null;
    UserPrefs.reset();
  });

  // system settings are admin only (Contract v2 §5): controls carry data-perm="settings"
  window.addEventListener("plc:role", () => window.Role.apply($("tab-system")));
  window.addEventListener("plc:tab", (e) => { if (e.detail === "system") window.Role.apply($("tab-system")); });

  const onContext = async (e) => {
    const first = S.sb !== e.detail.sb || !S.loaded;
    await UserPrefs.load(e.detail.sb);
    if (first || !S.channel) { loadAppSettings(); loadBackups(); subscribeBackups(); }
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);

  // ---------------- AI ----------------
  async function loadAppSettings() {
    const { data, error } = await S.sb.from("app_settings").select("*").eq("id", 1).maybeSingle();
    if (error || !data) {
      say("ai-msg", $t("อ่านการตั้งค่าระบบไม่ได้") + (error ? ": " + error.message : "") + $t(" (ต้องรัน migration 20261214130000 ก่อน)"));
      return;
    }
    $("ai-enabled").checked = data.ai_enabled;
    setModelOption(data.ai_model || "");
    $("bk-enabled").checked = data.backup_enabled;
    $("bk-hour").value = String(data.backup_hour_local);
    $("bk-days").value = data.backup_days;
    $("bk-state").textContent = data.backup_enabled
      ? $t`อัตโนมัติทุกวัน ${String(data.backup_hour_local).padStart(2, "0")}:05 น.` : $t("ปิดการสำรองอัตโนมัติ");
  }

  function setModelOption(id) {
    const sel = $("ai-model");
    if (id && ![...sel.options].some((o) => o.value === id)) sel.add(new Option(id, id));
    sel.value = id;
  }

  async function invokeError(error) {
    return window.functionError ? await window.functionError(error) : error.message;
  }

  $("ai-load").addEventListener("click", async () => {
    $("ai-load").disabled = true;
    say("ai-msg", $t("กำลังโหลดรายชื่อโมเดลจาก NVIDIA..."), true);
    const { data, error } = await S.sb.functions.invoke("copilot", { body: { action: "models" } });
    $("ai-load").disabled = false;
    if (error) { say("ai-msg", $t("โหลดไม่สำเร็จ: ") + (await invokeError(error))); return; }
    const keep = $("ai-model").value;
    const sel = $("ai-model");
    sel.length = 1;
    (data.models || []).forEach((m) => sel.add(new Option(m, m)));
    setModelOption(keep);
    say("ai-msg", $t`พบ ${(data.models || []).length} โมเดล · เลือกแล้วกด "ทดสอบ AI" ก่อนบันทึก`, true);
  });

  $("ai-test").addEventListener("click", async () => {
    $("ai-test").disabled = true;
    say("ai-msg", $t("กำลังถาม AI..."), true);
    const { data, error } = await S.sb.functions.invoke("copilot", { body: { action: "test", model: $("ai-model").value || null } });
    $("ai-test").disabled = false;
    if (error) { say("ai-msg", $t("ทดสอบไม่สำเร็จ: ") + (await invokeError(error))); return; }
    say("ai-msg", data.ok ? $t`ใช้งานได้ (${data.model}): ${data.answer}` : $t("ใช้งานไม่ได้: ") + data.answer, data.ok);
  });

  $("ai-save").addEventListener("click", async () => {
    const { error } = await S.sb.from("app_settings").update({
      ai_enabled: $("ai-enabled").checked, ai_model: $("ai-model").value || null,
      updated_at: new Date().toISOString(), updated_by: S.user?.email || "web",
    }).eq("id", 1).select("id").then((r) => ({ error: window.Role.rowsError(r, "settings") }));
    say("ai-msg", error ? $t("บันทึกไม่สำเร็จ: ") + error.message : $t("บันทึกการตั้งค่า AI แล้ว (ใช้กับทุกผู้ใช้)"), !error);
  });

  // ---------------- backup ----------------
  $("bk-hour").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, "0")}:05</option>`).join("");
  const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const now = new Date();
  $("bk-to").value = toLocalInput(now);
  $("bk-from").value = toLocalInput(new Date(now.getTime() - 24 * 3600 * 1000));

  $("bk-save").addEventListener("click", async () => {
    const days = Number($("bk-days").value);
    if (!(days >= 1 && days <= 31)) { say("bk-msg", $t("จำนวนวันต้องอยู่ระหว่าง 1–31")); return; }
    $("bk-save").disabled = true;
    const { error } = await S.sb.rpc("set_backup_schedule", {
      p_enabled: $("bk-enabled").checked, p_hour_local: Number($("bk-hour").value), p_days: days,
    });
    $("bk-save").disabled = false;
    say("bk-msg", error ? $t("บันทึกไม่สำเร็จ: ") + error.message : $t("บันทึกตารางเวลาแล้ว"), !error);
    loadAppSettings();
  });

  $("bk-now").addEventListener("click", async () => {
    const from = new Date($("bk-from").value), to = new Date($("bk-to").value);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) { say("bk-msg", $t("ช่วงเวลาไม่ถูกต้อง")); return; }
    if (to - from > 31 * 24 * 3600 * 1000) { say("bk-msg", $t("สำรองได้ครั้งละไม่เกิน 31 วัน")); return; }
    $("bk-now").disabled = true;
    say("bk-msg", $t("กำลังเริ่มสำรองข้อมูล..."), true);
    const { data, error } = await S.sb.functions.invoke("backup", { body: { from: from.toISOString(), to: to.toISOString() } });
    $("bk-now").disabled = false;
    if (error) { say("bk-msg", $t("สำรองไม่สำเร็จ: ") + (await invokeError(error))); return; }
    say("bk-msg", $t`เริ่มแล้ว (ครั้งที่ ${data.run_id}) สถานะจะอัปเดตในตารางด้านล่าง`, true);
    loadBackups();
  });

  async function loadBackups() {
    const { data, error } = await S.sb.from("backup_runs").select("*").order("started_at", { ascending: false }).limit(10);
    const body = $("bk-table").querySelector("tbody");
    if (error) { body.innerHTML = `<tr><td colspan="6" class="muted">${esc(error.message)}</td></tr>`; return; }
    if (!data.length) { body.innerHTML = $t`<tr><td colspan="6" class="muted">ยังไม่เคยสำรองข้อมูล</td></tr>`; return; }
    const ST = { running: $t("⏳ กำลังทำ"), ok: $t("✓ สำเร็จ"), error: $t("⚠ ไม่สำเร็จ") };
    body.innerHTML = data.map((r) => `<tr class="${r.status === "error" ? "alarm" : ""}">
      <td>${esc(timeTh(r.started_at))}</td>
      <td class="small">${esc(timeTh(r.range_from))} – ${esc(timeTh(r.range_to))}</td>
      <td>${r.trigger === "auto" ? $t("อัตโนมัติ") : $t("สั่งเอง")}<div class="muted small">${esc(r.requested_by || "")}</div></td>
      <td class="bk-${esc(r.status)}">${ST[r.status] || esc(r.status)}${r.error ? `<div class="small">${esc(I18n.say(r.error))}</div>` : ""}</td>
      <td class="num">${fmt(r.rows_saved, 0)}</td>
      <td class="small">${(r.files || []).map((f) => f.link
        ? `<a href="${esc(f.link)}" target="_blank" rel="noopener">${esc(f.name)}</a>` : esc(f.name)).join("<br>") || "-"}</td></tr>`).join("");
  }

  function subscribeBackups() {
    if (S.channel) S.sb.removeChannel(S.channel);
    S.channel = S.sb.channel("backup-runs")
      .on("postgres_changes", { event: "*", schema: "public", table: "backup_runs" }, () => loadBackups())
      .subscribe();
  }
})();
