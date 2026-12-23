# تشغيل خدمات الذكاء — مركز الذكاء بحساب العضو (v2.188)

## الخلاصة
منذ v2.188 «Mujtama+ AI Core» **لا يوجد مفتاح ذكاء خاص بالتطبيق** للمساعد أو الأدوات، ولا حصة مجانية يدفعها التطبيق، ولا ترجمة آلية (أُزيلت بطلب المالك).
كل عضو Plus يربط **حسابه الخاص** لدى مزوّد الذكاء من **#/aihub** (OpenRouter بضغطة واحدة، أو مفتاح Gemini / Groq / OpenAI / Claude / DeepSeek / Mistral / Grok)، والاستخدام يُحتسب على حسابه لدى المزوّد مباشرة.
على الخادم يلزم متغير واحد فقط: **`AI_VAULT_KEY`** (مفتاح تشفير الخزنة). بدونه لا تُحفظ أي مفاتيح، وكل طلب ذكاء يرجع `503 vault_not_configured`، و**بيع Plus موقوف تلقائياً** (`409 ai_unavailable`)، والمشتركون الحاليون يُعوَّضون بيوم عن كل يوم توقّف كامل (`ai.maintain`).

التفاصيل التقنية: `docs/AI-CORE.md`.

## الخطوات
1. أنشئ مفتاحاً عشوائياً بطول ٣٢ بايت (على جهازك، لا ترسله في أي محادثة):
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
2. في Render: الخدمة ← **Environment** ← **Add Environment Variable**:
   - `AI_VAULT_KEY` = الناتج (أو ضعه في Secret File واستخدم `AI_VAULT_KEY_FILE`).
   - `PUBLIC_ORIGIN` = رابط التطبيق العام (مثل `https://mujtama.plus`) — يُستخدم لرابط الرجوع في ربط OpenRouter.
   - احفظ؛ Render يعيد تشغيل الخدمة.
3. تحقّق:
   - `/api/ai/config` ← `"sellable": true` وميزة «مركز الذكاء» `"status": "شغّالة"`.
   - من الإدارة: `GET /api/admin/ai-core` ← `"vault": { "configured": true, … }` (لا يظهر المفتاح أبداً).
   - كعضو Plus: افتح **#/aihub** واربط حساباً، ثم جرّب زر ✨.

> ⚠️ **لا تغيّر `AI_VAULT_KEY` ولا تحذفه** بعد أن يربط الأعضاء حساباتهم: المفاتيح المشفّرة لن تُفتح. للتدوير: ضع المفتاح القديم في `AI_VAULT_KEY_PREVIOUS` (و`AI_VAULT_KEY_PREVIOUS_VERSION`)، والجديد في `AI_VAULT_KEY` مع رفع `AI_VAULT_KEY_VERSION`.

## متغيرات اختيارية
| المتغير | المعنى |
|---|---|
| `AI_VAULT_KEY_VERSION` | رقم إصدار المفتاح الحالي (الافتراضي 1) يُحفظ مع كل نص مشفّر |
| `AI_VAULT_KEY_PREVIOUS` / `AI_VAULT_KEY_PREVIOUS_VERSION` | المفتاح السابق أثناء التدوير (فك تشفير فقط) |
| `AIHUB_SEAL_KEY` أو `PROVIDER_SEAL_KEY` | مفتاح ختم v2.77 القديم — فقط لنقل الحسابات المربوطة سابقاً إلى الخزنة الجديدة مرة واحدة عند التشغيل |

## متغيرات لم تعد مستخدمة (يمكن حذفها من Render)
`OPENROUTER_API_KEY` و`ASSISTANT_API_KEY` و`AIHUB_FREE_KEY` و`AIHUB_FREE_DAILY` و`AI_MODEL_FAST` و`AI_MODEL_SMART` و`ASSISTANT_EMBED_MODEL` و`DEEPL_API_KEY` و`TRANSLATE_*` و`AI_TRANSLATE_*` و`AI_ASSISTANT_MONTHLY_*` و`AI_PROVIDER_MONTHLY_USD`.

## لا مفتاح للتطبيق إطلاقاً (v2.188.1)
- `OPENAI_API_KEY` و`OPENAI_BASE_URL` و`OPENAI_MODEL` و`A11Y_VISION_KEY` و`A11Y_ASR_KEY` و`WHISPER_API_KEY` **لم تعد تُقرأ**:
  - الملخّصات (`ctx.llm` في `server/lib/llm.js`) تعمل بالطريقة الاستخراجية المدمجة فقط (جمل حرفية من المصدر، بلا أي مزوّد خارجي وبلا تكلفة).
  - وصف الصور للإتاحة: الوصف التقريبي من نص المنشور فقط؛ الوصف بنموذج رؤية متوقف مؤقتاً.
  - التفريغ الصوتي والترجمة النصية الآلية للفيديو: فقط بخادم Whisper ذاتي الاستضافة بلا مفتاح (`WHISPER_URL`)، وإلا فهي «غير متاحة» والإدخال يدوي.
  - الإشراف الآلي: `ctx.llm.classify` غير موجود أصلاً، فمسار `AUTOMOD_LLM` لا يعمل (القواعد فقط).
- ستعود هذه الميزات لاحقاً كأدوات في AI Core على **اتصال العضو نفسه** (بطلبه، وتُحتسب على حسابه لدى المزوّد).

## مساعد بلس وزر ✨
- يعمل على حساب العضو المربوط في مركز الذكاء فقط: عضو Plus نشط + اتصال مربوط. بدون Plus ← `402 plus_required`؛ بدون اتصال ← `409 no_connection` مع رابط #/aihub؛ بدون `AI_VAULT_KEY` ← «غير مفعّل بعد».
- تحقّق: `GET /api/assistant/chat/state` و`GET /api/ai-core/state` (`ready: true`).

---

# AI setup (English, short)
Since v2.188 there is **no app AI key** for the assistant or tools, no app-paid free allowance and no translation. Each Plus member links **their own** provider account in `#/aihub` and is billed by that provider. The server needs **`AI_VAULT_KEY`** (32 random bytes, base64; or `AI_VAULT_KEY_FILE`) and `PUBLIC_ORIGIN`. Without the vault key nothing is stored, AI answers `503 vault_not_configured` and Plus is not sold (`409 ai_unavailable`). Never change the key without a rotation (`AI_VAULT_KEY_PREVIOUS` + versions). `OPENROUTER_API_KEY` and the old assistant / translation variables are no longer used. Since v2.188.1 no app key is read anywhere: `OPENAI_API_KEY` / `A11Y_VISION_KEY` / `A11Y_ASR_KEY` / `WHISPER_API_KEY` are ignored — summaries are extractive (no external call), image descriptions heuristic, transcription only with a self-hosted keyless `WHISPER_URL`; they return as AI Core tools on the member's own connection. Details: `docs/AI-CORE.md`.
