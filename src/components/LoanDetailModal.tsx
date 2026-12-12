import { useEffect, useState } from 'react';
import { X, Check, Trash2, CheckCircle2, Wallet, FileText } from 'lucide-react';
import type { CarteraInfo, Prestamo } from '../types/finance';
import { cobrarPrestamo, deletePrestamo } from '../services/api';
import { formatCOP, getBogotaDateParts, haptic } from '../utils/format';
import { getTodayBogotaStr } from '../utils/periodFilter';
import { usePrivacy } from '../context/PrivacyContext';

interface LoanDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  prestamo: Prestamo | null;
  carterasLiquidas: CarteraInfo[];
  onUpdated?: (msg: string) => void;
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatFecha(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${SHORT_MONTHS[m - 1]} ${y}`;
}

function diasDesde(fechaStr: string): string {
  const [y, m, d] = fechaStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const { year, month, day } = getBogotaDateParts();
  const diff = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(y, m - 1, d)) / (24 * 60 * 60 * 1000));
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Hace 1 día';
  if (diff > 1) return `Hace ${diff} días`;
  return 'Fecha futura';
}

export default function LoanDetailModal({
  isOpen,
  onClose,
  prestamo,
  carterasLiquidas,
  onUpdated,
}: LoanDetailModalProps) {
  const { maskCOP } = usePrivacy();
  const [cuentaDestino, setCuentaDestino] = useState('');
  const [fechaPago, setFechaPago] = useState(getTodayBogotaStr);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && prestamo) {
      const def =
        carterasLiquidas.find(c => c.nombre === prestamo.cuenta_origen)?.nombre ||
        carterasLiquidas[0]?.nombre ||
        prestamo.cuenta_origen;
      setCuentaDestino(def);
      setFechaPago(getTodayBogotaStr());
      setError(null);
    }
  }, [isOpen, prestamo, carterasLiquidas]);

  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: 1 }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        haptic();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: -1 }));
    };
  }, [isOpen, onClose, busy]);

  if (!isOpen || !prestamo) return null;

  const isPendiente = prestamo.estado === 'PENDIENTE';
  const inicial = (prestamo.deudor.trim()[0] || '?').toUpperCase();

  // Cobro completo único vía cobrar_prestamo_rpc (SIN abonos parciales)
  const handleMarcarPagado = async () => {
    if (!cuentaDestino.trim()) {
      setError('Selecciona la cartera destino.');
      return;
    }
    setBusy(true);
    setError(null);
    haptic(50);
    try {
      await cobrarPrestamo(prestamo.id, cuentaDestino.trim(), fechaPago || getTodayBogotaStr());
      onUpdated?.(`Préstamo de ${prestamo.deudor} marcado como pagado.`);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error al registrar el cobro.');
    } finally {
      setBusy(false);
    }
  };

  const handleEliminar = async () => {
    const ok = window.confirm(
      `¿Deseas eliminar el préstamo a "${prestamo.deudor}" por ${formatCOP(prestamo.monto)}?\n\nEsta acción revertirá las transacciones contables vinculadas.`,
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    haptic(50);
    try {
      await deletePrestamo(prestamo.id);
      onUpdated?.(`Préstamo de ${prestamo.deudor} eliminado.`);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar el préstamo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      onClick={e => {
        if (e.target === e.currentTarget && !busy) {
          haptic();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-detail-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold text-sm flex items-center justify-center flex-shrink-0">
              {inicial}
            </div>
            <div className="min-w-0">
              <h2 id="loan-detail-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {prestamo.deudor}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isPendiente ? 'Préstamo pendiente' : 'Préstamo cobrado'}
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
          {/* Tarjeta héroe */}
          <div
            className={`rounded-2xl p-5 text-white bg-gradient-to-br ${
              isPendiente ? 'from-blue-600 to-indigo-700' : 'from-emerald-600 to-emerald-800'
            } shadow-md`}
          >
            <p className="text-xs font-medium text-white/80">
              {isPendiente ? 'Por cobrar' : 'Cobrado completo'}
            </p>
            <p className="text-3xl font-bold tabular-nums mt-1">{maskCOP(prestamo.monto)}</p>
            <p className="text-xs text-white/85 mt-2">
              Prestado el {formatFecha(prestamo.fecha_prestamo)} · {diasDesde(prestamo.fecha_prestamo)}
            </p>
          </div>

          {/* Información de cuenta y nota */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Wallet size={13} />
                Cuenta de salida
              </span>
              <span className="font-bold text-slate-900 dark:text-slate-100">{prestamo.cuenta_origen}</span>
            </div>
            {prestamo.nota && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-start gap-2">
                <FileText size={13} className="text-slate-400 mt-0.5 flex-shrink-0" />
                <p className="text-slate-700 dark:text-slate-300">{prestamo.nota}</p>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {error}
            </div>
          )}

          {isPendiente ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                    Cartera destino
                  </label>
                  <select
                    value={cuentaDestino}
                    onChange={e => setCuentaDestino(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    {carterasLiquidas.map(c => (
                      <option key={c.id} value={c.nombre}>
                        {c.icono || '🏦'} {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                    Fecha de pago
                  </label>
                  <input
                    type="date"
                    value={fechaPago}
                    onChange={e => setFechaPago(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleMarcarPagado}
                className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check size={15} />
                <span>{busy ? 'Registrando…' : `Marcar como pagado (${formatCOP(prestamo.monto)})`}</span>
              </button>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 size={16} className="flex-shrink-0" />
              <span>
                Pagado el {formatFecha(prestamo.fecha_pago)} en {prestamo.cuenta_destino || prestamo.cuenta_origen}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleEliminar}
            className="w-full py-2.5 rounded-2xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Trash2 size={14} />
            <span>Eliminar registro</span>
          </button>
        </div>
      </div>
    </div>
  );
}
