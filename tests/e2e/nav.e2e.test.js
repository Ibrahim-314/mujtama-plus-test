/* global MPChunks, MPRoutes, MPMenu, MPHubs, MPPrefs, MPDoors, __ls:writable, __maxW:writable */
/* v2.52 navigation e2e against the real server (production build, 390 px Arabic RTL, touch):
 * tab bar (5 destinations, labels, icons, 44 px targets, active + owner state, aria-current, badges, re-tap → top),
 * top app bar (brand + avatar on tab roots; back button + title on deep screens, title appears once the heading scrolls away),
 * back behaviour (in-app history with scroll restore; a fresh deep link goes to its logical parent with location.replace and never
 * leaves the app), direction-aware transitions, bars hide on scroll down / return on scroll up, edge swipe back (RTL),
 * «المزيد» hub (profile card, shortcuts, categories as keyboard-operable disclosures, search with Arabic normalisation + English
 * aliases, Enter opens the first hit, Escape clears, empty state, Pi tags while Pi is off, admin category for staff only),
 * every registered route is reachable from the hub (or is a content page that needs an id), legacy nav order "me" → "menu",
 * desktop rail secondary links, keyboard shortcut g m, no page errors. */
const test = require("node:test"),
  assert = require("node:assert");
const { startStack, onboard, MOBILE, DESKTOP } = require("./harness");

let S, ctx, p;
const errors = [];
const until = async (fn, arg, ms = 10000) => p.waitForFunction(fn, arg, { timeout: ms });
const go = async (h) => { await p.evaluate((h) => { location.hash = h; }, h); await until((h) => location.hash === h, h); };
const settle = (pg = p) => pg.waitForFunction(() => !document.querySelector("#view .skel") && document.querySelector("#view")?.textContent.trim().length > 0, null, { timeout: 15000 });
/* content screens that need an id (a post, a person, a community, a job, …): reached from the content itself, not from the hub */
const PARAM = new Set(["c", "u", "post", "topic", "tag", "follows", "chat", "chatinfo", "event", "list", "collection", "sc", "receipt", "support", "cmod", "cappeal", "cset", "chealth", "wiki", "join",
  "safety", "unsubscribe", "reset", "investigation", "inv-user", "org", "invoice", "place", "city", "course", "season", "exam", "attempt", "cert", "mentor", "msession", "campaign",
  "organisation", "opportunity", "job", "application", "contract", "team", "room", "oauth"]);
const CORE = ["home", "explore", "communities", "c", "notifications", "me", "u", "post", "topic", "tag", "follows", "messages", "chat", "library", "settings", "menu"];

test.before(async () => {
  S = await startStack();
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "nav_admin", "مديرة التنقل"); // first real account → platform admin
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("tab bar: five labelled destinations, 44 px targets, active + aria-current, owner tab on deep screens, badges, re-tap scrolls to top", async () => {
  await go("#/home"); await settle();
  const nav = await p.evaluate(() => [...document.querySelectorAll(".bottomnav a[data-r]")].filter((a) => a.offsetParent).map((a) => {
    const r = a.getBoundingClientRect(); return { r: a.dataset.r, label: a.querySelector("small").textContent.trim(), w: r.width, h: r.height, icons: a.querySelectorAll("svg use").length }; }));
  assert.deepEqual(nav.map((x) => x.r), ["home", "explore", "communities", "notifications", "menu"]);
  assert.deepEqual(nav.map((x) => x.label), ["الرئيسية", "استكشف", "المجتمعات", "الإشعارات", "ملفي"]);
  // v2.145.2: the link's accessible name comes from its visible label (+ the unread count), not a duplicate aria-label (v2.145.1 a11y, axe
  // label-content-name-mismatch) — so assert the COMPUTED name in Arabic and English; a link that loses its name fails here
  const names = async (labels) => { for (const [i, l] of labels.entries()) {
    const esc = l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), link = p.locator(".bottomnav").getByRole("link", { name: new RegExp("^(\\S+\\s)?" + esc + "$") } /* the unread count, when shown, is read before the label */);
    assert.equal(await link.count(), 1, "bottom-nav link named «" + l + "»"); assert.equal(await link.getAttribute("data-r"), nav[i].r, "«" + l + "» names the " + nav[i].r + " tab"); } };
  await names(["الرئيسية", "استكشف", "المجتمعات", "الإشعارات", "ملفي"]);
  await p.evaluate(() => window.MPI18n.setLang("en")); await until(() => document.documentElement.lang === "en" && document.querySelector(".bottomnav a[data-r=home] small")?.textContent === "Home");
  assert.deepEqual(await p.$$eval(".bottomnav a[data-r] small", (s) => s.filter((x) => x.offsetParent).map((x) => x.textContent.trim())), ["Home", "Explore", "Communities", "Alerts", "Profile"]);
  await names(["Home", "Explore", "Communities", "Alerts", "Profile"]);
  await p.evaluate(() => window.MPI18n.setLang("ar")); await until(() => document.documentElement.lang === "ar" && document.querySelector(".bottomnav a[data-r=home] small")?.textContent === "الرئيسية");
  for (const x of nav) { assert.ok(x.w >= 44 && x.h >= 44, x.r + " target " + x.w + "×" + x.h); assert.equal(x.icons, 2, x.r + " outline + filled icon"); }
  assert.equal(await p.evaluate(() => !!document.querySelector('.bottomnav a[data-r="notifications"] #notifBadge')), true, "notifications badge lives on its tab");
  assert.equal(await p.evaluate(() => !!document.querySelector(".top-actions #msgBadge")), true, "messages badge in the top bar");
  for (const r of ["explore", "communities", "notifications", "menu", "home"]) {
    await p.click(`.bottomnav a[data-r="${r}"]`); await until((r) => location.hash === "#/" + r, r); await settle();
    await until((r) => document.querySelector(".bottomnav a.active")?.dataset.r === r && document.querySelector(".bottomnav a[aria-current=page]")?.dataset.r === r, r);
  }
  // a deep screen keeps the tab it was opened from (owner), without aria-current
  await p.click('.bottomnav a[data-r="menu"]'); await until(() => location.hash === "#/menu"); await p.waitForSelector("#mn-q");
  await p.click('details.mn-cat[data-cat="work"] a[href="#/cv"]'); // v2.176: #/jobs moved to the Explore doors; v2.178: the profile hub's sections are open by default
  await until(() => location.hash === "#/cv"); await settle();
  assert.deepEqual(await p.evaluate(() => { const a = document.querySelector(".bottomnav a.active"); return [a?.dataset.r, a?.classList.contains("owner"), !!document.querySelector(".bottomnav a[aria-current=page]")]; }), ["menu", true, false]);
  // re-tapping the active tab scrolls back to the top
  await go("#/home"); await settle(); await p.evaluate(() => { for (let i = 0; i < 12; i++) document.querySelector("#view .wrap")?.insertAdjacentHTML("beforeend", '<div class="card" style="height:300px" data-pad></div>'); scrollTo(0, 1500); });
  await until(() => scrollY > 1000);
  await p.waitForTimeout(150); await p.evaluate(() => scrollBy(0, -40)); await until(() => !document.body.classList.contains("bars-off")); // a small scroll up brings the bars back
  await p.click('.bottomnav a[data-r="home"]');
  await until(() => scrollY < 5, null, 5000);
});

test("top bar: brand + shortcuts + avatar on tab roots; back + title on deep screens (title shows once the heading scrolls away)", async () => {
  await go("#/home"); await settle();
  const root = await p.evaluate(() => ({ back: getComputedStyle(document.getElementById("tbBack")).display, brand: getComputedStyle(document.querySelector(".topbar .brand")).display, me: document.getElementById("tbMe")?.getAttribute("href"),
    meVisible: !!document.getElementById("tbMe")?.offsetParent, av: document.querySelector("#tbMe .tb-av")?.textContent.trim(), over: document.querySelector(".top-actions").getBoundingClientRect().left }));
  assert.equal(root.back, "none"); assert.notEqual(root.brand, "none"); assert.equal(root.me, "#/me"); assert.ok(root.meVisible); assert.equal(root.av, "م"); assert.ok(root.over >= 0, "top actions fit the bar");
  await p.click("#tbMe"); await until(() => location.hash === "#/me"); await settle();
  assert.equal(await p.evaluate(() => document.getElementById("tbBack").offsetParent !== null), true, "profile is a deep screen with a back button");
  await go("#/jobs"); await settle();
  const deep = await p.evaluate(() => ({ back: !!document.getElementById("tbBack").offsetParent, label: document.getElementById("tbBack").getAttribute("aria-label"), brand: getComputedStyle(document.querySelector(".topbar .brand")).display,
    title: document.getElementById("tbTitle").textContent, titled: document.querySelector(".topbar").classList.contains("titled"), deep: document.body.classList.contains("nav-deep") }));
  assert.ok(deep.back); assert.match(deep.label, /^رجوع/); assert.equal(deep.brand, "none"); assert.equal(deep.title, "الوظائف والعمل الحر"); assert.equal(deep.titled, false); assert.ok(deep.deep);
  await p.evaluate(() => { for (let i = 0; i < 6; i++) document.querySelector("#view .wrap")?.insertAdjacentHTML("beforeend", '<div class="card" style="height:300px" data-pad></div>'); scrollTo(0, 500); });
  await until(() => document.querySelector(".topbar").classList.contains("titled"));
  await p.evaluate(() => scrollTo(0, 0)); await until(() => !document.querySelector(".topbar").classList.contains("titled"));
  // 44 px back button, RTL chevron points to the start side (right)
  const bb = await p.evaluate(() => { const r = document.getElementById("tbBack").getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right, tf: getComputedStyle(document.querySelector("#tbBack .ic")).transform }; });
  assert.ok(bb.w >= 44 && bb.h >= 44); assert.ok(bb.right > 340, "back sits at the start (right) in RTL"); assert.match(bb.tf, /^matrix\(-1/);
});

test("back: in-app history restores the scroll position; a fresh deep link goes to its parent with replace and never leaves the app", async () => {
  await go("#/menu"); await p.waitForSelector("#mn-q");
  await p.waitForSelector("#mn-hub[data-full]"); await p.evaluate(() => document.querySelectorAll("details.mn-cat").forEach((d) => { d.open = true; }));
  await p.evaluate(() => scrollTo(0, 1400)); await until(() => scrollY > 1300); await p.waitForTimeout(150);
  const y0 = await p.evaluate(() => scrollY);
  await p.evaluate(() => document.querySelector('#mn-hub a[href="#/certificates"]').click()); await until(() => location.hash === "#/certificates"); await settle(); // v2.176: #/courses moved to the Explore doors
  assert.equal(await p.evaluate(() => scrollY), 0, "a new screen starts at the top");
  assert.equal(await p.evaluate(() => document.getElementById("view").dataset.nav), "push");
  await p.click("#tbBack"); await until(() => location.hash === "#/menu"); await p.waitForSelector("#mn-q");
  await until((y) => Math.abs(scrollY - y) < 30, y0, 5000);
  assert.equal(await p.evaluate(() => document.getElementById("view").dataset.nav), "pop");
  // a fresh tab opened straight on a deep screen: back follows the page's own «→ parent» link, replacing the entry
  const q = await ctx.newPage(); q.on("pageerror", (e) => errors.push("q: " + e.message));
  await q.goto(S.base + "/?nosw#/contracts"); await settle(q);
  const len0 = await q.evaluate(() => history.length);
  await q.click("#tbBack"); await q.waitForFunction(() => location.hash === "#/jobs");
  assert.equal(await q.evaluate(() => history.length), len0, "parent replaced the entry: nothing to go back out of the app to");
  await settle(q); await q.click("#tbBack"); await q.waitForFunction(() => location.hash === "#/explore"); // v2.178: #/jobs is behind an Explore door, so it lives under the Explore tab
  assert.equal(await q.evaluate(() => getComputedStyle(document.getElementById("tbBack")).display), "none", "Explore is a tab root");
  await q.close();
  const q2 = await ctx.newPage(); q2.on("pageerror", (e) => errors.push("q2: " + e.message)); // settings section → settings hub → «المزيد»
  await q2.goto(S.base + "/?nosw#/settings?s=money"); await settle(q2); await q2.click("#tbBack"); await q2.waitForFunction(() => location.hash === "#/settings");
  await settle(q2); await q2.click("#tbBack"); await q2.waitForFunction(() => location.hash === "#/menu");
  await q2.close();
});

test("bars hide while reading down and return on the way up; edge swipe goes back (RTL)", async () => {
  await go("#/home"); await settle();
  await p.evaluate(() => { for (let i = 0; i < 12; i++) document.querySelector("#view .wrap")?.insertAdjacentHTML("beforeend", '<div class="card" style="height:300px" data-pad></div>'); scrollTo(0, 0); });
  for (const y of [200, 420, 700]) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(80); }
  await until(() => document.body.classList.contains("bars-off"));
  assert.ok(await p.evaluate(() => document.querySelector(".bottomnav").getBoundingClientRect().top >= innerHeight - 2), "tab bar slid away");
  await p.evaluate(() => scrollTo(0, 500)); await until(() => !document.body.classList.contains("bars-off"));
  // edge swipe from the right edge (RTL start) towards the content = back
  await go("#/menu"); await p.waitForSelector("#mn-q"); await go("#/courses"); await settle();
  await p.evaluate(() => {
    const W = innerWidth, t = (x) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 400 });
    dispatchEvent(new TouchEvent("touchstart", { touches: [t(W - 6)], bubbles: true }));
    for (const x of [W - 40, W - 80, W - 130]) dispatchEvent(new TouchEvent("touchmove", { touches: [t(x)], bubbles: true }));
    dispatchEvent(new TouchEvent("touchend", { touches: [], bubbles: true }));
  });
  await until(() => location.hash === "#/menu");
});

test("«المزيد» hub: profile card, shortcuts, disclosures by keyboard, search (normalised + aliases), Enter / Escape, empty state, Pi tags, admin for staff", async () => {
  await go("#/menu"); await p.waitForSelector("#mn-q"); await settle();
  const hub = await p.evaluate(() => ({ h2: document.querySelector(".page-head h2").textContent, me: document.querySelector("#mn-me")?.getAttribute("href"), short: [...document.querySelectorAll(".mn-tile")].map((a) => a.getAttribute("href")),
    cats: [...document.querySelectorAll("details.mn-cat")].map((d) => d.dataset.cat), tiles: [...document.querySelectorAll(".mn-tile, details.mn-cat > summary")].map((e) => e.getBoundingClientRect().height) }));
  assert.equal(hub.h2, "الملف الشخصي"); assert.equal(hub.me, "#/me"); // v2.178: «المزيد» became the profile hub
  assert.deepEqual(hub.short, ["#/messages", "#/library", "#/certificates", "#/settings"]); // v2.176: events / jobs / courses moved to the Explore doors; v2.178: MJT has the wallet card
  assert.deepEqual(hub.cats, ["money", "you", "work", "connect", "create", "subs", "settings", "privacy", "help", "admin"]); // v2.168; v2.176: «اكتشف» became the Explore doors; v2.178: the profile hub's sections
  assert.ok(hub.tiles.every((h) => h >= 44));
  // keyboard: the sections are open by default (v2.178); focus one, Enter closes it, Enter again opens it
  await p.evaluate(() => sessionStorage.removeItem("mp.menu.shut")); await p.reload(); await p.waitForSelector("#mn-q"); await settle();
  assert.equal(await p.evaluate(() => document.querySelector('details.mn-cat[data-cat="work"]').open), true);
  await p.focus('details.mn-cat[data-cat="work"] summary'); await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(() => document.querySelector('details.mn-cat[data-cat="work"]').open), false);
  await p.keyboard.press("Enter"); assert.equal(await p.evaluate(() => document.querySelector('details.mn-cat[data-cat="work"]').open), true);
  assert.ok(await p.evaluate(() => !!document.querySelector('details.mn-cat[data-cat="work"] a[href="#/certificates"]').offsetParent));
  // v2.168: Pi entries are hidden from the sections while Pi payments are off; search still finds them, tagged «غير مفعّل بعد»
  await until(() => document.querySelector("#mn-hub[data-full]") && !document.querySelector('#mn-hub a[href="#/wallet"]'));
  await p.fill("#mn-q", "محفظة Pi"); await until(() => document.querySelector('#mn-find a[href="#/wallet"] .mn-tag')?.textContent === "غير مفعّل بعد"); await p.fill("#mn-q", "");
  assert.equal(await p.evaluate(() => !!document.querySelector('#mn-hub a[href="#/mjt"] .mn-tag')), false, "MJT is live, no tag");
  // search: hamza / ta marbuta normalised, English alias, live count
  await p.fill("#mn-q", "محفظه");
  await until(() => !document.getElementById("mn-find").hidden && document.getElementById("mn-hub").hidden);
  const hits = await p.evaluate(() => [...document.querySelectorAll("#mn-find a.li")].map((a) => a.getAttribute("href")));
  assert.ok(hits.includes("#/wallet") && hits.includes("#/settings?s=money"), hits.join());
  assert.match(await p.textContent("#mn-live"), /نتيجة/);
  await p.fill("#mn-q", "dark mode"); await until(() => document.querySelector("#mn-find a.li")?.getAttribute("href") === "#/settings/appearance");
  await p.fill("#mn-q", "الاختبارات"); await until(() => document.querySelector("#mn-find a.li")?.getAttribute("href") === "#/exams");
  await p.press("#mn-q", "Enter"); await until(() => location.hash === "#/exams"); await settle();
  await go("#/menu"); await p.waitForSelector("#mn-q");
  assert.equal(await p.inputValue("#mn-q"), "الاختبارات", "the query survives a round trip");
  await p.press("#mn-q", "Escape"); await until(() => document.getElementById("mn-find").hidden && !document.getElementById("mn-hub").hidden);
  await p.fill("#mn-q", "zzqqxx"); await until(() => /لا نتائج في القائمة/.test(document.getElementById("mn-find").textContent));
  await p.fill("#mn-q", "");
  // recently visited entries (v2.178: profile pages only — a page behind an Explore door, like #/exams, is not listed here)
  assert.ok(!(await p.evaluate(() => [...document.querySelectorAll("#mn-hub > .list a.li")].some((a) => a.getAttribute("href") === "#/exams"))));
  await go("#/certificates"); await settle(); await go("#/menu"); await p.waitForSelector("#mn-hub[data-full]");
  assert.ok(await p.evaluate(() => [...document.querySelectorAll("#mn-hub > .list a.li")].slice(0, 4).some((a) => a.getAttribute("href") === "#/certificates")));
  // a regular member does not see the admin category
  const c2 = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" }); const m = await c2.newPage(); m.on("pageerror", (e) => errors.push("m: " + e.message));
  await onboard(m, S.base, "nav_member", "عضو عادي");
  await m.evaluate(() => { location.hash = "#/menu"; }); await m.waitForSelector("#mn-q");
  assert.equal(await m.evaluate(() => !!document.querySelector('details.mn-cat[data-cat="admin"]')), false);
  await m.fill("#mn-q", "لوحة الإدارة"); await m.waitForFunction(() => /لا نتائج/.test(document.getElementById("mn-find").textContent));
  await c2.close();
});

test("smooth: real-motion tab switches and push/pop never widen the page or shift layout; reduced motion turns the entrance off", async () => {
  const c = await S.browser.newContext({ ...MOBILE, reducedMotion: "no-preference" }); const m = await c.newPage(); m.on("pageerror", (e) => errors.push("motion: " + e.message));
  await m.goto(S.base + "/?nosw"); await m.fill("#a-handle", "nav_admin"); await m.fill("#a-pass", "secret1234"); await m.click("#a-go"); await m.waitForSelector(".bottomnav a[data-r=home]");
  await m.evaluate(() => { window.__ls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) __ls += e.value; }).observe({ type: "layout-shift" });
    window.__maxW = 0; const f = () => { __maxW = Math.max(__maxW, document.documentElement.scrollWidth); requestAnimationFrame(f); }; f(); });
  const tour = async () => {
    for (const [sel, h] of [['.bottomnav a[data-r="explore"]', "#/explore"], ['.bottomnav a[data-r="communities"]', "#/communities"], ['.bottomnav a[data-r="notifications"]', "#/notifications"], ['.bottomnav a[data-r="menu"]', "#/menu"], ['.bottomnav a[data-r="home"]', "#/home"]]) {
      await m.click(sel); await m.waitForFunction((h) => location.hash === h, h); await m.waitForTimeout(450);
    }
    for (const h of ["#/settings", "#/jobs", "#/post/x", "#/courses"]) { await m.evaluate((h) => { location.hash = h; }, h); await m.waitForTimeout(450); await m.evaluate(() => history.back()); await m.waitForTimeout(450); }
  };
  await tour();
  let r = await m.evaluate(() => ({ w: __maxW, cls: __ls, anim: getComputedStyle(document.documentElement).getPropertyValue("--nav-dx").trim() }));
  /* v2.140 de-flake: under heavy CI load the first pass can catch a cold lazy chunk painting late (0.235 seen once in a full parallel run,
   * never alone or under 6x CPU throttle). Re-measure on a warm second pass; a real shift reproduces there and still fails. */
  if (r.cls > 0) { await m.evaluate(() => { window.__ls = 0; }); await tour(); r = { ...r, cls: await m.evaluate(() => __ls) }; }
  assert.ok(r.w <= 390, "page width during transitions " + r.w); assert.equal(r.cls, 0, "layout shift " + r.cls); assert.equal(r.anim, "-18px");
  await c.close();
  // reduced motion (the main context): the entrance animation is effectively instant
  await go("#/settings"); await go("#/jobs");
  const d = await p.evaluate(() => { const x = document.querySelector("#view > *"); return x ? parseFloat(getComputedStyle(x).animationDuration) : 0; });
  assert.ok(d <= 0.001, "animation " + d + "s under prefers-reduced-motion");
});

test("every registered route is reachable from the hub (or is a content page that needs an id); hub entries are real routes", async () => {
  await go("#/menu"); await p.waitForSelector("#mn-hub[data-full]");
  const r = await p.evaluate(async () => {
    for (const n of Object.keys(window.__CHUNKS || {})) { try { await MPChunks.load(n); } catch { /* optional */ } }
    return { keys: Object.keys(MPRoutes.table("", "")), hub: MPMenu.items().map((x) => x.r), aliases: MPMenu.aliases(), hrefs: [...document.querySelectorAll("#mn-hub a[href^='#/']")].map((a) => a.getAttribute("href")), inHub: MPMenu.items().map((x) => x.r).filter((x) => window.MPHubs && MPHubs.hubFor(x)), pi: MPMenu.items().filter((x) => x.pi).map((x) => x.r), door: MPMenu.items().filter((x) => x.door).map((x) => x.r), doorPages: window.MPDoors ? MPDoors.pages() : [] };
  });
  const keys = [...new Set([...CORE, ...r.keys])];
  const reach = new Set(["home", "menu", "feed" /* v2.232: #/feed only forwards old feed links to Communities › «المنشورات» */, ...r.hub.map((h) => h.split("?")[0].split("/")[0]), ...Object.keys(r.aliases)]);
  const missing = keys.filter((k) => !PARAM.has(k) && !reach.has(k));
  assert.deepEqual(missing, [], "routes with no way in from the hub");
  for (const h of r.hub) { const top = h.split("?")[0].split("/")[0]; assert.ok(keys.includes(top), "hub entry " + h + " is a registered route"); }
  for (const h of r.hub) assert.ok(r.hrefs.includes("#/" + h) || r.inHub.includes(h) || r.pi.includes(h) || r.door.includes(h), "#/" + h + " is a link in the hub page, a tab of its hub, a Pi screen (hidden while Pi is off) or a page behind an Explore door"); // v2.168; v2.176: doors
  for (const h of r.door.filter((x) => x !== "explore" && x !== "search")) assert.ok(r.doorPages.includes(h), "#/" + h + " is in an Explore door");
  assert.ok(r.hub.length >= 124, "hub size " + r.hub.length); // v2.188.1: 116 member rows (− ai, − settings/translate); v2.168.0: 118 member rows + owner + 7 staff tools (v2.167 removed ~35 admin pages together with their routes, so the old ≥ 140 floor no longer applies)
  assert.equal(new Set(r.hub).size, r.hub.length, "each entry once");
});

test("legacy nav order with «me» reads as «menu»; g m opens the hub; desktop rail has messages + profile; no page errors", async () => {
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("mp.prefs") || "{}"); s.v = { ...(s.v || {}), nav: ["me", "home", "explore", "communities", "notifications"] }; localStorage.setItem("mp.prefs", JSON.stringify(s)); });
  await p.reload(); await p.waitForSelector(".bottomnav a[data-r=home]");
  await until(() => window.MPPrefs && MPPrefs.get().nav.join() === "menu,home,explore,communities,notifications");
  await p.evaluate(() => MPPrefs.set("nav", ["home", "explore", "communities", "notifications", "menu"]));
  await go("#/home"); await settle(); await p.evaluate(() => document.activeElement?.blur()); /* v2.139: the page centre may now be a challenge step button, so no click */ await p.keyboard.press("g"); await p.keyboard.press("m"); await until(() => location.hash === "#/menu");
  const d = await S.browser.newContext({ ...DESKTOP, reducedMotion: "reduce" }); const w = await d.newPage(); w.on("pageerror", (e) => errors.push("w: " + e.message));
  await w.goto(S.base + "/?nosw"); await w.fill("#a-handle", "nav_admin"); await w.fill("#a-pass", "secret1234"); await w.click("#a-go"); await w.waitForSelector(".bottomnav a[data-r=home]");
  const rail = await w.evaluate(() => [...document.querySelectorAll(".bottomnav a, .bottomnav button")].filter((a) => a.offsetParent).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top).map((a) => a.dataset.r || a.dataset.side || a.className));
  assert.deepEqual(rail.slice(0, 1), ["side-brand"]); // brand first, «المزيد» after the personal links, then «منشور جديد»
  assert.deepEqual(rail.slice(1, 9), ["home", "explore", "communities", "notifications", "messages", "me", "menu", "btn block side-compose"]);
  await w.click('.bottomnav a[data-side="messages"]'); await w.waitForFunction(() => location.hash === "#/messages" && document.querySelector('.bottomnav a[data-side="messages"]').classList.contains("active"));
  await d.close();
  assert.deepEqual(errors, []);
});
