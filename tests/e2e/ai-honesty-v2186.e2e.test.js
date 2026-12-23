/* v2.186 — honest Plus against the REAL server (production build, no AI provider, Pi off — exactly like the live site):
 * the membership page and the Plus upsell list each feature with its real status chip («شغّالة» / «قريباً»), the subscribe
 * button is disabled and reads «قريباً» with the note «خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً»; the API refuses
 * the sale (409 ai_unavailable). v2.188 «Mujtama+ AI Core»: the plan's AI feature is `ai_hub` (the member's own provider account),
 * which works once the server's AI_VAULT_KEY is set — a second stack booted with a vault key shows «شغّالة» and the sale open.
 * English: the same chips and button in English. Admin #/admin/aihub shows the vault state and provider switches, never a key.
 * No page errors, no horizontal scroll at 320 px, axe clean. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");
const { coreOpts } = require("./ai-core-e2e"); // v2.188: a throwaway vault key for the «on» stack
let S; test.before(async () => { S = await startStack(); }); test.after(async () => { await S.close(); });
const axeRun = async (p, sel) => { await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") }); return p.evaluate(async (sel) => (await axe.run(document.querySelector(sel), { runOnly: ["wcag2a", "wcag2aa"] })).violations.map((v) => v.id + ":" + v.nodes.length), sel); };
const setLang = (p, l) => p.evaluate(async (l) => { await fetch("/api/me/lang", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ lang: l }) }); DB.settings.lang = l; save(); }, l);
const NOTE = "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً";

test("Plus not sold while the AI is off: disabled «قريباً» + status chips (ar, en), API 409; on → «شغّالة» and the sale opens", async () => {
  const c = await S.browser.newContext({ ...MOBILE, viewport: { width: 320, height: 700 } }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "v86_hon", "عضو الأمانة"); await dismissTour(p);
  await p.goto(S.base + "/?nosw#/membership"); await p.waitForSelector("#mb-soon");
  assert.equal(await p.$eval("#mb-soon", (b) => b.disabled && b.textContent.trim()), "قريباً");
  assert.equal(await p.$("#mb-buy"), null, "no live buy button");
  assert.match(await p.textContent(".mb-col.plus"), new RegExp(NOTE)); assert.match(await p.textContent(".mb-col.plus"), /مدفوعات Pi غير مفعّلة بعد/);
  const chips = await p.$$eval(".mb-col.plus [data-fst]", (x) => x.map((e) => [e.dataset.fst, e.textContent.trim(), e.className]));
  assert.ok(chips.length >= 1); assert.ok(chips.filter((x) => x[0] === "soon").length >= 1, "ai_hub «قريباً» (no vault key)");
  for (const [st, txt, cls] of chips) { assert.equal(txt, st === "on" ? "شغّالة" : "قريباً"); assert.match(cls, st === "on" ? /\bok\b/ : /\bwarn\b/); }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "no horizontal scroll at 320 px");
  assert.deepEqual(await axeRun(p, "#view"), [], "axe");
  // API truth
  const r = await p.evaluate(async () => { const x = await fetch("/api/membership/subscribe", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: "{}" }); return [x.status, (await x.json()).code]; });
  assert.deepEqual(r, [409, "ai_unavailable"]);
  // the old upsell page #/ai now opens the membership page (v2.188)
  await p.goto(S.base + "/?nosw#/ai"); await p.waitForFunction(() => location.hash === "#/membership", null, { timeout: 15000 });
  // English
  await setLang(p, "en");
  await p.goto(S.base + "/?nosw#/membership"); await p.reload(); await p.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 15000 });
  await p.waitForSelector("#mb-soon"); await p.waitForFunction(() => /Coming soon/.test(document.querySelector("#mb-soon")?.textContent || ""), null, { timeout: 10000 });
  assert.match(await p.textContent(".mb-col.plus"), /AI services aren't switched on yet/);
  assert.match(await p.$eval(".mb-col.plus [data-fst=soon]", (e) => e.textContent), /Coming soon/);
  await setLang(p, "ar");
  assert.deepEqual(errs, []); await c.close();
  // the vault key set (a second stack, like Render after AI_VAULT_KEY) → «شغّالة», the disabled button is gone (Pi off keeps its own note)
  const S2 = await startStack({ ...coreOpts() });
  try {
    const c2 = await S2.browser.newContext({ ...MOBILE }); const q = await c2.newPage(); q.on("pageerror", (e) => errs.push(e.message));
    await onboard(q, S2.base, "v86_hon2", "عضو الأمانة"); await dismissTour(q);
    await q.goto(S2.base + "/?nosw#/membership"); await q.waitForSelector(".mb-col.plus [data-fst]");
    assert.equal(await q.$("#mb-soon"), null);
    assert.ok(await q.$$eval(".mb-col.plus [data-fst]", (x) => x.every((e) => e.dataset.fst === "on" && e.textContent.trim() === "شغّالة")));
    assert.match(await q.textContent(".mb-col.plus"), /مدفوعات Pi غير مفعّلة بعد/);
    await c2.close();
  } finally { await S2.close(); }
  assert.deepEqual(errs, []);
});

test("admin #/admin/aihub (v2.188): vault state + provider switches, never a key; the old «اختبر الآن» API reports vault state only", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "v86_adm", "مشرف الأمانة"); await dismissTour(p);
  await S.app.ctx.db.run("UPDATE users SET role='admin' WHERE handle='v86_adm'");
  await p.goto(S.base + "/?nosw#/admin/aihub"); await p.reload();
  await p.waitForSelector("#ah-box:not([aria-busy]) [data-en]", { timeout: 20000 });
  assert.match(await p.textContent("#ah-box"), /غير مضبوطة \(AI_VAULT_KEY\)/);
  assert.ok((await p.$$eval("#ah-box [data-en]", (x) => x.map((e) => e.dataset.en))).includes("openrouter"));
  const pv = await p.evaluate(async () => (await fetch("/api/admin/ai/providers", { headers: { "X-Requested-With": "mujtama" } })).json());
  assert.equal(pv.sellable, false); assert.equal(pv.byok, true);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errs, []); await c.close();
});
