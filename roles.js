/* Roles (Contract v2 §5): viewer < operator < engineer < admin, read from RPC my_role(), and the one owner of the platform.
 *   await Role.load(sb)            -> role text (cached per session)
 *   Role.role / Role.th(role)      -> "engineer" / "Engineer (วิศวกร)"
 *   Role.account / Role.blocked    -> { status: owner|approved|waiting|rejected|suspended, waiting } (RPC my_account) / status when it may not go in
 *   Role.owner                     -> bool      the platform owner: accounts, platform roles, system settings, backups
 *   Role.can(action)               -> bool      actions: ack, command, tags, machine, settings, gateways, users
 *   Role.why(action)               -> "" or the Thai reason the action is not allowed (show it, never disable silently)
 *   Role.rowsError(res, action)    -> error for an update/delete that RLS turned into 0 rows (call it with .select())
 *   Role.apply(root)               -> every [data-perm="<action>"] control in root is disabled (or hidden with
 *                                     data-perm-hide) with the reason in title + a ds-blocked note when data-perm-note
 * The database (RLS + RPC checks) is the real gate; this only keeps the screen honest.
 * Older database without my_role(): falls back to is_operator() and the old rules (every user may edit tags,
 * machines and AI settings), shown as "ฐานข้อมูลรุ่นเดิม" on the users page.
 */
window.Role = (() => {
  "use strict";
  const ORDER = ["viewer", "operator", "engineer", "admin"];
  const TH = { viewer: $t("ผู้ชม (Viewer)"), operator: $t("Operator (พนักงานควบคุมเครื่อง)"), engineer: $t("Engineer (วิศวกร)"), admin: $t("Admin (ผู้ดูแลระบบ)") };
  const SHORT = { viewer: $t("ผู้ชม"), operator: "Operator", engineer: "Engineer", admin: "Admin", owner: $t("เจ้าของระบบ") };
  // minimum role per action (same table as docs/UX_Information_Architecture.md §5 and Contract v2 §5)
  const NEED = { ack: "operator", command: "operator", tags: "engineer", machine: "engineer", settings: "owner", gateways: "admin", users: "owner" };
  const LEGACY_OPEN = new Set(["tags", "machine", "settings"]);      // old RLS: any signed-in user

  const R = { role: "viewer", legacy: false, email: "", account: null, loaded: null, sb: null };
  const rank = (r) => Math.max(0, ORDER.indexOf(r));

  async function load(sb) {
    if (R.loaded && R.sb === sb) return R.loaded;
    R.sb = sb;
    R.loaded = (async () => {
      const [{ data: u }, mr, ac] = await Promise.all([sb.auth.getUser(), sb.rpc("my_role"), sb.rpc("my_account")]);
      R.account = ac.error ? null : ac.data;                     // older database: no approval, admins are the owners
      R.email = u?.user?.email || "";
      if (!mr.error && ORDER.includes(mr.data)) { R.role = mr.data; R.legacy = false; }
      else {
        const { data: op } = await sb.rpc("is_operator");
        R.role = op === true ? "operator" : "viewer";
        R.legacy = true;
        if (mr.error) console.warn("my_role() not available, using is_operator():", mr.error.message);
      }
      document.documentElement.dataset.role = R.role;
      window.dispatchEvent(new CustomEvent("plc:role", { detail: { role: R.role, legacy: R.legacy } }));
      return R.role;
    })();
    return R.loaded;
  }
  function reset() { Object.assign(R, { role: "viewer", legacy: false, email: "", account: null, loaded: null, sb: null }); delete document.documentElement.dataset.role; }
  window.addEventListener("plc:logout", reset);

  const isOwner = () => (R.account?.status ? R.account.status === "owner" : R.role === "admin" && !R.legacy);
  const atLeast = (r) => (r === "owner" ? isOwner() : rank(R.role) >= rank(r));
  const can = (action) => (R.legacy && LEGACY_OPEN.has(action)) || atLeast(NEED[action] || "admin");
  const why = (action) => (can(action) ? "" : NEED[action] === "owner" ? $t("เฉพาะเจ้าของระบบ") : $t`ต้องเป็น ${SHORT[NEED[action] || "admin"]} ขึ้นไป (บัญชีนี้: ${SHORT[R.role]})`);

  // RLS does not raise on a forbidden UPDATE/DELETE: it matches 0 rows. Ask for the rows back (.select()) and check.
  function rowsError(res, action) {
    if (res.error) return res.error;
    if (Array.isArray(res.data) && res.data.length) return null;
    return { message: why(action) || $t("ไม่มีสิทธิ์แก้ข้อมูลนี้ หรือไม่พบข้อมูล (โหลดหน้าใหม่แล้วลองอีกครั้ง)") };
  }

  function apply(root = document) {
    root.querySelectorAll("[data-perm]").forEach((el) => {
      const reason = why(el.dataset.perm);
      if (el.hasAttribute("data-perm-hide")) { el.hidden = !!reason; return; }
      if ("disabled" in el) el.disabled = !!reason;
      if (reason) { el.title = reason; el.dataset.permWhy = ""; } else if ("permWhy" in el.dataset) { el.title = ""; delete el.dataset.permWhy; }
      const note = el.dataset.permNote && document.getElementById(el.dataset.permNote);
      if (note) { note.hidden = !reason; note.textContent = reason; }
    });
  }

  return {
    load, reset, apply, can, why, atLeast, rowsError, ORDER, NEED, TH, SHORT,
    get role() { return R.role; }, get owner() { return isOwner(); }, get account() { return R.account; },
    get blocked() { const s = R.account?.status; return s && s !== "owner" && s !== "approved" ? s : ""; },
    get legacy() { return R.legacy; }, get email() { return R.email; },
    th: (r) => TH[r] || r,
  };
})();
