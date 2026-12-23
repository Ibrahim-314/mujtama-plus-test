/* AI assistant «المساعد الذكي» UI (phase 42). Lazy chunk `assistant` (loaded by the `ai` chunk). Contract: docs/integration/p42.md.
 * • «✨ المساعد» next to the post composer (#txt) and the comment box (#cin). Non-subscriber → the existing «مجتمع بلس Plus» upsell
 *   (v2.188: no Plus → link to #/membership; no connection → link to #/aihub; BYOK on the AI Core) + «المساعد الذكي غير مفعّل بعد». Subscriber → sheet: rephrase / improve / shorter / polite,
 *   polite reply suggestions (comment box), ask the community (cited answer), semantic search, and «ما الذي يراه المساعد؟».
 * • Suggestions are never applied silently: the user taps «استخدام». No inline handlers (CSP); CSS lives in this chunk. */
(function AssistantUI() {
  const api = (m, p, b) => Remote.api(m, p, b);
  const on = () => typeof Remote !== "undefined" && Remote.on && typeof DB !== "undefined" && DB.me;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const T = (s) => (window.MPI18n ? window.MPI18n.t(s) : s);
  const OFF = "المساعد الذكي غير مفعّل بعد";
  const go = (msg, href, lbl) => sheet(`<div role="status"><p>${esc(T(msg))}</p><a class="btn" href="${href}">${esc(T(lbl))}</a></div>`); // v2.188: Plus → #/membership, no connection → #/aihub
  const MODES = [["rephrase", "إعادة صياغة"], ["improve", "تحسين"], ["shorter", "أقصر"], ["polite", "أكثر تهذيباً"]];
  const errText = (e) => ({ not_configured: OFF, vault_not_configured: OFF, plus_required: "المساعد لأعضاء Plus — يعمل بحسابك الخاص لدى مزوّد الذكاء", no_connection: "اربط حسابك لدى مزوّد ذكاء من مركز الذكاء", needs_relink: "أعد ربط حسابك في مركز الذكاء", private_content: "لا يُرسل المساعد المحتوى غير العام", rate_limited: "تمهّل قليلاً" }[e?.code] || e?.message || "تعذّر الوصول إلى المساعد"); // v2.188: BYOK (AI Core)
  let me = null, cfg = null, meP = null;
  const load = (force) => { if (!on()) return Promise.resolve(null); if (force || !meP) meP = Promise.all([api("GET", "/api/assistant/me"), api("GET", "/api/assistant/config")]).then(([m, c]) => { me = m; cfg = c; return m; }).catch(() => (meP = null)); return meP; };

  const st = document.createElement("style");
  st.textContent = `.mp-asb{border:1px solid var(--line);background:var(--card,transparent);color:var(--accent);font:inherit;font-size:var(--fs-sm);border-radius:999px;padding:4px 10px;cursor:pointer;margin-block:6px;flex:none}
.mp-as-acts{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.mp-as-acts .btn{font-size:var(--fs-sm);padding:6px 10px}.mp-as-out{border-inline-start:3px solid var(--accent);padding-inline-start:8px;white-space:pre-wrap;margin:8px 0}
.mp-as-lbl{font-size:var(--fs-xs);color:var(--muted)}.mp-as-sug{display:block;width:100%;text-align:start;margin:6px 0}.mp-as-src{display:block;font-size:var(--fs-sm);color:inherit;margin:4px 0}.mp-as-cite{font-size:11px;color:var(--accent);margin-inline-start:4px}
.mp-as-why li{margin:4px 0}.mp-as-row{display:flex;gap:6px;margin-top:8px}.mp-as-row input{flex:1}`;
  document.head.appendChild(st);

  /* ---------- the button inside the composer ---------- */
  function attach(root = document) {
    root.querySelectorAll?.("textarea[data-mp-assist]:not([data-mpas]), input#cin:not([data-mpas])").forEach((f) => {
      f.dataset.mpas = "1";
      const b = document.createElement("button"); b.type = "button"; b.className = "mp-asb"; b.innerHTML = window.UI ? UI.icon("sparkle", "xs") : ""; b.append(" " + T("المساعد").replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "")); // v2.32: sprite icon, not an emoji b.setAttribute("aria-label", T("المساعد الذكي"));
      b.addEventListener("click", () => open(f));
      f.after(b);
    });
  }
  const obs = new MutationObserver(() => attach());
  obs.observe(document.body, { childList: true, subtree: true });
  attach();

  async function open(field) {
    if (!on()) return toast(T("سجّل الدخول لاستخدام المساعد"));
    await load(true);
    if (!me?.entitled) { if (typeof closeSheet === "function") closeSheet(); go("المساعد لأعضاء Plus — يعمل بحسابك الخاص لدى مزوّد الذكاء", "#/membership", "العضوية"); return; }
    if (!me.available) { go(me.vault && !me.vault.configured ? OFF : "اربط حسابك لدى مزوّد ذكاء من مركز الذكاء", "#/aihub", "مركز الذكاء"); return; }
    const comment = field.id === "cin", postId = (/^#\/post\/([^/?]+)/.exec(location.hash) || [])[1];
    const s = sheet(`<div id="mp-as-sheet"><h3><svg class="ic hi" aria-hidden="true"><use href="#i-sparkle"/></svg>${esc(T("المساعد الذكي"))}</h3>
      ${me.available ? "" : `<p class="muted" role="status" id="mp-as-off">${esc(T(OFF))}</p>`}
      <div class="mp-as-acts">${MODES.map(([k, l]) => `<button class="btn ghost" type="button" data-mode="${k}">${esc(T(l))}</button>`).join("")}${comment && postId ? `<button class="btn ghost" type="button" id="mp-as-rep">${esc(T("اقترح ردوداً مهذبة"))}</button>` : ""}</div>
      <div class="mp-as-row"><input id="mp-as-q" maxlength="500" placeholder="${esc(T("اسأل المجتمع أو ابحث…"))}" dir="auto"><button class="btn" type="button" id="mp-as-ask">${esc(T("اسأل"))}</button><button class="btn ghost" type="button" id="mp-as-find">${esc(T("بحث"))}</button></div>
      <div id="mp-as-res" role="status" aria-live="polite"></div>
      <p class="mp-as-lbl"><a href="#" id="mp-as-why">${esc(T("ما الذي يراه المساعد؟"))}</a>${me.usage ? ` · ${esc(T("استخدامك هذا الشهر"))} ${me.usage.pct}%` : ""}</p></div>`);
    const res = s.querySelector("#mp-as-res");
    const busy = (b, f) => async () => { if (b.disabled) return; b.disabled = true; res.textContent = T("جارٍ التفكير…"); try { await f(); } catch (e) { res.textContent = T(errText(e)); if (["plus_required", "no_connection", "needs_relink"].includes(e.code)) { me = null; meP = null; } } finally { b.disabled = false; } };
    const use = (text) => { field.value = text; field.dispatchEvent(new Event("input", { bubbles: true })); closeSheet(); field.focus(); toast(T("أُدرج المقترح، راجعه قبل النشر")); };
    s.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", busy(b, async () => {
      if (!field.value.trim()) { res.textContent = T("اكتب نصاً أولاً"); return; }
      const r = await api("POST", "/api/assistant/write", { text: field.value, mode: b.dataset.mode });
      res.innerHTML = `<div class="mp-as-out" dir="auto"></div><div class="mp-as-lbl">${esc(T(r.label))}</div><div class="mp-as-row"><button class="btn" type="button" id="mp-as-use">${esc(T("استخدام"))}</button></div>`;
      res.querySelector(".mp-as-out").textContent = r.text;
      res.querySelector("#mp-as-use").addEventListener("click", () => use(r.text));
    })));
    const rep = s.querySelector("#mp-as-rep");
    rep?.addEventListener("click", busy(rep, async () => {
      const r = await api("POST", "/api/assistant/replies", { kind: "post", id: postId, draft: field.value || undefined });
      res.innerHTML = `<div class="mp-as-lbl">${esc(T(r.label))}</div>` + r.suggestions.map((_, i) => `<button class="btn ghost mp-as-sug" type="button" data-i="${i}" dir="auto"></button>`).join("");
      res.querySelectorAll(".mp-as-sug").forEach((b) => { b.textContent = r.suggestions[+b.dataset.i]; b.addEventListener("click", () => use(r.suggestions[+b.dataset.i])); });
    }));
    const q = s.querySelector("#mp-as-q"), ask = s.querySelector("#mp-as-ask"), find = s.querySelector("#mp-as-find");
    ask.addEventListener("click", busy(ask, async () => {
      const r = await api("POST", "/api/assistant/ask", { q: q.value });
      if (!r.points.length) { res.textContent = T(r.note || "لا توجد إجابة"); return; }
      res.innerHTML = r.points.map((p) => `<div class="mp-as-out" dir="auto"><span></span>${p.cites.map((c) => `<span class="mp-as-cite">[${esc(c)}]</span>`).join("")}</div>`).join("") +
        `<div class="mp-as-lbl">${esc(T(r.grounded === "extractive" ? "مقتطفات حرفية من محتوى المجتمع" : r.label))} · ${esc(T("المصادر"))}</div>` +
        r.sources.filter((x) => x.cited).map((x) => `<a class="mp-as-src" href="${esc(x.href)}" dir="auto"><b>[${esc(x.id)}]</b> <span></span></a>`).join("");
      res.querySelectorAll(".mp-as-out > span:first-child").forEach((el, i) => { el.textContent = r.points[i].text; });
      res.querySelectorAll(".mp-as-src span").forEach((el, i) => { el.textContent = r.sources.filter((x) => x.cited)[i].snippet; });
      res.querySelectorAll(".mp-as-src").forEach((a) => a.addEventListener("click", closeSheet));
    }));
    find.addEventListener("click", busy(find, async () => {
      const r = await api("POST", "/api/assistant/search", { q: q.value });
      if (!r.items.length) { res.textContent = T("لا نتائج"); return; }
      res.innerHTML = r.items.map(() => `<a class="mp-as-src" dir="auto"></a>`).join("");
      res.querySelectorAll(".mp-as-src").forEach((a, i) => { a.href = r.items[i].href; a.textContent = r.items[i].snippet; a.addEventListener("click", closeSheet); });
    }));
    s.querySelector("#mp-as-why").addEventListener("click", (e) => { e.preventDefault(); why(); });
    window.MPI18n?.apply(s);
  }

  /* ---------- transparency sheet ---------- */
  async function why() {
    if (!cfg) await load(true);
    const t = cfg?.transparency; if (!t) return toast(T(OFF));
    const s = sheet(`<div id="mp-as-why-s" class="mp-as-why"><h3>${esc(t.title)}</h3>
      <ul>${t.actions.map((a) => `<li><b>${esc(a.label)}:</b> ${esc(a.sends.join("، "))}</li>`).join("")}</ul>
      <h4>${esc(T("لا يرى أبداً"))}</h4><ul>${t.never.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <p class="muted">${esc(t.storage)}</p><p class="muted">${esc(t.control)}</p>
      <p class="muted">${esc(cfg.available ? T("المزود") + ": " + cfg.provider : T(OFF))}</p><button class="btn ghost" type="button" id="mp-as-ok">${esc(T("حسناً"))}</button></div>`);
    s.querySelector("#mp-as-ok").addEventListener("click", closeSheet);
    window.MPI18n?.apply(s);
  }

  /* ---------- v2.187 «مساعد بلس»: the ✨ button on every page (bootstrap only; the sheet + chat are the lazy `plusai` chunk,
   * fetched on the first tap). It sits at the inline-end corner above whatever is fixed at the bottom of the screen (the bottom
   * bar, a chat / comment compose bar), measured on each route change and when the bars slide, so it never covers them. ---------- */
  let lastField = null;
  document.addEventListener("focusin", (e) => { const t = e.target; if (t && t.matches?.("textarea, input#cin, input#mi") && !t.closest("#sheet")) lastField = t; });
  const HIDE = /^#\/(shorts|clips|city)(?:[/?]|$)/;
  const fab = document.createElement("button");
  fab.type = "button"; fab.id = "pl-fab"; fab.className = "pl-fab"; fab.hidden = true;
  fab.setAttribute("aria-haspopup", "dialog"); fab.setAttribute("aria-label", T("مساعد بلس وأدوات هذه الصفحة")); fab.title = T("مساعد بلس");
  fab.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-sparkle"/></svg>';
  st.textContent += `.pl-fab{position:fixed;z-index:19;inset-inline-end:max(12px,calc(50% - var(--col) / 2 + 12px));bottom:calc(16px + env(safe-area-inset-bottom));transform:translateY(calc(16px - var(--pl-b,90px)));width:48px;height:48px;padding:0;border:0;border-radius:16px;display:grid;place-items:center;cursor:pointer;color:var(--accent-ink);background:var(--elev);box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 22%,transparent),0 10px 24px -10px color-mix(in srgb,var(--accent) 60%,transparent),var(--sh-1);transition:transform .3s var(--ease),opacity .2s;-webkit-tap-highlight-color:transparent}
.pl-fab .ic{width:24px;height:24px;stroke-width:2}.pl-fab::after{content:"";position:absolute;inset:-4px;border-radius:20px}.pl-fab:active{transform:translateY(calc(16px - var(--pl-b,90px))) scale(.92)}.pl-fab:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.pl-fab[hidden]{display:none}body.calm .pl-fab,body.composing .pl-fab{opacity:0;pointer-events:none}
@media (min-width:760px){.pl-fab{inset-inline-end:calc(100% - max(96px,calc(50% - 310px)) - var(--col) + 16px)}}@media (min-width:1180px){.pl-fab{inset-inline-end:calc(100% - var(--cx,250px) - var(--col) + 16px)}}
@media (prefers-reduced-motion:reduce){.pl-fab{transition:none}}`;
  let avoid = [];
  const SKIP = "#pl-fab, #sheet, .sheet, .toast, .mp-swipe, .mp-skip, #nf-toasts, .ptr, .mp-off";
  /** fixed / sticky boxes in the lower part of the screen (bottom bar, compose bars, players); refreshed per route */
  function scan() {
    const H = innerHeight; avoid = [];
    for (const el of document.querySelectorAll("body > *, #view > *, #view > * > *, #view > * > * > *, .chatbar, .bottomnav")) {
      if (el.matches(SKIP) || el.closest("#sheet")) continue;
      const cs = getComputedStyle(el); if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      const r = el.getBoundingClientRect(); if (r.width < 40 || r.height < 20 || r.height > H * 0.6 || r.bottom < H * 0.55) continue;
      avoid.push(el);
    }
  }
  /* v2.188.1: the lift above the bottom bar is a transform (translateY of --pl-b), not `bottom`: moving `bottom` while the bar hides and
   * shows on scroll was a layout shift on every scroll step (home CLS 0.038, all from #pl-fab); a transform is not one */
  function place() {
    if (fab.hidden) return;
    const H = innerHeight, f = fab.getBoundingClientRect(); let occ = 0;
    for (const el of avoid) {
      if (!el.isConnected) continue; const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) continue;
      const r = el.getBoundingClientRect(); if (!r.width || r.top >= H - 1 || r.bottom < H * 0.8 || r.right < f.left - 4 || r.left > f.right + 4) continue; // v2.200: only boxes anchored near the bottom lift the button (a sticky tab row mid-screen is not a bottom bar)
      occ = Math.max(occ, H - r.top);
    }
    fab.style.setProperty("--pl-b", Math.round((occ ? occ + 12 : 16)) + "px");
  }
  function sync() {
    const show = on() && (typeof DB === "undefined" || DB.onboarded !== false) && !HIDE.test(location.hash) && !document.body.classList.contains("ob");
    fab.hidden = !show; if (!show) return;
    if (!fab.isConnected) document.body.appendChild(fab);
    scan(); place();
  }
  let pt = 0; const soon = () => { clearTimeout(pt); pt = setTimeout(sync, 60); setTimeout(sync, 700); };
  fab.addEventListener("click", async () => {
    fab.setAttribute("aria-busy", "true");
    try { if (!window.MPPlusAI) await window.MPChunks?.load("plusai"); window.MPPlusAI ? window.MPPlusAI.open({ field: lastField && lastField.isConnected ? lastField : null, opener: fab }) : toast(T("تعذّر فتح مساعد بلس")); }
    catch { toast(T("تعذّر فتح مساعد بلس")); } finally { fab.removeAttribute("aria-busy"); }
  });
  addEventListener("hashchange", soon); addEventListener("resize", soon);
  new MutationObserver(() => { place(); setTimeout(place, 320); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  let vt = 0; const rescan = () => { clearTimeout(vt); vt = setTimeout(() => { if (!fab.hidden) { scan(); place(); } }, 120); };
  const vw = document.getElementById("view"); if (vw) new MutationObserver(rescan).observe(vw, { childList: true });
  new MutationObserver(rescan).observe(document.body, { childList: true });
  soon();

  window.MPAssistant = { open, why, refresh: () => load(true), attach, field: () => (lastField && lastField.isConnected ? lastField : null), fab: sync, version: "2.187.0" };
  load();
})();
