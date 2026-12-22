/* v2.185 «تصميم الرئيسية» on the demo seed: the Home design layer (homehub.css + homehub-ui.js) — avatar + search on one row and a
 * compact welcome card; section heads that fit their box (the «الكل» link no longer pokes out); feed tabs that stay visible under
 * the bar after scrolling (glass once stuck, a labelled toggle group); the feed post card's name → handle · time order with the
 * verified badge on the name's line and fixed-ratio media; 44 px targets on the feed actions; the composer still opens the editor;
 * the list skeleton is still under reduced motion; WCAG AA text contrast in light, dark and English. Ids / data-attributes unchanged. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); });
test.after(async () => { await S.close(); });
/* v2.232 «الرئيسية ٣»: layouts carry v: 3 (older ones reset once to the approved order); the feed, its tabs and the composer MOVED
 * from Home to Communities › «المنشورات» (o.feed opens it), so the feed checks run there and the hub checks stay on Home. */
const ALL = { v: 3, order: ["quick", "continue", "community", "centers", "opps", "attention", "communities", "studio", "learn", "ai"], hidden: [] };
const FEED = "#view .wrap.cm-posts > .post-card .actions";
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.motion || "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة الأحمد");
  if (o.all) { await p.evaluate(async (l) => { await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ ns: "home", values: { layout: l } }) }); localStorage.removeItem("mp_home_layout"); }, ALL); await p.reload(); }
  await p.waitForSelector("#view .hub #hb-s-welcome", { timeout: 30000 });
  if (o.en) { await p.waitForFunction(() => window.MPI18n && window.MPI18n.setLang, null, { timeout: 30000 }); await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  if (o.feed) { await p.evaluate(() => { location.hash = "#/communities/posts"; }); await p.waitForSelector(FEED, { timeout: 30000 }); }
  else await p.waitForSelector("#view .hub #hb-s-centers");
  await p.waitForTimeout(1200);
  return { c, p, errors };
}
/* every lazy hub section filled (they load as they near the screen), then back to the top */
const fill = async (p) => { await p.evaluate(() => document.querySelectorAll("#hub [data-lazy]").forEach((s) => s.scrollIntoView())); await p.waitForFunction(() => !document.querySelector("#hub .hb-load"), null, { timeout: 10000 }).catch(() => {}); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300); };
/* WCAG AA text contrast of every visible text run on the hub, composer, tabs and the first feed cards (alpha blended; text over a photo or gradient skipped) */
const contrast = (p) => p.evaluate(() => {
  const parse = (s) => { let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] == null ? 1 : v[3]]; } m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const v = m[1].split(/[\s/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] == null ? 1 : v[3]]; } return null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const blend = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const bgOf = (el) => { const st = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (/url\(|gradient/.test(cs.backgroundImage)) return null; const c = parse(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } } let b = [255, 255, 255, 1]; if (!st.length || st[st.length - 1][3] < 1) b = parse(getComputedStyle(document.body).backgroundColor) || b; for (let i = st.length - 1; i >= 0; i--) b = blend(st[i], b); return b; };
  const low = [], seen = new Set(); let n = 0;
  const roots = [...document.querySelectorAll("#view .hub, #view .cm-segbar, #view #hcomp, #view .wrap > .tabs")].concat([...document.querySelectorAll("#view .wrap > .post-card")].slice(0, 4));
  for (const root of roots) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode());) {
      const el = t.parentElement; if (!t.textContent.trim() || seen.has(el)) continue; seen.add(el);
      if (el.closest("[aria-hidden=true], .av, .gallery, .media, .hb-hi, .hb-ci, .poll .bar")) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el); if (!r.width || !r.height || cs.visibility === "hidden") continue;
      let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity; if (op < 0.05) continue;
      const bg = bgOf(el), fg0 = parse(cs.color); if (!bg || !fg0) continue;
      const fg = blend([fg0[0], fg0[1], fg0[2], fg0[3] * op], bg), L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const px = parseFloat(cs.fontSize), large = px >= 24 || (+cs.fontWeight >= 700 && px >= 18.66); n++;
      if (ratio < (large ? 3 : 4.5)) low.push(`${t.textContent.trim().slice(0, 24)} ${ratio.toFixed(2)} ${cs.color} on rgb(${bg.slice(0, 3).map(Math.round)})`);
    }
  }
  return { n, low };
});
/* controls under 44 × 44 (an absolutely placed ::after hit area counts) */
const smallTargets = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => {
  const r = e.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === "hidden") return false;
  const a = getComputedStyle(e, "::after"), x = a.content !== "none" && a.position === "absolute";
  const w = x ? r.width - (parseFloat(a.left) || 0) - (parseFloat(a.right) || 0) : r.width, h = x ? r.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0) : r.height;
  return Math.max(h, r.height) < 44 || Math.max(w, r.width) < 44;
}).map((e) => `${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 20)} ${e.className}`), sel);

test("header: full-width search (single avatar in app bar), compact welcome; section heads fit their box (Arabic and English)", async () => {
  const { c, p, errors } = await open("hd_head", { all: true });
  await fill(p);
  const top = await p.evaluate(() => { const f = document.querySelector(".hb-top .hb-search"), b = f.getBoundingClientRect(); return { me: document.querySelectorAll("#view .hub .hb-me, #view .hub .hb-top .av").length, sw: Math.round(b.width), vw: document.querySelector("#view .hub").getBoundingClientRect().width, hi: Math.round(document.querySelector("#hb-s-welcome").getBoundingClientRect().height), av: (() => { const a = document.querySelector("#hb-s-welcome .av"); return a ? !!a.closest('[aria-hidden="true"]') : null; })(), first: document.querySelector("#view .hub > section").id }; });
  assert.equal(top.me, 0, "no second avatar in the hub (the app bar already shows it)"); assert.ok(top.sw >= top.vw - 2, "search spans the hub width: " + top.sw + "/" + top.vw);
  assert.ok(top.hi <= 132, "compact welcome card: " + top.hi); assert.equal(top.av, true, "v2.232: the welcome card shows the approved decorative avatar (aria-hidden, not a second link)"); assert.equal(top.first, "hb-s-welcome");
  const fit = () => p.evaluate(() => {
    const bad = [];
    for (const h of document.querySelectorAll("#view .hub .hb-sh")) {
      const box = (h.closest(".hb-card") || h.closest("section") || h.parentElement).getBoundingClientRect(), hr = h.getBoundingClientRect();
      const pad = h.closest(".hb-card") ? parseFloat(getComputedStyle(h.closest(".hb-card")).paddingInlineStart) : 0;
      if (hr.left < box.left + pad - 0.5 || hr.right > box.right - pad + 0.5) bad.push("head " + h.textContent.trim().slice(0, 20));
      for (const k of h.children) { const r = k.getBoundingClientRect(); if (r.left < hr.left - 0.5 || r.right > hr.right + 0.5 || r.height > Math.max(hr.height, 44) + 0.5) bad.push("child " + k.textContent.trim().slice(0, 20) + ` ${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(hr.left)}-${Math.round(hr.right)}`); }
      if (h.scrollWidth > h.clientWidth + 1) bad.push("overflow " + h.textContent.trim().slice(0, 20));
      const more = h.querySelector(".hb-more"); if (more) { const r = more.getBoundingClientRect(); if (r.height < 44 || r.width < 44) bad.push("small «الكل» " + more.textContent.trim()); }
    }
    return { n: document.querySelectorAll("#view .hub .hb-sh").length, bad, page: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  let f = await fit(); assert.ok(f.n >= 7, "every section head checked: " + f.n); assert.deepEqual(f.bad, []); assert.ok(f.page <= 0, "no horizontal page scroll");
  /* rails bleed to the screen edge and snap to the gutter */
  const rail = await p.evaluate(() => { const r = document.querySelector("#hb-s-communities .hb-row"), cs = getComputedStyle(r); return { snap: cs.scrollSnapType, pad: cs.scrollPaddingInlineStart, ml: parseFloat(cs.marginInlineStart) }; });
  assert.match(rail.snap, /x/); assert.notEqual(rail.pad, "auto"); assert.ok(rail.ml < 0, "rail bleeds into the gutter");
  await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(800); await fill(p);
  f = await fit(); assert.deepEqual(f.bad, [], "English"); assert.ok(f.page <= 0);
  assert.deepEqual(errors, []); await c.close();
});

test("feed tabs: sticky under the bar after scrolling (and when the bar slides away), glass once stuck, toggle group aria", async () => {
  const { c, p, errors } = await open("hd_tabs", { feed: true });
  const aria = await p.evaluate(() => { const t = document.querySelector("#view .wrap > .tabs"); return { role: t.getAttribute("role"), label: t.getAttribute("aria-label"), pressed: [...t.querySelectorAll(".tab")].map((b) => b.getAttribute("aria-pressed")) }; });
  assert.equal(aria.role, "group"); assert.ok(aria.label, "labelled"); assert.ok(aria.pressed.length >= 2 && aria.pressed.filter((x) => x === "true").length === 1, "one pressed tab: " + aria.pressed);
  const where = () => p.evaluate(() => { const t = document.querySelector("#view .wrap > .tabs"), r = t.getBoundingClientRect(), b = (document.querySelector("#view .cm-segbar") || document.querySelector(".topbar")).getBoundingClientRect(), on = t.querySelector(".tab.on"), o = on.getBoundingClientRect(), hit = document.elementFromPoint(o.left + o.width / 2, o.top + o.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), barBottom: Math.round(b.bottom), barsOff: document.body.classList.contains("bars-off"), stuck: t.classList.contains("hb-stuck"), bg: getComputedStyle(t).backgroundColor, blur: getComputedStyle(t).backdropFilter, hit: !!(hit && hit.closest(".tabs")), y: scrollY }; });
  const before = await where(); assert.equal(before.stuck, false, "not glass before it sticks");
  await p.evaluate(() => scrollTo(0, document.querySelector("#view .wrap > .tabs").getBoundingClientRect().top + scrollY + 1400)); await p.waitForTimeout(500);
  let w = await where();
  assert.ok(w.top >= -1 && w.bottom <= 844, "tabs on screen: " + JSON.stringify(w)); assert.ok(w.stuck, "glass once stuck"); assert.match(w.blur, /blur/); assert.ok(w.hit, "the chosen tab is not covered");
  if (!w.barsOff) assert.ok(Math.abs(w.top - w.barBottom) <= 1, "right under the bar: " + JSON.stringify(w)); else assert.ok(w.top <= 1, "at the top when the bar slid away: " + JSON.stringify(w));
  /* scroll down with the wheel: the bar slides away, the tabs move to the top of the screen and stay reachable */
  for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 160); await p.waitForTimeout(60); }
  await p.waitForFunction(() => document.body.classList.contains("bars-off"), null, { timeout: 4000 }); await p.waitForTimeout(500);
  w = await where(); assert.ok(w.top <= 1 && w.top >= -1 && w.hit, "tabs at the top while the bar is away: " + JSON.stringify(w));
  await p.mouse.wheel(0, -300); await p.waitForFunction(() => !document.body.classList.contains("bars-off"), null, { timeout: 4000 }); await p.waitForTimeout(500);
  w = await where(); assert.ok(Math.abs(w.top - w.barBottom) <= 1 && w.hit, "back under the bar, no overlap: " + JSON.stringify(w));
  /* switching a tab from the stuck row still works */
  const k = await p.evaluate(() => document.querySelector("#view .wrap > .tabs .tab:not(.on)").dataset.mode);
  await p.click(`#view .wrap > .tabs [data-mode="${k}"]`); await p.waitForTimeout(600);
  assert.equal(await p.getAttribute(`#view .wrap > .tabs [data-mode="${k}"]`, "aria-pressed"), "true");
  assert.equal(await p.evaluate(() => document.querySelector("#view .wrap > .tabs").getAttribute("role")), "group", "aria kept after a redraw");
  assert.deepEqual(errors, []); await c.close();
});

test("feed post card: name → handle · time, verified on the name's line, fixed media ratio, even 44 px actions; composer opens the editor", async () => {
  const { c, p, errors } = await open("hd_card", { feed: true });
  const cards = await p.evaluate(() => [...document.querySelectorAll("#view .wrap > .post-card")].slice(0, 8).map((card) => {
    const m = card.querySelector(".post-head .meta"), name = m.querySelector(".name"), hd = m.querySelector(".handle"), v = m.querySelector(".verified"), bd = m.querySelector(".badge-v");
    const rn = name.getBoundingClientRect(), rh = hd.getBoundingClientRect(), mid = (r) => r.top + r.height / 2;
    const media = card.querySelector(".post-open > .media"), mr = media && media.getBoundingClientRect();
    return { nameAbove: rn.bottom <= rh.top + 1, handle: hd.textContent.trim(), time: !!hd.querySelector(".time"), v: v ? Math.abs(mid(v.getBoundingClientRect()) - mid(rn)) : 0, badge: bd ? bd.getBoundingClientRect().top >= rh.top - 2 : true,
      ratio: mr ? mr.width / mr.height : 0, radius: media ? parseFloat(getComputedStyle(media).borderTopLeftRadius) : 0, icons: [...card.querySelectorAll(".actions .ic")].map((i) => Math.round(i.getBoundingClientRect().width)) };
  }));
  assert.ok(cards.length >= 4);
  for (const k of cards) {
    assert.ok(k.nameAbove, "the name sits above the handle line"); assert.match(k.handle, /^@\S+\s·/, "handle · time: " + k.handle); assert.ok(k.time, "time link in the handle line");
    assert.ok(k.v <= 2, "verified badge centred on the name's line: " + k.v); assert.ok(k.badge, "the role badge never sits above the handle line");
    if (k.ratio) { assert.ok(Math.abs(k.ratio - 16 / 9) < 0.05, "16:9 media: " + k.ratio); assert.ok(k.radius >= 8, "rounded media"); }
    assert.ok(k.icons.length >= 4 && k.icons.every((x) => x === k.icons[0]), "one icon size in the action bar: " + k.icons);
  }
  assert.deepEqual(await smallTargets(p, "#view .wrap > .post-card :is(.actions > button, .actions > .act, .post-head > .more, .post-head > .pt-shield)"), [], "44 px targets on the feed actions");
  assert.deepEqual(await smallTargets(p, "#view .wrap > .tabs :is(.tab, .d-tabedit), #hcomp :is(.fake, .h2c-b), #view .hub :is(.hb-sb, .hb-pill, .hb-hero-profile, .hb-more, .hb-action, .hb-cust, .hb-seg .tab)"), [], "44 px targets on Home's own controls");
  /* the actions are spread evenly across the card */
  const gaps = await p.evaluate(() => { const xs = [...document.querySelector("#view .wrap > .post-card .actions").children].map((e) => e.getBoundingClientRect()); return xs.slice(1).map((r, i) => Math.round(Math.abs(r.left - xs[i].left))); });
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 40, "evenly spaced actions: " + gaps);
  /* hide counts (wellbeing) still hides the action counts */
  await p.evaluate(() => { document.body.dataset.wbHide = "1"; });
  assert.equal(await p.evaluate(() => [...document.querySelectorAll("#view .wrap > .post-card .actions .a-like > span:last-child")].filter((s) => s.textContent.trim() && getComputedStyle(s).display !== "none").length), 0);
  await p.evaluate(() => { delete document.body.dataset.wbHide; });
  /* composer: rounded field, opens the editor; a post type opens it with that type */
  const comp = await p.evaluate(() => ({ r: parseFloat(getComputedStyle(document.querySelector("#hcomp")).borderTopLeftRadius), f: parseFloat(getComputedStyle(document.querySelector("#cbar")).borderTopLeftRadius), h: document.querySelector("#cbar").getBoundingClientRect().height }));
  assert.ok(comp.r >= 20 && comp.f >= 20 && comp.h >= 44, "rounded composer + field: " + JSON.stringify(comp));
  await p.click("#cbar"); await p.waitForSelector("#composer3", { state: "visible", timeout: 15000 });
  assert.deepEqual(errors, []); await c.close();
  /* a post type button opens the editor with that type */
  const o2 = await open("hd_card2", { feed: true }); await o2.p.click('#hcomp [data-q="poll"]'); await o2.p.waitForSelector("#composer3", { state: "visible", timeout: 15000 });
  assert.deepEqual(o2.errors, []); await o2.c.close();
});

test("contrast AA + focus rings in light, dark, English and English dark; list skeleton breathes, and stands still under reduced motion", async () => {
  for (const o of [{}, { dark: true }, { en: true }, { en: true, dark: true }]) {
    const { c, p, errors } = await open("hd_c" + (o.dark ? "d" : "l") + (o.en ? "e" : "a"), { ...o, all: true });
    await fill(p);
    const r = await contrast(p); assert.ok(r.n > 40, "text runs checked: " + r.n); assert.deepEqual(r.low, [], JSON.stringify(o));
    await p.focus("#view .hub .hb-more"); await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Tab"); await p.waitForTimeout(400); /* the global reduced-motion transition settles first */
    const ring = await p.evaluate(() => { const a = document.activeElement, cs = getComputedStyle(a); return { cls: a.className, w: cs.outlineWidth, s: cs.outlineStyle }; });
    assert.equal(ring.s, "solid", "focus ring: " + JSON.stringify(ring)); assert.equal(ring.w, "2px");
    /* the composer, tabs and first feed cards, now in Communities › «المنشورات» */
    await p.evaluate(() => { location.hash = "#/communities/posts"; }); await p.waitForSelector(FEED, { timeout: 30000 }); await p.waitForTimeout(800);
    const r2 = await contrast(p); assert.ok(r2.n > 20, "feed text runs checked: " + r2.n); assert.deepEqual(r2.low, [], "feed " + JSON.stringify(o));
    assert.deepEqual(errors, []); await c.close();
  }
  /* skeleton: the opportunities list loads slowly → blocks in the list's shape (aria-busy), breathing; still under reduced motion */
  for (const motion of ["no-preference", "reduce"]) {
    const c = await S.browser.newContext({ ...MOBILE, reducedMotion: motion }); const p = await c.newPage();
    await c.route("**/api/jobs**", async (route) => { await new Promise((r) => setTimeout(r, 6000)); await route.continue().catch(() => {}); });
    S.app.ctx.rl?.w?.clear?.(); await onboard(p, S.base, "hd_sk_" + motion.slice(0, 2), "رائدة"); await p.waitForSelector("#view .hub #hb-s-opps");
    await p.locator("#hb-s-opps").scrollIntoViewIfNeeded(); await p.waitForSelector("#hb-s-opps .hb-load .hb-kb", { timeout: 8000 });
    const sk = await p.evaluate(() => { const l = document.querySelector("#hb-s-opps .hb-load"), b = l.querySelector(".hb-kb"); return { busy: l.getAttribute("aria-busy"), rows: l.querySelectorAll(".hb-k[aria-hidden=true]").length, anim: getComputedStyle(b).animationName, h: Math.round(l.querySelector(".hb-k").getBoundingClientRect().height) }; });
    assert.equal(sk.busy, "true"); assert.equal(sk.rows, 2); /* v2.232: «فرص مختارة لك» is a row of cards, two placeholders */ assert.ok(sk.h >= 60, "rows in the list's final height");
    assert.equal(sk.anim, motion === "reduce" ? "none" : "hbk", motion);
    await c.close();
  }
});
