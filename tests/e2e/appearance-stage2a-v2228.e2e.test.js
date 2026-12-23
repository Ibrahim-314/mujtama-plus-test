/* v2.228.0 «المظهر والتخصيص» stage 2a: colours (presets, free colour with AA correction, secondary colour, gradient
 * style, seasonal looks), shapes per element (incl. fine radius), card style, and reading (size, device font, weight,
 * line spacing). Every option is independent of the colour theme, applies app-wide, syncs to the account, and resets. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");

let S, c, p; const errors = [];
const open = async () => { await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector("#pf-s-c", { timeout: 15000 }); };
const rootVar = (n) => p.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), n);
const lum = (rgb) => { const c = rgb.match(/\d+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hexRgb = (h) => `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(", ")})`;
const ui = () => p.evaluate(() => window.MPPrefs.get());
/* body carries a near-zero «transition: all» under reduced motion: a computed value settles on the next frame, so wait for it */
const bodyIs = (prop, want) => p.waitForFunction(([k, v]) => getComputedStyle(document.body)[k] === v, [prop, want], { timeout: 3000 }).then(() => true, async () => p.evaluate((k) => getComputedStyle(document.body)[k], prop));
/* tap an option and wait until the preference holds it (the page re-renders after every change) */
const pick = async (sel, key, val) => { await p.click(sel); await p.waitForFunction(([k, v]) => JSON.stringify(window.MPPrefs.get()[k]) === JSON.stringify(v), [key, val], { timeout: 5000 }); };

test.before(async () => {
  S = await startStack();
  c = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ap2a_e2e", "مختبر المظهر"); await dismissTour(p);
});
test.after(async () => { await c?.close(); await S?.close(); });

test("page: sections, live preview tabs, presets are only a starting point", async () => {
  await open();
  for (const id of ["#pf-s-c", "#pf-s-d", "#pf-s-s", "#pf-s-i", "#pf-s-f", "#pf-s-u", "#pf-pv"]) assert.ok(await p.$(id), id);
  for (const t of ["post", "chat", "me", "home"]) { await p.click(`[data-pvt="${t}"]`); assert.equal(await p.getAttribute(`[data-pvt="${t}"]`, "aria-pressed"), "true"); }
  await p.click('[data-pfpre="vivid"]');
  let s = await ui(); assert.equal(s.palette, "sunset"); assert.equal(s.shapes.avatar, "circle");
  await p.click('[data-pfshape="avatar:square"]'); // change one option after a preset: only that one changes
  s = await ui(); assert.equal(s.shapes.avatar, "square"); assert.equal(s.palette, "sunset"); assert.equal(s.shapes.button, "pill");
  await p.click("#pf-reset"); s = await ui(); assert.equal(s.palette, "violet"); assert.deepEqual(s.shapes, {});
});

test("free colour: any pick is corrected to AA for white text and readable ink, light and dark", async () => {
  await open();
  for (const hex of ["#ffe14d", "#7fffd4", "#123456"]) {
    await p.evaluate((h) => { const i = document.querySelector("#pf-acc"); i.value = h; i.dispatchEvent(new Event("change", { bubbles: true })); }, hex);
    await p.waitForFunction((h) => window.MPPrefs.get().accentHex === h, hex);
    for (const m of ["light", "dark"]) {
      await p.click(`[data-pfmode="${m}"]`); await p.waitForFunction((m) => document.documentElement.dataset.theme === m, m);
      const acc = hexRgb(await rootVar("--accent")), ink = hexRgb(await rootVar("--accent-ink")), a2 = hexRgb(await rootVar("--accent2"));
      assert.ok(ratio(acc, "rgb(255, 255, 255)") >= 4.5, `${hex} ${m}: white on accent ${ratio(acc, "rgb(255, 255, 255)").toFixed(2)}`);
      assert.ok(ratio(ink, a2) >= 4.5, `${hex} ${m}: ink on accent2 ${ratio(ink, a2).toFixed(2)}`);
    }
  }
  assert.equal((await ui()).palette, "custom");
  await p.click('[data-pfmode="light"]');
});

test("secondary colour and solid gradient sit on top of any palette", async () => {
  await open();
  await p.click('[data-pf="pal:forest"]'); await p.click('[data-pfsec="#f59e0b"]');
  assert.equal(await rootVar("--brand-3"), "#f59e0b"); assert.equal((await ui()).palette, "forest");
  await p.click('[data-pfgrad="solid"]');
  assert.equal(await rootVar("--grad"), await rootVar("--brand-2"), "solid gradient = the main colour");
  const g = await p.evaluate(() => getComputedStyle(document.querySelector(".pf-sc.none")).backgroundImage);
  assert.equal(g, "none", "solid gradient: no gradient image on --grad users");
  await p.click('[data-pfgrad="theme"]'); await p.click('[data-pfsec=""]');
  assert.notEqual(await rootVar("--brand-3"), "#f59e0b");
});

test("seasonal look: picked one applies, tapping again returns to my theme; auto is a separate switch", async () => {
  await open(); await p.click('[data-pf="pal:ocean"]');
  await p.click('[data-pfsea="national"]');
  assert.equal(await rootVar("--brand-2"), "#006c35"); assert.equal((await ui()).palette, "ocean", "own theme kept underneath");
  await p.click('[data-pfsea="national"]');
  assert.equal(await rootVar("--brand-2"), "#1aa3c8");
  await p.check("#pf-seaauto"); assert.equal((await ui()).seasonAuto, true); await p.uncheck("#pf-seaauto");
});

test("shapes: every element on its own, plus a fine radius for avatars and icon boxes", async () => {
  await open();
  await p.click('[data-pfshape="button:sharp"]'); await p.click('[data-pfshape="card:round"]'); await p.click('[data-pfshape="media:soft"]'); await p.click('[data-pfshape="icon:circle"]');
  const r = (sel) => p.evaluate((sel) => getComputedStyle(document.querySelector(sel)).borderTopLeftRadius, sel);
  assert.equal(await r(".pf-btn"), "0px"); assert.equal(await r(".pf-card"), "26px"); assert.equal(await r(".pf-media"), "4px"); assert.equal(await r("#pf-reset"), "0px");
  await p.$eval('[data-pfr="avatar"]', (e) => { e.value = "10"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  assert.equal((await ui()).shapes.avatar, "r10"); assert.equal(await r(".pf-av"), "10%");
  await pick('[data-pfcs="flat"]', "cardStyle", "flat"); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector("#pf-s-c")).boxShadow), "none");
  assert.equal((await ui()).palette, "ocean", "shapes never touch the palette");
});

test("reading: size, device font, weight and line spacing apply app-wide", async () => {
  await open();
  await p.$eval("#pf-fs", (e) => { e.value = "120"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  assert.equal(await rootVar("--fs-md"), "18px"); assert.equal(await bodyIs("fontSize", "18.6px"), true);
  await pick('[data-pffont="naskh"]', "font", "naskh"); await p.waitForFunction(() => /Naskh/.test(getComputedStyle(document.body).fontFamily));
  await pick('[data-pfw="medium"]', "weight", "medium"); assert.equal(await bodyIs("fontWeight", "500"), true);
  await pick('[data-pflead="loose"]', "leading", "loose");
  await bodyIs("lineHeight", "34.41px");
  const [lh, fz] = await p.evaluate(() => [getComputedStyle(document.body).lineHeight, getComputedStyle(document.body).fontSize]);
  assert.ok(Math.abs(parseFloat(lh) / parseFloat(fz) - 1.85) < 0.02, `line-height ${lh} / ${fz}`);
  assert.ok(await p.$('a.pf-link[href="#/settings/display"]'), "contrast and reduced motion link to accessibility");
});

test("synced to the account: a fresh device gets every new option", async () => {
  await p.waitForTimeout(900);
  const c2 = await S.browser.newContext({ ...MOBILE, storageState: await c.storageState() });
  const p2 = await c2.newPage();
  await p2.addInitScript(() => localStorage.removeItem("mp.prefs"));
  await p2.goto(S.base + "/?nosw#/settings/appearance"); await p2.waitForSelector("#pf-s-c", { timeout: 15000 });
  await p2.waitForFunction(() => window.MPPrefs.get().fontScale === 120, null, { timeout: 15000 });
  const s = await p2.evaluate(() => window.MPPrefs.get());
  assert.equal(s.font, "naskh"); assert.equal(s.cardStyle, "flat"); assert.equal(s.shapes.button, "sharp"); assert.equal(s.leading, "loose");
  await c2.close();
});

test("bad values are refused by the server", async () => {
  for (const values of [{ fontScale: 200 }, { shapes: { avatar: "blob" } }, { accentHex: "red" }, { season: "xmas" }, { font: "comic" }, { shapes: { button: "r10" } }]) {
    const st = await p.evaluate(async (v) => (await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ ns: "ui", values: v }) })).status, values);
    assert.equal(st, 400, JSON.stringify(values));
  }
});

test("reset returns everything to the default look; no page errors", async () => {
  await open(); await p.click("#pf-reset");
  const s = await ui();
  assert.deepEqual([s.palette, s.fontScale, s.font, s.weight, s.leading, s.cardStyle, s.gradStyle, s.secondary, s.season], ["violet", 100, "default", "normal", "comfortable", "shadow", "theme", "", ""]);
  assert.deepEqual(s.shapes, {});
  assert.equal(await p.evaluate(() => document.getElementById("mp-ui").textContent.includes("--fs-md")), false);
  assert.deepEqual(errors, []);
});
