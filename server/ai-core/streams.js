/* AI Core — Stream Manager (v2.190, phase 3). A streamed chat turn of ONE member in ONE of their conversations:
 *   POST /api/ai-core/conversations/:id/stream { content, requestId }   → text/event-stream
 *        events: start {requestId, conversation, provider, connectionId, model, routed, streamed}
 *                state {phase: "thinking" | "generating"} · delta {t, replace?} · done {reply, estimate?} · error {code, message, remedy}
 *   POST /api/ai-core/streams/:requestId/cancel                          → the member pressed «stop»
 * Guarantees:
 *   • one provider request per requestId (the member's send id, made once per tap and reused on reconnect): a second POST with the
 *     same id while the answer is being written ATTACHES to it (the text so far, then live) — it never calls the provider again; after
 *     it finished it REPLAYS the stored answer. The usage row is keyed by the same id (usage.recordOnce), so it is logged exactly once.
 *   • a dropped connection does NOT stop the answer (the member already asked and pays for it): it keeps being written and is saved,
 *     so a reconnect finds it. Only an explicit stop (cancel) aborts the provider request; what was written so far is kept as
 *     «cancelled».
 *   • one answer at a time per conversation (409 busy) — two tabs or a double tap never produce two parallel requests.
 *   • the run lives in this server process: a restart mid-answer leaves the message «interrupted» (shown, never re-sent by itself).
 *   • nothing of the key reaches this module (router → connections.secretOf only), events carry the member's own text and stable codes.
 */
"use strict";
const MAX_REPLY = 20000;
module.exports = function createStreams({ db, router, perms, conversations, connections, now, newId, logger = console, attachments = null }) {
  const { fail } = perms;
  const runs = new Map(), busy = new Map(); // `${uid}:${rid}` → run · conversation id → run key
  const keyOf = (uid, rid) => uid + ":" + rid;

  function attach(run, sink) {
    sink.write("start", { requestId: run.rid, conversation: run.conv, ...(run.meta || {}) });
    if (run.text) sink.write("delta", { t: run.text, replace: true });
    sink.write("state", { phase: run.phase });
    run.subs.add(sink);
    return new Promise((resolve) => {
      const off = () => { run.subs.delete(sink); resolve(); };
      sink.onClose(off);
      run.finished.then(off);
    });
  }
  const emit = (run, ev, data) => { for (const s of run.subs) { try { s.write(ev, data); } catch { run.subs.delete(s); } } };

  /** the stored result of a finished (or abandoned) request, sent to a reconnecting client — no provider call */
  async function replay(uid, um, sink) {
    const conv = await db.get("SELECT * FROM ai_conversations WHERE id=$1 AND user_id=$2", [um.conversation_id, uid]);
    const am = await db.get("SELECT * FROM ai_messages WHERE user_id=$1 AND request_id=$2 AND role='assistant'", [uid, um.request_id]);
    let status = um.status;
    if (status === "pending" && !runs.has(keyOf(uid, um.request_id))) { // the server restarted while it was being answered
      status = "interrupted";
      await db.run("UPDATE ai_messages SET status='interrupted' WHERE id=$1 AND user_id=$2 AND status='pending'", [um.id, uid]);
      if (am) await db.run("UPDATE ai_messages SET status='interrupted' WHERE id=$1 AND user_id=$2", [am.id, uid]);
    }
    sink.write("start", { requestId: um.request_id, conversation: um.conversation_id, provider: conv?.provider_id || null, connectionId: conv?.connection_id || null, model: am?.model_key || conv?.model_key || null, replayed: true });
    if (am) sink.write("delta", { t: am.content, replace: true });
    if (am && (!am.status || am.status === "complete" || am.status === "cancelled")) sink.write("done", { reply: { ...conversations.msgView(am), replayed: true } });
    else {
      const code = status === "interrupted" ? "interrupted" : am?.error_code || um.error_code || "provider_error";
      sink.write("error", { code, message: code === "interrupted" ? MSG_INTERRUPTED : connections?.MSG?.[code] || null, remedy: connections?.REMEDY?.[code] || null, partial: !!am, ...(am ? { reply: conversations.msgView(am) } : {}), replayed: true });
    }
    sink.end();
  }
  const MSG_INTERRUPTED = "انقطع إنشاء هذا الرد على الخادم قبل اكتماله. لم نُعد إرساله تلقائياً؛ أرسله من جديد إن أردت.";

  /** open (or re-open) a streamed turn. Throws an HttpError BEFORE anything is written (the route answers it as JSON). */
  async function open(user, convId, b = {}, sink, { onNew = () => {} } = {}) {
    const c = await perms.ownConversation(user.id, convId);
    const rid = conversations.cleanRid(b.requestId);
    if (!rid) throw fail(400, "bad_request", "معرّف الطلب مفقود");
    const key = keyOf(user.id, rid);
    const live = runs.get(key);
    if (live) { if (live.conv !== c.id) throw fail(409, "duplicate_request", "هذا المعرّف لطلب آخر."); return attach(live, sink); }
    const um = await db.get("SELECT * FROM ai_messages WHERE user_id=$1 AND request_id=$2 AND role='user'", [user.id, rid]);
    if (um) { if (um.conversation_id !== c.id) throw fail(409, "duplicate_request", "هذا المعرّف لطلب آخر."); const again = runs.get(key); return again ? attach(again, sink) : replay(user.id, um, sink); }
    const prep = await conversations.prepareSend(user, c, b);
    // every refusal that needs no provider call (Plus, vault, connection, relink, retired / unavailable model) answers here as JSON,
    // before the stream opens and before anything is stored — exactly like the plain route
    const prepared = await router.prepare(user, { feature: "chat", connectionId: prep.connectionId, model: prep.model || undefined, messages: prep.messages, attachments: prep.files });
    onNew(); // rate limit: only a NEW request counts (a reconnect never does)
    const again = runs.get(key); if (again) return attach(again, sink); // a parallel POST with the same id got here first
    if (busy.has(c.id)) throw fail(409, "busy", "يُكتب رد في هذه المحادثة الآن. انتظره أو أوقفه أولاً.");
    // ---- from here on no await before the run is registered: one run per id and per conversation, even for simultaneous taps ----
    let finish; const finished = new Promise((r) => { finish = r; });
    const run = { key, rid, uid: user.id, conv: c.id, text: "", phase: "thinking", meta: null, subs: new Set(), ac: new AbortController(), finished, cancelled: false };
    runs.set(key, run); busy.set(c.id, key);
    const done = attach(run, sink);
    execute(user, c, run, prep, prepared).catch((e) => { logger.warn?.("ai-core stream failed", { err: e?.message }); })
      .finally(() => { runs.delete(key); if (busy.get(c.id) === key) busy.delete(c.id); for (const s of run.subs) { try { s.end(); } catch { /* closed */ } } run.subs.clear(); finish(); });
    return done;
  }

  async function execute(user, c, run, prep, prepared) {
    const t1 = now(), um = newId("aimsg");
    await db.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at,request_id,status) VALUES($1,$2,$3,'user',$4,NULL,0,0,$5,$6,'pending')", [um, c.id, user.id, prep.content, t1, run.rid]);
    // v2.191: the attachments are tied to this user message before the provider is called; one already taken by another send → stop here
    if (prepared.planned?.length && !(await attachments.claim(user.id, prepared.planned, um, c.id))) {
      await attachments.release(user.id, um);
      await db.run("UPDATE ai_messages SET status='failed', error_code='attachment_used' WHERE id=$1 AND user_id=$2", [um, user.id]);
      emit(run, "error", { code: "attachment_used", message: attachments.MSG.attachment_used, remedy: null, partial: false });
      return;
    }
    let out;
    try {
      out = await router.stream(user, { feature: "chat", connectionId: prep.connectionId, model: prep.model || undefined, messages: prep.messages }, {
        requestId: run.rid, signal: run.ac.signal, prepared,
        onStart: (meta) => { run.meta = meta; emit(run, "start", { requestId: run.rid, conversation: run.conv, ...meta }); emit(run, "state", { phase: "thinking" }); },
        onPhase: (ph) => { if (ph === "thinking" && run.phase !== "thinking" && !run.text) { run.phase = "thinking"; emit(run, "state", { phase: "thinking" }); } },
        onDelta: (d) => {
          if (run.text.length >= MAX_REPLY) return;
          const piece = d.slice(0, MAX_REPLY - run.text.length); run.text += piece;
          if (run.phase !== "generating") { run.phase = "generating"; emit(run, "state", { phase: "generating" }); }
          emit(run, "delta", { t: piece });
        }
      });
    } catch (e) { // refused before the provider was called (Plus, connection, model…): nothing was sent, nothing is logged
      if (prepared.planned?.length) await attachments.release(user.id, um).catch(() => { });
      await db.run("UPDATE ai_messages SET status='failed', error_code=$1 WHERE id=$2 AND user_id=$3", [String(e?.code || "server_error").slice(0, 40), um, user.id]);
      emit(run, "error", { code: e?.code || "server_error", message: e?.status && e.status < 500 ? e.message : null, remedy: e?.details?.remedy || null, partial: false, ...(e?.details?.href ? { href: e.details.href } : {}) });
      return;
    }
    const text = String(out.text || "").slice(0, MAX_REPLY);
    const st = out.outcome === "completed" ? "complete" : out.outcome === "cancelled" ? "cancelled" : out.outcome === "partial" ? "partial" : "failed";
    const t2 = new Date(Math.max(Date.parse(now()), Date.parse(t1) + 1)).toISOString(), am = text ? newId("aimsg") : null;
    await db.tx(async (t) => {
      await t.run("UPDATE ai_messages SET status=$1, error_code=$2, input_tokens=$3 WHERE id=$4 AND user_id=$5", [text ? "complete" : st === "cancelled" ? "cancelled" : "failed", text ? null : out.error?.code || null, out.usage?.in || 0, um, user.id]);
      if (am) await t.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at,request_id,status,error_code) VALUES($1,$2,$3,'assistant',$4,$5,0,$6,$7,$8,$9,$10)",
        [am, c.id, user.id, text, out.model, out.usage?.out || 0, t2, run.rid, st, st === "partial" ? out.error?.code || "provider_error" : null]);
      await t.run("UPDATE ai_conversations SET updated_at=$1, connection_id=COALESCE(connection_id,$2), provider_id=COALESCE(provider_id,$3), model_key=COALESCE(model_key,$4), title=COALESCE(title,$5) WHERE id=$6 AND user_id=$7",
        [t2, out.connectionId, out.provider, out.requestedModel || out.model, prep.content.slice(0, 60), c.id, user.id]);
    });
    const reply = am ? { id: am, role: "assistant", content: text, model: out.model, createdAt: t2, status: st, requestedModel: out.requestedModel || null, actualModel: out.actualModel || null,
      routed: !!out.routed, usage: out.usage || null, streamed: !!out.streamed, ...(out.reported ? { cost: out.reported } : {}) } : null;
    if (st === "complete" || (st === "cancelled" && reply)) emit(run, "done", { reply, ...(out.estimate ? { estimate: out.estimate } : {}) });
    else if (st === "cancelled") emit(run, "done", { reply: null, cancelled: true });
    else emit(run, "error", { ...(out.error || { code: "provider_error" }), partial: !!reply, ...(reply ? { reply } : {}) });
  }

  /** the member pressed stop: abort THEIR request (only their own id finds anything) */
  async function cancel(user, rid) {
    rid = conversations.cleanRid(rid);
    if (!rid) throw fail(400, "bad_request", "معرّف الطلب مفقود");
    const run = runs.get(keyOf(user.id, rid));
    if (run) { run.cancelled = true; run.ac.abort(); return { ok: true, cancelled: true }; }
    const um = await db.get("SELECT status FROM ai_messages WHERE user_id=$1 AND request_id=$2 AND role='user'", [user.id, rid]);
    if (!um) throw fail(404, "not_found", "لا يوجد طلب بهذا المعرّف");
    return { ok: true, cancelled: false, finished: true };
  }
  const active = () => runs.size;
  return { open, cancel, active };
};
