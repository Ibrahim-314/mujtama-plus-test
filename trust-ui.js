/* =====================================================================
 * مجتمع بلس — v2.174 «تطبيقات وتجّار + مركز الأمان» (trust-ui.js + trust.css), the lazy sub-chunk «trust» of «explore»
 * (itself a sub-chunk of «discovery»): 0 bytes in the core bundle and in the explore chunk. Layout = Explore phase-4 mockup A
 * «سوق الثقة»:
 *   the section (MPTrust.section, into Explore's #xb-trust after «ملفات الأسبوع»; GET /api/explore/trust): «تطبيقات وتجّار»,
 *     «موثّقون فقط», category chips, a shelf of tilted duotone app tiles («جديد» / «رائج», rating, pioneers), the rainbow
 *     «مركز الأمان» banner with the unread alerts, and «تجّار موثّقون» cards (photo, city, category, trust ring «ثقة ٩٦٪»,
 *     completed orders, years active, «زر المتجر» → the seller's page in «السوق» when there is one, else the detail page).
 *   #/explore/app/<id>, #/explore/merchant/<id> — the detail page: cover, trust badge, about, stats, photos, «لماذا نثق به»
 *     (four rows with bars), pioneer reviews + your own, a fixed bar with «زر المتجر» / «افتح التطبيق» and «بلّغ».
 *   #/explore/safety — «مركز الأمان»: «افحص قبل ما تضغط» (server verdict آمن / مشبوه / احتيال معروف with reasons), «درع الرائد»,
 *     swipeable «تنبيهات احتيال» with «كيف تحمي نفسك», «بلّغ عن احتيال» (sheet: type chips, link, optional screenshot, hide my name).
 *   #/explore/safety/queue — staff only, linked from «الإدارة»: the reports queue (confirm / dismiss).
 * No prices of any kind. Motion: transform and opacity only; «تقليل الحركة» (system or a11y) turns it all off.
 * ===================================================================== */
(function Trust() {
  if (window.MPTrust) return;
  const DK = () => window.MPDiscovery && MPDiscovery.kit, XK = () => window.MPExplore && MPExplore.kit;
  const G = { off: [], key: null, sec: {}, at: {}, cat: "all", vo: false, cur: null, center: null, last: null };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); G.off.push(() => t.removeEventListener(ev, fn, o)); };
  const here = () => /^#\/explore\/(app\/|merchant\/|safety)/.test(location.hash || "");
  const h = (s) => DK().h(s), enc = (s) => DK().enc(s), api = (...a) => DK().api(...a);
  const EN = () => XK().EN(), T = (a, e) => XK().T(a, e), RM = () => XK().RM();
  const ic = (n, c) => XK().ic(n, c);

  /* icons this chunk adds to the album set (same duotone classes) */
  (function sprite() {
    if (document.getElementById("xti-sprite")) return;
    const s = `<symbol id="xbi-shield" viewBox="0 0 24 24"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" class="xf"/><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" class="xs"/><path d="M9.00 9.95Q12.00 9.26 15.00 9.74M10.74 9.68L10.26 14.15M13.08 9.56V12.86Q13.08 14.18 14.46 13.64" class="xs xs16"/></symbol><symbol id="xbi-shieldok" viewBox="0 0 24 24"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" class="xf"/><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6zM8.6 12.2l2.4 2.4 4.6-4.8" class="xs"/></symbol><symbol id="xbi-alert" viewBox="0 0 24 24"><path d="M12 3.5 2.5 20h19z" class="xf"/><path d="M12 3.5 2.5 20h19zM12 9.5v5" class="xs"/><circle cx="12" cy="17.2" r="1.1" class="xg"/></symbol><symbol id="xbi-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" class="xs"/></symbol><symbol id="xbi-flag" viewBox="0 0 24 24"><path d="M5 4h11l-2 4 2 4H5z" class="xf"/><path d="M5 21V4M5 4h11l-2 4 2 4H5" class="xs"/></symbol><symbol id="xbi-star" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" class="xf"/><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" class="xs"/></symbol><symbol id="xbi-idcard" viewBox="0 0 24 24"><path d="M3.5 6h17v12h-17z" class="xf"/><path d="M5 6h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 6zM6 15.5c.5-1.3 1.4-2 2.5-2s2 .7 2.5 2M13.5 10h4.5M13.5 13h3" class="xs"/><circle cx="8.5" cy="10.6" r="1.7" class="xs"/></symbol><symbol id="xbi-paste" viewBox="0 0 24 24"><path d="M6.5 5.5h11A1.5 1.5 0 0 1 19 7v12.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5V7a1.5 1.5 0 0 1 1.5-1.5z" class="xf xf35"/><path d="M8 4.5h8v3H8zM8 5.5H6.5A1.5 1.5 0 0 0 5 7v12.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V7a1.5 1.5 0 0 0-1.5-1.5H16M9 12h6M9 15.5h4" class="xs"/></symbol><symbol id="xbi-lock" viewBox="0 0 24 24"><path d="M6 11h12v9.5H6z" class="xf"/><path d="M7 11h10a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V12a1 1 0 0 1 1-1zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" class="xs"/><circle cx="12" cy="15.5" r="1.2" class="xg"/></symbol><symbol id="xbi-ban" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M6 6l12 12" class="xs"/></symbol><symbol id="xbi-warnq" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6" class="xs"/><circle cx="12" cy="16.8" r="1.1" class="xg"/></symbol><symbol id="xbi-radar" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><circle cx="12" cy="12" r="4.5" class="xs"/><path d="M12 12l6-6" class="xs"/><circle cx="12" cy="12" r="1.3" class="xg"/></symbol><symbol id="xbi-photo" viewBox="0 0 24 24"><path d="M4 5.5h16v13H4z" class="xf xf35"/><path d="M5.5 5.5h13A1.5 1.5 0 0 1 20 7v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17V7a1.5 1.5 0 0 1 1.5-1.5zM4 15.5l4.5-4 3.5 3 2.5-2 5.5 4.5" class="xs"/><circle cx="15.5" cy="9.5" r="1.5" class="xs"/></symbol><symbol id="xbi-g-puzzle" viewBox="0 0 24 24"><path d="M5 8h3a2 2 0 1 1 4 0h3v3a2 2 0 1 1 0 4v3h-3a2 2 0 1 0-4 0H5v-3a2 2 0 1 0 0-4z" class="xf"/><path d="M5 8h3a2 2 0 1 1 4 0h3v3a2 2 0 1 1 0 4v3h-3a2 2 0 1 0-4 0H5v-3a2 2 0 1 0 0-4z" class="xs"/></symbol><symbol id="xbi-g-note" viewBox="0 0 24 24"><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z" class="xf"/><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6zM9.5 8.5h5.5M9.5 12h5.5M9.5 15.5h3.5M4.3 7.5h3M4.3 12h3M4.3 16.5h3" class="xs"/></symbol><symbol id="xbi-g-cap" viewBox="0 0 24 24"><path d="M12 5 2.5 9.5 12 14l9.5-4.5z" class="xf"/><path d="M12 5 2.5 9.5 12 14l9.5-4.5zM6.5 11.6v4c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3v-4M21.5 9.5v5" class="xs"/></symbol><symbol id="xbi-g-bag" viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6z" class="xf"/><path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8" class="xs"/><path d="M9.40 12.17Q12.00 11.57 14.60 11.99M10.91 11.94L10.49 15.81M12.94 11.83V14.69Q12.94 15.84 14.13 15.37" class="xs xs16"/></symbol><symbol id="xbi-g-chat" viewBox="0 0 24 24"><path d="M4 5h11a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 15 14H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 4 5z" class="xf"/><path d="M4 5h11a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 15 14H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 4 5zM16.5 9h3.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-1.5v3L15 18h-4a1.5 1.5 0 0 1-1.5-1.5V14" class="xs"/></symbol><symbol id="xbi-g-map" viewBox="0 0 24 24"><path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" class="xf xf50"/><path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13" class="xs"/></symbol>`;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="xti-sprite" class="xb-sprite" width="0" height="0" aria-hidden="true" focusable="false">${s}</svg>`);
  })();

  /* ---------- numbers and words (Arabic-Indic digits in Arabic, Latin in English) ---------- */
  const NFC = {}; const nf = (o, k) => (n) => { const loc = EN() ? "en-US" : "ar-SA"; try { return (NFC[loc + k] ||= new Intl.NumberFormat(loc, o)).format(n); } catch { return String(n); } };
  const n0 = nf({ maximumFractionDigits: 0 }, "i"), nRef = nf({ maximumFractionDigits: 0, useGrouping: false }, "r"), n1 = nf({ minimumFractionDigits: 1, maximumFractionDigits: 1 }, "1");
  const big = (n) => (+n >= 1000 ? T(`${nf({ maximumFractionDigits: 1 }, "k")(+n / 1000)} ألف`, `${nf({ maximumFractionDigits: 1 }, "k")(+n / 1000)}K`) : n0(+n || 0));
  const pct = (p) => T(`ثقة ${n0(p)}٪`, `Trust ${p}%`);
  const loc = (ar, en) => (EN() && en ? en : ar);
  /** CSS custom properties for one element (a colour, a photo's focus and zoom, a bar's width) */
  const sv = (o) => { const v = Object.entries(o).filter(([, x]) => x != null && x !== "").map(([k, x]) => `--${k}:${x}`).join(";"); return v ? ` style="${h(v)}"` : ""; };
  const img = (p, size, pos, z, eager) => (!p ? "" : `<span class="ph"${sv({ op: pos, z: z && z !== 1 ? z : null })}>${XK().pic(p, size, "", !!eager)}</span>`);
  const avSrc = (a) => (!a ? "" : typeof a === "string" ? a : a["200"] || a["400"] || a["64"] || "");
  const CAT = { all: ["الكل", "All"], games: ["ألعاب", "Games"], tools: ["أدوات", "Tools"], learn: ["تعليم", "Learning"], trade: ["تجارة", "Trade"], social: ["اجتماعي", "Social"] };
  const catName = (c) => T(...(CAT[c] || CAT.all));
  const stars = (n) => `<span class="stars" role="img" aria-label="${h(T(`${n0(n)} من ٥ نجوم`, `${n} of 5 stars`))}">${[0, 1, 2, 3, 4].map((k) => `<i class="${k < n ? "on" : ""}">${ic("star")}</i>`).join("")}</span>`;
  const ago = (iso) => { const d = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5)); return d < 1 ? T("اليوم", "today") : d === 1 ? T("أمس", "yesterday") : d === 2 ? T("قبل يومين", "2 days ago") : d < 7 ? T(`قبل ${n0(d)} أيام`, `${d} days ago`) : d < 14 ? T("قبل أسبوع", "a week ago") : d < 30 ? T("قبل أسبوعين", "2 weeks ago") : d < 60 ? T("قبل شهر", "a month ago") : T(`قبل ${n0(Math.floor(d / 30))} أشهر`, `${Math.floor(d / 30)} months ago`); };

  /* ---------- shared pieces ---------- */
  const STK = { new: ["sn", "sparkle", "جديد"], hot: ["sh", "fire", "رائج"] };
  const sticker = (k) => (STK[k] ? `<b class="stk ${STK[k][0]}" aria-hidden="true">${ic(STK[k][1])}<span>${STK[k][2]}</span></b>` : "");
  const appIcon = (a, cls = "aico") => `<span class="${cls}"${sv({ a1: a.c1, a2: a.c2 })} aria-hidden="true"><i class="gl">${ic(a.glyph)}</i><i class="sh1"></i><i class="sh2"></i></span>`;
  const tbadge = (p, cls = "tbadge") => `<b class="${cls}" data-noi18n>${ic("shieldok")}<span>${pct(p)}</span></b>`;
  const ring = (p, inner) => `<span class="tring"${sv({ p: String(Math.max(0, Math.min(100, +p || 0))) })} aria-hidden="true"><span class="tin">${inner}</span></span>`;
  const mStats = (m) => `<span class="mstats" data-noi18n><span><b>${n0(m.orders)}</b>${T("طلب مكتمل", "orders done")}</span><span><b>${m.years ? n0(m.years) : n0(m.months || 0)}</b>${m.years ? T(m.years === 1 ? "سنة نشاط" : m.years === 2 ? "سنتا نشاط" : "سنوات نشاط", m.years === 1 ? "year active" : "years active") : T("أشهر نشاط", "months active")}</span><span><b>${m.rating != null ? n1(m.rating) : "—"}</b>${T("تقييم", "rating")}</span></span>`;
  const aStats = (a) => `<span class="mstats" data-noi18n><span><b>${big(a.pioneers)}</b>${T("رائد يستخدمه", "pioneers use it")}</span><span><b>${a.years ? n0(a.years) : n0(a.months || 0)}</b>${a.years ? T(a.years === 1 ? "سنة على الباي" : a.years === 2 ? "سنتان على الباي" : "سنوات على الباي", a.years === 1 ? "year on Pi" : "years on Pi") : T("أشهر على الباي", "months on Pi")}</span><span><b>${a.rating != null ? n1(a.rating) : "—"}</b>${T("تقييم", "rating")}</span></span>`;
  const name = (x) => loc(x.name, x.nameEn);
  const mFace = (m) => (m.face ? `<img src="${h(m.face)}" alt="" loading="lazy" decoding="async">` : XK().pic(m.img, "s"));

  /* =================== the section on Explore =================== */
  async function data(cat, force) {
    if (!force && G.sec[cat] && Date.now() - G.at[cat] < 60e3) return G.sec[cat];
    G.sec[cat] = await api("GET", "/api/explore/trust?cat=" + enc(cat)); G.at[cat] = Date.now(); return G.sec[cat];
  }
  function tile(a) {
    const label = `${name(a)} — ${catName(a.cat)}${a.rating != null ? T(`، تقييم ${n1(a.rating)}`, `, rated ${n1(a.rating)}`) : ""}${T(`، ${big(a.pioneers)} رائد`, `, ${big(a.pioneers)} pioneers`)}${a.verified ? T("، موثّق", ", verified") : ""}`;
    return `<a class="apt" role="listitem" href="#/explore/app/${enc(a.id)}" aria-label="${h(label)}"${sv({ a1: a.c1 })}>${appIcon(a)}${a.verified ? XK().vb("vbadge") : ""}${sticker(a.sticker)}
      <b class="nm" aria-hidden="true" dir="auto">${h(name(a))}</b><span class="ct" aria-hidden="true">${catName(a.cat)}</span>
      <span class="rt" aria-hidden="true" data-noi18n>${a.rating != null ? `<span>${ic("star")}${n1(a.rating)}</span><i class="sep"></i>` : ""}<span>${big(a.pioneers)}</span></span></a>`;
  }
  function card(m) {
    const where = [loc(m.city, m.cityEn), loc(m.catLabel, m.catLabelEn)].filter(Boolean);
    const store = m.store || {};
    return `<article class="mc xu-card" role="listitem" aria-labelledby="xt-m-${h(m.id)}">
      <a class="mph" href="#/explore/merchant/${enc(m.id)}" tabindex="-1" aria-hidden="true">${img(m.img, "m", m.pos)}</a>${tbadge(m.trust)}${ring(m.trust, mFace(m))}
      <div class="mb"><a class="mn" id="xt-m-${h(m.id)}" href="#/explore/merchant/${enc(m.id)}"><bdi>${h(name(m))}</bdi>${m.verified ? XK().vb() : ""}</a>
        <span class="mloc" data-noi18n>${ic("pin")}<span>${where.map((x) => `<bdi>${h(x)}</bdi>`).join(" · ")}</span></span>${mStats(m)}
        <a class="store" href="${h(store.href || "#/explore/merchant/" + enc(m.id))}">${ic("merchants")}<span>زر المتجر</span>${ic("arrow", "flip")}</a></div></article>`;
  }
  function banner(n) {
    return `<a class="sban" href="#/explore/safety"><i class="shi" aria-hidden="true">${ic("shield")}${n ? `<em data-noi18n>${n0(n)}</em>` : ""}</i>
      <span><b>مركز الأمان</b><small>افحص أي رابط قبل ما تضغط</small>${n ? `<small data-noi18n>${T(n === 1 ? "تنبيه احتيال جديد" : n === 2 ? "تنبيها احتيال جديدان" : `${n0(n)} تنبيهات احتيال جديدة`, `${n} new scam ${n === 1 ? "alert" : "alerts"}`)}</small>` : "<small>تنبيهات الاحتيال وأدوات الحماية</small>"}</span><i class="go2" aria-hidden="true">${ic("arrow", "flip")}</i></a>`;
  }
  function rows(el, d) {
    const apps = d.apps.filter((a) => !G.vo || a.verified);
    el.querySelector("#xt-rows").innerHTML = `<div class="mini-h xu-subh"><h3>${ic("apps")}<span>تطبيقات الباي</span></h3><small class="xu-badge" data-noi18n>${T(`الكل (${n0(d.appsTotal)})`, `All (${d.appsTotal})`)}</small></div>
      ${apps.length ? `<div class="apshelf" role="list" aria-label="تطبيقات الباي">${apps.map(tile).join("")}</div>` : `<p class="xt-none">لا تطبيقات في هذا القسم بعد</p>`}
      ${banner(d.safety?.newAlerts || 0)}
      ${d.merchants.length ? `<div class="mini-h xu-subh"><h3>${ic("merchants")}<span>تجّار موثّقون</span></h3><small class="xu-badge" data-noi18n>${T(`الكل (${n0(d.merchantsTotal)})`, `All (${d.merchantsTotal})`)}</small></div>${XK().how("متاجر يملكها رواد وثّقنا هويتهم", "Members we verified")}
        <div class="mrail" role="list" aria-label="تجّار موثّقون">${d.merchants.map(card).join("")}</div><p class="note2">${ic("link")}<span>«زر المتجر» يفتح متجر التاجر في «السوق» إن كان له متجر فيه</span></p>` : ""}`;
  }
  async function section(el) {
    if (!el || !XK()) return;
    let d; try { d = await data(G.cat); } catch { el.remove(); return; }
    if (!el.isConnected) return;
    el.removeAttribute("aria-busy");
    el.innerHTML = `<div class="xb-sh"><h2 id="xt-h">${ic("apps")}<span>تطبيقات وتجّار</span>${XK().SQ}</h2><button type="button" class="xt-vo xu-chip" aria-pressed="${G.vo}">${ic("verified")}<span>موثّقون فقط</span></button></div>
      <p class="sub2">نعرّفك على تطبيقات وتجّار منظومة الباي، ونوصلك لهم بأمان.</p>
      <div class="cats xu-tabs" role="group" aria-label="الأقسام">${d.cats.map((c) => `<button type="button" class="xu-tab${c === G.cat ? " on" : ""}" data-cat="${c}" aria-pressed="${c === G.cat}">${catName(c)}</button>`).join("")}</div><div id="xt-rows"></div>`;
    el.setAttribute("aria-labelledby", "xt-h"); el.removeAttribute("aria-label");
    rows(el, d);
    el.querySelector(".cats").addEventListener("click", async (e) => {
      const b = e.target.closest("[data-cat]"); if (!b || b.dataset.cat === G.cat) return;
      G.cat = b.dataset.cat; el.querySelectorAll("[data-cat]").forEach((x) => { const o = x === b; x.classList.toggle("on", o); x.setAttribute("aria-pressed", String(o)); });
      const box = el.querySelector("#xt-rows"); box.setAttribute("aria-busy", "true");
      try { rows(el, await data(G.cat)); } catch (err) { if (typeof window.toast === "function") window.toast(err.message); } finally { box.removeAttribute("aria-busy"); }
    });
    el.querySelector(".xt-vo").addEventListener("click", (e) => { G.vo = !G.vo; e.currentTarget.setAttribute("aria-pressed", String(G.vo)); rows(el, G.sec[G.cat]); DK().live(G.vo ? "الموثّقون فقط" : "كل التطبيقات"); });
  }

  /* =================== shared page frame =================== */
  function teardown() { G.off.splice(0).forEach((f) => { try { f(); } catch { /* gone */ } }); document.documentElement.classList.remove("xt-on"); }
  addEventListener("hashchange", () => { if (!here()) { teardown(); G.key = null; } });
  const frame = (cls, html) => { teardown(); view.innerHTML = `<div class="xb xv xt ${cls}${RM() ? " still" : ""}">${html}</div>`; document.documentElement.classList.add("xb-on", "xv-on", "xt-on"); scrollTo(0, 0); return view.firstElementChild; };
  const back = () => { if (G.prev && G.prev !== location.hash) history.back(); else location.hash = "#/explore"; };
  function toast(root, b, s, icon = "check") {
    const t = root.querySelector(".ptoast"); if (!t) return;
    t.innerHTML = `<i aria-hidden="true">${ic(icon)}</i><span><b>${b}</b>${s ? `<small>${s}</small>` : ""}</span>`;
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2600);
  }
  async function share(title, path, text) {
    const url = location.origin + location.pathname + path;
    try { if (navigator.share) { await navigator.share({ title, text, url }); return false; } await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); return true; } catch { return false; }
  }

  /* =================== the detail page =================== */
  const WHY = {
    identity: (w, k) => [k === "app" ? "مطوّر موثّق" : "هوية موثّقة", loc(w.note, w.noteEn) || T("لم نتحقّق من الهوية بعد", "Identity not verified yet"), "idcard", "var(--xp-mint-ink)"],
    reviews: (w) => ["تقييمات المجتمع", w.n ? T(`${n1(w.rating)} من ٥ · ${n0(w.n)} تقييم من رواد`, `${n1(w.rating)} of 5 · ${w.n} reviews from pioneers`) : T("لا تقييمات بعد", "No reviews yet"), "star", "var(--xp-gold)"],
    reports: (w) => ["سجل البلاغات", w.confirmed ? T(`${n0(w.confirmed)} بلاغ مؤكَّد خلال آخر ١٢ شهراً`, `${w.confirmed} confirmed reports in the last 12 months`) : w.dismissed ? T(w.dismissed === 1 ? "بلاغ قديم أُغلق بعد المراجعة" : w.dismissed === 2 ? "بلاغان قديمان أُغلقا بعد المراجعة" : `${n0(w.dismissed)} بلاغات قديمة أُغلقت بعد المراجعة`, `${w.dismissed} old ${w.dismissed === 1 ? "report" : "reports"}, closed after review`) : T("لا بلاغات مؤكدة خلال آخر ١٢ شهراً", "No confirmed reports in the last 12 months"), "flag", "var(--xp-plum)"],
    tenure: (w, k) => ["مدة النشاط", w.years ? T(`${w.years === 1 ? "سنة" : w.years === 2 ? "سنتان" : `${n0(w.years)} سنوات`} ${k === "app" ? "على منصة الباي" : "في مجتمع بلس"}`, `${w.years} ${w.years === 1 ? "year" : "years"} ${k === "app" ? "on the Pi platform" : "on Mujtama Plus"}`) : T(`${n0(w.months || 0)} أشهر`, `${w.months || 0} months`), "clock", "var(--xp-pink)"]
  };
  function why(d) {
    return `<ul class="why4">${d.why.map((w) => { const [t, s, i, c] = WHY[w.k](w, d.kind), ok = w.score >= 70; return `<li${sv({ bc: c, bw: w.score + "%" })}><i class="wi" aria-hidden="true">${ic(i)}</i><span><b>${t}</b><small data-noi18n>${h(s)}</small><em class="bar" role="img" aria-label="${h(T(`${n0(w.score)} من ١٠٠`, `${w.score} of 100`))}"><u></u></em></span><i class="ok${ok ? "" : " no"}" aria-hidden="true">${ic(ok ? "check" : "warnq")}</i></li>`; }).join("")}</ul>`;
  }
  function reviews(d) {
    return d.reviewsList.length ? `<div class="rvs" role="list" tabindex="0" aria-label="آراء الرواد">${d.reviewsList.map((r) => `<div class="rvc" role="listitem"><div class="rvh">${avSrc(r.user.avatar) ? `<img src="${h(avSrc(r.user.avatar))}" alt="" loading="lazy">` : `<span class="mono"${sv({ c: r.user.color })} aria-hidden="true">${h(String(r.user.name || "؟").trim()[0])}</span>`}<span><b><bdi>${h(r.user.name)}</bdi></b><small data-noi18n>${ago(r.at)}</small></span>${stars(r.stars)}</div>${r.text ? `<p dir="auto">${h(r.text)}</p>` : ""}${r.user.verified ? `<b class="vb">${ic("verified")}<span>رائد موثّق</span></b>` : ""}</div>`).join("")}</div>`
      : `<p class="xt-none">كن أول من يقيّم</p>`;
  }
  function myReview(d) {
    const r = d.myReview || { stars: 0, text: "" };
    return `<form class="myrv" id="xt-rv"><b>${r.stars ? "قيّمته" : "قيّمه أنت"}</b><div class="rvstars" role="radiogroup" aria-label="تقييمك">${[1, 2, 3, 4, 5].map((k) => `<button type="button" role="radio" data-s="${k}" aria-checked="${k === r.stars}" aria-label="${h(T(`${n0(k)} من ٥`, `${k} of 5`))}"${k <= r.stars ? ' class="on"' : ""}>${ic("star")}</button>`).join("")}</div>
      <textarea name="t" rows="2" maxlength="400" dir="auto" placeholder="${h(T("رأيك يساعد غيرك (اختياري)", "Your opinion helps others (optional)"))}" aria-label="رأيك">${h(r.text || "")}</textarea><button class="rvsend" type="submit">${r.stars ? "حدّث رأيك" : "أرسل رأيك"}</button></form>`;
  }
  async function detail(kind, id) {
    const root = frame("xd", `<div class="dskel"><div class="skel"></div></div><div class="ptoast" role="status" aria-live="polite"></div>`);
    let d; try { d = await api("GET", `/api/explore/trust/${kind}/${enc(id)}`); } catch (e) { if (!root.isConnected) return; root.querySelector(".dskel").innerHTML = `<div class="dtop2"><button type="button" class="xbtn bk" id="xt-back" aria-label="رجوع">${ic("arrow")}</button></div>` + DK().errBox(e.message, true); root.querySelector("#xt-back").onclick = back; return DK().bindRetry(() => detail(kind, id)); }
    if (!root.isConnected) return;
    G.cur = d; const app = kind === "app";
    const cover = app ? d.cover || d.photos[0]?.img : d.img;
    const sub = app ? [catName(d.cat), loc(d.developer, d.developerEn)] : [loc(d.city, d.cityEn), loc(d.catLabel, d.catLabelEn), loc(d.owner, d.ownerEn)];
    const store = !app && d.store ? (d.store.kind === "market" ? d.store.href : d.member ? `#/u/${enc(d.member.handle)}` : null) : null;
    const face = app ? `<span class="aring"${sv({ p: String(d.trust) })} aria-hidden="true">${appIcon(d)}</span>` : ring(d.trust, d.member && avSrc(d.member.avatar) ? `<img src="${h(avSrc(d.member.avatar))}" alt="" decoding="async">` : XK().pic(d.img, "s"));
    root.innerHTML = `<div class="dcov">${img(cover, "l", app ? "62% 40%" : d.pos || "50% 22%", 1, true)}<div class="dtop"><button type="button" class="xbtn bk" id="xt-back" aria-label="رجوع">${ic("arrow")}</button><button type="button" class="xbtn" id="xt-share" aria-label="شارك">${ic("share")}</button></div></div>
      <div class="dhead">${tbadge(d.trust)}<div class="hrow">${face}<span><h1><bdi>${h(name(d))}</bdi>${d.verified ? XK().vb() : ""}${!app ? "" : sticker(d.sticker)}</h1><span class="ml" data-noi18n>${sub.filter(Boolean).map((x) => `<bdi>${h(x)}</bdi>`).join(" · ")}</span></span></div>
        ${loc(d.about, d.aboutEn) ? `<p dir="auto">${h(loc(d.about, d.aboutEn))}</p>` : ""}${app ? aStats({ ...d, years: d.why.find((w) => w.k === "tenure").years, months: d.why.find((w) => w.k === "tenure").months }) : mStats(d)}</div>
      ${d.photos.length ? `<div class="dsec"><h2>${ic("photo")}<span>${app ? "من التطبيق" : "من المتجر"}</span></h2><small data-noi18n>${T(d.photos.length === 1 ? "صورة واحدة" : d.photos.length === 2 ? "صورتان" : `${n0(d.photos.length)} صور`, `${d.photos.length} ${d.photos.length === 1 ? "photo" : "photos"}`)}</small></div>
        <div class="gal" role="list" tabindex="0" aria-label="${app ? "صور التطبيق" : "صور المتجر"}">${d.photos.map((p) => `<span class="gph" role="listitem">${img(p.img, "m", p.pos, p.z)}</span>`).join("")}</div>` : ""}
      <div class="dsec"><h2>${ic("shieldok")}<span>لماذا نثق به</span></h2><span class="sc" data-noi18n>${pct(d.trust)}</span></div>${why(d)}
      <div class="dsec"><h2>${ic("comment")}<span>آراء الرواد</span></h2>${d.rating != null ? `<small data-noi18n>${stars(Math.round(d.rating))} ${n1(d.rating)} · ${n0(d.reviews)}</small>` : ""}</div>${reviews(d)}${myReview(d)}
      <div class="dbar"><button type="button" class="rpt" id="xt-rep">${ic("flag")}<span>بلّغ</span></button>${app ? (d.url ? `<a class="store" href="${h(d.url)}" target="_blank" rel="noopener noreferrer">${ic("apps")}<span>افتح التطبيق</span>${ic("arrow", "flip")}</a>` : "") : store ? `<a class="store" href="${h(store)}">${ic("merchants")}<span>زر المتجر</span>${ic("arrow", "flip")}</a>` : ""}</div>
      ${app && d.url ? `<p class="xt-out">يفتح التطبيق خارج مجتمع بلس</p>` : ""}<div class="ptoast" role="status" aria-live="polite"></div>`;
    on(root.querySelector("#xt-back"), "click", back);
    on(document, "keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".rsheet.open")) back(); });
    on(root.querySelector("#xt-share"), "click", async () => { if (await share(name(d), `#/explore/${kind}/${enc(d.id)}`)) toast(root, T("نسخنا الرابط", "Link copied"), ""); });
    on(root.querySelector("#xt-rep"), "click", (e) => sheet({ type: app ? "other" : "merchant", subject: { kind, id: d.id, name: name(d) }, from: e.currentTarget }));
    bindReview(root, kind, d);
  }
  function bindReview(root, kind, d) {
    const f = root.querySelector("#xt-rv"); if (!f) return; let s = d.myReview?.stars || 0;
    const paint = () => f.querySelectorAll("[data-s]").forEach((b) => { const k = +b.dataset.s; b.classList.toggle("on", k <= s); b.setAttribute("aria-checked", String(k === s)); });
    on(f, "click", (e) => { const b = e.target.closest("[data-s]"); if (!b) return; s = +b.dataset.s; paint(); });
    on(f, "keydown", (e) => { if (!e.target.closest("[data-s]")) return; const k = { ArrowLeft: document.documentElement.dir === "ltr" ? -1 : 1, ArrowRight: document.documentElement.dir === "ltr" ? 1 : -1 }[e.key]; if (!k) return; e.preventDefault(); s = Math.max(1, Math.min(5, (s || 0) + k)); paint(); f.querySelector(`[data-s="${s}"]`).focus(); });
    on(f, "submit", async (e) => {
      e.preventDefault(); if (!s) { toast(root, T("اختر عدد النجوم أولاً", "Pick the stars first"), "", "star"); return; }
      const b = f.querySelector(".rvsend"); b.disabled = true;
      try { await api("POST", `/api/explore/trust/${kind}/${enc(d.id)}/review`, { stars: s, text: f.elements.t.value.trim() || null }); G.key = null; toast(root, T("وصل رأيك، شكراً لك", "Thanks for your review"), ""); setTimeout(() => detail(kind, d.id), 700); }
      catch (err) { b.disabled = false; toast(root, h(err.message), "", "warnq"); }
    });
  }

  /* =================== «مركز الأمان» =================== */
  const VD = { ok: ["آمن", "shieldok", "Safe"], sus: ["مشبوه", "warnq", "Suspicious"], bad: ["احتيال معروف", "ban", "Known scam"] };
  const RS = {
    listed: () => T("مدرج في قائمة الروابط الضارة", "On the harmful-links list"),
    impersonate: () => T("النطاق يقلّد اسم «Pi Network» وليس رسمياً", "The domain imitates “Pi Network” and isn't official"),
    lookalike: (v) => T(`يشبه نطاق «${v}» لكنه ليس هو`, `Looks like “${v}” but isn't`),
    young: (v) => T(+v === 1 ? "أُنشئ أمس فقط" : +v === 2 ? "أُنشئ قبل يومين فقط" : `أُنشئ قبل ${n0(+v)} أيام فقط`, `Created only ${v} ${+v === 1 ? "day" : "days"} ago`),
    passphrase: () => T("يطلب عبارة المرور (٢٤ كلمة)", "Asks for your passphrase (24 words)"),
    bait: () => T("يستدرجك بكلمات مثل «تحقق» و«مكافأة» و«محفظة»", "Lures you with words like “verify”, “bonus”, “wallet”"),
    short: () => T("رابط مختصر يخفي وجهته الحقيقية", "A short link that hides where it goes"),
    ip: () => T("يشير إلى عنوان رقمي بدل اسم موقع", "Points to a bare number address, not a site name"),
    userinfo: () => T("يخفي وجهته خلف علامة @", "Hides where it goes behind an @"),
    puny: () => T("نطاق مموّه بحروف تشبه غيرها", "A disguised domain with look-alike letters"),
    mixed: () => T("يخلط حروفاً من لغات مختلفة للتمويه", "Mixes letters from different alphabets"),
    tld: (v) => T(`امتداد «.${v}» يكثر في روابط الاحتيال`, `“.${v}” is common in scam links`),
    deep: () => T("نطاقات فرعية كثيرة للتمويه", "Too many sub-domains, a common disguise"),
    http: () => T("صفحة تطلب بيانات دون اتصال آمن", "Asks for data without a secure connection"),
    port: () => T("منفذ غير معتاد", "An unusual port"),
    mismatch: () => T("النص يعرض نطاقاً والرابط يذهب لغيره", "Shows one domain but goes to another"),
    script: () => T("رابط ينفّذ شيفرة بدل فتح صفحة", "Runs code instead of opening a page"),
    invalid: () => T("رابط غير صالح", "Not a valid link"),
    doubling: () => T("يعد بمضاعفة رصيدك", "Promises to double your balance"),
    fakeacct: () => T("حساب ينتحل صفة فريق الباي أو الدعم", "Poses as the Pi team or support"),
    reports: (v) => T(+v === 1 ? "بلّغ عنه رائد واحد هذا الأسبوع" : +v === 2 ? "بلّغ عنه رائدان هذا الأسبوع" : +v <= 10 ? `بلّغ عنه ${n0(+v)} رواد هذا الأسبوع` : `بلّغ عنه ${n0(+v)} رائداً هذا الأسبوع`, `Reported by ${v} ${+v === 1 ? "pioneer" : "pioneers"} this week`),
    official: () => T("نطاق رسمي لخدمة معروفة", "The official domain of a known service"),
    app: () => T("رابط تطبيق موثّق في استكشف", "The link of an app verified in Explore"),
    merchant: () => T("تاجر موثّق في استكشف", "A merchant verified in Explore"),
    member: (v) => (+v ? T(`حساب رائد في مجتمع بلس منذ ${n0(+v)} شهر`, `A Mujtama Plus pioneer for ${v} months`) : T("حساب رائد جديد في مجتمع بلس", "A new Mujtama Plus pioneer")),
    banned: () => T("الحساب موقوف في مجتمع بلس", "The account is suspended on Mujtama Plus"),
    noflags: () => T("لا بلاغات ولا علامات خطر عليه", "No reports and no warning signs")
  };
  function verdict(v) {
    const [label, icon, en] = VD[v.verdict] || VD.sus;
    return `<div class="vd ${v.verdict}" id="xt-vd" tabindex="-1"><div class="vscale" aria-hidden="true">${["ok", "sus", "bad"].map((k) => `<span class="lv${k === v.verdict ? " on" : ""}">${ic(VD[k][1])}<span>${VD[k][0]}</span></span>`).join("")}</div>
      <div class="vhead"><i class="vbig" aria-hidden="true">${ic(icon)}</i><span><small>النتيجة</small><b data-noi18n>${T(label, en)}</b><code dir="ltr">${h(v.q)}</code></span></div>
      <p class="vwhy">${v.verdict === "ok" ? "ما وجدنا" : "ليش؟"}</p><ul class="vr" data-noi18n>${v.reasons.map((r) => `<li>${ic(r.i)}<span>${h((RS[r.c] || RS.invalid)(r.v))}</span></li>`).join("")}</ul>
      ${v.verdict === "ok" ? `<p class="vnote">ومع ذلك: لا تكتب عبارة المرور خارج محفظة الباي الرسمية.</p>` : ""}
      <div class="vact"><button type="button" class="vb1" data-vrep>${ic("flag")}<span>بلّغ عنه</span></button>${v.verdict === "ok" ? "" : `<button type="button" class="vb2" data-vwarn>${ic("share")}<span>حذّر أصحابك</span></button>`}</div></div>`;
  }
  const ITEM = { offline: "عبارة المرور محفوظة خارج الهاتف", noshare: "لم تشارك عبارة المرور مع أحد", learned: "تعرّفت على ٣ أنماط احتيال", lock: "فعّل الدخول بالبصمة" };
  function shieldCard(s) {
    const left = s.total - s.done;
    return `<div class="shs"><span class="ring2"${sv({ p: String(s.score) })} role="img" aria-label="${h(T(`درعك ${n0(s.score)} من ١٠٠`, `Your shield: ${s.score} of 100`))}"><b data-noi18n>${n0(s.score)}</b><small data-noi18n>${T("من ١٠٠", "of 100")}</small></span>
      <div class="shx"><b class="sht">${ic("shield")}<span>درع الرائد</span></b><small data-noi18n>${T(`${n0(s.done)} من ${n0(s.total)} خطوات`, `${s.done} of ${s.total} steps`)}${left ? T(` · ${left === 1 ? "باقي خطوة" : left === 2 ? "باقي خطوتان" : `باقي ${n0(left)} خطوات`} وتصير «محصّن»`, ` · ${left} more to be “Protected”`) : T(" · أنت «محصّن»!", " · You're “Protected”!")}</small>
      <ul>${s.items.map((i) => `<li class="${i.done ? "y" : "n"}">${i.self ? `<button type="button" role="checkbox" aria-checked="${i.done}" data-sh="${i.id}">${ic(i.done ? "check" : "lock")}<span>${ITEM[i.id]}</span>${i.done ? "" : "<em>أكّد</em>"}</button>`
        : `${ic(i.done ? "check" : "lock")}<span>${ITEM[i.id]}${i.id === "learned" && !i.done ? `<small data-noi18n> (${T(`${n0(i.n || 0)} من ٣`, `${i.n || 0} of 3`)})</small>` : ""}</span>${!i.done && i.href ? `<a href="${h(i.href)}">فعّل</a>` : ""}`}</li>`).join("")}
      ${s.reported ? `<li class="y bonus">${ic("flag")}<span data-noi18n>${T("+٥ لأنك بلّغت عن احتيال", "+5 for reporting a scam")}</span></li>` : ""}</ul></div></div>`;
  }
  function alertCard(a) {
    return `<article class="alc" role="listitem" data-id="${h(a.id)}" aria-labelledby="xt-al-${h(a.id)}"${sv({ ac: a.color })}><span class="aimg">${img(a.img, "m")}</span><b class="atag">${ic("alert")}<span dir="auto">${h(a.tag)}</span></b>
      <div class="abody"><h3 id="xt-al-${h(a.id)}" dir="auto">${h(loc(a.title, a.titleEn))}</h3><p class="ahow" dir="auto">${h(loc(a.how, a.howEn))}</p>
      <p class="aprot">${ic("shieldok")}<span>كيف تحمي نفسك</span></p><ul>${(EN() && a.tipsEn.length ? a.tipsEn : a.tips).map((t) => `<li>${ic("check")}<span dir="auto">${h(t)}</span></li>`).join("")}</ul>
      ${a.reports ? `<small class="acnt" data-noi18n>${ic("flag")}<span>${T(a.reports === 1 ? "بلاغ واحد هذا الأسبوع" : a.reports === 2 ? "بلاغان هذا الأسبوع" : `${n0(a.reports)} بلاغات هذا الأسبوع`, `${a.reports} ${a.reports === 1 ? "report" : "reports"} this week`)}</span></small>` : ""}</div></article>`;
  }
  async function center() {
    const root = frame("xs", `<div class="stop"><button type="button" class="xbtn bk" id="xt-back" aria-label="رجوع">${ic("arrow")}</button><div><h1>${ic("shield")}<span>مركز الأمان</span></h1><p>افحص، تعلّم، وبلّغ — نحمي بعض كرواد</p></div></div>
      <section class="ssec" aria-labelledby="xt-ckh"><h2 class="ssh" id="xt-ckh">${ic("radar")}<span>افحص قبل ما تضغط</span></h2>
        <div class="ckcard"><div class="ckl">${ic("link")}<span>رابط مشكوك فيه؟</span><small>فحص فوري</small></div>
          <form class="ck" id="xt-ck" novalidate><div class="ckrow"><label class="ckin">${ic("link")}<input name="q" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr" maxlength="300" placeholder="${h(T("الصق رابطاً أو اسم مستخدم…", "Paste a link or a username…"))}" aria-label="${h(T("الرابط أو اسم المستخدم", "The link or the username"))}"></label><button type="button" class="ckp" id="xt-paste">${ic("paste")}<span>لصق</span></button></div>
            <button type="submit" class="ckgo">${ic("radar")}<span>افحص</span></button><i class="scan" aria-hidden="true"><u></u></i></form>
          <div class="vwrap" aria-live="polite"><div id="xt-vbox"></div></div></div></section>
      <section class="ssec" aria-labelledby="xt-shh"><h2 class="ssh" id="xt-shh">${ic("shieldok")}<span>درعك الشخصي</span></h2><div class="shcard" id="xt-sh" aria-busy="true">${XK().sk(["rows", 3])}</div></section>
      <section class="ssec" aria-labelledby="xt-alh"><h2 class="ssh" id="xt-alh">${ic("alert")}<span>تنبيهات احتيال</span><small>محدّثة اليوم</small></h2><div class="alw"><div class="alrail" id="xt-al" tabindex="0" aria-labelledby="xt-alh" aria-busy="true">${XK().sk(["rail", 2])}</div></div><div class="aldots" aria-hidden="true"></div></section>
      <section class="ssec" aria-labelledby="xt-rph"><h2 class="ssh" id="xt-rph">${ic("flag")}<span>بلّغ عن احتيال</span></h2><div class="repc"><i class="ri" aria-hidden="true">${ic("flag")}</i><span><b>شفت شيء مريب؟</b><small>بلاغك يحمي آلاف الرواد</small></span><button type="button" id="xt-repo">بلّغ الآن</button></div></section>
      ${G.staff ? `<p class="xt-staff"><a href="#/explore/safety/queue">${ic("flag")}<span>طابور بلاغات الاحتيال</span></a></p>` : ""}<b class="xb-sr" aria-live="polite" id="xt-live"></b><div class="ptoast" role="status" aria-live="polite"></div>`);
    on(root.querySelector("#xt-back"), "click", back);
    on(document, "keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".rsheet.open")) back(); });
    bindChecker(root);
    on(root.querySelector("#xt-repo"), "click", (e) => sheet({ from: e.currentTarget }));
    let c; try { c = await api("GET", "/api/explore/safety"); } catch (e) { if (!root.isConnected) return; root.querySelector("#xt-sh").innerHTML = DK().errBox(e.message, true); root.querySelectorAll("[aria-busy]").forEach((x) => x.removeAttribute("aria-busy")); root.querySelector("#xt-al .xk")?.remove(); return DK().bindRetry(() => center()); }
    if (!root.isConnected) return;
    G.center = c; paintShield(root, c.shield); paintAlerts(root, c.alerts);
    const pre = new URLSearchParams(location.hash.split("?")[1] || "").get("q"); if (pre) { root.querySelector("#xt-ck input").value = pre; root.querySelector("#xt-ck").requestSubmit?.(); }
  }
  function paintShield(root, s) {
    const box = root.querySelector("#xt-sh"); if (!box) return; box.innerHTML = shieldCard(s); box.removeAttribute("aria-busy");
    box.querySelectorAll("[data-sh]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try { const r = await api("POST", "/api/explore/safety/shield", { item: b.dataset.sh, done: b.getAttribute("aria-checked") !== "true" }); if (G.center) G.center.shield = r; paintShield(root, r); root.querySelector(`[data-sh="${b.dataset.sh}"]`)?.focus(); DK().live(T(`درعك الآن ${n0(r.score)} من ١٠٠`, `Your shield is now ${r.score} of 100`)); }
      catch (e) { b.disabled = false; toast(root, h(e.message), "", "warnq"); }
    }));
  }
  function paintAlerts(root, list) {
    const rail = root.querySelector("#xt-al"), dots = root.querySelector(".aldots");
    if (!list.length) { rail.closest(".ssec").remove(); return; }
    rail.innerHTML = list.map(alertCard).join(""); rail.setAttribute("role", "list"); rail.removeAttribute("aria-busy"); dots.innerHTML = list.map((_, k) => `<i${k ? "" : ' class="on"'}></i>`).join("");
    const cards = [...rail.children], seen = new Set(list.filter((a) => a.seen).map((a) => a.id)), timers = {};
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      const id = e.target.dataset.id, k = cards.indexOf(e.target);
      if (e.intersectionRatio >= 0.6) { dots.querySelectorAll("i").forEach((d, j) => d.classList.toggle("on", j === k)); if (!seen.has(id)) timers[id] = setTimeout(() => read(id), 1500); }
      else clearTimeout(timers[id]);
    }), { root: rail, threshold: [0, 0.6] });
    cards.forEach((c) => io.observe(c)); G.off.push(() => { io.disconnect(); Object.values(timers).forEach(clearTimeout); });
    async function read(id) {
      if (seen.has(id)) return; seen.add(id);
      try { const r = await api("POST", `/api/explore/safety/alerts/${enc(id)}/read`); if (G.center) { G.center.shield = r.shield; G.center.newAlerts = r.newAlerts; } Object.values(G.sec).forEach((s) => { if (s && s.safety) s.safety.newAlerts = r.newAlerts; }); paintShield(root, r.shield); } catch { seen.delete(id); }
    }
    // keyboard: the arrow keys move between cards (the rail scrolls; RTL aware)
    on(rail, "keydown", (e) => { const k = { ArrowLeft: 1, ArrowRight: -1 }[e.key]; if (!k) return; e.preventDefault(); const w = cards[0].getBoundingClientRect().width + 12; rail.scrollBy({ left: -k * w * (document.documentElement.dir === "ltr" ? -1 : 1), behavior: RM() ? "auto" : "smooth" }); });
  }
  function bindChecker(root) {
    const f = root.querySelector("#xt-ck"), inp = f.querySelector("input"), box = root.querySelector("#xt-vbox"), wrap = root.querySelector(".vwrap");
    on(root.querySelector("#xt-paste"), "click", async () => {
      try { const t = await navigator.clipboard.readText(); if (t) { inp.value = t.trim().slice(0, 300); f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event("submit", { cancelable: true })); return; } } catch { /* no permission */ }
      inp.focus(); toast(root, T("الصق الرابط في الخانة", "Paste the link in the box"), "", "paste");
    });
    on(f, "submit", async (e) => {
      e.preventDefault(); const q = inp.value.trim(); if (!q) { inp.focus(); return; }
      const go = f.querySelector(".ckgo"); go.disabled = true; f.classList.remove("done"); f.classList.add("scanning"); wrap.classList.remove("show");
      const t0 = Date.now();
      try {
        const v = await api("POST", "/api/explore/safety/check", { q });
        await new Promise((r) => setTimeout(r, RM() ? 0 : Math.max(0, 700 - (Date.now() - t0))));
        if (!root.isConnected) return; G.last = v;
        box.innerHTML = verdict(v); f.classList.add("done"); wrap.classList.add("show");
        const lv = root.querySelector("#xt-live"); if (lv) lv.textContent = `${T("النتيجة", "Result")}: ${T(VD[v.verdict][0], VD[v.verdict][2])}`;
        if (v.verdict === "bad" && !RM()) XK().buzz?.(30);
        box.querySelector("[data-vrep]").onclick = (ev) => sheet({ type: v.type === "handle" ? "impostor" : "link", target: v.q, from: ev.currentTarget });
        const w = box.querySelector("[data-vwarn]"); if (w) w.onclick = async () => { if (await share(T("تنبيه احتيال", "Scam alert"), `#/explore/safety?q=${enc(v.q)}`, T(`انتبه: «${v.q}» ${VD[v.verdict][0]} حسب «مركز الأمان» في مجتمع بلس.`, `Careful: “${v.q}” is ${VD[v.verdict][2].toLowerCase()} according to the Mujtama Plus safety center.`))) toast(root, T("نسخنا التنبيه", "Alert copied"), T("الصقه لأصحابك", "Paste it to your friends")); };
      } catch (err) { box.innerHTML = `<p class="xt-err" role="alert">${h(err.message)}</p>`; wrap.classList.add("show"); }
      finally { f.classList.remove("scanning"); go.disabled = false; }
    });
  }

  /* =================== «بلّغ عن احتيال» (the sheet) =================== */
  const TYPES = [["link", "رابط مزيّف"], ["impostor", "حساب منتحل"], ["doubling", "ضاعف الباي"], ["kyc", "توثيق وهمي"], ["merchant", "تاجر لم يسلّم"], ["other", "أخرى"]];
  function sheet(o = {}) {
    document.querySelector(".rsheet")?.remove(); document.querySelector(".xt-scrim")?.remove();
    const st = { type: o.type || "link", shot: null, anon: true, busy: false };
    const host = view.querySelector(".xt") || document.body;
    host.insertAdjacentHTML("beforeend", `<div class="xt-scrim" aria-hidden="true"></div><div class="rsheet" role="dialog" aria-modal="true" aria-labelledby="xt-rs-h"><i class="grab" aria-hidden="true"></i>
      <form class="rstep" novalidate><div class="rhd"><h2 id="xt-rs-h">${ic("flag")}<span>بلّغ عن احتيال</span></h2><span class="dots3" aria-hidden="true"><i></i><i></i><i></i></span></div>
      ${o.subject ? `<p class="rsub" data-noi18n>${T("عن:", "About:")} <b><bdi>${h(o.subject.name)}</bdi></b></p>` : ""}
      <p class="rq" id="xt-rq1">وش نوع الاحتيال؟</p><div class="rchips" role="radiogroup" aria-labelledby="xt-rq1">${TYPES.map(([k, l]) => `<button type="button" role="radio" class="rch" data-t="${k}" aria-checked="${k === st.type}">${l}</button>`).join("")}</div>
      ${o.subject ? "" : `<label class="rq" for="xt-rt">الرابط أو اسم المستخدم</label><div class="rfield">${ic("link")}<input id="xt-rt" name="t" type="text" dir="ltr" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" value="${h(o.target || "")}" placeholder="pi-example.net/claim"></div>`}
      <label class="rq" for="xt-rn">تفاصيل (اختياري)</label><textarea id="xt-rn" name="n" rows="1" maxlength="500" dir="auto" class="rnote" placeholder="${h(T("أين وصلك؟ ماذا طلب منك؟", "Where did it reach you? What did it ask for?"))}"></textarea>
      <div class="rrow2"><label class="rev">${ic("photo")}<span><b class="rev-t">أضف لقطة شاشة</b><small>اختياري · تساعدنا نتحقّق أسرع</small></span><input type="file" accept="image/*" class="xb-sr" name="f"></label>
        <button type="button" class="anon" role="switch" aria-checked="true"><i class="tg" aria-hidden="true"></i><span>خبّئ اسمي</span></button></div>
      <p class="rerr" role="alert"></p><button class="rsend" type="submit">${ic("flag")}<span>أرسل البلاغ</span></button></form>
      <div class="rdone" tabindex="-1"></div></div>`);
    const sh = host.querySelector(".rsheet"), scrim = host.querySelector(".xt-scrim"), f = sh.querySelector("form"), err = sh.querySelector(".rerr");
    const dots = () => { const t = f.elements.t; const n = [!!st.type, o.subject || (t && t.value.trim()), st.shot || f.elements.n.value.trim()].filter(Boolean).length; sh.querySelectorAll(".dots3 i").forEach((d, k) => d.classList.toggle("on", k < n)); };
    const close = () => { sh.classList.remove("open"); scrim.classList.remove("on"); const done = () => { sh.remove(); scrim.remove(); }; RM() ? done() : setTimeout(done, 450); o.from?.focus?.(); document.removeEventListener("keydown", key, true); };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key === "Tab") { const fs = [...sh.querySelectorAll("button:not([disabled]),input,textarea")].filter((x) => x.offsetParent !== null); if (!fs.length) return; const a = fs[0], z = fs[fs.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    };
    document.addEventListener("keydown", key, true); G.off.push(() => document.removeEventListener("keydown", key, true));
    scrim.addEventListener("click", close);
    sh.querySelector(".rchips").addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (!b) return; st.type = b.dataset.t; sh.querySelectorAll("[data-t]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); dots(); });
    sh.querySelector(".rchips").addEventListener("keydown", (e) => { const k = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!k) return; e.preventDefault(); const bs = [...sh.querySelectorAll("[data-t]")], i = bs.findIndex((x) => x.dataset.t === st.type), n = bs[(i + (document.documentElement.dir === "ltr" && e.key.startsWith("Arrow") && /Left|Right/.test(e.key) ? -k : k) + bs.length) % bs.length]; n.click(); n.focus(); });
    sh.querySelector(".anon").addEventListener("click", (e) => { st.anon = !st.anon; e.currentTarget.setAttribute("aria-checked", String(st.anon)); });
    f.addEventListener("input", dots);
    f.elements.f.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return; const lbl = sh.querySelector(".rev-t"); lbl.textContent = T("نرفع اللقطة…", "Uploading…");
      try { const m = (await api("POST", "/api/media", null, file)).media; st.shot = /^\/media\//.test(m.url || "") ? m.url : null; lbl.textContent = st.shot ? T("أُضيفت اللقطة", "Screenshot added") : T("تعذّر رفع اللقطة", "Couldn't upload it"); sh.querySelector(".rev").classList.toggle("ok", !!st.shot); dots(); }
      catch (er) { lbl.textContent = T("تعذّر رفع اللقطة", "Couldn't upload it"); err.textContent = er.message; }
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); if (st.busy) return; err.textContent = "";
      const target = f.elements.t ? f.elements.t.value.trim() : "";
      if (!o.subject && !target) { err.textContent = T("أضف الرابط أو اسم المستخدم", "Add the link or the username"); f.elements.t.focus(); return; }
      st.busy = true; const b = sh.querySelector(".rsend"); b.disabled = true;
      try {
        const r = await api("POST", "/api/explore/safety/reports", { type: st.type, target: target || null, note: f.elements.n.value.trim() || null, shot: st.shot, anon: st.anon, subject: o.subject ? { kind: o.subject.kind, id: o.subject.id } : null });
        const done = sh.querySelector(".rdone");
        done.innerHTML = `<b class="dst">${ic("shieldok")}<span>وصل بلاغك!</span></b><p data-noi18n>${T(`رقم البلاغ <b dir="ltr">#${nRef(r.ref)}</b> · فريق الأمان يراجعه خلال ٢٤ ساعة، ونحذّر الرواد لو تأكّد.`, `Report <b dir="ltr">#${r.ref}</b> · the safety team reviews it within 24 hours and warns pioneers if it's confirmed.`)}</p>
          ${r.shield && r.shield.reported ? `<span class="pts" data-noi18n>${ic("shield")}<span>${T("+٥ لدرع الرائد", "+5 to your pioneer shield")}</span></span>` : ""}<button type="button" class="rclose">تمّ</button>`;
        sh.classList.add("done"); done.querySelector(".rclose").onclick = close; done.focus();
        if (r.shield && G.center) { G.center.shield = r.shield; const root = view.querySelector(".xs"); if (root) paintShield(root, r.shield); }
        if (!RM()) XK().buzz?.(12);
      } catch (er) { err.textContent = er.message; b.disabled = false; st.busy = false; }
    });
    dots(); void sh.offsetWidth; scrim.classList.add("on"); sh.classList.add("open");
    setTimeout(() => (sh.querySelector(`[data-t="${st.type}"]`) || sh.querySelector("button")).focus({ preventScroll: true }), RM() ? 0 : 120);
  }

  /* =================== the staff queue (#/explore/safety/queue) =================== */
  const TYPE_AR = Object.fromEntries(TYPES);
  async function queue(status) {
    teardown(); document.documentElement.classList.remove("xb-on");
    const hd = typeof UI !== "undefined" && UI.pageHead ? UI.pageHead({ back: ["#/admin", "الإدارة"], title: "بلاغات الاحتيال", icon: "flag" }) : "<h1>بلاغات الاحتيال</h1>";
    view.innerHTML = `<div class="wrap xq">${hd}<div id="xq-b" aria-busy="true"><div class="skel"></div></div></div>`;
    const box = view.querySelector("#xq-b");
    let d; try { d = await api("GET", "/api/admin/explore/safety/reports?status=" + enc(status)); } catch (e) { box.innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => queue(status)); }
    if (!view.contains(box)) return; box.removeAttribute("aria-busy");
    const S = [["open", "مفتوحة"], ["confirmed", "مؤكَّدة"], ["dismissed", "مرفوضة"]];
    box.innerHTML = `<nav class="seg xq-seg" aria-label="حالة البلاغات">${S.map(([k, l]) => `<a href="#/explore/safety/queue${k === "open" ? "" : "?status=" + k}"${k === d.filter ? ' aria-current="page" class="on"' : ""}>${l} <span data-noi18n>(${n0(d.counts[k] || 0)})</span></a>`).join("")}</nav>
      ${d.items.length ? `<div class="list xq-list">${d.items.map((r) => `<div class="card xq-it" data-id="${h(r.id)}"><b data-noi18n>#${nRef(r.ref)} · ${TYPE_AR[r.type] ? h(T(TYPE_AR[r.type], r.type)) : h(r.type)}</b>
        <p><code dir="ltr">${h(r.raw || r.target)}</code>${r.same > 1 ? ` <span class="muted" data-noi18n>${T(r.same === 2 ? "(بلاغان على نفس الهدف)" : `(${n0(r.same)} بلاغات على نفس الهدف)`, `(${r.same} reports on it)`)}</span>` : ""}</p>
        ${r.note ? `<p dir="auto">${h(r.note)}</p>` : ""}${r.shot ? `<p><a href="${h(r.shot)}" target="_blank" rel="noopener">لقطة الشاشة</a></p>` : ""}
        <p class="muted" data-noi18n>${r.anon ? T("المبلّغ أخفى اسمه", "The reporter hid their name") : `<bdi>${h(r.by?.name || "")}</bdi> @${h(r.by?.handle || "")}`} · ${ago(r.at)}</p>
        <div class="xq-row">${r.state !== "confirmed" ? `<button class="btn sm" data-act="confirm">تأكيد: احتيال</button>` : ""}${r.state !== "dismissed" ? `<button class="btn ghost sm" data-act="dismiss">رفض</button>` : ""}${r.state !== "open" ? `<button class="btn ghost sm" data-act="reopen">إعادة فتح</button>` : ""}</div></div>`).join("")}</div>`
        : `<p class="muted">لا بلاغات هنا</p>`}`;
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return; const it = b.closest(".xq-it"); b.disabled = true;
      try { await api("POST", `/api/admin/explore/safety/reports/${enc(it.dataset.id)}`, { action: b.dataset.act }); DK().live("تمّ"); queue(status); } catch (err) { b.disabled = false; if (typeof window.toast === "function") window.toast(err.message); }
    });
  }

  function show(a, b) {
    if (!XK() || !DK()) return;
    if (!DK().online() || (typeof DB !== "undefined" && (!DB.me || DB.me === "u0"))) { location.hash = "#/explore"; return; }
    const key = location.hash;
    if (G.key === key && view.querySelector(":scope > .xt, :scope > .xq")) return; // a store refresh re-routed the same page: keep it
    G.key = key; G.staff = typeof DB !== "undefined" && !!DB.isAdmin;
    if (a === "app" || a === "merchant") return detail(a, b);
    if (a === "safety" && b === "queue") return queue(new URLSearchParams(location.hash.split("?")[1] || "").get("status") || "open");
    return center();
  }
  addEventListener("hashchange", (e) => { G.prev = (e.oldURL || "").replace(/^[^#]*/, ""); });
  window.MPTrust = { section, show, sheet, state: () => ({ sec: G.sec, cat: G.cat, cur: G.cur, center: G.center, last: G.last }), refresh: () => { G.sec = {}; } };
  if (here() && typeof route === "function") route(); // development: every script is on the page, the route may already be waiting
})();
