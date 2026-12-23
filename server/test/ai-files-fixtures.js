/* v2.191 — tiny, dependency-free fixture builders for the AI Center attachment tests: real PNG / JPEG / WebP headers, PDFs (plain,
 * Flate-compressed, object streams, an Identity-H font with a ToUnicode CMap for Arabic), DOCX / XLSX zips. Nothing is downloaded. */
"use strict";
const zlib = require("node:zlib");

const crcTable = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (b) => { let c = -1; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function png(w = 2, h = 2, { text = null } = {}) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, "latin1"), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x7f); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), ...(text ? [chunk("tEXt", Buffer.from("Comment\0" + text, "latin1"))] : []), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function jpeg(w = 4, h = 3, { exif = null, pad = 0 } = {}) {
  const seg = (m, data) => { const l = Buffer.alloc(2); l.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, data]); };
  const sof = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
  const app1 = exif ? [seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), Buffer.from("MM\0*\0\0\0\x08\0\0", "latin1"), Buffer.from(exif, "latin1")]))] : [];
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...app1, seg(0xdb, Buffer.alloc(65, 1)), seg(0xc0, sof), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.alloc(16 + pad, 0x55), Buffer.from([0xff, 0xd9])]);
}
function webp(w = 3, h = 2) {
  const vp8x = Buffer.alloc(10); vp8x.writeUIntLE(w - 1, 4, 3); vp8x.writeUIntLE(h - 1, 7, 3);
  const vp8l = Buffer.from([0x2f, 0, 0, 0, 0, 0]);
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32LE(d.length); return Buffer.concat([Buffer.from(t, "latin1"), l, d, d.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), chunk("VP8X", vp8x), chunk("VP8L", vp8l)]), head = Buffer.alloc(8);
  head.write("RIFF", 0, "latin1"); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body]);
}

/** a PDF whose pages each show the given text. opts: compress (Flate content), objstm (page + font dicts inside an object stream),
 * arabic (an Identity-H Type0 font with a ToUnicode CMap: the text is written as 2-byte glyph codes), encrypt, noEof */
function pdf(pages, { compress = false, objstm = false, arabic = false, encrypt = false, noEof = false } = {}) {
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  const chars = arabic ? [...new Set(pages.join(""))] : [];
  const code = (ch) => (chars.indexOf(ch) + 1).toString(16).padStart(4, "0");
  const stream = (dict, data) => { const b = compress ? zlib.deflateSync(Buffer.from(data, "latin1")) : Buffer.from(data, "latin1"); return { dict: `<< ${dict}${compress ? " /Filter /FlateDecode" : ""} /Length ${b.length} >>`, data: b }; };
  const catalog = add(null), pagesObj = add(null);
  let font;
  if (arabic) {
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${chars.length} beginbfchar ${chars.map((c) => `<${code(c)}> <${c.charCodeAt(0).toString(16).padStart(4, "0")}>`).join(" ")} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const tu = add(stream("", Buffer.from(cmap, "latin1").toString("latin1")));
    font = add(`<< /Type /Font /Subtype /Type0 /BaseFont /ArabicX /Encoding /Identity-H /ToUnicode ${tu} 0 R >>`);
  } else font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const esc = (t) => t.replace(/[\\()]/g, (c) => "\\" + c);
  const pageIds = [];
  for (const t of pages) {
    const lines = t.split("\n");
    const ops = lines.map((l, i) => (arabic ? `<${[...l].map(code).join("")}> Tj` : `(${esc(l)}) Tj`) + (i < lines.length - 1 ? " 0 -14 Td" : "")).join(" ");
    const content = add(stream("", `BT /F1 12 Tf 72 720 Td ${ops} ET`));
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((p) => p + " 0 R").join(" ")}] /Count ${pageIds.length} >>`;
  let packed = null;
  if (objstm) { // move the page dictionaries into one compressed object stream
    let head = "", body = "";
    for (const id of pageIds) { head += `${id} ${body.length} `; body += objs[id - 1] + "\n"; objs[id - 1] = undefined; }
    const data = zlib.deflateSync(Buffer.from(head + body, "latin1"));
    packed = add({ dict: `<< /Type /ObjStm /N ${pageIds.length} /First ${head.length} /Filter /FlateDecode /Length ${data.length} >>`, data });
  }
  const parts = [Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  objs.forEach((o, i) => {
    if (o === undefined) return;
    if (typeof o === "string") parts.push(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, "latin1"));
    else parts.push(Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, "latin1"), o.data, Buffer.from("\nendstream\nendobj\n", "latin1"));
  });
  parts.push(Buffer.from(`trailer\n<< /Root ${catalog} 0 R${encrypt ? " /Encrypt 99 0 R" : ""} /Size ${objs.length + 1} >>\nstartxref\n0\n${noEof ? "" : "%%EOF\n"}`, "latin1"));
  void packed;
  return Buffer.concat(parts);
}

/** a zip (deflated entries) — enough for DOCX / XLSX containers */
function zip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, content] of Object.entries(entries)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"), comp = zlib.deflateRawSync(raw), nb = Buffer.from(name, "utf8"), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, comp); centrals.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const CT = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
function docx(paras, { table = null, macro = false } = {}) {
  const p = (t) => `<w:p><w:r><w:t xml:space="preserve">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r></w:p>`;
  const tbl = table ? `<w:tbl>${table.map((r) => `<w:tr>${r.map((c) => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>` : "";
  return zip({ "[Content_Types].xml": CT, "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${paras.map(p).join("")}${tbl}</w:body></w:document>`, ...(macro ? { "word/vbaProject.bin": "VBA" } : {}) });
}
function xlsx(sheets) {
  const names = Object.keys(sheets), shared = [];
  const si = (v) => { let i = shared.indexOf(v); if (i < 0) { shared.push(v); i = shared.length - 1; } return i; };
  const col = (i) => String.fromCharCode(65 + i);
  const files = { "[Content_Types].xml": CT,
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships>${names.map((n, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` };
  names.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0"?><worksheet><sheetData>${sheets[n].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => (typeof v === "number" ? `<c r="${col(c)}${r + 1}"><v>${v}</v></c>` : `<c r="${col(c)}${r + 1}" t="s"><v>${si(v)}</v></c>`)).join("")}</row>`).join("")}</sheetData></worksheet>`; });
  files["xl/sharedStrings.xml"] = `<?xml version="1.0"?><sst>${shared.map((s) => `<si><t>${s}</t></si>`).join("")}</sst>`;
  return zip(files);
}
module.exports = { png, jpeg, webp, pdf, zip, docx, xlsx, crc32 };
