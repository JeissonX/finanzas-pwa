import type { CarteraInfo } from '../types/finance';
import { getWalletSaldo } from './creditCardCycle';
import { toBogotaDateStr } from './periodFilter';

const DAY_MS = 24 * 60 * 60 * 1000;

function parse(s: string): number {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Bolsillos / cuentas de ahorro: tipos `inversion` y `remunerado`. */
export function isSavingsWallet(c: Pick<CarteraInfo, 'tipo'>): boolean {
  const t = (c.tipo || '').toLowerCase();
  return t === 'inversion' || t === 'remunerado';
}

export function hasGoal(c: CarteraInfo): boolean {
  return c.meta_monto != null && Number(c.meta_monto) > 0;
}

export interface SavingsGoalStats {
  meta: number;
  saldo: number;
  pct: number; // 0..100
  falta: number;
  diasTotales: number;
  diasTranscurridos: number;
  diasRestantes: number;
  porDia: number;
  porCiclo: number; // por mes/ciclo de 30 días
  vencida: boolean;
  cumplida: boolean;
}

export function computeSavingsGoal(
  wallet: CarteraInfo,
  saldoOverride?: number,
  todayStr: string = toBogotaDateStr(new Date()),
): SavingsGoalStats {
  const meta = Math.trunc(Number(wallet.meta_monto) || 0);
  const saldo = Math.trunc(saldoOverride ?? getWalletSaldo(wallet));
  const falta = Math.max(0, meta - saldo);
  const pct = meta > 0 ? Math.min(100, Math.max(0, (saldo / meta) * 100)) : 0;

  const inicio = wallet.meta_fecha_inicio ? parse(wallet.meta_fecha_inicio) : null;
  const fin = wallet.meta_fecha_objetivo ? parse(wallet.meta_fecha_objetivo) : null;
  const hoy = parse(todayStr);

  const diasTotales = inicio !== null && fin !== null ? Math.max(1, Math.round((fin - inicio) / DAY_MS) + 1) : 0;
  const diasTranscurridos =
    inicio !== null ? Math.min(diasTotales || Infinity, Math.max(0, Math.round((hoy - inicio) / DAY_MS) + 1)) : 0;
  const diasRestantes = fin !== null ? Math.max(0, Math.round((fin - hoy) / DAY_MS)) : 0;

  const diasParaCalcular = Math.max(1, diasRestantes);
  const porDia = falta > 0 && fin !== null ? Math.ceil(falta / diasParaCalcular) : 0;
  const porCiclo = falta > 0 && fin !== null ? Math.ceil(falta / Math.max(1, diasParaCalcular / 30)) : 0;

  return {
    meta,
    saldo,
    pct,
    falta,
    diasTotales,
    diasTranscurridos,
    diasRestantes,
    porDia,
    porCiclo,
    vencida: fin !== null && hoy > fin && falta > 0,
    cumplida: meta > 0 && saldo >= meta,
  };
}
