import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { LogIn, UserPlus, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      const from = (location.state as { from?: string } | null)?.from || '/dashboard';
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page container">
      <div className="card auth-card">
        <div className="rule-label">دخول</div>
        <h1>أهلًا بعودتك</h1>
        <p className="muted">سجّل الدخول للوصول إلى سجل فحوصاتك وروابط المشاركة.</p>
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="login-email">البريد الإلكتروني</label>
            <input id="login-email" className="input" type="email" dir="ltr" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="login-pass">كلمة المرور</label>
            <input id="login-pass" className="input" type="password" dir="ltr" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && (
            <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.9rem', fontWeight: 500, display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <AlertTriangle size={15} /> {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span className="spinner" /> : <LogIn size={17} />} تسجيل الدخول
          </button>
        </form>
        <p className="small muted" style={{ marginTop: '1rem', marginBottom: 0 }}>
          ليس لديك حساب؟ <Link to="/register">أنشئ حسابًا جديدًا</Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('كلمة المرور يجب ألا تقل عن 8 أحرف.');
      return;
    }
    if (password !== confirm) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      await register(email.trim(), password, displayName.trim());
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page container">
      <div className="card auth-card">
        <div className="rule-label">حساب جديد</div>
        <h1>أنشئ حسابك في مِعيار</h1>
        <p className="muted">حسابك يحفظ سجل فحوصاتك ويتيح لك مشاركتها أو حذفها. لا نطلب أي بيانات شخصية إضافية.</p>
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="reg-name">الاسم المعروض</label>
            <input id="reg-name" className="input" autoComplete="name" required minLength={2} maxLength={60} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="reg-email">البريد الإلكتروني</label>
            <input id="reg-email" className="input" type="email" dir="ltr" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="reg-pass">كلمة المرور</label>
            <input id="reg-pass" className="input" type="password" dir="ltr" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="hint">8 أحرف على الأقل. تُخزن كلمة المرور مجزأة، ولا نرسلها بأي شكل قابل للقراءة.</span>
          </div>
          <div className="field">
            <label htmlFor="reg-pass2">تأكيد كلمة المرور</label>
            <input id="reg-pass2" className="input" type="password" dir="ltr" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {error && (
            <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.9rem', fontWeight: 500, display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <AlertTriangle size={15} /> {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? <span className="spinner" /> : <UserPlus size={17} />} إنشاء الحساب
          </button>
        </form>
        <p className="small muted" style={{ marginTop: '1rem', marginBottom: 0 }}>
          لديك حساب بالفعل؟ <Link to="/login">سجّل الدخول</Link>. بإنشائك الحساب أنت توافق على <Link to="/terms">شروط الاستخدام</Link> و<Link to="/privacy">سياسة الخصوصية</Link>.
        </p>
      </div>
    </div>
  );
}
