/* global Remote, DB, MPAIHub */
/* v2.188 «مركز الذكاء» on the «Mujtama+ AI Core» (BYOK) — e2e against the real server (production build). Provider HTTP is
 * stubbed server-side through createApp({ aiCoreOpts: { env: { AI_VAULT_KEY }, fetch } }) — no real AI provider is contacted.
 * (Rewritten from the v2.77 hub suite: the app's free daily chat, the v2.77 links API and the prefs select no longer exist.)
 * Covers: guest 401, old v2.77 API → 410, a member without Plus sees the Plus gate and no key form, ChatGPT «بانتظار موافقة
 * المزوّد» with no button; with Plus: key linking (bad format → clear error, good key → connection with masked tail, key never
 * echoed), chat on the member's own key (stored for the member), OpenRouter one tap (S256 → callback → linked banner; replayed
 * state refused), delete removes the credential, EN/LTR + dark at 1440, no page errors, no inline handlers.
 * Screenshots go to $AH_SHOTS when set. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { startStack, onboard, MOBILE, ROOT } = require("./harness");

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const calls = [];
async function stubFetch(url, init = {}) {
  const u = String(url); calls.push({ u, auth: (init.headers || {}).Authorization || (init.headers || {})["x-api-key"] || (init.headers || {})["x-goog-api-key"] || "" });
  // v2.189: Gemini is called on its native API (x-goog-api-key · GET /v1beta/models · POST …:generateContent)
  if (u.startsWith("https://generativelanguage.googleapis.com/") && (init.headers || {})["x-goog-api-key"] !== GEM) return J({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }, 400); // as Google answers an unknown key (the shape check passes: Google documents no key prefix)
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/models?")) return J({ models: [{ name: "models/gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", supportedGenerationMethods: ["generateContent"] }] });
  if (/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:(?:generateContent|streamGenerateContent\?alt=sse)$/.test(u)) /* v2.190: the hub chat streams (a one-piece JSON answer is read too) */ return J({ candidates: [{ content: { role: "model", parts: [{ text: "أهلاً! هذا رد من حسابك المرتبط." }] } }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 5 } });
  if (u.includes("openrouter.ai/api/v1/auth/keys")) { const b = JSON.parse(init.body || "{}"); return b.code === "good-code" && b.code_verifier ? J({ key: "sk-or-v1-" + "a".repeat(48) }) : J({ error: "bad" }, 400); }
  if (u.endsWith("/models")) return J({ data: [{ id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" }, { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" }, { id: "openrouter/auto", name: "Auto" }] });
  if (u.endsWith("/chat/completions")) return J({ model: "gemini-2.5-flash", choices: [{ message: { role: "assistant", content: "أهلاً! هذا رد من حسابك المرتبط." } }] });
  return J({ error: "nope" }, 404);
}

let S, ctx, p; const errors = [];
const SHOTS = process.env.AH_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: true }); };
const GEM = "AIza" + "B".repeat(35);
const ready = (page) => page.waitForSelector("#ah-box:not([aria-busy])", { timeout: 15000 });
const plus = async (handle) => { const u = await S.app.ctx.db.get("SELECT id FROM users WHERE handle=$1", [handle]); await S.app.ctx.services.ai.grant({ id: u.id }, { user: u.id, days: 30 }); return u.id; };

test.before(async () => {
  S = await startStack({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, fetch: stubFetch, legacyImport: false } });
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  await ctx.route("https://openrouter.ai/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>OpenRouter</title><h1>OpenRouter (stub)</h1>" }));
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ah_e2e", "مختبر الذكاء");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("guest gets 401 from the AI Core API; the old v2.77 hub API answers 410", async () => {
  assert.equal((await fetch(S.base + "/api/ai-core/state", { headers: { "X-Requested-With": "mujtama" } })).status, 401);
  const st = await p.evaluate(async () => (await fetch("/api/aihub", { credentials: "same-origin", headers: { "X-Requested-With": "mujtama" } })).status);
  assert.equal(st, 410);
});

test("without Plus: the Plus gate, no key form, ChatGPT pending with no button, privacy", async () => {
  await p.goto(S.base + "/#/aihub"); await ready(p);
  assert.match(await p.textContent(".ah h2"), /مركز الذكاء/);
  assert.match(await p.textContent(".ah-hero"), /مركز الذكاء لأعضاء Plus/);
  assert.equal(await p.locator("form.ah-kf, [data-oauth]").count(), 0, "no linking without Plus");
  const gpt = p.locator('[data-p="chatgpt"], .ah-p:has(#ah-p-chatgpt)');
  assert.match(await gpt.textContent(), /لا يشمل الوصول البرمجي/, "v2.189: honest — a ChatGPT plan is not API access");
  assert.equal(await gpt.locator("button, input, form").count(), 0, "no fake ChatGPT button");
  assert.match(await p.textContent(".ah-priv"), /مشفّرة على الخادم/);
  const r = await p.evaluate(async () => (await fetch("/api/ai-core/connections", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "content-type": "application/json" }, body: JSON.stringify({ provider: "gemini", key: "AIza" + "B".repeat(35) }) })).status);
  assert.equal(r, 402, "the server refuses linking without Plus");
  await shot(p, "390-light-ar-noplus");
});

test("key linking with Plus: bad format → clear error; good key → masked connection; key never echoed", async () => {
  await plus("ah_e2e");
  await p.goto(S.base + "/#/aihub"); await p.reload(); await ready(p);
  const card = p.locator(".ah-p:has(#ah-p-gemini)");
  await card.locator("details.ah-key summary").click();
  await card.locator("input[name=key]").fill("not-a-key-123456789"); await card.locator("[type=submit]").click();
  await p.waitForFunction(() => document.querySelector(".ah-p:has(#ah-p-gemini) .ah-err")?.textContent.trim().length > 0);
  await card.locator("input[name=key]").fill(GEM); await card.locator("[type=submit]").click();
  await p.waitForSelector(".ah-p:has(#ah-p-gemini) .ah-linked", { timeout: 15000 });
  assert.match(await p.textContent(".ah-p:has(#ah-p-gemini) .ah-linked"), /••••BBBB/);
  const html = await p.content(); assert.ok(!html.includes(GEM), "the key is never sent back to the page");
  const list = await p.evaluate(() => Remote.api("GET", "/api/ai-core/connections"));
  assert.ok(!JSON.stringify(list).includes(GEM));
  assert.equal(list.connections.find((x) => x.provider === "gemini").masked, "••••BBBB");
  const row = await S.app.ctx.db.get("SELECT ciphertext FROM ai_credentials LIMIT 1");
  assert.ok(row && !row.ciphertext.includes(GEM), "encrypted at rest");
  await shot(p, "390-light-ar-linked");
});

test("chat on the member's own key; the conversation is kept for the member", async () => {
  await p.waitForSelector("#ah-in", { timeout: 10000 });
  await p.fill("#ah-in", "اختبار"); await p.click(".ah-send");
  await p.waitForFunction(() => /من حسابك المرتبط/.test(document.querySelector("#ah-log")?.textContent || ""), null, { timeout: 15000 });
  assert.ok(calls.some((c) => /:(?:generateContent|streamGenerateContent\?alt=sse)$/.test(c.u) && c.auth === GEM), "Gemini native call (v2.190: streamed) with the member's own key in x-goog-api-key");
  const convs = await p.evaluate(() => Remote.api("GET", "/api/ai-core/conversations"));
  assert.equal(convs.conversations.length, 1);
});

test("OpenRouter one tap: S256 authorize URL → callback → linked banner; a replayed state is refused", async () => {
  await p.goto(S.base + "/#/aihub"); await ready(p);
  await p.click('[data-oauth="openrouter"]');
  await p.waitForURL(/openrouter\.ai\/auth/, { timeout: 10000 });
  const u = new URL(p.url());
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.match(u.searchParams.get("callback_url"), /\/api\/ai-core\/oauth\/openrouter\/callback$/);
  const state = u.searchParams.get("state"); assert.ok(state && state.length >= 20);
  await p.goto(S.base + "/api/ai-core/oauth/openrouter/callback?code=good-code&state=" + encodeURIComponent(state));
  await p.waitForSelector(".ah-banner.good", { timeout: 15000 });
  assert.match(await p.textContent(".ah-banner.good"), /تم ربط OpenRouter/);
  await p.goto(S.base + "/api/ai-core/oauth/openrouter/callback?code=good-code&state=" + encodeURIComponent(state));
  await p.waitForSelector(".ah-banner.bad", { timeout: 15000 });
  assert.match(await p.textContent(".ah-banner.bad"), /انتهت مهلة الربط/);
});

test("delete removes the connection and its encrypted key", async () => {
  await p.goto(S.base + "/#/aihub"); await ready(p);
  const id = await p.getAttribute(".ah-p:has(#ah-p-gemini) .ah-linked", "data-conn");
  p.once("dialog", (d) => d.accept());
  await p.click(`.ah-p:has(#ah-p-gemini) [data-del="${id}"]`);
  await p.waitForFunction(() => !document.querySelector(".ah-p:has(#ah-p-gemini) .ah-linked"), null, { timeout: 15000 });
  assert.equal(await S.app.ctx.db.get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1", [id]), undefined);
});

test("EN / LTR, dark, desktop 1440 render cleanly", async () => {
  const c2 = await S.browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce", locale: "en-US" });
  const q = await c2.newPage(); q.on("pageerror", (e) => errors.push(e.message));
  await onboard(q, S.base, "ah_e2e_en", "AI Tester");
  await plus("ah_e2e_en");
  await q.evaluate(() => Remote.api("PUT", "/api/me/lang", { lang: "en" }).catch(() => { }));
  await q.goto(S.base + "/#/aihub"); await q.reload(); await ready(q);
  if (!(await q.evaluate(() => DB.settings && DB.settings.lang === "en"))) { await q.evaluate(() => { DB.settings.lang = "en"; document.documentElement.dir = "ltr"; document.documentElement.lang = "en"; MPAIHub.view(); }); await ready(q); }
  await q.waitForSelector("#ah-box .ah-p", { timeout: 15000 }); await q.waitForTimeout(400);
  assert.match(await q.textContent(".ah h2"), /AI Hub/);
  assert.match(await q.textContent(".ah-p:has(#ah-p-chatgpt)"), /does not include API access/);
  assert.match(await q.textContent(".ah-p:has(#ah-p-openrouter)"), /billed to your OpenRouter credit/);
  const over = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 1, "no horizontal overflow");
  await shot(q, "1440-dark-en");
  await c2.close();
});

test("dark mobile Arabic, no page errors, no inline handlers in the chunk", async () => {
  await p.goto(S.base + "/#/aihub"); await ready(p);
  await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await shot(p, "390-dark-ar");
  const src = fs.readFileSync(path.join(ROOT, "aihub-ui.js"), "utf8");
  assert.ok(!/\son[a-z]+=/.test(src.replace(/aria-[a-z]+=|data-[a-z-]+=/g, "")), "no inline handlers");
  assert.deepEqual(errors, []);
});
