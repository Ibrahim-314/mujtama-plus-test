/* v2.232.0 «الرئيسية ٣ — المحتوى»: Home is the hub only, in the approved order (welcome · shortcuts · «أكمل من حيث توقفت» ·
 * «من مجتمعك» · centres 3×2 · «فرص مختارة لك» · «فاتك اليوم»); «أكمل…» and «فرص…» are hidden when there is nothing real to
 * show. The posts feed and its editor MOVED (nothing removed) into Communities › «المنشورات»; «المجتمعات» is the directory.
 * Sections have deep links (#/communities/posts · #/communities/groups), the last one is remembered, old feed links land on
 * the posts section, and the feed keeps its tabs («⋯» included), stories slot, editor shortcuts, infinite scroll and actions. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE, DESKTOP } = require("./harness");
const { seedDiscovery } = require("./discovery-seed");
let S; test.before(async () => { S = await startStack(); }); test.after(async () => { await S.close(); });
test.beforeEach(() => S.app.ctx.rl.w?.clear?.()); /* every test signs up 1–2 members from one IP; the register limit is 5 an hour */
const go = async (p, h) => { await p.evaluate((h) => { location.hash = h; }, h); await p.waitForTimeout(500); };
/* the first-week challenges card (identity-ui.js) is a <section class="challenges"> without an id, placed right under the shortcuts */
const shown = (p) => p.$$eval("#view .hub > section", (xs) => xs.filter((x) => !x.hidden && x.getBoundingClientRect().height > 0).map((x) => x.id.replace("hb-s-", "") || (x.classList.contains("challenges") ? "challenges" : "?")));
const all = (p) => p.$$eval("#view .hub > section", (xs) => xs.map((x) => x.id.replace("hb-s-", "") || (x.classList.contains("challenges") ? "challenges" : "?")));
const homeReady = async (p) => { await go(p, "#/home"); await p.waitForSelector("#view .hub #hb-s-welcome"); await p.waitForTimeout(900); };
const feedReady = async (p, h = "#/communities/posts") => { await go(p, h); await p.waitForSelector("#view .wrap.cm-posts #hcomp", { timeout: 15000 }); };

test("home: approved section order, no feed or editor on Home, empty sections hidden", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_order", "عضو الترتيب"); await seedDiscovery(S.app.ctx, p); await p.reload(); await dismissTour(p);
  await homeReady(p);
  await p.locator("#hb-s-opps").scrollIntoViewIfNeeded().catch(() => { }); await p.waitForFunction(() => { const s = document.querySelector("#hb-s-opps"); return s && !s.querySelector(".hb-load"); }, null, { timeout: 10000 });
  await p.waitForSelector("#view .hub > section.challenges", { timeout: 10000 }); /* a new member's first week: the challenges card sits under the shortcuts */
  assert.deepEqual(await all(p), ["welcome", "quick", "challenges", "continue", "community", "centers", "opps", "hb-dig"], "every section in the approved order, «فاتك اليوم» last");
  assert.deepEqual((await shown(p)).filter((k) => k !== "hb-dig"), ["welcome", "quick", "challenges", "community", "centers"], "a new member: nothing to continue, no published opportunities → those two are not shown");
  await p.waitForSelector("#hb-dig:not([hidden]) .d-digest", { timeout: 10000 }); /* the seeded day has a digest: it closes Home, once */
  assert.equal(await p.$$eval("#view .d-digest", (x) => x.length), 1);
  assert.equal(await p.$("#view #hcomp"), null, "the editor is not on Home");
  assert.equal(await p.$("#view .wrap > .post-card"), null, "the feed is not on Home");
  assert.equal(await p.$("#view .wrap > .tabs"), null, "the feed tabs are not on Home");
  /* shortcuts: four, same destinations; «أنشئ» opens the editor */
  assert.deepEqual(await p.$$eval("#hb-s-quick .hb-action", (x) => x.map((a) => a.getAttribute("href"))), ["#/home", "#/studio", "#/jobs", "#/explore"]);
  /* «من مجتمعك»: at most 2 real posts, «عرض الكل» opens Communities › «المنشورات» */
  const n = await p.$$eval("#hb-s-community .hb-pc", (x) => x.length); assert.ok(n >= 1 && n <= 2, "1–2 community posts: " + n);
  assert.equal(await p.getAttribute("#hb-s-community .hb-more", "href"), "#/communities/posts");
  /* centres: compact 3×2 with the same six destinations, descriptions in the «الكل» sheet */
  assert.deepEqual(await p.$$eval("#hb-s-centers .hb-center", (x) => x.map((a) => a.getAttribute("href"))), ["#/communities", "#/aihub", "#/jobs", "#/market", "#/cv", "#/courses"]);
  const cols = await p.$$eval("#hb-s-centers .hb-center", (x) => new Set(x.map((a) => Math.round(a.getBoundingClientRect().top))).size); assert.equal(cols, 2, "two rows of three");
  await p.click('#hb-s-centers [data-hb="centers"]'); await p.waitForSelector("#sheet .hb-csl");
  assert.equal(await p.$$eval("#sheet .hb-csa small", (x) => x.filter((s) => s.textContent.trim().length > 5).length), 6, "each centre has its description in «الكل»");
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  /* the welcome card opens the profile */
  assert.equal(await p.getAttribute("#hb-s-welcome .hb-hero-link", "href"), "#/me");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "no horizontal scroll");
  assert.deepEqual(errs, []); await c.close();
});

test("home: «أكمل من حيث توقفت» and «فرص مختارة لك» appear only from real data (draft, visited page, published jobs)", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_cont", "عضو المتابعة"); await dismissTour(p);
  await homeReady(p);
  await p.waitForFunction(() => { const s = document.querySelector("#hb-s-continue"); return s && s.hidden && !s.getAttribute("aria-busy"); }, null, { timeout: 10000 });
  /* a synced draft + an «المزيد» page visited on this device + two open jobs */
  const ok = await p.evaluate(async () => (await fetch("/api/drafts/dr_h3cont01", { method: "PUT", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify({ data: { type: "post", markdown: "مسودة عن تعلم البرمجة" }, device: "web" }) })).ok);
  assert.ok(ok, "draft saved");
  const now = new Date().toISOString(), me = await p.evaluate(() => DB.me);
  await S.app.ctx.db.run("INSERT INTO jobs (id, poster_id, kind, title, body, category, status, created_at, updated_at, published_at) VALUES ('job_h3a',$1,'job','مطوّر واجهات أمامية','وصف','tech','open',$2,$2,$2)", [me, now]);
  await S.app.ctx.db.run("INSERT INTO jobs (id, poster_id, kind, title, body, category, status, created_at, updated_at, published_at) VALUES ('job_h3b',$1,'freelance','ترجمة محتوى تقني','وصف','writing','open',$2,$2,$2)", [me, now]);
  await p.evaluate(async () => { await MPChunks.load("menu"); const it = MPMenu.items().find((x) => !x.staff && !x.door && x.r !== "explore"); localStorage.setItem("mp.menu.recent", JSON.stringify([it.h])); }); // eslint-disable-line no-undef
  await p.reload(); await homeReady(p);
  await p.waitForFunction(() => { const s = document.querySelector("#hb-s-continue"); return s && !s.hidden && s.querySelectorAll(".hb-ct").length >= 2; }, null, { timeout: 10000 });
  assert.ok(await p.$('#hb-s-continue [data-hb="draft"][data-id="dr_h3cont01"]'), "the draft");
  assert.ok(await p.$("#hb-s-continue a.hb-ct[href^='#/']"), "the visited page");
  await p.locator("#hb-s-opps").scrollIntoViewIfNeeded(); await p.waitForFunction(() => document.querySelectorAll("#hb-s-opps .hb-op").length >= 2, null, { timeout: 10000 });
  assert.equal(await p.$eval("#hb-s-opps", (s) => s.hidden), false);
  assert.deepEqual((await p.$$eval("#hb-s-opps .hb-op", (x) => x.map((a) => a.getAttribute("href")))).sort(), ["#/job/job_h3a", "#/job/job_h3b"]);
  assert.equal(await p.$$eval("#hb-s-opps .hb-op .hb-tag", (x) => x.length), 2, "each opportunity has its type tag");
  /* the draft reopens in the editor */
  await p.click('#hb-s-continue [data-hb="draft"]'); await p.waitForSelector("#composer3", { state: "visible", timeout: 15000 });
  assert.match(await p.inputValue("#c3-text"), /مسودة عن تعلم البرمجة/);
  await S.app.ctx.db.run("DELETE FROM jobs WHERE id IN ('job_h3a','job_h3b')");
  assert.deepEqual(errs, []); await c.close();
});

test("communities › «المنشورات»: the moved feed and editor work there (tabs, «⋯», editor shortcuts, stories slot, scroll, actions)", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_feed", "عضو الخلاصة"); await seedDiscovery(S.app.ctx, p); await p.reload(); await dismissTour(p);
  await feedReady(p);
  assert.equal(await p.$eval(".cm-seg a[aria-current=page]", (a) => a.dataset.sec), "posts");
  assert.equal(await p.evaluate(() => document.body.classList.contains("on-feed")), true);
  assert.ok(await p.$("#view #hcomp #cbar"), "editor field");
  assert.deepEqual(await p.$$eval("#hcomp .h2c-q [data-q]", (x) => x.map((b) => b.dataset.q)), ["img", "video", "audio", "poll", "thread", "article", "ai"], "all editor shortcuts incl. thread and poll");
  assert.ok(await p.$("#hcomp .h2c-av"), "the avatar slot that carries the add-story «+»");
  await p.waitForSelector("#view .wrap > .tabs #d-tabedit"); await p.waitForSelector("#view .wrap > .tabs .tab[data-mode=for]");
  assert.ok(await p.$("#view .wrap > .tabs #d-tabmore"), "«⋯» more tabs (زمني/الأحدث/استكشف)");
  const first = await p.$$eval("#view .wrap > .post-card", (x) => x.length); assert.ok(first > 0, "feed cards");
  /* «⋯» → «الأحدث» switches the feed */
  await p.click("#d-tabmore"); await p.waitForSelector('#sheet [data-mode="latest"]'); await p.click('#sheet [data-mode="latest"]');
  await p.waitForFunction(() => document.querySelector('#view .wrap > .tabs [data-mode="latest"]')?.getAttribute("aria-pressed") === "true", null, { timeout: 8000 });
  await p.click('#view .wrap > .tabs [data-mode="for"]'); await p.waitForTimeout(400);
  /* a post action (like) patches in place */
  const like = p.locator("#view .wrap > .post-card [data-react]").first(); const pid = await like.getAttribute("data-react");
  await like.click(); await p.waitForFunction((id) => !!document.querySelector(`#view [data-react="${id}"].on, #view [data-react="${id}"][aria-pressed=true]`), pid, { timeout: 8000 });
  /* infinite scroll keeps working when there is more */
  if (await p.$("#more-sentinel")) { await p.evaluate(() => document.getElementById("more-sentinel").scrollIntoView()); await p.waitForFunction((n) => document.querySelectorAll("#view .wrap > .post-card").length > n, first, { timeout: 8000 }); }
  /* the editor's shortcuts open the editor in the right mode */
  await p.evaluate(() => scrollTo(0, 0)); await p.click('#hcomp [data-q="poll"]'); await p.waitForSelector("#composer3", { state: "visible", timeout: 15000 });
  assert.ok(await p.$("#composer3 [data-po]"), "poll editor");
  assert.deepEqual(errs, []); await c.close();
});

test("communities › «المنشورات»: the editor publishes and the post shows in the feed; «أنشئ» on Home lands there after publishing", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_pub", "عضو النشر"); await dismissTour(p);
  await feedReady(p);
  await p.click("#cbar"); await p.waitForSelector("#composer3[data-mode=general]");
  await p.fill("#c3-text", "منشور من قسم المنشورات في المجتمعات"); await p.click("#c3-pub"); await p.waitForSelector("#composer3", { state: "detached", timeout: 15000 });
  /* «لك» is server-ranked (unchanged by this release), so where a brand-new post lands in it depends on ranking; «الأحدث» is by time */
  await p.evaluate(() => { feedMode = "latest"; feedLimit = 10; rerender(); }); // eslint-disable-line no-undef
  await p.waitForFunction(() => [...document.querySelectorAll("#view .wrap > .post-card")].some((c) => c.textContent.includes("منشور من قسم المنشورات في المجتمعات")), null, { timeout: 10000 }).catch(async (e) => { throw new Error(e.message + " | " + JSON.stringify(await p.evaluate(() => [location.hash, feedMode, document.querySelector("#view .wrap")?.className, [...document.querySelectorAll("#view .wrap > *")].map((c) => c.tagName + "." + c.className).slice(0, 12), [...document.querySelectorAll("#view .post-card")].map((c) => c.textContent.replace(/\s+/g, " ").slice(0, 60))]))); }); // eslint-disable-line no-undef
  await homeReady(p);
  await p.click('#hb-s-quick [data-hb="compose"]'); await p.waitForSelector("#composer3[data-mode=general]");
  await p.fill("#c3-text", "منشور بدأته من الرئيسية"); await p.click("#c3-pub"); await p.waitForSelector("#composer3", { state: "detached", timeout: 15000 });
  await p.waitForFunction(() => location.hash === "#/communities/posts", null, { timeout: 8000 });
  /* «لك» is server-ranked (unchanged by this release), so where a brand-new post lands in it depends on ranking; «الأحدث» is by time */
  await p.evaluate(() => { feedMode = "latest"; feedLimit = 10; rerender(); }); // eslint-disable-line no-undef
  await p.waitForFunction(() => [...document.querySelectorAll("#view .wrap > .post-card")].some((c) => c.textContent.includes("منشور بدأته من الرئيسية")), null, { timeout: 10000 }).catch(async (e) => { throw new Error(e.message + " | " + JSON.stringify(await p.evaluate(() => [location.hash, feedMode, [...document.querySelectorAll("#view .wrap > .post-card")].map((c) => c.textContent.replace(/\s+/g, " ").slice(0, 80))]))); }); // eslint-disable-line no-undef
  assert.deepEqual(errs, []); await c.close();
});

test("communities: two sections, deep links, last section remembered, old feed links redirect, tab root without a back button", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_secs", "عضو الأقسام"); await dismissTour(p);
  await go(p, "#/communities/groups"); await p.waitForSelector("#view .cm-seg a[aria-current=page][data-sec=groups]"); await p.waitForSelector("#view #d-q", { timeout: 15000 });
  assert.equal(await p.evaluate(() => document.body.classList.contains("on-feed")), false);
  assert.equal(await p.$eval("#tbBack", (b) => b.hidden), true, "a section is the tab root");
  /* the directory re-renders itself (search): the section bar stays */
  await p.fill("#d-q", "pi"); await p.waitForTimeout(900); assert.ok(await p.$("#view .cm-seg"), "bar kept after the directory re-render");
  /* switch with the bar; bare #/communities reopens the last one */
  await p.click('.cm-seg a[data-sec="posts"]'); await p.waitForFunction(() => location.hash === "#/communities/posts"); await p.waitForSelector("#view .wrap.cm-posts #hcomp");
  await go(p, "#/home"); await go(p, "#/communities"); await p.waitForSelector("#view .wrap.cm-posts #hcomp");
  await p.click('.cm-seg a[data-sec="groups"]'); await p.waitForSelector("#view #d-q", { timeout: 15000 });
  await go(p, "#/home"); await go(p, "#/communities"); await p.waitForSelector("#view .cm-seg a[aria-current=page][data-sec=groups]");
  /* the bottom tab lights «المجتمعات» in both sections */
  assert.equal(await p.$eval('.bottomnav a[data-r="communities"]', (a) => a.classList.contains("active")), true);
  /* old feed links */
  for (const [h, mode] of [["#/feed", "for"], ["#/home/following", "following"], ["#/home?feed=latest", "latest"]]) {
    await go(p, h); await p.waitForFunction(() => location.hash === "#/communities/posts", null, { timeout: 8000 });
    await p.waitForSelector("#view .wrap.cm-posts .tabs"); assert.equal(await p.evaluate(() => feedMode), mode, h); // eslint-disable-line no-undef
  }
  await p.evaluate(() => { feedMode = "for"; }); // eslint-disable-line no-undef
  assert.deepEqual(errs, []); await c.close();
});

test("communities sections at 1440 and in English; home has no horizontal scroll at 320", async () => {
  const c = await S.browser.newContext({ ...DESKTOP }); const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "h3_wide", "عضو واسع"); await dismissTour(p);
  await p.evaluate(async () => { await MPChunks.load("i18n"); MPI18n.setLang("en"); }); await p.waitForFunction(() => document.documentElement.dir === "ltr"); // eslint-disable-line no-undef
  await feedReady(p);
  assert.deepEqual(await p.$$eval(".cm-seg .cm-sg span", (x) => x.map((s) => s.textContent.trim())), ["Posts", "Communities"]);
  await homeReady(p);
  const arabic = () => p.evaluate(() => { const re = /[\u0600-\u06FF]/; const out = []; const w = document.createTreeWalker(document.querySelector("#view .hub"), NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode());) { const el = t.parentElement; if (!t.textContent.trim() || el.closest("[data-noi18n],[aria-hidden=true],[hidden]")) continue; if (re.test(t.textContent)) out.push(t.textContent.trim().slice(0, 40)); } return out; });
  await p.waitForFunction(() => { const w = document.createTreeWalker(document.querySelector("#view .hub"), NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode());) { const el = t.parentElement; if (t.textContent.trim() && !el.closest("[data-noi18n],[aria-hidden=true],[hidden]") && /[\u0600-\u06FF]/.test(t.textContent)) return false; } return true; }, null, { timeout: 5000 }).catch(() => { });
  assert.deepEqual(await arabic(), [], "no Arabic left on the English Home");
  await c.close();
  const c2 = await S.browser.newContext({ ...MOBILE, viewport: { width: 320, height: 700 } }); const p2 = await c2.newPage(); p2.on("pageerror", (e) => errs.push(e.message));
  await onboard(p2, S.base, "h3_narrow", "عضو ضيق"); await dismissTour(p2); await homeReady(p2);
  assert.equal(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "320 home");
  await feedReady(p2); assert.equal(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "320 posts");
  assert.deepEqual(errs, []); await c2.close();
});
