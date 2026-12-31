# Mujtama+ AI Core — المزوّدون والاتصالات (المرحلة الثانية، v2.189.0 · تدقيق الإغلاق v2.189.1)

> **الخلاصة:** كل مزوّد مربوط بواجهته البرمجية الحقيقية كما يوثّقها هو (لا افتراض توافق مع OpenAI). كل ما هنا **مختبر بمحاكاة HTTP فقط** (`server/test/ai-core-phase2-v2189.test.js`)؛ **لم يُختبر أي مزوّد بمفتاح حقيقي** بعد. خطوات الاختبار الحقيقي اليدوي للمالك في القسم 6. تم التحقق من الحقائق أدناه من الصفحات الرسمية بتاريخ **2026-12-11**.

## 1. جدول المزوّدين

| المزوّد | المحوّل | العنوان الأساسي | المصادقة | فحص المفتاح المجاني | قائمة النماذج | القدرات من |
|---|---|---|---|---|---|---|
| OpenAI API | `openai_compatible` | `https://api.openai.com/v1` | `Authorization: Bearer` | `GET /models` | `GET /models` (id, created, owned_by فقط) | صفحات النماذج الرسمية (`models-curated.js`) |
| Google Gemini | **`gemini` (أصلي)** | `https://generativelanguage.googleapis.com/v1beta` | `x-goog-api-key` (لا `?key=` في الرابط) | `GET /models?pageSize=1` | `GET /models?pageSize=1000` + `pageToken`؛ فقط ما يدعم `generateContent` | صفحات النماذج الرسمية |
| Anthropic Claude | **`anthropic` (أصلي)** | `https://api.anthropic.com/v1` | `x-api-key` + `anthropic-version: 2026-10-21` (رأس مصادقة واحد فقط) | `GET /models?limit=1` | `GET /models?limit=1000` + `after_id` (يستبعد `retired`) | `capabilities` في القائمة نفسها |
| DeepSeek | `openai_compatible` | `https://api.deepseek.com` | `Authorization: Bearer` | `GET /models` | `GET /models` | `input_modalities` / `output_modalities` في القائمة |
| Mistral | `openai_compatible` | `https://api.mistral.ai/v1` | `Authorization: Bearer` | `GET /models` | `GET /v1/models` | `capabilities{completion_chat, vision, function_calling}` في القائمة |
| Groq | `openai_compatible` | `https://api.groq.com/openai/v1` | `Authorization: Bearer` | `GET /models` | `GET /openai/v1/models` (id, context_window) | صفحات النماذج الرسمية |
| xAI Grok | `openai_compatible` | `https://api.x.ai/v1` | `Authorization: Bearer` | `GET /models` | `GET /v1/models` (+ أسعار بالسنت لكل 100 مليون رمز) | صفحات النماذج الرسمية |
| OpenRouter | `openai_compatible` | `https://openrouter.ai/api/v1` | OAuth PKCE (S256) ← مفتاح؛ ثم `Authorization: Bearer` + `HTTP-Referer`/`X-Title` | **`GET /key`** (لأن `/models` عام لا يتحقق من المفتاح) ويعيد `expires_at` و`limit_remaining` | **`GET /models/user`** (ما يسمح به مفتاح العضو فقط) | `architecture.input/output_modalities` + `supported_parameters` |
| ChatGPT (اشتراك) | — | — | **غير مدعوم** | — | — | — |

**مزوّدون يحتاجون محوّلاً خاصاً (وتم بناؤه):** Gemini (واجهة Google الأصلية: `contents/parts`، `systemInstruction`، `generationConfig`) وClaude (Messages API: `system` منفصل، أدوار user/assistant متناوبة، `max_tokens` إلزامي). طبقتا التوافق مع OpenAI لدى Google وAnthropic **لا تُستخدمان** في الكتالوج (بقي فرع Anthropic في المحوّل المتوافق فقط لمسار المرحلة الأولى ولا يستخدمه الكتالوج).

**ملاحظات تنفيذية موثّقة:**
- OpenAI: نماذجها الحالية نماذج تفكير ← `max_completion_tokens` بدل `max_tokens` (المهمل) وبلا `temperature`.
- Gemini: لا يُرسل `temperature` (يتجاهله Gemini 3.6+/4 وسيرفضه لاحقاً). `models.list` يثبت وجود المفتاح فقط ولا يثبت أهلية المشروع للاستدلال (توثيق Google) ← الاختبار الحي بموافقة العضو هو الإثبات الوحيد.
- Anthropic: الإصدار `2026-10-21` يحذف `temperature/top_p/top_k` (400 إن أُرسلت)؛ المفتاح المنتهي يعيد 401.
- OpenRouter: خطأ بعد بدء التوليد قد يصل بحالة 200 داخل الجسم ← يُقرأ `error` ويُصنّف.

## 2. تصنيف الأخطاء (`server/ai-core/adapters/errors.js`)
| الرمز | معناه للعضو | من أين |
|---|---|---|
| `bad_key` | مفتاح غير صالح/ملغى/منتهٍ | 401؛ Gemini 400 `API_KEY_INVALID`؛ مفتاح مبلّغ عنه كمسرّب |
| `quota` | رصيد غير كافٍ أو حدّ إنفاق | 402 (DeepSeek/OpenRouter/Anthropic `billing_error`/Gemini Prepay)؛ OpenAI 429 `insufficient_quota`/`credit_balance_exhausted`/`*_spend_limit_*`؛ Anthropic 400 حدّ إنفاق أو 429 `enforced_spend_limit_reached`؛ Gemini 403 فوترة |
| `permission` | صلاحية ناقصة | 403 (منطقة، مساحة عمل، تحقق، حارس) |
| `model_not_found` | النموذج غير متاح | 404؛ 400 يذكر نموذجاً غير موجود |
| `rate` | حد الطلبات | 429 |
| `outage` | تعطل/ازدحام لدى المزوّد | 500/502/503/529/Groq 498 |
| `timeout` · `bad_request` · `blocked` · `provider_error` | تأخر · طلب مرفوض · حجب محتوى · غير ذلك | |
| `expired` · `internal_error` | انتهاء صلاحية مُعلن · خطأ داخلي في مجتمع بلس (ليس من حساب العضو) | |
لا يظهر للعضو نص المزوّد الخام أبداً (قد يحوي صدى المدخلات)؛ لكل رمز رسالة وحلّ بالعربية.

## 3. طرق ربط العضو
- **مفتاح API:** OpenAI، Gemini، Claude، DeepSeek، Mistral، Groq، Grok. فحص الشكل (ASCII مطبوع 16–400 حرفاً، والبادئة فقط حيث يوثّقها المزوّد: `sk-ant-` لـ Anthropic و`sk-or-` لـ OpenRouter) ← فحص مجاني لدى المزوّد ← تشفير AES-256-GCM.
- **OAuth PKCE:** OpenRouter فقط (يوثّقه رسمياً لتطبيقات BYOK). إلغاء/رفض العضو يحذف الحالة؛ الرمز يُستخدم مرة واحدة؛ إعادة الربط تستبدل مفتاح نفس الاتصال.
- **لماذا لا OAuth لغيره:** OpenAI لا تتيح OAuth للطرف الثالث للوصول إلى API؛ Google تتيح OAuth لـ Gemini API لكنه يتطلب مشروع Google Cloud وتحققاً من التطبيق ونطاقات حساسة — غير عملي للأعضاء الآن، والمفتاح هو الطريقة الموثّقة؛ Anthropic لا تتيح OAuth للطرف الثالث للـ API.
- **الاشتراكات الاستهلاكية ليست API:** ChatGPT Plus: «API usage is separate and billed independently» (https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus)؛ Claude Pro: «does not include API usage through the Claude Console» (https://support.claude.com/en/articles/9876003)؛ Google AI Pro: الاستخدام المباشر للـ API يُفوتر منفصلاً (https://aistudio.google.com/docs/google-ai-plans). بعض الخطط العليا (ChatGPT Pro، Claude Max/Ultra، Google AI Pro/Ultra) تمنح رصيد API شهرياً، لكنه يُستخدم أيضاً بمفتاح API من منصة المطورين.

## 4. سجل النماذج والقدرات
- قائمة نماذج كل اتصال تُقرأ من المزوّد بمفتاح العضو (مجاناً) وتُحفظ في `ai_connection_models` (24 ساعة، أو «حدّث القائمة»).
- القدرات: من قائمة المزوّد إن أعلنها (Anthropic، DeepSeek، Mistral، OpenRouter) ← وإلا من `server/ai-core/models-curated.js` (صفحة النموذج الرسمية + التاريخ) ← وإلا «غير معروفة» (لا استنتاج من الاسم).
- غير المتاح: نموذج موثّق لا يُدرجه مفتاح العضو ← «غير متاح في حسابك أو يحتاج صلاحية إضافية»؛ نموذج بلا مخرج نصي ← «ليس نموذج محادثة»؛ قديم ← «سيتوقف».
- لا يُحذف أي صف نموذج؛ الرسائل تحفظ اسم النموذج نصاً ← تحديث المعلومات لا يكسر المحادثات القديمة.
- **التكلفة:** تقدير فقط حين يعلن المزوّد أسعاره في قائمته (OpenRouter بالدولار لكل رمز، xAI بالسنت لكل 100 مليون رمز)، موسوم «تقدير من أسعار المزوّد المعلنة، وليس فاتورة المزوّد». OpenAI/Gemini/Claude/DeepSeek/Mistral/Groq: لا تقدير.

| النموذج المنسّق | يقبل | يُخرج | المصدر |
|---|---|---|---|
| `gpt-6-luna`، `gpt-6.2-sol`، `gpt-6.2-astra`، `gpt-6.1-terra` | نص، صور | نص | https://developers.openai.com/api/docs/models/&lt;id&gt; (Terra: استدعاء الأدوات عبر Responses API فقط → لا «أدوات» عندنا) |
| `gemini-4-hydrogen`، `gemini-4-neon`، `gemini-4-carbon` | نص، صور، صوت، فيديو، PDF | نص | https://aistudio.google.com/docs/models/&lt;id&gt; |
| `claude-haiku-5-5`، `claude-sonnet-5-5`، `claude-opus-5-5` | نص، صور | نص | https://platform.claude.com/docs/en/about-claude/models/overview |
| `deepseek-flash` / `deepseek-v4-pro` | نص، صور / نص | نص | https://api-docs.deepseek.com/quick_start/pricing |
| `mistral-small-latest` (Small 4) | نص، صور | نص | https://docs.mistral.ai/llms/models/mistral-small-4-0-26-03/llms.txt |
| `openai/gpt-oss-120b`، `openai/gpt-oss-20b` (Groq) | نص | نص | https://console.groq.com/docs/model/openai/gpt-oss-120b |
| `grok-4.3`، `grok-4.7` | نص، صور | نص | https://docs.grok.com/developers/models |
| `openrouter/auto` | نص، صور، صوت، PDF، فيديو | نص، صور | https://openrouter.ai/api/v1/models (القائمة العامة؛ يعتمد على النموذج الذي يوجّه إليه) |

**تدقيق الإغلاق (v2.189.1، 2026-12-11):** حالة كل نموذج في قائمة الاتصال: `available` (قدرات مثبتة من قائمة المزوّد أو صفحة رسمية) · `unverified` (يدرجه المفتاح لكن قدراته غير معروفة → لا يُعرض للاختيار الجديد، والمحادثة القديمة أو الافتراضي الحالي عليه يستمر) · `not_in_account` · `not_chat` · `retired` (أوقفه المزوّد أو يحوّله لنموذج آخر — قائمة `RETIRED` في `models-curated.js` بمصادرها؛ الموجّه لا يرسله أبداً) · `deprecated`. ما يرسله التطبيق نفسه اليوم: نص ← نص (+ وضع JSON) — `appSupports`.

## 4ب. OpenRouter Auto ومسؤولية التكلفة (v2.189.2، تحقق 2026-12-11 من توثيق OpenRouter الرسمي)
- `openrouter/auto` موجّه وليس نموذجاً: «each request is billed at the price of the model it is routed to, so it has no price of its own» (https://openrouter.ai/openrouter/auto/llms.txt)، وسعره في القائمة العامة `"-1"`. لا تقدير للتكلفة أبداً، وتنبيه `ROUTER_NOTE` بجانبه.
- النموذج الفعلي: حقل `model` في الرد «The response's `model` field tells you which model served it» (https://openrouter.ai/docs/guides/routing/routers/auto-router). يُعرض بعد الرد كـ`actualModel`، و`null` إن لم يرد.
- التكلفة: `usage.cost` «Cost in credits (optional)» و`is_byok` (https://openrouter.ai/docs/api/reference/overview، https://openrouter.ai/docs/guides/administration/usage-accounting: «cost: The total amount charged to your account»). تُعرض فقط إن كانت رقماً غير سالب في الرد نفسه، بوحدة credits كما هي، ولا تُحفظ (لا migration).
- `GET /api/v1/generation?id=` يعيد `model` و`total_cost` («Total cost of the generation in USD») و`router` (https://openrouter.ai/docs/api/api-reference/generations/get-request-&-usage-metadata-for-a-generation) — موثّق ولا نستدعيه (طلب إضافي بمفتاح العضو).
- التطبيق يرسل `openrouter/auto` كما اختاره العضو، بلا `models` احتياطية ولا `plugins`/`provider`.
- ملاحظة مسؤولية التكلفة (`COST_NOTE`) للمزوّدين الثمانية: في إضافة الاتصال وقائمة النماذج ومنتقي الافتراضي، مرة واحدة لكل شاشة.

## 5. اختبار الاتصال (`POST /api/ai-core/connections/:id/test`)
1. الشكل (بلا شبكة) 2. صلاحية المفتاح (فحص مجاني) 3. الانتهاء والرصيد إن أعلنهما المزوّد (OpenRouter) 4. الوصول للنموذج (القائمة المجانية) 5. **طلب حي صغير اختياري** (`{live:true, consent:true}` فقط؛ تهدئة 60 ثانية لكل اتصال، 10 يومياً لكل عضو). النتيجة: نجاح/فشل، المرحلة، الرمز، الرسالة، الحل، الزمن. السجل `ai_connection_checks` بلا مفتاح ولا محتوى. لا اختبار مدفوع تلقائي أبداً.

## 6. خطوات الاختبار الحقيقي اليدوي للمالك (بموافقته فقط)
لم تُنفّذ. لا تُستخدم مفاتيح حقيقية دون موافقة المالك. على بيئة غير الإنتاج (أو الإنتاج بعد قرار المالك):
1. أنشئ مفتاحاً **مقيّداً** لكل مزوّد بحد إنفاق منخفض (مثلاً 1–5 دولار) وتاريخ انتهاء قريب حيث يتيح المزوّد ذلك.
2. سجّل دخولك بحساب Plus تجريبي ← `#/aihub/add/<المزوّد>` ← ألصق المفتاح. المتوقع: اتصال «متصل» ومفتاح مقنّع فقط.
3. «اختبر الاتصال (مجاني)» ← المتوقع: مراحل الشكل/المفتاح/النموذج ناجحة وزمن معروض، ولا استهلاك في لوحة المزوّد.
4. فعّل «اختبار حي» بالموافقة ← المتوقع: «يعمل ✓» واستهلاك بضعة رموز فقط في لوحة المزوّد.
5. «النماذج المتاحة» ← قارن القائمة والقدرات مع لوحة المزوّد؛ اختر نموذجاً واجعله الافتراضي ← أرسل رسالة في `#/aihub`.
6. حالات الفشل: احذف المفتاح من لوحة المزوّد ثم «اختبر» ← المتوقع `bad_key`؛ مفتاح بلا رصيد ← `quota` (OpenAI/Claude/DeepSeek)؛ (Gemini: مشروع بلا فوترة قد يمر فحص المفتاح ويفشل الاختبار الحي فقط).
7. OpenRouter: «اربط بضغطة واحدة» ← وافق ← المتوقع «تم ربط OpenRouter»؛ كرر وألغِ ← «ألغيت الربط»؛ ألغِ المفتاح من openrouter.ai/keys ← المتوقع «يحتاج إعادة ربط» ثم «أعد الربط» يستعيد نفس الاتصال.
8. احذف الاتصال ← تأكد أن المفتاح لم يعد في القائمة، ثم ألغِ المفتاح من لوحة المزوّد.
9. سجّل النتائج (المزوّد، النجاح، الزمن، الرمز) ثم حدّث `realTested: true` للمزوّد في `server/ai-core/catalog.js` فقط بعد نجاحه الحقيقي.

## 7. تدوير مفتاح الخزنة (مصمّم ومختبر، **لم يُشغّل على الإنتاج**)
1. ولّد مفتاحاً جديداً؛ اضبط `AI_VAULT_KEY`=الجديد، `AI_VAULT_KEY_VERSION`=السابق+1، `AI_VAULT_KEY_PREVIOUS`=القديم، `AI_VAULT_KEY_PREVIOUS_VERSION`. من هنا تعمل كل الاتصالات (كل صف يحمل `key_id`).
2. على نسخة من القاعدة: `node server/scripts/ai-vault-rotate.js plan` ثم `dry-run` (بلا كتابة).
3. `backup --out=FILE` (صفوف مشفّرة فقط + sha256، صلاحية 600) ثم `apply --backup=FILE --yes-rotate-ai-vault` (صفاً صفاً، بشرط `AND key_id=<القديم>`، مع فك تجريبي قبل الكتابة).
4. للتراجع: `restore --from=FILE --yes-restore-ai-vault` مع إعادة المفتاح القديم.
5. حين يعرض `plan` صفر صفوف قديمة: احذف `AI_VAULT_KEY_PREVIOUS`. حالات PKCE (10 دقائق) لا تُدوّر.

## 8. متغيرات البيئة + مدخلات الصور والملفات (v2.191)
لا متغيرات جديدة في المرحلة الرابعة. **تفعيل Plus يحتاج `AI_VAULT_KEY`**: بدونه تبقى خطة «مجتمع بلس Plus» «قريباً» لأن مركز الذكاء (`ai_hub`) لا يعمل. يُولّد بـ `openssl rand -base64 32` ويُحفظ له نسخة احتياطية آمنة (فقدانه = فقدان كل المفاتيح المشفّرة).

**مدخلات الصور والملفات (تحقق 2026-12-11 من التوثيق الرسمي، محاكاة فقط):**
| الموصل | الصور | PDF |
|---|---|---|
| OpenAI | `image_url` data URL (JPEG/PNG/WebP) | ملف أصلي `{type:"file", file:{filename, file_data}}` لنموذج يذكر PDF؛ وإلا نص مستخرج |
| OpenRouter | `image_url` data URL | ملف أصلي مع `plugins` file-parser `engine:"native"` (لا OCR مدفوع)؛ وإلا نص مستخرج |
| Anthropic | `{type:"image", source:{type:"base64"}}` | `{type:"document", source base64}` |
| Gemini | `parts[{inlineData}]` | `inlineData application/pdf` |
| DeepSeek / xAI | `image_url` data URL | نص مستخرج فقط (`partial`) |
| Mistral | `image_url` نصّ (JPEG/PNG) | نص مستخرج فقط |
| Groq | `image_url` (JPEG/PNG، حتى 3 صور) | نص مستخرج فقط |

DOCX وXLSX وTXT وMD وCSV وJSON والشيفرة: نصها المستخرج لكل الموصلات. الحدود: صور ≤ 5MB، PDF ≤ 10MB/100 صفحة، DOCX/XLSX ≤ 10MB، النصوص ≤ 2MB؛ الفحص بالبايتات (magic bytes). المرفق للمالك فقط، مخزّن تحت `aif/` ولا يُقدّم عبر `/media`، ويُحذف غير المرسل بعد 24 ساعة.

المتغيرات المطلوبة كما هي: `AI_VAULT_KEY` (و`PUBLIC_ORIGIN` موصى به). أثناء التدوير فقط: `AI_VAULT_KEY_PREVIOUS` + `AI_VAULT_KEY_PREVIOUS_VERSION` + رفع `AI_VAULT_KEY_VERSION`.

## 9. المصادر الرسمية (تاريخ التحقق 2026-12-11)
- OpenAI: https://developers.openai.com/api/reference/resources/models/methods/list · https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create · https://developers.openai.com/api/docs/guides/error-codes · https://developers.openai.com/api/docs/models
- Gemini: https://aistudio.google.com/api-reference/models · https://aistudio.google.com/api-reference/generate-content/generate-content · https://aistudio.google.com/docs/api-errors · https://aistudio.google.com/docs/troubleshooting · https://aistudio.google.com/docs/models · https://aistudio.google.com/docs/api-key
- Anthropic: https://platform.claude.com/docs/en/api/versioning · https://docs.claude.com/en/api/models-list · https://docs.claude.com/en/api/errors · https://platform.claude.com/docs/en/manage-claude/api-keys · https://platform.claude.com/docs/en/api/migration-2026-10-21
- DeepSeek: https://api-docs.deepseek.com/api/list-models · https://api-docs.deepseek.com/quick_start/error_codes · https://api-docs.deepseek.com/quick_start/pricing
- Mistral: https://docs.mistral.ai/llms/api/endpoint/models/llms.txt · https://docs.mistral.ai/llms/models/llms.txt
- Groq: https://console.groq.com/docs/api-reference · https://console.groq.com/docs/errors · https://console.groq.com/docs/models
- xAI: https://docs.grok.com/developers/rest-api-reference/inference/models · https://docs.grok.com/developers/debugging · https://docs.grok.com/developers/models
- OpenRouter: https://openrouter.ai/docs/guides/overview/auth/oauth · https://openrouter.ai/docs/api-reference/errors · https://openrouter.ai/docs/api/api-reference/models/get-models · https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key

## 7. البث لكل مزوّد (v2.190، تحقق 2026-12-11 من التوثيق الرسمي — محاكاة فقط، لا مفتاح حقيقي)

| الموصل | الطلب | ما يُقرأ | الاستخدام/التكلفة | الإيقاف |
|---|---|---|---|---|
| OpenAI | `POST /v1/chat/completions` `stream:true` + `stream_options.include_usage` (موثّق في مرجع Chat Completions) | `choices[0].delta.content` حتى `data: [DONE]` | آخر chunk `usage` | قطع الاتصال |
| DeepSeek | نفسه + `stream_options.include_usage` (موثّق) | كذلك؛ تعليقات keep-alive تُتجاهل؛ `reasoning_content` = «يفكّر» فقط | `usage` في آخر chunk | قطع الاتصال |
| Mistral | `stream:true` (لا `stream_options`) | `delta.content` حتى `[DONE]` | `usage` إن وُجد في آخر chunk | قطع الاتصال |
| Groq | `stream:true` (خصائص `stream_options` غير مفصّلة في المرجع، فلا تُرسل) | `delta.content` حتى `[DONE]` | `x_groq.usage` أو `usage` إن وُجد | قطع الاتصال |
| xAI | `stream:true` على Chat Completions | `delta.content`؛ `reasoning_content` = «يفكّر» فقط؛ ينتهي بـ `[DONE]` | `usage` إن وُجد | قطع الاتصال |
| OpenRouter | `stream:true` | `delta.content`؛ تعليق `: OPENROUTER PROCESSING` يُتجاهل؛ chunk فيه `error` + `finish_reason:"error"` = خطأ أثناء البث | chunk الاستخدام الأخير، و`usage.cost` (credits) فقط إن ذُكر | قطع الاتصال (OpenRouter: يوقف المعالجة والفوترة لدى المزوّدين الداعمين) |
| Claude (Anthropic) | `POST /v1/messages` `stream:true` | `content_block_delta` → `text_delta`؛ `thinking_delta` = «يفكّر»؛ `ping` يُتجاهل؛ حدث `error` (مثل `overloaded_error`) → رمز ثابت | `message_start.usage.input_tokens` و`message_delta.usage.output_tokens` (تراكمي) | قطع الاتصال |
| Gemini | `POST /v1beta/models/{m}:streamGenerateContent?alt=sse` (المفتاح في `x-goog-api-key` لا في الرابط) | `candidates[0].content.parts[].text`؛ أجزاء `thought` = «يفكّر»؛ `promptFeedback.blockReason` = محجوب | آخر `usageMetadata` | قطع الاتصال |

المصادر: https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create ·
https://api-docs.deepseek.com/api/create-chat-completion · https://docs.mistral.ai/api/endpoint/chat · https://console.groq.com/docs/api-reference ·
https://docs.x.ai/docs/guides/streaming-response · https://openrouter.ai/docs/api/reference/streaming ·
https://docs.claude.com/en/docs/build-with-claude/streaming · https://aistudio.google.com/api-reference/generate-content/stream-generate-content

ملاحظة: الإيقاف يقطع الاتصال فوراً، لكن بعض المزوّدين قد يحتسبون ما وُلِّد قبل القطع؛ لا نعد بأن الإيقاف يلغي التكلفة. لم يُختبر أي مزوّد بمفتاح حقيقي بعد (`realTested: false`).

## 10. توليد الصور — «خلفية من وصفك» (v2.233، تحقق 2026-12-31 من التوثيق الرسمي — محاكاة فقط، لا مفتاح حقيقي)
ميزة واحدة تستخدمه: المظهر ← الخلفيات ← تبويب «بالذكاء» (`POST /api/ai/background`، `server/ai-core/background.js`). يُرسم دائماً على اتصال العضو نفسه (BYOK) وبنموذج الصور الموثّق لدى المزوّد، لا نموذج المحادثة.

| المزوّد | الطلب | النموذج | المعاملات | الرد | المصدر |
|---|---|---|---|---|---|
| OpenAI | `POST https://api.openai.com/v1/images/generations` (Bearer) | `gpt-image-2.6-flare` | `size: "1024x1536"`، `quality: "medium"`، `output_format: "webp"`، `n: 1` (بدون `response_format` — غير مدعوم لنماذج GPT image) | `data[0].b64_json` | https://developers.openai.com/api/reference/resources/images/methods/generate |
| Gemini | `POST /v1beta/models/gemini-nano-banana-3:generateContent` (`x-goog-api-key`) | `gemini-nano-banana-3` (Nano Banana 3، منذ v2.233.2؛ كان `gemini-nano-banana-2.1`) — **الطبقة المدفوعة فقط** | `generationConfig.responseModalities: ["IMAGE"]`، `imageConfig: { aspectRatio: "9:16", imageSize: "1K" }` (بلا تغيير عن 2.1؛ التوثيق: «مرّر aspectRatio صريحاً متى احتجت إطاراً ثابتاً»)، بدون `maxOutputTokens` ولا `temperature`/`topP`/`topK`/`seed` | `candidates[0].content.parts[].inlineData` (أجزاء `thought` تُتجاهل؛ الافتراضي `image/jpeg` حين لا يُطلب نوع) | https://aistudio.google.com/docs/models/gemini-nano-banana-3 · https://aistudio.google.com/learn/nano-banana-3-developer-guide · https://docs.cloud.google.com/gemini/platform/models/guides/gemini-nano-banana-3 · https://docs.cloud.google.com/gemini/platform/models/capabilities/gemini-image-generation-best-practices |
| xAI (Grok) | `POST https://api.x.ai/v1/images/generations` (Bearer) | `grok-imagine-image-2.0` | `aspect_ratio: "9:16"`، `resolution: "1k"`، `response_format: "b64_json"`، `n: 1` | `data[0].b64_json` + `mime_type` | https://docs.grok.com/developers/rest-api-reference/inference/images · https://docs.grok.com/developers/model-capabilities/images/generation |
| OpenRouter | `POST https://openrouter.ai/api/v1/images` (Image API المخصص، بديله `/api/v1/images/generations`؛ لا `chat/completions`) (Bearer + `HTTP-Referer` / `X-Title`) | `openai/gpt-image-2` (نموذج المثال في التوثيق؛ الاكتشاف `GET /api/v1/images/models`) | `aspect_ratio: "9:16"`، `quality: "medium"`، `output_format: "webp"`، `n: 1`، بدون `response_format` (الافتراضي base64 داخلي) | `data[0].b64_json` (أو رابط `data:`) + `media_type`؛ رابط `url` موقّع لا يُجلب أبداً | https://openrouter.ai/docs/features/multimodal/image-generation |

- Gemini / Nano Banana 3 (v2.233.2): النموذج للطبقة المدفوعة فقط (الطبقة المجانية «Not available» في صفحة النموذج، وبنفس سعر 2.1). مفتاح على الطبقة المجانية يرجع `429 RESOURCE_EXHAUSTED` («exceeded your current quota … billing»، حد مجاني 0) أو `403 PERMISSION_DENIED` (فوترة/طبقة) ← `quota`، و`background.js` يعرض للعضو أن Nano Banana 3 يحتاج مفتاح Gemini مدفوعاً مع رابط https://aistudio.google.com/billing. نموذج 2.1 ما زال متاحاً بلا تاريخ إيقاف. لم يُختبر بمفتاح حقيقي (محاكاة فقط).
- أخطاء الفوترة في OpenRouter: `402` بـ `limit_source: openrouter_credits` و`403` بـ `openrouter_key_limit` ← `quota`؛ `402` بـ `openrouter_in_flight_budget` (مؤقت، `Retry-After`) ← `rate`. الفوترة كل شيء أو لا شيء (الفشل `502` بلا رسوم).
- غير مُنفّذ: DeepSeek وMistral وGroq وClaude (لم نتحقق من نقطة توليد صور لهذا الموصل) → `409 image_unsupported` مع أسماء المزوّدين المدعومين.
- الحدود: 10 خلفيات ناجحة لكل عضو يومياً (`DAILY_LIMIT` في `background.js`، تُعدّ من `ai_usage_records` بالميزة `background`)، توليد واحد في الوقت نفسه، و`ai_background` (6 محاولات / 10 دقائق).
- الملف: يعاد ترميزه بـ ffmpeg (`lib/images.js wallpaper`) إلى WebP عمودي 720×1280 ≤ 350 KB بلا بيانات وصفية، ويُحفظ `pf-<uid>-aibg-<hex>.webp` (يشمله حذف الحساب وبوابة الوسائط كصور الملف الشخصي). آخر 6 صور في `user_prefs` (المجموعة `aibg`، محجوزة للخادم)، والأقدم يُحذف ما لم يكن خلفية مستخدمة.
- التفضيلات: `ui.bg` / `ui.chatBg` = `custom` و`ui.bgCustom` / `ui.chatBgCustom` = رابط صورة العضو نفسه فقط (يُرفض أي رابط خارجي أو صورة عضو آخر أو ملف غير موجود).
- لا يُسجّل الوصف ولا الصورة ولا المفتاح في أي سجل.
