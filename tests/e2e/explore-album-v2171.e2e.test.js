/* global MPExplore */
/* v2.177 «استكشف بهوية التطبيق»: the feed now wears the app's identity — the page head + pill search under the standard top bar,
 * the doors right under the search, the system font (no album fonts on the feed), a section head over a flat cover card. The
 * behaviour checked here (order, cover rotation, search, follow/join, reduced motion, LTR, offline, axe) is unchanged. */
/* v2.171 «استكشف — ألبوم مشرق» (explore-ui.js + explore.css, lazy sub-chunk of discovery) in a real browser on the demo seed
 * (the album photos are attached to demo content only because SEED_DEMO is on): mockup-B order (search · «غلاف اليوم» ·
 * «حلقات المواضيع» · «ألبوم اليوم» bento · end note), no duplicate tabs or shortcut chips (communities, video, السوق, غرف صوتية,
 * فاتك اليوم), the cover auto-advances / swipes / pauses, the header turns solid on scroll, search suggestions + recent searches,
 * the album fonts load only here, follow + join in one tap, the guide card, reduced motion (still, everything works),
 * English LTR (mirrored, translated), the offline fallback and axe at 390 light / dark.
 * Replaces explore-live-v2170.e2e (same coverage intent: search, rotation, motion, LTR, offline, axe). */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });

const axe = async (p) => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async () => (await window.axe.run(document.getElementById("view"), { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")));
};
/** v2.183: the sections below the first screens fill as they near the viewport — scroll through the feed like a reader, then back up */
async function readAll(p) {
  for (let y = 0; y < 14000; y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(80); }
  await p.waitForFunction(() => !document.querySelector(".xb [data-xlz][aria-busy]"), null, { timeout: 20000 }); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150);
}
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced ? "reduce" : "no-preference", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "مستكشفة");
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xb .xb-cover .cin.on", { timeout: 20000 });
  return { c, p, errors };
}

test("390 light: mockup-B order, no duplicate tabs or chips, images and album fonts, no overflow, axe", async () => {
  const { c, p, errors } = await open("xb_light"); await readAll(p);
  const r = await p.evaluate(() => {
    const root = document.querySelector(".xb"), kids = [...root.children].map((e) => e.id || e.className.split(" ")[0]);
    return { kids, stories: document.querySelectorAll(".xb-cover .cin").length, segs: document.querySelectorAll(".xb-cover .seg").length, dots: document.querySelectorAll(".xb-cover .pager i").length,
      issue: document.querySelector(".xv-iss").textContent, mark: document.querySelector(".cin.on .ctitle mark")?.textContent || "", rings: document.querySelectorAll(".xb-rings .ring").length,
      newSticker: document.querySelectorAll(".xb-rings .new").length, bento: [...document.querySelectorAll("#xb-bento > .b")].map((b) => b.classList[1]),
      tabs: document.querySelectorAll(".xb [role=tab]:not(.xn-tab), .xl-tabs").length, /* v2.178: the doors directory's own segmented tabs are not feed tabs */ chips: document.querySelectorAll('.xb a[href="#/market"], .xb a[href="#/rooms"], .xb a[href="#/digest"], .xb a[href="#/shorts"], .xb a[href="#/communities"]:not(.guide)').length - document.querySelectorAll('#xb-pulse a[href="#/rooms"]').length - document.querySelectorAll('.xn-stats a[href="#/rooms"]').length /* v2.178: the hero's «مباشر الآن» counter */ /* v2.175: «كل الغرف» is the «يحدث الآن» section link, not a shortcut chip */,
      overflow: document.documentElement.scrollWidth > innerWidth, topbar: getComputedStyle(document.querySelector(".topbar")).display,
      sticky: getComputedStyle(document.querySelector(".xb-hdr")).position, end: document.querySelector(".xb-end .stk")?.textContent.trim() };
  });
  assert.deepEqual(r.kids.slice(0, 5), ["xb-hdr", "xb-sh", "xb-cover", "xb-apps", "xb-pulse"], "v2.180: hero + search, «غلاف اليوم» right under it, the app launcher, then «نبض الآن»");
  assert.equal(r.kids.indexOf("xb-end") - r.kids.indexOf("xb-bento"), 1, "v2.180: «ألبوم اليوم» is last, just before the end note");
  assert.ok(r.stories >= 3 && r.stories <= 5, "3–5 cover stories"); assert.equal(r.segs, r.stories); assert.equal(r.dots, r.stories);
  assert.match(r.issue, /^العدد [٠-٩]+$/, "issue number chip"); assert.ok(r.mark.length > 0, "last word of the headline highlighted");
  assert.ok(r.rings >= 6, "topic rings"); assert.ok(r.newSticker >= 1, "«جديد» on a topic with fresh posts");
  assert.deepEqual(r.bento, ["lead", "spot", "guide", "mini", "comm", "tall", "tall", "post"], "the B bento, in order");
  assert.equal(r.tabs, 0, "no tabs"); assert.equal(r.chips, 0, "no shortcut chips to السوق / غرف صوتية / فاتك اليوم / video / communities");
  assert.equal(r.overflow, false); assert.notEqual(r.topbar, "none", "the standard top bar, like every tab (v2.177)"); assert.ok(["static", "relative"].includes(r.sticky), "the page head (v2.178: the hero) scrolls with the page");
  assert.equal(r.end, "خلّصت ألبوم اليوم!");
  // pictures: the first cover eagerly, the rest lazily; v2.177: the feed is in the system font — no album font is loaded
  const img = await p.evaluate(() => ({ first: document.querySelector(".xb-cover .slide img").getAttribute("fetchpriority"), lazy: [...document.querySelectorAll(".xb-cover .slide img")].slice(1).every((i) => i.loading === "lazy"), webp: [...document.querySelectorAll(".xb img")].filter((i) => /assets\/explore\/img/.test(i.src)).every((i) => /\.webp$/.test(i.src)) }));
  assert.deepEqual(img, { first: "high", lazy: true, webp: true });
  await p.evaluate(() => document.fonts.ready);
  assert.deepEqual(await p.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded" && /^XB /.test(f.family)).map((f) => f.family).sort()), []);
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("the album fonts and photos are not fetched outside Explore", async () => {
  const c = await S.browser.newContext({ ...MOBILE }); const p = await c.newPage(); const got = [];
  p.on("request", (r) => { if (/\/assets\/explore\//.test(r.url())) got.push(r.url()); });
  S.app.ctx.rl?.w?.clear?.(); await onboard(p, S.base, "xb_home", "زائرة");
  await p.evaluate(() => { location.hash = "#/communities"; }); await p.waitForTimeout(1200);
  assert.deepEqual(got.filter((u) => /fonts/.test(u)), [], "no album font off Explore");
  await c.close();
});

test("cover: auto-advances, swipes, pauses on tap and offscreen; the header is marked solid once scrolled past", async () => {
  const { c, p, errors } = await open("xb_cover");
  // v2.175: «نبض الآن» sits above the cover, so it starts below the fold (and paused offscreen): bring it into view
  await p.evaluate(() => document.querySelector("#xb-cover").scrollIntoView({ block: "center" })); await p.waitForTimeout(400);
  const i0 = await p.evaluate(() => MPExplore.state().cover);
  await p.waitForFunction((i) => MPExplore.state().cover !== i, i0, { timeout: 9000 });
  // swipe towards the reading direction (RTL: drag right) = next
  const before = await p.evaluate(() => MPExplore.state().cover);
  const box = await p.$eval(".xb-cover .photo", (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y + 70, w: r.width }; }); // v2.178: the story sits over the lower part of the banner photo
  await p.mouse.move(box.x + 80, box.y); await p.mouse.down(); await p.mouse.move(box.x + 300, box.y + 4, { steps: 6 }); await p.mouse.up();
  await p.waitForFunction((b) => MPExplore.state().cover === (b + 1) % MPExplore.state().stories, before);
  assert.equal(await p.$$eval(".xb-cover .cin.on", (x) => x.length), 1);
  // a plain tap pauses
  await p.mouse.click(box.x + 200, box.y); await p.waitForFunction(() => MPExplore.state().paused === true);
  const held = await p.evaluate(() => MPExplore.state().cover); await p.waitForTimeout(6800);
  assert.equal(await p.evaluate(() => MPExplore.state().cover), held, "paused holds the story");
  assert.ok(await p.$eval("#xb-cover", (e) => e.classList.contains("paused")));
  // header solid past the cover; offscreen cover pauses
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400);
  assert.equal(await p.$eval("#xb-hdr", (e) => e.classList.contains("solid")), false);
  await p.evaluate(() => scrollTo(0, 2400)); await p.waitForTimeout(400);
  assert.equal(await p.$eval("#xb-hdr", (e) => e.classList.contains("solid")), true);
  // «اقرأ» opens the story
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  const href = await p.$eval(".xb-cover .cin.on .readbtn", (a) => a.getAttribute("href")); assert.match(href, /^#\/post\//);
  assert.deepEqual(errors, []); await c.close();
});

test("search: suggestions, Enter searches, recent searches saved on this device", async () => {
  const { c, p, errors } = await open("xb_search");
  await p.click("#xb-q"); await p.fill("#xb-q", "ذكاء"); await p.waitForSelector("#xb-sg:not([hidden]) [role=option]", { timeout: 8000 });
  assert.equal(await p.getAttribute("#xb-q", "aria-expanded"), "true");
  await p.keyboard.press("ArrowDown"); assert.ok(await p.getAttribute("#xb-q", "aria-activedescendant"));
  await p.fill("#xb-q", "ريادة الأعمال"); await p.waitForTimeout(300); await p.keyboard.press("Escape"); await p.keyboard.press("Enter");
  await p.waitForFunction(() => location.hash.startsWith("#/search/"));
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem("mp.xrecent"))).then((x) => x.slice(0, 1)), ["ريادة الأعمال"]);
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xb #xb-q");
  await p.click("#xb-q"); await p.waitForSelector("#xb-sg:not([hidden]) .xb-sg-h");
  assert.match(await p.textContent("#xb-sg"), /ريادة الأعمال/);
  assert.deepEqual(errors, []); await c.close();
});

test("album: follow the pioneer and join the suggested community in one tap; rings and the guide link", async () => {
  const { c, p, errors } = await open("xb_album");
  await readAll(p); await p.evaluate(() => document.querySelector("#xb-bento").scrollIntoView());
  const fb = await p.$("[data-xfollow]"); assert.ok(fb, "«تابِع» on «رائد مميز»");
  await fb.click(); await p.waitForFunction(() => document.querySelector("[data-xfollow]").getAttribute("aria-pressed") === "true");
  const uid = await p.getAttribute("[data-xfollow]", "data-xfollow"); assert.ok(await p.evaluate((u) => !!S.follows(DB.me, u), uid));
  await p.click("[data-xjoin]"); await p.waitForFunction(() => document.querySelector("[data-xjoin]").classList.contains("on"));
  assert.match(await p.textContent("[data-xjoin]"), /عضو|بانتظار/);
  const g = await p.$eval(".xb .guide", (a) => ({ href: a.getAttribute("href"), ring: a.querySelector(".prog span").textContent, h: a.querySelector("h4").textContent }));
  assert.match(g.href, /^#\//); assert.match(g.ring, /^[٠-٩]+\/[٠-٩]+$/); assert.ok(g.h.length > 3);
  const ring = await p.$eval(".xb-rings .ring", (a) => a.getAttribute("href")); assert.match(ring, /^#\/(topic|tag)\//);
  assert.deepEqual(errors, []); await c.close();
});

test("reduced motion: a still page where everything still works", async () => {
  const { c, p, errors } = await open("xb_rm", { reduced: true });
  assert.ok(await p.$eval(".xb", (e) => e.classList.contains("still")));
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && document.querySelector(".xb")?.contains(a.effect?.target)).length), 0, "nothing moves");
  const i0 = await p.evaluate(() => MPExplore.state().cover); await p.waitForTimeout(6500);
  assert.equal(await p.evaluate(() => MPExplore.state().cover), i0, "no auto-advance");
  await p.evaluate(() => MPExplore.go(1)); assert.equal(await p.evaluate(() => MPExplore.state().cover), 1, "stories still change by hand");
  assert.deepEqual(errors, []); await c.close();
});

test("390 dark + English LTR: translated, mirrored, axe", async () => {
  const { c, p, errors } = await open("xb_en", { dark: true, reduced: true });
  let v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1000);
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300); await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xb .xb-cover .cin.on"); await p.waitForTimeout(800);
  assert.equal(await p.getAttribute("#xb-q", "placeholder"), "Search Explore and all its pages…"); // v2.176: the Explore search bar also finds the pages behind the doors
  assert.match(await p.textContent(".xv-csh h2"), /Today's cover/);
  assert.match(await p.textContent(".xv-iss"), /Issue/);
  assert.match(await p.textContent(".xb-end .stk"), /finished today's album/);
  const pos = await p.evaluate(() => { const st = document.querySelector(".xv-csh h2").getBoundingClientRect(), me = document.querySelector(".xv-iss").getBoundingClientRect(); return { st: st.left < innerWidth / 2, me: me.left > innerWidth / 2 }; });
  assert.deepEqual(pos, { st: true, me: true }, "start/end mirrored in LTR");
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("offline: the device-only explore screen still opens", async () => {
  const { c, p, errors } = await open("xb_off");
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(200);
  await p.evaluate(() => { Remote.on = false; location.hash = "#/explore"; });
  await p.waitForSelector("#sq"); assert.equal(await p.$(".xb"), null);
  await p.evaluate(() => { Remote.on = true; });
  assert.deepEqual(errors, []); await c.close();
});
