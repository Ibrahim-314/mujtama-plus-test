/* مجتمع بلس — v2.206 «السوق M3 · السلة والدفع» (sub-chunk "mk3" of "market", with its own stylesheet market-m3.css).
 * Like M0/M2 it never redraws data and never calls cart, coupon, address, payment or order APIs: the cart (market-v5-ui.js) redraws
 * its page on every change, and a MutationObserver re-applies this (idempotent) pass to whatever it drew. The approved M3 mockup:
 *   header    back arrow · «السلة» + «٣ قطع من متجرين» · «المزيد» (أفرغ السلة · عناويني) — no section tab strip
 *   groups    store header (name · count · chevron), lines (photo · title · option · price · stepper · remove), one footer row:
 *             «عندك كود خصم؟» + the store total
 *   address   «التوصيل إلى» with the saved addresses as radio rows and «عنوان جديد»
 *   summary   Arabic digits (٤٧٫١٢٥π) and the escrow note; the page's own pay / clear buttons hide
 *   bar       the total + ONE primary «إتمام الشراء» (it presses the page's own pay button, so the checkout sheet runs as before)
 *   checkout  the same sheet, calmer: numbered rows with status chips, a thin progress bar, a solid «ابدأ الدفع»
 *   empty     icon · «سلتك فاضية» · one «تصفّح السوق» */
(function MarketM3() {
  const U = window.MPMarket?._u; if (!U) return;
  const { h, icon, cnt } = U;
  const $ = (r, q) => r.querySelector(q), $$ = (r, q) => [...r.querySelectorAll(q)];
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const txt = (n) => (n?.textContent || "").replace(/\s+/g, " ").trim();
  const setT = (n, v) => { if (n && n.textContent !== v) n.textContent = v; };
  const AR = (s) => String(s).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]).replace(/(\d|[٠-٩])\.(?=[0-9٠-٩])/g, "$1٫");
  /* «47.125 π» (pi(): an LTR number) → «٤٧٫١٢٥π», like the prices on the cards */
  const arPi = (root) => $$(root, "bdi.mk-n").forEach((b) => { if (b._m3) return; const t = txt(b); if (!/[0-9]/.test(t)) return; b._m3 = 1; b.removeAttribute("dir"); b.textContent = AR(t.replace(/\s*π$/, "")) + "π"; });
  const items = (n) => (n === 1 ? "منتج واحد" : n === 2 ? "منتجان" : n >= 3 && n <= 10 ? `${cnt(n)} منتجات` : `${cnt(n)} منتجاً`);

  let mo = null;
  const route = () => { const on = /^#\/market\/cart(?:$|[/?])/.test(location.hash); document.body.classList.toggle("m3-cart", on); if (on) watch(); else { mo?.disconnect(); mo = null; } };
  function watch() {
    const v = document.getElementById("view"); if (!v || mo) return;
    let q = 0; mo = new MutationObserver(() => { if (q) return; q = 1; requestAnimationFrame(() => { q = 0; pass(v); }); });
    mo.observe(v, { childList: true, subtree: true }); pass(v);
  }
  addEventListener("hashchange", route);

  function pass(v) {
    const pg = $(v, ".mk5-cart"); if (!pg) return;
    pg.classList.add("m3", "m3c");
    head(pg); groups(pg); addr(pg); summary(pg); bar(v, pg); empty(pg);
  }

  /* ---------- header ---------- */
  function head(pg) {
    const top = $(pg, ".mk3-top"); if (!top || top._m3) return; top._m3 = 1; top.classList.add("m3-top");
    const h2 = $(top, "#mk-h"); $(h2, "svg")?.remove();
    top.prepend(el(`<a class="m3-ib" href="#/market" aria-label="رجوع إلى السوق">${icon("arrowR")}</a>`));
    // «٣ قطع من ٢ متاجر» → «٣ قطع من متجرين» (counted nouns)
    const why = $(pg, ".mk5-why"), ng = $$(pg, ".mk5-cg").length, pcs = (txt(why).match(/^\S+\s+\S+/) || [""])[0];
    const st = ng === 1 ? "متجر واحد" : ng === 2 ? "متجرين" : ng <= 10 ? `${cnt(ng)} متاجر` : `${cnt(ng)} متجراً`;
    if (why && h2 && !$(h2, "small")) { h2.append(el(`<small>${h(pcs && ng ? `${pcs} من ${st}` : txt(why))}</small>`)); why.hidden = true; }
    if ($(pg, "#mk5-clr")) { const b = el(`<button type="button" class="m3-ib" id="m3-more" aria-haspopup="dialog" aria-label="المزيد">${icon("more")}</button>`); top.append(b); b.addEventListener("click", () => more(pg)); }
  }
  function more(pg) {
    if (typeof sheet !== "function") return;
    const s = sheet(`<div class="mk-sheet mkk-sheet m3-msh" role="dialog" aria-modal="true" aria-labelledby="m3-mt"><span class="mkk-grab" aria-hidden="true"></span><div class="mkk-shh"><h3 id="m3-mt" tabindex="-1">المزيد</h3><button type="button" class="mkk-ibtn" id="m3-mx" aria-label="إغلاق">${icon("x")}</button></div>
      <ul class="m3-ml"><li><a href="#/market/addresses">${icon("mapPin")}<span>عناويني</span></a></li><li class="sp" aria-hidden="true"></li><li><button type="button" class="dg" data-k="clr">${icon("trash")}<span>أفرغ السلة</span></button></li></ul></div>`);
    $(s, "#m3-mt").focus();
    $(s, "#m3-mx").addEventListener("click", () => closeSheet());
    $(s, "a").addEventListener("click", () => closeSheet());
    $(s, "[data-k=clr]").addEventListener("click", () => { closeSheet(); setTimeout(() => $(pg, "#mk5-clr")?.click(), 0); });
  }

  /* ---------- store groups ---------- */
  function groups(pg) {
    $$(pg, ".mk5-cg").forEach((g) => {
      if (g._m3) return; g._m3 = 1;
      const hd = $(g, ":scope > header"), n = $$(g, ".mk5-ci").length, c = hd && $(hd, ".muted");
      if (c) setT(c, items(n));
      const nm = hd && $(hd, "a.nm"); if (nm && !$(hd, ".m3-chev")) hd.append(el(`<span class="m3-chev" aria-hidden="true">${icon("chevL")}</span>`));
      $$(g, ".mk5-ci .vr").forEach((x) => setT(x, AR(txt(x))));
      const sm = $(g, ".mk5-cgf details summary"); if (sm) { const t = [...sm.childNodes].find((x) => x.nodeType === 3 && x.textContent.trim()); if (t) t.textContent = "عندك كود خصم؟"; }
      const tot = $(g, ".mk5-cgt > span"); if (tot) setT(tot, "مجموع المتجر");
      arPi(g);
    });
  }

  /* ---------- address ---------- */
  function addr(pg) {
    const ap = $(pg, "#mk5-cap"); if (!ap) return;
    const lg = $(ap, ".mk5-ap legend"); if (lg && !lg._m3) { lg._m3 = 1; const t = [...lg.childNodes].find((x) => x.nodeType === 3 && x.textContent.trim()); if (t && /عنوان الشحن/.test(t.textContent)) t.textContent = "التوصيل إلى"; }
    $$(ap, ".mk5-apc").forEach((b) => { if (!$(b, ".m3-rd")) b.prepend(el(`<span class="m3-rd" aria-hidden="true"></span>`)); });
  }

  /* ---------- summary ---------- */
  function summary(pg) {
    const s = $(pg, ".mk5-csum"); if (!s) return;
    arPi(s);
    $$(s, "dt").forEach((d) => { if (/[0-9]/.test(d.textContent)) d.textContent = AR(d.textContent); });
  }

  /* ---------- the bar: total + ONE primary ---------- */
  function bar(v, pg) {
    const pay = $(pg, "#mk5-pay"), tot = $(pg, ".mk5-csum .tot dd");
    let b = $(v, ":scope > .m3-bar");
    if (!pay) { b?.remove(); return; }
    if (!b) {
      b = el(`<div class="m3-bar" role="region" aria-label="إتمام الشراء"><div class="tt"><span>الإجمالي</span><b></b></div><button type="button" class="m3-go" id="m3-go">إتمام الشراء</button></div>`);
      v.append(b); $(b, "#m3-go").addEventListener("click", () => $(v, ".mk5-cart #mk5-pay")?.click());
    }
    setT($(b, "b"), txt(tot));
    const go = $(b, "#m3-go"); go.disabled = pay.disabled;
  }

  function empty(pg) { const e = $(pg, ".mk5-empty"); if (e) e.classList.add("m3-empty"); }

  /* ---------- the checkout sheet ---------- */
  const co = () => { const s = document.querySelector("#sheet .mk5-co"); if (!s) return; s.classList.add("m3-co"); arPi(s); $(s, "#mk5-cot svg")?.remove(); $$(s, ".mk5-col small").forEach((x) => { if (/[0-9]/.test(x.textContent)) x.textContent = AR(x.textContent); }); };
  const sh = document.getElementById("sheet"); if (sh) new MutationObserver(co).observe(sh, { childList: true, subtree: true });

  route();
  window.MPMarketM3 = { version: "2.206.0" };
})();
