/* مجتمع بلس — v2.211 «السوق M5-4 · إدارة المخزون» (sub-chunk "mk54" of "market", with its own stylesheet market-m54.css).
 * «المخزون» inside «منتجاتي» (the List / Inventory switch, no seventh tab), drawn from the stock service only:
 *   GET  /api/market/stock/inventory?filter=…          available · held (unpaid orders) · state · threshold · options, + returns
 *                                                       waiting for «أعد للمخزون» and paid orders without enough stock
 *   POST /api/market/stock/listings/:id/adjust         add · remove · set to (set sends the quantity it was edited from → 409
 *                                                       stock_changed when an order moved it), with a reason; one key per sheet
 *   PUT  /api/market/stock/listings/:id/threshold      the alert threshold of a product or of one option (empty = default 3)
 *   POST /api/market/stock/bulk                        «add» by default, before → after preview, all or nothing, a result per product
 *   GET  /api/market/stock/listings/:id/moves          the product's stock history (Riyadh time)
 *   POST /api/market/stock/orders/:id/restock          a returned item, received and inspected, back to stock (once)
 * Never calls an order, payment, escrow, membership or Pi write. UI strings are Arabic (the source language); English comes from
 * i18n-enstock.js (its own catalogue chunk, loaded with this one in the English UI). */
(function MarketM54() {
  const U = window.MPMarket?._u;
  if (!U || window.MPM54) return;
  const { h, enc, api, cnt, errText, safeUrl, cover } = U;
  const S = "/api/market/stock";
  const TZ = "Asia/Riyadh";
  const P = {
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    chev: '<path d="M15 6l-6 6 6 6"/>',
    back: '<path d="M9 6l6 6-6 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    ret: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  const ic = (k, c = "") => `<svg class="m54-i${c ? " " + c : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[k] || ""}</svg>`;
  const SH = (html) => (typeof sheet === "function" ? sheet(html) : null);
  const CLOSE = () => (typeof closeSheet === "function" ? closeSheet() : null);
  const T = (s) => (typeof toast === "function" ? toast(s) : null);
  const EN = () => typeof DB !== "undefined" && DB.settings?.lang === "en";
  const lat = (n) => `<bdi dir="ltr">${h(String(n))}</bdi>`;
  /* writes whose refusal carries details (current quantity, a result per product): read the body ourselves, same headers as the app */
  async function call(method, path, body) {
    let r;
    try { r = await fetch(path, { method, credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }); }
    catch { const e = new Error("لا يوجد اتصال بالإنترنت — تحقق من الشبكة ثم أعد المحاولة"); e.code = "offline"; throw e; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "تعذر الاتصال بالخادم"); e.status = r.status; e.code = j.code; e.current = j.current; e.results = j.results; throw e; }
    return j;
  }
  const key = () => { try { return "k" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); } catch { return "k" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } };
  /* Arabic counts (0 · 1 · 2 · 3–10 · 11–99 · 100+); English comes from each form's catalogue key */
  const FORMS = {
    prod: ["لا منتجات", "منتج واحد", "منتجان", "{n} منتجات", "{n} منتجاً", "{n} منتج"],
    prodG: ["لا منتجات", "منتج واحد", "منتجين", "{n} منتجات", "{n} منتجاً", "{n} منتج"],
    opt: ["لا خيارات", "خيار واحد", "خياران", "{n} خيارات", "{n} خياراً", "{n} خيار"],
    out: ["لا خيار نفد", "خيار واحد نفد", "خياران نفدا", "{n} خيارات نفدت", "{n} خياراً نفدت", "{n} خيار نفدت"]
  };
  const plural = (n, k) => { n = Math.max(0, Math.trunc(Number(n) || 0)); const m = n % 100, f = FORMS[k]; return (n === 0 ? f[0] : n === 1 ? f[1] : n === 2 ? f[2] : m >= 3 && m <= 10 ? f[3] : m >= 11 ? f[4] : f[5]).replace("{n}", cnt(n)); };
  const REASONS = [["new_stock", "وصل مخزون جديد"], ["count", "جرد وتصحيح"], ["damaged", "تالف أو مفقود"], ["other", "أخرى"]];
  const REASON_L = { ...Object.fromEntries(REASONS), returned: "مرتجع بعد الفحص", bulk: "تحديث جماعي", edit: "تعديل من صفحة المنتج", created: "إضافة المنتج", option_added: "خيار جديد", duplicated: "نسخة من منتج" };
  const FILTERS = [["all", "الكل"], ["low", "منخفض"], ["out", "نفد"], ["in", "متوفر"]];
  const STATE_L = { low: "منخفض", out: "نفد", in: "متوفر" };
  /* formatters are made on use: the i18n chunk swaps «ar-EG» for the UI language */
  const F = (o) => { try { return new Intl.DateTimeFormat("ar-EG", { timeZone: TZ, ...o }); } catch { return null; } };
  const rDay = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 10);
  function when(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return "";
    const min = Math.floor((Date.now() - t) / 6e4);
    if (min >= 0 && min < 1) return "الآن";
    if (min >= 1 && min < 60) return `قبل ${cnt(min)} د`;
    const ft = F({ hour: "numeric", minute: "2-digit" }), fd = F({ day: "numeric", month: "short" });
    const d = rDay(t);
    if (d === rDay(Date.now())) return ft ? ft.format(new Date(t)) : "";
    if (d === rDay(Date.now() - 864e5)) return "أمس";
    return `${fd ? fd.format(new Date(t)) : d} ${ft ? ft.format(new Date(t)) : ""}`.trim();
  }
  let i18nL = null;
  const ready = () => (EN() ? (i18nL ||= Promise.race([Promise.resolve(window.MPChunks?.load?.("i18n-enstock")).catch(() => { }), new Promise((r) => setTimeout(r, 2500))])) : Promise.resolve());

  /* ---------- states ---------- */
  function skel(p) {
    p.innerHTML = `<div class="m54 m54-load" aria-busy="true"><span class="mk-sr" role="status">جارٍ تحميل المخزون</span><div class="m54-sum">${[0, 1, 2].map(() => '<div class="m54-sk"></div>').join("")}</div><ul class="m54-list">${[0, 1, 2].map(() => '<li class="m54-row"><span class="m54-th m54-sk"></span><span class="m54-tx"><span class="m54-skl"></span><span class="m54-skl s"></span></span></li>').join("")}</ul></div>`;
  }
  function fail(p, e, retry) {
    p.innerHTML = `<div class="m54"><div class="m54-state" role="alert"><span class="m54-si">${ic("alert")}</span><b>تعذّر تحميل المخزون</b><p>${h(errText(e))}</p><p class="m54-sub">لم يتغير شيء في كمياتك.</p><button type="button" class="btn sm" id="m54-retry">${ic("refresh")}<span>حاول مرة ثانية</span></button></div></div>`;
    p.querySelector("#m54-retry").addEventListener("click", retry);
  }

  /* ---------- inventory ---------- */
  const thumb = (it) => { const src = safeUrl(it.cover?.thumb || it.cover?.url); return src ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">` : cover({ id: it.id, title: it.title }); };
  function pill(it) {
    if (it.state === "out") return `<span class="m54-pill d">${STATE_L.out}</span>`;
    if (it.variants.length) {
      const out = it.variants.filter((v) => v.state === "out").length, low = it.variants.filter((v) => v.state === "low").length;
      if (out) return `<span class="m54-pill w">${plural(out, "out")}</span>`;
      if (low) return `<span class="m54-pill w">${ic("alert", "s")}<span>${STATE_L.low}</span></span>`;
      return `<span class="m54-pill ok">${STATE_L.in}</span>`;
    }
    if (it.state === "low") return `<span class="m54-pill w">${ic("alert", "s")}<span>منخفض · الحد ${cnt(it.lowAt)}</span></span>`;
    return `<span class="m54-pill ok">${STATE_L.in}</span>`;
  }
  const qtySub = (it) => (it.variants.length ? `<span>مجموع</span> <span>${plural(it.variants.length, "opt")}</span>` : `متاح · محجوز ${cnt(it.held)}`);
  function row(it, sel) {
    const tone = it.state === "out" ? " d" : it.state === "low" ? " w" : "";
    const vs = it.variants.length ? `<ul class="m54-vs" aria-label="كميات الخيارات">${it.variants.map((v) => `<li class="${v.state === "out" ? "d" : v.state === "low" ? "w" : ""}"><span data-noi18n>${h(v.label)}</span> · ${cnt(v.available)}${v.held ? ` <small>(محجوز ${cnt(v.held)})</small>` : ""}</li>`).join("")}</ul>` : "";
    return `<li class="m54-row${sel?.has(it.id) ? " is-sel" : ""}" data-id="${h(it.id)}">
      ${sel ? `<label class="m54-cb"><input type="checkbox" data-sel="${h(it.id)}"${sel.has(it.id) ? " checked" : ""}${it.variants.length ? " disabled" : ""} aria-describedby="m54-t-${h(it.id)}"><span class="mk-sr">حدّد المنتج</span></label>` : ""}
      <span class="m54-th" aria-hidden="true">${thumb(it)}</span>
      <div class="m54-tx"><button type="button" class="m54-tt" id="m54-t-${h(it.id)}" data-adj="${h(it.id)}"${sel ? " disabled" : ""}><bdi data-noi18n>${h(it.title)}</bdi></button><div class="m54-mt">${pill(it)}</div></div>
      <div class="m54-qb${tone}"><b>${cnt(it.available)}</b><small>${qtySub(it)}</small></div>
      ${sel ? "" : `<button type="button" class="m54-ib" data-log="${h(it.id)}" aria-label="سجل المخزون" aria-describedby="m54-t-${h(it.id)}">${ic("hist")}</button>`}
      ${vs}</li>`;
  }
  function inventory(p, d, o = {}) {
    const reload = o.reload || (() => { });
    let f = ["low", "out", "in"].includes(o.filter) ? o.filter : "all";
    let sel = null;
    if (d.isNew) {
      p.innerHTML = `<div class="m54"><div class="m54-state m54-new"><span class="m54-si a">${ic("box")}</span><b>ابدأ بأول منتج</b><p>أضف منتجاً بكمية، وتظهر هنا الكمية المتاحة والمحجوزة وتنبيه قرب النفاد.</p><a class="btn" href="#/market/new">${ic("plus")}<span>أضف أول منتج</span></a></div></div>`;
      return;
    }
    if (!d.items.length && f === "all") {
      p.innerHTML = `<div class="m54"><div class="m54-state"><span class="m54-si">${ic("box")}</span><b>لا توجد منتجات بكميات</b><p>المخزون للمنتجات الملموسة. الخدمات والمنتجات الرقمية بلا كمية، فلا تظهر هنا.</p><a class="btn ghost" href="#/market/new">${ic("plus")}<span>أضف منتجاً ملموساً</span></a></div></div>`;
      return;
    }
    const all = d.items;
    p.innerHTML = `<div class="m54" id="m54">
      ${over(d.oversold)}${restockQ(d.restock)}
      <div class="m54-sum" role="group" aria-label="ملخص المخزون"><div><small>وحدات متاحة</small><b>${cnt(d.units)}</b></div><div class="w"><small>منخفض</small><b>${cnt(d.counts.low)}</b></div><div class="d"><small>نفد</small><b>${cnt(d.counts.out)}</b></div></div>
      <div class="m54-bar"><ul class="m54-chips" id="m54-chips" aria-label="تصفية المخزون"></ul><button type="button" class="m54-lnk" id="m54-selb" aria-pressed="false">${ic("check")}<span>تحديث جماعي</span></button></div>
      ${d.capped ? `<p class="m54-note">${ic("alert", "s")}<span>تُعرض أحدث ${cnt(200)} منتج فقط.</span></p>` : ""}
      <ul class="m54-list" id="m54-list" aria-label="المخزون"></ul>
      <div class="m54-state m54-none" id="m54-none" hidden></div>
      <p class="m54-info" role="note">${ic("info", "s")}<span>«متاح» = ما يقدر المشتري يطلبه الآن. «محجوز» = طلبات بانتظار الدفع، ترجع للمتاح تلقائياً إذا أُلغيت أو انتهت مهلتها.</span></p>
      <div class="m54-selbar" id="m54-selbar" role="toolbar" aria-label="تحديث جماعي" hidden><p id="m54-selc"></p><div><button type="button" class="btn sm ghost" id="m54-selx">إلغاء</button><button type="button" class="btn sm" id="m54-selgo" disabled>${ic("plus")}<span>تحديث الكمية</span></button></div></div></div>`;
    const $ = (q) => p.querySelector(q);
    const vis = () => (f === "all" ? all : all.filter((x) => x.state === f));
    const draw = () => {
      $("#m54-chips").innerHTML = FILTERS.map(([k, l]) => `<li><button type="button" class="m54-chip" data-f="${k}" aria-pressed="${k === f}">${l}<b>${cnt(k === "all" ? d.counts.all : d.counts[k])}</b></button></li>`).join("");
      const xs = vis();
      $("#m54-list").innerHTML = xs.map((x) => row(x, sel)).join("");
      const none = $("#m54-none");
      none.hidden = xs.length > 0;
      if (!xs.length) none.innerHTML = `<span class="m54-si">${ic("check")}</span><b>${f === "low" ? "لا منتجات منخفضة" : f === "out" ? "لا منتجات نافدة" : "لا منتجات هنا"}</b>`;
      if (sel) { $("#m54-selc").innerHTML = sel.size ? `<span>محدد:</span> <span>${plural(sel.size, "prod")}</span>` : "<span>اختر المنتجات</span>"; $("#m54-selgo").disabled = !sel.size; }
    };
    draw();
    $("#m54-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (!b) return; f = b.dataset.f; draw(); o.onFilter?.(f); $(`[data-f="${f}"]`)?.focus(); });
    const setSel = (on) => { sel = on ? new Set() : null; $("#m54-selbar").hidden = !on; $("#m54-selb").setAttribute("aria-pressed", String(on)); draw(); };
    $("#m54-selb").addEventListener("click", () => setSel(!sel));
    $("#m54-selx").addEventListener("click", () => setSel(false));
    $("#m54-selgo").addEventListener("click", () => { const picked = all.filter((x) => sel.has(x.id)); bulkSheet(picked.map((x) => ({ id: x.id, title: x.title, quantity: x.available, variantCount: x.variants.length })), () => { setSel(false); reload(); }); });
    $("#m54-list").addEventListener("change", (e) => { const c = e.target.closest("[data-sel]"); if (!c || !sel) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); p.querySelector(`[data-sel="${c.dataset.sel}"]`)?.focus(); });
    $("#m54-list").addEventListener("click", (e) => {
      const a = e.target.closest("[data-adj]"), lg = e.target.closest("[data-log]");
      if (a && !sel) adjustSheet(all.find((x) => x.id === a.dataset.adj), reload, a);
      if (lg) o.log?.(lg.dataset.log);
    });
    p.querySelectorAll("[data-restock]").forEach((b) => b.addEventListener("click", () => restockSheet(d.restock.find((x) => x.order === b.dataset.restock), reload)));
  }
  const over = (xs) => (xs?.length ? `<section class="m54-alert d" aria-labelledby="m54-ov-h"><h3 id="m54-ov-h">${ic("alert")}<span>طلبات مدفوعة تنتظر مخزوناً</span></h3><ul>${xs.map((x) => `<li><a href="#/market/orders/${enc(x.order)}"><bdi data-noi18n>${h(x.title)}</bdi><small>ينقصه ${cnt(x.short)} · اشحن بعد التزويد أو ألغِ الطلب ليُسترد المبلغ</small></a></li>`).join("")}</ul></section>` : "");
  const restockQ = (xs) => (xs?.length ? `<section class="m54-alert" aria-labelledby="m54-rq-h"><h3 id="m54-rq-h">${ic("ret")}<span>مرتجعات بانتظار قرارك</span></h3><ul>${xs.map((x) => `<li><span class="m54-rq"><bdi data-noi18n>${h(x.title)}</bdi>${x.variant ? ` · <span data-noi18n>${h(x.variant)}</span>` : ""}<small><span>${x.why === "return_received" ? "استلمت المرتجع" : "استُرد بعد الشحن"}</span> · <span>${cnt(x.qty)} قطعة</span></small></span><button type="button" class="btn sm ghost" data-restock="${h(x.order)}">أعد للمخزون</button></li>`).join("")}</ul></section>` : "");

  /* ---------- adjust sheet: add / remove / set to, reason, threshold ---------- */
  function stepper(id, label, val, min = 0) {
    return `<div class="m54-step"><button type="button" class="m54-sb" data-step="-1" data-for="${id}" aria-label="أنقص ${label}">${ic("minus")}</button><input type="number" id="${id}" class="m54-sv" min="${min}" step="1" inputmode="numeric" dir="ltr" value="${h(val)}" aria-label="${label}"><button type="button" class="m54-sb" data-step="1" data-for="${id}" aria-label="زِد ${label}">${ic("plus")}</button></div>`;
  }
  function adjustSheet(it, reload, back) {
    if (!it) return;
    let vid = it.variants[0]?.id || null, mode = "add", reason = "new_stock";
    const k = key();
    const cur = () => (vid ? it.variants.find((v) => v.id === vid) : it);
    const s = SH(`<div class="mk-sheet m54-sh" role="dialog" aria-modal="true" aria-labelledby="m54-ah" aria-describedby="m54-as"><h3 id="m54-ah" tabindex="-1">تعديل الكمية</h3>
      <p class="m54-sub" id="m54-as"><bdi data-noi18n>${h(it.title)}</bdi> · <span id="m54-anow"></span></p>
      ${it.variants.length ? `<div class="m54-opts" role="radiogroup" aria-label="الخيار">${it.variants.map((v, i) => `<label><input type="radio" name="m54-v" value="${h(v.id)}"${i ? "" : " checked"}><span data-noi18n>${h(v.label)}</span></label>`).join("")}</div>` : ""}
      <div class="m52-segs m54-mode" role="radiogroup" aria-label="نوع التعديل"><label><input type="radio" name="m54-m" value="add" checked><span>أضف</span></label><label><input type="radio" name="m54-m" value="remove"><span>اخصم</span></label><label><input type="radio" name="m54-m" value="set"><span>اضبط إلى</span></label></div>
      ${stepper("m54-q", "الكمية", 1)}
      <p class="m54-calc" id="m54-calc" aria-live="polite"></p>
      <fieldset class="m54-fs"><legend>السبب <small>يظهر في سجل الحركة</small></legend><div class="m54-rs">${REASONS.map(([r, l], i) => `<label><input type="radio" name="m54-r" value="${r}"${i ? "" : " checked"}><span>${l}</span></label>`).join("")}</div>
        <label class="mk-f m54-note-f" for="m54-n" hidden><span>ملاحظة (اختياري)</span><input type="text" id="m54-n" maxlength="160" autocomplete="off"></label></fieldset>
      <div class="m54-fs"><p class="m54-lg" id="m54-tl">نبّهني إذا قلّ عن <small id="m54-tdef"></small></p>${stepper("m54-t", "حد التنبيه", "")}</div>
      <p class="mk-ferr" id="m54-ae" role="alert"></p>
      <div class="mk-btns"><button type="button" class="btn ghost" id="m54-ax">إلغاء</button><button type="button" class="btn" id="m54-ago">احفظ</button></div></div>`);
    if (!s) return;
    const box = s.querySelector(".m54-sh"), $ = (q) => box.querySelector(q);
    const tIn = $("#m54-t");
    const loadT = () => { const c = cur(); tIn.value = c.lowAtCustom ? String(c.lowAt) : ""; tIn.placeholder = String(c.lowAt); $("#m54-tdef").textContent = c.lowAtCustom ? "" : `الافتراضي ${cnt(c.lowAt)}`; };
    const calc = () => {
      const c = cur(), a = Number(c.available), raw = $("#m54-q").value, v = Number(raw);
      $("#m54-anow").textContent = `متاح الآن ${cnt(a)}`;
      const bad = raw === "" || !Number.isInteger(v) || v < (mode === "set" ? 0 : 1) ? (mode === "set" ? "الكمية عدد صحيح 0 أو أكثر" : "الكمية عدد صحيح 1 أو أكثر") : mode === "remove" && v > a ? `المتاح ${cnt(a)} فقط` : "";
      const nq = mode === "add" ? a + v : mode === "remove" ? a - v : v;
      $("#m54-calc").innerHTML = bad ? "" : `<span>الكمية الجديدة</span><b dir="ltr">${mode === "set" ? `${a} → ${nq}` : `${a} ${mode === "add" ? "+" : "−"} ${v} = ${nq}`}</b>`;
      $("#m54-ae").textContent = raw === "" ? "" : bad;
      $("#m54-q").setAttribute("aria-invalid", String(!!bad && raw !== ""));
      $("#m54-ago").textContent = bad ? "احفظ" : `احفظ · ${cnt(nq)}`;
      return bad ? null : { v, nq };
    };
    loadT(); calc(); $("#m54-ah").focus();
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (!b) return; const i = $("#" + b.dataset.for), n = (parseInt(i.value, 10) || 0) + Number(b.dataset.step); i.value = String(Math.max(0, n)); i.dispatchEvent(new Event("input", { bubbles: true })); });
    box.addEventListener("change", (e) => {
      if (e.target.name === "m54-v") { vid = e.target.value; loadT(); calc(); }
      if (e.target.name === "m54-m") { mode = e.target.value; if (mode === "set") $("#m54-q").value = String(cur().available); else if (Number($("#m54-q").value) < 1) $("#m54-q").value = "1"; calc(); }
      if (e.target.name === "m54-r") { reason = e.target.value; $(".m54-note-f").hidden = reason !== "other" && reason !== "damaged"; }
    });
    $("#m54-q").addEventListener("input", calc);
    $("#m54-ax").addEventListener("click", () => { CLOSE(); back?.focus?.(); });
    $("#m54-ago").addEventListener("click", async (e) => {
      const x = calc(); if (!x) { $("#m54-q").focus(); return; }
      const c = cur(), tv = tIn.value.trim(), tNum = tv === "" ? null : Number(tv);
      if (tNum !== null && (!Number.isInteger(tNum) || tNum < 0 || tNum > 10000)) { $("#m54-ae").textContent = "حد التنبيه عدد صحيح من 0 إلى 10000"; tIn.focus(); return; }
      const btn = e.currentTarget; btn.disabled = true; $("#m54-ae").textContent = "";
      try {
        const changes = mode === "set" ? x.nq !== Number(c.available) : true;
        if (changes) await call("POST", `${S}/listings/${enc(it.id)}/adjust`, { key: k, mode, qty: x.v, ...(mode === "set" ? { expected: Number(c.available) } : {}), reason, note: $("#m54-n").value.trim() || undefined, ...(vid ? { variantId: vid } : {}) });
        if (tNum !== (c.lowAtCustom ? c.lowAt : null)) await api("PUT", `${S}/listings/${enc(it.id)}/threshold`, { lowStockAt: tNum, ...(vid ? { variantId: vid } : {}) });
        CLOSE(); T("حُفظت الكمية"); reload();
      } catch (er) {
        btn.disabled = false;
        if (er?.code === "stock_changed" && er.current != null) { c.available = Number(er.current); calc(); } // show the new current value first
        $("#m54-ae").textContent = er?.code === "stock_changed" ? "تغيّر المخزون قبل الحفظ (طلب أو تعديل آخر). حدّث الصفحة ثم عدّل من الكمية الجديدة." : errText(er);
      }
    });
  }

  /* ---------- bulk: «add» by default, preview, all or nothing, a result per product ---------- */
  function bulkSheet(rows, done) {
    const ok = rows.filter((r) => !r.variantCount && r.quantity != null), skip = rows.filter((r) => r.variantCount || r.quantity == null);
    let mode = "add";
    const k = key();
    const s = SH(`<div class="mk-sheet m54-sh" role="dialog" aria-modal="true" aria-labelledby="m54-bh" aria-describedby="m54-bs"><h3 id="m54-bh" tabindex="-1"></h3><p class="m54-sub" id="m54-bs"></p>
      <div class="m52-segs" role="radiogroup" aria-label="نوع التحديث"><label><input type="radio" name="m54-bm" value="add" checked><span>أضف</span></label><label><input type="radio" name="m54-bm" value="set"><span>اضبط إلى</span></label></div>
      ${stepper("m54-bq", "الكمية", 1)}
      <ul class="m54-pv" id="m54-pv" aria-label="قبل وبعد"></ul>
      ${skip.length ? `<p class="m54-info">${ic("info", "s")}<span>المنتجات ذات الخيارات تُعدَّل من خياراتها، وتُستثنى من التعديل الجماعي (${cnt(skip.length)}).</span></p>` : ""}
      <p class="mk-ferr" id="m54-be" role="alert"></p>
      <div class="mk-btns"><button type="button" class="btn ghost" id="m54-bx">إلغاء</button><button type="button" class="btn" id="m54-bgo"${ok.length ? "" : " disabled"}>أكّد الإضافة</button></div></div>`);
    if (!s) return;
    const box = s.querySelector(".m54-sh"), $ = (q) => box.querySelector(q);
    const draw = () => {
      const raw = $("#m54-bq").value, v = Number(raw), bad = raw === "" || !Number.isInteger(v) || v < (mode === "set" ? 0 : 1);
      $("#m54-bh").innerHTML = `<span>${mode === "add" ? "إضافة كمية لـ" : "ضبط الكمية لـ"}</span> <span>${plural(ok.length, "prodG")}</span>`;
      $("#m54-bs").textContent = mode === "add" ? "تُضاف للكمية الحالية ولا تستبدلها" : "تصبح كمية كل منتج محدد هذا الرقم";
      $("#m54-pv").innerHTML = ok.map((r) => `<li><bdi data-noi18n>${h(r.title)}</bdi><b dir="ltr">${Number(r.quantity)} → ${bad ? "…" : mode === "add" ? Number(r.quantity) + v : v}</b></li>`).join("");
      $("#m54-be").textContent = bad && raw !== "" ? (mode === "set" ? "الكمية عدد صحيح 0 أو أكثر" : "الكمية عدد صحيح 1 أو أكثر") : "";
      $("#m54-bgo").textContent = mode === "add" ? "أكّد الإضافة" : "أكّد الضبط";
      $("#m54-bgo").disabled = bad || !ok.length;
      return bad ? null : v;
    };
    draw(); $("#m54-bh").focus();
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (!b) return; const i = $("#" + b.dataset.for); i.value = String(Math.max(0, (parseInt(i.value, 10) || 0) + Number(b.dataset.step))); draw(); });
    box.addEventListener("change", (e) => { if (e.target.name === "m54-bm") { mode = e.target.value; draw(); } });
    $("#m54-bq").addEventListener("input", draw);
    $("#m54-bx").addEventListener("click", () => CLOSE());
    $("#m54-bgo").addEventListener("click", async (e) => {
      const v = draw(); if (v == null) return;
      e.currentTarget.disabled = true;
      let res, blocked = false;
      try { res = await call("POST", `${S}/bulk`, { key: k, mode, qty: v, items: rows.map((r) => ({ id: r.id, ...(mode === "set" ? { expected: Number(r.quantity) } : {}) })) }); }
      catch (er) { if (er?.results) { res = { results: er.results }; blocked = true; } else { $("#m54-be").textContent = errText(er); e.currentTarget.disabled = false; return; } }
      const title = new Map(rows.map((r) => [r.id, r.title]));
      const line = (x) => `<li class="${x.ok ? "ok" : x.skipped ? "" : "d"}">${ic(x.ok ? "check" : x.skipped ? "info" : "x", "s")}<bdi data-noi18n>${h(title.get(x.id) || "")}</bdi><span>${x.ok ? `<b dir="ltr">${x.before ?? ""} → ${x.after ?? ""}</b>` : h(x.error || "")}</span></li>`;
      box.innerHTML = `<h3 id="m54-bh" tabindex="-1">${blocked ? "لم يُنفَّذ أي تعديل" : "تم التحديث"}</h3>${blocked ? `<p class="m54-sub">صحّح المنتجات المعلَّمة ثم حاول مرة ثانية. لم تتغير أي كمية.</p>` : ""}<ul class="m54-res">${res.results.map(line).join("")}</ul><div class="mk-btns"><button type="button" class="btn" id="m54-bdone">تم</button></div>`;
      box.querySelector("#m54-bh").focus();
      box.querySelector("#m54-bdone").addEventListener("click", () => { CLOSE(); done?.(); });
    });
  }

  /* ---------- «أعد للمخزون» ---------- */
  function restockSheet(x, reload) {
    if (!x) return;
    const s = SH(`<div class="mk-sheet m54-sh" role="dialog" aria-modal="true" aria-labelledby="m54-rh"><h3 id="m54-rh" tabindex="-1">إعادة المرتجع للمخزون</h3>
      <p class="m54-sub"><bdi data-noi18n>${h(x.title)}</bdi> · <span>${cnt(x.qty)} قطعة</span></p>
      <label class="m54-chk"><input type="checkbox" id="m54-ins"><span>استلمت المنتج وفحصته، وهو صالح للبيع</span></label>
      <p class="m54-info">${ic("info", "s")}<span>تُضاف الكمية مرة واحدة فقط وتُسجَّل في سجل المخزون. إن كانت قطعة تالفة، اخصمها بعد الإعادة مع السبب.</span></p>
      <p class="mk-ferr" id="m54-re" role="alert"></p>
      <div class="mk-btns"><button type="button" class="btn ghost" id="m54-rx">إلغاء</button><button type="button" class="btn" id="m54-rgo" disabled>أعد للمخزون</button></div></div>`);
    if (!s) return;
    const box = s.querySelector(".m54-sh"), $ = (q) => box.querySelector(q);
    $("#m54-rh").focus();
    $("#m54-ins").addEventListener("change", (e) => { $("#m54-rgo").disabled = !e.target.checked; });
    $("#m54-rx").addEventListener("click", () => CLOSE());
    $("#m54-rgo").addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try { await api("POST", `${S}/orders/${enc(x.order)}/restock`, { inspected: true }); CLOSE(); T("أُعيد المرتجع للمخزون"); reload(); }
      catch (er) { $("#m54-re").textContent = errText(er); e.currentTarget.disabled = false; }
    });
  }

  /* ---------- per-product history ---------- */
  const KIND_L = {
    init: "الكمية عند الإضافة", adjust_add: "إضافة", adjust_remove: "خصم", adjust_set: "ضبط الكمية", reserve: "حُجز لطلب", release: "رجع للمتاح",
    restock_refund: "رجع للمخزون: استرداد قبل الشحن", restock_return: "مرتجع أُعيد للمخزون", refund_no_restock: "استرداد بلا إعادة للمخزون", late_reserve: "خُصم لدفع متأخر", oversold: "بيع زائد: دُفع بلا مخزون كافٍ"
  };
  const RELEASE_L = { buyer_cancelled: "ألغاه المشتري", seller_cancelled: "ألغاه البائع", payment_cancelled: "أُلغي الدفع", expired: "انتهت مهلة الدفع", payment_start_failed: "تعذّر بدء الدفع" };
  function moveLine(m) {
    const cls = m.kind === "reserve" || m.kind === "late_reserve" ? "r" : m.delta > 0 ? "p" : m.delta < 0 ? "m" : "s";
    const d = m.delta > 0 ? `+${m.delta}` : m.delta < 0 ? `−${-m.delta}` : "±0";
    let t = KIND_L[m.kind] || m.kind;
    if (m.kind === "release" && RELEASE_L[m.reason]) t = `${t}: ${RELEASE_L[m.reason]}`;
    if (m.kind === "refund_no_restock" && /after_shipping/.test(m.reason || "")) t = "استرداد بعد الشحن: لم يرجع للمخزون";
    if (m.kind === "refund_no_restock" && m.reason === "partial_refund") t = "استرداد جزئي: لم يرجع للمخزون";
    const sub = [m.variant?.label ? `<span data-noi18n>${h(m.variant.label)}</span>` : "", m.ref?.type === "order" ? `<a href="#/market/orders/${enc(m.ref.id)}"><span>طلب</span> <bdi dir="ltr" data-noi18n>#${h(String(m.ref.id).slice(-6))}</bdi></a>` : "",
      ["adjust_add", "adjust_remove", "adjust_set"].includes(m.kind) && m.reason && REASON_L[m.reason] ? REASON_L[m.reason] : "", m.note ? `<span data-noi18n>${h(m.note)}</span>` : "",
      m.actor?.self ? "بواسطتك" : m.actor?.handle ? `<bdi dir="ltr" data-noi18n>@${h(m.actor.handle)}</bdi>` : "تلقائي"].filter(Boolean).map((x) => `<span>${x}</span>`).join(" · ");
    return `<li><span class="m54-dl ${cls}" dir="ltr">${d}</span><div class="m54-htx"><b>${h(t)}</b><small>${sub}</small></div><div class="m54-hw"><time datetime="${h(m.at)}">${h(when(m.at))}</time><span dir="ltr">${m.before == null ? "—" : `${m.before} → ${m.after}`}</span></div></li>`;
  }
  async function log(p, lid, o = {}) {
    p.innerHTML = `<div class="m54"><div class="m54-skl"></div></div>`;
    let d, vf = null, items = [], next = null;
    const load = async (cursor) => api("GET", `${S}/listings/${enc(lid)}/moves?${vf ? "variant=" + enc(vf) + "&" : ""}${cursor ? "cursor=" + enc(cursor) : ""}`);
    try { d = await load(); } catch (e) { fail(p, e, () => log(p, lid, o)); return; }
    items = d.moves; next = d.next;
    const it = d.item;
    const draw = () => {
      p.innerHTML = `<div class="m54 m54-log"><div class="m54-top"><button type="button" class="m54-ib" id="m54-back" aria-label="رجوع للمخزون">${ic("back", "fl")}</button><div><h3 id="m54-lh" tabindex="-1">سجل المخزون</h3><small><bdi data-noi18n>${h(it.title)}</bdi></small></div></div>
        <dl class="m54-kv"><div><dt>متاح</dt><dd>${cnt(it.available)}</dd></div><div><dt>محجوز لطلبات بانتظار الدفع</dt><dd>${cnt(it.held)}</dd></div><div><dt>حد التنبيه</dt><dd>${cnt(it.lowAt)}</dd></div></dl>
        <div class="m54-sh2"><h4>آخر الحركات</h4>${it.variants.length ? `<label class="m54-vf"><span class="mk-sr">الخيار</span><select id="m54-vf"><option value="">كل الخيارات</option>${it.variants.map((v) => `<option value="${h(v.id)}"${vf === v.id ? " selected" : ""}>${h(v.label)}</option>`).join("")}</select></label>` : ""}</div>
        ${items.length ? `<ul class="m54-hist">${items.map(moveLine).join("")}</ul>` : `<div class="m54-state"><span class="m54-si">${ic("hist")}</span><b>لا حركات بعد</b><p>تظهر هنا كل إضافة وخصم وحجز وإرجاع من الآن.</p></div>`}
        ${next ? `<button type="button" class="btn ghost sm m54-more" id="m54-more">المزيد</button>` : ""}
        <p class="m54-foot">${ic("clock", "s")}<span>الأوقات بتوقيت الرياض. السجل يبدأ من الإصدار 2.211، وفي البيئة التجريبية الحالية قد يُمسح مع تحديثات الخادم، فهو ليس أرشيفاً دائماً.</span></p></div>`;
      p.querySelector("#m54-back").addEventListener("click", () => o.back?.());
      p.querySelector("#m54-vf")?.addEventListener("change", async (e) => { vf = e.target.value || null; try { const x = await load(); items = x.moves; next = x.next; draw(); p.querySelector("#m54-vf")?.focus(); } catch (er) { T(errText(er)); } });
      p.querySelector("#m54-more")?.addEventListener("click", async (e) => { e.currentTarget.disabled = true; try { const x = await load(next); items = items.concat(x.moves); next = x.next; draw(); } catch (er) { T(errText(er)); e.currentTarget.disabled = false; } });
    };
    draw();
    p.querySelector("#m54-lh")?.focus();
  }

  /* the List / Inventory switch at the top of «منتجاتي» */
  const seg = (view) => `<div class="m54-seg" role="tablist" aria-label="عرض منتجاتي"><button type="button" role="tab" id="m54-s-list" data-view="list" aria-selected="${view !== "stock"}" tabindex="${view !== "stock" ? 0 : -1}">القائمة</button><button type="button" role="tab" id="m54-s-stock" data-view="stock" aria-selected="${view === "stock"}" tabindex="${view === "stock" ? 0 : -1}">المخزون</button></div>`;

  window.MPM54 = { ready, inventory, skel, fail, log, adjustSheet, bulkSheet, restockSheet, seg, version: "2.211.0" };
})();
