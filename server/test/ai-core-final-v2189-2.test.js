/* v2.189.2 — Phase 2 final fixes (owner brief 2026-12-11): BYOK cost clarity + OpenRouter Auto. ALL MOCK: no real key, no network,
 * no paid request — a fake fetch plays OpenRouter's documented wire format (response `model` = «Model used for completion»,
 * `usage.cost` = «Cost in credits (optional)», https://openrouter.ai/docs/api/reference/overview) and the other providers'.
 *   1 OpenRouter Auto: notice in Arabic + English next to it, «variable cost», never an estimate (even if a list gave a price)
 *   2 the cost-responsibility note for ALL 8 providers (ar + en), no price, no «free» promise; blurbs make no free claim
 *   3 no undocumented fixed price: estimates only from a provider's own list prices; none for Auto, none on an Auto reply
 *   4 no silent model change: «openrouter/auto» is sent as chosen (no fallback list / route / plugins), the conversation stays on it
 *   5 actual model + cost shown ONLY when the response reports them (absent → null, never claimed); only OpenRouter's cost is read
 *   6 no shared app key (OPENROUTER_API_KEY / OPENAI_API_KEY in env are never used), never another member's connection
 *   7 no key leak in replies, messages, usage rows or logs
 *   8 Plus Pro / Pi / MJT / memberships untouched: the plan still lists the BYOK hub only, the app still pays nothing */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");

const ENV_KEYS = { OPENAI_API_KEY: "sk-APPOWNER" + "z".repeat(30), OPENROUTER_API_KEY: "sk-or-v1-APPOWNER" + "y".repeat(30) };
const saved = {}; for (const [k, v] of Object.entries(ENV_KEYS)) { saved[k] = process.env[k]; process.env[k] = v; }
const { boot } = require("./helpers");
const { ROUTER_NOTE, isRouter } = require("../ai-core/models-curated");
const { CATALOG, COST_NOTE } = require("../ai-core/catalog");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = { openrouter: "sk-or-v1-" + "r".repeat(40), openrouterB: "sk-or-v1-" + "s".repeat(40), openai: "sk-proj-" + "o".repeat(40), groq: "gsk_" + "q".repeat(40), xai: "xai-" + "x".repeat(40) };
const calls = [];
let reply = null, autoPrice = { prompt: "-1", completion: "-1" };
const hdr = (o, k) => o.headers?.[k] ?? o.headers?.[k.toLowerCase()];
const keyOf = (o) => String(hdr(o, "Authorization") || "").replace(/^Bearer /, "") || hdr(o, "x-api-key") || "";
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
const no = (status, body) => ({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body) });
async function fakeFetch(url, o = {}) {
  const u = String(url), key = keyOf(o), body = o.body ? JSON.parse(o.body) : null;
  calls.push({ url: u, key, body });
  if (u === "https://openrouter.ai/api/v1/key") return ok({ data: { label: "sk-or-v1-r...", limit_remaining: 5, is_free_tier: false, expires_at: null } });
  if (u === "https://openrouter.ai/api/v1/models/user") return ok({ data: [
    { id: "openrouter/auto", name: "Auto Router", context_length: 2000000, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: ["tools", "reasoning"], pricing: autoPrice },
    { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", context_length: 1000000, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: ["tools"], pricing: { prompt: "0.000001", completion: "0.000005" } }] });
  if (/\/models$/.test(u)) {
    if (u.startsWith("https://api.openai.com")) return ok({ object: "list", data: [{ id: "gpt-6-luna", object: "model" }] });
    if (u.startsWith("https://api.groq.com")) return ok({ object: "list", data: [{ id: "openai/gpt-oss-120b" }] });
    if (u.startsWith("https://api.x.ai")) return ok({ object: "list", data: [{ id: "grok-4.3", prompt_text_token_price: 12500, completion_text_token_price: 25000 }] });
  }
  if (/\/chat\/completions$/.test(u)) {
    if (reply) return ok(reply(body, u));
    return ok({ id: "gen-1", model: body.model, choices: [{ message: { role: "assistant", content: "ok" } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
  }
  return no(404, { error: { message: "not found" } });
}
const chats = () => calls.filter((x) => /chat\/completions$/.test(x.url));
const SECRETS = [...Object.values(K), ...Object.values(ENV_KEYS)];
const noSecret = (obj, where) => { const s = typeof obj === "string" ? obj : JSON.stringify(obj); for (const k of SECRETS) assert.ok(!s.includes(k), `leak in ${where}: ${k.slice(0, 10)}…`); };

let H, admin;
const db = () => H.app.ctx.db, core = () => H.app.ctx.aiCore;
async function member(handle, plus = true) {
  H.app.ctx.rl.w.clear();
  const cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id;
  if (plus) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: handle, days: 30 });
  return cl;
}
const link = async (m, provider, key) => { const r = await m.req("POST", "/api/ai-core/connections", { provider, key }); assert.equal(r.status, 200, r.error); return r.connection.id; };
const orConn = async (m, key = K.openrouter) => core().connections.insert(m.id, "openrouter", "oauth", key, { model: "openrouter/auto", isDefault: true });

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test", ...ENV_KEYS }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  H.app.ctx.rl.w.clear();
  admin = new H.Client(); const r = await admin.req("POST", "/api/auth/register", { name: "مدير", handle: "fx_admin", password: "secret123" }); admin.id = r.user.id;
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => { H.app.close(); for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; reply = null; autoPrice = { prompt: "-1", completion: "-1" }; });

test("1 · OpenRouter Auto: a clear notice in Arabic and English next to it, «variable cost», and never an estimate", async () => {
  assert.ok(isRouter("openrouter", "openrouter/auto")); assert.ok(!isRouter("openrouter", "anthropic/claude-haiku-5.5")); assert.ok(!isRouter("openai", "gpt-6-luna"));
  const [ar, en] = ROUTER_NOTE;
  assert.match(ar, /OpenRouter Auto/); assert.match(ar, /قد يتغيّر النموذج الفعلي/); assert.match(ar, /التكلفة ليست ثابتة/); assert.match(ar, /اختاره OpenRouter فعلاً/); assert.match(ar, /حسابك ومفتاحك أنت في OpenRouter/); assert.match(ar, /لا نعرض سعراً تقديرياً/); assert.match(ar, /لا نغيّر اختيارك/);
  assert.match(en, /actual model may change/); assert.match(en, /cost is not fixed/); assert.match(en, /model OpenRouter actually chose/); assert.match(en, /your own OpenRouter account and key/); assert.match(en, /no estimated price/); assert.match(en, /never change your choice/);
  const m = await member("fx_one"), cid = await orConn(m);
  const r = await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
  assert.equal(r.status, 200, r.error);
  const auto = r.models.find((x) => x.id === "openrouter/auto");
  assert.equal(auto.costVaries, true); assert.deepEqual(auto.costNote, ROUTER_NOTE); assert.equal(auto.estimate, null, "no price of its own → no estimate");
  assert.equal(auto.selectable, true, "still the member's choice to make");
  const haiku = r.models.find((x) => x.id === "anthropic/claude-haiku-5.5");
  assert.ok(!haiku.costVaries && !haiku.costNote, "the notice is for the router only"); assert.ok(haiku.estimate, "a listed fixed price is still shown as an estimate");
  // even if a list ever showed a number for the router, it is not turned into a «fixed price»
  autoPrice = { prompt: "0.000001", completion: "0.000002" };
  const r2 = await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
  const auto2 = r2.models.find((x) => x.id === "openrouter/auto"); assert.equal(auto2.estimate, null); assert.equal(auto2.costVaries, true);
});

test("2 · the cost-responsibility note exists for all 8 providers, in Arabic and English, with no price and no «free» promise", async () => {
  const m = await member("fx_two");
  const pv = await m.req("GET", "/api/ai-core/providers"); assert.equal(pv.status, 200, pv.error);
  const EIGHT = ["openai", "gemini", "anthropic", "deepseek", "mistral", "groq", "xai", "openrouter"];
  for (const id of EIGHT) {
    const p = pv.providers.find((x) => x.id === id); assert.ok(p, id);
    const def = CATALOG.find((x) => x.id === id), name = def.maker;
    assert.ok(Array.isArray(p.costNote) && p.costNote.length === 2, id + " has ar + en"); assert.deepEqual(p.costNote, COST_NOTE(name));
    const [ar, en] = p.costNote;
    assert.ok(ar.includes(name) && en.includes(name), id + " names its provider");
    assert.match(ar, /حسابك أنت ومفتاح API/); assert.match(ar, /قد يكون استخدام الـ API مدفوعاً/); assert.match(ar, /تدفع له مباشرة/); assert.match(ar, /Plus Pro لا يشمل رصيد API ولا يدفع تكلفة النماذج/); assert.match(ar, /لا يضمن أن أي نموذج أو خطة مجانية/); assert.match(ar, /راجع أسعار/);
    assert.match(en, /your own .+ account and API key/); assert.match(en, /may be paid/); assert.match(en, /pay .+ directly/); assert.match(en, /Plus Pro does not include API credit or pay for model usage/); assert.match(en, /does not guarantee that any model or plan is free/); assert.match(en, /pricing and limits/);
    for (const s of p.costNote) assert.ok(!/[$€£]\s*\d|\d+(\.\d+)?\s*(USD|دولار|cents)/i.test(s), id + ": no price in the note");
    // provider blurbs: no «free» promise
    for (const b of [p.blurb, p.en && p.en.blurb].filter(Boolean)) assert.ok(!/including free models|free key|ومنها نماذج مجانية|مفتاحه مجاني|very low prices|بأسعار منخفضة/i.test(b), id + " blurb: " + b);
  }
  const gpt = pv.providers.find((x) => x.id === "chatgpt"); assert.ok(!gpt || !gpt.costNote, "the unsupported ChatGPT plan gets no connection note (it cannot be linked)");
});

test("3 · no undocumented fixed price: estimates only from a provider's own list prices; none for Auto or on an Auto reply", async () => {
  const m = await member("fx_three"), oid = await link(m, "openai", K.openai), xid = await link(m, "xai", K.xai), cid = await orConn(m);
  const om = await m.req("GET", `/api/ai-core/connections/${oid}/models?refresh=1`);
  assert.ok(om.models.every((x) => x.estimate === null), "OpenAI lists no prices → no estimate at all");
  const xm = await m.req("GET", `/api/ai-core/connections/${xid}/models?refresh=1`);
  assert.deepEqual([xm.models.find((x) => x.id === "grok-4.3").estimate.inPerM, xm.models.find((x) => x.id === "grok-4.3").estimate.outPerM], [1.25, 2.5], "xAI's own list price");
  await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
  reply = (body) => ({ id: "gen-9", model: "anthropic/claude-haiku-5.5", choices: [{ message: { role: "assistant", content: "hi" } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } });
  const conv = await m.req("POST", "/api/ai-core/conversations", { connectionId: cid, model: "openrouter/auto" });
  const s = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "مرحبا" });
  assert.equal(s.status, 200, s.error);
  assert.equal(s.estimate, undefined, "no estimate on an Auto reply (even though the served model has a listed price)");
  assert.equal(s.reply.cost, undefined, "the response carried no cost → none is shown");
});

test("4 · no silent model change: Auto is sent exactly as chosen, nothing added, the conversation stays on Auto", async () => {
  const m = await member("fx_four"), cid = await orConn(m);
  await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
  let n = 0; reply = (body) => ({ id: "gen-" + (++n), model: n === 1 ? "anthropic/claude-haiku-5.5" : "openai/gpt-6-luna", choices: [{ message: { role: "assistant", content: "r" + n } }], usage: { prompt_tokens: 4, completion_tokens: 2, cost: 0.0012, is_byok: false } });
  const conv = await m.req("POST", "/api/ai-core/conversations", { connectionId: cid, model: "openrouter/auto" });
  const s1 = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "1" });
  const s2 = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "2" });
  assert.equal(s1.status, 200, s1.error); assert.equal(s2.status, 200, s2.error);
  assert.equal(chats().length, 2);
  for (const c of chats()) {
    assert.equal(c.url, "https://openrouter.ai/api/v1/chat/completions"); assert.equal(c.body.model, "openrouter/auto", "the member's choice, every time");
    for (const k of ["models", "route", "plugins", "provider"]) assert.ok(!(k in c.body), "no " + k + " added (no fallback list, no routing override)");
  }
  assert.equal(s1.reply.requestedModel, "openrouter/auto"); assert.equal(s1.reply.routed, true);
  assert.equal(s1.reply.actualModel, "anthropic/claude-haiku-5.5"); assert.equal(s2.reply.actualModel, "openai/gpt-6-luna", "OpenRouter may pick another model per request — shown, not hidden");
  const after = await m.req("GET", "/api/ai-core/conversations/" + conv.conversation.id);
  assert.equal(after.conversation.model, "openrouter/auto", "the conversation keeps the member's choice"); assert.equal(after.conversation.provider, "openrouter");
  assert.deepEqual(after.conversation.messages.filter((x) => x.role === "assistant").map((x) => x.model), ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"], "each reply keeps the model that really answered");
  const rows = await db().all("SELECT model_key FROM ai_usage_records WHERE user_id=$1 ORDER BY created_at", [m.id]);
  assert.deepEqual(rows.map((x) => x.model_key), ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"]);
});

test("5 · actual model and cost are shown ONLY when the response reports them; only OpenRouter's documented cost is read", async () => {
  const m = await member("fx_five"), cid = await orConn(m), gid = await link(m, "groq", K.groq);
  await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
  // a) reported: model + usage.cost (credits) + is_byok
  reply = () => ({ id: "gen-a", model: "anthropic/claude-haiku-5.5", choices: [{ message: { role: "assistant", content: "a" } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.00042, is_byok: true } });
  const c1 = await m.req("POST", "/api/ai-core/conversations", { connectionId: cid, model: "openrouter/auto" });
  const a = await m.req("POST", `/api/ai-core/conversations/${c1.conversation.id}/messages`, { content: "a" });
  assert.equal(a.status, 200, a.error);
  assert.deepEqual(a.reply.cost, { amount: 0.00042, unit: "credits", byok: true, source: "provider_response" });
  assert.deepEqual(a.reply.usage, { in: 10, out: 5 });
  // b) NOT reported: no model, no cost → actual model null (never claimed), no cost
  reply = () => ({ id: "gen-b", choices: [{ message: { role: "assistant", content: "b" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  const b = await m.req("POST", `/api/ai-core/conversations/${c1.conversation.id}/messages`, { content: "b" });
  assert.equal(b.status, 200, b.error);
  assert.equal(b.reply.actualModel, null, "not reported → not claimed"); assert.equal(b.reply.cost, undefined); assert.equal(b.reply.model, "openrouter/auto", "only the model the member chose is named");
  // c) a malformed cost (string / negative) is ignored, not parsed into a number
  for (const bad of ["0.5", -1, null]) {
    reply = () => ({ id: "gen-c", model: "x/y", choices: [{ message: { role: "assistant", content: "c" } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: bad } });
    const c = await m.req("POST", `/api/ai-core/conversations/${c1.conversation.id}/messages`, { content: "c" });
    assert.equal(c.reply.cost, undefined, "bad cost " + JSON.stringify(bad));
  }
  // d) another provider sending a `cost` field: not OpenRouter's documented field → not shown as a cost
  reply = (body) => ({ model: body.model, choices: [{ message: { role: "assistant", content: "g" } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 9.99 } });
  const c2 = await m.req("POST", "/api/ai-core/conversations", { connectionId: gid, model: "openai/gpt-oss-120b" });
  const g = await m.req("POST", `/api/ai-core/conversations/${c2.conversation.id}/messages`, { content: "g" });
  assert.equal(g.status, 200, g.error); assert.equal(g.reply.cost, undefined); assert.equal(g.reply.routed, false);
  // e) the usage summary still reports tokens/requests only, with the «billed at your provider» note (no invented cost total)
  const us = await m.req("GET", "/api/ai-core/usage");
  assert.ok(!JSON.stringify(us).match(/"cost"/), "no cost total is invented"); assert.match(us.note, /المزوّد/);
});

test("6 · no shared app key and never another member's connection (env OPENROUTER_API_KEY / OPENAI_API_KEY set)", async () => {
  assert.ok(process.env.OPENROUTER_API_KEY && process.env.OPENAI_API_KEY);
  const a = await member("fx_six_a"), b = await member("fx_six_b"), lone = await member("fx_six_c");
  const ca = await orConn(a, K.openrouter), cb = await orConn(b, K.openrouterB);
  await a.req("GET", `/api/ai-core/connections/${ca}/models?refresh=1`);
  const conv = await a.req("POST", "/api/ai-core/conversations", { connectionId: ca, model: "openrouter/auto" });
  await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "x" });
  assert.equal(chats().at(-1).key, K.openrouter, "A's own key");
  // B cannot use A's connection
  const steal = await b.req("POST", "/api/ai-core/conversations", { connectionId: ca, model: "openrouter/auto" }); assert.equal(steal.status, 404);
  await assert.rejects(core().router.complete({ id: b.id }, { connectionId: ca, messages: [{ role: "user", content: "x" }] }));
  // a member with no connection → nothing sent, no app key
  calls.length = 0;
  await assert.rejects(core().router.complete({ id: lone.id }, { messages: [{ role: "user", content: "x" }] }), (e) => e.code === "no_connection");
  assert.equal(calls.length, 0);
  assert.ok(cb);
  const all = await db().all("SELECT 1 AS x FROM ai_usage_records"); assert.ok(all.length > 0);
});

test("7 · no key leak: replies, conversations, usage rows, messages and logs never carry a key", async () => {
  const m = await member("fx_seven"), cid = await orConn(m);
  const lines = [], orig = process.stdout.write, origE = process.stderr.write;
  process.stdout.write = (c, ...r) => { lines.push(String(c)); return orig.call(process.stdout, c, ...r); };
  process.stderr.write = (c, ...r) => { lines.push(String(c)); return origE.call(process.stderr, c, ...r); };
  let outs = [];
  try {
    reply = () => ({ id: "gen-k", model: "anthropic/claude-haiku-5.5", choices: [{ message: { role: "assistant", content: "k" } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.001 } });
    const models = await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`);
    const conv = await m.req("POST", "/api/ai-core/conversations", { connectionId: cid, model: "openrouter/auto" });
    const s = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "k" });
    outs = [models, conv, s, await m.req("GET", "/api/ai-core/conversations/" + conv.conversation.id), await m.req("GET", "/api/ai-core/usage"), await m.req("GET", "/api/ai-core/providers"), await admin.req("GET", "/api/admin/ai-core")];
  } finally { process.stdout.write = orig; process.stderr.write = origE; }
  for (const o of outs) noSecret(o, "response");
  noSecret(lines.join("\n"), "logs");
  for (const t of ["ai_usage_records", "ai_messages", "ai_audit_logs", "ai_connection_models", "ai_conversations"]) noSecret(await db().all(`SELECT * FROM ${t}`), t);
});

test("8 · Plus Pro / memberships untouched: the plan still grants the BYOK hub only; the app pays for nothing", async () => {
  const m = await member("fx_eight");
  const st = await m.req("GET", "/api/ai-core/state"); assert.equal(st.status, 200, st.error); assert.equal(st.plus.active, true);
  const plan = await db().get("SELECT features FROM ai_plans WHERE id IN (SELECT plan_id FROM ai_subscriptions WHERE user_id=$1) LIMIT 1", [m.id]).catch(() => null);
  if (plan && plan.features) { const f = String(plan.features); assert.ok(!/translate|assistant_credit|api_credit/.test(f), "no app-paid AI feature in the plan: " + f); }
  const free = await member("fx_eight_free", false);
  const st2 = await free.req("GET", "/api/ai-core/state"); assert.equal(st2.plus.active, false, "no Plus → no AI use (unchanged)");
  assert.equal(calls.length, 0, "nothing contacted a provider");
});
