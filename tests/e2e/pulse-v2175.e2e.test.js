/* global MPPulse */
/* v2.175 «استكشف — نبض الآن» (pulse-ui.js + pulse.css, the lazy sub-chunk «pulse» of «explore») in a real browser on the demo
 * seed: the section sits right after the album header and before «غلاف اليوم»; «يحدث الآن» circles swap the spotlight card;
 * «فعاليات الرواد» filters (الكل / أونلاين / حضوري, the city chip, the calendar strip); «سأحضر» books the event's own free ticket
 * and opens the RSVP sheet; «صمّم استكشافك» saves the taste; #/explore/event/<id> renders the Explore event view; English LTR;
 * no prices of any kind. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });
// «Pi Day» / «Pi2Day» are date names, not amounts
const PRICE = /\d\s*(Pi\b|π|ر\.?\s?س|ريال|SAR|\$)|(\bPi|π|\$)\s*\d|سعر|price/i; // \b: «3 pioneers» is not an amount
const vtext = (p, sel) => p.evaluate((sel) => { const n = document.querySelector(sel).cloneNode(true); n.querySelectorAll('[aria-hidden="true"]').forEach((x) => x.remove()); return n.textContent; }, sel);
const noPrice = (t) => assert.doesNotMatch(String(t).replace(/Pi2?\s?Day/gi, ""), PRICE, "no prices of any kind");

async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  const me = await p.evaluate(() => DB.me);
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(800); }
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-pulse .lc", { timeout: 30000 });
  return { c, p, errors, me };
}

test("placement + «يحدث الآن»: circles swap the spotlight; no prices", async () => {
  const { c, p, errors } = await open("xp_live");
  const r = await p.evaluate(() => ({ kids: [...document.querySelector(".xb").children].map((e) => e.id || e.className.split(" ")[0]), n: document.querySelectorAll("#xb-pulse .lc").length,
    sel: document.querySelector("#xb-pulse .lc.sel")?.dataset.k, peek: document.querySelector("#xp-peek h3").textContent.trim(), first: document.querySelector('#xb-pulse .lc[data-k="0"] > b').textContent.trim(),
    rooms: document.querySelector('#xb-pulse a[href="#/rooms"]') !== null, }));
  r.text = await vtext(p, "#xb-pulse");
  assert.deepEqual(r.kids.slice(0, 5), ["xb-hdr", "xb-doors", "xb-pulse", "xb-sh", "xb-cover"], "header, the doors (v2.177), «نبض الآن», then «غلاف اليوم» under its head");
  assert.ok(r.n >= 2, "live rooms and live events: " + r.n); assert.equal(r.sel, "0"); assert.equal(r.peek, r.first); assert.ok(r.rooms, "«كل الغرف» → #/rooms");
  noPrice(r.text);
  await p.click('#xb-pulse .lc[data-k="1"]');
  await p.waitForFunction(() => document.querySelector("#xp-peek h3").textContent.trim() === document.querySelector('#xb-pulse .lc[data-k="1"] > b').textContent.trim());
  assert.equal(await p.getAttribute('#xb-pulse .lc[data-k="1"]', "aria-pressed"), "true");
  assert.equal(await p.getAttribute('#xb-pulse .lc[data-k="0"]', "aria-pressed"), "false");
  assert.equal(await p.evaluate(() => MPPulse.state().sel), 1);
  assert.match(await p.getAttribute("#xp-peek .bjoin", "href"), /^#\//, "«انضم» stays inside the app");
  assert.deepEqual(errors, []); await c.close();
});

test("«فعاليات الرواد»: الكل / أونلاين / حضوري, the city chip and the calendar strip filter the shelf", async () => {
  const { c, p, errors } = await open("xp_filters");
  const kinds = () => p.evaluate(() => [...document.querySelectorAll("#xp-shelf .tkt .ty")].map((x) => x.textContent.trim()));
  const all = await kinds(); assert.ok(all.length >= 2, "tickets on the shelf: " + all.length);
  assert.equal(await p.getAttribute('#xb-pulse [data-m="all"]', "aria-checked"), "true");
  await p.click('#xb-pulse [data-m="online"]');
  const on = await kinds(); assert.ok(on.length >= 1 && on.every((t) => /أونلاين/.test(t)), "online only: " + on.join(" | "));
  assert.equal(await p.getAttribute('#xb-pulse [data-m="online"]', "aria-checked"), "true");
  await p.click('#xb-pulse [data-m="meet"]');
  const mt = await kinds(); assert.ok(mt.every((t) => /حضوري/.test(t)), "in person only: " + mt.join(" | "));
  await p.click('#xb-pulse [data-m="all"]');
  if (await p.$("#xp-city")) {
    const cities = await p.$$eval("#xp-city option", (o) => o.map((x) => x.value).filter(Boolean));
    if (cities.length) {
      await p.selectOption("#xp-city", cities[0]);
      const ks = await kinds(); assert.ok(ks.every((t) => /أونلاين/.test(t) || t.includes(cities[0])), `«${cities[0]}» or online: ` + ks.join(" | "));
      await p.selectOption("#xp-city", "");
    }
  }
  // calendar strip: a day with events narrows the shelf to it; tapping again clears it
  const day = await p.evaluate(() => { const ds = [...document.querySelectorAll("#xb-pulse .cd")]; const ev = MPPulse.state().d.events; const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(d); return ds.map((x) => x.dataset.d).find((k) => ev.some((e) => ymd(new Date(e.startsAt)) === k)) || null; });
  if (day) {
    await p.click(`#xb-pulse .cd[data-d="${day}"]`);
    assert.equal(await p.getAttribute(`#xb-pulse .cd[data-d="${day}"]`, "aria-pressed"), "true");
    assert.equal(await p.evaluate(() => MPPulse.state().day), day);
    await p.click(`#xb-pulse .cd[data-d="${day}"]`); assert.equal(await p.evaluate(() => MPPulse.state().day), "");
  }
  noPrice(await vtext(p, "#xb-pulse"));
  assert.deepEqual(errors, []); await c.close();
});

test("«سأحضر» books the free ticket and opens the RSVP sheet («قبل ساعة» on, a lead can change)", async () => {
  const { c, p, errors } = await open("xp_rsvp");
  const id = await p.getAttribute("#xp-shelf [data-rs]", "data-rs"); assert.ok(id);
  await p.click(`#xp-shelf [data-rs="${id}"]`);
  await p.waitForSelector(".xp-sheet.rsv.open", { timeout: 10000 });
  const r = await p.evaluate(() => ({ h: document.querySelector(".xp-sheet.rsv h2").textContent.trim(), lead: document.querySelector('.xp-sheet.rsv [data-lead="hour"]').getAttribute("aria-checked"),
    role: document.querySelector(".xp-sheet.rsv").getAttribute("role"), modal: document.querySelector(".xp-sheet.rsv").getAttribute("aria-modal"), ics: document.querySelector(".xp-sheet.rsv a[download]").getAttribute("href"), text: document.querySelector(".xp-sheet.rsv").textContent }));
  assert.equal(r.h, "أنت من الحضور!"); assert.equal(r.lead, "true", "reminder an hour before by default"); assert.equal(r.role, "dialog"); assert.equal(r.modal, "true");
  assert.match(r.ics, /^\/e\/.+\.ics$/); noPrice(r.text);
  await p.click('.xp-sheet.rsv [data-lead="day"]');
  await p.waitForFunction(() => document.querySelector('.xp-sheet.rsv [data-lead="day"]')?.getAttribute("aria-checked") === "true");
  await p.keyboard.press("Escape"); await p.waitForFunction(() => !document.querySelector(".xp-sheet"));
  assert.ok(await p.$(`#xp-shelf .rs.done`), "the ticket now reads «سأحضر ✓»");
  const row = await S.app.ctx.db.get("SELECT COUNT(*) n FROM event_tickets WHERE event_id=$1", [id]).catch(() => null);
  if (row) assert.ok(+row.n >= 1, "a ticket was issued");
  assert.deepEqual(errors, []); await c.close();
});

test("«صمّم استكشافك»: pick 3 interests, change a level, save → the taste is stored", async () => {
  const { c, p, errors } = await open("xp_taste");
  await p.click("#xp-dsg"); await p.waitForSelector(".xp-sheet.psh.open .tb", { timeout: 10000 });
  // fewer than three → a clear error, nothing saved
  await p.evaluate(() => document.querySelectorAll(".xp-sheet .tb.on").forEach((b) => b.click()));
  await p.click("#xp-save"); assert.match(await p.textContent(".xp-sheet .perr"), /ثلاثة اهتمامات/);
  const slugs = await p.$$eval(".xp-sheet .tb", (b) => b.slice(0, 3).map((x) => x.dataset.slug));
  for (const s of slugs) await p.click(`.xp-sheet .tb[data-slug="${s}"]`);
  await p.click('.xp-sheet [data-lv="rooms"][data-v="1"]');
  noPrice(await p.textContent(".xp-sheet.psh"));
  await p.click("#xp-save"); await p.waitForFunction(() => !document.querySelector(".xp-sheet"), null, { timeout: 10000 });
  // the sheet closes before Explore's own refresh lands: read the stored taste from the API
  await p.waitForFunction(() => (MPPulse.state().d.taste?.picks || []).length === 3, null, { timeout: 10000 }).catch(() => { });
  const t = (await p.evaluate(() => MPPulse.data())).taste;
  assert.deepEqual([...t.picks].sort(), [...slugs].sort()); assert.equal(+t.levels.rooms, 1);
  assert.deepEqual(errors, []); await c.close();
});

test("#/explore/event/<id> renders the Explore event view; English LTR; no prices", async () => {
  const { c, p, errors } = await open("xp_event");
  await p.evaluate(() => { location.hash = "#/explore/event/e_demo_balad"; }); await p.waitForSelector(".xe h1", { timeout: 15000 });
  const r = await p.evaluate(() => ({ h1: document.querySelector(".xe h1").textContent.trim(), agenda: document.querySelectorAll(".xe .agd li").length, bar: !!document.querySelector(".xe .dbar [data-rm]"),
    page: document.querySelector('.xe .acts a[href="#/event/e_demo_balad"]') !== null, ics: document.querySelector(".xe .acts a[download]")?.getAttribute("href"), ov: document.documentElement.scrollWidth > innerWidth }));
  assert.equal(r.h1, "ليلة الرواد في البلد"); assert.equal(r.agenda, 4); assert.ok(r.bar, "the fixed «ذكّرني / سأحضر» bar"); assert.ok(r.page, "«صفحة الفعالية» → #/event/<id>");
  assert.ok(r.ics); assert.equal(r.ov, false); noPrice(await vtext(p, ".xe"));
  await p.click("#tbBack"); /* v2.178: the standard top bar's back */ await p.waitForFunction(() => location.hash === "#/explore" || !/explore\/event/.test(location.hash));
  await c.close();
  // English
  const e = await open("xp_event_en", { en: true });
  noPrice(await vtext(e.p, "#xb-pulse"));
  assert.match(await e.p.textContent("#xb-pulse"), /Live now|Pioneer events/);
  await e.p.evaluate(() => { location.hash = "#/explore/event/e_demo_balad"; }); await e.p.waitForSelector(".xe h1", { timeout: 15000 });
  assert.equal(await e.p.evaluate(() => document.documentElement.dir), "ltr");
  const en = await vtext(e.p, ".xe"); noPrice(en); assert.match(en, /Who's going/);
  assert.deepEqual([...errors, ...e.errors], []); await e.c.close();
});
