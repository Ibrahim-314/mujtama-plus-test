/* v2.212 «السوق M5-5 · إدارة الطلبات» — the order history (migration 109) and the seller's orders list.
 *
 * HISTORY: record(t, order, event) writes ONE market_order_events row INSIDE the transaction that changes the order (market.js,
 * market-v6.js, market-plus.js call it with their own `t`), claimed by its ikey (UNIQUE): a retried request, a repeated payment
 * callback or the loser of two concurrent clicks never logs twice (the loser's conditional transition changed nothing, so it never
 * reaches record()). Orders placed before v2.212 have no rows: their history is rebuilt from the timestamps on market_orders, exactly
 * like the timeline they always showed (`legacy: true`).
 *
 * LIST: GET /api/market/seller/orders — the seller's own orders only (seller_id = the signed-in user, server side), in exclusive
 * sections derived from what already exists (status, market_order_progress.preparing_at, an open return, an open dispute), with counts,
 * search (order number, product title, buyer handle), sort and pages. Read only.
 *
 * No Pi, escrow, ledger, fee, price, membership or stock code is touched here. */
"use strict";
const { E, HttpError, id } = require("../lib/core");
const { pi } = require("../lib/ledger");

const RETURN_OPEN = ["requested", "accepted", "sent_back", "received"];
const RETURN_SELLER = ["requested", "sent_back", "received"]; // a return waiting on the seller's own step
const SECTIONS = ["action", "preparing", "transit", "done", "closed", "pending"];
const SORTS = { new: "o.created_at DESC, o.id DESC", old: "o.created_at ASC, o.id ASC", total_desc: "o.total DESC, o.created_at DESC, o.id DESC", total_asc: "o.total ASC, o.created_at DESC, o.id DESC" };
const PAGE = 20;
/* the section of an order (each order is in exactly one) */
const SECTION_SQL = `CASE
  WHEN o.status='pending_payment' THEN 'pending'
  WHEN o.status IN ('cancelled','refunded') THEN 'closed'
  WHEN o.status='disputed' AND EXISTS (SELECT 1 FROM market_disputes d WHERE d.order_id=o.id AND d.status='open') THEN 'action'
  WHEN EXISTS (SELECT 1 FROM market_returns r WHERE r.order_id=o.id AND r.status IN ('${RETURN_SELLER.join("','")}')) THEN 'action'
  WHEN o.status='paid_held' AND p.preparing_at IS NULL THEN 'action'
  WHEN o.status='paid_held' THEN 'preparing'
  WHEN o.status='completed' THEN 'done'
  ELSE 'transit' END`;

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const fail = (status, code, msg) => new HttpError(status, msg, code);
  const nowIso = () => new Date().toISOString();
  const iso = (v) => (v == null ? null : typeof v === "string" ? v : new Date(v).toISOString());
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const hit = (key, who) => { if (rl?.hit && !rl.hit(key, who)) throw E.rate(); };
  const clean = (v, n) => [...String(v ?? "")].filter((c) => c.charCodeAt(0) >= 32).join("").replace(/\s+/g, " ").trim().slice(0, n);
  const parse = (v) => { if (v && typeof v === "object") return v; try { const x = JSON.parse(v || "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
  const isAdmin = (u) => u?.role === "admin";

  /* ======================= history ======================= */
  /** e: { kind, from, to, actor, reason, meta, ikey } → true when written, false when the ikey was used before */
  async function record(t, o, e) {
    const oid = typeof o === "string" ? o : o.id;
    const meta = e.meta && typeof e.meta === "object" ? JSON.stringify(e.meta).slice(0, 1000) : "{}";
    const r = await t.run(`INSERT INTO market_order_events(id,order_id,kind,from_status,to_status,actor_id,reason,meta,ikey,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (ikey) DO NOTHING`,
    [id("moe"), oid, clean(e.kind, 40), e.from || null, e.to || null, e.actor && e.actor !== "system" ? e.actor : null, e.reason ? clean(e.reason, 300) : null, meta, String(e.ikey || `order:${oid}:${e.kind}`).slice(0, 200), e.at || nowIso()]);
    return !!r.changes;
  }
  /** the delivery method the order was placed with (recorded on `created` since v2.212), else the listing's, plus whether it ships to an address */
  async function deliveryOf(o, q = db) {
    const ev = await q.get("SELECT meta FROM market_order_events WHERE order_id=$1 AND kind='created' LIMIT 1", [o.id]).catch(() => null);
    const m = parse(ev?.meta);
    const meta = await q.get("SELECT ship_to FROM market_order_meta WHERE order_id=$1", [o.id]).catch(() => null);
    const l = m.delivery ? null : await q.get("SELECT delivery, kind FROM market_listings WHERE id=$1", [o.listing_id]);
    // v2.212 (final review): no default — an order with neither a recorded nor a known listing delivery is «unknown», never «shipping»
    const delivery = m.delivery || l?.delivery || null, kind = m.kind || l?.kind || null;
    return { delivery, kind, shipsTo: !!meta?.ship_to };
  }
  /** H3 (v2.212): a physical order that ships (delivery «shipping», or a shipping address on the order) is «shipped» before «delivered»;
   *  hand delivery (pickup / onsite) and digital orders, stated on the order, may be marked delivered straight from paid. */
  async function mustShipFirst(o, q = db) { return (await flow(o, q)) === "ship"; }
  /** v2.212 (review): how THIS order reaches the buyer, from what the order recorded when it was placed (never the listing's current
   *  setting when the order has it): "ship" (prepare → ship with carrier + tracking → delivered), "hand" (pickup / on-site: handed over,
   *  delivered straight from paid, logged manual; no carrier, no tracking), "digital" (delivered automatically on payment by the digital
   *  store; no shipping, no manual delivery), "unknown" (an old order whose delivery cannot be told with confidence: no tracking, no
   *  shipping and no delivery straight from paid — the seller can still cancel (refund) or open a dispute; a «shipped» one can be delivered) */
  const HAND = ["pickup", "onsite"];
  const flowOf = (d) => (d.kind === "digital" || d.delivery === "digital" ? "digital" : d.shipsTo || d.delivery === "shipping" ? "ship" : HAND.includes(d.delivery) ? "hand" : "unknown");
  async function flow(o, q = db) { return flowOf(await deliveryOf(o, q)); }
  const LEGACY = [["created", "pending_payment", "created_at"], ["paid", "paid_held", "paid_at"], ["shipped", "shipped", "shipped_at"], ["delivered", "delivered", "delivered_at"], ["disputed", "disputed", "disputed_at"], ["completed", "completed", "completed_at"], ["cancelled", "cancelled", "cancelled_at"], ["refunded", "refunded", "refunded_at"]];
  async function history(viewer, oid) {
    const o = await M().getOrder(String(oid || "").slice(0, 100));
    if (!o || (o.buyer_id !== viewer.id && o.seller_id !== viewer.id && !isAdmin(viewer))) throw E.nf("الطلب غير موجود");
    const rows = await db.all("SELECT * FROM market_order_events WHERE order_id=$1 ORDER BY created_at, id", [o.id]);
    const role = (uid) => (!uid ? "system" : uid === o.buyer_id ? "buyer" : uid === o.seller_id ? "seller" : "admin");
    if (!rows.length) {
      const items = LEGACY.filter(([, , c]) => o[c]).map(([kind, to, c]) => ({ kind, to, at: iso(o[c]), actor: null, actorRole: null, reason: null, meta: {} }))
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      return { legacy: true, items };
    }
    const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
    const us = new Map(ids.length ? (await db.all(`SELECT id, handle, name FROM users WHERE id IN (${inList(ids)})`, ids)).map((u) => [u.id, u]) : []);
    return {
      legacy: false,
      items: rows.map((r) => {
        const u = us.get(r.actor_id), m = parse(r.meta), rl = role(r.actor_id);
        const meta = {}; for (const k of ["tracking", "delivery", "manual", "resolution", "late", "return", "digital"]) if (m[k] !== undefined) meta[k] = m[k];
        if (m.buyerAmount != null) meta.buyerAmount = m.buyerAmount;
        return { kind: r.kind, from: r.from_status || null, to: r.to_status || null, at: iso(r.created_at), actorRole: rl, actor: u && rl !== "admin" ? { handle: u.handle, name: u.name || u.handle } : null, reason: r.reason || null, meta };
      })
    };
  }

  /* ======================= the seller's orders ======================= */
  const likeOf = (q) => "%" + q.replace(/[%_\\]/g, (c) => "\\" + c) + "%"; // literal % _ \ (handles have «_»), with ESCAPE below
  async function sellerOrders(user, q) {
    hit("market_orders_list", user.id);
    const section = SECTIONS.includes(q.section) ? q.section : q.section === "all" ? null : "action";
    const sort = SORTS[q.sort] ? q.sort : "new";
    const text = clean(q.q, 60).toLowerCase();
    const off = (() => { if (!q.cursor) return 0; const c = String(q.cursor), d = /^[A-Za-z0-9_-]{1,16}$/.test(c) ? Buffer.from(c, "base64url").toString() : "", n = /^\d{1,6}$/.test(d) ? Number(d) : NaN; if (!Number.isInteger(n) || n < 0 || n > 1e5) throw fail(400, "bad_request", "مؤشر غير صالح"); return n; })();
    const base = `FROM market_orders o LEFT JOIN market_order_progress p ON p.order_id=o.id LEFT JOIN users b ON b.id=o.buyer_id WHERE o.seller_id=$1`;
    // counts per section (the seller's whole book, not the search)
    const cnt = Object.fromEntries(SECTIONS.map((s) => [s, 0]));
    for (const r of await db.all(`SELECT ${SECTION_SQL} AS s, COUNT(*) AS n ${base} GROUP BY 1`, [user.id])) cnt[r.s] = Number(r.n);
    const open = await db.get(`SELECT (SELECT COUNT(*) FROM market_returns r WHERE r.seller_id=$1 AND r.status IN (${RETURN_OPEN.map((s) => `'${s}'`).join(",")})) AS rt,
      (SELECT COUNT(*) FROM market_disputes d WHERE d.seller_id=$1 AND d.status<>'resolved') AS dp`, [user.id]);
    const args = [user.id], where = [];
    if (section) { args.push(section); where.push(`${SECTION_SQL}=$${args.length}`); }
    if (text) { args.push(likeOf(text)); const k = "$" + args.length; where.push(`(LOWER(o.id) LIKE ${k} ESCAPE '\\' OR LOWER(o.title) LIKE ${k} ESCAPE '\\' OR LOWER(b.handle) LIKE ${k} ESCAPE '\\')`); }
    const rows = await db.all(`SELECT o.*, p.preparing_at AS prep_at, b.handle AS buyer_handle, b.name AS buyer_name, ${SECTION_SQL} AS section ${base}${where.length ? " AND " + where.join(" AND ") : ""} ORDER BY ${SORTS[sort]} LIMIT ${PAGE + 1} OFFSET ${off}`, args);
    const page = rows.slice(0, PAGE), oids = page.map((r) => r.id), lids = [...new Set(page.map((r) => r.listing_id))];
    const map = async (sql, keys) => (keys.length ? await db.all(sql.replace("{IN}", inList(keys)), keys) : []);
    const esc = new Map((await map("SELECT order_id, state, buyer_amount FROM market_escrow WHERE order_id IN ({IN})", oids)).map((r) => [r.order_id, r]));
    const rets = new Map((await map("SELECT order_id, status FROM market_returns WHERE order_id IN ({IN})", oids)).map((r) => [r.order_id, r.status]));
    const metas = new Map((await map("SELECT order_id, variant_label FROM market_order_meta WHERE order_id IN ({IN})", oids)).map((r) => [r.order_id, r]));
    const ls = new Map((await map("SELECT id, images, kind, delivery FROM market_listings WHERE id IN ({IN})", lids)).map((r) => [r.id, r]));
    // the delivery each order was placed with (its «created» event), the listing's only for orders placed before v2.212
    const placed = new Map((await map("SELECT order_id, meta FROM market_order_events WHERE kind='created' AND order_id IN ({IN})", oids)).map((r) => [r.order_id, parse(r.meta)]));
    const shipTo = new Set((await map("SELECT order_id FROM market_order_meta WHERE ship_to IS NOT NULL AND order_id IN ({IN})", oids)).map((r) => r.order_id));
    const flowIn = (o) => { const m = placed.get(o.id) || {}, l = ls.get(o.listing_id) || {}; return flowOf({ delivery: m.delivery || l.delivery || null, kind: m.kind || l.kind || null, shipsTo: shipTo.has(o.id) }); };
    const covers = new Map();
    const refs = [...ls.values()].map((l) => { let a = []; try { a = Array.isArray(l.images) ? l.images : JSON.parse(l.images || "[]"); } catch { } return [l.id, a[0]]; }).filter(([, r]) => r?.id);
    const media = new Map((await map("SELECT id, storage_key, variants FROM media WHERE id IN ({IN})", refs.map(([, r]) => r.id))).map((m) => [m.id, m]));
    for (const [lid, r] of refs) { const m = media.get(r.id); if (!m) continue; const v = parse(m.variants); const url = v.original || "/media/" + m.storage_key; covers.set(lid, v.thumb || v.sm || url); }
    // the next step, the SAME rule as the order page's actions (market.js actionsFor): ship → prepare, then ship (carrier + tracking),
    // then delivered; pickup / on-site → hand over (manual delivery); digital → nothing (delivered automatically on payment)
    const next = (o, f, ret) => {
      if (o.section === "action") {
        if (o.status === "disputed") return "dispute";
        if (ret && RETURN_SELLER.includes(ret)) return "return";
      }
      if (o.status === "paid_held") return f === "ship" ? (o.section === "preparing" ? "ship" : "prepare") : f === "hand" ? "handover" : null;
      if (o.status === "shipped") return f === "digital" ? null : "deliver";
      return null;
    };
    const items = page.map((o) => {
      const e = esc.get(o.id), ret = rets.get(o.id) || null, l = ls.get(o.listing_id), f = flowIn(o);
      return {
        id: o.id, ref: String(o.id).slice(-6).toUpperCase(), title: o.title, qty: Number(o.qty), total: pi(o.total), status: o.status, section: o.section,
        displayStatus: o.status === "completed" && e?.state === "split" ? "partially_refunded" : o.status,
        buyer: o.buyer_handle ? { handle: o.buyer_handle, name: o.buyer_name || o.buyer_handle } : null,
        cover: covers.get(o.listing_id) || null, kind: l?.kind || null, variant: metas.get(o.id)?.variant_label || null,
        createdAt: iso(o.created_at), paidAt: iso(o.paid_at), preparingAt: iso(o.prep_at), shippedAt: iso(o.shipped_at), deliveredAt: iso(o.delivered_at),
        delivery: f, returnStatus: ret, next: next(o, f, ret)
      };
    });
    return {
      section: section || "all", sort, q: text, items, counts: cnt,
      summary: { action: cnt.action, transit: cnt.transit, returnsDisputes: Number(open?.rt || 0) + Number(open?.dp || 0) },
      next: rows.length > PAGE ? Buffer.from(String(off + PAGE)).toString("base64url") : null
    };
  }

  R.get("/api/market/seller/orders", A(async (req) => sellerOrders(req.user, req.query || {})));
  R.get("/api/market/orders/:id/history", A(async (req) => history(req.user, req.params.id)));
  return { record, deliveryOf, flow, mustShipFirst, history, sellerOrders, RETURN_OPEN, SECTIONS };
};
