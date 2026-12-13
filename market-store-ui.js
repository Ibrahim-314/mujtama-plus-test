/* =====================================================================
 * مجتمع بلس — v2.198 «متجري العالمي» UI (lazy "market" chunk, after market-plus-ui.js; REST: /api/market/store/*).
 * #/market/seller/:handle  the storefront: cover + logo + trust strip + badges, announcement bar, vacation notice, sections in the
 *   seller's order (featured, offers + store coupons with countdown, collections, all products with in-store search + category
 *   filter, reviews, FAQ, policies, about), follow / share (QR card) / «اسأل المتجر» (visitor assistant). 3 templates (v2.199) that change
 *   the layout, cards and cover, not only the colour: أنيق · جريء · هادئ · تقني · تراثي · بسيط (styles: market.css «st-»).
 * #/market/store  the store builder: score /100 + fixes, visits, tabs (التصميم / الأقسام / المحتوى / الردود الجاهزة), theme picker
 *   with swatches, live phone preview, AI designer (3 proposals, edit by a short command, content), share card with QR.
 * Item page: vacation notice (buy disabled) and «عندك كود خصم؟» (validated by the server, sent with the order). Arabic-only like market-ui.
 * ===================================================================== */
(function MarketStoreUI() {
  if (window.MPStore || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, pi, piTxt, cnt, day, icon, card, stars, errText, back, begin, live, focusH, errBox, CAT, safeUrl, meId, say } = U;
  const ST = "/api/market/store";
  /* v2.199: 3 professional templates on one shared base (store styles «st-» in market.css); the 6 v2.198 themes map to the nearest one */
  const TH = [["classic", "كلاسيك", "غلاف كبير، أقسام وتصنيفات، متجر متكامل"], ["gallery", "معرض", "الصور أولاً بلمسة دافئة ويدوية"], ["boutique", "بوتيك", "فخامة هادئة ومساحات واسعة"]];
  const LEG = { elegant: "boutique", minimal: "boutique", heritage: "gallery", calm: "gallery", bold: "classic", tech: "classic" };
  const tpl = (t) => (TH.some(([k]) => k === t) ? t : LEG[t] || "classic");
  const THN = Object.fromEntries(TH.map(([k, l]) => [k, l]));
  const ACC = [["violet", "بنفسجي"], ["teal", "فيروزي"], ["amber", "كهرماني"], ["rose", "وردي"], ["blue", "أزرق"], ["green", "أخضر"]];
  const SEC = { featured: "المنتجات المميزة", offers: "العروض", collections: "المجموعات", products: "كل المنتجات", reviews: "التقييمات", faq: "الأسئلة الشائعة", policies: "السياسات", about: "عن المتجر" };
  const BADGE_IC = { trusted: "shield", fastReply: "comment", fastShip: "clock" };
  const left = (iso) => { const ms = new Date(iso) - Date.now(); if (!(ms > 0)) return "انتهى"; const hr = Math.floor(ms / 36e5); return hr >= 24 ? `${cnt(Math.floor(hr / 24))} يوم و${cnt(hr % 24)} ساعة` : hr >= 1 ? `${cnt(hr)} ساعة و${cnt(Math.floor((ms % 36e5) / 6e4))} دقيقة` : `${cnt(Math.max(1, Math.round(ms / 6e4)))} دقيقة`; };
  const copy = async (text, msg = "نُسخ ✓") => { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("انسخه يدوياً: " + text); } };
  const field = (id, label, input, hint = "") => `<label class="mk-f" for="${id}"><span>${label}</span>${input}${hint ? `<p class="mk-hint">${hint}</p>` : ""}</label>`;
  const storeLink = (handle) => `${location.origin}/#/market/seller/${encodeURIComponent(handle)}`;

  /* ---------- QR (byte mode, ECC M, versions 1–6 → links up to ~100 characters; longer → link only) ---------- */
  function qr(text) {
    const bytes = [...new TextEncoder().encode(text)], T = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4]];
    let v = 0; while (v < 6 && T[v][0] * T[v][2] < bytes.length + 2) v++;
    if (v === 6) return null;
    const [dpb, ecn, nb] = T[v], ver = v + 1, n = 17 + ver * 4, cap = dpb * nb, bits = [];
    const put = (x, len) => { for (let i = len - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
    put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let p = 0; data.length < cap; p ^= 1) data.push(p ? 0x11 : 0xec);
    const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
    const div = Array(ecn).fill(0); div[ecn - 1] = 1;
    for (let i = 0, r = 1; i < ecn; i++) { for (let j = 0; j < ecn; j++) { div[j] = mul(div[j], r); if (j + 1 < ecn) div[j] ^= div[j + 1]; } r = mul(r, 2); }
    const rs = (d) => { const out = Array(ecn).fill(0); for (const b of d) { const f = b ^ out.shift(); out.push(0); div.forEach((c, i) => (out[i] ^= mul(c, f))); } return out; };
    const blocks = [], ecs = [];
    for (let b = 0; b < nb; b++) { const d = data.slice(b * dpb, (b + 1) * dpb); blocks.push(d); ecs.push(rs(d)); }
    const all = []; for (let i = 0; i < dpb; i++) blocks.forEach((d) => all.push(d[i])); for (let i = 0; i < ecn; i++) ecs.forEach((e) => all.push(e[i]));
    const M = Array.from({ length: n }, () => Array(n).fill(0)), F = Array.from({ length: n }, () => Array(n).fill(0));
    const set = (x, y, d) => { M[y][x] = d ? 1 : 0; F[y][x] = 1; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4); } };
    finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
    if (ver > 1) { const p = n - 7; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(p + dx, p + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
    let r0 = 0; for (let i = 0; i < 10; i++) r0 = (r0 << 1) ^ ((r0 >>> 9) * 0x537);
    const fb = r0 ^ 0x5412, g = (i) => (fb >>> i) & 1; // ECC M + mask 0 → data bits 00000
    for (let i = 0; i <= 5; i++) set(8, i, g(i)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, g(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, g(i)); set(8, n - 8, 1);
    let k = 0;
    for (let c = n - 1; c >= 1; c -= 2) { if (c === 6) c = 5; for (let vv = 0; vv < n; vv++) for (let j = 0; j < 2; j++) { const x = c - j, y = ((c + 1) & 2) === 0 ? n - 1 - vv : vv; if (!F[y][x]) { M[y][x] = (k < all.length * 8 ? (all[k >>> 3] >>> (7 - (k & 7))) & 1 : 0) ^ ((x + y) % 2 === 0 ? 1 : 0); k++; } } }
    let d = ""; M.forEach((row, y) => row.forEach((m, x) => { if (m) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
    return `<svg class="st-qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="رمز QR لرابط المتجر" shape-rendering="crispEdges"><rect width="100%" height="100%" class="st-qr-bg"/><path d="${d}"/></svg>`;
  }
  function shareSheet(S) {
    const link = S.link && /^https?:/.test(S.link) ? S.link : storeLink(S.seller.handle), q = qr(link);
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="st-shh"><h3 id="st-shh" tabindex="-1" class="u-m0 u-mt4 u-mb8">${icon("share")} شارك المتجر</h3>
      <div class="st-qrcard a-${h(S.accent)} th-${tpl(S.theme)}">${q || ""}<b>${h(S.seller.name || S.seller.handle)}</b><span>@${h(S.seller.handle)}</span>${S.tagline ? `<small>${h(S.tagline)}</small>` : ""}<small>${q ? "امسح الرمز وادخل المتجر" : ""}</small></div>
      ${field("st-lnk", "رابط المتجر", `<input type="text" id="st-lnk" readonly dir="ltr" value="${h(link)}">`)}
      <div class="mk-btns"><button type="button" class="btn" id="st-cpl">${icon("copy")}انسخ الرابط</button>${navigator.share ? `<button type="button" class="btn ghost" id="st-nsh">${icon("share")}مشاركة</button>` : ""}<button type="button" class="btn ghost" id="st-shx">إغلاق</button></div></div>`);
    s.querySelector("#st-shh").focus();
    s.querySelector("#st-cpl").addEventListener("click", () => copy(link, "نُسخ رابط المتجر ✓"));
    s.querySelector("#st-nsh")?.addEventListener("click", () => navigator.share({ title: S.seller.name || S.seller.handle, text: S.tagline || "متجري في مجتمع بلس", url: link }).catch(() => { }));
    s.querySelector("#st-shx").addEventListener("click", () => closeSheet());
  }

  /* ---------- storefront markup (also drawn, scaled down, as the builder's live preview: pv=true → no ids, no actions) ---------- */
  function frontHtml(S, listings, pv) {
    const byId = new Map(listings.map((c) => [c.id, c])), pick = (a) => (a || []).map((i) => byId.get(i)).filter(Boolean);
    const I = (x) => (pv ? "" : ` id="${x}"`), r = S.rating || { avg: 0, count: 0 }, sel = S.seller || {};
    const logo = safeUrl(S.logoUrl) ? `<img class="st-logo" src="${h(S.logoUrl)}" alt="" width="72" height="72" loading="lazy">` : safeUrl(sel.avatar) ? `<img class="st-logo" src="${h(sel.avatar)}" alt="" width="72" height="72" loading="lazy">` : `<span class="st-logo" aria-hidden="true">${h((sel.name || sel.handle || "؟").trim().charAt(0))}</span>`;
    const head = `${S.announce ? `<p class="st-ann" role="note">${icon("mega")}<span>${h(S.announce)}</span></p>` : ""}
      ${S.vacation?.on ? `<p class="st-away" role="status">${icon("moon")}<span><b>المتجر في إجازة${S.vacation.until ? ` حتى ${h(S.vacation.until)}` : ""}</b>${S.vacation.note ? ` · ${h(S.vacation.note)}` : ""}. تقدر تتصفح وتحفظ المنتجات، والطلبات الجديدة متوقفة مؤقتاً.</span></p>` : ""}
      <header class="st-hero"><div class="st-cover">${safeUrl(S.bannerUrl) ? `<img src="${h(S.bannerUrl)}" alt="" loading="lazy">` : ""}${S.bannerText ? `<p class="st-cover-t">${h(S.bannerText)}</p>` : ""}</div>
      <div class="st-id">${logo}<div class="st-nm"><h2${I("mk-h")} tabindex="-1">${h(sel.name || sel.handle || "")}</h2><span class="st-hd">@${h(sel.handle || "")}</span>${S.tagline ? `<p class="st-tag">${h(S.tagline)}</p>` : ""}</div></div>
      <ul class="st-trust" aria-label="ثقة المتجر"><li>${icon("star")}${r.count ? `<b>${h(Number(r.avg).toLocaleString("ar-EG", { maximumFractionDigits: 1 }))}</b><span>(${cnt(r.count)} تقييم)</span>` : "<span>متجر جديد</span>"}</li><li>${icon("bag")}<b>${cnt(S.sales)}</b><span>عملية بيع</span></li>${S.shipDays ? `<li>${icon("clock")}<span>يشحن خلال ${S.shipDays === 1 ? "يوم" : S.shipDays === 2 ? "يومين" : `${cnt(S.shipDays)} أيام`}</span></li>` : ""}<li>${icon("users")}<b class="st-fc">${cnt(S.followers)}</b><span>متابع</span></li></ul>
      ${(S.badges || []).length ? `<ul class="st-badges" aria-label="شارات المتجر">${S.badges.map((b) => `<li class="st-badge b-${h(b.id)}">${icon(BADGE_IC[b.id] || "award")}${h(b.label)}</li>`).join("")}</ul>` : ""}
      ${pv ? "" : `<div class="st-acts">${S.mine ? `<a class="btn st-btn" href="#/market/sell?tab=store">${icon("palette")}صمّم متجرك</a>` : meId() ? `<button type="button" class="btn st-btn" id="st-fw" aria-pressed="${!!S.following}">${S.following ? "تتابع المتجر" : "تابع المتجر"}</button>` : ""}<button type="button" class="btn ghost" id="st-sh">${icon("share")}شارك</button><button type="button" class="btn ghost" id="st-ask">${icon("sparkle")}اسأل المتجر</button></div>`}</header>`;
    const sh = (k, extra = "") => `<div class="st-sh"><h3${I("st-h-" + k)}>${SEC[k]}</h3>${extra}</div>`;
    const lab = (k) => (pv ? "" : ` aria-labelledby="st-h-${k}"`);
    const secs = {
      featured: () => { const xs = pick(S.featured); return xs.length ? `<section class="st-sec st-s-featured"${lab("featured")}>${sh("featured")}<ul class="st-rail">${xs.map(card).join("")}</ul></section>` : ""; },
      offers: () => { const xs = listings.filter((c) => c.wasPrice), cps = S.coupons || []; if (!xs.length && !cps.length) return "";
        return `<section class="st-sec st-s-offers"${lab("offers")}>${sh("offers")}${cps.length ? `<ul class="st-coupons">${cps.map((c) => `<li><button type="button" class="st-cpn" data-st-cp="${h(c.code)}"${pv ? " tabindex=\"-1\"" : ""}><b>خصم ${cnt(c.percent)}٪</b><bdi dir="ltr">${h(c.code)}</bdi><small>${h(c.note || "انسخ الكود واستخدمه عند الشراء")}${c.until ? ` · حتى ${h(c.until)}` : ""}</small></button></li>`).join("")}</ul>` : ""}
          ${xs.length ? `<ul class="st-rail">${xs.map((c) => card(c).replace("</a></li>", `<span class="st-cd" data-end="${h(c.saleEndsAt || "")}">${icon("clock")} ينتهي بعد ${h(left(c.saleEndsAt))}</span></a></li>`)).join("")}</ul>` : ""}</section>`; },
      collections: () => { const cs = (S.collections || []).map((c) => ({ t: c.title, xs: pick(c.ids) })).filter((c) => c.xs.length); return cs.length ? `<section class="st-sec st-s-collections"${lab("collections")}>${sh("collections")}${cs.map((c) => `<div class="st-col"><h4>${h(c.t)}</h4><ul class="st-rail">${c.xs.map(card).join("")}</ul></div>`).join("")}</section>` : ""; },
      products: () => `<section class="st-sec st-s-products"${lab("products")}>${sh("products", `<span class="st-n">${cnt(listings.length)} منتج</span>`)}
        ${listings.length > 4 && !pv ? `<form class="st-tools" role="search" id="st-sf"><label class="mk-sr" for="st-q">ابحث في المتجر</label><input type="search" id="st-q" placeholder="ابحث في المتجر…" autocomplete="off" enterkeyhint="search"></form>` : ""}
        ${(S.categories || []).length > 1 ? `<ul class="st-cats" aria-label="فئات المتجر"><li><button type="button" class="chip f" data-st-cat="" aria-pressed="true"${pv ? " tabindex=\"-1\"" : ""}>الكل</button></li>${S.categories.map((c) => `<li><button type="button" class="chip f" data-st-cat="${h(c.id)}" aria-pressed="false"${pv ? " tabindex=\"-1\"" : ""}>${h(CAT[c.id] || c.id)} <span class="st-cn">${cnt(c.n)}</span></button></li>`).join("")}</ul>` : ""}
        ${listings.length ? `<ul class="mk-grid f-grid st-grid"${I("st-grid")}>${listings.map(card).join("")}</ul><p class="empty mk-empty"${I("st-none")} hidden>ما فيه منتجات تطابق بحثك.</p>` : `<div class="empty mk-empty">${S.mine ? `ما نشرت منتجات بعد. <a href="#/market/new">أضف أول منتج</a>` : "ما فيه منتجات معروضة الحين."}</div>`}</section>`,
      reviews: () => { const rv = S.reviews || []; if (!r.count && !rv.length) return "";
        return `<section class="st-sec st-s-reviews"${lab("reviews")}>${sh("reviews")}<div class="mk-sum"><span class="big">${h(Number(r.avg || 0).toLocaleString("ar-EG", { maximumFractionDigits: 1 }))}</span><div>${stars(r.avg, r.count)}<div class="u-t-sm muted">${cnt(r.count)} تقييم</div></div></div>
          <ul class="st-revs">${rv.map((x) => `<li class="mk-rev" data-mk-rev="${h(x.id)}"><div>${stars(x.rating)} <b>${h(x.buyer?.name || x.buyer?.handle || "مشترٍ")}</b> <span class="u-t-xs muted">${h(day(x.createdAt))}</span>${x.listingTitle ? ` <span class="u-t-xs muted">· ${h(x.listingTitle)}</span>` : ""}</div>${x.text ? `<p>${h(x.text)}</p>` : ""}${x.reply ? `<div class="mk-reply"><b>رد البائع:</b> ${h(x.reply)}</div>` : S.mine && !pv ? `<button type="button" class="btn ghost sm u-mt6" data-st-rp="${h(x.id)}">ردّ</button>` : ""}</li>`).join("")}</ul>
          ${pv ? "" : `<a class="btn ghost sm" href="#/market/seller/${enc(sel.handle || "")}?all=reviews">كل التقييمات</a>`}</section>`; },
      faq: () => (S.faq || []).length ? `<section class="st-sec st-s-faq"${lab("faq")}>${sh("faq")}<div class="st-faq">${S.faq.map((x) => `<details><summary>${h(x.q)}</summary><p>${h(x.a)}</p></details>`).join("")}</div></section>` : "",
      policies: () => { const p = S.policies || {}, rows = [["shipping", "الشحن والتوصيل", "box"], ["returns", "الاسترجاع والاستبدال", "undo"], ["warranty", "الكفالة", "shield"], ["other", "معلومات أخرى", "doc"]].filter(([k]) => p[k]); return rows.length ? `<section class="st-sec st-s-policies"${lab("policies")}>${sh("policies")}<dl class="st-pol">${rows.map(([k, t, ic]) => `<div><dt>${icon(ic)}${t}</dt><dd>${h(p[k])}</dd></div>`).join("")}</dl></section>` : ""; },
      about: () => S.about || S.hours ? `<section class="st-sec st-s-about"${lab("about")}>${sh("about")}${S.about ? `<p class="st-about" dir="auto">${h(S.about)}</p>` : ""}<ul class="st-meta">${S.hours ? `<li>${icon("clock")}ساعات العمل: ${h(S.hours)}</li>` : ""}${S.since ? `<li>${icon("calendar")}في المجتمع منذ ${h(new Intl.DateTimeFormat("ar", { year: "numeric", month: "long" }).format(new Date(S.since)))}</li>` : ""}</ul></section>` : ""
    };
    const body = (S.sections || []).filter((x) => x.on && secs[x.id]).map((x) => secs[x.id]()).join("");
    return head + body;
  }
  const rootCls = (S) => `st-f th-${tpl(S.theme)} a-${h(S.accent || "violet")}`;

  /* ---------- #/market/seller/:handle ---------- */
  async function front(handle) {
    const v = view, token = begin(), m0p = U.m0w?.();
    v.innerHTML = `<div class="wrap mk-page m0 m0-st" aria-busy="true">${back("#/market", "السوق")}<div class="mk0-stsk" aria-hidden="true"><div class="cv"></div><div class="lg"></div><span class="sk-l"></span><span class="sk-l s"></span><div class="st"></div><ul class="g">${"<li><div></div><span class=\"sk-l\"></span><span class=\"sk-l s\"></span></li>".repeat(4)}</ul></div></div>`; // v2.203 M0: kit skeleton shaped like the storefront
    let d; try { d = await api("GET", `${ST}/front/${enc(handle)}`); await m0p; } catch (e) { if (live(token)) { v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<h2 id="mk-h" tabindex="-1">@${h(handle)}</h2>${e?.status === 404 ? `<div class="empty mk-empty">لا يوجد متجر بهذا الاسم.</div>` : errBox(e)}</div>`; focusH(); } return; }
    if (!live(token)) return;
    const S = d.store, L = d.listings || [];
    v.innerHTML = `<div class="wrap mk-page ${rootCls(S)}">${back("#/market", "السوق")}${S.mine ? `<p class="st-own">${icon("eye")}<span>هذا متجرك كما يشوفه الزوار.</span><a href="#/market/sell?tab=store">عدّل التصميم</a></p>` : ""}${frontHtml(S, L, false)}</div>`;
    focusH();
    const $ = (q) => v.querySelector(q);
    $("#st-sh")?.addEventListener("click", () => shareSheet(S));
    $("#st-ask")?.addEventListener("click", () => askSheet(S));
    $("#st-fw")?.addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const x = await api("POST", `/api/market/plus/follow/${enc(S.seller.id)}`); b.setAttribute("aria-pressed", String(x.following)); b.textContent = x.following ? "تتابع المتجر" : "تابع المتجر"; const fc = $(".st-fc"); if (fc && x.followers != null) fc.textContent = cnt(x.followers); toast(x.following ? "تابعت المتجر، يوصلك كل جديد" : "ألغيت المتابعة"); } catch (er) { toast(errText(er)); } b.disabled = false; });
    v.querySelectorAll("[data-st-cp]").forEach((b) => b.addEventListener("click", () => copy(b.dataset.stCp, `نُسخ الكود ${b.dataset.stCp} ✓ استخدمه عند الشراء`)));
    window.MPMarketM0?.store(v, S, L, () => live(token)); // v2.203 «السوق M0»: cover, stats, follow/share/⋯, tabs, sort
    U.v6?.((x) => x.front(v, S, () => live(token))); // v2.202: «بائع موثق», «من نحن», short link, report
    // in-store search + category filter
    const byId = new Map(L.map((c) => [c.id, c])), F = { q: "", cat: "" };
    const filter = () => { let n = 0; const q = F.q.trim().toLowerCase(); v.querySelectorAll("#st-grid > li").forEach((li) => { const c = byId.get(li.dataset.mkId) || {}; const ok = (!F.cat || c.category === F.cat) && (!q || `${c.title} ${CAT[c.category] || ""}`.toLowerCase().includes(q)); li.hidden = !ok; if (ok) n++; }); const none = $("#st-none"); if (none) none.hidden = n > 0; say(`${cnt(n)} منتج`); };
    $("#st-sf")?.addEventListener("submit", (e) => e.preventDefault());
    let tq; $("#st-q")?.addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { F.q = e.target.value; filter(); }, 150); });
    v.querySelectorAll("[data-st-cat]").forEach((b) => b.addEventListener("click", () => { F.cat = b.dataset.stCat; v.querySelectorAll("[data-st-cat]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); filter(); }));
    // countdowns
    const tick = setInterval(() => { if (!live(token)) return clearInterval(tick); v.querySelectorAll(".st-cd[data-end]").forEach((x) => { const sp = x.lastChild; if (sp) sp.textContent = ` ينتهي بعد ${left(x.dataset.end)}`; }); }, 30e3);
    // seller replies to reviews
    v.querySelectorAll("[data-st-rp]").forEach((b) => b.addEventListener("click", () => {
      const li = b.closest("[data-mk-rev]"), rid = b.dataset.stRp; b.remove();
      li.insertAdjacentHTML("beforeend", `<form class="mk-rpf" novalidate><label class="mk-f"><span>ردّك على التقييم</span><textarea maxlength="1000" class="u-mh70"></textarea></label><p class="mk-ferr" role="alert"></p><div class="mk-btns"><button type="submit" class="btn">نشر الرد</button></div></form>`);
      const f = li.querySelector(".mk-rpf"), ta = f.querySelector("textarea"); ta.focus();
      f.addEventListener("submit", async (e) => { e.preventDefault(); const t = ta.value.trim(); if (!t) { f.querySelector(".mk-ferr").textContent = "اكتب ردك أولاً."; return; } f.querySelector("button").disabled = true;
        try { await api("POST", `/api/market/reviews/${enc(rid)}/reply`, { text: t }); f.outerHTML = `<div class="mk-reply"><b>رد البائع:</b> ${h(t)}</div>`; toast("نُشر ردك"); } catch (er) { f.querySelector("button").disabled = false; f.querySelector(".mk-ferr").textContent = errText(er); } });
    }));
  }
  function askSheet(S) {
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="st-akh"><h3 id="st-akh" tabindex="-1" class="u-m0 u-mt4 u-mb8">${icon("sparkle")} اسأل المتجر</h3>
      <p class="u-m0 u-mb8 muted">مساعد يجاوبك من منتجات المتجر وأسئلته الشائعة وسياساته.</p>
      <form id="st-akf" novalidate>${field("st-akq", "سؤالك", `<input type="text" id="st-akq" maxlength="300" placeholder="مثلاً: كم مدة الشحن؟ عندك هدايا؟">`)}<p class="mk-ferr" id="st-ake" role="alert"></p>
      <div class="mk-btns"><button type="submit" class="btn">اسأل</button><button type="button" class="btn ghost" id="st-akx">إغلاق</button></div></form><div id="st-ako" aria-live="polite"></div></div>`);
    s.querySelector("#st-akh").focus();
    s.querySelector("#st-akx").addEventListener("click", () => closeSheet());
    s.querySelector("#st-akf").addEventListener("submit", async (e) => { e.preventDefault(); const q = s.querySelector("#st-akq").value.trim(), out = s.querySelector("#st-ako"), err = s.querySelector("#st-ake");
      if (q.length < 2) { err.textContent = "اكتب سؤالك."; return; }
      err.textContent = ""; out.innerHTML = `<div class="skel sm"></div>`;
      try { const r = await api("POST", `${ST}/ask/${enc(S.seller.handle)}`, { q }); out.innerHTML = `<div class="st-ans"><p>${h(r.answer)}</p>${r.listings?.length ? `<ul class="st-rail">${r.listings.map(card).join("")}</ul>` : ""}${r.ai ? "" : `<p class="u-t-xs muted u-m0">جواب تلقائي من معلومات المتجر.</p>`}</div>`; out.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => closeSheet())); }
      catch (er) { out.innerHTML = `<p role="alert">${h(errText(er))}</p>`; } });
  }

  /* ---------- item page: vacation notice + store coupon ---------- */
  async function item(v, L, o) {
    let x; try { x = await api("GET", `${ST}/listing/${enc(L.id)}`); } catch { return; }
    if (!o.live()) return;
    const buy = v.querySelector(".mk-buy"), bb = v.querySelector("#mk-buy");
    if (x.vacation?.on) {
      (buy || v.querySelector(".mk-price"))?.insertAdjacentHTML("beforebegin", `<p class="st-away" role="status">${icon("moon")}<span><b>المتجر في إجازة${x.vacation.until ? ` حتى ${h(x.vacation.until)}` : ""}</b>${x.vacation.note ? ` · ${h(x.vacation.note)}` : ""}. الطلبات متوقفة مؤقتاً، احفظ المنتج في المفضلة.</span></p>`);
      if (bb && !o.mine) bb.disabled = true;
      return;
    }
    if (!x.coupons || o.mine || L.status !== "active" || !buy || !bb || bb.disabled) return;
    buy.insertAdjacentHTML("beforeend", `<details class="st-cpf"><summary>${icon("ticket")}عندك كود خصم من المتجر؟</summary><form id="st-cpf" class="mk-ansf" novalidate><label class="mk-sr" for="st-cpc">كود الخصم</label><input type="text" id="st-cpc" maxlength="16" dir="ltr" autocapitalize="characters" placeholder="WELCOME10"><button class="btn sm" type="submit">طبّق</button></form><p class="mk-ferr" id="st-cpe" role="alert"></p></details>`);
    v.querySelector("#st-cpf").addEventListener("submit", async (e) => { e.preventDefault(); const f = e.currentTarget, code = f.querySelector("input").value.trim(), err = v.querySelector("#st-cpe"); if (!code) return;
      f.querySelector("button").disabled = true; err.textContent = "";
      try { const r = await api("POST", `${ST}/coupon`, { listingId: L.id, code }); L._coupon = r.code; L._cprice = Number(r.price); L._cpct = Number(r.percent); /* v2.201: re-applied to a chosen variant price */
        f.outerHTML = `<p class="mk-offer-ok" role="status">${icon("check")} طُبّق الكود ${h(r.code)}: خصم ${cnt(r.percent)}٪، السعر ${pi(r.price)} بدل ${pi(r.wasPrice)}.</p>`;
        bb.innerHTML = `<span class="pi-logo" aria-hidden="true">π</span>اشترِ بالخصم · ${h(piTxt(r.price))}`; say("طُبّق كود الخصم"); }
      catch (er) { f.querySelector("button").disabled = false; err.textContent = errText(er); } });
  }

  /* ---------- #/market/store — the builder ---------- */
  const E = { tab: "design" };
  async function editor(t) {
    if (t) E.tab = t;
    const v = U.hostOf(), emb = v !== view, token = begin();
    document.body.classList.remove("mk-wide");
    v.innerHTML = `<div class="wrap mk-page">${emb ? "" : `${back("#/market/orders", "طلباتي")}<h2 id="mk-h" tabindex="-1">${icon("store")} متجري</h2>`}<div class="skel"></div></div>`;
    let r; try { r = await api("GET", `${ST}/design`); } catch (e) { if (live(token)) { v.querySelector(".skel").outerHTML = errBox(e); focusH(); } return; }
    if (!live(token)) return;
    E.store = r.store; E.design = r.design; E.listings = r.listings || []; E.dirty = false; E.pending = null;
    E.replies = (r.store.replies || []).length ? r.store.replies.join("\n") : "أهلاً وسهلاً، المنتج متوفر.\nالشحن خلال يومين عمل.\nأقدر أوفر لك الاستلام الشخصي.";
    v.innerHTML = `<div class="wrap mk-page st-ed">${emb ? "" : `${back("#/market/orders", "طلباتي")}<h2 id="mk-h" tabindex="-1">${icon("store")} متجري</h2>`}
      <div class="st-top"><a class="btn ghost sm" href="#/market/seller/${enc(E.store.handle)}">${icon("eye")}شوف متجري</a><button type="button" class="btn ghost sm" id="st-shr">${icon("share")}رابط وQR</button></div>
      <section class="card st-score" id="st-score" aria-labelledby="st-sch"><h3 id="st-sch" class="u-m0 u-t-lg">نقاط متجرك</h3><div class="skel sm"></div></section>
      <div class="mk-tabs seg st-tabs" role="tablist" aria-label="أقسام المحرر">${[["design", "التصميم"], ["sections", "الأقسام"], ["content", "المحتوى"], ["replies", "الردود الجاهزة"]].map(([k, l]) => `<button type="button" role="tab" id="st-t-${k}" aria-controls="st-panel" aria-selected="${E.tab === k}" data-st-tab="${k}">${l}</button>`).join("")}</div>
      <div class="st-split"><div id="st-panel" role="tabpanel" aria-labelledby="st-t-${E.tab}" tabindex="-1"></div>
      <aside class="st-pvw" aria-label="معاينة حية"><p class="st-pvl">${icon("mobile")} معاينة حية</p><div class="st-phone" aria-hidden="true" inert><div class="st-scr" id="st-scr"></div></div></aside></div>
      <div class="st-save"><p class="mk-ferr" id="st-err" role="alert"></p><button type="button" class="btn st-btn" id="st-sv">احفظ التغييرات</button><button type="button" class="btn ghost st-pvb" id="st-pvb">${icon("mobile")}المعاينة</button><span class="u-t-xs muted" id="st-dirty" aria-live="polite"></span></div></div>`;
    focusH();
    v.querySelector("#st-shr").addEventListener("click", () => shareSheet({ seller: { handle: E.store.handle, name: E.store.name }, accent: E.store.accent, theme: E.design.theme, tagline: E.store.tagline }));
    v.querySelectorAll("[data-st-tab]").forEach((b) => b.addEventListener("click", () => tab(b.dataset.stTab, true)));
    v.querySelector("[role=tablist]").addEventListener("keydown", (e) => { if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return; const ks = ["design", "sections", "content", "replies"], i = ks.indexOf(E.tab), n = ks[(i + (e.key === "ArrowLeft" ? 1 : -1) + ks.length) % ks.length]; tab(n, false); v.querySelector(`#st-t-${n}`).focus(); });
    v.querySelector("#st-sv").addEventListener("click", () => save());
    v.querySelector("#st-pvb").addEventListener("click", () => v.querySelector(".st-pvw")?.scrollIntoView({ behavior: "smooth", block: "center" }));
    tab(E.tab); preview(); scoreCard();
  }
  const dirty = () => { E.dirty = true; const d = view.querySelector("#st-dirty"); if (d) d.textContent = "عندك تغييرات ما حُفظت"; schedule(); };
  let pvT; const schedule = () => { clearTimeout(pvT); pvT = setTimeout(preview, 120); };
  function state() { // what the storefront would show with the builder's current (unsaved, or pending AI) values
    const d = { ...E.design, ...(E.pending?.patch || {}) }, s = E.store, cats = {};
    for (const c of E.listings) cats[c.category] = (cats[c.category] || 0) + 1;
    return { seller: { handle: s.handle, name: s.name, avatar: s.avatar }, tagline: E.pending?.patch?.tagline ?? s.tagline, about: s.about, accent: E.pending?.patch?.accent || s.accent, theme: d.theme, sections: d.sections,
      bannerUrl: d.bannerUrl, logoUrl: d.logoUrl, bannerText: d.bannerText, announce: d.announce, featured: d.featured, collections: d.collections, faq: d.faq, policies: d.policies, hours: d.hours,
      vacation: { on: !!d.vacation?.on, note: d.vacation?.note, until: d.vacation?.until }, coupons: d.coupons, rating: { avg: 0, count: 0 }, sales: 0, followers: 0, badges: [], reviews: [],
      categories: Object.entries(cats).map(([id, n]) => ({ id, n })), mine: false };
  }
  function preview() { const scr = view.querySelector("#st-scr"); if (!scr) return; const S = state(); scr.innerHTML = `<div class="${rootCls(S)} st-pv">${frontHtml(S, E.listings.filter((c) => c.status === "active"), true)}</div>`; }
  function tab(k, focus) {
    E.tab = k; const v = view, p = v.querySelector("#st-panel"); if (!p) return;
    v.querySelectorAll("[data-st-tab]").forEach((b) => { b.setAttribute("aria-selected", String(b.dataset.stTab === k)); b.tabIndex = b.dataset.stTab === k ? 0 : -1; });
    p.setAttribute("aria-labelledby", "st-t-" + k);
    p.innerHTML = ({ design: designTab, sections: sectionsTab, content: contentTab, replies: repliesTab })[k]();
    ({ design: bindDesign, sections: bindSections, content: bindContent, replies: bindReplies })[k](p);
    if (focus) p.focus({ preventScroll: true });
  }

  /* design tab: AI designer, edit by command, theme, colour, cover, logo, announcement */
  function designTab() {
    const d = E.design, s = E.store;
    return `<section class="st-ai" aria-labelledby="st-aih"><div class="mk-adv-hd"><span class="mk-adv-ic" aria-hidden="true">${icon("sparkle")}</span><div><h3 id="st-aih" class="u-m0 u-t-lg">صمّم متجري بالذكاء</h3><small class="muted">قل وش تبيع ولمن، وأعطيك 3 تصاميم كاملة تطبّقها بضغطة.</small></div></div>
      <form id="st-aif" novalidate class="u-mt8">${field("st-aiw", "وش تبيع؟", `<input type="text" id="st-aiw" maxlength="300" placeholder="مثلاً: عطور وعود فاخرة" value="${h(E.aiWhat || "")}">`)}${field("st-aia", "لمن؟ (اختياري)", `<input type="text" id="st-aia" maxlength="160" placeholder="مثلاً: هدايا للرجال" value="${h(E.aiWho || "")}">`)}
      <p class="mk-ferr" id="st-aie" role="alert"></p><button type="submit" class="btn st-btn">${icon("sparkle")}صمّم لي</button></form><div id="st-aio" aria-live="polite"></div>
      <form id="st-cmf" novalidate class="st-cmd u-mt12"><label class="mk-f" for="st-cmc"><span>عدّل بكلمة</span><span class="st-cmrow"><input type="text" id="st-cmc" maxlength="200" placeholder="خلّ المتجر أفخم · قدّم العروض · أخفِ الأسئلة"><button type="submit" class="btn sm">نفّذ</button></span></label><p class="mk-ferr" id="st-cme" role="alert"></p></form><div id="st-cmo" aria-live="polite"></div></section>
      <fieldset class="st-fs"><legend>القالب</legend><div class="st-themes">${TH.map(([k, l, ds]) => `<label class="st-th th-${k} a-${h(s.accent)}"><input type="radio" name="st-theme" value="${k}"${tpl(d.theme) === k ? " checked" : ""}><span class="st-sw" aria-hidden="true"><i></i><i></i><i></i></span><b>${l}</b><small>${ds}</small></label>`).join("")}</div></fieldset>
      <fieldset class="st-fs"><legend>لون المتجر</legend><div class="mk-accs">${ACC.map(([k, l]) => `<label class="mk-acc a-${k}"><input type="radio" name="st-acc" value="${k}"${s.accent === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div></fieldset>
      <section class="st-fs"><h4 class="st-l">الغلاف والشعار</h4><div class="st-imgs">
        <div class="st-imgb"><span class="st-imgp st-imgc">${safeUrl(d.bannerUrl) ? `<img src="${h(d.bannerUrl)}" alt="صورة الغلاف">` : icon("camera")}</span><div class="mk-btns"><label class="mk-add btn ghost sm">${icon("camera")}${d.banner ? "غيّر الغلاف" : "صورة الغلاف"}<input type="file" accept="image/*" data-st-up="banner"></label>${d.banner ? `<button type="button" class="btn ghost sm" data-st-rm="banner">إزالة</button>` : ""}</div></div>
        <div class="st-imgb"><span class="st-imgp st-imgl">${safeUrl(d.logoUrl) ? `<img src="${h(d.logoUrl)}" alt="الشعار">` : icon("store")}</span><div class="mk-btns"><label class="mk-add btn ghost sm">${icon("camera")}${d.logo ? "غيّر الشعار" : "الشعار"}<input type="file" accept="image/*" data-st-up="logo"></label>${d.logo ? `<button type="button" class="btn ghost sm" data-st-rm="logo">إزالة</button>` : ""}</div></div></div>
        <p class="mk-ferr" id="st-upe" role="alert"></p>
        ${field("st-bt", "عنوان على الغلاف", `<input type="text" id="st-bt" data-dk="bannerText" maxlength="80" value="${h(d.bannerText)}" placeholder="مثلاً: إلكترونيات أصلية بضمان">`)}
        ${field("st-an", "شريط الإعلان (أعلى المتجر)", `<input type="text" id="st-an" data-dk="announce" maxlength="120" value="${h(d.announce)}" placeholder="مثلاً: شحن مجاني فوق 20 Pi">`)}
        <div class="st-seas"><span class="u-t-xs muted">نص موسمي جاهز:</span>${[["ramadan", "رمضان"], ["eid", "العيد"], ["national", "اليوم الوطني"]].map(([k, l]) => `<button type="button" class="chip f" data-st-season="${k}">${icon("sparkle")}${l}</button>`).join("")}</div></section>`;
  }
  function bindDesign(p) {
    p.querySelectorAll("input[name=st-theme]").forEach((x) => x.addEventListener("change", () => { E.design.theme = x.value; dirty(); }));
    p.querySelectorAll("input[name=st-acc]").forEach((x) => x.addEventListener("change", () => { E.store.accent = x.value; p.querySelectorAll(".st-th").forEach((t) => (t.className = t.className.replace(/a-\w+/, "a-" + x.value))); dirty(); }));
    p.querySelectorAll("[data-dk]").forEach((x) => x.addEventListener("input", () => { E.design[x.dataset.dk] = x.value; dirty(); }));
    p.querySelectorAll("[data-st-up]").forEach((inp) => inp.addEventListener("change", async () => { const f = inp.files?.[0], k = inp.dataset.stUp, err = p.querySelector("#st-upe"); if (!f) return; err.textContent = "جارٍ الرفع…";
      try { const m = (await api("POST", "/api/media", null, f)).media; E.design[k] = m.id; E.design[k + "Url"] = m.url || m.thumb; err.textContent = ""; dirty(); tab("design"); toast("رُفعت الصورة، احفظ التغييرات"); } catch (er) { err.textContent = errText(er); } }));
    p.querySelectorAll("[data-st-rm]").forEach((b) => b.addEventListener("click", () => { E.design[b.dataset.stRm] = null; E.design[b.dataset.stRm + "Url"] = null; dirty(); tab("design"); }));
    p.querySelectorAll("[data-st-season]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { const r = await api("POST", `${ST}/ai/content`, { kind: "seasonal", occasion: b.dataset.stSeason }); E.design.bannerText = r.seasonal.bannerText; E.design.announce = r.seasonal.announce; dirty(); tab("design"); toast("أُضيف النص الموسمي، راجعه واحفظ"); } catch (er) { toast(errText(er)); b.disabled = false; } }));
    p.querySelector("#st-aif").addEventListener("submit", async (e) => { e.preventDefault(); const out = p.querySelector("#st-aio"), err = p.querySelector("#st-aie"), b = e.currentTarget.querySelector("button");
      E.aiWhat = p.querySelector("#st-aiw").value; E.aiWho = p.querySelector("#st-aia").value; err.textContent = ""; b.disabled = true; out.innerHTML = `<div class="skel"></div>`;
      try { const r = await api("POST", `${ST}/ai/design`, { what: E.aiWhat, audience: E.aiWho }); E.props = r.proposals;
        out.innerHTML = `<ul class="st-props">${r.proposals.map((x, i) => `<li class="st-prop th-${tpl(x.theme)} a-${h(x.accent)}"><span class="st-sw" aria-hidden="true"><i></i><i></i><i></i></span><div class="grow"><b>${h(x.name)}</b> <span class="st-tchip">${h(THN[x.theme] || x.theme)}</span><p class="u-m0 u-t-sm">${h(x.tagline)}</p><p class="u-m0 u-t-xs muted">الغلاف: «${h(x.bannerText)}»</p></div><button type="button" class="btn sm st-btn" data-st-apply="${i}">طبّق</button></li>`).join("")}</ul>${r.ai ? "" : `<p class="u-t-xs muted u-m0">اقتراحات تلقائية من فئات منتجاتك. اربط مزوّد ذكاء من <a href="#/aihub">مركز الذكاء</a> لتصاميم أدق.</p>`}`;
        out.querySelectorAll("[data-st-apply]").forEach((ab) => ab.addEventListener("click", async () => { const x = E.props[Number(ab.dataset.stApply)]; Object.assign(E.design, { theme: x.theme, sections: x.sections, bannerText: x.bannerText, announce: x.announce }); Object.assign(E.store, { accent: x.accent, tagline: x.tagline, about: x.about }); ab.disabled = true; await save(`طُبّق تصميم «${x.name}» وحُفظ ✓`); tab("design"); }));
      } catch (er) { out.innerHTML = `<p role="alert">${h(errText(er))}</p>`; } b.disabled = false; });
    p.querySelector("#st-cmf").addEventListener("submit", async (e) => { e.preventDefault(); const c = p.querySelector("#st-cmc").value.trim(), out = p.querySelector("#st-cmo"), err = p.querySelector("#st-cme"), b = e.currentTarget.querySelector("button");
      if (c.length < 2) { err.textContent = "اكتب وش تبي تغيّر."; return; }
      err.textContent = ""; b.disabled = true; out.innerHTML = `<div class="skel sm"></div>`;
      try { const r = await api("POST", `${ST}/ai/edit`, { command: c });
        if (!Object.keys(r.patch || {}).length) { out.innerHTML = `<p class="u-t-sm">${h(r.note || "ما فهمت التغيير.")}</p>`; }
        else { E.pending = r; preview(); out.innerHTML = `<div class="st-patch"><p class="u-m0"><b>بعد التعديل (شوف المعاينة):</b></p><ul>${(r.summary || []).map((x) => `<li>${h(x)}</li>`).join("")}</ul><div class="mk-btns"><button type="button" class="btn sm st-btn" id="st-pok">طبّق واحفظ</button><button type="button" class="btn ghost sm" id="st-pno">تجاهل</button></div></div>`;
          out.querySelector("#st-pok").addEventListener("click", async () => { const pt = E.pending.patch; E.pending = null; for (const k of ["theme", "sections", "bannerText", "announce"]) if (pt[k] !== undefined) E.design[k] = pt[k]; if (pt.accent) E.store.accent = pt.accent; if (pt.tagline !== undefined) E.store.tagline = pt.tagline; await save("طُبّق التعديل ✓"); tab("design"); });
          out.querySelector("#st-pno").addEventListener("click", () => { E.pending = null; out.innerHTML = ""; preview(); }); }
      } catch (er) { out.innerHTML = `<p role="alert">${h(errText(er))}</p>`; } b.disabled = false; });
  }

  /* sections tab: order + visibility, featured products, collections */
  const lTitle = (id) => E.listings.find((c) => c.id === id)?.title || "";
  function pickList(name, sel, max) { return `<ul class="st-pick">${E.listings.map((c) => `<li><label class="st-pk"><input type="checkbox" name="${name}" value="${h(c.id)}"${sel.includes(c.id) ? " checked" : ""}${!sel.includes(c.id) && sel.length >= max ? " disabled" : ""}><span>${h(c.title)}</span></label></li>`).join("")}</ul>`; }
  function sectionsTab() {
    const d = E.design, n = d.sections.length;
    return `<section class="st-fs"><h3 class="st-l">ترتيب الأقسام</h3><p class="mk-hint">رتّب الأقسام بالأسهم، وأخفِ اللي ما تحتاجه. القسم الفاضي ما يظهر للزوار.</p>
      <ol class="st-secs">${d.sections.map((x, i) => `<li class="${x.on ? "" : "off"}"><label class="st-sk"><input type="checkbox" data-st-on="${i}"${x.on ? " checked" : ""}><span>${SEC[x.id]}</span></label>
        <button type="button" class="st-mv" data-st-mv="${i}" data-dir="-1" aria-label="ارفع ${SEC[x.id]}"${i === 0 ? " disabled" : ""}>${icon("arrowUp")}</button><button type="button" class="st-mv st-dn" data-st-mv="${i}" data-dir="1" aria-label="نزّل ${SEC[x.id]}"${i === n - 1 ? " disabled" : ""}>${icon("arrowUp")}</button></li>`).join("")}</ol></section>
      <section class="st-fs"><h3 class="st-l">المنتجات المميزة <span class="u-t-xs muted">(حتى ٨)</span></h3>${E.listings.length ? pickList("st-feat", d.featured, 8) : `<p class="muted">انشر منتجات أولاً.</p>`}</section>
      <section class="st-fs"><div class="st-rowh"><h3 class="st-l">المجموعات <span class="u-t-xs muted">(حتى ٦)</span></h3><button type="button" class="btn ghost sm" id="st-gcol">${icon("sparkle")}اقترح مجموعات</button></div>
      <div id="st-cols">${d.collections.map((c, i) => `<div class="st-colr"><div class="st-cmrow"><label class="mk-sr" for="st-ct-${i}">اسم المجموعة</label><input type="text" id="st-ct-${i}" data-st-ct="${i}" maxlength="40" value="${h(c.title)}" placeholder="اسم المجموعة"><button type="button" class="btn ghost sm" data-st-cdel="${i}" aria-label="احذف المجموعة ${h(c.title)}">حذف</button></div>
        <details><summary>المنتجات (${cnt(c.ids.length)}) ${c.ids.slice(0, 2).map((id) => `<span class="u-t-xs muted">${h(lTitle(id))}</span>`).join("، ")}</summary>${pickList("st-cp-" + i, c.ids, 12)}</details></div>`).join("")}</div>
      ${d.collections.length < 6 ? `<button type="button" class="btn ghost sm" id="st-cadd">${icon("plus")}مجموعة جديدة</button>` : ""}</section>`;
  }
  function bindSections(p) {
    const d = E.design;
    p.querySelectorAll("[data-st-on]").forEach((x) => x.addEventListener("change", () => { d.sections[Number(x.dataset.stOn)].on = x.checked; x.closest("li").classList.toggle("off", !x.checked); dirty(); }));
    p.querySelectorAll("[data-st-mv]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.stMv), j = i + Number(b.dataset.dir); if (j < 0 || j >= d.sections.length) return; [d.sections[i], d.sections[j]] = [d.sections[j], d.sections[i]]; dirty(); tab("sections"); const nb = view.querySelector(`[data-st-mv="${j}"][data-dir="${b.dataset.dir}"]`) || view.querySelector(`[data-st-mv="${j}"]`); nb?.focus(); say(`${SEC[d.sections[j].id]} في الترتيب ${cnt(j + 1)}`); }));
    const picks = (name, max, setter) => p.querySelectorAll(`input[name="${name}"]`).forEach((x) => x.addEventListener("change", () => { const all = [...p.querySelectorAll(`input[name="${name}"]`)], sel = all.filter((y) => y.checked).map((y) => y.value); setter(sel); all.forEach((y) => (y.disabled = !y.checked && sel.length >= max)); dirty(); }));
    picks("st-feat", 8, (s) => (d.featured = s));
    d.collections.forEach((c, i) => picks("st-cp-" + i, 12, (s) => { c.ids = s; const sm = p.querySelectorAll(".st-colr summary")[i]; if (sm) sm.firstChild.textContent = `المنتجات (${cnt(s.length)}) `; }));
    p.querySelectorAll("[data-st-ct]").forEach((x) => x.addEventListener("input", () => { d.collections[Number(x.dataset.stCt)].title = x.value; dirty(); }));
    p.querySelectorAll("[data-st-cdel]").forEach((b) => b.addEventListener("click", () => { d.collections.splice(Number(b.dataset.stCdel), 1); dirty(); tab("sections"); }));
    p.querySelector("#st-cadd")?.addEventListener("click", () => { d.collections.push({ title: "", ids: [] }); tab("sections"); view.querySelector(`#st-ct-${d.collections.length - 1}`)?.focus(); });
    p.querySelector("#st-gcol").addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `${ST}/ai/content`, { kind: "collections" }); if (!r.collections?.length) { toast("أضف منتجات أكثر عشان أقترح مجموعات"); b.disabled = false; return; } d.collections = r.collections.slice(0, 6); const on = d.sections.find((x) => x.id === "collections"); if (on) on.on = true; dirty(); tab("sections"); toast("اقترحت لك مجموعات، راجعها واحفظ"); } catch (er) { toast(errText(er)); b.disabled = false; } });
  }

  /* content tab: tagline, about, hours, vacation, FAQ, policies, coupons */
  function contentTab() {
    const d = E.design, s = E.store, vac = d.vacation || {};
    return `<section class="st-fs">${field("st-tg", "شعار قصير", `<input type="text" id="st-tg" data-sk="tagline" maxlength="80" value="${h(s.tagline)}" placeholder="مثلاً: إلكترونيات أصلية بضمان">`)}
      ${field("st-ab", "نبذة عن المتجر", `<textarea id="st-ab" data-sk="about" maxlength="600" rows="4">${h(s.about)}</textarea>`)}
      ${field("st-hr", "ساعات العمل (اختياري)", `<input type="text" id="st-hr" data-dk="hours" maxlength="80" value="${h(d.hours)}" placeholder="مثلاً: يومياً من 10 ص إلى 11 م">`)}</section>
      <section class="st-fs st-vac"><h3 class="st-l">${icon("moon")} وضع الإجازة</h3><label class="mk-chk"><input type="checkbox" id="st-vo"${vac.on ? " checked" : ""}> المتجر في إجازة (يوقف الطلبات الجديدة بلطف)</label>
      <div class="mk-2c">${field("st-vn", "رسالة للزوار", `<input type="text" id="st-vn" maxlength="160" value="${h(vac.note || "")}" placeholder="نرجع بعد العيد إن شاء الله">`)}${field("st-vu", "حتى تاريخ (اختياري)", `<input type="date" id="st-vu" value="${h(vac.until || "")}" dir="ltr">`)}</div></section>
      <section class="st-fs"><div class="st-rowh"><h3 class="st-l">الأسئلة الشائعة</h3><button type="button" class="btn ghost sm" id="st-gfaq">${icon("sparkle")}اكتبها لي</button></div>
      <div id="st-faqs">${d.faq.map((x, i) => `<div class="st-faqr">${field("st-fq-" + i, `السؤال ${cnt(i + 1)}`, `<input type="text" id="st-fq-${i}" data-st-fq="${i}" maxlength="120" value="${h(x.q)}">`)}${field("st-fa-" + i, "الجواب", `<textarea id="st-fa-${i}" data-st-fa="${i}" maxlength="500" rows="2">${h(x.a)}</textarea>`)}<button type="button" class="btn ghost sm" data-st-fdel="${i}">احذف السؤال</button></div>`).join("")}</div>
      ${d.faq.length < 10 ? `<button type="button" class="btn ghost sm" id="st-fadd">${icon("plus")}سؤال جديد</button>` : ""}</section>
      <section class="st-fs"><div class="st-rowh"><h3 class="st-l">السياسات</h3><button type="button" class="btn ghost sm" id="st-gpol">${icon("sparkle")}اكتبها لي</button></div>
      ${[["shipping", "الشحن والتوصيل"], ["returns", "الاسترجاع والاستبدال"], ["warranty", "الكفالة (الضمان على المنتج)"], ["other", "معلومات أخرى"]].map(([k, l]) => field("st-p-" + k, l, `<textarea id="st-p-${k}" data-st-pol="${k}" maxlength="600" rows="2">${h(d.policies?.[k] || "")}</textarea>`)).join("")}</section>
      <section class="st-fs"><h3 class="st-l">${icon("ticket")} كوبونات المتجر <span class="u-t-xs muted">(حتى ٥)</span></h3><p class="mk-hint">المشتري يكتب الكود في صفحة المنتج، والخصم يُطبّق على سعر الطلب تلقائياً.</p>
      <div id="st-cps">${d.coupons.map((c, i) => `<div class="st-cpr"><div class="mk-2c">${field("st-cc-" + i, "الكود", `<input type="text" id="st-cc-${i}" data-st-cc="${i}" data-f="code" maxlength="16" dir="ltr" value="${h(c.code)}" placeholder="WELCOME10">`)}${field("st-cpp-" + i, "النسبة", `<select id="st-cpp-${i}" data-st-cc="${i}" data-f="percent">${[5, 10, 15, 20, 25, 30, 40, 50].map((x) => `<option value="${x}"${Number(c.percent) === x ? " selected" : ""}>${cnt(x)}٪</option>`).join("")}</select>`)}</div>
        <div class="mk-2c">${field("st-cu-" + i, "ينتهي (اختياري)", `<input type="date" id="st-cu-${i}" data-st-cc="${i}" data-f="until" dir="ltr" value="${h(c.until || "")}">`)}${field("st-cn-" + i, "ملاحظة", `<input type="text" id="st-cn-${i}" data-st-cc="${i}" data-f="note" maxlength="60" value="${h(c.note || "")}" placeholder="لأول طلب">`)}</div><button type="button" class="btn ghost sm" data-st-cpdel="${i}">احذف الكوبون</button></div>`).join("")}</div>
      ${d.coupons.length < 5 ? `<button type="button" class="btn ghost sm" id="st-cpadd">${icon("plus")}كوبون جديد</button>` : ""}</section>`;
  }
  function bindContent(p) {
    const d = E.design;
    p.querySelectorAll("[data-sk]").forEach((x) => x.addEventListener("input", () => { E.store[x.dataset.sk] = x.value; dirty(); }));
    p.querySelectorAll("[data-dk]").forEach((x) => x.addEventListener("input", () => { d[x.dataset.dk] = x.value; dirty(); }));
    const vac = () => { d.vacation = { on: p.querySelector("#st-vo").checked, note: p.querySelector("#st-vn").value, until: p.querySelector("#st-vu").value }; dirty(); };
    ["#st-vo", "#st-vn", "#st-vu"].forEach((q) => p.querySelector(q).addEventListener(q === "#st-vo" ? "change" : "input", vac));
    p.querySelectorAll("[data-st-fq]").forEach((x) => x.addEventListener("input", () => { d.faq[Number(x.dataset.stFq)].q = x.value; dirty(); }));
    p.querySelectorAll("[data-st-fa]").forEach((x) => x.addEventListener("input", () => { d.faq[Number(x.dataset.stFa)].a = x.value; dirty(); }));
    p.querySelectorAll("[data-st-fdel]").forEach((b) => b.addEventListener("click", () => { d.faq.splice(Number(b.dataset.stFdel), 1); dirty(); tab("content"); }));
    p.querySelector("#st-fadd")?.addEventListener("click", () => { d.faq.push({ q: "", a: "" }); tab("content"); view.querySelector(`#st-fq-${d.faq.length - 1}`)?.focus(); });
    p.querySelectorAll("[data-st-pol]").forEach((x) => x.addEventListener("input", () => { d.policies = { ...d.policies, [x.dataset.stPol]: x.value }; dirty(); }));
    p.querySelectorAll("[data-st-cc]").forEach((x) => x.addEventListener(x.tagName === "SELECT" ? "change" : "input", () => { const c = d.coupons[Number(x.dataset.stCc)]; c[x.dataset.f] = x.dataset.f === "percent" ? Number(x.value) : x.dataset.f === "code" ? x.value.toUpperCase().replace(/[^A-Z0-9]/g, "") : x.value; if (x.dataset.f === "code" && x.value !== c.code) x.value = c.code; dirty(); }));
    p.querySelectorAll("[data-st-cpdel]").forEach((b) => b.addEventListener("click", () => { d.coupons.splice(Number(b.dataset.stCpdel), 1); dirty(); tab("content"); }));
    p.querySelector("#st-cpadd")?.addEventListener("click", () => { d.coupons.push({ code: "", percent: 10, until: "", note: "" }); tab("content"); view.querySelector(`#st-cc-${d.coupons.length - 1}`)?.focus(); });
    const gen = (sel, kind, apply) => p.querySelector(sel).addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `${ST}/ai/content`, { kind }); apply(r); dirty(); tab("content"); toast(r.ai ? "كتبها المساعد، راجعها واحفظ" : "جهّزت لك نصاً تقدر تعدّله، راجعه واحفظ"); } catch (er) { toast(errText(er)); b.disabled = false; } });
    gen("#st-gfaq", "faq", (r) => { d.faq = [...d.faq.filter((x) => x.q && x.a), ...r.faq].slice(0, 10); const s = d.sections.find((x) => x.id === "faq"); if (s) s.on = true; });
    gen("#st-gpol", "policies", (r) => { d.policies = { ...r.policies }; const s = d.sections.find((x) => x.id === "policies"); if (s) s.on = true; });
  }
  function repliesTab() { return `<section class="st-fs"><h3 class="st-l">${icon("comment")} ردود جاهزة</h3><p class="mk-hint">تظهر لك في صفحة الطلب، تنسخها بضغطة وتلصقها في المحادثة. سطر لكل رد (حتى 12).</p>${field("st-rp", "الردود", `<textarea id="st-rp" maxlength="3600" rows="8">${h(E.replies)}</textarea>`)}</section>`; }
  function bindReplies(p) { p.querySelector("#st-rp").addEventListener("input", (e) => { E.replies = e.target.value; E.repliesDirty = true; dirty(); }); }

  async function save(okMsg = "حُفظ متجرك ✓") {
    const v = view, b = v.querySelector("#st-sv"), err = v.querySelector("#st-err"), d = E.design;
    if (b) b.disabled = true; if (err) err.textContent = "";
    const bad = d.coupons.find((c) => !/^[A-Z0-9]{3,16}$/.test(c.code || "")) ? "كود الكوبون من 3 إلى 16 حرفاً إنجليزياً أو رقماً." : d.collections.some((c) => !c.title.trim() && c.ids.length) ? "اكتب اسماً لكل مجموعة." : "";
    if (bad) { if (err) err.textContent = bad; if (b) b.disabled = false; return; }
    try {
      const r = await api("PUT", `${ST}/design`, { tagline: E.store.tagline, about: E.store.about, accent: E.store.accent,
        design: { theme: d.theme, sections: d.sections, banner: d.banner || null, logo: d.logo || null, bannerText: d.bannerText, announce: d.announce, featured: d.featured, collections: d.collections.filter((c) => c.title.trim()),
          faq: d.faq.filter((x) => x.q.trim() && x.a.trim()), policies: d.policies, hours: d.hours, vacation: d.vacation, coupons: d.coupons } });
      if (E.repliesDirty) { await api("PUT", "/api/market/plus/store", { replies: E.replies.split("\n").map((x) => x.trim()).filter(Boolean) }); E.repliesDirty = false; }
      E.design = r.design; Object.assign(E.store, { tagline: r.store.tagline, about: r.store.about, accent: r.store.accent }); E.dirty = false;
      const dd = v.querySelector("#st-dirty"); if (dd) dd.textContent = "";
      toast(okMsg); say("حُفظ"); preview(); scoreCard();
    } catch (er) { if (err) err.textContent = errText(er); }
    if (b) b.disabled = false;
  }

  /* score /100 + fixes, visits */
  async function scoreCard() {
    const box = view.querySelector("#st-score"); if (!box) return;
    let sc, stt; try { [sc, stt] = await Promise.all([api("GET", `${ST}/score`), api("GET", `${ST}/stats`)]); } catch (e) { box.innerHTML = `<h3 id="st-sch" class="u-m0 u-t-lg">نقاط متجرك</h3>${errBox(e)}`; return; }
    if (!box.isConnected) return;
    const s = sc.score, C = 2 * Math.PI * 26, lvl = s >= 80 ? "ok" : s >= 50 ? "mid" : "low", mx = Math.max(1, ...stt.daily.map((x) => x.views));
    box.innerHTML = `<h3 id="st-sch" class="mk-sr">نقاط متجرك</h3><div class="st-sch"><svg class="st-ring ${lvl}" viewBox="0 0 64 64" role="img" aria-label="نقاط متجرك ${cnt(s)} من ١٠٠"><circle cx="32" cy="32" r="26" class="st-rb"/><circle cx="32" cy="32" r="26" class="st-rf" stroke-dasharray="${((s / 100) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle">${cnt(s)}</text></svg>
      <div class="grow"><b>نقاط متجرك ${cnt(s)}/١٠٠</b><p class="u-m0 u-t-sm muted">${s >= 80 ? "متجر قوي! كمّل على كذا." : s >= 50 ? "بداية حلوة، كم تعديل ويصير متجرك احترافي." : "متجرك يحتاج شوية شغل، ابدأ بأول تعديل."}</p></div></div>
      ${sc.fixes.length ? `<ul class="st-fixes">${sc.fixes.slice(0, 4).map((f) => `<li><span>${h(f.text)}</span><span class="st-pts">+${cnt(f.pts)}</span>${f.go ? f.go.startsWith("listing:") ? `<a class="btn ghost sm" href="#/market/edit/${enc(f.go.slice(8))}">عدّل</a>` : f.go === "new" ? `<a class="btn ghost sm" href="#/market/new">أضف</a>` : `<button type="button" class="btn ghost sm" data-st-go="${h(f.go)}">صلّح</button>` : ""}</li>`).join("")}</ul>` : ""}
      <div class="st-stats"><div class="mk-kpis"><div><b>${cnt(stt.views.today)}</b><small>زيارة اليوم</small></div><div><b>${cnt(stt.views.week)}</b><small>هذا الأسبوع</small></div><div><b>${cnt(stt.views.month)}</b><small>آخر 30 يوم</small></div><div><b>${cnt(stt.followers)}</b><small>متابع</small></div></div>
      <svg class="st-bars" viewBox="0 0 140 40" role="img" aria-label="زيارات آخر 14 يوماً">${stt.daily.map((x, i) => { const hh = Math.max(1.5, (x.views / mx) * 36); return `<rect x="${136 - i * 10}" y="${(38 - hh).toFixed(1)}" width="6" height="${hh.toFixed(1)}" rx="1.5"><title>${h(x.day)}: ${cnt(x.views)}</title></rect>`; }).join("")}</svg>
      ${stt.topViewed.some((x) => x.views) ? `<p class="u-m0 u-t-sm"><b>الأكثر مشاهدة:</b> ${stt.topViewed.filter((x) => x.views).slice(0, 3).map((x) => `<a href="#/market/item/${enc(x.id)}">${h(x.title)}</a> (${cnt(x.views)})`).join("، ")}</p>` : ""}</div>`;
    box.querySelectorAll("[data-st-go]").forEach((b) => b.addEventListener("click", () => { tab(b.dataset.stGo, true); view.querySelector("#st-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }); }));
  }

  window.MPStore = { front, editor, item, qr, frontHtml, shareSheet, tpl, TH };
  if (typeof DB !== "undefined" && DB.onboarded) { const m = /^#\/market\/(seller|store)(?:\/([^/?]+))?/.exec(location.hash); if (m) { if (m[1] === "store") editor(); else if (m[2] && !/[?&]all=reviews/.test(location.hash)) front(decodeURIComponent(m[2])); } }
})();
