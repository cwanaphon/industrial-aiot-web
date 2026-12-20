// Tests for the two languages (no browser):  node web/i18n_test.mjs
// Every Thai text that the pages show must have an English one, with the same values in it.
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
const W = new URL("./", import.meta.url), read = (f) => readFileSync(new URL(f, W), "utf8"), TH = /[\u0e00-\u0e3a\u0e40-\u0e7f]/;
let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log("ok -", name); };
const none = (list, what) => { if (list.length) throw new Error(`FAIL: ${what} (${list.length})\n  ${list.slice(0, 20).join("\n  ")}`); };
const load = (files, lang) => {
  const store = { getItem: () => lang }, ctx = { console, URL };
  if (lang) Object.assign(ctx, { localStorage: store, document: { documentElement: {}, addEventListener() {} } });
  vm.createContext(ctx); ctx.window = ctx;
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return ctx;
};
/** the texts after $t in a source: $t("…"), $t('…') and $t`…` (values as marks), also inside the values of a template */
function texts(src) {
  const out = []; let i = 0;
  const string = (q) => { let s = ""; for (i++; src[i] !== q; i++) s += src[i] === "\\" ? src[i] + src[++i] : src[i]; i++; return new Function("return " + q + s + q)(); };
  const template = (tag) => {
    let raw = "", n = 0;
    for (i++; src[i] !== "`";) {
      if (src[i] === "\\") { raw += src[i + 1] === "n" ? "\n" : src[i + 1]; i += 2; } else if (src[i] === "$" && src[i + 1] === "{") { i += 2; raw += `\u0001${n++}\u0002`; code(true); } else raw += src[i++];
    }
    i++; if (tag) out.push(raw);
  };
  const code = (inner) => {
    for (let deep = 0; i < src.length;) {
      const c = src[i];
      if (src.startsWith("//", i)) { const e = src.indexOf("\n", i); i = e < 0 ? src.length : e; } else if (src.startsWith("/*", i)) i = src.indexOf("*/", i) + 2;
      else if (c === "/" && /[(,=:[!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 12), i))) { for (let set = false, k = i + 1; ; k++) { if (src[k] === "\\") k++; else if (src[k] === "[") set = true; else if (src[k] === "]") set = false; else if (src[k] === "/" && !set) { i = k + 1; break; } } }
      else if (src.startsWith('$t("', i) || src.startsWith("$t('", i)) { i += 3; out.push(string(src[i])); } else if (src.startsWith("$t`", i)) { i += 2; template(true); }
      else if (c === '"' || c === "'") string(c); else if (c === "`") template(false);
      else { if (c === "{") deep++; if (c === "}") { if (inner && !deep) { i++; return; } deep--; } i++; }
    }
  };
  code(false); return out;
}
const base = load(["i18n.js", "i18n_en.js"]), I = base.I18n, has = (k, data) => I.has(k) || (data && I.has(((n) => k.replace(/\d+(?:\.\d+)?/g, () => `{${n++}}`))(0)));
const lacking = (f) => [...I.keys(f)].filter(([k, d]) => !has(k, d)).map(([k]) => k);

t("every text in the programs has English", () => {
  const bad = [];
  for (const f of readdirSync(W).filter((f) => /\.js$/.test(f) && !/^i18n|^sw\.js/.test(f))) for (const k of lacking(({ whole }) => texts(read(f)).forEach((x) => TH.test(x) && whole(x)))) bad.push(`${f}: ${k}`);
  none(bad, "texts without English");
});
t("every text in the pages has English", () => {
  for (const f of ["index.html", "home.html"]) none(lacking(({ whole }) => whole(read(f).replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<!--[\s\S]*?-->/g, ""))), f);
});
t("every text in the hardware catalogues has English", () => {
  const c = load(["i18n.js", "i18n_en.js", "hw_catalog.js", "hw_parts.js", "hw_boards.js", "hw_plc.js"]);
  none([...c.I18n.keys(({ data }) => data([c.HW_CATALOG, c.HW_BOARDS, c.HW_PLC]))].filter(([k, d]) => !has(k, d)).map(([k]) => k), "catalogue texts");
});
t("the example project has English", () => {
  const c = load(["i18n.js", "i18n_en.js"]), src = read("example.js"), at = src.indexOf("const DRAW"), end = src.indexOf("window.I18n?.data(");
  const list = vm.runInContext(`(() => { ${src.slice(at, end)} return [DRAW, NAMES]; })()`, c);
  none([...c.I18n.keys(({ data }) => data(list))].filter(([k, d]) => !has(k, d)).map(([k]) => k), "example texts");
});
t("values are the same in both languages and no Thai is left in the English", () => {
  const nums = (s) => (s.match(/\{\d+\}/g) || []).sort().join(), bad = [];
  base.I18n.add = (l) => { for (const k in l) if (nums(k) !== nums(l[k]) || (TH.test(l[k]) && k !== "ไทย")) bad.push(k + " => " + l[k]); };
  base.I18n.server = (l) => { for (const [k, e] of l) if (nums(k) !== nums(e) || TH.test(e)) bad.push(k + " => " + e); };
  vm.runInContext(read("i18n_en.js"), base); none(bad, "pairs");
});
t("English page: texts, values, markup, catalogues and cloud messages", () => {
  const c = load(["i18n.js", "i18n_en.js"], "en"), is = (a, b) => { if (a !== b) throw new Error(`FAIL: ${a} != ${b}`); };
  is(c.$t("บันทึก"), "Save"); is(vm.runInContext("$t`เพิ่ม ${'<b>'}`", c), "Add <b>"); is(vm.runInContext("$t`<td title=\"ลบ\">บันทึก</td>`", c), '<td title="Delete">Save</td>');
  is(c.I18n.data({ a: "รีเลย์ 4 ช่อง", pins: [{ name: "น้ำตาล" }] }).a, "Relay, 4 channels"); is(c.I18n.say("ค่า 12 อยู่นอกช่วงที่อนุญาต (0 – 10)"), "Value 12 is outside the allowed range (0 – 10)"); is(c.I18n.say("free text"), "free text");
});
t("Thai page: the texts stay as written", () => { const c = load(["i18n.js", "i18n_en.js"], "th"); if (c.$t("บันทึก") !== "บันทึก" || c.I18n.say("กรุณาเข้าสู่ระบบ") !== "กรุณาเข้าสู่ระบบ") throw new Error("FAIL"); });
console.log(`${passed} passed`);
