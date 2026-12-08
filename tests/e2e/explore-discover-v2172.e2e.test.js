/* global MPExplore */
/* v2.172 «استكشف — بطاقات الاكتشاف ومجرّة المواضيع» (explore-ui.js + explore.css, galaxy-ui.js + galaxy.css) in a real browser on
 * the demo seed: the deck right after the rings (counter + dots, stacked photo cards with a kind sticker, name, subtitle and a
 * «لأنك…» reason; drag right = follow, drag left = later, the three buttons and the arrow keys do the same, every answer stored on
 * the server), the «مجرّة المواضيع» button instead of «الكل», the full-screen galaxy (bubbles sized by activity, the rising one with
 * «يطلع الآن», long press → ثبّت / أخفِ, the tray with «تراجع»; pinned topics lead the rings, hidden ones leave them), the zoomed
 * topic page (stats, follow / pin / hide, «أبرز القصص», «رواد يلمعون هنا»), reduced motion, English LTR and axe at 390. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });

const axe = async (p, root = "#view") => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async (root) => (await window.axe.run(document.querySelector(root), { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")), root);
};
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced ? "reduce" : "no-preference", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "مستكشفة");
  const me = await p.evaluate(() => DB.me);
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-disc .dk.p0", { timeout: 20000 });
  await toDeck(p);
  return { c, p, errors, me };
}
const toDeck = async (p) => { await p.evaluate(() => document.querySelector("#xb-disc").scrollIntoView({ block: "center" })); await p.waitForTimeout(400); };
const answers = (me) => S.app.ctx.db.all("SELECT kind, ref, action FROM explore_feedback WHERE user_id=$1 ORDER BY at", [me]);
const topCard = (p) => p.evaluate(() => { const i = MPExplore.state().data.deck.items[0]; return i && { kind: i.kind, id: i.id }; });
async function drag(p, dx) {
  const b = await p.$eval("#xb-deck .dk.p0", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.move(b.x, b.y); await p.mouse.down(); await p.mouse.move(b.x + dx / 2, b.y + 4, { steps: 5 });
  const tilt = await p.$eval("#xb-deck .dk.p0", (e) => e.style.transform); await p.mouse.move(b.x + dx, b.y + 6, { steps: 5 }); await p.mouse.up();
  return tilt;
}

test("deck: after the rings, counter, cards with kind / name / reason; drag right follows, drag left = later", async () => {
  const { c, p, errors, me } = await open("xd_deck");
  const r = await p.evaluate(() => {
    const root = document.querySelector(".xb"), kids = [...root.children].map((e) => e.id || e.className.split(" ")[0]);
    const card = document.querySelector("#xb-deck .dk.p0");
    return { kids, gal: document.querySelector(".xb-rings")?.previousElementSibling.querySelector("a.xb-gal")?.getAttribute("href"), all: !!document.querySelector('.xb a[href="#/trends"]'),
      count: document.querySelector(".xb-dcount b").textContent, dots: document.querySelectorAll(".xb-dcount .dd i").length, on: document.querySelectorAll(".xb-dcount .dd i.on").length,
      cards: document.querySelectorAll("#xb-deck .dk").length, kind: card.querySelector(".kind").textContent.trim(), name: card.querySelector("h3").textContent.trim(), why: card.querySelector(".why").textContent.trim(),
      img: card.querySelector("img.ph")?.getAttribute("src"), btns: [...document.querySelectorAll(".xb-dkbtns .db")].map((b) => b.textContent.trim()), hidden: [...document.querySelectorAll("#xb-deck .dk")].slice(1).every((e) => e.getAttribute("aria-hidden") === "") };
  });
  const iR = r.kids.indexOf("xb-rings"), iD = r.kids.indexOf("xb-disc");
  assert.ok(iD > 0 && iR === iD + 2, "v2.180: «لك» (the deck) first, then the topic rings under their head: " + r.kids.join(","));
  assert.equal(r.gal, "#/explore/galaxy", "«مجرّة المواضيع» replaces «الكل»"); assert.equal(r.all, false);
  assert.match(r.count, /^[٠-٩]+ من ١٠$/); assert.equal(r.dots, 10); assert.equal(r.on, 1);
  assert.ok(r.cards >= 3, "a stack of cards"); assert.ok(["رائد", "مجتمع", "موضوع"].includes(r.kind), r.kind);
  assert.ok(r.name.length > 1); assert.match(r.why, /^(لأن|يتابعه|ينشر|رائد|مجتمع|رائج)/); assert.match(r.img, /^\/(assets\/explore|media)\//);
  assert.deepEqual(r.btns.map((t) => t.replace(/\s+/g, " ")).slice(1), ["مو مهتم", "بعدين"]); assert.match(r.btns[0], /تابِع|انضم/);
  assert.ok(r.hidden, "cards under the top one are hidden from screen readers");
  // drag right past the threshold: the card tilts with the finger, flies off, «تابعت!», the next card rises, the follow is real
  const first = await topCard(p);
  const tilt = await drag(p, 220);
  assert.match(tilt, /rotate\([1-9]/, "the card tilts with the finger");
  await p.waitForFunction(() => document.querySelector(".xb-dtoast.show"));
  assert.match(await p.textContent(".xb-dtoast"), /تابعت|انضممت/);
  await p.waitForFunction((id) => MPExplore.state().data.deck.items[0]?.id !== id, first.id);
  await p.waitForFunction(() => document.querySelector(".xb-dcount b").textContent.startsWith("٢"));
  await p.waitForTimeout(500);
  let a = await answers(me); assert.deepEqual(a[0], { kind: first.kind, ref: first.id, action: "follow" });
  if (first.kind === "user") assert.ok(await S.app.ctx.db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [me, first.id]), "following for real");
  // a short drag snaps back; a long one to the left = «بعدين»
  const second = await topCard(p);
  await drag(p, -40); await p.waitForTimeout(600);
  assert.equal((await topCard(p)).id, second.id, "below the threshold the card comes back");
  await drag(p, -220); await p.waitForFunction(() => /نرجع/.test(document.querySelector(".xb-dtoast")?.textContent || ""));
  await p.waitForTimeout(500); a = await answers(me);
  assert.deepEqual(a[1], { kind: second.kind, ref: second.id, action: "later" });
  assert.deepEqual(errors, []); await c.close();
});

test("deck: the buttons and the keyboard do the same, with labels; «مو مهتم» is stored", async () => {
  const { c, p, errors, me } = await open("xd_btns");
  const one = await topCard(p);
  await p.click(".xb-dkbtns .db.nah"); await p.waitForFunction(() => /لن نقترح/.test(document.querySelector(".xb-dtoast")?.textContent || ""));
  const two = await topCard(p); assert.notEqual(two.id, one.id);
  await p.click(".xb-dkbtns .db.no"); await p.waitForFunction((id) => MPExplore.state().data.deck.items[0]?.id !== id, two.id);
  const three = await topCard(p);
  await p.focus("#xb-deck"); assert.match(await p.getAttribute("#xb-deck", "aria-label"), /السهم/);
  await p.keyboard.press("ArrowLeft"); await p.waitForFunction((id) => MPExplore.state().data.deck.items[0]?.id !== id, three.id);
  const four = await topCard(p);
  await p.keyboard.press("ArrowRight"); await p.waitForFunction((id) => MPExplore.state().data.deck.items[0]?.id !== id, four.id);
  await p.waitForTimeout(700);
  const a = await answers(me);
  assert.deepEqual(a.map((x) => x.action), ["not_interested", "later", "later", "follow"]);
  assert.deepEqual(a.map((x) => x.ref), [one.id, two.id, three.id, four.id]);
  assert.match(await p.textContent(".xb-dcount b"), /^٥ من ١٠$/);
  // back from another page: the deck goes on where it was
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300); await p.evaluate(() => { location.hash = "#/explore"; });
  await p.waitForSelector("#xb-disc .dk.p0"); await toDeck(p); assert.match(await p.textContent(".xb-dcount b"), /^٥ من ١٠$/);
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("galaxy: opens full screen, bubbles by activity, the rising one; long press → pin / hide, tray + «تراجع», rings follow", async () => {
  const { c, p, errors, me } = await open("xd_gal");
  await p.click(".xb a.xb-gal"); await p.waitForSelector(".xg-gal.open .bub", { timeout: 20000 });
  assert.equal(await p.evaluate(() => location.hash), "#/explore/galaxy");
  const g = await p.evaluate(() => ({ n: document.querySelectorAll(".xg .bub").length, hot: document.querySelectorAll(".xg .bub.hot .hotst").length, nav: getComputedStyle(document.querySelector(".bottomnav")).display,
    sizes: [...document.querySelectorAll(".xg .bub")].map((b) => b.getBoundingClientRect().width), title: document.querySelector(".xg h1").textContent.trim(), sub: document.querySelector(".gsub").textContent,
    overflow: document.documentElement.scrollWidth > innerWidth }));
  assert.ok(g.n >= 8, "a bubble per topic: " + g.n); assert.equal(g.hot, 1, "one «يطلع الآن»"); assert.notEqual(g.nav, "none", "v2.178: a page like the others, with the tab bar");
  assert.ok(g.sizes.every((w) => w >= 88), "v2.178: a grid of topic tiles, busiest first"); assert.equal(g.title, "مجرّة المواضيع"); assert.match(g.sub, /حولك الآن/); assert.equal(g.overflow, false);
  // long press the 2nd bubble → menu → pin
  const pick = async (k) => p.$eval(`.xg .bub[data-k="${k}"] .o`, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, slug: e.closest(".bub").dataset.slug }; });
  let b = await pick(1);
  await p.mouse.move(b.x, b.y); await p.mouse.down(); await p.waitForSelector(".xg .bpop[role=menu]", { timeout: 3000 }); await p.mouse.up();
  assert.equal(await p.evaluate(() => location.hash), "#/explore/galaxy", "a long press does not open the topic");
  await p.click('.xg .bpop [data-act="pin"]'); await p.waitForFunction((s) => document.querySelector(`.xg .bub[data-slug="${s}"]`).classList.contains("pinned"), b.slug);
  assert.match(await p.textContent(".xg .tray .rp"), /مثبّتة/); assert.equal(await p.$$eval(".xg .tray .pc", (x) => x.length), 1);
  const pinned = b.slug;
  // keyboard: Shift+F10 on another bubble → hide
  b = await pick(3); await p.focus(`.xg .bub[data-k="3"] .hb`); await p.keyboard.press("Shift+F10"); await p.waitForSelector(".xg .bpop");
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute("role")), "menuitem");
  await p.click('.xg .bpop [data-act="hide"]'); await p.waitForFunction((s) => !document.querySelector(`.xg .bub[data-slug="${s}"]`), b.slug);
  assert.match(await p.textContent(".xg .tray .rh"), /مخفيّة/);
  const prefs = await S.app.ctx.db.all("SELECT slug, state FROM explore_topic_prefs WHERE user_id=$1 ORDER BY slug", [me]);
  assert.deepEqual(prefs.map((x) => x.state).sort(), ["hide", "pin"]);
  // the rings: pinned first, hidden gone (and «تراجع» brings it back)
  await p.click("#tbBack"); await p.waitForSelector(".xb #xb-rings"); // v2.178: the standard top bar's back
  await p.evaluate(() => document.querySelector("#xb-rings").scrollIntoView({ block: "center" })); await p.waitForSelector(".xb-rings .ring", { timeout: 20000 }); // v2.183: the ring list fills as it nears the screen
  const rings = await p.$$eval(".xb-rings .ring", (a) => a.map((x) => x.getAttribute("href")));
  const href = (s) => (s.startsWith("tag:") ? "#/tag/" + encodeURIComponent(s.slice(4)) : "#/topic/" + encodeURIComponent(s));
  if (rings.includes(href(pinned))) assert.equal(rings[0], href(pinned), "a pinned topic leads the rings");
  assert.ok(!rings.includes(href(b.slug)), "a hidden topic leaves the rings");
  await p.evaluate(() => { location.hash = "#/explore/galaxy"; }); await p.waitForSelector(".xg .tray .un");
  await p.click(".xg .tray .un"); await p.waitForFunction((s) => !!document.querySelector(`.xg .bub[data-slug="${s}"]`), b.slug);
  assert.equal((await S.app.ctx.db.all("SELECT 1 FROM explore_topic_prefs WHERE user_id=$1 AND state='hide'", [me])).length, 0);
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("topic zoom: a tap flies the bubble into the topic page — stats, follow / pin / hide, stories, pioneers", async () => {
  const { c, p, errors, me } = await open("xd_zoom");
  await p.click(".xb a.xb-gal"); await p.waitForSelector(".xg-gal.open .bub.hot");
  const slug = await p.$eval(".xg .bub.hot", (b) => b.dataset.slug);
  const o = await p.$eval(".xg .bub.hot .o", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.click(o.x, o.y);
  await p.waitForFunction(() => !!document.querySelector(".xg-flyer"), null, { timeout: 2000 }); // the photo flies to the hero ring
  await p.waitForSelector(".xg-zoom .zctl button", { timeout: 20000 });
  assert.equal(await p.evaluate(() => decodeURIComponent(location.hash)), "#/explore/topic/" + slug);
  await p.waitForFunction(() => !document.querySelector(".xg-flyer"), null, { timeout: 3000 });
  const z = await p.evaluate(() => ({ name: document.querySelector(".zname").textContent, hot: document.querySelector(".planet").classList.contains("isHot"), stats: [...document.querySelectorAll(".zstats > span")].map((s) => s.textContent.trim()),
    ctl: [...document.querySelectorAll(".zctl button")].map((b) => b.textContent.trim()), stories: document.querySelectorAll(".zstories .zs").length, people: document.querySelectorAll(".zpio .zp").length,
    img: document.querySelector(".planet img")?.complete, heads: [...document.querySelectorAll(".zsh h2")].map((h) => h.textContent.trim()) }));
  assert.ok(z.name.length > 1); assert.ok(z.hot, "the rising topic keeps its sticker");
  assert.equal(z.stats.length, 3); assert.match(z.stats[0], /اليوم/); assert.match(z.stats[2], /٪ هذا الأسبوع/);
  assert.deepEqual(z.ctl, ["تابِع الموضوع", "ثبّت", "أخفِ"]); assert.ok(z.stories >= 1); assert.ok(z.img);
  assert.deepEqual(z.heads.slice(0, 1), ["أبرز القصص"]);
  await p.click('.zctl [data-z="follow"]'); await p.waitForFunction(() => document.querySelector('.zctl [data-z="follow"]').getAttribute("aria-pressed") === "true");
  if (!slug.startsWith("tag:")) assert.ok(await S.app.ctx.db.get("SELECT 1 x FROM topic_follows WHERE user_id=$1 AND kind='topic' AND ref=$2", [me, slug]));
  await p.click('.zctl [data-z="pin"]'); await p.waitForFunction(() => document.querySelector('.zctl [data-z="pin"]').classList.contains("on"));
  if (z.people) {
    await p.click(".zpio [data-fol]"); await p.waitForFunction(() => document.querySelector(".zpio [data-fol]").getAttribute("aria-pressed") === "true");
    const uid = await p.getAttribute(".zpio [data-fol]", "data-fol"); assert.ok(await p.evaluate((u) => !!S.follows(DB.me, u), uid));
  }
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => { scrollTo(0, 0); document.body.classList.remove("bars-off"); }); await p.click("#tbBack"); await p.waitForSelector(".xg-gal .bub"); // v2.178: the top bar's back goes back to the galaxy
  assert.deepEqual(errors, []); await c.close();
});

test("reduced motion + English (LTR, Latin digits): still deck and galaxy that still work", async () => {
  const { c, p, errors } = await open("xd_en", { reduced: true, dark: true });
  await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(800);
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300); await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-disc .dk.p0"); await toDeck(p); await p.waitForTimeout(600);
  const r = await p.evaluate(() => ({ h: document.querySelector("#xb-disc-h").textContent.trim(), count: document.querySelector(".xb-dcount b").textContent, gal: document.querySelector(".xb a.xb-gal").textContent.trim(),
    btns: [...document.querySelectorAll(".xb-dkbtns .db")].map((b) => b.textContent.trim()), why: document.querySelector("#xb-deck .dk.p0 .why").textContent.trim(),
    moving: document.getAnimations().filter((a) => a.playState === "running" && document.querySelector(".xb")?.contains(a.effect?.target)).length }));
  assert.equal(r.h, "Discovery cards"); assert.match(r.count, /^1 of 10$/); assert.equal(r.gal, "Topic galaxy");
  assert.deepEqual(r.btns.slice(1), ["Not interested", "Later"]); assert.match(r.btns[0], /Follow|Join/); assert.doesNotMatch(r.why, /[\u0600-\u06FF]{3}/);
  assert.equal(r.moving, 0, "nothing moves");
  const one = await topCard(p); await p.click(".xb-dkbtns .db.no"); await p.waitForFunction((id) => MPExplore.state().data.deck.items[0]?.id !== id, one.id);
  assert.match(await p.textContent(".xb-dcount b"), /^2 of 10$/);
  await p.click(".xb a.xb-gal"); await p.waitForSelector(".xg-gal .bub");
  const g = await p.evaluate(() => ({ title: document.querySelector(".xg h1").textContent.trim(), sub: document.querySelector(".gsub").textContent, still: document.querySelector(".xg-gal").classList.contains("still") }));
  assert.equal(g.title, "Topic galaxy"); assert.match(g.sub, /^\d+ topics? around you now$/); assert.ok(g.still, await p.evaluate(() => document.querySelector(".xg-gal").className + " rm=" + MPExplore.kit.RM()));
  await p.click(".xg .bub.hot .hb"); await p.waitForSelector(".xg-zoom .zctl button");
  assert.match(await p.textContent(".zstats"), /this week/); assert.deepEqual(await p.$$eval(".zctl button", (b) => b.map((x) => x.textContent.trim())), ["Follow topic", "Pin", "Hide"]);
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});
