import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import AppCard from './ui/AppCard';
import CategoryIconBadge from './ui/CategoryIconBadge';
import ProgressBar from './ui/ProgressBar';
import { usePrivacy } from '../context/PrivacyContext';
import { computeHomeMetrics, type PresupuestoMacroResumen } from '../utils/homeMetrics';
import { haptic } from '../utils/format';
import type {
  CatalogoItem,
  GastoRecurrente,
  GastoRecurrenteOmitido,
  PresupuestoItem,
  TabNavegacion,
  Transaccion,
} from '../types/finance';

export type CarterasFocus = 'programados' | 'prestamos';

interface HomeViewProps {
  transacciones: Transaccion[];
  presupuestos: PresupuestoItem[];
  gastosRecurrentes: GastoRecurrente[];
  gastosRecurrentesOmitidos?: GastoRecurrenteOmitido[];
  catalogo: CatalogoItem[];
  cicloActivo: string;
  onNavigate: (tab: TabNavegacion, focus?: CarterasFocus) => void;
}

function SectionHeader({
  title,
  right,
  onClick,
  rightLabel,
}: {
  title: string;
  right?: string;
  onClick?: () => void;
  rightLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between mb-2">
      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
      {onClick ? (
        <button
          type="button"
          onClick={() => {
            haptic();
            onClick();
          }}
          className="flex items-center gap-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
          aria-label={rightLabel ?? right}
        >
          {right}
          <ChevronRight size={14} />
        </button>
      ) : (
        right && <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">{right}</span>
      )}
    </div>
  );
}

function BudgetRow({
  macro,
  data,
  showIcon,
  maskCOP,
}: {
  macro: string;
  data: PresupuestoMacroResumen;
  showIcon: boolean;
  maskCOP: (n: number) => string;
}) {
  const hasBudget = data.presupuesto > 0;
  const excedido = hasBudget && data.restante < 0;
  return (
    <div className="flex items-start gap-3">
      {showIcon && <CategoryIconBadge macro={macro} />}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{macro}</span>
          {hasBudget && (
            <span className="text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
              {Math.round(data.pct)}%
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
          {maskCOP(data.gastado)}
          {hasBudget ? ` de ${maskCOP(data.presupuesto)}` : ' · sin presupuesto'}
        </p>
        {hasBudget && (
          <>
            <div className="mt-1.5">
              <ProgressBar pct={data.pct} label={`${macro}: ${Math.round(data.pct)}% del presupuesto`} />
            </div>
            <p
              className={`text-[11px] mt-1 font-medium tabular-nums ${
                excedido ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {excedido ? `Excedido ${maskCOP(Math.abs(data.restante))}` : `Quedan ${maskCOP(data.restante)}`}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function HomeView({
  transacciones,
  presupuestos,
  gastosRecurrentes,
  gastosRecurrentesOmitidos,
  catalogo,
  cicloActivo,
  onNavigate,
}: HomeViewProps) {
  const { maskCOP } = usePrivacy();

  const m = useMemo(
    () =>
      computeHomeMetrics({
        transacciones,
        presupuestos,
        gastosRecurrentes,
        gastosRecurrentesOmitidos,
        catalogo,
        cicloActivo,
      }),
    [transacciones, presupuestos, gastosRecurrentes, gastosRecurrentesOmitidos, catalogo, cicloActivo],
  );

  // Día seleccionado en la gráfica interactiva "Últimos 7 días" (por defecto: Hoy)
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const selectedDay =
    m.ultimos7Dias.find(d => d.dateStr === selectedDateStr) ??
    m.ultimos7Dias[m.ultimos7Dias.length - 1];

  const maxBar = Math.max(1, m.max7);

  return (
    <div className="flex flex-col gap-4 p-4 pb-28 max-w-lg mx-auto w-full">
      {/* Héroe del ciclo */}
      <section
        className="rounded-3xl p-5 shadow-md text-white bg-gradient-to-br from-blue-600 to-indigo-600"
        aria-label="Gasto del ciclo activo"
      >
        <p className="text-xs font-medium text-blue-50">
          Gastado en el ciclo · {m.rangoLabel}
        </p>
        <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight">{maskCOP(m.gastadoCiclo)}</p>
        <p className="mt-1 text-xs text-blue-50 tabular-nums">
          {m.cantidadGastosCiclo} {m.cantidadGastosCiclo === 1 ? 'gasto' : 'gastos'}
        </p>
        <div className="mt-4 pt-4 border-t border-white/20 grid grid-cols-2 gap-3">
          <div>
            <p className="text-[11px] text-blue-50">Proyección (con fijos)</p>
            <p className="text-base font-bold tabular-nums">{maskCOP(m.proyeccion)}</p>
          </div>
          <div>
            <p className="text-[11px] text-blue-50">Fijos por venir</p>
            <p className="text-base font-bold tabular-nums">{maskCOP(m.fijosPorVenir)}</p>
          </div>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        {[
          { label: 'Hoy', value: m.gastoHoy },
          { label: 'Esta semana', value: m.gastoSemana },
          { label: 'Prom. diario', value: m.promedioDiario },
        ].map(k => (
          <AppCard key={k.label} className="p-3">
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{k.label}</p>
            <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 break-words">
              {maskCOP(k.value)}
            </p>
          </AppCard>
        ))}
      </div>

      {/* Presupuestos */}
      <AppCard className="p-4">
        <SectionHeader title="Presupuestos" right="Ver todos" onClick={() => onNavigate('presupuestos')} />
        <div className="flex flex-col gap-4">
          {m.topPresupuestos.map(p => (
            <BudgetRow key={p.macro} macro={p.macro} data={p} showIcon maskCOP={maskCOP} />
          ))}
          {m.topPresupuestos.length === 0 && (
            <p className="text-xs text-slate-600 dark:text-slate-400">Aún no hay gastos en este ciclo.</p>
          )}
          <div className={m.topPresupuestos.length > 0 ? 'pt-3 border-t border-slate-100 dark:border-slate-800' : ''}>
            <BudgetRow macro="Todo el ciclo" data={m.presupuestoCiclo} showIcon={false} maskCOP={maskCOP} />
          </div>
        </div>
      </AppCard>

      {/* Últimos 7 días (Interactivo) */}
      <AppCard className="p-4">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Últimos 7 días</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
              Top: {m.topMacro7 ?? 'sin gastos'}
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-600 dark:text-slate-400 tabular-nums flex-shrink-0">
            <p>máx {maskCOP(m.max7)}</p>
          </div>
        </div>

        {/* Pastilla del día seleccionado */}
        {selectedDay && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-bold text-blue-900 dark:text-blue-200">
                {selectedDay.fechaCorta}
              </span>
              <span className="text-[11px] text-blue-700/80 dark:text-blue-300/80 ml-2">
                {selectedDay.cantidadGastos === 0
                  ? 'Sin gastos'
                  : `${selectedDay.cantidadGastos} ${selectedDay.cantidadGastos === 1 ? 'gasto' : 'gastos'}`}
              </span>
            </div>
            <span className="text-sm font-bold tabular-nums text-blue-700 dark:text-blue-300 flex-shrink-0">
              {maskCOP(selectedDay.total)}
            </span>
          </div>
        )}

        {/* Columnas táctiles */}
        <div
          className="grid grid-cols-7 gap-1.5 items-end"
          role="group"
          aria-label="Gasto diario de los últimos 7 días"
        >
          {m.ultimos7Dias.map(d => {
            const isSelected = selectedDay?.dateStr === d.dateStr;
            const h = d.total > 0 ? Math.max(8, Math.round((d.total / maxBar) * 100)) : 4;
            return (
              <button
                key={d.dateStr}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${d.fechaCorta}: ${maskCOP(d.total)}`}
                onClick={() => {
                  haptic();
                  setSelectedDateStr(d.dateStr);
                }}
                className="flex flex-col items-center justify-end gap-1.5 min-h-[112px] pt-1 rounded-xl cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div className="w-full h-24 flex items-end">
                  <div
                    className={`w-full rounded-lg transition-colors duration-150 ${
                      isSelected
                        ? 'bg-blue-600 shadow-sm'
                        : d.esHoy
                          ? 'bg-blue-200 dark:bg-blue-900/70'
                          : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                    style={{ height: `${h}%` }}
                  />
                </div>
                <span
                  className={`text-[10px] leading-none ${
                    isSelected
                      ? 'font-bold text-blue-700 dark:text-blue-400'
                      : 'font-semibold text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {d.label}
                </span>
              </button>
            );
          })}
        </div>
      </AppCard>
    </div>
  );
}
