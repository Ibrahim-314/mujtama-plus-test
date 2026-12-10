# تشغيل خدمات الذكاء — مفتاح واحد (v2.186)

## الخلاصة
مفتاح واحد من OpenRouter يشغّل: **المساعد الذكي** (صياغة، ردود، اسأل المجتمع، بحث بالمعنى) + **الترجمة الآلية** + **الاستخدام المجاني في مركز الذكاء**.
بدونه تبقى هذه الخدمات «قريباً»، ويبقى بيع اشتراك Plus **موقوفاً تلقائياً** (لا أحد يدفع على خدمة لا تعمل)، والمشتركون الحاليون يُعوَّضون بيوم إضافي عن كل يوم توقّف كامل.

## الخطوات
1. أنشئ حساباً في https://openrouter.ai واشحن رصيداً صغيراً (Credits). ضع حدّاً للإنفاق من إعدادات الحساب إن أردت.
2. من https://openrouter.ai/keys اضغط **Create Key** وانسخ المفتاح (يبدأ بـ `sk-or-`). **لا ترسله في أي محادثة.**
3. في Render: الخدمة ← **Environment** ← **Add Environment Variable**:
   - `OPENROUTER_API_KEY` = المفتاح.
   - احفظ؛ Render يعيد تشغيل الخدمة.
4. تحقّق:
   - افتح `/api/assistant/config` ← يجب أن يظهر `"available": true` و`"provider": "openrouter"`.
   - افتح `/api/ai/config` ← `"sellable": true` وكل ميزة `"status": "شغّالة"`.
   - من الإدارة: **#/admin/aihub** ← بطاقة «حالة خدمات الذكاء» ← **اختبر الآن** لكل مزوّد (يُرسل طلباً صغيراً جداً ويعرض «يعمل» مع الزمن بالمللي ثانية، أو رمز الخطأ).

## متغيرات اختيارية
| المتغير | الافتراضي | المعنى |
|---|---|---|
| `AI_MODEL_FAST` | `google/gemini-3.1-flash-lite` | الصياغة والردود والترجمة ومحادثة مركز الذكاء المجانية |
| `AI_MODEL_SMART` | = `AI_MODEL_FAST` | «اسأل المجتمع» (إجابات بمصادر) |
| `ASSISTANT_EMBED_MODEL` | `openai/text-embedding-3-small` | البحث بالمعنى. `off` = بحث بالكلمات فقط (المساعد يبقى يعمل) |
| `AI_PROVIDER_MONTHLY_USD` | `5` | **سقف التكلفة الشهري** لكل خدمات الذكاء؛ عند بلوغه تتوقف مؤقتاً حتى الشهر التالي |
| `AI_ASSISTANT_MONTHLY_CHARS` / `AI_ASSISTANT_MONTHLY_USD` | `100000` / `0.5` | حدّ كل مشترك شهرياً للمساعد |
| `AI_TRANSLATE_MONTHLY_CHARS` / `AI_TRANSLATE_MONTHLY_USD` | `200000` / `0.5` | حدّ كل مشترك شهرياً للترجمة |
| `AIHUB_FREE_DAILY` | `5` | طلبات مجانية يومياً لكل عضو في مركز الذكاء (تُعدَّل من الإدارة أيضاً) |
| `PUBLIC_ORIGIN` أو `PUBLIC_URL` | `https://mujtama.plus` | رابط التطبيق الذي يظهر لـ OpenRouter (ترويسة `HTTP-Referer`، والعنوان `X-Title: Mujtama Plus`) |

النماذج تُحسب تكلفتها من رقم OpenRouter نفسه (`usage.cost`)، فتظهر في لوحة التكلفة ويعمل السقف الشهري بدقة.

## الأولوية (المتغيرات الخاصة تغلب)
- لو وُضع `ASSISTANT_API_KEY` أو `OPENAI_API_KEY` ← المساعد يستخدمه بدل OpenRouter.
- لو وُضع `DEEPL_API_KEY` أو `OPENAI_API_KEY` ← الترجمة تستخدمه أولاً. `AI_TRANSLATE_PROVIDER=openrouter` يفرض OpenRouter.
- لو وُضع `AIHUB_FREE_KEY` ← مركز الذكاء المجاني يستخدمه مع `AIHUB_FREE_PROVIDER`.
- المفتاح يمكن أن يُقرأ من ملف: `OPENROUTER_API_KEY_FILE`.

## ماذا يحدث بدون المفتاح
- `/api/ai/config` ← `sellable: false` وكل ميزة ذكاء «قريباً»؛ زر الاشتراك معطّل ومكتوب عليه «قريباً».
- `POST /api/ai/subscribe` و`/api/membership/subscribe` (اشتراك أو تجديد) ← `409 ai_unavailable` «خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً».
- المشترك الحالي لا يُلغى اشتراكه؛ مهمة `ai.maintain` تمدّ نهاية اشتراكه يوماً عن كل يوم توقّف كامل (مرة واحدة لكل يوم، تُسجَّل في سجل التدقيق `ai_outage_credit`). يبدأ عدّ التوقف من أول تشغيل لهذا الإصدار.

## مساعد بلس وزر ✨ (v2.187)
- **المحادثة** (زر ✨ ← «اسأل مساعد بلس»): يفهم الفصحى واللهجة السعودية والإنجليزية، ويبحث في التطبيق قبل أن يرد (منشورات ومجتمعات ووظائف ودورات عامة + صفحات التطبيق). كل رابط يظهر من نتائج التطبيق نفسها، لا من النموذج.
- **أدوات الصفحة** (زر ✨): منشور ← لخّص / اشرح / فكرة رد · وظيفة ← ملخّص / «هل تناسبني؟» · دورة أو درس ← اشرح / اختبرني · وأنت تكتب ← إعادة صياغة / تحسين / أقصر / أكثر تهذيباً.
- **من يستخدمه (بالترتيب):** حساب العضو المربوط في مركز الذكاء ← مشترك Plus (ضمن حدود المساعد الشهرية) ← الحصة المجانية اليومية `AIHUB_FREE_DAILY` (نفس عدّاد مركز الذكاء) ← وإلا «مساعد بلس غير مفعّل بعد» (`503 not_configured`). لا يحتاج متغيراً جديداً: يكفي `OPENROUTER_API_KEY`.
- **الحد:** ١٢ رسالة/أداة في الدقيقة لكل عضو. لا تُحفظ المحادثات على الخادم.
- **تحقّق:** `GET /api/assistant/chat/state` ← `"available": true` و`"via"`.

---

# AI setup — one key (English, short)
Set **`OPENROUTER_API_KEY`** in Render → Environment (key from https://openrouter.ai/keys). That switches on the assistant, translation and the AI Hub free allowance. Optional: `AI_MODEL_FAST`, `AI_MODEL_SMART`, `ASSISTANT_EMBED_MODEL` (`off` = keyword search), cost cap `AI_PROVIDER_MONTHLY_USD` (default 5). Verify with `/api/assistant/config` (`available: true`), `/api/ai/config` (`sellable: true`) and **Test now** in `#/admin/aihub`. Without it, Plus is not sold (409 `ai_unavailable`) and live subscribers get +1 day per full outage day.

**Plus Assistant + ✨ (v2.187):** one chat (`POST /api/assistant/chat`) and page tools (`POST /api/assistant/tool`) on the same key — no new variable. Order: the member's own AI Hub account → Plus → the free daily allowance → «not available yet» (503). 12 requests / min per member; nothing stored. Check `GET /api/assistant/chat/state` (`available`, `via`).
