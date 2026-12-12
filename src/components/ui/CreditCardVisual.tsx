import { CreditCard } from 'lucide-react';
import { getCardTheme } from './cardThemes';

interface CreditCardVisualProps {
  nombre: string;
  colorKey?: string | null;
  disponible: number;
  pctUsado: number;
  hasLimit: boolean;
  formatMoney: (n: number) => string;
  compact?: boolean;
}

/** Réplica visual de tarjeta. No muestra número, expiración ni CVV: solo nombre, cupo y uso. */
export default function CreditCardVisual({
  nombre,
  colorKey,
  disponible,
  pctUsado,
  hasLimit,
  formatMoney,
  compact = false,
}: CreditCardVisualProps) {
  const theme = getCardTheme(colorKey);
  return (
    <div
      className={`rounded-2xl bg-gradient-to-br ${theme.gradient} text-white shadow-md ${
        compact ? 'p-3.5' : 'p-4'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold tracking-widest text-white/80">CRÉDITO</span>
        <CreditCard size={16} className="text-white/80" aria-hidden="true" />
      </div>
      <p className={`font-bold truncate ${compact ? 'text-sm mt-1.5' : 'text-base mt-2'}`}>{nombre}</p>
      {hasLimit ? (
        <>
          <div className="flex items-end justify-between mt-3 gap-2">
            <div>
              <p className="text-[10px] text-white/80">Disponible</p>
              <p className={`font-bold tabular-nums ${compact ? 'text-base' : 'text-xl'}`}>
                {formatMoney(disponible)}
              </p>
            </div>
            <p className="text-xs font-semibold tabular-nums text-white/90">Usado {Math.round(pctUsado)}%</p>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/25 overflow-hidden">
            <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, pctUsado)}%` }} />
          </div>
        </>
      ) : (
        <p className="mt-3 text-xs text-white/80">Sin cupo configurado</p>
      )}
    </div>
  );
}
