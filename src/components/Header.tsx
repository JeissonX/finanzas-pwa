import { WifiOff, RefreshCw, Sun, Moon, CheckCircle2, RotateCw, Eye, EyeOff } from 'lucide-react';
import type { TabNavegacion } from '../types/finance';
import { getCycleLabel } from '../utils/format';
import { usePrivacy } from '../context/PrivacyContext';

interface HeaderProps {
  tema: 'dark' | 'light';
  onTemaToggle: () => void;
  online: boolean;
  sincronizando: boolean;
  queueCount: number;
  tabActiva?: TabNavegacion;
  onForceRefresh?: () => void | Promise<void>;
  isRefreshing?: boolean;
}

const ICON_BTN = `
  p-2 rounded-xl flex-shrink-0
  text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100
  bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800
  border border-slate-200/90 dark:border-slate-700
  shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-50
`;

export default function Header({
  tema,
  onTemaToggle,
  online,
  sincronizando,
  queueCount,
  onForceRefresh,
  isRefreshing,
}: HeaderProps) {
  const cicloLabel = getCycleLabel();
  const { hidden, togglePrivacy } = usePrivacy();

  return (
    <header className="
      sticky top-0 z-30
      bg-white/95 dark:bg-[#131B2E]/95 backdrop-blur-md
      border-b border-slate-200/80 dark:border-slate-800
      px-4 py-2.5
      flex items-center justify-between gap-2
    ">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl flex-shrink-0 bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
          <span className="text-base leading-none" aria-hidden="true">💸</span>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">Finanzas</span>
            {online ? (
              sincronizando ? (
                <RefreshCw size={12} className="text-amber-500 animate-spin flex-shrink-0" aria-label="Sincronizando" />
              ) : (
                <CheckCircle2 size={12} className="text-emerald-500 flex-shrink-0" aria-label="En línea" />
              )
            ) : (
              <WifiOff size={12} className="text-rose-500 flex-shrink-0" aria-label="Sin conexión" />
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate font-medium tabular-nums">
            {queueCount > 0
              ? `${queueCount} pendiente${queueCount > 1 ? 's' : ''}`
              : `Corte 25 · ${cicloLabel}`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <button
          type="button"
          onClick={togglePrivacy}
          className={ICON_BTN}
          aria-pressed={hidden}
          aria-label={hidden ? 'Mostrar montos' : 'Ocultar montos'}
        >
          {hidden ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>

        <button
          type="button"
          onClick={onForceRefresh}
          disabled={isRefreshing}
          className={ICON_BTN}
          title="Forzar sincronización limpia"
          aria-label="Forzar sincronización limpia"
        >
          <RotateCw size={15} className={isRefreshing ? 'animate-spin text-amber-500' : ''} />
        </button>

        <button
          type="button"
          onClick={onTemaToggle}
          className={ICON_BTN}
          aria-label={tema === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'}
        >
          {tema === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
