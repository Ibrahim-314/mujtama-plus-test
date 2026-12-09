/* v2.184 «تصميم تفاصيل المنشور» — the design layer of the post page (#/post/<id>). A sub-chunk of discovery (post-ui.js +
 * post.css), so nothing lands in the core bundle or core CSS. It decorates in place the page Views.post (app.js) drew: every id,
 * data-attribute and handler stays the core's (#cin, #csend, #csearch, #sum, [data-sort], [data-reply], [data-cr], [data-accept],
 * [data-crep], data-ui="back", the post's action buttons). Design only — no new feature, nothing removed:
 *  • a sticky bar: back · «المنشور» · share + more (the post's own [data-share] / [data-more] handlers);
 *  • the post without its card frame (.pd-post) and a stats line (reactions · comments · reposts · views — the store's own numbers)
 *    above the action bar; the line follows the bar when patchPost() redraws it, and hides with the wellbeing «إخفاء الأعداد»;
 *  • comment bubbles + reply thread lines + the accepted answer are CSS only (post.css), so #csearch's redraw keeps them;
 *  • the sort buttons as toggle pills (role="group" + aria-pressed), the discussion search with an icon;
 *  • the compose bar: my avatar · rounded input · icon send (aria-label «إرسال»), and a «ردّ على فلان ✕» chip while replying —
 *    the core keeps the reply target on #cin (data-re); ✕ only clears it and restores the placeholder. */
(function PostDetail() {
  if (typeof Views === "undefined" || !Views.post || window.MPPostDetail) return;
  const ic = (n, c) => UI.icon(n, c), num = (n) => (UI.num ? UI.num(n) : String(n));
  const SEND = '<svg class="ic pd-si" viewBox="0 0 24 24" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>';
  /* reactions · comments · reposts · views, only the ones above zero (real numbers from the store, nothing estimated) */
  function stats(card, p) {
    const acts = card.querySelector(".actions"); if (!acts) return;
    const en = window.MPI18n && MPI18n.current() === "en";
    const n = [[S.reactionsOf(p.id).length, "تفاعل", "reaction"], [S.commentsOf(p.id).length, "تعليق", "comment"], [S.repostsOf(p.id) || 0, "إعادة نشر", "repost"], [+p.views || 0, "مشاهدة", "view"]].filter((x) => x[0] > 0);
    const html = n.map(([v, a, e]) => `<span><b>${num(v)}</b> <span>${en ? e + (v === 1 ? "" : "s") : a}</span></span>`).join('<i aria-hidden="true">·</i>');
    let el = card.querySelector(".pd-stats");
    if (!html) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "pd-stats"; }
    el.toggleAttribute("data-noi18n", en);
    if (el.nextElementSibling !== acts) acts.before(el);
    if (el.dataset.k !== html) { el.dataset.k = html; el.innerHTML = html; if (!en) tr(el); }
  }
  const tr = (el) => { try { if (window.MPI18n && MPI18n.current() !== "ar") MPI18n.apply(el); } catch { /* i18n is optional */ } };
  function decorate(pid) {
    const p = S.post(pid), w = view.querySelector(":scope > .wrap"); if (!p || !w || w.classList.contains("pd") || !w.querySelector("#clist")) return;
    w.classList.add("pd");
    /* sticky bar — the core's back link stays the same element (data-ui="back", its href and handler) */
    const hd = w.querySelector(":scope > .page-head"), back = hd?.querySelector("a.back");
    if (back) {
      hd.classList.add("pd-top"); back.classList.add("pd-ib"); back.setAttribute("aria-label", "رجوع"); back.innerHTML = ic("back");
      hd.insertAdjacentHTML("beforeend", `<h2 class="pd-t">المنشور</h2><button type="button" class="pd-ib" data-share="${p.id}" aria-label="مشاركة">${ic("share")}</button><button type="button" class="pd-ib" data-more="${p.id}" aria-label="المزيد">${ic("more")}</button>`);
    }
    const card = w.querySelector(":scope > .card");
    if (card && !card.classList.contains("cm-sec")) { card.classList.add("pd-post"); stats(card, p); new MutationObserver(() => { if (card.isConnected) stats(card, p); }).observe(card, { childList: true, subtree: true }); }
    /* sort: toggle pills in a labelled group */
    const seg = w.querySelector(".cm-sec .seg");
    if (seg) { seg.classList.add("pd-sort"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "ترتيب التعليقات"); seg.querySelectorAll("[data-sort]").forEach((b) => { b.type = "button"; b.setAttribute("aria-pressed", String(b.classList.contains("on"))); }); }
    const q = w.querySelector("#csearch");
    if (q) { const l = document.createElement("label"); l.className = "pd-q"; l.innerHTML = ic("search"); q.before(l); l.append(q); q.setAttribute("aria-label", q.placeholder); }
    /* compose bar */
    const bar = view.querySelector(":scope > .chatbar"), cin = bar?.querySelector("#cin"), send = bar?.querySelector("#csend");
    if (!cin || !send) return;
    bar.classList.add("pd-cb"); const me = S.me && S.me();
    if (me && typeof av === "function") bar.insertAdjacentHTML("afterbegin", av(me, "sm pd-me").replace(/^<a href="[^"]*"/, '<span aria-hidden="true"').replace(/<\/a>$/, "</span>"));
    const ph = cin.placeholder; cin.setAttribute("aria-label", ph);
    send.classList.add("pd-send"); send.setAttribute("aria-label", "إرسال"); send.innerHTML = SEND;
    const chip = () => {
      const id = cin.dataset.re, b = id && view.querySelector(`[data-reply="${CSS.escape(id)}"]`); let c = bar.querySelector(".pd-rc");
      if (!b) { c?.remove(); return; }
      if (!c) { c = document.createElement("div"); c.className = "pd-rc"; bar.append(c); }
      if (c.dataset.re === id) return; c.dataset.re = id;
      c.innerHTML = `<span>ردّ على</span> <bdi>${esc(b.dataset.name || "")}</bdi><button type="button" class="pd-rx" aria-label="إلغاء الرد"><svg class="ic pd-si" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`; tr(c);
      c.querySelector(".pd-rx").onclick = () => { delete cin.dataset.re; cin.placeholder = ph; c.remove(); cin.focus(); };
    };
    new MutationObserver(chip).observe(cin, { attributes: true, attributeFilter: ["data-re"] });
  }
  const _post = Views.post;
  Views.post = function (pid) { const r = _post.apply(this, arguments); try { decorate(pid); } catch (e) { console.warn("post design", e); } return r; };
  window.MPPostDetail = { decorate };
  /* the chunk can land after the page was drawn (a warm open before discovery finished): decorate it in place */
  const m = /^#\/post\/([^/?]+)/.exec(location.hash); if (m) try { decorate(decodeURIComponent(m[1])); } catch { /* drawn again on the next route */ }
})();
