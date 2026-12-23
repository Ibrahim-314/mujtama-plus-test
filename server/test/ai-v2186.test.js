/* v2.186 → v2.188 — Plus honesty, now keyed to the AI Core. Injectable clock, SQLite or TEST_DATABASE_URL.
 * v2.188: the app-paid AI parts this suite used to cover (OPENROUTER_API_KEY one-key switch-on, embeddings fallback, the admin
 * provider probe) were removed with the old AI architecture. What stays: the Plus plan feature `ai_hub` («مركز الذكاء بحسابك
 * الخاص») works only while the AI Core vault is configured; while it is off Plus is not sold (409 ai_unavailable — subscribe,
 * renew and membership subscribe), existing access is kept, and live subscriptions get the outage credit (+1 day per full day,
 * idempotent, cleared when back on). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { coreOpts } = require("./ai-core-stub");

const DAY = 864e5;
let offset = 0;
const now = () => new Date(Date.now() + offset);

let H, admin, sara, bob, omar;
const db = () => H.app.ctx.db, S = () => H.app.ctx.services;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const grant = async (c, days = 30) => S().ai.grant({ id: admin.id }, { user: c.handle, days });
const endOf = async (c) => new Date((await db().get("SELECT period_end FROM ai_subscriptions WHERE user_id=$1", [c.id])).period_end).getTime();
let vaultOn = true;
const setHub = (on) => { vaultOn = on; };

test.before(async () => {
  H = await boot({ aiOpts: { env: {}, now, jobs: false }, membershipOpts: { now }, ...coreOpts() });
  const v = H.app.ctx.aiCore.vault, real = v.configured; v.configured = () => vaultOn && real();
  admin = await mk("v86_admin"); sara = await mk("v86_sara"); bob = await mk("v86_bob"); omar = await mk("v86_omar");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); setHub(true); });

test("config: sellable + per-feature status; subscribe and renew refused with 409 ai_unavailable while off; access kept", async () => {
  const anon = new H.Client();
  let c = await anon.req("GET", "/api/ai/config");
  assert.equal(c.sellable, true); assert.equal(c.plans[0].sellable, true);
  assert.deepEqual(c.plans[0].featureStatus.filter((f) => f.key === "ai_hub").map((f) => [f.key, f.available, f.status]), [["ai_hub", true, "شغّالة"]]);
  assert.ok(!c.plans[0].features.includes("translate") && !c.plans[0].features.includes("assistant"), "app-paid AI keys gone from Plus");
  // on → the sale reaches the Pi step (Pi is off in this suite)
  assert.equal((await sara.req("POST", "/api/ai/subscribe", {})).code, "not_configured");
  setHub(false);
  c = await anon.req("GET", "/api/ai/config");
  assert.equal(c.sellable, false); assert.equal(c.plans[0].sellable, false); assert.equal(c.plans[0].unavailableNote, "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً");
  assert.deepEqual(c.plans[0].featureStatus.find((f) => f.key === "ai_hub"), { key: "ai_hub", label: S().ai.FEATURES.ai_hub, available: false, status: "قريباً" });
  assert.equal(c.features.ai_hub.available, false);
  for (const path of ["/api/ai/subscribe", "/api/membership/subscribe"]) {
    H.app.ctx.rl.w.clear();
    const r = await sara.req("POST", path, {});
    assert.equal(r.status, 409, path); assert.equal(r.code, "ai_unavailable"); assert.equal(r.error, "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً");
  }
  const plans = await anon.req("GET", "/api/membership/plans");
  assert.equal(plans.plus.sellable, false); assert.equal(plans.plus.features.find((f) => f.key === "ai_hub").status, "قريباً");
  // a live subscriber cannot renew either, but keeps access (nothing cancelled)
  await grant(bob, 10);
  assert.equal((await bob.req("POST", "/api/ai/subscribe", {})).code, "ai_unavailable");
  assert.equal((await bob.req("GET", "/api/ai/me")).entitlements.ai_hub, true);
  assert.equal((await bob.req("GET", "/api/membership/me")).tier, "plus");
  // vault back → sellable again
  setHub(true);
  assert.equal((await anon.req("GET", "/api/ai/config")).sellable, true);
  await db().run("DELETE FROM ai_subscriptions"); await db().run("DELETE FROM assistant_meta WHERE key='ai_outage'");
});

test("compensation: +1 day per full day of outage to live subscriptions, idempotent, cleared when back on", async () => {
  offset = 0;
  await grant(sara, 30); await grant(omar, 5);
  const s0 = await endOf(sara), o0 = await endOf(omar);
  assert.deepEqual(await S().ai.compensate(), { outage: false, credited: 0, days: 0 }, "all on → nothing");
  setHub(false);
  const first = await S().ai.compensate(); assert.equal(first.outage, true); assert.equal(first.credited, 0, "the outage starts now");
  offset = 0.6 * DAY; assert.equal((await S().ai.compensate()).credited, 0, "no full day yet");
  offset = 1.2 * DAY;
  const one = await S().ai.compensate(); assert.equal(one.credited, 2); assert.equal(one.days, 1);
  assert.equal(await endOf(sara), s0 + DAY); assert.equal(await endOf(omar), o0 + DAY);
  assert.equal((await S().ai.compensate()).credited, 0, "same day twice → no second credit");
  assert.equal((await S().ai.maintain()).compensated, 0, "the leased job runs the same idempotent step");
  assert.equal(await endOf(sara), s0 + DAY);
  offset = 3.5 * DAY;
  const r = await S().ai.maintain(); assert.equal(r.compensated, 2);
  assert.equal(await endOf(sara), s0 + 3 * DAY, "three full days in total"); assert.equal(await endOf(omar), o0 + 3 * DAY);
  const st = await S().ai.providers(); assert.equal(st.outage.creditedDays, 3); assert.equal(st.sellable, false);
  // two concurrent runs on the next day credit once
  offset = 4.5 * DAY;
  const both = await Promise.all([S().ai.compensate(), S().ai.compensate()]);
  assert.equal(both.reduce((n, x) => n + x.credited, 0), 2); assert.equal(await endOf(sara), s0 + 4 * DAY);
  assert.ok(await db().get("SELECT 1 x FROM audit_log WHERE action='ai_outage_credit'"), "audited (no money, no ledger)");
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM ledger_journal WHERE source='ai'").catch(() => ({ n: 0 }))).n), 0);
  // back on → the outage row is removed; a later outage starts afresh
  setHub(true);
  assert.equal((await S().ai.compensate()).outage, false);
  assert.equal(await db().get("SELECT 1 x FROM assistant_meta WHERE key='ai_outage'"), undefined);
  offset = 0; await db().run("DELETE FROM ai_subscriptions");
});

