/* v2.195 «مستشار المتجر» — AI help for market sellers, on the seller's OWN AI Core connection (BYOK, like «مساعد بلس").
 * Phase 1 (listing): description in 3 tones, 3 titles, category + tags, English translation. The pre-publish check runs in the browser.
 * Phase 2 (customers): review summary (praise / complaints / repeated questions), a drafted reply per review (the seller edits and posts it).
 * Phase 3 (growth): weekly numbers per listing (no AI), one AI tip per listing, a promo post per listing, a price range of similar
 *   active listings in the app (no AI, guidance only — the seller sets the price).
 * v2.197: «انشر في مجتمعاتي» posts the promo the seller reviewed, only on their press, to the communities they pick.
 * Limits: nothing is posted, replied or changed by the advisor on its own; only the seller's own listing text, their reviews' text and their
 * listing counts reach the seller's provider — no buyer names, ids or messages. Inputs and outputs are not stored. */
"use strict";
const { E, HttpError, str } = require("../lib/core");
const { pi } = require("../lib/ledger");
const L = require("../lib/assistant-lib");

const CATS = { electronics: "إلكترونيات", fashion: "أزياء", home: "المنزل", books: "كتب", digital: "منتجات رقمية", services: "خدمات", education: "تعليم", crafts: "حِرف يدوية", other: "أخرى" };
const DAY = 864e5;

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const core = () => ctx.aiCore;
  const cut = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const SYS = "أنت «مستشار المتجر» في سوق مجتمع بلس (سوق مجتمعي يدفع فيه الناس بعملة Pi). تساعد البائع فقط: تكتب وتنظّم وتحلل. " +
    "اكتب بالعربية الفصحى المبسطة إلا إذا طُلب غير ذلك. لا تخترع مواصفات أو أرقاماً غير موجودة في المدخلات، ولا تَعِد بشيء نيابة عن البائع، " +
    "ولا تقترح التواصل أو الدفع خارج التطبيق. أجب بـ JSON صالح فقط بلا أي نص خارجه.";

  async function call(user, prompt, maxTokens = 900) {
    if (!rl.hit("store_advisor", user.id)) throw E.rate();
    await core().perms.requireUse(user); // 503 vault_not_configured / 402 plus_required
    const r = await core().router.resolve(user, "assistant");
    if (!r) throw fail(409, "no_connection", "اربط مزوّد ذكاء في مركز الذكاء أولاً", { href: "#/aihub" });
    const out = await core().router.complete(user, { feature: "assistant", system: SYS, messages: [{ role: "user", content: prompt }], maxTokens, json: true });
    const j = L.parseJson(out.text || "");
    if (!j || typeof j !== "object") throw fail(502, "bad_ai_output", "لم يفهم المزوّد الطلب، جرّب مرة ثانية");
    return j;
  }
  const arr = (v, n, len = 200) => (Array.isArray(v) ? v : []).map((x) => cut(typeof x === "string" ? x : x?.text ?? "", len)).filter(Boolean).slice(0, n);
  const own = async (user, id) => {
    const l = await db.get("SELECT * FROM market_listings WHERE id=$1", [str(id)]);
    if (!l || l.seller_id !== user.id || l.status === "removed") throw E.nf();
    return l;
  };
  const listingText = (b) => [
    `النوع: ${b.kind === "service" ? "خدمة" : "منتج"}`, b.category && CATS[b.category] ? `الفئة: ${CATS[b.category]}` : "",
    b.condition && b.condition !== "na" ? `الحالة: ${b.condition === "used" ? "مستعمل" : "جديد"}` : "",
    `العنوان: ${cut(b.title, 120) || "—"}`, `الوصف الحالي: ${cut(b.description, 1500) || "—"}`
  ].filter(Boolean).join("\n");

  /* ---------- phase 1: the listing form ---------- */
  async function listing(user, b = {}) {
    const task = str(b.task), base = listingText(b);
    if (!cut(b.title, 120) && !cut(b.description, 1500)) throw fail(400, "empty", "اكتب كلمتين عن المنتج في العنوان أو الوصف أولاً");
    if (task === "write") {
      const j = await call(user, `${base}\n\nاكتب وصفاً جذاباً وصادقاً لهذا الإعلان بثلاث نبرات. لا تذكر سعراً. ` +
        `أعد JSON: {"formal": "وصف رسمي 60-120 كلمة", "friendly": "وصف ودّي قريب 60-120 كلمة", "short": "وصف مختصر 20-35 كلمة"}`, 1400);
      return { descriptions: { formal: cut(j.formal, 2500), friendly: cut(j.friendly, 2500), short: cut(j.short, 600) } };
    }
    if (task === "titles") {
      const j = await call(user, `${base}\n\nاقترح 3 عناوين قصيرة وواضحة (3 إلى 9 كلمات، بلا رموز تعبيرية وبلا سعر). أعد JSON: {"titles": ["", "", ""]}`, 400);
      return { titles: arr(j.titles, 3, 120) };
    }
    if (task === "tags") {
      const j = await call(user, `${base}\n\nالفئات المتاحة (المفتاح: الاسم): ${Object.entries(CATS).map(([k, v]) => `${k}: ${v}`).join("، ")}.\n` +
        `اختر أنسب فئة، واقترح 5 إلى 8 وسوم بحث قصيرة بالعربية (كلمة أو كلمتان، بلا #). أعد JSON: {"category": "المفتاح", "tags": ["", ""]}`, 400);
      return { category: CATS[j.category] ? j.category : null, tags: arr(j.tags, 8, 30).map((t) => t.replace(/^#+/, "").replace(/\s+/g, "_")) };
    }
    if (task === "translate") {
      const j = await call(user, `${base}\n\nTranslate the title and description into natural, clear English for international buyers. ` +
        `Keep facts exactly. Return JSON: {"title": "", "description": ""}`, 1400);
      return { title: cut(j.title, 120), description: cut(j.description, 2500) };
    }
    throw fail(400, "bad_task", "طلب غير معروف");
  }

  /* ---------- phase 2: customers ---------- */
  async function myReviews(user, limit = 60) {
    const rows = await db.all(`SELECT r.id, r.rating, r.text, r.reply, r.created_at, r.listing_id, l.title FROM market_reviews r LEFT JOIN market_listings l ON l.id=r.listing_id
      WHERE r.seller_id=$1 AND r.hidden=0 ORDER BY r.created_at DESC LIMIT $2`, [user.id, limit]);
    return rows.map((r) => ({ id: r.id, rating: Number(r.rating), text: r.text || "", reply: r.reply || null, at: r.created_at, listingId: r.listing_id, listing: r.title || "" }));
  }
  async function reviewSummary(user) {
    const rows = (await myReviews(user)).filter((r) => r.text.trim());
    if (rows.length < 2) return { empty: true, count: rows.length };
    const j = await call(user, `هذه تقييمات عملاء متجري (التقييم من 5 ثم النص):\n${rows.slice(0, 50).map((r) => `- ${r.rating}/5 (${cut(r.listing, 60)}): ${cut(r.text, 300)}`).join("\n")}\n\n` +
      `لخّصها للبائع. أعد JSON: {"summary": "جملتان تلخصان انطباع العملاء", "praise": ["ما يمدحونه، حتى 4 نقاط قصيرة"], ` +
      `"complaints": ["ما يشتكون منه، حتى 4 نقاط قصيرة"], "questions": ["أسئلة أو استفسارات تتكرر ويُستحسن إضافة جوابها للوصف، حتى 4"], "action": "نصيحة واحدة عملية للبائع"}`, 1100);
    return { count: rows.length, summary: cut(j.summary, 500), praise: arr(j.praise, 4), complaints: arr(j.complaints, 4), questions: arr(j.questions, 4), action: cut(j.action, 300) };
  }
  async function draftReply(user, b = {}) {
    const r = await db.get("SELECT r.*, l.title FROM market_reviews r LEFT JOIN market_listings l ON l.id=r.listing_id WHERE r.id=$1", [str(b.reviewId)]);
    if (!r || r.seller_id !== user.id || Number(r.hidden)) throw E.nf();
    const j = await call(user, `عميل قيّم منتجي «${cut(r.title, 80)}» بـ ${r.rating}/5 وكتب: «${cut(r.text, 600) || "بلا تعليق"}».\n` +
      `اكتب رداً مؤدباً ودافئاً باسم المتجر، 1 إلى 3 جمل، يشكر العميل، ويعتذر ويقترح حلاً داخل التطبيق إن كان التقييم سلبياً، بلا وعود محددة. أعد JSON: {"reply": ""}`, 400);
    return { reply: cut(j.reply, 1000) };
  }

  /* ---------- phase 3: growth ---------- */
  async function report(user) {
    const since = new Date(Date.now() - 7 * DAY).toISOString();
    const ls = await db.all("SELECT id, title, description, price, category, images, views, status, created_at FROM market_listings WHERE seller_id=$1 AND status<>'removed' ORDER BY views DESC, created_at DESC LIMIT 50", [user.id]);
    const ord = await db.all(`SELECT listing_id, COUNT(*) AS n, SUM(CASE WHEN created_at >= $2 THEN 1 ELSE 0 END) AS week FROM market_orders
      WHERE seller_id=$1 AND status NOT IN ('pending_payment','cancelled') GROUP BY listing_id`, [user.id, since]);
    const om = new Map(ord.map((o) => [o.listing_id, o]));
    const rev = await db.get("SELECT COUNT(*) AS n, AVG(rating * 1.0) AS avg FROM market_reviews WHERE seller_id=$1 AND hidden=0", [user.id]);
    const items = ls.map((l) => {
      const o = om.get(l.id), views = Number(l.views || 0), orders = Number(o?.n || 0);
      let imgs = 0; try { imgs = (JSON.parse(l.images || "[]") || []).length; } catch { /* ok */ }
      const flag = views >= 20 && !orders ? "seen_not_sold" : !imgs || imgs < 2 ? "few_images" : String(l.description || "").length < 80 ? "short_desc" : orders >= 3 ? "star" : null;
      return { id: l.id, title: l.title, status: l.status, views, orders, week: Number(o?.week || 0), images: imgs, descLen: String(l.description || "").length, price: pi(l.price), category: l.category, flag };
    });
    const tot = items.reduce((a, x) => ({ views: a.views + x.views, orders: a.orders + x.orders, week: a.week + x.week }), { views: 0, orders: 0, week: 0 });
    return { totals: { listings: items.length, ...tot, reviews: Number(rev?.n || 0), rating: rev?.n ? Math.round(Number(rev.avg) * 10) / 10 : null }, items };
  }
  async function tips(user) {
    const r = await report(user), top = r.items.filter((x) => x.status === "active").slice(0, 8);
    if (!top.length) return { tips: [] };
    const j = await call(user, `هذه إعلاناتي في السوق (المعرّف | العنوان | المشاهدات | الطلبات | عدد الصور | طول الوصف بالحروف):\n` +
      top.map((x) => `${x.id} | ${cut(x.title, 80)} | ${x.views} | ${x.orders} | ${x.images} | ${x.descLen}`).join("\n") +
      `\n\nأعط نصيحة واحدة عملية وقصيرة (جملة واحدة) لكل إعلان لزيادة مبيعاته، ونصيحة عامة للمتجر. أعد JSON: {"tips": [{"id": "", "tip": ""}], "overall": ""}`, 1200);
    const ids = new Set(top.map((x) => x.id));
    return { tips: (Array.isArray(j.tips) ? j.tips : []).filter((t) => t && ids.has(t.id)).map((t) => ({ id: t.id, tip: cut(t.tip, 280) })).slice(0, 8), overall: cut(j.overall, 300) };
  }
  async function promo(user, b = {}) {
    const l = await own(user, b.listingId);
    const j = await call(user, `${listingText({ kind: l.kind, category: l.category, condition: l.item_condition, title: l.title, description: l.description })}\n\n` +
      `اكتب منشوراً ترويجياً قصيراً لهذا الإعلان يُنشر في مجتمعات التطبيق: سطر افتتاحي جذاب، 2 إلى 3 أسطر عن المزايا، دعوة لفتح الإعلان في السوق، ` +
      `ثم 3 وسوم. بلا سعر وبلا مبالغة. أعد JSON: {"post": ""}`, 700);
    return { post: cut(j.post, 1500), href: `#/market/item/${l.id}` };
  }
  async function pricing(user, q = {}) {
    const cat = str(q.category);
    if (!CATS[cat]) return { count: 0 };
    const rows = await db.all("SELECT price FROM market_listings WHERE category=$1 AND status='active' AND id<>$2 ORDER BY price ASC LIMIT 400", [cat, str(q.exclude || "-")]);
    const ps = rows.map((r) => pi(r.price)).filter((x) => x > 0);
    if (ps.length < 3) return { count: ps.length };
    const at = (f) => ps[Math.min(ps.length - 1, Math.floor(f * (ps.length - 1)))];
    return { count: ps.length, low: at(0.25), median: at(0.5), high: at(0.75), min: ps[0], max: ps[ps.length - 1] };
  }

  /* v2.197 «انشر في مجتمعاتي»: the seller picks communities they belong to and the promo goes out as a normal post in each one,
   * through content.createPost (every community rule, automod and approval queue still applies). Max 8 per press (post rate 8/min). */
  const XPOST = Symbol.for("mujtama.crosspost"), BLOCKED = ["pending", "banned", "muted"];
  async function shareTargets(user) {
    const rows = await db.all("SELECT c.id, c.name, c.member_count, m.role FROM memberships m JOIN communities c ON c.id=m.community WHERE m.user_id=$1 AND c.archived_at IS NULL ORDER BY c.name ASC LIMIT 200", [user.id]);
    return { communities: rows.filter((r) => !BLOCKED.includes(r.role)).map((r) => ({ id: r.id, name: r.name, members: Number(r.member_count) || 0, role: r.role })) };
  }
  async function share(user, b = {}) {
    const l = await own(user, b.listingId);
    const text = str(b.text, 1500).trim(); if (text.length < 10) throw E.bad("اكتب نص المنشور أولاً");
    const ids = [...new Set((Array.isArray(b.communities) ? b.communities : []).map(String))].slice(0, 8);
    if (!ids.length) throw E.bad("اختر مجتمعاً واحداً على الأقل");
    const origin = String(process.env.PUBLIC_ORIGIN || "").replace(/\/$/, "");
    const link = origin ? `\n\n${origin}/#/market/item/${l.id}` : "";
    const content = ctx.services.content, results = [];
    for (const id of ids) {
      const role = (await db.get("SELECT role FROM memberships WHERE community=$1 AND user_id=$2", [id, user.id]))?.role;
      if (!role || BLOCKED.includes(role)) { results.push({ id, ok: false, error: "لست عضواً يمكنه النشر هنا" }); continue; }
      let post = null, err = null;
      try { post = await content.createPost(user, { text: text + link, community: id, [XPOST]: true }); }
      catch (e) { if (link && /الروابط/.test(e.message || "")) { try { post = await content.createPost(user, { text, community: id, [XPOST]: true }); } catch (e2) { err = e2; } } else err = e; }
      results.push(post ? { id, ok: true, pending: post.status === "pending", postId: post.id } : { id, ok: false, error: cut(err?.message || "تعذّر النشر", 140) });
    }
    return { results, sent: results.filter((r) => r.ok).length };
  }

  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  R.post("/api/market/advisor/listing", A(async (req) => listing(req.user, body(req))));
  R.get("/api/market/advisor/reviews", A(async (req) => ({ reviews: await myReviews(req.user) })));
  R.post("/api/market/advisor/reviews/summary", A(async (req) => reviewSummary(req.user)));
  R.post("/api/market/advisor/reply", A(async (req) => draftReply(req.user, body(req))));
  R.get("/api/market/advisor/report", A(async (req) => report(req.user)));
  R.post("/api/market/advisor/tips", A(async (req) => tips(req.user)));
  R.post("/api/market/advisor/promo", A(async (req) => promo(req.user, body(req))));
  R.get("/api/market/advisor/share-targets", A(async (req) => shareTargets(req.user)));
  R.post("/api/market/advisor/promo/share", A(async (req) => share(req.user, body(req))));
  R.get("/api/market/advisor/pricing", A(async (req) => pricing(req.user, req.query || {})));
  return { listing, reviewSummary, draftReply, report, tips, promo, pricing, shareTargets, share };
};
