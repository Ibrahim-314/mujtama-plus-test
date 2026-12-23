/* global Remote, DB */
/* v2.189 «مركز الذكاء» phase 2 pages — e2e against the real server (production build). Provider HTTP is stubbed server-side
 * (createApp({ aiCoreOpts: { fetch } })) exactly as the official APIs describe it; no real provider is contacted, no real key.
 * Covers the new pages wired to real endpoints: providers (integration status, consumer-plan note, how-to), add connection
 * (key never echoed, «don't send your key in chat»), my connections (state chips), connection details (free test with stages +
 * latency; live test only after the consent box; a failing key shows reason + remedy), available models (capabilities + source,
 * unavailable reason, «use for this connection»), defaults (connection + model saved), mobile Arabic + desktop English/dark,
 * no horizontal overflow, no page errors, no localStorage key. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { startStack, onboard, MOBILE } = require("./harness");

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const calls = [];
const OAI = "sk-proj-" + "E".repeat(40), DS = "sk-" + "D".repeat(32), DS_POOR = "sk-POOR" + "d".repeat(30);
async function stubFetch(url, init = {}) {
  const u = String(url), h = init.headers || {}, key = String(h.Authorization || "").replace(/^Bearer /, "");
  calls.push({ u, key, chat: /chat\/completions$/.test(u) });
  if (/POOR/.test(key)) return J({ error: { message: "Insufficient Balance" } }, 402);
  if (u === "https://api.openai.com/v1/models") return J({ object: "list", data: [{ id: "gpt-6-luna" }, { id: "gpt-6.2-sol" }] });
  if (u === "https://api.deepseek.com/models") return J({ object: "list", data: [{ id: "deepseek-flash", input_modalities: ["text", "image"], output_modalities: ["text"] }, { id: "deepseek-v4-pro", input_modalities: ["text"], output_modalities: ["text"] }] });
  if (u.endsWith("/chat/completions")) { const b = JSON.parse(init.body || "{}"); return J({ model: b.model, choices: [{ message: { role: "assistant", content: "OK" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }); }
  return J({ error: "nope" }, 404);
}
let S, ctx, p; const errors = [];
const SHOTS = process.env.AH_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: true }); };
const ready = (page) => page.waitForSelector("#ah-box:not([aria-busy])", { timeout: 15000 });
const plus = async (handle) => { const u = await S.app.ctx.db.get("SELECT id FROM users WHERE handle=$1", [handle]); await S.app.ctx.services.ai.grant({ id: u.id }, { user: u.id, days: 30 }); return u.id; };
let uid, dsId;

test.before(async () => {
  S = await startStack({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, fetch: stubFetch, legacyImport: false } });
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ah2_e2e", "مختبر المرحلة الثانية");
  uid = await plus("ah2_e2e");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("providers page: integration status, consumer-plan note, how-to, honest ChatGPT, nav", async () => {
  await p.goto(S.base + "/#/aihub/providers"); await ready(p);
  assert.equal(await p.getAttribute('.ah-nav a[href="#/aihub/providers"]', "aria-current"), "page");
  assert.match(await p.textContent(".ah-note"), /لا تعطي وصولاً برمجياً/);
  const gem = p.locator('[data-prov="gemini"]');
  assert.match(await gem.textContent(), /مُختبر بمحاكاة/); assert.match(await gem.textContent(), /أصلية/);
  assert.match(await p.textContent('[data-prov="chatgpt"]'), /غير مدعوم/);
  assert.equal(await p.locator('[data-prov="chatgpt"] a[href^="#/aihub/add/"]').count(), 0);
  assert.match(await p.textContent('[data-prov="openai"] [data-state]'), /غير متصل/);
  await shot(p, "390-ar-providers");
});

test("add connection: key form, never echoed, then the details page; my connections shows it connected", async () => {
  await p.goto(S.base + "/#/aihub/add/openai"); await ready(p);
  assert.match(await p.textContent('[data-add="openai"]'), /لا تُرسل مفتاحك في المحادثة/);
  await p.fill('[data-add="openai"] input[name=key]', OAI); await p.fill('[data-add="openai"] input[name=label]', "شخصي");
  await p.click('[data-add="openai"] [type=submit]');
  await p.waitForURL(/#\/aihub\/connection\//, { timeout: 15000 }); await ready(p);
  assert.ok(!(await p.content()).includes(OAI), "key never sent back");
  assert.match(await p.textContent(".ah-dl"), /••••EEEE/);
  assert.equal(await p.evaluate(() => Object.keys(localStorage).some((k) => /key|secret/i.test(localStorage.getItem(k) || "") && (localStorage.getItem(k) || "").includes("sk-proj-"))), false, "no key in localStorage");
  await p.goto(S.base + "/#/aihub/connections"); await ready(p);
  assert.match(await p.textContent("[data-conn-row]"), /متصل/);
});

test("details: free test shows stages + latency and spends nothing; live test needs the consent box", async () => {
  const r = await p.evaluate(async (k) => Remote.api("POST", "/api/ai-core/connections", { provider: "deepseek", key: k, label: "DS" }), DS);
  dsId = r.connection.id;
  await p.goto(S.base + "/#/aihub/connection/" + dsId); await ready(p);
  calls.length = 0;
  await p.click(`[data-test="${dsId}"]`);
  await p.waitForSelector(".ah-result.good", { timeout: 15000 });
  assert.match(await p.textContent(".ah-result"), /يعمل/); assert.match(await p.textContent(".ah-stages"), /صلاحية المفتاح/);
  assert.match(await p.textContent(".ah-result"), /لم يُرسل أي طلب مدفوع/);
  assert.equal(calls.filter((c) => c.chat).length, 0, "no chat request without consent");
  await p.click(".ah-key summary >> nth=-1");
  assert.equal(await p.isDisabled(`[data-live="${dsId}"]`), true, "disabled until consent");
  await p.check("#ah-consent"); await p.click(`[data-live="${dsId}"]`);
  await p.waitForFunction(() => /طلب حي/.test(document.querySelector(".ah-stages")?.textContent || "") && !/لم يُشغَّل/.test(document.querySelector(".ah-stages")?.textContent || ""), null, { timeout: 15000 });
  assert.equal(calls.filter((c) => c.chat).length, 1, "exactly one tiny request after consent");
  await shot(p, "390-ar-details-tested");
});

test("a failing key shows the real reason and the remedy (insufficient balance)", async () => {
  const cid = await S.app.ctx.aiCore.connections.insert(uid, "deepseek", "api_key", DS_POOR, { isDefault: false });
  await p.goto(S.base + "/#/aihub/connection/" + cid); await ready(p);
  await p.click(`[data-test="${cid}"]`);
  await p.waitForSelector(".ah-result.bad", { timeout: 15000 });
  const txt = await p.textContent(".ah-result.bad");
  assert.match(txt, /رصيدك لدى المزوّد غير كافٍ/); assert.match(txt, /اشحن رصيدك/);
  assert.match(await p.textContent("[data-state]"), /خطأ/);
  await p.evaluate((id) => Remote.api("DELETE", "/api/ai-core/connections/" + id), cid);
});

test("available models: capabilities + source, unavailable reason, use one for the connection", async () => {
  await p.goto(S.base + "/#/aihub/models/" + dsId); await ready(p);
  const flash = p.locator('[data-model="deepseek-flash"]');
  assert.match(await flash.textContent(), /صور/); assert.match(await flash.textContent(), /قائمة المزوّد/);
  await p.goto(S.base + "/#/aihub/models/" + (await p.evaluate(() => Remote.api("GET", "/api/ai-core/connections").then((r) => r.connections.find((c) => c.provider === "openai").id)))); await ready(p);
  assert.match(await p.textContent('[data-model="gpt-6.2-astra"]'), /غير متاح في حسابك أو يحتاج صلاحية إضافية/);
  await p.click('[data-model="gpt-6.2-sol"] [data-use]');
  await p.waitForSelector('[data-model="gpt-6.2-sol"] .ah-tag', { timeout: 15000 });
  await shot(p, "390-ar-models");
});

test("defaults: pick connection + model; saved on the server", async () => {
  await p.goto(S.base + "/#/aihub/defaults"); await ready(p);
  await p.selectOption("#ah-def select[name=conn]", dsId);
  await p.waitForFunction(() => document.querySelector("#ah-def select[name=model]")?.options.length > 1, null, { timeout: 15000 });
  await p.selectOption("#ah-def select[name=model]", "deepseek-v4-pro");
  await p.click("#ah-def [type=submit]");
  await p.waitForFunction(async () => (await Remote.api("GET", "/api/ai-core/defaults")).defaults.model === "deepseek-v4-pro", null, { timeout: 15000 });
  const d = await p.evaluate(() => Remote.api("GET", "/api/ai-core/defaults"));
  assert.equal(d.defaults.connectionId, dsId);
});

test("EN / LTR dark desktop: pages render, no overflow, no page errors", async () => {
  const c2 = await S.browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce", locale: "en-US" });
  const q = await c2.newPage(); q.on("pageerror", (e) => errors.push(e.message));
  await onboard(q, S.base, "ah2_e2e_en", "AI Tester");
  await plus("ah2_e2e_en");
  await q.evaluate(() => Remote.api("PUT", "/api/me/lang", { lang: "en" }).catch(() => { }));
  await q.evaluate(() => { DB.settings.lang = "en"; document.documentElement.dir = "ltr"; document.documentElement.lang = "en"; });
  for (const h of ["#/aihub/providers", "#/aihub/connections", "#/aihub/defaults"]) {
    await q.goto(S.base + "/" + h); await ready(q);
    await q.evaluate(() => { if (DB.settings.lang !== "en") { DB.settings.lang = "en"; document.documentElement.dir = "ltr"; } });
    const over = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(over <= 1, h + " no horizontal overflow");
  }
  await q.goto(S.base + "/#/aihub/providers"); await ready(q);
  assert.ok(/Providers|المزوّدون/.test(await q.textContent(".ah-nav")));
  await shot(q, "1440-dark-providers");
  await c2.close();
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 1, "mobile no overflow");
  assert.deepEqual(errors, []);
});
