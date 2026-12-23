/* مجتمع بلس — v2.210 «السوق M5-3 · الرئيسية في لوحة البائع» (sub-chunk "mk53" of "market", with its own stylesheet market-m53.css).
 * Draws the «الرئيسية» tab of #/market/sell from ONE read-only call, GET /api/market/v6/seller/home?range=today|week|month
 * (the caller's own store only, days in Asia/Riyadh): what needs the seller, net sales with how it was computed (gross − refunds −
 * fees − pending fees, escrow held vs released), shortcuts to the existing pages, store health (the existing store score), the
 * store's recent activity and, for a store with no paid order yet, a start checklist instead of empty numbers.
 * Never calls an order, payment, escrow, membership or Pi write. UI strings are Arabic (the source language); English comes from
 * i18n-enextra.js like the rest of the app. */
(function MarketM53() {
  const U = window.MPMarket?._u;
  if (!U || window.MPM53) return;
  const { h, enc, cnt, errText } = U;
  const TZ = "Asia/Riyadh";
  const P = {
    truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    ret: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-1.2-1-1.4-1-2.4 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16l4-5 3 3 5-6"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>',
    bolt: '<path d="M13 3L4 14h7l-1 7 9-11h-7z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chev: '<path d="M15 6l-6 6 6 6"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  const ic = (k, c = "") => `<svg class="m53-i${c ? " " + c : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[k] || ""}</svg>`;
  /* Arabic counts: 1 · 2 · 3–10 · 11–99 · 100+ each take their own form (0 never reaches a row); English comes from each form's key */
  const FORMS = {
    dispute: ["نزاع يحتاج ردك", "نزاعان يحتاجان ردك", "{n} نزاعات تحتاج ردك", "{n} نزاعاً تحتاج ردك", "{n} نزاع تحتاج ردك"],
    ship: ["طلب بانتظار الشحن", "طلبان بانتظار الشحن", "{n} طلبات بانتظار الشحن", "{n} طلباً بانتظار الشحن", "{n} طلب بانتظار الشحن"],
    return: ["طلب استرجاع يحتاج إجراء", "طلبا استرجاع يحتاجان إجراء", "{n} طلبات استرجاع تحتاج إجراء", "{n} طلب استرجاع تحتاج إجراء", "{n} طلب استرجاع تحتاج إجراء"],
    offer: ["عرض سعر ينتظر ردك", "عرضا سعر ينتظران ردك", "{n} عروض أسعار تنتظر ردك", "{n} عرض سعر تنتظر ردك", "{n} عرض سعر تنتظر ردك"],
    soldout: ["منتج نفد", "منتجان نفدا", "{n} منتجات نفدت", "{n} منتجاً نفدت", "{n} منتج نفدت"],
    low: ["منتج قارب ينفد", "منتجان قاربا ينفدان", "{n} منتجات قاربت تنفد", "{n} منتجاً قاربت تنفد", "{n} منتج قاربت تنفد"],
    rel: ["طلب يُفرج بعد التسليم", "طلبان يُفرجان بعد التسليم", "{n} طلبات تُفرج بعد التسليم", "{n} طلباً تُفرج بعد التسليم", "{n} طلب تُفرج بعد التسليم"],
    oversold: ["طلب مدفوع بلا مخزون كافٍ", "طلبان مدفوعان بلا مخزون كافٍ", "{n} طلبات مدفوعة بلا مخزون كافٍ", "{n} طلباً مدفوعاً بلا مخزون كافٍ", "{n} طلب مدفوع بلا مخزون كافٍ"],
    scheduled: ["منتج يُنشر اليوم", "منتجان يُنشران اليوم", "{n} منتجات تُنشر اليوم", "{n} منتجاً تُنشر اليوم", "{n} منتج تُنشر اليوم"]
  };
  const plural = (n, k) => {
    n = Math.max(1, Math.trunc(Number(n) || 1));
    const m = n % 100, f = FORMS[k];
    return (n === 1 ? f[0] : n === 2 ? f[1] : m >= 3 && m <= 10 ? f[2] : m >= 11 ? f[3] : f[4]).replace("{n}", cnt(n));
  };
  const big = (n) => Number(n || 0).toLocaleString("ar-EG", { minimumFractionDigits: 2, maximumFractionDigits: 7 });
  const lat = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 7 });
  const amt = (n, neg) => `<bdi dir="ltr" class="m53-a">${neg && Number(n) > 0 ? "−" : ""}${h(lat(n))} π</bdi>`;
  const q = (t) => (t ? `<q class="m53-t" data-noi18n>${h(t)}</q>` : "");
  const by = (x) => (x ? `<bdi dir="ltr" class="m53-by" data-noi18n>@${h(x)}</bdi>` : "");
  /* formatters are made on use: the i18n chunk swaps the «ar-EG» locale for the UI language, and may load after this chunk */
  const F = (o, tz = TZ) => { try { return new Intl.DateTimeFormat("ar-EG", { timeZone: tz, ...o }); } catch { return null; } };
  const fT = { hour: "numeric", minute: "2-digit" }, fD = { day: "numeric", month: "short" }, fDu = { day: "numeric", month: "long" };
  const rDay = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 10);
  const fmt = (o, d, tz) => { const f = F(o, tz); return f ? f.format(d) : d.toISOString().slice(0, 10); };
  /* a time on the seller's Riyadh clock: «قبل ٢٠ د» · «١١:٤٠ ص» today · «أمس» · «١٤ ديسمبر» */
  function when(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return "";
    const now = Date.now(), min = Math.floor((now - t) / 6e4);
    if (min >= 0 && min < 1) return "الآن";
    if (min >= 1 && min < 60) return `قبل ${cnt(min)} د`;
    const d = rDay(t), today = rDay(now);
    if (d === today) return fmt(fT, new Date(t));
    if (d === rDay(now - 864e5)) return "أمس";
    return fmt(fD, new Date(t));
  }
  const day = (iso) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ""; const d = rDay(t); return d === rDay(Date.now()) ? "اليوم" : d === rDay(Date.now() - 864e5) ? "أمس" : fmt(fD, new Date(t)); };
  /* two words whose app-wide English differs from the approved design here («الطلبات» = Requests, «منتج جديد» = new listing) */
  const EN = () => typeof DB !== "undefined" && DB.settings?.lang === "en";
  const own = (ar, en) => (EN() ? `<span data-noi18n>${en}</span>` : ar);
  const RANGES = [["today", "اليوم"], ["week", "٧ أيام"], ["month", "٣٠ يوماً"]];
  const RANGE_L = { today: "اليوم", week: "آخر ٧ أيام", month: "آخر ٣٠ يوماً" };

  /* ---------- states ---------- */
  function skel(p) {
    p.innerHTML = `<div class="m53 m53-load" aria-busy="true" aria-label="جارٍ تحميل الرئيسية"><span class="m53-sk w40"></span><span class="m53-sk card"></span><span class="m53-sk w40"></span><span class="m53-sk pill"></span><span class="m53-sk card tall"></span><span class="m53-sk grid"></span></div>`;
  }
  function fail(p, e, retry) {
    p.innerHTML = `<div class="m53"><div class="m53-err" role="alert"><span class="m53-ill">${ic("alert")}</span><b>ما قدرنا نحمّل الرئيسية</b><p>${h(errText(e))}</p><button type="button" class="btn sm" id="m53-retry">${ic("refresh")}<span>حاول مرة ثانية</span></button></div></div>`;
    p.querySelector("#m53-retry").addEventListener("click", retry);
  }

  /* ---------- sections ---------- */
  const secH = (id, t, extra = "") => `<div class="m53-sh"><h3 id="${id}">${t}</h3>${extra}</div>`;
  function attRow(a) {
    const items = (a.items || []).map((x) => `<span class="m53-it"><span data-noi18n>${h(x.title)}</span>${x.qty != null ? ` <bdi>(${cnt(x.qty)})</bdi>` : ""}</span>`).join("<span aria-hidden=\"true\"> · </span>");
    const one = (a.items || []).length === 1 && a.n === 1 ? a.items[0].id : null;
    const R = {
      dispute: ["shield", "d", `<span>المبلغ مجمّد حتى يُحسم النزاع</span>`, a.order ? `#/market/orders/${enc(a.order)}` : "#/market/sell?tab=orders", "ردّ"],
      ship: ["truck", "w", `<span>أقدمها مدفوع</span> <time datetime="${h(a.since || "")}">${h(day(a.since))}</time>`, "#/market/sell?tab=orders", "اشحن"],
      return: ["ret", "d", a.n === 1 ? `${q(a.title)} <span>· بانتظار ردك</span>` : `<span>أقدمها</span> <time datetime="${h(a.since || "")}">${h(day(a.since))}</time>`, "#/market/sell?tab=orders&sub=returns", "راجع"],
      offer: ["tag", "a", `<span>أقدمها</span> <time datetime="${h(a.since || "")}">${h(day(a.since))}</time>`, "#/market/sell?tab=orders&sub=offers", "ردّ"],
      oversold: ["alert", "d", `${q(a.title)} <span>· ينقصه ${cnt(a.short || 1)}</span>`, a.order ? `#/market/orders/${enc(a.order)}` : "#/market/sell?tab=products&view=stock", "راجع"], // v2.211 «M5-4»
      soldout: ["box", "d", items, "#/market/sell?tab=products&view=stock&f=out", "زوّد"],
      low: ["box", "i", items, "#/market/sell?tab=products&view=stock&f=low", "زوّد"],
      scheduled: ["cal", "i", `${items}${a.at ? ` <span aria-hidden="true">·</span> <time datetime="${h(a.at)}">${h(fmt(fT, new Date(a.at)))}</time>` : ""}`, one ? `#/market/edit/${enc(one)}` : "#/market/sell?tab=products", "عرض"]
    }[a.key];
    if (!R) return "";
    const [icon, tone, sub, href, cta] = R;
    const title = a.key === "return" && a.n === 1 ? "طلب استرجاع جديد" : plural(a.n, a.key);
    return `<li data-m53-att="${a.key}"><a class="m53-ar" href="${href}"><span class="m53-ic ${tone}">${ic(icon)}</span><span class="m53-tx"><b>${h(title)}</b><small>${sub}</small></span><span class="m53-go"><span>${cta}</span>${ic("chev", "fl")}</span></a></li>`;
  }
  function attention(d) {
    const A = d.attention || [];
    if (!A.length) return `<section aria-labelledby="m53-att-h">${secH("m53-att-h", "يحتاج انتباهك")}<div class="m53-ok" role="status">${ic("check")}<span>ما فيه شي ينتظرك الآن</span></div></section>`;
    const more = A.length > 4 ? `<button type="button" class="m53-lnk" id="m53-all" aria-expanded="false" aria-controls="m53-att">الكل (${cnt(A.length)})</button>` : "";
    return `<section aria-labelledby="m53-att-h">${secH("m53-att-h", "يحتاج انتباهك", more)}<ul class="m53-att" id="m53-att">${A.map((a, i) => attRow(a).replace("<li ", `<li${i >= 4 ? " hidden" : ""} `)).join("")}</ul></section>`;
  }
  function spark(series) {
    const v = series.map((x) => Math.max(0, Number(x.net) || 0)), mx = Math.max(...v) || 1, n = v.length - 1;
    const pts = v.map((x, i) => `${((i / n) * 340).toFixed(1)} ${(42 - (x / mx) * 36).toFixed(1)}`);
    return `<svg class="m53-sp" viewBox="0 0 340 46" preserveAspectRatio="none" role="img" aria-label="صافي المبيعات يوماً بيوم"><path class="a" d="M${pts.join(" L")} L340 46 L0 46Z"/><path class="l" d="M${pts.join(" L")}"/></svg>`;
  }
  const SAME = "مثل الفترة السابقة";
  const vsPrev = (dl) => (dl > 0 ? `+${cnt(dl)} عن الفترة السابقة` : dl < 0 ? `−${cnt(-dl)} عن الفترة السابقة` : SAME);
  function summary(d, range) {
    const f = d.finance || {};
    const per = `<div class="m53-per" role="radiogroup" aria-label="فترة الملخص">${RANGES.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === range}" tabindex="${k === range ? 0 : -1}" data-m53-r="${k}">${l}</button>`).join("")}</div>`;
    let card;
    if (d.isNew) card = `<div class="m53-net"><div class="m53-nl">صافي المبيعات</div><p class="m53-none">لم تحقق مبيعات بعد</p><p class="m53-hint">يظهر الملخص أول ما يجيك طلب مدفوع.</p></div>`;
    else {
      const tr = f.trend == null ? "" : `<span class="m53-tr${f.trend < 0 ? " dn" : ""}"><span aria-hidden="true">${f.trend < 0 ? "▼" : "▲"}</span> ${cnt(Math.abs(f.trend))}٪</span>`;
      card = `<div class="m53-net"><div class="m53-nl"><span>صافي المبيعات</span><button type="button" class="m53-qm" id="m53-how" aria-haspopup="dialog" aria-label="كيف حسبنا صافي المبيعات">?</button>${tr}</div>
        <div class="m53-v"><bdi>${h(big(f.net))}</bdi><i>π</i></div>
        <div class="m53-bd"><span><span>الإجمالي</span> ${amt(f.gross)}</span><span><span>مستردّ</span> ${amt(f.refunds, 1)}</span><span><span>الرسوم</span> ${amt(Number(f.fees || 0) + Number(f.feesPending || 0), 1)}</span></div>
        ${f.series ? spark(f.series) : f.orders ? "" : `<p class="m53-hint">ما فيه طلبات مدفوعة في هذه الفترة.</p>`}</div>`;
      const dl = f.orders - (f.prevOrders || 0);
      card += `<div class="m53-k3"><div><small>الطلبات</small><b>${cnt(f.orders)}</b><em>${h(vsPrev(dl))}</em></div>
        <div><small>الزيارات</small><b>${cnt(f.visits)}</b><em>منتجات ومتجر</em></div>
        <div><small>التحويل</small><b>${f.conversion == null ? "—" : `${h(Number(f.conversion).toLocaleString("ar-EG"))}٪`}</b><em>طلب لكل زيارة</em></div></div>`;
    }
    const det = d.isNew ? "" : `<button type="button" class="m53-lnk" id="m53-det" aria-haspopup="dialog">التفاصيل</button>`;
    return `<section aria-labelledby="m53-sum-h" id="m53-sum">${secH("m53-sum-h", "ملخص الأداء", det)}${per}${card}</section>`;
  }
  function escrow(d) {
    const e = d.escrow || {};
    if (!e.orders) return "";
    return `<div class="m53-hold" role="note">${ic("lock")}<span><span>قيد الضمان</span> ${amt(e.amount)} <span aria-hidden="true">·</span> <span>${h(plural(e.orders, "rel"))}</span></span></div>`;
  }
  const QA = [
    ["new", "plus", "منتج جديد", "#/market/new"],
    ["orders", "truck", "الطلبات", "#/market/sell?tab=orders"],
    ["stock", "box", "المخزون", "#/market/sell?tab=products"],
    ["coupon", "tag", "كوبون", "#/market/sell?tab=store"],
    ["design", "palette", "تصميم المتجر", "#/market/sell?tab=store"],
    ["share", "share", "شارك متجري", "#/market/sell"],
    ["perf", "chart", "الأداء", "#/market/sell?tab=perf"],
    ["advisor", "spark", "المستشار", "#/market/sell?tab=growth"]
  ];
  const manage = () => `<section aria-labelledby="m53-qa-h">${secH("m53-qa-h", "إدارة المتجر")}<ul class="m53-qa">${QA.map(([k, i, l, href]) => `<li><a href="${href}" data-m53-qa="${k}">${ic(i)}<span>${k === "new" ? own(l, "New product") : k === "orders" ? own(l, "Orders") : l}</span></a></li>`).join("")}</ul></section>`;
  const GO = (go) => (!go ? "#/market/sell?tab=store" : go === "new" ? "#/market/new" : go.startsWith("listing:") ? `#/market/edit/${enc(go.slice(8))}` : "#/market/sell?tab=store");
  function health(d) {
    const x = d.health; if (!x) return "";
    const s = Math.max(0, Math.min(100, Number(x.score) || 0)), C = 2 * Math.PI * 15;
    const ring = `<span class="m53-ring" role="img" aria-label="ثقة المتجر ${cnt(s)} من ١٠٠"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="b" cx="18" cy="18" r="15"/><circle class="f${s >= 80 ? " hi" : s >= 50 ? "" : " lo"}" cx="18" cy="18" r="15" stroke-dasharray="${((s / 100) * C).toFixed(1)} ${C.toFixed(1)}"/></svg><b aria-hidden="true">${cnt(s)}</b></span>`;
    const all = x.tips > 1 ? `<a class="m53-lnk" href="#/market/sell?tab=growth">كل النصائح</a>` : "";
    const body = x.tip ? `<span class="m53-tx"><b>${h(x.tip.text)}</b><small><span>+${cnt(x.tip.pts)} نقطة</span> <span aria-hidden="true">·</span> <span>أهم خطوة ترفع ثقة متجرك</span></small></span><a class="m53-go" href="${GO(x.tip.go)}" data-m53-go="${h(x.tip.go || "")}"><span>حسّن</span>${ic("chev", "fl")}</a>` : `<span class="m53-tx"><b>متجرك مكتمل</b><small>ما فيه خطوات ناقصة الآن</small></span>`;
    return `<section aria-labelledby="m53-hl-h">${secH("m53-hl-h", "صحة المتجر", all)}<div class="m53-hl">${ring}${body}</div></section>`;
  }
  const ACT = {
    order_paid: ["bolt", "a", (e) => `${by(e.by)} <span>طلب جديد مدفوع</span> ${q(e.title)}${e.qty > 1 ? ` <bdi>× ${cnt(e.qty)}</bdi>` : ""} ${amt(e.amount)}`],
    order_completed: ["check", "ok", (e) => `<span>اكتمل طلب</span> ${q(e.title)}${e.amount != null ? ` <span>· أُفرج عن</span> ${amt(e.amount)}` : ""}`],
    order_refunded: ["ret", "", (e) => `<span>استُرد طلب</span> ${q(e.title)}`],
    dispute_opened: ["shield", "d", (e) => `<span>نزاع مفتوح على</span> ${q(e.title)}`],
    review: ["star", "w", (e) => `<span>تقييم ${cnt(e.rating)} من ٥</span> ${e.by ? `<span>من</span> ${by(e.by)}` : ""}`],
    return_requested: ["ret", "", (e) => `<span>طلب استرجاع على</span> ${q(e.title)}`],
    offer_new: ["tag", "a", (e) => `${by(e.by)} <span>عرض سعر جديد على</span> ${q(e.title)}`]
  };
  function activity(d) {
    const A = (d.activity || []).filter((e) => ACT[e.type]);
    const body = A.length ? `<ul class="m53-act">${A.map((e) => { const [i, t, f] = ACT[e.type]; return `<li data-m53-ev="${h(e.key)}"><span class="m53-d ${t}">${ic(i)}</span><a class="m53-tx" href="${h(e.href || "#/market/sell?tab=orders")}">${f(e)}</a><time datetime="${h(e.at)}">${h(when(e.at))}</time></li>`; }).join("")}</ul>` : `<p class="m53-empty">ما فيه نشاط بعد. أول طلب أو تقييم يظهر هنا.</p>`;
    return `<section aria-labelledby="m53-act-h">${secH("m53-act-h", "النشاط الأخير", `<a class="m53-lnk" href="#/market/sell?tab=orders">كل الطلبات</a>`)}${body}</section>`;
  }
  const STEPS = { store: ["أنشئ المتجر واختر هويته", "#/market/sell?tab=store", "ابدأ", "design"], product: ["أضف أول منتج", "#/market/new", "أضف", ""], policies: ["اكتب سياسة الشحن والاسترجاع", "#/market/sell?tab=store", "اكتب", "content"] };
  function start(d) {
    const S = d.start?.steps || []; if (!S.length) return "";
    const done = S.filter((s) => s.done).length;
    return `<section aria-labelledby="m53-st-h" class="m53-start"><div class="m53-wel"><b id="m53-st-h">أهلاً بمتجرك الجديد</b><small>ثلاث خطوات ويصير متجرك جاهز يستقبل الطلبات</small></div>
      <div class="m53-prog" role="progressbar" aria-label="تجهيز المتجر" aria-valuemin="0" aria-valuemax="${S.length}" aria-valuenow="${done}"><i></i></div>
      ${secH("m53-st-h2", "ابدأ من هنا", `<span class="m53-cnt"><bdi>${cnt(done)}/${cnt(S.length)}</bdi></span>`)}
      <ul class="m53-chk">${S.map((s) => { const [t, href, cta, sub] = STEPS[s.key] || []; return t ? `<li class="${s.done ? "dn" : ""}"><span class="m53-c${s.done ? " y" : ""}">${s.done ? ic("check") : ""}</span><span class="m53-ct">${t}${s.done ? `<span class="mk-sr">، تم</span>` : ""}</span>${s.done ? "" : `<a class="m53-go" href="${href}" data-m53-go="${sub}"><span>${cta}</span>${ic("chev", "fl")}</a>`}</li>` : ""; }).join("")}</ul></section>`;
  }

  /* ---------- «كيف حسبنا صافي المبيعات» ---------- */
  function how(d, opener) {
    const f = d.finance || {}, per = d.period || {};
    const range = `${fmt(fDu, new Date(per.first + "T12:00:00Z"), "UTC")} – ${fmt(fDu, new Date(per.last + "T12:00:00Z"), "UTC")}`;
    const w = document.createElement("div");
    w.className = "m53-scr";
    w.innerHTML = `<div class="m53-sheet" role="dialog" aria-modal="true" aria-labelledby="m53-hh" tabindex="-1"><span class="m53-gr" aria-hidden="true"></span>
      <h3 id="m53-hh">كيف حسبنا صافي المبيعات</h3><p class="m53-sub"><span>${RANGE_L[d.range] || ""}</span> · <bdi>${h(d.range === "today" ? fmt(fDu, new Date(per.last + "T12:00:00Z"), "UTC") : range)}</bdi> · <span>بتوقيت الرياض</span></p>
      <ul class="m53-bdl">
        <li><span><span>إجمالي الطلبات المدفوعة</span><small>الطلبات المدفوعة: ${cnt(f.orders)}، بعد استبعاد غير المدفوع والملغى قبل الدفع</small></span>${amt(f.gross)}</li>
        <li class="neg"><span><span>المستردّ للمشترين</span><small>استرداد كامل ${cnt(f.refundsFull)} · جزئي ${cnt(f.refundsPartial)}</small></span>${amt(f.refunds, 1)}</li>
        <li class="neg"><span><span>رسوم المنصة المحصّلة</span><small>من قيود التسوية في دفتر الحسابات</small></span>${amt(f.fees, 1)}</li>
        ${Number(f.feesPending) ? `<li class="neg"><span><span>رسوم معلّقة</span><small>تُحصّل عند إفراج الطلبات المحجوزة</small></span>${amt(f.feesPending, 1)}</li>` : ""}
        <li class="tot"><span>الصافي</span>${amt(f.net)}</li>
      </ul>
      <ul class="m53-ex"><li><span>أُفرج لأرباحك</span>${amt(f.released)}</li><li><span>قيد الضمان بعد رسومه</span>${amt(f.heldNet)}</li></ul>
      <p class="m53-note">الأرقام من الطلبات والضمان وقيود الدفتر نفسها، بلا تقديرات. المتاح للسحب في <a href="#/finance-report">كشف الحساب</a>.</p>
      <button type="button" class="btn ghost m53-ok2" id="m53-hx">فهمت</button></div>`;
    document.body.appendChild(w);
    const s = w.querySelector(".m53-sheet");
    const close = () => { w.remove(); document.removeEventListener("keydown", key, true); opener?.isConnected && opener.focus(); };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "Tab") { const f2 = [...s.querySelectorAll("a[href],button")]; const a = f2[0], z = f2[f2.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    };
    document.addEventListener("keydown", key, true);
    w.addEventListener("click", (e) => { if (e.target === w || e.target.closest("#m53-hx") || e.target.closest("a[href]")) close(); });
    s.focus();
    return w;
  }

  /* ---------- the tab ---------- */
  function home(p, d, o = {}) {
    const range = d.range || "week";
    p.innerHTML = `<div class="m53" id="m53">${d.isNew ? start(d) : ""}${attention(d)}${summary(d, range)}${escrow(d)}${manage()}${health(d)}${activity(d)}
      <p class="m53-foot">${ic("clock")}<span>الأوقات والأيام بتوقيت الرياض</span></p></div>`;
    const root = p.querySelector("#m53");
    root.querySelector("#m53-all")?.addEventListener("click", (e) => { const b = e.currentTarget, on = b.getAttribute("aria-expanded") !== "true"; b.setAttribute("aria-expanded", String(on)); root.querySelectorAll("#m53-att li").forEach((li, i) => { if (i >= 4) li.hidden = !on; }); });
    const rs = [...root.querySelectorAll("[data-m53-r]")];
    const pickR = (k) => { if (k !== range) o.range?.(k); };
    rs.forEach((b, i) => {
      b.addEventListener("click", () => pickR(b.dataset.m53R));
      b.addEventListener("keydown", (e) => { const rtl = document.documentElement.dir !== "ltr", dd = e.key === "ArrowLeft" ? (rtl ? 1 : -1) : e.key === "ArrowRight" ? (rtl ? -1 : 1) : 0; if (dd) { e.preventDefault(); const n = rs[(i + dd + rs.length) % rs.length]; n.focus(); pickR(n.dataset.m53R); } });
    });
    ["#m53-how", "#m53-det"].forEach((sel) => root.querySelector(sel)?.addEventListener("click", (e) => how(d, e.currentTarget)));
    root.addEventListener("click", (e) => {
      const a = e.target.closest("[data-m53-qa],[data-m53-go]"); if (!a) return;
      const k = a.dataset.m53Qa, g = a.dataset.m53Go;
      if (k === "share") { e.preventDefault(); o.share?.(); return; }
      const sub = k === "coupon" ? "content" : k === "design" ? "design" : ["content", "design", "sections", "replies"].includes(g) ? g : "";
      if (sub && o.store) { e.preventDefault(); o.store(sub); return; }
      const tab = { orders: "orders", stock: "products", perf: "perf", advisor: "growth" }[k];
      if (tab && o.tab) { e.preventDefault(); o.tab(tab); }
    });
  }
  window.MPM53 = { home, skel, fail, version: "2.210.0" };
})();
