import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ShieldCheck, ScanSearch, Link2, FileSearch, GaugeCircle, Clock, CheckCircle2, CircleAlert, CircleSlash2, CircleHelp } from 'lucide-react';
import Mascot from '../components/Mascot';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';

/* ===== كيف يعمل ===== */
const PIPELINE = [
  ['01', 'تطبيع المدخلات', 'نحافظ على النص الأصلي كما هو، وننظّف المسافات فقط. هذا النص هو المرجع في التقرير.'],
  ['02', 'استخراج الكيانات', 'نلتقط الجهات المحتملة، التواريخ والمواعيد، الروابط، بيانات التواصل، والمبالغ المذكورة.'],
  ['03', 'استخراج الادعاءات', 'نفصل الجمل القابلة للفحص: موعد نهائي، رسوم، شروط أهلية، جهة، تواصل، رابط، ميزة أو تمويل.'],
  ['04', 'جمع المصادر', 'نجلب صفحة الرابط المرفق بعد فحص أمان، ونقبل فقط المحتوى النصي. عند ضبط مزود بحث على الخادم نضيف نتائج بحث حقيقية.'],
  ['05', 'مطابقة الادعاءات بالأدلة', 'نقارن التواريخ والأرقام والكلمات المفتاحية بين كل ادعاء وما ورد في المصادر، ونصنّف العلاقة: يدعم، يتعارض، أو سياق فقط.'],
  ['06', 'مراجعة الروابط', 'نفحص HTTPS، وعنوان IP المباشر، والنطاقات المشابهة للنطاقات الموثوقة، ومختصرات الروابط، والتحويلات، وامتدادات النطاقات المشبوهة.'],
  ['07', 'تجميع التقرير', 'نجمع الادعاءات والأدلة والحدود وخطوات التحقق اليدوي في تقرير واحد بحالة عامة وصفية.'],
  ['08', 'سجل التدقيق', 'نسجل مراحل الفحص وإصدار المحرك ووقت الإكمال، وكل إجراء إداري يُسجل في سجل تدقيق منفصل.'],
] as const;

export function HowItWorksPage() {
  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">المنهجية</div>
          <h1>كيف يعمل «مِعيار»؟</h1>
          <p>شرح صريح لما نفعله، وما لا نستطيع فعله. الهدف أن تفهم كيف وصلنا إلى النتيجة، لا أن تثق برقم فقط.</p>
        </div>

        <div className="steps-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          {PIPELINE.map(([num, title, desc]) => (
            <div className="step-card" key={num}>
              <span className="step-num">{num}</span>
              <h3>{title}</h3>
              <p>{desc}</p>
            </div>
          ))}
        </div>

        <div className="two-col" style={{ marginTop: '2rem' }}>
          <div className="card">
            <div className="rule-label">ما نفعله</div>
            <ul className="list-clean">
              <li><CheckCircle2 size={16} /> نعرض لكل ادعاء حالته ومقتطف الدليل ورابط المصدر.</li>
              <li><CheckCircle2 size={16} /> نذكر بوضوح متى يعمل الفحص في «وضع محدود» دون بحث خارجي.</li>
              <li><CheckCircle2 size={16} /> نتحقق من الروابط بأمان: بروتوكولات http/https فقط، ومنع العناوين المحلية والداخلية.</li>
              <li><CheckCircle2 size={16} /> نفصل الأمثلة التوضيحية تمامًا عن الفحوصات الحقيقية.</li>
              <li><CheckCircle2 size={16} /> لا نضع أسرار الخادم أو مفاتيح المزودات في المتصفح.</li>
            </ul>
          </div>
          <div className="card">
            <div className="rule-label">ما لا نفعله</div>
            <ul className="list-clean">
              <li><CircleSlash2 size={16} /> لا نعرض «نسبة موثوقية» أو درجة رقمية للثقة.</li>
              <li><CircleSlash2 size={16} /> لا نستخدم مخرجات نموذج لغوي كمصدر دليل.</li>
              <li><CircleSlash2 size={16} /> لا نخترع مصادر أو نتائج عند غياب المفاتيح أو فشل الجلب.</li>
              <li><CircleSlash2 size={16} /> لا نعتبر غياب الدليل دليلًا على أن الإعلان مزيف.</li>
              <li><CircleSlash2 size={16} /> لا نضمن صحة أي إعلان ولا نتحمل قرار التقديم أو الدفع.</li>
            </ul>
          </div>
        </div>

        <div className="card" style={{ marginTop: '1.2rem' }}>
          <div className="rule-label">مستويات المصادر</div>
          <div className="status-grid">
            <div className="status-item"><div><span className="badge badge-primary">مصدر A</span><p>الموقع الرسمي للجهة (نطاق مطابق لقائمة المصادر الموثوقة).</p></div></div>
            <div className="status-item"><div><span className="badge badge-primary">مصدر B</span><p>جهة حكومية أو أكاديمية أو شريكة معروفة.</p></div></div>
            <div className="status-item"><div><span className="badge badge-warning">مصدر C</span><p>إعلام معروف أو مصدر متخصص.</p></div></div>
            <div className="status-item"><div><span className="badge badge-muted">مصدر D</span><p>منشور عام أو مصدر غير مؤكد. يُعرض للسياق ولا يُعامل كدليل قاطع.</p></div></div>
          </div>
        </div>

        <div className="mascot-helper" style={{ marginTop: '1.6rem' }}>
          <Mascot state="analyzing" size={58} float={false} />
          <p>الفحص الآلي يساعدك على قراءة الإعلان بعين نقدية، لكن القرار النهائي يبقى لك: تحقق من الموقع الرسمي للجهة قبل أي خطوة.</p>
        </div>
      </div>
    </div>
  );
}

/* ===== المصادر الموثوقة ===== */
interface SourceItem { id: string; name: string; domain: string; category: string; officialUrl: string; verificationNotes: string | null; updatedAt: string }

export function SourcesPage() {
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  useEffect(() => {
    api.get<{ sources: SourceItem[] }>('/trusted-sources').then((r) => setSources(r.sources)).catch(() => setError('تعذر تحميل قائمة المصادر.')).finally(() => setLoading(false));
  }, []);

  const filtered = sources.filter((s) => !q.trim() || s.name.includes(q.trim()) || s.domain.includes(q.trim()) || s.category.includes(q.trim()));

  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">الشفافية</div>
          <h1>المصادر الموثوقة</h1>
          <p>
            قائمة النطاقات التي يعتبرها «مِعيار» مرجعًا رسميًا أو موثوقًا عند مراجعة الروابط وتصنيف المصادر. القائمة قابلة
            للتحديث من لوحة الإدارة، ووجود نطاق هنا لا يعني ضمان محتواه.
          </p>
        </div>

        <div className="notice" style={{ marginBottom: '1rem' }}>
          <ShieldCheck size={17} />
          <div>راجع دائمًا النطاق بنفسك. قد تتغير المواقع الرسمية أو تتوقف؛ الموقع الرسمي الحالي للجهة هو المرجع الأول.</div>
        </div>

        <div className="field" style={{ maxWidth: '360px' }}>
          <label htmlFor="src-q">بحث في القائمة</label>
          <input id="src-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم الجهة أو النطاق أو التصنيف…" />
        </div>

        {loading && <div className="skeleton" style={{ height: 180 }} />}
        {error && <div className="notice notice-danger">{error}</div>}
        {!loading && !error && (
          <div className="knowledge-grid">
            {filtered.map((s) => (
              <div className="card" key={s.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <h3>{s.name}</h3>
                  <span className="chip">{s.category}</span>
                </div>
                <div style={{ margin: '0.4rem 0' }}>
                  <span className="link-domain">{s.domain}</span>
                </div>
                {s.verificationNotes && <p className="small muted" style={{ marginBottom: '0.5rem' }}>{s.verificationNotes}</p>}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <a href={s.officialUrl} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-outline btn-sm">
                    زيارة الموقع الرسمي <ArrowUpRight size={14} />
                  </a>
                  <span className="small muted">آخر تحديث: {formatDate(s.updatedAt)}</span>
                </div>
              </div>
            ))}
            {filtered.length === 0 && <div className="empty-state" style={{ gridColumn: '1 / -1' }}>لا نتائج مطابقة.</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===== عن المنصة ===== */
export function AboutPage() {
  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">عن المنصة</div>
          <h1>مِعيار: أداة لقراءة الإعلانات بعين نقدية</h1>
          <p>منصة عربية مستقلة تساعد المستخدم على فحص الإعلانات والفرص الرقمية بالاستناد إلى أدلة يمكنه فتحها ومراجعتها.</p>
        </div>
        <div className="two-col">
          <div className="card">
            <div className="rule-label">الرسالة</div>
            <p>تنتشر إعلانات المنح والتدريبات والمسابقات عبر منصات التواصل، ويصعب على كثيرين معرفة ما إذا كانت صادرة عن جهة حقيقية أم لا. «مِعيار» لا يحكم على النوايا، بل يفصل الادعاءات ويقارنها بالمصادر المتاحة، ثم يعرض النتيجة والحدود بصراحة.</p>
            <p style={{ marginBottom: 0 }}>اسم «مِعيار» يعني المعيار أو المقياس الذي نقيس به. ونحن نستخدمه بمعنى: معيار للأدلة، لا حكم نهائي على الأشخاص أو الجهات.</p>
          </div>
          <div className="card">
            <div className="rule-label">المبادئ</div>
            <ul className="list-clean">
              <li><FileSearch size={16} /> شفافية كاملة: كل ادعاء مرتبط بدليله أو يظهر صراحة أنه غير محسوم.</li>
              <li><Link2 size={16} /> أمان أولًا: لا جلب لروابط داخلية، ولا مشاركة لأسرار الخادم مع المتصفح.</li>
              <li><GaugeCircle size={16} /> لا نسب مضللة: حالات وصفية بدلًا من أرقام ثقة.</li>
              <li><ScanSearch size={16} /> فصل واضح بين الأمثلة التوضيحية والفحوصات الحقيقية.</li>
              <li><Clock size={16} /> التحقق البشري إضافة توضيحية، ولا يغيّر الأدلة الأصلية.</li>
            </ul>
          </div>
        </div>
        <div className="card" style={{ marginTop: '1.2rem' }}>
          <div className="rule-label">فريق العمل والمساهمات</div>
          <p className="small muted" style={{ marginBottom: '0.4rem' }}>هذه المنصة مشروع تطويري. تفاصيل الفريق والمساهمات تُنشر في ملف المساهمات في المستودع بعد تعبئته من صاحب المشروع.</p>
          <p className="small muted" style={{ margin: 0 }}>لأي استفسار أو بلاغ عن محتوى، استخدم زر «الإبلاغ عن مشكلة» داخل صفحة التقرير.</p>
        </div>
      </div>
    </div>
  );
}

/* ===== الصفحات القانونية ===== */
const LEGAL = {
  privacy: {
    label: 'سياسة الخصوصية',
    title: 'سياسة الخصوصية',
    intro: 'نحترم خصوصيتك ونطلب أقل قدر ممكن من البيانات. توضح هذه السياسة ما نجمعه وكيف نستخدمه وكيف تحذفه.',
    sections: [
      ['ما نجمعه', ['الحساب: البريد الإلكتروني والاسم المعروض وكلمة المرور مجزأة (scrypt). لا نطلب اسمًا حقيقيًا أو رقم هاتف.', 'الفحوصات: نص الإعلان والرابط المرفق ونوع الفرصة ونتيجة الفحص. إن فحصت كزائر لا نربط الفحص بحساب.', 'بيانات تقنية: عنوان IP لأغراض تحديد معدل الطلبات ومنع الإساءة، وسجلات طلبات مختصرة دون أجسام الطلبات.']],
      ['كيف نستخدم البيانات', ['لتشغيل الفحص وعرض التقرير وحفظ سجل فحوصاتك إن كان لديك حساب.', 'لمراجعة البلاغات وتحسين جودة النتائج.', 'لا نبيع البيانات ولا نشاركها مع جهات إعلانية.']],
      ['ما لا نطلبه أبدًا', ['كلمات المرور الخاصة بخدمات أخرى.', 'أرقام البطاقات المصرفية أو صور المستندات الرسمية.', 'لا نطلب تحويلات مالية.']],
      ['مشاركة التقارير', ['عند إنشاء رابط مشاركة، يُخزَّن الرمز مجزأً في قاعدة البيانات وينتهي بعد 7 أيام. العرض المُشارك يخفي نص الإعلان ولا يكشف هوية من أنشأ الفحص.']],
      ['حقوقك', ['يمكنك تعديل اسمك المعروض، حذف أي فحص، أو حذف حسابك بالكامل من لوحة «حسابي». حذف الحساب يحذف فحوصاتك وروابط المشاركة نهائيًا.', 'بيانات الجلسة محفوظة في كوكي httpOnly ولا تُوضع في Local Storage.']],
    ],
  },
  terms: {
    label: 'شروط الاستخدام',
    title: 'شروط الاستخدام',
    intro: 'باستخدامك «مِعيار» فإنك توافق على الشروط التالية. صيغت بلغة واضحة ومختصرة.',
    sections: [
      ['طبيعة الخدمة', ['«مِعيار» أداة مساعدة لفحص الإعلانات بالاستناد إلى مصادر متاحة. النتائج تقديرية وتعتمد على ما أمكن جمعه من بيانات وقت الفحص.', 'لا تُعد النتائج استشارة قانونية أو مالية ولا حكمًا قضائيًا على أي جهة.']],
      ['استخدام مقبول', ['يُمنع استخدام المنصة لفحص محتوى غير قانوني أو للاعتداء على الخدمة أو تجاوز حدود الطلبات.', 'يُمنع انتحال شخصية جهة أو نشر افتراءات عن أشخاص أو مؤسسات باسم المنصة.']],
      ['الحساب', ['أنت مسؤول عن سرية كلمة مرورك وعن كل نشاط يجري عبر حسابك.', 'يحق للإدارة إيقاف أي حساب يسيء استخدام الخدمة، مع تسجيل الإجراء في سجل التدقيق.']],
      ['الملكية الفكرية', ['نصوص المنصة وتصميمها وشخصيتها مملوكة لصاحب المشروع. يمكنك مشاركة نتائج فحوصاتك عبر روابط المشاركة المتاحة في المنصة.']],
      ['التعديلات', ['قد نحدّث هذه الشروط عند إضافة مزايا جديدة، وسنوضح تاريخ آخر تحديث في هذه الصفحة.']],
    ],
  },
  disclaimer: {
    label: 'إخلاء المسؤولية',
    title: 'إخلاء المسؤولية',
    intro: 'نلتزم بالصدق حول ما تستطيع المنصة فعله وما لا تستطيعه. هذا الإخلاء جزء أساسي من طريقة عملنا.',
    sections: [
      ['لا ضمان لصحة الإعلان', ['حالة «مدعوم بالأدلة» تعني أن الادعاءات التي أمكن فحصها وجدنا ما يدعمها في المصادر المتاحة وقت الفحص. لا تعني ضمانًا كاملًا لصحة الإعلان أو استمراره.', 'حالة «أدلة غير كافية» لا تعني أن الإعلان مزيف؛ تعني فقط أن الأدلة المتاحة لم تحسم الأمر.']],
      ['حدود الفحص الآلي', ['الفحص يعتمد على مطابقة نصية وتاريخية وقد تفوته فروق لغوية أو سياقية أو صور ومقاطع لا نقرأها.', 'قد تتغير المواقع والمصادر بعد وقت الفحص.']],
      ['الأمثلة التوضيحية', ['الأمثلة الثلاثة في قسم «أمثلة توضيحية» بيانات ثابتة للشرح تستخدم نطاقات محجوزة مثل example.com ولا تمثل أي جهة حقيقية.']],
      ['المسؤولية', ['القرار النهائي في التقديم أو الدفع أو مشاركة البيانات يقع على المستخدم. تحقق دائمًا من الموقع الرسمي للجهة عبر بحث مباشر.']],
    ],
  },
} as const;

export function LegalPage({ kind }: { kind: keyof typeof LEGAL }) {
  const data = LEGAL[kind];
  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">{data.label}</div>
          <h1>{data.title}</h1>
          <p>{data.intro}</p>
        </div>
        <div className="legal-body">
          {data.sections.map(([head, items]) => (
            <section key={head}>
              <h2>{head}</h2>
              <ul>
                {items.map((it, i) => <li key={i}>{it}</li>)}
              </ul>
            </section>
          ))}
          <p className="small muted" style={{ marginTop: '1.6rem' }}>آخر تحديث: 2026</p>
          <Link to="/" className="btn btn-outline"><CircleAlert size={15} style={{ display: 'none' }} /> العودة إلى الرئيسية</Link>
        </div>
      </div>
    </div>
  );
}

/* ===== 404 ===== */
export function NotFoundPage() {
  return (
    <div className="page">
      <div className="container">
        <div className="empty-state" style={{ padding: '3rem 1.2rem' }}>
          <CircleHelp size={34} style={{ marginBottom: '0.5rem' }} />
          <h3>الصفحة غير موجودة</h3>
          <p>قد يكون الرابط قديمًا أو مكتوبًا بشكل غير صحيح.</p>
          <Link to="/" className="btn btn-primary">العودة إلى الرئيسية</Link>
        </div>
      </div>
    </div>
  );
}
