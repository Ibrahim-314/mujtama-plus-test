/* global MPTrust */
/* v2.174 «تطبيقات وتجّار + مركز الأمان» (trust-ui.js + trust.css, the lazy sub-chunk «trust» of «explore») in a real browser on
 * the demo seed: the section after «ملفات الأسبوع» (heading, «موثّقون فقط», category chips, tilted app tiles with «جديد» / «رائج»,
 * rating and pioneers, the rainbow «مركز الأمان» banner with the unread alerts, verified merchants with «ثقة ٩٦٪», orders, years
 * and «زر المتجر»), the merchant and app detail pages (cover, «لماذا نثق به» bars, reviews, your review, the fixed bar with
 * «زر المتجر» / «افتح التطبيق» and «بلّغ»), «مركز الأمان» («افحص قبل ما تضغط» verdicts, «درع الرائد», the alerts row, the
 * report sheet), the staff queue, dark mode + reduced motion, English LTR, keyboard and axe at 390. No prices anywhere. */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); await S.app.ctx.services.trends.compute(); });
test.after(async () => { await S.close(); });
const PRICE = /\d\s*(Pi|π|ر\.?\s?س|ريال|SAR|\$)|(Pi|π|\$)\s*\d|سعر|price/i;
const axe = async (p, root = "#view") => {
  await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return p.evaluate(async (root) => (await window.axe.run(document.querySelector(root), { runOnly: ["wcag2a", "wcag2aa"], resultTypes: ["violations"] })).violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id + ": " + v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(" | ")), root);
};
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: o.reduced ? "reduce" : "no-preference", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  const me = await p.evaluate(() => DB.me);
  if (o.admin) { await S.app.ctx.db.run("UPDATE users SET role='admin' WHERE id=$1", [me]); await p.evaluate(async () => { try { await refresh(); } catch { /* */ } }); }
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await p.evaluate(() => { location.hash = "#/explore"; }); await p.waitForSelector("#xb-disc", { timeout: 20000 });
  await p.evaluate(() => document.querySelector("#xb-trust").scrollIntoView({ block: "start" }));
  await p.waitForSelector("#xb-trust .apt", { timeout: 20000 }); await p.waitForTimeout(300);
  return { c, p, errors, me };
}

test("section: after «ملفات الأسبوع» — chips, app tiles with stickers (flat since v2.177), the safety banner, verified merchants; filters; no prices", async () => {
  const { c, p, errors } = await open("xt_section");
  const r = await p.evaluate(() => {
    const kids = [...document.querySelector(".xb").children].map((e) => e.id || e.className.split(" ")[0]);
    const t = [...document.querySelectorAll("#xb-trust .apt")], m = [...document.querySelectorAll("#xb-trust .mc")];
    return { kids, h: document.querySelector("#xt-h").textContent.trim(), cats: [...document.querySelectorAll("#xb-trust .cats button")].map((b) => b.textContent.trim()), on: document.querySelector("#xb-trust .cats .on").textContent,
      names: t.map((x) => x.querySelector(".nm").textContent), stk: t.map((x) => x.querySelector(".stk")?.textContent.trim() || ""), rt: t[0].querySelector(".rt").textContent.trim(), href: t[0].getAttribute("href"), tilt: getComputedStyle(t[0]).transform !== "none",
      label: t[0].getAttribute("aria-label"), ban: document.querySelector("#xb-trust .sban").textContent.replace(/\s+/g, " ").trim(), banHref: document.querySelector("#xb-trust .sban").getAttribute("href"),
      merch: m.map((x) => [x.querySelector(".mn").textContent.trim(), x.querySelector(".tbadge").textContent.trim(), x.querySelector(".mstats").textContent.replace(/\s+/g, ""), x.querySelector(".store").getAttribute("href")]),
      text: document.querySelector("#xb-trust").textContent };
  });
  const iM = r.kids.indexOf("xb-mags"), iT = r.kids.indexOf("xb-trust");
  assert.ok(iM > 0 && iT === iM + 1, "right after «ملفات الأسبوع»: " + r.kids.join(","));
  assert.equal(r.h, "تطبيقات وتجّار"); assert.deepEqual(r.cats, ["الكل", "ألعاب", "أدوات", "تعليم", "تجارة", "اجتماعي"]); assert.equal(r.on, "الكل");
  assert.deepEqual(r.names, ["ركن الألغاز", "بسطة", "تعلّم معنا", "دفتر الرائد", "دروب", "سوالف"], "most trusted first");
  assert.deepEqual(r.stk, ["رائج", "", "جديد", "", "رائج", "جديد"]);
  assert.equal(r.rt, "٤٫٨١٢٫٤ ألف"); assert.equal(r.href, "#/explore/app/xa_puz"); assert.ok(!r.tilt, "v2.177: flat app tiles in the feed (no tilt)");
  assert.match(r.label, /ركن الألغاز — ألعاب، تقييم ٤٫٨، ١٢٫٤ ألف رائد، موثّق/);
  assert.equal(r.ban.replace(/\s+/g, ""), "٣مركزالأمانافحصأيرابطقبلماتضغط٣تنبيهاتاحتيالجديدة"); assert.equal(r.banHref, "#/explore/safety");
  assert.deepEqual(r.merch[0], ["دار العود", "ثقة ٩٦٪", "١٬٢٤٠طلبمكتمل٤سنواتنشاط٤٫٩تقييم", "#/explore/merchant/xm_oud"], "no shop in «السوق» → the detail page");
  assert.deepEqual(r.merch.map((x) => x[1]), ["ثقة ٩٦٪", "ثقة ٩٤٪", "ثقة ٩٣٪", "ثقة ٩٨٪"]);
  assert.doesNotMatch(r.text, PRICE, "no prices of any kind");
  // chips and «موثّقون فقط»
  await p.click('#xb-trust .cats [data-cat="games"]'); await p.waitForFunction(() => document.querySelectorAll("#xb-trust .apt").length === 1);
  assert.equal(await p.getAttribute('#xb-trust .cats [data-cat="games"]', "aria-pressed"), "true");
  assert.equal(await p.evaluate(() => document.querySelectorAll("#xb-trust .mc").length), 0, "no merchants in games");
  await p.click('#xb-trust .cats [data-cat="all"]'); await p.waitForFunction(() => document.querySelectorAll("#xb-trust .apt").length === 6);
  await p.click("#xb-trust .xt-vo"); assert.equal(await p.evaluate(() => document.querySelectorAll("#xb-trust .apt").length), 5, "«سوالف» is not verified yet");
  await p.click("#xb-trust .xt-vo"); assert.equal(await p.evaluate(() => document.querySelectorAll("#xb-trust .apt").length), 6);
  const v = await axe(p, "#xb-trust"); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("merchant detail: cover, trust, «لماذا نثق به» bars, photos, reviews, your review, «زر المتجر» + «بلّغ»; no tab bar", async () => {
  const { c, p, errors } = await open("xt_detail");
  await p.click("#xb-trust .mc .mn"); await p.waitForSelector(".xd .dhead");
  assert.equal(await p.evaluate(() => location.hash), "#/explore/merchant/xm_oud");
  const r = await p.evaluate(() => ({ h1: document.querySelector(".xd h1").textContent.trim(), ml: document.querySelector(".xd .ml").textContent, badge: document.querySelector(".xd .dhead .tbadge").textContent.trim(),
    stats: document.querySelector(".xd .mstats").textContent.replace(/\s+/g, ""), photos: document.querySelectorAll(".xd .gph").length, why: [...document.querySelectorAll(".xd .why4 li")].map((l) => [l.querySelector("b").textContent, l.querySelector("small").textContent, l.style.getPropertyValue("--bw")]),
    rv: document.querySelectorAll(".xd .rvc").length, store: document.querySelector(".xd .dbar .store")?.getAttribute("href"), rpt: document.querySelector(".xd .dbar .rpt").textContent.trim(), nav: getComputedStyle(document.querySelector(".bottomnav")).display,
    bar: getComputedStyle(document.querySelector(".xd .dbar")).position }));
  assert.equal(r.h1, "دار العود"); assert.equal(r.ml, "الطائف · عطور وبخور · عبدالله المالكي"); assert.equal(r.badge, "ثقة ٩٦٪");
  assert.equal(r.stats, "١٬٢٤٠طلبمكتمل٤سنواتنشاط٤٫٩تقييم"); assert.equal(r.photos, 4);
  assert.deepEqual(r.why.map((w) => w[0]), ["هوية موثّقة", "تقييمات المجتمع", "سجل البلاغات", "مدة النشاط"]);
  assert.equal(r.why[0][1], "تحقّقنا من هوية المالك والسجل التجاري"); assert.equal(r.why[1][1], "٤٫٩ من ٥ · ٣١٢ تقييم من رواد"); assert.equal(r.why[2][1], "لا بلاغات مؤكدة خلال آخر ١٢ شهراً"); assert.equal(r.why[3][1], "٤ سنوات في مجتمع بلس");
  assert.deepEqual(r.why.map((w) => w[2]), ["100%", "97%", "100%", "80%"]);
  assert.equal(r.rv, 3); assert.equal(r.store, "#/u/dar_aloud", "no shop in «السوق»: the merchant's own page"); assert.equal(r.rpt, "بلّغ");
  assert.equal(r.nav, "none", "full screen"); assert.equal(r.bar, "fixed");
  let v = await axe(p, ".xd"); assert.deepEqual(v, [], v.join("\n"));
  // your review (stars by keyboard too)
  await p.click('.xd .rvstars [data-s="4"]'); await p.keyboard.press("ArrowLeft");
  assert.equal(await p.getAttribute('.xd .rvstars [data-s="5"]', "aria-checked"), "true", "RTL: ArrowLeft = one more star");
  await p.fill(".xd .myrv textarea", "رائحة العود ثابتة وتغليف أنيق"); await p.click(".xd .rvsend");
  await p.waitForFunction(() => [...document.querySelectorAll(".xd .rvc p")].some((x) => x.textContent === "رائحة العود ثابتة وتغليف أنيق"), null, { timeout: 8000 });
  assert.match(await p.textContent(".xd .why4 li:nth-child(2) small"), /٣١٣ تقييم/);
  // «بلّغ» opens the sheet about this merchant
  await p.click("#xt-rep"); await p.waitForSelector(".rsheet.open");
  assert.match(await p.textContent(".rsheet .rsub"), /دار العود/); assert.equal(await p.getAttribute('.rsheet [data-t="merchant"]', "aria-checked"), "true");
  await p.waitForFunction(() => document.activeElement?.dataset?.t === "merchant", null, { timeout: 3000 }); // focus moves into the sheet
  await p.keyboard.press("Escape"); await p.waitForFunction(() => !document.querySelector(".rsheet"));
  // an app: «افتح التطبيق» opens outside, in a new tab
  await p.evaluate(() => { location.hash = "#/explore/app/xa_puz"; }); await p.waitForSelector(".xd .dhead .aring");
  const a = await p.evaluate(() => ({ h1: document.querySelector(".xd h1").textContent.trim(), open: document.querySelector(".xd .dbar .store").getAttribute("href"), tgt: document.querySelector(".xd .dbar .store").getAttribute("target"), rel: document.querySelector(".xd .dbar .store").getAttribute("rel"), why: document.querySelector(".xd .why4 li:nth-child(3) small").textContent, g: document.querySelector(".xd .dsec h2").textContent }));
  assert.equal(a.h1, "ركن الألغازرائج"); assert.equal(a.open, "https://puzzlecorner.pi-apps.example"); assert.equal(a.tgt, "_blank"); assert.equal(a.rel, "noopener noreferrer");
  assert.equal(a.why, "بلاغان قديمان أُغلقا بعد المراجعة"); assert.equal(a.g, "من التطبيق");
  v = await axe(p, ".xd"); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("«مركز الأمان»: check a link and a username, «درع الرائد», the alerts row, the report sheet → the staff queue", async () => {
  const { c, p, errors, me } = await open("xt_safety");
  await p.click("#xb-trust .sban"); await p.waitForSelector(".xs .shs");
  assert.equal(await p.evaluate(() => location.hash), "#/explore/safety");
  // a known scam
  await p.fill("#xt-ck input", "pi-mainnet-claim.net/migrate"); await p.press("#xt-ck input", "Enter");
  await p.waitForSelector(".xs .vwrap.show .vd.bad");
  const b = await p.evaluate(() => ({ on: document.querySelector(".xs .lv.on").textContent.trim(), b: document.querySelector(".xs .vhead b").textContent, code: document.querySelector(".xs .vhead code").textContent, rs: [...document.querySelectorAll(".xs .vr li")].map((l) => l.textContent.trim()), warn: !!document.querySelector("[data-vwarn]"), live: document.querySelector("#xt-live").textContent }));
  assert.equal(b.on, "احتيال معروف"); assert.equal(b.b, "احتيال معروف"); assert.equal(b.code, "pi-mainnet-claim.net/migrate");
  assert.deepEqual(b.rs, ["النطاق يقلّد اسم «Pi Network» وليس رسمياً", "أُنشئ قبل ٣ أيام فقط", "يطلب عبارة المرور (٢٤ كلمة)", "بلّغ عنه ٦ رواد هذا الأسبوع"]);
  assert.ok(b.warn); assert.equal(b.live, "النتيجة: احتيال معروف");
  // a suspicious username, a safe official link
  await p.fill("#xt-ck input", "@pi_support_team"); await p.click(".xs .ckgo"); await p.waitForSelector(".xs .vd.sus");
  assert.match(await p.textContent(".xs .vr"), /حساب ينتحل صفة فريق الباي أو الدعم/);
  await p.fill("#xt-ck input", "https://minepi.com"); await p.click(".xs .ckgo"); await p.waitForSelector(".xs .vd.ok");
  assert.match(await p.textContent(".xs .vd.ok"), /نطاق رسمي لخدمة معروفة[\s\S]*لا تكتب عبارة المرور/);
  // «درع الرائد»: a self step
  assert.match(await p.textContent(".xs .ring2 b"), /^٠$/);
  await p.click('[data-sh="offline"]'); await p.waitForFunction(() => document.querySelector(".xs .ring2 b").textContent === "٢٨");
  assert.equal(await p.getAttribute('[data-sh="offline"]', "aria-checked"), "true");
  // the alerts row: three cards with «كيف تحمي نفسك», swipeable (scroll snap), read when seen
  const al = await p.evaluate(() => ({ n: document.querySelectorAll(".xs .alc").length, t: [...document.querySelectorAll(".xs .alc h3")].map((h) => h.textContent), prot: document.querySelector(".xs .alc .aprot").textContent.trim(), tips: document.querySelectorAll(".xs .alc:first-child li").length, snap: getComputedStyle(document.querySelector("#xt-al")).scrollSnapType }));
  assert.equal(al.n, 3); assert.deepEqual(al.t, ["«مين نت» مزيّف", "توثيق KYC وهمي", "«ضاعف الباي»"]); assert.equal(al.prot, "كيف تحمي نفسك"); assert.equal(al.tips, 3); assert.match(al.snap, /x mandatory/);
  await p.evaluate(() => document.querySelector("#xt-al").scrollIntoView({ block: "center" })); await p.waitForTimeout(2000);
  await p.focus("#xt-al"); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(2200); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(2200);
  const read = Number((await S.app.ctx.db.get("SELECT COUNT(*) n FROM explore_shield WHERE user_id=$1 AND item LIKE 'alert:%'", [me])).n);
  assert.equal(read, 3, "every card seen is read"); await p.waitForFunction(() => document.querySelector(".xs .ring2 b").textContent === "٤٩");
  let v = await axe(p, ".xs"); assert.deepEqual(v, [], v.join("\n"));
  // «بلّغ عن احتيال»
  await p.click("#xt-repo"); await p.waitForSelector(".rsheet.open");
  const s = await p.evaluate(() => ({ chips: [...document.querySelectorAll(".rsheet .rch")].map((x) => x.textContent), on: document.querySelector('.rsheet [aria-checked="true"].rch').textContent, anon: document.querySelector(".rsheet .anon").getAttribute("aria-checked"), role: document.querySelector(".rsheet").getAttribute("role") }));
  assert.deepEqual(s.chips, ["رابط مزيّف", "حساب منتحل", "ضاعف الباي", "توثيق وهمي", "تاجر لم يسلّم", "أخرى"]); assert.equal(s.on, "رابط مزيّف"); assert.equal(s.anon, "true"); assert.equal(s.role, "dialog");
  await p.click(".rsheet .rsend"); assert.match(await p.textContent(".rsheet .rerr"), /أضف الرابط أو اسم المستخدم/);
  await p.click('.rsheet [data-t="doubling"]'); await p.fill("#xt-rt", "@double_my_pi_now"); await p.fill("#xt-rn", "وصلتني رسالة في مجموعة");
  v = await axe(p, ".rsheet"); assert.deepEqual(v, [], v.join("\n"));
  await p.click(".rsheet .rsend"); await p.waitForSelector(".rsheet.done");
  assert.match(await p.textContent(".rsheet .rdone"), /وصل بلاغك!رقم البلاغ #[٠-٩]+ · فريق الأمان يراجعه خلال ٢٤ ساعة[\s\S]*\+٥ لدرع الرائد/);
  const row = await S.app.ctx.db.get("SELECT * FROM explore_scam_reports WHERE user_id=$1", [me]);
  assert.equal(row.type, "doubling"); assert.equal(row.target, "@double_my_pi_now"); assert.equal(Number(row.anon), 1); assert.equal(row.status, "open"); assert.equal(row.note, "وصلتني رسالة في مجموعة");
  await p.click(".rsheet .rclose"); await p.waitForFunction(() => !document.querySelector(".rsheet"));
  assert.equal(await p.textContent(".xs .ring2 b"), "٥٤", "+5 after a report");
  assert.deepEqual(errors, []); await c.close();
  // the staff queue under «الإدارة»
  const A = await open("xt_staff", { admin: true });
  await A.p.evaluate(() => { location.hash = "#/admin"; }); await A.p.waitForSelector("#xt-adm-link", { timeout: 20000 });
  await A.p.click("#xt-adm-link"); await A.p.waitForSelector(".xq-list");
  const q = await A.p.evaluate(() => [...document.querySelectorAll(".xq-it")].map((x) => x.textContent.replace(/\s+/g, " ")));
  const mine = q.find((x) => x.includes("@double_my_pi_now")); assert.ok(mine, q.join("\n")); assert.match(mine, /المبلّغ أخفى اسمه/); assert.doesNotMatch(mine, /xt_safety/);
  await A.p.click(`.xq-it[data-id="${row.id}"] [data-act="confirm"]`); await A.p.waitForFunction((id) => !document.querySelector(`.xq-it[data-id="${id}"]`), row.id);
  assert.equal((await S.app.ctx.db.get("SELECT status FROM explore_scam_reports WHERE id=$1", [row.id])).status, "confirmed");
  assert.equal((await S.app.ctx.db.get("SELECT verdict FROM explore_scam_list WHERE target='@double_my_pi_now'")).verdict, "bad");
  assert.deepEqual(A.errors, []); await A.c.close();
});

test("dark mode + reduced motion: AA contrast, still pages, the sheet without the slide", async () => {
  const { c, p, errors } = await open("xt_dark", { dark: true, reduced: true });
  let v = await axe(p, "#xb-trust"); assert.deepEqual(v, [], v.join("\n"));
  assert.notEqual(await p.evaluate(() => getComputedStyle(document.querySelector("#xb-trust .apt")).backgroundColor), "rgb(255, 255, 255)", "dark tiles");
  await p.evaluate(() => { location.hash = "#/explore/merchant/xm_wsl"; }); await p.waitForSelector(".xd .dhead");
  assert.ok(await p.evaluate(() => document.querySelector(".xt").classList.contains("still")));
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".xd .why4 .bar u")).animationName), "none");
  v = await axe(p, ".xd"); assert.deepEqual(v, [], v.join("\n"));
  await p.evaluate(() => { location.hash = "#/explore/safety"; }); await p.waitForSelector(".xs .shs");
  await p.fill("#xt-ck input", "bit.ly/3xYz"); await p.click(".xs .ckgo"); await p.waitForSelector(".xs .vd.sus");
  assert.match(await p.evaluate(() => getComputedStyle(document.querySelector(".xs .vwrap")).transitionDuration), /^0s/);
  v = await axe(p, ".xs"); assert.deepEqual(v, [], v.join("\n"));
  await p.click("#xt-repo"); await p.waitForSelector(".rsheet.open");
  assert.match(await p.evaluate(() => getComputedStyle(document.querySelector(".rsheet")).transitionDuration), /^0s/);
  v = await axe(p, ".rsheet"); assert.deepEqual(v, [], v.join("\n"));
  assert.deepEqual(errors, []); await c.close();
});

test("English (LTR, Latin digits): the section, a merchant, «مركز الأمان» and the sheet", async () => {
  const { c, p, errors } = await open("xt_en", { en: true });
  const r = await p.evaluate(() => ({ h: document.querySelector("#xt-h").textContent.trim(), cats: [...document.querySelectorAll("#xb-trust .cats button")].map((b) => b.textContent.trim()), names: [...document.querySelectorAll("#xb-trust .apt .nm")].map((x) => x.textContent),
    rt: document.querySelector("#xb-trust .apt .rt").textContent.trim(), ban: document.querySelector("#xb-trust .sban").textContent.replace(/\s+/g, " ").trim(), badge: document.querySelector("#xb-trust .mc .tbadge").textContent.trim(), store: document.querySelector("#xb-trust .mc .store").textContent.trim(), stats: document.querySelector("#xb-trust .mc .mstats").textContent.replace(/\s+/g, " ").trim() }));
  assert.equal(r.h, "Apps and merchants"); assert.deepEqual(r.cats, ["All", "Games", "Tools", "Learning", "Trade", "Social"]);
  assert.equal(r.names[0], "Puzzle Corner"); assert.equal(r.rt, "4.812.4K"); assert.equal(r.ban.replace(/\s+/g, ""), "3SafetyCenterCheckanylinkbeforeyoutap3newscamalerts");
  assert.equal(r.badge, "Trust 96%"); assert.equal(r.store, "Visit the shop"); assert.equal(r.stats, "1,240orders done4years active4.9rating");
  await p.evaluate(() => { location.hash = "#/explore/merchant/xm_oud"; }); await p.waitForSelector(".xd .dhead"); await p.waitForTimeout(600);
  assert.equal(await p.textContent(".xd h1"), "Dar Al-Oud"); assert.match(await p.textContent(".xd .why4"), /Verified identity.*We verified the owner's identity.*4.9 of 5 · 31\d reviews from pioneers/);
  await p.evaluate(() => { location.hash = "#/explore/safety"; }); await p.waitForSelector(".xs .shs"); await p.waitForTimeout(600);
  await p.fill("#xt-ck input", "pi-mainnet-claim.net/migrate"); await p.click(".xs .ckgo"); await p.waitForSelector(".xs .vd.bad"); await p.waitForTimeout(500);
  assert.equal(await p.textContent(".xs .vhead b"), "Known scam"); assert.match(await p.textContent(".xs .vr"), /imitates “Pi Network”.*Created only 3 days ago.*Reported by 6 pioneers this week/);
  assert.equal(await p.textContent(".xs .alc h3"), "Fake “Mainnet”");
  await p.click("#xt-repo"); await p.waitForSelector(".rsheet.open"); await p.waitForTimeout(600);
  assert.match(await p.textContent(".rsheet"), /Report a scam[\s\S]*What kind of scam\?[\s\S]*Fake link/);
  assert.doesNotMatch(await p.textContent(".xs"), /[\u0600-\u06FF]/, "no Arabic left on the page (demo data has English)");
  const v = await axe(p, ".xs"); assert.deepEqual(v, [], v.join("\n"));
  assert.equal(typeof (await p.evaluate(() => typeof MPTrust)), "string");
  assert.deepEqual(errors, []); await c.close();
});
