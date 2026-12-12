interface ProgressBarProps {
  /** Porcentaje 0..n (puede superar 100). */
  pct: number;
  label?: string;
}

/** Semáforo: esmeralda < 80%, ámbar 80–100%, coral > 100%. */
export function progressBarColor(pct: number): string {
  if (pct > 100) return 'bg-rose-500';
  if (pct >= 80) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export default function ProgressBar({ pct, label }: ProgressBarProps) {
  const safe = Number.isFinite(pct) ? Math.max(0, pct) : 0;
  const width = Math.min(100, safe);
  return (
    <div
      className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(100, safe))}
      aria-label={label}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${progressBarColor(safe)}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}
