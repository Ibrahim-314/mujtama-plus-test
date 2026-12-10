/* v2.188 «مركز الذكاء» on the Mujtama+ AI Core (#/aihub, #/admin/aihub). Lazy chunk `aihub` + aihub.css. Server: server/ai-core.
 * One hub for every provider and model. The member links THEIR OWN account (BYOK) — the app pays nothing and sells no AI credit:
 *   • OpenRouter — one tap (official OAuth PKCE); other providers — a key from the provider's own page (checked live, then encrypted).
 *   • Several connections per provider (label, default model, the default connection, replace key, delete).
 *   • Conversations are stored on the server for the member only, and can be deleted at any time.
 * Keys never come back to the browser (only ••••ab12) and are never kept in localStorage. Plus membership is required to link and
 * to use (server-enforced); removing keys and conversations always works. Strings are bilingual here (ar/en), data-noi18n. */
(function AIHubUI() {
  if (window.MPAIHub) return;
  const api = (m, p, b) => Remote.api(m, p, b);
  const on = () => typeof Remote !== "undefined" && Remote.on && typeof DB !== "undefined" && DB.me;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ic = (n, c = "") => (window.UI ? UI.icon(n, c) : "");
  const en = () => typeof DB !== "undefined" && DB.settings && DB.settings.lang === "en";
  const T = {
    title: ["مركز الذكاء", "AI Hub"], sub: ["اربط حسابك أنت لدى مزوّد الذكاء واستخدمه هنا — الاستخدام على حسابك لدى المزوّد مباشرة", "Link your own AI provider account and use it here — usage is billed to your provider account directly"],
    signIn: ["سجّل دخولك لتستخدم مركز الذكاء", "Sign in to use the AI Hub"], load: ["تعذر تحميل مركز الذكاء", "Couldn't load the AI Hub"], retry: ["إعادة المحاولة", "Try again"],
    vaultOff: ["مركز الذكاء غير مفعّل بعد على الخادم", "The AI Hub isn't switched on on the server yet"], vaultOffX: ["لا يمكن حفظ المفاتيح قبل ضبط مفتاح التشفير على الخادم.", "Keys can't be stored until the server's encryption key is set."],
    plus: ["مركز الذكاء لأعضاء Plus", "The AI Hub is for Plus members"], plusX: ["فعّل Plus لتربط حسابك وتستخدمه. يمكنك دائماً حذف مفاتيحك ومحادثاتك.", "Activate Plus to link and use your account. You can always delete your keys and chats."], plusGo: ["العضوية", "Membership"],
    providers: ["المزوّدون", "Providers"], add: ["إضافة اتصال", "Add a connection"], oneTap: ["اربط بضغطة واحدة", "Link in one tap"], opening: ["جارٍ الفتح…", "Opening…"],
    keyLbl: (n) => [`مفتاح ${n}`, `${n} key`], label: ["اسم للاتصال (اختياري)", "Connection name (optional)"], save: ["تحقق واحفظ", "Check & save"], checking: ["جارٍ التحقق…", "Checking…"],
    getKey: ["احصل على مفتاح", "Get a key"], keyNote: ["يُتحقق من المفتاح مع المزوّد ثم يُشفَّر على الخادم ولا يظهر بعد الحفظ.", "The key is checked with the provider, then encrypted on the server and never shown again."],
    freeTier: ["لدى المزوّد طبقة مجانية بحدود", "The provider has a limited free tier"], billing: ["على حسابك لدى المزوّد", "Billed to your provider account"],
    pending: ["بانتظار موافقة المزوّد", "Waiting for provider approval"], ok: ["يعمل", "Working"], invalid: ["المفتاح لم يعد صالحاً", "Key no longer valid"], quota: ["انتهى الرصيد لدى المزوّد", "Out of provider credit"],
    relink: ["أعد الربط", "Re-link needed"], revoked: ["موقوف", "Revoked"], def: ["الافتراضي", "Default"], makeDef: ["اجعله الافتراضي", "Make default"], model: ["النموذج", "Model"],
    loadModels: ["اختر نموذجاً", "Choose a model"], replace: ["استبدل المفتاح", "Replace key"], del: ["حذف", "Delete"], delQ: ["حذف هذا الاتصال ومفتاحه نهائياً؟", "Delete this connection and its key for good?"],
    since: ["منذ", "since"], saved: ["حُفظ", "Saved"], removed: ["حُذف", "Deleted"], linkedOk: (n) => [`تم ربط ${n} ✓`, `${n} linked ✓`],
    linkErr: { denied: ["ألغيت الربط", "You cancelled"], expired: ["انتهت مهلة الربط، حاول مجدداً", "Link expired, try again"], exchange: ["تعذّر إكمال الربط", "Couldn't finish linking"], plus: ["الربط لأعضاء Plus", "Linking is for Plus members"], vault: ["مركز الذكاء غير مفعّل بعد", "AI Hub isn't on yet"], missing: ["تعذّر إكمال الربط", "Couldn't finish linking"], user: ["تعذّر إكمال الربط", "Couldn't finish linking"] },
    chats: ["محادثاتك", "Your chats"], newChat: ["محادثة جديدة", "New chat"], noChats: ["لا محادثات بعد", "No chats yet"], ph: ["اكتب رسالتك…", "Type a message…"], send: ["إرسال", "Send"],
    needConn: ["أضف اتصالاً بمزوّد أولاً", "Add a provider connection first"], delChat: ["حذف المحادثة", "Delete chat"], thinking: ["يكتب…", "Thinking…"],
    usage: ["استخدامك (30 يوماً)", "Your usage (30 days)"], req: ["طلب", "requests"], err: ["أخطاء", "errors"],
    privacy: ["الخصوصية", "Privacy"], p1: ["مفاتيحك مشفّرة على الخادم ولا تظهر لأحد بعد الحفظ — ولا للإدارة.", "Your keys are encrypted on the server and shown to no one after saving — not even admins."],
    p2: ["محادثاتك محفوظة لك وحدك، وتحذفها متى شئت.", "Your chats are stored for you only; delete them any time."], p3: ["كل طلب يذهب إلى حسابك لدى المزوّد ويُحتسب عليه؛ مجتمع بلس لا يدفع عنك ولا يبيع رصيداً.", "Every request goes to your provider account and is billed there; Mujtama Plus pays nothing and sells no credit."],
    admin: ["إدارة مركز الذكاء", "AI Hub admin"], vault: ["خزنة التشفير", "Vault"], vOn: ["مضبوطة", "Configured"], vOffS: ["غير مضبوطة (AI_VAULT_KEY)", "Not set (AI_VAULT_KEY)"], ver: ["الإصدار", "version"],
    conns: ["اتصالات", "connections"], today: ["اليوم", "Today"], hooks: ["واجهات العوالم (المرحلة الثانية)", "World hooks (phase 2)"], planned: ["مخطط", "planned"], noKeys: ["لا تظهر مفاتيح الأعضاء ولا محادثاتهم هنا أبداً.", "Members' keys and chats never appear here."]
  };
  const t = (k, ...a) => { const v = typeof T[k] === "function" ? T[k](...a) : T[k]; return Array.isArray(v) ? v[en() ? 1 : 0] : k; };
  const pick = (v) => (Array.isArray(v) ? v[en() ? 1 : 0] : "");
  const toastT = (m) => (typeof toast === "function" ? toast(m) : 0);
  const errText = (e) => (e && e.message) || t("load");
  const dfmt = (iso) => { try { return new Date(iso).toLocaleDateString(en() ? "en-GB" : "ar-SA-u-ca-gregory", { year: "numeric", month: "short", day: "numeric" }); } catch { return ""; } };
  const mono = (p) => `<span class="ah-mono" aria-hidden="true" data-c="${/^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : ""}">${esc(p.mono || p.name.slice(0, 2))}</span>`;
  const paint = (root) => { for (const el of root.querySelectorAll("[data-c]")) if (el.dataset.c) el.style.setProperty("--ah-c", el.dataset.c); };
  const chip = (c) => { const k = c.status === "active" ? "ok" : c.status === "needs_relink" ? "relink" : c.status; const cls = c.status === "active" ? "ok" : "warn"; return `<span class="ah-chip ${cls}">${ic(cls === "ok" ? "check" : "alert", "sm")} ${esc(t(k))}</span>`; };

  let S = null, conv = null, busy = false, flash = null;
  const head = () => `<h2 class="u-mb8">${ic("sparkle", "hi")} ${esc(t("title"))}</h2><p class="muted">${esc(t("sub"))}</p>`;
  async function view0() {
    view.innerHTML = `<div class="wrap ah" data-noi18n>${head()}<div id="ah-box" aria-busy="true"><div class="skel"></div><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ah-box");
    if (!on()) { box.removeAttribute("aria-busy"); box.innerHTML = UI.empty({ title: t("signIn"), text: "" }); return; }
    const q = new URLSearchParams(location.hash.split("?")[1] || "");
    if (q.get("linked") || q.get("link_error")) { flash = { linked: q.get("linked"), lerr: q.get("link_error"), until: Date.now() + 4000 }; try { history.replaceState(null, "", "#/aihub"); } catch { /* ok */ } }
    try {
      const [st, pv, cs, cv, us] = await Promise.all([api("GET", "/api/ai-core/state"), api("GET", "/api/ai-core/providers"), api("GET", "/api/ai-core/connections"), api("GET", "/api/ai-core/conversations"), api("GET", "/api/ai-core/usage")]);
      S = { st, providers: pv.providers, conns: cs.connections, convs: cv.conversations, usage: us };
    } catch (e) {
      box.removeAttribute("aria-busy");
      box.innerHTML = UI.empty({ title: t("load"), text: errText(e), action: `<button class="btn" type="button" id="ah-retry">${esc(t("retry"))}</button>` });
      box.querySelector("#ah-retry").addEventListener("click", view0); return;
    }
    box.removeAttribute("aria-busy"); render(box);
  }
  function render(box) {
    const f = flash && flash.until > Date.now() ? flash : null, st = S.st;
    const gate = !st.vault.configured ? `<section class="card ah-banner bad" role="status">${ic("alert", "sm")}<span><b>${esc(t("vaultOff"))}</b><br><small>${esc(t("vaultOffX"))}</small></span></section>`
      : !st.plus.active ? `<section class="card ah-hero"><h3>${esc(t("plus"))}</h3><p class="muted">${esc(t("plusX"))}</p><a class="btn" href="#/membership">${esc(t("plusGo"))}</a></section>` : "";
    box.innerHTML = `${f && f.lerr ? `<div class="ah-banner bad" role="alert">${ic("alert", "sm")}<span>${esc(pick(T.linkErr[f.lerr] || T.linkErr.exchange))}</span></div>` : ""}
      ${f && f.linked ? `<div class="ah-banner good" role="status">${ic("check", "sm")}<span>${esc(t("linkedOk", (S.providers.find((p) => p.id === f.linked) || { name: f.linked }).name))}</span></div>` : ""}
      ${gate}${chatCard()}<h3 class="ah-h">${esc(t("providers"))}</h3><div class="ah-list">${S.providers.map(card).join("")}</div>${usageCard()}
      <section class="card ah-priv"><h3>${ic("lock", "sm")} ${esc(t("privacy"))}</h3><p>${esc(t("p1"))}</p><p>${esc(t("p2"))}</p><p>${esc(t("p3"))}</p></section>`;
    paint(box); wire(box);
  }
  const canUse = () => S.st.vault.configured && S.st.plus.active;
  function card(p) {
    const mine = S.conns.filter((c) => c.provider === p.id), blurb = (en() && p.en && p.en.blurb) || p.blurb;
    const conns = mine.map((c) => `<div class="ah-linked" data-conn="${esc(c.id)}"><div class="ah-row"><b class="ah-grow">${esc(c.label || p.name)}${c.isDefault ? ` <span class="ah-tag">${esc(t("def"))}</span>` : ""}</b>${chip(c)}</div>
        <p class="ah-fine muted"><span dir="ltr">${esc(c.masked || "—")}</span> · ${esc(t("since"))} ${esc(dfmt(c.createdAt))}${c.defaultModel ? ` · <span dir="ltr">${esc(c.defaultModel)}</span>` : ""}</p>
        <div class="ah-acts">${canUse() ? `<button class="btn ghost sm" type="button" data-models="${esc(c.id)}">${esc(t("loadModels"))}</button>${c.isDefault ? "" : `<button class="btn ghost sm" type="button" data-def="${esc(c.id)}">${esc(t("makeDef"))}</button>`}${c.method === "api_key" ? `<button class="btn ghost sm" type="button" data-rep="${esc(c.id)}">${esc(t("replace"))}</button>` : ""}` : ""}<button class="btn ghost sm ah-danger" type="button" data-del="${esc(c.id)}">${esc(t("del"))}</button></div><div data-slot></div></div>`).join("");
    const add = !p.available ? `<p class="ah-fine">${ic("clock", "sm")} ${esc(t("pending"))}</p>` : !canUse() ? "" : p.auth === "oauth_pkce" ? `<button class="btn ah-cta" type="button" data-oauth="${esc(p.id)}">${ic("sparkle", "sm")} ${esc(t("oneTap"))}</button>` : keyForm(p);
    return `<article class="card ah-p" aria-labelledby="ah-p-${esc(p.id)}"><div class="ah-row">${mono(p)}<div class="ah-grow"><h4 id="ah-p-${esc(p.id)}">${esc(p.name)} <small class="muted">${esc(p.maker)}</small></h4>
      <small class="muted">${esc(t("billing"))}${p.freeTier ? " · " + esc(t("freeTier")) : ""}</small></div></div>${mine.length ? "" : `<p class="ah-blurb muted">${esc(blurb)}</p>`}${conns}${add}</article>`;
  }
  function keyForm(p, cid) {
    const steps = (en() && p.en && p.en.steps) || p.steps || [];
    return `<details class="ah-key"${cid ? " open" : ""}><summary>${ic("lock", "sm")} ${esc(cid ? t("replace") : t("add"))}</summary>${!cid && steps.length ? `<ol class="ah-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}
      ${p.keyUrl ? `<a class="btn ghost ah-keyurl" href="${esc(p.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(t("getKey"))}</a>` : ""}
      <form class="ah-kf" data-key="${esc(p.id)}"${cid ? ` data-cid="${esc(cid)}"` : ""} novalidate><label class="ah-lbl">${esc(t("keyLbl", p.name))}<input type="password" name="key" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      ${cid ? "" : `<label class="ah-lbl">${esc(t("label"))}<input name="label" maxlength="60" dir="auto"></label>`}<button class="btn" type="submit">${esc(t("save"))}</button>
      <p class="ah-err" role="alert"></p><p class="ah-fine muted">${esc(t("keyNote"))}</p></form></details>`;
  }
  function chatCard() {
    if (!canUse()) return "";
    const has = S.conns.some((c) => c.status === "active" && c.hasCredential);
    return `<section class="card ah-chat"><div class="ah-row"><h3 class="ah-grow">${ic("comment", "sm")} ${esc(t("chats"))}</h3>${has ? `<button class="btn ghost sm" type="button" id="ah-new">${esc(t("newChat"))}</button>` : ""}</div>
      ${!has ? `<p class="ah-fine">${esc(t("needConn"))}</p>` : `<div class="ah-acts" id="ah-convs">${S.convs.length ? S.convs.slice(0, 12).map((c) => `<button class="btn ghost sm" type="button" data-conv="${esc(c.id)}"${conv && conv.id === c.id ? ' aria-current="true"' : ""}>${esc(c.title)}</button>`).join("") : `<small class="muted">${esc(t("noChats"))}</small>`}</div>
      <div class="ah-log" id="ah-log" role="log" aria-live="polite" tabindex="0"></div>
      <form class="ah-cf" id="ah-cf"><label class="ah-sr" for="ah-in">${esc(t("ph"))}</label><textarea id="ah-in" rows="1" dir="auto" maxlength="8000" placeholder="${esc(t("ph"))}"></textarea><button class="btn ah-send" type="submit" aria-label="${esc(t("send"))}">${ic("arrowUp")}</button></form>
      ${conv ? `<button class="btn ghost sm ah-danger" type="button" id="ah-delc">${esc(t("delChat"))}</button>` : ""}`}</section>`;
  }
  function usageCard() {
    const it = S.usage?.items || []; if (!it.length) return "";
    return `<section class="card"><h3>${esc(t("usage"))}</h3>${it.map((x) => `<p class="ah-row"><span class="ah-grow" dir="ltr">${esc(x.provider)} · ${esc(x.feature)}</span><b>${UI.num(x.requests)}</b>&nbsp;${esc(t("req"))}${x.errors ? ` · ${UI.num(x.errors)} ${esc(t("err"))}` : ""}</p>`).join("")}<p class="ah-fine muted">${esc(S.usage.note || "")}</p></section>`;
  }
  function paintLog(box) {
    const log = box.querySelector("#ah-log"); if (!log) return;
    const msgs = conv ? conv.messages : [];
    log.innerHTML = msgs.map((m) => `<div class="ah-msg ${m.role === "user" ? "me" : m.err ? "bad" : "ai"}"><div class="ah-bub" dir="auto">${esc(m.content)}</div>${m.model ? `<div class="ah-meta"><small class="muted" dir="ltr">${esc(m.model)}</small></div>` : ""}</div>`).join("")
      + (busy ? `<div class="ah-msg ai"><div class="ah-bub ah-typing" role="status"><span class="ah-sr">${esc(t("thinking"))}</span><i></i><i></i><i></i></div></div>` : "");
    log.scrollTop = log.scrollHeight;
  }
  async function openConv(box, id) { try { conv = (await api("GET", "/api/ai-core/conversations/" + encodeURIComponent(id))).conversation; render(box); } catch (e) { toastT(errText(e)); } }
  async function send(box, text) {
    busy = true;
    try {
      if (!conv) { conv = (await api("POST", "/api/ai-core/conversations", {})).conversation; conv.messages = []; S.convs.unshift(conv); }
      conv.messages.push({ role: "user", content: text }); paintLog(box);
      const r = await api("POST", `/api/ai-core/conversations/${encodeURIComponent(conv.id)}/messages`, { content: text });
      conv.messages.push({ role: "assistant", content: r.reply.content, model: r.reply.model });
    } catch (e) { conv && conv.messages.push({ role: "assistant", content: errText(e), err: true }); }
    busy = false; paintLog(box);
  }
  function wire(box) {
    box.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.oauth) { b.disabled = true; b.textContent = t("opening"); try { const r = await api("POST", "/api/ai-core/oauth/" + b.dataset.oauth + "/start", {}); if (!/^https:\/\/openrouter\.ai\//.test(r.url)) throw new Error(t("load")); location.assign(r.url); } catch (x) { toastT(errText(x)); b.disabled = false; b.textContent = t("oneTap"); } return; }
      if (b.dataset.del) { if (!confirm(t("delQ"))) return; b.disabled = true; try { await api("DELETE", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.del)); toastT(t("removed")); view0(); } catch (x) { toastT(errText(x)); b.disabled = false; } return; }
      if (b.dataset.def) { try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.def), { isDefault: true }); toastT(t("saved")); view0(); } catch (x) { toastT(errText(x)); } return; }
      if (b.dataset.rep) { const c = S.conns.find((x) => x.id === b.dataset.rep), p = S.providers.find((x) => x.id === c.provider); const slot = b.closest("[data-conn]").querySelector("[data-slot]"); slot.innerHTML = keyForm(p, c.id); wireForms(slot); return; }
      if (b.dataset.models) {
        const slot = b.closest("[data-conn]").querySelector("[data-slot]"); b.disabled = true;
        try {
          const r = await api("GET", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.models) + "/models");
          slot.innerHTML = `<label class="ah-lbl">${esc(t("model"))}<select dir="ltr">${r.models.map((m) => `<option value="${esc(m.id)}"${m.id === r.current ? " selected" : ""}>${esc(m.name || m.id)}${m.free ? " · free" : ""}</option>`).join("")}</select></label>`;
          slot.querySelector("select").addEventListener("change", async (ev) => { try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(r.connection), { defaultModel: ev.target.value }); toastT(t("saved")); } catch (x) { toastT(errText(x)); } });
        } catch (x) { toastT(errText(x)); } finally { b.disabled = false; } return;
      }
      if (b.id === "ah-new") { conv = null; render(box); box.querySelector("#ah-in")?.focus(); return; }
      if (b.dataset.conv) return openConv(box, b.dataset.conv);
      if (b.id === "ah-delc" && conv) { try { await api("DELETE", "/api/ai-core/conversations/" + encodeURIComponent(conv.id)); S.convs = S.convs.filter((c) => c.id !== conv.id); conv = null; toastT(t("removed")); render(box); } catch (x) { toastT(errText(x)); } }
    });
    wireForms(box);
    const ta = box.querySelector("#ah-in");
    if (ta) {
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); box.querySelector("#ah-cf").requestSubmit(); } });
      box.querySelector("#ah-cf").addEventListener("submit", (e) => { e.preventDefault(); const v = ta.value.trim(); if (!v || busy) return; ta.value = ""; send(box, v); });
      paintLog(box);
    }
  }
  function wireForms(root) {
    root.querySelectorAll("form.ah-kf").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault(); const btn = f.querySelector("[type=submit]"), err = f.querySelector(".ah-err"), key = f.elements.key.value.trim(); if (!key) return;
      btn.disabled = true; btn.textContent = t("checking"); err.textContent = "";
      try {
        if (f.dataset.cid) await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(f.dataset.cid) + "/key", { key });
        else await api("POST", "/api/ai-core/connections", { provider: f.dataset.key, key, label: f.elements.label?.value || undefined });
        f.reset(); toastT(t("saved")); view0();
      } catch (x) { err.textContent = errText(x); btn.disabled = false; btn.textContent = t("save"); }
    }));
  }

  async function adminView() {
    view.innerHTML = `<div class="wrap ah" data-noi18n><h2>${esc(t("admin"))}</h2><div id="ah-box" aria-busy="true"><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ah-box");
    let a; try { a = await api("GET", "/api/admin/ai-core"); } catch (e) { box.removeAttribute("aria-busy"); box.innerHTML = `<p class="muted">${esc(errText(e))}</p>`; return; }
    box.removeAttribute("aria-busy");
    box.innerHTML = `<section class="card"><p>${esc(t("vault"))}: <b>${esc(a.vault.configured ? t("vOn") : t("vOffS"))}</b>${a.vault.configured ? ` · ${esc(t("ver"))} ${UI.num(a.vault.keyVersion)}` : ""}</p><p class="ah-fine muted">${esc(t("noKeys"))}</p></section>
      <section class="card"><h3>${esc(t("providers"))}</h3><div class="list flat">${a.providers.map((p) => `<label class="ah-row ah-adm-p"><span class="ah-grow"><b>${esc(p.name)}</b><small class="muted"> · ${UI.num(p.connections)} ${esc(t("conns"))}</small></span><input type="checkbox" data-en="${esc(p.id)}"${p.enabled ? " checked" : ""}></label>`).join("")}</div></section>
      <section class="card"><h3>${esc(t("today"))}</h3>${a.today.length ? a.today.map((x) => `<p class="ah-row"><span class="ah-grow" dir="ltr">${esc(x.provider)}</span>${UI.num(x.requests)} · ${UI.num(x.members)}</p>`).join("") : "<p class='muted'>—</p>"}</section>
      <section class="card"><h3>${esc(t("hooks"))}</h3>${a.consumers.map((c) => `<p class="ah-row"><span class="ah-grow">${esc(c.world || c.title)}</span><small class="muted">${esc(c.status === "planned" ? t("planned") : c.status)}</small></p>`).join("")}</section>`;
    box.querySelectorAll("[data-en]").forEach((x) => x.addEventListener("change", async () => { x.disabled = true; try { await api("PUT", "/api/admin/ai-core/providers/" + encodeURIComponent(x.dataset.en), { enabled: x.checked }); toastT(t("saved")); } catch (e) { toastT(errText(e)); x.checked = !x.checked; } finally { x.disabled = false; } }));
  }

  MPRoutes.extend(() => ({ aihub: () => view0() }));
  MPRoutes.add("admin", (a, b, next) => {
    if (a === "aihub") return adminView();
    next();
    if (!a && DB.isAdmin) queueMicrotask(() => { if (location.hash === "#/admin" && !document.getElementById("ah-adm-link")) view.querySelector(".wrap h2")?.insertAdjacentHTML("afterend", `<a class="u-db u-ci card" id="ah-adm-link" href="#/admin/aihub">${esc(t("admin"))}</a>`); });
  });
  window.MPAIHub = { view: view0, adminView, version: "2.188.0" };
  if (typeof DB !== "undefined" && DB.onboarded && /^#\/(aihub|admin\/aihub)(\/|$|\?)/.test(location.hash) && typeof route === "function") route();
})();
