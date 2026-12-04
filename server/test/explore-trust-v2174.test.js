/* v2.174 «استكشف — تطبيقات وتجّار + مركز الأمان» (services/explore-trust.js, migration 098).
 * • GET /api/explore/trust — members only; category filter; apps (most trusted first, «جديد» / «رائج», rating, pioneers),
 *   verified merchants (trust %, completed orders, years), the unread alert count; a merchant whose member the viewer blocked
 *   leaves; «زر المتجر» → the seller's page in «السوق» only when they have a listing there, else the detail page.
 * • Detail pages: «لماذا نثق به» (identity, reviews, reports, tenure) and the trust formula, reviews without blocked members,
 *   one review per member (owners can't rate themselves), 404 for hidden ones.
 * • «افحص قبل ما تضغط»: the scam list → احتيال معروف, heuristics → مشبوه, official / verified → آمن, handles, this week's
 *   reports, validation and the explore_check limit.
 * • «درع الرائد»: self items, alerts read («تعرّفت على ٣ أنماط»), passkey / 2FA, +5 after a report; alerts and the unread count.
 * • «بلّغ عن احتيال»: validation, screenshot from /api/media only, hide-my-name, de-duplication, the explore_report limit; the
 *   staff queue (staff only, hidden names stay hidden), confirm → the scam list + `scam_report_update` notifications, dismiss.
 * • Migration 098 additive and reversible; no prices of any kind in any answer.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const XT = require("../services/explore-trust");
let H, db, V, S, O, B; const at = (d) => new Date(Date.now() - d * 864e5).toISOString();
const mk = async (handle, name) => {
  H.app.ctx.rl.w.clear(); const c = new H.Client();
  await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" });
  c.id = (await c.req("GET", "/api/me")).user.id; return c;
};
const get = async (c, p) => { H.app.ctx.rl.w.clear(); return c.req("GET", p); };
const post = async (c, p, b) => { H.app.ctx.rl.w.clear(); return c.req("POST", p, b); };
const PRICE = /\d\s*(Pi|π|ر\.?\s?س|SAR|ريال|\$)|(Pi|π|\$)\s*\d|price|سعر/i;

async function app(id, o = {}) {
  await db.run(`INSERT INTO explore_apps(id,name,name_en,cat,line,glyph,c1,c2,cover,photos,url,developer,developer_name,pioneers,pioneers_week,verified,status,since,created_at,updated_at) VALUES($1,$2,$3,$4,'سطر','g-note','#3da5ff','#d4ecff','piapp',$5,$6,$7,'مطوّر',$8,$9,$10,$11,$12,$12,$12)`,
    [id, o.name || "تطبيق " + id, "App " + id, o.cat || "tools", [{ key: "piapp", pos: "50% 50%", z: 1.5 }], o.url || null, o.dev || null, o.pio ?? 1000, o.wk ?? 10, o.verified ?? 1, o.status || "listed", at(o.since ?? 400)]);
}
async function merchant(id, o = {}) {
  await db.run(`INSERT INTO explore_merchants(id,name,owner_name,user_id,city,cat,cat_label,cover,cover_pos,photos,orders,verified,status,since,created_at,updated_at) VALUES($1,$2,'المالك',$3,'جدة',$4,'عطور','oud','50% 30%',$5,$6,1,$7,$8,$8,$9)`,
    [id, o.name || "متجر " + id, o.user || null, o.cat || "trade", [{ key: "oud" }], o.orders ?? 100, o.status || "listed", at(o.since ?? 800), at(o.age ?? 0)]);
}

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  await mk("xt_first", "أول حساب"); // the first account becomes the admin
  V = await mk("xt_viewer", "رائدة");
  S = await mk("xt_staff", "فريق الأمان"); await db.run("UPDATE users SET role='moderator' WHERE id=$1", [S.id]);
  O = await mk("xt_owner", "صاحب متجر"); B = await mk("xt_blocked", "محظور");
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ onboarded: true, blocked: [B.id] }, V.id]);
  await app("xa_t1", { pio: 10000, wk: 900, since: 400 }); await app("xa_t2", { cat: "games", pio: 2000, wk: 10, since: 10 }); await app("xa_t3", { pio: 5000, wk: 600, since: 700, verified: 0 });
  await app("xa_hidden", { status: "hidden" });
  await db.run("INSERT INTO explore_trust_signals(kind,ref,signal,score,note,at) VALUES('app','xa_t1','identity',100,'موثّق',$1),('app','xa_t3','identity',60,'جارية',$1)", [at(1)]);
  await db.run("INSERT INTO explore_trust_tallies(kind,ref,reviews,stars_sum) VALUES('app','xa_t1',100,480)");
  await merchant("xm_t1", { user: O.id, orders: 300, since: 4 * 365.25 + 10, age: 0 }); await merchant("xm_t2", { user: B.id, age: 1 }); await merchant("xm_t3", { age: 2 });
  await db.run("INSERT INTO explore_trust_signals(kind,ref,signal,score,at) VALUES('merchant','xm_t1','identity',100,$1)", [at(1)]);
  await db.run("INSERT INTO explore_trust_tallies(kind,ref,reviews,stars_sum) VALUES('merchant','xm_t1',50,245)");
  await db.run("INSERT INTO explore_scam_list(target,type,verdict,reasons,source,created_at,updated_at) VALUES('pi-mainnet-claim.net','link','bad',$1,'staff',$2,$2)", [[{ c: "impersonate" }, { c: "young", v: 3 }, { c: "passphrase" }], at(1)]);
  for (const [k, d] of [["a1", 1], ["a2", 3], ["a3", 5], ["old", 40]]) await db.run("INSERT INTO explore_scam_alerts(id,tag,title,title_en,how,how_en,tips,img,color,status,created_at) VALUES($1,'نشط الآن',$2,'Alert','كيف','How',$3,'mainnet','#d0245f','published',$4)", ["xal_" + k, "تنبيه " + k, { ar: ["نصيحة"], en: ["Tip"], type: "link" }, at(d)]);
});
test.after(() => H.app.close());

test("section: members only; apps most-trusted first with «جديد» / «رائج»; merchants with trust, orders, years; filters; no prices", async () => {
  assert.equal((await new H.Client().req("GET", "/api/explore/trust")).status, 401);
  const r = await get(V, "/api/explore/trust");
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.cats, ["all", "games", "tools", "learn", "trade", "social"]); assert.equal(r.cat, "all");
  assert.deepEqual(r.apps.map((a) => a.id).sort(), ["xa_t1", "xa_t2", "xa_t3"], "hidden apps never show");
  assert.equal(r.appsTotal, 3);
  for (let i = 1; i < r.apps.length; i++) assert.ok(r.apps[i - 1].trust >= r.apps[i].trust, "most trusted first");
  const t1 = r.apps.find((a) => a.id === "xa_t1"), t2 = r.apps.find((a) => a.id === "xa_t2"), t3 = r.apps.find((a) => a.id === "xa_t3");
  assert.equal(t2.sticker, "new", "listed 10 days ago"); assert.equal(t1.sticker, "hot"); assert.equal(t3.sticker, "hot", "the two fastest-growing older apps");
  assert.equal(t1.rating, 4.8); assert.equal(t1.reviews, 100); assert.equal(t1.pioneers, 10000); assert.equal(t1.verified, true); assert.equal(t3.verified, false);
  assert.ok(t1.trust > t3.trust, "a verified identity weighs");
  assert.deepEqual(r.merchants.map((m) => m.id), ["xm_t1", "xm_t3"], "the blocked member's shop leaves; newest first");
  const m1 = r.merchants[0];
  assert.equal(m1.orders, 300); assert.equal(m1.years, 4); assert.equal(m1.rating, 4.9); assert.equal(m1.store.kind, "detail"); assert.equal(m1.store.href, "#/explore/merchant/xm_t1");
  assert.deepEqual(m1.img, { key: "oud" }); assert.equal(m1.pos, "50% 30%");
  assert.equal(r.safety.newAlerts, 3, "alerts of the last 14 days");
  const g = await get(V, "/api/explore/trust?cat=games"); assert.deepEqual(g.apps.map((a) => a.id), ["xa_t2"]); assert.deepEqual(g.merchants, []);
  assert.equal((await get(V, "/api/explore/trust?cat=nonsense")).cat, "all");
  assert.doesNotMatch(JSON.stringify(r), PRICE, "no prices of any kind");
});

test("«زر المتجر»: the seller's page in «السوق» only when they have an active listing", async () => {
  const cols = (await db.all(db.dialect === "postgres" ? "SELECT column_name n FROM information_schema.columns WHERE table_name='market_listings'" : "PRAGMA table_info(market_listings)")).map((c) => c.n || c.name);
  const row = { id: "ml_xt1", seller_id: O.id, kind: "product", title: "دهن عود", description: "", price: 1, category: "other", status: "active", created_at: at(1), updated_at: at(1) };
  const keys = Object.keys(row).filter((k) => cols.includes(k));
  await db.run(`INSERT INTO market_listings(${keys.join(",")}) VALUES(${keys.map((_, i) => "$" + (i + 1)).join(",")})`, keys.map((k) => row[k]));
  const r = await get(V, "/api/explore/trust");
  assert.deepEqual(r.merchants[0].store, { href: "#/market/seller/xt_owner", kind: "market", handle: "xt_owner" }); assert.equal(r.merchants[0].face, null);
  await db.run("UPDATE market_listings SET status='removed' WHERE id='ml_xt1'");
  assert.equal((await get(V, "/api/explore/trust")).merchants[0].store.kind, "detail");
});

test("detail: why-trust rows and the formula, photos, reviews (blocked left out, one per member, not the owner), 404s", async () => {
  const d = await get(V, "/api/explore/trust/merchant/xm_t1");
  assert.equal(d.status, 200, d.error);
  assert.deepEqual(d.why.map((w) => w.k), ["identity", "reviews", "reports", "tenure"]);
  const W = Object.fromEntries(d.why.map((w) => [w.k, w.score]));
  assert.equal(W.identity, 100); assert.equal(W.reports, 100); assert.equal(W.tenure, 80);
  assert.equal(d.trust, Math.round(0.35 * W.identity + 0.3 * W.reviews + 0.2 * W.reports + 0.15 * W.tenure));
  assert.deepEqual(d.photos, [{ img: { key: "oud" }, pos: null, z: 1 }]); assert.equal(d.member.handle, "xt_owner");
  assert.equal((await post(O, "/api/explore/trust/merchant/xm_t1/review", { stars: 5 })).status, 403, "owners can't rate themselves");
  assert.equal((await post(V, "/api/explore/trust/merchant/xm_t1/review", { stars: 9 })).status, 400);
  const before = d.reviews;
  assert.equal((await post(V, "/api/explore/trust/merchant/xm_t1/review", { stars: 4, text: "صادق في الوصف" })).ok, true);
  assert.equal((await post(V, "/api/explore/trust/merchant/xm_t1/review", { stars: 5, text: "ممتاز" })).ok, true, "edit = overwrite");
  assert.equal((await post(B, "/api/explore/trust/merchant/xm_t1/review", { stars: 1, text: "سيء" })).ok, true);
  const d2 = await get(V, "/api/explore/trust/merchant/xm_t1");
  assert.equal(d2.reviews, before + 2, "one review per member");
  assert.deepEqual(d2.myReview, { stars: 5, text: "ممتاز" });
  assert.ok(!d2.reviewsList.some((x) => x.user.id === B.id), "the blocked member's review is left out");
  assert.ok(d2.reviewsList.some((x) => x.mine && x.text === "ممتاز"));
  const a = await get(V, "/api/explore/trust/app/xa_t1"); assert.equal(a.status, 200); assert.deepEqual(a.cover, { key: "piapp" }); assert.equal(a.url, null);
  assert.deepEqual(a.photos, [{ img: { key: "piapp" }, pos: "50% 50%", z: 1.5 }]);
  assert.equal((await get(V, "/api/explore/trust/app/xa_hidden")).status, 404);
  assert.equal((await get(V, "/api/explore/trust/merchant/xm_t2")).status, 404, "a blocked member's shop");
  assert.equal((await get(V, "/api/explore/trust/app/nope")).status, 404);
  assert.equal((await get(S, "/api/explore/trust/app/xa_hidden")).status, 200, "staff may open a hidden one");
});

test("check: scam list → احتيال معروف; heuristics → مشبوه; official / verified → آمن; handles; this week's reports; limits", async () => {
  const c = async (q) => post(V, "/api/explore/safety/check", { q });
  const bad = await c("https://pi-mainnet-claim.net/migrate?ref=x");
  assert.equal(bad.verdict, "bad"); assert.equal(bad.target, "pi-mainnet-claim.net/migrate");
  assert.deepEqual(bad.reasons.map((r) => r.c), ["impersonate", "young", "passphrase"]); assert.equal(bad.reasons[1].v, 3);
  assert.equal((await c("sub.pi-mainnet-claim.net")).verdict, "bad", "a sub-domain of a listed host");
  const sus = await c("minepi-wallet-verify.xyz/claim");
  assert.equal(sus.verdict, "sus"); assert.ok(sus.reasons.some((r) => r.c === "impersonate") && sus.reasons.some((r) => r.c === "tld" && r.v === "xyz"), JSON.stringify(sus.reasons));
  assert.ok(!sus.reasons.some((r) => r.c === "http"), "no scheme typed: not «insecure»");
  assert.equal((await c("bit.ly/3xYz")).reasons[0].c, "short");
  assert.deepEqual((await c("https://minepi.com/wallet")).reasons.map((r) => r.c), ["official"]);
  assert.equal((await c("https://minepi.com/wallet")).verdict, "ok");
  const plain = await c("example.org"); assert.equal(plain.verdict, "ok"); assert.deepEqual(plain.reasons.map((r) => r.c), ["noflags"]);
  const fake = await c("@Pi_Support_Team"); assert.equal(fake.verdict, "sus"); assert.equal(fake.target, "@pi_support_team"); assert.ok(fake.reasons.some((r) => r.c === "fakeacct"));
  assert.equal((await c("@pilot_fan")).verdict, "ok", "«pi» inside a word is not impersonation");
  await db.run("UPDATE explore_merchants SET verified=1 WHERE id='xm_t1'");
  assert.deepEqual((await c("@xt_owner")).reasons.map((r) => r.c), ["merchant"]);
  // three reporters this week make an unknown link «مشبوه»
  for (const u of [O, S, B]) await db.run("INSERT INTO explore_scam_reports(id,ref,user_id,type,target,status,created_at) VALUES($1,1,$2,'link','odd-shop.net/deal','open',$3)", ["xr_" + u.id, u.id, at(1)]);
  const rep = await c("odd-shop.net/deal"); assert.equal(rep.verdict, "sus"); assert.deepEqual(rep.reasons.find((r) => r.c === "reports"), { c: "reports", i: "flag", v: 3 });
  assert.equal((await c("")).status, 400); assert.equal((await c("x".repeat(400))).status, 400);
  H.app.ctx.rl.w.clear(); let last;
  for (let i = 0; i < 21; i++) last = await V.req("POST", "/api/explore/safety/check", { q: "example.org" });
  assert.equal(last.status, 429, "explore_check limit");
});

test("«درع الرائد» and alerts: self items, alerts read, passkey / 2FA, +5 after a report; the unread count", async () => {
  const W = await mk("xt_shield", "درع");
  const c = await get(W, "/api/explore/safety");
  assert.equal(c.status, 200, c.error); assert.equal(c.newAlerts, 3); assert.equal(c.alerts.length, 4);
  assert.deepEqual(c.shield, { score: 0, done: 0, total: 4, items: [{ id: "offline", done: false, self: true }, { id: "noshare", done: false, self: true }, { id: "learned", done: false, n: 0 }, { id: "lock", done: false, href: "#/security" }], reported: false });
  assert.deepEqual(c.alerts[0].tips, ["نصيحة"]); assert.deepEqual(c.alerts[0].img, { key: "mainnet" });
  assert.equal((await post(W, "/api/explore/safety/shield", { item: "lock", done: true })).status, 400, "automatic items can't be ticked");
  let s = await post(W, "/api/explore/safety/shield", { item: "offline", done: true }); assert.equal(s.score, 28);
  s = await post(W, "/api/explore/safety/shield", { item: "noshare", done: true }); assert.equal(s.score, 56);
  for (const k of ["a1", "a2"]) await post(W, `/api/explore/safety/alerts/xal_${k}/read`);
  let r = await post(W, "/api/explore/safety/alerts/xal_a3/read"); assert.equal(r.shield.score, 77); assert.equal(r.newAlerts, 0);
  assert.equal((await post(W, "/api/explore/safety/alerts/nope/read")).status, 404);
  await db.run("INSERT INTO user_2fa(user_id,secret,enabled,created_at) VALUES($1,'x',1,$2)", [W.id, at(0)]);
  assert.equal((await get(W, "/api/explore/safety")).shield.score, 95);
  r = await post(W, "/api/explore/safety/reports", { type: "doubling", target: "@double_now" });
  assert.equal(r.shield.score, 100); assert.equal(r.shield.reported, true);
  s = await post(W, "/api/explore/safety/shield", { item: "offline", done: false }); assert.equal(s.score, 72);
});

test("reports: validation, screenshot from /api/media, hide my name, de-dup, the limit; the staff queue; confirm and dismiss", async () => {
  const R = await mk("xt_reporter", "مبلّغة");
  const p = (b) => post(R, "/api/explore/safety/reports", b);
  assert.equal((await p({ type: "nope", target: "x.com" })).status, 400);
  assert.equal((await p({ type: "link" })).status, 400, "a link, a username or a subject");
  assert.equal((await p({ type: "link", target: "evil.xyz", shot: "https://evil.xyz/a.png" })).status, 400, "screenshots come from /api/media only");
  const a = await p({ type: "link", target: "https://Fake-Pi-Bonus.xyz/claim", note: "وصلني في مجموعة", shot: "/media/xtshot01.webp", anon: true });
  assert.ok(a.id && a.ref > 4800, JSON.stringify(a)); assert.equal(a.state, "open");
  const again = await p({ type: "link", target: "fake-pi-bonus.xyz/claim" }); assert.equal(again.id, a.id); assert.equal(again.again, true);
  const m = await p({ type: "merchant", subject: { kind: "merchant", id: "xm_t3" } }); assert.equal(m.state, "open");
  assert.equal((await p({ type: "other", subject: { kind: "app", id: "nope" } })).status, 400);
  // the queue: staff only, the hidden name stays hidden
  assert.equal((await get(V, "/api/admin/explore/safety/reports")).status, 403);
  const q = await get(S, "/api/admin/explore/safety/reports");
  assert.equal(q.status, 200, q.error); assert.equal(q.filter, "open");
  const item = q.items.find((x) => x.id === a.id);
  assert.equal(item.anon, true); assert.equal(item.by, null); assert.equal(item.shot, "/media/xtshot01.webp"); assert.equal(item.target, "fake-pi-bonus.xyz/claim"); assert.equal(item.note, "وصلني في مجموعة");
  assert.ok(!JSON.stringify(item).includes(R.id), "no reporter id for a hidden name");
  assert.deepEqual(q.items.find((x) => x.id === m.id).subject, { kind: "merchant", id: "xm_t3" });
  assert.equal(q.items.find((x) => x.id === m.id).by.handle, "xt_reporter");
  // a second reporter on the same link; confirm → both confirmed, the link on the scam list, both told
  const R2 = await mk("xt_reporter2"); await post(R2, "/api/explore/safety/reports", { type: "link", target: "fake-pi-bonus.xyz/claim" });
  assert.equal((await post(V, `/api/admin/explore/safety/reports/${a.id}`, { action: "confirm" })).status, 403);
  const d = await post(S, `/api/admin/explore/safety/reports/${a.id}`, { action: "confirm" });
  assert.equal(d.state, "confirmed"); assert.equal(d.updated, 2);
  assert.equal((await post(V, "/api/explore/safety/check", { q: "fake-pi-bonus.xyz/claim" })).verdict, "bad", "now on the scam list");
  for (const u of [R, R2]) assert.ok(await db.get("SELECT 1 x FROM notifications WHERE user_id=$1 AND kind='scam_report_update'", [u.id]), "the reporter is told");
  assert.equal((await post(S, `/api/admin/explore/safety/reports/${m.id}`, { action: "dismiss" })).state, "dismissed");
  const tr = await get(V, "/api/explore/trust/merchant/xm_t3"); assert.equal(tr.why.find((w) => w.k === "reports").dismissed, 1);
  assert.equal((await get(S, "/api/admin/explore/safety/reports?status=confirmed")).items.length >= 2, true);
  assert.equal((await post(S, `/api/admin/explore/safety/reports/${m.id}`, { action: "nope" })).status, 400);
  // the explore_report limit (5 per 15 minutes)
  H.app.ctx.rl.w.clear(); const L = await mk("xt_limit"); let last;
  for (let i = 0; i < 6; i++) last = await L.req("POST", "/api/explore/safety/reports", { type: "link", target: `spam${i}.xyz` });
  assert.equal(last.status, 429);
});

test("helpers: normalize links and usernames", () => {
  assert.deepEqual(XT.normalize("https://www.Pi-Mainnet-Claim.net/migrate/?x=1"), { type: "link", target: "pi-mainnet-claim.net/migrate", host: "pi-mainnet-claim.net", raw: "https://www.Pi-Mainnet-Claim.net/migrate/?x=1" });
  assert.deepEqual(XT.normalize("@Pi_Support"), { type: "handle", target: "@pi_support", raw: "@Pi_Support" });
  assert.equal(XT.normalize("minepi.com").type, "link"); assert.equal(XT.normalize(""), null); assert.equal(XT.normalize("hello world"), null);
});

test("migration 098: additive and reversible; personal data is in the data map", async () => {
  const mig = require("../lib/migrations");
  const later = (await db.all("SELECT id FROM schema_migrations WHERE id > '098_explore_trust' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db, later.length + 1), [...[...later].reverse(), "098_explore_trust"]);
  await assert.rejects(db.get("SELECT 1 FROM explore_apps"));
  assert.ok(await db.get("SELECT 1 x FROM explore_collections LIMIT 1").then(() => true, () => false), "097 untouched");
  assert.deepEqual(await mig.up(db), ["098_explore_trust", ...later]);
  const { DATA_MAP } = require("../lib/compliance-lib");
  for (const t of ["explore_trust_reviews", "explore_scam_reports", "explore_shield"]) assert.ok(DATA_MAP.some((m) => m.t === t), t);
});
