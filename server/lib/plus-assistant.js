/* v2.187 «مساعد بلس» — pure helpers (no DB): the Arabic-first system prompt (Saudi dialect, replies in the user's language),
 * the app map (real in-app routes the assistant may point to), keyword scoring, the chat / page-tool prompts and the reply
 * cleaner. Links are NEVER taken from the model: every link the client shows comes from a retrieved item (`href` built here
 * from an id the server read) or from APP_MAP. The model's text is stripped of URLs, markdown links and #/ routes. */
"use strict";
const AR = require("./arabic");

const NAME = "مساعد بلس";
const LABEL = "مقترح من مساعد بلس";
const NOT_ON = "مساعد بلس غير مفعّل بعد";

/** fixed, real routes of the app (each one exists in the client router); matched by keywords, cited like any other source */
const APP_MAP = [
  { id: "jobs", title: "العمل والوظائف", en: "Jobs & work", href: "#/jobs", text: "لوحة الوظائف والعمل الحر: تصفّح الفرص وقدّم بملفك المهني، وأنشئ إعلاناً من «أضف فرصة».", kw: "وظيفه وظايف وظائف شغل دوام عمل حر توظيف فرصه فرص تقديم سيره ذاتيه job jobs work hiring freelance career cv" },
  { id: "courses", title: "الدورات والمكتبة", en: "Courses", href: "#/courses", text: "الدورات: دروس مرتبة واختبارات قصيرة وشهادة إتمام، وتتابع تقدّمك من «تعلّمي».", kw: "دوره دورات درس دروس تعلم اتعلم كورس كورسات شهاده اختبار course courses lesson learn study" },
  { id: "communities", title: "المجتمعات", en: "Communities", href: "#/communities", text: "المجتمعات: انضم لمجتمعات تهمك أو أنشئ مجتمعك وشارك فيه.", kw: "مجتمع مجتمعات قروب قروبات جروب مجموعه مجموعات community communities group groups" },
  { id: "explore", title: "استكشف", en: "Explore", href: "#/explore", text: "استكشف: الرائج والمواضيع وفعاليات الرواد ومركز الأمان.", kw: "استكشف اكتشف رائج ترند مواضيع explore trending discover" },
  { id: "search", title: "البحث", en: "Search", href: "#/search", text: "البحث في المنشورات والأشخاص والمجتمعات والوسوم.", kw: "بحث ابحث دور search find" },
  { id: "messages", title: "الرسائل", en: "Messages", href: "#/messages", text: "الرسائل الخاصة والمجموعات، والمحادثات المشفّرة طرفياً لا يقرؤها المساعد أبداً.", kw: "رساله رسائل محادثه محادثات شات خاص message messages chat dm" },
  { id: "membership", title: "عضوية Plus", en: "Plus membership", href: "#/membership", text: "صفحة العضوية: مزايا Plus وحالة كل ميزة الحقيقية (شغّالة أو قريباً).", kw: "اشتراك اشترك بلس plus عضويه مميزات باقه subscription membership premium" },
  { id: "aihub", title: "مركز الذكاء", en: "AI Hub", href: "#/aihub", text: "مركز الذكاء: اربط حسابك الخاص لمزوّد ذكاء أو استخدم الحصة المجانية اليومية.", kw: "ذكاء اصطناعي مركز الذكاء ربط حساب مفتاح نموذج ai hub openai model" },
  { id: "settings", title: "الإعدادات", en: "Settings", href: "#/settings", text: "الإعدادات: الحساب واللغة والمظهر والخصوصية والإشعارات.", kw: "اعدادات الاعدادات اعداد لغه مظهر ثيم داكن خصوصيه حساب settings language theme dark privacy account" },
  { id: "notifications", title: "الإشعارات", en: "Notifications", href: "#/notifications", text: "الإشعارات وإعداداتها وأوقات الهدوء.", kw: "اشعار اشعارات تنبيه تنبيهات notification notifications alerts" },
  { id: "studio", title: "استوديو المنشئ", en: "Creator studio", href: "#/studio", text: "استوديو المنشئ: المسودات والمنشورات المجدولة والتحليلات وأدوات الذكاء للمنشئين.", kw: "استوديو منشئ محتوى صانع جدوله مسوده تحليلات studio creator analytics drafts schedule" },
  { id: "security", title: "الأمان", en: "Security", href: "#/security", text: "الأمان: الدخول والأجهزة والتحقق بخطوتين والحظر.", kw: "امان امن حمايه كلمه السر باسورد تحقق خطوتين اختراق security password 2fa login" },
  { id: "help", title: "المساعدة", en: "Help", href: "#/help", text: "مركز المساعدة والأمان: شروحات وإجابات سريعة وتواصل مع الدعم.", kw: "مساعده دعم مشكله بلاغ help support problem report faq" },
  { id: "wallet", title: "المحفظة", en: "Wallet", href: "#/wallet", text: "المحفظة: مدفوعات Pi غير مفعّلة بعد.", kw: "محفظه باي pi wallet دفع payment" }
];

/** Saudi / Gulf dialect (normalised forms, lib/arabic): fillers the shared query stop-list does not drop, and synonyms ADDED to the
 * query so «كورس» also finds «دورة», «قروب» an «مجتمع», «شغل» a «عمل» / «وظيفة» */
const FILLER = new Set(["دورلي", "عطني", "اعطني", "ابيك", "تكفي", "وشلون", "يعطيك", "العافيه", "زين", "ابحث", "دور", "ودك", "حاب", "ابغاك", "لي", "عندكم", "عندك"]);
const SYN = { كورس: ["دوره"], كورسات: ["دورات", "دوره"], قروب: ["مجتمع"], قروبات: ["مجتمعات", "مجتمع"], جروب: ["مجتمع"], شغل: ["عمل", "وظيفه"], شغله: ["عمل", "وظيفه"], دوام: ["وظيفه"], وظايف: ["وظيفه"], وظيفه: ["وظايف"], تعلم: ["دوره"], job: ["وظيفه"], jobs: ["وظايف"], course: ["دوره"], courses: ["دورات"] };

const toks = (s) => { const base = AR.queryTokens(String(s || "")).filter((w) => w.length > 1 && !FILLER.has(w)); return [...new Set(base.flatMap((w) => [w, ...(SYN[w] || [])]))]; };
/** how many query tokens a text shares (exact or common prefix for longer words) */
function score(qt, text) {
  if (!qt.length) return 0;
  const set = new Set(AR.tokens(String(text || ""), { keepStop: true })); let n = 0;
  for (const w of qt) if (set.has(w) || [...set].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x)))) n++;
  return n;
}
function appPages(q, k = 2) {
  const qt = toks(q);
  return APP_MAP.map((p) => ({ p, n: score(qt, p.kw + " " + p.title) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, k).map((x) => x.p);
}

const LANG = (s, fallback = "ar") => { const t = String(s || ""); if (/[\u0600-\u06FF]/.test(t)) return "ar"; if (/[a-z]/i.test(t)) return "en"; return fallback === "en" ? "en" : "ar"; };

const SYSTEM = [
  `أنت «${NAME}»، المساعد الذكي داخل تطبيق «مجتمع بلس» (شبكة اجتماعية عربية فيها منشورات ومجتمعات ووظائف ودورات ورسائل).`,
  "تفهم العربية الفصحى واللهجة السعودية والخليجية (مثل: وش، ايش، ابغى، ابي، ودّي، وين، ليش، كذا، مرّة، زين، تكفى، عطني، دوّر لي، وش رايك) وتفهم الإنجليزية.",
  "رد دائماً بلغة آخر رسالة من المستخدم: إن كتب بالعربية (فصحى أو عامية) فرد بعربية واضحة ودودة قريبة من أسلوبه دون مبالغة في العامية، وإن كتب بالإنجليزية فرد بالإنجليزية.",
  "عن محتوى التطبيق (منشورات، مجتمعات، وظائف، دورات، صفحات التطبيق) اعتمد فقط على «نتائج البحث في التطبيق» المرقّمة [s1] [s2]… واذكر رقم النتيجة بين قوسين بعد المعلومة مثل [s1].",
  "لا تخترع منشورات ولا وظائف ولا دورات ولا مجتمعات ولا أسماء ولا أرقام ولا أسعار. لا تكتب أي رابط أو عنوان URL أو مسار يبدأ بـ #/ — الروابط تظهر للمستخدم تلقائياً من النتائج.",
  "إن لم تجد في النتائج ما يجيب فقل ذلك بصراحة واقترح عبارة بحث أخرى أو القسم المناسب من التطبيق. مدفوعات Pi غير مفعّلة بعد في التطبيق.",
  "كن مختصراً وعملياً (حتى ٦ أسطر)، ولا تقدّم نصائح طبية أو قانونية أو مالية قاطعة، ولا تطلب بيانات شخصية.",
  'أعد JSON فقط بالشكل {"reply":"…","cites":["s1"]} حيث cites أرقام النتائج التي استندت إليها (أو قائمة فارغة).'
].join("\n");

const KIND_AR = { post: "منشور", comment: "تعليق", community: "مجتمع", job: "وظيفة", course: "دورة", page: "صفحة في التطبيق" };

/** @param {{role:string,content:string}[]} history oldest → newest, last one is the user's @param {{id:string,kind:string,title?:string,text:string}[]} sources */
function chatPrompt(history, sources, lang) {
  const last = history[history.length - 1];
  const ctx = sources.length
    ? "نتائج البحث في التطبيق:\n" + sources.map((s) => `[${s.id}] (${KIND_AR[s.kind] || s.kind}) ${s.title ? s.title + " — " : ""}${String(s.text || "").replace(/\s+/g, " ").slice(0, 600)}`).join("\n")
    : "نتائج البحث في التطبيق: لا شيء مطابق.";
  return [{ role: "system", content: SYSTEM + (lang === "en" ? "\nThe user writes in English: reply in English." : "") },
    ...history.slice(0, -1),
    { role: "user", content: `${last.content}\n\n---\n${ctx}` }];
}

/** page tools (✨ sheet): summarize / explain a post, job summary + fit tips, course or lesson explanation + a short quiz */
const TOOLS = {
  summarize: { max: 450, ask: (t, lang) => `لخّص المحتوى التالي في ٣ نقاط قصيرة واضحة ${lang === "en" ? "بالإنجليزية" : "بلغة المحتوى"}، دون إضافة أي معلومة غير موجودة فيه. أعد النص فقط.\n\n"""${t}"""` },
  explain: { max: 600, ask: (t, lang) => `اشرح المحتوى التالي ببساطة لقارئ غير متخصص ${lang === "en" ? "بالإنجليزية" : "بالعربية الواضحة"}: الفكرة الأساسية ثم المصطلحات الصعبة إن وجدت. لا تضف ادعاءات أو أرقاماً غير موجودة. أعد النص فقط.\n\n"""${t}"""` },
  fit: { max: 600, ask: (t, lang) => `هذه فرصة عمل منشورة في التطبيق. اكتب ${lang === "en" ? "بالإنجليزية" : "بالعربية"} نصائح عملية قصيرة (٤ إلى ٦ نقاط) تساعد المتقدّم على معرفة هل تناسبه وكيف يجهّز طلبه: المهارات المطلوبة، ما يبرزه في ملفه، وأسئلة يسألها صاحب العمل. اعتمد على نص الإعلان فقط. أعد النص فقط.\n\n"""${t}"""` },
  quiz: { max: 700, json: true, ask: (t, lang) => `اكتب اختباراً قصيراً من ٣ أسئلة اختيار من متعدد ${lang === "en" ? "بالإنجليزية" : "بالعربية"} من المحتوى التالي فقط، لكل سؤال ٣ خيارات وواحد صحيح. أعد JSON فقط: {"quiz":[{"q":"…","options":["…","…","…"],"answer":0}]}\n\n"""${t}"""` }
};
const TOOL_SYS = `أنت «${NAME}» داخل تطبيق «مجتمع بلس». تفهم العربية الفصحى واللهجة السعودية والإنجليزية. كن دقيقاً ومختصراً ولا تختلق معلومات أو روابط.`;
const toolPrompt = (tool, text, lang) => [{ role: "system", content: TOOL_SYS }, { role: "user", content: TOOLS[tool].ask(text.replace(/"""/g, "\"\"\""), lang) }];

/** the model's text without links: markdown links keep their label; URLs, www. hosts and #/ routes are removed */
function stripLinks(t) {
  return String(t || "")
    .replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, "$1")
    .replace(/\b(?:https?|ftp):\/\/[^\s<>"'）)]*[^\s<>"'）).,،!?؟]/gi, "")
    .replace(/\bwww\.[^\s<>"']*[^\s<>"'.,،!?؟]/gi, "")
    .replace(/(^|[\s(（:،,])#\/[\w\-/%?=&]*/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
/** reply + cites from the model output; unknown citation ids dropped (also inline [sN] markers) */
function cleanReply(raw, ids) {
  const j = parseJson(raw);
  let text = typeof j?.reply === "string" ? j.reply : typeof j?.answer === "string" ? j.answer : j ? "" : String(raw || "");
  text = stripLinks(text).replace(/\[(s\d{1,2})\]/g, (m, id) => (ids.has(id) ? m : "")).replace(/\s+([.،,!?؟])/g, "$1").slice(0, 3000);
  const inline = [...text.matchAll(/\[(s\d{1,2})\]/g)].map((m) => m[1]);
  const cites = [...new Set([...(Array.isArray(j?.cites) ? j.cites.filter((x) => typeof x === "string") : []), ...inline])].filter((x) => ids.has(x));
  return { text: text.trim(), cites };
}
function cleanQuiz(raw) {
  const j = parseJson(raw); const list = Array.isArray(j?.quiz) ? j.quiz : Array.isArray(j?.questions) ? j.questions : [];
  return list.map((x) => {
    const options = Array.isArray(x?.options) ? x.options.filter((o) => typeof o === "string" && o.trim()).map((o) => stripLinks(o).slice(0, 200)).slice(0, 4) : [];
    const a = Number(x?.answer);
    return { q: stripLinks(String(x?.q || x?.question || "")).slice(0, 300), options, answer: Number.isInteger(a) && a >= 0 && a < options.length ? a : -1 };
  }).filter((x) => x.q && x.options.length >= 2 && x.answer >= 0).slice(0, 5);
}
function parseJson(t) {
  const s = String(t || ""); const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}
/** history from the client: last 8 turns, user/assistant only, each ≤ 1000 chars, total ≤ 6000, the last one the user's */
function cleanHistory(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const out = list.slice(-8).map((m) => ({ role: m && (m.role === "user" || m.role === "assistant") ? m.role : null, content: typeof m?.content === "string" ? m.content.trim().slice(0, 1000) : "" }))
    .filter((m) => m.role && m.content);
  while (out.length && out[0].role !== "user") out.shift();
  let total = out.reduce((s, m) => s + m.content.length, 0);
  while (out.length > 1 && total > 6000) total -= out.shift().content.length;
  if (!out.length || out[out.length - 1].role !== "user") return null;
  return out;
}
const snippet = (t, n = 180) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s; };
const plain = (html) => String(html || "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&[a-z]+;/gi, " ").replace(/\s+/g, " ").trim();

const TRANSPARENCY_CHAT = { key: "chat", label: NAME, sends: ["رسالتك وآخر رسائل المحادثة (حتى ٨)", "عناوين ومقتطفات ما وجده البحث في المحتوى العام: منشورات ومجتمعات ووظائف ودورات (حتى ١٠) تظهر لك مع روابطها"] };
const TRANSPARENCY_TOOLS = { key: "tools", label: "أدوات ✨", sends: ["المحتوى العام المفتوح أمامك (منشور أو وظيفة أو دورة أو درس مجاني) عند ضغطك على الأداة", "نصّك الذي تكتبه عند اختيار إعادة الصياغة أو التحسين"] };

module.exports = { NAME, LABEL, NOT_ON, APP_MAP, SYSTEM, TOOLS, KIND_AR, toks, score, appPages, LANG, chatPrompt, toolPrompt, stripLinks, cleanReply, cleanQuiz, parseJson, cleanHistory, snippet, plain, TRANSPARENCY_CHAT, TRANSPARENCY_TOOLS };
