import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Send, Sparkles, X } from 'lucide-react';
import Mascot, { type MascotState } from '../Mascot';
import MizanTour from './MizanTour';
import type { CheckReport } from '../../../shared/types';
import {
  buildQuickSuggestions,
  getSuggestionAnswer,
  type ReportBrief,
  type ReportSectionKey,
  type ReportSectionMeta,
  type TourStep,
} from '../../lib/reportCopy';

const TOUR_DONE_KEY = 'miyar_mizan_tour_v1';
const PROMPT_DISMISSED_KEY = 'miyar_mizan_prompt_v1';

interface Props {
  report: CheckReport;
  brief: ReportBrief;
  sections: ReportSectionMeta[];
  tourSteps: TourStep[];
  onOpenSection: (key: ReportSectionKey, options?: { scroll?: boolean; claimId?: string }) => void;
}

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1' || window.localStorage.getItem(key) === 'done' || window.localStorage.getItem(key) === 'dismissed';
  } catch {
    return false;
  }
}

function writeFlag(key: string, value = '1'): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* التخزين المحلي غير متاح؛ الجولة تعمل دون حفظ */
  }
}

export default function MizanAssistant({ report, brief, sections, tourSteps, onOpenSection }: Props) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string>('summary');
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [tourDone, setTourDone] = useState(false);
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const promptTimer = useRef<number | undefined>(undefined);

  const baseState = useMemo<MascotState>(() => {
    if (report.status === 'CHECK_FAILED' || report.status === 'CONFLICT_FOUND') return 'alert';
    if (report.status === 'SUPPORTED') return 'done';
    return 'welcome';
  }, [report.status]);

  // أول زيارة فقط: دعوة هادئة للجولة بدل فرضها على المستخدم
  useEffect(() => {
    const completed = readFlag(TOUR_DONE_KEY);
    const dismissed = readFlag(PROMPT_DISMISSED_KEY);
    setTourDone(completed);
    if (completed || dismissed) return;
    promptTimer.current = window.setTimeout(() => setShowPrompt(true), 850);
    return () => {
      if (promptTimer.current) window.clearTimeout(promptTimer.current);
    };
  }, [report.id]);

  // تتبع القسم الظاهر حاليًا لتقديم مساعدة سياقية
  useEffect(() => {
    let raf = 0;
    const compute = () => {
      const anchor = window.scrollY + 180;
      let current = sections[0]?.key || 'summary';
      for (const s of sections) {
        const el = document.getElementById(s.elementId);
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top <= anchor) current = s.key;
      }
      setActiveKey(current);
    };
    const onScroll = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [sections]);

  const currentSection = sections.find((s) => s.key === activeKey) || sections[0];

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setHovered(false);
    window.setTimeout(() => fabRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const startTour = useCallback(() => {
    setPanelOpen(false);
    setShowPrompt(false);
    setTourIndex(0);
  }, []);

  const finishTour = useCallback(() => {
    setTourIndex(null);
    setTourDone(true);
    writeFlag(TOUR_DONE_KEY, 'done');
  }, []);

  useEffect(() => {
    if (!panelOpen) return;
    const panel = panelRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel();
    };
    window.addEventListener('keydown', onKey);
    panel?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen, closePanel]);

  const dismissPrompt = () => {
    setShowPrompt(false);
    writeFlag(PROMPT_DISMISSED_KEY, 'dismissed');
  };

  const suggestions = useMemo(() => {
    const base = buildQuickSuggestions(report, brief);
    const withTour = base.some((s) => s.id === 'start_tour') ? base : [...base, { id: 'start_tour', label: 'جولة سريعة في التقرير' }];
    return withTour.slice(0, 6).map((s) => (
      s.id === 'start_tour' && tourDone ? { ...s, label: 'أعد الجولة السريعة' } : s
    ));
  }, [report, brief, tourDone]);

  const handleSuggestion = (id: string) => {
    setSelectedAction(id);
    if (id === 'start_tour') {
      startTour();
      return;
    }
    const top = brief.topContradictionClaim;
    if (id === 'explain_contradiction' && top) {
      onOpenSection('claims', { claimId: top.id });
    } else if (id === 'open_claims') {
      onOpenSection('claims');
    } else if (id === 'open_sources') {
      onOpenSection('sources');
    } else if (id === 'open_links') {
      onOpenSection('links');
    } else if (id === 'open_limits') {
      onOpenSection('limits');
    } else if (id === 'open_manual') {
      onOpenSection('manual');
    }
    setResponse(getSuggestionAnswer(id, report, brief));
  };

  const fabState: MascotState = tourIndex !== null ? 'analyzing' : panelOpen ? (baseState === 'alert' ? 'alert' : 'done') : hovered ? 'welcome' : baseState;
  const statusLine = brief.stats.checked > 0
    ? `في هذا التقرير ${brief.stats.supported + brief.stats.partial} مدعوم أو جزئي، و${brief.stats.contradictedTotal} يحتاج مراجعة، و${brief.stats.unresolvedTotal} غير محسوم.`
    : 'هذا التقرير لا يحتوي ادعاءات كافية للفحص.';

  return (
    <div className="mizan-root no-print">
      {showPrompt && !panelOpen && tourIndex === null && (
        <div className="mizan-prompt" role="status">
          <Mascot state="welcome" size={38} float={false} />
          <div className="mizan-prompt-copy">
            <strong>تحب أوريك أهم أقسام التقرير؟</strong>
            <span>جولة قصيرة توضح الخلاصة والادعاءات والمصادر.</span>
            <div className="mizan-prompt-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={startTour}>ابدأ الجولة</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={dismissPrompt}>لاحقًا</button>
            </div>
          </div>
          <button type="button" className="icon-btn mizan-icon-btn" aria-label="إغلاق الدعوة" onClick={dismissPrompt}>
            <X size={14} />
          </button>
        </div>
      )}

      {panelOpen && (
        <aside
          ref={panelRef}
          id="mizan-panel"
          className="mizan-panel"
          role="dialog"
          aria-modal="false"
          aria-labelledby="mizan-panel-title"
          tabIndex={-1}
        >
          <div className="mizan-panel-head">
            <Mascot state={fabState} size={44} float={false} />
            <div className="mizan-panel-title">
              <strong id="mizan-panel-title">ميزان</strong>
              <span>مساعد قراءة التقرير</span>
            </div>
            <button type="button" className="icon-btn mizan-icon-btn" aria-label="إغلاق مساعدة ميزان" onClick={closePanel}>
              <X size={16} />
            </button>
          </div>

          <div className="mizan-panel-body">
            <p className="mizan-greeting">
              أهلًا! أنا ميزان، أقدر أساعدك تفهم نتيجة الفحص وأوصلك للقسم المناسب. {statusLine}
            </p>

            <div className="mizan-context">
              <span className="mizan-context-label">أنت الآن عند: {currentSection?.label || 'التقرير'}</span>
              <p>{currentSection?.context || 'اختر سؤالًا أو قسمًا وأنا أوضح لك.'}</p>
            </div>

            {response && (
              <div className="mizan-response" role="status" aria-live="polite">
                <Sparkles size={15} aria-hidden="true" />
                <p>{response}</p>
              </div>
            )}

            <div className="mizan-suggestions" aria-label="اقتراحات ميزان">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`mizan-suggestion ${selectedAction === s.id ? 'is-selected' : ''}`}
                  onClick={() => handleSuggestion(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="mizan-panel-actions">
              <button type="button" className="mizan-text-btn" onClick={() => handleSuggestion('explain_result')}>
                اشرحلي النتيجة
              </button>
              {report.claims.length > 0 && (
                <button type="button" className="mizan-text-btn" onClick={() => onOpenSection('manual')}>
                  خطوات التحقق اليدوي
                </button>
              )}
              <button type="button" className="mizan-text-btn" onClick={startTour}>
                <RefreshCw size={13} /> {tourDone ? 'أعد الجولة' : 'ابدأ جولة'}
              </button>
            </div>
          </div>

          <div className="mizan-panel-foot">
            <Send size={12} aria-hidden="true" />
            <span>ميزان يشرح بيانات هذا التقرير فقط، ولا يجري فحصًا جديدًا ولا يستخدم نموذجًا خارجيًا.</span>
          </div>
        </aside>
      )}

      <button
        ref={fabRef}
        type="button"
        className={`mizan-fab ${panelOpen ? 'is-open' : ''} ${hovered ? 'is-awake' : ''} ${tourIndex !== null ? 'is-touring' : ''}`}
        aria-label={panelOpen ? 'إغلاق مساعدة ميزان' : 'افتح مساعدة ميزان'}
        aria-expanded={panelOpen}
        aria-controls="mizan-panel"
        onClick={() => {
          setShowPrompt(false);
          if (panelOpen) closePanel();
          else {
            setResponse(null);
            setSelectedAction(null);
            setPanelOpen(true);
          }
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
      >
        <Mascot state={fabState} size={64} float={false} />
      </button>

      {tourIndex !== null && (
        <MizanTour
          steps={tourSteps}
          stepIndex={tourIndex}
          onStepChange={setTourIndex}
          onClose={finishTour}
          onOpenSection={onOpenSection}
        />
      )}
    </div>
  );
}
