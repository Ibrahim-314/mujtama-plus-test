/* مجتمع بلس — v2.212 «السوق M5-5 · إدارة الطلبات» (sub-chunk "mk55" of "market", with its own stylesheet market-m55.css).
 *   «الطلبات › المبيعات» in the seller dashboard: sections with counts (يحتاج إجراء · قيد التجهيز · في الطريق · مكتملة · ملغاة ومستردة
 *   · بانتظار الدفع), search (order number, product, buyer), sort, 20 per page with «تحميل المزيد», a quick action on each card
 *     GET  /api/market/seller/orders?section=&q=&sort=&cursor=      the signed-in seller's own orders only (checked on the server)
 *   ship + tracking in ONE step (one sheet, one notice to the buyer)
 *     POST /api/market/orders/:id/ship { carrier, number }
 *   the order page (buyer and seller): the order history (who · what · when, Riyadh time) from
 *     GET  /api/market/orders/:id/history                         (orders before v2.212: rebuilt from their timestamps)
 *   plus the display-only «مسترد جزئياً», the auto-release pause while a return is open, why a completed order takes no return, and
 *   why a shipped product is shipped before it is delivered.
 * Never writes stock, escrow, ledger, fees, prices, memberships or Pi. UI strings are Arabic (the source language); English comes from
 * i18n-enorders.js (its own catalogue chunk, loaded with this one in the English UI). */
(function MarketM55() {
  const U = window.MPMarket?._u;
  if (!U || window.MPM55) return;
  const { h, enc, api, cnt, errText, safeUrl, piA, icon } = U;
  const TZ = "Asia/Riyadh";
  const SH = (html) => (typeof sheet === "function" ? sheet(html) : null);
  const CLOSE = () => (typeof closeSheet === "function" ? closeSheet() : null);
  const T = (s) => (typeof toast === "function" ? toast(s) : null);
  const SAY = (s) => U.say?.(s);
  const EN = () => typeof DB !== "undefined" && DB.settings?.lang === "en";
  let i18nL = null;
  const ready = () => (EN() ? (i18nL ||= Promise.race([Promise.resolve(window.MPChunks?.load?.("i18n-enorders")).catch(() => { }), new Promise((r) => setTimeout(r, 2500))])) : Promise.resolve());
  const ref = (id) => "#" + String(id || "").replace(/^mo_/, "").slice(-6).toUpperCase();
  const fmt = (iso) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat(EN() ? "en-GB" : "ar-EG", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    } catch { return String(iso); }
  };

  /* ---------------- the seller's list ---------------- */
  const SEC = [["action", "يحتاج إجراء", "w"], ["preparing", "قيد التجهيز", "i"], ["transit", "في الطريق", "i"], ["done", "مكتملة", "ok"], ["closed", "ملغاة ومستردة", "n"], ["pending", "بانتظار الدفع", "n"]];
  const PILL = {
    action: ["يحتاج إجراء", "w"], preparing: ["قيد التجهيز", "i"], transit: ["في الطريق", "i"], done: ["مكتمل", "ok"], closed: ["مغلق", "n"], pending: ["بانتظار الدفع", "n"],
    partially_refunded: ["مسترد جزئياً", "n"], refunded: ["مُسترد", "n"], cancelled: ["ملغى", "n"], disputed: ["نزاع", "d"], ret: ["مرتجع", "w"]
  };
  const pill = (k) => { const p = PILL[k] || PILL.transit; return `<span class="m55-pill ${p[1]}">${p[0]}</span>`; };
  // the next step comes from the server (the same rule as the order page): ship → prepare → ship → «سلّمت»; pickup / on-site →
  // «سلّمته للمشتري» (manual delivery, no carrier or tracking); digital → none (delivered automatically on payment)
  const NEXT = { prepare: "ابدأ التجهيز", ship: "اشحن", deliver: "سلّمت", handover: "سلّمته للمشتري", "return": "راجع", dispute: "النزاع" };
  const SUB = {
    prepare: "مدفوع · لم يبدأ التجهيز", ship: "جاهز؟ أضف رقم الشحنة", deliver: "في الطريق للمشتري", handover: "استلام أو في الموقع · سلّمه ثم أكّد التسليم", "return": "طلب استرجاع · بانتظار قرارك", dispute: "نزاع مفتوح · بانتظار ردك"
  };
  const SORTS = [["new", "الأحدث"], ["old", "الأقدم"], ["total_desc", "الأعلى قيمة"], ["total_asc", "الأقل قيمة"]];

  function card(o) {
    const k = o.displayStatus === "partially_refunded" ? "partially_refunded" : o.returnStatus && o.section === "action" && o.next === "return" ? "ret" : o.status === "disputed" ? "disputed" : o.status === "refunded" ? "refunded" : o.status === "cancelled" ? "cancelled" : o.section;
    const src = safeUrl(o.cover);
    const sub = SUB[o.next] || (o.status === "paid_held" && o.delivery === "digital" ? "منتج رقمي · يُسلَّم تلقائياً بعد الدفع" : "");
    const btn = o.next ? `<button type="button" class="m55-q${o.next === "return" || o.next === "dispute" || o.next === "deliver" ? " gh" : ""}" data-m55-q="${h(o.next)}" data-id="${h(o.id)}">${NEXT[o.next]}</button>` : "";
    return `<li class="m55-oc">${src ? `<img class="m55-th" src="${h(src)}" alt="" loading="lazy">` : `<span class="m55-th" aria-hidden="true">${icon("bag")}</span>`}
      <div class="m55-tx"><a class="m55-tt" href="#/market/orders/${enc(o.id)}">${h(o.title || "طلب")}</a>
        <div class="m55-mt"><bdi class="m55-oid" dir="ltr">${h(ref(o.id))}</bdi>${o.buyer?.handle ? `<span>·</span><bdi dir="ltr">@${h(o.buyer.handle)}</bdi>` : ""}${o.variant ? `<span>·</span><span>${h(o.variant)}</span>` : ""}${o.qty > 1 ? `<span>·</span><span>× ${cnt(o.qty)}</span>` : ""}</div>
        <div class="m55-mt">${pill(k)}${sub ? `<span>${sub}</span>` : ""}<time class="m55-tm" datetime="${h(o.createdAt || "")}">${h(fmt(o.createdAt))}</time></div></div>
      <div class="m55-rt">${piA(o.total, "m55-amt")}${btn}</div></li>`;
  }

  /** host: the «المبيعات» panel; st: { section, q, sort } (from the URL); opt: { live, onState(st) } */
  async function sellerOrders(host, st, opt) {
    await ready();
    const s = { section: SEC.some(([k]) => k === st.section) ? st.section : "action", q: String(st.q || "").slice(0, 60), sort: SORTS.some(([k]) => k === st.sort) ? st.sort : "new" };
    let items = [], next = null, counts = null, summary = null, busy = false, tok = 0;
    host.innerHTML = `<div class="m55" aria-busy="true"><div class="m55-sum" id="m55-sum"></div>
      <form class="m55-srch" id="m55-sf" role="search"><label class="mk-sr" for="m55-q">ابحث في الطلبات</label><span class="m55-si" aria-hidden="true">${icon("search")}</span><input id="m55-q" type="search" maxlength="60" autocomplete="off" placeholder="رقم الطلب أو المشتري أو المنتج" value="${h(s.q)}">
        <label class="mk-sr" for="m55-sort">ترتيب الطلبات</label><select id="m55-sort" class="m55-sort">${SORTS.map(([k, l]) => `<option value="${k}"${k === s.sort ? " selected" : ""}>${l}</option>`).join("")}</select></form>
      <div class="m55-chips" role="radiogroup" aria-label="أقسام الطلبات" id="m55-chips"></div>
      <div id="m55-out"><div class="skel"></div><div class="skel"></div></div>
      <p class="m55-note">${icon("info")}<span>«يحتاج إجراء» يجمع: مدفوع لم يُجهَّز، ومرتجع أو نزاع بانتظارك. كل طلب يظهر في قسم واحد فقط.</span></p></div>`;
    const root = host.querySelector(".m55"), out = host.querySelector("#m55-out");
    const chips = () => {
      host.querySelector("#m55-chips").innerHTML = SEC.map(([k, l]) => `<button type="button" role="radio" class="m55-chip" aria-checked="${k === s.section}" tabindex="${k === s.section ? 0 : -1}" data-m55-s="${k}"><span>${l}</span><b>${cnt(counts?.[k] || 0)}</b></button>`).join("");
    };
    const sum = () => {
      if (!summary) return;
      host.querySelector("#m55-sum").innerHTML = `<div class="w"><small>يحتاج إجراء</small><b>${cnt(summary.action)}</b></div><div class="a"><small>في الطريق</small><b>${cnt(summary.transit)}</b></div><div><small>مرتجعات ونزاعات</small><b>${cnt(summary.returnsDisputes)}</b></div>`;
    };
    const empty = () => s.q ? `<div class="m55-empty"><b>لا نتائج</b><p>ما لقينا طلباً بهذا البحث في هذا القسم.</p></div>`
      : `<div class="m55-empty"><b>${{ action: "ما فيه شي ينتظرك", preparing: "لا طلبات قيد التجهيز", transit: "لا طلبات في الطريق", done: "لا طلبات مكتملة بعد", closed: "لا طلبات ملغاة أو مستردة", pending: "لا طلبات بانتظار الدفع" }[s.section]}</b><p>${s.section === "action" ? "كل طلباتك المدفوعة مُجهّزة، ولا مرتجع أو نزاع بانتظارك." : "تظهر الطلبات هنا حسب حالتها."}</p></div>`;
    const draw = () => {
      out.innerHTML = items.length ? `<ul class="m55-list">${items.map(card).join("")}</ul>${next ? `<button type="button" class="btn ghost sm m55-more" id="m55-more">تحميل المزيد</button>` : ""}` : empty();
      root.removeAttribute("aria-busy");
    };
    const load = async (more) => {
      const my = ++tok; busy = true;
      const qs = new URLSearchParams({ section: s.section, sort: s.sort }); if (s.q) qs.set("q", s.q); if (more && next) qs.set("cursor", next);
      let d; try { d = await api("GET", "/api/market/seller/orders?" + qs); } catch (e) { busy = false; if (my === tok && opt.live()) { out.innerHTML = `<div class="m55-empty" role="alert"><b>تعذّر تحميل الطلبات</b><p>${h(errText(e))}</p><button type="button" class="btn sm" id="m55-retry">أعد المحاولة</button></div>`; out.querySelector("#m55-retry")?.addEventListener("click", () => load(false)); } return; }
      busy = false;
      if (my !== tok || !opt.live()) return;
      items = more ? items.concat(d.items) : d.items; next = d.next; counts = d.counts; summary = d.summary;
      sum(); chips(); draw();
    };
    const setState = () => opt.onState?.({ ...s });
    host.addEventListener("click", async (e) => {
      const c = e.target.closest("[data-m55-s]");
      if (c) { if (c.dataset.m55S === s.section) return; s.section = c.dataset.m55S; setState(); chips(); host.querySelector(`[data-m55-s="${s.section}"]`)?.focus(); out.innerHTML = `<div class="skel"></div>`; return load(false); }
      if (e.target.closest("#m55-more")) { const b = e.target.closest("#m55-more"); if (busy) return; b.disabled = true; return load(true); }
      const q = e.target.closest("[data-m55-q]");
      if (!q) return;
      const id = q.dataset.id, k = q.dataset.m55Q;
      if (k === "ship") return shipSheet(id, () => load(false));
      if (k === "deliver" || k === "handover") {
        // the order page's own confirmation (same words, same endpoint); the server still decides (H3 · pickup / on-site · digital)
        return U.confirmSheet("تأكيد التسليم؟", "سيُبلَّغ المشتري، ويُحرَّر المبلغ تلقائياً بعد 7 أيام إن لم يؤكد أو يفتح نزاعاً.", "تم التسليم", async () => {
          await api("POST", `/api/market/orders/${enc(id)}/deliver`, {}); T("سُجّل التسليم"); SAY("سُجّل التسليم"); setTimeout(() => load(false), 0);
        });
      }
      if (k === "prepare") {
        q.disabled = true;
        try { await api("POST", `/api/market/v6/orders/${enc(id)}/preparing`, {}); T("وصل المشتري تنبيه أنك تجهّز طلبه"); SAY("سُجّل بدء التجهيز"); load(false); } catch (er) { q.disabled = false; T(errText(er)); }
        return;
      }
      location.hash = `#/market/orders/${enc(id)}`;
    });
    host.addEventListener("keydown", (e) => {
      const c = e.target.closest("[data-m55-s]"); if (!c) return;
      const d = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0; if (!d) return;
      e.preventDefault(); const all = [...host.querySelectorAll("[data-m55-s]")], i = all.indexOf(c), n = all[(i + (document.dir === "ltr" ? -d : d) + all.length) % all.length]; n.click();
    });
    let qt = null;
    host.querySelector("#m55-sf").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(qt); s.q = host.querySelector("#m55-q").value.trim(); setState(); load(false); });
    host.querySelector("#m55-q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { const v = e.target.value.trim(); if (v === s.q) return; s.q = v; setState(); load(false); }, 350); });
    host.querySelector("#m55-sort").addEventListener("change", (e) => { s.sort = e.target.value; setState(); load(false); });
    await load(false);
  }

  /* ---------------- ship + tracking: one sheet, one notice ---------------- */
  const CAR = [["smsa", "SMSA"], ["aramex", "أرامكس"], ["spl", "سبل"], ["dhl", "DHL"], ["other", "أخرى"]];
  function shipSheet(oid, done) {
    let car = "smsa";
    SH(`<div class="m55-sh" role="dialog" aria-modal="true" aria-labelledby="m55-shh"><h3 id="m55-shh">شحن الطلب</h3><p class="m55-shs">يُبلَّغ المشتري مرة واحدة برقم التتبع</p>
      <form id="m55-shf" novalidate><fieldset class="m55-car"><legend>شركة الشحن</legend>${CAR.map(([k, l]) => `<label><input type="radio" name="m55-car" value="${k}"${k === car ? " checked" : ""}><span>${l}</span></label>`).join("")}</fieldset>
        <label class="m55-lb" for="m55-trn">رقم التتبع</label><input id="m55-trn" class="m55-in" type="text" dir="ltr" maxlength="60" autocomplete="off" inputmode="text" aria-describedby="m55-trh">
        <p class="m55-hint" id="m55-trh">اختياري، ويقدر المشتري يتتبّع الشحنة منه. تقدر تضيفه أو تعدّله لاحقاً من صفحة الطلب.</p>
        <p class="m55-note">${icon("info")}<span>بعد الشحن لا يُلغى الطلب من هنا؛ أي استرداد يمر عبر الاسترجاع أو النزاع كما هو معتمد.</span></p>
        <p class="m55-err" id="m55-she" role="alert" hidden></p>
        <div class="m55-shb"><button type="button" class="btn ghost" id="m55-later">لاحقاً</button><button type="submit" class="btn" id="m55-go">${icon("truck")}أكّد الشحن</button></div></form></div>`);
    const s = document.querySelector("#sheet"); if (!s) return;
    s.querySelectorAll("input[name=m55-car]").forEach((r) => r.addEventListener("change", () => { car = r.value; }));
    s.querySelector("#m55-later").addEventListener("click", () => CLOSE());
    s.querySelector("#m55-trn").focus();
    s.querySelector("#m55-shf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = s.querySelector("#m55-go"), er = s.querySelector("#m55-she"), number = s.querySelector("#m55-trn").value.trim();
      if (number && number.replace(/[^\w]/g, "").length < 4) { er.textContent = "رقم الشحنة قصير جداً"; er.hidden = false; return; }
      b.disabled = true; er.hidden = true;
      try {
        car = s.querySelector("input[name=m55-car]:checked")?.value || car;
        await api("POST", `/api/market/orders/${enc(oid)}/ship`, number ? { carrier: car, number } : {});
        CLOSE(); T("سُجّل الشحن وبلّغنا المشتري"); SAY("سُجّل الشحن"); done?.();
      } catch (x) { b.disabled = false; er.textContent = errText(x); er.hidden = false; }
    });
  }

  /* ---------------- the order page: history + clear status notes ---------------- */
  const EVT = {
    created: "أُنشئ الطلب", paid: "تم الدفع وحُفظ المبلغ بالضمان", preparing: "بدأ التجهيز", shipped: "شُحن الطلب", tracking: "حُدّث رقم الشحنة",
    delivered: "سُلّم الطلب", completed: "أكّد المشتري الاستلام وحُرّر المبلغ للبائع", auto_completed: "حُرّر المبلغ للبائع تلقائياً",
    cancelled: "أُلغي الطلب", expired: "انتهت مهلة الدفع", refunded: "أُعيد المبلغ للمشتري", disputed: "فُتح نزاع", dispute_resolved: "حُسم النزاع",
    return_requested: "طُلب استرجاع", return_accepted: "قُبل الاسترجاع", return_rejected: "رُفض الاسترجاع", return_sent_back: "أُعيد المنتج للبائع",
    return_received: "استلم البائع المرتجع", return_closed: "أُغلق الاسترجاع", return_cancelled: "أُلغي طلب الاسترجاع"
  };
  const WHO = { system: "النظام", admin: "الإدارة", buyer: "المشتري", seller: "البائع" };
  function line(it, role) {
    const who = it.actorRole === role ? "أنت" : WHO[it.actorRole] || "";
    const extra = it.kind === "delivered" && it.meta?.manual ? "تسليم يدوي" : it.kind === "paid" && it.meta?.late ? "دفع متأخر" : "";
    return `<li class="${it.actorRole === "system" || !it.actorRole ? "g" : ""}"><i aria-hidden="true"></i><div><span>${h(EVT[it.kind] || it.kind)}</span>${extra ? ` <small class="m55-tag">${extra}</small>` : ""}<small>${who ? `<span>${who}</span> · ` : ""}<time datetime="${h(it.at || "")}">${h(fmt(it.at))}</time></small></div></li>`;
  }
  async function order(v, o, role, opt) {
    if (!role || role === "admin") return;
    await ready();
    const pg = v.querySelector(".mk-page"); if (!pg || pg._m55) return; pg._m55 = 1;
    // ship: the one sheet (carrier + number) instead of the bare confirmation, wherever the button sits (bar, ⋯ menu)
    if (role === "seller" && (o.actions || []).includes("ship")) {
      const onDoc = (e) => {
        if (!pg.isConnected) return document.removeEventListener("click", onDoc, true);
        const b = e.target.closest?.('[data-mk-act="ship"]'); if (!b) return;
        e.preventDefault(); e.stopPropagation(); CLOSE(); shipSheet(o.id, opt.reload);
      };
      document.addEventListener("click", onDoc, true);
    }
    // status notes (display only; the order status and the escrow are unchanged)
    const notes = [];
    if (o.displayStatus === "partially_refunded") notes.push(["ok", "undo", role === "buyer" ? "استُرد لك جزء من المبلغ بقرار النزاع، والباقي حُرّر للبائع." : "استُرد جزء من المبلغ للمشتري بقرار النزاع، والباقي حُرّر لك."]);
    if (o.releasePaused === "return") notes.push(["w", "clock", "التحرير التلقائي متوقف ما دام طلب الاسترجاع مفتوحاً، والمبلغ محفوظ بالضمان."]);
    if (role === "seller" && o.status === "paid_held" && o.delivery === "ship" && (o.actions || []).includes("ship")) notes.push(["i", "truck", "هذا طلب يُشحن: اشحنه وأضف رقم التتبع أولاً، وبعدها تقدر تؤكد التسليم."]);
    if (role === "seller" && o.status === "paid_held" && o.delivery === "hand") notes.push(["i", "mapPin", "طلب استلام أو تسليم في الموقع: سلّمه للمشتري ثم أكّد التسليم، بلا شركة شحن ولا رقم تتبع."]);
    if (o.status === "paid_held" && o.delivery === "digital") notes.push(["i", "info", role === "buyer" ? "منتج رقمي: يصلك تلقائياً في «مشترياتي» بعد الدفع." : "منتج رقمي: يُسلَّم تلقائياً للمشتري بعد الدفع، ولا يحتاج شحناً ولا تسليماً يدوياً."]);
    if (role === "seller" && o.status === "paid_held" && o.delivery === "unknown") notes.push(["i", "info", "طريقة تسليم هذا الطلب القديم غير معروفة، فلا يُشحن ولا يُؤكَّد تسليمه من هنا. تقدر تلغيه ويُسترد المبلغ للمشتري، أو تفتح نزاعاً."]);
    // the line under the status says what THIS order needs (the generic line speaks of shipping)
    const nx = pg.querySelector(".mk0-next") || pg.querySelector(".mk4-next span"); // M0 moves the line into its status card
    if (nx && o.status === "paid_held" && (o.delivery === "hand" || o.delivery === "digital")) nx.textContent = role === "seller"
      ? (o.delivery === "hand" ? "المبلغ محجوز بالضمان. سلّم الطلب للمشتري ثم أكّد التسليم." : "المبلغ محجوز بالضمان. المنتج الرقمي يُسلَّم تلقائياً بعد الدفع.")
      : (o.delivery === "hand" ? "مبلغك محفوظ بالضمان، والبائع يجهّز طلبك للتسليم." : "مبلغك محفوظ بالضمان، والمنتج الرقمي يصلك في «مشترياتي».");
    const sth = pg.querySelector("#mk0-sth");
    if (o.displayStatus === "partially_refunded" && sth) sth.textContent = "مسترد جزئياً";
    let x6 = null;
    const [hist] = await Promise.all([
      api("GET", `/api/market/orders/${enc(o.id)}/history`).catch(() => null),
      role === "buyer" && o.status === "completed" ? api("GET", `/api/market/v6/orders/${enc(o.id)}`).then((x) => { x6 = x; }).catch(() => null) : null
    ]);
    if (!opt.live() || !pg.isConnected) return;
    if (x6 && !x6.canReturn && !x6.returnRequest && x6.returnWhy) notes.push(["n", "info", x6.returnWhy]);
    if (notes.length) {
      const box = document.createElement("div"); box.className = "m55-notes";
      box.innerHTML = notes.map(([c, ic, t]) => `<p class="m55-sn ${c}" role="note">${icon(ic)}<span>${h(t)}</span></p>`).join("");
      const at = pg.querySelector(".mk0-stat") || pg.querySelector(".mk4-oh");
      if (at) at.after(box); else pg.append(box);
    }
    // the history: the existing «سجل الطلب» list (collapsible in the status card) is filled from the events
    if (hist?.items?.length) {
      const ol = pg.querySelector(".mk-tl") || (() => { const sec = [...pg.querySelectorAll("section")].find((s) => /سجل الطلب/.test(s.querySelector("h3")?.textContent || "")); if (!sec) return null; const p = sec.querySelector("p"); const n = document.createElement("ol"); n.className = "mk-tl"; if (p) p.replaceWith(n); else sec.append(n); return n; })();
      if (ol) {
        ol.classList.add("m55-hx");
        ol.innerHTML = hist.items.slice().reverse().map((it) => line(it, role)).join("");
        if (hist.legacy) ol.insertAdjacentHTML("afterend", `<p class="m55-hint m55-leg">طلب قديم: السجل مبني من أوقات الطلب المحفوظة.</p>`);
      }
    }
  }

  window.MPM55 = { ready, sellerOrders, shipSheet, order, version: "2.212.0" };
})();
