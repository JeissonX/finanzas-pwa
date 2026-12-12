import { useState, useCallback, useEffect, useMemo } from "react";
import { ChevronDown, X, Wallet, CreditCard, AlertTriangle, Calendar } from "lucide-react";
import type {
  TipoTransaccion,
  CarteraInfo,
  CatalogoItem,
  VehiculoGasolina,
  Tanqueada,
} from "../types/finance";
import type { AppData } from "../services/api";
import {
  CATALOG_GASTOS,
  CATALOG_INGRESOS,
  CATALOG_TRANSFERENCIAS,
  CARTERAS,
  PAYMENT_RULES,
} from "../data/catalog";
import { formatDisplay, parseAmount, formatCOP, haptic } from "../utils/format";
import {
  getTodayBogotaStr,
  buildBogotaIsoFromDateStr,
  computeCycleForDateStr,
} from "../utils/periodFilter";

export interface RegisterPreset {
  tipo?: TipoTransaccion;
  cuenta?: string;
  cuentaDestino?: string;
  subcategoria?: string;
  monto?: number;
}

interface QuickRegisterProps {
  onSave: (payload: {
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
  }) => Promise<void>;
  saving: boolean;
  onSuccess?: () => void;
  onClose?: () => void;
  catalogo?: CatalogoItem[];
  carteras?: CarteraInfo[];
  preset?: RegisterPreset | null;
}

const TABS: { key: TipoTransaccion; label: string }[] = [
  { key: "GASTO", label: "GASTO" },
  { key: "INGRESO", label: "INGRESO" },
  { key: "TRANSFERENCIA", label: "TRANSF." },
];

const TAB_ACCENT: Record<TipoTransaccion, string> = {
  GASTO:
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 shadow-sm font-bold",
  INGRESO:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 shadow-sm font-bold",
  TRANSFERENCIA:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 shadow-sm font-bold",
  AJUSTE:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 shadow-sm font-bold",
};

const MACRO_ICONS: Record<string, string> = {
  Alimentación: "🛒",
  Transporte: "⛽",
  "Vivienda y Servicios": "🏠",
  "Vivienda / Hogar": "🏠",
  Vivienda: "🏠",
  "Servicios Públicos": "💡",
  Servicios: "💡",
  "Salud y Bienestar": "🏋️",
  Mascota: "🐾",
  "Ocio y Suscripciones": "🎉",
  "Ocio y Viajes": "✈️",
  Suscripciones: "📱",
  "Inversión y Ahorro": "📈",
  "Pago Deuda": "🚗",
  "Deudas Mazda 2": "🚗",
  Varios: "📦",
  "Ingresos Laborales": "💼",
  "Ingresos Agencia": "🚀",
  "Rentas del Capital": "💰",
  "Otros Ingresos": "💰",
  "Movimientos Propios": "🔄",
};

function getMacroIcon(macro: string, fallbackTipo: TipoTransaccion): string {
  if (MACRO_ICONS[macro]) return MACRO_ICONS[macro];
  const cat = [
    ...CATALOG_GASTOS,
    ...CATALOG_INGRESOS,
    ...CATALOG_TRANSFERENCIAS,
  ].find((c) => c.nombre === macro);
  if (cat?.icono) return cat.icono;
  return fallbackTipo === "INGRESO"
    ? "💰"
    : fallbackTipo === "TRANSFERENCIA"
      ? "🔄"
      : "📊";
}

function normalizeWalletText(value?: string | null): string {
  return (value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function isLoanDebt(c: CarteraInfo): boolean {
  const t = normalizeWalletText(c.tipo);
  const n = normalizeWalletText(c.nombre);
  if (
    t === "prestamo" ||
    t === "deuda" ||
    t.includes("consumo") ||
    t.includes("prestamo") ||
    t.includes("deuda")
  ) {
    return true;
  }
  if (n.includes("mazda") || n.includes("prestamo")) {
    return true;
  }
  const looksLikeCard =
    t === "credito" ||
    t.includes("tarjeta") ||
    n.includes("tarjeta") ||
    n.includes("tc ") ||
    /\btc\b/.test(n) ||
    n.includes("rappicard");
  return n.includes("credito") && !looksLikeCard;
}

function isCreditCard(c: CarteraInfo): boolean {
  if (isLoanDebt(c)) return false;
  const t = normalizeWalletText(c.tipo);
  const n = normalizeWalletText(c.nombre);
  return (
    t === "credito" ||
    t.includes("tarjeta") ||
    t.includes("credito") ||
    n.includes("tarjeta") ||
    n.includes("tc ") ||
    /\btc\b/.test(n) ||
    n.includes("rappicard") ||
    n.includes("credito")
  );
}

function getWalletBalance(c: CarteraInfo): number {
  const raw = c.saldoActual ?? c.saldo_actual ?? c.saldo ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.trunc(num) : 0;
}

function getWalletCreditLimit(c: CarteraInfo): number {
  if (c.limite_credito == null) return 0;
  const num = Number(c.limite_credito);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : 0;
}

function mergeCarterasWithSaldos(
  list: CarteraInfo[],
  saldos?: Record<string, number>,
): CarteraInfo[] {
  return list
    .filter((c) => c.activa !== false)
    .map((c) => {
      const saldoSync =
        saldos && saldos[c.nombre] !== undefined
          ? saldos[c.nombre]
          : getWalletBalance(c);
      return {
        ...c,
        saldo_actual: saldoSync,
        saldoActual: saldoSync,
        saldo: saldoSync,
      };
    });
}

type PreviewTone = "neutral" | "positive" | "warning" | "danger";
type PreviewRole = "origin" | "destination" | "debt_destination" | "income";

interface WalletProjection {
  iconKind: "wallet" | "card" | "alert";
  currentLabel: string;
  currentText: string;
  projectedText?: string;
  alertBadge?: string;
  tone: PreviewTone;
}

function computeWalletProjection(
  cartera: CarteraInfo | undefined,
  monto: number,
  role: PreviewRole,
): WalletProjection | null {
  if (!cartera) return null;

  const saldoActual = getWalletBalance(cartera);
  const limiteCredito = getWalletCreditLimit(cartera);
  const isCard = isCreditCard(cartera);
  const isDebt = isLoanDebt(cartera);
  const hasAmount = monto > 0;

  if (role === "origin") {
    if (isCard && limiteCredito > 0) {
      // Misma convención de CreditCardCycleModal: saldo_actual negativo representa deuda acumulada
      const saldoConsumido = saldoActual < 0 ? Math.abs(saldoActual) : 0;
      const cupoDisponible = Math.max(0, limiteCredito - saldoConsumido);
      const cupoProyectado = cupoDisponible - monto;

      if (!hasAmount) {
        return {
          iconKind: "card",
          currentLabel: "Cupo disp.:",
          currentText: formatCOP(cupoDisponible),
          tone: "neutral",
        };
      }

      const isExceeded = cupoProyectado < 0;
      const isLowCredit = !isExceeded && cupoProyectado < limiteCredito * 0.2;

      return {
        iconKind: isExceeded || isLowCredit ? "alert" : "card",
        currentLabel: "Cupo:",
        currentText: formatCOP(cupoDisponible),
        projectedText: formatCOP(cupoProyectado),
        alertBadge: isExceeded ? "Excede cupo" : undefined,
        tone: isExceeded ? "danger" : isLowCredit ? "warning" : "neutral",
      };
    }

    if (isCard || isDebt) {
      const deudaActual = saldoActual < 0 ? Math.abs(saldoActual) : 0;
      const deudaProyectada = Math.max(0, -(saldoActual - monto));

      if (!hasAmount) {
        return {
          iconKind: isCard ? "card" : "wallet",
          currentLabel: "Deuda actual:",
          currentText: formatCOP(deudaActual),
          tone: "neutral",
        };
      }

      return {
        iconKind: isCard ? "card" : "wallet",
        currentLabel: "Deuda:",
        currentText: formatCOP(deudaActual),
        projectedText: formatCOP(deudaProyectada),
        tone: "neutral",
      };
    }

    const saldoProyectado = saldoActual - monto;

    if (!hasAmount) {
      return {
        iconKind: "wallet",
        currentLabel: "Saldo actual:",
        currentText: formatCOP(saldoActual),
        tone: "neutral",
      };
    }

    const isOverdraft = saldoProyectado < 0;

    return {
      iconKind: isOverdraft ? "alert" : "wallet",
      currentLabel: "Saldo:",
      currentText: formatCOP(saldoActual),
      projectedText: formatCOP(saldoProyectado),
      alertBadge: isOverdraft ? "Sobregiro" : undefined,
      tone: isOverdraft ? "danger" : "neutral",
    };
  }

  // Destinos que reciben abono o ingreso (amortización de deuda, transferencia destino o ingreso)
  if (isCard || isDebt) {
    const deudaActual = saldoActual < 0 ? Math.abs(saldoActual) : 0;
    const nuevoSaldo = saldoActual + monto;
    const deudaProyectada = nuevoSaldo < 0 ? Math.abs(nuevoSaldo) : 0;

    if (!hasAmount) {
      return {
        iconKind: isCard ? "card" : "wallet",
        currentLabel: "Deuda actual:",
        currentText: formatCOP(deudaActual),
        tone: "neutral",
      };
    }

    if (deudaActual > 0) {
      return {
        iconKind: isCard ? "card" : "wallet",
        currentLabel: "Deuda:",
        currentText: formatCOP(deudaActual),
        projectedText:
          deudaProyectada === 0 ? "$0 (Saldada)" : formatCOP(deudaProyectada),
        tone: "positive",
      };
    }

    return {
      iconKind: isCard ? "card" : "wallet",
      currentLabel: "Saldo:",
      currentText: formatCOP(saldoActual),
      projectedText: formatCOP(nuevoSaldo),
      tone: "positive",
    };
  }

  const saldoProyectado = saldoActual + monto;

  if (!hasAmount) {
    return {
      iconKind: "wallet",
      currentLabel: "Saldo actual:",
      currentText: formatCOP(saldoActual),
      tone: "neutral",
    };
  }

  return {
    iconKind: "wallet",
    currentLabel: "Saldo:",
    currentText: formatCOP(saldoActual),
    projectedText: formatCOP(saldoProyectado),
    tone: "positive",
  };
}

const PREVIEW_TONE_CLASSES: Record<
  PreviewTone,
  { container: string; projected: string; icon: string; badge: string }
> = {
  neutral: {
    container:
      "bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300",
    projected: "text-slate-900 dark:text-slate-100",
    icon: "text-slate-400 dark:text-slate-500",
    badge: "",
  },
  positive: {
    container:
      "bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/90 dark:border-emerald-900/80 text-emerald-800 dark:text-emerald-300",
    projected: "text-emerald-700 dark:text-emerald-400",
    icon: "text-emerald-600 dark:text-emerald-400",
    badge: "",
  },
  warning: {
    container:
      "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300",
    projected: "text-amber-800 dark:text-amber-300",
    icon: "text-amber-600 dark:text-amber-400",
    badge: "",
  },
  danger: {
    container:
      "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400",
    projected: "text-rose-700 dark:text-rose-400",
    icon: "text-rose-600 dark:text-rose-400",
    badge:
      "bg-rose-100 dark:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800",
  },
};

function WalletBalancePreview({
  projection,
}: {
  projection: WalletProjection | null;
}) {
  if (!projection) return null;

  const styles = PREVIEW_TONE_CLASSES[projection.tone];
  const Icon =
    projection.iconKind === "alert"
      ? AlertTriangle
      : projection.iconKind === "card"
        ? CreditCard
        : Wallet;

  return (
    <div
      className={`flex items-center justify-between gap-2 h-8 text-[11px] sm:text-xs rounded-xl px-3 py-1.5 border mt-1.5 tabular-nums transition-colors duration-150 ${styles.container}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-1.5 min-w-0 truncate">
        <Icon
          size={13}
          className={`flex-shrink-0 ${styles.icon}`}
          aria-hidden="true"
        />
        <span className="truncate">
          <span className="opacity-85">{projection.currentLabel}</span>{" "}
          <span className="font-semibold">{projection.currentText}</span>
        </span>
      </div>

      {projection.projectedText !== undefined && (
        <div className="flex items-center gap-1.5 flex-shrink-0 whitespace-nowrap">
          <span className="opacity-70" aria-hidden="true">
            →
          </span>
          <span className={`font-semibold ${styles.projected}`}>
            <span
              className={
                projection.alertBadge
                  ? "hidden min-[390px]:inline font-normal opacity-85"
                  : "font-normal opacity-85"
              }
            >
              Quedaría:{" "}
            </span>
            {projection.projectedText}
          </span>
          {projection.alertBadge && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none ${styles.badge}`}
            >
              {projection.alertBadge}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function QuickRegister({
  onSave,
  saving,
  onSuccess,
  catalogo,
  carteras,
  preset,
}: QuickRegisterProps) {
  const [tipo, setTipo] = useState<TipoTransaccion>(() => preset?.tipo || "GASTO");
  const [display, setDisplay] = useState(() =>
    preset?.monto && preset.monto > 0 ? formatDisplay(String(Math.trunc(preset.monto))) : "0",
  );
  const [categoria, setCategoria] = useState(() =>
    preset?.tipo === "TRANSFERENCIA" ? "Movimientos Propios" : "Alimentación",
  );
  const [subcategoria, setSubcategoria] = useState(() =>
    preset?.subcategoria || (preset?.tipo === "TRANSFERENCIA" ? "Entre Cuentas Propias" : "Mercado del Hogar"),
  );
  const [cuenta, setCuenta] = useState(() =>
    preset?.cuenta || (preset?.tipo === "TRANSFERENCIA" ? "Lulo Principal (Cuenta)" : "TC Lulo Bank"),
  );
  const [cuentaDestino, setCuentaDestino] = useState(() =>
    preset?.cuentaDestino || "Lulo Principal (Cuenta)",
  );
  const [cuentaDestinoDeuda, setCuentaDestinoDeuda] = useState<string>(
    "Crédito Mazda 2 (Lulo)",
  );
  const [comentario, setComentario] = useState("");
  const [todayBogota, setTodayBogota] = useState<string>(() => getTodayBogotaStr());
  const [fecha, setFecha] = useState<string>(() => getTodayBogotaStr());
  const [fechaError, setFechaError] = useState<string | null>(null);

  useEffect(() => {
    const syncToday = () => {
      const nextToday = getTodayBogotaStr();
      setTodayBogota((prevToday) => {
        if (nextToday !== prevToday) {
          setFecha((prevFecha) => (prevFecha === prevToday ? nextToday : prevFecha));
          return nextToday;
        }
        return prevToday;
      });
    };
    window.addEventListener("focus", syncToday);
    document.addEventListener("visibilitychange", syncToday);
    return () => {
      window.removeEventListener("focus", syncToday);
      document.removeEventListener("visibilitychange", syncToday);
    };
  }, []);

  // Estado para captura opcional de tanqueada de gasolina
  const [gasolinaVehiculoOverride, setGasolinaVehiculoOverride] = useState<VehiculoGasolina | null>(null);
  const [gasolinaKm, setGasolinaKm] = useState("");
  const [gasolinaGalones, setGasolinaGalones] = useState("");
  const [gasolinaTanqueLleno, setGasolinaTanqueLleno] = useState(true);
  const [gasolinaEstacion, setGasolinaEstacion] = useState("");

  // Histórico de tanqueadas para referencia del último odómetro
  const [tanqueadasList, setTanqueadasList] = useState<Tanqueada[]>(() => {
    try {
      const raw = localStorage.getItem("finanzas_cached_appdata_v4");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.tanqueadas && Array.isArray(parsed.data.tanqueadas)) {
          return parsed.data.tanqueadas;
        }
      }
    } catch {
      /* ignore */
    }
    return [];
  });

  // Catálogo dinámico unificado con fallback a caché local
  const [internalCatalogo, setInternalCatalogo] = useState<CatalogoItem[]>(
    () => {
      if (catalogo && catalogo.length > 0) return catalogo;
      try {
        const raw = localStorage.getItem("finanzas_cached_appdata_v4");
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
    },
  );

  useEffect(() => {
    if (catalogo && catalogo.length > 0) {
      setInternalCatalogo(catalogo);
    }
  }, [catalogo]);

  // Carteras dinámicas desde AppData con fallback local (únicamente activas)
  const [internalCarteras, setInternalCarteras] = useState<CarteraInfo[]>(() => {
    try {
      const raw = localStorage.getItem("finanzas_cached_appdata_v4");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.carteras && parsed.data.carteras.length > 0) {
          return mergeCarterasWithSaldos(
            parsed.data.carteras as CarteraInfo[],
            parsed.data.saldos,
          );
        }
      }
    } catch {
      /* ignore */
    }
    return CARTERAS.filter((c) => c.activa !== false).map((c) => ({
      id: c.id,
      nombre: c.nombre,
      tipo: c.tipo,
      icono: c.icono,
      saldo: c.saldo ?? 0,
      saldo_actual: c.saldo ?? 0,
      saldoActual: c.saldo ?? 0,
      limite_credito: c.limite_credito ?? null,
      permite_gasto: ![
        "Lulo Bolsillo - Ahorro",
        "Lulo Bolsillo - Vacaciones",
        "Crédito Mazda 2 (Lulo)",
      ].includes(c.nombre),
      activa: true,
    }));
  });

  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const custom = e as CustomEvent<AppData>;
      if (custom.detail?.carteras && custom.detail.carteras.length > 0) {
        setInternalCarteras(
          mergeCarterasWithSaldos(custom.detail.carteras, custom.detail.saldos),
        );
      } else if (custom.detail?.saldos) {
        setInternalCarteras((prev) =>
          mergeCarterasWithSaldos(prev, custom.detail.saldos),
        );
      }
      if (custom.detail?.catalogo && Array.isArray(custom.detail.catalogo)) {
        setInternalCatalogo(custom.detail.catalogo);
      }
      if (custom.detail?.tanqueadas && Array.isArray(custom.detail.tanqueadas)) {
        setTanqueadasList(custom.detail.tanqueadas);
      }
    };

    const handleSaldosUpdate = (e: Event) => {
      const custom = e as CustomEvent<Record<string, number>>;
      if (custom.detail) {
        setInternalCarteras((prev) =>
          mergeCarterasWithSaldos(prev, custom.detail),
        );
      }
    };

    window.addEventListener("finanzas_appdata_updated", handleUpdate);
    window.addEventListener("finanzas_saldos_updated", handleSaldosUpdate);
    return () => {
      window.removeEventListener("finanzas_appdata_updated", handleUpdate);
      window.removeEventListener("finanzas_saldos_updated", handleSaldosUpdate);
    };
  }, []);

  const carterasList = useMemo(
    () =>
      carteras && carteras.length > 0
        ? mergeCarterasWithSaldos(carteras)
        : internalCarteras,
    [carteras, internalCarteras],
  );

  const activeCatalogo =
    catalogo && catalogo.length > 0 ? catalogo : internalCatalogo;

  const isPagoDeuda =
    tipo === "GASTO" &&
    (categoria === "Pago Deuda" || categoria?.toLowerCase().includes("deuda"));

  // Detección de gasto en combustible
  const isGasolina = useMemo(() => {
    if (tipo !== "GASTO") return false;
    const sub = (subcategoria || "").toLowerCase();
    const cat = (categoria || "").toLowerCase();
    return sub.includes("gasolina") || cat.includes("gasolina");
  }, [tipo, subcategoria, categoria]);

  // Resetear override si el usuario cambia manualmente la subcategoría
  useEffect(() => {
    setGasolinaVehiculoOverride(null);
  }, [subcategoria]);

  // Vehículo derivado de forma determinista: override manual o inferido de la subcategoría
  const vehiculoGasolina: VehiculoGasolina = useMemo(() => {
    if (gasolinaVehiculoOverride) return gasolinaVehiculoOverride;
    return /moto/i.test(subcategoria) ? "MOTOCICLETA" : "MAZDA_2";
  }, [gasolinaVehiculoOverride, subcategoria]);

  // Último odómetro registrado para el vehículo seleccionado
  const ultimoOdometro = useMemo(() => {
    const list = tanqueadasList.filter(
      (t) =>
        t.vehiculo === vehiculoGasolina &&
        t.kilometraje != null &&
        !isNaN(Number(t.kilometraje)) &&
        Number(t.kilometraje) > 0,
    );
    if (list.length === 0) return null;
    return Math.max(...list.map((t) => Number(t.kilometraje)));
  }, [tanqueadasList, vehiculoGasolina]);

  // Filtrar carteras disponibles para el selector de origen/pago (únicamente activas)
  const carterasDisponibles = useMemo(() => {
    const activas = carterasList.filter((c) => c.activa !== false);
    if (tipo === "GASTO") {
      return activas.filter((c) => c.permite_gasto !== false);
    }
    return activas;
  }, [tipo, carterasList]);

  // Carteras de pasivo / deuda para amortización
  const carterasDeuda = useMemo(() => {
    const list = carterasList.filter((c) => {
      if (c.activa === false) return false;
      const t = (c.tipo || "").toUpperCase();
      const n = (c.nombre || "").toLowerCase();
      return (
        t === "PRESTAMO" ||
        t === "CREDITO" ||
        t === "DEUDA" ||
        n.includes("crédito") ||
        n.includes("credito") ||
        n.includes("mazda") ||
        n.includes("tc") ||
        n.includes("rappicard") ||
        n.includes("rappi")
      );
    });
    if (list.length > 0) return list;
    return [
      {
        id: "c-mazda",
        nombre: "Crédito Mazda 2 (Lulo)",
        tipo: "deuda",
        icono: "🚗",
        activa: true,
      },
      {
        id: "c-tc-lulo",
        nombre: "TC Lulo Bank",
        tipo: "credito",
        icono: "💳",
        activa: true,
      },
      {
        id: "c-rappicard",
        nombre: "RappiCard",
        tipo: "credito",
        icono: "💳",
        activa: true,
      },
    ] as CarteraInfo[];
  }, [carterasList]);

  // Pre-selección inteligente de cartera destino de deuda
  useEffect(() => {
    if (isPagoDeuda && subcategoria) {
      const subLower = subcategoria.toLowerCase();
      let target = "";
      if (subLower.includes("mazda") || subLower.includes("carro")) {
        target = "Crédito Mazda 2 (Lulo)";
      } else if (subLower.includes("lulo")) {
        target = "TC Lulo Bank";
      } else if (subLower.includes("rappi")) {
        target = "RappiCard";
      }

      if (target) {
        const found = carterasDeuda.find(
          (c) =>
            c.nombre.toLowerCase() === target.toLowerCase() ||
            c.nombre.toLowerCase().includes(target.toLowerCase().split(" ")[0]),
        );
        setCuentaDestinoDeuda(found ? found.nombre : target);
      }
    }
  }, [isPagoDeuda, subcategoria, carterasDeuda]);

  // Asegurar que al estar en GASTO la cuenta seleccionada sea permitida
  useEffect(() => {
    if (tipo === "GASTO") {
      const currentAllowed = carterasDisponibles.some(
        (c) => c.nombre === cuenta || c.id === cuenta,
      );
      if (!currentAllowed && carterasDisponibles.length > 0) {
        setCuenta(carterasDisponibles[0].nombre);
      }
    }
  }, [tipo, carterasDisponibles, cuenta]);

  // Evitar desincronía entre selector de destino en transferencia y estado cuando cambia la cuenta origen
  const transferDestOptions = useMemo(
    () => carterasList.filter((c) => c.nombre !== cuenta && c.id !== cuenta),
    [carterasList, cuenta],
  );

  const effectiveCuentaDestino = useMemo(() => {
    const destExists = transferDestOptions.some(
      (c) => c.nombre === cuentaDestino || c.id === cuentaDestino,
    );
    if (destExists) return cuentaDestino;
    return transferDestOptions[0]?.nombre || cuentaDestino;
  }, [transferDestOptions, cuentaDestino]);

  // Derivar las Macro-categorías disponibles dinámicamente ordenadas por orden_macro
  const macrosDisponibles = useMemo(() => {
    if (tipo === "GASTO") {
      const liveItems = (activeCatalogo || []).filter(
        (c) =>
          (c.tipo === undefined || c.tipo === "GASTO") &&
          c.activo !== false &&
          c.macro_categoria,
      );
      const liveMap = new Map<string, number>();
      for (const item of liveItems) {
        const m = item.macro_categoria.trim();
        const ord = Number(item.orden_macro ?? 99);
        if (!liveMap.has(m) || ord < liveMap.get(m)!) {
          liveMap.set(m, ord);
        }
      }
      const sortedLive = Array.from(liveMap.entries())
        .sort((a, b) => a[1] - b[1])
        .map(([name]) => name);

      const fromBase = CATALOG_GASTOS.map((c) => c.nombre);
      const remainingBase = fromBase.filter((b) => !liveMap.has(b));
      const unified = [...sortedLive, ...remainingBase];
      return unified.length > 0 ? unified : ["Alimentación"];
    }
    if (tipo === "INGRESO") {
      const liveItems = (activeCatalogo || []).filter(
        (c) => c.tipo === "INGRESO" && c.activo !== false && c.macro_categoria,
      );
      const liveMap = new Map<string, number>();
      for (const item of liveItems) {
        const m = item.macro_categoria.trim();
        const ord = Number(item.orden_macro ?? 99);
        if (!liveMap.has(m) || ord < liveMap.get(m)!) {
          liveMap.set(m, ord);
        }
      }
      const sortedLive = Array.from(liveMap.entries())
        .sort((a, b) => a[1] - b[1])
        .map(([name]) => name);

      const fromBase = CATALOG_INGRESOS.map((c) => c.nombre);
      const remainingBase = fromBase.filter((b) => !liveMap.has(b));
      const unified = [...sortedLive, ...remainingBase];
      return unified.length > 0 ? unified : fromBase;
    }
    return CATALOG_TRANSFERENCIAS.map((c) => c.nombre);
  }, [activeCatalogo, tipo]);

  // Derivar las Subcategorías disponibles en función de la Macro seleccionada ordenadas por orden
  const subcategoriasDisponibles = useMemo(() => {
    if (!categoria) return [];
    if (tipo === "GASTO") {
      const liveItems = (activeCatalogo || []).filter(
        (c) =>
          (c.tipo === undefined || c.tipo === "GASTO") &&
          c.macro_categoria.trim().toLowerCase() ===
            categoria.trim().toLowerCase() &&
          c.activo !== false,
      );
      const sortedLive = [...liveItems]
        .sort((a, b) => Number(a.orden ?? 99) - Number(b.orden ?? 99))
        .map((c) => c.subcategoria.trim());

      const baseCat = CATALOG_GASTOS.find(
        (c) => c.nombre.trim().toLowerCase() === categoria.trim().toLowerCase(),
      );
      const fromBase = baseCat
        ? baseCat.subcategorias.map((s) => s.nombre.trim())
        : [];
      const remainingBase = fromBase.filter((s) => !sortedLive.includes(s));
      return [...sortedLive, ...remainingBase];
    }
    if (tipo === "INGRESO") {
      const liveItems = (activeCatalogo || []).filter(
        (c) =>
          c.tipo === "INGRESO" &&
          c.macro_categoria.trim().toLowerCase() ===
            categoria.trim().toLowerCase() &&
          c.activo !== false,
      );
      const sortedLive = [...liveItems]
        .sort((a, b) => Number(a.orden ?? 99) - Number(b.orden ?? 99))
        .map((c) => c.subcategoria.trim());

      const baseCat = CATALOG_INGRESOS.find((c) => c.nombre === categoria);
      const fromBase = baseCat ? baseCat.subcategorias.map((s) => s.nombre) : [];
      const remainingBase = fromBase.filter((s) => !sortedLive.includes(s));
      return [...sortedLive, ...remainingBase];
    }
    const found = CATALOG_TRANSFERENCIAS.find((c) => c.nombre === categoria);
    return found ? found.subcategorias.map((s) => s.nombre) : [];
  }, [activeCatalogo, categoria, tipo]);

  // Regla de sugerencia de cuenta/medio de pago
  const getSuggestedPayment = useCallback(
    (macroName: string, subName: string) => {
      const item = activeCatalogo.find(
        (c) =>
          (c.tipo === undefined || c.tipo === "GASTO") &&
          c.macro_categoria.trim().toLowerCase() ===
            macroName.trim().toLowerCase() &&
          c.subcategoria.trim().toLowerCase() === subName.trim().toLowerCase(),
      );
      if (item?.medio_pago_sugerido) return item.medio_pago_sugerido;
      if (PAYMENT_RULES[subName]) return PAYMENT_RULES[subName];
      if (subName.toLowerCase().includes("gasolina")) return "RappiCard";
      return undefined;
    },
    [activeCatalogo],
  );

  // Reset de categoría cuando cambia la pestaña de tipo
  useEffect(() => {
    if (macrosDisponibles.length > 0) {
      const firstMacro = macrosDisponibles[0];
      setCategoria(firstMacro);
      let firstSub = "";
      if (tipo === "GASTO") {
        const liveSubs = (activeCatalogo || [])
          .filter(
            (c) =>
              c.macro_categoria.trim().toLowerCase() ===
                firstMacro.trim().toLowerCase() && c.activo !== false,
          )
          .map((c) => c.subcategoria.trim());
        const baseCat = CATALOG_GASTOS.find(
          (c) =>
            c.nombre.trim().toLowerCase() === firstMacro.trim().toLowerCase(),
        );
        const baseSubs = baseCat
          ? baseCat.subcategorias.map((s) => s.nombre.trim())
          : [];
        firstSub = Array.from(new Set([...liveSubs, ...baseSubs]))[0] || "";
      } else if (tipo === "INGRESO") {
        const liveSubs = (activeCatalogo || [])
          .filter(
            (c) =>
              c.tipo === "INGRESO" &&
              c.macro_categoria.trim().toLowerCase() ===
                firstMacro.trim().toLowerCase() && c.activo !== false,
          )
          .map((c) => c.subcategoria.trim());
        const baseCat = CATALOG_INGRESOS.find(
          (c) =>
            c.nombre.trim().toLowerCase() === firstMacro.trim().toLowerCase(),
        );
        const baseSubs = baseCat
          ? baseCat.subcategorias.map((s) => s.nombre.trim())
          : [];
        firstSub = Array.from(new Set([...liveSubs, ...baseSubs]))[0] || "";
      } else {
        const found = CATALOG_TRANSFERENCIAS.find((c) => c.nombre === firstMacro);
        firstSub = found?.subcategorias[0]?.nombre || "";
      }
      setSubcategoria(firstSub);
      if (firstSub) {
        const rule = getSuggestedPayment(firstMacro, firstSub);
        if (rule) {
          if (tipo === "GASTO") {
            const isPermitida = carterasDisponibles.some(
              (c) => c.nombre === rule || c.id === rule,
            );
            setCuenta(
              isPermitida ? rule : carterasDisponibles[0]?.nombre || rule,
            );
          } else {
            setCuenta(rule);
          }
        }
      }
    }
    if (tipo === "TRANSFERENCIA") {
      setCuenta(preset?.cuenta || "Lulo Principal (Cuenta)");
      setCuentaDestino(preset?.cuentaDestino || "Lulo Bolsillo - Ahorro");
      if (preset?.subcategoria) {
        setSubcategoria(preset.subcategoria);
      }
    }
  }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Si la subcategoría seleccionada previamente no existe en la nueva lista, seleccionar la primera disponible
  useEffect(() => {
    if (
      subcategoriasDisponibles.length > 0 &&
      !subcategoriasDisponibles.includes(subcategoria)
    ) {
      const nextSub = subcategoriasDisponibles[0];
      setSubcategoria(nextSub);
      const rule = getSuggestedPayment(categoria, nextSub);
      if (rule) {
        if (tipo === "GASTO") {
          const isPermitida = carterasDisponibles.some(
            (c) => c.nombre === rule || c.id === rule,
          );
          setCuenta(
            isPermitida ? rule : carterasDisponibles[0]?.nombre || rule,
          );
        } else {
          setCuenta(rule);
        }
      }
    }
  }, [
    subcategoriasDisponibles,
    subcategoria,
    categoria,
    tipo,
    carterasDisponibles,
    getSuggestedPayment,
  ]);

  const amount = parseAmount(display);

  const resolveCartera = useCallback(
    (list: CarteraInfo[], value: string): CarteraInfo | undefined => {
      if (!value) return undefined;
      const normalized = value.trim().toLowerCase();
      return (
        list.find((c) => c.nombre === value || c.id === value) ||
        list.find((c) => c.nombre.trim().toLowerCase() === normalized)
      );
    },
    [],
  );

  const originCartera = useMemo(
    () =>
      resolveCartera(carterasDisponibles, cuenta) ||
      resolveCartera(carterasList, cuenta) ||
      carterasDisponibles[0],
    [resolveCartera, carterasDisponibles, carterasList, cuenta],
  );

  const debtDestCartera = useMemo(
    () =>
      resolveCartera(carterasDeuda, cuentaDestinoDeuda) || carterasDeuda[0],
    [resolveCartera, carterasDeuda, cuentaDestinoDeuda],
  );

  const transferDestCartera = useMemo(
    () =>
      resolveCartera(transferDestOptions, effectiveCuentaDestino) ||
      transferDestOptions[0],
    [resolveCartera, transferDestOptions, effectiveCuentaDestino],
  );

  const originProjection = useMemo(
    () =>
      computeWalletProjection(
        originCartera,
        amount,
        tipo === "INGRESO" ? "income" : "origin",
      ),
    [originCartera, amount, tipo],
  );

  const debtDestProjection = useMemo(
    () =>
      isPagoDeuda
        ? computeWalletProjection(debtDestCartera, amount, "debt_destination")
        : null,
    [isPagoDeuda, debtDestCartera, amount],
  );

  const transferDestProjection = useMemo(
    () =>
      tipo === "TRANSFERENCIA"
        ? computeWalletProjection(transferDestCartera, amount, "destination")
        : null,
    [tipo, transferDestCartera, amount],
  );

  const handleClear = useCallback(() => {
    haptic();
    setDisplay("0");
  }, []);

  const handleInput = useCallback((raw: string) => {
    const digits = raw.replace(/\D/g, "");
    setDisplay(digits ? formatDisplay(digits) : "0");
  }, []);

  const handleSelectCat = useCallback(
    (catName: string) => {
      haptic();
      setCategoria(catName);
      let nextSubs: string[] = [];
      if (tipo === "GASTO") {
        const liveSubs = (activeCatalogo || [])
          .filter(
            (c) =>
              c.macro_categoria.trim().toLowerCase() ===
                catName.trim().toLowerCase() && c.activo !== false,
          )
          .map((c) => c.subcategoria.trim());
        const baseCat = CATALOG_GASTOS.find(
          (c) => c.nombre.trim().toLowerCase() === catName.trim().toLowerCase(),
        );
        const baseSubs = baseCat
          ? baseCat.subcategorias.map((s) => s.nombre.trim())
          : [];
        nextSubs = Array.from(new Set([...liveSubs, ...baseSubs]));
      } else if (tipo === "INGRESO") {
        const liveSubs = (activeCatalogo || [])
          .filter(
            (c) =>
              c.tipo === "INGRESO" &&
              c.macro_categoria.trim().toLowerCase() ===
                catName.trim().toLowerCase() && c.activo !== false,
          )
          .map((c) => c.subcategoria.trim());
        const baseCat = CATALOG_INGRESOS.find(
          (c) => c.nombre.trim().toLowerCase() === catName.trim().toLowerCase(),
        );
        const baseSubs = baseCat
          ? baseCat.subcategorias.map((s) => s.nombre.trim())
          : [];
        nextSubs = Array.from(new Set([...liveSubs, ...baseSubs]));
      } else {
        const found = CATALOG_TRANSFERENCIAS.find((c) => c.nombre === catName);
        nextSubs = found ? found.subcategorias.map((s) => s.nombre) : [];
      }
      const firstSub = nextSubs[0] || "";
      setSubcategoria(firstSub);
      if (firstSub) {
        const rule = getSuggestedPayment(catName, firstSub);
        if (rule) {
          if (tipo === "GASTO") {
            const isPermitida = carterasDisponibles.some(
              (c) => c.nombre === rule || c.id === rule,
            );
            setCuenta(
              isPermitida ? rule : carterasDisponibles[0]?.nombre || rule,
            );
          } else {
            setCuenta(rule);
          }
        }
      }
    },
    [tipo, activeCatalogo, carterasDisponibles, getSuggestedPayment],
  );

  const handleSelectSub = useCallback(
    (sub: string) => {
      haptic();
      setSubcategoria(sub);
      const rule = getSuggestedPayment(categoria, sub);
      if (rule) {
        if (tipo === "GASTO") {
          const isPermitida = carterasDisponibles.some(
            (c) => c.nombre === rule || c.id === rule,
          );
          setCuenta(
            isPermitida ? rule : carterasDisponibles[0]?.nombre || rule,
          );
        } else {
          setCuenta(rule);
        }
      }
    },
    [tipo, categoria, carterasDisponibles, getSuggestedPayment],
  );

  const handleSave = async () => {
    if (amount <= 0) return;
    const currentToday = getTodayBogotaStr();
    if (currentToday !== todayBogota) {
      setTodayBogota(currentToday);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > currentToday) {
      setFechaError("No se permiten fechas futuras");
      return;
    }
    setFechaError(null);
    haptic(50);
    const trimmedComentario = comentario.trim();
    const txId = crypto.randomUUID();
    const txFechaIso = buildBogotaIsoFromDateStr(fecha);
    const txCiclo = computeCycleForDateStr(fecha);

    const cleanGalones = gasolinaGalones
      ? parseFloat(gasolinaGalones.replace(",", "."))
      : null;
    const cleanKm = gasolinaKm ? parseInt(gasolinaKm.replace(/\D/g, ""), 10) : null;
    const cleanPrecioGalon =
      cleanGalones && cleanGalones > 0 ? Math.trunc(amount / cleanGalones) : null;

    const tanqueadaPayload = isGasolina
      ? {
          vehiculo: vehiculoGasolina,
          kilometraje: cleanKm && !isNaN(cleanKm) ? cleanKm : null,
          galones: cleanGalones && !isNaN(cleanGalones) ? Number(cleanGalones.toFixed(3)) : null,
          precio_galon: cleanPrecioGalon,
          tanque_lleno: gasolinaTanqueLleno,
          estacion: gasolinaEstacion.trim() || null,
          nota: trimmedComentario || null,
        }
      : undefined;

    await onSave({
      id: txId,
      tipo,
      monto: amount,
      // Categorías (ambas variantes)
      macro: categoria,
      categoria,
      macroCategoria: categoria,
      sub: subcategoria,
      subcategoria,
      // Cuentas según el tipo
      cuenta,
      cuentaOrigen:
        tipo === "GASTO" ? cuenta : tipo === "TRANSFERENCIA" ? cuenta : "",
      cuentaDestino:
        tipo === "INGRESO"
          ? cuenta
          : tipo === "TRANSFERENCIA"
            ? effectiveCuentaDestino
            : isPagoDeuda
              ? cuentaDestinoDeuda
              : "",
      // Comentario (ambas variantes)
      detalle: trimmedComentario,
      comentario: trimmedComentario,
      fecha: txFechaIso,
      ciclo: txCiclo,
      tanqueada: tanqueadaPayload,
    });
    setDisplay("0");
    setComentario("");
    setFecha(currentToday);
    setFechaError(null);
    setGasolinaKm("");
    setGasolinaGalones("");
    setGasolinaEstacion("");
    setGasolinaTanqueLleno(true);
    onSuccess?.();
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-3 animate-fade-in max-w-lg mx-auto w-full">
      {/* Tab selector */}
      <div className="flex gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-inner">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              haptic();
              setTipo(t.key);
            }}
            className={`
              flex-1 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 border
              ${
                tipo === t.key
                  ? TAB_ACCENT[t.key]
                  : "text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200"
              }
            `}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Contenedor de input numérico directo y limpio */}
      <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col items-center gap-2">
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          Monto · COP
        </span>
        <div className="relative flex items-center justify-center w-full max-w-sm">
          <input
            type="text"
            inputMode="numeric"
            autoFocus
            value={amount > 0 ? formatCOP(amount) : ""}
            placeholder="$0"
            onChange={(e) => handleInput(e.target.value)}
            className="w-full text-center text-4xl font-black text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none selection:bg-rose-100 dark:selection:bg-rose-900/50 font-mono tabular-nums pr-12 pl-12"
            aria-label="Monto de la transacción"
          />
          {amount > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer flex items-center gap-1 text-[11px] font-bold"
              aria-label="Borrar monto"
              title="Borrar monto"
            >
              <X size={18} />
              <span className="hidden sm:inline">Borrar</span>
            </button>
          )}
        </div>
      </div>

      {/* Macro Categories Dropdown */}
      <section>
        <div className="flex items-center justify-between mb-1.5">
          <label
            htmlFor="select-macro"
            className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
          >
            {tipo === "TRANSFERENCIA"
              ? "Tipo de Movimiento"
              : tipo === "INGRESO"
                ? "Fuente de Ingreso"
                : "Macro-Categoría"}
          </label>
          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-lg border border-slate-200/70 dark:border-slate-700 truncate max-w-[180px]">
            {getMacroIcon(categoria, tipo)} {categoria}
          </span>
        </div>
        <div className="relative">
          <select
            id="select-macro"
            value={categoria}
            onChange={(e) => handleSelectCat(e.target.value)}
            className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 pr-10 text-sm font-semibold text-slate-900 dark:text-slate-100 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 cursor-pointer transition-colors"
          >
            {macrosDisponibles.map((macro) => (
              <option
                key={macro}
                value={macro}
                className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 font-medium py-1"
              >
                {getMacroIcon(macro, tipo)} {macro}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 dark:text-slate-500">
            <ChevronDown size={18} />
          </div>
        </div>
      </section>

      {/* Subcategory Dropdown */}
      <section>
        <div className="flex items-center justify-between mb-1.5">
          <label
            htmlFor="select-sub"
            className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
          >
            Subcategoría
          </label>
          <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-0.5 rounded-lg border border-indigo-200/60 dark:border-indigo-800/60 truncate max-w-[180px]">
            {subcategoria}
          </span>
        </div>
        <div className="relative">
          <select
            id="select-sub"
            value={subcategoria}
            onChange={(e) => handleSelectSub(e.target.value)}
            className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 pr-10 text-sm font-semibold text-slate-900 dark:text-slate-100 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 cursor-pointer transition-colors"
          >
            {subcategoriasDisponibles.map((sub) => (
              <option
                key={sub}
                value={sub}
                className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 font-medium py-1"
              >
                {sub}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 dark:text-slate-500">
            <ChevronDown size={18} />
          </div>
        </div>
      </section>

      {/* Account (Origen) Dropdown - Filtra exclusivamente permite_gasto !== false cuando tipo === GASTO */}
      <section>
        <div className="flex items-center justify-between mb-1.5">
          <label
            htmlFor="select-cuenta"
            className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
          >
            {tipo === "TRANSFERENCIA"
              ? "Cuenta Origen"
              : tipo === "INGRESO"
                ? "Cuenta Receptora"
                : isPagoDeuda
                  ? "Pagar desde (Cartera de salida)"
                  : "Medio de Pago (Permitidas)"}
          </label>
          <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-lg border border-emerald-200/60 dark:border-emerald-800/60 truncate max-w-[180px]">
            {cuenta}
          </span>
        </div>
        <div className="relative">
          <select
            id="select-cuenta"
            value={cuenta}
            onChange={(e) => {
              haptic();
              setCuenta(e.target.value);
            }}
            className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 pr-10 text-sm font-semibold text-slate-900 dark:text-slate-100 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 cursor-pointer transition-colors"
          >
            {carterasDisponibles.map((c) => (
              <option
                key={c.id || c.nombre}
                value={c.nombre}
                className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 font-medium py-1"
              >
                {c.icono} {c.nombre}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 dark:text-slate-500">
            <ChevronDown size={18} />
          </div>
        </div>
        <WalletBalancePreview projection={originProjection} />
      </section>

      {/* Segundo selector: Cartera destino de deuda (Amortización) */}
      {isPagoDeuda && (
        <section className="animate-slide-up">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="select-cuenta-deuda"
              className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
            >
              Abonar a la deuda (Cartera destino)
            </label>
            <span className="text-[11px] font-bold text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-0.5 rounded-lg border border-rose-200/60 dark:border-rose-800/60 truncate max-w-[180px]">
              {cuentaDestinoDeuda}
            </span>
          </div>
          <div className="relative">
            <select
              id="select-cuenta-deuda"
              value={cuentaDestinoDeuda}
              onChange={(e) => {
                haptic();
                setCuentaDestinoDeuda(e.target.value);
              }}
              className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 pr-10 text-sm font-semibold text-slate-900 dark:text-slate-100 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 cursor-pointer transition-colors"
            >
              {carterasDeuda.map((c) => (
                <option
                  key={c.id || c.nombre}
                  value={c.nombre}
                  className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 font-medium py-1"
                >
                  {c.icono || "💳"} {c.nombre}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 dark:text-slate-500">
              <ChevronDown size={18} />
            </div>
          </div>
          <WalletBalancePreview projection={debtDestProjection} />
          <div className="mt-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-3 py-2 flex items-center gap-1.5 leading-snug">
            <span>💡 Este movimiento ejecutará el presupuesto de deuda y amortizará el saldo vivo de la cartera seleccionada</span>
          </div>
        </section>
      )}

      {/* Transfer destination Dropdown */}
      {tipo === "TRANSFERENCIA" && (
        <section className="animate-slide-up">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="select-destino"
              className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
            >
              Cuenta Destino
            </label>
            <span className="text-[11px] font-bold text-cyan-800 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/40 px-2.5 py-0.5 rounded-lg border border-cyan-200/60 dark:border-cyan-800/60 truncate max-w-[180px]">
              {effectiveCuentaDestino}
            </span>
          </div>
          <div className="relative">
            <select
              id="select-destino"
              value={effectiveCuentaDestino}
              onChange={(e) => {
                haptic();
                setCuentaDestino(e.target.value);
              }}
              className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 pr-10 text-sm font-semibold text-slate-900 dark:text-slate-100 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-100 cursor-pointer transition-colors"
            >
              {transferDestOptions.map((c) => (
                  <option
                    key={c.id || c.nombre}
                    value={c.nombre}
                    className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 font-medium py-1"
                  >
                    {c.icono} {c.nombre}
                  </option>
                ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 dark:text-slate-500">
              <ChevronDown size={18} />
            </div>
          </div>
          <WalletBalancePreview projection={transferDestProjection} />
        </section>
      )}

      {/* Bloque integrado de Tanqueada de Gasolina (Opcional) */}
      {isGasolina && (
        <section className="animate-slide-up rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-amber-200/50 dark:border-amber-800/40">
            <div className="flex items-center gap-2">
              <span className="text-base">⛽</span>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Detalle de tanqueada (Opcional)
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {ultimoOdometro ? `Último odómetro: ${ultimoOdometro.toLocaleString('es-CO')} km` : 'Sin odómetro previo registrado'}
                </p>
              </div>
            </div>

            {/* Selector de vehículo rápido sincronizado */}
            <div className="flex gap-1 bg-amber-100/70 dark:bg-amber-900/40 p-0.5 rounded-xl border border-amber-200/60 dark:border-amber-800/50">
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setGasolinaVehiculoOverride("MAZDA_2");
                  const mazdaSub = subcategoriasDisponibles.find(
                    (s) => /mazda/i.test(s) || (/gasolina/i.test(s) && !/moto/i.test(s))
                  );
                  if (mazdaSub) setSubcategoria(mazdaSub);
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  vehiculoGasolina === "MAZDA_2"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                🚗 Mazda 2
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setGasolinaVehiculoOverride("MOTOCICLETA");
                  const motoSub = subcategoriasDisponibles.find((s) => /moto/i.test(s));
                  if (motoSub) setSubcategoria(motoSub);
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  vehiculoGasolina === "MOTOCICLETA"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                🏍️ Moto
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="input-gasolina-km"
                className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1"
              >
                Kilometraje actual (km)
              </label>
              <input
                id="input-gasolina-km"
                type="text"
                inputMode="numeric"
                value={gasolinaKm}
                onChange={(e) => setGasolinaKm(formatDisplay(e.target.value))}
                placeholder={ultimoOdometro ? String(ultimoOdometro + 400) : "Ej: 48750"}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="input-gasolina-gal"
                  className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider"
                >
                  Galones
                </label>
                {amount > 0 && gasolinaGalones && parseFloat(gasolinaGalones.replace(",", ".")) > 0 && (
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 font-mono">
                    ≈ {formatCOP(Math.trunc(amount / parseFloat(gasolinaGalones.replace(",", "."))))} / gal
                  </span>
                )}
              </div>
              <input
                id="input-gasolina-gal"
                type="text"
                inputMode="decimal"
                value={gasolinaGalones}
                onChange={(e) => setGasolinaGalones(e.target.value)}
                placeholder="Ej: 8.45"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
            <div>
              <label
                htmlFor="input-gasolina-estacion"
                className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1"
              >
                Estación de servicio
              </label>
              <input
                id="input-gasolina-estacion"
                type="text"
                maxLength={40}
                value={gasolinaEstacion}
                onChange={(e) => setGasolinaEstacion(e.target.value)}
                placeholder="Ej: Terpel, Primax, Texaco"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-xs"
              />
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-4">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                ¿Tanque lleno (Full)?
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setGasolinaTanqueLleno((prev) => !prev);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  gasolinaTanqueLleno
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${gasolinaTanqueLleno ? "bg-emerald-500" : "bg-slate-400"}`} />
                <span>{gasolinaTanqueLleno ? "Full (Lleno)" : "Carga Parcial"}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Fecha (calendario nativo sin botones rápidos ni futuro) */}
      {(() => {
        const todayCycle = computeCycleForDateStr(todayBogota);
        const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(fecha);
        const selectedCycle = isValidDate ? computeCycleForDateStr(fecha) : todayCycle;
        const isDifferentCycle = isValidDate && selectedCycle !== todayCycle;
        return (
          <section>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-2.5 shadow-sm">
              <label
                htmlFor="quick-register-fecha"
                className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5 flex-shrink-0"
              >
                <Calendar size={14} className="text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span>Fecha</span>
              </label>
              <input
                id="quick-register-fecha"
                type="date"
                value={fecha}
                max={todayBogota}
                onChange={(e) => {
                  const val = e.target.value;
                  const currentToday = getTodayBogotaStr();
                  if (currentToday !== todayBogota) setTodayBogota(currentToday);
                  setFecha(val);
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || val > currentToday) {
                    setFechaError("No se permiten fechas futuras");
                  } else {
                    setFechaError(null);
                  }
                }}
                className="bg-transparent text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none cursor-pointer text-right min-w-0"
              />
            </div>
            {fechaError && (
              <p
                className="mt-1.5 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                role="alert"
              >
                {fechaError}
              </p>
            )}
            {!fechaError && isDifferentCycle && (
              <p className="mt-1.5 inline-flex items-center px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                Imputa al ciclo {selectedCycle} · Corte 25
              </p>
            )}
          </section>
        );
      })()}

      {/* Comment */}
      <section>
        <label
          htmlFor="comentario"
          className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1.5"
        >
          Comentario (Opcional)
        </label>
        <input
          id="comentario"
          type="text"
          maxLength={80}
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder="Ej. Almuerzo quincena, Gasolina Honda…"
          className="
            w-full px-3.5 py-2.5 rounded-2xl
            bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800
            text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500
            focus:outline-none focus:border-slate-400 dark:focus:border-slate-600 focus:ring-1 focus:ring-slate-300 dark:focus:ring-slate-700
            shadow-sm transition-colors
          "
        />
      </section>

      {/* Save button */}
      <button
        type="button"
        onClick={handleSave}
        disabled={saving || amount <= 0}
        className="w-full py-4 rounded-2xl text-white font-extrabold text-sm tracking-wide transition-all duration-150 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 shadow-lg shadow-slate-900/15 cursor-pointer"
      >
        {saving ? (
          <>
            <span className="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Guardando…
          </>
        ) : (
          `GUARDAR ${tipo === "TRANSFERENCIA" ? "TRANSFERENCIA" : tipo === "INGRESO" ? "INGRESO" : "GASTO"} · ${formatCOP(amount)}`
        )}
      </button>
    </div>
  );
}
