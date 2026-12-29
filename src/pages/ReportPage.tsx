import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Flag, Link2, Printer, Trash2, X } from 'lucide-react';
import ReportView from '../components/ReportView';
import { api, ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { CheckReport } from '../../shared/types';

const REASONS: Array<[string, string]> = [
  ['incorrect_result', 'النتيجة تبدو غير صحيحة'],
  ['misleading_ad', 'الإعلان نفسه مضلل أو احتيالي'],
  ['source_issue', 'مشكلة في مصدر أو رابط'],
  ['other', 'سبب آخر'],
];

export default function ReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const [report, setReport] = useState<CheckReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // مشاركة
  const [shareUrl, setShareUrl] = useState('');
  const [shareExpiry, setShareExpiry] = useState('');
  const [sharing, setSharing] = useState(false);

  // بلاغ
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('incorrect_result');
  const [flagDetails, setFlagDetails] = useState('');
  const [flagSent, setFlagSent] = useState(false);
  const [flagBusy, setFlagBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<{ report: CheckReport }>(`/checks/${id}`)
      .then((res) => {
        if (!cancelled) setReport(res.report);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : 'تعذر تحميل التقرير.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const canManage = Boolean(user && report && (user.role === 'admin' || report.id === id));

  const onShare = async () => {
    if (!report) return;
    setSharing(true);
    try {
      const res = await api.post<{ path: string; expiresAt: string }>(`/checks/${report.id}/share`);
      setShareUrl(`${window.location.origin}${res.path}`);
      setShareExpiry(res.expiresAt);
      toast('تم إنشاء رابط مشاركة مؤقت.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر إنشاء رابط المشاركة.', 'error');
    } finally {
      setSharing(false);
    }
  };

  const onRevoke = async () => {
    if (!report) return;
    try {
      await api.del(`/checks/${report.id}/share`);
      setShareUrl('');
      setShareExpiry('');
      toast('تم إلغاء روابط المشاركة.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر إلغاء المشاركة.', 'error');
    }
  };

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast('تم نسخ الرابط.');
    } catch {
      toast('انسخ الرابط يدويًا من الحقل.', 'error');
    }
  };

  const onDelete = async () => {
    if (!report || !window.confirm('سيُحذف هذا التقرير نهائيًا. هل تريد المتابعة؟')) return;
    try {
      await api.del(`/checks/${report.id}`);
      toast('تم حذف التقرير.');
      navigate(user ? '/dashboard' : '/');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'تعذر حذف التقرير.', 'error');
    }
  };

  const onFlag = async (e: FormEvent) => {
    e.preventDefault();
    if (!report) return;
    setFlagBusy(true);
    try {
      await api.post(`/checks/${report.id}/reports`, { reason: flagReason, details: flagDetails.trim() });
      setFlagSent(true);
      setFlagOpen(false);
      toast('وصل بلاغك إلى فريق المراجعة. شكرًا لك.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'تعذر إرسال البلاغ.', 'error');
    } finally {
      setFlagBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="page container">
        <div className="skeleton" style={{ height: 150, marginBottom: '1rem' }} />
        <div className="skeleton" style={{ height: 280 }} />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="page container">
        <div className="empty-state">
          <h3>التقرير غير متاح</h3>
          <p>{error || 'لم نعثر على هذا التقرير.'}</p>
          <Link to="/check" className="btn btn-primary">افحص إعلانًا جديدًا</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="container">
        <div className="no-print" style={{ marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link to="/check" className="btn btn-ghost btn-sm"><ArrowRight size={16} /> فحص جديد</Link>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {canManage && (
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={onShare} disabled={sharing}>
                  {sharing ? <span className="spinner" /> : <Link2 size={15} />} مشاركة مؤقتة
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
                  <Printer size={15} /> طباعة / PDF
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setFlagOpen((v) => !v)}>
                  <Flag size={15} /> الإبلاغ عن مشكلة
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={onDelete}>
                  <Trash2 size={15} /> حذف التقرير
                </button>
              </>
            )}
            {!canManage && user && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setFlagOpen((v) => !v)}>
                <Flag size={15} /> الإبلاغ عن مشكلة
              </button>
            )}
          </div>
        </div>

        {!user && !report.isDemo && (
          <div className="notice no-print" style={{ marginBottom: '1rem' }}>
            <span>هذا فحص زائر. احفظ رابطه أو <Link to="/register">أنشئ حسابًا</Link> لتحفظ فحوصاتك وتتابعها. مشاركة التقرير وحذفه متاحان لأصحاب الحسابات.</span>
          </div>
        )}

        {shareUrl && (
          <div className="notice notice-ok no-print" style={{ marginBottom: '1rem', flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <strong>رابط المشاركة (صالح حتى {formatDateTime(shareExpiry)})</strong>
              <button type="button" className="icon-btn" aria-label="إخفاء رابط المشاركة" onClick={() => setShareUrl('')}><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input className="input" readOnly value={shareUrl} dir="ltr" aria-label="رابط المشاركة" onFocus={(e) => e.currentTarget.select()} style={{ flex: '1 1 260px' }} />
              <button type="button" className="btn btn-primary btn-sm" onClick={copyShare}>نسخ</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={onRevoke}>إلغاء الرابط</button>
            </div>
            <span className="small muted">العرض المُشارك يخفي نص الإعلان الأصلي ولا يكشف بيانات صاحب الفحص. الرابط ينتهي تلقائيًا بعد 7 أيام.</span>
          </div>
        )}

        {flagOpen && (
          <form className="card no-print" style={{ marginBottom: '1rem' }} onSubmit={onFlag}>
            <div className="rule-label">الإبلاغ عن مشكلة في هذه النتيجة</div>
            {flagSent ? (
              <p className="notice notice-ok" style={{ margin: 0 }}>تم إرسال البلاغ، وسيراجعه فريق مِعيار. لا يستطيع المدير تغيير الأدلة الأصلية، بل يضيف ملاحظة مراجعة فقط.</p>
            ) : (
              <>
                <div className="two-col" style={{ gap: '0.8rem' }}>
                  <div className="field">
                    <label htmlFor="flag-reason">نوع المشكلة</label>
                    <select id="flag-reason" className="select" value={flagReason} onChange={(e) => setFlagReason(e.target.value)}>
                      {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="flag-details">تفاصيل (اختياري)</label>
                    <input id="flag-details" className="input" value={flagDetails} maxLength={1000} onChange={(e) => setFlagDetails(e.target.value)} placeholder="اشرح المشكلة بإيجاز دون بيانات شخصية." />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={flagBusy}>{flagBusy ? <span className="spinner" /> : <Flag size={15} />} إرسال البلاغ</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFlagOpen(false)}>إلغاء</button>
                </div>
              </>
            )}
          </form>
        )}

        <ReportView report={report} />
      </div>
    </div>
  );
}
