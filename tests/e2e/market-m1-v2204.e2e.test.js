/* v2.204.0 «السوق M1 — الاكتشاف», PHONE ONLY (390×844, Arabic), light + dark, on a real server with the admin market demo seed.
 * Covers the approved M1 mockup: one header row (title · طلباتي · المحفوظات · السلة) instead of the tab strip, a sticky search,
 * «الكل» first in the categories (no الكل/ملموس/رقمي strip on the page), a swipe-only banner (no pause button, nothing auto-moves),
 * ONE countdown for «عروض اليوم» (no chip per card), no «وصل حديثاً» / «الأكثر مبيعاً» rails, cards with at most ONE badge and the
 * discount said once beside the price, no floating assistant on the market home; results: back arrow, filter chip with a count,
 * sort picker, removable chips; the filter bottom sheet (dialog, focus in / Esc / focus back, filters apply live).
 * MK_SHOTS=<dir> also saves light/dark phone screenshots. */
const test = require("node:test"), assert = require("node:assert"), path = require("node:path"), fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P; const errors = [];
const SHOTS = process.env.MK_SHOTS || "";

const until = async (fn, arg, timeout = 15000) => { const end = Date.now() + timeout; for (;;) { const v = await P.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160)); await P.waitForTimeout(80); } };
const go = async (hash, ready) => { await P.evaluate((h) => { location.hash = h; }, hash); if (ready) await until(ready); await P.waitForTimeout(300); };
const visible = (sel) => P.evaluate((s) => [...document.querySelectorAll(s)].some((n) => { const r = n.getBoundingClientRect(), cs = getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden"; }), sel);
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png") }); };
const homeReady = () => !!document.querySelector(".m1 .mk1-top") && !!document.querySelector("#mk-grid .pc") && !document.querySelector(".m1.is-browse") && !!document.querySelector("#mk-hx .mk3-deals, #mk-hx .mk3-sec");

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e)));
  await onboard(P, S.base, "m1_admin", "مدير السوق");
  const seed = await P.evaluate(async () => (await fetch("/api/admin/market/demo", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ action: "seed" }) })).status);
  assert.equal(seed, 200, "admin demo seed");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

for (const s of ["light", "dark"]) {
  test(`phone ${s}: market home — one header row, sticky search, «الكل» first, no tab strip / type strip / floating assistant`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await go("#/home"); await go("#/market", homeReady);
    await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(400);
    const r = await P.evaluate(() => {
      const top = document.querySelector(".mk1-top"), ic = top.querySelector(".mk1-ic");
      return {
        links: [...ic.querySelectorAll("a")].map((a) => a.getAttribute("href")),
        labels: [...ic.querySelectorAll("a")].map((a) => a.getAttribute("aria-label")),
        sub: !!document.querySelector(".m1 .mk3-sub"),
        segOnPage: !!document.querySelector(".mk-page [data-mk-seg]"),
        firstCat: document.querySelector(".mk3-cats li:first-child button")?.dataset.mkCat,
        firstPressed: document.querySelector(".mk3-cats li:first-child button")?.getAttribute("aria-pressed"),
        sticky: getComputedStyle(document.querySelector(".mk1-sw")).position,
        sheetHidden: document.querySelector("#mk-fd").hidden,
      };
    });
    assert.deepEqual(r.links.slice(0, 2), ["#/market/orders", "#/market/saved"], "orders + saved in the header");
    assert.ok(r.links.includes("#/market/cart"), "cart in the header: " + r.links);
    assert.ok(r.labels.every(Boolean), "every header icon is labelled");
    assert.equal(r.sub, false, "no tab strip on the market home");
    assert.equal(r.segOnPage, false, "الكل/ملموس/رقمي lives in the filter sheet, not on the page");
    assert.equal(r.firstCat, ""); assert.equal(r.firstPressed, "true", "«الكل» first and selected");
    assert.equal(r.sticky, "sticky", "the search stays at the top");
    assert.equal(r.sheetHidden, true, "filter sheet closed");
    assert.equal(await visible(".pl-fab"), false, "no floating assistant over the cards");
    assert.ok(await noHScroll(), "no horizontal scroll");
    await shot(`m1-home-${s}`);
  });

  test(`phone ${s}: home sections — swipe-only banner, ONE countdown, no repeated rails, cards with ONE badge and the discount once`, async () => {
    const r = await P.evaluate(() => ({
      pause: !!document.querySelector("#mk5-pp"),
      timers: document.querySelectorAll("#mk-hx [role=timer]").length,
      chipPerCard: document.querySelectorAll(".mk5-dl").length,
      fresh: !!document.querySelector("#mk5-nh"), best: !!document.querySelector("#mk-bh"),
      maxBadges: Math.max(0, ...[...document.querySelectorAll(".m1 .pc")].map((c) => c.querySelectorAll(".pc-badge").length)),
      dealBadge: document.querySelectorAll(".m1 .pc .pc-badge.deal").length,
      offs: [...document.querySelectorAll(".m1 .pc")].filter((c) => c.querySelector(".price s")).map((c) => !!c.querySelector(".pc-off")),
      metaLines: Math.max(0, ...[...document.querySelectorAll("#mk-grid .pc")].map((c) => c.querySelectorAll(".pc-r, .pc-hint").length)),
      allTitle: document.querySelector("#mk-rh")?.textContent.trim(),
      sortChips: document.querySelectorAll("#mk-chips [data-mk-sq]").length,
      sell: document.querySelector(".mk3-sell a")?.getAttribute("href"),
    }));
    assert.equal(r.pause, false, "no pause button: the banner never moves on its own");
    assert.ok(r.timers <= 1, "one countdown for the deals section: " + r.timers);
    assert.equal(r.chipPerCard, 0, "no countdown chip on every card");
    assert.equal(r.fresh, false, "«وصل حديثاً» is the «الأحدث» sort now");
    assert.equal(r.best, false, "«الأكثر مبيعاً» is a sort now");
    assert.ok(r.maxBadges <= 1, "at most one badge per card");
    assert.equal(r.dealBadge, 0, "the discount is not a badge");
    assert.ok(r.offs.length && r.offs.every(Boolean), "a struck price always comes with «وفّر …٪»");
    assert.equal(r.metaLines, 1, "one meta line per card (rating, else delivery)");
    assert.equal(r.allTitle, "كل المنتجات"); assert.ok(r.sortChips >= 4, "sort chips under «كل المنتجات»");
    assert.equal(r.sell, "#/market/sell", "the sell card ends the page");
  });

  test(`phone ${s}: results + filter sheet — back arrow, filter count, live filters, Esc returns focus`, async () => {
    await P.click(".mk3-cat.c-home");
    await until(() => !!document.querySelector(".m1.is-browse") && !!document.querySelector("#mk-fc"));
    assert.equal(await visible("#mk-bk"), true, "back arrow in results");
    assert.equal(await visible(".mk1-top"), false, "the header row gives way to the results bar");
    await P.click("#mk-fc");
    await until(() => !document.querySelector("#mk-fd").hidden);
    await P.waitForTimeout(350); // the sheet's slide-up
    const d = await P.evaluate(() => { const sh = document.querySelector(".mk1-sheet"), r = sh.getBoundingClientRect(); return { role: sh.getAttribute("role"), modal: sh.getAttribute("aria-modal"), bottom: Math.round(r.bottom), vh: innerHeight, focusIn: sh.contains(document.activeElement), lock: document.documentElement.classList.contains("mk1-lock") }; });
    assert.equal(d.role, "dialog"); assert.equal(d.modal, "true");
    assert.ok(Math.abs(d.bottom - d.vh) <= 1, "sheet sits on the bottom edge");
    assert.ok(d.focusIn, "focus moved into the sheet"); assert.ok(d.lock, "page behind does not scroll");
    const [resp] = await Promise.all([P.waitForResponse((x) => /\/api\/market\/listings\?.*condition=new/.test(x.url())), P.click("[data-mk-cnd=new]")]);
    assert.ok(resp.ok(), "condition filter applied live");
    await until(() => /اعرض/.test(document.querySelector("#mk-fgo").textContent));
    await shot(`m1-filter-${s}`);
    await P.keyboard.press("Escape");
    await until(() => document.querySelector("#mk-fd").hidden);
    assert.equal(await P.evaluate(() => document.activeElement?.id), "mk-fc", "focus back on the filter chip");
    const c = await P.evaluate(() => ({ n: document.querySelector("#mk-fc .n")?.textContent, rm: [...document.querySelectorAll("#mk-chips [data-mk-rm]")].map((b) => b.dataset.mkRm), lock: document.documentElement.classList.contains("mk1-lock") }));
    assert.equal(c.n, "١", "one active filter (the category is its own chip)");
    assert.ok(c.rm.includes("category") && c.rm.includes("condition"), "removable chips: " + c.rm);
    assert.equal(c.lock, false);
    assert.ok(await noHScroll());
    await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(200);
    await shot(`m1-results-${s}`);
    await P.click("#mk-bk");
    await until(() => !document.querySelector(".m1.is-browse"));
  });
}

test("leaving the market restores the floating assistant rule; no page errors", async () => {
  await go("#/home", () => !document.body.classList.contains("mk1-home"));
  assert.deepEqual(errors, []);
});
