/* v2.184 «تصميم تفاصيل المنشور» on the demo seed at 390: the post page's design layer (post-ui.js + post.css, a sub-chunk of
 * discovery) — the sticky bar (back works, share / more open the post's own sheets), the frameless post with its stats line,
 * comment send, the «ردّ على فلان ✕» chip (appears, cancels, and a reply lands nested on a thread line), the sort pills
 * (aria-pressed), the discussion search with its icon, the accepted answer in the success colour, WCAG AA text contrast in light
 * and dark (Arabic RTL and English LTR) and 44 px touch targets. Every core id / data-attribute keeps working. */
/* global UI, Cmd */
const test = require("node:test"), assert = require("node:assert");
const { startStack, onboard, MOBILE } = require("./harness");
let S;
test.before(async () => { process.env.SEED_ROOT = require("node:path").join(__dirname, "..", ".."); S = await startStack({ seedDemo: true }); });
test.after(async () => { await S.close(); });
async function open(name, o = {}) {
  const c = await S.browser.newContext({ ...MOBILE, timezoneId: "Asia/Riyadh", reducedMotion: "reduce", colorScheme: o.dark ? "dark" : "light" });
  const p = await c.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  S.app.ctx.rl?.w?.clear?.();
  await onboard(p, S.base, name, "رائدة");
  if (o.en) { await p.evaluate(() => window.MPI18n.setLang("en")); await p.waitForFunction(() => document.documentElement.dir === "ltr"); await p.waitForTimeout(1200); }
  if (o.dark) await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  return { c, p, errors };
}
/** a published demo post with comments (and a picture when one has both) */
const pick = (p) => p.evaluate(() => {
  const n = (x) => DB.comments.filter((c) => c.post === x.id).length, pic = (x) => (x.images && x.images.length) || /url\(/.test(x.media || "");
  return DB.posts.filter((x) => x.status === "published" && !x.repostOf && x.type !== "article").sort((a, b) => (pic(b) ? 3 : 0) + Math.min(n(b), 4) - (pic(a) ? 3 : 0) - Math.min(n(a), 4))[0].id;
});
const go = async (p, pid) => { await p.evaluate((h) => { location.hash = h; }, "#/post/" + pid); await p.waitForSelector(".wrap.pd .pd-top", { timeout: 20000 }); await p.waitForSelector(".chatbar.pd-cb #csend"); await p.waitForTimeout(400); };
/* WCAG AA text contrast of every visible text run on the post page (alpha blended; text over a photo or gradient skipped) */
const contrast = (p) => p.evaluate(() => {
  const parse = (s) => { let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] == null ? 1 : v[3]]; } m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const v = m[1].split(/[\s/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] == null ? 1 : v[3]]; } return null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const blend = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const bgOf = (el) => { const st = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (/url\(|gradient/.test(cs.backgroundImage)) return null; const c = parse(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } } let b = [255, 255, 255, 1]; if (!st.length || st[st.length - 1][3] < 1) b = parse(getComputedStyle(document.body).backgroundColor) || b; for (let i = st.length - 1; i >= 0; i--) b = blend(st[i], b); return b; };
  const low = [], seen = new Set(); let n = 0;
  for (const root of document.querySelectorAll("#view .wrap.pd > :is(.pd-top, .pd-post, .cm-sec), #view .chatbar.pd-cb")) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode());) {
      const el = t.parentElement; if (!t.textContent.trim() || seen.has(el)) continue; seen.add(el);
      if (el.closest("[aria-hidden=true], .av, .gallery, .media")) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el); if (!r.width || !r.height || cs.visibility === "hidden") continue;
      let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity; if (op < 0.05) continue;
      const bg = bgOf(el), fg0 = parse(cs.color); if (!bg || !fg0) continue;
      const fg = blend([fg0[0], fg0[1], fg0[2], fg0[3] * op], bg), L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const px = parseFloat(cs.fontSize), large = px >= 24 || (+cs.fontWeight >= 700 && px >= 18.66); n++;
      if (ratio < (large ? 3 : 4.5)) low.push(`${t.textContent.trim().slice(0, 24)} ${ratio.toFixed(2)} ${cs.color} on rgb(${bg.slice(0, 3).map(Math.round)})`);
    }
  }
  return { n, low };
});
/* controls of the new design under 44 × 44 (a ::after hit area counts) */
const smallTargets = (p) => p.evaluate(() => [...document.querySelectorAll(".pd-top :is(a, button), .pd-post .actions button, .pd-sort button, .pd .cact button, .pd-cb :is(#csend, .pd-rx)")].filter((e) => {
  const r = e.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === "hidden") return false;
  const a = getComputedStyle(e, "::after"), x = a.content !== "none" && a.position === "absolute";
  const w = x ? r.width - (parseFloat(a.left) || 0) - (parseFloat(a.right) || 0) : r.width, h = x ? r.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0) : r.height;
  return Math.max(h, r.height) < 44 || Math.max(w, r.width) < 32;
}).map((e) => `${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 20)} ${e.className}`));

test("top bar: sticky, back works, share and more open the post's own sheets; frameless post with a stats line", async () => {
  const { c, p, errors } = await open("pd_bar");
  const pid = await pick(p);
  await p.evaluate(() => { location.hash = "#/home"; }); await p.waitForTimeout(300);
  await go(p, pid);
  const bar = await p.evaluate(() => { const b = document.querySelector(".pd-top"), back = b.querySelector("a.back"); return { pos: getComputedStyle(b).position, back: back.dataset.ui, label: back.getAttribute("aria-label"), t: b.querySelector("h2").textContent, share: !!b.querySelector("[data-share]"), more: !!b.querySelector("[data-more]"), shell: getComputedStyle(document.getElementById("tbBack")).display, frame: getComputedStyle(document.querySelector(".pd-post")).boxShadow }; });
  assert.equal(bar.pos, "sticky"); assert.equal(bar.back, "back"); assert.equal(bar.label, "رجوع"); assert.equal(bar.t, "المنشور");
  assert.ok(bar.share && bar.more, "share + more in the bar");
  /* the page help «؟» lives in the bar, next to the title (it was a row of its own), and is not covered */
  await p.waitForSelector(".pd-top > .hp-btn", { state: "visible", timeout: 10000 });
  const hp = await p.evaluate(() => { const b = document.querySelector(".pd-top > .hp-btn"), r = b.getBoundingClientRect(); return { hit: !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".hp-btn"), strip: !!document.querySelector("#view .hp-strip"), h: Math.round(document.querySelector(".pd-top").getBoundingClientRect().height) }; });
  assert.ok(hp.hit, "help button reachable"); assert.equal(hp.strip, false); assert.ok(hp.h <= 56, "the bar stays one row (" + hp.h + ")"); assert.equal(bar.shell, "none", "one back button on the page"); assert.equal(bar.frame, "none", "no card frame on the detail");
  const st = await p.evaluate((pid) => ({ line: document.querySelector(".pd-post .pd-stats")?.textContent || "", r: S.reactionsOf(pid).length, cm: S.commentsOf(pid).length, before: document.querySelector(".pd-stats")?.nextElementSibling?.classList.contains("actions") }), pid);
  if (st.r) assert.match(st.line, /تفاعل/); if (st.cm) assert.match(st.line, /تعليق/); assert.ok(st.before, "the stats line sits right above the action bar");
  await p.click(".pd-top [data-share]"); await p.waitForSelector('#sheet [data-a="repost"]', { state: "visible" });
  await p.keyboard.press("Escape"); await p.evaluate(() => typeof closeSheet === "function" && closeSheet()); await p.waitForTimeout(300);
  /* «more» opens the very menu of the post's own ⋯ (other modules extend it) */
  const menu = async (sel) => { await p.evaluate(() => closeSheet()); await p.click(sel); await p.waitForSelector("#sheet .menu button", { state: "visible" }); await p.waitForTimeout(250); return p.evaluate(() => [...document.querySelectorAll("#sheet .menu button")].map((b) => b.textContent.trim()).join("|")); };
  const own = await menu(".pd-post .post-head [data-more]"), top = await menu(".pd-top [data-more]");
  assert.ok(own.length > 0); assert.equal(top, own);
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
  /* the stats line follows a reaction (patchPost redraws the action bar) */
  const n0 = await p.evaluate((pid) => S.reactionsOf(pid).length, pid);
  await p.click(".pd-post .actions [data-react]"); if (await p.$('#sheet [data-r="like"]')) await p.click('#sheet [data-r="like"]');
  await p.waitForFunction(([pid, n0]) => S.reactionsOf(pid).length !== n0, [pid, n0], { timeout: 5000 }); await p.waitForTimeout(300);
  const r2 = await p.evaluate((pid) => ({ n: S.reactionsOf(pid).length, line: document.querySelector(".pd-stats").textContent, before: document.querySelector(".pd-stats").nextElementSibling.classList.contains("actions") }), pid);
  assert.ok(r2.line.includes(await p.evaluate((n) => UI.num(n), r2.n)), "stats line shows the new count"); assert.ok(r2.before);
  await p.click(".pd-top a.back"); await p.waitForFunction(() => location.hash === "#/home", null, { timeout: 5000 });
  assert.deepEqual(errors, []);
  await c.close();
});

test("comment send, reply chip appears and cancels, a reply lands on a thread line, sort pills toggle, search keeps its icon", async () => {
  const { c, p, errors } = await open("pd_cm");
  const pid = await pick(p); await go(p, pid);
  const cb = await p.evaluate(() => { const s = document.getElementById("csend"); return { label: s.getAttribute("aria-label"), svg: !!s.querySelector("svg"), me: !!document.querySelector(".pd-cb > .pd-me"), cin: document.getElementById("cin").getAttribute("aria-label") }; });
  assert.equal(cb.label, "إرسال"); assert.ok(cb.svg && cb.me && cb.cin);
  await p.fill("#cin", "تعليق من اختبار التصميم"); await p.click("#csend");
  await p.waitForFunction(() => [...document.querySelectorAll("#clist .cbody")].some((b) => b.textContent.includes("تعليق من اختبار التصميم")), null, { timeout: 8000 });
  await p.waitForSelector(".wrap.pd .pd-top"); // redrawn page decorated again
  /* reply chip: appears with the name, ✕ clears the target and the placeholder */
  const ph = await p.getAttribute("#cin", "placeholder");
  const name = await p.getAttribute("#clist [data-reply]", "data-name");
  await p.click("#clist [data-reply]");
  await p.waitForSelector(".pd-cb .pd-rc", { state: "visible" });
  assert.match(await p.textContent(".pd-rc"), new RegExp("ردّ على\\s*" + name));
  assert.ok(await p.evaluate(() => !!document.getElementById("cin").dataset.re));
  await p.click(".pd-rc .pd-rx");
  assert.equal(await p.$(".pd-rc"), null, "chip gone");
  assert.equal(await p.evaluate(() => document.getElementById("cin").dataset.re), undefined, "reply target cleared");
  assert.equal(await p.getAttribute("#cin", "placeholder"), ph, "placeholder restored");
  /* a cancelled reply posts a root comment */
  await p.fill("#cin", "جذر بعد الإلغاء"); await p.click("#csend");
  await p.waitForFunction(() => [...document.querySelectorAll("#clist .cbody")].some((b) => b.textContent.includes("جذر بعد الإلغاء")), null, { timeout: 8000 });
  assert.equal(await p.evaluate(() => [...document.querySelectorAll("#clist .cbody")].find((b) => b.textContent.includes("جذر بعد الإلغاء")).closest(".comment").parentElement.id), "clist");
  /* a reply lands nested, on a thread line (logical border) */
  await p.click("#clist > .comment [data-reply]"); await p.waitForSelector(".pd-rc");
  await p.fill("#cin", "ردّ متداخل للاختبار"); await p.click("#csend");
  await p.waitForFunction(() => [...document.querySelectorAll("#clist .comment .comment .cbody")].some((b) => b.textContent.includes("ردّ متداخل للاختبار")), null, { timeout: 8000 });
  const line = await p.evaluate(() => { const k = [...document.querySelectorAll("#clist .comment .comment")].find((x) => x.querySelector(".cbody").textContent.includes("ردّ متداخل")); const cs = getComputedStyle(k); return { w: parseFloat(cs.borderRightWidth), s: cs.borderRightStyle, wl: parseFloat(cs.borderLeftWidth), bubble: getComputedStyle(k.querySelector(".cbody")).backgroundColor }; });
  assert.ok(line.w >= 2 && line.s === "solid", "thread line on the inline-start (right in RTL)"); assert.equal(line.wl, 0); assert.notEqual(line.bubble, "rgba(0, 0, 0, 0)", "bubble background");
  /* sort pills */
  const pressed = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".pd-sort [data-sort]")].map((b) => [b.dataset.sort, b.getAttribute("aria-pressed")])));
  assert.equal(await p.getAttribute(".pd-sort", "role"), "group"); assert.deepEqual(await pressed(), { relevant: "true", new: "false" });
  await p.click('[data-sort="new"]'); await p.waitForFunction(() => document.querySelector('.pd-sort [data-sort="new"]')?.getAttribute("aria-pressed") === "true");
  assert.deepEqual(await pressed(), { relevant: "false", new: "true" });
  await p.click('[data-sort="relevant"]'); await p.waitForFunction(() => document.querySelector('.pd-sort [data-sort="relevant"]')?.getAttribute("aria-pressed") === "true");
  /* search with an icon inside (more than four comments now) */
  for (const t of ["تعليق ثالث للبحث", "تعليق رابع للبحث"]) { await p.fill("#cin", t); await p.click("#csend"); await p.waitForFunction((t) => [...document.querySelectorAll("#clist .cbody")].some((b) => b.textContent.includes(t)), t, { timeout: 8000 }); }
  await p.waitForSelector(".pd-q > .ic + #csearch");
  await p.fill("#csearch", "رابع للبحث"); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => [...document.querySelectorAll("#clist .cbody")].filter((b) => b.offsetParent).length), 1);
  assert.deepEqual(errors, []);
  await c.close();
});

test("accepted answer in the success colour; contrast AA + 44 px targets in light, dark and English", async () => {
  for (const o of [{}, { dark: true }, { en: true }, { en: true, dark: true }]) {
    const tag = (o.en ? "en" : "ar") + (o.dark ? "-dark" : "-light");
    const { c, p, errors } = await open("pd_" + tag.replace("-", "_"), o);
    const qid = await p.evaluate(() => { const r = Cmd.createPost({ type: "question", text: "سؤال لاختبار أفضل إجابة؟", topic: "learn" }); return (r.post || r).id; });
    await go(p, qid);
    await p.fill("#cin", "هذه أفضل إجابة"); await p.click("#csend"); await p.waitForSelector("#clist [data-accept]", { timeout: 8000 });
    await p.click("#clist [data-reply]"); await p.waitForSelector(".pd-rc"); await p.fill("#cin", "ردّ على الإجابة"); await p.click("#csend");
    await p.waitForSelector("#clist .comment .comment", { timeout: 8000 });
    await p.click("#clist [data-accept]"); await p.waitForSelector("#clist .comment.accepted .sbadge.ok");
    await p.click("#clist [data-reply]"); await p.waitForSelector(".pd-rc"); // the chip is checked too
    const acc = await p.evaluate(() => { const b = document.querySelector(".comment.accepted > .cbody"); const cs = getComputedStyle(b); return { bg: cs.backgroundColor, sh: cs.boxShadow }; });
    assert.notEqual(acc.bg, "rgba(0, 0, 0, 0)"); assert.match(acc.sh, /inset/);
    const r = await contrast(p);
    assert.ok(r.n > 10, tag + ": text checked"); assert.deepEqual(r.low, [], tag + " contrast");
    assert.deepEqual(await smallTargets(p), [], tag + " targets");
    const pid = await pick(p); await go(p, pid);
    const r2 = await contrast(p); assert.deepEqual(r2.low, [], tag + " contrast (demo post)");
    assert.deepEqual(await smallTargets(p), [], tag + " targets (demo post)");
    if (o.en) assert.equal(await p.evaluate(() => [document.querySelector(".pd-top h2").textContent, document.getElementById("csend").getAttribute("aria-label")].join("|")), "Post|Send");
    /* focus ring on the bar's buttons */
    await p.focus(".pd-top [data-share]"); await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Tab");
    assert.match(await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), /solid|auto/);
    assert.deepEqual(errors, [], tag);
    await c.close();
  }
});
