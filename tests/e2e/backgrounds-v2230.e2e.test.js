/* v2.230.0 «خلفيات موسّعة»: the background catalogue in «المظهر والتخصيص». Groups as tabs, a live tile per background,
 * each drawn in the accent of the palette in effect (light and dark apart), three strengths, an optional drift that
 * stays still under reduced motion, the same set for chats, part of the share code, refused by the server when unknown. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");

let S, c, p; const errors = [];
const open = async () => { await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector("#pf-s-u", { timeout: 15000 }); };
const ui = () => p.evaluate(() => window.MPPrefs.get());
const pick = async (sel, key, val) => { await p.click(sel); await p.waitForFunction(([k, v]) => JSON.stringify(window.MPPrefs.get()[k]) === JSON.stringify(v), [key, val], { timeout: 5000 }); };
const dec = (t) => { try { return decodeURIComponent(t); } catch { return t.replace(/%23/g, "#").replace(/%27/g, "'").replace(/%3D/g, "="); } };
const bodyBg = async () => dec(await p.evaluate(() => getComputedStyle(document.body).backgroundImage));
/* the generated CSS lands a frame or two after the tap: poll the computed background */
const bgIs = (re, not) => p.waitForFunction(([src, neg]) => { let t = getComputedStyle(document.body).backgroundImage; try { t = decodeURIComponent(t); } catch { /* % in a gradient */ } return new RegExp(src).test(t) !== neg; }, [re.source, !!not], { timeout: 5000 });
const put = (values) => p.evaluate(async (v) => (await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ ns: "ui", values: v }) })).status, values);

test.before(async () => {
  S = await startStack();
  c = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "bg230_e2e", "مختبر الخلفيات"); await dismissTour(p);
});
test.after(async () => { await c?.close(); await S?.close(); });

test("tabs per group, live tiles, the four originals still in «الأساسية»", async () => {
  await open();
  const tabs = await p.$$eval('[data-pfbgt^="bg:"]', (b) => b.map((x) => x.dataset.pfbgt.split(":")[1]));
  assert.deepEqual(tabs.slice(0, 5), ["basic", "tech", "pi", "nature", "art"]);
  assert.deepEqual(await p.$$eval("[data-pfbg]", (b) => b.map((x) => x.dataset.pfbg)), ["plain", "pattern", "dots", "gradient"]);
  await p.click('[data-pfbgt="bg:tech"]'); await p.waitForSelector('[data-pfbg="circuit"]');
  assert.equal((await p.$$("[data-pfbg]")).length, 8);
  const tile = await p.$eval('[data-pfbgv="circuit"]', (e) => getComputedStyle(e).backgroundImage);
  assert.match(tile, /data:image\/svg\+xml/, "tile painted");
  assert.equal(await p.$eval('[data-pfbgt="bg:tech"]', (b) => b.getAttribute("aria-pressed")), "true");
});

test("a background follows the palette and the dark mode", async () => {
  await open(); await p.click('[data-pfbgt="bg:tech"]');
  await pick('[data-pfbg="circuit"]', "bg", "circuit");
  await bgIs(/stroke='#6d3cf4'/);
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundAttachment), "fixed");
  await p.click('[data-pf="pal:forest"]'); await p.waitForFunction(() => window.MPPrefs.get().palette === "forest");
  await bgIs(/stroke='#1d7a44'/);
  await p.click('[data-pfmode="dark"]'); await p.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await bgIs(/stroke='#9ff0c3'/);
  await p.click('[data-pfmode="light"]'); await p.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal((await ui()).bg, "circuit", "kept across palette and mode");
});

test("strength and motion; drift stays still under reduced motion", async () => {
  await open();
  const op = async () => Number(/stroke-opacity='([\d.]+)'/.exec(await bodyBg())[1]);
  const mid = await op();
  await pick('[data-pfbgl="strong"]', "bgLevel", "strong"); await bgIs(new RegExp(`stroke-opacity='${mid}'`), true); assert.ok((await op()) > mid);
  await pick('[data-pfbgl="soft"]', "bgLevel", "soft"); await bgIs(/stroke-opacity='0\.12'/); assert.ok((await op()) < mid);
  await p.check("#pf-bgm"); await p.waitForFunction(() => window.MPPrefs.get().bgMotion === true);
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).animationName), "none", "reduced motion: no drift");
  assert.match(await p.evaluate(() => [...document.querySelectorAll("style")].map((x) => x.textContent).join("")), /mp-bgdrift/, "drift rule present for full-motion devices");
  await p.uncheck("#pf-bgm"); await p.waitForFunction(() => window.MPPrefs.get().bgMotion === false);
  await pick('[data-pfbgl="mid"]', "bgLevel", "mid");
});

test("every group draws, chats get the same set", async () => {
  await open();
  for (const [g, id] of [["pi", "pi"], ["nature", "stars"], ["art", "mesh"]]) {
    await p.click(`[data-pfbgt="bg:${g}"]`); await pick(`[data-pfbg="${id}"]`, "bg", id);
    await bgIs(/^none$/, true);
  }
  await p.click('[data-pfbgt="chatBg:nature"]'); await pick('[data-pfcbg="redsea"]', "chatBg", "redsea");
  assert.match(await p.$eval("#pf-s-u .pf-chat", (e) => getComputedStyle(e).backgroundImage), /svg/);
});

test("share code carries the background; server refuses unknown ids; no page errors", async () => {
  await open();
  const code = await p.inputValue("#pf-code");
  const o = JSON.parse(Buffer.from(code.slice(5).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString());
  assert.equal(o.bg, "mesh"); assert.equal(o.chatBg, "redsea");
  assert.equal(await put({ bg: "nope" }), 400); assert.equal(await put({ bgLevel: "max" }), 400); assert.equal(await put({ bgMotion: "yes" }), 400);
  assert.equal(await put({ bg: "aurora", bgLevel: "strong", bgMotion: false }), 200);
  assert.deepEqual(errors, []);
});
