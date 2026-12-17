/* v2.212.0 «السوق M5-5 — إدارة الطلبات», PHONE ONLY (390×844), real server + build.
 * «الطلبات › المبيعات»: summary, exclusive sections with counts, search, sort, 20 per page + «تحميل المزيد», a quick action per card;
 * «ابدأ التجهيز» from the list; the ONE ship sheet (carrier + tracking, one notice to the buyer) from the list and from the order page;
 * the order page: no «تم التسليم» before shipping for a product that ships (H3 note), the order history (legacy + events),
 * «مسترد جزئياً» for a split escrow (display only); loading error + retry; Arabic + English × light + dark at 390 px (no sideways scroll,
 * nothing clipped, nothing left untranslated), axe (wcag2a/aa) serious+critical, and no page error. MK_SHOTS=<dir> saves screenshots. */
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
  await P.evaluate(() => { if (typeof closeSheet === "function") closeSheet(); location.hash = "#/home"; });
  await P.waitForTimeout(200);
  await P.evaluate((h) => { location.hash = h; }, hash);
  if (ready) await until(ready);
  await P.waitForTimeout(300);
};
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await P.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); };
const call = (method, url, body) => P.evaluate(async ([H, method, url, body]) => { const r = await fetch(url, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, [H, method, url, body]);
const upload = () => P.evaluate(async (hex) => { const b = new Uint8Array(hex.match(/../g).map((x) => parseInt(x, 16))); const r = await fetch("/api/media", { method: "POST", headers: { "Content-Type": "image/png", "X-Requested-With": "mujtama" }, body: b }); return (await r.json()).media.id; }, PNG_HEX);
const mkListing = async (extra) => {
  const r = await call("POST", "/api/market/listings", { kind: "product", title: "منتج", description: "", price: 2, category: "crafts", condition: "new", quantity: 80, delivery: "shipping", images: [await upload()], ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.listing.id;
};
const setLang = (l) => P.evaluate(async ([H, l]) => { await fetch("/api/me/lang", { method: "PUT", headers: H, body: JSON.stringify({ lang: l }) }); DB.settings.lang = l; save(); if (typeof closeSheet === "function") closeSheet(); location.hash = "#/home"; }, [H, l]).then(async () => { await P.reload(); await P.waitForSelector(".bottomnav a[data-r=home]"); });
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const noClip = (sel) => P.evaluate((sel) => {
  if ([...document.querySelectorAll(".m55-chips")].some((c) => c.getBoundingClientRect().right > innerWidth + 1 || c.getBoundingClientRect().left < -1)) return ["the chips row itself overflows"];
  const W = innerWidth;
  // the section chips are a horizontal scroller by design (the row itself must fit; chips past the edge scroll into view)
  return [...document.querySelectorAll(sel)].filter((el) => !el.parentElement?.closest(".m55-chips") && el.offsetParent && ((r) => r.width && (r.right > W + 1 || r.left < -1))(el.getBoundingClientRect())).map((el) => el.tagName + "." + el.className).slice(0, 5);
}, sel);
const arabicLeft = (sel) => P.evaluate((sel) => {
  const out = new Set(), AR = /[\u0600-\u06FF]/;
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest("[data-noi18n],textarea,input,select,option,script,style,[hidden],.m55-tt,bdi") || !el.offsetParent) continue;
      const t = n.textContent.trim();
      if (t && AR.test(t)) out.add(t);
    }
    for (const el of root.querySelectorAll("[aria-label],[placeholder],[title]"))
      for (const a of ["aria-label", "placeholder", "title"]) { const t = el.getAttribute(a); if (t && AR.test(t) && !el.closest("[data-noi18n],[hidden]")) out.add(a + "=" + t); }
  }
  return [...out];
}, sel);
/* axe on a settled page: the pointer parked outside the content and every CSS transition / animation finished first, so a colour is
 * never sampled mid-fade (the same rule as the M5-4 suite) */
const settle = async () => {
  await P.mouse.move(1, 1);
  await P.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  await P.waitForTimeout(60);
};
const axe = async (sel) => {
  await settle();
  await P.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return P.evaluate(async (sel) => (await window.axe.run({ include: [...document.querySelectorAll(sel)].map((n) => [n]) }, { runOnly: ["wcag2a", "wcag2aa"] })).violations
    .filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => v.id + ":" + v.nodes.map((n) => n.target.join(" ")).join(",")), sel);
};
const text = (sel) => P.evaluate((sel) => document.querySelector(sel)?.innerText || "", sel);
const goList = (q = "") => go("#/market/sell?tab=orders&sub=sales" + q, () => !!document.querySelector(".m55 .m55-oc, .m55 .m55-empty"));
const db = () => S.app.ctx.db;
const O = {};
const row = async (id, status, at, extra = {}) => {
  await db().run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at,paid_at,shipped_at,delivered_at,completed_at) VALUES($1,$2,$3,$4,$5,1,$6,$6,0,$7,$8,$8,$9,$10,$11,$12)",
    [id, extra.lid || O.L, BUYER, ME, extra.title || "عطر ورد طائفي", extra.total || 20000000, status, at, status === "pending_payment" ? null : at, extra.shipped || null, extra.delivered || null, extra.completed || null]);
  if (status !== "pending_payment") await db().run("INSERT INTO market_escrow(order_id,amount,fee,buyer_amount,seller_amount,state,created_at) VALUES($1,$2,0,$3,$4,$5,$6)", [id, extra.total || 20000000, extra.buyerAmount || 0, extra.sellerAmount || 0, extra.esc || "held", at]);
};

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", (e) => errors.push(String(e) + " @ " + String(e.stack || "").split("\n").slice(1, 3).join(" ")));
  const c2 = await S.browser.newContext(MOBILE), p2 = await c2.newPage();
  await onboard(p2, S.base, "m55_buyer", "مشتري");
  BUYER = await p2.evaluate(() => DB.me);
  await c2.close();
  await onboard(P, S.base, "m55_seller", "دار الورد");
  ME = await P.evaluate(() => DB.me);
});
test.beforeEach(() => S?.app?.ctx?.rl?.w?.clear?.());
test.after(async () => { await ctx?.close(); await S?.close(); });

test("empty: a new store's «المبيعات» shows the sections and «ما فيه شي ينتظرك», no figures invented", async () => {
  await goList();
  assert.match(await text(".m55-empty"), /ما فيه شي ينتظرك/);
  assert.match(await text("#m55-chips"), /يحتاج إجراء/);
  assert.equal((await P.$$(".sd-tabs [data-sd-tab]")).length, 6, "still six tabs");
  assert.ok(await noHScroll());
});

test("seed: 22 paid orders, one preparing, one on the way, one part-refunded, one awaiting payment", async () => {
  O.L = await mkListing({ title: "عطر ورد طائفي" });
  O.L2 = await mkListing({ title: "مسك الطهارة الأبيض" });
  const t0 = Date.now() - 3 * 864e5;
  for (let i = 0; i < 22; i++) await row("mo_e2e_a" + String(i).padStart(2, "0"), "paid_held", new Date(t0 + i * 6e4).toISOString(), i === 21 ? { lid: O.L2, title: "مسك الطهارة الأبيض", total: 90000000 } : {});
  await row("mo_e2e_prep", "paid_held", new Date(t0 - 6e5).toISOString());
  await db().run("INSERT INTO market_order_progress(order_id,preparing_at,updated_at) VALUES('mo_e2e_prep',$1,$1)", [new Date().toISOString()]);
  const ago = new Date(t0 - 864e5).toISOString();
  await row("mo_e2e_ship", "shipped", ago, { shipped: ago });
  await row("mo_e2e_split", "completed", ago, { shipped: ago, delivered: ago, completed: ago, esc: "split", buyerAmount: 8000000, sellerAmount: 12000000 });
  await row("mo_e2e_pend", "pending_payment", new Date().toISOString());
});

test("list: summary, exclusive sections with counts, 20 per page + «تحميل المزيد», quick actions", async () => {
  await goList();
  const chips = await P.evaluate(() => [...document.querySelectorAll(".m55-chip")].map((b) => b.innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(chips, ["يحتاج إجراء ٢٢", "قيد التجهيز ١", "في الطريق ١", "مكتملة ١", "ملغاة ومستردة ٠", "بانتظار الدفع ١"]);
  assert.match(await text("#m55-sum"), /٢٢/);
  assert.equal((await P.$$(".m55-oc")).length, 20);
  assert.ok(await P.$("#m55-more"));
  await P.click("#m55-more");
  await until(() => document.querySelectorAll(".m55-oc").length === 22 && !document.querySelector("#m55-more"));
  assert.equal(await P.evaluate(() => new Set([...document.querySelectorAll(".m55-oc .m55-tt")].map((a) => a.getAttribute("href"))).size), 22, "no order twice");
  assert.ok(await P.evaluate(() => [...document.querySelectorAll(".m55-oc [data-m55-q]")].every((b) => b.dataset.m55Q === "prepare")));
  assert.ok(await noHScroll()); assert.deepEqual(await noClip(".m55 *"), []);
  await shot("ar-light-list");
});

test("search, sort and sections follow the URL; another section and back", async () => {
  await goList();
  await P.fill("#m55-q", "مسك الطهارة");
  await until(() => document.querySelectorAll(".m55-oc").length === 1);
  assert.match(await P.evaluate(() => decodeURIComponent(location.hash)), /q=مسك الطهارة/);
  await P.fill("#m55-q", "");
  await until(() => document.querySelectorAll(".m55-oc").length === 20);
  await P.selectOption("#m55-sort", "total_desc");
  await until(() => /o=total_desc/.test(location.hash) && /مسك/.test(document.querySelector(".m55-oc .m55-tt")?.textContent || ""));
  await P.click('[data-m55-s="transit"]');
  await until(() => document.querySelectorAll(".m55-oc").length === 1 && document.querySelector('[data-m55-s="transit"]').getAttribute("aria-checked") === "true");
  assert.match(await P.evaluate(() => location.hash), /s=transit/);
  await P.click('[data-m55-s="done"]');
  await until(() => /مسترد جزئياً/.test(document.querySelector(".m55-list")?.innerText || ""));
});

test("«ابدأ التجهيز» from the list moves the order to «قيد التجهيز»; ship from the list with the ONE sheet → one notice", async () => {
  await goList("&s=action");
  const id = await P.evaluate(() => document.querySelector('[data-m55-q="prepare"]').dataset.id);
  await P.click(`[data-m55-q="prepare"][data-id="${id}"]`);
  await until((id) => !document.querySelector(`[data-m55-q][data-id="${id}"]`) && /٢١/.test(document.querySelector('[data-m55-s="action"]').innerText), id);
  assert.match(await text('[data-m55-s="preparing"]'), /٢/);
  await P.click('[data-m55-s="preparing"]');
  await until((id) => !!document.querySelector(`[data-m55-q="ship"][data-id="${id}"]`), id);
  const n0 = Number((await db().get("SELECT COUNT(*) AS n FROM notifications WHERE user_id=$1 AND kind='market_order_shipped'", [BUYER])).n);
  await P.click(`[data-m55-q="ship"][data-id="${id}"]`);
  await P.waitForSelector(".m55-sh #m55-trn");
  assert.match(await text(".m55-sh"), /يُبلَّغ المشتري مرة واحدة/);
  await settle(); // the sheet slides up: click where the user sees «أرامكس» once it is in place
  await P.click('.m55-car label:has(input[value="aramex"])');
  assert.equal(await P.evaluate(() => document.querySelector('.m55-car input[value="aramex"]').checked), true);
  await P.fill("#m55-trn", "AR12345678");
  await shot("ar-light-ship");
  await P.click("#m55-go");
  await until(() => !document.querySelector(".m55-sh"));
  const o = await db().get("SELECT status, tracking, shipped_at FROM market_orders WHERE id=$1", [id]);
  assert.equal(o.status, "shipped"); assert.equal(o.tracking, "aramex:AR12345678"); assert.ok(o.shipped_at);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM notifications WHERE user_id=$1 AND kind='market_order_shipped'", [BUYER])).n) - n0, 1);
  await until(() => /في الطريق\s*٢/.test(document.querySelector('[data-m55-s="transit"]').innerText));
});

test("order page (seller): no «تم التسليم» before shipping, the H3 note, history; ship from the page opens the same sheet", async () => {
  await go("#/market/orders/mo_e2e_a00", () => !!document.querySelector(".m55-notes") && !!document.querySelector(".m55-hx"));
  assert.equal(await P.$('[data-mk-act="deliver"]'), null);
  assert.match(await text(".m55-notes"), /اشحنه وأضف رقم التتبع أولاً/);
  assert.match(await P.evaluate(() => document.querySelector(".m55-hx").textContent), /تم الدفع وحُفظ المبلغ بالضمان/);
  assert.ok(await P.$(".m55-leg"), "an order without events shows the rebuilt-history note");
  // the API refuses too (not only the UI)
  assert.equal((await call("POST", "/api/market/orders/mo_e2e_a00/deliver", {})).status, 409);
  await P.click('[data-mk-act="ship"]');
  await P.waitForSelector(".m55-sh #m55-trn");
  await P.fill("#m55-trn", "SM22904417");
  await P.click("#m55-go");
  await until(() => !document.querySelector(".m55-sh") && !!document.querySelector('[data-mk-act="deliver"]'), null, 20000);
  await until(() => /شُحن الطلب/.test(document.querySelector(".m55-hx")?.textContent || ""));
  assert.equal(await P.$(".m55-leg"), null, "from now on the real events");
  await shot("ar-light-order");
});

test("part-refunded order: «مسترد جزئياً» on the order page; status and escrow untouched", async () => {
  await go("#/market/orders/mo_e2e_split", () => !!document.querySelector(".m55-notes"));
  assert.equal(await text("#mk0-sth"), "مسترد جزئياً");
  assert.match(await text(".m55-notes"), /بقرار النزاع/);
  const o = await db().get("SELECT o.status, e.state FROM market_orders o JOIN market_escrow e ON e.order_id=o.id WHERE o.id='mo_e2e_split'");
  assert.deepEqual([o.status, o.state], ["completed", "split"]);
});

test("loading error → retry", async () => {
  let fail = true;
  await P.route("**/api/market/seller/orders**", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"x"}' }) : route.continue()));
  await go("#/market/sell?tab=orders&sub=sales", () => !!document.querySelector("#m55-retry"));
  assert.match(await text(".m55-empty"), /تعذّر تحميل الطلبات/);
  fail = false;
  await P.click("#m55-retry");
  await until(() => !!document.querySelector(".m55-oc"));
  await P.unroute("**/api/market/seller/orders**");
});

for (const [lang, mode] of [["ar", "light"], ["ar", "dark"], ["en", "light"], ["en", "dark"]]) {
  test(`${lang} ${mode}: list, ship sheet, order page — ${lang === "en" ? "LTR" : "RTL"}, 390 px, nothing clipped or untranslated, axe`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    if (lang !== (await P.evaluate(() => DB.settings.lang || "ar"))) await setLang(lang);
    await goList("&s=action");
    assert.equal(await until(() => document.querySelector(".m55") && getComputedStyle(document.querySelector(".m55")).direction), lang === "en" ? "ltr" : "rtl");
    assert.equal(await P.evaluate(() => innerWidth), 390);
    assert.ok(await noHScroll()); assert.deepEqual(await noClip(".m55 *"), []);
    await shot(`${lang}-${mode}-list`);
    const left = lang === "en" ? await arabicLeft(".m55") : [];
    const ax = await axe(".m55");
    await P.click('[data-m55-s="preparing"]');
    await until(() => !!document.querySelector('[data-m55-q="ship"]'));
    await P.click('[data-m55-q="ship"]');
    await P.waitForSelector(".m55-sh #m55-trn");
    if (lang === "en") left.push(...(await arabicLeft(".m55-sh")));
    assert.deepEqual(await noClip(".m55-sh *"), []);
    await shot(`${lang}-${mode}-ship`);
    const ax2 = await axe(".m55-sh");
    await P.evaluate(() => typeof closeSheet === "function" && closeSheet());
    await go("#/market/orders/mo_e2e_a01", () => !!document.querySelector(".m55-hx") && !!document.querySelector(".m55-notes"));
    assert.ok(await noHScroll());
    if (lang === "en") left.push(...(await arabicLeft(".m55-notes, .m55-hx")));
    await shot(`${lang}-${mode}-order`);
    const ax3 = await axe(".m55-notes, .m55-hx");
    // product titles and the store name are the seller's own words
    assert.deepEqual([...new Set(left)].filter((t) => /[\u0600-\u06FF]/.test(t) && !/^(عطر|مسك|دار الورد)/.test(t)), [], "untranslated");
    assert.deepEqual([...ax, ...ax2, ...ax3], []);
  });
}

test("M0–M5-4 untouched: offers / returns sub-tabs, products and inventory still render; no page errors", async () => {
  await setLang("ar");
  await P.emulateMedia({ colorScheme: "light" });
  await go("#/market/sell?tab=orders&sub=returns", () => !!document.querySelector("#sd-host") && !document.querySelector("#sd-host .skel"));
  await go("#/market/sell?tab=products", () => !!document.querySelector(".m54-seg"));
  await go("#/market/sell", () => !!document.querySelector("#m53"));
  assert.deepEqual(errors, []);
});
