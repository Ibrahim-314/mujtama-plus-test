/* v2.187 «مساعد بلس» — one chat that knows the app + the ✨ page tools (POST /api/assistant/chat, /api/assistant/tool,
 * GET /api/assistant/chat/state). Stub providers only (server/test/ai-stubs.js style; no real key).
 * Covers: pure helpers (dialect tokens, link stripping, citations, history, quiz), honesty (no provider → 503 not_configured
 * «مساعد بلس غير مفعّل بعد», state available:false), 402 + upsell for a non-subscriber while Plus is on sale, Plus chat with
 * server-side retrieval over posts / communities / jobs / courses / app pages (only real hrefs; invented links and unknown
 * citations dropped; private content never sent), Arabic-first system prompt with Saudi dialect + English replies, model
 * failure → the found items as a list, page tools (public only, 409 private_content, paid lesson refused, quiz, writing modes),
 * rate limit, and the AI Hub free allowance path (counted, 429 free_limit). */
"use strict";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const PA = require("../lib/plus-assistant");

const seen = []; // every message list the Plus stub received
let mode = "good";
const stub = {
  name: "stub", private: true, model: "stub-chat", canEmbed: false,
  async chat(messages) {
    seen.push(messages);
    const sys = messages[0].content, user = messages[messages.length - 1].content;
    if (mode === "down") throw Object.assign(new Error("provider 500"), { status: 500 });
    if (/ثلاثة ردود/.test(sys)) return { text: JSON.stringify({ replies: ["شكراً على المشاركة https://x.example", "فكرة جميلة"] }), costMicros: 1 };
    if (/اختباراً قصيراً/.test(user)) return { text: JSON.stringify({ quiz: [{ q: "ما أول لغة؟", options: ["بايثون", "كوبول", "فورتران"], answer: 0 }, { q: "سؤال ناقص", options: ["أ"], answer: 0 }] }), costMicros: 1 };
    if (/لخّص|اشرح|نصائح عملية/.test(user)) return { text: "• نقطة أولى\n• شاهد [هنا](https://evil.example) و #/admin", costMicros: 1 };
    if (/مساعد بلس/.test(sys) && /نتائج البحث في التطبيق/.test(user)) {
      const en = /reply in English/.test(sys);
      return { text: JSON.stringify({ reply: (en ? "Found it [s1], see https://phish.example and #/admin" : "لقيت لك [s1] وكمان [s99] شوف https://phish.example و [الرابط](#/wallet)"), cites: ["s1", "s42"] }), costMicros: 2 };
    }
    return { text: "✓ " + user, costMicros: 1 };
  }
};

let H, admin, sara, bob, kid;
const db = () => H.app.ctx.db;
const P = {};
const mk = async (Hx, handle) => {
  Hx.app.ctx.rl.w.clear();
  const c = new Hx.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await Hx.app.ctx.db.run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * 864e5).toISOString(), c.id]);
  return c;
};
const post = async (c, text, extra = {}) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", "/api/posts", { text, ...extra }); assert.equal(r.status, 200, r.error); return r.post.id; };
const at = new Date().toISOString();

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { env: { AI_PROVIDER_MONTHLY_USD: "5" }, jobs: false },
    translateOpts: { env: {} }, assistantOpts: { jobs: false, env: {} }, aihubOpts: { env: { AIHUB_SEAL_KEY: "test-seal" } } });
  admin = await mk(H, "pa_admin"); sara = await mk(H, "pa_sara"); bob = await mk(H, "pa_bob"); kid = await mk(H, "pa_kid");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  P.code = await post(bob, "تعلم البرمجة بلغة بايثون خطوة بخطوة هو أفضل طريق لبدء مسيرتك في التقنية");
  P.priv = await post(sara, "خطة البرمجة السرية للمتابعين فقط بايثون", { visibility: "followers" });
  await db().run("INSERT INTO communities(id,name,descr,topic,type,owner,created_at) VALUES('cm_py','مجتمع مبرمجي بايثون','نتعلم البرمجة بلغة بايثون معاً','dev','public',$1,$2)", [bob.id, at]);
  await db().run("INSERT INTO communities(id,name,descr,topic,type,owner,created_at) VALUES('cm_sec','مجتمع بايثون الخاص','برمجة بايثون سرية','dev','private',$1,$2)", [bob.id, at]);
  await db().run("INSERT INTO jobs(id,poster_id,kind,title,body,category,mode,pay_type,status,created_at,updated_at,published_at) VALUES('jb_py',$1,'job','مطور بايثون في جدة','نبحث عن مطور بايثون للعمل على منصة تعليمية، خبرة سنتين في البرمجة','tech','remote','fixed','open',$2,$2,$2)", [bob.id, at]);
  await db().run("INSERT INTO jobs(id,poster_id,kind,title,body,category,mode,pay_type,status,created_at,updated_at,published_at) VALUES('jb_rev',$1,'job','وظيفة بايثون قيد المراجعة','نص الإعلان قيد المراجعة بايثون برمجة','tech','remote','fixed','review',$2,$2,$2)", [bob.id, at]);
  await db().run("INSERT INTO courses(id,community_id,author,title,subtitle,descr,status,access,created_at,updated_at,published_at) VALUES('co_py','cm_py',$1,'دورة بايثون للمبتدئين','من الصفر','<p>تعلم أساسيات البرمجة بلغة بايثون</p>','published','free',$2,$2,$2)", [bob.id, at]);
  await db().run("INSERT INTO courses(id,community_id,author,title,subtitle,descr,status,access,created_at,updated_at,published_at) VALUES('co_paid','cm_py',$1,'دورة بايثون المتقدمة','مدفوعة','محتوى مدفوع','published','paid',$2,$2,$2)", [bob.id, at]);
  await db().run("INSERT INTO course_modules(id,course_id,title,position,created_at) VALUES('cmo1','co_py','الوحدة الأولى',1,$1),('cmo2','co_paid','الوحدة',1,$1)", [at]);
  await db().run("INSERT INTO course_lessons(id,course_id,module_id,title,kind,body,minutes,position,status,created_at,updated_at) VALUES('ls_free','co_py','cmo1','المتغيرات في بايثون','text','<p>المتغير اسم يشير إلى قيمة في الذاكرة</p>',5,1,'published',$1,$1),('ls_paid','co_paid','cmo2','درس مدفوع','text','سر المهنة',5,1,'published',$1,$1)", [at]);
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); mode = "good"; });

test("pure helpers: dialect tokens, app pages, link stripping, citations, history, quiz", () => {
  const t = PA.toks("ابغى وظايف برمجة في جدة، وش عندكم؟ كورسات بايثون");
  for (const w of ["وظايف", "وظيفه", "برمجه", "دورات", "بايثون"]) assert.ok(t.includes(w), w);
  for (const w of ["ابغي", "وش", "في", "عندكم"]) assert.ok(!t.includes(w), "filler " + w);
  assert.deepEqual(PA.appPages("ابي وظيفة").map((p) => p.href), ["#/jobs"]);
  assert.deepEqual(PA.appPages("how do I change the language").map((p) => p.href), ["#/settings"]);
  assert.equal(PA.stripLinks("اقرأ [هذا](https://a.b/c) ثم https://x.y/z و www.q.com و #/admin/x."), "اقرأ هذا ثم و و .");
  const r = PA.cleanReply(JSON.stringify({ reply: "شوف [s1] و [s9]", cites: ["s2", "s7"] }), new Set(["s1", "s2"]));
  assert.equal(r.text, "شوف [s1] و"); assert.deepEqual(r.cites.sort(), ["s1", "s2"]);
  assert.equal(PA.cleanReply("نص عادي بدون JSON", new Set()).text, "نص عادي بدون JSON");
  assert.equal(PA.cleanHistory([{ role: "user", content: "a" }, { role: "assistant", content: "b" }]), null, "last must be the user's");
  const h = PA.cleanHistory([{ role: "assistant", content: "hi" }, { role: "system", content: "x" }, ...Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i })), { role: "user", content: "y".repeat(5000) }]);
  assert.ok(h.length <= 8 && h[0].role === "user" && h[h.length - 1].content.length === 1000);
  assert.deepEqual(PA.cleanQuiz(JSON.stringify({ quiz: [{ q: "س", options: ["أ", "ب"], answer: 1 }, { q: "", options: ["أ", "ب"], answer: 0 }, { q: "ج", options: ["أ", "ب"], answer: 5 }] })), [{ q: "س", options: ["أ", "ب"], answer: 1 }]);
  assert.match(PA.SYSTEM, /اللهجة السعودية/); assert.match(PA.SYSTEM, /بلغة آخر رسالة/); assert.match(PA.SYSTEM, /لا تكتب أي رابط/);
  assert.ok(!/#593B8B|#8A348E|#FBB44A|#252525/i.test(JSON.stringify(PA)), "no Pi palette");
});

test("honesty: no provider → state available:false + 503 not_configured «مساعد بلس غير مفعّل بعد» (chat and tools)", async () => {
  H.app.ctx.services.assistant.setProvider(null);
  assert.equal((await new H.Client().req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "مرحبا" }] })).status, 401);
  const st = await sara.req("GET", "/api/assistant/chat/state");
  assert.equal(st.status, 200); assert.equal(st.available, false); assert.equal(st.note, "مساعد بلس غير مفعّل بعد"); assert.equal(st.name, "مساعد بلس");
  assert.ok(st.transparency.actions.some((a) => a.key === "chat"));
  const r = await sara.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "ابغى وظايف بايثون" }] });
  assert.equal(r.status, 503); assert.equal(r.code, "not_configured"); assert.equal(r.error, "مساعد بلس غير مفعّل بعد");
  const t = await sara.req("POST", "/api/assistant/tool", { tool: "summarize", kind: "post", id: P.code });
  assert.equal(t.status, 503); assert.equal(t.code, "not_configured");
  // a subscriber is told the same (nothing can answer) — no silent failure
  await H.app.ctx.services.ai.grant(admin, { user: bob.handle, days: 30 });
  const b = await bob.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "مرحبا" }] });
  assert.equal(b.code, "not_configured");
  assert.equal((await sara.req("POST", "/api/assistant/chat", { messages: [] })).status, 400);
});

test("non-subscriber while Plus is on sale → 402 subscription_required with the upsell", async () => {
  H.app.ctx.services.assistant.setProvider(stub);
  const st = await sara.req("GET", "/api/assistant/chat/state");
  assert.equal(st.available, false); assert.equal(st.sellable, true);
  const r = await sara.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "مرحبا" }] });
  assert.equal(r.status, 402); assert.equal(r.code, "subscription_required");
});

test("Plus chat: server-side retrieval (posts, communities, jobs, courses, app pages), only real links, dialect + Arabic-first prompt", async () => {
  H.app.ctx.services.assistant.setProvider(stub); seen.length = 0;
  const st = await bob.req("GET", "/api/assistant/chat/state");
  assert.equal(st.available, true); assert.equal(st.via, "plus");
  const r = await bob.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "السلام عليكم" }, { role: "assistant", content: "وعليكم السلام" }, { role: "user", content: "ابغى وظيفة أو كورس بايثون، وش عندكم؟" }] });
  assert.equal(r.status, 200, r.error); assert.equal(r.via, "plus"); assert.equal(r.lang, "ar"); assert.equal(r.grounded, "model");
  assert.ok(!/https?:|#\//.test(r.reply), "no link in the model text: " + r.reply);
  assert.ok(!/\[s99\]/.test(r.reply), "unknown citation dropped");
  const kinds = new Set(r.sources.map((s) => s.kind));
  for (const k of ["post", "community", "job", "course", "page"]) assert.ok(kinds.has(k), "source kind " + k + " " + JSON.stringify(r.sources.map((s) => s.kind)));
  for (const s of r.sources) assert.match(s.href, /^#\/(post|c|job|course)\/[\w%-]+$|^#\/(jobs|courses|communities|explore|search|messages|membership|aihub|settings|notifications|studio|security|help|wallet)$/, s.href);
  assert.ok(r.sources.some((s) => s.href === "#/post/" + P.code)); assert.ok(r.sources.some((s) => s.href === "#/c/cm_py")); assert.ok(r.sources.some((s) => s.href === "#/job/jb_py")); assert.ok(r.sources.some((s) => s.href === "#/course/co_py"));
  assert.ok(!r.sources.some((s) => s.href === "#/c/cm_sec" || s.href === "#/job/jb_rev" || s.href === "#/post/" + P.priv), "private / unpublished never listed");
  assert.deepEqual(r.sources.filter((s) => s.cited).map((s) => s.id), ["s1"], "only existing citations");
  assert.equal(r.sources.length, new Set(r.sources.map((s) => s.id)).size);
  const msgs = seen[seen.length - 1];
  assert.match(msgs[0].content, /اللهجة السعودية/); assert.equal(msgs[1].content, "السلام عليكم"); assert.equal(msgs[2].role, "assistant");
  const all = msgs.map((m) => m.content).join("\n");
  assert.ok(!all.includes("السرية للمتابعين"), "followers-only post never sent"); assert.ok(!all.includes("قيد المراجعة"), "unpublished job never sent"); assert.ok(!all.includes("سرية"), "private community never sent");
  const u = await db().get("SELECT requests FROM ai_usage WHERE user_id=$1 AND feature='assistant'", [bob.id]);
  assert.ok(Number(u.requests) >= 1, "metered on the Plus allowance");
});

test("English message → English reply instruction + lang en; model down → the found items as a list", async () => {
  H.app.ctx.services.assistant.setProvider(stub);
  const r = await bob.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "Any python jobs or courses?" }] });
  assert.equal(r.status, 200, r.error); assert.equal(r.lang, "en"); assert.match(seen[seen.length - 1][0].content, /reply in English/);
  assert.ok(!/https?:|#\//.test(r.reply));
  mode = "down";
  const d = await bob.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "دورة بايثون" }] });
  assert.equal(d.status, 200, d.error); assert.equal(d.grounded, "list"); assert.equal(d.reply, "هذا ما وجدته في التطبيق:"); assert.ok(d.sources.length && d.sources.every((s) => s.cited));
  const none = await bob.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "زززقق ثثثغغ" }] });
  assert.equal(none.status, 503); assert.equal(none.code, "provider_error");
});

test("page tools: public content only, paid lesson refused, quiz, fit tips, polite replies, writing modes", async () => {
  H.app.ctx.services.assistant.setProvider(stub);
  const s = await bob.req("POST", "/api/assistant/tool", { tool: "summarize", kind: "post", id: P.code });
  assert.equal(s.status, 200, s.error); assert.ok(s.text.includes("نقطة أولى")); assert.ok(!/https?:|#\//.test(s.text), s.text);
  const pr = await sara.req("POST", "/api/assistant/tool", { tool: "explain", kind: "post", id: P.priv });
  assert.ok([402, 409].includes(pr.status), "followers-only: refused before any call (" + pr.status + ")");
  const pr2 = await bob.req("POST", "/api/assistant/tool", { tool: "explain", kind: "post", id: P.priv });
  assert.ok([404, 409].includes(pr2.status));
  const fit = await bob.req("POST", "/api/assistant/tool", { tool: "fit", kind: "job", id: "jb_py" });
  assert.equal(fit.status, 200, fit.error); assert.ok(fit.text);
  assert.equal((await bob.req("POST", "/api/assistant/tool", { tool: "fit", kind: "job", id: "jb_rev" })).status, 404);
  const q = await bob.req("POST", "/api/assistant/tool", { tool: "quiz", kind: "lesson", id: "ls_free", lang: "ar" });
  assert.equal(q.status, 200, q.error); assert.deepEqual(q.quiz, [{ q: "ما أول لغة؟", options: ["بايثون", "كوبول", "فورتران"], answer: 0 }]);
  const paid = await bob.req("POST", "/api/assistant/tool", { tool: "explain", kind: "lesson", id: "ls_paid" });
  assert.equal(paid.status, 409); assert.equal(paid.code, "private_content");
  assert.ok(!seen.flat().some((m) => m.content.includes("سر المهنة")), "paid lesson never sent");
  const ce = await bob.req("POST", "/api/assistant/tool", { tool: "explain", kind: "course", id: "co_py" });
  assert.equal(ce.status, 200, ce.error);
  const rep = await bob.req("POST", "/api/assistant/tool", { tool: "reply", kind: "post", id: P.code });
  assert.equal(rep.status, 200, rep.error); assert.deepEqual(rep.suggestions, ["شكراً على المشاركة", "فكرة جميلة"]);
  const w = await bob.req("POST", "/api/assistant/tool", { tool: "polite", text: "ارسل لي الملف بسرعة" });
  assert.equal(w.status, 200, w.error); assert.match(w.text, /ارسل لي الملف بسرعة/);
  assert.equal((await bob.req("POST", "/api/assistant/tool", { tool: "hack", kind: "post", id: P.code })).status, 400);
  assert.equal((await bob.req("POST", "/api/assistant/tool", { tool: "quiz", kind: "post", id: P.code })).status, 400);
  assert.equal((await bob.req("POST", "/api/assistant/tool", { tool: "rephrase", text: "" })).status, 400);
});

test("rate limit: 12 chat / tool calls a minute per member", async () => {
  H.app.ctx.services.assistant.setProvider(stub);
  let last;
  for (let i = 0; i < 13; i++) last = await bob.req("POST", "/api/assistant/tool", { tool: "shorter", text: "نص قصير " + i });
  assert.equal(last.status, 429);
});

test("AI Hub free allowance: a non-subscriber chats on the free daily quota (counted, then 429 free_limit)", async () => {
  let calls = 0;
  const free = { label: "مجتمع بلس", async chat(messages) { calls++; if (/نتائج البحث/.test(messages[messages.length - 1].content)) assert.match(messages[0].content, /مساعد بلس[\s\S]*اللهجة السعودية/); return { text: JSON.stringify({ reply: "تفضل [s1] https://bad.example", cites: ["s1"] }), model: "free-m" }; } };
  const F = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false }, translateOpts: { env: {} },
    assistantOpts: { jobs: false, env: {} }, aihubOpts: { env: { AIHUB_SEAL_KEY: "test-seal", AIHUB_FREE_DAILY: "2" }, freeProvider: free } });
  try {
    const u = await mk(F, "pa_free");
    const st = await u.req("GET", "/api/assistant/chat/state");
    assert.equal(st.available, true); assert.equal(st.via, "free"); assert.equal(st.free.left, 2);
    F.app.ctx.rl.w.clear();
    const r = await u.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "وين القى الإعدادات؟" }] });
    assert.equal(r.status, 200, r.error); assert.equal(r.via, "free"); assert.equal(r.free.left, 1);
    assert.ok(!/https?:/.test(r.reply)); assert.equal(r.sources[0].href, "#/settings");
    const tl = await u.req("POST", "/api/assistant/tool", { tool: "shorter", text: "نص طويل نوعاً ما" });
    assert.equal(tl.status, 200, tl.error); assert.equal(tl.via, "free"); assert.equal(tl.free.left, 0);
    const over = await u.req("POST", "/api/assistant/chat", { messages: [{ role: "user", content: "مرحبا" }] });
    assert.equal(over.status, 429); assert.equal(over.code, "free_limit");
    assert.equal(calls, 2);
  } finally { await F.app.close(); }
});
