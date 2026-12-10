/* AI assistant «المساعد الذكي» (phase 42) — subscribers of an AI plan with the `assistant` feature (services/ai.js).
 * • Writing assistant (rephrase / improve / shorter / polite), polite reply suggestions, Q&A answered only from PUBLIC community
 *   content with citations (verified by lib/llm.verify, extractive fallback), semantic search.
 * • Vector store: assistant_vectors (025). PostgreSQL with pgvector ALREADY installed → `embedding vector` column + `<=>`;
 *   otherwise (SQLite, or PG without the extension) JS cosine over base64 Float32 arrays. Never installs the extension unless
 *   ASSISTANT_PGVECTOR=create (and it is available); ASSISTANT_PGVECTOR=off forces the JS path.
 * • Provider: lib/assistant-lib.js (OpenAI-compatible, env key only). No key → 503 not_configured «المساعد الذكي غير مفعّل بعد».
 *   v2.186: OPENROUTER_API_KEY alone switches it on (lib/ai-defaults.js; specific ASSISTANT_* / OPENAI_* still win). Cited Q&A uses
 *   the SMART model (AI_MODEL_SMART → ASSISTANT_MODEL_SMART). No embedding model, or an embedding error, or an empty vector index →
 *   keyword retrieval over recent public posts/comments (lib/arabic tokens); ask then answers from those with citations, and a
 *   chat failure falls back to verbatim extractive points. available:true as soon as chat works, embeddings or not.
 * • Gate: ai.requireFeature(uid, "assistant") → 402 subscription_required + upsell. Caps/cost via ai.checkCaps / ai.meter
 *   (plan.limits.assistant or AI_ASSISTANT_MONTHLY_CHARS / AI_ASSISTANT_MONTHLY_USD). Index cost → ai_period_stats (no user ids).
 * • Privacy: only the user's own draft, public posts/comments (not paid, not in private communities) and the query ever reach
 *   the provider. Messages / E2EE are never read. Inputs and outputs are not stored or logged. */
const { E, HttpError, str } = require("../lib/core");
const L = require("../lib/assistant-lib");
const { verify, extractive } = require("../lib/llm");
const AR = require("../lib/arabic");
const D = require("../lib/ai-defaults");
const PA = require("../lib/plus-assistant"); // v2.187 «مساعد بلس»

/** @param {any} ctx @param {{ env?: Record<string,string|undefined>, fetch?: typeof fetch, provider?: any, now?: () => Date, jobs?: boolean }} [opts] */
module.exports = (ctx, opts = {}) => {
  const { db, bus, rl } = ctx;
  const env = D.aiEnv(opts.env || process.env, opts.env ? undefined : require("../lib/secrets").secret); // v2.186: OPENROUTER_API_KEY
  const A = ctx.requireUser, R = ctx.router;
  const clock = () => (opts.now ? opts.now() : new Date());
  const nowIso = () => clock().toISOString();
  const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
  const num = (k, d) => { const v = Number(env[k]); return env[k] !== undefined && env[k] !== "" && Number.isFinite(v) && v >= 0 ? v : d; };
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { const x = JSON.parse(v); return x ?? d; } catch { return d; } };
  const cfg = { chars: Math.floor(num("AI_ASSISTANT_MONTHLY_CHARS", 100000)), usd: num("AI_ASSISTANT_MONTHLY_USD", 0.5), maxInput: Math.max(200, Math.floor(num("ASSISTANT_MAX_INPUT_CHARS", 4000))),
    docChars: 1500, k: 6, kwScan: Math.max(50, Math.floor(num("ASSISTANT_KEYWORD_SCAN_MAX", 600))), scanMax: Math.max(100, Math.floor(num("ASSISTANT_VECTOR_SCAN_MAX", 5000))), batch: Math.max(1, Math.floor(num("ASSISTANT_INDEX_BATCH", 32))), pgvector: env.ASSISTANT_PGVECTOR || "auto" };
  let provider = L.createProvider(env, { fetch: opts.fetch, provider: opts.provider });
  const ai = () => ctx.services.ai;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();

  /* ---------- plan: the «مجتمع بلس Plus» plan gets `assistant` once (an admin can remove it later; we never re-add) ---------- */
  let seeded = null;
  const seed = () => (seeded ||= (async () => {
    if (env.AI_ASSISTANT_IN_PLAN === "0") return;
    if (await db.get("SELECT 1 x FROM assistant_meta WHERE key='plan_seeded'")) return;
    await ai().ensurePlans();
    const p = await db.get("SELECT id, features FROM ai_plans WHERE slug='ai_plus'");
    if (p) { const f = parse(p.features, []); if (!f.includes("assistant")) await db.run("UPDATE ai_plans SET features=$1, updated_at=$2 WHERE id=$3", [JSON.stringify([...f, "assistant"]), nowIso(), p.id]); }
    await db.run("INSERT INTO assistant_meta(key,value,updated_at) VALUES('plan_seeded','1',$1) ON CONFLICT (key) DO NOTHING", [nowIso()]);
  })().catch((e) => { seeded = null; throw e; }));

  async function limitsFor(ent) {
    const p = ent?.plan ? await db.get("SELECT limits FROM ai_plans WHERE slug=$1", [ent.plan]) : null;
    const l = parse(p?.limits, {})?.assistant || {};
    return { chars: Number.isFinite(+l.chars) && +l.chars >= 0 ? Math.floor(+l.chars) : cfg.chars, costUsd: Number.isFinite(+l.costUsd) && +l.costUsd >= 0 ? +l.costUsd : cfg.usd };
  }
  async function gate(user, { allowOwn = false } = {}) {
    if (!rl.hit("ai_assistant", user.id)) throw E.rate();
    // v2.77 «مركز الذكاء»: writing + replies run on the member's OWN linked account when they chose one (no plan, no app caps)
    if (allowOwn) { const own = await ctx.services.aihub?.providerFor?.(user.id, "assistant").catch(() => null); if (own) return { own }; }
    await seed();
    const ent = await ai().requireFeature(user.id, "assistant"); // 402 subscription_required (+ upsell)
    if (!provider) throw fail(503, "not_configured", L.NOT_ON);
    return { ...ent, limits: await limitsFor(ent) };
  }
  async function guarded(fn) { try { return await fn(); } catch (e) { if (e instanceof HttpError) throw e; throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً"); } } // never log inputs
  async function chat(user, ent, messages, chars, o) {
    if (ent.own) return ent.own.chat(messages, o); // the member's own account: errors already carry a clear message
    await ai().checkCaps(user.id, "assistant", ent.limits, chars); // 429 usage_limit / 503 budget_exhausted
    const out = await guarded(() => provider.chat(messages, o));
    await ai().meter(user.id, "assistant", { chars, costMicros: out.costMicros || 0, provider: provider.name });
    return out;
  }
  /** v2.186: null when there is no embedding model or the embedding call fails (caps / budget errors still throw) */
  async function tryEmbed(user, ent, text) {
    if (provider?.canEmbed === false) return null;
    try { return await embedFor(user, ent, text); }
    catch (e) { if (e instanceof HttpError && ["usage_limit", "budget_exhausted"].includes(e.code)) throw e; return null; }
  }
  async function embedFor(user, ent, text) {
    await ai().checkCaps(user.id, "assistant", ent.limits, text.length);
    const out = await guarded(() => provider.embed([text]));
    await ai().meter(user.id, "assistant", { chars: text.length, costMicros: out.costMicros || 0, provider: provider.name });
    if (!Array.isArray(out.vectors?.[0])) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { vec: out.vectors[0], model: out.model || provider.embedModel || provider.name };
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

  /* ---------- vector store ---------- */
  const store = { mode: "js", ready: null };
  const initStore = () => (store.ready ||= (async () => {
    if (db.dialect !== "postgres" || cfg.pgvector === "off") return;
    try {
      let has = await db.get("SELECT 1 x FROM pg_extension WHERE extname='vector'");
      if (!has && cfg.pgvector === "create" && (await db.get("SELECT 1 x FROM pg_available_extensions WHERE name='vector'"))) { await db.exec("CREATE EXTENSION IF NOT EXISTS vector"); has = true; }
      if (!has) return;
      await db.exec("ALTER TABLE assistant_vectors ADD COLUMN IF NOT EXISTS embedding vector");
      store.mode = "pgvector";
    } catch (e) { store.mode = "js"; logger.warn?.("assistant: pgvector unavailable, JS cosine fallback", { err: e.message }); }
  })());
  async function upsert(doc, vec, model, hash) {
    const at = nowIso();
    await db.run(`INSERT INTO assistant_vectors(doc_id,kind,ref_id,post_id,model,dims,vec,text_hash,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)
      ON CONFLICT (doc_id) DO UPDATE SET model=$5, dims=$6, vec=$7, text_hash=$8, updated_at=$9`, [doc.docId, doc.kind, doc.ref, doc.postId, model, vec.length, L.encodeVec(vec), hash, at]);
    if (store.mode === "pgvector") await db.run("UPDATE assistant_vectors SET embedding=$1::vector WHERE doc_id=$2", [L.pgVector(vec), doc.docId]);
  }
  async function nearest(vec, model, k) {
    await initStore();
    if (store.mode === "pgvector") {
      try {
        return await db.all("SELECT doc_id, kind, ref_id, post_id, 1 - (embedding <=> $1::vector) AS score FROM assistant_vectors WHERE model=$2 AND dims=$3 AND embedding IS NOT NULL ORDER BY embedding <=> $1::vector LIMIT $4",
          [L.pgVector(vec), model, vec.length, k]);
      } catch (e) { logger.warn?.("assistant: pgvector query failed, JS fallback", { err: e.message }); }
    }
    const rows = await db.all("SELECT doc_id, kind, ref_id, post_id, vec FROM assistant_vectors WHERE model=$1 AND dims=$2 ORDER BY updated_at DESC LIMIT $3", [model, vec.length, cfg.scanMax]);
    return L.topK(vec, rows, k, 0.05);
  }
  /** index pending public posts + comments (newest first). Cost → ai_period_stats feature assistant_index (no user ids). */
  async function indexPending(limit = cfg.batch) {
    if (!provider) return { indexed: 0, skipped: "not_configured" };
    if (provider.canEmbed === false) return { indexed: 0, skipped: "no_embeddings" }; // v2.186: keyword retrieval instead
    await initStore();
    try { await ai().checkCaps(null, "assistant", null, 0); } catch { return { indexed: 0, skipped: "budget" }; } // global provider budget
    const posts = await db.all(`SELECT p.* FROM posts p LEFT JOIN assistant_vectors v ON v.doc_id = 'post:' || p.id WHERE p.status='published' AND p.visibility='public' AND v.doc_id IS NULL ORDER BY p.created_at DESC LIMIT $1`, [limit * 2]);
    const docs = [];
    for (const p of posts) { if (docs.length >= limit) break; if (!(await eligiblePost(p))) continue; const text = [p.title, p.text].filter((x) => typeof x === "string" && x.trim()).join("\n\n").slice(0, cfg.docChars); if (text.trim().length >= 3) docs.push({ docId: "post:" + p.id, kind: "post", ref: p.id, postId: p.id, text }); }
    if (docs.length < limit) {
      const cs = await db.all(`SELECT c.id, c.text, c.post FROM comments c JOIN posts p ON p.id=c.post LEFT JOIN assistant_vectors v ON v.doc_id = 'comment:' || c.id WHERE c.status='published' AND p.status='published' AND p.visibility='public' AND v.doc_id IS NULL ORDER BY c.created_at DESC LIMIT $1`, [limit * 2]);
      for (const c of cs) { if (docs.length >= limit) break; if (!(await eligiblePost(await db.get("SELECT * FROM posts WHERE id=$1", [c.post])))) continue; const text = String(c.text || "").slice(0, cfg.docChars); if (text.trim().length >= 3) docs.push({ docId: "comment:" + c.id, kind: "comment", ref: c.id, postId: c.post, text }); }
    }
    if (!docs.length) return { indexed: 0 };
    let out;
    try { out = await provider.embed(docs.map((d) => d.text)); } catch (e) { logger.warn?.("assistant index: provider error", { err: e.message }); return { indexed: 0, skipped: "provider_error" }; }
    const model = out.model || provider.embedModel || provider.name;
    let n = 0;
    for (let i = 0; i < docs.length; i++) { const v = out.vectors?.[i]; if (!Array.isArray(v) || !v.length) continue; await upsert(docs[i], v, model, L.hashText(model, docs[i].text)); n++; }
    const chars = docs.reduce((s, d) => s + d.text.length, 0), period = nowIso().slice(0, 7);
    await db.run(`INSERT INTO ai_period_stats(period,feature,provider,requests,chars,cache_hits,cost_micros) VALUES($1,'assistant_index',$2,1,$3,0,$4)
      ON CONFLICT (period, feature, provider) DO UPDATE SET requests=ai_period_stats.requests+1, chars=ai_period_stats.chars+$3, cost_micros=ai_period_stats.cost_micros+$4`, [period, provider.name, chars, Math.max(0, Math.round(out.costMicros || 0))]);
    return { indexed: n };
  }
  const forget = (postId) => db.run("DELETE FROM assistant_vectors WHERE post_id=$1", [postId]).catch(() => { });

  /** nearest docs the viewer can see that are still public; with their text */
  async function retrieve(user, vec, model, k) {
    const out = [];
    for (const h of await nearest(vec, model, k * 3)) {
      if (out.length >= k) break;
      try { const s = await publicSource(h.kind, h.ref_id, user.id); out.push({ kind: h.kind, id: h.ref_id, postId: s.postId, score: Math.round(Number(h.score) * 1000) / 1000, text: s.text }); }
      catch { /* deleted / hidden / no longer public / blocked: skip */ }
    }
    return out;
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
  /** semantic first; keyword when there is no vector (no embedding model / provider error) or the index has nothing yet */
  async function find(user, ent, q, k) {
    const e = await tryEmbed(user, ent, q);
    if (e) { const hits = await retrieve(user, e.vec, e.model, k); if (hits.length) return { hits, mode: "semantic" }; }
    return { hits: await keywordRetrieve(user, q, k), mode: "keyword" };
  }
  const snippet = (t) => (t.length > 220 ? t.slice(0, 220).replace(/\s+\S*$/, "") + "…" : t);

  /* ---------- features ---------- */
  async function write(user, b) {
    const ent = await gate(user, { allowOwn: true });
    const mode = typeof b.mode === "string" && L.MODES[b.mode] ? b.mode : null; if (!mode) throw fail(400, "bad_request", "نوع المساعدة غير صالح");
    const text = str(b.text, cfg.maxInput, { required: true }).trim(); if (!text) throw E.bad("اكتب نصاً أولاً");
    const out = await chat(user, ent, L.writePrompt(mode, text), text.length, { maxTokens: Math.min(1200, Math.ceil(text.length * 1.5) + 50) });
    const t = out.text.trim(); if (!t) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { mode, text: t.slice(0, cfg.maxInput * 2), ai: true, label: L.LABEL, provider: ent.own ? ent.own.name : provider.name };
  }
  async function replies(user, b) {
    const ent = await gate(user, { allowOwn: true });
    const src = await publicSource(b.kind, b.id, user.id);
    const draft = b.draft == null || b.draft === "" ? "" : str(b.draft, 1000).trim();
    const out = await chat(user, ent, L.repliesPrompt(src.text, draft), src.text.length + draft.length, { maxTokens: 400, json: true });
    const list = L.cleanReplies(out.text); if (!list.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { kind: b.kind, id: b.id, suggestions: list, ai: true, label: L.LABEL, provider: ent.own ? ent.own.name : provider.name };
  }
  async function search(user, b) {
    const ent = await gate(user);
    const q = str(b.q, 300, { required: true }).trim(); if (q.length < 2) throw E.bad("عبارة البحث قصيرة");
    const { hits, mode } = await find(user, ent, q, Math.min(20, Math.max(1, Number(b.limit) || 10)));
    return { q, store: store.mode, mode, items: hits.map((h) => ({ kind: h.kind, id: h.id, postId: h.postId, score: h.score, snippet: snippet(h.text), href: "#/post/" + h.postId })), ai: true };
  }
  async function ask(user, b) {
    const ent = await gate(user);
    const q = str(b.q, 500, { required: true }).trim(); if (q.length < 3) throw E.bad("السؤال قصير");
    const { hits, mode } = await find(user, ent, q, cfg.k);
    if (!hits.length) return { q, points: [], sources: [], grounded: "none", mode, note: "لم أجد في محتوى المجتمع العام ما يجيب عن سؤالك", ai: true, label: L.LABEL };
    const srcs = hits.map((h, i) => ({ id: "s" + (i + 1), text: h.text }));
    let out = { text: "" };
    try { out = await chat(user, ent, L.askPrompt(q, srcs), q.length + srcs.reduce((s, x) => s + x.text.length, 0), { maxTokens: 500, json: true, model: provider.smartModel || undefined }); }
    catch (e) { if (!(e instanceof HttpError) || e.code !== "provider_error") throw e; } // v2.186: the model is down → verbatim extractive points below
    let { kept } = verify(L.parseJson(out.text)?.points, srcs), grounded = "model";
    if (!kept.length) { kept = extractive({ sources: srcs, maxPoints: 3 }).points; grounded = "extractive"; } // verbatim sentences rather than an unsupported answer
    const used = new Set(kept.flatMap((p) => p.cites));
    return { q, points: kept, grounded, mode, store: store.mode, ai: true, label: L.LABEL,
      sources: hits.map((h, i) => ({ id: "s" + (i + 1), kind: h.kind, refId: h.id, postId: h.postId, snippet: snippet(h.text), href: "#/post/" + h.postId, cited: used.has("s" + (i + 1)) })) };
  }
  async function config() {
    await seed();
    return { available: !!provider, provider: provider ? provider.name : null, semantic: !!provider && provider.canEmbed !== false, ...(provider ? {} : { note: L.NOT_ON }), modes: Object.keys(L.MODES), label: L.LABEL, store: (await initStore(), store.mode), transparency: L.TRANSPARENCY };
  }
  async function me(user) {
    await seed();
    const ent = await ai().entitled(user.id, "assistant");
    const lim = await limitsFor(ent.ok ? ent : { plan: "ai_plus" });
    const u = (await db.get("SELECT * FROM ai_usage WHERE user_id=$1 AND period=$2 AND feature='assistant'", [user.id, nowIso().slice(0, 7)])) || { requests: 0, chars: 0 };
    return { entitled: !!ent.ok, available: !!provider, ...(provider ? {} : { note: L.NOT_ON }),
      usage: { period: nowIso().slice(0, 7), requests: Number(u.requests), chars: Number(u.chars), limitChars: lim.chars, pct: lim.chars ? Math.min(100, Math.round((Number(u.chars) / lim.chars) * 100)) : 0 } };
  }
  const admin = (fn) => A(async (req, res) => { if (req.user?.role !== "admin") throw E.forbid("للإدارة فقط"); return fn(req, res); });
  async function status() {
    await initStore();
    const n = await db.get("SELECT COUNT(*) AS n FROM assistant_vectors");
    return { available: !!provider, provider: provider ? provider.name : null, model: provider?.model || null, semantic: !!provider && provider.canEmbed !== false, store: store.mode, docs: Number(n.n) };
  }
  /** v2.186 admin «اختبر الآن»: one tiny chat request (not metered, nothing stored or logged) */
  async function probe() {
    if (!provider) return { ok: false, code: "not_configured", ms: 0, provider: null };
    const r = await D.probe(() => provider.chat([{ role: "user", content: "ping" }], { maxTokens: 5 }));
    return { ...r, provider: provider.name, model: provider.model || null };
  }

  /* ---------- v2.187 «مساعد بلس»: one chat that knows the app + the ✨ page tools ----------
   * Gate (same rules as the rest of the assistant): the member's own linked account (AI Hub) → Plus with `assistant`
   * (caps + metering, semantic retrieval) → the AI Hub free daily allowance (counted, keyword retrieval) → nothing:
   * 503 not_configured «مساعد بلس غير مفعّل بعد» when no provider can answer, else 402 subscription_required + upsell.
   * Retrieval happens HERE, before the model: public posts / comments (find / keyword), public communities, open jobs
   * (jobs.search: blocks, minors, flags), published courses of public communities and fixed app pages. The model only
   * writes text; every link the client shows is an `href` of a returned item. */
  const hub = () => ctx.services.aihub;
  async function plusGate(user) {
    if (!rl.hit("assistant_chat", user.id)) throw E.rate();
    const own = await hub()?.providerFor?.(user.id, "assistant").catch(() => null);
    if (own) return { via: "own", own };
    await seed();
    const ent = await ai().entitled(user.id, "assistant");
    if (ent.ok && provider) return { via: "plus", ...ent, limits: await limitsFor(ent) };
    const fs = hub()?.freeAvailable?.() ? await hub().freeState(user.id).catch(() => null) : null;
    if (fs?.enabled) return { via: "free" };
    if (!provider || ent.ok) throw fail(503, "not_configured", PA.NOT_ON); // honest: nothing can answer (and Plus is not sold)
    await ai().requireFeature(user.id, "assistant"); // throws 402 subscription_required + upsell
    throw fail(503, "not_configured", PA.NOT_ON);
  }
  /** one model call on whichever path the gate chose; returns { text, free? } */
  async function plusCall(user, g, messages, chars, o = {}) {
    if (g.via === "free") {
      const [sys, ...rest] = messages[0]?.role === "system" ? messages : [null, ...messages];
      const out = await hub().runFree(user, rest, { system: sys?.content, feature: "chat", freeMax: o.maxTokens || 700 });
      return { text: out.text || "", free: out.free || null };
    }
    if (g.via === "own") { const out = await g.own.chat(messages, o); return { text: out.text || "" }; }
    const out = await chat(user, g, messages, chars, o);
    return { text: out.text || "" };
  }
  async function plusState(user) {
    await seed();
    const own = await hub()?.providerFor?.(user.id, "assistant").catch(() => null);
    const ent = await ai().entitled(user.id, "assistant");
    const free = hub()?.freeAvailable?.() ? await hub().freeState(user.id).catch(() => null) : null;
    const via = own ? "own" : ent.ok && provider ? "plus" : free?.enabled ? "free" : null;
    const available = !!via;
    return { name: PA.NAME, available, via, entitled: !!ent.ok, sellable: !!provider, free: free?.enabled ? { daily: free.daily, left: free.left, resetsAt: free.resetsAt } : null,
      ...(available ? {} : { note: PA.NOT_ON }), transparency: { ...L.TRANSPARENCY, actions: [PA.TRANSPARENCY_CHAT, PA.TRANSPARENCY_TOOLS, ...L.TRANSPARENCY.actions] } };
  }
  async function minorUser(uid) { try { return !!(await ctx.services.minors?.isMinorUser?.(uid)); } catch { return false; } }
  /** everything the chat may cite, as numbered sources (ids s1…); never more than 10 */
  async function plusRetrieve(user, g, q) {
    const qt = PA.toks(q), out = [];
    const push = (x) => { if (out.length < 10) out.push({ id: "s" + (out.length + 1), ...x }); };
    if (qt.length) {
      // posts + comments: semantic for Plus, keyword otherwise (no app-paid embeddings for the free / own paths)
      let hits = [];
      try { hits = g.via === "plus" ? (await find(user, g, qt.join(" "), 4)).hits : await keywordRetrieve(user, qt.join(" "), 4); }
      catch (e) { if (e instanceof HttpError && ["usage_limit", "budget_exhausted"].includes(e.code)) throw e; hits = await keywordRetrieve(user, qt.join(" "), 4).catch(() => []); }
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
    const chars = msgs.reduce((s, m) => s + m.content.length, 0);
    let out = null, grounded = "model";
    try { out = await plusCall(user, g, msgs, chars, { maxTokens: 700, json: g.via !== "free", model: g.via === "plus" ? provider.smartModel || undefined : undefined }); }
    catch (e) { if (!(e instanceof HttpError) || (e.status || 0) < 500 || ["budget_exhausted", "not_configured"].includes(e.code) || !sources.length) throw e; } // the model is down → the found items as a list
    let { text, cites } = out ? PA.cleanReply(out.text, ids) : { text: "", cites: [] };
    if (!text) {
      if (!sources.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      text = lang === "en" ? "Here is what I found in the app:" : "هذا ما وجدته في التطبيق:"; cites = sources.map((s) => s.id); grounded = "list";
    }
    const used = new Set(cites);
    return { reply: text, lang, grounded, via: g.via, ...(out?.free ? { free: out.free } : {}), ai: true, label: PA.LABEL,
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
      const out = await plusCall(user, g, L.writePrompt(tool, text), text.length, { maxTokens: Math.min(1200, Math.ceil(text.length * 1.5) + 50) });
      const t = PA.stripLinks(out.text).trim() || (out.text || "").trim(); if (!t) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      return { tool, text: t.slice(0, cfg.maxInput * 2), via: g.via, ...(out.free ? { free: out.free } : {}), ai: true, label: PA.LABEL };
    }
    if (!TOOL_KINDS[tool]) throw fail(400, "bad_request", "أداة غير معروفة");
    if (!TOOL_KINDS[tool].includes(b.kind)) throw fail(400, "bad_request", "هذه الأداة لا تناسب هذه الصفحة");
    const src = await toolSource(user, b.kind, b.id); // 404 / 409 before any allowance is used
    const g = await plusGate(user);
    if (tool === "reply") {
      const draft = b.draft == null || b.draft === "" ? "" : str(b.draft, 1000).trim();
      const out = await plusCall(user, g, L.repliesPrompt(src, draft), src.length + draft.length, { maxTokens: 400, json: g.via !== "free" });
      const list = L.cleanReplies(out.text).map((x) => PA.stripLinks(x)).filter(Boolean); if (!list.length) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
      return { tool, kind: b.kind, id: b.id, suggestions: list, via: g.via, ...(out.free ? { free: out.free } : {}), ai: true, label: PA.LABEL };
    }
    const T = PA.TOOLS[tool];
    const out = await plusCall(user, g, PA.toolPrompt(tool, src, lang), src.length, { maxTokens: T.max, json: !!T.json && g.via !== "free" });
    const base = { tool, kind: b.kind, id: b.id, via: g.via, ...(out.free ? { free: out.free } : {}), ai: true, label: PA.LABEL };
    if (tool === "quiz") { const quiz = PA.cleanQuiz(out.text); if (quiz.length) return { ...base, quiz }; }
    const text = PA.stripLinks(tool === "quiz" ? (PA.parseJson(out.text) ? "" : out.text) : out.text).trim();
    if (!text) throw fail(503, "provider_error", "تعذّر الوصول إلى المساعد الآن، حاول لاحقاً");
    return { ...base, text: text.slice(0, 4000) };
  }

  /* ---------- events + job ---------- */
  bus.on("POST_DELETED", (e) => e?.post && forget(e.post));
  bus.on("POST_UPDATED", (e) => e?.post && forget(e.post)); // re-indexed by the next run with the new text (and only if still public)
  const jobsOn = opts.jobs !== undefined ? opts.jobs : env.ASSISTANT_JOBS !== "0";
  if (jobsOn && ctx.scheduler) ctx.scheduler.every("assistant.index", +(env.ASSISTANT_INDEX_INTERVAL_MS || 10 * 60e3), () => indexPending());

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
  R.post("/api/admin/assistant/reindex", admin(async () => indexPending()));

  return { indexPending, status, probe, plusState, plusChat, plusTool, isAvailable: () => !!provider, store, seed, setProvider: (p) => { provider = p; }, eligiblePost };
};
