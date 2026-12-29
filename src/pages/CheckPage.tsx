import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ScanSearch, Info } from 'lucide-react';
import Mascot from '../components/Mascot';
import { api, ApiError } from '../lib/api';
import type { CheckReport, OpportunityType } from '../../shared/types';
import { OPPORTUNITY_LABELS } from '../../shared/types';

const STEPS = ['تطبيع المدخلات', 'استخراج الكيانات', 'استخراج الادعاءات', 'جمع المصادر', 'مطابقة الادعاءات بالأدلة', 'مراجعة الروابط', 'تجميع التقرير'];

export default function CheckPage() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<OpportunityType>('other');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (text.trim().length < 30) {
      setError('النص قصير جدًا. الصق نص الإعلان كاملًا (30 حرفًا على الأقل).');
      return;
    }
    setLoading(true);
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 450);
    try {
      const res = await api.post<{ report: CheckReport }>('/checks', { text: text.trim(), url: url.trim() || null, opportunityType: type });
      clearInterval(timer);
      navigate(`/report/${res.report.id}`);
    } catch (err) {
      clearInterval(timer);
      setError(err instanceof ApiError ? err.message : 'تعذر إكمال الفحص. حاول مرة أخرى.');
      setLoading(false);
    }
  };

  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">فحص جديد</div>
          <h1>الصق الإعلان الذي تريد فحصه</h1>
          <p>أضف نص الإعلان كما ظهر لك، وأرفق رابطه إن وُجد. لا حاجة إلى حساب، ولا نطلب أي بيانات شخصية.</p>
        </div>

        <div className="check-layout">
          <form className="card" onSubmit={onSubmit} aria-busy={loading}>
            <div className="field">
              <label htmlFor="check-text">نص الإعلان</label>
              <textarea
                id="check-text"
                className="textarea"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="الصق هنا نص المنشور أو الرسالة أو الإعلان كاملًا…"
                maxLength={5000}
                disabled={loading}
                aria-describedby="check-text-hint"
                aria-invalid={Boolean(error)}
              />
              <span className="hint" id="check-text-hint">
                من 30 إلى 5000 حرف. لا تلصق بيانات شخصية حساسة. {text.length}/5000
              </span>
            </div>

            <div className="two-col" style={{ gap: '0.8rem' }}>
              <div className="field">
                <label htmlFor="check-url">رابط الإعلان (اختياري)</label>
                <input
                  id="check-url"
                  className="input"
                  type="url"
                  dir="ltr"
                  inputMode="url"
                  placeholder="https://example.org/opportunity"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={loading}
                />
                <span className="hint">يُفحص الرابط بأمان على الخادم، وتُرفض العناوين المحلية والداخلية.</span>
              </div>
              <div className="field">
                <label htmlFor="check-type">نوع الفرصة</label>
                <select id="check-type" className="select" value={type} onChange={(e) => setType(e.target.value as OpportunityType)} disabled={loading}>
                  {(Object.keys(OPPORTUNITY_LABELS) as OpportunityType[]).map((k) => (
                    <option key={k} value={k}>{OPPORTUNITY_LABELS[k]}</option>
                  ))}
                </select>
                <span className="hint">يساعد في تنظيم التقرير فقط، ولا يغيّر نتيجة الفحص.</span>
              </div>
            </div>

            <div className="notice" style={{ marginBottom: '1rem' }}>
              <Info size={17} />
              <div>
                <strong>وضع الفحص:</strong> إذا لم تكن مفاتيح البحث أو الذكاء الاصطناعي مضبوطة على الخادم، يعمل الفحص في «وضع محدود»:
                يعتمد على الرابط المرفق فقط ويذكر ذلك بوضوح. لن نخترع مصادر أو نتائج.
              </div>
            </div>

            {error && (
              <p role="alert" style={{ color: 'var(--danger)', fontWeight: 500, fontSize: '0.9rem', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <AlertTriangle size={16} /> {error}
              </p>
            )}

            <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
              {loading ? <><span className="spinner" /> جارٍ الفحص…</> : <><ScanSearch size={18} /> ابدأ الفحص</>}
            </button>
          </form>

          <aside style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="mascot-helper">
              <Mascot state={loading ? 'analyzing' : 'welcome'} size={60} float={!loading} />
              <p>
                {loading
                  ? 'أراجع النص وأقارن الادعاءات بالمصادر المتاحة. قد يستغرق الفحص بضع ثوانٍ.'
                  : 'مرحبًا! عندما تضغط «ابدأ الفحص» سأستخرج الادعاءات وأبحث عن الأدلة. إن لم أجد دليلًا كافيًا سأقول ذلك بصراحة.'}
              </p>
            </div>

            <div className="card">
              <div className="rule-label">مراحل الفحص</div>
              <ol className="check-steps">
                {STEPS.map((s, i) => (
                  <li key={s} className={loading ? (i < step ? 'done' : i === step ? 'active' : '') : ''}>
                    <span className="dot" aria-hidden="true" />
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="card card-plain" style={{ background: 'var(--surface-2)' }}>
              <div className="rule-label">أسئلة شائعة</div>
              <p className="small muted" style={{ marginBottom: '0.4rem' }}>هل أحتاج حسابًا؟ لا، الفحص متاح للزوار. الحساب يحفظ سجل فحوصاتك فقط.</p>
              <p className="small muted" style={{ marginBottom: '0.4rem' }}>هل النتيجة نهائية؟ لا. هي مساعدة مبنية على الأدلة المتاحة، وقد تتغير بتغير المصادر.</p>
              <p className="small muted" style={{ margin: 0 }}>لماذا لا يوجد «نسبة ثقة»؟ لأن الرقم يوحي بدقة لا يمكن إثباتها. <Link to="/how-it-works">اعرف المزيد</Link>.</p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
