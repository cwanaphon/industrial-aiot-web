/* Roles (Contract v2 §5): viewer < operator < engineer < admin, read from RPC my_role().
 *   await Role.load(sb)            -> role text (cached per session)
 *   Role.role / Role.th(role)      -> "engineer" / "Engineer (วิศวกร)"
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
  const SHORT = { viewer: $t("ผู้ชม"), operator: "Operator", engineer: "Engineer", admin: "Admin" };
  // minimum role per action (same table as docs/UX_Information_Architecture.md §5 and Contract v2 §5)
  const NEED = { ack: "operator", command: "operator", tags: "engineer", machine: "engineer", settings: "admin", gateways: "admin", users: "admin" };
  const LEGACY_OPEN = new Set(["tags", "machine", "settings"]);      // old RLS: any signed-in user

  const R = { role: "viewer", legacy: false, email: "", loaded: null, sb: null };
  const rank = (r) => Math.max(0, ORDER.indexOf(r));

  async function load(sb) {
    if (R.loaded && R.sb === sb) return R.loaded;
    R.sb = sb;
    R.loaded = (async () => {
      const [{ data: u }, mr] = await Promise.all([sb.auth.getUser(), sb.rpc("my_role")]);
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
  function reset() { Object.assign(R, { role: "viewer", legacy: false, email: "", loaded: null, sb: null }); delete document.documentElement.dataset.role; }
  window.addEventListener("plc:logout", reset);

  const atLeast = (r) => rank(R.role) >= rank(r);
  const can = (action) => (R.legacy && LEGACY_OPEN.has(action)) || atLeast(NEED[action] || "admin");
  const why = (action) => (can(action) ? "" : $t`ต้องเป็น ${SHORT[NEED[action] || "admin"]} ขึ้นไป (บัญชีนี้: ${SHORT[R.role]})`);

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
      if (reason) el.title = reason; else if (el.title.startsWith($t("ต้องเป็น "))) el.title = "";
      const note = el.dataset.permNote && document.getElementById(el.dataset.permNote);
      if (note) { note.hidden = !reason; note.textContent = reason ? $t`อ่านอย่างเดียว: ${reason}` : ""; }
    });
  }

  return {
    load, apply, can, why, atLeast, rowsError, ORDER, NEED, TH, SHORT,
    get role() { return R.role; }, get legacy() { return R.legacy; }, get email() { return R.email; },
    th: (r) => TH[r] || r,
  };
})();
