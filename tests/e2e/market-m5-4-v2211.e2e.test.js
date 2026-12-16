/* v2.211.0 «السوق M5-4 — إدارة المخزون», PHONE ONLY (390×844), real server + build.
 * «المخزون» inside «منتجاتي» (List / Inventory switch, no seventh tab): a new store's start state, then products with and without
 * options, low / sold-out / in-stock filters with counts, available + held (a pending order), the adjust sheet (add / remove / set to,
 * the result before saving, a reason, the alert threshold, 409 when the stock moved meanwhile), the per-product history (Riyadh time,
 * the not-a-permanent-archive note, option filter), bulk «add» with before → after and a result per product, «أعد للمخزون» for a
 * return refunded after shipping, the paid-without-stock alert (inventory + seller home), the M5-2 list chip on the same threshold,
 * loading / error / retry, Arabic + English × light + dark at 390 px (no sideways scroll, nothing clipped, nothing left untranslated),
 * axe (wcag2a/aa) serious+critical, and no page error. MK_SHOTS=<dir> saves screenshots. */
const test = require("node:test"),
  assert = require("node:assert"),
  path = require("node:path"),
  fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, ME, BUYER;
const errors = [];
const SHOTS = process.env.MK_SHOTS || "";
const H = { "Content-Type": "application/json", "X-Requested-With": "mujtama" };
const PNG_HEX = "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082";
const until = async (fn, arg, timeout = 15000) => {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await P.evaluate(fn, arg).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting for: " + fn.toString().slice(0, 160));
    await P.waitForTimeout(80);
  }
};
const go = async (hash, ready) => {
  await P.evaluate(() => {
    if (typeof closeSheet === "function") closeSheet();
    
    location.hash = "#/home";
  });
  await P.waitForTimeout(200);
  await P.evaluate(h => {
    location.hash = h;
  }, hash);
  if (ready) await until(ready);
  await P.waitForTimeout(300);
};
const shot = async name => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await P.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true });
};
const call = (method, url, body) =>
  P.evaluate(
    async ([H, method, url, body]) => {
      const r = await fetch(url, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    },
    [H, method, url, body]
  );
const upload = () =>
  P.evaluate(async hex => {
    const b = new Uint8Array(hex.match(/../g).map(x => parseInt(x, 16)));
    const r = await fetch("/api/media", { method: "POST", headers: { "Content-Type": "image/png", "X-Requested-With": "mujtama" }, body: b });
    return (await r.json()).media.id;
  }, PNG_HEX);
const mkListing = async extra => {
  const r = await call("POST", "/api/market/listings", {
    kind: "product",
    title: "منتج",
    description: "",
    price: 2,
    category: "crafts",
    condition: "new",
    quantity: 50,
    delivery: "shipping",
    images: [await upload()],
    ...extra
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.listing.id;
};
const setLang = l =>
  P.evaluate(
    async ([H, l]) => {
      await fetch("/api/me/lang", { method: "PUT", headers: H, body: JSON.stringify({ lang: l }) });
      DB.settings.lang = l;
      save();
    },
    [H, l]
  ).then(async () => {
    await P.reload();
    await P.waitForSelector(".bottomnav a[data-r=home]");
  });
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const noClip = () =>
  P.evaluate(() => {
    const W = innerWidth;
    return [...document.querySelectorAll("#m54 *, #sheet .m54-sh *")]
      .filter(el => el.offsetParent && (r => r.width && (r.right > W + 1 || r.left < -1))(el.getBoundingClientRect()))
      .map(el => el.tagName + "." + el.className)
      .slice(0, 5);
  });
const axe = async sel => {
  await P.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return P.evaluate(
    async sel =>
      (await window.axe.run({ include: [...document.querySelectorAll(sel)].map(n => [n]) }, { runOnly: ["wcag2a", "wcag2aa"] })).violations
        .filter(v => ["serious", "critical"].includes(v.impact))
        .map(v => v.id + ":" + v.nodes.map(n => n.target.join(" ")).join(",")),
    sel
  );
};
const arabicLeft = sel =>
  P.evaluate(sel => {
    const out = new Set(),
      AR = /[\u0600-\u06FF]/;
    for (const root of document.querySelectorAll(sel)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest("[data-noi18n],textarea,input,select,option,script,style,[hidden]") || !el.offsetParent) continue;
        const t = n.textContent.trim();
        if (t && AR.test(t)) out.add(t);
      }
      for (const el of root.querySelectorAll("[aria-label],[placeholder],[title]"))
        for (const a of ["aria-label", "placeholder", "title"]) {
          const t = el.getAttribute(a);
          if (t && AR.test(t) && !el.closest("[data-noi18n],[hidden]")) out.add(a + "=" + t);
        }
    }
    return [...out];
  }, sel);
const text = sel => P.evaluate(sel => document.querySelector(sel)?.innerText || "", sel);
const goInv = (q = "") => go("#/market/sell?tab=products&view=stock" + q, () => !!document.querySelector("#m54 .m54-row, .m54-new, .m54 .m54-state"));
const rowText = (title) => P.evaluate((t) => [...document.querySelectorAll("#m54 .m54-row")].find((r) => r.innerText.includes(t))?.innerText || "", title);
const qtyOf = async (lid) => Number((await S.app.ctx.db.get("SELECT quantity FROM market_listings WHERE id=$1", [lid])).quantity);
const L = {};

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e) + " @ " + String(e.stack || "").split("\n").slice(1, 3).join(" ")));
  const c2 = await S.browser.newContext(MOBILE), p2 = await c2.newPage();
  await onboard(p2, S.base, "m54_buyer", "مشتري");
  BUYER = await p2.evaluate(() => DB.me);
  await c2.close();
  await onboard(P, S.base, "m54_seller", "دار الورد");
  ME = await P.evaluate(() => DB.me);
});
test.beforeEach(() => S?.app?.ctx?.rl?.w?.clear?.());
test.after(async () => { await ctx?.close(); await S?.close(); });

test("new store: «المخزون» switch inside «منتجاتي» (no seventh tab) and a start state with «أضف أول منتج»", async () => {
  await go("#/market/sell?tab=products", () => !!document.querySelector(".m54-seg"));
  assert.equal((await P.$$(".sd-tabs [data-sd-tab]")).length, 6, "still six tabs");
  assert.equal(await P.evaluate(() => document.querySelector("#m54-s-list").getAttribute("aria-selected")), "true");
  await P.click("#m54-s-stock");
  await until(() => /view=stock/.test(location.hash) && !!document.querySelector(".m54-new"));
  assert.match(await text(".m54-new"), /ابدأ بأول منتج/);
  assert.equal(await P.evaluate(() => document.querySelector(".m54-new a.btn").getAttribute("href")), "#/market/new");
  assert.equal(await P.$(".m54-sum"), null, "no zero figures for a new store");
  assert.ok(await noHScroll());
  await shot("ar-light-new");
});

test("seed: products with and without options, a pending order (held)", async () => {
  L.musk = await mkListing({ title: "مسك الطهارة الأبيض", quantity: 2 });
  L.bakh = await mkListing({ title: "بخور كمبودي فاخر", quantity: 1 });
  L.rose = await mkListing({ title: "عطر ورد طائفي", quantity: 20 });
  L.oud = await mkListing({ title: "عطر دهن العود الملكي", quantity: 1 });
  let r = await call("PUT", `/api/market/v5/listing/${L.oud}/variants`, { variants: [{ attrs: { capacity: "3 مل" }, stock: 3 }, { attrs: { capacity: "6 مل" }, stock: 1 }, { attrs: { capacity: "12 مل" }, stock: 0 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call("POST", `/api/market/stock/listings/${L.bakh}/adjust`, { key: "e2e-bakh-0001", mode: "remove", qty: 1, reason: "damaged" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // a pending order: the reservation is already out of «available», «held» counts it (fixture row, as market.e2e does)
  const now = new Date().toISOString();
  await S.app.ctx.db.run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at) VALUES('mo_e2e_p',$1,$2,$3,'عطر ورد طائفي',2,20000000,40000000,0,'pending_payment',$4,$4)", [L.rose, BUYER, ME, now]);
});

test("inventory: summary, filters with counts, states, options, available + held", async () => {
  await goInv();
  assert.match(await text(".m54-sum"), /٢٦/, "units available = 2 + 0 + 20 + 4 (the pending order is a fixture row: its units were never taken)");
  const chips = await P.evaluate(() => [...document.querySelectorAll(".m54-chip")].map((b) => b.innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(chips, ["الكل ٤", "منخفض ٢", "نفد ١", "متوفر ١"]);
  assert.match(await rowText("مسك الطهارة"), /منخفض · الحد ٣/);
  assert.match(await rowText("عطر ورد"), /محجوز ٢/);
  assert.match(await rowText("عطر دهن العود"), /خيار واحد نفد/);
  assert.match(await rowText("عطر دهن العود"), /مجموع/);
  assert.equal(await P.evaluate(() => [...document.querySelectorAll(".m54-row")].find((r) => r.innerText.includes("عطر دهن العود")).querySelectorAll(".m54-vs li").length), 3);
  await P.click('[data-f="low"]');
  await until(() => document.querySelectorAll("#m54 .m54-row").length === 2 && document.activeElement?.dataset?.f === "low");
  assert.match(await P.evaluate(() => location.hash), /f=low/);
  await P.click('[data-f="out"]');
  await until(() => document.querySelectorAll("#m54 .m54-row").length === 1);
  assert.match(await rowText("بخور"), /نفد/);
  await P.click('[data-f="all"]');
  assert.ok(await noHScroll()); assert.deepEqual(await noClip(), []);
});

test("adjust: add shows the result before saving, saves with a reason, the row and the history follow", async () => {
  await goInv();
  await P.click(`[data-adj="${L.musk}"]`);
  await P.waitForSelector(".m54-sh #m54-q");
  assert.match(await text("#m54-anow"), /متاح الآن ٢/);
  await P.fill("#m54-q", "12");
  assert.match((await text("#m54-calc")).replace(/\s+/g, " "), /2 \+ 12 = 14/);
  assert.match(await text("#m54-ago"), /احفظ · ١٤/);
  await shot("ar-light-adjust");
  await P.click("#m54-ago");
  await until(() => !document.querySelector(".m54-sh") && !!document.querySelector("#m54 .m54-row"));
  assert.equal(await qtyOf(L.musk), 14);
  assert.match(await rowText("مسك الطهارة"), /١٤/);
  // remove more than available → refused in the sheet, nothing sent
  await P.click(`[data-adj="${L.musk}"]`);
  await P.waitForSelector(".m54-sh #m54-q");
  await P.check('input[name="m54-m"][value="remove"]');
  await P.fill("#m54-q", "99");
  assert.match(await text("#m54-ae"), /المتاح ١٤ فقط/);
  // «set to» from a value that changed meanwhile → 409 explained, nothing saved
  await P.check('input[name="m54-m"][value="set"]');
  await P.fill("#m54-q", "30");
  const r = await call("POST", `/api/market/stock/listings/${L.musk}/adjust`, { key: "e2e-musk-race1", mode: "add", qty: 1, reason: "count" });
  assert.equal(r.status, 200);
  await P.click("#m54-ago");
  await until(() => /تغيّر المخزون قبل الحفظ/.test(document.querySelector("#m54-ae")?.textContent || ""));
  assert.equal(await qtyOf(L.musk), 15);
  await P.keyboard.press("Escape");
  await P.evaluate(() => typeof closeSheet === "function" && closeSheet());
});

test("threshold per product and per option; option stock adjusted on its own", async () => {
  await goInv();
  await P.click(`[data-adj="${L.rose}"]`);
  await P.waitForSelector(".m54-sh #m54-t");
  assert.match(await text("#m54-tdef"), /الافتراضي ٣/);
  await P.check('input[name="m54-m"][value="remove"]');
  await P.fill("#m54-q", "1");
  await P.fill("#m54-t", "25");
  await P.click("#m54-ago");
  await until(() => !document.querySelector(".m54-sh"));
  await until(() => /منخفض · الحد ٢٥/.test([...document.querySelectorAll(".m54-row")].find((r) => r.innerText.includes("عطر ورد"))?.innerText || ""));
  // option: pick «6 مل», add 4
  await P.click(`[data-adj="${L.oud}"]`);
  await P.waitForSelector(".m54-opts");
  const v6 = await P.evaluate(() => [...document.querySelectorAll('input[name="m54-v"]')].find((i) => i.nextElementSibling.textContent.includes("6"))?.value);
  await P.check(`input[name="m54-v"][value="${v6}"]`);
  assert.match(await text("#m54-anow"), /متاح الآن ١/);
  await P.fill("#m54-q", "4");
  await P.click("#m54-ago");
  await until(() => !document.querySelector(".m54-sh"));
  assert.equal(Number((await S.app.ctx.db.get("SELECT stock FROM market_variants WHERE id=$1", [v6])).stock), 5);
  assert.equal(await qtyOf(L.oud), 8);
});

test("history: moves with before → after, actor, order link, Riyadh note (not a permanent archive), option filter, back", async () => {
  await goInv();
  await P.click(`[data-log="${L.musk}"]`);
  await until(() => !!document.querySelector(".m54-log .m54-hist li"));
  const lines = await P.evaluate(() => [...document.querySelectorAll(".m54-hist li")].map((li) => li.innerText.replace(/\s+/g, " ")));
  assert.match(lines[0], /إضافة/); assert.match(lines[0], /14 → 15/); assert.match(lines[0], /جرد وتصحيح/);
  assert.match(lines.at(-1), /الكمية عند الإضافة/); assert.match(lines.at(-1), /بواسطتك/);
  assert.match(await text(".m54-foot"), /بتوقيت الرياض/); assert.match(await text(".m54-foot"), /ليس أرشيفاً دائماً/);
  await shot("ar-light-history");
  await P.click("#m54-back");
  await until(() => !!document.querySelector("#m54 .m54-row") && !/log=/.test(location.hash));
  await P.click(`[data-log="${L.oud}"]`);
  await until(() => !!document.querySelector("#m54-vf"));
  const opt = await P.evaluate(() => document.querySelectorAll("#m54-vf option")[2].value);
  await P.selectOption("#m54-vf", opt);
  await until(() => document.querySelectorAll(".m54-hist li").length === 2);
});

test("bulk: «add» default, before → after preview, options excluded, a result per product", async () => {
  await goInv();
  await P.click("#m54-selb");
  await P.waitForSelector("#m54-selbar:not([hidden])");
  assert.equal(await P.evaluate((id) => document.querySelector(`[data-sel="${id}"]`).disabled, L.oud), true, "options excluded");
  await P.check(`[data-sel="${L.musk}"]`); await P.check(`[data-sel="${L.bakh}"]`);
  await P.click("#m54-selgo");
  await P.waitForSelector("#m54-pv li");
  assert.equal(await P.evaluate(() => document.querySelector('input[name="m54-bm"]:checked').value), "add");
  await P.fill("#m54-bq", "5");
  assert.deepEqual(await P.evaluate(() => [...document.querySelectorAll("#m54-pv li b")].map((b) => b.textContent)), ["15 → 20", "0 → 5"]);
  await shot("ar-light-bulk");
  await P.click("#m54-bgo");
  await P.waitForSelector(".m54-res li.ok");
  assert.equal((await P.$$(".m54-res li.ok")).length, 2);
  await P.click("#m54-bdone");
  await until(() => !document.querySelector(".m54-sh") && !!document.querySelector("#m54 .m54-row"));
  assert.equal(await qtyOf(L.musk), 20); assert.equal(await qtyOf(L.bakh), 5);
  assert.equal(await P.evaluate(() => [...document.querySelectorAll(".m54-row")].find((r) => r.innerText.includes("بخور"))?.innerText.includes("متوفر")), true, "sold out → in stock");
});

test("«أعد للمخزون» for a return refunded after shipping (once) + paid-without-stock alert on inventory and home", async () => {
  const db = S.app.ctx.db, now = new Date().toISOString();
  await db.run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at,paid_at,shipped_at,refunded_at) VALUES('mo_e2e_r',$1,$2,$3,'بخور كمبودي فاخر',1,20000000,20000000,0,'refunded',$4,$4,$4,$4,$4)", [L.bakh, BUYER, ME, now]);
  await db.run("INSERT INTO market_stock_moves(id,listing_id,seller_id,kind,delta,qty_before,qty_after,ref_type,ref_id,ikey,created_at) VALUES('sm_e2e_r',$1,$2,'reserve',-1,6,5,'order','mo_e2e_r','order:mo_e2e_r:reserve',$3)", [L.bakh, ME, now]);
  await db.run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at,paid_at) VALUES('mo_e2e_o',$1,$2,$3,'مسك الطهارة الأبيض',1,20000000,20000000,0,'paid_held',$4,$4,$4)", [L.musk, BUYER, ME, now]);
  await db.run("INSERT INTO market_stock_moves(id,listing_id,seller_id,kind,delta,qty_before,qty_after,reason,ref_type,ref_id,ikey,created_at) VALUES('sm_e2e_o',$1,$2,'oversold',0,0,0,'late_payment:short 1 of 1','order','mo_e2e_o','order:mo_e2e_o:late',$3)", [L.musk, ME, now]);
  await goInv();
  assert.match(await text(".m54-alert.d"), /طلبات مدفوعة تنتظر مخزوناً/);
  assert.match(await text(".m54-alert.d"), /ينقصه ١/);
  assert.match(await text(".m54-alert:not(.d)"), /مرتجعات بانتظار قرارك/);
  await shot("ar-light-alerts");
  await P.click('[data-restock="mo_e2e_r"]');
  await P.waitForSelector("#m54-ins");
  assert.equal(await P.evaluate(() => document.querySelector("#m54-rgo").disabled), true, "inspection confirmation first");
  await P.check("#m54-ins");
  await P.click("#m54-rgo");
  await until(() => !document.querySelector("#m54-ins") && !document.querySelector('[data-restock="mo_e2e_r"]') && !!document.querySelector("#m54"));
  assert.equal(await qtyOf(L.bakh), 6);
  const again = await call("POST", "/api/market/stock/orders/mo_e2e_r/restock", { inspected: true });
  assert.equal(again.status, 409, "once only");
  // seller home: the paid-without-stock row comes first and opens the order; low / sold out open the inventory filters
  await go("#/market/sell?tab=home", () => !!document.querySelector("#m53-att"));
  assert.equal(await P.evaluate(() => document.querySelector("#m53-att li")?.dataset.m53Att), "oversold");
  assert.equal(await P.evaluate(() => document.querySelector('[data-m53-att="oversold"] a').getAttribute("href")), "#/market/orders/mo_e2e_o");
  const low = await P.evaluate(() => document.querySelector('[data-m53-att="low"] a')?.getAttribute("href"));
  assert.equal(low, "#/market/sell?tab=products&view=stock&f=low");
});

test("M5-2 list: the low chip follows the same threshold (3 by default, the seller's own when set)", async () => {
  await go("#/market/sell?tab=products", () => !!document.querySelector("#m52 .m52-row"));
  const t = (title) => P.evaluate((x) => [...document.querySelectorAll("#m52 .m52-row")].find((r) => r.innerText.includes(x))?.innerText || "", title);
  assert.match(await t("عطر ورد"), /بقي ١٩/, "19 ≤ its own threshold 25");
  assert.doesNotMatch(await t("بخور"), /بقي/, "6 > 3");
});

test("loading, error and retry", async () => {
  let mode = "slow";
  await P.route("**/api/market/stock/inventory**", async (route) => {
    if (mode === "slow") { await new Promise((r) => setTimeout(r, 1500)); return route.continue(); }
    if (mode === "fail") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "خطأ مؤقت", code: "server_error" }) });
    return route.continue();
  });
  await go("#/market/sell?tab=products&view=stock", () => !!document.querySelector(".m54-load"));
  await until(() => !!document.querySelector("#m54"));
  mode = "fail";
  await go("#/market/sell?tab=products&view=stock", () => !!document.querySelector("#m54-retry"));
  assert.match(await text(".m54-state"), /تعذّر تحميل المخزون/);
  await shot("ar-light-error");
  mode = "ok";
  await P.click("#m54-retry");
  await until(() => !!document.querySelector("#m54 .m54-row"));
  await P.unroute("**/api/market/stock/inventory**");
});

for (const [lang, mode] of [["ar", "light"], ["ar", "dark"], ["en", "light"], ["en", "dark"]]) {
  test(`${lang} ${mode}: inventory, adjust, history, bulk — ${lang === "en" ? "LTR" : "RTL"}, 390 px, nothing clipped or untranslated, axe`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    if (lang !== (await P.evaluate(() => DB.settings.lang || "ar"))) await setLang(lang);
    await goInv();
    await until(() => !!document.querySelector("#m54 .m54-row"));
    assert.equal(await P.evaluate(() => getComputedStyle(document.querySelector("#m54")).direction), lang === "en" ? "ltr" : "rtl");
    assert.equal(await P.evaluate(() => innerWidth), 390);
    assert.ok(await noHScroll()); assert.deepEqual(await noClip(), []);
    await shot(`${lang}-${mode}-inventory`);
    const left = lang === "en" ? [...(await arabicLeft("#m54")), ...(await arabicLeft(".m54-seg"))] : [];
    const ax = await axe("#m54, .m54-seg");
    await P.click(`[data-adj="${L.musk}"]`);
    await P.waitForSelector(".m54-sh #m54-q");
    await P.fill("#m54-q", "12");
    if (lang === "en") left.push(...(await arabicLeft(".m54-sh")));
    assert.deepEqual(await noClip(), []);
    await shot(`${lang}-${mode}-adjust`);
    const ax2 = await axe(".m54-sh");
    await P.evaluate(() => typeof closeSheet === "function" && closeSheet());
    await P.click("#m54-selb"); await P.check(`[data-sel="${L.musk}"]`); await P.check(`[data-sel="${L.bakh}"]`); await P.click("#m54-selgo");
    await P.waitForSelector("#m54-pv li");
    if (lang === "en") left.push(...(await arabicLeft(".m54-sh")));
    await shot(`${lang}-${mode}-bulk`);
    const ax3 = await axe(".m54-sh");
    await P.evaluate(() => typeof closeSheet === "function" && closeSheet());
    await P.click("#m54-selx");
    await P.click(`[data-log="${L.oud}"]`);
    await until(() => !!document.querySelector(".m54-log .m54-hist li"));
    assert.ok(await noHScroll()); assert.deepEqual(await noClip(), []);
    if (lang === "en") left.push(...(await arabicLeft(".m54-log")));
    await shot(`${lang}-${mode}-history`);
    const ax4 = await axe(".m54-log");
    // product titles, option labels and the store name are the seller's own words
    assert.deepEqual([...new Set(left)].filter((t) => /[\u0600-\u06FF]/.test(t) && !/^(عطر|مسك|بخور|دار الورد|\d+ مل|[٠-٩]+ مل)/.test(t)), [], "untranslated");
    assert.deepEqual([...ax, ...ax2, ...ax3, ...ax4], []);
  });
}

test("M0–M5-3 untouched: list view still renders, home still renders; no page errors", async () => {
  await setLang("ar");
  await P.emulateMedia({ colorScheme: "light" });
  await go("#/market/sell?tab=products", () => !!document.querySelector("#m52 .m52-row"));
  await go("#/market/sell", () => !!document.querySelector("#m53"));
  assert.deepEqual(errors, []);
});
