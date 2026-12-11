/* AI Core — file intake for AI chats (v2.191, phase 4). No dependency: node:zlib + node:crypto + lib/imgmeta.js (already used by posts).
 * What a member may attach, decided by the REAL bytes (magic numbers / container structure), never by the extension alone:
 *   images     JPEG · PNG · WebP — ≤ 5 MB each, ≤ 8000 px a side (Anthropic's documented maximum, the strictest of the eight);
 *              EXIF / GPS / XMP stripped before storage (lib/imgmeta.js sanitize, the same as post photos)
 *   documents  PDF (≤ 10 MB, ≤ 100 pages, not encrypted) · DOCX · XLSX (zip; macro-enabled files refused) ·
 *              TXT · MD · CSV · JSON (must parse) · source code (≤ 2 MB, valid UTF-8, no NUL)
 *   refused    executables and scripts (MZ, ELF, Mach-O, Java class, shebang; .exe .bat .ps1 .sh .apk … whatever the bytes),
 *              archives, macro documents, anything whose bytes do not match an allowed type, an extension that lies about the bytes
 * Text extraction (in order, capped, truncation reported): PDF (text operators + ToUnicode CMaps, Flate streams and object streams;
 * scanned / image-only PDFs yield no text and say so), DOCX (paragraphs, tabs, table cells), XLSX (each sheet as CSV rows, shared
 * strings), plain text as is. Nothing here logs a byte of the file or its name. */
"use strict";
const zlib = require("node:zlib");
const crypto = require("node:crypto");

const MB = 1024 * 1024;
const LIMITS = {
  imageBytes: 5 * MB, imagePx: 8000, docBytes: 10 * MB, textBytes: 2 * MB, pdfPages: 100,
  perMessage: { images: 4, docs: 3, totalBytes: 14 * MB }, // 14 MB raw ≈ 18.7 MB base64: under Gemini's 20 MB inline request limit
  docChars: 60000, msgChars: 120000, zipEntries: 2000, zipUnpacked: 40 * MB, xlsxRows: 2000, xlsxCols: 60, xlsxSheets: 10, pending: 20
};
const CODE_EXT = ["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rs", "rb", "php", "sql", "html", "htm", "css", "scss", "xml", "yaml", "yml", "toml", "ini", "dart", "lua", "r", "vue", "svelte"];
const TEXT_EXT = { txt: "txt", text: "txt", md: "md", markdown: "md", csv: "csv", tsv: "csv", json: "json", log: "txt", ...Object.fromEntries(CODE_EXT.map((e) => [e, "code"])) };
const BLOCKED_EXT = new Set(["exe", "dll", "so", "dylib", "bin", "bat", "cmd", "com", "msi", "msp", "scr", "cpl", "ps1", "psm1", "vbs", "vbe", "wsf", "wsh", "hta", "jar", "apk", "aab", "ipa", "app", "dmg", "iso", "img", "sh", "bash", "zsh", "lnk", "reg", "docm", "xlsm", "pptm", "dotm", "xltm", "zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz", "svg", "swf", "class"]);
const IMAGE_EXT = { jpg: "jpeg", jpeg: "jpeg", png: "png", webp: "webp" };
const MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", code: "text/plain" };
const LABEL = { jpeg: "JPEG", png: "PNG", webp: "WebP", pdf: "PDF", docx: "Word (DOCX)", xlsx: "Excel (XLSX)", txt: "TXT", md: "Markdown", csv: "CSV", json: "JSON", code: "Code" };

class FileError extends Error { constructor(code, status = 400, extra = {}) { super(code); this.code = code; this.status = status; Object.assign(this, extra); } }
const extOf = (name) => (/\.([a-z0-9]{1,10})$/i.exec(String(name || ""))?.[1] || "").toLowerCase();
const cleanName = (n) => (String(n || "file").normalize("NFC").replace(/[\\/:*?"<>|]|\p{Cc}/gu, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file");
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");

/* ---------- magic numbers ---------- */
const starts = (b, sig, off = 0) => b.length >= off + sig.length && sig.every((x, i) => b[off + i] === x);
const isJpeg = (b) => starts(b, [0xff, 0xd8, 0xff]);
const isPng = (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isWebp = (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP";
const isZip = (b) => starts(b, [0x50, 0x4b, 0x03, 0x04]);
const isPdf = (b) => b.indexOf("%PDF-", 0, "latin1") >= 0 && b.indexOf("%PDF-", 0, "latin1") < 1024;
/** executables / scripts whatever their name (Windows PE, ELF, Mach-O 32/64 both endians + fat, Java class, a shebang script) */
function isExecutable(b) {
  if (b.length < 2) return false;
  if (b[0] === 0x4d && b[1] === 0x5a) return true; // MZ
  if (starts(b, [0x7f, 0x45, 0x4c, 0x46])) return true; // ELF
  const m = b.length >= 4 ? b.readUInt32BE(0) : 0;
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(m)) return true; // Mach-O / fat / Java class
  if (b[0] === 0x23 && b[1] === 0x21) return true; // #!
  return false;
}
/** a binary signature that is NOT plain text (so a .txt that is really a PDF / image / zip / OLE doc is refused) */
const binarySig = (b) => isJpeg(b) || isPng(b) || isWebp(b) || isZip(b) || isPdf(b) || starts(b, [0xd0, 0xcf, 0x11, 0xe0]) || starts(b, [0x47, 0x49, 0x46, 0x38]) || starts(b, [0x1f, 0x8b]) || starts(b, [0x52, 0x61, 0x72, 0x21]) || starts(b, [0x37, 0x7a, 0xbc, 0xaf]);

/* ---------- ZIP (central directory; deflate / store; zip-bomb and encryption guards) ---------- */
function readZip(buf) {
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new FileError("file_corrupt", 422);
  const count = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new FileError("file_unsupported", 415); // zip64: not an Office file we accept
  if (count > LIMITS.zipEntries) throw new FileError("file_too_complex", 413);
  const entries = new Map(); let p = cdOff, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new FileError("file_corrupt", 422);
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    if (flags & 1) throw new FileError("file_encrypted", 422);
    total += usize; if (total > LIMITS.zipUnpacked) throw new FileError("file_too_complex", 413);
    entries.set(name, { method, csize, usize, lho });
    p += 46 + nl + xl + cl;
  }
  const read = (name, cap = LIMITS.zipUnpacked) => {
    const e = entries.get(name); if (!e) return null;
    if (e.lho + 30 > buf.length || buf.readUInt32LE(e.lho) !== 0x04034b50) throw new FileError("file_corrupt", 422);
    const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28), data = buf.subarray(start, start + e.csize);
    if (data.length < e.csize) throw new FileError("file_corrupt", 422);
    if (e.method === 0) return data;
    if (e.method !== 8) throw new FileError("file_unsupported", 415);
    try { return zlib.inflateRawSync(data, { maxOutputLength: Math.min(cap, Math.max(e.usize, 1) + 1024) }); }
    catch (err) { throw new FileError(/maxOutputLength|buffer|larger/i.test(String(err?.message)) ? "file_too_complex" : "file_corrupt", err?.code === "ERR_BUFFER_TOO_LARGE" ? 413 : 422); }
  };
  return { names: [...entries.keys()], has: (n) => entries.has(n), read };
}

/* ---------- XML helpers (Office Open XML) ---------- */
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => (e[0] === "#" ? (() => { const c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(c); } catch { return ""; } })() : ENT[e.toLowerCase()] ?? m));
function docxText(zip) {
  const xml = zip.read("word/document.xml"); if (!xml) throw new FileError("file_corrupt", 422);
  const s = xml.toString("utf8"), lines = [];
  const para = (x) => [...x.replace(/<w:tab\/>/g, "<w:t>\t</w:t>").replace(/<w:(?:br|cr)\b[^>]*\/>/g, "<w:t>\n</w:t>").matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => unxml(m[1])).join("");
  let depth = 0, cell = [], row = [];
  for (const m of s.matchAll(/<w:tbl[\s>]|<\/w:tbl>|<\/w:tc>|<\/w:tr>|<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    const tok = m[0];
    if (tok.startsWith("<w:tbl")) depth++;
    else if (tok === "</w:tbl>") depth = Math.max(0, depth - 1);
    else if (tok === "</w:tc>") { row.push(cell.join(" ").trim()); cell = []; }
    else if (tok === "</w:tr>") { lines.push(row.join("\t")); row = []; }
    else { const t = tok === "<w:p/>" ? "" : para(tok); if (depth) { if (t) cell.push(t); } else lines.push(t); }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
const colIndex = (ref) => { const m = /^([A-Z]+)/.exec(ref || ""); if (!m) return -1; let n = 0; for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const csvCell = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
function xlsxText(zip) {
  const wb = zip.read("xl/workbook.xml"); if (!wb) throw new FileError("file_corrupt", 422);
  const rels = zip.read("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  const target = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const ss = zip.read("xl/sharedStrings.xml")?.toString("utf8") || "";
  const shared = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(""));
  const sheets = [...wb.toString("utf8").matchAll(/<sheet\b[^>]*\/?>/g)].slice(0, LIMITS.xlsxSheets);
  const out = []; let cut = false;
  for (const sm of sheets) {
    const name = unxml(/name="([^"]*)"/.exec(sm[0])?.[1] || "Sheet"), rid = /r:id="([^"]+)"/.exec(sm[0])?.[1];
    let t = target[rid] || ""; t = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
    const xml = zip.read(t); if (!xml) continue;
    out.push(`## ${name}`);
    let rows = 0;
    for (const rm of xml.toString("utf8").matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
      if (++rows > LIMITS.xlsxRows) { cut = true; break; }
      const cells = [];
      for (const cm of (rm[1] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], inner = cm[2] || "", ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1], type = /t="([^"]+)"/.exec(attrs)?.[1];
        let v = "";
        if (type === "s") v = shared[Number(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1])] ?? "";
        else if (type === "inlineStr") v = [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join("");
        else if (type === "b") v = /<v>1<\/v>/.test(inner) ? "TRUE" : "FALSE";
        else v = unxml(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
        const ci = ref ? colIndex(ref) : cells.length;
        if (ci < 0 || ci >= LIMITS.xlsxCols) { if (ci >= LIMITS.xlsxCols) cut = true; continue; }
        while (cells.length < ci) cells.push("");
        cells[ci] = v;
      }
      while (cells.length && cells[cells.length - 1] === "") cells.pop();
      out.push(cells.map(csvCell).join(","));
    }
    out.push("");
  }
  if (sheets.length >= LIMITS.xlsxSheets && [...wb.toString("utf8").matchAll(/<sheet\b/g)].length > LIMITS.xlsxSheets) cut = true;
  return { text: out.join("\n").trim(), cut };
}

/* ---------- PDF text (no dependency) ---------- */
const PDF_WS = /[\0\t\n\f\r ]/;
function pdfObjects(buf) {
  const s = buf.toString("latin1"), objs = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length, end = s.indexOf("endobj", start); if (end < 0) break;
    const body = s.slice(start, end), si = body.search(/\bstream\r?\n/);
    let dict = body, stream = null;
    if (si >= 0) {
      dict = body.slice(0, si);
      const ds = start + si + (/\bstream\r\n/.test(body.slice(si, si + 8)) ? 8 : 7);
      const lenM = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let de = lenM ? ds + Number(lenM[1]) : -1;
      if (de < 0 || de > buf.length || s.slice(de, de + 20).search(/endstream/) < 0) de = s.indexOf("endstream", ds);
      stream = { buf: buf.subarray(ds, Math.max(ds, de)), dict };
    }
    objs.set(Number(m[1]), { dict, stream });
    re.lastIndex = end;
  }
  return objs;
}
function decodeStream(st) {
  if (!st) return null;
  const f = /\/Filter\s*(\/\w+|\[[^\]]*\])/.exec(st.dict)?.[1] || "";
  let b = st.buf;
  if (/FlateDecode/.test(f)) { try { b = zlib.inflateSync(b, { maxOutputLength: 64 * MB }); } catch { try { b = zlib.inflateSync(b.subarray(0, b.length - 1), { maxOutputLength: 64 * MB }); } catch { return null; } } }
  else if (f && !/^\s*$/.test(f)) return null; // DCT / JPX / LZW … : images or filters we do not read
  return b;
}
/** objects packed inside /Type /ObjStm streams (PDF 1.5+): their dictionaries live only there */
function expandObjStreams(objs) {
  for (const [, o] of [...objs]) {
    if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const n = Number(/\/N\s+(\d+)/.exec(o.dict)?.[1] || 0), first = Number(/\/First\s+(\d+)/.exec(o.dict)?.[1] || 0), data = decodeStream(o.stream);
    if (!data || !n) continue;
    const head = data.toString("latin1", 0, first).trim().split(/\s+/).map(Number), s = data.toString("latin1");
    for (let i = 0; i < n && i * 2 + 1 < head.length; i++) {
      const num = head[i * 2], off = first + head[i * 2 + 1], next = i + 1 < n ? first + head[(i + 1) * 2 + 1] : s.length;
      if (!objs.has(num)) objs.set(num, { dict: s.slice(off, next), stream: null });
    }
  }
}
const refOf = (dict, key) => { const m = new RegExp("/" + key + "\\s+(\\d+)\\s+\\d+\\s+R").exec(dict || ""); return m ? Number(m[1]) : null; };
const refsIn = (s) => [...String(s || "").matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));
function dictValue(dict, key) { // a nested << … >> or [ … ] value (or an indirect ref) following /key
  const i = (dict || "").search(new RegExp("/" + key + "(?![A-Za-z])")); if (i < 0) return null;
  let j = i + key.length + 1; while (j < dict.length && PDF_WS.test(dict[j])) j++;
  if (dict.startsWith("<<", j)) { let d = 0; for (let k = j; k < dict.length - 1; k++) { if (dict.startsWith("<<", k)) { d++; k++; } else if (dict.startsWith(">>", k)) { d--; k++; if (!d) return dict.slice(j, k + 1); } } return null; }
  if (dict[j] === "[") { const e = dict.indexOf("]", j); return e > 0 ? dict.slice(j, e + 1) : null; }
  const r = /^(\d+)\s+\d+\s+R/.exec(dict.slice(j)); return r ? { ref: Number(r[1]) } : null;
}
function parseCMap(s) {
  const map = new Map(); let bytes = 1;
  for (const m of s.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) { const h = /<([0-9a-fA-F]+)>/.exec(m[1]); if (h) bytes = Math.max(1, Math.min(4, Math.ceil(h[1].length / 2))); }
  const u16 = (hex) => { const b = Buffer.from(hex.length % 2 ? "0" + hex : hex, "hex"); let out = ""; for (let i = 0; i + 1 < b.length; i += 2) out += String.fromCharCode(b.readUInt16BE(i)); return out; };
  for (const m of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(parseInt(x[1], 16), u16(x[2]));
  for (const m of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const x of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const a = parseInt(x[1], 16), b = parseInt(x[2], 16); if (b - a > 65535) continue;
      if (x[3][0] === "[") { const list = [...x[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((y) => u16(y[1])); for (let c = a; c <= b && c - a < list.length; c++) map.set(c, list[c - a]); }
      else { const base = x[3].slice(1, -1), head = u16(base); for (let c = a; c <= b; c++) map.set(c, head.slice(0, -1) + String.fromCharCode(head.charCodeAt(head.length - 1) + (c - a))); }
    }
  }
  return { map, bytes };
}
function literal(s, i) { // PDF (literal string) starting at s[i] === "(" → [bytes, next index]
  const out = []; let depth = 1, j = i + 1;
  while (j < s.length && depth) {
    const c = s[j];
    if (c === "\\") {
      const n = s[j + 1]; const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
      if (n in esc) { out.push(esc[n]); j += 2; continue; }
      if (/[0-7]/.test(n)) { let k = j + 1, o = ""; while (k < s.length && o.length < 3 && /[0-7]/.test(s[k])) o += s[k++]; out.push(parseInt(o, 8) & 255); j = k; continue; }
      if (n === "\r" || n === "\n") { j += n === "\r" && s[j + 2] === "\n" ? 3 : 2; continue; }
      j += 2; continue;
    }
    if (c === "(") depth++; else if (c === ")") { depth--; if (!depth) break; }
    out.push(c.charCodeAt(0) & 255); j++;
  }
  return [Buffer.from(out), j + 1];
}
function contentText(content, fonts) {
  const s = content.toString("latin1"), out = []; let font = null, line = "", i = 0;
  const stack = [];
  const decode = (bytes) => {
    const f = font && fonts[font];
    if (f && f.cmap) { const n = f.cmap.bytes; let t = ""; for (let k = 0; k + n <= bytes.length; k += n) { const code = n === 2 ? bytes.readUInt16BE(k) : n === 1 ? bytes[k] : bytes.readUIntBE(k, n); t += f.cmap.map.get(code) ?? ""; } return t; }
    if (f && f.identity) return ""; // a CID font without a ToUnicode map: no reliable text
    return bytes.toString("latin1");
  };
  const flush = () => { if (line.trim()) out.push(line.replace(/\s+$/, "")); line = ""; };
  while (i < s.length) {
    const c = s[i];
    if (PDF_WS.test(c)) { i++; continue; }
    if (c === "%") { const e = s.indexOf("\n", i); i = e < 0 ? s.length : e + 1; continue; }
    if (c === "(") { const [b, n] = literal(s, i); stack.push({ str: b }); i = n; continue; }
    if (c === "<" && s[i + 1] !== "<") { const e = s.indexOf(">", i); const hex = s.slice(i + 1, e).replace(/\s+/g, ""); stack.push({ str: Buffer.from(hex.length % 2 ? hex + "0" : hex, "hex") }); i = e + 1; continue; }
    if (c === "[") { stack.push({ arr: true }); i++; continue; }
    if (c === "]") { const items = []; while (stack.length && !stack[stack.length - 1].arr) items.unshift(stack.pop()); stack.pop(); stack.push({ list: items }); i++; continue; }
    if (c === "<" && s[i + 1] === "<") { const e = s.indexOf(">>", i); i = e < 0 ? s.length : e + 2; continue; }
    if (c === "/") { let j = i + 1; while (j < s.length && !PDF_WS.test(s[j]) && !"/[]()<>{}%".includes(s[j])) j++; stack.push({ name: s.slice(i + 1, j) }); i = j; continue; }
    let j = i; while (j < s.length && !PDF_WS.test(s[j]) && !"/[]()<>{}%".includes(s[j])) j++;
    if (j === i) { i++; continue; }
    const tok = s.slice(i, j); i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) { stack.push({ num: Number(tok) }); continue; }
    switch (tok) {
      case "Tf": { const nm = stack.filter((x) => x.name).pop(); if (nm) font = nm.name; break; }
      case "Tj": case "'": case '"': { if (tok !== "Tj") flush(); const st = stack.filter((x) => x.str).pop(); if (st) line += decode(st.str); break; }
      case "TJ": { const l = stack.filter((x) => x.list).pop(); if (l) for (const it of l.list) { if (it.str) line += decode(it.str); else if (it.num != null && it.num < -180) line += " "; } break; }
      case "Td": case "TD": { const ty = stack.length >= 1 ? stack[stack.length - 1].num : 0; if (ty) flush(); else if (line && !/\s$/.test(line)) line += " "; break; }
      case "T*": case "ET": flush(); break;
      case "Tm": flush(); break;
      case "BI": { const e = s.indexOf("EI", i); i = e < 0 ? s.length : e + 2; break; } // inline image data
      default: break;
    }
    if (!["BT"].includes(tok)) stack.length = 0;
  }
  flush();
  return out.join("\n");
}
/** → { text, pages, encrypted } ; throws FileError("file_corrupt") when the bytes are not a readable PDF */
function pdfInfo(buf) {
  const tail = buf.toString("latin1", Math.max(0, buf.length - 2048));
  if (!/%%EOF/.test(tail)) throw new FileError("file_corrupt", 422);
  const objs = pdfObjects(buf);
  if (!objs.size) throw new FileError("file_corrupt", 422);
  const whole = buf.toString("latin1", Math.max(0, buf.length - 4096)) + buf.toString("latin1", 0, Math.min(buf.length, 4096));
  const encrypted = /\/Encrypt\s+\d+\s+\d+\s+R/.test(whole) || [...objs.values()].some((o) => /\/Type\s*\/XRef/.test(o.dict) && /\/Encrypt/.test(o.dict));
  expandObjStreams(objs);
  // pages in document order: walk the page tree from the catalog (fall back to object order)
  const isType = (o, t) => o && new RegExp("/Type\\s*/" + t + "(?![A-Za-z])").test(o.dict);
  let pages = [];
  const catalog = [...objs.entries()].find(([, o]) => isType(o, "Catalog"));
  const walk = (num, seen) => { if (seen.has(num) || seen.size > 5000) return; seen.add(num); const o = objs.get(num); if (!o) return; if (isType(o, "Page")) { pages.push(num); return; } const kids = dictValue(o.dict, "Kids"); for (const k of typeof kids === "string" ? refsIn(kids) : []) walk(k, seen); };
  if (catalog) { const root = refOf(catalog[1].dict, "Pages"); if (root != null) walk(root, new Set()); }
  if (!pages.length) pages = [...objs.entries()].filter(([, o]) => isType(o, "Page")).map(([n]) => n);
  if (encrypted) return { text: "", pages: pages.length, encrypted: true };
  const fontCache = new Map();
  const fontOf = (num) => {
    if (fontCache.has(num)) return fontCache.get(num);
    const f = objs.get(num), out = { cmap: null, identity: false };
    if (f) {
      out.identity = /\/Encoding\s*\/Identity-[HV]/.test(f.dict) || /\/Subtype\s*\/Type0/.test(f.dict);
      const tu = refOf(f.dict, "ToUnicode"), data = tu != null ? decodeStream(objs.get(tu)?.stream) : null;
      if (data) out.cmap = parseCMap(data.toString("latin1"));
    }
    fontCache.set(num, out); return out;
  };
  const resOf = (o) => { // /Resources inline or by reference, inherited from the parent chain
    for (let cur = o, d = 0; cur && d < 30; d++) {
      const r = dictValue(cur.dict, "Resources");
      if (r) return typeof r === "string" ? r : objs.get(r.ref)?.dict || "";
      const par = refOf(cur.dict, "Parent"); cur = par != null ? objs.get(par) : null;
    }
    return "";
  };
  const texts = [];
  for (const pn of pages) {
    const p = objs.get(pn), res = resOf(p);
    let fd = dictValue(res, "Font"); if (fd && typeof fd === "object") fd = objs.get(fd.ref)?.dict || "";
    const fonts = {};
    for (const m of String(fd || "").matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) fonts[m[1]] = fontOf(Number(m[2]));
    const cv = dictValue(p.dict, "Contents"), refs = typeof cv === "string" ? refsIn(cv) : cv?.ref != null ? (() => { const o = objs.get(cv.ref); return o && !o.stream ? refsIn(o.dict) : [cv.ref]; })() : [];
    const parts = refs.map((r) => decodeStream(objs.get(r)?.stream)).filter(Boolean);
    texts.push(parts.length ? contentText(Buffer.concat(parts), fonts) : "");
  }
  const text = texts.map((t) => t.normalize("NFKC").trim()).filter(Boolean).join("\n\n");
  return { text, pages: pages.length, encrypted: false };
}

/* ---------- plain text ---------- */
function utf8Text(buf) {
  if (buf.includes(0)) throw new FileError("file_binary", 415);
  let s; try { s = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { throw new FileError("file_encoding", 415); }
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  let ctl = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if ((c >= 1 && c <= 8) || (c >= 14 && c <= 31)) ctl++; }
  if (s.length && ctl / s.length > 0.01) throw new FileError("file_binary", 415);
  return s.replace(/\r\n?/g, "\n");
}

/**
 * Check one upload. Never trusts the name: the bytes decide the type, and the extension must agree with them.
 * @returns {Promise<{ kind: "image"|"document", type: string, mime: string, name: string, size: number, sha256: string,
 *   store: Buffer|null, width?: number, height?: number, pages?: number, text?: string, chars?: number, extract: "ok"|"empty"|"na" }>}
 */
async function inspect(buf, rawName) {
  const name = cleanName(rawName), ext = extOf(name);
  if (!Buffer.isBuffer(buf) || !buf.length) throw new FileError("file_empty", 400);
  if (BLOCKED_EXT.has(ext) || isExecutable(buf)) throw new FileError("file_blocked", 415);
  // images
  if (isJpeg(buf) || isPng(buf) || isWebp(buf)) {
    const type = isJpeg(buf) ? "jpeg" : isPng(buf) ? "png" : "webp";
    if (ext && IMAGE_EXT[ext] !== type) throw new FileError("file_mismatch", 415);
    if (buf.length > LIMITS.imageBytes) throw new FileError("file_too_large", 413, { limit: LIMITS.imageBytes });
    const { sanitize, parse } = require("../lib/imgmeta");
    const meta = parse(buf); if (!meta || !meta.width || !meta.height) throw new FileError("file_corrupt", 422);
    if (meta.width > LIMITS.imagePx || meta.height > LIMITS.imagePx) throw new FileError("image_too_big_px", 413, { limit: LIMITS.imagePx });
    const clean = await sanitize(buf, { noFfmpeg: true }); // EXIF / GPS / XMP never leave the server
    return { kind: "image", type, mime: MIME[type], name, size: clean.buf.length, sha256: sha256(clean.buf), store: clean.buf, width: clean.width || meta.width, height: clean.height || meta.height, extract: "na" };
  }
  if (IMAGE_EXT[ext] || ["gif", "heic", "heif", "bmp", "tif", "tiff", "avif"].includes(ext)) throw new FileError(IMAGE_EXT[ext] ? "file_mismatch" : "file_unsupported", 415);
  // PDF
  if (isPdf(buf)) {
    if (ext && ext !== "pdf") throw new FileError("file_mismatch", 415);
    if (buf.length > LIMITS.docBytes) throw new FileError("file_too_large", 413, { limit: LIMITS.docBytes });
    let info; try { info = pdfInfo(buf); } catch (e) { if (e instanceof FileError) throw e; throw new FileError("file_corrupt", 422); }
    if (info.encrypted) throw new FileError("file_encrypted", 422);
    if (!info.pages) throw new FileError("file_corrupt", 422);
    if (info.pages > LIMITS.pdfPages) throw new FileError("pdf_too_many_pages", 413, { limit: LIMITS.pdfPages });
    const text = info.text.trim();
    return { kind: "document", type: "pdf", mime: MIME.pdf, name, size: buf.length, sha256: sha256(buf), store: buf, pages: info.pages, text, chars: text.length, extract: text ? "ok" : "empty" };
  }
  if (ext === "pdf") throw new FileError("file_mismatch", 415);
  // DOCX / XLSX
  if (isZip(buf)) {
    if (ext !== "docx" && ext !== "xlsx") throw new FileError(ext ? "file_mismatch" : "file_unsupported", 415);
    if (buf.length > LIMITS.docBytes) throw new FileError("file_too_large", 413, { limit: LIMITS.docBytes });
    const zip = readZip(buf);
    if (!zip.has("[Content_Types].xml")) throw new FileError("file_corrupt", 422);
    if (zip.names.some((n) => /vbaProject\.bin$|\/activeX\//i.test(n))) throw new FileError("file_blocked", 415); // macros / ActiveX
    if (ext === "docx" && !zip.has("word/document.xml")) throw new FileError("file_mismatch", 415);
    if (ext === "xlsx" && !zip.has("xl/workbook.xml")) throw new FileError("file_mismatch", 415);
    let text, cut = false;
    try { if (ext === "docx") text = docxText(zip); else ({ text, cut } = xlsxText(zip)); } catch (e) { if (e instanceof FileError) throw e; throw new FileError("file_corrupt", 422); }
    text = String(text || "").trim();
    if (!text) throw new FileError("file_no_text", 422);
    return { kind: "document", type: ext, mime: MIME[ext], name, size: buf.length, sha256: sha256(buf), store: null, text, chars: text.length, extract: "ok", ...(cut ? { cut: true } : {}) };
  }
  if (["docx", "xlsx", "doc", "xls", "ppt", "pptx", "odt", "ods", "rtf", "epub"].includes(ext)) throw new FileError(["docx", "xlsx"].includes(ext) ? "file_mismatch" : "file_unsupported", 415);
  // plain text / code
  const tt = TEXT_EXT[ext];
  if (!tt) throw new FileError("file_unsupported", 415);
  if (binarySig(buf)) throw new FileError("file_mismatch", 415);
  if (buf.length > LIMITS.textBytes) throw new FileError("file_too_large", 413, { limit: LIMITS.textBytes });
  const text = utf8Text(buf).trim();
  if (!text) throw new FileError("file_no_text", 422);
  if (tt === "json") { try { JSON.parse(text); } catch { throw new FileError("file_corrupt", 422); } }
  return { kind: "document", type: tt, mime: MIME[tt], name, size: buf.length, sha256: sha256(buf), store: null, text, chars: text.length, extract: "ok", ...(tt === "code" ? { lang: ext } : {}) };
}
/** cap a document's text for one message; says how much was kept */
function capText(text, max) { const t = String(text || ""); return t.length <= max ? { text: t, truncated: false, kept: t.length, total: t.length } : { text: t.slice(0, max), truncated: true, kept: max, total: t.length }; }

module.exports = { inspect, capText, pdfInfo, readZip, docxText, xlsxText, isExecutable, FileError, LIMITS, MIME, LABEL, CODE_EXT, TEXT_EXT, BLOCKED_EXT, cleanName, extOf };
