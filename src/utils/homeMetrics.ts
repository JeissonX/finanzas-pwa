import type {
  GastoRecurrente,
  GastoRecurrenteOmitido,
  PresupuestoItem,
  CatalogoItem,
  Transaccion,
} from '../types/finance';
import { getPayrollCycleId } from './format';
import { getPeriodRange, toBogotaDateStr } from './periodFilter';

// ── Tipos de salida ──────────────────────────────────────────

export interface PresupuestoMacroResumen {
  macro: string;
  gastado: number;
  presupuesto: number;
  pct: number;
  restante: number; // negativo si excedido
}

export interface DiaGasto {
  dateStr: string;
  label: string;
  fechaCorta: string; // ej. "Mié 9 dic" o "Hoy"
  total: number;
  cantidadGastos: number;
  esHoy: boolean;
}

export interface HomeMetrics {
  cicloId: string;
  rangoLabel: string;
  gastadoCiclo: number;
  cantidadGastosCiclo: number;
  fijosPorVenir: number;
  proyeccion: number;
  gastoHoy: number;
  gastoSemana: number;
  promedioDiario: number;
  diasTranscurridosCiclo: number;
  topPresupuestos: PresupuestoMacroResumen[];
  presupuestoCiclo: PresupuestoMacroResumen;
  ultimos7Dias: DiaGasto[];
  topMacro7: string | null;
  max7: number;
}

export interface HomeMetricsInput {
  transacciones: Transaccion[];
  presupuestos: PresupuestoItem[];
  gastosRecurrentes: GastoRecurrente[];
  gastosRecurrentesOmitidos?: GastoRecurrenteOmitido[];
  catalogo?: CatalogoItem[];
  cicloActivo?: string;
  now?: Date;
}

// ── Helpers de fecha (strings YYYY-MM-DD, sin depender del huso del navegador) ──

const DAY_MS = 24 * 60 * 60 * 1000;

function parseStr(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function addDays(s: string, n: number): string {
  return fmtUtc(parseStr(s) + n * DAY_MS);
}

function diffDays(from: string, to: string): number {
  return Math.round((parseStr(to) - parseStr(from)) / DAY_MS);
}

const WEEKDAY_LETTERS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function normalize(s: string | undefined | null): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function txMacro(t: Transaccion): string {
  return (t.categoria || t.macroCategoria || t.macro || 'Varios').trim() || 'Varios';
}

function txMonto(t: Transaccion): number {
  return Math.trunc(Number(t.monto) || 0);
}

const MACROS_INGRESO = new Set(['ingresos laborales', 'otros ingresos']);

function buildOmitidosSet(omitidos?: GastoRecurrenteOmitido[]): Set<string> {
  return new Set((omitidos || []).map(o => `${o.recurrente_id}|${o.ciclo}`));
}

function buildResumen(macro: string, gastado: number, presupuesto: number): PresupuestoMacroResumen {
  const pct = presupuesto > 0 ? (gastado / presupuesto) * 100 : 0;
  return { macro, gastado, presupuesto, pct, restante: presupuesto - gastado };
}

// ── Función principal ────────────────────────────────────────

export function computeHomeMetrics(input: HomeMetricsInput): HomeMetrics {
  const now = input.now ?? new Date();
  const todayStr = toBogotaDateStr(now);
  const cicloId = input.cicloActivo ?? getPayrollCycleId(now);
  const omitidos = buildOmitidosSet(input.gastosRecurrentesOmitidos);

  const range = getPeriodRange({ preset: 'CICLO_ACTUAL', desde: '', hasta: '' });
  const { desde, hasta } = range;
  const rangoLabel = range.label.toLowerCase();

  const gastos = input.transacciones.filter(t => t.tipo === 'GASTO');
  const gastosCiclo = gastos.filter(t => {
    const d = toBogotaDateStr(t.fecha);
    return d !== '' && d >= desde && d <= hasta;
  });

  const gastadoCiclo = gastosCiclo.reduce((s, t) => s + txMonto(t), 0);

  // Fijos por venir (excluye ejecutados y omitidos en este ciclo)
  const activos = input.gastosRecurrentes.filter(r => r.activo);
  const fijosPorVenir = activos
    .filter(r => r.ultimoCicloEjecutado !== cicloId && !omitidos.has(`${r.id}|${cicloId}`))
    .reduce((s, r) => s + Math.trunc(Number(r.monto) || 0), 0);

  // KPIs
  const gastoHoy = gastos
    .filter(t => toBogotaDateStr(t.fecha) === todayStr)
    .reduce((s, t) => s + txMonto(t), 0);

  const dow = new Date(parseStr(todayStr)).getUTCDay(); // 0=domingo
  const lunes = addDays(todayStr, -((dow + 6) % 7));
  const gastoSemana = gastos
    .filter(t => {
      const d = toBogotaDateStr(t.fecha);
      return d >= lunes && d <= todayStr;
    })
    .reduce((s, t) => s + txMonto(t), 0);

  const diasTranscurridosCiclo = Math.max(1, diffDays(desde, todayStr) + 1);
  const promedioDiario = Math.trunc(gastadoCiclo / Math.max(1, diasTranscurridosCiclo));

  // Presupuestos por macro (solo gasto)
  const presMap = new Map<string, number>();
  for (const p of input.presupuestos) {
    const key = normalize(p.macro);
    if (!key || MACROS_INGRESO.has(key)) continue;
    presMap.set(key, (presMap.get(key) || 0) + Math.trunc(Number(p.presupuesto) || 0));
  }
  if (presMap.size === 0 && input.catalogo) {
    for (const c of input.catalogo) {
      if (c.activo === false || c.tipo === 'INGRESO') continue;
      const key = normalize(c.macro_categoria);
      if (!key || MACROS_INGRESO.has(key)) continue;
      presMap.set(key, (presMap.get(key) || 0) + Math.trunc(Number(c.presupuesto_base) || 0));
    }
  }
  const presupuestoTotal = Array.from(presMap.values()).reduce((s, v) => s + v, 0);

  const gastadoPorMacro = new Map<string, { nombre: string; total: number }>();
  for (const t of gastosCiclo) {
    const nombre = txMacro(t);
    const key = normalize(nombre);
    const cur = gastadoPorMacro.get(key) || { nombre, total: 0 };
    cur.total += txMonto(t);
    gastadoPorMacro.set(key, cur);
  }
  const topPresupuestos = Array.from(gastadoPorMacro.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 2)
    .map(([key, v]) => buildResumen(v.nombre, v.total, presMap.get(key) || 0));

  const presupuestoCiclo = buildResumen('Todo el ciclo', gastadoCiclo, presupuestoTotal);

  // Últimos 7 días (con dateStr, fechaCorta, total y cantidadGastos)
  const ultimos7Dias: DiaGasto[] = [];
  for (let i = 6; i >= 0; i--) {
    const dateStr = addDays(todayStr, -i);
    const delDia = gastos.filter(t => toBogotaDateStr(t.fecha) === dateStr);
    const total = delDia.reduce((s, t) => s + txMonto(t), 0);
    const utcDay = new Date(parseStr(dateStr)).getUTCDay();
    const [, m, d] = dateStr.split('-').map(Number);
    const esHoy = i === 0;
    ultimos7Dias.push({
      dateStr,
      label: esHoy ? 'Hoy' : WEEKDAY_LETTERS[utcDay],
      fechaCorta: esHoy ? 'Hoy' : `${WEEKDAY_SHORT[utcDay]} ${d} ${MONTH_SHORT[m - 1]}`,
      total,
      cantidadGastos: delDia.length,
      esHoy,
    });
  }

  const desde7 = ultimos7Dias[0].dateStr;
  const macro7 = new Map<string, { nombre: string; total: number }>();
  for (const t of gastos) {
    const d = toBogotaDateStr(t.fecha);
    if (d < desde7 || d > todayStr) continue;
    const nombre = txMacro(t);
    const key = normalize(nombre);
    const cur = macro7.get(key) || { nombre, total: 0 };
    cur.total += txMonto(t);
    macro7.set(key, cur);
  }
  const top7 = Array.from(macro7.values()).sort((a, b) => b.total - a.total)[0];

  return {
    cicloId,
    rangoLabel,
    gastadoCiclo,
    cantidadGastosCiclo: gastosCiclo.length,
    fijosPorVenir,
    proyeccion: gastadoCiclo + fijosPorVenir,
    gastoHoy,
    gastoSemana,
    promedioDiario,
    diasTranscurridosCiclo,
    topPresupuestos,
    presupuestoCiclo,
    ultimos7Dias,
    topMacro7: top7 ? top7.nombre : null,
    max7: Math.max(0, ...ultimos7Dias.map(d => d.total)),
  };
}
