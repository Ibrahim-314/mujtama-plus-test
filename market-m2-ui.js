/* مجتمع بلس — v2.205 «السوق M2 · صفحة المنتج» (sub-chunk "mk2" of "market", with its own stylesheet market-m2.css).
 * Runs after «M0» laid the product page on the kit (MPMarketM0.item calls MPMarketM2.item). Like M0 it never redraws data and
 * never calls payment, escrow, offer or order APIs: it re-arranges and re-labels the nodes the market layers drew, and a
 * MutationObserver repeats the (idempotent) pass when a later layer adds its part. The approved M2 mockup:
 *   gallery   counter pill «١ من ٣» (bottom start) · zoom button (bottom end) · share · save · «المزيد» (top end) · 56px thumbnails;
 *             the full-screen viewer gains a thumbnail strip and a one-time «قرّب بإصبعين» hint (pinch/double-tap zoom stays V5's)
 *   info      store link · title · ★ rating + «N تقييمات» + condition chip · price + «وفّر N٪» · sale countdown · stock note
 *   options   colours as swatches with the colour's name under each, sizes as chips (sold-out struck); the first option in stock
 *             is picked for the buyer (V5's picker handles price, stock and the «اختر أولاً» guard as before)
 *   assure    ONE box of rows: delivery · escrow · disputes/returns (→ store policies)
 *   more      «قدّم عرضاً» · «نبّهني إذا نزل السعر» · «اسأل البائع» · «اسأل مساعد الشراء» · «انسخ الرابط» · «أبلغ» — in a sheet
 *   details   the M0 tabs become a sticky section nav over stacked sections (الوصف · المواصفات · التقييمات · الأسئلة) with scroll-spy
 *   seller    name + ONE verified mark · tagline · three facts (rating · reviews · sales) · «زيارة المتجر» + «تابع المتجر»
 *   bar       ONE primary «اشترِ الآن» (solid) + the cart as an icon button; the price joins the bar once the page price scrolls away */
(function MarketM2() {
  const U = window.MPMarket?._u; if (!U) return;
  const { h, icon, cnt, arN } = U;
  const $ = (r, q) => r.querySelector(q), $$ = (r, q) => [...r.querySelectorAll(q)];
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const txt = (n) => (n?.textContent || "").replace(/\s+/g, " ").trim();
  const setT = (n, v) => { if (n && n.textContent !== v) n.textContent = v; };
  const num = (s) => { const x = parseFloat(String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[٬,]/g, "")); return Number.isFinite(x) ? x : NaN; };
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* Arabic counted nouns: ١ تقييم واحد · ٢ تقييمان · ٣–١٠ تقييمات · ١١+ تقييماً */
  const plural = (n, [one, two, few, many]) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${cnt(n)} ${few}` : `${cnt(n)} ${many}`);
  const REVIEWS = ["تقييم واحد", "تقييمان", "تقييمات", "تقييماً"];
  /* colour names a seller types → a swatch (anything else keeps the plain chip) */
  const SW = { "أسود": "#1d1b22", "أبيض": "#f6f4ef", "رمادي": "#8d8b93", "فضي": "#c4c6cc", "ذهبي": "#c9a24a", "بيج": "#d9c6a5", "بني": "#7a5233", "أحمر": "#c8312f", "عنابي": "#7c1f2c", "وردي": "#ef9fb8", "برتقالي": "#ec7a2d", "أصفر": "#f1c232", "أخضر": "#2f8f57", "زيتي": "#6b6b2e", "أزرق": "#2f6fd6", "كحلي": "#1f2a4d", "سماوي": "#7cc4ea", "بنفسجي": "#7a4bd1", "تركواز": "#21a6a0" };
  const swatch = (label) => SW[String(label).trim().replace(/^ال/, "")] || SW[String(label).trim()] || "";

  function item(pg, L, o) {
    if (!pg || pg._m2) return; pg._m2 = 1;
    pg.classList.add("m2");
    const dig = !!o.dig;
    gallery(pg, L);
    nav(pg);
    if (!o.mine) more(pg, L);
    // the seller card follows the details (mockup: description → specs → reviews → seller → rails)
    const sel = $(pg, ".mk0-sel"), tsec = $(pg, ".mk0-tsec"); if (sel && tsec) tsec.after(sel);
    const pass = () => { if (!pg.isConnected) return mo.disconnect(); info(pg, L); options(pg); assure(pg, dig); seller(pg, L); bar(pg); counts(pg); };
    let q = 0, n = 0, t0 = Date.now();
    const mo = new MutationObserver(() => { if (q) return; q = 1; queueMicrotask(() => { q = 0; if (Date.now() - t0 > 1000) { t0 = Date.now(); n = 0; } if (++n <= 40) pass(); }); });
    mo.observe(pg, { childList: true, subtree: true, characterData: true });
    const bw = pg.nextElementSibling?.classList.contains("mk0-barw") ? pg.nextElementSibling : null; if (bw) mo.observe(bw, { childList: true, subtree: true });
    pass();
  }

  /* ---------- gallery: tools, counter, zoom button; the viewer's thumbnails ---------- */
  function gallery(pg, L) {
    const g = $(pg, ".mk3-gal"), gal = $(pg, "#mk-gal"), gt = $(pg, ".mk0-gtools"); if (!g) return;
    if (gt) {
      gt.classList.add("mk2-gt");
      const zm = $(gt, "#mk-gzm"); if (zm && gal) { zm.classList.add("mk2-zm"); gal.append(zm); }
      const b = el(`<button type="button" class="mk2-fb" id="mk2-more" aria-haspopup="dialog" aria-label="المزيد">${icon("more")}</button>`); gt.append(b);
    }
    const c = $(pg, "#mk-gc"); if (c) c.classList.add("mk2-cnt");
  }
  let lbSeen = false;
  const lbObs = new MutationObserver(() => { const lb = document.getElementById("mk-lb"); if (lb && !lb._m2 && document.querySelector(".m2 #mk-gal")) viewer(lb); });
  lbObs.observe(document.body, { childList: true });
  function viewer(lb) {
    lb._m2 = 1; lb.classList.add("mk2-lb");
    const slides = $$(document, ".m2 #mk-gal [data-mk-slide] img"), img = $(lb, "#mk-lbi");
    if (slides.length > 1 && img) {
      const strip = el(`<div class="mk2-lbt" role="group" aria-label="مصغّرات الصور">${slides.map((s, i) => `<button type="button" data-i="${i}" aria-label="الصورة ${cnt(i + 1)}"><img src="${h(s.currentSrc || s.src)}" alt="" decoding="async"></button>`).join("")}</div>`);
      lb.append(strip);
      const at = () => { const u = img.getAttribute("src") || ""; return Math.max(0, slides.findIndex((s) => s.getAttribute("src") === u)); };
      const cn = el(`<span class="mk2-lbn" aria-hidden="true"></span>`); lb.append(cn); // «٢ من ٣» at the top (the caption's own «١ / ٣» reads backwards in RTL)
      const mark = () => { const i = at(); $$(strip, "button").forEach((b, j) => b.setAttribute("aria-current", String(j === i))); cn.textContent = `${cnt(i + 1)} من ${cnt(slides.length)}`; };
      new MutationObserver(mark).observe(img, { attributes: true, attributeFilter: ["src"] }); mark();
      strip.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (!b) return; e.stopPropagation(); let d = Number(b.dataset.i) - at(); const step = $(lb, d > 0 ? "#mk-lbn" : "#mk-lbp"); while (d && step) { step.click(); d += d > 0 ? -1 : 1; } });
    }
    if (!lbSeen) { lbSeen = true; const tip = el(`<p class="mk2-hint" aria-hidden="true">${icon("expand")}قرّب بإصبعين أو انقر مرتين</p>`); lb.append(tip); setTimeout(() => tip.classList.add("out"), 2600); }
  }

  /* ---------- info: rating line, discount label, condition chip ---------- */
  function info(pg, L) {
    const meta = $(pg, ".mk3-meta");
    if (meta && !meta._m2) {
      meta._m2 = 1; meta.classList.add("mk2-meta");
      const st = $(meta, ".mk-stars"); if (st) { st.replaceWith(el(`<span class="mk2-star" aria-hidden="true">${icon("star")}</span>`)); }
      const b = $(meta, ":scope > b"); if (b && !b.hasAttribute("aria-label")) b.setAttribute("aria-label", `التقييم ${txt(b)} من ٥`);
      // the seller's sales + the category live in the seller card and the specs; the line keeps rating · reviews · condition
      $$(meta, ":scope > span:not(.mk2-star):not(.sep), :scope > a").forEach((n) => { if (n.tagName === "A" || /عملية بيع|^\(.*\)$/.test(txt(n))) n.remove(); });
      $$(meta, ":scope > .sep").forEach((s) => s.remove());
      const cond = $$(pg, ".mk3-info li b").map(txt).find((t) => /^الحالة:/.test(t));
      const rl = $(meta, ".mk0-rlink");
      if (cond) { if (rl || b) meta.append(el(`<span class="sep" aria-hidden="true"></span>`)); meta.append(el(`<span class="mk2-cond">${h(cond.replace(/^الحالة:\s*/, ""))}</span>`)); }
    }
    const rl = $(pg, ".mk3-meta .mk0-rlink"); if (rl) { const n = Number(L.seller?.rating?.count) || num(txt(rl)); if (n > 0) setT(rl, plural(n, REVIEWS)); }
    const off = $(pg, ".mk3-price .mkk-off"); if (off) { const p = num(txt(off).replace(/^[^0-9٠-٩]+/, "")); if (p > 0) setT(off, `وفّر ${arN(p)}٪`); }
  }

  /* ---------- options: swatches for colours, chips for sizes; first option in stock picked ---------- */
  function options(pg) {
    const box = $(pg, "#mk5-var"); if (!box) return;
    if (!box._m2) {
      box._m2 = 1;
      const lg = $(box, "legend"), chips = $$(box, ".mk5-vc");
      const colour = /^اللون/.test(txt(lg)) && chips.length && chips.every((c) => swatch(txt($(c, "span"))));
      box.classList.add(colour ? "mk2-col" : "mk2-chips");
      if (colour) chips.forEach((c) => { const s = el(`<i class="mk2-sw" aria-hidden="true"></i>`); s.style.setProperty("--sw", swatch(txt($(c, "span")))); c.prepend(s); });
      chips.forEach((c) => { const o = $(c, "small.out"); if (o) { o.classList.add("mk-sr"); o.textContent = "، نفد"; } });
      const first = chips.find((c) => c.getAttribute("aria-disabled") !== "true");
      if (first && !chips.some((c) => c.getAttribute("aria-checked") === "true")) first.click();
    }
    // sizes typed as «52» read as «٥٢» like every other number on the page (the option's value is untouched)
    for (const n of [$(box, "#mk5-vl"), $(box, "#mk5-vn"), ...$$(box, ".mk5-vc > span")]) if (n && /[0-9]/.test(n.textContent)) n.textContent = n.textContent.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  }

  /* ---------- assurance: one box of rows ---------- */
  function assure(pg, dig) {
    const ul = $(pg, ".mkk-assure"); if (!ul || ul._m2 || dig) return;
    const lis = $$(ul, ":scope > li"); if (lis.length < 3) return;
    ul._m2 = 1; ul.classList.add("mk2-as");
    const row = (li, b, s, ic) => { const i = $(li, "svg")?.outerHTML || icon(ic); li.innerHTML = `<span class="ic" aria-hidden="true">${i}</span><span class="tx"><b>${h(b)}</b><span>${h(s)}</span></span>`; };
    const d = txt($(lis[0], "b")), where = txt($(lis[0], "span"));
    if (/^شحن$/.test(d) && where) row(lis[0], `الشحن من ${where}`, "يتفق معك البائع على الشحن بعد الطلب", "truck"); else row(lis[0], d, where, "truck");
    row(lis[1], "دفع آمن بالضمان", "المبلغ محجوز حتى تؤكد الاستلام", "shield");
    row(lis[2], "النزاع والاسترجاع", "حسب سياسة المتجر", "undo");
    const pol = () => $(pg, ".mk6-pol");
    const b = el(`<button type="button" class="mk2-asb" aria-label="النزاع والاسترجاع: اعرض سياسات المتجر">${lis[2].innerHTML}<span class="ch" aria-hidden="true">${icon("chevL")}</span></button>`);
    lis[2].replaceChildren(b);
    b.addEventListener("click", () => { const p = pol() || $(pg, "#mk0-pt-p-s"); if (!p) return; jump(pg, p); $(p, "details")?.setAttribute("open", ""); });
  }

  /* ---------- details: sticky section nav over stacked sections, scroll-spy ---------- */
  const TOP = () => (document.body.classList.contains("bars-off") && innerWidth < 760 ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-h")) || 50);
  function jump(pg, node) {
    // on phones the app bar slides away while scrolling down (body.bars-off) and back while scrolling up: aim for where it will be
    const tabs = $(pg, ".mk2-nav"), abs = node.getBoundingClientRect().top + scrollY, down = abs > scrollY + 1;
    const bar = innerWidth < 760 ? (down ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-h")) || 50) : TOP();
    scrollTo({ top: Math.max(0, abs - bar - (tabs ? tabs.offsetHeight : 0)), behavior: reduce() ? "auto" : "smooth" });
  }
  function nav(pg) {
    const w = $(pg, ".mk0-tabw"), tl = w && $(w, "[role=tablist]"); if (!tl) return;
    tl.classList.add("mk2-nav"); tl.setAttribute("role", "navigation"); tl.setAttribute("aria-label", "أقسام المنتج");
    const H = { d: "الوصف", s: "المواصفات", r: "التقييمات", q: "الأسئلة" };
    const btns = $$(tl, "button[aria-controls]");
    btns.forEach((b, i) => { b.removeAttribute("role"); b.removeAttribute("aria-selected"); b.tabIndex = 0; b.setAttribute("aria-current", String(!i)); b.append(el(`<em class="mk2-n" aria-hidden="true"></em>`)); });
    const panels = btns.map((b) => document.getElementById(b.getAttribute("aria-controls"))).filter(Boolean);
    panels.forEach((p) => {
      const k = p.id.slice(-1); p.hidden = false; p.removeAttribute("role"); p.removeAttribute("tabindex"); p.removeAttribute("aria-labelledby"); p.classList.add("mk2-sec");
      if (k !== "d" && !$(p, ":scope > .mk2-ph")) p.prepend(el(`<h3 class="mk2-ph" id="mk2-ph-${k}">${H[k]}<small data-m2n="${k}"></small></h3>`));
      if (k !== "d") p.setAttribute("aria-labelledby", `mk2-ph-${k}`); else p.setAttribute("aria-label", H.d);
    });
    $(pg, ".mk0-spv")?.setAttribute("hidden", ""); // the full specs are now on the page, right under the description
    const cur = (k) => btns.forEach((b) => { const on = b.getAttribute("aria-controls").endsWith("-" + k); b.setAttribute("aria-current", String(on)); if (on && tl.scrollWidth > tl.clientWidth) tl.scrollTo({ left: b.offsetLeft - (tl.clientWidth - b.offsetWidth) / 2, behavior: "auto" }); });
    const go = (k) => { const p = panels.find((x) => x.id.endsWith("-" + k)); if (p && !p.hidden) { jump(pg, p); cur(k); lock = Date.now(); } };
    let lock = 0;
    // M0's own tab handlers would hide the other panels: the nav handles the click first (capture) and the event stops here
    tl.addEventListener("click", (e) => { const b = e.target.closest("button[aria-controls]"); if (!b) return; e.stopPropagation(); go(b.getAttribute("aria-controls").slice(-1)); }, true);
    tl.addEventListener("keydown", (e) => e.stopPropagation(), true);
    w.pick = go; // «N تقييمات» and the other M0 shortcuts call T.pick(k)
    // a long description folds to seven lines with «اقرأ المزيد»
    const desc = $(pg, "#mk0-pt-p-d .mk-desc");
    if (desc) requestAnimationFrame(() => { const lh = parseFloat(getComputedStyle(desc).lineHeight) || 26; if (desc.scrollHeight > lh * 7.5) { desc.classList.add("mk2-fold"); const m = el(`<button type="button" class="mk2-rm" aria-expanded="false">اقرأ المزيد</button>`); desc.after(m); m.addEventListener("click", () => { const on = desc.classList.toggle("mk2-fold"); m.setAttribute("aria-expanded", String(!on)); m.textContent = on ? "اقرأ المزيد" : "اعرض أقل"; }); } });
    if ("IntersectionObserver" in window) {
      const vis = new Map();
      const io = new IntersectionObserver((es) => { es.forEach((e) => vis.set(e.target, e.isIntersecting)); if (Date.now() - lock < 900) return; const p = panels.find((x) => vis.get(x)); if (p) cur(p.id.slice(-1)); }, { rootMargin: `-${TOP() + 60}px 0px -55% 0px` });
      panels.forEach((p) => io.observe(p));
    }
  }
  function counts(pg) {
    // M0 keeps writing «(N)» into the tab's <small> (kept for screen readers); the nav shows the bare number beside the label
    $$(pg, ".mk2-nav button[aria-controls]").forEach((b) => { const k = b.getAttribute("aria-controls").slice(-1), n = num(txt($(b, "small")).replace(/[()]/g, "")), v = n > 0 ? cnt(n) : ""; setT($(b, ".mk2-n"), v); setT($(pg, `[data-m2n="${k}"]`), v); });
  }

  /* ---------- «المزيد»: the quieter actions in one sheet ---------- */
  function more(pg, L) {
    const b = $(pg, "#mk2-more"); if (!b) return;
    b.addEventListener("click", () => {
      if (typeof sheet !== "function") return;
      const of = $(pg, "#mp-offer"), w = $(pg, "#mk5-watch"), rep = $(pg, ".mk3-rep"), q = $(pg, "#mp-qt"), ai = document.getElementById("pl-fab");
      const items = [
        of && ["of", "tag", txt(of) || "قدّم عرضاً بسعرك"],
        w && ["w", w.getAttribute("aria-pressed") === "true" ? "bellF" : "bell", txt($(w, "span")) || txt(w)],
        q && ["q", "comment", "اسأل البائع"],
        ai && ["ai", "sparkle", "اسأل مساعد الشراء"],
        ["cp", "copy", "انسخ رابط المنتج"],
        rep && ["rep", "flag", "أبلغ عن المنتج"]
      ].filter(Boolean);
      const s = sheet(`<div class="mk-sheet mkk-sheet mk2-more" role="dialog" aria-modal="true" aria-labelledby="mk2-mt"><span class="mkk-grab" aria-hidden="true"></span><div class="mkk-shh"><h3 id="mk2-mt" tabindex="-1">المزيد</h3><button type="button" class="mkk-ibtn" id="mk2-mx" aria-label="إغلاق">${icon("x")}</button></div>
        <ul class="mk2-ml">${items.map(([k, ic, t]) => `${k === "rep" ? '<li class="sp" aria-hidden="true"></li>' : ""}<li><button type="button" data-k="${k}" class="${k === "rep" ? "dg" : ""}">${icon(ic)}<span>${h(t)}</span></button></li>`).join("")}</ul></div>`);
      $(s, "#mk2-mt").focus();
      $(s, "#mk2-mx").addEventListener("click", () => closeSheet());
      $(s, ".mk2-ml").addEventListener("click", (e) => {
        const x = e.target.closest("[data-k]"); if (!x) return; const k = x.dataset.k; closeSheet();
        setTimeout(() => {
          if (k === "of") of.click(); else if (k === "w") w.click(); else if (k === "rep") rep.click(); else if (k === "ai") ai.click();
          else if (k === "q") { const p = $(pg, "#mk0-pt-p-q"); if (p) jump(pg, p); setTimeout(() => q.focus({ preventScroll: true }), reduce() ? 0 : 400); }
          else if (k === "cp") { const u = location.href; const ok = () => (typeof toast === "function" ? toast("نسخنا رابط المنتج") : 0); navigator.clipboard?.writeText(u).then(ok, () => window.MPMarketV4?.share?.(L)); }
        }, 0);
      });
    });
  }

  /* ---------- seller card: one mark, three facts, two actions ---------- */
  function seller(pg, L) {
    const card = $(pg, ".mk0-sel .mk3-seller"); if (!card) return;
    const g = $(card, ".grow"); if (!g) return;
    if (!card._m2) {
      card._m2 = 1; card.classList.add("mk2-sc");
      const r = L.seller?.rating || {};
      const sales = Math.max(0, Number(L.seller?.sales) || 0);
      const f = el(`<dl class="mk2-facts"><div><dt>التقييم</dt><dd>${r.count ? h(arN(Math.round(r.avg * 10) / 10)) : "—"}</dd></div><div><dt>التقييمات</dt><dd>${cnt(Number(r.count) || 0)}</dd></div><div><dt>${document.documentElement.dir === "ltr" ? "Completed orders" : "طلبات مكتملة"}</dt><dd>${cnt(sales)}</dd></div></dl>`);
      card.append(f, el(`<div class="mk2-sa"></div>`));
    }
    const sa = $(card, ".mk2-sa"), go = $(card, ":scope > a.btn, .mk2-sa a.btn"), fw = $(pg, "#mp-follow");
    if (go && go.parentElement !== sa) sa.append(go); if (fw && fw.parentElement !== sa) sa.append(fw);
    const tag = $(g, ":scope > .u-t-sm:not(.muted)"); if (tag) tag.classList.add("mk2-tag");
  }

  /* ---------- bar: ONE primary «اشترِ الآن» + the cart as an icon ---------- */
  function bar(pg) {
    const b = pg.nextElementSibling?.classList.contains("mk0-barw") ? $(pg.nextElementSibling, "#mk-bar") : document.getElementById("mk-bar"); if (!b) return;
    b.classList.add("mk2-bar");
    const c = $(b, "#mk5-addc, #mk5-barc"); if (c && !c._m2) { c._m2 = 1; c.classList.add("mk2-cart"); if (!c.getAttribute("aria-label")) c.setAttribute("aria-label", "أضف للسلة"); const t = [...c.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (t) t.replaceWith(el(`<span class="mk-sr">${h(t.textContent.trim())}</span>`)); }
    const buy = $(b, "#mk0-buy") || $(b, "#mk-buy:not(.mk-sr)") || $(b, "#mk-buy2"); if (buy) buy.classList.add("mk2-buy");
    if (c && buy && c.nextElementSibling !== buy && !c.contains(buy)) buy.before(c);
    const off = $(pg, ".mk3-price .mkk-off"), sp = $(b, ".pp > span"); if (off && sp) { setT(sp, txt(off)); sp.classList.add("mk2-save"); }
  }

  window.MPMarketM2 = { item, plural, version: "2.205.0" };
})();
