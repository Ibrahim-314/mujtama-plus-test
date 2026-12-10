/* «أدوات الذكاء في التطبيق» (v2.114 → v2.188). Until v2.187 this file was «مركز الذكاء» v2.77 (linking, sealing, the app's free daily
 * allowance, the hub chat). v2.188 «Mujtama+ AI Core» moved all of that into server/ai-core (BYOK vault, connections, router,
 * conversations); this file keeps ONLY the app's AI tools, now running through ctx.aiCore.router on the member's OWN connection:
 *   POST /api/aihub/studio     creator-studio tools (titles/description/hashtags, repurpose, pre-publish check, insights, comments, ideas)
 *   GET|POST /api/aihub/brief  «نشرتك الذكية» in «فاتك اليوم»; POST /api/aihub/brief/ask «اسأل عن يومك»; POST /api/aihub/trend «ليش رائج؟»
 *   POST /api/aihub/search     «البحث الذكي»; POST /api/aihub/messages (catchup, replies, rewrite, extract, safety); POST /api/aihub/community
 * Gate (AI Core): active Plus (402 plus_required) + vault configured (503) + a connection (409 no_connection). No app key, no free
 * allowance, nothing app-paid. Removed with v2.188: the translate tools (studio + messages, owner's order) → 410 gone.
 * Old v2.77 endpoints (GET /api/aihub, links, oauth start, prefs, chat, /api/admin/aihub) answer 410 gone with { moved }; the old
 * OAuth callback redirects to #/aihub. Privacy: no message text is stored by these tools; only request counts (ai_usage_records). */
const { E, HttpError } = require("../lib/core");
const AR = require("../lib/arabic");
const MSG_SAFETY = require("../lib/msg-safety");

/** @param {any} ctx @param {any} [opts] */
module.exports = (ctx, opts = {}) => {
  const { db, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
  const nowIso = () => new Date().toISOString();
  const gone = () => { throw fail(410, "gone", "انتقلت هذه الخدمة إلى مركز الذكاء الجديد", { moved: "/api/ai-core", href: "#/aihub" }); };
  /** one AI call on the member's own connection for `feature` (AI Core Model Router) */
  async function run(user, messages, o = {}) {
    const out = await ctx.aiCore.router.complete(user, { feature: o.feature || "chat", messages, system: o.system, maxTokens: o.maxTokens });
    return { text: out.text, provider: out.provider, model: out.model || null };
  }

  /* ---------- v2.114 «مساعد الاستوديو» — creator-studio AI tools, powered by this hub (same accounts, allowance, privacy) ---------- */
  const ST_SYS = "أنت مساعد منشئي محتوى داخل «مجتمع بلس» (شبكة اجتماعية عربية). تكتب بالعربية الفصحى المبسطة إلا إذا كان النص بالإنجليزية. كن عملياً ومختصراً. لا تختلق أرقاماً أو حقائق. أعد JSON صالحاً فقط بلا أي نص قبله أو بعده.";
  const ST_TOOLS = {
    meta: { max: 900, ask: (t, lang) => `اقرأ مسودة المنشور التالية واقترح لها (${lang === "en" ? "بالإنجليزية" : "بلغة المسودة"}):\n- titles: 3 عناوين جذابة صادقة (كل عنوان ≤ 70 حرفاً، بلا مبالغة أو طُعم نقرات)\n- description: وصف قصير واضح (≤ 220 حرفاً)\n- hashtags: 5 إلى 8 هاشتاقات مناسبة تبدأ بـ # بلا مسافات\nأعد: {"titles":[...],"description":"...","hashtags":[...]}\n\nالمسودة:\n"""${t}"""` },
    repurpose: { max: 1400, ask: (t, lang, to) => ({
      thread: `حوّل المنشور التالي إلى سلسلة من 3 إلى 6 أجزاء قصيرة متتابعة (كل جزء ≤ 280 حرفاً)، الأول يشد الانتباه والأخير يختم بسؤال أو دعوة للتفاعل. حافظ على المعنى ولا تضف معلومات جديدة.\nأعد: {"parts":["...","..."]}`,
      story: `حوّل المنشور التالي إلى نص قصة قصيرة تُعرض على الشاشة (≤ 120 حرفاً) مع سطر دعوة قصير.\nأعد: {"text":"..."}`,
      clip: `حوّل المنشور التالي إلى نص مقطع قصير مدته 30 ثانية تقريباً: افتتاحية قوية، ثلاث نقاط، خاتمة. اكتبه كنص يُقرأ بصوت.\nأعد: {"text":"..."}`,
      summary: `لخّص المنشور التالي في منشور قصير واضح (≤ 280 حرفاً) يحافظ على الفكرة الأساسية.\nأعد: {"text":"..."}`
    }[to] + `\n\nالمنشور:\n"""${t}"""`) },
    check: { max: 900, ask: (t) => `راجع مسودة المنشور التالية قبل النشر وأعد ملاحظات عملية:\n- score: من 0 إلى 100 لجاهزية النشر\n- issues: قائمة {"kind":"spelling|clarity|tone|sensitive|privacy|length","note":"...","fix":"..."} (فقط المشكلات الحقيقية، بحد أقصى 6)\n- safe: false إذا فيه إساءة أو تحريض أو معلومات شخصية حساسة (رقم جوال، عنوان، هوية) أو ادعاءات طبية/مالية مضللة\n- improved: نسخة محسّنة من النص بنفس المعنى\nأعد: {"score":0,"safe":true,"issues":[],"improved":"..."}\n\nالمسودة:\n"""${t}"""` }
  };
  /* v2.115 Stage 2 «بعد النشر»: the server gathers the creator's own numbers/comments (never trusts the client), the model only explains them */
  const ST2 = {
    insights: { max: 900, ask: (facts) => `هذه أرقام منشئ محتوى خلال آخر ${facts.days} يوماً (JSON). اشرحها له بكلام بسيط كصديق خبير، واستخدم هذه الأرقام فقط ولا تخترع غيرها.\n- headline: جملة واحدة تلخّص وضعه\n- points: من 2 إلى 4 ملاحظات {"title":"...","detail":"..."} تربط الأرقام بسببها المحتمل\n- actions: من 1 إلى 3 خطوات عملية قصيرة للأسبوع القادم\nأعد: {"headline":"...","points":[],"actions":[]}\n\nالأرقام:\n${JSON.stringify(facts)}` },
    comments: { max: 1400, ask: (facts) => `هذه تعليقات الجمهور على منشور «${facts.title}» (JSON، لكل تعليق id ونص). حلّلها لصاحب المنشور:\n- summary: جملة أو جملتان\n- mood: positive أو mixed أو negative\n- liked: حتى 3 أشياء أعجبت الناس\n- criticized: حتى 3 انتقادات (فارغة إن لم توجد)\n- questions: حتى 3 أسئلة تكررت أو تستحق رداً\n- replies: حتى 5 ردود مقترحة مهذبة وقصيرة باسم صاحب المنشور على التعليقات التي تستحق رداً (الأسئلة والانتقادات أولاً) {"id":"معرّف التعليق","reply":"..."}؛ لا تعد بشيء لا تعرفه ولا تطلب معلومات شخصية\nأعد: {"summary":"...","mood":"mixed","liked":[],"criticized":[],"questions":[],"replies":[]}\n\nالتعليقات:\n${JSON.stringify(facts.comments)}` }
  };
  ST2.ideas = { max: 1300, ask: (facts) => `اقترح على منشئ المحتوى 5 أفكار منشورات لهذا الأسبوع مبنية على ما نجح عنده (JSON أدناه). إن لم يكن له منشورات سابقة فاقترح أفكار بداية عامة مناسبة لمجتمع عربي.\n- ideas: [{"title":"عنوان الفكرة","hook":"أول جملة مقترحة","format":"post|story|clip|thread|poll","why":"سبب قصير مرتبط بأرقامه"}]\nلا تخترع أرقاماً.\nأعد: {"ideas":[]}\n\nبياناته:\n${JSON.stringify(facts)}` };
  async function ideaFacts(user) {
    const o = await ctx.services.studio.overview(user, 90);
    return { topPosts: o.top.slice(0, 8).map((x) => ({ title: String(x.title || "").slice(0, 80), type: x.type, views: x.views, reactions: x.reactions, comments: x.comments })), engagementRatePct: o.engagementRate, followers: o.totals.followersTotal };
  }
  async function insightFacts(user) {
    const st = ctx.services.studio; if (!st) throw fail(503, "not_configured", "إحصائيات الاستوديو غير متاحة الآن");
    const o = await st.overview(user, 28);
    const wk = []; const v = o.daily.views; for (let i = 0; i < v.length; i += 7) wk.push(v.slice(i, i + 7).reduce((a, b) => a + b.value, 0));
    return { days: o.days, totals: o.totals, changeVsPreviousPeriodPct: o.deltas, engagementRatePct: o.engagementRate, viewsPerWeek: wk,
      sources: o.sources.slice(0, 4).map((x) => ({ from: x.label, sharePct: x.share })),
      topPosts: o.top.slice(0, 5).map((x) => ({ title: String(x.title || "").slice(0, 80), type: x.type, views: x.views, reactions: x.reactions, comments: x.comments })) };
  }
  async function commentFacts(user, postId) {
    const p = typeof postId === "string" && postId.length < 80 ? await db.get("SELECT id, author, title, text FROM posts WHERE id=$1", [postId]) : null;
    if (!p || p.author !== user.id) throw fail(404, "not_found", "اختر منشوراً من منشوراتك");
    const rows = await db.all("SELECT id, text FROM comments WHERE post=$1 AND status='published' AND author<>$2 ORDER BY created_at DESC LIMIT 60", [p.id, user.id]);
    return { post: p.id, title: String(p.title || p.text || "").slice(0, 80), comments: rows.map((r) => ({ id: r.id, text: String(r.text || "").slice(0, 300) })) };
  }
  function parseJSON(text) {
    const m = String(text || "").replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").match(/\{[\s\S]*\}/);
    try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
  }
  const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const list = (a, n, m) => (Array.isArray(a) ? a : []).map((x) => str(x, m)).filter(Boolean).slice(0, n);
  function shape2(tool, j, facts) {
    if (!j) throw fail(502, "bad_output", "لم يرجع النموذج تحليلاً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
    if (tool === "ideas") {
      const F = ["post", "story", "clip", "thread", "poll"];
      const ideas = (Array.isArray(j.ideas) ? j.ideas : []).slice(0, 5).map((x) => ({ title: str(x?.title, 100), hook: str(x?.hook, 280), format: F.includes(x?.format) ? x.format : "post", why: str(x?.why, 200) })).filter((x) => x.title);
      if (!ideas.length) throw fail(502, "bad_output", "لم يرجع النموذج تحليلاً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
      return { ideas };
    }
    if (tool === "insights") {
      const points = (Array.isArray(j.points) ? j.points : []).slice(0, 4).map((x) => ({ title: str(x?.title, 90), detail: str(x?.detail, 300) })).filter((x) => x.title || x.detail);
      const out = { headline: str(j.headline, 200), points, actions: list(j.actions, 3, 200) };
      if (!out.headline && !points.length) throw fail(502, "bad_output", "لم يرجع النموذج تحليلاً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
      return out;
    }
    const byId = new Map(facts.comments.map((c) => [c.id, c.text])), seen = new Set();
    const replies = (Array.isArray(j.replies) ? j.replies : []).filter((x) => byId.has(x?.id) && !seen.has(x.id) && seen.add(x.id)).slice(0, 5)
      .map((x) => ({ id: x.id, comment: byId.get(x.id), reply: str(x.reply, 500) })).filter((x) => x.reply);
    const out = { post: facts.post, title: facts.title, count: facts.comments.length, summary: str(j.summary, 400), mood: ["positive", "mixed", "negative"].includes(j.mood) ? j.mood : "mixed",
      liked: list(j.liked, 3, 200), criticized: list(j.criticized, 3, 200), questions: list(j.questions, 3, 200), replies };
    if (!out.summary && !replies.length) throw fail(502, "bad_output", "لم يرجع النموذج تحليلاً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
    return out;
  }
  function shape(tool, j, raw) {
    if (tool === "meta") {
      const titles = (Array.isArray(j?.titles) ? j.titles : []).map((x) => str(x, 90)).filter(Boolean).slice(0, 3);
      const hashtags = [...new Set((Array.isArray(j?.hashtags) ? j.hashtags : []).map((x) => "#" + str(x, 40).replace(/^#+/, "").replace(/\s+/g, "_")).filter((x) => x.length > 1))].slice(0, 8);
      const description = str(j?.description, 300);
      if (!titles.length && !description) throw fail(502, "bad_output", "لم يرجع النموذج اقتراحات مفهومة. أعد المحاولة أو جرّب نموذجاً آخر.");
      return { titles, description, hashtags };
    }
    if (tool === "repurpose") {
      const parts = list(j?.parts, 6, 400), text = str(j?.text, 3000);
      if (!parts.length && !text) throw fail(502, "bad_output", "لم يرجع النموذج نتيجة مفهومة. أعد المحاولة.");
      return parts.length ? { parts } : { text };
    }
    const KINDS = ["spelling", "clarity", "tone", "sensitive", "privacy", "length"];
    if (!j) throw fail(502, "bad_output", "لم يرجع النموذج مراجعة مفهومة. أعد المحاولة.");
    const score = Math.max(0, Math.min(100, Math.round(Number(j.score) || 0)));
    const issues = (Array.isArray(j.issues) ? j.issues : []).slice(0, 6).map((x) => ({ kind: KINDS.includes(x?.kind) ? x.kind : "clarity", note: str(x?.note, 240), fix: str(x?.fix, 240) })).filter((x) => x.note);
    return { score, safe: j.safe !== false, issues, improved: str(j.improved, 9000) };
  }
  async function studio(user, b) {
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const tool = String(b.tool || "");
    if (ST2[tool]) {
      if (!ctx.services.studio) throw fail(503, "not_configured", "إحصائيات الاستوديو غير متاحة الآن");
      const facts = tool === "insights" ? await insightFacts(user) : tool === "ideas" ? await ideaFacts(user) : await commentFacts(user, b.post);
      if (tool === "insights" && !facts.totals.views && !facts.topPosts.length) return { tool, empty: true, result: null, message: "انشر أول منشوراتك ثم عُد هنا لنشرح أرقامك" };
      if (tool === "comments" && !facts.comments.length) return { tool, empty: true, result: null, message: "لا تعليقات من الجمهور على هذا المنشور بعد" };
      const T2 = ST2[tool];
      const o2 = await run(user, [{ role: "user", content: T2.ask(facts) }], { feature: "studio", system: ST_SYS, maxTokens: T2.max, freeMax: T2.max });
      return { tool, result: shape2(tool, parseJSON(o2.text), facts), provider: o2.provider, via: o2.via || null, model: o2.model || null, free: o2.free || null };
    }
    if (tool === "translate") throw fail(410, "gone", "أُزيلت ميزة الترجمة الآلية"); // v2.188: translate removed (owner's order)
    const T = ST_TOOLS[tool]; if (!T) throw fail(400, "bad_request", "أداة غير معروفة");
    const text = typeof b.text === "string" ? b.text.trim() : "";
    if (text.length < 3) throw fail(400, "too_short", "اكتب نص المنشور أولاً (بضع كلمات على الأقل)");
    if (text.length > 6000) throw fail(413, "too_long", "النص طويل جداً لهذه الأداة (الحد 6000 حرف)");
    const lang = b.lang === "en" ? "en" : "ar";
    const to = ["thread", "story", "clip", "summary"].includes(b.to) ? b.to : "thread";
    const out = await run(user, [{ role: "user", content: T.ask(text.replace(/"""/g, "\"\"\""), lang, to) }], { feature: "studio", system: ST_SYS, maxTokens: T.max, freeMax: T.max });
    return { tool, result: shape(tool, parseJSON(out.text), out.text), provider: out.provider, via: out.via || null, model: out.model || null, free: out.free || null };
  }
  /* ---------- v2.117 «نشرتك الذكية» in «فاتك اليوم» — a sectioned brief of the viewer's last 24 h, every point cites its source posts ---------- */
  const BR_SYS = "أنت محرر نشرة يومية داخل «مجتمع بلس». تكتب بعربية بسيطة دافئة وموجزة. تلخّص فقط ما في المنشورات المعطاة، لا تخترع أخباراً أو أرقاماً أو أسماء، ولا تحكم على الأشخاص. أعد JSON صالحاً فقط.";
  const BR_KINDS = ["top", "people", "communities", "topics"];
  const briefCache = new Map(); // user → { hash, at, brief } (2 h)
  async function briefFacts(user) {
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const rk = ctx.services.ranking; if (!rk) throw fail(503, "not_configured", "الخلاصة غير متاحة الآن");
    const ids = (await rk.ranked(user, "for")).filter((x) => x.at > since).map((x) => x.id).slice(0, 40);
    if (!ids.length) return { posts: [] };
    const rows = await db.all(`SELECT p.id, p.author, p.title, p.text, p.community, u.name uname, c.name cname, (SELECT 1 FROM follows f WHERE f.src=$1 AND f.dst=p.author) fol FROM posts p JOIN users u ON u.id=p.author LEFT JOIN communities c ON c.id=p.community WHERE p.id IN (${ids.map((_, i) => "$" + (i + 2)).join(",")})`, [user.id, ...ids]);
    const by = new Map(rows.map((r) => [r.id, r]));
    const posts = ids.map((i) => by.get(i)).filter((p) => p && p.author !== user.id && String(p.text || p.title || "").trim().length > 8).slice(0, 24);
    return { posts: posts.map((p) => ({ id: p.id, by: p.uname, followed: !!p.fol, community: p.cname || null, text: String((p.title ? p.title + " — " : "") + (p.text || "")).replace(/\s+/g, " ").slice(0, 350) })) };
  }
  function shapeBrief(j, facts) {
    const ok = new Set(facts.posts.map((p) => p.id));
    if (!j) throw fail(502, "bad_output", "لم يرجع النموذج نشرة مفهومة. أعد المحاولة أو جرّب نموذجاً آخر.");
    const sections = (Array.isArray(j.sections) ? j.sections : []).filter((x) => BR_KINDS.includes(x?.kind)).map((x) => ({ kind: x.kind,
      items: (Array.isArray(x.items) ? x.items : []).map((it) => ({ text: str(it?.text, 320), cites: [...new Set((Array.isArray(it?.cites) ? it.cites : []).filter((c) => ok.has(c)))].slice(0, 3) })).filter((it) => it.text && it.cites.length).slice(0, 4) }))
      .filter((x) => x.items.length);
    const seen = new Set(); const uniq = sections.filter((x) => !seen.has(x.kind) && seen.add(x.kind));
    if (!uniq.length) throw fail(502, "bad_output", "لم يرجع النموذج نشرة مفهومة. أعد المحاولة أو جرّب نموذجاً آخر.");
    const used = new Set(uniq.flatMap((x) => x.items.flatMap((i) => i.cites)));
    return { headline: str(j.headline, 160), sections: uniq.sort((a, b) => BR_KINDS.indexOf(a.kind) - BR_KINDS.indexOf(b.kind)),
      sources: Object.fromEntries(facts.posts.filter((p) => used.has(p.id)).map((p) => [p.id, { by: p.by, community: p.community }])), count: facts.posts.length };
  }
  async function brief(user, b, make) {
    const facts = await briefFacts(user);
    const len = ["short", "normal", "long"].includes(b.len) ? b.len : "normal", tone = ["friendly", "neutral", "formal"].includes(b.tone) ? b.tone : "friendly";
    const hash = facts.posts.map((p) => p.id).join("|") + (make ? `#${len}.${tone}` : ""), hit = briefCache.get(user.id);
    const fresh = hit && (make ? hit.hash === hash : hit.hash.split("#")[0] === hash) && Date.now() - hit.at < 2 * 3600e3;
    if (!make || (fresh && !b.refresh)) return { brief: fresh ? hit.brief : null, generatedAt: fresh ? new Date(hit.at).toISOString() : null, available: facts.posts.length, cached: !!fresh };
    if (!facts.posts.length) return { brief: null, available: 0, empty: true, message: "لا جديد في آخر ٢٤ ساعة — أنت مطّلع على كل شيء" };
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const LEN = { short: "مختصرة جداً: قسمان على الأكثر، ونقطة أو نقطتان في كل قسم، وكل نقطة جملة واحدة قصيرة", normal: "متوسطة الطول", long: "مفصّلة: حتى 4 نقاط في كل قسم، وكل نقطة جملتان أو ثلاث فيها السياق" };
    const TONE = { friendly: "بنبرة ودّية خفيفة كأنك صديق يحكي له", neutral: "بنبرة محايدة إخبارية", formal: "بنبرة رسمية مهذبة" };
    const ask = `اجعل النشرة ${LEN[len]}، ${TONE[tone]}.\nهذه منشورات آخر ٢٤ ساعة التي تهم القارئ (JSON؛ followed=true يعني أنه يتابع الكاتب، community اسم المجتمع إن وجد). اكتب له نشرة يومية:\n- headline: جملة افتتاحية واحدة تلخّص يومه\n- sections: أقسام بهذا الترتيب عند توفر مادة لها فقط:\n  top = الأبرز اليوم (1-3 نقاط)، people = من الناس الذين يتابعهم (followed=true فقط، اذكر الاسم)، communities = في مجتمعاته (اذكر اسم المجتمع)، topics = مواضيع أخرى قد تهمه\n- كل نقطة {"text":"جملة أو جملتان","cites":["معرّفات المنشورات المصدر"]}، ولا تكرر المنشور نفسه في أكثر من قسم\nأعد: {"headline":"...","sections":[{"kind":"top","items":[]}]}\n\nالمنشورات:\n${JSON.stringify(facts.posts)}`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "digest", system: BR_SYS, maxTokens: 1600, freeMax: 1600 });
    const out = { ...shapeBrief(parseJSON(o.text), facts), len, tone }, at = Date.now();
    if (briefCache.size > 2000) briefCache.delete(briefCache.keys().next().value);
    briefCache.set(user.id, { hash, at, brief: out });
    return { brief: out, generatedAt: new Date(at).toISOString(), available: facts.posts.length, cached: false, provider: o.provider, via: o.via || null, model: o.model || null, free: o.free || null };
  }
  /* ---------- v2.118 «اسأل عن يومك» + «ليش رائج؟» — answers only from posts the viewer can see, each claim cites them ---------- */
  const cites = (arr, ok) => [...new Set((Array.isArray(arr) ? arr : []).filter((c) => ok.has(c)))].slice(0, 4);
  const srcMap = (posts, used) => Object.fromEntries(posts.filter((p) => used.has(p.id)).map((p) => [p.id, { by: p.by, community: p.community || null }]));
  async function askDay(user, b) {
    const q = str(b.q, 300); if (q.length < 2) throw E.bad("اكتب سؤالك");
    const facts = await briefFacts(user);
    if (!facts.posts.length) return { answer: "لا جديد في آخر ٢٤ ساعة لأسأل عنه — أنت مطّلع على كل شيء.", found: false, cites: [], sources: {} };
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const ask = `سؤال القارئ عن يومه: «${q}»\nأجب من هذه المنشورات فقط (آخر ٢٤ ساعة، JSON؛ followed=true يعني أنه يتابع الكاتب). إن لم تجد الجواب فيها قل ذلك بلطف ولا تخمّن، ولا تجب عن أشياء خارجها.\nأعد: {"answer":"جواب قصير واضح (1-4 جمل)","found":true|false,"cites":["معرّفات المنشورات التي اعتمدت عليها"]}\n\nالمنشورات:\n${JSON.stringify(facts.posts)}`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "digest", system: BR_SYS, maxTokens: 700, freeMax: 700 });
    const j = parseJSON(o.text), ok = new Set(facts.posts.map((p) => p.id));
    const answer = str(j?.answer, 700);
    if (!answer) throw fail(502, "bad_output", "لم يرجع النموذج جواباً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
    const c = cites(j.cites, ok), found = j.found !== false && c.length > 0;
    return { q, answer, found, cites: found ? c : [], sources: found ? srcMap(facts.posts, new Set(c)) : {}, provider: o.provider, model: o.model || null, free: o.free || null };
  }
  const whyCache = new Map(); // tag|post-ids → { at, out } (1 h). v2.140.2: shared by viewers who see the very same posts (the key is the visible set, so nobody gets a source they cannot see)
  async function whyTrend(user, b) {
    const tg = ctx.services.trends; if (!tg) throw fail(503, "not_configured", "الرائج غير متاح الآن");
    const raw = str(b.tag, 80).replace(/^#/, ""); if (!raw) throw E.bad("اختر وسماً");
    const d = await tg.detail(user, raw), since = Date.now() - 48 * 3600e3;
    const names = new Map((d.users || []).map((u) => [u.id, u.name]));
    const posts = (d.posts || []).filter((p) => !p.createdAt || new Date(p.createdAt).getTime() > since).filter((p) => String(p.text || p.title || "").trim().length > 8).slice(0, 20)
      .map((p) => ({ id: p.id, by: names.get(p.author) || "", text: String((p.title ? p.title + " — " : "") + (p.text || "")).replace(/\s+/g, " ").slice(0, 300) }));
    if (posts.length < 2) return { tag: d.tag, why: "", angles: [], few: true, message: "لا توجد منشورات كافية تراها عن هذا الوسم لنشرح سبب رواجه." };
    const hash = posts.map((p) => p.id).join("|"), key = d.tag + "|" + hash, hit = whyCache.get(key);
    if (hit && hit.hash === hash && Date.now() - hit.at < 3600e3) return { ...hit.out, free: null, cached: true }; // a cache hit spends no free allowance
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const ask = `الوسم #${d.tag} رائج الآن${d.trend ? ` (${d.trend.posts || posts.length} منشوراً)` : ""}. من هذه المنشورات فقط اشرح للقارئ ببساطة لماذا هو رائج، وما الزوايا أو الآراء المختلفة حوله (بدون انحياز ولا حكم على الأشخاص، ولا تخترع أحداثاً).\nأعد: {"why":"جملة أو جملتان: لماذا يتكلم الناس عنه","angles":[{"text":"زاوية أو رأي","cites":["معرّفات المنشورات"]}]} (2-4 زوايا)\n\nالمنشورات:\n${JSON.stringify(posts)}`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "digest", system: BR_SYS, maxTokens: 650, freeMax: 650 }); // v2.140.2: shorter answer = faster «ليش رائج؟»
    const j = parseJSON(o.text), ok = new Set(posts.map((p) => p.id));
    const why = str(j?.why, 400), angles = (Array.isArray(j?.angles) ? j.angles : []).map((a) => ({ text: str(a?.text, 260), cites: cites(a?.cites, ok) })).filter((a) => a.text && a.cites.length).slice(0, 4);
    if (!why) throw fail(502, "bad_output", "لم يرجع النموذج شرحاً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
    const out = { tag: d.tag, why, angles, count: posts.length, sources: srcMap(posts, new Set(angles.flatMap((a) => a.cites))), free: o.free || null };
    if (whyCache.size > 3000) whyCache.delete(whyCache.keys().next().value);
    whyCache.set(key, { hash, at: Date.now(), out });
    return out;
  }
  /* ---------- v2.120 community dashboard AI (#/cadmin): weekly health report, review helper for queue items, rules + welcome drafts.
   * Advice only: nothing is applied — the moderator decides, edits and saves. Each tool checks the same permission as its section. ---------- */
  const CM_SYS = "أنت مساعد لفريق إشراف مجتمع داخل «مجتمع بلس». تكتب بعربية بسيطة ومهذبة، منصفاً للأعضاء، وتعتمد فقط على المعطيات والنصوص المرسلة، لا تخترع أرقاماً أو أحداثاً، ولا تحكم على نوايا الناس. القرار النهائي دائماً للمشرف. أعد JSON صالحاً فقط.";
  const cmCache = new Map(); // cid|tool|hash → { at, out } (6 h)
  const SEVS = ["info", "warn", "serious"], VERDICTS = ["ok", "unclear", "violation"], SUGG = ["approve", "reject", "remove", "dismiss", "warn", "none"];
  async function community(user, b) {
    const cid = str(b.cid, 80), tool = str(b.tool, 20), P = ctx.cperm;
    if (!cid || !P) throw E.bad("مجتمع غير معروف");
    const c = await db.get("SELECT id, name, descr, topic FROM communities WHERE id=$1", [cid]); if (!c) throw E.nf();
    const need = { report: "view_health", review: "queue_review", rules: "edit_rules", welcome: "edit_identity" }[tool];
    if (!need) throw E.bad("أداة غير معروفة");
    await P.need(cid, user.id, need, "هذه الأداة لفريق إشراف المجتمع");
    const rules = ctx.services.cchannels ? (await ctx.services.cchannels.rulesOf(cid)).map((r) => ({ title: r.title, body: r.body || "", severity: r.severity })) : [];
    const about = { name: c.name, descr: String(c.descr || "").slice(0, 300), topic: c.topic || null };
    let ask, max = 900, facts = null;
    if (tool === "report") {
      const hl = ctx.services.cspace ? await ctx.services.cspace.health(cid).catch(() => null) : null;
      const since = new Date(Date.now() - 7 * 864e5).toISOString();
      const posts = (await db.all("SELECT p.id, p.title, p.text, u.name uname, (SELECT COUNT(*) FROM comments c WHERE c.post=p.id) nc FROM posts p JOIN users u ON u.id=p.author WHERE p.community=$1 AND p.status='published' AND p.created_at > $2 ORDER BY p.created_at DESC LIMIT 60", [cid, since]))
        .sort((a, b2) => Number(b2.nc) - Number(a.nc)).slice(0, 15).map((p) => ({ id: p.id, by: p.uname, comments: Number(p.nc) || 0, text: String((p.title ? p.title + " — " : "") + (p.text || "")).replace(/\s+/g, " ").slice(0, 260) }));
      facts = { posts };
      const key = cid + "|report|" + posts.map((p) => p.id + ":" + p.comments).join(","), hit = cmCache.get(key);
      if (hit && Date.now() - hit.at < 6 * 3600e3 && !b.refresh) return { ...hit.out, cached: true };
      b._key = key;
      ask = `اكتب تقريراً أسبوعياً مختصراً لفريق إشراف المجتمع.\nالمجتمع: ${JSON.stringify(about)}\nمؤشرات الصحة (آخر 30 يوماً): ${JSON.stringify(hl || {})}\nأكثر منشورات الأسبوع تفاعلاً (JSON): ${JSON.stringify(posts)}\nأعد: {"headline":"جملة تلخّص حال المجتمع هذا الأسبوع","good":[{"text":"شيء إيجابي","cites":["معرّفات منشورات إن وجدت"]}],"watch":[{"text":"شيء يحتاج انتباه","cites":[]}],"actions":["خطوة عملية مقترحة للمشرفين"]} (2-3 في كل قائمة، بلا أرقام لم تُعطَ)`;
    } else if (tool === "review") {
      const kind = str(b.kind, 20), id = str(b.id, 80);
      const it = ((await ctx.services.cmod.queue(cid)).items || []).find((x) => x.kind === kind && String(x.id) === id);
      if (!it) throw fail(404, "gone", "هذا العنصر لم يعد في الطابور");
      if (kind === "join") throw E.bad("طلبات الانضمام لا تحتاج رأي الذكاء");
      const item = { kind, text: String(it.text || "").slice(0, 1500), reason: String(it.reason || "").slice(0, 300), toxicity: typeof it.toxicity === "number" ? it.toxicity : null, priorWarnings: it.user?.warnings || 0 };
      ask = `عنصر في طابور الإشراف (${kind === "report" ? "بلاغ على محتوى" : "محتوى معلّق ينتظر القبول"}). قارن النص بقواعد المجتمع واقترح بإنصاف.\nالمجتمع: ${JSON.stringify(about)}\nالقواعد: ${JSON.stringify(rules)}\nالعنصر: ${JSON.stringify(item)}\nأعد: {"verdict":"ok|unclear|violation","rule":"عنوان القاعدة المخالفة إن وجدت أو فارغ","why":"سبب مختصر (1-2 جمل)","suggest":"${kind === "report" ? "remove|dismiss|warn" : "approve|reject"}|none","note":"رسالة قصيرة مهذبة للعضو يمكن للمشرف إرسالها إن قرر، أو فارغ"}`;
      max = 600;
    } else if (tool === "rules") {
      ask = `اقترح قواعد واضحة ومختصرة لهذا المجتمع تناسب موضوعه، مع مراعاة القواعد الحالية (حسّنها أو أكملها ولا تكررها).${b.hint ? `\nطلب المشرف: «${str(b.hint, 200)}»` : ""}\nالمجتمع: ${JSON.stringify(about)}\nالقواعد الحالية: ${JSON.stringify(rules)}\nأعد: {"rules":[{"title":"عنوان قصير","body":"شرح جملة واحدة","severity":"info|warn|serious"}]} (4-8 قواعد، القائمة كاملة بعد التحسين)`;
    } else {
      ask = `اكتب رسالة ترحيب دافئة قصيرة للأعضاء الجدد وخطوات بداية عملية.${b.hint ? `\nطلب المشرف: «${str(b.hint, 200)}»` : ""}\nالمجتمع: ${JSON.stringify(about)}\nأهم القواعد: ${JSON.stringify(rules.slice(0, 5).map((r) => r.title))}\nأعد: {"message":"رسالة 2-4 جمل","steps":["خطوة قصيرة"]} (3-5 خطوات؛ استعمل عبارات مثل «عرّف بنفسك في منشور» و«أكمل ملفك» حيث تناسب)`;
    }
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const o = await run(user, [{ role: "user", content: ask }], { feature: "community", system: CM_SYS, maxTokens: max, freeMax: max });
    const j = parseJSON(o.text), bad = () => fail(502, "bad_output", "لم يرجع النموذج نتيجة مفهومة. أعد المحاولة أو جرّب نموذجاً آخر.");
    if (!j) throw bad();
    let out;
    if (tool === "report") {
      const ok = new Set(facts.posts.map((p) => p.id)), lst = (a) => (Array.isArray(a) ? a : []).map((x) => ({ text: str(typeof x === "string" ? x : x?.text, 260), cites: cites(x?.cites, ok) })).filter((x) => x.text).slice(0, 4);
      out = { headline: str(j.headline, 200), good: lst(j.good), watch: lst(j.watch), actions: (Array.isArray(j.actions) ? j.actions : []).map((x) => str(x, 200)).filter(Boolean).slice(0, 4) };
      if (!out.headline && !out.good.length && !out.watch.length) throw bad();
      out.sources = srcMap(facts.posts, new Set([...out.good, ...out.watch].flatMap((x) => x.cites)));
      out.count = facts.posts.length;
    } else if (tool === "review") {
      out = { verdict: VERDICTS.includes(j.verdict) ? j.verdict : "unclear", rule: str(j.rule, 200), why: str(j.why, 400), suggest: SUGG.includes(j.suggest) ? j.suggest : "none", note: str(j.note, 500) };
      if (!out.why) throw bad();
      if (out.rule && !rules.some((r) => r.title === out.rule)) out.rule = "";
    } else if (tool === "rules") {
      out = { rules: (Array.isArray(j.rules) ? j.rules : []).map((r) => ({ title: str(r?.title, 200), body: str(r?.body, 500), severity: SEVS.includes(r?.severity) ? r.severity : "info" })).filter((r) => r.title).slice(0, 20) };
      if (!out.rules.length) throw bad();
    } else {
      out = { message: str(j.message, 1000), steps: (Array.isArray(j.steps) ? j.steps : []).map((x) => str(x, 200)).filter(Boolean).slice(0, 6) };
      if (!out.message) throw bad();
    }
    out = { tool, ...out, free: o.free || null };
    if (b._key) { if (cmCache.size > 2000) cmCache.delete(cmCache.keys().next().value); cmCache.set(b._key, { at: Date.now(), out }); }
    return out;
  }
  /* ---------- v2.134 «الذكاء في الرسائل» — only on the reader's tap, never in the background, never sends anything:
   *   catchup  summary of what the reader missed in one conversation (points cite real message ids, invented ids dropped)
   *   replies  3 short suggested replies the reader edits/sends himself
   *   rewrite  the reader's own draft → kinder / shorter / formal / spelling fixed
   * Off in end-to-end encrypted chats (the server never sees their text) and when the member turns it off in Settings
   * (user_prefs ai.messages = false). Nothing from the conversation is stored; summaries are cached in memory for 30 min. ---------- */
  const MS_SYS = "أنت مساعد رسائل داخل «مجتمع بلس». تقرأ محادثة خاصة أو قروباً بطلب صاحبها فقط. تفهم الفصحى واللهجات الخليجية وغيرها. لا تخترع ما لم يُكتب، ولا تحكم على الأشخاص، ولا تكشف معلومات حساسة. أعد JSON صالحاً فقط.";
  const MS_TONES = { kind: "ألطف وأكثر دفئاً", short: "أقصر وأوضح", formal: "أرسمي ومهذب", fix: "صحّح الإملاء والنحو فقط دون تغيير الأسلوب" };
  const MS_KINDS = ["decision", "todo", "question", "info"];
  const msCache = new Map();
  async function msgAiOn(uid) {
    const r = await db.get("SELECT value FROM user_prefs WHERE user_id=$1 AND ns='ai' AND key='messages'", [uid]).catch(() => null);
    return !r || parse(r.value, true) !== false;
  }
  async function messagesAi(user, b) {
    const tool = str(b.tool, 20); if (tool === "translate") throw fail(410, "gone", "أُزيلت ميزة الترجمة الآلية"); // v2.188: translate removed (owner's order)
    if (!["catchup", "replies", "rewrite", "extract", "safety"].includes(tool)) throw E.bad("أداة غير معروفة");
    if (!(await msgAiOn(user.id))) throw fail(403, "msg_ai_off", "الذكاء الاصطناعي في الرسائل موقوف من إعداداتك");
    const cid = str(b.cid, 80);
    let conv = null, mem = null;
    if (cid) {
      conv = await db.get("SELECT id, kind, title, e2ee FROM conversations WHERE id=$1", [cid]);
      mem = conv && await db.get("SELECT state FROM conversation_members WHERE conv=$1 AND user_id=$2", [cid, user.id]);
      if (!conv || !mem) throw fail(403, "not_member", "لست عضواً في هذه المحادثة");
      if (Number(conv.e2ee)) throw fail(403, "e2ee", "المحادثات المشفرة لا يقرؤها الذكاء الاصطناعي حفاظاً على خصوصيتك");
    } else if (tool !== "rewrite") throw E.bad("محادثة غير معروفة");
    const now = nowIso();
    const load = async (n) => (await db.all(`SELECT m.id, m.sender, m.text, m.kind, m.created_at, u.name FROM messages m LEFT JOIN users u ON u.id=m.sender
        WHERE m.conv=$1 AND m.deleted_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > $2) AND m.kind IN ('text','image','voice') ORDER BY m.created_at DESC LIMIT $3`, [cid, now, n])).reverse()
      .map((m) => ({ id: m.id, by: m.sender === user.id ? "أنا" : (m.name || "عضو"), text: m.kind === "voice" ? "[رسالة صوتية]" : (m.kind === "image" ? "[صورة] " : "") + String(m.text || "").replace(/\s+/g, " ").slice(0, 400) }))
      .filter((m) => m.text.trim());
    const fit = (list, cap) => { let t = 0; const out = []; for (let i = list.length - 1; i >= 0; i--) { t += list[i].text.length + 30; if (t > cap) break; out.unshift(list[i]); } return out; };
    let ask, max = 700, one = null;
    if (tool === "safety") { // v2.135: one message the reader can see
      const mid = str(b.mid, 80);
      one = mid && await db.get("SELECT id, sender, text, kind, payload, deleted_at, expires_at FROM messages WHERE id=$1 AND conv=$2", [mid, cid]);
      if (!one || one.deleted_at || one.payload || (one.expires_at && one.expires_at <= now) || !String(one.text || "").trim()) throw E.nf();
    }
    if (tool === "safety") {
      const x = MSG_SAFETY.scamSignals(one.text);
      ask = `هل الرسالة التالية في محادثة خاصة على الأرجح احتيال أو تصيّد (طلب رمز تحقق، بيانات بطاقة، كلمة مرور، روابط مختصرة، جوائز وهمية، تحويل أموال، انتحال جهة رسمية)؟ إشارات محلية: ${JSON.stringify(x.reasons)}.\n- risk: high | medium | low\n- reasons: من 1 إلى 3 أسباب قصيرة بالعربية\n- advice: نصيحة عملية واحدة قصيرة\nأعد: {"risk":"...","reasons":[],"advice":"..."}\n\nالرسالة:\n"""${String(one.text).slice(0, 1200)}"""`;
      max = 350;
    } else if (tool === "extract") {
      const msgs = fit(await load(Math.max(10, Math.min(80, Math.floor(Number(b.n) || 40)))), 9000);
      if (msgs.length < 1) return { tool, items: [], empty: true };
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }), wd = new Date().toLocaleDateString("ar-SA-u-ca-gregory", { timeZone: "Asia/Riyadh", weekday: "long" });
      b._msgs = msgs;
      ask = `استخرج من الرسائل التالية المواعيد والمهام المذكورة صراحة فقط (لا تخترع). اليوم ${wd} ${today} بتوقيت الرياض؛ حوّل «بكرة» و«الأحد» و«الساعة 4 العصر» إلى تاريخ ووقت فعلي بعد اليوم.\n- items: حتى 8 عناصر {"kind":"event|task","title":"عنوان قصير","date":"YYYY-MM-DD أو null","time":"HH:MM بنظام 24 أو null","forMe":true إذا المطلوب من «أنا» أو الموعد يخصه,"cites":["معرّف الرسالة"]}\nأعد: {"items":[]}\n\nالرسائل (JSON):\n${JSON.stringify(msgs)}`;
      max = 700;
    } else if (tool === "catchup") {
      const n = Math.max(5, Math.min(150, Math.floor(Number(b.n) || 30)));
      const msgs = fit(await load(n), 14000);
      if (msgs.length < 2) return { tool, headline: "ما فيه رسائل كافية للتلخيص.", points: [], count: msgs.length, empty: true };
      const key = user.id + "|" + cid + "|" + msgs[msgs.length - 1].id + "|" + msgs.length, hit = msCache.get(key);
      if (hit && Date.now() - hit.at < 30 * 60e3 && !b.refresh) return { ...hit.out, cached: true };
      b._key = key; b._msgs = msgs;
      ask = `لخّص لصاحب الطلب («أنا» في الرسائل) ما فاته في ${conv.kind === "group" ? `القروب «${str(conv.title, 80) || "قروب"}»` : "هذه المحادثة الخاصة"}.\n- headline: جملة واحدة\n- points: من 2 إلى 5 نقاط {"kind":"decision|todo|question|info","text":"...","cites":["معرّفات الرسائل"]}؛ todo = شيء مطلوب منه هو، question = سؤال موجّه له أو لم يُجب، decision = اتفاق أو موعد\n- forMe: true إذا فيه شيء ينتظره منه\nاستخدم الأسماء كما هي، ولا تذكر شيئاً غير موجود في الرسائل.\nأعد: {"headline":"...","points":[],"forMe":false}\n\nالرسائل (JSON، الأقدم أولاً):\n${JSON.stringify(msgs)}`;
      max = 800;
    } else if (tool === "replies") {
      const msgs = fit(await load(20), 6000);
      if (!msgs.length) return { tool, replies: ["السلام عليكم", "هلا والله", "كيف الحال؟"] };
      const draft = str(b.draft, 500);
      ask = `اقترح 3 ردود قصيرة مختلفة (كل رد ≤ 90 حرفاً) يرسلها «أنا» على آخر الرسائل، بنفس لهجة المحادثة ونبرتها: واحد موافق/إيجابي، واحد يطلب توضيحاً أو يؤجل بلطف، وواحد مختصر جداً.${draft ? `\nبدأ يكتب: «${draft}» — اجعل الردود تكمل فكرته.` : ""} لا تعد بشيء غير مذكور ولا تضف معلومات شخصية.\nأعد: {"replies":["...","...","..."]}\n\nآخر الرسائل (JSON):\n${JSON.stringify(msgs)}`;
      max = 400;
    } else {
      const text = str(b.text, 2000), tone = str(b.tone, 10);
      if (text.length < 2) throw E.bad("اكتب رسالتك أولاً"); if (!MS_TONES[tone]) throw E.bad("نبرة غير معروفة");
      const msgs = cid ? fit(await load(6), 1500) : [];
      ask = `أعد كتابة رسالة المستخدم: ${MS_TONES[tone]}. حافظ على المعنى واللغة واللهجة${tone === "formal" ? " (يمكن التحول للفصحى المبسطة)" : ""}، ولا تضف معلومات جديدة.${msgs.length ? `\nسياق آخر الرسائل: ${JSON.stringify(msgs)}` : ""}\nأعد: {"text":"..."}\n\nالرسالة:\n"""${text}"""`;
      max = 500;
    }
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const o = await run(user, [{ role: "user", content: ask }], { feature: "messages", system: MS_SYS, maxTokens: max, freeMax: max });
    const j = parseJSON(o.text), bad = () => fail(502, "bad_output", "لم يرجع النموذج نتيجة مفهومة. أعد المحاولة أو جرّب نموذجاً آخر.");
    if (!j) throw bad();
    let out;
    if (tool === "safety") {
      out = { tool, risk: ["high", "medium", "low"].includes(j.risk) ? j.risk : "medium", reasons: (Array.isArray(j.reasons) ? j.reasons : []).map((x) => str(x, 160)).filter(Boolean).slice(0, 3), advice: str(j.advice, 220) };
    } else if (tool === "extract") {
      const ok = new Set(b._msgs.map((m) => m.id)), D = /^\d{4}-\d{2}-\d{2}$/, T = /^([01]\d|2[0-3]):[0-5]\d$/;
      out = { tool, items: (Array.isArray(j.items) ? j.items : []).map((x) => ({ kind: x?.kind === "task" ? "task" : "event", title: str(x?.title, 120), date: D.test(x?.date) ? x.date : null, time: T.test(x?.time) ? x.time : null, forMe: !!x?.forMe, cites: cites(x?.cites, ok) }))
        .filter((x) => x.title && x.cites.length).slice(0, 8) };
    } else if (tool === "catchup") {
      const ok = new Set(b._msgs.map((m) => m.id));
      const points = (Array.isArray(j.points) ? j.points : []).map((x) => ({ kind: MS_KINDS.includes(x?.kind) ? x.kind : "info", text: str(typeof x === "string" ? x : x?.text, 300), cites: cites(x?.cites, ok) })).filter((x) => x.text).slice(0, 6);
      out = { tool, headline: str(j.headline, 220), points, forMe: !!j.forMe, count: b._msgs.length };
      if (!out.headline && !points.length) throw bad();
    } else if (tool === "replies") {
      out = { tool, replies: [...new Set((Array.isArray(j.replies) ? j.replies : []).map((x) => str(x, 160)).filter(Boolean))].slice(0, 3) };
      if (!out.replies.length) throw bad();
    } else {
      out = { tool, text: str(j.text, 2400) }; if (!out.text) throw bad();
    }
    out.free = o.free || null;
    if (b._key) { if (msCache.size > 2000) msCache.delete(msCache.keys().next().value); msCache.set(b._key, { at: Date.now(), out }); }
    return out;
  }
  /* ---------- v2.121 «البحث الذكي»: ask the search in plain words; the answer is written ONLY from real posts the reader can see
   * (and their comments, where answers to questions live), each point linked to its posts.
   *   1. retrieval through search v2 (concepts + BM25 + comments); when it finds little, an AI QUERY PLAN rewrites the question
   *      into concepts with synonyms/dialect forms (+ a time/type hint) and retrieval runs again — plans are cached 24 h per query
   *   2. the top posts (+ up to 3 comments each) go to the model; invented ids are dropped; no support → found:false, no sources
   *   cached 30 min per reader + query + filters. ---------- */
  const SR_SYS = "أنت محرك بحث ذكي داخل «مجتمع بلس». تفهم العربية الفصحى واللهجات (الخليجية والشامية والمصرية وغيرها) والأخطاء الإملائية والإنجليزية. تجيب فقط مما في المنشورات والتعليقات المرسلة، وتذكر الآراء المختلفة إن وجدت، ولا تخترع معلومة أو مكاناً أو رقماً. أعد JSON صالحاً فقط.";
  const planCache = new Map(), srCache = new Map();
  const COMPOUND = /(قارن|مقارن|الفرق بين|أيهما|ايهما|افضل من|أفضل من|\bvs\b|\bversus\b|compare|difference between|[؟?].+[؟?])/i;
  /* v2.132: one call → {standalone, subqueries}. standalone resolves a follow-up against the thread; subqueries split a compound
   * question into short searchable phrases. Cached per (thread, question) for a day. */
  async function multiPlan(user, q, hist) {
    const key = "mp|" + AR.normalize(q) + "|" + hist.map((x) => AR.normalize(x.q)).join("/"), hit = planCache.get(key);
    if (hit && Date.now() - hit.at < 24 * 3600e3) return hit.plan;
    const ask = `${hist.length ? `المحادثة السابقة: ${JSON.stringify(hist.map((x) => x.q))}\n` : ""}السؤال الحالي: «${q}»\nأعد JSON فقط: {"standalone":"السؤال الحالي مكتوباً كاملاً مستقلاً بلا ضمائر تحيل للسابق (أو نفسه إن كان مستقلاً)","subqueries":["عبارة بحث قصيرة",…]} — subqueries فارغة إلا إذا كان السؤال مركّباً (مقارنة أو أكثر من طلب)، وبحد أقصى 3، كل واحدة 2-5 كلمات بلغة المنشورات.`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "search", system: SR_SYS, maxTokens: 220, freeMax: 220, uncounted: true });
    const j = parseJSON(o.text) || {};
    const plan = { standalone: str(j.standalone, 200) || null, subqueries: (Array.isArray(j.subqueries) ? j.subqueries : []).map((x) => str(x, 60)).filter((x) => x && AR.tokens(x).length).slice(0, 3) };
    if (plan.standalone && AR.normalize(plan.standalone) === AR.normalize(q)) plan.standalone = null;
    if (planCache.size > 5000) planCache.delete(planCache.keys().next().value);
    planCache.set(key, { at: Date.now(), plan });
    return plan;
  }
  async function queryPlan(user, q, { uncounted = false } = {}) {
    const key = AR.normalize(q), hit = planCache.get(key);
    if (hit && Date.now() - hit.at < 24 * 3600e3) return hit.plan;
    const ask = `حوّل سؤال البحث هذا إلى خطة بحث في منشورات شبكة اجتماعية عربية.\nالسؤال: «${q}»\nأعد: {"concepts":[["الكلمة الأساسية","مرادف","صيغة لهجية أو جمع أو إنجليزي"]],"date":"day|week|month|year|null","type":"question|article|event|null","rewritten":"الكلمات المهمة فقط"}\n(2-5 مفاهيم، كل مفهوم 1-5 صيغ قصيرة كما يكتبها الناس فعلاً؛ تجاهل كلمات السؤال مثل وش/كيف/أبي/تنصحوني)`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "search", system: SR_SYS, maxTokens: 350, freeMax: 350, uncounted });
    const j = parseJSON(o.text) || {};
    const concepts = (Array.isArray(j.concepts) ? j.concepts : []).map((c) => [...new Set((Array.isArray(c) ? c : [c]).flatMap((w) => AR.tokens(String(w || "")).slice(0, 2)))].slice(0, 6)).filter((c) => c.length).slice(0, 5);
    const plan = concepts.length ? { concepts, date: ["day", "week", "month", "year"].includes(j.date) ? j.date : null, ptype: ["question", "article", "event"].includes(j.type) ? j.type : null, rewritten: str(j.rewritten, 120) } : null;
    if (planCache.size > 5000) planCache.delete(planCache.keys().next().value);
    planCache.set(key, { at: Date.now(), plan });
    return plan;
  }
  async function smartSearch(user, b) {
    const S = ctx.services.search; if (!S?.run) throw fail(503, "not_configured", "البحث غير متاح الآن");
    const q = str(b.q, 200).trim(); if (AR.tokens(q).length < 1) throw E.bad("اكتب سؤالك");
    // v2.132 stage 9: a conversation — up to 3 earlier turns of this thread (question + short answer) come with a follow-up
    const hist = (Array.isArray(b.history) ? b.history : []).slice(-3).map((x) => ({ q: str(x?.q, 200), a: str(x?.a, 300) })).filter((x) => x.q);
    const f = S.parseFilters({ ...b, type: "posts" }), fkey = [f.date, f.lang, f.community].join(","), ck = user.id + "|" + AR.normalize(q) + "|" + fkey + "|" + hist.map((x) => AR.normalize(x.q)).join("/"), hit = srCache.get(ck);
    if (hit && Date.now() - hit.at < 30 * 60e3 && !b.refresh) return { ...hit.out, cached: true };
    if (!rl.hit("ai_hub", user.id)) throw E.rate();
    const viewer = await db.get("SELECT * FROM users WHERE id=$1", [user.id]) || user;
    // v2.129: search operators narrow retrieval (run() applies them); the model reads only the reader's words, never the operators
    const OP = require("../lib/search-ops").parse(q); let qText = OP.active ? (OP.text || q) : q;
    /* v2.132 multi-step: a follow-up («وللمبتدئين؟») is first made standalone from the thread, and a compound question («قارن…»,
     * «الفرق بين…», several asks) is split into ≤ 3 sub-searches; one small model call does both, only when needed. Retrieval of every
     * step stays our own engine over visible posts; their hits are interleaved so each step is represented. */
    let steps = null, standalone = null;
    if (!OP.active && (hist.length || COMPOUND.test(qText) || AR.tokens(qText).length >= 12)) {
      const pl = await multiPlan(user, qText, hist).catch(() => null);
      if (pl) { standalone = pl.standalone || null; steps = pl.subqueries.length ? pl.subqueries : null; if (standalone) qText = standalone; }
    }
    const res = await S.run(viewer, standalone || q, f, { limit: 14 }); let ids = (res.groups.posts?.items || []).map((p) => p.id), plan = null;
    let stepInfo = null;
    if (steps) {
      const lists = [ids]; stepInfo = [];
      for (const sq of steps) { const r = await S.run(viewer, sq, f, { limit: 8 }); const l = (r.groups.posts?.items || []).map((p) => p.id); lists.push(l); stepInfo.push({ q: sq, n: l.length }); }
      const merged = []; for (let i = 0; merged.length < 14 && i < 14; i++) for (const l of lists) if (l[i] && !merged.includes(l[i])) merged.push(l[i]);
      ids = merged.slice(0, 14);
    }
    if (ids.length < 2 && !OP.active) { // thin retrieval → let the model rewrite the question (synonyms, dialect, time hint)
      plan = await queryPlan(user, qText, { uncounted: true }).catch(() => null); // v2.133: one question = one counted call
      if (plan) {
        const f2 = { ...f, _plan: plan }; if (plan.date && !f.from) f2.from = new Date(Date.now() - { day: 1, week: 7, month: 30, year: 365 }[plan.date] * 864e5).toISOString();
        let r2 = await S.run(viewer, q, f2, { limit: 14 });
        if (!(r2.groups.posts?.items || []).length && f2.from && !f.from) r2 = await S.run(viewer, q, { ...f, _plan: plan }, { limit: 14 }); // the time hint was too strict
        ids = [...new Set([...ids, ...(r2.groups.posts?.items || []).map((p) => p.id)])].slice(0, 14);
      }
    }
    const base = { q, plan: plan ? { rewritten: plan.rewritten || plan.concepts.map((c) => c[0]).join(" ") } : null, standalone, steps: stepInfo };
    if (!ids.length) { const out = { ...base, found: false, answer: "", points: [], sources: {}, related: [], message: "ما لقينا منشورات تجاوب على سؤالك. جرّب كلمات أخرى أو اسأل المجتمع بمنشور." }; srCache.set(ck, { at: Date.now(), out }); return out; }
    const rows = await db.all(`SELECT p.id, p.title, p.text, p.created_at, p.author, u.name uname, c.name cname FROM posts p JOIN users u ON u.id=p.author LEFT JOIN communities c ON c.id=p.community WHERE p.id IN (${ids.map((_, i) => "$" + (i + 1)).join(",")})`, ids);
    const byId = new Map(rows.map((r) => [r.id, r])), posts = [];
    for (const id of ids.slice(0, 12)) {
      const r = byId.get(id); if (!r) continue;
      const cm = (await db.all("SELECT c.text, u.name FROM comments c JOIN users u ON u.id=c.author WHERE c.post=$1 AND c.status='published' ORDER BY LENGTH(c.text) DESC LIMIT 3", [id])).map((c) => ({ by: c.name, text: String(c.text || "").replace(/\s+/g, " ").slice(0, 220) }));
      posts.push({ id, by: r.uname, community: r.cname || null, date: String(r.created_at || "").slice(0, 10), text: String((r.title ? r.title + " — " : "") + (r.text || "")).replace(/\s+/g, " ").slice(0, 400), comments: cm });
    }
    const ask = `${hist.length ? `سياق المحادثة السابقة (للفهم فقط، لا تستشهد به): ${JSON.stringify(hist)}\n` : ""}سؤال القارئ: «${qText}»\nالمنشورات (مع تعليقاتها) التي وجدها البحث، JSON: ${JSON.stringify(posts)}\nأجب من هذه المنشورات فقط. أعد: {"found":true|false,"answer":"جواب مباشر مختصر (1-3 جمل)","points":[{"text":"نقطة أو رأي أو توصية","cites":["معرّفات المنشورات"]}],"followups":["سؤال متابعة قصير"]}\n(2-5 نقاط؛ إن لم تكف المنشورات للإجابة فاجعل found=false وقل ذلك بلطف في answer)`;
    const o = await run(user, [{ role: "user", content: ask }], { feature: "search", system: SR_SYS, maxTokens: 900, freeMax: 900 });
    const j = parseJSON(o.text), ok = new Set(posts.map((p) => p.id));
    const answer = str(j?.answer, 600); if (!answer) throw fail(502, "bad_output", "لم يرجع النموذج جواباً مفهوماً. أعد المحاولة أو جرّب نموذجاً آخر.");
    const points = (Array.isArray(j.points) ? j.points : []).map((x) => ({ text: str(x?.text, 280), cites: cites(x?.cites, ok) })).filter((x) => x.text && x.cites.length).slice(0, 5);
    const found = j.found !== false && points.length > 0;
    const srcPosts = posts.map((p) => ({ id: p.id, by: p.by, community: p.community }));
    const out = { ...base, found, answer, points: found ? points : [], followups: (Array.isArray(j.followups) ? j.followups : []).map((x) => str(x, 90)).filter(Boolean).slice(0, 3),
      sources: found ? srcMap(srcPosts, new Set(points.flatMap((x) => x.cites))) : {}, related: ids.slice(0, 12), count: posts.length, free: o.free || null };
    if (srCache.size > 4000) srCache.delete(srCache.keys().next().value);
    srCache.set(ck, { at: Date.now(), out });
    return out;
  }
  /* ---------- routes ---------- */
  R.post("/api/aihub/studio", A(async (req) => studio(req.user, req.body || {})));
  R.get("/api/aihub/brief", A(async (req) => brief(req.user, {}, false)));
  R.post("/api/aihub/brief", A(async (req) => brief(req.user, req.body || {}, true)));
  R.post("/api/aihub/brief/ask", A(async (req) => askDay(req.user, req.body || {})));
  R.post("/api/aihub/trend", A(async (req) => whyTrend(req.user, req.body || {})));
  R.post("/api/aihub/search", A(async (req) => smartSearch(req.user, req.body || {})));
  R.post("/api/aihub/messages", A(async (req) => messagesAi(req.user, { ...(req.body || {}), _key: undefined, _msgs: undefined, _to: undefined })));
  R.get("/api/aihub/messages/state", A(async (req) => ({ on: await msgAiOn(req.user.id) })));
  R.post("/api/aihub/community", A(async (req) => community(req.user, { ...(req.body || {}), _key: undefined })));
  /* v2.188: the v2.77 hub API moved to /api/ai-core — clean 410s instead of crashes for old clients */
  R.get("/api/aihub", A(async () => gone()));
  R.post("/api/aihub/links/:provider", A(async () => gone()));
  R.put("/api/aihub/links/:provider", A(async () => gone()));
  R.del("/api/aihub/links/:provider", A(async () => gone()));
  R.get("/api/aihub/links/:provider/models", A(async () => gone()));
  R.post("/api/aihub/oauth/:provider/start", A(async () => gone()));
  R.get("/api/aihub/oauth/:provider/callback", async (req, res) => { res.writeHead(302, { Location: "/#/aihub?link_error=expired", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }); res.end(); return ctx.STREAM; });
  R.put("/api/aihub/prefs", A(async () => gone()));
  R.post("/api/aihub/chat", A(async () => gone()));
  R.get("/api/admin/aihub", A(async () => gone()));
  R.put("/api/admin/aihub", A(async () => gone()));

  return { studio, brief, queryPlan, run };
};
