/* v2.207.0 «السوق M4 — الطلبات والتتبع», PHONE ONLY (390×844, Arabic), light + dark, real server + admin market demo seed.
 * Orders list: back arrow · «طلباتي» · «المزيد» (links + admin demo tools), no tab strip / quick tiles / promo cards, cards split
 * into «جارية» / «سابقة» with a short status chip and Arabic-digit price, short dates; order page: one date format, Arabic amounts.
 * MK_SHOTS=<dir> also saves light/dark phone screenshots. */
const test = require("node:test"), assert = require("node:assert"), path = require("node:path"), fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, OID; const errors = [];
const SHOTS = process.env.MK_SHOTS || "";
const H = { "Content-Type": "application/json", "X-Requested-With": "mujtama" };
const until = async (fn, arg, timeout = 15000) => { const end = Date.now() + timeout; for (;;) { const v = await P.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160)); await P.waitForTimeout(80); } };
const go = async (hash, ready) => { await P.evaluate((h) => { location.hash = h; }, hash); if (ready) await until(ready); await P.waitForTimeout(400); };
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png") }); };

test.before(async () => {
  ensureBuild(); S = await startStack(); ctx = await S.browser.newContext(MOBILE); P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e)));
  await onboard(P, S.base, "m4_admin", "مدير السوق");
  assert.equal(await P.evaluate(async (H) => (await fetch("/api/admin/market/demo", { method: "POST", headers: H, body: JSON.stringify({ action: "seed" }) })).status, H), 200);
  OID = await P.evaluate(async () => { const x = await (await fetch("/api/me/market/orders?role=buyer")).json(); return (x.items || x.orders || x).find((o) => o.status === "shipped")?.id; });
  assert.ok(OID, "a shipped demo order");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

for (const s of ["light", "dark"]) {
  test(`phone ${s}: orders list — one header, segmented tabs, «جارية» / «سابقة» cards, short chips + dates, Arabic prices`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await go("#/home"); await go("#/market/orders", () => !!document.querySelector(".m4l .m4-list .m4-oc"));
    const r = await P.evaluate(() => {
      const vis = (n) => !!n && n.getBoundingClientRect().width > 0 && getComputedStyle(n).display !== "none";
      const pg = document.querySelector(".m4l");
      return {
        title: pg.querySelector("#mk-h").textContent.trim(), back: pg.querySelector(".m4-top a")?.getAttribute("href"), more: vis(pg.querySelector("#m4-more")),
        clutter: [".mk3-sub", ".mk-quick", "#mk-demo", ".mk-adv-entry"].filter((q) => vis(pg.querySelector(q))),
        heads: [...pg.querySelectorAll(".m4-sh h3")].map((x) => x.textContent.trim()),
        chips: [...pg.querySelectorAll(".m4-oc .m4-chip")].map((x) => x.textContent.trim()),
        prices: [...pg.querySelectorAll(".m4-oc .m4-p")].map((x) => x.textContent.trim()),
        dates: [...pg.querySelectorAll(".m4-oc .mk4-meta time")].map((x) => x.textContent.trim()),
        moreHit: (() => { const b = pg.querySelector("#m4-more").getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest("#m4-more") != null; })()
      };
    });
    assert.equal(r.title, "طلباتي"); assert.equal(r.back, "#/market"); assert.ok(r.more && r.moreHit, "«المزيد» visible and tappable");
    assert.deepEqual(r.clutter, [], "no tab strip, quick tiles or promo cards");
    assert.deepEqual(r.heads, ["جارية", "سابقة"]);
    assert.deepEqual(r.chips, ["بانتظار الشحن", "في الطريق", "مكتمل"]);
    assert.ok(r.prices.every((p) => /^[٠-٩٫]+π$/.test(p)), "Arabic-digit prices: " + r.prices);
    assert.ok(r.dates.every((d) => !/،|[0-9]/.test(d)), "short dates, no time: " + r.dates);
    await shot(`m4-orders-${s}`);
    await P.click("#m4-more"); await P.waitForSelector(".m3-msh");
    const items = await P.evaluate(() => [...document.querySelectorAll(".m3-ml a, .m3-ml button")].map((x) => x.textContent.trim()));
    assert.deepEqual(items.slice(0, 5), ["العروض", "المفضلة", "متجري", "مساعد الشراء", "مستشار المتجر"]);
    assert.ok(items.includes("عبّئ السوق"), "admin demo tools live in «المزيد»");
    await shot(`m4-more-${s}`);
    await P.keyboard.press("Escape"); await P.waitForTimeout(400);
  });

  test(`phone ${s}: order page — one date format, Arabic amounts, ONE primary`, async () => {
    await P.emulateMedia({ colorScheme: s });
    await go("#/home"); await go("#/market/orders/" + OID, () => !!document.querySelector(".m4o .mk0-meta time"));
    const r = await P.evaluate(() => ({ date: document.querySelector(".m4o .mk0-meta time").textContent.trim(), western: [...document.querySelectorAll(".m4o bdi.mk-n")].some((b) => /[0-9]/.test(b.textContent)), pri: document.querySelectorAll("#mk0-obar .mk0-pri > *").length }));
    assert.match(r.date, /^[٠-٩]+ \S+ [٠-٩]{4}$/, "«١٢ ديسمبر ٢٠٢٦»: " + r.date); assert.equal(r.western, false); assert.equal(r.pri, 1);
    await shot(`m4-order-${s}`);
  });
}
test("no page errors", async () => { assert.deepEqual(errors, []); });
