/* =====================================================================
 * مجتمع بلس — v2.202 «السوق v6 · المرحلتان ٢ و٣» (lazy sub-chunk "mk6" of the market chunk; styles: market-v6.css, same sub-chunk).
 * Loaded by market-ui.js (U.v6) right after the market chunk lands, so it costs the core bundle and the market chunk nothing.
 * Order page: timeline مدفوع ← تجهيز ← شُحن ← وصل (+ «بدأت التجهيز» for the seller, the carrier link) · the order chat inline (the SAME
 *   order conversation through /api/chat, canned replies for the seller) · return request (reason, details, up to 4 photos, steps) ·
 *   «اطلب مرة ثانية» · invoice (printed to PDF by the browser).
 * Product: «بائع موثق» tier, store policies + warranty, follow the store, report the product, visit source for the seller's stats.
 * Store: tier badge, «من نحن» story, short link /s/<slug>, report the store.
 * Seller dashboard: «الأداء» (sales / visits / conversion, week or month, SVG charts, top products, traffic sources, badge progress,
 *   scheduled products) · bulk price / stock / delete · duplicate · «الاسترجاع» list · store story + short link settings.
 * Add product: AI title + description from the first photo (the member's own AI account), price suggestion from similar products,
 *   auto-saved draft on this device, «كيف يراه المشتري» preview, scheduled publishing.
 * Money paths are untouched: no payment, escrow or refund code here.
 * ===================================================================== */
(function MarketV6UI() {
  if (window.MPMarketV6 || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, cnt, icon, errText, piA, arN, pi, safeUrl, meId, say, day, CAT } = U;
  const V6 = "/api/market/v6";
  (function sprite() {
    const s = document.querySelector("symbol[id^='i-']")?.parentNode; if (!s) return;
    const P = { mk6chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', mk6inv: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h5"/>', mk6redo: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>', mk6cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', mk6ret: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', mk6link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', mk6medal: '<circle cx="12" cy="15" r="6"/><path d="m8.5 10.5-3-7.5h4l2.5 5M15.5 10.5l3-7.5h-4L12 8"/>' };
    s.insertAdjacentHTML("beforeend", Object.entries(P).filter(([k]) => !document.getElementById("i-" + k)).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join(""));
  })();
  const ic = (n) => icon(n);
  const copy = async (t, msg) => { try { await navigator.clipboard.writeText(t); toast(msg || "نُسخ"); } catch { toast(t); } };
  const fld = (id, label, input, hint = "") => `<label class="mk-f" for="${id}"><span>${label}</span>${input}${hint ? `<small class="mk-hint">${hint}</small>` : ""}</label>`;
  const when = (iso) => { if (!iso) return ""; try { return new Intl.DateTimeFormat("ar", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)); } catch { return ""; } };
  const shortUrl = (p) => (p ? location.origin + p : "");
  const TIER_IC = "mk6medal";
  const tierPill = (t, cls = "") => (t ? `<span class="mk6-tier t-${h(t.id)} ${cls}" title="${h(t.label)}">${ic(TIER_IC)}${h(t.label)}</span>` : "");
  const SRC = { home: "رئيسية السوق", search: "البحث", category: "الفئات", store: "صفحة المتجر", saved: "المفضلة", cart: "السلة", notification: "الإشعارات", share: "روابط خارجية ومشاركة", feed: "المنشورات والمجتمعات", other: "مصادر أخرى" };
  const NO_AI = "اربط حساب ذكاء من مركز الذكاء";
  const aiHint = (er) => (["no_connection", "needs_relink", "plus_required", "vault_not_configured"].includes(er?.code) || /^image_/.test(er?.code || "")
    ? `<p class="mk6-aihint" role="status">${ic("sparkle")}<span>${h(er?.code === "no_connection" ? NO_AI : errText(er))}</span><a class="btn ghost sm" href="${er?.code === "plus_required" ? "#/membership" : "#/aihub"}">${er?.code === "plus_required" ? "عضوية Plus" : "مركز الذكاء"}</a></p>` : "");

  /* ---------- where did this visit come from (for the seller's «مصادر الزيارات») ---------- */
  let prevHash = null, curHash = location.hash;
  addEventListener("hashchange", () => { prevHash = curHash; curHash = location.hash; });
  function sourceOf() {
    const p = prevHash;
    if (!p) return /[?&]ref=share/.test(location.hash) || !document.referrer || !document.referrer.startsWith(location.origin) ? "share" : "other";
    if (/^#\/market\/seller\//.test(p)) return "store";
    if (/^#\/market\/saved/.test(p)) return "saved";
    if (/^#\/market\/cart/.test(p)) return "cart";
    if (/^#\/notifications/.test(p)) return "notification";
    if (/^#\/search|^#\/market\?(.*&)?q=/.test(p)) return "search";
    if (/^#\/market\?(.*&)?cat=/.test(p)) return "category";
    if (/^#\/market\/?(\?|$)/.test(p)) return "home";
    if (/^#\/market\//.test(p)) return "other";
    return "feed";
  }
  function trackVisit(L) {
    if (!L?.id) return;
    let seen = []; try { seen = JSON.parse(sessionStorage.getItem("mp.mk6.seen") || "[]"); } catch { /* private mode */ }
    if (!Array.isArray(seen)) seen = [];
    if (seen.includes(L.id)) return;
    seen.push(L.id); try { sessionStorage.setItem("mp.mk6.seen", JSON.stringify(seen.slice(-200))); } catch { /* private mode */ }
    api("POST", `${V6}/visit`, { listingId: L.id, src: sourceOf() }).catch(() => { });
  }

  /* =====================================================================
   * PRODUCT PAGE
   * ===================================================================== */
  async function item(v, L, o) {
    if (!o.mine) trackVisit(L);
    let x; try { x = await api("GET", `${V6}/listing/${enc(L.id)}`); } catch { return; }
    if (!o.live() || v.querySelector(".mk6-pol")) return;
    const sel = v.querySelector(".mk3-seller .grow");
    if (sel && x.tier) sel.insertAdjacentHTML("beforeend", `<div class="mk6-trow">${tierPill(x.tier)}<a class="mk6-why" href="#/market/seller/${enc(x.seller.handle || "")}?tier=1">${cnt(x.followers)} متابع</a></div>`);
    const sb = v.querySelector(".mk3-seller");
    if (sb && !x.mine && meId()) {
      sb.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost sm mk6-fw" aria-pressed="${x.following}">${x.following ? "تتابعه" : "تابع"}</button>`);
      sb.querySelector(".mk6-fw").addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `/api/market/plus/follow/${enc(x.seller.id)}`); b.setAttribute("aria-pressed", String(r.following)); b.textContent = r.following ? "تتابعه" : "تابع"; toast(r.following ? "تابعت المتجر، يوصلك تنبيه بمنتجاته الجديدة" : "ألغيت المتابعة"); } catch (er) { toast(errText(er)); } b.disabled = false; });
    }
    const P = x.policies || {}, rows = [["shipping", "box", "الشحن والتوصيل"], ["returns", "mk6ret", "الاسترجاع والاستبدال"], ["warranty", "shield", "الكفالة"], ["other", "info", "معلومات أخرى"]].filter(([k]) => P[k]);
    const desc = v.querySelector(".mk-desc")?.closest("section");
    const polHtml = `<section class="mk3-blk mk6-pol" aria-labelledby="mk6-ph"><h3 id="mk6-ph">سياسات المتجر</h3>${rows.length ? `<div class="card mk6-pl">${rows.map(([k, i, t], n) => `<details${n ? "" : " open"}><summary>${ic(i)}<span>${t}</span></summary><p dir="auto">${h(P[k])}</p></details>`).join("")}</div>`
      : `<p class="mk6-none">${ic("info")}<span>${x.mine ? "ما كتبت سياسات لمتجرك بعد. اكتب الشحن والاسترجاع والكفالة من «متجري»، يطمّن المشتري ويرفع مبيعاتك." : `ما كتب البائع سياسة بعد. تقدر تطلب الاسترجاع خلال ${cnt(x.returnDays)} يوماً من التسليم من صفحة طلبك، ومبلغك محمي بالضمان.`}</span>${x.mine ? `<a class="btn ghost sm" href="#/market/sell?tab=store">اكتبها الآن</a>` : ""}</p>`}</section>`;
    (desc || v.querySelector(".mk3-when"))?.insertAdjacentHTML(desc ? "afterend" : "beforebegin", polHtml);
    if (x.mine && x.scheduledAt) v.querySelector(".mk-buy")?.insertAdjacentHTML("afterbegin", `<p class="mk6-sched" role="status">${ic("mk6cal")}<span>مجدول للنشر ${h(when(x.scheduledAt))}</span></p>`);
    if (!x.mine && meId() && L.kind !== "digital") {
      v.querySelector(".mk3-when")?.insertAdjacentHTML("beforebegin", `<button type="button" class="btn ghost sm mk3-rep mk6-rep"${x.reported ? " disabled" : ""}>${ic("flag")}${x.reported ? "أبلغت عن المنتج" : "إبلاغ عن المنتج"}</button>`);
      v.querySelector(".mk6-rep")?.addEventListener("click", (e) => reportSheet("listing", L.id, x.reportReasons, () => { e.currentTarget.disabled = true; e.currentTarget.lastChild.textContent = "أبلغت عن المنتج"; }));
    }
  }
  function reportSheet(kind, target, reasons, done) {
    const s = sheet(`<div class="mk-sheet mk6-sheet" role="dialog" aria-modal="true" aria-labelledby="mk6-rt"><h3 id="mk6-rt" tabindex="-1" class="u-m0 u-mt4 u-mb8">${ic("flag")} ${kind === "store" ? "إبلاغ عن المتجر" : "إبلاغ عن المنتج"}</h3>
      <form id="mk6-rf" novalidate><p class="u-m0 u-mb8 muted u-t-sm">يراجع فريق الإشراف بلاغك بسرية، ولا يعرف البائع من أبلغ.</p>
      <fieldset class="u-b0 u-p0 mk-f"><legend>السبب</legend>${Object.entries(reasons || {}).map(([k, l], i) => `<label class="mk-radio"><input type="radio" name="mk6-rr" value="${h(k)}"${i ? "" : " checked"}> ${h(l)}</label>`).join("")}</fieldset>
      ${fld("mk6-rd", "تفاصيل (اختياري)", `<textarea id="mk6-rd" maxlength="300" rows="3"></textarea>`)}<p class="mk-ferr" id="mk6-re" role="alert"></p>
      <div class="mk-btns"><button type="submit" class="btn">أرسل البلاغ</button><button type="button" class="btn ghost" id="mk6-rx">إلغاء</button></div></form></div>`);
    s.querySelector("#mk6-rt").focus();
    s.querySelector("#mk6-rx").addEventListener("click", () => closeSheet());
    s.querySelector("#mk6-rf").addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button[type=submit]"); b.disabled = true;
      try { const r = await api("POST", `${V6}/report`, { kind, id: target, reason: s.querySelector("input[name=mk6-rr]:checked")?.value, details: s.querySelector("#mk6-rd").value }); closeSheet(); toast(r.note || "وصل بلاغك"); say("أُرسل البلاغ"); done?.(); }
      catch (er) { b.disabled = false; s.querySelector("#mk6-re").textContent = errText(er); } });
  }

  /* =====================================================================
   * ORDER PAGE
   * ===================================================================== */
  async function order(v, o, role, opt) {
    let x; try { x = await api("GET", `${V6}/orders/${enc(o.id)}`); } catch { return; }
    if (!opt.live() || v.querySelector(".mk6-tl")) return;
    const steps = v.querySelector(".mk-steps"), acts = v.querySelector("#mk-acts");
    const T_IC = { paid: "lock", preparing: "box", shipped: "truck", arrived: "check" };
    if (!x.ended && x.timeline?.length) {
      const html = `<ol class="mk6-tl${x.timeline.length === 2 ? " two" : ""}" aria-label="مراحل الطلب">${x.timeline.map((s) => `<li class="${s.done ? "done" : ""}${s.current ? " cur" : ""}"${s.current ? ' aria-current="step"' : ""}><span class="dot" aria-hidden="true">${ic(T_IC[s.key] || "check")}</span><b>${h(s.label)}</b><small>${s.at ? h(when(s.at)) : s.done ? "تم" : s.current ? "الآن" : ""}</small></li>`).join("")}</ol>`
        + (x.tracking?.url || x.canPrepare ? `<div class="mk6-tla">${x.tracking?.url ? `<a class="btn sm" href="${h(x.tracking.url)}" target="_blank" rel="noopener noreferrer">${ic("truck")}تتبّع مع ${h(x.tracking.carrierName || "شركة الشحن")}</a>` : ""}${x.canPrepare ? `<button type="button" class="btn sm" id="mk6-prep">${ic("box")}بدأت التجهيز</button>` : ""}</div>` : "");
      if (steps) steps.outerHTML = html; else acts?.insertAdjacentHTML("beforebegin", html);
    }
    v.querySelector("#mk6-prep")?.addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { await api("POST", `${V6}/orders/${enc(o.id)}/preparing`, {}); toast("وصل المشتري تنبيه أنك تجهّز طلبه"); say("سُجّل بدء التجهيز"); opt.reload(); } catch (er) { b.disabled = false; toast(errText(er)); } });
    // quick actions: reorder · invoice · return
    const btns = [x.canReorder ? `<button type="button" class="btn ghost" id="mk6-again">${ic("mk6redo")}اطلب مرة ثانية</button>` : "", x.invoice ? `<button type="button" class="btn ghost" id="mk6-inv">${ic("mk6inv")}الفاتورة (PDF)</button>` : "",
      x.canReturn ? `<button type="button" class="btn ghost" id="mk6-ret">${ic("mk6ret")}طلب استرجاع</button>` : ""].join("");
    if (btns) acts?.insertAdjacentHTML("beforeend", btns);
    v.querySelector("#mk6-again")?.addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `${V6}/orders/${enc(o.id)}/reorder`, {}); window.MPMarketV5?.loadCount?.(true); toast(r.capped ? `أضفنا المتاح فقط (${cnt(r.qty)}) للسلة` : "أُضيف للسلة نفس طلبك"); say("أُضيف للسلة"); b.outerHTML = `<a class="btn" href="#/market/cart">${ic("cart")}افتح السلة</a>`; } catch (er) { b.disabled = false; toast(errText(er)); } });
    v.querySelector("#mk6-inv")?.addEventListener("click", () => invoiceSheet(o.id));
    v.querySelector("#mk6-ret")?.addEventListener("click", () => returnSheet(o.id, x.returnDays, opt.reload));
    if (x.returnRequest) acts?.insertAdjacentHTML("afterend", returnCard(x.returnRequest));
    wireReturn(v, x.returnRequest, opt.reload);
    if (x.conversationId && role !== "admin") chatPanel(v, x, opt);
  }

  /* ---------- order chat inline (the existing order conversation) ---------- */
  async function chatPanel(v, x, opt) {
    const anchor = v.querySelector("#mk-dsp"); if (!anchor) return;
    anchor.insertAdjacentHTML("beforebegin", `<section class="card mk6-chat" aria-labelledby="mk6-ch"><div class="mk6-chh"><h3 id="mk6-ch" class="u-m0 u-t-lg">${ic("comment")} محادثة الطلب</h3><a class="btn ghost sm" href="#/chat/${enc(x.conversationId)}">افتح المحادثة</a></div>
      <ol class="mk6-msgs" id="mk6-msgs" aria-live="polite"><li class="skel sm"></li></ol>
      ${x.replies?.length ? `<div class="mk6-qr" role="group" aria-label="ردود جاهزة">${x.replies.map((r, i) => `<button type="button" class="chip f" data-mk6-qr="${i}">${h(r.length > 34 ? r.slice(0, 34) + "…" : r)}</button>`).join("")}</div>` : ""}
      <form class="mk6-send" id="mk6-sf" novalidate><label class="mk-sr" for="mk6-st">اكتب رسالة للطرف الآخر</label><textarea id="mk6-st" rows="1" maxlength="2000" placeholder="اكتب رسالة…"></textarea><button type="submit" class="btn sm" aria-label="أرسل">${ic("send")}</button></form></section>`);
    const ol = v.querySelector("#mk6-msgs"), me = meId();
    const draw = async () => {
      let r; try { r = await api("GET", `/api/chat/conversations/${enc(x.conversationId)}/messages?limit=6`); } catch { ol.innerHTML = `<li class="mk6-sys">تعذّر تحميل الرسائل.</li>`; return; }
      if (!opt.live()) return;
      const ms = (r.messages || []).filter((m) => !m.deleted && m.text);
      ol.innerHTML = ms.length ? ms.map((m) => m.kind === "system" ? `<li class="mk6-sys">${h(m.text)}</li>` : `<li class="${m.from === me ? "me" : "them"}"><p dir="auto">${h(m.text)}</p><small>${h(when(m.at))}</small></li>`).join("") : `<li class="mk6-sys">ما فيه رسائل بعد. اسأل عن التوصيل أو أي تفصيل، والمحادثة محفوظة مع الطلب.</li>`;
    };
    draw();
    const ta = v.querySelector("#mk6-st");
    v.querySelectorAll("[data-mk6-qr]").forEach((b) => b.addEventListener("click", () => { ta.value = x.replies[Number(b.dataset.mk6Qr)]; ta.focus(); }));
    v.querySelector("#mk6-sf").addEventListener("submit", async (e) => { e.preventDefault(); const t = ta.value.trim(); if (!t) return ta.focus(); const b = e.currentTarget.querySelector("button"); b.disabled = true;
      try { await api("POST", `/api/chat/conversations/${enc(x.conversationId)}/messages`, { text: t }); ta.value = ""; say("أُرسلت الرسالة"); await draw(); } catch (er) { toast(errText(er)); } b.disabled = false; });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); v.querySelector("#mk6-sf").requestSubmit(); } });
  }

  /* ---------- returns ---------- */
  const RET_ACT = { accept: ["وافق على الاسترجاع", ""], reject: ["ارفض", "ghost"], received: ["استلمت المنتج", ""], close: ["أغلق الطلب", "ghost"], cancel: ["ألغِ طلب الاسترجاع", "ghost"], sent_back: ["أرسلت المنتج", ""] };
  function returnCard(r) {
    return `<section class="card mk6-ret" id="mk6-rc" aria-labelledby="mk6-rh"><div class="mk6-chh"><h3 id="mk6-rh" class="u-m0 u-t-lg">${ic("mk6ret")} طلب الاسترجاع</h3><span class="mk-chip sbadge ${["rejected", "cancelled"].includes(r.status) ? "" : r.status === "closed" ? "ok" : "warn"}">${h(r.statusLabel)}</span></div>
      ${r.steps.length ? `<ol class="mk6-rs">${r.steps.map((s) => `<li class="${s.done ? "done" : ""}">${h(s.label)}</li>`).join("")}</ol>` : ""}
      <p class="u-m0"><b>${h(r.reasonLabel)}</b> · <span dir="auto">${h(r.details)}</span></p>
      ${r.photos.length ? `<ul class="mk6-ph">${r.photos.map((p) => `<li><img src="${h(safeUrl(p.thumb || p.url))}" alt="صورة من المشتري" loading="lazy"></li>`).join("")}</ul>` : ""}
      ${r.sellerNote ? `<p class="mk6-note"><b>رد البائع:</b> ${h(r.sellerNote)}</p>` : ""}${r.tracking ? `<p class="mk6-note"><b>رقم شحنة الإرجاع:</b> <bdi dir="ltr">${h(r.tracking)}</bdi></p>` : ""}${r.adminNote ? `<p class="mk6-note"><b>ملاحظة الإدارة:</b> ${h(r.adminNote)}</p>` : ""}
      ${r.can.length ? `<form class="mk6-ra" id="mk6-ra" novalidate>${r.can.some((a) => ["accept", "reject"].includes(a)) ? fld("mk6-rn", "ملاحظة للمشتري (مطلوبة عند الرفض)", `<textarea id="mk6-rn" rows="2" maxlength="500" placeholder="مثلاً: أرسلها على عنوان المتجر خلال ٣ أيام"></textarea>`) : ""}${r.can.includes("sent_back") ? fld("mk6-rtk", "رقم شحنة الإرجاع (اختياري)", `<input id="mk6-rtk" maxlength="60" dir="ltr">`) : ""}<p class="mk-ferr" id="mk6-rae" role="alert"></p>
        <div class="mk-btns">${r.can.map((a) => `<button type="button" class="btn ${RET_ACT[a][1]}" data-mk6-ra="${a}">${RET_ACT[a][0]}</button>`).join("")}</div></form>` : ""}
      <p class="u-t-xs muted u-m0 u-mt6">الاسترجاع هنا طلب وتنسيق بين الطرفين. استرداد المبلغ يتم عبر الضمان: إن لم يكتمل الطلب بعد افتح نزاعاً من نفس الصفحة.</p></section>`;
  }
  function wireReturn(v, r, reload) {
    if (!r) return;
    v.querySelectorAll("[data-mk6-ra]").forEach((b) => b.addEventListener("click", async () => {
      const a = b.dataset.mk6Ra, err = v.querySelector("#mk6-rae"); err.textContent = "";
      v.querySelectorAll("[data-mk6-ra]").forEach((x) => { x.disabled = true; });
      try { await api("POST", `${V6}/returns/${enc(r.id)}`, { action: a, note: v.querySelector("#mk6-rn")?.value || "", tracking: v.querySelector("#mk6-rtk")?.value || "" }); toast("تحدّث طلب الاسترجاع"); say("تحدّث طلب الاسترجاع"); reload(); }
      catch (er) { err.textContent = errText(er); v.querySelectorAll("[data-mk6-ra]").forEach((x) => { x.disabled = false; }); }
    }));
  }
  const R_REASONS = { damaged: "وصل تالفاً", wrong_item: "وصلني منتج غير المطلوب", not_as_described: "مختلف عن الوصف أو الصور", missing_parts: "ناقص قطع أو ملحقات", changed_mind: "غيّرت رأيي", other: "سبب آخر" };
  function returnSheet(oid, days, done) {
    const ph = [];
    const s = sheet(`<div class="mk-sheet mk6-sheet" role="dialog" aria-modal="true" aria-labelledby="mk6-rst"><h3 id="mk6-rst" tabindex="-1" class="u-m0 u-mt4 u-mb8">${ic("mk6ret")} طلب استرجاع</h3>
      <ol class="mk6-how"><li><b>اطلب</b><span>اختر السبب وصوّر المشكلة</span></li><li><b>رد البائع</b><span>يوافق ويرسل لك عنوان الإرجاع</span></li><li><b>أرسل المنتج</b><span>وأضف رقم الشحنة</span></li><li><b>الاستلام</b><span>يؤكد البائع ويُغلق الطلب</span></li></ol>
      <form id="mk6-rqf" novalidate><p class="u-t-sm muted u-m0 u-mb8">متاح خلال ${cnt(days)} يوماً من التسليم. المبلغ لا يتحرك من هنا؛ إن احتجت استرداده والطلب لم يكتمل افتح نزاعاً.</p>
      <fieldset class="u-b0 u-p0 mk-f"><legend>السبب</legend>${Object.entries(R_REASONS).map(([k, l], i) => `<label class="mk-radio"><input type="radio" name="mk6-rq" value="${k}"${i ? "" : " checked"}> ${l}</label>`).join("")}</fieldset>
      ${fld("mk6-rqd", "اشرح المشكلة", `<textarea id="mk6-rqd" maxlength="1000" rows="3" aria-describedby="mk6-rqe"></textarea>`)}
      <div class="mk-f"><span>صور (حتى ٤)</span><ul class="mk6-ph" id="mk6-rqp"></ul><label class="btn ghost mk-add"><input type="file" id="mk6-rqi" accept="image/*" multiple><span aria-hidden="true">${ic("camera")}</span> أضف صوراً</label></div>
      <p class="mk-ferr" id="mk6-rqe" role="alert"></p><div class="mk-btns"><button type="submit" class="btn">أرسل الطلب</button><button type="button" class="btn ghost" id="mk6-rqx">إلغاء</button></div></form></div>`);
    s.querySelector("#mk6-rst").focus();
    const drawPh = () => { s.querySelector("#mk6-rqp").innerHTML = ph.map((p, i) => `<li>${p.url ? `<img src="${h(safeUrl(p.url))}" alt="صورة ${cnt(i + 1)}">` : `<span class="skel sm"></span>`}<button type="button" data-rm="${i}" aria-label="احذف الصورة ${cnt(i + 1)}">✕</button></li>`).join(""); s.querySelectorAll("#mk6-rqp [data-rm]").forEach((b) => b.addEventListener("click", () => { ph.splice(Number(b.dataset.rm), 1); drawPh(); })); };
    s.querySelector("#mk6-rqi").addEventListener("change", async (e) => { const fs = [...e.target.files].filter((f) => /^image\//.test(f.type)).slice(0, 4 - ph.length); e.target.value = "";
      for (const f of fs) { const slot = { id: null, url: null }; ph.push(slot); drawPh(); try { const m = (await api("POST", "/api/media", null, f)).media; slot.id = m.id; slot.url = m.thumb || m.url; } catch (er) { ph.splice(ph.indexOf(slot), 1); s.querySelector("#mk6-rqe").textContent = errText(er); } drawPh(); } });
    s.querySelector("#mk6-rqx").addEventListener("click", () => closeSheet());
    s.querySelector("#mk6-rqf").addEventListener("submit", async (e) => { e.preventDefault(); const d = s.querySelector("#mk6-rqd").value.trim(), err = s.querySelector("#mk6-rqe");
      if (d.length < 10) { err.textContent = "اشرح المشكلة بجملة على الأقل."; return s.querySelector("#mk6-rqd").focus(); }
      if (ph.some((p) => !p.id)) { err.textContent = "انتظر حتى يكتمل رفع الصور."; return; }
      const b = e.currentTarget.querySelector("button[type=submit]"); b.disabled = true;
      try { await api("POST", `${V6}/orders/${enc(oid)}/return`, { reason: s.querySelector("input[name=mk6-rq]:checked").value, details: d, photos: ph.map((p) => p.id) }); closeSheet(); toast("وصل طلب الاسترجاع للبائع"); say("أُرسل طلب الاسترجاع"); done(); }
      catch (er) { b.disabled = false; err.textContent = errText(er); } });
  }

  /* ---------- invoice (the browser prints it; «حفظ PDF» in the print dialog) ---------- */
  async function invoiceSheet(oid) {
    let x; try { x = await api("GET", `${V6}/orders/${enc(oid)}/invoice`); } catch (er) { toast(errText(er)); return; }
    const body = invoiceHtml(x);
    const s = sheet(`<div class="mk-sheet mk6-sheet" role="dialog" aria-modal="true" aria-labelledby="mk6-it"><h3 id="mk6-it" tabindex="-1" class="u-m0 u-mt4 u-mb8">${ic("mk6inv")} الفاتورة</h3>${body}
      <p class="u-t-xs muted">اضغط «اطبع أو احفظ PDF» واختر «حفظ كـ PDF» من نافذة الطباعة.</p><div class="mk-btns"><button type="button" class="btn" id="mk6-ip">${ic("mk6inv")}اطبع أو احفظ PDF</button><button type="button" class="btn ghost" id="mk6-ix">إغلاق</button></div></div>`);
    s.querySelector("#mk6-it").focus();
    s.querySelector("#mk6-ix").addEventListener("click", () => closeSheet());
    s.querySelector("#mk6-ip").addEventListener("click", () => {
      document.getElementById("mk6-print")?.remove();
      document.body.insertAdjacentHTML("beforeend", `<div id="mk6-print" dir="rtl" lang="ar">${body}</div>`);
      document.body.classList.add("mk6-printing");
      const end = () => { document.body.classList.remove("mk6-printing"); document.getElementById("mk6-print")?.remove(); removeEventListener("afterprint", end); };
      addEventListener("afterprint", end);
      setTimeout(() => { try { print(); } catch { /* no print dialog here */ } setTimeout(() => { if (!matchMedia("print").matches) end(); }, 1500); }, 60);
    });
  }
  function invoiceHtml(x) {
    const st = { paid_held: "مدفوع · محفوظ بالضمان", shipped: "مدفوع · مشحون", delivered: "مدفوع · سُلّم", completed: "مكتمل", disputed: "عليه نزاع" }[x.status] || "";
    return `<article class="mk6-inv"><header><div><b class="nm">مجتمع بلس · السوق</b><small>فاتورة طلب</small></div><dl><div><dt>رقم الفاتورة</dt><dd><bdi dir="ltr">${h(x.number)}</bdi></dd></div><div><dt>التاريخ</dt><dd>${h(day(x.issuedAt))}</dd></div><div><dt>رقم الطلب</dt><dd><bdi dir="ltr">${h(x.orderId)}</bdi></dd></div></dl></header>
      <div class="pt"><div><small>البائع</small><b>${h(x.seller?.name || "")}</b><bdi dir="ltr">@${h(x.seller?.handle || "")}</bdi></div><div><small>المشتري</small><b>${h(x.buyer?.name || "")}</b><bdi dir="ltr">@${h(x.buyer?.handle || "")}</bdi>${x.shipTo ? `<span>${h([x.shipTo.city, x.shipTo.district, x.shipTo.street].filter(Boolean).join("، "))}</span>` : ""}</div></div>
      <table><thead><tr><th scope="col">المنتج</th><th scope="col">الكمية</th><th scope="col">سعر الوحدة</th><th scope="col">المجموع</th></tr></thead><tbody>${x.lines.map((l) => `<tr><td>${h(l.title)}${l.variant ? `<small>${h(l.variant)}</small>` : ""}</td><td>${cnt(l.qty)}</td><td>${pi(l.unitPrice)}</td><td>${pi(l.total)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row" colspan="3">الإجمالي</th><td><b>${pi(x.total)}</b></td></tr></tfoot></table>
      <p class="ft">${st ? `<b>${h(st)}</b> · ` : ""}${h(x.note)}</p></article>`;
  }

  /* =====================================================================
   * STOREFRONT
   * ===================================================================== */
  async function front(v, S, liveF) {
    const hd = S?.seller?.handle; if (!hd) return;
    let x; try { x = await api("GET", `${V6}/store/${enc(hd)}`); } catch { return; }
    if (!liveF() || v.querySelector(".mk6-story,.mk6-st-t")) return;
    if (x.tier) {
      const bs = v.querySelector(".st-badges");
      if (bs) bs.insertAdjacentHTML("afterbegin", `<li class="st-badge mk6-st-t">${tierPill(x.tier, "in")}</li>`);
      else v.querySelector(".st-trust")?.insertAdjacentHTML("afterend", `<ul class="st-badges mk6-st-t" aria-label="شارات المتجر"><li class="st-badge">${tierPill(x.tier, "in")}</li></ul>`);
    }
    if (x.shortPath) v.querySelector(".st-acts")?.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost mk6-sl" id="mk6-sl" aria-label="انسخ رابط المتجر المختصر">${ic("mk6link")}<bdi dir="ltr">${h(decodeURIComponent(x.shortPath))}</bdi></button>`);
    v.querySelector("#mk6-sl")?.addEventListener("click", () => copy(shortUrl(x.shortPath), "نُسخ رابط المتجر المختصر"));
    if (x.story || x.founded || x.city) {
      const html = `<section class="st-sec mk6-story" aria-labelledby="mk6-sth"><div class="st-sh"><h3 id="mk6-sth">من نحن</h3></div><div class="card mk6-stc">${x.story ? `<p dir="auto">${h(x.story)}</p>` : ""}<ul class="mk6-facts">${x.founded ? `<li>${ic("mk6cal")}منذ ${h(arN(x.founded).replace(/٬/g, ""))}</li>` : ""}${x.city ? `<li>${ic("mapPin")}${h(x.city)}</li>` : ""}${x.tier ? `<li>${ic(TIER_IC)}${h(x.tier.label)}</li>` : ""}</ul></div></section>`;
      const about = v.querySelector(".st-s-about");
      if (about) about.insertAdjacentHTML("beforebegin", html); else (v.querySelector(".st-s-policies") || v.querySelector(".st-sec:last-of-type"))?.insertAdjacentHTML("afterend", html);
    }
    if (!x.mine && meId()) {
      v.querySelector(".wrap")?.insertAdjacentHTML("beforeend", `<p class="mk6-repst"><button type="button" class="btn ghost sm"${x.reported ? " disabled" : ""}>${ic("flag")}${x.reported ? "أبلغت عن المتجر" : "إبلاغ عن المتجر"}</button></p>`);
      v.querySelector(".mk6-repst button").addEventListener("click", (e) => reportSheet("store", x.handle, x.reportReasons, () => { e.currentTarget.disabled = true; }));
    }
  }

  /* =====================================================================
   * SELLER DASHBOARD
   * ===================================================================== */
  const W = ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
  const M_ = { sales: ["المبيعات", (n) => `${arN(n)} π`], visits: ["الزيارات", (n) => arN(n)], conversion: ["التحويل", (n) => (n == null ? "—" : `${arN(n)}٪`)] };
  function chart(series, metric, range) {
    const vals = series.map((s) => Number(s[metric]) || 0), mx = Math.max(...vals, metric === "conversion" ? 1 : 1), n = vals.length, Wd = 320, Hd = 120, gap = n > 10 ? 2 : 6, bw = (Wd - gap * (n - 1)) / n;
    const bars = vals.map((x, i) => { const bh = Math.max(x ? 3 : 1, (x / mx) * (Hd - 8)); return `<rect x="${(Wd - (i + 1) * bw - i * gap).toFixed(1)}" y="${(Hd - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${n > 10 ? 1.5 : 4}" class="${x === mx && x ? "hi" : ""}"><title>${h(series[i].day)}: ${h(M_[metric][1](series[i][metric]))}</title></rect>`; }).join("");
    const lab = range === "week" ? series.map((s) => W[new Date(s.day + "T12:00:00Z").getUTCDay()]) : series.map((s, i) => (i % 5 === 0 || i === n - 1 ? arN(Number(s.day.slice(8))) : ""));
    return `<figure class="mk6-ch"><svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none" role="img" aria-label="${h(M_[metric][0])}: ${h(vals.map((x, i) => `${series[i].day} ${M_[metric][1](series[i][metric])}`).join("، "))}">${bars}</svg><ol class="mk6-chx${n > 10 ? " m" : ""}" aria-hidden="true">${lab.map((l) => `<li>${h(l)}</li>`).join("")}</ol></figure>`;
  }
  async function perf(p, liveF) {
    const st = { range: "week", metric: "sales" };
    p.innerHTML = `<div class="mk6-perf"><div class="mk6-ph1"><div class="mk3-seg" role="radiogroup" aria-label="المدة">${[["week", "آخر ٧ أيام"], ["month", "آخر ٣٠ يوماً"]].map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === st.range}" data-mk6-r="${k}">${l}</button>`).join("")}</div></div><div id="mk6-pb"><div class="skel"></div><div class="skel"></div></div></div>`;
    const box = p.querySelector("#mk6-pb");
    const load = async () => {
      box.setAttribute("aria-busy", "true");
      let d, me, sch; try { [d, me, sch] = await Promise.all([api("GET", `${V6}/insights?range=${st.range}`), api("GET", `${V6}/store/me`).catch(() => null), api("GET", `${V6}/schedule`).catch(() => null)]); } catch (e) { if (liveF()) box.innerHTML = U.errBox(e); return; }
      if (!liveF()) return;
      box.removeAttribute("aria-busy");
      const t = d.totals, tr = d.trend, kpi = (k, l, val, trd) => `<button type="button" class="mk6-k" role="tab" aria-selected="${st.metric === k}" data-mk6-m="${k}"><span class="l">${l}</span><span class="v">${val}</span><span class="d">${trd == null ? "—" : `${trd >= 0 ? "▲" : "▼"} ${h(arN(Math.abs(trd)))}٪`}</span></button>`;
      const srcMax = Math.max(1, ...d.sources.map((s) => s.visits));
      const tp = me?.tierProgress;
      box.innerHTML = `<div class="mk6-ks" role="tablist" aria-label="المؤشرات">${kpi("sales", "المبيعات", `${h(arN(t.sales))}<i>π</i>`, tr.sales)}${kpi("visits", "زيارات المنتجات", h(arN(t.visits)), tr.visits)}${kpi("conversion", "نسبة التحويل", t.conversion == null ? "—" : `${h(arN(t.conversion))}٪`, null)}</div>
        <section class="card mk6-cc" aria-labelledby="mk6-cch"><div class="hd"><b id="mk6-cch">${M_[st.metric][0]}</b><span>${cnt(t.orders)} طلب · ${cnt(t.visits)} زيارة</span></div><div id="mk6-chart">${chart(d.series, st.metric, d.range)}</div>${!t.visits && !t.orders ? `<p class="mk6-none">${ic("info")}<span>ما فيه زيارات أو طلبات في هذه المدة بعد. شارك رابط متجرك في مجتمعاتك.</span></p>` : ""}</section>
        <div class="mk6-two"><section class="card mk6-top" aria-labelledby="mk6-tph"><h3 id="mk6-tph" class="u-m0 u-mb8 u-t-lg">${ic("mk6chart")} أفضل المنتجات</h3>${d.top.length ? `<ol>${d.top.map((x) => `<li><a href="#/market/item/${enc(x.id)}">${h(x.title)}</a><span>${cnt(x.orders)} طلب · ${pi(x.sales)} · ${cnt(x.visits)} زيارة${x.conversion != null ? ` · ${h(arN(x.conversion))}٪` : ""}</span></li>`).join("")}</ol>` : `<p class="muted u-m0">تظهر هنا منتجاتك الأكثر بيعاً وزيارة.</p>`}</section>
        <section class="card mk6-src" aria-labelledby="mk6-srh"><h3 id="mk6-srh" class="u-m0 u-mb8 u-t-lg">${ic("eye")} مصادر الزيارات</h3>${d.sources.length ? `<ul>${d.sources.map((s) => `<li><span class="n">${h(SRC[s.src] || s.src)}</span><span class="b" aria-hidden="true"><i class="w${Math.max(1, Math.round((s.visits / srcMax) * 10))}"></i></span><span class="v">${cnt(s.visits)} · ${h(arN(s.pct))}٪</span></li>`).join("")}</ul>` : `<p class="muted u-m0">نعرف من وين جاء زوارك (البحث، المتجر، المشاركة…) أول ما تبدأ الزيارات.</p>`}</section></div>
        ${tp ? `<section class="card mk6-tp" aria-labelledby="mk6-tph2"><h3 id="mk6-tph2" class="u-m0 u-mb6 u-t-lg">${ic(TIER_IC)} شارة «بائع موثق»</h3><p class="u-m0">${me.tier ? `شارتك الآن: ${tierPill(me.tier)}` : "ما عندك شارة بعد."}</p>${tp.next ? `<p class="u-m0 u-mt6 u-t-sm">للوصول إلى «${h(tp.next.label)}»: ${tp.todo.map((x) => h(x)).join(" · ")}</p>` : `<p class="u-m0 u-mt6 u-t-sm">وصلت لأعلى شارة، حافظ عليها.</p>`}<details class="u-mt6"><summary class="u-t-sm">كيف تُحسب الشارة؟</summary><ul class="u-t-sm mk6-rule"><li>برونزي: ٣ طلبات مكتملة، تقييم ٤ فأعلى، حساب عمره ١٤ يوماً.</li><li>فضي: ١٥ طلباً، ٥ تقييمات بمتوسط ٤٫٥، ٦٠ يوماً، بلا نزاع خاسر في ١٨٠ يوماً.</li><li>ذهبي: ٥٠ طلباً، ٢٠ تقييماً بمتوسط ٤٫٧، ١٨٠ يوماً، بلا نزاع خاسر في ١٨٠ يوماً.</li></ul></details></section>` : ""}
        ${sch?.items?.length ? `<section class="card" aria-labelledby="mk6-sch"><h3 id="mk6-sch" class="u-m0 u-mb8 u-t-lg">${ic("mk6cal")} منتجات مجدولة</h3><ul class="mk6-sl2">${sch.items.map((x) => `<li><a href="#/market/edit/${enc(x.listingId)}">${h(x.title)}</a><span>${h(when(x.publishAt))}</span><button type="button" class="btn ghost sm" data-mk6-us="${h(x.listingId)}">ألغِ الجدولة</button></li>`).join("")}</ul></section>` : ""}`;
      box.querySelectorAll("[data-mk6-m]").forEach((b) => b.addEventListener("click", () => { st.metric = b.dataset.mk6M; box.querySelectorAll("[data-mk6-m]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); box.querySelector("#mk6-cch").textContent = M_[st.metric][0]; box.querySelector("#mk6-chart").innerHTML = chart(d.series, st.metric, d.range); }));
      box.querySelectorAll("[data-mk6-us]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { await api("DELETE", `${V6}/listings/${enc(b.dataset.mk6Us)}/schedule`); toast("ألغيت الجدولة، المنتج باقٍ مسودة"); load(); } catch (er) { b.disabled = false; toast(errText(er)); } }));
    };
    p.querySelectorAll("[data-mk6-r]").forEach((b) => b.addEventListener("click", () => { st.range = b.dataset.mk6R; p.querySelectorAll("[data-mk6-r]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); load(); }));
    load();
  }
  /* bulk price / stock / delete on the v4 selection bar; duplicate per row */
  function bulk(p, rows, reload) {
    const bar = p.querySelector("#mk4-bkb");
    if (bar && !bar.querySelector("[data-mk6-b]")) {
      bar.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost sm" data-mk6-b="price">${ic("tag")}السعر</button><button type="button" class="btn ghost sm" data-mk6-b="stock">${ic("box")}المخزون</button><button type="button" class="btn ghost sm mk-danger" data-mk6-b="delete">حذف</button>`);
      bar.querySelectorAll("[data-mk6-b]").forEach((b) => b.addEventListener("click", () => {
        const ids = [...p.querySelectorAll("[data-bkid]:checked")].map((x) => x.dataset.bkid);
        if (!ids.length) return toast("حدّد منتجاً واحداً على الأقل");
        bulkSheet(b.dataset.mk6B, ids, rows, reload);
      }));
    }
    if (!p._mk6dup) { p._mk6dup = 1; p.addEventListener("click", async (e) => { const b = e.target.closest("[data-mk6-dup]"); if (!b) return; b.disabled = true;
      try { const r = await api("POST", `${V6}/listings/${enc(b.dataset.mk6Dup)}/duplicate`); toast("نسخنا المنتج كمسودة، عدّلها وانشرها"); say("نُسخ المنتج"); location.hash = `#/market/edit/${enc(r.listing.id)}`; } catch (er) { b.disabled = false; toast(errText(er)); } }); }
  }
  function bulkSheet(action, ids, rows, reload) {
    const n = ids.length, word = n === 1 ? "منتج واحد" : n === 2 ? "منتجين" : `${cnt(n)} منتجات`;
    const t = { price: "تعديل السعر", stock: "تعديل المخزون", delete: "حذف المنتجات" }[action];
    const s = sheet(`<div class="mk-sheet mk6-sheet" role="dialog" aria-modal="true" aria-labelledby="mk6-bt"><h3 id="mk6-bt" tabindex="-1" class="u-m0 u-mt4 u-mb8">${t} · ${word}</h3><form id="mk6-bf" novalidate>
      ${action === "price" ? `<div class="mk3-seg u-mb8" role="radiogroup" aria-label="طريقة التعديل"><button type="button" role="radio" aria-checked="true" data-mode="pct">نسبة ٪</button><button type="button" role="radio" aria-checked="false" data-mode="set">سعر ثابت</button></div>${fld("mk6-bv", `<span id="mk6-bl">النسبة (مثلاً -10 للخصم أو 5 للزيادة)</span>`, `<input type="number" id="mk6-bv" step="any" inputmode="decimal" dir="ltr" required>`)}`
      : action === "stock" ? fld("mk6-bv", "الكمية الجديدة لكل منتج", `<input type="number" id="mk6-bv" min="0" step="1" inputmode="numeric" dir="ltr" required>`, "المنتجات اللي لها خيارات (مقاسات وألوان) تُعدّل من خياراتها.")
      : `<p class="u-m0">تختفي من السوق ونتائج البحث. الطلبات القائمة لا تتأثر.</p>`}
      <ul class="mk6-bl">${ids.slice(0, 5).map((id) => `<li>${h(rows.find((x) => x.id === id)?.title || id)}</li>`).join("")}${n > 5 ? `<li>و${cnt(n - 5)} غيرها</li>` : ""}</ul>
      <p class="mk-ferr" id="mk6-be" role="alert"></p><div class="mk-btns"><button type="submit" class="btn${action === "delete" ? " mk-danger" : ""}">${action === "delete" ? "احذف" : "طبّق"}</button><button type="button" class="btn ghost" id="mk6-bx">إلغاء</button></div></form></div>`);
    s.querySelector("#mk6-bt").focus();
    let mode = "pct";
    s.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; s.querySelectorAll("[data-mode]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); s.querySelector("#mk6-bl").textContent = mode === "pct" ? "النسبة (مثلاً -10 للخصم أو 5 للزيادة)" : "السعر الجديد (Pi)"; }));
    s.querySelector("#mk6-bx").addEventListener("click", () => closeSheet());
    s.querySelector("#mk6-bf").addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button[type=submit]"), err = s.querySelector("#mk6-be"), val = s.querySelector("#mk6-bv")?.value;
      if (action !== "delete" && (val === "" || val == null)) { err.textContent = "اكتب القيمة."; return; }
      b.disabled = true;
      try { const r = await api("POST", `${V6}/listings/bulk`, { ids, action, mode, value: Number(val) }); closeSheet();
        toast(r.failed.length ? `تم ${cnt(r.done.length)} من ${cnt(ids.length)} · ${r.failed[0].error}` : action === "delete" ? `حذفت ${word}` : `حدّثت ${word}`); say("تم التعديل الجماعي"); reload(); }
      catch (er) { b.disabled = false; err.textContent = errText(er); } });
  }
  async function returnsList(host, liveF) {
    host.innerHTML = `<div class="skel"></div>`;
    let r; try { r = await api("GET", `${V6}/returns?role=seller&status=all`); } catch (e) { if (liveF()) host.innerHTML = U.errBox(e); return; }
    if (!liveF()) return;
    host.innerHTML = r.items.length ? `<ul class="card mk-list">${r.items.map((x) => `<li class="mk-row"><div class="grow"><a href="#/market/orders/${enc(x.orderId)}">${h(x.title || "طلب")}</a><div class="u-t-sm muted">${h(x.reasonLabel)}${x.buyer?.handle ? ` · <bdi dir="ltr">@${h(x.buyer.handle)}</bdi>` : ""} · ${h(day(x.updatedAt))}</div></div><div class="mk-side"><span class="mk-chip sbadge ${RETURN_OPEN_.includes(x.status) ? "warn" : ""}">${h(x.statusLabel)}</span></div></li>`).join("")}</ul>`
      : `<div class="empty mk-empty mk4-none"><span class="empty-t">ما فيه طلبات استرجاع</span><span class="empty-x">إذا طلب مشترٍ استرجاع منتج يظهر هنا مع خطواته وصوره.</span></div>`;
  }
  const RETURN_OPEN_ = ["requested", "accepted", "sent_back", "received"];
  /* store story + short link (in «متجري») */
  async function storeProfile(box) {
    if (!box) return;
    let d; try { d = await api("GET", `${V6}/store/me`); } catch { return; }
    if (!box.isConnected) return;
    const P = d.profile;
    box.innerHTML = `<section class="card mk6-spf" aria-labelledby="mk6-sph"><h3 id="mk6-sph" class="u-m0 u-mb6 u-t-lg">${ic("store")} «من نحن» والرابط المختصر</h3><p class="u-m0 u-mb8 muted u-t-sm">قصتك تظهر في متجرك تحت «من نحن»، والرابط المختصر سهل تشاركه في المجتمعات.</p>
      <form id="mk6-spf" novalidate>${fld("mk6-sps", "قصة المتجر", `<textarea id="mk6-sps" maxlength="2000" rows="4" placeholder="كيف بدأت؟ وش يميّز منتجاتك؟">${h(P.story)}</textarea>`)}
      <div class="mk-2c">${fld("mk6-spy", "سنة التأسيس", `<input type="number" id="mk6-spy" min="1950" max="2100" inputmode="numeric" dir="ltr" value="${h(P.founded ?? "")}">`)}${fld("mk6-spc", "المدينة", `<input type="text" id="mk6-spc" maxlength="40" value="${h(P.city)}">`)}</div>
      ${fld("mk6-spl", "الرابط المختصر", `<div class="mk6-slug"><bdi dir="ltr" class="pre">${h(location.host)}/s/</bdi><input type="text" id="mk6-spl" maxlength="40" value="${h(P.slug || "")}" placeholder="مثلاً: عبايات-نورة" autocomplete="off"></div>`, "من ٣ إلى ٤٠ حرفاً، عربي أو إنجليزي أو أرقام وشرطة.")}
      <p class="mk-ferr" id="mk6-spe" role="alert"></p><div class="mk-btns"><button type="submit" class="btn">احفظ</button>${P.shortPath ? `<button type="button" class="btn ghost" id="mk6-spcp">${ic("mk6link")}انسخ الرابط</button>` : ""}</div></form></section>`;
    box.querySelector("#mk6-spcp")?.addEventListener("click", () => copy(shortUrl(P.shortPath), "نُسخ رابط المتجر المختصر"));
    box.querySelector("#mk6-spf").addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button[type=submit]"), err = box.querySelector("#mk6-spe"); b.disabled = true; err.textContent = "";
      try { const r = await api("PUT", `${V6}/store/me`, { story: box.querySelector("#mk6-sps").value, founded: box.querySelector("#mk6-spy").value, city: box.querySelector("#mk6-spc").value, slug: box.querySelector("#mk6-spl").value });
        toast(r.profile.shortPath ? `حُفظ. رابطك: ${location.host}${decodeURIComponent(r.profile.shortPath)}` : "حُفظت قصة متجرك"); say("حُفظ"); storeProfile(box); }
      catch (er) { b.disabled = false; err.textContent = errText(er); } });
  }

  /* =====================================================================
   * ADD / EDIT PRODUCT
   * ===================================================================== */
  const DKEY = (id) => "mp.mk6.draft." + (id || "new");
  function form(v, L, f, edit, imgs, redraw) {
    const $ = (q) => v.querySelector(q);
    if (!f || $(".mk6-ai")) return;
    const key = DKEY(edit ? L.id : null);
    /* 1. AI from the first photo */
    $("#mk-w-images")?.insertAdjacentHTML("afterend", `<section class="mk6-ai" aria-labelledby="mk6-aih"><div class="hd">${ic("sparkle")}<div><b id="mk6-aih">اكتب لي من الصورة</b><small>يقرأ الذكاء صورتك الأولى ويقترح عنواناً ووصفاً، بحسابك في مركز الذكاء.</small></div><button type="button" class="btn sm" id="mk6-aib">${ic("sparkle")}اقترح</button></div><div id="mk6-aio" aria-live="polite"></div></section>`);
    $("#mk6-aib").addEventListener("click", async (e) => {
      const b = e.currentTarget, out = $("#mk6-aio"), first = (imgs || []).find((x) => x.id);
      if (!first) { out.innerHTML = `<p class="mk6-none">${ic("camera")}<span>أضف صورة للمنتج أولاً.</span></p>`; return; }
      b.disabled = true; out.innerHTML = `<div class="skel sm"></div>`;
      try {
        const r = await api("POST", `${V6}/ai/describe`, { mediaId: first.id });
        out.innerHTML = `<div class="mk-adv-card"><span class="mk-adv-t">${h(r.title)}</span><p dir="auto">${h(r.description)}</p><div class="mk-adv-acts"><button type="button" class="btn sm" id="mk6-aiu">استخدمه</button><button type="button" class="btn ghost sm" id="mk6-aiz">تجاهل</button></div></div>`;
        $("#mk6-aiu").addEventListener("click", () => {
          const set = (sel, val) => { const el = $(sel); if (!el || val == null || val === "") return; el.value = val; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
          set("#mk-title", r.title); set("#mk-description", r.description); if (r.category && !$("#mk-category").value) set("#mk-category", r.category); if (r.condition) set("#mk-condition", r.condition);
          out.innerHTML = ""; toast("كتبنا العنوان والوصف، راجعها قبل النشر"); say("أُضيف العنوان والوصف"); $("#mk-title").focus();
        });
        $("#mk6-aiz").addEventListener("click", () => { out.innerHTML = ""; });
      } catch (er) { out.innerHTML = aiHint(er) || `<p class="mk-ferr" role="alert">${h(errText(er))}</p>`; }
      b.disabled = false;
    });
    /* 2. price suggestion from similar products (no AI) */
    const pw = $("#mk-w-price");
    pw?.insertAdjacentHTML("beforeend", `<div class="mk6-ps" id="mk6-ps" aria-live="polite" hidden></div>`);
    let pt, lastQ = "";
    const suggest = () => { clearTimeout(pt); pt = setTimeout(async () => {
      const t = $("#mk-title").value.trim(), c = $("#mk-category").value, box = $("#mk6-ps"); if (!box) return;
      const q = `${t}|${c}|${$("#mk-condition")?.value || ""}`; if (q === lastQ) return; lastQ = q;
      if (t.length < 3 || !c) { box.hidden = true; return; }
      try { const r = await api("GET", `${V6}/price-suggest?title=${enc(t)}&category=${enc(c)}&condition=${enc($("#mk-condition")?.value || "")}${edit ? `&exclude=${enc(L.id)}` : ""}`);
        if (r.none) { box.hidden = true; return; }
        box.hidden = false;
        box.innerHTML = `${ic("tag")}<span>${r.basis === "similar" ? `${cnt(r.n)} منتج مشابه` : `${cnt(r.n)} منتج في نفس الفئة`} تُباع بين <b>${h(arN(r.low))}</b> و<b>${h(arN(r.high))}</b> π · المقترح <b>${h(arN(r.mid))} π</b></span><button type="button" class="btn ghost sm" id="mk6-psu">استخدم ${h(arN(r.mid))}</button>`;
        $("#mk6-psu").addEventListener("click", () => { const el = $("#mk-price"); el.value = r.mid; el.dispatchEvent(new Event("input", { bubbles: true })); toast("وضعنا السعر المقترح"); });
      } catch { box.hidden = true; } }, 600); };
    ["#mk-title", "#mk-category", "#mk-condition"].forEach((s) => { $(s)?.addEventListener("input", suggest); $(s)?.addEventListener("change", suggest); });
    suggest();
    /* 3. scheduled publishing (new listings and drafts) */
    const sub = $(".mk-submit");
    if (sub && (!edit || L.status === "draft")) {
      const min = new Date(Date.now() + 10 * 6e4), pad = (n) => String(n).padStart(2, "0"), loc = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      sub.insertAdjacentHTML("beforebegin", `<details class="mk6-schf" id="mk6-schf"><summary>${ic("mk6cal")}<span>جدولة النشر</span></summary><label class="mk-radio"><input type="checkbox" id="mk6-sco"> انشره تلقائياً في وقت محدد</label>${fld("mk6-sca", "وقت النشر", `<input type="datetime-local" id="mk6-sca" min="${loc(min)}" value="${loc(new Date(Date.now() + 3600e3))}" disabled>`, "يُحفظ المنتج مسودة، ويُنشر وحده في الوقت ويوصل متابعيك تنبيه.")}</details>`);
      $("#mk6-sco").addEventListener("change", (e) => { $("#mk6-sca").disabled = !e.target.checked; const sv = $("#mk-save"); if (sv) sv.textContent = e.target.checked ? "جدول النشر" : edit ? "حفظ التغييرات" : "نشر الإعلان"; });
    }
    /* 4. «كيف يراه المشتري» */
    sub?.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost" id="mk6-pv">${ic("eye")}كيف يراه المشتري</button>`);
    $("#mk6-pv")?.addEventListener("click", () => previewSheet(v, imgs));
    /* 5. auto-saved draft on this device */
    const read = () => ({ t: Date.now(), kind: f.querySelector("input[name=kind]:checked")?.value, title: $("#mk-title").value, description: $("#mk-description").value, price: $("#mk-price").value, quantity: $("#mk-quantity").value,
      category: $("#mk-category").value, condition: $("#mk-condition")?.value, delivery: $("#mk-delivery").value, location: $("#mk-location").value, images: (imgs || []).filter((x) => x.id).map((x) => ({ id: x.id, url: x.url })) });
    let saved = null; try { saved = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* private mode */ }
    if (saved && Date.now() - saved.t < 14 * 864e5 && (saved.title || saved.description) && (!edit || saved.title !== L.title || saved.description !== (L.description || ""))) {
      $("#mk-form")?.insertAdjacentHTML("afterbegin", `<div class="mk6-draft" role="status">${ic("pen")}<span>عندك مسودة محفوظة على هذا الجهاز من ${h(when(new Date(saved.t).toISOString()))}</span><button type="button" class="btn sm" id="mk6-dr">استرجعها</button><button type="button" class="btn ghost sm" id="mk6-dz">احذفها</button></div>`);
      $("#mk6-dr").addEventListener("click", () => {
        const set = (sel, val) => { const el = $(sel); if (!el || val == null) return; el.value = val; el.dispatchEvent(new Event("change", { bubbles: true })); };
        const k = f.querySelector(`input[name=kind][value="${saved.kind}"]`); if (k) { k.checked = true; k.dispatchEvent(new Event("change", { bubbles: true })); }
        set("#mk-title", saved.title); set("#mk-description", saved.description); set("#mk-price", saved.price); set("#mk-quantity", saved.quantity); set("#mk-category", saved.category); set("#mk-condition", saved.condition); set("#mk-delivery", saved.delivery); set("#mk-location", saved.location);
        if (Array.isArray(saved.images) && saved.images.length && imgs && !imgs.length) { saved.images.slice(0, 8).forEach((x) => imgs.push({ id: x.id, url: x.url })); redraw?.(); }
        $(".mk6-draft")?.remove(); toast("رجّعنا مسودتك"); say("استُرجعت المسودة"); suggest();
      });
      $("#mk6-dz").addEventListener("click", () => { try { localStorage.removeItem(key); } catch { /* private mode */ } $(".mk6-draft")?.remove(); });
    }
    let st;
    const save = () => { clearTimeout(st); st = setTimeout(() => { if (!f.isConnected) return; try { localStorage.setItem(key, JSON.stringify(read())); } catch { /* full or private */ } const n = $("#mk6-as"); if (n) { n.textContent = "حُفظت المسودة تلقائياً"; n.hidden = false; } }, 1200); };
    f.addEventListener("input", save); f.addEventListener("change", save);
    sub?.insertAdjacentHTML("afterend", `<p class="u-t-xs muted mk6-as" id="mk6-as" role="status" hidden></p>`);
    f._mk6key = key;
  }
  /** called by market-ui before saving: an ISO publish time when the seller scheduled it (the listing is then saved as a draft) */
  function sched(f) {
    const on = f?.querySelector("#mk6-sco")?.checked, val = f?.querySelector("#mk6-sca")?.value;
    if (!on || !val) return null;
    const t = new Date(val).getTime();
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  async function afterSave(f, lid, at) {
    try { localStorage.removeItem(f?._mk6key || DKEY(null)); } catch { /* private mode */ }
    if (at && lid) await api("POST", `${V6}/listings/${enc(lid)}/schedule`, { at });
  }
  function previewSheet(v, imgs) {
    const $ = (q) => v.querySelector(q), t = $("#mk-title").value.trim() || "عنوان المنتج", p = Number($("#mk-price").value) || 0, d = $("#mk-description").value.trim(), c = $("#mk-category").value, del = $("#mk-delivery")?.selectedOptions?.[0]?.textContent || "";
    const img = (imgs || []).find((x) => x.url);
    const s = sheet(`<div class="mk-sheet mk6-sheet" role="dialog" aria-modal="true" aria-labelledby="mk6-pvt"><h3 id="mk6-pvt" tabindex="-1" class="u-m0 u-mt4 u-mb8">${ic("eye")} كيف يراه المشتري</h3>
      <p class="u-t-sm muted u-m0 u-mb8">في القوائم:</p><div class="mk6-pvc"><div class="pc"><div class="pc-im">${img ? `<img src="${h(safeUrl(img.url))}" alt="">` : `<span class="mk6-noimg">${ic("camera")}</span>`}</div><div class="pc-b"><b class="pc-t">${h(t)}</b>${piA(p)}</div></div></div>
      <p class="u-t-sm muted u-m0 u-mt10 u-mb8">في صفحة المنتج:</p><article class="card mk6-pvp"><h4 class="u-m0">${h(t)}</h4><div class="mk-price">${piA(p, "pp")}</div><p class="u-t-sm muted u-m0">${c ? h(CAT[c] || c) : "بدون فئة"}${del ? ` · ${h(del)}` : ""}</p><p dir="auto" class="u-pre">${h(d || "بدون وصف بعد. الوصف الواضح يرفع المبيعات.")}</p></article>
      <div class="mk-btns"><button type="button" class="btn" id="mk6-pvx">رجوع للتعديل</button></div></div>`);
    s.querySelector("#mk6-pvt").focus();
    s.querySelector("#mk6-pvx").addEventListener("click", () => closeSheet());
  }

  /* =====================================================================
   * ADMIN: #/admin/market/returns
   * ===================================================================== */
  async function adminReturns() {
    const v = view, tok = (v._mk = { h: location.hash }), live = () => v._mk === tok;
    v.innerHTML = `<div class="wrap mk-page mk5-adm">${U.back("#/admin", "الإدارة")}<h2 id="mk-h" tabindex="-1">${ic("mk6ret")} طلبات الاسترجاع</h2><nav class="mk5-atabs"><a href="#/admin/market/disputes">نزاعات السوق</a><a href="#/admin/market/banners">البانرات</a><a href="#/admin/market/returns" aria-current="page">الاسترجاع</a></nav><div id="mk6-ar"><div class="skel"></div></div></div>`;
    U.focusH();
    let r; try { r = await api("GET", "/api/admin/market/returns?status=all"); } catch (e) { if (live()) v.querySelector("#mk6-ar").innerHTML = U.errBox(e); return; }
    if (!live()) return;
    const box = v.querySelector("#mk6-ar");
    box.innerHTML = r.items.length ? `<ul class="card mk-list">${r.items.map((x) => `<li class="mk-row"><div class="grow"><a href="#/market/orders/${enc(x.orderId)}">${h(x.title || x.orderId)}</a><div class="u-t-sm muted">${h(x.reasonLabel)} · <bdi dir="ltr">@${h(x.buyer?.handle || "")}</bdi> ← <bdi dir="ltr">@${h(x.seller?.handle || "")}</bdi> · ${h(day(x.updatedAt))}</div><div class="u-t-sm" dir="auto">${h(x.details)}</div></div><div class="mk-side"><span class="mk-chip sbadge">${h(x.statusLabel)}</span>${x.can.includes("close") ? `<button type="button" class="btn ghost sm" data-mk6-ac="${h(x.id)}">أغلق</button>` : ""}</div></li>`).join("")}</ul>` : `<div class="empty mk-empty mk4-none"><span class="empty-t">ما فيه طلبات استرجاع</span></div>`;
    box.querySelectorAll("[data-mk6-ac]").forEach((b) => b.addEventListener("click", () => U.confirmSheet("إغلاق طلب الاسترجاع؟", "يُغلق الطلب بملاحظة من الإدارة. لا يتحرك أي مبلغ؛ الاسترداد عبر النزاعات.", "أغلق", async () => { await api("POST", `/api/admin/market/returns/${enc(b.dataset.mk6Ac)}`, { action: "close", note: "أغلقته الإدارة" }); toast("أُغلق طلب الاسترجاع"); adminReturns(); })));
  }

  window.MPMarketV6 = { item, order, front, perf, bulk, returnsList, storeProfile, form, sched, afterSave, adminReturns, sourceOf, version: "2.202.0" };
})();
