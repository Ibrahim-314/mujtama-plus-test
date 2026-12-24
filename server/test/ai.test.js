/* Phase 41 — AI subscriptions «مجتمع بلس Plus» + real translation + interface languages. Stubbed Pi Platform API (same stub as
 * ads/market tests via config.piOpts), stubbed translation provider via config.translateOpts.provider, injectable clock.
 * SQLite by default and PostgreSQL with TEST_DATABASE_URL.
 * v2.188: the translate feature and app-paid AI metering were removed (AI Core, BYOK); this suite keeps the Plus membership + Pi
 * subscription engine, i18n, grants, refunds, maintenance and finance. Original coverage:
 * Covers: migration 024 (down/up, static additive), pure helpers (language detection, hashing, provider selection + privacy flags,
 * provider HTTP shapes for deepl/openai/libre), i18n (config, user language, admin overrides, versions, aggregated misses),
 * entitlements (402 + upsell, minors 403, price unset, Pi off → not_configured, admin price), Pi subscription (intent purpose ai →
 * active, ledger journal platform:ai, renew extends, cancel/resume, refund cuts the period), staff grants/revoke, translation of
 * posts/comments/messages (access checks, same-language free, shared cache across users, scopes, E2EE plaintext with consent,
 * never cached, private-provider rule for messages, delete purges), caps (usage_limit, budget_exhausted), batch, legacy route,
 * no provider → 503 not_configured, maintenance (reminder once, expiry), finance (revenue vs provider cost), compliance map. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { coreOpts } = require("./ai-core-stub"); // v2.188: Plus is sold only while ai_hub works (AI Core vault configured)
const AD = (...a) => require("./admin-shim").shim(H)(...a); // v2.167: removed admin routes → service fixtures (see admin-shim.js)

const KEY = "sk_test_ai_41";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "aipay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: o.memo || "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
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
  if (mm[2] === "cancel") p.status.cancelled = true;
  return res(200, JSON.parse(JSON.stringify(p)));
}
const PI_ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_MAX_AMOUNT: "1000" };
const DAY = 864e5;
let offset = 0;
const now = () => new Date(Date.now() + offset);

let H, admin, sara, omar, lina, minnie, bob;
const db = () => H.app.ctx.db;
const ai = () => H.app.ctx.services.ai;
const P = {};
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.equal(r.status, 200, r.error); c.uid = "uid_" + c.handle.replace(/_/g, ""); };
const settle = async () => { await H.app.ctx.services.paid.settle(); await ai().settle(); };
async function payIntent(c, intent) {
  const p = pay({ uid: c.uid, amount: intent.amount, metadata: intent.metadata });
  const a = await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); assert.equal(a.status, 200, a.error);
  p.transaction = { txid: "tx_" + p.identifier, verified: true }; p.status.transaction_verified = true;
  const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); assert.equal(d.status, 200, d.error);
  await settle();
  return p;
}
const check = async () => { const r = await admin.req("GET", "/api/admin/ledger/check"); assert.equal(r.status, 200); assert.equal(r.balanced, true, JSON.stringify(r.imbalances)); };
const balance = async (account) => { const r = await db().get("SELECT COALESCE(SUM(credit),0) AS c, COALESCE(SUM(debit),0) AS d FROM ledger_entries WHERE account=$1", [account]); return (Number(r.c) - Number(r.d)) / 1e7; };
const post = async (c, text, extra = {}) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", "/api/posts", { text, ...extra }); assert.equal(r.status, 200, r.error); return r.post.id; };

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false, now },
    aiOpts: { env: {}, now, jobs: false }, ...coreOpts() });
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, status: r.status, headers: r.headers };
  };
  admin = await mk("ai_admin"); sara = await mk("ai_sara"); omar = await mk("ai_omar"); lina = await mk("ai_lina"); minnie = await mk("ai_minnie"); bob = await mk("ai_bob");
  assert.equal((await db().get("SELECT role FROM users WHERE id=$1", [admin.id])).role, "admin");
  for (const c of [sara, omar, minnie]) await linkPi(c);
  assert.equal((await minnie.req("POST", "/api/age", { birthDate: "2012-05-01" })).status, 200);
  P.en = await post(bob, "Learning to code step by step is the best way to start your career in tech");
  P.ar = await post(bob, "تعلم البرمجة خطوة بخطوة هو أفضل طريق لبدء مسيرتك");
  P.fr = await post(lina, "Nous organisons une rencontre pour les développeurs à Djeddah cette semaine");
  P.priv = await post(bob, "This post is only for my followers and nobody else", { visibility: "followers" });
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("migration 024: down/up reversible and purely additive", async () => {
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '024_ai_translate' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "024_ai_translate"]);
  await assert.rejects(() => db().get("SELECT 1 FROM ai_plans"));
  assert.ok(Number((await db().get("SELECT COUNT(*) n FROM ad_campaigns")).n) >= 0, "023 tables untouched");
  assert.deepEqual(await mig.up(db()), ["024_ai_translate", ...later]);
  for (const t of ["ai_plans", "ai_subscriptions", "ai_payments", "ai_usage_legacy", "ai_period_stats_legacy", "translations_cache_legacy", "translate_prefs_legacy", "ui_strings", "ui_string_misses"]) assert.equal(Number((await db().get(`SELECT COUNT(*) n FROM ${t}`)).n), 0, t); // v2.188: 100 archives the AI ones
  const s = require("../scripts/verify-migrations").staticCheck();
  assert.equal(s.ok, true, s.problems.join("\n"));
  assert.ok(s.seen.some((x) => x.file === "024_ai_translate.js"));
});

test("i18n (free): languages, user language, admin string overrides, versions, aggregated misses", async () => {
  const anon = new H.Client();
  const cfg = await anon.req("GET", "/api/i18n/config");
  assert.equal(cfg.status, 200);
  assert.deepEqual(cfg.languages.map((l) => l.code + ":" + l.dir), ["ar:rtl", "en:ltr"]);
  assert.equal(cfg.default, "ar"); assert.equal(cfg.free, true);
  assert.equal((await anon.req("GET", "/api/i18n/strings?lang=xx")).code, "lang_unsupported");
  assert.equal((await sara.req("PUT", "/api/me/lang", { lang: "de" })).status, 400);
  // v2.67: the interface is Arabic + English only — fr / ur are rejected on write …
  for (const L of ["fr", "ur"]) { const r = await sara.req("PUT", "/api/me/lang", { lang: L }); assert.equal(r.status, 400); assert.equal(r.code, "lang_unsupported"); }
  for (const L of ["fr", "ur"]) assert.equal((await anon.req("GET", "/api/i18n/strings?lang=" + L)).code, "lang_unsupported");
  assert.deepEqual(Object.keys((await anon.req("GET", "/api/i18n/config")).versions), ["ar", "en"]);
  const ml = await sara.req("PUT", "/api/me/lang", { lang: "en" });
  assert.deepEqual([ml.lang, ml.dir], ["en", "ltr"]);
  assert.equal((await sara.req("GET", "/api/me/lang")).lang, "en");
  assert.equal((await db().get("SELECT lang FROM users WHERE id=$1", [sara.id])).lang, "en");
  // … and a stored legacy fr / ur reads back as English (no migration needed)
  for (const L of ["fr", "ur"]) { await db().run("UPDATE users SET lang=$1 WHERE id=$2", [L, sara.id]); assert.deepEqual(await sara.req("GET", "/api/me/lang").then((r) => [r.lang, r.dir]), ["en", "ltr"]); }
  await db().run("UPDATE users SET lang=$1 WHERE id=$2", ["xx", sara.id]); assert.equal((await sara.req("GET", "/api/me/lang")).lang, "ar");
  await sara.req("PUT", "/api/me/lang", { lang: "en" });
  // admin overrides
  assert.equal((await sara.req("PUT", "/api/admin/i18n/strings", { key: "الرئيسية", lang: "en", text: "Home (edited)" })).status, 403);
  const v0 = (await anon.req("GET", "/api/i18n/strings?lang=en")).version;
  assert.equal((await admin.req("PUT", "/api/admin/i18n/strings", { key: "<b>", lang: "en", text: "x" })).code, "string_invalid");
  assert.equal((await admin.req("PUT", "/api/admin/i18n/strings", { key: "الرئيسية", lang: "en", text: "<script>" })).code, "string_invalid");
  const put = await admin.req("PUT", "/api/admin/i18n/strings", { key: "الرئيسية", lang: "en", text: "Home (edited)" });
  assert.equal(put.status, 200, put.error);
  const s = await anon.req("GET", "/api/i18n/strings?lang=en");
  assert.equal(s.strings["الرئيسية"], "Home (edited)"); assert.notEqual(s.version, v0, "version busts on write"); assert.equal(s.dir, "ltr");
  assert.equal((await anon.req("GET", "/api/i18n/config")).versions.en, s.version);
  const list = await admin.req("GET", "/api/admin/i18n/strings?lang=en&q=edited");
  assert.equal(list.items.length, 1); assert.equal(list.items[0].updatedBy, admin.id);
  // misses: aggregated, Arabic sources only, no user ids
  for (const c of [anon, sara]) assert.equal((await c.req("POST", "/api/i18n/missing", { lang: "en", keys: ["إعدادات الخصوصية", "إعدادات الخصوصية", "plain", "الرئيسية"] })).counted, 2);
  assert.equal((await anon.req("POST", "/api/i18n/missing", { lang: "ar", keys: ["x"] })).counted, 0);
  const miss = await admin.req("GET", "/api/admin/i18n/missing?lang=en");
  assert.equal(miss.items.find((m) => m.key === "إعدادات الخصوصية").count, 2);
  const cols = (await db().all("SELECT * FROM ui_string_misses")).flatMap((r) => Object.values(r).map(String));
  for (const u of [sara.id]) assert.ok(!cols.includes(u), "no user id in ui_string_misses");
  // writing an override clears its miss
  await admin.req("PUT", "/api/admin/i18n/strings", { key: "إعدادات الخصوصية", lang: "en", text: "Privacy settings (edited)" });
  assert.ok(!(await admin.req("GET", "/api/admin/i18n/missing?lang=en")).items.some((m) => m.key === "إعدادات الخصوصية"));
  const del = await admin.req("DELETE", "/api/admin/i18n/strings", { key: "الرئيسية", lang: "en" });
  assert.equal(del.deleted, 1);
  assert.equal((await anon.req("GET", "/api/i18n/strings?lang=en")).strings["الرئيسية"], undefined);
});

test("entitlements: 402 + upsell for non-subscribers, minors 403, fixed price, Pi off", async () => {
  const cfg = await new H.Client().req("GET", "/api/ai/config");
  assert.equal(cfg.status, 200);
  assert.equal(cfg.plans[0].slug, "ai_plus"); assert.equal(cfg.plans[0].name, "مجتمع بلس Plus"); // v2.156: the plan is the Plus membership assert.deepEqual(cfg.plans[0].features, ["translate"]);
  assert.equal(cfg.plans[0].price, 10, "v2.167: the fixed Plus price (app-defaults)"); assert.equal(cfg.plans[0].priceNote, undefined);
  assert.equal(cfg.features.translate, undefined, "v2.188: translate removed"); assert.equal(cfg.features.ai_hub.byok, true);
  const me = await sara.req("GET", "/api/ai/me");
  assert.equal(me.subscription, null); assert.deepEqual(me.entitlements, { ai_hub: false });
  await assert.rejects(ai().requireFeature(sara.id, "ai_hub"), (e) => e.status === 402 && e.code === "subscription_required" && e.details.upsell.plan.slug === "ai_plus");
  assert.equal((await minnie.req("POST", "/api/ai/subscribe", {})).code, "minor_restricted");
  assert.equal((await sara.req("POST", "/api/ai/subscribe", { plan: "nope" })).status, 404);
  // v2.167: no admin price route (404); the fixture below sets 2.5 through the service so the numbers of the later tests hold
  assert.equal((await AD(sara, "PUT", "/api/admin/ai/plans/ai_plus", { price: 1 })).status, 404);
  assert.equal((await AD(admin, "PUT", "/api/admin/ai/plans/ai_plus", { price: -1 })).code, "plan_invalid");
  const up = await AD(admin, "PUT", "/api/admin/ai/plans/ai_plus", { price: 2.5 });
  assert.equal(up.status, 200, up.error); assert.equal(up.plan.price, 2.5); assert.deepEqual(up.plan.limits, {}, "v2.188: no app-paid AI caps");
  assert.equal((await AD(admin, "GET", "/api/admin/ai/plans")).plans[0].priceSetBy, "admin");
  // Pi off
  const pis = H.app.ctx.services.pi, orig = pis.enabled;
  pis.enabled = () => false;
  try {
    const r = await sara.req("POST", "/api/ai/subscribe", {});
    assert.equal(r.status, 409); assert.equal(r.code, "not_configured"); assert.equal(r.error, "مدفوعات Pi غير مفعّلة بعد");
    assert.equal((await new H.Client().req("GET", "/api/ai/config")).piNote, "مدفوعات Pi غير مفعّلة بعد");
  } finally { pis.enabled = orig; }
  assert.equal((await lina.req("POST", "/api/ai/subscribe", {})).code, "pi_not_linked");
});

test("subscription: Pi intent purpose ai → active + ledger platform:ai; renew extends; cancel/resume", async () => {
  const s = await sara.req("POST", "/api/ai/subscribe", {});
  assert.equal(s.status, 200, s.error); assert.equal(s.intent.amount, 2.5);
  const tx = await db().get("SELECT purpose, ref_id FROM pi_transactions WHERE id=$1", [s.intent.id]);
  assert.deepEqual({ ...tx }, { purpose: "ai", ref_id: "ai_plus" });
  assert.equal((await sara.req("POST", "/api/ai/subscribe", {})).intent.id, s.intent.id, "open intent reused");
  await payIntent(sara, s.intent);
  const me = await sara.req("GET", "/api/ai/me");
  assert.equal(me.subscription.state, "active"); assert.equal(me.subscription.source, "pi"); assert.equal(me.entitlements.ai_hub, true);
  assert.ok(me.subscription.daysLeft >= 29 && me.subscription.daysLeft <= 30);
  assert.equal(await balance("platform:ai"), 2.5);
  assert.equal((await db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind='ai_subscribed'", [sara.id])).length, 1);
  const end1 = Date.parse(me.subscription.periodEnd);
  const s2 = await sara.req("POST", "/api/ai/subscribe", {});
  await payIntent(sara, s2.intent);
  const me2 = await sara.req("GET", "/api/ai/me");
  assert.equal(Date.parse(me2.subscription.periodEnd) - end1, 30 * DAY, "renewing early extends from the current end");
  assert.equal(await balance("platform:ai"), 5);
  const c = await sara.req("POST", "/api/ai/subscription/cancel", {});
  assert.equal(c.subscription.cancelAtPeriodEnd, true); assert.equal(c.subscription.state, "active", "access stays until the end");
  assert.equal((await sara.req("POST", "/api/ai/subscription/resume", {})).subscription.cancelAtPeriodEnd, false);
  assert.equal((await omar.req("POST", "/api/ai/subscription/cancel", {})).code, "invalid_state");
  // omar subscribes too (for the shared-cache test)
  const o = await omar.req("POST", "/api/ai/subscribe", {}); await payIntent(omar, o.intent);
  assert.equal((await omar.req("GET", "/api/ai/me")).entitlements.ai_hub, true);
  await check();
});

test("staff grants/revoke, refund cuts the period, maintenance (reminder once, expiry), finance, compliance map", async () => {
  assert.equal((await AD(sara, "POST", "/api/admin/ai/grants", { user: "ai_lina", days: 7 })).status, 404);
  assert.equal((await AD(admin, "POST", "/api/admin/ai/grants", { user: "ai_lina", days: 0 })).status, 400);
  const g = await AD(admin, "POST", "/api/admin/ai/grants", { user: "@ai_lina", days: 7, note: "شريك" });
  assert.equal(g.status, 200, g.error); assert.equal(g.subscription.source, "grant"); assert.equal(g.subscription.daysLeft, 7);
  assert.equal((await lina.req("GET", "/api/ai/me")).entitlements.ai_hub, true);
  assert.equal((await AD(admin, "POST", "/api/admin/ai/grants", { user: "ai_minnie", days: 3 })).status, 200, "grants are allowed for minors (no payment)");
  const rv = await AD(admin, "POST", "/api/admin/ai/grants/revoke", { user: "ai_minnie" });
  assert.equal(rv.subscription.state, "revoked");
  assert.equal((await minnie.req("GET", "/api/ai/me")).entitlements.ai_hub, false);
  assert.ok((await AD(admin, "GET", "/api/admin/ai/subscribers?state=active")).items.some((x) => x.user.handle === "ai_lina"));
  // refund omar's only payment → period cut, access ends, reversing journal
  const op = await db().get("SELECT * FROM ai_payments WHERE user_id=$1 AND status='completed'", [omar.id]);
  await H.app.ctx.services.pi.refund({ id: admin.id }, op.intent_id, { note: "طلب استرداد" });
  await settle();
  assert.equal((await db().get("SELECT status FROM ai_payments WHERE id=$1", [op.id])).status, "refunded");
  assert.equal((await omar.req("GET", "/api/ai/me")).entitlements.ai_hub, false);
  assert.equal(await balance("platform:ai"), 5, "sara 2×2.5 kept, omar's 2.5 reversed");
  await check();
  // maintenance: reminder 3 days before the end (once), then expiry
  const end = Date.parse((await lina.req("GET", "/api/ai/me")).subscription.periodEnd);
  const sub = await db().get("SELECT id FROM ai_subscriptions WHERE user_id=$1", [lina.id]);
  await db().run("UPDATE ai_subscriptions SET source='pi' WHERE id=$1", [sub.id]);
  offset = end - Date.now() - 2 * DAY;
  assert.equal((await ai().maintain()).reminded, 1);
  assert.equal((await ai().maintain()).reminded, 0, "once per period");
  offset = end - Date.now() + 1000;
  assert.equal((await ai().maintain()).expired, 1);
  offset = 0;
  assert.equal((await db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind='ai_expired'", [lina.id])).length, 1);
  const href = require("../lib/notify-lib").hrefFor({ kind: "ai_expired", ref: "ai_plus" });
  assert.equal(href, "/#/ai");
  // finance
  const f = await AD(admin, "GET", "/api/admin/ai/finance");
  assert.equal(f.status, 200, f.error);
  assert.equal(f.revenue, 7.5); assert.equal(f.refunds, 2.5); assert.equal(f.net, 5); assert.equal(f.payments, 3);
  assert.equal(f.providerCostUsd, 0, "v2.188: the app pays no AI provider"); assert.deepEqual(f.byFeature, []);
  assert.equal(f.marginUsd, null, "no Pi/USD rate configured"); assert.equal(f.months.length, 6);
  assert.equal((await AD(sara, "GET", "/api/admin/ai/finance")).status, 404);
  // compliance data map
  const L = require("../lib/compliance-lib");
  for (const t of ["ai_subscriptions", "ai_payments", "ai_usage_legacy", "translate_prefs_legacy", "ui_strings", "ai_provider_connections", "ai_credentials", "ai_conversations", "ai_messages", "ai_usage_records"]) assert.ok(L.DATA_MAP.some((m) => m.t === t), t);
  assert.equal(L.DATA_MAP.find((m) => m.t === "ai_usage_legacy").erase, "delete");
  assert.equal(L.DATA_MAP.find((m) => m.t === "ai_credentials").export, false, "encrypted keys are never exported");
});


test("reconciliation replays a completed Pi payment whose Plus activation event was lost", async () => {
  const replayMember = await mk("replay_ai");
  await linkPi(replayMember);
  const intent = await replayMember.req("POST", "/api/ai/subscribe", {});
  assert.equal(intent.status, 200, intent.error);
  const bus = H.app.ctx.bus, emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => event === "PI_PAYMENT_COMPLETED" && payload?.purpose === "ai" ? undefined : emit(event, payload);
  try { await payIntent(replayMember, intent.intent); }
  finally { bus.emit = emit; }
  const pending = await db().get("SELECT status FROM ai_payments WHERE intent_id=$1", [intent.intent.id]);
  assert.equal(pending.status, "pending");
  assert.equal((await replayMember.req("GET", "/api/ai/me")).subscription, null);
  const tx = await db().get("SELECT created_at FROM pi_transactions WHERE id=$1", [intent.intent.id]);
  const result = await H.app.ctx.services.pi.reconcile(tx.created_at.slice(0, 10));
  await ai().settle();
  assert.ok(result.fixed >= 1, JSON.stringify(result));
  assert.equal((await db().get("SELECT status FROM ai_payments WHERE intent_id=$1", [intent.intent.id])).status, "completed");
  assert.equal((await replayMember.req("GET", "/api/ai/me")).subscription.state, "active");
  const payment = await db().get("SELECT id FROM ai_payments WHERE intent_id=$1", [intent.intent.id]);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM ledger_journals WHERE ikey=$1", ["ai:pay:" + payment.id])).n), 1);
  const compliance = H.app.ctx.services.compliance ||= require("../services/compliance")(H.app.ctx);
  await compliance.eraseUser(replayMember.id);
  assert.equal((await db().get("SELECT state FROM ai_subscriptions WHERE user_id=$1", [replayMember.id])).state, "revoked",
    "Plus is revoked synchronously even if USER_ANONYMISED consumers are unavailable");
});
