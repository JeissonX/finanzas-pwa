import type {
  CarteraInfo,
  GastoRecurrente,
  PresupuestoItem,
  CatalogoItem,
  Transaccion,
} from '../types/finance';
import { getDaysInBogotaMonth, getPayrollCycleId } from './format';
import { computeCycleForDateStr, getPeriodRange, toBogotaDateStr } from './periodFilter';

// ── Tipos de salida ──────────────────────────────────────────

export interface TarjetaProxima {
  wallet: CarteraInfo;
  diasRestantes: number;
  monto: number;
  periodoLegible: string;
}

export interface PagoProximo {
  id: string;
  nombre: string;
  monto: number;
  fecha: string; // YYYY-MM-DD
  diasFaltan: number;
  etiqueta: string; // Hoy | Mañana | En X días
  macroCategoria: string;
}

export interface PresupuestoMacroResumen {
  macro: string;
  gastado: number;
  presupuesto: number;
  pct: number;
  restante: number; // negativo si excedido
}

export interface DiaGasto {
  fecha: string;
  label: string;
  monto: number;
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
  tarjeta: TarjetaProxima | null;
  proximosPagos: PagoProximo[];
  totalProximos30: number;
  topPresupuestos: PresupuestoMacroResumen[];
  presupuestoCiclo: PresupuestoMacroResumen;
  ultimos7: DiaGasto[];
  topMacro7: string | null;
  max7: number;
}

export interface HomeMetricsInput {
  transacciones: Transaccion[];
  carteras: CarteraInfo[];
  presupuestos: PresupuestoItem[];
  gastosRecurrentes: GastoRecurrente[];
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

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const WEEKDAY_LETTERS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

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

// ── Lógica de tarjeta de crédito (misma que CreditCardCycleModal) ──

export interface CardCycle {
  startDateStr: string;
  endDateStr: string;
  periodoLegible: string;
  diffDays: number;
}

export function computeCardCycle(diaCorte: number, diaPago: number, todayStr: string): CardCycle {
  const [year, month, day] = todayStr.split('-').map(Number);

  let startYear: number;
  let startMonth: number;
  let endYear: number;
  let endMonth: number;
  let payYear: number;
  let payMonth: number;

  if (day <= diaCorte) {
    startYear = month === 1 ? year - 1 : year;
    startMonth = month === 1 ? 12 : month - 1;
    endYear = year;
    endMonth = month;
    payYear = year;
    payMonth = month;
  } else {
    startYear = year;
    startMonth = month;
    endYear = month === 12 ? year + 1 : year;
    endMonth = month === 12 ? 1 : month + 1;
    payYear = endYear;
    payMonth = endMonth;
  }

  const startDay = Math.min(diaCorte + 1, getDaysInBogotaMonth(startYear, startMonth));
  const endDay = Math.min(diaCorte, getDaysInBogotaMonth(endYear, endMonth));
  const payDay = Math.min(diaPago, getDaysInBogotaMonth(payYear, payMonth));

  const pad = (n: number) => String(n).padStart(2, '0');
  const startDateStr = `${startYear}-${pad(startMonth)}-${pad(startDay)}`;
  const endDateStr = `${endYear}-${pad(endMonth)}-${pad(endDay)}`;
  const payStr = `${payYear}-${pad(payMonth)}-${pad(payDay)}`;

  return {
    startDateStr,
    endDateStr,
    periodoLegible: `${startDay} ${SHORT_MONTHS[startMonth - 1]} – ${endDay} ${SHORT_MONTHS[endMonth - 1]}`,
    diffDays: diffDays(todayStr, payStr),
  };
}

function isCreditWallet(c: CarteraInfo): boolean {
  const t = normalize(c.tipo);
  return t === 'credito' || t.includes('credito');
}

function pickTarjeta(carteras: CarteraInfo[], txs: Transaccion[], todayStr: string): TarjetaProxima | null {
  const candidatas: TarjetaProxima[] = [];

  for (const w of carteras) {
    if (w.activa === false || !isCreditWallet(w)) continue;
    if (w.dia_corte == null || w.dia_pago == null) continue;

    const cycle = computeCardCycle(w.dia_corte, w.dia_pago, todayStr);
    let monto = 0;
    for (const t of txs) {
      if (t.tipo !== 'GASTO') continue;
      const match =
        (t.cuenta && (t.cuenta === w.nombre || t.cuenta === w.id)) ||
        (t.cuentaOrigen && (t.cuentaOrigen === w.nombre || t.cuentaOrigen === w.id));
      if (!match) continue;
      const d = toBogotaDateStr(t.fecha);
      if (d >= cycle.startDateStr && d <= cycle.endDateStr) monto += txMonto(t);
    }

    candidatas.push({
      wallet: w,
      diasRestantes: cycle.diffDays,
      monto,
      periodoLegible: cycle.periodoLegible,
    });
  }

  if (candidatas.length === 0) return null;

  // Prioridad: la que vence más pronto (sin vencidas), desempata por mayor monto.
  candidatas.sort((a, b) => {
    const aa = a.diasRestantes >= 0 ? a.diasRestantes : 999 - a.diasRestantes;
    const bb = b.diasRestantes >= 0 ? b.diasRestantes : 999 - b.diasRestantes;
    return aa - bb || b.monto - a.monto;
  });
  return candidatas[0];
}

// ── Próximos pagos recurrentes ──

function etiquetaDias(n: number): string {
  if (n <= 0) return 'Hoy';
  if (n === 1) return 'Mañana';
  return `En ${n} días`;
}

function computeProximosPagos(
  recurrentes: GastoRecurrente[],
  todayStr: string,
): PagoProximo[] {
  const limite = addDays(todayStr, 30);
  const [ty, tm] = todayStr.split('-').map(Number);
  const out: PagoProximo[] = [];

  for (const r of recurrentes) {
    if (!r.activo) continue;
    const dia = Math.max(1, Math.trunc(Number(r.diaPago) || 1));

    for (let offset = 0; offset <= 2; offset++) {
      const idx = tm - 1 + offset;
      const y = ty + Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      const eff = Math.min(dia, getDaysInBogotaMonth(y, m)); // acota 29–31 al último día
      const fecha = `${y}-${String(m).padStart(2, '0')}-${String(eff).padStart(2, '0')}`;
      if (fecha < todayStr) continue;
      if (fecha > limite) break;
      if (r.ultimoCicloEjecutado && computeCycleForDateStr(fecha) === r.ultimoCicloEjecutado) continue;

      const diasFaltan = diffDays(todayStr, fecha);
      out.push({
        id: r.id,
        nombre: r.nombre,
        monto: Math.trunc(Number(r.monto) || 0),
        fecha,
        diasFaltan,
        etiqueta: etiquetaDias(diasFaltan),
        macroCategoria: r.macroCategoria,
      });
      break;
    }
  }

  return out.sort((a, b) => a.diasFaltan - b.diasFaltan || b.monto - a.monto);
}

// ── Presupuesto por macro ──

function buildResumen(macro: string, gastado: number, presupuesto: number): PresupuestoMacroResumen {
  const pct = presupuesto > 0 ? (gastado / presupuesto) * 100 : 0;
  return { macro, gastado, presupuesto, pct, restante: presupuesto - gastado };
}

// ── Función principal ──

export function computeHomeMetrics(input: HomeMetricsInput): HomeMetrics {
  const now = input.now ?? new Date();
  const todayStr = toBogotaDateStr(now);
  const cicloId = input.cicloActivo ?? getPayrollCycleId(now);

  const range = getPeriodRange({ preset: 'CICLO_ACTUAL', desde: '', hasta: '' });
  const { desde, hasta } = range;
  const rangoLabel = range.label.toLowerCase();

  const gastos = input.transacciones.filter(t => t.tipo === 'GASTO');
  const gastosCiclo = gastos.filter(t => {
    const d = toBogotaDateStr(t.fecha);
    return d !== '' && d >= desde && d <= hasta;
  });

  const gastadoCiclo = gastosCiclo.reduce((s, t) => s + txMonto(t), 0);

  // Fijos por venir
  const activos = input.gastosRecurrentes.filter(r => r.activo);
  const fijosPorVenir = activos
    .filter(r => r.ultimoCicloEjecutado !== cicloId)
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

  // Tarjeta y próximos pagos
  const tarjeta = pickTarjeta(input.carteras, input.transacciones, todayStr);
  const todosProximos = computeProximosPagos(input.gastosRecurrentes, todayStr);
  const totalProximos30 = todosProximos.reduce((s, p) => s + p.monto, 0);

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

  // Últimos 7 días
  const ultimos7: DiaGasto[] = [];
  for (let i = 6; i >= 0; i--) {
    const fecha = addDays(todayStr, -i);
    const monto = gastos
      .filter(t => toBogotaDateStr(t.fecha) === fecha)
      .reduce((s, t) => s + txMonto(t), 0);
    ultimos7.push({
      fecha,
      label: i === 0 ? 'Hoy' : WEEKDAY_LETTERS[new Date(parseStr(fecha)).getUTCDay()],
      monto,
      esHoy: i === 0,
    });
  }
  const desde7 = ultimos7[0].fecha;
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
    tarjeta,
    proximosPagos: todosProximos.slice(0, 4),
    totalProximos30,
    topPresupuestos,
    presupuestoCiclo,
    ultimos7,
    topMacro7: top7 ? top7.nombre : null,
    max7: Math.max(0, ...ultimos7.map(d => d.monto)),
  };
}
