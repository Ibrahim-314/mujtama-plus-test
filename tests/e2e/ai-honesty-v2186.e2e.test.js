/* v2.186 — honest Plus against the REAL server (production build, no AI provider, Pi off — exactly like the live site):
 * the membership page and the Plus upsell list each feature with its real status chip («شغّالة» / «قريباً»), the subscribe
 * button is disabled and reads «قريباً» with the note «خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً»; the API refuses
 * the sale (409 ai_unavailable). With both providers switched on server-side the chips turn «شغّالة» and the sale is open again.
 * English: the same chips and button in English. No page errors, no horizontal scroll at 320 px, axe clean. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");
let S; test.before(async () => { S = await startStack(); }); test.after(async () => { await S.close(); });
const axeRun = async (p, sel) => { await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") }); return p.evaluate(async (sel) => (await axe.run(document.querySelector(sel), { runOnly: ["wcag2a", "wcag2aa"] })).violations.map((v) => v.id + ":" + v.nodes.length), sel); };
const setLang = (p, l) => p.evaluate(async (l) => { await fetch("/api/me/lang", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ lang: l }) }); DB.settings.lang = l; save(); }, l);
const NOTE = "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً";

test("Plus not sold while the AI is off: disabled «قريباً» + status chips (ar, en), API 409; on → «شغّالة» and the sale opens", async () => {
  const c = await S.browser.newContext({ ...MOBILE, viewport: { width: 320, height: 700 } }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "v86_hon", "عضو الأمانة"); await dismissTour(p);
  await S.app.ctx.services.assistant.seed(); // the plan bundles assistant + translate (as on the live site)
  await p.goto(S.base + "/?nosw#/membership"); await p.waitForSelector("#mb-soon");
  assert.equal(await p.$eval("#mb-soon", (b) => b.disabled && b.textContent.trim()), "قريباً");
  assert.equal(await p.$("#mb-buy"), null, "no live buy button");
  assert.match(await p.textContent(".mb-col.plus"), new RegExp(NOTE)); assert.match(await p.textContent(".mb-col.plus"), /مدفوعات Pi غير مفعّلة بعد/);
  const chips = await p.$$eval(".mb-col.plus [data-fst]", (x) => x.map((e) => [e.dataset.fst, e.textContent.trim(), e.className]));
  assert.ok(chips.length >= 2); assert.ok(chips.filter((x) => x[0] === "soon").length >= 2, "assistant + translate «قريباً»");
  for (const [st, txt, cls] of chips) { assert.equal(txt, st === "on" ? "شغّالة" : "قريباً"); assert.match(cls, st === "on" ? /\bok\b/ : /\bwarn\b/); }
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "no horizontal scroll at 320 px");
  assert.deepEqual(await axeRun(p, "#view"), [], "axe");
  // API truth
  const r = await p.evaluate(async () => { const x = await fetch("/api/membership/subscribe", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: "{}" }); return [x.status, (await x.json()).code]; });
  assert.deepEqual(r, [409, "ai_unavailable"]);
  // the upsell sheet (#/ai) — the same honesty
  await p.goto(S.base + "/?nosw#/ai"); await p.waitForSelector("#mp-sub[data-soon]", { timeout: 15000 });
  assert.equal(await p.$eval("#mp-sub", (b) => b.disabled && b.textContent.trim()), "قريباً");
  assert.match(await p.textContent("#mp-ai"), new RegExp(NOTE));
  assert.ok((await p.$$eval("#mp-ai [data-fst=soon]", (x) => x.length)) >= 2);
  // English
  await setLang(p, "en");
  await p.goto(S.base + "/?nosw#/membership"); await p.reload(); await p.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 15000 });
  await p.waitForSelector("#mb-soon"); await p.waitForFunction(() => /Coming soon/.test(document.querySelector("#mb-soon")?.textContent || ""), null, { timeout: 10000 });
  assert.match(await p.textContent(".mb-col.plus"), /AI services aren't switched on yet/);
  assert.match(await p.$eval(".mb-col.plus [data-fst=soon]", (e) => e.textContent), /Coming soon/);
  await setLang(p, "ar");
  // both providers on → «شغّالة», the disabled button is gone (Pi off keeps its own note)
  S.app.ctx.services.translate.setProvider({ name: "stub", private: true, supports: () => true, async translate(t, to) { return { text: `[${to}] ${t}`, costMicros: 0 }; } });
  S.app.ctx.services.assistant.setProvider({ name: "stub", private: true, model: "m", canEmbed: false, async chat() { return { text: "ok", costMicros: 0 }; } });
  await p.goto(S.base + "/?nosw#/membership"); await p.reload(); await p.waitForSelector(".mb-col.plus [data-fst]");
  assert.equal(await p.$("#mb-soon"), null);
  assert.ok(await p.$$eval(".mb-col.plus [data-fst]", (x) => x.every((e) => e.dataset.fst === "on" && e.textContent.trim() === "شغّالة")));
  assert.match(await p.textContent(".mb-col.plus"), /مدفوعات Pi غير مفعّلة بعد/);
  S.app.ctx.services.translate.setProvider(null); S.app.ctx.services.assistant.setProvider(null);
  assert.deepEqual(errs, []); await c.close();
});

test("admin «اختبر الآن» in #/admin/aihub: status rows and a live test result per provider", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "v86_adm", "مشرف الأمانة"); await dismissTour(p);
  await S.app.ctx.db.run("UPDATE users SET role='admin' WHERE handle='v86_adm'");
  await p.goto(S.base + "/?nosw#/admin/aihub"); await p.reload();
  await p.waitForSelector('#ah-svc [data-test="assistant"]', { timeout: 20000 });
  assert.deepEqual(await p.$$eval("#ah-svc [data-svc]", (x) => x.map((e) => e.dataset.svc)), ["assistant", "translate", "aihub_free"]);
  assert.match(await p.textContent("#ah-svc"), /موقوف حتى تعمل الخدمات/);
  await p.click('#ah-svc [data-test="translate"]');
  await p.waitForFunction(() => /not_configured/.test(document.querySelector('#ah-svc [data-svc="translate"] [data-res]')?.textContent || ""), null, { timeout: 10000 });
  S.app.ctx.services.translate.setProvider({ name: "stub", private: true, supports: () => true, async translate(t, to) { return { text: `[${to}] ${t}`, costMicros: 0 }; } });
  await p.click('#ah-svc [data-test="translate"]');
  await p.waitForFunction(() => /ms/.test(document.querySelector('#ah-svc [data-svc="translate"] [data-res] .sbadge.ok')?.textContent || ""), null, { timeout: 10000 });
  S.app.ctx.services.translate.setProvider(null);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errs, []); await c.close();
});
