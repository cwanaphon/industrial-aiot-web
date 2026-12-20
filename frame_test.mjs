// Program window (frame.js), page list (shell.js), app manifest and service worker: they must agree with index.html.
//   node web/frame_test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const W = new URL("./", import.meta.url), read = (f) => readFileSync(new URL(f, W), "utf8");
const html = read("index.html"), frame = read("frame.js"), shell = read("shell.js"), io = read("iotable.js"), sw = read("sw.js");
let n = 0;
const test = (name, f) => { f(); n++; console.log("ok - " + name); };
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]), has = new Set(ids);
const pages = [...shell.matchAll(/^ {4}"([a-z/]+)":\s+\{ el: "([^"]+)",\s*nav: "([^"]+)"/gm)].map(([, key, el, nav]) => ({ key, el, nav }));
const cmds = new Set([...frame.matchAll(/^ {4}([a-z]+): \{ label:/gm)].map((m) => m[1]));
for (const t of ["light", "dark", "navy", "auto"]) cmds.add("theme-" + t);
for (const l of ["en", "th"]) cmds.add("lang-" + l);
for (const p of pages) cmds.add("go:" + p.key);

test("no id twice in index.html", () => assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []));
test("every page has its block and its entry in the project tree", () => {
  assert(pages.length >= 20, String(pages.length));
  for (const p of pages) { assert(has.has(p.el), p.el); assert(html.includes(`data-page="${p.nav}"`), p.nav); }
});
test("every entry of the tree opens a page that exists", () => {
  const keys = new Set(pages.map((p) => p.key));
  for (const [, href] of html.matchAll(/class="ds-nav-item" href="#([^"]+)"/g)) assert(keys.has(href), href);
});
test("menus and toolbar name only commands that exist, and every page is in a menu", () => {
  const menus = frame.slice(frame.indexOf("const MENUS"), frame.indexOf("const TOOLBAR")), bar = frame.match(/const TOOLBAR = (\[.*\]);/)[1];
  const used = [...menus.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((x) => /^[a-z][a-z:/-]*$/.test(x)).concat(JSON.parse(bar).filter((x) => x !== "|"));
  for (const id of used) assert(cmds.has(id), `unknown command ${id}`);
  const tabs = ["machine/io", "io", "project"];                  // reached by the tabs of another page
  for (const p of pages) if (!tabs.includes(p.key)) assert(used.includes("go:" + p.key), `page ${p.key} is in no menu`);
  for (const [, id] of html.matchAll(/data-fr="([^"]+)"/g)) assert(cmds.has(id), id);
});
test("every element the new scripts use is in index.html", () => {
  for (const [name, src] of [["frame.js", frame], ["iotable.js", io], ["shell.js", shell]])
    for (const [, id] of src.matchAll(/(?:\$|press|section|blocked)\("([a-z][\w-]*)"/g)) assert(has.has(id), `${name}: #${id}`);
});
test("the frame never writes to the database or to a machine", () => {
  for (const [name, src] of [["frame.js", frame], ["iotable.js", io]]) assert(!/\.(insert|update|upsert|delete|rpc)\(/.test(src.replace(/caches?\.delete|Map\(\)\.delete/g, "")), name);
});
test("menu commands do not use the attribute of the machine's start / stop buttons", () => {
  assert(!/data-cmd=|dataset\.cmd/.test(frame.replace(/^\/\*[\s\S]*?\*\//, "")));
  assert.deepEqual([...html.matchAll(/data-cmd="([^"]+)"/g)].map((m) => m[1]).sort(), ["reset", "start", "stop"]);
});
test("manifest: required fields, files exist, picture sizes are true", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  for (const k of ["name", "short_name", "start_url", "scope", "display", "icons"]) assert(m[k], k);
  for (const i of m.icons) {
    assert(existsSync(new URL(i.src, W)), i.src);
    if (i.type === "image/png") { const b = readFileSync(new URL(i.src, W)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src); }
  }
  for (const s of [m.start_url, ...m.shortcuts.map((x) => x.url)]) { const [file, key] = s.split("#"); assert(existsSync(new URL(file, W)), s); if (key) assert(pages.some((p) => p.key === key), s); }
  assert(html.includes('rel="manifest" href="manifest.webmanifest"'));
});
test("service worker keeps the offline page only", () => {
  assert(existsSync(new URL("offline.html", W)));
  assert(/request\.mode !== "navigate"/.test(sw) && !/\.put\(|addAll/.test(sw));
});
console.log(`frame: ${n} passed`);
