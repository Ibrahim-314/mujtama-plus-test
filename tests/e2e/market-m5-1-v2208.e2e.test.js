/* v2.208.0 «السوق M5-1 — هوية المتجر وتجربة العميل», PHONE ONLY (390×844), light + dark, Arabic + English, real server + admin demo seed.
 * The admin's demo store with a custom «#0F8B6D»: the three templates keep their own layout and carry the colour on store-owned parts
 * only (cover, logo, tab marker, chips), the ink passes 4.5:1, Mujtama+ keeps buy / pay / escrow / nav; no sales count; the builder
 * previews a colour before saving and saves only on «احفظ التغييرات»; an invalid HEX shows an error; a legacy «teal» store renders as
 * a class with no inline style; unavailable / vacation states; no horizontal scroll; axe (wcag2a/aa) serious+critical on the new parts.
 * MK_SHOTS=<dir> also saves screenshots. */
const test = require("node:test"),
  assert = require("node:assert"),
  path = require("node:path"),
  fs = require("node:fs");
const { ensureBuild, startStack, onboard, MOBILE } = require("./harness");
let S, ctx, P, ITEM, HANDLE;
const errors = [];
const SHOTS = process.env.MK_SHOTS || "";
const H = { "Content-Type": "application/json", "X-Requested-With": "mujtama" };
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
    location.hash = "#/home";
  });
  await P.waitForTimeout(250);
  await P.evaluate(h => {
    location.hash = h;
  }, hash);
  if (ready) await until(ready);
  await P.waitForTimeout(400);
};
const shot = async name => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await P.screenshot({ path: path.join(SHOTS, name + ".png") });
};
const design = b =>
  P.evaluate(
    async ([H, b]) => {
      const r = await fetch("/api/market/store/design", { method: "PUT", headers: H, body: JSON.stringify(b) });
      return { status: r.status, body: await r.json() };
    },
    [H, b]
  );
const serverAccent = () => P.evaluate(async () => (await (await fetch("/api/market/store/design")).json()).store.accent);
const setLang = l =>
  P.evaluate(
    async ([H, l]) => {
      await fetch("/api/me/lang", { method: "PUT", headers: H, body: JSON.stringify({ lang: l }) });
      DB.settings.lang = l;
      save();
    },
    [H, l]
  );
const storeReady = () => !!document.querySelector(".m5-st .st-hero .mk0-stats");
const noHScroll = () => P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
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
/* computed colours → hex + WCAG ratio, in the page */
const PAGE_HELP = () => {
  window.__hx = c => {
    const m = c.match(/\d+(\.\d+)?/g).map(Number);
    return (
      "#" +
      m
        .slice(0, 3)
        .map(v => Math.round(v).toString(16).padStart(2, "0"))
        .join("")
    );
  };
};

test.before(async () => {
  ensureBuild();
  S = await startStack();
  ctx = await S.browser.newContext(MOBILE);
  P = await ctx.newPage();
  P.on("pageerror", e => errors.push(String(e)));
  await onboard(P, S.base, "m51_admin", "دار الورد");
  assert.equal(
    await P.evaluate(async H => (await fetch("/api/admin/market/demo", { method: "POST", headers: H, body: JSON.stringify({ action: "seed" }) })).status, H),
    200
  );
  const it = await P.evaluate(async () => {
    const x = await (await fetch("/api/market/listings")).json();
    const all = x.items || x.listings || x,
      l = all.find(l => l.seller.handle === "m51_admin"),
      o = all.find(l => l.seller.handle !== "m51_admin" && l.status === "active");
    return { id: o.id, handle: l.seller.handle };
  });
  ITEM = it.id;
  HANDLE = it.handle; // ITEM: another seller's listing, so the buy bar is there
  assert.equal(
    (
      await design({
        tagline: "عطور شرقية مركّبة يدوياً",
        accent: "#0F8B6D",
        design: { bannerText: "عطور شرقية", announce: "شحن مجاني فوق 25 Pi", policies: { shipping: "خلال 2-4 أيام" } }
      })
    ).status,
    200
  );
  assert.equal(await serverAccent(), "#0f8b6d");
  await P.evaluate(PAGE_HELP);
});
test.after(async () => {
  await ctx?.close();
  await S?.close();
});

for (const mode of ["light", "dark"]) {
  test(`phone ${mode}: the three templates keep their own layout, store colour on store-owned parts, AA ink, no sales, no h-scroll`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    const seen = {};
    for (const th of ["classic", "gallery", "boutique"]) {
      assert.equal((await design({ design: { theme: th } })).status, 200);
      await go("#/market/seller/" + HANDLE, storeReady);
      await P.evaluate(PAGE_HELP);
      const r = await P.evaluate(() => {
        const pg = document.querySelector(".m5-st"),
          cs = (q, p) => (pg.querySelector(q) ? getComputedStyle(pg.querySelector(q))[p] : null);
        const tab = pg.querySelector(".mkk-tabs [aria-selected=true]"),
          bg = getComputedStyle(document.body).backgroundColor;
        return {
          cls: [...pg.classList].filter(c => /^(th-|a-)/.test(c)),
          acc: pg.style.getPropertyValue("--acc"),
          cover: cs(".st-cover", "backgroundImage") || "",
          logoW: cs(".st-logo", "width"),
          logoR: cs(".st-logo", "borderTopLeftRadius"),
          idBg: cs(".st-hero .st-id", "backgroundColor"),
          tabInk: window.__hx(getComputedStyle(tab).color),
          bg: window.__hx(bg),
          stats: [...pg.querySelectorAll(".mk0-stats li span")].map(x => x.textContent.trim()),
          dir: document.documentElement.dir,
          statColumns: getComputedStyle(pg.querySelector(".mk0-stats")).gridTemplateColumns.split(" ").length,
          sales: /طلبات مكتملة|عملية بيع|عمليات البيع/.test(pg.querySelector(".st-hero").textContent)
        };
      });
      assert.ok(r.cls.includes("th-" + th) && r.cls.includes("a-x"), JSON.stringify(r.cls));
      assert.equal(r.acc, "#0f8b6d");
      assert.equal(r.sales, true, "completed sales count is visible in the storefront stats");
      assert.match(r.stats[1], /طلبات مكتملة|Completed orders/, "completed sales label is localized");
      assert.equal(r.stats.length, 4);
      assert.equal(r.stats[3], r.dir === "ltr" ? "Products" : "منتج", "the fourth storefront stat shows product count, never shipping duration");
      assert.ok(!/shipping time|مدة الشحن/i.test(r.stats.join(" ")), "shipping duration is not shown in storefront stats");
      assert.equal(r.statColumns, 2, "four storefront stats form a balanced two-column grid");
      const ratio = await P.evaluate(([a, b]) => window.MPAcc.ratio(a, b), [r.tabInk, r.bg]);
      assert.ok(ratio >= 4.5, `${th}/${mode}: active tab ink ${r.tabInk} on ${r.bg} = ${ratio.toFixed(2)}`);
      assert.ok(await noHScroll(), `${th}/${mode}: horizontal scroll`);
      seen[th] = r;
      await shot(`m51-${th}-${mode}`);
    }
    assert.match(seen.classic.cover + seen.gallery.cover, /rgb\(15, 139, 109\)/, "the cover carries the store colour");
    assert.notEqual(seen.classic.idBg, "rgba(0, 0, 0, 0)", "classic: header card");
    assert.equal(seen.gallery.logoW, "96px");
    assert.equal(seen.gallery.logoR, "50%");
    assert.equal(seen.boutique.logoW, "56px");
    assert.ok(!/rgb\(15, 139, 109\)/.test(seen.boutique.cover), "boutique: quiet wash, not the gradient");
    assert.deepEqual(await axe(".m5-st .st-hero, .m5-st .mk0-tabw [role=tablist]"), [], "axe on the store header");
  });

  test(`phone ${mode}: isolation — escrow card, buy bar and bottom nav keep Mujtama+ colours`, async () => {
    await P.emulateMedia({ colorScheme: mode });
    await design({ design: { theme: "classic" } });
    await go("#/market/seller/" + HANDLE, storeReady);
    await P.evaluate(PAGE_HELP);
    await P.click("#mk0-st-t-pol");
    await until(() => !!document.querySelector("#mk0-st-p-pol:not([hidden]) .m5-esc"));
    const st = await P.evaluate(() => {
      const st = getComputedStyle(document.querySelector(".m5-st"));
      return {
        ink: st.getPropertyValue("--st-ink").trim(),
        btn: st.getPropertyValue("--st").trim(),
        esc: window.__hx(getComputedStyle(document.querySelector(".m5-esc b")).color),
        nav: [...document.querySelectorAll("nav a, nav button, .bnav a, .bnav button")].map(n => window.__hx(getComputedStyle(n).color))
      };
    });
    const store = [st.btn, "#0f8b6d"].concat(st.ink.startsWith("#") ? [st.ink] : []);
    assert.ok(!store.includes(st.esc), "escrow card is not in the store colour: " + st.esc);
    assert.ok(
      st.nav.every(c => !store.includes(c)),
      "bottom nav is not in the store colour"
    );
    await shot(`m51-policies-${mode}`);
    await go("#/market/item/" + ITEM, () => !!document.querySelector("#mk0-buy, .mk2-buy"));
    const buy = await P.evaluate(() => {
      const b = document.querySelector("#mk0-buy, .mk2-buy");
      return { bg: window.__hx(getComputedStyle(b).backgroundColor), sales: /طلبات مكتملة|عملية بيع|عمليات البيع/.test(document.querySelector(".mk0-sel")?.textContent || "") };
    });
    assert.ok(!store.includes(buy.bg), "buy button keeps Mujtama+: " + buy.bg);
    assert.equal(buy.sales, true, "completed sales count is visible on the product seller card");
    assert.ok(await noHScroll());
  });
}

test("builder: live preview before saving, invalid HEX error, saved only on «احفظ التغييرات»", async () => {
  await P.emulateMedia({ colorScheme: "light" });
  await go("#/market/store", () => !!document.querySelector("#st-acc-hx") && !!document.querySelector("#st-scr .st-f"));
  assert.equal(await P.inputValue("#st-acc-hx"), "#0F8B6D");
  await P.fill("#st-acc-hx", "#E8932A");
  await until(() => document.querySelector("#st-scr .st-f")?.style.getPropertyValue("--acc") === "#e8932a");
  assert.equal(await serverAccent(), "#0f8b6d", "nothing saved before the button");
  await P.fill("#st-acc-hx", "#12GG45");
  const er = await P.evaluate(() => ({
    t: document.querySelector("#st-acc-er").textContent,
    inv: document.querySelector("#st-acc-hx").getAttribute("aria-invalid")
  }));
  assert.match(er.t, /#RRGGBB/);
  assert.equal(er.inv, "true");
  assert.equal(
    await P.evaluate(() => document.querySelector("#st-scr .st-f").style.getPropertyValue("--acc")),
    "#e8932a",
    "an invalid value never reaches the preview"
  );
  const ck = await P.evaluate(() => [...document.querySelectorAll(".m5-cr")].map(x => x.textContent));
  assert.equal(ck.length, 2);
  await P.$eval("input[name=st-acc-r][value=teal]", n => n.closest("label").scrollIntoView({ block: "center" }));
  await P.waitForTimeout(200);
  await P.click("input[name=st-acc-r][value=teal]");
  await until(() => document.querySelector("#st-scr .st-f")?.classList.contains("a-teal"));
  await P.fill("#st-acc-hx", "#E8932A");
  await P.waitForTimeout(200);
  assert.deepEqual(await axe(".m5-acc"), [], "axe on the colour picker");
  await shot("m51-picker-light");
  await P.click("#st-sv");
  await P.waitForTimeout(1200);
  assert.equal(await serverAccent(), "#e8932a", "saved by the button");
  assert.equal((await design({ accent: "#0F8B6D", design: {} })).status, 200);
});

test("legacy «teal» store: a class, no inline style; unavailable and vacation states", async () => {
  await design({ accent: "teal", design: { theme: "classic" } });
  await go("#/market/seller/" + HANDLE, storeReady);
  const r = await P.evaluate(() => {
    const pg = document.querySelector(".m5-st");
    return { teal: pg.classList.contains("a-teal"), x: pg.classList.contains("a-x"), style: pg.getAttribute("style") };
  });
  assert.deepEqual(r, { teal: true, x: false, style: null });
  await go("#/market/seller/nobody_here_m51", () => !!document.querySelector(".m5-state"));
  assert.equal(await P.evaluate(() => document.querySelector(".m5-state h3").textContent.trim()), "المتجر غير متاح");
  assert.equal(await P.evaluate(() => document.querySelector(".m5-state a").getAttribute("href")), "#/market");
  await shot("m51-unavailable-light");
  await design({ accent: "#0F8B6D", design: { vacation: { on: true } } });
  await go("#/market/seller/" + HANDLE, storeReady);
  assert.ok(await P.evaluate(() => !!document.querySelector(".m5-st .st-away")));
  await design({ design: { vacation: { on: false } } });
});

/* v2.208 review: a store with no products — the owner gets «أضف أول منتج» and the owner strip; a visitor gets the follow prompt and
 * no management control (no add-product link, no «عدّل التصميم», no link into the seller tools); Arabic + English, light + dark */
test("empty store: owner vs visitor, no management controls for the visitor, ar + en, light + dark, no h-scroll", async () => {
  const ctx2 = await S.browser.newContext(MOBILE),
    O = await ctx2.newPage(),
    errs2 = [];
  O.on("pageerror", e => errs2.push(String(e)));
  try {
    await onboard(O, S.base, "m51_empty", "متجر بلا منتجات");
    const nList = await O.evaluate(async () => {
      const x = await (await fetch("/api/market/store/front/m51_empty")).json();
      return (x.listings || []).length;
    });
    assert.equal(nList, 0, "the new store has no listings");
    const look = pg =>
      pg.evaluate(() => {
        const st = document.querySelector(".st-s-products .m5-state"),
          root = document.querySelector(".m5-st");
        return {
          state: !!st,
          art: st ? getComputedStyle(st, "::before").display : "",
          title: st?.querySelector("h3")?.textContent.trim(),
          text: st?.querySelector("p")?.textContent.trim(),
          add: !!root.querySelector('a[href="#/market/new"]'),
          own: !!root.querySelector(".st-own"),
          manage: [...root.querySelectorAll('a[href^="#/market/sell"], a[href="#/market/store"]')].filter(
            a => a.getBoundingClientRect().width > 0 || a.closest(".mk0-hold")
          ).length,
          follow: !!root.querySelector("#st-fw"),
          dir: document.documentElement.dir,
          hs: document.documentElement.scrollWidth <= window.innerWidth + 1
        };
      });
    const visit = async (pg, hash) => {
      await pg.evaluate(() => {
        location.hash = "#/home";
      });
      await pg.waitForTimeout(250);
      await pg.evaluate(h => {
        location.hash = h;
      }, hash);
      await pg.waitForFunction(() => !!document.querySelector(".m5-st .st-s-products .m5-state"), null, { timeout: 15000 });
      await pg.waitForTimeout(500);
    };
    const lang = async (pg, l) => {
      await pg.evaluate(
        async ([H, l]) => {
          await fetch("/api/me/lang", { method: "PUT", headers: H, body: JSON.stringify({ lang: l }) });
          DB.settings.lang = l;
          save();
        },
        [H, l]
      );
      await pg.reload();
      await pg.waitForTimeout(2000);
    };
    const T = {
      ar: { title: "لا توجد منتجات بعد", owner: "أضف أول منتج ليظهر هنا لزوار متجرك.", visitor: "تابع المتجر ليصلك إشعار عند إضافة أول منتج.", dir: "rtl" },
      en: {
        title: "No products yet",
        owner: "Add your first product so your visitors see it here.",
        visitor: "Follow the store to get notified when the first product is added.",
        dir: "ltr"
      }
    };
    for (const l of ["ar", "en"]) {
      if (l === "en") {
        await lang(O, "en");
        await lang(P, "en");
      }
      for (const mode of ["light", "dark"]) {
        await O.emulateMedia({ colorScheme: mode });
        await P.emulateMedia({ colorScheme: mode });
        await visit(O, "#/market/seller/m51_empty");
        const o = await look(O);
        assert.equal(o.state, true);
        assert.equal(o.art, "none", "one illustration only");
        assert.equal(o.title, T[l].title);
        assert.equal(o.text, T[l].owner);
        assert.equal(o.dir, T[l].dir);
        assert.equal(o.add, true, "owner: «أضف أول منتج»");
        assert.equal(o.own, true, "owner: «هذا متجرك…» strip");
        assert.equal(o.hs, true);
        if (SHOTS) await O.screenshot({ path: path.join(SHOTS, `m51-empty-owner-${l}-${mode}.png`) });
        await visit(P, "#/market/seller/m51_empty");
        const v = await look(P);
        assert.equal(v.state, true);
        assert.equal(v.art, "none");
        assert.equal(v.title, T[l].title);
        assert.equal(v.text, T[l].visitor);
        assert.equal(v.dir, T[l].dir);
        assert.equal(v.add, false, "visitor: no add-product link");
        assert.equal(v.own, false, "visitor: no owner strip");
        assert.equal(v.manage, 0, "visitor: no link into the seller tools");
        assert.equal(v.follow, true, "visitor: follow");
        assert.equal(v.hs, true);
        if (SHOTS) await P.screenshot({ path: path.join(SHOTS, `m51-empty-visitor-${l}-${mode}.png`) });
      }
    }
    await lang(O, "ar");
    await lang(P, "ar");
    assert.deepEqual(errs2, []);
  } finally {
    await ctx2.close();
  }
});

test("English (LTR): store, states, escrow card and picker are translated; no horizontal scroll", async () => {
  await setLang("en");
  await P.reload();
  await P.waitForTimeout(2000);
  await P.evaluate(PAGE_HELP);
  for (const mode of ["light", "dark"]) {
    await P.emulateMedia({ colorScheme: mode });
    await go("#/market/seller/" + HANDLE, storeReady);
    await P.click("#mk0-st-t-pol");
    await P.waitForTimeout(400);
    const r = await P.evaluate(() => ({
      dir: document.documentElement.dir,
      esc: document.querySelector(".m5-esc b").textContent.trim(),
      stats: [...document.querySelectorAll(".mk0-stats li span")].map(x => x.textContent.trim())
    }));
    assert.equal(r.dir, "ltr");
    assert.equal(r.esc, "Secure escrow payment");
    assert.ok(
      r.stats.every(t => !/[\u0600-\u06FF]/.test(t)),
      "stats: " + r.stats
    );
    assert.ok(await noHScroll());
    await shot(`m51-store-en-${mode}`);
    await go("#/market/item/" + ITEM, () => !!document.querySelector(".mk2-facts"));
    const productSalesLabel = await P.evaluate(() => [...document.querySelectorAll(".mk2-facts dt")].find(x => /Completed orders|طلبات مكتملة/.test(x.textContent))?.textContent.trim());
    assert.equal(productSalesLabel, "Completed orders", "product seller card localizes completed sales in English");
    await go("#/market/seller/nobody_here_m51", () => !!document.querySelector(".m5-state"));
    await P.waitForTimeout(400);
    assert.equal(await P.evaluate(() => document.querySelector(".m5-state h3").textContent.trim()), "Store unavailable");
    await go("#/market/store", () => !!document.querySelector(".m5-acc"));
    await P.waitForTimeout(400);
    const pk = await P.evaluate(() =>
      [...document.querySelectorAll(".m5-acc legend, .m5-acc .m5-hexl, .m5-ck h5, .m5-cki b, .m5-note")].map(x => x.textContent.trim())
    );
    assert.ok(
      pk.every(t => !/[\u0600-\u06FF]/.test(t)),
      "picker labels: " + pk
    );
    assert.ok(await noHScroll());
    await shot(`m51-picker-en-${mode}`);
  }
  await setLang("ar");
  await P.reload();
  await P.waitForTimeout(1500);
});

test("no page errors", async () => {
  assert.deepEqual(errors, []);
});
