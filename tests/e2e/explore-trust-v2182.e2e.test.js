/* v2.182 «الثقة في استكشف» on the demo seed at 390: the «رسمي» / «من المجتمع» source tags (section level, one look per kind,
 * official on the launcher, the doors directory, «ملفات الأسبوع» and a door's «صفحات الباب»; community on «نبض الآن» and the
 * verified merchants), the one verified badge (labelled «موثّق» / "Verified", same size everywhere), the «كيف نوثّق؟» line that
 * reaches «مركز الأمان», English labels plus the events filter row and event time line fitting at 390, and no prices. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });
const PRICE = /\d\s*(Pi|π|ر\.?\s?س|ريال|SAR|\$)|(Pi|π|\$)\s*\d|سعر|price/i;
const priced = (t) => String(t).replace(/Pi2Day/g, "").split("\n").some((l) => PRICE.test(l)); // per line («π» over a date is the Pi-day ring); «Pi2Day» is a date
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-disc", { timeout: 20000 });
  for (const id of ["#xb-mags", "#xb-trust"]) { await p.evaluate((id) => document.querySelector(id)?.scrollIntoView({ block: "start" }), id); await p.waitForTimeout(300); }
  await p.waitForSelector("#xb-trust .mc", { timeout: 20000 }); await p.waitForSelector("#xb-mags .xb-sh", { timeout: 20000 }); await p.waitForTimeout(300);
  return { c, p, errors };
}
const facts = (p) => p.evaluate(() => {
  const st = (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.fontSize, s.borderRadius].join("|"); };
  const tags = [...document.querySelectorAll("#view .xu-src")].map((e) => ({ k: e.dataset.src, t: e.textContent.trim(), sec: e.closest("section")?.id || "", head: !!e.closest(".xb-sh,.xu-subh,.xu-trl"), card: !!e.closest(".xu-card,.mc,.tkt,.apt"), st: st(e) }));
  const vb = [...document.querySelectorAll("#view .xu-vb")].map((e) => ({ role: e.getAttribute("role"), label: e.getAttribute("aria-label"), svg: !!e.querySelector("svg"), w: Math.round(e.querySelector("svg").getBoundingClientRect().width), sec: e.closest("section")?.id || "" }));
  const trl = [...document.querySelectorAll("#view .xu-trl")].map((e) => ({ href: e.querySelector("a")?.getAttribute("href"), t: e.querySelector("a")?.textContent.trim(), sec: e.closest("section")?.id || "" }));
  return { tags, vb, trl, text: document.getElementById("view").innerText };
});

test("Explore: official vs community tags per section, one verified badge with a label, the safety line; no prices", async () => {
  const { c, p, errors } = await open("xtr_ar");
  const r = await facts(p);
  const of = r.tags.filter((x) => x.k === "official"), cm = r.tags.filter((x) => x.k === "community");
  assert.deepEqual([...new Set(of.map((x) => x.sec))].sort(), ["xb-apps", "xb-doors", "xb-mags"]);
  assert.deepEqual([...new Set(cm.map((x) => x.sec))].sort(), ["xb-pulse", "xb-trust"]);
  assert.ok(of.every((x) => x.t === "رسمي") && cm.every((x) => x.t === "من المجتمع"), JSON.stringify(r.tags));
  assert.ok(r.tags.every((x) => x.head && !x.card), "tags sit in section heads, never on cards");
  assert.equal(new Set(of.map((x) => x.st)).size, 1, "every official tag looks the same"); assert.equal(new Set(cm.map((x) => x.st)).size, 1, "every community tag looks the same");
  assert.notEqual(of[0].st, cm[0].st, "official and community tags look different");
  assert.ok(r.tags.length <= 6, "a handful of tags, not one per card: " + r.tags.length);
  assert.ok(r.vb.length >= 4, "verified badges: " + r.vb.length);
  assert.ok(r.vb.some((x) => x.sec === "xb-trust"), "verified merchants / apps carry the badge");
  assert.ok(r.vb.every((x) => x.role === "img" && x.label === "موثّق" && x.svg), JSON.stringify(r.vb.slice(0, 3)));
  assert.equal(new Set(r.vb.map((x) => x.w)).size, 1, "one badge size: " + JSON.stringify(r.vb.map((x) => x.w)));
  assert.deepEqual(r.trl.map((x) => x.sec).sort(), ["xb-pulse", "xb-trust"]);
  assert.ok(r.trl.every((x) => x.href === "#/explore/safety" && x.t === "كيف نوثّق؟"), JSON.stringify(r.trl));
  assert.ok(!priced(r.text), "no prices on Explore: " + (r.text.match(new RegExp(".{0,30}(" + PRICE.source + ").{0,30}", "i")) || [""])[0]);
  await p.click("#xb-trust .xu-trl a"); await p.waitForSelector(".xs .shs", { timeout: 20000 });
  assert.equal(await p.evaluate(() => location.hash), "#/explore/safety");
  await p.evaluate(() => { location.hash = "#/explore/door/connect"; }); await p.waitForSelector(".xd-cards", { timeout: 20000 });
  const d = await p.evaluate(() => ({ tags: [...document.querySelectorAll("#view .xu-src")].map((e) => [e.dataset.src, e.textContent.trim(), !!e.closest(".xd-lhw")]), text: document.getElementById("view").innerText }));
  assert.deepEqual(d.tags, [["official", "رسمي", true]]);
  assert.ok(!priced(d.text), "no prices on a door's hub");
  assert.deepEqual(errors, []);
  await c.close();
});

test("English + dark: labels, badges and the events row fit at 390", async () => {
  const { c, p, errors } = await open("xtr_en", { en: true, dark: true });
  const r = await facts(p);
  assert.ok(r.tags.length >= 5 && r.tags.every((x) => (x.k === "official" ? x.t === "Official" : x.t === "Community")), JSON.stringify(r.tags.map((x) => x.t)));
  assert.ok(r.vb.length >= 4 && r.vb.every((x) => x.role === "img" && x.label === "Verified"));
  assert.ok(r.trl.every((x) => x.t === "How we verify"));
  const ev = await p.evaluate(() => {
    const f = document.querySelector("#xb-pulse .flt"), cc = f.querySelector(".cityc"), opt = cc.querySelector("select option");
    const tabs = [...f.querySelectorAll(".xu-tab")].map((b) => { const q = b.getBoundingClientRect(); return Math.round((q.top + q.bottom) / 2); });
    const tm = [...document.querySelectorAll("#xb-pulse .tkt .tmr")].map((x) => ({ fit: x.scrollWidth <= x.clientWidth + 1, h: Math.round(x.getBoundingClientRect().height), t: x.textContent.trim() }));
    return { fits: f.scrollWidth <= f.clientWidth + 1, oneLine: ((q) => [...tabs, Math.round((q.top + q.bottom) / 2)].every((y) => Math.abs(y - tabs[0]) <= 2))(cc.getBoundingClientRect()), cityH: Math.round(cc.getBoundingClientRect().height), sel: cc.querySelector("select").scrollWidth <= cc.querySelector("select").clientWidth + 1, opt: opt.textContent, right: Math.round(cc.getBoundingClientRect().right) <= innerWidth, tm };
  });
  assert.ok(ev.fits && ev.oneLine && ev.right, "filter row on one line: " + JSON.stringify(ev));
  assert.ok(ev.cityH <= 40 && ev.sel && ev.opt === "All cities", "«All cities» on one line: " + JSON.stringify(ev));
  assert.ok(ev.tm.length && ev.tm.every((x) => x.fit && x.h <= 20 && /your time$/.test(x.t)), "event time lines are whole: " + JSON.stringify(ev.tm));
  assert.ok(!priced(r.text), "no prices in English");
  assert.deepEqual(errors, []);
  await c.close();
});
