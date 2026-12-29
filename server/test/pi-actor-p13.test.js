/* REPO-P1.3 — Actor Context on the Pi payment path (services/pi.js), additive only: pi_transactions.meta.actor on intents
 * and refunds (refund keeps meta.by), and an `actorCtx` beside the unchanged `user` / `actor` keys of PI_PAYMENT_* events.
 * Client moves → the payer (personal); reconcile → system "pi.reconcile" (job) or staff (an admin's run); completion replay →
 * system "pi.completion.replay"; refund → staff, or system "pi.refund.auto" for the automatic rules. No schema, status, amount
 * or flow change; old rows (meta without actor) keep working and are never rewritten. SQLite + PostgreSQL. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const ACT = require("../lib/actor");
const APPSTUDIO = "https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login"; // the default (PI_APPSTUDIO_URL unset)

const KEY = "sk_test_DO_NOT_LEAK_123";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`; // access tokens look like opaque secrets
const piCalls = [];
const payments = new Map();
let seq = 0;
const pay = (o) => { const p = { identifier: "pay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: o.memo || "m", metadata: o.metadata || {}, direction: "user_to_app", network: o.network || "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
const onChain = (p, txid, verified = true) => { p.transaction = { txid, verified, _link: "x" }; p.status.transaction_verified = verified; };
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
/* Pi App Studio login stub: at-secret-<uid>-<name> → 200 {sessionToken, user}; "at-secret-down-*" → network error;
 * "at-secret-500-*" → 500; "at-secret-odd-*" → 200 without a user; anything else → 401 */
const studioCalls = [];
async function appStudio(o) {
  const body = JSON.parse(o.body || "{}");
  studioCalls.push({ method: o.method, contentType: o.headers?.["Content-Type"], body, auth: o.headers?.Authorization });
  const t = String(body.accessToken || "");
  if (t.startsWith("at-secret-down-")) throw new TypeError("fetch failed");
  if (t.startsWith("at-secret-500-")) return res(500, { error: "boom" });
  if (t.startsWith("at-secret-odd-")) return res(200, { ok: true });
  const m = /^at-secret-([^-]+)-(.+)$/.exec(t);
  return m ? res(200, { sessionToken: "st-secret-" + m[1], user: { uid: "uid_" + m[1], username: m[2] } }) : res(401, { error: "invalid token" });
}
async function fakeFetch(url, o = {}) {
  if (url === APPSTUDIO) return appStudio(o);
  const u = new URL(url), path = u.pathname, method = o.method || "GET", auth = o.headers?.Authorization || "";
  piCalls.push({ method, path, auth });
  if (path === "/v2/me") {
    const m = /^Bearer at-secret-([^-]+)-(.+)$/.exec(auth);
    return m ? res(200, { uid: "uid_" + m[1], username: m[2], credentials: { scopes: ["username", "payments"] } }) : res(401, { error: "invalid" });
  }
  if (auth !== "Key " + KEY) return res(401, { error: "bad key" });
  const mm = /^\/v2\/payments\/([^/]+)(?:\/(approve|complete|cancel))?$/.exec(path);
  const p = mm && payments.get(decodeURIComponent(mm[1]));
  if (!p) return res(404, { error: "payment_not_found" });
  const body = o.body ? JSON.parse(o.body) : {};
  if (!mm[2]) return res(200, JSON.parse(JSON.stringify(p)));
  if (mm[2] === "approve") { if (p.status.cancelled) return res(400, { error: "cancelled" }); p.status.developer_approved = true; }
  if (mm[2] === "complete") { if (!p.transaction || p.transaction.txid !== body.txid) return res(400, { error: "txid" }); p.status.developer_completed = true; }
  if (mm[2] === "cancel") { if (p.status.developer_completed) return res(400, { error: "completed" }); p.status.cancelled = true; }
  return res(200, JSON.parse(JSON.stringify(p)));
}
const ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_APP_ID: "mujtama-test", PI_MAX_AMOUNT: "100" };

const mk = async (handle) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" }); assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle; return c; };
const linkPi = async (c, uid) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(uid, c.handle), link: true }); assert.equal(r.status, 200, r.error); c.uid = "uid_" + uid; return r; };
/** intent → Pi payment carrying the intent id (what Pi.createPayment does on the client) */
const startPayment = async (c, amount = 1.5, extra = {}) => { const it = await c.req("POST", "/api/pi/payments", { amount, memo: "دعم صانع المحتوى", purpose: "donation", refId: "post_1", ...extra }); assert.equal(it.status, 200, it.error); const p = pay({ uid: c.uid, amount, metadata: it.metadata }); return { it, p }; };

let H, admin, alice, bob;
const db = () => H.app.ctx.db, PI = () => H.app.ctx.services.pi;
const events = [];
const metaOf = async (id) => { const m = (await db().get("SELECT meta FROM pi_transactions WHERE id=$1", [id])).meta; return typeof m === "string" ? JSON.parse(m) : m; };
const tick = () => new Promise((r) => setTimeout(r, 30)); // bus delivery is asynchronous
const evOf = async (e, tx) => { await tick(); return events.filter((x) => x.e === e && x.tx === tx); };
/** the context as another node would receive it over NATS: plain JSON, still a valid Actor Context */
const wire = (c) => { const w = JSON.parse(JSON.stringify(c)); ACT.assertActor(w); return w; };
const SYSN = { reconcile: "pi.reconcile", replay: "pi.completion.replay", refundAuto: "pi.refund.auto" };
const approveAndComplete = async (c, p, txid) => { await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); onChain(p, txid); return c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid }); };

test.before(async () => {
  H = await boot({ piOpts: { env: ENV, fetch: fakeFetch, jobs: false } });
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const j = await r.json().catch(() => ({})); return { ...j, body: j, status: r.status, headers: r.headers };
  };
  for (const e of ["PI_PAYMENT_COMPLETED", "PI_PAYMENT_CANCELLED", "PI_PAYMENT_REFUNDED", "PI_PAYMENT_FAILED"]) H.app.ctx.bus.on(e, (p) => events.push({ e, ...p }));
  admin = await mk("p13_admin"); alice = await mk("p13_alice"); bob = await mk("p13_bob");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  await linkPi(alice, "p13a"); await linkPi(bob, "p13b");
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("personal intent + client completion: meta.actor and the event's actorCtx are the payer; old keys unchanged", async () => {
  const { it, p } = await startPayment(alice, 1.25);
  const m = await metaOf(it.id);
  assert.equal(m.intentId, it.id, "existing meta kept");
  assert.deepEqual(wire(m.actor), { v: 1, actingAccountId: alice.id, actorUserId: alice.id, actorRole: "self", actorType: "user", via: "http", systemName: null });
  assert.equal((await approveAndComplete(alice, p, "tx_p13_1")).status, 200);
  const [ev] = await evOf("PI_PAYMENT_COMPLETED", it.id); assert.ok(ev, "completed event");
  assert.equal(ev.user, alice.id); assert.equal(ev.actor, alice.id, "legacy `actor` keeps its meaning (the payer)");
  assert.equal(wire(ev.actorCtx).actorUserId, alice.id); assert.equal(ev.actorCtx.actorType, "user");
  assert.deepEqual(Object.keys(ev).filter((k) => k !== "e" && k !== "actorCtx").sort(), ["actor", "amount", "direction", "network", "paymentId", "piUid", "purpose", "refId", "tx", "txid", "user"], "no other key changed");
});

test("feature services (no actor passed) still work and record the person; an actor for another account is refused; an org cannot pay", async () => {
  const row = await db().get("SELECT * FROM users WHERE id=$1", [bob.id]);
  const it = await PI().createIntent(row, { amount: 1, memo: "ميزة", purpose: "donation" });
  assert.equal((await metaOf(it.id)).actor.actorUserId, bob.id);
  await assert.rejects(() => PI().createIntent(row, { amount: 1, memo: "x", purpose: "donation" }, { actor: ACT.personal(alice.id) }), /another account/);
  const n0 = Number((await db().get("SELECT COUNT(*) n FROM pi_transactions")).n);
  const org = (await alice.req("POST", "/api/orgs", { name: "مؤسسة الدفع", handle: "p13_org" })).org.id;
  const orgRow = await db().get("SELECT * FROM users WHERE id=$1", [org]);
  await assert.rejects(() => PI().createIntent(orgRow, { amount: 1, memo: "x", purpose: "donation" }), (e) => e.code === "pi_not_linked", "unchanged: an organisation has no Pi link");
  // /api/pi/* always runs as the person, even with X-Act-As
  const asOrg = await alice.req("POST", "/api/pi/payments", { amount: 1, memo: "x", purpose: "donation" }, { "X-Act-As": org });
  assert.equal(asOrg.status, 200, asOrg.error);
  const t = await db().get("SELECT user_id FROM pi_transactions WHERE id=$1", [asOrg.id]); assert.equal(t.user_id, alice.id);
  assert.equal((await metaOf(asOrg.id)).actor.actingAccountId, alice.id);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM pi_transactions")).n), n0 + 1);
});

test("client cancel: CANCELLED carries the payer's context", async () => {
  const { it } = await startPayment(bob, 1);
  const r = await bob.req("POST", "/api/pi/payments/cancel", { intentId: it.id });
  assert.equal(r.status, 200, r.error);
  const [ev] = await evOf("PI_PAYMENT_CANCELLED", it.id); assert.ok(ev);
  assert.equal(ev.actor, bob.id); assert.equal(wire(ev.actorCtx).actorUserId, bob.id);
});

test("refund: staff by an admin, system for the automatic rules; meta keeps `by`; refund_of kept; idempotent", async () => {
  const { it, p } = await startPayment(bob, 2); await approveAndComplete(bob, p, "tx_p13_r");
  const r = await admin.req("POST", `/api/admin/pi/payments/${it.id}/refund`, { note: "خطأ", txid: "tx_p13_back" });
  assert.equal(r.status, 200, r.error);
  const back = await db().get("SELECT * FROM pi_transactions WHERE id=$1", [r.refundId]);
  assert.equal(back.refund_of, it.id); assert.equal(back.user_id, bob.id);
  const m = await metaOf(r.refundId); assert.equal(m.by, admin.id, "legacy by kept"); assert.equal(m.note, "خطأ");
  assert.deepEqual(wire(m.actor), { v: 1, actingAccountId: bob.id, actorUserId: admin.id, actorRole: null, actorType: "staff", via: "http", systemName: null });
  const [ev] = await evOf("PI_PAYMENT_REFUNDED", it.id); assert.ok(ev);
  assert.equal(ev.user, bob.id); assert.equal(ev.actor, bob.id, "legacy `actor` unchanged"); assert.equal(ev.actorCtx.actorType, "staff");
  assert.equal((await admin.req("POST", `/api/admin/pi/payments/${it.id}/refund`, {})).status, 200, "idempotent");
  assert.equal((await evOf("PI_PAYMENT_REFUNDED", it.id)).length, 1);
  const orig = await db().get("SELECT user_id, amount, status FROM pi_transactions WHERE id=$1", [it.id]); assert.deepEqual([orig.user_id, Number(orig.amount), orig.status], [bob.id, 2, "refunded"]);
  // the automatic rules call refund with their SYSTEM user
  const { it: it2, p: p2 } = await startPayment(bob, 1); await approveAndComplete(bob, p2, "tx_p13_r2");
  const r2 = await PI().refund({ id: "system", role: "admin", handle: "system" }, it2.id, { note: "تلقائي" });
  const m2 = await metaOf(r2.refundId); assert.equal(m2.by, "system");
  assert.equal(wire(m2.actor).actorType, "system"); assert.equal(m2.actor.systemName, SYSN.refundAuto);
  assert.equal((await evOf("PI_PAYMENT_REFUNDED", it2.id))[0].actorCtx.systemName, SYSN.refundAuto);
});

test("reconcile: job → system \"pi.reconcile\", an admin's run → staff; expiry of stale intents carries the same", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { it: a, p: pa } = await startPayment(alice, 1); await alice.req("POST", "/api/pi/payments/approve", { paymentId: pa.identifier }); onChain(pa, "tx_p13_A");
  const e = await alice.req("POST", "/api/pi/payments", { amount: 1, memo: "قديم", purpose: "donation" });
  await db().run("UPDATE pi_transactions SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 3 * 864e5).toISOString(), e.id]);
  const jr = await PI().reconcile(today, { trigger: "job" });
  const [ca] = await evOf("PI_PAYMENT_COMPLETED", a.id); assert.ok(ca, "fixed by the job " + JSON.stringify(jr.mismatched));
  assert.equal(ca.actor, alice.id); assert.equal(wire(ca.actorCtx).actorType, "system"); assert.equal(ca.actorCtx.systemName, SYSN.reconcile); assert.equal(ca.actorCtx.actingAccountId, alice.id); assert.equal(ca.actorCtx.via, "job");
  const [ce] = await evOf("PI_PAYMENT_CANCELLED", e.id); assert.ok(ce, "stale intent expired"); assert.equal(ce.actorCtx.systemName, SYSN.reconcile);
  // an admin-triggered run → staff
  const { it: b, p: pb } = await startPayment(bob, 1); await bob.req("POST", "/api/pi/payments/approve", { paymentId: pb.identifier }); pb.status.cancelled = true;
  const run = await admin.req("POST", "/api/admin/pi/reconcile", { date: today }); assert.equal(run.status, 200, run.error);
  const [cb] = await evOf("PI_PAYMENT_CANCELLED", b.id); assert.ok(cb);
  assert.equal(cb.actor, bob.id); assert.equal(wire(cb.actorCtx).actorType, "staff"); assert.equal(cb.actorCtx.actorUserId, admin.id); assert.equal(cb.actorCtx.actingAccountId, bob.id);
});

test("completion replay is system \"pi.completion.replay\", never the payer", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { it, p } = await startPayment(alice, 3); await approveAndComplete(alice, p, "tx_p13_ai");
  // a completed `ai` payment whose subscription effect never landed (the replay case)
  await db().run("UPDATE pi_transactions SET purpose='ai' WHERE id=$1", [it.id]);
  await db().run("INSERT INTO ai_payments(id,user_id,plan_id,amount,intent_id,status,created_at) VALUES($1,$2,'plan_x',3,$3,'pending',$4)", ["aip_p13", alice.id, it.id, new Date().toISOString()]);
  const before = (await evOf("PI_PAYMENT_COMPLETED", it.id)).length;
  await PI().reconcile(today, { trigger: "job" });
  const evs = await evOf("PI_PAYMENT_COMPLETED", it.id); assert.equal(evs.length, before + 1, "re-emitted once");
  const ev = evs.at(-1); assert.equal(ev.actor, alice.id); assert.equal(ev.user, alice.id);
  assert.equal(wire(ev.actorCtx).actorType, "system"); assert.equal(ev.actorCtx.systemName, SYSN.replay); assert.equal(ev.actorCtx.actorUserId, null);
});

test("legacy rows (meta without actor) complete and refund normally and are never rewritten (no backfill)", async () => {
  const { it, p } = await startPayment(bob, 1.5);
  await db().run("UPDATE pi_transactions SET meta=$1 WHERE id=$2", [{ intentId: it.id }, it.id]); // as written before P1.3
  assert.equal((await approveAndComplete(bob, p, "tx_p13_old")).status, 200);
  assert.deepEqual(await metaOf(it.id), { intentId: it.id }, "old meta untouched");
  const [ev] = await evOf("PI_PAYMENT_COMPLETED", it.id); assert.equal(ev.actorCtx.actorUserId, bob.id, "the transition still names its actor");
  const r = await admin.req("POST", `/api/admin/pi/payments/${it.id}/refund`, { note: "قديم" }); assert.equal(r.status, 200, r.error);
  assert.deepEqual(await metaOf(it.id), { intentId: it.id }, "still untouched after the refund");
});

test("refund from a feature service with no actor (the market seller's cancel path): recorded as system pi.refund.record, never as a person; the payment is refunded", async () => {
  const { it, p } = await startPayment(bob, 1); await approveAndComplete(bob, p, "tx_p13_rec");
  const seller = { id: alice.id, role: "user" }; // market.act passes the seller's user row
  const r = await PI().refund(seller, it.id, { note: "إلغاء طلب من السوق بواسطة البائع" });
  assert.equal(r.status, "refunded");
  assert.equal((await db().get("SELECT status FROM pi_transactions WHERE id=$1", [it.id])).status, "refunded", "no longer completed");
  const [ev] = await evOf("PI_PAYMENT_REFUNDED", it.id); assert.ok(ev);
  assert.equal(ev.user, bob.id); assert.equal(ev.actor, bob.id); // old keys unchanged
  const c = wire(ev.actorCtx);
  assert.equal(c.actorType, "system"); assert.equal(c.systemName, "pi.refund.record"); assert.equal(c.actingAccountId, bob.id);
  assert.equal(c.actorUserId, null, "neither the seller nor the buyer");
  const m = await metaOf(r.refundId); assert.equal(m.by, alice.id, "`by` kept"); assert.deepEqual(m.actor, c);
});
test("refund with an explicit actor: that context is recorded; one for another account or an invalid one is refused before anything changes", async () => {
  const { it, p } = await startPayment(alice, 1); await approveAndComplete(alice, p, "tx_p13_exp");
  const bad = [ACT.staff({ id: admin.id, role: "admin" }, bob.id), { actorType: "user" }];
  for (const a of bad) await assert.rejects(() => PI().refund({ id: bob.id, role: "user" }, it.id, { note: "x" }, { actor: a }));
  assert.equal((await db().get("SELECT status FROM pi_transactions WHERE id=$1", [it.id])).status, "completed", "nothing moved");
  assert.equal((await evOf("PI_PAYMENT_REFUNDED", it.id)).length, 0, "no event");
  const explicit = ACT.staff({ id: admin.id, role: "admin" }, alice.id);
  const r = await PI().refund({ id: bob.id, role: "user" }, it.id, { note: "صريح" }, { actor: explicit });
  const [ev] = await evOf("PI_PAYMENT_REFUNDED", it.id);
  assert.deepEqual(wire(ev.actorCtx), JSON.parse(JSON.stringify(explicit))); assert.equal(ev.user, alice.id); assert.equal(ev.actor, alice.id);
  assert.deepEqual((await metaOf(r.refundId)).actor, JSON.parse(JSON.stringify(explicit)));
});
