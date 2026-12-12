import type {
  CarteraInfo,
  GastoRecurrente,
  GastoRecurrenteOmitido,
  Transaccion,
} from '../types/finance';
import { getDaysInBogotaMonth, getPayrollCycleId } from './format';
import {
  getPeriodRange,
  getTodayBogotaStr,
  toBogotaDateStr,
  type PeriodFilter,
} from './periodFilter';

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const pad = (n: number) => String(n).padStart(2, '0');

function parseDateUtc(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function addDays(dateStr: string, n: number): string {
  return fmtUtc(parseDateUtc(dateStr) + n * DAY_MS);
}

function txMonto(t: Transaccion): number {
  return Math.trunc(Number(t.monto) || 0);
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function cycleBounds(cycleId: string): { desde: string; hasta: string } {
  const [y, m] = cycleId.split('-').map(Number);
  const next = shiftMonth(y, m, 1);
  return {
    desde: `${y}-${pad(m)}-25`,
    hasta: `${next.year}-${pad(next.month)}-24`,
  };
}

// ── 1. Delta vs ciclo Corte 25 anterior ──────────────────────

export interface PreviousCycleDelta {
  gastoAnterior: number;
  deltaPct: number | null;
}

export function computePreviousCycleDelta(
  transacciones: Transaccion[],
  periodFilter: PeriodFilter,
): PreviousCycleDelta {
  if (periodFilter.preset !== 'CICLO_ACTUAL' && periodFilter.preset !== 'CICLO_ANTERIOR') {
    return { gastoAnterior: 0, deltaPct: null };
  }

  const currentRange = getPeriodRange(periodFilter);
  const [startY, startM] = currentRange.desde.split('-').map(Number);
  const prevStart = shiftMonth(startY, startM, -1);
  const prevDesde = `${prevStart.year}-${pad(prevStart.month)}-25`;
  const prevHasta = `${startY}-${pad(startM)}-24`;

  let gastoActual = 0;
  let gastoAnterior = 0;

  for (const tx of transacciones) {
    if (tx.tipo !== 'GASTO') continue;
    const d = toBogotaDateStr(tx.fecha);
    if (!d) continue;
    const m = txMonto(tx);
    if (d >= currentRange.desde && d <= currentRange.hasta) {
      gastoActual += m;
    } else if (d >= prevDesde && d <= prevHasta) {
      gastoAnterior += m;
    }
  }

  if (gastoAnterior <= 0) {
    return { gastoAnterior: 0, deltaPct: null };
  }

  const deltaPct = Math.round(((gastoActual - gastoAnterior) / gastoAnterior) * 100);
  return { gastoAnterior, deltaPct };
}

// ── 2. Gastos fijos pendientes del ciclo activo ──────────────

export interface PendingRecurringSummary {
  totalPendiente: number;
  cantidadPendiente: number;
  itemsPorDia: Record<string, number>;
}

export function computePendingRecurringForActiveCycle(
  gastosRecurrentes: GastoRecurrente[],
  omitidos: GastoRecurrenteOmitido[],
  cicloActivo: string = getPayrollCycleId(),
): PendingRecurringSummary {
  const omitidosSet = new Set(omitidos.map(o => `${o.recurrente_id}|${o.ciclo}`));
  const [startY, startM] = cicloActivo.split('-').map(Number);
  const end = shiftMonth(startY, startM, 1);

  let totalPendiente = 0;
  let cantidadPendiente = 0;
  const itemsPorDia: Record<string, number> = {};

  for (const r of gastosRecurrentes) {
    if (!r.activo) continue;
    if (r.ultimoCicloEjecutado === cicloActivo) continue;
    if (omitidosSet.has(`${r.id}|${cicloActivo}`)) continue;

    const monto = Math.trunc(Number(r.monto) || 0);
    if (monto <= 0) continue;

    const dia = Math.max(1, Math.min(31, Math.trunc(Number(r.diaPago) || 1)));
    let dateStr: string;
    if (dia >= 25) {
      const eff = Math.min(dia, getDaysInBogotaMonth(startY, startM));
      dateStr = `${startY}-${pad(startM)}-${pad(eff)}`;
    } else {
      const eff = Math.min(dia, getDaysInBogotaMonth(end.year, end.month));
      dateStr = `${end.year}-${pad(end.month)}-${pad(eff)}`;
    }

    totalPendiente += monto;
    cantidadPendiente += 1;
    itemsPorDia[dateStr] = (itemsPorDia[dateStr] || 0) + monto;
  }

  return { totalPendiente, cantidadPendiente, itemsPorDia };
}

// ── 3. Distribución por forma de pago ────────────────────────

const PAYMENT_PALETTE = [
  '#2563EB', // azul
  '#4F46E5', // índigo
  '#059669', // esmeralda
  '#D97706', // ámbar
  '#E11D48', // rosa
  '#0891B2', // cian
  '#64748B', // pizarra
];

export interface PaymentMethodItem {
  cuenta: string;
  monto: number;
  pct: number;
  color: string;
  icono?: string;
}

export function computePaymentMethodBreakdown(
  txsPeriodo: Transaccion[],
  carteras: CarteraInfo[] = [],
): { items: PaymentMethodItem[]; total: number } {
  const map = new Map<string, number>();
  let total = 0;

  for (const tx of txsPeriodo) {
    if (tx.tipo !== 'GASTO') continue;
    const cuenta = (tx.cuentaOrigen || tx.cuenta || 'Sin cuenta').trim() || 'Sin cuenta';
    const m = txMonto(tx);
    map.set(cuenta, (map.get(cuenta) || 0) + m);
    total += m;
  }

  const iconByName = new Map<string, string>();
  for (const c of carteras) {
    if (c.icono) iconByName.set(c.nombre, c.icono);
  }

  const items: PaymentMethodItem[] = Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cuenta, monto], idx) => ({
      cuenta,
      monto,
      pct: total > 0 ? Math.round((monto / total) * 100) : 0,
      color: PAYMENT_PALETTE[idx % PAYMENT_PALETTE.length],
      icono: iconByName.get(cuenta),
    }));

  return { items, total };
}

// ── 4. Serie temporal: Diario | Semanal | Mensual ────────────

export type TimeSeriesGranularity = 'diario' | 'semanal' | 'mensual';

export interface TimeSeriesPoint {
  label: string;
  dateStr: string;
  ejecutado: number;
  proyectado: number;
}

export function computeTimeSeries(
  transacciones: Transaccion[],
  periodFilter: PeriodFilter,
  granularity: TimeSeriesGranularity,
  pendingByDay: Record<string, number> = {},
): { points: TimeSeriesPoint[]; maxVal: number } {
  const todayStr = getTodayBogotaStr();
  const range = getPeriodRange(periodFilter);

  const gastosByDate = new Map<string, number>();
  for (const tx of transacciones) {
    if (tx.tipo !== 'GASTO') continue;
    const d = toBogotaDateStr(tx.fecha);
    if (!d) continue;
    gastosByDate.set(d, (gastosByDate.get(d) || 0) + txMonto(tx));
  }

  const points: TimeSeriesPoint[] = [];

  if (granularity === 'diario') {
    let cur = range.desde;
    let safety = 0;
    while (cur <= range.hasta && safety < 120) {
      const [, m, d] = cur.split('-').map(Number);
      const ejecutado = gastosByDate.get(cur) || 0;
      const proyectado =
        periodFilter.preset === 'CICLO_ACTUAL' && cur >= todayStr
          ? pendingByDay[cur] || 0
          : 0;
      const label = d === 25 || d === 1 ? `${d} ${SHORT_MONTHS[m - 1]}` : String(d);
      points.push({ label, dateStr: cur, ejecutado, proyectado });
      cur = addDays(cur, 1);
      safety += 1;
    }
  } else if (granularity === 'semanal') {
    const endAnchor = periodFilter.preset === 'CICLO_ACTUAL' && todayStr <= range.hasta ? todayStr : range.hasta;
    const endDow = new Date(parseDateUtc(endAnchor)).getUTCDay();
    const lastMonday = addDays(endAnchor, -((endDow + 6) % 7));

    // Calcular lunes inicial del periodo y garantizar al menos 6 semanas para contexto
    const startDow = new Date(parseDateUtc(range.desde)).getUTCDay();
    const periodFirstMonday = addDays(range.desde, -((startDow + 6) % 7));
    const minSixMonday = addDays(lastMonday, -5 * 7);
    let curMonday = periodFirstMonday < minSixMonday ? periodFirstMonday : minSixMonday;

    let safety = 0;
    while (curMonday <= lastMonday && safety < 24) {
      let ejecutado = 0;
      let d = curMonday;
      for (let i = 0; i < 7; i++) {
        ejecutado += gastosByDate.get(d) || 0;
        d = addDays(d, 1);
      }
      const [, m, day] = curMonday.split('-').map(Number);
      points.push({
        label: `${day} ${SHORT_MONTHS[m - 1]}`,
        dateStr: curMonday,
        ejecutado,
        proyectado: 0,
      });
      curMonday = addDays(curMonday, 7);
      safety += 1;
    }
  } else {
    // 'mensual': últimos 6 ciclos Corte 25 (YYYY-MM)
    const activeCycle = getPayrollCycleId();
    const [cy, cm] = activeCycle.split('-').map(Number);

    for (let i = 5; i >= 0; i--) {
      const c = shiftMonth(cy, cm, -i);
      const cid = `${c.year}-${pad(c.month)}`;
      const bounds = cycleBounds(cid);
      let ejecutado = 0;
      for (const [d, val] of gastosByDate.entries()) {
        if (d >= bounds.desde && d <= bounds.hasta) {
          ejecutado += val;
        }
      }
      points.push({
        label: SHORT_MONTHS[c.month - 1],
        dateStr: cid,
        ejecutado,
        proyectado: 0,
      });
    }
  }

  const maxVal = points.reduce((mx, p) => Math.max(mx, p.ejecutado + p.proyectado), 0);
  return { points, maxVal };
}
