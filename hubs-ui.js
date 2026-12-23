/* =====================================================================
 * مجتمع بلس — v2.168 feature hubs (lazy chunk «hubs», loaded with any hub screen or «المزيد»)
 * Phase 1 of the page reorganisation: screens that belong together (the wallet, the creator studio, work, learning,
 * safety & privacy, help) now read as ONE place. Every screen of a hub shows the same row of tabs right under its page
 * title, so a member moves between them without going back to «المزيد». Nothing is removed and no address changes:
 * each tab is the existing screen at its existing route. Tabs that need Pi payments are hidden while Pi is off.
 * ===================================================================== */
(function Hubs() {
  /* [route, label, flags]  flags: p = needs Pi payments (hidden while Pi is off) */
  const HUBS = [
    { id: "wallet", t: "المحفظة", tabs: [["mjt", "مجتمع كوين"], ["mjt/earn", "كيف أكسب"], ["mjt/services", "الخدمات"], ["wallet", "محفظة Pi", "p"], ["transfers", "التحويلات", "p"], ["statement", "كشف الحساب", "p"], ["earnings", "الأرباح", "p"], ["supporting", "من أدعمهم", "p"]] },
    { id: "studio", t: "استوديو المنشئ", tabs: [["studio", "الاستوديو"], ["analytics", "التحليلات"], ["drafts", "المسودات"], ["scheduled", "المجدول"], ["series", "السلاسل"], ["collabs", "التعاونات"], ["creator-program", "الصنّاع الموثّقون"], ["fund", "صندوق الدعم"]] },
    { id: "work", t: "العمل", tabs: [["jobs", "الوظائف"], ["cv", "ملفي المهني"], ["talent", "المواهب"], ["contracts", "العقود"], ["teams", "الفرق"], ["reviews", "التقييمات"], ["biz", "أعمال محلية"]] },
    { id: "learn", t: "التعلّم", tabs: [["courses", "الدورات"], ["mentors", "الإرشاد"], ["knowledge", "المكتبة المعرفية"], ["study", "مجموعات الدراسة"], ["exams", "الاختبارات"], ["certificates", "شهاداتي"]] },
    { id: "safety", t: "الأمان والخصوصية", tabs: [["security", "مركز الأمان"], ["privacy", "الخصوصية"], ["protection", "وضع الحماية"], ["mydata", "بياناتي"], ["my-reports", "بلاغاتي"], ["account-log", "سجل حسابي"], ["wellbeing", "الرفاهية الرقمية"]] },
    { id: "help", t: "المساعدة", tabs: [["help", "مركز المساعدة"], ["faq", "الأسئلة الشائعة"], ["tickets", "تذاكر الدعم"], ["policies", "سياسات المحتوى"], ["legal", "الشروط"], ["about", "عن مجتمع بلس"]] }
  ];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tr = (x) => (window.MPI18n?.t ? window.MPI18n.t(x) : x);
  const key = () => location.hash.replace(/^#\/?/, "").split("?")[0].split("&")[0];
  /* the hub and tab for a route: the longest tab route that is the route itself (mjt/earn beats mjt) */
  function hubFor(r) {
    let best = null;
    for (const h of HUBS) for (const tab of h.tabs) if (r === tab[0] && (!best || tab[0].length > best.tab[0].length)) best = { hub: h, tab };
    return best;
  }
  let piOn = null;
  function loadPi() {
    if (piOn !== null || typeof PiAdapter === "undefined" || !PiAdapter.config) return;
    piOn = false;
    PiAdapter.config().then((c) => { const on = !!(c && c.enabled); if (on !== piOn) { piOn = on; document.querySelectorAll("#view .hub-tabs").forEach((n) => n.remove()); paint(); } }).catch(() => { piOn = false; });
  }
  const visible = (tab, cur) => !(tab[2] || "").includes("p") || piOn === true || tab[0] === cur;
  function html(hub, cur) {
    return `<nav class="tabs hub-tabs" data-hub="${hub.id}" aria-label="${esc(tr(hub.t))}">${hub.tabs.filter((t) => visible(t, cur)).map((t) =>
      `<a class="tab${t[0] === cur ? " on" : ""}" href="#/${t[0]}"${t[0] === cur ? ' aria-current="page"' : ""}>${esc(tr(t[1]))}</a>`).join("")}</nav>`;
  }
  /* screens render (and re-render) asynchronously, so the row is placed whenever #view changes and it is missing */
  function paint() {
    const v = document.getElementById("view"); if (!v) return;
    const r = key(), hit = hubFor(r), have = v.querySelector(".hub-tabs");
    if (!hit) { if (have) have.remove(); return; }
    if (have && have.dataset.hub === hit.hub.id && have.querySelector(".tab.on")?.getAttribute("href") === "#/" + r) return;
    if (have) have.remove();
    if (v.querySelector(".skel") && !v.querySelector(".page-head")) return; // still loading: wait for the real screen
    loadPi();
    const head = v.querySelector(".page-head"), wrap = v.querySelector(".wrap");
    if (head) head.insertAdjacentHTML("afterend", html(hit.hub, r));
    else if (wrap) wrap.insertAdjacentHTML("afterbegin", html(hit.hub, r));
    else return;
    /* v2.188.1: centre the current tab by scrolling the ROW sideways only. scrollIntoView({ block: "nearest" }) also scrolled the PAGE
     * whenever the row was above the screen — on back to a hub screen the reader was put near the top instead of where they were
     * (it fought nav.js's scroll restore; jobs-nav). Same physical delta works in RTL and LTR. */
    const on = v.querySelector(".hub-tabs .tab.on"), row = on && on.parentElement;
    if (on && row) { const a = row.getBoundingClientRect(), b = on.getBoundingClientRect(), dx = b.left + b.width / 2 - (a.left + a.width / 2); if (Math.abs(dx) > 1) row.scrollLeft += dx; }
  }
  let q = 0;
  const soon = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; paint(); }); };
  function start() {
    const v = document.getElementById("view"); if (!v) return;
    new MutationObserver(soon).observe(v, { childList: true, subtree: true });
    addEventListener("hashchange", soon);
    soon();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.MPHubs = { hubs: () => HUBS.map((h) => ({ id: h.id, t: h.t, tabs: h.tabs.map((x) => x[0]) })), hubFor: (r) => { const x = hubFor(r); return x ? x.hub.id : null; }, version: "2.168" };
})();
