/* v2.202 «السوق v6 · المرحلتان ٢ و٣» — on top of the community market (market.js) and its extras (market-plus.js, market-store.js, market-v5.js).
 * Phase 2 — trust & after-sale:
 *   order timeline مدفوع ← تجهيز ← شُحن ← وصل (the seller's «بدأت التجهيز» mark is new; the other steps are the order's own timestamps) ·
 *   tracking stays market-plus (SMSA / أرامكس / سبل / DHL + the carrier's public tracking link) · the order chat is the existing order
 *   conversation (read / sent through /api/chat) · return requests with steps and photos (RECORDS ONLY: no money moves here; a refund is
 *   still the dispute → escrow path of market.js) · reorder in one tap (same listing + option into the v5 cart) · invoice data (the client
 *   prints it to PDF) · «بائع موثق» tiers برونزي / فضي / ذهبي (rule below) · store policies + warranty (market-store design) on the product
 *   and the store · report a product or a store into the existing moderation queue (`reports`, kind listing / user).
 * Phase 3 — seller power:
 *   dashboard insights (sales, product visits, conversion; week / month; top products; traffic sources) · bulk price / stock / delete ·
 *   duplicate a listing (as a draft, with its options) · AI title + description from a photo (the member's OWN AI Core connection, an
 *   image-capable model; never an app key) · price suggestion from similar listings (no AI) · scheduled publishing (a draft goes live at
 *   its time, followers are told) · store story «من نحن» (story, founded, city) · short store link /s/<slug> (Arabic allowed, unique).
 * Canned replies (market_stores.replies), follow + «new product» alerts (market-plus) and the new-order alert (market_order_paid, push +
 * in-app) already existed and are reused as they are.
 * No Pi, escrow, Plus Pro, MJT or membership code is touched. */
"use strict";
const { E, HttpError, str, id } = require("../lib/core");
const { pi, toUnits } = require("../lib/ledger");
const AL = require("../lib/assistant-lib");

const DAY = 864e5, MIN = 6e4;
const NOT_SALE = ["pending_payment", "cancelled", "refunded"];
const SOURCES = ["home", "search", "category", "store", "saved", "cart", "notification", "share", "feed", "other"];
const RETURN_DAYS = 14;
const RETURN_REASONS = { damaged: "وصل تالفاً", wrong_item: "وصلني منتج غير المطلوب", not_as_described: "مختلف عن الوصف أو الصور", missing_parts: "ناقص قطع أو ملحقات", changed_mind: "غيّرت رأيي", other: "سبب آخر" };
const RETURN_STATUS = { requested: "بانتظار رد البائع", accepted: "وافق البائع، أرسل المنتج", rejected: "رفض البائع الطلب", sent_back: "أرسل المشتري المنتج", received: "استلم البائع المنتج", closed: "أُغلق طلب الاسترجاع", cancelled: "ألغى المشتري الطلب" };
const RETURN_OPEN = ["requested", "accepted", "sent_back", "received"];
const REPORT_REASONS = { fake: "منتج مقلّد أو مزيّف", scam: "احتيال أو طلب دفع خارج التطبيق", prohibited: "منتج ممنوع", misleading: "وصف أو صور مضلّلة", offensive: "محتوى مسيء", other: "سبب آخر" };
/* «بائع موثق» — computed on every read from existing data (completed orders, visible reviews, account age, disputes lost to the buyer in
 * the last 180 days). The highest tier whose every condition holds wins:
 *   ذهبي  gold   ≥ 50 completed orders · ≥ 20 reviews averaging ≥ 4.7 · account ≥ 180 days · no dispute lost in 180 days
 *   فضي   silver ≥ 15 completed orders · ≥ 5 reviews averaging ≥ 4.5  · account ≥ 60 days  · no dispute lost in 180 days
 *   برونزي bronze ≥ 3 completed orders  · average ≥ 4.0 (or no review yet) · account ≥ 14 days · at most 1 dispute lost in 180 days */
const TIERS = [
  { id: "gold", label: "بائع موثق ذهبي", orders: 50, reviews: 20, avg: 4.7, age: 180, lost: 0 },
  { id: "silver", label: "بائع موثق فضي", orders: 15, reviews: 5, avg: 4.5, age: 60, lost: 0 },
  { id: "bronze", label: "بائع موثق برونزي", orders: 3, reviews: 0, avg: 4.0, age: 14, lost: 1 }
];
const SLUG_RESERVED = new Set(["admin", "api", "market", "store", "shop", "s", "help", "settings", "pi", "mujtama", "plus", "support", "login", "متجر", "السوق", "الإدارة"]);
const NO_AI = "اربط حساب ذكاء من مركز الذكاء";

module.exports = (ctx) => {
  const { db, bus, rl, realtime } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const nowIso = (t) => new Date(t ?? Date.now()).toISOString();
  const iso = (v) => (v ? new Date(v).toISOString() : null);
  const cut = (v, n) => [...String(v ?? "")].filter((c) => c === "\n" || c.charCodeAt(0) >= 32).join("").trim().slice(0, n);
  const one = (v, n) => cut(v, n).replace(/\s+/g, " ");
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const isAdmin = (u) => u?.role === "admin";
  const hit = (key, who) => { if (rl?.hit && !rl.hit(key, who)) throw E.rate(); };
  const notify = (uid, kind, o) => M().notify(uid, kind, o);
  const parseArr = (v) => { if (Array.isArray(v)) return v; try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : []; } catch { return []; } };
  const parseObj = (v) => { if (v && typeof v === "object") return v; try { const x = JSON.parse(v || "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
  const brief = (u) => (u ? { id: u.id, handle: u.handle, name: u.name, avatar: u.avatar || null } : null);
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  const safe = (f) => async (e) => { try { await f(e); } catch (err) { logger.warn?.("market-v6 event failed", { err: err.message }); } };

  async function orderOr404(user, oid) {
    const o = await db.get("SELECT * FROM market_orders WHERE id=$1", [str(oid)]);
    if (!o || (o.buyer_id !== user.id && o.seller_id !== user.id && !isAdmin(user))) throw E.nf("الطلب غير موجود");
    return o;
  }
  const roleOf = (o, user) => (o.seller_id === user.id ? "seller" : o.buyer_id === user.id ? "buyer" : "admin");
  const listingOr404 = async (lid) => { const l = await M().getListing(str(lid)); if (!l || l.status === "removed") throw E.nf("الإعلان غير موجود"); return l; };
  const ownListing = async (user, lid) => { const l = await listingOr404(lid); if (l.seller_id !== user.id) throw E.forbid("هذا الإعلان ليس لك"); return l; };
  async function chatNote(o, step, text, actor) {
    if (!o.conversation_id) return;
    try {
      const mid = id("ms"), at = nowIso(), meta = { event: "market", step, order: o.id };
      await db.run("INSERT INTO messages(id,conv,sender,text,created_at,kind,meta) VALUES($1,$2,$3,$4,$5,'system',$6)", [mid, o.conversation_id, actor, text, at, JSON.stringify(meta)]);
      await db.run("UPDATE conversations SET updated_at=$1 WHERE id=$2", [at, o.conversation_id]);
      const msg = { id: mid, conv: o.conversation_id, from: actor, kind: "system", at, text, meta, replyTo: null, expiresAt: null, deleted: false, reactions: [] };
      for (const uid of [o.buyer_id, o.seller_id]) realtime?.send?.(uid, "chat", { type: "message", message: msg });
    } catch (e) { logger.warn?.("market-v6 chat note failed", { err: e.message }); }
  }

  /* ======================= trust tiers ======================= */
  async function tiers(ids) {
    const list = [...new Set(ids.filter(Boolean))], out = new Map();
    if (!list.length) return out;
    const since = nowIso(Date.now() - 180 * DAY);
    const sales = new Map((await db.all(`SELECT seller_id, COUNT(*) AS n FROM market_orders WHERE status='completed' AND seller_id IN (${inList(list)}) GROUP BY seller_id`, list)).map((r) => [r.seller_id, Number(r.n)]));
    const rev = new Map((await db.all(`SELECT seller_id, COUNT(*) AS n, AVG(rating*1.0) AS a FROM market_reviews WHERE hidden=0 AND seller_id IN (${inList(list)}) GROUP BY seller_id`, list)).map((r) => [r.seller_id, { n: Number(r.n), a: Number(r.a) || 0 }]));
    const lost = new Map((await db.all(`SELECT seller_id, COUNT(*) AS n FROM market_disputes WHERE resolution='refund_buyer' AND created_at >= $${list.length + 1} AND seller_id IN (${inList(list)}) GROUP BY seller_id`, [...list, since])).map((r) => [r.seller_id, Number(r.n)]));
    const age = new Map((await db.all(`SELECT id, created_at FROM users WHERE id IN (${inList(list)})`, list)).map((r) => [r.id, Math.floor((Date.now() - Date.parse(iso(r.created_at))) / DAY)]));
    for (const s of list) {
      const st = { orders: sales.get(s) || 0, reviews: rev.get(s)?.n || 0, avg: Math.round((rev.get(s)?.a || 0) * 10) / 10, age: age.get(s) || 0, lost: lost.get(s) || 0 };
      const meets = (t) => st.orders >= t.orders && st.reviews >= t.reviews && (st.reviews ? st.avg >= t.avg : t.reviews === 0) && st.age >= t.age && st.lost <= t.lost;
      const t = TIERS.find(meets) || null;
      out.set(s, { tier: t ? t.id : null, label: t ? t.label : null, stats: st, meets });
    }
    return out;
  }
  const tierClient = (x) => (x?.tier ? { id: x.tier, label: x.label } : null);
  function progress(x) {
    const i = x.tier ? TIERS.findIndex((t) => t.id === x.tier) : TIERS.length;
    const next = i > 0 ? TIERS[i - 1] : null;
    if (!next) return { next: null, todo: [] };
    const s = x.stats, todo = [];
    if (s.orders < next.orders) todo.push(`${next.orders - s.orders} طلب مكتمل إضافي`);
    if (s.reviews < next.reviews) todo.push(`${next.reviews - s.reviews} تقييم إضافي`);
    if (s.reviews && s.avg < next.avg) todo.push(`متوسط تقييم ${next.avg} أو أعلى`);
    if (s.age < next.age) todo.push(`حساب عمره ${next.age} يوماً (باقي ${next.age - s.age})`);
    if (s.lost > next.lost) todo.push("بدون نزاعات خاسرة في آخر 180 يوماً");
    return { next: { id: next.id, label: next.label }, todo, stats: s };
  }

  /* ======================= order: timeline, preparing, reorder, invoice ======================= */
  async function orderExtras(user, oid) {
    const o = await orderOr404(user, oid), role = roleOf(o, user);
    const p = await db.get("SELECT * FROM market_order_progress WHERE order_id=$1", [o.id]);
    const l = await M().getListing(o.listing_id);
    const digital = l?.delivery === "digital" || l?.kind === "digital";
    const paidAt = iso(o.paid_at), prepAt = iso(p?.preparing_at), shipAt = iso(o.shipped_at), arrAt = iso(o.delivered_at) || iso(o.completed_at);
    const reached = { paid: !!paidAt || !NOT_SALE.includes(o.status), preparing: !!prepAt || !!shipAt || !!arrAt, shipped: !!shipAt || !!arrAt, arrived: !!arrAt || o.status === "completed" };
    const steps = (digital ? [["paid", "مدفوع", paidAt], ["arrived", "سُلّم", arrAt || paidAt]] : [["paid", "مدفوع", paidAt], ["preparing", "تجهيز", prepAt], ["shipped", "شُحن", shipAt], ["arrived", "وصل", arrAt]])
      .map(([k, label, at]) => ({ key: k, label, at: at || null, done: digital && k === "arrived" ? reached.paid : reached[k] }));
    const cur = steps.findIndex((s) => !s.done);
    const ret = await db.get("SELECT * FROM market_returns WHERE order_id=$1", [o.id]);
    const elig = returnEligible(o);
    const tracking = (() => { const C = ctx.services.marketPlus?.CARRIERS || {}; if (!o.tracking) return null; const m = /^([a-z]+):(.+)$/.exec(o.tracking), k = m && C[m[1]] ? m[1] : null, n = k ? m[2] : o.tracking; return { carrier: k, carrierName: k ? C[k][0] : null, number: n, url: k && C[k][1] ? C[k][1](n) : null }; })();
    return {
      role, status: o.status, ended: ["cancelled", "refunded"].includes(o.status) ? o.status : null, digital,
      timeline: steps.map((s, i) => ({ ...s, current: i === cur && !["cancelled", "refunded"].includes(o.status) })),
      preparingAt: prepAt, canPrepare: role === "seller" && o.status === "paid_held" && !prepAt && !digital,
      tracking, conversationId: o.conversation_id || null,
      returnRequest: ret ? await returnClient(ret, user) : null, canReturn: role === "buyer" && elig.ok && (!ret || ret.status === "cancelled"), returnWhy: role === "buyer" && !elig.ok ? elig.why : null, returnDays: RETURN_DAYS,
      canReorder: role === "buyer" && !!l && l.status === "active", invoice: !NOT_SALE.includes(o.status),
      replies: role === "seller" ? parseArr((await db.get("SELECT replies FROM market_stores WHERE user_id=$1", [o.seller_id]).catch(() => null))?.replies).filter((x) => typeof x === "string").slice(0, 12) : []
    };
  }
  async function markPreparing(user, oid, b) {
    const o = await orderOr404(user, oid);
    if (o.seller_id !== user.id) throw E.forbid("للبائع فقط");
    if (o.status !== "paid_held") throw fail(409, "order_state", "التجهيز يبدأ بعد الدفع وقبل الشحن");
    const at = nowIso(), note = one(b.note, 140) || null;
    // v2.212 (M5): one atomic claim — of two concurrent clicks exactly one sets preparing_at (and logs + notifies); the other changes nothing
    const won = await db.tx(async (t) => {
      const r = await t.run("INSERT INTO market_order_progress(order_id,preparing_at,note,updated_at) VALUES($1,$2,$3,$2) ON CONFLICT (order_id) DO UPDATE SET preparing_at=$2, note=$3, updated_at=$2 WHERE market_order_progress.preparing_at IS NULL", [o.id, at, note]);
      if (!r.changes) return false;
      const cur = await t.get("SELECT status FROM market_orders WHERE id=$1", [o.id]);
      if (cur?.status !== "paid_held") throw fail(409, "order_state", "التجهيز يبدأ بعد الدفع وقبل الشحن");
      await ctx.services.marketOrders?.record(t, o, { kind: "preparing", actor: user.id, reason: note });
      return true;
    });
    if (!won) return orderExtras(user, oid);
    await chatNote(o, "preparing", "بدأ البائع تجهيز الطلب" + (note ? `: ${note}` : ""), user.id);
    await notify(o.buyer_id, "market_order_preparing", { actor: user.id, ref: o.id });
    return orderExtras(user, oid);
  }
  async function reorder(user, oid) {
    const o = await orderOr404(user, oid);
    if (o.buyer_id !== user.id) throw E.forbid("للمشتري فقط");
    const l = await M().getListing(o.listing_id);
    if (!l || l.status !== "active") throw fail(409, "unavailable", "المنتج غير متاح الآن");
    const v5 = ctx.services.marketV5;
    if (!v5?.addToCart) throw fail(503, "unavailable", "السلة غير متاحة الآن");
    const meta = await db.get("SELECT variant_id FROM market_order_meta WHERE order_id=$1", [o.id]).catch(() => null);
    let variantId = meta?.variant_id || undefined;
    if (variantId && !(await db.get("SELECT 1 AS x FROM market_variants WHERE id=$1 AND listing_id=$2", [variantId, l.id]))) variantId = undefined;
    const r = await v5.addToCart(user, { listingId: l.id, variantId, qty: Number(o.qty) || 1 });
    return { ...r, listingId: l.id };
  }
  async function invoice(user, oid) {
    const o = await orderOr404(user, oid);
    if (NOT_SALE.includes(o.status)) throw fail(409, "order_state", "الفاتورة بعد الدفع");
    const us = new Map((await db.all("SELECT id, handle, name FROM users WHERE id IN ($1,$2)", [o.buyer_id, o.seller_id])).map((u) => [u.id, u]));
    const meta = await db.get("SELECT variant_label, ship_to FROM market_order_meta WHERE order_id=$1", [o.id]).catch(() => null);
    const ship = parseObj(meta?.ship_to);
    const issued = iso(o.paid_at) || iso(o.created_at);
    const st = await db.get("SELECT tagline FROM market_stores WHERE user_id=$1", [o.seller_id]).catch(() => null);
    return {
      number: `INV-${issued.slice(0, 10).replace(/-/g, "")}-${String(o.id).slice(-6).toUpperCase()}`, issuedAt: issued, orderId: o.id, status: o.status,
      seller: { ...brief(us.get(o.seller_id)), tagline: st?.tagline || "" }, buyer: brief(us.get(o.buyer_id)),
      lines: [{ title: o.title, variant: meta?.variant_label || null, qty: Number(o.qty), unitPrice: pi(o.unit_price), total: pi(o.total) }],
      subtotal: pi(o.total), fee: pi(o.fee), total: pi(o.total), currency: "Pi",
      shipTo: ship && ship.city ? { name: one(ship.name, 80), city: one(ship.city, 60), district: one(ship.district, 60), street: one(ship.street, 120) } : null,
      note: "دُفع عبر الضمان في مجتمع بلس: يُحفظ المبلغ حتى يؤكد المشتري الاستلام."
    };
  }

  /* ======================= returns (records only) ======================= */
  function returnEligible(o) {
    if (o.status === "disputed") return { ok: false, why: "على الطلب نزاع مفتوح، تابعه من صفحة النزاع" };
    // v2.212 (H2, option «أ»): a completed order's money has been released to the seller, so no new return is opened through the app
    // (existing return records stay exactly as they are)
    if (o.status === "completed") return { ok: false, code: "completed", why: "اكتمل هذا الطلب وحُرّر المبلغ للبائع، لذلك لا يمكن طلب استرجاع عبر التطبيق. تواصل مع البائع مباشرة من محادثة الطلب." };
    if (o.status !== "delivered") return { ok: false, why: "تقدر تطلب الاسترجاع بعد وصول الطلب" };
    const at = Date.parse(iso(o.delivered_at) || iso(o.completed_at) || iso(o.updated_at));
    if (Date.now() - at > RETURN_DAYS * DAY) return { ok: false, why: `مضى أكثر من ${RETURN_DAYS} يوماً على التسليم` };
    return { ok: true };
  }
  async function mediaOf(ids) {
    const list = [...new Set(ids.filter((x) => typeof x === "string" && x))];
    if (!list.length) return new Map();
    const rows = await db.all(`SELECT id, owner, kind, storage_key, variants FROM media WHERE id IN (${inList(list)})`, list);
    return new Map(rows.map((r) => { const v = parseObj(r.variants); const url = v.original || "/media/" + r.storage_key; return [r.id, { id: r.id, owner: r.owner, kind: r.kind, url, thumb: v.thumb || v.sm || url }]; }));
  }
  async function returnClient(r, viewer) {
    const mm = await mediaOf(parseArr(r.photos));
    const us = new Map((await db.all("SELECT id, handle, name, avatar FROM users WHERE id IN ($1,$2)", [r.buyer_id, r.seller_id])).map((u) => [u.id, u]));
    const role = viewer ? (viewer.id === r.seller_id ? "seller" : viewer.id === r.buyer_id ? "buyer" : "admin") : null;
    const can = [];
    if (role === "seller" && r.status === "requested") can.push("accept", "reject");
    if (role === "seller" && r.status === "sent_back") can.push("received");
    if (role === "seller" && r.status === "received") can.push("close");
    if (role === "buyer" && r.status === "requested") can.push("cancel");
    if (role === "buyer" && r.status === "accepted") can.push("sent_back");
    if (role === "admin" && RETURN_OPEN.includes(r.status)) can.push("close");
    const flow = ["requested", r.status === "rejected" ? "rejected" : "accepted", "sent_back", "received", "closed"];
    return { id: r.id, orderId: r.order_id, reason: r.reason, reasonLabel: RETURN_REASONS[r.reason] || r.reason, details: r.details || "", status: r.status, statusLabel: RETURN_STATUS[r.status] || r.status,
      photos: parseArr(r.photos).map((x) => mm.get(x)).filter(Boolean).map((m) => ({ id: m.id, url: m.url, thumb: m.thumb })), sellerNote: r.seller_note || "", adminNote: r.admin_note || "", tracking: r.tracking || "",
      steps: r.status === "cancelled" ? [] : flow.map((k) => ({ key: k, label: RETURN_STATUS[k], done: flow.indexOf(k) <= flow.indexOf(r.status) || r.status === "closed" })).slice(0, r.status === "rejected" ? 2 : 5),
      buyer: brief(us.get(r.buyer_id)), seller: brief(us.get(r.seller_id)), role, can, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) };
  }
  async function requestReturn(user, oid, b) {
    const o = await orderOr404(user, oid);
    if (o.buyer_id !== user.id) throw E.forbid("للمشتري فقط");
    const el = returnEligible(o); if (!el.ok) throw fail(409, "return_closed", el.why);
    if (!RETURN_REASONS[b.reason]) throw fail(400, "return_invalid", "اختر سبب الاسترجاع");
    const details = cut(b.details, 1000);
    if (details.length < 10) throw fail(400, "return_invalid", "اشرح المشكلة بجملة على الأقل (10 أحرف)");
    const ph = (Array.isArray(b.photos) ? b.photos : []).map(String).slice(0, 5);
    if (ph.length > 4) throw fail(400, "return_invalid", "حتى 4 صور");
    const mm = await mediaOf(ph);
    if (ph.some((x) => { const m = mm.get(x); return !m || m.owner !== user.id || m.kind !== "image"; })) throw fail(400, "return_invalid", "الصور لازم تكون من رفعك");
    const old = await db.get("SELECT * FROM market_returns WHERE order_id=$1", [o.id]), at = nowIso();
    if (old && old.status !== "cancelled") throw fail(409, "already", "عندك طلب استرجاع على هذا الطلب");
    let rid = old?.id;
    const dupe = () => fail(409, "already", "عندك طلب استرجاع على هذا الطلب");
    // v2.212 (L1): two concurrent requests → one wins, the other gets 409 (never a 500 from the UNIQUE order_id); the reopen of a cancelled
    // request is conditional too, and the event row is written in the same transaction
    await db.tx(async (t) => {
      if (old) { const r = await t.run("UPDATE market_returns SET reason=$1, details=$2, photos=$3, status='requested', seller_note=NULL, admin_note=NULL, tracking=NULL, created_at=$4, updated_at=$4 WHERE id=$5 AND status='cancelled'", [b.reason, details, JSON.stringify(ph), at, old.id]); if (!r.changes) throw dupe(); }
      else {
        rid = id("mr6");
        const r = await t.run("INSERT INTO market_returns(id,order_id,buyer_id,seller_id,reason,details,photos,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,'requested',$8,$8) ON CONFLICT (order_id) DO NOTHING", [rid, o.id, o.buyer_id, o.seller_id, b.reason, details, JSON.stringify(ph), at]);
        if (!r.changes) throw dupe();
      }
      await ctx.services.marketOrders?.record(t, o, { kind: "return_requested", actor: user.id, reason: b.reason, meta: { return: "requested" }, ikey: `return:${rid}:requested:${at}` });
    });
    await chatNote(o, "return_requested", `طلب المشتري استرجاع المنتج: ${RETURN_REASONS[b.reason]}`, user.id);
    await notify(o.seller_id, "market_return_new", { actor: user.id, ref: o.id });
    return { returnRequest: await returnClient(await db.get("SELECT * FROM market_returns WHERE id=$1", [rid]), user) };
  }
  async function actReturn(user, rid, b) {
    const r = await db.get("SELECT * FROM market_returns WHERE id=$1", [str(rid)]);
    if (!r || (r.buyer_id !== user.id && r.seller_id !== user.id && !isAdmin(user))) throw E.nf("طلب الاسترجاع غير موجود");
    const cur = await returnClient(r, user), a = String(b.action || "");
    if (!cur.can.includes(a)) throw fail(409, "return_state", "هذا الإجراء غير متاح الآن");
    const to = { accept: "accepted", reject: "rejected", received: "received", close: "closed", cancel: "cancelled", sent_back: "sent_back" }[a];
    const note = cut(b.note, 500) || null, at = nowIso();
    if (a === "reject" && !note) throw fail(400, "return_invalid", "اكتب سبب الرفض للمشتري");
    const sets = { status: to, updated_at: at };
    if (["accept", "reject", "received"].includes(a) && note) sets.seller_note = note;
    if (cur.role === "admin") sets.admin_note = note;
    if (a === "sent_back") sets.tracking = one(b.tracking, 60).replace(/[^\w\- ]/g, "") || null;
    const keys = Object.keys(sets);
    // conditional on the status just read: of two concurrent actions (the seller's «received», a staff «close») exactly one wins, the other gets 409
    const upd = (t) => t.run(`UPDATE market_returns SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(", ")} WHERE id=$${keys.length + 1} AND status=$${keys.length + 2}`, [...keys.map((k) => sets[k]), r.id, r.status]);
    const stale = () => fail(409, "return_state", "تغيّرت حالة الطلب، حدّث الصفحة");
    // v2.212 (M2): the return step goes to the order history in the same transaction (ikey: this return, this step, from this status)
    const logRet = (t) => ctx.services.marketOrders?.record(t, r.order_id, { kind: "return_" + to, actor: user.id, reason: note, meta: { return: to, ...(sets.tracking ? { tracking: sets.tracking } : {}) }, ikey: `return:${r.id}:${r.status}>${to}:${r.updated_at}` });
    const stock = ctx.services.marketStock;
    if (to === "received" && stock) {
      // v2.211 (M5-4): «received» and its proof (a return_received stock move, kept after a later close) are saved in ONE transaction:
      // if the move cannot be written the status change is rolled back, so «received» never exists without its proof
      await stock.tx(async (t) => {
        const res = await upd(t);
        if (!res?.changes) throw stale();
        const ord = await t.get("SELECT * FROM market_orders WHERE id=$1", [r.order_id]);
        if (ord) await stock.returnReceivedIn(t, ord, user.id);
        await logRet(t);
      });
    } else {
      await db.tx(async (t) => { const res = await upd(t); if (!res?.changes) throw stale(); await logRet(t); });
    }
    const o = await db.get("SELECT * FROM market_orders WHERE id=$1", [r.order_id]);
    if (o) await chatNote(o, "return_" + to, `طلب الاسترجاع: ${RETURN_STATUS[to]}`, user.id);
    for (const uid of [r.buyer_id, r.seller_id]) if (uid !== user.id) await notify(uid, "market_return_update", { actor: user.id, ref: r.order_id });
    return { returnRequest: await returnClient(await db.get("SELECT * FROM market_returns WHERE id=$1", [r.id]), user) };
  }
  async function listReturns(user, q, admin) {
    const open = q.status !== "all";
    const where = [], args = [];
    if (!admin) { args.push(user.id); where.push(q.role === "buyer" ? "buyer_id=$1" : "seller_id=$1"); }
    if (open) where.push(`status IN (${RETURN_OPEN.map((s) => `'${s}'`).join(",")})`);
    const rows = await db.all(`SELECT * FROM market_returns ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY updated_at DESC LIMIT 100`, args);
    const titles = new Map(rows.length ? (await db.all(`SELECT id, title FROM market_orders WHERE id IN (${inList(rows.map((r) => r.order_id))})`, rows.map((r) => r.order_id))).map((x) => [x.id, x.title]) : []);
    const items = [];
    for (const r of rows) items.push({ ...(await returnClient(r, user)), title: titles.get(r.order_id) || "" });
    return { items, reasons: RETURN_REASONS };
  }

  /* ======================= product + store trust extras, report ======================= */
  async function policiesOf(uid) {
    try { const d = await ctx.services.marketStore.designOf(uid); const p = d.policies || {}; return { shipping: p.shipping || "", returns: p.returns || "", warranty: p.warranty || "", other: p.other || "" }; }
    catch { return { shipping: "", returns: "", warranty: "", other: "" }; }
  }
  async function followInfo(viewer, sid) {
    const n = await db.get("SELECT COUNT(*) AS n FROM market_follows WHERE seller_id=$1", [sid]);
    const f = viewer ? await db.get("SELECT 1 AS x FROM market_follows WHERE user_id=$1 AND seller_id=$2", [viewer.id, sid]) : null;
    return { followers: Number(n?.n || 0), following: !!f };
  }
  async function listingExtras(viewer, lid) {
    const l = await listingOr404(lid), mine = viewer?.id === l.seller_id;
    const t = (await tiers([l.seller_id])).get(l.seller_id);
    const s = await db.get("SELECT id, handle, name FROM users WHERE id=$1", [l.seller_id]);
    const sch = mine ? await db.get("SELECT publish_at FROM market_schedule WHERE listing_id=$1", [l.id]) : null;
    const reported = viewer && !mine ? !!(await db.get("SELECT 1 AS x FROM reports WHERE target=$1 AND by_user=$2", [l.id, viewer.id])) : false;
    return { seller: { id: s?.id, handle: s?.handle, name: s?.name }, tier: tierClient(t), policies: await policiesOf(l.seller_id), ...(await followInfo(viewer, l.seller_id)), mine, reported,
      returnDays: RETURN_DAYS, scheduledAt: sch ? iso(sch.publish_at) : null, reportReasons: REPORT_REASONS };
  }
  async function storeExtras(viewer, handle) {
    const u = await db.get("SELECT id, handle, name, status FROM users WHERE handle=$1", [String(handle || "").replace(/^@/, "")]);
    if (!u || u.status !== "active") throw E.nf("المتجر غير موجود");
    const mine = viewer?.id === u.id, t = (await tiers([u.id])).get(u.id);
    const p = await db.get("SELECT * FROM market_store_profile WHERE user_id=$1", [u.id]);
    const reported = viewer && !mine ? !!(await db.get("SELECT 1 AS x FROM reports WHERE target=$1 AND by_user=$2", [u.id, viewer.id])) : false;
    return { sellerId: u.id, handle: u.handle, name: u.name, mine, tier: tierClient(t), ...(mine ? { tierProgress: progress(t) } : {}), policies: await policiesOf(u.id),
      story: p?.story || "", founded: p?.founded ? Number(p.founded) : null, city: p?.city || "", slug: p?.slug || null, shortPath: p?.slug ? "/s/" + encodeURIComponent(p.slug) : null,
      ...(await followInfo(viewer, u.id)), reported, reportReasons: REPORT_REASONS };
  }
  async function report(user, b) {
    hit("report", user.id);
    const kind = b.kind === "store" ? "store" : b.kind === "listing" ? "listing" : null;
    if (!kind) throw fail(400, "report_invalid", "نوع البلاغ غير معروف");
    if (!REPORT_REASONS[b.reason]) throw fail(400, "report_invalid", "اختر سبب البلاغ");
    const details = one(b.details, 300);
    let target, label;
    if (kind === "listing") { const l = await listingOr404(b.id); if (l.seller_id === user.id) throw fail(400, "self", "ما تقدر تبلّغ عن منتجك"); target = l.id; label = "منتج في السوق: " + one(l.title, 60); }
    else { const u = await db.get("SELECT id, handle FROM users WHERE id=$1 OR handle=$2", [String(b.id || ""), String(b.id || "").replace(/^@/, "")]); if (!u) throw E.nf("المتجر غير موجود"); if (u.id === user.id) throw fail(400, "self", "ما تقدر تبلّغ عن متجرك"); target = u.id; label = "متجر في السوق @" + u.handle; }
    if (await db.get("SELECT 1 AS x FROM reports WHERE target=$1 AND by_user=$2", [target, user.id])) throw fail(409, "already", "سبق أن أبلغت عن هذا، والفريق يراجعه");
    const rid = id("r"), at = nowIso();
    await db.run("INSERT INTO reports(id,target,kind,reason,by_user,status,created_at) VALUES($1,$2,$3,$4,$5,'open',$6)", [rid, target, kind === "listing" ? "listing" : "user", `${label} — ${REPORT_REASONS[b.reason]}${details ? ": " + details : ""}`.slice(0, 200), user.id, at]);
    try { await ctx.audit?.("REPORT_CREATED", target, `market ${kind}: ${b.reason}`, user.id); } catch { /* audit is best effort */ }
    bus.emit("REPORT_CREATED", { report: rid, target, actor: user.id });
    return { ok: true, id: rid, note: "وصل بلاغك، وسيراجعه فريق الإشراف. شكراً لأنك تحمي السوق." };
  }

  /* ======================= store profile: story + short link ======================= */
  function slugOf(v) {
    const s = String(v ?? "").normalize("NFC").trim().toLowerCase().replace(/\u0640/g, "").replace(/[\s_]+/g, "-").replace(/[^\p{L}\p{N}-]/gu, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
    return s;
  }
  async function saveProfile(user, b) {
    if (await M().isMinor(user.id)) throw fail(403, "minor_restricted", "البيع والشراء في السوق غير متاحين لمن هم دون ١٨ سنة");
    const old = await db.get("SELECT * FROM market_store_profile WHERE user_id=$1", [user.id]) || {};
    const has = (k) => b[k] !== undefined;
    const v = { story: has("story") ? cut(b.story, 2000) || null : old.story || null, city: has("city") ? one(b.city, 40) || null : old.city || null, founded: old.founded ?? null, slug: old.slug ?? null };
    if (has("founded")) {
      const y = b.founded === null || b.founded === "" ? null : Number(b.founded);
      if (y !== null && !(Number.isInteger(y) && y >= 1950 && y <= new Date().getUTCFullYear())) throw fail(400, "profile_invalid", "سنة التأسيس غير صحيحة");
      v.founded = y;
    }
    if (has("slug")) {
      const s = slugOf(b.slug);
      if (!s) v.slug = null;
      else {
        const n = [...s].length;
        if (n < 3 || n > 40) throw fail(400, "slug_invalid", "الرابط المختصر من 3 إلى 40 حرفاً (عربي أو إنجليزي أو أرقام وشرطة)");
        if (SLUG_RESERVED.has(s) || /^\d+$/.test(s)) throw fail(400, "slug_reserved", "هذا الرابط محجوز، اختر غيره");
        const taken = await db.get("SELECT user_id FROM market_store_profile WHERE slug=$1", [s]);
        if (taken && taken.user_id !== user.id) throw fail(409, "slug_taken", "هذا الرابط مستخدم لمتجر آخر");
        v.slug = s;
      }
    }
    const at = nowIso();
    await db.run("INSERT INTO market_store_profile(user_id,slug,story,founded,city,updated_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id) DO UPDATE SET slug=$2, story=$3, founded=$4, city=$5, updated_at=$6", [user.id, v.slug, v.story, v.founded, v.city, at]);
    return { profile: { story: v.story || "", founded: v.founded, city: v.city || "", slug: v.slug, shortPath: v.slug ? "/s/" + encodeURIComponent(v.slug) : null } };
  }
  async function myProfile(user) {
    const p = await db.get("SELECT * FROM market_store_profile WHERE user_id=$1", [user.id]);
    const t = (await tiers([user.id])).get(user.id);
    return { profile: { story: p?.story || "", founded: p?.founded ? Number(p.founded) : null, city: p?.city || "", slug: p?.slug || null, shortPath: p?.slug ? "/s/" + encodeURIComponent(p.slug) : null }, tier: tierClient(t), tierProgress: progress(t) };
  }
  /** GET /s/<slug> → 302 to the storefront (server side, so the link works from anywhere and costs the app bundle nothing) */
  async function ssr(req, res, url) {
    const m = /^\/s\/([^/?#]{1,160})\/?$/.exec(url.pathname);
    if (!m) return false;
    let s; try { s = slugOf(decodeURIComponent(m[1])); } catch { s = ""; }
    const p = s ? await db.get("SELECT u.handle FROM market_store_profile p JOIN users u ON u.id=p.user_id WHERE p.slug=$1 AND u.status='active'", [s]) : null;
    res.writeHead(302, { Location: p ? "/#/market/seller/" + encodeURIComponent(p.handle) : "/#/market", "Cache-Control": "no-store" });
    res.end();
    return true;
  }

  /* ======================= visits + dashboard insights ======================= */
  async function visit(req, b) {
    hit("mk_visit", req.user?.id || req.ip || "anon");
    const l = await M().getListing(str(b.listingId));
    if (!l || l.status === "removed") throw E.nf("الإعلان غير موجود");
    if (req.user?.id === l.seller_id) return { ok: true, counted: false };
    const src = SOURCES.includes(b.src) ? b.src : "other";
    await db.run("INSERT INTO market_visits(listing_id,seller_id,day,src,n) VALUES($1,$2,$3,$4,1) ON CONFLICT (listing_id, day, src) DO UPDATE SET n=market_visits.n+1", [l.id, l.seller_id, dayOf(Date.now()), src]);
    return { ok: true, counted: true };
  }
  async function insights(user, q) {
    const n = q.range === "month" ? 30 : 7;
    const today = Date.parse(dayOf(Date.now()) + "T00:00:00Z"), start = today - (n - 1) * DAY, pstart = start - n * DAY;
    const days = Array.from({ length: n }, (_, i) => dayOf(start + i * DAY));
    const orders = await db.all(`SELECT id, listing_id, title, total, qty, status, created_at FROM market_orders WHERE seller_id=$1 AND created_at >= $2 AND status NOT IN (${NOT_SALE.map((s) => `'${s}'`).join(",")}) ORDER BY created_at DESC LIMIT 5000`, [user.id, nowIso(pstart)]);
    const vis = await db.all("SELECT listing_id, day, src, n FROM market_visits WHERE seller_id=$1 AND day >= $2", [user.id, dayOf(pstart)]);
    const cur = days[0];
    const series = new Map(days.map((d) => [d, { day: d, sales: 0, orders: 0, visits: 0 }]));
    const tot = { sales: 0, orders: 0, visits: 0 }, prev = { sales: 0, orders: 0, visits: 0 }, per = new Map(), src = new Map();
    const P = (lid) => per.get(lid) || per.set(lid, { id: lid, title: "", orders: 0, sales: 0, visits: 0 }).get(lid);
    for (const o of orders) {
      const d = dayOf(iso(o.created_at)), v = pi(o.total);
      if (d < cur) { prev.sales += v; prev.orders++; continue; }
      const s = series.get(d); if (s) { s.sales += v; s.orders++; }
      tot.sales += v; tot.orders++;
      const p = P(o.listing_id); p.orders++; p.sales += v; p.title ||= o.title;
    }
    for (const x of vis) {
      const k = Number(x.n) || 0;
      if (x.day < cur) { prev.visits += k; continue; }
      const s = series.get(x.day); if (s) s.visits += k;
      tot.visits += k; P(x.listing_id).visits += k; src.set(x.src, (src.get(x.src) || 0) + k);
    }
    const missing = [...per.values()].filter((p) => !p.title).map((p) => p.id);
    if (missing.length) for (const r of await db.all(`SELECT id, title FROM market_listings WHERE id IN (${inList(missing)})`, missing)) per.get(r.id).title = r.title;
    const conv = (o, v) => (v ? Math.round((o / v) * 1000) / 10 : null);
    const r2 = (x) => Math.round(x * 100) / 100;
    const trend = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
    const srcTotal = [...src.values()].reduce((a, x) => a + x, 0);
    return {
      range: n === 30 ? "month" : "week", days: n,
      series: [...series.values()].map((s) => ({ ...s, sales: r2(s.sales), conversion: conv(s.orders, s.visits) })),
      totals: { sales: r2(tot.sales), orders: tot.orders, visits: tot.visits, conversion: conv(tot.orders, tot.visits) },
      trend: { sales: trend(tot.sales, prev.sales), orders: trend(tot.orders, prev.orders), visits: trend(tot.visits, prev.visits) },
      top: [...per.values()].filter((p) => p.orders || p.visits).sort((a, b) => b.sales - a.sales || b.orders - a.orders || b.visits - a.visits).slice(0, 5).map((p) => ({ ...p, sales: r2(p.sales), conversion: conv(p.orders, p.visits) })),
      sources: [...src.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ src: k, visits: v, pct: srcTotal ? Math.round((v / srcTotal) * 100) : 0 }))
    };
  }

  /* ======================= bulk edit + duplicate ======================= */
  async function bulk(user, b) {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].slice(0, 101);
    if (!ids.length) throw fail(400, "bulk_invalid", "اختر منتجاً واحداً على الأقل");
    if (ids.length > 100) throw fail(400, "bulk_invalid", "حتى 100 منتج في المرة");
    const action = String(b.action || "");
    if (!["price", "stock", "delete"].includes(action)) throw fail(400, "bulk_invalid", "إجراء غير معروف");
    let val = null;
    if (action === "price") {
      val = Number(b.value);
      if (b.mode === "pct") { if (!Number.isFinite(val) || val < -90 || val > 300 || val === 0) throw fail(400, "bulk_invalid", "النسبة من -90٪ إلى +300٪"); }
      else if (!(Number.isFinite(val) && val > 0)) throw fail(400, "bulk_invalid", "اكتب السعر الجديد");
    }
    if (action === "stock") { val = Number(b.value); if (!Number.isInteger(val) || val < 0 || val > 1e6) throw fail(400, "bulk_invalid", "الكمية عدد صحيح 0 أو أكثر"); }
    const done = [], failed = [];
    for (const lid of ids) {
      try {
        const l = await M().getListing(lid);
        if (!l || l.status === "removed" || l.seller_id !== user.id) throw E.nf("الإعلان غير موجود");
        if (action === "delete") {
          const at = nowIso();
          await db.run("UPDATE market_listings SET status='removed', removed_at=$1, removed_by=$2, updated_at=$1 WHERE id=$3 AND seller_id=$2", [at, user.id, l.id]);
          await db.run("DELETE FROM market_schedule WHERE listing_id=$1", [l.id]);
          await ctx.services.market.reindex?.(l.id);
        } else if (action === "price") {
          const units = b.mode === "pct" ? Math.max(1, Math.round(Number(l.price) * (1 + val / 100))) : toUnits(val);
          await M().updateListing(user, l.id, { price: pi(units) });
        } else {
          if (l.kind === "digital" || l.kind === "service") throw fail(409, "bulk_skip", "المخزون للمنتجات الملموسة فقط");
          if (await db.get("SELECT 1 AS x FROM market_variants WHERE listing_id=$1", [l.id])) throw fail(409, "bulk_skip", "مخزونه يُدار من خياراته (المقاسات والألوان)");
          // v2.211: through the stock service (conditional on the value read now, recorded as a move); new screens use /api/market/stock/bulk
          const S = ctx.services.marketStock;
          if (S) await S.tx(async (t) => { const lf = await t.get("SELECT * FROM market_listings WHERE id=$1", [l.id]); if (Number(lf.quantity) !== val) await S.apply(t, { listing: lf, kind: "adjust_set", set: val, expected: Number(lf.quantity), reason: "bulk", refType: "bulk", refId: l.id, actor: user.id, ikey: `bulk6:${l.id}:${id("b")}` }); });
          else await M().updateListing(user, l.id, { quantity: val });
          await ctx.services.market.reindex?.(l.id);
        }
        done.push(l.id);
      } catch (e) { failed.push({ id: lid, error: e.message || "تعذّر" }); }
    }
    return { action, done, failed };
  }
  async function duplicate(user, lid) {
    const l = await ownListing(user, lid);
    if (l.kind === "digital") throw fail(409, "digital", "المنتجات الرقمية تُنسخ من نموذجها الخاص");
    const title = (one(l.title, 120).slice(0, 112) + " (نسخة)").slice(0, 120);
    const r = await M().createListing(user, { kind: l.kind, title, description: l.description || "", price: pi(l.price), category: l.category, condition: l.item_condition,
      quantity: l.quantity == null ? null : Number(l.quantity), images: parseArr(l.images).map((x) => (typeof x === "string" ? x : x?.id)).filter(Boolean), location: l.location || null, delivery: l.delivery, status: "draft" });
    const nid = r.listing.id, at = nowIso();
    const S = ctx.services.marketStock;
    for (const v of await db.all("SELECT * FROM market_variants WHERE listing_id=$1 ORDER BY position", [l.id]).catch(() => [])) {
      const vid = id("mv");
      await db.run("INSERT INTO market_variants(id,listing_id,label,attrs,stock,price_delta,position,low_stock_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)", [vid, nid, v.label, v.attrs, v.stock, v.price_delta, v.position, v.low_stock_at ?? null, at]);
      if (S) await S.tx(async (t) => S.record(t, { listing: await t.get("SELECT * FROM market_listings WHERE id=$1", [nid]), variant: await t.get("SELECT * FROM market_variants WHERE id=$1", [vid]), kind: "init", delta: Number(v.stock), reason: "duplicated", refType: "listing", refId: nid, actor: user.id, ikey: `listing:${nid}:opt:${vid}` }));
    }
    if (l.low_stock_at != null) await db.run("UPDATE market_listings SET low_stock_at=$1 WHERE id=$2", [l.low_stock_at, nid]);
    return { listing: r.listing };
  }

  /* ======================= add product: AI from a photo, price suggestion, scheduling ======================= */
  const CATS = ["electronics", "fashion", "home", "books", "digital", "services", "education", "crafts", "other"];
  const imgType = (buf) => (buf[0] === 0xff && buf[1] === 0xd8 ? "jpeg" : buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP" ? "webp" : null);
  async function aiDescribe(user, b) {
    hit("store_advisor", user.id);
    const m = await db.get("SELECT id, owner, kind, mime, storage_key FROM media WHERE id=$1", [str(b.mediaId)]);
    if (!m || m.owner !== user.id || m.kind !== "image") throw fail(400, "media_invalid", "اختر صورة من صور منتجك");
    const core = ctx.aiCore;
    if (!core?.router) throw fail(409, "no_connection", NO_AI, { href: "#/aihub" });
    if (!(await core.router.resolve?.(user, "assistant").catch?.(() => null))) throw fail(409, "no_connection", NO_AI, { href: "#/aihub" }); // no linked account → the friendly hint first
    let buf = null; try { buf = await ctx.storage?.get?.(m.storage_key); } catch { buf = null; }
    const type = buf ? imgType(buf) : null;
    if (!type) throw fail(400, "media_invalid", "صيغة الصورة غير مدعومة للذكاء (JPEG أو PNG أو WebP)");
    const row = { id: m.id, kind: "image", type, mime: "image/" + type, name: "product-photo", size: buf.length, storage_key: m.storage_key };
    const prompt = "هذه صورة منتج يبيعه عضو في سوق مجتمع بلس (سوق عربي). اكتب بالعربية الفصحى البسيطة: عنواناً جذاباً واضحاً (حتى 80 حرفاً) بلا مبالغة ولا رموز تعبيرية، " +
      "ووصفاً صادقاً (3 إلى 5 أسطر) يذكر ما يظهر في الصورة فقط: النوع، اللون، الخامة إن كانت واضحة، والحالة الظاهرة، ولا تخترع مواصفات أو ماركة غير ظاهرة. " +
      `واختر الفئة من: ${CATS.join(", ")}، والحالة new أو used. أعد JSON فقط: {"title": "", "description": "", "category": "", "condition": ""}`;
    let out;
    try { out = await core.router.complete(user, { feature: "assistant", messages: [{ role: "user", content: prompt }], attachments: [row], maxTokens: 700, json: true }); }
    catch (e) {
      if (e?.status === 429) throw e;
      const code = e?.code || "ai_failed";
      if (["no_connection", "needs_relink", "plus_required", "ai_plus_required"].includes(code)) throw fail(409, code === "needs_relink" ? code : "no_connection", code === "needs_relink" ? e.message : NO_AI, { href: e?.details?.href || "#/aihub" });
      if (code === "vault_not_configured" || code === "plus_required") throw fail(e.status || 409, code, e.message, e?.details);
      if (/^image_/.test(code)) throw fail(409, code, "النموذج المختار في حسابك لا يقرأ الصور. اختر نموذجاً يدعم الصور من مركز الذكاء", { href: "#/aihub" });
      throw fail(e?.status && e.status < 500 ? e.status : 502, code, e?.message || "تعذّر الوصول لمزوّد الذكاء");
    }
    const j = AL.parseJson(out?.text || "") || {};
    const title = one(j.title, 120), description = cut(j.description, 1500);
    if (title.length < 3) throw fail(502, "ai_empty", "ما قدر النموذج يوصف الصورة، جرّب صورة أوضح");
    return { title, description, category: CATS.includes(j.category) ? j.category : null, condition: ["new", "used"].includes(j.condition) ? j.condition : null, model: out.model || null };
  }
  const words = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).map((w) => (w.length > 3 ? w.replace(/^ال/, "") : w)).filter((w) => w.length > 1);
  async function priceSuggest(user, q) {
    const cat = CATS.includes(q.category) ? q.category : null, cond = ["new", "used"].includes(q.condition) ? q.condition : null, mine = new Set(words(q.title));
    const args = [String(q.exclude || "").slice(0, 64)], where = ["l.status IN ('active','sold_out')", "l.id<>$1", "l.kind<>'digital'"];
    if (cat) { args.push(cat); where.push(`l.category=$${args.length}`); }
    const rows = await db.all(`SELECT l.id, l.title, l.price, l.item_condition FROM market_listings l WHERE ${where.join(" AND ")} ORDER BY l.created_at DESC LIMIT 400`, args);
    const scored = rows.map((r) => ({ r, s: words(r.title).filter((w) => mine.has(w)).length }));
    let pool = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.r), basis = "similar";
    if (pool.length < 3) { pool = cat ? rows : []; basis = "category"; }
    if (cond && pool.filter((r) => r.item_condition === cond).length >= 3) pool = pool.filter((r) => r.item_condition === cond);
    pool = pool.slice(0, 60);
    if (pool.length < 3) return { n: pool.length, none: true };
    const ps = pool.map((r) => Number(r.price)).sort((a, b) => a - b), at = (f) => ps[Math.min(ps.length - 1, Math.max(0, Math.round(f * (ps.length - 1))))];
    const r2 = (u) => Math.round(pi(u) * 100) / 100 || pi(u);
    return { n: pool.length, basis, low: r2(at(0.25)), mid: r2(at(0.5)), high: r2(at(0.75)), examples: pool.slice(0, 3).map((r) => ({ id: r.id, title: r.title, price: pi(r.price) })) };
  }
  async function schedule(user, lid, b) {
    const l = await ownListing(user, lid);
    if (l.status !== "draft") throw fail(409, "not_draft", "الجدولة للمسودات فقط");
    const t = Date.parse(String(b.at || ""));
    if (!Number.isFinite(t)) throw fail(400, "schedule_invalid", "اختر وقت النشر");
    if (t < Date.now() + 4 * MIN) throw fail(400, "schedule_invalid", "اختر وقتاً بعد 5 دقائق على الأقل");
    if (t > Date.now() + 60 * DAY) throw fail(400, "schedule_invalid", "الجدولة حتى 60 يوماً");
    await db.run("INSERT INTO market_schedule(listing_id,seller_id,publish_at,created_at) VALUES($1,$2,$3,$4) ON CONFLICT (listing_id) DO UPDATE SET publish_at=$3", [l.id, user.id, nowIso(t), nowIso()]);
    return { listingId: l.id, publishAt: nowIso(t) };
  }
  async function unschedule(user, lid) { const l = await ownListing(user, lid); await db.run("DELETE FROM market_schedule WHERE listing_id=$1", [l.id]); return { ok: true }; }
  async function mySchedule(user) {
    const rows = await db.all("SELECT s.listing_id, s.publish_at, l.title FROM market_schedule s JOIN market_listings l ON l.id=s.listing_id WHERE s.seller_id=$1 AND l.status='draft' ORDER BY s.publish_at LIMIT 50", [user.id]);
    return { items: rows.map((r) => ({ listingId: r.listing_id, title: r.title, publishAt: iso(r.publish_at) })) };
  }
  async function publishDue(t = Date.now()) {
    const due = await db.all("SELECT * FROM market_schedule WHERE publish_at <= $1 ORDER BY publish_at LIMIT 50", [nowIso(t)]);
    let n = 0;
    for (const s of due) {
      await db.run("DELETE FROM market_schedule WHERE listing_id=$1", [s.listing_id]);
      try {
        const l = await M().getListing(s.listing_id);
        if (!l || l.status !== "draft") continue;
        const u = await db.get("SELECT * FROM users WHERE id=$1 AND status='active'", [l.seller_id]);
        if (!u) continue;
        const r = await M().updateListing(u, l.id, { status: "active" });
        n++;
        await notify(u.id, "mkt_sched_live", { ref: l.id });
        if (r?.listing?.status === "active") for (const f of await db.all("SELECT user_id FROM market_follows WHERE seller_id=$1 LIMIT 1000", [u.id])) await notify(f.user_id, "mkt_store_new", { actor: u.id, ref: l.id });
      } catch (e) { logger.warn?.("market-v6 scheduled publish failed", { listing: s.listing_id, err: e.message }); }
    }
    return n;
  }
  bus.on("MARKET_LISTING_UPDATED", safe(async (e) => { if (e.oldStatus === "draft") { const l = await M().getListing(e.listing); if (l && l.status !== "draft") await db.run("DELETE FROM market_schedule WHERE listing_id=$1", [l.id]); } }));

  /* ======================= routes ======================= */
  const V6 = "/api/market/v6";
  const admin = (f) => A(async (req) => { if (!isAdmin(req.user)) throw E.forbid("للمشرف فقط"); return f(req); });
  R.get(`${V6}/orders/:id`, A(async (req) => orderExtras(req.user, req.params.id)));
  R.post(`${V6}/orders/:id/preparing`, A(async (req) => markPreparing(req.user, req.params.id, body(req))));
  R.post(`${V6}/orders/:id/reorder`, A(async (req) => reorder(req.user, req.params.id)));
  R.get(`${V6}/orders/:id/invoice`, A(async (req) => invoice(req.user, req.params.id)));
  R.post(`${V6}/orders/:id/return`, A(async (req) => requestReturn(req.user, req.params.id, body(req))));
  R.post(`${V6}/returns/:id`, A(async (req) => actReturn(req.user, req.params.id, body(req))));
  R.get(`${V6}/returns`, A(async (req) => listReturns(req.user, req.query || {}, false)));
  R.get(`${V6}/listing/:id`, async (req) => listingExtras(req.user || null, req.params.id));
  R.get(`${V6}/store/me`, A(async (req) => myProfile(req.user)));
  R.put(`${V6}/store/me`, A(async (req) => saveProfile(req.user, body(req))));
  R.get(`${V6}/store/:handle`, async (req) => storeExtras(req.user || null, req.params.handle));
  R.post(`${V6}/report`, A(async (req) => report(req.user, body(req))));
  R.post(`${V6}/visit`, async (req) => visit(req, body(req)));
  R.get(`${V6}/insights`, A(async (req) => insights(req.user, req.query || {})));
  R.post(`${V6}/listings/bulk`, A(async (req) => bulk(req.user, body(req))));
  R.post(`${V6}/listings/:id/duplicate`, A(async (req) => duplicate(req.user, req.params.id)));
  R.post(`${V6}/listings/:id/schedule`, A(async (req) => schedule(req.user, req.params.id, body(req))));
  R.del(`${V6}/listings/:id/schedule`, A(async (req) => unschedule(req.user, req.params.id)));
  R.get(`${V6}/schedule`, A(async (req) => { await publishDue(); return mySchedule(req.user); }));
  R.post(`${V6}/ai/describe`, A(async (req) => aiDescribe(req.user, body(req))));
  R.get(`${V6}/price-suggest`, A(async (req) => priceSuggest(req.user, req.query || {})));
  R.get("/api/admin/market/returns", admin(async (req) => listReturns(req.user, req.query || {}, true)));
  R.post("/api/admin/market/returns/:id", admin(async (req) => actReturn(req.user, req.params.id, body(req))));

  /* v2.209 «M5-2»: the seller's own cards carry scheduledAt + variantCount (read-only, two batched queries per list, never per card;
   * other viewers' cards are untouched) so «منتجاتي» can filter «مجدول» and show the options count without extra calls */
  async function ownerExtras(out, rows, viewer) {
    const mine = viewer ? out.filter((c) => c.mine) : [];
    if (!mine.length) return;
    const ids = mine.map((c) => c.id);
    const sch = new Map((await db.all(`SELECT listing_id, publish_at FROM market_schedule WHERE seller_id=$1 AND listing_id IN (${inList(ids, 2)})`, [viewer.id, ...ids]).catch(() => [])).map((r) => [r.listing_id, r.publish_at]));
    // one variants query for the list: the options count and (v2.211) the same stock state as the inventory (threshold per product / option)
    const vrows = await db.all(`SELECT listing_id, stock, low_stock_at FROM market_variants WHERE listing_id IN (${inList(ids)})`, ids).catch(() => []);
    const vc = new Map(); for (const v of vrows) { if (!vc.has(v.listing_id)) vc.set(v.listing_id, []); vc.get(v.listing_id).push(v); }
    const S = ctx.services.marketStock, rm = new Map(rows.map((r) => [r.id, r]));
    for (const c of mine) {
      const at = sch.get(c.id); c.scheduledAt = at && c.status === "draft" ? iso(at) : null; c.variantCount = (vc.get(c.id) || []).length;
      const r = rm.get(c.id);
      if (S && r && c.kind === "product" && c.quantity != null) c.stock = S.cardState(r, vc.get(c.id) || []);
    }
  }
  M().hooks.decorate.push(ownerExtras);

  /* v2.210 «M5-3 · الرئيسية في لوحة البائع»: ONE read-only call for the seller's home tab. Only the caller's own rows (seller_id =
   * req.user.id in every query), days in Asia/Riyadh (UTC+3 all year, no DST) — for this endpoint only: insights / store stats and
   * the «الأداء» tab keep their own days. Money comes from the escrow rows and the ledger, never recomputed from a percentage:
   *   paid order   = an order with its market_escrow row (written only when the Pi payment completed: unpaid / cancelled-before-
   *                  payment orders never have one; one row per order, so nothing is counted twice)
   *   gross        = Σ escrow.amount of the period's paid orders (period = paid_at, Riyadh days)
   *   refunds      = Σ escrow.buyer_amount of refunded (full) and split (partial) escrows
   *   fees         = the platform:fees line of each settlement journal (released / split); feesPending = escrow.fee of held orders
   *   net          = gross − refunds − fees − feesPending  ( = released + held after its fee: escrow is part of net, never deducted twice)
   *   released     = Σ escrow.seller_amount (what the settlement journals credited to seller:<id>:earnings)
   * What can be withdrawn is the finance statement's business (#/finance), not this card's. No write, no table, no migration. */
  const RIY = 3 * 3600e3;
  const rDay = (ms) => new Date(ms + RIY).toISOString().slice(0, 10);
  const rStart = (d) => new Date(Date.parse(d + "T00:00:00Z") - RIY).toISOString();
  const addD = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
  const clockMs = () => { const f = ctx.config?.marketOpts?.now; return f ? +new Date(f()) : Date.now(); };
  const U7 = (u) => Math.round(Number(u) || 0);
  const N = (r) => Number(r?.n) || 0;
  async function sellerHome(user, q) {
    const key = ["today", "week", "month"].includes(q.range) ? q.range : "week", n = { today: 1, week: 7, month: 30 }[key];
    const now = clockMs(), today = rDay(now), first = addD(today, -(n - 1)), pfirst = addD(first, -n);
    const from = rStart(first), to = rStart(addD(today, 1)), pfrom = rStart(pfirst), uid = user.id;
    const rows = await db.all(`SELECT o.id, o.paid_at, e.amount, e.fee, e.buyer_amount, e.seller_amount, e.state, e.settle_journal, lf.credit AS lfee
      FROM market_orders o JOIN market_escrow e ON e.order_id = o.id LEFT JOIN ledger_entries lf ON lf.journal_id = e.settle_journal AND lf.account = 'platform:fees'
      WHERE o.seller_id = $1 AND o.paid_at >= $2 AND o.paid_at < $3`, [uid, pfrom, to]);
    const z = () => ({ orders: 0, gross: 0, refunds: 0, refundsFull: 0, refundsPartial: 0, fees: 0, feesPending: 0, released: 0, held: 0, heldNet: 0 });
    const cur = z(), prev = z(), byDay = new Map();
    for (const r of rows) {
      const at = iso(r.paid_at), f = at >= from ? cur : prev, amt = U7(r.amount);
      let net = amt;
      f.orders++; f.gross += amt;
      if (r.state === "refunded" || r.state === "split") { const b = U7(r.buyer_amount); f.refunds += b; net -= b; r.state === "refunded" ? f.refundsFull++ : f.refundsPartial++; }
      if (r.state === "released" || r.state === "split") { const fee = r.settle_journal ? U7(r.lfee) : U7(r.fee); f.fees += fee; net -= fee; f.released += U7(r.seller_amount); }
      if (r.state === "held") { const fee = U7(r.fee); f.feesPending += fee; f.held += amt; f.heldNet += amt - fee; net -= fee; }
      if (f === cur) { const d = rDay(Date.parse(at)); byDay.set(d, (byDay.get(d) || 0) + net); }
    }
    const netOf = (f) => f.gross - f.refunds - f.fees - f.feesPending;
    const money = (f) => ({ orders: f.orders, gross: pi(f.gross), refunds: pi(f.refunds), refundsFull: f.refundsFull, refundsPartial: f.refundsPartial, fees: pi(f.fees), feesPending: pi(f.feesPending), net: pi(netOf(f)), released: pi(f.released), held: pi(f.held), heldNet: pi(f.heldNet) });
    const days = Array.from({ length: n }, (_, i) => addD(first, i));
    const active = days.filter((d) => byDay.has(d)).length;
    const pn = netOf(prev), cn = netOf(cur);
    const [vis, pvis, ever, heldNow, store, design, live] = await Promise.all([
      db.get("SELECT COALESCE(SUM(n),0) AS n FROM market_visits WHERE seller_id=$1 AND day >= $2 AND day <= $3", [uid, first, today]),
      db.get("SELECT COALESCE(SUM(n),0) AS n FROM market_visits WHERE seller_id=$1 AND day >= $2 AND day < $3", [uid, pfirst, first]),
      db.get("SELECT COUNT(*) AS n FROM market_escrow e JOIN market_orders o ON o.id = e.order_id WHERE o.seller_id=$1", [uid]),
      db.get("SELECT COUNT(*) AS n, COALESCE(SUM(e.amount),0) AS a, COALESCE(SUM(e.fee),0) AS f FROM market_escrow e JOIN market_orders o ON o.id = e.order_id WHERE o.seller_id=$1 AND e.state='held'", [uid]),
      db.get("SELECT tagline, accent FROM market_stores WHERE user_id=$1", [uid]),
      ctx.services.marketStore?.designOf ? ctx.services.marketStore.designOf(uid).catch(() => null) : null,
      db.get("SELECT COUNT(*) AS n FROM market_listings WHERE seller_id=$1 AND status='active'", [uid])
    ]);
    const visits = N(vis);
    const finance = { ...money(cur), visits, conversion: visits ? Math.round((cur.orders / visits) * 1000) / 10 : null,
      trend: pn > 0 ? Math.round(((cn - pn) / pn) * 100) : null, prevOrders: prev.orders, prevVisits: N(pvis),
      series: n > 1 && active >= 2 ? days.map((d) => ({ day: d, net: pi(byDay.get(d) || 0) })) : null };
    const isNew = N(ever) === 0;
    const [attention, activity, health] = await Promise.all([homeAttention(uid, now), homeActivity(uid), ctx.services.marketStore?.score ? ctx.services.marketStore.score(user).catch(() => null) : null]);
    const pol = design?.policies || {};
    return {
      range: key, days: n, tz: "Asia/Riyadh", period: { first, last: today, from, to }, isNew,
      store: { handle: user.handle, name: user.name, vacation: !!(design?.vacation?.on && (!design.vacation.until || design.vacation.until >= today)) },
      finance, escrow: { orders: N(heldNow), amount: pi(U7(heldNow?.a)), net: pi(U7(heldNow?.a) - U7(heldNow?.f)) },
      attention, activity,
      health: health ? { score: health.score, tip: health.fixes?.[0] ? { key: health.fixes[0].key, text: health.fixes[0].text, pts: health.fixes[0].pts, go: health.fixes[0].go || "" } : null, tips: (health.fixes || []).length } : null,
      start: isNew ? { steps: [{ key: "store", done: !!store }, { key: "product", done: N(live) > 0 }, { key: "policies", done: !!(pol.shipping && pol.returns) }] } : null
    };
  }
  /* «يحتاج انتباهك»: real counts only, in the approved priority order; a zero never becomes a row */
  async function homeAttention(uid, now) {
    const today = rDay(now), t0 = rStart(today), t1 = rStart(addD(today, 1));
    const S = ctx.services.marketStock;
    const [dsp, ship, ret, off, out, low, sch, over] = await Promise.all([
      db.all("SELECT d.order_id, d.created_at FROM market_disputes d WHERE d.seller_id=$1 AND d.status='open' AND d.opened_by<>$1 ORDER BY d.created_at LIMIT 50", [uid]),
      db.get("SELECT COUNT(*) AS n, MIN(paid_at) AS at FROM market_orders WHERE seller_id=$1 AND status='paid_held'", [uid]),
      db.all("SELECT r.order_id, r.status, r.created_at, o.title FROM market_returns r LEFT JOIN market_orders o ON o.id = r.order_id WHERE r.seller_id=$1 AND r.status IN ('requested','sent_back','received') ORDER BY r.created_at LIMIT 50", [uid]),
      db.get("SELECT COUNT(*) AS n, MIN(created_at) AS at FROM market_offers WHERE seller_id=$1 AND status='pending'", [uid]),
      // v2.211: the one stock rule (market-stock LOW_SQL / OUT_SQL): the seller's threshold per product and option, default 3
      S ? db.all(`SELECT l.id, l.title, l.quantity FROM market_listings l WHERE l.seller_id=$1 AND ${S.OUT_SQL("l")} ORDER BY l.updated_at DESC LIMIT 50`, [uid])
        : db.all("SELECT id, title, quantity FROM market_listings WHERE seller_id=$1 AND kind='product' AND (status='sold_out' OR (status='active' AND quantity=0)) ORDER BY updated_at DESC LIMIT 50", [uid]),
      S ? db.all(`SELECT l.id, l.title, l.quantity FROM market_listings l WHERE l.seller_id=$1 AND ${S.LOW_SQL("l")} ORDER BY l.quantity, l.updated_at DESC LIMIT 50`, [uid])
        : db.all("SELECT id, title, quantity FROM market_listings WHERE seller_id=$1 AND kind='product' AND status='active' AND quantity IS NOT NULL AND quantity BETWEEN 1 AND 2 ORDER BY quantity, updated_at DESC LIMIT 50", [uid]),
      db.all("SELECT s.listing_id, s.publish_at, l.title FROM market_schedule s JOIN market_listings l ON l.id = s.listing_id WHERE s.seller_id=$1 AND l.seller_id=$1 AND l.status='draft' AND s.publish_at >= $2 AND s.publish_at < $3 ORDER BY s.publish_at LIMIT 50", [uid, t0, t1]),
      S ? S.oversoldOpen(uid) : []
    ]);
    const it = (l) => ({ id: l.id, title: l.title, qty: l.quantity == null ? null : Number(l.quantity) });
    const out_ = [];
    if (over.length) out_.push({ key: "oversold", n: over.length, order: over[0].order, title: over[0].title || "", short: over[0].short, since: over[0].at }); // v2.211: paid, not enough stock
    if (dsp.length) out_.push({ key: "dispute", n: dsp.length, since: iso(dsp[0].created_at), order: dsp[0].order_id });
    if (N(ship)) out_.push({ key: "ship", n: N(ship), since: iso(ship.at) });
    if (ret.length) out_.push({ key: "return", n: ret.length, since: iso(ret[0].created_at), order: ret[0].order_id, title: ret[0].title || "" });
    if (N(off)) out_.push({ key: "offer", n: N(off), since: iso(off.at) });
    if (out.length) out_.push({ key: "soldout", n: out.length, items: out.slice(0, 2).map(it) });
    if (low.length) out_.push({ key: "low", n: low.length, items: low.slice(0, 2).map(it) });
    if (sch.length) out_.push({ key: "scheduled", n: sch.length, at: iso(sch[0].publish_at), items: sch.slice(0, 2).map((s) => ({ id: s.listing_id, title: s.title })) });
    return out_;
  }
  /* «النشاط الأخير»: the store's own rows (never the notification feed, which also carries the member's purchases), one event per
   * (type, id), newest first, five */
  async function homeActivity(uid) {
    const [ord, rev, ret, off] = await Promise.all([
      db.all(`SELECT o.id, o.title, o.qty, o.total, o.paid_at, o.completed_at, o.refunded_at, o.disputed_at, e.seller_amount, e.state, u.handle FROM market_orders o
        LEFT JOIN market_escrow e ON e.order_id = o.id LEFT JOIN users u ON u.id = o.buyer_id WHERE o.seller_id=$1 AND o.paid_at IS NOT NULL ORDER BY o.updated_at DESC LIMIT 20`, [uid]),
      db.all("SELECT r.id, r.order_id, r.rating, r.created_at, u.handle FROM market_reviews r LEFT JOIN users u ON u.id = r.buyer_id WHERE r.seller_id=$1 AND r.hidden=0 ORDER BY r.created_at DESC LIMIT 5", [uid]),
      db.all("SELECT r.id, r.order_id, r.created_at, o.title FROM market_returns r LEFT JOIN market_orders o ON o.id = r.order_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 5", [uid]),
      db.all("SELECT f.id, f.listing_id, f.created_at, l.title, u.handle FROM market_offers f LEFT JOIN market_listings l ON l.id = f.listing_id LEFT JOIN users u ON u.id = f.buyer_id WHERE f.seller_id=$1 ORDER BY f.created_at DESC LIMIT 5", [uid])
    ]);
    const ev = [];
    const push = (type, id, at, x) => { if (at) ev.push({ key: `${type}:${id}`, type, at: iso(at), ...x }); };
    for (const o of ord) {
      const b = { ref: o.id, href: `#/market/orders/${encodeURIComponent(o.id)}`, title: o.title, by: o.handle || null };
      push("order_paid", o.id, o.paid_at, { ...b, qty: Number(o.qty) || 1, amount: pi(o.total) });
      if (o.completed_at) push("order_completed", o.id, o.completed_at, { ...b, amount: o.state === "released" || o.state === "split" ? pi(o.seller_amount) : null });
      if (o.refunded_at) push("order_refunded", o.id, o.refunded_at, b);
      if (o.disputed_at) push("dispute_opened", o.id, o.disputed_at, b);
    }
    for (const r of rev) push("review", r.id, r.created_at, { ref: r.order_id, href: `#/market/orders/${encodeURIComponent(r.order_id)}`, rating: Number(r.rating), by: r.handle || null });
    for (const r of ret) push("return_requested", r.id, r.created_at, { ref: r.order_id, href: `#/market/orders/${encodeURIComponent(r.order_id)}`, title: r.title || "" });
    for (const f of off) push("offer_new", f.id, f.created_at, { ref: f.listing_id, href: "#/market/sell?tab=orders&sub=offers", title: f.title || "", by: f.handle || null });
    const seen = new Set();
    return ev.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.key < b.key ? -1 : 1)).filter((e) => !seen.has(e.key) && seen.add(e.key)).slice(0, 5);
  }
  R.get(`${V6}/seller/home`, A(async (req) => sellerHome(req.user, req.query || {})));

  const jobsOn = ctx.config?.marketOpts?.jobs !== undefined ? ctx.config.marketOpts.jobs : process.env.MARKET_JOBS !== "0";
  if (jobsOn && ctx.scheduler) ctx.scheduler.every("market.schedule", MIN, () => publishDue());
  return { ssr, tiers, publishDue, slugOf, TIERS, RETURN_REASONS, SOURCES };
};
