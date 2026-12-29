import { getDb } from './connection/index.js';
import { countActiveAdmins, createProfile } from './repositories/profiles.repo.js';
import { insertCheck } from './repositories/checks.repo.js';
import { hashPassword } from '../security/password.js';
import { config } from '../config/env.js';
import { DEMO_REPORTS } from '../services/verification/demo.js';
import { newId, randomToken } from '../utils/tokens.js';

const SOURCES = [
  { id: 'src_ckp_eg', name: 'جائزة الدولة للمبدع الصغير', domain: 'ckp.eg', category: 'مسابقات وجهات رسمية', official_url: 'https://www.ckp.eg/', verification_notes: 'الموقع الرسمي للجائزة حسب ما ورد في دليل المشروع. راجع الموقع للتأكد من شروط الدورة الحالية.' },
  { id: 'src_mohesr', name: 'وزارة التعليم العالي والبحث العلمي (مصر)', domain: 'mohesr.gov.eg', category: 'جهات حكومية', official_url: 'https://mohesr.gov.eg/', verification_notes: 'نطاق حكومي مصري. تأكد من النطاق الحالي عبر الموقع قبل الاعتماد عليه.' },
  { id: 'src_itida', name: 'هيئة تنمية صناعة تكنولوجيا المعلومات (ITIDA)', domain: 'itida.gov.eg', category: 'جهات حكومية', official_url: 'https://www.itida.gov.eg/', verification_notes: 'نطاق حكومي مصري معروف. راجع الموقع الرسمي للتأكد.' },
  { id: 'src_un', name: 'الأمم المتحدة', domain: 'un.org', category: 'منظمات دولية', official_url: 'https://www.un.org/', verification_notes: 'نطاق المنظمة الدولية الرئيسي.' },
  { id: 'src_unicef', name: 'منظمة الأمم المتحدة للطفولة (اليونيسف)', domain: 'unicef.org', category: 'منظمات دولية', official_url: 'https://www.unicef.org/', verification_notes: 'نطاق المنظمة الدولية الرئيسي.' },
  { id: 'src_undp', name: 'برنامج الأمم المتحدة الإنمائي', domain: 'undp.org', category: 'منظمات دولية', official_url: 'https://www.undp.org/', verification_notes: 'نطاق المنظمة الدولية الرئيسي.' },
  { id: 'src_bbc', name: 'بي بي سي', domain: 'bbc.com', category: 'جهات إعلامية', official_url: 'https://www.bbc.com/', verification_notes: 'جهة إعلامية دولية معروفة.' },
  { id: 'src_aljazeera', name: 'الجزيرة نت', domain: 'aljazeera.net', category: 'جهات إعلامية', official_url: 'https://www.aljazeera.net/', verification_notes: 'جهة إعلامية عربية معروفة.' },
];

const KNOWLEDGE = [
  {
    id: 'kn_read_ad', slug: 'how-to-read-opportunity-ads', title: 'كيف تقرأ إعلان فرصة قراءة نقدية؟',
    summary: 'خمسة أسئلة تكشف معظم نقاط الغموض في أي إعلان منحة أو تدريب أو مسابقة.',
    body: `## خمسة أسئلة قبل أن تثق بأي إعلان\n\n1. **من الجهة؟** ابحث عن الاسم الكامل للجهة، وهل لها موقع رسمي معروف.\n2. **أين نُشر الإعلان؟** منشور على موقع الجهة يختلف عن منشور في مجموعة أو رسالة معاد إرسالها.\n3. **ما الموعد النهائي؟** هل التاريخ مكتوب بوضوح؟ وهل يظهر في المصدر الرسمي؟\n4. **هل هناك رسوم؟** كثير من الفرص الحقيقية مجانية. اطلب دائمًا مصدرًا رسميًا يذكر الرسوم.\n5. **ما البيانات المطلوبة؟** لا ترسل كلمات مرور أو أرقام بطاقات أو صور بطاقة شخصية.\n\n## علامات تستحق التأني\n\n- شعار جهة رسمية في صورة. الصورة وحدها لا تثبت شيئًا.\n- رابط يشبه اسم الجهة لكن بحرف زائد أو نطاق مختلف.\n- ضغط زمني مثل «آخر 24 ساعة» أو «أعداد محدودة».\n- طلب مشاركة الإعلان مع أصدقائك أو رسوم «تسجيل» عبر تحويل شخصي.`,
  },
  {
    id: 'kn_domains', slug: 'checking-domain-names', title: 'قراءة اسم النطاق: الفرق بين الموقع الرسمي والنطاق المشابه',
    summary: 'تعرّف على علامات النطاقات المشابهة التي تُستخدم لانتحال هوية الجهات.',
    body: `## ما هو النطاق؟\n\nالنطاق هو الجزء الأساسي من العنوان مثل \`example.org\`. الجزء الذي يسبق أول نقطة هو الاسم، وما بعده هو الامتداد.\n\n## علامات النطاق المشابه\n\n- حرف زائد أو ناقص: \`exarnple.org\` بدلًا من \`example.org\`.\n- امتداد مختلف: \`example.com\` بدلًا من \`example.gov.eg\`.\n- كلمات مضافة توحي بالرسمية: \`example-official.net\`.\n- أسماء نطاقات فرعية طويلة تخفي النطاق الحقيقي: \`example.org.login-secure.xyz\`.\n\n## قواعد عملية\n\n- HTTPS ضروري لكنه لا يعني أن الجهة موثوقة.\n- افتح الموقع الرسمي يدويًا من محرك بحث أو من مصدر تعرفه، ولا تعتمد على الرابط الوارد في الإعلان وحده.\n- عند وجود اختلاف في النطاق، اعتبره مؤشرًا يستدعي التحقق لا دليلًا نهائيًا على الاحتيال.`,
  },
  {
    id: 'kn_no_score', slug: 'why-no-trust-score', title: 'لماذا لا يعرض مِعيار «نسبة موثوقية»؟',
    summary: 'شرح مبسط لمنهجية مِعيار: حالات وصفية مبنية على الأدلة بدلًا من رقم واحد مضلل.',
    body: `## المشكلة مع نسبة واحدة\n\nرقم مثل «98% موثوق» يوحي بدقة لا يمكن إثباتها دون بيانات تقييم حقيقية. كما أن الرقم يخفي تفاصيل مهمة: ربما الجهة صحيحة لكن الموعد خاطئ.\n\n## ما نفعله بدلًا من ذلك\n\n- نستخرج الادعاءات القابلة للفحص من الإعلان.\n- نجمع أدلة من مصادر يمكن فتحها.\n- نعرض لكل ادعاء: مدعوم، متعارض، غير محسوم، أو لم يُفحص.\n- نذكر حدود التحليل دائمًا.\n\n## معنى الحالات العامة\n\n- **مدعوم بالأدلة**: الادعاءات الأساسية التي فُحصت وجدت ما يدعمها.\n- **تعارض واضح**: ظهر اختلاف بين ادعاء ومصدر موثوق.\n- **أدلة غير كافية**: لم نجد ما يكفي للحكم، وهذا لا يعني أن الإعلان مزيف.\n- **نتائج مختلطة**: بعض الادعاءات مدعوم وبعضها متعارض أو غير محسوم.`,
  },
  {
    id: 'kn_data', slug: 'protecting-your-data', title: 'بياناتك قبل أن ترسلها: ما لا يجب أن تضعه في أي نموذج',
    summary: 'قائمة سريعة بما لا يجب مشاركته عند التقديم على الفرص الرقمية.',
    body: `## لا ترسل أبدًا\n\n- كلمات المرور أو رموز التحقق.\n- أرقام البطاقات المصرفية.\n- صور البطاقة الشخصية أو جواز السفر لجهة لا تعرفها.\n- تحويلات مالية عبر وسائل شخصية.\n\n## خطوات آمنة\n\n- ابحث عن بيانات التواصل على الموقع الرسمي للجهة.\n- استخدم بريدًا إلكترونيًا منفصلًا للتسجيلات.\n- اطلب من شخص بالغ موثوق مراجعة أي طلب يبدو غريبًا.\n- عند الشك، أبلغ الجهة الرسمية أو اترك الفرصة.`,
  },
];

export async function seedDatabase(): Promise<void> {
  const db = getDb();

  for (const s of SOURCES) {
    await db.query(
      `INSERT INTO trusted_sources (id, name, domain, category, official_url, verification_notes, is_active, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE,NOW()) ON CONFLICT (id) DO NOTHING`,
      [s.id, s.name, s.domain, s.category, s.official_url, s.verification_notes],
    );
  }

  for (const k of KNOWLEDGE) {
    await db.query(
      `INSERT INTO knowledge_articles (id, slug, title, summary, body, published, updated_at)
       VALUES ($1,$2,$3,$4,$5,TRUE,NOW()) ON CONFLICT (id) DO NOTHING`,
      [k.id, k.slug, k.title, k.summary, k.body],
    );
  }

  // أمثلة توضيحية ثابتة موسومة بوضوح (is_demo = TRUE) ومنفصلة عن فحوصات المستخدمين
  for (const r of DEMO_REPORTS) {
    await insertCheck(r, null, true);
  }

  // إنشاء أول حساب مدير إذا لم يوجد أي مدير نشط
  if ((await countActiveAdmins()) === 0) {
    const email = (config.adminEmail || 'admin@miyar.local').toLowerCase();
    const generated = !config.adminPassword;
    const password = config.adminPassword || `My-${randomToken(5)}`;
    const existing = await db.one<{ id: string }>('SELECT id FROM profiles WHERE email = $1', [email]);
    if (!existing) {
      await createProfile({ id: newId('usr'), email, passwordHash: hashPassword(password), displayName: 'مدير مِعيار', role: 'admin' });
      console.log('======================================================');
      console.log('تم إنشاء حساب المدير الأول:');
      console.log(`  البريد: ${email}`);
      console.log(`  كلمة المرور: ${password}${generated ? '  (مؤقتة — غيّرها وغيّر ADMIN_PASSWORD في .env)' : ''}`);
      console.log('======================================================');
    } else {
      // حساب موجود بنفس البريد لكن ليس مديرًا: لا نرقّيه تلقائيًا
      console.warn('[seed] يوجد حساب بهذا البريد وليس مديرًا. حدّد ADMIN_EMAIL آخر أو رقِّ الحساب من قاعدة البيانات.');
    }
  }
}
