/* global DB */
/* global Remote */
/* v2.190 «مركز الذكاء» phase 3 — streamed chat, e2e against the real server (production build). Provider HTTP is stubbed server-side
 * (createApp({ aiCoreOpts: { fetch } })) with OpenAI's documented data-only SSE (`data: {chunk}` … `data: [DONE]`); no real key, no
 * real provider, no paid request. Covers, on a phone (390 px Arabic, and 360 px with a Pi Browser user agent) and desktop English:
 *   the reply appears piece by piece (thinking → generating → done), Markdown + code block with a working copy button, the model name
 *   is visible, a double tap sends ONE request, «stop» aborts the provider request and keeps the text as «stopped», a provider error
 *   shows the reason + remedy in Arabic and English, the capability list says what really works, and nothing overflows sideways. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { startStack, onboard, MOBILE, ensureBuild } = require("./harness");

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OAI = "sk-proj-" + "E".repeat(40), POOR = "sk-proj-POOR" + "p".repeat(36);
const chats = []; let slow = 0, parts = null, aborted = 0;
const frame = (o) => `data: ${JSON.stringify(o)}\n\n`;
function sse(model, pieces, delay, signal) {
  const enc = new TextEncoder(); let i = 0, gone = false;
  const all = [...pieces.map((t) => frame({ model, choices: [{ index: 0, delta: { content: t } }] })), frame({ model, choices: [], usage: { prompt_tokens: 5, completion_tokens: pieces.length } }), "data: [DONE]\n\n"];
  return new Response(new ReadableStream({
    start(c) { signal?.addEventListener("abort", () => { gone = true; aborted++; try { c.error(Object.assign(new Error("aborted"), { name: "AbortError" })); } catch { /* closed */ } }, { once: true }); },
    async pull(c) { if (gone) return; await sleep(delay); if (gone) return; if (i >= all.length) return c.close(); c.enqueue(enc.encode(all[i++])); }
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
}
async function stubFetch(url, init = {}) {
  const u = String(url), key = String((init.headers || {}).Authorization || "").replace(/^Bearer /, "");
  if (u === "https://api.openai.com/v1/models") return J({ object: "list", data: [{ id: "gpt-6-luna" }] });
  if (u.endsWith("/chat/completions")) {
    const b = JSON.parse(init.body || "{}"); chats.push({ key, body: b });
    if (/POOR/.test(key)) return J({ error: { message: "You exceeded your current quota", code: "insufficient_quota" } }, 429);
    return sse(b.model, parts || ["## عنوان\n", "مرحباً **بك**.\n\n", "```js\n", "const x = 1;\n", "console.log(x);\n", "```\n", "تم."], slow || 40, init.signal);
  }
  return J({ error: "nope" }, 404);
}
let S, ctx, p; const errors = [];
const SHOTS = process.env.AH_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: false }); };
const ready = (page) => page.waitForSelector("#ah-box:not([aria-busy])", { timeout: 15000 });
const plus = async (handle) => { const u = await S.app.ctx.db.get("SELECT id FROM users WHERE handle=$1", [handle]); await S.app.ctx.services.ai.grant({ id: u.id }, { user: u.id, days: 30 }); return u.id; };
const noOverflow = async (page, where) => { const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(w[0] <= w[1] + 1, `${where}: page wider than the screen ${w}`); };
let uid;

test.before(async () => {
  ensureBuild?.();
  S = await startStack({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, fetch: stubFetch, legacyImport: false } });
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: S.base });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ah3_e2e", "مختبر المرحلة الثالثة");
  uid = await plus("ah3_e2e");
  const r = await p.evaluate(async (key) => (await fetch("/api/ai-core/connections", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ provider: "openai", key, label: "شخصي" }) })).json(), OAI);
  assert.ok(r.connection, JSON.stringify(r));
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("streamed reply on a phone: thinking → generating → done, Markdown + code with copy, model visible, no overflow", async () => {
  chats.length = 0; slow = 60;
  await p.goto(S.base + "/#/aihub"); await ready(p);
  assert.match(await p.textContent("#ah-model"), /gpt-6-luna/, "the model the chat runs on is visible");
  assert.match(await p.textContent(".ah-costline"), /Plus Pro لا يغطيها/);
  await p.fill("#ah-in", "اشرح لي بمثال");
  await p.click("#ah-send");
  await p.waitForSelector("#ah-live", { timeout: 5000 });
  assert.ok(await p.isVisible("#ah-stop"), "stop replaces send while writing"); assert.ok(!(await p.isVisible("#ah-send")));
  await p.waitForFunction(() => { const el = document.querySelector("#ah-live .ah-md"); return el && el.textContent.length > 3; }, null, { timeout: 8000 });
  const midway = await p.textContent("#ah-live");
  await shot(p, "390-ar-streaming");
  await p.waitForSelector("#ah-live", { state: "detached", timeout: 15000 });
  const last = p.locator(".ah-msg.ai").last();
  assert.ok((await last.textContent()).length > midway.length - 30, "the text kept growing");
  assert.equal(await last.locator("h5").count(), 1, "## heading rendered"); assert.equal(await last.locator("b").first().textContent(), "بك");
  assert.equal((await last.locator(".ah-code pre code").textContent()).trim(), "const x = 1;\nconsole.log(x);");
  assert.equal(await last.locator("script").count(), 0);
  await last.locator("[data-copy]").click();
  await p.waitForFunction(() => document.querySelector("[data-copy][data-done='1']"), null, { timeout: 3000 });
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => null));
  if (clip !== null) assert.equal(clip.trim(), "const x = 1;\nconsole.log(x);");
  assert.equal(chats.length, 1); assert.equal(chats[0].body.stream, true); assert.equal(chats[0].body.model, "gpt-6-luna");
  assert.ok(await p.isVisible("#ah-send")); assert.ok(!(await p.isVisible("#ah-stop")));
  await noOverflow(p, "390 chat");
  await shot(p, "390-ar-done");
  assert.ok(!(await p.content()).includes(OAI), "the key never reaches the page");
  assert.equal(await p.evaluate(() => Object.keys(localStorage).some((k) => /sk-proj/.test(localStorage.getItem(k) || ""))), false);
});

test("a double tap sends ONE request; stop aborts the provider request and keeps the text as «stopped»", async () => {
  chats.length = 0; aborted = 0; slow = 120; parts = Array.from({ length: 30 }, (_, i) => "جزء" + i + " ");
  await p.fill("#ah-in", "اكتب طويلاً");
  await p.evaluate(() => { const f = document.querySelector("#ah-cf"); f.requestSubmit(); f.requestSubmit(); document.querySelector("#ah-send")?.click(); });
  await p.waitForFunction(() => { const el = document.querySelector("#ah-live .ah-md"); return el && /جزء1/.test(el.textContent); }, null, { timeout: 8000 });
  assert.equal(chats.length, 1, "one provider request for a double tap");
  await p.click("#ah-stop");
  await p.waitForSelector("#ah-live", { state: "detached", timeout: 8000 });
  assert.ok(aborted >= 1, "the provider stream was aborted");
  const last = p.locator(".ah-msg.ai").last();
  assert.match(await last.textContent(), /أوقفتَ الرد هنا/); assert.doesNotMatch(await last.textContent(), /جزء29/);
  const rows = await S.app.ctx.db.all("SELECT outcome FROM ai_usage_records WHERE user_id=$1 ORDER BY created_at", [uid]);
  assert.equal(rows.length, 2, "each request logged exactly once"); assert.equal(rows.at(-1).outcome, "cancelled");
  parts = null;
  await shot(p, "390-ar-stopped");
});

test("provider error: reason + remedy in Arabic; the capability list is honest; English at 360 px with a Pi Browser user agent", async () => {
  chats.length = 0;
  const r = await p.evaluate(async (key) => (await fetch("/api/ai-core/connections", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ provider: "openai", key, label: "فقير" }) })).json(), POOR);
  assert.ok(r.connection, JSON.stringify(r));
  const conv = await p.evaluate(async (cid) => (await fetch("/api/ai-core/conversations", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ connectionId: cid, model: "gpt-6-luna" }) })).json(), r.connection.id);
  await p.reload(); await ready(p);
  await p.click(`[data-conv="${conv.conversation.id}"]`); await p.waitForSelector("#ah-in");
  assert.match(await p.textContent("#ah-model"), /فقير/, "the connection this chat runs on is named");
  await p.fill("#ah-in", "مرحبا"); await p.click("#ah-send");
  await p.waitForSelector(".ah-msg.bad", { timeout: 8000 });
  const bad = await p.textContent(".ah-msg.bad");
  assert.match(bad, /رصيدك لدى المزوّد غير كافٍ/); assert.match(bad, /اشحن رصيدك/); assert.doesNotMatch(bad, /exceeded your current quota/);
  assert.ok(await p.isVisible(".ah-msg.bad [data-retry]"), "a retry button");
  assert.equal(chats.length, 1, "no fallback to the other connection"); assert.ok(chats[0].key.includes("POOR"));
  // capabilities: streaming supported; since v2.191 (phase 4) image input is implemented (GPT-6 Luna states image input) and file input
  // is «partial» for it (no PDF claim → extracted text only); image generation is supported since v2.233 (own image model)
  await p.click("#ah-caps summary"); await p.waitForSelector('#ah-caps [data-feature="streaming"]', { timeout: 5000 });
  assert.equal(await p.getAttribute('#ah-caps [data-feature="streaming"] [data-cap]', "data-cap"), "supported");
  assert.equal(await p.getAttribute('#ah-caps [data-feature="image_input"] [data-cap]', "data-cap"), "supported");
  assert.equal(await p.getAttribute('#ah-caps [data-feature="file_input"] [data-cap]', "data-cap"), "partial");
  assert.equal(await p.getAttribute('#ah-caps [data-feature="image_generation"] [data-cap]', "data-cap"), "supported"); // v2.233: OpenAI Images API («خلفية من وصفك»)
  await noOverflow(p, "390 error + caps");
  await shot(p, "390-ar-error-caps");
  await p.locator("#ah-caps").scrollIntoViewIfNeeded(); await shot(p, "390-ar-caps");
  // English, 360 px, Pi Browser UA
  const c2 = await S.browser.newContext({ ...MOBILE, viewport: { width: 360, height: 740 }, locale: "en-US", reducedMotion: "reduce", userAgent: MOBILE.userAgent + " PiBrowser/2.0" });
  await c2.addCookies((await ctx.cookies()).map((c) => ({ ...c })));
  const q = await c2.newPage(); q.on("pageerror", (e) => errors.push(e.message));
  await q.goto(S.base + "/?nosw#/aihub"); await ready(q);
  await q.evaluate(() => Remote.api("PUT", "/api/me/lang", { lang: "en" }).catch(() => { }));
  await q.reload(); await ready(q);
  await q.evaluate(() => { DB.settings.lang = "en"; document.documentElement.dir = "ltr"; document.documentElement.lang = "en"; return window.MPAIHub.view(); }); await ready(q);
  assert.equal(await q.evaluate(() => DB.settings.lang), "en");
  await q.click(`[data-conv="${conv.conversation.id}"]`); await q.waitForSelector("#ah-in");
  await q.fill("#ah-in", "hello"); await q.click("#ah-send");
  await q.waitForSelector(".ah-msg.bad:last-child", { timeout: 8000 });
  const lastBad = await q.locator(".ah-msg.bad").last().textContent();
  assert.match(lastBad, /provider balance is too low|spend limit/i); assert.match(lastBad, /Top up/);
  await noOverflow(q, "360 en");
  await shot(q, "360-en-pi-error");
  await c2.close();
  assert.deepEqual(errors, [], "no page errors");
});
