/* global MPMarketM0 */
/* v2.203.0 «السوق M0 — الأساس», PHONE ONLY (390×844, Arabic), light + dark, on a real server with the admin market demo seed.
 * Covers: ONE market stylesheet after market.css (market-kit.css = sub-chunk mk5; no per-version market CSS left), the kit parts
 * (MPMarketM0.kit: card with ONE badge, price with discount, stars, three button weights, stepper, skeleton, placeholder), and the
 * overlap fix: no app bottom nav / floating buttons on product, cart, addresses and order (the sticky bar owns the bottom edge),
 * no floating assistant on the store, and no horizontal scroll. MK_SHOTS=<dir> also saves light/dark phone screenshots. */
const test = require("node:test"), assert = require("node:assert"), path = require("node:path"), fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, PID, OID; const errors = [];
const SHOTS = process.env.MK_SHOTS || "";

const until = async (fn, arg, timeout = 15000) => { const end = Date.now() + timeout; for (;;) { const v = await P.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160)); await P.waitForTimeout(80); } };
const go = async (hash, ready) => { await P.evaluate((h) => { location.hash = h; }, hash); if (ready) await until(ready); await P.waitForTimeout(250); };
const visible = (sel) => P.evaluate((s) => [...document.querySelectorAll(s)].some((n) => { const r = n.getBoundingClientRect(), cs = getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden"; }), sel);
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const scheme = (s) => P.emulateMedia({ colorScheme: s }); // the app follows the system theme by default
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png") }); };

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e)));
  await onboard(P, S.base, "m0_admin", "مدير السوق"); // the first account is the admin
  const seed = await P.evaluate(async () => (await fetch("/api/admin/market/demo", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ action: "seed" }) })).status);
  assert.equal(seed, 200, "admin demo seed");
  const ids = await P.evaluate(async () => { const h = { "X-Requested-With": "mujtama" }; const g = await (await fetch("/api/market/listings", { headers: h })).json(); const o = await (await fetch("/api/me/market/orders?role=buyer", { headers: h })).json(); const L = (g.items || []).find((c) => c.seller?.handle === "demo_yousef" && c.kind !== "digital") || g.items[0]; const os = o.items || o.orders || []; return { pid: L.id, oid: (os.find((x) => x.status === "shipped") || os[0])?.id }; });
  PID = ids.pid; OID = ids.oid;
  assert.ok(PID && OID, "demo listing + order");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("one market stylesheet: market-kit.css (sub-chunk mk5) after market.css; no per-version market CSS", async () => {
  await go("#/market", () => !!document.querySelector(".mk-page"));
  await until(() => !!window.MPMarketM0);
  const css = await P.evaluate(() => [...document.styleSheets].map((s) => s.href || "").filter((h) => /chunk-(market|mk\d)/.test(h)).map((h) => h.split("/").pop().replace(/-[\w-]{8}\.css$/, "")));
  const got = [...new Set(css)];
  assert.ok(got.includes("chunk-market") && got.includes("chunk-mk5"), "the base + the kit sheet: " + css);
  // v2.205+: the kit sheet sits at its 16 KB br ceiling, so each later phase (M2 product, M3 cart, M4 orders, M5 store) brings one sheet of its own
  assert.ok(got.every((n) => ["chunk-market", "chunk-mk5", "chunk-mk2", "chunk-mk3", "chunk-mk4", "chunk-mkst"].includes(n)), "no per-version market CSS beyond the phase sheets: " + css);
  const dist = fs.readdirSync(path.join(__dirname, "..", "..", "dist", "assets"));
  assert.ok(!dist.some((f) => /^chunk-mk[06]-.*\.css$/.test(f)), "mk0 / mk6 carry no stylesheet of their own");
  for (const f of ["market-v5.css", "market-v6.css", "mk-kit.css", "market-m0.css"]) assert.ok(!fs.existsSync(path.join(__dirname, "..", "..", f)), f + " merged into market-kit.css");
});

test("kit parts: card (ONE badge, 1:1 media, placeholder), price + discount, stars, buttons, stepper, skeleton", async () => {
  const r = await P.evaluate(() => {
    const k = MPMarketM0.kit, box = document.createElement("div"); box.className = "m0"; document.querySelector(".mk-page").append(box);
    box.innerHTML = `<ul class="mkk-pcs">${k.card({ id: "x1", title: "منتج بدون صورة وبخصم", price: 8, wasPrice: 10, kind: "digital", status: "active", seller: { rating: { avg: 4.4, count: 7 } } })}${k.skel(1)}</ul>${k.btn("أضف للسلة")}${k.btn("اشترِ الآن", { tone: "sec" })}${k.btn("المزيد", { tone: "txt" })}${k.steps([["a", "مدفوع", "wallet"], ["b", "تجهيز", "box"], ["c", "شُحن", "truck"], ["d", "وصل", "check"]], 2)}`;
    const card = box.querySelector(".mkk-pc:not(.sk)"), m = card.querySelector(".m").getBoundingClientRect();
    const bg = (s) => getComputedStyle(box.querySelector(s)).backgroundColor;
    const out = { badges: card.querySelectorAll(".mkk-badge").length, badge: card.querySelector(".mkk-badge").textContent, ph: !!card.querySelector(".mkk-ph"), square: Math.abs(m.width - m.height) < 1.5, off: card.querySelector(".mkk-off")?.textContent, stars: card.querySelector(".mkk-stars").getAttribute("aria-label"), pri: bg(".mkk-btn.pri"), sec: bg(".mkk-btn.sec"), txt: bg(".mkk-btn.txt"), h: box.querySelector(".mkk-btn.pri").getBoundingClientRect().height, cur: box.querySelector(".mkk-steps [aria-current=step]")?.textContent, done: box.querySelectorAll(".mkk-steps li.done").length, sk: !!box.querySelector(".mkk-pc.sk .mkk-sk") };
    box.remove(); return out;
  });
  assert.equal(r.badges, 1, "one badge per card"); assert.match(r.badge, /خصم/, "discount wins over «رقمي»");
  assert.ok(r.ph && r.square, "calm placeholder in a 1:1 frame");
  assert.match(r.off, /٢٠/, "−٢٠٪"); assert.match(r.stars, /التقييم ٤٫٤ من ٥/);
  assert.notEqual(r.pri, r.sec, "primary solid ≠ secondary tonal"); assert.match(r.txt, /rgba\(0, 0, 0, 0\)|transparent/, "text button has no fill");
  assert.ok(r.h >= 44, "tap target ≥ 44px"); assert.equal(r.cur.trim(), "شُحن"); assert.equal(r.done, 2); assert.ok(r.sk);
});

for (const s of ["light", "dark"]) {
  test(`phone ${s}: product page — no app nav / floating buttons, the buy bar owns the bottom edge, price once`, async () => {
    await scheme(s);
    await go("#/market/item/" + PID, () => !!document.querySelector(".m0-pd .mk0-info") && document.body.classList.contains("mk0-deep"));
    assert.equal(await visible(".bottomnav"), false, "bottom nav hidden");
    assert.equal(await visible(".fab, .pl-fab"), false, "floating buttons hidden");
    const bar = await P.evaluate(() => { const b = document.querySelector("#mk-bar"); if (!b) return null; const r = b.getBoundingClientRect(); return { bottom: Math.round(r.bottom), vh: innerHeight, top: document.elementFromPoint(innerWidth / 2, r.top + r.height / 2)?.closest("#mk-bar") != null }; });
    assert.ok(bar && Math.abs(bar.bottom - bar.vh) <= 1 && bar.top, "sticky bar at the bottom, nothing on top of it: " + JSON.stringify(bar));
    assert.equal(await P.evaluate(() => document.querySelectorAll(".mk0-info .mk3-price").length), 1, "one price block in the buy section");
    assert.ok(await noHScroll(), "no horizontal scroll");
    await shot(`product-${s}`);
  });

  test(`phone ${s}: cart + addresses are deep screens too (no app nav)`, async () => {
    await go("#/market/cart", () => document.body.classList.contains("mk0-deep") && !!document.querySelector(".mk-page"));
    assert.equal(await visible(".bottomnav"), false, "cart: bottom nav hidden");
    assert.ok(await noHScroll());
    await shot(`cart-${s}`);
    await go("#/market/addresses", () => document.body.classList.contains("mk0-deep"));
    assert.equal(await visible(".bottomnav"), false, "addresses: bottom nav hidden");
  });

  test(`phone ${s}: order page — no app nav, ONE primary action + «المزيد» sheet`, async () => {
    await go("#/market/orders/" + OID, () => !!document.querySelector(".m0-od .mk0-stat"));
    assert.equal(await visible(".bottomnav"), false, "bottom nav hidden");
    const n = await P.evaluate(() => document.querySelectorAll("#mk0-obar .mk0-pri > *").length);
    assert.ok(n <= 1, "at most one primary action in the bar");
    if (await visible("#mk0-more")) {
      await P.click("#mk0-more");
      await until(() => !!document.querySelector("#sheet .mkk-sheet .mkk-menu"));
      await P.click("#mk0-shx"); await P.waitForTimeout(300);
    }
    assert.ok(await noHScroll());
    await shot(`order-${s}`);
  });

  test(`phone ${s}: store — app nav stays, floating assistant hidden`, async () => {
    await go("#/market/seller/demo_yousef", () => !!document.querySelector(".m0-st .mk0-stats"));
    assert.equal(await visible(".pl-fab"), false, "floating assistant hidden on the store");
    assert.equal(await P.evaluate(() => document.body.classList.contains("mk0-deep")), false, "the store is not a deep screen");
    assert.ok(await noHScroll());
    await shot(`store-${s}`);
  });
}

test("leaving the market restores the app nav; no page errors", async () => {
  await go("#/home", () => !document.body.classList.contains("mk0-deep") && !document.body.classList.contains("mk0-on"));
  assert.equal(await visible(".bottomnav"), true, "bottom nav back");
  assert.deepEqual(errors, []);
});
