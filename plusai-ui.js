/* v2.187 «مساعد بلس» — the ✨ sheet and the chat (lazy chunk `plusai` + plusai.css, fetched on the first ✨ tap; the button
 * itself is the tiny bootstrap in assistant-ui.js). Server: GET /api/assistant/chat/state, POST /api/assistant/chat,
 * POST /api/assistant/tool (services/assistant.js). The sheet offers the tools that fit the page — a post (summarize · explain ·
 * reply idea), a job (summary · fit tips), a course or lesson (explain · quiz), a text field (rephrase · improve · shorter ·
 * polite) — plus «اسأل مساعد بلس». Every link shown comes from the server's sources (never from the model's text). Off →
 * an honest «غير مفعّل بعد», nothing sold. No inline handlers (CSP); nothing is stored; the chat lives in memory only. */
(function PlusAI() {
  const api = (m, p, b) => Remote.api(m, p, b);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const T = (s) => (window.MPI18n ? window.MPI18n.t(s) : s);
  const en = () => document.documentElement.lang === "en";
  const ic = (n, c = "") => `<svg class="ic ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const SEND = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BACK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const NAME = "مساعد بلس", OFF = "مساعد بلس غير مفعّل بعد";
  const ERR = { not_configured: OFF, vault_not_configured: OFF, plus_required: "مساعد بلس لأعضاء Plus — يعمل بحسابك الخاص لدى مزوّد الذكاء", subscription_required: "مساعد بلس لأعضاء Plus — يعمل بحسابك الخاص لدى مزوّد الذكاء", no_connection: "اربط حسابك لدى مزوّد ذكاء من مركز الذكاء لتبدأ", needs_relink: "أعد ربط حسابك في مركز الذكاء", private_content: "لا يُرسل المساعد المحتوى غير العام", rate_limited: "تمهّل قليلاً ثم أعد المحاولة", quota: "انتهى رصيدك لدى المزوّد", bad_key: "مفتاحك لدى المزوّد لم يعد صالحاً — حدّثه في مركز الذكاء", provider_error: "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً" }; // v2.188: BYOK (AI Core) — no app allowance, no app caps
  const errMsg = (e) => T(ERR[e?.code] || e?.message || ERR.provider_error);
  const TOOLS = {
    summarize: { i: "doc", t: "لخّص", d: "أهم النقاط في ثوانٍ" },
    explain: { i: "bulb", t: "اشرح ببساطة", d: "الفكرة والمصطلحات" },
    reply: { i: "comment", t: "فكرة رد", d: "ردود مهذبة تختار منها" },
    fit: { i: "target", t: "هل تناسبني؟", d: "نصائح لتجهيز طلبك" },
    quiz: { i: "cap", t: "اختبرني", d: "ثلاثة أسئلة قصيرة" },
    rephrase: { i: "refresh", t: "إعادة صياغة", d: "المعنى نفسه بأسلوب آخر" },
    improve: { i: "pen", t: "تحسين", d: "إملاء ووضوح" },
    shorter: { i: "list", t: "أقصر", d: "الفكرة باختصار" },
    polite: { i: "heart", t: "أكثر تهذيباً", d: "نبرة ألطف" }
  };
  const KIND = { post: ["doc", "منشور"], comment: ["comment", "تعليق"], community: ["users", "مجتمع"], job: ["brief", "وظيفة"], course: ["cap", "دورة"], page: ["compass", "صفحة في التطبيق"] };
  const SUGGEST = ["وش الوظائف المتاحة في البرمجة؟", "أبغى دورة للمبتدئين", "مجتمعات عن التقنية", "كيف أغيّر لغة التطبيق؟"];
  const dec = (x) => { try { return decodeURIComponent(x); } catch { return x; } };

  let state = null, stateP = null, opener = null, field = null, busy = false;
  const convo = []; // { role: "user" | "assistant", content, sources?, err?, grounded? } — memory only
  const loadState = (force) => (force || !stateP ? (stateP = api("GET", "/api/assistant/chat/state").then((s) => (state = s)).catch(() => { stateP = null; return (state = null); })) : stateP);

  /** what the current page is about → its tools */
  function pageCtx() {
    const h = location.hash; let m;
    if ((m = /^#\/post\/([^/?]+)/.exec(h))) return { kind: "post", id: dec(m[1]), label: "هذا المنشور", tools: ["summarize", "explain", "reply"] };
    if ((m = /^#\/job\/([^/?]+)\/?(?:\?|$)/.exec(h))) return { kind: "job", id: dec(m[1]), label: "هذه الوظيفة", tools: ["summarize", "fit"] };
    if ((m = /^#\/course\/([^/?]+)\/learn\/([^/?]+)/.exec(h))) return { kind: "lesson", id: dec(m[2]), label: "هذا الدرس", tools: ["explain", "quiz"] };
    if ((m = /^#\/course\/([^/?]+)\/?(?:\?|$)/.exec(h)) && m[1] !== "new") return { kind: "course", id: dec(m[1]), label: "هذه الدورة", tools: ["explain", "quiz"] };
    return null;
  }
  const writeField = () => {
    const f = field && field.isConnected ? field : document.querySelector("#cm-ta, #cin, textarea[data-mp-assist]");
    return f && f.offsetParent !== null && !f.disabled && !f.readOnly ? f : null;
  };

  /* ---------- status line ---------- */
  function chip() {
    if (!state) return `<span class="sbadge warn" data-pa-st="err">${esc(T("تعذّر التحقق"))}</span>`;
    if (!state.available) return `<span class="sbadge warn" data-pa-st="off">${esc(T(state.reason === "plus_required" ? "لأعضاء Plus" : state.reason === "no_connection" ? "اربط حسابك" : "غير مفعّل بعد"))}</span>`;
    return `<span class="sbadge ok" data-pa-st="on">${esc(T("شغّال بحسابك"))}</span>`;
  }
  function offNote() {
    if (!state) return `<div class="pa-note" role="status">${ic("alert")}<p>${esc(T(ERR.provider_error))}</p></div>`;
    if (state.available) return "";
    if (state.reason === "plus_required") return `<div class="pa-note" role="status">${ic("lock")}<div><p><b>${esc(T(ERR.plus_required))}</b></p><p>${esc(T("الاستخدام يُحتسب على حسابك لدى المزوّد؛ مجتمع بلس لا يبيع رصيد ذكاء."))}</p><a class="btn secondary pa-btn" href="#/membership">${esc(T("اعرف عن Plus"))}</a></div></div>`;
    if (state.reason === "no_connection") return `<div class="pa-note" role="status">${ic("sparkle")}<div><p><b>${esc(T(ERR.no_connection))}</b></p><a class="btn secondary pa-btn" href="#/aihub">${esc(T("مركز الذكاء"))}</a></div></div>`;
    return `<div class="pa-note" role="status" id="pa-off">${ic("clock")}<div><p><b>${esc(T(OFF))}</b></p><p>${esc(T("نفعّله قريباً. لن يُطلب منك دفع أي شيء مقابل خدمة لا تعمل."))}</p></div></div>`;
  }
  const head = (back) => `<header class="pa-top">${back ? `<button type="button" class="pa-ib pa-back" data-pa-back aria-label="${esc(T("رجوع"))}">${BACK}</button>` : ""}<span class="pa-logo" aria-hidden="true">${ic("sparkle")}</span>
    <div class="pa-tt"><h2 id="pa-h">${esc(T(NAME))}</h2><span class="pa-sub">${chip()}</span></div>
    ${back ? `<button type="button" class="pa-ib" data-pa-new aria-label="${esc(T("محادثة جديدة"))}" title="${esc(T("محادثة جديدة"))}">${ic("pen")}</button>` : ""}
    <button type="button" class="pa-ib" data-pa-close aria-label="${esc(T("إغلاق"))}">${ic("x")}</button></header>`;

  function panel(cls) {
    const s = sheet(`<div class="pa ${cls}" id="pa-sheet"></div>`);
    const p = s.querySelector(".panel"); p.classList.add("pa-panel"); p.classList.toggle("pa-tall", cls === "pa-chat");
    p.setAttribute("role", "dialog"); p.setAttribute("aria-modal", "true"); p.setAttribute("aria-labelledby", "pa-h");
    s._onclose = () => { const o = opener; opener = null; if (o && o.isConnected) setTimeout(() => o.focus(), 0); };
    return s.querySelector("#pa-sheet");
  }
  const wire = (root) => {
    root.querySelector("[data-pa-close]")?.addEventListener("click", closeSheet);
    root.querySelector("[data-pa-back]")?.addEventListener("click", () => tools());
    root.querySelectorAll('a[href^="#/"]').forEach((a) => a.addEventListener("click", () => closeSheet()));
    window.MPI18n?.apply?.(root);
  };

  /* ---------- the ✨ sheet: tools for this page + «اسأل مساعد بلس» ---------- */
  async function open(o = {}) {
    if (o.opener) opener = o.opener; field = o.field || window.MPAssistant?.field?.() || null;
    await loadState(true);
    tools();
  }
  function tools() {
    const ctx = pageCtx(), wf = writeField(), on = !!state?.available;
    const f = wf && (wf.value.trim() || wf === field) ? wf : null; // the text tools only for a field the member is using
    const grid = (label, keys) => `<h3 class="pa-sec">${esc(T(label))}</h3><div class="pa-grid" role="group" aria-label="${esc(T(label))}">${keys.map((k) => `<button type="button" class="pa-tool" data-tool="${k}"${on ? "" : ' aria-disabled="true"'}><span class="pa-ti" aria-hidden="true">${ic(TOOLS[k].i)}</span><span class="pa-tl"><b>${esc(T(TOOLS[k].t))}</b><small>${esc(T(TOOLS[k].d))}</small></span></button>`).join("")}</div>`;
    const root = panel("pa-tools");
    root.innerHTML = `${head(false)}
      <button type="button" class="pa-ask" data-pa-chat>${ic("comment", "pa-ask-ic")}<span class="pa-ask-t"><b>${esc(T("اسأل مساعد بلس"))}</b><small>${esc(T("يبحث في المنشورات والمجتمعات والوظائف والدورات ويعطيك الروابط"))}</small></span>${BACK.replace('class="ic"', 'class="ic pa-chev"')}</button>
      ${offNote()}
      ${ctx ? grid("أدوات " + ctx.label, ctx.tools) : ""}${f ? grid("أدوات النص الذي تكتبه", ["rephrase", "improve", "shorter", "polite"]) : ""}
      ${ctx || f ? "" : `<p class="pa-hint">${ic("bulb")}<span>${esc(T("افتح منشوراً أو وظيفة أو درساً، أو ابدأ الكتابة، لتظهر هنا أدوات تناسبها."))}</span></p>`}
      <div class="pa-out" id="pa-out" aria-live="polite"></div>
      <p class="pa-foot"><a href="#" data-pa-why>${esc(T("ما الذي يراه المساعد؟"))}</a></p>`;
    wire(root);
    root.querySelector("[data-pa-chat]").addEventListener("click", () => chat());
    root.querySelector("[data-pa-why]").addEventListener("click", (e) => { e.preventDefault(); why(); });
    root.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => runTool(b, ctx)));
    root.querySelector("[data-pa-chat]").focus({ preventScroll: true });
  }
  async function runTool(b, ctx) {
    const out = document.getElementById("pa-out"); if (!out || busy) return;
    if (b.getAttribute("aria-disabled") === "true") { out.innerHTML = `<p class="pa-msg">${esc(T(ERR[state?.reason] || OFF))}</p>`; return; }
    const tool = b.dataset.tool, write = ["rephrase", "improve", "shorter", "polite"].includes(tool), f = writeField();
    if (write && !f?.value.trim()) { out.innerHTML = `<p class="pa-msg">${esc(T("اكتب نصاً أولاً"))}</p>`; return; }
    busy = true; b.setAttribute("aria-busy", "true");
    document.querySelectorAll(".pa-tool").forEach((x) => x.classList.toggle("on", x === b));
    out.innerHTML = `<div class="pa-card pa-wait" aria-busy="true"><span class="pa-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(T("جارٍ التفكير…"))}</span></div>`;
    try {
      const r = await api("POST", "/api/assistant/tool", write ? { tool, text: f.value, lang: en() ? "en" : "ar" } : { tool, kind: ctx.kind, id: ctx.id, lang: en() ? "en" : "ar" });
      if (r.free && state) { state.free = { ...(state.free || {}), left: r.free.left }; }
      out.innerHTML = `<div class="pa-card"><div class="pa-ch">${ic(TOOLS[tool].i)}<b>${esc(T(TOOLS[tool].t))}</b><span class="pa-ai">${esc(T(r.label || "مقترح من مساعد بلس"))}</span></div><div class="pa-body"></div></div>`;
      const body = out.querySelector(".pa-body");
      if (r.quiz) quiz(body, r.quiz);
      else if (r.suggestions) {
        body.innerHTML = r.suggestions.map((_, i) => `<button type="button" class="pa-sug" data-i="${i}" dir="auto"></button>`).join("") + `<p class="pa-fine">${esc(T("اختر رداً لإدراجه في خانة التعليق، وراجعه قبل الإرسال"))}</p>`;
        body.querySelectorAll(".pa-sug").forEach((x) => { const t = r.suggestions[+x.dataset.i]; x.textContent = t; x.addEventListener("click", () => insert(document.querySelector("#cin") || f, t)); });
      } else {
        body.innerHTML = `<div class="pa-text" dir="auto"></div>${write && f ? `<div class="pa-acts"><button type="button" class="btn pa-btn" data-use>${esc(T("استخدام"))}</button><button type="button" class="btn ghost pa-btn" data-copy>${esc(T("نسخ"))}</button></div>` : `<div class="pa-acts"><button type="button" class="btn ghost pa-btn" data-copy>${esc(T("نسخ"))}</button><button type="button" class="btn ghost pa-btn" data-more>${esc(T("اسأل عنه في المحادثة"))}</button></div>`}`;
        body.querySelector(".pa-text").textContent = r.text;
        body.querySelector("[data-use]")?.addEventListener("click", () => insert(f, r.text));
        body.querySelector("[data-copy]")?.addEventListener("click", () => { navigator.clipboard?.writeText(r.text).then(() => toast(T("نُسخ")), () => { }); });
        body.querySelector("[data-more]")?.addEventListener("click", () => chat(T(ctx?.kind === "job" ? "عندي سؤال عن هذه الوظيفة: " : "عندي سؤال عن هذا: ")));
      }
      window.MPI18n?.apply?.(out);
      out.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    } catch (e) {
      out.innerHTML = `<div class="pa-card pa-err" role="alert"><p></p>${e?.code === "plus_required" || e?.code === "subscription_required" ? `<a class="btn secondary pa-btn" href="#/membership">${esc(T("اعرف عن Plus"))}</a>` : e?.code === "no_connection" || e?.code === "needs_relink" ? `<a class="btn secondary pa-btn" href="#/aihub">${esc(T("مركز الذكاء"))}</a>` : ""}</div>`;
      out.querySelector("p").textContent = errMsg(e); out.querySelector("a")?.addEventListener("click", () => closeSheet()); out.scrollIntoView({ block: "nearest" });
    } finally { busy = false; b.removeAttribute("aria-busy"); }
  }
  function insert(f, text) {
    if (!f) return;
    f.value = text; f.dispatchEvent(new Event("input", { bubbles: true })); closeSheet(); f.focus(); toast(T("أُدرج المقترح، راجعه قبل الإرسال"));
  }
  function quiz(body, list) {
    body.innerHTML = list.map((q, i) => `<fieldset class="pa-q" data-q="${i}"><legend dir="auto"><span class="pa-qn">${i + 1}</span><span class="pa-qt"></span></legend>${q.options.map((_, j) => `<button type="button" class="pa-opt" data-j="${j}" aria-pressed="false" dir="auto"></button>`).join("")}<p class="pa-qr" aria-live="polite"></p></fieldset>`).join("");
    body.querySelectorAll(".pa-q").forEach((fs) => {
      const q = list[+fs.dataset.q]; fs.querySelector(".pa-qt").textContent = q.q;
      fs.querySelectorAll(".pa-opt").forEach((b) => {
        b.textContent = q.options[+b.dataset.j];
        b.addEventListener("click", () => {
          if (fs.dataset.done) return; fs.dataset.done = "1";
          const ok = +b.dataset.j === q.answer; b.setAttribute("aria-pressed", "true");
          fs.querySelectorAll(".pa-opt").forEach((x) => { x.classList.toggle("ok", +x.dataset.j === q.answer); x.setAttribute("aria-disabled", "true"); });
          if (!ok) b.classList.add("no");
          fs.querySelector(".pa-qr").textContent = T(ok ? "إجابة صحيحة" : "ليست الصحيحة — الإجابة المظللة هي الصحيحة");
        });
      });
    });
  }

  /* ---------- the chat ---------- */
  function chat(prefill) {
    const root = panel("pa-chat"), on = !!state?.available;
    root.innerHTML = `${head(true)}<div class="pa-log" id="pa-log" role="log" aria-live="polite" aria-label="${esc(T("المحادثة"))}" tabindex="0"></div>
      <form class="pa-comp" id="pa-form" novalidate><label class="vh" for="pa-in">${esc(T("اكتب سؤالك"))}</label>
        <textarea id="pa-in" rows="1" maxlength="1000" enterkeyhint="send" placeholder="${esc(T("اسأل عن أي شيء في التطبيق…"))}"${on ? "" : " disabled"}></textarea>
        <button type="submit" class="pa-send" aria-label="${esc(T("إرسال"))}"${on ? "" : " disabled"}>${SEND}</button></form>
      <p class="pa-fine pa-legal">${esc(T("يجيب من المحتوى العام فقط وقد يخطئ — تحقّق من المصادر"))}</p>`;
    wire(root);
    root.querySelector("[data-pa-new]").addEventListener("click", () => { convo.length = 0; chat(); });
    const form = root.querySelector("#pa-form"), inp = root.querySelector("#pa-in");
    const grow = () => { if (inp.value) inp.dir = "auto"; else inp.removeAttribute("dir"); inp.style.height = "auto"; inp.style.height = Math.min(inp.scrollHeight, 132) + "px"; };
    inp.addEventListener("input", grow);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener("submit", (e) => { e.preventDefault(); send(inp.value); });
    draw();
    if (prefill && on) { inp.value = prefill; grow(); }
    (on ? inp : root.querySelector("[data-pa-back]")).focus({ preventScroll: true });
  }
  function welcome() {
    const on = !!state?.available;
    return `<div class="pa-hello"><span class="pa-logo pa-big" aria-hidden="true">${ic("sparkle")}</span><h3>${esc(T("أهلاً! أنا مساعد بلس"))}</h3>
      <p>${esc(T("أبحث لك في المنشورات والمجتمعات والوظائف والدورات، وأجاوبك بالعربي أو الإنجليزي مع روابط للمصادر."))}</p>
      ${on ? `<div class="pa-chips" role="group" aria-label="${esc(T("اقتراحات"))}">${SUGGEST.map((q) => `<button type="button" class="pa-chip" data-q="${esc(q)}">${esc(T(q))}</button>`).join("")}</div>` : offNote()}</div>`;
  }
  function draw() {
    const log = document.getElementById("pa-log"); if (!log) return;
    log.innerHTML = convo.length ? convo.map(bubble).join("") + (busy ? `<div class="pa-row pa-bot"><div class="pa-bub pa-wait" aria-label="${esc(T("جارٍ التفكير…"))}"><span class="pa-dots" aria-hidden="true"><i></i><i></i><i></i></span></div></div>` : "") : welcome();
    log.querySelectorAll(".pa-chip").forEach((b) => b.addEventListener("click", () => send(b.textContent)));
    log.querySelectorAll('a[href^="#/"]').forEach((a) => a.addEventListener("click", () => closeSheet()));
    log.querySelectorAll("[data-pa-all]").forEach((b) => b.addEventListener("click", () => { b.closest(".pa-srcs").classList.add("all"); b.remove(); }));
    log.querySelectorAll("[data-pa-retry]").forEach((b) => b.addEventListener("click", () => { const i = convo.findLastIndex((m) => m.role === "user"); if (i < 0) return; const q = convo[i].content; convo.splice(i); send(q); }));
    window.MPI18n?.apply?.(log);
    log.scrollTop = log.scrollHeight;
  }
  function srcCard(s) {
    const [i, k] = KIND[s.kind] || ["doc", ""];
    const title = (en() && s.titleEn) || s.title;
    return `<a class="pa-src" href="${esc(s.href)}" data-kind="${esc(s.kind)}"><span class="pa-si" aria-hidden="true">${ic(i)}</span><span class="pa-st">${title ? `<b dir="auto">${esc(title)}</b>` : ""}${s.snippet && (!title || (s.kind !== "page" && s.snippet !== title)) ? `<small dir="auto" class="${title ? "" : "pa-x"}">${esc(s.snippet)}</small>` : ""}<em>${esc(T(k))}</em></span><span class="pa-sn" aria-hidden="true">${esc(s.id.slice(1))}</span></a>`;
  }
  function bubble(m) {
    if (m.role === "user") return `<div class="pa-row pa-me"><div class="pa-bub" dir="auto">${esc(m.content)}</div></div>`;
    if (m.err) return `<div class="pa-row pa-bot"><div class="pa-bub pa-err" role="alert"><p>${esc(m.content)}</p>${m.err === "plus_required" || m.err === "subscription_required" ? `<a class="btn secondary pa-btn" href="#/membership">${esc(T("اعرف عن Plus"))}</a>` : m.err === "no_connection" || m.err === "needs_relink" ? `<a class="btn secondary pa-btn" href="#/aihub">${esc(T("مركز الذكاء"))}</a>` : m.err === "not_configured" || m.err === "vault_not_configured" ? "" : `<button type="button" class="btn ghost pa-btn" data-pa-retry>${esc(T("أعد المحاولة"))}</button>`}</div></div>`;
    const src = m.sources || [], byId = new Map(src.map((s) => [s.id, s]));
    const text = esc(m.content).replace(/\[(s\d{1,2})\]/g, (x, id) => { const s = byId.get(id); return s ? `<a class="pa-cite" href="${esc(s.href)}" aria-label="${esc(T("المصدر") + " " + id.slice(1))}">${esc(id.slice(1))}</a>` : ""; });
    const cited = src.filter((s) => s.cited), rest = src.filter((s) => !s.cited);
    const shown = cited.length ? cited : rest.slice(0, 3), more = cited.length ? rest : rest.slice(3);
    return `<div class="pa-row pa-bot"><div class="pa-bub" dir="auto">${text.replace(/\n/g, "<br>")}</div>
      ${shown.length || more.length ? `<div class="pa-srcs"><p class="pa-sh">${esc(T(shown.length ? "المصادر" : "نتائج"))}</p>${shown.map(srcCard).join("")}${more.length ? `<div class="pa-more">${more.map(srcCard).join("")}</div><button type="button" class="pa-all" data-pa-all>${esc(T("نتائج أخرى"))} <span class="pa-num">${more.length}</span></button>` : ""}</div>` : ""}
      <p class="pa-fine">${esc(T(m.label || "مقترح من مساعد بلس"))}</p></div>`;
  }
  async function send(text) {
    const q = String(text || "").trim(); if (!q || busy || !state?.available) return;
    const inp = document.getElementById("pa-in"); if (inp) { inp.value = ""; inp.style.height = "auto"; inp.removeAttribute("dir"); }
    convo.push({ role: "user", content: q.slice(0, 1000) }); busy = true; draw();
    const history = convo.filter((m) => !m.err).slice(-8).map((m) => ({ role: m.role, content: m.content }));
    try {
      const r = await api("POST", "/api/assistant/chat", { messages: history, lang: en() ? "en" : "ar" });
      if (r.free && state) state.free = { ...(state.free || {}), left: r.free.left };
      convo.push({ role: "assistant", content: r.reply, sources: r.sources || [], grounded: r.grounded, label: r.label });
    } catch (e) { convo.push({ role: "assistant", err: e?.code || "provider_error", content: errMsg(e) }); }
    finally {
      busy = false; draw();
      const sub = document.querySelector("#pa-sheet .pa-sub"); if (sub) sub.innerHTML = chip();
      document.getElementById("pa-in")?.focus({ preventScroll: true });
    }
  }

  /* ---------- «ما الذي يراه المساعد؟» ---------- */
  function why() {
    const t = state?.transparency; if (!t) return toast(T(OFF));
    const root = panel("pa-why");
    root.innerHTML = `${head(true)}<h3 class="pa-sec">${esc(T(t.title))}</h3><ul class="pa-ul">${t.actions.map((a) => `<li><b>${esc(T(a.label))}</b><span>${esc(a.sends.map(T).join("، "))}</span></li>`).join("")}</ul>
      <h3 class="pa-sec">${esc(T("لا يرى أبداً"))}</h3><ul class="pa-ul">${t.never.map((x) => `<li><span>${esc(T(x))}</span></li>`).join("")}</ul><p class="pa-fine">${esc(T(t.storage))}</p><p class="pa-fine">${esc(T(t.control))}</p>`;
    wire(root); root.querySelector("[data-pa-new]")?.remove();
  }

  window.MPPlusAI = { open, chat: (q) => loadState(true).then(() => chat(q)), state: () => state, version: "2.187.0" };
})();
