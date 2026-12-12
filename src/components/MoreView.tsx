import { useState } from 'react';
import {
  TrendingUp,
  Handshake,
  CalendarClock,
  Download,
  LogOut,
  ChevronRight,
  Moon,
  Eye,
  type LucideIcon,
} from 'lucide-react';
import AppCard from './ui/AppCard';
import { usePrivacy } from '../context/PrivacyContext';
import { supabase } from '../services/supabase';
import { exportTransactionsToCSV } from '../utils/exportCsv';
import { createDefaultPeriodFilter, filterTransactionsByPeriod } from '../utils/periodFilter';
import { getCycleLabel, haptic } from '../utils/format';
import type { TabNavegacion, Transaccion } from '../types/finance';
import type { CarterasFocus } from './HomeView';

interface MoreViewProps {
  transacciones: Transaccion[];
  tema: 'dark' | 'light';
  onTemaToggle: () => void;
  onNavigate: (tab: TabNavegacion, focus?: CarterasFocus) => void;
}

function Row({
  Icon,
  title,
  subtitle,
  onClick,
  tone = 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400',
}: {
  Icon: LucideIcon;
  title: string;
  subtitle: string;
  onClick: () => void;
  tone?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic();
        onClick();
      }}
      className="w-full flex items-center gap-3 p-3.5 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
    >
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${tone}`}>
        <Icon size={18} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</p>
        <p className="text-xs text-slate-600 dark:text-slate-400">{subtitle}</p>
      </div>
      <ChevronRight size={16} className="text-slate-400 flex-shrink-0" />
    </button>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        haptic();
        onChange();
      }}
      className={`relative w-11 h-6 rounded-full flex-shrink-0 transition-colors cursor-pointer ${
        checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export default function MoreView({ transacciones, tema, onTemaToggle, onNavigate }: MoreViewProps) {
  const { hidden, togglePrivacy } = usePrivacy();
  const [msg, setMsg] = useState<string | null>(null);

  const handleExport = () => {
    const delCiclo = filterTransactionsByPeriod(transacciones, createDefaultPeriodFilter());
    if (delCiclo.length === 0) {
      setMsg('No hay movimientos del ciclo para exportar.');
      return;
    }
    exportTransactionsToCSV(delCiclo, getCycleLabel());
    setMsg(`Se exportaron ${delCiclo.length} movimientos del ciclo.`);
  };

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Error al cerrar sesión:', err);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 pb-28 max-w-lg mx-auto w-full">
      <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Más</h1>

      <AppCard className="overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
        <Row
          Icon={TrendingUp}
          title="Analíticas"
          subtitle="Tendencias, patrimonio y runway"
          onClick={() => onNavigate('analiticas')}
        />
        <Row
          Icon={Handshake}
          title="Préstamos"
          subtitle="Préstamos por cobrar (en Carteras)"
          onClick={() => onNavigate('carteras', 'prestamos')}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
        />
        <Row
          Icon={CalendarClock}
          title="Gastos Programados"
          subtitle="Débitos recurrentes (en Carteras)"
          onClick={() => onNavigate('carteras', 'programados')}
          tone="bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"
        />
        <Row
          Icon={Download}
          title="Exportar CSV"
          subtitle="Movimientos del ciclo activo"
          onClick={handleExport}
          tone="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        />
      </AppCard>

      {msg && (
        <p className="text-xs font-medium text-slate-600 dark:text-slate-400 px-1" role="status">
          {msg}
        </p>
      )}

      <AppCard className="overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
        <div className="px-3.5 pt-3 pb-1">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Apariencia y privacidad
          </h2>
        </div>
        <div className="flex items-center gap-3 p-3.5">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400">
            <Moon size={18} />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Modo oscuro</p>
          </div>
          <Switch checked={tema === 'dark'} onChange={onTemaToggle} label="Modo oscuro" />
        </div>
        <div className="flex items-center gap-3 p-3.5">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-pink-50 text-pink-600 dark:bg-pink-950/40 dark:text-pink-400">
            <Eye size={18} />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ocultar montos</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">Modo privacidad</p>
          </div>
          <Switch checked={hidden} onChange={togglePrivacy} label="Ocultar montos" />
        </div>
      </AppCard>

      <button
        type="button"
        onClick={handleSignOut}
        className="mt-2 flex items-center justify-center gap-2 py-3 text-sm font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
      >
        <LogOut size={16} />
        Cerrar sesión
      </button>
    </div>
  );
}
