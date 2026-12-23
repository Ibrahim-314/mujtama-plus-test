/* v2.229.0 «المظهر والتخصيص» stage 2b: dark (scheduled, darkness level, warm light), icons (style, stroke, colour, size,
 * custom-colour app icon), navigation bar style, welcome card, app and chat backgrounds, chat bubbles, and a shareable
 * look code. Each option on its own, over any palette; synced; refused by the server when invalid. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");

let S, c, p; const errors = [];
const open = async () => { await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector("#pf-s-u", { timeout: 15000 }); };
const ui = () => p.evaluate(() => window.MPPrefs.get());
const pick = async (sel, key, val) => { await p.click(sel); await p.waitForFunction(([k, v]) => JSON.stringify(window.MPPrefs.get()[k]) === JSON.stringify(v), [key, val], { timeout: 5000 }); };
/* a near-zero «transition: all» under reduced motion: computed values settle on the next frame */
const cs = (sel, prop, want) => p.waitForFunction(([s, k, v]) => { const e = document.querySelector(s); return e && (typeof v === "string" ? getComputedStyle(e)[k] === v : new RegExp(v.src).test(getComputedStyle(e)[k])); }, [sel, prop, want instanceof RegExp ? { src: want.source } : want], { timeout: 4000 }).then(() => true, () => p.evaluate(([s, k]) => getComputedStyle(document.querySelector(s))[k], [sel, prop]));
const lum = (rgb) => { const c = rgb.match(/\d+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test.before(async () => {
  S = await startStack();
  c = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "ap2b_e2e", "مختبر المظهر"); await dismissTour(p);
});
test.after(async () => { await c?.close(); await S?.close(); });

test("scheduled dark: dark inside the range, light outside, the range may cross midnight", async () => {
  await open(); await pick('[data-pfmode="sched"]', "darkAt", "20:00-06:00");
  assert.ok(await p.$("#pf-from") && await p.$("#pf-to"));
  const now = await p.evaluate(() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); });
  const hm = (m) => `${String(Math.floor(((m + 1440) % 1440) / 60)).padStart(2, "0")}:${String(((m + 1440) % 1440) % 60).padStart(2, "0")}`;
  for (const [from, to, want] of [[hm(now - 60), hm(now + 60), "dark"], [hm(now + 60), hm(now + 120), "light"], [hm(now - 30), hm(now - 90), "dark"]]) {
    await p.fill("#pf-from", from); await p.dispatchEvent("#pf-from", "change"); await p.fill("#pf-to", to); await p.dispatchEvent("#pf-to", "change");
    await p.waitForFunction((w) => document.documentElement.dataset.theme === w, want, { timeout: 4000 });
  }
  await pick('[data-pfmode="light"]', "darkAt", ""); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), "light");
});

test("darkness level and warm light: grey, navy, OLED black; warm overlay only in dark", async () => {
  await open(); await p.click('[data-pfmode="dark"]'); await p.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await pick('[data-pfdark="grey"]', "darkLevel", "grey"); assert.equal(await cs("body", "backgroundColor", "rgb(22, 24, 29)"), true);
  await pick('[data-pfdark="black"]', "oled", true); assert.equal(await cs("body", "backgroundColor", "rgb(0, 0, 0)"), true);
  await p.click('[data-pfdark="navy"]'); await p.waitForFunction(() => !window.MPPrefs.get().oled && window.MPPrefs.get().darkLevel === "navy");
  await p.$eval("#pf-warm", (e) => { e.value = "20"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  assert.equal((await ui()).warm, 20);
  assert.match(await p.evaluate(() => getComputedStyle(document.documentElement, "::after").backgroundColor), /255, 150, 40/);
  await p.click('[data-pfmode="light"]'); await p.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement, "::after").content), "none", "no warm overlay in light");
});

test("icons: style, stroke, neutral or colourful, size — over any palette", async () => {
  await open(); await p.click('[data-pf="pal:forest"]');
  await pick('[data-pfisw="bold"]', "iconStroke", "bold"); assert.equal(await cs(".pf-ico svg", "strokeWidth", "2.5px"), true);
  await pick('[data-pfist="duo"]', "iconStyle", "duo"); assert.notEqual(await p.evaluate(() => getComputedStyle(document.querySelector(".pf-ico svg")).fill), "none");
  await pick('[data-pficol="colorful"]', "iconColor", "colorful");
  const cols = await p.evaluate(() => [...document.querySelectorAll(".pf-act .pf-ico")].map((e) => getComputedStyle(e).color));
  assert.equal(new Set(cols).size, cols.length, "each shortcut its own tone: " + cols);
  await pick('[data-pfisz="l"]', "iconSize", "l");
  assert.equal((await ui()).palette, "forest");
  await pick('[data-pficol="theme"]', "iconColor", "theme");
});

test("custom-colour app icon: valid id, the server draws it, manifest follows", async () => {
  await open();
  await p.$eval("#pf-icc", (e) => { e.value = "#0f766e"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  await p.waitForFunction(() => window.MPPrefs.get().icon === "c0f766e");
  const r = await p.evaluate(async () => { const a = await fetch("/api/prefs/icons/c0f766e-192.png"), m = await fetch("/api/prefs/manifest.webmanifest?icon=c0f766e"); return [a.status, a.headers.get("content-type"), m.status, (await m.json()).theme_color]; });
  assert.deepEqual(r, [200, "image/png", 200, "#0f766e"]);
  assert.equal(await p.evaluate(async () => (await fetch("/api/prefs/icons/cZZZ-192.png")).status), 404);
  await p.click('[data-pf="ic:classic"]');
});

test("nav bar, welcome card, backgrounds", async () => {
  await open();
  await pick('[data-pfnav="icons"]', "navStyle", "icons"); assert.equal(await cs(".bottomnav a small", "display", "none"), true);
  await pick('[data-pfnav="attached"]', "navStyle", "attached"); assert.equal(await cs(".bottomnav", "borderTopLeftRadius", "0px"), true);
  await pick('[data-pfbg="dots"]', "bg", "dots"); assert.equal(await cs("body", "backgroundImage", /radial-gradient/), true);
  await pick('[data-pfcbg="pattern"]', "chatBg", "pattern");
  await pick('[data-pfhero="minimal"]', "heroStyle", "minimal");
  await p.goto(S.base + "/?nosw#/home"); await p.waitForSelector(".hb-hero", { timeout: 15000 });
  assert.equal(await cs(".hb-hero", "backgroundImage", "none"), true, "minimal welcome card: no gradient");
  const [fg, bg] = await p.evaluate(() => { const h = document.querySelector(".hb-hero"), t = h.querySelector("h1,h2,b") || h; return [getComputedStyle(t).color, getComputedStyle(h).backgroundColor]; });
  assert.ok(ratio(fg, bg) >= 4.5, `minimal hero text readable ${ratio(fg, bg).toFixed(2)}`);
});

test("chat bubbles: shape and my colour, kept readable", async () => {
  await open();
  await pick('[data-pfbub="sharp"]', "bubble", "sharp"); assert.equal(await cs("#pf-s-u .pf-chat .me", "borderTopLeftRadius", "4px"), true);
  await p.$eval("#pf-bubc", (e) => { e.value = "#ffd60a"; e.dispatchEvent(new Event("change", { bubbles: true })); });
  await p.waitForFunction(() => window.MPPrefs.get().bubbleHex === "#ffd60a");
  await p.waitForTimeout(100);
  const [fg, bg] = await p.evaluate(() => { const e = document.querySelector("#pf-s-u .pf-chat .me"); return [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]; });
  assert.ok(ratio(fg, bg) >= 4.5, `white on my bubble ${ratio(fg, bg).toFixed(2)}`);
});

test("share code: copy my look, paste it on another account, undo returns", async () => {
  await open();
  const code = await p.inputValue("#pf-code"); assert.match(code, /^MJT1-[A-Za-z0-9_-]+$/);
  const c2 = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" }); const q = await c2.newPage();
  await onboard(q, S.base, "ap2b_two", "عضو ثان"); await dismissTour(q);
  await q.goto(S.base + "/?nosw#/settings/appearance"); await q.waitForSelector("#pf-paste", { timeout: 15000 });
  await q.fill("#pf-paste", "MJT1-!!bad"); await q.click("#pf-apply"); assert.match(await q.textContent("#pf-code-st"), /غير صالح/);
  await q.fill("#pf-paste", code); await q.click("#pf-apply");
  await q.waitForFunction(() => window.MPPrefs.get().bubble === "sharp" && window.MPPrefs.get().palette === "forest" && window.MPPrefs.get().navStyle === "attached");
  await q.click("#pf-undo"); await q.waitForFunction(() => window.MPPrefs.get().palette === "violet" && window.MPPrefs.get().bubble === "round");
  await c2.close();
});

test("server refuses bad 2b values; reset clears everything; no page errors", async () => {
  for (const values of [{ darkAt: "25:00-06:00" }, { warm: 7 }, { iconStyle: "3d" }, { navStyle: "top" }, { bg: "video" }, { bubbleHex: "blue" }, { icon: "cXYZ" }]) {
    const st = await p.evaluate(async (v) => (await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ ns: "ui", values: v }) })).status, values);
    assert.equal(st, 400, JSON.stringify(values));
  }
  await open(); await p.click("#pf-reset");
  const s = await ui();
  assert.deepEqual([s.darkAt, s.darkLevel, s.warm, s.iconStyle, s.navStyle, s.bg, s.chatBg, s.bubble, s.bubbleHex, s.heroStyle], ["", "navy", 0, "outline", "float", "plain", "plain", "round", "", "auto"]);
  assert.deepEqual(errors, []);
});
