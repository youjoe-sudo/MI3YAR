import { Link } from 'react-router-dom';
import {
  ArrowUpRight, CheckCircle2, ChevronLeft, CircleAlert, CircleSlash2, FileText, Link2, ListChecks, Quote, ShieldQuestion, TriangleAlert, XCircle, Info, Sparkles,
} from 'lucide-react';
import type { CheckReport, ClaimResult, EvidenceItem, LinkCheck } from '../../shared/types';
import { CLAIM_STATUS_LABELS, CLAIM_TYPE_LABELS, OPPORTUNITY_LABELS, STATUS_LABELS, TIER_LABELS } from '../../shared/types';
import { ClaimBadge, ModeBadge, StatusBadge, TypeLabel } from './badges';
import Mascot from './Mascot';
import { formatDateTime } from '../lib/format';

const STATUS_GUIDE: Record<string, { tone: string; text: string }> = {
  SUPPORTED: {
    tone: 'notice-ok',
    text: 'الادعاءات التي أمكن فحصها وجدنا ما يدعمها في المصادر. هذا لا يعني ضمان صحة الإعلان كاملًا؛ فراجع دائمًا الموقع الرسمي للجهة.',
  },
  CONFLICT_FOUND: {
    tone: 'notice-danger',
    text: 'ظهر تعارض بين أحد ادعاءات الإعلان وما ورد في مصدر متاح. اقرأ الادعاء المتعارض ومقتطف الدليل، وتحقق من الجهة قبل أي خطوة.',
  },
  MIXED: {
    tone: 'notice-warning',
    text: 'بعض الادعاءات مدعوم بالأدلة وبعضها متعارض أو غير محسوم. لا تعتمد على الإعلان كاملًا؛ راجع التفاصيل واحدة تلو الأخرى.',
  },
  INSUFFICIENT_EVIDENCE: {
    tone: '',
    text: 'لم نجد أدلة كافية للحكم. غياب الدليل لا يعني أن الإعلان مزيف، لكنه يعني أنك تحتاج إلى التحقق يدويًا من الجهة.',
  },
  CHECK_FAILED: {
    tone: 'notice-danger',
    text: 'تعذر إكمال الفحص تقنيًا. هذه النتيجة لا تحكم على الإعلان؛ أعد المحاولة أو تحقق يدويًا.',
  },
};

function TierChip({ tier }: { tier: EvidenceItem['tier'] }) {
  const cls = tier === 'A' || tier === 'B' ? 'badge badge-primary' : tier === 'C' ? 'badge badge-warning' : 'badge badge-muted';
  return (
    <span className={cls} title={TIER_LABELS[tier]}>
      مصدر {tier}
    </span>
  );
}

function EvidenceBlock({ ev }: { ev: EvidenceItem }) {
  const relLabel = ev.relation === 'supports' ? 'يدعم' : ev.relation === 'contradicts' ? 'يتعارض' : 'سياق';
  const Icon = ev.relation === 'supports' ? CheckCircle2 : ev.relation === 'contradicts' ? XCircle : Info;
  return (
    <div className={`evidence relation-${ev.relation}`}>
      <div className="claim-meta" style={{ marginBottom: '0.25rem' }}>
        <span className="strong" style={{ color: ev.relation === 'supports' ? 'var(--ok)' : ev.relation === 'contradicts' ? 'var(--danger)' : 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
          <Icon size={14} /> {relLabel}
        </span>
        <TierChip tier={ev.tier} />
      </div>
      {ev.excerpt && <blockquote className="evidence-quote">«{ev.excerpt}»</blockquote>}
      <div>{ev.reason}</div>
      <div className="evidence-src" style={{ marginTop: '0.35rem' }}>
        <a href={ev.url} target="_blank" rel="noopener noreferrer nofollow">
          {ev.title || ev.url} <ArrowUpRight size={12} style={{ verticalAlign: 'middle' }} />
        </a>
        {ev.publisher && <span className="link-domain">{ev.publisher}</span>}
        <span>جُلب: {formatDateTime(ev.fetchedAt)}</span>
      </div>
    </div>
  );
}

function ClaimCard({ claim, index }: { claim: ClaimResult; index: number }) {
  const cls = claim.status === 'SUPPORTED' ? 'claim-supported' : claim.status === 'CONTRADICTED' ? 'claim-contradicted' : 'claim-unverified';
  return (
    <article className={`claim-card ${cls}`} aria-label={`ادعاء ${index + 1}: ${CLAIM_STATUS_LABELS[claim.status]}`}>
      <div className="claim-top">
        <span className="mono muted">ادعاء {String(index + 1).padStart(2, '0')}</span>
        <ClaimBadge status={claim.status} />
        <TypeLabel type={claim.type} />
      </div>
      <p className="claim-text">«{claim.text}»</p>
      {claim.explanation && <p className="claim-explain">{claim.explanation}</p>}
      {claim.originalExcerpt && claim.originalExcerpt !== claim.text && (
        <p className="small muted" style={{ margin: '0 0 0.4rem' }}>النص الأصلي في الإعلان: «{claim.originalExcerpt}»</p>
      )}
      {claim.evidence.length > 0 ? (
        <div className="evidence-list">
          {claim.evidence.map((ev, i) => (
            <EvidenceBlock key={`${ev.sourceId}-${i}`} ev={ev} />
          ))}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          {claim.status === 'UNVERIFIED' ? 'لا يوجد دليل مسجل لهذا الادعاء. غياب الدليل ليس دليلًا على الخطأ.' : 'لم تُسجل أدلة مرافقة لهذا الادعاء.'}
        </p>
      )}
    </article>
  );
}

function LinkCheckCard({ lc }: { lc: LinkCheck }) {
  const statusLabel: Record<LinkCheck['status'], string> = {
    ok: 'لا مؤشرات خطر ظاهرة',
    warning: 'مؤشرات تستدعي الانتباه',
    blocked: 'تعذر الفحص بأمان',
    unreachable: 'تعذر الوصول',
    invalid: 'رابط غير صالح',
  };
  const badge = lc.status === 'ok' ? 'badge-ok' : lc.status === 'warning' ? 'badge-warning' : 'badge-muted';
  return (
    <div className="link-check">
      <div className="claim-meta" style={{ marginBottom: '0.3rem' }}>
        <span className={`badge ${badge}`}>{statusLabel[lc.status]}</span>
        {lc.https && <span className="badge badge-primary">HTTPS</span>}
      </div>
      <div className="link-domain" style={{ direction: 'ltr', textAlign: 'right', display: 'block', wordBreak: 'break-all' }}>{lc.domain || lc.url}</div>
      {lc.finalUrl && lc.finalUrl !== lc.url && (
        <div className="small muted">ينتهي إلى: <span className="link-domain">{lc.finalUrl}</span></div>
      )}
      {lc.riskSignals.length > 0 && (
        <ul className="list-clean" style={{ marginTop: '0.4rem' }}>
          {lc.riskSignals.map((s, i) => (
            <li key={i}>
              <TriangleAlert size={14} style={{ color: 'var(--danger)' }} />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      )}
      {lc.notes.length > 0 && (
        <ul className="list-clean" style={{ marginTop: '0.4rem' }}>
          {lc.notes.map((n, i) => (
            <li key={i}>
              <Info size={14} />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Props {
  report: CheckReport;
  shared?: boolean;
  actions?: React.ReactNode;
  hideInput?: boolean;
}

export default function ReportView({ report, shared = false, actions, hideInput = false }: Props) {
  const counts = {
    supported: report.claims.filter((c) => c.status === 'SUPPORTED').length,
    contradicted: report.claims.filter((c) => c.status === 'CONTRADICTED').length,
    unverified: report.claims.filter((c) => c.status === 'UNVERIFIED' || c.status === 'NOT_CHECKED').length,
  };
  const guide = STATUS_GUIDE[report.status] || STATUS_GUIDE.INSUFFICIENT_EVIDENCE;
  const entities = report.entities;
  const entityGroups: Array<[string, string[]]> = [
    ['جهات محتملة', entities.organizations],
    ['تواريخ ومواعيد', [...entities.deadlines, ...entities.dates.filter((d) => !entities.deadlines.includes(d))]],
    ['بيانات تواصل', [...entities.emails, ...entities.phones, ...entities.contacts]],
    ['روابط', entities.urls],
    ['مبالغ مذكورة', entities.amounts],
  ].filter(([, arr]) => arr.length > 0) as Array<[string, string[]]>;

  const showMascot = report.status === 'INSUFFICIENT_EVIDENCE' || report.status === 'CHECK_FAILED' || report.status === 'MIXED';

  return (
    <div className="report">
      {report.isDemo && (
        <div className="notice notice-warning no-print" role="note">
          <Sparkles size={17} />
          <div>
            <strong>بيانات توضيحية:</strong> هذا مثال ثابت أُعد لشرح شكل التقرير. النطاقات المستخدمة (example.com وغيرها) محجوزة
            للتوضيح ولا تمثل جهة حقيقية. <Link to="/check">افحص إعلانًا حقيقيًا</Link>.
          </div>
        </div>
      )}
      {shared && (
        <div className="notice no-print" role="note">
          <Link2 size={17} />
          <div>
            هذا تقرير مُشارك عبر رابط مؤقت. لا يتضمن نص الإعلان الأصلي ولا بيانات من أنشأ الفحص.
            {report.inputText === '' && ' نص الإعلان مخفي في العرض المُشارك.'}
          </div>
        </div>
      )}

      <section className="report-hero" aria-labelledby="report-title">
        <span className="report-stamp">تقرير فحص · {report.id.slice(0, 12)}</span>
        <div className="report-hero-top">
          <StatusBadge status={report.status} />
          <ModeBadge mode={report.mode} />
          <span className="chip">{OPPORTUNITY_LABELS[report.opportunityType]}</span>
        </div>
        <h1 id="report-title">{STATUS_LABELS[report.status]}</h1>
        <p className="report-summary">{report.summary}</p>
        <div className="report-score">
          <div className="score-cell">
            <span className="score-num">{report.claims.length}</span>
            <span className="score-label">ادعاءات مستخرجة</span>
          </div>
          <div className="score-cell">
            <span className="score-num" style={{ color: 'var(--ok)' }}>{counts.supported}</span>
            <span className="score-label">مدعوم بالأدلة</span>
          </div>
          <div className="score-cell">
            <span className="score-num" style={{ color: counts.contradicted ? 'var(--danger)' : undefined }}>{counts.contradicted}</span>
            <span className="score-label">متعارض</span>
          </div>
          <div className="score-cell">
            <span className="score-num">{report.sources.length}</span>
            <span className="score-label">مصادر فُحصت</span>
          </div>
        </div>
        <div className="small muted" style={{ marginTop: '0.8rem', display: 'flex', flexWrap: 'wrap', gap: '0.4rem 1.2rem' }}>
          <span>تاريخ الفحص: {formatDateTime(report.createdAt)}</span>
          <span>إصدار المحرك: <span className="mono">{report.engineVersion}</span></span>
          {report.mode === 'limited' && <span>وضع محدود: لا يوجد مزود بحث أو نموذج لغوي مضبوط على الخادم.</span>}
        </div>
        {actions && <div className="no-print" style={{ marginTop: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>{actions}</div>}
      </section>

      {report.humanReviewNote && (
        <div className="notice notice-warning" role="note">
          <ShieldQuestion size={17} />
          <div>
            <strong>ملاحظة مراجعة بشرية من فريق مِعيار:</strong> {report.humanReviewNote}
            <div className="small muted" style={{ marginTop: '0.2rem' }}>الملاحظة إضافة توضيحية فقط؛ الأدلة الأصلية في التقرير لم تُعدّل.</div>
          </div>
        </div>
      )}

      <div className="report-grid">
        <div>
          {showMascot && (
            <div className="mascot-helper no-print" style={{ marginBottom: '1rem' }}>
              <Mascot state={report.status === 'CHECK_FAILED' ? 'alert' : 'analyzing'} size={54} float={false} />
              <p>
                {report.status === 'CHECK_FAILED'
                  ? 'لم يكتمل الفحص هذه المرة. جرّب إعادة المحاولة، أو افحص يدويًا عبر الموقع الرسمي للجهة.'
                  : 'النتيجة غير محسومة بالكامل. اقرأ حدود التحليل وخطوات التحقق اليدوي بالأسفل قبل أن تقرر.'}
              </p>
            </div>
          )}

          <section aria-labelledby="claims-title" style={{ marginBottom: '1.4rem' }}>
            <div className="rule-label" id="claims-title">الادعاءات والأدلة</div>
            {report.claims.length === 0 ? (
              <div className="empty-state">
                <CircleSlash2 size={26} style={{ marginBottom: '0.4rem' }} />
                <h3>لم نستخرج ادعاءات قابلة للفحص</h3>
                <p className="small">قد يكون النص قصيرًا أو وصفيًا فقط. أضف رابط الإعلان أو الصق نصًا أوضح.</p>
              </div>
            ) : (
              report.claims.map((c, i) => <ClaimCard key={c.id} claim={c} index={i} />)
            )}
          </section>

          <section aria-labelledby="links-title" style={{ marginBottom: '1.4rem' }}>
            <div className="rule-label" id="links-title">مراجعة الروابط</div>
            {report.linkChecks.length === 0 ? (
              <div className="card card-plain small muted">لا توجد روابط في الإعلان أو لم يُرفق رابط لمراجعته.</div>
            ) : (
              <div className="panel" style={{ padding: '0.3rem 1.1rem' }}>
                {report.linkChecks.map((lc, i) => (
                  <LinkCheckCard key={`${lc.url}-${i}`} lc={lc} />
                ))}
              </div>
            )}
          </section>

          {entityGroups.length > 0 && (
            <details className="collapsible" style={{ marginBottom: '0.8rem' }}>
              <summary><span><ListChecks size={16} style={{ verticalAlign: 'middle', marginInlineEnd: '0.4rem' }} /> الكيانات المستخرجة من النص</span></summary>
              <div className="collapsible-body">
                {entityGroups.map(([label, arr]) => (
                  <div key={label} style={{ marginBottom: '0.7rem' }}>
                    <div className="small muted" style={{ marginBottom: '0.3rem' }}>{label}</div>
                    <div className="entity-chips">
                      {arr.map((v, i) => (
                        <span className="chip" key={i}>{v}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          {!hideInput && report.inputText && (
            <details className="collapsible" style={{ marginBottom: '0.8rem' }}>
              <summary><span><FileText size={16} style={{ verticalAlign: 'middle', marginInlineEnd: '0.4rem' }} /> النص الذي فُحص</span></summary>
              <div className="collapsible-body">
                {report.inputUrl && (
                  <div className="small" style={{ marginBottom: '0.5rem' }}>
                    الرابط المرفق: <span className="link-domain">{report.inputUrl}</span>
                  </div>
                )}
                <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{report.inputText}</p>
              </div>
            </details>
          )}

          {report.stages.length > 0 && (
            <details className="collapsible">
              <summary><span><Quote size={16} style={{ verticalAlign: 'middle', marginInlineEnd: '0.4rem' }} /> مراحل الفحص وسجل التدقيق</span></summary>
              <div className="collapsible-body">
                <div className="stage-list">
                  {report.stages.map((s, i) => (
                    <div key={i} className={`stage-row ${s.ok ? 'ok' : 'fail'}`}>
                      <span className="stage-ico">{s.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}</span>
                      <span><strong>{s.label}</strong> — {s.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          )}
        </div>

        <aside className="report-side">
          <div className={`notice ${guide.tone}`} role="note">
            <Info size={17} />
            <div><strong>ماذا تعني هذه النتيجة؟</strong><div style={{ marginTop: '0.25rem' }}>{guide.text}</div></div>
          </div>

          <section className="card">
            <div className="rule-label">حدود النتيجة</div>
            <ul className="list-clean">
              {report.limitations.map((l, i) => (
                <li key={i}><Info size={14} /><span>{l}</span></li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="rule-label">خطوات تالية مقترحة</div>
            <ul className="list-clean">
              {report.nextSteps.map((s, i) => (
                <li key={i}><ChevronLeft size={14} /><span>{s}</span></li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="rule-label">المصادر التي فُحصت ({report.sources.length})</div>
            {report.sources.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>لم يُجمع أي مصدر في هذا الفحص. راجع قسم «حدود النتيجة» لمعرفة السبب.</p>
            ) : (
              <ul className="list-clean">
                {report.sources.map((s) => (
                  <li key={s.id}>
                    <ArrowUpRight size={14} />
                    <div>
                      <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title || s.url}</a>
                      <div className="evidence-src" style={{ marginTop: '0.15rem' }}>
                        <TierChip tier={s.tier} />
                        {s.publisher && <span className="link-domain">{s.publisher}</span>}
                      </div>
                      {s.excerpt && <div className="small muted" style={{ marginTop: '0.3rem' }}>«{s.excerpt.slice(0, 160)}{s.excerpt.length > 160 ? '…' : ''}»</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card card-plain" style={{ background: 'var(--surface-2)' }}>
            <div className="rule-label">تنبيه</div>
            <p className="small muted" style={{ margin: 0 }}>
              مِعيار أداة مساعدة وليست جهة إصدار قرار. لا تشارك كلمات مرور أو بيانات بطاقات أو مستندات شخصية مع أي جهة
              غير موثوقة. <Link to="/disclaimer">إخلاء المسؤولية</Link>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
