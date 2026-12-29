import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Check, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { formatDateTime, truncate } from '../lib/format';
import { StatusBadge } from '../components/badges';
import ReportView from '../components/ReportView';
import { STATUS_LABELS, type CheckReport, type OverallStatus } from '../../shared/types';

type TabKey = 'overview' | 'reports' | 'users' | 'checks' | 'sources' | 'knowledge' | 'audit';

const TABS: Array<[TabKey, string]> = [
  ['overview', 'نظرة عامة'],
  ['reports', 'البلاغات'],
  ['users', 'المستخدمون'],
  ['checks', 'الفحوصات'],
  ['sources', 'المصادر الموثوقة'],
  ['knowledge', 'مركز المعرفة'],
  ['audit', 'سجل التدقيق'],
];

interface UserRow { id: string; email: string; displayName: string; role: 'user' | 'admin'; disabled: boolean; createdAt: string; checksCount: number }
interface ReportRow { id: string; checkId: string; reason: string; details: string | null; status: string; adminNote: string | null; createdAt: string; reviewedAt: string | null; checkSummary: string | null; userEmail: string | null }
interface SourceRow { id: string; name: string; domain: string; category: string; official_url: string; verification_notes: string | null; is_active: boolean; updated_at: string }
interface ArticleRow { id: string; slug: string; title: string; summary: string; body: string; published: boolean; updated_at: string }
interface CheckRow { id: string; status: OverallStatus; summary: string; createdAt: string; userEmail: string | null; opportunityType: string; mode: string; humanReviewNote: string | null }
interface AuditRow { id: string; adminEmail: string | null; action: string; targetType: string | null; targetId: string | null; metadata: Record<string, unknown> | null; createdAt: string }

const REPORT_REASONS: Record<string, string> = {
  incorrect_result: 'نتيجة غير صحيحة',
  misleading_ad: 'إعلان مضلل',
  source_issue: 'مشكلة في مصدر',
  other: 'أخرى',
};
const REPORT_STATUS: Record<string, string> = { open: 'مفتوح', reviewing: 'قيد المراجعة', resolved: 'تمت المعالجة', dismissed: 'مرفوض' };

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('overview');

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login', { state: { from: '/admin' } });
  }, [user, authLoading, navigate]);

  const err = (e: unknown) => toast(e instanceof ApiError ? e.message : 'تعذر إكمال الإجراء.', 'error');

  if (authLoading) return <div className="page container"><div className="skeleton" style={{ height: 200 }} /></div>;
  if (!user) return null;
  if (user.role !== 'admin') {
    return (
      <div className="page container">
        <div className="empty-state">
          <h3>هذه الصفحة مخصصة للمديرين</h3>
          <p>حسابك لا يملك صلاحية الإدارة. الصلاحيات تُفحص على الخادم في كل طلب.</p>
          <Link to="/" className="btn btn-primary">الصفحة الرئيسية</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="container">
        <div className="page-head" style={{ maxWidth: 'none' }}>
          <div className="rule-label">لوحة الإدارة</div>
          <h1>إدارة مِعيار</h1>
          <p>مراجعة البلاغات وملاحظات الفحوصات والمصادر الموثوقة ومركز المعرفة. لا يستطيع المدير تعديل الأدلة الأصلية لأي فحص؛ يمكنه فقط إضافة ملاحظة مراجعة بشرية. كل عملية تُسجَّل في سجل التدقيق.</p>
        </div>

        <div className="tabs" role="tablist" aria-label="أقسام الإدارة">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>

        {tab === 'overview' && <OverviewTab err={err} />}
        {tab === 'reports' && <ReportsTab err={err} />}
        {tab === 'users' && <UsersTab err={err} currentUserId={user.id} />}
        {tab === 'checks' && <ChecksTab err={err} />}
        {tab === 'sources' && <SourcesTab err={err} />}
        {tab === 'knowledge' && <KnowledgeTab err={err} />}
        {tab === 'audit' && <AuditTab />}
      </div>
    </div>
  );
}

/* ---------- نظرة عامة ---------- */
function OverviewTab({ err }: { err: (e: unknown) => void }) {
  const [data, setData] = useState<{ users: number; checks: { total: number; today: number }; openReports: number; activeSources: number; recentAudit: AuditRow[] } | null>(null);
  useEffect(() => {
    api.get<NonNullable<typeof data>>('/admin/overview').then(setData).catch(err);
  }, [err]);
  if (!data) return <div className="skeleton" style={{ height: 140 }} />;
  return (
    <>
      <div className="stat-grid">
        <div className="stat-card"><div className="stat-num">{data.users}</div><div className="stat-label">حسابات مسجلة</div></div>
        <div className="stat-card"><div className="stat-num">{data.checks.total}</div><div className="stat-label">فحوصات حقيقية</div></div>
        <div className="stat-card"><div className="stat-num">{data.checks.today}</div><div className="stat-label">فحوصات اليوم</div></div>
        <div className="stat-card"><div className="stat-num" style={{ color: data.openReports ? 'var(--danger)' : undefined }}>{data.openReports}</div><div className="stat-label">بلاغات مفتوحة</div></div>
      </div>
      <div className="card">
        <div className="rule-label">آخر عمليات الإدارة</div>
        {data.recentAudit.length === 0 ? <p className="small muted" style={{ margin: 0 }}>لا توجد عمليات مسجلة بعد.</p> : (
          <ul className="list-clean">
            {data.recentAudit.map((a) => (
              <li key={a.id}><span><strong className="mono">{a.action}</strong> — {a.adminEmail || '—'} · {formatDateTime(a.createdAt)}</span></li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/* ---------- البلاغات ---------- */
function ReportsTab({ err }: { err: (e: unknown) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    api.get<{ reports: ReportRow[] }>('/admin/reports').then((r) => {
      setRows(r.reports);
      setNotes(Object.fromEntries(r.reports.map((x) => [x.id, x.adminNote || ''])));
    }).catch(err);
  }, [err]);
  useEffect(load, [load]);

  const update = async (id: string, status: string) => {
    try {
      await api.patch(`/admin/reports/${id}`, { status, adminNote: notes[id] || null });
      toast('تم تحديث البلاغ.');
      load();
    } catch (e) { err(e); }
  };

  return (
    <div className="panel"><div className="panel-head"><span>بلاغات المستخدمين ({rows.length})</span></div>
      <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
        <table className="data">
          <thead><tr><th>السبب</th><th>الفحص</th><th>الحالة</th><th>ملاحظة المدير</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{REPORT_REASONS[r.reason] || r.reason}</strong>
                  {r.details && <div className="small muted" style={{ marginTop: '0.25rem', maxWidth: '18rem' }}>{r.details}</div>}
                  <div className="small muted" style={{ marginTop: '0.25rem' }}>{formatDateTime(r.createdAt)}{r.userEmail ? ` · ${r.userEmail}` : ''}</div>
                </td>
                <td>
                  <Link to={`/report/${r.checkId}`} className="small">{truncate(r.checkSummary || r.checkId, 70)}</Link>
                </td>
                <td>
                  <select className="select" value={r.status} onChange={(e) => update(r.id, e.target.value)} aria-label="حالة البلاغ" style={{ minWidth: '8rem' }}>
                    {Object.entries(REPORT_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </td>
                <td>
                  <input className="input" value={notes[r.id] || ''} onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))} placeholder="ملاحظة داخلية" maxLength={1000} style={{ minWidth: '12rem' }} />
                </td>
                <td><button type="button" className="btn btn-outline btn-sm" onClick={() => update(r.id, r.status)}><Save size={14} /> حفظ</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="small muted">لا توجد بلاغات.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- المستخدمون ---------- */
function UsersTab({ err, currentUserId }: { err: (e: unknown) => void; currentUserId: string }) {
  const toast = useToast();
  const [rows, setRows] = useState<UserRow[]>([]);
  const load = useCallback(() => {
    api.get<{ users: UserRow[] }>('/admin/users').then((r) => setRows(r.users)).catch(err);
  }, [err]);
  useEffect(load, [load]);
  const patch = async (id: string, body: { disabled?: boolean; role?: 'user' | 'admin' }) => {
    try {
      await api.patch(`/admin/users/${id}`, body);
      toast('تم تحديث المستخدم.');
      load();
    } catch (e) { err(e); }
  };
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>المستخدم</th><th>الدور</th><th>الفحوصات</th><th>الحالة</th><th>إجراءات</th></tr></thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.displayName}</strong><div className="small muted link-domain">{u.email}</div><div className="small muted">{formatDateTime(u.createdAt)}</div></td>
              <td>{u.role === 'admin' ? 'مدير' : 'مستخدم'}</td>
              <td>{u.checksCount}</td>
              <td>{u.disabled ? <span className="badge badge-danger">موقوف</span> : <span className="badge badge-ok">نشط</span>}</td>
              <td>
                {u.id === currentUserId ? <span className="small muted">حسابك</span> : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => patch(u.id, { disabled: !u.disabled })}>{u.disabled ? 'تفعيل' : 'إيقاف'}</button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}>{u.role === 'admin' ? 'إزالة الإدارة' : 'ترقية لمدير'}</button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- الفحوصات ---------- */
function ChecksTab({ err }: { err: (e: unknown) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<CheckRow[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [report, setReport] = useState<CheckReport | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api.get<{ checks: CheckRow[] }>('/admin/checks').then((r) => setRows(r.checks)).catch(err);
  }, [err]);
  useEffect(load, [load]);

  const open = async (id: string) => {
    if (openId === id) { setOpenId(null); setReport(null); return; }
    try {
      const r = await api.get<{ report: CheckReport }>(`/admin/checks/${id}`);
      setOpenId(id);
      setReport(r.report);
      setNote(r.report.humanReviewNote || '');
    } catch (e) { err(e); }
  };

  const saveNote = async (e: FormEvent, id: string) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch(`/admin/checks/${id}/review`, { note: note.trim() });
      toast('تم حفظ ملاحظة المراجعة. الأدلة الأصلية لم تتغير.');
      load();
      const r = await api.get<{ report: CheckReport }>(`/admin/checks/${id}`);
      setReport(r.report);
    } catch (e2) { err(e2); } finally { setSaving(false); }
  };

  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>النتيجة</th><th>المستخدم</th><th>التاريخ</th><th></th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td><StatusBadge status={c.status} /><div className="small muted" style={{ maxWidth: '30rem', marginTop: '0.25rem' }}>{truncate(c.summary, 120)}</div>{c.humanReviewNote && <div className="small" style={{ color: 'var(--accent)', marginTop: '0.2rem' }}>توجد ملاحظة مراجعة</div>}</td>
                <td className="small">{c.userEmail || 'زائر'}</td>
                <td className="small nowrap">{formatDateTime(c.createdAt)}</td>
                <td><button type="button" className="btn btn-outline btn-sm" onClick={() => open(c.id)}>{openId === c.id ? 'إغلاق' : 'مراجعة'}</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="small muted">لا توجد فحوصات حقيقية بعد.</td></tr>}
          </tbody>
        </table>
      </div>

      {openId && report && (
        <div style={{ marginTop: '1.2rem' }}>
          <form className="card" onSubmit={(e) => saveNote(e, openId)} style={{ marginBottom: '1rem' }}>
            <div className="rule-label">ملاحظة مراجعة بشرية (إضافة فقط)</div>
            <div className="field">
              <label htmlFor="review-note">الملاحظة التي ستظهر أسفل التقرير</label>
              <textarea id="review-note" className="textarea" style={{ minHeight: '90px' }} maxLength={1500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: راجعنا الإعلان يدويًا ووجدنا…" />
              <span className="hint">لا يمكن تعديل الادعاءات أو الأدلة أو المصادر. الملاحظة تُسجَّل في سجل التدقيق.</span>
            </div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>{saving ? <span className="spinner" /> : <Save size={15} />} حفظ الملاحظة</button>
          </form>
          <ReportView report={report} />
        </div>
      )}
    </>
  );
}

/* ---------- المصادر ---------- */
function SourcesTab({ err }: { err: (e: unknown) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<SourceRow[]>([]);
  const [form, setForm] = useState({ name: '', domain: '', category: '', officialUrl: '', verificationNotes: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get<{ sources: SourceRow[] }>('/admin/sources').then((r) => setRows(r.sources)).catch(err);
  }, [err]);
  useEffect(load, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/admin/sources', { ...form, verificationNotes: form.verificationNotes || null });
      toast('تمت إضافة المصدر.');
      setForm({ name: '', domain: '', category: '', officialUrl: '', verificationNotes: '' });
      load();
    } catch (e2) { err(e2); } finally { setBusy(false); }
  };
  const toggle = async (s: SourceRow) => {
    try { await api.patch(`/admin/sources/${s.id}`, { isActive: !s.is_active }); load(); } catch (e2) { err(e2); }
  };
  const remove = async (s: SourceRow) => {
    if (!window.confirm(`حذف المصدر «${s.name}»؟`)) return;
    try { await api.del(`/admin/sources/${s.id}`); toast('تم الحذف.'); load(); } catch (e2) { err(e2); }
  };

  return (
    <>
      <form className="card" onSubmit={add} style={{ marginBottom: '1rem' }}>
        <div className="rule-label">إضافة مصدر موثوق</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.7rem' }}>
          <div className="field"><label htmlFor="s-name">الاسم</label><input id="s-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label htmlFor="s-domain">النطاق</label><input id="s-domain" className="input" dir="ltr" required placeholder="example.gov.eg" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} /></div>
          <div className="field"><label htmlFor="s-cat">التصنيف</label><input id="s-cat" className="input" required placeholder="جهات حكومية" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
          <div className="field"><label htmlFor="s-url">الموقع الرسمي</label><input id="s-url" className="input" type="url" dir="ltr" required placeholder="https://…" value={form.officialUrl} onChange={(e) => setForm({ ...form, officialUrl: e.target.value })} /></div>
        </div>
        <div className="field"><label htmlFor="s-notes">ملاحظات التحقق (اختياري)</label><input id="s-notes" className="input" maxLength={500} value={form.verificationNotes} onChange={(e) => setForm({ ...form, verificationNotes: e.target.value })} /></div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? <span className="spinner" /> : <Plus size={15} />} إضافة</button>
      </form>

      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>المصدر</th><th>النطاق</th><th>التصنيف</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong>{s.verification_notes && <div className="small muted" style={{ maxWidth: '26rem' }}>{s.verification_notes}</div>}</td>
                <td><span className="link-domain">{s.domain}</span><div className="small"><a href={s.official_url} target="_blank" rel="noopener noreferrer nofollow">الموقع الرسمي <ArrowUpRight size={11} /></a></div></td>
                <td>{s.category}</td>
                <td>{s.is_active ? <span className="badge badge-ok">نشط</span> : <span className="badge badge-muted">متوقف</span>}</td>
                <td>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => toggle(s)}>{s.is_active ? 'إيقاف' : 'تفعيل'}</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(s)} aria-label="حذف المصدر"><Trash2 size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- مركز المعرفة ---------- */
const EMPTY_ARTICLE = { id: '', slug: '', title: '', summary: '', body: '', published: true };

function KnowledgeTab({ err }: { err: (e: unknown) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<ArticleRow[]>([]);
  const [form, setForm] = useState({ ...EMPTY_ARTICLE });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get<{ articles: ArticleRow[] }>('/admin/knowledge').then((r) => setRows(r.articles)).catch(err);
  }, [err]);
  useEffect(load, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { slug: form.slug.trim(), title: form.title.trim(), summary: form.summary.trim(), body: form.body.trim(), published: form.published };
      if (form.id) await api.patch(`/admin/knowledge/${form.id}`, body);
      else await api.post('/admin/knowledge', body);
      toast('تم حفظ المقال.');
      setForm({ ...EMPTY_ARTICLE });
      load();
    } catch (e2) { err(e2); } finally { setBusy(false); }
  };
  const edit = (a: ArticleRow) => {
    setForm({ id: a.id, slug: a.slug, title: a.title, summary: a.summary, body: a.body, published: a.published });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (a: ArticleRow) => {
    if (!window.confirm(`حذف المقال «${a.title}»؟`)) return;
    try { await api.del(`/admin/knowledge/${a.id}`); toast('تم الحذف.'); load(); if (form.id === a.id) setForm({ ...EMPTY_ARTICLE }); } catch (e2) { err(e2); }
  };

  return (
    <>
      <form className="card" onSubmit={save} style={{ marginBottom: '1rem' }}>
        <div className="rule-label">{form.id ? 'تعديل مقال' : 'مقال جديد'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.7rem' }}>
          <div className="field"><label htmlFor="k-title">العنوان</label><input id="k-title" className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="field"><label htmlFor="k-slug">المعرف (slug)</label><input id="k-slug" className="input" dir="ltr" required pattern="[a-z0-9-]+" placeholder="how-to-verify" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></div>
        </div>
        <div className="field"><label htmlFor="k-summary">الملخص</label><input id="k-summary" className="input" required maxLength={400} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></div>
        <div className="field">
          <label htmlFor="k-body">المحتوى (يدعم ## للعناوين و - للقوائم)</label>
          <textarea id="k-body" className="textarea" required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </div>
        <label className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.8rem' }}>
          <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} /> منشور
        </label>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? <span className="spinner" /> : form.id ? <Check size={15} /> : <Plus size={15} />} {form.id ? 'حفظ التعديلات' : 'نشر المقال'}</button>
          {form.id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...EMPTY_ARTICLE })}><X size={15} /> إلغاء</button>}
        </div>
      </form>

      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>المقال</th><th>المعرف</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td><strong>{a.title}</strong><div className="small muted" style={{ maxWidth: '28rem' }}>{truncate(a.summary, 110)}</div></td>
                <td className="link-domain">{a.slug}</td>
                <td>{a.published ? <span className="badge badge-ok">منشور</span> : <span className="badge badge-muted">مسودة</span>}</td>
                <td>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => edit(a)}><Pencil size={14} /> تعديل</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(a)} aria-label="حذف المقال"><Trash2 size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- سجل التدقيق ---------- */
function AuditTab() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get<{ logs: AuditRow[] }>('/admin/audit').then((r) => setRows(r.logs)).catch(() => setError('تعذر تحميل سجل التدقيق.'));
  }, []);
  if (error) return <div className="notice notice-danger">{error}</div>;
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>العملية</th><th>المدير</th><th>الهدف</th><th>التفاصيل</th><th>الوقت</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="mono">{a.action}</td>
              <td className="small">{a.adminEmail || '—'}</td>
              <td className="small">{a.targetType || '—'}{a.targetId ? <div className="mono muted">{truncate(a.targetId, 22)}</div> : null}</td>
              <td className="small muted" style={{ maxWidth: '18rem', overflowWrap: 'anywhere' }}>{a.metadata ? JSON.stringify(a.metadata) : '—'}</td>
              <td className="small nowrap">{formatDateTime(a.createdAt)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="small muted">لا توجد سجلات بعد.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export { STATUS_LABELS };
