/* =====================================================================
 * مجتمع بلس — v2.197 «السوق بلس» UI (lazy "market" chunk, after market-ui.js; REST: /api/market/plus/*).
 * Item page: save (♥) + price-drop alerts, follow the store, trusted badge, sale price + countdown, «باقي N فقط»,
 *   «قدّم عرضاً» (offer sheet; an accepted offer turns the buy button into the agreed price), public questions + answers,
 *   seller reviews at a glance + AI summary on the buyer's press, similar listings, and for the seller: copy / discount / offers.
 * #/market/offers (incoming / sent), #/market/saved (المفضلة + saved searches), #/market/store (store profile + quick replies),
 * #/market/assist (shopping assistant), order page (tracking with carrier link, quick replies, rate the buyer), seller page
 * (store header: tagline, about, follow, share link), advisor weekly report, sale sheet, «احفظ البحث». Arabic-only like market-ui.
 * ===================================================================== */
/* v2.208 «السوق M5-1» — store accent, ONE client definition (server twin: server/lib/store-accent.js).
 * An accent is one of the six named colours (unchanged: class a-<name>, market.css) or «#rrggbb». A hex accent gets class a-x and
 * inline custom properties computed here for WCAG 2.x AA (4.5:1): --acc, the button fill --st/--acc-bg with its text --st-on, and the
 * link/icon ink for light (--sti-l, vs #f5f4fa) and dark (--sti-d, vs #17151f). Only store-owned parts read them (cover, logo,
 * follow, store links, tab marker); buy / cart / pay / escrow / nav / status colours keep the Mujtama+ tokens. A value is only ever
 * written into style= after the strict pattern test, so nothing else can reach CSS. */
(function StoreAccent() {
  if (window.MPAcc) return;
  const NAMED = { violet: "#7c3aed", teal: "#0d9488", amber: "#d97706", rose: "#e11d48", blue: "#2563eb", green: "#16a34a" };
  const AR = { violet: "بنفسجي", teal: "فيروزي", amber: "كهرماني", rose: "وردي", blue: "أزرق", green: "أخضر" };
  const HEX = /^#[0-9a-fA-F]{6}$/, DARK_TXT = "#15121f", BG_L = "#f5f4fa", BG_D = "#17151f", MIN = 4.5;
  const named = (v) => typeof v === "string" && Object.prototype.hasOwnProperty.call(NAMED, v);
  const isHex = (v) => typeof v === "string" && HEX.test(v);
  const ok = (v) => named(v) || isHex(v);
  const rgb = (x) => { const n = parseInt(x.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  const lum = (x) => { const c = rgb(x).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A.map((v, i) => v + (B[i] - v) * t)); };
  /* walk c toward `to` in 2% steps until it reaches MIN against bg */
  const reach = (c, to, bg) => { for (let i = 0; i <= 50; i++) { const x = mix(c, to, i / 50); if (ratio(x, bg) >= MIN) return { c: x, adjusted: i > 0, r: ratio(x, bg) }; } return { c: to, adjusted: true, r: ratio(to, bg) }; };
  /* the tokens of a hex accent (lower case) */
  function tokens(v) {
    const c = v.toLowerCase();
    let btn = reach(c, "#000000", "#ffffff"), on = "#ffffff";
    if (btn.adjusted && ratio(c, DARK_TXT) >= MIN && ratio(c, "#ffffff") < 3) btn = { c, adjusted: false, r: ratio(c, DARK_TXT) }, on = DARK_TXT; // a light colour keeps its own fill with dark text
    const l = reach(c, "#000000", BG_L), d = reach(c, "#ffffff", BG_D);
    return { acc: c, btn: btn.c, on, btnR: btn.r, btnAdj: btn.adjusted, inkL: l.c, inkLR: l.r, inkLAdj: l.adjusted, inkD: d.c, inkDR: d.r, inkDAdj: d.adjusted };
  }
  /* class + style for an element that carries a store accent; invalid → violet (what the API reads back for an unknown value) */
  function attr(v) {
    if (named(v)) return { cls: "a-" + v, style: "" };
    if (!isHex(v)) return { cls: "a-violet", style: "" };
    const t = tokens(v);
    return { cls: "a-x", style: `--acc:${t.acc};--acc-bg:${t.btn};--st:${t.btn};--st-on:${t.on};--sti-l:${t.inkL};--sti-d:${t.inkD}` };
  }
  /* `class="base a-…" style="…"` for a template string */
  const attrs = (base, v) => { const a = attr(v); return `class="${base} ${a.cls}"${a.style ? ` style="${a.style}"` : ""}`; };
  const PROPS = ["--acc", "--acc-bg", "--st", "--st-on", "--sti-l", "--sti-d"];
  /* (re)paint a live element: drop any a-* class and old properties first */
  function apply(el, v) {
    if (!el) return; const a = attr(v);
    [...el.classList].filter((k) => /^a-[a-z]+$/.test(k)).forEach((k) => el.classList.remove(k)); el.classList.add(a.cls);
    PROPS.forEach((p) => el.style.removeProperty(p));
    if (a.style) a.style.split(";").forEach((d) => { const i = d.indexOf(":"); el.style.setProperty(d.slice(0, i), d.slice(i + 1)); });
  }
  const swatch = (v) => (named(v) ? NAMED[v] : isHex(v) ? v.toLowerCase() : NAMED.violet);
  const en = () => document.documentElement.lang === "en";
  const n1 = (r) => { const L = en() ? "en-US" : "ar-EG", f = (x) => x.toLocaleString(L, { minimumFractionDigits: 1, maximumFractionDigits: 1 }); return `${f(Math.floor(r * 10) / 10)}:${(1).toLocaleString(L)}`; };

  /* ---------- the picker: six colours + «مخصص» (native colour input + HEX field) + contrast in both modes + live sample ----------
   * Nothing is saved here: onChange(value) only fires with a valid value; the page's own save button sends it. */
  function picker(id, cur) {
    const c = ok(cur) ? cur : "violet", custom = isHex(c), hx = swatch(c).toUpperCase();
    return `<fieldset class="m5-acc" id="${id}" data-acc="${c}"><legend>لون المتجر</legend><p class="m5-acc-d">يظهر في غلاف متجرك وشعاره وأزراره داخل متجرك فقط.</p>
      <div class="m5-sws" role="radiogroup" aria-label="الألوان الكلاسيكية">${Object.keys(NAMED).map((k) => `<label class="m5-sw" style="--sw:${NAMED[k]}"><input type="radio" name="${id}-r" value="${k}"${c === k ? " checked" : ""}><span class="mk-sr">${AR[k]}</span></label>`).join("")}<label class="m5-sw cus"><input type="radio" name="${id}-r" value="custom"${custom ? " checked" : ""}><span class="mk-sr">لون مخصص</span></label></div>
      <label class="m5-hexl" for="${id}-hx">كود اللون HEX</label>
      <div class="m5-hexr"><span class="m5-chip" aria-hidden="true" style="--sw:${hx}"></span><input type="text" id="${id}-hx" dir="ltr" maxlength="7" spellcheck="false" autocomplete="off" inputmode="text" value="${hx}" aria-describedby="${id}-er ${id}-sg" data-noi18n><label class="m5-pick"><span class="mk-sr">اختر لوناً</span><input type="color" id="${id}-cp" value="${hx.toLowerCase()}"></label></div>
      <p class="m5-err" id="${id}-er" role="alert"></p><p class="m5-sg" id="${id}-sg"></p>
      <div class="m5-ck" aria-label="فحص التباين"><h5>فحص التباين</h5><div class="m5-ckg"><div class="m5-cki lt"><b>الوضع الفاتح</b><span class="m5-cb"></span><span class="m5-cl">الروابط والأيقونات</span><span class="m5-cr"></span></div><div class="m5-cki dk"><b>الوضع الداكن</b><span class="m5-cb"></span><span class="m5-cl">الروابط والأيقونات</span><span class="m5-cr"></span></div></div></div>
      <p class="m5-note">ألوان الحالات والتنبيهات وأزرار الشراء والدفع والضمان تبقى بهوية مجتمع بلس.</p></fieldset>`;
  }
  function bindPicker(root, onChange) {
    const fs = root.matches?.(".m5-acc") ? root : root.querySelector(".m5-acc"); if (!fs) return;
    const id = fs.id, hx = fs.querySelector(`#${id}-hx`), cp = fs.querySelector(`#${id}-cp`), er = fs.querySelector(`#${id}-er`), sg = fs.querySelector(`#${id}-sg`), chip = fs.querySelector(".m5-chip");
    const paint = (v) => {
      const s = swatch(v), t = tokens(s), lt = fs.querySelector(".m5-cki.lt"), dk = fs.querySelector(".m5-cki.dk");
      chip.style.setProperty("--sw", s); fs.dataset.acc = v;
      const lnkL = named(v) ? s : t.inkL, lnkD = named(v) ? s : t.inkD;
      for (const [box, ink, r, adj] of [[lt, lnkL, ratio(lnkL, BG_L), t.inkLAdj], [dk, lnkD, ratio(lnkD, BG_D), t.inkDAdj]]) {
        const b = box.querySelector(".m5-cb"); b.style.background = t.btn; b.style.color = t.on; b.innerHTML = `<span>زر</span> <bdi dir="ltr">${n1(t.btnR)}</bdi>`;
        box.querySelector(".m5-cl").style.color = ink;
        box.querySelector(".m5-cr").innerHTML = `<bdi dir="ltr">${n1(r)}</bdi> · <span>${named(v) ? "لون كلاسيكي" : adj ? "عُدّل تلقائياً" : "ناجح"}</span>`;
      }
      sg.innerHTML = isHex(v) ? `<span>النص المقترح فوق اللون:</span> <b>${t.on === "#ffffff" ? "أبيض" : "داكن"}</b>${t.btnAdj ? ` · <span>درجة الزر</span> <bdi dir="ltr">${t.btn.toUpperCase()}</bdi>` : ""}` : "";
    };
    const set = (v, from) => { er.textContent = ""; hx.removeAttribute("aria-invalid"); if (from !== "hx") hx.value = swatch(v).toUpperCase(); if (from !== "cp") cp.value = swatch(v); paint(v); onChange(v); };
    fs.querySelectorAll(`input[name=${id}-r]`).forEach((r) => r.addEventListener("change", () => { if (r.value === "custom") { set(swatch(fs.dataset.acc).toLowerCase(), "r"); hx.focus(); hx.select(); } else set(r.value, "r"); }));
    const custom = () => { const c = fs.querySelector(`input[value=custom]`); if (c) c.checked = true; };
    hx.addEventListener("input", () => { let v = hx.value.trim(); if (v && v[0] !== "#") v = "#" + v; if (isHex(v)) { custom(); set(v.toLowerCase(), "hx"); } else if (v.length >= 7) { er.textContent = "اكتب الكود بالصيغة ‎#RRGGBB، مثل ‎#0F8B6D"; hx.setAttribute("aria-invalid", "true"); } else er.textContent = ""; });
    hx.addEventListener("blur", () => { if (!isHex(hx.value.trim().replace(/^([^#])/, "#$1"))) { hx.value = swatch(fs.dataset.acc).toUpperCase(); er.textContent = ""; hx.removeAttribute("aria-invalid"); } });
    cp.addEventListener("input", () => { custom(); set(cp.value.toLowerCase(), "cp"); });
    fs.querySelector(".m5-sw.cus").style.background = `conic-gradient(${[...Object.values(NAMED), NAMED.violet].join(", ")})`;
    Object.assign(fs.querySelector(".m5-cki.lt").style, { background: BG_L, color: DARK_TXT }); Object.assign(fs.querySelector(".m5-cki.dk").style, { background: BG_D, color: "#f4f2fa" });
    paint(fs.dataset.acc);
  }
  window.MPAcc = { NAMED, AR, ok, isHex, named, ratio, tokens, attr, attrs, apply, swatch, picker, bindPicker, MIN };
})();
(function MarketPlusUI() {
  if (window.MPMarketPlus || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, pi, piTxt, cnt, day, icon, card, stars, errText, back, chip, begin, live, focusH, confirmSheet, errBox, CAT, CATS, meId, say, hostOf, subnav } = U;
  const PLUS = "/api/market/plus";
  // v2.205: Arabic counted nouns (١ ساعة · ساعتين · ٣ ساعات · ١١ ساعة), not «٤ ساعة»
  const ar = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${cnt(n)} ${few}` : `${cnt(n)} ${many}`);
  const left = (iso) => { const ms = new Date(iso) - Date.now(); if (!(ms > 0)) return "انتهى"; const hr = Math.floor(ms / 36e5); const H = (n) => ar(n, "ساعة", "ساعتين", "ساعات", "ساعة"); return hr >= 24 ? `${ar(Math.floor(hr / 24), "يوم", "يومين", "أيام", "يوماً")}${hr % 24 ? ` و${H(hr % 24)}` : ""}` : hr >= 1 ? H(hr) : ar(Math.max(1, Math.round(ms / 6e4)), "دقيقة", "دقيقتين", "دقائق", "دقيقة"); };
  const OFS = { pending: ["بانتظار رد البائع", "warn"], countered: ["البائع ردّ بسعر", "info"], accepted: ["مقبول", "ok"], declined: ["مرفوض", ""], withdrawn: ["مسحوب", ""], used: ["تم الشراء به", "ok"], expired: ["انتهت مهلته", ""] };
  const ofChip = (s) => { const [t, c] = OFS[s] || [s, ""]; return `<span class="mk-chip sbadge ${c}">${h(t)}</span>`; };
  const field = (id, label, input, hint = "") => `<label class="mk-f" for="${id}"><span>${label}</span>${input}${hint ? `<p class="mk-hint">${hint}</p>` : ""}</label>`;
  const page = (title, body, backTo = ["#/market/orders", "طلباتي"]) => `<div class="wrap mk-page">${back(backTo[0], backTo[1])}<h2 id="mk-h" tabindex="-1">${title}</h2>${body}</div>`;
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast("نُسخ ✓"); } catch { toast("انسخه يدوياً: " + text); } };
  const formSheet = (title, inner, label, onGo) => {
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="mp-st"><h3 id="mp-st" tabindex="-1" class="u-m0 u-mt4 u-mb8">${title}</h3><form id="mp-sf" novalidate>${inner}<p class="mk-ferr" id="mp-se" role="alert"></p>
      <div class="mk-btns"><button type="submit" class="btn" id="mp-sg">${label}</button><button type="button" class="btn ghost" id="mp-sx">إغلاق</button></div></form></div>`);
    s.querySelector("#mp-sx").addEventListener("click", () => closeSheet());
    s.querySelector("#mp-st").focus();
    s.querySelector("#mp-sf").addEventListener("submit", async (e) => { e.preventDefault(); const b = s.querySelector("#mp-sg"); b.disabled = true; s.querySelector("#mp-se").textContent = "";
      try { await onGo(s); closeSheet(); } catch (er) { b.disabled = false; s.querySelector("#mp-se").textContent = errText(er); } });
    return s;
  };

  /* ---------- item page ---------- */
  async function item(v, L, o) {
    let x; try { x = await api("GET", `${PLUS}/listing/${enc(L.id)}`); } catch { return; }
    if (!o.live()) return;
    window.MPStore?.item(v, L, o); // v2.198: vacation notice + store coupon
    const root = v.querySelector(".mk-page"), title = v.querySelector("#mk-h"), price = v.querySelector(".mk-price"), buy = v.querySelector(".mk-buy"), sellerCard = v.querySelector(".mk-seller");
    if (x.sale && price) price.insertAdjacentHTML("beforeend", ` <s class="mk-was">${pi(x.sale.wasPrice)}</s><span class="mk-sale-t">${icon("clock")} الخصم ينتهي بعد ${h(left(x.sale.endsAt))}</span>`);
    if (x.lowStock && price) price.insertAdjacentHTML("afterend", `<p class="mk-low" role="note">${icon("alert")} باقي ${cnt(x.lowStock)} فقط</p>`);
    if (!o.mine && title && x.saved !== undefined) {
      title.insertAdjacentHTML("afterend", `<button type="button" class="btn ghost sm mk-save" id="mp-save" aria-pressed="${!!x.saved}">${icon(x.saved ? "heartF" : "heart")}<span>${x.saved ? "في المفضلة" : "أضف للمفضلة"}</span></button>`);
      v.querySelector("#mp-save").addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `${PLUS}/saves/${enc(L.id)}`); b.setAttribute("aria-pressed", String(r.saved)); b.innerHTML = `${icon(r.saved ? "heartF" : "heart")}<span>${r.saved ? "في المفضلة" : "أضف للمفضلة"}</span>`; toast(r.saved ? "أُضيف للمفضلة، نبهك إذا نزل سعره" : "أُزيل من المفضلة"); } catch (er) { toast(errText(er)); } b.disabled = false; });
    }
    if (sellerCard) {
      const nm = sellerCard.querySelector(".grow b");
      if (x.trusted && nm) nm.insertAdjacentHTML("afterend", ` <span class="mk-trust-b lbl">${icon("shield")}بائع موثوق</span>`);
      if (x.tagline) sellerCard.querySelector(".grow")?.insertAdjacentHTML("beforeend", `<div class="u-t-sm">${h(x.tagline)}</div>`);
      if (!o.mine && x.following !== undefined) {
        sellerCard.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost sm" id="mp-follow" aria-pressed="${!!x.following}">${x.following ? "تتابع المتجر" : "تابع المتجر"}</button>`);
        v.querySelector("#mp-follow").addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api("POST", `${PLUS}/follow/${enc(L.seller.id)}`); b.setAttribute("aria-pressed", String(r.following)); b.textContent = r.following ? "تتابع المتجر" : "تابع المتجر"; toast(r.following ? "تابعت المتجر، يوصلك كل جديد" : "ألغيت المتابعة"); } catch (er) { toast(errText(er)); } b.disabled = false; });
      }
    }
    // offer (buyer) / tools (seller)
    if (buy) {
      if (o.mine) {
        buy.querySelector(".mk-btns")?.insertAdjacentHTML("beforeend", `<a class="btn ghost" href="#/market/new?from=${enc(L.id)}">${icon("copy")}انسخ الإعلان</a><button type="button" class="btn ghost" id="mp-sale">${icon("tag")}${x.sale ? "عدّل الخصم" : "خصم لفترة"}</button>${x.pendingOffers ? `<a class="btn ghost" href="#/market/sell?tab=orders&amp;sub=offers">${icon("tag")}${cnt(x.pendingOffers)} عرض سعر</a>` : ""}`);
        v.querySelector("#mp-sale")?.addEventListener("click", () => saleSheet(L.id, () => window.MPMarket.item(L.id), !!x.sale));
      } else if (L.status === "active") {
        const of = x.offer;
        const offerHtml = !of ? `<button type="button" class="btn ghost" id="mp-offer">${icon("tag")}قدّم عرضاً</button>`
          : of.status === "accepted" ? `<p class="mk-offer-ok" role="status">${icon("check")} البائع قبل عرضك: ${pi(of.price)} لقطعة وحدة، اشترِ خلال ${h(left(of.expiresAt))}.</p>`
          : of.status === "countered" ? `<div class="mk-offer-c"><p class="u-m0">ردّ البائع بسعر ${pi(of.counter)} بدل عرضك ${pi(of.price)}.</p><div class="mk-btns"><button type="button" class="btn" data-of="accept">اقبل ${h(piTxt(of.counter))}</button><button type="button" class="btn ghost" data-of="withdraw">لا، شكراً</button></div></div>`
          : of.status === "pending" ? `<p class="mk-offer-p">${ofChip("pending")} عرضك ${pi(of.price)} <button type="button" class="btn ghost sm" data-of="withdraw">اسحب العرض</button></p>`
          : `<p class="u-t-sm muted">${ofChip(of.status)} عرضك السابق ${pi(of.price)}. <button type="button" class="btn ghost sm" id="mp-offer">قدّم عرضاً جديداً</button></p>`;
        buy.insertAdjacentHTML("beforeend", `<div class="mk-offer" id="mp-of">${offerHtml}</div>`);
        if (of?.status === "accepted") { L._offer = of.price; const bb = v.querySelector("#mk-buy"); if (bb && !bb.disabled) bb.innerHTML = `<span class="pi-logo" aria-hidden="true">π</span>اشترِ بسعر عرضك · ${h(piTxt(of.price))}`; const q = v.querySelector("#mk-qty"); if (q) { q.value = "1"; q.max = "1"; } }
        v.querySelector("#mp-offer")?.addEventListener("click", () => formSheet("قدّم عرضاً", `<p class="u-m0 u-mb8 muted">السعر الحالي ${pi(L.price)}. إذا قبل البائع، تشتري قطعة وحدة بسعرك خلال 48 ساعة.</p>
          ${field("mp-op", "عرضك (Pi)", `<input type="number" id="mp-op" min="0.01" step="any" inputmode="decimal" dir="ltr" required>`)}${field("mp-on", "ملاحظة للبائع (اختياري)", `<input type="text" id="mp-on" maxlength="200">`)}`, "أرسل العرض",
          async (s) => { await api("POST", `${PLUS}/offers`, { listingId: L.id, price: Number(s.querySelector("#mp-op").value), note: s.querySelector("#mp-on").value }); toast("أُرسل عرضك للبائع"); say("أُرسل العرض"); window.MPMarket.item(L.id); }));
        v.querySelectorAll("[data-of]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { await api("POST", `${PLUS}/offers/${enc(of.id)}`, { action: b.dataset.of }); toast(b.dataset.of === "accept" ? "تم! تقدر تشتري بالسعر المتفق عليه" : "سُحب العرض"); window.MPMarket.item(L.id); } catch (er) { b.disabled = false; toast(errText(er)); } }));
      }
    }
    // reviews at a glance
    const rv = x.reviews || {};
    const desc = v.querySelector(".mk-desc")?.closest("section");
    const revHtml = rv.count ? `<section class="card mk-rvs" aria-labelledby="mp-rvh"><h3 id="mp-rvh" class="u-m0 u-mb8 u-t-lg">تقييمات البائع</h3><div class="mk-sum"><span class="big">${h(Number(rv.avg).toLocaleString("ar-EG"))}</span><div>${stars(rv.avg, rv.count)}<div class="u-t-sm muted">${cnt(rv.count)} تقييم</div></div></div>
      ${rv.good ? `<p class="mk-q-good">«${h(rv.good)}»</p>` : ""}${rv.bad ? `<p class="mk-q-bad">«${h(rv.bad)}»</p>` : ""}
      ${rv.count >= 2 && !o.mine ? `<button type="button" class="btn ghost sm" id="mp-rsum">${icon("sparkle")}لخّص لي التقييمات</button><div id="mp-rso" aria-live="polite"></div>` : ""}</section>` : "";
    // questions
    const qs = x.questions || [];
    const qItem = (q) => `<li class="mk-qa" data-q="${h(q.id)}"><p class="u-m0"><b>س:</b> ${h(q.text)} <span class="u-t-xs muted">@${h(q.asker?.handle || "")}</span></p>${q.answer ? `<p class="u-m0 mk-ans"><b>ج:</b> ${h(q.answer)}</p>` : o.mine ? `<form class="mk-ansf" data-ans="${h(q.id)}" novalidate><label class="mk-sr" for="mp-a-${h(q.id)}">جوابك</label><input type="text" id="mp-a-${h(q.id)}" maxlength="500" placeholder="اكتب جوابك…"><button class="btn sm" type="submit">ردّ</button></form>` : `<p class="u-m0 u-t-xs muted">بانتظار جواب البائع</p>`}</li>`;
    const qHtml = `<section class="card" aria-labelledby="mp-qh"><h3 id="mp-qh" class="u-m0 u-mb8 u-t-lg">${icon("comment")} أسئلة عن الإعلان</h3>
      ${qs.length ? `<ul class="u-lsn u-m0 u-p0" id="mp-qs">${qs.map(qItem).join("")}</ul>` : `<p class="muted u-m0" id="mp-q0">ما فيه أسئلة بعد.</p><ul class="u-lsn u-m0 u-p0" id="mp-qs"></ul>`}
      ${!o.mine && meId() ? `<form id="mp-qf" class="mk-ansf u-mt8" novalidate><label class="mk-sr" for="mp-qt">سؤالك</label><input type="text" id="mp-qt" maxlength="300" placeholder="اسأل البائع علناً (بدون أرقام أو روابط)"><button class="btn sm" type="submit">اسأل</button></form><p class="mk-ferr" id="mp-qe" role="alert"></p>` : ""}</section>`;
    const sim = (x.similar || []).length ? `<section aria-labelledby="mp-simh"><h3 id="mp-simh" class="u-t-lg">منتجات مشابهة</h3><ul class="mk-grid f-grid mk-sim">${x.similar.map(card).join("")}</ul></section>` : "";
    (desc || root.lastElementChild).insertAdjacentHTML("afterend", revHtml + qHtml);
    root.querySelector(":scope > p.u-t-xs")?.insertAdjacentHTML("beforebegin", sim);
    v.querySelector("#mp-rsum")?.addEventListener("click", async (e) => { const b = e.currentTarget, out = v.querySelector("#mp-rso"); b.disabled = true; out.innerHTML = `<div class="skel sm"></div>`;
      try { const r = await api("POST", `${PLUS}/review-summary/${enc(L.seller.id)}`); out.innerHTML = `${r.praise ? `<p class="mk-q-good"><b>يمدحون:</b> ${h(r.praise)}</p>` : ""}${r.complaints ? `<p class="mk-q-bad"><b>ينتقدون:</b> ${h(r.complaints)}</p>` : ""}`; }
      catch (er) { b.disabled = false; out.innerHTML = `<p role="alert" class="u-t-sm">${er?.code === "no_connection" ? `اربط مزوّد ذكاء من <a href="#/aihub">مركز الذكاء</a> عشان ألخّص لك.` : h(errText(er))}</p>`; } });
    v.querySelector("#mp-qf")?.addEventListener("submit", async (e) => { e.preventDefault(); const f = e.currentTarget, t = f.querySelector("input"), err = v.querySelector("#mp-qe"); if (t.value.trim().length < 3) { err.textContent = "اكتب سؤالك."; return; }
      f.querySelector("button").disabled = true; err.textContent = "";
      try { const r = await api("POST", `${PLUS}/questions`, { listingId: L.id, text: t.value }); v.querySelector("#mp-q0")?.remove(); v.querySelector("#mp-qs").insertAdjacentHTML("afterbegin", qItem(r.question)); t.value = ""; toast("وصل سؤالك للبائع"); } catch (er) { err.textContent = errText(er); }
      f.querySelector("button").disabled = false; });
    v.querySelectorAll("[data-ans]").forEach((f) => f.addEventListener("submit", async (e) => { e.preventDefault(); const t = f.querySelector("input"); if (!t.value.trim()) return; f.querySelector("button").disabled = true;
      try { await api("POST", `${PLUS}/questions/${enc(f.dataset.ans)}/answer`, { text: t.value }); f.outerHTML = `<p class="u-m0 mk-ans"><b>ج:</b> ${h(t.value.trim())}</p>`; toast("نُشر جوابك"); } catch (er) { f.querySelector("button").disabled = false; toast(errText(er)); } }));
    window.MPMarketV4?.itemExtras(v, L, x, o); // v2.200: rating breakdown, seller badges, same-store + recently viewed rails
  }

  /* ---------- sale sheet (seller) ---------- */
  function saleSheet(lid, done, has) {
    formSheet("خصم لفترة محدودة", `<p class="u-m0 u-mb8 muted">يظهر السعر القديم مشطوباً، ويرجع تلقائياً بعد انتهاء المدة. من حفظ الإعلان في المفضلة يوصله تنبيه.</p>
      ${field("mp-sp", "نسبة الخصم", `<select id="mp-sp">${[10, 15, 20, 25, 30, 40, 50].map((p) => `<option value="${p}"${p === 20 ? " selected" : ""}>${cnt(p)}٪</option>`).join("")}</select>`)}
      ${field("mp-sh", "المدة", `<select id="mp-sh"><option value="24">24 ساعة</option><option value="48" selected>48 ساعة</option><option value="72">3 أيام</option><option value="168">أسبوع</option></select>`)}
      <label class="mk-chk"><input type="checkbox" id="mp-sn" checked> بلّغ متابعي متجري</label>${has ? `<button type="button" class="btn ghost sm u-mt8" id="mp-send">أوقف الخصم الحالي</button>` : ""}`, "فعّل الخصم",
      async (s) => { const r = await api("POST", `${PLUS}/sale`, { listingId: lid, percent: Number(s.querySelector("#mp-sp").value), hours: Number(s.querySelector("#mp-sh").value), notifyFollowers: s.querySelector("#mp-sn").checked }); toast(`الخصم شغّال: ${r.sale.price} Pi بدل ${r.sale.wasPrice}${r.sale.told ? ` · بلّغنا ${r.sale.told} متابع` : ""}`); done?.(); });
    document.querySelector("#mp-send")?.addEventListener("click", async () => { try { await api("DELETE", `${PLUS}/sale/${enc(lid)}`); closeSheet(); toast("أُوقف الخصم ورجع السعر"); done?.(); } catch (er) { toast(errText(er)); } });
  }

  /* ---------- save search ---------- */
  function saveSearch(g) {
    formSheet("احفظ البحث ونبهك", `<p class="u-m0 u-mb8 muted">أول ما ينزل إعلان يطابق، يوصلك تنبيه.</p>
      ${field("mp-ssq", "كلمة البحث", `<input type="text" id="mp-ssq" maxlength="80" value="${h(g.q || "")}">`)}
      ${field("mp-ssc", "الفئة", `<select id="mp-ssc"><option value="">الكل</option>${CATS.map(([k, l]) => `<option value="${k}"${g.category === k ? " selected" : ""}>${h(l)}</option>`).join("")}</select>`)}
      <div class="mk-2c">${field("mp-ssm", "أعلى سعر (Pi)", `<input type="number" id="mp-ssm" min="0" step="any" inputmode="decimal" dir="ltr" value="${h(g.max || "")}">`)}${field("mp-ssy", "المدينة", `<input type="text" id="mp-ssy" maxlength="40" value="${h(g.city || "")}">`)}</div>`, "احفظ",
      async (s) => { await api("POST", `${PLUS}/searches`, { q: s.querySelector("#mp-ssq").value, category: s.querySelector("#mp-ssc").value, max: s.querySelector("#mp-ssm").value, city: s.querySelector("#mp-ssy").value }); toast("حُفظ البحث، نبهك أول ما ينزل شي"); });
  }

  /* ---------- #/market/offers ---------- */
  const OF = { tab: "seller" };
  async function offersView() {
    const v = hostOf(), emb = v !== view, token = begin();
    v.innerHTML = (emb ? (t, b) => `<div class="wrap mk-page">${b}</div>` : page)(`${icon("tag")} عروض الأسعار`, `<div class="mk-tabs seg" role="tablist" aria-label="العروض">${[["seller", "الواردة لي"], ["buyer", "اللي أرسلتها"]].map(([k, l]) => `<button type="button" role="tab" aria-selected="${OF.tab === k}" data-oft="${k}">${l}</button>`).join("")}</div><div id="mp-ofp" aria-live="polite"><div class="skel"></div></div>`);
    focusH();
    v.querySelectorAll("[data-oft]").forEach((b) => b.addEventListener("click", () => { OF.tab = b.dataset.oft; offersView(); }));
    let r; try { r = await api("GET", `${PLUS}/offers?role=${OF.tab}`); } catch (e) { if (live(token)) v.querySelector("#mp-ofp").innerHTML = errBox(e); return; }
    if (!live(token)) return;
    const seller = OF.tab === "seller", items = r.items || [];
    v.querySelector("#mp-ofp").innerHTML = items.length ? `<ul class="card mk-list">${items.map((o) => `<li class="mk-row mk-ofr" data-ofid="${h(o.id)}"><div class="grow"><a href="#/market/item/${enc(o.listingId)}">${h(o.listing?.title || "الإعلان")}</a>
      <div class="u-t-sm muted">${seller ? `@${h(o.buyer?.handle || "")}` : `البائع @${h(o.seller?.handle || "")}`} · عرض ${pi(o.price)}${o.counter ? ` · مقابل ${pi(o.counter)}` : ""}${o.listing ? ` · السعر ${pi(o.listing.price)}` : ""}</div>${o.note ? `<div class="u-t-sm">«${h(o.note)}»</div>` : ""}
      ${seller && o.status === "pending" ? `<div class="mk-btns u-mt6"><button type="button" class="btn sm" data-oa="accept">اقبل</button><button type="button" class="btn ghost sm" data-oa="counter">ردّ بسعر</button><button type="button" class="btn ghost sm" data-oa="decline">ارفض</button></div>` : ""}
      ${!seller && o.status === "countered" ? `<div class="mk-btns u-mt6"><button type="button" class="btn sm" data-oa="accept">اقبل ${h(piTxt(o.counter))}</button><button type="button" class="btn ghost sm" data-oa="withdraw">اسحب</button></div>` : ""}
      ${!seller && o.status === "accepted" ? `<a class="btn sm u-mt6" href="#/market/item/${enc(o.listingId)}">اشترِ الحين</a>` : ""}</div><div class="mk-side">${ofChip(o.status)}</div></li>`).join("")}</ul>`
      : `<div class="empty mk-empty">${seller ? "ما وصلك أي عرض سعر بعد." : "ما أرسلت أي عرض بعد."}</div>`;
    v.querySelectorAll("[data-oa]").forEach((b) => b.addEventListener("click", async () => {
      const oid = b.closest("[data-ofid]").dataset.ofid, a = b.dataset.oa;
      if (a === "counter") return formSheet("ردّ بسعر", field("mp-oc", "سعرك (Pi)", `<input type="number" id="mp-oc" min="0.01" step="any" inputmode="decimal" dir="ltr" required>`, "بين عرض المشتري وسعر الإعلان."), "أرسل",
        async (s) => { await api("POST", `${PLUS}/offers/${enc(oid)}`, { action: "counter", price: Number(s.querySelector("#mp-oc").value) }); toast("أُرسل ردك للمشتري"); offersView(); });
      b.disabled = true;
      try { await api("POST", `${PLUS}/offers/${enc(oid)}`, { action: a }); toast({ accept: "تم القبول", decline: "رُفض العرض", withdraw: "سُحب العرض" }[a]); offersView(); } catch (er) { b.disabled = false; toast(errText(er)); }
    }));
  }

  /* ---------- #/market/saved ---------- */
  async function savedView() {
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page mk3">${subnav("saved")}<h2 id="mk-h" tabindex="-1">${icon("heartF")} المحفوظات</h2><div id="mp-svl"><div class="skel"></div></div><h3 class="u-t-lg">${icon("bell")} عمليات البحث المحفوظة</h3><div id="mp-sss"><div class="skel sm"></div></div></div>`;
    focusH();
    let a, b; try { [a, b] = await Promise.all([api("GET", `${PLUS}/saves`), api("GET", `${PLUS}/searches`)]); } catch (e) { if (live(token)) v.querySelector("#mp-svl").innerHTML = errBox(e); return; }
    if (!live(token)) return;
    const items = a.items || [];
    v.querySelector("#mp-svl").innerHTML = items.length ? `<ul class="mk3-grid">${items.map((c) => card(c).replace('<span class="price mk-pr">', c.dropped ? `<span class="mk-drop">${icon("trendUp")} نزل من ${h(piTxt(c.savedPrice))}</span><span class="price mk-pr">` : '<span class="price mk-pr">').replace('aria-pressed="false"', 'aria-pressed="true"').replace(/<use href="#i-heart"\/>/, '<use href="#i-heartF"/>')).join("")}</ul>`
      : `<div class="empty mk-empty">المحفوظات فاضية. اضغط القلب على أي منتج ونبهك إذا نزل سعره.<br><br><a class="btn" href="#/market">تصفّح السوق</a></div>`;
    const ss = b.items || [];
    const sss = v.querySelector("#mp-sss");
    sss.innerHTML = ss.length ? `<ul class="card mk-list">${ss.map((s) => `<li class="mk-row" data-ss="${h(s.id)}"><div class="grow"><b>${h([s.q, s.category ? CAT[s.category] : "", s.city, s.max ? `حتى ${piTxt(s.max)}` : ""].filter(Boolean).join(" · "))}</b>${s.lastHitAt ? `<div class="u-t-xs muted">آخر تطابق ${h(day(s.lastHitAt))}</div>` : ""}</div><button type="button" class="btn ghost sm" data-ssd aria-label="احذف البحث">حذف</button></li>`).join("")}</ul>`
      : `<p class="muted">ما حفظت أي بحث. من السوق اضغط «احفظ البحث».</p>`;
    sss.querySelectorAll("[data-ssd]").forEach((btn) => btn.addEventListener("click", async () => { const li = btn.closest("[data-ss]"); btn.disabled = true; try { await api("DELETE", `${PLUS}/searches/${enc(li.dataset.ss)}`); li.remove(); toast("حُذف البحث"); } catch (er) { btn.disabled = false; toast(errText(er)); } }));
  }

  /* ---------- #/market/store ---------- */
  async function storeView() {
    const v = view, token = begin();
    v.innerHTML = page(`${icon("store")} متجري`, `<div class="skel"></div>`);
    let r; try { r = await api("GET", `${PLUS}/store/me`); } catch (e) { if (live(token)) { v.querySelector(".skel").outerHTML = errBox(e); focusH(); } return; }
    if (!live(token)) return;
    const s = r.store || {}, replies = (s.replies || []).length ? s.replies : ["أهلاً وسهلاً، المنتج متوفر.", "الشحن خلال يومين عمل.", "أقدر أوفر لك الاستلام الشخصي."];
    v.innerHTML = page(`${icon("store")} متجري`, `<form id="mp-stf" class="mk-form" novalidate>
      <section class="mk-sec"><h3>${icon("pen")}واجهة المتجر</h3>
      ${field("mp-tg", "شعار قصير", `<input type="text" id="mp-tg" maxlength="80" value="${h(s.tagline)}" placeholder="مثلاً: إلكترونيات أصلية بضمان">`)}
      ${field("mp-ab", "نبذة عن المتجر", `<textarea id="mp-ab" maxlength="600">${h(s.about)}</textarea>`)}
      ${window.MPAcc.picker("mp-acc", s.accent)}</section>
      <section class="mk-sec"><h3>${icon("comment")}ردود جاهزة</h3><p class="mk-hint">تظهر لك في صفحة الطلب، تنسخها بضغطة وتلصقها في المحادثة. سطر لكل رد (حتى 12).</p>
      ${field("mp-rp", "الردود", `<textarea id="mp-rp" maxlength="3600" rows="6">${h(replies.join("\n"))}</textarea>`)}</section>
      <p class="mk-ferr" id="mp-ste" role="alert"></p>
      <div class="mk-btns"><button class="btn" type="submit">احفظ</button>${s.handle ? `<a class="btn ghost" href="#/market/seller/${enc(s.handle)}">شوف متجري</a><button type="button" class="btn ghost" id="mp-stl">${icon("share")}انسخ رابط المتجر</button>` : ""}</div></form>`);
    focusH();
    let acc = window.MPAcc.ok(s.accent) ? s.accent : "violet"; window.MPAcc.bindPicker(v, (x) => { acc = x; });
    v.querySelector("#mp-stl")?.addEventListener("click", () => copy(`${location.origin}/#/market/seller/${encodeURIComponent(s.handle)}`));
    v.querySelector("#mp-stf").addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button[type=submit]"); b.disabled = true;
      try { await api("PUT", `${PLUS}/store`, { tagline: v.querySelector("#mp-tg").value, about: v.querySelector("#mp-ab").value, accent: acc, replies: v.querySelector("#mp-rp").value.split("\n").map((x) => x.trim()).filter(Boolean) }); toast("حُفظ متجرك ✓"); say("حُفظ"); }
      catch (er) { v.querySelector("#mp-ste").textContent = errText(er); } b.disabled = false; });
  }

  /* ---------- #/market/assist ---------- */
  async function assistView() {
    const v = view; begin();
    v.innerHTML = page(`${icon("sparkle")} مساعد الشراء`, `<p class="muted">قل وش تبي وكم ميزانيتك، وأطلع لك أنسب الإعلانات من السوق.</p>
      <form id="mp-asf" class="mk-form" novalidate>${field("mp-asn", "وش تبي تشتري؟", `<textarea id="mp-asn" maxlength="300" rows="3" placeholder="مثلاً: سماعة لاسلكية للرياضة، تكون خفيفة"></textarea>`)}
      <div class="mk-2c">${field("mp-asb", "الميزانية (Pi)", `<input type="number" id="mp-asb" min="0" step="any" inputmode="decimal" dir="ltr">`)}${field("mp-asc", "المدينة (اختياري)", `<input type="text" id="mp-asc" maxlength="40" value="${h(window.MPMarket.filters?.city || "")}">`)}</div>
      <p class="mk-ferr" id="mp-ase" role="alert"></p><div class="mk-btns"><button class="btn" type="submit">${icon("search")}دوّر لي</button></div></form><div id="mp-aso" aria-live="polite"></div>`, ["#/market", "السوق"]);
    focusH();
    v.querySelector("#mp-asf").addEventListener("submit", async (e) => { e.preventDefault(); const out = v.querySelector("#mp-aso"), err = v.querySelector("#mp-ase"), need = v.querySelector("#mp-asn").value.trim();
      if (need.length < 3) { err.textContent = "اكتب وش تبي تشتري."; return; }
      err.textContent = ""; out.innerHTML = `<div class="skel"></div>`;
      try {
        const r = await api("POST", `${PLUS}/assist`, { need, budget: v.querySelector("#mp-asb").value, city: v.querySelector("#mp-asc").value });
        out.innerHTML = r.picks?.length ? `<h3 class="u-t-lg">${r.ai ? "أنسب الخيارات لك" : "إعلانات تطابق طلبك"}</h3><ul class="mk-grid f-grid">${r.picks.map((p) => card(p.listing).replace("</a></li>", `${p.why ? `<span class="mk-why">${h(p.why)}</span>` : ""}</a></li>`)).join("")}</ul>${r.ai ? "" : `<p class="u-t-xs muted">اربط مزوّد ذكاء من مركز الذكاء ويرتّبها لك المساعد مع السبب.</p>`}`
          : `<div class="empty mk-empty">${h(r.note || "ما لقيت شي مطابق.")}<br><br><button type="button" class="btn ghost" id="mp-ass">${icon("bell")}احفظ البحث ونبهك</button></div>`;
        out.querySelector("#mp-ass")?.addEventListener("click", () => saveSearch({ q: need, max: v.querySelector("#mp-asb").value, city: v.querySelector("#mp-asc").value }));
      } catch (er) { out.innerHTML = `<p role="alert">${h(errText(er))}</p>`; } });
  }

  /* ---------- order page ---------- */
  async function order(v, o, role, opt) {
    let x; try { x = await api("GET", `${PLUS}/orders/${enc(o.id)}`); } catch { return; }
    if (!opt.live()) return;
    const acts = v.querySelector("#mk-acts"); if (!acts) return;
    let html = "";
    const t = x.tracking;
    if (t || x.canTrack) html += `<section class="card mk-trk" aria-labelledby="mp-trh"><h3 id="mp-trh" class="u-m0 u-mb6 u-t-lg">${icon("mapPin")} تتبّع الشحنة</h3>
      ${t ? `<p class="u-m0">${t.carrierName ? h(t.carrierName) + " · " : ""}<bdi dir="ltr">${h(t.number)}</bdi> <button type="button" class="btn ghost sm" id="mp-trc">${icon("copy")}نسخ</button>${t.url ? ` <a class="btn sm" href="${h(t.url)}" target="_blank" rel="noopener noreferrer">تتبّع عند الشركة</a>` : ""}</p>` : `<p class="u-m0 muted">ما أُضيف رقم شحنة بعد.</p>`}
      ${x.canTrack ? `<form id="mp-trf" class="mk-trf u-mt8" novalidate>${field("mp-trk", "شركة الشحن", `<select id="mp-trk">${x.carriers.map((c) => `<option value="${c.id}"${t?.carrier === c.id ? " selected" : ""}>${h(c.name)}</option>`).join("")}</select>`)}${field("mp-trn", "رقم الشحنة", `<input type="text" id="mp-trn" maxlength="60" dir="ltr" value="${h(t?.number || "")}">`)}<button class="btn sm" type="submit">${t ? "حدّث" : "أضف"} رقم الشحنة</button></form>` : ""}</section>`;
    if (role === "seller") {
      const br = x.buyerRating || {};
      html += `<section class="card"><h3 class="u-m0 u-mb6 u-t-lg">المشتري</h3><p class="u-m0 u-t-sm">${br.count ? `${stars(br.avg, br.count)} ${h(Number(br.avg).toLocaleString("ar-EG"))} من ${cnt(br.count)} بائع` : "ما عنده تقييمات من بائعين بعد"} · ${cnt(br.completed)} طلب مكتمل</p>
        ${x.canRateBuyer ? `<form id="mp-rbf" class="u-mt8" novalidate><fieldset class="mk-rate"><legend>قيّم المشتري</legend>${[5, 4, 3, 2, 1].map((n) => `<label><input type="radio" name="rb" value="${n}"${n === 5 ? " checked" : ""}> ${cnt(n)}★</label>`).join("")}</fieldset>${field("mp-rbt", "ملاحظة (اختياري)", `<input type="text" id="mp-rbt" maxlength="300">`)}<button class="btn sm" type="submit">أرسل التقييم</button></form>`
        : x.myBuyerReview ? `<p class="u-m0 u-mt6 u-t-sm">تقييمك له: ${stars(x.myBuyerReview.rating)}${x.myBuyerReview.text ? ` · ${h(x.myBuyerReview.text)}` : ""}</p>` : ""}</section>`;
      if ((x.replies || []).length && x.conversationId) html += `<section class="card"><h3 class="u-m0 u-mb6 u-t-lg">${icon("comment")} ردود جاهزة</h3><div class="mk-chips">${x.replies.map((r, i) => `<button type="button" class="chip f" data-qr="${i}">${h(r.length > 40 ? r.slice(0, 40) + "…" : r)}</button>`).join("")}</div><p class="u-t-xs muted u-m0 u-mt6">تنسخ الرد، وبعدها الصقه في <a href="#/chat/${enc(x.conversationId)}">محادثة الطلب</a>. <a href="#/market/sell?tab=store">عدّل الردود</a></p></section>`;
    }
    if (!html) return;
    acts.insertAdjacentHTML("afterend", html);
    v.querySelector("#mp-trc")?.addEventListener("click", () => copy(t.number));
    v.querySelectorAll("[data-qr]").forEach((b) => b.addEventListener("click", () => copy(x.replies[Number(b.dataset.qr)])));
    v.querySelector("#mp-trf")?.addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button"); b.disabled = true;
      try { await api("POST", `${PLUS}/orders/${enc(o.id)}/tracking`, { carrier: v.querySelector("#mp-trk").value, number: v.querySelector("#mp-trn").value }); toast("حُفظ رقم الشحنة"); opt.reload(); } catch (er) { b.disabled = false; toast(errText(er)); } });
    v.querySelector("#mp-rbf")?.addEventListener("submit", async (e) => { e.preventDefault(); const b = e.currentTarget.querySelector("button"); b.disabled = true;
      try { await api("POST", `${PLUS}/orders/${enc(o.id)}/rate-buyer`, { rating: Number(v.querySelector("input[name=rb]:checked")?.value || 5), text: v.querySelector("#mp-rbt").value }); toast("شكراً، وصل تقييمك"); opt.reload(); } catch (er) { b.disabled = false; toast(errText(er)); } });
  }

  /* ---------- seller page: store header ---------- */
  async function seller(v, sel, mine, opt) {
    let r; try { r = (await api("GET", `${PLUS}/store/${enc(sel.handle)}`)).store; } catch { return; }
    if (!opt.live() || !r) return;
    const head = v.querySelector(".mk-seller")?.closest("section");
    if (!head) return;
    head.classList.add("mk-store"); window.MPAcc.apply(head, r.accent);
    head.querySelector(".mk-seller .grow")?.insertAdjacentHTML("beforeend", `${r.trusted ? `<span class="mk-trust-b lbl">${icon("shield")}بائع موثوق</span>` : ""}${r.tagline ? `<div class="mk-tagline">${h(r.tagline)}</div>` : ""}`);
    head.insertAdjacentHTML("beforeend", `${r.about ? `<p class="u-mt10 u-mb0" dir="auto">${h(r.about)}</p>` : ""}<div class="mk-btns u-mt10"><span class="u-t-sm muted">${cnt(r.followers)} متابع</span>
      ${mine ? `<a class="btn ghost sm" href="#/market/sell?tab=store">${icon("pen")}عدّل متجرك</a>` : meId() ? `<button type="button" class="btn sm" id="mp-sfw" aria-pressed="${r.following}">${r.following ? "تتابع المتجر" : "تابع المتجر"}</button>` : ""}
      <button type="button" class="btn ghost sm" id="mp-ssh">${icon("share")}انسخ رابط المتجر</button></div>`);
    v.querySelector("#mp-ssh").addEventListener("click", () => copy(r.link.startsWith("http") ? r.link : `${location.origin}/#/market/seller/${encodeURIComponent(sel.handle)}`));
    v.querySelector("#mp-sfw")?.addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { const x = await api("POST", `${PLUS}/follow/${enc(r.sellerId)}`); b.setAttribute("aria-pressed", String(x.following)); b.textContent = x.following ? "تتابع المتجر" : "تابع المتجر"; b.parentElement.querySelector(".muted").textContent = `${cnt(x.followers)} متابع`; } catch (er) { toast(errText(er)); } b.disabled = false; });
  }

  /* ---------- advisor: weekly report ---------- */
  async function weekly(slot) {
    if (!slot) return;
    let w; try { w = await api("GET", `${PLUS}/weekly`); } catch { return; }
    if (!slot.isConnected) return;
    const k = w.week || {}, diff = k.orders - k.prevOrders;
    slot.innerHTML = `<section class="card mk-weekly" aria-labelledby="mp-wh"><h3 id="mp-wh" class="u-m0 u-mb8 u-t-lg">${icon("chart")} تقرير الأسبوع</h3>
      <div class="mk-kpis"><div><b>${cnt(k.orders)}</b><small>طلبات (${diff >= 0 ? "+" : ""}${cnt(diff)})</small></div><div><b>${pi(k.revenue)}</b><small>مبيعات</small></div><div><b>${cnt(w.followers)}</b><small>متابع</small></div><div><b>${cnt(w.pendingOffers)}</b><small>عروض تنتظرك</small></div></div>
      ${w.top?.length ? `<p class="u-m0 u-mt8 u-t-sm"><b>الأكثر طلباً:</b> ${w.top.map((x) => `<a href="#/market/item/${enc(x.id)}">${h(x.title)}</a> (${cnt(x.orders)})`).join("، ")}</p>` : ""}
      ${w.lowStock?.length ? `<p class="u-m0 u-mt6 u-t-sm mk-low">${icon("alert")} قارب ينفد: ${w.lowStock.map((x) => `<a href="#/market/edit/${enc(x.id)}">${h(x.title)}</a> (${cnt(x.quantity)})`).join("، ")}</p>` : ""}
      <ul class="mk-wtips">${(w.tips || []).map((t) => `<li>${icon("bulb")} ${h(t)}</li>`).join("")}</ul>
      <div class="mk-btns">${w.pendingOffers ? `<a class="btn sm" href="#/market/sell?tab=orders&amp;sub=offers">ردّ على العروض</a>` : ""}${w.toShip ? `<a class="btn ghost sm" href="#/market/orders">اشحن الطلبات</a>` : ""}<a class="btn ghost sm" href="#/market/sell?tab=store">${icon("store")}متجري</a></div></section>`;
  }

  function route(a) { if (a === "offers") return offersView(); if (a === "saved") return savedView(); if (a === "store") return window.MPStore ? window.MPStore.editor() : storeView(); if (a === "assist") return assistView(); return Views.notFound(); }
  window.MPMarketPlus = { item, order, seller, weekly, saleSheet, saveSearch, route, chip, confirmSheet };
  if (/^#\/market\/(offers|saved|store|assist)/.test(location.hash) && typeof DB !== "undefined" && DB.onboarded) route(location.hash.split("/")[2].split("?")[0]);
})();
