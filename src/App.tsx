import { useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import { Home, ListOrdered, Wallet, PieChart, LayoutGrid, Plus } from 'lucide-react';
import Header from './components/Header';
import HomeView, { type CarterasFocus } from './components/HomeView';
import MoreView from './components/MoreView';
import { PrivacyProvider } from './context/PrivacyContext';
import AuthGate from './components/AuthGate';
import QuickRegisterModal from './components/QuickRegisterModal';
import TransactionsView from './components/TransactionsView';
import WalletsView from './components/WalletsView';
import BudgetAccordion from './components/BudgetAccordion';
import {
  saveTransaction,
  getTransacciones,
  getQueuedMutations,
  syncOfflineQueue,
  fetchAppData,
  updateTransaction,
  deleteTransaction,
  createTanqueada,
} from './services/api';
import { supabase } from './services/supabase';
import { haptic, getPayrollCycleId } from './utils/format';
import type {
  TabNavegacion,
  TipoTransaccion,
  Transaccion,
  CatalogoItem,
  VehiculoGasolina,
  CarteraInfo,
  PresupuestoItem,
  GastoRecurrente,
  GastoRecurrenteOmitido,
} from './types/finance';
import type { RegisterPreset } from './components/QuickRegister';

function syncCarterasWithSaldos(
  list: CarteraInfo[],
  saldos?: Record<string, number>,
): CarteraInfo[] {
  return list
    .filter(c => c.activa !== false)
    .map(c => {
      const saldoEfectivo = saldos && saldos[c.nombre] !== undefined
        ? saldos[c.nombre]
        : (c.saldoActual ?? c.saldo_actual ?? c.saldo ?? 0);
      return {
        ...c,
        saldo_actual: saldoEfectivo,
        saldoActual: saldoEfectivo,
        saldo: saldoEfectivo,
      };
    });
}

// Lazy loading del módulo analítico pesado para code splitting (~97.5 kB gzip ahorrados)
const AnalyticsView = lazy(() => import('./components/AnalyticsView'));

export type { TabNavegacion };

// Toast notification
interface ToastState {
  msg: string;
  type: 'ok' | 'warn' | 'err';
  id: string;
}

const NAV_TABS: { key: TabNavegacion; label: string; Icon: typeof ListOrdered }[] = [
  { key: 'inicio', label: 'Inicio', Icon: Home },
  { key: 'movimientos', label: 'Movimientos', Icon: ListOrdered },
  { key: 'carteras', label: 'Carteras', Icon: Wallet },
  { key: 'presupuestos', label: 'Presupuestos', Icon: PieChart },
  { key: 'mas', label: 'Más', Icon: LayoutGrid },
];

const VALID_TABS: TabNavegacion[] = ['inicio', 'movimientos', 'carteras', 'presupuestos', 'mas', 'analiticas'];

function readCachedAppData(): any {
  try {
    const raw = localStorage.getItem('finanzas_cached_appdata_v4');
    return raw ? JSON.parse(raw)?.data ?? null : null;
  } catch {
    return null;
  }
}

function MainDashboard() {
  // ── Global transactions state ──────────────────────────────
  const [transacciones, setTransacciones] = useState<Transaccion[]>(() => getTransacciones());

  // ── Global live categories catalog state ───────────────────
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>(() => {
    try {
      const raw = localStorage.getItem('finanzas_cached_appdata_v4');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.catalogo && Array.isArray(parsed.data.catalogo)) {
          return parsed.data.catalogo;
        }
      }
    } catch {
      /* ignore */
    }
    return [];
  });

  // ── Global live wallets state ──────────────────────────────
  const [carteras, setCarteras] = useState<CarteraInfo[]>(() => {
    try {
      const raw = localStorage.getItem('finanzas_cached_appdata_v4');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.carteras && Array.isArray(parsed.data.carteras)) {
          return syncCarterasWithSaldos(parsed.data.carteras as CarteraInfo[], parsed.data.saldos);
        }
      }
    } catch {
      /* ignore */
    }
    return [];
  });

  // ── Presupuestos y gastos recurrentes (para Inicio) ────────
  const [presupuestos, setPresupuestos] = useState<PresupuestoItem[]>(() => {
    const d = readCachedAppData();
    return Array.isArray(d?.presupuestos) ? d.presupuestos : [];
  });
  const [gastosRecurrentes, setGastosRecurrentes] = useState<GastoRecurrente[]>(() => {
    const d = readCachedAppData();
    return Array.isArray(d?.gastosRecurrentes) ? d.gastosRecurrentes : [];
  });
  const [gastosRecurrentesOmitidos, setGastosRecurrentesOmitidos] = useState<GastoRecurrenteOmitido[]>(() => {
    const d = readCachedAppData();
    return Array.isArray(d?.gastosRecurrentesOmitidos) ? d.gastosRecurrentesOmitidos : [];
  });

  // ── Theme ──────────────────────────────────────────────────
  const [tema, setTema] = useState<'dark' | 'light'>(() => {
    try {
      const stored = localStorage.getItem('finanzas_tema_v3');
      if (stored === 'dark' || stored === 'light') return stored;
      return 'light';
    } catch { return 'light'; }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (tema === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    try { localStorage.setItem('finanzas_tema_v3', tema); } catch { /* noop */ }
  }, [tema]);

  const toggleTema = useCallback(() => {
    haptic();
    setTema(t => t === 'dark' ? 'light' : 'dark');
  }, []);

  // ── Network, session & queue ───────────────────────────────
  const [online, setOnline] = useState(navigator.onLine);
  const [sincronizando, setSincronizando] = useState(false);
  const [queueCount, setQueueCount] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  const syncAbortControllerRef = useRef<AbortController | null>(null);

  const triggerSync = useCallback(async (userId: string, isManualOrStartup = false): Promise<number> => {
    if (!userId || !navigator.onLine) return 0;

    // Un AbortController por corrida de sync: abortar cualquier corrida previa
    if (syncAbortControllerRef.current) {
      syncAbortControllerRef.current.abort('Nueva corrida de sincronización iniciada');
    }
    const controller = new AbortController();
    syncAbortControllerRef.current = controller;

    try {
      setSincronizando(true);
      const res = await syncOfflineQueue(controller.signal, { isManualOrStartup });
      const remaining = await getQueuedMutations(userId);
      setQueueCount(remaining.length);
      return res.synced;
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted) {
        console.warn('Error durante sincronización en App:', err);
      }
      return 0;
    } finally {
      if (syncAbortControllerRef.current === controller) {
        syncAbortControllerRef.current = null;
        setSincronizando(false);
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const evaluateUserAndSync = async (userId: string | null) => {
      if (!userId) {
        setQueueCount(0);
        return;
      }
      try {
        const q = await getQueuedMutations(userId);
        if (mounted) setQueueCount(q.length);

        // Disparar sincronización al inicio (startup) solo con sesión resuelta
        if (navigator.onLine && q.length > 0) {
          await triggerSync(userId, true);
        }
      } catch (err) {
        console.warn('Error evaluando cola de usuario:', err);
      }
    };

    // 1. Obtener sesión inicial
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      const uid = session?.user?.id || null;
      setCurrentUserId(uid);
      if (uid) {
        evaluateUserAndSync(uid);
      }
    });

    // 2. Volver a evaluar al cambiar de usuario o evento de auth
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const uid = session?.user?.id || null;
      const prevUid = currentUserIdRef.current;

      if (event === 'SIGNED_OUT' || !uid) {
        // Abortar sync activo al desautenticarse
        syncAbortControllerRef.current?.abort('Usuario desautenticado (SIGNED_OUT)');
        setCurrentUserId(null);
        setQueueCount(0);
        setSincronizando(false);
        return;
      }

      if (prevUid !== uid) {
        // Abortar sync activo ante cambio de identidad
        syncAbortControllerRef.current?.abort('Cambio de usuario en sesión');
        setCurrentUserId(uid);
        evaluateUserAndSync(uid);
      }
    });

    // 3. Manejar reconexión online (solo con sesión resuelta)
    const handleOnline = async () => {
      setOnline(true);
      const uid = currentUserIdRef.current;
      if (!uid) return;
      try {
        const currentQueue = await getQueuedMutations(uid);
        if (currentQueue.length > 0) {
          await triggerSync(uid, false);
        }
      } catch (err) {
        console.warn('Error sincronizando cola al volver a estar online:', err);
      }
    };

    const handleOffline = () => setOnline(false);

    const handleQueueChange = async (e: Event) => {
      const custom = e as CustomEvent<number>;
      const uid = currentUserIdRef.current;
      if (uid) {
        const q = await getQueuedMutations(uid);
        setQueueCount(q.length);
      } else if (typeof custom.detail === 'number') {
        setQueueCount(custom.detail);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('finanzas_queue_updated', handleQueueChange);

    return () => {
      mounted = false;
      // Abortar sync activo en el cleanup del efecto
      syncAbortControllerRef.current?.abort('Efecto desmontado');
      subscription.unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('finanzas_queue_updated', handleQueueChange);
    };
  }, [triggerSync]);

  // ── Navigation (persistencia en F5) ────────────────────────
  const [tab, setTab] = useState<TabNavegacion>(() => {
    try {
      const urlTab = new URLSearchParams(window.location.search).get('tab') as TabNavegacion | null;
      if (urlTab && VALID_TABS.includes(urlTab)) return urlTab;
      const stored = localStorage.getItem('finanzas_active_tab') as TabNavegacion | null;
      if (stored && VALID_TABS.includes(stored)) return stored;
      return 'inicio';
    } catch {
      return 'inicio';
    }
  });
  const [carterasFocus, setCarterasFocus] = useState<CarterasFocus | null>(null);

  const navigateTo = useCallback((next: TabNavegacion, focus?: CarterasFocus) => {
    setCarterasFocus(next === 'carteras' ? (focus ?? null) : null);
    setTab(next);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('finanzas_active_tab', tab);
    } catch {
      /* ignore */
    }
  }, [tab]);

  // Limpia ?action=/?tab= tras consumirlos (shortcuts de PWA)
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('action') || url.searchParams.has('tab')) {
        url.searchParams.delete('action');
        url.searchParams.delete('tab');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    } catch {
      /* noop */
    }
  }, []);

  // ── Modal de registro ──────────────────────────────────────
  const [isRegisterOpen, setIsRegisterOpen] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('action') === 'register';
    } catch {
      return false;
    }
  });
  const [registerPreset, setRegisterPreset] = useState<RegisterPreset | null>(null);
  const [openModalCount, setOpenModalCount] = useState(0);

  useEffect(() => {
    const onModalToggle = (e: Event) => {
      const delta = Number((e as CustomEvent<number>).detail) || 0;
      setOpenModalCount(prev => Math.max(0, prev + delta));
    };
    window.addEventListener('finanzas_modal_toggle', onModalToggle);
    return () => window.removeEventListener('finanzas_modal_toggle', onModalToggle);
  }, []);

  const openRegister = useCallback((preset?: RegisterPreset | null) => {
    setRegisterPreset(preset ?? null);
    setIsRegisterOpen(true);
  }, []);

  const closeRegister = useCallback(() => {
    setIsRegisterOpen(false);
    setRegisterPreset(null);
  }, []);

  // ── Toast con Cleanup Seguro de Timer ──────────────────────
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, type: ToastState['type'] = 'ok') => {
    const id = crypto.randomUUID();
    setToast({ msg, type, id });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const duration = type === 'err' ? 6500 : 3500;
    toastTimerRef.current = setTimeout(() => {
      setToast(prev => (prev?.id === id ? null : prev));
    }, duration);
  }, []);

  useEffect(() => {
    const handleSyncError = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (custom.detail) {
        showToast(custom.detail, 'err');
      }
    };
    window.addEventListener('supabase-sync-error', handleSyncError);
    return () => {
      window.removeEventListener('supabase-sync-error', handleSyncError);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, [showToast]);

  // ── Refresh app data con Contador de Generación ────────────
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshGenRef = useRef(0);

  const refreshData = useCallback(async (force = false) => {
    const gen = ++refreshGenRef.current;
    try {
      const data = await fetchAppData(force);
      if (gen === refreshGenRef.current) {
        if (data?.transacciones) {
          setTransacciones(data.transacciones);
        }
        if (data?.catalogo) {
          setCatalogo(data.catalogo);
        }
        if (data?.carteras) {
          setCarteras(syncCarterasWithSaldos(data.carteras, data.saldos));
        }
        if (data?.presupuestos) {
          setPresupuestos(data.presupuestos);
        }
        if (data?.gastosRecurrentes) {
          setGastosRecurrentes(data.gastosRecurrentes);
        }
        if (data?.gastosRecurrentesOmitidos) {
          setGastosRecurrentesOmitidos(data.gastosRecurrentesOmitidos);
        }
      }
    } catch (err) {
      console.error('Error sincronizando datos:', err);
    }
  }, []);

  const handleForceRefresh = useCallback(async () => {
    setIsRefreshing(true);
    haptic(30);
    try {
      try {
        localStorage.removeItem('finanzas_appdata_cache_v3');
        localStorage.removeItem('finanzas_cached_appdata_v4');
      } catch {
        /* noop */
      }

      // Filtrar llaves selectivamente con key.startsWith('finanzas-pwa-')
      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cacheKeys = await window.caches.keys();
          await Promise.all(
            cacheKeys
              .filter(k => k.startsWith('finanzas-pwa-'))
              .map(k => window.caches.delete(k))
          );
        } catch (cErr) {
          console.warn('Error purgando caches:', cErr);
        }
      }

      const uid = currentUserIdRef.current;
      if (uid) {
        const q = await getQueuedMutations(uid);
        if (q.length > 0) {
          await triggerSync(uid, true);
        }
      }

      await refreshData(true);
      showToast('Datos sincronizados y caché purgada', 'ok');
    } catch (err) {
      console.error('Error durante la sincronización limpia:', err);
      showToast('Error al sincronizar datos', 'err');
    } finally {
      setIsRefreshing(false);
    }
  }, [refreshData, showToast, triggerSync]);

  // ── Update transaction (Optimistic + Realtime) ─────────────
  const handleUpdateTransaction = useCallback(async (id: number | string, updated: Partial<Transaccion>): Promise<void> => {
    haptic(40);
    setTransacciones(prev => prev.map(t => {
      if (String(t.id) === String(id)) {
        const cuentaFinal = updated.cuenta || t.cuenta;
        return {
          ...t,
          ...updated,
          monto: updated.monto !== undefined ? Number(updated.monto) : t.monto,
          categoria: updated.macroCategoria || updated.categoria || t.categoria,
          macroCategoria: updated.macroCategoria || updated.categoria || t.macroCategoria,
          subcategoria: updated.subcategoria || t.subcategoria,
          cuenta: cuentaFinal,
          cuentaOrigen: updated.tipo === 'GASTO' ? cuentaFinal : (updated.cuentaOrigen ?? t.cuentaOrigen),
          cuentaDestino: updated.tipo === 'INGRESO' ? cuentaFinal : (updated.cuentaDestino ?? t.cuentaDestino),
          comentario: updated.comentario !== undefined ? updated.comentario : t.comentario,
          detalle: updated.detalle !== undefined ? updated.detalle : t.detalle,
          fecha: updated.fecha ?? t.fecha,
          ciclo: updated.ciclo ?? (updated.fecha ? getPayrollCycleId(updated.fecha) : t.ciclo),
        };
      }
      return t;
    }).sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()));

    try {
      const ok = await updateTransaction(id, updated);
      if (ok) {
        showToast('Movimiento actualizado', 'ok');
      } else {
        showToast('Error al actualizar movimiento', 'err');
      }
      await fetchAppData(true);
    } catch (err) {
      console.error('Error al actualizar transacción:', err);
      showToast('Error al actualizar movimiento', 'err');
      await fetchAppData(true);
    }
  }, [showToast]);

  // ── Delete transaction (CORRECCIÓN E: Feedback honesto síncrono vs encolado) ──
  const handleDeleteTransaction = useCallback(async (id: number | string): Promise<boolean> => {
    haptic(50);
    setTransacciones(prev => prev.filter(t => String(t.id) !== String(id)));
    try {
      const deletedRemotely = await deleteTransaction(id);
      if (deletedRemotely) {
        showToast('Movimiento eliminado y revertido', 'ok');
        await fetchAppData(true);
      } else {
        showToast('Eliminación encolada (pendiente de sincronizar)', 'warn');
      }
      return deletedRemotely;
    } catch (err) {
      console.error('Error al eliminar transacción:', err);
      showToast('Error al eliminar movimiento', 'err');
      await fetchAppData(true);
      return false;
    }
  }, [showToast]);

  // ── Save transaction (UUID + Contingencia) ──────────────────
  const [saving, setSaving] = useState(false);

  const handleSave = useCallback(async (payload: {
    id?: string;
    tipo: TipoTransaccion;
    monto: number;
    categoria: string;
    subcategoria: string;
    cuenta: string;
    cuentaDestino?: string;
    cuentaOrigen?: string;
    macroCategoria?: string;
    macro?: string;
    sub?: string;
    comentario?: string;
    detalle?: string;
    fecha?: string;
    ciclo?: string;
    tanqueada?: {
      vehiculo: VehiculoGasolina;
      kilometraje?: number | null;
      galones?: number | null;
      precio_galon?: number | null;
      tanque_lleno: boolean;
      estacion?: string | null;
      nota?: string | null;
    };
  }) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || !session.user?.id) {
      showToast('42501: Sesión requerida para registrar movimientos', 'err');
      return;
    }

    setSaving(true);
    const txId = payload.id || crypto.randomUUID();
    const { tanqueada: tanqueadaData, ...cleanPayload } = payload;
    const txFecha = cleanPayload.fecha || new Date().toISOString();
    const txCiclo = cleanPayload.ciclo || getPayrollCycleId(txFecha);
    const tx: Transaccion = {
      id: txId,
      user_id: session.user.id,
      sincronizado: false,
      ...cleanPayload,
      fecha: txFecha,
      ciclo: txCiclo,
    };

    setTransacciones(prev =>
      [tx, ...prev.filter(t => String(t.id) !== String(tx.id))]
        .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
    );

    try {
      await saveTransaction(tx);
      if (tanqueadaData) {
        await createTanqueada({
          ...tanqueadaData,
          monto: payload.monto,
          fecha: tx.fecha,
          transaccion_id: String(tx.id),
        }).catch(err => console.warn('Error vinculando tanqueada:', err));
      }
      showToast(`${payload.tipo} guardado — $${payload.monto.toLocaleString('es-CO')}`, 'ok');
      refreshData(true);
    } catch (err: any) {
      const q = await getQueuedMutations(currentUserIdRef.current || undefined);
      setQueueCount(q.length);
      const errMsg = err?.message || 'Guardado offline · se enviará al reconectar';
      showToast(errMsg, 'warn');
    } finally {
      const q = await getQueuedMutations(currentUserIdRef.current || undefined);
      setQueueCount(q.length);
      setSaving(false);
    }
  }, [refreshData, showToast]);

  // ── Initial sync, Realtime con Debounce de 150ms y Service Worker
  const realtimeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerDebouncedRefresh = useCallback(() => {
    if (realtimeDebounceRef.current) {
      clearTimeout(realtimeDebounceRef.current);
    }
    realtimeDebounceRef.current = setTimeout(() => {
      fetchAppData(true);
    }, 150);
  }, []);

  useEffect(() => {
    refreshData(false);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(console.warn);
    }

    const channel = supabase.channel('finanzas-live')
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'transacciones' }, (payload) => {
        const deletedId = (payload.old as { id?: number | string })?.id;
        if (deletedId !== undefined && deletedId !== null) {
          setTransacciones(prev => prev.filter(t => String(t.id) !== String(deletedId)));
        }
        triggerDebouncedRefresh();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transacciones' }, (payload) => {
        if (payload.new) {
          const row = payload.new as any;
          const mapped: Transaccion = {
            id: row.id ?? crypto.randomUUID(),
            fecha: row.fecha || new Date().toISOString(),
            tipo: row.tipo,
            monto: Number(row.monto) || 0,
            categoria: row.macro_categoria || '',
            macroCategoria: row.macro_categoria || '',
            macro: row.macro_categoria || '',
            subcategoria: row.subcategoria || '',
            sub: row.subcategoria || '',
            cuenta: row.cuenta || row.cuenta_origen || '',
            cuentaOrigen: row.cuenta_origen || undefined,
            cuentaDestino: row.cuenta_destino || undefined,
            detalle: row.detalle || '',
            comentario: row.detalle || '',
            ciclo: row.ciclo || undefined,
            sincronizado: true,
          };
          setTransacciones(prev => {
            if (prev.some(t => String(t.id) === String(mapped.id))) return prev;
            return [mapped, ...prev];
          });
        }
        triggerDebouncedRefresh();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'transacciones' }, (payload) => {
        if (payload.new) {
          const row = payload.new as any;
          setTransacciones(prev => prev.map(t => {
            if (String(t.id) === String(row.id)) {
              return {
                ...t,
                tipo: row.tipo ?? t.tipo,
                monto: row.monto != null ? Number(row.monto) : t.monto,
                categoria: row.macro_categoria ?? t.categoria,
                macroCategoria: row.macro_categoria ?? t.macroCategoria,
                subcategoria: row.subcategoria ?? t.subcategoria,
                cuenta: row.cuenta ?? t.cuenta,
                cuentaOrigen: row.cuenta_origen ?? t.cuentaOrigen,
                cuentaDestino: row.cuenta_destino ?? t.cuentaDestino,
                detalle: row.detalle ?? t.detalle,
                comentario: row.detalle ?? t.comentario,
                fecha: row.fecha ?? t.fecha,
                ciclo: row.ciclo ?? t.ciclo,
              };
            }
            return t;
          }));
        }
        triggerDebouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carteras' }, () => {
        triggerDebouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'catalogo_categorias' }, () => {
        triggerDebouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gastos_recurrentes_omitidos' }, () => {
        triggerDebouncedRefresh();
      })
      .subscribe();

    const handleTxUpdated = (e: Event) => {
      const custom = e as CustomEvent<Transaccion[]>;
      if (custom.detail) {
        setTransacciones(custom.detail);
      }
    };
    window.addEventListener('finanzas_transacciones_updated', handleTxUpdated);

    const handleAppDataUpdated = (e: Event) => {
      const custom = e as CustomEvent<{
        catalogo?: CatalogoItem[];
        transacciones?: Transaccion[];
        carteras?: CarteraInfo[];
        saldos?: Record<string, number>;
        presupuestos?: PresupuestoItem[];
        gastosRecurrentes?: GastoRecurrente[];
        gastosRecurrentesOmitidos?: GastoRecurrenteOmitido[];
      }>;
      if (custom.detail?.catalogo) {
        setCatalogo(custom.detail.catalogo);
      }
      if (custom.detail?.presupuestos) {
        setPresupuestos(custom.detail.presupuestos);
      }
      if (custom.detail?.gastosRecurrentes) {
        setGastosRecurrentes(custom.detail.gastosRecurrentes);
      }
      if (custom.detail?.gastosRecurrentesOmitidos) {
        setGastosRecurrentesOmitidos(custom.detail.gastosRecurrentesOmitidos);
      }
      if (custom.detail?.carteras) {
        setCarteras(syncCarterasWithSaldos(custom.detail.carteras, custom.detail.saldos));
      } else if (custom.detail?.saldos) {
        setCarteras(prev => syncCarterasWithSaldos(prev, custom.detail.saldos));
      }
    };
    window.addEventListener('finanzas_appdata_updated', handleAppDataUpdated);

    const handleSaldosUpdated = (e: Event) => {
      const custom = e as CustomEvent<Record<string, number>>;
      if (custom.detail) {
        setCarteras(prev => syncCarterasWithSaldos(prev, custom.detail));
      }
    };
    window.addEventListener('finanzas_saldos_updated', handleSaldosUpdated);

    return () => {
      if (realtimeDebounceRef.current) {
        clearTimeout(realtimeDebounceRef.current);
      }
      supabase.removeChannel(channel);
      window.removeEventListener('finanzas_transacciones_updated', handleTxUpdated);
      window.removeEventListener('finanzas_appdata_updated', handleAppDataUpdated);
      window.removeEventListener('finanzas_saldos_updated', handleSaldosUpdated);
    };
  }, [refreshData, triggerDebouncedRefresh]);

  // ── Render ─────────────────────────────────────────────────
  const TOAST_BG: Record<ToastState['type'], string> = {
    ok: 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-900/90 dark:border-emerald-700 dark:text-emerald-100 shadow-md',
    warn: 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-900/90 dark:border-amber-700 dark:text-amber-100 shadow-md',
    err: 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-900/90 dark:border-rose-700 dark:text-rose-100 shadow-md',
  };

  return (
    <>
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-2xl border text-xs font-semibold animate-slide-up transition max-w-[92vw] text-center break-words ${TOAST_BG[toast.type]}`}
          role="status"
          aria-live="polite"
        >
          {toast.msg}
        </div>
      )}

      {/* Modal de Registro Rápido */}
      <QuickRegisterModal
        open={isRegisterOpen}
        onClose={closeRegister}
        onSave={handleSave}
        saving={saving}
        catalogo={catalogo}
        carteras={carteras}
        preset={registerPreset}
      />

      {/* App shell con scroll vertical natural en PC y móvil */}
      <div className="flex flex-col min-h-screen min-h-[100dvh] bg-[#F8FAFC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100">
        <Header
          tema={tema}
          onTemaToggle={toggleTema}
          online={online}
          sincronizando={sincronizando}
          queueCount={queueCount}
          tabActiva={tab}
          onForceRefresh={handleForceRefresh}
          isRefreshing={isRefreshing}
        />

        {/* Main scrollable area con scroll natural en PC y seguro en móvil */}
        <main className="flex-1 w-full md:overflow-visible overflow-y-auto overscroll-y-contain pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
          {tab === 'inicio' && (
            <HomeView
              transacciones={transacciones}
              carteras={carteras}
              presupuestos={presupuestos}
              gastosRecurrentes={gastosRecurrentes}
              gastosRecurrentesOmitidos={gastosRecurrentesOmitidos}
              catalogo={catalogo}
              cicloActivo={getPayrollCycleId()}
              onNavigate={navigateTo}
              onOpenRegister={openRegister}
            />
          )}
          {tab === 'mas' && (
            <MoreView
              transacciones={transacciones}
              tema={tema}
              onTemaToggle={toggleTema}
              onNavigate={navigateTo}
            />
          )}
          {tab === 'movimientos' && (
            <TransactionsView
              transacciones={transacciones}
              onDeleteTransaction={handleDeleteTransaction}
              onUpdateTransaction={handleUpdateTransaction}
              onOpenRegister={() => openRegister()}
              onNavigateToRegister={() => openRegister()}
              catalogo={catalogo}
              gastosRecurrentes={gastosRecurrentes}
              gastosRecurrentesOmitidos={gastosRecurrentesOmitidos}
            />
          )}
          {tab === 'carteras' && (
            <WalletsView
              focusSection={carterasFocus}
              onFocusHandled={() => setCarterasFocus(null)}
              onOpenRegister={openRegister}
            />
          )}
          {tab === 'presupuestos' && <BudgetAccordion transacciones={transacciones} />}
          {tab === 'analiticas' && (
            <Suspense
              fallback={
                <div className="flex flex-col gap-4 p-4 max-w-lg mx-auto animate-pulse">
                  <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
                  <div className="h-44 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
                  <div className="h-60 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
                </div>
              }
            >
              <AnalyticsView
                transacciones={transacciones}
                gastosRecurrentes={gastosRecurrentes}
                gastosRecurrentesOmitidos={gastosRecurrentesOmitidos}
                onNavigateToBudgets={() => navigateTo('presupuestos')}
              />
            </Suspense>
          )}
        </main>

        {/* FAB global: registrar movimiento */}
        {!isRegisterOpen && openModalCount === 0 && (
          <button
            type="button"
            onClick={() => { haptic(); openRegister(); }}
            className="fixed right-4 z-40 rounded-full w-14 h-14 bg-blue-600 hover:bg-blue-700 text-white shadow-lg flex items-center justify-center cursor-pointer transition-colors bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
            aria-label="Registrar movimiento"
          >
            <Plus size={26} strokeWidth={2.5} />
          </button>
        )}

        {/* Bottom navigation bar: 5 pestañas */}
        <nav
          className="
            fixed bottom-0 inset-x-0 z-40
            bg-white/95 dark:bg-[#131B2E]/95 backdrop-blur-md
            border-t border-slate-200/80 dark:border-slate-800
            shadow-[0_-4px_24px_rgba(0,0,0,0.03)]
            flex items-center justify-around
            px-2
            pb-[env(safe-area-inset-bottom)]
            pt-2
          "
          aria-label="Navegación principal"
        >
          {NAV_TABS.map(({ key, label, Icon }) => {
            const active = tab === key || (key === 'mas' && tab === 'analiticas');
            return (
              <button
                key={key}
                type="button"
                onClick={() => { haptic(); navigateTo(key); }}
                className={`
                  flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl
                  transition-all duration-150 flex-1 min-w-0 cursor-pointer
                  ${active
                    ? 'text-slate-900 dark:text-slate-100 font-bold'
                    : 'text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}
                `}
                aria-current={active ? 'page' : undefined}
                aria-label={label}
              >
                <div className={`p-1 rounded-xl transition-colors ${active ? 'bg-slate-100 dark:bg-slate-800' : ''}`}>
                  <Icon size={19} strokeWidth={active ? 2.5 : 1.8} />
                </div>
                <span className="text-[10px] font-semibold">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}

export default function App() {
  return (
    <PrivacyProvider>
      <AuthGate>
        <MainDashboard />
      </AuthGate>
    </PrivacyProvider>
  );
}
