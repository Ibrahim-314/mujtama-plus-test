/* v2.206.0 «السوق M3 — السلة والدفع», PHONE ONLY (390×844, Arabic), light + dark, on a real server with the admin market demo seed.
 * Covers the M3 mockup: cart header (back · «السلة» + «٣ قطع من متجرين» · «المزيد»), no section tab strip; store groups with counted
 * nouns, one footer row (coupon link + store total); «التوصيل إلى» radio rows; Arabic digits in the summary; the bar with the total
 * and ONE primary «إتمام الشراء» (the page's own pay / clear buttons hidden) that opens the same checkout sheet, calmer; «المزيد»
 * (عناويني · أفرغ السلة); the empty state; the addresses page. MK_SHOTS=<dir> also saves light/dark phone screenshots. */
const test = require("node:test"), assert = require("node:assert"), path = require("node:path"), fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P; const errors = [];
const SHOTS = process.env.MK_SHOTS || "";
const H = { "Content-Type": "application/json", "X-Requested-With": "mujtama" };

const until = async (fn, arg, timeout = 15000) => { const end = Date.now() + timeout; for (;;) { const v = await P.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160)); await P.waitForTimeout(80); } };
const go = async (hash, ready) => { await P.evaluate((h) => { location.hash = h; }, hash); if (ready) await until(ready); await P.waitForTimeout(400); };
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png") }); };
const cartReady = () => !!document.querySelector(".m3c .m3-top") && !!document.querySelector("#view > .m3-bar b")?.textContent && !!document.querySelector(".m3c .mk5-apc .m3-rd");
const fill = () => P.evaluate(async (H) => {
  const ids = (await (await fetch("/api/market/listings?limit=50")).json()); const L = (ids.listings || ids.items || ids).map((x) => [x.id, x.title]);
  const pick = (re) => L.find((x) => re.test(x[1]))?.[0], v = async (id) => (await (await fetch("/api/market/v5/listing/" + id)).json()).variants || [];
  const post = (b) => fetch("/api/market/v5/cart", { method: "POST", headers: H, body: JSON.stringify(b) });
  const hp = pick(/سماعة لاسلكية/), ab = pick(/عباية/), lamp = pick(/مصباح/);
  await post({ listingId: hp, variantId: (await v(hp))[0]?.id, qty: 1 }); await post({ listingId: lamp, qty: 1 }); await post({ listingId: ab, variantId: (await v(ab))[1]?.id, qty: 1 });
}, H);

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e)));
  await onboard(P, S.base, "m3_admin", "مدير السوق");
  assert.equal(await P.evaluate(async (H) => (await fetch("/api/admin/market/demo", { method: "POST", headers: H, body: JSON.stringify({ action: "seed" }) })).status, H), 200, "admin demo seed");
  assert.equal(await P.evaluate(async (H) => (await fetch("/api/market/v5/addresses", { method: "POST", headers: H, body: JSON.stringify({ name: "إبراهيم", phone: "0551234567", city: "جدة", district: "الروضة", street: "شارع الأمير سلطان، مبنى ١٢", label: "البيت" }) })).status, H), 200, "address");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

for (const s of ["light", "dark"]) {
  test(`phone ${s}: cart — header, groups, one footer row, address radios, Arabic summary, the bar with ONE primary`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await fill();
    await go("#/home"); await go("#/market/cart", cartReady);
    await P.evaluate(() => scrollTo(0, 0)); await P.waitForTimeout(300);
    const r = await P.evaluate(() => {
      const vis = (n) => !!n && n.getBoundingClientRect().width > 0 && getComputedStyle(n).display !== "none";
      const pg = document.querySelector(".m3c"), bar = document.querySelector("#view > .m3-bar"), r = bar.getBoundingClientRect();
      return {
        back: pg.querySelector(".m3-top a.m3-ib")?.getAttribute("href"), title: pg.querySelector("#mk-h").firstChild.textContent.trim(), sub: pg.querySelector("#mk-h small")?.textContent.trim(),
        more: vis(pg.querySelector("#m3-more")), tabs: vis(pg.querySelector(".mk3-sub")),
        counts: [...pg.querySelectorAll(".mk5-cg > header .muted")].map((x) => x.textContent.trim()),
        coupon: pg.querySelector(".mk5-cgf summary")?.textContent.trim(),
        oneRow: [...pg.querySelectorAll(".mk5-cgf")].every((f) => { const a = f.querySelector("details")?.getBoundingClientRect(), b = f.querySelector(".mk5-cgt")?.getBoundingClientRect(); return a && b && Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < 12; }),
        vr: [...pg.querySelectorAll(".mk5-ci .vr")].map((x) => x.textContent.trim()),
        legend: pg.querySelector("#mk5-cap legend")?.textContent.trim(), radio: pg.querySelector(".mk5-apc[aria-checked=true] .m3-rd") != null,
        total: pg.querySelector(".mk5-csum .tot dd")?.textContent.trim(), western: /[0-9]/.test(pg.querySelector(".mk5-csum dl")?.textContent || "1"),
        barTotal: bar.querySelector("b").textContent.trim(), go: bar.querySelector("#m3-go")?.textContent.trim(), barBottom: Math.round(r.bottom), vh: innerHeight,
        pageBtns: vis(pg.querySelector("#mk5-pay")) || vis(pg.querySelector("#mk5-clr"))
      };
    });
    assert.equal(r.back, "#/market"); assert.equal(r.title, "السلة"); assert.equal(r.sub, "٣ قطع من متجرين");
    assert.ok(r.more, "«المزيد» in the header"); assert.equal(r.tabs, false, "no section tab strip");
    assert.deepEqual(r.counts, ["منتجان", "منتج واحد"], "counted nouns");
    assert.equal(r.coupon, "عندك كود خصم؟"); assert.ok(r.oneRow, "coupon link + store total on one row");
    assert.deepEqual(r.vr, ["أسود", "٥٤"], "options in Arabic digits");
    assert.equal(r.legend, "التوصيل إلى"); assert.ok(r.radio, "the chosen address shows a filled radio");
    assert.equal(r.western, false, "Arabic digits in the summary"); assert.equal(r.total, "٤٧٫١٢٥π");
    assert.equal(r.barTotal, r.total, "bar repeats the total"); assert.equal(r.go, "إتمام الشراء"); assert.ok(Math.abs(r.barBottom - r.vh) <= 1, "bar on the bottom edge");
    assert.equal(r.pageBtns, false, "the page's own pay / clear buttons are hidden (one primary)");
    assert.ok(await noHScroll(), "no horizontal scroll");
    await shot(`m3-cart-${s}`);
    await P.evaluate(() => scrollTo(0, document.querySelector("#mk5-cap").getBoundingClientRect().top + scrollY - 260)); await P.waitForTimeout(400);
    await shot(`m3-summary-${s}`);
  });

  test(`phone ${s}: «إتمام الشراء» opens the checkout sheet (Pi off: start disabled), «المزيد» → أفرغ السلة → empty state`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await go("#/home"); await go("#/market/cart", cartReady);
    await P.click("#m3-go"); await P.waitForSelector("#sheet .m3-co");
    await until(() => !/جارٍ التحقق/.test(document.querySelector("#mk5-con")?.textContent || "x"));
    const c = await P.evaluate(() => ({ rows: document.querySelectorAll(".m3-co .mk5-col li").length, start: document.querySelector("#mk5-cogo")?.disabled, bg: getComputedStyle(document.querySelector("#mk5-cogo")).backgroundImage, logo: getComputedStyle(document.querySelector("#mk5-cogo .pi-logo")).display, western: /[0-9]/.test(document.querySelector(".m3-co .mk5-col")?.textContent || "") }));
    assert.equal(c.rows, 3); assert.equal(c.start, true, "Pi off: nothing can be paid"); assert.equal(c.bg, "none", "solid, no gradient"); assert.equal(c.logo, "none"); assert.equal(c.western, false, "Arabic digits in the sheet");
    await P.waitForTimeout(700); await shot(`m3-pay-${s}`);
    await P.click("#mk5-cox"); await P.waitForTimeout(500);
    await P.click("#m3-more"); await P.waitForSelector(".m3-msh");
    assert.deepEqual(await P.evaluate(() => [...document.querySelectorAll(".m3-ml a, .m3-ml button")].map((x) => x.textContent.trim())), ["عناويني", "أفرغ السلة"]);
    await P.click(".m3-ml [data-k=clr]"); await P.waitForTimeout(500);
    await P.waitForSelector("#mk-cgo"); await P.click("#mk-cgo");
    await until(() => !!document.querySelector(".m3c .m3-empty"));
    const e = await P.evaluate(() => ({ t: document.querySelector(".m3-empty .empty-t")?.textContent.trim(), btn: document.querySelector(".m3-empty .btn")?.textContent.trim(), bar: !!document.querySelector("#view > .m3-bar") }));
    assert.equal(e.t, "سلتك فاضية"); assert.equal(e.btn, "تصفّح السوق"); assert.equal(e.bar, false, "no bar on an empty cart");
    await shot(`m3-empty-${s}`);
  });

  test(`phone ${s}: addresses page — quiet actions, delete in red, one solid save`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await go("#/home"); await go("#/market/addresses", () => !!document.querySelector(".mk5-adr .mk5-al li") && !!document.querySelector(".mk5-adr .mk5-af"));
    const a = await P.evaluate(() => { const d = document.querySelector(".mk5-adr [data-del]"), sv = document.querySelector(".mk5-adr .mk5-af button[type=submit]"), sum = document.querySelector(".mk5-adr .mk5-anew > summary"); return { delBg: getComputedStyle(d).backgroundColor, delColor: getComputedStyle(d).color, saveImg: getComputedStyle(sv).backgroundImage, saveW: Math.round(sv.getBoundingClientRect().width), sum: getComputedStyle(sum).display }; });
    assert.match(a.delBg, /rgba\(0, 0, 0, 0\)|transparent/, "delete has no fill"); assert.equal(a.saveImg, "none", "save is solid"); assert.ok(a.saveW > 300, "save spans the card"); assert.equal(a.sum, "none", "no repeated «عنوان جديد» in the add card");
    await shot(`m3-addresses-${s}`);
  });
}

test("no page errors", async () => { assert.deepEqual(errors, []); });
