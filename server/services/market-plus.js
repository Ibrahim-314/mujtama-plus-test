/* v2.197 «السوق بلس» — buyer and seller extras on top of the community market (services/market.js), using its internals.
 * Buyer:  المفضلة + price-drop / back-in-stock alerts · «قدّم عرضاً» (offer → accept / decline / counter; an accepted offer buys ONE piece
 *         at the agreed price for 48 h) · public questions under a listing · saved searches with alerts · «قريب مني» (city filter, in
 *         market.js browse) · «مساعد الشراء» (need + budget → the best matches; AI ranks them on the buyer's own AI Core connection when
 *         linked, otherwise a plain keyword score) · seller review summary (counts always; an AI two-line summary on the buyer's press).
 * Seller: store profile (tagline, about, accent, share link) · follow a store (alert on each new listing) · timed discounts (old price
 *         struck through, restored when the sale ends, optional alert to followers) · duplicate a listing (client) · quick replies ·
 *         low-stock alert · weekly report (no AI) · «بائع موثوق» badge (≥5 completed sales, ≥3 reviews averaging ≥4.5, no dispute lost).
 * Both:   shipment tracking (carrier + number, with the carrier's tracking link) · the seller rates the buyer after a completed order.
 * Admin:  POST /api/admin/market/demo {action: seed|clear} fills the market with clearly-labelled demo sellers, listings, orders and
 *         reviews for the calling admin (production keeps no seed of its own; Render's SQLite is wiped on every deploy).
 * Nothing here moves money: offers only change the unit price a later order is created with; payment stays market.js + escrow. */
"use strict";
const { E, HttpError, str, id } = require("../lib/core");
const { pi, toUnits } = require("../lib/ledger");
const L = require("../lib/assistant-lib");

const DAY = 864e5;
const CARRIERS = {
  smsa: ["SMSA", (n) => `https://www.smsaexpress.com/trackingdetails?tracknumbers=${encodeURIComponent(n)}`],
  aramex: ["أرامكس", (n) => `https://www.aramex.com/track/results?ShipmentNumber=${encodeURIComponent(n)}`],
  spl: ["سبل (البريد السعودي)", (n) => `https://splonline.com.sa/en/shipmentdetailsstatic/?tid=${encodeURIComponent(n)}`],
  dhl: ["DHL", (n) => `https://www.dhl.com/sa-en/home/tracking.html?tracking-id=${encodeURIComponent(n)}`],
  other: ["شركة أخرى", null]
};
const { normAccent, readAccent, ACCENT_ERR } = require("../lib/store-accent"); // v2.208 M5-1: named accents + «#rrggbb», one definition

module.exports = (ctx) => {
  const { db, bus, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const nowIso = () => new Date().toISOString();
  const cut = (v, n) => [...String(v ?? "")].filter((c) => c === "\n" || c === "\t" || c.charCodeAt(0) >= 32).join("").trim().slice(0, n);
  const one = (v, n) => cut(v, n).replace(/\s+/g, " ");
  const isAdmin = (u) => u?.role === "admin";
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const notify = (uid, kind, o) => M().notify(uid, kind, o);
  const hit = (key, uid) => { if (rl?.hit && !rl.hit(key, uid)) throw E.rate(); };
  const units = (v, label = "السعر") => {
    const x = typeof v === "string" ? Number(v.trim()) : v;
    if (typeof x !== "number" || !Number.isFinite(x) || x <= 0) throw fail(400, "price_invalid", `${label} غير صالح`);
    const u = Math.round(x * 1e7);
    if (u < 1e5) throw fail(400, "price_invalid", `${label} أقل من 0.01 Pi`);
    return u;
  };
  const listingOr404 = async (lid) => {
    const l = await M().getListing(lid);
    if (!l || l.status === "removed") throw E.nf("الإعلان غير موجود");
    return l;
  };
  const ownListing = async (user, lid) => { const l = await listingOr404(lid); if (l.seller_id !== user.id) throw E.forbid("هذا الإعلان ليس لك"); return l; };
  const brief = (u) => (u ? { id: u.id, handle: u.handle, name: u.name, avatar: u.avatar || null } : null);
  async function users(ids) {
    const list = [...new Set(ids.filter(Boolean))], m = new Map();
    if (list.length) for (const u of await db.all(`SELECT id, handle, name, avatar FROM users WHERE id IN (${inList(list)})`, list)) m.set(u.id, u);
    return m;
  }

  /* ======================= trusted seller + sale prices (decorate every card) ======================= */
  async function trustedSet(ids) {
    const list = [...new Set(ids.filter(Boolean))], out = new Set();
    if (!list.length) return out;
    const sales = new Map((await db.all(`SELECT seller_id, COUNT(*) AS n FROM market_orders WHERE status='completed' AND seller_id IN (${inList(list)}) GROUP BY seller_id`, list)).map((r) => [r.seller_id, Number(r.n)]));
    const rev = new Map((await db.all(`SELECT seller_id, COUNT(*) AS n, AVG(rating*1.0) AS a FROM market_reviews WHERE hidden=0 AND seller_id IN (${inList(list)}) GROUP BY seller_id`, list)).map((r) => [r.seller_id, r]));
    const lost = new Set((await db.all(`SELECT DISTINCT seller_id FROM market_disputes WHERE resolution='refund_buyer' AND seller_id IN (${inList(list)})`, list)).map((r) => r.seller_id));
    for (const s of list) { const r = rev.get(s); if ((sales.get(s) || 0) >= 5 && r && Number(r.n) >= 3 && Number(r.a) >= 4.5 && !lost.has(s)) out.add(s); }
    return out;
  }
  let lastSweep = 0;
  async function sweepSales(force) {
    if (!force && Date.now() - lastSweep < 60e3) return;
    lastSweep = Date.now();
    const due = await db.all("SELECT s.listing_id, s.old_price, l.price FROM market_sales s JOIN market_listings l ON l.id=s.listing_id WHERE s.ends_at <= $1", [nowIso()]);
    for (const d of due) {
      await db.run("UPDATE market_listings SET price=$1, updated_at=$2 WHERE id=$3", [d.old_price, nowIso(), d.listing_id]);
      await db.run("DELETE FROM market_sales WHERE listing_id=$1", [d.listing_id]);
      await db.run("UPDATE market_saves SET price_at=$1 WHERE listing_id=$2 AND price_at < $1", [d.old_price, d.listing_id]);
    }
  }
  async function salesMap(ids) {
    const list = [...new Set(ids.filter(Boolean))], m = new Map();
    if (list.length) for (const s of await db.all(`SELECT listing_id, old_price, ends_at FROM market_sales WHERE ends_at > $1 AND listing_id IN (${inList(list, 2)})`, [nowIso(), ...list])) m.set(s.listing_id, s);
    return m;
  }
  async function decorate(out) {
    await sweepSales().catch(() => {});
    const tr = await trustedSet(out.map((c) => c.seller?.id)), sm = await salesMap(out.map((c) => c.id));
    for (const c of out) {
      if (c.seller && tr.has(c.seller.id)) c.seller.trusted = true;
      const s = sm.get(c.id);
      if (s && Number(s.old_price) > toUnits(c.price)) { c.wasPrice = pi(s.old_price); c.saleEndsAt = s.ends_at; }
    }
  }

  /* ======================= المفضلة ======================= */
  async function toggleSave(user, lid) {
    const l = await listingOr404(lid);
    const had = await db.get("SELECT 1 AS x FROM market_saves WHERE user_id=$1 AND listing_id=$2", [user.id, l.id]);
    if (had) { await db.run("DELETE FROM market_saves WHERE user_id=$1 AND listing_id=$2", [user.id, l.id]); return { saved: false }; }
    const n = await db.get("SELECT COUNT(*) AS n FROM market_saves WHERE user_id=$1", [user.id]);
    if (Number(n?.n) >= 300) throw fail(409, "limit", "المفضلة ممتلئة (300 إعلان)");
    await db.run("INSERT INTO market_saves(user_id,listing_id,price_at,created_at) VALUES($1,$2,$3,$4)", [user.id, l.id, l.price, nowIso()]);
    return { saved: true };
  }
  async function mySaves(user) {
    const rows = await db.all("SELECT l.*, s.price_at FROM market_saves s JOIN market_listings l ON l.id=s.listing_id WHERE s.user_id=$1 AND l.status<>'removed' ORDER BY s.created_at DESC LIMIT 100", [user.id]);
    const cards = await M().cards(rows, user);
    return { items: cards.map((c, i) => ({ ...c, savedPrice: pi(rows[i].price_at), dropped: Number(rows[i].price) < Number(rows[i].price_at) })) };
  }

  /* ======================= follow a store ======================= */
  async function toggleFollow(user, sellerId) {
    const s = await db.get("SELECT id FROM users WHERE id=$1 AND status='active'", [str(sellerId)]);
    if (!s) throw E.nf("البائع غير موجود");
    if (s.id === user.id) throw fail(400, "self", "ما تقدر تتابع متجرك");
    const had = await db.get("SELECT 1 AS x FROM market_follows WHERE user_id=$1 AND seller_id=$2", [user.id, s.id]);
    if (had) await db.run("DELETE FROM market_follows WHERE user_id=$1 AND seller_id=$2", [user.id, s.id]);
    else await db.run("INSERT INTO market_follows(user_id,seller_id,created_at) VALUES($1,$2,$3)", [user.id, s.id, nowIso()]);
    const n = await db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [s.id]);
    return { following: !had, followers: Number(n?.n || 0) };
  }

  /* ======================= offers ======================= */
  const offerClient = (o, um) => ({ id: o.id, listingId: o.listing_id, price: pi(o.price), counter: o.counter == null ? null : pi(o.counter), note: o.note || "", status: o.status,
    expiresAt: o.expires_at || null, createdAt: o.created_at, updatedAt: o.updated_at, buyer: um ? brief(um.get(o.buyer_id)) : undefined, seller: um ? brief(um.get(o.seller_id)) : undefined });
  async function expireOffers() { await db.run("UPDATE market_offers SET status='expired', updated_at=$1 WHERE status='accepted' AND expires_at <= $1", [nowIso()]); }
  async function makeOffer(user, b) {
    hit("market_offer", user.id);
    const l = await listingOr404(b.listingId);
    if (l.seller_id === user.id) throw fail(400, "own_listing", "ما تقدر تقدّم عرضاً على إعلانك");
    if (l.status !== "active") throw fail(409, "unavailable", "الإعلان غير متاح الآن");
    if (await M().blockedBetween(user.id, l.seller_id)) throw E.forbid("لا يمكن التعامل مع هذا البائع");
    if (await M().isMinor(user.id)) throw fail(403, "minor_restricted", "البيع والشراء في السوق غير متاحين لمن هم دون ١٨ سنة");
    const price = units(b.price, "العرض");
    if (price >= Number(l.price)) throw fail(400, "offer_high", "العرض لازم يكون أقل من السعر الحالي، وإلا اشترِ مباشرة");
    if (price < Math.ceil(Number(l.price) * 0.3)) throw fail(400, "offer_low", "العرض أقل بكثير من السعر (أقل من 30%)");
    const open = await db.get("SELECT id FROM market_offers WHERE listing_id=$1 AND buyer_id=$2 AND status IN ('pending','countered')", [l.id, user.id]);
    if (open) throw fail(409, "offer_open", "عندك عرض مفتوح على هذا الإعلان");
    const oid = id("mf"), at = nowIso();
    await db.run("INSERT INTO market_offers(id,listing_id,buyer_id,seller_id,price,note,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$7)", [oid, l.id, user.id, l.seller_id, price, one(b.note, 200) || null, at]);
    await notify(l.seller_id, "mkt_offer_new", { actor: user.id, ref: l.id });
    return { offer: offerClient(await db.get("SELECT * FROM market_offers WHERE id=$1", [oid])) };
  }
  async function actOffer(user, oid, b) {
    await expireOffers();
    const o = await db.get("SELECT * FROM market_offers WHERE id=$1", [str(oid)]);
    if (!o || (o.buyer_id !== user.id && o.seller_id !== user.id)) throw E.nf("العرض غير موجود");
    const act = str(b.action), at = nowIso(), seller = o.seller_id === user.id;
    const set = async (fields, who, kind) => {
      const cols = Object.keys(fields);
      await db.run(`UPDATE market_offers SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")}, updated_at=$${cols.length + 1} WHERE id=$${cols.length + 2}`, [...cols.map((c) => fields[c]), at, o.id]);
      if (who) await notify(who, kind, { actor: user.id, ref: o.listing_id });
    };
    const exp = new Date(Date.now() + 2 * DAY).toISOString();
    if (seller && o.status === "pending" && act === "accept") await set({ status: "accepted", expires_at: exp }, o.buyer_id, "mkt_offer_reply");
    else if (seller && o.status === "pending" && act === "decline") await set({ status: "declined" }, o.buyer_id, "mkt_offer_reply");
    else if (seller && o.status === "pending" && act === "counter") {
      const l = await listingOr404(o.listing_id), c = units(b.price, "السعر المقابل");
      if (c <= Number(o.price) || c >= Number(l.price)) throw fail(400, "counter_invalid", "السعر المقابل بين عرض المشتري وسعر الإعلان");
      await set({ status: "countered", counter: c }, o.buyer_id, "mkt_offer_reply");
    } else if (!seller && o.status === "countered" && act === "accept") await set({ status: "accepted", price: o.counter, expires_at: exp }, o.seller_id, "mkt_offer_reply");
    else if (!seller && ["pending", "countered"].includes(o.status) && act === "withdraw") await set({ status: "withdrawn" });
    else throw fail(409, "offer_state", "لا يمكن تنفيذ هذا على العرض الآن");
    return { offer: offerClient(await db.get("SELECT * FROM market_offers WHERE id=$1", [o.id])) };
  }
  async function myOffers(user, role) {
    await expireOffers();
    const col = role === "seller" ? "seller_id" : "buyer_id";
    const rows = await db.all(`SELECT * FROM market_offers WHERE ${col}=$1 ORDER BY (CASE WHEN status IN ('pending','countered','accepted') THEN 0 ELSE 1 END), updated_at DESC LIMIT 60`, [user.id]);
    const um = await users(rows.flatMap((o) => [o.buyer_id, o.seller_id]));
    const ls = rows.length ? await db.all(`SELECT * FROM market_listings WHERE id IN (${inList([...new Set(rows.map((o) => o.listing_id))])})`, [...new Set(rows.map((o) => o.listing_id))]) : [];
    const cm = new Map((await M().cards(ls, user)).map((c) => [c.id, c]));
    return { items: rows.map((o) => ({ ...offerClient(o, um), listing: cm.get(o.listing_id) || null })) };
  }
  async function acceptedOfferPrice(user, l, qty) {
    if (qty !== 1) return null;
    const o = await db.get("SELECT price FROM market_offers WHERE listing_id=$1 AND buyer_id=$2 AND status='accepted' AND expires_at > $3 ORDER BY updated_at DESC LIMIT 1", [l.id, user.id, nowIso()]);
    return o ? Number(o.price) : null;
  }

  /* ======================= public questions ======================= */
  async function ask(user, b) {
    hit("market_question", user.id);
    const l = await listingOr404(b.listingId);
    if (l.seller_id === user.id) throw fail(400, "own_listing", "هذا إعلانك");
    if (await M().blockedBetween(user.id, l.seller_id)) throw E.forbid("لا يمكن التعامل مع هذا البائع");
    const text = cut(b.text, 300);
    if (text.length < 3) throw fail(400, "too_short", "اكتب سؤالك");
    if (/https?:\/\/|wa\.me|t\.me|\+?\d[\d\s-]{8,}/i.test(text)) throw fail(400, "no_contact", "بدون روابط أو أرقام تواصل، التعامل داخل التطبيق");
    const qid = id("mq");
    await db.run("INSERT INTO market_questions(id,listing_id,asker_id,seller_id,text,created_at) VALUES($1,$2,$3,$4,$5,$6)", [qid, l.id, user.id, l.seller_id, text, nowIso()]);
    await notify(l.seller_id, "mkt_question_new", { actor: user.id, ref: l.id });
    return { question: (await questions(user, l.id)).find((x) => x.id === qid) };
  }
  async function answer(user, qid, b) {
    const q = await db.get("SELECT * FROM market_questions WHERE id=$1", [str(qid)]);
    if (!q || q.seller_id !== user.id) throw E.nf("السؤال غير موجود");
    const text = cut(b.text, 500);
    if (text.length < 1) throw fail(400, "too_short", "اكتب الجواب");
    await db.run("UPDATE market_questions SET answer=$1, answered_at=$2 WHERE id=$3", [text, nowIso(), q.id]);
    await notify(q.asker_id, "mkt_question_answer", { actor: user.id, ref: q.listing_id });
    return { ok: true };
  }
  async function hideQuestion(user, qid) {
    const q = await db.get("SELECT * FROM market_questions WHERE id=$1", [str(qid)]);
    if (!q || (q.seller_id !== user.id && q.asker_id !== user.id && !isAdmin(user))) throw E.nf("السؤال غير موجود");
    await db.run("UPDATE market_questions SET hidden=1 WHERE id=$1", [q.id]);
    return { ok: true };
  }
  async function questions(viewer, lid) {
    const rows = await db.all("SELECT * FROM market_questions WHERE listing_id=$1 AND hidden=0 ORDER BY (CASE WHEN answer IS NULL THEN 1 ELSE 0 END), created_at DESC LIMIT 30", [lid]);
    const um = await users(rows.map((r) => r.asker_id));
    return rows.map((r) => ({ id: r.id, text: r.text, answer: r.answer || null, answeredAt: r.answered_at || null, createdAt: r.created_at, asker: brief(um.get(r.asker_id)), mine: !!viewer && viewer.id === r.asker_id }));
  }

  /* ======================= saved searches ======================= */
  async function saveSearch(user, b) {
    const q = one(b.q, 80) || null, category = ctx.services.market.CATEGORIES.includes(b.category) ? b.category : null, city = one(b.city, 40) || null;
    const max = b.max != null && b.max !== "" ? units(b.max, "أعلى سعر") : null;
    if (!q && !category && !city) throw fail(400, "empty", "اكتب كلمة بحث أو اختر فئة أو مدينة");
    const n = await db.get("SELECT COUNT(*) AS n FROM market_saved_searches WHERE user_id=$1", [user.id]);
    if (Number(n?.n) >= 20) throw fail(409, "limit", "حدك 20 بحثاً محفوظاً");
    const sid = id("mss");
    await db.run("INSERT INTO market_saved_searches(id,user_id,q,category,max_price,city,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)", [sid, user.id, q, category, max, city, nowIso()]);
    return { search: { id: sid, q, category, max: max == null ? null : pi(max), city } };
  }
  async function mySearches(user) {
    return { items: (await db.all("SELECT * FROM market_saved_searches WHERE user_id=$1 ORDER BY created_at DESC", [user.id])).map((s) => ({ id: s.id, q: s.q, category: s.category, max: s.max_price == null ? null : pi(s.max_price), city: s.city, lastHitAt: s.last_hit_at || null })) };
  }
  async function delSearch(user, sid) { await db.run("DELETE FROM market_saved_searches WHERE id=$1 AND user_id=$2", [str(sid), user.id]); return { ok: true }; }
  const matches = (s, l) => {
    if (s.category && s.category !== l.category) return false;
    if (s.max_price != null && Number(l.price) > Number(s.max_price)) return false;
    if (s.city && !String(l.location || "").toLowerCase().includes(String(s.city).toLowerCase())) return false;
    if (s.q) { const hay = `${l.title} ${l.description || ""}`.toLowerCase(); if (!String(s.q).toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false; }
    return true;
  };

  /* ======================= store profile + quick replies ======================= */
  const storeRow = async (uid) => db.get("SELECT * FROM market_stores WHERE user_id=$1", [uid]);
  const parse = (v) => { try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } };
  async function store(viewer, handle) {
    const u = await db.get("SELECT id, handle, name, avatar, status FROM users WHERE LOWER(handle)=LOWER($1)", [String(handle || "").replace(/^@/, "").slice(0, 60)]);
    if (!u || u.status !== "active") throw E.nf("البائع غير موجود");
    const s = await storeRow(u.id), f = await db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [u.id]);
    const following = viewer ? !!(await db.get("SELECT 1 AS x FROM market_follows WHERE user_id=$1 AND seller_id=$2", [viewer.id, u.id])) : false;
    const origin = String(process.env.PUBLIC_ORIGIN || "").replace(/\/+$/, "");
    return { store: { sellerId: u.id, tagline: s?.tagline || "", about: s?.about || "", accent: readAccent(s?.accent), followers: Number(f?.n || 0), following,
      trusted: (await trustedSet([u.id])).has(u.id), link: `${origin}/#/market/seller/${encodeURIComponent(u.handle)}`, mine: !!viewer && viewer.id === u.id } };
  }
  async function myStore(user) {
    const s = await storeRow(user.id);
    return { store: { tagline: s?.tagline || "", about: s?.about || "", accent: readAccent(s?.accent), replies: parse(s?.replies), handle: user.handle } };
  }
  async function saveStore(user, b) {
    const s = await storeRow(user.id), at = nowIso();
    const v = {
      tagline: b.tagline !== undefined ? one(b.tagline, 80) : s?.tagline || "",
      about: b.about !== undefined ? cut(b.about, 600) : s?.about || "",
      accent: b.accent !== undefined ? normAccent(b.accent) || (() => { throw fail(400, "accent_invalid", ACCENT_ERR); })() : s?.accent || "violet",
      replies: b.replies !== undefined ? JSON.stringify((Array.isArray(b.replies) ? b.replies : []).map((x) => cut(x, 300)).filter(Boolean).slice(0, 12)) : s?.replies || "[]"
    };
    if (s) await db.run("UPDATE market_stores SET tagline=$1, about=$2, accent=$3, replies=$4, updated_at=$5 WHERE user_id=$6", [v.tagline, v.about, v.accent, v.replies, at, user.id]);
    else await db.run("INSERT INTO market_stores(user_id,tagline,about,accent,replies,updated_at) VALUES($1,$2,$3,$4,$5,$6)", [user.id, v.tagline, v.about, v.accent, v.replies, at]);
    return myStore(user);
  }

  /* ======================= timed discount ======================= */
  async function startSale(user, b) {
    const l = await ownListing(user, b.listingId);
    if (l.status !== "active") throw fail(409, "unavailable", "الخصم للإعلانات النشطة فقط");
    await sweepSales(true);
    const cur = await db.get("SELECT * FROM market_sales WHERE listing_id=$1", [l.id]);
    const base = cur ? Number(cur.old_price) : Number(l.price);
    const pct = Number(b.percent);
    if (!Number.isInteger(pct) || pct < 5 || pct > 70) throw fail(400, "percent_invalid", "الخصم من 5% إلى 70%");
    const hours = Number(b.hours);
    if (![24, 48, 72, 168].includes(hours)) throw fail(400, "hours_invalid", "المدة 24 أو 48 أو 72 ساعة أو أسبوع");
    const price = Math.max(1e5, Math.round((base * (100 - pct)) / 100 / 1e5) * 1e5);
    const ends = new Date(Date.now() + hours * 3600e3).toISOString(), at = nowIso();
    if (cur) await db.run("UPDATE market_sales SET ends_at=$1 WHERE listing_id=$2", [ends, l.id]);
    else await db.run("INSERT INTO market_sales(listing_id,old_price,ends_at,created_at) VALUES($1,$2,$3,$4)", [l.id, base, ends, at]);
    await db.run("UPDATE market_listings SET price=$1, updated_at=$2 WHERE id=$3", [price, at, l.id]);
    await priceDropAlerts(l.id, price);
    let told = 0;
    if (b.notifyFollowers) for (const f of await db.all("SELECT user_id FROM market_follows WHERE seller_id=$1 LIMIT 500", [user.id])) { await notify(f.user_id, "mkt_store_sale", { actor: user.id, ref: l.id }); told++; }
    return { sale: { listingId: l.id, price: pi(price), wasPrice: pi(base), endsAt: ends, percent: pct, told } };
  }
  async function endSale(user, lid) {
    const l = await ownListing(user, lid);
    const s = await db.get("SELECT * FROM market_sales WHERE listing_id=$1", [l.id]);
    if (!s) throw E.nf("ما فيه خصم على هذا الإعلان");
    await db.run("UPDATE market_listings SET price=$1, updated_at=$2 WHERE id=$3", [s.old_price, nowIso(), l.id]);
    await db.run("DELETE FROM market_sales WHERE listing_id=$1", [l.id]);
    return { ok: true, price: pi(s.old_price) };
  }

  /* ======================= alerts (bus) ======================= */
  async function priceDropAlerts(lid, price) {
    const l = await M().getListing(lid);
    for (const s of await db.all("SELECT user_id FROM market_saves WHERE listing_id=$1 AND price_at > $2 LIMIT 1000", [lid, price])) await notify(s.user_id, "mkt_price_drop", { actor: l?.seller_id || null, ref: lid });
    await db.run("UPDATE market_saves SET price_at=$1 WHERE listing_id=$2 AND price_at > $1", [price, lid]);
    await ctx.services.marketV5?.watchPrice?.(lid, price); // v2.201 «نبّهني» (watchers who did not save it)
  }
  const safe = (f) => async (e) => { try { await f(e); } catch (err) { logger.warn?.("market-plus event failed", { err: err.message }); } };
  bus.on("MARKET_LISTING_CREATED", safe(async (e) => {
    const l = await M().getListing(e.listing);
    if (!l || l.status !== "active" || l.demo_skip) return;
    for (const f of await db.all("SELECT user_id FROM market_follows WHERE seller_id=$1 LIMIT 1000", [l.seller_id])) await notify(f.user_id, "mkt_store_new", { actor: l.seller_id, ref: l.id });
    const told = new Set();
    for (const s of await db.all("SELECT * FROM market_saved_searches WHERE user_id<>$1 LIMIT 5000", [l.seller_id])) {
      if (told.has(s.user_id) || !matches(s, l)) continue;
      told.add(s.user_id);
      await db.run("UPDATE market_saved_searches SET last_hit_at=$1 WHERE id=$2", [nowIso(), s.id]);
      await notify(s.user_id, "mkt_search_hit", { actor: l.seller_id, ref: l.id });
    }
  }));
  bus.on("MARKET_LISTING_UPDATED", safe(async (e) => {
    const l = await M().getListing(e.listing);
    if (!l || l.status === "removed") return;
    if (Number(l.price) < Number(e.oldPrice)) await priceDropAlerts(l.id, Number(l.price));
    const wasOut = e.oldStatus === "sold_out" || (e.oldQty != null && e.oldQty <= 0);
    if (wasOut && l.status === "active") for (const s of await db.all("SELECT user_id FROM market_saves WHERE listing_id=$1 LIMIT 1000", [l.id])) await notify(s.user_id, "mkt_back_in_stock", { actor: l.seller_id, ref: l.id });
  }));
  bus.on("MARKET_ORDER_CREATED", safe(async (e) => {
    const o = await db.get("SELECT * FROM market_orders WHERE id=$1", [e.order]);
    if (!o) return;
    await db.run("UPDATE market_offers SET status='used', updated_at=$1 WHERE listing_id=$2 AND buyer_id=$3 AND status='accepted' AND price=$4", [nowIso(), o.listing_id, o.buyer_id, o.unit_price]);
    // v2.211: the low-stock alert moved to the stock service — sent once when a product / option CROSSES its threshold (default 3),
    // not on every order; this handler keeps only the offer bookkeeping
  }));

  /* ======================= listing extras (one call from the item page) ======================= */
  async function reviewStats(sellerId) {
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const d of await db.all("SELECT rating, COUNT(*) AS n FROM market_reviews WHERE seller_id=$1 AND hidden=0 GROUP BY rating", [sellerId])) dist[Number(d.rating)] = Number(d.n);
    const count = Object.values(dist).reduce((a, b) => a + b, 0), avg = count ? Math.round((Object.entries(dist).reduce((a, [k, n]) => a + Number(k) * n, 0) / count) * 10) / 10 : 0;
    const good = await db.get("SELECT text FROM market_reviews WHERE seller_id=$1 AND hidden=0 AND rating>=4 AND text IS NOT NULL AND text<>'' ORDER BY created_at DESC LIMIT 1", [sellerId]);
    const bad = await db.get("SELECT text FROM market_reviews WHERE seller_id=$1 AND hidden=0 AND rating<=3 AND text IS NOT NULL AND text<>'' ORDER BY created_at DESC LIMIT 1", [sellerId]);
    return { count, avg, distribution: dist, good: good?.text ? one(good.text, 160) : null, bad: bad?.text ? one(bad.text, 160) : null };
  }
  async function extras(viewer, lid) {
    await sweepSales().catch(() => {});
    const l = await listingOr404(lid);
    const mine = !!viewer && viewer.id === l.seller_id;
    const [qs, sim, stats, st, sale] = await Promise.all([
      questions(viewer, l.id),
      db.all("SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE l.status='active' AND u.status='active' AND l.category=$1 AND l.id<>$2 ORDER BY ABS(l.price - $3), l.created_at DESC LIMIT 6", [l.category, l.id, l.price]),
      reviewStats(l.seller_id), storeRow(l.seller_id), db.get("SELECT * FROM market_sales WHERE listing_id=$1 AND ends_at > $2", [l.id, nowIso()])
    ]);
    const out = { questions: qs, similar: await M().cards(sim, viewer || null), reviews: stats, trusted: (await trustedSet([l.seller_id])).has(l.seller_id), tagline: st?.tagline || "",
      sale: sale ? { wasPrice: pi(sale.old_price), endsAt: sale.ends_at } : null, sellerStats: await sellerStats(l.seller_id).catch(() => null), lowStock: l.kind === "product" && l.quantity != null && Number(l.quantity) > 0 && Number(l.quantity) <= 5 ? Number(l.quantity) : null /* v2.201: «باقي N فقط» from 5 */, mine };
    if (viewer && !mine) {
      await expireOffers();
      out.saved = !!(await db.get("SELECT 1 AS x FROM market_saves WHERE user_id=$1 AND listing_id=$2", [viewer.id, l.id]));
      out.following = !!(await db.get("SELECT 1 AS x FROM market_follows WHERE user_id=$1 AND seller_id=$2", [viewer.id, l.seller_id]));
      const o = await db.get("SELECT * FROM market_offers WHERE listing_id=$1 AND buyer_id=$2 ORDER BY updated_at DESC LIMIT 1", [l.id, viewer.id]);
      out.offer = o && ["pending", "countered", "accepted", "declined"].includes(o.status) ? offerClient(o) : null;
    }
    if (mine) {
      const p = await db.get("SELECT COUNT(*) AS n FROM market_offers WHERE listing_id=$1 AND status='pending'", [l.id]);
      out.pendingOffers = Number(p?.n || 0);
    }
    return out;
  }

  /* ======================= weekly report (no AI) ======================= */
  async function weekly(user) {
    await expireOffers();
    const now = Date.now(), w1 = new Date(now - 7 * DAY).toISOString(), w2 = new Date(now - 14 * DAY).toISOString();
    const agg = async (from, to) => db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS t FROM market_orders WHERE seller_id=$1 AND status NOT IN ('pending_payment','cancelled','refunded') AND created_at >= $2 AND created_at < $3`, [user.id, from, to]);
    const [a, b] = await Promise.all([agg(w1, new Date(now + DAY).toISOString()), agg(w2, w1)]);
    const top = await db.all("SELECT l.id, l.title, COUNT(o.id) AS n FROM market_orders o JOIN market_listings l ON l.id=o.listing_id WHERE o.seller_id=$1 AND o.created_at >= $2 AND o.status NOT IN ('pending_payment','cancelled','refunded') GROUP BY l.id, l.title ORDER BY n DESC LIMIT 3", [user.id, w1]);
    const stale = await db.all("SELECT id, title, views FROM market_listings WHERE seller_id=$1 AND status='active' AND updated_at < $2 ORDER BY updated_at ASC LIMIT 5", [user.id, w2]);
    const S = ctx.services.marketStock; // v2.211: the same low / sold-out rule as the seller home and the inventory
    const low = S ? await db.all(`SELECT l.id, l.title, l.quantity FROM market_listings l WHERE l.seller_id=$1 AND (${S.LOW_SQL("l")} OR ${S.OUT_SQL("l")}) ORDER BY l.quantity ASC LIMIT 5`, [user.id])
      : await db.all("SELECT id, title, quantity FROM market_listings WHERE seller_id=$1 AND status IN ('active','sold_out') AND kind='product' AND quantity IS NOT NULL AND quantity <= 1 ORDER BY quantity ASC LIMIT 5", [user.id]);
    const unanswered = await db.get("SELECT COUNT(*) AS n FROM market_questions WHERE seller_id=$1 AND answer IS NULL AND hidden=0", [user.id]);
    const offers = await db.get("SELECT COUNT(*) AS n FROM market_offers WHERE seller_id=$1 AND status='pending'", [user.id]);
    const followers = await db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [user.id]);
    const toShip = await db.get("SELECT COUNT(*) AS n FROM market_orders WHERE seller_id=$1 AND status='paid_held'", [user.id]);
    const tips = [];
    if (Number(toShip?.n)) tips.push(`عندك ${Number(toShip.n)} طلب ينتظر الشحن، الشحن السريع يرفع تقييمك.`);
    if (Number(unanswered?.n)) tips.push(`ردّ على ${Number(unanswered.n)} سؤال تحت إعلاناتك، الأسئلة المجابة تطمّن المشترين.`);
    if (Number(offers?.n)) tips.push(`فيه ${Number(offers.n)} عرض سعر ينتظر ردّك.`);
    if (low.length) tips.push(`«${low[0].title}» قارب ينفد، حدّث الكمية.`);
    if (stale.length) tips.push(`«${stale[0].title}» ما تحدّث من أسبوعين، جرّب خصم أو صور أوضح.`);
    if (!tips.length) tips.push(Number(a.n) ? "أسبوع ممتاز، استمر وانشر إعلاناتك في مجتمعاتك." : "جرّب تنشر منشوراً ترويجياً في مجتمعاتك أو تفعّل خصماً لمدة محدودة.");
    return { week: { orders: Number(a.n), revenue: pi(a.t), prevOrders: Number(b.n), prevRevenue: pi(b.t) }, top: top.map((x) => ({ id: x.id, title: x.title, orders: Number(x.n) })),
      stale: stale.map((x) => ({ id: x.id, title: x.title })), lowStock: low.map((x) => ({ id: x.id, title: x.title, quantity: Number(x.quantity) })),
      unanswered: Number(unanswered?.n || 0), pendingOffers: Number(offers?.n || 0), followers: Number(followers?.n || 0), toShip: Number(toShip?.n || 0), tips: tips.slice(0, 4) };
  }

  /* ======================= AI: shopping assistant + review summary (viewer's own connection) ======================= */
  const SYS = "أنت «مساعد الشراء» في سوق مجتمع بلس. تساعد المشتري يختار من الإعلانات المعطاة فقط، بصدق وباختصار. لا تخترع مواصفات، " +
    "ولا تقترح الدفع أو التواصل خارج التطبيق. أجب بـ JSON صالح فقط.";
  async function ai(user, prompt, maxTokens = 700) {
    const core = ctx.aiCore;
    if (!core) return null;
    hit("store_advisor", user.id);
    try {
      await core.perms.requireUse(user);
      const r = await core.router.resolve(user, "assistant");
      if (!r) return null;
      const out = await core.router.complete(user, { feature: "assistant", system: SYS, messages: [{ role: "user", content: prompt }], maxTokens, json: true });
      const j = L.parseJson(out.text || "");
      return j && typeof j === "object" ? j : null;
    } catch (e) { if (e?.status === 429) throw e; return null; }
  }
  const words = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).map((w) => (w.length > 3 ? w.replace(/^ال/, "") : w)).filter((w) => w.length > 1);
  async function shopAssist(user, b) {
    hit("market_assist", user.id);
    const need = cut(b.need, 300);
    if (need.length < 3) throw fail(400, "too_short", "اكتب وش تبي تشتري");
    const budget = b.budget != null && b.budget !== "" ? units(b.budget, "الميزانية") : null, city = one(b.city, 40);
    const args = [user.id], where = ["l.status='active'", "u.status='active'", "l.seller_id<>$1"];
    if (budget) { args.push(budget); where.push(`l.price <= $${args.length}`); }
    if (city) { args.push(`%${city.toLowerCase()}%`); where.push(`LOWER(COALESCE(l.location,'')) LIKE $${args.length}`); }
    const pool = await db.all(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE ${where.join(" AND ")} ORDER BY l.created_at DESC LIMIT 200`, args);
    const nw = words(need);
    const scored = pool.map((l) => { const hay = words(`${l.title} ${l.description || ""} ${l.category}`); const s = nw.reduce((a, w) => a + (hay.some((h) => h.includes(w) || (h.length >= 3 && w.includes(h))) ? 1 : 0), 0); return { l, s }; })
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || Number(a.l.price) - Number(b.l.price)).slice(0, 12);
    if (!scored.length) return { picks: [], ai: false, note: "ما لقيت إعلانات تطابق طلبك الحين. احفظ البحث ونبهك أول ما ينزل شي." };
    let order = scored.map((x) => ({ l: x.l, why: "" })), usedAi = false;
    const j = await ai(user, `طلب المشتري: ${need}${budget ? `\nالميزانية: ${pi(budget)} Pi` : ""}\n\nالإعلانات (المعرّف | العنوان | السعر Pi | الحالة | الوصف):\n` +
      scored.map((x) => `${x.l.id} | ${one(x.l.title, 80)} | ${pi(x.l.price)} | ${x.l.item_condition} | ${one(x.l.description, 160)}`).join("\n") +
      `\n\nاختر أفضل 3 إعلانات لطلبه بالترتيب، وسبب قصير (جملة) لكل واحد. أعد JSON: {"picks": [{"id": "", "why": ""}]}`);
    if (j && Array.isArray(j.picks)) {
      const byId = new Map(scored.map((x) => [x.l.id, x.l]));
      const p = j.picks.filter((x) => x && byId.has(x.id)).slice(0, 3).map((x) => ({ l: byId.get(x.id), why: one(x.why, 200) }));
      if (p.length) { order = p; usedAi = true; }
    }
    order = order.slice(0, usedAi ? 3 : 6);
    const cards = await M().cards(order.map((x) => x.l), user);
    return { picks: cards.map((c, i) => ({ listing: c, why: order[i].why })), ai: usedAi };
  }
  async function reviewSummary(user, sellerId) {
    const rows = await db.all("SELECT rating, text FROM market_reviews WHERE seller_id=$1 AND hidden=0 AND text IS NOT NULL AND text<>'' ORDER BY created_at DESC LIMIT 40", [str(sellerId)]);
    if (rows.length < 2) throw fail(409, "few_reviews", "التقييمات قليلة للتلخيص");
    if (!ctx.aiCore) throw fail(409, "no_connection", "اربط مزوّد ذكاء في مركز الذكاء أولاً");
    const j = await ai(user, `تقييمات مشترين لبائع (التقييم من 5 | النص):\n${rows.map((r) => `${r.rating} | ${one(r.text, 200)}`).join("\n")}\n\n` +
      `لخّص للمشتري بسطرين: وش يمدحون، ووش ينتقدون (إن وجد). أعد JSON: {"praise": "", "complaints": ""}`, 400);
    if (!j) throw fail(409, "no_connection", "اربط مزوّد ذكاء في مركز الذكاء أولاً");
    return { praise: one(j.praise, 240), complaints: one(j.complaints, 240) };
  }

  /* ======================= order extras: tracking + buyer rating + quick replies ======================= */
  const trackingClient = (t) => {
    if (!t) return null;
    const m = /^([a-z]+):(.+)$/.exec(t), key = m && CARRIERS[m[1]] ? m[1] : null, number = key ? m[2] : t;
    const c = key ? CARRIERS[key] : null;
    return { carrier: key, carrierName: c ? c[0] : null, number, url: c && c[1] ? c[1](number) : null };
  };
  async function orderOr404(user, oid) {
    const o = await db.get("SELECT * FROM market_orders WHERE id=$1", [str(oid)]);
    if (!o || (o.buyer_id !== user.id && o.seller_id !== user.id && !isAdmin(user))) throw E.nf("الطلب غير موجود");
    return o;
  }
  async function buyerStats(bid) {
    const r = await db.get("SELECT COUNT(*) AS n, AVG(rating*1.0) AS a FROM market_buyer_reviews WHERE buyer_id=$1", [bid]);
    const done = await db.get("SELECT COUNT(*) AS n FROM market_orders WHERE buyer_id=$1 AND status='completed'", [bid]);
    return { count: Number(r?.n || 0), avg: r?.n ? Math.round(Number(r.a) * 10) / 10 : 0, completed: Number(done?.n || 0) };
  }
  async function orderExtras(user, oid) {
    const o = await orderOr404(user, oid), seller = o.seller_id === user.id;
    // v2.212 (review): no carrier / tracking for an order placed for pickup / on-site or a digital one (how it was placed, not the listing now)
    // (final review) from the order's delivery, never from its status: «shipped» is not proof that an order ships
    const ships = !ctx.services.marketOrders || (await ctx.services.marketOrders.flow(o)) === "ship";
    const mine = seller ? await db.get("SELECT rating, text, created_at FROM market_buyer_reviews WHERE order_id=$1", [o.id]) : null;
    return { tracking: trackingClient(o.tracking), carriers: Object.entries(CARRIERS).map(([k, [n]]) => ({ id: k, name: n })), role: seller ? "seller" : o.buyer_id === user.id ? "buyer" : "admin",
      buyerRating: await buyerStats(o.buyer_id), myBuyerReview: mine ? { rating: Number(mine.rating), text: mine.text || "" } : null,
      canRateBuyer: seller && o.status === "completed" && !mine, canTrack: seller && ["paid_held", "shipped"].includes(o.status) && ships,
      replies: seller || o.buyer_id === user.id ? (seller ? parse((await storeRow(user.id))?.replies) : []) : [], conversationId: o.conversation_id || null };
  }
  async function setTracking(user, oid, b) {
    const o = await orderOr404(user, oid);
    if (o.seller_id !== user.id) throw E.forbid("للبائع فقط");
    if (!["paid_held", "shipped"].includes(o.status)) throw fail(409, "order_state", "الشحنة تُضاف قبل التسليم");
    // (final review) a carrier and a tracking number only for an order placed for shipping — in paid_held AND shipped
    const fl = ctx.services.marketOrders ? await ctx.services.marketOrders.flow(o) : "ship";
    if (fl === "digital") throw fail(409, "digital_auto", "المنتج الرقمي يُسلَّم تلقائياً، فلا يحتاج شركة شحن ولا رقم تتبع");
    if (fl !== "ship") throw fail(409, "no_shipping", "هذا الطلب لا يُشحن، فلا يحتاج شركة شحن ولا رقم تتبع");
    const carrier = CARRIERS[b.carrier] ? b.carrier : "other", number = one(b.number, 60).replace(/[^\w\- ]/g, "");
    if (number.length < 4) throw fail(400, "tracking_invalid", "رقم الشحنة غير صالح");
    // v2.212 (M5-5): conditional on the order still being before delivery; the buyer was told once at «shipped», so editing the number
    // later notifies nobody again — it goes to the order history instead (ikey = this number, so saving the same value twice logs once)
    const value = `${carrier}:${number}`;
    await db.tx(async (t) => {
      const r = await t.run("UPDATE market_orders SET tracking=$1, updated_at=$2 WHERE id=$3 AND status IN ('paid_held','shipped')", [value, nowIso(), o.id]);
      if (!r.changes) throw fail(409, "order_state", "الشحنة تُضاف قبل التسليم");
      if (o.tracking !== value) await ctx.services.marketOrders?.record(t, o, { kind: "tracking", actor: user.id, meta: { tracking: value }, ikey: `order:${o.id}:tracking:${value}` });
      return o.tracking !== value;
    });
    return { tracking: trackingClient(value) };
  }
  async function rateBuyer(user, oid, b) {
    const o = await orderOr404(user, oid);
    if (o.seller_id !== user.id) throw E.forbid("للبائع فقط");
    if (o.status !== "completed") throw fail(409, "order_state", "التقييم بعد اكتمال الطلب");
    const rating = Number(b.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, "rating_invalid", "التقييم من 1 إلى 5");
    if (await db.get("SELECT 1 AS x FROM market_buyer_reviews WHERE order_id=$1", [o.id])) throw fail(409, "already", "قيّمت هذا المشتري من قبل");
    await db.run("INSERT INTO market_buyer_reviews(order_id,seller_id,buyer_id,rating,text,created_at) VALUES($1,$2,$3,$4,$5,$6)", [o.id, user.id, o.buyer_id, rating, cut(b.text, 300) || null, nowIso()]);
    return { ok: true, buyerRating: await buyerStats(o.buyer_id) };
  }

  /* ======================= admin demo data ======================= */
  const DEMO = [
    ["dm_s_yousef", "demo_yousef", "يوسف للإلكترونيات (تجريبي)", "#7c3aed"], ["dm_s_noura", "demo_noura", "نورة للأزياء (تجريبي)", "#db2777"],
    ["dm_s_fahad", "demo_fahad", "فهد للحرف (تجريبي)", "#0d9488"], ["dm_b_sara", "demo_sara", "سارة (مشترية تجريبية)", "#2563eb"], ["dm_b_ali", "demo_ali", "علي (مشتري تجريبي)", "#ea580c"]
  ];
  const ITEMS = [
    // [img, seller(0..2 | "me"), title, desc, price, category, condition, qty, location, kind]
    [1, 0, "سماعة لاسلكية بعزل الضوضاء", "سماعة رأس لاسلكية بعزل ضوضاء فعّال، بطارية تكفي 30 ساعة، مع العلبة والشاحن. استخدام خفيف جداً.", 12.5, "electronics", "used", 3, "جدة", "product"],
    [2, 1, "عباية سوداء مطرزة", "عباية خليجية سوداء بتطريز ذهبي ناعم على الأكمام، قماش كريب فاخر، مقاسات 52 إلى 58.", 30, "fashion", "new", 5, "الرياض", "product"],
    [3, 2, "مبخرة نحاسية يدوية", "مبخرة نحاس مشغولة يدوياً بنقوش تراثية، ثقيلة وثابتة، مناسبة للمجالس والهدايا.", 9, "crafts", "new", 2, "جدة", "product"],
    [4, 0, "مصباح مكتب خشبي", "مصباح مكتب بقاعدة خشب طبيعي وإضاءة دافئة قابلة للتعتيم، منفذ USB للشحن.", 6.5, "home", "new", 1, "جدة", "product"],
    [5, 2, "طقم دلّة قهوة عربية", "دلّة نحاس مع 6 فناجين وصينية، مثالي للضيافة والمناسبات.", 18, "home", "new", 4, "مكة", "product"],
    [6, 1, "عطر عود فاخر 100 مل", "عطر عود بثبات عالٍ وفوحان ممتاز، أصلي ومغلّف.", 22, "fashion", "new", 6, "الدمام", "product"],
    [7, "me", "مجموعة كتب تطوير الذات", "ثلاث كتب بحالة ممتازة: العادات الذرية، فن اللامبالاة، الأب الغني والأب الفقير.", 8, "books", "used", 2, "جدة", "product"],
    [8, "me", "تصميم شعار احترافي", "أصمم لك شعاراً احترافياً بثلاث مقترحات وتعديلات مفتوحة، التسليم خلال 3 أيام بصيغ PNG وSVG.", 15, "services", "na", null, "جدة", "service"],
    [5, "me", "دلّة قهوة نحاس (قطعة واحدة)", "دلّة نحاس أصلية مقاس وسط، بحالة جديدة.", 7, "home", "new", 1, "جدة", "product"],
    [3, "me", "مبخرة كهربائية حديثة", "مبخرة كهربائية تشتغل بالشحن، آمنة وسهلة التنظيف.", 5.5, "home", "new", 4, "جدة", "product"]
  ];
  async function demo(user, b) {
    const action = str(b.action);
    const ids = DEMO.map((d) => d[0]);
    const clear = async () => {
      const ls = (await db.all(`SELECT id FROM market_listings WHERE id LIKE 'ml_dm_%'`)).map((x) => x.id);
      const os = (await db.all(`SELECT id, conversation_id FROM market_orders WHERE id LIKE 'mo_dm_%'`));
      if (os.length) {
        const oi = os.map((o) => o.id);
        await db.run(`DELETE FROM market_reviews WHERE order_id IN (${inList(oi)})`, oi);
        await db.run(`DELETE FROM market_escrow WHERE order_id IN (${inList(oi)})`, oi);
        await db.run(`DELETE FROM market_buyer_reviews WHERE order_id IN (${inList(oi)})`, oi);
        await db.run(`DELETE FROM market_orders WHERE id IN (${inList(oi)})`, oi);
      }
      if (ls.length) {
        for (const t of ["market_saves", "market_offers", "market_questions", "market_sales"]) await db.run(`DELETE FROM ${t} WHERE listing_id IN (${inList(ls)})`, ls);
        await db.run(`DELETE FROM market_listings WHERE id IN (${inList(ls)})`, ls);
        for (const l of ls) await ctx.services.market.reindex(l).catch(() => {});
      }
      await db.run(`DELETE FROM market_follows WHERE seller_id IN (${inList(ids)}) OR user_id IN (${inList(ids, ids.length + 1)})`, [...ids, ...ids]);
      await db.run(`DELETE FROM market_stores WHERE user_id IN (${inList(ids)})`, ids);
      await db.run(`DELETE FROM market_store_design WHERE user_id IN (${inList(ids)})`, ids).catch(() => {});
      await ctx.services.marketV5?.demoClear?.(ls).catch?.(() => {}); // v2.201: banners, variants, review photos, …
      await db.run(`DELETE FROM media WHERE id LIKE 'md_dm%'`);
      await db.run(`DELETE FROM users WHERE id IN (${inList(ids)})`, ids);
      return { listings: ls.length, orders: os.length };
    };
    if (action === "clear") return { ok: true, removed: await clear() };
    if (action !== "seed") throw fail(400, "bad_action", "seed أو clear");
    await clear();
    const now = Date.now(), at = (d) => new Date(now - d * DAY).toISOString();
    for (const [uid, handle, name, color] of DEMO) await db.run("INSERT INTO users(id,handle,name,bio,color,badge,role,prefs,created_at) VALUES($1,$2,$3,$4,$5,NULL,'user',$6,$7) ON CONFLICT DO NOTHING", [uid, handle, name, "حساب تجريبي لعرض السوق", color, { onboarded: true, demo: true }, at(90)]);
    // v2.205 «M2»: the headphones and the abaya also get two detail shots each (d1b/d1c, d2b/d2c) so the gallery shows thumbnails
    for (const k of ["1", "2", "3", "4", "5", "6", "7", "8", "1b", "1c", "2b", "2c"]) await db.run("INSERT INTO media(id,owner,kind,mime,size,storage_key,status,variants,created_at) VALUES($1,$2,'image','image/webp',1,$3,'ready',$4,$5) ON CONFLICT DO NOTHING", [`md_dm${k}xx`, user.id, `demo/market/d${k}.webp`, { original: `/demo/market/d${k}.webp`, width: 640, height: 640 }, at(30)]);
    const EXTRA = { 1: [["1b", "وسادة الأذن عن قرب"], ["1c", "طوق الرأس القابل للتعديل"]], 2: [["2b", "الياقة والقصّة"], ["2c", "تطريز الأكمام"]] };
    await db.run("INSERT INTO market_stores(user_id,tagline,about,accent,replies,updated_at) VALUES($1,$2,$3,'violet','[]',$4) ON CONFLICT DO NOTHING", ["dm_s_yousef", "إلكترونيات أصلية بضمان", "نبيع إلكترونيات أصلية مفحوصة، والشحن لكل المدن خلال يومين.", at(1)]);
    const lid = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const [img, s, title, desc, price, cat, cond, qty, loc, kind] = ITEMS[i], seller = s === "me" ? user.id : DEMO[s][0], id_ = `ml_dm_${i + 1}x${user.id.slice(-4)}`;
      lid.push(id_);
      await db.run(`INSERT INTO market_listings(id,seller_id,kind,title,description,price,currency,category,item_condition,quantity,images,location,delivery,status,views,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,'PI',$7,$8,$9,$10,$11,$12,'active',$13,$14,$14)`, [id_, seller, kind, title, desc, Math.round(price * 1e7), cat, cond, qty, JSON.stringify([{ id: `md_dm${img}xx`, alt: title }, ...(i < 2 ? EXTRA[img] || [] : []).map(([k, a]) => ({ id: `md_dm${k}xx`, alt: `${title}: ${a}` }))]), loc, kind === "service" ? "onsite" : "shipping", 12 + i * 7, at(20 - i)]);
      await ctx.services.market.reindex(id_).catch(() => {});
    }
    // v2.198: the trusted demo seller's storefront design (theme, featured, a collection, FAQ, policies)
    await db.run("INSERT INTO market_store_design(user_id,design,updated_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", ["dm_s_yousef", JSON.stringify({ theme: "tech", bannerText: "إلكترونيات أصلية بضمان", announce: "شحن مجاني للطلبات فوق 20 Pi هذا الأسبوع",
      featured: [lid[0], lid[3]], collections: [{ title: "صوتيات ومكتب", ids: [lid[0], lid[3]] }], faq: [{ q: "هل المنتجات أصلية؟", a: "كل المنتجات أصلية ومفحوصة قبل الشحن." }, { q: "كم مدة الشحن؟", a: "يومين عمل لكل المدن." }],
      policies: { shipping: "نشحن خلال يوم عمل مع رقم تتبع.", returns: "استرجاع خلال 3 أيام إذا كان المنتج مختلفاً عن الوصف.", other: "" }, hours: "يومياً من 10 صباحاً إلى 11 مساءً",
      coupons: [{ code: "WELCOME10", percent: 10, until: "", note: "لأول طلب" }] }), at(1)]).catch(() => {});
    let n = 0;
    const order = async (li, buyer, status, days, review) => {
      const l = await M().getListing(lid[li]), oid = `mo_dm_${++n}x${user.id.slice(-4)}`, t = at(days), done = status === "completed";
      await db.run(`INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,tracking,created_at,updated_at,paid_at,shipped_at,delivered_at,completed_at)
        VALUES($1,$2,$3,$4,$5,1,$6,$6,0,$7,$8,$9,$9,$9,$10,$11,$12)`, [oid, l.id, buyer, l.seller_id, l.title, l.price, status, ["shipped", "delivered", "completed"].includes(status) ? "aramex:3456789012" : null, t,
        ["shipped", "delivered", "completed"].includes(status) ? t : null, ["delivered", "completed"].includes(status) ? t : null, done ? t : null]);
      if (status !== "pending_payment") await db.run("INSERT INTO market_escrow(order_id,amount,fee,buyer_amount,seller_amount,state,created_at,settled_at) VALUES($1,$2,0,0,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [oid, l.price, done ? l.price : 0, done ? "released" : "held", t, done ? t : null]);
      if (review) await db.run("INSERT INTO market_reviews(id,order_id,listing_id,buyer_id,seller_id,rating,text,hidden,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,0,$8,$8)", [`mr_dm_${n}x${user.id.slice(-4)}`, oid, l.id, buyer, l.seller_id, review[0], review[1], t]);
    };
    // trusted demo seller: 6 completed sales, good reviews
    const rv = [[5, "سماعة ممتازة والشحن سريع، أنصح فيه."], [5, "تعامل راقي ومنتج مطابق للوصف."], [4, "جيد جداً، التغليف ممكن يكون أفضل."], [5, "وصلت خلال يومين، شكراً."], [5, "أفضل بائع تعاملت معه."], [4, "المنتج ممتاز بس تأخر الرد شوي."]];
    for (let i = 0; i < 6; i++) await order(i % 2 ? 3 : 0, i % 2 ? "dm_b_sara" : "dm_b_ali", "completed", 25 - i * 3, rv[i]);
    // the admin as a buyer
    await order(1, user.id, "completed", 9, null);
    await order(2, user.id, "shipped", 2, null);
    await order(5, user.id, "paid_held", 1, null);
    // the admin as a seller
    await order(6, "dm_b_sara", "completed", 6, [5, "الكتب نظيفة والبائع متعاون."]);
    await order(7, "dm_b_ali", "completed", 4, [4, "تصميم جميل، تعديلات بسيطة وخلصنا."]);
    await order(8, "dm_b_sara", "paid_held", 0.2, null);
    await order(6, "dm_b_ali", "pending_payment", 0.1, null);
    await db.run("UPDATE market_listings SET quantity=1 WHERE id=$1", [lid[6]]);
    // engagement on the admin's listings: a question, an offer, a follower, a saved item
    await db.run("INSERT INTO market_questions(id,listing_id,asker_id,seller_id,text,created_at) VALUES($1,$2,'dm_b_sara',$3,$4,$5)", [`mq_dm_1x${user.id.slice(-4)}`, lid[6], user.id, "هل الكتب طبعة جديدة؟ وفيها كتابة أو تظليل؟", at(0.5)]);
    await db.run("INSERT INTO market_questions(id,listing_id,asker_id,seller_id,text,answer,answered_at,created_at) VALUES($1,$2,'dm_b_ali',$3,$4,$5,$6,$6)", [`mq_dm_2x${user.id.slice(-4)}`, lid[0], "dm_s_yousef", "تشتغل مع الآيفون؟", "إيه تشتغل مع أي جوال بالبلوتوث.", at(3)]);
    await db.run("INSERT INTO market_offers(id,listing_id,buyer_id,seller_id,price,note,status,created_at,updated_at) VALUES($1,$2,'dm_b_ali',$3,$4,$5,'pending',$6,$6)", [`mf_dm_1x${user.id.slice(-4)}`, lid[7], user.id, 12 * 1e7, "إذا تقدر 12 أطلب اليوم", at(0.3)]);
    await db.run("INSERT INTO market_follows(user_id,seller_id,created_at) VALUES('dm_b_sara',$1,$2),('dm_b_ali',$1,$2) ON CONFLICT DO NOTHING", [user.id, at(2)]);
    await db.run("INSERT INTO market_saves(user_id,listing_id,price_at,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [user.id, lid[4], 20 * 1e7, at(3)]);
    await db.run("INSERT INTO market_sales(listing_id,old_price,ends_at,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [lid[4], 20 * 1e7, new Date(now + 2 * DAY).toISOString(), at(1)]);
    await ctx.services.marketV5?.demoSeed?.(user, lid, at); // v2.201: banners, variants, Q&A, reviews with photos, a weekly best seller
    return { ok: true, listings: lid.length, orders: n };
  }

  /* ======================= v2.200 «السوق v4»: search suggestions, recently viewed, seller response times ======================= */
  const median = (xs) => { const a = xs.filter((x) => Number.isFinite(x) && x >= 0).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
  const hrs = (a, b) => (Date.parse(b) - Date.parse(a)) / 36e5;
  /** median hours to answer a public question / to ship a paid order (last 50 each), member since — null when there is no history */
  async function sellerStats(sellerId) {
    const [qs, os, u] = await Promise.all([
      db.all("SELECT created_at, answered_at FROM market_questions WHERE seller_id=$1 AND answered_at IS NOT NULL ORDER BY created_at DESC LIMIT 50", [sellerId]),
      db.all("SELECT paid_at, shipped_at FROM market_orders WHERE seller_id=$1 AND paid_at IS NOT NULL AND shipped_at IS NOT NULL ORDER BY created_at DESC LIMIT 50", [sellerId]),
      db.get("SELECT created_at FROM users WHERE id=$1", [sellerId])
    ]);
    const r = median(qs.map((x) => hrs(x.created_at, x.answered_at))), sh = median(os.map((x) => hrs(x.paid_at, x.shipped_at)));
    return { replyHours: r == null ? null : Math.max(1, Math.ceil(r)), shipHours: sh == null ? null : Math.max(1, Math.ceil(sh)), since: u?.created_at || null };
  }
  /** GET /api/market/plus/suggest?q= — up to 6 listing titles + 3 stores that contain the text (active only) */
  async function suggest(q) {
    const t = one(q, 40).toLowerCase();
    if ([...t.replace(/[%_\\\s]/g, "")].length < 2) return { titles: [], sellers: [] };
    const like = "%" + t.replace(/[\\%_]/g, (c) => "\\" + c) + "%"; // LIKE wildcards are matched literally (ESCAPE '\\')
    const rows = await db.all("SELECT l.title FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE l.status='active' AND u.status='active' AND LOWER(l.title) LIKE $1 ESCAPE '\\' ORDER BY l.views DESC, l.created_at DESC LIMIT 24", [like]);
    const titles = []; for (const r of rows) { const x = one(r.title, 80); if (!titles.includes(x)) titles.push(x); if (titles.length >= 6) break; }
    const sellers = (await db.all("SELECT u.id, u.handle, u.name, u.avatar FROM users u WHERE u.status='active' AND (LOWER(u.name) LIKE $1 ESCAPE '\\' OR LOWER(u.handle) LIKE $1 ESCAPE '\\') AND EXISTS (SELECT 1 FROM market_listings l WHERE l.seller_id=u.id AND l.status='active') LIMIT 3", [like])).map(brief);
    return { titles, sellers };
  }
  /** GET /api/market/plus/recent?ids=a,b — fresh cards for the viewer's recently viewed ids (kept on the device), in the given order, active only */
  async function recentCards(viewer, raw) {
    const ids = [...new Set(String(raw || "").split(",").map((x) => x.trim()).filter((x) => /^[\w-]{1,64}$/.test(x)))].slice(0, 20);
    if (!ids.length) return { items: [] };
    const rows = await db.all(`SELECT l.* FROM market_listings l JOIN users u ON u.id=l.seller_id WHERE l.status IN ('active','sold_out') AND u.status='active' AND l.id IN (${inList(ids)})`, ids);
    rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return { items: await M().cards(rows, viewer || null) };
  }

  /* ======================= routes ======================= */
  const admin = (f) => A(async (req) => { if (!isAdmin(req.user)) throw E.forbid("للمشرف فقط"); return f(req); });
  R.get("/api/market/plus/listing/:id", async (req) => extras(req.user || null, req.params.id));
  R.get("/api/market/plus/suggest", async (req) => { hit("mk_suggest", req.user?.id || req.ip || "anon"); return suggest(req.query?.q); });
  R.get("/api/market/plus/recent", async (req) => recentCards(req.user || null, req.query?.ids));
  R.post("/api/market/plus/saves/:id", A(async (req) => toggleSave(req.user, req.params.id)));
  R.get("/api/market/plus/saves", A(async (req) => mySaves(req.user)));
  R.post("/api/market/plus/follow/:sellerId", A(async (req) => toggleFollow(req.user, req.params.sellerId)));
  R.post("/api/market/plus/offers", A(async (req) => makeOffer(req.user, body(req))));
  R.get("/api/market/plus/offers", A(async (req) => myOffers(req.user, req.query?.role === "seller" ? "seller" : "buyer")));
  R.post("/api/market/plus/offers/:id", A(async (req) => actOffer(req.user, req.params.id, body(req))));
  R.post("/api/market/plus/questions", A(async (req) => ask(req.user, body(req))));
  R.post("/api/market/plus/questions/:id/answer", A(async (req) => answer(req.user, req.params.id, body(req))));
  R.post("/api/market/plus/questions/:id/hide", A(async (req) => hideQuestion(req.user, req.params.id)));
  R.get("/api/market/plus/searches", A(async (req) => mySearches(req.user)));
  R.post("/api/market/plus/searches", A(async (req) => saveSearch(req.user, body(req))));
  R.del("/api/market/plus/searches/:id", A(async (req) => delSearch(req.user, req.params.id)));
  R.get("/api/market/plus/store/me", A(async (req) => myStore(req.user)));
  R.put("/api/market/plus/store", A(async (req) => saveStore(req.user, body(req))));
  R.get("/api/market/plus/store/:handle", async (req) => store(req.user || null, req.params.handle));
  R.post("/api/market/plus/sale", A(async (req) => startSale(req.user, body(req))));
  R.del("/api/market/plus/sale/:id", A(async (req) => endSale(req.user, req.params.id)));
  R.get("/api/market/plus/weekly", A(async (req) => weekly(req.user)));
  R.post("/api/market/plus/assist", A(async (req) => shopAssist(req.user, body(req))));
  R.post("/api/market/plus/review-summary/:sellerId", A(async (req) => reviewSummary(req.user, req.params.sellerId)));
  R.get("/api/market/plus/orders/:id", A(async (req) => orderExtras(req.user, req.params.id)));
  R.post("/api/market/plus/orders/:id/tracking", A(async (req) => setTracking(req.user, req.params.id, body(req))));
  R.post("/api/market/plus/orders/:id/rate-buyer", A(async (req) => rateBuyer(req.user, req.params.id, body(req))));
  R.post("/api/admin/market/demo", admin(async (req) => demo(req.user, body(req))));

  M().hooks.priceFor.push(acceptedOfferPrice);
  M().hooks.decorate.push(decorate);
  return { extras, weekly, trustedSet, sweepSales, CARRIERS, suggest, recentCards, sellerStats };
};
