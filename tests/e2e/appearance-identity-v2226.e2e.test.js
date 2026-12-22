/* v2.226.0 «هوية شاملة» (appearance stage 1): a colour theme reaches every surface, Home included (Home used to pin its own
 * violet over the user's palette), in light and dark; the default look is unchanged (Home hero keeps its violet gradient);
 * and the shape registry (groundwork for user-chosen shapes) changes radii only when a shape is set, independent of palette. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");
const { seedDiscovery } = require("./discovery-seed");

let S, c, p; const errors = [];
const VIOLET = ["rgb(109, 60, 244)", "rgb(167, 139, 250)", "rgb(86, 48, 200)", "rgb(212, 198, 255)", "rgb(241, 236, 255)", "rgb(48, 35, 79)", "rgb(117, 69, 232)", "rgb(75, 39, 141)", "rgb(139, 104, 255)"];
const home = async () => { await p.goto(S.base + "/?nosw#/home"); await p.waitForSelector("#view .hub #hb-s-welcome.hb-hero"); await p.waitForTimeout(300); };
const heroBg = () => p.evaluate(() => getComputedStyle(document.querySelector(".hb-hero")).backgroundImage);
const bodyVar = (n) => p.evaluate((n) => getComputedStyle(document.body).getPropertyValue(n).trim(), n);
/* every visible element on Home: no violet text, background, border or fill left once another palette is on */
const leaks = () => p.evaluate((V) => {
  const out = [];
  for (const e of document.querySelectorAll("#view *, .topbar *, .bottomnav *")) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (e.closest(".post-card .media")) continue; /* v2.232: the feed now sits on #/communities — a post's own media colours are its author's content, not the theme */
    const cs = getComputedStyle(e);
    for (const k of ["color", "backgroundColor", "borderTopColor", "fill", "stroke", "backgroundImage", "boxShadow"]) {
      const v = cs[k]; if (v && V.some((x) => v.includes(x))) out.push(`${e.className || e.tagName} ${k}`);
    }
  }
  return [...new Set(out)].slice(0, 12);
}, VIOLET);
const pickPalette = async (id) => {
  await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector(`[data-pf="pal:${id}"]`, { timeout: 15000 });
  await p.click(`[data-pf="pal:${id}"]`); await p.waitForFunction((id) => document.documentElement.dataset.palette === id, id);
};
const mode = async (m) => {
  await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector(`[data-pfmode="${m}"]`, { timeout: 15000 });
  await p.click(`[data-pfmode="${m}"]`); await p.waitForFunction((m) => document.documentElement.dataset.theme === m, m);
};

test.before(async () => {
  S = await startStack();
  c = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "idn_e2e", "مختبر الهوية"); await seedDiscovery(S.app.ctx, p); await p.reload(); await dismissTour(p);
});
test.after(async () => { await c?.close(); await S?.close(); });

test("default look unchanged: Home hero keeps its violet gradient and Home accent", async () => {
  await mode("light"); await home();
  assert.match(await heroBg(), /rgb\(117, 69, 232\)/, "default hero gradient");
  assert.equal(await bodyVar("--pal-grad"), "", "no palette tokens while the default palette is on");
});

for (const m of ["light", "dark"]) {
  test(`a chosen palette reaches Home too (${m}): hero, accents, no violet left`, async () => {
    await mode(m); await pickPalette("forest"); await home();
    const bg = await heroBg();
    assert.doesNotMatch(bg, /rgb\(117, 69, 232\)|rgb\(75, 39, 141\)/, "hero follows the palette: " + bg);
    assert.equal(await bodyVar("--accent"), m === "light" ? "#1d7a44" : "#4fd18b", "Home accent = palette accent");
    const ink = await p.evaluate(() => getComputedStyle(document.querySelector(".hb-center-i")).color);
    assert.ok(!ink.includes("109, 60, 244"), "centre icons follow the palette: " + ink);
    assert.deepEqual(await leaks(), [], "violet left on Home with the forest palette");
    await pickPalette("violet"); await home();
    assert.match(await heroBg(), /rgb\(117, 69, 232\)|rgb\(86, 50, 166\)|rgb\(33, 17, 63\)/, "back to default restores the violet hero");
  });
}

test("a chosen palette leaves no violet on the main pages either", async () => {
  await mode("light"); await pickPalette("forest");
  const bad = {};
  for (const r of ["#/explore", "#/communities", "#/notifications", "#/settings", "#/jobs", "#/aihub"]) {
    await p.goto(S.base + "/?nosw" + r); await p.waitForTimeout(1500);
    const l = await leaks(); if (l.length) bad[r] = l;
  }
  await pickPalette("violet");
  assert.deepEqual(bad, {}, "violet left with the forest palette");
});

test("shape registry: radii change only when a shape is set, each kind on its own", async () => {
  await mode("light"); await home();
  const radii = () => p.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).borderTopLeftRadius : null; };
    return { icon: r(".hb-action-icon"), card: r("#view .card") || r(".hb-hero") , btn: r(".btn") };
  });
  const before = await radii();
  const css = await p.evaluate(() => window.MPPrefs ? window.MPPrefs.css({}) : null);
  assert.equal(css, "", "nothing generated for the default state");
  await p.evaluate(() => { const s = document.createElement("style"); s.id = "t-shape"; s.textContent = window.MPPrefs.css({ shapes: { icon: "circle" } }); document.head.appendChild(s); });
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".hb-action-icon")).borderTopLeftRadius === "50%", null, { timeout: 3000 }).catch(() => {});
  const after = await radii();
  assert.equal(after.icon, "50%", "icon shape applied");
  assert.equal(after.btn, before.btn, "button radius untouched when only icons change");
  await p.evaluate(() => document.getElementById("t-shape").remove()); await p.waitForTimeout(600);
  assert.deepEqual(await radii(), before, "removing the shape restores the exact radii");
  assert.deepEqual(errors, [], "no page errors");
});
