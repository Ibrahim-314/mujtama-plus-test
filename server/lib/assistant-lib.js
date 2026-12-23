/* AI assistant helpers (phase 42) — pure, no DB: the writing modes, prompts and the transparency text.
 * v2.188: the app-key provider (createProvider / openaiProvider, ASSISTANT_* / OPENAI_* env) and the embedding / vector helpers were
 * removed — every AI call now goes through the AI Core (server/ai-core) on the member's own connection. */

const NOT_ON = "اربط حسابك لدى مزوّد ذكاء من مركز الذكاء لتستخدم المساعد";
const LABEL = "مقترح من المساعد الذكي";
const MODES = {
  rephrase: "أعد صياغة النص بأسلوب مختلف مع الحفاظ على المعنى نفسه تماماً.",
  improve: "حسّن النص: صحّح الإملاء والنحو ووضّح العبارات دون إضافة معلومات جديدة.",
  shorter: "اختصر النص مع الحفاظ على فكرته الأساسية.",
  polite: "اجعل النص أكثر لطفاً وتهذيباً واحتراماً دون تغيير مضمونه."
};

/* ---------- prompts ---------- */
const SAFE = "لا تضف أي معلومات أو أرقام أو أسماء غير موجودة في النص. أجب بلغة النص الأصلي.";
function writePrompt(mode, text) {
  return [{ role: "system", content: `أنت مساعد كتابة في شبكة اجتماعية. ${MODES[mode]} ${SAFE} أعد النص الناتج فقط دون شرح.` }, { role: "user", content: text }];
}
function repliesPrompt(context, draft) {
  return [{ role: "system", content: 'اقترح ثلاثة ردود قصيرة ومهذبة ومحترمة على المحتوى التالي، بلغته. لا إساءة ولا ادعاءات. أعد JSON فقط بالشكل {"replies":["…","…","…"]}.' },
    { role: "user", content: `المحتوى:\n${context}${draft ? `\n\nمسودة المستخدم (يمكن تحسينها):\n${draft}` : ""}` }];
}
function askPrompt(question, sources) {
  return [{ role: "system", content: "أجب عن السؤال فقط مما ورد في المقاطع المرقّمة من محتوى المجتمع العام، دون أي معلومة أو رقم أو اسم غير موجود فيها. " +
    'أعد JSON فقط بالشكل {"points":[{"text":"…","cites":["s1"]}]} بحد أقصى 4 نقاط قصيرة بلغة السؤال، وكل نقطة تذكر معرّفات المقاطع التي تستند إليها. إن لم تكفِ المقاطع فأعد points فارغة.' },
  { role: "user", content: `السؤال: ${question}\n\n${sources.map((s) => `[${s.id}] ${s.text}`).join("\n")}` }];
}
function parseJson(t) {
  const s = String(t || ""); const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}
function cleanReplies(text) {
  const j = parseJson(text);
  const list = Array.isArray(j?.replies) ? j.replies : String(text || "").split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""));
  return [...new Set(list.filter((x) => typeof x === "string").map((x) => x.trim().slice(0, 280)).filter(Boolean))].slice(0, 3);
}

/* ---------- transparency: what the assistant sees ---------- */
const TRANSPARENCY = {
  title: "ما الذي يراه المساعد؟",
  actions: [
    { key: "write", label: "إعادة الصياغة والتحسين", sends: ["النص الذي كتبته في المحرر فقط، عند ضغطك على الزر"] },
    { key: "replies", label: "اقتراح ردود مهذبة", sends: ["نص المنشور أو التعليق العام الذي ترد عليه", "مسودتك إن كتبت شيئاً"] },
    { key: "ask", label: "اسأل المجتمع", sends: ["سؤالك", "مقتطفات من منشورات وتعليقات عامة ذات صلة (حتى 6) تظهر لك مع روابطها"] },
    { key: "search", label: "البحث في المحتوى العام", sends: ["لا شيء — البحث يجري داخل مجتمع بلس بالكلمات دون أي مزوّد ذكاء"] }
  ],
  never: ["الرسائل الخاصة والمحادثات المشفّرة طرفياً — لا تُرسل أبداً", "المنشورات غير العامة أو المدفوعة أو منشورات المجتمعات الخاصة",
    "اسمك وبريدك ورقمك وموقعك وأي بيانات من حسابك"],
  storage: "لا نخزّن ما ترسله ولا ردود المساعد في هذه الأدوات؛ نسجّل فقط عدد الطلبات على اتصالك.",
  control: "المساعد لا ينشر شيئاً بنفسه: أنت تختار استخدام المقترح أو تجاهله.",
  billing: "كل طلب يذهب إلى حسابك أنت لدى المزوّد الذي ربطته ويُحتسب عليه مباشرة؛ مجتمع بلس لا يدفع عنك ولا يبيع رصيداً."
};

module.exports = { NOT_ON, LABEL, MODES, TRANSPARENCY, writePrompt, repliesPrompt, askPrompt, parseJson, cleanReplies };
