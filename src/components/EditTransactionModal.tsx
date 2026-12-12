import { useState, useEffect, useMemo, type FormEvent } from "react";
import {
  X,
  Pencil,
  Loader2,
  ArrowDownRight,
  ArrowUpRight,
  ArrowLeftRight,
  SlidersHorizontal,
  Wallet,
  Tag,
  DollarSign,
  FileText,
  Calendar,
} from "lucide-react";
import type {
  Transaccion,
  CarteraInfo,
  TipoTransaccion,
  CatalogoItem,
} from "../types/finance";
import type { AppData } from "../services/api";
import {
  CATALOG_GASTOS,
  CATALOG_INGRESOS,
  CATALOG_TRANSFERENCIAS,
  CARTERAS,
  PAYMENT_RULES,
} from "../data/catalog";
import { formatCOP, haptic } from "../utils/format";
import {
  toBogotaDateStr,
  getTodayBogotaStr,
  buildBogotaIsoFromDateStr,
  computeCycleForDateStr,
} from "../utils/periodFilter";

interface EditTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaccion: Transaccion | null;
  onSave: (id: string | number, updated: Partial<Transaccion>) => Promise<void>;
  catalogo?: CatalogoItem[];
}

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

export default function EditTransactionModal({
  isOpen,
  onClose,
  transaccion,
  onSave,
  catalogo,
}: EditTransactionModalProps) {
  const [monto, setMonto] = useState<string>("");
  const [macroCategoria, setMacroCategoria] = useState<string>("");
  const [subcategoria, setSubcategoria] = useState<string>("");
  const [cuenta, setCuenta] = useState<string>("");
  const [cuentaDestino, setCuentaDestino] = useState<string>("");
  const [comentario, setComentario] = useState<string>("");
  const [todayBogota, setTodayBogota] = useState<string>(() => getTodayBogotaStr());
  const [fecha, setFecha] = useState<string>(() => getTodayBogotaStr());
  const [fechaError, setFechaError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  // Carteras disponibles (únicamente activas)
  const [carterasList, setCarterasList] = useState<CarteraInfo[]>(() => {
    try {
      const raw = localStorage.getItem("finanzas_cached_appdata_v4");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data?.carteras && parsed.data.carteras.length > 0) {
          return (parsed.data.carteras as CarteraInfo[]).filter(
            (c) => c.activa !== false,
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
        setCarterasList(
          custom.detail.carteras.filter((c) => c.activa !== false),
        );
      }
      if (custom.detail?.catalogo && Array.isArray(custom.detail.catalogo)) {
        setInternalCatalogo(custom.detail.catalogo);
      }
    };
    window.addEventListener("finanzas_appdata_updated", handleUpdate);
    return () =>
      window.removeEventListener("finanzas_appdata_updated", handleUpdate);
  }, []);

  const activeCatalogo =
    catalogo && catalogo.length > 0 ? catalogo : internalCatalogo;

  // Pre-cargar valores cuando cambia la transacción o abre el modal
  useEffect(() => {
    if (transaccion && isOpen) {
      setMonto(String(transaccion.monto ?? ""));
      setMacroCategoria(
        transaccion.macroCategoria ||
          transaccion.categoria ||
          transaccion.macro ||
          "",
      );
      setSubcategoria(transaccion.subcategoria || transaccion.sub || "");
      setCuenta(transaccion.cuenta || transaccion.cuentaOrigen || "");
      setCuentaDestino(transaccion.cuentaDestino || "");
      setComentario(transaccion.comentario || transaccion.detalle || "");
      const currentToday = getTodayBogotaStr();
      setTodayBogota(currentToday);
      setFecha(toBogotaDateStr(transaccion.fecha) || currentToday);
      setFechaError(null);
      setSaving(false);
    }
  }, [transaccion, isOpen]);

  // Cierre con Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        haptic();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const tipo = transaccion?.tipo || "GASTO";

  // Derivar las Macro-categorías disponibles dinámicamente ordenadas por orden_macro
  const macrosDisponibles = useMemo(() => {
    if (tipo === "GASTO") {
      const liveItems = activeCatalogo.filter(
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
      if (macroCategoria && !unified.includes(macroCategoria)) {
        return [macroCategoria, ...unified];
      }
      return unified.length > 0 ? unified : ["Alimentación"];
    }
    if (tipo === "INGRESO") {
      const liveItems = activeCatalogo.filter(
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
      return macroCategoria && !unified.includes(macroCategoria)
        ? [macroCategoria, ...unified]
        : unified.length > 0
          ? unified
          : fromBase;
    }
    const base = CATALOG_TRANSFERENCIAS.map((c) => c.nombre);
    return macroCategoria && !base.includes(macroCategoria)
      ? [macroCategoria, ...base]
      : base;
  }, [activeCatalogo, tipo, macroCategoria]);

  // Derivar las Subcategorías disponibles en función de la Macro seleccionada ordenadas por orden
  const subcategoriasDisponibles = useMemo(() => {
    if (!macroCategoria) return [];
    if (tipo === "GASTO") {
      const liveItems = activeCatalogo.filter(
        (c) =>
          (c.tipo === undefined || c.tipo === "GASTO") &&
          c.macro_categoria.trim().toLowerCase() ===
            macroCategoria.trim().toLowerCase() &&
          c.activo !== false,
      );
      const sortedLive = [...liveItems]
        .sort((a, b) => Number(a.orden ?? 99) - Number(b.orden ?? 99))
        .map((c) => c.subcategoria.trim());

      const baseCat = CATALOG_GASTOS.find(
        (c) =>
          c.nombre.trim().toLowerCase() === macroCategoria.trim().toLowerCase(),
      );
      const fromBase = baseCat
        ? baseCat.subcategorias.map((s) => s.nombre.trim())
        : [];
      const remainingBase = fromBase.filter((s) => !sortedLive.includes(s));
      const unified = [...sortedLive, ...remainingBase];
      if (subcategoria && !unified.includes(subcategoria)) {
        return [subcategoria, ...unified];
      }
      return unified;
    }
    if (tipo === "INGRESO") {
      const liveItems = activeCatalogo.filter(
        (c) =>
          c.tipo === "INGRESO" &&
          c.macro_categoria.trim().toLowerCase() ===
            macroCategoria.trim().toLowerCase() &&
          c.activo !== false,
      );
      const sortedLive = [...liveItems]
        .sort((a, b) => Number(a.orden ?? 99) - Number(b.orden ?? 99))
        .map((c) => c.subcategoria.trim());

      const baseCat = CATALOG_INGRESOS.find((c) => c.nombre === macroCategoria);
      const fromBase = baseCat ? baseCat.subcategorias.map((s) => s.nombre) : [];
      const remainingBase = fromBase.filter((s) => !sortedLive.includes(s));
      const unified = [...sortedLive, ...remainingBase];
      if (subcategoria && !unified.includes(subcategoria)) {
        return [subcategoria, ...unified];
      }
      return unified;
    }
    const found = CATALOG_TRANSFERENCIAS.find((c) => c.nombre === macroCategoria);
    const base = found ? found.subcategorias.map((s) => s.nombre) : [];
    if (subcategoria && !base.includes(subcategoria)) {
      return [subcategoria, ...base];
    }
    return base;
  }, [activeCatalogo, macroCategoria, subcategoria, tipo]);

  // Filtrado de carteras según tipo
  const carterasDisponibles = useMemo(() => {
    if (tipo === "GASTO") {
      return carterasList.filter((c) => c.permite_gasto !== false);
    }
    return carterasList;
  }, [tipo, carterasList]);

  // Regla de sugerencia de cuenta/medio de pago
  const getSuggestedPayment = (macroName: string, subName: string) => {
    const item = activeCatalogo.find(
      (c) =>
        (c.tipo === undefined || c.tipo === "GASTO") &&
        c.macro_categoria.trim().toLowerCase() === macroName.trim().toLowerCase() &&
        c.subcategoria.trim().toLowerCase() === subName.trim().toLowerCase(),
    );
    return item?.medio_pago_sugerido || PAYMENT_RULES[subName];
  };

  // Manejador del cambio de macro-categoría
  const handleMacroChange = (newMacro: string) => {
    setMacroCategoria(newMacro);
    let nextSubs: string[] = [];
    if (tipo === "GASTO") {
      const fromLive = activeCatalogo
        .filter(
          (c) =>
            (c.tipo === undefined || c.tipo === "GASTO") &&
            c.macro_categoria.trim().toLowerCase() ===
              newMacro.trim().toLowerCase() && c.activo !== false,
        )
        .map((c) => c.subcategoria.trim());
      const baseCat = CATALOG_GASTOS.find(
        (c) => c.nombre.trim().toLowerCase() === newMacro.trim().toLowerCase(),
      );
      const fromBase = baseCat
        ? baseCat.subcategorias.map((s) => s.nombre.trim())
        : [];
      nextSubs = Array.from(new Set([...fromLive, ...fromBase]));
    } else {
      const currentList =
        tipo === "INGRESO" ? CATALOG_INGRESOS : CATALOG_TRANSFERENCIAS;
      const found = currentList.find((c) => c.nombre === newMacro);
      nextSubs = found ? found.subcategorias.map((s) => s.nombre) : [];
    }
    if (nextSubs.length > 0) {
      const firstSub = nextSubs[0];
      setSubcategoria(firstSub);
      if (tipo === "GASTO") {
        const suggested = getSuggestedPayment(newMacro, firstSub);
        if (suggested) {
          const allowed = carterasDisponibles.some(
            (c) => (c.nombre === suggested || c.id === suggested) && c.permite_gasto !== false,
          );
          if (allowed) {
            setCuenta(suggested);
          }
        }
      }
    } else {
      setSubcategoria("");
    }
  };

  const handleSubcategoriaChange = (newSub: string) => {
    setSubcategoria(newSub);
    if (tipo === "GASTO") {
      const suggested = getSuggestedPayment(macroCategoria, newSub);
      if (suggested) {
        const allowed = carterasDisponibles.some(
          (c) => (c.nombre === suggested || c.id === suggested) && c.permite_gasto !== false,
        );
        if (allowed) {
          setCuenta(suggested);
        }
      }
    }
  };

  const isPagoDeuda =
    tipo === "GASTO" &&
    (macroCategoria === "Pago Deuda" ||
      macroCategoria?.toLowerCase().includes("deuda") ||
      Boolean(transaccion?.cuentaDestino));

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

  // Pre-selección de cartera destino si es Pago Deuda y no viene con destino
  useEffect(() => {
    if (isPagoDeuda && !cuentaDestino) {
      if (subcategoria) {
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
              c.nombre
                .toLowerCase()
                .includes(target.toLowerCase().split(" ")[0]),
          );
          setCuentaDestino(found ? found.nombre : target);
          return;
        }
      }
      setCuentaDestino(carterasDeuda[0]?.nombre || "Crédito Mazda 2 (Lulo)");
    }
  }, [isPagoDeuda, cuentaDestino, subcategoria, carterasDeuda]);

  if (!isOpen || !transaccion) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedMonto = parseFloat(monto);
    if (isNaN(parsedMonto) || parsedMonto <= 0) {
      alert("Ingresa un monto válido mayor a 0");
      return;
    }

    const currentToday = getTodayBogotaStr();
    if (currentToday !== todayBogota) {
      setTodayBogota(currentToday);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > currentToday) {
      setFechaError("No se permiten fechas futuras");
      return;
    }
    setFechaError(null);

    setSaving(true);
    try {
      const cleanMonto = Math.max(1, Math.trunc(Math.round(parsedMonto)));
      const updated: Partial<Transaccion> = {
        tipo: transaccion.tipo,
        monto: cleanMonto,
        macroCategoria,
        categoria: macroCategoria,
        macro: macroCategoria,
        subcategoria,
        sub: subcategoria,
        cuenta,
        cuentaOrigen:
          transaccion.tipo === "GASTO"
            ? cuenta
            : transaccion.cuentaOrigen || cuenta,
        cuentaDestino:
          transaccion.tipo === "INGRESO"
            ? cuenta
            : transaccion.tipo === "TRANSFERENCIA"
              ? cuentaDestino
              : isPagoDeuda
                ? cuentaDestino || undefined
                : undefined,
        comentario: comentario.trim(),
        detalle: comentario.trim(),
        fecha: buildBogotaIsoFromDateStr(fecha, transaccion.fecha),
        ciclo: computeCycleForDateStr(fecha),
      };

      await onSave(transaccion.id, updated);
      haptic(40);
      onClose();
    } catch (err) {
      console.error("Error al guardar cambios de transacción:", err);
    } finally {
      setSaving(false);
    }
  };

  // Configuración de visualización del tipo
  const getTipoBadge = (tipo: TipoTransaccion) => {
    switch (tipo) {
      case "GASTO":
        return {
          label: "Gasto",
          Icon: ArrowDownRight,
          classes:
            "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
        };
      case "INGRESO":
        return {
          label: "Ingreso",
          Icon: ArrowUpRight,
          classes:
            "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
        };
      case "TRANSFERENCIA":
        return {
          label: "Transferencia",
          Icon: ArrowLeftRight,
          classes:
            "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
        };
      case "AJUSTE":
        return {
          label: "Ajuste",
          Icon: SlidersHorizontal,
          classes:
            "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
        };
    }
  };

  const badge = getTipoBadge(transaccion.tipo);
  const BadgeIcon = badge.Icon;
  const numPreview = parseFloat(monto) || 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          haptic();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Editar movimiento"
    >
      <div
        className="
          w-full max-w-lg
          bg-white dark:bg-[#131B2E]
          border-t sm:border border-slate-200 dark:border-slate-800
          rounded-t-3xl sm:rounded-3xl
          shadow-2xl
          flex flex-col
          max-h-[92vh] sm:max-h-[90vh]
          overflow-hidden
          animate-slide-up
        "
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera del modal */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 flex items-center justify-center shadow-sm">
              <Pencil size={14} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Editar Movimiento
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border uppercase tracking-wide ${badge.classes}`}
            >
              <BadgeIcon size={11} strokeWidth={2.5} />
              <span>{badge.label}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                haptic();
                onClose();
              }}
              className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 transition shadow-sm cursor-pointer"
              aria-label="Cerrar modal de edición"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Formulario scrolleable */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto overscroll-y-contain px-5 py-4 flex flex-col gap-4"
        >
          {/* Monto */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="edit-tx-monto"
              className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
            >
              <DollarSign size={13} className="text-slate-400" />
              <span>Monto (COP)</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-black text-sm select-none">
                $
              </span>
              <input
                id="edit-tx-monto"
                type="number"
                inputMode="numeric"
                min="1"
                step="any"
                required
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                placeholder="0"
                className="
                  w-full pl-8 pr-3.5 py-2.5 rounded-xl
                  bg-slate-50 dark:bg-slate-950/60
                  border border-slate-200 dark:border-slate-800
                  text-slate-900 dark:text-slate-100
                  font-mono font-bold text-base
                  focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                  transition
                "
              />
            </div>
            {numPreview > 0 && (
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 font-mono pl-1">
                Equivalente: {formatCOP(numPreview)}
              </p>
            )}
          </div>

          {/* Macro-categoría y Subcategoría */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="edit-tx-macro"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <Tag size={13} className="text-slate-400" />
                <span>Macro-categoría</span>
              </label>
              <select
                id="edit-tx-macro"
                value={macroCategoria}
                onChange={(e) => handleMacroChange(e.target.value)}
                className="
                  w-full px-3 py-2 rounded-xl
                  bg-slate-50 dark:bg-slate-950/60
                  border border-slate-200 dark:border-slate-800
                  text-slate-900 dark:text-slate-100
                  text-xs font-medium
                  focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                  transition cursor-pointer
                "
              >
                {macrosDisponibles.map((macro) => (
                  <option key={macro} value={macro}>
                    {getMacroIcon(macro, tipo)} {macro}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="edit-tx-sub"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <Tag size={13} className="text-slate-400" />
                <span>Subcategoría</span>
              </label>
              <select
                id="edit-tx-sub"
                value={subcategoria}
                onChange={(e) => handleSubcategoriaChange(e.target.value)}
                className="
                  w-full px-3 py-2 rounded-xl
                  bg-slate-50 dark:bg-slate-950/60
                  border border-slate-200 dark:border-slate-800
                  text-slate-900 dark:text-slate-100
                  text-xs font-medium
                  focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                  transition cursor-pointer
                "
              >
                {subcategoriasDisponibles.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Carteras / Medios de pago */}
          {transaccion.tipo === "TRANSFERENCIA" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="edit-tx-cuenta-origen"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                >
                  <Wallet size={13} className="text-slate-400" />
                  <span>Cuenta Origen</span>
                </label>
                <select
                  id="edit-tx-cuenta-origen"
                  value={cuenta}
                  onChange={(e) => setCuenta(e.target.value)}
                  className="
                    w-full px-3 py-2 rounded-xl
                    bg-slate-50 dark:bg-slate-950/60
                    border border-slate-200 dark:border-slate-800
                    text-slate-900 dark:text-slate-100
                    text-xs font-medium
                    focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                    transition cursor-pointer
                  "
                >
                  {carterasList.map((c) => (
                    <option key={c.id || c.nombre} value={c.nombre}>
                      {c.icono || "💳"} {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="edit-tx-cuenta-destino"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                >
                  <Wallet size={13} className="text-slate-400" />
                  <span>Cuenta Destino</span>
                </label>
                <select
                  id="edit-tx-cuenta-destino"
                  value={cuentaDestino}
                  onChange={(e) => setCuentaDestino(e.target.value)}
                  className="
                    w-full px-3 py-2 rounded-xl
                    bg-slate-50 dark:bg-slate-950/60
                    border border-slate-200 dark:border-slate-800
                    text-slate-900 dark:text-slate-100
                    text-xs font-medium
                    focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                    transition cursor-pointer
                  "
                >
                  {carterasList.map((c) => (
                    <option key={c.id || c.nombre} value={c.nombre}>
                      {c.icono || "💳"} {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : isPagoDeuda ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="edit-tx-cuenta-origen-deuda"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                  >
                    <Wallet size={13} className="text-slate-400" />
                    <span>Pagar desde (Salida)</span>
                  </label>
                  <select
                    id="edit-tx-cuenta-origen-deuda"
                    value={cuenta}
                    onChange={(e) => setCuenta(e.target.value)}
                    className="
                      w-full px-3 py-2 rounded-xl
                      bg-slate-50 dark:bg-slate-950/60
                      border border-slate-200 dark:border-slate-800
                      text-slate-900 dark:text-slate-100
                      text-xs font-medium
                      focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                      transition cursor-pointer
                    "
                  >
                    {carterasDisponibles.map((c) => (
                      <option key={c.id || c.nombre} value={c.nombre}>
                        {c.icono || "💳"} {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="edit-tx-cuenta-destino-deuda"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                  >
                    <Wallet size={13} className="text-slate-400" />
                    <span>Cartera de Deuda (Abono)</span>
                  </label>
                  <select
                    id="edit-tx-cuenta-destino-deuda"
                    value={cuentaDestino}
                    onChange={(e) => setCuentaDestino(e.target.value)}
                    className="
                      w-full px-3 py-2 rounded-xl
                      bg-slate-50 dark:bg-slate-950/60
                      border border-slate-200 dark:border-slate-800
                      text-slate-900 dark:text-slate-100
                      text-xs font-medium
                      focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                      transition cursor-pointer
                    "
                  >
                    {carterasDeuda.map((c) => (
                      <option key={c.id || c.nombre} value={c.nombre}>
                        {c.icono || "💳"} {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-3 py-2 flex items-center gap-1.5 leading-snug">
                <span>💡 Este movimiento ejecutará el presupuesto de deuda y amortizará el saldo vivo de la cartera seleccionada</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="edit-tx-cuenta"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <Wallet size={13} className="text-slate-400" />
                <span>
                  {transaccion.tipo === "INGRESO"
                    ? "Cuenta de Depósito"
                    : "Medio de Pago / Cartera"}
                </span>
              </label>
              <select
                id="edit-tx-cuenta"
                value={cuenta}
                onChange={(e) => setCuenta(e.target.value)}
                className="
                  w-full px-3 py-2 rounded-xl
                  bg-slate-50 dark:bg-slate-950/60
                  border border-slate-200 dark:border-slate-800
                  text-slate-900 dark:text-slate-100
                  text-xs font-medium
                  focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                  transition cursor-pointer
                "
              >
                {carterasDisponibles.map((c) => (
                  <option key={c.id || c.nombre} value={c.nombre}>
                    {c.icono || "💳"} {c.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Fecha (calendario nativo sin botones rápidos ni futuro) */}
          {(() => {
            const origDateStr = toBogotaDateStr(transaccion.fecha);
            const originalCycle =
              transaccion.ciclo ||
              (origDateStr ? computeCycleForDateStr(origDateStr) : "");
            const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(fecha);
            const selectedCycle = isValidDate
              ? computeCycleForDateStr(fecha)
              : originalCycle;
            const isCycleReassigned = Boolean(
              isValidDate &&
                originalCycle &&
                selectedCycle &&
                selectedCycle !== originalCycle,
            );
            return (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <label
                    htmlFor="edit-tx-fecha"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 flex-shrink-0"
                  >
                    <Calendar size={13} className="text-slate-400" aria-hidden="true" />
                    <span>Fecha</span>
                  </label>
                  <input
                    id="edit-tx-fecha"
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
                    className="bg-transparent text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none cursor-pointer text-right min-w-0"
                  />
                </div>
                {fechaError && (
                  <p
                    className="px-3 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                    role="alert"
                  >
                    {fechaError}
                  </p>
                )}
                {!fechaError && isCycleReassigned && (
                  <p className="inline-flex self-start items-center px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                    Reasigna al ciclo {selectedCycle} · Corte 25
                  </p>
                )}
              </div>
            );
          })()}

          {/* Comentario / Detalle */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="edit-tx-detalle"
              className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
            >
              <FileText size={13} className="text-slate-400" />
              <span>Comentario o Detalle</span>
            </label>
            <input
              id="edit-tx-detalle"
              type="text"
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              placeholder="Opcional..."
              className="
                w-full px-3.5 py-2 rounded-xl
                bg-slate-50 dark:bg-slate-950/60
                border border-slate-200 dark:border-slate-800
                text-slate-900 dark:text-slate-100
                text-xs font-medium placeholder-slate-400
                focus:outline-none focus:ring-2 focus:ring-slate-400 dark:focus:ring-slate-600
                transition
              "
            />
          </div>

          {/* Botones de acción */}
          <div className="pt-2 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => {
                haptic();
                onClose();
              }}
              disabled={saving}
              className="
                flex-1 py-2.5 px-4 rounded-xl
                bg-slate-100 hover:bg-slate-200 text-slate-700
                dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200
                border border-slate-200 dark:border-slate-700
                text-xs font-bold tracking-wide transition cursor-pointer disabled:opacity-50
              "
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={saving}
              className="
                flex-1 py-2.5 px-4 rounded-xl
                bg-slate-900 hover:bg-slate-800 text-white
                dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900
                text-xs font-bold tracking-wide shadow-md hover:shadow-lg
                active:scale-[0.98] transition flex items-center justify-center gap-2
                cursor-pointer disabled:opacity-50
              "
            >
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Guardando...</span>
                </>
              ) : (
                <span>Guardar Cambios</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
