/* مجتمع بلس — v2.203 «السوق M0: نظام تصميم موحد» (sub-chunk "mk0" of "market"; styles: market-kit.css, sub-chunk "mk5").
 * Lays the product, order and store screens out on the mk-kit (see DESIGN.md «mk-kit»). It never redraws data and never calls
 * payment, escrow or order APIs: it moves the nodes the market layers already drew (their listeners and ids stay) into kit
 * sections, and a MutationObserver slots nodes that a later layer adds (reviews, Q&A, tracking, returns…) into their place.
 *   product  #/market/item/:id    one buy block (price once) · gallery dots/counter/zoom · tabs · merged ratings · sticky bar
 *   order    #/market/orders/:id  status card + horizontal stepper + collapsible history · shipment · payment · address ·
 *                                  sticky bar with ONE primary action + ⋯ sheet (chat in a sheet, dispute in red)
 *   store    #/market/seller/:h   140px cover · overlapping logo · 4 stats · متابعة/مشاركة/⋯ · tabs · chips + sort
 *   kit      MPMarketM0.kit       the unified parts as HTML: card · price · stars · badge · btn · steps · skel · ph (DESIGN.md «mk-kit»)
 * body.mk0-deep (product, cart, checkout, addresses, order) hides the app bottom nav and the floating buttons; body.mk0-on (also
 * the store) hides the floating assistant. */
(function MarketM0() {
  const U = window.MPMarket?._u; if (!U) return;
  const { h, icon, cnt, arN, piA, day, piOn } = U;
  const $ = (r, q) => r.querySelector(q), $$ = (r, q) => [...r.querySelectorAll(q)];
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const setT = (n, v) => { if (n && n.textContent !== v) n.textContent = v; }; // writes only on change: the slot observer must not feed itself
  const txt = (n) => (n?.textContent || "").replace(/\s+/g, " ").trim();
  const num = (s) => { const x = parseFloat(String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[٬,]/g, "")); return Number.isFinite(x) ? x : NaN; };

  /* ---------- route classes ---------- */
  const DEEP = /^#\/market\/(item\/|orders\/[^/?#]|cart(?:$|[/?])|checkout(?:$|[/?])|addresses(?:$|[/?]))/, ON = /^#\/market\/(item\/|orders\/[^/?#]|seller\/|cart(?:$|[/?])|checkout(?:$|[/?])|addresses(?:$|[/?]))/;
  const route = () => { const s = location.hash; document.body.classList.toggle("mk0-deep", DEEP.test(s)); document.body.classList.toggle("mk0-on", ON.test(s)); document.body.classList.toggle("mk1-home", /^#\/market\/?(?:\?|$)/.test(s)); };
  addEventListener("hashchange", route); route();

  /* ---------- slotting: rules [selector | fn(root) → node, target] re-run on every DOM change of the page ---------- */
  function slotter(pg, rules, after) {
    let n = 0, t0 = Date.now();
    const run = () => { if (!pg.isConnected) return mo.disconnect(); if (Date.now() - t0 > 1000) { t0 = Date.now(); n = 0; } if (++n > 60) return; /* runaway guard: at most 60 passes a second */ for (const [q, to] of rules) { const n = typeof q === "function" ? q(pg) : $(pg, q), t = typeof to === "function" ? to(pg) : $(pg, to); if (n && t && n !== t && !t.contains(n) && !n.contains(t)) t.append(n); } after?.(); };
    let q = 0; const mo = new MutationObserver(() => { if (!q) { q = 1; queueMicrotask(() => { q = 0; run(); }); } });
    mo.observe(pg, { childList: true, subtree: true }); run();
    return run;
  }

  /* ---------- tabs (role=tablist, arrow keys, panels kept in the DOM) ---------- */
  function tabs(id, label, list) {
    const box = el(`<div class="mk0-tabw"><div class="mkk-tabs" role="tablist" aria-label="${h(label)}">${list.map(([k, t], i) => `<button type="button" role="tab" id="${id}-t-${k}" aria-controls="${id}-p-${k}" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${t}<small data-n="${k}"></small></button>`).join("")}</div>
      ${list.map(([k], i) => `<div role="tabpanel" class="mk0-panel" id="${id}-p-${k}" aria-labelledby="${id}-t-${k}" tabindex="0"${i ? " hidden" : ""}></div>`).join("")}</div>`);
    const btns = $$(box, "[role=tab]");
    const pick = (b, focus) => { btns.forEach((x) => { const on = x === b; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; $(box, "#" + x.getAttribute("aria-controls")).hidden = !on; }); if (focus) b.focus(); };
    btns.forEach((b) => b.addEventListener("click", () => pick(b)));
    $(box, "[role=tablist]").addEventListener("keydown", (e) => { const vis = btns.filter((b) => !b.hidden), i = vis.indexOf(document.activeElement); if (i < 0) return; const rtl = getComputedStyle(box).direction === "rtl"; const k = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, Home: -99, End: 99 }[e.key]; if (k == null) return; e.preventDefault(); pick(vis[Math.max(0, Math.min(vis.length - 1, k === -99 ? 0 : k === 99 ? vis.length - 1 : (i + k + vis.length) % vis.length))], true); });
    box.pick = (k) => { const b = $(box, `#${id}-t-${k}`); if (b) pick(b); };
    box.count = (k, n) => setT($(box, `[data-n="${k}"]`), n ? ` (${cnt(n)})` : "");
    box.show = (k, on) => { const b = $(box, `#${id}-t-${k}`); if (!b || b.hidden === !on) return; b.hidden = !on; if (!on && b.getAttribute("aria-selected") === "true") pick(btns.find((x) => !x.hidden)); };
    return box;
  }

  /* ---------- a bottom sheet that borrows live nodes (their listeners stay) and gives them back on close ---------- */
  function borrow(title, nodes, home, opt = {}) {
    const s = sheet(`<div class="mk-sheet mkk-sheet ${opt.cls || ""}" role="dialog" aria-modal="true" aria-labelledby="mk0-sht"><span class="mkk-grab" aria-hidden="true"></span><div class="mkk-shh"><h3 id="mk0-sht" tabindex="-1">${h(title)}</h3><button type="button" class="mkk-ibtn" id="mk0-shx" aria-label="إغلاق">${icon("x")}</button></div><div class="mkk-shc${opt.menu ? " mkk-menu" : ""}"></div></div>`);
    const box = $(s, ".mkk-shc"); nodes.forEach((n) => box.append(n));
    const back = () => { const at = opt.before?.isConnected ? opt.before : null; nodes.forEach((n) => (at ? home.insertBefore(n, at) : home.append(n))); };
    s._onclose = back;
    $(s, "#mk0-shx").addEventListener("click", () => closeSheet());
    if (opt.menu) $(s, ".panel").addEventListener("click", (e) => { const b = e.target.closest("button,a"); if (!b || !box.contains(b)) return; back(); s._onclose = null; closeSheet(); }, true); // the item's own handler runs next (it may open its own sheet)
    $(s, "#mk0-sht").focus();
    return s;
  }
  /* .mk-page is a size container (market.css: container-type, for its @container rules), and a container is the containing block of
   * its position:fixed descendants — so a sticky bar inside it scrolled away with the page and sat on top of the app nav. The bar is
   * moved next to the page (still inside #view: later layers find it with view.querySelector, and it goes when the view is redrawn). */
  // .mk-page is a size container (container-type), which traps position:fixed children: the sticky bar moves next to the page,
  // in a display:contents wrapper that carries the page's data-mk-listing / data-mk-order, so scoped selectors still find it
  const lift = (pg, bar) => {
    if (!bar || !pg.parentNode || bar.parentElement?.classList.contains("mk0-barw")) return;
    const w = document.createElement("div"); w.className = "mk0-barw";
    for (const a of ["data-mk-listing", "data-mk-order"]) if (pg.hasAttribute(a)) w.setAttribute(a, pg.getAttribute(a));
    pg.after(w); w.append(bar);
  };
  const holdClose = () => { const s = document.getElementById("sheet"); if (s && !s.classList.contains("hidden") && s.querySelector(".mkk-sheet") && typeof closeSheet === "function") closeSheet(); };

  /* =====================================================================
   * PRODUCT
   * ===================================================================== */
  function item(v, L, o) {
    const pg = $(v, ".mk-page"); if (!pg || pg._m0) return; pg._m0 = 1;
    holdClose();
    pg.classList.add("m0", "m0-pd");
    const dig = !!o.dig, gal = $(pg, ".mk3-gal"), pdh = $(pg, ".mk3-pdh"), buy = $(pg, ".mk3-buy"), info0 = $(pg, ".mk3-info"), seller = $(pg, ".mk3-seller"), bar = $(pg, "#mk-bar");
    // gallery: floating tools (save ♥ arrives from the Plus layer, zoom + share)
    gal?.insertAdjacentHTML("beforeend", `<div class="mk0-gtools"></div>`);
    const zm = $(pg, "#mk-gzm"), sh = $(pg, "#mk-share"), gt = $(pg, ".mk0-gtools"); if (gt) { if (zm) gt.append(zm); if (sh) gt.append(sh); }
    // 1. one info block: store link, title, rating, price (once), options, qty, assurance, Pi notice
    const info = el(`<section class="mkk-sec mk0-info"></section>`); pdh?.before(info); if (pdh) info.append(pdh); if (buy) info.append(buy);
    $(pg, ".mk3-st")?.insertAdjacentHTML("beforeend", icon("chevL"));
    const meta = $(pg, ".mk3-meta");
    if (meta && L.seller?.rating?.count) { const a = el(`<button type="button" class="mk0-rlink">${cnt(L.seller.rating.count)} تقييم</button>`); a.addEventListener("click", () => { T.pick("r"); $(pg, "#mk0-pt-t-r")?.scrollIntoView({ behavior: "smooth", block: "start" }); }); meta.querySelector("b")?.after(a); meta.querySelector("b + .mk0-rlink + span")?.remove(); }
    const qty = $(pg, "#mk-qty");
    if (qty) { const w = el(`<div class="mkk-qty" role="group" aria-label="الكمية"><button type="button" data-q="1" aria-label="زِد الكمية">${icon("plus")}</button><button type="button" data-q="-1" aria-label="أنقص الكمية">${icon("minus")}</button></div>`); qty.after(w); w.insertBefore(qty, w.lastChild); w.addEventListener("click", (e) => { const b = e.target.closest("[data-q]"); if (!b) return; const mx = Number(qty.max) || 99, x = Math.max(1, Math.min(mx, (parseInt(qty.value, 10) || 1) + Number(b.dataset.q))); qty.value = String(x); qty.dispatchEvent(new Event("input", { bubbles: true })); qty.dispatchEvent(new Event("change", { bubbles: true })); }); }
    // assurance row (physical/service) from the first info row; the info list stays for digital products
    const rows = info0 ? $$(info0, ":scope > li").map((li) => [txt($(li, "b")), txt($(li, "small")), li.querySelector(".ib svg use")?.getAttribute("href")?.slice(3) || ""]) : [];
    if (!dig && info0) {
      const [d, dl, di] = rows[0] || ["التسليم", "", "truck"];
      info0.after(el(`<ul class="mkk-assure" aria-label="التوصيل والحماية"><li>${icon(di || "truck")}<b>${h(d)}</b><span>${h(dl || "يتفق معك البائع")}</span></li><li>${icon("shield")}<b>حماية المشتري</b><span>المبلغ محجوز حتى الاستلام</span></li><li>${icon("undo")}<b>نزاع واسترجاع</b><span>حسب سياسة المتجر</span></li></ul>`));
      info0.hidden = true;
    } else if (info0) info.append(info0);
    if (!dig) { const a = $(pg, ".mkk-assure"); if (a) info.append(a); }
    // Pi not enabled: a calm notice instead of a disabled-looking button (the real #mk-buy stays, disabled, for the purchase logic)
    const bn = $(pg, "#mk-bn"), bb = $(pg, "#mk-buy");
    if (bn && o.off && !o.owned) {
      const card = el(`<div class="mkk-pi" role="note"><span class="ic" aria-hidden="true">${icon("wallet")}</span><div></div></div>`);
      bn.before(card); $(card, "div").insertAdjacentHTML("beforeend", `<b aria-hidden="true">الدفع بعملة Pi<span class="mkk-soon">غير مفعّل بعد</span></b>`); $(card, "div").append(bn); bn.classList.add("mk-sr"); $(card, "div").insertAdjacentHTML("beforeend", `<p>أضف المنتج لسلتك الآن، ونرسل لك إشعاراً أول ما يتفعّل الدفع.</p>`);
      bn.nextElementSibling?.matches?.("p.muted,p.u-t-sm") && bn.nextElementSibling.remove(); card.nextElementSibling?.matches?.("p.u-t-sm.muted") && card.nextElementSibling.remove();
      info.append(card);
    } else if (bn) bn.classList.add("mk0-why");
    // 2. compact seller card
    if (seller) {
      const s = el(`<section class="mkk-sec mk0-sel" aria-label="البائع"></section>`); seller.before(s); s.append(seller);
      const go = $(seller, "a.btn"); if (go) go.textContent = "زيارة المتجر";
      const sr = L.seller?.rating || {}, line = $(seller, ".grow > .u-t-sm.muted"); // «★ ٤٫٧ (٦) • ٢٤ عملية بيع» — no «·» between digits
      if (line) line.innerHTML = `${sr.count ? `<span class="mk0-rt">${icon("star")}<b>${h(arN(Math.round(sr.avg * 10) / 10))}</b> (${cnt(sr.count)})</span>` : `<span>لا تقييمات بعد</span>`}<span class="mk0-dot">${cnt(L.seller?.sales)} عملية بيع</span>`;
    }
    // 3. tabs: الوصف · المواصفات · التقييمات · الأسئلة
    const T = tabs("mk0-pt", "تفاصيل المنتج", [["d", "الوصف"], ["s", "المواصفات"], ["r", "التقييمات"], ["q", "الأسئلة"]]);
    const tsec = el(`<section class="mkk-sec mk0-tsec"></section>`); tsec.append(T);
    (seller ? pg.querySelector(".mk0-sel") : info).after(tsec);
    const P = (k) => $(T, `#mk0-pt-p-${k}`);
    const desc = $(pg, ".mk-desc")?.closest("section"); if (desc) P("d").append(desc);
    $$(pg, ".mk3-files, #mk-hw").forEach((n) => P("d").append(n.closest("section") || n));
    // specs from what the page already shows
    const kv = [], kind = txt($(pg, ".mk3-pdst .pill")), cat = txt($(pg, ".mk3-meta a")), cond = rows.find((r) => /^الحالة/.test(r[0]));
    if (kind) kv.push(["النوع", kind]); if (cat) kv.push(["التصنيف", cat]);
    if (cond) { kv.push(["الحالة", cond[0].replace(/^الحالة:\s*/, "")]); if (cond[1]) kv.push(["المتوفر", cond[1].replace(/^المتوفر:\s*/, "")]); }
    if (!dig && rows[0]) kv.push(["التسليم", rows[0][1] ? `${rows[0][0]}، ${rows[0][1]}` : rows[0][0]]);
    if (L.createdAt) kv.push(["تاريخ النشر", day(L.createdAt)]);
    if (L.updatedAt && L.updatedAt !== L.createdAt) kv.push(["آخر تحديث", day(L.updatedAt)]);
    const dl = (xs) => `<dl class="mkk-kv">${xs.map(([k, x]) => `<dt>${h(k)}</dt><dd>${h(x)}</dd>`).join("")}</dl>`;
    P("s").innerHTML = dl(kv);
    const pv = kv.filter(([k]) => !/تاريخ|تحديث/.test(k)).slice(0, 3);
    if (pv.length) { const box = el(`<div class="mk0-spv">${dl(pv)}<button type="button" class="mk0-lnk">كل المواصفات${icon("chevL")}</button></div>`); P("d").append(box); $(box, "button").addEventListener("click", () => { T.pick("s"); $(T, "#mk0-pt-t-s").focus(); }); }
    $(pg, ".mk3-when")?.setAttribute("hidden", "");
    // merged ratings: هذا المنتج | البائع
    P("r").innerHTML = `<div class="mk0-rv"><div class="mkk-seg" role="group" aria-label="التقييمات" hidden><button type="button" data-rv="p" aria-pressed="true">هذا المنتج<small data-rn="p"></small></button><button type="button" data-rv="s" aria-pressed="false">البائع<small data-rn="s"></small></button></div><div id="mk0-rv-p"></div><div id="mk0-rv-s" hidden></div><p class="mk0-none" id="mk0-rv-0">لا تقييمات بعد.</p></div>`;
    $$(P("r"), "[data-rv]").forEach((b) => b.addEventListener("click", () => { $$(P("r"), "[data-rv]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); $(P("r"), "#mk0-rv-p").hidden = b.dataset.rv !== "p"; $(P("r"), "#mk0-rv-s").hidden = b.dataset.rv !== "s"; }));
    P("q").innerHTML = `<p class="mk0-none" id="mk0-q-0">لا أسئلة بعد.</p>`;
    // below the tabs: rails, then report
    tsec.after(el(`<div class="mk0-after"></div>`)); $(pg, ".mk0-after").after(el(`<div class="mk0-end"></div>`));
    // 4. sticky bar: price · اشترِ الآن (secondary) · أضف للسلة (primary)
    if (bar) {
      bar.classList.add("mkk-bar", "mk0-bar");
      const b2 = $(bar, "#mk-buy2");
      if (bb && b2) {
        b2.remove(); bar.append(bb);
        if (bb.disabled && o.off && !o.owned) { // Pi not enabled yet: the real button stays (disabled) for screen-reader context; a tonal «اشترِ الآن» explains
          bb.classList.add("mk-sr"); bb.setAttribute("aria-hidden", "true");
          const ob = el(`<button type="button" class="mk0-buy" id="mk0-buy">اشترِ الآن</button>`); bar.append(ob); ob.addEventListener("click", () => piSheet(pg));
        }
      }
      lift(pg, bar);
      // the bar repeats the price only once the page's own price has scrolled away (the price shows once on screen)
      const mp = $(pg, ".mk0-info .mk3-price");
      if (mp && "IntersectionObserver" in window) { const io = new IntersectionObserver(([e]) => bar.classList.toggle("mk0-pin", !e.isIntersecting && e.boundingClientRect.top < 0)); io.observe(mp); pg._m0io = io; }
      else bar.classList.add("mk0-pin");
    }
    // late layers
    const sync = () => {
      const was = $(pg, ".mk3-price .mk-was");
      if (was && !was._m0) { was._m0 = 1; const w = num(was.textContent), nw = Number(L.price); if (w > 0) { was.innerHTML = `${h(arN(w))}<i>π</i>`; was.setAttribute("aria-label", `بدل ${arN(w)} Pi`); if (nw < w && !$(pg, ".mkk-off")) was.insertAdjacentHTML("afterend", `<span class="mkk-off">−${h(arN(Math.max(1, Math.round((1 - nw / w) * 100))))}٪</span>`); } }
      const rp = $(pg, "#mk0-rv-p"), rs = $(pg, "#mk0-rv-s"), hasP = !!rp?.firstElementChild, hasS = !!rs?.firstElementChild;
      const seg = $(pg, ".mk0-rv .mkk-seg"); if (seg) seg.hidden = !(hasP && hasS);
      if (hasS && !hasP && rs.hidden) { rs.hidden = false; rp.hidden = true; }
      const z = $(pg, "#mk0-rv-0"); if (z) z.hidden = hasP || hasS;
      const pn = num(txt($(pg, ".mk5-rf .chip")).replace(/^\D+/, "")), sn = Number(L.seller?.rating?.count) || 0;
      setT($(pg, '[data-rn="p"]'), pn > 0 ? ` (${cnt(pn)})` : ""); setT($(pg, '[data-rn="s"]'), sn ? ` (${cnt(sn)})` : "");
      T.count("r", hasP && pn > 0 ? pn : hasS ? sn : 0);
      const qs = $(pg, "#mp-qs"), qn = qs ? $$(qs, ":scope > li").length : 0; T.count("q", qn); const q0 = $(pg, "#mk0-q-0"); if (q0) q0.hidden = !!$(pg, "#mk0-pt-p-q #mp-qh");
      const tb = $(pg, ".mk0-sel .mk-trust-b"), snm = $(pg, ".mk0-sel .grow > b"); if (tb && snm && !$(pg, ".mk0-sel .mk0-vf")) snm.insertAdjacentHTML("afterend", `<span class="mk0-vf" role="img" aria-label="بائع موثوق">${icon("verified")}</span>`);
      const all = $(pg, "#mk4-more .mk3-sh a, #mk4-more .mk3-sh .btn"); if (all && !all._m0) { all._m0 = 1; all.innerHTML = `الكل${icon("chevL")}`; }
      const rep = $(pg, ".mk3-rep"); if (rep && !rep._m0) { rep._m0 = 1; rep.classList.remove("btn", "ghost", "sm"); rep.classList.add("mk0-rep"); }
    };
    slotter(pg, [
      ["#mp-save", ".mk0-gtools"],
      [".mk6-pol", "#mk0-pt-p-s"],
      [".mk5-rv", "#mk0-rv-p"], [".mk-rvs", "#mk0-rv-s"],
      [(r) => $(r, "#mp-qh")?.closest("section"), "#mk0-pt-p-q"],
      ["#mk5-also", ".mk0-after"], ["#mk4-more", ".mk0-after"], ["#mk4-rv", ".mk0-after"],
      [".mk3-rep", ".mk0-end"]
    ], sync);
    window.MPMarketM2?.item(pg, L, o); // v2.205 «M2»: gallery tools, options, one assurance box, «المزيد», section nav, seller facts, one primary
  }
  function piSheet(pg) {
    const addc = $(pg, "#mk5-addc");
    const s = sheet(`<div class="mk-sheet mkk-sheet" role="dialog" aria-modal="true" aria-labelledby="mk0-pst" aria-describedby="mk0-psd"><span class="mkk-grab" aria-hidden="true"></span><div class="mk0-pih"><span class="ic" aria-hidden="true">${icon("wallet")}</span><h3 id="mk0-pst" tabindex="-1">الدفع بـ Pi غير مفعّل بعد</h3></div>
      <p id="mk0-psd">تقدر تضيف المنتج لسلتك الآن، ونرسل لك إشعاراً أول ما يتفعّل الدفع بـ Pi. وعند الشراء يبقى مبلغك محجوزاً بالضمان حتى تستلم.</p>
      <div class="mk0-shb">${addc ? `<button type="button" class="mkk-btn pri" id="mk0-psa">${icon("cart")}أضف للسلة</button>` : ""}<button type="button" class="mkk-btn sec" id="mk0-psx">حسناً</button></div></div>`);
    $(s, "#mk0-pst").focus();
    $(s, "#mk0-psx").addEventListener("click", () => closeSheet());
    $(s, "#mk0-psa")?.addEventListener("click", () => { closeSheet(); addc.click(); });
  }

  /* =====================================================================
   * ORDER
   * ===================================================================== */
  const oid = (id) => String(id || "").replace(/^mo_/, "").toUpperCase();
  const ST_IC = { pending_payment: "wallet", paid_held: "box", shipped: "truck", delivered: "check", completed: "okCircle", cancelled: "x", refunded: "undo", disputed: "alert" };
  function order(v, o, role) {
    const pg = $(v, ".mk-page"); if (!pg || pg._m0) return; pg._m0 = 1;
    holdClose();
    pg.classList.add("m0", "m0-od"); $(pg, ":scope > a.muted")?.setAttribute("hidden", "");
    const hd = $(pg, "#mk-h"), oh = $(pg, ".mk4-oh"), next = $(pg, ".mk4-next"), esc = $(pg, ".mk-escrow"), acts = $(pg, "#mk-acts"), dsp = $(pg, "#mk-dsp");
    const logSec = $(pg, ".mk-tl")?.closest("section") || $$(pg, ":scope > section.card").find((s) => /سجل الطلب/.test(txt($(s, "h3"))));
    const chip = $(oh, ".mk-chip"), status = txt(chip) || "الطلب";
    // title: «تفاصيل الطلب» + the item name
    if (hd) { hd.classList.add("mk0-ttl"); hd.innerHTML = `<span>تفاصيل الطلب</span><small>طلب رقم <bdi dir="ltr">${h(oid(o.id))}</bdi></small>`; }
    // 1. status card: icon + state + what happens next + stepper + collapsible history
    const sc = el(`<section class="mkk-box mk0-stat" aria-labelledby="mk0-sth"><div class="mk0-sthd"><span class="ic" aria-hidden="true">${icon(ST_IC[o.status] || "box")}</span><div><h3 id="mk0-sth">${h(status)}</h3></div></div><div class="mk0-steps"></div><div id="mk0-hist" class="mk0-hist" hidden></div></section>`);
    (hd || pg.firstElementChild).after(sc);
    if (next) { const p = $(next, "span"); if (p) { const x = el(`<p class="mk0-next"></p>`); x.textContent = txt(p); $(sc, ".mk0-sthd div").append(x); } next.remove(); }
    const steps = $(pg, ".mk-steps"); if (steps) $(sc, ".mk0-steps").append(steps);
    if (logSec) {
      $(sc, "#mk0-hist").append(logSec); logSec.classList.remove("card");
      const t = el(`<button type="button" class="mk0-hist-t" aria-expanded="false" aria-controls="mk0-hist"><span>السجل التفصيلي</span>${icon("down")}</button>`);
      $(sc, "#mk0-hist").before(t); t.addEventListener("click", () => { const on = t.getAttribute("aria-expanded") !== "true"; t.setAttribute("aria-expanded", String(on)); $(sc, "#mk0-hist").hidden = !on; $(t, "span").textContent = on ? "إخفاء السجل" : "السجل التفصيلي"; });
    }
    // 2. slots, in reading order
    const S = (cls) => el(`<div class="${cls}"></div>`);
    const sShip = S("mk0-s-ship"), sRet = S("mk0-s-ret"), sAddr = S("mk0-s-addr");
    sc.after(sShip); sShip.after(oh || S("x")); (oh || sShip).after(sRet);
    if (oh) { oh.classList.add("mk0-item"); const g = $(oh, ".grow"), m = g && $$(g, ".u-t-sm.muted")[0]; if (m) { m.classList.add("mk0-q"); m.innerHTML = `الكمية: ${cnt(o.qty || 1)}`; } $(oh, ".mk-side")?.insertAdjacentHTML("beforeend", `<span class="mk0-ip">${piA(o.total, "pp")}</span>`); }
    const pay = el(`<section class="mkk-box mk0-pay" aria-labelledby="mk0-pyh"><h3 id="mk0-pyh">ملخص الدفع</h3><dl class="mk0-sum"><div><dt>المنتج${(o.qty || 1) > 1 ? ` <small>× ${cnt(o.qty)}</small>` : ""}</dt><dd>${piA(Number(o.unitPrice ?? o.listing?.price ?? 0) * (o.qty || 1), "pp")}</dd></div><div class="tot"><dt>الإجمالي</dt><dd>${piA(o.total, "pp")}</dd></div></dl><div class="mk0-pirow" hidden></div></section>`);
    (dsp || sRet).after(pay); pay.after(sAddr);
    if (esc) { pay.append(esc); esc.classList.remove("card"); esc.classList.add("mk0-esc"); $$(esc, ":scope > p").forEach((p) => { if (/^[—\s]*$/.test(txt(p))) p.hidden = true; }); if (!$$(esc, ":scope > p").some((p) => !p.hidden)) esc.hidden = true; }
    piOn?.().then((on) => { const r = $(pay, ".mk0-pirow"); if (!r || !pay.isConnected) return; r.hidden = false; r.innerHTML = `<span class="ic" aria-hidden="true">${icon("wallet")}</span><div><b>Pi${on ? "" : ` <span class="mkk-soon">غير مفعّل بعد</span>`}</b><span>${on ? "الدفع عبر محفظة Pi، والمبلغ محمي بالضمان." : "طلب تجريبي، لم يُخصم أي مبلغ من محفظتك."}</span></div>`; }).catch(() => { });
    // meta row at the end
    const metaRow = el(`<div class="mk0-meta"><span><span>تاريخ الطلب:</span> <time>${h(day(o.createdAt))}</time></span><span>رقم الطلب <bdi dir="ltr">${h(oid(o.id))}</bdi></span></div>`);
    sAddr.after(metaRow);
    if (acts) { metaRow.before(acts); acts.classList.add("mk0-hold"); acts.hidden = true; }
    // 3. sticky bar: one primary state action + ⋯
    const bar = el(`<div class="mk3-bar mkk-bar mk0-obar" id="mk0-obar"><div class="mk0-pri"></div><button type="button" class="mkk-ibtn tonal mk0-more" id="mk0-more" aria-haspopup="dialog" aria-label="المزيد: المحادثة، الفاتورة، الاسترجاع، النزاع">${icon("more")}</button></div>`);
    if (acts) acts.before(bar); else pg.append(bar);
    lift(pg, bar);
    const pri = $(bar, ".mk0-pri");
    const pickPrimary = () => {
      if (pri.firstElementChild?.isConnected && pri.contains(pri.firstElementChild)) return;
      const a = acts && ($(acts, "[data-mk-act]:not([data-mk-act=cancel])"));
      if (a) { if (!a.querySelector("svg")) a.insertAdjacentHTML("afterbegin", icon({ confirm: "box", ship: "truck", deliver: "check" }[a.dataset.mkAct] || "check")); pri.append(a); return; }
      const rf = $(pg, "#mk-rf");
      if (rf) { const b = el(`<button type="button" class="btn" id="mk0-rate">${icon("star")}قيّم البائع</button>`); b.addEventListener("click", () => { rf.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => rf.querySelector("input,textarea")?.focus({ preventScroll: true }), 350); }); pri.append(b); return; }
      const again = acts && $(acts, "#mk6-again"); if (again) { pri.append(again); return; }
      const ch = acts && $(acts, "#mk-chat"); if (ch) { pri.append(ch); }
    };
    const menuItems = () => (acts ? [...acts.children].sort((a, b) => rank(a) - rank(b)) : []);
    const rank = (n) => (n.id === "mk-chat" ? 0 : n.id === "mk6-inv" ? 1 : n.id === "mk6-again" ? 2 : n.id === "mk6-ret" ? 3 : n.matches("[data-mk-act=cancel]") ? 8 : n.id === "mk-disp" ? 9 : 5);
    $(bar, "#mk0-more").addEventListener("click", () => {
      const items = menuItems(); if (!items.length) return;
      const first = acts.firstChild; items.forEach((n) => n.classList.add("mk0-mi"));
      borrow("المزيد", items, acts, { menu: true, cls: "mk0-msh", before: first && !items.includes(first) ? first : null });
    });
    // chat opens in a sheet when the inline order chat is there
    const chatHome = S("mk0-chat-home"); chatHome.hidden = true; metaRow.after(chatHome);
    v.addEventListener("click", (e) => { if (!pg.isConnected) return; const a = e.target.closest("#mk-chat"); if (!a || a.closest("#sheet")) return; const c = $(pg, ".mk6-chat") || $(chatHome, ".mk6-chat"); if (!c) return; e.preventDefault(); setTimeout(() => chatSheet(c, chatHome), 0); });
    document.addEventListener("click", function onDoc(e) { if (!pg.isConnected) return document.removeEventListener("click", onDoc, true); const a = e.target.closest("#sheet #mk-chat"); if (!a) return; const c = $(chatHome, ".mk6-chat"); if (!c) return; e.preventDefault(); setTimeout(() => chatSheet(c, chatHome), 0); }, true);
    const sync = () => {
      pickPrimary();
      const more = $(bar, "#mk0-more"); more.hidden = !(acts && acts.children.length);
      bar.hidden = !pri.firstElementChild && more.hidden;
      pg.classList.toggle("mk0-hasbar", !bar.hidden);
      const tla = $(pg, ".mk6-tla"); if (tla && $(pg, ".mk-trk")) $$(tla, "a.btn").forEach((a) => { a.hidden = true; });
      const trk = $(pg, ".mk-trk"); if (trk && !trk._m0) shipCard(trk);
      const ret = $(pg, ".mk6-ret"); if (ret && !ret._m0) { ret._m0 = 1; ret.classList.add("mk0-ret"); }
      if (!$(pg, ".mk0-help") && acts && (acts.querySelector("#mk-disp") || acts.querySelector("#mk6-ret"))) metaRow.after(el(`<p class="mk0-help">مشكلة في الطلب؟ تجد «الاسترجاع» و«فتح نزاع» في <button type="button" class="mk0-lnk" data-mk0-more>المزيد</button></p>`));
    };
    pg.addEventListener("click", (e) => { if (e.target.closest("[data-mk0-more]")) $(bar, "#mk0-more").click(); });
    slotter(pg, [
      [".mk6-tl", ".mk0-steps"], [".mk6-tla", ".mk0-steps"],
      [".mk-trk", ".mk0-s-ship"], [".mk6-ret", ".mk0-s-ret"], [".mk5-ship", ".mk0-s-addr"],
      [".mk6-chat", ".mk0-chat-home"]
    ], sync);
  }
  function shipCard(trk) {
    trk._m0 = 1; trk.classList.remove("card"); trk.classList.add("mkk-box", "mk0-ship");
    const h3 = $(trk, "h3"); if (h3) h3.innerHTML = "الشحنة";
    const p = $(trk, "p.u-m0:not(.muted)"); if (!p) return;
    const nb = $(p, "bdi"), cp = $(p, "#mp-trc"), go = $(p, "a.btn"), first = p.firstChild?.nodeType === 3 ? p.firstChild.textContent : "";
    const name = first.replace(/·/g, "").trim();
    const row = el(`<div class="mk0-car"><span class="lg" aria-hidden="true">${icon("truck")}</span><div class="info"><b>${h(name || "شركة الشحن")}</b><span class="trk"></span></div></div>`);
    if (nb) $(row, ".trk").append(nb);
    if (cp) { cp.className = "mkk-ibtn mk0-cp"; cp.setAttribute("aria-label", "انسخ رقم الشحنة"); cp.innerHTML = icon("copy"); $(row, ".trk").append(cp); }
    if (go) { go.className = "mkk-btn sec sm mk0-go"; go.innerHTML = `${icon("link")}تتبّع`; row.append(go); }
    p.replaceWith(row);
  }
  function chatSheet(c, home) {
    const s = borrow("محادثة الطلب", [c], home, { cls: "mk0-chsh" });
    c.querySelector("#mk6-st")?.focus({ preventScroll: true });
    return s;
  }

  /* =====================================================================
   * STORE
   * ===================================================================== */
  function store(v, S, L, liveF) {
    const pg = $(v, ".mk-page"); if (!pg || pg._m0) return; pg._m0 = 1;
    holdClose();
    pg.classList.add("m0", "m0-st"); $(pg, ":scope > a.muted")?.setAttribute("hidden", "");
    const hero = $(pg, ".st-hero"), cover = $(pg, ".st-cover"), idb = $(pg, ".st-id"), trust = $(pg, ".st-trust"), acts = $(pg, ".st-acts"), r = S.rating || {};
    if (!hero) return;
    // cover: image, or a calm pattern (never an empty block)
    if (cover && !$(cover, "img")) cover.classList.add("mk0-pat");
    const ct = $(pg, ".st-cover-t"); if (ct) { ct.classList.add("mk0-cvt"); const tg = $(idb, ".st-tag, p"); if (tg && txt(tg) === txt(ct)) ct.hidden = true; } // the tagline shows once (cover line = bio line → keep the bio)
    // name + one badge (verified when the store carries any trust badge)
    const nm = $(idb, "h2"); if (nm && (S.badges || []).length) nm.insertAdjacentHTML("beforeend", `<span class="mk0-vf" role="img" aria-label="متجر موثّق">${icon("verified")}</span>`);
    // 4-stat row
    const fc = $(trust, ".st-fc"); fc?.classList.remove("st-fc");
    const stats = el(`<ul class="mk0-stats" aria-label="أرقام المتجر"><li><b>${r.count ? `${icon("star")}${h(arN(Math.round(r.avg * 10) / 10))}` : "جديد"}</b><span>${cnt(r.count)} تقييم</span></li><li><b>${cnt(Math.max(0, Number(S.sales) || 0))}</b><span>${document.documentElement.dir === "ltr" ? "Completed orders" : "طلبات مكتملة"}</span></li><li><b class="st-fc">${cnt(S.followers)}</b><span>متابع</span></li>${S.shipDays ? `<li><b>${S.shipDays === 1 ? "يوم واحد" : S.shipDays === 2 ? "يومين" : `${cnt(S.shipDays)} أيام`}</b><span>مدة الشحن</span></li>` : `<li><b>${cnt(L.length)}</b><span>منتج</span></li>`}</ul>`);
    if (trust) { trust.after(stats); trust.hidden = true; } else idb?.after(stats);
    $(pg, ".st-badges")?.setAttribute("hidden", "");
    // actions: متابعة · مشاركة · ⋯ (everything else lives in ⋯)
    const row = el(`<div class="mk0-acts"></div>`), hold = el(`<div class="mk0-hold" hidden></div>`);
    (acts || stats).after(row); row.after(hold);
    const fw = $(pg, "#st-fw"), share = $(pg, "#st-sh");
    if (fw) { fw.classList.add("mk0-fw"); row.append(fw); }
    if (share) { share.classList.add("mk0-sh"); share.innerHTML = `${icon("share")}مشاركة`; row.append(share); }
    if (acts) { [...acts.children].forEach((n) => hold.append(n)); acts.hidden = true; }
    const own = $(pg, ".st-own a"); if (own) { own.classList.add("mk0-own"); own.innerHTML = `${icon("pen")}عدّل التصميم`; hold.prepend(own); }
    const more = el(`<button type="button" class="mkk-ibtn tonal mk0-more" id="mk0-stm" aria-haspopup="dialog" aria-label="المزيد">${icon("more")}</button>`); row.append(more);
    more.addEventListener("click", () => { const items = [...hold.children]; items.forEach((n) => n.classList.add("mk0-mi")); if (items.length) borrow("المزيد", items, hold, { menu: true, cls: "mk0-msh" }); });
    if (!fw && share) share.classList.add("solo");
    // tabs: المنتجات · التقييمات · السياسات · من نحن
    const T = tabs("mk0-st", "أقسام المتجر", [["p", "المنتجات"], ["r", "التقييمات"], ["pol", "السياسات"], ["a", "من نحن"]]);
    hero.after(T); const P = (k) => $(T, `#mk0-st-p-${k}`);
    $$(pg, ".st-s-featured, .st-s-offers, .st-s-collections, .st-s-products").forEach((s) => P("p").append(s));
    const prod = $(pg, ".st-s-products"); if (prod) P("p").prepend(prod); // the full grid first; featured/offers/collections follow
    // toolbar: category chips + sort
    const cats = $(pg, ".st-cats"), grid = $(pg, "#st-grid");
    if (prod && grid) {
      const sh = $(prod, ".st-sh");
      const sort = el(`<label class="mk0-sort">${icon("swap")}<span class="mk-sr">رتّب المنتجات</span><select id="mk0-sort"><option value="">الأحدث</option><option value="pa">الأقل سعراً</option><option value="pd">الأعلى سعراً</option><option value="r">الأعلى تقييماً</option></select></label>`);
      sh?.append(sort);
      const byId = new Map(L.map((c, i) => [c.id, { ...c, _i: i }]));
      $(sort, "select").addEventListener("change", (e) => { const k = e.target.value, items = $$(grid, ":scope > li"); const val = (li) => byId.get(li.dataset.mkId) || {}; items.sort((a, b) => { const x = val(a), y = val(b); return k === "pa" ? x.price - y.price : k === "pd" ? y.price - x.price : k === "r" ? (y.seller?.rating?.avg || 0) - (x.seller?.rating?.avg || 0) : x._i - y._i; }).forEach((li) => grid.append(li)); });
      if (cats) { const tb = el(`<div class="mk0-tool"></div>`); prod.before(tb); tb.append(cats); }
    }
    const rv = $(pg, ".st-s-reviews"); if (rv) P("r").append(rv);
    $$(pg, ".st-s-policies, .st-s-faq").forEach((s) => P("pol").append(s));
    const ab = $(pg, ".st-s-about"); if (ab) P("a").append(ab);
    const fill = () => { T.show("r", !!P("r").firstElementChild); T.show("pol", !!P("pol").firstElementChild); T.show("a", !!P("a").firstElementChild); T.count("p", L.length); T.count("r", r.count || 0); };
    slotter(pg, [
      [".mk6-story", "#mk0-st-p-a"],
      ["#mk6-sl", ".mk0-hold"], [".mk6-repst button", ".mk0-hold"]
    ], () => { fill(); const rs = $(pg, ".mk6-repst"); if (rs && !rs.children.length) rs.hidden = true; const tt = $(pg, ".mk6-st-t"); if (tt) tt.hidden = true; });
    void liveF;
  }

  /* =====================================================================
   * KIT — the unified market parts as HTML strings (classes in market-kit.css «mk-kit»). Every later phase draws with these:
   * one product card, one price, one star row, ONE badge per card, three button weights, one stepper, one skeleton, one placeholder.
   * ===================================================================== */
  const kit = {
    ph: (ic = "box") => `<span class="mkk-ph" aria-hidden="true">${icon(ic)}</span>`,
    price: (now, was) => { const n = Number(now), w = Number(was); const off = w > n && n >= 0 ? Math.max(1, Math.round((1 - n / w) * 100)) : 0; return `<span class="mkk-price"><span class="now">${piA(n, "pp")}</span>${off ? `<s class="was" aria-label="بدل ${h(arN(w))} Pi">${h(arN(w))}</s><span class="mkk-off">−${h(arN(off))}٪</span>` : ""}</span>`; },
    stars: (avg, count) => { const a = Math.max(0, Math.min(5, Number(avg) || 0)), c = Number(count) || 0; if (!c) return `<span class="mkk-stars">لا تقييمات بعد</span>`; const v = arN(Math.round(a * 10) / 10); return `<span class="mkk-stars" role="img" aria-label="التقييم ${h(v)} من ٥ (${cnt(c)} تقييم)"><span class="s" aria-hidden="true">★★★★★<i style="width:${(a / 5) * 100}%">★★★★★</i></span><b aria-hidden="true">${h(v)}</b><span aria-hidden="true">(${cnt(c)})</span></span>`; },
    badge: (text, tone = "", ic = "") => (text ? `<span class="mkk-badge${tone ? " " + tone : ""}">${ic ? icon(ic) : ""}${h(text)}</span>` : ""),
    btn: (label, { tone = "pri", id = "", ic = "", href = "", sm = false, attrs = "" } = {}) => { const c = `mkk-btn ${tone}${sm ? " sm" : ""}`, inner = `${ic ? icon(ic) : ""}${h(label)}`; return href ? `<a class="${c}" href="${h(href)}"${id ? ` id="${h(id)}"` : ""} ${attrs}>${inner}</a>` : `<button type="button" class="${c}"${id ? ` id="${h(id)}"` : ""} ${attrs}>${inner}</button>`; },
    steps: (list, at, label = "مراحل الطلب") => `<ol class="mkk-steps" aria-label="${h(label)}">${list.map(([k, t, ic], i) => `<li class="${i < at ? "done" : ""}"${i === at ? ' aria-current="step"' : ""} data-k="${h(k)}"><span class="d" aria-hidden="true">${icon(i < at ? "check" : ic || "box")}</span><span>${h(t)}</span></li>`).join("")}</ol>`,
    /* one badge only, by priority: sold out › discount › digital › new */
    card: (c) => { const im = U.imgOf?.(c), src = U.safeUrl?.(im?.thumb || im?.url) || "", r = c.seller?.rating || {}, w = Number(c.wasPrice), n = Number(c.price);
      const b = c.status === "sold_out" ? kit.badge("نفدت") : w > n ? kit.badge(`خصم ${arN(Math.max(1, Math.round((1 - n / w) * 100)))}٪`) : c.kind === "digital" ? kit.badge("رقمي", "", "bolt") : "";
      return `<li class="mkk-pc" data-mk-id="${h(c.id)}"><a href="#/market/item/${U.enc ? U.enc(c.id) : encodeURIComponent(c.id)}"><div class="m">${src ? `<img src="${h(src)}" alt="${h(im?.alt || c.title)}" loading="lazy" decoding="async">` : kit.ph(c.kind === "digital" ? "bolt" : "box")}${b}</div><div class="b"><b class="t">${h(c.title)}</b>${r.count ? kit.stars(r.avg, r.count) : ""}${kit.price(c.price, c.wasPrice)}</div></a></li>`; },
    skel: (n = 4) => Array.from({ length: n }, () => `<li class="mkk-pc sk" aria-hidden="true"><div class="m mkk-sk"></div><div class="b"><span class="mkk-sk sk-a"></span><span class="mkk-sk sk-a s"></span></div></li>`).join("")
  };

  window.MPMarketM0 = { item, order, store, kit, version: "2.207.0" };
})();
