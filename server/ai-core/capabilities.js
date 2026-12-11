/* AI Core — unified capability layer (v2.190, phase 3). Three things are kept APART, because they are not the same:
 *   1. connector — what Mujtama+'s own connector to this provider actually does TODAY (implemented + tested), per feature:
 *        supported    implemented in Mujtama+ and tested (mock HTTP of the provider's documented wire format; no real key yet)
 *        partial      implemented in a limited form (the note says what is missing)
 *        later        the provider offers it (or may — not verified yet) but Mujtama+ does not implement it yet (later phase)
 *        unsupported  not offered by the provider's API per its official docs, or the provider cannot be linked at all
 *   2. model — what ONE model advertises (the provider's own model list, else the verified page in models-curated.js); null = unknown
 *   3. effective — what the member can use now in Mujtama+ with that connection + model = the connector's status, lowered to
 *      «unsupported» when the model says it cannot. A model advertising a feature NEVER makes it «supported» if the connector
 *      does not implement it (e.g. a model with image input on a text-only connector stays «later»).
 * Nothing here is shown as working before it is implemented and tested. Facts about provider offerings cite docs/AI-PROVIDERS.md. */
"use strict";
const FEATURES = ["text_chat", "streaming", "structured_json", "tool_calling", "image_input", "file_input", "audio_input", "video_input", "image_generation", "audio_generation", "video_generation"];
const LABEL = {
  text_chat: ["محادثة نصية", "Text chat"], streaming: ["بث الرد أثناء كتابته", "Streaming"], structured_json: ["إخراج JSON منظّم", "Structured JSON"],
  tool_calling: ["استدعاء الأدوات", "Tool calling"], image_input: ["إدخال صورة", "Image input"], file_input: ["إدخال ملف/PDF", "File / PDF input"],
  audio_input: ["إدخال صوت", "Audio input"], video_input: ["إدخال فيديو", "Video input"], image_generation: ["توليد صور", "Image generation"],
  audio_generation: ["توليد صوت", "Audio generation"], video_generation: ["توليد فيديو", "Video generation"]
};
const STATUS = {
  supported: ["مدعوم (مُنفّذ ومختبر بمحاكاة)", "Supported (implemented, mock-tested)"], partial: ["جزئي", "Partial"],
  later: ["يحتاج عملاً لاحقاً", "Needs later work"], unsupported: ["غير مدعوم", "Not supported"]
};
const N = (ar, en) => [ar, en];
const LATER = N("لم يُنفّذ في مجتمع بلس بعد — خارج نطاق المرحلة الثالثة.", "Not implemented in Mujtama+ yet — outside phase 3.");
const LATER_UNVERIFIED = N("لم يُنفّذ بعد، ولم نتحقق بعد من إتاحته لدى المزوّد.", "Not implemented yet; availability at the provider not verified yet.");
const TEXT_OUT_ONLY = N("المزوّد يخرج نصاً فقط حسب وثائقه الرسمية.", "The provider outputs text only per its official docs.");
const JSON_MODE = N("وضع JSON (كائن JSON صالح) بلا مخطط، تستخدمه أدوات التطبيق على الخادم فقط — ليس في المحادثة.", "JSON mode (a valid JSON object), no schema; used by the app's server-side tools only — not in chat.");
const STREAM_OK = N("الرد يُبث أثناء كتابته؛ الإيقاف يقطع الطلب لدى المزوّد.", "The reply streams as it is written; stop aborts the request at the provider.");

/* per provider: features that differ from the default «later» (connector side). Streaming and text chat are filled from the adapter. */
const MATRIX = {
  openai: { structured_json: ["partial", JSON_MODE] },
  deepseek: { structured_json: ["partial", JSON_MODE], image_generation: ["unsupported", TEXT_OUT_ONLY], audio_generation: ["unsupported", TEXT_OUT_ONLY], video_generation: ["unsupported", TEXT_OUT_ONLY], audio_input: ["later", LATER_UNVERIFIED], video_input: ["later", LATER_UNVERIFIED], file_input: ["later", LATER_UNVERIFIED] },
  mistral: { structured_json: ["partial", JSON_MODE], video_generation: ["later", LATER_UNVERIFIED], image_generation: ["later", LATER_UNVERIFIED], audio_generation: ["later", LATER_UNVERIFIED] },
  groq: { structured_json: ["partial", JSON_MODE], image_generation: ["later", LATER_UNVERIFIED], video_generation: ["later", LATER_UNVERIFIED] },
  xai: { structured_json: ["partial", JSON_MODE], audio_input: ["later", LATER_UNVERIFIED], audio_generation: ["later", LATER_UNVERIFIED] },
  openrouter: { structured_json: ["partial", N("وضع JSON بلا مخطط، يعتمد على النموذج الذي يوجّه إليه OpenRouter؛ لأدوات التطبيق فقط.", "JSON mode without schema, depends on the model OpenRouter routes to; app tools only.")] },
  gemini: { structured_json: ["partial", N("responseMimeType=application/json بلا مخطط؛ لأدوات التطبيق فقط.", "responseMimeType=application/json without a schema; app tools only.")] },
  anthropic: { structured_json: ["later", N("موصل Claude الأصلي لا يرسل طلب JSON بعد (يُتجاهل).", "The native Claude connector does not send a JSON request yet (ignored).")],
    image_generation: ["unsupported", TEXT_OUT_ONLY], audio_generation: ["unsupported", TEXT_OUT_ONLY], video_generation: ["unsupported", TEXT_OUT_ONLY],
    audio_input: ["unsupported", N("مدخلات Claude الحالية نص وصورة (وPDF) حسب وثائقه.", "Current Claude inputs are text and image (and PDF) per its docs.")], video_input: ["unsupported", N("مدخلات Claude الحالية نص وصورة (وPDF) حسب وثائقه.", "Current Claude inputs are text and image (and PDF) per its docs.")] }
};
/** model-advertised capability (true / false / null = unknown) from { in, out, features } */
function fromModel(caps) {
  if (!caps) return Object.fromEntries(FEATURES.map((f) => [f, null]));
  const i = caps.in || [], o = caps.out || [], x = caps.features || [];
  return { text_chat: o.includes("text"), streaming: null, structured_json: x.includes("json"), tool_calling: x.includes("tools"), image_input: i.includes("image"), file_input: i.includes("pdf"),
    audio_input: i.includes("audio"), video_input: i.includes("video"), image_generation: o.includes("image"), audio_generation: o.includes("audio"), video_generation: o.includes("video") };
}

module.exports = function createCapabilities({ registry }) {
  /** what an adapter can do, read from the adapter itself (an instance with a dummy key — no network call) */
  function adapterFeatures(providerId) {
    try { const a = registry.adapter(providerId, "capability-probe-no-network"); return { chat: typeof a.chat === "function", stream: typeof a.chatStream === "function" }; }
    catch { return { chat: false, stream: false }; }
  }
  function connector(providerId) {
    const def = registry.def(providerId); if (!def) return null;
    const out = {};
    if (def.unsupported || def.auth === "oauth_pending") {
      for (const f of FEATURES) out[f] = { status: "unsupported", note: N("لا يمكن ربط هذا المزوّد (الاشتراك لا يشمل API).", "This provider cannot be linked (the plan has no API access).") };
      return { provider: def.id, name: def.name, adapter: def.adapter || "openai_compatible", realTested: false, features: out };
    }
    const a = adapterFeatures(def.id), m = MATRIX[def.id] || {};
    for (const f of FEATURES) {
      if (f === "text_chat") { out[f] = a.chat ? { status: "supported", note: N("نص إلى نص على اتصالك أنت.", "Text in, text out on your own connection.") } : { status: "later", note: LATER }; continue; }
      if (f === "streaming") { out[f] = a.stream ? { status: "supported", note: STREAM_OK } : { status: "unsupported", note: N("هذا الموصل يرد دفعة واحدة؛ يظهر الرد كاملاً عند انتهائه (نفس المزوّد والنموذج).", "This connector answers in one piece; the reply appears when complete (same provider and model).") }; continue; }
      const [status, note] = m[f] || ["later", LATER];
      out[f] = { status, note };
    }
    return { provider: def.id, name: def.name, adapter: def.adapter || "openai_compatible", realTested: !!def.realTested, features: out };
  }
  const all = () => registry.ids().map(connector).filter(Boolean);
  /** one connection + model: connector status, model claim, effective status */
  function combine(providerId, modelCaps, capsSource) {
    const c = connector(providerId); if (!c) return null;
    const mc = fromModel(modelCaps), features = {};
    for (const f of FEATURES) {
      const cs = c.features[f].status, mv = mc[f];
      const effective = cs === "supported" || cs === "partial" ? (mv === false ? "unsupported" : cs) : cs;
      features[f] = { connector: cs, model: mv, effective, note: c.features[f].note };
    }
    return { provider: c.provider, adapter: c.adapter, realTested: c.realTested, modelCapsSource: modelCaps ? capsSource || null : null, features };
  }
  return { FEATURES, LABEL, STATUS, connector, all, combine, fromModel };
};
module.exports.FEATURES = FEATURES;
