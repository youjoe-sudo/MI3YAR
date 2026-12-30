// مِعيار — ميزان: شخصية المنصة الهادئة. مستوحاة من فكرة الميزان والتحقق والاستكشاف.
// أربع حالات: ترحيب، تحليل، تنبيه، اكتمال. الحركات خفيفة وتحترم إعدادات تقليل الحركة.

export type MascotState = 'welcome' | 'analyzing' | 'alert' | 'done';

interface Props {
  state?: MascotState;
  size?: number;
  float?: boolean;
  label?: string;
  className?: string;
}

export default function Mascot({ state = 'welcome', size = 72, float = true, label, className = '' }: Props) {
  return (
    <span
      className={`mascot mascot-mizan mascot-${state} ${className}`.trim()}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label || 'ميزان، مساعد مِعيار'}
    >
      <svg viewBox="0 0 160 160" fill="none" xmlns="http://www.w3.org/2000/svg">
        <ellipse cx="80" cy="149" rx="37" ry="5" fill="var(--mizan-ink, #1e2420)" opacity="0.13" />
        <g className={float ? 'mascot-float' : undefined}>
          {/* كفة التوازن العلوية: تاج الشخصية ورمز فكرة الميزان */}
          <g className="mascot-beam">
            <path d="M34 39C54 25 106 25 126 39" stroke="var(--mizan-copper, #b96d35)" strokeWidth="3" strokeLinecap="round" />
            <path d="M34 39l-7 9M126 39l7 9" stroke="var(--mizan-copper, #b96d35)" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M19 52c3-5 8-5 11 0-1 5-4 7-5.5 8-1.5-1-4.5-3-5.5-8z" fill="var(--mizan-copper-soft, #f6e8da)" stroke="var(--mizan-copper, #b96d35)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M130 52c3-5 8-5 11 0-1 5-4 7-5.5 8-1.5-1-4.5-3-5.5-8z" fill="var(--mizan-copper-soft, #f6e8da)" stroke="var(--mizan-copper, #b96d35)" strokeWidth="2" strokeLinejoin="round" />
            <circle cx="80" cy="29" r="5.5" fill="var(--mizan-copper, #b96d35)" stroke="var(--mizan-face, #fffdf8)" strokeWidth="2" />
            <path d="M80 23v-6" stroke="var(--mizan-copper, #b96d35)" strokeWidth="2.4" strokeLinecap="round" />
          </g>

          <g className="mascot-breathe">
            {/* أجنحة/أذنان صغيرتان تعطيان silhouette مميزًا */}
            <path d="M44 78C29 75 22 86 25 98c10 2 18-4 22-12" fill="var(--mizan-body-deep, #164034)" />
            <path d="M116 78c15-3 22 8 19 20-10 2-18-4-22-12" fill="var(--mizan-body-deep, #164034)" />

            {/* الجسم: بذرة/درع متوازن */}
            <path
              d="M80 42c24 0 42 18 43 46 1 28-14 47-43 47S37 116 37 88c0-28 19-46 43-46z"
              fill="var(--mizan-body, #1f5747)"
            />
            <path d="M80 47c18 0 33 12 37 33-15-11-25-14-37-14s-22 3-37 14c4-21 19-33 37-33z" fill="var(--mizan-face, #fffdf8)" opacity="0.08" />
            <path d="M63 49c-11 7-18 20-20 37" stroke="var(--mizan-face, #fffdf8)" strokeWidth="2.4" strokeLinecap="round" opacity="0.25" />

            {/* قناع الوجه */}
            <path
              d="M48 80c0-14 14-23 32-23s32 9 32 23c0 20-13 35-32 35S48 100 48 80z"
              fill="var(--mizan-face, #fffdf8)"
            />
            <ellipse cx="56" cy="97" rx="6" ry="3.4" fill="var(--mizan-copper, #b96d35)" opacity="0.16" />
            <ellipse cx="104" cy="97" rx="6" ry="3.4" fill="var(--mizan-copper, #b96d35)" opacity="0.16" />

            {/* العيون مع رمشة هادئة */}
            <g className="mascot-eyes">
              {state === 'done' ? (
                <>
                  <path d="M57 84c3-3 7-3 10 0M93 84c3-3 7-3 10 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="3" strokeLinecap="round" />
                </>
              ) : (
                <>
                  <ellipse cx="62" cy="84" rx="4.8" ry="5.8" fill="var(--mizan-ink, #1e2420)" />
                  <ellipse cx="98" cy="84" rx="4.8" ry="5.8" fill="var(--mizan-ink, #1e2420)" />
                  <circle cx="63.6" cy="82" r="1.7" fill="var(--mizan-face, #fffdf8)" />
                  <circle cx="99.6" cy="82" r="1.7" fill="var(--mizan-face, #fffdf8)" />
                </>
              )}
            </g>

            {/* الحواجب والتعبير */}
            {state === 'alert' ? (
              <path d="M54 74l11 3M106 74l-11 3" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.6" strokeLinecap="round" />
            ) : state === 'analyzing' ? (
              <path d="M55 74c4-2 8-2 11 0M94 74c3-2 7-2 11 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.3" strokeLinecap="round" />
            ) : (
              <path d="M55 75c3-1.5 7-1.5 10 0M95 75c3-1.5 7-1.5 10 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.1" strokeLinecap="round" opacity="0.7" />
            )}

            {/* الفم */}
            {state === 'alert' ? (
              <path d="M72 101c5-2 11-2 16 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.6" strokeLinecap="round" />
            ) : state === 'done' ? (
              <path d="M68 98c5 7 19 7 24 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.8" strokeLinecap="round" />
            ) : (
              <path d="M71 99c4 4 14 4 18 0" stroke="var(--mizan-ink, #1e2420)" strokeWidth="2.6" strokeLinecap="round" />
            )}

            {/* شارة صغيرة على الصدر */}
            <path d="M80 118l4 4-4 4-4-4 4-4z" fill="var(--mizan-copper, #b96d35)" opacity="0.9" />

            {/* الذراع: تلوّح في الترحيب، وتمسك عدسة صغيرة عند التحليل */}
            <g className="mascot-arm">
              <path d="M119 107c9 0 15-5 17-12" stroke="var(--mizan-body-deep, #164034)" strokeWidth="4.6" strokeLinecap="round" />
              <circle cx="138" cy="93" r="4.2" fill="var(--mizan-copper, #b96d35)" />
            </g>
            <path d="M42 106c-7 2-11 7-12 13" stroke="var(--mizan-body-deep, #164034)" strokeWidth="4.6" strokeLinecap="round" />

            {/* عدسة التحليل فوق الوجه */}
            {state === 'analyzing' && (
              <g className="mascot-lens">
                <circle cx="80" cy="84" r="34" stroke="var(--mizan-copper, #b96d35)" strokeWidth="3" strokeDasharray="7 6" fill="var(--mizan-copper, #b96d35)" fillOpacity="0.06" />
                <path d="M106 110l13 13" stroke="var(--mizan-copper, #b96d35)" strokeWidth="4.4" strokeLinecap="round" />
              </g>
            )}
          </g>

          {/* شارات الحالة */}
          {state === 'alert' && (
            <g className="mascot-mark">
              <circle cx="128" cy="44" r="14" fill="var(--mizan-danger-soft, #f6e1e1)" stroke="var(--mizan-danger, #a33b3e)" strokeWidth="2.4" />
              <path d="M128 37v8" stroke="var(--mizan-danger, #a33b3e)" strokeWidth="3" strokeLinecap="round" />
              <circle cx="128" cy="50" r="1.8" fill="var(--mizan-danger, #a33b3e)" />
            </g>
          )}
          {state === 'done' && (
            <g className="mascot-mark">
              <circle cx="128" cy="44" r="14" fill="var(--mizan-ok-soft, #dcefe5)" stroke="var(--mizan-ok, #1f6b4f)" strokeWidth="2.4" />
              <path d="M121 44l5 5 9-10" stroke="var(--mizan-ok, #1f6b4f)" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )}
          {state === 'welcome' && (
            <g className="mascot-sparkles" opacity="0.95">
              <path d="M126 34l3-6M133 47h6M116 28l-1-6" stroke="var(--mizan-copper, #b96d35)" strokeWidth="2.4" strokeLinecap="round" />
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}
