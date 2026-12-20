/* Files of the export window, made in the browser without a library: CSV, JSON and Excel (.xlsx).
 * table = { head: [text], keys: [text], rows: [[Date | number | boolean | text | null]] }
 */
window.ExportFile = (() => {
  "use strict";
  const text = (v) => (v === null || v === undefined ? "" : String(v));
  /** a text that a spreadsheet would run as a formula is kept as text */
  const safe = (s) => (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(?:[.,]\d+)?$/.test(s) ? "'" + s : s);
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  /** how = local | iso | unix */
  const timeOf = (d, how) => (how === "unix" ? Math.floor(d.getTime() / 1000) : how === "iso" ? d.toISOString() : local(d));

  function toCsv(table, { sep = ",", dec = ".", time = "local" } = {}) {
    const cell = (v) => {
      let s;
      if (v instanceof Date) s = text(timeOf(v, time));
      else if (typeof v === "number") s = Number.isFinite(v) ? (dec === "," ? String(v).replace(".", ",") : String(v)) : "";
      else s = safe(text(v));
      return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return "\ufeff" + [table.head, ...table.rows].map((r) => r.map(cell).join(sep)).join("\r\n");
  }
  const toJson = (table, { time = "local" } = {}) => JSON.stringify(table.rows.map((r) => Object.fromEntries(r.map((v, i) => [table.keys[i], v instanceof Date ? timeOf(v, time) : v ?? null]))), null, 1);

  // an .xlsx file is a ZIP of XML parts; they are stored without compression
  let crcTable;
  function crc32(u8) {
    crcTable ||= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    const enc = new TextEncoder(), out = [], dir = [];
    let at = 0;
    for (const [name, body] of files) {
      const n = enc.encode(name), data = enc.encode(body), crc = crc32(data);
      const head = (central) => {
        const b = new DataView(new ArrayBuffer(central ? 46 : 30));
        let p = 0;
        const u16 = (...vs) => vs.forEach((v) => { b.setUint16(p, v, true); p += 2; }), u32 = (...vs) => vs.forEach((v) => { b.setUint32(p, v, true); p += 4; });
        u32(central ? 0x02014b50 : 0x04034b50);
        if (central) u16(20);
        u16(20, 0x800, 0, 0, 0x21);                        // version, UTF-8 names, stored, time, date 1980-01-01
        u32(crc, data.length, data.length);
        u16(n.length, 0);
        if (central) { u16(0, 0, 0); u32(0, at); }
        return new Uint8Array(b.buffer);
      };
      dir.push(head(true), n);
      out.push(head(false), n, data);
      at += 30 + n.length + data.length;
    }
    const size = dir.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, at, true);
    return new Blob([...out, ...dir, new Uint8Array(end.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const colName = (i) => { let s = ""; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const xml = (s) => text(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  function sheet(rows, header, time) {
    const cell = (v, r, c) => {
      const ref = colName(c) + (r + 1), st = header && r === 0 ? ' s="2"' : "";
      if (v === null || v === undefined || v === "") return "";
      if (v instanceof Date && time === "local") return `<c r="${ref}" s="1"><v>${(v.getTime() - v.getTimezoneOffset() * 60000) / 86400000 + 25569}</v></c>`;
      if (v instanceof Date) v = timeOf(v, time);
      if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : "";
      if (typeof v === "boolean") return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    };
    const first = rows.slice(0, 50), width = (rows[0] || []).map((_, c) => Math.min(40, Math.max(10, ...first.map((r) => (r[c] instanceof Date ? 20 : text(r[c]).length + 2)))));
    return `${HEAD}<worksheet xmlns="${MAIN}">`
      + (header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "")
      + (width.length ? `<cols>${width.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "")
      + `<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join("")}</row>`).join("")}</sheetData>`
      + (header && rows.length > 1 ? `<autoFilter ref="A1:${colName(rows[0].length - 1)}${rows.length}"/>` : "") + "</worksheet>";
  }
  /** info = rows of the second sheet: what was exported, from when to when */
  function toXlsx(table, info = [], { time = "local" } = {}) {
    const DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006", TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
    const part = (name, type) => `<Override PartName="/xl/${name}.xml" ContentType="${TYPE}${type}+xml"/>`, rel = (id, type, target) => `<Relationship Id="${id}" Type="${DOC}/${type}" Target="${target}"/>`;
    const xf = (extra) => `<xf ${extra} fillId="0" borderId="0" xfId="0"/>`;
    return zip([
      ["[Content_Types].xml", `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part("workbook", "sheet.main")}${part("worksheets/sheet1", "worksheet")}${part("worksheets/sheet2", "worksheet")}${part("styles", "styles")}</Types>`],
      ["_rels/.rels", `${HEAD}<Relationships xmlns="${PKG}/relationships">${rel("rId1", "officeDocument", "xl/workbook.xml")}</Relationships>`],
      ["xl/workbook.xml", `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Info" sheetId="2" r:id="rId2"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="${PKG}/relationships">${rel("rId1", "worksheet", "worksheets/sheet1.xml")}${rel("rId2", "worksheet", "worksheets/sheet2.xml")}${rel("rId3", "styles", "styles.xml")}</Relationships>`],
      ["xl/styles.xml", `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3">${xf('numFmtId="0" fontId="0"')}${xf('numFmtId="164" fontId="0" applyNumberFormat="1"')}${xf('numFmtId="0" fontId="1" applyFont="1"')}</cellXfs></styleSheet>`],
      ["xl/worksheets/sheet1.xml", sheet([table.head, ...table.rows], true, time)],
      ["xl/worksheets/sheet2.xml", sheet(info, false, time)],
    ]);
  }
  return { toCsv, toJson, toXlsx, timeOf, local, crc32 };
})();
