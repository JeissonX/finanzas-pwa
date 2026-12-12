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
  totalPagar: number; // consumos del corte actual
  saldoUsado: number; // deuda total de la tarjeta
  limite: number;
  disponible: number;
  pctUsado: number; // 0..100
  montoAPagar: number; // sugerido para "Marcar como pagado"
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

  const totalPagar = consumos.reduce((s, t) => s + Math.trunc(Number(t.monto) || 0), 0);

  // saldo_actual negativo = deuda total (misma convención de siempre)
  const saldo = getWalletSaldo(wallet);
  const saldoUsado = saldo < 0 ? Math.abs(saldo) : Math.max(0, totalPagar);

  const limite =
    wallet.limite_credito != null && Number(wallet.limite_credito) > 0
      ? Math.trunc(Number(wallet.limite_credito))
      : 0;
  const disponible = limite > 0 ? Math.max(0, limite - saldoUsado) : 0;
  const pctUsado = limite > 0 ? Math.min(100, Math.max(0, (saldoUsado / limite) * 100)) : 0;
  const montoAPagar = totalPagar > 0 ? totalPagar : saldoUsado;

  return { cycle, consumos, totalPagar, saldoUsado, limite, disponible, pctUsado, montoAPagar };
}
