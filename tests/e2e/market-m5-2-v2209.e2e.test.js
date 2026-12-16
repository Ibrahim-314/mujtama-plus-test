/* v2.209.0 «السوق M5-2 — إدارة المنتجات», PHONE ONLY (390×844), real server + build.
 * «منتجاتي»: six status filters with counts, search, seven sorts, card facts (price, status, quantity, views, options, publish time),
 * per-product actions (schedule, publish, pause, duplicate, delete), selection with confirm + per-product result + price undo,
 * loading / empty / no-results / failed states. Add form in four steps (photos upload, reorder, cover, alt, AI-free path, options
 * summing the quantity, preview, publish / draft). Edit form in tabs: changed fields marked, summary, PATCH carries only the changes,
 * discard, a server error lands on its field by code. Another seller's product cannot be edited. Arabic + English, light + dark,
 * no horizontal scroll, axe (wcag2a/aa) serious+critical on the new parts. MK_SHOTS=<dir> saves screenshots. */
const test = require("node:test"),
  assert = require("node:assert"),
  path = require("node:path"),
  fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, ME, OTHER;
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
  await P.screenshot({ path: path.join(SHOTS, name + ".png") });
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
    quantity: 5,
    delivery: "shipping",
    images: [await upload()],
    ...extra
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.listing.id;
};
const mine = async () => (await call("GET", "/api/me/market/listings")).body.items;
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
/* #view clips sideways overflow, so also check that nothing in the form sticks out of the phone width (the tabs scroll inside) */
const noClip = () =>
  P.evaluate(() => {
    const W = innerWidth;
    return [...document.querySelectorAll("#view *")]
      .filter(el => el.offsetParent && !el.closest(".m52-tabs") && (r => r.width && (r.right > W + 1 || r.left < -1))(el.getBoundingClientRect()))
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
/* Arabic left in the UI chrome under `sel` (user content and inputs excluded) */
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
const productsReady = () => !!document.querySelector("#m52 .m52-row, #m52 .m52-state:not([hidden]), .m52-err");
const L = {};

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", e =>
    errors.push(
      String(e) +
        " @ " +
        String(e.stack || "")
          .split("\n")
          .slice(1, 3)
          .join(" ")
    )
  );
  // another seller with one product (a second browser context, its own session)
  const c2 = await S.browser.newContext(MOBILE),
    p2 = await c2.newPage();
  await onboard(p2, S.base, "m52_other", "متجر آخر");
  await onboard(P, S.base, "m52_seller", "دار الورد");
  ME = await P.evaluate(() => DB.me);
  const Pm = P;
  P = p2;
  OTHER = await mkListing({ title: "منتج البائع الآخر", price: 3 });
  P = Pm;
  await c2.close();
  // the seller's own products, one per status
  L.oud = await mkListing({ title: "عطر دهن العود الملكي", price: 4.5, quantity: 14 });
  await call("PUT", `/api/market/v5/listing/${L.oud}/variants`, {
    variants: [
      { attrs: { size: "12 ml" }, stock: 6 },
      { attrs: { size: "24 ml" }, stock: 5, priceDelta: 3 },
      { attrs: { size: "24 ml", color: "أسود" }, stock: 3, priceDelta: 3.5 }
    ]
  });
  L.musk = await mkListing({ title: "مسك الطهارة الأبيض", price: 1.2, quantity: 2 });
  L.bakh = await mkListing({ title: "بخور كمبودي فاخر", price: 2.8, quantity: 20, status: "draft" });
  await call("POST", `/api/market/v6/listings/${L.bakh}/schedule`, { at: new Date(Date.now() + 3 * 864e5).toISOString() });
  L.gift = await mkListing({ title: "طقم هدية العيد", price: 9, quantity: 5, status: "draft" });
  L.rose = await mkListing({ title: "عطر ورد طائفي", price: 3.4, quantity: 8, status: "paused" });
  L.burn = await mkListing({ title: "مبخرة سيراميك", price: 2, quantity: 0 });
});
test.beforeEach(() => S?.app?.ctx?.rl?.w?.clear?.()); // the per-member posting limit is not under test here
test.after(async () => {
  await ctx?.close();
  await S?.close();
});

test("«منتجاتي»: six filters with counts, card facts, search, sort, no h-scroll", async () => {
  await go("#/market/sell?tab=products", productsReady);
  const r = await P.evaluate(() => ({
    chips: [...document.querySelectorAll("#m52-chips [data-f]")].map(b => [b.dataset.f, b.querySelector("b").textContent]),
    rows: document.querySelectorAll("#m52 .m52-row").length,
    cap: !!document.querySelector(".m52-cap")
  }));
  const n = Object.fromEntries(r.chips.map(([k, v]) => [k, v.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660)]));
  assert.deepEqual(n, { all: "6", active: "2", draft: "1", paused: "1", sold: "1", sched: "1" });
  assert.equal(r.rows, 6);
  assert.equal(r.cap, false, "fewer than 200: no limit note");
  const oud = await P.evaluate(id => document.querySelector(`.m52-row[data-id="${id}"]`).innerText, L.oud);
  assert.match(oud, /٣ خيارات/);
  assert.match(oud, /لا مشاهدات/); // no views yet: the zero form, not «٠ مشاهدة»
  assert.match(oud, /نشط/);
  assert.match(oud, /الكمية/);
  const musk = await P.evaluate(id => document.querySelector(`.m52-row[data-id="${id}"]`).innerText, L.musk);
  assert.match(musk, /بقي ٢/);
  await shot("ar-light-list");
  assert.ok(await noHScroll());
  assert.deepEqual(await axe("#m52"), []);
  // scheduled
  await P.click('#m52-chips [data-f="sched"]');
  const s = await P.evaluate(() => [...document.querySelectorAll("#m52 .m52-row")].map(x => ({ id: x.dataset.id, when: !!x.querySelector(".m52-when") })));
  assert.deepEqual(s, [{ id: L.bakh, when: true }]);
  // sold out: status sold_out (quantity 0)
  await P.click('#m52-chips [data-f="sold"]');
  assert.deepEqual(await P.evaluate(() => [...document.querySelectorAll("#m52 .m52-row")].map(x => x.dataset.id)), [L.burn]);
  await P.click('#m52-chips [data-f="all"]');
  // search
  await P.fill("#m52-q", "مسك");
  await until(() => document.querySelectorAll("#m52 .m52-row").length === 1);
  await P.fill("#m52-q", "لا يوجد شيء كهذا");
  await until(() => !document.querySelector("#m52-none").hidden && /لا شيء يطابق/.test(document.querySelector("#m52-none").textContent));
  await P.click("#m52-clr");
  await until(() => document.querySelectorAll("#m52 .m52-row").length === 6);
  // sort: price low → high, then most viewed, then name
  await P.click("#m52-sortb");
  await P.click("input[name=m52-sort][value=price_asc]");
  await P.click("#m52-sok");
  const prices = await P.evaluate(() => [...document.querySelectorAll("#m52 .m52-row")].map(x => x.dataset.id));
  assert.deepEqual(prices, [L.musk, L.burn, L.bakh, L.rose, L.oud, L.gift]);
  await P.click("#m52-sortb");
  await P.click("input[name=m52-sort][value=price_desc]");
  await P.click("#m52-sok");
  assert.equal(await P.evaluate(() => document.querySelector("#m52 .m52-row").dataset.id), L.gift);
  await P.click("#m52-sortb");
  await P.click("input[name=m52-sort][value=stock]");
  await P.click("#m52-sok");
  assert.equal(await P.evaluate(() => document.querySelector("#m52 .m52-row").dataset.id), L.burn);
  await P.click("#m52-sortb");
  await shot("ar-light-sort");
  await P.click("input[name=m52-sort][value=new]");
  await P.click("#m52-sok");
});

test("states: loading skeleton, failed + retry, empty, 200 limit note", async () => {
  await P.route("**/api/me/market/listings*", async route => {
    await new Promise(r => setTimeout(r, 2500));
    await route.continue().catch(() => {});
  });
  await go("#/market/sell?tab=products", () => !!document.querySelector(".m52-load .m52-sk"));
  await shot("ar-light-loading");
  await until(() => document.querySelectorAll("#m52 .m52-row").length === 6);
  await P.unroute("**/api/me/market/listings*");
  // failure, then retry
  await P.route("**/api/me/market/listings*", route =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "خطأ", code: "server_error" }) })
  );
  await go("#/market/sell?tab=products", () => !!document.querySelector(".m52-err"));
  await shot("ar-light-error");
  await P.unroute("**/api/me/market/listings*");
  await P.click("#m52-retry");
  await until(() => document.querySelectorAll("#m52 .m52-row").length === 6);
  // empty
  await P.route("**/api/me/market/listings*", route =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], next: null }) })
  );
  await go("#/market/sell?tab=products", () => /ابدأ بأول منتج/.test(document.querySelector("#m52-none")?.textContent || ""));
  assert.equal(await P.evaluate(() => document.querySelector("#m52-selb").hidden), true);
  await shot("ar-light-empty");
  await P.unroute("**/api/me/market/listings*");
  // 200 rows → the limit is said, never «all»
  const one = (await mine())[0];
  await P.route("**/api/me/market/listings*", route =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => ({ ...one, id: "x" + i })), next: null })
    })
  );
  await go("#/market/sell?tab=products", () => !!document.querySelector(".m52-cap"));
  assert.match(await P.evaluate(() => document.querySelector(".m52-cap").textContent), /أحدث ٢٠٠ منتج فقط، والأعداد محسوبة منها وحدها/);
  // the counts never pass for the whole catalogue: «all» reads 200+, the summary says «of the newest 200»
  assert.equal(await P.evaluate(() => document.querySelector('.m52-chip[data-f="all"] b').textContent), "٢٠٠+");
  assert.match(await P.evaluate(() => document.querySelector("#m52-sum").textContent), /٢٠٠ منتج\s*من أحدث ٢٠٠/);
  // under the limit: no note, no «+»
  await P.unroute("**/api/me/market/listings*");
  await P.route("**/api/me/market/listings*", route =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: Array.from({ length: 21 }, (_, i) => ({ ...one, id: "y" + i })), next: null })
    })
  );
  await go("#/market/sell?tab=products", () => document.querySelectorAll("#m52 .m52-row").length === 21);
  assert.equal(await P.evaluate(() => !!document.querySelector(".m52-cap")), false);
  assert.equal(await P.evaluate(() => document.querySelector('.m52-chip[data-f="all"] b').textContent), "٢١");
  assert.match(await P.evaluate(() => document.querySelector("#m52-sum").textContent), /٢١ منتجاً/);
  // 21 selected → the delete sheet counts them right (cancelled, nothing sent)
  await P.click("#m52-selb");
  await P.click("#m52-all");
  await P.click('[data-bulk="delete"]');
  await P.waitForSelector("#sheet [role=alertdialog]");
  assert.equal(await P.evaluate(() => document.querySelector("#m52-bh").textContent), "حذف ٢١ منتجاً؟");
  await P.click("#m52-bx");
  await P.unroute("**/api/me/market/listings*");
});

test("counts: Arabic forms for 0 · 1 · 2 · 3 · 11 · 21 · 100 · 103, and their English", async () => {
  await go("#/market/sell?tab=products", productsReady);
  const ns = [0, 1, 2, 3, 11, 21, 100, 103];
  const got = await P.evaluate(ns => Object.fromEntries(["prod", "prodG", "opt", "view"].map(k => [k, ns.map(n => window.MPM52.plural(n, k))])), ns);
  assert.deepEqual(got.prod, ["لا منتجات", "منتج واحد", "منتجان", "٣ منتجات", "١١ منتجاً", "٢١ منتجاً", "١٠٠ منتج", "١٠٣ منتجات"]);
  assert.deepEqual(got.prodG, ["لا منتجات", "منتج واحد", "منتجين", "٣ منتجات", "١١ منتجاً", "٢١ منتجاً", "١٠٠ منتج", "١٠٣ منتجات"]);
  assert.deepEqual(got.opt, ["لا خيارات", "خيار واحد", "خياران", "٣ خيارات", "١١ خياراً", "٢١ خياراً", "١٠٠ خيار", "١٠٣ خيارات"]);
  assert.deepEqual(got.view, ["لا مشاهدات", "مشاهدة واحدة", "مشاهدتان", "٣ مشاهدات", "١١ مشاهدة", "٢١ مشاهدة", "١٠٠ مشاهدة", "١٠٣ مشاهدات"]);
  // on the cards: the oud has three options and no views yet
  assert.match(await P.evaluate(id => document.querySelector(`.m52-row[data-id="${id}"] .m52-m2`).textContent, L.oud), /لا مشاهدات\s*٣ خيارات/);
  // English: every form (and every sentence that carries one) has its catalogue entry, with the right number
  await setLang("en");
  await go("#/market/sell?tab=products", productsReady);
  const en = await P.evaluate(
    ([got]) => {
      const t = s => window.MPI18n.lookup(s, "en");
      const out = {};
      for (const k of ["prod", "opt", "view"]) out[k] = got[k].map(t);
      out.del = got.prodG.slice(1).map(x => t(`حذف ${x}؟`));
      out.qty = got.prodG.slice(1).map(x => t(`تعديل الكمية لـ ${x}`));
      out.price = got.prodG.slice(1).map(x => t(`تعديل السعر لـ ${x}`));
      out.apply = got.prodG.slice(1).map(x => t(`طبّق على ${x}`));
      return out;
    },
    [got]
  );
  assert.deepEqual(en.prod, ["No products", "one product", "2 products", "3 products", "11 products", "21 products", "100 products", "103 products"]);
  assert.deepEqual(en.opt, ["No options", "1 option", "2 options", "3 options", "11 options", "21 options", "100 options", "103 options"]);
  assert.deepEqual(en.view, ["No views", "1 view", "2 views", "3 views", "11 views", "21 views", "100 views", "103 views"]);
  assert.deepEqual(en.del, [
    "Delete 1 product?",
    "Delete 2 products?",
    "Delete 3 products?",
    "Delete 11 products?",
    "Delete 21 products?",
    "Delete 100 products?",
    "Delete 103 products?"
  ]);
  for (const k of ["qty", "price", "apply"]) {
    assert.ok(
      en[k].every(x => x && !/[\u0600-\u06ff]/.test(x)),
      k + ": " + JSON.stringify(en[k])
    );
    assert.match(en[k][0], /1 product$/);
    assert.match(en[k][4], /21 products$/);
  }
  await setLang("ar");
});

test("per-product actions: switch, schedule, cancel schedule, publish, duplicate, delete confirm", async () => {
  await go("#/market/sell?tab=products", () => document.querySelectorAll("#m52 .m52-row").length === 6);
  // the switch pauses an active product
  await P.click(`[data-tg="${L.musk}"]`);
  await until(id => document.querySelector(`[data-tg="${id}"]`)?.getAttribute("aria-checked") === "false", L.musk);
  assert.equal((await mine()).find(x => x.id === L.musk).status, "paused");
  await P.click(`[data-tg="${L.musk}"]`);
  await until(id => document.querySelector(`[data-tg="${id}"]`)?.getAttribute("aria-checked") === "true", L.musk);
  // a draft: the menu offers publish + schedule
  await P.click(`[data-m52-more="${L.gift}"]`);
  await P.waitForSelector("#m52-ah");
  const acts = await P.evaluate(() => [...document.querySelectorAll("#sheet [data-act]")].map(b => b.dataset.act));
  assert.deepEqual(acts, ["publish", "schedule", "dup", "delete"]);
  await shot("ar-light-actions");
  await P.click('#sheet [data-act="schedule"]');
  await P.waitForSelector("#m52-sat");
  const when = await P.evaluate(() => {
    const d = new Date(Date.now() + 2 * 864e5);
    d.setSeconds(0, 0);
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  });
  await P.fill("#m52-sat", when);
  await P.click("#m52-sgo");
  await until(id => !!document.querySelector(`.m52-row[data-id="${id}"] .m52-when`), L.gift);
  assert.ok((await mine()).find(x => x.id === L.gift).scheduledAt);
  // cancel the schedule
  await P.click(`[data-m52-more="${L.gift}"]`);
  await P.click('#sheet [data-act="unschedule"]');
  await until(id => document.querySelector(`.m52-row[data-id="${id}"]`) && !document.querySelector(`.m52-row[data-id="${id}"] .m52-when`), L.gift);
  assert.equal((await mine()).find(x => x.id === L.gift).scheduledAt, null);
  // publish now
  await P.click(`[data-m52-more="${L.gift}"]`);
  await P.click('#sheet [data-act="publish"]');
  await until(id => /نشط/.test(document.querySelector(`.m52-row[data-id="${id}"] .m52-st`)?.textContent || ""), L.gift);
  assert.equal((await mine()).find(x => x.id === L.gift).status, "active");
  // delete asks first; cancel keeps it
  await P.click(`[data-m52-more="${L.rose}"]`);
  await P.click('#sheet [data-act="delete"]');
  await P.waitForSelector("#mk-cgo");
  assert.match(await P.evaluate(() => document.querySelector("#mk-ct").textContent), /حذف المنتج؟/);
  await P.click("#mk-cx");
  assert.ok((await mine()).some(x => x.id === L.rose));
  // duplicate → the copy opens in the edit form as a draft
  const n0 = (await mine()).length;
  await go("#/market/sell?tab=products", productsReady);
  await P.click(`[data-m52-more="${L.oud}"]`);
  await P.click('#sheet [data-act="dup"]');
  await until(() => /^#\/market\/edit\//.test(location.hash) && !!document.querySelector(".m52-edit .m52-tabs"));
  const all = await mine();
  assert.equal(all.length, n0 + 1);
  const copy = all.find(x => /\(نسخة\)$/.test(x.title));
  assert.equal(copy.status, "draft");
  assert.equal(copy.variantCount, 3);
  L.copy = copy.id;
});

test("bulk: price −10% with old → new before confirming, a result per product, undo; pause confirm; delete confirm", async () => {
  await go("#/market/sell?tab=products", productsReady);
  const before = Object.fromEntries((await mine()).map(x => [x.id, Number(x.price)]));
  await P.click("#m52-selb");
  for (const id of [L.oud, L.musk]) await P.click(`[data-sel="${id}"]`);
  assert.match(await P.evaluate(() => document.querySelector("#m52-selc").textContent), /٢/);
  await shot("ar-light-bulk");
  assert.ok(await noHScroll());
  await P.click('[data-bulk="price"]');
  await P.waitForSelector("#m52-bv");
  assert.equal(await P.evaluate(() => document.querySelector("#m52-bgo").disabled), true);
  await P.fill("#m52-bv", "500");
  assert.match(await P.evaluate(() => document.querySelector("#m52-be").textContent), /-90٪/);
  await P.fill("#m52-bv", "-10");
  await until(() => !document.querySelector("#m52-pv").hidden);
  const pv = await P.evaluate(() => [...document.querySelectorAll("#m52-pvl .pp")].map(x => x.textContent.replace(/\s+/g, " ").trim()));
  assert.equal(pv.length, 2);
  assert.ok(
    pv.some(t => /4\.5 → 4\.05|٤٫٥ → ٤٫٠٥/.test(t)),
    pv.join("|")
  );
  await shot("ar-light-bulk-price");
  await P.click("#m52-bgo");
  await P.waitForSelector("#m52-rh");
  assert.match(await P.evaluate(() => document.querySelector("#sheet .m52-sub").textContent), /تم ٢ من ٢/);
  const after = Object.fromEntries((await mine()).map(x => [x.id, Number(x.price)]));
  assert.equal(after[L.oud], 4.05);
  assert.equal(after[L.musk], 1.08);
  await shot("ar-light-bulk-result");
  await P.click("#m52-undo");
  await until(() => /تم ٢ من ٢/.test(document.querySelector("#sheet .m52-sub")?.textContent || "") && !document.querySelector("#m52-undo"));
  const back = Object.fromEntries((await mine()).map(x => [x.id, Number(x.price)]));
  assert.equal(back[L.oud], before[L.oud]);
  assert.equal(back[L.musk], before[L.musk]);
  await P.click("#m52-rok");
  // pause: confirm, skip what cannot change, per-product result
  await until(productsReady);
  await P.click("#m52-selb");
  for (const id of [L.oud, L.gift, L.bakh]) await P.click(`[data-sel="${id}"]`);
  await P.click('[data-bulk="paused"]');
  await P.waitForSelector("#m52-bgo");
  assert.match(await P.evaluate(() => document.querySelector("#sheet .m52-note").textContent), /سيُتخطى ١/);
  await P.click("#m52-bgo");
  await P.waitForSelector("#m52-rh");
  assert.match(await P.evaluate(() => document.querySelector("#sheet .m52-sub").textContent), /تم ٢ من ٢/);
  const st = Object.fromEntries((await mine()).map(x => [x.id, x.status]));
  assert.equal(st[L.oud], "paused");
  assert.equal(st[L.gift], "paused");
  assert.equal(st[L.bakh], "draft");
  await P.click("#m52-rok");
  await call("PATCH", `/api/market/listings/${L.oud}`, { status: "active" });
  await call("PATCH", `/api/market/listings/${L.gift}`, { status: "active" });
  // delete: an alert dialog with the count; cancel deletes nothing
  await go("#/market/sell?tab=products", productsReady);
  await P.click("#m52-selb");
  await P.click(`[data-sel="${L.copy}"]`);
  await P.click('[data-bulk="delete"]');
  await P.waitForSelector("#sheet [role=alertdialog]");
  await shot("ar-light-bulk-delete");
  await P.click("#m52-bx");
  assert.ok((await mine()).some(x => x.id === L.copy));
  await P.click('[data-bulk="delete"]');
  await P.click("#m52-bgo");
  await P.waitForSelector("#m52-rh");
  assert.ok(!(await mine()).some(x => x.id === L.copy));
  await P.click("#m52-rok");
});

test("bulk on several products: partial failure shows each product's reason; status runs per product and keeps ownership", async () => {
  // stock on three: the one with options is skipped with its reason, the other two change
  await go("#/market/sell?tab=products", productsReady);
  const q0 = Object.fromEntries((await mine()).map(x => [x.id, x.quantity]));
  await P.click("#m52-selb");
  for (const id of [L.oud, L.musk, L.rose]) await P.click(`[data-sel="${id}"]`);
  await P.click('[data-bulk="stock"]');
  // v2.211 «M5-4» (approved): the quantity action opens the inventory bulk sheet — «add» by default, before → after, options skipped
  await P.waitForSelector("#m54-pv li");
  assert.equal(await P.evaluate(() => document.querySelector('input[name="m54-bm"]:checked').value), "add");
  await P.check('input[name="m54-bm"][value="set"]');
  assert.match(await P.evaluate(() => document.querySelector("#m54-bh").textContent), /ضبط الكمية لـ منتجين/);
  await P.fill("#m54-bq", "9");
  await P.click("#m54-bgo");
  await P.waitForSelector(".m54-res li");
  const rows = await P.evaluate(() => [...document.querySelectorAll("#sheet .m54-res li")].map(li => ({ ok: li.className, t: li.textContent })));
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(r => r.ok === "ok").length, 2);
  const skipped = rows.filter(r => r.ok === "");
  assert.equal(skipped.length, 1);
  assert.match(skipped[0].t, /عطر دهن العود الملكي.*خيارات/);
  const q1 = Object.fromEntries((await mine()).map(x => [x.id, x.quantity]));
  assert.equal(q1[L.musk], 9);
  assert.equal(q1[L.rose], 9);
  assert.equal(q1[L.oud], q0[L.oud]);
  await P.click("#m54-bdone");
  await call("PATCH", `/api/market/listings/${L.musk}`, { quantity: q0[L.musk] });
  await call("PATCH", `/api/market/listings/${L.rose}`, { quantity: q0[L.rose] });
  // pause on two where the server refuses one (as it does for someone else's product): one ok, one with the server's reason
  await go("#/market/sell?tab=products", productsReady);
  const seen = [];
  await P.route("**/api/market/listings/*", async route => {
    const r = route.request();
    if (r.method() !== "PATCH") return route.continue();
    seen.push(r.url());
    if (r.url().endsWith(L.musk))
      return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "ليس إعلانك", code: "forbidden" }) });
    return route.continue();
  });
  await P.click("#m52-selb");
  for (const id of [L.oud, L.musk]) await P.click(`[data-sel="${id}"]`);
  await P.click('[data-bulk="paused"]');
  await P.waitForSelector("#m52-bgo");
  await P.click("#m52-bgo");
  await P.waitForSelector("#m52-rh");
  await P.unroute("**/api/market/listings/*");
  assert.match(await P.evaluate(() => document.querySelector("#sheet .m52-sub").textContent), /تم ١ من ٢/);
  const r2 = await P.evaluate(() => [...document.querySelectorAll("#sheet .m52-res li")].map(li => [li.className, li.textContent]));
  assert.equal(r2.length, 2);
  assert.ok(
    r2.some(([c, t]) => c === "no" && /مسك الطهارة الأبيض/.test(t) && /ليس لك/.test(t)),
    JSON.stringify(r2)
  );
  assert.equal(seen.length, 2);
  const st = Object.fromEntries((await mine()).map(x => [x.id, x.status]));
  assert.equal(st[L.oud], "paused");
  assert.equal(st[L.musk], "active");
  await P.click("#m52-rok");
  await call("PATCH", `/api/market/listings/${L.oud}`, { status: "active" });
  // the real API: another seller's product never changes through bulk or PATCH
  const b = await call("POST", "/api/market/v6/listings/bulk", { ids: [L.musk, OTHER], action: "stock", value: 1 });
  assert.deepEqual(b.body.done, [L.musk]);
  assert.equal(b.body.failed[0].id, OTHER);
  assert.equal((await call("PATCH", `/api/market/listings/${OTHER}`, { status: "paused" })).status, 403);
  await call("PATCH", `/api/market/listings/${L.musk}`, { quantity: q0[L.musk] });
});

test("add product in four steps: photos (upload, reorder, cover, alt), details, price, options sum, preview, publish", async () => {
  // the existing «ملموس ولا رقمي؟» choice stays first (the digital form is separate); physical opens the four steps
  await go("#/market/new", () => !!document.querySelector(".mk3-new #mk-next"));
  await P.click("#mk-next");
  await until(() => !!document.querySelector(".m52-new .m52-steps"));
  assert.equal(await P.evaluate(() => location.hash), "#/market/new?kind=physical");
  assert.equal(await P.evaluate(() => document.querySelectorAll(".m52-steps li").length), 4);
  assert.deepEqual(await P.evaluate(() => [...document.querySelectorAll(".m52-p")].map(p => p.hidden)), [false, true, true, true]);
  // next with nothing → the step's own errors, the step stays
  await P.click("#m52-next");
  assert.match(await P.evaluate(() => document.querySelector("#mk-e-images").textContent), /صورة واحدة على الأقل/);
  assert.match(await P.evaluate(() => document.querySelector("#mk-e-title").textContent), /عنواناً/);
  assert.equal(await P.evaluate(() => document.querySelector("#m52-p0").hidden), false);
  await shot("ar-light-add-errors");
  const buf = Buffer.from(PNG_HEX, "hex");
  await P.setInputFiles("#mk-files", [
    { name: "a.png", mimeType: "image/png", buffer: buf },
    { name: "b.png", mimeType: "image/png", buffer: buf }
  ]);
  await until(() => document.querySelectorAll("#mk-imgs li img").length === 2);
  const ids0 = await P.evaluate(() => [...document.querySelectorAll("#mk-imgs [data-alt]")].map(x => x.dataset.alt));
  assert.deepEqual(ids0, ["0", "1"]);
  // alt text for each, then move the second photo forward → it becomes the cover
  await P.fill('#mk-imgs [data-alt="1"]', "العلبة الخشبية");
  await P.fill('#mk-imgs [data-alt="0"]', "زجاجة العود");
  await P.click('#mk-imgs [data-mv="-1"][data-i="1"]');
  assert.equal(await P.evaluate(() => document.querySelector('#mk-imgs [data-alt="0"]').value), "العلبة الخشبية");
  await P.fill("#mk-title", "عطر عود جديد للاختبار");
  await P.fill("#mk-description", "وصف تجريبي");
  await shot("ar-light-add-1");
  await P.click("#m52-next");
  assert.equal(await P.evaluate(() => document.querySelector("#m52-p1").hidden), false);
  await P.fill("#mk-price", "3.25");
  await P.selectOption("#mk-category", "crafts");
  await shot("ar-light-add-2");
  await P.click("#m52-next");
  // options: the S–XL preset; the quantity becomes their sum (v5, unchanged)
  await P.click('#mk5-ved [data-pre="size"]');
  await until(() => document.querySelectorAll("#mk5-vrows .mk5-vr").length === 4);
  assert.equal(await P.evaluate(() => document.querySelector("#mk-quantity").readOnly), true);
  assert.equal(await P.evaluate(() => document.querySelector("#mk-quantity").value), "4");
  await shot("ar-light-add-3");
  await P.click("#m52-next");
  assert.equal(await P.evaluate(() => document.querySelector("#m52-next").hidden), true);
  const pv = await P.evaluate(() => document.querySelector("#m52-pvc").innerText);
  assert.match(pv, /عطر عود جديد للاختبار/);
  assert.match(pv, /3\.25 π/);
  assert.match(pv, /S/);
  assert.equal(await P.evaluate(() => !!document.querySelector("#mk6-schf")), true, "scheduling stays in step 4");
  await shot("ar-light-add-4");
  assert.ok(await noHScroll());
  await P.click("#mk-save");
  await until(() => /^#\/market\/item\//.test(location.hash));
  const nl = (await mine()).find(x => x.title === "عطر عود جديد للاختبار");
  assert.ok(nl);
  assert.equal(nl.status, "active");
  assert.equal(nl.variantCount, 4);
  assert.equal(nl.quantity, 4);
  const full = (await call("GET", `/api/market/listings/${nl.id}`)).body.listing;
  assert.deepEqual(
    full.images.map(x => x.alt),
    ["العلبة الخشبية", "زجاجة العود"]
  );
  L.fresh = nl.id;
});

test("save as draft from any step (current behaviour: the full server rules)", async () => {
  await go("#/market/new?kind=physical", () => !!document.querySelector(".m52-new #m52-dtop"));
  const buf = Buffer.from(PNG_HEX, "hex");
  await P.setInputFiles("#mk-files", [{ name: "a.png", mimeType: "image/png", buffer: buf }]);
  await until(() => document.querySelectorAll("#mk-imgs li img").length === 1);
  await P.fill("#mk-title", "مسودة من الخطوة الأولى");
  await P.click("#m52-dtop");
  // price and category are still empty: the submit lands on step 2 with its errors
  await until(() => !document.querySelector("#m52-p1").hidden && !!document.querySelector("#mk-e-price").textContent);
  await P.fill("#mk-price", "1");
  await P.selectOption("#mk-category", "other");
  await P.click("#m52-dtop");
  await until(() => /^#\/market\/item\//.test(location.hash));
  assert.equal((await mine()).find(x => x.title === "مسودة من الخطوة الأولى").status, "draft");
});

test("edit in tabs: changed fields marked + summary, PATCH carries only the changes, discard, server error on its field", async () => {
  await go(`#/market/edit/${L.fresh}`, () => !!document.querySelector(".m52-edit .m52-tabs") && document.querySelector("#mk-title").value);
  assert.equal(await P.evaluate(() => document.querySelectorAll(".m52-tabs [role=tab]").length), 4);
  assert.equal(await P.evaluate(() => document.querySelector("#mk-save").disabled), true, "nothing to save yet");
  assert.match(await P.evaluate(() => document.querySelector("#m52-chg").textContent), /لا تغييرات/);
  await P.fill("#mk-description", "وصف معدّل بعد النشر");
  await until(() => /تغييرات غير محفوظة/.test(document.querySelector("#m52-chg").textContent) && !!document.querySelector("#mk-w-description .m52-ed"));
  const m = await P.evaluate(() => ({
    badge: !!document.querySelector("#mk-w-description .m52-ed"),
    sum: document.querySelector("#m52-chg").textContent,
    save: document.querySelector("#mk-save").disabled
  }));
  assert.ok(m.badge);
  assert.match(m.sum, /الوصف/);
  assert.equal(m.save, false);
  await shot("ar-light-edit");
  assert.deepEqual(await noClip(), []);
  // tabs: arrow keys move, the panel follows
  await P.focus("#m52-tab0");
  await P.keyboard.press("ArrowLeft"); // RTL: left = next
  assert.equal(await P.evaluate(() => document.querySelector("#m52-p1").hidden), false);
  // the PATCH body has only the description
  const sent = [];
  P.on("request", r => {
    if (r.method() === "PATCH" && r.url().includes(`/api/market/listings/${L.fresh}`)) sent.push(r.postDataJSON());
  });
  await P.click("#mk-save");
  await until(() => /^#\/market\/item\//.test(location.hash));
  assert.deepEqual(
    sent.map(b => Object.keys(b)),
    [["description"]]
  );
  // discard: back to what was saved
  await go(`#/market/edit/${L.fresh}`, () => !!document.querySelector(".m52-edit .m52-tabs") && document.querySelector("#mk-title").value);
  await P.fill("#mk-title", "عنوان لن يُحفظ");
  await until(() => !document.querySelector("#m52-disc").disabled);
  await P.click("#m52-disc");
  await P.click("#mk-cgo");
  await until(() => document.querySelector("#mk-title")?.value === "عطر عود جديد للاختبار" && !!document.querySelector(".m52-tabs"));
  // a server error by code lands on its field and its tab
  await P.route(`**/api/market/listings/${L.fresh}`, route =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "الموقع: من 0 إلى 120 حرفاً", code: "listing_invalid" }) })
      : route.continue()
  );
  await P.click("#m52-tab3");
  await P.fill("#mk-location", "جدة");
  await P.click("#m52-tab0");
  await P.click("#mk-save");
  await until(() => !!document.querySelector("#mk-e-location").textContent && !document.querySelector("#m52-p3").hidden);
  await shot("ar-light-edit-error");
  await P.unroute(`**/api/market/listings/${L.fresh}`);
  assert.equal(await P.evaluate(() => document.querySelector("#mk-location").getAttribute("aria-invalid")), "true");
});

test("another seller's product: the edit form refuses, the API too", async () => {
  await go(`#/market/edit/${OTHER}`, () => !!document.querySelector("#mk-h"));
  assert.equal(await P.evaluate(() => !!document.querySelector("#mk-form")), false);
  assert.equal((await call("DELETE", `/api/market/listings/${OTHER}`)).status, 403);
  assert.equal((await call("PATCH", `/api/market/listings/${OTHER}`, { price: 1 })).status, 403);
});

for (const [lang, mode] of [
  ["ar", "dark"],
  ["en", "light"],
  ["en", "dark"]
]) {
  test(`${lang} ${mode}: list, actions, add steps, edit tabs — translated, ${lang === "en" ? "LTR" : "RTL"}, no h-scroll, axe`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    await setLang(lang);
    await go("#/market/sell?tab=products", productsReady);
    assert.equal(await P.evaluate(() => getComputedStyle(document.querySelector("#m52")).direction), lang === "en" ? "ltr" : "rtl");
    assert.ok(await noHScroll());
    await shot(`${lang}-${mode}-list`);
    const left = [];
    if (lang === "en") left.push(...(await arabicLeft("#m52")));
    const ax1 = await axe("#m52");
    await P.click(`[data-m52-more="${L.gift}"]`);
    await P.waitForSelector("#m52-ah");
    if (lang === "en") left.push(...(await arabicLeft("#sheet")));
    await shot(`${lang}-${mode}-actions`);
    await P.evaluate(() => closeSheet());
    await P.click("#m52-selb");
    await P.click(`[data-sel="${L.oud}"]`);
    await P.click('[data-bulk="price"]');
    await P.fill("#m52-bv", "-10");
    await until(() => !document.querySelector("#m52-pv").hidden);
    if (lang === "en") left.push(...(await arabicLeft("#sheet")));
    await shot(`${lang}-${mode}-bulk-price`);
    await P.evaluate(() => closeSheet());
    await go("#/market/new?kind=physical", () => !!document.querySelector(".m52-new .m52-steps"));
    assert.ok(await noHScroll());
    await shot(`${lang}-${mode}-add`);
    if (lang === "en") left.push(...(await arabicLeft(".m52-f")));
    const ax2 = await axe(".m52-f .m52-nav, .m52-f .m52-p:not([hidden]), .m52-f .m52-foot");
    if (lang === "en") {
      // every step at once, with option rows, for the translation check
      await P.evaluate(() => document.querySelectorAll(".m52-p").forEach(p => (p.hidden = false)));
      await P.click('#mk5-ved [data-pre="size"]');
      await P.waitForTimeout(400);
      left.push(...(await arabicLeft(".m52-f")));
    }
    await go(`#/market/edit/${L.fresh}`, () => !!document.querySelector(".m52-edit .m52-tabs") && document.querySelector("#mk-title").value);
    await P.fill("#mk-description", "تعديل للمعاينة " + lang);
    await until(() => !document.querySelector("#m52-disc").disabled);
    assert.ok(await noHScroll());
    await shot(`${lang}-${mode}-edit`);
    assert.deepEqual(await noClip(), []);
    if (lang === "en") left.push(...(await arabicLeft(".m52-f")));
    const ax3 = await axe(".m52-f .m52-nav, .m52-f .m52-p:not([hidden]), .m52-f .m52-foot");
    await P.click("#m52-disc");
    await P.click("#mk-cgo");
    await P.waitForTimeout(600);
    assert.deepEqual([...new Set(left)], [], "untranslated: " + JSON.stringify([...new Set(left)]));
    assert.deepEqual([...ax1, ...ax2, ...ax3], []);
  });
}

test("buying is untouched: another seller's product page still offers the cart and escrow pay", async () => {
  await setLang("ar");
  await P.emulateMedia({ colorScheme: "light" });
  await go(`#/market/item/${OTHER}`, () => !!document.querySelector(".mk3-bar, #mk-bar"));
  const t = await P.evaluate(() => document.querySelector(".mk3-bar, #mk-bar").innerText);
  assert.match(t, /الضمان|السلة|اشتر/);
  assert.deepEqual(errors, []);
});
