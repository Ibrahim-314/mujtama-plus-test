/* =====================================================================
 * مجتمع بلس — v2.200 «السوق v4» (lazy "market" chunk, after market-sell-ui.js). Polish + the pieces world-class marketplaces have:
 * • «شاهدتها مؤخراً»: the last 20 product ids viewed, kept on this device (localStorage mp.mk.rv); the rail asks
 *   GET /api/market/plus/recent?ids= for fresh prices/status (removed or paused listings drop out). Clear button.
 * • search suggestions + recent searches under the market search box (GET /api/market/plus/suggest?q=, listbox with arrow keys).
 * • share a product (Web Share when the device has it, else a sheet: copy link · WhatsApp · Telegram · X).
 * • product page extras: rating breakdown 5→1 (from the extras' reviews.distribution), seller badges (replies within / ships within /
 *   member since, from extras.sellerStats), «قد يعجبك أيضاً» + «من نفس المتجر» rails, recently viewed rail.
 * • seller dashboard: quick actions, all alerts (orders to ship, low stock, pending offers), bulk pause / activate in «منتجاتي».
 * Arabic-only like the other market modules. Money paths are untouched (no order, payment or escrow call here).
 * ===================================================================== */
(function MarketV4UI() {
  if (window.MPMarketV4 || !window.MPMarket?._u) return;
  const U = window.MPMarket._u;
  const { h, enc, api, cnt, icon, card, list, errText } = U;
  const RV = "mp.mk.rv", RS = "mp.mk.rs";
  const ls = { get: (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  /* ---------- recently viewed ---------- */
  function track(L) { if (!L?.id || L.status === "removed") return; ls.set(RV, [L.id, ...ls.get(RV).filter((x) => x !== L.id && typeof x === "string")].slice(0, 20)); }
  async function recentRail(box, alive, opts = {}) {
    if (!box) return;
    const ids = ls.get(RV).filter((x) => typeof x === "string" && x !== opts.skip).slice(0, 12);
    if (!ids.length) { box.innerHTML = ""; return; }
    let r; try { r = await api("GET", "/api/market/plus/recent?ids=" + enc(ids.join(","))); } catch { return; }
    if (!alive() || !box.isConnected) return;
    const items = list(r, "items").filter((c) => c.status !== "removed");
    if (!items.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<section class="mk3-sec mk4-rv" aria-labelledby="mk-rvh"><div class="mk3-sh"><h3 id="mk-rvh">${icon("hist")}شاهدتها مؤخراً</h3><button type="button" class="btn ghost sm" id="mk-rvx">مسح</button></div><ul class="mk3-rail">${items.map(card).join("")}</ul></section>`;
    box.querySelector("#mk-rvx").addEventListener("click", () => { ls.set(RV, []); box.innerHTML = ""; toast("مسحنا سجل المشاهدة من هذا الجهاز"); });
  }

  /* ---------- search: recent searches + suggestions ---------- */
  function remember(q) { q = String(q || "").trim().slice(0, 60); if ([...q].length < 2) return; ls.set(RS, [q, ...ls.get(RS).filter((x) => x !== q)].slice(0, 6)); }
  function suggest(form, input, pick) {
    if (!form || !input) return;
    const box = document.createElement("div"); box.className = "mk4-sug"; box.id = "mk-sug"; box.hidden = true; box.setAttribute("role", "listbox"); box.setAttribute("aria-label", "اقتراحات البحث");
    form.style.position = "relative"; form.append(box);
    let seq = 0, t = 0, items = [], act = -1;
    const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); act = -1; };
    const paint = (rec, titles, sellers) => {
      items = [...rec.map((q) => ({ q, kind: "rec" })), ...titles.map((q) => ({ q, kind: "t" })), ...sellers.map((s) => ({ q: s.name || s.handle, store: s.handle, kind: "s" }))];
      if (!items.length) return close();
      const row = (x, i) => `<li role="option" id="mk-sg-${i}" aria-selected="false" data-i="${i}">${icon(x.kind === "rec" ? "hist" : x.kind === "s" ? "store" : "search")}<span>${h(x.q)}</span>${x.kind === "s" ? `<small>متجر</small>` : ""}</li>`;
      box.innerHTML = `${rec.length ? `<div class="hd"><b>عمليات بحث سابقة</b><button type="button" class="lnk" data-sg-clr>مسح</button></div>` : ""}<ul>${items.map(row).join("")}</ul>`;
      box.hidden = false; input.setAttribute("aria-expanded", "true");
    };
    const fill = async () => {
      const q = input.value.trim(), my = ++seq;
      if ([...q].length < 2) { const rec = ls.get(RS).slice(0, 6); return document.activeElement === input ? paint(rec, [], []) : close(); }
      let r; try { r = await api("GET", "/api/market/plus/suggest?q=" + enc(q)); } catch { return; }
      if (my !== seq || document.activeElement !== input) return;
      paint([], (r.titles || []).filter((x) => x !== q).slice(0, 6), r.sellers || []);
    };
    const choose = (i) => { const x = items[i]; if (!x) return; close(); pick(x.store ? { store: x.store } : { q: x.q }); };
    input.addEventListener("focus", fill);
    input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(fill, 180); });
    input.addEventListener("keydown", (e) => {
      if (box.hidden) return;
      if (e.key === "Escape") { close(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      if (e.key === "Enter") { if (act >= 0) { e.preventDefault(); choose(act); } else close(); return; }
      e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      box.querySelectorAll("[role=option]").forEach((o, i) => o.setAttribute("aria-selected", String(i === act)));
      input.setAttribute("aria-activedescendant", "mk-sg-" + act);
    });
    box.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the input while picking
    box.addEventListener("click", (e) => {
      if (e.target.closest("[data-sg-clr]")) { ls.set(RS, []); close(); return; }
      const li = e.target.closest("[data-i]"); if (li) choose(Number(li.dataset.i));
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
  }

  /* ---------- share a product ---------- */
  async function share(L) {
    const url = location.origin + location.pathname + "#/market/item/" + enc(L.id), text = `${L.title} · السوق في مجتمع بلس`;
    if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ title: L.title, text, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    if (typeof sheet !== "function") return;
    const u = enc(url), tx = enc(text);
    const s = sheet(`<div class="mk-sheet mk4-shr" role="dialog" aria-modal="true" aria-labelledby="mk4-sht"><h3 id="mk4-sht" tabindex="-1" class="u-m0 u-mb8">${icon("share")} شارك المنتج</h3>
      <div class="mk4-shl"><input id="mk4-shu" dir="ltr" readonly value="${h(url)}" aria-label="رابط المنتج"><button type="button" class="btn sm" id="mk4-shc">${icon("copy")}انسخ</button></div>
      <ul class="mk4-sha"><li><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${tx}%20${u}">واتساب</a></li><li><a class="btn ghost" target="_blank" rel="noopener" href="https://t.me/share/url?url=${u}&amp;text=${tx}">تيليجرام</a></li><li><a class="btn ghost" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${tx}&amp;url=${u}">X</a></li></ul></div>`);
    s?.querySelector?.("#mk4-sht")?.focus();
    s?.querySelector?.("#mk4-shc")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(url); toast("نُسخ الرابط"); } catch { const i = s.querySelector("#mk4-shu"); i.select(); toast("حدّد الرابط وانسخه"); } });
  }

  /* ---------- product page extras (called by market-plus-ui after its own sections) ---------- */
  const dur = (hr) => (hr <= 1 ? "ساعة" : hr < 24 ? `${cnt(hr)} ساعات` : hr < 48 ? "يوم" : `${cnt(Math.ceil(hr / 24))} أيام`);
  function itemExtras(v, L, x, o) {
    const rv = x.reviews || {}, d = rv.distribution, box = v.querySelector(".mk-rvs .mk-sum");
    if (box && d && rv.count) box.insertAdjacentHTML("afterend", `<ul class="mk4-dist" aria-label="توزيع التقييمات">${[5, 4, 3, 2, 1].map((n) => { const c = Number(d[n] || 0), w = Math.round((c / rv.count) * 100); return `<li><span>${cnt(n)}★</span><span class="bar" aria-hidden="true"><i style="width:${w}%"></i></span><span class="mk-sr">${cnt(n)} نجوم:</span><span class="n">${cnt(c)}</span></li>`; }).join("")}</ul>`);
    const st = x.sellerStats, sc = v.querySelector(".mk-seller .grow");
    if (st && sc) {
      const b = [st.replyHours ? `<li>${icon("comment")}يرد خلال ${dur(st.replyHours)}</li>` : "", st.shipHours && L.kind !== "digital" ? `<li>${icon("truck")}يشحن خلال ${dur(st.shipHours)}</li>` : "", st.since ? `<li>${icon("clock")}في السوق منذ ${h(new Intl.DateTimeFormat("ar", { month: "long", year: "numeric" }).format(new Date(st.since)))}</li>` : ""].filter(Boolean);
      if (b.length) sc.insertAdjacentHTML("beforeend", `<ul class="mk4-sbadges">${b.join("")}</ul>`);
    }
    const sim = v.querySelector("#mp-simh"); if (sim) sim.textContent = "قد يعجبك أيضاً";
    // same store rail + recently viewed (skip this product)
    const end = v.querySelector(".mk3-when");
    if (end && !v.querySelector("#mk4-more")) {
      end.insertAdjacentHTML("beforebegin", `<div id="mk4-more"></div><div id="mk4-rv"></div>`);
      if (L.seller?.handle) api("GET", `/api/market/sellers/${enc(L.seller.handle)}`).then((r) => {
        const xs = list(r.listings || r.items).filter((c) => c.id !== L.id).slice(0, 10), m = v.querySelector("#mk4-more");
        if (!o.live() || !m || !xs.length) return;
        m.innerHTML = `<section class="mk3-sec" aria-labelledby="mk4-sth"><div class="mk3-sh"><h3 id="mk4-sth">من نفس المتجر</h3><a class="btn ghost sm" href="#/market/seller/${enc(L.seller.handle)}">زر المتجر</a></div><ul class="mk3-rail">${xs.map(card).join("")}</ul></section>`;
      }).catch(() => { });
      recentRail(v.querySelector("#mk4-rv"), o.live, { skip: L.id });
    }
  }

  /* ---------- seller dashboard: quick actions + every alert ---------- */
  async function sellerTop(v, o) {
    const qa = v.querySelector("#sd-alert"); if (!qa) return;
    qa.insertAdjacentHTML("beforebegin", `<nav class="mk4-qa" aria-label="إجراءات سريعة"><a href="#/market/new?kind=physical">${icon("box")}<span>منتج ملموس</span></a><a href="#/market/new?kind=digital">${icon("bolt")}<span>منتج رقمي</span></a><a href="#/market/sell?tab=store" data-sd-jump="store">${icon("ticket")}<span>كوبون</span></a><button type="button" data-sd-qa="share">${icon("share")}<span>شارك متجري</span></button><a href="#/market/sell?tab=growth" data-sd-jump="growth">${icon("sparkle")}<span>المستشار</span></a></nav>`);
    v.querySelector("[data-sd-qa=share]")?.addEventListener("click", async () => { const d = await api("GET", "/api/market/store/design").catch(() => null); if (d?.store) window.MPStore?.shareSheet?.({ seller: { handle: d.store.handle, name: d.store.name }, accent: d.store.accent, theme: d.design?.theme, tagline: d.store.tagline }); else toast("جهّز متجرك أولاً من «متجري»"); });
    v.querySelectorAll("[data-sd-jump]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); v.querySelector(`#sd-t-${a.dataset.sdJump}`)?.click(); v.querySelector(".sd-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }); }));
    const [mine, offers] = await Promise.all([api("GET", "/api/me/market/listings").catch(() => null), api("GET", "/api/market/plus/offers?role=seller").catch(() => null)]);
    if (!o.live()) return;
    const low = list(mine, "items", "listings").filter((L) => L.status === "active" && L.kind === "product" && L.quantity != null && Number(L.quantity) <= 2);
    const pend = list(offers, "items", "offers").filter((x) => x.status === "pending");
    const rows = [];
    if (o.wait > 1) rows.push(["box", `${cnt(o.wait)} طلبات بانتظار الشحن`, "اشحنها اليوم عشان تحافظ على ثقة متجرك", "#/market/sell?tab=orders", "الطلبات"]);
    if (pend.length) rows.push(["tag", `${cnt(pend.length)} ${pend.length === 1 ? "عرض سعر ينتظر ردك" : "عروض أسعار تنتظر ردك"}`, "ردّ خلال ٤٨ ساعة قبل ما تنتهي", "#/market/sell?tab=orders&sub=offers", "ردّ"]);
    if (low.length) rows.push(["alert", `${cnt(low.length)} ${low.length === 1 ? "منتج قارب ينفد" : "منتجات قاربت تنفد"}`, low.slice(0, 2).map((L) => `${L.title} (${cnt(L.quantity)})`).join("، "), `#/market/edit/${enc(low[0].id)}`, "زوّد الكمية"]);
    if (rows.length) qa.insertAdjacentHTML("beforeend", `<ul class="mk4-alerts">${rows.map(([ic, t, d, href, cta]) => `<li class="sd-alert"><span class="ib" aria-hidden="true">${icon(ic)}</span><div class="grow"><b>${h(t)}</b><small>${h(d)}</small></div><a class="btn sm ghost" href="${href}">${cta}</a></li>`).join("")}</ul>`);
  }

  /* ---------- «منتجاتي»: bulk pause / activate ---------- */
  function bulk(p, rows, redraw) {
    const tools = p.querySelector(".sd-chips"); if (!tools || p.querySelector("#mk4-bk")) return;
    tools.insertAdjacentHTML("afterend", `<div class="mk4-bk" id="mk4-bk"><button type="button" class="btn ghost sm" id="mk4-bks" aria-pressed="false">${icon("check")}تحديد</button><div class="mk4-bkb" id="mk4-bkb" hidden role="toolbar" aria-label="إجراءات على المحدد"><span id="mk4-bkn" role="status">لم تحدد شيئاً</span><button type="button" class="btn ghost sm" id="mk4-all">الكل</button><button type="button" class="btn sm" data-bk="active">تفعيل</button><button type="button" class="btn ghost sm" data-bk="paused">إيقاف</button></div></div>`);
    const sel = new Set(), list0 = p.querySelector("#sd-rows"), btn = p.querySelector("#mk4-bks"), bar = p.querySelector("#mk4-bkb");
    let on = false;
    const mark = () => { list0.querySelectorAll(".sd-row").forEach((r) => { const id = r.dataset.sdL, L = rows.find((x) => x.id === id), ok = L && ["active", "paused"].includes(L.status); let c = r.querySelector(".mk4-ck"); if (on && ok && !c) { r.insertAdjacentHTML("afterbegin", `<label class="mk4-ck"><input type="checkbox" data-bkid="${h(id)}" aria-label="حدّد ${h(L.title)}"></label>`); c = r.querySelector(".mk4-ck"); } if (!on && c) c.remove(); if (c) c.querySelector("input").checked = sel.has(id); r.classList.toggle("is-sel", on && sel.has(id)); }); p.querySelector("#mk4-bkn").textContent = sel.size ? `حدّدت ${cnt(sel.size)}` : "لم تحدد شيئاً"; bar.querySelectorAll("[data-bk]").forEach((b) => { b.disabled = !sel.size; }); };
    new MutationObserver(() => { if (on) mark(); }).observe(list0, { childList: true });
    btn.addEventListener("click", () => { on = !on; sel.clear(); btn.setAttribute("aria-pressed", String(on)); btn.innerHTML = on ? `${icon("x")}إلغاء التحديد` : `${icon("check")}تحديد`; bar.hidden = !on; list0.classList.toggle("is-bulk", on); mark(); });
    list0.addEventListener("change", (e) => { const c = e.target.closest("[data-bkid]"); if (!c) return; sel[c.checked ? "add" : "delete"](c.dataset.bkid); mark(); });
    p.querySelector("#mk4-all").addEventListener("click", () => { const vis = [...list0.querySelectorAll("[data-bkid]")].map((x) => x.dataset.bkid); const all = vis.every((id) => sel.has(id)); vis.forEach((id) => sel[all ? "delete" : "add"](id)); mark(); });
    bar.querySelectorAll("[data-bk]").forEach((b) => b.addEventListener("click", async () => {
      const to = b.dataset.bk, ids = [...sel].filter((id) => rows.find((x) => x.id === id)?.status !== to); if (!ids.length) { toast(to === "active" ? "المحدد نشط أصلاً" : "المحدد موقوف أصلاً"); return; }
      bar.querySelectorAll("button").forEach((x) => { x.disabled = true; });
      let ok = 0, fail = null;
      for (const id of ids) { try { const r = await api("PATCH", `/api/market/listings/${enc(id)}`, { status: to }); const L = rows.find((x) => x.id === id); if (L) L.status = (r?.listing || r)?.status || to; ok++; } catch (er) { fail = errText(er); } }
      toast(fail ? `تم ${cnt(ok)} من ${cnt(ids.length)} · ${fail}` : `${to === "active" ? "فعّلت" : "أوقفت مؤقتاً"} ${cnt(ok)} ${ok === 1 ? "منتج" : ok === 2 ? "منتجين" : "منتجات"}`);
      sel.clear(); bar.querySelectorAll("button").forEach((x) => { x.disabled = false; }); redraw(); mark();
    }));
  }

  window.MPMarketV4 = { track, recentRail, remember, suggest, share, itemExtras, sellerTop, bulk, version: "2.200.0" };
})();
