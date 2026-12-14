/* مجتمع بلس — v2.208 «السوق M5-1 · هوية المتجر وتجربة العميل» (sub-chunk "mk51" of "market", with its own stylesheet market-m5.css).
 * Never redraws data and never calls an order, payment, escrow or Pi API: like M2–M4 it re-lays out what the storefront already
 * draws, and a MutationObserver repeats the (idempotent) pass after every redraw.
 *   identity   the store's own colour (named or «#rrggbb», see MPAcc in market-plus-ui.js) on the parts the store owns only: cover,
 *              logo, follow, store links, the tab marker and category chips. Buy / cart / pay / escrow / nav / status keep Mujtama+.
 *   templates  classic (header card over the cover), gallery (rounded cover, big round centred logo, 4:5 photos), boutique (text
 *              cover in a serif, quiet dark logo, square buttons): the three stay, each with its own layout (market-m5.css).
 *   states     unavailable store (no such handle), no products yet (visitor / owner), vacation card; the escrow assurance card
 *              heads the policies tab. The trust strip carries no sales count (back in M5-6 on qualifying orders only). */
(function MarketM5() {
  const U = window.MPMarket?._u;
  if (!U) return;
  const { icon } = U;
  const $ = (r, q) => r.querySelector(q);
  const el = html => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  const STORE = /^#\/market\/seller\/[^/?#]+/;
  let mo = null;
  const route = () => {
    const on = STORE.test(location.hash);
    document.body.classList.toggle("m5-on", on);
    if (on) {
      watch();
      const v = document.getElementById("view");
      if (v) pass(v);
    } else {
      mo?.disconnect();
      mo = null;
    }
  };
  function watch() {
    const v = document.getElementById("view");
    if (!v || mo) return;
    let q = 0;
    mo = new MutationObserver(() => {
      if (q) return;
      q = 1;
      requestAnimationFrame(() => {
        q = 0;
        pass(v);
      });
    });
    mo.observe(v, { childList: true, subtree: true });
  }
  function pass(v) {
    const pg = $(v, ".mk-page");
    if (!pg) return;
    if (!pg.classList.contains("st-f")) {
      // GET /front/:handle failed: 404 → the unavailable state (other errors keep errBox + retry)
      const e = $(pg, ":scope > .empty.mk-empty");
      if (e && !e._m5 && pg.getAttribute("aria-busy") !== "true") {
        e._m5 = 1;
        pg.classList.add("m5-st", "m5-na");
        e.replaceWith(
          el(
            `<div class="m5-state" role="status"><span class="m5-si" aria-hidden="true">${icon("x")}</span><h3>المتجر غير متاح</h3><p>ربما أوقفه صاحبه مؤقتاً، أو الرابط غير صحيح.</p><a class="mkk-btn pri" href="#/market">العودة إلى السوق</a></div>`
          )
        );
      }
      return;
    }
    pg.classList.add("m5-st");
    // escrow assurance first in «السياسات» (Mujtama+ tokens, never the store colour) — the tab is then always there
    const pol = $(pg, "#mk0-st-p-pol");
    if (pol && !$(pol, ".m5-esc")) {
      pol.prepend(
        el(
          `<div class="m5-esc" role="note"><span class="m5-ei" aria-hidden="true">${icon("shield")}</span><div><b>دفع آمن بالضمان</b><p>المبلغ محجوز حتى تؤكد الاستلام، ثم يصل للبائع.</p></div></div>`
        )
      );
      const t = $(pg, "#mk0-st-t-pol");
      if (t) t.hidden = false;
    }
    // no products yet
    const emp = $(pg, ".st-s-products > .mk-empty");
    if (emp && !emp._m5) {
      emp._m5 = 1;
      const own = $(emp, "a[href]");
      emp.classList.add("m5-state");
      emp.innerHTML = `<span class="m5-si" aria-hidden="true">${icon("bag")}</span><h3>لا توجد منتجات بعد</h3><p>${own ? "أضف أول منتج ليظهر هنا لزوار متجرك." : "تابع المتجر ليصلك إشعار عند إضافة أول منتج."}</p>`;
      if (own) {
        own.className = "mkk-btn pri";
        own.textContent = "أضف أول منتج";
        emp.append(own);
      }
    }
  }
  window.addEventListener("hashchange", route);
  route();
  window.MPMarketM5 = { pass, version: "2.208.0" };
})();
