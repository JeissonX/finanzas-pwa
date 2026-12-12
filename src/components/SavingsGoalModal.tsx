import { useEffect, useState } from 'react';
import { X, Plus, Settings2, Check, Trash2 } from 'lucide-react';
import type { CarteraInfo } from '../types/finance';
import { updateCarteraMetaOrVisual } from '../services/api';
import { formatCOP, formatDisplay, parseAmount, haptic } from '../utils/format';
import { getTodayBogotaStr } from '../utils/periodFilter';
import { computeSavingsGoal } from '../utils/savingsGoal';
import { usePrivacy } from '../context/PrivacyContext';
import RingProgress from './ui/RingProgress';
import type { RegisterPreset } from './QuickRegister';

interface SavingsGoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: CarteraInfo;
  saldoActual: number;
  onUpdated?: () => void;
  onOpenRegister?: (preset?: RegisterPreset | null) => void;
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

export default function SavingsGoalModal({
  isOpen,
  onClose,
  wallet,
  saldoActual,
  onUpdated,
  onOpenRegister,
}: SavingsGoalModalProps) {
  const { maskCOP } = usePrivacy();
  const hasExistingGoal = wallet.meta_monto != null && Number(wallet.meta_monto) > 0;

  const [editing, setEditing] = useState(!hasExistingGoal);
  const [montoRaw, setMontoRaw] = useState('');
  const [fechaInicio, setFechaInicio] = useState(getTodayBogotaStr());
  const [fechaObjetivo, setFechaObjetivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const exists = wallet.meta_monto != null && Number(wallet.meta_monto) > 0;
      setEditing(!exists);
      setMontoRaw(exists ? formatDisplay(String(Math.trunc(Number(wallet.meta_monto)))) : '');
      setFechaInicio(wallet.meta_fecha_inicio?.slice(0, 10) || getTodayBogotaStr());
      setFechaObjetivo(wallet.meta_fecha_objetivo?.slice(0, 10) || '');
      setError(null);
    }
  }, [isOpen, wallet]);

  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: 1 }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        haptic();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: -1 }));
    };
  }, [isOpen, onClose, saving]);

  if (!isOpen) return null;

  const stats = computeSavingsGoal(wallet, saldoActual);

  const handleSaveGoal = async () => {
    const cleanMonto = Math.trunc(parseAmount(montoRaw));
    if (cleanMonto <= 0) {
      setError('Ingresa un monto objetivo mayor a $0.');
      return;
    }
    if (fechaInicio && fechaObjetivo && fechaObjetivo < fechaInicio) {
      setError('La fecha objetivo debe ser igual o posterior a la fecha de inicio.');
      return;
    }

    setSaving(true);
    setError(null);
    haptic(40);
    try {
      await updateCarteraMetaOrVisual(wallet.id, {
        meta_monto: cleanMonto,
        meta_fecha_inicio: fechaInicio || null,
        meta_fecha_objetivo: fechaObjetivo || null,
      });
      setEditing(false);
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la meta.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearGoal = async () => {
    const ok = window.confirm(`¿Deseas quitar la meta de ahorro de "${wallet.nombre}"?`);
    if (!ok) return;
    setSaving(true);
    setError(null);
    haptic(40);
    try {
      await updateCarteraMetaOrVisual(wallet.id, {
        meta_monto: null,
        meta_fecha_inicio: null,
        meta_fecha_objetivo: null,
      });
      onUpdated?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo limpiar la meta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      onClick={e => {
        if (e.target === e.currentTarget && !saving) {
          haptic();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="savings-goal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-2xl flex-shrink-0" aria-hidden="true">
              {wallet.icono || '💰'}
            </span>
            <div className="min-w-0">
              <h2 id="savings-goal-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {wallet.nombre}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {wallet.meta_fecha_inicio || wallet.meta_fecha_objetivo
                  ? `${formatShortDate(wallet.meta_fecha_inicio)} → ${formatShortDate(wallet.meta_fecha_objetivo)}`
                  : 'Meta de ahorro'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic();
              onClose();
            }}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {stats.meta > 0 && !editing && (
            <>
              <div className="flex flex-col items-center text-center py-2">
                <RingProgress
                  pct={stats.pct}
                  colorClass={stats.cumplida ? 'text-emerald-500' : 'text-blue-600'}
                  label={`Progreso de ${wallet.nombre}`}
                />
                <p className="mt-3 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {maskCOP(stats.saldo)}{' '}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    de {maskCOP(stats.meta)}
                  </span>
                </p>
                {stats.cumplida && (
                  <span className="mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    Meta cumplida
                  </span>
                )}
              </div>

              {/* 3 KPIs */}
              <div className="grid grid-cols-3 gap-2">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Falta</p>
                  <p className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {maskCOP(stats.falta)}
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Días</p>
                  <p className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {stats.diasTotales > 0 ? `${stats.diasTranscurridos}/${stats.diasTotales}` : '—'}
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Por día</p>
                  <p className="text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                    {stats.porDia > 0 ? maskCOP(stats.porDia) : '—'}
                  </p>
                </div>
              </div>

              {stats.porCiclo > 0 && (
                <p className="text-center text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  Ritmo sugerido por ciclo (30 d):{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{maskCOP(stats.porCiclo)}</strong>
                  {stats.vencida ? ' · fecha vencida' : ''}
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    onClose();
                    onOpenRegister?.({
                      tipo: 'TRANSFERENCIA',
                      cuentaDestino: wallet.nombre,
                      subcategoria: 'Aporte Ahorro / Inversión',
                    });
                  }}
                  className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Registrar ahorro</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    setEditing(true);
                  }}
                  className="w-full py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Settings2 size={14} />
                  <span>Configurar meta</span>
                </button>
              </div>
            </>
          )}

          {editing && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Saldo actual en este bolsillo:{' '}
                <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{formatCOP(saldoActual)}</strong>
              </p>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                  Monto objetivo (COP)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={montoRaw}
                  onChange={e => setMontoRaw(formatDisplay(e.target.value))}
                  placeholder="Ej: 5.000.000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                    Fecha inicio
                  </label>
                  <input
                    type="date"
                    value={fechaInicio}
                    onChange={e => setFechaInicio(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                    Fecha objetivo
                  </label>
                  <input
                    type="date"
                    value={fechaObjetivo}
                    onChange={e => setFechaObjetivo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                {hasExistingGoal ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleClearGoal}
                    className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={13} />
                    Quitar meta
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  {hasExistingGoal && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setEditing(false)}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveGoal}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check size={14} />
                    <span>{saving ? 'Guardando…' : 'Guardar meta'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
