/* v2.190 — AI Core phase 3: streaming chat engine + capability layer. ALL MOCK: no real key, no network, no paid request. A fake fetch
 * plays each provider's DOCUMENTED streaming wire format (data-only SSE ending with [DONE] for the six OpenAI-style APIs, Anthropic
 * message_* / content_block_* events, Gemini :streamGenerateContent?alt=sse chunks), including keep-alive comments, mid-stream errors,
 * slow streams and aborts. Covered:
 *   1 streaming for each of the 8 connectors (order of deltas, body/URL/headers, usage logged once, the chosen model sent)
 *   2 thinking → generating states            3 stop mid-generation (provider request aborted, partial kept as «cancelled», 1 usage row)
 *   4 a dropped connection: the answer keeps being written; reconnect with the same id attaches / replays — ONE provider request
 *   5 no duplicate request: simultaneous taps with one id, a second send while busy, the non-stream route with a used id
 *   6 provider errors before / mid-stream (stable code + Arabic message + remedy, partial kept), no fallback to another connection
 *   7 member key protection (never in an event, a stored row or a URL)   8 no silent model switch
 *   9 capability layer: connector ≠ model; nothing shown as working before it is implemented
 *  10 a connector without streaming answers in one piece (same provider/model, streamed:false)   11 interrupted, Plus gate, migration */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const ENV_KEYS = { OPENAI_API_KEY: "sk-APPOWNER" + "z".repeat(30), OPENROUTER_API_KEY: "sk-or-v1-APPOWNER" + "y".repeat(30) };
const saved = {}; for (const [k, v] of Object.entries(ENV_KEYS)) { saved[k] = process.env[k]; process.env[k] = v; }
const { boot } = require("./helpers");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = { openai: "sk-proj-" + "o".repeat(40), deepseek: "sk-" + "d".repeat(40), mistral: "m".repeat(40), groq: "gsk_" + "q".repeat(40), xai: "xai-" + "x".repeat(40),
  openrouter: "sk-or-v1-" + "r".repeat(40), gemini: "AIza" + "g".repeat(35), anthropic: "sk-ant-api03-" + "a".repeat(40) };
const SECRETS = [...Object.values(K), ...Object.values(ENV_KEYS)];
const noSecret = (obj, where) => { const s = typeof obj === "string" ? obj : JSON.stringify(obj); for (const k of SECRETS) assert.ok(!s.includes(k), `leak in ${where}: ${k.slice(0, 10)}…`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- fake provider wire formats ---------- */
const calls = [];
let plan = null; // (url, body, init) → { chunks: string[] SSE frames, delay?: ms, status?, json?, holdAfter?: n }
const hdr = (o, k) => o.headers?.[k] ?? o.headers?.[k.toLowerCase()];
const keyOf = (o) => String(hdr(o, "Authorization") || "").replace(/^Bearer /, "") || hdr(o, "x-api-key") || hdr(o, "x-goog-api-key") || "";
const sseFrame = (obj, ev) => (ev ? `event: ${ev}\n` : "") + `data: ${typeof obj === "string" ? obj : JSON.stringify(obj)}\n\n`;
function streamResponse(chunks, { delay = 0, signal, onAbort, holdAfter = -1, release } = {}) {
  const enc = new TextEncoder(); let i = 0, aborted = false;
  const rs = new ReadableStream({
    start(ctl) { signal?.addEventListener("abort", () => { aborted = true; onAbort?.(); try { ctl.error(Object.assign(new Error("aborted"), { name: "AbortError" })); } catch { /* closed */ } }, { once: true }); },
    async pull(ctl) {
      if (aborted) return;
      if (i === holdAfter && release) await release;
      if (delay) await sleep(delay);
      if (aborted) return;
      if (i >= chunks.length) { ctl.close(); return; }
      ctl.enqueue(enc.encode(chunks[i++]));
    },
    cancel() { aborted = true; }
  });
  return new Response(rs, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const okJson = (j) => new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } });
const errJson = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const oaiChunks = (parts, { model = "m", usage = { prompt_tokens: 7, completion_tokens: 3 }, extra = {}, comment = null } = {}) => [
  ...(comment ? [`: ${comment}\n\n`] : []),
  ...parts.map((t, i) => sseFrame({ id: "c1", object: "chat.completion.chunk", model, choices: [{ index: 0, delta: i === 0 ? { role: "assistant", content: t } : { content: t }, finish_reason: null }] })),
  sseFrame({ id: "c1", object: "chat.completion.chunk", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
  ...(usage ? [sseFrame({ id: "c1", object: "chat.completion.chunk", model, choices: [], usage, ...extra })] : []),
  "data: [DONE]\n\n"];
const anthChunks = (parts, model = "claude-haiku-5-5") => [
  sseFrame({ type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", content: [], model, usage: { input_tokens: 11, output_tokens: 1 } } }, "message_start"),
  sseFrame({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, "content_block_start"),
  sseFrame({ type: "ping" }, "ping"),
  ...parts.map((t) => sseFrame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } }, "content_block_delta")),
  sseFrame({ type: "content_block_stop", index: 0 }, "content_block_stop"),
  sseFrame({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 15 } }, "message_delta"),
  sseFrame({ type: "message_stop" }, "message_stop")];
const gemChunks = (parts, model = "gemini-4-hydrogen") => parts.map((t, i) => sseFrame({ candidates: [{ content: { role: "model", parts: [{ text: t }] }, ...(i === parts.length - 1 ? { finishReason: "STOP" } : {}) }], ...(i === parts.length - 1 ? { usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4 } } : {}), modelVersion: model }));

const MODELS = {
  "https://api.openai.com/v1/models": { data: [{ id: "gpt-6-luna" }] }, "https://api.deepseek.com/models": { data: [{ id: "deepseek-flash" }] },
  "https://api.mistral.ai/v1/models": { data: [{ id: "mistral-small-latest", capabilities: { completion_chat: true, function_calling: true, vision: true } }] },
  "https://api.groq.com/openai/v1/models": { data: [{ id: "openai/gpt-oss-120b" }] }, "https://api.x.ai/v1/models": { data: [{ id: "grok-4.3" }] },
  "https://openrouter.ai/api/v1/models/user": { data: [{ id: "anthropic/claude-haiku-5.5", name: "Claude Haiku", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: ["tools"], pricing: { prompt: "0.000001", completion: "0.000005" } }] }
};
async function fakeFetch(url, o = {}) {
  const u = String(url), body = o.body ? JSON.parse(o.body) : null, key = keyOf(o);
  const isChat = /\/chat\/completions$|\/messages$|:streamGenerateContent|:generateContent/.test(u);
  if (isChat) calls.push({ url: u, key, body, signal: o.signal, headers: o.headers });
  if (u === "https://openrouter.ai/api/v1/key") return okJson({ data: { limit_remaining: 5, expires_at: null } });
  if (MODELS[u]) return okJson(MODELS[u]);
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/models?")) return okJson({ models: [{ name: "models/gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", supportedGenerationMethods: ["generateContent"] }] });
  if (u.startsWith("https://api.anthropic.com/v1/models")) return okJson({ data: [{ id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", capabilities: { image_input: { supported: true } }, lifecycle: "active" }], has_more: false });
  if (isChat && plan) {
    const p = plan(u, body, o);
    if (p.status) return errJson(p.status, p.json || { error: { message: "x" } });
    if (p.json) return okJson(p.json);
    return streamResponse(p.chunks, { delay: p.delay || 0, signal: o.signal, onAbort: p.onAbort, holdAfter: p.holdAfter ?? -1, release: p.release });
  }
  return errJson(404, { error: { message: "not found" } });
}
const chats = () => calls;

/* ---------- harness ---------- */
let H, admin;
const db = () => H.app.ctx.db, core = () => H.app.ctx.aiCore;
let n = 0;
async function member(plus = true) {
  H.app.ctx.rl.w.clear();
  const handle = "p3m" + (++n), cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id;
  if (plus) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: handle, days: 30 });
  return cl;
}
const link = async (m, provider, key = K[provider]) => { const r = await m.req("POST", "/api/ai-core/connections", { provider, key }); assert.equal(r.status, 200, provider + ": " + r.error); return r.connection.id; };
const orConn = async (m) => { const cid = await core().connections.insert(m.id, "openrouter", "oauth", K.openrouter, { model: "anthropic/claude-haiku-5.5" }); await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`); return cid; };
const conv = async (m, connectionId, model) => { const r = await m.req("POST", "/api/ai-core/conversations", { connectionId, ...(model ? { model } : {}) }); assert.equal(r.status, 200, r.error); return r.conversation.id; };
const rid = () => "r" + crypto.randomBytes(9).toString("hex");
/** POST the stream route and read its events. stopAfter(evts) → true aborts the client connection (a «drop»). */
async function streamReq(m, cid, body, { stopAfter = null, onEvent = null } = {}) {
  const ac = new AbortController(), events = [];
  const r = await fetch(H.base + `/api/ai-core/conversations/${cid}/stream`, { method: "POST", signal: ac.signal, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: m.cookie, Origin: H.base }, body: JSON.stringify(body) });
  if (!/event-stream/.test(r.headers.get("content-type") || "")) return { status: r.status, json: await r.json().catch(() => ({})), events, raw: "" };
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "", raw = "", dropped = false;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      const t = dec.decode(value, { stream: true }); raw += t; buf += t;
      let i; while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(frame)?.[1], data = /^data: (.+)$/m.exec(frame)?.[1];
        if (ev && data) { const e = { ev, data: JSON.parse(data) }; events.push(e); onEvent?.(e); }
      }
      if (stopAfter && stopAfter(events)) { dropped = true; ac.abort(); break; }
    }
  } catch (e) { if (!dropped) throw e; }
  return { status: r.status, events, raw, dropped, text: events.filter((e) => e.ev === "delta").reduce((a, e) => (e.data.replace ? e.data.t : a + e.data.t), ""), last: events.at(-1) };
}
const usageRows = (uid) => db().all("SELECT * FROM ai_usage_records WHERE user_id=$1 ORDER BY created_at", [uid]);
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(15); } return false; };

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test", ...ENV_KEYS }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  H.app.ctx.rl.w.clear();
  admin = new H.Client(); const r = await admin.req("POST", "/api/auth/register", { name: "مدير", handle: "p3_admin", password: "secret123" }); admin.id = r.user.id;
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => { H.app.close(); for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; plan = null; });

const OAI6 = [
  { id: "openai", url: "https://api.openai.com/v1/chat/completions", model: "gpt-6-luna", usageOpt: true },
  { id: "deepseek", url: "https://api.deepseek.com/chat/completions", model: "deepseek-flash", usageOpt: true, comment: "keep-alive" },
  { id: "mistral", url: "https://api.mistral.ai/v1/chat/completions", model: "mistral-small-latest" },
  { id: "groq", url: "https://api.groq.com/openai/v1/chat/completions", model: "openai/gpt-oss-120b", groq: true },
  { id: "xai", url: "https://api.x.ai/v1/chat/completions", model: "grok-4.3" },
  { id: "openrouter", url: "https://openrouter.ai/api/v1/chat/completions", model: "anthropic/claude-haiku-5.5", comment: "OPENROUTER PROCESSING", cost: true }
];

test("1a · streaming on the six OpenAI-style connectors: deltas in order, documented body, the chosen model, usage logged once", async () => {
  for (const P of OAI6) {
    calls.length = 0;
    const m = await member(), cid = P.id === "openrouter" ? await orConn(m) : await link(m, P.id), c = await conv(m, cid, P.model);
    plan = (u, body) => ({ chunks: oaiChunks(["مرحبا", " بك", " في **مجتمع بلس**"], { model: body.model, comment: P.comment,
      usage: P.groq ? null : { prompt_tokens: 7, completion_tokens: 3, ...(P.cost ? { cost: 0.0004, is_byok: false } : {}) },
      ...(P.groq ? {} : {}) }).concat(P.groq ? [] : []), delay: 2 });
    if (P.groq) plan = (u, body) => ({ chunks: [...oaiChunks(["مرحبا", " بك", " في **مجتمع بلس**"], { model: body.model, usage: null }).slice(0, -1), sseFrame({ id: "c1", model: body.model, choices: [], x_groq: { id: "req_1", usage: { prompt_tokens: 7, completion_tokens: 3 } } }), "data: [DONE]\n\n"] });
    const id = rid(), r = await streamReq(m, c, { content: "سلام", requestId: id });
    assert.equal(r.status, 200, P.id);
    const deltas = r.events.filter((e) => e.ev === "delta");
    assert.ok(deltas.length >= 3, P.id + ": streamed in pieces");
    assert.equal(r.text, "مرحبا بك في **مجتمع بلس**", P.id);
    assert.equal(r.events[0].ev, "start"); assert.equal(r.last.ev, "done", P.id + " ends with done");
    const st = r.events.find((e) => e.ev === "start" && e.data.provider); assert.equal(st.data.provider, P.id); assert.equal(st.data.model, P.model); assert.equal(st.data.streamed, true);
    assert.ok(r.events.some((e) => e.ev === "state" && e.data.phase === "thinking") && r.events.some((e) => e.ev === "state" && e.data.phase === "generating"), P.id + " states");
    assert.equal(r.last.data.reply.content, "مرحبا بك في **مجتمع بلس**"); assert.equal(r.last.data.reply.status, "complete"); assert.equal(r.last.data.reply.streamed, true);
    assert.equal(chats().length, 1, P.id + ": one provider request");
    const call = chats()[0];
    assert.equal(call.url, P.url); assert.equal(call.body.stream, true); assert.equal(call.body.model, P.model, "the member's model");
    assert.equal(!!call.body.stream_options, !!P.usageOpt, P.id + ": stream_options only where documented");
    assert.equal(call.key, K[P.id]); assert.ok(!call.url.includes(K[P.id]), "key never in the URL");
    const rows = await usageRows(m.id);
    assert.equal(rows.length, 1, P.id + ": usage logged exactly once"); assert.equal(rows[0].request_id, id); assert.equal(rows[0].outcome, "completed"); assert.equal(Number(rows[0].streamed), 1);
    assert.equal(Number(rows[0].input_tokens), 7, P.id + " tokens"); assert.equal(Number(rows[0].output_tokens), 3);
    if (P.cost) { assert.equal(Number(rows[0].reported_cost), 0.0004); assert.equal(rows[0].cost_unit, "credits"); assert.deepEqual(r.last.data.reply.cost, { amount: 0.0004, unit: "credits", byok: false, source: "provider_response" }); }
    else { assert.equal(rows[0].reported_cost, null, P.id + ": no cost unless the provider's response reports it"); assert.equal(r.last.data.reply.cost, undefined); }
    const g = await m.req("GET", "/api/ai-core/conversations/" + c);
    assert.deepEqual(g.conversation.messages.map((x) => [x.role, x.content]), [["user", "سلام"], ["assistant", "مرحبا بك في **مجتمع بلس**"]]);
    noSecret(r.raw, P.id + " stream"); noSecret(g, P.id + " conversation");
  }
});

test("1b · streaming on the native Anthropic and Gemini connectors (their own event formats)", async () => {
  // Anthropic — message_start / content_block_delta / message_delta / message_stop, ping ignored
  let m = await member(); let cid = await link(m, "anthropic"), c = await conv(m, cid, "claude-haiku-5-5");
  plan = (u, body) => ({ chunks: anthChunks(["أهلاً", " وسهلاً"], body.model), delay: 2 });
  let r = await streamReq(m, c, { content: "hi", requestId: rid() });
  assert.equal(r.text, "أهلاً وسهلاً"); assert.equal(r.last.ev, "done");
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages"); assert.equal(calls[0].body.stream, true); assert.equal(calls[0].body.model, "claude-haiku-5-5");
  assert.equal(hdr(calls[0], "x-api-key"), K.anthropic); assert.ok(!hdr(calls[0], "Authorization"), "Anthropic: one auth header only");
  let rows = await usageRows(m.id); assert.equal(rows.length, 1); assert.equal(Number(rows[0].input_tokens), 11); assert.equal(Number(rows[0].output_tokens), 15, "cumulative output tokens from message_delta");
  assert.equal(rows[0].actual_model, "claude-haiku-5-5");
  // Gemini — :streamGenerateContent?alt=sse, key in x-goog-api-key, never in the URL
  calls.length = 0; m = await member(); cid = await link(m, "gemini"); c = await conv(m, cid, "gemini-4-hydrogen");
  plan = (u, body) => ({ chunks: gemChunks(["واحد", " اثنان", " ثلاثة"]) });
  r = await streamReq(m, c, { content: "عد", requestId: rid() });
  assert.equal(r.text, "واحد اثنان ثلاثة"); assert.equal(r.last.ev, "done");
  assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse");
  assert.ok(!calls[0].url.includes("key="), "no ?key= in the URL"); assert.equal(hdr(calls[0], "x-goog-api-key"), K.gemini);
  rows = await usageRows(m.id); assert.equal(rows.length, 1); assert.equal(Number(rows[0].input_tokens), 9); assert.equal(Number(rows[0].output_tokens), 4);
});

test("2 · «thinking» while the model reasons, «generating» once text arrives; reasoning text is never shown or stored", async () => {
  const m = await member(), cid = await link(m, "xai"), c = await conv(m, cid, "grok-4.3");
  plan = (u, body) => ({ chunks: [sseFrame({ model: body.model, choices: [{ index: 0, delta: { reasoning_content: "SECRET-REASONING" } }] }), ...oaiChunks(["جواب"], { model: body.model })] });
  const r = await streamReq(m, c, { content: "?", requestId: rid() });
  const phases = r.events.filter((e) => e.ev === "state").map((e) => e.data.phase);
  assert.equal(phases[0], "thinking"); assert.equal(phases.at(-1), "generating");
  assert.ok(!r.raw.includes("SECRET-REASONING"), "reasoning is not streamed to the member");
  const g = await m.req("GET", "/api/ai-core/conversations/" + c); assert.ok(!JSON.stringify(g).includes("SECRET-REASONING"));
});

test("3 · stop mid-generation: the provider request is aborted, the partial answer is kept as «cancelled», logged once", async () => {
  const m = await member(), cid = await link(m, "openai"), c = await conv(m, cid, "gpt-6-luna");
  let aborted = false;
  plan = (u, body) => ({ chunks: oaiChunks(Array.from({ length: 40 }, (_, i) => "كلمة" + i + " "), { model: body.model }), delay: 25, onAbort: () => { aborted = true; } });
  const id = rid();
  let cancelled = null;
  const r = await streamReq(m, c, { content: "اكتب طويلاً", requestId: id }, { onEvent: (e) => { if (e.ev === "delta" && !cancelled) cancelled = m.req("POST", `/api/ai-core/streams/${id}/cancel`, {}); } });
  const cr = await cancelled; assert.equal(cr.status, 200, cr.error); assert.equal(cr.cancelled, true);
  assert.ok(aborted, "the provider connection was aborted (stop really stops)");
  assert.equal(r.last.ev, "done"); assert.equal(r.last.data.reply.status, "cancelled");
  assert.ok(r.text.length > 0 && !r.text.includes("كلمة39"), "partial text only");
  assert.equal(chats().length, 1);
  const rows = await usageRows(m.id); assert.equal(rows.length, 1); assert.equal(rows[0].outcome, "cancelled"); assert.equal(rows[0].status, "ok");
  const g = await m.req("GET", "/api/ai-core/conversations/" + c);
  const a = g.conversation.messages.find((x) => x.role === "assistant"); assert.equal(a.status, "cancelled"); assert.equal(a.content, r.text);
  // the conversation goes on; the stopped answer is part of the context (what the member saw), nothing is re-sent by itself
  plan = (u, body) => ({ chunks: oaiChunks(["تابع"], { model: body.model }) });
  const r2 = await streamReq(m, c, { content: "تابع", requestId: rid() });
  assert.equal(r2.last.ev, "done");
  assert.deepEqual(chats()[1].body.messages.slice(1).map((x) => x.role), ["user", "assistant", "user"]);
  assert.equal(chats()[1].body.messages[2].content, r.text);
  // cancelling someone else's id finds nothing
  const other = await member(); const x = await other.req("POST", `/api/ai-core/streams/${id}/cancel`, {}); assert.equal(x.status, 404);
});

test("4 · a dropped connection: the answer keeps being written and saved; a reconnect with the same id gets it — one provider request", async () => {
  const m = await member(), cid = await link(m, "deepseek"), c = await conv(m, cid, "deepseek-flash");
  plan = (u, body) => ({ chunks: oaiChunks(["أ", "ب", "ج", "د", "هـ"], { model: body.model }), delay: 30 });
  const id = rid();
  const r1 = await streamReq(m, c, { content: "حروف", requestId: id }, { stopAfter: (ev) => ev.filter((e) => e.ev === "delta").length >= 1 });
  assert.ok(r1.dropped);
  // reconnect while it is still being written → attach: the text so far (replace) then live deltas, then done
  const r2 = await streamReq(m, c, { content: "حروف", requestId: id });
  assert.equal(r2.last.ev, "done"); assert.equal(r2.text, "أبجدهـ");
  assert.ok(r2.events.some((e) => e.ev === "delta" && e.data.replace), "the text written while disconnected is replayed");
  // reconnect after it finished → stored replay, no provider call
  const r3 = await streamReq(m, c, { content: "حروف", requestId: id });
  assert.equal(r3.last.ev, "done"); assert.equal(r3.last.data.reply.replayed, true); assert.equal(r3.text, "أبجدهـ");
  assert.equal(chats().length, 1, "exactly one provider request for one tap");
  assert.equal((await usageRows(m.id)).length, 1, "exactly one usage row");
  const g = await m.req("GET", "/api/ai-core/conversations/" + c); assert.equal(g.conversation.messages.length, 2, "the message was stored once");
  // a drop with nobody reconnecting: still finished and saved
  calls.length = 0; const id2 = rid();
  await streamReq(m, c, { content: "مرة", requestId: id2 }, { stopAfter: (ev) => ev.some((e) => e.ev === "delta") });
  assert.ok(await until(async () => !!(await db().get("SELECT 1 AS x FROM ai_messages WHERE user_id=$1 AND request_id=$2 AND role='assistant' AND status='complete'", [m.id, id2]))), "saved after the drop");
  assert.equal(chats().length, 1); assert.equal((await usageRows(m.id)).length, 2);
});

test("5 · no duplicate request: simultaneous taps with one id, a second send while busy, a used id on the plain route", async () => {
  const m = await member(), cid = await link(m, "mistral"), c = await conv(m, cid, "mistral-small-latest");
  let release; const gate = new Promise((r) => { release = r; });
  plan = (u, body) => ({ chunks: oaiChunks(["x", "y"], { model: body.model }), holdAfter: 1, release: gate });
  const id = rid();
  const a = streamReq(m, c, { content: "مرة واحدة", requestId: id }), b = streamReq(m, c, { content: "مرة واحدة", requestId: id });
  assert.ok(await until(() => chats().length === 1));
  // another tap (a NEW id) in the same conversation while one answer is being written → 409 busy, nothing sent
  const busy = await streamReq(m, c, { content: "ثانية", requestId: rid() }); assert.equal(busy.status, 409); assert.equal(busy.json.code, "busy");
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.last.ev, "done"); assert.equal(rb.last.ev, "done"); assert.equal(ra.text, "xy"); assert.equal(rb.text, "xy");
  assert.equal(chats().length, 1, "two taps with one id → one provider request");
  assert.equal((await usageRows(m.id)).length, 1);
  // the plain (non-stream) route with the same id replays, never re-sends
  const s = await m.req("POST", `/api/ai-core/conversations/${c}/messages`, { content: "مرة واحدة", requestId: id });
  assert.equal(s.status, 200, s.error); assert.equal(s.reply.replayed, true); assert.equal(s.reply.content, "xy"); assert.equal(chats().length, 1);
  // a used id cannot be pointed at another conversation
  const c2 = await conv(m, cid, "mistral-small-latest"); const z = await streamReq(m, c2, { content: "x", requestId: id }); assert.equal(z.status, 409);
  // a missing / malformed id is refused before anything is sent
  for (const bad of [undefined, "short", "has space in it", "x".repeat(81)]) { const q = await streamReq(m, c, { content: "x", ...(bad === undefined ? {} : { requestId: bad }) }); assert.equal(q.status, 400, String(bad)); }
  assert.equal(chats().length, 1);
});

test("6 · provider errors: before the stream (HTTP) and mid-stream (event) → stable code, message, remedy; partial kept; never another connection", async () => {
  const m = await member(), oid = await link(m, "openai"), gid = await link(m, "groq"), c = await conv(m, oid, "gpt-6-luna");
  const cases = [[401, { error: { message: "Incorrect API key provided: sk-proj-***", code: "invalid_api_key" } }, "bad_key"],
    [429, { error: { message: "You exceeded your current quota", code: "insufficient_quota" } }, "quota"],
    [429, { error: { message: "Rate limit reached" } }, "rate"], [500, { error: { message: "boom" } }, "outage"], [404, { error: { message: "model not found" } }, "model_not_found"]];
  for (const [status, json, code] of cases) {
    calls.length = 0; plan = () => ({ status, json });
    await db().run("UPDATE ai_provider_connections SET status='active' WHERE id=$1", [oid]);
    const r = await streamReq(m, c, { content: "x", requestId: rid() });
    assert.equal(r.last.ev, "error", code); assert.equal(r.last.data.code, code);
    assert.ok(r.last.data.message && /[\u0600-\u06FF]/.test(r.last.data.message), code + ": Arabic message"); assert.ok(r.last.data.remedy, code + ": remedy");
    assert.ok(!r.raw.includes("Incorrect API key") && !r.raw.includes("exceeded"), "never the provider's raw text");
    assert.equal(calls.length, 1, code + ": no retry, no other connection"); assert.ok(calls.every((x) => x.url.startsWith("https://api.openai.com")), "never Groq instead");
  }
  const st = await db().get("SELECT status FROM ai_provider_connections WHERE id=$1", [oid]); assert.ok(st);
  const errs = await db().all("SELECT outcome, status, error_code FROM ai_usage_records WHERE user_id=$1", [m.id]);
  assert.equal(errs.length, cases.length, "each failed request logged once"); assert.ok(errs.every((x) => x.status === "error" && x.outcome === "failed"));
  // mid-stream (OpenRouter documents an error chunk after the 200): partial text kept as «partial»
  calls.length = 0; await db().run("UPDATE ai_provider_connections SET status='active' WHERE id=$1", [oid]);
  const m2 = await member(), rid2 = await orConn(m2), c2 = await conv(m2, rid2, "anthropic/claude-haiku-5.5");
  plan = (u, body) => ({ chunks: [...oaiChunks(["بداية", " الرد"], { model: body.model, usage: null }).slice(0, 2), sseFrame({ id: "c", model: body.model, provider: "openai", error: { code: 502, message: "Provider disconnected unexpectedly" }, choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }] })] });
  const r = await streamReq(m2, c2, { content: "x", requestId: rid() });
  assert.equal(r.last.ev, "error"); assert.equal(r.last.data.code, "outage"); assert.equal(r.last.data.partial, true); assert.equal(r.last.data.reply.content, "بداية الرد");
  const am = await db().get("SELECT status, error_code FROM ai_messages WHERE user_id=$1 AND role='assistant'", [m2.id]); assert.equal(am.status, "partial"); assert.equal(am.error_code, "outage");
  const u2 = await usageRows(m2.id); assert.equal(u2.length, 1); assert.equal(u2[0].outcome, "partial");
  // Anthropic error EVENT (overloaded_error) and a Gemini safety block
  const m3 = await member(), aid = await link(m3, "anthropic"), c3 = await conv(m3, aid, "claude-haiku-5-5");
  plan = () => ({ chunks: [anthChunks([""])[0], sseFrame({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, "error")] });
  const r3 = await streamReq(m3, c3, { content: "x", requestId: rid() }); assert.equal(r3.last.data.code, "outage"); assert.equal(r3.last.data.partial, false);
  const m4 = await member(), gm = await link(m4, "gemini"), c4 = await conv(m4, gm, "gemini-4-hydrogen");
  plan = () => ({ chunks: [sseFrame({ promptFeedback: { blockReason: "SAFETY" } })] });
  const r4 = await streamReq(m4, c4, { content: "x", requestId: rid() }); assert.equal(r4.last.data.code, "blocked");
  // a failed turn (no answer) is not sent again as context behind the member's back
  calls.length = 0; plan = (u, body) => ({ chunks: oaiChunks(["ok"], { model: body.model }) });
  await db().run("UPDATE ai_provider_connections SET status='active' WHERE id=$1", [oid]);
  const ok = await streamReq(m, c, { content: "التالية", requestId: rid() }); assert.equal(ok.last.ev, "done");
  assert.deepEqual(calls[0].body.messages.slice(1).map((x) => x.content), ["التالية"], "failed turns are not in the context");
  assert.ok(gid);
});

test("7 · the member's key never leaves the server: not in events, stored rows, URLs; another member's connection is unreachable", async () => {
  const a = await member(), b = await member(), cid = await link(a, "openai"), c = await conv(a, cid, "gpt-6-luna");
  plan = (u, body) => ({ chunks: oaiChunks(["آمن"], { model: body.model }) });
  const r = await streamReq(a, c, { content: "x", requestId: rid() });
  noSecret(r.raw, "stream"); noSecret(calls.map((x) => x.url), "urls");
  for (const t of ["ai_messages", "ai_usage_records", "ai_conversations", "ai_audit_logs", "ai_provider_connections"]) noSecret(await db().all(`SELECT * FROM ${t}`), t);
  const steal = await streamReq(b, c, { content: "x", requestId: rid() }); assert.equal(steal.status, 404, "another member's conversation → 404");
  const caps = await b.req("GET", `/api/ai-core/connections/${cid}/capabilities`); assert.equal(caps.status, 404);
  assert.equal(calls.length, 1); assert.equal(calls[0].key, K.openai, "only the owner's key, never an app key");
});

test("8 · no silent model switch: the pinned model is sent every time; an unavailable model is refused before anything is sent", async () => {
  const m = await member(), cid = await link(m, "openai"), c = await conv(m, cid, "gpt-6-luna");
  plan = (u, body) => ({ chunks: oaiChunks(["1"], { model: "gpt-6-luna-2026-12-01" }) });
  for (let i = 0; i < 2; i++) { const r = await streamReq(m, c, { content: "x" + i, requestId: rid() }); assert.equal(r.last.ev, "done"); assert.equal(r.last.data.reply.actualModel, "gpt-6-luna-2026-12-01", "the model the response named is shown, not hidden"); }
  assert.ok(calls.every((x) => x.body.model === "gpt-6-luna"), "the member's choice every time");
  calls.length = 0;
  const r = await streamReq(m, c, { content: "x", requestId: rid(), model: "gpt-unknown-9" });
  assert.equal(r.status, 409); assert.equal(r.json.code, "model_unavailable"); assert.equal(calls.length, 0, "nothing sent, no substitute");
  const g = await m.req("GET", "/api/ai-core/conversations/" + c); assert.equal(g.conversation.model, "gpt-6-luna");
});

test("9 · capability layer: connector status ≠ model claim; nothing shown as working before it is implemented", async () => {
  const m = await member();
  const r = await m.req("GET", "/api/ai-core/capabilities"); assert.equal(r.status, 200, r.error);
  const by = Object.fromEntries(r.connectors.map((x) => [x.provider, x]));
  const EIGHT = ["openai", "gemini", "anthropic", "deepseek", "mistral", "groq", "xai", "openrouter"];
  for (const id of EIGHT) {
    const f = by[id].features;
    assert.equal(f.text_chat.status, "supported", id); assert.equal(f.streaming.status, "supported", id + " streams");
    for (const k of ["tool_calling", "audio_input", "video_input", "audio_generation", "video_generation"]) assert.ok(["later", "unsupported"].includes(f[k].status), `${id}.${k} is not claimed (${f[k].status})`);
    // v2.233: image generation is implemented (mock-tested) on OpenAI / Gemini / xAI / OpenRouter only («خلفية من وصفك»); nowhere else claimed
    assert.equal(f.image_generation.status, ["openai", "gemini", "xai", "openrouter"].includes(id) ? "supported" : f.image_generation.status === "unsupported" ? "unsupported" : "later", `${id}.image_generation`);
    // v2.191 (phase 4) implemented image + file input: supported, or partial (extracted text only) — never claimed beyond that
    assert.equal(f.image_input.status, "supported", id + " image input (phase 4)"); assert.ok(["supported", "partial"].includes(f.file_input.status), id + " file input (phase 4)");
    for (const k of Object.keys(f)) { assert.ok(["supported", "partial", "later", "unsupported"].includes(f[k].status)); assert.ok(Array.isArray(f[k].note) && f[k].note.length === 2, `${id}.${k} note ar+en`); }
    assert.equal(by[id].realTested, false, "honest: not tested with a real key");
  }
  assert.equal(by.anthropic.features.structured_json.status, "later", "the native Claude connector does not send JSON yet");
  assert.equal(by.anthropic.features.image_generation.status, "unsupported");
  assert.ok(Object.values(by.chatgpt.features).every((x) => x.status === "unsupported"), "a plan without API access supports nothing");
  // per connection + model: (phase 3) a model advertising a feature does not make it work by itself; since phase 4 image input is
  // implemented on the connector, so the model's own claim makes it effective; a model without JSON lowers JSON
  const cid = await orConn(m);
  const c = await m.req("GET", `/api/ai-core/connections/${cid}/capabilities?model=anthropic/claude-haiku-5.5`); assert.equal(c.status, 200, c.error);
  assert.equal(c.features.image_input.model, true); assert.equal(c.features.image_input.connector, "supported"); assert.equal(c.features.image_input.effective, "supported");
  assert.equal(c.features.file_input.model, false); assert.equal(c.features.file_input.effective, "partial", "no PDF claim → extracted text only");
  assert.equal(c.features.structured_json.model, false); assert.equal(c.features.structured_json.connector, "partial"); assert.equal(c.features.structured_json.effective, "unsupported");
  assert.equal(c.features.streaming.model, null, "model lists say nothing about streaming"); assert.equal(c.features.streaming.effective, "supported");
  assert.equal(c.modelCapsSource, "provider");
  const lab = r.labels; assert.ok(lab.streaming[0] && lab.streaming[1]); assert.ok(r.statuses.later[0] && r.statuses.later[1]);
});

test("10 · a connector without streaming answers in one piece: same provider and model, streamed:false, logged once", async () => {
  const core_ = core();
  if (!core_.registry.def("p3plain")) {
    core_.registry.registerAdapter("p3plain", () => ({ name: "p3plain", models: async () => [{ id: "plain-1" }], chat: async (msgs, o) => { calls.push({ url: "plain", body: { model: o.model } }); return { text: "رد كامل", model: o.model, usage: { in: 2, out: 2 } }; } }));
    await core_.registry.registerProvider({ id: "p3plain", name: "Plain", auth: "api_key", adapter: "p3plain", defaultModel: "plain-1" });
  }
  const m = await member(); await core_.connections.insert(m.id, "p3plain", "api_key", "plain-key-" + "p".repeat(20));
  const c = await conv(m);
  const r = await streamReq(m, c, { content: "x", requestId: rid() });
  assert.equal(r.last.ev, "done"); assert.equal(r.text, "رد كامل"); assert.equal(r.last.data.reply.streamed, false);
  assert.equal(r.events.find((e) => e.ev === "start" && e.data.provider).data.streamed, false);
  assert.equal(calls.length, 1); assert.equal(calls[0].body.model, "plain-1");
  const rows = await usageRows(m.id); assert.equal(rows.length, 1); assert.equal(Number(rows[0].streamed), 0);
  const caps = await m.req("GET", "/api/ai-core/capabilities"); assert.equal(caps.connectors.find((x) => x.provider === "p3plain").features.streaming.status, "unsupported");
});

test("11 · interrupted (server restarted mid-answer) is shown, never re-sent; Plus gate before the stream; migration 102 reversible", async () => {
  const m = await member(), cid = await link(m, "openai"), c = await conv(m, cid, "gpt-6-luna");
  const id = rid();
  await db().run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,model_key,input_tokens,output_tokens,created_at,request_id,status) VALUES($1,$2,$3,'user','x',NULL,0,0,$4,$5,'pending')", ["aimsg_p3int", c, m.id, new Date().toISOString(), id]);
  const r = await streamReq(m, c, { content: "x", requestId: id });
  assert.equal(r.last.ev, "error"); assert.equal(r.last.data.code, "interrupted"); assert.match(r.last.data.message, /لم نُعد إرساله/);
  assert.equal(calls.length, 0, "nothing re-sent by itself");
  // the plain «messages» route and the stream route both refuse a member without Plus BEFORE any stream / provider call
  const np = await member(false); await core().connections.insert(np.id, "openai", "api_key", K.openai);
  const cc = await np.req("POST", "/api/ai-core/conversations", {}); assert.equal(cc.status, 200);
  const q = await streamReq(np, cc.conversation.id, { content: "x", requestId: rid() }); assert.equal(q.status, 402); assert.equal(q.json.code, "plus_required"); assert.equal(calls.length, 0);
  const g = await np.req("GET", "/api/ai-core/conversations/" + cc.conversation.id); assert.equal(g.conversation.messages.length, 0, "a refused send stores nothing (like the plain route)");
  // migration 102: down → up keeps everything else; columns and unique indexes come back
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '102_ai_core_phase3' ORDER BY id")).map((x) => x.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "102_ai_core_phase3"]);
  const cols = async (t) => db().dialect === "postgres" ? (await db().all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1", [t])).map((x) => x.name) : (await db().all(`PRAGMA table_info(${t})`)).map((x) => x.name);
  assert.ok(!(await cols("ai_messages")).includes("request_id")); assert.ok(!(await cols("ai_usage_records")).includes("outcome"));
  assert.ok((await db().get("SELECT COUNT(*) AS n FROM ai_messages")).n > 0, "messages kept");
  assert.deepEqual(await mig.up(db()), ["102_ai_core_phase3", ...later]);
  assert.ok((await cols("ai_messages")).includes("request_id")); assert.ok((await cols("ai_usage_records")).includes("reported_cost"));
});
