/* =====================================================================
 * مجتمع بلس — v2.175 «نبض الآن» (pulse-ui.js + pulse.css), the lazy sub-chunk «pulse» of «explore» (itself a sub-chunk of
 * «discovery»): 0 bytes in the core bundle and in the explore chunk. Layout = Explore phase-5 mockup A «نبض الآن»:
 *   the section at the top of Explore (MPPulse.html / bind, from GET /api/explore/now, fetched with the page so nothing jumps):
 *     the greeting with today's counts and the «صمّم استكشافك» chip; «يحدث الآن» — glowing story circles built from the app's
 *     own live rooms and the events happening right now (topic ring, «مباشر», kind icon, listeners), a spotlight card that the
 *     circles swap (hosts, «انضم» → the room itself / the event), «كل الغرف» → #/rooms; hidden when nothing is live;
 *     «فعاليات الرواد» — الكل / أونلاين / حضوري, a city chip, a 9-day calendar strip, a shelf of tilted ticket cards (photo, date
 *     sticker, time in the member's own time zone, attendee faces, «ليش أشوف هذا؟» with «أكثر / أقل من هذا», «سأحضر» = the
 *     event's own free ticket, «ذكّرني» = its own reminder), «كل الفعاليات» → #/events, and the Pi Day / Pi2Day countdowns.
 *   #/explore/event/<id> — the event as Explore draws it (cover, stickers, organizer, date / time boxes, «أضف للتقويم» = the
 *     event's .ics, share, «صفحة الفعالية» → #/event/<id>, the place, the agenda, who is going, a fixed «ذكّرني / سأحضر» bar);
 *     #/event/<id> stays the full page (ticket, QR, check-in, management).
 *   The RSVP sheet: confetti (not with «تقليل الحركة»), your face in the stack, «قبل يوم / قبل ساعة / عند البدء», «ادعُ صديقاً»,
 *     «أضف للتقويم». The «صمّم استكشافك» sheet: topic bubbles (the phase-2 pins), أقل / عادي / أكثر per content type, «لك اليوم»,
 *     «ابدأ من جديد», «احفظ ذوقي» — it orders Explore only and points to «مركز الاهتمامات» (#/interests).
 * No prices of any kind. Motion: transform and opacity only, paused offscreen; «تقليل الحركة» (system or a11y) turns it off.
 * ===================================================================== */
(function Pulse() {
  if (window.MPPulse) return;
  const DK = () => window.MPDiscovery && MPDiscovery.kit, XK = () => window.MPExplore && MPExplore.kit;
  const G = { off: [], d: null, sel: 0, mode: "all", city: "", day: "", key: null, prev: null, ev: null, io: null };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); G.off.push(() => t.removeEventListener(ev, fn, o)); };
  const h = (s) => DK().h(s), enc = (s) => DK().enc(s), api = (...a) => DK().api(...a);
  const EN = () => XK().EN(), T = (a, e) => XK().T(a, e), RM = () => XK().RM();
  const ic = (n, c) => XK().ic(n, c);
  const here = () => /^#\/explore\/event\//.test(location.hash || "");

  (function sprite() {
    if (document.getElementById("xpi-sprite")) return;
    const s = `<symbol id="xbi-live" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.6" class="xg"/><path d="M8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2" class="xs"/></symbol><symbol id="xbi-mic" viewBox="0 0 24 24"><path d="M9 4.5a3 3 0 0 1 6 0v6.5a3 3 0 0 1-6 0z" class="xf"/><path d="M9 4.5a3 3 0 0 1 6 0v6.5a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" class="xs"/></symbol><symbol id="xbi-video" viewBox="0 0 24 24"><path d="M3.5 6.5h12v11h-12z" class="xf"/><path d="M5 6.5h9a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16V8A1.5 1.5 0 0 1 5 6.5zM15.5 10.5l5-3v9l-5-3" class="xs"/></symbol><symbol id="xbi-cal" viewBox="0 0 24 24"><path d="M4 9.5h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" class="xf"/><path d="M6 5h12a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 9.5h16M8.5 3v4M15.5 3v4" class="xs"/><circle cx="8.5" cy="14" r="1.1" class="xg"/><circle cx="12" cy="14" r="1.1" class="xg"/></symbol><symbol id="xbi-calplus" viewBox="0 0 24 24"><path d="M4 9.5h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" class="xf"/><path d="M6 5h12a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 9.5h16M8.5 3v4M15.5 3v4M12 12.2v5.6M9.2 15h5.6" class="xs"/></symbol><symbol id="xbi-bellr" viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4z" class="xf"/><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4zM10 20.6a2.2 2.2 0 0 0 4 0M3 8.5a9 9 0 0 1 2.4-4.3M21 8.5a9 9 0 0 0-2.4-4.3" class="xs"/></symbol><symbol id="xbi-globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M3.5 12h17M12 3.5c2.6 2.5 3.8 5.3 3.8 8.5s-1.2 6-3.8 8.5c-2.6-2.5-3.8-5.3-3.8-8.5S9.4 6 12 3.5z" class="xs"/></symbol><symbol id="xbi-ticket" viewBox="0 0 24 24"><path d="M3.5 7h17v3a2 2 0 0 0 0 4v3h-17v-3a2 2 0 0 0 0-4z" class="xf"/><path d="M3.5 7h17v3a2 2 0 0 0 0 4v3h-17v-3a2 2 0 0 0 0-4zM14.5 7v10" class="xs"/><path d="M6.80 10.99Q9.00 10.48 11.20 10.84M8.08 10.79L7.72 14.07M9.79 10.70V13.12Q9.79 14.09 10.80 13.70" class="xs xs16"/></symbol><symbol id="xbi-sliders" viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" class="xs"/><circle cx="15" cy="7" r="2.2" class="xf"/><circle cx="15" cy="7" r="2.2" class="xs"/><circle cx="9" cy="17" r="2.2" class="xf"/><circle cx="9" cy="17" r="2.2" class="xs"/></symbol><symbol id="xbi-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" class="xs"/></symbol><symbol id="xbi-minus" viewBox="0 0 24 24"><path d="M5 12h14" class="xs"/></symbol><symbol id="xbi-up" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M8 13.5l4-4 4 4" class="xs"/></symbol><symbol id="xbi-down" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M8 10.5l4 4 4-4" class="xs"/></symbol><symbol id="xbi-reset" viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4v4.5H9" class="xs"/><circle cx="12" cy="12" r="1.4" class="xg"/></symbol><symbol id="xbi-why" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6" class="xs"/><circle cx="12" cy="16.8" r="1.1" class="xg"/></symbol><symbol id="xbi-map" viewBox="0 0 24 24"><path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" class="xf xf50"/><path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13" class="xs"/></symbol><symbol id="xbi-users" viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2" class="xf"/><circle cx="9" cy="8.5" r="3.2" class="xs"/><path d="M3 19.5c.5-3.2 3-5 6-5s5.5 1.8 6 5M15.5 5.5a3 3 0 0 1 0 6M17.5 14.6c2 .6 3.2 2.3 3.5 4.9" class="xs"/></symbol><symbol id="xbi-agenda" viewBox="0 0 24 24"><path d="M5 4.5h14v15H5z" class="xf xf35"/><path d="M6.5 4.5h11A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18V6a1.5 1.5 0 0 1 1.5-1.5zM9 9h6.5M9 12.5h6.5M9 16h4" class="xs"/><circle cx="7.2" cy="9" r=".8" class="xg"/><circle cx="7.2" cy="12.5" r=".8" class="xg"/><circle cx="7.2" cy="16" r=".8" class="xg"/></symbol><symbol id="xbi-ext" viewBox="0 0 24 24"><path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4.5A1.5 1.5 0 0 1 15.5 20h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10" class="xs"/></symbol><symbol id="xbi-close" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" class="xs"/></symbol><symbol id="xbi-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" class="xf"/><circle cx="12" cy="12" r="4" class="xs"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" class="xs"/></symbol>`;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="xpi-sprite" class="xb-sprite" width="0" height="0" aria-hidden="true" focusable="false">${s}</svg>`);
  })();

  /* ---------- numbers, dates and the member's own time zone ---------- */
  const NF = {}; const n0 = (n) => { const l = EN() ? "en-US" : "ar-SA-u-nu-arab"; try { return (NF[l] ||= new Intl.NumberFormat(l, { maximumFractionDigits: 0 })).format(+n || 0); } catch { return String(n); } };
  const LOC = () => (EN() ? "en-GB" : "ar-u-nu-arab-ca-gregory");
  const DF = {}; const df = (d, o) => { const k = LOC() + JSON.stringify(o); try { return (DF[k] ||= new Intl.DateTimeFormat(LOC(), o)).format(d); } catch { return d.toISOString().slice(0, 16); } };
  const wd = (d) => df(d, { weekday: "long" });
  const WDS = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
  const wdShort = (d) => (EN() ? df(d, { weekday: "short" }) : WDS[d.getDay()]);
  const dayNum = (d) => df(d, { day: "numeric" }), mon = (d) => df(d, { month: "long" });
  const hm = (d) => df(d, { hour: "numeric", minute: "2-digit" });
  const ymd = (d) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const TZC = { "Asia/Riyadh": ["الرياض", "Riyadh"], "Asia/Dubai": ["دبي", "Dubai"], "Asia/Kuwait": ["الكويت", "Kuwait"], "Asia/Qatar": ["الدوحة", "Doha"], "Asia/Bahrain": ["المنامة", "Manama"], "Asia/Muscat": ["مسقط", "Muscat"], "Africa/Cairo": ["القاهرة", "Cairo"], "Asia/Amman": ["عمّان", "Amman"], "Asia/Baghdad": ["بغداد", "Baghdad"], "Africa/Casablanca": ["الدار البيضاء", "Casablanca"], "Europe/London": ["لندن", "London"], "Europe/Istanbul": ["إسطنبول", "Istanbul"] };
  function tz() {
    let id = "UTC"; try { id = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* old browser */ }
    const off = -new Date().getTimezoneOffset() / 60, sign = off >= 0 ? "+" : "−", abs = Math.abs(off);
    const city = TZC[id] ? T(...TZC[id]) : id.split("/").pop().replace(/_/g, " ");
    return { id, city, short: T(`${city} ${sign}${n0(abs)}`, `${city} ${sign}${abs}`), long: T(`${city} (غرينتش${sign}${n0(abs)})`, `${city} (GMT${sign}${abs})`) };
  }
  const daysTo = (d) => { const a = new Date(ymd(new Date()) + "T00:00:00"), b = new Date(ymd(d) + "T00:00:00"); return Math.round((b - a) / 864e5); };
  const whenWord = (s, e) => {
    const t = Date.now(), st = Date.parse(s), en = e ? Date.parse(e) : st + 7200e3; if (st <= t && en > t) return T("جارية الآن", "Happening now");
    const n = daysTo(new Date(s)); return n <= 0 ? T("اليوم", "Today") : n === 1 ? T("غداً", "Tomorrow") : n === 2 ? T("بعد يومين", "In 2 days") : n <= 10 ? T(`بعد ${n0(n)} أيام`, `In ${n} days`) : T(`بعد ${n0(n)} يوماً`, `In ${n} days`);
  };
  const people = (n) => T(n === 1 ? "رائد واحد" : n === 2 ? "رائدان" : n <= 10 ? `${n0(n)} رواد` : `${n0(n)} رائداً`, `${n} ${n === 1 ? "pioneer" : "pioneers"}`);
  const loc = (ar, en) => (EN() && en ? en : ar);
  const sv = (o) => { const v = Object.entries(o).filter(([, x]) => x != null && x !== "").map(([k, x]) => `--${k}:${x}`).join(";"); return v ? ` style="${h(v)}"` : ""; };
  const avSrc = (u) => { const a = u && u.avatar; return !a ? "" : typeof a === "string" ? a : a["200"] || a["64"] || ""; };
  const face = (u, cls = "") => (avSrc(u) ? `<img${cls ? ` class="${cls}"` : ""} src="${h(avSrc(u))}" alt="" loading="lazy" decoding="async">` : `<span class="mono${cls ? " " + cls : ""}"${sv({ c: u?.color })} aria-hidden="true">${h(String(u?.name || "؟").trim()[0] || "؟")}</span>`);
  const faces = (list, more, cls = "faces") => `<span class="${cls}" aria-hidden="true">${list.map((u) => face(u)).join("")}${more > 0 ? `<b data-noi18n>+${n0(more)}</b>` : ""}</span>`;
  const pic = (p, size, eager) => XK().pic(p, size, "", !!eager);
  const TC = { dev: "sky", ai: "sky", learn: "sky", startups: "pink", events: "teal", merchants: "orange", invest: "orange", design: "vio", cities: "mint", pi: "plum", games: "plum" };
  const tc = (t) => "tc-" + (TC[t] || "plum");
  const KIND = { room: ["mic", "غرفة صوتية", "Voice room"], online: ["video", "بث مباشر", "Live stream"], meet: ["pin", "فعالية الآن", "Live event"] };
  const unit = (k, n) => (k === "room" ? T(n === 1 ? "يستمع" : "يستمعون", n === 1 ? "listening" : "listening") : k === "online" ? T("يشاهدون", "watching") : T("حاضرون", "here"));
  const firstName = (s) => String(s || "").trim().split(/\s+/)[0] || "";
  const LDOT = (t) => `<b class="ldot"><i aria-hidden="true"></i>${t}</b>`;
  const ptoast = (root, b, icon = "check") => {
    let t = (root || document).querySelector(".xp-toast"); if (!t) { (root || document.body).insertAdjacentHTML("beforeend", `<div class="xp-toast" role="status" aria-live="polite"></div>`); t = (root || document.body).querySelector(".xp-toast"); }
    t.innerHTML = `${ic(icon)}<span>${b}</span>`; t.classList.remove("show"); void t.offsetWidth; t.classList.add("show"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2400);
  };
  async function share(title, path) {
    const url = location.origin + location.pathname + path;
    try { if (navigator.share) { await navigator.share({ title, url }); return false; } await navigator.clipboard.writeText(url); return true; } catch { return false; }
  }

  /* =================== the section =================== */
  const data = () => api("GET", "/api/explore/now");
  function greet(d) {
    const hr = +new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false }).format(new Date()) % 24;
    const g = hr < 12 ? T("صباح الخير", "Good morning") : T("مساء الخير", "Good evening"), nm = firstName(d.me?.name);
    const lv = d.counts.live, wk = d.counts.week;
    const a = lv ? T(lv === 1 ? "بث مباشر واحد" : lv === 2 ? "بثّان مباشران" : `${n0(lv)} بثوث مباشرة`, `${lv} live now`) : T("لا بث مباشر الآن", "Nothing live now");
    const b = T(wk === 0 ? "لا فعاليات هالأسبوع" : wk === 1 ? "فعالية واحدة هالأسبوع" : wk === 2 ? "فعاليتان هالأسبوع" : `${n0(wk)} فعاليات هالأسبوع`, `${wk} ${wk === 1 ? "event" : "events"} this week`);
    return `<div class="pt"><p class="hi" data-noi18n><span>${g}${nm ? T(` يا ${h(nm)}`, `, ${h(nm)}`) : ""}</span><small>${a} ${T("و", "· ")}${b}</small></p>
      <button type="button" class="dsg xu-chip" id="xp-dsg" aria-haspopup="dialog">${ic("sliders")}<span>${T("صمّم استكشافك", "Design your Explore")}</span></button></div>`;
  }
  function circle(L, k) {
    const [ki, ka, ke] = KIND[L.kind] || KIND.room;
    return `<button type="button" class="lc ${tc(L.topic)}${k === G.sel ? " sel" : ""}" data-k="${k}" aria-pressed="${k === G.sel}" aria-label="${h(`${L.title} — ${T(ka, ke)}، ${n0(L.n)} ${unit(L.kind, L.n)}`)}">
      <span class="rg"><span class="in">${L.img?.src ? `<img src="${h(L.img.src)}" alt="" loading="lazy" decoding="async">` : pic(L.img, "s")}</span><i class="kd" aria-hidden="true">${ic(ki)}</i>${LDOT(T("مباشر", "Live"))}</span>
      <span class="cnt" data-noi18n>${ic("users")}${n0(L.n)}</span><b data-noi18n>${h(L.title)}</b></button>`;
  }
  function peek(L) {
    const [ki, ka, ke] = KIND[L.kind] || KIND.room, room = L.kind === "room";
    const wv = room ? `<span class="wv" aria-hidden="true">${[12, 20, 26, 16, 22, 10].map((x, i) => `<u${sv({ h: x + "px", dl: (i * 0.13).toFixed(2) + "s" })}></u>`).join("")}</span>` : "";
    const names = L.hosts.slice(0, 2).map((u) => firstName(u.name));
    return `<div class="peek xu-card ${tc(L.topic)}" id="xp-peek" aria-live="polite"><span class="pv">${L.cover?.src ? `<img src="${h(L.cover.src)}" alt="" loading="lazy">` : pic(L.cover, "s")}${wv}</span>
      <div class="pb"><span class="pk" data-noi18n>${ic(ki)}${T(ka, ke)}${L.topicName ? ` · ${h(loc(L.topicName, L.topicNameEn))}` : ""}</span><h3 data-noi18n>${h(L.title)}</h3>
      <span class="pr" data-noi18n>${faces(L.hosts.slice(0, 3), 0)}<bdi>${h(names.join(T(" و", " & ")))}</bdi> · ${n0(L.n)} ${unit(L.kind, L.n)}</span>
      <div class="pa"><span class="out">${ic("ext")}${room ? T("تُفتح في «الغرف الصوتية»", "Opens in Audio rooms") : T("تُفتح في صفحة الفعالية", "Opens the event")}</span><a class="btn bjoin" href="${h(L.href)}">${ic("join")}<span>${T("انضم", "Join")}</span></a></div></div></div>`;
  }
  function livePart(d) {
    if (!d.live.length) return "";
    return `<div class="xb-sh xp-sh"><h2>${ic("live")}<span>${T("يحدث الآن", "Live now")}</span>${LDOT(T(`${n0(d.live.length)} الآن`, `${d.live.length} now`))}${XK().SQ}</h2><a class="xu-more" href="#/rooms">${T("كل الغرف", "All rooms")}${ic("arrow", "flip")}</a></div>
      ${XK().how("الغرف والفعاليات ينظّمها رواد المجتمع", "Run by members")}
      <div class="lstrip" role="group" aria-label="${h(T("يحدث الآن", "Live now"))}">${d.live.map(circle).join("")}</div>${peek(d.live[Math.min(G.sel, d.live.length - 1)])}`;
  }
  const filtered = (d) => d.events.filter((e) => (G.mode === "all" || e.kind === G.mode) && (!G.city || e.kind === "online" || e.city === G.city));
  function calStrip(d) {
    const list = filtered(d), now = new Date(), out = [];
    for (let k = 0; k < 9; k++) {
      const x = new Date(now.getTime() + k * 864e5), key = ymd(x), n = list.filter((e) => ymd(new Date(e.startsAt)) === key).length;
      out.push(`<button type="button" class="cd${G.day === key ? " on" : ""}${k === 0 ? " tdy" : ""}" data-d="${key}" aria-pressed="${G.day === key}" aria-label="${h(`${df(x, { weekday: "long", day: "numeric", month: "long" })}، ${T(n === 0 ? "لا فعاليات" : n === 1 ? "فعالية واحدة" : n === 2 ? "فعاليتان" : `${n0(n)} فعاليات`, `${n} events`)}`)}"><small>${k === 0 ? T("اليوم", "Today") : wdShort(x)}</small><b>${dayNum(x)}</b><span class="dots" aria-hidden="true">${"<u></u>".repeat(Math.min(3, n))}</span></button>`);
    }
    return `<div class="cstrip" role="group" aria-label="${h(T("الأيام القادمة", "The next days"))}">${out.join("")}</div>`;
  }
  const WHY = {
    topic: (w) => T(`لأنك تتابع «${h(w.t)}»`, `Because you follow “${h(w.te || w.t)}”`), friends: (w) => T(w.n === 1 ? "واحد ممن تتابعهم سيحضر" : `${n0(w.n)} ممن تتابعهم سيحضرون`, `${w.n} people you follow are going`),
    city: (w) => T(w.n === 2 ? `لأنك حضرت لقاءين في ${h(w.city)}` : `لأنك حضرت ${n0(w.n)} لقاءات في ${h(w.city)}`, `Because you went to ${w.n} meetups in ${h(w.city)}`), near: (w) => T(`قريبة منك في ${h(w.city)}`, `Near you in ${h(w.city)}`),
    level: (w) => T(w.k === "online" ? "طلبت أكثر من الورش الأونلاين" : "طلبت أكثر من اللقاءات الحضورية", w.k === "online" ? "You asked for more online sessions" : "You asked for more meetups"),
    more: (w) => T(`طلبت أكثر من «${h(w.t)}»`, `You asked for more “${h(w.te || w.t)}”`), soon: () => T("تبدأ قريباً", "Starting soon"), popular: (w) => T(`${people(w.n)} سيحضرون`, `${w.n} pioneers are going`), new: () => T("فعالية جديدة للرواد", "A new pioneer event")
  };
  function ticket(e, k) {
    const s = new Date(e.startsAt), online = e.kind === "online";
    const more = Math.max(0, e.going - e.faces.length);
    return `<article class="tkt ${tc(e.topic)}" role="listitem" data-id="${h(e.id)}" aria-labelledby="xp-t-${k}"><span class="dt" aria-hidden="true"><b>${dayNum(s)}</b><small>${wd(s)}</small></span>
      <div class="tin xu-card"><a class="tph" href="#/explore/event/${enc(e.id)}" tabindex="-1" aria-hidden="true">${pic(e.cover, "m")}<span class="ty" data-noi18n>${online ? `${ic("globe")}${T("أونلاين", "Online")}` : `${ic("pin")}${T("حضوري", "In person")}${e.city ? ` · ${h(e.city)}` : ""}`}</span></a>
      <div class="perf" aria-hidden="true"></div><div class="tb2"><h3 id="xp-t-${k}"><a href="#/explore/event/${enc(e.id)}" data-noi18n>${h(e.title)}</a></h3>
      <span class="tmr" data-noi18n>${ic("clock")}${EN() ? df(s, { weekday: "short", day: "numeric", month: "short" }) : `${wd(s)} ${dayNum(s)} ${mon(s)}`} · ${hm(s)} ${T("بتوقيتك", "your time")}</span>
      <span class="att" data-noi18n>${faces(e.faces.slice(0, 3), more)}${e.friends ? T(e.friends === 1 ? "واحد ممن تتابعهم" : `${n0(e.friends)} ممن تتابعهم`, `${e.friends} you follow`) : e.going ? T(`${people(e.going)} سيحضرون`, `${e.going} going`) : T("كن أول الحضور", "Be the first to go")}</span>
      <div class="ta">${rsBtn(e)}${rmBtn(e)}</div></div></div>
      <button type="button" class="whyc" aria-expanded="false">${ic("why")}<span>${T("ليش أشوف هذا؟", "Why am I seeing this?")}</span></button></article>`;
  }
  const rsBtn = (e, cls = "btn bgo rs") => e.mine.organizer ? `<a class="${cls}" href="#/event/${enc(e.id)}">${ic("ticket")}<span>${T("تديرها أنت", "You host it")}</span></a>`
    : e.mine.going ? `<a class="${cls} done" href="#/event/${enc(e.id)}" aria-label="${h(T("سأحضر — افتح تذكرتي", "Going — open my ticket"))}">${ic("check")}<span>${T("سأحضر ✓", "Going ✓")}</span></a>`
      : e.mine.waitlist ? `<a class="${cls}" href="#/event/${enc(e.id)}">${ic("clock")}<span>${T("في قائمة الانتظار", "On the waitlist")}</span></a>`
        : `<button type="button" class="${cls}" data-rs="${h(e.id)}">${ic("ticket")}<span>${T("سأحضر", "I'm going")}</span></button>`;
  const rmBtn = (e, cls = "btn bbell rm") => `<button type="button" class="${cls}${e.mine.remind ? " done" : ""}" data-rm="${h(e.id)}" aria-pressed="${!!e.mine.remind}">${ic("bellr")}<span>${T("ذكّرني", "Remind me")}</span></button>`;
  function countdowns() {
    const M = [["2027-03-14", "يوم باي", "Pi Day", "Pi Day · احتفالات حول العالم", "Pi Day · celebrations around the world", "c1"], ["2027-06-28", "يوم باي الثاني", "Pi2Day", "Pi2Day · ذكرى الرواد", "Pi2Day · a pioneers' anniversary", "c2"]];
    const live = M.map(([d, a, e, sa, se, c]) => ({ dt: new Date(d + "T00:00:00"), a, e, sa, se, c })).filter((m) => daysTo(m.dt) >= 0);
    if (!live.length) return "";
    return `<div class="cdh xu-subh"><p>${ic("pi")}<span>${T("مواعيد الرواد الكبرى", "Big pioneer dates")}</span></p><small class="xu-badge">${T("تواريخ فقط", "Dates only")}</small></div><div class="cdns">${live.map((m) => { const n = daysTo(m.dt); return `<div class="cdn xu-card ${m.c}"${sv({ p: String(Math.max(4, 100 - Math.round(n / 3.65))) })}><span class="cdr" aria-hidden="true"><i>π</i></span><span class="cdt" data-noi18n><small>${df(m.dt, { day: "numeric", month: "long", year: "numeric" })}</small><b>${T(m.a, m.e)}</b><em>${T(m.sa, m.se)}</em></span><span class="cdc" data-noi18n><b>${n0(n)}</b><small>${T(n === 1 ? "يوم" : n === 2 ? "يومان" : n <= 10 ? "أيام" : "يوماً", n === 1 ? "day" : "days")}</small></span></div>`; }).join("")}</div>`;
  }
  function shelf(d) {
    const list = filtered(d).filter((e) => !G.day || ymd(new Date(e.startsAt)) === G.day);
    return list.length ? list.map(ticket).join("") : `<p class="tnone xu-card" role="listitem">${G.day ? T("لا فعاليات في هذا اليوم، جرّب يوماً آخر", "No events that day, try another") : T("لا فعاليات تطابق اختيارك الآن", "No events match your choice right now")}</p>`;
  }
  function eventsPart(d) {
    const cities = d.cities || [];
    return `<div class="xb-sh xp-sh"><h2>${ic("events")}<span>${T("فعاليات الرواد", "Pioneer events")}</span>${XK().SQ}</h2><a class="xu-more" href="#/events">${T("كل الفعاليات", "All events")}${ic("arrow", "flip")}</a></div>${d.live.length ? "" : XK().how("ينظّمها رواد المجتمع", "Run by members")}
      <div class="flt"><span class="seg3 xu-tabs" role="radiogroup" aria-label="${h(T("نوع الفعالية", "Event type"))}">${[["all", "الكل", "All"], ["online", "أونلاين", "Online"], ["meet", "حضوري", "In person"]].map(([k, a, e]) => `<button type="button" role="radio" class="xu-tab${G.mode === k ? " on" : ""}" data-m="${k}" aria-checked="${G.mode === k}">${T(a, e)}</button>`).join("")}</span>
        ${cities.length ? `<label class="cityc xu-chip">${ic("pin")}<select id="xp-city" aria-label="${h(T("المدينة", "City"))}"><option value="">${T("كل المدن", "All cities")}</option>${cities.map((c) => `<option value="${h(c)}"${G.city === c ? " selected" : ""}>${h(c)}</option>`).join("")}</select></label>` : ""}</div>
      ${calStrip(d)}<div class="tshelf" role="list" id="xp-shelf" aria-label="${h(T("فعاليات الرواد", "Pioneer events"))}">${shelf(d)}</div>
      <p class="tzl"><span class="tzc">${ic("globe")}${T("بتوقيتك", "Your time")} · ${h(tz().long)}</span></p>${countdowns()}
      <p class="outl">${ic("ext")}<span>${T("«سأحضر» يحجز مقعدك في صفحة الفعالية نفسها", "“Going” books your seat on the event's own page")}</span></p>`;
  }
  /* v2.177: «أبواب الاكتشاف» moved up — Explore draws it right under the search, so «نبض الآن» is live + events only */
  const order = (d) => (d.order || ["live", "events"]).filter((k) => k !== "doors");
  function html(d) {
    if (!d) return "";
    G.d = d; if (!G.city && d.me?.city) G.city = d.me.city;
    const parts = { live: livePart(d), events: eventsPart(d) };
    return `<section class="xb-pulse" id="xb-pulse" aria-label="${h(T("نبض الآن", "Pulse now"))}">${greet(d)}<div class="xp-o">${order(d).map((k) => parts[k]).join("")}</div></section>`;
  }

  /* ---------- behaviour ---------- */
  function rerender(root, which) {
    const d = G.d; if (!root || !d) return;
    if (which === "shelf") { root.querySelector("#xp-shelf").innerHTML = shelf(d); root.querySelector(".cstrip").outerHTML = calStrip(d); return; }
    const parts = { live: livePart(d), events: eventsPart(d) };
    root.querySelector(".pt").outerHTML = greet(d);
    root.querySelector(".xp-o").innerHTML = order(d).map((k) => parts[k]).join("");
  }
  async function refresh(root) { try { const n = await data(); if (G.d) { for (const k of Object.keys(G.d)) delete G.d[k]; Object.assign(G.d, n); } else G.d = n; rerender(root); } catch { /* keep what is shown */ } } // same object as Explore's cached copy
  function bind(root) {
    if (!root || root.dataset.xpb) return; root.dataset.xpb = 1;
    const vis = () => !document.hidden && root.isConnected;
    // animations pause offscreen and in a hidden tab
    if ("IntersectionObserver" in window) { G.io?.disconnect(); G.io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("off", !e.isIntersecting)), { rootMargin: "60px 0px" }); G.io.observe(root); }
    on(document, "visibilitychange", () => root.classList.toggle("paused", !vis()));
    on(root, "click", async (ev) => {
      const t = ev.target;
      const c = t.closest(".lc"); if (c) { G.sel = +c.dataset.k; root.querySelectorAll(".lc").forEach((x) => { const s = x === c; x.classList.toggle("sel", s); x.setAttribute("aria-pressed", String(s)); }); const p = root.querySelector("#xp-peek"); p.outerHTML = peek(G.d.live[G.sel]); if (!RM()) root.querySelector("#xp-peek")?.animate?.([{ transform: "scale(.96)", opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 300, easing: "ease-out" }); return; }
      if (t.closest("#xp-dsg")) return tasteSheet(t.closest("#xp-dsg"), root);
      const m = t.closest("[data-m]"); if (m) { G.mode = m.dataset.m; root.querySelectorAll("[data-m]").forEach((x) => { x.classList.toggle("on", x === m); x.setAttribute("aria-checked", String(x === m)); }); rerender(root, "shelf"); return; }
      const cd = t.closest(".cd"); if (cd) { G.day = G.day === cd.dataset.d ? "" : cd.dataset.d; rerender(root, "shelf"); root.querySelector(`.cd[data-d="${G.day}"]`)?.focus(); return; }
      const w = t.closest(".whyc"); if (w) return whyPop(w, root);
      const mo = t.closest("[data-nudge]"); if (mo) return nudge(mo, root);
      const rs = t.closest("[data-rs]"); if (rs) return rsvp(rs.dataset.rs, rs, root);
      const rm = t.closest("[data-rm]"); if (rm) return remindToggle(rm.dataset.rm, rm, root);
    });
    on(root, "change", (ev) => { if (ev.target.id === "xp-city") { G.city = ev.target.value; rerender(root, "shelf"); } });
    on(root, "keydown", (ev) => { if (ev.key === "Escape") root.querySelector(".whypop")?.remove(); });
  }
  const findEv = (id) => G.d?.events.find((e) => e.id === id) || (G.ev && G.ev.id === id ? G.ev : null);
  function whyPop(w, root) {
    const card = w.closest(".tkt"), old = card.querySelector(".whypop"); root.querySelectorAll(".whypop").forEach((x) => x.remove()); root.querySelectorAll(".whyc").forEach((x) => x.setAttribute("aria-expanded", "false"));
    if (old) return w.focus();
    const e = findEv(card.dataset.id); if (!e) return;
    card.insertAdjacentHTML("beforeend", `<div class="whypop" role="group" aria-label="${h(T("ليش أشوف هذا؟", "Why am I seeing this?"))}"><b>${ic("why")}<span>${T("ليش أشوف هذا؟", "Why am I seeing this?")}</span></b><ul data-noi18n>${e.why.map((x) => `<li>${(WHY[x.c] || WHY.new)(x)}</li>`).join("")}</ul>
      <div class="ml2"><button type="button" class="mo" data-nudge="more" data-id="${h(e.id)}">${ic("up")}<span>${T("أكثر من هذا", "More like this")}</span></button><button type="button" class="le" data-nudge="less" data-id="${h(e.id)}">${ic("down")}<span>${T("أقل من هذا", "Less like this")}</span></button></div></div>`);
    w.setAttribute("aria-expanded", "true"); card.querySelector(".whypop .mo").focus();
  }
  async function nudge(b, root) {
    b.disabled = true;
    try { const r = await api("POST", "/api/explore/now/nudge", { kind: "event", id: b.dataset.id, dir: b.dataset.nudge }); const nm = loc(r.topicName, r.topicNameEn);
      root.querySelectorAll(".whypop").forEach((x) => x.remove()); ptoast(root, b.dataset.nudge === "more" ? T(`سنريك أكثر من «${h(nm)}»`, `We'll show you more “${h(nm)}”`) : T(`سنريك أقل من «${h(nm)}»`, `We'll show you less “${h(nm)}”`), b.dataset.nudge === "more" ? "up" : "down"); refresh(root);
    } catch (e) { b.disabled = false; ptoast(root, h(e.message), "why"); }
  }
  async function remindToggle(id, b, root, lead) {
    const e = findEv(id); if (!e) return; const next = lead !== undefined ? lead : e.mine.remind ? null : "hour"; b && (b.disabled = true);
    try { const r = await api("PUT", `/api/explore/now/event/${enc(id)}/remind`, { lead: next }); e.mine.remind = r.remind;
      document.querySelectorAll(`[data-rm="${CSS.escape(id)}"]`).forEach((x) => { x.classList.toggle("done", !!r.remind); x.setAttribute("aria-pressed", String(!!r.remind)); });
      if (lead === undefined) ptoast(root, r.remind ? T("نذكّرك قبل ساعة من البدء", "We'll remind you an hour before") : T("ألغينا التذكير", "Reminder removed"), "bellr");
      return r.remind;
    } catch (er) { ptoast(root, h(er.message), "why"); } finally { b && (b.disabled = false); }
  }
  async function rsvp(id, b, root) {
    const e = findEv(id); if (!e) return; b.disabled = true;
    try {
      const r = await api("POST", `/api/events/${enc(id)}/tickets`), st = r.event?.myTicket?.status;
      if (st === "waitlist") { e.mine.waitlist = true; ptoast(root, T("أُضفت لقائمة الانتظار، نخبرك أول ما يتوفّر مقعد", "You're on the waitlist; we'll tell you when a seat frees up"), "clock"); }
      else { e.mine.going = true; e.going += 1; if (!e.mine.remind) { e.mine.remind = await remindToggle(id, null, root, "hour"); } rsvpSheet(e, b); }
      document.querySelectorAll(`[data-rs="${CSS.escape(id)}"]`).forEach((x) => { x.outerHTML = rsBtn(e, x.className.replace(/\s*done/, "")); });
    } catch (er) { b.disabled = false; ptoast(root, h(er.message), "why"); }
  }

  /* ---------- sheets (dialog: focus trap, Esc, scrim) ---------- */
  function dialog(cls, inner, from, label) {
    document.querySelectorAll(".xp-sheet, .xp-scrim").forEach((x) => x.remove());
    const host = view.querySelector(".xb") || document.body;
    host.insertAdjacentHTML("beforeend", `<div class="xp-scrim" aria-hidden="true"></div><div class="xp-sheet ${cls}" role="dialog" aria-modal="true" aria-label="${h(label)}"><i class="grab" aria-hidden="true"></i>${inner}</div>`);
    const sh = host.querySelector(".xp-sheet"), scrim = host.querySelector(".xp-scrim");
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key === "Tab") { const fs = [...sh.querySelectorAll("a[href],button:not([disabled]),input,select")].filter((x) => x.offsetParent !== null); if (!fs.length) return; const a = fs[0], z = fs[fs.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    };
    const close = () => { document.removeEventListener("keydown", key, true); sh.classList.remove("open"); scrim.classList.remove("on"); const done = () => { sh.remove(); scrim.remove(); }; RM() ? done() : setTimeout(done, 420); from?.isConnected && from.focus?.(); };
    document.addEventListener("keydown", key, true); G.off.push(() => document.removeEventListener("keydown", key, true));
    scrim.addEventListener("click", close);
    requestAnimationFrame(() => { sh.classList.add("open"); scrim.classList.add("on"); });
    return { sh, close };
  }
  const LEADS = [["day", "قبل يوم", "A day before"], ["hour", "قبل ساعة", "An hour before"], ["start", "عند البدء", "When it starts"]];
  function rsvpSheet(e, from) {
    const s = new Date(e.startsAt), me = typeof S !== "undefined" && typeof DB !== "undefined" ? S.user(DB.me) : null;
    const others = e.faces.filter((u) => u.id !== (me && me.id)).slice(0, 3), more = Math.max(0, e.going - 1 - others.length);
    const { sh, close } = dialog("rsv", `<div class="stub"><i class="ok" aria-hidden="true">${ic("check")}</i><h2 class="h3">${T("أنت من الحضور!", "You're going!")}</h2><p data-noi18n>${h(e.title)}<br>${wd(s)} ${dayNum(s)} ${mon(s)} · ${hm(s)} ${T("بتوقيتك", "your time")}</p>
      <span class="faces" aria-hidden="true">${me ? face(me, "me") : ""}${others.map((u) => face(u)).join("")}${more > 0 ? `<b data-noi18n>+${n0(more)}</b>` : ""}</span>
      <p class="fl" data-noi18n>${e.going > 1 ? T(`أنت و${people(e.going - 1)} · تذكرتك في صفحة الفعالية`, `You and ${e.going - 1} more · your ticket is on the event page`) : T("أنت أول الحضور · تذكرتك في صفحة الفعالية", "You're the first · your ticket is on the event page")}</p></div>
      <p class="rsl" id="xp-rl">${ic("bellr")}<span>${T("ذكّرني", "Remind me")}</span></p><div class="rmc" role="radiogroup" aria-labelledby="xp-rl">${LEADS.map(([k, a, en]) => `<button type="button" role="radio" data-lead="${k}" aria-checked="${e.mine.remind === k}"${e.mine.remind === k ? ' class="on"' : ""}>${T(a, en)}</button>`).join("")}</div>
      <div class="rca"><a class="btn bbell" href="/e/${enc(e.id)}.ics" download>${ic("calplus")}<span>${T("أضف للتقويم", "Add to calendar")}</span></a><button type="button" class="btn bgo" id="xp-inv">${ic("share")}<span>${T("ادعُ صديقاً", "Invite a friend")}</span></button></div>
      <button type="button" class="xb-sr" id="xp-rclose">${T("إغلاق", "Close")}</button>`, from, T("أنت من الحضور", "You're going"));
    if (!RM()) confetti(sh.querySelector(".stub"));
    sh.querySelector(".rmc").addEventListener("click", async (ev) => { const b = ev.target.closest("[data-lead]"); if (!b) return; const r = await remindToggle(e.id, null, sh, b.dataset.lead); sh.querySelectorAll("[data-lead]").forEach((x) => { const s2 = x.dataset.lead === r; x.classList.toggle("on", s2); x.setAttribute("aria-checked", String(s2)); }); });
    sh.querySelector("#xp-inv").addEventListener("click", async () => { if (await share(e.title, `#/explore/event/${enc(e.id)}`)) ptoast(sh, T("نسخنا رابط الدعوة", "Invite link copied")); });
    sh.querySelector("#xp-rclose").addEventListener("click", close);
    sh.querySelector(".rmc [aria-checked=true], .rmc button")?.focus();
  }
  function confetti(host) {
    const c = document.createElement("div"); c.className = "conf"; c.setAttribute("aria-hidden", "true");
    for (let k = 0; k < 34; k++) { const i = document.createElement("i"); i.className = "k" + (k % 6); i.style.cssText = `left:${(k * 11.7) % 100}%;--x:${((k * 37) % 120) - 60}px;--r:${(k * 83) % 720}deg;animation-delay:${(k % 7) * 40}ms`; c.appendChild(i); }
    host.appendChild(c); setTimeout(() => c.remove(), 2200);
  }

  /* ---------- «صمّم استكشافك» ---------- */
  const SHORT = { ai: "ذكاء اصطناعي", dev: "البرمجة", startups: "قصص نجاح", pi: "تطبيقات الباي", invest: "الاستثمار", design: "تصميم", games: "ألعاب", learn: "التعلّم" };
  const TYPES = [["rooms", "mic", "غرف صوتية وبث مباشر", "Voice rooms and live streams", "k1"], ["meet", "pin", "لقاءات حضورية قريبة", "Meetups near you", "k2"], ["online", "globe", "ورش وجلسات أونلاين", "Online workshops and sessions", "k3"], ["success", "success", "قصص النجاح", "Success stories", "k4"]];
  async function tasteSheet(from, root) {
    const t0 = G.d?.taste || { levels: {}, foryou: true, picks: [] }, st = { levels: { ...t0.levels }, foryou: t0.foryou, picks: [...t0.picks] };
    const { sh, close } = dialog("psh", `<div class="psc"><div class="phd"><div><h2>${ic("sliders")}<span>${T("صمّم استكشافك", "Design your Explore")}</span></h2><p>${T("اختر ما يهمّك، ونرتّب لك استكشف على ذوقك", "Pick what matters to you and we'll order Explore your way")}</p></div><button type="button" class="xbtn" id="xp-pclose" aria-label="${h(T("إغلاق", "Close"))}">${ic("close")}</button></div>
      <p class="pl" id="xp-pl1">${ic("sparkle")}<span>${T("اهتماماتك", "Your interests")}</span><small>${T("اختر ٣ إلى ٨", "Pick 3 to 8")}</small></p><div class="tbg" role="group" aria-labelledby="xp-pl1" aria-busy="true"><span class="tbsk"></span></div>
      <p class="pl" id="xp-pl2">${ic("live")}<span>${T("نوع المحتوى", "Content type")}</span></p><ul class="mlr">${TYPES.map(([k, i, a, e, c]) => `<li class="${c}"><i class="ki" aria-hidden="true">${ic(i)}</i><b id="xp-ml-${k}">${T(a, e)}</b><span class="lmh" role="radiogroup" aria-labelledby="xp-ml-${k}">${[[-1, "l", "أقل", "Less", "minus"], [0, "n", "عادي", "Normal", ""], [1, "m", "أكثر", "More", "plus"]].map(([v, cl, la, le, ii]) => `<button type="button" role="radio" class="${cl}${(st.levels[k] || 0) === v ? " on" : ""}" data-lv="${k}" data-v="${v}" aria-checked="${(st.levels[k] || 0) === v}">${ii ? ic(ii) : ""}${T(la, le)}</button>`).join("")}</span></li>`).join("")}</ul>
      <p class="pl">${ic("sun")}<span>${T("مزيجك اليومي", "Your daily mix")}</span></p><div class="mixc"><i class="mi" aria-hidden="true">${ic("sparkle")}</i><span><b id="xp-fy">${T("«لك اليوم»", "“For you today”")}</b><small>${T("نرتّب الفعاليات على اهتماماتك ومتابعاتك وحضورك، وبدونه تظهر بالتاريخ", "Events ordered by your interests, follows and past events; off = by date")}</small></span><button type="button" class="tgl${st.foryou ? " on" : ""}" role="switch" aria-checked="${st.foryou}" aria-labelledby="xp-fy"></button></div>
      <p class="pnote">${ic("ext")}<span>${T("هذا يرتّب «استكشف» فقط. كل اهتماماتك في", "This orders Explore only. All your interests are in")} <a href="#/interests">${T("«مركز الاهتمامات»", "the Interests center")}</a></span></p><p class="perr" role="alert"></p></div>
      <div class="pfoot"><button type="button" class="btn rst" id="xp-reset">${ic("reset")}<span>${T("ابدأ من جديد", "Start over")}</span></button><button type="button" class="btn bgo" id="xp-save">${ic("check")}<span>${T("احفظ ذوقي", "Save my taste")}</span></button></div>`, from, T("صمّم استكشافك", "Design your Explore"));
    const err = sh.querySelector(".perr"), box = sh.querySelector(".tbg");
    try {
      const g = await api("GET", "/api/explore/galaxy"); const list = (g.topics || []).filter((x) => !x.hidden).slice(0, 12);
      for (const p of st.picks) if (!list.some((x) => x.slug === p)) { const x = (g.topics || []).find((y) => y.slug === p); if (x) list.push(x); }
      box.innerHTML = list.map((x) => `<button type="button" class="tb ${tc(x.slug.startsWith("tag:") ? (x.slug.includes("فعاليات") ? "events" : x.slug.includes("مدن") ? "cities" : "startups") : x.slug)}${st.picks.includes(x.slug) ? " on" : ""}" data-slug="${h(x.slug)}" aria-pressed="${st.picks.includes(x.slug)}"><span class="o">${pic(x.img, "s")}</span><i class="tk" aria-hidden="true">${ic("check")}</i><b data-noi18n>${h(EN() ? x.nameEn || x.name : SHORT[x.slug] || x.name)}</b></button>`).join("");
    } catch (e) { box.innerHTML = `<p class="perr">${h(e.message)}</p>`; } finally { box.removeAttribute("aria-busy"); }
    sh.addEventListener("click", async (ev) => {
      const t = ev.target;
      const b = t.closest(".tb"); if (b) { const s = b.dataset.slug, i = st.picks.indexOf(s); if (i >= 0) st.picks.splice(i, 1); else if (st.picks.length >= 8) { err.textContent = T("ثمانية اهتمامات على الأكثر", "Eight interests at most"); return; } else st.picks.push(s); err.textContent = ""; b.classList.toggle("on", i < 0); b.setAttribute("aria-pressed", String(i < 0)); return; }
      const l = t.closest("[data-lv]"); if (l) { st.levels[l.dataset.lv] = +l.dataset.v; l.parentElement.querySelectorAll("button").forEach((x) => { const s = x === l; x.classList.toggle("on", s); x.setAttribute("aria-checked", String(s)); }); return; }
      const g = t.closest(".tgl"); if (g) { st.foryou = !st.foryou; g.classList.toggle("on", st.foryou); g.setAttribute("aria-checked", String(st.foryou)); return; }
      if (t.closest("#xp-pclose")) return close();
      if (t.closest("#xp-reset")) {
        st.picks = []; st.foryou = true; for (const [k] of TYPES) st.levels[k] = 0;
        sh.querySelectorAll(".tb").forEach((x) => { x.classList.remove("on"); x.setAttribute("aria-pressed", "false"); });
        sh.querySelectorAll("[data-lv]").forEach((x) => { const s = x.dataset.v === "0"; x.classList.toggle("on", s); x.setAttribute("aria-checked", String(s)); });
        const tg = sh.querySelector(".tgl"); tg.classList.add("on"); tg.setAttribute("aria-checked", "true");
        try { await api("DELETE", "/api/explore/taste"); } catch { /* the save below sends everything again */ }
        err.textContent = ""; ptoast(sh, T("رجعنا للإعدادات الأصلية · اختر اهتماماتك من جديد", "Back to the defaults · pick your interests again"), "reset"); return;
      }
      if (t.closest("#xp-save")) {
        if (st.picks.length < 3) { err.textContent = T("اختر ثلاثة اهتمامات على الأقل", "Pick at least three interests"); sh.querySelector(".tb")?.focus(); return; }
        const sv2 = t.closest("#xp-save"); sv2.disabled = true;
        try { await api("PUT", "/api/explore/taste", { levels: st.levels, foryou: st.foryou, picks: st.picks }); close(); await refresh(root); ptoast(root, T("رتّبنا استكشف على ذوقك", "Explore is now in your order")); }
        catch (e) { sv2.disabled = false; err.textContent = e.message; }
      }
    });
  }

  /* =================== #/explore/event/<id> =================== */
  function teardown() { G.off.splice(0).forEach((f) => f()); document.documentElement.classList.remove("xe-on"); }
  addEventListener("hashchange", (e) => { G.prev = (e.oldURL || "").replace(/^[^#]*/, ""); if (!here()) { if (document.documentElement.classList.contains("xe-on")) teardown(); G.key = null; } });
  const frame = (html) => { teardown(); view.innerHTML = `<div class="xb xv xe${RM() ? " still" : ""}">${html}</div>`; document.documentElement.classList.add("xb-on", "xv-on", "xe-on"); scrollTo(0, 0); return view.firstElementChild; };
  const back = () => { if (G.prev && G.prev !== location.hash) history.back(); else location.hash = "#/explore"; };
  function mapBox(e) {
    const dir = e.lat != null ? `https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=17/${e.lat}/${e.lng}` : null;
    return `<div class="mapc"><svg class="mapsvg" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="m0" width="360" height="150"/><path class="m1" d="M0 118 C70 108 120 132 190 120 S300 96 360 110 V150 H0z"/><g class="m2"><path d="M-10 40 L380 62"/><path d="M120 -10 L150 160"/><path d="M250 -10 L228 120"/><path d="M-10 92 L380 84"/></g><g class="m3"><path d="M40 0 L60 110"/><path d="M300 0 L330 90"/><path d="M180 10 L200 100"/><path d="M0 18 L360 30"/></g><rect class="m4" x="160" y="70" width="46" height="26" rx="6"/><rect class="m4" x="60" y="56" width="40" height="22" rx="6"/></svg>
      <span class="mpin" aria-hidden="true">${pic(e.cover, "s")}</span><span class="mlab" data-noi18n><b>${h(e.address || e.city || "")}</b>${h(e.city || "")}</span>${dir ? `<a class="btn bgo mgo" href="${h(dir)}" target="_blank" rel="noopener noreferrer">${ic("pin")}<span>${T("الاتجاهات", "Directions")}</span></a>` : ""}</div>`;
  }
  async function detail(id) {
    const root = frame(`<div class="dskel"><div class="skel"></div></div>`);
    let r; try { r = await api("GET", `/api/explore/now/event/${enc(id)}`); } catch (er) { if (!root.isConnected) return; root.querySelector(".dskel").innerHTML = `<div class="dtop2"><button type="button" class="xbtn bk" id="xe-back" aria-label="${h(T("رجوع", "Back"))}">${ic("arrow")}</button></div>` + DK().errBox(er.message, true); root.querySelector("#xe-back").onclick = back; return DK().bindRetry(() => detail(id)); }
    if (!root.isConnected) return;
    const e = r.event; G.ev = e; const s = new Date(e.startsAt), en = e.endsAt ? new Date(e.endsAt) : null, online = e.kind === "online", z = tz();
    const ongoing = Date.parse(e.startsAt) <= Date.now() && (en ? en.getTime() : s.getTime() + 7200e3) > Date.now();
    const more = Math.max(0, e.going - e.faces.length);
    root.innerHTML = `<div class="dcov">${pic(e.cover, "l", true)}<div class="dtop"><button type="button" class="xbtn bk" id="xe-back" aria-label="${h(T("رجوع", "Back"))}">${ic("arrow")}</button><button type="button" class="xbtn" id="xe-share" aria-label="${h(T("مشاركة", "Share"))}">${ic("share")}</button></div></div>
      <div class="dhd ${tc(e.topic)}"><div class="sts" data-noi18n><span class="s1">${online ? `${ic("globe")}${T("أونلاين", "Online")}` : `${ic("pin")}${T("حضوري", "In person")}${e.city ? ` · ${h(e.city)}` : ""}`}</span><span class="s2">${ongoing ? `${ic("live")}${T("جارية الآن", "Happening now")}` : `${ic("users")}${T("مفتوحة للرواد", "Open to pioneers")}`}</span></div>
        <h1 data-noi18n>${h(e.title)}</h1>
        ${e.organizer ? `<div class="host">${face(e.organizer)}<span data-noi18n><b><a href="#/u/${enc(e.organizer.handle)}">${h(e.organizer.name)}</a></b><small>${T("المنظِّم", "Organizer")}${e.community ? ` · ${h(e.community.name)}` : ""}</small></span>${e.mine.organizer ? "" : `<button type="button" class="fol" id="xe-fol" aria-pressed="${e.following}">${e.following ? T("تتابعه", "Following") : T("تابِع", "Follow")}</button>`}</div>` : ""}
        <div class="irow" data-noi18n><span class="ib">${ic("cal")}<span><b>${wd(s)} ${dayNum(s)} ${mon(s)}</b><small>${whenWord(e.startsAt, e.endsAt)}</small></span></span><span class="ib">${ic("clock")}<span><b>${hm(s)}${en ? ` – ${hm(en)}` : ""}</b><small>${T("بتوقيتك", "Your time")} · ${h(z.short)}</small></span></span></div>
        <div class="acts"><a href="${h(e.ics)}" download>${ic("calplus")}<span>${T("أضف للتقويم", "Add to calendar")}</span></a><button type="button" id="xe-sh2">${ic("share")}<span>${T("مشاركة", "Share")}</span></button><a href="#/event/${enc(e.id)}">${ic("ext")}<span>${T("صفحة الفعالية", "Event page")}</span></a></div></div>
      ${online ? `<div class="dsec"><h2>${ic("globe")}<span>${T("أونلاين", "Online")}</span></h2><small>${T("رابط الجلسة في صفحة الفعالية", "The session link is on the event page")}</small></div>${e.onlineUrl ? `<p class="xe-on"><a class="btn bbell" href="${h(e.onlineUrl)}" target="_blank" rel="noopener noreferrer">${ic("video")}<span>${T("افتح رابط الجلسة", "Open the session link")}</span>${ic("ext")}</a></p>` : ""}`
        : `<div class="dsec"><h2>${ic("map")}<span>${T("المكان", "Place")}</span></h2><small data-noi18n>${h(e.address || e.city || "")}${e.address && e.city ? `، ${h(e.city)}` : ""}</small></div><div class="mapw">${mapBox(e)}</div>`}
      ${e.agenda && e.agenda.length ? `<div class="dsec"><h2>${ic("agenda")}<span>${T("البرنامج", "Programme")}</span></h2><small data-noi18n>${T(e.agenda.length === 1 ? "فقرة واحدة" : e.agenda.length === 2 ? "فقرتان" : `${n0(e.agenda.length)} فقرات`, `${e.agenda.length} parts`)}</small></div>
        <ol class="agd" data-noi18n>${e.agenda.map((a) => `<li><time>${hm(new Date(s.getTime() + (+a.m || 0) * 60e3))}</time><span><b>${h(loc(a.title, a.titleEn))}</b>${loc(a.sub, a.subEn) ? `<small>${h(loc(a.sub, a.subEn))}</small>` : ""}</span></li>`).join("")}</ol>` : ""}
      ${e.desc ? `<div class="dsec"><h2>${ic("sparkle")}<span>${T("عن الفعالية", "About")}</span></h2></div><p class="xe-desc" dir="auto" data-noi18n>${h(e.desc)}</p>` : ""}
      <div class="dsec"><h2>${ic("users")}<span>${T("من سيحضر", "Who's going")}</span></h2><small data-noi18n>${people(e.going)}</small></div>
      <div class="attc" data-noi18n>${faces(e.faces, more)}<span><b>${e.friends ? T(e.friends === 1 ? "واحد ممن تتابعهم" : `${n0(e.friends)} ممن تتابعهم`, `${e.friends} you follow`) : e.going ? T(`${people(e.going)} سيحضرون`, `${e.going} going`) : T("كن أول الحضور", "Be the first to go")}</b>${e.friendNames.length ? h(e.friendNames.join(T("، ", ", "))) : T("المقاعد للرواد", "Seats for pioneers")}</span></div>
      <div class="dbar">${rmBtn(e, "btn bbell")}${ongoing && online && e.onlineUrl ? `<a class="btn bgo" href="${h(e.onlineUrl)}" target="_blank" rel="noopener noreferrer">${ic("video")}<span>${T("انضم الآن", "Join now")}</span></a>` : rsBtn(e, "btn bgo")}</div>`;
    root.querySelector("#xe-back").onclick = back;
    const sh = async () => { if (await share(e.title, `#/explore/event/${enc(e.id)}`)) ptoast(root, T("نسخنا الرابط", "Link copied")); };
    root.querySelector("#xe-share").onclick = sh; root.querySelector("#xe-sh2").onclick = sh;
    root.querySelector("#xe-fol")?.addEventListener("click", async (ev) => { const b = ev.currentTarget; b.disabled = true; try { await api(e.following ? "DELETE" : "PUT", `/api/follows/${enc(e.organizer.id)}`); e.following = !e.following; b.textContent = e.following ? T("تتابعه", "Following") : T("تابِع", "Follow"); b.setAttribute("aria-pressed", String(e.following)); } catch (er) { ptoast(root, h(er.message), "why"); } finally { b.disabled = false; } });
    root.addEventListener("click", (ev) => { const rs = ev.target.closest("[data-rs]"); if (rs) return rsvp(rs.dataset.rs, rs, root); const rm = ev.target.closest("[data-rm]"); if (rm) return remindToggle(rm.dataset.rm, rm, root); });
  }
  function show(a, b) {
    if (!XK() || !DK()) return;
    if (!DK().online() || (typeof DB !== "undefined" && (!DB.me || DB.me === "u0"))) { location.hash = "#/explore"; return; }
    const key = location.hash;
    if (G.key === key && view.querySelector(":scope > .xe")) return; // a store refresh re-routed the same page: keep it
    G.key = key; if (a === "event" && b) return detail(b);
    location.hash = "#/explore";
  }
  window.MPPulse = { data, html, bind, show, stop: () => { G.io?.disconnect(); }, state: () => ({ d: G.d, sel: G.sel, mode: G.mode, city: G.city, day: G.day, ev: G.ev }), tz };
  if (here() && typeof route === "function") route(); // development: every script is on the page, the route may already be waiting
})();
