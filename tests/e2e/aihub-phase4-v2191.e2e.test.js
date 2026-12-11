/* global DB */
/* global Remote */
/* v2.191 «مركز الذكاء» phase 4 — image and file input, e2e against the real server (production build). Provider HTTP is stubbed
 * server-side (createApp({ aiCoreOpts: { fetch } })) with OpenAI's documented SSE; no real key, no real provider, no paid request.
 * On a phone (390 px Arabic, 360 px with a Pi Browser user agent) and desktop English: ONE attach button, a picked image / PDF shows
 * name · type · size, upload progress then «ready», it can be removed, nothing reaches the provider before «Send», the note says the
 * file goes to the chosen provider, the sent message shows its attachments in the history, a blocked file shows its reason, a model
 * without image input is refused with a clear message and the files come back to the composer, and nothing overflows sideways. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { startStack, onboard, MOBILE, ensureBuild } = require("./harness");
const X = require("../../server/test/ai-files-fixtures");

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const OAI = "sk-proj-" + "F".repeat(40);
const chats = [];
const frame = (o) => `data: ${JSON.stringify(o)}\n\n`;
const sse = (model, t) => new Response([frame({ model, choices: [{ index: 0, delta: { content: t } }] }), frame({ model, choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } }), "data: [DONE]\n\n"].join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
async function stubFetch(url, init = {}) {
  const u = String(url);
  if (u === "https://api.openai.com/v1/models") return J({ object: "list", data: [{ id: "gpt-6-luna" }] });
  if (u === "https://api.groq.com/openai/v1/models") return J({ object: "list", data: [{ id: "openai/gpt-oss-120b" }] });
  if (u.endsWith("/chat/completions")) { const b = JSON.parse(init.body || "{}"); chats.push(b); return sse(b.model, "الصورة فيها مربع رمادي، والملف درس عن الخلايا."); }
  return J({ error: "nope" }, 404);
}
let S, ctx, p; const errors = [];
const SHOTS = process.env.AH_SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: false }); };
const ready = (page) => page.waitForSelector("#ah-box:not([aria-busy])", { timeout: 15000 });
const plus = async (handle) => { const u = await S.app.ctx.db.get("SELECT id FROM users WHERE handle=$1", [handle]); await S.app.ctx.services.ai.grant({ id: u.id }, { user: u.id, days: 30 }); return u.id; };
const noOverflow = async (page, where) => { const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(w[0] <= w[1] + 1, `${where}: page wider than the screen ${w}`); };
const linkKey = (page, provider, key) => page.evaluate(async ([provider, key]) => (await fetch("/api/ai-core/connections", { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ provider, key }) })).json(), [provider, key]);
const PNG = { name: "صورة-الدرس.png", mimeType: "image/png", buffer: X.png(24, 16) };
const PDF = { name: "درس الخلايا.pdf", mimeType: "application/pdf", buffer: X.pdf(["Cells are the basic unit of life", "Page two"], { compress: true }) };

test.before(async () => {
  ensureBuild?.();
  S = await startStack({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, fetch: stubFetch, legacyImport: false } });
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ah4_e2e", "مختبر المرحلة الرابعة");
  await plus("ah4_e2e");
  const r = await linkKey(p, "openai", OAI); assert.ok(r.connection, JSON.stringify(r));
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("phone 390: attach an image + a PDF → preview, progress → ready, remove, nothing sent before «Send», history shows them", async () => {
  chats.length = 0;
  await p.goto(S.base + "/#/aihub"); await ready(p);
  assert.equal(await p.locator("#ah-attach").count(), 1, "ONE attach button");
  assert.ok(await p.getAttribute("#ah-attach", "aria-label"));
  await shot(p, "390-1-composer");
  await p.setInputFiles("#ah-file", [PNG, PDF]);
  await p.waitForSelector('#ah-tray .ah-att[data-st="ok"] >> nth=1', { timeout: 10000 });
  const chips = await p.$$eval("#ah-tray .ah-att", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  assert.match(chips[0], /صورة-الدرس\.png/); assert.match(chips[0], /PNG/); assert.match(chips[1], /درس الخلايا\.pdf/); assert.match(chips[1], /PDF/); assert.match(chips[1], /2 ص/);
  assert.ok(await p.locator("#ah-tray img").count() >= 1, "image preview");
  assert.match(await p.textContent(".ah-attnote"), /لا يُرسل شيء قبل أن تضغط «إرسال»/);
  assert.match(await p.textContent(".ah-attnote"), /OpenAI/, "names the provider the file goes to");
  assert.equal(chats.length, 0, "nothing reached the provider yet");
  await noOverflow(p, "390 tray"); await p.locator("#ah-cf").scrollIntoViewIfNeeded(); await shot(p, "390-2-tray-ready");
  // remove the PDF, add it again, then send
  await p.click('#ah-tray .ah-att >> nth=1 >> [data-rmatt]');
  assert.equal(await p.locator("#ah-tray .ah-att").count(), 1);
  await p.setInputFiles("#ah-file", [PDF]);
  await p.waitForSelector('#ah-tray .ah-att[data-st="ok"] >> nth=1');
  await p.fill("#ah-in", "ماذا ترى في الصورة؟ ولخّص الملف");
  await p.click("#ah-send");
  await p.waitForSelector("#ah-log .ah-msg.ai .ah-bub", { timeout: 10000 });
  assert.equal(chats.length, 1, "one provider request on «Send»");
  const content = chats[0].messages.at(-1).content;
  assert.ok(content.some((x) => x.type === "image_url" && /^data:image\/png;base64,/.test(x.image_url.url)), "image sent in OpenAI's documented shape");
  assert.match(content.map((x) => x.text || "").join("\n"), /Cells are the basic unit of life/, "PDF text (model does not state PDF input → extracted text)");
  assert.equal(await p.locator("#ah-tray").count(), 0, "the tray empties after sending");
  const hist = await p.$$eval("#ah-log .ah-msg.me .ah-att", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  assert.equal(hist.length, 2); assert.match(hist[1], /نص مستخرج/);
  await noOverflow(p, "390 sent"); await shot(p, "390-3-sent-history");
  // reload: the history still shows them (server-side, owner-only preview)
  await p.goto(S.base + "/#/aihub"); await ready(p);
  await p.click("#ah-convs [data-conv]");
  await p.waitForSelector("#ah-log .ah-msg.me .ah-att img");
  const ok = await p.$eval("#ah-log .ah-msg.me .ah-att img", (img) => img.complete && img.naturalWidth > 0); assert.ok(ok, "owner preview loads");
  assert.deepEqual(errors, []);
});

test("phone 390: a blocked file shows its reason; a model without image input refuses and gives the files back", async () => {
  chats.length = 0;
  await p.goto(S.base + "/?nosw#/aihub"); await p.reload(); await ready(p); // a fresh page: no chat open
  await p.setInputFiles("#ah-file", [{ name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ\x90\0binary") }]);
  await p.waitForSelector('#ah-tray .ah-att[data-st="err"]');
  assert.match(await p.textContent('#ah-tray .ah-att[data-st="err"]'), /ممنوع لأسباب أمنية/);
  await shot(p, "390-4-blocked-file");
  await p.click("#ah-tray [data-rmatt]");
  // a Groq text-only model: the image is refused before any provider call and stays in the composer
  const g = await linkKey(p, "groq", "gsk_" + "Z".repeat(40)); assert.ok(g.connection, JSON.stringify(g));
  const dr = await p.evaluate(async (cid) => { const r = await fetch("/api/ai-core/defaults", { method: "PUT", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ connectionId: cid, model: "openai/gpt-oss-120b" }) }); return r.json(); }, g.connection.id);
  assert.equal(dr.defaults.provider, "groq");
  await p.reload(); await ready(p);
  await p.setInputFiles("#ah-file", [PNG]);
  await p.waitForSelector('#ah-tray .ah-att[data-st="ok"]');
  await p.fill("#ah-in", "صف الصورة"); await p.click("#ah-send");
  await p.waitForSelector("#ah-log .ah-msg.bad");
  assert.match(await p.textContent("#ah-log .ah-msg.bad"), /لا يقبل الصور/);
  assert.equal(chats.length, 0, "never sent — and never moved to another model");
  assert.equal(await p.locator('#ah-tray .ah-att[data-st="ok"]').count(), 1, "the image is back in the composer");
  await noOverflow(p, "390 refused"); await shot(p, "390-5-model-refuses-image");
  await p.evaluate(async () => { const cs = (await (await fetch("/api/ai-core/connections", { credentials: "same-origin" })).json()).connections; const o = cs.find((c) => c.provider === "openai"); await fetch("/api/ai-core/defaults", { method: "PUT", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ connectionId: o.id }) }); });
});

test("360 px Pi Browser + desktop English: fits, no sideways scroll, English strings", async () => {
  const pi = await S.browser.newContext({ ...MOBILE, viewport: { width: 360, height: 740 }, userAgent: MOBILE.userAgent + " PiBrowser/2.4", reducedMotion: "reduce" });
  await pi.addCookies((await ctx.cookies()).map((c) => ({ ...c })));
  const q = await pi.newPage(); q.on("pageerror", (e) => errors.push(e.message));
  await q.goto(S.base + "/?nosw#/aihub"); await ready(q);
  await q.setInputFiles("#ah-file", [PNG, PDF]);
  await q.waitForSelector('#ah-tray .ah-att[data-st="ok"] >> nth=1');
  await noOverflow(q, "360 tray"); await q.locator("#ah-cf").scrollIntoViewIfNeeded(); await shot(q, "360-1-tray-pi-browser");
  const box = await q.$eval("#ah-cf", (f) => f.getBoundingClientRect().width); assert.ok(box <= 360);
  await q.fill("#ah-in", "صف"); await q.click("#ah-send"); await q.waitForSelector("#ah-log .ah-msg.ai .ah-bub");
  await noOverflow(q, "360 sent"); await shot(q, "360-2-sent-pi-browser");
  await pi.close();
  const d = await S.browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "en-US" });
  await d.addCookies((await ctx.cookies()).map((c) => ({ ...c })));
  const e = await d.newPage(); e.on("pageerror", (x) => errors.push(x.message));
  await e.goto(S.base + "/?nosw#/aihub"); await ready(e);
  await e.evaluate(() => Remote.api("PUT", "/api/me/lang", { lang: "en" }).catch(() => { })); await e.reload(); await ready(e);
  await e.evaluate(() => { DB.settings.lang = "en"; document.documentElement.dir = "ltr"; document.documentElement.lang = "en"; return window.MPAIHub.view(); }); await ready(e);
  assert.equal(await e.getAttribute("#ah-attach", "aria-label"), "Attach an image or file");
  await e.setInputFiles("#ah-file", [PNG]); await e.waitForSelector('#ah-tray .ah-att[data-st="ok"]');
  assert.match(await e.textContent(".ah-attnote"), /Nothing is sent before you tap «Send»/);
  await shot(e, "desktop-en-tray");
  await d.close();
  assert.deepEqual(errors, []);
});
