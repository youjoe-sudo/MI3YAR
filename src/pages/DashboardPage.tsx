import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, RefreshCw, Save, Trash2, UserX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { formatDateTime, truncate } from '../lib/format';
import { StatusBadge } from '../components/badges';
import { OPPORTUNITY_LABELS, type OverallStatus, type OpportunityType } from '../../shared/types';

interface CheckSummary {
  id: string;
  input_url: string | null;
  opportunity_type: OpportunityType;
  status: OverallStatus;
  summary: string;
  created_at: string;
  completed_at: string | null;
  mode: string;
}

export default function DashboardPage() {
  const { user, loading: authLoading, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [checks, setChecks] = useState<CheckSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [deletePass, setDeletePass] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (user) setName(user.displayName);
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login', { state: { from: '/dashboard' } });
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .get<{ checks: CheckSummary[] }>('/checks')
      .then((r) => {
        if (!cancelled) setChecks(r.checks);
      })
      .catch((e) => {
        if (!cancelled) toast(e instanceof ApiError ? e.message : 'تعذر تحميل الفحوصات.', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, navigate, toast]);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    try {
      await api.patch('/auth/profile', { displayName: name.trim() });
      await refresh();
      toast('تم تحديث الاسم.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'تعذر تحديث الاسم.', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const removeCheck = async (id: string) => {
    if (!window.confirm('سيُحذف هذا التقرير نهائيًا. هل تريد المتابعة؟')) return;
    try {
      await api.del(`/checks/${id}`);
      setChecks((prev) => prev.filter((c) => c.id !== id));
      toast('تم حذف التقرير.');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'تعذر حذف التقرير.', 'error');
    }
  };

  const deleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm('سيُحذف حسابك وكل فحوصاتك نهائيًا. هل أنت متأكد؟')) return;
    setDeleting(true);
    try {
      await api.del('/auth/account', { password: deletePass });
      toast('تم حذف الحساب.');
      await refresh();
      navigate('/');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'تعذر حذف الحساب.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="page container">
        <div className="skeleton" style={{ height: 200 }} />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="container">
        <div className="page-head" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: '1rem', maxWidth: 'none' }}>
          <div>
            <div className="rule-label">حسابي</div>
            <h1>مرحبًا، {user.displayName}</h1>
            <p>هنا سجل فحوصاتك. كل فحص يحتفظ بنصه ونتيجته، ويمكنك فتحه أو مشاركته مؤقتًا أو حذفه.</p>
          </div>
          <Link to="/check" className="btn btn-primary"><RefreshCw size={16} /> فحص جديد</Link>
        </div>

        <div className="two-col dash-layout">
          <section>
            <div className="rule-label">سجل الفحوصات ({checks.length})</div>
            {loading ? (
              <div className="skeleton" style={{ height: 160 }} />
            ) : checks.length === 0 ? (
              <div className="empty-state">
                <h3>لا توجد فحوصات بعد</h3>
                <p>ابدأ بفحص أول إعلان، وسيظهر هنا تلقائيًا.</p>
                <Link to="/check" className="btn btn-primary">افحص إعلانًا</Link>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>النتيجة</th>
                      <th>الفرصة</th>
                      <th>التاريخ</th>
                      <th>إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <StatusBadge status={c.status} />
                          <div className="small muted" style={{ marginTop: '0.3rem', maxWidth: '26rem' }}>{truncate(c.summary, 110)}</div>
                        </td>
                        <td>
                          <span className="chip">{OPPORTUNITY_LABELS[c.opportunity_type] || c.opportunity_type}</span>
                          {c.input_url && <div className="small muted link-domain" style={{ marginTop: '0.25rem', maxWidth: '12rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.input_url}</div>}
                        </td>
                        <td className="nowrap small">{formatDateTime(c.created_at)}</td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                            <Link to={`/report/${c.id}`} className="btn btn-outline btn-sm"><ArrowUpRight size={14} /> فتح</Link>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => removeCheck(c.id)} aria-label="حذف الفحص"><Trash2 size={14} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <form className="card" onSubmit={saveName}>
              <div className="rule-label">بيانات الحساب</div>
              <p className="small muted" style={{ marginBottom: '0.6rem' }}>
                البريد: <span className="link-domain">{user.email}</span>
                <br />الدور: {user.role === 'admin' ? 'مدير' : 'مستخدم'} — عضو منذ {formatDateTime(user.createdAt)}
              </p>
              <div className="field">
                <label htmlFor="dash-name">الاسم المعروض</label>
                <input id="dash-name" className="input" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} required />
              </div>
              <button type="submit" className="btn btn-outline btn-sm" disabled={savingName || name.trim() === user.displayName}>
                {savingName ? <span className="spinner" /> : <Save size={15} />} حفظ الاسم
              </button>
            </form>

            <button type="button" className="btn btn-ghost" onClick={async () => { await logout(); navigate('/'); }}>تسجيل الخروج</button>

            <form className="card card-plain" style={{ background: 'var(--surface-2)' }} onSubmit={deleteAccount}>
              <div className="rule-label">حذف الحساب</div>
              <p className="small muted">سيُحذف حسابك وكل فحوصاتك وروابط المشاركة نهائيًا. لا يمكن التراجع.</p>
              <div className="field">
                <label htmlFor="dash-delpass">أدخل كلمة المرور للتأكيد</label>
                <input id="dash-delpass" className="input" type="password" dir="ltr" autoComplete="current-password" required value={deletePass} onChange={(e) => setDeletePass(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-danger btn-sm" disabled={deleting}>
                {deleting ? <span className="spinner" /> : <UserX size={15} />} حذف الحساب نهائيًا
              </button>
            </form>
          </aside>
        </div>
      </div>
    </div>
  );
}
