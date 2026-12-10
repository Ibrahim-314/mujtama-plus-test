/* Phase 42 → v2.188 — AI assistant «المساعد الذكي» on the AI Core (BYOK). A stub provider plugged in through the AI Core registry
 * (server/test/ai-core-stub.js) records everything it receives, to prove that only public content / the member's own draft ever
 * leaves the server. v2.188 removed the app-key provider, the vector index, embeddings, app caps and metering.
 * Covers: gate (401, 402 plus_required without Plus, 409 no_connection with Plus but no connection), writing modes + validation,
 * usage recorded on the member's connection (ai_usage_records, no text), polite replies (public only: 409 private_content, 404
 * invisible), keyword search over public content (no AI call), cited Q&A (verification drops unsupported points → extractive
 * fallback), config / me / admin status, reindex → 410. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { coreOpts, linkStub } = require("./ai-core-stub");

const seen = []; // every string the provider received
let askMode = "good";
const stub = {
  async chat(messages) {
    const all = messages.map((m) => m.content).join("\n"); seen.push(all);
    const sys = messages[0].content, user = messages[messages.length - 1].content;
    if (/ثلاثة ردود/.test(sys + all)) return { text: JSON.stringify({ replies: ["شكراً على المشاركة المفيدة", "فكرة رائعة، أتفق معك", "شكراً على المشاركة المفيدة", "سؤال جميل"] }) };
    if (/أجب عن السؤال/.test(sys + all)) {
      const m = /\[s1\] ([^\n]+)/.exec(user);
      if (askMode === "bad") return { text: JSON.stringify({ points: [{ text: "سعر الاشتراك 999 دولار في المريخ", cites: ["s1"] }, { text: "x", cites: ["s9"] }] }) };
      return { text: JSON.stringify({ points: [{ text: m[1].split(/[.،]/)[0], cites: ["s1"] }] }) };
    }
    return { text: "✓ " + user };
  }
};

let H, admin, sara, bob, lina, noconn;
const db = () => H.app.ctx.db;
const P = {};
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * 864e5).toISOString(), c.id]);
  return c;
};
const post = async (c, text, extra = {}) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", "/api/posts", { text, ...extra }); assert.equal(r.status, 200, r.error); return r.post.id; };

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { env: {}, jobs: false }, ...coreOpts() });
  admin = await mk("as_admin"); sara = await mk("as_sara"); bob = await mk("as_bob"); lina = await mk("as_lina"); noconn = await mk("as_noconn");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  P.code = await post(bob, "تعلم البرمجة خطوة بخطوة هو أفضل طريق لبدء مسيرتك المهنية في التقنية. ابدأ بلغة بايثون ثم انتقل إلى الويب");
  P.food = await post(lina, "أفضل مطاعم المأكولات البحرية في جدة على الكورنيش، والسمك الطازج يومياً");
  P.priv = await post(bob, "سرّي للمتابعين فقط: خطة البرمجة الخاصة بي", { visibility: "followers" });
  H.app.ctx.rl.w.clear();
  const c = await lina.req("POST", "/api/comments", { post: P.food, text: "أنصح بمطعم السمك الطازج قرب الكورنيش" });
  assert.equal(c.status, 200, c.error); P.foodComment = c.comment?.id || (await db().get("SELECT id FROM comments WHERE post=$1", [P.food])).id;
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("gate: 401 signed out, 402 plus_required without Plus, 409 no_connection with Plus but no connection; config + me", async () => {
  assert.equal((await new H.Client().req("POST", "/api/assistant/write", { text: "x", mode: "improve" })).status, 401);
  const r = await sara.req("POST", "/api/assistant/write", { text: "نص", mode: "improve" });
  assert.equal(r.status, 402); assert.equal(r.code, "plus_required");
  await H.app.ctx.services.ai.grant({ id: admin.id }, { user: noconn.handle, days: 30 });
  const n = await noconn.req("POST", "/api/assistant/write", { text: "نص", mode: "improve" });
  assert.equal(n.status, 409); assert.equal(n.code, "no_connection");
  const cfg = await new H.Client().req("GET", "/api/assistant/config");
  assert.equal(cfg.byok, true); assert.equal(cfg.available, true); assert.equal(cfg.semantic, false); assert.ok(cfg.transparency.billing);
  const me = await noconn.req("GET", "/api/assistant/me");
  assert.equal(me.entitled, true); assert.equal(me.available, false);
  assert.equal(seen.length, 0, "nothing reached any provider");
  for (const u of [sara, bob, lina]) await linkStub(H, u, stub);
});

test("writing assistant: modes, validation, usage recorded on the member's own connection (no text)", async () => {
  for (const mode of ["rephrase", "improve", "shorter", "polite"]) {
    const r = await sara.req("POST", "/api/assistant/write", { text: "اريد ان اكتب منشور جميل", mode });
    assert.equal(r.status, 200, r.error); assert.equal(r.text, "✓ اريد ان اكتب منشور جميل"); assert.equal(r.ai, true); assert.equal(r.provider, "stub");
  }
  assert.equal((await sara.req("POST", "/api/assistant/write", { text: "x", mode: "hack" })).status, 400);
  assert.equal((await sara.req("POST", "/api/assistant/write", { text: "", mode: "improve" })).status, 400);
  const u = await db().get("SELECT COUNT(*) AS n FROM ai_usage_records WHERE user_id=$1 AND feature='assistant'", [sara.id]);
  assert.equal(Number(u.n), 4);
  const cols = (await db().all("SELECT * FROM ai_usage_records WHERE user_id=$1", [sara.id])).flatMap((x) => Object.values(x).map(String));
  assert.ok(!cols.some((c) => c.includes("منشور جميل")), "no text in usage records");
});

test("polite replies: public content only (409 private_content), invisible → 404", async () => {
  const r = await sara.req("POST", "/api/assistant/replies", { kind: "post", id: P.code, draft: "حلو" });
  assert.equal(r.status, 200, r.error); assert.deepEqual(r.suggestions, ["شكراً على المشاركة المفيدة", "فكرة رائعة، أتفق معك", "سؤال جميل"]);
  assert.equal((await sara.req("POST", "/api/assistant/replies", { kind: "comment", id: P.foodComment })).status, 200);
  assert.equal((await sara.req("POST", "/api/assistant/replies", { kind: "post", id: P.priv })).status, 404, "sara cannot see it");
  const own = await bob.req("POST", "/api/assistant/replies", { kind: "post", id: P.priv });
  assert.equal(own.status, 409); assert.equal(own.code, "private_content");
  assert.equal((await sara.req("POST", "/api/assistant/replies", { kind: "message", id: "x" })).status, 400, "messages are never read");
  assert.ok(!seen.some((s) => s.includes("سرّي")), "private post text never reached the provider");
});

test("keyword search (no AI call) + cited Q&A with verification fallback; deleted posts skipped", async () => {
  const before = seen.length;
  const s = await sara.req("POST", "/api/assistant/search", { q: "مطاعم السمك الطازج في جدة" });
  assert.equal(s.status, 200, s.error); assert.equal(s.store, "keyword"); assert.equal(s.ai, false);
  assert.equal(s.items[0].postId, P.food); assert.ok(s.items[0].href === "#/post/" + P.food && s.items[0].score > 0);
  assert.ok(!s.items.some((x) => x.postId === P.priv));
  assert.equal(seen.length, before, "search never calls a provider");
  const a = await sara.req("POST", "/api/assistant/ask", { q: "كيف أبدأ تعلم البرمجة؟" });
  assert.equal(a.status, 200, a.error); assert.equal(a.grounded, "model");
  assert.equal(a.points.length, 1); assert.deepEqual(a.points[0].cites, ["s1"]);
  assert.equal(a.sources[0].postId, P.code); assert.equal(a.sources[0].cited, true); assert.match(a.points[0].text, /تعلم البرمجة/);
  askMode = "bad";
  const b = await sara.req("POST", "/api/assistant/ask", { q: "كيف أبدأ تعلم البرمجة؟" });
  assert.equal(b.status, 200); assert.equal(b.grounded, "extractive", "unsupported numbers / unknown citations are dropped");
  assert.ok(!b.points.some((p) => /999/.test(p.text))); assert.ok(b.points.length >= 1);
  askMode = "good";
  assert.ok(!seen.some((x) => x.includes("سرّي")), "followers-only content never sent");
  H.app.ctx.rl.w.clear();
  assert.equal((await lina.req("DELETE", "/api/posts/" + P.food)).status, 200);
  const s2 = await sara.req("POST", "/api/assistant/search", { q: "مطاعم السمك الطازج في جدة" });
  assert.ok(!s2.items.some((x) => x.postId === P.food));
  const none = await sara.req("POST", "/api/assistant/ask", { q: "ما هو الطقس على المريخ؟" });
  assert.equal(none.status, 200); if (!none.points.length) assert.match(none.note, /لم أجد/);
});

test("admin: status (BYOK, no app provider); the vector reindex is gone (410)", async () => {
  assert.equal((await sara.req("GET", "/api/admin/assistant/status")).status, 403);
  const s = await admin.req("GET", "/api/admin/assistant/status");
  assert.equal(s.status, 200); assert.equal(s.byok, true); assert.equal(s.provider, null);
  assert.equal((await admin.req("POST", "/api/admin/assistant/reindex", {})).status, 410);
});
