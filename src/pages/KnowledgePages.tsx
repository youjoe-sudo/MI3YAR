import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen } from 'lucide-react';
import Mascot from '../components/Mascot';
import { api, ApiError } from '../lib/api';
import { formatDate } from '../lib/format';

interface ArticleSummary { slug: string; title: string; summary: string; updatedAt: string }
interface Article extends ArticleSummary { id: string; body: string; published: boolean }

/* عرض مبسط لصيغة المحتوى: عناوين ## وقوائم - وترقيم، ونص غامق ** */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) parts.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    else parts.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function ArticleBody({ body }: { body: string }) {
  const blocks: ReactNode[] = [];
  const lines = body.split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  let key = 0;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>);
    blocks.push(list.ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith('## ')) { flush(); blocks.push(<h2 key={key++}>{inline(line.slice(3))}</h2>); continue; }
    const ol = line.match(/^(\d+)[.)]\s+(.*)$/);
    if (ol) {
      if (!list || !list.ordered) { flush(); list = { ordered: true, items: [] }; }
      list.items.push(ol[2]);
      continue;
    }
    if (line.startsWith('- ')) {
      if (!list || list.ordered) { flush(); list = { ordered: false, items: [] }; }
      list.items.push(line.slice(2));
      continue;
    }
    flush();
    blocks.push(<p key={key++}>{inline(line)}</p>);
  }
  flush();
  return <div className="article-body">{blocks}</div>;
}

export function KnowledgePage() {
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ articles: ArticleSummary[] }>('/knowledge').then((r) => setArticles(r.articles)).catch(() => setError('تعذر تحميل المقالات.')).finally(() => setLoading(false));
  }, []);

  return (
    <div className="page">
      <div className="container">
        <div className="page-head">
          <div className="rule-label">مركز المعرفة</div>
          <h1>أدلة قصيرة تساعدك على التحقق بنفسك</h1>
          <p>مقالات عملية عن قراءة الإعلانات، وأسماء النطاقات، وحدود الفحص الآلي، وحماية بياناتك.</p>
        </div>
        {loading && <div className="skeleton" style={{ height: 180 }} />}
        {error && <div className="notice notice-danger">{error}</div>}
        {!loading && !error && (
          <div className="knowledge-grid">
            {articles.map((a) => (
              <Link key={a.slug} to={`/knowledge/${a.slug}`} className="knowledge-card">
                <div className="claim-meta"><BookOpen size={15} /> <span className="small muted">آخر تحديث: {formatDate(a.updatedAt)}</span></div>
                <h3>{a.title}</h3>
                <p>{a.summary}</p>
                <span className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start', marginTop: '0.3rem' }}>اقرأ المقال <ArrowLeft size={15} /></span>
              </Link>
            ))}
          </div>
        )}
        <div className="mascot-helper" style={{ marginTop: '1.6rem' }}>
          <Mascot state="welcome" size={56} float={false} />
          <p>المعرفة الأولى سلاحك: إن عرفت كيف تقرأ الإعلان، لن تحتاج إلى انتظار أي أداة لتحمي نفسك.</p>
        </div>
      </div>
    </div>
  );
}

export function KnowledgeArticlePage() {
  const { slug } = useParams();
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<{ article: Article }>(`/knowledge/${slug}`)
      .then((r) => setArticle(r.article))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'تعذر تحميل المقال.'))
      .finally(() => setLoading(false));
  }, [slug]);

  return (
    <div className="page">
      <div className="container">
        <div style={{ marginBottom: '1rem' }}>
          <Link to="/knowledge" className="btn btn-ghost btn-sm"><ArrowLeft size={15} style={{ transform: 'scaleX(-1)' }} /> كل المقالات</Link>
        </div>
        {loading && <div className="skeleton" style={{ height: 260 }} />}
        {error && <div className="empty-state"><h3>المقال غير موجود</h3><p>{error}</p></div>}
        {article && (
          <article style={{ maxWidth: '760px' }}>
            <div className="rule-label">مركز المعرفة</div>
            <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2.1rem)', marginBottom: '0.4rem' }}>{article.title}</h1>
            <p className="muted">آخر تحديث: {formatDate(article.updatedAt)}</p>
            <ArticleBody body={article.body} />
            <div className="card" style={{ marginTop: '1.6rem', background: 'var(--surface-2)' }}>
              <div className="rule-label">جرّب بنفسك</div>
              <p className="small muted" style={{ marginBottom: '0.7rem' }}>هل لديك إعلان تشك فيه؟ افحصه الآن مجانًا ودون تسجيل.</p>
              <Link to="/check" className="btn btn-primary">افحص إعلانًا</Link>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
