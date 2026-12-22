/* v2.231.0 seasonal backgrounds: Islamic, Saudi and the four seasons as tabs; world holidays hidden until switched on;
 * «تلبس المواسم تلقائياً» picks the season by the Hijri calendar, then returns to the user's own background. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, dismissTour, MOBILE } = require("./harness");

let S, c, p; const errors = [];
const open = async () => { await p.goto(S.base + "/?nosw#/settings/appearance"); await p.waitForSelector("#pf-s-u", { timeout: 15000 }); };
const pick = async (sel, key, val) => { await p.click(sel); await p.waitForFunction(([k, v]) => JSON.stringify(window.MPPrefs.get()[k]) === JSON.stringify(v), [key, val], { timeout: 5000 }); };
const tabs = () => p.$$eval('[data-pfbgt^="bg:"]', (b) => b.map((x) => x.dataset.pfbgt.split(":")[1]));
const put = (values) => p.evaluate(async (v) => (await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ ns: "ui", values: v }) })).status, values);

test.before(async () => {
  S = await startStack();
  c = await S.browser.newContext({ ...MOBILE, reducedMotion: "reduce" });
  p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await onboard(p, S.base, "bg231_e2e", "مختبر المواسم"); await dismissTour(p);
});
test.after(async () => { await c?.close(); await S?.close(); });

test("season tabs; world holidays only after switching them on", async () => {
  await open();
  assert.deepEqual(await tabs(), ["basic", "tech", "pi", "nature", "art", "islamic", "saudi", "neutral"]);
  assert.equal(await p.isChecked("#pf-bgsea"), true, "auto season on by default"); assert.equal(await p.isChecked("#pf-bgwest"), false);
  await p.click('[data-pfbgt="bg:islamic"]'); assert.equal((await p.$$("[data-pfbg]")).length, 8);
  await pick('[data-pfbg="lanterns"]', "bg", "lanterns");
  await p.waitForFunction(() => /svg/.test(getComputedStyle(document.body).backgroundImage));
  await p.click('[data-pfbgt="bg:saudi"]'); await pick('[data-pfbg="qatt"]', "bg", "qatt");
  await p.check("#pf-bgwest"); await p.waitForFunction(() => window.MPPrefs.get().bgWestern === true);
  assert.ok((await tabs()).includes("western"));
  await p.click('[data-pfbgt="bg:western"]'); assert.equal((await p.$$("[data-pfbg]")).length, 5);
  await p.uncheck("#pf-bgwest"); await p.waitForFunction(() => window.MPPrefs.get().bgWestern === false);
  assert.ok(!(await tabs()).includes("western"));
});

test("the season by the Hijri calendar; world holidays only when allowed", async () => {
  await open();
  const r = await p.evaluate(() => {
    const at = window.MPPrefs.bgSeasonAt, f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", day: "numeric" });
    const hm = (d) => { const q = f.formatToParts(d); return [+q.find((x) => x.type === "month").value, +q.find((x) => x.type === "day").value]; };
    const out = {};
    for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += 864e5) {
      const d = new Date(t), [m, day] = hm(d), v = at(d, false);
      if (m === 9 && day === 5) out.ram = v; if (m === 9 && day === 25) out.qadr = v; if (m === 10 && day === 1) out.eid = v;
      if (m === 12 && day === 9) out.hajj = v; if (m === 3 && day === 15) out.none = v;
    }
    out.nat = at(new Date(2027, 8, 23, 12)); out.xmasOff = at(new Date(2026, 11, 25, 12), false); out.xmasOn = at(new Date(2026, 11, 25, 12), true);
    return out;
  });
  assert.deepEqual(r, { ram: "lanterns", qadr: "qadr", eid: "eid", hajj: "hajj", none: "", nat: "national", xmasOff: "", xmasOn: "xmas" });
});

test("server: season ids and switches valid, junk refused; no page errors", async () => {
  await open();
  assert.equal(await put({ bg: "kufic", bgSeasonAuto: false, bgWestern: true }), 200);
  assert.equal(await put({ bgSeasonAuto: "on" }), 400); assert.equal(await put({ bgWestern: 1 }), 400); assert.equal(await put({ bg: "easter" }), 400);
  assert.deepEqual(errors, []);
});
