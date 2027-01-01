/* v2.233.3 — Plus payment confirmed by Pi AFTER a local cancel («دفع ولم تتفعّل Plus»).
 * Before: the client's onCancel/onError posted /api/pi/payments/cancel after the wallet had signed (txid on chain, not yet verified);
 * the server cancelled locally (Pi refused the cancel, the refusal was swallowed), ai_payments went `cancelled`; when Pi then verified
 * and /complete moved pi_transactions cancelled → completed, the ai consumer activated only from `pending`, so the member paid and
 * stayed Free, and reconciliation counted the payment as `matched`.
 * After:
 *   1 /cancel is refused (409) whenever Pi reports ANY txid, for every payment purpose (Pi docs: cancel only payments not linked
 *     with a blockchain transaction, otherwise complete them);
 *   2 ai activation also repairs a `cancelled` ai_payment, but only when its own pi_transactions row is `completed` with a txid,
 *     purpose 'ai', same user — checked inside the same conditional UPDATE; repeats never extend twice;
 *   3 sign-in recovery (incomplete) checks owner/amount before repairing a locally cancelled payment;
 *   4 reconciliation / completion replay pick up ai_payments in `pending` OR `cancelled`.
 * Stubbed Pi Platform API; unlike the older stubs it REFUSES /cancel once the payment has a blockchain transaction (real Pi
 * behaviour for a signed payment). SQLite in memory, or TEST_DATABASE_URL. No network, no real key. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { aiOn } = require("./ai-stubs");

const KEY = "sk_test_pluspay_2233_3";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map(); let seq = 0; const cancelCalls = [];
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "ppc_" + (++seq), user_uid: o.uid, amount: o.amount, memo: "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
const onChain = (p, verified, txid = "tx_" + p.identifier) => { p.transaction = { txid, verified }; p.status.transaction_verified = verified; };
async function fakeFetch(url, o = {}) {
  if (new URL(url).pathname === "/pi/auth/v1/login") {
    const m = /^at-secret-([^-]+)-(.+)$/.exec(String(JSON.parse(o.body || "{}").accessToken || ""));
    return m ? res(200, { sessionToken: "st-" + m[1], user: { uid: "uid_" + m[1], username: m[2] } }) : res(401, {});
  }
  const path = new URL(url).pathname, auth = o.headers?.Authorization || "";
  if (auth !== "Key " + KEY) return res(401, {});
  const mm = /^\/v2\/payments\/([^/]+)(?:\/(approve|complete|cancel))?$/.exec(path);
  const p = mm && payments.get(decodeURIComponent(mm[1]));
  if (!p) return res(404, {});
  const body = o.body ? JSON.parse(o.body) : {};
  if (mm[2] === "approve") p.status.developer_approved = true;
  if (mm[2] === "complete") { if (!p.transaction || p.transaction.txid !== body.txid) return res(400, {}); p.status.developer_completed = true; }
  if (mm[2] === "cancel") { cancelCalls.push(p.identifier); if (p.transaction || p.status.developer_completed) return res(400, { error: "payment_has_transaction" }); p.status.cancelled = true; }
  return res(200, JSON.parse(JSON.stringify(p)));
}
const PI_ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_MAX_AMOUNT: "1000" };
const DAY = 864e5;

let H; const db = () => H.app.ctx.db;
const today = () => new Date().toISOString().slice(0, 10);
const settle = async () => { await H.app.ctx.services.ai.settle(); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
async function mk(handle) {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  const uid = handle.replace(/_/g, "");
  const l = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(uid, handle), link: true }); assert.equal(l.status, 200, l.error);
  c.uid = "uid_" + uid; return c;
}
async function intentFor(c) { H.app.ctx.rl.w.clear(); const r = await c.req("POST", "/api/membership/subscribe", {}); assert.equal(r.status, 200, r.error); return r.intent; }
async function approved(c, it, amount) {
  const p = pay({ uid: c.uid, amount: amount ?? it.amount, metadata: it.metadata });
  const a = await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); assert.equal(a.status, 200, a.error);
  return p;
}
async function state(c, intentId) {
  const tx = await db().get("SELECT status, txid FROM pi_transactions WHERE id=$1", [intentId]);
  const ap = await db().get("SELECT id, status FROM ai_payments WHERE intent_id=$1", [intentId]);
  const sub = await db().get("SELECT state, period_end FROM ai_subscriptions WHERE user_id=$1", [c.id]);
  const journal = ap ? Number((await db().get("SELECT COUNT(*) n FROM ledger_journals WHERE ikey=$1", ["ai:pay:" + ap.id])).n) : 0;
  const m = await c.req("GET", "/api/membership/me");
  return { pi: tx?.status, txid: tx?.txid || null, ai: ap?.status, sub: sub?.state || null, end: sub?.period_end ? String(sub.period_end) : null, journal, tier: m.tier };
}
/** a lost activation of the pre-fix code: pi_transactions completed + ai_payments cancelled, nothing activated */
async function lostRecord(c) {
  const it = await intentFor(c); const p = await approved(c, it); onChain(p, true);
  const bus = H.app.ctx.bus, emit = bus.emit.bind(bus);
  bus.emit = (e, x) => (e === "PI_PAYMENT_COMPLETED" && x?.purpose === "ai") ? undefined : emit(e, x);
  try { const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); assert.equal(d.status, 200, d.error); }
  finally { bus.emit = emit; }
  await db().run("UPDATE ai_payments SET status='cancelled', cancelled_at=$1 WHERE intent_id=$2", [new Date().toISOString(), it.id]);
  return { it, p };
}

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, aiOpts: { env: {}, jobs: false }, ...aiOn() });
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const j = await r.json().catch(() => ({})); return { ...j, body: j, status: r.status };
  };
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("1 Plus: cancel after the wallet signed is refused (409); Pi's later confirmation activates Plus exactly once", async () => {
  const c = await mk("pc_one"); const it = await intentFor(c); const p = await approved(c, it);
  onChain(p, false); // signed: txid on chain, Pi has not verified it yet
  const cx = await c.req("POST", "/api/pi/payments/cancel", { paymentId: p.identifier }); await settle();
  assert.equal(cx.status, 409, "a signed payment is never cancelled locally");
  const mid = await state(c, it.id);
  assert.equal(mid.pi, "approved"); assert.equal(mid.ai, "pending"); assert.equal(mid.tier, "free");
  assert.ok(!cancelCalls.includes(p.identifier), "no cancel sent to Pi for a signed payment");
  onChain(p, true);
  const d1 = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); await settle();
  const s1 = await state(c, it.id);
  const d2 = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); await settle();
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", { user: c.id, tx: it.id, purpose: "ai", amount: it.amount }); await settle(); // replayed event
  const s2 = await state(c, it.id);
  assert.equal(d1.status, 200, d1.error); assert.equal(d2.status, 200, d2.error);
  assert.equal(s1.tier, "plus"); assert.equal(s1.ai, "completed"); assert.equal(s1.journal, 1);
  assert.equal(s2.journal, 1, "one journal only"); assert.equal(s2.end, s1.end, "repeat /complete or event never extends again");
});

test("2 other purposes (donation, tip): cancel after txid is 409 too; before signing a cancel still works", async () => {
  const c = await mk("pc_two");
  const mkIntent = async (purpose) => {
    if (purpose === "donation") { const r = await c.req("POST", "/api/pi/payments", { amount: 1, memo: "دعم التطبيق", purpose: "donation" }); assert.equal(r.status, 200, r.error); return r; }
    return H.app.ctx.services.pi.createIntent({ id: c.id }, { amount: 1, memo: "إكرامية", purpose, refId: "post_x" });
  };
  for (const purpose of ["donation", "tip"]) {
    H.app.ctx.rl.w.clear();
    const it = await mkIntent(purpose); const p = await approved(c, it, 1);
    onChain(p, false);
    const cx = await c.req("POST", "/api/pi/payments/cancel", { paymentId: p.identifier });
    assert.equal(cx.status, 409, purpose + ": unverified txid");
    onChain(p, true);
    assert.equal((await c.req("POST", "/api/pi/payments/cancel", { paymentId: p.identifier })).status, 409, purpose + ": verified txid");
    assert.equal((await db().get("SELECT status FROM pi_transactions WHERE id=$1", [it.id])).status, "approved", purpose);
  }
  // regression: nothing signed yet → the member may still cancel (Plus and donation)
  const pit = await intentFor(c); const pp = await approved(c, pit);
  const ok = await c.req("POST", "/api/pi/payments/cancel", { paymentId: pp.identifier }); await settle();
  assert.equal(ok.status, 200, ok.error);
  const s = await state(c, pit.id); assert.equal(s.pi, "cancelled"); assert.equal(s.ai, "cancelled"); assert.equal(s.tier, "free");
  assert.equal(pp.status.cancelled, true, "cancel reached Pi");
});

test("3 no activation without a valid Pi verification (forged event on a cancelled Plus payment; unverified /complete)", async () => {
  const c = await mk("pc_three");
  const it = await intentFor(c);
  assert.equal((await c.req("POST", "/api/pi/payments/cancel", { intentId: it.id })).status, 200); await settle();
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", { user: c.id, tx: it.id, purpose: "ai", amount: it.amount }); await settle();
  const s = await state(c, it.id); assert.equal(s.ai, "cancelled"); assert.equal(s.tier, "free"); assert.equal(s.journal, 0);
  const it2 = await intentFor(c); const p2 = await approved(c, it2); onChain(p2, false);
  const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p2.identifier, txid: "tx_" + p2.identifier }); await settle();
  assert.equal(d.status, 409); assert.equal(d.code, "pi_unverified");
  const s2 = await state(c, it2.id); assert.equal(s2.tier, "free"); assert.equal(s2.ai, "pending");
});

test("4 reconciliation repairs an already-lost record (pi completed, ai cancelled) exactly once", async () => {
  const c = await mk("pc_four"); const { it } = await lostRecord(c);
  const before = await state(c, it.id); assert.equal(before.pi, "completed"); assert.equal(before.ai, "cancelled"); assert.equal(before.tier, "free");
  const r1 = await H.app.ctx.services.pi.reconcile(today()); await settle();
  const mine1 = r1.mismatched.filter((m) => m.id === it.id);
  assert.equal(mine1.length, 1); assert.equal(mine1[0].issue, "completed_effect_replayed"); assert.equal(mine1[0].fixed, true);
  const s1 = await state(c, it.id);
  const r2 = await H.app.ctx.services.pi.reconcile(today()); await settle();
  assert.equal(r2.mismatched.filter((m) => m.id === it.id).length, 0, "second run: nothing to repair");
  const s2 = await state(c, it.id);
  assert.equal(s1.tier, "plus"); assert.equal(s1.ai, "completed"); assert.equal(s2.journal, 1); assert.equal(s2.end, s1.end);
});

test("5 mismatches are rejected: owner, amount (sign-in recovery), txid, purpose and user of the linked Pi record", async () => {
  const a = await mk("pc_five_a"), b = await mk("pc_five_b");
  // owner: another member cannot complete a's payment
  const it = await intentFor(a); const p = await approved(a, it); onChain(p, true);
  const own = await b.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier });
  assert.ok([403, 404].includes(own.status), "owner: " + own.status);
  // txid: a different txid than Pi recorded
  const bad = await a.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_other" }); await settle();
  assert.equal(bad.status, 409); assert.equal(bad.code, "pi_txid_mismatch");
  assert.equal((await state(a, it.id)).tier, "free");
  // amount at sign-in recovery: locally cancelled, Pi reports developer_completed but for another amount → no repair
  const itA = await intentFor(b); const pA = await approved(b, itA); onChain(pA, true); pA.status.developer_completed = true;
  await db().run("UPDATE pi_transactions SET status='cancelled' WHERE id=$1", [itA.id]);
  await db().run("UPDATE ai_payments SET status='cancelled' WHERE intent_id=$1", [itA.id]);
  pA.amount = Number(itA.amount) / 2;
  const inc = await b.req("POST", "/api/pi/payments/incomplete", { payment: { identifier: pA.identifier } }); await settle();
  assert.equal(inc.status, 409, "amount mismatch at recovery");
  const sA = await state(b, itA.id); assert.equal(sA.pi, "cancelled"); assert.equal(sA.ai, "cancelled"); assert.equal(sA.tier, "free");
  // owner at sign-in recovery: a member cannot recover a payment owned by another Pi account
  const o = await mk("pc_five_o"); const itO = await intentFor(o); const pO = await approved(o, itO); onChain(pO, true); pO.status.developer_completed = true;
  await db().run("UPDATE pi_transactions SET status='cancelled' WHERE id=$1", [itO.id]);
  const incO = await b.req("POST", "/api/pi/payments/incomplete", { payment: { identifier: pO.identifier } });
  assert.equal(incO.status, 403, "owner mismatch at recovery");
  assert.equal((await db().get("SELECT status FROM pi_transactions WHERE id=$1", [itO.id])).status, "cancelled");
  // purpose / user of the linked Pi record: a completed Pi record that is not this member's "ai" payment never activates
  const c = await mk("pc_five_c"); const { it: itP } = await lostRecord(c);
  await db().run("UPDATE pi_transactions SET purpose='donation' WHERE id=$1", [itP.id]);
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", { user: c.id, tx: itP.id, purpose: "ai", amount: itP.amount }); await settle();
  assert.equal((await state(c, itP.id)).tier, "free", "purpose mismatch");
  await db().run("UPDATE pi_transactions SET purpose='ai', user_id=$1 WHERE id=$2", [a.id, itP.id]);
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", { user: c.id, tx: itP.id, purpose: "ai", amount: itP.amount }); await settle();
  const sP = await state(c, itP.id); assert.equal(sP.tier, "free", "user mismatch"); assert.equal(sP.ai, "cancelled"); assert.equal(sP.journal, 0);
  assert.equal((await state(a, itP.id)).tier, "free", "the other member is not activated either");
});

test("6 race (S3): a stale local cancel wins, Pi completed → sign-in recovery activates once; concurrent cancel+complete ends Plus once", async () => {
  const c = await mk("pc_six"); const it = await intentFor(c); const p = await approved(c, it);
  onChain(p, true); p.status.developer_completed = true;
  await db().run("UPDATE pi_transactions SET status='cancelled' WHERE id=$1", [it.id]);
  H.app.ctx.bus.emit("PI_PAYMENT_CANCELLED", { user: c.id, tx: it.id, purpose: "ai" }); await settle();
  assert.equal((await state(c, it.id)).ai, "cancelled");
  const i1 = await c.req("POST", "/api/pi/payments/incomplete", { payment: { identifier: p.identifier } }); await settle();
  assert.equal(i1.status, 200, i1.error); assert.equal(i1.body.status, "completed");
  const s1 = await state(c, it.id);
  const i2 = await c.req("POST", "/api/pi/payments/incomplete", { payment: { identifier: p.identifier } }); await settle();
  assert.equal(i2.status, 200, i2.error);
  const r = await H.app.ctx.services.pi.reconcile(today()); await settle();
  assert.equal(r.mismatched.filter((m) => m.id === it.id).length, 0);
  const s2 = await state(c, it.id);
  assert.equal(s1.tier, "plus"); assert.equal(s1.ai, "completed"); assert.equal(s2.journal, 1); assert.equal(s2.end, s1.end);

  // true concurrency: the client's onError cancel and the completion land together
  const d = await mk("pc_six_d"); const itD = await intentFor(d); const pD = await approved(d, itD); onChain(pD, true);
  const [cx, done] = await Promise.all([
    d.req("POST", "/api/pi/payments/cancel", { paymentId: pD.identifier }),
    d.req("POST", "/api/pi/payments/complete", { paymentId: pD.identifier, txid: "tx_" + pD.identifier }),
  ]); await settle();
  assert.equal(done.status, 200, done.error); assert.ok([409, 200].includes(cx.status), "cancel: " + cx.status);
  await H.app.ctx.services.pi.reconcile(today()); await settle();
  const sD = await state(d, itD.id);
  assert.equal(sD.pi, "completed"); assert.equal(sD.ai, "completed"); assert.equal(sD.tier, "plus"); assert.equal(sD.journal, 1);
});
