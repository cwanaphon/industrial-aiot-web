/* Two languages: the page starts in English, Thai is chosen in the settings (kept in this browser, localStorage "plc.lang").
 * The sources are written in Thai; every Thai text goes through $t and i18n_en.js holds the English:
 *   $t("บันทึก")                         text
 *   $t`ลบ ${name} แล้ว`                  text with values; the dictionary key is "ลบ {0} แล้ว"
 *   $t`<td title="ลบ">${x} ชิ้น</td>`     markup: each text and each attribute is a key of its own ("ลบ", "{0} ชิ้น")
 *   I18n.data(object)                    the hardware catalogues: their texts are replaced, names of pins stay (saved designs use them)
 *   I18n.pin(name)                       the name of a pin or wire for the screen only
 *   I18n.locale                          for toLocaleString
 *   I18n.say(text)                       a message of the database or an Edge Function (they answer in Thai), list in I18n.server([[thai, english]])
 * A text that the dictionary lacks stays Thai; i18n_test.mjs fails then. Changing the language loads the page again.
 */
(() => {
  "use strict";
  const TH = /[\u0e00-\u0e7f]/, KEY = "plc.lang", LANGS = ["en", "th"], page = typeof document !== "undefined" && !!document.documentElement;
  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const lang = page ? (LANGS.includes(read()) ? read() : "en") : "th";          // without a page (unit tests) the texts stay as written
  const dict = new Map(), missing = new Set(), memo = new Map(), compiled = new WeakMap();
  let collect = null;
  const MARK = /\u0001(\d+)\u0002/g;

  /** one text: spaces around it stay, line breaks inside become a space, values become {0} {1} … in their order */
  function part(v) {
    if (!TH.test(v)) return v;
    const [, lead, core, tail] = v.match(/^(\s*)([\s\S]*?)(\s*)$/), args = [];
    const html = /&(amp|lt|gt);/.test(core);
    let key = core.replace(/\s+/g, " ").replace(MARK, (m) => `{${args.push(m) - 1}}`);
    if (html) key = key.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    if (collect) { collect(key); return v; }
    let en = dict.get(key);
    if (en === undefined) { missing.add(key); return v; }
    if (html) en = en.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return lead + en.replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) + tail;
  }
  /** markup or plain text */
  function whole(raw) {
    if (!/<[a-z/!]/i.test(raw)) return part(raw);
    return raw.replace(/<[^<>]*>|[^<>]+/g, (m) => (m[0] === "<" ? m.replace(/="([^"]*)"/g, (_, v) => `="${part(v)}"`) : part(m)));
  }
  function text(s) {
    if (typeof s !== "string" || lang === "th" || !TH.test(s)) return s;
    if (!memo.has(s)) memo.set(s, whole(s));
    return memo.get(s);
  }
  function $t(s, ...args) {
    if (typeof s === "string") return text(s);
    if (lang === "th") return String.raw({ raw: s }, ...args);
    let c = compiled.get(s);
    if (!c) compiled.set(s, c = whole(s.reduce((a, x, i) => `${a}\u0001${i - 1}\u0002${x}`)).split(MARK));        // [text, number, text, number, … text]
    let out = c[0];
    for (let i = 1; i < c.length; i += 2) out += args[c[i]] + c[i + 1];
    return out;
  }

  // ---------------- catalogues ----------------
  const IDS = new Set(["n", "from", "to", "pin", "k", "key"]);
  /** a text with numbers in it may stand in the dictionary once, with {0} for the number */
  function entry(s) {
    const core = s.trim().replace(/\s+/g, " ");
    if (collect) { collect(core, true); return s; }
    if (dict.has(core)) return dict.get(core);
    const nums = [], k = core.replace(/\d+(?:\.\d+)?/g, (m) => `{${nums.push(m) - 1}}`);
    if (dict.has(k)) return dict.get(k).replace(/\{(\d+)\}/g, (m, i) => nums[i] ?? m);
    missing.add(core);
    return s;
  }
  function data(root) {
    if (lang === "th" && !collect) return root;
    const seen = new Set();
    const walk = (o, inPins) => {
      if (!o || typeof o !== "object" || seen.has(o)) return;
      seen.add(o);
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (typeof v === "string") { if (TH.test(v) && !IDS.has(k) && !(inPins && k === "name")) { const e = entry(v); if (e !== v) o[k] = e; } }
        else walk(v, k === "pins" || (inPins && Array.isArray(o)));
      }
    };
    walk(root, false);
    return root;
  }
  const pin = (n) => (lang === "th" || typeof n !== "string" || !TH.test(n) ? n : entry(n));

  // ---------------- the texts written in the page itself ----------------
  const ATTRS = ["title", "aria-label", "placeholder", "alt", "content"];
  function dom(root) {
    if (lang === "th") return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (/^(SCRIPT|STYLE)$/.test(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    for (let n = w.currentNode; n; n = w.nextNode()) {
      if (n.nodeType === 3) { if (TH.test(n.data)) n.data = part(n.data); continue; }
      for (const a of ATTRS) { const v = n.getAttribute?.(a); if (v && TH.test(v)) n.setAttribute(a, part(v)); }
    }
  }
  // ---------------- messages of the cloud ----------------
  const cloud = [];
  const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** {0} {1} … in the Thai text stand for any value */
  function server(list) { for (const [k, en] of list) cloud.push([new RegExp("^" + quote(k).replace(/\\\{\d+\\\}/g, "([\\s\\S]*?)") + "$"), en]); }
  function say(s) {
    if (lang === "th" || typeof s !== "string" || !TH.test(s)) return s;
    for (const [re, en] of cloud) { const m = s.trim().match(re); if (m) return en.replace(/\{(\d+)\}/g, (x, i) => say(m[+i + 1])); }
    return dict.get(s.trim()) ?? s;
  }
  /** fetch for the cloud client: error texts in the language of the page */
  async function speak(url, opt) {
    const r = await fetch(url, opt), fn = String(url?.url || url).includes("/functions/v1/");
    if (lang === "th" || (r.ok && !fn) || !/json/.test(r.headers.get("content-type") || "")) return r;
    const body = await r.text();
    let out = body;
    try { const j = JSON.parse(body); for (const k of ["message", "error", "hint", "details"]) if (typeof j?.[k] === "string") j[k] = say(j[k]); out = JSON.stringify(j); } catch { /* not JSON */ }
    return new Response(out, { status: r.status, statusText: r.statusText, headers: r.headers });
  }
  function set(l) {
    if (!LANGS.includes(l) || l === lang) return;
    try { localStorage.setItem(KEY, l); } catch { return; }
    location.reload();
  }

  const I18n = { lang, locale: lang === "th" ? "th-TH" : "en-GB", LANGS: { en: "English", th: "ไทย" }, t: $t, data, pin, dom, set, missing, server, say, speak,
    add(list) { for (const k in list) dict.set(k, list[k]); },
    get size() { return dict.size; }, has: (k) => dict.has(k),
    /** for the tools: every key that f() asks for */
    keys(f) { const out = new Map(); collect = (k, d) => out.set(k, d || out.get(k) || false); try { f({ whole, part, data }); } finally { collect = null; } return out; } };
  const w = typeof window !== "undefined" ? window : globalThis;
  w.I18n = globalThis.I18n = I18n; w.$t = globalThis.$t = $t;
  if (page) document.documentElement.lang = lang;
  if (page) {                                        // buttons data-lang="en" | "th" anywhere on a page
    const mark = () => { for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang)); };
    document.addEventListener("DOMContentLoaded", mark);
    document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-lang]"); if (b) set(b.dataset.lang); });
  }
})();
