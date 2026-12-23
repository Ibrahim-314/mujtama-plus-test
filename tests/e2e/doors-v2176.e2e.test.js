/* global MPDoors, MPRoutes, MPChunks */
/* v2.176 «استكشف — أبواب الاكتشاف» (doors-ui.js + doors.css, the lazy sub-chunk «doors» of «explore») in a real browser on the
 * demo seed: the five doors render right under «يحدث الآن» with real hints only; a door opens its hub (#/explore/door/<theme>)
 * whose cards link to the pages' EXISTING routes; «المزيد» is slimmer and its «انتقل إلى استكشف» row opens the doors; old routes
 * (#/courses) still work; the Explore search bar finds a moved page by name; dark + English; no prices of any kind. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });
const PRICE = /\d\s*(Pi\b|π|ر\.?\s?س|ريال|SAR|\$)|(\bPi|π|\$)\s*\d|سعر|price/i;
const noPrice = (t) => assert.doesNotMatch(String(t).replace(/Pi2?\s?Day/gi, ""), PRICE, "no prices of any kind");
const MOVED = ["jobs", "courses", "mentors", "knowledge", "talent", "study", "exams", "events", "rooms", "giving", "ambassadors", "leaderboard", "nearby", "cities", "places", "hijri", "city", "shorts", "clips/challenges", "trends", "digest", "creator-program", "fund", "aihub", "market", "digital", "biz",
  "verify-cert", "transparency", "finance-report", "developers"]; // v2.178: the «أدوات وشفافية» door

async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(800); }
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-doors", { timeout: 30000 });
  await p.evaluate(() => document.querySelector("#xb-doors").scrollIntoView({ block: "start" })); // v2.183: the directory's tabs + pane fill as it nears the screen
  await p.waitForSelector("#xb-doors .dr", { timeout: 30000 });
  return { c, p, errors };
}

test("v2.178: the doors are the first section under the hero — one segmented directory (الكل = six door rows, a door = its pages as an icon grid), real hints only, no prices", async () => {
  const { c, p, errors } = await open("xd_feed");
  const r = await p.evaluate(() => {
    const o = [...document.querySelector(".xb.xv").children].map((e) => e.id || e.className.split(" ")[0]);
    return { doors: [...document.querySelectorAll("#xb-doors .dr")].map((a) => [a.dataset.door, a.getAttribute("href"), a.querySelectorAll(".di").length]), tabs: [...document.querySelectorAll('#xb-doors [role=tab]')].map((b) => [b.dataset.xt, b.getAttribute("aria-selected")]),
      inPulse: !!document.querySelector("#xb-pulse #xb-doors"), order: o, hints: MPDoors.state().hints,
      pills: [...document.querySelectorAll("#xb-doors .dh")].map((x) => x.textContent.trim()), text: document.querySelector("#xb-doors").textContent };
  });
  assert.deepEqual(r.doors.map((d) => d[0]), ["learn", "connect", "places", "create", "market", "tools"]);
  for (const [id, href, n] of r.doors) { assert.equal(href, "#/explore/door/" + id); assert.equal(n, 1, id + " icon tile"); }
  assert.deepEqual(r.tabs, [["all", "true"], ["learn", "false"], ["connect", "false"], ["places", "false"], ["create", "false"], ["market", "false"], ["tools", "false"]]);
  assert.ok(!r.inPulse, "no longer inside «نبض الآن»");
  assert.deepEqual(r.order.slice(0, 5), ["xb-hdr", "xb-sh", "xb-cover", "xb-apps", "xb-pulse"], "v2.180: hero + search, «غلاف اليوم», the app launcher, then «نبض الآن»: " + r.order.join(","));
  assert.ok(r.order.indexOf("xb-doors") > r.order.indexOf("xb-trust") && r.order.indexOf("xb-doors") < r.order.indexOf("xb-bento"), "v2.180: the full directory stays in the feed, before «ألبوم اليوم»: " + r.order.join(","));
  const apps = await p.$$eval("#xb-apps .xl-app", (a) => a.map((x) => [x.getAttribute("href"), Math.round(x.getBoundingClientRect().height) >= 44]));
  assert.deepEqual(apps.map((a) => a[0]), ["#/explore/door/learn", "#/explore/door/connect", "#/explore/door/places", "#/explore/door/create", "#/explore/door/market", "#/explore/door/tools", "#/explore/safety", "#/explore/galaxy"], "v2.180: 4×2 launcher — six doors + safety + galaxy");
  assert.ok(apps.every((a) => a[1]), "launcher tiles are ≥ 44px");
  assert.equal(await p.getAttribute("#xb-apps .xl-all", "href"), "#/explore/doors");
  // a door's tab: its pages as an icon grid (keyboard: arrows move between tabs), and the link to its hub
  await p.click('#xb-doors [data-xt="tools"]');
  assert.deepEqual(await p.$$eval("#xb-doors .xn-app", (a) => a.map((x) => x.getAttribute("href"))), ["#/verify-cert", "#/transparency", "#/finance-report", "#/developers"]);
  assert.equal(await p.getAttribute("#xb-doors .xn-open", "href"), "#/explore/door/tools");
  await p.focus('#xb-doors [data-xt="tools"]'); await p.keyboard.press("Home");
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.xt + "|" + document.querySelector('#xb-doors [data-xt="all"]').getAttribute("aria-selected")), "all|true");
  assert.equal(typeof r.hints, "object");
  // every pill shown is backed by a real count from the API (no invented numbers)
  if (r.hints.rooms) assert.ok(r.pills.some((t) => /غرف|غرفة/.test(t)), "the connect door speaks for the live rooms");
  if (!Object.keys(r.hints).length) assert.equal(r.pills.length, 0, "no data → no hints");
  noPrice(r.text);
  assert.deepEqual(errors, []); await c.close();
});

test("a door opens its hub: breadcrumb, big page cards that link to the existing routes, the other doors; back returns", async () => {
  const { c, p, errors } = await open("xd_hub");
  await p.click('#xb-doors .dr[data-door="learn"]');
  await p.waitForFunction(() => location.hash === "#/explore/door/learn" && document.querySelector(".xd .pc"));
  const r = await p.evaluate(() => ({ crumb: [...document.querySelectorAll(".xd .crumb a, .xd .crumb b")].map((x) => x.textContent.trim()), h1: document.querySelector(".xd .xd-hero h2").textContent.trim(),
    cards: [...document.querySelectorAll(".xd .pc")].map((a) => a.getAttribute("href")), big: document.querySelectorAll(".xd .pc.big").length, others: [...document.querySelectorAll(".xd a.od")].map((a) => a.getAttribute("href")), cur: document.querySelector(".xd .od.on[aria-current=page]")?.textContent.trim(),
    routes: Object.keys(MPRoutes.table("", "")), text: document.querySelector(".xd").textContent }));
  assert.deepEqual(r.crumb, ["استكشف", "أبواب الاكتشاف", "تعلّم واشتغل"]); assert.equal(r.h1, "تعلّم واشتغل");
  assert.deepEqual(r.cards, ["#/jobs", "#/courses", "#/mentors", "#/knowledge", "#/talent", "#/study", "#/exams"]); assert.equal(r.big, 1);
  assert.deepEqual(r.others, ["#/explore/door/connect", "#/explore/door/places", "#/explore/door/create", "#/explore/door/market", "#/explore/door/tools"]); assert.equal(r.cur, "تعلّم واشتغل");
  noPrice(r.text);
  // every page in every door is a registered route
  const all = await p.evaluate(async () => { for (const n of Object.keys(window.__CHUNKS || {})) { try { await MPChunks.load(n); } catch { /* optional */ } } return { pages: MPDoors.pages(), keys: Object.keys(MPRoutes.table("", "")) }; });
  assert.deepEqual([...all.pages].sort(), [...MOVED].sort());
  for (const pg of all.pages) assert.ok(all.keys.includes(pg.split("/")[0]), "#/" + pg + " is a registered route");
  // a hub card opens the page itself
  await p.click('.xd .pc[href="#/courses"]'); await p.waitForFunction(() => location.hash === "#/courses");
  await p.waitForFunction(() => !document.querySelector(".xd") && document.getElementById("view").children.length > 0);
  await p.goBack(); await p.waitForFunction(() => location.hash === "#/explore/door/learn" && document.querySelector(".xd .pc"));
  await p.click("#tbBack"); await p.waitForFunction(() => /^#\/explore/.test(location.hash) && !document.querySelector(".xd"));
  // another door, deep-linked on a cold load (the discovery chunk's plain «explore» route hands it to the hub)
  await p.goto(S.base + "/?nosw#/explore/door/market"); await p.waitForFunction(() => document.querySelector(".xd .xd-hero h2")?.textContent.trim() === "سوق");
  assert.deepEqual(await p.$$eval(".xd .pc", (a) => a.map((x) => x.getAttribute("href"))), ["#/market", "#/digital", "#/biz"]);
  assert.deepEqual(errors, []); await c.close();
});

test("«المزيد» is slimmer: no discovery pages, no «استكشف» shortcut; «انتقل إلى استكشف» opens the doors; menu search still finds a moved page", async () => {
  const { c, p, errors } = await open("xd_menu");
  await p.evaluate(() => { location.hash = "#/menu"; }); await p.waitForSelector("#mn-hub[data-full]");
  await p.evaluate(() => document.querySelectorAll("details.mn-cat").forEach((d) => { d.open = true; }));
  const r = await p.evaluate(() => ({ hrefs: [...document.querySelectorAll("#mn-hub .mn-short a, #mn-hub .mn-cats a")].map((a) => a.getAttribute("href")), cats: [...document.querySelectorAll("details.mn-cat")].map((d) => d.dataset.cat),
    gox: document.querySelector("#mn-gox")?.textContent.replace(/\s+/g, " ").trim(), goxHref: document.querySelector("#mn-gox")?.getAttribute("href"), text: document.querySelector("#mn-hub").textContent,
    work: document.querySelector('details.mn-cat[data-cat="work"] summary b')?.textContent.trim() }));
  for (const m of [...MOVED, "explore", "search"]) assert.ok(!r.hrefs.includes("#/" + m), "#/" + m + " left the menu");
  assert.ok(!r.cats.includes("discover"), "no discovery section");
  assert.match(r.gox, /انتقل إلى استكشف/); assert.match(r.gox, /صارت في أبوابه/); assert.equal(r.goxHref, "#/explore/doors");
  assert.equal(r.work, "عملي وشهاداتي"); assert.ok(r.hrefs.includes("#/cv") && r.hrefs.includes("#/certificates"));
  noPrice(r.text);
  // the menu search still finds a moved page
  await p.fill("#mn-q", "الدورات"); await p.waitForFunction(() => document.querySelector("#mn-find a.li")?.getAttribute("href") === "#/courses");
  await p.fill("#mn-q", "");
  await p.click("#mn-gox"); await p.waitForFunction(() => location.hash === "#/explore" && document.querySelector("#xb-doors .dr"), null, { timeout: 30000 });
  await p.waitForFunction(() => { const r = document.querySelector("#xb-doors").getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
  assert.deepEqual(errors, []); await c.close();
});

test("old routes and deep links still work (#/courses, #/shorts, #/events); the Explore search bar finds a moved page", async () => {
  const { c, p, errors } = await open("xd_routes");
  assert.equal(await p.getAttribute("#xb-q", "placeholder"), "ابحث في استكشف وكل صفحاته…");
  await p.fill("#xb-q", "الدورات");
  await p.waitForFunction(() => [...document.querySelectorAll("#xb-sg .xb-pg")].some((a) => a.getAttribute("href") === "#/courses"));
  await p.click('#xb-sg .xb-pg[href="#/courses"]'); await p.waitForFunction(() => location.hash === "#/courses");
  for (const h of ["#/courses", "#/shorts", "#/events", "#/market", "#/hijri"]) {
    await p.evaluate((h) => { location.hash = h; }, h); await p.waitForFunction((h) => location.hash === h, h);
    await p.waitForFunction(() => document.getElementById("view").textContent.trim().length > 0 && !document.querySelector(".xd"), null, { timeout: 20000 });
  }
  assert.deepEqual(errors, []); await c.close();
});

test("dark mode + English: doors and a hub render LTR with the English names; text stays AA on the door tiles", async () => {
  const { c, p, errors } = await open("xd_en", { dark: true, en: true });
  const r = await p.evaluate(() => ({ h: document.querySelector("#xd-h").textContent.trim(), first: document.querySelector('#xb-doors .dr[data-door="learn"] .tx b').textContent.trim() }));
  assert.equal(r.h, "Discovery doors"); assert.equal(r.first, "Learn & work");
  const ratio = await p.evaluate(() => {
    const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number), L = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const out = []; for (const a of document.querySelectorAll("#xb-doors .dr")) for (const tx of a.querySelectorAll(".tx b, .tx small")) { const cs = getComputedStyle(a), t = rgb(getComputedStyle(tx).color), bg = rgb(getComputedStyle(a).getPropertyValue("--dc2") ? (() => { const d = document.createElement("i"); d.style.color = getComputedStyle(a).getPropertyValue("--dc2"); a.append(d); const v = getComputedStyle(d).color; d.remove(); return v; })() : cs.backgroundColor);
      const l1 = L(t), l2 = L(bg); out.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)); }
    return Math.min(...out);
  });
  assert.ok(ratio >= 4.5, "AA on the door tile: " + ratio.toFixed(2));
  await p.evaluate(() => { location.hash = "#/explore/door/connect"; }); await p.waitForFunction(() => document.querySelector(".xd .xd-hero h2"));
  assert.equal(await p.textContent(".xd .xd-hero h2"), "Connect & join");
  const cards = await p.$$eval(".xd .pc b", (b) => b.map((x) => x.textContent.trim()));
  assert.ok(cards.includes("Events") || cards.some((x) => /event/i.test(x)), cards.join(" | "));
  noPrice(await p.textContent(".xd"));
  assert.deepEqual(errors, []); await c.close();
});
