/* AI Core — Conversation Manager (v2.188). A member's AI conversations (ai_conversations) and their messages (ai_messages) are
 * stored on the server for that member only: every query carries user_id = the signed-in member, another member's id answers 404.
 * The member can delete a conversation (and its messages) at any time. Sending needs Plus + a connection (router). */
"use strict";
const MAX_LEN = 8000, HISTORY = 30;
module.exports = function createConversations({ db, router, perms, now, newId }) {
  const { fail } = perms;
  const view = (c) => ({ id: c.id, title: c.title || "محادثة جديدة", connectionId: c.connection_id || null, model: c.model_key || null, feature: c.feature, status: c.status, createdAt: c.created_at, updatedAt: c.updated_at });
  const msgView = (m) => ({ id: m.id, role: m.role, content: m.content, model: m.model_key || null, createdAt: m.created_at });
  const clean = (v) => (typeof v === "string" ? v.split(String.fromCharCode(0)).join("").trim() : "");
  async function list(uid, { limit = 50 } = {}) {
    return (await db.all("SELECT * FROM ai_conversations WHERE user_id=$1 AND status='active' ORDER BY updated_at DESC LIMIT $2", [uid, Math.min(100, Math.max(1, limit | 0))])).map(view);
  }
  async function create(user, b = {}) {
    let conn = null;
    if (b.connectionId) conn = await perms.ownConnection(user.id, b.connectionId);
    const at = now(), id = newId("aiconv"), title = clean(b.title).slice(0, 120) || null;
    await db.run("INSERT INTO ai_conversations(id,user_id,title,connection_id,model_key,feature,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'chat','active',$6,$6)", [id, user.id, title, conn?.id || null, null, at]);
    return view(await perms.ownConversation(user.id, id));
  }
  async function get(uid, id) {
    const c = await perms.ownConversation(uid, id);
    const msgs = await db.all("SELECT * FROM ai_messages WHERE conversation_id=$1 AND user_id=$2 ORDER BY created_at, id LIMIT 500", [c.id, uid]);
    return { ...view(c), messages: msgs.map(msgView) };
  }
  async function remove(user, id) {
    const c = await perms.ownConversation(user.id, id);
    await db.tx(async (t) => { await t.run("DELETE FROM ai_messages WHERE conversation_id=$1 AND user_id=$2", [c.id, user.id]); await t.run("DELETE FROM ai_conversations WHERE id=$1 AND user_id=$2", [c.id, user.id]); });
    return { ok: true };
  }
  async function send(user, id, b = {}) {
    const c = await perms.ownConversation(user.id, id);
    const content = clean(b.content);
    if (!content) throw fail(400, "bad_request", "اكتب رسالتك أولاً");
    if (content.length > MAX_LEN) throw fail(413, "too_long", "الرسالة طويلة جداً");
    const hist = (await db.all("SELECT role, content FROM ai_messages WHERE conversation_id=$1 AND user_id=$2 ORDER BY created_at DESC, id DESC LIMIT $3", [c.id, user.id, HISTORY])).reverse();
    const out = await router.complete(user, { feature: "chat", connectionId: c.connection_id || b.connectionId || null, model: b.model, messages: [...hist.map((m) => ({ role: m.role, content: m.content })), { role: "user", content }] });
    const t1 = now(), t2 = new Date(Date.parse(t1) + 1).toISOString();
    const um = newId("aimsg"), am = newId("aimsg");
    await db.tx(async (t) => {
      await t.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at) VALUES($1,$2,$3,'user',$4,NULL,$5,0,$6)", [um, c.id, user.id, content, out.usage?.in || 0, t1]);
      await t.run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at) VALUES($1,$2,$3,'assistant',$4,$5,0,$6,$7)", [am, c.id, user.id, String(out.text).slice(0, 20000), out.model, out.usage?.out || 0, t2]);
      await t.run("UPDATE ai_conversations SET updated_at=$1, connection_id=COALESCE(connection_id,$2), model_key=$3, title=COALESCE(title,$4) WHERE id=$5 AND user_id=$6", [t2, out.connectionId, out.model, content.slice(0, 60), c.id, user.id]);
    });
    return { conversation: c.id, reply: { id: am, role: "assistant", content: out.text, model: out.model, createdAt: t2 }, provider: out.provider };
  }
  return { list, create, get, remove, send };
};
