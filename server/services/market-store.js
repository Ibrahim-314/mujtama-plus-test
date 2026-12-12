/* v2.198 «متجري العالمي» — the seller's storefront: design, themes, sections, content, AI designer, store score, coupons, vacation, stats.
 * Design:  one validated JSON document per seller (market_store_design, migration 105): theme (6), sections order + visibility (8),
 *          banner / logo (the seller's own uploaded images), cover headline, announcement bar, featured listings, collections, FAQ,
 *          policies, hours, vacation mode, store coupons. Tagline / about / accent stay in market_stores (v2.197).
 * Public:  GET /api/market/store/front/:handle → everything the storefront draws in one call (listings, offers, reviews, badges, trust
 *          strip). A visit by anyone but the seller is counted per day (market_store_views) → GET /api/market/store/stats.
 * AI 🤖:   design proposals (3), edit by a short command (a config patch the seller previews), content (FAQ, policies, collections,
 *          seasonal cover text) and the visitor assistant — on the caller's OWN AI Core connection when linked; every one has a
 *          rule-based answer when no provider is linked, so the feature always works. Inputs and outputs are not stored by the AI part.
 * Score:   /100, rule-based (photos, descriptions, price vs the market, empty sections…) with one clear fix per gap.
 * Orders:  vacation mode refuses NEW orders politely (market beforeOrder hook); a store coupon lowers the unit price at order creation
 *          (market priceFor hook) — validated server-side; payment, escrow and Pi flows are untouched. */
"use strict";
const { E, HttpError, str } = require("../lib/core");
const { pi } = require("../lib/ledger");
const L = require("../lib/assistant-lib");

const DAY = 864e5;
const THEMES = ["elegant", "bold", "calm", "tech", "heritage", "minimal"];
const SECTIONS = ["featured", "offers", "collections", "products", "reviews", "faq", "policies", "about"];
const ACCENTS = ["violet", "teal", "amber", "rose", "blue", "green"];
const CATS = { electronics: "إلكترونيات", fashion: "أزياء", home: "المنزل", books: "كتب", digital: "منتجات رقمية", services: "خدمات", education: "تعليم", crafts: "حِرف يدوية", other: "أخرى" };
const SEC_AR = { featured: "المنتجات المميزة", offers: "العروض", collections: "المجموعات", products: "كل المنتجات", reviews: "التقييمات", faq: "الأسئلة الشائعة", policies: "السياسات", about: "عن المتجر" };
const TH_AR = { elegant: "أنيق", bold: "جريء", calm: "هادئ", tech: "تقني", heritage: "تراثي", minimal: "بسيط" };
/* each theme's own layout: default accent and the order sections are drawn in (minimal hides most of them) */
const PRESET = {
  elegant: { accent: "violet", name: "الفخامة الهادئة", order: ["featured", "collections", "products", "offers", "about", "reviews", "faq", "policies"], tag: "بلمسة فاخرة" },
  bold: { accent: "rose", name: "حضور لافت", order: ["offers", "featured", "products", "collections", "reviews", "faq", "about", "policies"], tag: "بعروض تلفت النظر" },
  calm: { accent: "green", name: "دفء يدوي", order: ["about", "featured", "products", "collections", "reviews", "faq", "policies", "offers"], tag: "مصنوعة بحب وعناية" },
  tech: { accent: "blue", name: "دقّة تقنية", order: ["featured", "products", "offers", "reviews", "faq", "policies", "about", "collections"], tag: "أصلية ومفحوصة بضمان" },
  heritage: { accent: "amber", name: "روح تراثية", order: ["featured", "collections", "products", "about", "reviews", "offers", "faq", "policies"], tag: "أصالة تُهدى" },
  minimal: { accent: "teal", name: "المنتج أولاً", order: ["products", "about", "reviews", "faq", "policies", "featured", "offers", "collections"], off: ["featured", "offers", "collections", "faq", "policies"], tag: "بدون تعقيد" }
};
const CAT_THEMES = { electronics: ["tech", "bold", "minimal"], digital: ["tech", "minimal", "bold"], fashion: ["elegant", "bold", "minimal"], crafts: ["heritage", "calm", "elegant"],
  home: ["calm", "heritage", "elegant"], books: ["calm", "minimal", "elegant"], education: ["calm", "tech", "minimal"], services: ["bold", "minimal", "tech"], other: ["elegant", "bold", "calm"] };
const KW_THEMES = [
  [/عطر|عود|بخور|مجوهر|ذهب|ساعات|فاخر|الماس|حقائب/, ["elegant", "heritage"]],
  [/جوال|الكترون|لابتوب|سماع|برمج|تقني|العاب فيديو|كمبيوتر|شاحن/, ["tech", "minimal"]],
  [/يدوي|حرف|صابون|شموع|كروشيه|خياطه|رسم|فخار/, ["calm", "heritage"]],
  [/تراث|سدو|نحاس|دله|قهوه|تمر|بخور|شعبي/, ["heritage", "elegant"]],
  [/ملابس|ازياء|عباي|فاشن|احذيه|شنط/, ["elegant", "bold"]],
  [/شباب|رياضه|العاب|ستريت|طلاب/, ["bold", "tech"]],
  [/كتب|قرطاسيه|دورات|تعليم/, ["calm", "minimal"]]
];
const SEASON = {
  ramadan: { bannerText: "رمضان كريم، عروض الشهر الفضيل", announce: "خصومات رمضان على منتجات مختارة، اطلب مبكراً يوصلك قبل العيد" },
  eid: { bannerText: "عيدكم مبارك، هدايا العيد هنا", announce: "هدايا العيد جاهزة للشحن، اطلب الحين ويوصلك بالوقت" },
  national: { bannerText: "اليوم الوطني السعودي، فخر يجمعنا", announce: "عروض اليوم الوطني لفترة محدودة، لا تفوّتها" },
  none: { bannerText: "جودة تستاهل ثقتك", announce: "شحن سريع ودفع آمن بالضمان على كل الطلبات" }
};
/* Arabic normalisation for the rule-based matching (diacritics, alef / taa marbuta / yaa forms) */
const norm = (s) => String(s || "").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
const words = (s) => norm(s).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).map((w) => (w.length > 3 ? w.replace(/^ال/, "") : w)).filter((w) => w.length > 1);

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const nowIso = () => new Date().toISOString();
  const today = () => nowIso().slice(0, 10);
  const cut = (v, n) => [...String(v ?? "")].filter((c) => c === "\n" || c.charCodeAt(0) >= 32).join("").trim().slice(0, n);
  const one = (v, n) => cut(v, n).replace(/\s+/g, " ");
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const hit = (key, who) => { if (rl?.hit && !rl.hit(key, who)) throw E.rate(); };
  const bad = (msg) => fail(400, "design_invalid", msg);
  const parseObj = (v) => { if (v && typeof v === "object") return v; try { const x = JSON.parse(v || "{}"); return x && typeof x === "object" && !Array.isArray(x) ? x : {}; } catch { return {}; } };
  const parseArr = (v) => { if (Array.isArray(v)) return v; try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } };
  const dateOk = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");

  /* ======================= design document ======================= */
  const defaults = (theme = "elegant") => ({
    theme, sections: PRESET[theme].order.map((id) => ({ id, on: !(PRESET[theme].off || []).includes(id) })),
    banner: null, logo: null, bannerText: "", announce: "", featured: [], collections: [], faq: [], policies: { shipping: "", returns: "", other: "" },
    hours: "", vacation: { on: false, note: "", until: "" }, coupons: []
  });
  const designRow = async (uid) => db.get("SELECT design FROM market_store_design WHERE user_id=$1", [uid]);
  async function designOf(uid) {
    const r = await designRow(uid), d = parseObj(r?.design), base = defaults(THEMES.includes(d.theme) ? d.theme : "elegant");
    return { ...base, ...d, policies: { ...base.policies, ...(d.policies || {}) }, vacation: { ...base.vacation, ...(d.vacation || {}) } };
  }
  const vacationNow = (d) => !!(d.vacation?.on && (!d.vacation.until || d.vacation.until >= today()));
  const sectionsOf = (v) => {
    if (!Array.isArray(v)) throw bad("ترتيب الأقسام غير صالح");
    const seen = new Set(), out = [];
    for (const x of v.slice(0, SECTIONS.length)) {
      const sid = typeof x === "string" ? x : x?.id;
      if (!SECTIONS.includes(sid)) throw bad("قسم غير معروف");
      if (seen.has(sid)) continue;
      seen.add(sid); out.push({ id: sid, on: typeof x === "string" ? true : x.on !== false });
    }
    for (const sid of SECTIONS) if (!seen.has(sid)) out.push({ id: sid, on: false });
    return out;
  };
  async function ownMedia(user, mid) {
    if (mid === null || mid === "") return null;
    const m = await db.get("SELECT id, owner, kind FROM media WHERE id=$1", [str(mid).slice(0, 80)]);
    if (!m || m.owner !== user.id || m.kind !== "image") throw fail(400, "images_invalid", "استخدم صورة رفعتها أنت");
    return m.id;
  }
  async function mediaUrls(ids) {
    const list = [...new Set(ids.filter(Boolean))], out = new Map();
    if (list.length) for (const x of await db.all(`SELECT id, storage_key, variants FROM media WHERE id IN (${inList(list)})`, list)) { const v = parseObj(x.variants); out.set(x.id, v.original || "/media/" + x.storage_key); }
    return out;
  }
  /* strict merge of a partial design over the stored one: known keys only, capped sizes, own listings / own images only */
  async function validate(user, b, prev) {
    if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("بيانات التصميم غير صالحة");
    if (JSON.stringify(b).length > 24000) throw bad("التصميم أكبر من المسموح");
    const d = { ...prev };
    const own = new Set((await db.all("SELECT id FROM market_listings WHERE seller_id=$1 AND status IN ('active','sold_out','paused')", [user.id])).map((x) => x.id));
    const ids = (v, n) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x)).filter((x) => own.has(x)))].slice(0, n) : []);
    if (b.theme !== undefined) { if (!THEMES.includes(b.theme)) throw bad("ثيم غير معروف"); d.theme = b.theme; }
    if (b.sections !== undefined) d.sections = sectionsOf(b.sections);
    if (b.banner !== undefined) d.banner = await ownMedia(user, b.banner);
    if (b.logo !== undefined) d.logo = await ownMedia(user, b.logo);
    if (b.bannerText !== undefined) d.bannerText = one(b.bannerText, 80);
    if (b.announce !== undefined) d.announce = one(b.announce, 120);
    if (b.hours !== undefined) d.hours = one(b.hours, 80);
    if (b.featured !== undefined) { if (Array.isArray(b.featured) && b.featured.length > 8) throw bad("المنتجات المميزة حتى 8"); d.featured = ids(b.featured, 8); }
    if (b.collections !== undefined) {
      if (!Array.isArray(b.collections) || b.collections.length > 6) throw bad("المجموعات حتى 6");
      d.collections = b.collections.map((c) => ({ title: one(c?.title, 40), ids: ids(c?.ids, 12) })).filter((c) => c.title);
    }
    if (b.faq !== undefined) {
      if (!Array.isArray(b.faq) || b.faq.length > 10) throw bad("الأسئلة الشائعة حتى 10");
      d.faq = b.faq.map((x) => ({ q: one(x?.q, 120), a: cut(x?.a, 500) })).filter((x) => x.q && x.a);
    }
    if (b.policies !== undefined) { const p = b.policies && typeof b.policies === "object" ? b.policies : {}; d.policies = { shipping: cut(p.shipping, 600), returns: cut(p.returns, 600), other: cut(p.other, 600) }; }
    if (b.vacation !== undefined) { const v = b.vacation && typeof b.vacation === "object" ? b.vacation : {}; d.vacation = { on: v.on === true, note: one(v.note, 160), until: dateOk(v.until) }; }
    if (b.coupons !== undefined) {
      if (!Array.isArray(b.coupons) || b.coupons.length > 5) throw bad("الكوبونات حتى 5");
      const seen = new Set();
      d.coupons = b.coupons.map((c) => {
        const code = String(c?.code || "").trim().toUpperCase(), percent = Number(c?.percent);
        if (!/^[A-Z0-9]{3,16}$/.test(code)) throw bad("كود الكوبون من 3 إلى 16 حرفاً إنجليزياً أو رقماً");
        if (!Number.isInteger(percent) || percent < 5 || percent > 50) throw bad("نسبة الكوبون من 5٪ إلى 50٪");
        if (seen.has(code)) throw bad("كود الكوبون مكرر");
        seen.add(code);
        return { code, percent, until: dateOk(c?.until), note: one(c?.note, 60) };
      });
    }
    return d;
  }
  async function saveDesign(user, b) {
    const prev = await designOf(user.id), d = await validate(user, b.design || {}, prev), at = nowIso();
    const json = JSON.stringify(d);
    if (await designRow(user.id)) await db.run("UPDATE market_store_design SET design=$1, updated_at=$2 WHERE user_id=$3", [json, at, user.id]);
    else await db.run("INSERT INTO market_store_design(user_id,design,updated_at) VALUES($1,$2,$3)", [user.id, json, at]);
    if (b.tagline !== undefined || b.about !== undefined || b.accent !== undefined) {
      const s = await db.get("SELECT * FROM market_stores WHERE user_id=$1", [user.id]);
      const v = { tagline: b.tagline !== undefined ? one(b.tagline, 80) : s?.tagline || "", about: b.about !== undefined ? cut(b.about, 600) : s?.about || "",
        accent: b.accent !== undefined ? (ACCENTS.includes(b.accent) ? b.accent : (() => { throw bad("لون غير معروف"); })()) : s?.accent || "violet" };
      if (s) await db.run("UPDATE market_stores SET tagline=$1, about=$2, accent=$3, updated_at=$4 WHERE user_id=$5", [v.tagline, v.about, v.accent, at, user.id]);
      else await db.run("INSERT INTO market_stores(user_id,tagline,about,accent,replies,updated_at) VALUES($1,$2,$3,$4,'[]',$5)", [user.id, v.tagline, v.about, v.accent, at]);
    }
    return editor(user);
  }
  async function editor(user) {
    const [d, s, ls, u] = await Promise.all([designOf(user.id), db.get("SELECT * FROM market_stores WHERE user_id=$1", [user.id]),
      db.all("SELECT * FROM market_listings WHERE seller_id=$1 AND status IN ('active','sold_out','paused') ORDER BY created_at DESC LIMIT 100", [user.id]),
      db.get("SELECT id, handle, name, avatar FROM users WHERE id=$1", [user.id])]);
    const urls = await mediaUrls([d.banner, d.logo]), cards = await M().cards(ls, user);
    return { store: { handle: u.handle, name: u.name, avatar: u.avatar || null, tagline: s?.tagline || "", about: s?.about || "", accent: ACCENTS.includes(s?.accent) ? s.accent : "violet", replies: parseArr(s?.replies) },
      design: { ...d, bannerUrl: urls.get(d.banner) || null, logoUrl: urls.get(d.logo) || null, vacationNow: vacationNow(d) },
      listings: cards.map((c) => ({ id: c.id, title: c.title, category: c.category, price: c.price, cover: c.cover, status: c.status })), themes: THEMES, sections: SECTIONS };
  }

  /* ======================= trust strip + badges ======================= */
  async function trust(uid) {
    const [rev, done, ship, ans] = await Promise.all([
      db.all("SELECT rating, COUNT(*) AS n FROM market_reviews WHERE seller_id=$1 AND hidden=0 GROUP BY rating", [uid]),
      db.get("SELECT COUNT(*) AS n FROM market_orders WHERE seller_id=$1 AND status='completed'", [uid]),
      db.all("SELECT paid_at, shipped_at FROM market_orders WHERE seller_id=$1 AND shipped_at IS NOT NULL AND paid_at IS NOT NULL ORDER BY created_at DESC LIMIT 40", [uid]),
      db.all("SELECT created_at, answered_at FROM market_questions WHERE seller_id=$1 AND answered_at IS NOT NULL ORDER BY created_at DESC LIMIT 40", [uid])
    ]);
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of rev) dist[Number(r.rating)] = Number(r.n);
    const count = Object.values(dist).reduce((a, b) => a + b, 0), avg = count ? Math.round((Object.entries(dist).reduce((a, [k, n]) => a + Number(k) * n, 0) / count) * 10) / 10 : 0;
    const span = (rows, a, b) => { const xs = rows.map((r) => Date.parse(r[b]) - Date.parse(r[a])).filter((x) => Number.isFinite(x) && x >= 0); return xs.length ? { n: xs.length, avg: xs.reduce((p, q) => p + q, 0) / xs.length } : { n: 0, avg: 0 }; };
    const sh = span(ship, "paid_at", "shipped_at"), rp = span(ans, "created_at", "answered_at"), sales = Number(done?.n || 0);
    const trusted = (await ctx.services.marketPlus?.trustedSet?.([uid]))?.has(uid) || false;
    const badges = [];
    if (trusted) badges.push({ id: "trusted", label: "بائع موثوق" });
    if (sales >= 100) badges.push({ id: "orders100", label: "١٠٠+ طلب مكتمل" });
    else if (sales >= 10) badges.push({ id: "orders10", label: "١٠+ طلبات مكتملة" });
    else if (sales >= 1) badges.push({ id: "first", label: "أول طلب مكتمل" });
    if (rp.n >= 3 && rp.avg <= 12 * 36e5) badges.push({ id: "fastReply", label: "يرد بسرعة" });
    if (sh.n >= 3 && sh.avg <= 2 * DAY) badges.push({ id: "fastShip", label: "شحن سريع" });
    return { rating: { avg, count, distribution: dist }, sales, shipDays: sh.n ? Math.max(1, Math.ceil(sh.avg / DAY)) : null, trusted, badges };
  }

  /* ======================= public storefront ======================= */
  async function front(viewer, handle) {
    const u = await db.get("SELECT id, handle, name, avatar, status, created_at FROM users WHERE LOWER(handle)=LOWER($1)", [String(handle || "").replace(/^@/, "").slice(0, 60)]);
    if (!u || u.status !== "active") throw E.nf("المتجر غير موجود");
    const mine = !!viewer && viewer.id === u.id;
    const [d, s, rows, t, f, following, revs] = await Promise.all([
      designOf(u.id), db.get("SELECT * FROM market_stores WHERE user_id=$1", [u.id]),
      db.all("SELECT * FROM market_listings WHERE seller_id=$1 AND status IN ('active','sold_out') ORDER BY CASE WHEN status='active' THEN 0 ELSE 1 END, created_at DESC LIMIT 60", [u.id]),
      trust(u.id), db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [u.id]),
      viewer && !mine ? db.get("SELECT 1 AS x FROM market_follows WHERE user_id=$1 AND seller_id=$2", [viewer.id, u.id]) : null,
      db.all("SELECT r.id, r.rating, r.text, r.reply, r.created_at, r.listing_id, b.handle AS bh, b.name AS bn FROM market_reviews r LEFT JOIN users b ON b.id=r.buyer_id WHERE r.seller_id=$1 AND r.hidden=0 ORDER BY r.created_at DESC LIMIT 6", [u.id])
    ]);
    if (!mine) await db.run("INSERT INTO market_store_views(user_id,day,views) VALUES($1,$2,1) ON CONFLICT (user_id, day) DO UPDATE SET views = market_store_views.views + 1", [u.id, today()]).catch(() => {});
    const cards = await M().cards(rows, viewer || null), urls = await mediaUrls([d.banner, d.logo]);
    const have = new Set(cards.map((c) => c.id)), keep = (xs) => (xs || []).filter((x) => have.has(x));
    const cats = {};
    for (const c of cards) cats[c.category] = (cats[c.category] || 0) + 1;
    const titles = new Map(rows.map((r) => [r.id, r.title]));
    const origin = String(process.env.PUBLIC_ORIGIN || "").replace(/\/+$/, "");
    const away = vacationNow(d);
    return { store: {
      seller: { id: u.id, handle: u.handle, name: u.name, avatar: u.avatar || null }, mine, following: !!following, followers: Number(f?.n || 0), since: u.created_at,
      tagline: s?.tagline || "", about: s?.about || "", accent: ACCENTS.includes(s?.accent) ? s.accent : PRESET[d.theme].accent,
      theme: d.theme, sections: d.sections, bannerUrl: urls.get(d.banner) || null, logoUrl: urls.get(d.logo) || null, bannerText: d.bannerText, announce: d.announce,
      featured: keep(d.featured), collections: d.collections.map((c) => ({ title: c.title, ids: keep(c.ids) })).filter((c) => c.ids.length),
      faq: d.faq, policies: d.policies, hours: d.hours, vacation: away ? { on: true, note: d.vacation.note, until: d.vacation.until } : { on: false },
      coupons: d.coupons.filter((c) => !c.until || c.until >= today()).map((c) => ({ code: c.code, percent: c.percent, until: c.until, note: c.note })),
      ...t, categories: Object.entries(cats).map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n),
      reviews: revs.map((r) => ({ id: r.id, rating: Number(r.rating), text: r.text || "", reply: r.reply || null, createdAt: r.created_at, buyer: { handle: r.bh, name: r.bn }, listingTitle: titles.get(r.listing_id) || null })),
      link: `${origin}/#/market/seller/${encodeURIComponent(u.handle)}`
    }, listings: cards };
  }

  /* ======================= stats ======================= */
  async function stats(user) {
    const since = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
    const days = await db.all("SELECT day, views FROM market_store_views WHERE user_id=$1 AND day >= $2 ORDER BY day", [user.id, since(29)]);
    const map = new Map(days.map((x) => [x.day, Number(x.views)]));
    const daily = Array.from({ length: 14 }, (_, i) => { const dd = since(13 - i); return { day: dd, views: map.get(dd) || 0 }; });
    const sum = (n) => days.filter((x) => x.day >= since(n - 1)).reduce((a, x) => a + Number(x.views), 0);
    const top = await db.all("SELECT id, title, views FROM market_listings WHERE seller_id=$1 AND status IN ('active','sold_out') ORDER BY views DESC, created_at DESC LIMIT 5", [user.id]);
    const o30 = await db.get("SELECT COUNT(*) AS n FROM market_orders WHERE seller_id=$1 AND created_at >= $2 AND status NOT IN ('pending_payment','cancelled')", [user.id, new Date(Date.now() - 30 * DAY).toISOString()]);
    const fl = await db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [user.id]);
    return { views: { today: map.get(today()) || 0, week: sum(7), month: sum(30) }, daily, topViewed: top.map((x) => ({ id: x.id, title: x.title, views: Number(x.views || 0) })), orders30: Number(o30?.n || 0), followers: Number(fl?.n || 0) };
  }

  /* ======================= store score /100 (rule-based) ======================= */
  async function score(user) {
    const [d, s, u] = await Promise.all([designOf(user.id), db.get("SELECT * FROM market_stores WHERE user_id=$1", [user.id]), db.get("SELECT avatar FROM users WHERE id=$1", [user.id])]);
    const ls = await db.all("SELECT id, title, description, images, price, category FROM market_listings WHERE seller_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 100", [user.id]);
    const fixes = [];
    let pts = 0;
    const add = (ok, n, fix) => { if (ok === true) pts += n; else if (typeof ok === "number") { pts += Math.round(n * ok); if (ok < 1) fixes.push({ ...fix, pts: n - Math.round(n * ok) }); } else fixes.push({ ...fix, pts: n }); };
    add(!!s?.tagline, 8, { key: "tagline", text: "أضف شعاراً قصيراً يقول وش تبيع ولمن", go: "content" });
    add((s?.about || "").length >= 60, 8, { key: "about", text: "اكتب نبذة عن متجرك (60 حرفاً على الأقل)", go: "content" });
    add(!!(d.banner || d.bannerText), 6, { key: "banner", text: "أضف صورة غلاف أو عنواناً على الغلاف", go: "design" });
    add(!!(d.logo || u?.avatar), 5, { key: "logo", text: "أضف شعار المتجر (صورة)", go: "design" });
    add(ls.length >= 3 ? true : ls.length / 3, 12, { key: "listings", text: `انشر ${3 - ls.length > 0 ? 3 - ls.length : 0} منتج إضافي على الأقل، المتاجر الغنية تبيع أكثر`, go: "new" });
    const noPics = ls.filter((l) => parseArr(l.images).length < 2), shortD = ls.filter((l) => (l.description || "").trim().length < 80);
    if (ls.length) {
      add(1 - noPics.length / ls.length, 14, { key: "photos", text: `أضف صورتين على الأقل لـ: ${noPics.slice(0, 3).map((l) => `«${one(l.title, 40)}»`).join("، ")}`, go: noPics[0] ? "listing:" + noPics[0].id : "" });
      add(1 - shortD.length / ls.length, 12, { key: "descriptions", text: `وصف قصير في: ${shortD.slice(0, 3).map((l) => `«${one(l.title, 40)}»`).join("، ")} — اكتب 80 حرفاً على الأقل`, go: shortD[0] ? "listing:" + shortD[0].id : "" });
      const cats = [...new Set(ls.map((l) => l.category))], far = [];
      for (const c of cats) {
        const comp = (await db.all("SELECT price FROM market_listings WHERE category=$1 AND seller_id<>$2 AND status='active' ORDER BY price LIMIT 200", [c, user.id])).map((x) => Number(x.price));
        if (comp.length < 3) continue;
        const med = comp[Math.floor(comp.length / 2)];
        for (const l of ls.filter((x) => x.category === c)) { const p = Number(l.price); if (p > med * 1.8 || p < med * 0.5) far.push({ l, med, hi: p > med }); }
      }
      add(far.length ? Math.max(0, 1 - far.length / ls.length) : true, 10, far[0] ? { key: "price", text: `سعر «${one(far[0].l.title, 40)}» ${far[0].hi ? "أعلى" : "أقل"} بكثير من السوق (الوسط ${pi(far[0].med)} Pi)، راجعه`, go: "listing:" + far[0].l.id } : {});
    } else { fixes.push({ key: "photos", text: "أضف منتجات بصور واضحة", pts: 14, go: "new" }, { key: "descriptions", text: "اكتب أوصافاً تفصيلية لمنتجاتك", pts: 12, go: "new" }); pts += 10; }
    add(d.faq.length >= 2, 6, { key: "faq", text: "أضف سؤالين شائعين على الأقل (المساعد يقدر يكتبها لك)", go: "content" });
    add(!!(d.policies.shipping && d.policies.returns), 6, { key: "policies", text: "اكتب سياسة الشحن والاسترجاع", go: "content" });
    add(!!(d.featured.length || d.collections.length), 5, { key: "featured", text: "اختر منتجات مميزة أو اعمل مجموعة", go: "sections" });
    add(parseArr(s?.replies).length > 0, 4, { key: "replies", text: "جهّز ردوداً سريعة للمشترين", go: "replies" });
    const on = new Set(d.sections.filter((x) => x.on).map((x) => x.id)), sale = ls.length ? await db.get(`SELECT COUNT(*) AS n FROM market_sales WHERE ends_at > $1 AND listing_id IN (${inList(ls.map((l) => l.id), 2)})`, [nowIso(), ...ls.map((l) => l.id)]) : { n: 0 };
    const empty = [on.has("featured") && !d.featured.length && "featured", on.has("collections") && !d.collections.length && "collections", on.has("faq") && !d.faq.length && "faq",
      on.has("policies") && !(d.policies.shipping || d.policies.returns || d.policies.other) && "policies", on.has("offers") && !Number(sale?.n) && "offers", on.has("about") && !s?.about && "about"].filter(Boolean);
    add(!empty.length, 4, { key: "empty", text: `أقسام ظاهرة وفاضية: ${empty.map((x) => SEC_AR[x]).join("، ")} — عبّها أو أخفها`, go: "sections" });
    return { score: Math.max(0, Math.min(100, pts)), fixes: fixes.filter((x) => x.text).sort((a, b) => b.pts - a.pts) };
  }

  /* ======================= AI (caller's own AI Core connection) with rule-based fallbacks ======================= */
  const SYS = "أنت «مصمم المتجر» في سوق مجتمع بلس. تصمم واجهات متاجر عربية احترافية وتكتب محتواها بالعربية المبسطة، بصدق وبدون مبالغة " +
    "ولا وعود لم يذكرها البائع، ولا تقترح الدفع أو التواصل خارج التطبيق. أجب بـ JSON صالح فقط.";
  async function ai(user, prompt, maxTokens = 900) {
    const core = ctx.aiCore;
    if (!core || !user) return null;
    try {
      await core.perms.requireUse(user);
      const r = await core.router.resolve(user, "assistant");
      if (!r) return null;
      const out = await core.router.complete(user, { feature: "assistant", system: SYS, messages: [{ role: "user", content: prompt }], maxTokens, json: true });
      const j = L.parseJson(out.text || "");
      return j && typeof j === "object" ? j : null;
    } catch (e) { if (e?.status === 429) throw e; return null; }
  }
  const sectionsFor = (theme, order) => { const o = (Array.isArray(order) && order.length ? order : PRESET[theme].order).filter((x) => SECTIONS.includes(x)); const all = [...new Set([...o, ...SECTIONS])]; return all.map((id) => ({ id, on: o.includes(id) && !(theme === "minimal" && !Array.isArray(order) && (PRESET.minimal.off || []).includes(id)) })); };
  async function listingCats(uid) { return (await db.all("SELECT category, COUNT(*) AS n FROM market_listings WHERE seller_id=$1 AND status='active' GROUP BY category ORDER BY n DESC", [uid])).map((x) => x.category); }
  function ruleProposals(what, audience, cats) {
    const n = norm(what + " " + audience), picked = [];
    for (const [re, ths] of KW_THEMES) if (re.test(n)) picked.push(...ths);
    for (const c of cats) picked.push(...(CAT_THEMES[c] || []));
    picked.push("elegant", "bold", "calm", "tech", "heritage", "minimal");
    const themes = [...new Set(picked)].slice(0, 3), subject = one(what, 40) || (cats[0] ? CATS[cats[0]] : "منتجات مختارة"), who = one(audience, 40);
    return themes.map((th) => ({ name: PRESET[th].name, theme: th, accent: PRESET[th].accent, sections: sectionsFor(th),
      tagline: one(`${subject} ${PRESET[th].tag}`, 80),
      about: cut(`متجر ${subject}${who ? ` لـ${who}` : ""}. نختار كل منتج بعناية ونوصف بصدق، والدفع آمن بالضمان داخل مجتمع بلس، ونرد على أسئلتك بسرعة.`, 600),
      bannerText: one({ elegant: `${subject}، لمن يقدّر التفاصيل`, bold: `${subject} بأقوى العروض`, calm: `${subject} بلمسة دافئة`, tech: `${subject} أصلية بضمان`, heritage: `${subject} بروح أصيلة`, minimal: subject }[th], 80),
      announce: th === "bold" ? "عروض لفترة محدودة، لا تفوّتها" : "دفع آمن بالضمان وشحن لكل المدن" }));
  }
  const cleanProposal = (p, fb) => {
    if (!p || typeof p !== "object") return fb;
    const th = THEMES.includes(p.theme) ? p.theme : fb.theme;
    const order = Array.isArray(p.sections) ? p.sections.map((x) => (typeof x === "string" ? x : x?.id)).filter((x) => SECTIONS.includes(x)) : null;
    return { name: one(p.name, 30) || PRESET[th].name, theme: th, accent: ACCENTS.includes(p.accent) ? p.accent : PRESET[th].accent, sections: order && order.length >= 2 ? sectionsFor(th, order) : sectionsFor(th),
      tagline: one(p.tagline, 80) || fb.tagline, about: cut(p.about, 600) || fb.about, bannerText: one(p.bannerText, 80) || fb.bannerText, announce: one(p.announce, 120) || fb.announce };
  };
  async function aiDesign(user, b) {
    hit("store_advisor", user.id);
    const what = cut(b.what, 300), audience = cut(b.audience, 160), cats = await listingCats(user.id);
    if (what.length < 2 && !cats.length) throw fail(400, "too_short", "اكتب وش تبيع عشان أصمم لك");
    const fb = ruleProposals(what, audience, cats);
    const j = await ai(user, `البائع يبيع: ${what || "—"}\nجمهوره: ${audience || "—"}\nفئات منتجاته: ${cats.map((c) => CATS[c]).join("، ") || "—"}\n\n` +
      `الثيمات المتاحة: ${THEMES.map((t) => `${t} (${TH_AR[t]})`).join("، ")}. الألوان: ${ACCENTS.join(", ")}. الأقسام: ${SECTIONS.join(", ")}.\n` +
      `اقترح 3 تصاميم مختلفة فعلاً (ثيم مختلف لكل واحد). أعد JSON: {"proposals": [{"name": "اسم قصير", "theme": "", "accent": "", "sections": ["ترتيب الأقسام الظاهرة"], "tagline": "حتى 70 حرفاً", "about": "نبذة 2-3 جمل", "bannerText": "عنوان الغلاف حتى 60 حرفاً", "announce": "شريط إعلان حتى 100 حرف"}]}`, 1400);
    if (j && Array.isArray(j.proposals) && j.proposals.length) {
      const out = j.proposals.slice(0, 3).map((p, i) => cleanProposal(p, fb[i] || fb[0]));
      if (out.length) return { proposals: out, ai: true };
    }
    return { proposals: fb, ai: false };
  }
  const SEC_RE = [[/عروض|خصوم|تخفيض/, "offers"], [/مميز/, "featured"], [/مجموع|تشكيل/, "collections"], [/كل المنتجات|المنتجات|منتجات/, "products"], [/تقييم|اراء|مراجع/, "reviews"], [/اسئله|سؤال/, "faq"], [/سياس|شحن|استرجاع|ارجاع/, "policies"], [/عن المتجر|نبذه|من نحن/, "about"]];
  const COL_RE = [[/بنفسج/, "violet"], [/فيروز|تركواز|تيل/, "teal"], [/كهرمان|برتقال|ذهبي/, "amber"], [/وردي|احمر|زهري/, "rose"], [/ازرق|كحلي/, "blue"], [/اخضر|زيتي/, "green"]];
  const TH_RE = [[/افخم|فخم|راقي|ارقي|فخامه|انيق|اناقه/, "elegant"], [/جري|اجرا|لافت|ملفت|حيوي|اقوي/, "bold"], [/هادي|اهدا|ناعم|انعم|دافي|ادفا/, "calm"], [/تقني|عصري|حديث|داكن|مظلم|ليلي/, "tech"], [/تراث|اصيل|شعبي|عربي/, "heritage"], [/بسيط|ابسط|نظيف|مينيمال|خفيف/, "minimal"]];
  function ruleEdit(cmd, d) {
    const n = norm(cmd), patch = {}, summary = [];
    for (const [re, th] of TH_RE) if (re.test(n)) { patch.theme = th; patch.accent = PRESET[th].accent; summary.push(`الثيم ← ${TH_AR[th]}`); break; }
    for (const [re, c] of COL_RE) if (re.test(n)) { patch.accent = c; summary.push("لون المتجر تغيّر"); break; }
    const secs = (d.sections || []).map((x) => ({ ...x }));
    const hits = SEC_RE.filter(([re]) => re.test(n)).map(([, sid]) => sid).filter((x, i, a) => a.indexOf(x) === i);
    for (const sid of hits.slice(0, 2)) {
      const i = secs.findIndex((x) => x.id === sid); if (i < 0) continue;
      const [it] = secs.splice(i, 1);
      if (/اخف|شيل|احذف|بدون|الغ/.test(n)) { it.on = false; secs.splice(i, 0, it); summary.push(`إخفاء «${SEC_AR[sid]}»`); }
      else if (/اخر|نزل|تحت|اخير/.test(n)) { it.on = true; secs.push(it); summary.push(`«${SEC_AR[sid]}» في الأسفل`); }
      else { it.on = true; secs.unshift(it); summary.push(`«${SEC_AR[sid]}» في الأعلى`); }
    }
    if (hits.length) patch.sections = secs;
    return { patch, summary };
  }
  async function aiEdit(user, b) {
    hit("store_advisor", user.id);
    const cmd = cut(b.command, 200);
    if (cmd.length < 2) throw fail(400, "too_short", "اكتب وش تبي تغيّر");
    const d = await designOf(user.id), s = await db.get("SELECT tagline, accent FROM market_stores WHERE user_id=$1", [user.id]);
    const j = await ai(user, `تصميم المتجر الحالي: ${JSON.stringify({ theme: d.theme, accent: s?.accent || "violet", sections: d.sections, bannerText: d.bannerText, announce: d.announce, tagline: s?.tagline || "" })}\n` +
      `الثيمات: ${THEMES.join(", ")}. الألوان: ${ACCENTS.join(", ")}. الأقسام: ${SECTIONS.join(", ")}.\nطلب البائع: «${cmd}»\n\n` +
      `أعد فقط الحقول التي تتغير. JSON: {"patch": {"theme"?: "", "accent"?: "", "sections"?: [{"id": "", "on": true}], "bannerText"?: "", "announce"?: "", "tagline"?: ""}, "summary": ["وصف كل تغيير بجملة قصيرة"]}`, 900);
    let out = null;
    if (j && j.patch && typeof j.patch === "object") {
      const p = {}, src = j.patch;
      if (THEMES.includes(src.theme)) p.theme = src.theme;
      if (ACCENTS.includes(src.accent)) p.accent = src.accent;
      if (Array.isArray(src.sections)) { try { p.sections = sectionsOf(src.sections); } catch { /* ignore an invalid AI section list */ } }
      for (const [k, nn] of [["bannerText", 80], ["announce", 120], ["tagline", 80]]) if (typeof src[k] === "string") p[k] = one(src[k], nn);
      if (Object.keys(p).length) out = { patch: p, summary: (Array.isArray(j.summary) ? j.summary : []).map((x) => one(x, 120)).filter(Boolean).slice(0, 6), ai: true };
    }
    if (!out) { const r = ruleEdit(cmd, d); out = { ...r, ai: false }; }
    if (!Object.keys(out.patch).length) return { patch: {}, summary: [], ai: out.ai, note: "ما فهمت التغيير. جرّب مثلاً: «خلّ المتجر أفخم» أو «قدّم العروض» أو «أخفِ الأسئلة»." };
    return out;
  }
  async function aiContent(user, b) {
    hit("store_advisor", user.id);
    const kind = str(b.kind), occ = SEASON[str(b.occasion)] ? str(b.occasion) : "none";
    if (!["faq", "policies", "collections", "seasonal"].includes(kind)) throw fail(400, "bad_kind", "نوع المحتوى غير معروف");
    const ls = await db.all("SELECT id, title, category, delivery, kind, created_at FROM market_listings WHERE seller_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 60", [user.id]);
    const s = await db.get("SELECT tagline, about FROM market_stores WHERE user_id=$1", [user.id]);
    const ship = ls.some((l) => l.delivery === "shipping"), pickup = ls.some((l) => l.delivery === "pickup"), digital = ls.some((l) => l.delivery === "digital");
    const fb = {
      faq: [
        { q: "كم مدة التوصيل؟", a: ship ? "نشحن خلال يوم إلى يومين عمل، ويضاف رقم الشحنة في صفحة الطلب لتتبعها." : pickup ? "الاستلام شخصي بعد تأكيد الطلب، ونتفق على المكان في محادثة الطلب." : "التسليم يتم بعد تأكيد الطلب مباشرة." },
        { q: "هل الدفع آمن؟", a: "نعم، المبلغ يُحجز بالضمان لدى المنصة ولا يوصلني إلا بعد ما تؤكد الاستلام." },
        { q: "أقدر أرجّع المنتج؟", a: "إذا وصلك مختلف عن الوصف أو تالف، افتح نزاعاً من صفحة الطلب خلال مدة الضمان وأتعاون معك." },
        { q: "كيف أتواصل معك؟", a: "اسأل تحت أي منتج، أو راسلني من محادثة الطلب بعد الشراء." }
      ],
      policies: { shipping: ship ? "نجهّز الطلب ونشحنه خلال 1-2 يوم عمل، ونضيف رقم الشحنة في صفحة الطلب." : digital ? "التسليم رقمي فور تأكيد الطلب." : "الاستلام شخصي أو في الموقع حسب الاتفاق في محادثة الطلب.",
        returns: "إذا وصلك المنتج مختلفاً عن الوصف أو تالفاً، افتح نزاعاً من صفحة الطلب قبل تأكيد الاستلام، والمبلغ محجوز بالضمان حتى يُحل.", other: "الأسعار بعملة Pi وتشمل التغليف. نرد على الأسئلة عادة خلال ساعات." },
      collections: (() => { const by = {}; for (const l of ls) (by[l.category] = by[l.category] || []).push(l.id); const out = [];
        if (ls.length >= 2) out.push({ title: "وصل حديثاً", ids: ls.slice(0, 6).map((l) => l.id) });
        for (const [c, ids] of Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 3)) out.push({ title: `${CATS[c] || "منتجات"} مختارة`, ids: ids.slice(0, 12) });
        return out.slice(0, 4); })(),
      seasonal: SEASON[occ]
    }[kind];
    const ctxText = `المتجر: ${s?.tagline || "—"}\nنبذة: ${one(s?.about, 300) || "—"}\nالمنتجات: ${ls.slice(0, 20).map((l) => `${l.id} | ${one(l.title, 60)} | ${CATS[l.category] || ""} | ${l.delivery}`).join("\n") || "—"}`;
    const ask = {
      faq: `اكتب 4 إلى 6 أسئلة شائعة يسألها المشترون لهذا المتجر مع أجوبة صادقة قصيرة (الدفع بالضمان داخل التطبيق). JSON: {"faq": [{"q": "", "a": ""}]}`,
      policies: `اكتب سياسات قصيرة وواضحة. JSON: {"policies": {"shipping": "", "returns": "", "other": ""}}`,
      collections: `اقترح حتى 4 مجموعات بعناوين جذابة قصيرة (حتى 30 حرفاً) وضع فيها معرّفات المنتجات المناسبة من القائمة فقط. JSON: {"collections": [{"title": "", "ids": [""]}]}`,
      seasonal: `اكتب نص غلاف وشريط إعلان لمناسبة: ${{ ramadan: "رمضان", eid: "العيد", national: "اليوم الوطني السعودي", none: "بدون مناسبة" }[occ]}. JSON: {"bannerText": "حتى 60 حرفاً", "announce": "حتى 100 حرف"}`
    }[kind];
    const j = await ai(user, `${ctxText}\n\n${ask}`, 1100);
    const own = new Set(ls.map((l) => l.id));
    if (j) {
      if (kind === "faq" && Array.isArray(j.faq)) { const f = j.faq.map((x) => ({ q: one(x?.q, 120), a: cut(x?.a, 500) })).filter((x) => x.q && x.a).slice(0, 8); if (f.length) return { kind, faq: f, ai: true }; }
      if (kind === "policies" && j.policies && typeof j.policies === "object") return { kind, policies: { shipping: cut(j.policies.shipping, 600) || fb.shipping, returns: cut(j.policies.returns, 600) || fb.returns, other: cut(j.policies.other, 600) }, ai: true };
      if (kind === "collections" && Array.isArray(j.collections)) { const c = j.collections.map((x) => ({ title: one(x?.title, 40), ids: (Array.isArray(x?.ids) ? x.ids : []).map(String).filter((i) => own.has(i)).slice(0, 12) })).filter((x) => x.title && x.ids.length).slice(0, 6); if (c.length) return { kind, collections: c, ai: true }; }
      if (kind === "seasonal" && (j.bannerText || j.announce)) return { kind, seasonal: { bannerText: one(j.bannerText, 80) || fb.bannerText, announce: one(j.announce, 120) || fb.announce }, ai: true };
    }
    return { kind, [kind]: fb, ai: false };
  }

  /* ======================= visitor assistant ======================= */
  async function visitorAsk(viewer, handle, b, ip) {
    hit("market_assist", viewer?.id || "ip:" + (ip || "?"));
    const q = cut(b.q, 300);
    if (q.length < 2) throw fail(400, "too_short", "اكتب سؤالك");
    const u = await db.get("SELECT id, status FROM users WHERE LOWER(handle)=LOWER($1)", [String(handle || "").replace(/^@/, "").slice(0, 60)]);
    if (!u || u.status !== "active") throw E.nf("المتجر غير موجود");
    const d = await designOf(u.id), ls = await db.all("SELECT * FROM market_listings WHERE seller_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 60", [u.id]);
    const qw = words(q), score = (t) => { const hw = words(t); return qw.reduce((a, w) => a + (hw.some((x) => x.includes(w) || (x.length >= 3 && w.includes(x))) ? 1 : 0), 0); };
    let answer = "", ids = [], usedAi = false;
    if (viewer) {
      const j = await ai(viewer, `أنت مساعد زوار متجر في سوق مجتمع بلس. أجب الزائر من معلومات المتجر فقط، وإذا ما لقيت الجواب قل ذلك واقترح يسأل البائع.\n` +
        `الأسئلة الشائعة: ${d.faq.map((x) => `س: ${x.q} ج: ${x.a}`).join(" | ") || "—"}\nالسياسات: شحن: ${d.policies.shipping || "—"} | استرجاع: ${d.policies.returns || "—"} | أخرى: ${d.policies.other || "—"}\n` +
        `المنتجات (المعرّف | العنوان | السعر Pi | الوصف): ${ls.slice(0, 40).map((l) => `${l.id} | ${one(l.title, 60)} | ${pi(l.price)} | ${one(l.description, 120)}`).join("\n") || "—"}\n\n` +
        `سؤال الزائر: ${q}\nأعد JSON: {"answer": "جواب قصير", "ids": ["حتى 3 معرّفات منتجات مناسبة"]}`, 600);
      if (j && typeof j.answer === "string" && j.answer.trim()) { answer = cut(j.answer, 600); ids = (Array.isArray(j.ids) ? j.ids : []).map(String); usedAi = true; }
    }
    if (!usedAi) {
      const nq = norm(q);
      const faq = d.faq.map((x) => ({ x, s: score(x.q) * 2 + score(x.a) })).sort((a, b) => b.s - a.s)[0];
      if (/شحن|توصيل|يوصل|مده/.test(nq) && d.policies.shipping) answer = d.policies.shipping;
      else if (/استرجاع|ارجاع|ارجع|استبدال|رجع/.test(nq) && d.policies.returns) answer = d.policies.returns;
      else if (faq && faq.s >= 2) answer = faq.x.a;
      ids = ls.map((l) => ({ id: l.id, s: score(`${l.title} ${l.description || ""} ${CATS[l.category] || ""}`) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.id);
      if (!answer) answer = ids.length ? "هذي المنتجات الأقرب لسؤالك من المتجر:" : "ما لقيت جواباً في معلومات المتجر. اسأل البائع تحت أي منتج ويرد عليك.";
    }
    const byId = new Map(ls.map((l) => [l.id, l])), pick = [...new Set(ids)].filter((x) => byId.has(x)).slice(0, 3).map((x) => byId.get(x));
    return { answer, listings: await M().cards(pick, viewer || null), ai: usedAi };
  }

  /* ======================= coupons + vacation (order hooks) ======================= */
  async function couponFor(sellerId, code) {
    const c = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{3,16}$/.test(c)) return null;
    const d = await designOf(sellerId);
    return d.coupons.find((x) => x.code === c && (!x.until || x.until >= today())) || null;
  }
  const discounted = (units, pct) => Math.max(1e5, Math.round((Number(units) * (100 - pct)) / 100));
  async function couponCheck(user, b) {
    const l = await M().getListing(str(b.listingId));
    if (!l || l.status !== "active") throw E.nf("الإعلان غير موجود");
    if (l.seller_id === user.id) throw fail(400, "own_listing", "هذا إعلانك");
    const c = await couponFor(l.seller_id, b.code);
    if (!c) throw fail(400, "coupon_invalid", "كود الخصم غير صالح أو انتهى");
    return { code: c.code, percent: c.percent, price: pi(discounted(l.price, c.percent)), wasPrice: pi(l.price) };
  }
  async function listingInfo(lid) {
    const l = await M().getListing(str(lid));
    if (!l || l.status === "removed") throw E.nf("الإعلان غير موجود");
    const d = await designOf(l.seller_id);
    return { vacation: vacationNow(d) ? { on: true, note: d.vacation.note, until: d.vacation.until } : { on: false }, coupons: d.coupons.some((c) => !c.until || c.until >= today()) };
  }
  M().hooks.beforeOrder.push(async (user, l) => {
    const d = await designOf(l.seller_id);
    if (vacationNow(d)) throw fail(409, "store_away", `المتجر في إجازة${d.vacation.until ? ` حتى ${d.vacation.until}` : ""}، ما يستقبل طلبات جديدة الحين. احفظ المنتج في المفضلة ونرجع لك.`);
  });
  M().hooks.priceFor.push(async (user, l, qty, b) => {
    if (!b || b.coupon === undefined || b.coupon === null || b.coupon === "") return null;
    const c = await couponFor(l.seller_id, b.coupon);
    if (!c) throw fail(400, "coupon_invalid", "كود الخصم غير صالح أو انتهى");
    return discounted(l.price, c.percent);
  });

  /* ======================= routes ======================= */
  R.get("/api/market/store/design", A(async (req) => editor(req.user)));
  R.put("/api/market/store/design", A(async (req) => saveDesign(req.user, body(req))));
  R.get("/api/market/store/stats", A(async (req) => stats(req.user)));
  R.get("/api/market/store/score", A(async (req) => score(req.user)));
  R.post("/api/market/store/ai/design", A(async (req) => aiDesign(req.user, body(req))));
  R.post("/api/market/store/ai/edit", A(async (req) => aiEdit(req.user, body(req))));
  R.post("/api/market/store/ai/content", A(async (req) => aiContent(req.user, body(req))));
  R.post("/api/market/store/coupon", A(async (req) => couponCheck(req.user, body(req))));
  R.get("/api/market/store/listing/:id", async (req) => listingInfo(req.params.id));
  R.get("/api/market/store/front/:handle", async (req) => front(req.user || null, req.params.handle));
  R.post("/api/market/store/ask/:handle", async (req) => visitorAsk(req.user || null, req.params.handle, body(req), req.ip || req.socket?.remoteAddress));

  return { designOf, validate, front, score, stats, ruleProposals, ruleEdit, couponFor, THEMES, SECTIONS };
};
