import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, FileSearch, Link2, ScanSearch, ShieldCheck, Sparkles, Split, AlertTriangle, FileText, X } from 'lucide-react';
import Mascot from '../components/Mascot';
import { DemoBadge } from '../components/badges';
import { api, ApiError } from '../lib/api';
import type { CheckReport, OpportunityType } from '../../shared/types';
import { OPPORTUNITY_LABELS } from '../../shared/types';

const MINI_CLAIMS = [
  {
    id: 'deadline',
    label: '«آخر موعد للتقديم 15 يناير 2026»',
    status: 'مدعوم',
    kind: 'ok' as const,
    evidence: 'موقع الجهة الرسمي: «يُغلق التقديم على البرنامج في 15 يناير 2026».',
    source: 'مصدر من المستوى A — الموقع الرسمي للجهة (مثال توضيحي).',
  },
  {
    id: 'fee',
    label: '«التقديم مجاني بالكامل»',
    status: 'مدعوم',
    kind: 'ok' as const,
    evidence: 'صفحة الأسئلة الشائعة: «لا توجد أي رسوم للتسجيل في البرنامج».',
    source: 'مصدر من المستوى A — الموقع الرسمي للجهة (مثال توضيحي).',
  },
  {
    id: 'prize',
    label: '«أفضل 10 مشاركين يحصلون على منحة كاملة»',
    status: 'غير محسوم',
    kind: 'warn' as const,
    evidence: 'لم نجد في المصادر المتاحة ما يذكر عدد المنح أو قيمتها. غياب الدليل لا يعني أن الادعاء خاطئ.',
    source: 'لا يوجد دليل مسجل (مثال توضيحي).',
  },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<OpportunityType>('other');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState('deadline');
  const active = MINI_CLAIMS.find((c) => c.id === selected)!;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (text.trim().length < 30) {
      setError('الصق نص الإعلان كاملًا (30 حرفًا على الأقل) حتى نتمكن من استخراج الادعاءات.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ report: CheckReport }>('/checks', { text: text.trim(), url: url.trim() || null, opportunityType: type });
      navigate(`/report/${res.report.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذر بدء الفحص. حاول مرة أخرى.');
      setLoading(false);
    }
  };

  return (
    <>
      {/* ===== البطل ===== */}
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <div className="hero-eyebrow">منصة عربية للتحقق من الإعلانات</div>
            <h1>
              افحص الإعلان <em>قبل</em> أن تصدّقه.
            </h1>
            <p className="hero-lead">
              الصق نص إعلان منحة أو تدريب أو مسابقة، وأرفق رابطه إن أردت. يستخرج «مِعيار» الادعاءات القابلة للفحص،
              يقارنها بالمصادر المتاحة، ويعرض لك الأدلة واحدة واحدة: ما يدعمها، وما يتعارض معها، وما لم يُحسم.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
              <a href="#quick-check" className="btn btn-primary btn-lg">
                <ScanSearch size={18} /> ابدأ فحصًا الآن
              </a>
              <Link to="/demo" className="btn btn-outline btn-lg">
                <Sparkles size={17} /> شاهد أمثلة توضيحية
              </Link>
            </div>
            <p className="small muted" style={{ marginTop: '0.9rem', marginBottom: 0 }}>
              لا نعرض «نسبة موثوقية». نعرض حالات واضحة مبنية على أدلة يمكنك فتحها. <Link to="/how-it-works">كيف يعمل الفحص؟</Link>
            </p>
          </div>

          <div className="ad-stage" aria-hidden="true">
            <div className="ad-sheet">
              <div className="ad-sheet-head">
                <span className="mono muted">إعلان على وسائل التواصل</span>
                <DemoBadge />
              </div>
              <p className="ad-sheet-text">
                فرصة تدريب صيفي لطلاب الثانوية! <mark>التقديم مجاني بالكامل</mark>. <mark>آخر موعد 15 يناير 2026</mark>. سجّل قبل
                نفاد الأماكن عبر الرابط، وشارك المنشور مع أصدقائك.
              </p>
              <div className="ad-sheet-foot">
                <span className="chip">موعد نهائي</span>
                <span className="chip">رسوم</span>
                <span className="chip">أهلية</span>
                <span className="chip">رابط</span>
              </div>
            </div>
            <div className="flow-stack">
              <div className="flow-step"><span className="step-ico"><FileSearch size={15} /></span> استخراج الادعاءات</div>
              <div className="flow-step"><span className="step-ico"><Link2 size={15} /></span> جمع المصادر ومراجعة الروابط</div>
              <div className="flow-step"><span className="step-ico"><Split size={15} /></span> مقارنة كل ادعاء بالأدلة</div>
              <div className="flow-step"><span className="step-ico"><ShieldCheck size={15} /></span> تقرير بحالات واضحة</div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== صندوق الفحص السريع ===== */}
      <section id="quick-check" className="container" style={{ scrollMarginTop: '84px' }}>
        <form className="quick-check" onSubmit={onSubmit}>
          <div className="qc-head">
            <div className="rule-label" style={{ margin: 0 }}>افحص إعلانًا</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Mascot state="welcome" size={40} float={false} />
              <span className="small muted">جاهز للمساعدة — دون تسجيل دخول.</span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="home-text">نص الإعلان</label>
            <textarea
              id="home-text"
              className="textarea"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="مثال: «منحة دراسية كاملة لطلاب الثانوية العامة، آخر موعد للتقديم 15 يناير 2026، للتسجيل تواصل عبر…»"
              maxLength={5000}
              dir="rtl"
              aria-describedby="home-text-hint"
            />
            <span className="hint" id="home-text-hint">
              لا تلصق بيانات شخصية حساسة (كلمات مرور، أرقام بطاقات، صور مستندات). النص يُستخدم لأغراض الفحص فقط. {text.length}/5000
            </span>
          </div>
          <div className="qc-row">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 0.6fr)', gap: '0.7rem', alignItems: 'end' }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="home-url">رابط الإعلان (اختياري)</label>
                <input
                  id="home-url"
                  className="input"
                  type="url"
                  inputMode="url"
                  dir="ltr"
                  placeholder="https://example.org/apply"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="home-type">نوع الفرصة</label>
                <select id="home-type" className="select" value={type} onChange={(e) => setType(e.target.value as OpportunityType)}>
                  {(Object.keys(OPPORTUNITY_LABELS) as OpportunityType[]).map((k) => (
                    <option key={k} value={k}>{OPPORTUNITY_LABELS[k]}</option>
                  ))}
                </select>
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
              {loading ? <><span className="spinner" /> جارٍ الفحص…</> : <><ScanSearch size={18} /> افحص الآن</>}
            </button>
          </div>
          {error && (
            <p className="error-text" role="alert" style={{ color: 'var(--danger)', marginTop: '0.6rem', marginBottom: 0, fontSize: '0.88rem', fontWeight: 500 }}>
              <AlertTriangle size={14} style={{ verticalAlign: 'middle', marginInlineEnd: '0.3rem' }} />
              {error}
            </p>
          )}
        </form>
      </section>

      {/* ===== مثال مصغر تفاعلي ===== */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <div className="rule-label">مثال مصغر — بيانات توضيحية</div>
            <h2>من الجملة إلى الدليل: كيف يبدو الفحص؟</h2>
            <p>اضغط على أي جملة في الإعلان التوضيحي لترى كيف يتعامل «مِعيار» معها. هذه بيانات ثابتة للتوضيح فقط.</p>
          </div>
          <div className="mini-demo">
            <div>
              <div className="rule-label">الإعلان التوضيحي</div>
              <p className="mini-sentence">
                فرصة تدريب صيفي لطلاب الثانوية.{' '}
                {MINI_CLAIMS.map((c, i) => (
                  <span key={c.id}>
                    <button type="button" aria-pressed={selected === c.id} onClick={() => setSelected(c.id)}>
                      {c.label}
                    </button>
                    {i < MINI_CLAIMS.length - 1 ? ' ' : ''}
                  </span>
                ))}
              </p>
              <p className="small muted" style={{ marginTop: '0.8rem', marginBottom: 0 }}>
                في الفحص الحقيقي قد تُكتشف ادعاءات أخرى لم تظهر هنا، وقد لا يُفحص بعضها لعدم توفر مصدر.
              </p>
            </div>
            <div>
              <div className="rule-label">النتيجة لهذا الادعاء</div>
              <div className="mini-tabs" role="tablist" aria-label="اختر ادعاء">
                {MINI_CLAIMS.map((c) => (
                  <button key={c.id} type="button" role="tab" className="mini-tab" aria-selected={selected === c.id} onClick={() => setSelected(c.id)}>
                    {c.label.length > 24 ? c.label.slice(0, 22) + '…' : c.label}
                  </button>
                ))}
              </div>
              <div className="mini-panel" role="tabpanel">
                <div style={{ marginBottom: '0.6rem' }}>
                  <span className={`badge ${active.kind === 'ok' ? 'badge-ok' : 'badge-warning'}`}>{active.status}</span>
                </div>
                {active.kind === 'ok' ? (
                  <>
                    <p style={{ marginBottom: '0.4rem' }}>وُجد في المصادر ما يدعم هذا الادعاء:</p>
                    <blockquote className="evidence-quote">{active.evidence}</blockquote>
                    <p className="small muted" style={{ marginBottom: 0 }}>{active.source}</p>
                  </>
                ) : (
                  <>
                    <p style={{ marginBottom: '0.4rem' }}>{active.evidence}</p>
                    <p className="small muted" style={{ marginBottom: 0 }}>{active.source}</p>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== كيف يعمل ===== */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <div className="rule-label">الطريقة</div>
            <h2>أربع خطوات واضحة، دون وعود مبالغ فيها</h2>
            <p>كل خطوة تُسجَّل في التقرير، ويمكنك مراجعة ما حدث بالتفصيل.</p>
          </div>
          <div className="steps-grid">
            <div className="step-card">
              <span className="step-num">01</span>
              <h3>نقرأ الإعلان</h3>
              <p>نستخرج الجهة والتواريخ والروابط، ثم نفصل الادعاءات القابلة للفحص: موعد نهائي، رسوم، شروط أهلية، تواصل.</p>
            </div>
            <div className="step-card">
              <span className="step-num">02</span>
              <h3>نجمع الأدلة</h3>
              <p>نجلب صفحة الرابط المرفق، ونراجع مؤشرات النطاق. وعند ضبط مزود بحث على الخادم نوسّع نطاق المصادر.</p>
            </div>
            <div className="step-card">
              <span className="step-num">03</span>
              <h3>نقارن كل ادعاء</h3>
              <p>نطابق نصيًا وتاريخيًا بين الادعاء وما ورد في المصادر. النتيجة لكل ادعاء: مدعوم، متعارض، أو غير محسوم.</p>
            </div>
            <div className="step-card">
              <span className="step-num">04</span>
              <h3>نبني التقرير</h3>
              <p>نجمع الأدلة في تقرير واحد يوضح الحالة العامة، وحدود التحليل، وخطوات التحقق اليدوي المقترحة.</p>
            </div>
          </div>
          <div style={{ marginTop: '1.2rem' }}>
            <Link to="/how-it-works" className="btn btn-outline">
              تفاصيل المنهجية <ArrowLeft size={16} />
            </Link>
          </div>
        </div>
      </section>

      {/* ===== معنى الحالات ===== */}
      <section className="section">
        <div className="container">
          <div className="section-head">
            <div className="rule-label">قراءة النتيجة</div>
            <h2>ماذا تعني كل حالة؟</h2>
            <p>نستخدم حالات وصفية بدلًا من رقم واحد قد يوحي بدقة لا نملكها. الحالة تصف الأدلة المتاحة، لا الإعلان نفسه.</p>
          </div>
          <div className="status-grid">
            <div className="status-item">
              <div>
                <span className="badge badge-ok">مدعوم بالأدلة</span>
                <p>الادعاءات التي أمكن فحصها وجدنا ما يدعمها في المصادر. لا يعني هذا ضمان صحة الإعلان.</p>
              </div>
            </div>
            <div className="status-item">
              <div>
                <span className="badge badge-danger">تعارض واضح</span>
                <p>ظهر اختلاف بين ادعاء في الإعلان وما ورد في مصدر متاح أو موثوق.</p>
              </div>
            </div>
            <div className="status-item">
              <div>
                <span className="badge badge-warning">نتائج مختلطة</span>
                <p>بعض الادعاءات مدعوم وبعضها متعارض أو غير محسوم. راجع كل ادعاء على حدة.</p>
              </div>
            </div>
            <div className="status-item">
              <div>
                <span className="badge badge-muted">أدلة غير كافية</span>
                <p>لم نجد ما يكفي للحكم. غياب الدليل لا يعني أن الإعلان مزيف، لكنه يستدعي التحقق اليدوي.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== التوعية ===== */}
      <section className="container" style={{ paddingBottom: '2rem' }}>
        <div className="awareness">
          <div>
            <div className="rule-label" style={{ color: '#cfe0d6' }}>قبل أن تضغط «إرسال»</div>
            <h2>ثلاث علامات تستحق التأني في أي إعلان</h2>
            <p>رابط يشبه اسم جهة معروفة لكن بنطاق مختلف. ضغط زمني مثل «آخر 24 ساعة». طلب رسوم «تسجيل» عبر تحويل شخصي.</p>
            <p style={{ marginBottom: 0 }}>
              لا ترسل كلمات مرور أو أرقام بطاقات أو صور مستندات شخصية لأي جهة غير موثوقة. وإن شككت، ابحث عن الجهة من موقعها
              الرسمي وتواصل معها مباشرة.
            </p>
          </div>
          <div className="mascot-wrap">
            <Mascot state="alert" size={112} />
          </div>
        </div>
      </section>
    </>
  );
}
