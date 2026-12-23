/* v2.71 — the «فيديوتك» row on #/explore. v2.171: Explore («ألبوم مشرق») no longer carries a video row or a «فيديوتك» chip, so
 * this suite now covers the same path from where it lives: the menu entry «فيديوتك» (→ #/shorts, alias #/clips) and a tile link
 * #/clips?start=<id> landing on that clip as the current one, from GET /api/clips/feed?tab=foryou (mocked here so the test owns
 * the data); Explore itself has no clips row. axe 0 serious/critical at 390 light / 390 LTR. EXPLORE_SHOTS=dir → screenshots. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
const SHOTS = process.env.EXPLORE_SHOTS;
let S;
test.before(async () => { S = await startStack(); });
test.after(async () => { await S.close(); });

const POSTER = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#f472b6"/></linearGradient></defs><rect width="180" height="320" fill="url(#g)"/></svg>');
const items = (n) => Array.from({ length: n }, (_, i) => ({ id: "xc" + i, type: "video", status: "published", author: "u_x", user: { id: "u_x", handle: "xclipper", name: "صانع لقطات" }, createdAt: new Date().toISOString(), text: "لقطة من الاستكشاف رقم " + (i + 1), views: i === 1 ? 0 : 1200 + i, video: { short: true, duration: 15 + i * 7, variants: { poster: i === 2 ? "" : POSTER } }, counts: { likes: 0, comments: 0, shares: 0, watchers: 0, completion: null } }));
const mock = (p, list, status = 200) => p.route(/\/api\/clips\/feed/, (r) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(status === 200 ? { tab: "foryou", items: list, next: null } : { error: "x" }) }));
const axe = async (p) => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async () => (await window.axe.run(document.getElementById("view"), { resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")));
};
/* v2.176: «فيديوتك» lives behind the Explore door «صناعة ومحتوى» (#/explore/door/create) — no longer drawn in «المزيد» */
const viaMenu = async (p) => { await p.evaluate(() => { location.hash = "#/explore/door/create"; }); await p.waitForSelector('#view a[href="#/shorts"]', { state: "attached" }); await p.$eval('#view a[href="#/shorts"]', (a) => a.click()); await p.waitForSelector(".shorts .short[data-short]"); };

test("390 light: Explore has no clips row; menu «فيديوتك» opens the feed; #/clips?start= lands on the clip; axe", async () => {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh" }); const p = await c.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await onboard(p, S.base, "xclips_a", "مستكشف اللقطات"); await mock(p, items(8));
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector(".xb #xb-q, .wrap");
  assert.equal(await p.$("#x-clips, .explore-shortcuts"), null, "no video row / shortcut chips on Explore");
  await viaMenu(p);
  assert.equal(await p.getAttribute(".shorts", "aria-label"), "فيديوتك");
  if (SHOTS) await p.screenshot({ path: SHOTS + "/explore-clips-390-light.png" });
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300);
  await p.evaluate(() => { location.hash = "#/clips?start=xc3"; }); await p.waitForSelector('.short[data-short="xc3"]');
  await p.waitForFunction(() => { const s = [...document.querySelectorAll(".short[data-short]")], vh = innerHeight;
    const vis = (e) => { const b = e.getBoundingClientRect(); return Math.max(0, Math.min(b.bottom, vh) - Math.max(b.top, 0)); };
    const best = s.reduce((a, e) => (vis(e) > vis(a) ? e : a), s[0]); return best && best.dataset.short === "xc3" && vis(best) > vh * 0.6; }, null, { timeout: 8000 });
  assert.equal(await p.evaluate(() => location.hash), "#/clips?start=xc3", "start stays in the hash");
  assert.deepEqual(errs, []);
  await c.close();
});
test("390 LTR English: the menu entry reads “Vidtik”, the feed opens, axe", async () => {
  const c = await S.browser.newContext({ ...MOBILE, locale: "en-US" }); const p = await c.newPage();
  await onboard(p, S.base, "xclips_c", "Clip Fan"); await mock(p, items(6));
  await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200);
  await p.evaluate(() => { location.hash = "#/explore/door/create"; }); await p.waitForSelector('#view a[href="#/shorts"]', { state: "attached" }); await p.waitForTimeout(500);
  assert.match(await p.$eval('#view a[href="#/shorts"]', (a) => a.textContent), /Vidtik/);
  await viaMenu(p);
  if (SHOTS) await p.screenshot({ path: SHOTS + "/explore-clips-390-ltr.png" });
  const v = await axe(p); assert.deepEqual(v, [], v.join("\n"));
  await c.close();
});
