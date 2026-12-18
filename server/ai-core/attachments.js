/* AI Core — attachments for AI Center chats (v2.191, phase 4): images and documents the member adds to ONE message.
 * Flow: upload (checked + stored, NOTHING sent anywhere) → the member presses send → the send names the attachment ids → the router
 * checks that the conversation's OWN connection + model can take each one (never another model or provider) → the parts are built
 * in that connector's documented wire format → the provider gets them once, with that message only.
 * Storage: the app's existing storage (lib/storage.js, ctx.storage — local disk / S3 / database blobs, with its caps), key prefix
 * `aif/` which /media/ refuses (server.js), so an attachment is only ever read back through its owner's session. Only images and PDFs
 * keep their bytes (they are sent as files); DOCX / XLSX / text keep only the extracted text. Unsent uploads are swept after 24 h.
 * Privacy: every query is scoped by user_id; another member's id answers 404; no name, byte or extracted text is ever logged.
 * Per-connector mechanism (official docs, checked 2026-12-11 — docs/AI-PROVIDERS.md §8):
 *   images  OpenAI / OpenRouter / DeepSeek / xAI / Groq: chat content part {type:"image_url", image_url:{url:"data:<mime>;base64,…"}}
 *           Mistral: {type:"image_url", image_url:"data:…"} (a string) · Claude: {type:"image", source:{type:"base64",…}}
 *           Gemini: parts[{inlineData:{mimeType, data}}]
 *   PDF     native — OpenAI & OpenRouter {type:"file", file:{filename, file_data:"data:application/pdf;base64,…"}} (OpenRouter with
 *           plugins file-parser engine "native", so it never falls back to its paid OCR) · Claude {type:"document", source base64} ·
 *           Gemini inlineData application/pdf — ONLY when the model itself states PDF input; otherwise the text we extracted.
 *   other   DOCX / XLSX / TXT / MD / CSV / JSON / code: the extracted text, in order, labelled, capped (truncation stated). */
"use strict";
const crypto = require("node:crypto");
const F = require("./files");

/** what each connector accepts as an image, per its own docs (formats NOT listed there are refused, not guessed) */
const IMG = {
  openai: { formats: ["jpeg", "png", "webp"], max: 4 }, openrouter: { formats: ["jpeg", "png", "webp"], max: 4 },
  deepseek: { formats: ["jpeg", "png", "webp"], max: 4 }, xai: { formats: ["jpeg", "png", "webp"], max: 4 },
  groq: { formats: ["jpeg", "png"], max: 3 }, mistral: { formats: ["jpeg", "png"], max: 4 },
  anthropic: { formats: ["jpeg", "png", "webp"], max: 4 }, gemini: { formats: ["jpeg", "png", "webp"], max: 4 }
};
const PDF_NATIVE = new Set(["openai", "openrouter", "anthropic", "gemini"]);
const MSG = {
  file_empty: "الملف فارغ.", file_blocked: "هذا النوع من الملفات ممنوع لأسباب أمنية (برامج تنفيذية أو سكربتات أو ملفات بماكرو أو أرشيفات).",
  file_unsupported: "نوع الملف غير مدعوم بعد. المدعوم: صور JPEG وPNG وWebP، وملفات PDF وWord (DOCX) وExcel (XLSX) وTXT وMarkdown وCSV وJSON وملفات الشيفرة.",
  file_mismatch: "امتداد الملف لا يطابق محتواه الحقيقي، فلم يُقبل.", file_too_large: "الملف أكبر من الحد المسموح.", image_too_big_px: "أبعاد الصورة أكبر من 8000 بكسل.",
  file_corrupt: "تعذّرت قراءة الملف — يبدو تالفاً أو غير مكتمل.", file_encrypted: "الملف محمي بكلمة مرور أو مشفّر، فلا يمكن قراءته.",
  file_too_complex: "الملف كبير أو معقّد أكثر من المسموح بعد فكّه.", file_no_text: "لم نجد في الملف نصاً يمكن إرساله.",
  file_binary: "الملف ليس نصاً عادياً.", file_encoding: "الملف النصي ليس بترميز UTF-8.", pdf_too_many_pages: "ملف PDF أطول من 100 صفحة.",
  too_many_pending: "لديك مرفقات كثيرة لم تُرسل بعد. أرسلها أو احذفها أولاً.",
  attachment_not_found: "المرفق غير موجود.", attachment_used: "أُرسل هذا المرفق من قبل مع رسالة أخرى. أرفقه من جديد.",
  too_many_images: "عدد الصور أكبر من المسموح لهذا الاتصال في رسالة واحدة.", too_many_files: "يمكنك إرفاق 3 ملفات على الأكثر في الرسالة الواحدة.",
  attachments_too_large: "حجم المرفقات معاً أكبر من 14 ميغابايت لرسالة واحدة.", too_much_text: "نص الملفات المرفقة أطول من المسموح لرسالة واحدة.",
  image_unsupported_connector: "هذا الاتصال لا يدعم إرسال الصور في مجتمع بلس بعد.",
  image_unsupported_model: "النموذج المختار لا يقبل الصور. اختر بنفسك نموذجاً يقبل الصور — لن ننقل رسالتك إلى نموذج آخر دون اختيارك.",
  image_model_unknown: "لا يذكر المزوّد أن هذا النموذج يقبل الصور، فلم نرسلها. اختر نموذجاً يذكر دعم الصور.",
  image_format_unsupported: "صيغة هذه الصورة غير مدعومة لدى هذا المزوّد حسب توثيقه. جرّب JPEG أو PNG.",
  pdf_needs_native: "لم نستخرج نصاً من ملف PDF هذا (قد يكون صوراً ممسوحة)، والنموذج المختار لا يقرأ PDF مباشرة. اختر نموذجاً يقرأ PDF أو أرسل نسخة نصية."
};

/** @param {{ db: any, storage: any, perms: any, now: () => string, newId: (p: string) => string, logger?: any }} d */
module.exports = function createAttachments({ db, storage, perms, now, newId, logger = console, guard = null }) {
  const G = guard || { write: (_u, fn) => fn() }; // v2.212.1 erasure guard (lib/erasure-guard.js)
  const { fail } = perms;
  const err = (code, status) => fail(status, code, MSG[code] || MSG.file_unsupported);
  const view = (r) => ({ id: r.id, kind: r.kind, type: r.type, label: F.LABEL[r.type] || r.type, mime: r.mime, name: r.name, size: Number(r.size),
    ...(r.width ? { width: Number(r.width), height: Number(r.height) } : {}), ...(r.pages ? { pages: Number(r.pages) } : {}),
    ...(r.kind === "document" ? { chars: Number(r.chars) || 0, text: r.extract_status, truncated: Number(r.chars) > F.LIMITS.docChars || r.send_mode === "text_cut" } : {}),
    ...(r.send_mode ? { sent: r.send_mode === "text_cut" ? "text" : r.send_mode } : {}), preview: r.kind === "image" ? `/api/ai-core/attachments/${r.id}/content` : null, createdAt: r.created_at });
  /* v2.212.1 deletion: per row, the FILE first and only then its metadata row. A row whose file could not be removed stays
   * (with its storage_key) so the same call can be retried; every row is attempted, then the call throws if any failed.
   * storage.del resolves when the file is gone or was already absent, and rejects on a real failure (lib/storage.js). */
  async function purgeRows(uid, rows, extra = "") {
    const failed = [];
    for (const r of rows) {
      try {
        if (r.storage_key) {
          if (typeof storage?.del !== "function") throw new Error("attachment storage unavailable");
          await storage.del(r.storage_key);
        }
        await db.run(`DELETE FROM ai_attachments WHERE id=$1 AND user_id=$2${extra}`, [r.id, uid]);
      } catch (e) {
        failed.push(r.id);
        logger.error?.("ai-core attachment delete failed", { attachment: r.id, code: e?.code || e?.status || "storage" }); // no name, no bytes, no text
      }
    }
    if (failed.length) throw Object.assign(new Error(`ai attachment deletion incomplete: ${failed.length} of ${rows.length}`), { code: "attachment_delete_incomplete", status: 503, failed });
    return rows.length;
  }

  /** unsent uploads older than 24 h (this member's — cheap, runs on each upload) */
  async function sweep(uid) {
    const before = new Date(Date.parse(now()) - 864e5).toISOString();
    const old = await db.all("SELECT id, storage_key FROM ai_attachments WHERE user_id=$1 AND message_id IS NULL AND created_at < $2 LIMIT 200", [uid, before]);
    if (!old.length) return 0;
    // runs on every upload: a failure is logged per row by purgeRows and retried by the next sweep; it never blocks the upload
    try { return await purgeRows(uid, old, " AND message_id IS NULL"); } catch (e) { return old.length - (e?.failed?.length || 0); }
  }
  /** check + store one file. Nothing is sent to any provider here. */
  async function upload(user, buf, { name, conversationId } = {}) {
    await perms.requireUse(user);
    if (conversationId) await perms.ownConversation(user.id, conversationId);
    await sweep(user.id);
    const n = await db.get("SELECT COUNT(*) AS n FROM ai_attachments WHERE user_id=$1 AND message_id IS NULL", [user.id]);
    if (Number(n.n) >= F.LIMITS.pending) throw err("too_many_pending", 429);
    let info;
    try { info = await F.inspect(buf, name); }
    catch (e) { if (e instanceof F.FileError) throw Object.assign(err(e.code, e.status), e.limit ? { details: { limit: e.limit } } : {}); logger.warn?.("ai-core attachment check failed", { code: "server" }); throw err("file_corrupt", 422); }
    const id = newId("aiatt");
    const key = info.store ? `aif/${id}_${crypto.randomBytes(9).toString("hex")}` : null;
    await G.write(user.id, async () => {
      if (key) {
        if (!storage?.put) throw fail(503, "storage_unavailable", "التخزين غير متاح الآن.");
        await storage.put(key, info.store, info.mime); // db driver: per-file / total caps → 413 (the existing guards)
      }
      const text = info.text ? info.text.slice(0, F.LIMITS.docChars) : null;
      try {
      await db.run(`INSERT INTO ai_attachments(id,user_id,conversation_id,message_id,kind,type,mime,name,size,sha256,storage_key,width,height,pages,chars,extract_status,extracted,send_mode,position,created_at,sent_at)
        VALUES($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NULL,NULL,$17,NULL)`,
      [id, user.id, conversationId || null, info.kind, info.type, info.mime, info.name, info.size, info.sha256, key, info.width || null, info.height || null, info.pages || null, info.chars || null, info.extract, text, now()]);
      } catch (e) {
        // v2.212.1: the file is stored but its row is not → remove the file now; if even that fails it is an aif/ orphan with no
        // row, which sweepOrphans() finds and removes later. The member gets the original error either way.
        if (key) await Promise.resolve().then(() => storage.del(key)).catch((de) => logger.error?.("ai-core attachment orphaned after a failed insert", { attachment: id, code: de?.code || de?.status || "storage" }));
        throw e;
      }
    }, () => purgeRows(user.id, [{ id, storage_key: key }]));
    return view(await db.get("SELECT * FROM ai_attachments WHERE id=$1 AND user_id=$2", [id, user.id]));
  }
  async function own(uid, id) {
    const r = typeof id === "string" && /^[\w-]{1,80}$/.test(id) ? await db.get("SELECT * FROM ai_attachments WHERE id=$1 AND user_id=$2", [id, uid]) : null;
    if (!r) throw err("attachment_not_found", 404);
    return r;
  }
  /** the member removes an attachment before sending it (a sent one stays with its message; it goes with the conversation) */
  async function remove(user, id) {
    const r = await own(user.id, id);
    if (r.message_id) throw fail(409, "attachment_sent", "أُرسل هذا المرفق مع رسالة؛ يُحذف بحذف المحادثة.");
    try { await purgeRows(user.id, [r]); } catch { throw fail(503, "attachment_delete_failed", "تعذّر حذف المرفق الآن. حاول مرة أخرى."); }
    return { ok: true };
  }
  /** the owner's own image, back to the owner's session only (preview in the chat history) */
  async function serve(user, id, res) {
    const r = await own(user.id, id);
    if (r.kind !== "image" || !r.storage_key) throw err("attachment_not_found", 404);
    const buf = await storage.get(r.storage_key); if (!buf) throw err("attachment_not_found", 404);
    const { SEC_HEADERS } = require("../lib/http");
    res.writeHead(200, { ...SEC_HEADERS, "Content-Type": r.mime, "Content-Length": buf.length, "Cache-Control": "private, no-store", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" });
    res.end(buf);
  }
  /** attachment ids named by a send → this member's rows, in the member's order; unsent, or left over from a send that got no answer */
  async function resolve(uid, ids, convId) {
    if (ids === undefined || ids === null) return [];
    if (!Array.isArray(ids) || ids.length > 7 || !ids.every((x) => typeof x === "string")) throw fail(400, "bad_request", "قائمة المرفقات غير صالحة");
    const uniq = [...new Set(ids)], rows = [];
    for (const id of uniq) {
      const r = await own(uid, id);
      if (r.conversation_id && convId && r.conversation_id !== convId) throw err("attachment_not_found", 404);
      if (r.message_id) {
        const m = await db.get("SELECT status FROM ai_messages WHERE id=$1 AND user_id=$2", [r.message_id, uid]);
        if (!m || !["failed", "interrupted"].includes(m.status)) throw err("attachment_used", 409);
      }
      rows.push(r);
    }
    if (rows.filter((r) => r.kind === "document").length > F.LIMITS.perMessage.docs) throw err("too_many_files", 413);
    if (rows.filter((r) => r.kind === "image").length > F.LIMITS.perMessage.images) throw err("too_many_images", 413);
    if (rows.reduce((a, r) => a + Number(r.size), 0) > F.LIMITS.perMessage.totalBytes) throw err("attachments_too_large", 413);
    return rows;
  }
  /** can THIS connection + model take these attachments? → how each one goes. Throws (nothing sent) when one cannot. */
  function plan(rows, { provider, caps }) {
    if (!rows.length) return [];
    const ins = caps && Array.isArray(caps.in) ? caps.in : null, spec = IMG[provider];
    const images = rows.filter((r) => r.kind === "image");
    if (images.length) {
      if (!spec) throw err("image_unsupported_connector", 409);
      if (!ins) throw err("image_model_unknown", 409);
      if (!ins.includes("image")) throw err("image_unsupported_model", 409);
      if (images.some((r) => !spec.formats.includes(r.type))) throw err("image_format_unsupported", 409);
      if (images.length > spec.max) throw err("too_many_images", 413);
    }
    let left = F.LIMITS.msgChars;
    return rows.map((r) => {
      if (r.kind === "image") return { row: r, mode: "image" };
      if (r.type === "pdf" && PDF_NATIVE.has(provider) && ins && ins.includes("pdf")) return { row: r, mode: "native" };
      if (r.type === "pdf" && r.extract_status !== "ok") throw err("pdf_needs_native", 409);
      if (left < 500) throw err("too_much_text", 413);
      const cap = F.capText(r.extracted || "", Math.min(F.LIMITS.docChars, left)); left -= cap.kept;
      const truncated = cap.truncated || Number(r.chars) > cap.kept;
      return { row: r, mode: truncated ? "text_cut" : "text", text: cap.text, kept: cap.kept, total: Math.max(Number(r.chars) || 0, cap.total) };
    });
  }
  /** the user turn as ordered parts (attachments first, as Claude's and Gemini's docs advise, then the member's own text) */
  async function parts(planned, content) {
    const out = []; let img = 0, doc = 0;
    for (const p of planned) {
      const r = p.row;
      if (p.mode === "image" || p.mode === "native") {
        const buf = await storage.get(r.storage_key); if (!buf) throw err("attachment_not_found", 404);
        if (p.mode === "image") { out.push({ type: "text", text: `صورة ${++img}: ${r.name}` }); out.push({ type: "image", mime: r.mime, data: buf.toString("base64") }); }
        else { out.push({ type: "text", text: `ملف ${++doc}: ${r.name} (PDF، ${r.pages || "?"} صفحة)` }); out.push({ type: "pdf", name: r.name, mime: "application/pdf", data: buf.toString("base64") }); }
      } else {
        const label = r.type === "code" ? `شيفرة` : F.LABEL[r.type] || r.type;
        const tail = p.mode === "text_cut" ? `[نهاية ما أُرسل من الملف — اقتُطع: أُرسل أول ${p.kept} حرفاً من أصل ${p.total}]` : "[نهاية الملف]";
        out.push({ type: "text", text: `[ملف مرفق ${++doc}: ${r.name} (${label}${r.pages ? `، ${r.pages} صفحة` : ""}) — نصه المستخرج:]\n${p.text}\n${tail}` });
      }
    }
    out.push({ type: "text", text: content });
    return out;
  }
  /** attach the rows to the user message they were sent with — only if still unsent / left over from an unanswered send */
  async function claim(uid, planned, msgId, convId, t = db) {
    const at = now(); let i = 0;
    for (const p of planned) {
      const r = await t.run(`UPDATE ai_attachments SET message_id=$1, conversation_id=$2, send_mode=$3, position=$4, sent_at=$5 WHERE id=$6 AND user_id=$7
        AND (message_id IS NULL OR message_id IN (SELECT id FROM ai_messages WHERE user_id=$7 AND status IN ('failed','interrupted')))`, [msgId, convId, p.mode, i++, at, p.row.id, uid]);
      if (!r?.changes) return false;
    }
    return true;
  }
  /** a send refused before the provider was called gives its attachments back (they were never sent) */
  const release = (uid, msgId) => db.run("UPDATE ai_attachments SET message_id=NULL, send_mode=NULL, position=NULL, sent_at=NULL WHERE user_id=$1 AND message_id=$2", [uid, msgId]);
  async function forMessages(uid, msgIds) {
    const out = new Map(); if (!msgIds.length) return out;
    const rows = await db.all(`SELECT * FROM ai_attachments WHERE user_id=$1 AND message_id IN (${msgIds.map((_, i) => "$" + (i + 2)).join(",")}) ORDER BY position, created_at`, [uid, ...msgIds]);
    for (const r of rows) { if (!out.has(r.message_id)) out.set(r.message_id, []); out.get(r.message_id).push(view(r)); }
    return out;
  }
  /** a conversation's attachments: files then rows, BEFORE the conversation itself is deleted (conversations.remove). If one
   * fails the call throws and the conversation stays, so the member (or a retry) can delete it again; nothing loses its record. */
  async function removeConversation(uid, convId) {
    const rows = await db.all("SELECT id, storage_key FROM ai_attachments WHERE user_id=$1 AND conversation_id=$2", [uid, convId]);
    return purgeRows(uid, rows);
  }
  /** account erasure: every attachment of the account; throws (rows kept) if any file could not be removed */
  async function removeUser(uid) { const rows = await db.all("SELECT id, storage_key FROM ai_attachments WHERE user_id=$1", [uid]); return purgeRows(uid, rows); }
  /** files under aif/ with NO ai_attachments row (a crash between put and insert, a failed compensation): removed only when
   * older than `minAgeMs` (default 1 h — never an upload still between its put and its insert). dryRun lists without deleting. */
  async function sweepOrphans({ minAgeMs = 3600e3, dryRun = false } = {}) {
    if (typeof storage?.list !== "function") return { found: 0, removed: 0, failed: 0, skipped: "storage cannot list" };
    const cut = Date.now() - minAgeMs, out = { found: 0, removed: 0, failed: 0, keys: [] };
    for (const f of await storage.list("aif/")) {
      if (!(f.at && f.at < cut)) continue;
      if (await db.get("SELECT 1 AS x FROM ai_attachments WHERE storage_key=$1", [f.key])) continue;
      out.found++; out.keys.push(f.key);
      if (dryRun) continue;
      try { await storage.del(f.key); out.removed++; } catch (e) { out.failed++; logger.error?.("ai-core orphan delete failed", { code: e?.code || e?.status || "storage" }); }
    }
    return out;
  }
  const purge = (uid, rows) => purgeRows(uid, rows);
  return { upload, remove, serve, resolve, plan, parts, claim, release, forMessages, removeConversation, removeUser, purge, sweep, sweepOrphans, view, IMG, PDF_NATIVE, MSG, LIMITS: F.LIMITS };
};
module.exports.IMG = IMG; module.exports.PDF_NATIVE = PDF_NATIVE; module.exports.MSG = MSG;
