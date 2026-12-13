/* =====================================================================
 * مجتمع بلس — v2.201 «السوق v5 · المرحلة ١» (lazy "market" chunk, after market-v4-ui.js; styles: market-kit.css = sub-chunk "mk5", the one market stylesheet since v2.203).
 * Home: admin promo banners (carousel, swipe, auto-advance, pauses on touch / focus / reduced motion) · «عروض اليوم» with a countdown
 *   per deal · «مختار لك» · «وصل حديثاً» · «متاجر من مجتمعاتك» · «الأكثر مبيعاً هذا الأسبوع».
 * Product: variants picker (stock + price delta per option) · add to cart · «نبّهني» · «N يشاهدونه الآن» · product video · pinch / double-tap
 *   zoom in the full-screen viewer · product reviews with photos, «مشتري مؤكد» and filters · «يُشترى معه غالباً» · quick question chips ·
 *   the assistant button docks inside the sticky buy bar instead of floating over it.
 * Seller: options + short video in add / edit product. Order page: variant, shipping address, photos on the review.
 * Cart #/market/cart (grouped by store, coupon per store, saved address quick pick, clear summary, checkout = the SAME single-item purchase
 *   flow run once per line with a «١ من ٣» progress sheet), #/market/addresses, admin #/admin/market/banners.
 * Money paths are untouched: every payment is POST /api/market/listings/:id/order → MPPi.pay, exactly like the buy button.
 * ===================================================================== */
(function MarketV5UI() {
  if (window.MPMarketV5 || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, cnt, icon, card, list, errText, piA, arN, pi, piTxt, safeUrl, imgOf, cover, begin, live, focusH, back, subnav, meId, say, stars, avatar } = U;
  const V5 = "/api/market/v5";
  window.MPChunks?.load?.("mk5")?.catch?.(() => { }); // the stylesheet (sub-chunk of "market"); in development it is already on the page
  (function sprite() {
    const s = document.querySelector("symbol[id^='i-']")?.parentNode; if (!s) return;
    const P = { cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2.5 3h2.6l2.4 11.6a1.6 1.6 0 0 0 1.6 1.3h8.3a1.6 1.6 0 0 0 1.6-1.2L21 7H6"/>', minus: '<path d="M5 12h14"/>', zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>', zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>' };
    s.insertAdjacentHTML("beforeend", Object.entries(P).filter(([k]) => !document.getElementById("i-" + k)).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join(""));
  })();
  const two = (n) => String(n).padStart(2, "0").replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const rtl = () => (document.documentElement.dir || "rtl") === "rtl";
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lsIds = (k) => { try { const x = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(x) ? x.filter((y) => typeof y === "string") : []; } catch { return []; } };
  const units = (n) => Math.round(Number(n) * 1e7);
  const fromUnits = (u) => Math.round(u) / 1e7;
  const left = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
  const DELIV_SUM = { shipping: "يتفق عليه البائع معك بعد الطلب", pickup: "استلام شخصي", digital: "تسليم فوري", onsite: "في الموقع" };

  /* ---------- cart count (header button + bar) ---------- */
  let cartCount = null, cartLoad = null;
  const paintCount = () => document.querySelectorAll("[data-mk5-cn]").forEach((x) => { x.textContent = cartCount ? cnt(cartCount) : ""; x.hidden = !cartCount; });
  const loadCount = (force) => { if (!meId()) return; if (cartLoad && !force) return cartLoad.then(paintCount); cartLoad = api("GET", `${V5}/cart/count`).then((r) => { cartCount = Number(r.count) || 0; paintCount(); }).catch(() => { cartLoad = null; }); return cartLoad; };
  const cartBtn = () => `<a class="mk5-cartb" href="#/market/cart" aria-label="السلة">${icon("cart")}<span class="mk5-cn" data-mk5-cn hidden></span></a>`;
  async function addToCart(L, variant, qty, btn) {
    if (!meId()) return toast("سجّل الدخول عشان تضيف للسلة");
    if (btn) btn.disabled = true;
    try {
      const r = await api("POST", `${V5}/cart`, { listingId: L.id, variantId: variant?.id || undefined, qty });
      cartCount = Number(r.count) || 0; paintCount();
      toast(r.capped ? `أضفنا المتاح فقط (${cnt(r.qty)}) للسلة` : `أُضيف للسلة (${cnt(cartCount)})`); say("أُضيف المنتج للسلة");
    } catch (er) { toast(errText(er)); }
    if (btn) btn.disabled = false;
  }

  /* =====================================================================
   * HOME
   * ===================================================================== */
  function carousel(box, banners, hero) {
    const n = banners.length + (hero ? 1 : 0);
    const slide = (b, i) => {
      const ext = /^https:/.test(b.link || ""), href = b.link ? h(b.link) : "#/market", img = safeUrl(b.image?.url);
      return `<li class="mk5-sl" data-i="${i}" role="group" aria-roledescription="شريحة" aria-label="${cnt(i + 1)} من ${cnt(n)}: ${h(b.title)}"><a href="${href}"${ext ? ' target="_blank" rel="noopener"' : ""} class="mk5-sla s-${h(b.season || "none")}">
        ${img ? `<img src="${h(img)}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async" width="960" height="420">` : ""}<span class="mk5-sx">${b.seasonLabel ? `<span class="k">${h(b.seasonLabel)}</span>` : ""}<b>${h(b.title)}</b>${b.subtitle ? `<span class="s">${h(b.subtitle)}</span>` : ""}<span class="go">تسوّق الآن${icon("chevL")}</span></span></a></li>`;
    };
    box.innerHTML = `<section class="mk5-ban" aria-roledescription="عرض شرائح" aria-label="عروض السوق"><ul class="mk5-track" id="mk5-track">${banners.map(slide).join("")}${hero ? `<li class="mk5-sl is-hero" data-i="${banners.length}" role="group" aria-roledescription="شريحة" aria-label="${cnt(n)} من ${cnt(n)}"></li>` : ""}</ul>
      ${n > 1 ? `<div class="mk5-dots" role="group" aria-label="اختر الشريحة">${Array.from({ length: n }, (_, i) => `<button type="button" data-d="${i}" aria-label="الشريحة ${cnt(i + 1)} من ${cnt(n)}" aria-current="${!i}"></button>`).join("")}<button type="button" class="mk5-pp" id="mk5-pp" aria-label="أوقف التقليب التلقائي" aria-pressed="false">${icon("pause")}</button></div>` : ""}</section>`;
    const track = box.querySelector("#mk5-track"), sec = box.querySelector(".mk5-ban");
    if (hero) { box.querySelector(".is-hero").append(hero); hero.hidden = false; }
    let at = 0, timer = 0, paused = reduce(), seen = true, held = false;
    const dots = [...box.querySelectorAll("[data-d]")];
    const mark = (i) => { at = i; dots.forEach((d, j) => d.setAttribute("aria-current", String(j === i))); };
    const go = (i, smooth = true) => { const t = track.children[(i + n) % n]; if (!t) return; const a = t.getBoundingClientRect(), r = track.getBoundingClientRect(); track.scrollBy({ left: rtl() ? a.right - r.right : a.left - r.left, behavior: smooth && !reduce() ? "smooth" : "auto" }); mark((i + n) % n); };
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && e.intersectionRatio > 0.6) mark(Number(e.target.dataset.i)); }, { root: track, threshold: [0.6] });
      [...track.children].forEach((c) => io.observe(c));
      new IntersectionObserver((es) => { seen = es.some((e) => e.isIntersecting); }).observe(sec);
    }
    const tick = () => { clearTimeout(timer); if (!sec.isConnected) return; timer = setTimeout(() => { if (sec.isConnected && !paused && !held && seen && !document.hidden && n > 1) go(at + 1); tick(); }, 5000); };
    dots.forEach((d) => d.addEventListener("click", () => { go(Number(d.dataset.d)); }));
    const pp = box.querySelector("#mk5-pp");
    const setP = (p) => { paused = p; if (pp) { pp.setAttribute("aria-pressed", String(p)); pp.setAttribute("aria-label", p ? "شغّل التقليب التلقائي" : "أوقف التقليب التلقائي"); pp.innerHTML = icon(p ? "play" : "pause"); } };
    pp?.addEventListener("click", () => setP(!paused)); setP(paused);
    ["pointerdown", "focusin", "mouseenter"].forEach((ev) => sec.addEventListener(ev, () => { held = true; }));
    ["pointerup", "focusout", "mouseleave"].forEach((ev) => sec.addEventListener(ev, () => { held = false; }));
    if (n > 1) tick();
  }
  function dealsSection(items, endAt, o) {
    const end = Date.parse(endAt) || 0;
    return `<section class="mk3-deals mk5-deals" aria-labelledby="mk-dh"><div class="mk3-sh"><h3 id="mk-dh">عروض اليوم</h3>${end ? `<span class="mk3-tl">أقربها ينتهي بعد</span><span class="mk3-timer" id="mk5-tm" role="timer" aria-label="الوقت المتبقي على أقرب عرض"></span>` : ""}</div><ul class="mk3-rail">${items.map(card).join("")}</ul></section>`;
  }
  function wireDeals(root, items, endAt, o) {
    // a countdown chip on every deal card (each sale has its own end)
    for (const c of items) { const m = root.querySelector(`.mk5-deals [data-mk-id="${CSS.escape(c.id)}"] .pc-media`); if (m && c.saleEndsAt) m.insertAdjacentHTML("beforeend", `<span class="mk5-dl" data-end="${h(c.saleEndsAt)}" aria-label="ينتهي العرض بعد"></span>`); }
    const tm = root.querySelector("#mk5-tm"), end = Date.parse(endAt) || 0;
    const upd = () => {
      if (!o.live() || !root.isConnected) return clearInterval(t);
      if (tm) { const s = Math.max(0, Math.floor((end - Date.now()) / 1000)); tm.innerHTML = `<span>${two(Math.floor(s / 3600) % 100)}</span><em>:</em><span>${two(Math.floor(s / 60) % 60)}</span><em>:</em><span>${two(s % 60)}</span>`; }
      root.querySelectorAll(".mk5-dl").forEach((x) => { const ms = Date.parse(x.dataset.end) - Date.now(); x.textContent = ms > 864e5 ? `${cnt(Math.floor(ms / 864e5))} يوم` : left(ms); });
    };
    const t = setInterval(upd, 1000); upd();
  }
  const rail = (id, title, items, extra = "", sub = "") => `<section class="mk3-sec mk5-sec" aria-labelledby="${id}"><div class="mk3-sh"><h3 id="${id}">${title}</h3>${extra}</div>${sub ? `<p class="mk5-why">${sub}</p>` : ""}<ul class="mk3-rail">${items.map(card).join("")}</ul></section>`;
  function commStore(s) {
    const th = s.items.slice(0, 3).map((c) => { const im = imgOf(c), src = safeUrl(im?.thumb || im?.url); return src ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">` : cover(c); }).join("");
    return `<li class="mk3-store mk5-cst"><a class="mk3-scv" href="#/market/seller/${enc(s.seller.handle)}" aria-label="متجر ${h(s.seller.name || s.seller.handle)}">${th}</a><div class="b">${avatar(s.seller)}<a class="nm" href="#/market/seller/${enc(s.seller.handle)}">${h(s.seller.name || s.seller.handle)}</a>
      <span class="mt">${icon("users")}<span>معك في «${h(s.community)}»</span></span><span class="mt">${cnt(s.count)} منتج</span>${meId() && s.seller.id !== meId() ? `<button type="button" class="btn sm mk3-fw" data-mk5-fw="${h(s.seller.id)}" aria-pressed="${!!s.following}">${s.following ? "تتابعه" : "تابع"}</button>` : ""}</div></li>`;
  }
  async function home(v, o) {
    const box = v.querySelector("#mk-home"); if (!box) return;
    // the cart button in the market header
    const top = v.querySelector(".mk3-top"); if (top && !top.querySelector(".mk5-cartb") && meId()) { top.insertAdjacentHTML("beforeend", cartBtn()); loadCount(true); }
    let r; try { r = await api("GET", `${V5}/home?rv=${enc(lsIds("mp.mk.rv").slice(0, 12).join(","))}`); } catch { return; }
    if (!o.live() || !box.isConnected) return;
    const hero = box.querySelector(".mk3-hero"), hx = box.querySelector("#mk-hx"); if (!hx) return;
    if (r.banners?.length && hero) { const b = document.createElement("div"); b.id = "mk5-bw"; hero.before(b); carousel(b, r.banners, hero); }
    // «مختار لك» after recently viewed
    const fy = r.forYou?.items || [];
    if (fy.length) box.querySelector("#mk-rv")?.insertAdjacentHTML("afterend", rail("mk5-fyh", `${icon("sparkle")}مختار لك`, fy, "", h(r.forYou.why || "")));
    // «عروض اليوم»: every running timed discount, soonest end first, a countdown on each card
    const old = hx.querySelector(".mk3-deals");
    if (r.deals?.length) { const html = dealsSection(r.deals, r.dealsEndAt, o); if (old) old.outerHTML = html; else hx.insertAdjacentHTML("afterbegin", html); wireDeals(hx, r.deals, r.dealsEndAt, o); }
    const after = hx.querySelector(".mk5-deals") || null;
    const fresh = (r.fresh || []).length >= 3 ? rail("mk5-nh", "وصل حديثاً", r.fresh, `<button type="button" class="btn ghost sm" id="mk5-nall">الكل</button>`) : "";
    const cs = (r.communityStores || []).length ? `<section class="mk3-sec mk5-sec" aria-labelledby="mk5-csh"><div class="mk3-sh"><h3 id="mk5-csh">${icon("community")}متاجر من مجتمعاتك</h3></div><p class="mk5-why">أعضاء يشاركونك مجتمعاً واحداً على الأقل</p><ul class="mk3-rail mk3-stores">${r.communityStores.map(commStore).join("")}</ul></section>` : "";
    if (after) after.insertAdjacentHTML("afterend", fresh + cs); else hx.insertAdjacentHTML("afterbegin", fresh + cs);
    hx.querySelector("#mk5-nall")?.addEventListener("click", () => v.querySelector("#mk-rh")?.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" }));
    // «الأكثر مبيعاً هذا الأسبوع»: replaces the all-time list when there were sales this week
    const bw = r.bestWeek || [], best = hx.querySelector(".mk3-best")?.closest("section");
    if (bw.length) {
      const html = `<section class="mk3-sec mk5-best" aria-labelledby="mk-bh"><div class="mk3-sh"><h3 id="mk-bh">الأكثر مبيعاً هذا الأسبوع</h3></div><ol class="card mk3-best">${bw.slice(0, 5).map((c, i) => { const im = imgOf(c), src = safeUrl(im?.thumb || im?.url), rt = c.seller?.rating || {}; return `<li><a href="#/market/item/${enc(c.id)}"><span class="n${i < 2 ? " top" : ""}" aria-hidden="true">${h(arN(i + 1))}</span><span class="th">${src ? `<img src="${h(src)}" alt="" loading="lazy">` : cover(c)}</span><span class="tx"><b class="tt">${h(c.title)}</b><span class="pc-r">${rt.count ? `${icon("star")}<b>${h(arN(Math.round(rt.avg * 10) / 10))}</b> · ` : ""}${cnt(c.sold)} ${c.sold === 1 ? "طلب" : "طلبات"} هذا الأسبوع</span><span class="price">${piA(c.price)}</span></span></a></li>`; }).join("")}</ol></section>`;
      if (best) best.outerHTML = html; else hx.insertAdjacentHTML("beforeend", html);
    }
    hx.querySelectorAll("[data-mk5-fw]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { const x = await api("POST", `/api/market/plus/follow/${enc(b.dataset.mk5Fw)}`); b.textContent = x.following ? "تتابعه" : "تابع"; b.setAttribute("aria-pressed", String(!!x.following)); toast(x.following ? "تابعت المتجر، يوصلك كل جديد" : "ألغيت المتابعة"); } catch (er) { toast(errText(er)); } b.disabled = false; }));
  }

  /* =====================================================================
   * PRODUCT PAGE
   * ===================================================================== */
  const vPrice = (L) => Number(L._vprice ?? L.price);
  function paintPrice(v, L) {
    const p = vPrice(L);
    const pp = v.querySelector(".mk3-price .pp"); if (pp) pp.outerHTML = piA(p, "pp");
    const bar = v.querySelector("#mk-bar .pp .pc-p"); if (bar) bar.outerHTML = piA(p);
    const bb = v.querySelector("#mk-buy");
    if (bb && !bb.disabled && !/بالخصم|عرضك/.test(bb.textContent)) bb.innerHTML = `<span class="pi-logo" aria-hidden="true">π</span>${L.kind === "service" ? "اطلب الخدمة" : "اشترِ الآن"} · ${h(piTxt(p))}`;
  }
  function variantsUi(v, L, vs, o) {
    const buy = v.querySelector(".mk-buy"); if (!buy || !vs.length) return;
    const ATTR = { size: "المقاس", color: "اللون", capacity: "السعة" };
    const keys = Object.keys(ATTR).filter((k) => vs.some((x) => x.attrs?.[k]));
    const title = keys.length ? keys.map((k) => ATTR[k]).join(" / ") : "الخيار";
    const chipOf = (x) => { const d = Number(x.priceDelta), out = x.stock <= 0; return `<button type="button" role="radio" class="mk5-vc" data-v="${h(x.id)}" aria-checked="false"${out ? ' aria-disabled="true"' : ""}><span>${h(x.label)}</span>${d ? `<small dir="ltr">${d > 0 ? "+" : "−"}${h(arN(Math.abs(d)))} π</small>` : ""}${out ? `<small class="out">نفد</small>` : ""}</button>`; };
    const html = `<fieldset class="mk5-var" id="mk5-var"><legend>${h(title)}: <b id="mk5-vl">اختر</b></legend><div class="mk5-vcs" role="radiogroup" aria-label="${h(title)}">${vs.map(chipOf).join("")}</div><p class="mk5-vn" id="mk5-vn" role="status"></p></fieldset>`;
    const anchor = buy.querySelector(".mk3-qty") || buy.querySelector("#mk-buy");
    if (anchor) anchor.insertAdjacentHTML("beforebegin", html); else buy.insertAdjacentHTML("afterbegin", html);
    const box = v.querySelector("#mk5-var"), note = box.querySelector("#mk5-vn");
    const pick = (x) => {
      L._variant = x; L._vprice = fromUnits(Math.max(1e5, units(L.price) + units(x.priceDelta)));
      box.querySelectorAll(".mk5-vc").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === x.id)));
      box.querySelector("#mk5-vl").textContent = x.label; box.classList.remove("is-err");
      note.textContent = x.stock > 0 && x.stock <= 5 ? `باقي ${cnt(x.stock)} فقط من «${x.label}»` : "";
      note.classList.toggle("low", x.stock > 0 && x.stock <= 5);
      const q = v.querySelector("#mk-qty"); if (q) { q.max = String(Math.min(99, x.stock)); if (Number(q.value) > x.stock) q.value = String(Math.max(1, x.stock)); }
      paintPrice(v, L);
    };
    box.addEventListener("click", (e) => { const b = e.target.closest(".mk5-vc"); if (!b) return; const x = vs.find((y) => y.id === b.dataset.v); if (!x) return; if (x.stock <= 0) { note.textContent = `«${x.label}» نفد، فعّل «نبّهني» ونخبرك إذا توفر`; return; } pick(x); });
    box.addEventListener("keydown", (e) => { if (!/^Arrow/.test(e.key)) return; const bs = [...box.querySelectorAll(".mk5-vc:not([aria-disabled])")]; const i = bs.indexOf(document.activeElement); if (i < 0) return; e.preventDefault(); const f = (e.key === "ArrowLeft") === rtl() ? 1 : -1; const nb = bs[(i + f + bs.length) % bs.length]; nb.focus(); nb.click(); });
    const inStock = vs.filter((x) => x.stock > 0); if (inStock.length === 1 && vs.length === 1) pick(inStock[0]);
    // buying without a choice: stop here and point at the picker (capture runs before the page's own buy handler)
    const need = (e) => { if (L._variant) return; e.preventDefault(); e.stopImmediatePropagation(); box.classList.add("is-err"); note.textContent = `اختر ${title} أولاً`; box.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "center" }); box.querySelector(".mk5-vc:not([aria-disabled])")?.focus({ preventScroll: true }); };
    v.querySelector("#mk-buy")?.addEventListener("click", need, true);
    o.need = need;
  }
  function videoUi(v, L, vid) {
    const g = v.querySelector(".mk3-gal"); if (!g || !vid) return;
    g.insertAdjacentHTML("beforeend", `<button type="button" class="mk5-vbtn" id="mk5-vbtn">${icon("play")}<span>${vid.kind === "link" ? "فيديو المنتج" : vid.processing ? "الفيديو يجهز…" : "شاهد الفيديو"}</span></button>`);
    g.querySelector("#mk5-vbtn").addEventListener("click", () => {
      if (vid.kind === "link") { if (typeof sheet === "function") { const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="mk5-vt"><h3 id="mk5-vt" tabindex="-1" class="u-m0 u-mb8">${icon("play")} فيديو المنتج</h3><p class="u-m0 u-mb8 muted">الفيديو على ${h(vid.host || "موقع خارجي")}، يفتح خارج التطبيق.</p><div class="mk-btns"><a class="btn" href="${h(vid.url)}" target="_blank" rel="noopener">افتح الفيديو</a><button type="button" class="btn ghost" id="mk5-vx">إغلاق</button></div></div>`); s.querySelector("#mk5-vx").addEventListener("click", () => closeSheet()); s.querySelector("#mk5-vt").focus(); } return; }
      const s = sheet(`<div class="mk-sheet mk5-vsh" role="dialog" aria-modal="true" aria-labelledby="mk5-vt"><h3 id="mk5-vt" tabindex="-1" class="u-m0 u-mb8">${icon("play")} فيديو «${h(L.title)}»</h3><video class="mk5-video" src="${h(safeUrl(vid.url))}"${vid.poster ? ` poster="${h(safeUrl(vid.poster))}"` : ""} controls playsinline preload="metadata"></video><div class="mk-btns"><button type="button" class="btn ghost" id="mk5-vx">إغلاق</button></div></div>`);
      s.querySelector("#mk5-vx").addEventListener("click", () => closeSheet()); s.querySelector("#mk5-vt").focus();
    });
  }
  function watchUi(v, L, x, o) {
    if (o.mine || !meId() || L.status === "removed") return;
    const buy = v.querySelector(".mk-buy"); if (!buy) return;
    const out = L.status === "sold_out" || (L.quantity != null && Number(L.quantity) <= 0);
    const lbl = (on) => (on ? `${icon("bellF")}<span>بننبهك${out ? " أول ما يتوفر" : " إذا نزل السعر أو رجع"}</span>` : `${icon("bell")}<span>${out ? "نبّهني أول ما يتوفر" : "نبّهني إذا نزل السعر"}</span>`);
    buy.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost sm mk5-watch${out ? " is-out" : ""}" id="mk5-watch" aria-pressed="${!!x.watch}">${lbl(!!x.watch)}</button>`);
    const b = v.querySelector("#mk5-watch");
    b.addEventListener("click", async () => {
      b.disabled = true; const on = b.getAttribute("aria-pressed") === "true";
      try { const r = await api("POST", `${V5}/watch/${enc(L.id)}`, on ? { price: false, stock: false } : { price: true, stock: true }); const now = !!r.watch; b.setAttribute("aria-pressed", String(now)); b.innerHTML = lbl(now); toast(now ? (out ? "تم، نبلغك أول ما يتوفر" : "تم، نبلغك إذا نزل السعر أو رجع بعد ما ينفد") : "ألغينا التنبيه"); } catch (er) { toast(errText(er)); }
      b.disabled = false;
    });
  }
  function cartUi(v, L, o) {
    if (o.mine || L.status !== "active" || L._owned) return;
    const bb = v.querySelector("#mk-buy"); if (!bb) return;
    bb.insertAdjacentHTML("afterend", `<button type="button" class="btn ghost mk5-addc" id="mk5-addc">${icon("cart")}أضف للسلة</button>`);
    const bar = v.querySelector("#mk-bar"), b2 = v.querySelector("#mk-buy2");
    if (bar && b2 && !bar.querySelector(".mk5-barc")) b2.insertAdjacentHTML("beforebegin", `<button type="button" class="btn ghost mk5-barc" id="mk5-barc" aria-label="أضف للسلة">${icon("cart")}<span class="mk5-cn" data-mk5-cn hidden></span></button>`);
    const go = (e) => {
      if (o.vs?.length && !L._variant) { o.need?.(e); return; }
      const q = Math.max(1, parseInt(v.querySelector("#mk-qty")?.value || "1", 10) || 1);
      addToCart(L, L._variant, q, e.currentTarget);
    };
    v.querySelector("#mk5-addc").addEventListener("click", go); v.querySelector("#mk5-barc")?.addEventListener("click", go);
    loadCount(); paintCount();
  }
  function liveViewers(v, n) {
    const anchor = v.querySelector(".mk-low") || v.querySelector(".mk3-price"); if (!anchor) return;
    v.querySelector("#mk5-live")?.remove();
    if (n >= 2) anchor.insertAdjacentHTML("afterend", `<p class="mk5-live" id="mk5-live" role="note">${icon("eye")}<span>${cnt(n)} ${n <= 10 ? "أشخاص" : "شخص"} يشاهدونه الآن</span></p>`);
  }
  function dockAssistant(v) {
    const bar = v.querySelector("#mk-bar"), fab = document.getElementById("pl-fab");
    document.body.classList.toggle("mk5-hasbar", !!bar);
    if (!bar || !fab || fab.hidden || bar.querySelector(".mk5-ai")) return;
    bar.insertAdjacentHTML("afterbegin", `<button type="button" class="mk5-ai" id="mk5-ai" aria-label="مساعد بلس">${icon("sparkle")}</button>`);
    bar.querySelector("#mk5-ai").addEventListener("click", () => document.getElementById("pl-fab")?.click());
  }
  addEventListener("hashchange", () => { if (!/^#\/market\/item\//.test(location.hash)) document.body.classList.remove("mk5-hasbar"); });

  /* ---------- reviews of this product: photos, verified, filters ---------- */
  function reviewsUi(v, L, rv, o) {
    if (!rv || !rv.total) return;
    const sec = document.createElement("section"); sec.className = "card mk5-rv"; sec.setAttribute("aria-labelledby", "mk5-rvh");
    const prod = rv.scope === "listing";
    let f = { stars: 0, photos: false }, items = rv.items;
    const chipsHtml = () => `<div class="mk5-rf" role="group" aria-label="تصفية التقييمات"><button type="button" class="chip f" data-rf="all" aria-pressed="${!f.stars && !f.photos}">الكل (${cnt(rv.total)})</button>${rv.withPhotos ? `<button type="button" class="chip f" data-rf="ph" aria-pressed="${f.photos}">${icon("camera")}مع صور (${cnt(rv.withPhotos)})</button>` : ""}${[5, 4, 3, 2, 1].filter((s) => rv.byStar[s]).map((s) => `<button type="button" class="chip f" data-rf="${s}" aria-pressed="${f.stars === s}">${cnt(s)}★ (${cnt(rv.byStar[s])})</button>`).join("")}</div>`;
    const item = (r) => `<li class="mk5-ri"><div class="hd">${avatar(r.buyer || {})}<div class="grow"><b>${h(r.buyer?.name || "مشترٍ")}</b>${r.verified ? `<span class="mk5-vb">${icon("verified")}مشتري مؤكد</span>` : ""}<div class="mt">${stars(r.rating)}<span>${h(new Intl.DateTimeFormat("ar", { dateStyle: "medium" }).format(new Date(r.createdAt)))}</span></div></div></div>${r.text ? `<p class="tx">${h(r.text)}</p>` : ""}${r.photos.length ? `<ul class="mk5-rph" aria-label="صور من المشتري">${r.photos.map((p, i) => `<li><button type="button" data-rp="${h(r.id)}" data-i="${i}" aria-label="كبّر صورة ${cnt(i + 1)} من تقييم ${h(r.buyer?.name || "مشترٍ")}"><img src="${h(safeUrl(p.thumb || p.url))}" alt="" loading="lazy"></button></li>`).join("")}</ul>` : ""}${r.reply ? `<p class="rp"><b>ردّ البائع:</b> ${h(r.reply)}</p>` : ""}</li>`;
    const draw = () => {
      sec.innerHTML = `<h3 id="mk5-rvh" class="u-m0 u-mb8 u-t-lg">${prod ? "تقييمات المنتج" : "تقييمات المتجر"}</h3>${prod ? "" : `<p class="mk5-why u-m0 u-mb8">ما فيه تقييم لهذا المنتج بعد، هذي تقييمات منتجات المتجر الثانية.</p>`}${chipsHtml()}<ul class="mk5-rl" aria-live="polite">${items.length ? items.map(item).join("") : `<li class="muted">ما فيه تقييمات بهذي التصفية.</li>`}</ul>`;
      sec.querySelectorAll("[data-rf]").forEach((b) => b.addEventListener("click", async () => {
        const k = b.dataset.rf; f = k === "all" ? { stars: 0, photos: false } : k === "ph" ? { stars: 0, photos: !f.photos } : { stars: f.stars === Number(k) ? 0 : Number(k), photos: false };
        try { const r = await api("GET", `${V5}/listing/${enc(L.id)}/reviews?${f.stars ? "stars=" + f.stars : ""}${f.photos ? "&photos=1" : ""}`); items = r.items; } catch (er) { toast(errText(er)); return; }
        if (o.live()) { draw(); sec.querySelector(`[data-rf="${k}"]`)?.focus(); }
      }));
      sec.querySelectorAll("[data-rp]").forEach((b) => b.addEventListener("click", () => { const r = items.find((x) => x.id === b.dataset.rp); if (r) window.MPMarket.lightbox(r.photos.map((p) => ({ url: p.url, alt: `صورة من ${r.buyer?.name || "مشترٍ"}` })), Number(b.dataset.i), L.title, b); }));
    };
    draw();
    const s1 = v.querySelector(".mk-rvs"), qa = v.querySelector("#mp-qh")?.closest("section");
    if (s1) s1.after(sec); else if (qa) qa.before(sec); else v.querySelector(".mk-desc")?.closest("section")?.after(sec);
  }
  function qaChips(v) {
    const f = v.querySelector("#mp-qf"), t = f?.querySelector("input"); if (!f || !t || v.querySelector(".mk5-qq")) return;
    f.insertAdjacentHTML("beforebegin", `<div class="mk5-qq" role="group" aria-label="أسئلة سريعة">${["وش المقاسات المتوفرة؟", "فيه ضمان؟", "كم مدة الشحن؟", "المنتج أصلي؟"].map((q) => `<button type="button" class="chip f">${q}</button>`).join("")}</div>`);
    v.querySelectorAll(".mk5-qq button").forEach((b) => b.addEventListener("click", () => { t.value = b.textContent; t.focus(); }));
    const qs = v.querySelectorAll("#mp-qs .mk-qa"), hd = v.querySelector("#mp-qh");
    if (hd && qs.length && !hd.querySelector(".mk5-qn")) hd.insertAdjacentHTML("beforeend", ` <span class="mk5-qn">(${cnt(qs.length)})</span>`);
  }
  async function item(v, L, o) {
    const x0 = api("GET", `${V5}/listing/${enc(L.id)}`).catch(() => null), view0 = api("POST", `${V5}/listing/${enc(L.id)}/view`).catch(() => null);
    const x = await x0; if (!o.live() || !x) return;
    o.vs = x.variants || [];
    if (!o.mine) variantsUi(v, L, o.vs, o);
    videoUi(v, L, x.video);
    cartUi(v, L, o);
    watchUi(v, L, x, o);
    dockAssistant(v);
    view0.then((r) => { if (o.live() && r) liveViewers(v, r.watching || 0); });
    if (x.watching >= 2) liveViewers(v, x.watching);
    await Promise.resolve(o.plusDone).catch(() => { });
    if (!o.live()) return;
    reviewsUi(v, L, x.reviews, o);
    qaChips(v);
    const also = x.also?.items || [];
    if (also.length && !v.querySelector("#mk5-also")) {
      const html = `<div id="mk5-also">${rail("mk5-alh", x.also.source === "co" ? "يُشترى معه غالباً" : "قد يناسبك معه", also.slice(0, 8), "", x.also.source === "co" ? "من طلبات مشترين اشتروا هذا المنتج" : "")}</div>`;
      const at = v.querySelector("#mk4-more") || v.querySelector(".mk3-when"); if (at) at.insertAdjacentHTML("beforebegin", html);
    }
    // a lifted mk-low («باقي N فقط») shows after the variants note for the whole listing; with variants the per-option note says it
    if (o.vs.length) v.querySelector(".mk-low")?.remove();
  }

  /* ---------- pinch / double-tap zoom in the full-screen viewer (called by market-ui lightbox) ---------- */
  function zoom(lb, img) {
    let s = 1, tx = 0, ty = 0; const pts = new Map(); let d0 = 0, s0 = 1, last = 0, p0 = null;
    const apply = () => { img.style.transform = s > 1 ? `translate(${tx}px,${ty}px) scale(${s})` : ""; lb.dataset.zoom = s > 1 ? "1" : ""; zb.setAttribute("aria-pressed", String(s > 1)); zb.innerHTML = icon(s > 1 ? "zoomOut" : "zoomIn"); zb.setAttribute("aria-label", s > 1 ? "صغّر الصورة" : "كبّر الصورة"); };
    const clamp = () => { s = Math.max(1, Math.min(4, s)); if (s === 1) { tx = 0; ty = 0; } const r = img.getBoundingClientRect(), mx = Math.max(0, (r.width - innerWidth) / 2 + 40), my = Math.max(0, (r.height - innerHeight) / 2 + 40); tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty)); };
    lb.insertAdjacentHTML("beforeend", `<button type="button" class="mk5-zb" id="mk5-zb" aria-pressed="false" aria-label="كبّر الصورة">${icon("zoomIn")}</button>`);
    const zb = lb.querySelector("#mk5-zb");
    zb.addEventListener("click", (e) => { e.stopPropagation(); s = s > 1 ? 1 : 2.5; clamp(); apply(); });
    img.style.touchAction = "none";
    img.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); img.setPointerCapture?.(e.pointerId); if (pts.size === 2) { const [a, b] = [...pts.values()]; d0 = Math.hypot(a.x - b.x, a.y - b.y); s0 = s; } else p0 = { x: e.clientX - tx, y: e.clientY - ty }; if (s > 1 || pts.size === 2) e.stopPropagation(); });
    img.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; s = s0 * (Math.hypot(a.x - b.x, a.y - b.y) / (d0 || 1)); clamp(); apply(); }
      else if (s > 1 && p0) { tx = e.clientX - p0.x; ty = e.clientY - p0.y; clamp(); apply(); }
    });
    const up = (e) => {
      const was = pts.size; pts.delete(e.pointerId); if (s > 1 || was === 2) e.stopPropagation();
      if (was === 1 && e.type === "pointerup") { const t = Date.now(); if (t - last < 300) { if (s > 1) s = 1; else { s = 2.5; const r = img.getBoundingClientRect(); tx = (r.left + r.width / 2 - e.clientX) * 1.5; ty = (r.top + r.height / 2 - e.clientY) * 1.5; } clamp(); apply(); last = 0; } else last = t; }
    };
    img.addEventListener("pointerup", up); img.addEventListener("pointercancel", up);
    img.addEventListener("click", (e) => e.stopPropagation());
    img.addEventListener("wheel", (e) => { e.preventDefault(); s *= e.deltaY < 0 ? 1.15 : 0.87; clamp(); apply(); }, { passive: false });
    lb.addEventListener("keydown", (e) => { if (e.key === "+" || e.key === "=") { s += 0.5; clamp(); apply(); } else if (e.key === "-") { s -= 0.5; clamp(); apply(); } });
    new MutationObserver(() => { s = 1; tx = 0; ty = 0; apply(); }).observe(img, { attributes: true, attributeFilter: ["src"] });
  }

  /* =====================================================================
   * ADD / EDIT PRODUCT: options + video
   * ===================================================================== */
  function form(v, L, frm, edit) {
    o5.afterSave = null;
    const sec2 = v.querySelector("#mk-s2")?.closest("section"), imgsF = v.querySelector("#mk-w-images"); if (!sec2 || !imgsF) return;
    const st = { rows: [], dirty: false, had: false, video: null, vDirty: false, up: 0 };
    sec2.insertAdjacentHTML("afterend", `<section class="mk-sec mk5-ved" id="mk5-ved" aria-labelledby="mk5-vh"><h3 id="mk5-vh">${icon("layers")}الخيارات (اختياري)</h3>
      <p class="mk-hint u-m0">مقاسات أو ألوان أو سعات بكمية لكل خيار، وفرق سعر إن احتجت. المشتري يختار قبل الشراء.</p>
      <ul class="mk5-vrows" id="mk5-vrows" aria-label="الخيارات"></ul><p class="mk-ferr" id="mk5-ve" role="alert"></p>
      <div class="mk5-vadd"><button type="button" class="btn ghost sm" id="mk5-vplus">${icon("plus")}أضف خياراً</button><button type="button" class="btn ghost sm" data-pre="size">مقاسات S–XL</button><button type="button" class="btn ghost sm" data-pre="color">ألوان</button><button type="button" class="btn ghost sm" data-pre="cap">سعات</button></div></section>`);
    imgsF.insertAdjacentHTML("afterend", `<fieldset class="mk-sec mk-f mk5-vid" id="mk5-vid"><legend>${icon("play")}فيديو قصير (اختياري)</legend>
      <div id="mk5-vprev"></div><div class="mk5-vsrc"><label class="mk-add mk5-vup"><input type="file" id="mk5-vfile" accept="video/mp4,video/webm,video/quicktime"><span class="mk-add-ic" aria-hidden="true">${icon("film")}</span><span><b>ارفع فيديو</b><small>MP4 أو WebM، حتى 25 ميجابايت (نص دقيقة يكفي)</small></span></label>
      <label class="mk-f"><span>أو رابط فيديو (https)</span><input type="url" id="mk5-vurl" dir="ltr" maxlength="400" placeholder="https://youtu.be/…" inputmode="url"></label></div><p class="mk-ferr" id="mk5-vfe" role="alert"></p></fieldset>`);
    const rowsEl = v.querySelector("#mk5-vrows"), qty = v.querySelector("#mk-quantity"), err = v.querySelector("#mk5-ve");
    const sync = () => { const on = st.rows.length > 0; if (qty) { qty.readOnly = on; if (on) qty.value = String(st.rows.reduce((s, r) => s + (parseInt(r.stock, 10) || 0), 0)); } v.querySelector("#mk-qh") && on && (v.querySelector("#mk-qh").textContent = "الكمية = مجموع كميات الخيارات."); };
    const row = (r, i) => `<li class="mk5-vr" data-r="${i}"><div class="mk5-vf"><label><span>المقاس</span><input data-k="size" maxlength="24" value="${h(r.size || "")}"${i ? "" : ' placeholder="M"'}></label><label><span>اللون</span><input data-k="color" maxlength="24" value="${h(r.color || "")}"${i ? "" : ' placeholder="أسود"'}></label><label><span>السعة</span><input data-k="capacity" maxlength="24" value="${h(r.capacity || "")}"${i ? "" : ' placeholder="128GB"'}></label>
      <label><span>الكمية</span><input data-k="stock" type="number" min="0" step="1" inputmode="numeric" dir="ltr" value="${h(r.stock ?? "")}" required></label><label><span>فرق السعر π</span><input data-k="delta" type="number" step="any" inputmode="decimal" dir="ltr" value="${h(r.delta || "")}"${i ? "" : ' placeholder="0"'}></label></div>
      <button type="button" class="mk5-vx" data-del="${i}" aria-label="احذف الخيار ${cnt(i + 1)}">${icon("trash")}</button></li>`;
    const draw = () => { rowsEl.innerHTML = st.rows.map(row).join(""); sync(); };
    rowsEl.addEventListener("input", (e) => { const li = e.target.closest("[data-r]"), k = e.target.dataset.k; if (!li || !k) return; st.rows[Number(li.dataset.r)][k] = e.target.value; st.dirty = true; if (k === "stock") sync(); });
    rowsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (!b) return; st.rows.splice(Number(b.dataset.del), 1); st.dirty = true; draw(); (rowsEl.querySelector("[data-del]") || v.querySelector("#mk5-vplus")).focus(); });
    v.querySelector("#mk5-vplus").addEventListener("click", () => { st.rows.push({ stock: "1" }); st.dirty = true; draw(); rowsEl.querySelector(".mk5-vr:last-child input")?.focus(); });
    v.querySelectorAll("[data-pre]").forEach((b) => b.addEventListener("click", () => { const P = { size: ["S", "M", "L", "XL"].map((s) => ({ size: s, stock: "1" })), color: ["أسود", "أبيض"].map((c) => ({ color: c, stock: "1" })), cap: ["64GB", "128GB"].map((c) => ({ capacity: c, stock: "1" })) }[b.dataset.pre]; st.rows.push(...P); st.dirty = true; draw(); }));
    const kindSync = () => { const svc = frm.querySelector("input[name=kind]:checked")?.value === "service"; v.querySelector("#mk5-ved").hidden = svc; };
    frm.querySelectorAll("input[name=kind]").forEach((r) => r.addEventListener("change", kindSync)); kindSync();
    // video
    const vprev = v.querySelector("#mk5-vprev"), vfe = v.querySelector("#mk5-vfe"), vurl = v.querySelector("#mk5-vurl");
    const drawVid = () => { const x = st.video; vprev.innerHTML = x ? `<div class="mk5-vp">${x.kind === "upload" ? `<video src="${h(safeUrl(x.url))}" controls playsinline preload="metadata"></video>` : `<span class="mk5-vl">${icon("link")}<span dir="ltr">${h(x.url)}</span></span>`}<button type="button" class="btn ghost sm" id="mk5-vrm">${icon("trash")}أزل الفيديو</button></div>` : ""; vprev.querySelector("#mk5-vrm")?.addEventListener("click", () => { st.video = null; st.vDirty = true; vurl.value = ""; drawVid(); }); };
    v.querySelector("#mk5-vfile").addEventListener("change", async (e) => {
      const f = e.target.files[0]; e.target.value = ""; vfe.textContent = ""; if (!f) return;
      if (!/^video\//.test(f.type)) { vfe.textContent = "اختر ملف فيديو"; return; }
      if (f.size > 25 * 1024 * 1024) { vfe.textContent = `الفيديو ${(f.size / 1048576).toFixed(0)} ميجابايت، الحد 25. قصّه أو اختر رابطاً`; return; }
      st.up++; vprev.innerHTML = `<p class="mk-hint" role="status">جارٍ رفع الفيديو…</p>`;
      try { const m = (await api("POST", "/api/media", null, f)).media; st.video = { kind: "upload", mediaId: m.id, url: m.url }; st.vDirty = true; vurl.value = ""; } catch (er) { vfe.textContent = `تعذّر الرفع: ${errText(er)}`; }
      st.up--; drawVid();
    });
    vurl.addEventListener("change", () => { const u = vurl.value.trim(); vfe.textContent = ""; if (!u) { if (st.video?.kind === "link") { st.video = null; st.vDirty = true; drawVid(); } return; } if (!/^https:\/\//i.test(u)) { vfe.textContent = "الرابط يبدأ بـ https://"; return; } st.video = { kind: "link", url: u }; st.vDirty = true; drawVid(); });
    // load what the listing already has
    if (edit && L.id) api("GET", `${V5}/listing/${enc(L.id)}`).then((x) => {
      if (!frm.isConnected) return;
      st.rows = (x.variants || []).map((y) => ({ id: y.id, size: y.attrs?.size || "", color: y.attrs?.color || "", capacity: y.attrs?.capacity || "", stock: String(y.stock), delta: Number(y.priceDelta) ? String(Number(y.priceDelta)) : "", label: y.attrs && Object.keys(y.attrs).length ? "" : y.label }));
      st.had = st.rows.length > 0; draw();
      if (x.video) { st.video = x.video; if (x.video.kind === "link") vurl.value = x.video.url; drawVid(); }
    }).catch(() => { });
    // check the options before the page's own submit (capture)
    frm.addEventListener("submit", (e) => {
      err.textContent = "";
      if (st.up) { e.preventDefault(); e.stopImmediatePropagation(); vfe.textContent = "انتظر حتى يكتمل رفع الفيديو"; return; }
      const svc = frm.querySelector("input[name=kind]:checked")?.value === "service"; if (svc) return;
      const seen = new Set(), price = Number(v.querySelector("#mk-price")?.value);
      for (const [i, r] of st.rows.entries()) {
        const lbl = [r.size, r.color, r.capacity].map((x) => (x || "").trim()).filter(Boolean).join(" · ") || r.label || "";
        const s = Number(r.stock), d = r.delta === "" || r.delta == null ? 0 : Number(r.delta);
        const bad = !lbl ? `الخيار ${cnt(i + 1)}: اكتب المقاس أو اللون أو السعة` : seen.has(lbl) ? `الخيار «${lbl}» مكرر` : !Number.isInteger(s) || s < 0 ? `الخيار «${lbl}»: الكمية عدد صحيح 0 أو أكثر` : !Number.isFinite(d) || (Number.isFinite(price) && price + d < 0.01) ? `الخيار «${lbl}»: فرق السعر يخلي السعر أقل من 0.01` : "";
        if (bad) { e.preventDefault(); e.stopImmediatePropagation(); err.textContent = bad; rowsEl.querySelectorAll(".mk5-vr")[i]?.querySelector("input")?.focus(); return; }
        seen.add(lbl);
      }
      sync();
    }, true);
    o5.afterSave = async (lid) => {
      const errs = [];
      if (st.dirty || (st.had && !st.rows.length)) {
        try { await api("PUT", `${V5}/listing/${enc(lid)}/variants`, { variants: st.rows.map((r) => ({ id: r.id, label: r.label || undefined, attrs: { size: r.size, color: r.color, capacity: r.capacity }, stock: Number(r.stock), priceDelta: r.delta === "" ? 0 : Number(r.delta) })) }); } catch (er) { errs.push("الخيارات: " + errText(er)); }
      }
      if (st.vDirty) { try { await api("PUT", `${V5}/listing/${enc(lid)}/video`, st.video ? (st.video.kind === "upload" ? { mediaId: st.video.mediaId } : { url: st.video.url }) : {}); } catch (er) { errs.push("الفيديو: " + errText(er)); } }
      if (errs.length) toast(errs.join(" · "));
    };
  }
  const o5 = {};

  /* =====================================================================
   * BUY SHEET: order summary + address quick pick (display only; the order call is the page's own)
   * ===================================================================== */
  let ADDR = null;
  const loadAddr = async (force) => { if (!meId()) return []; if (!ADDR || force) ADDR = list(await api("GET", `${V5}/addresses`).catch(() => ({ items: [] })), "items"); return ADDR; };
  const addrLine = (a) => [a.city, a.district, a.street].filter(Boolean).join("، ");
  function addrPicker(host, L, onChange, opts = {}) {
    const draw = async () => {
      const as = await loadAddr(); if (!host.isConnected) return;
      if (L._addr && !as.some((a) => a.id === L._addr)) L._addr = null;
      if (!L._addr && as.length) L._addr = (as.find((a) => a.isDefault) || as[0]).id;
      host.innerHTML = `<fieldset class="mk5-ap"><legend>${icon("mapPin")}${opts.formOnly ? "أضف عنواناً" : "عنوان الشحن"}</legend>${opts.formOnly ? "" : as.length ? `<div class="mk5-aps" role="radiogroup" aria-label="عناوينك">${as.map((a) => `<button type="button" role="radio" class="mk5-apc" data-a="${h(a.id)}" aria-checked="${a.id === L._addr}"><b>${h(a.label || a.name)}</b><small>${h(addrLine(a))}</small></button>`).join("")}</div>` : `<p class="mk-hint u-m0">ما عندك عنوان محفوظ. أضف واحداً يوصل للبائع مع الطلب (أو اتفقوا في محادثة الطلب).</p>`}
        <details class="mk5-anew"${opts.formOnly ? " open" : ""}><summary>${icon("plus")}عنوان جديد</summary><form class="mk5-af" novalidate><div class="mk5-ag"><label class="mk-f"><span>الاسم</span><input name="name" maxlength="60" required autocomplete="name"></label><label class="mk-f"><span>الجوال</span><input name="phone" maxlength="20" dir="ltr" inputmode="tel" autocomplete="tel"></label><label class="mk-f"><span>المدينة</span><input name="city" maxlength="40" required autocomplete="address-level2"></label><label class="mk-f"><span>الحي</span><input name="district" maxlength="60"></label><label class="mk-f mk5-w"><span>الشارع والمبنى</span><input name="street" maxlength="120" autocomplete="street-address"></label><label class="mk-f"><span>تسمية</span><input name="label" maxlength="20" placeholder="البيت"></label></div><p class="mk-ferr" role="alert"></p><button class="btn sm" type="submit">احفظ العنوان</button></form></details></fieldset>`;
      host.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => { L._addr = b.dataset.a; host.querySelectorAll("[data-a]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); onChange?.(); }));
      const f = host.querySelector(".mk5-af");
      f.addEventListener("submit", async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(f)); const er = f.querySelector(".mk-ferr"); er.textContent = ""; f.querySelector("button").disabled = true;
        try { const r = await api("POST", `${V5}/addresses`, fd); ADDR = list(r, "items"); L._addr = r.address.id; toast("حُفظ العنوان"); draw(); onChange?.(); } catch (x) { er.textContent = errText(x); f.querySelector("button").disabled = false; } });
    };
    return draw();
  }
  function buy(s, L, qty) {
    const sb = s.querySelector("#mk-sb"), err = s.querySelector("#mk-serr"); if (!sb || !err) return;
    const base = Number(L._base ?? L.price), unit = Number(L.price), total = Math.round(unit * qty * 1e7) / 1e7, disc = Math.round((base - unit) * qty * 1e7) / 1e7;
    const rows = [["المنتج", `${h(L.title)}${qty > 1 ? ` × ${cnt(qty)}` : ""}`], L._variant ? ["الخيار", h(L._variant.label)] : null, ["سعر القطعة", pi(base)], disc > 0 ? [L._coupon ? `كود ${h(L._coupon)}` : "خصمك", `<span class="mk5-neg">−${pi(disc)}</span>`] : null, ["الشحن", h(DELIV_SUM[L.kind === "digital" ? "digital" : L.delivery] || "حسب البائع")]].filter(Boolean);
    err.insertAdjacentHTML("beforebegin", `<dl class="mk5-sum" aria-label="ملخص الطلب">${rows.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join("")}<div class="tot"><dt>الإجمالي</dt><dd>${pi(total)}</dd></div></dl>${L.delivery === "shipping" && L.kind !== "digital" ? `<div id="mk5-bap"></div>` : ""}`);
    const ap = s.querySelector("#mk5-bap"); if (ap) addrPicker(ap, L);
  }

  /* =====================================================================
   * ORDER PAGE: variant, shipping address, review photos
   * ===================================================================== */
  function order(v, o, role) {
    const hd = v.querySelector(".mk4-oh .grow");
    if (o.variant && hd) hd.insertAdjacentHTML("beforeend", `<div class="u-t-sm mk5-ov">${icon("layers")}<span>الخيار: <b>${h(o.variant.label)}</b></span></div>`);
    const a = o.shipTo;
    if (a && role) v.querySelector(".mk-escrow")?.insertAdjacentHTML("beforebegin", `<section class="card mk5-ship" aria-labelledby="mk5-sh"><h3 id="mk5-sh" class="u-m0 u-mb6 u-t-lg">${icon("mapPin")} عنوان الشحن</h3><p class="u-m0"><b>${h(a.name)}</b>${a.label ? ` · ${h(a.label)}` : ""}</p><p class="u-m0">${h(addrLine(a))}</p>${a.notes ? `<p class="u-m0 u-t-sm muted">${h(a.notes)}</p>` : ""}${a.phone ? `<p class="u-m0 u-t-sm">${role === "seller" ? `<a href="tel:${h(a.phone.replace(/[^\d+]/g, ""))}" dir="ltr">${h(a.phone)}</a>` : `<bdi dir="ltr">${h(a.phone)}</bdi>`}</p>` : ""}</section>`);
    const rf = v.querySelector("#mk-rf"); if (!rf) return;
    const ph = []; rf._mk5ph = ph;
    rf.querySelector("button[type=submit]")?.insertAdjacentHTML("beforebegin", `<fieldset class="mk5-rup"><legend>${icon("camera")}صور المنتج (اختياري، حتى ٤)</legend><ul class="mk5-rth" id="mk5-rth"></ul><label class="btn ghost sm mk5-rpick"><input type="file" id="mk5-rfile" accept="image/*" multiple class="mk-sr">${icon("plus")}أضف صور</label><p class="mk-ferr" id="mk5-rpe" role="alert"></p></fieldset>`);
    const th = rf.querySelector("#mk5-rth"), pe = rf.querySelector("#mk5-rpe");
    const draw = () => { th.innerHTML = ph.map((p, i) => `<li>${p.url ? `<img src="${h(safeUrl(p.url))}" alt="صورة ${cnt(i + 1)}">` : `<span class="mk-up">…</span>`}<button type="button" data-x="${i}" aria-label="احذف الصورة ${cnt(i + 1)}">${icon("x")}</button></li>`).join(""); rf.querySelector(".mk5-rpick").hidden = ph.length >= 4; };
    th.addEventListener("click", (e) => { const b = e.target.closest("[data-x]"); if (b) { ph.splice(Number(b.dataset.x), 1); draw(); } });
    rf.querySelector("#mk5-rfile").addEventListener("change", async (e) => {
      const fs = [...e.target.files].filter((f) => /^image\//.test(f.type)).slice(0, 4 - ph.length); e.target.value = ""; pe.textContent = "";
      for (const f of fs) { const slot = { id: null, url: null }; ph.push(slot); draw(); try { const m = (await api("POST", "/api/media", null, f)).media; slot.id = m.id; slot.url = m.thumb || m.url; } catch (er) { ph.splice(ph.indexOf(slot), 1); pe.textContent = errText(er); } draw(); }
    });
  }
  async function reviewPhotos(rf, r) {
    const ids = (rf?._mk5ph || []).map((p) => p.id).filter(Boolean), rid = r?.review?.id;
    if (!ids.length || !rid) return;
    try { await api("POST", `${V5}/reviews/${enc(rid)}/photos`, { media: ids }); } catch (er) { toast("نُشر التقييم، والصور ما انحفظت: " + errText(er)); }
  }

  /* =====================================================================
   * CART #/market/cart
   * ===================================================================== */
  const CART = { coupons: {} }; // per seller: { code, percent }
  async function cartView() {
    const v = view, token = begin(), alive = () => live(token);
    const top = `<header class="mk3-top"><h2 id="mk-h" tabindex="-1">${icon("cart")}السلة</h2></header>${subnav("")}`;
    v.innerHTML = `<div class="wrap mk-page mk3 mk5-cart">${top}<div class="mk4-pdsk" aria-hidden="true"><span class="sk-l"></span><span class="sk-l s"></span><span class="sk-l b"></span></div></div>`;
    focusH();
    if (!meId()) { v.querySelector(".mk4-pdsk").outerHTML = `<div class="empty mk-empty">سجّل الدخول عشان تشوف سلتك.</div>`; return; }
    let c; try { c = await api("GET", `${V5}/cart`); } catch (e) { if (alive()) v.querySelector(".mk4-pdsk").outerHTML = `<div class="card mk-errbox" role="alert">${h(errText(e))}</div>`; return; }
    if (!alive()) return;
    cartCount = c.count; paintCount();
    const host = v.querySelector(".mk5-cart");
    if (!c.groups.length) { host.querySelector(".mk4-pdsk").outerHTML = `<div class="empty mk-empty mk4-none mk5-empty" role="status"><span class="mk5-eic" aria-hidden="true">${icon("cart")}</span><span class="empty-t">سلتك فاضية</span><span class="empty-x">أضف منتجات من متاجر مختلفة، وادفع كل منتج بضمان المنصة.</span><a class="btn" href="#/market">تصفّح السوق</a></div>`; return; }
    const ship = c.groups.some((g) => g.shipping);
    const L0 = { _addr: CART.addr || null };
    const disc = (g) => { const cp = CART.coupons[g.seller.id]; if (!cp) return 0; return g.items.filter((x) => x.ok).reduce((s, x) => s + (units(x.unit) - Math.max(1e5, Math.round((units(x.unit) * (100 - cp.percent)) / 100))) * x.qty, 0); };
    const line = (x, g) => { const c1 = x.listing, im = imgOf(c1), src = safeUrl(im?.thumb || im?.url), k = `${c1.id}|${x.variant?.id || ""}`; return `<li class="mk5-ci${x.ok ? "" : " is-off"}" data-k="${h(k)}"><a class="th" href="#/market/item/${enc(c1.id)}" tabindex="-1" aria-hidden="true">${src ? `<img src="${h(src)}" alt="" loading="lazy">` : cover(c1)}</a>
      <div class="bd"><a class="tt" href="#/market/item/${enc(c1.id)}">${h(c1.title)}</a>${x.variant ? `<span class="vr">${h(x.variant.label)}</span>` : ""}${x.ok ? "" : `<span class="off" role="note">${icon("alert")}غير متاح الآن</span>`}<div class="rw">${piA(x.unit)}${x.kind === "digital" ? `<span class="mk5-q1">قطعة وحدة</span>` : `<div class="mk5-qs" role="group" aria-label="الكمية: ${h(c1.title)}"><button type="button" data-q="-1" aria-label="أنقص الكمية"${x.qty <= 1 ? " disabled" : ""}>${icon("minus")}</button><output aria-live="polite">${cnt(x.qty)}</output><button type="button" data-q="1" aria-label="زد الكمية"${x.qty >= x.stock ? " disabled" : ""}>${icon("plus")}</button></div>`}</div></div>
      <button type="button" class="mk5-rm" data-rm aria-label="احذف ${h(c1.title)} من السلة">${icon("trash")}</button></li>`; };
    const group = (g) => { const cp = CART.coupons[g.seller.id], d = disc(g); return `<section class="card mk5-cg" data-s="${h(g.seller.id)}" aria-label="متجر ${h(g.seller.name || g.seller.handle)}"><header>${avatar(g.seller)}<a class="nm" href="#/market/seller/${enc(g.seller.handle)}">${h(g.seller.name || g.seller.handle)}</a><span class="muted">${cnt(g.items.length)} ${g.items.length === 1 ? "منتج" : "منتجات"}</span></header>
      <ul class="mk5-cl">${g.items.map((x) => line(x, g)).join("")}</ul>
      <div class="mk5-cgf">${cp ? `<p class="mk-offer-ok u-m0" role="status">${icon("check")} كود ${h(cp.code)}: خصم ${cnt(cp.percent)}٪ <button type="button" class="btn ghost sm" data-cpx>إزالة</button></p>` : `<details class="st-cpf"><summary>${icon("ticket")}كود خصم من هذا المتجر؟</summary><form class="mk-ansf" data-cpf novalidate><label class="mk-sr" for="mk5-cp-${h(g.seller.id)}">كود الخصم</label><input type="text" id="mk5-cp-${h(g.seller.id)}" maxlength="16" dir="ltr" autocapitalize="characters" placeholder="WELCOME10"><button class="btn sm" type="submit">طبّق</button></form><p class="mk-ferr" role="alert"></p></details>`}
      <p class="mk5-cgt"><span>المجموع</span>${d ? `<s>${h(arN(g.subtotal))}</s>` : ""}${piA(fromUnits(units(g.subtotal) - d))}</p></div></section>`; };
    const draw = () => {
      const tot = c.groups.reduce((s, g) => s + units(g.subtotal) - disc(g), 0), dsum = c.groups.reduce((s, g) => s + disc(g), 0), n = c.groups.reduce((s, g) => s + g.items.filter((x) => x.ok).length, 0);
      const anyShip = c.groups.some((g) => g.items.some((x) => x.ok && x.delivery === "shipping")), anyDig = c.groups.some((g) => g.items.some((x) => x.ok && x.kind === "digital"));
      host.innerHTML = `${top}<p class="mk5-why">${cnt(c.count)} ${c.count === 1 ? "قطعة" : "قطع"} من ${cnt(c.groups.length)} ${c.groups.length === 1 ? "متجر" : "متاجر"}</p>${c.groups.map(group).join("")}
        ${ship ? `<div id="mk5-cap" class="card"></div>` : ""}
        <section class="card mk5-csum" aria-labelledby="mk5-csh"><h3 id="mk5-csh" class="u-m0 u-mb8 u-t-lg">ملخص الطلب</h3><dl class="mk5-sum"><div><dt>المنتجات (${cnt(n)})</dt><dd>${pi(fromUnits(tot + dsum))}</dd></div>${dsum ? `<div><dt>أكواد الخصم</dt><dd><span class="mk5-neg">−${pi(fromUnits(dsum))}</span></dd></div>` : ""}<div><dt>الشحن</dt><dd>${anyShip ? "يتفق عليه كل بائع معك" : anyDig ? "تسليم فوري" : "استلام / في الموقع"}</dd></div><div class="tot"><dt>الإجمالي</dt><dd>${pi(fromUnits(tot))}</dd></div></dl>
          <p class="mk-hint u-m0">${icon("shield")} كل منتج يُدفع بعملية Pi مستقلة (${cnt(n)} ${n === 1 ? "عملية" : "عمليات"})، ومبلغه محفوظ بالضمان حتى تستلم.</p>
          <button type="button" class="pi-btn mk5-pay" id="mk5-pay"${n ? "" : " disabled"}><span class="pi-logo" aria-hidden="true">π</span>ادفع ${h(piTxt(fromUnits(tot)))}</button><button type="button" class="btn ghost sm" id="mk5-clr">${icon("trash")}أفرغ السلة</button></section>`;
      wire(); if (ship) addrPicker(host.querySelector("#mk5-cap"), L0, () => { CART.addr = L0._addr; });
    };
    const reload = async () => { try { c = await api("GET", `${V5}/cart`); cartCount = c.count; paintCount(); } catch (er) { toast(errText(er)); } if (!alive()) return; if (!c.groups.length) return cartView(); draw(); };
    function wire() {
      host.querySelectorAll(".mk5-ci").forEach((li) => {
        const [lid, vid] = li.dataset.k.split("|"), x = c.groups.flatMap((g) => g.items).find((y) => y.listing.id === lid && (y.variant?.id || "") === vid);
        li.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { c = await api("PATCH", `${V5}/cart`, { listingId: lid, variantId: vid || undefined, qty: x.qty + Number(b.dataset.q) }); cartCount = c.count; paintCount(); draw(); host.querySelector(`[data-k="${CSS.escape(li.dataset.k)}"] [data-q="${b.dataset.q}"]`)?.focus(); } catch (er) { toast(errText(er)); b.disabled = false; } }));
        li.querySelector("[data-rm]").addEventListener("click", async () => { try { await api("DELETE", `${V5}/cart/${enc(lid)}${vid ? "?variant=" + enc(vid) : ""}`); toast("أُزيل من السلة"); reload(); } catch (er) { toast(errText(er)); } });
      });
      host.querySelectorAll(".mk5-cg").forEach((sec) => {
        const sid = sec.dataset.s, g = c.groups.find((y) => y.seller.id === sid);
        sec.querySelector("[data-cpx]")?.addEventListener("click", () => { delete CART.coupons[sid]; draw(); });
        sec.querySelector("[data-cpf]")?.addEventListener("submit", async (e) => { e.preventDefault(); const f = e.currentTarget, code = f.querySelector("input").value.trim(), er = sec.querySelector(".mk-ferr"); if (!code) return; f.querySelector("button").disabled = true;
          try { const r = await api("POST", "/api/market/store/coupon", { listingId: g.items[0].listing.id, code }); CART.coupons[sid] = { code: r.code, percent: Number(r.percent) }; say("طُبّق كود الخصم"); draw(); } catch (x) { er.textContent = errText(x); f.querySelector("button").disabled = false; } });
      });
      host.querySelector("#mk5-clr")?.addEventListener("click", () => U.confirmSheet("تفريغ السلة؟", "تنشال كل المنتجات من سلتك. ما يأثر على طلباتك.", "أفرغ السلة", async () => { await api("DELETE", `${V5}/cart/*`); cartCount = 0; paintCount(); toast("أفرغنا السلة"); cartView(); }));
      host.querySelector("#mk5-pay")?.addEventListener("click", () => checkout(c, L0, reload));
    }
    draw();
  }
  /* checkout: the single-item purchase flow, once per cart line, one after the other («١ من ٣») */
  async function checkout(c, L0, done) {
    const lines = c.groups.flatMap((g) => g.items.filter((x) => x.ok).map((x) => ({ ...x, seller: g.seller, coupon: CART.coupons[g.seller.id] || null })));
    if (!lines.length) return;
    if (lines.some((x) => x.delivery === "shipping") && !L0._addr && !(await loadAddr()).length) { toast("أضف عنوان الشحن أولاً"); document.getElementById("mk5-cap")?.scrollIntoView({ block: "center" }); return; }
    if (!window.MPPi) await window.MPChunks?.load("pi").catch(() => { });
    const est = (x) => { const u = units(x.unit), d = x.coupon ? Math.max(1e5, Math.round((u * (100 - x.coupon.percent)) / 100)) : u; return fromUnits(d * x.qty); };
    const st = lines.map(() => "wait"), N = lines.length;
    const S = { wait: ["بالانتظار", ""], run: ["جارٍ الدفع…", "info"], ok: ["تم الدفع ✓", "ok"], no: ["أُلغي", ""], bad: ["تعذّر", "bad"] };
    const s = sheet(`<div class="mk-sheet mk5-co" role="dialog" aria-modal="true" aria-labelledby="mk5-cot"><h3 id="mk5-cot" tabindex="-1" class="u-m0 u-mb4">${icon("bag")} الدفع</h3><p class="u-m0 u-mb8 muted" id="mk5-cos" role="status"></p><progress id="mk5-cob" max="${N}" value="0" aria-label="تقدّم الدفع"></progress><ol class="mk5-col" id="mk5-col"></ol><p class="pi-note" id="mk5-con" role="status">جارٍ التحقق من Pi…</p><div class="mk-btns"><button type="button" class="pi-btn" id="mk5-cogo" disabled><span class="pi-logo" aria-hidden="true">π</span><span id="mk5-col2">ابدأ الدفع</span></button><button type="button" class="btn ghost" id="mk5-cox">إغلاق</button></div></div>`);
    const $ = (q) => s.querySelector(q), go = $("#mk5-cogo"), note = $("#mk5-con");
    const paint = () => {
      const k = st.filter((x) => x === "ok").length, cur = st.findIndex((x) => x === "run");
      $("#mk5-cos").textContent = cur >= 0 ? `${cnt(cur + 1)} من ${cnt(N)}: ${lines[cur].listing.title}` : k === N ? `تم دفع ${cnt(N)} من ${cnt(N)}` : `${cnt(N)} ${N === 1 ? "عملية" : "عمليات"} دفع، وحدة لكل منتج`;
      $("#mk5-cob").value = k;
      $("#mk5-col").innerHTML = lines.map((x, i) => `<li class="is-${st[i]}"><span class="n" aria-hidden="true">${cnt(i + 1)}</span><div class="grow"><b>${h(x.listing.title)}</b><small>${x.variant ? h(x.variant.label) + " · " : ""}${x.qty > 1 ? `× ${cnt(x.qty)} · ` : ""}${h(x.seller.name || x.seller.handle)}</small></div><span class="p">${pi(est(x))}</span><span class="mk-chip sbadge ${S[st[i]][1]}">${S[st[i]][0]}</span></li>`).join("");
    };
    paint(); $("#mk5-cot").focus();
    $("#mk5-cox").addEventListener("click", () => { closeSheet(); done?.(); });
    const av = window.MPPi ? await window.MPPi.availability() : { ok: false, reason: "مدفوعات Pi غير مفعّلة بعد." };
    note.textContent = av.ok ? (av.cfg?.network === "mainnet" ? "تأكد كل عملية في محفظة Pi." : "على الشبكة التجريبية (Testnet) — لا أموال حقيقية.") : av.reason || "مدفوعات Pi غير مفعّلة بعد.";
    go.disabled = !av.ok;
    let running = false;
    go.addEventListener("click", async () => {
      if (running || go.disabled) return; running = true; go.disabled = true;
      for (let i = 0; i < N; i++) {
        if (st[i] === "ok") continue;
        st[i] = "run"; paint(); note.textContent = "أكمل التأكيد في نافذة Pi…";
        const x = lines[i]; let ord = null;
        try {
          await window.MPPi.pay({ amount: est(x), memo: `السوق: ${x.listing.title}`.slice(0, 120), purpose: "market", refId: x.listing.id,
            intent: async () => { const r = await api("POST", `/api/market/listings/${enc(x.listing.id)}/order`, { qty: x.qty, ...(x.variant ? { variant: x.variant.id } : {}), ...(x.coupon ? { coupon: x.coupon.code } : {}), ...(x.delivery === "shipping" && L0._addr ? { addressId: L0._addr } : {}) }); ord = r.order; return r.intent; } });
          st[i] = "ok"; api("DELETE", `${V5}/cart/${enc(x.listing.id)}${x.variant ? "?variant=" + enc(x.variant.id) : ""}`).catch(() => { });
        } catch (e) {
          if (e?.paid && ord?.id) { st[i] = "ok"; continue; }
          st[i] = e?.cancelled ? "no" : "bad"; paint();
          note.textContent = `${e?.cancelled ? "أُلغيت عملية الدفع، ما انخصم شيء." : errText(e)} توقفنا عند ${cnt(i + 1)} من ${cnt(N)}، والباقي في سلتك.`;
          $("#mk5-col2").textContent = "أكمل الباقي"; go.disabled = false; running = false; say(note.textContent); return;
        }
        paint();
      }
      running = false; note.textContent = "تم! كل طلب له صفحة في «طلباتي» ومبلغه محفوظ بالضمان."; say("اكتمل الدفع"); cartCount = Math.max(0, (cartCount || 0) - lines.reduce((t, x) => t + x.qty, 0)); paintCount();
      go.outerHTML = `<a class="btn" href="#/market/orders">افتح «طلباتي»</a>`;
    });
  }

  /* ---------- #/market/addresses ---------- */
  async function addressesView() {
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page mk3 mk5-adr">${back("#/market/cart", "السلة")}<h2 id="mk-h" tabindex="-1">${icon("mapPin")}عناويني</h2><div id="mk5-al"><div class="skel"></div></div><div id="mk5-anw" class="card"></div></div>`;
    focusH();
    const draw = async (force) => {
      const as = await loadAddr(force); if (!live(token)) return;
      const box = v.querySelector("#mk5-al");
      box.innerHTML = as.length ? `<ul class="mk5-al">${as.map((a) => `<li class="card"><div class="grow"><b>${h(a.label || a.name)}</b>${a.isDefault ? ` <span class="mk-chip sbadge ok">الافتراضي</span>` : ""}<p class="u-m0">${h(a.name)}${a.phone ? ` · <bdi dir="ltr">${h(a.phone)}</bdi>` : ""}</p><p class="u-m0 muted">${h(addrLine(a))}</p></div><div class="mk-btns">${a.isDefault ? "" : `<button type="button" class="btn ghost sm" data-def="${h(a.id)}">اجعله الافتراضي</button>`}<button type="button" class="btn ghost sm mk-danger" data-del="${h(a.id)}">حذف</button></div></li>`).join("")}</ul>` : `<div class="empty mk-empty">ما عندك عناوين محفوظة.</div>`;
      box.querySelectorAll("[data-def]").forEach((b) => b.addEventListener("click", async () => { try { ADDR = list(await api("PATCH", `${V5}/addresses/${enc(b.dataset.def)}`, { isDefault: true }), "items"); draw(); } catch (er) { toast(errText(er)); } }));
      box.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => { try { ADDR = list(await api("DELETE", `${V5}/addresses/${enc(b.dataset.del)}`), "items"); toast("حُذف العنوان"); draw(); } catch (er) { toast(errText(er)); } }));
    };
    await draw(true);
    await addrPicker(v.querySelector("#mk5-anw"), {}, () => draw(), { formOnly: true });
  }

  /* =====================================================================
   * ADMIN #/admin/market/banners
   * ===================================================================== */
  async function adminBanners() {
    if (!DB.isAdmin) return Views.notFound();
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page mk3 mk5-adm">${back("#/admin", "الإدارة")}<h2 id="mk-h" tabindex="-1">${icon("mega")}بانرات السوق</h2><nav class="mk5-atabs"><a href="#/admin/market/disputes">نزاعات السوق</a><a href="#/admin/market/banners" aria-current="page">البانرات</a><a href="#/admin/market/returns">الاسترجاع</a></nav>
      <p class="mk-hint">تظهر أعلى صفحة السوق بالترتيب، وتتقلب كل ٥ ثوانٍ. حدّد مدة لعروض المواسم (رمضان، اليوم الوطني…) وتختفي وحدها بعد النهاية.</p><div id="mk5-bl"><div class="skel"></div></div>
      <button type="button" class="btn" id="mk5-bnew">${icon("plus")}بانر جديد</button></div>`;
    focusH();
    let data = { items: [], seasons: {} };
    const status = (b) => { const n = Date.now(); if (!b.active) return ["موقوف", ""]; if (b.startsAt && Date.parse(b.startsAt) > n) return ["مجدول", "info"]; if (b.endsAt && Date.parse(b.endsAt) <= n) return ["انتهى", ""]; return ["يظهر الآن", "ok"]; };
    const dd = (s) => (s ? new Intl.DateTimeFormat("ar", { dateStyle: "medium" }).format(new Date(s)) : "");
    const draw = () => {
      const box = v.querySelector("#mk5-bl"); if (!box) return;
      box.innerHTML = data.items.length ? `<ul class="mk5-bls">${data.items.map((b, i) => { const [t, c] = status(b); return `<li class="card" data-b="${h(b.id)}"><span class="th">${b.image ? `<img src="${h(safeUrl(b.image.thumb || b.image.url))}" alt="">` : icon("camera")}</span><div class="grow"><b>${h(b.title)}</b><span class="mk-chip sbadge ${c}">${t}</span>${b.seasonLabel ? `<span class="mk-chip sbadge">${h(b.seasonLabel)}</span>` : ""}<small>${b.startsAt || b.endsAt ? `${b.startsAt ? "من " + h(dd(b.startsAt)) : ""} ${b.endsAt ? "إلى " + h(dd(new Date(Date.parse(b.endsAt) - 1))) : ""}` : "بدون مدة"}${b.link ? ` · <span dir="ltr">${h(b.link)}</span>` : ""}</small></div>
        <div class="mk5-bact"><button type="button" class="btn ghost sm" data-mv="-1" aria-label="انقل «${h(b.title)}» للأعلى"${i ? "" : " disabled"}>${icon("arrowUp")}</button><label class="mk5-sw"><input type="checkbox" data-on${b.active ? " checked" : ""} aria-label="إظهار «${h(b.title)}»"><span aria-hidden="true"></span></label><button type="button" class="btn ghost sm" data-ed>تعديل</button><button type="button" class="btn ghost sm mk-danger" data-rm aria-label="احذف «${h(b.title)}»">${icon("trash")}</button></div></li>`; }).join("")}</ul>` : `<div class="empty mk-empty"><span class="empty-t">ما فيه بانرات</span><span class="empty-x">صفحة السوق تعرض بطاقة «الدفع بالضمان» لين تضيف بانراً.</span></div>`;
      box.querySelectorAll("[data-b]").forEach((li) => {
        const b = data.items.find((x) => x.id === li.dataset.b), i = data.items.indexOf(b);
        li.querySelector("[data-mv]")?.addEventListener("click", async () => { const ids = data.items.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; try { data = await api("POST", "/api/admin/market/banners/order", { ids }); draw(); v.querySelector(`[data-b="${CSS.escape(b.id)}"] [data-ed]`)?.focus(); } catch (er) { toast(errText(er)); } });
        li.querySelector("[data-on]").addEventListener("change", async (e) => { try { await api("PATCH", `/api/admin/market/banners/${enc(b.id)}`, { active: e.target.checked }); b.active = e.target.checked; draw(); toast(e.target.checked ? "البانر يظهر" : "أوقفنا البانر"); } catch (er) { e.target.checked = !e.target.checked; toast(errText(er)); } });
        li.querySelector("[data-ed]").addEventListener("click", () => edit(b));
        li.querySelector("[data-rm]").addEventListener("click", () => U.confirmSheet("حذف البانر؟", `«${b.title}» يختفي من صفحة السوق.`, "احذف", async () => { data = await api("DELETE", `/api/admin/market/banners/${enc(b.id)}`); draw(); toast("حُذف البانر"); }));
      });
    };
    const day10 = (s) => (s ? new Date(s).toISOString().slice(0, 10) : "");
    function edit(b) {
      const x = b || { title: "", subtitle: "", season: "", link: "#/market", active: true };
      let img = b?.imageId || null, imgUrl = b?.image?.url || null;
      const s = sheet(`<div class="mk-sheet mk5-bed" role="dialog" aria-modal="true" aria-labelledby="mk5-bet"><h3 id="mk5-bet" tabindex="-1" class="u-m0 u-mb8">${b ? "تعديل البانر" : "بانر جديد"}</h3><form id="mk5-bf" novalidate>
        <div class="mk5-bpv" id="mk5-bpv"></div><label class="btn ghost sm mk5-bimg"><input type="file" accept="image/*" id="mk5-bif" class="mk-sr">${icon("camera")}<span>${imgUrl ? "غيّر الصورة" : "ارفع صورة (عرض ٩٦٠ تقريباً)"}</span></label>
        <label class="mk-f"><span>العنوان</span><input name="title" maxlength="60" required value="${h(x.title)}"></label><label class="mk-f"><span>سطر وصفي (اختياري)</span><input name="subtitle" maxlength="120" value="${h(x.subtitle || "")}"></label>
        <div class="mk-2c"><label class="mk-f"><span>الموسم</span><select name="season">${Object.entries(data.seasons || {}).map(([k, l]) => `<option value="${k}"${k === (x.season || "") ? " selected" : ""}>${h(l || "بدون")}</option>`).join("")}</select></label><label class="mk-f"><span>الرابط</span><input name="link" dir="ltr" maxlength="300" value="${h(x.link || "")}" placeholder="#/market?cat=home"></label></div>
        <div class="mk-2c"><label class="mk-f"><span>يبدأ (اختياري)</span><input type="date" name="startsAt" value="${h(day10(x.startsAt))}" dir="ltr"></label><label class="mk-f"><span>ينتهي (اختياري)</span><input type="date" name="endsAt" value="${h(x.endsAt ? day10(Date.parse(x.endsAt) - 1) : "")}" dir="ltr"></label></div>
        <label class="mk-chk"><input type="checkbox" name="active"${x.active ? " checked" : ""}> يظهر في السوق</label><p class="mk-ferr" id="mk5-bfe" role="alert"></p>
        <div class="mk-btns"><button class="btn" type="submit">${b ? "احفظ" : "أضف البانر"}</button><button type="button" class="btn ghost" id="mk5-bx">إغلاق</button></div></form></div>`);
      const pv = () => { const f = s.querySelector("#mk5-bf"); s.querySelector("#mk5-bpv").innerHTML = `<div class="mk5-sla mk5-prev">${imgUrl ? `<img src="${h(safeUrl(imgUrl))}" alt="">` : ""}<span class="mk5-sx"><b>${h(f.title.value || "عنوان البانر")}</b>${f.subtitle.value ? `<span class="s">${h(f.subtitle.value)}</span>` : ""}<span class="go">تسوّق الآن${icon("chevL")}</span></span></div>`; };
      s.querySelector("#mk5-bf").addEventListener("input", pv); pv(); s.querySelector("#mk5-bet").focus();
      s.querySelector("#mk5-bx").addEventListener("click", () => closeSheet());
      s.querySelector("#mk5-bif").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; const er = s.querySelector("#mk5-bfe"); er.textContent = "جارٍ رفع الصورة…"; try { const m = (await api("POST", "/api/media", null, f)).media; img = m.id; imgUrl = m.url; er.textContent = ""; pv(); } catch (x2) { er.textContent = errText(x2); } });
      s.querySelector("#mk5-bf").addEventListener("submit", async (e) => {
        e.preventDefault(); const f = e.currentTarget, er = s.querySelector("#mk5-bfe"); er.textContent = "";
        const body = { title: f.title.value, subtitle: f.subtitle.value, season: f.season.value, link: f.link.value, startsAt: f.startsAt.value || null, endsAt: f.endsAt.value || null, active: f.active.checked, image: img };
        f.querySelector("[type=submit]").disabled = true;
        try { await api(b ? "PATCH" : "POST", b ? `/api/admin/market/banners/${enc(b.id)}` : "/api/admin/market/banners", body); closeSheet(); toast(b ? "حُفظ البانر" : "أُضيف البانر"); load(); } catch (x2) { er.textContent = errText(x2); f.querySelector("[type=submit]").disabled = false; }
      });
    }
    const load = async () => { try { data = await api("GET", "/api/admin/market/banners"); } catch (e) { if (live(token)) v.querySelector("#mk5-bl").innerHTML = `<div class="card mk-errbox" role="alert">${h(errText(e))}</div>`; return; } if (live(token)) draw(); };
    v.querySelector("#mk5-bnew").addEventListener("click", () => edit(null));
    load();
  }

  function route(a) {
    if (a === "cart") return cartView();
    if (a === "addresses") return addressesView();
    return Views.notFound();
  }
  if (meId()) queueMicrotask(() => loadCount());
  window.MPMarketV5 = { home, item, zoom, form, buy, order, reviewPhotos, route, adminBanners, cartBtn, loadCount, get afterSave() { return o5.afterSave; }, set afterSave(f) { o5.afterSave = f; }, version: "2.201.0" };
})();
