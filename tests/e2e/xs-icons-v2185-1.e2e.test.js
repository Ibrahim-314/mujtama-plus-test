/* v2.185.1: the lazy Explore / safety styles used a bare `.xs` selector (Explore's symbol strokes; the safety page root), which also
 * matched the app-wide small icon `.ic.xs` once those chunks loaded — small icons on other pages lost their stroke, got 40 px of bottom
 * padding and a gradient ::before. Both rules are now `.xs:not(.ic)`; Explore's own symbol strokes still paint. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); });
test.after(async () => { await S.close(); });

test("small app icons keep their stroke and size after Explore and the safety page load; Explore's own strokes still paint", async () => {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: "reduce" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "xs_icons", "رائدة الأحمد");
  await p.evaluate(() => { location.hash = "#/explore/safety"; });
  await p.waitForFunction(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => /\.xs:not\(\.ic\)/.test(r.selectorText || "")); } catch { return false; } }), null, { timeout: 30000 });
  await p.waitForTimeout(800);
  const own = await p.evaluate(() => { const e = document.querySelector("#view .xs:not(.ic)"); return e ? getComputedStyle(e).stroke : "missing"; });
  assert.ok(own !== "none" && own !== "missing", "Explore symbol strokes still paint: " + own);
  await p.evaluate(() => { location.hash = "#/home"; });
  await p.waitForTimeout(800);
  const st = await p.evaluate(() => {
    const d = document.createElement("div"); d.style.color = "rgb(1, 2, 3)";
    d.innerHTML = '<svg class="ic xs" viewBox="0 0 24 24"><path d="M4 12h16"/></svg>'; document.body.append(d);
    const s = d.firstChild, cs = getComputedStyle(s), b = getComputedStyle(s, "::before"), r = s.getBoundingClientRect();
    const out = { stroke: cs.stroke, fill: cs.fill, pb: cs.paddingBottom, before: b.content, w: Math.round(r.width), h: Math.round(r.height) }; d.remove(); return out;
  });
  assert.equal(st.stroke, "rgb(1, 2, 3)", "stroke follows currentColor"); assert.equal(st.fill, "none");
  assert.equal(st.pb, "0px", "no safety-page padding on icons"); assert.ok(st.before === "none" || st.before === "normal", "no ::before on icons: " + st.before);
  assert.equal(st.w, 15); assert.equal(st.h, 15);
  assert.deepEqual(errors, []);
  await c.close();
});
