/* global MPCollections */
/* v2.173 «استكشف — ملفات الأسبوع» (collections-ui.js + collections.css, the lazy sub-chunk «collections» of «explore») in a real
 * browser on the demo seed: the shelf below the discovery deck («ملفات الأسبوع», «العدد N», the week's range, «الأرشيف», tilted
 * covers with masthead / week / «جديد»·«لك» / «منتقى بعناية»·«جمعناه لك» stickers on a plank, the legend), a cover opens the reader
 * (#/explore/c/<id>: segments, close, title, «١ / ٦», cover + «كلمة المحرّر», story, pioneer spotlight, quote, photo, end), the page
 * turn by drag (RTL: rightwards; LTR: leftwards), keys and buttons, «تابع الملف» (toast, stored, a notification when stories are
 * added), «احفظ» → «محفوظاتي» in «أرشيف الأعداد» (by week / by topic), dark mode, reduced motion, English LTR and axe at 390. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S, W;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); W = require("../../server/services/explore-collections").weekOf(); });
test.after(async () => { await S.close(); });
const AR = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);

const axe = async (p, root = "#view") => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async (root) => (await window.axe.run(document.querySelector(root), { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")), root);
};
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced ? "reduce" : "no-preference", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "قارئة");
  const me = await p.evaluate(() => DB.me);
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  await S.app.ctx.db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ ...((await S.app.ctx.db.get("SELECT prefs FROM users WHERE id=$1", [me])).prefs || {}), onboarded: true, interests: ["pi", "learn"] }, me]);
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-disc", { timeout: 20000 });
  await p.evaluate(() => document.querySelector("#xb-mags").scrollIntoView({ block: "center" }));
  await p.waitForSelector("#xb-mags .mag", { timeout: 20000 }); await p.waitForTimeout(300);
  return { c, p, errors, me };
}
const pgc = (p) => p.textContent(".xr .pgc");
async function turn(p, dx) {
  const b = await p.$eval("#xr-book", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 + 60 }; });
  await p.mouse.move(b.x - dx / 2, b.y); await p.mouse.down(); await p.mouse.move(b.x, b.y + 4, { steps: 6 });
  const mid = await p.evaluate(() => [...document.querySelectorAll(".xr .pg")].map((x) => x.style.transform).find(Boolean) || "");
  await p.mouse.move(b.x + dx / 2, b.y + 6, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(900);
  return mid;
}

test("shelf: below the deck — issue, range, archive link, covers with their stickers (flat since v2.177), plank and legend", async () => {
  const { c, p, errors } = await open("xc_shelf");
  const r = await p.evaluate(() => {
    const kids = [...document.querySelector(".xb").children].map((e) => e.id || e.className.split(" ")[0]);
    const m = [...document.querySelectorAll("#xc-rail .mag")];
    return { kids, h: document.querySelector("#xc-h").textContent.trim(), sub: document.querySelector(".xc-sub").textContent.trim(), arch: document.querySelector("#xb-mags .xb-sh a").getAttribute("href"),
      ids: m.map((x) => x.dataset.id), mast: m.every((x) => x.querySelector(".mast").textContent === "ملف الأسبوع"), iss: m.map((x) => x.querySelector(".iss").textContent),
      tags: m.map((x) => x.querySelector(".tagst").textContent), cur: m.map((x) => x.querySelector(".curst").textContent.trim()), meta: m[1].querySelector(".mm").textContent,
      tilt: getComputedStyle(m[0]).transform !== "none", plank: !!document.querySelector("#xb-mags .plank"), legend: document.querySelector("#xb-mags .howm").textContent.replace(/\s+/g, " ").trim(),
      end: document.querySelector("#xc-rail .endc").getAttribute("href"), imgs: m.every((x) => /^\/assets\/explore\/img\//.test(x.querySelector("img").getAttribute("src"))) };
  });
  const iD = r.kids.indexOf("xb-disc"), iM = r.kids.indexOf("xb-mags");
  assert.ok(iD > 0 && iM === iD + 3, "v2.180: the shelf comes right after the deck and the topic rings: " + r.kids.join(","));
  assert.equal(r.h, "ملفات الأسبوع"); assert.equal(r.arch, "#/explore/archive"); assert.equal(r.end, "#/explore/archive");
  assert.ok(r.sub.startsWith(`العدد ${AR(W.issue)}`), r.sub); assert.match(r.sub, /– .* · ٤ ملفات جديدة$/);
  assert.deepEqual(r.ids, ["xc_demo_apps", "xc_demo_success", "xc_demo_guide", "xc_demo_kitchens"], "editorial first, then the auto collections of the reader's topics");
  assert.ok(r.mast); assert.ok(r.iss.every((t) => t === "أسبوع" + AR(W.issue)), r.iss.join());
  assert.deepEqual(r.tags, ["جديد", "جديد", "لك", "جديد"], "«لك» on an auto collection of a liked topic");
  assert.deepEqual(r.cur, ["منتقى بعناية", "منتقى بعناية", "جمعناه لك", "جمعناه لك"]);
  assert.match(r.meta, /٤ قصص/); assert.ok(!r.tilt, "v2.177: flat covers in the feed (no tilt)"); assert.ok(r.plank); assert.ok(r.imgs);
  assert.equal(r.legend.replace(/\s+/g, ""), "منتقىبعنايةمنالمحرّرينجمعناهلكمناهتماماتك");
  const v = await axe(p, "#xb-mags"); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("reader: a cover opens it; drag (RTL rightwards), keys and taps turn pages; the six page kinds; follow, save, archive", async () => {
  const { c, p, errors, me } = await open("xc_reader");
  await p.click('#xc-rail .mag[data-id="xc_demo_success"]');
  await p.waitForSelector(".xr .pg .c-cov", { timeout: 20000 });
  assert.equal(await p.evaluate(() => location.hash), "#/explore/c/xc_demo_success");
  const r = await p.evaluate(() => ({ segs: document.querySelectorAll(".xr .psegs i").length, on: document.querySelectorAll(".xr .psegs i.on").length, title: document.querySelector(".xr .rt b").textContent, sub: document.querySelector(".xr .rt small").textContent,
    pages: [...document.querySelectorAll(".xr .pg > .chp")].map((x) => x.className.split(" ")[1]), ed: document.querySelector(".c-cov .ednote b").textContent, edBy: document.querySelector(".c-cov .ednote small").textContent,
    mast: document.querySelector(".c-cov .mst").textContent, nav: getComputedStyle(document.querySelector(".bottomnav")).display, close: document.querySelector("#xr-x").getAttribute("aria-label") }));
  assert.equal(r.segs, 6); assert.equal(r.on, 1); assert.equal(r.title, "قصص نجاح من الرواد"); assert.equal(r.sub, `ملف الأسبوع · العدد ${AR(W.issue)}`);
  assert.deepEqual(r.pages, ["c-cov", "c-story", "c-spot", "c-quote", "c-photo", "c-end"]);
  assert.equal(r.ed, "كلمة المحرّر"); assert.match(r.edBy, /هيا الزهراني · محرّرة مجتمع بلس/); assert.match(r.mast, /ملف الأسبوع.*العدد/);
  assert.equal(r.nav, "none", "full screen"); assert.equal(r.close, "إغلاق الملف");
  assert.equal(await pgc(p), "١ / ٦");
  // drag the free edge rightwards: the page follows the finger, then turns
  const mid = await turn(p, 280);
  assert.match(mid, /rotateY\(-/, "the page lifts with the finger"); assert.equal(await pgc(p), "٢ / ٦");
  assert.ok(await p.evaluate(() => document.querySelectorAll(".xr .pg")[0].classList.contains("turned")));
  assert.match(await p.textContent(".xr .pg:nth-child(2) .chlab"), /الفصل ١ · قصة/);
  await turn(p, -280); assert.equal(await pgc(p), "١ / ٦", "dragging leftwards turns back");
  await p.focus("#xr-book"); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(300); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(800);
  assert.equal(await pgc(p), "٣ / ٦", "← is forward in Arabic");
  const sp = await p.evaluate(() => { const s = document.querySelector(".xr .pg:nth-child(3)"); return { st: s.querySelector(".sst").textContent, facts: [...s.querySelectorAll(".facts span")].map((x) => x.textContent), fol: s.querySelector(".sfol").textContent.trim(), hidden: s.getAttribute("aria-hidden") }; });
  assert.equal(sp.st, "رائدة الأسبوع"); assert.deepEqual(sp.facts, ["٣سنوات", "١٢٠+طلب شهرياً", "٤٫٨ ألفمتابع"]); assert.equal(sp.fol, "تابِع لمى"); assert.equal(sp.hidden, "false");
  await p.click(".xr .pg:nth-child(3) .sfol"); await p.waitForFunction(() => document.querySelector(".xr .pg:nth-child(3) .sfol").getAttribute("aria-pressed") === "true");
  assert.ok(await p.evaluate(() => !!S.follows(DB.me, "u_demo0102")), "following the pioneer for real");
  await p.keyboard.press("End"); await p.waitForTimeout(800); assert.equal(await pgc(p), "٦ / ٦");
  assert.match(await p.textContent(".xr .c-end"), /خلّصت الملف![\s\S]*الملف التالي/);
  await p.keyboard.press("Home"); await p.waitForTimeout(800); assert.equal(await pgc(p), "١ / ٦");
  // a tap on the reading side (left in Arabic) turns forward
  const bb = await p.$eval("#xr-book", (e) => { const q = e.getBoundingClientRect(); return { x: q.x + 30, y: q.y + q.height / 2 }; }); await p.mouse.click(bb.x, bb.y); await p.waitForTimeout(800);
  assert.equal(await pgc(p), "٢ / ٦");
  // تابع الملف → toast, stored; a story added by the editors notifies
  await p.click('.xr [data-act="follow"]'); await p.waitForSelector(".xr .ptoast.show");
  assert.match(await p.textContent(".xr .ptoast"), /تابعت الملف!.*نخبرك أول ما تنضاف قصة جديدة لـ«قصص نجاح من الرواد»/);
  assert.equal(await p.getAttribute('.xr [data-act="follow"]', "aria-pressed"), "true");
  assert.ok(await S.app.ctx.db.get("SELECT 1 x FROM explore_collection_follows WHERE user_id=$1 AND collection_id='xc_demo_success'", [me]));
  const staff = await S.app.ctx.db.get("SELECT * FROM users WHERE role='admin' LIMIT 1") || { id: me, role: "admin" };
  const cur = await S.app.ctx.db.all("SELECT type, ref, data FROM explore_collection_chapters WHERE collection_id='xc_demo_success' ORDER BY idx");
  await S.app.ctx.services.exploreCollections.save({ ...staff, role: "admin" }, "xc_demo_success", { chapters: [...cur.map((x) => ({ type: x.type, ref: x.ref, data: typeof x.data === "string" ? JSON.parse(x.data) : x.data })), { type: "story", ref: "p10", data: {} }] });
  assert.ok(await S.app.ctx.db.get("SELECT 1 x FROM notifications WHERE user_id=$1 AND kind='collection_update' AND ref='xc_demo_success'", [me]), "followers are notified");
  await S.app.ctx.services.exploreCollections.save({ ...staff, role: "admin" }, "xc_demo_success", { chapters: cur.map((x) => ({ type: x.type, ref: x.ref, data: typeof x.data === "string" ? JSON.parse(x.data) : x.data })) }); // as the design again for the next tests
  // احفظ → «محفوظاتي»
  await p.click('.xr [data-act="save"]'); await p.waitForFunction(() => document.querySelector('.xr [data-act="save"]').getAttribute("aria-pressed") === "true");
  assert.equal((await p.textContent('.xr [data-act="save"]')).trim(), "محفوظ");
  let v = await axe(p, ".xr"); assert.deepEqual(v, [], v.join("\n"));
  await p.click("#xr-x"); await p.waitForSelector(".xb #xb-mags", { timeout: 20000 });
  assert.match(await p.evaluate(() => location.hash), /^#\/explore$/);
  // the archive: by week, by topic, my saved
  await p.waitForSelector("#xb-mags .xb-sh a"); await p.click("#xb-mags .xb-sh a"); await p.waitForSelector(".xa .wgrid .mag");
  const a = await p.evaluate(() => ({ h: document.querySelector(".xa h1").textContent.trim(), seg: [...document.querySelectorAll(".xa .seg2 a")].map((x) => x.textContent), on: document.querySelector(".xa .seg2 a.on").textContent,
    weeks: [...document.querySelectorAll(".xa .wkh h2")].map((x) => x.textContent), counts: [...document.querySelectorAll(".xa .wgrid")].map((g) => g.children.length), range: document.querySelector(".xa .wkh small").textContent }));
  assert.equal(a.h, "أرشيف الأعداد"); assert.deepEqual(a.seg, ["حسب الأسبوع", "حسب الموضوع", "محفوظاتي"]); assert.equal(a.on, "حسب الأسبوع");
  assert.deepEqual(a.weeks, [1, 2, 3].map((k) => "العدد " + AR(W.issue - k))); assert.deepEqual(a.counts, [3, 3, 3]); assert.match(a.range, /^[٠-٩]+ – [٠-٩]+ \S+$|^[٠-٩]+ \S+ – [٠-٩]+ \S+$/);
  v = await axe(p, ".xa"); assert.deepEqual(v, [], v.join("\n"));
  await p.click('.xa .seg2 a[href$="by=topic"]'); await p.waitForFunction(() => document.querySelector(".xa .seg2 a.on")?.textContent === "حسب الموضوع" && document.querySelector(".xa .wgrid"));
  assert.ok((await p.$$eval(".xa .wkh h2", (x) => x.map((e) => e.textContent))).includes("مطابخ منزلية"), "grouped by topic");
  await p.click('.xa .seg2 a[href$="by=saved"]'); await p.waitForFunction(() => document.querySelector(".xa .seg2 a.on")?.textContent === "محفوظاتي" && document.querySelector(".xa .wgrid"));
  assert.deepEqual(await p.$$eval(".xa .wgrid .mag", (x) => x.map((e) => e.dataset.id)), ["xc_demo_success"], "«محفوظاتي» holds the saved collection");
  assert.deepEqual(errors, []); await c.close();
});

test("dark mode + reduced motion: still pages that turn without the animation, AA contrast", async () => {
  const { c, p, errors } = await open("xc_dark", { dark: true, reduced: true });
  let v = await axe(p, "#xb-mags"); assert.deepEqual(v, [], v.join("\n"));
  await p.click('#xc-rail .mag[data-id="xc_demo_success"]'); await p.waitForSelector(".xr .pg .c-cov");
  assert.equal(await p.evaluate(() => !!document.querySelector(".xc-fly")), false, "no flying cover");
  const r = await p.evaluate(() => ({ still: document.querySelector(".xr").classList.contains("still"), card: getComputedStyle(document.querySelector(".c-cov .ednote")).backgroundColor }));
  assert.ok(r.still); assert.notEqual(r.card, "rgb(255, 255, 255)", "the editor's note is a dark card");
  await p.focus("#xr-book"); await p.keyboard.press("PageDown");
  const t = await p.evaluate(() => { const g = document.querySelectorAll(".xr .pg")[0]; return { dur: getComputedStyle(g).transitionDuration, tf: getComputedStyle(g).transform, moving: document.getAnimations().filter((a) => a.playState === "running" && document.querySelector(".xr")?.contains(a.effect?.target)).length }; });
  assert.equal(await pgc(p), "٢ / ٦"); assert.match(t.dur, /^0s/); assert.equal(t.tf, "none", "no page-turn"); assert.equal(t.moving, 0);
  await turn(p, 280); assert.equal(await pgc(p), "٣ / ٦", "dragging still turns the page");
  v = await axe(p, ".xr"); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => { location.hash = "#/explore/archive"; }); await p.waitForSelector(".xa .wgrid .mag");
  v = await axe(p, ".xa"); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("English (LTR, Latin digits): the shelf, the reader turning leftwards, the archive", async () => {
  const { c, p, errors } = await open("xc_en", { en: true });
  const r = await p.evaluate(() => ({ h: document.querySelector("#xc-h").textContent.trim(), sub: document.querySelector(".xc-sub").textContent.trim(), tags: [...document.querySelectorAll("#xc-rail .tagst")].map((x) => x.textContent), legend: document.querySelector("#xb-mags .howm").textContent }));
  assert.equal(r.h, "Weekly picks"); assert.ok(r.sub.startsWith(`Issue ${W.issue}`), r.sub); assert.match(r.sub, /4 new collections$/);
  assert.deepEqual(r.tags, ["New", "New", "For you", "New"]); assert.doesNotMatch(r.legend, /[\u0600-\u06FF]/);
  await p.evaluate(() => { location.hash = "#/explore/c/xc_demo_success"; }); await p.waitForSelector(".xr .pg .c-cov");
  assert.equal(await pgc(p), "1 / 6"); assert.equal(await p.textContent(".xr .rt b"), "Pioneer success stories");
  assert.match(await p.textContent(".c-cov .mm"), /4 stories.*10 min.*readers/);
  await turn(p, -280); assert.equal(await pgc(p), "2 / 6", "in English the free edge is dragged leftwards");
  await p.focus("#xr-book"); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(800); assert.equal(await pgc(p), "3 / 6");
  assert.match(await p.textContent(".xr .pg:nth-child(3) .facts"), /3years120\+orders a month4\.8Kfollowers/);
  const v = await axe(p, ".xr"); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => { location.hash = "#/explore/archive"; }); await p.waitForSelector(".xa .wgrid .mag");
  assert.equal((await p.textContent(".xa h1")).trim(), "Issue archive"); assert.equal(await p.textContent(".xa .wkh h2"), `Issue ${W.issue - 1}`);
  assert.equal(typeof (await p.evaluate(() => typeof MPCollections)), "string");
  assert.deepEqual(errors, []); await c.close();
});
