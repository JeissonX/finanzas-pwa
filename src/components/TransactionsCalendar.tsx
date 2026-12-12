import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CalendarClock,
  Pencil,
  Trash2,
  Ban,
  RotateCcw,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type {
  GastoRecurrente,
  GastoRecurrenteOmitido,
  Transaccion,
} from '../types/finance';
import {
  getBogotaDateParts,
  getDaysInBogotaMonth,
  haptic,
} from '../utils/format';
import { getTodayBogotaStr, toBogotaDateStr } from '../utils/periodFilter';
import {
  omitirGastoRecurrenteCiclo,
  restaurarGastoRecurrenteCiclo,
} from '../services/api';
import { usePrivacy } from '../context/PrivacyContext';
import AppCard from './ui/AppCard';
import CategoryIconBadge from './ui/CategoryIconBadge';

interface TransactionsCalendarProps {
  transacciones: Transaccion[];
  gastosRecurrentes: GastoRecurrente[];
  gastosRecurrentesOmitidos: GastoRecurrenteOmitido[];
  onEdit: (tx: Transaccion) => void;
  onDelete: (tx: Transaccion) => void;
  onFeedback: (msg: string) => void;
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const pad = (n: number) => String(n).padStart(2, '0');

function formatCompactCOP(amount: number, hidden: boolean): string {
  if (hidden) return '••';
  const n = Math.trunc(Math.abs(amount));
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `$${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 1_000) {
    return `$${Math.round(n / 1_000)}k`;
  }
  return `$${n}`;
}

function getCycleByOffset(offset: number) {
  const { year, month, day } = getBogotaDateParts();
  let baseYear = year;
  let baseMonth = day >= 25 ? month : month - 1;
  if (baseMonth < 1) {
    baseMonth = 12;
    baseYear -= 1;
  }

  const totalStartMonths = baseYear * 12 + (baseMonth - 1) + offset;
  const startYear = Math.floor(totalStartMonths / 12);
  const startMonth = (totalStartMonths % 12) + 1;

  const totalEndMonths = totalStartMonths + 1;
  const endYear = Math.floor(totalEndMonths / 12);
  const endMonth = (totalEndMonths % 12) + 1;

  const cicloId = `${startYear}-${pad(startMonth)}`;
  const label = `25 ${SHORT_MONTHS[startMonth - 1]} – 24 ${SHORT_MONTHS[endMonth - 1]} ${endYear}`;

  const days: { dateStr: string; day: number; month: number; monthTag?: string }[] = [];
  const startMax = getDaysInBogotaMonth(startYear, startMonth);
  for (let d = 25; d <= startMax; d++) {
    days.push({
      dateStr: `${startYear}-${pad(startMonth)}-${pad(d)}`,
      day: d,
      month: startMonth,
      monthTag: d === 25 ? SHORT_MONTHS[startMonth - 1] : undefined,
    });
  }
  for (let d = 1; d <= 24; d++) {
    days.push({
      dateStr: `${endYear}-${pad(endMonth)}-${pad(d)}`,
      day: d,
      month: endMonth,
      monthTag: d === 1 ? SHORT_MONTHS[endMonth - 1] : undefined,
    });
  }

  // Alineación Lunes=0 .. Domingo=6
  const firstDowUtc = new Date(Date.UTC(startYear, startMonth - 1, 25)).getUTCDay();
  const leadingEmpty = (firstDowUtc + 6) % 7;

  return {
    cicloId,
    label,
    startYear,
    startMonth,
    endYear,
    endMonth,
    desde: days[0].dateStr,
    hasta: days[days.length - 1].dateStr,
    days,
    leadingEmpty,
  };
}

function getRecurrentDateInCycle(
  diaPago: number,
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number,
): string {
  const safeDia = Math.max(1, Math.min(31, Math.trunc(Number(diaPago) || 1)));
  if (safeDia >= 25) {
    const eff = Math.min(safeDia, getDaysInBogotaMonth(startYear, startMonth));
    return `${startYear}-${pad(startMonth)}-${pad(eff)}`;
  }
  const eff = Math.min(safeDia, getDaysInBogotaMonth(endYear, endMonth));
  return `${endYear}-${pad(endMonth)}-${pad(eff)}`;
}

export default function TransactionsCalendar({
  transacciones,
  gastosRecurrentes,
  gastosRecurrentesOmitidos,
  onEdit,
  onDelete,
  onFeedback,
}: TransactionsCalendarProps) {
  const { hidden, maskCOP } = usePrivacy();
  const todayStr = getTodayBogotaStr();
  const [cycleOffset, setCycleOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [busyId, setBusyId] = useState<string | null>(null);

  const cycle = useMemo(() => getCycleByOffset(cycleOffset), [cycleOffset]);

  // Si la fecha seleccionada queda fuera del ciclo al cambiar de mes, seleccionar hoy (si está) o el día 25
  const effectiveSelected =
    selectedDate >= cycle.desde && selectedDate <= cycle.hasta
      ? selectedDate
      : todayStr >= cycle.desde && todayStr <= cycle.hasta
        ? todayStr
        : cycle.desde;

  const omitidosSet = useMemo(
    () => new Set(gastosRecurrentesOmitidos.map(o => `${o.recurrente_id}|${o.ciclo}`)),
    [gastosRecurrentesOmitidos],
  );

  // Agrupar transacciones por fecha YYYY-MM-DD dentro del ciclo
  const { txsByDate, gastosByDate, totalCiclo, diasConGastos } = useMemo(() => {
    const byDate = new Map<string, Transaccion[]>();
    const gastoMap = new Map<string, number>();
    let total = 0;

    for (const tx of transacciones) {
      const d = toBogotaDateStr(tx.fecha);
      if (!d || d < cycle.desde || d > cycle.hasta) continue;
      const list = byDate.get(d) || [];
      list.push(tx);
      byDate.set(d, list);

      if (tx.tipo === 'GASTO') {
        const m = Math.trunc(Number(tx.monto) || 0);
        gastoMap.set(d, (gastoMap.get(d) || 0) + m);
        total += m;
      }
    }

    return {
      txsByDate: byDate,
      gastosByDate: gastoMap,
      totalCiclo: total,
      diasConGastos: gastoMap.size,
    };
  }, [transacciones, cycle.desde, cycle.hasta]);

  // Agrupar gastos recurrentes activos por fecha efectiva en este ciclo
  const recByDate = useMemo(() => {
    const map = new Map<string, GastoRecurrente[]>();
    for (const r of gastosRecurrentes) {
      if (!r.activo) continue;
      const d = getRecurrentDateInCycle(
        r.diaPago,
        cycle.startYear,
        cycle.startMonth,
        cycle.endYear,
        cycle.endMonth,
      );
      const list = map.get(d) || [];
      list.push(r);
      map.set(d, list);
    }
    return map;
  }, [gastosRecurrentes, cycle.startYear, cycle.startMonth, cycle.endYear, cycle.endMonth]);

  const selectedTxs = txsByDate.get(effectiveSelected) || [];
  const selectedRecs = recByDate.get(effectiveSelected) || [];

  const handleToggleOmitir = async (r: GastoRecurrente, isOmitido: boolean) => {
    haptic(35);
    setBusyId(r.id);
    try {
      if (isOmitido) {
        await restaurarGastoRecurrenteCiclo(r.id, cycle.cicloId);
        onFeedback(`"${r.nombre}" restaurado para este ciclo.`);
      } else {
        await omitirGastoRecurrenteCiclo(r.id, cycle.cicloId);
        onFeedback(`"${r.nombre}" omitido para el ciclo ${cycle.cicloId}.`);
      }
    } catch (err: any) {
      onFeedback(err?.message || 'No se pudo actualizar el estado del gasto programado.');
    } finally {
      setBusyId(null);
    }
  };

  const selectedLabel = useMemo(() => {
    const [, m, d] = effectiveSelected.split('-').map(Number);
    const base = `${d} ${SHORT_MONTHS[(m || 1) - 1]}`;
    return effectiveSelected === todayStr ? `${base} · Hoy` : base;
  }, [effectiveSelected, todayStr]);

  return (
    <div className="flex flex-col gap-3">
      {/* Navegador de ciclo Corte 25 + grilla */}
      <AppCard className="p-3.5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <button
            type="button"
            onClick={() => {
              haptic();
              setCycleOffset(o => o - 1);
            }}
            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            aria-label="Ciclo anterior"
          >
            <ChevronLeft size={16} />
          </button>

          <div className="text-center min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 capitalize">
              {cycle.label}
            </p>
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Ciclo Corte 25 · {cycle.cicloId}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              haptic();
              setCycleOffset(o => o + 1);
            }}
            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            aria-label="Ciclo siguiente"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Cabecera L-D */}
        <div className="grid grid-cols-7 gap-1 mb-1">
          {WEEKDAYS.map((w, idx) => (
            <div
              key={`${w}-${idx}`}
              className="text-center text-[10px] font-bold text-slate-500 dark:text-slate-400 py-0.5"
            >
              {w}
            </div>
          ))}
        </div>

        {/* Celdas del ciclo */}
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: cycle.leadingEmpty }).map((_, i) => (
            <div key={`empty-${i}`} className="h-12" />
          ))}

          {cycle.days.map(cell => {
            const gasto = gastosByDate.get(cell.dateStr) || 0;
            const recs = recByDate.get(cell.dateStr) || [];
            const hasPendingRec = recs.some(
              r =>
                r.ultimoCicloEjecutado !== cycle.cicloId &&
                !omitidosSet.has(`${r.id}|${cycle.cicloId}`),
            );
            const isSelected = cell.dateStr === effectiveSelected;
            const isToday = cell.dateStr === todayStr;

            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() => {
                  haptic();
                  setSelectedDate(cell.dateStr);
                }}
                className={`relative h-12 rounded-xl flex flex-col items-center justify-between py-1 px-0.5 transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : isToday
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 text-slate-800 dark:text-slate-200 border-transparent hover:border-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-0.5 leading-none">
                  {cell.monthTag && (
                    <span
                      className={`text-[8px] font-bold uppercase ${
                        isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {cell.monthTag}
                    </span>
                  )}
                  <span className="text-[11px] font-bold tabular-nums">{cell.day}</span>
                </div>

                {gasto > 0 ? (
                  <span
                    className={`text-[9px] font-bold tabular-nums leading-none truncate max-w-full ${
                      isSelected ? 'text-white' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatCompactCOP(gasto, hidden)}
                  </span>
                ) : hasPendingRec ? (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-white' : 'bg-amber-500'
                    }`}
                    aria-label="Pago programado"
                  />
                ) : (
                  <span className="h-2" />
                )}
              </button>
            );
          })}
        </div>

        {/* Fila resumen del ciclo */}
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Total del ciclo: </span>
            <strong className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {maskCOP(totalCiclo)}
            </strong>
          </div>
          <span className="text-slate-600 dark:text-slate-400 tabular-nums font-medium">
            {diasConGastos} {diasConGastos === 1 ? 'día con gastos' : 'días con gastos'}
          </span>
        </div>
      </AppCard>

      {/* Detalle del día seleccionado */}
      <AppCard className="p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 capitalize">
            {selectedLabel}
          </h3>
          <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-400">
            {selectedTxs.length} mov.
            {selectedRecs.length > 0 ? ` · ${selectedRecs.length} prog.` : ''}
          </span>
        </div>

        {/* Gastos recurrentes programados para ese día */}
        {selectedRecs.length > 0 && (
          <div className="flex flex-col gap-2">
            {selectedRecs.map(r => {
              const yaEjecutado = r.ultimoCicloEjecutado === cycle.cicloId;
              const isOmitido = omitidosSet.has(`${r.id}|${cycle.cicloId}`);
              const isBusy = busyId === r.id;

              return (
                <div
                  key={r.id}
                  className={`p-3 rounded-xl border flex items-center gap-3 ${
                    isOmitido
                      ? 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 opacity-75'
                      : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/50'
                  }`}
                >
                  <CategoryIconBadge macro={r.macroCategoria} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-xs font-bold text-slate-900 dark:text-slate-100 truncate ${
                          isOmitido ? 'line-through' : ''
                        }`}
                      >
                        {r.nombre}
                      </span>
                      {yaEjecutado ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 size={10} />
                          Ejecutado
                        </span>
                      ) : isOmitido ? (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          Omitido este ciclo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300">
                          <CalendarClock size={10} />
                          Programado
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {r.cuenta} · {r.subcategoria || r.macroCategoria}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {maskCOP(r.monto)}
                    </span>
                    {!yaEjecutado && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleOmitir(r, isOmitido)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50 ${
                          isOmitido
                            ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-rose-300 hover:text-rose-600'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 size={10} className="animate-spin" />
                        ) : isOmitido ? (
                          <RotateCcw size={10} />
                        ) : (
                          <Ban size={10} />
                        )}
                        {isOmitido ? 'Restaurar' : 'Omitir'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Movimientos reales del día */}
        {selectedTxs.length === 0 && selectedRecs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
            Sin movimientos registrados este día.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
            {selectedTxs.map(tx => {
              const macro = tx.categoria || tx.macroCategoria || tx.macro || 'Varios';
              const sub = tx.subcategoria || tx.sub || '';
              const isGasto = tx.tipo === 'GASTO';
              const isIngreso = tx.tipo === 'INGRESO';
              const amountColor = isGasto
                ? 'text-rose-600 dark:text-rose-400'
                : isIngreso
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-blue-600 dark:text-blue-400';

              return (
                <div key={tx.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3">
                  <CategoryIconBadge macro={macro} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {sub || macro}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {tx.cuenta}
                      {tx.comentario || tx.detalle ? ` · ${tx.comentario || tx.detalle}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className={`text-xs font-bold tabular-nums ${amountColor}`}>
                      {isGasto ? '-' : isIngreso ? '+' : ''}
                      {maskCOP(tx.monto)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        onEdit(tx);
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Editar movimiento"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(tx)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      aria-label="Eliminar movimiento"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AppCard>
    </div>
  );
}
