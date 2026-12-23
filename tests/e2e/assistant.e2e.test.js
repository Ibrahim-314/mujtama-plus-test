/* Phase 42 e2e against the REAL server (production build, Pi payments off). v2.188 «Mujtama+ AI Core»: the assistant runs on the
 * member's OWN provider connection (BYOK), so the stack boots with a throwaway vault key and a stub provider is linked for the member:
 * ✨ button in the comment composer → non-Plus: «المساعد لأعضاء Plus» with a link to #/membership (API 402) → Plus without a
 * connection: «اربط حسابك…» with a link to #/aihub → connection linked: sheet → transparency sheet → improve → «استخدام» fills the
 * box (never posted), usage recorded by the AI Core.
 * Also: no page errors, no inline handlers in the new chunk, core JS + CSS budgets untouched. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), path = require("node:path");
const { startStack, onboard, MOBILE, ROOT } = require("./harness");
const { coreOpts, linkStub } = require("./ai-core-e2e"); // v2.188: AI Core (BYOK) with a stub provider

let S, ctx, p; const errors = [];
const SUG = "شكراً جزيلاً على هذه النصيحة القيّمة";
const until = async (fn, arg, ms = 10000) => p.waitForFunction(fn, arg, { timeout: ms });
test.before(async () => {
  S = await startStack({ ...coreOpts() });
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "as_e2e", "مختبر المساعد");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("real server: ✨ assistant in the composer — upsell, not-enabled note, transparency, subscriber improve → use", async () => {
  const mk = await p.evaluate(async () => (await (await fetch("/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ text: "تعلم البرمجة خطوة بخطوة هو أفضل طريق لبدء مسيرتك" }) })).json()));
  const pid = mk.post.id;
  await p.goto(S.base + "/?nosw#/post/" + pid);
  await p.waitForSelector("#cin + .mp-asb", { timeout: 20000 }); // lazy `assistant` chunk attached the button to the comment box
  // non-subscriber → «المساعد لأعضاء Plus» with a link to the membership page
  await p.click("#cin + .mp-asb");
  await p.waitForSelector('#sheet a[href="#/membership"]', { timeout: 10000 });
  assert.match(await p.textContent("#sheet"), /المساعد لأعضاء Plus/);
  // API truth: 402 for non-subscribers
  const st = await p.evaluate(async () => { const r = await fetch("/api/assistant/write", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ text: "مرحبا", mode: "improve" }) }); return [r.status, (await r.json()).code]; });
  assert.deepEqual(st, [402, "plus_required"]);
  // staff grant (Plus, current membership engine) but no provider connection → «اربط حسابك…» with a link to #/aihub
  const { db } = S.app.ctx; const uid = (await db.get("SELECT id FROM users WHERE handle='as_e2e'")).id;
  await S.app.ctx.services.ai.grant({ id: uid }, { user: uid, days: 7 });
  await p.reload(); await p.waitForSelector("#cin + .mp-asb", { timeout: 20000 });
  await p.click("#cin + .mp-asb");
  await p.waitForSelector('#sheet a[href="#/aihub"]', { timeout: 10000 });
  assert.match(await p.textContent("#sheet"), /اربط حسابك لدى مزوّد ذكاء/);
  // the member's own connection (stub provider) → sheet → transparency → improve → «استخدام» fills the comment box (never posted)
  await linkStub(S, "as_e2e", { async chat() { return { text: SUG }; } }, { plus: false });
  await p.reload(); await p.waitForSelector("#cin + .mp-asb", { timeout: 20000 });
  await p.fill("#cin", "شكرا عالنصيحه");
  await p.click("#cin + .mp-asb");
  await p.waitForSelector("#mp-as-sheet [data-mode=improve]", { timeout: 10000 });
  assert.equal(await p.$("#mp-as-off"), null);
  await p.click("#mp-as-why");
  await p.waitForSelector("#mp-as-why-s", { timeout: 10000 });
  const why = await p.textContent("#mp-as-why-s");
  assert.match(why, /ما الذي يراه المساعد؟/); assert.match(why, /المشفّرة طرفياً/); assert.match(why, /لا نخزّن/);
  await p.click("#mp-as-ok");
  await p.click("#cin + .mp-asb");
  await p.waitForSelector("#mp-as-sheet [data-mode=improve]", { timeout: 10000 });
  await p.click('[data-mode="improve"]');
  await p.waitForSelector("#mp-as-use", { timeout: 10000 });
  assert.match(await p.textContent("#mp-as-res"), /مقترح من المساعد الذكي/);
  await p.click("#mp-as-use");
  await until((v) => document.querySelector("#cin")?.value === v, SUG);
  assert.equal(Number((await db.get("SELECT COUNT(*) n FROM comments WHERE post=$1", [pid])).n), 0, "nothing posted by the assistant");
  assert.equal(Number((await db.get("SELECT COALESCE(SUM(requests),0) n FROM ai_usage_records WHERE user_id=$1 AND feature='assistant' AND status='ok'", [uid])).n), 1);
  assert.deepEqual(errors, []);
});

test("build: assistant chunk has no inline handlers; core JS and CSS stay within budget", () => {
  const b = JSON.parse(fs.readFileSync(path.join(ROOT, "dist", "build.json")));
  const core = b.files.find((f) => /^assets\/app-.*\.js$/.test(f.file)), css = b.files.find((f) => /^assets\/app-.*\.css$/.test(f.file));
  assert.ok(core.br <= 90 * 1024, "core " + core.br); assert.ok(css.br <= 16 * 1024, "css " + css.br) /* v2.53: same CSS budget as tools/budget.mjs (14→16 KB) */;
  const ch = b.files.find((x) => /chunk-assistant-.*\.js$/.test(x.file)); assert.ok(ch, "assistant chunk built");
  const src = fs.readFileSync(path.join(ROOT, "dist", ch.file), "utf8");
  assert.ok(!/\son[a-z]+=["']/.test(src) && !/javascript:/.test(src));
});
