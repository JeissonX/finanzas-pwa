import { useState, useEffect, useMemo } from 'react';
import {
  X,
  Calendar,
  ShoppingBag,
  SlidersHorizontal,
  Check,
  RefreshCw,
  ArrowRightLeft,
  CheckCircle2,
} from 'lucide-react';
import type { CarteraInfo, Transaccion } from '../types/finance';
import {
  updateCartera,
  updateCarteraMetaOrVisual,
  getTransacciones,
  saveTransaction,
  fetchAppData,
} from '../services/api';
import { formatCOP, formatDisplay, parseAmount, haptic } from '../utils/format';
import { computeCardStatement, getWalletSaldo } from '../utils/creditCardCycle';
import { toBogotaDateStr, getTodayBogotaStr } from '../utils/periodFilter';
import { CARD_THEMES, DEFAULT_CARD_THEME_KEY } from './ui/cardThemes';
import CreditCardVisual from './ui/CreditCardVisual';
import type { RegisterPreset } from './QuickRegister';

interface CreditCardCycleModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: CarteraInfo;
  carteras?: CarteraInfo[];
  transacciones?: Transaccion[];
  onUpdated?: () => void;
  onOpenRegister?: (preset?: RegisterPreset | null) => void;
}

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function isLiquidOrigin(c: CarteraInfo): boolean {
  if (c.activa === false) return false;
  const t = (c.tipo || '').toLowerCase();
  return t === 'debito' || t === 'efectivo' || t === 'remunerado' || t === 'inversion';
}

function formatUltimoAjuste(iso?: string | null): string {
  if (!iso) return 'Sin registro de conciliación';
  const dStr = toBogotaDateStr(iso);
  if (!dStr) return 'Sin registro de conciliación';
  const todayStr = getTodayBogotaStr();
  if (dStr === todayStr) return 'Actualizado hoy';
  const [y1, m1, d1] = dStr.split('-').map(Number);
  const [y2, m2, d2] = todayStr.split('-').map(Number);
  const diff = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / (24 * 60 * 60 * 1000));
  if (diff === 1) return 'Actualizado ayer';
  if (diff > 1) return `Actualizado hace ${diff} días`;
  return `Actualizado el ${dStr}`;
}

export default function CreditCardCycleModal({
  isOpen,
  onClose,
  wallet,
  carteras = [],
  transacciones,
  onUpdated,
  onOpenRegister,
}: CreditCardCycleModalProps) {
  const diaCorteActual = wallet.dia_corte ?? 15;
  const diaPagoActual = wallet.dia_pago ?? 5;

  const [editCorte, setEditCorte] = useState<number>(diaCorteActual);
  const [editPago, setEditPago] = useState<number>(diaPagoActual);
  const [isEditingCycle, setIsEditingCycle] = useState(false);
  const [savingCycle, setSavingCycle] = useState(false);

  const [cardColor, setCardColor] = useState<string>(wallet.color_card || DEFAULT_CARD_THEME_KEY);
  const [savingColor, setSavingColor] = useState(false);

  // Flujo "Marcar como pagado"
  const [showPayForm, setShowPayForm] = useState(false);
  const [payOrigin, setPayOrigin] = useState('Lulo Principal (Cuenta)');
  const [paying, setPaying] = useState(false);

  // Flujo "Actualizar crédito usado"
  const [showAdjustForm, setShowAdjustForm] = useState(false);
  const [usedInput, setUsedInput] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  const liquidOptions = useMemo(() => {
    const list = carteras.filter(isLiquidOrigin);
    return list.length > 0 ? list : [{ id: 'Lulo Principal (Cuenta)', nombre: 'Lulo Principal (Cuenta)', tipo: 'debito' } as CarteraInfo];
  }, [carteras]);

  useEffect(() => {
    if (isOpen) {
      setEditCorte(wallet.dia_corte ?? 15);
      setEditPago(wallet.dia_pago ?? 5);
      setCardColor(wallet.color_card || DEFAULT_CARD_THEME_KEY);
      setIsEditingCycle(false);
      setShowPayForm(false);
      setShowAdjustForm(false);
      setFeedback(null);
      const preferred =
        liquidOptions.find(c => c.nombre.toLowerCase().includes('lulo principal'))?.nombre ||
        liquidOptions[0]?.nombre ||
        'Lulo Principal (Cuenta)';
      setPayOrigin(preferred);
    }
  }, [isOpen, wallet.dia_corte, wallet.dia_pago, wallet.color_card, liquidOptions]);

  useEffect(() => {
    if (!isOpen) return;
    window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: 1 }));
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        haptic();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.dispatchEvent(new CustomEvent('finanzas_modal_toggle', { detail: -1 }));
    };
  }, [isOpen, onClose]);

  const allTxs = useMemo(() => {
    if (transacciones && transacciones.length > 0) return transacciones;
    return getTransacciones();
  }, [transacciones]);

  const statement = useMemo(
    () =>
      computeCardStatement(wallet, allTxs, {
        diaCorte: editCorte,
        diaPago: editPago,
      }),
    [wallet, allTxs, editCorte, editPago],
  );

  const { cycle, consumos, totalConsumosCorte, deudaActual, limite, disponible, usadoPct, montoAPagar } = statement;
  const pagoSugerido = montoAPagar > 0 ? montoAPagar : deudaActual;

  const handleSelectColor = async (key: string) => {
    haptic();
    const prev = cardColor;
    setCardColor(key);
    setSavingColor(true);
    try {
      await updateCarteraMetaOrVisual(wallet.id, { color_card: key });
      onUpdated?.();
    } catch (err: any) {
      setCardColor(prev);
      setFeedback({ text: err?.message || 'No se pudo actualizar el color.', isError: true });
    } finally {
      setSavingColor(false);
    }
  };

  const handleConfirmPay = async () => {
    if (pagoSugerido <= 0) return;
    setPaying(true);
    haptic(40);
    setFeedback(null);
    try {
      const tx: Transaccion = {
        id: crypto.randomUUID(),
        fecha: new Date().toISOString(),
        tipo: 'TRANSFERENCIA',
        monto: Math.trunc(pagoSugerido),
        cuenta: payOrigin,
        cuentaOrigen: payOrigin,
        cuentaDestino: wallet.nombre,
        macro: 'Movimientos Propios',
        categoria: 'Movimientos Propios',
        macroCategoria: 'Movimientos Propios',
        sub: 'Pago Tarjeta de Crédito',
        subcategoria: 'Pago Tarjeta de Crédito',
        detalle: `Pago ${wallet.nombre} (${cycle.periodoLegible})`,
        comentario: `Pago ${wallet.nombre} (${cycle.periodoLegible})`,
        sincronizado: false,
      };
      await saveTransaction(tx);
      await fetchAppData(true);
      setShowPayForm(false);
      setFeedback({ text: `Pago de ${formatCOP(pagoSugerido)} registrado desde ${payOrigin}.` });
      onUpdated?.();
    } catch (err: any) {
      setFeedback({ text: err?.message || 'Error registrando el pago.', isError: true });
    } finally {
      setPaying(false);
    }
  };

  const handleOpenAdjust = () => {
    haptic();
    setUsedInput(deudaActual > 0 ? formatDisplay(String(deudaActual)) : '0');
    setShowAdjustForm(prev => !prev);
  };

  const handleConfirmAdjust = async () => {
    const nuevoUsado = Math.max(0, Math.trunc(parseAmount(usedInput)));
    const saldoActual = getWalletSaldo(wallet);
    // En TC, deuda se guarda como saldo negativo
    const targetSaldo = -nuevoUsado;
    const diferencia = targetSaldo - saldoActual;

    setAdjusting(true);
    haptic(45);
    setFeedback(null);
    try {
      if (diferencia !== 0) {
        const faltaba = diferencia < 0;
        const tx: Transaccion = {
          id: crypto.randomUUID(),
          fecha: new Date().toISOString(),
          tipo: 'AJUSTE',
          monto: Math.abs(diferencia),
          cuenta: wallet.nombre,
          cuentaOrigen: faltaba ? wallet.nombre : undefined,
          cuentaDestino: faltaba ? undefined : wallet.nombre,
          macro: 'Ajuste / Conciliación',
          categoria: 'Ajuste / Conciliación',
          macroCategoria: 'Ajuste / Conciliación',
          sub: faltaba ? 'Descuadre de Saldo' : 'Sobrante de Saldo',
          subcategoria: faltaba ? 'Descuadre de Saldo' : 'Sobrante de Saldo',
          detalle: `Conciliación crédito usado (${formatCOP(nuevoUsado)})`,
          comentario: `Conciliación crédito usado (${formatCOP(nuevoUsado)})`,
          sincronizado: false,
        };
        await saveTransaction(tx);
      }
      await updateCarteraMetaOrVisual(wallet.id, {
        ultimo_ajuste_at: new Date().toISOString(),
      });
      await fetchAppData(true);
      setShowAdjustForm(false);
      setFeedback({ text: `Crédito usado conciliado en ${formatCOP(nuevoUsado)}.` });
      onUpdated?.();
    } catch (err: any) {
      setFeedback({ text: err?.message || 'No se pudo actualizar el crédito usado.', isError: true });
    } finally {
      setAdjusting(false);
    }
  };

  const handleSaveQuickCycle = async () => {
    setSavingCycle(true);
    haptic(40);
    setFeedback(null);
    try {
      await updateCartera(wallet.id, {
        dia_corte: editCorte,
        dia_pago: editPago,
      });
      setIsEditingCycle(false);
      setFeedback({ text: 'Ciclo de facturación actualizado.' });
      onUpdated?.();
    } catch (err: any) {
      setFeedback({ text: err?.message || 'Error guardando el ciclo.', isError: true });
    } finally {
      setSavingCycle(false);
    }
  };

  if (!isOpen) return null;

  let badgeDiasColor = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  let badgeDiasText = '';
  if (cycle.diffDays > 5) {
    badgeDiasColor = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    badgeDiasText = `Vence en ${cycle.diffDays} días`;
  } else if (cycle.diffDays > 1) {
    badgeDiasColor = 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    badgeDiasText = `Vence en ${cycle.diffDays} días`;
  } else if (cycle.diffDays === 1) {
    badgeDiasColor = 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    badgeDiasText = 'Vence mañana';
  } else if (cycle.diffDays === 0) {
    badgeDiasColor = 'bg-rose-600 text-white border-rose-700';
    badgeDiasText = 'Vence hoy';
  } else {
    badgeDiasColor = 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 border-rose-300';
    badgeDiasText = `Venció hace ${Math.abs(cycle.diffDays)} días`;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
      onClick={e => {
        if (e.target === e.currentTarget && !savingCycle && !paying && !adjusting) {
          haptic();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="credit-cycle-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Cabecera */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 id="credit-cycle-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {wallet.nombre}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Corte día {editCorte} · Pago {cycle.pagoCorto}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic();
              onClose();
            }}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Contenido scrolleable */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Réplica visual + selector de color */}
          <div className="space-y-2.5">
            <CreditCardVisual
              nombre={wallet.nombre}
              colorKey={cardColor}
              disponible={disponible ?? 0}
              pctUsado={usadoPct}
              hasLimit={limite > 0}
              formatMoney={formatCOP}
              compact
            />

            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Color de tarjeta
              </span>
              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Color de tarjeta">
                {CARD_THEMES.map(t => {
                  const selected = t.key === cardColor;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      disabled={savingColor}
                      onClick={() => handleSelectColor(t.key)}
                      aria-label={t.label}
                      aria-checked={selected}
                      role="radio"
                      className={`w-5 h-5 rounded-full ${t.swatch} cursor-pointer transition-transform ${
                        selected ? 'ring-2 ring-offset-2 ring-blue-600 dark:ring-offset-slate-900 scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-2xl text-xs font-semibold flex items-center gap-2 border ${
                feedback.isError
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              <CheckCircle2 size={15} className="flex-shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Bloque Estado de Cuenta + Acciones de Pago */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Monto a pagar del corte ({cycle.periodoLegible})
                </p>
                <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatCOP(montoAPagar)}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                  Deuda actual: <strong className="text-slate-900 dark:text-slate-200">{formatCOP(deudaActual)}</strong>
                </p>
                {totalConsumosCorte > deudaActual && (
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                    Consumos del corte: {formatCOP(totalConsumosCorte)} · Ya tienes abonos/ajustes aplicados
                  </p>
                )}
              </div>
              <span className={`text-[11px] font-bold px-2.5 py-1 rounded-xl border ${badgeDiasColor}`}>
                {badgeDiasText}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <Calendar size={13} />
              <span>
                Fecha límite: <strong className="text-slate-900 dark:text-slate-200">{cycle.fechaPagoLegible}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={pagoSugerido <= 0 || paying}
                onClick={() => {
                  haptic();
                  setShowPayForm(p => !p);
                }}
                className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5"
              >
                <Check size={14} />
                <span>Marcar como pagado</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic();
                  onClose();
                  onOpenRegister?.({
                    tipo: 'TRANSFERENCIA',
                    cuentaDestino: wallet.nombre,
                    subcategoria: 'Pago Tarjeta de Crédito',
                    monto: pagoSugerido > 0 ? pagoSugerido : undefined,
                  });
                }}
                className="py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft size={14} />
                <span>Registrar pago</span>
              </button>
            </div>

            {/* Selector rápido para confirmar pago total */}
            {showPayForm && pagoSugerido > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Pagar {formatCOP(pagoSugerido)} desde:
                </label>
                <select
                  value={payOrigin}
                  onChange={e => setPayOrigin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  {liquidOptions.map(c => (
                    <option key={c.id} value={c.nombre}>
                      {c.icono || '🏦'} {c.nombre}
                    </option>
                  ))}
                </select>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={paying}
                    onClick={() => setShowPayForm(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={paying}
                    onClick={handleConfirmPay}
                    className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {paying ? 'Registrando…' : 'Confirmar transferencia'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bloque de conciliación */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">Conciliación de cupo</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatUltimoAjuste(wallet.ultimo_ajuste_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenAdjust}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                {showAdjustForm ? 'Ocultar' : 'Actualizar crédito usado'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Deuda actual
                </p>
                <p className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                  {formatCOP(deudaActual)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Disponible
                </p>
                <p className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {disponible !== null ? formatCOP(disponible) : 'Sin límite'}
                </p>
              </div>
            </div>

            {showAdjustForm && (
              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Crédito usado real según app bancaria (COP):
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={usedInput}
                  onChange={e => setUsedInput(formatDisplay(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100"
                  placeholder="0"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={adjusting}
                    onClick={() => setShowAdjustForm(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={adjusting}
                    onClick={handleConfirmAdjust}
                    className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {adjusting ? 'Conciliando…' : 'Aplicar ajuste'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desglose de Consumos del Período */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ShoppingBag size={14} className="text-slate-500 dark:text-slate-400" />
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Consumos del corte
                </h3>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                {consumos.length} mov. · {formatCOP(totalConsumosCorte)}
              </span>
            </div>

            {consumos.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">
                No hay compras registradas en este rango de facturación.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/60 max-h-48 overflow-y-auto pr-1">
                {consumos.map(tx => {
                  const txDate = new Date(tx.fecha);
                  const dia = txDate.getDate();
                  const mes = SHORT_MONTHS[txDate.getMonth()];
                  return (
                    <div key={tx.id} className="py-2 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex flex-col items-center justify-center text-[10px] font-bold text-slate-600 dark:text-slate-300 flex-shrink-0">
                          <span>{dia}</span>
                          <span className="text-[8px] uppercase -mt-0.5 text-slate-400">{mes}</span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {tx.comentario || tx.detalle || tx.subcategoria || 'Gasto TC'}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {tx.subcategoria || tx.categoria}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400 flex-shrink-0">
                        -{formatCOP(tx.monto)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Edición Rápida de Días de Corte y Pago */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <SlidersHorizontal size={14} className="text-slate-500" />
                <span>Días de corte y pago</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic(20);
                  setIsEditingCycle(prev => !prev);
                }}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {isEditingCycle ? 'Ocultar' : 'Modificar'}
              </button>
            </div>

            {isEditingCycle && (
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="quick-dia-corte" className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                      Día de Corte
                    </label>
                    <select
                      id="quick-dia-corte"
                      value={editCorte}
                      onChange={e => setEditCorte(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                        <option key={d} value={d}>Día {d}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="quick-dia-pago" className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                      Día de Pago
                    </label>
                    <select
                      id="quick-dia-pago"
                      value={editPago}
                      onChange={e => setEditPago(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                        <option key={d} value={d}>Día {d}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditCorte(diaCorteActual);
                      setEditPago(diaPagoActual);
                      setIsEditingCycle(false);
                    }}
                    disabled={savingCycle}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveQuickCycle}
                    disabled={savingCycle || (editCorte === diaCorteActual && editPago === diaPagoActual)}
                    className="px-4 py-1.5 rounded-xl text-xs font-bold text-white bg-slate-900 dark:bg-blue-600 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    {savingCycle ? <RefreshCw size={13} className="animate-spin" /> : <Check size={13} />}
                    <span>{savingCycle ? 'Guardando…' : 'Guardar'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
