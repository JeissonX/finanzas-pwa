import type { CarteraInfo, Transaccion } from '../types/finance';
import { getDaysInBogotaMonth } from './format';
import { toBogotaDateStr } from './periodFilter';

/**
 * Fuente única de verdad para el ciclo de facturación de tarjetas de crédito
 * (America/Bogota). Usada por Inicio, Carteras y CreditCardCycleModal.
 */

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, '0');

export interface CardCycle {
  startDateStr: string;
  endDateStr: string;
  payDateStr: string;
  periodoLegible: string;
  fechaPagoLegible: string;
  pagoCorto: string; // "05 Dic"
  diffDays: number;
  startDay: number;
  startMonth: number;
  endDay: number;
  endMonth: number;
  payDay: number;
  payMonth: number;
  payYear: number;
}

export function computeCardCycle(
  diaCorte: number,
  diaPago: number,
  todayStr: string = toBogotaDateStr(new Date()),
): CardCycle {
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

  const payDateStr = `${payYear}-${pad(payMonth)}-${pad(payDay)}`;
  const diffDays = Math.round(
    (Date.UTC(payYear, payMonth - 1, payDay) - Date.UTC(year, month - 1, day)) / DAY_MS,
  );

  return {
    startDateStr: `${startYear}-${pad(startMonth)}-${pad(startDay)}`,
    endDateStr: `${endYear}-${pad(endMonth)}-${pad(endDay)}`,
    payDateStr,
    periodoLegible: `${startDay} ${SHORT_MONTHS[startMonth - 1]} – ${endDay} ${SHORT_MONTHS[endMonth - 1]}`,
    fechaPagoLegible: `${payDay} de ${MONTH_NAMES[payMonth - 1]} de ${payYear}`,
    pagoCorto: `${pad(payDay)} ${SHORT_MONTHS[payMonth - 1]}`,
    diffDays,
    startDay,
    startMonth,
    endDay,
    endMonth,
    payDay,
    payMonth,
    payYear,
  };
}

export function isCreditWallet(c: Pick<CarteraInfo, 'tipo'>): boolean {
  const t = (c.tipo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return t.includes('credito');
}

export function getWalletSaldo(c: CarteraInfo): number {
  const raw = c.saldo_actual ?? c.saldoActual ?? c.saldo ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export interface CardStatement {
  cycle: CardCycle;
  consumos: Transaccion[];
  /** Suma bruta de gastos en la ventana del corte (referencia). */
  totalConsumosCorte: number;
  /** Deuda real actual de la cartera: Math.max(0, -saldo_actual). */
  deudaActual: number;
  limite: number;
  /** Cupo disponible real (null si la tarjeta no tiene limite_credito > 0). */
  disponible: number | null;
  /** Porcentaje de uso estrictamente sobre deudaActual / limite. */
  usadoPct: number;
  /** Monto a pagar del corte, acotado siempre a <= deudaActual. */
  montoAPagar: number;
}

export function computeCardStatement(
  wallet: CarteraInfo,
  txs: Transaccion[],
  opts: { diaCorte?: number; diaPago?: number; todayStr?: string } = {},
): CardStatement {
  const diaCorte = opts.diaCorte ?? wallet.dia_corte ?? 15;
  const diaPago = opts.diaPago ?? wallet.dia_pago ?? 5;
  const cycle = computeCardCycle(diaCorte, diaPago, opts.todayStr);

  const consumos = txs
    .filter(t => {
      if (t.tipo !== 'GASTO') return false;
      const match =
        (t.cuenta && (t.cuenta === wallet.nombre || t.cuenta === wallet.id)) ||
        (t.cuentaOrigen && (t.cuentaOrigen === wallet.nombre || t.cuentaOrigen === wallet.id));
      if (!match) return false;
      const d = toBogotaDateStr(t.fecha);
      return d >= cycle.startDateStr && d <= cycle.endDateStr;
    })
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());

  const totalConsumosCorte = consumos.reduce((s, t) => s + Math.trunc(Number(t.monto) || 0), 0);

  // Única fuente de verdad contable: deuda real = Math.max(0, -saldo_actual)
  const deudaActual = Math.max(0, Math.trunc(-getWalletSaldo(wallet)));

  const limite =
    wallet.limite_credito != null && Number(wallet.limite_credito) > 0
      ? Math.trunc(Number(wallet.limite_credito))
      : 0;
  const disponible = limite > 0 ? Math.max(0, Math.trunc(limite - deudaActual)) : null;
  const usadoPct = limite > 0 ? Math.min(100, Math.max(0, (deudaActual / limite) * 100)) : 0;

  let montoAPagar = 0;
  if (deudaActual === 0) {
    montoAPagar = 0;
  } else if (totalConsumosCorte > 0) {
    montoAPagar = Math.min(totalConsumosCorte, deudaActual);
  } else {
    montoAPagar = deudaActual;
  }

  return {
    cycle,
    consumos,
    totalConsumosCorte,
    deudaActual,
    limite,
    disponible,
    usadoPct,
    montoAPagar,
  };
}
