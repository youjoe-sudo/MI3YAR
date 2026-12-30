import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface Props {
  id: string;
  buttonId: string;
  title: string;
  summary?: string;
  count?: string | number;
  icon?: ReactNode;
  tone?: 'default' | 'attention';
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export default function DisclosureSection({
  id,
  buttonId,
  title,
  summary,
  count,
  icon,
  tone = 'default',
  open,
  onToggle,
  children,
}: Props) {
  const panelId = `report-panel-${id}`;
  return (
    <section
      id={`report-section-${id}`}
      data-report-section={id}
      className={`report-disclosure ${open ? 'is-open' : ''} report-disclosure-${tone}`}
    >
      <button
        type="button"
        id={buttonId}
        className="report-disclosure-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
      >
        {icon && <span className="report-disclosure-icon" aria-hidden="true">{icon}</span>}
        <span className="report-disclosure-heading">
          <strong>{title}</strong>
          {summary && <span className="report-disclosure-summary">{summary}</span>}
        </span>
        {count !== undefined && <span className="report-disclosure-count">{count}</span>}
        <ChevronDown size={18} className="report-disclosure-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="report-disclosure-panel" role="region" aria-labelledby={buttonId}>
          {children}
        </div>
      )}
    </section>
  );
}
