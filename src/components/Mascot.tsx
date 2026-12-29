// مِعيار — شخصية المنصة: ورقة فحص صغيرة تحمل عدسة. أربع حالات: ترحيب، تحليل، تنبيه، اكتمال.

export type MascotState = 'welcome' | 'analyzing' | 'alert' | 'done';

interface Props {
  state?: MascotState;
  size?: number;
  float?: boolean;
  label?: string;
}

export default function Mascot({ state = 'welcome', size = 72, float = true, label }: Props) {
  return (
    <span
      className={`mascot mascot-${state}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label || 'شخصية مِعيار'}
    >
      <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
        <g className={float ? 'mascot-float' : undefined}>
          {/* ظل */}
          <ellipse cx="60" cy="112" rx="26" ry="3.5" fill="var(--ink)" opacity="0.12" />

          {/* الجسم: ورقة بإطار */}
          <path
            d="M35 22h38l14 14v50c0 5-4 9-9 9H35c-5 0-9-4-9-9V31c0-5 4-9 9-9z"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <path d="M73 22v14h14" stroke="var(--primary)" strokeWidth="3.2" strokeLinejoin="round" fill="var(--primary-soft)" />

          {/* أسطر داخل الورقة */}
          <path d="M38 82h26M38 90h16" stroke="var(--border-strong)" strokeWidth="2.6" strokeLinecap="round" />

          {/* الوجه */}
          <g className="mascot-face">
            <circle cx="48" cy="54" r="4.6" fill="var(--ink)" />
            <circle cx="66" cy="54" r="4.6" fill="var(--ink)" />
            <circle cx="49.5" cy="52.5" r="1.5" fill="var(--surface)" />
            <circle cx="67.5" cy="52.5" r="1.5" fill="var(--surface)" />
            {state === 'alert' ? (
              <path d="M42 45l9 3M72 45l-9 3" stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" />
            ) : state === 'done' ? (
              <>
                <path d="M42 50c2-3 6-3 8 0M64 50c2-3 6-3 8 0" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M50 65c3 4 12 4 15 0" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round" />
              </>
            ) : (
              <>
                <path d="M44 42c2-2 5-2 7 0M63 42c2-2 5-2 7 0" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M51 64c3 3 12 3 15 0" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round" />
              </>
            )}
          </g>

          {/* اليد: تلوّح في الترحيب */}
          <g className="mascot-arm">
            <path d="M87 76c7-1 12-6 14-12" stroke="var(--primary)" strokeWidth="3.4" strokeLinecap="round" />
            <circle cx="102" cy="62" r="4.4" fill="var(--primary)" />
          </g>
          <path d="M33 78c-5 0-9 3-10 8" stroke="var(--primary)" strokeWidth="3.4" strokeLinecap="round" />

          {/* العدسة: تظهر أثناء التحليل */}
          {state === 'analyzing' && (
            <g className="mascot-lens">
              <circle cx="60" cy="56" r="27" stroke="var(--accent)" strokeWidth="3.4" strokeDasharray="7 5" fill="var(--accent)" fillOpacity="0.08" />
              <path d="M80 76l11 11" stroke="var(--accent)" strokeWidth="4.4" strokeLinecap="round" />
            </g>
          )}

          {/* شارة الحالة: تنبيه أو اكتمال */}
          {state === 'alert' && (
            <g className="mascot-mark">
              <circle cx="94" cy="30" r="13" fill="var(--danger-soft)" stroke="var(--danger)" strokeWidth="2.6" />
              <path d="M94 23v9" stroke="var(--danger)" strokeWidth="3.2" strokeLinecap="round" />
              <circle cx="94" cy="37" r="1.9" fill="var(--danger)" />
            </g>
          )}
          {state === 'done' && (
            <g className="mascot-mark">
              <circle cx="94" cy="30" r="13" fill="var(--ok-soft)" stroke="var(--ok)" strokeWidth="2.6" />
              <path d="M88 30l4 4 8-9" stroke="var(--ok)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )}
          {state === 'welcome' && (
            <g opacity="0.9">
              <path d="M98 24l3-6M104 34h6M90 20l-1-6" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}
