/* v2.201 «السوق v5 · المرحلة ١» — on top of the community market (services/market.js) and its extras (market-plus.js, market-store.js).
 * Home:    admin promo banners (image, title, link, start / end, order, on / off, season) · «عروض اليوم» (timed discounts ending soonest) ·
 *          «مختار لك» (recently viewed ids sent by the device, saved items, past orders, the topics of the viewer's communities) ·
 *          «الأكثر مبيعاً هذا الأسبوع» (paid orders in the last 7 days) · «وصل حديثاً» · «متاجر من مجتمعاتك» (sellers who share a community).
 * Product: variants (size / colour / capacity, stock each, optional price delta) · a short video (upload ≤ 25 MB, or an https link) ·
 *          reviews of this product with photos, «مشتري مؤكد» and filters · «يُشترى معه غالباً» (co-purchase → same store → same category) ·
 *          «نبّهني» (price drop / back in stock, without saving) · «N يشاهدونه الآن» (distinct viewers in the last 15 minutes, never the seller).
 * Cart:    lines grouped by store, an abandoned-cart reminder once 24 h after the cart last changed, saved shipping addresses.
 * Money paths stay in market.js: an order is still ONE listing through POST /api/market/listings/:id/order → Pi intent → escrow. This file
 * only adds, through market.js hooks, the chosen variant's base price (unitFor, before offers / coupons), its stock (reserve / restore, in
 * the order transaction) and the order metadata (variant + address snapshot). No Pi, escrow, Plus Pro or MJT code is touched. */
"use strict";
const crypto = require("node:crypto");
const { E, HttpError, str, id } = require("../lib/core");
const { pi, toUnits } = require("../lib/ledger");

const DAY = 864e5, MIN = 6e4;
const SEASONS = { "": "", ramadan: "رمضان", eid: "العيد", national: "اليوم الوطني", founding: "يوم التأسيس", white_friday: "الجمعة البيضاء", school: "العودة للمدارس" };
const CAT_AR = { electronics: "الإلكترونيات", fashion: "الأزياء", home: "المنزل", books: "الكتب", digital: "المنتجات الرقمية", services: "الخدمات", education: "التعليم", crafts: "الحِرف اليدوية", other: "منوعات" };
/* a community's topic / name → market categories (for «مختار لك») */
const TOPIC_CATS = [
  [/tech|dev|program|code|games?|gaming|pi\b|تقني|برمج|العاب|ألعاب|جوال|كمبيوتر/i, ["electronics", "digital"]],
  [/design|art|craft|تصميم|فن|رسم|حرف|يدوي/i, ["crafts", "digital"]],
  [/book|read|learn|study|educat|career|mentor|كتب|قراءة|تعلم|تعليم|دراسة|مهن/i, ["books", "education"]],
  [/fashion|style|beauty|أزياء|موضة|جمال|عطور|عطر/i, ["fashion"]],
  [/home|family|cook|food|decor|منزل|بيت|طبخ|أسرة|ديكور|قهوة/i, ["home"]],
  [/startup|business|market|ريادة|أعمال|تسويق|مشاريع/i, ["services", "digital"]]
];
const LIVE = "l.status='active' AND u.status='active'";
const PAID = "('pending_payment','cancelled','refunded')"; // order states that are not a sale
const VIDEO_MAX = 25 * 1024 * 1024;

module.exports = (ctx) => {
  const { db, bus } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();
  const fail = (status, code, msg) => new HttpError(status, msg, code);
  const nowIso = (t) => new Date(t ?? Date.now()).toISOString();
  const cut = (v, n) => [...String(v ?? "")].filter((c) => c.charCodeAt(0) >= 32).join("").replace(/\s+/g, " ").trim().slice(0, n);
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const isAdmin = (u) => u?.role === "admin";
  const notify = (uid, kind, o) => M().notify(uid, kind, o);
  const brief = (u) => (u ? { id: u.id, handle: u.handle, name: u.name, avatar: u.avatar || null } : null);
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v || ""); } catch { return d; } };
  const safe = (f) => async (e) => { try { await f(e); } catch (err) { logger.warn?.("market-v5 event failed", { err: err.message }); } };
  async function users(ids) {
    const list = [...new Set(ids.filter(Boolean))], m = new Map();
    if (list.length) for (const u of await db.all(`SELECT id, handle, name, avatar, status FROM users WHERE id IN (${inList(list)})`, list)) m.set(u.id, u);
    return m;
  }
  async function mediaUrls(ids) {
    const list = [...new Set(ids.filter((x) => typeof x === "string" && x))], m = new Map();
    if (!list.length) return m;
    for (const r of await db.all(`SELECT id, owner, kind, status, storage_key, variants, size FROM media WHERE id IN (${inList(list)})`, list)) {
      const v = parse(r.variants, {}) || {}, url = v.mp4 || v.original || "/media/" + r.storage_key;
      m.set(r.id, { id: r.id, owner: r.owner, kind: r.kind, status: r.status, size: Number(r.size) || 0, url, thumb: v.thumb || v.sm || v.poster || url, poster: v.poster || null });
    }
    return m;
  }
  const listingOr404 = async (lid) => { const l = await M().getListing(str(lid)); if (!l || l.status === "removed") throw E.nf("الإعلان غير موجود"); return l; };
  const ownListing = async (user, lid) => { const l = await listingOr404(lid); if (l.seller_id !== user.id) throw E.forbid("هذا الإعلان ليس لك"); return l; };
  const cards = (rows, viewer) => M().cards(rows, viewer || null);

  /* ======================= banners (admin) ======================= */
  const isoOrNull = (v, end) => {
    if (v === undefined || v === null || v === "") return null;
    const s = String(v).trim(), t = Date.parse(s);
    if (!Number.isFinite(t)) throw fail(400, "banner_invalid", "تاريخ غير صالح");
    return new Date(t + (end && /^\d{4}-\d{2}-\d{2}$/.test(s) ? DAY : 0)).toISOString(); // a date-only end means «until the end of that day»
  };
  const okLink = (v) => { const s = cut(v, 300); if (!s) return null; if (/^#\/[\w\-/?=&%.]*$/.test(s) || /^https:\/\/[^\s"'<>]+$/i.test(s)) return s; throw fail(400, "banner_invalid", "الرابط يبدأ بـ #/ (صفحة في التطبيق) أو https://"); };
  async function okImage(v) {
    if (v === undefined || v === null || v === "") return null;
    const s = String(v);
    if (/^\/demo\/market\/[\w-]+\.(webp|jpg|png)$/.test(s)) return s;
    const m = (await mediaUrls([s])).get(s);
    if (!m || m.kind !== "image" || m.status === "failed") throw fail(400, "banner_invalid", "الصورة لازم تكون من رفعك");
    return s;
  }
  async function bannerClient(rows) {
    const mm = await mediaUrls(rows.map((r) => r.image).filter((x) => x && !x.startsWith("/")));
    return rows.map((r) => {
      const im = r.image ? (r.image.startsWith("/") ? { url: r.image, thumb: r.image } : mm.get(r.image)) : null;
      return { id: r.id, title: r.title, subtitle: r.subtitle || "", image: im ? { url: im.url, thumb: im.thumb } : null, imageId: r.image || null, link: r.link || null,
        season: r.season || "", seasonLabel: SEASONS[r.season || ""] || "", position: Number(r.position) || 0, active: !!Number(r.active), startsAt: r.starts_at || null, endsAt: r.ends_at || null };
    });
  }
  async function activeBanners(t = Date.now()) {
    const n = nowIso(t);
    return bannerClient(await db.all("SELECT * FROM market_banners WHERE active=1 AND (starts_at IS NULL OR starts_at <= $1) AND (ends_at IS NULL OR ends_at > $1) ORDER BY position ASC, created_at ASC LIMIT 8", [n]));
  }
  async function readBanner(b, old = {}) {
    const has = (k) => b[k] !== undefined;
    const title = has("title") ? cut(b.title, 60) : old.title;
    if (!title || [...title].length < 2) throw fail(400, "banner_invalid", "اكتب عنواناً للبانر (حرفين على الأقل)");
    const season = has("season") ? String(b.season || "") : old.season || "";
    if (!(season in SEASONS)) throw fail(400, "banner_invalid", "موسم غير معروف");
    const out = { title, subtitle: has("subtitle") ? cut(b.subtitle, 120) || null : old.subtitle || null, link: has("link") ? okLink(b.link) : old.link || null, season,
      image: has("image") ? await okImage(b.image) : old.image || null, starts_at: has("startsAt") ? isoOrNull(b.startsAt) : old.starts_at || null, ends_at: has("endsAt") ? isoOrNull(b.endsAt, true) : old.ends_at || null,
      active: has("active") ? (b.active ? 1 : 0) : old.active ?? 1, position: has("position") ? Math.max(0, Math.min(99, parseInt(b.position, 10) || 0)) : Number(old.position) || 0 };
    if (out.starts_at && out.ends_at && out.ends_at <= out.starts_at) throw fail(400, "banner_invalid", "تاريخ النهاية لازم يكون بعد البداية");
    return out;
  }
  async function adminList() { return { items: await bannerClient(await db.all("SELECT * FROM market_banners ORDER BY position ASC, created_at ASC LIMIT 50")), seasons: SEASONS }; }
  async function createBanner(user, b) {
    const n = await db.get("SELECT COUNT(*) AS n FROM market_banners");
    if (Number(n?.n) >= 20) throw fail(409, "limit", "الحد 20 بانر، احذف بانراً قديماً أولاً");
    const x = await readBanner(b), bid = id("mb"), at = nowIso();
    if (b.position === undefined) x.position = Number((await db.get("SELECT MAX(position) AS m FROM market_banners"))?.m ?? -1) + 1;
    await db.run("INSERT INTO market_banners(id,title,subtitle,image,link,season,position,active,starts_at,ends_at,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)",
      [bid, x.title, x.subtitle, x.image, x.link, x.season, x.position, x.active, x.starts_at, x.ends_at, user.id, at]);
    return { banner: (await bannerClient([await db.get("SELECT * FROM market_banners WHERE id=$1", [bid])]))[0] };
  }
  async function updateBanner(bid, b) {
    const old = await db.get("SELECT * FROM market_banners WHERE id=$1", [str(bid)]);
    if (!old) throw E.nf("البانر غير موجود");
    const x = await readBanner(b, old);
    await db.run("UPDATE market_banners SET title=$1, subtitle=$2, image=$3, link=$4, season=$5, position=$6, active=$7, starts_at=$8, ends_at=$9, updated_at=$10 WHERE id=$11",
      [x.title, x.subtitle, x.image, x.link, x.season, x.position, x.active, x.starts_at, x.ends_at, nowIso(), old.id]);
    return { banner: (await bannerClient([await db.get("SELECT * FROM market_banners WHERE id=$1", [old.id])]))[0] };
  }
  async function orderBanners(b) {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 50);
    for (const [i, x] of ids.entries()) await db.run("UPDATE market_banners SET position=$1, updated_at=$2 WHERE id=$3", [i, nowIso(), x]);
    return adminList();
  }

  /* ======================= home rails ======================= */
  const validIds = (raw) => [...new Set(String(raw || "").split(",").map((x) => x.trim()).filter((x) => /^[\w-]{1,64}$/.test(x)))].slice(0, 20);
  function topicCats(text) { const out = []; for (const [re, cs] of TOPIC_CATS) if (re.test(text)) out.push(...cs); return out; }
  async function forYou(viewer, rv) {
    const w = {}; const add = (c, n) => { if (c && CAT_AR[c]) w[c] = (w[c] || 0) + n; };
    if (rv.length) for (const r of await db.all(`SELECT category FROM market_listings WHERE id IN (${inList(rv)})`, rv)) add(r.category, 3);
    for (const r of await db.all("SELECT l.category FROM market_saves s JOIN market_listings l ON l.id=s.listing_id WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 30", [viewer.id])) add(r.category, 2);
    for (const r of await db.all("SELECT l.category FROM market_orders o JOIN market_listings l ON l.id=o.listing_id WHERE o.buyer_id=$1 ORDER BY o.created_at DESC LIMIT 20", [viewer.id])) add(r.category, 2);
    const comms = await db.all("SELECT c.name, c.topic FROM memberships m JOIN communities c ON c.id=m.community WHERE m.user_id=$1 AND m.role NOT IN ('pending','banned') LIMIT 50", [viewer.id]).catch(() => []);
    for (const c of comms) for (const k of topicCats(`${c.topic || ""} ${c.name || ""}`)) add(k, 1);
    const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
    if (!top.length) return { items: [], why: "" };
    const skip = [...rv];
    const rows = await db.all(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND l.seller_id<>$1 AND l.category IN (${inList(top, 2)})${skip.length ? ` AND l.id NOT IN (${inList(skip, 2 + top.length)})` : ""} ORDER BY l.views DESC, l.created_at DESC LIMIT 40`, [viewer.id, ...top, ...skip]);
    rows.sort((a, b) => (w[b.category] || 0) - (w[a.category] || 0) || Number(b.views || 0) - Number(a.views || 0));
    const fromRv = rv.length > 0, fromComm = comms.length > 0;
    return { items: await cards(rows.slice(0, 10), viewer), why: `${fromRv ? "من اللي شاهدته" : "من محفوظاتك وطلباتك"}${fromComm ? " واهتمامات مجتمعاتك" : ""} · ${CAT_AR[top[0]]}` };
  }
  async function communityStores(viewer) {
    const rows = await db.all(`SELECT m2.user_id AS seller, MIN(c.name) AS community FROM memberships m1 JOIN memberships m2 ON m2.community=m1.community AND m2.user_id<>m1.user_id JOIN communities c ON c.id=m1.community
      WHERE m1.user_id=$1 AND m1.role NOT IN ('pending','banned') AND m2.role NOT IN ('pending','banned') AND EXISTS (SELECT 1 FROM market_listings l WHERE l.seller_id=m2.user_id AND l.status='active') GROUP BY m2.user_id LIMIT 12`, [viewer.id]).catch(() => []);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.seller), um = await users(ids), out = [];
    const follows = new Set((await db.all(`SELECT seller_id FROM market_follows WHERE user_id=$1 AND seller_id IN (${inList(ids, 2)})`, [viewer.id, ...ids])).map((r) => r.seller_id));
    for (const r of rows) {
      const u = um.get(r.seller); if (!u || u.status !== "active") continue;
      const ls = await db.all("SELECT * FROM market_listings WHERE seller_id=$1 AND status='active' ORDER BY views DESC, created_at DESC LIMIT 3", [r.seller]);
      const n = await db.get("SELECT COUNT(*) AS n FROM market_listings WHERE seller_id=$1 AND status='active'", [r.seller]);
      const st = await db.get("SELECT tagline FROM market_stores WHERE user_id=$1", [r.seller]);
      out.push({ seller: brief(u), community: r.community, tagline: st?.tagline || "", count: Number(n?.n || 0), following: follows.has(r.seller), items: await cards(ls, viewer) });
    }
    return out.sort((a, b) => b.count - a.count).slice(0, 8);
  }
  async function home(viewer, q = {}) {
    const n = nowIso(), rv = validIds(q.rv);
    const [banners, deals, week, fresh] = await Promise.all([
      activeBanners(),
      db.all(`SELECT l.*, s.ends_at AS sale_ends FROM market_sales s JOIN market_listings l ON l.id=s.listing_id JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND s.ends_at > $1 ORDER BY s.ends_at ASC LIMIT 12`, [n]),
      db.all(`SELECT o.listing_id, COUNT(*) AS n FROM market_orders o JOIN market_listings l ON l.id=o.listing_id JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND o.created_at >= $1 AND o.status NOT IN ${PAID} GROUP BY o.listing_id ORDER BY n DESC LIMIT 10`, [nowIso(Date.now() - 7 * DAY)]),
      db.all(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${LIVE} ORDER BY l.created_at DESC LIMIT 10`)
    ]);
    let weekRows = [];
    if (week.length) { const ids = week.map((r) => r.listing_id); weekRows = await db.all(`SELECT * FROM market_listings WHERE id IN (${inList(ids)})`, ids); weekRows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); }
    const out = { banners, deals: await cards(deals, viewer), bestWeek: (await cards(weekRows, viewer)).map((c, i) => ({ ...c, sold: Number(week[i]?.n || 0) })), fresh: await cards(fresh, viewer), forYou: { items: [], why: "" }, communityStores: [] };
    out.dealsEndAt = deals[0]?.sale_ends || null;
    if (viewer) [out.forYou, out.communityStores] = await Promise.all([forYou(viewer, rv), communityStores(viewer)]);
    return out;
  }

  /* ======================= variants ======================= */
  const variantRows = (lid) => db.all("SELECT * FROM market_variants WHERE listing_id=$1 ORDER BY position ASC, created_at ASC", [lid]);
  const variantClient = (v, base) => ({ id: v.id, label: v.label, attrs: parse(v.attrs, {}) || {}, stock: Number(v.stock), priceDelta: pi(v.price_delta), price: pi(Math.max(1e5, Number(base) + Number(v.price_delta))) });
  const ATTRS = { size: "المقاس", color: "اللون", capacity: "السعة" };
  async function saveVariants(user, lid, b) {
    const l = await ownListing(user, lid);
    if (l.kind !== "product") throw fail(400, "variant_invalid", "الخيارات للمنتجات الملموسة فقط");
    const list = Array.isArray(b.variants) ? b.variants : null;
    if (!list) throw fail(400, "variant_invalid", "أرسل قائمة الخيارات");
    if (list.length > 30) throw fail(400, "variant_invalid", "الحد 30 خياراً");
    const maxP = toUnits(Number(process.env.MARKET_MAX_PRICE || 1000)), old = await variantRows(l.id), oldIds = new Set(old.map((v) => v.id));
    const seen = new Set(), clean = [];
    for (const [i, x] of list.entries()) {
      const attrs = {};
      for (const k of Object.keys(ATTRS)) { const s = cut(x?.attrs?.[k], 24); if (s) attrs[k] = s; }
      const label = cut(x?.label, 60) || Object.values(attrs).join(" · ");
      if (!label) throw fail(400, "variant_invalid", `الخيار ${i + 1}: اكتب المقاس أو اللون أو السعة`);
      if (seen.has(label)) throw fail(400, "variant_invalid", `الخيار «${label}» مكرر`);
      seen.add(label);
      const stock = Number(x?.stock);
      if (!Number.isInteger(stock) || stock < 0 || stock > 10000) throw fail(400, "variant_invalid", `الخيار «${label}»: الكمية عدد صحيح من 0 إلى 10000`);
      const dRaw = x?.priceDelta === undefined || x?.priceDelta === null || x?.priceDelta === "" ? 0 : Number(x.priceDelta);
      if (!Number.isFinite(dRaw)) throw fail(400, "variant_invalid", `الخيار «${label}»: فرق السعر غير صالح`);
      const delta = Math.round(dRaw * 1e7), unit = Number(l.price) + delta;
      if (unit < 1e5 || unit > maxP) throw fail(400, "variant_invalid", `الخيار «${label}»: السعر بعد الفرق لازم يكون بين 0.01 و${pi(maxP)} Pi`);
      const exp = x?.expectedStock === undefined || x?.expectedStock === null ? null : Number(x.expectedStock);
      if (exp !== null && !(Number.isInteger(exp) && exp >= 0)) throw fail(422, "expected_invalid", `الخيار «${label}»: الكمية الحالية غير صالحة`);
      clean.push({ id: typeof x?.id === "string" && oldIds.has(x.id) ? x.id : null, label, attrs, stock, delta, pos: i, exp });
    }
    const at = nowIso(), oldQty = l.quantity == null ? null : Number(l.quantity), keep = new Set(clean.map((c) => c.id).filter(Boolean));
    const S = ctx.services.marketStock, om = new Map(old.map((v) => [v.id, v]));
    /* v2.211 «M5-4» (G4 / G5): an option's stock changes only from the value the seller edited (expectedStock, else the value read now) by a
     * conditional update recorded as a stock move — an order that took a unit meanwhile → 409 stock_changed, nothing saved. An option with
     * an order that is not finished cannot be deleted (set its stock to 0 to stop selling it; its history stays). An order placed before the
     * product gained (or lost) its options is never put back automatically into the wrong level: the stock service records it instead. */
    const OPEN = ["pending_payment", "paid_held", "shipped", "delivered", "disputed"];
    const gone = old.filter((v) => !keep.has(v.id));
    if (gone.length) {
      const busy = await db.all(`SELECT DISTINCT m.variant_id FROM market_order_meta m JOIN market_orders o ON o.id = m.order_id WHERE o.listing_id=$1 AND o.status IN (${OPEN.map((_, i) => "$" + (i + 2)).join(",")}) AND m.variant_id IN (${gone.map((_, i) => "$" + (i + 2 + OPEN.length)).join(",")})`, [l.id, ...OPEN, ...gone.map((v) => v.id)]);
      if (busy.length) { const lab = om.get(busy[0].variant_id)?.label || ""; throw fail(409, "variant_in_use", `الخيار «${lab}» عليه طلب لم يكتمل؛ اضبط كميته على 0 لإيقاف بيعه بدل حذفه`); }
    }
    const run = S ? (fn) => S.tx(fn) : (fn) => db.tx(fn);
    await run(async (t) => {
      for (const v of gone) { await t.run("DELETE FROM market_variants WHERE id=$1", [v.id]); await t.run("DELETE FROM market_cart WHERE listing_id=$1 AND variant_id=$2", [l.id, v.id]); }
      const lf = await t.get("SELECT * FROM market_listings WHERE id=$1", [l.id]);
      for (const c of clean) {
        if (c.id) {
          await t.run("UPDATE market_variants SET label=$1, attrs=$2, price_delta=$3, position=$4, updated_at=$5 WHERE id=$6", [c.label, JSON.stringify(c.attrs), c.delta, c.pos, at, c.id]);
          const cur = Number(om.get(c.id).stock), exp = c.exp === null ? cur : c.exp;
          if (c.stock !== exp) { // the seller changed this option's stock; untouched → it keeps whatever orders left it
            if (S) await S.apply(t, { listing: lf, variant: await t.get("SELECT * FROM market_variants WHERE id=$1", [c.id]), kind: "adjust_set", set: c.stock, expected: exp, reason: "edit", refType: "edit", refId: l.id, actor: user.id, ikey: `edit:${c.id}:${id("e")}` });
            else await t.run("UPDATE market_variants SET stock=$1 WHERE id=$2", [c.stock, c.id]);
          }
        } else {
          const vid = id("mv");
          await t.run("INSERT INTO market_variants(id,listing_id,label,attrs,stock,price_delta,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)", [vid, l.id, c.label, JSON.stringify(c.attrs), c.stock, c.delta, c.pos, at]);
          if (S) await S.record(t, { listing: lf, variant: await t.get("SELECT * FROM market_variants WHERE id=$1", [vid]), kind: "init", delta: c.stock, reason: "option_added", refType: "listing", refId: l.id, actor: user.id, ikey: `listing:${l.id}:opt:${vid}` });
        }
      }
      if (clean.length) {
        await t.run("UPDATE market_listings SET quantity=(SELECT COALESCE(SUM(stock),0) FROM market_variants WHERE listing_id=$1), updated_at=$2 WHERE id=$1", [l.id, at]);
        await t.run("UPDATE market_listings SET status = CASE WHEN status='active' AND quantity <= 0 THEN 'sold_out' WHEN status='sold_out' AND quantity > 0 THEN 'active' ELSE status END WHERE id=$1", [l.id]);
      } else await t.run("DELETE FROM market_cart WHERE listing_id=$1 AND variant_id<>''", [l.id]);
    });
    const total = Number((await M().getListing(l.id)).quantity);
    if (clean.length) {
      await ctx.services.market.reindex(l.id).catch(() => {});
      if (oldQty !== total) bus.emit("MARKET_LISTING_UPDATED", { listing: l.id, seller: user.id, oldPrice: Number(l.price), oldQty, oldStatus: l.status, actor: user.id });
    }
    const nl = await M().getListing(l.id);
    return { variants: (await variantRows(l.id)).map((v) => variantClient(v, nl.price)), quantity: nl.quantity == null ? null : Number(nl.quantity), status: nl.status };
  }

  /* ======================= product video ======================= */
  async function saveVideo(user, lid, b) {
    const l = await ownListing(user, lid);
    const mediaId = b.mediaId ? String(b.mediaId) : null, url = b.url ? cut(b.url, 400) : null;
    if (!mediaId && !url) { await db.run("DELETE FROM market_listing_media WHERE listing_id=$1", [l.id]); return { video: null }; }
    if (mediaId) {
      const m = (await mediaUrls([mediaId])).get(mediaId);
      if (!m || m.owner !== user.id || m.kind !== "video") throw fail(400, "video_invalid", "الفيديو لازم يكون من رفعك");
      if (m.size > VIDEO_MAX) throw fail(400, "video_invalid", "الفيديو أكبر من 25 ميجابايت، اختر مقطعاً أقصر");
    } else if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) throw fail(400, "video_invalid", "رابط الفيديو يبدأ بـ https://");
    await db.run("INSERT INTO market_listing_media(listing_id,video_media,video_url,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (listing_id) DO UPDATE SET video_media=$2, video_url=$3, updated_at=$4", [l.id, mediaId, mediaId ? null : url, nowIso()]);
    return { video: await videoOf(l.id) };
  }
  async function videoOf(lid) {
    const r = await db.get("SELECT * FROM market_listing_media WHERE listing_id=$1", [lid]);
    if (!r) return null;
    if (r.video_media) { const m = (await mediaUrls([r.video_media])).get(r.video_media); return m && m.status !== "failed" ? { kind: "upload", mediaId: m.id, url: m.url, poster: m.poster, processing: m.status === "processing" || m.status === "pending" } : null; }
    if (r.video_url) { let host = ""; try { host = new URL(r.video_url).hostname.replace(/^www\./, ""); } catch { /* checked on save */ } return { kind: "link", url: r.video_url, host }; }
    return null;
  }

  /* ======================= viewers now ======================= */
  const viewerKey = (req) => (req.user ? "u:" + req.user.id : "a:" + crypto.createHash("sha256").update(`${req.ip || req.socket?.remoteAddress || ""}|${req.headers?.["user-agent"] || ""}`).digest("hex").slice(0, 16));
  async function watchingNow(lid, key, sellerId) {
    const r = await db.get("SELECT COUNT(*) AS n FROM market_views WHERE listing_id=$1 AND seen_at > $2 AND viewer<>$3 AND viewer<>$4", [lid, nowIso(Date.now() - 15 * MIN), key, "u:" + sellerId]);
    return Number(r?.n || 0);
  }
  async function recordView(req, lid) {
    const l = await listingOr404(lid), key = viewerKey(req);
    if (req.user?.id !== l.seller_id) await db.run("INSERT INTO market_views(listing_id,viewer,seen_at) VALUES($1,$2,$3) ON CONFLICT (listing_id, viewer) DO UPDATE SET seen_at=$3", [l.id, key, nowIso()]);
    if (Math.random() < 0.05) await db.run("DELETE FROM market_views WHERE seen_at < $1", [nowIso(Date.now() - DAY)]).catch(() => {});
    const n = await watchingNow(l.id, key, l.seller_id);
    return { watching: n >= 2 ? n : 0 };
  }

  /* ======================= «يُشترى معه غالباً» ======================= */
  async function alsoBought(viewer, l) {
    const co = await db.all(`SELECT o2.listing_id, COUNT(DISTINCT o2.buyer_id) AS n FROM market_orders o1 JOIN market_orders o2 ON o2.buyer_id=o1.buyer_id AND o2.listing_id<>o1.listing_id
      WHERE o1.listing_id=$1 AND o1.status NOT IN ${PAID} AND o2.status NOT IN ${PAID} GROUP BY o2.listing_id ORDER BY n DESC LIMIT 12`, [l.id]);
    let rows = [], source = "co";
    if (co.length) { const ids = co.map((r) => r.listing_id); rows = await db.all(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND l.id IN (${inList(ids)})`, ids); rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); }
    const have = new Set([l.id, ...rows.map((r) => r.id)]), fill = async (sql, args, src) => {
      if (rows.length >= 6) return;
      const more = (await db.all(sql, args)).filter((r) => !have.has(r.id));
      if (more.length && !rows.length) source = src;
      for (const r of more) { if (rows.length >= 8) break; rows.push(r); have.add(r.id); }
    };
    await fill(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND l.seller_id=$1 AND l.id<>$2 ORDER BY l.views DESC LIMIT 8`, [l.seller_id, l.id], "store");
    await fill(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${LIVE} AND l.category=$1 AND l.id<>$2 ORDER BY l.views DESC LIMIT 8`, [l.category, l.id], "category");
    return { items: await cards(rows.slice(0, 8), viewer), source };
  }

  /* ======================= product reviews (photos, verified, filters) ======================= */
  async function reviewsOf(viewer, lid, q = {}) {
    const l = await listingOr404(lid);
    let scope = "listing", rows = await db.all("SELECT r.*, o.status AS ostatus FROM market_reviews r LEFT JOIN market_orders o ON o.id=r.order_id WHERE r.listing_id=$1 AND r.hidden=0 ORDER BY r.created_at DESC LIMIT 200", [l.id]);
    if (!rows.length) { scope = "seller"; rows = await db.all("SELECT r.*, o.status AS ostatus FROM market_reviews r LEFT JOIN market_orders o ON o.id=r.order_id WHERE r.seller_id=$1 AND r.hidden=0 ORDER BY r.created_at DESC LIMIT 200", [l.seller_id]); }
    const ids = rows.map((r) => r.id), ph = new Map();
    if (ids.length) for (const p of await db.all(`SELECT review_id, media_id FROM market_review_photos WHERE review_id IN (${inList(ids)}) ORDER BY position ASC`, ids)) (ph.get(p.review_id) || ph.set(p.review_id, []).get(p.review_id)).push(p.media_id);
    const mm = await mediaUrls([...ph.values()].flat()), um = await users(rows.map((r) => r.buyer_id));
    const byStar = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; let withPhotos = 0;
    const all = rows.map((r) => {
      const photos = (ph.get(r.id) || []).map((m) => mm.get(m)).filter(Boolean).map((m) => ({ url: m.url, thumb: m.thumb }));
      byStar[Number(r.rating)] = (byStar[Number(r.rating)] || 0) + 1; if (photos.length) withPhotos++;
      const u = um.get(r.buyer_id);
      return { id: r.id, rating: Number(r.rating), text: r.text || "", reply: r.reply || null, createdAt: r.created_at, listingId: r.listing_id, photos,
        verified: ["completed", "delivered", "shipped", "paid_held"].includes(r.ostatus), buyer: u && u.status !== "deleted" ? brief(u) : null, mine: !!viewer && viewer.id === r.buyer_id };
    });
    const stars = Number(q.stars), photosOnly = q.photos === "1" || q.photos === true;
    const items = all.filter((r) => (!stars || r.rating === stars) && (!photosOnly || r.photos.length)).slice(0, 30);
    return { scope, total: all.length, withPhotos, byStar, items };
  }
  async function reviewPhotos(user, rid, b) {
    const r = await db.get("SELECT * FROM market_reviews WHERE id=$1", [str(rid)]);
    if (!r || r.buyer_id !== user.id) throw E.nf("التقييم غير موجود");
    if (Date.now() - Date.parse(r.created_at) > 30 * DAY) throw fail(409, "too_late", "إضافة الصور متاحة خلال 30 يوماً من التقييم");
    const ids = [...new Set((Array.isArray(b.media) ? b.media : []).map(String))];
    if (ids.length > 4) throw fail(400, "photos_invalid", "الحد 4 صور");
    const mm = await mediaUrls(ids);
    for (const x of ids) { const m = mm.get(x); if (!m || m.owner !== user.id || m.kind !== "image") throw fail(400, "photos_invalid", "الصور لازم تكون من رفعك"); }
    await db.tx(async (t) => {
      await t.run("DELETE FROM market_review_photos WHERE review_id=$1", [r.id]);
      for (const [i, x] of ids.entries()) await t.run("INSERT INTO market_review_photos(review_id,media_id,position) VALUES($1,$2,$3)", [r.id, x, i]);
    });
    return { photos: ids.map((x) => ({ url: mm.get(x).url, thumb: mm.get(x).thumb })) };
  }

  /* ======================= «نبّهني» ======================= */
  async function setWatch(user, lid, b) {
    const l = await listingOr404(lid);
    if (l.seller_id === user.id) throw fail(400, "own_listing", "هذا إعلانك");
    const wp = b.price === undefined ? true : !!b.price, ws = b.stock === undefined ? true : !!b.stock;
    if (!wp && !ws) { await db.run("DELETE FROM market_watch WHERE user_id=$1 AND listing_id=$2", [user.id, l.id]); return { watch: null }; }
    const n = await db.get("SELECT COUNT(*) AS n FROM market_watch WHERE user_id=$1", [user.id]);
    const had = await db.get("SELECT 1 AS x FROM market_watch WHERE user_id=$1 AND listing_id=$2", [user.id, l.id]);
    if (!had && Number(n?.n) >= 200) throw fail(409, "limit", "الحد 200 تنبيه");
    await db.run("INSERT INTO market_watch(user_id,listing_id,price_at,want_price,want_stock,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id, listing_id) DO UPDATE SET want_price=$4, want_stock=$5",
      [user.id, l.id, l.price, wp ? 1 : 0, ws ? 1 : 0, nowIso()]);
    return { watch: { price: wp, stock: ws } };
  }
  async function myWatch(user) {
    const rows = await db.all("SELECT l.*, w.want_price, w.want_stock FROM market_watch w JOIN market_listings l ON l.id=w.listing_id WHERE w.user_id=$1 AND l.status<>'removed' ORDER BY w.created_at DESC LIMIT 100", [user.id]);
    const cs = await cards(rows, user);
    return { items: cs.map((c, i) => ({ ...c, watch: { price: !!Number(rows[i].want_price), stock: !!Number(rows[i].want_stock) } })) };
  }
  /** called by market-plus priceDropAlerts (sale start / price edit): watchers who did not also save the listing */
  async function watchPrice(lid, price) {
    const l = await M().getListing(lid);
    for (const w of await db.all("SELECT w.user_id FROM market_watch w WHERE w.listing_id=$1 AND w.want_price=1 AND w.price_at > $2 AND NOT EXISTS (SELECT 1 FROM market_saves s WHERE s.user_id=w.user_id AND s.listing_id=w.listing_id) LIMIT 1000", [lid, price]))
      await notify(w.user_id, "mkt_watch_price", { actor: l?.seller_id || null, ref: lid });
    await db.run("UPDATE market_watch SET price_at=$1 WHERE listing_id=$2 AND price_at > $1", [price, lid]);
  }
  bus.on("MARKET_LISTING_UPDATED", safe(async (e) => {
    const l = await M().getListing(e.listing);
    if (!l || l.status !== "active") return;
    const wasOut = e.oldStatus === "sold_out" || (e.oldQty != null && e.oldQty <= 0);
    if (wasOut) for (const w of await db.all("SELECT w.user_id FROM market_watch w WHERE w.listing_id=$1 AND w.want_stock=1 AND NOT EXISTS (SELECT 1 FROM market_saves s WHERE s.user_id=w.user_id AND s.listing_id=w.listing_id) LIMIT 1000", [l.id]))
      await notify(w.user_id, "mkt_watch_stock", { actor: l.seller_id, ref: l.id });
  }));

  /* ======================= item extras (one call from the product page) ======================= */
  async function itemExtras(req, lid) {
    const viewer = req.user || null, l = await listingOr404(lid);
    const [vs, video, also, rv] = await Promise.all([variantRows(l.id), videoOf(l.id), alsoBought(viewer, l), reviewsOf(viewer, l.id)]);
    const w = viewer ? await db.get("SELECT want_price, want_stock FROM market_watch WHERE user_id=$1 AND listing_id=$2", [viewer.id, l.id]) : null;
    const n = await watchingNow(l.id, viewerKey(req), l.seller_id);
    return { variants: vs.map((v) => variantClient(v, l.price)), video, also, reviews: rv, watching: n >= 2 ? n : 0, watch: w ? { price: !!Number(w.want_price), stock: !!Number(w.want_stock) } : null,
      inCart: viewer ? Number((await db.get("SELECT COALESCE(SUM(qty),0) AS n FROM market_cart WHERE user_id=$1 AND listing_id=$2", [viewer.id, l.id]))?.n || 0) : 0 };
  }

  /* ======================= order hooks (variant price + stock + metadata) ======================= */
  M().hooks.unitFor.push(async (user, l, qty, b) => {
    const vs = await variantRows(l.id);
    if (!vs.length) return null; // no variants: the listing price, exactly as before
    const v = vs.find((x) => x.id === String(b?.variant || ""));
    if (!v) throw fail(400, "variant_required", "اختر المقاس أو اللون أولاً");
    if (Number(v.stock) <= 0) throw fail(409, "sold_out", `نفد «${v.label}»`);
    if (Number(v.stock) < qty) throw fail(409, "insufficient_quantity", `المتاح من «${v.label}» ${Number(v.stock)} فقط`);
    return Math.max(1e5, Number(l.price) + Number(v.price_delta));
  });
  M().hooks.reserve.push(async (t, { order, listing, qty, body: b, user, at }) => {
    let variant = null, ship = null;
    if (b.variant) {
      const v = await t.get("SELECT * FROM market_variants WHERE id=$1 AND listing_id=$2", [String(b.variant), listing.id]);
      if (v) {
        const r = await t.run("UPDATE market_variants SET stock=stock-$1, updated_at=$2 WHERE id=$3 AND stock >= $1", [qty, at, v.id]);
        if (!r.changes) throw fail(409, "sold_out", `نفد «${v.label}»`);
        variant = v;
      }
    }
    if (b.addressId) {
      const a = await t.get("SELECT * FROM market_addresses WHERE id=$1 AND user_id=$2", [String(b.addressId), user.id]);
      if (!a) throw fail(400, "address_invalid", "العنوان غير موجود، اختر عنواناً من عناوينك");
      ship = { label: a.label || "", name: a.name, phone: a.phone || "", city: a.city, district: a.district || "", street: a.street || "", notes: a.notes || "" };
    }
    if (variant || ship) await t.run("INSERT INTO market_order_meta(order_id,variant_id,variant_label,ship_to,created_at) VALUES($1,$2,$3,$4,$5)", [order, variant?.id || null, variant?.label || null, ship ? JSON.stringify(ship) : null, at]);
  });
  M().hooks.restore.push(async (t, o) => {
    const m = await t.get("SELECT variant_id FROM market_order_meta WHERE order_id=$1", [o.id]);
    if (m?.variant_id) await t.run("UPDATE market_variants SET stock=stock+$1, updated_at=$2 WHERE id=$3", [Number(o.qty), nowIso(), m.variant_id]);
  });
  M().hooks.orderOut.push(async (out, o, viewer, role) => {
    const m = await db.get("SELECT * FROM market_order_meta WHERE order_id=$1", [o.id]);
    if (!m) return;
    if (m.variant_label) out.variant = { id: m.variant_id, label: m.variant_label };
    if (m.ship_to && role) out.shipTo = parse(m.ship_to, null);
  });

  /* ======================= cart ======================= */
  const touch = (uid) => db.run("INSERT INTO market_cart_state(user_id,changed_at) VALUES($1,$2) ON CONFLICT (user_id) DO UPDATE SET changed_at=$2", [uid, nowIso()]);
  async function cart(user) {
    const lines = await db.all("SELECT * FROM market_cart WHERE user_id=$1 ORDER BY added_at ASC LIMIT 60", [user.id]);
    if (!lines.length) return { groups: [], count: 0, total: "0", items: 0 };
    const lids = [...new Set(lines.map((x) => x.listing_id))];
    const rows = await db.all(`SELECT * FROM market_listings WHERE id IN (${inList(lids)})`, lids), byId = new Map(rows.map((r) => [r.id, r]));
    const cs = new Map((await cards(rows, user)).map((c) => [c.id, c]));
    const vids = lines.map((x) => x.variant_id).filter(Boolean), vm = new Map();
    if (vids.length) for (const v of await db.all(`SELECT * FROM market_variants WHERE id IN (${inList(vids)})`, vids)) vm.set(v.id, v);
    const groups = new Map(); let total = 0, count = 0;
    for (const x of lines) {
      const l = byId.get(x.listing_id), c = cs.get(x.listing_id); if (!l || !c) continue;
      const v = x.variant_id ? vm.get(x.variant_id) : null;
      const unit = Math.max(1e5, Number(l.price) + Number(v?.price_delta || 0)), stock = v ? Number(v.stock) : l.quantity == null ? 99 : Number(l.quantity);
      const ok = l.status === "active" && stock > 0 && (!x.variant_id || !!v), qty = Math.min(Number(x.qty), Math.max(1, stock));
      const g = groups.get(l.seller_id) || { seller: c.seller, items: [], subtotal: 0, shipping: false, digital: false };
      g.items.push({ listing: c, variant: v ? { id: v.id, label: v.label } : null, qty, unit: pi(unit), line: pi(unit * qty), stock, ok, delivery: l.delivery, kind: l.kind });
      if (ok) { g.subtotal += unit * qty; total += unit * qty; count += qty; }
      if (l.delivery === "shipping") g.shipping = true; if (l.kind === "digital") g.digital = true;
      groups.set(l.seller_id, g);
    }
    return { groups: [...groups.values()].map((g) => ({ ...g, subtotal: pi(g.subtotal) })), count, total: pi(total), items: lines.length };
  }
  async function cartCount(user) { const r = await db.get("SELECT COALESCE(SUM(qty),0) AS n FROM market_cart WHERE user_id=$1", [user.id]); return { count: Number(r?.n || 0) }; }
  async function cartLine(user, b) {
    const l = await listingOr404(b.listingId);
    if (l.seller_id === user.id) throw fail(400, "own_listing", "هذا إعلانك");
    if (l.status !== "active") throw fail(409, "unavailable", "المنتج غير متاح الآن");
    const vs = await variantRows(l.id), vid = String(b.variantId || "");
    let stock = l.quantity == null ? 99 : Number(l.quantity);
    if (vs.length) { const v = vs.find((x) => x.id === vid); if (!v) throw fail(400, "variant_required", "اختر المقاس أو اللون أولاً"); stock = Number(v.stock); }
    else if (vid) throw fail(400, "variant_invalid", "هذا المنتج بدون خيارات");
    if (stock <= 0) throw fail(409, "sold_out", "نفدت الكمية");
    return { l, vid: vs.length ? vid : "", stock: Math.min(stock, l.kind === "digital" ? 1 : 99) };
  }
  async function addToCart(user, b) {
    const { l, vid, stock } = await cartLine(user, b);
    const add = Math.max(1, parseInt(b.qty, 10) || 1);
    const n = await db.get("SELECT COUNT(*) AS n FROM market_cart WHERE user_id=$1", [user.id]);
    const had = await db.get("SELECT qty FROM market_cart WHERE user_id=$1 AND listing_id=$2 AND variant_id=$3", [user.id, l.id, vid]);
    if (!had && Number(n?.n) >= 50) throw fail(409, "limit", "السلة ممتلئة (50 منتجاً)");
    const qty = Math.min(stock, (had ? Number(had.qty) : 0) + add);
    await db.run("INSERT INTO market_cart(user_id,listing_id,variant_id,qty,added_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id, listing_id, variant_id) DO UPDATE SET qty=$4", [user.id, l.id, vid, qty, nowIso()]);
    await touch(user.id);
    return { qty, capped: qty < (had ? Number(had.qty) : 0) + add, ...(await cartCount(user)) };
  }
  async function setCartQty(user, b) {
    const qty = parseInt(b.qty, 10);
    if (!(qty >= 1)) { await removeLine(user, b.listingId, b.variantId); return cart(user); }
    const { l, vid, stock } = await cartLine(user, b);
    await db.run("UPDATE market_cart SET qty=$1 WHERE user_id=$2 AND listing_id=$3 AND variant_id=$4", [Math.min(stock, qty), user.id, l.id, vid]);
    await touch(user.id);
    return cart(user);
  }
  async function removeLine(user, lid, vid) {
    if (lid === "*") await db.run("DELETE FROM market_cart WHERE user_id=$1", [user.id]);
    else await db.run("DELETE FROM market_cart WHERE user_id=$1 AND listing_id=$2 AND variant_id=$3", [user.id, str(lid), String(vid || "")]);
    await touch(user.id);
    return cartCount(user);
  }
  bus.on("MARKET_ORDER_PAID", safe(async (e) => {
    const o = await db.get("SELECT o.listing_id, o.buyer_id, m.variant_id FROM market_orders o LEFT JOIN market_order_meta m ON m.order_id=o.id WHERE o.id=$1", [e.order]);
    if (o) await db.run("DELETE FROM market_cart WHERE user_id=$1 AND listing_id=$2 AND variant_id=$3", [o.buyer_id, o.listing_id, o.variant_id || ""]);
  }));
  /** abandoned cart: one in-app reminder 24 h after the cart last changed (again only after it changes again) */
  async function sweepCarts(t = Date.now()) {
    const due = await db.all("SELECT s.user_id FROM market_cart_state s WHERE s.changed_at <= $1 AND (s.reminded_at IS NULL OR s.reminded_at < s.changed_at) AND EXISTS (SELECT 1 FROM market_cart c WHERE c.user_id=s.user_id) LIMIT 500", [nowIso(t - DAY)]);
    for (const d of due) {
      const first = await db.get("SELECT listing_id FROM market_cart WHERE user_id=$1 ORDER BY added_at DESC LIMIT 1", [d.user_id]);
      await notify(d.user_id, "mkt_cart_reminder", { ref: first?.listing_id || null });
      await db.run("UPDATE market_cart_state SET reminded_at=$1 WHERE user_id=$2", [nowIso(t), d.user_id]);
    }
    return { reminded: due.length };
  }

  /* ======================= saved addresses ======================= */
  const addrClient = (a) => ({ id: a.id, label: a.label || "", name: a.name, phone: a.phone || "", city: a.city, district: a.district || "", street: a.street || "", notes: a.notes || "", isDefault: !!Number(a.is_default) });
  function readAddr(b) {
    const name = cut(b.name, 60), city = cut(b.city, 40), phone = cut(b.phone, 20);
    if ([...name].length < 2) throw fail(400, "address_invalid", "اكتب اسم المستلم");
    if ([...city].length < 2) throw fail(400, "address_invalid", "اكتب المدينة");
    if (phone && !/^\+?[\d\s-]{7,20}$/.test(phone)) throw fail(400, "address_invalid", "رقم الجوال غير صالح");
    return { label: cut(b.label, 20) || null, name, phone: phone || null, city, district: cut(b.district, 60) || null, street: cut(b.street, 120) || null, notes: cut(b.notes, 200) || null };
  }
  async function addresses(user) { return { items: (await db.all("SELECT * FROM market_addresses WHERE user_id=$1 ORDER BY is_default DESC, created_at ASC", [user.id])).map(addrClient) }; }
  async function addAddress(user, b) {
    const n = await db.get("SELECT COUNT(*) AS n FROM market_addresses WHERE user_id=$1", [user.id]);
    if (Number(n?.n) >= 10) throw fail(409, "limit", "الحد 10 عناوين");
    const a = readAddr(b), aid = id("ma"), at = nowIso(), def = !Number(n?.n) || !!b.isDefault;
    if (def) await db.run("UPDATE market_addresses SET is_default=0 WHERE user_id=$1", [user.id]);
    await db.run("INSERT INTO market_addresses(id,user_id,label,name,phone,city,district,street,notes,is_default,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)", [aid, user.id, a.label, a.name, a.phone, a.city, a.district, a.street, a.notes, def ? 1 : 0, at]);
    return { address: addrClient(await db.get("SELECT * FROM market_addresses WHERE id=$1", [aid])), ...(await addresses(user)) };
  }
  async function editAddress(user, aid, b) {
    const old = await db.get("SELECT * FROM market_addresses WHERE id=$1 AND user_id=$2", [str(aid), user.id]);
    if (!old) throw E.nf("العنوان غير موجود");
    const a = readAddr({ ...addrClient(old), ...b });
    if (b.isDefault) await db.run("UPDATE market_addresses SET is_default=0 WHERE user_id=$1", [user.id]);
    await db.run("UPDATE market_addresses SET label=$1, name=$2, phone=$3, city=$4, district=$5, street=$6, notes=$7, is_default=CASE WHEN $8=1 THEN 1 ELSE is_default END, updated_at=$9 WHERE id=$10",
      [a.label, a.name, a.phone, a.city, a.district, a.street, a.notes, b.isDefault ? 1 : 0, nowIso(), old.id]);
    return addresses(user);
  }
  async function delAddress(user, aid) {
    const old = await db.get("SELECT * FROM market_addresses WHERE id=$1 AND user_id=$2", [str(aid), user.id]);
    if (!old) throw E.nf("العنوان غير موجود");
    await db.run("DELETE FROM market_addresses WHERE id=$1", [old.id]);
    if (Number(old.is_default)) { const f = await db.get("SELECT id FROM market_addresses WHERE user_id=$1 ORDER BY created_at ASC LIMIT 1", [user.id]); if (f) await db.run("UPDATE market_addresses SET is_default=1 WHERE id=$1", [f.id]); }
    return addresses(user);
  }

  /* ======================= demo (called by market-plus demo seed / clear) ======================= */
  async function demoClear(ls) {
    if (ls?.length) for (const t of ["market_variants", "market_listing_media", "market_views", "market_watch", "market_cart"]) await db.run(`DELETE FROM ${t} WHERE listing_id IN (${inList(ls)})`, ls);
    await db.run("DELETE FROM market_order_meta WHERE order_id LIKE 'mo_dm_%'");
    await db.run("DELETE FROM market_review_photos WHERE review_id LIKE 'mr_dm_%'");
    await db.run("DELETE FROM market_banners WHERE id LIKE 'mb_dm%'");
  }
  async function demoSeed(user, lid, at) {
    const now = Date.now(), sfx = user.id.slice(-4), ins = (sql, a) => db.run(sql, a).catch((e) => logger.warn?.("market-v5 demo", { err: e.message }));
    const B = [["ramadan", "عروض رمضان", "خصومات على هدايا وضيافة الشهر الفضيل", "/demo/market/b1.webp", "#/market?cat=home"],
      ["national", "اليوم الوطني ٩٦", "منتجات محلية من متاجر المجتمع بأسعار خاصة", "/demo/market/b2.webp", "#/market?cat=crafts"],
      ["", "أسبوع الإلكترونيات", "سماعات وإكسسوارات أصلية بضمان المتجر", "/demo/market/b3.webp", "#/market?cat=electronics"]];
    for (const [i, [season, title, sub, img, link]] of B.entries()) await ins("INSERT INTO market_banners(id,title,subtitle,image,link,season,position,active,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$9)", [`mb_dm${i + 1}x${sfx}`, title, sub, img, link, season, i, user.id, at(1)]);
    // variants: the abaya (sizes), the headphones (colours, white +0.5 π), the oud (capacity, 50 ml −8 π)
    const V = [[1, [["52", { size: "52" }, 2, 0], ["54", { size: "54" }, 1, 0], ["56", { size: "56" }, 0, 0], ["58", { size: "58" }, 2, 0]]],
      [0, [["أسود", { color: "أسود" }, 2, 0], ["أبيض", { color: "أبيض" }, 1, 0.5]]],
      [5, [["100 مل", { capacity: "100 مل" }, 3, 0], ["50 مل", { capacity: "50 مل" }, 3, -8]]]];
    for (const [li, vs] of V) {
      for (const [p, [label, attrs, stock, d]] of vs.entries()) await ins("INSERT INTO market_variants(id,listing_id,label,attrs,stock,price_delta,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)", [`mv_dm${li}${p}x${sfx}`, lid[li], label, JSON.stringify(attrs), stock, Math.round(d * 1e7), p, at(1)]);
      await ins("UPDATE market_listings SET quantity=$1 WHERE id=$2", [vs.reduce((s, x) => s + x[2], 0), lid[li]]);
    }
    // more public Q&A (answered) on demo products
    const Q = [[1, "dm_b_sara", "dm_s_noura", "المقاس ٥٤ يناسب طول ١٦٥ سم؟", "إيه يناسب، وإذا تحبين أطول خذي ٥٦.", 2], [0, "dm_b_sara", "dm_s_yousef", "فيه ضمان؟", "ضمان المتجر سنة كاملة ضد عيوب التصنيع.", 5], [5, "dm_b_ali", "dm_s_noura", "الثبات كم ساعة تقريباً؟", "من ٨ إلى ١٢ ساعة على الملابس.", 4]];
    for (const [i, [li, asker, seller, q, a, d]] of Q.entries()) await ins("INSERT INTO market_questions(id,listing_id,asker_id,seller_id,text,answer,answered_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)", [`mq_dm_v${i}x${sfx}`, lid[li], asker, seller, q, a, at(d)]);
    // review photos on the headphones reviews (demo product photos)
    const rv = await db.all("SELECT id FROM market_reviews WHERE id LIKE $1 AND listing_id=$2 ORDER BY created_at ASC LIMIT 3", [`mr_dm_%x${sfx}`, lid[0]]);
    if (rv[0]) await ins("INSERT INTO market_review_photos(review_id,media_id,position) VALUES($1,'md_dm1xx',0)", [rv[0].id]);
    // a second deal ending in a few hours (countdown) on the headphones
    const hp = await db.get("SELECT price FROM market_listings WHERE id=$1", [lid[0]]);
    if (hp) { await ins("INSERT INTO market_sales(listing_id,old_price,ends_at,created_at) VALUES($1,$2,$3,$4)", [lid[0], hp.price, nowIso(now + 5 * 3600e3), at(0.2)]); await ins("UPDATE market_listings SET price=$1 WHERE id=$2", [Math.round(Number(hp.price) * 0.85), lid[0]]); }
    // people looking at the headphones right now
    for (const v of ["u:dm_b_sara", "u:dm_b_ali", "a:demo_v1"]) await ins("INSERT INTO market_views(listing_id,viewer,seen_at) VALUES($1,$2,$3)", [lid[0], v, nowIso(now - 3 * MIN)]);
    for (const l of [lid[0], lid[1], lid[5]]) await ctx.services.market.reindex(l).catch(() => {});
  }

  /* ======================= routes ======================= */
  const admin = (f) => A(async (req) => { if (!isAdmin(req.user)) throw E.forbid("للمشرف فقط"); return f(req); });
  R.get("/api/market/v5/home", async (req) => home(req.user || null, req.query || {}));
  R.get("/api/market/v5/listing/:id", async (req) => itemExtras(req, req.params.id));
  R.post("/api/market/v5/listing/:id/view", async (req) => recordView(req, req.params.id));
  R.get("/api/market/v5/listing/:id/reviews", async (req) => reviewsOf(req.user || null, req.params.id, req.query || {}));
  R.put("/api/market/v5/listing/:id/variants", A(async (req) => saveVariants(req.user, req.params.id, body(req))));
  R.put("/api/market/v5/listing/:id/video", A(async (req) => saveVideo(req.user, req.params.id, body(req))));
  R.post("/api/market/v5/reviews/:id/photos", A(async (req) => reviewPhotos(req.user, req.params.id, body(req))));
  R.post("/api/market/v5/watch/:id", A(async (req) => setWatch(req.user, req.params.id, body(req))));
  R.get("/api/market/v5/watch", A(async (req) => myWatch(req.user)));
  R.get("/api/market/v5/cart", A(async (req) => cart(req.user)));
  R.get("/api/market/v5/cart/count", A(async (req) => cartCount(req.user)));
  R.post("/api/market/v5/cart", A(async (req) => addToCart(req.user, body(req))));
  R.patch("/api/market/v5/cart", A(async (req) => setCartQty(req.user, body(req))));
  R.del("/api/market/v5/cart/:listingId", A(async (req) => removeLine(req.user, req.params.listingId, req.query?.variant)));
  R.get("/api/market/v5/addresses", A(async (req) => addresses(req.user)));
  R.post("/api/market/v5/addresses", A(async (req) => addAddress(req.user, body(req))));
  R.patch("/api/market/v5/addresses/:id", A(async (req) => editAddress(req.user, req.params.id, body(req))));
  R.del("/api/market/v5/addresses/:id", A(async (req) => delAddress(req.user, req.params.id)));
  R.get("/api/admin/market/banners", admin(async () => adminList()));
  R.post("/api/admin/market/banners", admin(async (req) => createBanner(req.user, body(req))));
  R.post("/api/admin/market/banners/order", admin(async (req) => orderBanners(body(req))));
  R.patch("/api/admin/market/banners/:id", admin(async (req) => updateBanner(req.params.id, body(req))));
  R.del("/api/admin/market/banners/:id", admin(async (req) => { await db.run("DELETE FROM market_banners WHERE id=$1", [str(req.params.id)]); return adminList(); }));

  const jobsOn = ctx.config?.marketOpts?.jobs !== undefined ? ctx.config.marketOpts.jobs : process.env.MARKET_JOBS !== "0";
  if (jobsOn && ctx.scheduler) ctx.scheduler.every("market.cart", 30 * MIN, () => sweepCarts());
  return { sweepCarts, watchPrice, demoSeed, demoClear, activeBanners, addToCart, internal: { variantRows } }; // v2.202: addToCart for «اطلب مرة ثانية»
};
