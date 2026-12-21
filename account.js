/* Platform v3, Phase 5: บัญชีของฉัน (#account)
 *   - Profile (name, position, department, picture) and personal notification preferences (public.user_profiles)
 *     window.Profile = { load(sb), edit(), people(sb), person(email, profile), name }; any button with data-profile opens the dialog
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
    await load();
    if (!S.user) return;
    $("acc-role").textContent = window.Project?.role || window.Role?.get?.() || "-";
    syncThemeRadios(window.UserPrefs?.get?.()?.theme || localStorage.getItem("plc-theme") || "light");

    const data = S.profile;
    $("acc-profile-msg").textContent = "";
    $("acc-notify-email").checked = data ? data.notify_email !== false : true;
    $("acc-notify-prio").value = String(data?.notify_min_priority ?? 1);
    S.loaded = true;
  }

  // ---------------- profile: name, position, department, picture ----------------
  const { esc } = DS;
  const initials = (name) => { const w = String(name || "?").trim().split(/[\s._-]+/).filter(Boolean); return ((w[0] || "?")[0] + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase(); };
  /** picture of a person, or the first letters of the name */
  const face = (p, cls = "") => `<span class="face ${cls}" aria-hidden="true">${p?.avatar ? `<img src="${esc(p.avatar)}" alt="">` : esc(initials(p?.display_name || p?.email))}</span>`;
  const me = () => ({ email: S.user?.email || "", ...(S.profile || {}) });
  const nameOf = (p) => p.display_name || (p.email ? p.email.split("@")[0] : $t("บัญชี"));
  function paintMe() {
    if (!S.user) return;
    const p = me(), what = [p.job_title, p.department].filter(Boolean).join(" · ");
    $("user-name").textContent = nameOf(p);
    $("user-face").innerHTML = face(p, "sm");
    $("acc-card").innerHTML = $t`${face(p, "lg")}<div><b>${esc(nameOf(p))}</b>${what ? `<span>${esc(what)}</span>` : ""}<span class="mono" id="acc-email">${esc(p.email)}</span></div><button class="ds-btn sm" type="button" data-profile>${p.display_name ? $t("แก้ไขโปรไฟล์") : $t("สร้างโปรไฟล์")}</button>`;
    const meBtn = $("hb-me"), meLabel = p.display_name || $t("สร้างโปรไฟล์");
    meBtn.innerHTML = `${face(p, "sm")}<span>${esc(meLabel)}</span>`;
    meBtn.setAttribute("aria-label", p.display_name ? `${p.display_name} — ${$t("โปรไฟล์ของฉัน")}` : meLabel);
  }
  /** reads the own profile; the start page calls it before any project is open */
  async function load(sb) {
    if (sb) S.sb = sb;
    if (!S.sb) return;
    const { data: u } = await S.sb.auth.getUser();
    S.user = u?.user || null;
    if (!S.user) return;
    const { data } = await S.sb.from("user_profiles").select("*").eq("user_id", S.user.id).maybeSingle();
    S.profile = data || null;
    paintMe();
  }
  function edit() {
    if (!S.user) return;
    const p = me();
    let avatar = p.avatar || null;
    const d = Hub.dialog($t`<form><h2>โปรไฟล์ของฉัน</h2><div class="ds-dialog-body pf-form">
      <div class="pf-pic"><button type="button" data-pick aria-label="เลือกภาพ"></button><div><button class="ds-btn sm" type="button" data-pick>เลือกภาพ</button><button class="ds-btn sm ghost" type="button" data-none>เอาภาพออก</button></div></div>
      <label class="ds-field">ชื่อที่แสดง <input class="ds-input" name="display_name" maxlength="60" required autocomplete="name"></label>
      <label class="ds-field">ตำแหน่ง <input class="ds-input" name="job_title" maxlength="60" autocomplete="organization-title"></label>
      <label class="ds-field">แผนก <input class="ds-input" name="department" maxlength="60" autocomplete="off"></label>
      <label class="ds-field">อีเมล <input class="ds-input" value="${esc(p.email)}" readonly tabindex="-1"></label>
      <p class="msg" role="alert"></p></div>
      <div class="ds-dialog-foot"><button class="ds-btn" type="button" data-cancel>ยกเลิก</button><button class="ds-btn primary" type="submit">บันทึก</button></div></form>`, "pf-dialog");
    const form = d.querySelector("form"), f = form.elements, pic = d.querySelector(".pf-pic > button"), FIELDS = ["display_name", "job_title", "department"];
    for (const k of FIELDS) f[k].value = p[k] || "";
    const draw = () => { pic.innerHTML = face({ ...p, display_name: f.display_name.value, avatar }, "xl"); d.querySelector("[data-none]").hidden = !avatar; };
    f.display_name.addEventListener("input", draw);
    const take = async (file) => { const x = file && await Hub.shrink(file, { square: 192, max: 60000 }); if (x) { avatar = x; draw(); } };
    form.addEventListener("click", async (e) => {
      if (e.target.closest("[data-pick]")) take(await Hub.pickFile());
      else if (e.target.closest("[data-none]")) { avatar = null; draw(); }
    });
    form.addEventListener("dragover", (e) => e.preventDefault());
    form.addEventListener("drop", (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const row = { user_id: S.user.id, avatar, updated_at: new Date().toISOString() }, go = d.querySelector("[type=submit]"), msg = d.querySelector(".msg");
      for (const k of FIELDS) row[k] = f[k].value.trim();
      if (!row.display_name) { msg.textContent = $t("ใส่ชื่อก่อน"); return; }
      go.disabled = true;
      const { error } = await S.sb.from("user_profiles").upsert(row, { onConflict: "user_id" });
      go.disabled = false;
      if (error) { msg.textContent = $t("บันทึกไม่สำเร็จ: ") + error.message; return; }
      S.profile = { ...(S.profile || {}), ...row };
      paintMe();
      d.close();
      DS.toast($t("บันทึกโปรไฟล์แล้ว"), "ok");
      window.dispatchEvent(new Event("plc:profile"));
    });
    draw();
    f.display_name.focus();
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-profile]")) { $("user-pop").hidden = true; edit(); } });
  /** profiles of the people of my projects: Map by user_id; empty on an older database */
  async function people(sb) { const { data } = await sb.rpc("people_profiles"); return new Map((Array.isArray(data) ? data : []).map((p) => [p.user_id, p])); }
  /** a person in a table: picture, name and position, e-mail */
  const person = (email, p) => `<span class="person">${face({ email, ...p }, "sm")}<span>${p?.display_name ? `<b>${esc(p.display_name)}</b>` : ""}<span>${esc(email)}</span>${p?.job_title || p?.department ? `<span>${esc([p.job_title, p.department].filter(Boolean).join(" · "))}</span>` : ""}</span></span>`;
  window.Profile = { load, edit, people, person, get name() { return S.profile?.display_name || ""; } };

  // ---------------- my notifications ----------------
  $("acc-profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!S.sb || !S.user) return;
    const notify_email = $("acc-notify-email").checked;
    const notify_min_priority = Math.min(4, Math.max(1, Number($("acc-notify-prio").value) || 1));

    $("acc-profile-save").disabled = true;
    const { error } = await S.sb.from("user_profiles").upsert({
      user_id: S.user.id,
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
    S.profile = { ...(S.profile || {}), notify_email, notify_min_priority };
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
  window.addEventListener("plc:logout", () => { S.sb = null; S.user = null; S.profile = null; S.loaded = false; $("hb-me").innerHTML = $("user-face").innerHTML = $("acc-card").innerHTML = ""; });
})();
