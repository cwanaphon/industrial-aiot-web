/* Platform v3, Phase 5: บัญชีของฉัน (#account)
 *   - Display name & personal notification preferences (public.user_profiles)
 *   - Theme selection synced with UserPrefs / localStorage
 *   - Change password (supabase.auth.updateUser)
 *   - Sign out from all devices (supabase.auth.signOut({ scope: "global" }))
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const S = { sb: null, user: null, loaded: false };

  function syncThemeRadios(choice) {
    const val = choice || localStorage.getItem("plc-theme") || "light";
    document.querySelectorAll('input[name="acc-theme"]').forEach((r) => { r.checked = r.value === val; });
  }

  function applyThemeChoice(choice) {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const t = choice === "auto" ? (media.matches ? "light" : "dark") : (choice || "light");
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("plc-theme", choice); } catch (_) { /* private mode */ }
    document.querySelectorAll('input[name="theme"], input[name="acc-theme"]').forEach((r) => { r.checked = r.value === choice; });
    window.PlcW?.retheme?.();
  }

  async function loadAccount() {
    if (!S.sb) return;
    const { data: u } = await S.sb.auth.getUser();
    S.user = u?.user || null;
    if (!S.user) return;

    $("acc-email").textContent = S.user.email || "-";
    $("acc-role").textContent = window.Project?.role || window.Role?.get?.() || "-";
    syncThemeRadios(window.UserPrefs?.get?.()?.theme || localStorage.getItem("plc-theme") || "light");

    const { data, error } = await S.sb.from("user_profiles").select("*").eq("user_id", S.user.id).maybeSingle();
    const note = $("acc-profile-msg");
    if (error && /relation|does not exist|schema cache/i.test(error.message || "")) {
      note.textContent = $t("ฐานข้อมูลยังไม่ได้รัน migration 20261219100000_workflows.sql (ตาราง user_profiles)");
      return;
    }
    note.textContent = "";
    $("acc-display-name").value = data?.display_name || "";
    $("acc-notify-email").checked = data ? data.notify_email !== false : true;
    $("acc-notify-prio").value = String(data?.notify_min_priority ?? 1);
    if (data?.display_name) $("user-name").textContent = data.display_name;
    S.loaded = true;
  }

  // ---------------- save profile ----------------
  $("acc-profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!S.sb || !S.user) return;
    const display_name = $("acc-display-name").value.trim();
    const notify_email = $("acc-notify-email").checked;
    const notify_min_priority = Math.min(4, Math.max(1, Number($("acc-notify-prio").value) || 1));

    $("acc-profile-save").disabled = true;
    const { error } = await S.sb.from("user_profiles").upsert({
      user_id: S.user.id,
      display_name,
      notify_email,
      notify_min_priority,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    $("acc-profile-save").disabled = false;

    if (error) {
      $("acc-profile-msg").textContent = $t("บันทึกไม่สำเร็จ: ") + error.message;
      DS.toast($t("บันทึกโปรไฟล์ไม่สำเร็จ"), "error");
      return;
    }
    $("user-name").textContent = display_name || (S.user.email ? S.user.email.split("@")[0] : $t("บัญชี"));
    $("acc-profile-msg").textContent = $t("บันทึกข้อมูลบัญชีแล้ว");
    DS.toast($t("บันทึกข้อมูลบัญชีแล้ว"), "ok");
  });

  // ---------------- theme radios ----------------
  document.querySelectorAll('input[name="acc-theme"]').forEach((r) => {
    r.addEventListener("change", async () => {
      applyThemeChoice(r.value);
      const err = window.UserPrefs ? await window.UserPrefs.save({ theme: r.value }) : null;
      DS.toast(err ? $t("เปลี่ยนธีมในเครื่องนี้แล้ว แต่บันทึกไม่สำเร็จ: ") + err : $t("บันทึกธีมลงบัญชีแล้ว"), err ? "warn" : "ok");
    });
  });

  // ---------------- change password ----------------
  $("acc-pass-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!S.sb || !S.user) return;
    const p1 = $("acc-pass-new").value;
    const p2 = $("acc-pass-confirm").value;
    const msg = $("acc-pass-msg");
    if (p1.length < 8) { msg.textContent = $t("รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร"); return; }
    if (p1 !== p2) { msg.textContent = $t("ยืนยันรหัสผ่านไม่ตรงกัน"); return; }

    $("acc-pass-save").disabled = true;
    const { error } = await S.sb.auth.updateUser({ password: p1 });
    $("acc-pass-save").disabled = false;
    if (error) {
      msg.textContent = $t("เปลี่ยนรหัสผ่านไม่สำเร็จ: ") + error.message;
      DS.toast($t("เปลี่ยนรหัสผ่านไม่สำเร็จ"), "error");
      return;
    }
    $("acc-pass-new").value = "";
    $("acc-pass-confirm").value = "";
    msg.textContent = $t("เปลี่ยนรหัสผ่านเรียบร้อยแล้ว");
    DS.toast($t("เปลี่ยนรหัสผ่านแล้ว"), "ok");
  });

  // ---------------- sign out all devices ----------------
  $("acc-signout-all").addEventListener("click", async () => {
    if (!S.sb) return;
    const ok = await DS.confirm({
      title: $t("ออกจากระบบทุกอุปกรณ์"),
      body: $t("เซสชันที่ล็อกอินอยู่บนอุปกรณ์ทั้งหมดจะถูกยกเลิก และต้องเข้าสู่ระบบใหม่"),
      okText: $t("ออกจากระบบทั้งหมด"),
      danger: true,
    });
    if (!ok) return;
    const { error } = await S.sb.auth.signOut({ scope: "global" });
    if (error) { DS.toast($t("ออกจากระบบไม่สำเร็จ: ") + error.message, "error"); return; }
    window.dispatchEvent(new CustomEvent("plc:logout"));
    location.reload();
  });

  // ---------------- lifecycle ----------------
  const onContext = (e) => {
    S.sb = e.detail.sb;
    if (!S.loaded || window.__plcPage === "account") loadAccount();
  };
  window.addEventListener("plc:context", onContext);
  window.addEventListener("plc:empty", onContext);
  window.addEventListener("plc:tab", (e) => { if (e.detail === "account") loadAccount(); });
  window.addEventListener("plc:logout", () => { S.sb = null; S.user = null; S.loaded = false; });
})();
