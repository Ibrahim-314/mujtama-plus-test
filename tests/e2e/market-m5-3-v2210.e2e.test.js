/* v2.210.0 «السوق M5-3 — الرئيسية في لوحة البائع», PHONE ONLY (390×844), real server + build.
 * A new store (start checklist, «لم تحقق مبيعات بعد», no chart / growth figure / zero alerts) and a store whose orders are the audit
 * example (fixtures written straight into the test database, as market.e2e does: 53 gross · 15 refunded · 3 fees from the ledger
 * line · 0.8 pending · 34.2 net · 27 released · 7.2 held after fee, plus an unpaid and a cancelled-before-payment order). Checks the
 * figures on the card and in «كيف حسبنا», attention rows in the approved order, five unique activity rows, the three ranges, every
 * shortcut, loading / error / retry, no duplicate reads on load, Arabic + English × light + dark, no horizontal scroll at 390 px,
 * axe (wcag2a/aa) serious+critical on the new parts. MK_SHOTS=<dir> saves screenshots. */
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
    document.querySelector(".m53-scr")?.remove();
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
    return [...document.querySelectorAll("#m53 *")]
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
const homeReady = () => !!document.querySelector("#m53, .m53-err");
const text = sel => P.evaluate(sel => document.querySelector(sel)?.innerText || "", sel);
const U = 1e7;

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
  const c2 = await S.browser.newContext(MOBILE),
    p2 = await c2.newPage();
  await onboard(p2, S.base, "m53_buyer", "مشتري");
  BUYER = await p2.evaluate(() => DB.me);
  await c2.close();
  await onboard(P, S.base, "m53_seller", "دار الورد");
  ME = await P.evaluate(() => DB.me);
});
test.beforeEach(() => S?.app?.ctx?.rl?.w?.clear?.());
test.after(async () => {
  await ctx?.close();
  await S?.close();
});

test("new store: the start checklist first, «لم تحقق مبيعات بعد», no chart, no growth figure, no zero alerts", async () => {
  await go("#/market/sell", homeReady);
  assert.equal(await P.evaluate(() => document.querySelector('[data-sd-tab="home"]').getAttribute("aria-selected")), "true", "الرئيسية is the default tab");
  assert.equal(await P.evaluate(() => document.querySelector("#m53 > section")?.classList.contains("m53-start")), true, "checklist first");
  assert.match(await text(".m53-start"), /أهلاً بمتجرك الجديد/);
  assert.match(await text("#m53-sum"), /لم تحقق مبيعات بعد/);
  assert.equal(await P.$(".m53-sp"), null);
  assert.equal(await P.$(".m53-tr"), null);
  assert.equal(await P.$(".m53-k3"), null);
  assert.equal(await P.$("#m53-att"), null);
  assert.match(await text(".m53-ok"), /ما فيه شي ينتظرك الآن/);
  assert.ok(await noHScroll());
  await shot("new-store");
});

test("seed the audit example (fixtures) + stock / offer rows", async () => {
  const db = S.app.ctx.db,
    now = new Date().toISOString(),
    L1 = await mkListing({ title: "عطر دهن العود الملكي", price: 20 });
  await mkListing({ title: "مسك الطهارة الأبيض", price: 3, quantity: 2 });
  await mkListing({ title: "بخور كمبودي فاخر", price: 3, quantity: 1 });
  await db.run("UPDATE market_listings SET quantity=0 WHERE title=$1", ["بخور كمبودي فاخر"]);
  const o = async (id, total, status, escrow, extra = {}) => {
    await db.run(
      `INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at,paid_at,completed_at,refunded_at) VALUES($1,$2,$3,$4,$5,1,$6,$6,0,$7,$8,$8,$9,$10,$11)`,
      [
        id,
        L1,
        BUYER,
        ME,
        extra.title || "عطر دهن العود الملكي",
        total * U,
        status,
        now,
        escrow ? now : null,
        extra.completed ? now : null,
        extra.refunded ? now : null
      ]
    );
    if (!escrow) return;
    const [state, fee, b, s, lfee] = escrow;
    const j = "jn_" + id;
    await db.run("INSERT INTO market_escrow(order_id,amount,fee,buyer_amount,seller_amount,state,settle_journal,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [
      id,
      total * U,
      fee * U,
      b * U,
      s * U,
      state,
      state === "held" ? null : j,
      now
    ]);
    if (lfee) await db.run("INSERT INTO ledger_entries(journal_id,account,debit,credit,created_at) VALUES($1,'platform:fees',0,$2,$3)", [j, lfee * U, now]);
  };
  await o("mo_m53a", 10, "refunded", ["refunded", 1, 10, 0, 0], { refunded: true });
  await o("mo_m53b", 20, "completed", ["released", 2, 0, 18, 2], { completed: true });
  await o("mo_m53c", 15, "completed", ["split", 1, 5, 9, 1], { completed: true });
  await o("mo_m53d", 8, "paid_held", ["held", 0.8, 0, 0, 0], { title: "طقم هدية العيد" });
  await o("mo_m53e", 5, "pending_payment", null);
  await o("mo_m53f", 7, "cancelled", null);
  await db
    .run("INSERT INTO market_offers(id,listing_id,buyer_id,seller_id,price,status,created_at,updated_at) VALUES('mf_m53',$1,$2,$3,$4,'pending',$5,$5)", [
      L1,
      BUYER,
      ME,
      15 * U,
      now
    ])
    .catch(e => assert.fail("offer fixture: " + e.message));
});

test("figures: the card, the breakdown sheet (keyboard: opens, traps, Esc returns focus) and escrow match the audit example", async () => {
  const reads = [];
  const on = r => reads.push(r.url());
  P.on("request", on);
  await go("#/market/sell", () => !!document.querySelector("#m53 .m53-net .m53-v"));
  await P.waitForTimeout(800);
  P.off("request", on);
  assert.equal(await P.$(".m53-start"), null);
  assert.equal((await text(".m53-v")).replace(/\s/g, ""), "٣٤٫٢٠π");
  const bd = await text(".m53-bd");
  assert.match(bd, /53\.00 π/);
  assert.match(bd, /−15\.00 π/);
  assert.match(bd, /−3\.80 π/, "fees on the card = charged 3 + pending 0.8");
  assert.match(await text(".m53-hold"), /8\.00 π/);
  await P.focus("#m53-how");
  await P.keyboard.press("Enter");
  await P.waitForSelector(".m53-sheet");
  const sh = await text(".m53-sheet");
  for (const re of [/53\.00 π/, /−15\.00 π/, /−3\.00 π/, /−0\.80 π/, /34\.20 π/, /27\.00 π/, /7\.20 π/, /كامل ١ · جزئي ١/, /الطلبات المدفوعة: ٤/])
    assert.match(sh, re);
  assert.equal(await P.evaluate(() => document.activeElement.classList.contains("m53-sheet")), true);
  await shot("ar-light-sheet");
  await P.keyboard.press("Escape");
  assert.equal(await P.$(".m53-sheet"), null);
  assert.equal(await P.evaluate(() => document.activeElement?.id), "m53-how");
  // one read for the whole dashboard on load: no orders list, no score, no design, no listings, no offers
  const homeReads = reads.filter(u => /\/api\/market\/v6\/seller\/home/.test(u));
  assert.equal(homeReads.length, 1, JSON.stringify(reads.filter(u => /\/api\//.test(u))));
  for (const re of [
    /\/api\/me\/market\/orders/,
    /\/api\/market\/store\/score/,
    /\/api\/market\/store\/design/,
    /\/api\/me\/market\/listings/,
    /\/api\/market\/plus\/offers/
  ])
    assert.ok(!reads.some(u => re.test(u)), "no " + re);
  assert.equal(await P.evaluate(() => document.querySelector('[data-sd-n="orders"]').textContent), "١");
  await shot("ar-light-home");
});

test("attention: approved order, real counts only; activity: five unique store events, newest first", async () => {
  const keys = await P.evaluate(() => [...document.querySelectorAll("#m53-att [data-m53-att]")].map(li => li.dataset.m53Att));
  assert.deepEqual(keys, ["ship", "offer", "soldout", "low"]);
  assert.match(await text('[data-m53-att="ship"]'), /طلب بانتظار الشحن/);
  assert.match(await text('[data-m53-att="low"]'), /مسك الطهارة الأبيض/);
  const ev = await P.evaluate(() =>
    [...document.querySelectorAll(".m53-act li")].map(li => [li.dataset.m53Ev, li.querySelector("time").getAttribute("datetime")])
  );
  assert.equal(ev.length, 5);
  assert.equal(new Set(ev.map(e => e[0])).size, 5);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i - 1][1] >= ev[i][1]);
});

test("ranges: today / 7 / 30 refetch, keep focus on the picked range, same net (all paid today)", async () => {
  for (const r of ["today", "month", "week"]) {
    await P.click(`[data-m53-r="${r}"]`);
    await until(r => document.querySelector(`[data-m53-r="${r}"]`)?.getAttribute("aria-checked") === "true" && document.activeElement?.dataset?.m53R === r, r);
    assert.equal((await text(".m53-v")).replace(/\s/g, ""), "٣٤٫٢٠π", r);
  }
});

test("shortcuts open the existing pages", async () => {
  const cases = [
    ["new", () => /^#\/market\/new/.test(location.hash)],
    ["orders", () => /tab=orders/.test(location.hash) && document.querySelector('[data-sd-tab="orders"]').getAttribute("aria-selected") === "true"],
    ["stock", () => /tab=products/.test(location.hash) && !!document.querySelector("#m52, .m52-err, .m52-load")],
    ["coupon", () => /tab=store/.test(location.hash) && document.querySelector('[data-sd-tab="store"]').getAttribute("aria-selected") === "true"],
    ["design", () => /tab=store/.test(location.hash)],
    ["perf", () => /tab=perf/.test(location.hash)],
    ["advisor", () => /tab=growth/.test(location.hash)]
  ];
  for (const [k, ok] of cases) {
    await go("#/market/sell?tab=home", () => !!document.querySelector(`[data-m53-qa]`));
    await P.click(`[data-m53-qa="${k}"]`);
    await until(ok);
  }
  await go("#/market/sell?tab=home", () => !!document.querySelector('[data-m53-qa="share"]'));
  await P.click('[data-m53-qa="share"]');
  await until(() => !!document.querySelector("#sheet [role=dialog], .mk-sheet, .st-share, #sheet:not([hidden])"));
  await P.evaluate(() => typeof closeSheet === "function" && closeSheet());
});

test("loading, error and retry", async () => {
  let mode = "slow";
  await P.route("**/api/market/v6/seller/home**", async route => {
    if (mode === "slow") {
      await new Promise(r => setTimeout(r, 1500));
      return route.continue();
    }
    if (mode === "fail")
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "server_error", message: "خطأ مؤقت" }) });
    return route.continue();
  });
  await go("#/market/sell", () => !!document.querySelector(".m53-load"));
  await until(() => !!document.querySelector("#m53"));
  mode = "fail";
  await go("#/market/sell", () => !!document.querySelector(".m53-err"));
  await shot("ar-light-error");
  mode = "ok";
  await P.click("#m53-retry");
  await until(() => !!document.querySelector("#m53 .m53-v"));
  await P.unroute("**/api/market/v6/seller/home**");
});

for (const [lang, mode] of [
  ["ar", "light"],
  ["ar", "dark"],
  ["en", "light"],
  ["en", "dark"]
]) {
  test(`${lang} ${mode}: home + breakdown — translated, ${lang === "en" ? "LTR" : "RTL"}, 390 px no h-scroll, axe`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    if (lang !== (await P.evaluate(() => DB.settings.lang || "ar"))) await setLang(lang);
    await go("#/market/sell", () => !!document.querySelector("#m53 .m53-v"));
    assert.equal(await P.evaluate(() => getComputedStyle(document.querySelector("#m53")).direction), lang === "en" ? "ltr" : "rtl");
    assert.equal(await P.evaluate(() => innerWidth), 390);
    assert.ok(await noHScroll());
    assert.deepEqual(await noClip(), []);
    await shot(`${lang}-${mode}-home`);
    const left = lang === "en" ? [...(await arabicLeft("#m53")), ...(await arabicLeft(".sd-head, .sd-tabs"))] : [];
    const ax = await axe("#m53, .sd-head, .sd-tabs");
    await P.click("#m53-det");
    await P.waitForSelector(".m53-sheet");
    if (lang === "en") left.push(...(await arabicLeft(".m53-sheet")));
    await shot(`${lang}-${mode}-sheet`);
    const ax2 = await axe(".m53-sheet");
    await P.keyboard.press("Escape");
    // product titles and the store name are the seller's own words: only Arabic outside «…» (and outside the seed names) is a miss
    assert.deepEqual(
      [...new Set(left)].filter(t => /[\u0600-\u06FF]/.test(t.replace(/«[^»]*»/g, "").replace(/،/g, "")) && !/^(عطر|مسك|بخور|طقم|دار الورد)/.test(t)),
      [],
      "untranslated"
    );
    assert.deepEqual([...ax, ...ax2], []);
  });
}

test("M5-2 untouched: «منتجاتي» still lists the products; no page errors", async () => {
  await setLang("ar");
  await P.emulateMedia({ colorScheme: "light" });
  await go("#/market/sell?tab=products", () => !!document.querySelector("#m52 .m52-row"));
  assert.ok((await P.$$("#m52 .m52-row")).length >= 3);
  assert.deepEqual(errors, []);
});
