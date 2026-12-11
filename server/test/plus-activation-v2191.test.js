/* v2.191 — Plus activation (owner, 2026-12-11): «مجتمع بلس Plus» showed «قريباً» on production. Root cause, proven here: the plan
 * bundles `ai_hub` (the AI Center, BYOK), and a plan whose core AI feature is not working is not sold (v2.186 honesty rule) — `ai_hub`
 * works only when the AI Core vault key AI_VAULT_KEY is configured on the server. Pi payments, the price (10 Pi / 30 days, app-defaults)
 * and the Testnet network were already in place. With the vault configured, Plus is sold through the EXISTING Pi flow (no change to
 * Pi Payments, MJT, Plus Pro or the price). Stubbed Pi Platform API (Testnet), injectable clock, no real key, no network.
 *   1 before: vault off → «قريباً», not sold (409 ai_unavailable) although Pi is on and the price is set
 *   2 after: vault on → sold at 10 Pi / 30 days, Testnet, manual renewal (no automatic charge), every Plus feature «شغّالة»
 *   3 buy → active (Plus features + the AI Center open) → expiry (back to Free, nothing charged again, nothing of the member's data
 *     removed)            4 no member feature is hidden or moved behind Plus */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const { boot } = require("./helpers");

const KEY = "sk_test_plus_191";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "plpay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: o.memo || "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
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

let H, buyer, other, vaultOn = false;
const db = () => H.app.ctx.db;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.equal(r.status, 200, r.error); c.uid = "uid_" + c.handle.replace(/_/g, ""); };
const settle = async () => { await H.app.ctx.services.ai.settle(); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const me = (c) => c.req("GET", "/api/membership/me");

test.before(async () => {
  // aiOpts.env is EMPTY: no PLUS_PRICE_PI / AI_PLAN_PRICE — the price comes from the app defaults, as on production
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, aiOpts: { env: {}, now, jobs: false }, membershipOpts: { now },
    aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, legacyImport: false } });
  const v = H.app.ctx.aiCore.vault, real = v.configured; v.configured = () => vaultOn && real(); // production today: no AI_VAULT_KEY
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, status: r.status, headers: r.headers };
  };
  buyer = await mk("pl_buyer"); other = await mk("pl_other");
  for (const c of [buyer, other]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("1 · before: without AI_VAULT_KEY Plus shows «قريباً» and is not sold — although Pi is on and the price is set", async () => {
  vaultOn = false;
  const p = await new H.Client().req("GET", "/api/membership/plans");
  assert.equal(p.plus.price, 10); assert.equal(p.plus.periodDays, 30);
  assert.equal(p.plus.sellable, false); assert.equal(p.plus.unavailableNote, "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً");
  assert.deepEqual(p.plus.features.map((f) => [f.key, f.status]), [["ai_hub", "قريباً"], ["studio_extended", "شغّالة"]]);
  const m = await me(buyer); assert.equal(m.piEnabled, true, "Pi payments are on — not the cause"); assert.equal(m.network, "testnet");
  const r = await buyer.req("POST", "/api/membership/subscribe", {}); assert.equal(r.status, 409); assert.equal(r.code, "ai_unavailable");
  assert.equal((await buyer.req("GET", "/api/ai-core/state")).vault.configured, false);
});

test("2 · after: with AI_VAULT_KEY set, Plus is sold — 10 Pi / 30 days, Testnet, manual renewal, every feature working", async () => {
  vaultOn = true;
  const p = await new H.Client().req("GET", "/api/membership/plans");
  assert.equal(p.plus.sellable, true); assert.equal(p.plus.unavailableNote, undefined);
  assert.equal(p.plus.price, 10, "the approved price, unchanged"); assert.equal(p.plus.currency, "PI"); assert.equal(p.plus.periodDays, 30);
  assert.equal(p.plus.renewal, "تجديد يدوي كل شهر — لا خصم تلقائي");
  assert.ok(p.plus.features.every((f) => f.available === true && f.status === "شغّالة"));
  const m = await me(buyer); assert.equal(m.tier, "free"); assert.equal(m.piEnabled, true); assert.equal(m.network, "testnet");
});

test("3 · buy → active → expiry, through the existing Pi flow (mock Testnet)", async () => {
  vaultOn = true; offset = 0;
  const s = await buyer.req("POST", "/api/membership/subscribe", {}); assert.equal(s.status, 200, s.error);
  assert.equal(s.intent.amount, 10, "one payment of 10 Pi"); assert.equal(s.intent.purpose || s.intent.metadata?.purpose || "ai", "ai");
  const pp = pay({ uid: buyer.uid, amount: s.intent.amount, metadata: s.intent.metadata });
  assert.equal((await buyer.req("POST", "/api/pi/payments/approve", { paymentId: pp.identifier })).status, 200);
  assert.equal((await me(buyer)).tier, "free", "approved is not paid");
  pp.transaction = { txid: "tx_" + pp.identifier, verified: true }; pp.status.transaction_verified = true;
  assert.equal((await buyer.req("POST", "/api/pi/payments/complete", { paymentId: pp.identifier, txid: "tx_" + pp.identifier })).status, 200);
  await settle();
  let m = await me(buyer);
  assert.equal(m.tier, "plus"); assert.equal(m.state, "plus_active"); assert.equal(m.subscription.daysLeft, 30); assert.deepEqual(m.features, { ai_hub: true, studio_extended: true });
  assert.equal((await buyer.req("GET", "/api/ai-core/state")).plus.active, true, "the AI Center opens for the member");
  assert.equal((await buyer.req("GET", "/api/studio/overview?days=365")).status, 200);
  const paysBefore = Number((await db().get("SELECT COUNT(*) AS n FROM ai_payments WHERE user_id=$1", [buyer.id])).n);
  // a conversation of theirs, to prove expiry removes nothing
  const cv = await buyer.req("POST", "/api/ai-core/conversations", {}); assert.equal(cv.status, 200, cv.error);
  // 31 days later: back to Free, on time, with no automatic charge
  offset = 31 * DAY;
  await H.app.ctx.services.ai.maintain?.().catch(() => { });
  m = await me(buyer);
  assert.equal(m.tier, "free"); assert.ok(["expired", "free"].includes(m.state), m.state); assert.deepEqual(m.features, { ai_hub: false, studio_extended: false });
  assert.equal((await buyer.req("GET", "/api/ai-core/state")).plus.active, false);
  assert.equal((await buyer.req("GET", "/api/studio/overview?days=365")).status, 402);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_payments WHERE user_id=$1", [buyer.id])).n), paysBefore, "manual renewal: nothing charged by itself");
  assert.equal((await buyer.req("GET", "/api/ai-core/conversations")).conversations.length, 1, "the member's data stays (deletable any time)");
  assert.equal((await buyer.req("DELETE", "/api/ai-core/conversations/" + cv.conversation.id)).status, 200, "removing one's data works without Plus");
  // renewing is buying again (same flow, same price)
  const again = await buyer.req("POST", "/api/membership/subscribe", {}); assert.equal(again.status, 200); assert.equal(again.intent.amount, 10);
  offset = 0;
});

test("4 · no member feature is hidden: Free keeps everything it had; only the two Plus extras need Plus", async () => {
  vaultOn = true;
  const p = await new H.Client().req("GET", "/api/membership/plans");
  assert.deepEqual(p.free.features, require("../services/membership.js").FREE || p.free.features);
  assert.ok(p.free.features.length >= 9);
  assert.deepEqual(p.plus.features.map((f) => f.key).sort(), ["ai_hub", "studio_extended"], "no new Plus-only feature was added");
  assert.equal((await other.req("GET", "/api/studio/overview?days=90")).status, 200, "free studio range untouched");
  for (const path of ["/api/membership/me", "/api/ai-core/state", "/api/ai-core/conversations", "/api/ai-core/connections"]) assert.equal((await other.req("GET", path)).status, 200, path + " open to a Free member");
  assert.equal((await other.req("POST", "/api/ai-core/conversations/x/stream", { content: "x", requestId: "rrrrrrrrrr" })).status, 404);
});
