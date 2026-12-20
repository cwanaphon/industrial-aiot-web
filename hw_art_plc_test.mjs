// Tests for the PLC and field-device drawings (no browser):  node web/hw_art_plc_test.mjs [--sheet <file.html>]
// Renders every PLC model and every device variant of hw_plc.js and checks the result has the shape of HwArt.part.
// --sheet writes a contact sheet (every drawing with its name) to look at in a browser; keep it out of the repo.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const FILES = ["i18n.js", "hw_art.js", "hw_catalog.js", "hw_parts.js", "hw_art_parts.js", "hw_plc.js", "hw_art_plc.js"];
function load() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  for (const f of FILES) vm.runInContext(readFileSync(join(here, f), "utf8"), ctx, { filename: f });
  return ctx.window;
}
const W = load();
const H = W.HwArt, D = W.HW_PLC;
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }

/** small XML check: balanced tags, quoted attributes, no stray < or &, no NaN/undefined in numbers */
function xmlOk(s) {
  const stack = [], ent = /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi;
  const text = (t) => { if (t.includes(">")) return "stray >"; if (t.replace(ent, "").includes("&")) return "bare &"; return null; };
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    const e0 = text(lt < 0 ? s.slice(i) : s.slice(i, lt)); if (e0) return e0 + " near " + s.slice(i, i + 60);
    if (lt < 0) break;
    let j = lt + 1, q = null;
    for (; j < s.length; j++) { const ch = s[j]; if (q) { if (ch === q) q = null; else if (ch === "<") return "< inside attribute"; } else if (ch === '"' || ch === "'") q = ch; else if (ch === ">") break; }
    if (j >= s.length) return "unclosed tag";
    const tag = s.slice(lt + 1, j);
    if (tag.startsWith("/")) { const nm = tag.slice(1).trim(); if (stack.pop() !== nm) return "mismatched </" + nm + ">"; }
    else {
      const self = tag.endsWith("/"), body = self ? tag.slice(0, -1) : tag, m = /^([A-Za-z][\w:.-]*)/.exec(body);
      if (!m) return "bad tag <" + tag.slice(0, 30);
      let rest = body.slice(m[1].length);
      const seen = new Set();
      while (rest.trim()) {
        const a = /^\s+([A-Za-z_:][\w:.-]*)="([^"]*)"/.exec(rest) || /^\s+([A-Za-z_:][\w:.-]*)='([^']*)'/.exec(rest);
        if (!a) return "bad attribute in <" + m[1] + " " + rest.slice(0, 40);
        if (seen.has(a[1])) return "duplicate attribute " + a[1] + " in <" + m[1];
        seen.add(a[1]);
        if (a[2].replace(ent, "").includes("&")) return "bare & in attribute";
        if (/NaN|undefined|Infinity/.test(a[2])) return `bad number ${a[1]}="${a[2]}"`;
        rest = rest.slice(a[0].length);
      }
      if (!self) stack.push(m[1]);
    }
    i = j + 1;
  }
  return stack.length ? "unclosed <" + stack.pop() + ">" : null;
}

/** shared checks for one drawing against the names it must expose */
function check(label, g, names) {
  assert(g && typeof g === "object", `${label}: no drawing`);
  assert(!g.error, `${label}: drawing threw and fell back: ${g.error}`);
  assert(g.w > 0 && g.h > 0, `${label}: size ${g.w}x${g.h}`);
  assert(typeof g.svg === "string" && g.svg.length > 50, `${label}: empty svg`);
  const bad = xmlOk("<g>" + g.svg + "</g>");
  assert(!bad, `${label}: svg ${bad}`);
  assert(Array.isArray(g.pins) && g.pins.length === names.length, `${label}: ${g.pins?.length} pins, data has ${names.length}`);
  const seen = new Set(), top = g.top || 0, bot = g.bot || 0, [ol, or] = g.over || [0, 0];
  g.pins.forEach((p, i) => {
    assert(p.name === names[i], `${label}: pin ${i} is "${p.name}", data "${names[i]}"`);
    assert(!seen.has(p.name), `${label}: duplicate pin ${p.name}`); seen.add(p.name);
    assert(Number.isFinite(p.x) && Number.isFinite(p.y), `${label}: pin ${p.name} at ${p.x},${p.y}`);
    assert(["T", "B", "L", "R"].includes(p.dir), `${label}: pin ${p.name} dir ${p.dir}`);
    assert(p.x >= -ol - 30 && p.x <= g.w + or + 30 && p.y >= -top - 30 && p.y <= g.h + bot + 30, `${label}: pin ${p.name} at ${p.x},${p.y} outside the drawing (${-ol},${-top})–(${g.w + or},${g.h + bot})`);
  });
  const b = H.box(g);
  assert(b[3] >= g.h + bot - 0.01 && b[1] <= -top + 0.01, `${label}: HwArt.box misses top/bot`);
}

// ---------------------------------------------------------------- PLC models
let nm = 0;
const arts = {}, fell = new Set(), plcArts = new Set(H.plcArts());
for (const m of D.models) {
  const g = H.plc(m);
  check(`plc ${m.id}`, g, m.pins.map((p) => p.key));
  if (m.strip) assert(g.top > 190 && g.bot > 190, `plc ${m.id}: strips need top/bot, got ${g.top}/${g.bot}`);
  arts[m.art] = (arts[m.art] || 0) + 1;
  if (!plcArts.has(m.art)) fell.add("plc:" + m.art);
  nm++;
}
for (const o of [{ nx: 12, ny: 8 }, { nx: 40, ny: 32, supply: "dc", out: "source", eth: true, rs485: true, ai: 4, ao: 2 }, { nx: 1, ny: 1, names: "siemens" }]) {
  const m = D.custom(o);
  check(`plc custom ${JSON.stringify(o)}`, H.plc(m), m.pins.map((p) => p.key));
}
{ // unknown art and odd pins fall back to the plain box with the same terminals
  const m = { ...D.models[0], id: "x-test", art: "no-such-art", look: "nope" };
  check("plc unknown art", H.plc(m), m.pins.map((p) => p.key));
  const m2 = { id: "odd", name: "ODD", art: "brick", size_mm: [60, 60], pins: [{ key: "A", name: "A", kind: "x", x: 10, y: 6, dir: "T" }, { key: "B", name: "B", kind: "y", x: 60, y: 30, dir: "R" }, { key: "C", name: "C", kind: "x", x: 30, y: -15, dir: "T" }] };
  check("plc odd pins", H.plc(m2), ["A", "B", "C"]);
}

// ---------------------------------------------------------------- devices
let nv = 0;
const devArts = new Set(H.deviceArts());
for (const [key, d] of Object.entries(D.devices)) {
  if (!devArts.has(d.art)) fell.add("device:" + d.art);
  for (const [vk, v] of Object.entries(d.variants)) {
    const g = H.device(key, vk);
    check(`device ${key}/${vk}`, g, v.pins.map((p) => p.n));
    const want = { T: "B", B: "T", L: "R" }[d.side];
    assert(g.pins.every((p) => p.dir === want), `device ${key}/${vk}: pins should face the PLC (${want})`);
    nv++;
  }
}
assert(H.device("pb", "no-such") === H.device("pb", D.devices.pb.def), "unknown variant uses the default");
assert(H.device("no-such-device") === null, "unknown device -> null");
{ D.devices.__t = { ...D.devices.pb, id: "__t", art: "no-such-art" }; check("device unknown art", H.device("__t", "start"), D.devices.pb.variants.start.pins.map((p) => p.n)); delete D.devices.__t; }

// ---------------------------------------------------------------- deterministic: a fresh load draws the same strings
{
  const W2 = load();
  for (const [i, m] of D.models.entries()) assert(W2.HwArt.plc(W2.HW_PLC.models[i]).svg === H.plc(m).svg, `plc ${m.id}: not deterministic`);
  for (const [key, d] of Object.entries(D.devices)) for (const vk of Object.keys(d.variants)) assert(W2.HwArt.device(key, vk).svg === H.device(key, vk).svg, `device ${key}/${vk}: not deterministic`);
}

if (fell.size) console.log("fell back to the plain box:", [...fell].join(", "));
console.log(`hw_art_plc: ${nm} models, ${nv} device variants passed (${Object.entries(arts).map(([a, k]) => `${a} ${k}`).join(", ")}; ${devArts.size} device drawings)`);

// ---------------------------------------------------------------- contact sheet
const at = process.argv.indexOf("--sheet");
if (at > 0 && process.argv[at + 1]) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fig = (g, title, sub, k = .22) => { const b = H.box(g); return `<figure><svg viewBox="${H.fit(g, 24)}" width="${Math.round((b[2] + 48) * k)}" height="${Math.round((b[3] + 48) * k)}">${g.svg}</svg><figcaption><b>${esc(title)}</b><br>${esc(sub)}</figcaption></figure>`; };
  let html = `<!doctype html><meta charset="utf-8"><title>PLC and device drawings</title><style>body{background:#fff;font:12px/1.35 ui-monospace,Consolas,monospace;color:#222;margin:16px}h2{font:600 16px system-ui;margin:24px 0 8px}main{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end}figure{margin:0;padding:6px;border:1px solid #e3e6e8;border-radius:6px}figcaption{max-width:320px;color:#555}svg text{font-family:ui-monospace,Consolas,monospace}</style><svg width="0" height="0" style="position:absolute">${H.defs()}</svg>`;
  const groups = {};
  for (const m of D.models) (groups[m.series] ??= []).push(m);
  html += `<h2>PLC (${D.models.length})</h2>`;
  for (const [sr, list] of Object.entries(groups)) html += `<h2>${esc(sr)}</h2><main>${list.map((m) => fig(H.plc(m), m.name, `${m.id} · ${m.art}${m.look ? "/" + m.look : ""} · ${m.pins.length} pins`)).join("")}</main>`;
  html += `<h2>Field devices (${nv} variants)</h2><main>`;
  for (const [key, d] of Object.entries(D.devices)) for (const [vk, v] of Object.entries(d.variants)) html += fig(H.device(key, vk), `${d.short} · ${v.label}`, `${key}/${vk} · ${d.art} · side ${d.side}`, .5);
  html += "</main>";
  writeFileSync(process.argv[at + 1], html);
  console.log("contact sheet:", process.argv[at + 1]);
}
