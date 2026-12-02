/* v2.170 «استكشف — المجلة الحية»: the live explore page (explore-ui.js + explore.css, a lazy sub-chunk of discovery) in a real
 * browser on the discovery world (tests/e2e/discovery-seed.js): magazine order, the sticky top (inline search with instant
 * suggestions and recent searches, location, tabs), the «الآن في …» ticker, the rotating hero (bars, pause, swipe), «يصعد الآن»
 * with sparklines, live pulse (counters tick, rows slide, «جديد»), topic follow and community join in one tap, endless «لك»,
 * reduced motion (static, everything works), English LTR, the offline fallback, and axe at 390 light / dark.
 * EXPLORE_SHOTS=dir → screenshots. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
const { seedDiscovery } = require("./discovery-seed");
const { id } = require("../../server/lib/core");
const SHOTS = process.env.EXPLORE_SHOTS;
let S;
test.before(async () => { S = await startStack(); });
test.after(async () => { await S.close(); });

const axe = async (p) => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async () => (await window.axe.run(document.getElementById("view"), { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")));
};
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced ? "reduce" : "no-preference", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.(); // many sign-ups from one address in this file
  await onboard(p, S.base, name, "مستكشفة");
  await seedDiscovery(S.app.ctx, p); await p.evaluate(() => refresh());
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xl #xl-body .x-hero, .xl #xl-body .xl-empty", { timeout: 15000 });
  return { c, p, errors };
}
async function burst(tag, n) { // n fresh posts on a new tag, then a new snapshot (as the 5-minute job would)
  const { db } = S.app.ctx, us = await db.all("SELECT id FROM users WHERE handle IN ('khaled_dev','reem_ai','yousef_pi','lyan_design')");
  for (let i = 0; i < n; i++) { const pid = id("p"), t = new Date(Date.now() - i * 20e3).toISOString();
    await db.run("INSERT INTO posts(id,author,type,text,lang,visibility,status,created_at) VALUES($1,$2,'post',$3,'ar','public','published',$4)", [pid, us[i % us.length].id, `خبر عاجل رقم ${i} #${tag}`, t]);
    await db.run("INSERT INTO post_hashtags(post_id,tag,created_at) VALUES($1,$2,$3)", [pid, tag, t]); }
  await S.app.ctx.services.trends.compute(); S.app.ctx.cache.del("xpulse:"); S.app.ctx.cache.del("trends2:");
}

test("390 light: magazine order, sticky top, ticker, shortcuts, rising with sparklines, no overflow, axe", async () => {
  const { c, p, errors } = await open("xl_light");
  assert.ok(await p.evaluate(() => Object.keys(window.__CHUNKS || {}).includes("explore") && !!window.MPExplore), "explore is its own lazy chunk");
  const r = await p.evaluate(() => ({
    order: [...document.querySelectorAll("#xl-body > section, #xl-body > div")].map((e) => e.id || e.className),
    tabs: [...document.querySelectorAll(".xl-tabs [role=tab]")].map((t) => [t.dataset.tab, t.getAttribute("aria-selected")]),
    chips: [...document.querySelectorAll(".explore-shortcuts a")].map((a) => a.getAttribute("href")),
    ticker: document.querySelectorAll("#xl-tick .xl-ti").length, onTick: document.querySelectorAll("#xl-tick .xl-ti.on").length,
    sticky: getComputedStyle(document.querySelector(".xl-top")).position, search: !!document.querySelector(".x-search input#xl-q[role=combobox]"),
    rising: document.querySelectorAll("#xl-rk .xl-ri[data-tag]").length, sparks: document.querySelectorAll("#xl-rk svg.xl-spk polyline").length,
    hero: !!document.querySelector(".x-hero a.x-go[href^='#/tag/']"), summary: document.querySelectorAll(".x-hero .d-points li").length,
    overflowX: document.documentElement.scrollWidth > innerWidth
  }));
  assert.deepEqual(r.order.filter((x) => ["xl-hero", "xl-rise", "xl-arts", "xl-comms", "xl-fy"].includes(x)), ["xl-hero", "xl-rise", "xl-arts", "xl-comms", "xl-fy"].filter((x) => r.order.includes(x)), JSON.stringify(r.order));
  assert.ok(r.order.includes("xl-hero") && r.order.includes("xl-rise") && r.order.includes("xl-fy"), JSON.stringify(r.order));
  assert.deepEqual(r.tabs, [["mag", "true"], ["trend", "false"], ["video", "false"], ["topics", "false"], ["comms", "false"]]);
  assert.deepEqual(r.chips, ["#/shorts", "#/rooms", "#/digest", "#/market"], "every shortcut kept");
  assert.ok(r.ticker >= 1 && r.onTick === 1, "ticker shows one item at a time");
  assert.equal(r.sticky, "sticky"); assert.ok(r.search, "a real inline search field");
  assert.ok(r.rising >= 1 && r.sparks >= 1, "rising rows with sparklines");
  assert.ok(r.hero && r.summary >= 1, "hero with the AI summary");
  assert.ok(!r.overflowX, "no horizontal scroll");
  // only transform / opacity are animated by this page
  const props = await p.evaluate(() => [...new Set(document.getAnimations().filter((a) => a.effect?.target?.closest?.(".xl") && !a.effect.target.closest(".post-card")).flatMap((a) => (a.effect?.getKeyframes?.() || []).flatMap((k) => Object.keys(k).filter((x) => !["offset", "easing", "composite", "computedOffset"].includes(x)))))]);
  assert.deepEqual(props.filter((x) => !["transform", "opacity"].includes(x)), [], "animates " + props.join());
  await p.waitForTimeout(1200);
  if (SHOTS) await p.screenshot({ path: SHOTS + "/explore-live-390-light.png" });
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("hero: rotates by itself every 6 s, bars jump, pause holds it, offscreen pauses it", async () => {
  const { c, p, errors } = await open("xl_hero");
  const n = await p.$$eval(".xl-bar", (b) => b.length);
  if (n < 2) { await c.close(); return; } // the seed always has ≥ 2 trends; guard for a slow snapshot
  const tag = () => p.$eval("#xl-hero .xl-hs", (e) => e.dataset.tag);
  const t0 = await tag();
  await p.waitForFunction((t) => document.querySelector("#xl-hero .xl-hs")?.dataset.tag !== t, t0, { timeout: 9000 });
  assert.equal(await p.$eval(".xl-bar[data-go='1']", (b) => b.getAttribute("aria-current")), "true", "advanced to the second trend");
  await p.click(".xl-bar[data-go='0']"); await p.waitForFunction((t) => document.querySelector("#xl-hero .xl-hs")?.dataset.tag === t, t0);
  await p.click("#xl-pp"); assert.equal(await p.getAttribute("#xl-pp", "aria-pressed"), "true");
  const state = () => p.$eval(".xl-bar[aria-current='true'] i", (i) => i.getAnimations()[0]?.playState);
  assert.equal(await state(), "paused", "pause holds the story");
  await p.click("#xl-pp"); assert.equal(await state(), "running");
  // the tap targets stay reachable while it moves (v2.143 regression guard)
  const blocked = await p.evaluate(() => { document.querySelector(".x-hero").scrollIntoView({ block: "center" }); return [...document.querySelectorAll(".x-hero a.x-go, .x-hero .d-cite, .xl-bar, #xl-pp")].filter((el) => { const r = el.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(h && el.contains(h)); }).length; });
  assert.equal(blocked, 0);
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(400);
  assert.equal(await state(), "paused", "offscreen → paused");
  assert.ok(await p.$eval("#xl-hero", (e) => e.classList.contains("paused")), "the drifting background pauses too");
  assert.deepEqual(errors, []); await c.close();
});

test("search: instant suggestions, Enter searches, recent searches saved on this device", async () => {
  const { c, p, errors } = await open("xl_search");
  await p.click("#xl-q"); await p.fill("#xl-q", "ورشة");
  await p.waitForSelector("#xl-sg:not([hidden]) [role=option]");
  assert.equal(await p.getAttribute("#xl-q", "aria-expanded"), "true");
  await p.keyboard.press("Escape"); assert.equal(await p.getAttribute("#xl-q", "aria-expanded"), "false");
  await p.fill("#xl-q", "ورشة"); await p.press("#xl-q", "Enter"); await p.waitForFunction(() => location.hash.startsWith("#/search/"));
  assert.equal(decodeURIComponent(await p.evaluate(() => location.hash.slice(9))), "ورشة");
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem("mp.xrecent"))), ["ورشة"]);
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xl-q");
  await p.click("#xl-q"); await p.waitForSelector("#xl-sg:not([hidden]) a[data-q='ورشة']");
  await p.click("#xl-sg-x"); assert.equal(await p.evaluate(() => localStorage.getItem("mp.xrecent")), "[]");
  // location: the place picker opens from the button and switches scope
  await p.click("#xl-loc"); await p.waitForSelector("#xl-locs:not([hidden]) [data-sc='global']");
  assert.equal(await p.getAttribute("#xl-loc", "aria-expanded"), "true");
  await p.keyboard.press("Escape"); assert.equal(await p.getAttribute("#xl-loc", "aria-expanded"), "false");
  assert.deepEqual(errors, []); await c.close();
});

test("tabs: keyboard, ranked list, clips grid, topic follow and community join in one tap", async () => {
  const { c, p, errors } = await open("xl_tabs");
  await p.click("#xl-t-trend"); await p.waitForSelector("#xl-list .x-tr[data-tag]");
  assert.equal((await p.$$("#xl-list .x-tr")).length, (await p.evaluate(() => MPExplore.state().data.trends.length)), "the full ranked list"); assert.ok(await p.$("#xl-rise #xl-rk"), "+ rising");
  await p.focus("#xl-t-trend"); await p.keyboard.press("ArrowLeft"); // RTL: left = next
  await p.waitForSelector('#xl-t-video[aria-selected="true"]'); assert.equal(await p.evaluate(() => document.activeElement.id), "xl-t-video");
  await p.click("#xl-t-topics"); await p.waitForSelector(".x-topic [data-ft]");
  const slug = await p.$eval(".x-topic [data-ft][aria-pressed='false']", (b) => b.dataset.ft);
  await p.click(`.x-topic [data-ft='${slug}']`); await p.waitForSelector(`.x-topic [data-ft='${slug}'][aria-pressed='true']`);
  assert.ok((await p.evaluate(() => fetch("/api/follows/topics", { headers: { "X-Requested-With": "mujtama" } }).then((r) => r.json()))).topics.includes(slug), "PUT /api/follows/topic/:slug");
  await p.click(`.x-topic [data-ft='${slug}']`); await p.waitForSelector(`.x-topic [data-ft='${slug}'][aria-pressed='false']`);
  assert.ok(await p.$(`.x-topic a.xl-tlk[href='#/topic/${slug}']`), "#/topic/:slug link unchanged");
  await p.click("#xl-t-comms");
  const join = await p.$(".xl-cm .xl-join[aria-pressed='false']");
  if (join) {
    const cid = await join.getAttribute("data-join"); await join.click();
    await p.waitForSelector(`.xl-join[data-join='${cid}'].on, .xl-join[data-join='${cid}'][aria-label*='بانتظار']`);
    assert.match(await p.textContent(`.xl-join[data-join='${cid}']`), /عضو|بانتظار/);
  }
  assert.ok(await p.$(".xl-cm a.xl-cl[href^='#/c/']"), "#/c/:id link unchanged"); assert.ok(await p.$("#xl-comms a[href='#/communities']"));
  assert.deepEqual(errors, []); await c.close();
});

test("live pulse: a new tag pops in as «جديد», rows slide, the hero counters tick", async () => {
  const { c, p, errors } = await open("xl_pulse");
  const heroTag = await p.$eval("#xl-hero .xl-hs", (e) => e.dataset.tag);
  const before = await p.$eval("#xl-hero .xl-n[data-k='posts']", (e) => +e.dataset.n);
  await p.click("#xl-pp").catch(() => { }); // keep the same slide on screen
  await burst("عاجل_الليلة", 14);
  const { db } = S.app.ctx; const u = await db.get("SELECT id FROM users WHERE handle='khaled_dev'");
  for (let i = 0; i < 3; i++) { const pid = id("p"), t = new Date().toISOString(); await db.run("INSERT INTO posts(id,author,type,text,lang,visibility,status,created_at) VALUES($1,$2,'post','إضافة #' || $3,'ar','public','published',$4)", [pid, u.id, heroTag, t]); await db.run("INSERT INTO post_hashtags(post_id,tag,created_at) VALUES($1,$2,$3)", [pid, heroTag, t]); }
  S.app.ctx.cache.del("xpulse:");
  await p.evaluate(() => document.querySelector("#xl-rk")?.scrollIntoView({ block: "center" }));
  await p.evaluate(() => MPExplore.pulse());
  await p.waitForSelector("#xl-rk [data-tag='عاجل_الليلة'], #xl-list [data-tag='عاجل_الليلة']", { timeout: 8000 });
  assert.ok(await p.$("[data-tag='عاجل_الليلة'] .xl-new"), "a new entry is marked «جديد»");
  assert.ok(await p.$eval("#xl-hero .xl-n[data-k='posts']", (e) => +e.dataset.n) > before, "the hero count ticks to the new value");
  assert.deepEqual(errors, []); await c.close();
});

test("«لك»: endless cards from /api/explore/foryou as you scroll", async () => {
  const { c, p, errors } = await open("xl_fy");
  let calls = 0; p.on("request", (r) => { if (r.url().includes("/api/explore/foryou")) calls++; });
  await p.evaluate(() => document.querySelector("#xl-fy").scrollIntoView());
  await p.waitForSelector("#xl-fy-l .post-card", { timeout: 10000 });
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(1200);
  assert.ok(calls >= 1, "paginated endpoint used");
  assert.ok(await p.$("#xl-fy-l .post-card"), "cards painted");
  assert.deepEqual(errors, []); await c.close();
});

test("reduced motion: a static page where everything still works", async () => {
  const { c, p, errors } = await open("xl_rm", { reduced: true });
  assert.equal(await p.$("#xl-pp"), null, "no auto-advance, so no pause button");
  assert.ok(await p.$eval("#xl-hero", (e) => e.classList.contains("rm")));
  assert.equal(await p.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length), 0, "nothing moves");
  assert.ok(await p.$eval("#xl-tick", (e) => e.classList.contains("rm")), "ticker items all shown");
  const n = await p.$$eval(".xl-bar", (b) => b.length);
  if (n > 1) { const t0 = await p.$eval("#xl-hero .xl-hs", (e) => e.dataset.tag); await p.click(".xl-bar[data-go='1']"); await p.waitForFunction((t) => document.querySelector("#xl-hero .xl-hs").dataset.tag !== t, t0); }
  await p.click("#xl-t-trend"); await p.waitForSelector("#xl-list .x-tr");
  assert.deepEqual(errors, []); await c.close();
});

test("390 dark + English LTR: labels translated, direction mirrored, axe", async () => {
  const { c, p, errors } = await open("xl_en", { dark: true, reduced: true });
  if (SHOTS) await p.screenshot({ path: SHOTS + "/explore-live-390-dark.png" });
  let v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200);
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300); await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xl .x-hero"); await p.waitForTimeout(800);
  assert.deepEqual(await p.$$eval(".xl-tabs [role=tab]", (t) => t.map((x) => x.textContent.trim())), ["For you", "Trending", "Video", "Topics", "Communities"]);
  assert.match(await p.textContent("#xl-rise-h"), /Rising Now/);
  assert.match(await p.textContent(".x-hero a.x-go"), /What's going on\?/);
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  if (SHOTS) await p.screenshot({ path: SHOTS + "/explore-live-390-ltr-dark.png" });
  v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("offline: the device-only explore screen still opens", async () => {
  const { c, p, errors } = await open("xl_off");
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(200);
  await p.evaluate(() => { Remote.on = false; location.hash = "#/explore"; });
  await p.waitForSelector("#sq"); assert.equal(await p.$(".xl"), null);
  await p.evaluate(() => { Remote.on = true; });
  assert.deepEqual(errors, []); await c.close();
});
