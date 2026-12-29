import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Moon, Sun, X, LogOut, ShieldCheck, LayoutDashboard } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="32" height="32" rx="8" fill="var(--primary)" />
      <path d="M13 27V13l7 8 7-8v14" stroke="#F6F3E8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="28" cy="28" r="5.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
      <path d="M31.5 31.5L35 35" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('miyar_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('miyar_theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111513' : '#F4F1E8');
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}

const NAV_LINKS = [
  { to: '/check', label: 'افحص إعلانًا' },
  { to: '/demo', label: 'أمثلة توضيحية' },
  { to: '/how-it-works', label: 'كيف يعمل' },
  { to: '/knowledge', label: 'مركز المعرفة' },
  { to: '/sources', label: 'المصادر الموثوقة' },
];

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <>
      <a href="#main" className="sr-only">تجاوز إلى المحتوى</a>
      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand" aria-label="مِعيار — الصفحة الرئيسية">
            <BrandMark />
            <span>مِعيار</span>
            <small>MI&apos;YAR</small>
          </Link>

          <nav className={`main-nav ${open ? 'open' : ''}`} aria-label="التنقل الرئيسي">
            {NAV_LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => (isActive ? 'active' : '')}>
                {l.label}
              </NavLink>
            ))}
            <NavLink to="/about" className={({ isActive }) => (isActive ? 'active' : '')}>عن المنصة</NavLink>
            {/* روابط الحساب داخل قائمة الجوال فقط (تظهر عبر CSS عند العرض الضيق) */}
            <div className="mobile-auth">
              {user ? (
                <>
                  <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'active' : '')}>حسابي</NavLink>
                  {user.role === 'admin' && (
                    <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>الإدارة</NavLink>
                  )}
                  <button type="button" className="mobile-auth-btn" onClick={handleLogout}>تسجيل الخروج</button>
                </>
              ) : (
                <>
                  <NavLink to="/login" className={({ isActive }) => (isActive ? 'active' : '')}>تسجيل الدخول</NavLink>
                  <NavLink to="/register" className={({ isActive }) => (isActive ? 'active' : '')}>حساب جديد</NavLink>
                </>
              )}
            </div>
          </nav>

          <button
            type="button"
            className="icon-btn menu-toggle"
            aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>

          <div className="header-actions">
            <button type="button" className="icon-btn" onClick={toggle} aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'} title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {user ? (
              <>
                <Link to="/dashboard" className="btn btn-ghost btn-sm no-print" title="لوحة الحساب">
                  <LayoutDashboard size={16} /> <span>حسابي</span>
                </Link>
                {user.role === 'admin' && (
                  <Link to="/admin" className="btn btn-outline btn-sm no-print" title="لوحة الإدارة">
                    <ShieldCheck size={16} /> <span>الإدارة</span>
                  </Link>
                )}
                <button type="button" className="icon-btn no-print" onClick={handleLogout} aria-label="تسجيل الخروج" title="تسجيل الخروج">
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm no-print">دخول</Link>
                <Link to="/register" className="btn btn-primary btn-sm no-print">حساب جديد</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">{children}</main>

      <footer className="site-footer no-print">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-col">
              <Link to="/" className="brand" style={{ marginBottom: '0.6rem' }}>
                <BrandMark size={30} />
                <span>مِعيار</span>
              </Link>
              <p className="footer-disclaimer">
                منصة عربية تساعدك على فحص الإعلانات والفرص الرقمية بالاستناد إلى الأدلة المتاحة. تعرض النتائج بحالات وصفية
                ولا تمنح «نسبة ثقة» أو ضمانًا بصحة أي إعلان.
              </p>
            </div>
            <div className="footer-col">
              <h4>المنصة</h4>
              <Link to="/check">فحص إعلان</Link>
              <Link to="/demo">أمثلة توضيحية</Link>
              <Link to="/how-it-works">كيف يعمل الفحص</Link>
              <Link to="/sources">المصادر الموثوقة</Link>
            </div>
            <div className="footer-col">
              <h4>المعرفة</h4>
              <Link to="/knowledge">مركز المعرفة</Link>
              <Link to="/about">عن المنصة</Link>
              <Link to="/privacy">سياسة الخصوصية</Link>
              <Link to="/terms">شروط الاستخدام</Link>
            </div>
            <div className="footer-col">
              <h4>تنبيه</h4>
              <Link to="/disclaimer">إخلاء المسؤولية</Link>
              <Link to="/dashboard">حسابي</Link>
              <Link to="/login">تسجيل الدخول</Link>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} مِعيار — جميع الحقوق محفوظة.</span>
            <span>الفحص آلي ومساعد، وليس حكمًا نهائيًا على أي جهة أو إعلان.</span>
          </div>
        </div>
      </footer>
    </>
  );
}
