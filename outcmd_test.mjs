// Run:  node web/outcmd_test.mjs
// Presses of outputs (outcmd.js): shown at once, never overtaking each other, confirmed only by the board's own report.
import { readFileSync } from "node:fs";
let passed = 0, now = 1e6; const assert = (c, m) => { if (!c) throw new Error("FAIL: " + m); };
const t = async (name, fn) => { const o = load(); await fn(o); passed++; console.log("ok -", name); };
function load() {
  const on = {}, timers = [], add = (n, f) => (on[n] ??= []).push(f);
  const w = { addEventListener: add, dispatchEvent: (e) => (on[e.type] || []).forEach((f) => f(e)) };
  const CE = class { constructor(type, o) { this.type = type; this.detail = o.detail; } };
  new Function("window", "document", "CustomEvent", "setTimeout", "Date", readFileSync(new URL("./outcmd.js", import.meta.url), "utf8"))(w, { addEventListener: add }, CE, (f, ms) => timers.push([f, ms]), { now: () => now });
  return { C: w.OutCmd, fire: (n, e) => (on[n] || []).forEach((f) => f(e)), timers };
}
/** a cloud whose answers are given by hand */
const cloud = () => { const sent = [], open = []; return { sent, rpc: (f, a) => { sent.push(a.p_on); return new Promise((ok) => open.push(ok)); }, answer: async (error = null) => { open.shift()({ error }); await new Promise((r) => setImmediate(r)); } }; };

await t("a press shows before the cloud answered; the lamp waits for the board", async ({ C }) => {
  const c = cloud(), done = C.press(c, "d", "led", true);
  let v = C.view("d", "led", false, false);
  assert(v.pressed && v.wait && !v.on && !v.late, JSON.stringify(v));
  await c.answer(); assert(await done === null, "no error");
  v = C.view("d", "led", false, true); assert(v.pressed && v.wait && !v.on, "still waiting");
  v = C.view("d", "led", true, true); assert(v.on && v.pressed && !v.wait && !C.waiting("d"), "reported");
});
await t("pressed again and again: one command; changed the mind: the last wish goes last", async ({ C }) => {
  const c = cloud(), a = C.press(c, "d", "led", true);
  await C.press(c, "d", "led", true); await C.press(c, "d", "led", true); assert(c.sent.length === 1, "sent " + c.sent);
  await C.press(c, "d", "led", false); await C.press(c, "d", "led", true); await C.press(c, "d", "led", false);
  assert(c.sent.length === 1 && C.view("d", "led", false, false).pressed === false, "waits for the first");
  await c.answer(); assert(c.sent.join() === "true,false", c.sent.join());
  await c.answer(); await a;
  assert(!C.view("d", "led", false, false).wait, "off as reported");
});
await t("an old report that happens to match does not end a press that is still being sent", async ({ C }) => {
  const c = cloud(); C.press(c, "d", "led", true); C.press(c, "d", "led", false);
  assert(C.view("d", "led", false, false).wait, "the ON may still reach the board");
});
await t("refused by the cloud: back to what the board reported", async ({ C }) => {
  const c = cloud(), a = C.press(c, "d", "led", true); await c.answer({ message: "no" });
  assert((await a).message === "no" && !C.view("d", "led", false, false).pressed && !C.waiting(), "gone");
  const b = C.press({ rpc: async () => { throw new Error("offline"); } }, "d", "led", true); assert((await b).message === "offline", "no network");
});
await t("the board does not answer: said after 8 s, the reported state counts after 30 s", async ({ C }) => {
  const c = cloud(); C.press(c, "d", "led", true); await c.answer(); now += 8100;
  assert(C.view("d", "led", false, true).late, "late"); C.press(c, "d", "led", true); assert(c.sent.length === 2, "may be pressed again"); await c.answer();
  now += 30100; assert(!C.waiting() && !C.view("d", "led", false, true).pressed, "over");
});
await t("someone else switched: waiting without a press here", async ({ C }) => { const v = C.view("d", "led", false, true); assert(v.wait && !v.pressed, JSON.stringify(v)); });
await t("no redraw under a pressed pointer", async (o) => {
  const button = { closest: () => button }, host = { contains: (x) => x === button }; let n = 0;
  o.fire("pointerdown", { target: button }); o.C.guard(host, () => n++); assert(n === 0, "held");
  o.fire("pointerup"); o.timers.forEach(([f]) => f()); assert(n === 1, "drawn after"); o.C.guard(host, () => n++); assert(n === 2, "at once");
});
console.log(`outcmd: ${passed} passed`);
