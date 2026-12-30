import { STATUS_LABELS, CLAIM_STATUS_LABELS, CLAIM_TYPE_LABELS, type OverallStatus, type ClaimStatus, type ClaimType } from '../../shared/types';

const OVERALL_CLASS: Record<OverallStatus, string> = {
  SUPPORTED: 'badge-ok',
  CONFLICT_FOUND: 'badge-danger',
  MIXED: 'badge-warning',
  INSUFFICIENT_EVIDENCE: 'badge-muted',
  CHECK_FAILED: 'badge-danger',
};

export function StatusBadge({ status }: { status: OverallStatus }) {
  return <span className={`badge ${OVERALL_CLASS[status] || 'badge-muted'}`}>{STATUS_LABELS[status] || status}</span>;
}

const CLAIM_CLASS: Record<ClaimStatus, string> = {
  SUPPORTED: 'badge-ok',
  PARTIALLY_SUPPORTED: 'badge-warning',
  CONTRADICTED: 'badge-danger',
  CONFLICTING_EVIDENCE: 'badge-danger',
  OUTDATED: 'badge-warning',
  UNVERIFIED: 'badge-warning',
  NOT_APPLICABLE: 'badge-muted',
  NOT_CHECKED: 'badge-muted',
};

export function ClaimBadge({ status }: { status: ClaimStatus }) {
  return <span className={`badge ${CLAIM_CLASS[status] || 'badge-muted'}`}>{CLAIM_STATUS_LABELS[status] || status}</span>;
}

export function TypeLabel({ type }: { type: ClaimType }) {
  return <span className="chip">{CLAIM_TYPE_LABELS[type] || type}</span>;
}

export function DemoBadge() {
  return <span className="badge badge-demo">بيانات توضيحية</span>;
}

export function ModeBadge({ mode }: { mode: 'live' | 'limited' | 'demo' }) {
  if (mode === 'demo') return <DemoBadge />;
  if (mode === 'limited') return <span className="badge badge-warning" title="لم تُضبط مفاتيح البحث أو الذكاء الاصطناعي على الخادم">وضع محدود</span>;
  return <span className="badge badge-primary">فحص حي</span>;
}
