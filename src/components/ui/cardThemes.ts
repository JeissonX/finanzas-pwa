export interface CardTheme {
  key: string;
  label: string;
  gradient: string;
  swatch: string;
}

/** Gradientes sobrios con texto blanco (contraste AA). Solo se guarda la clave en `carteras.color_card`. */
export const CARD_THEMES: CardTheme[] = [
  { key: 'azul', label: 'Azul', gradient: 'from-blue-600 to-blue-800', swatch: 'bg-blue-600' },
  { key: 'indigo', label: 'Índigo', gradient: 'from-indigo-600 to-indigo-800', swatch: 'bg-indigo-600' },
  { key: 'morado', label: 'Morado', gradient: 'from-violet-600 to-purple-800', swatch: 'bg-violet-600' },
  { key: 'esmeralda', label: 'Esmeralda', gradient: 'from-emerald-700 to-emerald-900', swatch: 'bg-emerald-700' },
  { key: 'pizarra', label: 'Pizarra', gradient: 'from-slate-600 to-slate-800', swatch: 'bg-slate-600' },
  { key: 'ambar', label: 'Ámbar', gradient: 'from-amber-700 to-orange-800', swatch: 'bg-amber-700' },
  { key: 'rosa', label: 'Rosa', gradient: 'from-rose-600 to-pink-800', swatch: 'bg-rose-600' },
  { key: 'grafito', label: 'Grafito', gradient: 'from-zinc-700 to-zinc-900', swatch: 'bg-zinc-800' },
];

export const DEFAULT_CARD_THEME_KEY = 'indigo';

export function getCardTheme(key?: string | null): CardTheme {
  return (
    CARD_THEMES.find(t => t.key === key) ??
    CARD_THEMES.find(t => t.key === DEFAULT_CARD_THEME_KEY) ??
    CARD_THEMES[0]
  );
}
