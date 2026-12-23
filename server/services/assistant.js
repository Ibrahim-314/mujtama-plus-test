const { failClosed } = require("../lib/fail-closed");
/* AI assistant «المساعد الذكي» + «مساعد بلس» (phase 42 → v2.187 → v2.188).
 * v2.188 «Mujtama+ AI Core»: every model call goes through ctx.aiCore.router on the MEMBER's OWN provider connection (BYOK).
 * Removed: the app-key provider (ASSISTANT_* / OPENAI_* / OPENROUTER_API_KEY), the app's free daily allowance, the Plus plan seed of
 * the `assistant` feature, app-paid caps / metering / provider budget, embeddings + the vector index job (assistant_vectors is kept
 * untouched as an archive; nothing writes to it any more).
 * Gate (AI Core permissions): signed in → active Plus (402 plus_required) → vault configured (503 vault_not_configured) → a
 * connection of the member (409 no_connection). Usage is recorded by the AI Core (ai_usage_records), never message text.
 * • Writing tools (rephrase / improve / shorter / polite), polite reply suggestions, cited Q&A from PUBLIC content (lib/llm.verify,
 *   extractive fallback), keyword search over public content (no AI call), and «مساعد بلس» chat + ✨ page tools (v2.187).
 * • Privacy: only the member's own draft, public posts/comments (not paid, not in private communities) and the question ever reach
 *   the member's provider. Messages / E2EE are never read. Inputs and outputs are not stored or logged. */
const { E, HttpError, str } = require("../lib/core");
const L = require("../lib/assistant-lib");
const { verify, extractive } = require("../lib/llm");
const AR = require("../lib/arabic");
const PA = require("../lib/plus-assistant"); // v2.187 «مساعد بلس»

/** @param {any} ctx @param {{ env?: Record<string,string|undefined> }} [opts] */
module.exports = (ctx, opts = {}) => {
  const { db, rl } = ctx;
  const env = opts.env || process.env;
  const A = ctx.requireUser, R = ctx.router;
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const num = (k, d) => { const v = Number(env[k]); return env[k] !== undefined && env[k] !== "" && Number.isFinite(v) && v >= 0 ? v : d; };
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { const x = JSON.parse(v); return x ?? d; } catch { return d; } };
  const cfg = { maxInput: Math.max(200, Math.floor(num("ASSISTANT_MAX_INPUT_CHARS", 4000))), docChars: 1500, k: 6, kwScan: Math.max(50, Math.floor(num("ASSISTANT_KEYWORD_SCAN_MAX", 600))) };
  const core = () => ctx.aiCore;
  const gone = () => { throw fail(410, "gone", "انتقلت هذه الخدمة إلى مركز الذكاء الجديد", { moved: "#/aihub" }); };

  /* ---------- gate + one call on the member's own connection (AI Core) ---------- */
  async function gate(user, key = "ai_assistant") {
    if (!rl.hit(key, user.id)) throw E.rate();
    await core().perms.requireUse(user); // 503 vault_not_configured / 402 plus_required
    const r = await core().router.resolve(user, "assistant");
    if (!r) throw fail(409, "no_connection", L.NOT_ON, { href: "#/aihub" });
    return r;
  }
  const plusGate = (user) => gate(user, "assistant_chat");
  async function plusCall(user, g, messages, o = {}) {
    const [sys, ...rest] = messages[0]?.role === "system" ? messages : [null, ...messages];
    const out = await core().router.complete(user, { feature: "assistant", messages: rest, system: sys?.content, maxTokens: o.maxTokens, json: o.json });
    return { text: out.text || "", provider: out.provider };
  }

  /* ---------- what may be sent: public content only ---------- */
  async function eligiblePost(row) {
    if (!row || row.status !== "published" || row.visibility !== "public") return false;
    if ((parse(row.data, {}) || {}).paid) return false;
    if (row.community) { const c = await db.get("SELECT type FROM communities WHERE id=$1", [row.community]); if (!c || c.type !== "public") return false; }
    return true;
  }
  /** a post or comment the viewer can see AND that is public; returns {text, postId} or throws 404 / 409 private_content */
  async function publicSource(kind, ref, viewer) {
    if (!["post", "comment"].includes(kind) || typeof ref !== "string" || !ref || ref.length > 100) throw fail(400, "bad_request", "نوع أو معرّف غير صالح");
    let text, post;
    if (kind === "comment") { const c = await db.get("SELECT * FROM comments WHERE id=$1", [ref]); if (!c || c.status !== "published") throw E.nf(); post = await db.get("SELECT * FROM posts WHERE id=$1", [c.post]); text = c.text || ""; }
    else { post = await db.get("SELECT * FROM posts WHERE id=$1", [ref]); text = [post?.title, post?.text].filter((x) => typeof x === "string" && x.trim()).join("\n\n"); }
    if (!post || post.status !== "published" || !(await ctx.services.content.canSee(post, viewer))) throw E.nf();
    if (!(await eligiblePost(post))) throw fail(409, "private_content", "لا يُرسل المساعد المحتوى غير العام إلى مزود الذكاء");
    return { text: text.slice(0, cfg.docChars), postId: post.id };
  }

  /** v2.186 keyword retrieval (no embeddings): recent public posts + comments scored by shared normalised tokens */
  async function keywordRetrieve(user, q, k) {
    const qt = [...new Set(AR.queryTokens(q))].filter((w) => w.length > 1); if (!qt.length) return [];
    const score = (t) => { const set = new Set(AR.tokens(t, { keepStop: true })); let n = 0; for (const w of qt) if (set.has(w) || [...set].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x)))) n++; return n; };
    const cands = [];
    for (const p of await db.all("SELECT id, title, text FROM posts WHERE status='published' AND visibility='public' ORDER BY created_at DESC LIMIT $1", [cfg.kwScan])) {
      const n = score([p.title, p.text].filter(Boolean).join(" ")); if (n) cands.push({ kind: "post", ref: p.id, n });
    }
    for (const c of await db.all("SELECT c.id, c.text FROM comments c JOIN posts p ON p.id=c.post WHERE c.status='published' AND p.status='published' AND p.visibility='public' ORDER BY c.created_at DESC LIMIT $1", [cfg.kwScan])) {
      const n = score(c.text || ""); if (n) cands.push({ kind: "comment", ref: c.id, n });
    }
    cands.sort((a, b) => b.n - a.n);
    const out = [];
    for (const h of cands) {
      if (out.length >= k) break;
      try { const s = await publicSource(h.kind, h.ref, user.id); out.push({ kind: h.kind, id: h.ref, postId: s.postId, score: Math.round((h.n / qt.length) * 1000) / 1000, text: s.text }); }
      catch { /* hidden / private / blocked: skip */ }
    }
    return out;
  }
  const snippet = (t) => (t.length > 220 ? t.slice(0, 220).replace(/\s+\S*$/, "") + "…" : t);

  /* ---------- features ---------- */
  async function write(user, b) {
    const g = await gate(user);
    const mode = typeof b.mode === "string" && L.MODES[b.mode] ? b.mode : null; if (!mode) throw fail(400, "bad_request", "نوع المساعدة غير صالح");
    const text = str(b.text, cfg.maxInput, { required: true }).trim(); if (!text) throw E.bad("اكتب نصاً أولاً");
    const out = await plusCall(user, g, L.writePrompt(mode, text), { maxTokens: Math.min(1200, Math.ceil(text.length * 1.5) + 50) });
    const t = out.text.trim(); if (!t) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { mode, text: t.slice(0, cfg.maxInput * 2), ai: true, label: L.LABEL, provider: out.provider };
  }
  async function replies(user, b) {
    const src = await publicSource(b.kind, b.id, user.id);
    const g = await gate(user);
    const draft = b.draft == null || b.draft === "" ? "" : str(b.draft, 1000).trim();
    const out = await plusCall(user, g, L.repliesPrompt(src.text, draft), { maxTokens: 400, json: true });
    const list = L.cleanReplies(out.text); if (!list.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { kind: b.kind, id: b.id, suggestions: list, ai: true, label: L.LABEL, provider: out.provider };
  }
  /** keyword search over public content — no AI call, no provider, available to every signed-in member */
  async function search(user, b) {
    if (!rl.hit("ai_assistant", user.id)) throw E.rate();
    const q = str(b.q, 300, { required: true }).trim(); if (q.length < 2) throw E.bad("عبارة البحث قصيرة");
    const hits = await keywordRetrieve(user, q, Math.min(20, Math.max(1, Number(b.limit) || 10)));
    return { q, store: "keyword", mode: "keyword", items: hits.map((h) => ({ kind: h.kind, id: h.id, postId: h.postId, score: h.score, snippet: snippet(h.text), href: "#/post/" + h.postId })), ai: false };
  }
  async function ask(user, b) {
    const q = str(b.q, 500, { required: true }).trim(); if (q.length < 3) throw E.bad("السؤال قصير");
    const g = await gate(user);
    const hits = await keywordRetrieve(user, q, cfg.k);
    if (!hits.length) return { q, points: [], sources: [], grounded: "none", mode: "keyword", note: "لم أجد في محتوى المجتمع العام ما يجيب عن سؤالك", ai: true, label: L.LABEL };
    const srcs = hits.map((h, i) => ({ id: "s" + (i + 1), text: h.text }));
    let out = { text: "" };
    try { out = await plusCall(user, g, L.askPrompt(q, srcs), { maxTokens: 500, json: true }); }
    catch (e) { if (!(e instanceof HttpError) || (e.status || 0) < 500) throw e; } // the provider is down → verbatim extractive points below
    let { kept } = verify(L.parseJson(out.text)?.points, srcs), grounded = "model";
    if (!kept.length) { kept = extractive({ sources: srcs, maxPoints: 3 }).points; grounded = "extractive"; }
    const used = new Set(kept.flatMap((p) => p.cites));
    return { q, points: kept, grounded, mode: "keyword", store: "keyword", ai: true, label: L.LABEL,
      sources: hits.map((h, i) => ({ id: "s" + (i + 1), kind: h.kind, refId: h.id, postId: h.postId, snippet: snippet(h.text), href: "#/post/" + h.postId, cited: used.has("s" + (i + 1)) })) };
  }
  async function stateFor(user) { const st = await core().state(user); const r = user && st.ready ? await core().router.resolve(user, "assistant") : null; return { st, r }; }
  async function config() {
    const vault = core().vault.configured();
    return { available: vault, byok: true, provider: null, semantic: false, ...(vault ? { note: "يعمل المساعد بحسابك الخاص لدى مزوّد الذكاء (مركز الذكاء)" } : { note: core().perms.MSG.vault }),
      modes: Object.keys(L.MODES), label: L.LABEL, store: "keyword", transparency: L.TRANSPARENCY };
  }
  async function me(user) {
    const { st, r } = await stateFor(user);
    return { entitled: st.plus.active, available: !!r, byok: true, plus: st.plus, vault: st.vault, connections: st.connections, ...(r ? { provider: r.provider } : { note: !st.vault.configured ? core().perms.MSG.vault : !st.plus.active ? core().perms.MSG.plus : L.NOT_ON }) };
  }
  async function plusState(user) {
    const { st, r } = await stateFor(user);
    const available = !!r;
    return { name: PA.NAME, available, via: available ? "own" : null, byok: true, entitled: st.plus.active, plus: st.plus, vault: st.vault, connections: st.connections, provider: r?.provider || null, free: null,
      ...(available ? {} : { note: !st.vault.configured ? PA.NOT_ON : !st.plus.active ? core().perms.MSG.plus : core().perms.MSG.conn, reason: !st.vault.configured ? "vault_not_configured" : !st.plus.active ? "plus_required" : "no_connection", href: !st.plus.active ? "#/membership" : "#/aihub" }),
      transparency: { ...L.TRANSPARENCY, actions: [PA.TRANSPARENCY_CHAT, PA.TRANSPARENCY_TOOLS, ...L.TRANSPARENCY.actions] } };
  }
  const admin = (fn) => A(async (req, res) => { if (req.user?.role !== "admin") throw E.forbid("للإدارة فقط"); return fn(req, res); });
  async function status() { return { available: core().vault.configured(), byok: true, provider: null, model: null, semantic: false, store: "keyword", docs: 0 }; }

  async function minorUser(uid) { try { return !!(await ctx.services.minors?.isMinorUser?.(uid)); } catch (e) { return failClosed("minor")(e); } }
  /** everything the chat may cite, as numbered sources (ids s1…); never more than 10 */
  async function plusRetrieve(user, g, q) {
    const qt = PA.toks(q), out = [];
    const push = (x) => { if (out.length < 10) out.push({ id: "s" + (out.length + 1), ...x }); };
    if (qt.length) {
      // posts + comments
      const hits = await keywordRetrieve(user, qt.join(" "), 4).catch(() => []); // v2.188: keyword retrieval only (no app-paid embeddings)
      const seenPost = new Set();
      for (const h of hits) { if (seenPost.has(h.postId)) continue; seenPost.add(h.postId); push({ kind: h.kind, refId: h.id, title: null, text: h.text, href: "#/post/" + h.postId }); }
      // public communities
      const cs = (await db.all("SELECT id, name, descr, topic FROM communities WHERE type='public' AND archived_at IS NULL ORDER BY created_at DESC LIMIT 400").catch(() => []))
        .map((c) => ({ c, n: PA.score(qt, `${c.name} ${c.descr || ""} ${c.topic || ""}`) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 3);
      for (const { c } of cs) push({ kind: "community", refId: c.id, title: c.name, text: c.descr || c.name, href: "#/c/" + encodeURIComponent(c.id) });
      // open jobs, through the board's own search (blocks, minors, flagged and expired ads already filtered)
      const js = ctx.services.jobs ? await ctx.services.jobs.search(user, { q: qt.join(" ") }).catch(() => null) : null;
      for (const j of (js?.jobs || []).slice(0, 3)) {
        const body = (await db.get("SELECT body FROM jobs WHERE id=$1", [j.id]).catch(() => null))?.body || "";
        push({ kind: "job", refId: j.id, title: j.title, text: [j.title, j.category?.label, j.mode?.label, j.city, body].filter(Boolean).join(" · "), href: "#/job/" + encodeURIComponent(j.id) });
      }
      // published courses of public communities
      const crs = (await db.all("SELECT c.id, c.title, c.subtitle, c.descr FROM courses c JOIN communities cm ON cm.id=c.community_id WHERE c.status='published' AND cm.type='public' ORDER BY c.enrolled DESC, c.published_at DESC LIMIT 300").catch(() => []))
        .map((c) => ({ c, n: PA.score(qt, `${c.title} ${c.subtitle || ""} ${c.descr || ""}`) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 3);
      for (const { c } of crs) push({ kind: "course", refId: c.id, title: c.title, text: [c.title, c.subtitle, PA.plain(c.descr)].filter(Boolean).join(" — "), href: "#/course/" + encodeURIComponent(c.id) });
    }
    for (const pg of PA.appPages(q, 2)) push({ kind: "page", refId: pg.id, title: pg.title, titleEn: pg.en, text: pg.text, href: pg.href });
    return out;
  }
  async function plusChat(user, b) {
    const history = PA.cleanHistory(b.messages); if (!history) throw fail(400, "bad_request", "اكتب رسالتك أولاً");
    const g = await plusGate(user);
    const last = history[history.length - 1].content;
    const lang = PA.LANG(last, b.lang === "en" ? "en" : "ar");
    const sources = await plusRetrieve(user, g, last);
    const ids = new Set(sources.map((s) => s.id));
    const msgs = PA.chatPrompt(history, sources, lang);
    let out = null, grounded = "model";
    try { out = await plusCall(user, g, msgs, { maxTokens: 700, json: true }); }
    catch (e) { if (!(e instanceof HttpError) || (e.status || 0) < 500 || e.code === "vault_not_configured" || !sources.length) throw e; } // the provider is down → the found items as a list
    let { text, cites } = out ? PA.cleanReply(out.text, ids) : { text: "", cites: [] };
    if (!text) {
      if (!sources.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      text = lang === "en" ? "Here is what I found in the app:" : "هذا ما وجدته في التطبيق:"; cites = sources.map((s) => s.id); grounded = "list";
    }
    const used = new Set(cites);
    return { reply: text, lang, grounded, via: "own", provider: out?.provider || null, ai: true, label: PA.LABEL,
      sources: sources.map((s) => ({ id: s.id, kind: s.kind, refId: s.refId, title: s.title || null, ...(s.titleEn ? { titleEn: s.titleEn } : {}), snippet: PA.snippet(s.text), href: s.href, cited: used.has(s.id) })) };
  }
  /** the ✨ sheet's page tools: the content is read here from its id (public only), never trusted from the client */
  async function toolSource(user, kind, ref) {
    if (typeof ref !== "string" || !ref || ref.length > 100) throw fail(400, "bad_request", "نوع أو معرّف غير صالح");
    if (kind === "post" || kind === "comment") return (await publicSource(kind, ref, user.id)).text;
    if (kind === "job") {
      const j = await db.get("SELECT * FROM jobs WHERE id=$1", [ref]);
      if (!j || j.status !== "open" || ((await minorUser(user.id)) && !Number(j.minors_ok))) throw E.nf();
      const skills = (() => { try { return JSON.parse(j.skills || "[]"); } catch { return []; } })();
      return [j.title, j.body, skills.length ? "المهارات: " + skills.join("، ") : "", [j.mode, j.city, j.employment].filter(Boolean).join(" · ")].filter(Boolean).join("\n").slice(0, 3000);
    }
    if (kind === "course" || kind === "lesson") {
      const l = kind === "lesson" ? await db.get("SELECT * FROM course_lessons WHERE id=$1 AND status='published'", [ref]) : null;
      if (kind === "lesson" && !l) throw E.nf();
      const c = await db.get("SELECT c.*, cm.type gtype FROM courses c JOIN communities cm ON cm.id=c.community_id WHERE c.id=$1", [kind === "lesson" ? l.course_id : ref]);
      if (!c || c.status !== "published") throw E.nf();
      if (c.gtype !== "public" || (kind === "lesson" && c.access !== "free")) throw fail(409, "private_content", "لا يُرسل المساعد المحتوى غير العام إلى مزود الذكاء");
      if (kind === "lesson") return [l.title, PA.plain(l.body)].filter(Boolean).join("\n").slice(0, 3000);
      const ls = await db.all("SELECT title FROM course_lessons WHERE course_id=$1 AND status='published' ORDER BY position LIMIT 30", [c.id]);
      return [c.title, c.subtitle, PA.plain(c.descr), ls.length ? "الدروس: " + ls.map((x) => x.title).join("، ") : ""].filter(Boolean).join("\n").slice(0, 3000);
    }
    throw fail(400, "bad_request", "نوع أو معرّف غير صالح");
  }
  const TOOL_KINDS = { summarize: ["post", "comment", "job", "course", "lesson"], explain: ["post", "comment", "course", "lesson"], reply: ["post", "comment"], fit: ["job"], quiz: ["course", "lesson"] };
  async function plusTool(user, b) {
    const tool = typeof b.tool === "string" ? b.tool : "";
    const lang = b.lang === "en" ? "en" : "ar";
    if (L.MODES[tool]) { // the writing modes on the member's own text (composer, comment box, message draft)
      const text = str(b.text, cfg.maxInput, { required: true }).trim(); if (!text) throw E.bad("اكتب نصاً أولاً");
      const g = await plusGate(user);
      const out = await plusCall(user, g, L.writePrompt(tool, text), { maxTokens: Math.min(1200, Math.ceil(text.length * 1.5) + 50) });
      const t = PA.stripLinks(out.text).trim() || (out.text || "").trim(); if (!t) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      return { tool, text: t.slice(0, cfg.maxInput * 2), via: "own", ai: true, label: PA.LABEL };
    }
    if (!TOOL_KINDS[tool]) throw fail(400, "bad_request", "أداة غير معروفة");
    if (!TOOL_KINDS[tool].includes(b.kind)) throw fail(400, "bad_request", "هذه الأداة لا تناسب هذه الصفحة");
    const src = await toolSource(user, b.kind, b.id); // 404 / 409 before any allowance is used
    const g = await plusGate(user);
    if (tool === "reply") {
      const draft = b.draft == null || b.draft === "" ? "" : str(b.draft, 1000).trim();
      const out = await plusCall(user, g, L.repliesPrompt(src, draft), { maxTokens: 400, json: true });
      const list = L.cleanReplies(out.text).map((x) => PA.stripLinks(x)).filter(Boolean); if (!list.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      return { tool, kind: b.kind, id: b.id, suggestions: list, via: "own", ai: true, label: PA.LABEL };
    }
    const T = PA.TOOLS[tool];
    const out = await plusCall(user, g, PA.toolPrompt(tool, src, lang), { maxTokens: T.max, json: !!T.json });
    const base = { tool, kind: b.kind, id: b.id, via: "own", ai: true, label: PA.LABEL };
    if (tool === "quiz") { const quiz = PA.cleanQuiz(out.text); if (quiz.length) return { ...base, quiz }; }
    const text = PA.stripLinks(tool === "quiz" ? (PA.parseJson(out.text) ? "" : out.text) : out.text).trim();
    if (!text) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { ...base, text: text.slice(0, 4000) };
  }

  /* ---------- routes ---------- */
  R.get("/api/assistant/config", async () => config());
  R.get("/api/assistant/me", A(async (req) => me(req.user)));
  R.post("/api/assistant/write", A(async (req) => write(req.user, req.body || {})));
  R.post("/api/assistant/replies", A(async (req) => replies(req.user, req.body || {})));
  R.post("/api/assistant/ask", A(async (req) => ask(req.user, req.body || {})));
  R.post("/api/assistant/search", A(async (req) => search(req.user, req.body || {}))); // POST: the query never lands in access logs
  R.get("/api/assistant/chat/state", A(async (req) => plusState(req.user))); // v2.187 «مساعد بلس»
  R.post("/api/assistant/chat", A(async (req) => plusChat(req.user, req.body || {})));
  R.post("/api/assistant/tool", A(async (req) => plusTool(req.user, req.body || {})));
  R.get("/api/admin/assistant/status", admin(async () => status()));
  R.post("/api/admin/assistant/reindex", admin(async () => gone())); // v2.188: the app-paid vector index was removed

  return { status, plusState, plusChat, plusTool, isAvailable: () => !!core()?.vault?.configured(), eligiblePost };
};
