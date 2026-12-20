/* Outputs switched from the web (ESP32 parts of mode "remote"): one place that sends and remembers a press, for the overview,
 * the dashboards and the test run of the diagram. Every command still goes through the RPC set_node_output (AGENTS.md rule 1b).
 *  - a press shows at once as "sending": the button moves, the lamp waits. The lamp itself only ever shows what the board reported.
 *  - one command per output is on its way; presses meanwhile are kept as the last wish, so they cannot overtake each other.
 *  - after LATE_MS without the board's answer the page says so; after DROP_MS the last reported state counts again.
 *   OutCmd.press(sb, device, key, on) -> Promise<error|null>   OutCmd.view(device, key, reported, wished) -> {on, pressed, wait, late}
 *   OutCmd.waiting(device?) -> is an answer still missing?      OutCmd.guard(host, draw) -> draws, but never under a pressed pointer
 * Event "plc:out" (detail: device): something about a press changed, draw again.
 */
(() => {
  "use strict";
  const LATE_MS = 8000, DROP_MS = 30000;
  const P = new Map();   // "device/key" -> { on, at, sent (what is on its way or was sent), busy, told }
  const id = (dev, key) => dev + "/" + key;
  const tell = (dev) => window.dispatchEvent(new CustomEvent("plc:out", { detail: dev }));
  const isOn = (v) => v === true || v === 1;

  async function press(sb, dev, key, on) {
    const k = id(dev, key), old = P.get(k);
    if (old && old.on === on && Date.now() - old.at < LATE_MS) return null;        // pressed again while waiting: already on its way
    const p = old?.busy ? old : { busy: false };
    Object.assign(p, { on, at: Date.now(), told: false });
    P.set(k, p);
    tell(dev);
    if (p.busy) return null;                                                          // the loop below sends the last wish next
    p.busy = true;
    let error = null;
    try {
      do {
        p.sent = p.on;
        error = (await sb.rpc("set_node_output", { p_device_id: dev, p_key: key, p_on: p.sent })).error || null;
      } while (!error && p.on !== p.sent);
    } catch (e) { error = e; }
    p.busy = false;
    if (error) P.delete(k); else setTimeout(() => { if (P.get(k) === p) tell(dev); }, LATE_MS + 50);
    tell(dev);
    return error;
  }

  /** what a switch shows: reported = value of the last record, wished = gateways.node_out of the last load */
  function view(dev, key, reported, wished) {
    const k = id(dev, key), p = P.get(k), known = reported !== undefined && reported !== null, on = isOn(reported);
    if (!p) return { known, on, pressed: known ? on : !!wished, wait: known && wished !== undefined && on !== !!wished, late: false };
    const age = Date.now() - p.at;
    if ((known && on === p.on && !p.busy) || age > DROP_MS) { P.delete(k); return { known, on, pressed: known ? on : p.on, wait: false, late: false }; }
    return { known, on, pressed: p.on, wait: true, late: age > LATE_MS };
  }
  const waiting = (dev) => [...P].some(([k, p]) => (!dev || k.startsWith(dev + "/")) && Date.now() - p.at < DROP_MS);

  // A redraw between pointer down and up would replace the button and lose the press: it waits until the pointer is up.
  let down = null;
  const later = new Map();   // host -> draw
  const up = () => { down = null; setTimeout(() => { const l = [...later.values()]; later.clear(); l.forEach((f) => f()); }, 0); };
  document.addEventListener("pointerdown", (e) => { down = e.target.closest?.("button") ? e.target : null; }, true);
  for (const t of ["pointerup", "pointercancel", "blur"]) window.addEventListener(t, up, true);
  const guard = (host, draw) => { if (down && host.contains(down)) later.set(host, draw); else draw(); };

  window.OutCmd = { press, view, waiting, guard, LATE_MS };
})();
