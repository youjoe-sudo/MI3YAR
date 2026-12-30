import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight, CheckCircle2, ChevronDown, CircleAlert, CircleSlash2, FileText, Link2, ListChecks,
  ShieldQuestion, TriangleAlert, XCircle, Info, Sparkles, Search, Globe2, Clock,
} from 'lucide-react';
import type { CheckReport, ClaimResult, EvidenceItem, LinkCheck, ReportSource, ResearchSummary, SourceType } from '../../shared/types';
import {
  CLAIM_STATUS_LABELS, FETCH_MODE_LABELS, LINK_PAGE_STATUS_LABELS, LINK_PAGE_TYPE_LABELS, OPPORTUNITY_LABELS,
  SOURCE_TYPE_LABELS, STATUS_LABELS, TIER_LABELS,
} from '../../shared/types';
import { ClaimBadge, ModeBadge, StatusBadge, TypeLabel } from './badges';
import DisclosureSection from './DisclosureSection';
import MizanAssistant from './mizan/MizanAssistant';
import { formatDateTime } from '../lib/format';
import { buildMizanSections, buildReportBrief, buildTourSteps, type ReportSectionKey } from '../lib/reportCopy';

const SOURCE_GROUP_ORDER: SourceType[] = ['primary', 'independent', 'specialized', 'contextual', 'unknown'];

const EMPTY_OPEN: Record<ReportSectionKey, boolean> = {
  claims: false, sources: false, links: false, research: false, stages: false, limits: false, manual: false, input: false,
};
const ALL_OPEN: Record<ReportSectionKey, boolean> = {
  claims: true, sources: true, links: true, research: true, stages: true, limits: true, manual: true, input: true,
};

function truncateText(text: string, max = 170): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function TierChip({ tier }: { tier: EvidenceItem['tier'] }) {
  const cls = tier === 'A' || tier === 'B' ? 'badge badge-primary' : tier === 'C' ? 'badge badge-warning' : 'badge badge-muted';
  return (
    <span className={cls} title={TIER_LABELS[tier]}>
      مصدر {tier}
    </span>
  );
}

function SourceTypeChip({ type }: { type?: SourceType }) {
  if (!type) return null;
  return <span className="chip">{SOURCE_TYPE_LABELS[type]}</span>;
}

function FetchModeChip({ mode }: { mode?: EvidenceItem['fetchMode'] }) {
  if (!mode) return null;
  return <span className={`chip fetch-chip fetch-${mode}`}>{FETCH_MODE_LABELS[mode]}</span>;
}

function EvidenceBlock({ ev }: { ev: EvidenceItem }) {
  const relLabel = ev.relation === 'supports' ? 'دليل مؤيد' : ev.relation === 'contradicts' ? 'دليل متعارض' : 'سياق / مصدر ذو صلة (ليس دليل إثبات)';
  const Icon = ev.relation === 'supports' ? CheckCircle2 : ev.relation === 'contradicts' ? XCircle : Info;
  return (
    <div className={`evidence relation-${ev.relation}`}>
      <div className="claim-meta" style={{ marginBottom: '0.25rem' }}>
        <span className="strong" style={{ color: ev.relation === 'supports' ? 'var(--ok)' : ev.relation === 'contradicts' ? 'var(--danger)' : 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
          <Icon size={14} /> {relLabel}
        </span>
        <TierChip tier={ev.tier} />
        <SourceTypeChip type={ev.sourceType} />
        <FetchModeChip mode={ev.fetchMode} />
        {ev.matchStrength === 'partial' && <span className="chip">تطابق جزئي</span>}
      </div>
      {ev.excerpt && <blockquote className="evidence-quote">«{ev.excerpt}»</blockquote>}
      <div>{ev.reason}</div>
      <div className="evidence-src" style={{ marginTop: '0.35rem' }}>
        <a href={ev.url} target="_blank" rel="noopener noreferrer nofollow">
          {ev.title || ev.url} <ArrowUpRight size={12} style={{ verticalAlign: 'middle' }} />
        </a>
        {ev.publisher && <span className="link-domain">{ev.publisher}</span>}
        {ev.publishedAt && <span>نشر/تحديث: {formatDateTime(ev.publishedAt)}</span>}
        <span>جُلب: {formatDateTime(ev.fetchedAt)}</span>
        {ev.provider && <span>المزود: {ev.provider}</span>}
      </div>
    </div>
  );
}

function ClaimAccordion({
  claim,
  index,
  open,
  onToggle,
}: {
  claim: ClaimResult;
  index: number;
  open: boolean;
  onToggle: () => void;
}) {
  const cls = claim.status === 'SUPPORTED' || claim.status === 'PARTIALLY_SUPPORTED'
    ? 'claim-supported'
    : claim.status === 'CONTRADICTED' || claim.status === 'CONFLICTING_EVIDENCE'
      ? 'claim-contradicted'
      : claim.status === 'NOT_APPLICABLE'
        ? 'claim-na'
        : 'claim-unverified';
  const supporting = claim.evidence.filter((e) => e.relation === 'supports');
  const contradicting = claim.evidence.filter((e) => e.relation === 'contradicts');
  const contextual = claim.evidence.filter((e) => e.relation === 'context');
  const important = claim.status === 'CONTRADICTED' || claim.status === 'CONFLICTING_EVIDENCE';
  const panelId = `claim-panel-${claim.id}`;
  const previewContradiction = contradicting[0] || (important ? claim.evidence.find((e) => e.reason) : null);

  return (
    <article id={`claim-${claim.id}`} className={`claim-accordion ${cls} ${open ? 'is-open' : ''}`} aria-label={`ادعاء ${index + 1}: ${CLAIM_STATUS_LABELS[claim.status]}`}>
      <button
        type="button"
        className="claim-accordion-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
      >
        <span className="claim-index">ادعاء {String(index + 1).padStart(2, '0')}</span>
        <ClaimBadge status={claim.status} />
        <TypeLabel type={claim.type} />
        <span className="claim-trigger-spacer" />
        {supporting.length > 0 && <span className="claim-count-chip ok">مؤيد {supporting.length}</span>}
        {contradicting.length > 0 && <span className="claim-count-chip danger">متعارض {contradicting.length}</span>}
        {contextual.length > 0 && <span className="claim-count-chip">سياق {contextual.length}</span>}
        <ChevronDown size={18} className="claim-chevron" aria-hidden="true" />
      </button>

      <div className="claim-accordion-summary">
        <p className="claim-text">«{claim.text}»</p>
        {claim.explanation && <p className="claim-explain">{claim.explanation}</p>}
        {!open && important && previewContradiction && (
          <blockquote className="claim-visible-quote">«{truncateText(previewContradiction.excerpt, 190)}»</blockquote>
        )}
      </div>

      {open && (
        <div id={panelId} className="claim-accordion-panel" role="region" aria-label={`تفاصيل الادعاء ${index + 1}`}>
          <div className="claim-meta claim-accordion-meta">
            {typeof claim.position === 'number' && <span className="chip">موضعه في النص: {claim.position}</span>}
            {claim.originalExcerpt && claim.originalExcerpt !== claim.text && (
              <span className="small muted">النص الأصلي في الإعلان: «{claim.originalExcerpt}»</span>
            )}
          </div>

          {supporting.length > 0 && (
            <div className="evidence-group">
              <div className="evidence-group-label ok">الأدلة المؤيدة ({supporting.length})</div>
              <div className="evidence-list">
                {supporting.map((ev, i) => <EvidenceBlock key={`${ev.sourceId}-s-${i}`} ev={ev} />)}
              </div>
            </div>
          )}
          {contradicting.length > 0 && (
            <div className="evidence-group">
              <div className="evidence-group-label danger">الأدلة المتعارضة ({contradicting.length})</div>
              <div className="evidence-list">
                {contradicting.map((ev, i) => <EvidenceBlock key={`${ev.sourceId}-c-${i}`} ev={ev} />)}
              </div>
            </div>
          )}
          {supporting.length === 0 && contradicting.length === 0 && claim.status !== 'NOT_APPLICABLE' && (
            <p className="small muted claim-empty-note">
              {claim.status === 'OUTDATED'
                ? 'لا يوجد دليل مباشر مرافق، لكن التاريخ المذكور في الادعاء يعود لفترة سابقة.'
                : claim.status === 'UNVERIFIED'
                  ? 'لا يوجد دليل مسجل لهذا الادعاء. غياب الدليل ليس دليلًا على الخطأ.'
                  : 'لم تُسجل أدلة مرافقة لهذا الادعاء.'}
            </p>
          )}
          {contextual.length > 0 && (
            <div className="evidence-group">
              <div className="evidence-group-label muted">مصادر ذات صلة / سياق ({contextual.length}) — لا تُعرض كأدلة إثبات</div>
              <div className="evidence-list">
                {contextual.map((ev, i) => <EvidenceBlock key={`${ev.sourceId}-x-${i}`} ev={ev} />)}
              </div>
            </div>
          )}
          {claim.limits && claim.limits.length > 0 && (
            <div className="claim-limits">
              <div className="small muted strong">حدود التحقق لهذا الادعاء</div>
              <ul className="list-clean" style={{ marginTop: '0.3rem' }}>
                {claim.limits.map((l, i) => <li key={i}><Info size={13} /><span>{l}</span></li>)}
              </ul>
            </div>
          )}
        </div>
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
        {lc.pageType && <span className="chip">{LINK_PAGE_TYPE_LABELS[lc.pageType]}</span>}
        {lc.pageStatus && <span className="chip">{LINK_PAGE_STATUS_LABELS[lc.pageStatus]}</span>}
        {lc.matchedOpportunity === true && <span className="chip">محتوى مرتبط بالفرصة</span>}
        {lc.matchedOpportunity === false && <span className="chip">لا يتطابق مع الفرصة</span>}
      </div>
      <div className="link-domain" style={{ direction: 'ltr', textAlign: 'right', display: 'block', wordBreak: 'break-all' }}>{lc.domain || lc.url}</div>
      {lc.pageTitle && <div className="small" style={{ marginTop: '0.2rem' }}>عنوان الصفحة: {lc.pageTitle}</div>}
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

function ResearchPanel({ r }: { r: ResearchSummary }) {
  const cells: Array<{ label: string; value: number | string; hint?: string }> = [
    { label: 'نتائج البحث المكتشفة', value: r.resultsDiscovered, hint: 'قبل إزالة التكرار' },
    { label: 'استعلامات نُفذت', value: `${r.queriesExecuted} / ${r.queriesPlanned}`, hint: 'منفذة من المخطط' },
    { label: 'مرشحات فريدة', value: r.uniqueCandidates, hint: 'بعد إزالة التكرار' },
    { label: 'صفحات جُلبت', value: r.pagesFetched, hint: `تعذر جلب ${r.pagesFailed}` },
    { label: 'مصادر ذات صلة', value: r.sourcesIncluded, hint: `من ${r.sourcesAnalyzed} مصدرًا محللًا` },
    { label: 'مصادر مستخدمة كأدلة', value: r.sourcesUsedAsEvidence, hint: 'تدعم أو تعارض ادعاءً' },
    { label: 'مصادر مستبعدة', value: r.sourcesExcluded, hint: 'مع أسباب الاستبعاد' },
    { label: 'روابط مباشرة فُحصت', value: r.directUrlsChecked, hint: 'قبل البحث العام' },
  ];
  return (
    <div className="research-panel">
      <div className="research-grid">
        {cells.map((c) => (
          <div className="research-cell" key={c.label}>
            <span className="research-num">{c.value}</span>
            <span className="research-label">{c.label}</span>
            {c.hint && <span className="research-hint">{c.hint}</span>}
          </div>
        ))}
      </div>
      <div className="research-providers">
        <div><span className="small muted">مزودات مضبوطة: </span>{r.providersConfigured.length ? r.providersConfigured.map((p) => <span className="chip" key={p}>{p}</span>) : <span className="small muted">لا يوجد</span>}</div>
        <div><span className="small muted">مزودات استُخدمت: </span>{r.providersUsed.length ? r.providersUsed.map((p) => <span className="chip" key={p}>{p}</span>) : <span className="small muted">لا يوجد</span>}</div>
        {r.failedProviders.length > 0 && (
          <div><span className="small muted">مزودات فشلت في بعض الطلبات: </span>{r.failedProviders.map((p) => <span className="chip" key={p}>{p}</span>)}</div>
        )}
        {r.expansionRounds > 0 && <span className="small muted">جولات توسّع الاستعلامات: {r.expansionRounds}</span>}
        {r.cacheHits > 0 && <span className="small muted">إصابات التخزين المؤقت: {r.cacheHits}</span>}
      </div>
      <p className="small muted" style={{ margin: '0.6rem 0 0' }}>
        هذه الأرقام تفصل بين نتائج البحث الخام، والصفحات التي جُلبت، والمصادر ذات الصلة، والأدلة الفعلية. المصادر المستبعدة أو السياقية لا تُحسب كأدلة إثبات، وكثرة النتائج لا تعني تلقائيًا جودة تحقق أعلى.
      </p>
    </div>
  );
}

function SourceCard({ s }: { s: ReportSource }) {
  return (
    <li className={`source-item ${s.included === false ? 'source-excluded' : ''}`}>
      <div className="source-item-top">
        <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="source-title">
          {s.title || s.url} <ArrowUpRight size={13} style={{ verticalAlign: 'middle' }} />
        </a>
        <div className="claim-meta" style={{ marginTop: '0.3rem' }}>
          <TierChip tier={s.tier} />
          <SourceTypeChip type={s.sourceType} />
          <FetchModeChip mode={s.fetchMode} />
          {s.usedAsEvidence ? <span className="badge badge-ok">مستخدم كدليل</span> : s.included !== false ? <span className="badge badge-muted">سياق / غير مستخدم كدليل</span> : <span className="badge badge-warning">مستبعد</span>}
        </div>
      </div>
      {s.publisher && <div className="link-domain" style={{ marginTop: '0.2rem' }}>{s.publisher}</div>}
      {s.excerpt && <div className="small muted" style={{ marginTop: '0.35rem' }}>«{s.excerpt.slice(0, 180)}{s.excerpt.length > 180 ? '…' : ''}»</div>}
      {s.included === false && s.exclusionReason && (
        <div className="source-decision excluded"><CircleAlert size={13} /><span><strong>سبب الاستبعاد:</strong> {s.exclusionReason}</span></div>
      )}
      {s.included !== false && (
        <details className="source-details">
          <summary>سبب الاختيار والتقييم</summary>
          <div className="source-details-body">
            {s.relevanceReason && <div><strong>صلة المصدر:</strong> {s.relevanceReason}</div>}
            {(s.qualityReasons || []).length > 0 && (
              <ul className="list-clean" style={{ marginTop: '0.3rem' }}>
                {s.qualityReasons!.map((r, i) => <li key={i}><Info size={13} /><span>{r}</span></li>)}
              </ul>
            )}
            {s.claimIds && s.claimIds.length > 0 && <div className="small muted" style={{ marginTop: '0.3rem' }}>مرتبط بالادعاءات: {s.claimIds.join('، ')}</div>}
          </div>
        </details>
      )}
      <div className="evidence-src" style={{ marginTop: '0.35rem' }}>
        {s.publishedAt && <span>نشر/تحديث: {formatDateTime(s.publishedAt)}</span>}
        <span>جُلب: {formatDateTime(s.fetchedAt)}</span>
        {s.provider && <span>المزود: {s.provider}</span>}
        {s.query && <span>الاستعلام: «{s.query.slice(0, 70)}{s.query.length > 70 ? '…' : ''}»</span>}
      </div>
    </li>
  );
}

function SourcesDirectoryContent({ report }: { report: CheckReport }) {
  const included = report.sources.filter((s) => s.included !== false);
  const excluded = report.sources.filter((s) => s.included === false);
  const groups = SOURCE_GROUP_ORDER.map((type) => ({
    type,
    items: included.filter((s) => (s.sourceType || 'unknown') === type),
  })).filter((g) => g.items.length > 0);
  return (
    <div className="sources-directory-content">
      <p className="small muted" style={{ marginTop: 0 }}>
        المصادر مقسمة حسب النوع: أولية/رسمية، مستقلة، متخصصة، وسياق أو تحذير. لا يُعرض المصدر كدليل إثبات إلا إذا ارتبط بادعاء محدد بمقتطف مباشر.
      </p>
      {groups.length === 0 ? (
        <p className="small muted">لم يُجمع أي مصدر ذي صلة في هذا الفحص. راجع قسم «حدود التحليل» لمعرفة السبب.</p>
      ) : (
        groups.map((g) => (
          <div className="source-group" key={g.type}>
            <h3 className="source-group-title">{SOURCE_TYPE_LABELS[g.type]} <span className="muted">({g.items.length})</span></h3>
            <ul className="source-list">
              {g.items.map((s) => <SourceCard key={s.id} s={s} />)}
            </ul>
          </div>
        ))
      )}
      {excluded.length > 0 && (
        <details className="collapsible" style={{ marginTop: '1rem' }}>
          <summary><span><CircleAlert size={15} style={{ verticalAlign: 'middle', marginInlineEnd: '0.4rem' }} /> المصادر المستبعدة وسبب استبعادها ({excluded.length})</span></summary>
          <div className="collapsible-body">
            <ul className="source-list">
              {excluded.map((s) => <SourceCard key={s.id} s={s} />)}
            </ul>
          </div>
        </details>
      )}
    </div>
  );
}

interface Props {
  report: CheckReport;
  shared?: boolean;
  actions?: ReactNode;
  hideInput?: boolean;
}

export default function ReportView({ report, shared = false, actions, hideInput = false }: Props) {
  const brief = useMemo(() => buildReportBrief(report), [report]);
  const [openSections, setOpenSections] = useState<Record<ReportSectionKey, boolean>>(EMPTY_OPEN);
  const [openClaims, setOpenClaims] = useState<Set<string>>(() => new Set());
  const [printAll, setPrintAll] = useState(false);
  const prePrintRef = useRef<Record<ReportSectionKey, boolean>>(EMPTY_OPEN);

  const entities = report.entities;
  const entityGroups: Array<[string, string[]]> = [
    ['جهات محتملة', entities.organizations],
    ['برامج / فرص محتملة', entities.programs || []],
    ['تواريخ ومواعيد', [...entities.deadlines, ...entities.dates.filter((d) => !entities.deadlines.includes(d))]],
    ['بيانات تواصل', [...entities.emails, ...entities.phones, ...entities.contacts]],
    ['روابط', entities.urls],
    ['مبالغ مذكورة', entities.amounts],
  ].filter(([, arr]) => arr.length > 0) as Array<[string, string[]]>;

  const hasResearch = Boolean(report.research);
  const hasStages = report.stages.length > 0;
  const hasInputSection = entityGroups.length > 0 || (!hideInput && Boolean(report.inputText)) || (!hideInput && Boolean(report.inputUrl));
  const entityCount = entityGroups.reduce((n, [, arr]) => n + arr.length, 0);

  const sections = useMemo(
    () => buildMizanSections(report, brief, { hasInputSection, hasResearch, hasStages }),
    [report, brief, hasInputSection, hasResearch, hasStages],
  );
  const tourSteps = useMemo(() => buildTourSteps(report, brief), [report, brief]);

  const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const openSection = useCallback((key: ReportSectionKey, options?: { scroll?: boolean; claimId?: string }) => {
    setOpenSections((prev) => ({ ...prev, [key]: true }));
    if (options?.claimId) {
      setOpenClaims((prev) => new Set(prev).add(options.claimId!));
    }
    if (options?.scroll === false) return;
    window.setTimeout(() => {
      const targetId = options?.claimId ? `claim-${options.claimId}` : `report-section-${key}`;
      const target = document.getElementById(targetId) || document.getElementById(`report-section-${key}`);
      target?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }, 70);
  }, []);

  const toggleSection = (key: ReportSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleClaim = (id: string) => {
    setOpenClaims((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // عند الطباعة/PDF: افتح كل الأقسام والادعاءات ثم أعد الحالة السابقة
  useEffect(() => {
    const before = () => {
      prePrintRef.current = openSections;
      flushSync(() => {
        setPrintAll(true);
        setOpenSections(ALL_OPEN);
      });
    };
    const after = () => {
      setPrintAll(false);
      setOpenSections(prePrintRef.current || EMPTY_OPEN);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [openSections]);

  const briefTone =
    report.status === 'SUPPORTED'
      ? 'ok'
      : report.status === 'CONFLICT_FOUND' || brief.stats.contradictedTotal > 0
        ? 'danger'
        : report.status === 'CHECK_FAILED'
          ? 'danger'
          : report.status === 'MIXED' || brief.stats.partial > 0
            ? 'warning'
            : 'neutral';

  const claimsSummary = report.claims.length === 0
    ? 'لم نستخرج ادعاءات قابلة للتحقق من النص.'
    : `${brief.stats.supported} مدعوم · ${brief.stats.partial} جزئي · ${brief.stats.contradictedTotal} يحتاج مراجعة · ${brief.stats.unresolvedTotal} غير محسوم`;
  const linksSummary = report.linkChecks.length === 0
    ? 'لا توجد روابط مباشرة في الإعلان.'
    : `${report.linkChecks.length} روابط · ${brief.stats.linksAttention ? `${brief.stats.linksAttention} تحتاج انتباه` : 'لا ملاحظات بارزة'}`;
  const researchSummary = report.research
    ? `${report.research.queriesExecuted} استعلامًا نُفذ · ${report.research.pagesFetched} صفحة جُلبت · ${report.research.sourcesUsedAsEvidence} مصدر دليل`
    : '';
  const stagesSummary = `${report.stages.length} مراحل · إصدار المحرك ${report.engineVersion}`;
  const limitsSummary = `${report.limitations.length} قيود · اقرأها قبل اتخاذ قرار`;
  const manualSummary = `${report.nextSteps.length} خطوات مقترحة للتحقق اليدوي`;

  return (
    <div className="report report-v2">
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

      {/* الملخص أولًا: الفهم قبل الاستكشاف */}
      <section id="report-summary" className={`report-hero report-brief report-brief-${briefTone}`} aria-labelledby="report-title">
        <div className="report-brief-head">
          <span className="report-stamp">تقرير فحص · {report.id.slice(0, 12)}</span>
          <div className="report-hero-top">
            <StatusBadge status={report.status} />
            <ModeBadge mode={report.mode} />
            <span className="chip">{OPPORTUNITY_LABELS[report.opportunityType]}</span>
          </div>
        </div>

        <h1 id="report-title">{brief.title}</h1>
        <p className="report-summary">{brief.description}</p>

        <div className="report-key-alert" role="note">
          <CircleAlert size={18} aria-hidden="true" />
          <div>
            <span className="report-key-label">أهم نقطة يجب الانتباه إليها</span>
            <p>{brief.keyAlert}</p>
          </div>
        </div>

        <div className="report-score report-score-4" aria-label="ملخص أرقام التقرير">
          <div className="score-cell">
            <span className="score-num">{brief.stats.checked}</span>
            <span className="score-label">ادعاءات فُحصت</span>
            <span className="score-hint">{brief.stats.notApplicable > 0 ? `إجمالي ${brief.stats.totalClaims} ادعاءًا، منها ${brief.stats.notApplicable} غير قابل للتحقق` : 'ادعاءات قابلة للتحقق'}</span>
          </div>
          <div className="score-cell">
            <span className="score-num" style={{ color: brief.stats.supported ? 'var(--ok)' : undefined }}>{brief.stats.supported}</span>
            <span className="score-label">ادعاءات مدعومة</span>
            <span className="score-hint">{brief.stats.partial ? `و${brief.stats.partial} مدعومة جزئيًا` : 'دعم كامل'}</span>
          </div>
          <div className="score-cell">
            <span className="score-num" style={{ color: brief.stats.contradictedTotal ? 'var(--danger)' : undefined }}>{brief.stats.contradictedTotal}</span>
            <span className="score-label">ادعاءات تحتاج مراجعة</span>
            <span className="score-hint">{brief.stats.conflicting ? `منها ${brief.stats.conflicting} بأدلة متعارضة` : brief.stats.contradictedTotal ? 'تعارض مع الأدلة' : 'لا يوجد تعارض مسجل'}</span>
          </div>
          <div className="score-cell">
            <span className="score-num">{brief.stats.unresolvedTotal}</span>
            <span className="score-label">ادعاءات غير محسومة</span>
            <span className="score-hint">{brief.stats.outdated ? `منها ${brief.stats.outdated} معلومات قديمة` : brief.stats.unresolvedTotal ? 'لم تتأكد أو تُنفَ' : 'لا يوجد'}</span>
          </div>
        </div>

        <div className="report-next">
          <strong>الإجراء التالي المقترح:</strong> <span>{brief.nextAction}</span>
        </div>

        <div className="report-brief-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openSection(brief.stats.checked > 0 || report.claims.length > 0 ? 'claims' : 'limits')}
          >
            {brief.primaryCta} <ChevronDown size={16} />
          </button>
          {report.sources.length > 0 && (
            <button type="button" className="btn btn-outline" onClick={() => openSection('sources')}>
              <Globe2 size={16} /> تصفح المصادر
            </button>
          )}
          {report.claims.length > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => openSection('manual')}>
              خطوات التحقق اليدوي
            </button>
          )}
        </div>

        <div className="report-evidence-note">
          <span><Globe2 size={14} /> {brief.stats.evidenceSources} مصدر مستخدم كدليل من أصل {brief.stats.relatedSources} مصدرًا ذا صلة</span>
          <span><Search size={14} /> {brief.stats.contextualCount} سياق مسجل · {brief.stats.excludedSources} مستبعد</span>
        </div>

        <div className="small muted report-meta">
          <span>تاريخ الفحص: {formatDateTime(report.createdAt)}</span>
          <span>إصدار المحرك: <span className="mono">{report.engineVersion}</span></span>
          <span>{STATUS_LABELS[report.status]}</span>
          {report.mode === 'limited' && <span>وضع محدود: لا يوجد مزود بحث أو نموذج لغوي مضبوط على الخادم.</span>}
          {brief.stats.outdated > 0 && <span>معلومات قديمة: {brief.stats.outdated}</span>}
          {brief.stats.notApplicable > 0 && <span>عبارات غير قابلة للتحقق: {brief.stats.notApplicable}</span>}
        </div>
        {actions && <div className="no-print report-hero-actions">{actions}</div>}
      </section>

      {report.humanReviewNote && (
        <div className="notice notice-warning report-review-note" role="note">
          <ShieldQuestion size={17} />
          <div>
            <strong>ملاحظة مراجعة بشرية من فريق مِعيار:</strong> {report.humanReviewNote}
            <div className="small muted" style={{ marginTop: '0.2rem' }}>الملاحظة إضافة توضيحية فقط؛ الأدلة الأصلية في التقرير لم تُعدّل.</div>
          </div>
        </div>
      )}

      <div className="report-disclosures">
        <DisclosureSection
          id="claims"
          buttonId="report-claims-toggle"
          title="تفاصيل الادعاءات والأدلة"
          summary={claimsSummary}
          count={report.claims.length}
          icon={<ListChecks size={18} />}
          tone={brief.stats.contradictedTotal > 0 || brief.stats.outdated > 0 ? 'attention' : 'default'}
          open={openSections.claims}
          onToggle={() => toggleSection('claims')}
        >
          {report.claims.length === 0 ? (
            <div className="empty-state" style={{ padding: '1.6rem 1rem' }}>
              <CircleSlash2 size={26} style={{ marginBottom: '0.4rem' }} />
              <h3>لم نستخرج ادعاءات قابلة للفحص</h3>
              <p className="small">قد يكون النص قصيرًا أو وصفيًا فقط. أضف رابط الإعلان أو الصق نصًا أوضح.</p>
            </div>
          ) : (
            <div className="claim-accordion-list">
              {report.claims.map((c, i) => (
                <ClaimAccordion
                  key={c.id}
                  claim={c}
                  index={i}
                  open={printAll || openClaims.has(c.id)}
                  onToggle={() => toggleClaim(c.id)}
                />
              ))}
            </div>
          )}
        </DisclosureSection>

        <DisclosureSection
          id="sources"
          buttonId="report-sources-toggle"
          title="المصادر التي تم العثور عليها"
          summary={`${brief.stats.relatedSources} مصدرًا ذا صلة · ${brief.stats.evidenceSources} دليلًا · ${brief.stats.excludedSources} مستبعدًا`}
          count={brief.stats.totalSources}
          icon={<Globe2 size={18} />}
          open={openSections.sources}
          onToggle={() => toggleSection('sources')}
        >
          {report.sources.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>لم يُجمع أي مصدر في هذا الفحص. راجع قسم «حدود التحليل» لمعرفة السبب.</p>
          ) : (
            <SourcesDirectoryContent report={report} />
          )}
        </DisclosureSection>

        <DisclosureSection
          id="links"
          buttonId="report-links-toggle"
          title="مراجعة الروابط المباشرة"
          summary={linksSummary}
          count={report.linkChecks.length}
          icon={<Link2 size={18} />}
          tone={brief.stats.linksAttention > 0 ? 'attention' : 'default'}
          open={openSections.links}
          onToggle={() => toggleSection('links')}
        >
          {report.linkChecks.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>لا توجد روابط في الإعلان أو لم يُرفق رابط لمراجعته.</p>
          ) : (
            <div className="link-checks-list">
              {report.linkChecks.map((lc, i) => <LinkCheckCard key={`${lc.url}-${i}`} lc={lc} />)}
            </div>
          )}
        </DisclosureSection>

        {report.research && (
          <DisclosureSection
            id="research"
            buttonId="report-research-toggle"
            title="ملخص البحث والاستعلامات"
            summary={researchSummary}
            count={report.searchQueries?.length || 0}
            icon={<Search size={18} />}
            open={openSections.research}
            onToggle={() => toggleSection('research')}
          >
            <ResearchPanel r={report.research} />
            {report.searchQueries && report.searchQueries.length > 0 && (
              <details className="collapsible report-inner-details">
                <summary><span><Search size={15} style={{ verticalAlign: 'middle', marginInlineEnd: '0.4rem' }} /> استعلامات البحث المنفذة ({report.searchQueries.length})</span></summary>
                <div className="collapsible-body">
                  <div className="stage-list">
                    {report.searchQueries.map((q, i) => (
                      <div key={i} className="search-log-row">
                        <div><span className="mono muted">جولة {q.round}</span> <strong>{q.query}</strong> <span className="chip">{q.purpose}</span></div>
                        <div className="small muted" style={{ marginTop: '0.2rem' }}>
                          {q.providers.map((p, j) => (
                            <span key={j} style={{ marginInlineEnd: '0.7rem' }}>
                              {p.provider}: {p.status === 'ok' ? `${p.resultCount} نتيجة` : `فشل (${p.errorKind || 'خطأ'})`} · {p.durationMs}ms
                            </span>
                          ))}
                          <span>جديد غير مكرر: {q.uniqueNewResults}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            )}
          </DisclosureSection>
        )}

        {report.stages.length > 0 && (
          <DisclosureSection
            id="stages"
            buttonId="report-stages-toggle"
            title="مراحل الفحص وسجل التدقيق"
            summary={stagesSummary}
            count={report.stages.length}
            icon={<Clock size={18} />}
            open={openSections.stages}
            onToggle={() => toggleSection('stages')}
          >
            <div className="stage-list">
              {report.stages.map((s, i) => (
                <div key={i} className={`stage-row ${s.ok ? 'ok' : 'fail'}`}>
                  <span className="stage-ico">{s.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}</span>
                  <span><strong>{s.label}</strong> — {s.detail}</span>
                </div>
              ))}
            </div>
            {report.completedAt && <p className="small muted" style={{ margin: '0.7rem 0 0' }}>وقت الإكمال: {formatDateTime(report.completedAt)}</p>}
          </DisclosureSection>
        )}

        <DisclosureSection
          id="limits"
          buttonId="report-limits-toggle"
          title="حدود التحليل والقيود"
          summary={limitsSummary}
          count={report.limitations.length}
          icon={<ShieldQuestion size={18} />}
          tone={report.status === 'CHECK_FAILED' ? 'attention' : 'default'}
          open={openSections.limits}
          onToggle={() => toggleSection('limits')}
        >
          <div className="report-limits-grid">
            <div>
              <h3 className="report-subhead">قيود نتيجة هذا الفحص</h3>
              <ul className="list-clean">
                {report.limitations.map((l, i) => (
                  <li key={i}><Info size={14} /><span>{l}</span></li>
                ))}
              </ul>
            </div>
            <div className="report-reading-guide">
              <h3 className="report-subhead">كيف نقرأ النتيجة والمصادر؟</h3>
              <p className="small muted" style={{ marginBottom: '0.5rem' }}>{brief.statusGuide}</p>
              <ul className="list-clean">
                <li><Globe2 size={14} /><span>المصدر الأولي/الرسمي يتبع الجهة أو جهة حكومية، لكن النطاق الرسمي وحده لا يثبت صحة الإعلان.</span></li>
                <li><Search size={14} /><span>المصدر المستقل أو المتخصص يساعد في الاكتشاف والتنبيه، ولا يستبدل المصدر الرسمي في الشروط والمواعيد.</span></li>
                <li><Clock size={14} /><span>مقتطف البحث ليس صفحة مجلوبة، لذلك يُعرض كسياق فقط ولا يُستخدم كدليل إثبات أو تعارض.</span></li>
                <li><Info size={14} /><span>مِعيار أداة مساعدة وليست جهة إصدار قرار. لا تشارك كلمات مرور أو بيانات بطاقات أو مستندات شخصية مع أي جهة غير موثوقة. <Link to="/disclaimer">إخلاء المسؤولية</Link></span></li>
              </ul>
            </div>
          </div>
        </DisclosureSection>

        <DisclosureSection
          id="manual"
          buttonId="report-manual-toggle"
          title="خطوات التحقق اليدوي المقترحة"
          summary={manualSummary}
          count={report.nextSteps.length}
          icon={<ListChecks size={18} />}
          open={openSections.manual}
          onToggle={() => toggleSection('manual')}
        >
          {report.nextSteps.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>لا توجد خطوات إضافية مسجلة. تحقق دائمًا من الموقع الرسمي للجهة.</p>
          ) : (
            <ol className="report-manual-list">
              {report.nextSteps.map((s, i) => (
                <li key={i}><span>{s}</span></li>
              ))}
            </ol>
          )}
        </DisclosureSection>

        {hasInputSection && (
          <DisclosureSection
            id="input"
            buttonId="report-input-toggle"
            title="الكيانات والنص الذي فُحص"
            summary={`${entityCount} كيان مستخرج${!hideInput && report.inputText ? ' · النص الأصلي المفحوص' : ''}`}
            icon={<FileText size={18} />}
            open={openSections.input}
            onToggle={() => toggleSection('input')}
          >
            {entityGroups.length > 0 && (
              <div className="report-entities">
                {entityGroups.map(([label, arr]) => (
                  <div key={label} style={{ marginBottom: '0.7rem' }}>
                    <div className="small muted" style={{ marginBottom: '0.3rem' }}>{label}</div>
                    <div className="entity-chips">
                      {arr.map((v, i) => <span className="chip" key={i}>{v}</span>)}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!hideInput && (report.inputUrl || report.inputText) && (
              <div className="report-input-text">
                {report.inputUrl && (
                  <div className="small" style={{ marginBottom: '0.5rem' }}>
                    الرابط المرفق: <span className="link-domain">{report.inputUrl}</span>
                  </div>
                )}
                {report.inputText && <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{report.inputText}</p>}
              </div>
            )}
            {hideInput && report.inputText === '' && (
              <p className="small muted" style={{ margin: 0 }}>نص الإعلان الأصلي مخفي في العرض المُشارك.</p>
            )}
          </DisclosureSection>
        )}
      </div>

      <MizanAssistant
        report={report}
        brief={brief}
        sections={sections}
        tourSteps={tourSteps}
        onOpenSection={openSection}
      />
    </div>
  );
}
