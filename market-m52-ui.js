/* مجتمع بلس — v2.209 «السوق M5-2 · إدارة المنتجات» (sub-chunk "mk52" of "market", with its own stylesheet market-m52.css).
 * Wraps what exists, never replaces it: every read and write goes through the endpoints the seller pages already use
 *   GET /api/me/market/listings (the newest 200, no pagination) · PATCH / DELETE /api/market/listings/:id
 *   POST /api/market/v6/listings/bulk (price · stock · delete) · POST …/:id/duplicate · POST / DELETE …/:id/schedule
 * and never calls an order, payment, escrow, membership or Pi API.
 *   list   «منتجاتي»: search, six status filters with counts, seven sorts (on the device, over the seller's own list), a card per
 *          product (photo, name, price, status, quantity, views, options count, publish time), a per-product actions sheet and a
 *          selection mode whose bulk actions confirm first and report a result per product (price changes can be undone).
 *   form   #/market/new: the existing form sections regrouped into four steps (the nodes are moved, so every listener of
 *          market-ui / v5 / v6 keeps working); #/market/edit/:id: the same groups as tabs, changed fields marked, a summary bar
 *          with discard, and server errors routed to their field by code.
 * UI strings are Arabic (the source language); English comes from i18n-enextra.js like the rest of the app. */
(function MarketM52() {
  const U = window.MPMarket?._u;
  if (!U || window.MPM52) return;
  const { h, enc, api, cnt, errText, imgOf, safeUrl, cover, piA, say, confirmSheet, arN } = U;
  const V6 = "/api/market/v6";
  /* Arabic counts: 0 · 1 · 2 · 3–10 · 11–99 · 100+ (×00–×02) each take their own form; English comes from the catalogue keys of
   * each form (i18n-enextra.js). `two` is the noun case after a verb or a preposition («حذف منتجين»), the plain one is nominative. */
  const FORMS = {
    prod: ["لا منتجات", "منتج واحد", "منتجان", "{n} منتجات", "{n} منتجاً", "{n} منتج"],
    prodG: ["لا منتجات", "منتج واحد", "منتجين", "{n} منتجات", "{n} منتجاً", "{n} منتج"],
    opt: ["لا خيارات", "خيار واحد", "خياران", "{n} خيارات", "{n} خياراً", "{n} خيار"],
    view: ["لا مشاهدات", "مشاهدة واحدة", "مشاهدتان", "{n} مشاهدات", "{n} مشاهدة", "{n} مشاهدة"]
  };
  const plural = (n, k) => {
    n = Math.max(0, Math.trunc(Number(n) || 0));
    const m = n % 100,
      f = FORMS[k];
    return (n === 0 ? f[0] : n === 1 ? f[1] : n === 2 ? f[2] : m >= 3 && m <= 10 ? f[3] : m >= 11 ? f[4] : f[5]).replace("{n}", cnt(n));
  };
  /* runs fn over the list a few at a time (never more than k requests in flight), results in the list's order */
  async function pool(list, fn, k = 4) {
    const out = new Array(list.length);
    let i = 0;
    const one = async () => {
      while (i < list.length) {
        const j = i++;
        out[j] = await fn(list[j], j);
      }
    };
    await Promise.all(Array.from({ length: Math.min(k, list.length) }, one));
    return out;
  }
  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    sort: '<path d="M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3"/>',
    more: '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    play: '<path d="M7 5l12 7-12 7z"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>'
  };
  const ic = k => `<svg class="m52-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[k] || ""}</svg>`;
  const T = s => (typeof toast === "function" ? toast(s) : null);
  const SH = html => (typeof sheet === "function" ? sheet(html) : null);
  const CLOSE = () => (typeof closeSheet === "function" ? closeSheet() : null);
  const UNIT = 1e7; // Pi has 7 decimals (server/lib/ledger.js)
  const fmtWhen = iso => {
    try {
      return new Intl.DateTimeFormat("ar-EG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    } catch {
      return "";
    }
  };
  const piNum = v => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const piTxt = v => (arN ? arN(piNum(v)) : String(piNum(v)));

  /* ======================= state of a listing (the system's own statuses) ======================= */
  const STATES = [
    ["all", "الكل"],
    ["active", "نشط"],
    ["draft", "مسودة"],
    ["paused", "موقوف"],
    ["sold", "نافد"],
    ["sched", "مجدول"]
  ];
  const SLABEL = Object.fromEntries(STATES);
  function stateOf(L) {
    if (L.status === "sold_out") return "sold";
    if (L.status === "draft") return L.scheduledAt ? "sched" : "draft";
    if (L.status === "paused") return "paused";
    if (L.status === "active" && L.kind !== "digital" && L.quantity != null && Number(L.quantity) <= 0) return "sold";
    return L.status === "active" ? "active" : L.status;
  }
  const SORTS = [
    ["new", "الأحدث", (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))],
    ["old", "الأقدم", (a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || ""))],
    ["price_asc", "السعر: الأقل أولاً", (a, b) => piNum(a.price) - piNum(b.price)],
    ["price_desc", "السعر: الأعلى أولاً", (a, b) => piNum(b.price) - piNum(a.price)],
    ["stock", "الكمية: الأقل أولاً", (a, b) => (a.quantity == null ? Infinity : Number(a.quantity)) - (b.quantity == null ? Infinity : Number(b.quantity))],
    ["views", "الأكثر مشاهدة", (a, b) => Number(b.views || 0) - Number(a.views || 0)],
    ["name", "الاسم (أ–ي)", (a, b) => String(a.title || "").localeCompare(String(b.title || ""), document.documentElement.lang || "ar")]
  ];
  const KINDS = [
    ["", "كل الأنواع"],
    ["physical", "ملموس"],
    ["digital", "رقمي"]
  ];
  const S = { f: "all", q: "", sort: "new", kind: "" };
  try {
    const s = localStorage.getItem("mp.m52.sort");
    if (SORTS.some(([k]) => k === s)) S.sort = s;
  } catch {
    /* private mode */
  }
  const LIMIT = 200; // GET /api/me/market/listings LIMIT 200 (newest first), no pagination

  /* ======================= «منتجاتي» ======================= */
  function skel(p) {
    p.innerHTML = `<div class="m52 m52-load" aria-busy="true"><span class="mk-sr" role="status">جارٍ تحميل منتجاتك</span><ul class="m52-list">${[0, 1, 2, 3].map(() => `<li class="m52-row"><span class="m52-th m52-sk"></span><span class="m52-tx"><span class="m52-sk l1"></span><span class="m52-sk l2"></span></span></li>`).join("")}</ul></div>`;
  }
  function fail(p, e, retry) {
    p.innerHTML = `<div class="m52"><div class="m52-state m52-err" role="alert"><span class="m52-si">${ic("alert")}</span><b>تعذّر تحميل منتجاتك</b><p>تحقق من الاتصال. لم يتغير شيء في منتجاتك.</p><p class="m52-why">${h(errText(e))}</p><button type="button" class="btn ghost sm" id="m52-retry">${ic("refresh")}<span>أعد المحاولة</span></button></div></div>`;
    p.querySelector("#m52-retry").addEventListener("click", () => retry());
  }
  function list(p, rows, o = {}) {
    const reload = o.reload || (() => {});
    const sel = new Set();
    let selecting = false;
    const capped = rows.length >= LIMIT; // the API returns the newest 200 and no total: counts below are of these rows only
    const kindOk = L => !S.kind || (S.kind === "digital" ? L.kind === "digital" : L.kind !== "digital");
    p.innerHTML = `<div class="m52" id="m52">
      <div class="m52-tools"><form class="m52-q" role="search" id="m52-qf">${ic("search")}<label class="mk-sr" for="m52-q">ابحث في منتجاتك</label><input type="search" id="m52-q" placeholder="ابحث بالاسم" value="${h(S.q)}" autocomplete="off" enterkeyhint="search"></form>
        <button type="button" class="m52-ib" id="m52-sortb" aria-haspopup="dialog" aria-label="الترتيب والنوع">${ic("sort")}</button></div>
      <ul class="m52-chips" id="m52-chips" aria-label="تصفية حسب الحالة"></ul>
      <div class="m52-bar"><p class="m52-sum" id="m52-sum" role="status" aria-live="polite"></p><button type="button" class="m52-lnk" id="m52-selb" aria-pressed="false">${ic("check")}<span>تحديد</span></button></div>
      ${capped ? `<p class="m52-cap" role="note">${ic("alert")}<span>تُعرض أحدث ${cnt(LIMIT)} منتج فقط، والأعداد محسوبة منها وحدها. الأقدم لا تظهر هنا.</span></p>` : ""}
      <div class="m52-selall" id="m52-selall" hidden><label><input type="checkbox" id="m52-all"> <span>تحديد كل الظاهر</span></label><span id="m52-seln"></span></div>
      <ul class="m52-list" id="m52-list" aria-label="منتجاتك"></ul>
      <div class="m52-state" id="m52-none" hidden></div>
      <div class="sd-fab" id="m52-fab"><a class="btn" href="#/market/new">${ic("plus")}<span>إضافة منتج</span></a></div>
      <div class="m52-selbar" id="m52-selbar" role="toolbar" aria-label="إجراءات على المحدد" hidden><p><b id="m52-selc"></b><span>حتى ${cnt(100)} في المرة</span></p><div>
        <button type="button" data-bulk="active">${ic("play")}<span>تفعيل</span></button><button type="button" data-bulk="paused">${ic("pause")}<span>إيقاف مؤقت</span></button>
        <button type="button" data-bulk="price">${ic("tag")}<span>السعر</span></button><button type="button" data-bulk="stock">${ic("box")}<span>الكمية</span></button>
        <button type="button" data-bulk="delete" class="dg">${ic("trash")}<span>حذف</span></button></div></div></div>`;
    const $ = q => p.querySelector(q),
      ul = $("#m52-list");
    const visible = () => {
      const q = S.q.trim().toLowerCase(),
        cmp = (SORTS.find(([k]) => k === S.sort) || SORTS[0])[2];
      return rows
        .filter(kindOk)
        .filter(L => S.f === "all" || stateOf(L) === S.f)
        .filter(
          L =>
            !q ||
            String(L.title || "")
              .toLowerCase()
              .includes(q)
        )
        .sort(cmp);
    };
    const qtyTxt = (L, st) => {
      if (L.kind === "digital") return `<span class="m52-k">رقمي</span>`;
      if (L.quantity == null) return L.kind === "service" ? `<span class="m52-k">خدمة</span>` : "";
      const q = Number(L.quantity);
      if (st === "sold" || q <= 0) return "";
      // v2.211 «M5-4»: the inventory's own state (the seller's threshold per product / option, default 3) when the server sends it
      const low = L.stock ? L.stock.state === "low" : q <= 2;
      if (low && L.variantCount) return `<span class="m52-low">الكمية ${cnt(q)} · خيار قارب ينفد</span>`; // the product is low because one of its options is
      return low ? `<span class="m52-low">بقي ${cnt(q)}</span>` : `<span>الكمية ${cnt(q)}</span>`;
    };
    const row = L => {
      const st = stateOf(L),
        im = imgOf(L),
        src = safeUrl(im?.thumb || im?.url),
        tog = ["active", "paused"].includes(L.status) && st !== "sold",
        tid = `m52-t-${h(L.id)}`;
      return `<li class="m52-row${selecting && sel.has(L.id) ? " is-sel" : ""}" data-id="${h(L.id)}">
        ${selecting ? `<label class="m52-cb"><input type="checkbox" data-sel="${h(L.id)}"${sel.has(L.id) ? " checked" : ""} aria-describedby="${tid}"><span class="mk-sr">حدّد المنتج</span></label>` : ""}
        <a class="m52-th" href="#/market/item/${enc(L.id)}" tabindex="-1" aria-hidden="true">${src ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">` : cover(L)}</a>
        <div class="m52-tx"><a class="m52-tt" id="${tid}" href="#/market/item/${enc(L.id)}"><bdi data-noi18n>${h(L.title)}</bdi></a>
          <div class="m52-mt">${piA(L.price, "m52-pr")}<span class="m52-st s-${st}">${SLABEL[st] || h(L.status)}</span>${qtyTxt(L, st)}</div>
          <div class="m52-mt m52-m2">${L.views != null ? `<span>${ic("eye")}<span>${plural(L.views, "view")}</span></span>` : ""}${L.variantCount ? `<span>${ic("layers")}<span>${plural(L.variantCount, "opt")}</span></span>` : ""}${st === "sched" ? `<span class="m52-when">${ic("clock")}<span>${h(fmtWhen(L.scheduledAt))}</span></span>` : ""}</div></div>
        ${
          selecting
            ? ""
            : `<button type="button" class="m52-sw" role="switch" aria-checked="${L.status === "active"}" aria-label="نشط" aria-describedby="${tid}" data-tg="${h(L.id)}"${tog ? "" : " disabled"}></button>
        <button type="button" class="m52-more" data-m52-more="${h(L.id)}" aria-haspopup="dialog" aria-label="إجراءات المنتج" aria-describedby="${tid}">${ic("more")}</button>`
        }</li>`;
    };
    const draw = () => {
      const base = rows.filter(kindOk),
        n = k => (k === "all" ? base.length : base.filter(L => stateOf(L) === k).length);
      $("#m52-chips").innerHTML = STATES.map(
        ([k, l]) =>
          `<li><button type="button" class="m52-chip" data-f="${k}" aria-pressed="${S.f === k}"><span>${l}</span><b>${k === "all" && capped ? `${cnt(n(k))}+` : cnt(n(k))}</b></button></li>`
      ).join("");
      const xs = visible();
      ul.innerHTML = xs.map(row).join("");
      $("#m52-sum").innerHTML =
        `<span>${plural(xs.length, "prod")}</span>${capped ? `<span>من أحدث ${cnt(LIMIT)}</span>` : ""}<span class="m52-dot" aria-hidden="true">·</span><span>${(SORTS.find(([k]) => k === S.sort) || SORTS[0])[1]}</span>`;
      const none = $("#m52-none");
      none.hidden = xs.length > 0;
      if (!rows.length)
        none.innerHTML = `<span class="m52-si">${ic("box")}</span><b>ابدأ بأول منتج</b><p>صوّر منتجك وأضفه في دقيقتين، ويظهر هنا مع حالته ومخزونه.</p><a class="btn sm" href="#/market/new">${ic("plus")}<span>إضافة منتج</span></a>`;
      else if (!xs.length)
        none.innerHTML = `<b>لا شيء يطابق البحث أو التصفية</b><p>جرّب كلمة أخرى أو اعرض كل الحالات.</p><button type="button" class="m52-lnk" id="m52-clr">مسح التصفية</button>`;
      $("#m52-clr")?.addEventListener("click", () => {
        S.q = "";
        S.f = "all";
        S.kind = "";
        $("#m52-q").value = "";
        draw();
        $("#m52-q").focus();
      });
      $("#m52-selb").hidden = !rows.length;
      selUI();
    };
    const selUI = () => {
      $("#m52-selbar").hidden = !selecting;
      $("#m52-selall").hidden = !selecting;
      $("#m52-fab").hidden = selecting;
      const b = $("#m52-selb");
      b.setAttribute("aria-pressed", String(selecting));
      b.innerHTML = selecting ? `${ic("x")}<span>إلغاء التحديد</span>` : `${ic("check")}<span>تحديد</span>`;
      const vis = visible().map(L => L.id);
      $("#m52-all").checked = vis.length > 0 && vis.every(id => sel.has(id));
      $("#m52-seln").textContent = sel.size ? `محدد: ${cnt(sel.size)}` : "";
      $("#m52-selc").textContent = sel.size ? `محدد: ${cnt(sel.size)}` : "لم تحدد شيئاً";
      p.querySelectorAll("[data-bulk]").forEach(x => {
        x.disabled = !sel.size;
      });
      p.querySelector(".m52")?.classList.toggle("is-bulk", selecting);
    };
    draw();
    let t;
    $("#m52-q").addEventListener("input", e => {
      clearTimeout(t);
      t = setTimeout(() => {
        S.q = e.target.value;
        draw();
      }, 150);
    });
    $("#m52-qf").addEventListener("submit", e => e.preventDefault());
    $("#m52-sortb").addEventListener("click", () => sortSheet(draw));
    $("#m52-selb").addEventListener("click", () => {
      selecting = !selecting;
      sel.clear();
      draw();
    });
    $("#m52-all").addEventListener("change", e => {
      visible().forEach(L => sel[e.target.checked ? "add" : "delete"](L.id));
      draw();
    });
    p.addEventListener("click", async e => {
      const f = e.target.closest("[data-f]");
      if (f) {
        S.f = f.dataset.f;
        draw();
        p.querySelector(`[data-f="${S.f}"]`)?.focus();
        return;
      }
      const m = e.target.closest("[data-m52-more]");
      if (m) {
        const L = rows.find(x => x.id === m.dataset.m52More);
        if (L) actions(L, reload, m);
        return;
      }
      const b = e.target.closest("[data-bulk]");
      if (b && sel.size) {
        bulk(
          b.dataset.bulk,
          rows.filter(x => sel.has(x.id)),
          reload
        );
        return;
      }
      const g = e.target.closest("[data-tg]");
      if (g && !g.disabled) {
        const L = rows.find(x => x.id === g.dataset.tg),
          to = L.status === "active" ? "paused" : "active";
        g.disabled = true;
        try {
          const r = await api("PATCH", `/api/market/listings/${enc(L.id)}`, { status: to });
          L.status = (r?.listing || r)?.status || to;
          const msg = L.status === "active" ? "المنتج نشط ويظهر في متجرك" : "أُوقف المنتج مؤقتاً";
          T(msg);
          say?.(msg);
          draw();
          p.querySelector(`[data-tg="${CSS.escape(L.id)}"]`)?.focus();
        } catch (er) {
          g.disabled = false;
          T(errText(er));
        }
      }
    });
    p.addEventListener("change", e => {
      const c = e.target.closest("[data-sel]");
      if (!c) return;
      sel[c.checked ? "add" : "delete"](c.dataset.sel);
      c.closest(".m52-row")?.classList.toggle("is-sel", c.checked);
      selUI();
    });
  }

  function sortSheet(redraw) {
    const s = SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-sth"><h3 id="m52-sth" tabindex="-1">ترتيب حسب</h3>
      <div role="radiogroup" aria-labelledby="m52-sth" class="m52-radios">${SORTS.map(([k, l]) => `<label class="m52-radio"><input type="radio" name="m52-sort" value="${k}"${S.sort === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <h4 id="m52-skh">النوع</h4><div role="radiogroup" aria-labelledby="m52-skh" class="m52-segs">${KINDS.map(([k, l]) => `<label><input type="radio" name="m52-kind" value="${k}"${S.kind === k ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <div class="mk-btns"><button type="button" class="btn" id="m52-sok">تم</button></div></div>`);
    if (!s) return;
    s.querySelector("#m52-sth").focus();
    s.addEventListener("change", e => {
      if (e.target.name === "m52-sort") {
        S.sort = e.target.value;
        try {
          localStorage.setItem("mp.m52.sort", S.sort);
        } catch {
          /* private mode */
        }
      }
      if (e.target.name === "m52-kind") S.kind = e.target.value;
      redraw();
    });
    s.querySelector("#m52-sok").addEventListener("click", () => {
      CLOSE();
      document.getElementById("m52-sortb")?.focus();
    });
  }

  /* ---------- one product: the actions its status allows ---------- */
  function actions(L, reload, opener) {
    const st = stateOf(L),
      dig = L.kind === "digital",
      items = [];
    items.push(["edit", "تعديل", `#/market/edit/${enc(L.id)}`]);
    items.push(["eye", "كيف يراه المشتري", `#/market/item/${enc(L.id)}`]);
    if (L.status === "draft") items.push(["play", "نشر الآن", null, "publish"]);
    if (L.status === "active" && st !== "sold") items.push(["pause", "إيقاف مؤقت", null, "pause"]);
    if (L.status === "paused") items.push(["play", "إعادة التفعيل", null, "activate"]);
    if (L.status === "draft" && !dig) items.push(["cal", L.scheduledAt ? "تغيير موعد النشر" : "جدولة النشر", null, "schedule", "للمسودات فقط، حتى ٦٠ يوماً"]);
    if (L.scheduledAt) items.push(["x", "إلغاء الجدولة", null, "unschedule"]);
    if (!dig) items.push(["copy", "نسخ كمسودة", null, "dup"]);
    items.push(["trash", "حذف", null, "delete", "", "dg"]);
    const s =
      SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-ah"><div class="m52-ahd"><h3 id="m52-ah" tabindex="-1"><bdi data-noi18n>${h(L.title)}</bdi></h3><span class="m52-st s-${st}">${SLABEL[st] || ""}</span></div>
      <ul class="m52-menu">${items.map(([k, l, href, act, sub, cls]) => `<li>${href ? `<a class="m52-mi" href="${href}">` : `<button type="button" class="m52-mi ${cls || ""}" data-act="${act}">`}<span class="m52-mic">${ic(k)}</span><span><span>${l}</span>${sub ? `<small>${sub}</small>` : ""}</span>${href ? "</a>" : "</button>"}</li>`).join("")}</ul>
      <p class="mk-ferr" id="m52-ae" role="alert"></p></div>`);
    if (!s) return;
    s.querySelector("#m52-ah").focus();
    s._onclose = () => opener?.isConnected && opener.focus();
    s.querySelectorAll("a.m52-mi").forEach(a => a.addEventListener("click", () => CLOSE()));
    s.querySelectorAll("[data-act]").forEach(b =>
      b.addEventListener("click", async () => {
        const act = b.dataset.act,
          err = s.querySelector("#m52-ae");
        if (act === "schedule") return scheduleSheet(L, reload);
        if (act === "delete")
          return confirmSheet("حذف المنتج؟", "يختفي من متجرك ونتائج البحث فوراً. الطلبات السابقة وسجلها لا تتأثر.", "احذف المنتج", async () => {
            await api("DELETE", `/api/market/listings/${enc(L.id)}`);
            T("حُذف المنتج");
            say?.("حُذف المنتج");
            reload();
          });
        b.disabled = true;
        err.textContent = "";
        try {
          if (act === "publish") {
            if (L.scheduledAt) await api("DELETE", `${V6}/listings/${enc(L.id)}/schedule`);
            await api("PATCH", `/api/market/listings/${enc(L.id)}`, { status: "active" });
            T("نُشر المنتج وصار ظاهراً في متجرك");
          } else if (act === "pause" || act === "activate") {
            await api("PATCH", `/api/market/listings/${enc(L.id)}`, { status: act === "pause" ? "paused" : "active" });
            T(act === "pause" ? "أُوقف المنتج مؤقتاً" : "المنتج نشط ويظهر في متجرك");
          } else if (act === "unschedule") {
            await api("DELETE", `${V6}/listings/${enc(L.id)}/schedule`);
            T("أُلغيت الجدولة، والمنتج باقٍ مسودة");
          } else if (act === "dup") {
            const r = await api("POST", `${V6}/listings/${enc(L.id)}/duplicate`);
            CLOSE();
            T("نسخنا المنتج كمسودة، عدّلها وانشرها");
            location.hash = `#/market/edit/${enc(r.listing.id)}`;
            return;
          }
          CLOSE();
          reload();
        } catch (er) {
          b.disabled = false;
          err.textContent = errText(er);
        }
      })
    );
  }
  function scheduleSheet(L, reload) {
    const pad = n => String(n).padStart(2, "0"),
      loc = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const min = new Date(Date.now() + 10 * 6e4),
      max = new Date(Date.now() + 60 * 864e5),
      cur = L.scheduledAt ? new Date(L.scheduledAt) : new Date(Date.now() + 864e5);
    const s =
      SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-sch"><h3 id="m52-sch" tabindex="-1">جدولة النشر</h3><p class="m52-sub">يبقى المنتج مسودة ويُنشر تلقائياً في الوقت المحدد.</p>
      <label class="mk-f" for="m52-sat"><span>وقت النشر</span><input type="datetime-local" id="m52-sat" dir="ltr" min="${loc(min)}" max="${loc(max)}" value="${loc(cur < min ? min : cur)}" required aria-describedby="m52-sah m52-sae"><small class="mk-hint" id="m52-sah">بعد ٥ دقائق إلى ٦٠ يوماً</small></label>
      <p class="mk-ferr" id="m52-sae" role="alert"></p><div class="mk-btns"><button type="button" class="btn" id="m52-sgo">جدول النشر</button><button type="button" class="btn ghost" id="m52-sx">إلغاء</button></div></div>`);
    if (!s) return;
    s.querySelector("#m52-sch").focus();
    s.querySelector("#m52-sx").addEventListener("click", () => CLOSE());
    s.querySelector("#m52-sgo").addEventListener("click", async e => {
      const b = e.currentTarget,
        v = s.querySelector("#m52-sat").value,
        err = s.querySelector("#m52-sae"),
        t = new Date(v).getTime();
      if (!v || !Number.isFinite(t)) {
        err.textContent = "اختر وقت النشر";
        return;
      }
      b.disabled = true;
      try {
        await api("POST", `${V6}/listings/${enc(L.id)}/schedule`, { at: new Date(t).toISOString() });
        CLOSE();
        T("جُدول نشر المنتج");
        say?.("جُدول نشر المنتج");
        reload();
      } catch (er) {
        b.disabled = false;
        err.textContent = msgOf(er);
      }
    });
  }

  /* ---------- selection: confirm first, then a result per product ---------- */
  const titleOf = L => `<bdi data-noi18n>${h(L.title)}</bdi>`;
  function bulk(action, picked, reload) {
    if (picked.length > 100) {
      T("حتى ١٠٠ منتج في المرة");
      return;
    }
    if (action === "active" || action === "paused") {
      const ok = picked.filter(L => ["active", "paused"].includes(L.status) && L.status !== action && stateOf(L) !== "sold"),
        skip = picked.length - ok.length;
      const s =
        SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-bh"><h3 id="m52-bh" tabindex="-1">${action === "active" ? "تفعيل المنتجات المحددة؟" : "إيقاف المنتجات المحددة؟"}</h3>
        <p class="m52-sub">${action === "active" ? "تظهر في متجرك والسوق فوراً." : "تختفي من متجرك والسوق حتى تعيد تفعيلها. الطلبات القائمة لا تتأثر."}</p>
        <ul class="m52-bl">${ok
          .slice(0, 6)
          .map(L => `<li>${titleOf(L)}</li>`)
          .join("")}</ul>${ok.length > 6 ? `<p class="m52-sub">و${cnt(ok.length - 6)} غيرها</p>` : ""}
        ${skip ? `<p class="m52-note">${ic("alert")}<span>سيُتخطى ${cnt(skip)}: حالتها لا تسمح أو هي كذلك أصلاً.</span></p>` : ""}
        <div class="mk-btns"><button type="button" class="btn" id="m52-bgo"${ok.length ? "" : " disabled"}>${action === "active" ? "فعّل" : "أوقف"} (${cnt(ok.length)})</button><button type="button" class="btn ghost" id="m52-bx">إلغاء</button></div></div>`);
      if (!s) return;
      s.querySelector("#m52-bh").focus();
      s.querySelector("#m52-bx").addEventListener("click", () => CLOSE());
      s.querySelector("#m52-bgo").addEventListener("click", async e => {
        e.currentTarget.disabled = true;
        // the bulk endpoint knows price · stock · delete only, so status goes through the same PATCH as the per-product switch
        // (its ownership + status rules unchanged), four at a time instead of one by one
        const res = await pool(ok, async L => {
          try {
            await api("PATCH", `/api/market/listings/${enc(L.id)}`, { status: action });
            return { L, ok: true };
          } catch (er) {
            return { L, ok: false, error: msgOf(er) };
          }
        });
        results(res, reload);
      });
      return;
    }
    if (action === "delete") {
      const s =
        SH(`<div class="mk-sheet m52-sh m52-dg" role="alertdialog" aria-modal="true" aria-labelledby="m52-bh" aria-describedby="m52-bd"><span class="m52-si dg">${ic("trash")}</span><h3 id="m52-bh" tabindex="-1">حذف ${plural(picked.length, "prodG")}؟</h3>
        <p class="m52-sub" id="m52-bd">تختفي من متجرك والبحث فوراً، وتُلغى جدولتها. الطلبات السابقة وسجلها لا تتأثر.</p>
        <ul class="m52-bl">${picked
          .slice(0, 6)
          .map(L => `<li>${titleOf(L)}</li>`)
          .join("")}</ul><p class="m52-note dg">${ic("alert")}<span>لا يمكن التراجع عن الحذف من هنا.</span></p>
        <div class="mk-btns"><button type="button" class="btn ghost" id="m52-bx">إلغاء</button><button type="button" class="btn mk-danger" id="m52-bgo">احذف (${cnt(picked.length)})</button></div></div>`);
      if (!s) return;
      s.querySelector("#m52-bh").focus();
      s.querySelector("#m52-bx").addEventListener("click", () => CLOSE());
      s.querySelector("#m52-bgo").addEventListener("click", e => runBulk(e.currentTarget, picked, { action: "delete" }, reload));
      return;
    }
    if (action === "stock" && window.MPM54?.bulkSheet) return window.MPM54.bulkSheet(picked, reload); // v2.211 «M5-4»: «add» by default, preview, all or nothing
    if (action === "stock") {
      // fallback when the "mk54" sub-chunk did not load: one quantity for each selected product
      const s =
        SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-bh"><h3 id="m52-bh" tabindex="-1">تعديل الكمية لـ ${plural(picked.length, "prodG")}</h3>
        <label class="mk-f" for="m52-bv"><span>الكمية الجديدة لكل منتج</span><input type="number" id="m52-bv" min="0" step="1" inputmode="numeric" dir="ltr" required aria-describedby="m52-bvh m52-be"><small class="mk-hint" id="m52-bvh">المنتجات اللي لها خيارات (مقاسات وألوان) تُعدّل من خياراتها.</small></label>
        <p class="mk-ferr" id="m52-be" role="alert"></p><div class="mk-btns"><button type="button" class="btn" id="m52-bgo">طبّق</button><button type="button" class="btn ghost" id="m52-bx">إلغاء</button></div></div>`);
      if (!s) return;
      s.querySelector("#m52-bh").focus();
      s.querySelector("#m52-bx").addEventListener("click", () => CLOSE());
      s.querySelector("#m52-bgo").addEventListener("click", e => {
        const v = s.querySelector("#m52-bv").value;
        if (v === "" || !Number.isInteger(Number(v)) || Number(v) < 0) {
          s.querySelector("#m52-be").textContent = "الكمية عدد صحيح 0 أو أكثر";
          return;
        }
        runBulk(e.currentTarget, picked, { action: "stock", value: Number(v) }, reload);
      });
      return;
    }
    priceSheet(picked, reload);
  }
  /* the server's own rounding (market-v6.js bulk): pct → max(1 unit, round(units × (1 + v/100))) ; set → round(v × 1e7) */
  const newPrice = (old, mode, v) =>
    mode === "pct" ? Math.max(1, Math.round(Math.round(piNum(old) * UNIT) * (1 + v / 100))) / UNIT : Math.round(v * UNIT) / UNIT;
  function priceSheet(picked, reload) {
    let mode = "pct";
    const s =
      SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-bh"><h3 id="m52-bh" tabindex="-1">تعديل السعر لـ ${plural(picked.length, "prodG")}</h3>
      <p class="m52-sub">يتغير سعر منتجاتك أنت فقط. فروق أسعار الخيارات تبقى كما هي.</p>
      <div class="m52-segs" role="radiogroup" aria-label="طريقة التعديل"><label><input type="radio" name="m52-pm" value="pct" checked><span>نسبة ٪</span></label><label><input type="radio" name="m52-pm" value="set"><span>سعر ثابت</span></label></div>
      <label class="mk-f" for="m52-bv"><span id="m52-bvl">النسبة</span><input type="number" id="m52-bv" step="any" inputmode="decimal" dir="ltr" required aria-describedby="m52-bvh m52-be"><small class="mk-hint" id="m52-bvh">من −٩٠٪ إلى +٣٠٠٪، مثلاً -10 للخصم</small></label>
      <p class="mk-ferr" id="m52-be" role="alert"></p>
      <div class="m52-pv" id="m52-pv" aria-live="polite" hidden><b>قبل التأكيد</b><ul id="m52-pvl"></ul></div>
      <div class="mk-btns"><button type="button" class="btn" id="m52-bgo" disabled>طبّق على ${plural(picked.length, "prodG")}</button><button type="button" class="btn ghost" id="m52-bx">إلغاء</button></div></div>`);
    if (!s) return;
    const $ = q => s.querySelector(q);
    $("#m52-bh").focus();
    $("#m52-bx").addEventListener("click", () => CLOSE());
    const check = () => {
      const raw = $("#m52-bv").value,
        v = Number(raw),
        err = $("#m52-be");
      let bad = "";
      if (raw === "" || !Number.isFinite(v)) bad = raw === "" ? "" : "اكتب رقماً صحيحاً";
      else if (mode === "pct" && (v < -90 || v > 300 || v === 0)) bad = "النسبة من -90٪ إلى +300٪";
      else if (mode === "set" && !(v > 0)) bad = "اكتب السعر الجديد";
      err.textContent = bad;
      $("#m52-bv").setAttribute("aria-invalid", String(!!bad));
      const ok = raw !== "" && !bad;
      $("#m52-bgo").disabled = !ok;
      $("#m52-pv").hidden = !ok;
      if (ok)
        $("#m52-pvl").innerHTML = picked
          .map(
            L =>
              `<li><span class="n">${titleOf(L)}</span><span class="pp" dir="ltr">${h(piTxt(L.price))} → <b>${h(piTxt(newPrice(L.price, mode, v)))}</b> π</span></li>`
          )
          .join("");
      return ok ? v : null;
    };
    s.addEventListener("change", e => {
      if (e.target.name !== "m52-pm") return;
      mode = e.target.value;
      $("#m52-bvl").textContent = mode === "pct" ? "النسبة" : "السعر الجديد (Pi)";
      $("#m52-bvh").textContent = mode === "pct" ? "من −٩٠٪ إلى +٣٠٠٪، مثلاً -10 للخصم" : "سعر واحد لكل المنتجات المحددة";
      check();
    });
    $("#m52-bv").addEventListener("input", check);
    $("#m52-bgo").addEventListener("click", e => {
      const v = check();
      if (v == null) return;
      const before = new Map(picked.map(L => [L.id, piNum(L.price)]));
      runBulk(e.currentTarget, picked, { action: "price", mode, value: v }, reload, before);
    });
  }
  async function runBulk(btn, picked, body, reload, before) {
    btn.disabled = true;
    try {
      const r = await api("POST", `${V6}/listings/bulk`, { ids: picked.map(L => L.id), ...body });
      const failed = new Map((r.failed || []).map(x => [x.id, x.error]));
      results(
        picked.map(L =>
          failed.has(L.id)
            ? { L, ok: false, error: failed.get(L.id) }
            : {
                L,
                ok: (r.done || []).includes(L.id),
                error: (r.done || []).includes(L.id) ? null : "تعذّر",
                from: before?.get(L.id),
                to: body.action === "price" ? newPrice(L.price, body.mode, body.value) : undefined
              }
        ),
        reload,
        body.action === "price" ? before : null
      );
    } catch (er) {
      btn.disabled = false;
      const e = btn.closest(".mk-sheet")?.querySelector(".mk-ferr");
      if (e) e.textContent = msgOf(er);
    }
  }
  function results(res, reload, before) {
    const ok = res.filter(x => x.ok).length;
    const s =
      SH(`<div class="mk-sheet m52-sh" role="dialog" aria-modal="true" aria-labelledby="m52-rh"><h3 id="m52-rh" tabindex="-1">نتيجة التنفيذ</h3><p class="m52-sub" role="status">تم ${cnt(ok)} من ${cnt(res.length)}</p>
      <ul class="m52-res">${res.map(x => `<li class="${x.ok ? "ok" : "no"}"><span class="m52-ri">${ic(x.ok ? "check" : "x")}</span><span class="n">${titleOf(x.L)}${x.ok ? "" : `<small>${h(x.error || "تعذّر")}</small>`}</span>${x.ok && x.from != null ? `<span class="pp" dir="ltr">${h(piTxt(x.from))} → ${h(piTxt(x.to))} π</span>` : ""}</li>`).join("")}</ul>
      <p class="mk-ferr" id="m52-re" role="alert"></p><div class="mk-btns"><button type="button" class="btn" id="m52-rok">تم</button>${before && ok ? `<button type="button" class="btn ghost" id="m52-undo">${ic("undo")}<span>تراجع عن تعديل السعر</span></button>` : ""}</div></div>`);
    if (!s) return;
    s.querySelector("#m52-rh").focus();
    s._onclose = () => reload();
    say?.(`تم ${ok} من ${res.length}`);
    s.querySelector("#m52-rok").addEventListener("click", () => CLOSE());
    s.querySelector("#m52-undo")?.addEventListener("click", async e => {
      e.currentTarget.disabled = true;
      // each product goes back to its own old price, which one bulk call cannot carry: per-product PATCH, four at a time
      const back = await pool(
        res.filter(y => y.ok),
        async x => {
          try {
            await api("PATCH", `/api/market/listings/${enc(x.L.id)}`, { price: before.get(x.L.id) });
            return { L: x.L, ok: true, from: x.to, to: before.get(x.L.id) };
          } catch (er) {
            return { L: x.L, ok: false, error: msgOf(er) };
          }
        }
      );
      s._onclose = null;
      results(back, reload, null);
      T("رجّعنا الأسعار السابقة");
    });
  }

  /* ======================= server errors → field + message (by code; the server's own text is never changed) ======================= */
  const BY_CODE = { price_invalid: "price", images_invalid: "images", category_invalid: "category", spam: "description" };
  const BY_TEXT = [
    [/^العنوان/, "title"],
    [/^الوصف/, "description"],
    [/^الكمية|الكمية مطلوبة/, "quantity"],
    [/^الحالة: جديد/, "condition"],
    [/^الموقع/, "location"],
    [/^طريقة التسليم/, "delivery"]
  ];
  function errField(er) {
    const c = er?.code;
    if (BY_CODE[c]) return BY_CODE[c];
    if (c === "listing_invalid") {
      const m = String(er?.message || errText(er) || "");
      for (const [re, f] of BY_TEXT) if (re.test(m)) return f;
    }
    return null;
  }
  /* codes whose server text carries a value: a UI line per code, translated by i18n (the server text stays the fallback) */
  const MSG = {
    schedule_invalid: null,
    not_draft: "الجدولة للمسودات فقط",
    bulk_invalid: null,
    spam: "يبدو الإعلان كرسالة مزعجة ولم يُنشر. عدّل النص وحاول مرة ثانية.",
    forbidden: "هذا المنتج ليس لك",
    not_found: "المنتج غير موجود"
  };
  const msgOf = er => MSG[er?.code] || errText(er);

  /* ======================= the add / edit form ======================= */
  const GROUPS_NEW = ["الأساسيات", "السعر", "الخيارات", "النشر"];
  const GROUPS_EDIT = ["الأساسي", "السعر والتصنيف", "الخيارات", "التسليم والنشر"];
  const LABEL = {
    kind: "النوع",
    title: "الاسم",
    description: "الوصف",
    price: "السعر",
    category: "التصنيف",
    condition: "حالة المنتج",
    quantity: "الكمية",
    delivery: "التسليم",
    location: "الموقع",
    images: "الصور",
    variants: "الخيارات",
    video: "الفيديو"
  };
  const WRAP = { kind: ".mk-seg-f", images: "#mk-w-images", variants: "#mk5-ved", video: "#mk5-vid" };
  const PANEL_OF = {
    kind: 0,
    images: 0,
    title: 0,
    description: 0,
    video: 0,
    price: 1,
    category: 1,
    condition: 1,
    quantity: 2,
    variants: 2,
    delivery: 3,
    location: 3,
    form: 3
  };
  async function form(v, L, f, edit, ctx = {}) {
    if (!f || f._m52) return;
    /* wait (≤ 2.5 s) for v5 / v6 to finish injecting their parts, so they are moved with the rest */
    for (let i = 0; i < 25 && window.MPMarketV6 && !v.querySelector(".mk6-ai"); i++) await new Promise(r => setTimeout(r, 100));
    if (!f.isConnected || f._m52) return;
    f._m52 = 1;
    const $ = q => v.querySelector(q),
      pg = f.closest(".mk-page");
    pg?.classList.add("m52-f", edit ? "m52-edit" : "m52-new");
    const names = edit ? GROUPS_EDIT : GROUPS_NEW;
    const nav = document.createElement("div");
    nav.className = "m52-nav";
    nav.innerHTML = edit
      ? `<div class="m52-tabs" role="tablist" aria-label="أقسام المنتج">${names.map((n, i) => `<button type="button" role="tab" id="m52-tab${i}" aria-controls="m52-p${i}" aria-selected="${!i}" tabindex="${i ? -1 : 0}"><span>${n}</span><i class="m52-tdot" aria-hidden="true"></i></button>`).join("")}</div>`
      : `<p class="m52-stepn" id="m52-stepn" aria-live="polite"></p><ol class="m52-steps" aria-label="خطوات إضافة المنتج">${names.map((n, i) => `<li data-s="${i}"><i aria-hidden="true"></i><span>${n}</span></li>`).join("")}</ol>`;
    const panels = names.map((n, i) => {
      const d = document.createElement("div");
      d.className = "m52-p";
      d.id = `m52-p${i}`;
      d.dataset.p = i;
      if (edit) {
        d.setAttribute("role", "tabpanel");
        d.setAttribute("aria-labelledby", `m52-tab${i}`);
        d.tabIndex = -1;
      } else {
        d.setAttribute("role", "group");
        d.setAttribute("aria-label", n);
      }
      return d;
    });
    const sec = id => $(`#${id}`)?.closest("section");
    const put = (i, el) => {
      if (el) panels[i].appendChild(el);
    };
    const first = f.firstElementChild;
    f.insertBefore(nav, first?.classList?.contains("mk6-draft") ? first.nextSibling : first);
    let anchor = nav;
    panels.forEach(p => {
      anchor.after(p);
      anchor = p;
    });
    /* 1 — type, photos (+ AI from the photo, short video), name and description */
    put(0, f.querySelector(".mk-seg-f"));
    put(0, f.querySelector(".mk-adv"));
    put(0, $("#mk-w-images"));
    put(0, $(".mk6-ai"));
    put(0, sec("mk-s1"));
    put(0, $("#mk5-vid"));
    /* 2 — price (+ suggestion), category, condition */
    const s2 = sec("mk-s2"),
      qty = $("#mk-w-quantity");
    put(1, s2);
    /* 3 — quantity + options (v5 keeps summing the options into the quantity) */
    const q3 = document.createElement("section");
    q3.className = "mk-sec m52-qsec";
    q3.setAttribute("aria-labelledby", "m52-qh");
    q3.innerHTML = `<h3 id="m52-qh">الكمية</h3>`;
    if (qty) q3.appendChild(qty);
    put(2, q3);
    put(2, $("#mk5-ved"));
    /* 4 — delivery, preview, schedule, the submit row */
    put(3, sec("mk-s3"));
    const pv = document.createElement("section");
    pv.className = "mk-sec m52-pvw";
    pv.setAttribute("aria-labelledby", "m52-pvh");
    pv.innerHTML = `<h3 id="m52-pvh">المعاينة</h3><div id="m52-pvc"></div>`;
    put(3, pv);
    const pvb = $("#mk6-pv");
    if (pvb) pv.appendChild(pvb);
    put(3, $("#mk6-schf"));
    put(3, $("#mk-e-form"));
    const sub = f.querySelector(".mk-submit"),
      extra = [...f.querySelectorAll(":scope > .mk-btns")].filter(x => x !== sub);
    extra.forEach(x => put(3, x));
    /* footer */
    const foot = document.createElement("div");
    foot.className = "m52-foot";
    foot.innerHTML = edit
      ? `<p class="m52-chg" id="m52-chg" role="status" aria-live="polite"></p><div class="m52-fb"><button type="button" class="btn ghost" id="m52-disc" disabled>${ic("undo")}<span>تجاهل التغييرات</span></button></div>`
      : `<div class="m52-fb"><button type="button" class="btn ghost" id="m52-back">رجوع</button><button type="button" class="btn" id="m52-next"><span>التالي</span></button></div>`;
    f.appendChild(foot);
    if (sub) foot.querySelector(".m52-fb").appendChild(sub);
    const as = $("#mk6-as");
    if (as) foot.appendChild(as);
    if (!edit && $("#mk-draft")) {
      nav.insertAdjacentHTML("afterbegin", `<button type="button" class="m52-lnk m52-dtop" id="m52-dtop">${ic("box")}<span>حفظ كمسودة</span></button>`);
      $("#m52-dtop").addEventListener("click", () => {
        attempt = Date.now();
        f.requestSubmit($("#mk-draft"));
      });
    }

    let cur = 0,
      attempt = 0;
    const go = (i, focus = true) => {
      cur = Math.max(0, Math.min(3, i));
      panels.forEach((p, k) => {
        p.hidden = k !== cur;
      });
      if (edit)
        nav.querySelectorAll("[role=tab]").forEach((t, k) => {
          t.setAttribute("aria-selected", String(k === cur));
          t.tabIndex = k === cur ? 0 : -1;
        });
      else {
        nav.querySelectorAll("[data-s]").forEach((li, k) => {
          li.className = k < cur ? "dn" : k === cur ? "on" : "";
          if (k === cur) li.setAttribute("aria-current", "step");
          else li.removeAttribute("aria-current");
        });
        $("#m52-stepn").textContent = `الخطوة ${cnt(cur + 1)} من ${cnt(4)}`;
        $("#m52-back").hidden = cur === 0;
        $("#m52-next").hidden = cur === 3;
        $("#m52-next").innerHTML = `<span>${["التالي: السعر", "التالي: الخيارات", "التالي: التسليم والمعاينة"][cur] || "التالي"}</span>`;
        if (sub) sub.hidden = cur !== 3;
      }
      if (cur === 3) preview();
      if (focus) (edit ? nav.querySelector(`#m52-tab${cur}`) : panels[cur].querySelector("h3, legend"))?.focus?.();
      pg?.scrollIntoView?.({ block: "start" });
    };
    panels.forEach(p =>
      p.querySelectorAll("h3, legend").forEach(x => {
        if (!x.hasAttribute("tabindex")) x.tabIndex = -1;
      })
    );
    if (edit) {
      const tabs = [...nav.querySelectorAll("[role=tab]")];
      tabs.forEach((t, i) => t.addEventListener("click", () => go(i)));
      nav.addEventListener("keydown", e => {
        const i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        const rtl = getComputedStyle(nav).direction === "rtl";
        const d = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, Home: -i, End: 3 - i }[e.key];
        if (d == null) return;
        e.preventDefault();
        go((i + d + 4) % 4);
      });
    } else {
      $("#m52-back").addEventListener("click", () => go(cur - 1));
      $("#m52-next").addEventListener("click", () => {
        if (stepOk(cur)) go(cur + 1);
      });
    }

    /* per-step checks (new only): the same rules and words as market-ui's own validate(); the final submit still runs it all */
    const setE = (k, msg) => {
      const p = $(`#mk-e-${k}`);
      if (p) p.textContent = msg || "";
      const el = k === "images" ? $("#mk-files") : $(`#mk-${k}`);
      el?.setAttribute("aria-invalid", String(!!msg));
      return msg ? (k === "images" ? $("#mk-files") : el) : null;
    };
    const stepOk = i => {
      const bad = [];
      const svc = f.querySelector("input[name=kind]:checked")?.value === "service";
      if (i === 0) {
        const imgs = ctx.imgs || [],
          t = $("#mk-title").value.trim();
        bad.push(setE("images", imgs.some(x => !x.id) ? "انتظر حتى يكتمل رفع الصور." : !imgs.filter(x => x.id).length ? "أضف صورة واحدة على الأقل." : ""));
        bad.push(setE("title", t.length < 3 || t.length > 120 ? (t ? "العنوان يجب أن يكون من 3 إلى 120 حرفاً." : "اكتب عنواناً للإعلان.") : ""));
      }
      if (i === 1) {
        const raw = $("#mk-price").value.trim(),
          n = Number(raw);
        bad.push(setE("price", raw === "" || !Number.isFinite(n) ? "اكتب السعر بعملة Pi." : n < 0.01 ? "السعر يجب أن يكون 0.01 Pi أو أكثر." : ""));
        bad.push(setE("category", $("#mk-category").value ? "" : "اختر فئة من القائمة."));
      }
      if (i === 2) {
        const raw = $("#mk-quantity").value.trim(),
          n = Number(raw);
        bad.push(
          setE(
            "quantity",
            raw === ""
              ? svc
                ? ""
                : "اكتب الكمية المتاحة (عدد صحيح 0 أو أكثر)."
              : !Number.isInteger(n) || n < 0
                ? "اكتب الكمية المتاحة (عدد صحيح 0 أو أكثر)."
                : ""
          )
        );
      }
      const el = bad.find(Boolean);
      if (el) {
        el.focus();
        say?.("صحّح الحقول المعلَّمة قبل المتابعة");
        return false;
      }
      return true;
    };

    /* a failed submit (client or server) lands on the step / tab of its first error */
    f.addEventListener(
      "submit",
      () => {
        attempt = Date.now();
      },
      true
    );
    let qd = 0;
    new MutationObserver(() => {
      if (qd || Date.now() - attempt > 3000) return;
      qd = 1;
      requestAnimationFrame(() => {
        qd = 0;
        const errEl = [...f.querySelectorAll(".mk-ferr")].find(x => x.textContent.trim() && x.closest(".m52-p"));
        if (!errEl) return;
        const i = Number(errEl.closest(".m52-p").dataset.p);
        if (i !== cur) {
          const keep = document.activeElement;
          go(i, false);
          const inPanel = keep && panels[i].contains(keep) ? keep : panels[i].querySelector("[aria-invalid=true]") || errEl;
          inPanel?.focus?.();
        }
      });
    }).observe(f, { subtree: true, childList: true, characterData: true });

    /* step 4 preview: what the buyer will see, from the form as it stands */
    function preview() {
      const box = $("#m52-pvc");
      if (!box) return;
      const im = (ctx.imgs || []).find(x => x.url),
        title = $("#mk-title").value.trim(),
        price = $("#mk-price").value.trim();
      const opts = [...v.querySelectorAll("#mk5-vrows .mk5-vr")]
        .map(r =>
          [...r.querySelectorAll("[data-k=size],[data-k=color],[data-k=capacity]")]
            .map(x => x.value.trim())
            .filter(Boolean)
            .join(" · ")
        )
        .filter(Boolean);
      const del = $("#mk-delivery")?.selectedOptions?.[0]?.textContent || "",
        loc = $("#mk-location")?.value.trim();
      box.innerHTML = `<div class="m52-card"><div class="m52-ph">${im ? `<img src="${h(safeUrl(im.url))}" alt="">` : `<span>${ic("box")}</span>`}<span class="m52-bdg">${ic("eye")}<span>كما يراه المشتري</span></span></div>
        <div class="m52-cb2"><b class="m52-ct" dir="auto" data-noi18n>${h(title)}</b>${title ? "" : `<b class="m52-ct">عنوان المنتج</b>`}<p class="m52-cp"><span dir="ltr">${h(price || "0")} π</span></p>
        ${
          opts.length
            ? `<ul class="m52-opts" aria-label="الخيارات">${opts
                .slice(0, 6)
                .map(o => `<li dir="auto" data-noi18n>${h(o)}</li>`)
                .join("")}</ul>`
            : ""
        }
        <p class="m52-cm">${ic("truck")}<span>${h(del)}</span>${loc ? `<span data-noi18n>· ${h(loc)}</span>` : ""}</p><p class="m52-cm">${ic("shield")}<span>دفع بالضمان</span></p></div></div>`;
    }

    if (!edit) {
      go(0, false);
      return;
    }

    /* ---------- edit: changed fields, summary, discard, unsaved guard ---------- */
    let varDirty = false,
      vidDirty = false;
    $("#mk5-ved")?.addEventListener("input", () => {
      varDirty = true;
      mark();
    });
    $("#mk5-ved")?.addEventListener("click", e => {
      if (e.target.closest("button")) {
        varDirty = true;
        mark();
      }
    });
    $("#mk5-vid")?.addEventListener("change", () => {
      vidDirty = true;
      mark();
    });
    $("#mk5-vid")?.addEventListener("click", e => {
      if (e.target.closest("button")) {
        vidDirty = true;
        mark();
      }
    });
    const KEYS = ["kind", "title", "description", "price", "category", "condition", "quantity", "delivery", "location", "images"];
    const changed = () => {
      const b = ctx.read ? ctx.read(L.status) : null,
        b0 = ctx.b0;
      const out = b && b0 ? KEYS.filter(k => JSON.stringify(b[k]) !== JSON.stringify(b0[k])) : [];
      if (varDirty) out.push("variants");
      if (vidDirty) out.push("video");
      return out;
    };
    let last = [];
    function mark() {
      if (!f.isConnected) return; // a frame scheduled by a form the router already replaced
      let ch;
      try {
        ch = changed();
      } catch {
        return;
      }
      last = ch;
      v.querySelectorAll(".m52-chg-w").forEach(w => w.classList.remove("m52-chg-w"));
      ch.forEach(k => {
        const w = $(WRAP[k] || `#mk-w-${k}`);
        if (!w) return;
        w.classList.add("m52-chg-w");
        const lab = w.querySelector(":scope > span, :scope > legend, :scope > h3");
        if (lab && !lab.querySelector(".m52-ed")) lab.insertAdjacentHTML("beforeend", `<em class="m52-ed">عُدّل</em>`);
      });
      v.querySelectorAll(".m52-ed").forEach(e => {
        if (!e.closest(".m52-chg-w")) e.remove();
      });
      nav.querySelectorAll("[role=tab]").forEach((t, i) =>
        t.classList.toggle(
          "has-chg",
          ch.some(k => PANEL_OF[k] === i)
        )
      );
      $("#m52-chg").innerHTML = ch.length
        ? `<i aria-hidden="true"></i><span>تغييرات غير محفوظة: ${cnt(ch.length)}</span><span class="m52-chl">${ch.map(k => `<span>${LABEL[k]}</span>`).join("")}</span>`
        : `<span>لا تغييرات غير محفوظة</span>`;
      $("#m52-disc").disabled = !ch.length;
      const save = $("#mk-save");
      if (save && L.status !== "draft") save.disabled = !ch.length;
    }
    let md = 0;
    const later = () => {
      if (md) return;
      md = 1;
      requestAnimationFrame(() => {
        md = 0;
        mark();
      });
    };
    f.addEventListener("input", later);
    f.addEventListener("change", later);
    const imgsUl = $("#mk-imgs");
    if (imgsUl) new MutationObserver(later).observe(imgsUl, { childList: true });
    $("#m52-disc").addEventListener("click", () =>
      confirmSheet("تجاهل التغييرات؟", "نرجع المنتج لآخر نسخة محفوظة. التغييرات اللي ما حفظتها تُحذف.", "تجاهل التغييرات", async () => {
        try {
          localStorage.removeItem(f._mk6key || "");
        } catch {
          /* private mode */
        }
        v._mkDirty = false;
        last = [];
        window.MPMarket?.form?.(ctx.id || L.id);
        T("رجّعنا آخر نسخة محفوظة");
      })
    );
    const guard = e => {
      if (!f.isConnected) {
        removeEventListener("beforeunload", guard);
        return;
      }
      if (last.length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    addEventListener("beforeunload", guard);
    f.addEventListener("submit", () => {
      setTimeout(() => {
        if (!f.isConnected) last = [];
      }, 0);
    });
    go(0, false);
    mark();
  }

  window.MPM52 = { list, skel, fail, form, errField, msgOf, stateOf, newPrice, plural, version: "2.209.0" };
})();
