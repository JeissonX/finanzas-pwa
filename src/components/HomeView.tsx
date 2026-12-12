import { useMemo, useState } from 'react';
import { ChevronRight, CreditCard, CalendarClock } from 'lucide-react';
import AppCard from './ui/AppCard';
import CategoryIconBadge from './ui/CategoryIconBadge';
import ProgressBar from './ui/ProgressBar';
import CreditCardCycleModal from './CreditCardCycleModal';
import { usePrivacy } from '../context/PrivacyContext';
import { computeHomeMetrics, type PresupuestoMacroResumen } from '../utils/homeMetrics';
import { fetchAppData } from '../services/api';
import { haptic } from '../utils/format';
import type {
  CarteraInfo,
  CatalogoItem,
  GastoRecurrente,
  GastoRecurrenteOmitido,
  PresupuestoItem,
  TabNavegacion,
  Transaccion,
} from '../types/finance';
import type { RegisterPreset } from './QuickRegister';

export type CarterasFocus = 'programados' | 'prestamos';

interface HomeViewProps {
  transacciones: Transaccion[];
  carteras: CarteraInfo[];
  presupuestos: PresupuestoItem[];
  gastosRecurrentes: GastoRecurrente[];
  gastosRecurrentesOmitidos?: GastoRecurrenteOmitido[];
  catalogo: CatalogoItem[];
  cicloActivo: string;
  onNavigate: (tab: TabNavegacion, focus?: CarterasFocus) => void;
  onOpenRegister?: (preset?: RegisterPreset | null) => void;
}

function SectionHeader({
  title,
  right,
  onClick,
  rightLabel,
}: {
  title: string;
  right?: string;
  onClick?: () => void;
  rightLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between mb-2">
      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
      {onClick ? (
        <button
          type="button"
          onClick={() => {
            haptic();
            onClick();
          }}
          className="flex items-center gap-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
          aria-label={rightLabel ?? right}
        >
          {right}
          <ChevronRight size={14} />
        </button>
      ) : (
        right && <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">{right}</span>
      )}
    </div>
  );
}

function BudgetRow({
  macro,
  data,
  showIcon,
  maskCOP,
}: {
  macro: string;
  data: PresupuestoMacroResumen;
  showIcon: boolean;
  maskCOP: (n: number) => string;
}) {
  const hasBudget = data.presupuesto > 0;
  const excedido = hasBudget && data.restante < 0;
  return (
    <div className="flex items-start gap-3">
      {showIcon && <CategoryIconBadge macro={macro} />}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{macro}</span>
          {hasBudget && (
            <span className="text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
              {Math.round(data.pct)}%
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
          {maskCOP(data.gastado)}
          {hasBudget ? ` de ${maskCOP(data.presupuesto)}` : ' · sin presupuesto'}
        </p>
        {hasBudget && (
          <>
            <div className="mt-1.5">
              <ProgressBar pct={data.pct} label={`${macro}: ${Math.round(data.pct)}% del presupuesto`} />
            </div>
            <p
              className={`text-[11px] mt-1 font-medium tabular-nums ${
                excedido ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {excedido ? `Excedido ${maskCOP(Math.abs(data.restante))}` : `Quedan ${maskCOP(data.restante)}`}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function HomeView({
  transacciones,
  carteras,
  presupuestos,
  gastosRecurrentes,
  gastosRecurrentesOmitidos,
  catalogo,
  cicloActivo,
  onNavigate,
  onOpenRegister,
}: HomeViewProps) {
  const { maskCOP } = usePrivacy();
  const [cardModalOpen, setCardModalOpen] = useState(false);

  const m = useMemo(
    () =>
      computeHomeMetrics({
        transacciones,
        carteras,
        presupuestos,
        gastosRecurrentes,
        gastosRecurrentesOmitidos,
        catalogo,
        cicloActivo,
      }),
    [transacciones, carteras, presupuestos, gastosRecurrentes, gastosRecurrentesOmitidos, catalogo, cicloActivo],
  );

  const tarjeta = m.tarjeta;
  const venceTexto = tarjeta
    ? tarjeta.diasRestantes > 1
      ? `Vence en ${tarjeta.diasRestantes} días`
      : tarjeta.diasRestantes === 1
        ? 'Vence mañana'
        : tarjeta.diasRestantes === 0
          ? 'Vence hoy'
          : `Venció hace ${Math.abs(tarjeta.diasRestantes)} d`
    : '';

  const maxBar = Math.max(1, m.max7);

  return (
    <div className="flex flex-col gap-4 p-4 pb-28 max-w-lg mx-auto w-full">
      {/* Héroe del ciclo */}
      <section
        className="rounded-3xl p-5 shadow-md text-white bg-gradient-to-br from-blue-600 to-indigo-600"
        aria-label="Gasto del ciclo activo"
      >
        <p className="text-xs font-medium text-blue-50">
          Gastado en el ciclo · {m.rangoLabel}
        </p>
        <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight">{maskCOP(m.gastadoCiclo)}</p>
        <p className="mt-1 text-xs text-blue-50 tabular-nums">
          {m.cantidadGastosCiclo} {m.cantidadGastosCiclo === 1 ? 'gasto' : 'gastos'}
        </p>
        <div className="mt-4 pt-4 border-t border-white/20 grid grid-cols-2 gap-3">
          <div>
            <p className="text-[11px] text-blue-50">Proyección (con fijos)</p>
            <p className="text-base font-bold tabular-nums">{maskCOP(m.proyeccion)}</p>
          </div>
          <div>
            <p className="text-[11px] text-blue-50">Fijos por venir</p>
            <p className="text-base font-bold tabular-nums">{maskCOP(m.fijosPorVenir)}</p>
          </div>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        {[
          { label: 'Hoy', value: m.gastoHoy },
          { label: 'Esta semana', value: m.gastoSemana },
          { label: 'Prom. diario', value: m.promedioDiario },
        ].map(k => (
          <AppCard key={k.label} className="p-3">
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{k.label}</p>
            <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 break-words">
              {maskCOP(k.value)}
            </p>
          </AppCard>
        ))}
      </div>

      {/* Próximo pago de tarjeta */}
      {tarjeta && (
        <button
          type="button"
          onClick={() => {
            haptic();
            setCardModalOpen(true);
          }}
          className="text-left cursor-pointer"
          aria-label={`Próximo pago de tarjeta ${tarjeta.wallet.nombre}`}
        >
          <AppCard className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
              <CreditCard size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Próximo pago de tarjeta</p>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {tarjeta.wallet.nombre}
              </p>
              <p
                className={`text-xs font-medium ${
                  tarjeta.diasRestantes <= 1
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {venceTexto}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {maskCOP(tarjeta.monto)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{tarjeta.periodoLegible}</p>
            </div>
            <ChevronRight size={16} className="text-slate-400 flex-shrink-0" />
          </AppCard>
        </button>
      )}

      {/* Próximos pagos */}
      <AppCard className="p-4">
        <SectionHeader
          title="Próximos pagos"
          right={m.proximosPagos.length > 0 ? `${maskCOP(m.totalProximos30)} · 30 d` : undefined}
        />
        {m.proximosPagos.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400">Sin pagos programados en los próximos 30 días.</p>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
              {m.proximosPagos.map(p => (
                <li key={p.id} className="flex items-center gap-3 py-2 first:pt-0">
                  <CategoryIconBadge macro={p.macroCategoria} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{p.nombre}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{p.etiqueta}</p>
                  </div>
                  <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {maskCOP(p.monto)}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                haptic();
                onNavigate('carteras', 'programados');
              }}
              className="mt-2 w-full flex items-center justify-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 py-1.5 cursor-pointer"
            >
              <CalendarClock size={13} />
              Ver gastos programados
              <ChevronRight size={13} />
            </button>
          </>
        )}
      </AppCard>

      {/* Presupuestos */}
      <AppCard className="p-4">
        <SectionHeader title="Presupuestos" right="Ver todos" onClick={() => onNavigate('presupuestos')} />
        <div className="flex flex-col gap-4">
          {m.topPresupuestos.map(p => (
            <BudgetRow key={p.macro} macro={p.macro} data={p} showIcon maskCOP={maskCOP} />
          ))}
          {m.topPresupuestos.length === 0 && (
            <p className="text-xs text-slate-600 dark:text-slate-400">Aún no hay gastos en este ciclo.</p>
          )}
          <div className={m.topPresupuestos.length > 0 ? 'pt-3 border-t border-slate-100 dark:border-slate-800' : ''}>
            <BudgetRow macro="Todo el ciclo" data={m.presupuestoCiclo} showIcon={false} maskCOP={maskCOP} />
          </div>
        </div>
      </AppCard>

      {/* Últimos 7 días */}
      <AppCard className="p-4">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Últimos 7 días</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
              Top: {m.topMacro7 ?? 'sin gastos'}
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-600 dark:text-slate-400 tabular-nums flex-shrink-0">
            <p>máx {maskCOP(m.max7)}</p>
            <p>Hoy: {maskCOP(m.gastoHoy)}</p>
          </div>
        </div>
        <div className="flex items-end justify-between gap-2 h-24" role="img" aria-label="Gasto diario de los últimos 7 días">
          {m.ultimos7.map(d => {
            const h = d.monto > 0 ? Math.max(6, Math.round((d.monto / maxBar) * 100)) : 3;
            return (
              <div key={d.fecha} className="flex-1 flex flex-col items-center justify-end h-full gap-1.5">
                <div
                  className={`w-full rounded-lg ${d.esHoy ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-700'}`}
                  style={{ height: `${h}%` }}
                  title={maskCOP(d.monto)}
                />
              </div>
            );
          })}
        </div>
        <div className="flex justify-between gap-2 mt-1.5">
          {m.ultimos7.map(d => (
            <span
              key={d.fecha}
              className={`flex-1 text-center text-[10px] font-semibold ${
                d.esHoy ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {d.label}
            </span>
          ))}
        </div>
      </AppCard>

      {tarjeta && (
        <CreditCardCycleModal
          isOpen={cardModalOpen}
          onClose={() => setCardModalOpen(false)}
          wallet={tarjeta.wallet}
          carteras={carteras}
          transacciones={transacciones}
          onOpenRegister={onOpenRegister}
          onUpdated={() => {
            void fetchAppData(true);
          }}
        />
      )}
    </div>
  );
}
