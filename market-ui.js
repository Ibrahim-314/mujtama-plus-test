/* =====================================================================
 * مجتمع بلس — Phase 39 UI: community marketplace «السوق المجتمعي» (lazy "market" chunk, routes #/market…).
 * • #/market grid: search, category chips, filters (kind / condition / price range), sort, infinite scroll, 2/3/4 columns.
 * • #/market/item/:id product page: multi-image gallery (swipe, thumbnails, arrow keys, alt text, lightbox, lazy images),
 *   seller card (rating stars, sales), buy flow: POST /api/market/listings/:id/order {qty} → {order, intent} → the intent goes
 *   unchanged through MPPi.pay (purpose "market") → order page. Pi off / canBuy:false → disabled button + Arabic reason.
 * • #/market/new, #/market/edit/:id listing form (1–8 images via POST /api/media, reorder, Arabic validation errors).
 * • #/market/orders (buyer / seller / my listings tabs), #/market/orders/:id (stepper + timeline, escrow state, role actions
 *   ship / deliver / confirm / cancel, order chat, review, dispute with evidence + dispute messages).
 * • #/market/seller/:handle (rating summary, reviews, seller replies), #/admin/market/disputes (queue + resolve).
 * REST contract: docs/integration/p39-contract.md. Styles: market.css (lazy chunk). CSP: no inline handlers, no javascript: URLs.
 * ===================================================================== */
(function MarketUI() {
  if (window.MPMarket) return;
  const A = () => (typeof PiAdapter !== "undefined" ? PiAdapter : null);
  const online = () => typeof Remote !== "undefined" && !!Remote.on;
  const api = (m, p, b, raw) => Remote.api(m, p, b, raw);
  const h = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const enc = encodeURIComponent;
  const icon = (n) => `<svg class="ix" aria-hidden="true"><use href="#i-${n}"/></svg>`; // v2.195.1: the shell's icon() is not global in the built chunk
  const num = (n) => { const x = Number(n); return Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 7 }) : String(n ?? ""); };
  const pi = (n) => `<bdi dir="ltr" class="mk-n">${h(num(n))} π</bdi>`;
  const piTxt = (n) => `${num(n)} Pi`;
  const cnt = (n) => Number(n || 0).toLocaleString("ar-EG");
  // v2.203 M0: one date format on every market screen — «١٠ ديسمبر ٢٠٢٦، ٢:٥٧ م»; v2.212: in English «15 December 2026, 1:19 pm»
  // (picked when formatting: the chunk can load before the language setting does; titles and sentences then read English too)
  const DTF = {}, dtf = () => { const L = typeof DB !== "undefined" && DB.settings?.lang === "en" ? "en-GB" : "ar-EG"; return (DTF[L] ||= new Intl.DateTimeFormat(L, { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" })); };
  const day = (iso) => { if (!iso) return "—"; try { return dtf().format(new Date(iso)).replace(" في ", "، "); } catch { return String(iso); } };
  const list = (r, ...keys) => Array.isArray(r) ? r : (keys.map(k => r?.[k]).find(Array.isArray) || []);
  const safeUrl = (u) => (typeof u === "string" && /^(\/(?!\/)|https:\/\/|blob:)/.test(u) ? u : "");
  const meId = () => (typeof DB !== "undefined" ? DB.me : null);
  const meHandle = () => { try { return S.me()?.handle; } catch { return null; } };
  const say = (msg) => { let r = document.getElementById("mk-say"); if (!r) { r = document.createElement("div"); r.id = "mk-say"; r.className = "mk-sr"; r.setAttribute("aria-live", "polite"); document.body.appendChild(r); } r.textContent = ""; setTimeout(() => (r.textContent = msg), 40); };
  const live = (t) => view._mk === t && location.hash === t.h;
  const begin = () => (view._mk = { h: location.hash });
  const focusH = () => { const t = document.getElementById("mk-h"); if (t && (!document.activeElement || document.activeElement === document.body || !view.contains(document.activeElement))) t.focus({ preventScroll: true }); };
  const OFF = "مدفوعات Pi غير مفعّلة بعد";
  let maxPrice = 1000;
  const ERR = {
    sign_in: "سجّل الدخول أولاً للشراء.", own_listing: "هذا إعلانك، لا يمكنك شراؤه.", minor_restricted: "البيع والشراء في السوق غير متاحين لمن هم دون 18 عاماً.",
    not_configured: OFF + ". سيُتاح الشراء فور تفعيلها.", pi_disabled: OFF + ".", sold_out: "نفدت الكمية المتاحة.", pi_not_linked: "اربط حساب Pi أولاً من الإعدادات ← Pi Network.",
    listing_invalid: "بيانات الإعلان غير صالحة، راجع الحقول المطلوبة.", price_invalid: () => `السعر يجب أن يكون بين 0.01 و${num(maxPrice)} Pi.`, images_invalid: "أضف من صورة واحدة إلى 8 صور من رفعك أنت.",
    category_invalid: "اختر فئة من القائمة.", spam: "رُفض النص لأنه يبدو مزعجاً أو مخالفاً للإرشادات. عدّله ثم أعد المحاولة.", qty_invalid: "الكمية المطلوبة غير متاحة.",
    not_found: "غير موجود أو أُزيل.", forbidden: "لا تملك صلاحية هذا الإجراء.", invalid_state: "لا يمكن تنفيذ هذا الإجراء في حالة الطلب الحالية.", order_state: "لا يمكن تنفيذ هذا الإجراء في حالة الطلب الحالية.",
    review_exists: "قيّمت هذا الطلب من قبل.", dispute_exists: "يوجد نزاع مفتوح لهذا الطلب بالفعل.", dispute_invalid: "أكمل بيانات النزاع.", blocked: "لا يمكن إتمام العملية بسبب حظر بينكما.", amount_invalid: "المبلغ غير صالح.",
    unavailable: "هذا الإعلان غير متاح للشراء حالياً.", listing_rejected: "لم يُنشر الإعلان لأنه يحتاج مراجعة وفق إرشادات المجتمع. عدّل النص ثم أعد المحاولة.",
    insufficient_quantity: "الكمية المطلوبة أكبر من المتوفر.", review_invalid: "اختر تقييماً من 1 إلى 5، والنص حتى 1000 حرف.", evidence_invalid: "صور الأدلة غير صالحة، استخدم صوراً رفعتها أنت (حتى 8).",
    resolution_invalid: "اختر قراراً صالحاً للنزاع.", split_invalid: "مبلغ التقسيم يجب أن يكون أكبر من 0 وأقل من الإجمالي.", dispute_resolved: "حُسم هذا النزاع بالفعل.",
    bad_request: "الطلب غير صالح.", unauthorized: "سجّل الدخول أولاً."
  };
  const errText = (e) => { const m = ERR[e?.code]; return (e?.code && /[\u0600-\u06FF]/.test(e.message || "") && e.message !== "تعذر الاتصال بالخادم" ? e.message : typeof m === "function" ? m() : m) || (e?.status === 429 ? "محاولات كثيرة، انتظر قليلاً ثم أعد المحاولة." : e?.status === 501 ? OFF + "." : e?.message || "تعذّرت العملية."); };

  const CATS = [["electronics", "إلكترونيات", ""], ["fashion", "أزياء", ""], ["home", "المنزل", ""], ["books", "كتب", ""], ["digital", "منتجات رقمية", ""], ["services", "خدمات", ""], ["education", "تعليم", ""], ["crafts", "حِرف يدوية", ""], ["other", "أخرى", ""]];
  const CAT = Object.fromEntries(CATS.map(([k, l]) => [k, l]));
  const COND = { new: "جديد", used: "مستعمل", na: "لا ينطبق" };
  const DELIV = { pickup: "استلام شخصي", shipping: "شحن", digital: "تسليم رقمي", onsite: "في الموقع" };
  const SORT = { new: "الأحدث", best: "الأكثر مبيعاً", price_asc: "السعر: الأقل أولاً", price_desc: "السعر: الأعلى أولاً", rating: "الأعلى تقييماً" };
  const OST = { pending_payment: ["بانتظار الدفع", "wait"], paid_held: ["مدفوع · محجوز في الضمان", "info"], shipped: ["تم الشحن", "info"], delivered: ["تم التسليم", "info"], completed: ["مكتمل", "ok"], cancelled: ["ملغى", "mute"], refunded: ["مُسترد للمشتري", "mute"], disputed: ["نزاع مفتوح", "bad"] };
  const EST = { held: "المبلغ محجوز لدى المنصة (ضمان) حتى يؤكد المشتري الاستلام.", released: "حُرّر المبلغ للبائع.", refunded: "أُعيد المبلغ للمشتري.", split: "قُسّم المبلغ بين المشتري والبائع بقرار الإدارة." };
  const LST = { draft: ["مسودة", "mute"], active: ["نشط", "ok"], paused: ["متوقف مؤقتاً", "wait"], sold_out: ["نفدت الكمية", "mute"], removed: ["محذوف", "bad"] };
  const REASON = { not_received: "لم يصلني الطلب", not_as_described: "مختلف عن الوصف", damaged: "وصل تالفاً", other: "سبب آخر" };
  const RES = { refund_buyer: "إعادة المبلغ للمشتري", release_seller: "تحرير المبلغ للبائع", split: "تقسيم المبلغ" };
  const chip = (map, s) => { const [t, c] = map[s] || [s || "—", "mute"]; return `<span class="mk-chip sbadge ${({ wait: "warn", mute: "" })[c] ?? c}">${h(t)}</span>`; };
  const stars = (avg, count) => { const a = Math.max(0, Math.min(5, Number(avg) || 0)); return `<span class="mk-stars" role="img" aria-label="${count != null && !count ? "لا تقييمات بعد" : `التقييم ${h(a.toLocaleString("ar-EG", { maximumFractionDigits: 1 }))} من 5${count != null ? ` (${cnt(count)} تقييم)` : ""}`}"><span class="mk-s0" aria-hidden="true">★★★★★</span><span class="mk-s1" aria-hidden="true" style="width:${(a / 5) * 100}%">★★★★★</span></span>`; };
  const imgOf = (x) => { const i = x?.image || x?.cover || (Array.isArray(x?.images) ? x.images[0] : null); return typeof i === "string" ? { url: i } : i || null; };
  const avatar = (u) => { const src = safeUrl(u?.avatar); return src ? `<img class="mk-av" src="${h(src)}" alt="" width="44" height="44" loading="lazy">` : `<span class="mk-av" aria-hidden="true">${h((u?.name || u?.handle || "؟").trim().charAt(0))}</span>`; };
  const back = (href, label) => `<a href="${href}" class="muted">→ ${h(label)}</a>`;
  const errBox = (e) => `<div class="card mk-errbox" role="alert">${h(errText(e))} <button type="button" class="btn ghost" data-ui="route">إعادة المحاولة</button></div>`;

  /* ---------- v2.199 «السوق v3»: one product card (.pc), sub-nav, digital covers, extra icons ---------- */
  (function sprite() { const s = document.querySelector("svg[aria-hidden] symbol")?.parentNode; if (!s) return; const P = { bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>', key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>', shirt: '<path d="M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.1a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.3-2.2z"/>', headph: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>', sofa: '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H6v-2a2 2 0 0 0-4 0z"/><path d="M4 18v2M20 18v2"/>', percent: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>', chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>', sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>', grid: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>', truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>', box: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.3 7l7.7 4.73a2 2 0 0 0 2 0L20.7 7"/>', sortv: '<path d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>', arrowR: '<path d="M5 12h14M12 5l7 7-7 7"/>' }; s.insertAdjacentHTML("beforeend", Object.entries(P).filter(([k]) => !document.getElementById("i-" + k)).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join("")); })();
  const arN = (n) => Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 7 });
  const piA = (n, cls = "pc-p") => `<b class="${cls}">${h(arN(n))}<i>π</i></b>`;
  const offPct = (now, was) => Math.max(1, Math.round((1 - Number(now) / Number(was)) * 100));
  const hsh = (s) => [...String(s || "")].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const cover = (c, k) => `<div class="mk-cv cv${hsh(c.id) % 4}" aria-hidden="true">${k ? `<span class="cv-k">${h(k)}</span>` : ""}<span class="cv-t">${h(c.title)}</span></div>`;
  /* v2.199: a seller page rendered inside the dashboard tab (#sd-panel) instead of the whole view */
  const hostOf = () => { const p = document.getElementById("sd-host"); return p && /^#\/market\/sell/.test(location.hash) ? p : view; };
  let SAVED = null; // ids saved by the viewer (loaded by the home view; the card shows ♥ filled)
  /* v2.200: the saved count rides the «المحفوظات» tab (filled once per session, bumped on every ♥) */
  let savedLoad = null;
  const savedN = () => { const n = SAVED?.size || 0; document.querySelectorAll("[data-mk-svn]").forEach((x) => { x.textContent = n ? cnt(n) : ""; x.hidden = !n; }); };
  const loadSaved = () => { if (SAVED || savedLoad || !meId() || !online()) return savedLoad; savedLoad = api("GET", "/api/market/plus/saves").then((r) => { SAVED = new Set(list(r, "items").map((x) => x.id)); savedN(); document.querySelectorAll("[data-mk-save]").forEach((b) => { const on = SAVED.has(b.dataset.mkSave); b.setAttribute("aria-pressed", String(on)); b.innerHTML = icon(on ? "heartF" : "heart"); }); }).catch(() => { savedLoad = null; }); return savedLoad; };
  const subnav = (k) => { queueMicrotask(() => (SAVED ? savedN() : loadSaved())); return `<nav class="mk3-sub" aria-label="أقسام السوق">${[["market", "#/market", "store", "السوق"], ["saved", "#/market/saved", "heart", "المحفوظات"], ["orders", "#/market/orders", "receipt", "طلباتي"], ["sell", "#/market/sell", "tag", "بع معنا"]].map(([id, href, ic, l]) => `<a href="${href}"${id === k ? ' aria-current="page"' : ""}>${icon(ic)}<span>${l}</span>${id === "saved" ? `<span class="mk3-sn" data-mk-svn hidden aria-label="عدد المحفوظات"></span>` : ""}</a>`).join("")}</nav>`; };
  const saveBtn = (c) => { const on = !!SAVED?.has(c.id); return c.mine ? "" : `<button type="button" class="pc-save" data-mk-save="${h(c.id)}" aria-pressed="${on}" aria-label="${on ? "أزل من المحفوظات" : "احفظ"}: ${h(c.title)}">${icon(on ? "heartF" : "heart")}</button>`; };
  /* save / unsave from any card (one delegated listener for the whole app) */
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.("[data-mk-save]"); if (!b) return; e.preventDefault(); e.stopPropagation();
    if (!meId()) return toast("سجّل الدخول لحفظ المنتجات");
    b.disabled = true;
    try { const r = await api("POST", `/api/market/plus/saves/${enc(b.dataset.mkSave)}`); SAVED ||= new Set(); SAVED[r.saved ? "add" : "delete"](b.dataset.mkSave); b.setAttribute("aria-pressed", String(!!r.saved)); b.innerHTML = icon(r.saved ? "heartF" : "heart"); savedN(); toast(r.saved ? `حُفظ في المحفوظات (${cnt(SAVED.size)})، ننبهك إذا نزل سعره` : "أُزيل من المحفوظات"); } catch (er) { toast(errText(er)); }
    b.disabled = false;
  });

  /* styles: market.css (lazy CSS chunk "market", v2.196) */

  /* ---------- Pi availability ---------- */
  async function piCfg() { const c = online() ? await A()?.config?.().catch?.(() => null) : null; if (Number(c?.marketMaxPrice) > 0) maxPrice = Number(c.marketMaxPrice); return c || { enabled: false }; }
  let mkc = null;
  async function mkCfg() { if (!mkc && online()) mkc = api("GET", "/api/market/config").catch(() => { mkc = null; return null; }); const c = mkc ? await mkc : null; if (Number(c?.maxPrice) > 0) maxPrice = Number(c.maxPrice); return c; }
  async function piOn() { return !!(await piCfg()).enabled; }

  const card = (c) => {
    const im = imgOf(c), src = safeUrl(im?.thumb || im?.url), sel = c.seller || {}, r = sel.rating || {}, dig = c.kind === "digital";
    /* v2.204 «M1»: ONE badge, only for what the price row cannot say: sold out › last piece › used. The discount is said once, beside the price. */
    const badge = c.status === "sold_out" || c.soldOut ? `<span class="pc-badge out">نفدت</span>` : !dig && c.kind !== "service" && Number(c.quantity) === 1 ? `<span class="pc-badge last">آخر قطعة</span>` : c.condition === "used" ? `<span class="pc-badge used">مستعمل</span>` : "";
    const hint = dig ? `<span class="pc-hint ok">${icon("bolt")}يصلك فوراً</span>` : c.kind === "service" ? `<span class="pc-hint">${icon("mapPin")}خدمة${c.location ? ` في ${h(c.location)}` : ""}</span>` : c.delivery === "shipping" ? `<span class="pc-hint">${icon("truck")}شحن${c.location ? ` من ${h(c.location)}` : ""}</span>` : `<span class="pc-hint">${icon("mapPin")}${c.location ? `استلام من ${h(c.location)}` : "استلام شخصي"}</span>`;
    const meta = r.count ? `<span class="pc-r" aria-label="تقييم المتجر ${h(arN(Math.round(r.avg * 10) / 10))} من ٥ (${cnt(r.count)})">${icon("star")}<b>${h(arN(Math.round(r.avg * 10) / 10))}</b><span>(${cnt(r.count)})</span></span>` : hint;
    return `<li class="mk-item pc" data-mk-id="${h(c.id)}"><a class="pc-a" href="#/market/item/${enc(c.id)}">
      <div class="pc-media">${src ? `<img src="${h(src)}" alt="${h(im.alt || c.title)}" loading="lazy" decoding="async"${im.w && im.h ? ` width="${Number(im.w) | 0}" height="${Number(im.h) | 0}"` : ""}>` : cover(c)}${badge}</div>
      <div class="pc-body"><b class="pc-t mk-t">${h(c.title)}</b>
      <span class="price mk-pr">${piA(c.price)}${c.wasPrice ? `<s aria-label="بدل ${h(piTxt(c.wasPrice))}">${h(arN(c.wasPrice))}π</s><span class="pc-off">وفّر ${h(arN(offPct(c.price, c.wasPrice)))}٪</span>` : ""}</span>${meta}</div></a>${saveBtn(c)}</li>`;
  };
  /* v2.200: skeleton cards shaped like .pc (no layout jump when the grid fills) */
  const skel = (n) => Array.from({ length: n }, () => `<li class="pc pc-sk" aria-hidden="true"><div class="pc-media"></div><span class="sk-l"></span><span class="sk-l s"></span><span class="sk-l p"></span></li>`).join("");
  /* ---------- #/market home (v2.199): search, الكل/ملموس/رقمي, icon categories, escrow banner, deals + countdown, stores, new, best ---------- */
  const G = { q: "", category: "", kind: "", seg: "", condition: "", min: "", max: "", sort: "new", city: (() => { try { return localStorage.getItem("mp.mk.city") || ""; } catch { return ""; } })() };
  const SEGS = [["", "الكل", ""], ["physical", "ملموس", "box"], ["digital", "رقمي", "bolt"]];
  const CIC = { electronics: "headph", fashion: "shirt", home: "sofa", books: "book", digital: "bolt", services: "wrench", education: "cap", crafts: "palette", other: "grid" };
  const query = (cursor, extra) => { const p = new URLSearchParams(); for (const k of ["q", "category", "kind", "condition", "min", "max", "city"]) if (String(G[k]).trim()) p.set(k, String(G[k]).trim()); if (G.sort && G.sort !== "new") p.set("sort", G.sort); if (cursor) p.set("cursor", cursor); for (const [k, x] of Object.entries(extra || {})) p.set(k, x); const s = p.toString(); return "/api/market/listings" + (s ? "?" + s : ""); };
  const two = (n) => String(n).padStart(2, "0").replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  function storeCard(s) {
    const sel = s.seller, r = sel.rating || {}, th = s.items.slice(0, 3).map((c) => { const im = imgOf(c), src = safeUrl(im?.thumb || im?.url); return src ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">` : cover(c); }).join("");
    return `<li class="mk3-store"><a class="mk3-scv" href="#/market/seller/${enc(sel.handle)}" aria-label="متجر ${h(sel.name || sel.handle)}">${th}</a><div class="b">${avatar(sel)}<a class="nm" href="#/market/seller/${enc(sel.handle)}">${h(sel.name || sel.handle)}${sel.trusted ? icon("shield") : ""}</a>
      <span class="mt">${r.count ? `${h(arN(Math.round(r.avg * 10) / 10))} ★ · ` : ""}${cnt(s.items.length)} منتج</span>${meId() && sel.id !== meId() ? `<button type="button" class="btn sm mk3-fw" data-mk-fw="${h(sel.id)}">تابع</button>` : ""}</div></li>`;
  }
  async function gridView() {
    const v = view, token = begin();
    const qs = new URLSearchParams(location.hash.split("?")[1] || "");
    if (qs.has("seg")) G.seg = ["physical", "digital"].includes(qs.get("seg")) ? qs.get("seg") : "";
    if (qs.has("cat")) G.category = qs.get("cat"); if (qs.has("q")) G.q = qs.get("q");
    G.kind = G.seg === "digital" ? "digital" : G.seg === "physical" ? "product" : "";
    /* v2.204 «M1»: one header row (title · orders · saved · cart), no tab strip; «بع معنا» is the sell card at the end of the page */
    const top = `<header class="mk3-top mk1-top nf-head"><h2 id="mk-h" tabindex="-1">السوق</h2><nav class="mk1-ic" aria-label="اختصارات السوق"><a class="mk1-hb" href="#/market/orders" aria-label="طلباتي">${icon("receipt")}</a><a class="mk1-hb" href="#/market/saved" aria-label="المحفوظات">${icon("heart")}<span class="mk5-cn" data-mk-svn hidden></span></a></nav></header>`;
    if (!online()) { v.innerHTML = `<div class="wrap mk-page mk3">${top}<div class="empty mk-empty">السوق يحتاج الاتصال بالخادم.</div></div>`; return focusH(); }
    const COND = [["", "الكل"], ["new", "جديد"], ["used", "مستعمل"]];
    v.innerHTML = `<div class="wrap mk-page mk3 m0 m1">${top}
      <div class="mk1-sw"><button type="button" class="mk1-bk" id="mk-bk" aria-label="رجوع للسوق">${icon("arrowR")}</button><form class="mk3-search" role="search" id="mk-sf">${icon("search")}<label class="mk-sr" for="mk-q">ابحث في السوق</label><input type="search" id="mk-q" placeholder="ابحث عن منتج أو متجر" value="${h(G.q)}" autocomplete="off" enterkeyhint="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="mk-sug"><button type="button" class="mk3-sb" id="mk-fb" aria-label="التصفية" aria-haspopup="dialog" aria-expanded="false" aria-controls="mk-fd">${icon("sliders")}</button></form></div>
      <ul class="mk3-cats" aria-label="الفئات"><li><button type="button" class="mk3-cat c-all" data-mk-cat="" aria-pressed="${!G.category}"><span class="cb" aria-hidden="true">${icon("grid")}</span>الكل</button></li>${CATS.map(([k, l]) => `<li><button type="button" class="mk3-cat c-${k}" data-mk-cat="${k}" aria-pressed="${G.category === k}"><span class="cb" aria-hidden="true">${icon(CIC[k] || "grid")}</span>${h({ digital: "رقمي", crafts: "حِرف" }[k] || l)}</button></li>`).join("")}</ul>
      <div id="mk-home"></div>
      <section class="mk3-sec" aria-labelledby="mk-rh"><div class="mk3-sh"><h3 id="mk-rh">كل المنتجات</h3><span class="mk-cntv" id="mk-cnt" role="status"></span></div><div class="mk4-bar" id="mk-chips"></div><ul class="mk3-grid" id="mk-grid" aria-busy="true" aria-label="المنتجات"></ul><div class="mk-more" id="mk-more"></div></section>
      <div id="mk-foot"></div></div>
      <div class="m0 m1 mk1-fw"><div class="mk1-fs" id="mk-fd" hidden><div class="mk1-dim" data-mk-fx></div><div class="mk1-sheet" role="dialog" aria-modal="true" aria-labelledby="mk-fdh"><span class="hdl" aria-hidden="true"></span>
        <div class="st"><h3 id="mk-fdh">التصفية</h3><button type="button" class="mk1-tb" id="mk-fclr">مسح الكل</button><button type="button" class="mk1-x" data-mk-fx aria-label="إغلاق">${icon("x")}</button></div>
        <div class="bd">
          <div class="fg" role="group" aria-labelledby="mk-fg1"><h4 id="mk-fg1">النوع</h4><div class="mk1-seg" role="radiogroup" aria-labelledby="mk-fg1">${SEGS.map(([k, l, ic]) => `<button type="button" role="radio" aria-checked="${G.seg === k}" data-mk-seg="${k}">${ic ? icon(ic) : ""}${l}</button>`).join("")}</div></div>
          <div class="fg" role="group" aria-labelledby="mk-fg2"><h4 id="mk-fg2">الحالة</h4><div class="mk1-chips" role="radiogroup" aria-labelledby="mk-fg2">${COND.map(([k, l]) => `<button type="button" role="radio" class="chip" aria-checked="${G.condition === k}" data-mk-cnd="${k}">${l}</button>`).join("")}</div>
            <select id="mk-cond" hidden aria-hidden="true" tabindex="-1">${COND.map(([k, l]) => `<option value="${k}"${G.condition === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
          <input type="hidden" id="mk-sort" value="${h(G.sort)}">
          <div class="fg" role="group" aria-labelledby="mk-fg3"><h4 id="mk-fg3">السعر</h4><div class="mk1-rng"><label class="mk1-inp"><span class="mk-sr">أقل سعر بـ Pi</span><input type="number" id="mk-min" min="0" step="any" inputmode="decimal" dir="ltr" placeholder="من" value="${h(G.min)}"><i aria-hidden="true">π</i></label><span class="to" aria-hidden="true">–</span><label class="mk1-inp"><span class="mk-sr">أعلى سعر بـ Pi</span><input type="number" id="mk-max" min="0" step="any" inputmode="decimal" dir="ltr" placeholder="إلى" value="${h(G.max)}"><i aria-hidden="true">π</i></label></div><p class="mk-ferr" id="mk-ferr" role="alert"></p></div>
          <div class="fg" role="group" aria-labelledby="mk-fg4"><h4 id="mk-fg4">المدينة</h4><label class="mk1-inp">${icon("mapPin")}<span class="mk-sr">المدينة</span><input type="text" id="mk-city" maxlength="40" placeholder="كل المدن" value="${h(G.city)}" autocomplete="address-level2"></label></div>
          <a class="mk1-help" href="#/market/assist">${icon("sparkle")}<span><b>محتار؟</b> اسأل مساعد الشراء</span>${icon("chevL")}</a>
        </div>
        <div class="ft"><button type="button" class="mkk-btn" id="mk-fgo" data-mk-fx>اعرض النتائج</button><button type="button" class="mk1-tb mk-savesearch" id="mk-ss">${icon("bell")}احفظ البحث ونبّهني</button></div></div></div></div>`;
    focusH();
    const $ = (q) => v.querySelector(q), grid = $("#mk-grid"), more = $("#mk-more");
    const browsing = () => !!(G.q.trim() || G.category || G.seg || G.condition || G.min || G.max || G.city || G.sort !== "new");
    let next = null, busy = false, seq = 0, io = null, total = 0, want = false, hseq = 0, tick = 0;
    /* the home sections (hidden while searching / filtering) */
    const home = async () => {
      const my = ++hseq, box = $("#mk-home"), foot = $("#mk-foot"); clearInterval(tick);
      $("#mk-rh").textContent = browsing() ? "النتائج" : "كل المنتجات";
      v.querySelector(".mk3")?.classList.toggle("is-browse", browsing()); chips();
      if (browsing()) { box.innerHTML = ""; foot.innerHTML = ""; return; }
      foot.innerHTML = `<ul class="mk3-trust" aria-label="مزايا السوق"><li>${icon("shield")}<span>دفع آمن بالضمان</span></li><li>${icon("bolt")}<span>الرقمي يصلك فوراً</span></li><li>${icon("scale")}<span>نزاع عادل وسريع</span></li></ul>
        <div class="mk3-sell"><span class="ic" aria-hidden="true">${icon("store")}</span><div><h3>عندك شي تبيعه؟</h3><p>افتح متجرك في دقائق</p></div><a class="btn sm" href="#/market/sell">ابدأ البيع</a></div>`;
      box.innerHTML = `<section class="mk3-hero" aria-label="دفع آمن بالضمان"><div class="in"><span class="k">${icon("shield")}دفع آمن بالضمان</span><h3>تسوّق من متاجر المجتمع وأنت مطمّن</h3><p>مبلغك محفوظ لدى المنصة حتى تستلم طلبك</p><button type="button" class="btn sm" id="mk-go">تسوّق الآن</button></div></section><div id="mk-rv"></div><div id="mk-hx"><div class="skel"></div></div>`;
      window.MPMarketV4?.recentRail($("#mk-rv"), () => live(token));
      $("#mk-go")?.addEventListener("click", () => $("#mk-rh")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      let all;
      try { all = await api("GET", query(null, { limit: 48 })); } catch { if (my === hseq && $("#mk-hx")) $("#mk-hx").innerHTML = ""; return; }
      if (my !== hseq || !live(token)) return;
      const items = list(all, "items", "listings"), deals = items.filter((c) => c.wasPrice);
      const bySel = new Map(); for (const c of items) if (c.seller?.handle) { const x = bySel.get(c.seller.handle) || { seller: c.seller, items: [] }; x.items.push(c); bySel.set(c.seller.handle, x); }
      const stores = [...bySel.values()].filter((s) => s.items.length >= 2).sort((a, b) => (b.seller.trusted ? 1 : 0) - (a.seller.trusted ? 1 : 0) || (b.seller.rating?.avg || 0) - (a.seller.rating?.avg || 0) || b.items.length - a.items.length).slice(0, 6);
      const eod = new Date().setHours(23, 59, 59, 999), end = Math.min(eod, deals.map((c) => Date.parse(c.saleEndsAt)).filter((t) => t > Date.now()).sort((a, b) => a - b)[0] || eod);
      $("#mk-hx").innerHTML = `${deals.length ? `<section class="mk3-deals" aria-labelledby="mk-dh"><div class="mk3-sh"><h3 id="mk-dh">عروض اليوم</h3><span class="mk1-tmr">${icon("clock")}<span class="mk3-tl">ينتهي خلال</span><span class="mk3-timer" id="mk-tm" role="timer" dir="ltr" aria-label="الوقت المتبقي"></span></span></div><ul class="mk3-rail">${deals.slice(0, 10).map(card).join("")}</ul></section>` : ""}
        ${stores.length ? `<section class="mk3-sec" aria-labelledby="mk-sth"><div class="mk3-sh"><h3 id="mk-sth">متاجر مميزة</h3></div><ul class="mk3-rail mk3-stores">${stores.map(storeCard).join("")}</ul></section>` : ""}
        `;
      const tm = $("#mk-tm"); const upd = () => { if (!live(token) || !tm?.isConnected) return clearInterval(tick); const s = Math.max(0, Math.floor((end - Date.now()) / 1000)); tm.innerHTML = `<span>${two(Math.floor(s / 3600))}</span><em>:</em><span>${two(Math.floor(s / 60) % 60)}</span><em>:</em><span>${two(s % 60)}</span>`; };
      if (tm) { upd(); tick = setInterval(upd, 1000); }
      v.querySelectorAll("[data-mk-fw]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { const x = await api("POST", `/api/market/plus/follow/${enc(b.dataset.mkFw)}`); b.textContent = x.following ? "تتابعه" : "تابع"; b.setAttribute("aria-pressed", String(!!x.following)); toast(x.following ? "تابعت المتجر، يوصلك كل جديد" : "ألغيت المتابعة"); } catch (er) { toast(errText(er)); } b.disabled = false; }));
      window.MPMarketV5?.home(v, { live: () => live(token) && my === hseq }); // v2.201: banners, today's deals, for you, new, stores from my communities, best this week
    };
    const load = async (reset) => {
      if (busy && !reset) { want = true; return; } const my = ++seq; busy = true; want = false;
      if (reset) { next = null; total = 0; grid.innerHTML = skel(4); grid.setAttribute("aria-busy", "true"); }
      more.innerHTML = reset ? "" : `<div class="skel sm" role="status" aria-label="جارٍ التحميل…"></div>`;
      let r; try { r = await api("GET", query(reset ? null : next)); } catch (e) { if (my === seq && live(token)) { busy = false; grid.removeAttribute("aria-busy"); if (reset) grid.innerHTML = ""; more.innerHTML = errBox(e); } return; }
      if (my !== seq || !live(token)) return;
      busy = false; grid.removeAttribute("aria-busy");
      let items = list(r, "items", "listings"); if (G.condition) items = items.filter(x => !x.condition || x.condition === G.condition);
      next = r?.next || null; total += items.length;
      if (reset) grid.innerHTML = ""; grid.insertAdjacentHTML("beforeend", items.map(card).join(""));
      if (!total && !next) { grid.innerHTML = ""; more.innerHTML = browsing() ? `<div class="empty mk-empty mk4-none" id="mk-none" role="status"><span class="empty-t">ما لقينا شي${G.q.trim() ? ` لـ«${h(G.q.trim())}»` : " بهذي التصفية"}</span><span class="empty-x">جرّب كلمة أعم، أو امسح التصفية، أو احفظ البحث ونبّهك أول ما ينزل منتج مطابق.</span><div class="mk-btns"><button type="button" class="btn" id="mk-clr2">امسح البحث والتصفية</button><button type="button" class="btn ghost" id="mk-ss2">${icon("bell")}نبّهني</button></div><ul class="mk4-pop" aria-label="فئات شائعة">${CATS.slice(0, 6).map(([k, l]) => `<li><button type="button" class="chip f" data-mk-pop="${k}">${h(l)}</button></li>`).join("")}</ul></div>`
        : `<div class="empty mk-empty mk4-none" id="mk-none" role="status"><span class="empty-t">السوق ينتظر أول منتج</span><span class="empty-x">كن أول من يعرض منتجاً ملموساً أو ملفاً رقمياً لمجتمعك.</span><a class="btn" href="#/market/new">ابدأ البيع</a></div>`;
        more.querySelector("#mk-clr2")?.addEventListener("click", () => clearAll());
        more.querySelector("#mk-ss2")?.addEventListener("click", () => window.MPMarketPlus?.saveSearch({ ...G }));
        more.querySelectorAll("[data-mk-pop]").forEach((b) => b.addEventListener("click", () => { Object.assign(G, { q: "", condition: "", min: "", max: "", city: "", sort: "new", category: b.dataset.mkPop }); syncUi(); all(); })); }
      else more.innerHTML = next ? `<button type="button" class="btn ghost" id="mk-mb">عرض المزيد</button>` : total ? `<span class="muted">وصلت إلى نهاية النتائج</span>` : "";
      $("#mk-cnt").textContent = reset ? (total ? `${nProd(total)}${next ? " وأكثر" : ""}${G.q.trim() ? ` لـ«${G.q.trim()}»` : G.category ? ` في ${CAT[G.category] || ""}` : ""}` : "لا نتائج") : `حُمّل ${nProd(items.length)} إضافية`;
      paintGo();
      $("#mk-mb")?.addEventListener("click", () => load(false));
      if (next && (want || items.length === 0 || more.getBoundingClientRect().top < innerHeight + 600)) setTimeout(() => { if (live(token) && next && !busy) load(false); }, 50);
    };
    const all = () => { home(); load(true); };
    /* v2.200: visible sort chips + removable active-filter chips (the panel keeps the full set) */
    const SORTQ = [["new", "الأحدث"], ["best", "الأكثر مبيعاً"], ["price_asc", "الأرخص"], ["price_desc", "الأغلى"], ["rating", "الأعلى تقييماً"]];
    const syncUi = () => { $("#mk-q").value = G.q; $("#mk-cond").value = G.condition; $("#mk-sort").value = G.sort; $("#mk-min").value = G.min; $("#mk-max").value = G.max; $("#mk-city").value = G.city; v.querySelectorAll("[data-mk-cat]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.mkCat === G.category))); v.querySelectorAll("[data-mk-cnd]").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.mkCnd === G.condition))); v.querySelectorAll("[data-mk-seg]").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.mkSeg === G.seg))); };
    const setSeg = (k) => { G.seg = k; G.kind = k === "digital" ? "digital" : k === "physical" ? "product" : ""; history.replaceState(null, "", "#/market" + (k ? "?seg=" + k : "")); view._mk.h = location.hash; };
    const clearAll = () => { Object.assign(G, { q: "", category: "", condition: "", min: "", max: "", city: "", sort: "new" }); if (G.seg) setSeg(""); try { localStorage.setItem("mp.mk.city", ""); } catch { /* private mode */ } syncUi(); all(); };
    /* v2.204 «M1»: «٤ منتجات في المنزل» (Arabic number agreement), the filter count, and the sheet's «اعرض …» */
    const nProd = (n) => n === 1 ? "منتج واحد" : n === 2 ? "منتجان" : n <= 10 ? `${cnt(n)} منتجات` : `${cnt(n)} منتجاً`;
    const nFilt = () => [G.seg, G.condition, G.min || G.max, G.city].filter(Boolean).length;
    function chips() {
      const box = $("#mk-chips"); if (!box) return;
      const act = [G.category && ["category", CAT[G.category] || G.category], G.seg && ["seg", G.seg === "digital" ? "رقمي" : "ملموس"], G.condition && ["condition", G.condition === "new" ? "جديد" : "مستعمل"], (G.min || G.max) && ["price", `${G.min ? `من ${arN(G.min)}` : ""}${G.min && G.max ? " " : ""}${G.max ? `إلى ${arN(G.max)}` : ""} π`], G.city && ["city", G.city]].filter(Boolean);
      const nf = nFilt(), rm = act.length ? `${act.map(([k, l]) => `<button type="button" class="chip on" data-mk-rm="${k}" aria-label="أزل ${h(l)}">${h(l)}${icon("x")}</button>`).join("")}${act.length > 1 ? `<button type="button" class="chip" data-mk-rm="all">مسح الكل</button>` : ""}` : "";
      box.innerHTML = browsing()
        ? `<div class="mk1-tools"><button type="button" class="chip mk1-fc${nf ? " on" : ""}" id="mk-fc" aria-haspopup="dialog" aria-controls="mk-fd">${icon("sliders")}التصفية${nf ? `<span class="n" aria-label="${cnt(nf)} مفعّلة">${cnt(nf)}</span>` : ""}</button><label class="chip mk1-so">${icon("sortv")}<span>${h(SORTQ.find(([k]) => k === G.sort)?.[1] || "الأحدث")}</span><select id="mk-sq" aria-label="الترتيب">${SORTQ.map(([k, l]) => `<option value="${k}"${G.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>${rm}</div>`
        : `<div class="mk4-sort" role="radiogroup" aria-label="الترتيب">${SORTQ.map(([k, l]) => `<button type="button" role="radio" class="chip f" aria-checked="${G.sort === k}" data-mk-sq="${k}">${l}</button>`).join("")}</div>`;
      box.querySelectorAll("[data-mk-sq]").forEach((b) => b.addEventListener("click", () => { G.sort = b.dataset.mkSq; syncUi(); all(); }));
      box.querySelector("#mk-sq")?.addEventListener("change", (e) => { G.sort = e.target.value; syncUi(); all(); });
      box.querySelector("#mk-fc")?.addEventListener("click", (e) => openF(e.currentTarget));
      box.querySelectorAll("[data-mk-rm]").forEach((b) => b.addEventListener("click", () => { const k = b.dataset.mkRm; if (k === "all") return clearAll(); if (k === "price") Object.assign(G, { min: "", max: "" }); else if (k === "seg") setSeg(""); else G[k] = ""; if (k === "city") try { localStorage.setItem("mp.mk.city", ""); } catch { /* private mode */ } syncUi(); all(); }));
    }
    /* the filter bottom sheet: focus moves in and back, Esc / dim / ✕ / «اعرض» close it, filters apply live */
    let fOpener = null;
    const fd = $("#mk-fd"), fKey = (e) => { if (e.key === "Escape") { e.preventDefault(); closeF(); } else if (e.key === "Tab") { const f = [...fd.querySelectorAll("button:not([hidden]),a[href],input:not([type=hidden])")].filter((x) => x.offsetParent), a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } };
    function openF(from) { fOpener = from || $("#mk-fb"); fd.hidden = false; document.documentElement.classList.add("mk1-lock"); $("#mk-fb").setAttribute("aria-expanded", "true"); fd.addEventListener("keydown", fKey); paintGo(); requestAnimationFrame(() => fd.querySelector("[data-mk-seg][aria-checked=true]")?.focus()); }
    function closeF() { if (fd.hidden) return; fd.hidden = true; document.documentElement.classList.remove("mk1-lock"); $("#mk-fb").setAttribute("aria-expanded", "false"); fd.removeEventListener("keydown", fKey); (fOpener?.isConnected ? fOpener : $("#mk-fc") || $("#mk-fb"))?.focus(); } // the chip row is redrawn by every live filter change
    const paintGo = () => { const go = $("#mk-fgo"); if (go) go.textContent = busy ? "اعرض النتائج" : total ? `اعرض ${nProd(total)}${next ? " وأكثر" : ""}` : "لا نتائج، غيّر التصفية"; };
    fd.querySelectorAll("[data-mk-fx]").forEach((b) => b.addEventListener("click", closeF));
    $("#mk-fclr").addEventListener("click", () => { Object.assign(G, { condition: "", min: "", max: "", city: "" }); if (G.seg) setSeg(""); try { localStorage.setItem("mp.mk.city", ""); } catch { /* private mode */ } syncUi(); all(); });
    fd.querySelectorAll("[data-mk-cnd]").forEach((b) => b.addEventListener("click", () => { $("#mk-cond").value = b.dataset.mkCnd; filt(); syncUi(); }));
    addEventListener("hashchange", function off() { removeEventListener("hashchange", off); document.documentElement.classList.remove("mk1-lock"); }, { once: true });
    if ("IntersectionObserver" in window) { io = new IntersectionObserver((es) => { if (!live(token)) return io.disconnect(); if (es.some(e => e.isIntersecting) && next && !busy) load(false); }, { rootMargin: "600px 0px" }); io.observe(more); }
    const filt = () => {
      const mn = $("#mk-min").value, mx = $("#mk-max").value;
      if (mn && mx && Number(mn) > Number(mx)) { $("#mk-ferr").textContent = "أقل سعر يجب ألا يتجاوز أعلى سعر."; return; }
      $("#mk-ferr").textContent = ""; Object.assign(G, { condition: $("#mk-cond").value, min: mn, max: mx, sort: $("#mk-sort").value, city: $("#mk-city").value.trim() }); try { localStorage.setItem("mp.mk.city", G.city); } catch { /* private mode */ } all();
    };
    ["#mk-cond", "#mk-sort", "#mk-min", "#mk-max", "#mk-city"].forEach(s => $(s).addEventListener("change", filt));
    $("#mk-fb").addEventListener("click", (e) => openF(e.currentTarget));
    $("#mk-bk").addEventListener("click", () => { clearAll(); scrollTo({ top: 0 }); $("#mk-q").blur(); });
    let t = 0;
    $("#mk-q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { if (!live(token)) return; G.q = $("#mk-q").value; all(); }, 350); });
    $("#mk-sf").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(t); G.q = $("#mk-q").value; window.MPMarketV4?.remember(G.q); all(); $("#mk-q").blur(); });
    window.MPMarketV4?.suggest($("#mk-sf"), $("#mk-q"), (x) => { clearTimeout(t); if (x.store) { location.hash = "#/market/seller/" + enc(x.store); return; } G.q = x.q; $("#mk-q").value = x.q; window.MPMarketV4?.remember(x.q); all(); });
    $("#mk-ss")?.addEventListener("click", () => window.MPMarketPlus?.saveSearch({ ...G }));
    v.querySelectorAll("[data-mk-seg]").forEach((b) => b.addEventListener("click", () => { setSeg(b.dataset.mkSeg); syncUi(); all(); }));
    v.querySelectorAll("[data-mk-cat]").forEach(b => b.addEventListener("click", () => { G.category = G.category === b.dataset.mkCat ? "" : b.dataset.mkCat; v.querySelectorAll("[data-mk-cat]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.mkCat === G.category))); all(); }));
    if (SAVED) savedN(); else loadSaved(); // the header's saved count (painted again on every visit)
    all();
  }

  /* ---------- gallery + lightbox ---------- */
  function gallery(imgs, title) {
    const n = imgs.length, alt = (im, i) => im.alt || `${title} — صورة ${cnt(i + 1)} من ${cnt(n)}`;
    if (!n) return `<div class="mk-gal"><div class="mk-slide" aria-hidden="true"></div></div>`;
    return `<section class="mk-gal" id="mk-gal" tabindex="0" role="region" aria-roledescription="معرض صور" aria-label="صور ${h(title)} (استخدم الأسهم للتنقل، Enter للتكبير)">
      <div class="mk-track" id="mk-track">${imgs.map((im, i) => `<figure class="mk-slide" data-mk-slide="${i}" role="group" aria-roledescription="شريحة" aria-label="${cnt(i + 1)} من ${cnt(n)}"${i ? ' aria-hidden="true"' : ""}><img src="${h(safeUrl(im.url))}" alt="${h(alt(im, i))}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async"${im.w && im.h ? ` width="${Number(im.w) | 0}" height="${Number(im.h) | 0}"` : ""}></figure>`).join("")}</div>
      ${n > 1 ? `<button type="button" class="mk-gbtn mk-prev" id="mk-gp" aria-label="الصورة السابقة">›</button><button type="button" class="mk-gbtn mk-next" id="mk-gn" aria-label="الصورة التالية">‹</button><span class="mk-count" id="mk-gc" aria-live="polite">${cnt(1)} من ${cnt(n)}</span><span class="mk-dots" aria-hidden="true">${imgs.map((_, i) => `<i${i ? "" : ' class="on"'}></i>`).join("")}</span>` : ""}<button type="button" class="mk-gzm" id="mk-gzm" aria-label="كبّر الصورة">${icon("expand")}</button></section>
      ${n > 1 ? `<ul class="mk-thumbs" aria-label="مصغّرات الصور">${imgs.map((im, i) => `<li><button type="button" data-mk-th="${i}" aria-label="عرض الصورة ${cnt(i + 1)}: ${h(alt(im, i))}" aria-current="${!i}"><img src="${h(safeUrl(im.thumb || im.url))}" alt="" loading="lazy" decoding="async"></button></li>`).join("")}</ul>` : ""}`;
  }
  function bindGallery(root, imgs, title) {
    const gal = root.querySelector("#mk-gal"); if (!gal) return;
    const n = imgs.length, track = gal.querySelector("#mk-track"), rtl = (document.documentElement.dir || "rtl") === "rtl";
    let i = 0;
    const show = (k, announce) => {
      i = Math.max(0, Math.min(n - 1, k)); track.style.transform = `translateX(${(rtl ? 1 : -1) * i * 100}%)`;
      gal.querySelectorAll("[data-mk-slide]").forEach((s, j) => s.toggleAttribute("aria-hidden", j !== i));
      root.querySelectorAll("[data-mk-th]").forEach((b, j) => b.setAttribute("aria-current", String(j === i)));
      const c = gal.querySelector("#mk-gc"); if (c) c.textContent = `${cnt(i + 1)} من ${cnt(n)}`; gal.querySelectorAll(".mk-dots i").forEach((d, j) => d.classList.toggle("on", j === i));
      const p = gal.querySelector("#mk-gp"), nx = gal.querySelector("#mk-gn"); if (p) p.disabled = i === 0; if (nx) nx.disabled = i === n - 1;
      gal.dataset.index = String(i); if (announce) say(`الصورة ${cnt(i + 1)} من ${cnt(n)}`);
    };
    show(0);
    gal.querySelector("#mk-gp")?.addEventListener("click", (e) => { e.stopPropagation(); show(i - 1, true); });
    gal.querySelector("#mk-gn")?.addEventListener("click", (e) => { e.stopPropagation(); show(i + 1, true); });
    gal.querySelector("#mk-gzm")?.addEventListener("click", (e) => { e.stopPropagation(); lightbox(imgs, i, title, gal, show); });
    root.querySelectorAll("[data-mk-th]").forEach(b => b.addEventListener("click", () => show(Number(b.dataset.mkTh), true)));
    gal.addEventListener("keydown", (e) => {
      const fwd = rtl ? "ArrowLeft" : "ArrowRight", bwd = rtl ? "ArrowRight" : "ArrowLeft";
      if (e.key === fwd) { e.preventDefault(); show(i + 1, true); } else if (e.key === bwd) { e.preventDefault(); show(i - 1, true); }
      else if (e.key === "Home") { e.preventDefault(); show(0, true); } else if (e.key === "End") { e.preventDefault(); show(n - 1, true); }
      else if ((e.key === "Enter" || e.key === " ") && e.target === gal) { e.preventDefault(); lightbox(imgs, i, title, gal, show); }
    });
    // swipe (pointer events; vertical scrolling stays native through touch-action: pan-y)
    let x0 = null, y0 = 0, moved = false;
    gal.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; x0 = e.clientX; y0 = e.clientY; moved = false; });
    gal.addEventListener("pointermove", (e) => { if (x0 != null && Math.abs(e.clientX - x0) > 8) moved = true; });
    const up = (e) => { if (x0 == null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { show(i + ((dx > 0) === rtl ? 1 : -1), true); moved = true; } };
    gal.addEventListener("pointerup", up); gal.addEventListener("pointercancel", () => { x0 = null; });
    gal.addEventListener("click", (e) => { if (moved) { moved = false; return; } if (e.target.closest("[data-mk-slide]")) lightbox(imgs, i, title, gal, show); });
  }
  function lightbox(imgs, start, title, returnTo, sync) {
    document.getElementById("mk-lb")?.remove();
    const n = imgs.length; let i = start;
    const lb = document.createElement("div"); lb.className = "mk-lb"; lb.id = "mk-lb"; lb.setAttribute("role", "dialog"); lb.setAttribute("aria-modal", "true"); lb.setAttribute("aria-label", `صور ${title}`);
    lb.innerHTML = `<button type="button" class="mk-lbx" id="mk-lbx" aria-label="إغلاق العارض">✕</button><img id="mk-lbi" alt=""><p id="mk-lbc" aria-live="polite"></p>${n > 1 ? `<button type="button" class="mk-gbtn mk-prev" id="mk-lbp" aria-label="الصورة السابقة">›</button><button type="button" class="mk-gbtn mk-next" id="mk-lbn" aria-label="الصورة التالية">‹</button>` : ""}`;
    document.body.appendChild(lb);
    const img = lb.querySelector("#mk-lbi"), rtl = (document.documentElement.dir || "rtl") === "rtl";
    const show = (k) => { i = (k + n) % n; const im = imgs[i]; img.src = safeUrl(im.url); img.alt = im.alt || `${title} — صورة ${cnt(i + 1)} من ${cnt(n)}`; lb.querySelector("#mk-lbc").textContent = `${img.alt} · ${cnt(i + 1)} / ${cnt(n)}`; };
    const close = () => { lb.remove(); document.removeEventListener("keydown", key, true); sync?.(i); returnTo?.focus?.(); };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(); }
      if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) { e.preventDefault(); show(i + 1); } else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) { e.preventDefault(); show(i - 1); }
      else if (e.key === "Tab") { const f = [...lb.querySelectorAll("button")]; const at = f.indexOf(document.activeElement); e.preventDefault(); f[(at + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
    };
    document.addEventListener("keydown", key, true);
    lb.querySelector("#mk-lbx").addEventListener("click", close);
    lb.querySelector("#mk-lbp")?.addEventListener("click", () => show(i - 1)); lb.querySelector("#mk-lbn")?.addEventListener("click", () => show(i + 1));
    lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
    window.MPMarketV5?.zoom(lb, img); // v2.201: pinch / double-tap / button zoom (a zoomed image pans instead of swiping)
    let x0 = null; lb.addEventListener("pointerdown", (e) => { x0 = lb.dataset.zoom ? null : e.clientX; }); lb.addEventListener("pointerup", (e) => { if (x0 == null || lb.dataset.zoom) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 40) show(i + ((dx > 0) === rtl ? 1 : -1)); });
    show(start); lb.querySelector("#mk-lbx").focus();
    return lb;
  }

  /* ---------- #/market/item/:id — one product page for physical and digital (v2.199) ----------
   * Digital listings also read /api/digital/products/:id (files, licence, sample, refund policy) and keep the digital purchase
   * flow exactly (market order → MPPi.pay → «مشترياتي»); physical keeps buySheet. The sticky bar proxies #mk-buy. */
  const FEXT = { pdf: "f-pdf", xls: "f-xls", xlsx: "f-xls", csv: "f-xls", mp4: "f-vid", mov: "f-vid", zip: "f-zip", epub: "f-pdf" };
  async function itemView(id) {
    const v = view, token = begin(), m0p = m0w();
    v.innerHTML = `<div class="wrap mk-page mk3 mk3-pd" aria-busy="true">${back("#/market", "السوق")}<div class="mk4-pdsk" aria-hidden="true"><div class="g"></div><span class="sk-l s"></span><span class="sk-l"></span><span class="sk-l p"></span><span class="sk-l b"></span></div></div>`;
    let L, on, D = null;
    try { [L, on] = await Promise.all([api("GET", `/api/market/listings/${enc(id)}`), piOn()]); L = L?.listing || L; if (L?.kind === "digital") { D = await api("GET", "/api/digital/products/" + enc(id)).catch(() => null); if (D?.listing) Object.assign(L, { canBuy: D.listing.canBuy, buyReason: D.listing.buyReason }); } } catch (e) { if (live(token)) v.innerHTML = `<div class="wrap mk-page mk3">${back("#/market", "السوق")}<h2 id="mk-h" tabindex="-1">المنتج</h2>${e?.status === 404 ? `<div class="empty mk-empty">هذا المنتج غير موجود أو أُزيل.</div>` : errBox(e)}</div>`; return focusH(); }
    await m0p; if (!live(token)) return;
    const dig = L.kind === "digital", P = D?.product || null, owned = !!D?.owned;
    const imgs = list(L.images).map(x => (typeof x === "string" ? { url: x } : x)).filter(x => safeUrl(x?.url)), sel = L.seller || {}, r = sel.rating || {};
    const mine = (sel.id && sel.id === meId()) || L.buyReason === "own_listing";
    const reason = !on ? "not_configured" : L.canBuy ? null : L.buyReason || "not_configured";
    const can = on && !!L.canBuy, qmax = L.quantity == null ? 99 : Math.max(0, Number(L.quantity) || 0);
    const off = !on || reason === "not_configured";
    const why = { owned: "اشتريت هذا المنتج، تجده في «مشترياتي»" };
    document.title = `${L.title} · ${window.MPI18n?.t ? window.MPI18n.t("السوق") : "السوق"} · ${window.MPI18n?.t ? window.MPI18n.t("مجتمع بلس") : "مجتمع بلس"}`;
    const row = (ic, cls, t, d) => `<li><span class="ib ${cls}" aria-hidden="true">${icon(ic)}</span><div><b>${t}</b>${d ? `<small>${d}</small>` : ""}</div></li>`;
    const info = dig ? [row("bolt", "ok", "تسليم فوري", "يظهر في «مشترياتي» لحظة الدفع، جاهز للتنزيل"), P ? row("download", "acc", `حتى ${h(arN(P.downloadLimit))} مرات تنزيل`, "روابط تنزيل مؤقتة وآمنة لكل ملف") : "", P?.license ? row("key", "", "مفتاح ترخيص شخصي", "يصلك مع الطلب") : "", P?.refundPolicyText ? row("undo", "", "سياسة الاسترداد", h(P.refundPolicyText)) : ""].join("")
      : [row(L.delivery === "shipping" ? "truck" : L.kind === "service" ? "wrench" : "mapPin", "", h(DELIV[L.delivery] || "التسليم"), L.location ? h(L.location) : L.delivery === "shipping" ? "يتفق معك البائع على الشحن بعد الطلب" : ""), row("shield", "ok", "دفع آمن بالضمان", "يُحجز المبلغ لدى المنصة ولا يصل للبائع حتى تؤكد الاستلام"), row("refresh", "", "نزاع عادل واسترداد", "إن لم يصلك الطلب أو كان مختلفاً عن الوصف"), L.condition && L.condition !== "na" ? row("tag", "", `الحالة: ${h(COND[L.condition] || "")}`, L.quantity != null && L.kind === "product" ? `المتوفر: ${cnt(L.quantity)}` : "") : ""].join("");
    const files = dig && P?.files?.length ? `<section class="mk3-blk" aria-labelledby="mk-fh"><h3 id="mk-fh">ماذا ستحصل؟</h3><ul class="card mk3-files">${P.files.map((f) => { const ext = (String(f.name).split(".").pop() || "").toLowerCase().slice(0, 4); return `<li><span class="fi ${FEXT[ext] || ""}" aria-hidden="true">${h(ext.toUpperCase() || "FILE")}</span><div><b>${h(f.name)}</b><small dir="ltr">${f.size >= 1048576 ? (f.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(f.size / 1024)) + " KB"}</small></div>${owned ? "" : `<span class="muted">${icon("lock")}<span class="mk-sr">يُفتح بعد الشراء</span></span>`}</li>`; }).join("")}</ul></section>
      <section class="mk3-blk" aria-labelledby="mk-hw"><h3 id="mk-hw">كيف يوصلك؟</h3><ol class="mk3-steps"><li>تدفع بـ Pi من محفظتك</li><li>يظهر فوراً في «مشترياتي»</li><li>تنزّل وتبدأ مباشرة</li></ol></section>` : "";
    const btnTxt = dig ? (owned ? "تملكه" : "اشترِ ونزّل الآن") : (L.kind === "service" ? "اطلب الخدمة" : "اشترِ الآن");
    v.innerHTML = `<div class="wrap mk-page mk3 mk3-pd${dig ? " is-dig" : ""}" data-mk-listing="${h(L.id)}">
      <div class="mk3-gal">${imgs.length ? gallery(imgs, L.title) : `<div class="mk3-gcv">${cover(L, P?.typeLabel || "")}</div>`}<a class="mk3-fab" href="#/market" aria-label="رجوع إلى السوق">${icon("chevR")}</a><button type="button" class="mk3-fab mk4-share" id="mk-share" aria-label="شارك المنتج">${icon("share")}</button></div>
      <div class="mk3-pdh"><div class="mk3-pdst">${sel.handle ? `<a class="mk3-st" href="#/market/seller/${enc(sel.handle)}">${icon("store")}${h(sel.name || sel.handle)}</a>` : ""}<span class="pill ${dig ? "dig" : "phy"}">${icon(dig ? "bolt" : L.kind === "service" ? "wrench" : "box")}${dig ? h(P?.typeLabel || "منتج رقمي") : L.kind === "service" ? "خدمة" : "منتج ملموس"}</span>${L.status && L.status !== "active" ? chip(LST, L.status) : ""}</div>
        <h2 id="mk-h" tabindex="-1">${h(L.title)}</h2>
        <div class="mk3-meta">${r.count ? `${stars(r.avg, r.count)}<b>${h(arN(Math.round(r.avg * 10) / 10))}</b><span>(${cnt(r.count)})</span>` : "<span>لا تقييمات بعد</span>"}<span class="sep" aria-hidden="true"></span><span>${cnt(sel.sales)} عملية بيع</span>${L.category ? `<span class="sep" aria-hidden="true"></span><a href="#/market?cat=${enc(L.category)}">${h(CAT[L.category] || L.category)}</a>` : ""}</div>
        <div class="mk-price mk3-price">${piA(L.price, "pp")}${dig ? `<span class="muted">دفعة واحدة · بدون اشتراك</span>` : ""}</div></div>
      ${dig && P?.sampleText ? `<details class="mk3-sample"><summary>${icon("eye")}<span>جرّب عيّنة مجانية قبل الشراء</span></summary><p class="u-pre">${h(P.sampleText)}</p></details>` : ""}${dig && safeUrl(P?.preview) ? `<a class="mk3-sample" href="${h(safeUrl(P.preview))}" target="_blank" rel="noopener">${icon("eye")}<span>عرض المعاينة</span></a>` : ""}
      <section class="mk-buy mk3-buy" aria-labelledby="mk-bt"><h3 id="mk-bt" class="mk-sr">الشراء</h3>
        ${mine ? `<p class="u-m0 u-mb8">هذا ${dig ? "منتجك" : "إعلانك"}${L.views != null ? ` · ${cnt(L.views)} مشاهدة` : ""}.</p><div class="u-m0 mk-btns"><a class="btn" href="#/market/edit/${enc(L.id)}">تعديل</a><a class="btn ghost" href="#/market/sell?tab=orders">${dig ? "المبيعات" : "مبيعاتي"}</a></div>`
        : `${!dig && L.kind !== "service" && qmax > 1 && (can || (off && L.status === "active")) ? `<label class="mk-f mk3-qty"><span>الكمية</span><input type="number" id="mk-qty" min="1" max="${Math.min(qmax, 99)}" value="1" inputmode="numeric" dir="ltr"></label>` : ""}
          <button type="button" class="pi-btn" id="mk-buy" ${can ? "" : "disabled"} aria-describedby="mk-bn"><span class="pi-logo" aria-hidden="true">π</span>${btnTxt}</button>
          ${can ? `<p class="u-t-sm u-m0 muted" id="mk-bn">${dig ? "دفعة واحدة بـ Pi، والملفات تظهر في «مشترياتي» فوراً." : "دفع آمن بالضمان: يُحجز المبلغ لدى المنصة ولا يصل للبائع حتى تؤكد الاستلام."}</p>` : `<p class="mk-off" id="mk-bn" role="note">${h(owned ? why.owned : off ? OFF : reasonText(reason))}</p>${owned ? `<a class="btn ghost" href="#/purchases">افتح «مشترياتي»</a>` : off ? `<p class="u-t-sm u-m0 muted">سيُتاح الشراء فور تفعيل مدفوعات Pi. يمكنك التصفح ومراسلة البائع الآن.</p>` : ""}`}`}
      </section>
      <ul class="card mk3-info">${info}</ul>
      ${files}
      <section class="card mk-seller mk3-seller" aria-label="البائع">${avatar(sel)}<div class="grow"><b>${h(sel.name || sel.handle || "")}</b> ${sel.handle ? `<span class="muted">@${h(sel.handle)}</span>` : ""}
        <div class="u-t-sm muted">${r.count ? `${h(arN(Math.round(r.avg * 10) / 10))} ★ (${cnt(r.count)} تقييم)` : "لا تقييمات بعد"} · ${cnt(sel.sales)} عملية بيع</div></div>
        ${sel.handle ? `<a class="btn ghost sm" href="#/market/seller/${enc(sel.handle)}" aria-label="متجر ${h(sel.name || sel.handle)}">المتجر</a>` : ""}</section>
      <section class="mk3-blk"><h3>الوصف</h3><div class="mk-desc">${h(L.description || "—")}</div></section>
      ${dig && !mine ? `<button type="button" class="btn ghost sm mk3-rep" id="dg-rep">${icon("flag")}إبلاغ عن المنتج</button>` : ""}
      <p class="u-t-xs muted mk3-when">نُشر ${h(day(L.createdAt))}${L.updatedAt && L.updatedAt !== L.createdAt ? ` · حُدّث ${h(day(L.updatedAt))}` : ""}</p>
      <div class="mk3-bar" id="mk-bar"><div class="pp">${piA(L.price)}<span>${dig ? "تسليم فوري" : "دفع بالضمان"}</span></div>${mine ? `<a class="btn" href="#/market/edit/${enc(L.id)}">${icon("pen")}تعديل</a>` : owned ? `<a class="btn" href="#/purchases">${icon("download")}افتح «مشترياتي»</a>` : `<button type="button" class="btn" id="mk-buy2"${can ? "" : " disabled"}>${icon(dig ? "bolt" : "bag")}<span>${dig ? "اشترِ ونزّل الآن" : L.kind === "service" ? "اطلب الخدمة" : "اشترِ الآن"}</span></button>`}</div></div>`;
    UI.vidtikStrip?.("product", L.id, v.querySelector(".mk-page")); // v2.76 «يظهر في فيديوتك»
    window.MPMarketV4?.track(L); // v2.200: «شاهدتها مؤخراً» (on this device)
    v.querySelector("#mk-share")?.addEventListener("click", () => window.MPMarketV4?.share(L));
    focusH();
    bindGallery(v, imgs, L.title);
    const bb = v.querySelector("#mk-buy"), b2 = v.querySelector("#mk-buy2");
    if (bb && b2) { // the sticky bar mirrors the in-page button (a vacation notice disables it, a coupon relabels it)
      const sync = () => { b2.disabled = bb.disabled; const t = bb.textContent.replace("π", "").trim(); if (/بالخصم|عرضك/.test(t)) b2.querySelector("span").textContent = t.split("·")[0].trim(); };
      new MutationObserver(sync).observe(bb, { attributes: true, childList: true, subtree: true }); sync();
      b2.addEventListener("click", () => bb.click());
    }
    if (dig) {
      bb?.addEventListener("click", async (e) => { // unchanged digital purchase flow (v2.26 digital-ui)
        const b = e.currentTarget; if (!can || b.disabled) return; b.disabled = true;
        try {
          if (!window.MPPi) await window.MPChunks?.load("pi").catch(() => { });
          if (!window.MPPi) throw new Error("تعذّر تحميل مدفوعات Pi");
          let order = null;
          await window.MPPi.pay({ amount: L.price, memo: `السوق: ${L.title}`.slice(0, 120), purpose: "market", refId: L.id, intent: async () => { const r2 = await api("POST", `/api/market/listings/${enc(L.id)}/order`, {}); order = r2.order; return r2.intent; } });
          toast("تم الدفع، المنتج في «مشترياتي» ✓"); location.hash = "#/purchases";
          return order;
        } catch (x) { toast(x.message); b.disabled = false; }
      });
      v.querySelector("#dg-rep")?.addEventListener("click", async () => {
        const c = await api("GET", "/api/digital/config").catch(() => ({ reportReasons: [] }));
        if (typeof sheet !== "function") return;
        sheet(`<form id="dg-rf" class="mk-sheet"><h3 class="u-mt0">إبلاغ عن «${h(L.title)}»</h3><label class="mk-f"><span>السبب</span><select name="r">${(c.reportReasons || []).map((x) => `<option value="${h(x.key)}">${h(x.label)}</option>`).join("")}</select></label><label class="mk-f"><span>تفاصيل (لبلاغات حقوق النشر: رابط عملك الأصلي)</span><textarea name="d" maxlength="2000"></textarea></label><button class="btn u-w100">إرسال البلاغ</button></form>`);
        document.getElementById("dg-rf").addEventListener("submit", async (e) => { e.preventDefault(); try { const x = await api("POST", `/api/digital/products/${enc(L.id)}/report`, { reason: e.target.r.value, details: e.target.d.value || null }); closeSheet?.(); toast(x.note); } catch (x) { toast(x.message); } });
      });
    } else bb?.addEventListener("click", () => { if (!can) return; const q = Math.max(1, Math.min(qmax || 1, parseInt(v.querySelector("#mk-qty")?.value || "1", 10) || 1)); const base = Number(L._vprice ?? L.price), cp = L._cpct ? Math.max(1e5, Math.round((Math.round(base * 1e7) * (100 - L._cpct)) / 100)) / 1e7 : L._cprice ? Number(L._cprice) : Infinity; buySheet({ ...L, _base: base, price: Math.min(base, L._offer && q === 1 ? Number(L._offer) : Infinity, cp) }, q); /* v2.198: a store coupon (L._cprice) — the server re-checks it; v2.201: the chosen variant's price (L._vprice) is the base */ });
    window.MPMarketM0?.item(v, L, { mine, can, off, dig, owned, live: () => live(token) }); // v2.203 «السوق M0»: the kit layout (sections, tabs, sticky bar); later layers slot into it
    const plusDone = window.MPMarketPlus?.item(v, L, { mine, can, token, live: () => live(token) });
    window.MPMarketV5?.item(v, L, { mine, can, token, live: () => live(token), plusDone }); // v2.201: variants, cart, «نبّهني», viewers now, video, product reviews, also bought
    v6((x) => x.item(v, L, { mine, live: () => live(token) })); // v2.202: «بائع موثق», policies + warranty, follow, report, visit source
  }

  /* ---------- buy flow: order → intent → MPPi.pay ---------- */
  async function buySheet(L, qty) {
    if (!(await piOn())) return toast(OFF);
    if (!window.MPPi) await window.MPChunks?.load("pi").catch(() => { });
    const total = Math.round(Number(L.price) * qty * 1e7) / 1e7;
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="mk-st" aria-describedby="mk-sd"><h3 id="mk-st" tabindex="-1" class="u-m0 u-mt4 u-mb8"><svg class=ix aria-hidden=true><use href=#i-bag /></svg> تأكيد الطلب</h3>
      <div id="mk-sb"><p id="mk-sd" class="u-m0 u-mb6"><b>${h(L.title)}</b>${qty > 1 ? ` × ${cnt(qty)}` : ""} — الإجمالي ${pi(total)}</p>
      <p class="u-t-sm u-m0 u-mb10 muted">يُحجز المبلغ في الضمان لدى المنصة، ويُحرَّر للبائع عند تأكيدك الاستلام (أو تلقائياً بعد 7 أيام من التسليم). يمكنك فتح نزاع إن لم يصلك الطلب أو كان مختلفاً عن الوصف.</p>
      <p class="mk-ferr" id="mk-serr" role="alert"></p>
      <button type="button" class="pi-btn" id="mk-go" aria-describedby="mk-snote" disabled><span class="pi-logo" aria-hidden="true">π</span><span class="mk-lbl">ادفع ${h(piTxt(total))}</span></button>
      <p class="pi-note" id="mk-snote" role="status">جارٍ التحقق من Pi…</p></div>
      <div class="mk-btns"><button type="button" class="btn ghost" id="mk-sx">إغلاق</button></div></div>`);
    window.MPMarketV5?.buy(s, L, qty); // v2.201: order summary (item, variant, price, coupon, shipping, total) + shipping address quick pick
    const $s = (q) => s.querySelector(q), go = $s("#mk-go"), err = $s("#mk-serr"), note = $s("#mk-snote");
    $s("#mk-sx").addEventListener("click", () => closeSheet());
    let av = { ok: false };
    (window.MPPi ? window.MPPi.availability() : Promise.resolve({ ok: false, reason: OFF + "." })).then(a => { av = a; note.textContent = a.ok ? (a.cfg?.network === "mainnet" ? "سيُطلب منك التأكيد في محفظة Pi." : "على الشبكة التجريبية (Testnet) — لا أموال حقيقية.") : a.reason; go.disabled = !a.ok; if (!s.contains(document.activeElement) || document.activeElement === go) $s("#mk-st")?.focus(); }); /* v2.54: keep the dialog title focused when availability resolves late (slow devices) */
    $s("#mk-st").focus(); setTimeout(() => { if (document.activeElement === go || document.activeElement === $s("#mk-sx")) $s("#mk-st")?.focus(); }, 90);
    let order = null;
    go.addEventListener("click", async () => {
      if (go.disabled) return;
      if (!av.ok) { err.textContent = av.reason || OFF; return; }
      err.textContent = ""; go.disabled = true; go.setAttribute("aria-busy", "true"); $s(".mk-lbl").textContent = "جارٍ الدفع…"; note.textContent = "أكمل التأكيد في نافذة Pi…";
      try {
        await window.MPPi.pay({ amount: total, memo: `السوق: ${L.title}`.slice(0, 120), purpose: "market", refId: L.id, intent: async () => { const r = await api("POST", `/api/market/listings/${enc(L.id)}/order`, { qty, ...(L._coupon ? { coupon: L._coupon } : {}), ...(L._variant ? { variant: L._variant.id } : {}), ...(L._addr ? { addressId: L._addr } : {}) }); /* v2.201: chosen variant + saved address ride the same order call */ order = r.order; return r.intent; } });
        closeSheet(); toast("تم الدفع، المبلغ محجوز في الضمان ✓"); say("تم الدفع وأُنشئ الطلب");
        location.hash = `#/market/orders/${enc(order?.id || "")}`;
      } catch (e) {
        if (e?.paid && order?.id) { closeSheet(); toast("تم الدفع، جارٍ تأكيده…"); location.hash = `#/market/orders/${enc(order.id)}`; return; }
        go.disabled = false; go.removeAttribute("aria-busy"); $s(".mk-lbl").textContent = `ادفع ${piTxt(total)}`;
        if (e?.cancelled) note.textContent = "أُلغيت عملية الدفع، لم يُخصم شيء.";
        else { err.textContent = errText(e); note.textContent = ""; if (e?.code === "not_configured") go.disabled = true; }
      }
    });
    return s;
  }

  /* ---------- #/market/new, #/market/edit/:id ---------- */
  async function formView(id) {
    if (view._mkFormFor === location.hash && view._mkDirty && view.querySelector("#mk-form")) return; // a late chunk / sign-in re-render must not wipe what the seller typed
    const v = view, token = begin(), edit = !!id;
    if (!online()) { v.innerHTML = `<div class="wrap mk-page"><h2 id="mk-h" tabindex="-1">إعلان جديد</h2><div class="card">يحتاج الاتصال بالخادم.</div></div>`; return focusH(); }
    v.innerHTML = `<div class="wrap mk-page">${back(edit ? `#/market/item/${enc(id)}` : "#/market", edit ? "الإعلان" : "السوق")}<div class="skel"></div></div>`;
    let L = { kind: "product", category: "", condition: "new", delivery: "shipping", images: [], status: "active", quantity: 1 };
    const from = !edit ? (/[?&]from=([^&]+)/.exec(location.hash) || [])[1] : null;
    try { await Promise.all([piCfg(), mkCfg()]); if (edit) { const r = await api("GET", `/api/market/listings/${enc(id)}`); L = r?.listing || r; } else if (from) { const r = await api("GET", `/api/market/listings/${enc(decodeURIComponent(from))}`), c = r?.listing || r; if (c?.seller?.id === meId()) L = { ...c, id: undefined, title: `${c.title}`.slice(0, 110) + " (نسخة)", status: "active" }; } } catch (e) { if (live(token)) { v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<h2 id="mk-h" tabindex="-1">تعديل الإعلان</h2>${errBox(e)}</div>`; focusH(); } return; }
    if (!live(token)) return;
    if (edit && L.seller?.id && L.seller.id !== meId()) { v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<h2 id="mk-h" tabindex="-1">تعديل الإعلان</h2><div class="card">${ERR.forbidden}</div></div>`; return focusH(); }
    const imgs = list(L.images).map(x => (typeof x === "string" ? { id: x, url: x } : { id: x.id, url: x.thumb || x.url, alt: x.alt })).filter(x => x.id);
    const opt = (map, val) => Object.entries(map).map(([k, l]) => `<option value="${k}"${val === k ? " selected" : ""}>${h(l)}</option>`).join("");
    const fld = (name, label, input, hint = "") => `<label class="mk-f" id="mk-w-${name}"><span>${label}</span>${input}${hint ? `<p class="mk-hint" id="mk-hn-${name}">${hint}</p>` : ""}<p class="mk-ferr" id="mk-e-${name}"></p></label>`;
    const desc = (n, hint) => `aria-describedby="mk-e-${n}${hint ? ` mk-hn-${n}` : ""}"`;
    v.innerHTML = `<div class="wrap mk-page">${back(edit ? `#/market/item/${enc(id)}` : "#/market", edit ? "الإعلان" : "السوق")}<h2 id="mk-h" tabindex="-1">${edit ? "تعديل الإعلان" : "إعلان جديد في السوق"}</h2>
      <div id="mk-es" class="mk-errsum" role="alert" tabindex="-1" hidden></div>
      <form id="mk-form" class="mk-form" novalidate>
        <fieldset class="mk-seg-f"><legend>نوع الإعلان</legend><div class="mk-seg"><label class="mk-seg-o"><input type="radio" name="kind" value="product"${L.kind !== "service" ? " checked" : ""}>${icon("box")}<span>منتج</span></label><label class="mk-seg-o"><input type="radio" name="kind" value="service"${L.kind === "service" ? " checked" : ""}>${icon("brief")}<span>خدمة</span></label></div></fieldset>
        ${advCard()}
        <section class="mk-sec" aria-labelledby="mk-s1"><h3 id="mk-s1">${icon("pen")}التفاصيل</h3>
        ${fld("title", "العنوان", `<input type="text" id="mk-title" name="title" maxlength="120" required value="${h(L.title || "")}" ${desc("title", 1)}>`, "من 3 إلى 120 حرفاً.")}
        ${fld("description", "الوصف", `<textarea id="mk-description" name="description" maxlength="5000" ${desc("description", 1)}>${h(L.description || "")}</textarea>`, "حتى 5000 حرف. اذكر الحالة والمواصفات وطريقة التسليم.")}
        </section>
        <section class="mk-sec" aria-labelledby="mk-s2"><h3 id="mk-s2">${icon("tag")}السعر والتصنيف</h3><div class="mk-2c">
        ${fld("price", "السعر (Pi)", `<input type="number" id="mk-price" name="price" min="0.01" max="${maxPrice}" step="any" inputmode="decimal" dir="ltr" required value="${h(L.price ?? "")}" ${desc("price", 1)}>`, `من 0.01 إلى ${h(num(maxPrice))} Pi، حتى 7 خانات عشرية.`)}
        ${fld("quantity", "الكمية المتاحة", `<input type="number" id="mk-quantity" name="quantity" min="0" step="1" inputmode="numeric" dir="ltr" value="${h(L.quantity ?? "")}" ${desc("quantity", 1)}>`, `<span id="mk-qh">${L.kind === "service" ? "اتركها فارغة لخدمة غير محدودة." : "عدد القطع المتاحة للبيع."}</span>`)}</div>
        <p class="mk-adv-price" id="mk-pr-ai" role="status" hidden></p><div class="mk-2c">
        ${fld("category", "الفئة", `<select id="mk-category" name="category" required ${desc("category")}><option value="">اختر فئة…</option>${opt(CAT, L.category)}</select>`)}
        <div id="mk-pw">${fld("condition", "حالة المنتج", `<select id="mk-condition" name="condition" ${desc("condition")}>${opt({ new: "جديد", used: "مستعمل" }, L.condition)}</select>`)}</div></div></section>
        <section class="mk-sec" aria-labelledby="mk-s3"><h3 id="mk-s3">${icon("truck")}التسليم</h3><div class="mk-2c">
        ${fld("delivery", "طريقة التسليم", `<select id="mk-delivery" name="delivery" ${desc("delivery")}>${opt(DELIV, L.delivery)}</select>`)}
        ${fld("location", "الموقع (اختياري)", `<input type="text" id="mk-location" name="location" maxlength="120" value="${h(L.location || "")}" ${desc("location")}>`)}</div></section>
        <fieldset class="mk-sec mk-f" id="mk-w-images" aria-describedby="mk-e-images mk-hn-images"><legend>الصور (<span id="mk-ic">${cnt(imgs.length)}</span> / ٨)</legend>
          <ul class="mk-imgs" id="mk-imgs" aria-label="صور الإعلان بالترتيب، الأولى هي الغلاف"></ul>
          <label class="mk-add" id="mk-addw"><input type="file" id="mk-files" accept="image/*" multiple aria-describedby="mk-hn-images"><span class="mk-add-ic" aria-hidden="true">${icon("camera")}</span><span><b>إضافة صور</b><small>اسحب أو اختر حتى 8 صور</small></span></label>
          <p class="mk-hint" id="mk-hn-images">من صورة واحدة إلى 8 صور. الأولى غلاف الإعلان؛ استخدم الأسهم لإعادة الترتيب.</p><p class="mk-ferr" id="mk-e-images"></p><p class="mk-sr" id="mk-ist" role="status"></p></fieldset>
        <p class="mk-ferr" id="mk-e-form" role="alert"></p>
        <div class="mk-btns mk-submit"><button type="submit" class="btn" id="mk-save" data-status="active">${edit ? "حفظ التغييرات" : "نشر الإعلان"}</button>${!edit || L.status === "draft" ? `<button type="submit" class="btn ghost" id="mk-draft" data-status="draft">حفظ كمسودة</button>` : ""}</div>
        ${edit ? `<div class="mk-btns">${L.status === "active" ? `<button type="button" class="btn ghost" id="mk-pause">إيقاف مؤقت</button>` : L.status === "paused" ? `<button type="button" class="btn ghost" id="mk-resume">إعادة التفعيل</button>` : ""}<button type="button" class="btn ghost mk-danger" id="mk-del">حذف الإعلان</button></div>` : ""}
      </form></div>`;
    focusH();
    const $ = (q) => v.querySelector(q), form = $("#mk-form");
    v._mkFormFor = location.hash; v._mkDirty = false; form.addEventListener("input", () => { v._mkDirty = true; }); form.addEventListener("change", () => { v._mkDirty = true; });
    const kind = () => form.querySelector("input[name=kind]:checked").value;
    const syncKind = () => { const svc = kind() === "service"; $("#mk-pw").hidden = svc; $("#mk-qh").textContent = svc ? "اتركها فارغة لخدمة غير محدودة." : "عدد القطع المتاحة للبيع."; };
    form.querySelectorAll("input[name=kind]").forEach(r => r.addEventListener("change", syncKind)); syncKind();
    let uploading = 0;
    const drawImgs = (focusSel) => {
      const ul = $("#mk-imgs"), n = imgs.length;
      ul.innerHTML = imgs.map((im, i) => `<li data-mk-img="${i}">${im.url ? `<img src="${h(safeUrl(im.url))}" alt="صورة ${cnt(i + 1)}${i ? "" : " (الغلاف)"}">` : `<span class="mk-up">جارٍ الرفع…</span>`}${i ? "" : `<span class="mk-cover" aria-hidden="true">غلاف</span>`}
        <div class="mk-ia"><button type="button" data-mv="-1" data-i="${i}" aria-label="نقل الصورة ${cnt(i + 1)} للأمام"${i ? "" : " disabled"}>→</button><button type="button" data-rm="${i}" aria-label="حذف الصورة ${cnt(i + 1)}">✕</button><button type="button" data-mv="1" data-i="${i}" aria-label="نقل الصورة ${cnt(i + 1)} للخلف"${i < n - 1 ? "" : " disabled"}>←</button></div>${im.id ? `<input type="text" class="mk-alt" data-alt="${i}" maxlength="300" value="${h(im.alt || "")}" placeholder="وصف الصورة (اختياري)" aria-label="النص البديل للصورة ${cnt(i + 1)}">` : ""}</li>`).join("");
      $("#mk-ic").textContent = cnt(n); $("#mk-addw").hidden = n >= 8;
      ul.querySelectorAll("[data-mv]").forEach(b => b.addEventListener("click", () => { const i = Number(b.dataset.i), j = i + Number(b.dataset.mv); if (j < 0 || j >= imgs.length) return; [imgs[i], imgs[j]] = [imgs[j], imgs[i]]; drawImgs(`[data-mv="${b.dataset.mv}"][data-i="${j}"]`); $("#mk-ist").textContent = `نُقلت الصورة إلى الموضع ${cnt(j + 1)}`; }));
      ul.querySelectorAll("[data-rm]").forEach(b => b.addEventListener("click", () => { imgs.splice(Number(b.dataset.rm), 1); drawImgs(); $("#mk-ist").textContent = "حُذفت الصورة"; ($("#mk-imgs [data-rm]") || $("#mk-files")).focus(); }));
      if (focusSel) { const f = ul.querySelector(focusSel); (f && !f.disabled ? f : ul.querySelector(focusSel.replace(/data-mv="[^"]+"/, "data-rm")) || $("#mk-files"))?.focus(); }
    };
    $("#mk-imgs").addEventListener("input", (e) => { const a = e.target.closest("[data-alt]"); if (a && imgs[Number(a.dataset.alt)]) imgs[Number(a.dataset.alt)].alt = a.value.trim().slice(0, 300); }); // v2.209 M5-2: alt text kept and editable
    drawImgs();
    wireAdvisor(v, $, imgs, id);
    window.MPMarketV5?.form(v, L, form, edit); // v2.201: options (size / colour / capacity, stock, price delta) + a short video
    v6((x) => x.form(v, L, form, edit, imgs, () => drawImgs())); // v2.202: AI from a photo, price suggestion, draft, preview, scheduling
    $("#mk-files").addEventListener("change", async (e) => {
      const files = [...e.target.files].filter(f => /^image\//.test(f.type)), room = 8 - imgs.length; e.target.value = "";
      const err = $("#mk-e-images"); err.textContent = files.length > room ? `يمكن إضافة ${cnt(room)} صور فقط (الحد 8).` : "";
      for (const f of files.slice(0, room)) {
        const slot = { id: null, url: null }; imgs.push(slot); drawImgs(); uploading++;
        try { const m = (await api("POST", "/api/media", null, f)).media; slot.id = m.id; slot.url = m.thumb || m.url; } catch (er) { imgs.splice(imgs.indexOf(slot), 1); err.textContent = `تعذّر رفع «${f.name}»: ${errText(er)}`; }
        uploading--; if (form.isConnected) drawImgs();
      }
      if (form.isConnected) $("#mk-ist").textContent = `${cnt(imgs.length)} صور في الإعلان`;
    });
    const FIELDS = ["title", "description", "price", "category", "condition", "quantity", "delivery", "location", "images"];
    const LABEL = { title: "العنوان", description: "الوصف", price: "السعر", category: "الفئة", condition: "الحالة", quantity: "الكمية", delivery: "التسليم", location: "الموقع", images: "الصور" };
    const setErr = (errs) => {
      FIELDS.forEach(f => { const p = $(`#mk-e-${f}`); if (p) p.textContent = errs[f] || ""; const inp = $(`#mk-${f}`); if (inp) inp.setAttribute("aria-invalid", String(!!errs[f])); });
      const es = $("#mk-es"), keys = Object.keys(errs).filter(k => k !== "form");
      if (!keys.length && !errs.form) { es.hidden = true; es.innerHTML = ""; return; }
      es.hidden = false; es.innerHTML = `<b>لم يُحفظ الإعلان، صحّح ما يلي:</b><ul>${keys.map(k => `<li><a href="#/market" data-mk-jump="${k}">${LABEL[k]}: ${h(errs[k])}</a></li>`).join("")}${errs.form ? `<li>${h(errs.form)}</li>` : ""}</ul>`;
      es.querySelectorAll("[data-mk-jump]").forEach(a => a.addEventListener("click", (e) => { e.preventDefault(); const k = a.dataset.mkJump; (k === "images" ? $("#mk-files") : $(`#mk-${k}`))?.focus(); }));
      const first = keys[0]; const el = first === "images" ? $("#mk-files") : first ? $(`#mk-${first}`) : null; (el || es).focus();
    };
    const read = (status) => {
      const svc = kind() === "service", qv = $("#mk-quantity").value.trim();
      return { kind: svc ? "service" : "product", title: $("#mk-title").value.trim(), description: $("#mk-description").value.trim(), price: Number($("#mk-price").value), category: $("#mk-category").value,
        condition: svc ? "na" : $("#mk-condition").value, quantity: qv === "" ? (svc ? null : NaN) : Number(qv), delivery: $("#mk-delivery").value, location: $("#mk-location").value.trim() || null, images: imgs.filter(x => x.id).map(x => (x.alt ? { id: x.id, alt: x.alt } : x.id)), status };
    };
    const validate = (b, raw) => {
      const e = {};
      if (b.title.length < 3 || b.title.length > 120) e.title = b.title ? "العنوان يجب أن يكون من 3 إلى 120 حرفاً." : "اكتب عنواناً للإعلان.";
      if (b.description.length > 5000) e.description = "الوصف أطول من 5000 حرف.";
      if (raw === "" || !Number.isFinite(b.price)) e.price = "اكتب السعر بعملة Pi.";
      else if (b.price < 0.01 || b.price > maxPrice) e.price = `السعر يجب أن يكون بين 0.01 و${num(maxPrice)} Pi.`;
      else if (Math.abs(Math.round(b.price * 1e7) - b.price * 1e7) > 1e-6) e.price = "السعر يقبل 7 خانات عشرية كحد أقصى.";
      if (!CAT[b.category]) e.category = "اختر فئة من القائمة.";
      if (b.quantity !== null && (!Number.isInteger(b.quantity) || b.quantity < 0)) e.quantity = b.kind === "product" ? "اكتب الكمية المتاحة (عدد صحيح 0 أو أكثر)." : "الكمية يجب أن تكون عدداً صحيحاً 0 أو أكثر.";
      if (!b.images.length) e.images = "أضف صورة واحدة على الأقل.";
      else if (b.images.length > 8) e.images = "الحد الأقصى 8 صور.";
      if (uploading) e.images = "انتظر حتى يكتمل رفع الصور.";
      return e;
    };
    const FIELD_OF = { price_invalid: "price", images_invalid: "images", category_invalid: "category" };
    const b0 = edit ? read(L.status) : null; // v2.209 M5-2: what was loaded, to send and mark only the changes
    m0w().then(() => window.MPM52?.form?.(v, L, form, edit, { imgs, drawImgs, read, b0, id })).catch(() => { });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = e.submitter?.dataset.status || "active", b = read(status), errs = validate(b, $("#mk-price").value.trim());
      if (Object.keys(errs).length) return setErr(errs);
      setErr({}); const btns = form.querySelectorAll("button[type=submit]"); btns.forEach(x => (x.disabled = true));
      let body = { ...b }; if (edit && L.status !== "draft" && status === "active" && L.status !== "active") delete body.status;
      if (edit && b0) { const keep = {}; for (const k of Object.keys(body)) if (k === "status" ? body.status !== L.status : JSON.stringify(body[k]) !== JSON.stringify(b0[k])) keep[k] = body[k]; body = keep; } // v2.209 M5-2: PATCH sends the changed fields only
      if ($("#mk-quantity")?.readOnly) delete body.quantity; else if (edit && b0 && "quantity" in body && Number.isInteger(b0.quantity)) body.expectedQuantity = b0.quantity; // v2.211 «M5-4»: options own their stock; «set to» from the value loaded (409 if an order moved it)
      const sch = status === "active" ? window.MPMarketV6?.sched?.(form) : null; if (sch) body.status = "draft"; // v2.202: scheduled → saved as a draft, published by the server at its time
      try {
        const r = edit && !Object.keys(body).length ? { listing: L } : await api(edit ? "PATCH" : "POST", edit ? `/api/market/listings/${enc(id)}` : "/api/market/listings", body), nl = r?.listing || r;
        try { await window.MPMarketV5?.afterSave?.(nl?.id || id); } catch { /* reported by the module */ }
        let schErr = null; try { await window.MPMarketV6?.afterSave?.(form, nl?.id || id, sch); } catch (er) { schErr = er; }
        const msg = sch && !schErr ? "جُدول نشر إعلانك، يبقى مسودة حتى وقته" : schErr ? `حُفظ كمسودة، والجدولة ما تمت: ${errText(schErr)}` : status === "draft" ? "حُفظت المسودة" : edit ? "حُفظت التغييرات" : "نُشر إعلانك في السوق"; toast(msg); say(msg);
        location.hash = `#/market/item/${enc(nl?.id || id)}`;
      } catch (er) {
        btns.forEach(x => (x.disabled = false));
        const f = window.MPM52?.errField?.(er) || FIELD_OF[er?.code]; setErr(f ? { [f]: errText(er) } : { form: errText(er) }); $("#mk-e-form").textContent = f ? "" : errText(er);
      }
    });
    const setStatus = async (st, b) => { b.disabled = true; try { await api("PATCH", `/api/market/listings/${enc(id)}`, { status: st }); toast(st === "paused" ? "أُوقف الإعلان مؤقتاً" : "أُعيد تفعيل الإعلان"); formView(id); } catch (er) { b.disabled = false; $("#mk-e-form").textContent = errText(er); } };
    $("#mk-pause")?.addEventListener("click", (e) => setStatus("paused", e.currentTarget));
    $("#mk-resume")?.addEventListener("click", (e) => setStatus("active", e.currentTarget));
    $("#mk-del")?.addEventListener("click", () => confirmSheet("حذف الإعلان؟", "سيختفي الإعلان من السوق ونتائج البحث. الطلبات القائمة لا تتأثر.", "احذف الإعلان", async () => { await api("DELETE", `/api/market/listings/${enc(id)}`); toast("حُذف الإعلان"); O.tab = "listings"; location.hash = "#/market/orders"; }));
  }

  function confirmSheet(title, text, label, fn, extra = "") {
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="mk-ct" aria-describedby="mk-cd"><h3 id="mk-ct" tabindex="-1" class="u-m0 u-mt4 u-mb8">${h(title)}</h3><p id="mk-cd" class="u-m0 u-mb10">${h(text)}</p>${extra}
      <p class="mk-ferr" id="mk-cerr" role="alert"></p><div class="mk-btns"><button type="button" class="btn" id="mk-cgo">${h(label)}</button><button type="button" class="btn ghost" id="mk-cx">تراجع</button></div></div>`);
    s.querySelector("#mk-cx").addEventListener("click", () => closeSheet()); s.querySelector("#mk-ct").focus(); setTimeout(() => { if (document.activeElement === s.querySelector("#mk-cgo")) s.querySelector("#mk-ct")?.focus(); }, 90);
    s.querySelector("#mk-cgo").addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(s); closeSheet(); } catch (er) { b.disabled = false; s.querySelector("#mk-cerr").textContent = errText(er); } });
    return s;
  }

  /* ---------- #/market/orders (buyer / seller / my listings) ---------- */
  const O = { tab: "buyer" };
  const TABS = [["buyer", "مشترياتي"], ["seller", "مبيعاتي"], ["listings", "إعلاناتي"]];
  async function ordersView() {
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page mk3">${subnav("orders")}<h2 id="mk-h" tabindex="-1"><svg class=ix aria-hidden=true><use href=#i-box /></svg> طلباتي في السوق</h2>
      <nav class="mk-quick" aria-label="أدوات السوق"><a href="#/market/sell?tab=orders&amp;sub=offers">${icon("tag")}العروض</a><a href="#/market/saved">${icon("heart")}المفضلة</a><a href="#/market/sell?tab=store">${icon("bag")}متجري</a><a href="#/market/assist">${icon("sparkle")}مساعد الشراء</a></nav>
      ${typeof DB !== "undefined" && DB.isAdmin ? `<div class="card mk-demo" id="mk-demo"><b>بيانات تجريبية</b><small class="muted">للمشرف: يعبّي السوق بإعلانات وطلبات تجريبية باسمك، أو يحذفها.</small><div class="mk-btns"><button type="button" class="btn ghost" data-mk-demo="seed">عبّئ السوق</button><button type="button" class="btn ghost" data-mk-demo="clear">احذف التجريبية</button></div></div>` : ""}
      <a class="mk-adv-entry" href="#/market/sell?tab=growth"><span class="mk-adv-ic" aria-hidden="true">${icon("sparkle")}</span><span><b>مستشار المتجر</b><small>لخّص تقييماتك، اكتب ردودك، واعرف وش ينباع ووش يحتاج تحسين</small></span></a>
      <div class="mk-tabs seg" role="tablist" aria-label="أقسام الطلبات">${TABS.map(([k, l]) => `<button type="button" role="tab" id="mk-tab-${k}" aria-controls="mk-panel" aria-selected="${O.tab === k}" tabindex="${O.tab === k ? 0 : -1}" data-mk-tab="${k}">${l}</button>`).join("")}</div>
      <div id="mk-panel" role="tabpanel" aria-labelledby="mk-tab-${O.tab}" tabindex="0"></div></div>`;
    focusH();
    const tabs = [...v.querySelectorAll("[data-mk-tab]")], panel = v.querySelector("#mk-panel");
    v.querySelectorAll("[data-mk-demo]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; try { const r = await api("POST", "/api/admin/market/demo", { action: b.dataset.mkDemo }); toast(b.dataset.mkDemo === "seed" ? `أُضيفت ${cnt(r.listings)} إعلانات و${cnt(r.orders)} طلباً تجريبياً` : "حُذفت البيانات التجريبية"); fill(); } catch (e) { toast(errText(e)); } b.disabled = false; }));
    const pick = (k, focus) => { O.tab = k; tabs.forEach(t => { const on = t.dataset.mkTab === k; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }); panel.setAttribute("aria-labelledby", "mk-tab-" + k); fill(); };
    tabs.forEach((t, i) => { t.addEventListener("click", () => pick(t.dataset.mkTab)); t.addEventListener("keydown", (e) => { const rtl = document.documentElement.dir !== "ltr", d = e.key === "ArrowLeft" ? (rtl ? 1 : -1) : e.key === "ArrowRight" ? (rtl ? -1 : 1) : 0; if (e.key === "Home" || e.key === "End") { e.preventDefault(); pick(tabs[e.key === "Home" ? 0 : tabs.length - 1].dataset.mkTab, true); } else if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length].dataset.mkTab, true); } }); });
    let seq = 0;
    const fill = async () => {
      const my = ++seq, k = O.tab; panel.setAttribute("aria-busy", "true"); panel.innerHTML = `<div class="skel"></div>`;
      let rows; try { rows = list(await api("GET", k === "listings" ? "/api/me/market/listings" : `/api/me/market/orders?role=${k}`), "items", "orders", "listings"); } catch (e) { if (my === seq && live(token)) { panel.removeAttribute("aria-busy"); panel.innerHTML = errBox(e); } return; }
      if (my !== seq || !live(token)) return;
      panel.removeAttribute("aria-busy");
      if (k === "listings") {
        panel.innerHTML = rows.length ? `<ul class="card mk-list">${rows.map(L => { const im = imgOf(L), src = safeUrl(im?.thumb || im?.url); return `<li class="mk-row" data-mk-l="${h(L.id)}">${src ? `<img class="mk-th" src="${h(src)}" alt="" loading="lazy">` : `<span class="mk-th" aria-hidden="true"></span>`}<div class="grow">${L.status === "removed" ? `<b>${h(L.title)}</b>` : `<a href="#/market/item/${enc(L.id)}">${h(L.title)}</a>`}<div class="u-t-sm muted">${pi(L.price)}${L.quantity != null ? ` · المتوفر ${cnt(L.quantity)}` : ""}${L.views != null ? ` · ${cnt(L.views)} مشاهدة` : ""}</div></div>
          <div class="mk-side">${chip(LST, L.status)}${L.status !== "removed" ? `<a class="u-t-sm muted" href="#/market/edit/${enc(L.id)}" aria-label="تعديل ${h(L.title)}">تعديل</a>` : ""}</div></li>`; }).join("")}</ul>`
          : `<div class="empty mk-empty mk4-none"><span class="empty-t">لم تنشر أي إعلان بعد</span><span class="empty-x">منتج ملموس أو ملف رقمي، يوصل لمجتمعك بدقائق.</span><a class="btn" href="#/market/new">أضف منتجاً</a></div>`;
        return;
      }
      panel.innerHTML = rows.length ? `<ul class="card mk-list">${rows.map(o => { const L = o.listing || {}, im = imgOf(L), src = safeUrl(im?.thumb || im?.url), other = k === "buyer" ? o.seller : o.buyer; return `<li class="mk-row" data-mk-o="${h(o.id)}">${src ? `<img class="mk-th" src="${h(src)}" alt="" loading="lazy">` : `<span class="mk-th" aria-hidden="true"></span>`}<div class="grow"><a href="#/market/orders/${enc(o.id)}">${h(L.title || o.title || "طلب")}</a>
          <div class="u-t-sm muted mk4-meta">${pi(o.total)}${o.qty > 1 ? ` · ${cnt(o.qty)} قطع` : ""}${other?.handle ? ` · ${k === "buyer" ? "البائع" : "المشتري"} <bdi dir="ltr">@${h(other.handle)}</bdi>` : ""}</div><div class="mk4-st">${chip(OST, o.status)}<span class="u-t-xs muted">${h(day(o.createdAt))}</span></div></div></li>`; }).join("")}</ul>`
        : k === "buyer" ? `<div class="empty mk-empty mk4-none"><span class="empty-t">ما اشتريت شي من السوق بعد</span><span class="empty-x">كل طلب يوصلك هنا مع حالته خطوة بخطوة، ومبلغك محفوظ بالضمان حتى تستلم.</span><a class="btn" href="#/market">تصفّح السوق</a></div>`
        : `<div class="empty mk-empty mk4-none"><span class="empty-t">لا مبيعات بعد</span><span class="empty-x">شارك متجرك في مجتمعاتك عشان يوصلك أول طلب.</span><a class="btn" href="#/market/sell">افتح لوحة البائع</a></div>`;
    };
    fill();
  }

  /* ---------- #/market/orders/:id ---------- */
  const STEPS = [["pending_payment", "الدفع"], ["paid_held", "في الضمان"], ["shipped", "الشحن"], ["delivered", "التسليم"], ["completed", "مكتمل"]];
  const TLX = { ...Object.fromEntries(Object.entries(OST).map(([k, [l]]) => [k, l])), created: "أُنشئ الطلب", paid: "تم الدفع وحُجز المبلغ", review: "أُضيف تقييم", dispute: "فُتح نزاع", dispute_opened: "فُتح نزاع", dispute_resolved: "حُسم النزاع", released: "حُرّر المبلغ للبائع" };
  function actionsFor(o, role) {
    if (Array.isArray(o.actions)) return o.actions;
    const s = o.status, a = [];
    if (role === "seller") { if (s === "paid_held") a.push("ship", "deliver"); if (s === "shipped") a.push("deliver"); if (s === "pending_payment" || s === "paid_held") a.push("cancel"); }
    if (role === "buyer") { if (s === "shipped" || s === "delivered") a.push("confirm"); if (s === "pending_payment") a.push("cancel"); if (["paid_held", "shipped", "delivered"].includes(s) && !o.dispute && !o.disputeId) a.push("dispute"); if (s === "completed" && !o.review && !o.reviewId) a.push("review"); }
    return a;
  }
  const ACT = { ship: ["تم الشحن", "تأكيد الشحن؟", "سيُبلَّغ المشتري أن الطلب في الطريق."], deliver: ["تم التسليم", "تأكيد التسليم؟", "سيُبلَّغ المشتري، ويُحرَّر المبلغ تلقائياً بعد 7 أيام إن لم يؤكد أو يفتح نزاعاً."],
    confirm: ["استلمت الطلب", "تأكيد الاستلام؟", "سيُحرَّر المبلغ المحجوز للبائع نهائياً. أكّد فقط إذا وصلك الطلب كما وُصف."], cancel: ["إلغاء الطلب", "إلغاء الطلب؟", "يُلغى الطلب، وإن كان مدفوعاً يُعاد المبلغ المحجوز للمشتري."] };
  async function orderView(id) {
    const v = view, token = begin(), m0p = m0w();
    v.innerHTML = `<div class="wrap mk-page mk3 mk4-od" aria-busy="true">${back("#/market/orders", "طلباتي")}<div class="mk0-osk" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>`; // v2.203 M0: kit skeleton (title, status card, shipment, item)
    let o; try { const r = await api("GET", `/api/market/orders/${enc(id)}`); o = r?.order || r; } catch (e) { if (live(token)) { v.innerHTML = `<div class="wrap mk-page">${back("#/market/orders", "طلباتي")}<h2 id="mk-h" tabindex="-1">الطلب</h2>${e?.status === 404 || e?.status === 403 ? `<div class="empty mk-empty">هذا الطلب غير موجود أو ليس لك.</div>` : errBox(e)}</div>`; focusH(); } return; }
    await m0p; if (!live(token)) return;
    const me = meId(), buyerId = o.buyer?.id || o.buyerId, sellerId = o.seller?.id || o.sellerId;
    const role = o.role || (buyerId === me ? "buyer" : sellerId === me ? "seller" : DB.isAdmin ? "admin" : "");
    const L = o.listing || {}, im = imgOf(L), src = safeUrl(im?.thumb || im?.url), E = o.escrow || {}, acts = actionsFor(o, role);
    const si = STEPS.findIndex(([k]) => k === o.status), ended = ["cancelled", "refunded", "disputed"].includes(o.status);
    const tl = list(o.timeline);
    const other = role === "buyer" ? o.seller : o.buyer, cid = o.conversationId;
    const NEXT = { buyer: { pending_payment: "أكمل الدفع عشان يبدأ البائع تجهيز طلبك.", paid_held: "مبلغك محفوظ بالضمان، البائع يجهّز طلبك للشحن.", shipped: "طلبك في الطريق. أكّد الاستلام أول ما يوصلك.", delivered: "وصل طلبك؟ أكّد الاستلام، أو افتح نزاعاً إن فيه مشكلة.", completed: "اكتمل الطلب. قيّم البائع عشان تساعد غيرك." },
      seller: { pending_payment: "بانتظار دفع المشتري.", paid_held: "المبلغ محجوز بالضمان. اشحن الطلب وأضف رقم التتبع.", shipped: "الطلب في الطريق. بلّغ بالتسليم إذا وصل.", delivered: "بانتظار تأكيد المشتري، أو التحرير التلقائي بعد ٧ أيام.", completed: "اكتمل الطلب وحُرّر المبلغ لك." } }[role]?.[o.status];
    v.innerHTML = `<div class="wrap mk-page mk3 mk4-od" data-mk-order="${h(o.id)}">${back("#/market/orders", "طلباتي")}<h2 id="mk-h" tabindex="-1">طلب: ${h(L.title || "")}</h2>
      <section class="card mk-row mk4-oh">${src ? `<img class="mk-th" src="${h(src)}" alt="">` : ""}<div class="grow">${L.id ? `<a href="#/market/item/${enc(L.id)}">${h(L.title || "الإعلان")}</a>` : `<b>${h(L.title || "")}</b>`}
        <div class="u-t-sm muted">${cnt(o.qty || 1)} × ${pi(o.unitPrice ?? L.price)} = <b>${pi(o.total)}</b></div>
        <div class="u-t-sm muted">${role === "buyer" ? "البائع" : role === "seller" ? "المشتري" : "الطرفان"}: ${role === "admin" ? `<bdi dir="ltr">@${h(o.buyer?.handle || "؟")}</bdi> ← <bdi dir="ltr">@${h(o.seller?.handle || "؟")}</bdi>` : other?.handle ? `<a href="#/${role === "buyer" ? "market/seller" : "u"}/${enc(other.handle)}"><bdi dir="ltr">@${h(other.handle)}</bdi></a>` : "—"}</div></div><div class="mk-side">${chip(OST, o.status)}</div></section>
      ${ended ? "" : `<ol class="mk-steps" aria-label="مراحل الطلب">${STEPS.map(([k, l], i) => `<li class="${i < si || (i === si && k === "completed") ? "done" : ""}"${i === si && k !== "completed" ? ' aria-current="step"' : ""}>${l}</li>`).join("")}</ol>`}${NEXT && !ended ? `<p class="mk4-next" role="note">${icon("info")}<span>${h(NEXT)}</span></p>` : ""}
      <section class="card mk-escrow ${h(E.state || "")}" aria-labelledby="mk-esc"><h3 id="mk-esc" class="u-m0 u-mb6 u-t-lg"><svg class=ix aria-hidden=true><use href=#i-lock /></svg> الضمان</h3>
        <p class="u-m0">${E.state ? h(EST[E.state] || E.state) : o.status === "pending_payment" ? "لم يُدفع بعد." : "—"}${E.amount != null ? ` · ${pi(E.amount ?? E.held)}` : ""}</p>
        ${E.state === "split" && (E.buyerAmount != null || E.sellerAmount != null) ? `<p class="u-m0 u-mt4 u-t-sm muted">للمشتري ${pi(E.buyerAmount)} · للبائع ${pi(E.sellerAmount)}</p>` : ""}
        ${o.status === "delivered" ? `<p class="u-m0 u-mt4 u-t-sm muted">يُحرَّر تلقائياً للبائع ${o.autoReleaseAt ? `في ${h(day(o.autoReleaseAt))}` : "بعد 7 أيام من التسليم"} ما لم يُفتح نزاع.</p>` : ""}</section>
      <div class="mk-btns" id="mk-acts">${acts.filter(a => ACT[a]).map(a => `<button type="button" class="btn${a === "cancel" ? " ghost" : ""}" data-mk-act="${a}">${ACT[a][0]}</button>`).join("")}
        ${cid ? `<a class="btn ghost" href="#/chat/${enc(cid)}" id="mk-chat"><svg class=ix aria-hidden=true><use href=#i-comment /></svg> محادثة الطلب</a>` : ""}${acts.includes("dispute") ? `<button type="button" class="btn ghost" id="mk-disp"><svg class=ix aria-hidden=true><use href=#i-alert /></svg> فتح نزاع</button>` : ""}</div>
      ${acts.includes("review") ? reviewForm() : o.review ? `<section class="card"><h3 class="u-m0 u-mb6 u-t-lg">تقييمك</h3>${stars(o.review.rating)}<p class="u-m0 u-mt6">${h(o.review.text || "")}</p></section>` : ""}
      <div id="mk-dsp"></div>
      <section class="card"><h3 class="u-m0 u-mb8 u-t-lg">سجل الطلب</h3>${tl.length ? `<ol class="mk-tl">${tl.map(t => `<li><b>${h(TLX[t.status || t.event || t.type] || t.label || t.status || t.event || "")}</b> <span class="u-t-xs muted">${h(day(t.at || t.createdAt))}</span>${t.note || t.text ? `<div class="u-t-sm muted">${h(t.note || t.text)}</div>` : ""}</li>`).join("")}</ol>` : `<p class="u-m0 muted">أُنشئ ${h(day(o.createdAt))}</p>`}</section></div>`;
    focusH();
    const reload = () => orderView(id).then(() => v.querySelector("#mk-h")?.focus());
    v.querySelectorAll("[data-mk-act]").forEach(b => b.addEventListener("click", () => { const a = b.dataset.mkAct, [label, t, d] = ACT[a]; confirmSheet(t, d, label, async () => { await api("POST", `/api/market/orders/${enc(id)}/${a}`); const m = { ship: "سُجّل الشحن", deliver: "سُجّل التسليم", confirm: "تم تأكيد الاستلام وحُرّر المبلغ للبائع", cancel: "أُلغي الطلب" }[a]; toast(m); say(m); setTimeout(reload, 0); }); }));
    v.querySelector("#mk-disp")?.addEventListener("click", () => disputeSheet(id, reload));
    window.MPMarketM0?.order(v, o, role, { live: () => live(token) }); // v2.203 «السوق M0»
    window.MPMarketPlus?.order(v, o, role, { reload, live: () => live(token) });
    window.MPMarketV5?.order(v, o, role); // v2.201: variant, shipping address, photos on the review
    v6((x) => x.order(v, o, role, { reload, live: () => live(token) })); // v2.202: timeline, «بدأت التجهيز», chat, return, reorder, invoice
    window.MPM55?.order(v, o, role, { reload, live: () => live(token) }); // v2.212 «M5-5»: order history, ship sheet, status notes
    const rf = v.querySelector("#mk-rf");
    rf?.addEventListener("submit", async (e) => {
      e.preventDefault(); const rating = Number(rf.querySelector("input[name=mk-rating]:checked")?.value || 0), text = rf.querySelector("#mk-rtext").value.trim(), err = rf.querySelector("#mk-rerr");
      if (!rating) { err.textContent = "اختر عدد النجوم من 1 إلى 5."; return rf.querySelector("input[name=mk-rating]").focus(); }
      if (text.length > 1000) { err.textContent = "التقييم أطول من 1000 حرف."; return; }
      const b = rf.querySelector("button[type=submit]"); b.disabled = true;
      try { const rr = await api("POST", `/api/market/orders/${enc(id)}/review`, { rating, text }); await window.MPMarketV5?.reviewPhotos(rf, rr); toast("شكراً، نُشر تقييمك"); say("نُشر تقييمك"); reload(); } catch (er) { b.disabled = false; err.textContent = errText(er); }
    });
    const did = o.dispute?.id || o.disputeId; if (did) disputePanel(v.querySelector("#mk-dsp"), did, role, token);
  }
  const reviewForm = () => `<form class="card" id="mk-rf" novalidate><h3 class="u-m0 u-mb4 u-t-lg">قيّم البائع</h3>
    <fieldset class="mk-rate"><legend>التقييم</legend><div class="mk-rs">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="mk-rating" id="mk-r${n}" value="${n}"><label for="mk-r${n}" title="${cnt(n)} من 5"><span aria-hidden="true">★</span><span class="mk-sr">${cnt(n)} ${n === 1 ? "نجمة" : "نجوم"}</span></label>`).join("")}</div></fieldset>
    <label class="mk-f"><span>رأيك (اختياري، حتى 1000 حرف)</span><textarea id="mk-rtext" maxlength="1000"></textarea></label><p class="mk-ferr" id="mk-rerr" role="alert"></p><button type="submit" class="btn">نشر التقييم</button></form>`;

  /* ---------- disputes ---------- */
  function disputeSheet(orderId, done) {
    const ev = [];
    const s = sheet(`<div class="mk-sheet" role="dialog" aria-modal="true" aria-labelledby="mk-dt"><h3 id="mk-dt" tabindex="-1" class="u-m0 u-mt4 u-mb8"><svg class=ix aria-hidden=true><use href=#i-alert /></svg> فتح نزاع</h3>
      <form id="mk-df" novalidate><p class="u-t-sm u-m0 u-mb8 muted">يبقى المبلغ محجوزاً حتى تراجع الإدارة النزاع وتقرر: إعادة المبلغ، أو تحريره للبائع، أو تقسيمه.</p>
      <fieldset class="u-b0 u-p0 mk-f"><legend>السبب</legend>${Object.entries(REASON).map(([k, l], i) => `<label class="mk-radio"><input type="radio" name="mk-dr" value="${k}"${i ? "" : " checked"}> ${l}</label>`).join("")}</fieldset>
      <label class="mk-f"><span>اشرح المشكلة</span><textarea id="mk-dtext" maxlength="2000" aria-describedby="mk-derr"></textarea></label>
      <div class="mk-f"><span>أدلة (صور، حتى 4)</span><ul class="u-lsn u-p0 mk-ev" id="mk-dev"></ul><label class="btn ghost mk-add"><input type="file" id="mk-dfile" accept="image/*" multiple><span aria-hidden="true"><svg class=ix aria-hidden=true><use href=#i-link /></svg></span> إرفاق صور</label></div>
      <p class="mk-ferr" id="mk-derr" role="alert"></p>
      <div class="mk-btns"><button type="submit" class="btn" id="mk-dgo">إرسال النزاع</button><button type="button" class="btn ghost" id="mk-dx">تراجع</button></div></form></div>`);
    const $s = (q) => s.querySelector(q);
    $s("#mk-dx").addEventListener("click", () => closeSheet()); $s("#mk-dt").focus();
    const draw = () => { $s("#mk-dev").innerHTML = ev.map((m, i) => `<li><span><img src="${h(safeUrl(m.url))}" alt="دليل ${cnt(i + 1)}"></span></li>`).join(""); };
    $s("#mk-dfile").addEventListener("change", async (e) => {
      const files = [...e.target.files].filter(f => /^image\//.test(f.type)).slice(0, 4 - ev.length); e.target.value = "";
      for (const f of files) { try { const m = (await api("POST", "/api/media", null, f)).media; ev.push({ id: m.id, url: m.thumb || m.url }); draw(); } catch (er) { $s("#mk-derr").textContent = errText(er); } }
    });
    $s("#mk-df").addEventListener("submit", async (e) => {
      e.preventDefault(); const reason = $s("input[name=mk-dr]:checked").value, text = $s("#mk-dtext").value.trim();
      if (text.length < 10) { $s("#mk-derr").textContent = "اشرح المشكلة في 10 أحرف على الأقل."; return $s("#mk-dtext").focus(); }
      const b = $s("#mk-dgo"); b.disabled = true;
      try { await api("POST", `/api/market/orders/${enc(orderId)}/dispute`, { reason, text, ...(ev.length ? { evidence: ev.map(x => x.id) } : {}) }); closeSheet(); toast("فُتح النزاع، ستراجعه الإدارة"); say("فُتح النزاع"); done?.(); }
      catch (er) { b.disabled = false; $s("#mk-derr").textContent = errText(er); }
    });
  }
  async function disputePanel(box, did, role, token) {
    if (!box) return;
    box.innerHTML = `<div class="skel"></div>`;
    let d; try { const r = await api("GET", `/api/market/disputes/${enc(did)}`); d = r?.dispute || r; } catch (e) { if (live(token)) box.innerHTML = errBox(e); return; }
    if (!live(token)) return;
    const msgs = list(d.messages), evid = list(d.evidence).map(x => (typeof x === "string" ? { id: x } : x));
    box.innerHTML = `<section class="card mk-note" aria-labelledby="mk-dh"><h3 id="mk-dh" class="u-m0 u-mb6 u-t-lg"><svg class=ix aria-hidden=true><use href=#i-alert /></svg> النزاع · ${d.status === "resolved" ? `حُسم: ${h(RES[d.resolution] || d.resolution || "")}` : d.status === "seller_responded" ? "ردّ البائع" : "مفتوح"}</h3>
      <p class="u-m0 u-mb4"><b>${h(REASON[d.reason] || d.reason || "")}</b>${d.openedBy?.handle ? ` <span class="muted">— @${h(d.openedBy.handle)}</span>` : ""}</p>${d.text ? `<p class="u-m0 u-mb6 mk-desc">${h(d.text)}</p>` : ""}
      ${evid.length ? `<div class="mk-ev" aria-label="الأدلة">${evid.map((x, i) => safeUrl(x.url) ? `<a href="${h(safeUrl(x.url))}" target="_blank" rel="noopener"><img src="${h(safeUrl(x.thumb || x.url))}" alt="دليل ${cnt(i + 1)}" loading="lazy"></a>` : "").join("")}</div>` : ""}
      ${d.status === "resolved" && d.resolution === "split" && d.buyerAmount != null ? `<p class="u-t-sm muted">أُعيد للمشتري ${pi(d.buyerAmount)}</p>` : ""}
      <ul class="mk-msgs" aria-label="رسائل النزاع">${msgs.map(m => `<li class="${m.admin || m.role === "admin" || m.role === "staff" ? "adm" : ""}"><b>${m.admin || m.role === "admin" || m.role === "staff" ? "الإدارة" : "@" + h(m.author?.handle || m.by || "؟")}</b> <span class="u-t-xs muted">${h(day(m.at || m.createdAt))}</span><div>${h(m.text)}</div></li>`).join("")}</ul>
      ${d.status !== "resolved" ? `<form id="mk-dmf" novalidate><label class="mk-f"><span>أضف رداً أو توضيحاً</span><textarea id="mk-dm" maxlength="2000" class="u-mh70"></textarea></label><p class="mk-ferr" id="mk-dmerr" role="alert"></p><button class="btn ghost" type="submit">إرسال</button></form>` : ""}</section>`;
    const f = box.querySelector("#mk-dmf");
    f?.addEventListener("submit", async (e) => { e.preventDefault(); const t = f.querySelector("#mk-dm").value.trim(); if (!t) { f.querySelector("#mk-dmerr").textContent = "اكتب رسالتك أولاً."; return; } const b = f.querySelector("button"); b.disabled = true; try { await api("POST", `/api/market/disputes/${enc(did)}/messages`, { text: t }); toast("أُرسلت الرسالة"); disputePanel(box, did, role, token); } catch (er) { b.disabled = false; f.querySelector("#mk-dmerr").textContent = errText(er); } });
  }

  /* ---------- #/market/seller/:handle ---------- */
  async function sellerView(handle) {
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<div class="skel"></div></div>`;
    let d; try { d = await api("GET", `/api/market/sellers/${enc(handle)}`); } catch (e) { if (live(token)) { v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<h2 id="mk-h" tabindex="-1">@${h(handle)}</h2>${e?.status === 404 ? `<div class="empty mk-empty">لا يوجد بائع بهذا الاسم.</div>` : errBox(e)}</div>`; focusH(); } return; }
    if (!live(token)) return;
    const sel = d.seller || d.profile || d.user || {}, r = sel.rating || d.rating || {}, mine = (sel.id && sel.id === meId()) || sel.handle === meHandle();
    let reviews = Array.isArray(d.reviews) ? d.reviews : list(d.reviews || d, "items", "reviews"), next = d.reviews?.next || d.next || null;
    const dist = r.distribution || r.dist || sel.distribution;
    const revHtml = (x) => `<li class="mk-rev" data-mk-rev="${h(x.id)}"><div>${stars(x.rating)} <b>${h(x.buyer?.name || x.buyer?.handle || x.author?.handle || "مشترٍ")}</b> <span class="u-t-xs muted">${h(day(x.createdAt || x.at))}</span>${x.listing?.title ? ` <span class="u-t-xs muted">· ${h(x.listing.title)}</span>` : ""}</div>
      ${x.text ? `<p>${h(x.text)}</p>` : ""}${x.reply ? `<div class="mk-reply"><b>رد البائع:</b> ${h(typeof x.reply === "string" ? x.reply : x.reply.text)}</div>` : mine ? `<button type="button" class="u-mt6 btn ghost" data-mk-reply="${h(x.id)}" aria-label="الرد على تقييم ${h(x.buyer?.handle || "")}">ردّ</button>` : ""}</li>`;
    v.innerHTML = `<div class="wrap mk-page">${back("#/market", "السوق")}<section class="card"><div class="mk-seller">${avatar(sel)}<div class="grow"><h2 id="mk-h" tabindex="-1" class="u-m0 u-t-xl">${h(sel.name || handle)}</h2><span class="muted">@${h(sel.handle || handle)}</span></div><a class="btn ghost" href="#/u/${enc(sel.handle || handle)}">الملف الشخصي</a></div>
      <div class="u-mt12 mk-sum"><span class="big">${r.count ? h(Number(r.avg || 0).toLocaleString("ar-EG", { maximumFractionDigits: 1 })) : "—"}</span><div>${stars(r.avg, r.count || 0)}<div class="u-t-sm muted">${cnt(r.count)} تقييم · ${cnt(sel.sales ?? d.sales)} عملية بيع</div></div></div>
      ${dist && r.count ? `<ul class="u-lsn u-p0 u-m0 u-mt10" aria-label="توزيع التقييمات">${[5, 4, 3, 2, 1].map(n => { const c = Number(dist[n] || 0), w = r.count ? Math.round((c / r.count) * 100) : 0; return `<li class="u-dflex u-aic u-g8 u-t-xs"><span>${cnt(n)}★</span><span style="flex:1;height:6px;border-radius:3px;background:var(--bg-2);overflow:hidden" aria-hidden="true"><span style="display:block;height:100%;width:${w}%;background:#f5a524"></span></span><span class="mk-sr">${cnt(n)} نجوم:</span><span>${cnt(c)}</span></li>`; }).join("")}</ul>` : ""}</section>
      ${list(d.listings).length ? `<h3 class="u-t-lg">إعلانات البائع</h3><ul class="mk-grid f-grid">${list(d.listings).map(card).join("")}</ul>` : ""}
      <h3 class="u-t-lg">التقييمات</h3><div class="card" style="padding:4px 14px">${reviews.length ? `<ul class="u-lsn u-m0 u-p0" id="mk-revs">${reviews.map(revHtml).join("")}</ul>` : `<p class="muted">لا تقييمات بعد.</p>`}</div>
      <div class="mk-more" id="mk-rmore">${next ? `<button type="button" class="btn ghost" id="mk-rm">تقييمات أقدم</button>` : ""}</div></div>`;
    focusH();
    const bindReplies = () => v.querySelectorAll("[data-mk-reply]").forEach(b => { if (b._mk) return; b._mk = 1; b.addEventListener("click", () => {
      const li = b.closest("[data-mk-rev]"), rid = b.dataset.mkReply; b.remove();
      li.insertAdjacentHTML("beforeend", `<form class="mk-rpf" novalidate><label class="mk-f"><span>ردّك على التقييم</span><textarea maxlength="1000" class="u-mh70"></textarea></label><p class="mk-ferr" role="alert"></p><div class="mk-btns"><button type="submit" class="btn">نشر الرد</button></div></form>`);
      const f = li.querySelector(".mk-rpf"), ta = f.querySelector("textarea"); ta.focus();
      f.addEventListener("submit", async (e) => { e.preventDefault(); const t = ta.value.trim(); if (!t) { f.querySelector(".mk-ferr").textContent = "اكتب ردك أولاً."; return; } const sb = f.querySelector("button"); sb.disabled = true;
        try { await api("POST", `/api/market/reviews/${enc(rid)}/reply`, { text: t }); f.outerHTML = `<div class="mk-reply" tabindex="-1"><b>رد البائع:</b> ${h(t)}</div>`; li.querySelector(".mk-reply").focus(); toast("نُشر ردك"); } catch (er) { sb.disabled = false; f.querySelector(".mk-ferr").textContent = errText(er); } });
    }); });
    bindReplies();
    const more = async () => { const b = v.querySelector("#mk-rm"); if (!b) return; b.disabled = true; try { const r2 = await api("GET", `/api/market/sellers/${enc(handle)}?cursor=${enc(next)}`), add = Array.isArray(r2.reviews) ? r2.reviews : list(r2.reviews || r2, "items", "reviews"); next = r2.reviews?.next || r2.next || null; reviews = reviews.concat(add); v.querySelector("#mk-revs")?.insertAdjacentHTML("beforeend", add.map(revHtml).join("")); bindReplies(); v.querySelector("#mk-rmore").innerHTML = next ? `<button type="button" class="btn ghost" id="mk-rm">تقييمات أقدم</button>` : ""; v.querySelector("#mk-rm")?.addEventListener("click", more); say(`حُمّل ${cnt(add.length)} تقييماً`); } catch (e) { b.disabled = false; toast(errText(e)); } };
    v.querySelector("#mk-rm")?.addEventListener("click", more);
    window.MPMarketPlus?.seller(v, sel, mine, { live: () => live(token) });
  }

  /* ---------- #/admin/market/disputes ---------- */
  async function adminDisputes() {
    if (!DB.isAdmin) return Views.notFound();
    const v = view, token = begin();
    v.innerHTML = `<div class="wrap mk-page">${back("#/admin", "الإدارة")}<h2 id="mk-h" tabindex="-1"><svg class=ix aria-hidden=true><use href=#i-shield /></svg> نزاعات السوق</h2>${window.MPMarketV5 ? `<nav class="mk5-atabs"><a href="#/admin/market/disputes" aria-current="page">نزاعات السوق</a><a href="#/admin/market/banners">البانرات</a><a href="#/admin/market/returns">الاسترجاع</a></nav>` : ""}<div id="mk-aq" aria-busy="true"><div class="skel"></div></div></div>`;
    focusH();
    const load = async () => {
      const box = v.querySelector("#mk-aq"); if (!box) return;
      let rows; try { rows = list(await api("GET", "/api/admin/market/disputes"), "items", "disputes"); } catch (e) { if (live(token) && box.isConnected) { box.removeAttribute("aria-busy"); box.innerHTML = errBox(e); } return; }
      if (!live(token) || !box.isConnected) return;
      box.removeAttribute("aria-busy");
      const open = rows.filter(d => d.status !== "resolved");
      box.innerHTML = open.length ? `<ul class="card mk-list">${open.map(d => { const o = d.order || {}, L = o.listing || d.listing || { title: d.title || o.title }, total = Number(o.total ?? d.total ?? d.amount), ev = list(d.evidence).map(x => (typeof x === "string" ? { id: x } : x)); return `<li class="mk-row" data-mk-d="${h(d.id)}" data-total="${h(total)}"><div class="grow" style="white-space:normal">
        <b>${h(REASON[d.reason] || d.reason || "")}</b> · ${pi(total)} ${d.status === "seller_responded" ? chip({ x: ["ردّ البائع", "info"] }, "x") : chip({ x: ["مفتوح", "bad"] }, "x")}
        <div class="u-t-sm muted">${o.id || d.orderId ? `<a href="#/market/orders/${enc(o.id || d.orderId)}">${h(L.title || "الطلب")}</a> · ` : ""}المشتري @${h(d.buyer?.handle || o.buyer?.handle || "؟")} · البائع @${h(d.seller?.handle || o.seller?.handle || "؟")} · ${h(day(d.createdAt))}</div>
        ${d.text ? `<p class="u-my6 u-t-md">«${h(d.text)}»</p>` : ""}${ev.length ? `<div class="mk-ev">${ev.map((x, i) => safeUrl(x.url) ? `<a href="${h(safeUrl(x.url))}" target="_blank" rel="noopener"><img src="${h(safeUrl(x.thumb || x.url))}" alt="دليل ${cnt(i + 1)}" loading="lazy"></a>` : "").join("")}</div>` : ""}
        <fieldset class="u-b0 u-p0 mk-f"><legend>القرار</legend>${Object.entries(RES).map(([k, l], i) => `<label class="mk-radio"><input type="radio" name="mk-res-${h(d.id)}" value="${k}"${i ? "" : " checked"}> ${l}</label>`).join("")}</fieldset>
        <label class="mk-f" data-split hidden><span>المبلغ المُعاد للمشتري (Pi)</span><input type="number" data-amt min="0.0000001" max="${h(total)}" step="any" dir="ltr" inputmode="decimal"><p class="mk-hint">والباقي يُحرَّر للبائع. الإجمالي ${h(piTxt(total))}.</p></label>
        <p class="mk-ferr" data-err role="alert"></p><button type="button" class="btn" data-mk-resolve aria-label="تنفيذ القرار في نزاع ${h(L.title || d.id)}">تنفيذ القرار</button></div></li>`; }).join("")}</ul>`
        : `<div class="empty mk-empty">لا نزاعات مفتوحة. ✓</div>`;
      box.querySelectorAll("[data-mk-d]").forEach(li => {
        const sp = li.querySelector("[data-split]");
        li.querySelectorAll("input[type=radio]").forEach(r => r.addEventListener("change", () => { sp.hidden = li.querySelector("input[type=radio]:checked").value !== "split"; }));
        li.querySelector("[data-mk-resolve]").addEventListener("click", async (e) => {
          const b = e.currentTarget, resolution = li.querySelector("input[type=radio]:checked").value, total = Number(li.dataset.total), err = li.querySelector("[data-err]"), body = { resolution };
          if (resolution === "split") { const a = Number(li.querySelector("[data-amt]").value); if (!(a > 0) || !(a < total)) { err.textContent = `المبلغ يجب أن يكون أكبر من 0 وأقل من ${piTxt(total)}.`; return li.querySelector("[data-amt]").focus(); } body.buyerAmount = a; }
          err.textContent = ""; b.disabled = true;
          try { await api("POST", `/api/admin/market/disputes/${enc(li.dataset.mkD)}/resolve`, body); const m = `حُسم النزاع: ${RES[resolution]}`; toast(m); say(m); await load(); v.querySelector("#mk-h")?.focus(); }
          catch (er) { b.disabled = false; err.textContent = errText(er); }
        });
      });
    };
    load();
  }

  /* ---------- v2.195 «مستشار المتجر» (AI on the seller's own AI Core connection) ---------- */
  const advErr = (e) => e?.code === "no_connection" ? `اربط مزوّد ذكاء أولاً من <a href="#/aihub">مركز الذكاء</a> وارجع.` : e?.code === "plus_required" ? `مستشار المتجر يحتاج اشتراك بلس. <a href="#/membership">التفاصيل</a>` : e?.code === "vault_not_configured" ? "الذكاء غير مفعّل على الخادم حالياً." : h(errText(e));
  const adv = (path, body) => api("POST", "/api/market/advisor/" + path, body || {});
  const copyTxt = async (t) => { try { await navigator.clipboard.writeText(t); toast("نُسخ"); } catch { toast("تعذّر النسخ"); } };
  const busyBtn = (b, on) => { if (!b) return; b.disabled = on; b.setAttribute("aria-busy", String(on)); if (on) { b._t = b.innerHTML; b.innerHTML = `${icon("sparkle")} يفكّر…`; } else if (b._t) b.innerHTML = b._t; };
  const ADV_BTNS = [["write", "pen", "اكتب الوصف"], ["titles", "sparkle", "اقترح عناوين"], ["tags", "tag", "الفئة والوسوم"], ["translate", "globe", "ترجم للإنجليزية"], ["check", "shield", "افحص قبل النشر"]];
  const advCard = () => `<section class="mk-adv" aria-labelledby="mk-adv-h"><div class="mk-adv-hd"><span class="mk-adv-ic" aria-hidden="true">${icon("sparkle")}</span><div><b id="mk-adv-h">مستشار المتجر</b><small class="muted">اكتب كلمتين في العنوان، وخلّ المستشار يكمّل عنك. أنت تراجع وتقرر.</small></div></div>
    <div class="mk-adv-btns">${ADV_BTNS.map(([k, ic, l]) => `<button type="button" class="btn ghost sm" data-adv="${k}">${icon(ic)} ${l}</button>`).join("")}</div><div class="mk-adv-out" id="mk-adv-out" aria-live="polite"></div></section>`;
  const RISKY = /(\+?\d[\d\s-]{8,}\d)|واتس|whats\s?app|تلجرام|تيليجرام|telegram|سناب|snap|تحويل بنكي|حوالة|iban|آيبان|ايبان/i;
  function wireAdvisor(v, $, imgs, id) {
    const out = $("#mk-adv-out"), setVal = (sel, val) => { const el = $(sel); if (!el) return; el.value = val; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
    const fields = () => ({ kind: v.querySelector("input[name=kind]:checked")?.value, title: $("#mk-title").value, description: $("#mk-description").value, category: $("#mk-category").value, condition: $("#mk-condition")?.value });
    const appendDesc = (t) => { const d = $("#mk-description").value.trim(); setVal("#mk-description", (d ? d + "\n\n" : "") + t); toast("أُضيف للوصف"); };
    const card = (label, text, acts) => `<div class="mk-adv-card"><span class="mk-adv-t">${h(label)}</span><p dir="auto">${h(text)}</p><div class="mk-adv-acts">${acts}</div></div>`;
    const btn = (attr, label, ghost = true) => `<button type="button" class="btn ${ghost ? "ghost " : ""}sm" ${attr}>${label}</button>`;
    let last = {};
    const check = () => {
      const f = fields(), svc = f.kind === "service", rows = [
        [f.title.trim().length >= 10, "عنوان واضح (10 أحرف أو أكثر)"],
        [f.description.trim().length >= 80, "وصف كافٍ (80 حرفاً أو أكثر) يذكر الحالة والمواصفات"],
        [imgs.filter(x => x.id).length >= 2, "صورتان أو أكثر، والأولى واضحة كغلاف"],
        [!!f.category, "فئة مختارة"],
        [!!$("#mk-price").value.trim(), "سعر مكتوب"],
        [svc || $("#mk-quantity").value.trim() !== "", "كمية متاحة"],
        [!RISKY.test(f.title + " " + f.description), "لا أرقام تواصل ولا دفع خارج التطبيق (يحميك ويحمي المشتري)"]
      ], ok = rows.filter(r => r[0]).length;
      out.innerHTML = `<div class="mk-adv-card"><span class="mk-adv-t">فحص قبل النشر · ${cnt(ok)} من ${cnt(rows.length)}</span><ul class="mk-chk">${rows.map(([y, l]) => `<li><span class="${y ? "ok" : "no"}" aria-hidden="true">${y ? "✓" : "!"}</span><span>${h(l)}<span class="mk-sr">${y ? " (تم)" : " (ناقص)"}</span></span></li>`).join("")}</ul>${ok === rows.length ? `<p class="u-m0"><b>إعلانك جاهز للنشر.</b></p>` : ""}</div>`;
    };
    v.querySelector(".mk-adv-btns").addEventListener("click", async (e) => {
      const b = e.target.closest("[data-adv]"); if (!b) return;
      const task = b.dataset.adv; if (task === "check") return check();
      busyBtn(b, true);
      try {
        const r = await adv("listing", { task, ...fields() }); last = r;
        if (task === "write") out.innerHTML = [["formal", "رسمي"], ["friendly", "ودّي"], ["short", "مختصر"]].filter(([k]) => r.descriptions?.[k]).map(([k, l]) => card(`وصف ${l}`, r.descriptions[k], btn(`data-use-desc="${k}"`, "استخدمه", false) + btn(`data-copy="${k}"`, "نسخ"))).join("");
        else if (task === "titles") out.innerHTML = (r.titles || []).map((t, i) => card(`عنوان ${cnt(i + 1)}`, t, btn(`data-use-title="${i}"`, "استخدمه", false))).join("") || card("", "ما طلع شيء، جرّب مرة ثانية.", "");
        else if (task === "tags") out.innerHTML = `<div class="mk-adv-card"><span class="mk-adv-t">الفئة المقترحة</span><p>${r.category ? h(CAT[r.category] || r.category) : "—"}</p>${r.category ? btn("data-use-cat", "اعتمد الفئة", false) : ""}
          <span class="mk-adv-t u-mt10" style="display:block">وسوم البحث</span><div class="mk-tags">${(r.tags || []).map(t => `<span dir="auto">#${h(t)}</span>`).join("")}</div>${(r.tags || []).length ? btn("data-use-tags", "أضف الوسوم للوصف") : ""}</div>`;
        else if (task === "translate") out.innerHTML = `<div class="mk-adv-card"><span class="mk-adv-t">English</span><p dir="ltr" lang="en"><b>${h(r.title)}</b>\n${h(r.description)}</p><div class="mk-adv-acts">${btn("data-use-en", "أضف للوصف", false)}${btn("data-copy-en", "نسخ")}</div></div>`;
      } catch (er) { out.innerHTML = `<div class="mk-adv-card" role="alert">${advErr(er)}</div>`; }
      busyBtn(b, false);
    });
    out.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.useDesc) { setVal("#mk-description", last.descriptions[b.dataset.useDesc]); toast("صار هذا وصفك"); $("#mk-description").focus(); }
      else if (b.dataset.copy) copyTxt(last.descriptions[b.dataset.copy]);
      else if (b.dataset.useTitle !== undefined) { setVal("#mk-title", last.titles[Number(b.dataset.useTitle)]); toast("صار هذا عنوانك"); $("#mk-title").focus(); }
      else if (b.hasAttribute("data-use-cat")) { setVal("#mk-category", last.category); toast("اعتُمدت الفئة"); }
      else if (b.hasAttribute("data-use-tags")) appendDesc(last.tags.map(t => "#" + t).join(" "));
      else if (b.hasAttribute("data-use-en")) appendDesc(`— English —\n${last.title}\n${last.description}`);
      else if (b.hasAttribute("data-copy-en")) copyTxt(`${last.title}\n\n${last.description}`);
    });
    const pr = $("#mk-pr-ai");
    const price = async () => {
      const c = $("#mk-category").value; if (!c) { pr.hidden = true; return; }
      try { const r = await api("GET", `/api/market/advisor/pricing?category=${enc(c)}${id ? `&exclude=${enc(id)}` : ""}`); if ($("#mk-category").value !== c) return;
        if (r.count >= 3) { pr.hidden = false; pr.innerHTML = `${icon("chart")} إعلانات مشابهة في السوق (${cnt(r.count)}): غالباً بين ${pi(r.low)} و${pi(r.high)}، والوسط ${pi(r.median)}. السعر قرارك.`; } else pr.hidden = true;
      } catch { pr.hidden = true; }
    };
    $("#mk-category").addEventListener("change", price); price();
  }

  /* v2.197 «انشر في مجتمعاتي»: pick one, several or all of your communities, then the promo goes out as a normal post in each */
  async function shareSheet(listingId, text) {
    if (String(text || "").trim().length < 10) return toast("اكتب نص المنشور أولاً");
    const s = sheet(`<div class="mk-sheet mk-share" role="dialog" aria-modal="true" aria-labelledby="mk-sh-t"><h3 id="mk-sh-t" tabindex="-1" class="u-m0 u-mb6">${icon("share")} انشر في مجتمعاتي</h3>
      <p class="u-t-sm muted u-m0 u-mb10">اختر المجتمعات اللي تبي ينزل فيها المنشور. ينشر باسمك ويمر بقواعد كل مجتمع، وبعضها يحتاج موافقة المشرف.</p>
      <div id="mk-sh-b"><div class="skel"></div></div>
      <div class="mk-btns"><button type="button" class="btn" id="mk-sh-go" disabled>${icon("send")} انشر</button><button type="button" class="btn ghost" id="mk-sh-x">إغلاق</button></div></div>`);
    const $s = (q) => s.querySelector(q), box = $s("#mk-sh-b"), go = $s("#mk-sh-go");
    $s("#mk-sh-x").addEventListener("click", () => closeSheet()); $s("#mk-sh-t").focus();
    let list0; try { list0 = (await api("GET", "/api/market/advisor/share-targets")).communities || []; } catch (e) { box.innerHTML = `<p class="mk-ferr" role="alert">${h(errText(e))}</p>`; return; }
    if (!list0.length) { box.innerHTML = `<div class="empty mk-empty">ما انضممت لأي مجتمع بعد.<br><br><a class="btn" href="#/communities">تصفّح المجتمعات</a></div>`; return; }
    const MAX = 8;
    box.innerHTML = `<label class="mk-sh-all"><input type="checkbox" id="mk-sh-all"> <b>تحديد الكل</b> <span class="muted u-t-xs">(حتى ${cnt(MAX)} في المرة)</span></label>
      <ul class="mk-sh-list" aria-label="مجتمعاتي">${list0.map(c => `<li><label class="mk-sh-c" data-sh="${h(c.id)}"><input type="checkbox" value="${h(c.id)}"><span class="mk-sh-av" aria-hidden="true">${h((c.name || "؟").trim().charAt(0))}</span><span class="grow"><b>${h(c.name)}</b><small>${cnt(c.members)} عضو</small></span><span class="mk-sh-st" aria-live="polite"></span></label></li>`).join("")}</ul>`;
    const boxes = [...box.querySelectorAll(".mk-sh-list input")], all = $s("#mk-sh-all");
    const sync = () => { const n = boxes.filter(x => x.checked).length; go.disabled = !n; go.innerHTML = `${icon("send")} ${n ? `انشر في ${cnt(n)} ${n === 1 ? "مجتمع" : "مجتمعات"}` : "انشر"}`; all.checked = n && n === Math.min(MAX, boxes.length); boxes.forEach(x => { x.disabled = !x.checked && n >= MAX; }); };
    boxes.forEach(x => x.addEventListener("change", sync));
    all.addEventListener("change", () => { boxes.forEach((x, i) => { x.checked = all.checked && i < MAX; }); sync(); if (all.checked && boxes.length > MAX) toast(`حُدّد أول ${cnt(MAX)}، والباقي في المرة الجاية`); });
    go.addEventListener("click", async () => {
      const ids = boxes.filter(x => x.checked).map(x => x.value); if (!ids.length) return;
      busyBtn(go, true);
      try {
        const r = await api("POST", "/api/market/advisor/promo/share", { listingId, text, communities: ids });
        for (const x of r.results || []) { const row = box.querySelector(`[data-sh="${CSS.escape(x.id)}"]`); if (!row) continue; const st = row.querySelector(".mk-sh-st"); row.classList.add(x.ok ? "ok" : "no"); row.querySelector("input").checked = false;
          st.innerHTML = x.ok ? (x.pending ? `<span class="mk-flag warn">بانتظار المشرف</span>` : `<span class="mk-flag star">${icon("check")} نُشر</span>`) : `<span class="mk-flag bad" title="${h(x.error)}">${h(x.error)}</span>`; }
        toast(r.sent ? `نُشر في ${cnt(r.sent)} من ${cnt(ids.length)}` : "ما انتشر في أي مجتمع"); say(`نُشر في ${cnt(r.sent)} مجتمع`);
      } catch (e) { toast(errText(e)); }
      busyBtn(go, false); sync();
    });
    sync();
  }

  const AV = { tab: "customers" };
  const FLAG = { seen_not_sold: ["يُشاف وما ينباع", "warn"], few_images: ["صور قليلة", "warn"], short_desc: ["وصف قصير", "warn"], star: ["الأكثر مبيعاً", "star"] };
  async function advisorView() {
    const v = hostOf(), emb = v !== view, token = begin();
    v.innerHTML = `<div class="wrap mk-page">${emb ? "" : `${back("#/market/orders", "طلباتي")}<h2 id="mk-h" tabindex="-1">${icon("sparkle")} مستشار المتجر</h2>`}
      <p class="muted u-mt0">يشتغل على مزوّد الذكاء اللي ربطته في مركز الذكاء. ما ينشر ولا يرد ولا يغيّر شيء بدون ما تضغط أنت.</p>
      <div class="mk-tabs seg" role="tablist" aria-label="أقسام المستشار">${[["customers", "العملاء"], ["growth", "النمو"]].map(([k, l]) => `<button type="button" role="tab" id="mk-at-${k}" aria-controls="mk-ap" aria-selected="${AV.tab === k}" tabindex="${AV.tab === k ? 0 : -1}" data-at="${k}">${l}</button>`).join("")}</div>
      <div id="mk-ap" role="tabpanel" aria-labelledby="mk-at-${AV.tab}" tabindex="0"></div>
      <a class="mk-adv-entry u-mt12" href="#/market/new"><span class="mk-adv-ic" aria-hidden="true">${icon("pen")}</span><span><b>أضف منتجاً مع المستشار</b><small>وصف بثلاث نبرات، عناوين، وسوم، ترجمة، وفحص قبل النشر</small></span></a></div>`;
    focusH();
    const panel = v.querySelector("#mk-ap"), tabs = [...v.querySelectorAll("[data-at]")];
    const pick = (k) => { AV.tab = k; tabs.forEach(t => { const on = t.dataset.at === k; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; }); panel.setAttribute("aria-labelledby", "mk-at-" + k); (k === "growth" ? growth : customers)(); };
    tabs.forEach(t => t.addEventListener("click", () => pick(t.dataset.at)));
    async function customers() {
      panel.innerHTML = `<div class="skel"></div>`;
      let revs; try { revs = (await api("GET", "/api/market/advisor/reviews")).reviews || []; } catch (e) { if (live(token)) panel.innerHTML = errBox(e); return; }
      if (!live(token) || AV.tab !== "customers") return;
      panel.innerHTML = `<section class="card"><div class="u-dflex u-aic u-g8"><b class="u-f1">ملخّص آراء العملاء</b><button type="button" class="btn sm" id="mk-sum-b" ${revs.filter(r => r.text).length < 2 ? "disabled" : ""}>${icon("sparkle")} لخّص التقييمات</button></div>
        <div id="mk-sum-o" class="mk-adv-sum" aria-live="polite">${revs.filter(r => r.text).length < 2 ? `<p class="muted">يحتاج تقييمين مكتوبين على الأقل.</p>` : `<p class="muted">بدل ما تقرأ كل تقييم، خذ الخلاصة: وش يمدحون، وش يشتكون، ووش يتكرر سؤاله.</p>`}</div></section>
        <h3 class="u-t-lg">التقييمات (${cnt(revs.length)})</h3><div class="card" style="padding:4px 14px">${revs.length ? `<ul class="u-lsn u-m0 u-p0">${revs.map(r => `<li class="mk-rev" data-rv="${h(r.id)}"><div>${stars(r.rating)} <span class="u-t-xs muted">${h(day(r.at))}${r.listing ? ` · ${h(r.listing)}` : ""}</span></div>${r.text ? `<p dir="auto">${h(r.text)}</p>` : ""}
          ${r.reply ? `<div class="mk-reply"><b>ردّك:</b> ${h(r.reply)}</div>` : `<button type="button" class="btn ghost sm u-mt6" data-draft="${h(r.id)}">${icon("sparkle")} اكتب لي رد</button>`}</li>`).join("")}</ul>` : `<p class="muted">لا تقييمات بعد. أول ما يقيّمك العملاء تقدر ترد عليهم من هنا.</p>`}</div>`;
      panel.querySelector("#mk-sum-b")?.addEventListener("click", async (e) => {
        const b = e.currentTarget, o = panel.querySelector("#mk-sum-o"); busyBtn(b, true);
        try { const r = await adv("reviews/summary"); const sec = (t, a) => a?.length ? `<h4>${t}</h4><ul>${a.map(x => `<li dir="auto">${h(x)}</li>`).join("")}</ul>` : "";
          o.innerHTML = r.empty ? `<p class="muted">يحتاج تقييمين مكتوبين على الأقل.</p>` : `<p dir="auto">${h(r.summary)}</p>${sec("يمدحون", r.praise)}${sec("يشتكون من", r.complaints)}${sec("أسئلة تتكرر (أضف جوابها للوصف)", r.questions)}${r.action ? `<div class="mk-tip"><b>نصيحة:</b> ${h(r.action)}</div>` : ""}<p class="u-t-xs muted">من ${cnt(r.count)} تقييم مكتوب.</p>`;
        } catch (er) { o.innerHTML = `<p role="alert">${advErr(er)}</p>`; }
        busyBtn(b, false);
      });
      panel.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-draft]"); if (!b) return;
        const li = b.closest("[data-rv]"), rid = b.dataset.draft; busyBtn(b, true);
        let text = ""; try { text = (await adv("reply", { reviewId: rid })).reply || ""; } catch (er) { busyBtn(b, false); li.insertAdjacentHTML("beforeend", `<p class="mk-ferr" role="alert">${advErr(er)}</p>`); return; }
        b.remove();
        li.insertAdjacentHTML("beforeend", `<form class="mk-rpf" novalidate><label class="mk-f"><span>مسودة الرد (عدّلها كما تحب)</span><textarea maxlength="1000" class="u-mh70" dir="auto"></textarea></label><p class="mk-ferr" role="alert"></p><div class="mk-btns"><button type="submit" class="btn">نشر الرد</button><button type="button" class="btn ghost" data-cancel>إلغاء</button></div></form>`);
        const f = li.querySelector(".mk-rpf"), ta = f.querySelector("textarea"); ta.value = text; ta.focus();
        f.querySelector("[data-cancel]").addEventListener("click", () => { f.remove(); li.insertAdjacentHTML("beforeend", `<button type="button" class="btn ghost sm u-mt6" data-draft="${h(rid)}">${icon("sparkle")} اكتب لي رد</button>`); });
        f.addEventListener("submit", async (ev) => { ev.preventDefault(); const t = ta.value.trim(); if (!t) { f.querySelector(".mk-ferr").textContent = "اكتب ردك أولاً."; return; } const sb = f.querySelector("button"); sb.disabled = true;
          try { await api("POST", `/api/market/reviews/${enc(rid)}/reply`, { text: t }); f.outerHTML = `<div class="mk-reply" tabindex="-1"><b>ردّك:</b> ${h(t)}</div>`; li.querySelector(".mk-reply").focus(); toast("نُشر ردك"); } catch (er) { sb.disabled = false; f.querySelector(".mk-ferr").textContent = errText(er); } });
      });
    }
    async function growth() {
      panel.innerHTML = `<div class="skel"></div>`;
      let r; try { r = await api("GET", "/api/market/advisor/report"); } catch (e) { if (live(token)) panel.innerHTML = errBox(e); return; }
      if (!live(token) || AV.tab !== "growth") return;
      const t = r.totals || {}, items = r.items || [];
      panel.innerHTML = `<div id="mk-weekly"></div><div class="mk-kpis"><div><b>${cnt(t.listings)}</b><small>إعلانات</small></div><div><b>${cnt(t.views)}</b><small>مشاهدات</small></div><div><b>${cnt(t.orders)}</b><small>طلبات</small></div><div><b>${cnt(t.week)}</b><small>طلبات هالأسبوع</small></div><div><b>${t.rating != null ? h(Number(t.rating).toLocaleString("ar-EG")) + "★" : "—"}</b><small>${cnt(t.reviews)} تقييم</small></div></div>
        ${items.length ? `<div class="u-dflex u-aic u-g8"><b class="u-f1">إعلاناتك</b><button type="button" class="btn sm" id="mk-tips-b">${icon("bulb")} نصيحة لكل إعلان</button></div><div id="mk-tips-o" aria-live="polite"></div>
        <ul class="card mk-list u-mt10">${items.map(x => { const f = FLAG[x.flag]; return `<li class="mk-row" data-gi="${h(x.id)}"><div class="grow"><a href="#/market/item/${enc(x.id)}">${h(x.title)}</a>
          <div class="u-t-sm muted">${icon("eye")} ${cnt(x.views)} مشاهدة · ${cnt(x.orders)} طلب${x.week ? ` · ${cnt(x.week)} هالأسبوع` : ""}</div>${f ? `<span class="mk-flag ${f[1]}">${f[0]}</span>` : ""}<div data-tip></div></div>
          <div class="mk-side">${chip(LST, x.status)}<button type="button" class="btn ghost sm" data-promo-b="${h(x.id)}">منشور ترويجي</button><a class="u-t-sm muted" href="#/market/edit/${enc(x.id)}">تحسين</a></div><div class="mk-promo-slot" data-promo></div></li>`; }).join("")}</ul>`
        : `<div class="empty mk-empty">ما عندك إعلانات بعد.<br><br><a class="btn" href="#/market/new">أضف أول إعلان مع المستشار</a></div>`}`;
      window.MPMarketPlus?.weekly(panel.querySelector("#mk-weekly"));
      panel.querySelectorAll("[data-gi] .mk-side").forEach((sd) => { const gid = sd.closest("[data-gi]").dataset.gi; sd.insertAdjacentHTML("beforeend", `<a class="u-t-sm muted" href="#/market/new?from=${enc(gid)}">نسخ</a><button type="button" class="btn ghost sm" data-sale-b="${h(gid)}">خصم</button>`); });
      panel.querySelectorAll("[data-sale-b]").forEach((b) => b.addEventListener("click", () => window.MPMarketPlus?.saleSheet(b.dataset.saleB, () => growth())));
      panel.querySelector("#mk-tips-b")?.addEventListener("click", async (e) => {
        const b = e.currentTarget, o = panel.querySelector("#mk-tips-o"); busyBtn(b, true); o.innerHTML = "";
        try { const r2 = await adv("tips"); for (const tp of r2.tips || []) { const slot = panel.querySelector(`[data-gi="${CSS.escape(tp.id)}"] [data-tip]`); if (slot) slot.innerHTML = `<div class="mk-tip">${icon("bulb")} ${h(tp.tip)}</div>`; }
          o.innerHTML = r2.overall ? `<div class="mk-tip u-mt10"><b>للمتجر كله:</b> ${h(r2.overall)}</div>` : ""; toast("وصلت النصائح");
        } catch (er) { o.innerHTML = `<p role="alert">${advErr(er)}</p>`; }
        busyBtn(b, false);
      });
      panel.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-promo-b]"); if (!b) return;
        const slot = b.closest("[data-gi]").querySelector("[data-promo]"); busyBtn(b, true);
        try { const r2 = await adv("promo", { listingId: b.dataset.promoB }); slot.innerHTML = `<div class="mk-adv-card u-mt6"><span class="mk-adv-t">منشور جاهز للمجتمعات · عدّله لو تبي</span><label class="mk-sr" for="mk-pt-${h(b.dataset.promoB)}">نص المنشور</label><textarea class="mk-promo-t" id="mk-pt-${h(b.dataset.promoB)}" dir="auto" maxlength="1500">${h(r2.post)}</textarea><div class="mk-adv-acts"><button type="button" class="btn sm" data-share>${icon("share")} انشر في مجتمعاتي</button><button type="button" class="btn ghost sm" data-cp>${icon("copy")} نسخ</button></div></div>`;
          const ta = slot.querySelector("textarea");
          slot.querySelector("[data-cp]").addEventListener("click", () => copyTxt(ta.value + "\n\n" + location.origin + "/" + r2.href));
          slot.querySelector("[data-share]").addEventListener("click", () => shareSheet(b.dataset.promoB, ta.value));
        } catch (er) { slot.innerHTML = `<p class="mk-ferr" role="alert">${advErr(er)}</p>`; }
        busyBtn(b, false);
      });
    }
    pick(AV.tab);
  }

  /* ---------- #/market/new step 1 (v2.199): «ملموس ولا رقمي؟», then the physical form or the digital one ---------- */
  function newChoice() {
    const v = view; begin();
    let k = "physical";
    v.innerHTML = `<div class="wrap mk-page mk3 mk3-new">${back("#/market/sell", "لوحة البائع")}
      <div class="mk3-q"><span class="st">قبل البدء</span><h2 id="mk-h" tabindex="-1">ملموس ولا رقمي؟</h2><p>نجهّز لك الخطوات المناسبة حسب نوع منتجك.</p></div>
      <div class="mk3-choices" role="radiogroup" aria-labelledby="mk-h">
        <label class="mk3-ch"><input type="radio" name="mk-k" value="physical" checked><span class="tx"><span class="hd"><span class="ib" aria-hidden="true">${icon("box")}</span><b>منتج ملموس</b></span><span class="d">يُشحن للمشتري أو يُسلَّم يداً بيد. تحدّد الكمية والشحن.</span><span class="ex"><span>عطور</span><span>ملابس</span><span>أجهزة</span></span></span><span class="art phy" aria-hidden="true">${icon("bag")}</span></label>
        <label class="mk3-ch"><input type="radio" name="mk-k" value="digital"><span class="tx"><span class="hd"><span class="ib" aria-hidden="true">${icon("bolt")}</span><b>منتج رقمي</b></span><span class="d">ملف يصل المشتري فوراً بعد الدفع، بلا شحن ولا مخزون.</span><span class="ex"><span>كتب</span><span>قوالب</span><span>دورات</span></span></span><span class="art dig" aria-hidden="true"><span class="f">${icon("download")}</span></span></label></div>
      <div class="mk3-adv"><span class="ib" aria-hidden="true">${icon("sparkle")}</span><div><b>ابدأ بصورة، والمستشار يكمّل</b><small>يقترح العنوان والوصف والفئة والسعر، وأنت تراجع.</small></div></div>
      <div class="mk3-foot"><button type="button" class="btn" id="mk-next">متابعة ${icon("chevL")}</button><p>تقدر تغيّر النوع لاحقاً قبل النشر</p></div></div>`;
    focusH();
    v.querySelectorAll("input[name=mk-k]").forEach((x) => x.addEventListener("change", () => { k = x.value; }));
    v.querySelector("#mk-next").addEventListener("click", () => { location.hash = `#/market/new?kind=${k}`; });
  }
  async function digitalForm(id) {
    if (!window.MPDigital) await window.MPChunks?.load("digital").catch(() => { });
    if (!window.MPDigital) return (view.innerHTML = `<div class="wrap mk-page">${errBox({ message: "تعذّر تحميل نموذج المنتج الرقمي، أعد المحاولة." })}</div>`);
    await window.MPDigital.formView(id || null);
    view.querySelector(".dg-page")?.classList.add("mk3-dgf");
  }

  /* ---------- wiring ---------- */
  function marketRoute(a, b) {
    a = String(a || "").split("?")[0];
    document.body.classList.toggle("mk-wide", !a);
    const id = decodeURIComponent((b || "").split("?")[0]);
    if (!a) return gridView();
    if (a === "item" && id) return itemView(id);
    const qk = (/[?&]kind=(\w+)/.exec(location.hash) || [])[1];
    if (a === "new") return qk === "digital" ? digitalForm(null) : qk || /[?&]from=/.test(location.hash) ? formView(null) : newChoice(); // v2.199: step 1 «ملموس ولا رقمي؟»
    if (a === "edit" && id) return api("GET", `/api/market/listings/${enc(id)}`).then((r) => ((r?.listing || r)?.kind === "digital" ? digitalForm(id) : formView(id)), () => formView(id));
    if (a === "sell") return window.MPSell ? window.MPSell.view() : Views.notFound(); // v2.199: the one seller dashboard
    const to = { store: "store", advisor: "growth", offers: "orders&sub=offers" }[a]; // v2.199: the old seller pages live inside the dashboard now
    if (to && window.MPSell) return location.replace("#/market/sell?tab=" + to);
    if (a === "orders") return id ? orderView(id) : ordersView();
    if (a === "seller" && id) return window.MPStore && !/[?&]all=reviews/.test(location.hash) ? window.MPStore.front(id) : sellerView(id); // v2.198: the storefront; «كل التقييمات» keeps the full reviews page
    if (["offers", "saved", "store", "assist"].includes(a) && window.MPMarketPlus) return window.MPMarketPlus.route(a, id);
    if (["cart", "addresses"].includes(a) && window.MPMarketV5) return window.MPMarketV5.route(a); // v2.201
    return Views.notFound();
  }
  addEventListener("hashchange", () => { if (!/^#\/market\/?(\?|$)/.test(location.hash)) document.body.classList.remove("mk-wide"); if (!/^#\/market\/item\//.test(location.hash)) document.getElementById("mk-lb")?.remove(); });
  MPRoutes.extend((a, b) => ({ market: () => marketRoute(a, b) }));
  MPRoutes.add("admin", (a, b, next) => {
        if (a === "market") return b === "returns" ? v6((x) => x.adminReturns()) : b === "banners" && window.MPMarketV5 ? window.MPMarketV5.adminBanners() : b === "disputes" || !b ? adminDisputes() : Views.notFound(); // v2.201: «بانرات السوق»
        next();
        if (!a && DB.isAdmin) queueMicrotask(() => { /* v2.149.5: before the next paint (a timer let the hub paint without this row first) */ if (location.hash === "#/admin" && !document.getElementById("mk-adm")) view.querySelector(".wrap h2")?.insertAdjacentHTML("afterend", `<a class="u-dflex u-aic u-g12 u-ci u-tdn card" id="mk-adm" href="#/admin/market/disputes"><span aria-hidden="true" class="u-t-3xl"><svg class=ix aria-hidden=true><use href=#i-shield /></svg></span><span class="u-f1"><b>نزاعات السوق</b><span class="u-db muted">مراجعة النزاعات وحسمها: إعادة المبلغ أو تحريره أو تقسيمه</span></span><span class="fwd" aria-hidden="true">←</span></a><a class="u-dflex u-aic u-g12 u-ci u-tdn card" id="mk5-adm" href="#/admin/market/banners"><span aria-hidden="true" class="u-t-3xl"><svg class=ix aria-hidden=true><use href=#i-mega /></svg></span><span class="u-f1"><b>بانرات السوق</b><span class="u-db muted">عروض أعلى صفحة السوق: رمضان، اليوم الوطني ومواسم أخرى</span></span><span class="fwd" aria-hidden="true">←</span></a>`); });
      });
  /* v2.202 «السوق v6»: the sub-chunk "mk6" (market-v6-ui.js; its styles live in market-kit.css since v2.203) — loaded right after the market chunk; a hook waits for it */
  const v6 = (fn) => Promise.resolve(window.MPChunks?.load?.("mk6")).catch(() => { }).then(() => window.MPMarketV6 && fn(window.MPMarketV6)).catch(() => { });
  /* v2.203 «السوق M0»: the sub-chunk "mk0" (market-m0-ui.js) after mk6 (v2.205: then «M2», sub-chunk "mk2" with its own sheet; v2.206: «M3» cart + checkout, "mk3"; v2.207: «M4» orders, "mk4"; v2.208: «M5-1» store identity, "mk51"; v2.209: «M5-2» product management, "mk52"; v2.210: «M5-3» seller home, "mk53"; v2.211: «M5-4» inventory, "mk54"; v2.212: «M5-5» orders, "mk55"), and the ONE market stylesheet market-kit.css (sub-chunk "mk5");
   * product, order, store and cart wait for both (max 2.5 s) so they paint once, already styled */
  let m0L = null; const m0w = () => (m0L ||= Promise.all([Promise.resolve(window.MPChunks?.load?.("mk5")).catch(() => { }), Promise.resolve(window.MPChunks?.load?.("mk6")).catch(() => { }).then(() => window.MPChunks?.load?.("mk0")).catch(() => { }).then(() => window.MPChunks?.load?.("mk2")).catch(() => { }).then(() => window.MPChunks?.load?.("mk3")).catch(() => { }).then(() => window.MPChunks?.load?.("mk4")).catch(() => { }).then(() => window.MPChunks?.load?.("mk51")).catch(() => { }).then(() => window.MPChunks?.load?.("mk52")).catch(() => { }).then(() => window.MPChunks?.load?.("mk53")).catch(() => { }).then(() => window.MPChunks?.load?.("mk54")).catch(() => { }).then(() => window.MPChunks?.load?.("mk55")).catch(() => { })]), Promise.race([m0L, new Promise((r) => setTimeout(r, 2500))]));
  window.MPMarket = { _u: { v6, m0w, piOn, hostOf, subnav, arN, piA, cover, list, SORT, h, enc, api, pi, piTxt, num, cnt, day, icon, card, stars, errText, back, avatar, chip, begin, live, focusH, confirmSheet, errBox, CAT, CATS, LST, OST, meId, imgOf, safeUrl, say }, grid: gridView, item: itemView, form: formView, orders: ordersView, order: orderView, seller: sellerView, admin: adminDisputes, lightbox, filters: G, advisor: advisorView, version: "2.13.0" };
  piCfg().catch(() => { }); mkCfg().catch(() => { }); m0w(); // v2.202: warm «السوق v6» with the market chunk; v2.203: then «السوق M0»
  if (/^#\/(market|admin\/market)(\/|$|\?)/.test(location.hash) && typeof DB !== "undefined" && DB.onboarded) route();
})();
