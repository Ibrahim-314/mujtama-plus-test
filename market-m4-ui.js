/* مجتمع بلس — v2.207 «السوق M4 · الطلبات والتتبع» (sub-chunk "mk4" of "market", with its own stylesheet market-m4.css).
 * Never redraws data and never calls an order, escrow, shipping or dispute API: it re-lays out what the orders list and the order
 * page (already on the M0 kit) draw, and a MutationObserver repeats the (idempotent) pass after every redraw. The M4 mockup:
 *   list      back arrow · «طلباتي» · «المزيد» (العروض · المفضلة · متجري · مساعد الشراء · مستشار المتجر · admin demo tools); no
 *             section tab strip, no quick-link tiles, no promo cards; segmented مشترياتي / مبيعاتي / إعلاناتي; orders as cards split
 *             into «جارية» and «سابقة»: photo · title · who · short date · short status chip with its icon · price (Arabic digits)
 *   order     ONE date format: «١٢ ديسمبر ٢٠٢٦» on the page, «١٢ ديسمبر» in the stepper, time only inside the detailed log;
 *             amounts in Arabic digits */
(function MarketM4() {
  const U = window.MPMarket?._u; if (!U) return;
  const { h, icon, OST } = U;
  const $ = (r, q) => r.querySelector(q), $$ = (r, q) => [...r.querySelectorAll(q)];
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const txt = (n) => (n?.textContent || "").replace(/\s+/g, " ").trim();
  const setT = (n, v) => { if (n && n.textContent !== v) n.textContent = v; };
  const AR = (s) => String(s).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]).replace(/([٠-٩])\.(?=[٠-٩])/g, "$1٫");
  const arPi = (root) => $$(root, "bdi.mk-n").forEach((b) => { if (b._m4) return; const t = txt(b); if (!/[0-9]/.test(t)) return; b._m4 = 1; b.removeAttribute("dir"); b.textContent = AR(t.replace(/\s*π$/, "")) + "π"; });
  const YEAR = AR(new Date().getFullYear());
  /* «١٣ ديسمبر ٢٠٢٦، ٧:٤٥ ص» → «١٣ ديسمبر» this year, «١٣ ديسمبر ٢٠٢٥» before; full=true keeps the year */
  const short = (s, full) => { const d = String(s).split("،")[0].trim(); return full ? d : d.replace(new RegExp(`\\s*${YEAR}$`), ""); };
  const LABEL = Object.fromEntries(Object.entries(OST || {}).map(([k, [t]]) => [t, k]));
  const SHORT = { pending_payment: ["بانتظار الدفع", "wallet", "wait"], paid_held: ["بانتظار الشحن", "box", "held"], shipped: ["في الطريق", "truck", "ship"], delivered: ["وصل", "check", "ship"], completed: ["مكتمل", "check", "done"], cancelled: ["ملغى", "x", "mute"], refunded: ["مُسترد", "undo", "mute"], disputed: ["نزاع مفتوح", "alert", "bad"] };
  const PAST = new Set(["completed", "cancelled", "refunded"]);

  let mo = null;
  const LIST = /^#\/market\/orders\/?(?:\?|$)/, ORDER = /^#\/market\/orders\/[^/?#]+/;
  const route = () => { const s = location.hash, on = LIST.test(s) || ORDER.test(s); document.body.classList.toggle("m4-on", on); if (on) watch(); else { mo?.disconnect(); mo = null; } };
  function watch() {
    const v = document.getElementById("view"); if (!v || mo) return;
    let q = 0; mo = new MutationObserver(() => { if (q) return; q = 1; requestAnimationFrame(() => { q = 0; pass(v); }); });
    mo.observe(v, { childList: true, subtree: true }); pass(v);
  }
  addEventListener("hashchange", route);
  function pass(v) {
    if (LIST.test(location.hash)) { const pg = $(v, ".mk-page:has(#mk-panel)"); if (pg) list(pg); }
    else { const pg = $(v, ".m0-od"); if (pg) order(pg); }
  }

  /* ---------- #/market/orders ---------- */
  function list(pg) {
    if (!pg._m4) {
      pg._m4 = 1; pg.classList.add("m4", "m4l");
      const h2 = $(pg, "#mk-h");
      if (h2) {
        $(h2, "svg")?.remove(); h2.textContent = "طلباتي";
        const top = el(`<header class="m4-top"><a class="m3-ib m4-ib" href="#/market" aria-label="رجوع إلى السوق">${icon("arrowR")}</a></header>`);
        h2.before(top); top.append(h2);
        const b = el(`<button type="button" class="m3-ib m4-ib" id="m4-more" aria-haspopup="dialog" aria-label="المزيد">${icon("more")}</button>`); top.append(b); b.addEventListener("click", () => more(pg));
      }
    }
    const panel = $(pg, "#mk-panel"); if (!panel) return;
    arPi(panel);
    const ul = $(panel, ":scope > ul.mk-list"); if (!ul || ul._m4) return;
    ul._m4 = 1; ul.classList.add("m4-list");
    const rows = $$(ul, ":scope > li.mk-row[data-mk-o]");
    rows.forEach((li) => {
      li.classList.add("m4-oc");
      const chip = $(li, ".mk4-st .mk-chip"), st = LABEL[txt(chip)] || "", sh = SHORT[st];
      if (chip && sh) { chip.className = `mk-chip m4-chip c-${sh[2]}`; chip.innerHTML = `${icon(sh[1])}${h(sh[0])}`; chip.setAttribute("title", txt(chip)); }
      li.dataset.m4s = st;
      const meta = $(li, ".mk4-meta"), date = $(li, ".mk4-st .u-t-xs"), price = meta && $(meta, "bdi.mk-n"), who = meta && $(meta, "bdi:not(.mk-n)");
      if (meta) { const role = /المشتري/.test(txt(meta)) ? "المشتري" : "البائع"; meta.innerHTML = `${who ? `${role} <bdi dir="ltr">${h(txt(who))}</bdi>` : ""}${date ? `${who ? " · " : ""}<time>${h(short(txt(date)))}</time>` : ""}`; }
      if (date) date.remove();
      if (price) { price.classList.add("m4-p"); $(li, ".mk4-st")?.append(price); }
      if (!$(li, ":scope > .m4-ch")) li.append(el(`<span class="m4-ch" aria-hidden="true">${icon("chevL")}</span>`));
    });
    // «جارية» first, then «سابقة» (headings only when both exist)
    const act = rows.filter((r) => !PAST.has(r.dataset.m4s)), past = rows.filter((r) => PAST.has(r.dataset.m4s));
    if (act.length && past.length) { ul.append(el(`<li class="m4-sh" role="presentation"><h3>جارية</h3></li>`)); act.forEach((r) => ul.append(r)); ul.append(el(`<li class="m4-sh" role="presentation"><h3>سابقة</h3></li>`)); past.forEach((r) => ul.append(r)); }
  }
  function more(pg) {
    if (typeof sheet !== "function") return;
    const links = [["#/market/sell?tab=orders&sub=offers", "tag", "العروض"], ["#/market/saved", "heart", "المفضلة"], ["#/market/sell?tab=store", "store", "متجري"], ["#/market/assist", "sparkle", "مساعد الشراء"], ["#/market/sell?tab=growth", "chart", "مستشار المتجر"]];
    const demo = $$(pg, "[data-mk-demo]");
    const s = sheet(`<div class="mk-sheet mkk-sheet m3-msh" role="dialog" aria-modal="true" aria-labelledby="m4-mt"><span class="mkk-grab" aria-hidden="true"></span><div class="mkk-shh"><h3 id="m4-mt" tabindex="-1">المزيد</h3><button type="button" class="mkk-ibtn" id="m4-mx" aria-label="إغلاق">${icon("x")}</button></div>
      <ul class="m3-ml">${links.map(([u, ic, t]) => `<li><a href="${h(u)}">${icon(ic)}<span>${t}</span></a></li>`).join("")}${demo.length ? `<li class="sp" aria-hidden="true"></li>${demo.map((b) => `<li><button type="button" data-d="${h(b.dataset.mkDemo)}"${b.dataset.mkDemo === "clear" ? ' class="dg"' : ""}>${icon(b.dataset.mkDemo === "clear" ? "trash" : "flask")}<span>${h(txt(b))}</span></button></li>`).join("")}` : ""}</ul></div>`);
    $(s, "#m4-mt").focus();
    $(s, "#m4-mx").addEventListener("click", () => closeSheet());
    $$(s, ".m3-ml a").forEach((a) => a.addEventListener("click", () => closeSheet()));
    $$(s, "[data-d]").forEach((b) => b.addEventListener("click", () => { closeSheet(); setTimeout(() => $(pg, `[data-mk-demo="${b.dataset.d}"]`)?.click(), 0); }));
  }

  /* ---------- #/market/orders/:id (M0 layout): one date format, Arabic amounts ---------- */
  function order(pg) {
    pg.classList.add("m4", "m4o");
    arPi(pg);
    const t = $(pg, ".mk0-meta time"); if (t && !t._m4) { t._m4 = 1; setT(t, short(txt(t), true)); }
    // the stepper's dates are «١٢ ديسمبر» (no year, no time) everywhere
    $$(pg, ".mk-steps small, .mk-steps time").forEach((n) => { if (n._m4 || !/،|[٠-٩]{4}/.test(n.textContent)) return; n._m4 = 1; setT(n, short(txt(n))); });
  }

  route();
  window.MPMarketM4 = { version: "2.207.0" };
})();
