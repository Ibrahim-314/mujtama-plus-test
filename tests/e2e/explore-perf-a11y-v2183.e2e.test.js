/* v2.183 «أداء ووصول استكشف» on the demo seed at 390: section skeletons (in the section's final shape, aria-hidden, the section
 * aria-busy until it fills — then replaced), lazy sections below the first screens (rings · «ملفات الأسبوع» · «تطبيقات وتجّار» · the
 * doors directory's tabs + pane · «ألبوم اليوم») that fill as they near the screen, at once for #/explore/doors and where
 * IntersectionObserver is missing; lazy + async images; WCAG AA text contrast in light and dark (RTL and LTR); tab roles; visible
 * focus rings; touch targets ≥ 44 px; still skeletons under «تقليل الحركة»; no layout jump when the lazy sections fill. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });
const LAZY = ["#xb-rings", "#xb-mags", "#xb-trust", "#xb-doors", "#xb-bento"];
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced === false ? "no-preference" : "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => { window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch { /* old engine */ } });
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  if (o.noIO) await p.evaluate(() => { delete window.IntersectionObserver; }); // an engine without it: the feed fills every section at once
  if (o.slow) await p.route(o.slow, async (r) => { await new Promise((f) => setTimeout(f, 1500)); r.continue(); });
  return { c, p, errors };
}
const go = async (p, hash = "#/explore") => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForSelector("#xb-disc", { timeout: 20000 }); };
/** scroll the feed top to bottom in screen steps, like a reader, so every lazy section fills */
async function readAll(p) {
  for (let y = 0; y < 14000; y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(90); }
  await p.waitForFunction((ids) => ids.every((id) => !document.querySelector(id)?.hasAttribute("aria-busy")), LAZY, { timeout: 20000 });
  await p.waitForSelector("#xb-trust .mc", { timeout: 20000 }); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
}
/* WCAG AA text contrast: each visible text run against the colours under it (alpha blended; text over a photo or a gradient is skipped) */
const contrast = (p) => p.evaluate(() => {
  const parse = (s) => { let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] == null ? 1 : v[3]]; } m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const v = m[1].split(/[\s/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] == null ? 1 : v[3]]; } return null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const blend = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const box = (e) => e.getBoundingClientRect(), over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const bgOf = (el) => { const st = [], r = box(el); for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (/url\(|gradient/.test(cs.backgroundImage)) return null;
    if (e !== el && [...e.querySelectorAll(":scope > img, :scope > * > img")].some((i) => !i.contains(el) && over(box(i), r))) return null; /* text laid over a photo (its scrim is a gradient) */ const c = parse(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } } let b = [255, 255, 255, 1]; if (!st.length || st[st.length - 1][3] < 1) b = parse(getComputedStyle(document.body).backgroundColor) || b; for (let i = st.length - 1; i >= 0; i--) b = blend(st[i], b); return b; };
  const low = [], seen = new Set(); let n = 0;
  const w = document.createTreeWalker(document.querySelector(".xb"), NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode());) {
    const el = t.parentElement; if (!t.textContent.trim() || seen.has(el)) continue; seen.add(el);
    if (el.closest("[aria-hidden=true], .xb-sr")) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el); if (!r.width || !r.height || cs.visibility === "hidden") continue;
    let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity; if (op < 0.05) continue;
    const bg = bgOf(el), fg0 = parse(cs.color); if (!bg || !fg0) continue;
    const fg = blend([fg0[0], fg0[1], fg0[2], fg0[3] * op], bg), L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize), large = px >= 24 || (+cs.fontWeight >= 700 && px >= 18.66); n++;
    if (ratio < (large ? 3 : 4.5)) low.push(`${t.textContent.trim().slice(0, 24)} (${el.closest("[id]")?.id}) ${ratio.toFixed(2)} ${cs.color} on rgb(${bg.slice(0, 3).map(Math.round)})`);
  }
  return { n, low };
});
const smallTargets = (p) => p.evaluate(() => [...document.querySelectorAll(".xb :is(a[href], button, [role=tab])")].filter((e) => {
  if (e.classList.contains("xb-sr") || e.tabIndex < 0 || e.closest("[aria-hidden=true]")) return false;
  const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
  const a = getComputedStyle(e, "::after"), x = a.content !== "none" && a.position === "absolute";
  const w = x ? r.width - (parseFloat(a.left) || 0) - (parseFloat(a.right) || 0) : r.width, h = x ? r.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0) : r.height;
  return Math.max(w, r.width) < 44 && Math.max(h, r.height) < 44 || Math.max(h, r.height) < 24 || Math.max(w, r.width) < 24;
}).map((e) => `${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 20)} (${e.closest("[id]")?.id})`));

test("first load: the page skeleton in the page's shape (aria-busy, aria-hidden parts), then the real page replaces it", async () => {
  const { c, p, errors } = await open("xpa_sk", { slow: "**/api/explore/cover" });
  await p.evaluate(() => { location.hash = "#/explore"; });
  await p.waitForSelector("#view .xb-skel", { timeout: 10000 });
  const s = await p.evaluate(() => { const k = document.querySelector("#view .xb-skel"); return { busy: k.getAttribute("aria-busy"), label: k.getAttribute("aria-label"), parts: [...k.querySelectorAll(".xk")].every((x) => x.getAttribute("aria-hidden") === "true"), tiles: k.querySelectorAll(".xk .xu-tile").length, card: k.querySelectorAll(".xk .xu-card").length, focusable: k.querySelectorAll("a, button, [tabindex]").length }; });
  assert.deepEqual(s, { busy: "true", label: "جارٍ التحميل…", parts: true, tiles: 8, card: 2, focusable: 0 });
  await p.waitForSelector(".xb .xb-cover .cin.on", { timeout: 20000 });
  assert.equal(await p.evaluate(() => !!document.querySelector("#view .xb-skel")), false, "the skeleton is gone once the page arrives");
  assert.deepEqual(errors, []); await c.close();
});

test("lazy sections: skeleton + aria-busy until they near the screen, then filled; See all / deep link still work; no layout jump", async () => {
  const { c, p, errors } = await open("xpa_lazy", { slow: "**/api/explore/trust?*" });
  await go(p);
  const before = await p.evaluate((ids) => ids.map((id) => { const e = document.querySelector(id); return [id, e?.getAttribute("aria-busy"), !!e?.querySelector(":scope > .xk[aria-hidden=true]")]; }), LAZY);
  assert.deepEqual(before, LAZY.map((id) => [id, "true", true]), "every lazy section starts as its skeleton");
  const empty = await p.evaluate(() => ({ rings: document.querySelectorAll("#xb-rings .ring").length, bento: document.querySelectorAll("#xb-bento > .b").length, tabs: document.querySelectorAll("#xb-doors [role=tab]").length, head: document.querySelector("#xd-h")?.textContent.trim(), more: document.querySelector('.xb-gal.xu-more')?.getAttribute("href") }));
  assert.deepEqual(empty, { rings: 0, bento: 0, tabs: 0, head: "أبواب الاكتشاف", more: "#/explore/galaxy" }, "nothing below the fold is built yet; the section heads and «See all» links are");
  // «تطبيقات وتجّار»: its API is slow here — the skeleton stays (busy) while it loads, then the real rows replace it
  await p.evaluate(() => document.querySelector("#xb-trust").scrollIntoView({ block: "start" }));
  await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => document.querySelector("#xb-trust").getAttribute("aria-busy") === "true" && !!document.querySelector("#xb-trust > .xk")), true, "skeleton while loading");
  await p.waitForSelector("#xb-trust .mc", { timeout: 20000 });
  assert.deepEqual(await p.evaluate(() => [document.querySelector("#xb-trust").hasAttribute("aria-busy"), !!document.querySelector("#xb-trust .xk")]), [false, false], "replaced, not busy");
  await p.evaluate(() => { scrollTo(0, 0); window.__cls = 0; }); await readAll(p);
  const after = await p.evaluate(() => ({ rings: document.querySelectorAll("#xb-rings[role=list] .ring[role=listitem]").length, bento: document.querySelectorAll("#xb-bento > .b").length, tabs: document.querySelectorAll("#xb-doors [role=tab]").length, xk: document.querySelectorAll(".xb .xk").length, cls: window.__cls }));
  assert.ok(after.rings >= 6 && after.bento === 8 && after.tabs === 7 && after.xk === 0, JSON.stringify(after));
  assert.ok(after.cls < 0.1, "lazy sections fill into reserved room (CLS " + after.cls.toFixed(3) + ")");
  // the rings still mark a topic as seen and link out (bound after filling)
  assert.match(await p.getAttribute("#xb-rings .ring", "href"), /^#\/(topic|tag)\//);
  // #/explore/doors: the directory fills at once and takes focus
  await p.evaluate(() => { location.hash = "#/explore/galaxy"; }); await p.waitForTimeout(600);
  await p.evaluate(() => { location.hash = "#/explore/doors"; });
  await p.waitForFunction(() => location.hash === "#/explore" && document.querySelector("#xb-doors .dr") && !document.querySelector("#xb-doors").hasAttribute("aria-busy"), null, { timeout: 20000 });
  await p.waitForFunction(() => { const r = document.querySelector("#xb-doors").getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
  assert.deepEqual(errors, []); await c.close();
});

test("no IntersectionObserver: every section fills at once; images lazy + async (first cover eager)", async () => {
  const { c, p, errors } = await open("xpa_noio", { noIO: true });
  await go(p);
  await p.waitForFunction((ids) => ids.every((id) => !document.querySelector(id)?.hasAttribute("aria-busy")), LAZY, { timeout: 20000 });
  assert.equal(await p.evaluate(() => document.querySelectorAll("#xb-bento > .b").length), 8);
  await p.waitForSelector("#xb-trust .mc", { timeout: 20000 });
  const img = await p.evaluate(() => { const all = [...document.querySelectorAll(".xb img")], first = document.querySelector(".xb-cover .slide img"); return { n: all.length, eager: all.filter((i) => i.loading !== "lazy").map((i) => i === first ? "cover" : i.className || i.parentElement.className), async: all.every((i) => i.decoding === "async") }; });
  assert.ok(img.n > 20, "pictures on the page: " + img.n); assert.deepEqual(img.eager, ["cover"], "only the first cover loads eagerly"); assert.equal(img.async, true);
  assert.deepEqual(errors, []); await c.close();
});

for (const mode of [{ k: "light" }, { k: "dark", dark: true }, { k: "en", en: true }, { k: "en-dark", en: true, dark: true }]) {
  test(`AA text contrast, touch targets ≥ 44 px, tab roles, focus rings — ${mode.k}`, async () => {
    const { c, p, errors } = await open("xpa_" + mode.k.replace("-", ""), mode);
    await go(p); await readAll(p);
    const r = await contrast(p);
    assert.ok(r.n > 60, "text runs checked: " + r.n); assert.deepEqual(r.low, [], r.low.join("\n"));
    assert.deepEqual(await smallTargets(p), []);
    const t = await p.evaluate(() => { const list = document.querySelector("#xb-doors [role=tablist]"), tabs = [...list.querySelectorAll("[role=tab]")];
      return { n: tabs.length, sel: tabs.filter((x) => x.getAttribute("aria-selected") === "true").length, ctl: tabs.every((x) => document.getElementById(x.getAttribute("aria-controls"))?.getAttribute("role") === "tabpanel"), btn: tabs.every((x) => x.tagName === "BUTTON"), roving: tabs.filter((x) => x.tabIndex === 0).length, label: !!list.getAttribute("aria-label"),
        cats: [...document.querySelectorAll("#xb-trust .cats [data-cat]")].every((b) => b.tagName === "BUTTON" && /^(true|false)$/.test(b.getAttribute("aria-pressed"))), group: document.querySelector("#xb-trust .cats").getAttribute("role"),
        links: [...document.querySelectorAll(".xb a")].every((a) => a.hasAttribute("href")) };
    });
    assert.deepEqual(t, { n: 7, sel: 1, ctl: true, btn: true, roving: 1, label: true, cats: true, group: "group", links: true });
    await p.keyboard.press("Tab");
    for (const sel of ["#xb-apps .xu-tile", "#xb-doors [role=tab][aria-selected=true]", "#xb-doors .xu-row", "#xb-trust .xu-tab", "#xb-trust .xu-chip", ".xb-gal.xu-more"]) {
      await p.focus(sel);
      const f = await p.evaluate((s) => { const e = document.querySelector(s), cs = getComputedStyle(e); return { fv: e.matches(":focus-visible"), w: parseFloat(cs.outlineWidth), st: cs.outlineStyle }; }, sel);
      assert.ok(f.fv && f.w >= 2 && f.st !== "none", `visible focus ring on ${sel}: ${JSON.stringify(f)}`);
    }
    assert.deepEqual(errors, []); await c.close();
  });
}

test("«تقليل الحركة»: skeleton blocks stand still; with motion they breathe (opacity only)", async () => {
  for (const reduced of [true, false]) {
    const { c, p } = await open("xpa_rm" + (reduced ? 1 : 0), { reduced: reduced ? undefined : false });
    await go(p);
    const a = await p.evaluate(() => { const b = document.querySelector("#xb-bento .xk-b"), cs = getComputedStyle(b); return { name: cs.animationName, dur: parseFloat(cs.animationDuration) }; });
    if (reduced) assert.equal(a.name, "none", "no shimmer under reduced motion"); else assert.ok(a.name === "xk" && a.dur >= 1, JSON.stringify(a));
    await c.close();
  }
});

test("«مركز الأمان»: shield and alerts show skeletons (aria-busy) until their data arrives", async () => {
  const { c, p, errors } = await open("xpa_safe", { slow: "**/api/explore/safety" });
  await p.evaluate(() => { location.hash = "#/explore/safety"; });
  await p.waitForSelector(".xs #xt-sh .xk", { timeout: 20000 });
  assert.deepEqual(await p.evaluate(() => ["#xt-sh", "#xt-al"].map((s) => document.querySelector(s).getAttribute("aria-busy"))), ["true", "true"]);
  await p.waitForSelector(".xs .shs", { timeout: 20000 });
  await p.waitForFunction(() => !document.querySelector("#xt-sh[aria-busy], #xt-al[aria-busy]") && !document.querySelector(".xs .xk"));
  assert.equal(await p.evaluate(() => document.querySelector("#xt-al")?.getAttribute("role") ?? "removed"), "list");
  assert.deepEqual(errors, []); await c.close();
});
