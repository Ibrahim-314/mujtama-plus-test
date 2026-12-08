/* =====================================================================
 * مجتمع بلس — v2.173 «ملفات الأسبوع» (collections-ui.js + collections.css), the lazy sub-chunk «collections» of «explore»
 * (itself a sub-chunk of «discovery»): its URLs are registered by the explore chunk (tools/build.mjs data-parent), so it costs
 * 0 bytes in the core bundle and in the explore chunk's first paint. Layout = Explore phase-3 mockup A «رف المجلة»:
 *   the shelf (MPCollections.rail, into Explore's #xb-mags below the discovery deck; GET /api/explore/collections): «ملفات الأسبوع»,
 *     «العدد N» with the week's range and a «الأرشيف» link, a rail of tilted magazine covers on a yellow plank (coloured masthead,
 *     week sticker, «جديد» / «لك», «منتقى بعناية» / «جمعناه لك», title, stories and minutes) and the legend of the two stickers.
 *   #/explore/c/<id> — the reader (GET /api/explore/collections/:id): dark stage, segmented progress, close, title, page sticker
 *     «١ / ٦», and a book of pages turned like paper (RTL: the spine on the right, drag the free edge rightwards; LTR mirrors):
 *     cover + «كلمة المحرّر», story, pioneer spotlight, pull-quote, full-bleed photo, end page with the next collection.
 *     Buttons, the arrow / Page keys, Home / End and taps on the page edges turn pages too; «تقليل الحركة» switches pages without
 *     the turn. احفظ (saved in Explore, «محفوظاتي» in the archive — not the saved-posts page) · شارك · «تابع الملف» (toast;
 *     a notification when stories are added).
 *   #/explore/archive[?by=week|topic|saved] — «أرشيف الأعداد»: covers grouped by week (or by topic, or the member's saved ones).
 *   #/explore/editor — staff only, linked from «الإدارة»: create and edit editorial collections («منتقى بعناية»).
 * Motion: transform and opacity only. No Pi price anywhere.
 * ===================================================================== */
(function Collections() {
  if (window.MPCollections) return;
  const DK = () => window.MPDiscovery && MPDiscovery.kit, XK = () => window.MPExplore && MPExplore.kit;
  const G = { off: [], key: null, rail: null, at: 0, cur: null, P: 0, saveT: 0 };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); G.off.push(() => t.removeEventListener(ev, fn, o)); };
  const here = () => /^#\/explore\/(c\/|archive|editor)/.test(location.hash || "");
  const h = (s) => DK().h(s), enc = (s) => DK().enc(s), api = (...a) => DK().api(...a);
  const EN = () => XK().EN(), T = (a, e) => XK().T(a, e), RM = () => XK().RM();
  const rtl = () => document.documentElement.dir !== "ltr";

  /* icons this chunk adds to the album set (same duotone classes) */
  (function sprite() {
    if (document.getElementById("xci-sprite")) return;
    const s = `<symbol id="xbi-stack" viewBox="0 0 24 24"><path d="M4.5 8.5 12 4.5l7.5 4-7.5 4z" class="xf"/><path d="M4.5 8.5 12 4.5l7.5 4-7.5 4zM4.5 12.3 12 16.3l7.5-4M4.5 16 12 20l7.5-4" class="xs"/></symbol><symbol id="xbi-follow" viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4z" class="xf"/><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4zM10 20.6a2.2 2.2 0 0 0 4 0M12 8.6v5M9.5 11.1h5" class="xs"/></symbol><symbol id="xbi-x" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" class="xs"/></symbol><symbol id="xbi-book" viewBox="0 0 24 24"><path d="M3.5 5.5c2.8-1 5.6-.8 8.5.9v13c-2.9-1.7-5.7-1.9-8.5-.9z" class="xf"/><path d="M20.5 5.5c-2.8-1-5.6-.8-8.5.9v13c2.9-1.7 5.7-1.9 8.5-.9z" class="xf xf35"/><path d="M3.5 5.5c2.8-1 5.6-.8 8.5.9 2.9-1.7 5.7-1.9 8.5-.9v13c-2.8-1-5.6-.8-8.5.9-2.9-1.7-5.7-1.9-8.5-.9zM12 6.4v13" class="xs"/><path d="M14.20 10.25Q16.30 9.76 18.40 10.10M15.42 10.06L15.08 13.19M17.06 9.97V12.28Q17.06 13.21 18.02 12.83" class="xs xs16"/><path d="M5.8 10h3.4M5.8 13h2.6" class="xs"/></symbol>`;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="xci-sprite" class="xb-sprite" width="0" height="0" aria-hidden="true" focusable="false">${s}</svg>`);
  })();
  const ic = (n, c) => XK().ic(n, c);

  /* ---------- numbers, dates, words (Arabic-Indic digits in Arabic, Latin in English) ---------- */
  const n0 = (n) => XK().nInt.format(+n || 0);
  const big = (n) => (EN() ? XK().num(n) : (+n >= 1000 ? `${new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 1 }).format(+n / 1000)} ألف` : n0(n)));
  const MON = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"], MON_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function range(a, b) {
    const [, m1, d1] = String(a).split("-").map(Number), [, m2, d2] = String(b).split("-").map(Number);
    if (EN()) return m1 === m2 ? `${MON_EN[m1 - 1]} ${d1}–${d2}` : `${MON_EN[m1 - 1]} ${d1} – ${MON_EN[m2 - 1]} ${d2}`;
    return m1 === m2 ? `${n0(d1)} – ${n0(d2)} ${MON[m1 - 1]}` : `${n0(d1)} ${MON[m1 - 1]} – ${n0(d2)} ${MON[m2 - 1]}`;
  }
  const stories = (n) => T(n === 1 ? "قصة واحدة" : n === 2 ? "قصتان" : n <= 10 ? `${n0(n)} قصص` : `${n0(n)} قصة`, `${n} ${n === 1 ? "story" : "stories"}`);
  const mins = (n, long) => T(long ? (n === 1 ? "دقيقة" : n === 2 ? "دقيقتان" : n <= 10 ? `${n0(n)} دقائق` : `${n0(n)} دقيقة`) : `${n0(n)} د`, long ? `${n} min` : `${n}m`);
  const readers = (n) => T(n === 1 ? "قارئ واحد" : n === 2 ? "قارئان" : n >= 3 && n <= 10 ? `${n0(n)} قرّاء` : `${big(n)} قارئ`, `${XK().num(n)} ${n === 1 ? "reader" : "readers"}`);
  const title = (c) => (EN() && c.titleEn ? c.titleEn : c.title);
  const issueOf = (c) => T(`العدد ${n0(c.issue)}`, `Issue ${c.issue}`);
  /** CSS custom properties for one element (the collection's colour, a photo's focus) */
  const vars = (o) => { const v = Object.entries(o).filter(([, x]) => x).map(([k, x]) => `--${k}:${x}`).join(";"); return v ? ` style="${h(v)}"` : ""; };
  const INK = ["#ffd447", "#ff8a3d", "#3da5ff"];
  const tone = (c) => vars({ cc: c.color, ck: INK.includes(String(c.color).toLowerCase()) ? "var(--xp-ink)" : "var(--xp-white)" });
  const img = (p, size, pos, cls = "", eager = false) => XK().pic(p, size, cls, eager).replace("<img ", `<img${pos ? vars({ op: pos }) : ""} `);
  const cur = (k) => (k === "editorial" ? `<span class="curst ed">${ic("verified")}<span>منتقى بعناية</span></span>` : `<span class="curst au">${ic("sparkle")}<span>جمعناه لك</span></span>`);
  const legend = () => `<p class="howm">${cur("editorial")}<span>من المحرّرين</span>${cur("auto")}<span>من اهتماماتك</span></p>`;

  /** a magazine cover (the shelf: big, with the week and «جديد / لك» stickers; the archive: small) */
  function mag(c, small, k = 0) {
    const label = `${title(c)} — ${c.kind === "editorial" ? T("منتقى بعناية", "Hand-picked") : T("جمعناه لك", "Gathered for you")}${T("، ", ", ")}${stories(c.stories)}`;
    return `<a class="mag xu-card${small ? " sm" : ""}" href="#/explore/c/${enc(c.id)}" data-id="${h(c.id)}" aria-label="${h(label)}"${tone(c)}>
      <span class="mph">${img(c.img, small ? "s" : "m", c.pos, "", !small && k < 2)}</span><span class="mast" aria-hidden="true">ملف الأسبوع</span>
      ${small ? "" : `<b class="iss" aria-hidden="true" data-noi18n><small>${T("أسبوع", "Week")}</small>${T(n0(c.issue), c.issue)}</b><b class="tagst ${c.tag === "for" ? "fy" : "nw"}" aria-hidden="true">${c.tag === "for" ? "لك" : "جديد"}</b>`}
      <span class="mbody" aria-hidden="true" data-noi18n><b class="mt" dir="auto">${h(title(c))}</b><span class="mm"><span>${ic("stack")}<span>${stories(c.stories)}</span></span><span>${ic("clock")}<span>${mins(c.minutes)}</span></span></span></span>
      <span aria-hidden="true">${cur(c.kind)}</span></a>`;
  }

  /* =================== the shelf (on Explore) =================== */
  async function railData(force) {
    if (!force && G.rail && Date.now() - G.at < 60e3) return G.rail;
    G.rail = await api("GET", "/api/explore/collections"); G.at = Date.now(); return G.rail;
  }
  async function rail(el) {
    if (!el || !XK()) return;
    let d; try { d = await railData(); } catch { el.remove(); return; }
    if (!el.isConnected) return;
    el.removeAttribute("aria-busy");
    if (!d.items.length) { el.remove(); return; }
    el.innerHTML = `<div class="xb-sh"><h2 id="xc-h">${ic("book")}<span>ملفات الأسبوع</span>${XK().SQ}</h2><a class="xu-more" href="#/explore/archive">${ic("stack")}<span>الأرشيف</span></a></div>
      <p class="xc-sub" data-noi18n><b>${issueOf(d)}</b><span>${range(d.from, d.to)} · ${T(d.items.length === 1 ? "ملف واحد جديد" : d.items.length === 2 ? "ملفان جديدان" : `${n0(d.items.length)} ملفات جديدة`, `${d.items.length} new ${d.items.length === 1 ? "collection" : "collections"}`)}</span></p>
      <div class="xc-rail" id="xc-rail" role="list" aria-labelledby="xc-h">${d.items.map((c, k) => `<div role="listitem">${mag(c, false, k)}</div>`).join("")}<div role="listitem"><a class="endc" href="#/explore/archive">${ic("stack")}<span>أعداد سابقة</span></a></div></div>
      <div class="plank" aria-hidden="true"></div>${legend()}${d.staff ? `<p class="xc-staff"><a href="#/explore/editor">${ic("sparkle")}<span>حرّر ملفات الأسبوع</span></a></p>` : ""}`;
    el.setAttribute("aria-labelledby", "xc-h"); el.removeAttribute("aria-label");
    el.querySelectorAll(".mag").forEach((m) => m.addEventListener("click", (e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); fly(m, m.getAttribute("href")); }));
  }
  /** the tapped cover grows into the book, then the reader opens (instant with «تقليل الحركة») */
  function fly(el, href) {
    if (RM() || !el.getBoundingClientRect) { location.hash = href; return; }
    const r = el.getBoundingClientRect(), f = document.createElement("div"), im = el.querySelector("img");
    f.className = "xc-fly"; f.innerHTML = im ? `<img src="${h(im.currentSrc || im.src)}" alt="">` : ""; f.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;transform:${getComputedStyle(el).transform};--op:${im ? im.style.getPropertyValue("--op") || "50% 50%" : ""}`;
    el.classList.add("tap"); document.body.appendChild(f); void f.offsetWidth;
    setTimeout(() => { el.classList.remove("tap"); const top = 118, H = Math.max(360, innerHeight - 226); Object.assign(f.style, { left: "14px", top: top + "px", width: innerWidth - 28 + "px", height: H + "px", transform: "none", borderRadius: "28px" }); }, 60);
    setTimeout(() => { location.hash = href; }, 420);
    setTimeout(() => f.remove(), 950);
  }

  /* =================== shared page frame =================== */
  function teardown() { G.off.splice(0).forEach((f) => { try { f(); } catch { /* gone */ } }); clearTimeout(G.saveT); document.documentElement.classList.remove("xc-on", "xg-lock"); }
  addEventListener("hashchange", () => { if (!here()) { teardown(); G.key = null; } });
  const frame = (cls, html, full) => { teardown(); view.innerHTML = `<div class="xb xv xc ${cls}${RM() ? " still" : ""}">${html}</div>`; document.documentElement.classList.add("xb-on", "xv-on"); document.documentElement.classList.toggle("xc-on", !!full); return view.firstElementChild; };
  const back = () => { if (G.prev && G.prev !== location.hash) history.back(); else location.hash = "#/explore"; };
  function toast(root, b, s) {
    const t = root.querySelector(".ptoast"); if (!t) return;
    t.innerHTML = `<i aria-hidden="true">${ic("follow")}</i><span><b>${b}</b>${s ? `<small>${s}</small>` : ""}</span>`;
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2400);
  }

  /* =================== the reader =================== */
  const SEG = ["var(--xp-pink)", "var(--xp-orange)", "var(--xp-sun)", "var(--xp-teal)", "var(--xp-sky)", "var(--xp-vio)"];
  const avSrc = (a) => (!a ? "" : typeof a === "string" ? a : a["200"] || a["400"] || a["64"] || "");
  const face = (u, cls) => { const s = avSrc(u && u.avatar); return s ? `<img class="${cls}" src="${h(s)}" alt="" loading="lazy" decoding="async">` : `<span class="${cls} mono"${vars({ c: u?.color || "var(--xp-vio)" })} aria-hidden="true">${h(((u && u.name) || "؟").trim()[0])}</span>`; };
  const CH_AR = { story: "قصة", pioneer: "رائد مميّز", pioneerF: "رائدة مميّزة", quote: "اقتباس", photo: "صورة" }, CH_EN = { story: "Story", pioneer: "Featured pioneer", pioneerF: "Featured pioneer", quote: "Quote", photo: "Photo" };
  const chLabel = (p, i) => { const k = p.type === "pioneer" && p.label === "f" ? "pioneerF" : p.type; return T(`الفصل ${n0(i)} · ${CH_AR[k]}`, `Chapter ${i} · ${CH_EN[k]}`); };
  const UNIT = { years: ["سنوات", "سنة", "years"], months: ["أشهر", "شهراً", "months"], posts: ["منشورات", "منشوراً", "posts"], followers: ["متابع", "متابع", "followers"], orders: ["طلب شهرياً", "طلب شهرياً", "orders a month"] };
  function fact(f) {
    const v = +f.v || 0, u = UNIT[f.u];
    const val = (f.u === "followers" || v >= 1000 ? big(v) : T(n0(v), String(v))) + (f.plus ? "+" : "");
    const lbl = u ? T(v >= 3 && v <= 10 ? u[0] : u[1], u[2]) : h(f.l || "");
    return `<span><b>${val}</b>${lbl}</span>`;
  }
  function coverPage(c) {
    const ed = c.editor, note = T(c.note, c.noteEn || c.note);
    return `<div class="chp c-cov"${tone(c)}>${img(c.img, "l", c.pos, "fb", true)}
      <div class="mst"><span class="m1">ملف الأسبوع</span><span class="m2" data-noi18n>${T("مجتمع بلس", "Mujtama Plus")} · ${issueOf(c)}</span></div>
      <b class="iss" aria-hidden="true" data-noi18n><small>${T("أسبوع", "Week")}</small>${T(n0(c.issue), c.issue)}</b><b class="tagst ${c.tag === "for" ? "fy" : "nw"}" aria-hidden="true">${c.tag === "for" ? "لك" : "جديد"}</b>
      <div class="cbot"><div class="ttl"><h2 dir="auto">${h(title(c))}</h2><div class="mm" data-noi18n><span>${ic("stack")}<span>${stories(c.stories)}</span></span><span>${ic("clock")}<span>${mins(c.minutes, true)}</span></span>${c.readers ? `<span>${ic("eye")}<span>${readers(c.readers)}</span></span>` : ""}</div></div>
      ${note ? `<div class="ednote">${cur(c.kind)}<div class="eh">${ed ? face(ed, "ea") : `<span class="ea mono" aria-hidden="true">${ic("sparkle")}</span>`}<span><b>${ed ? "كلمة المحرّر" : "لماذا جمعناه؟"}</b><small data-noi18n>${ed ? `<bdi>${h(ed.name)}</bdi>${ed.role ? ` · <bdi>${h(T(ed.role, ed.roleEn || ed.role))}</bdi>` : ""}` : T("جمعناه لك من اهتماماتك", "Gathered from your interests")}</small></span></div>
        <p dir="auto">${h(note)}${ed && ed.sign ? `<span class="sig" data-noi18n>— <bdi>${h(ed.sign)}</bdi></span>` : ""}</p></div>` : ""}</div></div>`;
  }
  function storyPage(p, i) {
    const a = p.author || {};
    return `<div class="chp c-story"><div class="sph">${img(p.img, "m", p.pos)}<span class="chlab" data-noi18n>${chLabel(p, i)}</span></div>
      <div class="stx"><h3 dir="auto">${h(p.title)}</h3>${p.text ? `<p dir="auto">${h(p.text)}</p>` : ""}${p.pull ? `<p class="p2" dir="auto">${h(p.pull)}</p>` : ""}
      <div class="byl">${face(a, "ba")}<span class="bw"><b><bdi>${h(a.name || "")}</bdi>${a.verified || a.badge ? `<span role="img" aria-label="موثّق">${ic("verified")}</span>` : ""}</b><small data-noi18n>${T(`قراءة ${mins(p.readMin, true)}`, `${p.readMin} min read`)}</small></span>
        <a class="rd" href="#/post/${enc(p.post)}"><span>اقرأ كاملة</span>${ic("arrow", "flip")}</a></div></div></div>`;
  }
  function spotPage(p, i) {
    const u = p.user, first = String(u.name || "").split(/\s+/)[0];
    return `<div class="chp c-spot"><span class="chlab dkl" data-noi18n>${chLabel(p, i)}</span>
      <div class="sblob">${p.img ? img(p.img, "m") : face(u, "bf")}</div><b class="sst">${ic("verified")}<span>${p.label === "f" ? "رائدة الأسبوع" : "رائد الأسبوع"}</span></b>
      <h3><a href="#/u/${enc(u.handle)}"><bdi>${h(u.name)}</bdi></a></h3>${p.role || p.place ? `<p class="role">${[p.role, p.place].filter(Boolean).map((x) => `<bdi>${h(x)}</bdi>`).join(" · ")}</p>` : ""}
      ${p.blurb ? `<p class="sq2" dir="auto">${h(p.blurb)}</p>` : ""}<div class="facts" data-noi18n>${p.facts.map(fact).join("")}</div>
      <button type="button" class="sfol" data-fol="${h(u.id)}" aria-pressed="${!!u.following}">${ic(u.following ? "check" : "join")}<span data-noi18n>${u.following ? T(p.label === "f" ? "تتابعها" : "تتابعه", "Following") : T(`تابِع <bdi>${h(first)}</bdi>`, `Follow <bdi>${h(first)}</bdi>`)}</span></button></div>`;
  }
  function quotePage(p, i) {
    const b = p.by || {};
    return `<div class="chp c-quote"><span class="chlab dkl" data-noi18n>${chLabel(p, i)}</span><span class="qm" aria-hidden="true">«</span>
      <blockquote dir="auto">${h(T(p.text, p.textEn || p.text))}</blockquote>
      <div class="qby">${b.avatar ? `<img src="${h(b.avatar)}" alt="" loading="lazy">` : ""}<span><b><bdi>${h(b.name)}</bdi></b>${b.line ? `<small><bdi>${h(b.line)}</bdi></small>` : ""}</span></div>
      <i class="qdot d1" aria-hidden="true"></i><i class="qdot d2" aria-hidden="true"></i><i class="qdot d3" aria-hidden="true"></i></div>`;
  }
  function photoPage(p, i) {
    return `<div class="chp c-photo">${img(p.img, "l", p.pos, "fb")}<span class="chlab" data-noi18n>${chLabel(p, i)}</span>
      <div class="cap">${p.caption ? `<b dir="auto">${h(p.caption)}</b>` : ""}${p.credit ? `<small dir="auto">${h(p.credit)}</small>` : ""}</div></div>`;
  }
  function endPage(c) {
    const nx = c.next;
    return `<div class="chp c-end"><b class="donest">${ic("check")}<span>خلّصت الملف!</span></b><p>تابِع الملف ونخبرك أول ما تنضاف قصة جديدة.</p>
      ${nx ? `<span class="nxl">الملف التالي</span><a class="nxc" href="#/explore/c/${enc(nx.id)}"${tone(nx)}>${img(nx.img, "s", nx.pos)}<span data-noi18n><b dir="auto">${h(title(nx))}</b><small>${stories(nx.stories)} · ${mins(nx.minutes)}</small></span></a>`
        : `<a class="nxc nxa" href="#/explore/archive"><span><b>أرشيف الأعداد</b><small>كل ملف نشرناه، أسبوعاً بأسبوع</small></span></a>`}</div>`;
  }
  const pageOf = (c, p, i) => (p.type === "story" ? storyPage(p, i) : p.type === "pioneer" ? spotPage(p, i) : p.type === "quote" ? quotePage(p, i) : photoPage(p, i));
  function actions(c) {
    return `<button type="button" class="ra" data-act="save" aria-pressed="${!!c.saved}">${ic("bookmark")}<span>${c.saved ? "محفوظ" : "احفظ"}</span></button>
      <button type="button" class="ra" data-act="share">${ic("share")}<span>شارك</span></button>
      <button type="button" class="ra fol${c.following ? " on" : ""}" data-act="follow" aria-pressed="${!!c.following}">${ic(c.following ? "check" : "follow")}<span>${c.following ? "تتابع الملف" : "تابع الملف"}</span></button>`;
  }
  async function reader(id) {
    const root = frame("xr", `<div class="rtop"><div class="psegs" aria-hidden="true"></div><div class="rrow"><button type="button" class="xbtn" id="xr-x" aria-label="إغلاق الملف">${ic("x")}</button><div class="rt"><b dir="auto">&nbsp;</b><small data-noi18n>&nbsp;</small></div><span class="pgc" data-noi18n aria-hidden="true"></span></div></div>
      <div class="book" id="xr-book" tabindex="0" aria-roledescription="${T("ملف", "collection")}" aria-keyshortcuts="ArrowLeft ArrowRight PageUp PageDown Home End"><div class="skel"></div></div>
      <p class="swipehint" aria-hidden="true">${ic("arrow")}<span>اسحب لتقليب الصفحة</span></p>
      <div class="xr-nav"><button type="button" class="xb-sr" data-turn="-1">الصفحة السابقة</button><button type="button" class="xb-sr" data-turn="1">الصفحة التالية</button></div>
      <div class="rbot racts"></div><b class="xr-live xb-sr" aria-live="polite" data-noi18n></b><div class="ptoast" role="status" aria-live="polite"></div>`, true);
    on(root.querySelector("#xr-x"), "click", back);
    on(document, "keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) back(); });
    let c; try { c = await api("GET", "/api/explore/collections/" + enc(id)); } catch (e) { if (!root.isConnected) return; root.querySelector("#xr-book").innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => reader(id)); }
    if (!root.isConnected) return;
    G.cur = c; const pages = [coverPage(c), ...c.pages.map((p, i) => pageOf(c, p, i + 1)), endPage(c)];
    root.querySelector(".rt b").textContent = title(c); root.querySelector(".rt small").textContent = `${T("ملف الأسبوع", "Weekly pick")} · ${issueOf(c)}`;
    root.querySelector(".psegs").innerHTML = pages.map((_, k) => `<i${vars({ c: SEG[k % SEG.length] })}></i>`).join("");
    const book = root.querySelector("#xr-book");
    book.setAttribute("aria-label", title(c));
    book.innerHTML = pages.map((p, k) => `<section class="pg" role="group" aria-roledescription="${T("صفحة", "page")}" aria-label="${T(`${n0(k + 1)} من ${n0(pages.length)}`, `${k + 1} of ${pages.length}`)}"${vars({ z: String(pages.length - k) })}>${p}<i class="curl" aria-hidden="true"></i><i class="pshd" aria-hidden="true"></i></section>`).join("");
    root.querySelector(".racts").innerHTML = actions(c);
    bindReader(root, c, Math.max(0, Math.min(pages.length - 1, c.page && c.page < pages.length - 1 ? c.page : 0)));
  }
  function bindReader(root, c, start) {
    const book = root.querySelector("#xr-book"), pgs = [...book.querySelectorAll(".pg")], segs = [...root.querySelectorAll(".psegs i")], pgc = root.querySelector(".pgc"), live = root.querySelector(".xr-live"), N = pgs.length;
    const fwd = () => (rtl() ? 1 : -1); // RTL: the spine is on the right, the free edge is dragged rightwards to turn forward
    function setP(n, quiet) {
      const was = G.P; G.P = Math.max(0, Math.min(N - 1, n));
      if (document.activeElement !== book && book.contains(document.activeElement)) book.focus({ preventScroll: true }); // focus never stays on a page that turns away
      pgs.forEach((p, k) => { p.classList.toggle("turned", k < G.P); p.style.transform = ""; p.querySelector(".pshd").style.opacity = 0; p.toggleAttribute("inert", k !== G.P); p.setAttribute("aria-hidden", String(k !== G.P)); });
      segs.forEach((s, k) => { s.classList.toggle("done", k < G.P); s.classList.toggle("on", k === G.P); });
      pgc.textContent = T(`${n0(G.P + 1)} / ${n0(N)}`, `${G.P + 1} / ${N}`);
      if (!quiet && was !== G.P) { live.textContent = T(`صفحة ${n0(G.P + 1)} من ${n0(N)}`, `Page ${G.P + 1} of ${N}`); if (!RM()) XK().buzz(8); }
      clearTimeout(G.saveT); G.saveT = setTimeout(() => api("POST", `/api/explore/collections/${enc(c.id)}/read`, { page: G.P }).catch(() => { }), 900);
    }
    G.P = start; setP(start, true);
    // drag: the current page lifts (forward) or the previous one comes back (backward), following the finger
    let x0 = null, y0 = 0, curP = null, dir = 0, pid = null, moved = false;
    on(book, "pointerdown", (e) => { if (e.button > 0 || e.target.closest("a,button")) return; x0 = e.clientX; y0 = e.clientY; curP = null; pid = e.pointerId; moved = false; });
    on(book, "pointermove", (e) => {
      if (x0 === null || e.pointerId !== pid) return; const dx = (e.clientX - x0) * fwd(), dy = e.clientY - y0;
      if (!curP) {
        if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx)) { if (Math.abs(dy) > 12) x0 = null; return; }
        dir = dx > 0 ? 1 : -1; curP = dir > 0 ? pgs[G.P] : pgs[G.P - 1];
        if (!curP || (dir > 0 && G.P === N - 1)) { x0 = null; curP = null; return; }
        moved = true; curP.classList.add("drag"); book.setPointerCapture?.(e.pointerId);
      }
      const t = dir > 0 ? Math.min(1, Math.max(0, dx / 300)) : 1 - Math.min(1, Math.max(0, -dx / 300));
      curP.style.transform = RM() ? "" : `rotateY(${-178 * t * fwd()}deg)`; curP.querySelector(".pshd").style.opacity = RM() ? 0 : Math.min(1, t * 1.4);
    });
    const up = (e) => {
      if (x0 === null || (e && e.pointerId !== pid)) return; const dx = e ? (e.clientX - x0) * fwd() : 0; x0 = null;
      if (!curP) return; curP.classList.remove("drag");
      if (dir > 0 && dx > 90) setP(G.P + 1); else if (dir < 0 && dx < -90) setP(G.P - 1); else setP(G.P, true);
      curP = null;
    };
    on(book, "pointerup", up); on(book, "pointercancel", () => up(null));
    // a tap on the page's outer edges turns it (the next page is on the reading side: left in Arabic, right in English)
    on(book, "click", (e) => {
      if (moved) { moved = false; return; } if (e.target.closest("a,button")) return;
      const r = book.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, nextSide = rtl() ? x < 0.28 : x > 0.72, prevSide = rtl() ? x > 0.72 : x < 0.28;
      if (nextSide) setP(G.P + 1); else if (prevSide) setP(G.P - 1);
    });
    on(book, "keydown", (e) => {
      const k = { ArrowLeft: rtl() ? 1 : -1, ArrowRight: rtl() ? -1 : 1, PageDown: 1, PageUp: -1, " ": 1 }[e.key];
      if (k) { e.preventDefault(); setP(G.P + k); } else if (e.key === "Home") { e.preventDefault(); setP(0); } else if (e.key === "End") { e.preventDefault(); setP(N - 1); }
    });
    root.querySelectorAll("[data-turn]").forEach((b) => on(b, "click", () => setP(G.P + Number(b.dataset.turn))));
    // the pioneer's follow button (the app's own follow, like the album's «رائد مميز»)
    on(book, "click", (e) => {
      const f = e.target.closest("[data-fol]"); if (!f) return;
      const pg = c.pages.find((p) => p.type === "pioneer" && p.user.id === f.dataset.fol), u = pg?.user;
      if (typeof Cmd === "undefined" || !DB.me || DB.me === "u0") { location.hash = "#/u/" + enc(u?.handle || ""); return; }
      if (u && !S.user(u.id)) DK().ensureUsers([u]);
      Cmd.toggleFollow(f.dataset.fol); const onF = !!S.follows(DB.me, f.dataset.fol); if (u) u.following = onF;
      f.setAttribute("aria-pressed", String(onF)); f.innerHTML = `${ic(onF ? "check" : "join")}<span data-noi18n>${onF ? T(pg.label === "f" ? "تتابعها" : "تتابعه", "Following") : T(`تابِع <bdi>${h(String(u.name).split(/\s+/)[0])}</bdi>`, `Follow <bdi>${h(String(u.name).split(/\s+/)[0])}</bdi>`)}</span>`;
      if (!RM()) f.animate?.([{ transform: "scale(.94)" }, { transform: "scale(1.04)" }, { transform: "none" }], { duration: 320 });
      DK().live(onF ? "تمت المتابعة" : "أُلغيت المتابعة");
    });
    // احفظ · شارك · تابع الملف
    on(root.querySelector(".racts"), "click", async (e) => {
      const b = e.target.closest("[data-act]"); if (!b || b.disabled) return; const act = b.dataset.act;
      b.classList.add("press"); setTimeout(() => b.classList.remove("press"), 160);
      if (act === "share") {
        const url = location.origin + location.pathname + "#/explore/c/" + enc(c.id);
        try { if (navigator.share) await navigator.share({ title: title(c), url }); else { await navigator.clipboard.writeText(url); toast(root, T("نسخنا الرابط", "Link copied"), ""); } } catch { /* cancelled */ }
        return;
      }
      b.disabled = true;
      try {
        const want = act === "follow" ? !c.following : !c.saved;
        const r = await api(want ? "POST" : "DELETE", `/api/explore/collections/${enc(c.id)}/${act}`);
        c.following = r.following; c.saved = r.saved; if (G.rail) { const it = G.rail.items.find((x) => x.id === c.id); if (it) { it.following = r.following; it.saved = r.saved; } }
        root.querySelector(".racts").innerHTML = actions(c); root.querySelector(`[data-act="${act}"]`)?.focus();
        if (act === "follow") { if (c.following) toast(root, "تابعت الملف!", T(`نخبرك أول ما تنضاف قصة جديدة لـ«${h(title(c))}»`, `We'll tell you as soon as a new story is added to “${h(title(c))}”`)); DK().live(c.following ? "تتابع الملف الآن" : "ألغيت متابعة الملف"); }
        else { toast(root, c.saved ? T("حفظنا الملف", "Collection saved") : T("أزلناه من محفوظاتك", "Removed from your saved"), c.saved ? T("تجده في «محفوظاتي» بأرشيف الأعداد", "Find it under “My saved” in the archive") : ""); }
      } catch (err) { b.disabled = false; if (typeof window.toast === "function") window.toast(err.message); }
    });
    book.focus({ preventScroll: true });
  }

  /* =================== «أرشيف الأعداد» =================== */
  const BY = [["week", "حسب الأسبوع"], ["topic", "حسب الموضوع"], ["saved", "محفوظاتي"]];
  async function archive(by) {
    by = BY.some((b) => b[0] === by) ? by : "week";
    const root = frame("xa", `<div class="atop"><a class="xbtn bk" href="#/explore" aria-label="رجوع إلى استكشف">${ic("arrow")}</a><div><h1>${ic("stack")}<span>أرشيف الأعداد</span></h1><p>كل ملف نشرناه، أسبوعاً بأسبوع</p></div></div>
      <nav class="seg2" aria-label="ترتيب الأرشيف">${BY.map(([k, l]) => `<a href="#/explore/archive${k === "week" ? "" : "?by=" + k}"${k === by ? ' aria-current="page" class="on"' : ""}>${l}</a>`).join("")}</nav><div id="xa-body" aria-busy="true"><div class="skel"></div></div>`, true);
    let d; try { d = await api("GET", "/api/explore/collections/archive?by=" + by); } catch (e) { if (!root.isConnected) return; root.querySelector("#xa-body").innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => archive(by)); }
    if (!root.isConnected) return;
    const body = root.querySelector("#xa-body"); body.removeAttribute("aria-busy");
    const WN = ["", " c2", " c3"];
    body.innerHTML = !d.groups.length ? `<div class="xa-none"><span class="stk">${ic(by === "saved" ? "bookmark" : "stack")}<span>${by === "saved" ? "لم تحفظ ملفاً بعد" : "لا أعداد سابقة بعد"}</span></span><p>${by === "saved" ? "اضغط «احفظ» في أي ملف لتجده هنا" : "أول عدد في الأرشيف يظهر الأسبوع القادم"}</p></div>`
      : d.groups.map((g, k) => {
        const head = by === "week" ? `<span class="wn${WN[k % 3]}" aria-hidden="true" data-noi18n>${T(n0(g.issue), g.issue)}</span><h2 data-noi18n>${T(`العدد ${n0(g.issue)}`, `Issue ${g.issue}`)}</h2><small data-noi18n>${range(g.from, g.to)}</small>`
          : by === "topic" ? `<span class="wn${WN[k % 3]}" aria-hidden="true">${ic("stack")}</span><h2 data-noi18n><bdi>${h(T(g.name, g.nameEn || g.name))}</bdi></h2><small data-noi18n>${T(g.items.length === 1 ? "ملف واحد" : g.items.length === 2 ? "ملفان" : `${n0(g.items.length)} ملفات`, `${g.items.length} ${g.items.length === 1 ? "collection" : "collections"}`)}</small>`
            : `<span class="wn" aria-hidden="true">${ic("bookmark")}</span><h2>محفوظاتي</h2>`;
        return `<section class="wk"><div class="wkh">${head}</div><div class="wgrid" role="list">${g.items.map((c) => `<div role="listitem">${mag(c, true)}</div>`).join("")}</div></section>`;
      }).join("") + `<div class="xa-leg">${legend()}</div>`;
    body.querySelectorAll(".mag").forEach((m) => on(m, "click", (e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); fly(m, m.getAttribute("href")); }));
  }

  /* =================== the staff editor (#/explore/editor) =================== */
  const CH_TYPES = [["story", "قصة (منشور)"], ["pioneer", "رائد مميّز"], ["quote", "اقتباس"], ["photo", "صورة"]];
  const FIELDS = { story: [["ref", "رقم المنشور"], ["pull", "سطر بارز (اختياري)"]], pioneer: [["ref", "اسم المستخدم (@)"], ["role", "الوصف"], ["place", "المدينة"], ["blurb", "نبذة"]], quote: [["text", "نص الاقتباس"], ["name", "القائل"], ["line", "وصفه"], ["ref", "اسم المستخدم (اختياري)"]], photo: [["img", "الصورة"], ["caption", "التعليق"], ["credit", "العدسة"]] };
  async function editor(cid) {
    teardown(); document.documentElement.classList.remove("xb-on");
    const hd = typeof UI !== "undefined" && UI.pageHead ? UI.pageHead({ back: ["#/admin", "الإدارة"], title: "ملفات الأسبوع", icon: "sparkle" }) : "<h1>ملفات الأسبوع</h1>";
    view.innerHTML = `<div class="wrap xe">${hd}<div id="xe-b" aria-busy="true"><div class="skel"></div></div></div>`;
    const box = view.querySelector("#xe-b");
    let L; try { L = await api("GET", "/api/admin/explore/collections"); } catch (e) { box.innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => editor(cid)); }
    if (!view.contains(box)) return; box.removeAttribute("aria-busy");
    const c = cid === "new" ? { title: "", topic: "", color: L.colors[0], cover: "", pos: "", note: "", noteEn: "", titleEn: "", state: "draft", chapters: [] } : cid ? L.items.find((x) => x.id === cid) : null;
    if (!c) {
      box.innerHTML = `<p class="xe-wk" data-noi18n>${issueOf(L)} · ${range(L.from, L.to)}</p><a class="btn" href="#/explore/editor/new">${ic("sparkle")}<span>ملف جديد</span></a>
        <div class="list xe-list">${L.items.map((x) => `<a class="li" href="#/explore/editor/${enc(x.id)}"><span class="t"><b dir="auto">${h(x.title)}</b><small data-noi18n>${T(`العدد ${n0(x.issue)}`, `Issue ${x.issue}`)} · ${x.kind === "editorial" ? T("منتقى بعناية", "Hand-picked") : T("جمعناه لك", "Gathered for you")} · ${x.state === "published" ? T("منشور", "Published") : T("مسودة", "Draft")} · ${stories(x.chapters.length)}</small></span></a>`).join("") || `<p>لا ملفات بعد</p>`}</div>`;
      return;
    }
    const keys = L.keys || [], opt = (v, l, sel) => `<option value="${h(v)}"${v === sel ? " selected" : ""}>${h(l)}</option>`;
    const keySel = (name, v) => `<select name="${name}"><option value="">—</option>${keys.map((k) => opt(k, k, v)).join("")}</select>`;
    const chRow = (ch, i) => `<fieldset class="card xe-ch" data-i="${i}"><legend data-noi18n>${T(`الفصل ${n0(i + 1)}`, `Chapter ${i + 1}`)}</legend><label>النوع <select name="type">${CH_TYPES.map(([v, l]) => opt(v, l, ch.type)).join("")}</select></label>
      ${(FIELDS[ch.type] || []).map(([k, l]) => `<label>${l} ${k === "img" ? keySel("img", ch.data?.img || "") : k === "text" || k === "blurb" ? `<textarea name="${k}" rows="2">${h((ch.data || {})[k] || "")}</textarea>` : `<input name="${k}" value="${h(k === "ref" ? ch.ref || "" : (ch.data || {})[k] || "")}">`}</label>`).join("")}
      <div class="xe-row"><button type="button" class="btn ghost sm" data-mv="-1">أعلى</button><button type="button" class="btn ghost sm" data-mv="1">أسفل</button><button type="button" class="btn ghost sm" data-rm>حذف</button></div></fieldset>`;
    const draw = () => {
      box.innerHTML = `<form class="xe-f card" id="xe-f"><label>العنوان <input name="title" required maxlength="80" value="${h(c.title)}"></label><label>العنوان بالإنجليزية <input name="titleEn" maxlength="80" dir="ltr" value="${h(c.titleEn || "")}"></label>
        <label>الموضوع <select name="topic"><option value="">—</option>${L.topics.map((t) => opt(t.slug, T(t.name, t.nameEn), c.topic)).join("")}${c.topic && !L.topics.some((t) => t.slug === c.topic) ? opt(c.topic, c.topic, c.topic) : ""}</select></label>
        <label>اللون <select name="color">${L.colors.map((k) => opt(k, k, c.color)).join("")}</select></label><label>صورة الغلاف ${keySel("cover", c.cover || "")}</label><label>موضع الصورة <input name="pos" dir="ltr" placeholder="50% 50%" value="${h(c.pos || "")}"></label>
        <label>كلمة المحرّر <textarea name="note" rows="3" maxlength="500">${h(c.note || "")}</textarea></label><label>كلمة المحرّر بالإنجليزية <textarea name="noteEn" rows="3" dir="ltr" maxlength="500">${h(c.noteEn || "")}</textarea></label>
        <label>الحالة <select name="status">${opt("draft", "مسودة", c.state)}${opt("published", "منشور", c.state)}</select></label>
        <h3>الفصول</h3><div id="xe-chs">${c.chapters.map(chRow).join("")}</div><button type="button" class="btn ghost" id="xe-add">${ic("sparkle")}<span>أضف فصلاً</span></button>
        <div class="xe-row"><button class="btn" type="submit">حفظ</button>${c.id && c.state === "published" ? `<a class="btn ghost" href="#/explore/c/${enc(c.id)}">افتح الملف</a>` : ""}<a class="btn ghost" href="#/explore/editor">رجوع</a></div><p class="xe-msg" role="status"></p></form>`;
    };
    const read = () => {
      const f = box.querySelector("#xe-f"), v = (n) => f.elements[n].value.trim();
      Object.assign(c, { title: v("title"), titleEn: v("titleEn"), topic: v("topic"), color: v("color"), cover: v("cover"), pos: v("pos"), note: v("note"), noteEn: v("noteEn"), state: v("status") });
      c.chapters = [...f.querySelectorAll(".xe-ch")].map((fs) => { const ch = { type: fs.querySelector("[name=type]").value, ref: null, data: {} }; fs.querySelectorAll("input,textarea,select:not([name=type])").forEach((x) => { const val = x.value.trim(); if (!val) return; if (x.name === "ref") ch.ref = val; else ch.data[x.name] = val; }); return ch; });
    };
    draw();
    box.addEventListener("change", (e) => { if (e.target.name === "type") { read(); draw(); } });
    box.addEventListener("click", (e) => {
      if (e.target.closest("#xe-add")) { read(); c.chapters.push({ type: "story", ref: null, data: {} }); draw(); return; }
      const fs = e.target.closest(".xe-ch"); if (!fs) return; const i = +fs.dataset.i;
      if (e.target.closest("[data-rm]")) { read(); c.chapters.splice(i, 1); draw(); }
      const mv = e.target.closest("[data-mv]"); if (mv) { read(); const j = i + Number(mv.dataset.mv); if (j >= 0 && j < c.chapters.length) { [c.chapters[i], c.chapters[j]] = [c.chapters[j], c.chapters[i]]; draw(); } }
    });
    box.addEventListener("submit", async (e) => {
      e.preventDefault(); read(); const msg = box.querySelector(".xe-msg"), b = box.querySelector("[type=submit]"); b.disabled = true;
      try {
        const r = await api(c.id ? "PUT" : "POST", "/api/admin/explore/collections" + (c.id ? "/" + enc(c.id) : ""), { title: c.title, titleEn: c.titleEn, topic: c.topic || null, color: c.color, cover: c.cover || null, pos: c.pos || null, note: c.note, noteEn: c.noteEn, status: c.state, chapters: c.chapters });
        G.rail = null; msg.textContent = "حُفظ الملف"; if (!c.id) { location.hash = "#/explore/editor/" + enc(r.id); return; } Object.assign(c, r); draw(); box.querySelector(".xe-msg").textContent = "حُفظ الملف";
      } catch (err) { msg.textContent = err.message; } finally { const s = box.querySelector("[type=submit]"); if (s) s.disabled = false; }
    });
  }

  function show(a, b) {
    if (!XK() || !DK()) return;
    if (!DK().online() || (typeof DB !== "undefined" && (!DB.me || DB.me === "u0"))) { location.hash = "#/explore"; return; }
    const key = location.hash.split("?")[0] + "|" + (location.hash.split("?")[1] || "");
    if (G.key === key && view.querySelector(":scope > .xc, :scope > .xe")) return; // a store refresh re-routed the same page: keep it
    G.key = key;
    if (a === "c") return reader(b);
    if (a === "editor") return editor(b);
    return archive(new URLSearchParams(location.hash.split("?")[1] || "").get("by"));
  }
  addEventListener("hashchange", (e) => { G.prev = (e.oldURL || "").replace(/^[^#]*/, ""); });
  window.MPCollections = { rail, show, state: () => ({ rail: G.rail, cur: G.cur, page: G.P }), refresh: () => railData(true) };
  if (here() && typeof route === "function") route(); // development: every script is on the page, the route may already be waiting
})();
