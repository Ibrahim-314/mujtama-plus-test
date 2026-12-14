/* v2.205.0 «السوق M2 — صفحة المنتج», PHONE ONLY (390×844, Arabic), light + dark, on a real server with the admin market demo seed.
 * Covers the approved M2 mockup: gallery counter «١ من ٣» + thumbnails + zoom button in the photo, share · save · «المزيد» on top;
 * the viewer's thumbnail strip; the rating line (★ · «N تقييمات» · condition); «وفّر N٪»; colours as swatches (first in stock
 * picked), sizes as chips (sold-out disabled, Arabic digits); ONE assurance box of three rows; offer + price alert inside
 * «المزيد»; the tabs as a sticky section nav over stacked sections; seller card with one mark, three facts, two actions;
 * the bar with ONE primary «اشترِ الآن» and the cart as an icon. MK_SHOTS=<dir> also saves light/dark phone screenshots. */
const test = require("node:test"), assert = require("node:assert"), path = require("node:path"), fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, HP, AB; const errors = [];
const SHOTS = process.env.MK_SHOTS || "";

const until = async (fn, arg, timeout = 15000) => { const end = Date.now() + timeout; for (;;) { const v = await P.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160)); await P.waitForTimeout(80); } };
const go = async (hash, ready) => { await P.evaluate((h) => { location.hash = h; }, hash); if (ready) await until(ready); await P.waitForTimeout(400); };
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png") }); };
const ready = () => !!document.querySelector(".m2 .mk2-nav") && !!document.querySelector(".m2 .mk2-as") && !!document.querySelector("#mk-bar .mk2-buy") && !!document.querySelector(".m2 .mk2-facts");
const open = async (id) => { await go("#/home"); await go("#/market/item/" + id, ready); await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(300); };

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e)));
  await onboard(P, S.base, "m2_admin", "مدير السوق");
  const seed = await P.evaluate(async () => (await fetch("/api/admin/market/demo", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ action: "seed" }) })).status);
  assert.equal(seed, 200, "admin demo seed");
  const ids = await P.evaluate(async () => { const r = await (await fetch("/api/market/listings?limit=50")).json(); return (r.listings || r.items || r).map((x) => [x.id, x.title]); });
  HP = ids.find((x) => /سماعة لاسلكية/.test(x[1]))?.[0]; AB = ids.find((x) => /عباية/.test(x[1]))?.[0];
  assert.ok(HP && AB, "demo headphones + abaya");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

for (const s of ["light", "dark"]) {
  test(`phone ${s}: product top — gallery tools, counter, thumbnails, rating line, «وفّر», swatches, one primary`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await open(HP);
    const r = await P.evaluate(() => {
      const gal = document.querySelector("#mk-gal"), gt = document.querySelector(".mk2-gt"), vis = (n) => !!n && n.getBoundingClientRect().width > 0 && getComputedStyle(n).display !== "none";
      const tools = [...gt.children].filter(vis).sort((a, b) => b.getBoundingClientRect().left - a.getBoundingClientRect().left).map((n) => n.id);
      const bar = document.querySelector("#mk-bar"), btns = [...bar.querySelectorAll("button, a")].filter(vis);
      const buy = bar.querySelector(".mk2-buy"), cart = bar.querySelector(".mk2-cart");
      return {
        cnt: document.querySelector("#mk-gc")?.textContent.trim(), thumbs: document.querySelectorAll(".mk-thumbs button").length,
        zoomIn: gal.contains(document.querySelector("#mk-gzm")) && vis(document.querySelector("#mk-gzm")), tools,
        star: vis(document.querySelector(".mk2-meta .mk2-star")), stars5: !!document.querySelector(".mk2-meta .mk-stars"),
        reviews: document.querySelector(".mk2-meta .mk0-rlink")?.textContent.trim(), cond: document.querySelector(".mk2-meta .mk2-cond")?.textContent.trim(),
        off: document.querySelector(".mk3-price .mkk-off")?.textContent.trim(), sale: document.querySelector(".mk3-price .mk-sale-t")?.textContent.trim() || "",
        live: vis(document.querySelector("#mk5-live")),
        col: document.querySelector("#mk5-var")?.classList.contains("mk2-col"), sw: document.querySelectorAll("#mk5-var .mk2-sw").length,
        picked: document.querySelector("#mk5-var .mk5-vc[aria-checked=true] span")?.textContent.trim(), legend: document.querySelector("#mk5-vl")?.textContent.trim(),
        offerHidden: !vis(document.querySelector("#mp-offer")), watchHidden: !vis(document.querySelector("#mk5-watch")),
        primaries: btns.filter((b) => { const bg = getComputedStyle(b).backgroundColor; return bg === getComputedStyle(buy).backgroundColor && b !== cart; }).length,
        buyTxt: buy?.textContent.trim(), buyBg: getComputedStyle(buy).backgroundColor, cartLabel: cart?.getAttribute("aria-label"), cartW: Math.round(cart?.getBoundingClientRect().width || 0)
      };
    });
    assert.equal(r.cnt, "١ من ٣", "counter pill"); assert.equal(r.thumbs, 3, "three thumbnails");
    assert.ok(r.zoomIn, "zoom button sits in the photo");
    assert.deepEqual(r.tools, ["mk-share", "mp-save", "mk2-more"], "share · save · «المزيد» from the inline start: " + r.tools);
    assert.ok(r.star && !r.stars5, "one star, not five"); assert.equal(r.reviews, "٦ تقييمات", "counted noun"); assert.equal(r.cond, "مستعمل");
    assert.equal(r.off, "وفّر ١٥٪"); assert.ok(!/٤ ساعة|[٣-٩] ساعة\b/.test(r.sale), "Arabic plural in the countdown: " + r.sale);
    assert.equal(r.live, false, "no «يشاهدونه الآن» nudge");
    assert.ok(r.col && r.sw === 2, "colours as swatches"); assert.equal(r.picked, "أسود", "first colour in stock picked"); assert.equal(r.legend, "أسود");
    assert.ok(r.offerHidden && r.watchHidden, "offer + price alert live in «المزيد»");
    assert.equal(r.buyTxt, "اشترِ الآن"); assert.equal(r.primaries, 1, "ONE solid button in the bar");
    assert.notEqual(r.buyBg, "rgba(0, 0, 0, 0)", "«اشترِ الآن» is solid");
    assert.equal(r.cartLabel, "أضف للسلة"); assert.ok(r.cartW >= 44 && r.cartW <= 52, "cart is a 48px icon button");
    assert.ok(await noHScroll(), "no horizontal scroll");
    await shot(`m2-top-${s}`);
  });

  test(`phone ${s}: sizes as chips (sold-out disabled, Arabic digits)`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await open(AB);
    const r = await P.evaluate(() => ({ chips: document.querySelector("#mk5-var")?.classList.contains("mk2-chips"), labels: [...document.querySelectorAll("#mk5-var .mk5-vc > span")].map((x) => x.textContent.trim()), out: [...document.querySelectorAll("#mk5-var .mk5-vc[aria-disabled=true] > span")].map((x) => x.textContent.trim()), picked: document.querySelector("#mk5-vl")?.textContent.trim(), rate: document.querySelector(".mk2-meta")?.textContent.replace(/\s+/g, " ").trim() }));
    assert.ok(r.chips, "size chips"); assert.deepEqual(r.labels, ["٥٢", "٥٤", "٥٦", "٥٨"]); assert.deepEqual(r.out, ["٥٦"], "56 is sold out"); assert.equal(r.picked, "٥٢");
    assert.match(r.rate, /لا تقييمات بعد/, "no ratings line kept: " + r.rate);
    await P.evaluate(() => scrollTo(0, 520)); await P.waitForTimeout(300);
    await shot(`m2-size-${s}`);
  });

  test(`phone ${s}: details — assurance box, sticky section nav over stacked sections, seller facts`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await open(HP);
    const r = await P.evaluate(() => ({
      rows: [...document.querySelectorAll(".mk2-as > li")].map((li) => li.querySelector("b")?.textContent.trim()),
      polBtn: !!document.querySelector(".mk2-as .mk2-asb"),
      roles: [...document.querySelectorAll(".mk2-nav button")].map((b) => b.getAttribute("role")).filter(Boolean).length,
      hidden: [...document.querySelectorAll(".mk2-sec")].filter((p) => p.hidden).length, secs: document.querySelectorAll(".mk2-sec").length,
      heads: [...document.querySelectorAll(".mk2-ph")].map((x) => x.firstChild.textContent.trim()),
      facts: [...document.querySelectorAll(".mk2-facts dt")].map((x) => x.textContent.trim()),
      acts: [...document.querySelectorAll(".mk2-sa > *")].map((x) => x.textContent.trim()),
      badges: [...document.querySelectorAll(".mk0-sel .mk4-sbadges, .mk0-sel .mk6-trow, .mk0-sel .mk-trust-b")].filter((n) => getComputedStyle(n).display !== "none").length,
      selAfter: !!document.querySelector(".mk0-tsec + .mk0-sel")
    }));
    assert.deepEqual(r.rows, ["الشحن من جدة", "دفع آمن بالضمان", "النزاع والاسترجاع"]); assert.ok(r.polBtn, "the returns row opens the store policies");
    assert.equal(r.roles, 0, "a section nav, not tabs"); assert.equal(r.secs, 4); assert.equal(r.hidden, 0, "every section stays on the page");
    assert.deepEqual(r.heads, ["المواصفات", "التقييمات", "الأسئلة"]);
    assert.deepEqual(r.facts, ["التقييم", "التقييمات"]); // v2.208 M5-1: the sales count is hidden until M5-6 assert.deepEqual(r.acts, ["زيارة المتجر", "تابع المتجر"]);
    assert.equal(r.badges, 0, "no badge pile on the seller card"); assert.ok(r.selAfter, "seller card follows the details");
    // the nav jumps to a section and marks it; it stays at the top while reading
    await P.click(".mk2-nav button[aria-controls$='-r']"); await P.waitForTimeout(1100);
    const j = await P.evaluate(() => { const nav = document.querySelector(".mk2-nav").getBoundingClientRect(), sec = document.querySelector("#mk0-pt-p-r").getBoundingClientRect(); return { cur: document.querySelector(".mk2-nav [aria-current=true]")?.getAttribute("aria-controls"), navTop: Math.round(nav.top), gap: Math.round(sec.top - nav.bottom) }; });
    assert.equal(j.cur, "mk0-pt-p-r"); assert.ok(j.navTop <= 51, "nav pinned at the top: " + j.navTop); assert.ok(j.gap >= 0 && j.gap <= 24, "section right under the nav: " + j.gap);
    await shot(`m2-details-${s}`);
    // «N تقييمات» in the rating line goes to the reviews too (M0's shortcut, now a jump)
    await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(300); await P.click(".mk2-meta .mk0-rlink"); await P.waitForTimeout(1100);
    assert.equal(await P.evaluate(() => document.querySelector("#mk0-pt-p-r").hidden), false);
    assert.ok(await noHScroll(), "no horizontal scroll");
  });

  test(`phone ${s}: «المزيد» sheet and the viewer's thumbnails`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await open(HP);
    await P.click("#mk2-more"); await P.waitForSelector(".mk2-more");
    const m = await P.evaluate(() => ({ items: [...document.querySelectorAll(".mk2-ml button")].map((b) => b.textContent.trim()), focus: document.activeElement?.id, modal: document.querySelector(".mk2-more").getAttribute("aria-modal") }));
    assert.deepEqual(m.items.slice(0, 3), ["قدّم عرضاً", "نبّهني إذا نزل السعر", "اسأل البائع"]); assert.equal(m.items.at(-1), "أبلغ عن المنتج"); assert.ok(m.items.includes("انسخ رابط المنتج"));
    assert.equal(m.focus, "mk2-mt"); assert.equal(m.modal, "true");
    await shot(`m2-more-${s}`);
    await P.click(".mk2-ml [data-k=of]"); await until(() => !!document.querySelector("#mp-op")); // the offer sheet opens from the menu
    await P.keyboard.press("Escape"); await P.waitForTimeout(500);
    // the viewer: thumbnails, counter, a thumbnail jumps
    await P.click("#mk-gzm"); await P.waitForSelector("#mk-lb .mk2-lbt");
    const v1 = await P.evaluate(() => ({ n: document.querySelectorAll(".mk2-lbt button").length, c: document.querySelector(".mk2-lbn").textContent }));
    assert.equal(v1.n, 3); assert.equal(v1.c, "١ من ٣");
    await P.click(".mk2-lbt [data-i='2']"); await P.waitForTimeout(300);
    assert.equal(await P.evaluate(() => document.querySelector(".mk2-lbn").textContent), "٣ من ٣");
    assert.match(await P.getAttribute("#mk-lbi", "alt"), /طوق الرأس/);
    await shot(`m2-zoom-${s}`);
    await P.keyboard.press("Escape"); await P.waitForSelector("#mk-lb", { state: "detached" });
  });
}

test("no page errors", async () => { assert.deepEqual(errors, []); });
