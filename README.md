# مِعيار — MI'YAR

منصة عربية (RTL) لفحص موثوقية الإعلانات والفرص الرقمية بالاستناد إلى الأدلة. تعرض النتائج بحالات وصفية
(`SUPPORTED` / `CONFLICT_FOUND` / `INSUFFICIENT_EVIDENCE` / `MIXED` / `CHECK_FAILED`) بدلًا من «نسبة ثقة».

## المعمارية

- **Supabase PostgreSQL = قاعدة بيانات فقط.** لا يوجد أي اتصال مباشر بين المتصفح وقاعدة البيانات.
- **Backend مستقل** (Express + TypeScript) يملك المصادقة، الصلاحيات، التحقق من المدخلات، حماية SSRF/CSRF، تحديد الطلبات، منطق التحقق، ومزودات البحث/الذكاء الاصطناعي.
- **الواجهة** (Vite + React) تتعامل مع `/api/v1` فقط، ولا تحتوي أي مفاتيح أو بيانات اتصال بقاعدة البيانات.

```text
الواجهة (React) ──HTTPS──▶ Backend /api/v1 ──▶ Middleware (أمان، جلسات، صلاحيات، حدود)
                                              ├─▶ Modules (auth, checks, reports, admin, public)
                                              ├─▶ Services (verification engine, providers)
                                              └─▶ Database Access Layer ──▶ Supabase PostgreSQL
```

### شجرة الخادم

```text
server/
  index.ts                      نقطة التشغيل (ترحيلات + بذر + خادم)
  src/
    config/env.ts               متغيرات البيئة
    core/http.ts                استجابات وأخطاء موحدة
    middleware/                 requestId, security headers, CSRF, CORS, rate limit, auth, errorHandler
    modules/                    auth, checks, reports, admin, public (routers)
    services/verification/      extract, match, linkReview, safeFetch (SSRF), run, demo
    providers/                  search (Tavily/Serper), llm (OpenAI-compatible)
    security/password.ts        scrypt hashing
    validators/common.ts        مخططات zod
    database/
      connection/index.ts       محول قاعدة البيانات (pg Pool لـSupabase أو PGlite محلية للتطوير)
      migrations/*.sql          ملفات SQL مرقمة (users, checks, reports, sources/knowledge/audit, RLS)
      migrate.ts                تشغيل الترحيلات وتسجيلها في schema_migrations
      repositories/             كل استعلامات SQL (profiles, sessions, checks, reports, sources, knowledge, audit)
      seed.ts                   مصادر موثوقة + مقالات + أمثلة توضيحية + أول مدير
```

## التشغيل المحلي

```bash
npm install
cp .env.example .env   # يمكن تركه فارغًا للتطوير المحلي
npm run dev            # واجهة على 5173 + خادم على 8787
```

بدون رابط PostgreSQL صالح يعمل الخادم على **PGlite محلية** في `data/pglite` (PostgreSQL مدمجة، للتطوير فقط).
عند أول تشغيل يُنشأ حساب مدير ويُطبع بريده وكلمة مروره المؤقتة في سجل الخادم مرة واحدة.

### اختيار قاعدة البيانات

- إن وُجد `DATABASE_POOL_URL` فهو المستخدم (الأولوية للـPooler).
- وإلا يُستخدم `DATABASE_URL`. القيمة يجب أن تبدأ بـ `postgresql://` أو `postgres://`؛ أي قيمة أخرى (مثل رابط https) تُتجاهل مع تحذير في السجل.
- يُفعَّل SSL دائمًا إلا إذا احتوى الرابط على `sslmode=disable`.
- الصندوق (Pool) يُغلق عند إيقاف الخادم (`SIGINT`/`SIGTERM`)، وعدد اتصالاته من `DATABASE_POOL_MAX` (افتراضي 10).
- Pooler منفذ 5432 (Session) أو 6543 (Transaction) متوافق مع `pg Pool` لأن الاستعلامات معلمية وغير مسماة.
- للتحقق من الاتصال دون طباعة أي سر: `node scripts/db-check.mjs` (يطبع المضيف ونوع PostgreSQL وحالة RLS والصلاحيات).

للإنتاج:

```bash
npm run build
npm start              # يخدم dist/ و /api/v1 على API_PORT (8787)
```

## ربط Supabase

1. أنشئ مشروع Supabase، ثم انسخ رابط الاتصال من Project Settings → Database.
2. ضع القيم في `.env` (لا ترفعه إلى Git):
   ```env
   DATABASE_URL=postgresql://postgres:...@db.<ref>.supabase.co:5432/postgres?sslmode=require
   DATABASE_POOL_URL=postgresql://postgres.<ref>:...@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```
3. شغّل الترحيلات: `npm run migrate` (تُنشئ كل الجداول والفهارس والقيود وتفعيل RLS).
   - الملفات الخمسة تُنفَّذ بالترتيب `001`→`005`، كل ملف داخل معاملة واحدة، وتُسجَّل في `schema_migrations`.
   - إعادة التشغيل آمنة: الملفات المطبقة تُتخطى، والجداول/الفهارس تستخدم `IF NOT EXISTS`.
4. للتطبيق في الإنتاج: استخدم **Pooler** في `DATABASE_POOL_URL`، واضبط `NODE_ENV=production` و`COOKIE_SECURE=true` و`APP_URL`.

> إذا لم تُضبط `DATABASE_URL` فالتطبيق لا يتصل بـSupabase، ويعمل على PGlite المحلية فقط.

### أمان قاعدة البيانات

- كل الاستعلامات معلمية (`$1, $2…`) داخل طبقة repositories، ولا يُمرر أي SQL من المستخدم.
- RLS مفعّل على كل الجداول دون سياسات عامة، مع سحب صلاحيات `anon`/`authenticated` عند وجودها، كطبقة دفاع إضافية.
- لا تضع `DATABASE_URL` أو مفاتيح المزودات في أي متغير `VITE_*`.

## مزودات اختيارية (بحث / نموذج لغوي)

بدون مفاتيح يعمل الفحص في **وضع محدود معلن** (الروابط المباشرة فقط، دون اختراع نتائج).

### محرك البحث متعدد المصادر (الإصدار 2.0.0)

- المزودات المدعومة عبر واجهة موحدة مستقلة: **Tavily** (`TAVILY_API_KEY`)، **Brave Search** (`BRAVE_API_KEY`)، **Serper** (`SERPER_API_KEY`)، **Bing Web Search v7** (`BING_API_KEY`)، **Google Programmable Search** (`GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX`).
- التفعيل من البيئة فقط: `SEARCH_PROVIDERS=tavily,brave,serper,bing,google_cse`، أو اتركها فارغة لتفعيل كل مزود وُضع مفتاحه، أو `none` للتعطيل. لا مفاتيح في الواجهة أو JavaScript المتصفح.
- يدعم أكثر من مزود في الفحص نفسه (`SEARCH_PROVIDERS_PER_QUERY`، افتراضي 2 عند توفر مزودين)، مع إزالة التكرار بين المزودات، وتسجيل المزود لكل نتيجة، واستمرار بقية المزودات عند فشل أحدها (429 / 5xx / مهلة / شبكة / رد غير صالح) ومحاولة مزود بديل.
- **الروابط المباشرة أولًا:** تُستخرج كل روابط الإعلان وتُفحص قبل البحث العام عبر `safeFetch` (مع حماية SSRF الحالية)، وتُصنف إلى: صفحة برنامج رسمية، صفحة تقديم رسمية، صفحة جهة رسمية، نموذج تسجيل، شبكة تواصل، مرجع طرف ثالث، وجهة غير معروفة — مع تسجيل حالة الصفحة (متاحة/تحويل/تسجيل دخول/ديناميكية/غير مطابقة/محظورة). النطاق الرسمي وحده لا يثبت الإعلان.
- **تخطيط الاستعلامات:** استعلامات متعددة للبرنامج والجهة والسنة ولكل ادعاء (عربي/إنجليزي حسب لغة الإعلان والأسماء)، مع منع التشابه، وتوسّع محسوب للادعاءات غير المغطاة، والتوقف عند التكرار أو ضعف الصلة. كل الاستعلامات ونتائجها الخام تُسجل في التقرير وقاعدة البيانات (`search_queries` و`search_results`).
- **المصادر:** تصنيف أولي/مستقل/متخصص/سياق أو تحذير/غير مؤكد، واستبعاد غير المرتبط مع سبب ظاهر، وتقييم جودة داخلي قابل للتفسير (لا يُعرض كنسبة ثقة). الهدف 12–20 مرشحًا (حتى 24 افتراضيًا) و8–15 مصدرًا ذا صلة كحد أقصى افتراضي، دون حشو أو تكرار.
- **الأدلة:** لا يُستخدم مقتطف البحث كدليل إثبات أو تعارض؛ يظهر كمصدر سياق فقط. الأدلة تحتاج صفحة مجلوبة ومقتطفًا حرفيًا. المصادر السياقية لا تُعرض كأدلة إثبات.
- **حالات الادعاء:** `SUPPORTED`، `PARTIALLY_SUPPORTED`، `CONTRADICTED`، `CONFLICTING_EVIDENCE`، `OUTDATED`، `UNVERIFIED`، `NOT_APPLICABLE`، `NOT_CHECKED`. التعارض يُكتشف في التواريخ والرسوم/التمويل والإغلاق/الإلغاء والعمر، ولا يُحسم آليًا عند تعارض المصادر. الموعد النهائي الذي مضى يُصنف `OUTDATED`.
- **حدود الأداء:** `SEARCH_MAX_QUERIES` (10)، `SEARCH_RESULTS_PER_PROVIDER` (5)، `SEARCH_MAX_CANDIDATES` (24)، `SEARCH_MAX_FETCH_PAGES` (16)، `SEARCH_MAX_SOURCES` (15)، `SEARCH_MAX_CALLS_PER_PROVIDER`، `SEARCH_MAX_DIRECT_URLS` (8)، `SEARCH_MAX_EXPANSION_ROUNDS` (2)، `SEARCH_TIMEOUT_MS`، `SEARCH_MAX_RETRIES`، `SEARCH_QUERY_CONCURRENCY`، `SEARCH_FETCH_CONCURRENCY`، `SEARCH_CACHE_TTL_MS`، `PAGE_CACHE_TTL_MS`، `PAGE_FETCH_TIMEOUT_MS`، `VERIFY_TOTAL_TIMEOUT_MS`. التخزين المؤقت للبحث والصفحات في ذاكرة الخادم مع إلغاء المهام عند انتهاء الفحص.
- الترحيل `006_multi_source_verification.sql` يضيف حقول المصادر والأدلة وجدولَي سجل البحث، ويوسع حالات الادعاء، دون تعديل ترحيلات سابقة أو بيانات قائمة. RLS مفعّل على الجدولين الجديدين.

### نموذج اللغة (اختياري)

- `AI_PROVIDER=openrouter|openai|openai-compatible` + `AI_API_KEY` + `AI_BASE_URL` + `AI_MODEL`: يُستخدم لاستخراج الادعاءات فقط، مع رفض أي اقتباس غير موجود حرفيًا في النص، والتحقق من أن نص الادعاء لا يضيف أرقامًا أو شروطًا غير موجودة في الاقتباس. العناوين والعبارات الإنشائية لا تُقبل كادعاءات. لا يُعتبر مصدر دليل أبدًا.
- تغيير الموديل أو المزود يتم من متغيرات البيئة فقط دون تعديل الكود (مثال OpenRouter: `AI_BASE_URL=https://openrouter.ai/api/v1` و`AI_MODEL=vendor/model:free`).
- `AI_TIMEOUT_MS` (افتراضي 25000) و`AI_MAX_RETRIES` (افتراضي 1، بحد أقصى 3): عند 429/5xx/انتهاء المهلة/رد غير صالح يُعاد المحاولة ضمن الحد ثم يعود الفحص إلى استخراج القواعد مع ذكر السبب في حدود التقرير.
- فحص المزودين الحقيقيين دون قاعدة بيانات: `npx tsx scripts/providers-check.ts`، وفحص معالجة الأخطاء عبر خادم وهمي: `scripts/llm-error-check.ts` و`scripts/search-providers-check.ts`.

## واجهة API (`/api/v1`)

| المسار | الوصول | الوصف |
| --- | --- | --- |
| `POST /checks` | عام (حد معدل) | إنشاء فحص |
| `GET /checks` | مستخدم | سجل فحوصاتي |
| `GET /checks/:id` | المالك / المدير / فحص زائر | التقرير |
| `DELETE /checks/:id` | المالك / المدير | حذف |
| `POST/DELETE /checks/:id/share` | المالك / المدير | رابط مشاركة مؤقت (7 أيام) أو إلغاؤه |
| `POST /checks/:id/reports` | عام | الإبلاغ عن مشكلة |
| `GET /share/:token` | عام | تقرير مُشارك بدون نص الإعلان |
| `POST /auth/register|login|logout`، `GET /auth/me`، `PATCH /auth/profile`، `DELETE /auth/account` | — | المصادقة والحساب |
| `GET /health`، `/meta`، `/demo`، `/demo/:id`، `/trusted-sources`، `/knowledge`، `/knowledge/:slug` | عام | بيانات عامة |
| `/admin/*` | مدير فقط (RBAC على الخادم) | نظرة عامة، مستخدمون، بلاغات، فحوصات + ملاحظة مراجعة، مصادر، مقالات، سجل تدقيق |

كل الطلبات المغيّرة تتطلب ترويسة `X-Requested-With: miyar-web` وتطابق `Origin` عند وجوده (حماية CSRF).
الاستجابات الناجحة: `{ "data": ... }`. الأخطاء: `{ "error": "...", "requestId": "..." }`.

## الأمان المنفذ

- جلسات عبر كوكي `httpOnly` + `SameSite=Lax` (+ `Secure` في الإنتاج)؛ رمز الجلسة عشوائي ويُخزن مجزأً (SHA-256).
- كلمات مرور بـ scrypt بملح عشوائي ومقارنة زمنية ثابتة.
- الصلاحيات تُقرأ من قاعدة البيانات في كل طلب؛ لا يستطيع المستخدم ترقية نفسه.
- حماية SSRF: http/https فقط، منع العناوين الخاصة/المحلية/metadata، فحص DNS وتثبيت النتيجة، إعادة الفحص بعد كل تحويل، حدود حجم ووقت ونوع محتوى.
- ترويسات أمان (CSP، nosniff، X-Frame-Options، Referrer-Policy، HSTS عند HTTPS…)، تحديد 64KB لجسم الطلب، حد معدل لكل IP (مع `TRUST_PROXY` لمنع تزوير `X-Forwarded-For`)، وأخطاء عامة دون تفاصيل داخلية.
- تحقق ثابت الزمن من كلمة المرور حتى عند عدم وجود الحساب (يمنع كشف البريد المسجل).
- حماية آخر مدير نشط من الإيقاف أو إزالة الصلاحية، ولا يستطيع أي مستخدم ترقية نفسه.
- حماية SSRF تشمل IPv4 وIPv6 (بما فيها `::1` و`::ffff:127.0.0.1` والصيغ الموسعة)، وتثبيت عنوان DNS بعد الفحص، وفحص كل تحويل، ورفض المحتوى المضغوط أو غير النصي.

## فحوصات التشغيل

```bash
npm run typecheck
npm run build
npm run migrate                         # ترحيلات PostgreSQL (أو PGlite عند غياب الرابط)
node scripts/db-check.mjs               # اتصال PostgreSQL + RLS + الصلاحيات
node scripts/api-smoke.mjs              # 50 فحص API (يتطلب خادمًا يعمل؛ ADMIN_PASS_FOR_TEST لاختبارات المدير)
node scripts/integration-check.mjs      # تكامل HTTP مع PostgreSQL والمزودين (ينشئ مستخدمًا ويحذفه)
node scripts/visual-qa.mjs              # لقطات Desktop/Mobile فاتح/داكن + فحص overflow (يتطلب خادم 8790)
npm run test:regression                 # 198 فحص محرك التحقق متعدد المصادر (Fixtures محلية بلا شبكة أو قاعدة بيانات)
npm run test:providers                  # 19 فحصًا لواجهات مزودات البحث الخمسة عبر خادم وهمي محلي
```

<!-- deploy: provider config check -->
