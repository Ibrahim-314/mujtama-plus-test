/* v2.188 «مركز الذكاء» on the Mujtama+ AI Core (#/aihub, #/admin/aihub). Lazy chunk `aihub` + aihub.css. Server: server/ai-core.
 * One hub for every provider and model. The member links THEIR OWN account (BYOK) — the app pays nothing and sells no AI credit:
 *   • OpenRouter — one tap (official OAuth PKCE); other providers — a key from the provider's own page (checked live, then encrypted).
 *   • Several connections per provider (label, default model, the default connection, replace key, delete).
 *   • Conversations are stored on the server for the member only, and can be deleted at any time.
 * Keys never come back to the browser (only ••••ab12) and are never kept in localStorage. Plus membership is required to link and
 * to use (server-enforced); removing keys and conversations always works. Strings are bilingual here (ar/en), data-noi18n. */
(function AIHubUI() {
  if (window.MPAIHub) return;
  const api = (m, p, b) => Remote.api(m, p, b);
  const on = () => typeof Remote !== "undefined" && Remote.on && typeof DB !== "undefined" && DB.me;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ic = (n, c = "") => (window.UI ? UI.icon(n, c) : "");
  const en = () => typeof DB !== "undefined" && DB.settings && DB.settings.lang === "en";
  const T = {
    title: ["مركز الذكاء", "AI Hub"], sub: ["اربط حسابك أنت لدى مزوّد الذكاء واستخدمه هنا — الاستخدام على حسابك لدى المزوّد مباشرة", "Link your own AI provider account and use it here — usage is billed to your provider account directly"],
    signIn: ["سجّل دخولك لتستخدم مركز الذكاء", "Sign in to use the AI Hub"], load: ["تعذر تحميل مركز الذكاء", "Couldn't load the AI Hub"], retry: ["إعادة المحاولة", "Try again"],
    vaultOff: ["مركز الذكاء غير مفعّل بعد على الخادم", "The AI Hub isn't switched on on the server yet"], vaultOffX: ["لا يمكن حفظ المفاتيح قبل ضبط مفتاح التشفير على الخادم.", "Keys can't be stored until the server's encryption key is set."],
    plus: ["مركز الذكاء لأعضاء Plus", "The AI Hub is for Plus members"], plusX: ["فعّل Plus لتربط حسابك وتستخدمه. يمكنك دائماً حذف مفاتيحك ومحادثاتك.", "Activate Plus to link and use your account. You can always delete your keys and chats."], plusGo: ["العضوية", "Membership"],
    providers: ["المزوّدون", "Providers"], add: ["إضافة اتصال", "Add a connection"], oneTap: ["اربط بضغطة واحدة", "Link in one tap"], opening: ["جارٍ الفتح…", "Opening…"], extOpen: ["أكمل الربط في المتصفح الذي انفتح، ثم ارجع هنا", "Finish linking in the browser that opened, then come back here"],
    keyLbl: (n) => [`مفتاح ${n}`, `${n} key`], label: ["اسم للاتصال (اختياري)", "Connection name (optional)"], save: ["تحقق واحفظ", "Check & save"], checking: ["جارٍ التحقق…", "Checking…"],
    getKey: ["احصل على مفتاح", "Get a key"], keyNote: ["يُتحقق من المفتاح مع المزوّد ثم يُشفَّر على الخادم ولا يظهر بعد الحفظ.", "The key is checked with the provider, then encrypted on the server and never shown again."],
    freeTier: ["لدى المزوّد طبقة مجانية محدودة لبعض الحسابات بشروطه", "The provider has a limited free tier for some accounts, on its terms"], billing: ["على حسابك لدى المزوّد", "Billed to your provider account"],
    pending: ["بانتظار موافقة المزوّد", "Waiting for provider approval"], ok: ["يعمل", "Working"], invalid: ["المفتاح لم يعد صالحاً", "Key no longer valid"], quota: ["انتهى الرصيد لدى المزوّد", "Out of provider credit"],
    relink: ["أعد الربط", "Re-link needed"], revoked: ["موقوف", "Revoked"], def: ["الافتراضي", "Default"], makeDef: ["اجعله الافتراضي", "Make default"], model: ["النموذج", "Model"],
    loadModels: ["اختر نموذجاً", "Choose a model"], replace: ["استبدل المفتاح", "Replace key"], del: ["حذف", "Delete"], delQ: ["حذف هذا الاتصال ومفتاحه نهائياً؟", "Delete this connection and its key for good?"],
    since: ["منذ", "since"], saved: ["حُفظ", "Saved"], removed: ["حُذف", "Deleted"], linkedOk: (n) => [`تم ربط ${n} ✓`, `${n} linked ✓`],
    linkErr: { denied: ["ألغيت الربط", "You cancelled"], expired: ["انتهت مهلة الربط، حاول مجدداً", "Link expired, try again"], exchange: ["تعذّر إكمال الربط", "Couldn't finish linking"], plus: ["الربط لأعضاء Plus", "Linking is for Plus members"], vault: ["مركز الذكاء غير مفعّل بعد", "AI Hub isn't on yet"], missing: ["تعذّر إكمال الربط", "Couldn't finish linking"], user: ["تعذّر إكمال الربط", "Couldn't finish linking"] },
    chats: ["محادثاتك", "Your chats"], newChat: ["محادثة جديدة", "New chat"], noChats: ["لا محادثات بعد", "No chats yet"], ph: ["اكتب رسالتك…", "Type a message…"], send: ["إرسال", "Send"],
    needConn: ["أضف اتصالاً بمزوّد أولاً", "Add a provider connection first"], delChat: ["حذف المحادثة", "Delete chat"], thinking: ["يكتب…", "Thinking…"],
    // v2.190 phase 3 — streaming chat
    stThinking: ["يفكّر…", "Thinking…"], stGen: ["يكتب الرد…", "Writing…"], stop: ["إيقاف", "Stop"], stopped: ["أوقفتَ الرد هنا", "You stopped the reply here"],
    retryBtn: ["أعد المحاولة", "Try again"], reconnect: ["انقطع الاتصال — نعيد الوصل بالرد نفسه (بلا طلب جديد)…", "Connection lost — reconnecting to the same reply (no new request)…"],
    lost: ["انقطع الاتصال قبل اكتمال الرد. الرد يُكتب ويُحفظ على الخادم؛ أعد الوصل لاستلامه دون طلب جديد.", "The connection dropped before the reply finished. It is still being written and saved; reconnect to get it without a new request."],
    reconnectBtn: ["أعد الوصل", "Reconnect"], partial: ["توقّف المزوّد قبل اكتمال الرد", "The provider stopped before the reply was complete"],
    copy: ["نسخ", "Copy"], copied: ["نُسخ", "Copied"], code: ["شيفرة", "code"], modelNow: ["النموذج", "Model"], viaConn: ["عبر", "via"], modelDefault: ["افتراضي الاتصال", "connection default"],
    capsTitle: ["ما يدعمه هذا الاتصال الآن", "What this connection supports now"], capsLoad: ["جارٍ التحميل…", "Loading…"],
    capConn: ["مجتمع بلس", "Mujtama+"], capModel: ["النموذج يعلن", "Model claims"], capYes: ["نعم", "yes"], capNo: ["لا", "no"], capUnk: ["غير معروف", "unknown"],
    capsX: ["«مدعوم» يعني أن مجتمع بلس نفّذه واختبره (بمحاكاة، لا بمفتاح حقيقي بعد). ما يعلنه النموذج وحده لا يجعله يعمل هنا.", "«Supported» means Mujtama+ implemented and tested it (mock-tested, not yet with a real key). What a model claims alone does not make it work here."],
    costByYou: ["تكلفة الـ API على حسابك لدى المزوّد؛ Plus Pro لا يغطيها.", "API cost is billed to your provider account; Plus Pro does not cover it."],
    // v2.191 phase 4 — image and file input
    attach: ["إرفاق صورة أو ملف", "Attach an image or file"], attRemove: ["إزالة المرفق", "Remove attachment"], attUp: ["جارٍ الرفع…", "Uploading…"], attOk: ["جاهز للإرسال", "Ready to send"],
    attTray: ["المرفقات", "Attachments"], attWait: ["انتظر اكتمال رفع المرفقات", "Wait for the uploads to finish"], attFailed: ["تعذّر رفع الملف", "Upload failed"],
    attNote: (p) => [`لا يُرسل شيء قبل أن تضغط «إرسال». عندها يذهب المرفق إلى ${p} (المزوّد الذي اخترته) مع هذه الرسالة وحدها. قد يحتسب المزوّد الصور والملفات رموزاً إضافية على حسابك لديه.`, `Nothing is sent before you tap «Send». Then the attachment goes to ${p} (the provider you chose) with this message only. The provider may bill images and files as extra tokens to your account there.`],
    attTypes: ["صور JPEG وPNG وWebP حتى 5 ميغابايت · PDF وWord وExcel حتى 10 ميغابايت · TXT وMD وCSV وJSON والشيفرة حتى 2 ميغابايت", "JPEG, PNG, WebP images up to 5 MB · PDF, Word, Excel up to 10 MB · TXT, MD, CSV, JSON, code up to 2 MB"],
    attCut: ["اقتُطع نص طويل: أُرسل جزؤه الأول فقط", "Long text was cut: only its first part was sent"], attNoText: ["لم نجد نصاً في هذا الـPDF — يُقرأ فقط لدى نموذج يقرأ PDF مباشرة", "No text found in this PDF — only a model that reads PDFs directly can read it"],
    attMax: ["بلغت الحد الأقصى للمرفقات في رسالة واحدة", "You reached the attachment limit for one message"], attSentAs: { image: ["صورة", "image"], native: ["ملف PDF", "PDF file"], text: ["نص مستخرج", "extracted text"] },
    kb: ["ك.ب", "KB"], mb: ["م.ب", "MB"],
    usage: ["استخدامك (30 يوماً)", "Your usage (30 days)"], req: ["طلب", "requests"], err: ["أخطاء", "errors"],
    privacy: ["الخصوصية", "Privacy"], p1: ["مفاتيحك مشفّرة على الخادم ولا تظهر لأحد بعد الحفظ — ولا للإدارة.", "Your keys are encrypted on the server and shown to no one after saving — not even admins."],
    p2: ["محادثاتك محفوظة لك وحدك، وتحذفها متى شئت.", "Your chats are stored for you only; delete them any time."], p3: ["كل طلب يذهب إلى حسابك لدى المزوّد ويُحتسب عليه؛ مجتمع بلس لا يدفع عنك ولا يبيع رصيداً.", "Every request goes to your provider account and is billed there; Mujtama Plus pays nothing and sells no credit."],
    // v2.189.2 cost clarity (BYOK) + OpenRouter Auto: the note text itself comes from the server (catalog.js COST_NOTE, models-curated.js ROUTER_NOTE)
    costTitle: ["من يدفع تكلفة الاستخدام؟", "Who pays for usage?"], varCost: ["التكلفة متغيرة", "Variable cost"],
    p4: ["اشتراك Plus Pro لا يشمل رصيد API ولا يدفع تكلفة النماذج، ولا نضمن أن أي نموذج أو خطة مجانية. راجع أسعار المزوّد وحدوده قبل الإرسال.", "Plus Pro does not include API credit or pay for model usage, and we don't guarantee any model or plan is free. Check the provider's pricing and limits before sending."],
    actual: ["النموذج الفعلي", "Actual model"], chosen: ["اخترت", "You chose"], notRep: ["لم يذكر المزوّد في رده النموذج الفعلي", "The provider's reply did not name the actual model"],
    costRep: ["التكلفة كما ذكرها OpenRouter في الرد", "Cost as stated by OpenRouter in the reply"], credits: ["رصيد OpenRouter (credits)", "OpenRouter credits"],
    noCost: ["لم يذكر المزوّد التكلفة في رده؛ تجدها في حسابك لديه", "The reply did not state a cost; see it in your provider account"],
    byok: ["مع مفاتيحك الخاصة داخل OpenRouter (BYOK) قد يحاسبك المزوّد الأصلي أيضاً على حسابك لديه", "With your own keys inside OpenRouter (BYOK), the upstream provider may also bill your account there"],
    zero: ["0$ حسب قائمة المزوّد", "$0 per provider list"],
    admin: ["إدارة مركز الذكاء", "AI Hub admin"], vault: ["خزنة التشفير", "Vault"], vOn: ["مضبوطة", "Configured"], vOffS: ["غير مضبوطة (AI_VAULT_KEY)", "Not set (AI_VAULT_KEY)"], ver: ["الإصدار", "version"],
    conns: ["اتصالات", "connections"], today: ["اليوم", "Today"],
    // v2.189 phase 2 pages
    navHome: ["المركز", "Hub"], chatTitle: ["محادثة الذكاء", "AI chat"], openChat: ["افتح المحادثة", "Open chat"], back: ["رجوع", "Back"], history: ["محادثاتك", "Your chats"],
    chatHero: ["صفحة كاملة للكتابة: اكتب براحتك، أرفق ملفاتك، وتابع ردّ النموذج لحظة بلحظة.", "A full page for writing: type freely, attach files, and watch the reply arrive live."],
    emptyT: ["بمَ أساعدك اليوم؟", "How can I help today?"], emptyX: ["اكتب سؤالك أو فكرتك بالأسفل. Enter لسطر جديد على الجوال.", "Type your question or idea below. On phones, Enter adds a new line."],
    sugs: [["لخّص لي هذا النص", "اكتب لي منشوراً عن", "اشرح لي ببساطة", "صحّح لغة هذه الفقرة"], ["Summarize this text", "Write me a post about", "Explain simply", "Fix the grammar of this paragraph"]],
    gm: ["صباح الخير", "Good morning"], ge: ["مساء الخير", "Good evening"], gq: ["وش ودّك نسوي اليوم؟", "What shall we make today?"],
    cats: [[["pen", "اكتب", "اكتب لي منشوراً جذاباً عن "], ["cap", "تعلّم", "اشرح لي ببساطة كأني مبتدئ: "], ["bulb", "أفكار", "أعطني 5 أفكار مبتكرة لـ "], ["brief", "شغل", "صغ لي رسالة مهنية مختصرة إلى "]],
      [["pen", "Write", "Write me a catchy post about "], ["cap", "Learn", "Explain simply, as if I'm a beginner: "], ["bulb", "Ideas", "Give me 5 creative ideas for "], ["brief", "Work", "Draft a short professional message to "]]],
    follows: [["اختصره", "وضّح أكثر", "أعطني أمثلة", "حوّله لنقاط"], ["Shorten it", "Explain more", "Give examples", "Make it bullet points"]],
    speak: ["اقرأه بصوت", "Read aloud"], speakStop: ["أوقف القراءة", "Stop reading"], toBottom: ["إلى آخر المحادثة", "Jump to latest"], readMin: (n) => [`قراءة ${n} د`, `${n} min read`],
    mood: ["مزاج الخلفية", "Background mood"], moods: { glow: ["توهّج", "Glow"], stars: ["نجوم", "Stars"], dusk: ["شفق", "Dusk"], calm: ["هادئ", "Calm"] },
    charsLeft: (n) => [`بقي ${n} حرف`, `${n} characters left`], closeHist: ["إغلاق", "Close"],
    navHub: ["المحادثة", "Chat"], navProv: ["المزوّدون", "Providers"], navConn: ["اتصالاتي", "My connections"], navDef: ["الافتراضي", "Default"],
    connected: ["متصل", "Connected"], notConnected: ["غير متصل", "Not connected"], needsRelink: ["يحتاج إعادة ربط", "Needs re-link"], error: ["خطأ", "Error"],
    integ: ["حالة التكامل", "Integration"], mock: ["مُختبر بمحاكاة — لم يُجرَّب بمزوّد حقيقي بعد", "Mock-tested — not yet tried with a real provider"], unsupported: ["غير مدعوم", "Not supported"],
    howTo: ["طريقة الربط", "How to link"], docs: ["توثيق المزوّد", "Provider docs"], adapterL: ["الواجهة", "API"], native: ["أصلية", "native"], compat: ["متوافقة مع OpenAI حسب توثيق المزوّد", "OpenAI-style, per the provider's docs"],
    noChat: ["لا تُرسل مفتاحك في المحادثة أو للدعم أبداً. ألصقه هنا فقط.", "Never send your key in a chat or to support. Paste it here only."],
    consumer: ["الاشتراك ليس مفتاح API", "A subscription is not an API key"], noConns: ["لا اتصالات بعد", "No connections yet"], addFor: (n) => [`إضافة اتصال ${n}`, `Add a ${n} connection`],
    details: ["تفاصيل الاتصال", "Connection details"], masked: ["المفتاح", "Key"], method: ["الطريقة", "Method"], mKey: ["مفتاح API", "API key"], mOauth: ["ربط OAuth", "OAuth link"],
    created: ["أُضيف", "Added"], keyUpd: ["آخر تحديث للمفتاح", "Key updated"], lastUsed: ["آخر استخدام", "Last used"], expires: ["ينتهي", "Expires"], never: ["—", "—"],
    test: ["اختبر الاتصال (مجاني)", "Test connection (free)"], testing: ["جارٍ الاختبار…", "Testing…"], liveTest: ["اختبار حي", "Live test"],
    consent: ["أوافق على إرسال طلب صغير جداً قد يُحتسب على حسابي لدى المزوّد", "I agree to send one tiny request that may be billed to my provider account"],
    runLive: ["شغّل الاختبار الحي", "Run live test"], okRes: ["يعمل ✓", "Working ✓"], failRes: ["فشل", "Failed"], ms: ["مللي ثانية", "ms"], remedyL: ["الحل", "Fix"],
    st: { format: ["شكل المفتاح", "Key format"], key: ["صلاحية المفتاح", "Key validity"], expiry: ["الصلاحية الزمنية", "Expiry"], balance: ["الرصيد", "Balance"], model: ["الوصول للنموذج", "Model access"], live: ["طلب حي", "Live request"] },
    skipped: ["لم يُشغَّل (يحتاج موافقتك)", "Not run (needs your consent)"], lastCheck: ["آخر اختبار", "Last test"], lastErr: ["آخر خطأ", "Last error"],
    rename: ["إعادة تسمية", "Rename"], relinkBtn: ["أعد الربط", "Re-link"], models: ["النماذج المتاحة", "Available models"], refresh: ["حدّث القائمة", "Refresh list"],
    caps: { text: ["نص", "text"], image: ["صور", "images"], audio: ["صوت", "audio"], video: ["فيديو", "video"], pdf: ["PDF", "PDF"], json: ["JSON", "JSON"], tools: ["أدوات", "tools"], reasoning: ["تفكير", "reasoning"] },
    inL: ["يقبل", "Input"], outL: ["يُخرج", "Output"], capsUnknown: ["القدرات غير معروفة (لم يعلنها المزوّد)", "Capabilities unknown (not stated by the provider)"], capsFrom: ["المصدر", "Source"],
    srcProv: ["قائمة المزوّد", "provider's list"], srcCur: ["صفحة النموذج الرسمية", "official model page"], avail: ["متاح", "Available"],
    why: { not_in_account: ["غير متاح في حسابك أو يحتاج صلاحية إضافية", "Not on your account or needs extra permission"], not_chat: ["ليس نموذج محادثة", "Not a chat model"], deprecated: ["قديم سيتوقف", "Deprecated"], retired: ["أوقفه المزوّد أو يحوّله لنموذج آخر", "Retired or rerouted by the provider"] },
    unverif: ["قدراته غير موثّقة", "Capabilities unverified"], appNow: ["مجتمع بلس يرسل حالياً نصاً، وصوراً وملفات لنموذج يذكر أنه يقبلها، ويستقبل رداً نصياً فقط.", "Mujtama+ currently sends text, plus images and files to a model that states it takes them, and receives a text reply only."],
    useModel: ["اجعله نموذج هذا الاتصال", "Use for this connection"], current: ["الحالي", "Current"], perM: ["لكل مليون رمز", "per 1M tokens"],
    defTitle: ["الاتصال والنموذج الافتراضيان", "Default connection and model"], defX: ["يُستخدم عندما لا تختار اتصالاً أو نموذجاً لمحادثة. لا ننقل طلبك لمزوّد آخر أبداً دون اختيارك.", "Used when you don't pick one for a chat. We never move your request to another provider without your choice."],
    pickConn: ["الاتصال", "Connection"], pickModel: ["النموذج", "Model"], saveDef: ["احفظ الافتراضي", "Save default"], notFound: ["غير موجود", "Not found"],
 hooks: ["واجهات العوالم (مخطط لها)", "World hooks (planned)"], planned: ["مخطط", "planned"], noKeys: ["لا تظهر مفاتيح الأعضاء ولا محادثاتهم هنا أبداً.", "Members' keys and chats never appear here."]
  };
  const t = (k, ...a) => { const v = typeof T[k] === "function" ? T[k](...a) : T[k]; return Array.isArray(v) ? v[en() ? 1 : 0] : k; };
  const pick = (v) => (Array.isArray(v) ? v[en() ? 1 : 0] : "");
  /* v2.190: provider / engine errors in Arabic AND English by stable code (the server sends Arabic text + remedy; English reads here) */
  const ERR = {
    bad_key: ["المفتاح غير صحيح أو أُلغي أو انتهت صلاحيته.", "The key is wrong, revoked or expired."], quota: ["رصيدك لدى المزوّد غير كافٍ أو بلغت حدّ الإنفاق.", "Your provider balance is too low or you hit your spend limit."],
    permission: ["المفتاح لا يملك صلاحية لهذا الطلب لدى المزوّد.", "The key lacks permission for this request at the provider."], rate: ["طلبات كثيرة على حسابك لدى المزوّد الآن. انتظر قليلاً.", "Too many requests on your provider account right now. Wait a moment."],
    model_not_found: ["هذا النموذج غير متاح في حسابك.", "This model isn't available on your account."], model_unavailable: ["هذا النموذج غير متاح في حسابك.", "This model isn't available on your account."],
    outage: ["خدمة المزوّد متعطلة أو مزدحمة الآن.", "The provider is down or overloaded right now."], timeout: ["تأخّر رد المزوّد.", "The provider took too long to answer."],
    bad_request: ["رفض المزوّد الطلب.", "The provider rejected the request."], blocked: ["حجب المزوّد هذا الطلب حسب سياسة المحتوى لديه.", "The provider blocked this request under its content policy."],
    provider_error: ["تعذّر الوصول إلى المزوّد الآن.", "Couldn't reach the provider right now."], empty: ["لم يرسل النموذج رداً.", "The model sent no reply."],
    interrupted: ["انقطع إنشاء هذا الرد على الخادم قبل اكتماله. لم نُعد إرساله تلقائياً.", "This reply was interrupted on the server. It was not re-sent automatically."],
    busy: ["يُكتب رد في هذه المحادثة الآن. انتظره أو أوقفه.", "A reply is being written in this chat. Wait for it or stop it."], needs_relink: ["أعد ربط حسابك لدى هذا المزوّد.", "Re-link your account with this provider."],
    no_connection: ["اربط حساب مزوّد ذكاء أولاً.", "Link an AI provider account first."], plus_required: ["مركز الذكاء لأعضاء Plus النشطين.", "The AI Hub is for active Plus members."],
    connection_gone: ["الاتصال الذي كانت تعمل عليه هذه المحادثة حُذف. اختر اتصالاً.", "This chat's connection was deleted. Pick a connection."], choose_default: ["اختر اتصالك الافتراضي أولاً.", "Choose your default connection first."],
    offline: ["لا يوجد اتصال بالإنترنت.", "No internet connection."], rate_limited: ["طلبات كثيرة. انتظر قليلاً.", "Too many requests. Wait a moment."],
    // v2.191 — attachments (the server sends the Arabic text; English reads here)
    file_empty: ["الملف فارغ.", "The file is empty."], file_blocked: ["هذا النوع من الملفات ممنوع لأسباب أمنية.", "This kind of file is blocked for security reasons."],
    file_unsupported: ["نوع الملف غير مدعوم بعد.", "This file type isn't supported yet."], file_mismatch: ["امتداد الملف لا يطابق محتواه الحقيقي.", "The file's extension doesn't match its real content."],
    file_too_large: ["الملف أكبر من الحد المسموح.", "The file is larger than allowed."], image_too_big_px: ["أبعاد الصورة أكبر من 8000 بكسل.", "The image is larger than 8000 px."],
    file_corrupt: ["تعذّرت قراءة الملف — يبدو تالفاً.", "Couldn't read the file — it looks damaged."], file_encrypted: ["الملف محمي بكلمة مرور.", "The file is password-protected."],
    file_too_complex: ["الملف معقّد أكثر من المسموح.", "The file is too complex."], file_no_text: ["لم نجد في الملف نصاً.", "No text found in the file."], file_binary: ["الملف ليس نصاً عادياً.", "The file isn't plain text."],
    file_encoding: ["الملف النصي ليس بترميز UTF-8.", "The text file isn't UTF-8."], pdf_too_many_pages: ["ملف PDF أطول من 100 صفحة.", "The PDF has more than 100 pages."],
    too_many_pending: ["مرفقات كثيرة لم تُرسل بعد.", "Too many unsent attachments."], attachment_not_found: ["المرفق غير موجود.", "Attachment not found."], attachment_used: ["أُرسل هذا المرفق من قبل. أرفقه من جديد.", "This attachment was already sent. Attach it again."],
    too_many_images: ["عدد الصور أكبر من المسموح لهذا الاتصال.", "Too many images for this connection."], too_many_files: ["3 ملفات على الأكثر في الرسالة.", "At most 3 files per message."],
    attachments_too_large: ["حجم المرفقات معاً أكبر من 14 ميغابايت.", "Attachments together exceed 14 MB."], too_much_text: ["نص الملفات أطول من المسموح لرسالة واحدة.", "The files' text is too long for one message."],
    image_unsupported_connector: ["هذا الاتصال لا يدعم الصور بعد.", "This connection doesn't take images yet."],
    image_unsupported_model: ["النموذج المختار لا يقبل الصور. اختر بنفسك نموذجاً يقبلها — لن ننقل رسالتك إلى نموذج آخر.", "The chosen model doesn't take images. Pick one that does — we never move your message to another model."],
    image_model_unknown: ["لا يذكر المزوّد أن هذا النموذج يقبل الصور، فلم نرسلها.", "The provider doesn't state image input for this model, so nothing was sent."],
    image_format_unsupported: ["صيغة الصورة غير مدعومة لدى هذا المزوّد. جرّب JPEG أو PNG.", "This image format isn't supported by this provider. Try JPEG or PNG."],
    pdf_needs_native: ["لا نص في هذا الـPDF، والنموذج المختار لا يقرأ PDF مباشرة.", "This PDF has no text, and the chosen model can't read PDFs directly."]
  };
  const REM = { bad_key: "Replace the key or re-link.", quota: "Top up or raise your spend limit at the provider, then retry.", permission: "Check the key's permissions, region and workspace at the provider.",
    rate: "Wait a minute and retry.", model_not_found: "Pick another model.", model_unavailable: "Pick another model.", outage: "Retry later; check the provider's status page.", timeout: "Retry in a moment.",
    bad_request: "Try another model or a shorter message.", blocked: "Rephrase the request.", provider_error: "Retry later.", needs_relink: "Tap «Re-link» for this connection." };
  /** the text shown for an error event / HttpError: English from the table; Arabic prefers the server's own (more specific) message */
  const errOf = (d) => { const c = d && d.code; const m = en() ? (ERR[c] ? ERR[c][1] : null) : (d && d.message) || (ERR[c] ? ERR[c][0] : null); return { text: m || (d && d.message) || t("load"), remedy: en() ? REM[c] || null : (d && d.remedy) || null }; };
  const toastT = (m) => (typeof toast === "function" ? toast(m) : 0);
  const errText = (e) => (e && e.message) || t("load");
  const dfmt = (iso) => { try { return new Date(iso).toLocaleDateString(en() ? "en-GB" : "ar-SA-u-ca-gregory", { year: "numeric", month: "short", day: "numeric" }); } catch { return ""; } };
  const mono = (p) => `<span class="ah-mono" aria-hidden="true" data-c="${/^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : ""}">${esc(p.mono || p.name.slice(0, 2))}</span>`;
  const paint = (root) => { for (const el of root.querySelectorAll("[data-c]")) if (el.dataset.c) el.style.setProperty("--ah-c", el.dataset.c); };
  const chip = (c) => { const k = c.status === "active" ? (c.state === "error" ? "error" : "ok") : c.status === "needs_relink" || c.state === "needs_relink" ? "relink" : c.status; const cls = k === "ok" ? "ok" : "warn"; return `<span class="ah-chip ${cls}" data-state="${esc(c.state || "")}">${ic(cls === "ok" ? "check" : "alert", "sm")} ${esc(t(k))}</span>`; };

  /* v2.189.2 — cost clarity. costNote: once on «add a connection» and on the model pickers (models page, default page), per provider.
   * routeNote: next to OpenRouter Auto wherever it can be picked. replyMeta: after a reply, ONLY what the provider's response said
   * (actual model, OpenRouter's reported cost in credits) — no estimate, no guess. */
  const costNote = (p) => (p && p.costNote ? `<section class="card ah-note" role="note" data-cost-note="${esc(p.id)}">${ic("info", "sm")}<span><b>${esc(t("costTitle"))}</b><br><small>${esc(pick(p.costNote))}</small></span></section>` : "");
  const routeNote = (m) => (m && m.costVaries && m.costNote ? `<p class="ah-fine ah-route" role="note" data-route-note="${esc(m.id)}">${ic("info", "sm")} <span>${esc(pick(m.costNote))}</span></p>` : "");
  const amount = (n) => { const v = Number(n); return Number.isFinite(v) ? (v === 0 ? "0" : v < 0.0001 ? v.toExponential(2) : String(+v.toFixed(6))) : ""; };
  function replyMeta(m) {
    if (m.role === "user" || m.err) return "";
    const live = m.routed || m.actualModel || m.cost, bits = [];
    if (!live) return m.model ? `<div class="ah-meta"><small class="muted" dir="ltr">${esc(m.model)}</small></div>` : "";
    bits.push(m.actualModel ? `${esc(t("actual"))}: <span dir="ltr">${esc(m.actualModel)}</span>` : esc(t("notRep")));
    if (m.routed && m.requestedModel) bits.push(`${esc(t("chosen"))}: <span dir="ltr">${esc(m.requestedModel)}</span>`);
    if (m.cost) bits.push(`${esc(t("costRep"))}: <span dir="ltr">${esc(amount(m.cost.amount))}</span> ${esc(t("credits"))}${m.cost.byok ? ` · ${esc(t("byok"))}` : ""}`);
    else if (m.routed) bits.push(esc(t("noCost")));
    return `<div class="ah-meta ah-usage" data-usage><small class="muted">${bits.join(" · ")}</small></div>`;
  }

  /* v2.190 — a small, SAFE Markdown renderer for replies: everything is HTML-escaped FIRST, then only these are recognised:
   * ``` fenced code ``` (with a copy button), `inline code`, **bold**, *italic*, # headings (h4–h6 inside the bubble), - / 1. lists,
   * > quotes, and [text](https://…) links (http/https only, rel=noopener noreferrer nofollow, new tab). No raw HTML, no images, no
   * other URL schemes. An unfinished fence while streaming renders as code so far. */
  function inline(x) {
    return x.replace(/`([^`\n]+)`/g, (m, c) => `<code dir="ltr">${c}</code>`)
      .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, "$1<i>$2</i>")
      .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)<>"']{1,500})\)/g, (m, txt, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${txt}</a>`);
  }
  function md(src) {
    const out = [], parts = String(src || "").split(/^```/m);
    parts.forEach((part, i) => {
      if (i % 2 === 1) { // code (the first line is the language tag)
        const nl = part.indexOf("\n"), lang = (nl < 0 ? part : part.slice(0, nl)).trim().slice(0, 20), code = nl < 0 ? "" : part.slice(nl + 1).replace(/\n$/, "");
        out.push(`<div class="ah-code"><div class="ah-code-h"><small dir="ltr">${esc(lang || t("code"))}</small><button class="btn ghost sm" type="button" data-copy aria-label="${esc(t("copy"))}">${ic("copy", "sm")} ${esc(t("copy"))}</button></div><pre dir="ltr" tabindex="0"><code>${esc(code)}</code></pre></div>`);
        return;
      }
      const lines = esc(part.replace(/^[^\n]*\n?/, i ? "" : "$&")).split("\n");
      let list = null, para = [];
      const flushP = () => { if (para.length) { out.push(`<p>${inline(para.join("<br>"))}</p>`); para = []; } };
      const flushL = () => { if (list) { out.push(`<${list.t}>${list.items.map((x) => `<li>${inline(x)}</li>`).join("")}</${list.t}>`); list = null; } };
      for (const raw of lines) {
        const l = raw.replace(/\s+$/, ""), h = /^(#{1,6})\s+(.*)$/.exec(l), ul = /^\s*[-*•]\s+(.*)$/.exec(l), ol = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(l), q = /^&gt;\s?(.*)$/.exec(l);
        if (!l.trim()) { flushP(); flushL(); continue; }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flushP(); flushL(); out.push("<hr>"); continue; }
        if (h) { flushP(); flushL(); const n = Math.min(6, h[1].length + 3); out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
        if (ul || ol) { flushP(); const tg = ul ? "ul" : "ol"; if (!list || list.t !== tg) { flushL(); list = { t: tg, items: [] }; } list.items.push((ul || ol)[1]); continue; }
        if (q) { flushP(); flushL(); out.push(`<blockquote>${inline(q[1])}</blockquote>`); continue; }
        flushL(); para.push(l);
      }
      flushP(); flushL();
    });
    return out.join("");
  }
  let S = null, conv = null, busy = false, flash = null, live = null; // live: the turn being streamed { rid, text, phase, meta, ac }
  /* v2.191 — the composer's attachments: uploaded at once to the member's own private storage (NOT to any provider), sent with the next
   * «Send» only. { lid, file, name, size, kind, url (local preview), status: up | ok | err, pct, id, err, att } */
  let tray = [], lidN = 0;
  const ACCEPT = "image/jpeg,image/png,image/webp,.pdf,.docx,.xlsx,.txt,.md,.csv,.json,.js,.ts,.py,.java,.c,.cpp,.cs,.go,.rs,.rb,.php,.sql,.html,.css,.xml,.yaml,.yml,.kt,.swift";
  const sizeTxt = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} ${t("mb")}` : `${Math.max(1, Math.round(b / 1024))} ${t("kb")}`);
  const kindOf = (f) => (/^image\/(jpeg|png|webp)$/.test(f.type || "") ? "image" : "document");
  const typeLbl = (name) => ((/\.([a-z0-9]{1,6})$/i.exec(name || "") || [])[1] || "").toUpperCase();
  const head = () => `<h2 class="u-mb8">${ic("sparkle", "hi")} ${esc(t("title"))}</h2><p class="muted">${esc(t("sub"))}</p>`;
  async function view0() {
    mode = "hub"; chatOff();
    view.innerHTML = `<div class="wrap ah" data-noi18n>${head()}${nav("hub")}<div id="ah-box" aria-busy="true"><div class="skel"></div><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ah-box");
    if (!on()) { box.removeAttribute("aria-busy"); box.innerHTML = UI.empty({ title: t("signIn"), text: "" }); return; }
    const q = new URLSearchParams(location.hash.split("?")[1] || "");
    if (q.get("linked") || q.get("link_error")) { flash = { linked: q.get("linked"), lerr: q.get("link_error"), until: Date.now() + 4000 }; try { history.replaceState(null, "", "#/aihub"); } catch { /* ok */ } }
    try {
      const [st, pv, cs, cv, us] = await Promise.all([api("GET", "/api/ai-core/state"), api("GET", "/api/ai-core/providers"), api("GET", "/api/ai-core/connections"), api("GET", "/api/ai-core/conversations"), api("GET", "/api/ai-core/usage")]);
      S = { st, providers: pv.providers, conns: cs.connections, convs: cv.conversations, usage: us };
    } catch (e) {
      box.removeAttribute("aria-busy");
      box.innerHTML = UI.empty({ title: t("load"), text: errText(e), action: `<button class="btn" type="button" id="ah-retry">${esc(t("retry"))}</button>` });
      box.querySelector("#ah-retry").addEventListener("click", view0); return;
    }
    box.removeAttribute("aria-busy"); render(box);
  }
  function render(box) {
    if (mode === "chat") return renderChat(box);
    const f = flash && flash.until > Date.now() ? flash : null, st = S.st;
    const gate = !st.vault.configured ? `<section class="card ah-banner bad" role="status">${ic("alert", "sm")}<span><b>${esc(t("vaultOff"))}</b><br><small>${esc(t("vaultOffX"))}</small></span></section>`
      : !st.plus.active ? `<section class="card ah-hero"><h3>${esc(t("plus"))}</h3><p class="muted">${esc(t("plusX"))}</p><a class="btn" href="#/membership">${esc(t("plusGo"))}</a></section>` : "";
    box.innerHTML = `${f && f.lerr ? `<div class="ah-banner bad" role="alert">${ic("alert", "sm")}<span>${esc(pick(T.linkErr[f.lerr] || T.linkErr.exchange))}</span></div>` : ""}
      ${f && f.linked ? `<div class="ah-banner good" role="status">${ic("check", "sm")}<span>${esc(t("linkedOk", (S.providers.find((p) => p.id === f.linked) || { name: f.linked }).name))}</span></div>` : ""}
      ${gate}${chatLauncher()}<h3 class="ah-h">${esc(t("providers"))}</h3><div class="ah-list">${S.providers.map(card).join("")}</div>${usageCard()}
      <section class="card ah-priv"><h3>${ic("lock", "sm")} ${esc(t("privacy"))}</h3><p>${esc(t("p1"))}</p><p>${esc(t("p2"))}</p><p>${esc(t("p3"))}</p><p>${esc(t("p4"))}</p></section>`;
    paint(box); wire(box);
  }
  const canUse = () => S.st.vault.configured && S.st.plus.active;
  function card(p) {
    const mine = S.conns.filter((c) => c.provider === p.id), blurb = (en() && p.en && p.en.blurb) || p.blurb;
    const conns = mine.map((c) => `<div class="ah-linked" data-conn="${esc(c.id)}"><div class="ah-row"><b class="ah-grow">${esc(c.label || p.name)}${c.isDefault ? ` <span class="ah-tag">${esc(t("def"))}</span>` : ""}</b>${chip(c)}</div>
        <p class="ah-fine muted"><span dir="ltr">${esc(c.masked || "—")}</span> · ${esc(t("since"))} ${esc(dfmt(c.createdAt))}${c.defaultModel ? ` · <span dir="ltr">${esc(c.defaultModel)}</span>` : ""}</p>
        <div class="ah-acts">${canUse() ? `<button class="btn ghost sm" type="button" data-models="${esc(c.id)}">${esc(t("loadModels"))}</button>${c.isDefault ? "" : `<button class="btn ghost sm" type="button" data-def="${esc(c.id)}">${esc(t("makeDef"))}</button>`}${c.method === "api_key" ? `<button class="btn ghost sm" type="button" data-rep="${esc(c.id)}">${esc(t("replace"))}</button>` : ""}` : ""}<button class="btn ghost sm ah-danger" type="button" data-del="${esc(c.id)}">${esc(t("del"))}</button></div><div data-slot></div></div>`).join("");
    const add = p.unsupported ? `<p class="ah-fine">${ic("alert", "sm")} ${esc(t("unsupported"))}</p>` : !p.available ? `<p class="ah-fine">${ic("clock", "sm")} ${esc(t("pending"))}</p>` : !canUse() ? "" : p.auth === "oauth_pkce" ? `<button class="btn ah-cta" type="button" data-oauth="${esc(p.id)}">${ic("sparkle", "sm")} ${esc(t("oneTap"))}</button>` : keyForm(p);
    return `<article class="card ah-p" aria-labelledby="ah-p-${esc(p.id)}"><div class="ah-row">${mono(p)}<div class="ah-grow"><h4 id="ah-p-${esc(p.id)}">${esc(p.name)} <small class="muted">${esc(p.maker)}</small></h4>
      <small class="muted">${esc(t("billing"))}${p.freeTier ? " · " + esc(t("freeTier")) : ""}</small></div></div>${mine.length ? "" : `<p class="ah-blurb muted">${esc(blurb)}</p>`}${conns}${add}</article>`;
  }
  function keyForm(p, cid) {
    const steps = (en() && p.en && p.en.steps) || p.steps || [];
    return `<details class="ah-key"${cid ? " open" : ""}><summary>${ic("lock", "sm")} ${esc(cid ? t("replace") : t("add"))}</summary>${!cid && steps.length ? `<ol class="ah-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}
      ${p.keyUrl ? `<a class="btn ghost ah-keyurl" href="${esc(p.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(t("getKey"))}</a>` : ""}
      <form class="ah-kf" data-key="${esc(p.id)}"${cid ? ` data-cid="${esc(cid)}"` : ""} novalidate><label class="ah-lbl">${esc(t("keyLbl", p.name))}<input type="password" name="key" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      ${cid ? "" : `<label class="ah-lbl">${esc(t("label"))}<input name="label" maxlength="60" dir="auto"></label>`}<button class="btn" type="submit">${esc(t("save"))}</button>
      <p class="ah-err" role="alert"></p><p class="ah-fine muted">${esc(t("keyNote"))}</p></form></details>`;
  }
  /** the connection + model this chat runs on (the conversation's own pin, else the member's default) — shown, never guessed */
  function chatModel() {
    const cs = S.conns.filter((c) => c.status === "active" && c.hasCredential);
    const c = (conv && conv.connectionId && S.conns.find((x) => x.id === conv.connectionId)) || (!conv || !conv.connectionId ? cs.find((x) => x.isDefault) || (cs.length === 1 ? cs[0] : null) : null);
    const model = (conv && conv.model) || (c && c.defaultModel) || null, prov = c ? (S.providers.find((p) => p.id === c.provider) || { name: c.provider }).name : conv && conv.provider;
    return { c, model, prov };
  }
  function usageCard() {
    const it = S.usage?.items || []; if (!it.length) return "";
    return `<section class="card"><h3>${esc(t("usage"))}</h3>${it.map((x) => `<p class="ah-row"><span class="ah-grow" dir="ltr">${esc(x.provider)} · ${esc(x.feature)}</span><b>${UI.num(x.requests)}</b>&nbsp;${esc(t("req"))}${x.errors ? ` · ${UI.num(x.errors)} ${esc(t("err"))}` : ""}</p>`).join("")}<p class="ah-fine muted">${esc(S.usage.note || "")}</p></section>`;
  }
  /** the attachments a user message went with (history): images as the owner-only preview, documents as a chip — name, type, size */
  const attsHTML = (list) => (list && list.length ? `<ul class="ah-atts" aria-label="${esc(t("attTray"))}">${list.map((a) => `<li class="ah-att sent" data-kind="${esc(a.kind)}">${a.kind === "image" && (a.url || a.preview) ? `<img src="${esc(a.url || a.preview)}" alt="${esc(a.name)}" loading="lazy" decoding="async">` : `<span class="ah-att-ic" aria-hidden="true">${ic("doc", "sm")}</span>`}<span class="ah-att-t"><span class="ah-att-n" dir="auto">${esc(a.name)}</span><small class="muted">${esc(a.label || typeLbl(a.name))} · ${esc(sizeTxt(a.size || 0))}${a.pages ? ` · ${UI.num(a.pages)} ${en() ? "p." : "ص"}` : ""}${a.sent && T.attSentAs[a.sent] ? ` · ${esc(pick(T.attSentAs[a.sent]))}` : ""}</small>${a.truncated ? `<small class="ah-att-w">${esc(t("attCut"))}</small>` : ""}</span></li>`).join("")}</ul>` : "");
  const bubble = (m) => (m.role === "user" ? `${attsHTML(m.attachments)}${m.content ? `<div class="ah-bub" dir="auto">${esc(m.content)}</div>` : ""}` : `<div class="ah-bub ah-md" dir="auto">${m.err ? esc(m.content) : md(m.content)}</div>`);
  function msgHTML(m, i, meta) {
    const stopped = m.status === "cancelled" ? `<small class="muted ah-flag">${esc(t("stopped"))}</small>` : m.status === "partial" ? `<small class="muted ah-flag">${esc(t("partial"))}</small>` : "";
    const fix = m.err && m.remedy ? `<small class="ah-remedy">${esc(m.remedy)}</small>` : "";
    const again = m.err && m.retry ? `<button class="btn ghost sm" type="button" data-retry="${i}">${ic(m.retry.same ? "refresh" : "refresh", "sm")} ${esc(m.retry.same ? t("reconnectBtn") : t("retryBtn"))}</button>` : "";
    if (mode === "chat" && m.role !== "user") // v2.193: ChatGPT-style reply — avatar, open text (no bubble), a copy button under it
      return `<div class="ah-msg ${m.err ? "bad" : "ai"} ahc-ai"${m.err ? ' role="alert"' : ""}><span class="ahc-av" aria-hidden="true">${ic(m.err ? "alert" : "sparkle", "sm")}</span><div class="ahc-body">${bubble(m)}${stopped}${fix}${again}<div class="ahc-acts">${!m.err && m.content ? `<button class="ahc-act" type="button" data-copymsg="${i}" aria-label="${esc(t("copy"))}" title="${esc(t("copy"))}">${ic("copy", "sm")}</button>${"speechSynthesis" in window ? `<button class="ahc-act" type="button" data-speak="${i}" aria-pressed="${speaking === i}" aria-label="${esc(t(speaking === i ? "speakStop" : "speak"))}" title="${esc(t("speak"))}">${ic(speaking === i ? "volumeX" : "volume", "sm")}</button>` : ""}${readTime(m.content)}` : ""}${meta}</div></div></div>`;
    return `<div class="ah-msg ${m.role === "user" ? "me" : m.err ? "bad" : "ai"}"${m.err ? ' role="alert"' : ""}>${bubble(m)}${stopped}${fix}${again}${meta}</div>`;
  }
  function liveHTML() {
    if (!live) return "";
    const ph = live.phase === "generating" && live.text ? "" : `<div class="ah-bub ah-typing" role="status"><span class="ah-sr">${esc(live.phase === "generating" ? t("stGen") : t("stThinking"))}</span><i></i><i></i><i></i></div>`;
    const inner = `${live.text ? `<div class="ah-bub ah-md" dir="auto">${md(live.text)}</div>` : ""}${ph}`;
    if (mode === "chat") return `<div class="ah-msg ai ahc-ai ahc-live" id="ah-live" aria-busy="true"><span class="ahc-av" aria-hidden="true">${ic("sparkle", "sm")}</span><div class="ahc-body">${inner}<small class="muted ah-flag" id="ah-live-st">${esc(live.note || (live.phase === "generating" ? t("stGen") : t("stThinking")))}${live.meta && live.meta.model ? ` · <span dir="ltr">${esc(live.meta.model)}</span>` : ""}</small></div></div>`;
    return `<div class="ah-msg ai" id="ah-live" aria-busy="true">${inner}<small class="muted ah-flag" id="ah-live-st">${esc(live.note || (live.phase === "generating" ? t("stGen") : t("stThinking")))}${live.meta && live.meta.model ? ` · <span dir="ltr">${esc(live.meta.model)}</span>` : ""}</small></div>`;
  }
  function trayHTML() {
    if (!tray.length) return "";
    const cm = chatModel();
    return `<ul class="ah-atts ah-tray" id="ah-tray" aria-label="${esc(t("attTray"))}" aria-live="polite">${tray.map((a) => `<li class="ah-att" data-st="${a.status}" data-lid="${a.lid}">${a.kind === "image" && a.url ? `<img src="${esc(a.url)}" alt="">` : `<span class="ah-att-ic" aria-hidden="true">${ic("doc", "sm")}</span>`}
      <span class="ah-att-t"><span class="ah-att-n" dir="auto">${esc(a.name)}</span><small class="muted">${esc((a.att && a.att.label) || typeLbl(a.name))} · ${esc(sizeTxt(a.size))}${a.att && a.att.pages ? ` · ${UI.num(a.att.pages)} ${en() ? "p." : "ص"}` : ""}</small>
      ${a.status === "up" ? `<progress max="100" value="${Math.round(a.pct || 0)}" aria-label="${esc(t("attUp"))}"></progress>` : a.status === "err" ? `<small class="ah-att-e" role="alert">${esc(a.err)}</small>` : `<small class="ah-att-ok">${ic("check", "sm")} ${esc(t("attOk"))}</small>`}
      ${a.att && a.att.truncated ? `<small class="ah-att-w">${esc(t("attCut"))}</small>` : ""}${a.att && a.att.text === "empty" ? `<small class="ah-att-w">${esc(t("attNoText"))}</small>` : ""}</span>
      <button class="btn ghost sm ah-att-x" type="button" data-rmatt="${a.lid}" aria-label="${esc(t("attRemove"))}: ${esc(a.name)}">${ic("x", "sm")}</button></li>`).join("")}</ul>
      <p class="ah-fine muted ah-attnote" role="note">${ic("lock", "sm")} ${esc(t("attNote", cm.prov || t("modelDefault")))}</p>`;
  }
  function paintTray(box) {
    const w = box.querySelector("#ah-trayw"); if (!w) return;
    w.innerHTML = trayHTML();
    const sb = box.querySelector("#ah-send"); if (sb && !busy) sb.disabled = tray.some((a) => a.status === "up");
  }
  /** upload one picked file to the member's private storage (progress shown); nothing goes to any provider here */
  function uploadOne(box, a) {
    const x = new XMLHttpRequest();
    x.open("POST", `/api/ai-core/attachments?name=${encodeURIComponent(a.name)}${conv && conv.id ? "&conversationId=" + encodeURIComponent(conv.id) : ""}`);
    x.withCredentials = true; x.setRequestHeader("X-Requested-With", "mujtama"); x.setRequestHeader("Content-Type", "application/octet-stream");
    x.upload.onprogress = (e) => { if (e.lengthComputable) { a.pct = (e.loaded / e.total) * 100; const pr = box.querySelector(`[data-lid="${a.lid}"] progress`); if (pr) pr.value = Math.round(a.pct); } };
    x.onload = () => {
      let j = {}; try { j = JSON.parse(x.responseText || "{}"); } catch { /* not JSON */ }
      if (x.status === 200 && j.attachment) { a.status = "ok"; a.id = j.attachment.id; a.att = j.attachment; }
      else { a.status = "err"; a.err = errOf({ code: j.code, message: j.error }).text || t("attFailed"); }
      paintTray(box);
    };
    x.onerror = () => { a.status = "err"; a.err = t("attFailed"); paintTray(box); };
    a.xhr = x; x.send(a.file);
  }
  function addFiles(box, files) {
    for (const f of files) {
      if (tray.length >= 7) { toastT(t("attMax")); break; }
      const a = { lid: ++lidN, file: f, name: f.name || "file", size: f.size || 0, kind: kindOf(f), status: "up", pct: 0 };
      if (a.kind === "image") { try { a.url = URL.createObjectURL(f); } catch { /* no preview */ } }
      tray.push(a); uploadOne(box, a);
    }
    paintTray(box);
  }
  async function removeAtt(box, lid) {
    const a = tray.find((x) => x.lid === lid); if (!a) return;
    tray = tray.filter((x) => x !== a); paintTray(box);
    if (a.status === "up" && a.xhr) { try { a.xhr.abort(); } catch { /* done */ } }
    if (a.id) { try { await api("DELETE", "/api/ai-core/attachments/" + encodeURIComponent(a.id)); } catch { /* swept after 24 h anyway */ } }
    if (a.url) { try { URL.revokeObjectURL(a.url); } catch { /* ok */ } }
  }
  /** switching chats drops the composer's unsent attachments (an upload is tied to the chat it was made in) */
  function clearTray() { const old = tray; tray = []; for (const a of old) { if (a.xhr && a.status === "up") { try { a.xhr.abort(); } catch { /* done */ } } if (a.id) api("DELETE", "/api/ai-core/attachments/" + encodeURIComponent(a.id)).catch(() => { }); if (a.url) { try { URL.revokeObjectURL(a.url); } catch { /* ok */ } } } }
  function paintLog(box) {
    const log = box.querySelector("#ah-log"); if (!log) return;
    const msgs = conv ? conv.messages : [];
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const last = msgs[msgs.length - 1], follow = mode === "chat" && !live && !busy && last && last.role === "assistant" && !last.err && last.content
      ? `<div class="ahc-follow" aria-label="${en() ? "Follow-ups" : "متابعة"}">${T.follows[en() ? 1 : 0].map((x) => `<button class="ahc-chip" type="button" data-follow="${esc(x)}">${ic("sparkle", "sm")} ${esc(x)}</button>`).join("")}</div>` : "";
    log.innerHTML = !msgs.length && !live && mode === "chat" ? emptyHTML() : msgs.map((m, i) => msgHTML(m, i, replyMeta(m))).join("") + liveHTML() + follow;
    if (atEnd || busy) log.scrollTop = log.scrollHeight;
    const sb = box.querySelector("#ah-send"), stp = box.querySelector("#ah-stop");
    if (sb) { sb.hidden = !!busy; sb.disabled = !!busy; } if (stp) { stp.hidden = !busy; stp.disabled = !live || !!live.stopping; }
  }
  /** only the streaming bubble is redrawn (once per frame), so a long reply never re-renders the whole chat on each piece */
  let raf = 0;
  function paintLive(box) {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0; const log = box.querySelector("#ah-log"), el = box.querySelector("#ah-live"); if (!log) return;
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
      if (el) el.outerHTML = liveHTML(); else log.insertAdjacentHTML("beforeend", liveHTML());
      if (atEnd) log.scrollTop = log.scrollHeight;
      const stp = box.querySelector("#ah-stop"); if (stp) stp.disabled = !live || !!live.stopping;
    });
  }
  async function openConv(box, id) { if (busy) return; clearTray(); try { conv = (await api("GET", "/api/ai-core/conversations/" + encodeURIComponent(id))).conversation; setChatHash(); render(box); } catch (e) { toastT(errText(e)); } }
  const newRid = () => { try { if (crypto.randomUUID) return crypto.randomUUID(); } catch { /* old browser */ } const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join(""); };
  /* v2.190 — one streamed turn: POST …/stream (text/event-stream). Read progressively where the browser exposes the body stream (Pi
   * Browser / Chromium do); otherwise read it whole when it ends. Returns the terminal event (done / error) or null when the connection
   * dropped before one arrived. The SAME requestId is used for every reconnect, so the server attaches to (or replays) the same
   * answer — never a second provider request. */
  async function streamOnce(cid, body, onEv, signal) {
    let r;
    try { r = await fetch(`/api/ai-core/conversations/${encodeURIComponent(cid)}/stream`, { method: "POST", credentials: "same-origin", signal, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) }); }
    catch (e) { if (e && e.name === "AbortError") return { ev: "aborted" }; return null; }
    if (!/event-stream/.test(r.headers.get("content-type") || "")) { const j = await r.json().catch(() => ({})); const e = new Error(j.error || t("load")); e.code = j.code || (r.status === 429 ? "rate_limited" : ""); e.status = r.status; e.remedy = j.remedy || null; throw e; }
    let buf = "", end = null;
    const feed = (txt) => {
      buf += txt.replace(/\r\n?/g, "\n"); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const f = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: ?(.*)$/m.exec(f), da = /^data: ?(.*)$/m.exec(f); if (!ev || !da) continue;
        let d; try { d = JSON.parse(da[1]); } catch { continue; }
        onEv(ev[1], d); if (ev[1] === "done" || ev[1] === "error") end = { ev: ev[1], data: d };
      }
    };
    try {
      if (r.body && r.body.getReader && typeof TextDecoder === "function") { const rd = r.body.getReader(), dec = new TextDecoder(); for (;;) { const x = await rd.read(); if (x.done) break; feed(dec.decode(x.value, { stream: true })); } }
      else feed(await r.text());
    } catch (e) { if (e && e.name === "AbortError") return end || { ev: "aborted" }; }
    return end;
  }
  async function send(box, text, retryOf = null) {
    if (busy) return;
    if (!retryOf && tray.some((a) => a.status === "up")) { toastT(t("attWait")); return; }
    busy = true; // synchronous: a second tap while this one runs does nothing
    const rid = retryOf && retryOf.same ? retryOf.rid : newRid();
    // v2.191: the ready attachments go with THIS send (and only now); a refusal before the provider gives them back to the composer
    const sent = retryOf ? retryOf.atts || [] : tray.filter((a) => a.status === "ok");
    const attIds = sent.map((a) => a.id), attView = sent.map((a) => ({ ...(a.att || {}), name: a.name, size: a.size, kind: a.kind, url: a.url, label: a.att && a.att.label }));
    if (!retryOf) { tray = tray.filter((a) => a.status !== "ok"); paintTray(box); }
    const giveBack = () => { if (!retryOf && sent.length) { tray = [...sent, ...tray]; paintTray(box); } };
    live = { rid, text: "", phase: "thinking", meta: null, ac: new AbortController(), stopping: false };
    try {
      if (!conv) { conv = (await api("POST", "/api/ai-core/conversations", {})).conversation; conv.messages = []; S.convs.unshift(conv); setChatHash(); }
      if (!retryOf) conv.messages.push({ role: "user", content: text, ...(attView.length ? { attachments: attView } : {}) });
      else conv.messages = conv.messages.filter((m) => m !== retryOf.msg);
      paintLog(box);
      const onEv = (ev, d) => {
        if (ev === "start") { if (d.provider) live.meta = d; }
        else if (ev === "state") live.phase = d.phase === "generating" ? "generating" : live.text ? "generating" : "thinking";
        else if (ev === "delta") { live.text = d.replace ? d.t : live.text + d.t; live.phase = "generating"; live.note = null; }
        paintLive(box);
      };
      let end = null;
      for (let attempt = 0; attempt < 3 && !end; attempt++) { // the first try + at most 2 reconnects with the SAME id
        if (attempt) { live.note = t("reconnect"); paintLive(box); await new Promise((r) => setTimeout(r, attempt * 900)); }
        end = await streamOnce(conv.id, { content: text, requestId: rid, ...(attIds.length ? { attachments: attIds } : {}) }, onEv, live.ac.signal);
        if (end && end.ev === "aborted") end = null;
        if (live.stopping && !end) break;
      }
      const m0 = live.meta || {};
      if (end && end.ev === "done" && end.data.reply) { const r = end.data.reply; conv.messages.push({ role: "assistant", content: r.content, model: r.model, status: r.status, requestedModel: r.requestedModel, actualModel: r.actualModel, routed: r.routed, cost: r.cost }); }
      else if (end && end.ev === "done") { /* stopped before any text: nothing to keep */ }
      else if (end && end.ev === "error") {
        const d = end.data, e = errOf(d);
        if (d.reply && d.reply.content) conv.messages.push({ role: "assistant", content: d.reply.content, model: d.reply.model || m0.model, status: "partial" });
        conv.messages.push({ role: "assistant", content: e.text, remedy: e.remedy, err: true, retry: d.code === "interrupted" || d.code === "busy" || d.code === "attachment_used" || d.partial ? null : { text, rid, same: false, atts: sent } });
      } else conv.messages.push({ role: "assistant", content: t("lost"), err: true, retry: { text, rid, same: true, atts: sent } });
    } catch (e) {
      if (conv && e && e.status && e.status < 500 && sent.length) { // refused before any provider call: the files were not sent → back to the composer
        const um = conv.messages[conv.messages.length - 1]; if (um && um.role === "user" && !retryOf) conv.messages.pop();
        giveBack(); const ta0 = box.querySelector("#ah-in"); if (ta0 && !ta0.value) ta0.value = text;
      }
      conv && conv.messages.push({ role: "assistant", content: errOf({ code: e.code, message: e.message, remedy: e.remedy }).text, remedy: errOf({ code: e.code, remedy: e.remedy }).remedy, err: true });
    }
    live = null; busy = false; paintLog(box);
    // v2.191: after a send with attachments, read back how the server actually sent each one (image / PDF file / extracted text)
    if (sent.length && conv && conv.id) { try { const fresh = (await api("GET", "/api/ai-core/conversations/" + encodeURIComponent(conv.id))).conversation; if (fresh && !busy) { const keep = conv.messages.filter((m) => m.err); conv = { ...fresh, messages: [...fresh.messages, ...keep.filter((m) => !fresh.messages.some((f) => f.content === m.content && f.role === m.role))] }; paintLog(box); } } catch { /* keep the local view */ } }
    const bar = box.querySelector("#ah-convs"); // the new chat appears in the list (title = its first message, as the server stores it)
    if (bar && conv && !bar.querySelector(`[data-conv="${CSS.escape(conv.id)}"]`)) { if (!conv.title || conv.title === "محادثة جديدة") conv.title = text.slice(0, 60); bar.innerHTML = S.convs.slice(0, 12).map((c) => `<button class="btn ghost sm" type="button" data-conv="${esc(c.id)}"${c.id === conv.id ? ' aria-current="true"' : ""}>${esc(c.title)}</button>`).join(""); }
    const ta = box.querySelector("#ah-in"); if (ta && matchMedia("(pointer:fine)").matches) ta.focus();
  }
  /** «stop»: ask the server to abort the provider request (the reply so far is kept); the stream then ends with «done · cancelled» */
  async function stopLive(box) {
    if (!live || live.stopping) return; live.stopping = true; paintLive(box);
    const l = live;
    try { await fetch(`/api/ai-core/streams/${encodeURIComponent(l.rid)}/cancel`, { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json" }, body: "{}" }); } catch { /* offline: close our side below */ }
    setTimeout(() => { if (live === l) l.ac.abort(); }, 4000); // the server answers «cancelled» within a moment; if not, close our side
  }
  async function copyCode(btn) {
    const code = btn.dataset.copymsg !== undefined ? (conv && conv.messages[Number(btn.dataset.copymsg)] || {}).content || "" : btn.closest(".ah-code")?.querySelector("code")?.textContent || "";
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch { /* Pi Browser / insecure frame: fall back */ }
    if (!ok) { const ta = document.createElement("textarea"); ta.value = code; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { ok = document.execCommand("copy"); } catch { ok = false; } ta.remove(); }
    const old = btn.innerHTML; btn.textContent = ok ? t("copied") : t("copy"); btn.dataset.done = ok ? "1" : ""; setTimeout(() => { btn.innerHTML = old; delete btn.dataset.done; }, 1500);
  }
  async function loadCaps(det) {
    const slot = det.querySelector("[data-caps]"); if (det.dataset.loaded) return; det.dataset.loaded = "1";
    try {
      const r = await api("GET", `/api/ai-core/connections/${encodeURIComponent(det.dataset.cid)}/capabilities${det.dataset.model ? "?model=" + encodeURIComponent(det.dataset.model) : ""}`);
      const chipOf = (st) => `<span class="ah-chip ${st === "supported" ? "ok" : st === "partial" ? "part" : "warn"}" data-cap="${esc(st)}">${esc(pick(r.statuses[st]))}</span>`;
      const yn = (v) => (v === true ? t("capYes") : v === false ? t("capNo") : t("capUnk"));
      slot.innerHTML = `<ul class="ah-capl">${Object.keys(r.features).map((k) => { const f = r.features[k]; return `<li data-feature="${esc(k)}"><span class="ah-grow">${esc(pick(r.labels[k]))}<small class="muted">${esc(t("capModel"))}: ${esc(yn(f.model))}</small></span>${chipOf(f.effective)}</li>`; }).join("")}</ul><p class="ah-fine muted">${esc(t("capsX"))}</p>`;
    } catch (e) { det.dataset.loaded = ""; slot.textContent = errText(e); }
  }
  function wire(box) {
    if (!box._ahWired) { box._ahWired = 1; box.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.oauth) { b.disabled = true; b.textContent = t("opening"); try { const r = await api("POST", "/api/ai-core/oauth/" + b.dataset.oauth + "/start", { external: oauthExternal() }); if (!/^https:\/\/openrouter\.ai\//.test(r.url)) throw new Error(t("load")); await openOAuth(r.url, b); } catch (x) { toastT(errText(x)); b.disabled = false; b.textContent = t("oneTap"); } return; }
      if (b.dataset.del) { if (!confirm(t("delQ"))) return; b.disabled = true; try { await api("DELETE", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.del)); toastT(t("removed")); view0(); } catch (x) { toastT(errText(x)); b.disabled = false; } return; }
      if (b.dataset.def) { try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.def), { isDefault: true }); toastT(t("saved")); view0(); } catch (x) { toastT(errText(x)); } return; }
      if (b.dataset.rep) { const c = S.conns.find((x) => x.id === b.dataset.rep), p = S.providers.find((x) => x.id === c.provider); const slot = b.closest("[data-conn]").querySelector("[data-slot]"); slot.innerHTML = keyForm(p, c.id); wireForms(slot); return; }
      if (b.dataset.models) {
        const slot = b.closest("[data-conn]").querySelector("[data-slot]"); b.disabled = true;
        try {
          const r = await api("GET", "/api/ai-core/connections/" + encodeURIComponent(b.dataset.models) + "/models");
          slot.innerHTML = `<label class="ah-lbl">${esc(t("model"))}<select dir="ltr">${r.models.filter((m) => m.selectable || m.id === r.current).map((m) => `<option value="${esc(m.id)}"${m.id === r.current ? " selected" : ""}>${esc(m.name || m.id)}${m.free ? " · " + esc(t("zero")) : ""}</option>`).join("")}</select></label><div data-route></div>`;
          const showRoute = (id) => { slot.querySelector("[data-route]").innerHTML = routeNote(r.models.find((m) => m.id === id)); };
          showRoute(r.current);
          slot.querySelector("select").addEventListener("change", async (ev) => { showRoute(ev.target.value); try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(r.connection), { defaultModel: ev.target.value }); toastT(t("saved")); } catch (x) { toastT(errText(x)); } });
        } catch (x) { toastT(errText(x)); } finally { b.disabled = false; } return;
      }
      if (b.hasAttribute("data-copy")) return copyCode(b);
      if (b.id === "ah-stop") return stopLive(box);
      if (b.id === "ah-attach") { box.querySelector("#ah-file")?.click(); return; }
      if (b.dataset.rmatt) return removeAtt(box, Number(b.dataset.rmatt));
      if (b.dataset.retry !== undefined && conv && !busy) { const m = conv.messages[Number(b.dataset.retry)]; if (m && m.retry) send(box, m.retry.text, { ...m.retry, msg: m }); return; }
      if (b.id === "ah-new") { if (busy) return; clearTray(); conv = null; setChatHash(); render(box); box.querySelector("#ah-in")?.focus(); return; }
      if (b.dataset.conv) return openConv(box, b.dataset.conv);
      if (b.id === "ah-delc" && conv && !busy) { try { await api("DELETE", "/api/ai-core/conversations/" + encodeURIComponent(conv.id)); S.convs = S.convs.filter((c) => c.id !== conv.id); conv = null; setChatHash(); toastT(t("removed")); render(box); } catch (x) { toastT(errText(x)); } }
    }); }
    wireForms(box);
    const ta = box.querySelector("#ah-in");
    if (ta) {
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); box.querySelector("#ah-cf").requestSubmit(); } });
      box.querySelector("#ah-cf").addEventListener("submit", (e) => { e.preventDefault(); const v = ta.value.trim(); if ((!v && !tray.some((a) => a.status === "ok")) || busy) return; if (tray.some((a) => a.status === "up")) { toastT(t("attWait")); return; } ta.value = ""; ta.style.height = ""; send(box, v); });
      const fi = box.querySelector("#ah-file"); if (fi) fi.addEventListener("change", () => { const fl = [...(fi.files || [])]; fi.value = ""; if (fl.length) addFiles(box, fl); });
      paintTray(box);
      ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = Math.min(180, ta.scrollHeight) + "px"; });
      const det = box.querySelector("#ah-caps"); if (det) det.addEventListener("toggle", () => { if (det.open) loadCaps(det); });
      paintLog(box);
    }
  }
  function wireForms(root, onDone) {
    root.querySelectorAll("form.ah-kf").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault(); const btn = f.querySelector("[type=submit]"), err = f.querySelector(".ah-err"), key = f.elements.key.value.trim(); if (!key) return;
      btn.disabled = true; btn.textContent = t("checking"); err.textContent = "";
      try {
        const r = f.dataset.cid ? await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(f.dataset.cid) + "/key", { key })
          : await api("POST", "/api/ai-core/connections", { provider: f.dataset.key, key, label: f.elements.label?.value || undefined });
        f.reset(); toastT(t("saved")); if (onDone) onDone(r); else view0();
      } catch (x) { err.textContent = errText(x); btn.disabled = false; btn.textContent = t("save"); }
    }));
  }

  async function adminView() {
    view.innerHTML = `<div class="wrap ah" data-noi18n><h2>${esc(t("admin"))}</h2><div id="ah-box" aria-busy="true"><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ah-box");
    let a; try { a = await api("GET", "/api/admin/ai-core"); } catch (e) { box.removeAttribute("aria-busy"); box.innerHTML = `<p class="muted">${esc(errText(e))}</p>`; return; }
    box.removeAttribute("aria-busy");
    box.innerHTML = `<section class="card"><p>${esc(t("vault"))}: <b>${esc(a.vault.configured ? t("vOn") : t("vOffS"))}</b>${a.vault.configured ? ` · ${esc(t("ver"))} ${UI.num(a.vault.keyVersion)}` : ""}</p><p class="ah-fine muted">${esc(t("noKeys"))}</p></section>
      <section class="card"><h3>${esc(t("providers"))}</h3><div class="list flat">${a.providers.map((p) => `<div class="ah-adm-p" data-adm="${esc(p.id)}"><label class="ah-row"><span class="ah-grow"><b>${esc(p.name)}</b><small class="muted"> · ${UI.num(p.connections)} ${esc(t("conns"))} · ${esc(p.adapter === "openai_compatible" ? t("compat") : t("native"))}</small></span><input type="checkbox" data-en="${esc(p.id)}"${p.enabled ? " checked" : ""}></label>
        <small class="muted">${esc(t("integ"))}: ${esc(p.integration && p.integration.status === "unsupported" ? t("unsupported") : p.integration && p.integration.realTested ? t("ok") : t("mock"))}${p.byStatus ? " · " + Object.entries(p.byStatus).map(([k, v]) => `${esc(k)} ${UI.num(v)}`).join(" · ") : ""}</small>
        ${p.checks7d && (p.checks7d.ok || p.checks7d.fail) ? `<small class="muted" dir="auto">7d: ${UI.num(p.checks7d.ok)} ✓ · ${UI.num(p.checks7d.fail)} ✗${p.checks7d.avgMs != null ? ` · ${UI.num(p.checks7d.avgMs)} ${esc(t("ms"))}` : ""}${Object.keys(p.checks7d.codes || {}).length ? " · " + Object.entries(p.checks7d.codes).map(([k, v]) => `${esc(k)} ${UI.num(v)}`).join(", ") : ""}</small>` : ""}
        ${p.errors7d && Object.keys(p.errors7d).length ? `<small class="muted">${esc(t("err"))}: ${Object.entries(p.errors7d).map(([k, v]) => `${esc(k)} ${UI.num(v)}`).join(", ")} · ${UI.num(p.requests7d || 0)} ${esc(t("req"))}</small>` : ""}</div>`).join("")}</div>${a.note ? `<p class="ah-fine muted">${esc(a.note)}</p>` : ""}</section>
      <section class="card"><h3>${esc(t("today"))}</h3>${a.today.length ? a.today.map((x) => `<p class="ah-row"><span class="ah-grow" dir="ltr">${esc(x.provider)}</span>${UI.num(x.requests)} · ${UI.num(x.members)}</p>`).join("") : "<p class='muted'>—</p>"}</section>
      <section class="card"><h3>${esc(t("hooks"))}</h3>${a.consumers.map((c) => `<p class="ah-row"><span class="ah-grow">${esc(c.world || c.title)}</span><small class="muted">${esc(c.status === "planned" ? t("planned") : c.status)}</small></p>`).join("")}</section>`;
    box.querySelectorAll("[data-en]").forEach((x) => x.addEventListener("change", async () => { x.disabled = true; try { await api("PUT", "/api/admin/ai-core/providers/" + encodeURIComponent(x.dataset.en), { enabled: x.checked }); toastT(t("saved")); } catch (e) { toastT(errText(e)); x.checked = !x.checked; } finally { x.disabled = false; } }));
  }

  /* ---------- v2.192 — the AI chat as its own full-screen page (#/aihub/chat[/id|new]): a top bar (back · title + model · chats · new),
   * the conversation filling the screen, and a docked composer made for writing (16px text, grows to 40% of the screen, draft kept,
   * a character count near the limit). The hub keeps a launcher card. Same endpoints, same streaming, same attachments. ---------- */
  let mode = "hub";
  const chatOff = () => { document.body.classList.remove("ahc-on"); if (vvOff) { vvOff(); vvOff = null; } };
  let vvOff = null;
  addEventListener("hashchange", () => { if (!/^#\/aihub\/chat(\/|$|\?)/.test(location.hash)) { mode = "hub"; chatOff(); } });
  const setChatHash = () => { if (mode !== "chat") return; try { history.replaceState(null, "", "#/aihub/chat" + (conv && conv.id ? "/" + encodeURIComponent(conv.id) : "")); } catch { /* ok */ } };
  const DKEY = "mp.ahc.draft";
  const convBtns = () => (S.convs.length ? S.convs.slice(0, 30).map((c) => `<button class="btn ghost sm" type="button" data-conv="${esc(c.id)}"${conv && conv.id === c.id ? ' aria-current="true"' : ""}>${esc(c.title)}</button>`).join("") : `<small class="muted">${esc(t("noChats"))}</small>`);
  function chatLauncher() {
    if (!canUse()) return "";
    const has = S.conns.some((c) => c.status === "active" && c.hasCredential), cm = chatModel();
    return `<section class="card ah-launch"><div class="ah-row"><span class="ah-launch-ic" aria-hidden="true">${ic("comment")}</span><div class="ah-grow"><h3>${esc(t("chatTitle"))}</h3><small class="muted">${esc(t("chatHero"))}</small></div></div>
      ${!has ? `<p class="ah-fine">${esc(t("needConn"))}</p><a class="btn ghost sm" href="#/aihub/providers">${esc(t("navProv"))}</a>` : `<p class="ah-fine ah-chatmodel">${ic("sparkle", "sm")} <span>${esc(t("modelNow"))}: <b dir="ltr">${esc(cm.model || t("modelDefault"))}</b></span></p>
      <div class="ah-acts"><a class="btn ah-cta" href="#/aihub/chat/new">${ic("pen", "sm")} ${esc(t("newChat"))}</a></div>
      ${S.convs.length ? `<div class="ah-recent">${S.convs.slice(0, 5).map((c) => `<a class="ah-recent-i" href="#/aihub/chat/${esc(c.id)}">${ic("comment", "sm")}<span dir="auto">${esc(c.title)}</span></a>`).join("")}</div>` : ""}`}</section>`;
  }
  function emptyHTML() {
    const h = new Date().getHours(), u = (DB.users || []).find((x) => x.id === DB.me), first = u && u.name ? String(u.name).split(/\s+/)[0] : "";
    const cats = T.cats[en() ? 1 : 0];
    return `<div class="ahc-empty"><span class="ahc-empty-ic" aria-hidden="true">${ic("sparkle", "lg")}</span><h3 dir="auto">${esc(t(h >= 4 && h < 12 ? "gm" : "ge"))}${first ? (en() ? ", " : "، ") + esc(first) : ""}</h3><p class="muted">${esc(t("gq"))}</p>
      <div class="ahc-cats">${cats.map(([icn, name, pr], k) => `<button class="ahc-cat" type="button" data-sug="${esc(pr.trim())}" data-k="${k}"><span class="ahc-cat-ic" aria-hidden="true">${ic(icn, "sm")}</span><b>${esc(name)}</b><small class="muted" dir="auto">${esc(pr.trim())}…</small></button>`).join("")}</div>
      <p class="ahc-hint muted"><small>${esc(t("emptyX"))}</small></p></div>`;
  }
  const readTime = (txt) => { const w = String(txt || "").split(/\s+/).length; return w > 160 ? `<small class="muted ahc-rt">${ic("clock", "sm")} ${esc(t("readMin", UI.num(Math.max(1, Math.round(w / 180)))))}</small>` : ""; };
  let speaking = -1;
  function speak(box, i) {
    const ss = window.speechSynthesis; if (!ss) return;
    ss.cancel(); if (speaking === i) { speaking = -1; paintLog(box); return; }
    const m = conv && conv.messages[i]; if (!m) return;
    const plain = String(m.content).replace(/```[\s\S]*?```/g, " ").replace(/[*#>`_[\]()-]/g, " ").replace(/https?:\S+/g, " ");
    const u = new SpeechSynthesisUtterance(plain); u.lang = /[\u0600-\u06FF]/.test(plain) ? "ar-SA" : "en-US"; u.rate = 1;
    u.onend = u.onerror = () => { if (speaking === i) { speaking = -1; if (box.isConnected) paintLog(box); } };
    speaking = i; ss.speak(u); paintLog(box);
  }
  const MOODS = ["glow", "stars", "dusk", "calm"];
  const moodNow = () => { try { const v = localStorage.getItem("mp.ahc.mood"); return MOODS.includes(v) ? v : "glow"; } catch { return "glow"; } };
  async function chatView(arg) {
    mode = "chat"; document.body.classList.add("ahc-on");
    view.innerHTML = `<div class="ahc" id="ahc" data-noi18n aria-busy="true"><header class="ahc-top"><a class="ahc-ib ahc-back" href="#/aihub" aria-label="${esc(t("back"))}">${ic("arrowUp")}</a><div class="ahc-ttl"><b>${esc(t("chatTitle"))}</b></div></header><div class="ahc-log"><div class="skel"></div><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ahc"); fitVV(box);
    const fail = (title, text, action) => { box.removeAttribute("aria-busy"); box.querySelector(".ahc-log").innerHTML = UI.empty({ title, text, action }); };
    if (!on()) return fail(t("signIn"), "", "");
    try {
      const [st, pv, cs, cv, us] = await Promise.all([api("GET", "/api/ai-core/state"), api("GET", "/api/ai-core/providers"), api("GET", "/api/ai-core/connections"), api("GET", "/api/ai-core/conversations"), api("GET", "/api/ai-core/usage")]);
      S = { st, providers: pv.providers, conns: cs.connections, convs: cv.conversations, usage: us };
      if (arg === "new") { if (!busy) { clearTray(); conv = null; } }
      else if (arg && (!conv || conv.id !== arg) && !busy) { try { conv = (await api("GET", "/api/ai-core/conversations/" + encodeURIComponent(arg))).conversation; } catch { conv = null; } }
    } catch (e) { return fail(t("load"), errText(e), `<a class="btn" href="#/aihub">${esc(t("navHome"))}</a>`); }
    if (mode !== "chat" || !box.isConnected) return;
    box.removeAttribute("aria-busy");
    if (!canUse() || !S.conns.some((c) => c.status === "active" && c.hasCredential)) return fail(!canUse() ? t("plus") : t("noConns"), !canUse() ? t("plusX") : t("needConn"), `<a class="btn" href="${!canUse() ? "#/membership" : "#/aihub/providers"}">${esc(!canUse() ? t("plusGo") : t("navProv"))}</a>`);
    setChatHash(); renderChat(box);
  }
  /** keep the page exactly the visible height, so the on-screen keyboard never covers the composer */
  function fitVV(box) {
    const vv = window.visualViewport; if (!vv) return;
    const f = () => { if (box.isConnected) box.style.height = vv.height + "px"; };
    f(); vv.addEventListener("resize", f); vvOff = () => { vv.removeEventListener("resize", f); };
  }
  function renderChat(box) {
    const cm = chatModel(), title = conv && conv.title && conv.title !== "محادثة جديدة" ? conv.title : t("chatTitle");
    const draft = (() => { try { return sessionStorage.getItem(DKEY) || ""; } catch { return ""; } })();
    box.innerHTML = `<header class="ahc-top"><a class="ahc-ib ahc-back" href="#/aihub" aria-label="${esc(t("back"))}">${ic("arrowUp")}</a>
      <div class="ahc-ttl"><b dir="auto">${esc(title)}</b><small class="muted" id="ah-model" data-model="${esc(cm.model || "")}">${ic("sparkle", "sm")} <span dir="ltr">${esc(cm.model || t("modelDefault"))}</span></small></div>
      <button class="ahc-ib" type="button" id="ahc-hist" aria-expanded="false" aria-controls="ahc-histp" aria-label="${esc(t("history"))}">${ic("list")}</button>
      <button class="ahc-ib" type="button" id="ahc-mood" aria-expanded="false" aria-controls="ahc-moodp" aria-label="${esc(t("mood"))}" title="${esc(t("mood"))}">${ic("palette")}</button>
      <button class="ahc-ib" type="button" id="ah-new" aria-label="${esc(t("newChat"))}" title="${esc(t("newChat"))}">${ic("pen")}</button></header>
      <div class="ahc-moodp" id="ahc-moodp" hidden role="group" aria-label="${esc(t("mood"))}">${MOODS.map((k) => `<button class="ahc-sw" type="button" data-mood="${k}" aria-pressed="${moodNow() === k}"><span class="ahc-sw-c" data-m="${k}" aria-hidden="true"></span>${esc(pick(T.moods[k]))}</button>`).join("")}</div>
      <div class="ahc-histp" id="ahc-histp" hidden><div class="ah-row"><b class="ah-grow">${esc(t("history"))}</b><button class="btn ghost sm" type="button" id="ahc-hclose">${esc(t("closeHist"))}</button></div>
        <div class="ahc-hlist" id="ah-convs">${convBtns()}</div>
        ${cm.c ? `<details class="ah-capbox" id="ah-caps" data-cid="${esc(cm.c.id)}" data-model="${esc(cm.model || "")}"><summary>${esc(t("capsTitle"))}</summary><div data-caps>${esc(t("capsLoad"))}</div></details>` : ""}
        ${conv ? `<button class="btn ghost sm ah-danger" type="button" id="ah-delc">${esc(t("delChat"))}</button>` : ""}</div>
      <div class="ahc-log ah-log" id="ah-log" role="log" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
      <button class="ahc-down" type="button" id="ahc-down" hidden aria-label="${esc(t("toBottom"))}">${ic("arrowUp", "sm")}</button>
      <div class="ahc-dock"><div class="ah-trayw" id="ah-trayw"></div>
        <form class="ah-cf ahc-cf" id="ah-cf"><input type="file" id="ah-file" class="ah-sr" accept="${ACCEPT}" multiple tabindex="-1" aria-hidden="true"><button class="btn ghost ah-att-btn" id="ah-attach" type="button" aria-label="${esc(t("attach"))}" title="${esc(t("attach"))}">${ic("clip")}</button><label class="ah-sr" for="ah-in">${esc(t("ph"))}</label><textarea id="ah-in" rows="1" dir="auto" maxlength="8000" placeholder="${esc(t("ph"))}" enterkeyhint="enter" autocomplete="off">${esc(draft)}</textarea><button class="btn ah-send" id="ah-send" type="submit" aria-label="${esc(t("send"))}">${ic("arrowUp")}</button><button class="btn ah-stop" id="ah-stop" type="button" hidden>${esc(t("stop"))}</button></form>
        <p class="ahc-foot"><small class="muted">${esc(t("costByYou"))}</small><small class="ahc-cnt" id="ahc-cnt" aria-live="polite"></small></p></div>`;
    paint(box); wire(box);
    if (!box._ahcWired) {
      box._ahcWired = 1;
      box.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const hp = box.querySelector("#ahc-histp"), hb = box.querySelector("#ahc-hist");
        if (b.id === "ahc-hist" || b.id === "ahc-hclose") { const open = hp.hidden; hp.hidden = !open; hb.setAttribute("aria-expanded", String(open)); return; }
        if (b.dataset.copymsg !== undefined) { copyCode(b); return; }
        if (b.dataset.speak !== undefined) { speak(box, Number(b.dataset.speak)); return; }
        if (b.dataset.follow && !busy) { try { navigator.vibrate && navigator.vibrate(8); } catch { /* ok */ } send(box, b.dataset.follow); return; }
        if (b.id === "ahc-mood") { const mp = box.querySelector("#ahc-moodp"), open = mp.hidden; mp.hidden = !open; b.setAttribute("aria-expanded", String(open)); return; }
        if (b.dataset.mood) { box.dataset.mood = b.dataset.mood; try { localStorage.setItem("mp.ahc.mood", b.dataset.mood); } catch { /* ok */ } for (const x of box.querySelectorAll("[data-mood]")) x.setAttribute("aria-pressed", String(x === b)); return; }
        if (b.id === "ahc-down") { const lg = box.querySelector("#ah-log"); lg.scrollTop = lg.scrollHeight; return; }
        if (b.dataset.sug) { const ta = box.querySelector("#ah-in"); ta.value = b.dataset.sug + " "; ta.dispatchEvent(new Event("input")); ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ok */ } }
      });
    }
    const ta = box.querySelector("#ah-in"), cnt = box.querySelector("#ahc-cnt");
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(Math.round((box.clientHeight || innerHeight) * 0.4), ta.scrollHeight) + "px"; const left = 8000 - ta.value.length; cnt.textContent = left <= 1000 ? t("charsLeft", UI.num(left)) : ""; try { sessionStorage.setItem(DKEY, ta.value); } catch { /* private mode */ } };
    ta.addEventListener("input", grow); grow();
    box.querySelector("#ah-cf").addEventListener("submit", () => { try { sessionStorage.removeItem(DKEY); } catch { /* ok */ } setTimeout(() => { cnt.textContent = ""; }, 0); });
    const log = box.querySelector("#ah-log"); log.scrollTop = log.scrollHeight;
    box.dataset.mood = moodNow();
    const dn = box.querySelector("#ahc-down"); log.addEventListener("scroll", () => { dn.hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 320; }, { passive: true });
    box.querySelector("#ah-cf").addEventListener("submit", () => { try { navigator.vibrate && navigator.vibrate(8); } catch { /* ok */ } });
    if (matchMedia("(pointer:fine)").matches) ta.focus();
  }

  /* ---------- v2.189 phase 2: the hub's own pages — providers, my connections, add, details (test / re-link / delete), available
   * models, default connection + model. Every button calls a real, tested endpoint (server/test/ai-core-phase2-v2189.test.js). ---------- */
  function nav(cur) {
    const L = [["hub", "#/aihub", "navHome"], ["chat", "#/aihub/chat", "navHub"], ["providers", "#/aihub/providers", "navProv"], ["connections", "#/aihub/connections", "navConn"], ["defaults", "#/aihub/defaults", "navDef"]];
    return `<nav class="ah-nav" aria-label="${esc(t("title"))}">${L.map(([k, h, l]) => `<a class="btn ghost sm" href="${h}"${k === cur ? ' aria-current="page"' : ""}>${esc(t(l))}</a>`).join("")}</nav>`;
  }
  const stateOf = (c) => (!c ? "notConnected" : c.state === "needs_relink" ? "needsRelink" : c.state === "error" ? "error" : "connected");
  const stateChip = (c) => { const k = stateOf(c); return `<span class="ah-chip ${k === "connected" ? "ok" : "warn"}" data-state="${k}">${ic(k === "connected" ? "check" : "alert", "sm")} ${esc(t(k))}</span>`; };
  const pname = (id) => (P2.providers.find((p) => p.id === id) || { name: id }).name;
  const P2 = { providers: [], conns: [] };
  async function page(cur, title, fill) {
    mode = "hub"; chatOff();
    view.innerHTML = `<div class="wrap ah" data-noi18n>${head()}${nav(cur)}<h3 class="ah-h">${esc(title)}</h3><div id="ah-box" aria-busy="true"><div class="skel"></div></div></div>`;
    const box = view.querySelector("#ah-box");
    if (!on()) { box.removeAttribute("aria-busy"); box.innerHTML = UI.empty({ title: t("signIn"), text: "" }); return; }
    try {
      const [pv, cs] = await Promise.all([api("GET", "/api/ai-core/providers"), api("GET", "/api/ai-core/connections")]);
      P2.providers = pv.providers; P2.conns = cs.connections;
      box.removeAttribute("aria-busy"); await fill(box); paint(box);
    } catch (e) { box.removeAttribute("aria-busy"); box.innerHTML = UI.empty({ title: t("load"), text: errText(e), action: `<a class="btn" href="${esc(location.hash)}">${esc(t("retry"))}</a>` }); }
  }
  const consumerCard = () => { const n = (P2.providers[0] || {}).consumerNote; return n ? `<section class="card ah-note" role="note">${ic("info", "sm")}<span><b>${esc(t("consumer"))}</b><br><small>${esc(pick(n))}</small></span></section>` : ""; };
  function providersPage() {
    return page("providers", t("navProv"), (box) => {
      box.innerHTML = consumerCard() + P2.providers.map((p) => {
        const mine = P2.conns.filter((c) => c.provider === p.id), best = mine.find((c) => c.state === "connected") || mine[0] || null;
        const steps = (en() && p.en && p.en.steps) || p.steps || [], blurb = (en() && p.en && p.en.blurb) || p.blurb;
        const integ = p.integration || {};
        return `<article class="card ah-p" data-prov="${esc(p.id)}"><div class="ah-row">${mono(p)}<div class="ah-grow"><h4>${esc(p.name)} <small class="muted">${esc(p.maker)}</small></h4>
          <small class="muted">${esc(t("adapterL"))}: ${esc(p.adapter === "openai_compatible" ? t("compat") : t("native"))}</small></div>${p.unsupported ? `<span class="ah-chip warn">${esc(t("unsupported"))}</span>` : stateChip(best)}</div>
          <p class="ah-blurb muted">${esc(blurb)}</p>
          ${p.unsupported ? "" : `<p class="ah-fine">${ic("info", "sm")} <span>${esc(t("integ"))}: ${esc(integ.realTested ? t("ok") : t("mock"))}</span></p>`}
          ${steps.length ? `<details class="ah-key"><summary>${esc(t("howTo"))}</summary><ol class="ah-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></details>` : ""}
          <div class="ah-acts">${p.available ? `<a class="btn sm" href="#/aihub/add/${esc(p.id)}">${esc(t("addFor", p.name))}</a>` : ""}${(integ.docs || []).slice(0, 1).map((u) => `<a class="btn ghost sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t("docs"))}</a>`).join("")}${mine.length ? `<a class="btn ghost sm" href="#/aihub/connections">${esc(t("navConn"))} (${UI.num(mine.length)})</a>` : ""}</div></article>`;
      }).join("");
    });
  }
  function connRow(c) {
    return `<a class="card ah-linked ah-row" href="#/aihub/connection/${esc(c.id)}" data-conn-row="${esc(c.id)}">${mono(P2.providers.find((p) => p.id === c.provider) || { name: c.provider })}<span class="ah-grow"><b>${esc(c.label || pname(c.provider))}${c.isDefault ? ` <span class="ah-tag">${esc(t("def"))}</span>` : ""}</b>
      <small class="muted"><span dir="ltr">${esc(c.masked || "—")}</span>${c.defaultModel ? ` · <span dir="ltr">${esc(c.defaultModel)}</span>` : ""}</small></span>${stateChip(c)}</a>`;
  }
  function connectionsPage() {
    return page("connections", t("navConn"), (box) => {
      box.innerHTML = P2.conns.length ? P2.conns.map(connRow).join("") : UI.empty({ title: t("noConns"), text: t("needConn"), action: `<a class="btn" href="#/aihub/providers">${esc(t("navProv"))}</a>` });
    });
  }
  function addPage(pid) {
    return page("providers", t("add"), (box) => {
      const p = P2.providers.find((x) => x.id === pid);
      if (!p || !p.available) { box.innerHTML = UI.empty({ title: t("notFound"), text: p ? (p.note || p.blurb) : "", action: `<a class="btn" href="#/aihub/providers">${esc(t("navProv"))}</a>` }); return; }
      box.innerHTML = `<article class="card ah-p" data-add="${esc(p.id)}"><div class="ah-row">${mono(p)}<div class="ah-grow"><h4>${esc(t("addFor", p.name))}</h4><small class="muted">${esc(t("billing"))}</small></div></div>
        <p class="ah-fine">${ic("lock", "sm")} <span>${esc(t("noChat"))}</span></p>${costNote(p)}
        ${p.auth === "oauth_pkce" ? `<button class="btn ah-cta" type="button" data-oauth="${esc(p.id)}">${ic("sparkle", "sm")} ${esc(t("oneTap"))}</button>` : keyForm(p).replace("<details class=\"ah-key\">", "<details class=\"ah-key\" open>")}</article>${consumerCard()}`;
      wireForms(box, (r) => { location.hash = r && r.connection ? "#/aihub/connection/" + r.connection.id : "#/aihub/connections"; });
      box.querySelector("[data-oauth]")?.addEventListener("click", (e) => oauthGo(e.currentTarget));
    });
  }
  async function oauthGo(b, connectionId) {
    b.disabled = true; const label = b.textContent; b.textContent = t("opening");
    try { const r = await api("POST", "/api/ai-core/oauth/" + encodeURIComponent(b.dataset.oauth || "openrouter") + "/start", { ...(connectionId ? { connectionId } : {}), external: oauthExternal() }); if (!/^https:\/\/openrouter\.ai\//.test(r.url)) throw new Error(t("load")); await openOAuth(r.url, b, label); }
    catch (x) { toastT(errText(x)); b.disabled = false; b.textContent = label; }
  }
  /* v2.191.1: Pi Browser runs the app inside a frame and openrouter.ai refuses to load in one (X-Frame-Options SAMEORIGIN,
   * net::ERR_BLOCKED_BY_RESPONSE). In Pi Browser or any frame the consent page opens in the system browser; the server binds the
   * link to the member through the single-use state, so it lands even though that browser isn't signed in. Back here we refresh
   * when the member returns (visibility) and poll briefly until the new connection shows up. */
  function oauthExternal() {
    const PA = typeof PiAdapter !== "undefined" ? PiAdapter : null;
    let framed = false; try { framed = window.self !== window.top; } catch { framed = true; }
    return framed || !!(PA && PA.inPiBrowser());
  }
  async function openOAuth(url, b, label) {
    if (!oauthExternal()) { location.assign(url); return; }
    let opened = false;
    const PA = typeof PiAdapter !== "undefined" ? PiAdapter : null;
    try { if (PA) await PA.init(); if (window.Pi && typeof window.Pi.openUrlInSystemBrowser === "function") { await window.Pi.openUrlInSystemBrowser(url); opened = true; } } catch { opened = false; }
    if (!opened) { try { opened = !!window.open(url, "_blank", "noopener"); } catch { opened = false; } }
    if (!opened) { location.assign(url); return; }
    if (b) { b.disabled = false; b.textContent = label || t("oneTap"); }
    toastT(t("extOpen"));
    watchLink();
  }
  let linkWatch = null;
  function watchLink() {
    if (linkWatch) linkWatch.stop();
    const before = new Set(((P2 && P2.conns) || (S && S.conns) || []).map((c) => c.id + "|" + (c.updatedAt || "")));
    const until = Date.now() + 10 * 60e3; let tm = 0, done = false;
    const check = async () => {
      if (done) return;
      try {
        const cs = await api("GET", "/api/ai-core/connections"), fresh = (cs.connections || []).find((c) => c.method === "oauth" && !before.has(c.id + "|" + (c.updatedAt || "")));
        if (fresh) { stop(); toastT(t("linkedOk", pname(fresh.provider))); if (/^#\/aihub/.test(location.hash)) { location.hash = "#/aihub/connection/" + fresh.id; } return; }
      } catch { /* keep waiting */ }
      if (Date.now() < until) tm = setTimeout(check, 4000); else stop();
    };
    const vis = () => { if (document.visibilityState === "visible") { clearTimeout(tm); check(); } };
    function stop() { done = true; clearTimeout(tm); document.removeEventListener("visibilitychange", vis); linkWatch = null; }
    document.addEventListener("visibilitychange", vis);
    tm = setTimeout(check, 4000); linkWatch = { stop };
  }
  const resultHtml = (r) => `<div class="ah-result ${r.ok ? "good" : "bad"}" role="status"><p class="ah-row"><b class="ah-grow">${esc(r.ok ? t("okRes") : t("failRes"))}</b><small class="muted" dir="ltr">${UI.num(r.latencyMs)} ${esc(t("ms"))}</small></p>
    ${r.ok ? "" : `<p>${esc(r.message || "")}</p>${r.remedy ? `<p class="ah-fine"><b>${esc(t("remedyL"))}:</b> ${esc(r.remedy)}</p>` : ""}`}
    <ol class="ah-stages">${(r.stages || []).map((s) => `<li data-ok="${s.skipped ? "skip" : s.ok ? "1" : "0"}">${esc(pick(T.st[s.stage]) || s.stage)} — ${esc(s.skipped ? t("skipped") : s.ok ? t("ok") : s.message || s.code)}${s.latencyMs != null && !s.skipped ? ` <small class="muted" dir="ltr">${UI.num(s.latencyMs)} ${esc(t("ms"))}</small>` : ""}</li>`).join("")}</ol>
    ${r.liveNote ? `<p class="ah-fine muted">${esc(r.liveNote)}</p>` : ""}</div>`;
  function connectionPage(id) {
    return page("connections", t("details"), async (box) => {
      let c; try { c = (await api("GET", "/api/ai-core/connections/" + encodeURIComponent(id))).connection; } catch (e) { box.innerHTML = UI.empty({ title: t("notFound"), text: errText(e), action: `<a class="btn" href="#/aihub/connections">${esc(t("navConn"))}</a>` }); return; }
      const p = P2.providers.find((x) => x.id === c.provider) || { name: c.provider, id: c.provider };
      const lc = c.lastCheck, le = c.lastError;
      box.innerHTML = `<article class="card ah-p" data-detail="${esc(c.id)}"><div class="ah-row">${mono(p)}<div class="ah-grow"><h4>${esc(c.label || p.name)}${c.isDefault ? ` <span class="ah-tag">${esc(t("def"))}</span>` : ""}</h4><small class="muted">${esc(p.name)}</small></div>${stateChip(c)}</div>
        <dl class="ah-dl"><dt>${esc(t("masked"))}</dt><dd dir="ltr">${esc(c.masked || "—")}</dd><dt>${esc(t("method"))}</dt><dd>${esc(c.method === "oauth" ? t("mOauth") : t("mKey"))}</dd>
        <dt>${esc(t("model"))}</dt><dd dir="ltr">${esc(c.defaultModel || "—")}</dd><dt>${esc(t("created"))}</dt><dd>${esc(dfmt(c.createdAt))}</dd><dt>${esc(t("keyUpd"))}</dt><dd>${esc(c.keyUpdatedAt ? dfmt(c.keyUpdatedAt) : "—")}</dd>
        <dt>${esc(t("lastUsed"))}</dt><dd>${esc(c.lastUsedAt ? dfmt(c.lastUsedAt) : "—")}</dd><dt>${esc(t("expires"))}</dt><dd>${esc(c.expiresAt ? dfmt(c.expiresAt) : "—")}</dd>
        ${lc ? `<dt>${esc(t("lastCheck"))}</dt><dd>${esc(lc.ok ? t("ok") : lc.message || lc.code)} · <span dir="ltr">${UI.num(lc.latencyMs || 0)} ${esc(t("ms"))}</span></dd>` : ""}
        ${le ? `<dt>${esc(t("lastErr"))}</dt><dd>${esc(le.message || le.code)}${le.remedy ? ` — ${esc(le.remedy)}` : ""}</dd>` : ""}</dl>
        <div class="ah-acts"><button class="btn sm" type="button" data-test="${esc(c.id)}">${esc(t("test"))}</button><a class="btn ghost sm" href="#/aihub/models/${esc(c.id)}">${esc(t("models"))}</a>
        ${c.isDefault ? "" : `<button class="btn ghost sm" type="button" data-def="${esc(c.id)}">${esc(t("makeDef"))}</button>`}<button class="btn ghost sm" type="button" data-ren="${esc(c.id)}">${esc(t("rename"))}</button>
        ${c.method === "api_key" ? `<button class="btn ghost sm" type="button" data-rep="${esc(c.id)}">${esc(t("replace"))}</button>` : `<button class="btn ghost sm" type="button" data-relink="${esc(c.id)}" data-oauth="${esc(c.provider)}">${esc(t("relinkBtn"))}</button>`}
        <button class="btn ghost sm ah-danger" type="button" data-del="${esc(c.id)}">${esc(t("del"))}</button></div><div data-slot></div>
        <details class="ah-key"><summary>${esc(t("liveTest"))}</summary><label class="ah-lbl ah-row"><input type="checkbox" id="ah-consent"> <span class="ah-grow">${esc(t("consent"))}</span></label><button class="btn ghost sm" type="button" data-live="${esc(c.id)}" disabled>${esc(t("runLive"))}</button></details>
        <div id="ah-res" aria-live="polite"></div></article>`;
      const res = box.querySelector("#ah-res"), cons = box.querySelector("#ah-consent"), live = box.querySelector("[data-live]");
      cons.addEventListener("change", () => { live.disabled = !cons.checked; });
      const run = async (btn, body) => { btn.disabled = true; const l = btn.textContent; btn.textContent = t("testing"); try { const r = await api("POST", `/api/ai-core/connections/${encodeURIComponent(c.id)}/test`, body); res.innerHTML = resultHtml(r.result); const fresh = (await api("GET", "/api/ai-core/connections/" + encodeURIComponent(c.id))).connection, chipEl = box.querySelector("[data-detail] > .ah-row [data-state]"); if (chipEl) chipEl.outerHTML = stateChip(fresh); } catch (x) { res.innerHTML = `<p class="ah-err" role="alert">${esc(errText(x))}</p>`; } btn.textContent = l; btn.disabled = btn === live ? !cons.checked : false; };
      box.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b || b.disabled) return;
        if (b.dataset.test) return run(b, {});
        if (b.dataset.live) return cons.checked ? run(b, { live: true, consent: true }) : 0;
        if (b.dataset.relink) return oauthGo(b, c.id);
        if (b.dataset.def) { try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(c.id), { isDefault: true }); toastT(t("saved")); connectionPage(c.id); } catch (x) { toastT(errText(x)); } return; }
        if (b.dataset.ren) { const v = prompt(t("label"), c.label || ""); if (v === null) return; try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(c.id), { label: v }); toastT(t("saved")); connectionPage(c.id); } catch (x) { toastT(errText(x)); } return; }
        if (b.dataset.rep) { const slot = box.querySelector("[data-slot]"); slot.innerHTML = keyForm(p, c.id); wireForms(slot, () => connectionPage(c.id)); return; }
        if (b.dataset.del) { if (!confirm(t("delQ"))) return; b.disabled = true; try { await api("DELETE", "/api/ai-core/connections/" + encodeURIComponent(c.id)); toastT(t("removed")); location.hash = "#/aihub/connections"; } catch (x) { toastT(errText(x)); b.disabled = false; } }
      });
    });
  }
  const capsHtml = (m) => !m.capabilities ? `<small class="muted">${esc(t("capsUnknown"))}</small>` : `<small class="ah-caps"><span>${esc(t("inL"))}:</span> ${m.capabilities.in.map((x) => `<i class="ah-cap">${esc(pick(T.caps[x]) || x)}</i>`).join("")} <span>${esc(t("outL"))}:</span> ${m.capabilities.out.map((x) => `<i class="ah-cap">${esc(pick(T.caps[x]) || x)}</i>`).join("")}${m.capabilities.features.map((x) => `<i class="ah-cap soft">${esc(pick(T.caps[x]) || x)}</i>`).join("")}</small>
    <small class="muted">${esc(t("capsFrom"))}: ${m.capsUrl ? `<a href="${esc(m.capsUrl)}" target="_blank" rel="noopener noreferrer">${esc(t("srcCur"))}</a>` : esc(t("srcProv"))}</small>`;
  function modelsPage(id, refresh) {
    return page("connections", t("models"), async (box) => {
      let r; try { r = await api("GET", "/api/ai-core/connections/" + encodeURIComponent(id) + "/models" + (refresh ? "?refresh=1" : "")); } catch (e) { box.innerHTML = UI.empty({ title: t("load"), text: errText(e), action: `<a class="btn" href="#/aihub/connection/${esc(id)}">${esc(t("details"))}</a>` }); return; }
      const ms = r.models || [];
      box.innerHTML = `<p class="ah-row"><a class="btn ghost sm" href="#/aihub/connection/${esc(id)}">${esc(t("details"))}</a><span class="ah-grow"></span><button class="btn ghost sm" type="button" id="ah-mref">${esc(t("refresh"))}</button></p>
        ${costNote(P2.providers.find((p) => p.id === r.provider))}<p class="ah-fine muted">${esc(r.estimateNote || "")}</p><p class="ah-fine muted">${esc(t("appNow"))}</p>
        <div class="ah-models">${ms.map((m) => `<div class="card ah-model${m.available ? "" : " off"}" data-model="${esc(m.id)}"><p class="ah-row"><b class="ah-grow" dir="ltr">${esc(m.name || m.id)}</b>${m.id === r.current ? `<span class="ah-tag">${esc(t("current"))}</span>` : ""}<span class="ah-chip ${m.selectable ? "ok" : "warn"}">${esc(m.selectable ? t("avail") : m.available ? t("unverif") : pick(T.why[m.reason]) || m.reason)}</span>${m.costVaries ? `<span class="ah-chip pend" data-var-cost>${esc(t("varCost"))}</span>` : ""}</p>
          ${capsHtml(m)}${routeNote(m)}${m.estimate && !m.costVaries ? `<small class="muted" dir="auto">$${esc(m.estimate.inPerM)} / $${esc(m.estimate.outPerM)} ${esc(t("perM"))} · ${esc(m.estimate.note)}</small>` : ""}
          ${m.selectable && m.id !== r.current ? `<button class="btn ghost sm" type="button" data-use="${esc(m.id)}">${esc(t("useModel"))}</button>` : ""}</div>`).join("")}</div>`;
      box.querySelector("#ah-mref").addEventListener("click", () => modelsPage(id, true));
      box.addEventListener("click", async (e) => { const b = e.target.closest("[data-use]"); if (!b) return; b.disabled = true; try { await api("PUT", "/api/ai-core/connections/" + encodeURIComponent(id), { defaultModel: b.dataset.use }); toastT(t("saved")); modelsPage(id); } catch (x) { toastT(errText(x)); b.disabled = false; } });
    });
  }
  function defaultsPage() {
    return page("defaults", t("defTitle"), async (box) => {
      const d = (await api("GET", "/api/ai-core/defaults")).defaults, usable = P2.conns.filter((c) => c.hasCredential);
      if (!usable.length) { box.innerHTML = UI.empty({ title: t("noConns"), text: t("needConn"), action: `<a class="btn" href="#/aihub/providers">${esc(t("navProv"))}</a>` }); return; }
      box.innerHTML = `<section class="card"><p class="muted">${esc(t("defX"))}</p><form id="ah-def" novalidate><label class="ah-lbl">${esc(t("pickConn"))}<select name="conn">${usable.map((c) => `<option value="${esc(c.id)}"${c.id === d.connectionId ? " selected" : ""}>${esc((c.label || pname(c.provider)) + " · " + pname(c.provider))}</option>`).join("")}</select></label>
        <label class="ah-lbl">${esc(t("pickModel"))}<select name="model" dir="ltr"></select></label><div data-route></div><div data-cost></div><button class="btn" type="submit">${esc(t("saveDef"))}</button><p class="ah-err" role="alert"></p></form></section>`;
      const f = box.querySelector("#ah-def"), sel = f.elements.model; let ms = [];
      const showRoute = () => { box.querySelector("[data-route]").innerHTML = routeNote(ms.find((m) => m.id === sel.value)); };
      sel.addEventListener("change", showRoute);
      const fillModels = async () => {
        sel.innerHTML = `<option value="">…</option>`; sel.disabled = true;
        try { const r = await api("GET", "/api/ai-core/connections/" + encodeURIComponent(f.elements.conn.value) + "/models"); const cur = f.elements.conn.value === d.connectionId ? d.model : r.current; ms = r.models;
          sel.innerHTML = r.models.filter((m) => m.selectable || m.id === cur).map((m) => `<option value="${esc(m.id)}"${m.id === cur ? " selected" : ""}>${esc(m.name || m.id)}</option>`).join("");
          box.querySelector("[data-cost]").innerHTML = costNote(P2.providers.find((p) => p.id === r.provider)); showRoute(); }
        catch (x) { sel.innerHTML = ""; f.querySelector(".ah-err").textContent = errText(x); }
        sel.disabled = false;
      };
      f.elements.conn.addEventListener("change", fillModels); await fillModels();
      f.addEventListener("submit", async (e) => { e.preventDefault(); const err = f.querySelector(".ah-err"); err.textContent = ""; try { await api("PUT", "/api/ai-core/defaults", { connectionId: f.elements.conn.value, ...(sel.value ? { model: sel.value } : {}) }); toastT(t("saved")); defaultsPage(); } catch (x) { err.textContent = errText(x); } });
    });
  }
  const SUB = { chat: (b) => chatView(b), providers: providersPage, connections: connectionsPage, add: addPage, connection: connectionPage, models: (b) => modelsPage(b), defaults: defaultsPage };

  MPRoutes.extend((a, b) => ({ aihub: () => (a && SUB[a] ? SUB[a](b) : view0()) }));
  MPRoutes.add("admin", (a, b, next) => {
    if (a === "aihub") return adminView();
    next();
    if (!a && DB.isAdmin) queueMicrotask(() => { if (location.hash === "#/admin" && !document.getElementById("ah-adm-link")) view.querySelector(".wrap h2")?.insertAdjacentHTML("afterend", `<a class="u-db u-ci card" id="ah-adm-link" href="#/admin/aihub">${esc(t("admin"))}</a>`); });
  });
  window.MPAIHub = { view: view0, adminView, pages: SUB, notes: { costNote, routeNote, replyMeta }, md, errOf, version: "2.194.0" };
  if (typeof DB !== "undefined" && DB.onboarded && /^#\/(aihub|admin\/aihub)(\/|$|\?)/.test(location.hash) && typeof route === "function") route();
})();
