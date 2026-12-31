/* v2.191 — AI Core phase 4: image and file INPUT in AI Center chats. ALL MOCK: no real key, no network, no paid request. A fake fetch
 * records what each connector would receive and answers in its documented streaming format. Covered:
 *   1 image upload + send on each of the 8 connectors, in each one's documented wire format; nothing sent before «send»
 *   2 unsupported images: text-only model, unknown model, a format the provider does not document — refused before any provider call,
 *     never moved to another model / provider, the attachment stays unsent
 *   3 PDF upload + extraction (plain, Flate + object streams, Arabic via ToUnicode), text mode in order with labels, native PDF where the
 *     connector AND the model take it (Claude document block, Gemini inlineData, OpenRouter file part + native engine, OpenAI file part)
 *   4 DOCX / XLSX / TXT / CSV / JSON / code extraction      5 large files and caps (bytes, pixels, pages, chars, count, truncation note)
 *   6 corrupted files      7 fake extensions      8 disallowed files (executables, scripts, archives, macros)
 *   9 cross-member access denied (send, preview, delete, /media/)   10 no file content / name in logs
 *  11 no duplicate requests (same requestId, reuse of a sent attachment)   12 old conversations intact, delete removes files, migration 103
 *  13 Plus required, usage logged once, no charge besides the member's own provider */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const { boot } = require("./helpers");
const X = require("./ai-files-fixtures");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = { openai: "sk-proj-" + "o".repeat(40), deepseek: "sk-" + "d".repeat(40), mistral: "m".repeat(40), groq: "gsk_" + "q".repeat(40), xai: "xai-" + "x".repeat(40),
  openrouter: "sk-or-v1-" + "r".repeat(40), gemini: "AIza" + "g".repeat(35), anthropic: "sk-ant-api03-" + "a".repeat(40) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const calls = [];
const sseFrame = (obj, ev) => (ev ? `event: ${ev}\n` : "") + `data: ${typeof obj === "string" ? obj : JSON.stringify(obj)}\n\n`;
const okJson = (j) => new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json" } });
function sse(chunks) { const enc = new TextEncoder(); let i = 0; return new Response(new ReadableStream({ pull(c) { if (i >= chunks.length) c.close(); else c.enqueue(enc.encode(chunks[i++])); } }), { status: 200, headers: { "content-type": "text/event-stream" } }); }
const oai = (t, model) => [sseFrame({ model, choices: [{ index: 0, delta: { content: t } }] }), sseFrame({ model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }), sseFrame({ model, choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }), "data: [DONE]\n\n"];
const anth = (t, model) => [sseFrame({ type: "message_start", message: { model, usage: { input_tokens: 40, output_tokens: 1 } } }, "message_start"), sseFrame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } }, "content_block_delta"), sseFrame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } }, "message_delta"), sseFrame({ type: "message_stop" }, "message_stop")];
const gem = (t, model) => [sseFrame({ candidates: [{ content: { role: "model", parts: [{ text: t }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 2 }, modelVersion: model })];
const MODELS = {
  "https://api.openai.com/v1/models": { data: [{ id: "gpt-6-luna" }] }, "https://api.deepseek.com/models": { data: [{ id: "deepseek-flash" }, { id: "deepseek-v4-pro" }] },
  "https://api.mistral.ai/v1/models": { data: [{ id: "mistral-small-latest", capabilities: { completion_chat: true, vision: true } }] },
  "https://api.groq.com/openai/v1/models": { data: [{ id: "openai/gpt-oss-120b" }] }, "https://api.x.ai/v1/models": { data: [{ id: "grok-4.3" }] },
  "https://openrouter.ai/api/v1/models/user": { data: [
    { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku", architecture: { input_modalities: ["text", "image", "file"], output_modalities: ["text"] }, supported_parameters: [] },
    { id: "meta/textonly", name: "Text only", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, supported_parameters: [] },
    { id: "vendor/vision", name: "Vision", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: [] }] }
};
async function fakeFetch(url, o = {}) {
  const u = String(url), body = o.body ? JSON.parse(o.body) : null;
  if (/\/chat\/completions$|\/messages$|:streamGenerateContent|:generateContent/.test(u)) {
    calls.push({ url: u, body });
    if (u.includes("anthropic.com")) return sse(anth("تم", body.model));
    if (u.includes("googleapis.com")) return sse(gem("تم", "gemini-4-hydrogen"));
    return sse(oai("تم", body.model));
  }
  if (u === "https://openrouter.ai/api/v1/key") return okJson({ data: { limit_remaining: 5, expires_at: null } });
  if (MODELS[u]) return okJson(MODELS[u]);
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/models?")) return okJson({ models: [{ name: "models/gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", supportedGenerationMethods: ["generateContent"] }] });
  if (u.startsWith("https://api.anthropic.com/v1/models")) return okJson({ data: [{ id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", capabilities: { image_input: { supported: true }, pdf_input: { supported: true } }, lifecycle: "active" }], has_more: false });
  return new Response("{}", { status: 404 });
}

let H, admin, n = 0;
const db = () => H.app.ctx.db, core = () => H.app.ctx.aiCore;
async function member(plus = true) {
  H.app.ctx.rl.w.clear();
  const handle = "p4m" + (++n), cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id;
  if (plus) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: handle, days: 30 });
  return cl;
}
const link = async (m, provider) => { const r = await m.req("POST", "/api/ai-core/connections", { provider, key: K[provider] }); assert.equal(r.status, 200, provider + ": " + r.error); await m.req("GET", `/api/ai-core/connections/${r.connection.id}/models?refresh=1`); return r.connection.id; };
const orConn = async (m) => { const cid = await core().connections.insert(m.id, "openrouter", "oauth", K.openrouter, { model: "anthropic/claude-haiku-5.5" }); await m.req("GET", `/api/ai-core/connections/${cid}/models?refresh=1`); return cid; };
const conv = async (m, connectionId, model) => { const r = await m.req("POST", "/api/ai-core/conversations", { connectionId, ...(model ? { model } : {}) }); assert.equal(r.status, 200, r.error); return r.conversation.id; };
const rid = () => "r" + crypto.randomBytes(9).toString("hex");
async function up(m, buf, name, conversationId) {
  const r = await fetch(H.base + `/api/ai-core/attachments?name=${encodeURIComponent(name)}${conversationId ? "&conversationId=" + conversationId : ""}`, { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Cookie: m.cookie, Origin: H.base }, body: buf });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
async function stream(m, cid, body) {
  const r = await fetch(H.base + `/api/ai-core/conversations/${cid}/stream`, { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: m.cookie, Origin: H.base }, body: JSON.stringify(body) });
  if (!/event-stream/.test(r.headers.get("content-type") || "")) return { status: r.status, json: await r.json().catch(() => ({})), events: [] };
  const raw = await r.text(), events = [];
  for (const f of raw.split("\n\n")) { const ev = /^event: (.+)$/m.exec(f)?.[1], d = /^data: (.+)$/m.exec(f)?.[1]; if (ev && d) events.push({ ev, data: JSON.parse(d) }); }
  return { status: r.status, events, last: events.at(-1), raw };
}
const getConv = async (m, c) => (await m.req("GET", "/api/ai-core/conversations/" + c)).conversation;
const userContent = (call) => { // the last user turn as sent, in whatever shape the connector uses
  const b = call.body;
  if (b.contents) return b.contents.at(-1).parts;
  return b.messages.at(-1).content;
};

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test" }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  admin = new H.Client(); const r = await admin.req("POST", "/api/auth/register", { name: "مدير", handle: "p4_admin", password: "secret123" }); admin.id = r.user.id;
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; });

const EIGHT = [
  { id: "openai", model: "gpt-6-luna", shape: "oai" }, { id: "deepseek", model: "deepseek-flash", shape: "oai" }, { id: "mistral", model: "mistral-small-latest", shape: "mistral" },
  { id: "xai", model: "grok-4.3", shape: "oai" }, { id: "openrouter", model: "vendor/vision", shape: "oai" }, { id: "anthropic", model: "claude-haiku-5-5", shape: "anth" },
  { id: "gemini", model: "gemini-4-hydrogen", shape: "gem" }
];

test("1 · image upload + send on each connector, in its documented wire format; nothing goes to the provider before «send»", async () => {
  for (const P of EIGHT) {
    calls.length = 0;
    const m = await member(), cid = P.id === "openrouter" ? await orConn(m) : await link(m, P.id), c = await conv(m, cid, P.model);
    const a = await up(m, X.png(3, 2, { text: "GPS-SECRET-LOCATION" }), "صورة الدرس.png", c);
    assert.equal(a.status, 200, P.id + " upload: " + a.error);
    assert.equal(a.attachment.kind, "image"); assert.equal(a.attachment.type, "png"); assert.equal(a.attachment.width, 3); assert.ok(a.attachment.preview);
    const b = await up(m, X.jpeg(4, 3, { exif: "GPS-SECRET-LOCATION" }), "b.jpg", c); assert.equal(b.status, 200, b.error);
    assert.equal(calls.length, 0, P.id + ": an upload sends nothing to the provider");
    const r = await stream(m, c, { content: "ماذا في الصورتين؟", requestId: rid(), attachments: [a.attachment.id, b.attachment.id] });
    assert.equal(r.status, 200, P.id + " " + JSON.stringify(r.json)); assert.equal(r.last.ev, "done", P.id + " " + JSON.stringify(r.last));
    assert.equal(calls.length, 1, P.id + ": one provider request");
    const call = calls[0], content = userContent(call), json = JSON.stringify(call.body);
    assert.equal(call.body.model || P.model, P.model, P.id + ": the member's model");
    assert.ok(!json.includes("GPS-SECRET-LOCATION"), P.id + ": image metadata (EXIF / text chunks) stripped before sending");
    if (P.shape === "oai") {
      const imgs = content.filter((x) => x.type === "image_url");
      assert.equal(imgs.length, 2); assert.match(imgs[0].image_url.url, /^data:image\/png;base64,/); assert.match(imgs[1].image_url.url, /^data:image\/jpeg;base64,/);
      assert.equal(content.at(-1).text, "ماذا في الصورتين؟", "the member's text after the attachments");
    } else if (P.shape === "mistral") {
      const imgs = content.filter((x) => x.type === "image_url"); assert.equal(imgs.length, 2); assert.equal(typeof imgs[0].image_url, "string", "Mistral: image_url is the data URL string"); assert.match(imgs[0].image_url, /^data:image\/png;base64,/);
    } else if (P.shape === "anth") {
      const imgs = content.filter((x) => x.type === "image"); assert.equal(imgs.length, 2); assert.deepEqual(Object.keys(imgs[0].source).sort(), ["data", "media_type", "type"]); assert.equal(imgs[0].source.type, "base64"); assert.equal(imgs[0].source.media_type, "image/png");
    } else {
      const imgs = content.filter((x) => x.inlineData); assert.equal(imgs.length, 2); assert.equal(imgs[0].inlineData.mimeType, "image/png"); assert.ok(imgs[0].inlineData.data.length > 10);
    }
    const g = await getConv(m, c), um = g.messages.find((x) => x.role === "user");
    assert.deepEqual(um.attachments.map((x) => [x.name, x.type, x.sent]), [["صورة الدرس.png", "png", "image"], ["b.jpg", "jpeg", "image"]], P.id + ": attachments in history, in order");
    const pv = await fetch(H.base + um.attachments[0].preview, { headers: { Cookie: m.cookie } });
    assert.equal(pv.status, 200); assert.equal(pv.headers.get("content-type"), "image/png"); assert.match(pv.headers.get("cache-control"), /private/);
    const bytes = Buffer.from(await pv.arrayBuffer()); assert.ok(!bytes.includes("GPS-SECRET-LOCATION"), "stored copy is stripped too");
    const rows = await db().all("SELECT * FROM ai_usage_records WHERE user_id=$1", [m.id]); assert.equal(rows.length, 1, P.id + ": usage logged once");
  }
  // Groq: its curated models are text-only, so an image is refused there (see test 2); its wire format is the OpenAI one (adapter unit)
  const { toWire } = require("../ai-core/adapters/openai-compatible");
  const w = toWire("groq", [{ role: "user", content: "x", parts: [{ type: "image", mime: "image/png", data: "QQ==" }, { type: "text", text: "x" }] }]);
  assert.deepEqual(w[0].content[0], { type: "image_url", image_url: { url: "data:image/png;base64,QQ==" } });
});

test("2 · unsupported image: text-only model / unknown model / undocumented format → refused before any provider call, no switch", async () => {
  // DeepSeek V4 Pro: «Vision not supported» on its official page
  let m = await member(), cid = await link(m, "deepseek"), c = await conv(m, cid, "deepseek-v4-pro");
  let a = await up(m, X.png(), "a.png", c); assert.equal(a.status, 200);
  let r = await stream(m, c, { content: "صف", requestId: rid(), attachments: [a.attachment.id] });
  assert.equal(r.status, 409); assert.equal(r.json.code, "image_unsupported_model"); assert.match(r.json.error, /لن ننقل رسالتك إلى نموذج آخر/);
  assert.equal(calls.length, 0, "no provider request"); assert.equal((await getConv(m, c)).messages.length, 0, "nothing stored");
  assert.equal((await db().get("SELECT message_id FROM ai_attachments WHERE id=$1", [a.attachment.id])).message_id, null, "still unsent — the member can remove it or pick a model");
  assert.equal((await getConv(m, c)).model, "deepseek-v4-pro", "the conversation's model is unchanged");
  // Groq GPT-OSS: text only
  m = await member(); cid = await link(m, "groq"); c = await conv(m, cid, "openai/gpt-oss-120b"); a = await up(m, X.png(), "a.png", c);
  r = await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.json.code, "image_unsupported_model");
  // OpenRouter text-only model, and WebP on Mistral (its docs do not list WebP)
  m = await member(); cid = await orConn(m); c = await conv(m, cid, "meta/textonly"); a = await up(m, X.png(), "a.png", c);
  r = await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.json.code, "image_unsupported_model");
  m = await member(); cid = await link(m, "mistral"); c = await conv(m, cid, "mistral-small-latest"); a = await up(m, X.webp(), "w.webp", c); assert.equal(a.status, 200, a.error);
  r = await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.json.code, "image_format_unsupported");
  // a model whose capabilities are unknown (listed by the provider, no official facts) → not sent
  m = await member(); cid = await link(m, "xai");
  await db().run("INSERT INTO ai_connection_models(connection_id,user_id,model_key,display_name,available,reason,capabilities,caps_source,context_window,pricing,fetched_at) VALUES($1,$2,'grok-x','grok-x',1,NULL,NULL,NULL,NULL,NULL,$3)", [cid, m.id, new Date().toISOString()]);
  c = (await m.req("POST", "/api/ai-core/conversations", { connectionId: cid })).conversation.id;
  await db().run("UPDATE ai_conversations SET model_key='grok-x' WHERE id=$1", [c]);
  a = await up(m, X.png(), "a.png", c);
  r = await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.json.code, "image_model_unknown", JSON.stringify(r.json));
  assert.equal(calls.length, 0, "never sent anywhere");
  // the plain (non-stream) route refuses the same way and gives the files back
  r = await m.req("POST", `/api/ai-core/conversations/${c}/messages`, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.code, "image_model_unknown");
  assert.equal(calls.length, 0);
});

test("3 · PDF: extraction (plain, Flate + object streams, Arabic ToUnicode), text mode in order, native where connector AND model take it", async () => {
  const m = await member(), cid = await link(m, "deepseek"), c = await conv(m, cid, "deepseek-v4-pro");
  const p1 = await up(m, X.pdf(["Chapter one: cells", "Chapter two: (energy)"], { compress: true, objstm: true }), "lesson.pdf", c);
  assert.equal(p1.status, 200, p1.error); assert.equal(p1.attachment.pages, 2); assert.equal(p1.attachment.text, "ok");
  const p2 = await up(m, X.pdf(["مرحبا بكم في درس الأحياء"], { arabic: true, compress: true }), "عربي.pdf", c); assert.equal(p2.status, 200, p2.error);
  const t = await up(m, Buffer.from("ملاحظة أخيرة"), "notes.txt", c);
  const r = await stream(m, c, { content: "لخّص", requestId: rid(), attachments: [p1.attachment.id, p2.attachment.id, t.attachment.id] });
  assert.equal(r.last.ev, "done", JSON.stringify(r.last));
  const content = userContent(calls[0]), text = content.map((x) => x.text).join("\n");
  assert.ok(!content.some((x) => x.type === "file"), "DeepSeek: no native PDF — extracted text");
  const i1 = text.indexOf("Chapter one: cells"), i2 = text.indexOf("Chapter two: (energy)"), i3 = text.indexOf("مرحبا بكم في درس الأحياء"), i4 = text.indexOf("ملاحظة أخيرة"), i5 = text.indexOf("لخّص");
  assert.ok(i1 > 0 && i1 < i2 && i2 < i3 && i3 < i4 && i4 < i5, "order kept: pages, then files, then the member's text");
  assert.match(text, /\[ملف مرفق 1: lesson\.pdf \(PDF، 2 صفحة\)/); assert.match(text, /\[نهاية الملف\]/);
  const um = (await getConv(m, c)).messages.find((x) => x.role === "user"); assert.deepEqual(um.attachments.map((x) => x.sent), ["text", "text", "text"]);
  // native: Claude document block (its model list states pdf_input), Gemini inlineData (official page: Documents)
  for (const [prov, model, check] of [
    ["anthropic", "claude-haiku-5-5", (ct) => { const d = ct.find((x) => x.type === "document"); assert.equal(d.source.type, "base64"); assert.equal(d.source.media_type, "application/pdf"); }],
    ["gemini", "gemini-4-hydrogen", (ct) => assert.ok(ct.some((x) => x.inlineData && x.inlineData.mimeType === "application/pdf"))]]) {
    calls.length = 0;
    const mm = await member(), cc = await conv(mm, await link(mm, prov), model);
    const p = await up(mm, X.pdf(["scanned?"]), "s.pdf", cc);
    const rr = await stream(mm, cc, { content: "اقرأ", requestId: rid(), attachments: [p.attachment.id] }); assert.equal(rr.last.ev, "done", prov);
    check(userContent(calls[0]));
    assert.equal((await getConv(mm, cc)).messages[0].attachments[0].sent, "native");
  }
  // OpenRouter: a model stating file input gets the file part + the «native» engine (never its paid OCR); a text model gets our text
  calls.length = 0;
  let mm = await member(), cc = await conv(mm, await orConn(mm), "anthropic/claude-haiku-5.5");
  const oc = (await mm.req("GET", "/api/ai-core/connections")).connections[0].id;
  let p = await up(mm, X.pdf(["or native"]), "o.pdf", cc);
  await stream(mm, cc, { content: "x", requestId: rid(), attachments: [p.attachment.id] });
  const f = userContent(calls[0]).find((x) => x.type === "file"); assert.equal(f.file.filename, "o.pdf"); assert.match(f.file.file_data, /^data:application\/pdf;base64,/);
  assert.deepEqual(calls[0].body.plugins, [{ id: "file-parser", pdf: { engine: "native" } }]);
  calls.length = 0; cc = await conv(mm, oc, "meta/textonly"); p = await up(mm, X.pdf(["or text"]), "o2.pdf", cc);
  await stream(mm, cc, { content: "x", requestId: rid(), attachments: [p.attachment.id] });
  assert.ok(!userContent(calls[0]).some((x) => x.type === "file")); assert.equal(calls[0].body.plugins, undefined); assert.match(JSON.stringify(calls[0].body), /or text/);
  // a PDF with no extractable text on a connector that cannot read PDFs natively → clear refusal, nothing sent
  calls.length = 0;
  const blank = X.pdf([""]); mm = await member(); cc = await conv(mm, await link(mm, "deepseek"), "deepseek-v4-pro"); p = await up(mm, blank, "scan.pdf", cc);
  assert.equal(p.status, 200); assert.equal(p.attachment.text, "empty");
  const rr = await stream(mm, cc, { content: "x", requestId: rid(), attachments: [p.attachment.id] }); assert.equal(rr.json.code, "pdf_needs_native"); assert.equal(calls.length, 0);
  // OpenAI wire format for a native PDF (adapter unit — no curated OpenAI model states PDF input, so the app sends text there)
  const { toWire } = require("../ai-core/adapters/openai-compatible");
  assert.deepEqual(toWire("openai", [{ role: "user", content: "q", parts: [{ type: "pdf", name: "a.pdf", data: "QQ==" }] }])[0].content[0], { type: "file", file: { filename: "a.pdf", file_data: "data:application/pdf;base64,QQ==" } });
});

test("4 · DOCX / XLSX / TXT / MD / CSV / JSON / code extraction", async () => {
  const m = await member(), cid = await link(m, "openai"), c = await conv(m, cid, "gpt-6-luna");
  const d = await up(m, X.docx(["الفقرة الأولى", "Second & last"], { table: [["خلية 1", "خلية 2"]] }), "تقرير.docx", c); assert.equal(d.status, 200, d.error);
  const x = await up(m, X.xlsx({ "الدرجات": [["الاسم", "الدرجة"], ["سارة", 98]], B: [["k", 1]] }), "grades.xlsx", c); assert.equal(x.status, 200, x.error);
  const cs = await up(m, Buffer.from("a,b\n1,2\n"), "t.csv", c); assert.equal(cs.status, 200);
  const r = await stream(m, c, { content: "حلّل", requestId: rid(), attachments: [d.attachment.id, x.attachment.id, cs.attachment.id] }); assert.equal(r.last.ev, "done");
  const text = userContent(calls[0]).map((p) => p.text || "").join("\n");
  assert.match(text, /الفقرة الأولى\nSecond & last\nخلية 1\tخلية 2/); assert.match(text, /## الدرجات\nالاسم,الدرجة\nسارة,98/); assert.match(text, /## B\nk,1/); assert.match(text, /a,b\n1,2/);
  for (const [name, body, type] of [["n.md", "# عنوان", "md"], ["d.json", '{"a":[1,2]}', "json"], ["app.py", "print('hi')", "code"], ["s.ts", "const x: number = 1", "code"]]) {
    const a = await up(m, Buffer.from(body), name, c); assert.equal(a.status, 200, name + " " + a.error); assert.equal(a.attachment.type, type, name);
  }
  // the stored row keeps the text only (DOCX / XLSX / text bytes are not kept)
  const row = await db().get("SELECT storage_key, extracted FROM ai_attachments WHERE id=$1", [d.attachment.id]); assert.equal(row.storage_key, null); assert.match(row.extracted, /الفقرة الأولى/);
});

test("5 · limits: bytes, pixels, pages, count per message, text caps with a clear truncation note", async () => {
  const m = await member(), cid = await link(m, "deepseek"), c = await conv(m, cid, "deepseek-flash");
  let r = await up(m, X.jpeg(10, 10, { pad: 5 * 1024 * 1024 }), "big.jpg", c); assert.equal(r.status, 413); assert.equal(r.code, "file_too_large");
  r = await up(m, X.png(9000, 10), "wide.png", c); assert.equal(r.status, 413); assert.equal(r.code, "image_too_big_px");
  r = await up(m, X.pdf(Array.from({ length: 101 }, (_, i) => "p" + i)), "long.pdf", c); assert.equal(r.status, 413); assert.equal(r.code, "pdf_too_many_pages");
  r = await up(m, Buffer.alloc(2 * 1024 * 1024 + 10, 0x61), "huge.txt", c); assert.equal(r.status, 413); assert.equal(r.code, "file_too_large");
  r = await up(m, Buffer.alloc(11 * 1024 * 1024, 0x61), "over.txt", c); assert.equal(r.status, 413, "raw body over the route cap");
  r = await up(m, Buffer.alloc(0), "empty.txt", c); assert.equal(r.code, "file_empty");
  // five images in one message → refused (max 4); four documents → refused (max 3)
  const ids = []; for (let i = 0; i < 5; i++) ids.push((await up(m, X.png(), `i${i}.png`, c)).attachment.id);
  let s = await stream(m, c, { content: "x", requestId: rid(), attachments: ids }); assert.equal(s.json.code, "too_many_images");
  const docs = []; for (let i = 0; i < 4; i++) docs.push((await up(m, Buffer.from("doc " + i), `d${i}.txt`, c)).attachment.id);
  s = await stream(m, c, { content: "x", requestId: rid(), attachments: docs }); assert.equal(s.json.code, "too_many_files");
  assert.equal(calls.length, 0);
  // a long text: capped at 60 000 characters per file, the cut is stated to the model and shown to the member
  const long = Buffer.from("س".repeat(70000)), a = await up(m, long, "long.txt", c); assert.equal(a.status, 200, a.error); assert.equal(a.attachment.truncated, true);
  s = await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(s.last.ev, "done");
  const sent = userContent(calls[0]).map((p) => p.text || "").join("\n"); assert.match(sent, /اقتُطع: أُرسل أول 60000 حرفاً من أصل 70000/); assert.ok(!sent.includes("س".repeat(60001)));
  assert.equal((await getConv(m, c)).messages[0].attachments[0].truncated, true);
  // pending uploads per member are capped (sweep of abandoned uploads runs on each upload)
  const mm = await member(); for (let i = 0; i < 20; i++) assert.equal((await up(mm, Buffer.from("x" + i), `p${i}.txt`)).status, 200);
  r = await up(mm, Buffer.from("x"), "p21.txt"); assert.equal(r.status, 429); assert.equal(r.code, "too_many_pending");
  await db().run("UPDATE ai_attachments SET created_at=$1 WHERE user_id=$2", [new Date(Date.now() - 2 * 864e5).toISOString(), mm.id]);
  r = await up(mm, Buffer.from("fresh"), "fresh.txt"); assert.equal(r.status, 200, "abandoned uploads swept after 24 h");
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_attachments WHERE user_id=$1", [mm.id])).n), 1);
});

test("6–8 · corrupted files, fake extensions, disallowed files", async () => {
  const m = await member(); const c = await conv(m, await link(m, "openai"), "gpt-6-luna");
  const cases = [
    // corrupted
    ["broken.pdf", X.pdf(["x"], { noEof: true }), "file_corrupt"], ["broken.docx", X.docx(["x"]).subarray(0, 60), "file_corrupt"], ["bad.json", Buffer.from("{nope"), "file_corrupt"],
    ["cut.png", X.png().subarray(0, 30), "file_corrupt"], ["locked.pdf", X.pdf(["x"], { encrypt: true }), "file_encrypted"],
    // fake extensions (the bytes decide)
    ["photo.png", Buffer.concat([Buffer.from("MZ"), Buffer.alloc(100)]), "file_blocked"], ["notes.txt", X.pdf(["x"]), "file_mismatch"], ["pic.jpg", X.png(), "file_mismatch"],
    ["sheet.xlsx", X.docx(["x"]), "file_mismatch"], ["doc.pdf", Buffer.from("just text"), "file_mismatch"], ["data.csv", X.png(), "file_mismatch"], ["img.png", Buffer.from("plain text"), "file_mismatch"],
    // disallowed
    ["setup.exe", Buffer.from("MZ\x90\0"), "file_blocked"], ["run.sh", Buffer.from("echo hi"), "file_blocked"], ["x.bat", Buffer.from("del"), "file_blocked"], ["a.ps1", Buffer.from("Get"), "file_blocked"],
    ["elf.txt", Buffer.from("\x7fELF\x02\x01"), "file_blocked"], ["script.txt", Buffer.from("#!/bin/sh\nrm -rf /"), "file_blocked"], ["pack.zip", X.zip({ "a.txt": "x" }), "file_blocked"],
    ["macro.docx", X.docx(["x"], { macro: true }), "file_blocked"], ["anim.gif", Buffer.from("GIF89a\x01\0\x01\0"), "file_unsupported"], ["v.svg", Buffer.from("<svg onload=alert(1)>"), "file_blocked"],
    ["bin.txt", Buffer.from([0x61, 0, 0x62]), "file_binary"], ["latin.txt", Buffer.from([0xe9, 0xe8, 0x41]), "file_encoding"], ["noext", Buffer.from("hello"), "file_unsupported"]
  ];
  for (const [name, buf, code] of cases) { const r = await up(m, buf, name, c); assert.ok(r.status >= 400, name); assert.equal(r.code, code, `${name}: ${r.code}`); assert.ok(r.error, name + " has a message"); }
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_attachments WHERE user_id=$1", [m.id])).n), 0, "nothing refused was stored");
  assert.equal(calls.length, 0);
});

test("9 · another member's attachment: not usable, not viewable, not deletable; /media/aif/… never serves", async () => {
  const a = await member(), b = await member();
  const ca = await conv(a, await link(a, "openai"), "gpt-6-luna"), cb = await conv(b, await link(b, "openai"), "gpt-6-luna");
  const att = (await up(a, X.png(), "private.png", ca)).attachment;
  let r = await stream(b, cb, { content: "x", requestId: rid(), attachments: [att.id] }); assert.equal(r.status, 404); assert.equal(r.json.code, "attachment_not_found");
  r = await b.req("POST", `/api/ai-core/conversations/${cb}/messages`, { content: "x", attachments: [att.id] }); assert.equal(r.status, 404);
  const pv = await fetch(H.base + att.preview, { headers: { Cookie: b.cookie } }); assert.equal(pv.status, 404);
  const anon = await fetch(H.base + att.preview); assert.equal(anon.status, 401);
  r = await b.req("DELETE", "/api/ai-core/attachments/" + att.id); assert.equal(r.status, 404);
  // an attachment uploaded for one conversation cannot be sent in another of the same member's conversations either
  const ca2 = await conv(a, (await a.req("GET", "/api/ai-core/connections")).connections[0].id, "gpt-6-luna");
  r = await stream(a, ca2, { content: "x", requestId: rid(), attachments: [att.id] }); assert.equal(r.status, 404);
  const key = (await db().get("SELECT storage_key FROM ai_attachments WHERE id=$1", [att.id])).storage_key; assert.match(key, /^aif\//);
  for (const p of ["/media/" + key, "/media/" + key.replace("/", "%2F"), "/media/" + key.split("/")[1]]) { const x = await fetch(H.base + p, { headers: { Cookie: a.cookie } }); assert.ok([403, 404].includes(x.status), p + " → " + x.status); }
  // upload needs a signed-in member with Plus
  const anonUp = await fetch(H.base + "/api/ai-core/attachments?name=a.png", { method: "POST", headers: { "X-Requested-With": "mujtama" }, body: X.png() }); assert.equal(anonUp.status, 401);
  const np = await member(false); r = await up(np, X.png(), "a.png"); assert.equal(r.status, 402); assert.equal(r.code, "plus_required");
  // the owner can remove it before sending
  r = await a.req("DELETE", "/api/ai-core/attachments/" + att.id); assert.equal(r.status, 200);
  assert.equal(await db().get("SELECT id FROM ai_attachments WHERE id=$1", [att.id]), undefined);
  assert.equal(await H.app.ctx.storage.get(key), null, "its bytes are gone");
});

test("10 · no file content and no file name reaches the logs", async () => {
  const L = require("../lib/log").log, seen = [], orig = {};
  const tap = (o, k) => { orig[k + (o === console ? "c" : "l")] = o[k]; o[k] = (...a) => { seen.push(a.map((x) => { try { return typeof x === "string" ? x : JSON.stringify(x); } catch { return String(x); } }).join(" ")); }; };
  for (const k of ["log", "info", "warn", "error", "debug"]) { if (typeof console[k] === "function") tap(console, k); if (L && typeof L[k] === "function") tap(L, k); }
  const ow = process.stdout.write.bind(process.stdout), ew = process.stderr.write.bind(process.stderr);
  process.stdout.write = (s, ...r) => { seen.push(String(s)); return ow(s, ...r); }; process.stderr.write = (s, ...r) => { seen.push(String(s)); return ew(s, ...r); };
  try {
    const m = await member(), c = await conv(m, await link(m, "deepseek"), "deepseek-flash");
    const a = await up(m, Buffer.from("SECRET-FILE-CONTENT-7731"), "SECRET-NAME-7731.txt", c);
    const p = await up(m, X.pdf(["SECRET-PDF-TEXT-7731"]), "x.pdf", c);
    await up(m, Buffer.from("SECRET-BAD-7731 {"), "SECRET-BAD-7731.json", c);
    await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id, p.attachment.id] });
  } finally {
    process.stdout.write = ow; process.stderr.write = ew;
    for (const k of ["log", "info", "warn", "error", "debug"]) { if (orig[k + "c"]) console[k] = orig[k + "c"]; if (orig[k + "l"]) L[k] = orig[k + "l"]; }
  }
  assert.ok(!seen.join("\n").includes("7731"), "nothing of the files in any log line");
});

test("11 · no duplicate requests: the same requestId replays; a sent attachment cannot go with another message", async () => {
  const m = await member(), c = await conv(m, await link(m, "anthropic"), "claude-haiku-5-5");
  const a = await up(m, X.png(), "a.png", c), id = rid();
  const [r1, r2] = await Promise.all([stream(m, c, { content: "x", requestId: id, attachments: [a.attachment.id] }), stream(m, c, { content: "x", requestId: id, attachments: [a.attachment.id] })]);
  assert.ok([r1, r2].every((r) => r.status === 200 || r.json?.code === "busy"), JSON.stringify([r1.json, r2.json]));
  await sleep(30);
  const again = await stream(m, c, { content: "x", requestId: id, attachments: [a.attachment.id] }); assert.equal(again.last.ev, "done"); assert.equal(again.last.data.reply.replayed, true);
  assert.equal(calls.length, 1, "one provider request for one tap");
  assert.equal((await db().all("SELECT * FROM ai_usage_records WHERE user_id=$1", [m.id])).length, 1, "usage once");
  const r = await stream(m, c, { content: "y", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.status, 409); assert.equal(r.json.code, "attachment_used");
  r.json && assert.equal(calls.length, 1);
  // two sends racing for one unsent attachment in two conversations → only one gets it
  const c2 = await conv(m, (await m.req("GET", "/api/ai-core/connections")).connections[0].id, "claude-haiku-5-5");
  const b = (await up(m, X.png(), "b.png")).attachment; calls.length = 0;
  const [s1, s2] = await Promise.all([stream(m, c, { content: "1", requestId: rid(), attachments: [b.id] }), stream(m, c2, { content: "2", requestId: rid(), attachments: [b.id] })]);
  const ok = [s1, s2].filter((s) => s.last?.ev === "done").length; assert.equal(ok, 1, "exactly one send carried it");
  assert.equal(calls.length, 1, "the other was stopped before the provider");
});

test("12 · old conversations intact; deleting a conversation removes its files; migration 103 down/up", async () => {
  const m = await member(), c = await conv(m, await link(m, "openai"), "gpt-6-luna");
  let r = await stream(m, c, { content: "نص فقط", requestId: rid() }); assert.equal(r.last.ev, "done");
  const g = await getConv(m, c); assert.equal(g.messages.length, 2); assert.ok(g.messages.every((x) => x.attachments === undefined), "a text-only turn looks exactly as before");
  assert.equal(userContent(calls[0]), "نص فقط", "a text-only turn is sent as a plain string, as before");
  const a = await up(m, X.png(), "a.png", c); r = await stream(m, c, { content: "و هذه", requestId: rid(), attachments: [a.attachment.id] }); assert.equal(r.last.ev, "done");
  // the next turn mentions the earlier file by name but does not resend it
  calls.length = 0; r = await stream(m, c, { content: "تابع", requestId: rid() });
  const hist = JSON.stringify(calls[0].body.messages); assert.match(hist, /أرفق العضو مع هذه الرسالة سابقاً: a\.png/); assert.ok(!/image_url|base64/.test(hist), "earlier images are not sent again");
  const key = (await db().get("SELECT storage_key FROM ai_attachments WHERE id=$1", [a.attachment.id])).storage_key;
  assert.equal((await m.req("DELETE", "/api/ai-core/conversations/" + c)).status, 200);
  assert.equal(await db().get("SELECT id FROM ai_attachments WHERE id=$1", [a.attachment.id]), undefined); assert.equal(await H.app.ctx.storage.get(key), null);
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '103_ai_core_phase4' ORDER BY id")).map((x) => x.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "103_ai_core_phase4"]);
  const has = async () => db().dialect === "postgres" ? !!(await db().get("SELECT 1 AS x FROM information_schema.tables WHERE table_schema=current_schema() AND table_name='ai_attachments'")) : !!(await db().get("SELECT 1 AS x FROM sqlite_master WHERE name='ai_attachments'"));
  assert.equal(await has(), false); assert.ok(Number((await db().get("SELECT COUNT(*) AS n FROM ai_messages")).n) > 0, "messages untouched");
  assert.deepEqual(await mig.up(db()), ["103_ai_core_phase4", ...later]); assert.equal(await has(), true);
});

test("13 · capability layer and costs: statuses are honest; files cost nothing in Pi / MJT; the member's provider bills its own tokens", async () => {
  const m = await member();
  const r = await m.req("GET", "/api/ai-core/capabilities"); const by = Object.fromEntries(r.connectors.map((x) => [x.provider, x.features]));
  for (const id of ["openai", "anthropic", "gemini", "openrouter"]) { assert.equal(by[id].image_input.status, "supported"); assert.equal(by[id].file_input.status, "supported"); }
  for (const id of ["deepseek", "mistral", "groq", "xai"]) { assert.equal(by[id].image_input.status, "supported"); assert.equal(by[id].file_input.status, "partial", id + ": extracted text only"); }
  assert.ok(Object.values(by.chatgpt).every((x) => x.status === "unsupported"));
  for (const k of ["audio_input", "video_input", "audio_generation", "video_generation"]) assert.ok(["later", "unsupported"].includes(by.openai[k].status), "out of scope stays not claimed: " + k);
  assert.equal(by.openai.image_generation.status, "supported", "v2.233: OpenAI Images API («خلفية من وصفك»)");
  // per model: Groq text-only → image «unsupported»; OpenRouter vision model without file → file «partial»
  const g = await m.req("GET", `/api/ai-core/connections/${await link(m, "groq")}/capabilities?model=openai/gpt-oss-120b`); assert.equal(g.features.image_input.effective, "unsupported");
  const o = await m.req("GET", `/api/ai-core/connections/${await orConn(m)}/capabilities?model=vendor/vision`); assert.equal(o.features.image_input.effective, "supported"); assert.equal(o.features.file_input.effective, "partial");
  // no Pi / MJT movement for any of this; the usage row carries only what the provider reported (no invented price)
  const c = await conv(m, (await m.req("GET", "/api/ai-core/connections")).connections[0].id, "openai/gpt-oss-120b");
  const before = await db().get("SELECT COUNT(*) AS n FROM ai_payments").catch(() => ({ n: 0 }));
  const a = await up(m, X.pdf(["cost test"]), "c.pdf", c); await stream(m, c, { content: "x", requestId: rid(), attachments: [a.attachment.id] });
  const after = await db().get("SELECT COUNT(*) AS n FROM ai_payments").catch(() => ({ n: 0 })); assert.equal(Number(after.n), Number(before.n), "no payment created");
  const u = await db().get("SELECT * FROM ai_usage_records WHERE user_id=$1 ORDER BY created_at DESC", [m.id]); assert.equal(u.reported_cost, null, "no cost invented");
});
