/* v2.187 «مساعد بلس» against the real server (production build, MOBILE): the ✨ button on every page (44 px, labelled, never over
 * the bottom bar or a compose bar, lazy chunk fetched on the first tap), the sheet with the tools that fit the page, the chat
 * with cited sources whose links are real routes, and the honest «غير مفعّل بعد» while the AI Core is off (no AI_VAULT_KEY).
 * v2.188 «Mujtama+ AI Core»: «on» = a second stack with a throwaway vault key where the member has Plus and their OWN connection
 * (a stub provider linked through the registry). Light, dark, English. Stub providers only (no API key, no network). */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
const { coreOpts, linkStub } = require("./ai-core-e2e"); // v2.188: AI Core (BYOK) with a stub provider
let S, V; // S: AI Core off (no vault key, like production before the key is set) · V: vault key set
const stub = {
  name: "stub", private: true, model: "m", canEmbed: false,
  async chat(messages) {
    const sys = messages[0].content, u = messages[messages.length - 1].content;
    if (/نتائج البحث في التطبيق/.test(u)) return { text: JSON.stringify({ reply: /reply in English/.test(sys) ? "Have a look at [s1] — see https://phish.example" : "لقيت لك هذا [s1] وشوف كمان #/admin و https://phish.example", cites: ["s1", "s77"] }), costMicros: 0 };
    if (/ثلاثة ردود/.test(sys)) return { text: JSON.stringify({ replies: ["شكراً على المشاركة الجميلة", "فكرة رائعة"] }), costMicros: 0 };
    if (/نصائح عملية/.test(u)) return { text: "• أبرز خبرتك في بايثون\n• جهّز أمثلة من مشاريعك", costMicros: 0 };
    return { text: "• الفكرة الأساسية باختصار\n• نقطة ثانية", costMicros: 0 };
  }
};
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); V = await startStack({ seedDemo: true, ...coreOpts() }); });
test.after(async () => { await S?.close(); await V?.close(); });
const axeRun = async (p, sel) => { await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") }); return p.evaluate(async (sel) => (await axe.run(document.querySelector(sel), { runOnly: ["wcag2a", "wcag2aa"] })).violations.map((v) => v.id + ":" + v.nodes.length), sel); };
async function open(name, o = {}) {
  const X = o.plus ? V : S;
  const c = await X.browser.newContext({ ...MOBILE, reducedMotion: "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  X.app.ctx.rl?.w?.clear?.();
  await onboard(p, X.base, name, "رائدة");
  if (o.plus) await linkStub(X, name, stub); // Plus (current membership engine) + the member's own connection (stub provider)
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  return { c, p, errors };
}
const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForSelector("#pl-fab:not([hidden])", { timeout: 20000 }); await p.waitForTimeout(900); };
const postId = (p) => p.evaluate(() => DB.posts.find((x) => x.status === "published" && !x.repostOf && x.type !== "article").id);
/** the ✨ button: 44 px+, labelled, inside the screen, not over any visible fixed bottom bar */
const fabOk = (p) => p.evaluate(() => {
  const f = document.getElementById("pl-fab"), r = f.getBoundingClientRect(), bad = [];
  if (r.width < 44 || r.height < 44) bad.push("size " + r.width);
  if (!f.getAttribute("aria-label")) bad.push("label");
  if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push("offscreen");
  for (const el of document.querySelectorAll(".bottomnav, .chatbar, .topbar, #pa-sheet")) {
    const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
    const b = el.getBoundingClientRect(); if (!b.width) continue;
    if (!(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom)) bad.push("overlaps " + el.className);
  }
  return bad;
});

test("off (no AI_VAULT_KEY): ✨ on every page, lazy chunk on first tap, honest «غير مفعّل بعد» sheet + chat, axe clean", async () => {
  const { c, p, errors } = await open("pa_off");
  for (const h of ["#/home", "#/explore", "#/jobs", "#/courses", "#/messages", "#/post/" + (await postId(p))]) { await go(p, h); assert.deepEqual(await fabOk(p), [], h); }
  assert.equal(await p.evaluate(() => !!window.MPPlusAI || !!document.querySelector('script[data-chunk="plusai"]')), false, "the sheet chunk is not loaded before the first tap");
  await p.click("#pl-fab"); await p.waitForSelector("#pa-sheet .pa-ask", { timeout: 15000 });
  assert.equal(await p.evaluate(() => !!window.MPPlusAI), true);
  assert.equal(await p.$eval('[data-pa-st="off"]', (e) => e.textContent.trim()), "غير مفعّل بعد");
  assert.match(await p.textContent("#pa-off"), /مساعد بلس غير مفعّل بعد/);
  assert.deepEqual(await p.$$eval("#pa-sheet [data-tool]", (x) => x.map((b) => b.dataset.tool)), ["summarize", "explain", "reply"], "post tools");
  assert.ok(await p.$$eval("#pa-sheet [data-tool]", (x) => x.every((b) => b.getAttribute("aria-disabled") === "true")));
  assert.equal(await p.$eval(".sheet .panel", (e) => e.getAttribute("role") + "|" + e.getAttribute("aria-modal") + "|" + !!document.getElementById(e.getAttribute("aria-labelledby"))), "dialog|true|true");
  assert.deepEqual(await axeRun(p, "#pa-sheet"), [], "axe sheet");
  await p.click("[data-pa-chat]"); await p.waitForSelector("#pa-log .pa-hello");
  assert.equal(await p.$eval("#pa-in", (e) => e.disabled), true); assert.equal(await p.$eval(".pa-send", (e) => e.disabled), true);
  assert.match(await p.textContent("#pa-log"), /مساعد بلس غير مفعّل بعد/);
  const small = await p.$$eval("#pa-sheet button:not([disabled]), #pa-sheet a", (x) => x.filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.width < 44 || r.height < 44); }).map((e) => e.className || e.tagName));
  assert.deepEqual(small, [], "44 px targets");
  assert.deepEqual(await axeRun(p, "#pa-sheet"), [], "axe chat");
  await p.keyboard.press("Escape"); await p.waitForFunction(() => document.getElementById("sheet").classList.contains("hidden"));
  assert.equal(await p.evaluate(() => document.activeElement?.id), "pl-fab", "focus returns to ✨");
  // the API is honest too
  const r = await p.evaluate(async () => { const x = await fetch("/api/assistant/chat", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ messages: [{ role: "user", content: "مرحبا" }] }) }); return [x.status, (await x.json()).code]; });
  assert.deepEqual(r, [503, "vault_not_configured"]);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errors, []); await c.close();
});

test("Plus on: post tools (summary, reply idea into the comment box), job fit tips, chat with real cited links only", async () => {
  const db = V.app.ctx.db, at = new Date().toISOString();
  const { c, p, errors } = await open("pa_on", { plus: true });
  const me = (await db.get("SELECT id FROM users WHERE handle='pa_on'")).id;
  await db.run("INSERT INTO jobs(id,poster_id,kind,title,body,category,mode,pay_type,status,created_at,updated_at,published_at) VALUES('jb_e2e',$1,'job','مطور بايثون','نبحث عن مطور بايثون لمنصة تعليمية، خبرة سنتين','tech','remote','fixed','open',$2,$2,$2) ON CONFLICT (id) DO NOTHING", [me, at]);
  const pid = await postId(p);
  await go(p, "#/post/" + pid); assert.deepEqual(await fabOk(p), []);
  await p.click("#pl-fab"); await p.waitForSelector('#pa-sheet [data-pa-st="on"]', { timeout: 15000 });
  await p.click('[data-tool="summarize"]'); await p.waitForSelector("#pa-out .pa-text");
  assert.match(await p.textContent("#pa-out .pa-text"), /الفكرة الأساسية/);
  await p.click('[data-tool="reply"]'); await p.waitForSelector("#pa-out .pa-sug");
  await p.evaluate(() => { window.__cin = document.querySelector("#cin"); });
  await p.click("#pa-out .pa-sug"); await p.waitForFunction(() => document.getElementById("sheet").classList.contains("hidden"));
  assert.equal(await p.evaluate(() => window.__cin.value), "شكراً على المشاركة الجميلة", "inserted into the comment box, not sent");
  // the comment box in use → the writing tools appear too
  await p.click("#cin"); await p.fill("#cin", "تعليقي"); await p.click("#pl-fab"); await p.waitForSelector('#pa-sheet [data-tool="polite"]');
  assert.deepEqual(await p.$$eval("#pa-sheet [data-tool]", (x) => x.map((b) => b.dataset.tool)), ["summarize", "explain", "reply", "rephrase", "improve", "shorter", "polite"]);
  await p.keyboard.press("Escape");
  // job page
  await go(p, "#/job/jb_e2e"); assert.deepEqual(await fabOk(p), []);
  await p.click("#pl-fab"); await p.waitForSelector('#pa-sheet [data-tool="fit"]');
  assert.deepEqual(await p.$$eval("#pa-sheet [data-tool]", (x) => x.map((b) => b.dataset.tool)), ["summarize", "fit"]);
  await p.click('[data-tool="fit"]'); await p.waitForSelector("#pa-out .pa-text"); assert.match(await p.textContent("#pa-out .pa-text"), /بايثون/);
  // chat
  await p.click("[data-pa-chat]"); await p.waitForSelector("#pa-log .pa-chip");
  await p.fill("#pa-in", "ابغى وظيفة بايثون"); await p.keyboard.press("Enter");
  await p.waitForSelector("#pa-log .pa-bot .pa-src", { timeout: 15000 });
  const bub = await p.$eval("#pa-log .pa-bot .pa-bub", (e) => e.textContent);
  assert.ok(!/https?:|#\//.test(bub), "no model link: " + bub);
  const hrefs = await p.$$eval("#pa-log a[href]", (x) => x.map((a) => a.getAttribute("href")));
  assert.ok(hrefs.length >= 2); for (const h of hrefs) assert.match(h, /^#\/(post|c|job|course)\/[\w%-]+$|^#\/[a-z]+$/, h);
  assert.equal(await p.$$eval("#pa-log .pa-cite", (x) => x.length), 1, "one citation (the unknown one dropped)");
  assert.deepEqual(await axeRun(p, "#pa-sheet"), [], "axe chat with an answer");
  const target = await p.$eval("#pa-log .pa-src", (a) => a.getAttribute("href"));
  await p.click("#pa-log .pa-src"); await p.waitForFunction((h) => location.hash === h && document.getElementById("sheet").classList.contains("hidden"), target);
  // the chat is kept for the session (memory only)
  await p.click("#pl-fab"); await p.waitForSelector("[data-pa-chat]"); await p.click("[data-pa-chat]"); await p.waitForSelector("#pa-log .pa-me");
  await p.click("[data-pa-new]"); await p.waitForSelector("#pa-log .pa-hello");
  assert.deepEqual(errors, []); await c.close();
});

test("dark and English: the sheet and chat follow the theme and the direction", async () => {
  for (const o of [{ dark: true }, { en: true }, { en: true, dark: true }]) {
    const n = "pa_" + (o.en ? "en" : "ar") + (o.dark ? "d" : "l");
    const { c, p, errors } = await open(n, { ...o, plus: true });
    await go(p, "#/post/" + (await postId(p))); assert.deepEqual(await fabOk(p), [], n);
    await p.click("#pl-fab"); await p.waitForSelector('#pa-sheet [data-pa-st="on"]', { timeout: 15000 });
    if (o.en) { assert.equal(await p.textContent("#pa-h"), "Plus Assistant"); assert.match(await p.textContent(".pa-ask"), /Ask Plus Assistant/); assert.match(await p.textContent("#pa-sheet"), /Tools for this post/); }
    const bg = await p.$eval(".sheet .panel", (e) => getComputedStyle(e).backgroundColor);
    assert.equal(/rgb\(255, 255, 255\)/.test(bg), !o.dark, "panel follows the theme: " + bg);
    await p.click("[data-pa-chat]"); await p.fill("#pa-in", o.en ? "python jobs" : "وظائف بايثون"); await p.click(".pa-send");
    await p.waitForSelector("#pa-log .pa-bot .pa-bub", { timeout: 15000 });
    if (o.en) assert.match(await p.textContent("#pa-log .pa-bot .pa-bub"), /Have a look/);
    // the user's bubble sits at the inline end in both directions
    const side = await p.$eval("#pa-log .pa-me .pa-bub", (e) => { const r = e.getBoundingClientRect(), s = e.closest(".pa-log").getBoundingClientRect(); return document.dir === "rtl" ? r.left - s.left < 30 : s.right - r.right < 30; });
    assert.equal(side, true, "my message at the inline end");
    assert.deepEqual(await axeRun(p, "#pa-sheet"), [], "axe " + n);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []); await c.close();
  }
});
