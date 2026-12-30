import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import Mascot from '../Mascot';
import type { ReportSectionKey, TourStep } from '../../lib/reportCopy';

interface Props {
  steps: TourStep[];
  stepIndex: number;
  onStepChange: (index: number) => void;
  onClose: () => void;
  onOpenSection: (key: ReportSectionKey, options?: { scroll?: boolean; claimId?: string }) => void;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function MizanTour({ steps, stepIndex, onStepChange, onClose, onOpenSection }: Props) {
  const step = steps[stepIndex] || null;
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const openedRef = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!step) return;
    let timer: number | undefined;
    let raf = 0;
    const el = document.getElementById(step.targetId);
    if (!el) {
      if (stepIndex < steps.length - 1) onStepChange(stepIndex + 1);
      else onClose();
      return;
    }
    if (step.sectionKey && openedRef.current !== step.id) {
      openedRef.current = step.id;
      onOpenSection(step.sectionKey, { scroll: false });
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    const measure = () => {
      const target = document.getElementById(step.targetId);
      if (!target) return;
      const r = target.getBoundingClientRect();
      const w = Math.min(window.innerWidth - 12, r.width + 12);
      const h = Math.min(window.innerHeight - 12, r.height + 12);
      setBox({
        top: Math.max(6, Math.min(window.innerHeight - h - 6, r.top - 6)),
        left: Math.max(6, Math.min(window.innerWidth - w - 6, r.left - 6)),
        width: w,
        height: h,
      });
    };
    measure();
    raf = window.requestAnimationFrame(measure);
    timer = window.setTimeout(measure, 380);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      window.cancelAnimationFrame(raf);
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, stepIndex, steps.length, onStepChange, onClose, onOpenSection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (stepIndex < steps.length - 1) onStepChange(stepIndex + 1);
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (stepIndex > 0) onStepChange(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepIndex, steps.length, onStepChange, onClose]);

  const isMobile = viewport.w <= 640;
  const tooltipWidth = Math.min(360, viewport.w - 24);
  const placement = useMemo(() => {
    if (!box || isMobile) return { below: true, left: 12, top: undefined as number | undefined, bottom: undefined as number | undefined };
    const spaceBelow = viewport.h - (box.top + box.height);
    const below = spaceBelow >= 220;
    const center = box.left + box.width / 2;
    const left = Math.max(12, Math.min(viewport.w - tooltipWidth - 12, center - tooltipWidth / 2));
    return {
      below,
      left,
      top: below ? box.top + box.height + 14 : undefined,
      bottom: below ? undefined : viewport.h - box.top + 14,
    };
  }, [box, isMobile, viewport, tooltipWidth]);

  if (!step) return null;

  return (
    <div className="mizan-tour-layer no-print" aria-live="polite">
      {box && (
        <>
          <div className="mizan-tour-backdrop" />
          <div
            className="mizan-tour-spotlight"
            style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
            aria-hidden="true"
          />
          {!isMobile && placement.below && (
            <span
              className="mizan-tour-arrow mizan-tour-arrow-up"
              style={{ top: box.top + box.height + 5, left: Math.max(20, Math.min(viewport.w - 20, box.left + box.width / 2)) }}
              aria-hidden="true"
            />
          )}
          {!isMobile && !placement.below && (
            <span
              className="mizan-tour-arrow mizan-tour-arrow-down"
              style={{ bottom: viewport.h - box.top + 5, left: Math.max(20, Math.min(viewport.w - 20, box.left + box.width / 2)) }}
              aria-hidden="true"
            />
          )}
        </>
      )}

      <div
        ref={dialogRef}
        className={`mizan-tour-card ${isMobile ? 'is-mobile' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mizan-tour-title"
        tabIndex={-1}
        style={isMobile ? undefined : { width: tooltipWidth, left: placement.left, top: placement.top, bottom: placement.bottom }}
      >
        <div className="mizan-tour-head">
          <Mascot state="analyzing" size={42} float={false} />
          <div className="mizan-tour-heading">
            <span className="mizan-tour-kicker">جولة ميزان · {stepIndex + 1} من {steps.length}</span>
            <h3 id="mizan-tour-title">{step.title}</h3>
          </div>
          <button type="button" className="icon-btn mizan-icon-btn" aria-label="إنهاء الجولة" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="mizan-tour-body">{step.body}</p>
        <div className="mizan-tour-progress" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s.id} className={i === stepIndex ? 'active' : i < stepIndex ? 'done' : ''} />
          ))}
        </div>
        <div className="mizan-tour-actions">
          {stepIndex > 0 ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onStepChange(stepIndex - 1)}>
              <ArrowRight size={15} /> السابق
            </button>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm mizan-skip" onClick={onClose}>تخطي الجولة</button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              if (stepIndex < steps.length - 1) onStepChange(stepIndex + 1);
              else onClose();
            }}
          >
            {stepIndex < steps.length - 1 ? 'التالي' : 'إنهاء'} <ArrowLeft size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
