interface RingProgressProps {
  pct: number;
  size?: number;
  stroke?: number;
  /** Clases de color del trazo de progreso (text-*). */
  colorClass?: string;
  label?: string;
}

export default function RingProgress({
  pct,
  size = 140,
  stroke = 12,
  colorClass = 'text-emerald-500',
  label,
}: RingProgressProps) {
  const safe = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - safe / 100);

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safe)}
      aria-label={label}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-slate-200 dark:stroke-slate-700"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          stroke="currentColor"
          className={`${colorClass} transition-[stroke-dashoffset] duration-500`}
        />
      </svg>
      <span className="absolute text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {Math.round(safe)}%
      </span>
    </div>
  );
}
