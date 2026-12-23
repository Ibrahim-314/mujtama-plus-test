/* global rerender */
/* v2.188.1 (owner-approved, UI only — no amount, Pi payment logic or server Pi code touched): a same-route re-render (app.js
 * rerender(): language / settings / a background refresh) of a transfers screen.
 * Before: the screen went back to its skeleton, the Pi activation dry run painted its result into the #pa-out captured when the
 * request started (detached by the re-render → the visible page stayed on «جارٍ التشغيل…»), and a result already shown was wiped.
 * Now: the shown screen stays until the fresh one is ready, every paint looks up the current #pa-out, the last result is shown again.
 * Real server, production build, Pi payments off (like production), 390 mobile. Requests are held open with page.route. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");

let S, ctx, p; const errors = [];
const until = (fn, arg, ms = 20000) => p.waitForFunction(fn, arg, { timeout: ms });
/* hold every request to `url` until the returned release() is called */
const hold = async (url) => {
  let open; const gate = new Promise((r) => (open = r));
  const handler = async (route) => { await gate; await route.continue().catch(() => { }); };
  await p.route(url, handler);
  return async () => { open(); await p.unroute(url, handler); };
};
/* the skeleton must never be put back while the request behind the re-render is out */
const watchSkel = () => p.evaluate(() => { window.__skel = 0; const v = document.getElementById("view");
  window.__skelObs?.disconnect(); window.__skelObs = new MutationObserver(() => { if (v.querySelector(".skel")) window.__skel++; }); window.__skelObs.observe(v, { childList: true, subtree: true }); });
const DRY_OK = () => /نجحت كل الخطوات/.test(document.querySelector("#pa-out")?.textContent || "") && document.querySelectorAll("#pa-out .ic.ok").length === 6;

test.before(async () => {
  S = await startStack();
  ctx = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "tr_rr", "مختبر إعادة الرسم");
});
test.after(async () => { await ctx?.close(); await S?.close(); });

test("Pi activation: a re-render while the dry run is out — its result lands in the shown #pa-out", async () => {
  await p.goto(S.base + "/?nosw#/admin/pi-activation");
  await until(() => /مفتاح Pi API/.test(document.querySelector(".tr-ck")?.textContent || ""), undefined, 30000);
  const release = await hold("**/api/admin/pi/dryrun");
  try {
    await p.click("#pa-dry");
    await until(() => /جارٍ التشغيل/.test(document.querySelector("#pa-out")?.textContent || ""));
    const old = await p.evaluateHandle(() => document.querySelector("#pa-out"));
    await p.evaluate(() => rerender()); // the app's own same-route re-render
    await until((o) => !o.isConnected && !!document.querySelector("#view .tr-ck") && !document.querySelector("#view .skel"), old);
    assert.match(await p.textContent("#pa-out"), /جارٍ التشغيل/, "the running state is shown again on the fresh screen");
  } finally { await release(); }
  await until(DRY_OK);
});

test("Pi activation: a result already shown survives a re-render; the checklist never goes back to the skeleton", async () => {
  await until(DRY_OK);
  const release = await hold("**/api/admin/pi/activation");
  try {
    await watchSkel();
    const old = await p.evaluateHandle(() => document.querySelector("#pa-out"));
    await p.evaluate(() => rerender());
    await p.waitForTimeout(600); // the checklist request is held: the shown screen must stay as it is
    assert.equal(await p.evaluate(() => window.__skel), 0, "no skeleton while the fresh screen loads");
    assert.equal(await p.evaluate((o) => o.isConnected, old), true, "the shown screen stays until the fresh one is ready");
    assert.ok(await p.evaluate(DRY_OK), "the result is still shown");
  } finally { await release(); }
  const old = await p.evaluateHandle(() => document.querySelector("#pa-out"));
  await p.evaluate(() => rerender());
  await until((o) => !o.isConnected, old);
  assert.ok(await p.evaluate(DRY_OK), "the result is shown on the fresh screen");
  assert.equal(await p.locator("#view .tr-page").count(), 1);
  assert.equal(await p.locator("#view .tr-hero").count(), 1);
  assert.equal(await p.evaluate(() => window.__skel), 0);
});

test("Pi activation: a real visit starts clean (the last result is not carried to a new visit)", async () => {
  await p.evaluate(() => { location.hash = "#/admin"; });
  await until(() => !!document.querySelector('#tr-adm a[href="#/admin/pi-activation"]'));
  await p.evaluate(() => { location.hash = "#/admin/pi-activation"; });
  await until(() => /مفتاح Pi API/.test(document.querySelector(".tr-ck")?.textContent || ""));
  assert.equal((await p.textContent("#pa-out")).trim(), "");
});

test("#/transfers: a re-render keeps the screen (no skeleton), swaps the fresh one in once, keeps the hub tab row", async () => {
  await p.evaluate(() => { location.hash = "#/transfers"; });
  await until(() => /غير مفعّلة بعد/.test(document.querySelector(".tr-page")?.textContent || "") && !!document.querySelector("#view .hub-tabs"));
  const release = await hold("**/api/transfers/config");
  const old = await p.evaluateHandle(() => document.querySelector("#view .tr-page"));
  try {
    await watchSkel();
    await p.evaluate(() => rerender());
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => window.__skel), 0, "no skeleton while the fresh screen loads");
    assert.equal(await p.evaluate((o) => o.isConnected && /غير مفعّلة بعد/.test(o.textContent), old), true, "the shown screen stays");
  } finally { await release(); }
  await until((o) => !o.isConnected && /غير مفعّلة بعد/.test(document.querySelector("#view .tr-page")?.textContent || ""), old);
  assert.equal(await p.locator("#view .tr-page").count(), 1);
  assert.equal(await p.locator("#view .tr-page .notice").count(), 1);
  assert.equal(await p.locator("#view .hub-tabs").count(), 1);
  assert.equal(await p.evaluate(() => window.__skel), 0);
});

test("a staged re-render is dropped when the reader moves to another page meanwhile; no page errors", async () => {
  const release = await hold("**/api/transfers/config");
  try {
    await p.evaluate(() => rerender());
    await p.evaluate(() => { location.hash = "#/admin/pi-activation"; });
    await until(() => /مفتاح Pi API/.test(document.querySelector(".tr-ck")?.textContent || ""));
  } finally { await release(); }
  await p.waitForTimeout(800);
  assert.equal(await p.locator("#view .tr-page").count(), 1);
  assert.match(await p.textContent("#view .tr-page"), /تفعيل مدفوعات Pi/);
  assert.equal(await p.evaluate(() => location.hash), "#/admin/pi-activation");
  assert.deepEqual(errors, []);
});
