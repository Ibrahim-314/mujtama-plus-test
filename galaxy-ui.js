/* =====================================================================
 * مجتمع بلس — v2.172 «مجرّة المواضيع» + the zoomed topic page (galaxy-ui.js + galaxy.css), the lazy sub-chunk «galaxy» of
 * «explore» (itself a sub-chunk of «discovery»): its URLs are registered by the explore chunk (tools/build.mjs data-parent), so it
 * costs 0 bytes in the core bundle and in the explore chunk's own first paint. Layout = Explore phase-2 mockup A
 * «رزمة تحت الغلاف», screens 2 and 3:
 *   #/explore/galaxy — full-screen galaxy (GET /api/explore/galaxy): photo bubbles sized by today's topic activity, gently
 *     floating on dashed orbits, the rising one pulsing with a «يطلع الآن» sticker. A long press (or right click, the context-menu
 *     key, Shift+F10) on a bubble opens «ثبّت / أخفِ» (PUT /api/explore/topics/prefs). The tray at the bottom lists pinned topics
 *     and the hidden ones with «تراجع». Pinned topics lead the rings on Explore; hidden ones leave the rings and the deck.
 *   #/explore/topic/<slug> — the zoomed topic (GET /api/explore/topic/:slug): a big rainbow ring photo, stats (posts today,
 *     pioneers, % this week), «تابِع الموضوع» / «ثبّت» / «أخفِ», «أبرز القصص» bento and «رواد يلمعون هنا» with follow buttons.
 *     Tapping a bubble zooms the galaxy into it and flies the bubble's photo into the hero ring (FLIP, transform/size only).
 * Motion: transform and opacity only; «تقليل الحركة» (system or the a11y setting) gives a still galaxy and instant views.
 * ===================================================================== */
(function Galaxy() {
  if (window.MPGalaxy) return;
  const DK = () => window.MPDiscovery && MPDiscovery.kit, XK = () => window.MPExplore && MPExplore.kit;
  const G = { data: null, at: 0, off: [], flyer: null, zoom: null, from: false };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); G.off.push(() => t.removeEventListener(ev, fn, o)); };
  const here = () => /^#\/explore\/(galaxy|topic\/)/.test(location.hash || "");
  /* the mockup's 390 × 600 field: bubble centres, biggest first, and their diameters (by today's activity rank) */
  const CENTERS = [[195, 290], [312, 134], [85, 152], [315, 425], [80, 405], [195, 495], [192, 66], [332, 276], [58, 278], [322, 545], [72, 530], [100, 46]];
  const SIZES = [132, 116, 104, 98, 92, 86, 80, 74, 70, 66, 62, 58];
  const RINGS = ["vio", "pink", "orange", "sky", "teal", "ink", "pink", "gold", "teal", "sky", "orange", "vio"];
  const ORBITS = `<svg class="orbits" viewBox="0 0 400 600" preserveAspectRatio="none" aria-hidden="true" focusable="false"><ellipse cx="200" cy="300" rx="185" ry="250" class="ob1"/><ellipse cx="200" cy="300" rx="120" ry="170" class="ob2"/><ellipse cx="200" cy="300" rx="60" ry="90" class="ob3"/></svg>`;
  const nameOf = (t) => (XK().EN() && t.nameEn ? t.nameEn : t.name);
  const topicHref = (slug) => "#/explore/topic/" + encodeURIComponent(slug);

  function teardown() { G.off.splice(0).forEach((f) => { try { f(); } catch { /* gone */ } }); document.documentElement.classList.remove("xg-lock"); }
  addEventListener("hashchange", () => { if (!here()) { teardown(); document.documentElement.classList.remove("xg-on"); } });
  const frame = (cls, html) => { teardown(); const X = XK(); view.innerHTML = `<div class="xb xv xg ${cls}${X.RM() ? " still" : ""}">${html}</div>`; document.documentElement.classList.add("xb-on", "xv-on", "xg-on"); return view.firstElementChild; };

  async function galaxyData(force) {
    if (!force && G.data && Date.now() - G.at < 60e3) return G.data;
    G.data = await DK().api("GET", "/api/explore/galaxy"); G.at = Date.now(); XK().setPrefs(G.data.prefs); return G.data;
  }
  async function setPref(slug, state) {
    const p = await DK().api("PUT", "/api/explore/topics/prefs", { slug, state });
    if (G.data) { G.data.prefs = p; for (const t of G.data.topics) { t.pinned = p.pinned.includes(t.slug); t.hidden = p.hidden.includes(t.slug); } G.data.count = G.data.topics.filter((t) => !t.hidden).length; }
    XK().setPrefs(p); return p;
  }

  /* ---------- #/explore/galaxy ---------- */
  function bubble(t, k) {
    const { ic, pic, T, num, arPl } = XK(), d = SIZES[Math.min(k, SIZES.length - 1)];
    const quiet = "هادئ اليوم", arToday = t.today ? `${arPl(t.today, "منشور واحد", "منشوران", "منشورات", "منشوراً")} اليوم` : quiet;
    const label = `${nameOf(t)} — ${T(arToday, t.today ? `${num(t.today)} ${t.today === 1 ? "post" : "posts"} today` : "quiet today")}${t.pinned ? T("، مثبّت", ", pinned") : ""}`;
    return `<div class="bub${t.hot ? " hot" : ` rc-${RINGS[k % RINGS.length]}`}${t.pinned ? " pinned" : ""}${d < 72 ? " small" : ""}" data-slug="${DK().h(t.slug)}" data-k="${k}" data-d="${d}">
      <span class="fl"><button type="button" class="hb" aria-label="${DK().h(label)}" aria-haspopup="menu" aria-keyshortcuts="Shift+F10"><span class="o"><span class="in">${pic(t.img, d > 100 ? "m" : "s")}</span></span>
        <span class="lb" aria-hidden="true">${d < 72 ? "" : ic(t.icon || "sparkle")}<bdi>${DK().h(nameOf(t))}</bdi></span>${t.hot ? `<b class="hotst" aria-hidden="true">${ic("fire")}<span>يطلع الآن</span></b>` : ""}<i class="tk" aria-hidden="true">${ic("tack")}</i></button></span></div>`;
  }
  function tray(g) {
    const { ic, pic, T } = XK(), h = DK().h, byS = Object.fromEntries(g.topics.map((t) => [t.slug, t]));
    const pins = g.prefs.pinned.map((s) => byS[s]).filter(Boolean), hid = g.prefs.hidden.map((s) => byS[s] || { slug: s, name: s.startsWith("tag:") ? "#" + s.slice(4) : s });
    return `<div class="r rp"><span class="lbl">${ic("tack")}<span>مثبّتة</span></span>${pins.length ? pins.map((t) => `<a class="pc" href="${topicHref(t.slug)}">${pic(t.img, "s")}<bdi>${h(nameOf(t))}</bdi></a>`).join("") : `<span class="hint">اضغط مطوّلاً على فقاعة لتثبيتها</span>`}</div>
      ${hid.length ? `<div class="r rh"><span class="hd"><span>مخفيّة:</span> <b>${hid.map((t) => `<bdi>${h(nameOf(t))}</bdi>`).join(T("، ", ", "))}</b> · <span>لن تظهر في اقتراحاتك</span></span><button type="button" class="un" data-undo="${h(hid[hid.length - 1].slug)}">${ic("undo")}<span data-noi18n>${T("تراجع", "Undo")}</span></button></div>` : ""}`;
  }
  async function galaxy() {
    const X = XK(), { ic, T } = X;
    const root = frame("xg-gal", `<div class="gtop"><a class="bk" href="#/explore" aria-label="رجوع إلى استكشف">${ic("arrow")}</a><div><h1>${ic("galaxy")}<span>مجرّة المواضيع</span></h1><p class="gsub" data-noi18n>&nbsp;</p></div></div>
      <span class="legend" aria-hidden="true"><i class="l1"></i><i class="l2"></i><i class="l3"></i><span>كلما كبرت الفقاعة زاد نشاطها اليوم</span></span>
      <div class="field" id="xg-field">${ORBITS}<i class="spark s1"></i><i class="spark s2"></i><i class="spark s3"></i><i class="spark s4"></i></div>
      <div class="tray" id="xg-tray" aria-live="polite"></div>`);
    document.documentElement.classList.add("xg-lock");
    requestAnimationFrame(() => root.classList.add("open"));
    let g; try { g = await galaxyData(); } catch (e) { if (!here()) return; root.querySelector("#xg-field").innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => galaxy()); }
    if (!root.isConnected) return;
    const live = g.topics.filter((t) => !t.hidden).slice(0, CENTERS.length);
    root.querySelector(".gsub").textContent = T(`${X.arPl(g.count, "موضوع واحد يدور", "موضوعان يدوران", "مواضيع تدور", "موضوعاً يدور")} حولك الآن`, `${g.count} ${g.count === 1 ? "topic" : "topics"} around you now`);
    const field = root.querySelector("#xg-field");
    field.insertAdjacentHTML("beforeend", live.map(bubble).join(""));
    paintTray(root, g); place(root);
    on(window, "resize", () => place(root));
    bindBubbles(root, live);
  }
  /** positions: the mockup's centres scaled to the field (390 × 600 at a 390 × 844 phone) */
  function place(root) {
    const field = root.querySelector("#xg-field"); if (!field) return;
    const W = field.clientWidth, H = field.clientHeight, sx = W / 390, sy = H / 600, s = Math.min(1.25, Math.max(0.78, Math.min(sx, sy * 1.05)));
    field.querySelectorAll(".bub").forEach((b) => {
      const k = +b.dataset.k, d = Math.round(+b.dataset.d * s), [cx, cy] = CENTERS[k];
      b.style.setProperty("--d", d + "px"); b.style.left = Math.round(cx * sx - d / 2) + "px"; b.style.top = Math.round(cy * sy - d / 2) + "px";
      b.style.setProperty("--t", (2.6 + (k * 0.37) % 1.6).toFixed(2) + "s"); b.style.setProperty("--dl", (-(k * 0.53) % 2).toFixed(2) + "s");
    });
  }
  function paintTray(root, g) { const t = root.querySelector("#xg-tray"); if (t) t.innerHTML = tray(g); }
  function closePop(root, refocus) {
    root.querySelectorAll(".bpop").forEach((p) => p.remove());
    const s = root.querySelector(".bub.sel"); if (s) { s.classList.remove("sel"); s.querySelector(".hb").setAttribute("aria-expanded", "false"); if (refocus) s.querySelector(".hb").focus(); }
  }
  function showPop(root, b) {
    const { ic } = XK(); closePop(root);
    const t = G.data.topics.find((x) => x.slug === b.dataset.slug); if (!t) return;
    b.classList.add("sel"); b.querySelector(".hb").setAttribute("aria-expanded", "true");
    b.querySelector(".fl").insertAdjacentHTML("beforeend", `<div class="bpop" role="menu" aria-label="${DK().h(nameOf(t))}"><button type="button" role="menuitem" data-act="${t.pinned ? "unpin" : "pin"}">${ic("tack")}<span>${t.pinned ? "ألغِ التثبيت" : "ثبّت"}</span></button><button type="button" role="menuitem" data-act="hide">${ic("eyeoff")}<span>أخفِ</span></button></div>`);
    XK().buzz(12);
    b.querySelector(".bpop button").focus({ preventScroll: true });
  }
  function bindBubbles(root, live) {
    const field = root.querySelector("#xg-field");
    field.querySelectorAll(".bub").forEach((b) => {
      const hb = b.querySelector(".hb"); let tm = 0, lp = false, sx = 0, sy = 0;
      on(hb, "pointerdown", (e) => { if (e.button > 0) return; lp = false; sx = e.clientX; sy = e.clientY; clearTimeout(tm); tm = setTimeout(() => { lp = true; showPop(root, b); }, 550); });
      on(hb, "pointermove", (e) => { if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) clearTimeout(tm); });
      on(hb, "pointerup", () => clearTimeout(tm)); on(hb, "pointercancel", () => clearTimeout(tm));
      on(hb, "contextmenu", (e) => { e.preventDefault(); clearTimeout(tm); lp = true; showPop(root, b); });
      on(hb, "keydown", (e) => { if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); showPop(root, b); } });
      on(hb, "click", (e) => { if (lp) { lp = false; e.preventDefault(); return; } const t = live.find((x) => x.slug === b.dataset.slug); if (t) openTopic(root, b, t); });
    });
    on(field, "click", async (e) => {
      const a = e.target.closest(".bpop [data-act]"); if (!a) { if (!e.target.closest(".bub")) closePop(root); return; }
      const b = a.closest(".bub"), slug = b.dataset.slug, act = a.dataset.act;
      closePop(root);
      try {
        if (act === "hide") { b.classList.add("gonebub"); await setPref(slug, "hide"); DK().live("أُخفي الموضوع"); setTimeout(() => b.remove(), XK().RM() ? 0 : 400); }
        else { await setPref(slug, act === "pin" ? "pin" : "none"); b.classList.toggle("pinned", act === "pin"); DK().live(act === "pin" ? "ثُبّت الموضوع" : "أُلغي التثبيت"); }
        paintTray(root, G.data); root.querySelector(".gsub").textContent = XK().T(`${XK().arPl(G.data.count, "موضوع واحد يدور", "موضوعان يدوران", "مواضيع تدور", "موضوعاً يدور")} حولك الآن`, `${G.data.count} ${G.data.count === 1 ? "topic" : "topics"} around you now`);
      } catch (err) { b.classList.remove("gonebub"); if (typeof toast === "function") toast(err.message); }
    });
    on(root, "keydown", (e) => { if (e.key === "Escape" && root.querySelector(".bpop")) { e.preventDefault(); closePop(root, true); } });
    on(document, "pointerdown", (e) => { if (!e.target.closest(".bub")) closePop(root); });
    on(root.querySelector("#xg-tray"), "click", async (e) => {
      const u = e.target.closest("[data-undo]"); if (!u) return;
      u.disabled = true;
      try { await setPref(u.dataset.undo, "none"); DK().live("عاد الموضوع"); G.key = ""; galaxy(); } catch (err) { u.disabled = false; if (typeof toast === "function") toast(err.message); }
    });
  }
  /** a tap: the galaxy zooms into the bubble, its photo flies into the topic page's ring */
  function openTopic(root, b, t) {
    G.zoom = t; G.from = true;
    if (XK().RM()) { location.hash = topicHref(t.slug); return; }
    const o = b.querySelector(".o").getBoundingClientRect(), field = root.querySelector("#xg-field"), fr = field.getBoundingClientRect();
    field.style.transformOrigin = `${o.left + o.width / 2 - fr.left}px ${o.top + o.height / 2 - fr.top}px`; root.classList.add("zooming");
    const f = document.createElement("div"); f.className = "xg-flyer" + (t.hot ? " hot" : ""); f.innerHTML = XK().pic(t.img, "m");
    Object.assign(f.style, { left: o.left + "px", top: o.top + "px", width: o.width + "px", height: o.height + "px" }); document.body.appendChild(f); G.flyer = f;
    setTimeout(() => { location.hash = topicHref(t.slug); }, 260);
    setTimeout(() => { if (G.flyer === f) { f.remove(); G.flyer = null; } }, 2500); // never left behind
  }

  /* ---------- #/explore/topic/<slug> ---------- */
  function statLine(z) {
    const { ic, T, num, arPl, nInt } = XK(), pct = (z.weekPct > 0 ? "+" : "") + nInt.format(z.weekPct);
    const none = "لا منشورات اليوم بعد", arZ = z.today ? `${arPl(z.today, "منشور واحد", "منشوران", "منشورات", "منشوراً")} اليوم` : none;
    return `<span class="s1">${ic("fire")}<span>${T(arZ, z.today ? `${num(z.today)} ${z.today === 1 ? "post" : "posts"} today` : "No posts yet today")}</span></span>
      <span class="s2">${ic("communities")}<span>${T(arPl(z.pioneers, "رائد واحد", "رائدان", "رواد", "رائد"), `${num(z.pioneers)} ${z.pioneers === 1 ? "pioneer" : "pioneers"}`)}</span></span>
      <span class="s3">${T(`${pct.replace(/^\+/, "+")}٪ هذا الأسبوع`, `${pct}% this week`)}</span>`;
  }
  function ctl(z) {
    const { ic } = XK();
    return `<button type="button" class="zf${z.following ? " on" : ""}" data-z="follow" aria-pressed="${!!z.following}">${ic(z.following ? "check" : "join")}<span>${z.following ? "تتابع الموضوع" : "تابِع الموضوع"}</span></button>
      <button type="button" class="zpin${z.pinned ? " on" : ""}" data-z="pin" aria-pressed="${!!z.pinned}">${ic("tack")}<span>${z.pinned ? "مثبّت" : "ثبّت"}</span></button>
      <button type="button" class="zhide${z.hidden ? " on" : ""}" data-z="hide" aria-pressed="${!!z.hidden}">${ic(z.hidden ? "eye" : "eyeoff")}<span>${z.hidden ? "أظهِر" : "أخفِ"}</span></button>`;
  }
  function stories(z) {
    const { ic, pic, num } = XK(), h = DK().h, enc = DK().enc;
    if (!z.stories.length) return `<p class="znone">لا قصص هنا بعد — كن أول من يكتب فيه.</p>`;
    return `<div class="zstories n${z.stories.length}">${z.stories.map((s, i) => `<a class="zs zs${i + 1}" href="#/post/${enc(s.id)}">${pic(s.img, i ? "m" : "w")}${i === 0 ? `<span class="tilt">قصة اليوم</span>` : ""}<span class="bt"><h4 dir="auto">${h(s.title)}</h4>${i === 0 ? `<span class="meta" data-noi18n><span>${ic("clock")}<span>${XK().T(`${num(s.readMin)} د`, `${s.readMin} min`)}</span></span><span>${ic("heart")}${num(s.likes)}</span></span>` : ""}</span></a>`).join("")}</div>`;
  }
  function people(z) {
    const { face } = XK(), h = DK().h, enc = DK().enc;
    if (!z.people.length) return "";
    return `<div class="xb-sh zsh"><h2>${XK().ic("verified")}<span>رواد يلمعون هنا</span>${XK().SQ}</h2></div>
      <div class="zpio">${z.people.map((u) => `<div class="zp"><a class="zr" href="#/u/${enc(u.handle)}" tabindex="-1" aria-hidden="true">${face(u, "zi")}</a><b><a href="#/u/${enc(u.handle)}"><bdi>${h(u.name)}</bdi></a></b><small data-noi18n><bdi>${h(u.line || "")}</bdi></small>
        <button type="button" class="zfol${u.following ? " on" : ""}" data-fol="${h(u.id)}" aria-pressed="${!!u.following}" aria-label="${h(u.name)}"><span>${u.following ? "تتابعه" : "تابِع"}</span></button></div>`).join("")}</div>`;
  }
  async function topic(raw) {
    const X = XK(), { ic, pic, T } = X, h = DK().h, slug = decodeURIComponent(raw || "");
    const seed = (G.zoom && G.zoom.slug === slug ? G.zoom : null) || G.data?.topics.find((t) => t.slug === slug) || null;
    const back = G.from ? "galaxy" : "explore"; G.from = false;
    const minis = (G.data?.topics || []).filter((t) => !t.hidden && t.slug !== slug).slice(0, 3);
    const root = frame("xg-zoom", `<div class="ztop"><a class="bkp" href="#/explore/galaxy" data-back="${back}">${ic("arrow")}<span>المجرّة</span></a>
        <div class="zmini">${minis.map((t) => `<a href="${topicHref(t.slug)}" aria-label="${h(nameOf(t))}">${pic(t.img, "s")}</a>`).join("")}</div></div>
      <div class="planet${seed?.hot ? " isHot" : ""}" id="xg-planet">${seed ? pic(seed.img, "m", "", true) : "<span class=\"ph0\"></span>"}<b class="hotst" aria-hidden="true">${ic("fire")}<span>يطلع الآن</span></b><i class="orb o1"></i><i class="orb o2"></i></div>
      <div class="zc"><div class="zhead"><h1 class="zname" dir="auto">${seed ? h(nameOf(seed)) : "&nbsp;"}</h1><div class="zstats" data-noi18n><span class="sk"></span><span class="sk"></span></div><div class="zctl"></div></div><div id="xg-zbody"><div class="skel"></div></div></div>`);
    scrollTo(0, 0);
    const planet = root.querySelector("#xg-planet"), f = G.flyer;
    if (f && !X.RM()) {
      planet.classList.add("hidden");
      requestAnimationFrame(() => { const p = planet.getBoundingClientRect(); f.classList.add("go"); Object.assign(f.style, { left: p.left + "px", top: p.top + "px", width: p.width + "px", height: p.height + "px" }); });
      setTimeout(() => { planet.classList.remove("hidden"); f.remove(); if (G.flyer === f) G.flyer = null; }, 740);
    } else if (f) { f.remove(); G.flyer = null; }
    requestAnimationFrame(() => root.classList.add("in"));
    on(root.querySelector(".bkp"), "click", (e) => { if (e.currentTarget.dataset.back === "galaxy" && history.length > 1) { e.preventDefault(); history.back(); } });
    let z; try { if (!G.data) galaxyData().catch(() => { }); z = await DK().api("GET", "/api/explore/topic/" + encodeURIComponent(slug)); }
    catch (e) { if (!root.isConnected) return; root.querySelector("#xg-zbody").innerHTML = DK().errBox(e.message, true); return DK().bindRetry(() => topic(raw)); }
    if (!root.isConnected) return;
    if (z.people?.length) DK().ensureUsers(z.people.filter((u) => u.id && u.handle));
    if (!seed) { planet.innerHTML = pic(z.img, "m", "", true) + planet.innerHTML.replace(/<span class="ph0"><\/span>/, ""); planet.classList.toggle("isHot", !!z.hot); }
    root.querySelector(".zname").textContent = nameOf(z);
    root.querySelector(".zstats").innerHTML = statLine(z);
    root.querySelector(".zctl").innerHTML = ctl(z);
    root.querySelector("#xg-zbody").innerHTML = `<div class="xb-sh zsh"><h2>${ic("sparkle")}<span>أبرز القصص</span>${X.SQ}</h2></div>${stories(z)}${people(z)}`;
    bindZoom(root, z);
  }
  function bindZoom(root, z) {
    const api = DK().api, enc = DK().enc, live = DK().live;
    on(root.querySelector(".zctl"), "click", async (e) => {
      const b = e.target.closest("[data-z]"); if (!b || b.disabled) return; b.disabled = true;
      try {
        if (b.dataset.z === "follow") { const kind = z.kind === "tag" ? "tag" : "topic", ref = z.kind === "tag" ? z.slug.slice(4) : z.slug; await api(z.following ? "DELETE" : "PUT", `/api/follows/${kind}/${enc(ref)}`); z.following = !z.following; live(z.following ? "تتابع الموضوع الآن" : "ألغيت متابعة الموضوع"); }
        else if (b.dataset.z === "pin") { const p = await setPref(z.slug, z.pinned ? "none" : "pin"); z.pinned = p.pinned.includes(z.slug); z.hidden = p.hidden.includes(z.slug); live(z.pinned ? "ثُبّت الموضوع" : "أُلغي التثبيت"); }
        else { const p = await setPref(z.slug, z.hidden ? "none" : "hide"); z.hidden = p.hidden.includes(z.slug); z.pinned = p.pinned.includes(z.slug); live(z.hidden ? "أُخفي الموضوع" : "عاد الموضوع"); }
        root.querySelector(".zctl").innerHTML = ctl(z); root.querySelector(`[data-z="${b.dataset.z}"]`)?.focus();
        if (!XK().RM()) root.querySelector(`[data-z="${b.dataset.z}"]`)?.animate?.([{ transform: "scale(.92)" }, { transform: "scale(1.05)" }, { transform: "none" }], { duration: 340 });
      } catch (err) { b.disabled = false; if (typeof toast === "function") toast(err.message); }
    });
    on(root.querySelector("#xg-zbody"), "click", (e) => {
      const f = e.target.closest("[data-fol]"); if (!f) return;
      const id = f.dataset.fol, u = z.people.find((x) => x.id === id);
      if (typeof Cmd === "undefined" || !DB.me || DB.me === "u0") { location.hash = "#/u/" + enc(u?.handle || ""); return; }
      Cmd.toggleFollow(id); const onF = !!S.follows(DB.me, id); if (u) u.following = onF;
      f.classList.toggle("on", onF); f.setAttribute("aria-pressed", String(onF)); f.innerHTML = `<span>${onF ? "تتابعه" : "تابِع"}</span>`;
      if (!XK().RM()) f.animate?.([{ transform: "scale(.9)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: 340 });
      live(onF ? "تمت المتابعة" : "أُلغيت المتابعة");
    });
  }

  function show(a, b) {
    if (!XK() || !DK()) return;
    if (!DK().online()) { location.hash = "#/explore"; return; }
    const key = a + "/" + (b || ""); if (G.key === key && view.querySelector(":scope > .xg")) return; // a store refresh re-routed the same page: keep it
    G.key = key;
    return a === "topic" ? topic(b) : galaxy();
  }
  window.MPGalaxy = { show, state: () => ({ data: G.data }), refresh: () => galaxyData(true) };
  if (here() && typeof route === "function") route(); // development: every script is on the page, the route may already be waiting
})();
