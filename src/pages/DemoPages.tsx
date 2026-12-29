import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
import ReportView from '../components/ReportView';
import { StatusBadge, DemoBadge } from '../components/badges';
import Mascot from '../components/Mascot';
import { api, ApiError } from '../lib/api';
import type { CheckReport } from '../../shared/types';

export function DemoListPage() {
  const [demos, setDemos] = useState<Array<{ id: string; status: CheckReport['status']; title: string; claims: number; opportunityType: string }>>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<{ demos: Array<{ id: string; status: CheckReport['status']; title: string; claims: number; opportunityType: string }> }>('/demo')
      .then((r) => setDemos(r.demos))
      .catch(() => setError('تعذر تحميل الأمثلة التوضيحية.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">أمثلة توضيحية</div>
          <h1>ثلاثة أمثلة ثابتة تشرح شكل التقرير</h1>
          <p>
            هذه الأمثلة أُعدّت مسبقًا لتعرض الحالات الثلاث الأساسية: نتيجة مدعومة، نتيجة فيها تعارض واضح، ونتيجة بلا أدلة
            كافية. كلها موسومة بـ «بيانات توضيحية»، وتستخدم نطاقات محجوزة للتوضيح مثل <span className="mono">example.com</span>،
            ولا تختلط أبدًا مع الفحوصات الحقيقية.
          </p>
        </div>

        {loading && <div className="skeleton" style={{ height: 220 }} />}
        {error && <div className="notice notice-danger">{error}</div>}

        {!loading && !error && (
          <div className="knowledge-grid">
            {demos.map((d) => (
              <Link key={d.id} to={`/demo/${d.id}`} className="knowledge-card">
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <DemoBadge />
                  <StatusBadge status={d.status} />
                </div>
                <h3>{d.title}</h3>
                <p>{d.claims} ادعاءات في المثال — اضغط لقراءة التقرير الكامل.</p>
                <span className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start', marginTop: '0.3rem' }}>
                  عرض التقرير <ArrowLeft size={15} />
                </span>
              </Link>
            ))}
          </div>
        )}

        <div className="awareness" style={{ marginTop: '2rem' }}>
          <div>
            <div className="rule-label" style={{ color: '#cfe0d6' }}>للفحص الحقيقي</div>
            <h2>هل لديك إعلان تريد فحصه؟</h2>
            <p>الصق نصه في صفحة الفحص. النتيجة تعتمد على ما نتمكن من جمعه من مصادر حقيقية فقط.</p>
            <Link to="/check" className="btn btn-outline" style={{ background: '#fffdf8', borderColor: 'transparent', color: '#164034', marginTop: '0.4rem' }}>
              <Sparkles size={16} /> ابدأ فحصًا حقيقيًا
            </Link>
          </div>
          <div className="mascot-wrap"><Mascot state="done" size={104} /></div>
        </div>
      </div>
    </div>
  );
}

export function DemoReportPage() {
  const { id } = useParams();
  const [report, setReport] = useState<CheckReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<{ report: CheckReport }>(`/demo/${id}`)
      .then((r) => setReport(r.report))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'تعذر تحميل المثال.'))
      .finally(() => setLoading(false));
  }, [id]);

  return (
    <div className="page">
      <div className="container">
        <div className="no-print" style={{ marginBottom: '1rem' }}>
          <Link to="/demo" className="btn btn-ghost btn-sm"><ArrowLeft size={16} style={{ transform: 'scaleX(-1)' }} /> كل الأمثلة التوضيحية</Link>
        </div>
        {loading && <div className="skeleton" style={{ height: 260 }} />}
        {error && <div className="empty-state"><h3>المثال غير موجود</h3><p>{error}</p></div>}
        {report && <ReportView report={report} hideInput={false} />}
      </div>
    </div>
  );
}
