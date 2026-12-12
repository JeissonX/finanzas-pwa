import { useEffect, useState, useRef, useMemo } from 'react';
import {
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Minus,
  SlidersHorizontal,
  Check,
  Wallet,
  Zap,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  X,
  Pencil,
  CreditCard,
  Archive,
  RotateCcw,
  Handshake,
  CheckCircle2,
  Target,
} from 'lucide-react';
import {
  DEFAULT_SALDOS,
  getQueuedMutations,
  syncOfflineQueue,
  saveTransaction,
  fetchAppData,
  getTransacciones,
  getGastosRecurrentes,
  saveGastoRecurrente,
  toggleGastoRecurrente,
  deleteGastoRecurrente,
  updateCartera,
  archiveOrDeleteCartera,
  checkCarteraHasTransactions,
  createPrestamo,
  cobrarPrestamo,
} from '../services/api';
import WalletModal from './WalletModal';
import CreditCardCycleModal from './CreditCardCycleModal';
import SavingsGoalModal from './SavingsGoalModal';
import LoanDetailModal from './LoanDetailModal';
import CreditCardVisual from './ui/CreditCardVisual';
import ProgressBar from './ui/ProgressBar';
import { computeCardStatement, isCreditWallet } from '../utils/creditCardCycle';
import { computeSavingsGoal, hasGoal, isSavingsWallet } from '../utils/savingsGoal';
import type { RegisterPreset } from './QuickRegister';
import { supabase } from '../services/supabase';
import { formatCOP, haptic, getCycleLabel, getBogotaDateParts, formatDisplay, parseAmount } from '../utils/format';
import { usePrivacy } from '../context/PrivacyContext';
import { CARTERAS_DEFAULT, CATALOG_GASTOS } from '../data/catalog';
import type { CarteraInfo, Transaccion, GastoRecurrente, Prestamo } from '../types/finance';

const ACCOUNT_ICONS: Record<string, string> = {
  'Lulo Principal (Cuenta)': '🏦',
  'Lulo Bolsillo - Ahorro': '💰',
  'Lulo Bolsillo - Carro / Moto': '🛵',
  'Lulo Bolsillo - Vacaciones': '✈️',
  'Nequi': '🟣',
  'Efectivo': '💵',
  'TC Lulo Bank': '💳',
  'RappiCard': '💳',
  'Crédito Mazda 2 (Lulo)': '🚗',
};

const ACCOUNT_TYPES: Record<string, string> = {
  'Lulo Principal (Cuenta)': 'Débito / Líquido',
  'Lulo Bolsillo - Ahorro': 'Ahorro Remunerado',
  'Lulo Bolsillo - Carro / Moto': 'Ahorro Remunerado',
  'Lulo Bolsillo - Vacaciones': 'Ahorro Remunerado',
  'Nequi': 'Billetera Digital',
  'Efectivo': 'Caja Física',
  'TC Lulo Bank': 'Tarjeta de Crédito',
  'RappiCard': 'Tarjeta de Crédito',
  'Crédito Mazda 2 (Lulo)': 'Crédito de Consumo',
};

function getTodayBogotaStr(): string {
  const { year, month, day } = getBogotaDateParts();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDiasTranscurridos(fechaStr: string): string {
  if (!fechaStr) return '';
  try {
    const raw = fechaStr.slice(0, 10);
    const [y, m, d] = raw.split('-').map(Number);
    if (!y || !m || !d) return raw;
    const fechaP = new Date(y, m - 1, d);
    const { year, month, day } = getBogotaDateParts();
    const hoy = new Date(year, month - 1, day);
    const diffTime = hoy.getTime() - fechaP.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return 'Hoy';
    if (diffDays === 1) return 'Hace 1 día';
    if (diffDays > 1) return `Hace ${diffDays} días`;
    if (diffDays < 0) return 'Fecha futura';
    return raw;
  } catch {
    return fechaStr;
  }
}

export default function WalletsView({
  focusSection = null,
  onFocusHandled,
  onOpenRegister,
}: {
  focusSection?: 'programados' | 'prestamos' | null;
  onFocusHandled?: () => void;
  onOpenRegister?: (preset?: RegisterPreset | null) => void;
} = {}) {
  const { maskCOP } = usePrivacy();
  const [saldos, setSaldos] = useState<Record<string, number>>(DEFAULT_SALDOS);
  const [carterasDb, setCarterasDb] = useState<CarteraInfo[]>(() =>
    CARTERAS_DEFAULT.map((c, idx) => ({
      id: c.id,
      nombre: c.nombre,
      tipo: c.tipo,
      saldo_inicial: 0,
      saldo_actual: 0,
      saldo: 0,
      saldoActual: 0,
      icono: c.icono,
      permite_gasto: !['Lulo Bolsillo - Ahorro', 'Lulo Bolsillo - Vacaciones', 'Crédito Mazda 2 (Lulo)'].includes(c.nombre),
      orden: c.orden ?? (idx + 1),
      activa: true,
      dia_corte: c.tipo === 'credito' ? (c.nombre.includes('Rappi') ? 18 : 20) : null,
      dia_pago: c.tipo === 'credito' ? (c.nombre.includes('Rappi') ? 8 : 5) : null,
      limite_credito: null,
    })).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99))
  );
  const [recurrentes, setRecurrentes] = useState<GastoRecurrente[]>([]);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number>(0);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);
  const [queueCount, setQueueCount] = useState<number>(0);

  // Modales de carteras, ciclo de crédito, metas de ahorro y detalle de préstamo
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletToEdit, setWalletToEdit] = useState<CarteraInfo | null>(null);
  const [isCreditCycleModalOpen, setIsCreditCycleModalOpen] = useState(false);
  const [selectedCreditCardWallet, setSelectedCreditCardWallet] = useState<CarteraInfo | null>(null);
  const [selectedGoalWallet, setSelectedGoalWallet] = useState<CarteraInfo | null>(null);
  const [selectedLoan, setSelectedLoan] = useState<Prestamo | null>(null);
  const [transacciones, setTransacciones] = useState<Transaccion[]>(() => getTransacciones());

  // Sección colapsable de archivadas
  const [isArchivedCollapsed, setIsArchivedCollapsed] = useState(true);

  // Estado del mini-formulario de ajuste / conciliación
  const [adjustingWallet, setAdjustingWallet] = useState<string | null>(null);
  const [nuevoSaldoInput, setNuevoSaldoInput] = useState<string>('');
  const [motivoInput, setMotivoInput] = useState<string>('');
  const [isAdjusting, setIsAdjusting] = useState<boolean>(false);
  const [adjustSuccessMsg, setAdjustSuccessMsg] = useState<string | null>(null);
  const adjustMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (adjustMsgTimerRef.current) {
        clearTimeout(adjustMsgTimerRef.current);
      }
    };
  }, []);

  // Estado del gestor de gastos recurrentes
  const [isRecurrentesCollapsed, setIsRecurrentesCollapsed] = useState(false);
  const [isFormRecurrenteOpen, setIsFormRecurrenteOpen] = useState(false);
  const [recNombre, setRecNombre] = useState('');
  const [recMonto, setRecMonto] = useState('');
  const [recMacro, setRecMacro] = useState(CATALOG_GASTOS[0].nombre);
  const [recSub, setRecSub] = useState(CATALOG_GASTOS[0].subcategorias[0].nombre);
  const [recCuenta, setRecCuenta] = useState('TC Lulo Bank');
  const [recDia, setRecDia] = useState(1);
  const [isSavingRec, setIsSavingRec] = useState(false);

  // Estado del gestor de préstamos
  const [prestamos, setPrestamos] = useState<Prestamo[]>([]);
  const [isPrestamosCollapsed, setIsPrestamosCollapsed] = useState(false);
  const [isHistorialCobradosCollapsed, setIsHistorialCobradosCollapsed] = useState(true);

  // Modal nuevo préstamo
  const [isModalNewPrestamoOpen, setIsModalNewPrestamoOpen] = useState(false);
  const [prestamoDeudor, setPrestamoDeudor] = useState('');
  const [prestamoMonto, setPrestamoMonto] = useState('');
  const [prestamoFecha, setPrestamoFecha] = useState(getTodayBogotaStr);
  const [prestamoCuentaOrigen, setPrestamoCuentaOrigen] = useState('');
  const [prestamoNota, setPrestamoNota] = useState('');
  const [isSavingPrestamo, setIsSavingPrestamo] = useState(false);
  const [errorPrestamo, setErrorPrestamo] = useState<string | null>(null);

  // Modal cobro de préstamo
  const [prestamoToCobrar, setPrestamoToCobrar] = useState<Prestamo | null>(null);
  const [cobrarCuentaDestino, setCobrarCuentaDestino] = useState('');
  const [cobrarFechaPago, setCobrarFechaPago] = useState(getTodayBogotaStr);
  const [isCobrandoPrestamo, setIsCobrandoPrestamo] = useState(false);
  const [errorCobro, setErrorCobro] = useState<string | null>(null);

  const cicloActivo = getCycleLabel();

  const fetchSaldos = async (force = false) => {
    setLoading(true);
    try {
      const [appData, carterasRes, recList] = await Promise.all([
        fetchAppData(force),
        supabase.from('carteras').select('*').order('orden', { ascending: true, nullsFirst: false }),
        getGastosRecurrentes(),
      ]);
      setSaldos(appData.saldos);
      setFromCache(appData.fromCache);
      setLastUpdated(appData.timestamp);
      setRecurrentes(recList);
      setPrestamos(appData.prestamos || []);
      if (appData.transacciones) {
        setTransacciones(appData.transacciones);
      }
      if (carterasRes.data && carterasRes.data.length > 0) {
        setCarterasDb(carterasRes.data.map((c: any, idx: number) => ({
          id: c.id,
          nombre: c.nombre,
          tipo: c.tipo,
          saldo_inicial: Number(c.saldo_inicial) || 0,
          saldo_actual: Number(c.saldo_actual) || 0,
          saldo: Number(c.saldo_actual) || 0,
          saldoActual: Number(c.saldo_actual) || 0,
          icono: c.icono,
          permite_gasto: c.permite_gasto !== false,
          orden: c.orden != null ? Number(c.orden) : (idx + 1),
          activa: c.activa !== false,
          dia_corte: c.dia_corte != null ? Number(c.dia_corte) : null,
          dia_pago: c.dia_pago != null ? Number(c.dia_pago) : null,
          limite_credito: c.limite_credito != null ? Math.trunc(Number(c.limite_credito)) : null,
          color_card: c.color_card || null,
          meta_monto: c.meta_monto != null ? Math.trunc(Number(c.meta_monto)) : null,
          meta_fecha_inicio: c.meta_fecha_inicio || null,
          meta_fecha_objetivo: c.meta_fecha_objetivo || null,
          ultimo_ajuste_at: c.ultimo_ajuste_at || null,
        })).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSaldos();
  }, []);

  // Enfoque desde Inicio / Más: expande y desplaza a la sección pedida
  useEffect(() => {
    if (!focusSection) return;
    if (focusSection === 'programados') setIsRecurrentesCollapsed(false);
    if (focusSection === 'prestamos') setIsPrestamosCollapsed(false);
    const timer = setTimeout(() => {
      document
        .getElementById(focusSection === 'programados' ? 'seccion-programados' : 'seccion-prestamos')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onFocusHandled?.();
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSection]);

  useEffect(() => {
    const handleSaldosUpdated = (e: Event) => {
      const custom = e as CustomEvent<Record<string, number>>;
      if (custom.detail) {
        setSaldos(custom.detail);
        setFromCache(false);
        setLastUpdated(Date.now());
      }
    };
    window.addEventListener('finanzas_saldos_updated', handleSaldosUpdated);
    return () => window.removeEventListener('finanzas_saldos_updated', handleSaldosUpdated);
  }, []);

  useEffect(() => {
    const handleAppDataUpdated = (e: Event) => {
      const custom = e as CustomEvent<any>;
      if (custom.detail?.prestamos) {
        setPrestamos(custom.detail.prestamos);
      }
      if (custom.detail?.transacciones) {
        setTransacciones(custom.detail.transacciones);
      }
    };
    window.addEventListener('finanzas_appdata_updated', handleAppDataUpdated);
    return () => window.removeEventListener('finanzas_appdata_updated', handleAppDataUpdated);
  }, []);

  useEffect(() => {
    getQueuedMutations().then(q => setQueueCount(q.length)).catch(() => {});
    const handleQueueUpdated = (e: Event) => {
      const custom = e as CustomEvent<number>;
      if (typeof custom.detail === 'number') {
        setQueueCount(custom.detail);
      } else {
        getQueuedMutations().then(q => setQueueCount(q.length)).catch(() => {});
      }
    };
    window.addEventListener('finanzas_queue_updated', handleQueueUpdated);
    return () => window.removeEventListener('finanzas_queue_updated', handleQueueUpdated);
  }, []);

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    haptic();
    const result = await syncOfflineQueue();
    setQueueCount(result.remaining);
    setSyncing(false);
    setSyncResult(result.synced > 0
      ? `✓ ${result.synced} sincronizadas`
      : result.remaining > 0
        ? `${result.remaining} pendientes aún`
        : 'Sin pendientes'
    );
  };

  const handleMoveUp = async (index: number) => {
    const activeList = carterasDb.filter(c => c.activa !== false);
    if (index <= 0 || index >= activeList.length) return;
    haptic(30);

    const prevOrder = [...carterasDb];
    const current = activeList[index];
    const neighbor = activeList[index - 1];

    const targetOrderCurrent = typeof neighbor.orden === 'number' && neighbor.orden !== current.orden
      ? neighbor.orden
      : index;
    const targetOrderNeighbor = typeof current.orden === 'number' && neighbor.orden !== current.orden
      ? current.orden
      : index + 1;

    const id_a = String(current.id);
    let orden_a = Math.round(Number(targetOrderCurrent));
    const id_b = String(neighbor.id);
    let orden_b = Math.round(Number(targetOrderNeighbor));

    if (isNaN(orden_a) || isNaN(orden_b) || orden_a === orden_b) {
      orden_a = index;
      orden_b = index + 1;
    }

    setCarterasDb(prev =>
      prev.map(c => {
        if (String(c.id) === id_a) return { ...c, orden: orden_a };
        if (String(c.id) === id_b) return { ...c, orden: orden_b };
        return c;
      }).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99))
    );

    try {
      const { error: rpcErr } = await supabase.rpc('swap_carteras_orden', {
        id_a,
        orden_a,
        id_b,
        orden_b,
      });

      if (rpcErr) throw rpcErr;
    } catch (err) {
      console.error('Error actualizando orden de carteras:', err);
      console.error('Detalle RPC swap_carteras_orden:', err);
      setCarterasDb(prevOrder);
      setAdjustSuccessMsg('Error al reordenar carteras. Orden restablecido.');
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      fetchSaldos(true);
    }
  };

  const handleMoveDown = async (index: number) => {
    const activeList = carterasDb.filter(c => c.activa !== false);
    if (index < 0 || index >= activeList.length - 1) return;
    haptic(30);

    const prevOrder = [...carterasDb];
    const current = activeList[index];
    const neighbor = activeList[index + 1];

    const targetOrderCurrent = typeof neighbor.orden === 'number' && neighbor.orden !== current.orden
      ? neighbor.orden
      : index + 2;
    const targetOrderNeighbor = typeof current.orden === 'number' && neighbor.orden !== current.orden
      ? current.orden
      : index + 1;

    const id_a = String(current.id);
    let orden_a = Math.round(Number(targetOrderCurrent));
    const id_b = String(neighbor.id);
    let orden_b = Math.round(Number(targetOrderNeighbor));

    if (isNaN(orden_a) || isNaN(orden_b) || orden_a === orden_b) {
      orden_a = index + 2;
      orden_b = index + 1;
    }

    setCarterasDb(prev =>
      prev.map(c => {
        if (String(c.id) === id_a) return { ...c, orden: orden_a };
        if (String(c.id) === id_b) return { ...c, orden: orden_b };
        return c;
      }).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99))
    );

    try {
      const { error: rpcErr } = await supabase.rpc('swap_carteras_orden', {
        id_a,
        orden_a,
        id_b,
        orden_b,
      });

      if (rpcErr) throw rpcErr;
    } catch (err) {
      console.error('Error actualizando orden de carteras:', err);
      console.error('Detalle RPC swap_carteras_orden:', err);
      setCarterasDb(prevOrder);
      setAdjustSuccessMsg('Error al reordenar carteras. Orden restablecido.');
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      fetchSaldos(true);
    }
  };

  const handleDeleteWallet = async (wallet: CarteraInfo) => {
    haptic(50);
    try {
      const txCount = await checkCarteraHasTransactions(wallet.nombre);
      let confirmed = false;
      if (txCount > 0) {
        confirmed = window.confirm(
          `Esta cartera tiene movimientos históricos. Se archivará para no descuadrar tus saldos pasados.\n\n¿Deseas archivar "${wallet.nombre}"?`
        );
      } else {
        confirmed = window.confirm(
          `Esta cartera no tiene movimientos registrados. Se eliminará permanentemente.\n\n¿Deseas eliminar "${wallet.nombre}"?`
        );
      }
      if (!confirmed) return;

      const res = await archiveOrDeleteCartera(wallet.id, wallet.nombre);
      setAdjustSuccessMsg(
        res.action === 'archived'
          ? `"${wallet.nombre}" se archivó para preservar el historial contable.`
          : `"${wallet.nombre}" se eliminó definitivamente.`
      );
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      await fetchSaldos(true);
    } catch (err: any) {
      console.error('Error eliminando o archivando cartera:', err);
      setAdjustSuccessMsg(`Error: ${err?.message || 'No se pudo procesar la cartera'}`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
    }
  };

  const handleRestoreWallet = async (wallet: CarteraInfo) => {
    haptic(40);
    try {
      await updateCartera(wallet.id, { activa: true });
      setAdjustSuccessMsg(`"${wallet.nombre}" restaurada y activa nuevamente.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      await fetchSaldos(true);
    } catch (err: any) {
      console.error('Error restaurando cartera:', err);
      setAdjustSuccessMsg(`Error: ${err?.message || 'No se pudo reactivar la cartera'}`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
    }
  };

  const handleTogglePermiteGasto = async (walletName: string, currentPermiteGasto: boolean, walletId?: string) => {
    haptic(40);
    const nuevoValor = !currentPermiteGasto;

    setCarterasDb(prev => prev.map(c => ((walletId && c.id === walletId) || c.nombre === walletName) ? { ...c, permite_gasto: nuevoValor } : c));

    try {
      let query = supabase
        .from('carteras')
        .update({ permite_gasto: nuevoValor });

      if (walletId) {
        query = query.eq('id', walletId);
      } else {
        query = query.eq('nombre', walletName);
      }

      const { data, error } = await query.select('id');

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(`No se encontró la cartera "${walletName}" para actualizar`);
      }

      await fetchAppData(true);
      setAdjustSuccessMsg(`Gasto ${nuevoValor ? 'habilitado' : 'bloqueado'} en "${walletName}".`);
      setTimeout(() => setAdjustSuccessMsg(null), 3000);
    } catch (err) {
      console.error('Error actualizando permite_gasto:', err);
      setCarterasDb(prev => prev.map(c => ((walletId && c.id === walletId) || c.nombre === walletName) ? { ...c, permite_gasto: currentPermiteGasto } : c));
    }
  };

  const handleOpenAdjust = (walletName: string, currentAmount: number) => {
    haptic();
    if (adjustingWallet === walletName) {
      setAdjustingWallet(null);
    } else {
      setAdjustingWallet(walletName);
      setNuevoSaldoInput(String(currentAmount));
      setMotivoInput('');
      setAdjustSuccessMsg(null);
    }
  };

  const handleApplyAdjustment = async (walletName: string, currentAmount: number) => {
    const cleaned = nuevoSaldoInput.replace(/[^0-9-]/g, '');
    const nuevoSaldo = Number(cleaned);
    if (isNaN(nuevoSaldo)) return;

    const diferencia = nuevoSaldo - currentAmount;
    if (diferencia === 0) {
      setAdjustingWallet(null);
      return;
    }

    setIsAdjusting(true);
    haptic(50);
    const faltabaPlata = diferencia < 0;
    const comentario = motivoInput.trim() || (faltabaPlata ? 'Descuadre de Saldo' : 'Sobrante de Saldo');

    const updatedSaldos = { ...saldos, [walletName]: nuevoSaldo };
    setSaldos(updatedSaldos);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('finanzas_saldos_updated', { detail: updatedSaldos }));
    }

    try {
      const tx: Transaccion = {
        id: crypto.randomUUID(),
        fecha: new Date().toISOString(),
        tipo: 'AJUSTE',
        monto: Math.abs(diferencia),
        cuenta: walletName,
        cuentaOrigen: faltabaPlata ? walletName : undefined,
        cuentaDestino: faltabaPlata ? undefined : walletName,
        macro: 'Ajuste / Conciliación',
        categoria: 'Ajuste / Conciliación',
        macroCategoria: 'Ajuste / Conciliación',
        sub: faltabaPlata ? 'Descuadre de Saldo' : 'Sobrante de Saldo',
        subcategoria: faltabaPlata ? 'Descuadre de Saldo' : 'Sobrante de Saldo',
        detalle: comentario,
        comentario: comentario,
        sincronizado: false,
      };

      await saveTransaction(tx);
      await fetchAppData(true);

      setAdjustSuccessMsg(`Ajuste de ${walletName} aplicado correctamente.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      setAdjustingWallet(null);
    } catch (err) {
      console.error('Error aplicando ajuste:', err);
    } finally {
      setIsAdjusting(false);
    }
  };

  // Handlers para gastos recurrentes
  const handleToggleRecurrente = async (id: string, currentActivo: boolean) => {
    haptic(40);
    const nuevo = !currentActivo;
    setRecurrentes(prev => prev.map(r => r.id === id ? { ...r, activo: nuevo } : r));
    try {
      await toggleGastoRecurrente(id, nuevo);
      setAdjustSuccessMsg(`Gasto programado ${nuevo ? 'activado' : 'pausado'}.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
    } catch (err) {
      console.error('Error alternando recurrente:', err);
      setRecurrentes(prev => prev.map(r => r.id === id ? { ...r, activo: currentActivo } : r));
    }
  };

  const handleDeleteRecurrente = async (id: string, nombre: string) => {
    haptic(50);
    setRecurrentes(prev => prev.filter(r => r.id !== id));
    try {
      await deleteGastoRecurrente(id);
      setAdjustSuccessMsg(`"${nombre}" eliminado de gastos programados.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
    } catch (err) {
      console.error('Error eliminando recurrente:', err);
      const list = await getGastosRecurrentes();
      setRecurrentes(list);
    }
  };

  const handleSaveRecurrente = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMonto = Number(recMonto.replace(/[^0-9]/g, ''));
    if (!recNombre.trim() || cleanMonto <= 0) return;

    setIsSavingRec(true);
    haptic(50);
    try {
      await saveGastoRecurrente({
        nombre: recNombre.trim(),
        monto: cleanMonto,
        macroCategoria: recMacro,
        subcategoria: recSub,
        cuenta: recCuenta,
        diaPago: Math.max(1, Math.min(31, Number(recDia) || 1)),
        activo: true,
      });

      const updated = await getGastosRecurrentes();
      setRecurrentes(updated);
      setIsFormRecurrenteOpen(false);
      setRecNombre('');
      setRecMonto('');
      setAdjustSuccessMsg('Gasto programado registrado exitosamente.');
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
    } catch (err) {
      console.error('Error guardando gasto recurrente:', err);
    } finally {
      setIsSavingRec(false);
    }
  };

  // Carteras líquidas activas para origen y cobro de préstamos
  const carterasLiquidas = useMemo(() => {
    return carterasDb.filter(c => {
      if (c.activa === false) return false;
      if (c.permite_gasto === false) return false;
      const t = (c.tipo || '').toLowerCase();
      const n = (c.nombre || '').toLowerCase();
      if (t.includes('credito') || t.includes('crédito') || t.includes('prestamo') || t.includes('deuda')) return false;
      if (n.includes('mazda') || n.includes('tc ')) return false;
      return true;
    });
  }, [carterasDb]);

  // Cálculos de préstamos
  const { prestamosPendientes, prestamosPagados, totalPrestamosPendiente } = useMemo(() => {
    const pendientes = prestamos.filter(p => p.estado === 'PENDIENTE');
    const pagados = prestamos.filter(p => p.estado === 'PAGADO');
    const total = pendientes.reduce((sum, p) => sum + (Number(p.monto) || 0), 0);
    return {
      prestamosPendientes: pendientes,
      prestamosPagados: pagados,
      totalPrestamosPendiente: total,
    };
  }, [prestamos]);

  // Handlers para gestión de préstamos
  const handleOpenNewPrestamo = () => {
    haptic();
    setPrestamoDeudor('');
    setPrestamoMonto('');
    setPrestamoFecha(getTodayBogotaStr());
    setPrestamoNota('');
    setErrorPrestamo(null);
    const defaultOrigen = carterasLiquidas.length > 0 ? carterasLiquidas[0].nombre : (carterasDb[0]?.nombre || '');
    setPrestamoCuentaOrigen(defaultOrigen);
    setIsModalNewPrestamoOpen(true);
  };

  const handleSavePrestamo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMonto = parseAmount(prestamoMonto);
    if (!prestamoDeudor.trim()) {
      setErrorPrestamo('El nombre del deudor es requerido');
      return;
    }
    if (cleanMonto <= 0) {
      setErrorPrestamo('El monto a prestar debe ser mayor a 0');
      return;
    }
    if (!prestamoCuentaOrigen.trim()) {
      setErrorPrestamo('Debes seleccionar la cuenta de origen');
      return;
    }

    setIsSavingPrestamo(true);
    setErrorPrestamo(null);
    haptic(50);
    try {
      await createPrestamo({
        deudor: prestamoDeudor.trim(),
        monto: cleanMonto,
        fecha_prestamo: prestamoFecha || getTodayBogotaStr(),
        cuenta_origen: prestamoCuentaOrigen.trim(),
        nota: prestamoNota.trim() || undefined,
      });

      setIsModalNewPrestamoOpen(false);
      setAdjustSuccessMsg(`Préstamo a ${prestamoDeudor.trim()} registrado exitosamente.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      await fetchSaldos(true);
    } catch (err: any) {
      console.error('Error registrando préstamo:', err);
      setErrorPrestamo(err?.message || 'Error al registrar el préstamo');
    } finally {
      setIsSavingPrestamo(false);
    }
  };

  const handleConfirmCobrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prestamoToCobrar) return;
    if (!cobrarCuentaDestino.trim()) {
      setErrorCobro('Debes seleccionar la cuenta donde ingresó el dinero');
      return;
    }

    setIsCobrandoPrestamo(true);
    setErrorCobro(null);
    haptic(50);
    try {
      await cobrarPrestamo(prestamoToCobrar.id, cobrarCuentaDestino.trim(), cobrarFechaPago || getTodayBogotaStr());
      const deudor = prestamoToCobrar.deudor;
      setPrestamoToCobrar(null);
      setAdjustSuccessMsg(`Préstamo de ${deudor} marcado como cobrado exitosamente.`);
      if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
      adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3000);
      await fetchSaldos(true);
    } catch (err: any) {
      console.error('Error cobrando préstamo:', err);
      setErrorCobro(err?.message || 'Error al cobrar el préstamo');
    } finally {
      setIsCobrandoPrestamo(false);
    }
  };

  const { archivedCarteras, walletItems, netTotal, activos, pasivos } = useMemo(() => {
    const active = carterasDb.filter(c => c.activa !== false);
    const archived = carterasDb.filter(c => c.activa === false);

    const items = active.map((c, index) => {
      const amount = saldos[c.nombre] ?? saldos[c.id] ?? 0;
      const permiteGasto = c.permite_gasto !== false;

      return {
        id: c.id,
        name: c.nombre,
        amount,
        type: ACCOUNT_TYPES[c.nombre] ?? c.tipo ?? 'Cuenta',
        icon: ACCOUNT_ICONS[c.nombre] ?? c.icono ?? '💳',
        permiteGasto,
        orden: c.orden ?? (index + 1),
        dia_corte: c.dia_corte,
        dia_pago: c.dia_pago,
        limite_credito: c.limite_credito,
        tipo: c.tipo,
        rawCartera: c,
      };
    });

    const net = items.reduce((s, w) => s + w.amount, 0);
    const act = items.filter(w => w.amount > 0).reduce((s, w) => s + w.amount, 0);
    const pas = items.filter(w => w.amount < 0).reduce((s, w) => s + Math.abs(w.amount), 0);

    return {
      activeCarteras: active,
      archivedCarteras: archived,
      walletItems: items,
      netTotal: net,
      activos: act,
      pasivos: pas,
    };
  }, [carterasDb, saldos]);

  const selectedMacroCat = CATALOG_GASTOS.find(c => c.nombre === recMacro) || CATALOG_GASTOS[0];

  // Resumen consolidado de tarjetas de crédito activas
  const creditCardsData = useMemo(() => {
    const cards = walletItems
      .filter(w => isCreditWallet(w.rawCartera))
      .map(w => {
        const syncedWallet: CarteraInfo = {
          ...w.rawCartera,
          saldo_actual: w.amount,
          saldoActual: w.amount,
          saldo: w.amount,
        };
        return {
          item: w,
          wallet: syncedWallet,
          statement: computeCardStatement(syncedWallet, transacciones),
        };
      });

    if (cards.length === 0) return null;

    const totalPorPagar = cards.reduce((s, c) => s + c.statement.montoAPagar, 0);
    const totalUsado = cards.reduce((s, c) => s + c.statement.saldoUsado, 0);
    const totalLimite = cards.reduce((s, c) => s + c.statement.limite, 0);
    const totalDisponible = cards.reduce((s, c) => s + c.statement.disponible, 0);
    const pctGlobal = totalLimite > 0 ? Math.min(100, Math.max(0, (totalUsado / totalLimite) * 100)) : 0;

    const sortedByDue = [...cards].sort((a, b) => {
      const da = a.statement.cycle.diffDays >= 0 ? a.statement.cycle.diffDays : 999 - a.statement.cycle.diffDays;
      const db = b.statement.cycle.diffDays >= 0 ? b.statement.cycle.diffDays : 999 - b.statement.cycle.diffDays;
      return da - db;
    });

    return {
      cards,
      totalPorPagar,
      totalUsado,
      totalLimite,
      totalDisponible,
      pctGlobal,
      proximo: sortedByDue[0],
    };
  }, [walletItems, transacciones]);

  return (
    <div className="max-w-2xl mx-auto px-4 pt-4 pb-28 space-y-4">
      {/* Encabezado */}
      <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-800 dark:text-slate-100">
            <Wallet size={20} />
          </div>
          <div>
            <h1 className="text-base font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Mis Carteras
            </h1>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {loading
                ? 'Actualizando…'
                : fromCache
                  ? lastUpdated > 0
                    ? `Caché · ${new Date(lastUpdated).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Datos locales'
                  : `En vivo · ${new Date(lastUpdated).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`
              }
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptic();
              setWalletToEdit(null);
              setIsWalletModalOpen(true);
            }}
            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Crear nueva cartera"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">+ Nueva Cartera</span>
            <span className="sm:hidden">+ Nueva</span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptic();
              fetchSaldos(true);
            }}
            disabled={loading}
            className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 transition shadow-sm cursor-pointer disabled:opacity-50"
            aria-label="Actualizar saldos de carteras"
            title="Actualizar saldos"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Alerta de confirmación */}
      {adjustSuccessMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2 animate-fade-in shadow-sm">
          <Check size={16} className="text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <span>{adjustSuccessMsg}</span>
        </div>
      )}

      {/* Métricas de resumen: Activos, Pasivos, Patrimonio Neto */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 sm:p-4 text-center shadow-sm">
          <p className="text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Activos
          </p>
          <p className="text-sm sm:text-base font-black text-emerald-600 dark:text-emerald-400 mt-1 font-mono">
            {maskCOP(activos)}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 sm:p-4 text-center shadow-sm">
          <p className="text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Pasivos
          </p>
          <p className="text-sm sm:text-base font-black text-rose-600 dark:text-rose-400 mt-1 font-mono">
            {maskCOP(pasivos)}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 sm:p-4 text-center shadow-sm">
          <p className="text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Patrimonio Neto
          </p>
          <p className={`text-sm sm:text-base font-black mt-1 font-mono ${netTotal >= 0 ? 'text-slate-900 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {maskCOP(netTotal)}
          </p>
        </div>
      </div>

      {/* SECCIÓN: ⚡ Débitos y Gastos Programados */}
      <div id="seccion-programados" className="scroll-mt-16 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-all duration-200">
        <div className="p-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80">
          <div
            className="flex items-center gap-2 cursor-pointer select-none"
            onClick={() => {
              haptic();
              setIsRecurrentesCollapsed(prev => !prev);
            }}
          >
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-sm">
              <Zap size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                  Débitos y Gastos Programados
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {recurrentes.filter(r => r.activo).length}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Cobro automático silencioso por ciclo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                haptic();
                setIsFormRecurrenteOpen(prev => !prev);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-xs font-bold shadow-sm transition flex items-center gap-1 cursor-pointer active:scale-95"
            >
              <Plus size={13} />
              <span className="hidden sm:inline">Programar Gasto</span>
              <span className="sm:hidden">Nuevo</span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic();
                setIsRecurrentesCollapsed(prev => !prev);
              }}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              aria-label="Colapsar sección"
            >
              <ChevronDown
                size={16}
                className={`transition-transform duration-200 ${isRecurrentesCollapsed ? '-rotate-90' : 'rotate-0'}`}
              />
            </button>
          </div>
        </div>

        {/* Formulario desplegable: + Programar Gasto */}
        {isFormRecurrenteOpen && (
          <form
            onSubmit={handleSaveRecurrente}
            className="p-4 bg-slate-50/90 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 animate-slide-up flex flex-col gap-3"
          >
            <div className="flex items-center justify-between pb-1 border-b border-slate-200/60 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Nuevo Gasto Recurrente Automático
              </span>
              <button
                type="button"
                onClick={() => setIsFormRecurrenteOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X size={15} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Nombre del Servicio
                </label>
                <input
                  type="text"
                  required
                  value={recNombre}
                  onChange={e => setRecNombre(e.target.value)}
                  placeholder="Ej: YouTube Premium, Seguro Auto"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Monto Mensual (COP)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={recMonto}
                  onChange={e => setRecMonto(e.target.value)}
                  placeholder="20900"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Macro-Categoría
                </label>
                <select
                  value={recMacro}
                  onChange={e => {
                    const newMacro = e.target.value;
                    setRecMacro(newMacro);
                    const cat = CATALOG_GASTOS.find(c => c.nombre === newMacro);
                    if (cat?.subcategorias[0]) setRecSub(cat.subcategorias[0].nombre);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 font-medium outline-none cursor-pointer"
                >
                  {CATALOG_GASTOS.map(c => (
                    <option key={c.nombre} value={c.nombre}>
                      {c.icono} {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Subcategoría
                </label>
                <select
                  value={recSub}
                  onChange={e => setRecSub(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 font-medium outline-none cursor-pointer"
                >
                  {selectedMacroCat.subcategorias.map(s => (
                    <option key={s.nombre} value={s.nombre}>
                      {s.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Cuenta Débito
                </label>
                <select
                  value={recCuenta}
                  onChange={e => setRecCuenta(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 font-medium outline-none cursor-pointer"
                >
                  {CARTERAS_DEFAULT.map(c => (
                    <option key={c.id || c.nombre} value={c.nombre}>
                      {ACCOUNT_ICONS[c.nombre] || '💳'} {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                Día de Pago del Mes (1 al 31)
              </label>
              <input
                type="number"
                required
                min={1}
                max={31}
                value={recDia}
                onChange={e => setRecDia(Math.max(1, Math.min(31, parseInt(e.target.value) || 1)))}
                className="w-full sm:w-48 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsFormRecurrenteOpen(false)}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSavingRec}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSavingRec ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    <span>Guardando…</span>
                  </>
                ) : (
                  <span>Guardar Gasto Programado</span>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Lista de Gastos Recurrentes */}
        {!isRecurrentesCollapsed && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recurrentes.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No tienes gastos recurrentes programados aún.
              </div>
            ) : (
              recurrentes.map(r => {
                const isCobradoEsteCiclo = r.ultimoCicloEjecutado === cicloActivo;
                return (
                  <div
                    key={r.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-sm flex-shrink-0">
                        {ACCOUNT_ICONS[r.cuenta] || '💳'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {r.nombre}
                          </p>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            r.activo
                              ? isCobradoEsteCiclo
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                          }`}>
                            {!r.activo
                              ? 'Pausado'
                              : isCobradoEsteCiclo
                                ? '✓ Cobrado este ciclo'
                                : `Próximo cobro: Día ${r.diaPago}`}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {r.subcategoria} · {r.cuenta} · Día {r.diaPago} de cada mes
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-10 sm:pl-0">
                      <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                        {maskCOP(r.monto)}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleRecurrente(r.id, r.activo)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer active:scale-95 ${
                            r.activo
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                          }`}
                          title={r.activo ? 'Pausar gasto recurrente' : 'Activar gasto recurrente'}
                        >
                          {r.activo ? 'Activo' : 'Pausado'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteRecurrente(r.id, r.nombre)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          title="Eliminar gasto recurrente"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* SECCIÓN: 🤝 Préstamos por Cobrar */}
      <div id="seccion-prestamos" className="scroll-mt-16 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-all duration-200">
        <div className="p-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80">
          <div
            className="flex items-center gap-2.5 cursor-pointer select-none"
            onClick={() => {
              haptic();
              setIsPrestamosCollapsed(prev => !prev);
            }}
          >
            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-blue-600 dark:text-blue-400 shadow-sm">
              <Handshake size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                  Préstamos por Cobrar
                </h2>
                {prestamosPendientes.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                    {prestamosPendientes.length}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {totalPrestamosPendiente > 0 ? (
                  <>Pendiente: <strong className="font-mono text-slate-700 dark:text-slate-300">{maskCOP(totalPrestamosPendiente)}</strong></>
                ) : (
                  'Cuentas al día · Sin saldos pendientes'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenNewPrestamo}
              className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-xs font-bold shadow-sm transition flex items-center gap-1 cursor-pointer active:scale-95"
            >
              <Plus size={13} />
              <span className="hidden sm:inline">Prestar Dinero</span>
              <span className="sm:hidden">Prestar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic();
                setIsPrestamosCollapsed(prev => !prev);
              }}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
              aria-label="Colapsar sección de préstamos"
            >
              <ChevronDown
                size={16}
                className={`transition-transform duration-200 ${isPrestamosCollapsed ? '-rotate-90' : 'rotate-0'}`}
              />
            </button>
          </div>
        </div>

        {!isPrestamosCollapsed && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {prestamosPendientes.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 dark:text-slate-500">
                No tienes préstamos pendientes por cobrar.
              </div>
            ) : (
              prestamosPendientes.map(p => {
                const diasTexto = getDiasTranscurridos(p.fecha_prestamo);
                const inicial = (p.deudor.trim()[0] || '?').toUpperCase();
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      haptic();
                      setSelectedLoan(p);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        haptic();
                        setSelectedLoan(p);
                      }
                    }}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center justify-center flex-shrink-0">
                        {inicial}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {p.deudor}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                            Pendiente
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {p.fecha_prestamo} · {diasTexto}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {maskCOP(p.monto)}
                      </span>
                      <ChevronRight size={15} className="text-slate-400" />
                    </div>
                  </div>
                );
              })
            )}

            {/* Subsección colapsable: Préstamos Cobrados (X) */}
            {prestamosPagados.length > 0 && (
              <div className="bg-slate-50/50 dark:bg-slate-950/30">
                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    setIsHistorialCobradosCollapsed(prev => !prev);
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Préstamos Cobrados ({prestamosPagados.length})</span>
                  </div>
                  <ChevronDown
                    size={14}
                    className={`transition-transform duration-200 ${isHistorialCobradosCollapsed ? '-rotate-90' : 'rotate-0'}`}
                  />
                </button>

                {!isHistorialCobradosCollapsed && (
                  <div className="border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {prestamosPagados.map(p => (
                      <div
                        key={p.id}
                        onClick={() => {
                          haptic();
                          setSelectedLoan(p);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            haptic();
                            setSelectedLoan(p);
                          }
                        }}
                        className="p-3.5 flex items-center justify-between gap-3 text-xs opacity-80 hover:opacity-100 transition cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center flex-shrink-0">
                            {(p.deudor.trim()[0] || '?').toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                                {p.deudor}
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                Pagado
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {p.fecha_pago || p.fecha_prestamo} · {p.cuenta_destino || p.cuenta_origen}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <span className="font-mono font-bold tabular-nums text-slate-700 dark:text-slate-300">
                            {maskCOP(p.monto)}
                          </span>
                          <ChevronRight size={14} className="text-slate-400" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECCIÓN VISUAL: Tarjetas de Crédito Activas */}
      {creditCardsData && (
        <div className="space-y-3">
          {/* Tarjeta resumen consolidada */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Tarjetas de crédito · Por pagar
                </p>
                <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {maskCOP(creditCardsData.totalPorPagar)}
                </p>
              </div>
              {creditCardsData.proximo && (
                <div className="text-right">
                  <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Próximo pago</p>
                  <p className="text-xs font-bold text-blue-700 dark:text-blue-400">
                    {creditCardsData.proximo.statement.cycle.diffDays > 1
                      ? `Vence en ${creditCardsData.proximo.statement.cycle.diffDays} días`
                      : creditCardsData.proximo.statement.cycle.diffDays === 1
                        ? 'Vence mañana'
                        : creditCardsData.proximo.statement.cycle.diffDays === 0
                          ? 'Vence hoy'
                          : `Venció hace ${Math.abs(creditCardsData.proximo.statement.cycle.diffDays)} d`}
                  </p>
                </div>
              )}
            </div>

            {creditCardsData.totalLimite > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                    Crédito usado {Math.round(creditCardsData.pctGlobal)}%
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                    Disponible {maskCOP(creditCardsData.totalDisponible)}
                  </span>
                </div>
                <ProgressBar pct={creditCardsData.pctGlobal} label="Uso global de tarjetas de crédito" />
              </div>
            )}
          </div>

          {/* Tarjetas visuales individuales */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {creditCardsData.cards.map(({ wallet, statement }) => {
              const d = statement.cycle.diffDays;
              const dueLabel =
                d > 1 ? `Vence en ${d} días` : d === 1 ? 'Vence mañana' : d === 0 ? 'Vence hoy' : `Venció hace ${Math.abs(d)} d`;
              return (
                <button
                  key={wallet.id}
                  type="button"
                  onClick={() => {
                    haptic();
                    setSelectedCreditCardWallet(wallet);
                    setIsCreditCycleModalOpen(true);
                  }}
                  className="text-left rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md transition cursor-pointer"
                >
                  <div className="p-2 pb-0">
                    <CreditCardVisual
                      nombre={wallet.nombre}
                      colorKey={wallet.color_card}
                      disponible={statement.disponible}
                      pctUsado={statement.pctUsado}
                      hasLimit={statement.limite > 0}
                      formatMoney={maskCOP}
                    />
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          d <= 1
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            : d <= 5
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {dueLabel}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                        Corte día {wallet.dia_corte ?? 15} · Pago {statement.cycle.pagoCorto}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">A pagar</p>
                      <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {maskCOP(statement.montoAPagar)}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Lista de 9 carteras en orden numérico establecido */}
      <div className="space-y-3">
        {walletItems.map((wallet, index) => {
          const isDebt = wallet.amount < 0;
          const Icon = isDebt ? TrendingDown : wallet.amount === 0 ? Minus : TrendingUp;
          const isSelected = adjustingWallet === wallet.name;
          const cleanedInput = nuevoSaldoInput.replace(/[^0-9-]/g, '');
          const parsedNewSaldo = cleanedInput !== '' && cleanedInput !== '-' ? Number(cleanedInput) : wallet.amount;
          const diff = isNaN(parsedNewSaldo) ? 0 : parsedNewSaldo - wallet.amount;

          return (
            <div
              key={wallet.id}
              className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-all duration-200"
            >
              <div className="flex items-center gap-3 p-4">
                {/* Botones discretos de reordenamiento */}
                <div className="flex flex-col gap-0.5 -my-1 -ml-1 flex-shrink-0">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveUp(index);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-20 disabled:hover:text-slate-400 transition rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                    aria-label={`Mover ${wallet.name} hacia arriba`}
                    title="Subir cartera"
                  >
                    <ChevronUp size={13} strokeWidth={2.5} />
                  </button>
                  <button
                    type="button"
                    disabled={index === walletItems.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveDown(index);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-20 disabled:hover:text-slate-400 transition rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                    aria-label={`Mover ${wallet.name} hacia abajo`}
                    title="Bajar cartera"
                  >
                    <ChevronDown size={13} strokeWidth={2.5} />
                  </button>
                </div>

                <span className="text-2xl flex-shrink-0" role="img" aria-label={wallet.name}>
                  {wallet.icon}
                </span>

                <div className="flex-1 min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {wallet.name}
                  </p>
                  <p className="text-[10px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    {wallet.type}
                  </p>
                  {/* Pastilla cliqueable para tarjetas de crédito */}
                  {(wallet.rawCartera.tipo?.toLowerCase() === 'credito' || wallet.type.toLowerCase().includes('crédito')) && (
                    <button
                      type="button"
                      onClick={() => {
                        haptic();
                        setSelectedCreditCardWallet(wallet.rawCartera);
                        setIsCreditCycleModalOpen(true);
                      }}
                      className="mt-1 px-2.5 py-0.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/80 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95 shadow-xs"
                      title="Ver corte y facturación a 1 cuota"
                    >
                      <CreditCard size={11} className="text-indigo-600 dark:text-indigo-400" />
                      <span>
                        Corte: día {wallet.rawCartera.dia_corte ?? 15} · Paga: día {wallet.rawCartera.dia_pago ?? 5}
                      </span>
                    </button>
                  )}
                  {/* Meta de ahorro para bolsillos / cuentas remuneradas */}
                  {isSavingsWallet(wallet.rawCartera) && (
                    <div className="mt-1.5 space-y-1">
                      {hasGoal(wallet.rawCartera) ? (() => {
                        const g = computeSavingsGoal(wallet.rawCartera, wallet.amount);
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              haptic();
                              setSelectedGoalWallet(wallet.rawCartera);
                            }}
                            className="w-full max-w-[220px] text-left group cursor-pointer"
                            title="Ver detalle de meta de ahorro"
                          >
                            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                              <span className="truncate">Meta: {maskCOP(g.meta)}</span>
                              <span className="tabular-nums text-blue-600 dark:text-blue-400 ml-1">
                                {Math.round(g.pct)}%
                              </span>
                            </div>
                            <ProgressBar pct={g.pct} label={`Meta de ${wallet.name}`} />
                          </button>
                        );
                      })() : (
                        <button
                          type="button"
                          onClick={() => {
                            haptic();
                            setSelectedGoalWallet(wallet.rawCartera);
                          }}
                          className="px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Target size={10} />
                          <span>Fijar meta</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 text-right">
                    <Icon size={14} className={isDebt ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'} />
                    <span className={`text-sm sm:text-base font-bold tabular-nums font-mono ${isDebt ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                      {maskCOP(wallet.amount)}
                    </span>
                  </div>

                  {/* Botón Editar Cartera */}
                  <button
                    type="button"
                    onClick={() => {
                      haptic();
                      setWalletToEdit(wallet.rawCartera);
                      setIsWalletModalOpen(true);
                    }}
                    className="p-2 rounded-xl border border-slate-200/80 bg-slate-50 text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition cursor-pointer"
                    title={`Editar ${wallet.name}`}
                    aria-label={`Editar ${wallet.name}`}
                  >
                    <Pencil size={13} />
                  </button>

                  {/* Botón Ajustar Saldo Bancario */}
                  <button
                    type="button"
                    onClick={() => handleOpenAdjust(wallet.name, wallet.amount)}
                    className={`p-2 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-300'
                        : 'bg-slate-50 border-slate-200/80 text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                    title={`Ajustar o conciliar saldo de ${wallet.name}`}
                    aria-label={`Ajustar saldo de ${wallet.name}`}
                  >
                    <SlidersHorizontal size={13} />
                  </button>

                  {/* Botón Eliminar / Archivar Cartera */}
                  <button
                    type="button"
                    onClick={() => handleDeleteWallet(wallet.rawCartera)}
                    className="p-2 rounded-xl border border-slate-200/80 bg-slate-50 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition cursor-pointer"
                    title={`Eliminar o archivar ${wallet.name}`}
                    aria-label={`Eliminar o archivar ${wallet.name}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Control de Permitir Gasto */}
              <div className="px-4 pb-3 pt-1.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-950/20">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Permitir registrar gastos:
                </span>
                <button
                  type="button"
                  onClick={() => handleTogglePermiteGasto(wallet.name, wallet.permiteGasto, wallet.id)}
                  className={`px-3 py-1 rounded-xl text-[11px] font-bold border transition flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                    wallet.permiteGasto
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                  }`}
                  title={`Alternar si ${wallet.name} permite gasto`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${wallet.permiteGasto ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  <span>{wallet.permiteGasto ? 'Permite gasto' : 'Gasto bloqueado'}</span>
                </button>
              </div>

              {/* Formulario desplegable para Ajustar saldo */}
              {isSelected && (
                <div className="px-4 pb-4 pt-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/50 animate-slide-up flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Ajuste / Conciliación de Saldo
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Actual: <strong className="text-slate-800 dark:text-slate-200 font-mono">{formatCOP(wallet.amount)}</strong>
                    </span>
                  </div>

                  <div>
                    <label htmlFor={`nuevo-saldo-${wallet.id}`} className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                      Nuevo Saldo Real en Banco (COP)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 dark:text-slate-500">$</span>
                      <input
                        id={`nuevo-saldo-${wallet.id}`}
                        type="number"
                        step="any"
                        value={nuevoSaldoInput}
                        onChange={e => setNuevoSaldoInput(e.target.value)}
                        placeholder="0"
                        className="w-full pl-7 pr-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                      />
                    </div>
                  </div>

                  {/* Diferencia calculada */}
                  {diff !== 0 && !isNaN(diff) && (
                    <div className={`p-2.5 rounded-xl text-xs flex items-center justify-between font-bold ${
                      diff > 0
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60'
                    }`}>
                      <span>{diff > 0 ? 'Sobrante (+)' : 'Descuadre (-)'}</span>
                      <span className="font-mono">{diff > 0 ? `+${formatCOP(diff)}` : `-${formatCOP(Math.abs(diff))}`}</span>
                    </div>
                  )}

                  <div>
                    <label htmlFor={`motivo-${wallet.id}`} className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                      Motivo / Comentario del Ajuste
                    </label>
                    <input
                      id={`motivo-${wallet.id}`}
                      type="text"
                      value={motivoInput}
                      onChange={e => setMotivoInput(e.target.value)}
                      placeholder="Ej: Conciliación bancaria, descuadre caja"
                      className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAdjustingWallet(null)}
                      disabled={isAdjusting}
                      className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyAdjustment(wallet.name, wallet.amount)}
                      disabled={isAdjusting || diff === 0 || isNaN(diff)}
                      className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      {isAdjusting ? (
                        <>
                          <RefreshCw size={14} className="animate-spin" />
                          <span>Guardando…</span>
                        </>
                      ) : (
                        <span>Guardar Ajuste</span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Sección Colapsable: Carteras Archivadas (X) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-all duration-200">
        <div
          className="p-4 flex items-center justify-between cursor-pointer select-none"
          onClick={() => {
            haptic();
            setIsArchivedCollapsed(prev => !prev);
          }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
              <Archive size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                  Carteras Archivadas
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  {archivedCarteras.length}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Cuentas inactivas preservadas para reportes históricos
              </p>
            </div>
          </div>

          <button
            type="button"
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
            aria-label="Colapsar u expandir carteras archivadas"
          >
            <ChevronDown
              size={16}
              className={`transition-transform duration-200 ${isArchivedCollapsed ? '-rotate-90' : 'rotate-0'}`}
            />
          </button>
        </div>

        {!isArchivedCollapsed && (
          <div className="border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {archivedCarteras.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 dark:text-slate-500">
                No tienes carteras archivadas en este momento.
              </div>
            ) : (
              archivedCarteras.map(wallet => {
                const amount = saldos[wallet.nombre] ?? saldos[wallet.id] ?? 0;
                return (
                  <div
                    key={wallet.id}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xl flex-shrink-0" role="img" aria-label={wallet.nombre}>
                        {wallet.icono || '💳'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate opacity-75">
                          {wallet.nombre}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {wallet.tipo} · Saldo: <span className="font-mono">{maskCOP(amount)}</span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRestoreWallet(wallet)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-sm"
                      title={`Restaurar ${wallet.nombre}`}
                    >
                      <RotateCcw size={12} />
                      <span>Restaurar</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Sincronización de cola offline */}
      {queueCount > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
              Cola de pendientes offline
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {queueCount} movimiento{queueCount > 1 ? 's' : ''} pendiente{queueCount > 1 ? 's' : ''}
              {syncResult && ` · ${syncResult}`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200/80 dark:border-slate-700 transition shadow-sm cursor-pointer disabled:opacity-50"
          >
            {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </div>
      )}

      {/* Modal de Creación / Edición de Cartera */}
      <WalletModal
        isOpen={isWalletModalOpen}
        onClose={() => {
          setIsWalletModalOpen(false);
          setWalletToEdit(null);
        }}
        walletToEdit={walletToEdit}
        onSaved={() => fetchSaldos(true)}
      />

      {/* Modal de Ciclo de Facturación para Tarjeta de Crédito */}
      {selectedCreditCardWallet && (
        <CreditCardCycleModal
          isOpen={isCreditCycleModalOpen}
          onClose={() => {
            setIsCreditCycleModalOpen(false);
            setSelectedCreditCardWallet(null);
          }}
          wallet={selectedCreditCardWallet}
          carteras={carterasDb}
          transacciones={transacciones}
          onOpenRegister={onOpenRegister}
          onUpdated={() => fetchSaldos(true)}
        />
      )}

      {/* Modal de Meta de Ahorro */}
      {selectedGoalWallet && (
        <SavingsGoalModal
          isOpen={Boolean(selectedGoalWallet)}
          onClose={() => setSelectedGoalWallet(null)}
          wallet={selectedGoalWallet}
          saldoActual={saldos[selectedGoalWallet.nombre] ?? selectedGoalWallet.saldo_actual ?? 0}
          onOpenRegister={onOpenRegister}
          onUpdated={() => fetchSaldos(true)}
        />
      )}

      {/* Modal de Detalle de Préstamo (SIN abonos parciales) */}
      <LoanDetailModal
        isOpen={Boolean(selectedLoan)}
        onClose={() => setSelectedLoan(null)}
        prestamo={selectedLoan}
        carterasLiquidas={carterasLiquidas}
        onUpdated={msg => {
          setAdjustSuccessMsg(msg);
          if (adjustMsgTimerRef.current) clearTimeout(adjustMsgTimerRef.current);
          adjustMsgTimerRef.current = setTimeout(() => setAdjustSuccessMsg(null), 3500);
          void fetchSaldos(true);
        }}
      />

      {/* Modal: Registrar Nuevo Préstamo */}
      {isModalNewPrestamoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingPrestamo) {
              haptic();
              setIsModalNewPrestamoOpen(false);
            }
          }}
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-blue-600 dark:text-blue-400 shadow-sm">
                  <Handshake size={20} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100">
                    Prestar Dinero
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Registra una cuenta por cobrar y su débito contable
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptic();
                  setIsModalNewPrestamoOpen(false);
                }}
                disabled={isSavingPrestamo}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            {errorPrestamo && (
              <div className="mx-4 sm:mx-5 mt-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 text-xs font-semibold">
                {errorPrestamo}
              </div>
            )}

            <form onSubmit={handleSavePrestamo} className="p-4 sm:p-5 space-y-3.5">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Nombre del Deudor *
                </label>
                <input
                  type="text"
                  required
                  value={prestamoDeudor}
                  onChange={e => setPrestamoDeudor(e.target.value)}
                  placeholder="Ej: Andrés, Mamá, Carlos Gómez…"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                    Monto a Prestar *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={prestamoMonto}
                    onChange={e => setPrestamoMonto(formatDisplay(e.target.value))}
                    placeholder="$ 0"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                    Fecha del Préstamo *
                  </label>
                  <input
                    type="date"
                    required
                    value={prestamoFecha}
                    onChange={e => setPrestamoFecha(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Cuenta de Origen (de dónde sale el dinero) *
                </label>
                <select
                  required
                  value={prestamoCuentaOrigen}
                  onChange={e => setPrestamoCuentaOrigen(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                >
                  {carterasLiquidas.map(c => (
                    <option key={c.id || c.nombre} value={c.nombre}>
                      {c.icono || '💳'} {c.nombre} (Saldo: {formatCOP(saldos[c.nombre] ?? 0)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Concepto / Nota (Opcional)
                </label>
                <input
                  type="text"
                  value={prestamoNota}
                  onChange={e => setPrestamoNota(e.target.value)}
                  placeholder="Ej: Almuerzo compartido, Uber fin de semana…"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalNewPrestamoOpen(false)}
                  disabled={isSavingPrestamo}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingPrestamo || !prestamoDeudor.trim() || parseAmount(prestamoMonto) <= 0}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 disabled:opacity-40 transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {isSavingPrestamo ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>Registrando…</span>
                    </>
                  ) : (
                    <span>Registrar Préstamo</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Cobro de Préstamo */}
      {prestamoToCobrar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
          onClick={e => {
            if (e.target === e.currentTarget && !isCobrandoPrestamo) {
              haptic();
              setPrestamoToCobrar(null);
            }
          }}
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-sm">
                  <CheckCircle2 size={20} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100">
                    Marcar como Pagado
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Registra la entrada del dinero devuelto
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptic();
                  setPrestamoToCobrar(null);
                }}
                disabled={isCobrandoPrestamo}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            {errorCobro && (
              <div className="mx-4 sm:mx-5 mt-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 text-xs font-semibold">
                {errorCobro}
              </div>
            )}

            <form onSubmit={handleConfirmCobrar} className="p-4 sm:p-5 space-y-3.5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Deudor:</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{prestamoToCobrar.deudor}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Monto a recibir:</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCOP(prestamoToCobrar.monto)}</span>
                </div>
                {prestamoToCobrar.nota && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Concepto:</span>
                    <span className="italic text-slate-700 dark:text-slate-300">{prestamoToCobrar.nota}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Cuenta de Destino (dónde recibes la plata) *
                </label>
                <select
                  required
                  value={cobrarCuentaDestino}
                  onChange={e => setCobrarCuentaDestino(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                >
                  {carterasLiquidas.map(c => (
                    <option key={c.id || c.nombre} value={c.nombre}>
                      {c.icono || '💳'} {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                  Fecha del Pago *
                </label>
                <input
                  type="date"
                  required
                  value={cobrarFechaPago}
                  onChange={e => setCobrarFechaPago(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 transition shadow-sm"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPrestamoToCobrar(null)}
                  disabled={isCobrandoPrestamo}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCobrandoPrestamo || !cobrarCuentaDestino.trim()}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 disabled:opacity-40 transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {isCobrandoPrestamo ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>Procesando…</span>
                    </>
                  ) : (
                    <span>Confirmar Cobro</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
