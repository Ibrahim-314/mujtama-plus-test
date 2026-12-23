/* v2.211 «السوق M5-4 · المخزون» — the one place a product's (or an option's) quantity changes, and its history (migration 108).
 *
 * RULE: every quantity change goes through apply() / restoreOrder() / lateReserve() INSIDE a transaction, and each writes exactly one
 * market_stock_moves row in that same transaction. The row is claimed FIRST by its ikey (UNIQUE): a repeated request, a retried payment
 * callback or a second refund of the same order finds the key taken and changes nothing. A change that cannot be made (not enough stock,
 * the expected quantity changed meanwhile) throws and rolls the claim back with it, so a move never exists without its change and a
 * change never happens without its move.
 *
 * Quantities:   market_listings.quantity  = what buyers can order now (reservations of unpaid orders are already taken out).
 *               For a product with options it is always Σ market_variants.stock (kept by apply()); its options are stocked one by one.
 *               «held» = Σ qty of the product's pending_payment orders (one grouped query, never stored).
 * Thresholds:   option: variant.low_stock_at → product.low_stock_at → DEFAULT_LOW (3) · product without options: product.low_stock_at → 3.
 *               low = 0 < available ≤ threshold · out = 0. A product with options is «low» when any option is low or sold out while
 *               others are left, «out» when every option is out. The seller is told ONCE when an item CROSSES into low (or straight to
 *               out): before > threshold ≥ after. Staying low sells no further alert; going back above the threshold clears the state.
 * Orders:       reserve at order time (unchanged) · release on cancel / Pi cancelled / expiry · refund BEFORE shipping restocks once ·
 *               a refund AFTER shipping and every partial refund (split) never restock automatically — the seller restocks a returned,
 *               inspected item with «أعد للمخزون» · a Pi payment that completes after the reservation was released re-takes the
 *               stock with a conditional update; what is missing is recorded as `oversold` and shown to the seller (money untouched).
 * No Pi, escrow, ledger, membership or fee code is touched here: the order state changes stay in market.js exactly as they were. */
"use strict";
const { E, HttpError, id } = require("../lib/core");

const DEFAULT_LOW = 3;
const MAX_QTY = 1e6, MAX_VARIANT = 10000, MAX_LOW = 10000;
const REASONS = ["new_stock", "count", "damaged", "returned", "other"];
const KINDS = ["init", "adjust_add", "adjust_remove", "adjust_set", "reserve", "release", "restock_refund", "restock_return", "refund_no_restock", "late_reserve", "oversold", "return_received"];
const OPEN_ORDER = ["pending_payment", "paid_held", "shipped", "delivered", "disputed"];
const S = "/api/market/stock";

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const A = ctx.requireUser, R = ctx.router;
  const M = () => ctx.services.market.internal;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const nowIso = () => new Date().toISOString();
  const iso = (v) => (v ? new Date(v).toISOString() : null);
  const inList = (arr, start = 1) => arr.map((_, i) => "$" + (i + start)).join(",");
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  const N = (v) => (v == null ? null : Number(v));
  const hit = (key, who) => { if (rl?.hit && !rl.hit(key, who)) throw E.rate(); };
  const clean = (v, n) => [...String(v ?? "")].filter((c) => c.charCodeAt(0) >= 32).join("").replace(/\s+/g, " ").trim().slice(0, n);
  const lowOf = (v, l) => (v && v.low_stock_at != null ? Number(v.low_stock_at) : l && l.low_stock_at != null ? Number(l.low_stock_at) : DEFAULT_LOW);
  const stateOf = (qty, low) => (qty == null ? null : qty <= 0 ? "out" : qty <= low ? "low" : "in");
  const intOk = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

  /* ---------- transactions + the alerts they produce (sent only after COMMIT) ---------- */
  async function tx(fn) {
    let t0 = null;
    try {
      const r = await db.tx(async (t) => { t0 = t; t.__stock = []; return fn(t); });
      const q = t0.__stock || []; t0.__stock = null;
      for (const a of q) await alert(a).catch((e) => logger.warn?.("stock alert failed", { err: e.message }));
      return r;
    } catch (e) { if (t0) t0.__stock = null; throw e; }
  }
  const queue = (t, a) => { if (t && Array.isArray(t.__stock)) t.__stock.push(a); };
  async function alert(a) {
    if (a.kind === "low") await M().notify(a.seller, "mkt_low_stock", { ref: a.listing });
    if (a.kind === "oversold") await M().notify(a.seller, "mkt_oversold", { ref: a.order });
  }

  /* ---------- the move row: claim by ikey, then fill its quantities ---------- */
  async function claim(t, m) {
    const mid = id("sm");
    const r = await t.run(`INSERT INTO market_stock_moves(id,listing_id,variant_id,seller_id,kind,delta,qty_before,qty_after,reason,ref_type,ref_id,actor_id,ikey,created_at)
      VALUES($1,$2,$3,$4,$5,$6,NULL,NULL,$7,$8,$9,$10,$11,$12) ON CONFLICT (ikey) DO NOTHING`,
    [mid, m.listing, m.variant || null, m.seller, m.kind, m.delta || 0, m.reason ? clean(m.reason, 240) : null, m.refType || null, m.refId || null, m.actor || null, String(m.ikey).slice(0, 200), nowIso()]);
    return r.changes ? mid : null;
  }
  const fill = (t, mid, before, after, delta) => t.run("UPDATE market_stock_moves SET qty_before=$1, qty_after=$2, delta=$3 WHERE id=$4", [before, after, delta, mid]);
  const syncStatus = (t, lid) => t.run("UPDATE market_listings SET status = CASE WHEN status='active' AND quantity IS NOT NULL AND quantity <= 0 THEN 'sold_out' WHEN status='sold_out' AND (quantity IS NULL OR quantity > 0) THEN 'active' ELSE status END WHERE id=$1", [lid]);

  /** apply one change. o: { listing (row), variant (row|null), kind, delta | set+expected, reason, refType, refId, actor, ikey }.
   *  guard: the result may never be negative; `set` changes only while the quantity still equals `expected` (409 stock_changed).
   *  → { dup: true } when the ikey was used before (nothing changed), else { before, after, delta } */
  async function apply(t, o) {
    const l = o.listing, v = o.variant || null;
    if (!v && l.quantity == null) return { skipped: true }; // services / digital: no stock to move
    const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: o.kind, delta: o.delta || 0, reason: o.reason, refType: o.refType, refId: o.refId, actor: o.actor, ikey: o.ikey });
    if (!mid) return { dup: true };
    const at = nowIso();
    let row;
    if (o.set !== undefined) {
      row = v
        ? await t.get("UPDATE market_variants SET stock=$1, updated_at=$2 WHERE id=$3 AND listing_id=$4 AND stock=$5 RETURNING stock", [o.set, at, v.id, l.id, o.expected])
        : await t.get("UPDATE market_listings SET quantity=$1, updated_at=$2 WHERE id=$3 AND quantity IS NOT NULL AND quantity=$4 RETURNING quantity", [o.set, at, l.id, o.expected]);
      if (!row) throw fail(409, "stock_changed", "تغيّر المخزون قبل الحفظ، حدّث البيانات وحاول مرة ثانية", { current: await currentOf(t, l.id, v?.id) });
    } else {
      const d = Number(o.delta);
      row = v
        ? await t.get("UPDATE market_variants SET stock=stock+$1, updated_at=$2 WHERE id=$3 AND listing_id=$4 AND stock+$1 >= 0 AND stock+$1 <= $5 RETURNING stock", [d, at, v.id, l.id, MAX_VARIANT])
        : await t.get("UPDATE market_listings SET quantity=quantity+$1, updated_at=$2 WHERE id=$3 AND quantity IS NOT NULL AND quantity+$1 >= 0 AND quantity+$1 <= $4 RETURNING quantity", [d, at, l.id, MAX_QTY]);
      if (!row) {
        const cur = await currentOf(t, l.id, v?.id);
        if (d < 0) throw fail(409, "insufficient_stock", cur > 0 ? `المتاح ${cur} فقط` : "نفدت الكمية", { current: cur });
        throw fail(422, "qty_invalid", "الكمية أكبر من الحد المسموح", { current: cur });
      }
    }
    const after = Number(v ? row.stock : row.quantity), delta = o.set !== undefined ? o.set - o.expected : Number(o.delta), before = after - delta;
    if (v) await t.run("UPDATE market_listings SET quantity=(SELECT COALESCE(SUM(stock),0) FROM market_variants WHERE listing_id=$1), updated_at=$2 WHERE id=$1", [l.id, at]);
    await syncStatus(t, l.id);
    await fill(t, mid, before, after, delta);
    const low = lowOf(v, l);
    if (before > low && after <= low && l.kind === "product") queue(t, { kind: "low", seller: l.seller_id, listing: l.id });
    return { before, after, delta, move: mid };
  }
  async function currentOf(t, lid, vid) {
    const r = vid ? await t.get("SELECT stock AS q FROM market_variants WHERE id=$1", [vid]) : await t.get("SELECT quantity AS q FROM market_listings WHERE id=$1", [lid]);
    return r ? N(r.q) : null;
  }
  /** a move whose change was made by the caller in this same transaction (the order reservation: market.js takes the product, the
   *  option hook takes the option — both conditional, both already done when this runs) */
  async function record(t, o) {
    const l = o.listing, v = o.variant || null;
    if (!v && l.quantity == null) return { skipped: true };
    const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: o.kind, delta: o.delta, reason: o.reason, refType: o.refType, refId: o.refId, actor: o.actor, ikey: o.ikey });
    if (!mid) throw fail(409, "duplicate", "عملية مكررة");
    const after = await currentOf(t, l.id, v?.id), before = after - Number(o.delta);
    await fill(t, mid, before, after, Number(o.delta));
    const low = lowOf(v, l);
    if (before > low && after <= low && l.kind === "product") queue(t, { kind: "low", seller: l.seller_id, listing: l.id });
    return { before, after };
  }

  /* ---------- order lifecycle (called from market.js inside its own transactions) ---------- */
  async function orderStock(t, o) {
    const l = await t.get("SELECT * FROM market_listings WHERE id=$1", [o.listing_id]);
    const m = await t.get("SELECT variant_id FROM market_order_meta WHERE order_id=$1", [o.id]);
    const v = m?.variant_id ? await t.get("SELECT * FROM market_variants WHERE id=$1 AND listing_id=$2", [m.variant_id, o.listing_id]) : null;
    return { l, v, hadVariant: !!m?.variant_id };
  }
  /** what this order still holds in stock, from its own moves: reservations (reserve, late_reserve, oversold — negative deltas) minus
   *  what was put back (release, restock_refund, restock_return). gen = how many times it reserved: each reservation can be put back
   *  once (ikey order:<id>:restore:<gen>), so a late payment that re-takes the stock can be refunded and restocked again, never twice.
   *  An order from before v2.211 has no moves: it holds its qty, generation 1 (legacy). */
  async function heldByOrder(t, o) {
    const rows = await t.all("SELECT kind, delta FROM market_stock_moves WHERE ref_type='order' AND ref_id=$1", [o.id]);
    let taken = 0, gen = 0, back = 0;
    for (const r of rows) {
      if (["reserve", "late_reserve", "oversold"].includes(r.kind)) { taken += -Number(r.delta); gen++; }
      if (["release", "restock_refund", "restock_return"].includes(r.kind)) back += Number(r.delta);
    }
    if (!gen) return { taken: Number(o.qty), gen: 1, legacy: true };
    return { taken: Math.max(0, taken - back), gen, legacy: false };
  }
  /** the reservation made by placeOrder (already applied there, conditionally, together with the option hook) */
  async function reserved(t, { order, listingId, qty, actor }) {
    const l = await t.get("SELECT * FROM market_listings WHERE id=$1", [listingId]);
    const m = await t.get("SELECT variant_id FROM market_order_meta WHERE order_id=$1", [order]);
    const v = m?.variant_id ? await t.get("SELECT * FROM market_variants WHERE id=$1", [m.variant_id]) : null;
    return record(t, { listing: l, variant: v, kind: "reserve", delta: -Number(qty), refType: "order", refId: order, actor, ikey: `order:${order}:reserve` });
  }
  /** put an order's quantity back ONCE per reservation, whatever path asks (cancel, expiry, Pi cancelled, refund before shipping, return) */
  async function restoreOrder(t, o, { kind = "release", reason = null, actor = null, qty = null } = {}) {
    const { l, v, hadVariant } = await orderStock(t, o);
    if (!l) return { skipped: true };
    const h = await heldByOrder(t, o);
    const q = Math.min(qty == null ? h.taken : qty, h.taken);
    const ikey = `order:${o.id}:restore:${h.gen}`;
    // the order's level no longer exists: its option was removed, or the product gained options after the order (its stock now lives in
    // the options) — record it and move nothing, the seller adjusts the right option by hand
    const gainedOptions = !hadVariant && !!(await t.get("SELECT 1 AS x FROM market_variants WHERE listing_id=$1 LIMIT 1", [l.id]));
    if (q <= 0 || (hadVariant && !v) || gainedOptions) {
      if (!v && l.quantity == null) return { skipped: true };
      const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: "refund_no_restock", delta: 0, reason: hadVariant && !v ? "option_removed" : gainedOptions ? "options_changed" : "nothing_held", refType: "order", refId: o.id, actor, ikey });
      if (mid) { const cur = v ? N(v.stock) : N(l.quantity); await fill(t, mid, cur, cur, 0); }
      return { dup: !mid, skipped: true };
    }
    return apply(t, { listing: l, variant: v, kind, delta: q, reason, refType: "order", refId: o.id, actor, ikey });
  }
  /** a refund that does not restock (after shipping, or partial): history only, delta 0 */
  async function noRestock(t, o, { reason, actor = null } = {}) {
    const { l, v } = await orderStock(t, o);
    if (!l || (!v && l.quantity == null)) return { skipped: true };
    const h = await heldByOrder(t, o);
    const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: "refund_no_restock", delta: 0, reason, refType: "order", refId: o.id, actor, ikey: `order:${o.id}:norestock:${h.gen}` });
    if (!mid) return { dup: true };
    const cur = v ? N(v.stock) : N(l.quantity);
    await fill(t, mid, cur, cur, 0);
    return { recorded: true };
  }
  /** refund policy (approved 2026-12-16): before shipping → restock once; after shipping → never automatically */
  async function onRefund(t, o, { actor = null, reason = "refund" } = {}) {
    if (o.shipped_at || o.delivered_at) return noRestock(t, o, { reason: reason + ":after_shipping", actor });
    return restoreOrder(t, o, { kind: "restock_refund", reason, actor });
  }
  /** a Pi payment completed after the reservation was released (order was cancelled / expired): take the stock again with a
   *  conditional update; whatever is missing is recorded as `oversold` (never a negative quantity) and the seller is told. */
  async function lateReserve(t, o) {
    const { l, v } = await orderStock(t, o);
    if (!l || (!v && l.quantity == null)) return { skipped: true };
    // the move is claimed first: a repeated payment callback stops here and changes nothing
    const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: "late_reserve", delta: 0, reason: "late_payment", refType: "order", refId: o.id, ikey: `order:${o.id}:late` });
    if (!mid) return { dup: true };
    const gainedOptions = !v && !!(await t.get("SELECT 1 AS x FROM market_variants WHERE listing_id=$1 LIMIT 1", [l.id])); // no option to take from → all oversold
    const want = Number(o.qty);
    const read = async () => Number(v ? (await t.get("SELECT stock FROM market_variants WHERE id=$1", [v.id]))?.stock ?? 0 : (await t.get("SELECT quantity FROM market_listings WHERE id=$1", [l.id]))?.quantity ?? 0);
    // compare-and-set on the value just read: before / after are always the real quantities, even when an order or an edit lands in between
    let before = null, take = 0;
    for (let i = 0; i < 5 && before === null; i++) {
      const cur = await read();
      const n = gainedOptions ? 0 : Math.min(want, Math.max(0, cur));
      if (n === 0) { before = cur; break; }
      const row = v
        ? await t.get("UPDATE market_variants SET stock=stock-$1, updated_at=$2 WHERE id=$3 AND stock=$4 RETURNING stock", [n, nowIso(), v.id, cur])
        : await t.get("UPDATE market_listings SET quantity=quantity-$1, updated_at=$2 WHERE id=$3 AND quantity=$4 RETURNING quantity", [n, nowIso(), l.id, cur]);
      if (row) { before = cur; take = n; }
    }
    if (before === null) before = await read(); // kept changing: take nothing, record what is there now
    const after = before - take, short = want - take;
    if (v && take) await t.run("UPDATE market_listings SET quantity=(SELECT COALESCE(SUM(stock),0) FROM market_variants WHERE listing_id=$1) WHERE id=$1", [l.id]);
    await syncStatus(t, l.id);
    await t.run("UPDATE market_stock_moves SET kind=$1, delta=$2, qty_before=$3, qty_after=$4, reason=$5 WHERE id=$6",
      [short ? "oversold" : "late_reserve", -take, before, after, short ? `late_payment:short ${short} of ${want}` : "late_payment", mid]);
    if (short) { queue(t, { kind: "oversold", seller: l.seller_id, order: o.id }); return { oversold: short, before, after }; }
    const low = lowOf(v, l);
    if (before > low && after <= low && l.kind === "product") queue(t, { kind: "low", seller: l.seller_id, listing: l.id });
    return { before, after, delta: -take };
  }

  /** the seller marked a return «استلمت المنتج»: a zero move is the proof a later close keeps (the return row only keeps its last status).
   *  Runs inside the caller's transaction, together with the return's own status change (market-v6 actReturn): one cannot be saved
   *  without the other. ikey order:<id>:return_received → a repeated confirmation never adds a second proof. */
  async function returnReceivedIn(t, o, actor) {
    const { l, v } = await orderStock(t, o);
    if (!l || (!v && l.quantity == null)) return { skipped: true }; // nothing in stock to put back later: no proof needed
    const q = Number(v ? v.stock : l.quantity);
    const mid = await claim(t, { listing: l.id, variant: v?.id, seller: l.seller_id, kind: "return_received", delta: 0, reason: "return_received", refType: "order", refId: o.id, actor, ikey: `order:${o.id}:return_received` });
    if (!mid) return { dup: true };
    await fill(t, mid, q, q, 0);
    return { ok: true, move: mid };
  }
  const returnReceived = (o, actor) => tx((t) => returnReceivedIn(t, o, actor));
  /** «أعد للمخزون» is open when: the return is «received»; or it was closed AFTER the seller marked it received (the move above);
   *  or, with no return request at all, the order was refunded after shipping (the seller confirms receipt and inspection). */
  const RESTOCK_SQL = (o = "o", r = "r") => `((${r}.order_id IS NULL AND ${o}.status='refunded' AND (${o}.shipped_at IS NOT NULL OR ${o}.delivered_at IS NOT NULL))
    OR ${r}.status='received'
    OR (${r}.status='closed' AND EXISTS (SELECT 1 FROM market_stock_moves rx WHERE rx.ref_type='order' AND rx.ref_id=${o}.id AND rx.kind='return_received')))`;

  /* ---------- seller-facing reads ---------- */
  async function ownListing(user, lid) {
    const l = await db.get("SELECT * FROM market_listings WHERE id=$1", [String(lid || "").slice(0, 100)]);
    if (!l || l.status === "removed") throw E.nf("المنتج غير موجود");
    if (l.seller_id !== user.id) throw E.forbid("هذا المنتج ليس لك");
    return l;
  }
  /** held = Σ qty of pending_payment orders, one grouped query for all the seller's products and options */
  async function heldOf(uid, ids) {
    const m = new Map();
    if (!ids.length) return m;
    for (const r of await db.all(`SELECT o.listing_id, m.variant_id, COALESCE(SUM(o.qty),0) AS n FROM market_orders o LEFT JOIN market_order_meta m ON m.order_id = o.id
      WHERE o.seller_id=$1 AND o.status='pending_payment' AND o.listing_id IN (${inList(ids, 2)}) GROUP BY o.listing_id, m.variant_id`, [uid, ...ids])) {
      m.set(r.listing_id + "|" + (r.variant_id || ""), Number(r.n));
      m.set(r.listing_id + "|*", (m.get(r.listing_id + "|*") || 0) + Number(r.n));
    }
    return m;
  }
  function itemOf(l, vs, held, card) {
    const lowL = lowOf(null, l), avail = N(l.quantity);
    const variants = vs.map((v) => { const a = Number(v.stock), lo = lowOf(v, l); return { id: v.id, label: v.label, available: a, held: held.get(l.id + "|" + v.id) || 0, lowAt: lo, lowAtCustom: v.low_stock_at != null, state: stateOf(a, lo) }; });
    let state = stateOf(avail, lowL);
    if (variants.length) state = avail <= 0 ? "out" : variants.some((v) => v.state !== "in") ? "low" : "in";
    if (l.status === "sold_out" && !(avail > 0)) state = "out";
    return { id: l.id, title: l.title, kind: l.kind, status: l.status, cover: card?.cover || null, available: avail, held: held.get(l.id + "|*") || 0, lowAt: lowL, lowAtCustom: l.low_stock_at != null,
      lowDefault: DEFAULT_LOW, state, variants, updatedAt: iso(l.updated_at) };
  }
  async function inventory(user, q) {
    const rows = await db.all("SELECT * FROM market_listings WHERE seller_id=$1 AND kind='product' AND status IN ('active','sold_out','paused','draft') AND quantity IS NOT NULL ORDER BY updated_at DESC, id DESC LIMIT 200", [user.id]);
    const ids = rows.map((r) => r.id);
    const [vrows, held, cardsOut, ret, over, anyListing] = await Promise.all([
      ids.length ? db.all(`SELECT * FROM market_variants WHERE listing_id IN (${inList(ids)}) ORDER BY position ASC, created_at ASC`, ids) : [],
      heldOf(user.id, ids),
      rows.length ? M().cards(rows, user) : [],
      restockQueue(user.id),
      oversoldOpen(user.id),
      db.get("SELECT COUNT(*) AS n FROM market_listings WHERE seller_id=$1 AND status<>'removed'", [user.id])
    ]);
    const byL = new Map(); for (const v of vrows) { if (!byL.has(v.listing_id)) byL.set(v.listing_id, []); byL.get(v.listing_id).push(v); }
    const cm = new Map(cardsOut.map((c) => [c.id, c]));
    const all = rows.map((l) => itemOf(l, byL.get(l.id) || [], held, cm.get(l.id)));
    const counts = { all: all.length, low: all.filter((x) => x.state === "low").length, out: all.filter((x) => x.state === "out").length, in: all.filter((x) => x.state === "in").length };
    const f = ["low", "out", "in"].includes(q.filter) ? q.filter : "all";
    return { filter: f, counts, units: all.reduce((s, x) => s + Math.max(0, x.available || 0), 0), held: all.reduce((s, x) => s + x.held, 0), lowDefault: DEFAULT_LOW, capped: rows.length >= 200,
      isNew: Number(anyListing?.n || 0) === 0, items: f === "all" ? all : all.filter((x) => x.state === f), restock: ret, oversold: over, tz: "Asia/Riyadh", historyNote: "ephemeral_db" };
  }
  /** paid orders refunded after shipping, or with a received return, that still hold stock: the seller decides («أعد للمخزون») */
  async function restockQueue(uid) {
    const rows = await db.all(`SELECT o.*, r.status AS rstatus, m.variant_label FROM market_orders o
      LEFT JOIN market_returns r ON r.order_id = o.id LEFT JOIN market_order_meta m ON m.order_id = o.id
      WHERE o.seller_id=$1 AND ${RESTOCK_SQL()}
      AND EXISTS (SELECT 1 FROM market_listings l WHERE l.id = o.listing_id AND l.quantity IS NOT NULL AND l.status <> 'removed') ORDER BY o.updated_at DESC LIMIT 20`, [uid]);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const mv = await db.all(`SELECT ref_id, kind, delta FROM market_stock_moves WHERE ref_type='order' AND ref_id IN (${inList(ids)})`, ids);
    const out = [];
    for (const r of rows) {
      let taken = 0, gen = 0, back = 0;
      for (const m of mv) if (m.ref_id === r.id) { if (["reserve", "late_reserve", "oversold"].includes(m.kind)) { taken += -Number(m.delta); gen++; } if (["release", "restock_refund", "restock_return"].includes(m.kind)) back += Number(m.delta); }
      const left = taken - back;
      if (!gen || left <= 0) continue; // orders from before v2.211 have no history to restock from
      out.push({ order: r.id, title: r.title, qty: left, listing: r.listing_id, variant: r.variant_label || null, why: r.rstatus ? "return_received" : "refunded_after_shipping" });
    }
    return out;
  }
  /** paid orders recorded as oversold that still wait for the seller (paid, not yet shipped) */
  async function oversoldOpen(uid) {
    const rows = await db.all(`SELECT s.ref_id AS order_id, s.reason, s.created_at, o.title, o.qty FROM market_stock_moves s JOIN market_orders o ON o.id = s.ref_id
      WHERE s.seller_id=$1 AND s.kind='oversold' AND s.ref_type='order' AND o.seller_id=$1 AND o.status='paid_held' ORDER BY s.created_at DESC LIMIT 20`, [uid]);
    return rows.map((r) => { const m = /short (\d+) of (\d+)/.exec(r.reason || ""); return { order: r.order_id, title: r.title, qty: Number(r.qty), short: m ? Number(m[1]) : Number(r.qty), at: iso(r.created_at) }; });
  }
  async function moves(user, lid, q) {
    const l = await ownListing(user, lid);
    const off = Math.max(0, Math.min(5000, parseInt(q.cursor, 10) || 0)), limit = 30;
    const vid = q.variant ? String(q.variant).slice(0, 100) : null;
    const rows = await db.all(`SELECT * FROM market_stock_moves WHERE listing_id=$1 AND seller_id=$2 ${vid ? "AND variant_id=$3" : ""} ORDER BY created_at DESC, id DESC LIMIT ${limit + 1} OFFSET ${off}`, vid ? [l.id, user.id, vid] : [l.id, user.id]);
    const vs = await db.all("SELECT * FROM market_variants WHERE listing_id=$1 ORDER BY position ASC, created_at ASC", [l.id]);
    const vm = new Map(vs.map((v) => [v.id, v]));
    const actors = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
    const um = new Map(actors.length ? (await db.all(`SELECT id, handle, name FROM users WHERE id IN (${inList(actors)})`, actors)).map((u) => [u.id, u]) : []);
    const held = await heldOf(user.id, [l.id]);
    return {
      item: itemOf(l, vs, held, null), tz: "Asia/Riyadh", historyNote: "ephemeral_db",
      moves: rows.slice(0, limit).map((r) => {
        const [code, ...rest] = String(r.reason || "").split(":");
        return { id: r.id, kind: r.kind, delta: Number(r.delta), before: N(r.qty_before), after: N(r.qty_after), reason: r.reason ? code : null, note: rest.join(":").trim() || null,
          variant: r.variant_id ? { id: r.variant_id, label: vm.get(r.variant_id)?.label || null } : null,
          ref: r.ref_type ? { type: r.ref_type, id: r.ref_id } : null,
          actor: r.actor_id ? (r.actor_id === user.id ? { self: true } : { handle: um.get(r.actor_id)?.handle || null }) : { system: true }, at: iso(r.created_at) };
      }),
      next: rows.length > limit ? String(off + limit) : null
    };
  }

  /* ---------- seller actions ---------- */
  function keyOf(b) {
    const k = typeof b.key === "string" ? b.key.trim() : "";
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(k)) throw fail(422, "key_invalid", "مفتاح العملية مطلوب");
    return k;
  }
  async function variantOf(l, vid) {
    const vs = await db.all("SELECT * FROM market_variants WHERE listing_id=$1", [l.id]);
    if (!vs.length) { if (vid) throw fail(422, "variant_invalid", "هذا المنتج بدون خيارات"); return null; }
    if (!vid) throw fail(409, "variants_stock", "مخزون هذا المنتج يُدار من خياراته (المقاسات والألوان)");
    const v = vs.find((x) => x.id === String(vid));
    if (!v) throw E.nf("الخيار غير موجود");
    return v;
  }
  async function adjust(user, lid, b) {
    hit("market_stock", user.id);
    const key = keyOf(b);
    const l = await ownListing(user, lid);
    if (l.kind !== "product" || l.quantity == null) throw fail(409, "not_stocked", "المخزون للمنتجات الملموسة فقط");
    const mode = String(b.mode || "");
    if (!["add", "remove", "set"].includes(mode)) throw fail(422, "mode_invalid", "اختر: أضف أو اخصم أو اضبط إلى");
    const qty = b.qty;
    if (!intOk(qty, mode === "set" ? 0 : 1, MAX_QTY)) throw fail(422, "qty_invalid", mode === "set" ? "الكمية عدد صحيح 0 أو أكثر" : "الكمية عدد صحيح 1 أو أكثر");
    const reason = String(b.reason || "");
    if (!REASONS.includes(reason)) throw fail(422, "reason_required", "اختر سبب التعديل");
    const note = b.note ? clean(b.note, 160) : "";
    const v = await variantOf(l, b.variantId);
    if (v && qty > MAX_VARIANT) throw fail(422, "qty_invalid", `كمية الخيار حتى ${MAX_VARIANT}`);
    let expected;
    if (mode === "set") { expected = b.expected; if (!intOk(expected, 0, MAX_QTY)) throw fail(422, "expected_required", "أرسل الكمية الحالية التي عدّلت عليها"); }
    const ikey = `adjust:${user.id}:${key}`;
    const out = await tx(async (t) => {
      const lf = await t.get("SELECT * FROM market_listings WHERE id=$1", [l.id]);
      const vf = v ? await t.get("SELECT * FROM market_variants WHERE id=$1", [v.id]) : null;
      return apply(t, { listing: lf, variant: vf, kind: "adjust_" + mode, ...(mode === "set" ? { set: qty, expected } : { delta: mode === "add" ? qty : -qty }), reason: reason + (note ? ": " + note : ""), refType: "adjust", refId: key, actor: user.id, ikey });
    });
    await ctx.services.market.reindex?.(l.id).catch?.(() => {});
    if (out.dup) { const prev = await db.get("SELECT qty_before, qty_after, delta FROM market_stock_moves WHERE ikey=$1", [ikey]); return { duplicate: true, before: N(prev?.qty_before), after: N(prev?.qty_after), delta: N(prev?.delta), item: await itemFor(user, l.id) }; }
    return { duplicate: false, before: out.before, after: out.after, delta: out.delta, item: await itemFor(user, l.id) };
  }
  async function itemFor(user, lid) {
    const l = await db.get("SELECT * FROM market_listings WHERE id=$1", [lid]);
    const vs = await db.all("SELECT * FROM market_variants WHERE listing_id=$1 ORDER BY position ASC, created_at ASC", [lid]);
    return itemOf(l, vs, await heldOf(user.id, [lid]), (await M().cards([l], user))[0]);
  }
  async function threshold(user, lid, b) {
    hit("market_stock", user.id);
    const l = await ownListing(user, lid);
    if (l.kind !== "product" || l.quantity == null) throw fail(409, "not_stocked", "المخزون للمنتجات الملموسة فقط");
    const val = b.lowStockAt === null ? null : b.lowStockAt;
    if (val !== null && !intOk(val, 0, MAX_LOW)) throw fail(422, "low_invalid", "حد التنبيه عدد صحيح من 0 إلى 10000");
    if (b.variantId) {
      const v = await variantOf(l, b.variantId);
      await db.run("UPDATE market_variants SET low_stock_at=$1 WHERE id=$2 AND listing_id=$3", [val, v.id, l.id]);
    } else await db.run("UPDATE market_listings SET low_stock_at=$1 WHERE id=$2 AND seller_id=$3", [val, l.id, user.id]);
    return { item: await itemFor(user, l.id) };
  }
  /** bulk add / set for products without options — all or nothing: one transaction, a failed check rolls every change back */
  async function bulk(user, b) {
    hit("market_stock", user.id);
    const key = keyOf(b);
    const mode = String(b.mode || "");
    if (!["add", "set"].includes(mode)) throw fail(422, "mode_invalid", "اختر: أضف أو اضبط إلى");
    const qty = b.qty;
    if (!intOk(qty, mode === "set" ? 0 : 1, MAX_QTY)) throw fail(422, "qty_invalid", mode === "set" ? "الكمية عدد صحيح 0 أو أكثر" : "الكمية عدد صحيح 1 أو أكثر");
    const items = Array.isArray(b.items) ? b.items.slice(0, 101) : [];
    if (!items.length) throw fail(422, "bulk_empty", "اختر منتجاً واحداً على الأقل");
    if (items.length > 100) throw fail(422, "bulk_invalid", "حتى 100 منتج في المرة");
    const ids = [...new Set(items.map((x) => String(x?.id || "")).filter(Boolean))];
    const rows = new Map((await db.all(`SELECT * FROM market_listings WHERE id IN (${inList(ids)})`, ids)).map((r) => [r.id, r]));
    const withVar = new Set((await db.all(`SELECT DISTINCT listing_id FROM market_variants WHERE listing_id IN (${inList(ids)})`, ids)).map((r) => r.listing_id));
    const results = [], todo = [];
    for (const lid of ids) {
      const l = rows.get(lid), x = items.find((i) => String(i?.id) === lid) || {};
      if (!l || l.status === "removed" || l.seller_id !== user.id) { results.push({ id: lid, ok: false, code: "not_found", error: "المنتج غير موجود" }); continue; }
      if (l.kind !== "product" || l.quantity == null) { results.push({ id: lid, ok: false, skipped: true, code: "not_stocked", error: "المخزون للمنتجات الملموسة فقط" }); continue; }
      if (withVar.has(lid)) { results.push({ id: lid, ok: false, skipped: true, code: "variants_stock", error: "مخزونه يُدار من خياراته" }); continue; }
      if (mode === "set" && !intOk(x.expected, 0, MAX_QTY)) { results.push({ id: lid, ok: false, code: "expected_required", error: "الكمية الحالية مطلوبة" }); continue; }
      todo.push({ l, expected: x.expected });
    }
    const blocking = results.filter((r) => !r.ok && !r.skipped);
    if (blocking.length) throw fail(409, "bulk_blocked", "لم يُنفَّذ شيء: راجع المنتجات المعلَّمة", { results });
    if (!todo.length) throw fail(409, "bulk_nothing", "لا يوجد منتج قابل للتعديل الجماعي", { results });
    let applied;
    try {
      applied = await tx(async (t) => {
        const out = [];
        for (const { l, expected } of todo) {
          const lf = await t.get("SELECT * FROM market_listings WHERE id=$1", [l.id]);
          try {
            const r = await apply(t, { listing: lf, kind: "adjust_" + mode, ...(mode === "set" ? { set: qty, expected } : { delta: qty }), reason: "bulk", refType: "bulk", refId: key, actor: user.id, ikey: `bulk:${user.id}:${key}:${l.id}` });
            out.push({ id: l.id, ok: true, duplicate: !!r.dup, before: r.before ?? null, after: r.after ?? null });
          } catch (e) { e.itemId = l.id; throw e; }
        }
        return out;
      });
    } catch (e) {
      if (e.itemId) {
        const all = [...results, ...todo.map(({ l }) => (l.id === e.itemId ? { id: l.id, ok: false, code: e.code || "failed", error: e.message, current: e.details?.current ?? null } : { id: l.id, ok: false, code: "rolled_back", error: "لم يُنفَّذ" }))];
        throw fail(e.status === 422 ? 422 : 409, "bulk_blocked", "لم يُنفَّذ شيء: " + e.message, { results: all });
      }
      throw e;
    }
    for (const { l } of todo) await ctx.services.market.reindex?.(l.id).catch?.(() => {});
    return { mode, qty, results: [...applied, ...results] };
  }
  /** «أعد للمخزون»: the seller received and inspected a returned item (refunded after shipping, or a return marked received) */
  async function restock(user, oid, b) {
    hit("market_stock", user.id);
    const o = await db.get("SELECT * FROM market_orders WHERE id=$1", [String(oid || "").slice(0, 100)]);
    if (!o) throw E.nf("الطلب غير موجود");
    if (o.seller_id !== user.id) throw E.nf("الطلب غير موجود"); // v2.212 (L2): another seller's order reads as missing (no 403 that confirms it exists)
    if (b.inspected !== true) throw fail(422, "inspect_required", "أكّد أنك استلمت المنتج وفحصته");
    const ok = await db.get(`SELECT 1 AS x FROM market_orders o LEFT JOIN market_returns r ON r.order_id = o.id WHERE o.id=$1 AND ${RESTOCK_SQL()}`, [o.id]);
    if (!ok) throw fail(409, "restock_not_allowed", "إعادة المخزون بعد أن تستلم المرتجع وتؤكد استلامه فقط");
    const h = await heldByOrder(db, o);
    if (h.legacy || h.taken <= 0) throw fail(409, "already_restocked", "لا توجد كمية من هذا الطلب لإعادتها للمخزون");
    // the whole quantity the order still holds goes back, once (a damaged unit is then removed with «اخصم» and its reason)
    const r = await tx((t) => restoreOrder(t, o, { kind: "restock_return", reason: "returned", actor: user.id }));
    if (r.dup) throw fail(409, "already_restocked", "أُعيد هذا الطلب للمخزون مسبقاً");
    if (r.skipped) throw fail(409, "not_stocked", "لا يوجد مخزون لهذا المنتج");
    await ctx.services.market.reindex?.(o.listing_id).catch?.(() => {});
    return { ok: true, before: r.before, after: r.after, item: await itemFor(user, o.listing_id) };
  }

  /* ---------- the one low-stock rule for every seller surface (home attention, products list, inventory, weekly tips) ---------- */
  const LOW_SQL = (a = "l") => `(${a}.kind='product' AND ${a}.status='active' AND ${a}.quantity IS NOT NULL AND ${a}.quantity > 0 AND (
    (NOT EXISTS (SELECT 1 FROM market_variants vx WHERE vx.listing_id=${a}.id) AND ${a}.quantity <= COALESCE(${a}.low_stock_at, ${DEFAULT_LOW}))
    OR EXISTS (SELECT 1 FROM market_variants vy WHERE vy.listing_id=${a}.id AND vy.stock <= COALESCE(vy.low_stock_at, ${a}.low_stock_at, ${DEFAULT_LOW}))))`;
  const OUT_SQL = (a = "l") => `(${a}.kind='product' AND ${a}.quantity IS NOT NULL AND (${a}.status='sold_out' OR (${a}.status='active' AND ${a}.quantity <= 0)))`;

  /** the state the inventory shows, for a product row and its option rows (stock, low_stock_at) — used by the owner's product cards */
  const cardState = (l, vs) => { const it = itemOf(l, vs || [], new Map(), null); return { state: it.state, lowAt: it.lowAt }; };

  R.get(`${S}/inventory`, A(async (req) => inventory(req.user, req.query || {})));
  R.get(`${S}/listings/:id/moves`, A(async (req) => moves(req.user, req.params.id, req.query || {})));
  R.post(`${S}/listings/:id/adjust`, A(async (req) => adjust(req.user, req.params.id, body(req))));
  R.put(`${S}/listings/:id/threshold`, A(async (req) => threshold(req.user, req.params.id, body(req))));
  R.post(`${S}/bulk`, A(async (req) => bulk(req.user, body(req))));
  R.post(`${S}/orders/:id/restock`, A(async (req) => restock(req.user, req.params.id, body(req))));

  return { DEFAULT_LOW, KINDS, REASONS, OPEN_ORDER, tx, apply, record, reserved, restoreOrder, onRefund, noRestock, lateReserve, returnReceived, returnReceivedIn, LOW_SQL, OUT_SQL, lowOf, stateOf, cardState, oversoldOpen, inventory };
};
