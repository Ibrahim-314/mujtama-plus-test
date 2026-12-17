/* =====================================================================
 * مجتمع بلس — v2.199 «لوحة البائع» (lazy "market" chunk, after market-store-ui.js). ONE seller dashboard at #/market/sell:
 *   a short header (name, open / on vacation, «شوف متجري», orders badge) and tabs الرئيسية (v2.210 «M5-3», market-m53-ui.js) ·
 *   منتجاتي (physical + digital together: search, filters, active switch, «منتج جديد») · الطلبات والعروض (sales incl. digital,
 *   price offers, digital sales + licence keys) · متجري (the v2.198 store builder: templates, AI designer, sections, coupons,
 *   vacation, FAQ/policies, replies, QR) · النمو (advisor, weekly report, sale sheets, visits, tools).
 * The old pages (#/market/store, /offers, /advisor, #/digital/sales) redirect here; their renderers draw into #sd-host.
 * REST only reads/writes what those pages already used. Arabic-only like the other market modules.
 * ===================================================================== */
(function MarketSellUI() {
  if (window.MPSell || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, cnt, day, icon, errText, errBox, chip, OST, LST, imgOf, safeUrl, cover, piA, pi, list, meId } = U;
  const TABS = [["home", "الرئيسية"], ["products", "منتجاتي"], ["orders", "الطلبات"], ["perf", "الأداء"], ["store", "متجري"], ["growth", "النمو"]]; // v2.202: + «الأداء» (market-v6-ui.js); v2.210 «M5-3»: + «الرئيسية» first (the default), the approved order and labels
  const SUBS = [["sales", "المبيعات"], ["returns", "الاسترجاع"], ["offers", "عروض الأسعار"], ["digital", "المبيعات الرقمية"]];
  const F = { kind: "", q: "" };
  const qp = () => new URLSearchParams(location.hash.split("?")[1] || "");

  async function view_() {
    const v = view, tok = (v._sd = {});
    const tab = TABS.some(([k]) => k === qp().get("tab")) ? qp().get("tab") : "home";
    document.body.classList.remove("mk-wide");
    if (!meId()) { v.innerHTML = `<div class="wrap mk-page mk3">${U.subnav("sell")}<h2 id="mk-h" tabindex="-1">بع معنا</h2><div class="empty mk-empty">سجّل الدخول عشان تفتح متجرك وتبدأ البيع.</div></div>`; return U.focusH(); }
    v.innerHTML = `<div class="wrap mk-page mk3 sd">${U.subnav("sell")}
      <header class="sd-head" id="sd-head"><span class="sd-lg" aria-hidden="true">${icon("store")}</span><div class="grow"><h2 id="mk-h" tabindex="-1">لوحة البائع</h2><span class="sd-open" id="sd-open"></span></div><a class="btn ghost sm" id="sd-view" href="#/market/sell" hidden>${icon("eye")}شوف متجري</a></header>
      <div class="sd-tabs" role="tablist" aria-label="أقسام لوحة البائع">${TABS.map(([k, l]) => `<button type="button" role="tab" id="sd-t-${k}" aria-controls="sd-panel" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}" data-sd-tab="${k}">${k === "orders" && typeof DB !== "undefined" && DB.settings?.lang === "en" ? `<span data-noi18n>Orders</span>` : l}<span class="n" data-sd-n="${k}" hidden></span></button>`).join("")}</div>
      <div id="sd-panel" role="tabpanel" aria-labelledby="sd-t-${tab}" tabindex="-1"></div></div>`;
    U.focusH();
    const live = () => v._sd === tok && /^#\/market\/sell/.test(location.hash);
    const tabs = [...v.querySelectorAll("[data-sd-tab]")];
    const pick = (k, focus) => {
      const q0 = qp(), keep = k === "orders" && q0.get("sub") ? "&sub=" + q0.get("sub") : k === "products" && q0.get("tab") === "products" && q0.get("view") === "stock" ? "&view=stock" + ["f", "log"].map((x) => (q0.get(x) ? `&${x}=${encodeURIComponent(q0.get(x))}` : "")).join("") : ""; // v2.211: a link to «المخزون» (filter / history) keeps its view
      history.replaceState(null, "", "#/market/sell?tab=" + k + keep);
      tabs.forEach((t) => { const on = t.dataset.sdTab === k; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); });
      v.querySelector("#sd-panel").setAttribute("aria-labelledby", "sd-t-" + k);
      ({ home, products, perf, orders, store, growth })[k]();
    };
    tabs.forEach((t, i) => { t.addEventListener("click", () => pick(t.dataset.sdTab)); t.addEventListener("keydown", (e) => { const d = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0; if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length].dataset.sdTab, true); } }); });
    const panel = () => v.querySelector("#sd-panel");
    /* ---- the short header (v2.210 «M5-3»): name, open / on vacation, «شوف متجري» and the orders badge, from the same ONE read the
     * «الرئيسية» tab draws (GET /api/market/v6/seller/home); the old 30-day KPIs, the store-score ring and the v4 alerts / quick
     * actions moved into that tab, so the dashboard no longer reads the first 50 orders, the score and the design on every visit ---- */
    let HR = "week";
    const homeReq = (r) => { const q = api("GET", "/api/market/v6/seller/home?range=" + r); q.catch(() => { }); return q; };
    let H0 = homeReq(HR);
    H0.then((d) => {
      if (!live()) return;
      const st = d?.store;
      if (st?.handle) { const a = v.querySelector("#sd-view"); a.href = `#/market/seller/${enc(st.handle)}`; a.hidden = false; v.querySelector("#mk-h").textContent = st.name || "لوحة البائع"; }
      const op = v.querySelector("#sd-open"); op.textContent = st?.vacation ? "المتجر في إجازة" : "المتجر مفتوح"; op.classList.toggle("off", !!st?.vacation);
      const ship = (d?.attention || []).find((x) => x.key === "ship")?.n || 0, n = v.querySelector('[data-sd-n="orders"]');
      if (ship) { n.textContent = cnt(ship); n.hidden = false; }
    }).catch(() => { });
    /* ---- الرئيسية (v2.210 «M5-3», sub-chunk "mk53") ---- */
    const m53 = () => Promise.race([Promise.all([Promise.resolve(window.MPChunks?.load?.("mk5")).catch(() => { }), Promise.resolve(window.MPChunks?.load?.("mk53")).catch(() => { })]), new Promise((r) => setTimeout(r, 2500))]);
    async function home(focusR) {
      const p = panel(), onTab = () => live() && qp().get("tab") === "home";
      await m53();
      const M = window.MPM53;
      if (!onTab()) return;
      if (M && !focusR) M.skel(p); else if (!M) p.innerHTML = `<div class="skel"></div>`;
      let d; try { d = await H0; } catch (e) { if (onTab()) { if (M) M.fail(p, e, () => { H0 = homeReq(HR); home(); }); else p.innerHTML = errBox(e); } return; }
      if (!onTab()) return;
      if (!M) { p.innerHTML = errBox(new Error("تعذّر تحميل الرئيسية")); return; }
      M.home(p, d, {
        range: (r) => { HR = r; H0 = homeReq(r); home(r); },
        share: async () => { const x = await api("GET", "/api/market/store/design").catch(() => null); if (x?.store) window.MPStore?.shareSheet?.({ seller: { handle: x.store.handle, name: x.store.name }, accent: x.store.accent, theme: x.design?.theme, tagline: x.store.tagline }); },
        store: (t) => { history.replaceState(null, "", "#/market/sell?tab=store"); tabs.forEach((x) => { const on = x.dataset.sdTab === "store"; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; }); v.querySelector("#sd-panel").setAttribute("aria-labelledby", "sd-t-store"); store(t); v.querySelector(".sd-tabs")?.scrollIntoView({ block: "start" }); },
        tab: (k) => { pick(k); v.querySelector(".sd-tabs")?.scrollIntoView({ block: "start" }); }
      });
      if (focusR) p.querySelector(`[data-m53-r="${focusR}"]`)?.focus();
    }
    /* ---- الأداء (v2.202, market-v6-ui.js) ---- */
    function perf() { const p = panel(); p.innerHTML = `<div class="skel"></div>`; U.v6((x) => x.perf(p, () => live() && qp().get("tab") === "perf")); }
    /* ---- منتجاتي ---- */
    async function products() {
      const p0 = panel(); p0.innerHTML = `<div class="skel"></div>`;
      const view = qp().get("view") === "stock" ? "stock" : "list";
      const req = view === "list" ? api("GET", "/api/me/market/listings") : null; req?.catch(() => { });
      await U.m0w?.(); // v2.209 «M5-2»: the products list lives in the "mk52" sub-chunk (loaded with the market chunks, max 2.5 s)
      const M52 = window.MPM52, M54 = window.MPM54, onTab = () => live() && qp().get("tab") === "products" && (qp().get("view") === "stock" ? "stock" : "list") === view;
      /* v2.211 «M5-4»: the List / Inventory switch at the top of «منتجاتي» (sub-chunk "mk54"; no seventh tab) */
      let p = p0;
      if (M54) {
        p0.innerHTML = `${M54.seg(view)}<div id="m54-body"></div>`; p = p0.querySelector("#m54-body");
        const go = (vw, extra = "") => { history.replaceState(null, "", `#/market/sell?tab=products${vw === "stock" ? "&view=stock" : ""}${extra}`); products(); };
        p0.querySelector(".m54-seg").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b && b.dataset.view !== view) { go(b.dataset.view); setTimeout(() => panel()?.querySelector(`[data-view="${b.dataset.view}"]`)?.focus(), 60); } });
        p0.querySelector(".m54-seg").addEventListener("keydown", (e) => { if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return; e.preventDefault(); go(view === "stock" ? "list" : "stock"); setTimeout(() => panel()?.querySelector('[role="tab"][aria-selected="true"]')?.focus(), 60); });
        if (view === "stock") {
          const lid = qp().get("log"), f = qp().get("f") || "all";
          await M54.ready();
          if (!onTab()) return;
          if (lid) return M54.log(p, lid, { back: () => go("stock", f !== "all" ? "&f=" + encodeURIComponent(f) : "") });
          M54.skel(p);
          let d; try { d = await api("GET", "/api/market/stock/inventory"); } catch (e) { if (onTab()) M54.fail(p, e, () => products()); return; }
          if (!onTab()) return;
          return M54.inventory(p, d, { filter: f, reload: () => products(), onFilter: (k) => history.replaceState(null, "", `#/market/sell?tab=products&view=stock${k !== "all" ? "&f=" + k : ""}`), log: (id) => go("stock", "&log=" + encodeURIComponent(id) + (f !== "all" ? "&f=" + encodeURIComponent(f) : "")) });
        }
      }
      if (M52 && onTab() && p.querySelector(".skel")) M52.skel(p); else if (M52 && onTab() && !p.innerHTML) M52.skel(p);
      let rows; try { rows = list(await (req || api("GET", "/api/me/market/listings")), "items", "listings"); } catch (e) { if (live()) { if (M52) M52.fail(p, e, () => products()); else p.innerHTML = errBox(e); } return; }
      if (!onTab()) return;
      if (M52) return M52.list(p, rows, { reload: () => products() });
      const by = { "": rows, physical: rows.filter((x) => x.kind !== "digital"), digital: rows.filter((x) => x.kind === "digital"), paused: rows.filter((x) => x.status !== "active") };
      p.innerHTML = `<form class="sd-tools" role="search" id="sd-sf">${icon("search")}<label class="mk-sr" for="sd-q">ابحث في منتجاتك</label><input type="search" id="sd-q" placeholder="ابحث في منتجاتك" value="${h(F.q)}" autocomplete="off"></form>
        <ul class="sd-chips" aria-label="تصفية المنتجات">${[["", "الكل", ""], ["physical", "ملموس", "box"], ["digital", "رقمي", "bolt"], ["paused", "موقوف", ""]].map(([k, l, ic]) => `<li><button type="button" class="chip f" data-sd-k="${k}" aria-pressed="${F.kind === k}">${ic ? icon(ic) : ""}${l} · ${cnt(by[k].length)}</button></li>`).join("")}</ul>
        <ul class="card sd-rows" id="sd-rows"></ul><p class="empty mk-empty mk4-none" id="sd-none" hidden>ما فيه منتجات هنا.</p>
        <div class="sd-fab"><a class="btn" href="#/market/new">${icon("plus")}منتج جديد</a></div>`;
      const draw = () => {
        const q = F.q.trim().toLowerCase(), xs = by[F.kind].filter((x) => !q || x.title.toLowerCase().includes(q));
        p.querySelector("#sd-rows").innerHTML = xs.map((L) => { const im = imgOf(L), src = safeUrl(im?.thumb || im?.url), dig = L.kind === "digital", tog = ["active", "paused"].includes(L.status);
          return `<li class="sd-row" data-sd-l="${h(L.id)}"><a class="th" href="#/market/item/${enc(L.id)}" tabindex="-1" aria-hidden="true">${src ? `<img src="${h(src)}" alt="" loading="lazy">` : cover(L)}</a><div class="tx"><a class="tt" href="#/market/item/${enc(L.id)}">${h(L.title)}</a>
            <div class="mt">${piA(L.price, "pr")}<span class="pill ${dig ? "dig" : "phy"}">${icon(dig ? "bolt" : "box")}${dig ? "رقمي" : L.kind === "service" ? "خدمة" : "ملموس"}</span>${L.status !== "active" ? chip(LST, L.status) : ""}<span>${L.quantity != null && !dig ? (L.quantity ? `متبقٍ ${cnt(L.quantity)}` : "نفدت الكمية") : L.views != null ? `${cnt(L.views)} مشاهدة` : ""}</span><a href="#/market/edit/${enc(L.id)}" class="ed">تعديل</a>${dig ? "" : `<button type="button" class="ed mk6-dup" data-mk6-dup="${h(L.id)}">نسخ</button>`}</div></div>
            <button type="button" class="sd-tg" role="switch" aria-checked="${L.status === "active"}" aria-label="نشط: ${h(L.title)}" data-sd-tg="${h(L.id)}"${tog ? "" : " disabled"}></button></li>`; }).join("");
        p.querySelector("#sd-none").hidden = xs.length > 0;
        if (!rows.length) p.querySelector("#sd-none").innerHTML = `<span class="empty-t">ما عندك منتجات بعد</span><span class="empty-x">ابدأ بمنتج ملموس أو ملف رقمي، وتظهر هنا مع حالتها ومخزونها.</span><a class="btn" href="#/market/new">أضف أول منتج</a>`;
      };
      draw();
      window.MPMarketV4?.bulk(p, rows, draw); // v2.200: bulk pause / activate
      U.v6((x) => x.bulk(p, rows, () => products())); // v2.202: bulk price / stock / delete + duplicate
      let t; p.querySelector("#sd-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { F.q = e.target.value; draw(); }, 150); });
      p.querySelector("#sd-sf").addEventListener("submit", (e) => e.preventDefault());
      p.querySelectorAll("[data-sd-k]").forEach((b) => b.addEventListener("click", () => { F.kind = b.dataset.sdK; p.querySelectorAll("[data-sd-k]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); draw(); }));
      p.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-sd-tg]"); if (!b || b.disabled) return;
        const L = rows.find((x) => x.id === b.dataset.sdTg), to = L.status === "active" ? "paused" : "active"; b.disabled = true;
        try { const r = await api("PATCH", `/api/market/listings/${enc(L.id)}`, { status: to }); L.status = (r?.listing || r)?.status || to; b.setAttribute("aria-checked", String(L.status === "active")); toast(L.status === "active" ? "المنتج نشط ويظهر في السوق" : "أوقفت المنتج مؤقتاً"); } catch (er) { toast(errText(er)); }
        b.disabled = false;
      });
    }
    /* ---- الطلبات والعروض ---- */
    async function orders() {
      const sub = SUBS.some(([k]) => k === qp().get("sub")) ? qp().get("sub") : "sales", p = panel();
      p.innerHTML = `<div class="mk3-seg sd-sub" role="radiogroup" aria-label="الطلبات والعروض">${SUBS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === sub}" data-sd-sub="${k}">${l}</button>`).join("")}</div><div id="sd-host"></div>`;
      p.querySelectorAll("[data-sd-sub]").forEach((b) => b.addEventListener("click", () => { history.replaceState(null, "", `#/market/sell?tab=orders&sub=${b.dataset.sdSub}`); orders(); }));
      const host = p.querySelector("#sd-host");
      if (sub === "offers") { view._mk = { h: location.hash }; return window.MPMarketPlus?.route("offers"); }
      if (sub === "returns") return U.v6((x) => x.returnsList(host, () => live() && qp().get("sub") === "returns"));
      host.innerHTML = `<div class="skel"></div>`;
      if (sub === "digital") {
        let d; try { d = await api("GET", "/api/me/digital/sales"); } catch (e) { if (live()) host.innerHTML = errBox(e); return; }
        if (!live()) return;
        host.innerHTML = `<div class="mk-kpis"><div><b>${cnt(d.totals.sales)}</b><small>مبيعات</small></div><div><b>${pi(d.totals.net)}</b><small>صافي</small></div><div><b>${cnt(d.totals.downloads)}</b><small>تنزيلات</small></div><div><b>${cnt(d.totals.refunds)}</b><small>استرداد</small></div></div>
          ${d.note ? `<p class="u-t-sm muted">${h(d.note)}</p>` : ""}
          <ul class="card mk-list">${(d.items || []).map((x) => `<li class="mk-row"><div class="grow"><a href="#/market/item/${enc(x.listingId)}">${h(x.title)}</a>${x.status === "blocked" ? " <small>(موقوف)</small>" : ""}<div class="u-t-sm muted">${cnt(x.sales)} مبيعات · ${pi(x.net)} · ${cnt(x.downloads)} تنزيل · ${cnt(x.refunds)} استرداد</div><div data-lic-o></div></div><div class="mk-side"><button type="button" class="btn ghost sm" data-lic="${h(x.listingId)}">التراخيص</button></div></li>`).join("") || `<li class="mk-row muted">ما عندك منتجات رقمية بعد. <a href="#/market/new?kind=digital">أضف منتجاً رقمياً</a></li>`}</ul>
          <form id="sd-vk" class="sd-vk"><label class="mk-sr" for="sd-k">تحقق من مفتاح ترخيص</label><input id="sd-k" dir="ltr" placeholder="XXXXX-XXXXX-XXXXX-XXXXX"><button class="btn ghost sm">تحقق</button></form>`;
        host.querySelectorAll("[data-lic]").forEach((b) => b.addEventListener("click", async () => { const o = b.closest(".mk-row").querySelector("[data-lic-o]"); try { const r = await api("GET", "/api/me/digital/licenses?listingId=" + enc(b.dataset.lic)); o.innerHTML = (r.items || []).map((x) => `<div class="u-t-sm"><bdi class="sd-key">${h(x.key)}</bdi> <bdi dir="ltr">@${h(x.buyer)}</bdi> · ${h(day(x.grantedAt))} · ${h(x.status)}</div>`).join("") || `<div class="u-t-sm muted">لا مفاتيح (المنتج بلا ترخيص أو لم يُبع بعد)</div>`; } catch (er) { toast(errText(er)); } }));
        host.querySelector("#sd-vk").addEventListener("submit", async (e) => { e.preventDefault(); const k = host.querySelector("#sd-k").value.trim(); if (!k) return; try { const r = await api("GET", "/api/me/digital/licenses?key=" + enc(k)); toast(r.valid ? `مفتاح صالح: ${r.title}` : "المفتاح غير صالح أو ليس لمنتجاتك"); } catch (er) { toast(errText(er)); } });
        return;
      }
      // v2.212 «M5-5»: sections + counts + search + sort + pages (sub-chunk "mk55"); the old first-50 list stays as the fallback
      const M55 = window.MPM55 || (await Promise.race([Promise.resolve(window.MPChunks?.load?.("mk55")).catch(() => { }), new Promise((r) => setTimeout(r, 2500))]), window.MPM55);
      if (M55) {
        if (!live() || qp().get("tab") !== "orders") return;
        const q0 = qp();
        return M55.sellerOrders(host, { section: q0.get("s"), q: q0.get("q"), sort: q0.get("o") }, { live: () => live() && qp().get("tab") === "orders" && (qp().get("sub") || "sales") === "sales",
          onState: (st) => history.replaceState(null, "", `#/market/sell?tab=orders&sub=sales&s=${st.section}${st.sort !== "new" ? "&o=" + st.sort : ""}${st.q ? "&q=" + encodeURIComponent(st.q) : ""}`) });
      }
      let rows; try { rows = list(await api("GET", "/api/me/market/orders?role=seller"), "items", "orders"); } catch (e) { if (live()) host.innerHTML = errBox(e); return; }
      if (!live()) return;
      host.innerHTML = rows.length ? `<ul class="card mk-list">${rows.map((o) => { const L = o.listing || {}, im = imgOf(L), src = safeUrl(im?.thumb || im?.url); return `<li class="mk-row" data-mk-o="${h(o.id)}">${src ? `<img class="mk-th" src="${h(src)}" alt="" loading="lazy">` : `<span class="mk-th" aria-hidden="true"></span>`}<div class="grow"><a href="#/market/orders/${enc(o.id)}">${h(L.title || o.title || "طلب")}</a>
        <div class="u-t-sm muted">${pi(o.total)}${o.qty > 1 ? ` · ${cnt(o.qty)} قطع` : ""}${o.buyer?.handle ? ` · <bdi dir="ltr">@${h(o.buyer.handle)}</bdi>` : ""}</div><div class="mk4-st">${L.kind === "digital" ? `<span class="pill dig">${icon("bolt")}رقمي</span>` : ""}${chip(OST, o.status)}<span class="u-t-xs muted">${h(day(o.createdAt))}</span></div></div></li>`; }).join("")}</ul>` : `<div class="empty mk-empty mk4-none"><span class="empty-t">لا مبيعات بعد</span><span class="empty-x">شارك متجرك في مجتمعاتك عشان يوصلك أول طلب.</span></div>`;
    }
    /* ---- متجري: the store builder ---- */
    function store(t) { panel().innerHTML = `<div id="sd-host"></div><div id="mk6-sp"></div>`; view._mk = { h: location.hash }; U.v6((x) => x.storeProfile(panel().querySelector("#mk6-sp"))); return window.MPStore?.editor(t); } // v2.202: + story and short link
    /* ---- النمو ---- */
    async function growth() {
      const p = panel();
      p.innerHTML = `<section class="sd-ghero"><span class="k">${icon("sparkle")}المستشار</span><h3>ارفع مبيعاتك هذا الأسبوع</h3><p>نصائح من زيارات متجرك وتقييماتك، وأدوات تشتغل بضغطة.</p></section>
        <ul class="sd-gg">${[["store:design", "palette", "المصمم الذكي", "قالب وألوان وغلاف لمتجرك بضغطة", "g1"], ["store:content", "ticket", "الكوبونات والإجازة", "أكواد خصم لمتابعينك، ووضع الإجازة", "g2"], ["store:sections", "layers", "المجموعات والأقسام", "رتّب متجرك واعرض مجموعاتك", "g3"], ["share", "share", "شارك متجرك", "رابط ورمز QR للمجتمعات", "g4"]].map(([go, ic, t, d, c]) => `<li><button type="button" class="sd-gt ${c}" data-sd-go="${go}"><span class="ib" aria-hidden="true">${icon(ic)}</span><b>${t}</b><small>${d}</small></button></li>`).join("")}</ul>
        <section class="card sd-chart" id="sd-vis" aria-label="زيارات المتجر"><div class="skel sm"></div></section><div id="sd-host"></div>`;
      p.querySelectorAll("[data-sd-go]").forEach((b) => b.addEventListener("click", async () => {
        const g = b.dataset.sdGo;
        if (g === "share") { const d = await api("GET", "/api/market/store/design").catch(() => null); if (d?.store) window.MPStore?.shareSheet({ seller: { handle: d.store.handle, name: d.store.name }, accent: d.store.accent, theme: d.design?.theme, tagline: d.store.tagline }); return; }
        history.replaceState(null, "", "#/market/sell?tab=store"); tabs.forEach((x) => { const on = x.dataset.sdTab === "store"; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; }); store(g.split(":")[1]);
      }));
      view._mk = { h: location.hash }; window.MPMarket.advisor();
      const st = await api("GET", "/api/market/store/stats").catch(() => null), box = p.querySelector("#sd-vis");
      if (!box?.isConnected) return;
      if (!st) { box.remove(); return; }
      const wk = st.daily.slice(-7), mx = Math.max(1, ...wk.map((x) => x.views)), W = ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
      box.innerHTML = `<div class="hd"><b>الزيارات</b><span>آخر ٧ أيام · ${cnt(st.views.week)} زيارة · ${cnt(st.followers)} متابع</span></div><ol class="sd-bars">${wk.map((x) => `<li><i class="${x.views === mx && x.views ? "hi" : ""}" data-h="${Math.round((x.views / mx) * 10)}"></i><span>${W[new Date(x.day + "T12:00:00").getDay()]}</span><span class="mk-sr">${cnt(x.views)} زيارة</span></li>`).join("")}</ol>`;
    }
    pick(tab);
  }
  window.MPSell = { view: view_ };
  if (/^#\/market\/sell/.test(location.hash) && typeof DB !== "undefined" && DB.onboarded) route();
})();
