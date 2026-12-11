/* v2.188.1 «شاشة المركز ترسم مرة» — the first visit to a hub screen (its own chunk + the «hubs» tab-row chunk, both lazy) draws the
 * screen ONCE. Before, the loader re-routed when each chunk landed, so the screen was drawn, then torn down to a skeleton and drawn
 * again when «hubs» landed (refetch, scroll lost, in-flight output dropped) — the cause of jobs-nav, mjt-services-v2161 and
 * transfers failing intermittently in the full E2E run. Real server, production build, 390 mobile. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");

let S, ctx, p; const errors = [];
test.before(async () => {
  S = await startStack();
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "hub_once", "مختبر المراكز");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

/* every element put into #view from the hash change on: "busy" = the loader skeleton, "screen" = a real screen */
const track = () => p.evaluate(() => {
  const v = document.getElementById("view"); const log = (window.__hv = []), seen = new WeakSet();
  // a node moved back in (e.g. by the page's own scroll/keep logic) is the same screen; only a NEW element counts
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains("wrap") && !seen.has(n)) { seen.add(n); log.push(n.getAttribute("aria-busy") === "true" ? "busy" : "screen"); } }).observe(v, { childList: true });
});
/* a fresh document (no chunk loaded), optionally with the screen's own chunk already in, then a hash change to the hub screen */
let n = 0;
const firstVisit = async (hash, pre, ready) => {
  await p.goto(S.base + "/?fresh=" + ++n + "#/home"); await p.waitForFunction(() => window.MPChunks && window.MPSession?.signedIn?.() && document.querySelector("#view .wrap:not([aria-busy])"), null, { timeout: 20000 });
  if (pre) await p.evaluate((c) => window.MPChunks.load(c), pre);
  assert.equal(await p.evaluate(() => !!window.MPChunks.loaded.hubs), false, "hubs not loaded yet before " + hash);
  await track();
  await p.evaluate((h) => { location.hash = h; }, hash);
  await p.waitForFunction(ready, null, { timeout: 20000 });
  await p.waitForFunction(() => document.querySelector("#view .hub-tabs") && window.MPChunks.loaded.hubs, null, { timeout: 20000 });
  await p.waitForTimeout(800); // a late re-route would land inside this window
  const log = await p.evaluate(() => window.__hv);
  assert.equal(log.filter((x) => x === "screen").length, 1, `${hash} (${pre || "cold"}): the screen is drawn once (${log.join(" → ")})`);
  assert.deepEqual(log.slice(log.indexOf("screen") + 1), [], `${hash}: nothing replaces it afterwards`);
};
const TR = () => /غير مفعّلة بعد/.test(document.querySelector(".tr-page")?.textContent || "");
const JOBS = () => !!document.querySelector("#view .wk-card, #view .wk-page .empty");
const MJT = () => !!document.querySelector("#view .wrap:not([aria-busy]) .page-head, #view .wrap:not([aria-busy]) h1, #view .wrap:not([aria-busy]) h2");

test("#/transfers when its chunk is already in (opened from #/admin/pi-activation) — drawn once, not again when hubs lands", async () => {
  await firstVisit("#/transfers", "transfers", TR);
});
test("#/jobs and #/mjt with their own chunk already in — drawn once", async () => {
  await firstVisit("#/jobs", "work", JOBS);
  await firstVisit("#/mjt", "mjt", MJT);
});
/* v2.188.1: placing the tab row centres the current tab by scrolling the row sideways only — scrollIntoView({ block: "nearest" })
 * also scrolled the page up to the row, so coming back to a hub screen scrolled down put the reader near the top (jobs-nav) */
test("putting the tab row back never moves the page; the current tab is centred in the row", async () => {
  await p.evaluate(() => { location.hash = "#/mjt/services"; });
  await p.waitForFunction(() => document.querySelector("#view .hub-tabs .tab.on") && !document.querySelector("#view .skel"), null, { timeout: 20000 });
  const r = await p.evaluate(() => new Promise((res) => {
    document.body.style.paddingBottom = "4000px"; scrollTo(0, 800); const y0 = Math.round(scrollY);
    document.querySelector("#view .hub-tabs").remove(); // hubs puts it back on the next frame (its MutationObserver)
    const t0 = performance.now();
    const look = () => { const on = document.querySelector("#view .hub-tabs .tab.on"); if (!on && performance.now() - t0 < 3000) return requestAnimationFrame(look);
      requestAnimationFrame(() => { const row = on.parentElement.getBoundingClientRect(), b = on.getBoundingClientRect();
        res({ y0, y: Math.round(scrollY), inRow: b.left >= row.left - 1 && b.right <= row.right + 1 }); document.body.style.paddingBottom = ""; }); };
    requestAnimationFrame(look);
  }));
  assert.ok(r.y0 > 300, "scrolled down " + r.y0);
  assert.equal(r.y, r.y0, "the page did not move");
  assert.ok(r.inRow, "the current tab is visible inside its row");
});
test("cold first visits (screen chunk + hubs both on their way) — drawn once, no page errors", async () => {
  await firstVisit("#/transfers", null, TR);
  await firstVisit("#/jobs", null, JOBS);
  assert.deepEqual(errors, []);
});
