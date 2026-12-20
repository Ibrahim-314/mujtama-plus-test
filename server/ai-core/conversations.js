/* AI Core — Conversation Manager (v2.188, phase 2 in v2.189). A member's AI conversations (ai_conversations) and their messages
 * (ai_messages) are stored on the server for that member only: every query carries user_id = the signed-in member, another member's
 * id answers 404. The member can delete a conversation (and its messages) at any time. Sending needs Plus + a connection (router).
 * Phase 2: a conversation can be pinned to one of the member's connections and a model (chosen when it is created or later with
 * PUT). Once it ran on a provider it stays there: if that connection is deleted, sending answers 409 connection_gone and the member
 * picks again — it is never moved to another provider silently. Each message keeps the model key that answered it as text, so
 * later model-list updates never break an old conversation. */
"use strict";
const MAX_LEN = 8000, HISTORY = 30;
const MODEL_RE = /^[\w./:@+-]{1,200}$/;
/* v2.190: the member's send id (one per tap, reused on reconnect) — letters, digits, - and _, 8–80 chars */
const RID_RE = /^[A-Za-z0-9_-]{8,80}$/;
/* v2.190: only finished turns go back to the model as context — a message still pending, failed or interrupted (no answer) is not
 * sent again behind the member's back; a stopped (cancelled) or cut-off (partial) answer is kept as what the member saw. */
const IN_CONTEXT = "(status IS NULL OR status='complete' OR (role='assistant' AND status IN ('partial','cancelled')))";
module.exports = function createConversations({ db, router, perms, now, newId, connections, attachments = null }) {
  const { fail } = perms;
  const view = (c) => ({ id: c.id, title: c.title || "محادثة جديدة", connectionId: c.connection_id || null, provider: c.provider_id || null, model: c.model_key || null, feature: c.feature, status: c.status, createdAt: c.created_at, updatedAt: c.updated_at });
  const msgView = (m) => ({ id: m.id, role: m.role, content: m.content, model: m.model_key || null, createdAt: m.created_at,
    ...(m.status && m.status !== "complete" ? { status: m.status, ...(m.error_code ? { code: m.error_code } : {}) } : {}), ...(m.request_id ? { requestId: m.request_id } : {}) });
  const cleanRid = (v) => (v === undefined || v === null || v === "" ? null : typeof v === "string" && RID_RE.test(v) ? v : (() => { throw fail(400, "bad_request", "معرّف الطلب غير صالح"); })());
  const clean = (v) => (typeof v === "string" ? v.split(String.fromCharCode(0)).join("").trim() : "");
  const cleanModel = (v) => { if (v === undefined || v === null || v === "") return null; if (typeof v !== "string" || !MODEL_RE.test(v.trim())) throw fail(400, "bad_model", "اسم النموذج غير صالح"); return v.trim(); };
  async function checkModel(uid, conn, model, keep = null) {
    if (!model || !conn || !connections) return;
    if (await connections.hasCache(uid, conn.id)) {
      const m = await connections.modelRow(uid, conn.id, model);
      if (!m || !m.available) throw fail(409, "model_unavailable", connections.MSG.model_not_found, { reason: m?.reason || "not_listed" });
      if (!m.selectable && model !== keep) throw fail(409, "model_unverified", connections.MSG.model_unverified, { reason: "unverified" }); // v2.189.1: a new choice only
    }
  }
  async function list(uid, { limit = 50 } = {}) {
    return (await db.all("SELECT * FROM ai_conversations WHERE user_id=$1 AND status='active' ORDER BY updated_at DESC LIMIT $2", [uid, Math.min(100, Math.max(1, limit | 0))])).map(view);
  }
  async function create(user, b = {}) {
    let conn = null;
    if (b.connectionId) conn = await perms.ownConnection(user.id, b.connectionId);
    const model = cleanModel(b.model);
    if (model && !conn) throw fail(400, "bad_request", "اختر الاتصال مع النموذج");
    await checkModel(user.id, conn, model);
    const at = now(), id = newId("aiconv"), title = clean(b.title).slice(0, 120) || null;
    await db.run("INSERT INTO ai_conversations(id,user_id,title,connection_id,model_key,feature,status,created_at,updated_at,provider_id) VALUES($1,$2,$3,$4,$5,'chat','active',$6,$6,$7)", [id, user.id, title, conn?.id || null, model, at, conn?.provider_id || null]);
    return view(await perms.ownConversation(user.id, id));
  }
  /** the member changes the connection and/or model of their own conversation (an explicit choice — the only way it moves) */
  async function update(user, id, b = {}) {
    const c = await perms.ownConversation(user.id, id), set = {};
    let conn = c.connection_id ? await db.get("SELECT * FROM ai_provider_connections WHERE id=$1 AND user_id=$2", [c.connection_id, user.id]) : null;
    if (b.connectionId !== undefined) { conn = b.connectionId ? await perms.ownConnection(user.id, b.connectionId) : null; set.connection_id = conn?.id || null; set.provider_id = conn?.provider_id || null; if (!b.model) set.model_key = null; }
    if (b.model !== undefined) { const m = cleanModel(b.model); if (m && !conn) throw fail(400, "bad_request", "اختر الاتصال مع النموذج"); await checkModel(user.id, conn, m, conn && conn.id === c.connection_id ? c.model_key : null); set.model_key = m; }
    if (b.title !== undefined) set.title = clean(b.title).slice(0, 120) || null;
    const keys = Object.keys(set); if (!keys.length) throw fail(400, "bad_request", "لا تغييرات");
    await db.run(`UPDATE ai_conversations SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(", ")}, updated_at=$${keys.length + 1} WHERE id=$${keys.length + 2} AND user_id=$${keys.length + 3}`, [...keys.map((k) => set[k]), now(), c.id, user.id]);
    return view(await perms.ownConversation(user.id, id));
  }
  async function get(uid, id) {
    const c = await perms.ownConversation(uid, id);
    const msgs = await db.all("SELECT * FROM ai_messages WHERE conversation_id=$1 AND user_id=$2 ORDER BY created_at, id LIMIT 500", [c.id, uid]);
    // v2.191: each user message shows the attachments it was sent with (name, type, size; images as an owner-only preview)
    const att = attachments ? await attachments.forMessages(uid, msgs.filter((m) => m.role === "user").map((m) => m.id)) : new Map();
    return { ...view(c), messages: msgs.map((m) => ({ ...msgView(m), ...(att.has(m.id) ? { attachments: att.get(m.id) } : {}) })) };
  }
  async function remove(user, id) {
    const c = await perms.ownConversation(user.id, id);
    // v2.212.1: the attachments (files, then their rows) go FIRST; if one cannot be removed nothing else is deleted and the
    // member is told to retry — the conversation and the failed attachment's record both remain, so nothing becomes untraceable.
    if (attachments) {
      try { await attachments.removeConversation(user.id, c.id); }
      catch (e) { if (e?.code === "attachment_delete_incomplete") throw perms.fail(503, "attachment_delete_failed", "تعذّر حذف بعض مرفقات المحادثة الآن، فلم تُحذف المحادثة. حاول مرة أخرى."); throw e; }
    }
    await db.tx(async (t) => {
      await t.run("DELETE FROM ai_messages WHERE conversation_id=$1 AND user_id=$2", [c.id, user.id]); await t.run("DELETE FROM ai_conversations WHERE id=$1 AND user_id=$2", [c.id, user.id]);
    });
    return { ok: true };
  }
  /** what a send needs before the provider is called (shared with streaming): content, connection, model, the context history */
  async function prepareSend(user, c, b = {}) {
    const content = clean(b.content);
    // v2.191: the attachments this send names (the member's own, unsent) — checked against the connection + model in the router
    const files = attachments ? await attachments.resolve(user.id, b.attachments, c.id) : [];
    if (!content && !files.length) throw fail(400, "bad_request", "اكتب رسالتك أولاً");
    if (content.length > MAX_LEN) throw fail(413, "too_long", "الرسالة طويلة جداً");
    // pinned to a provider whose connection is gone → the member chooses again (never a silent move to another provider)
    if (!c.connection_id && c.provider_id && !b.connectionId) throw fail(409, "connection_gone", "الاتصال الذي كانت تعمل عليه هذه المحادثة حُذف. اختر اتصالاً لمتابعتها.", { href: "#/aihub" });
    const connectionId = c.connection_id || b.connectionId || null;
    const model = b.model !== undefined ? cleanModel(b.model) : c.model_key || null;
    const hist = (await db.all(`SELECT id, role, content FROM ai_messages WHERE conversation_id=$1 AND user_id=$2 AND ${IN_CONTEXT} ORDER BY created_at DESC, id DESC LIMIT $3`, [c.id, user.id, HISTORY])).reverse();
    // an earlier turn's attachments are NOT sent again (each goes once, with its own message, so no hidden repeat cost); the model is
    // told their names so the conversation still makes sense
    const past = attachments ? await attachments.forMessages(user.id, hist.filter((m) => m.role === "user").map((m) => m.id)) : new Map();
    const note = (m) => (past.has(m.id) ? `${m.content}${m.content ? "\n\n" : ""}[أرفق العضو مع هذه الرسالة سابقاً: ${past.get(m.id).map((a) => a.name).join("، ")} — لا يُعاد إرسال محتواها]` : m.content);
    return { content, connectionId, model, files, messages: [...hist.map((m) => ({ role: m.role, content: note(m) })), { role: "user", content }] };
  }
  async function send(user, id, b = {}) {
    const c = await perms.ownConversation(user.id, id);
    const rid = cleanRid(b.requestId);
    if (rid) { // v2.190: the same tap sent twice → the stored answer, never a second provider request
      const prev = await db.get("SELECT * FROM ai_messages WHERE user_id=$1 AND request_id=$2 AND role='assistant'", [user.id, rid]);
      if (prev && prev.conversation_id === c.id) return { conversation: c.id, reply: { ...msgView(prev), replayed: true }, provider: c.provider_id };
      if (await db.get("SELECT 1 AS x FROM ai_messages WHERE user_id=$1 AND request_id=$2", [user.id, rid])) throw fail(409, "duplicate_request", "أُرسلت هذه الرسالة من قبل.");
    }
    const prep = await prepareSend(user, c, b);
    const o = { feature: "chat", connectionId: prep.connectionId, model: prep.model || undefined, messages: prep.messages, attachments: prep.files };
    const prepared = await router.prepare(user, o);
    const um = newId("aimsg"), am = newId("aimsg");
    if (prepared.planned.length && !(await attachments.claim(user.id, prepared.planned, um, c.id))) { await attachments.release(user.id, um); throw fail(409, "attachment_used", attachments.MSG.attachment_used); }
    let out;
    try { out = await router.complete(user, o, { prepared }); }
    catch (e) { if (prepared.planned.length) await attachments.release(user.id, um).catch(() => { }); throw e; } // a failed plain send stores no message (as before): the files go back to the member for a retry
    const t1 = now(), t2 = new Date(Date.parse(t1) + 1).toISOString();
    await db.tx(async (t) => {
      await t.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at,request_id) VALUES($1,$2,$3,'user',$4,NULL,$5,0,$6,$7)", [um, c.id, user.id, prep.content, out.usage?.in || 0, t1, rid]);
      await t.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at,request_id) VALUES($1,$2,$3,'assistant',$4,$5,0,$6,$7,$8)", [am, c.id, user.id, String(out.text).slice(0, 20000), out.model, out.usage?.out || 0, t2, rid]);
      await t.run("UPDATE ai_conversations SET updated_at=$1, connection_id=COALESCE(connection_id,$2), provider_id=COALESCE(provider_id,$3), model_key=COALESCE(model_key,$4), title=COALESCE(title,$5) WHERE id=$6 AND user_id=$7", [t2, out.connectionId, out.provider, out.requestedModel || out.model, prep.content.slice(0, 60), c.id, user.id]);
    });
    // v2.189.2: what the provider's response itself said, shown right after the reply — the actual model (null if not reported),
    // the model the member chose, tokens, and OpenRouter's reported cost (credits) when the response carries it. Never a guess.
    const meta = { requestedModel: out.requestedModel || null, actualModel: out.actualModel || null, routed: !!out.routed, usage: out.usage || null, ...(out.reportedCost ? { cost: out.reportedCost } : {}) };
    return { conversation: c.id, reply: { id: am, role: "assistant", content: out.text, model: out.model, createdAt: t2, ...meta }, provider: out.provider, ...(out.estimate ? { estimate: out.estimate } : {}) };
  }
  return { list, create, update, get, remove, send, prepareSend, msgView, cleanRid, view };
};
